package main

import (
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
	_ "time/tzdata" // heure de Paris dans les messages, quel que soit le serveur

	bolt "go.etcd.io/bbolt"
)

// Administration : rôles de l'équipe, catalogue des grades et objets, attributions,
// sanctions et journal. Le paiement n'est pas branché : les prix préparent la boutique.
var catalog = []byte("catalog")
var audit = []byte("audit")

const (
	roleAdmin     = "admin"
	roleModerator = "moderator"
	auditKept     = 20000
)

var paris, _ = time.LoadLocation("Europe/Paris")
var slug = regexp.MustCompile("^[a-z0-9][a-z0-9-]{1,31}$")
var hexColor = regexp.MustCompile("^#[0-9a-f]{6}$")
var kinds = map[string]bool{"grade": true, "skin": true, "emblem": true}
var forbidden = errors.New("action refusée")

// grant : un grade ou un objet détenu, à vie ou jusqu'à une date.
type grant struct {
	ID     string     `json:"id"`
	Since  time.Time  `json:"since"`
	Until  *time.Time `json:"until,omitempty"`
	Source string     `json:"source"` // "admin" ; "achat" avec la future boutique
	By     string     `json:"by,omitempty"`
}
type publicGrant struct {
	ID    string     `json:"id"`
	Until *time.Time `json:"until,omitempty"`
}
type ban struct {
	Reason string     `json:"reason"`
	Since  time.Time  `json:"since"`
	Until  *time.Time `json:"until,omitempty"`
	By     string     `json:"by"`
}

func (g *grant) active(now time.Time) bool {
	return g != nil && (g.Until == nil || now.Before(*g.Until))
}
func (b *ban) active(now time.Time) bool { return b != nil && (b.Until == nil || now.Before(*b.Until)) }
func (b *ban) message() string {
	when := "définitivement"
	if b.Until != nil {
		when = "jusqu’au " + b.Until.In(paris).Format("02/01/2006 à 15:04")
	}
	return "Compte suspendu " + when + ". Motif : " + b.Reason
}

