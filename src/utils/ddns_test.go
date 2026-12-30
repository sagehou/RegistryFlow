package utils

import (
	"context"
	"errors"
	"github.com/gin-gonic/gin"
	"hubproxy/config"
	"net/http/httptest"
	"net/netip"
	"sync"
	"testing"
	"time"
)

func TestDynamicAllowlist(t *testing.T) {
	cfg := config.DefaultConfig()
	cfg.Security.AllowOnly = true
	cfg.Security.WhiteList = []string{"Home.Example.org.", "home.example.org", "192.0.2.0/24", "2001:db8:1::/64"}
	cfg.Security.BlackList = []string{"192.0.2.25", "198.51.100.4"}
	l := NewLimiter(cfg)
	if len(l.dns.names) != 1 {
		t.Fatal("duplicate domain")
	}
	check := func(ip string, expected bool) {
		t.Helper()
		_, allowed := l.GetLimiter(ip)
		if allowed != expected {
			t.Fatalf("%s: allowed=%v", ip, allowed)
		}
	}
	check("192.0.2.2", true)
	check("192.0.2.25", false)
	check("2001:db8:1::1", true)
	check("198.51.100.1", false)
	lookup := func(_ context.Context, network, name string) ([]netip.Addr, error) {
		if name != "home.example.org." || network != "ip" {
			return nil, errors.New("unexpected query")
		}
		return []netip.Addr{netip.MustParseAddr("::ffff:198.51.100.1"), netip.MustParseAddr("2001:db8::1"), netip.MustParseAddr("198.51.100.4")}, nil
	}
	l.dns.refresh(t.Context(), lookup)
	check("198.51.100.1", true)
	check("2001:db8::1", true)
	check("2001:db8::2", false)
	check("198.51.100.4", false)
	if l.dns.matches("198.51.100.1", time.Now().Add(80*time.Second)) {
		t.Fatal("stale grant")
	}
	l.dns.refresh(t.Context(), func(context.Context, string, string) ([]netip.Addr, error) {
		return []netip.Addr{netip.MustParseAddr("198.51.100.2")}, nil
	})
	check("198.51.100.1", false)
	check("198.51.100.2", true)
	l.dns.refresh(t.Context(), func(context.Context, string, string) ([]netip.Addr, error) { return nil, context.DeadlineExceeded })
	check("198.51.100.2", false)
	check("192.0.2.2", true)
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() { l.dns.refresh(t.Context(), lookup) })
		wg.Go(func() { l.DNSStatus(); l.GetLimiter("198.51.100.1") })
	}
	wg.Wait()
}

func TestSourcePolicy(t *testing.T) {
	t.Setenv("TRUSTED_PROXY_IP", "172.30.214.2")
	cfg := config.DefaultConfig()
	cfg.Security.WhiteList = []string{"192.0.2.0/24"}
	cfg.Security.AllowOnly = true
	r := gin.New()
	ConfigureTrustedProxies(r)
	r.Use(RateLimitMiddleware(NewLimiter(cfg)))
	for _, path := range []string{"/", "/ready", "/api/modules", "/v2/", "/assets/app.js"} {
		r.GET(path, func(c *gin.Context) { c.Status(200) })
		for _, tc := range []struct {
			peer, client string
			want         int
		}{
			{"172.30.214.2:9000", "192.0.2.23", 200},
			{"172.30.214.2:9000", "198.51.100.12", 403},
			{"172.30.214.5:9000", "192.0.2.23", 403},
		} {
			req := httptest.NewRequest("GET", path, nil)
			req.RemoteAddr = tc.peer
			req.Header.Set("X-Forwarded-For", tc.client)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code != tc.want {
				t.Fatalf("%s %v got %d", path, tc, w.Code)
			}
		}
	}
	cfg.Security.AllowOnly = false
	l := NewLimiter(cfg)
	if _, ok := l.GetLimiter("198.51.100.1"); !ok {
		t.Fatal("legacy policy changed")
	}
}
