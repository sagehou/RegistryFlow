package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"hubproxy/config"
)

const shared = `schema=2
sharedHosts=["example.com"]
[registries."docker.io"]
enabled=true
upstream="registry-1.docker.io"
[registries."ghcr.io"]
upstream="ghcr.io"
hosts=["gh.example.com"]
authHost="ghcr.io/token"
enabled=true
`

func writeConfig(t *testing.T, path, body string) {
	t.Helper()
	if err := os.WriteFile(path+".tmp", []byte(body), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(path+".tmp", path); err != nil {
		t.Fatal(err)
	}
}
func setup(t *testing.T, body string) *manager {
	t.Helper()
	p := filepath.Join(t.TempDir(), "config.toml")
	writeConfig(t, p, body)
	m, err := newManager(p)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { m.active.Load().svc.Close() })
	return m
}
func TestLegacyAndV2(t *testing.T) {
	t.Setenv("RATE_LIMIT", "17")
	old := setup(t, `[routes]
"example.com"="auto"
"gh.example.com"="ghcr.io"
`)
	cfg := old.active.Load().cfg
	if cfg.RateLimit.RequestLimit != 17 || cfg.Routes["gh.example.com"] != "ghcr.io" || !cfg.Registries["docker.io"].Enabled {
		t.Fatal("legacy migration")
	}
	writeConfig(t, old.path, shared)
	if err := old.reload(); err != nil {
		t.Fatal(err)
	}
	cfg = old.active.Load().cfg
	if cfg.RateLimit.RequestLimit == 17 || len(cfg.Registries) != 2 {
		t.Fatal("schema 2 inherited legacy defaults")
	}
}
func TestRejectedUpdate(t *testing.T) {
	m := setup(t, shared)
	first := m.active.Load()
	for _, body := range []string{"", "[broken", shared + "typo=true", shared + "[server]\nport=5999", shared + "[routes]\n\"other.test\"=\"auto\"", shared + "[access]\nproxy='bad'", shared + "[security]\nblackList=['nope']", shared + "[tokenCache]\ndefaultTTL='later'", strings.Replace(shared, "gh.example.com", "EXAMPLE.com", 1), shared + "[registries.'quay.io']\nhosts=['gh.example.com']\nupstream='quay.io'"} {
		writeConfig(t, m.path, body)
		if m.reload() == nil || m.active.Load() != first {
			t.Fatalf("invalid update accepted: %q", body)
		}
	}
	writeConfig(t, m.path, shared)
	if m.reload() != nil || m.active.Load() != first {
		t.Error("unchanged config rebuilt")
	}
}
func TestDisableEveryEntrance(t *testing.T) {
	m := setup(t, shared)
	w := performRequest(m, "POST", "/api/image/batch?mode=prepare", `{"images":["ghcr.io/org/image"]}`)
	var ticket struct {
		URL string `json:"download_url"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &ticket); err != nil || ticket.URL == "" {
		t.Fatal(w.Body.String())
	}
	writeConfig(t, m.path, strings.TrimSuffix(shared, "enabled=true\n")+"enabled=false\n")
	if err := m.reload(); err != nil {
		t.Fatal(err)
	}
	for path, want := range map[string]int{
		"/v2/ghcr.io/org/image/manifests/latest":                   400,
		"/v2/org/image/manifests/latest?ns=ghcr.io":                400,
		"/v2/org/image/manifests/latest?ns=ghcr.io&ns=docker.io":   400,
		"http://gh.example.com/v2/":                                404,
		"/token?service=ghcr.io":                                   403,
		"/api/image/download?mode=prepare&image=ghcr.io/org/image": 403,
		"/api/image/info?image=ghcr.io/org/image":                  403,
		ticket.URL: 403, "/v2/": 200} {
		if got := performRequest(m, "GET", path, "").Code; got != want {
			t.Errorf("%s got %d want %d", path, got, want)
		}
	}
	if !strings.Contains(performRequest(m, "GET", "/api/modules", "").Body.String(), `"ghcr.io":false`) {
		t.Error("stale UI")
	}
}

// Simulate a long transfer whose next chunk arrives after the policy changed.
func TestPinnedStream(t *testing.T) {
	m := setup(t, shared)
	old := m.active.Load()
	release := make(chan struct{})
	old.router = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "first")
		w.(http.Flusher).Flush()
		<-release
		fmt.Fprint(w, "last")
	})
	server := httptest.NewServer(m)
	defer server.Close()
	var once sync.Once
	finish := func() { once.Do(func() { close(release) }) }
	defer finish()
	resp, err := http.Get(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	buf := make([]byte, 5)
	if _, err := io.ReadFull(resp.Body, buf); err != nil || string(buf) != "first" {
		t.Fatal("stream start")
	}
	writeConfig(t, m.path, shared+"[modules]\nregistry=false")
	if err := m.reload(); err != nil {
		t.Fatal(err)
	}
	if performRequest(m, "GET", "/v2/", "").Code != 404 {
		t.Fatal("new requests saw old configuration")
	}
	finish()
	if rest, err := io.ReadAll(resp.Body); err != nil || string(rest) != "last" {
		t.Fatal("stream interrupted")
	}
}
func TestConcurrentSwitch(t *testing.T) {
	m := setup(t, shared)
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			for range 25 {
				w := performRequest(m, "GET", "/api/modules", "")
				var state struct {
					Registry   bool
					Registries map[string]bool
				}
				if json.Unmarshal(w.Body.Bytes(), &state) != nil || state.Registry != state.Registries["ghcr.io"] {
					t.Error("mixed versions")
				}
			}
		})
	}
	defer wg.Wait()
	for i := range 30 {
		writeConfig(t, m.path, shared+fmt.Sprintf("[modules]\nregistry=%t", i%2 == 0))
		if err := m.reload(); err != nil {
			t.Fatal(err)
		}
	}
}
func TestWatchRenameAndSignal(t *testing.T) {
	m := setup(t, shared)
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	hup := make(chan os.Signal, 1)
	go func() { defer close(done); m.monitor(ctx, hup, time.Hour) }()
	defer func() { cancel(); <-done }()
	for i := range 2 {
		writeConfig(t, m.path, shared+fmt.Sprintf("[rateLimit]\nrequestLimit=%d", 100+i))
		if i == 1 {
			hup <- syscall.SIGHUP
		}
		limit := time.Now().Add(5 * time.Second)
		for m.active.Load().cfg.RateLimit.RequestLimit != 100+i {
			if time.Now().After(limit) {
				t.Fatal("reload timeout")
			}
			time.Sleep(10 * time.Millisecond)
		}
	}
}
func TestSampleConfig(t *testing.T) {
	data, err := os.ReadFile("../config.toml")
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := config.Parse(data)
	if err != nil || cfg.Routes["localhost"] != "auto" || cfg.Routes["reg-ghcr.example.com"] != "ghcr.io" {
		t.Fatalf("sample: %v", err)
	}
}

func TestAllowOnlyReload(t *testing.T) {
	m := setup(t, shared)
	request := func(want int) {
		t.Helper()
		w := performRequest(m, "GET", "/api/modules", "")
		if w.Code != want {
			t.Fatalf("HTTP %d, want %d", w.Code, want)
		}
	}
	request(200)
	replace := func(rule string) error {
		if err := os.WriteFile(m.path, []byte(shared+"\n[security]\nallowOnly=true\nwhiteList="+rule+"\n"), 0600); err != nil {
			t.Fatal(err)
		}
		return m.reload()
	}
	if err := replace("['198.51.100.0/24']"); err != nil {
		t.Fatal(err)
	}
	request(403)
	if err := replace("[]"); err == nil {
		t.Fatal("accepted empty strict list")
	}
	request(403)
	if err := replace("['192.0.2.0/24']"); err != nil {
		t.Fatal(err)
	}
	request(200)
}