type item struct {
	ID          string    `json:"id"`
	Kind        string    `json:"kind"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	Price       int       `json:"price"`    // centimes d'euro, 0 = pas en vente payante
	Days        int       `json:"days"`     // durée d'une attribution, 0 = à vie
	Color       string    `json:"color"`    // badge d'un grade
	Includes    []string  `json:"includes"` // objets compris dans un grade
	Active      bool      `json:"active"`   // proposé à la vente
	Updated     time.Time `json:"updated"`
}
type entry struct {
	ID     uint64    `json:"id"`
	At     time.Time `json:"at"`
	By     string    `json:"by"`
	Action string    `json:"action"`
	Target string    `json:"target"`
	Detail string    `json:"detail"`
}

func (a *app) owner(rec account) bool { return a.admin != "" && rec.ID == a.admin }
func (a *app) role(rec account) string {
	if a.owner(rec) {
		return roleAdmin
	}
	return rec.Role
}
func (a *app) staff(rec account) bool {
	r := a.role(rec)
	return r == roleAdmin || r == roleModerator
}
func (a *app) dropSessions(username string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for k, s := range a.sessions {
		if s.username == username {
			delete(a.sessions, k)
		}
	}
}

// record écrit une ligne de journal dans la transaction de l'action elle-même.
func record(tx *bolt.Tx, by, action, target, detail string) error {
	b := tx.Bucket(audit)
	id, _ := b.NextSequence()
	data, err := json.Marshal(entry{id, time.Now().UTC(), by, action, target, detail})
	if err != nil {
		return err
	}
	if err := b.Put(key(id), data); err != nil {
		return err
	}
	c := b.Cursor()
	for k, _ := c.First(); k != nil && binary.BigEndian.Uint64(k)+auditKept <= id; k, _ = c.First() {
		if err := c.Delete(); err != nil {
			return err
		}
	}
	return nil
}

func items(tx *bolt.Tx) map[string]item {
	all := map[string]item{}
	tx.Bucket(catalog).ForEach(func(k, v []byte) error {
		var it item
		if json.Unmarshal(v, &it) == nil {
			all[it.ID] = it
		}
		return nil
	})
	return all
}

// entitlements : objets actifs du joueur, y compris ceux compris dans son grade.
func (a *app) entitlements(rec account, now time.Time) []string {
	owned := []string{}
	for _, g := range rec.Items {
		if g.active(now) {
			owned = append(owned, g.ID)
		}
	}
	if rec.Grade.active(now) {
		a.db.View(func(tx *bolt.Tx) error {
			if data := tx.Bucket(catalog).Get([]byte(rec.Grade.ID)); data != nil {
				var it item
				if json.Unmarshal(data, &it) == nil {
					owned = append(owned, it.Includes...)
				}
			}
			return nil
		})
	}
	slices.Sort(owned)
	return slices.Compact(owned)
}

type summary struct {
	Username  string    `json:"username"`
	ID        string    `json:"id"`
	Nation    string    `json:"nation"`
	Color     int       `json:"color"`
	Created   time.Time `json:"created"`
	LastLogin time.Time `json:"lastLogin"`
	Role      string    `json:"role"`
	Owner     bool      `json:"owner"`
	Grade     *grant    `json:"grade"`
	Banned    bool      `json:"banned"`
	Items     int       `json:"items"`
}

func (a *app) summarize(rec account) summary {
	return summary{rec.Username, rec.ID, rec.Nation, rec.Color, rec.Created, rec.LastLogin, a.role(rec), a.owner(rec),
		rec.Grade, rec.Ban.active(time.Now()), len(rec.Items)}
}

func (a *app) listAccounts(w http.ResponseWriter, r *http.Request) {
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	list := []summary{}
	total := 0
	err := a.db.View(func(tx *bolt.Tx) error {
		return tx.Bucket(accounts).ForEach(func(k, v []byte) error {
			total++
			var rec account
			if err := json.Unmarshal(v, &rec); err != nil {
				return err
			}
			if q == "" || strings.Contains(rec.Username, q) || strings.Contains(strings.ToLower(rec.Nation), q) || rec.ID == q {
				list = append(list, a.summarize(rec))
			}
			return nil
		})
	})
	if err != nil {
		a.fail(w, 500, "Lecture impossible.")
		return
	}
	slices.SortFunc(list, func(x, y summary) int { return y.Created.Compare(x.Created) })
	if len(list) > 300 {
		list = list[:300]
	}
	jsonOut(w, 200, map[string]any{"total": total, "accounts": list})
}

type detail struct {
	summary
	Ban     *ban     `json:"ban"`
	Items   []grant  `json:"items"`
	Notes   string   `json:"notes"`
	History []entry  `json:"history"`
	Reports []report `json:"reports"`
}

func (a *app) detail(username string) (detail, error) {
	var d detail
	err := a.db.View(func(tx *bolt.Tx) error {
		data := tx.Bucket(accounts).Get([]byte(username))
		if data == nil {
			return missing
		}
		var rec account
		if err := json.Unmarshal(data, &rec); err != nil {
			return err
		}
		d = detail{summary: a.summarize(rec), Ban: rec.Ban, Items: rec.Items, Notes: rec.Notes, History: []entry{}, Reports: []report{}}
		if d.Items == nil {
			d.Items = []grant{}
		}
		c := tx.Bucket(audit).Cursor()
		for k, v := c.Last(); k != nil && len(d.History) < 100; k, v = c.Prev() {
			var e entry
			if json.Unmarshal(v, &e) == nil && e.Target == username {
				d.History = append(d.History, e)
			}
		}
		// Les signalements visent un nom de nation : rapprochement avec la nation actuelle du profil.
		nation := strings.ToLower(rec.Nation)
		c = tx.Bucket(reports).Cursor()
		for k, v := c.Last(); k != nil && len(d.Reports) < 20; k, v = c.Prev() {
			var rep report
			if json.Unmarshal(v, &rep) == nil && strings.ToLower(rep.Target) == nation {
				d.Reports = append(d.Reports, rep)
			}
		}
		return nil
	})
	return d, err
}

type action struct {
	Username string `json:"username"`
	Action   string `json:"action"`
	Role     string `json:"role"`
	Reason   string `json:"reason"`
	Days     int    `json:"days"` // 0 : durée du catalogue (définitive pour une suspension), -1 : à vie
	Item     string `json:"item"`
	Text     string `json:"text"`
	Confirm  string `json:"confirm"`
}

var staffActions = map[string]bool{"ban": true, "unban": true, "note": true, "logout": true}
var adminActions = map[string]bool{"role": true, "grade": true, "ungrade": true, "give": true, "take": true, "password": true, "delete": true}

func until(now time.Time, days int) *time.Time {
	if days <= 0 {
		return nil
	}
	t := now.Add(time.Duration(days) * 24 * time.Hour)
	return &t
}
func day(t *time.Time) string {
	if t == nil {
		return "à vie"
	}
	return "jusqu’au " + t.In(paris).Format("02/01/2006")
}

func (a *app) actOnAccount(w http.ResponseWriter, r *http.Request, actor account) {
	var v action
	if !parse(w, r, &v) || (!staffActions[v.Action] && !adminActions[v.Action]) || v.Days < -1 || v.Days > 3650 {
		a.fail(w, 400, "Requête invalide.")
		return
	}
	isAdmin := a.role(actor) == roleAdmin
	if adminActions[v.Action] && !isAdmin {
		a.fail(w, 403, "Action réservée aux administrateurs.")
		return
	}
	now := time.Now().UTC()
	var password string
	var message string
	err := a.db.Update(func(tx *bolt.Tx) error {
		b := tx.Bucket(accounts)
		data := b.Get([]byte(v.Username))
		if data == nil {
			return missing
		}
		var rec account
		if err := json.Unmarshal(data, &rec); err != nil {
			return err
		}
		// Le compte principal (NS_ADMIN_ID) et les membres de l'équipe sont protégés.
		self := rec.Username == actor.Username
		if v.Action != "note" && (a.owner(rec) || (a.staff(rec) && !isAdmin) || (self && v.Action != "logout")) {
			message = "Ce compte est protégé contre cette action."
			return forbidden
		}
		catalogue := items(tx)
		var log string
		switch v.Action {
		case "role":
			if v.Role != "" && v.Role != roleModerator && v.Role != roleAdmin {
				message = "Rôle inconnu."
				return forbidden
			}
			rec.Role = v.Role
			log = map[string]string{"": "Rôle retiré", roleModerator: "Nommé modérateur", roleAdmin: "Nommé administrateur"}[v.Role]
		case "ban":
			reason := strings.TrimSpace(v.Reason)
			if !text(reason, 3, 200) {
				message = "Indiquez un motif de 3 à 200 caractères."
				return forbidden
			}
			rec.Ban = &ban{Reason: reason, Since: now, Until: until(now, v.Days), By: actor.Username}
			log = "Suspendu définitivement · " + reason
			if rec.Ban.Until != nil {
				log = "Suspendu " + day(rec.Ban.Until) + " · " + reason
			}
		case "unban":
			rec.Ban = nil
			log = "Suspension levée"
		case "note":
			if !text(v.Text, 0, 500) {
				message = "Note limitée à 500 caractères."
				return forbidden
			}
			rec.Notes = strings.TrimSpace(v.Text)
			log = "Note interne modifiée"
		case "logout":
			log = "Déconnecté de toutes ses sessions"
		case "grade", "give":
			it, ok := catalogue[v.Item]
			if !ok || (it.Kind == "grade") != (v.Action == "grade") {
				message = "Objet introuvable dans le catalogue."
				return forbidden
			}
			days := it.Days
			if v.Days != 0 {
				days = max(v.Days, 0)
			}
			g := grant{ID: it.ID, Since: now, Until: until(now, days), Source: "admin", By: actor.Username}
			if v.Action == "grade" {
				rec.Grade = &g
			} else {
				rec.Items = slices.DeleteFunc(rec.Items, func(x grant) bool { return x.ID == it.ID })
				if len(rec.Items) >= 500 {
					message = "Inventaire plein."
					return forbidden
				}
				rec.Items = append(rec.Items, g)
			}
			log = "Reçoit " + it.Name + " · " + day(g.Until)
		case "ungrade":
			if rec.Grade == nil {
				message = "Aucun grade à retirer."
				return forbidden
			}
			log = "Grade retiré : " + catalogue[rec.Grade.ID].Name
			rec.Grade = nil
		case "take":
			n := len(rec.Items)
			rec.Items = slices.DeleteFunc(rec.Items, func(x grant) bool { return x.ID == v.Item })
			if len(rec.Items) == n {
				message = "Cet objet n’est pas dans l’inventaire."
				return forbidden
			}
			log = "Objet retiré : " + catalogue[v.Item].Name
		case "password":
			password = temporaryPassword()
			rec.Salt = make([]byte, 16)
			rand.Read(rec.Salt)
			rec.Hash = derive(password, rec.Salt)
			log = "Mot de passe temporaire généré"
		case "delete":
			if v.Confirm != rec.Username {
				message = "Recopiez l’identifiant du compte pour confirmer."
				return forbidden
			}
			if err := record(tx, actor.Username, "delete", rec.Username, "Compte supprimé · nation "+rec.Nation); err != nil {
				return err
			}
			return b.Delete([]byte(rec.Username))
		}
		data, err := json.Marshal(rec)
		if err != nil {
			return err
		}
		if err := b.Put([]byte(rec.Username), data); err != nil {
			return err
		}
		return record(tx, actor.Username, v.Action, rec.Username, log)
	})
	switch {
	case errors.Is(err, missing):
		a.fail(w, 404, "Compte introuvable.")
		return
	case errors.Is(err, forbidden):
		a.fail(w, 403, message)
		return
	case err != nil:
		a.fail(w, 500, "Enregistrement impossible.")
		return
	}
	if v.Action == "ban" || v.Action == "logout" || v.Action == "password" || v.Action == "delete" {
		a.dropSessions(v.Username)
	}
	if v.Action == "delete" {
		jsonOut(w, 200, map[string]bool{"deleted": true})
		return
	}
	d, err := a.detail(v.Username)
	if err != nil {
		a.fail(w, 500, "Lecture impossible.")
		return
	}
	jsonOut(w, 200, struct {
		detail
		Password string `json:"password,omitempty"`
	}{d, password})
}

// temporaryPassword : 20 caractères sans signes ambigus, à transmettre au joueur hors du jeu.
func temporaryPassword() string {
	const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"
	buf := make([]byte, 20)
	rand.Read(buf)
	for i, c := range buf {
		buf[i] = alphabet[int(c)%len(alphabet)]
	}
	return string(buf)
}

func (it item) valid(all map[string]item) bool {
	if !slug.MatchString(it.ID) || !kinds[it.Kind] || !text(it.Name, 1, 40) || !text(it.Description, 0, 300) ||
		it.Price < 0 || it.Price > 100000 || it.Days < 0 || it.Days > 3650 || (it.Color != "" && !hexColor.MatchString(it.Color)) ||
		len(it.Includes) > 50 || (it.Kind != "grade" && len(it.Includes) > 0) {
		return false
	}
	for _, id := range it.Includes {
		if inc, ok := all[id]; !ok || inc.Kind == "grade" {
			return false
		}
	}
	if old, ok := all[it.ID]; ok && old.Kind != it.Kind {
		return false // les attributions existantes dépendent du type
	}
	return true
}

func (a *app) adminCatalog(w http.ResponseWriter, r *http.Request, actor account) {
	if r.Method == "GET" {
		var list []item
		a.db.View(func(tx *bolt.Tx) error {
			for _, it := range items(tx) {
				list = append(list, it)
			}
			return nil
		})
		if list == nil {
			list = []item{}
		}
		slices.SortFunc(list, func(x, y item) int { return strings.Compare(x.Kind+x.Name, y.Kind+y.Name) })
		jsonOut(w, 200, list)
		return
	}
	if a.role(actor) != roleAdmin {
		a.fail(w, 403, "Action réservée aux administrateurs.")
		return
	}
	var it item
	if !parse(w, r, &it) {
		a.fail(w, 400, "Requête invalide.")
		return
	}
	it.Name, it.Description = strings.TrimSpace(it.Name), strings.TrimSpace(it.Description)
	if it.Includes == nil {
		it.Includes = []string{}
	}
	it.Updated = time.Now().UTC()
	created := false
	err := a.db.Update(func(tx *bolt.Tx) error {
		all := items(tx)
		if !it.valid(all) {
			return forbidden
		}
		_, exists := all[it.ID]
		created = !exists
		data, err := json.Marshal(it)
		if err != nil {
			return err
		}
		if err := tx.Bucket(catalog).Put([]byte(it.ID), data); err != nil {
			return err
		}
		what := map[bool]string{true: "Ajouté au catalogue", false: "Catalogue modifié"}[created]
		return record(tx, actor.Username, "catalog", it.ID, what+" · "+it.Name)
	})
	if errors.Is(err, forbidden) {
		a.fail(w, 400, "Objet invalide : vérifiez l’identifiant, le type, les prix et les objets inclus.")
		return
	}
	if err != nil {
		a.fail(w, 500, "Enregistrement impossible.")
		return
	}
	jsonOut(w, 200, it)
}

func (a *app) adminAudit(w http.ResponseWriter) {
	list := []entry{}
	a.db.View(func(tx *bolt.Tx) error {
		c := tx.Bucket(audit).Cursor()
		for k, v := c.Last(); k != nil && len(list) < 300; k, v = c.Prev() {
			var e entry
			if json.Unmarshal(v, &e) == nil {
				list = append(list, e)
			}
		}
		return nil
	})
	jsonOut(w, 200, list)
}

// adminAPI : toutes les routes /api/admin/. Modérateurs : suivi, signalements, joueurs et sanctions.
// Administrateurs : en plus, rôles, grades, objets, catalogue, mots de passe, suppression et journal.
func (a *app) adminAPI(w http.ResponseWriter, r *http.Request, rec account, route string) {
	if !a.staff(rec) {
		a.fail(w, 403, "Accès réservé à l’administration.")
		return
	}
	admin := a.role(rec) == roleAdmin
	switch route {
	case "GET /api/admin/monitor":
		a.monitor(w, r)
	case "GET /api/admin/reports", "POST /api/admin/reports":
		a.adminReports(w, r, rec.Username)
	case "GET /api/admin/accounts":
		a.listAccounts(w, r)
	case "GET /api/admin/account":
		d, err := a.detail(r.URL.Query().Get("u"))
		if errors.Is(err, missing) {
			a.fail(w, 404, "Compte introuvable.")
		} else if err != nil {
			a.fail(w, 500, "Lecture impossible.")
		} else {
			jsonOut(w, 200, d)
		}
	case "POST /api/admin/account":
		a.actOnAccount(w, r, rec)
	case "GET /api/admin/catalog", "POST /api/admin/catalog":
		a.adminCatalog(w, r, rec)
	case "GET /api/admin/shop", "POST /api/admin/shop":
		a.adminShop(w, r, rec)
	case "GET /api/admin/audit":
		if !admin {
			a.fail(w, 403, "Action réservée aux administrateurs.")
			return
		}
		a.adminAudit(w)
	default:
		a.fail(w, 404, "Route inconnue")
	}
}
