package utils

import (
	"net"
	"net/http"
	"net/url"
	"time"

	"hubproxy/config"
)

// NewClients never mutates process-wide proxy settings.
func NewClients(cfg *config.AppConfig) (*http.Client, *http.Client) {
	proxy := http.ProxyFromEnvironment
	if cfg.Access.Proxy != "" {
		u, _ := url.Parse(cfg.Access.Proxy) // validated before runtime construction
		proxy = http.ProxyURL(u)
	}
	globalHTTPClient := &http.Client{
		Transport: &http.Transport{
			Proxy: proxy,
			DialContext: (&net.Dialer{
				Timeout:   30 * time.Second,
				KeepAlive: 30 * time.Second,
			}).DialContext,
			MaxIdleConns:          1000,
			MaxIdleConnsPerHost:   1000,
			IdleConnTimeout:       90 * time.Second,
			TLSHandshakeTimeout:   10 * time.Second,
			ExpectContinueTimeout: 1 * time.Second,
			ResponseHeaderTimeout: 300 * time.Second,
		},
	}

	searchHTTPClient := &http.Client{
		Timeout: 10 * time.Second,
		Transport: &http.Transport{
			Proxy: proxy,
			DialContext: (&net.Dialer{
				Timeout:   5 * time.Second,
				KeepAlive: 30 * time.Second,
			}).DialContext,
			MaxIdleConns:        100,
			MaxIdleConnsPerHost: 10,
			IdleConnTimeout:     90 * time.Second,
			TLSHandshakeTimeout: 5 * time.Second,
			DisableCompression:  false,
		},
	}
	return globalHTTPClient, searchHTTPClient
}
