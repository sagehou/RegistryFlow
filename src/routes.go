package main

import (
	"fmt"
	"net"
	"strings"

	"github.com/gin-gonic/gin"
	"hubproxy/config"
	"hubproxy/handlers"
)

func validateRoutes(cfg *config.AppConfig) error {
	if len(cfg.Routes) == 0 {
		return fmt.Errorf("missing [routes]")
	}
	for host, target := range cfg.Routes {
		if host == "" || strings.ToLower(host) != host || strings.ContainsAny(host, " /:*") {
			return fmt.Errorf("invalid host %q", host)
		}
		if target != "auto" && target != "docker.io" && !cfg.Registries[target].Enabled {
			return fmt.Errorf("%s: unknown or disabled registry %q", host, target)
		}
	}
	return nil
}

func hostGate(cfg *config.AppConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		host := c.Request.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		target, ok := cfg.Routes[strings.ToLower(host)]
		if !ok && c.Request.URL.Path != "/ready" {
			c.AbortWithStatus(404)
			return
		}
		c.Set("target", target)
	}
}

// Resolve a repository before passing the canonical path to HubProxy.
func resolve(cfg *config.AppConfig, target, ns, path string) (string, bool) {
	first, rest, slash := strings.Cut(path, "/")
	if slash && (strings.ContainsAny(first, ".:") || first == "localhost") {
		if ns != "" && ns != first {
			return "", false
		}
		ns, path = first, rest
	}
	if target == "auto" {
		target = "docker.io"
		if ns != "" {
			target = ns
		}
	}
	if ns != "" && ns != target {
		return "", false
	}
	if target == "docker.io" {
		head, _, _ := strings.Cut(path, "/")
		if strings.ContainsAny(head, ".:") {
			return "", false
		}
		return path, true
	}
	if !cfg.Registries[target].Enabled {
		return "", false
	}
	return target + "/" + path, true
}

func registry(cfg *config.AppConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		u := c.Request.URL
		if u.Path != "/v2/" {
			q := u.Query()
			p, ok := resolve(cfg, c.GetString("target"), q.Get("ns"), strings.TrimPrefix(u.Path, "/v2/"))
			if !ok || len(q["ns"]) > 1 {
				c.AbortWithStatus(400)
				return
			}
			q.Del("ns")
			u.RawQuery = q.Encode()
			u.Path, u.RawPath = "/v2/"+p, ""
		}
		handlers.ProxyDockerRegistryGin(c)
	}
}

// Only expose Git's read-only smart HTTP endpoints. Never accept receive-pack.
func downloadGate(cfg *config.AppConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		r := c.Request
		raw := strings.TrimLeft(r.URL.Path, "/")
		raw = strings.TrimPrefix(strings.TrimPrefix(raw, "https://"), "http://")
		host, rest, ok := strings.Cut(raw, "/")
		if !ok || host == "api" || host == "v2" || host == "token" {
			c.Status(404)
			return
		}
		allowed := cfg.Modules.GitHub && (r.Method == "GET" || r.Method == "HEAD")
		if host == "huggingface.co" || host == "cdn-lfs.hf.co" {
			allowed = cfg.Modules.HuggingFace && (r.Method == "GET" || r.Method == "HEAD")
		}
		if host == "github.com" {
			parts := strings.SplitN(rest, "/", 3)
			if len(parts) == 3 {
				endpoint := parts[2]
				if strings.HasPrefix(endpoint, "info") || strings.HasPrefix(endpoint, "git-") {
					allowed = cfg.Modules.Git && ((endpoint == "info/refs" && r.Method == "GET" && r.URL.RawQuery == "service=git-upload-pack") ||
						(endpoint == "git-upload-pack" && r.Method == "POST" && r.URL.RawQuery == ""))
				}
			}
		}
		if !allowed {
			c.Status(404)
			return
		}
		handlers.GitHubProxyHandler(c)
	}
}
