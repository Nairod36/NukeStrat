package main

import (
	"encoding/json"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	bolt "go.etcd.io/bbolt"
)

// Boutique publique : fermée par défaut, ouverte depuis Admin → Boutique.
// Le paiement n'est pas branché : la page présente le catalogue sans encaisser.
var settings = []byte("settings")

type shopState struct {
	Enabled bool      `json:"enabled"`
	Notice  string    `json:"notice"` // annonce en tête de la boutique
	Updated time.Time `json:"updated,omitzero"`
	By      string    `json:"by,omitempty"`
}

// starter : catalogue de départ, ajouté une seule fois. Les objets « compris dans un grade »
// ont un prix nul et restent hors vente à l'unité.
var starter = []item{
	{ID: "drapeau-or", Kind: "skin", Name: "Drapeau doré", Description: "Bordure dorée autour du nom de votre nation sur la carte.", Price: 149, Active: true},
	{ID: "missiles-neon", Kind: "skin", Name: "Missiles néon", Description: "Traînée lumineuse aux couleurs de votre nation derrière chaque tir.", Price: 199, Active: true},
	{ID: "champignon-rose", Kind: "skin", Name: "Champignon rose", Description: "Vos explosions nucléaires se teintent de rose.", Price: 249, Active: true},
	{ID: "silos-chromes", Kind: "skin", Name: "Silos chromés", Description: "Silos et rampes de lancement au fini miroir.", Price: 199, Active: true},
	{ID: "territoire-camo", Kind: "skin", Name: "Territoire camouflage", Description: "Motif camouflage sur l’ensemble de votre territoire.", Price: 299, Active: true},
	{ID: "flotte-furtive", Kind: "skin", Name: "Flotte furtive", Description: "Navires et croiseurs noir mat.", Price: 199, Active: true},
	{ID: "insigne-atome", Kind: "emblem", Name: "Atome", Description: "Insigne affiché à côté de votre nom.", Price: 99, Active: true},
	{ID: "insigne-colombe", Kind: "emblem", Name: "Colombe", Description: "Pour les diplomates convaincus.", Price: 99, Active: true},
	{ID: "insigne-crane", Kind: "emblem", Name: "Tête de mort", Description: "Pour ceux qui ne signent aucun traité.", Price: 99, Active: true},
	{ID: "insigne-soutien", Kind: "emblem", Name: "Insigne Soutien", Description: "Compris dans le grade Soutien.", Active: false},
	{ID: "insigne-vip", Kind: "emblem", Name: "Insigne VIP", Description: "Compris dans le grade VIP.", Active: false},
	{ID: "insigne-commandant", Kind: "emblem", Name: "Insigne Commandant", Description: "Compris dans le grade Commandant suprême.", Active: false},
	{ID: "insigne-fondateur", Kind: "emblem", Name: "Insigne Fondateur", Description: "Réservé aux premiers soutiens de NukeStrat.", Active: false},
	{ID: "soutien", Kind: "grade", Name: "Soutien", Description: "Soutenez le développement de NukeStrat et affichez-le.", Price: 299, Days: 30, Color: "#72dfcb",
		Includes: []string{"insigne-soutien"}, Active: true},
	{ID: "vip", Kind: "grade", Name: "VIP", Description: "Badge doré, drapeau doré et insigne VIP.", Price: 499, Days: 30, Color: "#ffb74d",
		Includes: []string{"insigne-vip", "drapeau-or"}, Active: true},
	{ID: "commandant", Kind: "grade", Name: "Commandant suprême", Description: "Tout le VIP, plus les missiles néon et les silos chromés.", Price: 999, Days: 30, Color: "#ff7a59",
		Includes: []string{"insigne-commandant", "drapeau-or", "missiles-neon", "silos-chromes"}, Active: true},
	{ID: "fondateur", Kind: "grade", Name: "Fondateur", Description: "Grade à vie pour les premiers soutiens, avec tous les skins de lancement.", Price: 1999, Color: "#c792ea",
		Includes: []string{"insigne-fondateur", "drapeau-or", "missiles-neon", "champignon-rose", "silos-chromes", "territoire-camo", "flotte-furtive"}, Active: true},
}

