package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLoadConfigUsesConfigPathAndEnvOverrides(t *testing.T) {
	path := filepath.Join(t.TempDir(), "custom.toml")
	data := []byte(`
[server]
host = "127.0.0.1"
port = 5999

[access]
proxy = "socks5://127.0.0.1:1080"
`)
	if err := os.WriteFile(path, data, 0644); err != nil {
		t.Fatal(err)
	}

	t.Setenv("CONFIG_PATH", path)
	t.Setenv("SERVER_PORT", "6001")
	t.Setenv("ACCESS_PROXY", "")

	cfg, err := Read()
	if err != nil {
		t.Fatal(err)
	}

	if cfg.Server.Host != "127.0.0.1" {
		t.Fatalf("Server.Host = %q", cfg.Server.Host)
	}
	if cfg.Server.Port != 6001 {
		t.Fatalf("Server.Port = %d, want 6001", cfg.Server.Port)
	}
	if cfg.Access.Proxy != "" {
		t.Fatalf("Access.Proxy = %q, want empty override", cfg.Access.Proxy)
	}
}

func TestSourceRules(t *testing.T) {
	for _, tc := range []struct {
		rule  string
		valid bool
	}{
		{"whiteList=['192.0.2.3','192.0.2.0/24','2001:db8::/64','Home.Example.com.']", true},
		{"whiteList=['*.example.com']", false},
		{"whiteList=['https://example.com']", false},
		{"whiteList=['999.0.0.1']", false},
		{"whiteList=['192.0.2.0/33']", false},
		{"blackList=['example.com']", false},
		{"allowOnly=true", false},
	} {
		_, err := Parse([]byte("schema=2\n[security]\n" + tc.rule))
		if (err == nil) != tc.valid {
			t.Errorf("%s: %v", tc.rule, err)
		}
	}
}
