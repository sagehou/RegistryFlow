package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"reflect"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/fsnotify/fsnotify"
	"hubproxy/config"
	"hubproxy/handlers"
	"hubproxy/utils"
)

// Every request pins one generation, including its routes, policy and transports.
type generation struct {
	cfg     *config.AppConfig
	svc     *handlers.Service
	limiter *utils.IPRateLimiter
	router  http.Handler
	version uint64
}

type manager struct {
	path   string
	mu     sync.Mutex // serializes writers only
	last   []byte
	active atomic.Pointer[generation]
}

func newManager(path string) (*manager, error) {
	m := &manager{path: path}
	if err := m.reload(); err != nil {
		return nil, err
	}
	return m, nil
}

func (m *manager) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	g := m.active.Load()
	defer func() {
		// A request still in progress at swap time may return a connection to its pool later.
		if m.active.Load() != g {
			g.svc.Close()
		}
	}()
	g.router.ServeHTTP(w, r)
}

func (m *manager) reload() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	data, err := os.ReadFile(m.path)
	if err != nil {
		return err
	}
	prev := m.active.Load()
	if prev != nil && bytes.Equal(data, m.last) {
		return nil
	}
	cfg, err := config.Parse(data)
	if err != nil {
		return err
	}
	if len(cfg.Routes) == 0 {
		return errors.New("at least one shared or dedicated host is required")
	}
	next := &generation{cfg: cfg, version: 1}
	if prev != nil {
		old := prev.cfg.Server
		if old.Host != cfg.Server.Host || old.Port != cfg.Server.Port || old.EnableH2C != cfg.Server.EnableH2C {
			return errors.New("host, port or H2C changed: restart required; entire update rejected")
		}
		if cfg.RateLimit == prev.cfg.RateLimit && reflect.DeepEqual(cfg.Security, prev.cfg.Security) {
			next.limiter = prev.limiter
		}
		next.version = prev.version + 1
	}
	if next.limiter == nil {
		next.limiter = utils.NewLimiter(cfg)
	}
	next.svc = handlers.NewService(cfg)
	next.router = buildRouter(cfg, next.svc, next.limiter)
	m.last = data
	m.active.Store(next)
	if prev != nil {
		prev.svc.Close()
	}
	log.Printf("configuration active: revision=%d schema=%d", next.version, cfg.Schema)
	return nil
}

func (m *manager) watch() {
	hup := make(chan os.Signal, 1)
	signal.Notify(hup, syscall.SIGHUP)
	defer signal.Stop(hup)
	m.monitor(context.Background(), hup, 10*time.Second)
}

// Watch the parent directory for atomic saves and projected ConfigMap replacements.
// Poll as a fallback on filesystems that miss events.
func (m *manager) monitor(ctx context.Context, hup <-chan os.Signal, interval time.Duration) {
	var events <-chan fsnotify.Event
	var failures <-chan error
	w, err := fsnotify.NewWatcher()
	if err == nil {
		defer w.Close()
		err = w.Add(filepath.Dir(m.path))
		if err == nil {
			events, failures = w.Events, w.Errors
		}
	}
	if err != nil {
		log.Printf("configuration watch unavailable, polling: %v", err)
	}
	poll := time.NewTicker(interval)
	defer poll.Stop()
	cleanup := time.NewTicker(5 * time.Minute)
	defer cleanup.Stop()
	delay := time.NewTimer(0)
	defer delay.Stop()
	var lastError string
	apply := func() {
		if err := m.reload(); err != nil {
			msg := fmt.Sprint(err)
			if msg != lastError {
				log.Printf("configuration rejected; retaining revision %d: %s", m.active.Load().version, msg)
			}
			lastError = msg
		} else {
			lastError = ""
		}
	}
	for {
		select {
		case <-ctx.Done():
			return
		case e, ok := <-events:
			if !ok {
				events = nil
				continue
			}
			if filepath.Clean(e.Name) == filepath.Clean(m.path) || filepath.Base(e.Name) == "..data" {
				delay.Reset(250 * time.Millisecond)
			}
		case err, ok := <-failures:
			if !ok {
				failures = nil
				continue
			}
			log.Printf("configuration watcher: %v", err)
			delay.Reset(250 * time.Millisecond)
		case <-delay.C:
			apply()
		case <-hup:
			apply()
		case <-poll.C:
			apply()
		case <-cleanup.C:
			current := m.active.Load()
			current.svc.Cleanup()
			current.limiter.Cleanup()
		}
	}
}
