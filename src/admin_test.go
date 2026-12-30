package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"hubproxy/config"
)

const testPassword = "local-only-test-secret-123456"
const adminBase = "/api/v1/"

func request(h http.Handler, method, path, tag, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, adminBase+path, strings.NewReader(body))
	r.AddCookie(loginCookie(h))
	r.Header.Set("Content-Type", "application/toml")
	r.Header.Set("X-RegistryFlow-Admin", "1")
	if tag != "" {
		r.Header.Set("If-Match", tag)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}
func adminTest(t *testing.T, body string) (*manager, http.Handler) {
	t.Helper()
	m := setup(t, body)
	if err := enableHistory(m); err != nil {
		t.Fatal(err)
	}
	return m, adminHandler(m, testPassword)
}
func requireCode(t *testing.T, w *httptest.ResponseRecorder, want int) {
	t.Helper()
	if w.Code != want {
		t.Fatalf("got %d, wanted %d, body %s", w.Code, want, w.Body.String())
	}
}
func TestAdminSeparation(t *testing.T) {
	m := setup(t, shared)
	h := adminHandler(m, testPassword)
	for _, path := range []string{"status", "config", "config/effective", "history"} {
		requireCode(t, performRequest(h, "GET", adminBase+path, ""), 401)
		if request(m, "GET", path, "", "").Code < 400 {
			t.Fatal("admin reachable on public server")
		}
	}
	r := httptest.NewRequest("PUT", adminBase+"config", nil)
	r.SetBasicAuth("admin", testPassword)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	requireCode(t, w, 401)
	r.AddCookie(loginCookie(h))
	w = httptest.NewRecorder()
	h.ServeHTTP(w, r)
	requireCode(t, w, 403)
	requireCode(t, request(h, "GET", "config", "", ""), 200)
	requireCode(t, request(h, "POST", "config/validate", "", shared), 200)
	requireCode(t, request(h, "PUT", "config", "", shared), 403)
	requireCode(t, request(h, "POST", "history/bad/rollback", "", ""), 403)
	requireCode(t, request(h, "GET", "history", "", ""), 403)
	t.Setenv("ADMIN_MODE", "managed")
	t.Setenv("ADMIN_PASSWORD_FILE", filepath.Join(t.TempDir(), "missing"))
	if startAdmin(m) == nil {
		t.Fatal("accepted missing credential")
	}
}
func TestAPICommitAndRollback(t *testing.T) {
	m, h := adminTest(t, shared)
	get := request(h, "GET", "config", "", "")
	tag := get.Header().Get("ETag")
	if tag == "" || get.Body.String() != shared {
		t.Fatal("missing config or ETag")
	}
	next := shared + "[modules]\nregistry=false\n"
	requireCode(t, request(h, "POST", "config/validate", "", next), 200)
	requireCode(t, request(h, "PUT", "config", "", next), 428)
	requireCode(t, request(h, "PUT", "config", tag, "[bad"), 422)
	requireCode(t, request(h, "PUT", "config", tag, shared+"[server]\nport=5009"), 409)
	if m.active.Load().version != 1 {
		t.Fatal("validation changed live state")
	}
	w := request(h, "PUT", "config", tag, next)
	requireCode(t, w, 200)
	requireCode(t, performRequest(m, "GET", "/v2/", ""), 404)
	requireCode(t, request(h, "PUT", "config", tag, shared), 412)
	var items []historyItem
	if err := json.Unmarshal(request(h, "GET", "history", "", "").Body.Bytes(), &items); err != nil || len(items) != 1 {
		t.Fatal("missing history")
	}
	path := "history/" + items[0].ID
	if request(h, "GET", path, "", "").Body.String() != shared {
		t.Fatal("wrong snapshot")
	}
	restarted, err := newManager(m.path)
	if err != nil {
		t.Fatal(err)
	}
	if err := enableHistory(restarted); err != nil {
		t.Fatal(err)
	}
	defer func() { restarted.active.Load().svc.Close() }()
	h = adminHandler(restarted, testPassword)
	requireCode(t, performRequest(restarted, "GET", "/v2/", ""), 404)
	requireCode(t, request(h, "POST", path+"/rollback", w.Header().Get("ETag"), ""), 412)
	requireCode(t, request(h, "POST", path+"/rollback", restarted.active.Load().etag, ""), 200)
	requireCode(t, performRequest(restarted, "GET", "/v2/", ""), 200)
	if !unchanged(m.path, []byte(shared)) {
		t.Fatal("rollback not persisted")
	}
	history, err := restarted.history.list()
	if err != nil || len(history) != 2 || history[0].Source != "rollback" {
		t.Fatal("rollback not reversible")
	}
}
func TestExternalAndCompetingEdits(t *testing.T) {
	m, h := adminTest(t, shared)
	tag := m.active.Load().etag
	writeConfig(t, m.path, "[bad")
	requireCode(t, request(h, "PUT", "config", tag, shared), 409)
	if m.reload() == nil || !m.rejected || m.active.Load().etag != tag {
		t.Fatal("bad file changed state")
	}
	writeConfig(t, m.path, shared+"# SSH")
	if err := m.reload(); err != nil {
		t.Fatal(err)
	}
	requireCode(t, request(h, "PUT", "config", tag, shared), 412)
	tag = m.active.Load().etag
	var wg sync.WaitGroup
	codes := make(chan int, 8)
	for i := range 8 {
		wg.Go(func() { codes <- request(h, "PUT", "config", tag, fmt.Sprintf("%s# client %d", shared, i)).Code })
	}
	wg.Wait()
	close(codes)
	count := 0
	for code := range codes {
		if code == 200 {
			count++
		} else if code != 412 {
			t.Fatal(code)
		}
	}
	if count != 1 {
		t.Fatalf("%d simultaneous writers committed", count)
	}
}
func TestHistoryRetentionAndFailures(t *testing.T) {
	m, h := adminTest(t, shared)
	for n := range 13 {
		writeConfig(t, m.path, fmt.Sprintf("%s# %d", shared, n))
		if err := m.reload(); err != nil {
			t.Fatal(err)
		}
	}
	items, err := m.history.list()
	if err != nil || len(items) != 10 || items[0].Source != "file" {
		t.Fatal("retention")
	}
	name := filepath.Join(m.history.dir, items[0].ID)
	fi, err := os.Stat(name)
	if err != nil || fi.Mode().Perm() != 0600 {
		t.Fatal("unsafe snapshot mode")
	}
	if err := os.WriteFile(name, []byte(shared), 0600); err != nil {
		t.Fatal(err)
	}
	tag := m.active.Load().etag
	requireCode(t, request(h, "POST", "history/"+items[0].ID+"/rollback", tag, ""), 404)
	if err := os.Rename(m.history.dir, m.history.dir+".old"); err != nil {
		t.Fatal(err)
	}
	requireCode(t, request(h, "PUT", "config", tag, shared), 500)
	if m.active.Load().etag != tag || !unchanged(m.path, m.last) {
		t.Fatal("partial commit")
	}
}
func TestMaskedConfig(t *testing.T) {
	const secret = "socks5://user:private-value@127.0.0.1:1080"
	m, h := adminTest(t, shared+"[access]\nproxy='"+secret+"'\n")
	raw := request(h, "GET", "config", "", "")
	for _, resp := range []*httptest.ResponseRecorder{raw, request(h, "GET", "config/effective", "", "")} {
		requireCode(t, resp, 200)
		if bytes.Contains(resp.Body.Bytes(), []byte("private-value")) || !strings.Contains(resp.Body.String(), maskedProxy) {
			t.Fatal("proxy not masked")
		}
	}
	w := request(h, "PUT", "config", raw.Header().Get("ETag"), raw.Body.String()+"\n[modules]\ngit=false\n")
	requireCode(t, w, 200)
	if m.active.Load().cfg.Access.Proxy != secret || m.active.Load().cfg.Modules.Git {
		t.Fatal("secret or update lost")
	}
	items, _ := m.history.list()
	if strings.Contains(request(h, "GET", "history/"+items[0].ID, "", "").Body.String(), "private-value") {
		t.Fatal("history secret")
	}
}
func TestLegacyEffective(t *testing.T) {
	t.Setenv("MAX_IMAGES", "11")
	_, h := adminTest(t, "[routes]\n'example.com'='auto'\n")
	w := request(h, "GET", "config/effective", "", "")
	cfg, err := config.Parse(w.Body.Bytes())
	if err != nil || cfg.Schema != 2 || cfg.Download.MaxImages != 11 || cfg.Routes["example.com"] != "auto" {
		t.Fatalf("effective config: %v", err)
	}
}

