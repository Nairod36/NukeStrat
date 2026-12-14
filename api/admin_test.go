package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	bolt "go.etcd.io/bbolt"
)

func signup(t *testing.T, a *app, name string) *http.Cookie {
	t.Helper()
	body := strings.Replace(login, "Escale", name, 1)
	return call(t, a, "register", body, nil, 200).Result().Cookies()[0]
}
func decode[T any](t *testing.T, raw []byte) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err, string(raw))
	}
	return v
}

func TestAdministration(t *testing.T) {
	a := testApp(t)
	boss := signup(t, a, "patron")
	mod := signup(t, a, "modo")
	player := signup(t, a, "joueur")
	rec, _ := a.lookup("patron")
	a.admin = rec.ID

	// Rôles : seul un administrateur nomme, le compte principal est intouchable.
	call(t, a, "admin/accounts", "", player, 403)
	call(t, a, "admin/account", `{"username":"modo","action":"role","role":"moderator"}`, mod, 403)
	call(t, a, "admin/account", `{"username":"modo","action":"role","role":"moderator"}`, boss, 200)
	call(t, a, "admin/account", `{"username":"patron","action":"role","role":""}`, boss, 403)
	call(t, a, "admin/account", `{"username":"modo","action":"role","role":"roi"}`, boss, 403)
	me := decode[map[string]any](t, call(t, a, "me", "", mod, 200).Body.Bytes())
	if me["admin"] != true || me["role"] != "moderator" || me["notes"] != nil || me["ban"] != nil {
		t.Fatal(me)
	}
	list := decode[struct {
		Total    int       `json:"total"`
		Accounts []summary `json:"accounts"`
	}](t, call(t, a, "admin/accounts?q=JOU", "", mod, 200).Body.Bytes())
	if list.Total != 3 || len(list.Accounts) != 1 || list.Accounts[0].Username != "joueur" {
		t.Fatal(list)
	}

	// Le modérateur suspend un joueur, mais ni un membre de l'équipe ni lui-même, et ne donne rien.
	call(t, a, "admin/account", `{"username":"joueur","action":"ban","reason":"x"}`, mod, 403)
	call(t, a, "admin/account", `{"username":"joueur","action":"ban","reason":"Insultes répétées","days":7}`, mod, 200)
	call(t, a, "admin/account", `{"username":"patron","action":"ban","reason":"Insultes répétées"}`, mod, 403)
	call(t, a, "admin/account", `{"username":"modo","action":"ban","reason":"Insultes répétées"}`, mod, 403)
	call(t, a, "admin/account", `{"username":"joueur","action":"password"}`, mod, 403)
	// La session du joueur suspendu tombe et la connexion annonce la sanction.
	call(t, a, "profile", `{"nation":"X","color":1}`, player, 401)
	res := call(t, a, "login", strings.Replace(login, "Escale", "joueur", 1), nil, 403)
	if !strings.Contains(res.Body.String(), "Insultes répétées") || !strings.Contains(res.Body.String(), "jusqu’au") {
		t.Fatal(res.Body.String())
	}
	call(t, a, "admin/account", `{"username":"joueur","action":"unban"}`, mod, 200)
	player = call(t, a, "login", strings.Replace(login, "Escale", "joueur", 1), nil, 200).Result().Cookies()[0]

	// Catalogue : un grade comprend des objets existants, son type ne change plus ensuite.
	call(t, a, "admin/catalog", `{"id":"skin-or","kind":"skin","name":"Drapeau d’or","price":299}`, mod, 403)
	call(t, a, "admin/catalog", `{"id":"Mauvais id","kind":"skin","name":"X"}`, boss, 400)
	call(t, a, "admin/catalog", `{"id":"vip","kind":"grade","name":"VIP","includes":["absent"]}`, boss, 400)
	call(t, a, "admin/catalog", `{"id":"skin-or","kind":"skin","name":"Drapeau d’or","price":299,"active":true}`, boss, 200)
	call(t, a, "admin/catalog", `{"id":"vip","kind":"grade","name":"VIP","price":499,"days":30,"color":"#ffb74d","includes":["skin-or"],"active":true}`, boss, 200)
	call(t, a, "admin/catalog", `{"id":"vip","kind":"skin","name":"VIP"}`, boss, 400)
	if n := len(decode[[]item](t, call(t, a, "admin/catalog", "", mod, 200).Body.Bytes())); n != len(starter)+1 {
		t.Fatal(n)
	}

	// Attributions : le grade dure 30 jours par défaut et apporte ses objets au joueur.
	call(t, a, "admin/account", `{"username":"joueur","action":"grade","item":"skin-or"}`, boss, 403)
	d := decode[detail](t, call(t, a, "admin/account", `{"username":"joueur","action":"grade","item":"vip"}`, boss, 200).Body.Bytes())
	if d.Grade == nil || d.Grade.Until == nil || d.Grade.Until.Sub(time.Now()) < 29*24*time.Hour || d.Grade.By != "patron" {
		t.Fatal(d.Grade)
	}
	me = decode[map[string]any](t, call(t, a, "me", "", player, 200).Body.Bytes())
	if me["grade"].(map[string]any)["id"] != "vip" || len(me["items"].([]any)) != 1 || me["items"].([]any)[0] != "skin-or" {
		t.Fatal(me)
	}
	d = decode[detail](t, call(t, a, "admin/account", `{"username":"joueur","action":"grade","item":"vip","days":-1}`, boss, 200).Body.Bytes())
	if d.Grade.Until != nil {
		t.Fatal("grade à vie")
	}
	call(t, a, "admin/account", `{"username":"joueur","action":"ungrade"}`, boss, 200)
	call(t, a, "admin/account", `{"username":"joueur","action":"give","item":"skin-or","days":2}`, boss, 200)
	call(t, a, "admin/account", `{"username":"joueur","action":"take","item":"vip"}`, boss, 403)
	d = decode[detail](t, call(t, a, "admin/account", `{"username":"joueur","action":"note","text":"Joueur prévenu"}`, mod, 200).Body.Bytes())
	if len(d.Items) != 1 || d.Notes != "Joueur prévenu" || len(d.History) != 7 || d.History[0].By != "modo" {
		t.Fatal(d.Items, d.Notes, d.History)
	}

	// Mot de passe temporaire : l'ancien ne marche plus, le nouveau oui.
	reset := decode[struct {
		Password string `json:"password"`
	}](t, call(t, a, "admin/account", `{"username":"joueur","action":"password"}`, boss, 200).Body.Bytes())
	call(t, a, "me", "", player, 200)
	if call(t, a, "me", "", player, 200).Body.String() != "null\n" || len(reset.Password) != 20 {
		t.Fatal("session conservée")
	}
	call(t, a, "login", strings.Replace(login, "Escale", "joueur", 1), nil, 401)
	call(t, a, "login", `{"username":"joueur","password":"`+reset.Password+`"}`, nil, 200)

	// Suppression confirmée par l'identifiant, puis journal complet côté administrateur seulement.
	call(t, a, "admin/account", `{"username":"joueur","action":"delete","confirm":"autre"}`, boss, 403)
	call(t, a, "admin/account", `{"username":"joueur","action":"delete","confirm":"joueur"}`, boss, 200)
	call(t, a, "admin/account?u=joueur", "", boss, 404)
	call(t, a, "admin/audit", "", mod, 403)
	log := decode[[]entry](t, call(t, a, "admin/audit", "", boss, 200).Body.Bytes())
	if len(log) != 13 || log[0].Action != "delete" || log[len(log)-2].Detail != "Nommé modérateur" || log[len(log)-1].By != "système" {
		t.Fatal(len(log), log[0], log[len(log)-1])
	}
}

