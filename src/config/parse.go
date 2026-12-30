package config

import (
	"bytes"
	"errors"
	"fmt"
	"math"
	"net"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/google/go-containerregistry/pkg/name"
	"github.com/pelletier/go-toml/v2"
)

func Read() (*AppConfig, error) {
	data, err := os.ReadFile(FilePath())
	if err != nil {
		return nil, err
	}
	return Parse(data)
}

// Parse constructs a fresh snapshot. Only legacy configs inherit built-in registries.
func Parse(data []byte) (*AppConfig, error) {
	var header struct {
		Schema int `toml:"schema"`
	}
	if err := toml.Unmarshal(data, &header); err != nil {
		return nil, errors.New("invalid TOML syntax")
	}
	cfg := DefaultConfig()
	if header.Schema == 2 {
		cfg.Registries = make(map[string]RegistryMapping)
	} else if header.Schema != 0 && header.Schema != 1 {
		return nil, errors.New("unsupported schema")
	}
	input := struct {
		*AppConfig
		LegacyRoutes map[string]string `toml:"routes"`
	}{AppConfig: cfg}
	if err := toml.NewDecoder(bytes.NewReader(data)).DisallowUnknownFields().Decode(&input); err != nil {
		var missing *toml.StrictMissingError
		if errors.As(err, &missing) && len(missing.Errors) > 0 {
			return nil, fmt.Errorf("unknown setting %s", strings.Join(missing.Errors[0].Key(), "."))
		}
		return nil, errors.New("invalid TOML field type")
	}
	if cfg.Schema < 2 {
		if cfg.SharedHosts != nil {
			return nil, errors.New("sharedHosts requires schema 2")
		}
		for _, reg := range cfg.Registries {
			if reg.Hosts != nil {
				return nil, errors.New("hosts requires schema 2")
			}
		}
		for host, target := range input.LegacyRoutes {
			if target == "auto" {
				cfg.SharedHosts = append(cfg.SharedHosts, host)
				continue
			}
			reg, ok := cfg.Registries[target]
			if !ok {
				return nil, fmt.Errorf("unknown registry %q", target)
			}
			reg.Hosts = append(reg.Hosts, host)
			cfg.Registries[target] = reg
		}
		overrideFromEnv(cfg)
		cfg.Schema = 1
	} else if input.LegacyRoutes != nil {
		return nil, errors.New("schema 2 cannot contain legacy routes")
	}
	cfg.Routes = make(map[string]string)
	if err := cfg.validate(); err != nil {
		return nil, err
	}
	return cfg, nil
}

var label = regexp.MustCompile("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")

func validHost(h string) bool {
	if len(h) > 253 {
		return false
	}
	if net.ParseIP(h) != nil {
		return true
	}
	for _, part := range strings.Split(h, ".") {
		if !label.MatchString(part) {
			return false
		}
	}
	return true
}
func (cfg *AppConfig) validate() error {
	if cfg.Server.Port < 1 || cfg.Server.Port > 65535 || cfg.Server.FileSize <= 0 || cfg.Download.MaxImages <= 0 || cfg.RateLimit.RequestLimit <= 0 || cfg.RateLimit.PeriodHours <= 0 || math.IsNaN(cfg.RateLimit.PeriodHours) || math.IsInf(cfg.RateLimit.PeriodHours, 0) {
		return errors.New("invalid server, download or rate limit")
	}
	if d, err := time.ParseDuration(cfg.TokenCache.DefaultTTL); err != nil || d <= 0 {
		return errors.New("invalid tokenCache.defaultTTL")
	}
	if cfg.Security.AllowOnly && len(cfg.Security.WhiteList) == 0 {
		return errors.New("security.allowOnly requires a nonempty whiteList")
	}
	names := map[string]bool{}
	for index, list := range [][]string{cfg.Security.WhiteList, cfg.Security.BlackList} {
		for _, entry := range list {
			addr := strings.TrimSpace(entry)
			if _, _, err := net.ParseCIDR(addr); err == nil || net.ParseIP(addr) != nil {
				continue
			}
			name := strings.ToLower(strings.TrimSuffix(addr, "."))
			dot := strings.LastIndexByte(name, '.')
			if index != 0 || dot < 1 || !validHost(name) || strings.Trim(name[dot+1:], "0123456789") == "" {
				return fmt.Errorf("invalid security address %q", addr)
			}
			names[name] = true
		}
	}
	if len(names) > 16 {
		return errors.New("security.whiteList supports at most 16 DNS names")
	}
	if p := cfg.Access.Proxy; p != "" {
		u, err := url.Parse(p)
		if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https" && u.Scheme != "socks5" && u.Scheme != "socks5h") {
			return errors.New("invalid access.proxy")
		}
	}
	add := func(h, id string) error {
		h = strings.ToLower(h)
		if !validHost(h) {
			return fmt.Errorf("invalid host %q", h)
		}
		if other, ok := cfg.Routes[h]; ok {
			return fmt.Errorf("host %s assigned to both %s and %s", h, id, other)
		}
		cfg.Routes[h] = id
		return nil
	}
	for _, h := range cfg.SharedHosts {
		if err := add(h, "auto"); err != nil {
			return err
		}
	}
	for id, reg := range cfg.Registries {
		if id == "auto" || !validHost(id) || (!strings.Contains(id, ".") && id != "localhost") {
			return fmt.Errorf("invalid registry %q", id)
		}
		if _, err := name.NewRegistry(reg.Upstream, name.StrictValidation); err != nil || reg.Upstream == "" || strings.ContainsAny(reg.Upstream, "/@?# ") {
			return fmt.Errorf("invalid upstream for %q", id)
		}
		if reg.AuthHost != "" {
			u, err := url.Parse("https://" + reg.AuthHost)
			if err != nil || u.Hostname() == "" || u.User != nil || strings.Contains(reg.AuthHost, "://") {
				return fmt.Errorf("invalid authHost for %q", id)
			}
		}
		for _, h := range reg.Hosts {
			if err := add(h, id); err != nil {
				return err
			}
		}
	}
	return nil
}
