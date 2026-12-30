package main

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"hubproxy/utils"
	"io"
	"io/fs"
	"log"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/pelletier/go-toml/v2"
	"golang.org/x/time/rate"
)

const (
	maxDocument = 1 << 20
	maskedProxy = "__REGISTRYFLOW_KEEP_PROXY__"
)

func startAdmin(m *manager) error {
	mode := os.Getenv("ADMIN_MODE")
	if mode == "" || mode == "off" {
		return nil
	}
	if mode != "managed" && mode != "readonly" {
		return errors.New("ADMIN_MODE must be off, readonly or managed")
	}
	path := os.Getenv("ADMIN_PASSWORD_FILE")
	raw, err := os.ReadFile(path)
	if err != nil {
		return errors.New("cannot read ADMIN_PASSWORD_FILE")
	}
	password := strings.TrimRight(string(raw), "\r\n")
	if len(password) < 24 || len(password) > 256 || strings.ContainsAny(password, "\n\r") {
		return errors.New("admin password must be a single line of 24 to 256 bytes")
	}
	if mode == "managed" {
		if err := enableHistory(m); err != nil {
			return err
		}
	}
	addr := os.Getenv("ADMIN_ADDR")
	if addr == "" {
		addr = "127.0.0.1:5001"
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	server := &http.Server{Handler: adminHandler(m, password), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: time.Minute, MaxHeaderBytes: 16384}
	log.Printf("admin API %s on %s", mode, listener.Addr())
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	return nil
}

func respond(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func problem(w http.ResponseWriter, status int, code string) {
	respond(w, status, map[string]string{"error": code})
}

// No administrator routes or credentials are registered with the public Gin engine.
func adminHandler(m *manager, password string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/status", m.status)
	mux.HandleFunc("GET /api/v1/config", m.document)
	mux.HandleFunc("GET /api/v1/config/effective", m.effective)
	mux.HandleFunc("POST /api/v1/config/validate", m.change)
	mux.HandleFunc("PUT /api/v1/config", m.change)
	mux.HandleFunc("GET /api/v1/history", m.historyList)
	mux.HandleFunc("GET /api/v1/history/{id}", m.document)
	mux.HandleFunc("POST /api/v1/history/{id}/rollback", m.change)
	mux.HandleFunc("GET /api/v1/metrics", metrics)
	expected := sha256.Sum256([]byte(password))
	failures := utils.NewLoginLimiter()
	global := rate.NewLimiter(10, 100)
	trusted, _ := netip.ParseAddr(os.Getenv("ADMIN_TRUSTED_PROXY_IP"))
	var mu sync.Mutex
	sessions := map[string]time.Time{}
	files, _ := fs.Sub(staticFiles, "dist/admin")
	ui := http.FileServerFS(files)
	protection := http.NewCrossOriginProtection()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
		if protection.Check(r) != nil {
			problem(w, 403, "cross_origin")
			return
		}
		if r.Method == "GET" && (r.URL.Path == "/" || strings.HasPrefix(r.URL.Path, "/assets/")) {
			ui.ServeHTTP(w, r)
			return
		}
		cookie := http.Cookie{Name: "rf_session", Path: "/api/v1/", HttpOnly: true, SameSite: http.SameSiteStrictMode, Secure: r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https" || os.Getenv("ADMIN_SECURE_COOKIE") == "true"}
		old, _ := r.Cookie(cookie.Name)
		now := time.Now()
		if r.URL.Path == "/api/v1/login" && r.Method == "POST" {
			r.Body = http.MaxBytesReader(w, r.Body, 4096)
			if r.ParseForm() != nil {
				problem(w, 400, "invalid_form")
				return
			}
			got := sha256.Sum256([]byte(r.PostForm.Get("password")))
			if r.PostForm.Get("username") != "admin" || subtle.ConstantTimeCompare(expected[:], got[:]) != 1 {
				bucket, _ := failures.GetLimiter(loginIP(r, trusted))
				if !bucket.Allow() || !global.Allow() {
					problem(w, 429, "too_many_attempts")
					return
				}
				if strings.Contains(r.Header.Get("Accept"), "text/html") {
					http.Redirect(w, r, "/?failed", 303)
					return
				}
				problem(w, 401, "unauthorized")
				return
			}
			cookie.Value = rand.Text()
			mu.Lock()
			for id, end := range sessions {
				if !now.Before(end) {
					delete(sessions, id)
				}
			}
			if old != nil {
				delete(sessions, old.Value)
			}
			if len(sessions) >= 128 {
				mu.Unlock()
				problem(w, 429, "session_limit")
				return
			}
			sessions[cookie.Value] = now.Add(8 * time.Hour)
			mu.Unlock()
			http.SetCookie(w, &cookie)
			http.Redirect(w, r, "/", 303)
			return
		}
		if old == nil {
			problem(w, 401, "unauthorized")
			return
		}
		mu.Lock()
		valid := now.Before(sessions[old.Value])
		mu.Unlock()
		if !valid {
			problem(w, 401, "unauthorized")
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" && r.Header.Get("X-RegistryFlow-Admin") != "1" {
			problem(w, 403, "admin_header_required")
			return
		}
		if r.Method == "POST" && r.URL.Path == "/api/v1/logout" {
			mu.Lock()
			delete(sessions, old.Value)
			mu.Unlock()
			cookie.MaxAge = -1
			http.SetCookie(w, &cookie)
			w.WriteHeader(204)
			return
		}
		mux.ServeHTTP(w, r)
	})
}
func (m *manager) status(w http.ResponseWriter, r *http.Request) {
	m.mu.Lock()
	g := m.active.Load()
	status := map[string]any{"revision": g.version, "schema": g.cfg.Schema, "managed": m.history != nil, "rejected": m.rejected, "version": Version, "diskMatches": unchanged(m.path, m.last)}
	status["ddns"] = g.limiter.DNSStatus()
	m.mu.Unlock()
	respond(w, 200, status)
}

// Project legacy defaults and environment overrides into a portable v2 document.
// The route index is derived, never serialized.
func (m *manager) effective(w http.ResponseWriter, r *http.Request) {
	g := m.active.Load()
	w.Header().Set("ETag", g.etag)
	cfg := *g.cfg
	cfg.Schema = 2
	if cfg.Access.Proxy != "" {
		cfg.Access.Proxy = maskedProxy
	}
	data, err := toml.Marshal(cfg)
	if err != nil {
		problem(w, 500, "document_unavailable")
		return
	}
	w.Header().Set("Content-Type", "application/toml; charset=utf-8")
	w.Write(data)
}

// Preserve comments and formatting for ordinary files. When masking credentials
// re-encode parsed TOML rather than trying to redact multiline strings with regexes.
func proxyDocument(data []byte, previous []byte, redact bool) ([]byte, error) {
	var doc map[string]any
	if err := toml.Unmarshal(data, &doc); err != nil {
		return nil, err
	}
	rewrite := false
	for key, value := range doc {
		if !strings.EqualFold(key, "access") {
			continue
		}
		table, _ := value.(map[string]any)
		for field, item := range table {
			if !strings.EqualFold(field, "proxy") {
				continue
			}
			proxy, ok := item.(string)
			if !ok {
				return nil, errInvalid
			}
			if redact && proxy != "" {
				table[field] = maskedProxy
				rewrite = true
			} else if !redact && proxy == maskedProxy {
				// Never persist a proxy inherited from the legacy ACCESS_PROXY environment.
				var old struct {
					Access struct {
						Proxy string `toml:"proxy"`
					} `toml:"access"`
				}
				if err := toml.Unmarshal(previous, &old); err != nil || old.Access.Proxy == "" {
					return nil, errInvalid
				}
				table[field] = old.Access.Proxy
				rewrite = true
			}
		}
	}
	if rewrite {
		return toml.Marshal(doc)
	}
	return data, nil
}

func (m *manager) document(w http.ResponseWriter, r *http.Request) {
	m.mu.Lock()
	data := m.last
	tag := m.active.Load().etag
	var err error
	if id := r.PathValue("id"); id != "" {
		if m.history == nil {
			err = errHistory
		} else {
			data, err = m.history.read(id)
		}
		tag = ""
	}
	m.mu.Unlock()
	if err != nil {
		problem(w, 404, "snapshot_not_found")
		return
	}
	safe, err := proxyDocument(data, nil, true)
	if err != nil {
		problem(w, 500, "document_unavailable")
		return
	}
	if tag != "" {
		w.Header().Set("ETag", tag)
	}
	w.Header().Set("Content-Type", "application/toml; charset=utf-8")
	w.Write(safe)
}

func (m *manager) historyList(w http.ResponseWriter, r *http.Request) {
	if m.history == nil {
		problem(w, 403, "readonly")
		return
	}
	m.mu.Lock()
	items, err := m.history.list()
	m.mu.Unlock()
	if err != nil {
		problem(w, 500, "history_unavailable")
		return
	}
	respond(w, 200, items)
}

func (m *manager) change(w http.ResponseWriter, r *http.Request) {
	validate := r.URL.Path == "/api/v1/config/validate"
	if !validate && m.history == nil {
		problem(w, 403, "readonly")
		return
	}
	var data []byte
	var err error
	id := r.PathValue("id")
	if id == "" {
		typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if typ != "application/toml" {
			problem(w, 415, "toml_required")
			return
		}
		data, err = io.ReadAll(http.MaxBytesReader(w, r.Body, maxDocument))
		if err != nil {
			problem(w, 413, "invalid_or_large_body")
			return
		}
	}
	status, result, tag := m.edit(data, id, r.Header.Get("If-Match"), validate)
	if tag != "" {
		w.Header().Set("ETag", tag)
	}
	respond(w, status, result)
}

func (m *manager) edit(data []byte, id, match string, validate bool) (int, map[string]any, string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	fail := func(status int, code string) (int, map[string]any, string) {
		return status, map[string]any{"error": code}, ""
	}
	current := m.active.Load()
	if !validate {
		if m.history == nil {
			return fail(403, "readonly")
		}
		if match == "" {
			return fail(428, "if_match_required")
		}
		if match != current.etag {
			return fail(412, "stale_revision")
		}
		if !unchanged(m.path, m.last) {
			return fail(409, "disk_changed")
		}
	}
	source := "api"
	var err error
	if id != "" {
		source = "rollback"
		data, err = m.history.read(id)
		if err != nil {
			return fail(404, "snapshot_not_found")
		}
	} else {
		data, err = proxyDocument(data, m.last, false)
		if err != nil {
			return fail(422, "invalid_toml")
		}
	}
	if validate {
		_, err = m.validate(data)
	} else {
		err = m.applyLocked(data, source)
	}
	switch {
	case errors.Is(err, errRestart):
		return fail(409, "restart_required")
	case errors.Is(err, errConflict):
		return fail(409, "disk_changed")
	case err != nil && (validate || errors.Is(err, errInvalid)):
		return 422, map[string]any{"error": "invalid_config", "detail": fmt.Sprint(err)}, ""
	case err != nil:
		log.Printf("admin commit failed: %v", err)
		return fail(500, "write_failed")
	}
	g := m.active.Load()
	return 200, map[string]any{"valid": true, "revision": g.version, "changed": g != current}, g.etag
}

// Only accept the last hop appended by the explicitly pinned Traefik peer.
func loginIP(r *http.Request, trusted netip.Addr) string {
	peer, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	if trusted.IsValid() && peer.Addr().Unmap() == trusted.Unmap() {
		chain := strings.Join(r.Header.Values("X-Forwarded-For"), ",")
		if ip, err := netip.ParseAddr(strings.TrimSpace(chain[strings.LastIndex(chain, ",")+1:])); err == nil {
			return ip.Unmap().String()
		}
	}
	return peer.Addr().Unmap().String()
}
