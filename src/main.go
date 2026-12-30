package main

import (
	"embed"
	"encoding/json"
	"fmt"
	"log"
	"mime"
	"net/http"
	"os"
	"path"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/net/http2"
	"golang.org/x/net/http2/h2c"
	"hubproxy/config"
	"hubproxy/handlers"
	"hubproxy/utils"
)

//go:embed all:dist
var staticFiles embed.FS

var (
	serviceStartTime = time.Now()
)

var Version = "dev"

func init() {
	for ext, typ := range map[string]string{
		".js":    "application/javascript; charset=utf-8",
		".mjs":   "application/javascript; charset=utf-8",
		".woff":  "font/woff",
		".woff2": "font/woff2",
		".map":   "application/json",
	} {
		_ = mime.AddExtensionType(ext, typ)
	}
}

func contentTypeFor(filename string) string {
	if ct := mime.TypeByExtension(path.Ext(filename)); ct != "" {
		return ct
	}
	return "application/octet-stream"
}

func serveEmbedFile(c *gin.Context, filename string) {
	data, err := staticFiles.ReadFile(filename)
	if err != nil {
		c.Status(http.StatusNotFound)
		return
	}
	c.Data(http.StatusOK, contentTypeFor(filename), data)
}

func serveSPA(c *gin.Context) {
	serveEmbedFile(c, "dist/index.html")
}

func registerFrontendRoutes(router *gin.Engine, cfg *config.AppConfig) {
	if !cfg.Server.EnableFrontend {
		notFound := func(c *gin.Context) { c.Status(http.StatusNotFound) }
		router.GET("/", notFound)
		router.GET("/images", notFound)
		router.GET("/search", notFound)
		router.GET("/assets/*filepath", notFound)
		router.GET("/favicon.ico", notFound)
		return
	}

	router.GET("/", serveSPA)
	if cfg.Modules.Offline {
		router.GET("/images", serveSPA)
	}
	if cfg.Modules.Search && cfg.Registries["docker.io"].Enabled {
		router.GET("/search", serveSPA)
	}
	router.GET("/favicon.ico", func(c *gin.Context) {
		serveEmbedFile(c, "dist/favicon.ico")
	})
	router.GET("/assets/*filepath", func(c *gin.Context) {
		filepath := strings.TrimPrefix(c.Param("filepath"), "/")
		if filepath == "" || strings.Contains(filepath, "..") {
			c.Status(http.StatusNotFound)
			return
		}
		serveEmbedFile(c, path.Join("dist/assets", filepath))
	})
}

