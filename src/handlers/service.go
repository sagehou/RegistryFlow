package handlers

import (
	"net/http"
	"time"

	"github.com/google/go-containerregistry/pkg/name"
	"hubproxy/config"
	"hubproxy/utils"
)

// Each router captures one Service. Never replace dependencies inside a live router.
type Service struct {
	cfg                  *config.AppConfig
	client, searchClient *http.Client
	access               utils.AccessController
	docker               DockerProxy
	streamer             *ImageStreamer
	cache                utils.UniversalCache
	searchCache          Cache
	single, batch        *DownloadDebouncer
}

func NewService(cfg *config.AppConfig) *Service {
	s := &Service{
		cfg:         cfg,
		access:      utils.AccessController{Config: cfg},
		searchCache: Cache{data: make(map[string]cacheEntry), maxSize: maxCacheSize},
		single:      NewDownloadDebouncer(5 * time.Second),
		batch:       NewDownloadDebouncer(time.Minute),
	}
	s.client, s.searchClient = utils.NewClients(cfg)
	if hub := cfg.Registries["docker.io"]; hub.Enabled {
		s.docker.registry, _ = name.NewRegistry(hub.Upstream)
		s.docker.options = s.createUpstreamOptions(hub)
	}
	s.streamer = s.newStreamer()
	return s
}
func (s *Service) Close()   { s.client.CloseIdleConnections(); s.searchClient.CloseIdleConnections() }
func (s *Service) Cleanup() { s.cache.Cleanup(); s.searchCache.Cleanup() }

func (s *Service) checkOffline(image string) (bool, string) {
	ref, err := name.ParseReference(image)
	if err != nil {
		return false, "invalid image reference"
	}
	id := registryID(ref)
	reg, ok := s.cfg.Registries[id]
	if (!ok && s.cfg.Schema == 2) || (ok && !reg.Enabled) {
		return false, "registry unavailable"
	}
	return s.access.CheckDockerAccess(image)
}

func registryID(ref name.Reference) string {
	id := ref.Context().RegistryStr()
	if id == "index.docker.io" || id == "registry-1.docker.io" {
		id = "docker.io"
	}
	return id
}
