package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const origin = "https://jeu.example"
const login = `{"username":"Escale","password":"un tres long mot de passe","nation":"Ouessant","color":4}`

func testApp(t *testing.T) *app {
	t.Helper()
	a, err := openApp(filepath.Join(t.TempDir(), "users.db"), origin, "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.db.Close() })
	return a
}
func call(t *testing.T, a *app, path, body string, c *http.Cookie, status int) *httptest.ResponseRecorder {
	t.Helper()
	method := "GET"
	if body != "" {
		method = "POST"
	}
	r := httptest.NewRequest(method, origin+"/api/"+path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", origin)
	if c != nil {
		r.AddCookie(c)
	}
	w := httptest.NewRecorder()
	a.ServeHTTP(w, r)
	if w.Code != status {
		t.Fatalf("%s, attendu %d, reçu %d %s", path, status, w.Code, w.Body.String())
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("cache")
	}
	return w
}
func TestAccounts(t *testing.T) {
	a := testApp(t)
	call(t, a, "profile", login, nil, 401)
	call(t, a, "register", strings.Replace(login, "un tres long mot de passe", "1234", 1), nil, 400)
	res := call(t, a, "register", login, nil, 200)
	if strings.Contains(res.Body.String(), "Hash") || strings.Contains(res.Body.String(), "Salt") {
		t.Fatal("réponse sensible")
	}
	c := res.Result().Cookies()[0]
	if !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteStrictMode || c.Path != "/" || c.Name != cookieName || len(c.Value) != 64 {
		t.Fatal("cookie")
	}
	rec, err := a.lookup("escale")
	if err != nil || len(rec.Hash) != 32 || rec.Username != "escale" {
		t.Fatal("stockage")
	}
	call(t, a, "register", strings.Replace(login, "Escale", "ESCALE", 1), nil, 409)
	call(t, a, "login", strings.Replace(login, "un tres", "mauvais", 1), nil, 401)
	second := call(t, a, "login", login, nil, 200).Result().Cookies()[0]
	if c.Value == second.Value {
		t.Fatal("session réutilisée")
	}
	if call(t, a, "me", "", c, 200).Body.String() != "null\n" {
		t.Fatal("ancienne session")
	}
	call(t, a, "profile", `{"nation":"Test","color":1,"admin":true}`, second, 400)
	call(t, a, "profile", `{"nation":"Test","color":18}`, second, 400)
	call(t, a, "profile", `{"nation":"Îles du Nord","color":7}`, second, 200)
	if !strings.Contains(call(t, a, "me", "", second, 200).Body.String(), "Îles du Nord") {
		t.Fatal("profil non modifié")
	}
	call(t, a, "logout", "{}", second, 200)
	call(t, a, "profile", login, second, 401)
}
func TestMonitoring(t *testing.T) {
	a := testApp(t)
	node := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"players":3,"simulation":"ok","unknown":"secret"}`)
	}))
	defer node.Close()
	a.rooms = node.URL
	call(t, a, "admin/monitor", "", nil, 401)
	c := call(t, a, "register", login, nil, 200).Result().Cookies()[0]
	call(t, a, "admin/monitor", "", c, 403)
	rec, _ := a.lookup("escale")
	a.admin = rec.ID
	v := call(t, a, "admin/monitor", "", c, 200)
	if !strings.Contains(v.Body.String(), `"players":3`) || strings.Contains(v.Body.String(), "secret") || strings.Contains(v.Body.String(), "escale") {
		t.Fatal(v.Body.String())
	}
	node.Close()
	var stats map[string]any
	if json.Unmarshal(call(t, a, "admin/monitor", "", c, 200).Body.Bytes(), &stats) != nil || stats["rooms"] != nil {
		t.Fatal("mesures indisponibles")
	}
	a.clean(time.Now().Add(lifetime + 1))
	call(t, a, "admin/monitor", "", c, 401)
}
func TestBoundaries(t *testing.T) {
	a := testApp(t)
	for _, site := range []string{"", "https://autre.example"} {
		r := httptest.NewRequest("POST", origin+"/api/register", strings.NewReader(login))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", site)
		w := httptest.NewRecorder()
		a.ServeHTTP(w, r)
		if w.Code != 403 {
			t.Fatal(w.Code)
		}
	}
	call(t, a, "register", login+login, nil, 400)
	call(t, a, "register", strings.Repeat(" ", 4096)+login, nil, 400)
	for range 8 {
		call(t, a, "login", login, nil, 401)
	}
	call(t, a, "login", login, nil, 429)
}