func buildRouter(cfg *config.AppConfig, svc *handlers.Service, limiter *utils.IPRateLimiter) *gin.Engine {
	router := gin.Default()
	router.Use(measure)
	utils.ConfigureTrustedProxies(router)

	router.Use(gin.CustomRecovery(func(c *gin.Context, recovered interface{}) {
		log.Printf("Panic 已恢复: %v", recovered)
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "Internal server error",
			"code":  "INTERNAL_ERROR",
		})
	}))

	// Reserve the admin namespace, including when the GitHub catch-all is enabled.
	router.Use(func(c *gin.Context) {
		if c.Request.URL.Path == "/api/v1" || strings.HasPrefix(c.Request.URL.Path, "/api/v1/") {
			c.AbortWithStatus(http.StatusNotFound)
		}
	})
	router.Use(hostGate(cfg))
	router.Use(utils.RateLimitMiddleware(limiter))
	initHealthRoutes(router)
	router.GET("/api/modules", func(c *gin.Context) {
		registries := map[string]bool{}
		target := c.GetString("target")
		for id, r := range cfg.Registries {
			registries[id] = cfg.Modules.Registry && r.Enabled && (target == "auto" || id == target)
		}
		c.Header("Cache-Control", "no-store")
		c.JSON(200, gin.H{
			"registries":  registries,
			"target":      target,
			"registry":    cfg.Modules.Registry,
			"git":         cfg.Modules.Git,
			"github":      cfg.Modules.GitHub,
			"huggingface": cfg.Modules.HuggingFace,
			"offline":     cfg.Modules.Offline,
			"search":      cfg.Modules.Search && cfg.Registries["docker.io"].Enabled,
		})
	})
	if cfg.Modules.Offline {
		svc.InitImageTarRoutes(router)
	}
	if cfg.Modules.Search && cfg.Registries["docker.io"].Enabled {
		svc.RegisterSearchRoute(router)
	}
	registerFrontendRoutes(router, cfg)
	if cfg.Modules.Registry {
		router.GET("/token", svc.ProxyDockerAuthGin)
		router.GET("/token/*path", svc.ProxyDockerAuthGin)
		router.GET("/v2/*path", registry(cfg, svc))
		router.HEAD("/v2/*path", registry(cfg, svc))
	}
	router.NoRoute(downloadGate(cfg, svc))
	return router
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "-healthcheck" {
		addr := os.Getenv("HEALTH_ADDR")
		if addr == "" {
			addr = "127.0.0.1:5000"
		}
		client := http.Client{Timeout: 3 * time.Second, Transport: &http.Transport{}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		resp, err := client.Get("http://" + addr + "/ready")
		if err != nil {
			log.Fatal(err)
		}
		defer resp.Body.Close()
		var state struct {
			Ready   bool
			Service string
		}
		if resp.StatusCode != 200 || json.NewDecoder(resp.Body).Decode(&state) != nil || !state.Ready || state.Service != "registryflow" {
			log.Fatal("not ready")
		}
		return
	}
	gin.SetMode(gin.ReleaseMode)
	manager, err := newManager(config.FilePath())
	if err != nil {
		log.Fatal(err)
	}
	if err := startAdmin(manager); err != nil {
		log.Fatal(err)
	}
	cfg := manager.active.Load().cfg
	go manager.watch()
	var router http.Handler = manager

	fmt.Printf("RegistryFlow 启动成功\n")
	fmt.Printf("监听地址: %s:%d\n", cfg.Server.Host, cfg.Server.Port)
	fmt.Printf("限流令牌桶: 容量 %d，补满耗时 %g 小时\n", cfg.RateLimit.RequestLimit, cfg.RateLimit.PeriodHours)
	if cfg.Server.EnableH2C {
		fmt.Printf("H2c: 已启用\n")
	}
	fmt.Printf("版本号: %s\n", Version)
	fmt.Printf("项目地址: https://github.com/sagehou/RegistryFlow\n")

	server := &http.Server{
		Addr:         fmt.Sprintf("%s:%d", cfg.Server.Host, cfg.Server.Port),
		ReadTimeout:  60 * time.Second,
		WriteTimeout: 30 * time.Minute,
		IdleTimeout:  120 * time.Second,
	}

	if cfg.Server.EnableH2C {
		server.Handler = h2c.NewHandler(router, &http2.Server{
			MaxConcurrentStreams:         250,
			IdleTimeout:                  300 * time.Second,
			MaxReadFrameSize:             4 << 20,
			MaxUploadBufferPerConnection: 8 << 20,
			MaxUploadBufferPerStream:     2 << 20,
		})
	} else {
		server.Handler = router
	}

	if err := server.ListenAndServe(); err != nil {
		log.Fatal(err)
	}
}

func formatDuration(d time.Duration) string {
	if d < time.Minute {
		return fmt.Sprintf("%d秒", int(d.Seconds()))
	}
	if d < time.Hour {
		return fmt.Sprintf("%d分钟%d秒", int(d.Minutes()), int(d.Seconds())%60)
	}
	if d < 24*time.Hour {
		return fmt.Sprintf("%d小时%d分钟", int(d.Hours()), int(d.Minutes())%60)
	}

	days := int(d.Hours()) / 24
	hours := int(d.Hours()) % 24
	return fmt.Sprintf("%d天%d小时", days, hours)
}

func getUptimeInfo() (time.Duration, float64, string) {
	uptime := time.Since(serviceStartTime)
	return uptime, uptime.Seconds(), formatDuration(uptime)
}

func initHealthRoutes(router *gin.Engine) {
	router.GET("/ready", func(c *gin.Context) {
		_, uptimeSec, uptimeHuman := getUptimeInfo()
		c.JSON(http.StatusOK, gin.H{
			"ready":           true,
			"service":         "registryflow",
			"version":         Version,
			"start_time_unix": serviceStartTime.Unix(),
			"uptime_sec":      uptimeSec,
			"uptime_human":    uptimeHuman,
		})
	})
}
