// Service de profils NukeStrat. L'interface publique passe par le proxy HTTPS du jeu.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	bolt "go.etcd.io/bbolt"
)

type app struct {
	db                   *bolt.DB
	origin, admin, rooms string
	proxy                bool
	started              time.Time
	mu                   sync.Mutex
	sessions             map[[32]byte]session
	limits               map[string]window
	slots                chan struct{}
	requests, denied     atomic.Uint64
}

type window struct {
	expires time.Time
	count   int
}
type session struct {
	username string
	expires  time.Time
}

func openApp(path, origin, admin string) (*app, error) {
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" || u.User != nil || origin != u.Scheme+"://"+u.Host ||
		(u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"))) {
		return nil, errors.New("NS_ORIGIN doit être l’origine HTTPS exacte du jeu, sans / final")
	}
	if admin != "" && !regexp.MustCompile("^[0-9a-f]{32}$").MatchString(admin) {
		return nil, errors.New("NS_ADMIN_ID invalide")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	db, err := bolt.Open(path, 0600, &bolt.Options{Timeout: time.Second})
	if err != nil {
		return nil, err
	}
	if err = db.Update(func(tx *bolt.Tx) error {
		for _, name := range [][]byte{accounts, reports, catalog, audit, settings} {
			if _, e := tx.CreateBucketIfNotExists(name); e != nil {
				return e
			}
		}
		return seedShop(tx)
	}); err != nil {
		db.Close()
		return nil, err
	}
	return &app{db: db, origin: origin, admin: admin, rooms: "http://127.0.0.1:8787/internal/stats",
		started: time.Now(), sessions: make(map[[32]byte]session), limits: make(map[string]window), slots: make(chan struct{}, 2)}, nil
}

func (a *app) clean(now time.Time) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for k, v := range a.limits {
		if !now.Before(v.expires) {
			delete(a.limits, k)
		}
	}
	for k, v := range a.sessions {
		if !now.Before(v.expires) {
			delete(a.sessions, k)
		}
	}
}

func (a *app) allow(key string, n int, d time.Duration) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	v, ok := a.limits[key]
	if !ok && len(a.limits) >= 16384 {
		return false
	}
	now := time.Now()
	if !now.Before(v.expires) {
		v = window{expires: now.Add(d)}
	}
	if v.count >= n {
		return false
	}
	v.count++
	a.limits[key] = v
	return true
}

func jsonOut(w http.ResponseWriter, status int, data any) {
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}
func (a *app) fail(w http.ResponseWriter, status int, message string) {
	a.denied.Add(1)
	if status == 429 {
		w.Header().Set("Retry-After", "60")
	}
	jsonOut(w, status, map[string]string{"error": message})
}
func parse(w http.ResponseWriter, r *http.Request, target any) bool {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	d.DisallowUnknownFields()
	return d.Decode(target) == nil && d.Decode(new(any)) == io.EOF
}
func (a *app) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	a.requests.Add(1)
	h := w.Header()
	h.Set("Content-Type", "application/json; charset=utf-8")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	if r.Method != "GET" && r.Method != "POST" {
		a.fail(w, 405, "Méthode refusée")
		return
	}
	if r.Header.Get("Sec-Fetch-Site") == "cross-site" || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != a.origin) ||
		(r.Method == "POST" && (r.Header.Get("Origin") != a.origin || r.Header.Get("Content-Type") != "application/json")) {
		a.fail(w, 403, "Origine ou format refusé")
		return
	}
	ip, _, _ := net.SplitHostPort(r.RemoteAddr)
	if a.proxy && net.ParseIP(ip).IsLoopback() {
		if real := net.ParseIP(r.Header.Get("X-Real-IP")); real != nil {
			ip = real.String()
		}
	}
	if !a.allow("all:"+ip, 160, time.Minute) {
		a.fail(w, 429, "Trop de requêtes. Réessayez plus tard.")
		return
	}
	route := r.Method + " " + r.URL.Path
	if route == "POST /api/register" || route == "POST /api/login" {
		a.auth(w, r, ip, route == "POST /api/register")
		return
	}
	if route == "POST /api/logout" {
		a.logout(w, r)
		return
	}
	if route == "GET /api/shop" {
		a.shop(w, r)
		return
	}
	if route != "GET /api/me" && route != "POST /api/profile" && !strings.HasPrefix(r.URL.Path, "/api/admin/") {
		a.fail(w, 404, "Route inconnue")
		return
	}
	name := a.current(r)
	if name == "" {
		if route == "GET /api/me" {
			jsonOut(w, 200, nil)
			return
		}
		a.fail(w, 401, "Connectez-vous pour continuer.")
		return
	}
	rec, err := a.lookup(name)
	// Compte supprimé ou suspendu depuis l'ouverture de la session : la session tombe.
	if errors.Is(err, missing) || (err == nil && rec.Ban.active(time.Now())) {
		a.dropSessions(name)
		if route == "GET /api/me" {
			jsonOut(w, 200, nil)
			return
		}
		a.fail(w, 401, "Connectez-vous pour continuer.")
		return
	}
	if err != nil {
		a.fail(w, 500, "Lecture du profil impossible.")
		return
	}
	switch route {
	case "POST /api/profile":
		a.edit(w, r, rec)
	case "GET /api/me":
		jsonOut(w, 200, a.view(rec))
	default:
		a.adminAPI(w, r, rec, route)
	}
}

func main() {
	path := os.Getenv("NS_DB")
	if path == "" {
		path = "data/profiles.db"
	}
	port := os.Getenv("NS_ROOMS_PORT")
	if port == "" {
		port = "8787"
	}
	p, err := strconv.Atoi(port)
	if err != nil || p < 1 || p > 65535 {
		log.Fatal("NS_ROOMS_PORT invalide")
	}
	a, err := openApp(path, os.Getenv("NS_ORIGIN"), os.Getenv("NS_ADMIN_ID"))
	if err != nil {
		log.Fatal(err)
	}
	defer a.db.Close()
	a.rooms = fmt.Sprintf("http://127.0.0.1:%d/internal/stats", p)
	internalPort := os.Getenv("NS_INTERNAL_PORT")
	if internalPort == "" {
		internalPort = "8789"
	}
	if q, err := strconv.Atoi(internalPort); err != nil || q < 1 || q > 65535 || q == p || q == 8788 {
		log.Fatal("NS_INTERNAL_PORT invalide")
	}
	a.proxy = os.Getenv("NS_TRUST_PROXY") == "1"
	srv := &http.Server{Addr: "127.0.0.1:8788", Handler: a, ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 8 * time.Second, WriteTimeout: 12 * time.Second, IdleTimeout: 45 * time.Second, MaxHeaderBytes: 8192}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		t := time.NewTicker(time.Minute)
		defer t.Stop()
		for {
			select {
			case now := <-t.C:
				a.clean(now)
			case <-ctx.Done():
				return
			}
		}
	}()
	// Écoute locale séparée pour le serveur de salons. Le proxy public ne relaie que le port 8788.
	inner := &http.Server{Addr: "127.0.0.1:" + internalPort, Handler: http.HandlerFunc(a.internal), ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 8 * time.Second, WriteTimeout: 12 * time.Second, IdleTimeout: 45 * time.Second, MaxHeaderBytes: 8192}
	go func() {
		if err := inner.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	go func() {
		log.Printf("NukeStrat API %s · %s", srv.Addr, strings.TrimPrefix(a.origin, "https://"))
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	<-ctx.Done()
	end, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(end); err != nil {
		log.Print(err)
	}
	if err := inner.Shutdown(end); err != nil {
		log.Print(err)
	}
}
