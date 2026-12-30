package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"strings"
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
	expected := sha256.Sum256([]byte(password))
	failures := rate.NewLimiter(rate.Every(3*time.Second), 10)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		user, pass, ok := r.BasicAuth()
		got := sha256.Sum256([]byte(pass))
		if !ok || user != "admin" || subtle.ConstantTimeCompare(expected[:], got[:]) != 1 {
			if !failures.Allow() {
				problem(w, 429, "too_many_attempts")
				return
			}
			w.Header().Set("WWW-Authenticate", `Basic realm="RegistryFlow"`)
			problem(w, 401, "unauthorized")
			return
		}
		// Require a non-simple request for mutations. No cross-origin preflight support.
		if r.Method != "GET" && r.Method != "HEAD" && r.Header.Get("X-RegistryFlow-Admin") != "1" {
			problem(w, 403, "admin_header_required")
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func (m *manager) status(w http.ResponseWriter, r *http.Request) {
	m.mu.Lock()
	g := m.active.Load()
	status := map[string]any{"revision": g.version, "schema": g.cfg.Schema, "managed": m.history != nil, "rejected": m.rejected, "version": Version, "diskMatches": unchanged(m.path, m.last)}
	m.mu.Unlock()
	respond(w, 200, status)
}

// Project legacy defaults and environment overrides into a portable v2 document.
// The route index is derived, never serialized.
func (m *manager) effective(w http.ResponseWriter, r *http.Request) {
	g := m.active.Load()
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
