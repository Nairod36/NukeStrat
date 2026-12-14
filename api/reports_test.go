package main

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	bolt "go.etcd.io/bbolt"
)

const sample = `{"version":"0.4.9","reason":"abuse","note":"Insultes","reporter":"Ouessant","target":"Brest · 2","tick":420,"players":3,
"evidence":[{"tick":400,"channel":"private","text":"message"}]}`

func deposit(t *testing.T, a *app, body string, proxied bool) int {
	t.Helper()
	r := httptest.NewRequest("POST", "http://127.0.0.1:8789/internal/report", strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	if proxied {
		r.Header.Set("X-Real-IP", "203.0.113.9")
	}
	w := httptest.NewRecorder()
	a.internal(w, r)
	return w.Code
}

func TestReports(t *testing.T) {
	a := testApp(t)
	if code := deposit(t, a, sample, false); code != 201 {
		t.Fatal(code)
	}
	if code := deposit(t, a, sample, true); code != 403 {
		t.Fatal("relayé par le proxy", code)
	}
	for _, bad := range []string{
		strings.Replace(sample, `"abuse"`, `"toString"`, 1),
		strings.Replace(sample, `"private"`, `"secret"`, 1),
		strings.Replace(sample, `"tick":420`, `"tick":420,"admin":true`, 1),
		strings.Replace(sample, `"Insultes"`, `"`+strings.Repeat("é", 281)+`"`, 1),
		sample + sample,
	} {
		if code := deposit(t, a, bad, false); code != 400 {
			t.Fatal(bad, code)
		}
	}
	// La route n'existe pas sur l'interface publique.
	call(t, a, "internal/report", sample, nil, 404)

	call(t, a, "admin/reports", "", nil, 401)
	c := call(t, a, "register", login, nil, 200).Result().Cookies()[0]
	call(t, a, "admin/reports", "", c, 403)
	call(t, a, "admin/reports", `{"id":1,"done":true}`, c, 403)
	rec, _ := a.lookup("escale")
	a.admin = rec.ID
	var list struct {
		Open    int      `json:"open"`
		Reports []report `json:"reports"`
	}
	if json.Unmarshal(call(t, a, "admin/reports", "", c, 200).Body.Bytes(), &list) != nil || list.Open != 1 || len(list.Reports) != 1 {
		t.Fatal(list)
	}
	got := list.Reports[0]
	if got.ID != 1 || got.Done || got.Target != "Brest · 2" || got.Evidence[0].Text != "message" || got.Received.IsZero() {
		t.Fatal(got)
	}
	call(t, a, "admin/reports", `{"id":1}`, c, 400)
	call(t, a, "admin/reports", `{"id":9,"done":true}`, c, 404)
	call(t, a, "admin/reports", `{"id":1,"done":true}`, c, 200)
	if json.Unmarshal(call(t, a, "admin/reports", "", c, 200).Body.Bytes(), &list) != nil || list.Open != 0 || !list.Reports[0].Done {
		t.Fatal("état")
	}
}

func TestReportsKept(t *testing.T) {
	a := testApp(t)
	for i := range reportsKept + 5 {
		a.limits = map[string]window{}
		if code := deposit(t, a, strings.Replace(sample, `"tick":420`, fmt.Sprintf(`"tick":%d`, i), 1), false); code != 201 {
			t.Fatal(code)
		}
	}
	a.db.View(func(tx *bolt.Tx) error {
		b := tx.Bucket(reports)
		k, _ := b.Cursor().First()
		if n := b.Stats().KeyN; n != reportsKept || string(k) != string(key(6)) {
			t.Fatal(n, k)
		}
		return nil
	})
}
