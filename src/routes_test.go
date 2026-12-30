package main

import (
	"hubproxy/config"
	"testing"
)

func TestDisabledModules(t *testing.T) {
	r := newTestRouter(t, `[modules]
github=false
search=false
offline=false
git=false
huggingface=false
registry=false`)
	for _, path := range []string{"/v2/", "/github.com/a/b.git/info/refs?service=git-upload-pack", "/huggingface.co/a/b", "/api/search", "/api/image/info", "/https://github.com/example/repo", "http://unknown.invalid/v2/"} {
		if w := performRequest(r, "GET", path, ""); w.Code != 404 {
			t.Errorf("%s: HTTP %d", path, w.Code)
		}
	}
}

func TestResolveRegistry(t *testing.T) {
	cfg := config.DefaultConfig()
	cfg.Registries["ghcr.io"] = config.RegistryMapping{Enabled: true}
	for _, tc := range []struct{ host, ns, path, want string }{
		{"auto", "", "library/a", "library/a"},
		{"ghcr.io", "", "org/a", "ghcr.io/org/a"},
		{"auto", "ghcr.io", "org/a", "ghcr.io/org/a"},
		{"auto", "", "ghcr.io/org/a", "ghcr.io/org/a"},
		{"docker.io", "ghcr.io", "org/a", ""},
		{"ghcr.io", "", "quay.io/org/a", ""},
		{"auto", "", "unknown.invalid/org/a", ""},
	} {
		got, ok := resolve(cfg, tc.host, tc.ns, tc.path)
		if got != tc.want || ok != (tc.want != "") {
			t.Errorf("%+v: got %q, %v", tc, got, ok)
		}
	}
	cfg.Registries["ghcr.io"] = config.RegistryMapping{}
	if _, ok := resolve(cfg, "auto", "", "ghcr.io/org/a"); ok {
		t.Fatal("disabled registry accepted")
	}
}
