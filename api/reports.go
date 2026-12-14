package main

import (
	"encoding/binary"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"time"
	"unicode/utf8"

	bolt "go.etcd.io/bbolt"
)

// Signalements de la radio. Le serveur de salons les dépose sur une écoute interne,
// jamais relayée par le proxy public, et seule l'administration peut les lire.
var reports = []byte("reports")

const reportsKept = 2000

var reasons = map[string]bool{"abuse": true, "hate": true, "sexual": true, "spam": true, "cheat": true, "other": true}
var channels = map[string]bool{"all": true, "allies": true, "private": true}

type evidence struct {
	Tick    int    `json:"tick"`
	Channel string `json:"channel"`
	Text    string `json:"text"`
}
type reportIn struct {
	Version  string     `json:"version"`
	Reason   string     `json:"reason"`
	Note     string     `json:"note"`
	Reporter string     `json:"reporter"`
	Target   string     `json:"target"`
	Tick     int        `json:"tick"`
	Players  int        `json:"players"`
	Evidence []evidence `json:"evidence"`
}
type report struct {
	ID       uint64    `json:"id"`
	Received time.Time `json:"received"`
	Done     bool      `json:"done"`
	reportIn
}

func text(s string, min, max int) bool {
	n := utf8.RuneCountInString(s)
	return utf8.ValidString(s) && n >= min && n <= max
}
func (v reportIn) valid() bool {
	if !reasons[v.Reason] || !text(v.Version, 1, 20) || !text(v.Note, 0, 280) || !text(v.Reporter, 1, 40) || !text(v.Target, 1, 40) ||
		v.Tick < 0 || v.Players < 1 || v.Players > 16 || len(v.Evidence) > 20 {
		return false
	}
	for _, e := range v.Evidence {
		if e.Tick < 0 || !channels[e.Channel] || !text(e.Text, 1, 140) {
			return false
		}
	}
	return true
}
func key(id uint64) []byte {
	return binary.BigEndian.AppendUint64(nil, id)
}

// internal sert uniquement 127.0.0.1:NS_INTERNAL_PORT. Une requête portant les en-têtes du proxy est refusée.
func (a *app) internal(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Content-Type", "application/json; charset=utf-8")
	h.Set("Cache-Control", "no-store")
	if r.Method != "POST" || r.URL.Path != "/internal/report" {
		a.fail(w, 404, "Route inconnue")
		return
	}
	if r.Header.Get("X-Forwarded-For") != "" || r.Header.Get("X-Real-IP") != "" || r.Header.Get("Origin") != "" {
		a.fail(w, 403, "Route interne")
		return
	}
	if !a.allow("reports", 120, time.Minute) {
		a.fail(w, 429, "Trop de signalements.")
		return
	}
	var v reportIn
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10))
	d.DisallowUnknownFields()
	if d.Decode(&v) != nil || d.Decode(new(any)) != io.EOF || !v.valid() {
		a.fail(w, 400, "Signalement invalide.")
		return
	}
	if v.Evidence == nil {
		v.Evidence = []evidence{}
	}
	var id uint64
	err := a.db.Update(func(tx *bolt.Tx) error {
		b := tx.Bucket(reports)
		id, _ = b.NextSequence()
		data, err := json.Marshal(report{ID: id, Received: time.Now().UTC(), reportIn: v})
		if err != nil {
			return err
		}
		if err := b.Put(key(id), data); err != nil {
			return err
		}
		// Les numéros se suivent : ne garder que les reportsKept derniers.
		c := b.Cursor()
		for k, _ := c.First(); k != nil && binary.BigEndian.Uint64(k)+reportsKept <= id; k, _ = c.First() {
			if err := c.Delete(); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		a.fail(w, 500, "Enregistrement impossible.")
		return
	}
	jsonOut(w, 201, map[string]uint64{"id": id})
}

// adminReports liste les 200 signalements les plus récents, ou change l'état de l'un d'eux.
func (a *app) adminReports(w http.ResponseWriter, r *http.Request, by string) {
	if r.Method == "POST" {
		var v struct {
			ID   uint64 `json:"id"`
			Done *bool  `json:"done"`
		}
		if !parse(w, r, &v) || v.Done == nil {
			a.fail(w, 400, "Requête invalide.")
			return
		}
		var found report
		err := a.db.Update(func(tx *bolt.Tx) error {
			b := tx.Bucket(reports)
			data := b.Get(key(v.ID))
			if data == nil {
				return missing
			}
			if err := json.Unmarshal(data, &found); err != nil {
				return err
			}
			found.Done = *v.Done
			data, err := json.Marshal(found)
			if err != nil {
				return err
			}
			if err := b.Put(key(v.ID), data); err != nil {
				return err
			}
			what := map[bool]string{true: "Signalement traité", false: "Signalement rouvert"}[found.Done]
			return record(tx, by, "report", found.Target, what+" · n° "+strconv.FormatUint(found.ID, 10))
		})
		if err == missing {
			a.fail(w, 404, "Signalement introuvable.")
			return
		}
		if err != nil {
			a.fail(w, 500, "Enregistrement impossible.")
			return
		}
		jsonOut(w, 200, found)
		return
	}
	list := []report{}
	open := 0
	err := a.db.View(func(tx *bolt.Tx) error {
		c := tx.Bucket(reports).Cursor()
		for k, data := c.Last(); k != nil; k, data = c.Prev() {
			var rep report
			if err := json.Unmarshal(data, &rep); err != nil {
				return err
			}
			if !rep.Done {
				open++
			}
			if len(list) < 200 {
				list = append(list, rep)
			}
		}
		return nil
	})
	if err != nil {
		a.fail(w, 500, "Lecture impossible.")
		return
	}
	jsonOut(w, 200, map[string]any{"open": open, "reports": list})
}