// seedShop ajoute le catalogue de départ au premier démarrage, sans écraser un objet existant.
func seedShop(tx *bolt.Tx) error {
	s := tx.Bucket(settings)
	if s.Get([]byte("seeded")) != nil {
		return nil
	}
	b := tx.Bucket(catalog)
	all := items(tx)
	now := time.Now().UTC()
	added := 0
	for _, it := range starter {
		if _, exists := all[it.ID]; exists {
			continue
		}
		it.Updated = now
		if it.Includes == nil {
			it.Includes = []string{}
		}
		if !it.valid(all) {
			continue
		}
		data, err := json.Marshal(it)
		if err != nil {
			return err
		}
		if err := b.Put([]byte(it.ID), data); err != nil {
			return err
		}
		all[it.ID] = it
		added++
	}
	if err := record(tx, "système", "catalog", "boutique", "Catalogue de départ ajouté · "+strconv.Itoa(added)+" objets"); err != nil {
		return err
	}
	return s.Put([]byte("seeded"), []byte(now.Format(time.RFC3339)))
}

func (a *app) shopState() shopState {
	var st shopState
	a.db.View(func(tx *bolt.Tx) error {
		if data := tx.Bucket(settings).Get([]byte("shop")); data != nil {
			json.Unmarshal(data, &st)
		}
		return nil
	})
	return st
}

type publicItem struct {
	ID          string   `json:"id"`
	Kind        string   `json:"kind"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Price       int      `json:"price"`
	Days        int      `json:"days"`
	Color       string   `json:"color"`
	Includes    []string `json:"includes"`
}

// shop : GET /api/shop, sans connexion. Fermée, elle ne montre rien aux joueurs ;
// l'équipe garde un aperçu pour préparer l'ouverture.
func (a *app) shop(w http.ResponseWriter, r *http.Request) {
	st := a.shopState()
	preview := false
	if !st.Enabled {
		if name := a.current(r); name != "" {
			if rec, err := a.lookup(name); err == nil && a.staff(rec) && !rec.Ban.active(time.Now()) {
				preview = true
			}
		}
		if !preview {
			jsonOut(w, 200, map[string]any{"enabled": false})
			return
		}
	}
	list := []publicItem{}
	names := map[string]publicItem{}
	a.db.View(func(tx *bolt.Tx) error {
		for _, it := range items(tx) {
			p := publicItem{it.ID, it.Kind, it.Name, it.Description, it.Price, it.Days, it.Color, it.Includes}
			names[it.ID] = p
			if it.Active {
				list = append(list, p)
			}
		}
		return nil
	})
	// Les objets compris dans un grade restent nommés, même hors vente à l'unité.
	included := []publicItem{}
	for _, p := range list {
		for _, id := range p.Includes {
			if inc, ok := names[id]; ok && !slices.ContainsFunc(included, func(x publicItem) bool { return x.ID == id }) {
				included = append(included, inc)
			}
		}
	}
	order := map[string]int{"grade": 0, "skin": 1, "emblem": 2}
	slices.SortFunc(list, func(x, y publicItem) int {
		if x.Kind != y.Kind {
			return order[x.Kind] - order[y.Kind]
		}
		return x.Price - y.Price
	})
	jsonOut(w, 200, map[string]any{"enabled": st.Enabled, "preview": preview, "notice": st.Notice, "items": list, "included": included})
}

// adminShop : GET pour l'équipe, POST (ouvrir, fermer, annonce) pour les administrateurs.
func (a *app) adminShop(w http.ResponseWriter, r *http.Request, actor account) {
	if r.Method == "GET" {
		jsonOut(w, 200, a.shopState())
		return
	}
	if a.role(actor) != roleAdmin {
		a.fail(w, 403, "Action réservée aux administrateurs.")
		return
	}
	var v struct {
		Enabled *bool  `json:"enabled"`
		Notice  string `json:"notice"`
	}
	if !parse(w, r, &v) || v.Enabled == nil || !text(strings.TrimSpace(v.Notice), 0, 200) {
		a.fail(w, 400, "Requête invalide.")
		return
	}
	st := shopState{Enabled: *v.Enabled, Notice: strings.TrimSpace(v.Notice), Updated: time.Now().UTC(), By: actor.Username}
	before := a.shopState()
	err := a.db.Update(func(tx *bolt.Tx) error {
		data, err := json.Marshal(st)
		if err != nil {
			return err
		}
		if err := tx.Bucket(settings).Put([]byte("shop"), data); err != nil {
			return err
		}
		what := "Annonce de la boutique modifiée"
		if before.Enabled != st.Enabled {
			what = map[bool]string{true: "Boutique ouverte aux joueurs", false: "Boutique fermée aux joueurs"}[st.Enabled]
		}
		return record(tx, actor.Username, "shop", "boutique", what)
	})
	if err != nil {
		a.fail(w, 500, "Enregistrement impossible.")
		return
	}
	jsonOut(w, 200, st)
}