func loginCookie(h http.Handler) *http.Cookie {
	r := httptest.NewRequest("POST", adminBase+"login", strings.NewReader("username=admin&password="+testPassword))
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 303 {
		return &http.Cookie{Name: "invalid", Value: "failed"}
	}
	return w.Result().Cookies()[0]
}
func TestSessionLifecycle(t *testing.T) {
	_, h := adminTest(t, shared)
	c := loginCookie(h)
	if !c.HttpOnly || c.SameSite != http.SameSiteStrictMode {
		t.Fatal("cookie flags")
	}
	do := func(origin string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", adminBase+"logout", nil)
		r.Header.Set("X-RegistryFlow-Admin", "1")
		r.Header.Set("Origin", origin)
		r.AddCookie(c)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	requireCode(t, do("https://other.invalid"), 403)
	requireCode(t, do(""), 204)
	requireCode(t, do(""), 401)
}

func TestAdminFormLogin(t *testing.T) {
	_, h := adminTest(t, shared)
	login := func(password, origin string, prior *http.Cookie) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", adminBase+"login", strings.NewReader("username=admin&password="+password))
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Forwarded-Proto", "https")
		if prior != nil {
			r.AddCookie(prior)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	failed := login("invalid", "", nil)
	requireCode(t, failed, 401)
	if failed.Header().Get("WWW-Authenticate") != "" || len(failed.Result().Cookies()) != 0 {
		t.Fatal("unexpected Basic challenge or cookie")
	}
	requireCode(t, login(testPassword, "https://other.invalid", nil), 403)
	old := loginCookie(h)
	w := login(testPassword, "", old)
	requireCode(t, w, 303)
	fresh := w.Result().Cookies()[0]
	if !fresh.Secure || fresh.Value == old.Value {
		t.Fatal("session was not rotated securely")
	}
	for cookie, want := range map[*http.Cookie]int{old: 401, fresh: 200} {
		r := httptest.NewRequest("GET", adminBase+"metrics", nil)
		r.AddCookie(cookie)
		w = httptest.NewRecorder()
		h.ServeHTTP(w, r)
		requireCode(t, w, want)
	}
}

func TestLoginFailureIsolation(t *testing.T) {
	t.Setenv("ADMIN_TRUSTED_PROXY_IP", "10.1.1.1")
	_, h := adminTest(t, shared)
	attempt := func(peer, forwarded, password string) int {
		r := httptest.NewRequest("POST", adminBase+"login", strings.NewReader("username=admin&password="+password))
		r.RemoteAddr = peer + ":1000"
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		r.Header.Set("X-Forwarded-For", forwarded)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	for range 10 {
		if attempt("10.1.1.1", "192.0.2.3", "wrong") != 401 {
			t.Fatal("early limit")
		}
	}
	if attempt("10.1.1.1", "192.0.2.5, 192.0.2.3", "wrong") != 429 || attempt("10.1.1.1", "192.0.2.5", "wrong") != 401 || attempt("192.0.2.3", "192.0.2.5", "wrong") != 429 || attempt("192.0.2.3", "", testPassword) != 303 {
		t.Fatal("unexpected throttle scope")
	}
}
