package main

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	bolt "go.etcd.io/bbolt"
	"golang.org/x/crypto/argon2"
)

var accounts = []byte("accounts")
var handle = regexp.MustCompile("^[a-z0-9_]{3,20}$")
var taken = errors.New("identifiant indisponible")
var missing = errors.New("profil absent")

const cookieName = "__Host-nukestrat"
const lifetime = 12 * time.Hour

type profile struct {
	ID       string    `json:"id"`
	Username string    `json:"username"`
	Nation   string    `json:"nation"`
	Color    int       `json:"color"`
	Created  time.Time `json:"created"`
}
type account struct {
	profile
	Salt, Hash []byte
	// Champs réservés à l'équipe : jamais renvoyés tels quels au joueur.
	Role      string    `json:"role,omitempty"`
	Ban       *ban      `json:"ban,omitempty"`
	Grade     *grant    `json:"grade,omitempty"`
	Items     []grant   `json:"items,omitempty"`
	Notes     string    `json:"notes,omitempty"`
	LastLogin time.Time `json:"lastLogin,omitzero"`
}
type credentials struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Nation   string `json:"nation"`
	Color    int    `json:"color"`
}

func validNation(name string, color int) bool {
	if len(name) == 0 || len([]rune(name)) > 20 || color < 0 || color > 15 {
		return false
	}
	for _, r := range name {
		if !unicode.IsPrint(r) || r == utf8.RuneError {
			return false
		}
	}
	return true
}
func derive(password string, salt []byte) []byte {
	return argon2.IDKey([]byte(password), salt, 2, 32*1024, 1, 32)
}

// view est la seule forme du compte envoyée au joueur : ni notes, ni sanction, ni historique.
func (a *app) view(rec account) any {
	now := time.Now()
	var grade *publicGrant
	if rec.Grade.active(now) {
		grade = &publicGrant{ID: rec.Grade.ID, Until: rec.Grade.Until}
	}
	items := a.entitlements(rec, now)
	return struct {
		profile
		Admin bool         `json:"admin"`
		Role  string       `json:"role"`
		Grade *publicGrant `json:"grade"`
		Items []string     `json:"items"`
	}{rec.profile, a.staff(rec), a.role(rec), grade, items}
}
func (a *app) lookup(name string) (account, error) {
	var rec account
	err := a.db.View(func(tx *bolt.Tx) error {
		data := tx.Bucket(accounts).Get([]byte(name))
		if data == nil {
			return missing
		}
		return json.Unmarshal(data, &rec)
	})
	return rec, err
}
func (a *app) save(rec account, create bool) error {
	return a.db.Update(func(tx *bolt.Tx) error {
		b := tx.Bucket(accounts)
		key := []byte(rec.Username)
		present := b.Get(key) != nil
		if create && present {
			return taken
		}
		if !create && !present {
			return missing
		}
		data, err := json.Marshal(rec)
		if err != nil {
			return err
		}
		return b.Put(key, data)
	})
}
func (a *app) auth(w http.ResponseWriter, r *http.Request, ip string, create bool) {
	var v credentials
	if !parse(w, r, &v) {
		a.fail(w, 400, "Requête invalide.")
		return
	}
	v.Username = strings.ToLower(strings.TrimSpace(v.Username))
	v.Nation = strings.TrimSpace(v.Nation)
	if !handle.MatchString(v.Username) || len(v.Password) > 512 || !utf8.ValidString(v.Password) ||
		(create && (utf8.RuneCountInString(v.Password) < 15 || strings.TrimSpace(v.Password) == "" || !validNation(v.Nation, v.Color))) {
		a.fail(w, 400, "Vérifiez votre identifiant, la nation et le mot de passe.")
		return
	}
	if !a.allow("auth:"+ip, 20, time.Minute) || !a.allow("user:"+v.Username, 8, time.Minute) ||
		(create && !a.allow("create:"+ip, 5, 15*time.Minute)) {
		a.fail(w, 429, "Trop de tentatives. Réessayez plus tard.")
		return
	}
	select {
	case a.slots <- struct{}{}:
		defer func() { <-a.slots }()
	default:
		a.fail(w, 429, "Service occupé. Patientez un instant.")
		return
	}
	var rec account
	if create {
		salt, id := make([]byte, 16), make([]byte, 16)
		rand.Read(salt)
		rand.Read(id)
		rec = account{profile: profile{hex.EncodeToString(id), v.Username, v.Nation, v.Color, time.Now().UTC()}, Salt: salt, Hash: derive(v.Password, salt), LastLogin: time.Now().UTC()}
		err := a.save(rec, true)
		if errors.Is(err, taken) {
			a.fail(w, 409, "Cet identifiant est indisponible.")
			return
		}
		if err != nil {
			a.fail(w, 500, "Inscription impossible.")
			return
		}
	} else {
		var err error
		rec, err = a.lookup(v.Username)
		if err != nil && !errors.Is(err, missing) {
			a.fail(w, 500, "Lecture impossible.")
			return
		}
		if err != nil {
			rec.Salt = make([]byte, 16)
			rec.Hash = make([]byte, 32)
		}
		ok := subtle.ConstantTimeCompare(derive(v.Password, rec.Salt), rec.Hash)
		if ok != 1 || err != nil {
			a.fail(w, 401, "Identifiant ou mot de passe incorrect.")
			return
		}
		// La sanction n'est annoncée qu'après un mot de passe correct.
		if rec.Ban.active(time.Now()) {
			a.fail(w, 403, rec.Ban.message())
			return
		}
		rec.LastLogin = time.Now().UTC()
		if err := a.save(rec, false); err != nil {
			a.fail(w, 500, "Connexion impossible.")
			return
		}
	}
	token := make([]byte, 32)
	rand.Read(token)
	value := hex.EncodeToString(token)
	a.mu.Lock()
	for k, s := range a.sessions {
		if s.username == rec.Username || time.Now().After(s.expires) {
			delete(a.sessions, k)
		}
	}
	a.sessions[sha256.Sum256([]byte(value))] = session{rec.Username, time.Now().Add(lifetime)}
	a.mu.Unlock()
	setCookie(w, value, int(lifetime.Seconds()))
	jsonOut(w, 200, a.view(rec))
}
func setCookie(w http.ResponseWriter, value string, seconds int) {
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: value, Path: "/", HttpOnly: true, Secure: true, SameSite: http.SameSiteStrictMode, MaxAge: seconds})
}
func (a *app) current(r *http.Request) string {
	c, err := r.Cookie(cookieName)
	if err != nil {
		return ""
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	s := a.sessions[sha256.Sum256([]byte(c.Value))]
	if time.Now().Before(s.expires) {
		return s.username
	}
	return ""
}
func (a *app) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(cookieName); err == nil {
		a.mu.Lock()
		delete(a.sessions, sha256.Sum256([]byte(c.Value)))
		a.mu.Unlock()
	}
	setCookie(w, "", -1)
	jsonOut(w, 200, nil)
}
func (a *app) edit(w http.ResponseWriter, r *http.Request, rec account) {
	var v struct {
		Nation string `json:"nation"`
		Color  *int   `json:"color"`
	}
	if !parse(w, r, &v) || v.Color == nil || !validNation(strings.TrimSpace(v.Nation), *v.Color) {
		a.fail(w, 400, "Nation ou couleur invalide.")
		return
	}
	rec.Nation = strings.TrimSpace(v.Nation)
	rec.Color = *v.Color
	if err := a.save(rec, false); err != nil {
		a.fail(w, 500, "Enregistrement impossible.")
		return
	}
	jsonOut(w, 200, a.view(rec))
}