func TestShop(t *testing.T) {
	a := testApp(t)
	// Catalogue de départ : grades valides, objets compris existants, ajouté une seule fois.
	all := map[string]item{}
	a.db.View(func(tx *bolt.Tx) error { all = items(tx); return nil })
	if len(all) != len(starter) || all["fondateur"].Days != 0 || len(all["commandant"].Includes) != 4 {
		t.Fatal(len(all))
	}
	a.db.Update(func(tx *bolt.Tx) error {
		tx.Bucket(catalog).Delete([]byte("vip"))
		return seedShop(tx)
	})
	a.db.View(func(tx *bolt.Tx) error { all = items(tx); return nil })
	if _, back := all["vip"]; back {
		t.Fatal("objet supprimé recréé")
	}

	// Fermée par défaut : rien pour les joueurs, aperçu pour l'équipe.
	if body := call(t, a, "shop", "", nil, 200).Body.String(); body != `{"enabled":false}`+"\n" {
		t.Fatal(body)
	}
	boss := signup(t, a, "patron")
	mod := signup(t, a, "modo")
	player := signup(t, a, "joueur")
	rec, _ := a.lookup("patron")
	a.admin = rec.ID
	call(t, a, "admin/account", `{"username":"modo","action":"role","role":"moderator"}`, boss, 200)
	type view struct {
		Enabled  bool         `json:"enabled"`
		Preview  bool         `json:"preview"`
		Notice   string       `json:"notice"`
		Items    []publicItem `json:"items"`
		Included []publicItem `json:"included"`
	}
	if v := decode[view](t, call(t, a, "shop", "", player, 200).Body.Bytes()); v.Enabled || v.Items != nil {
		t.Fatal(v)
	}
	v := decode[view](t, call(t, a, "shop", "", mod, 200).Body.Bytes())
	if v.Enabled || !v.Preview || len(v.Items) == 0 || v.Items[0].Kind != "grade" || len(v.Included) == 0 {
		t.Fatal(v)
	}
	for _, it := range v.Items {
		if it.ID == "insigne-vip" {
			t.Fatal("objet hors vente affiché")
		}
	}

	// Seul un administrateur ouvre la boutique ; l'ouverture est journalisée.
	call(t, a, "admin/shop", `{"enabled":true}`, mod, 403)
	call(t, a, "admin/shop", `{"enabled":true,"notice":"`+strings.Repeat("x", 201)+`"}`, boss, 400)
	call(t, a, "admin/shop", `{"enabled":true,"notice":"Ouverture ce soir"}`, boss, 200)
	v = decode[view](t, call(t, a, "shop", "", nil, 200).Body.Bytes())
	if !v.Enabled || v.Preview || v.Notice != "Ouverture ce soir" || len(v.Items) == 0 {
		t.Fatal(v)
	}
	call(t, a, "admin/shop", `{"enabled":false,"notice":""}`, boss, 200)
	log := decode[[]entry](t, call(t, a, "admin/audit", "", boss, 200).Body.Bytes())
	if log[0].Detail != "Boutique fermée aux joueurs" || log[1].Detail != "Boutique ouverte aux joueurs" {
		t.Fatal(log[0], log[1])
	}
}
