package main

import (
	"encoding/json"
	bolt "go.etcd.io/bbolt"
	"io"
	"net/http"
	"runtime"
	"time"
)

type roomStats struct {
	Version    string `json:"version"`
	Simulation string `json:"simulation"`
	Playing    int    `json:"playing"`
	Waiting    int    `json:"waiting"`
	Players    int    `json:"players"`
	Viewers    int    `json:"viewers"`
	Lag        int    `json:"lagMs"`
	Peak       int    `json:"peakLag"`
	Uptime     int64  `json:"uptime"`
	Memory     int    `json:"memoryMiB"`
}

var local = &http.Client{Timeout: 1500 * time.Millisecond, Transport: &http.Transport{}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (a *app) monitor(w http.ResponseWriter, r *http.Request) {
	var count int
	if err := a.db.View(func(tx *bolt.Tx) error { count = tx.Bucket(accounts).Stats().KeyN; return nil }); err != nil {
		a.fail(w, 500, "Statistiques indisponibles.")
		return
	}
	var rooms *roomStats
	req, err := http.NewRequestWithContext(r.Context(), "GET", a.rooms, nil)
	if err == nil {
		if res, e := local.Do(req); e == nil {
			defer res.Body.Close()
			var data roomStats
			if res.StatusCode == 200 && json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&data) == nil && data.Simulation != "" {
				rooms = &data
			}
		}
	}
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	a.mu.Lock()
	sessions := len(a.sessions)
	a.mu.Unlock()
	jsonOut(w, 200, map[string]any{"rooms": rooms, "accounts": count, "sessions": sessions, "requests": a.requests.Load(), "denied": a.denied.Load(),
		"uptime": int(time.Since(a.started).Seconds()), "heapMiB": m.Alloc >> 20, "now": time.Now().UTC()})
}
