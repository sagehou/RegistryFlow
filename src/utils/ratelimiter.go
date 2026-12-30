package utils

import (
	"container/list"
	"net"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
	"hubproxy/config"
)

const (
	MaxIPCacheSize = 10000
)

// Only a configured direct peer may supply the client IP.
func ConfigureTrustedProxies(router *gin.Engine) {
	router.RemoteIPHeaders = []string{"X-Forwarded-For"}
	var peers []string
	if ip := net.ParseIP(os.Getenv("TRUSTED_PROXY_IP")); ip != nil {
		peers = []string{ip.String()}
	}
	_ = router.SetTrustedProxies(peers)
}

// IPRateLimiter IP限流器结构体
type IPRateLimiter struct {
	allowOnly        bool
	dns              ddnsPolicy
	recent           list.List
	ips              map[string]*rateLimiterEntry
	mu               *sync.RWMutex
	r                rate.Limit
	b                int
	whitelist        []*net.IPNet
	blacklist        []*net.IPNet
	whitelistLimiter *rate.Limiter // 全局共享的白名单限流器
}

// rateLimiterEntry 限流器条目
type rateLimiterEntry struct {
	limiter    *rate.Limiter
	node       *list.Element
	lastAccess time.Time
}

func NewLoginLimiter() *IPRateLimiter {
	return &IPRateLimiter{ips: make(map[string]*rateLimiterEntry), mu: &sync.RWMutex{}, r: rate.Every(3 * time.Second), b: 10}
}

func NewLimiter(cfg *config.AppConfig) *IPRateLimiter {

	whitelist, names := parseNetworks(cfg.Security.WhiteList)
	blacklist, _ := parseNetworks(cfg.Security.BlackList)
	ratePerSecond := rate.Limit(float64(cfg.RateLimit.RequestLimit) / (cfg.RateLimit.PeriodHours * 3600))

	burstSize := cfg.RateLimit.RequestLimit

	limiter := &IPRateLimiter{
		allowOnly: cfg.Security.AllowOnly, dns: ddnsPolicy{names: names},
		ips:              make(map[string]*rateLimiterEntry),
		mu:               &sync.RWMutex{},
		r:                ratePerSecond,
		b:                burstSize,
		whitelist:        whitelist,
		blacklist:        blacklist,
		whitelistLimiter: rate.NewLimiter(rate.Inf, burstSize),
	}

	return limiter
}
func (i *IPRateLimiter) Cleanup() {
	i.mu.Lock()
	defer i.mu.Unlock()
	now := time.Now()
	for ip, e := range i.ips {
		if now.Sub(e.lastAccess) > 2*time.Hour && e.limiter.TokensAt(now) >= float64(i.b) {
			i.recent.Remove(e.node)
			delete(i.ips, ip)
		}
	}

}

// extractIPFromAddress 从地址中提取纯IP
func extractIPFromAddress(address string) string {
	if host, _, err := net.SplitHostPort(address); err == nil {
		return host
	}
	return address
}

// normalizeIPForRateLimit 标准化IP地址用于限流
func normalizeIPForRateLimit(ipStr string) string {
	ip := net.ParseIP(ipStr)
	if ip == nil {
		return ipStr
	}

	if ip.To4() != nil {
		return ipStr
	}

	ipv6 := ip.To16()
	for i := 8; i < 16; i++ {
		ipv6[i] = 0
	}
	return ipv6.String() + "/64"
}

// isIPInCIDRList 检查IP是否在CIDR列表中
func isIPInCIDRList(ip string, cidrList []*net.IPNet) bool {
	cleanIP := extractIPFromAddress(ip)
	parsedIP := net.ParseIP(cleanIP)
	if parsedIP == nil {
		return false
	}

	for _, cidr := range cidrList {
		if cidr.Contains(parsedIP) {
			return true
		}
	}
	return false
}

// GetLimiter 获取指定IP的限流器
func (i *IPRateLimiter) GetLimiter(ip string) (*rate.Limiter, bool) {
	cleanIP := extractIPFromAddress(ip)

	if isIPInCIDRList(cleanIP, i.blacklist) {
		return nil, false
	}

	if isIPInCIDRList(cleanIP, i.whitelist) || i.dns.matches(cleanIP, time.Now()) {
		return i.whitelistLimiter, true
	}

	if i.allowOnly {
		return nil, false
	}
	normalizedIP := normalizeIPForRateLimit(cleanIP)

	now := time.Now()

	i.mu.Lock()
	defer i.mu.Unlock()
	if entry := i.ips[normalizedIP]; entry != nil {
		entry.lastAccess = now
		i.recent.MoveToFront(entry.node)
		return entry.limiter, true
	}
	if len(i.ips) >= MaxIPCacheSize {
		oldest := i.recent.Back()
		delete(i.ips, oldest.Value.(string))
		i.recent.Remove(oldest)
	}
	entry := &rateLimiterEntry{limiter: rate.NewLimiter(i.r, i.b), lastAccess: now, node: i.recent.PushFront(normalizedIP)}
	i.ips[normalizedIP] = entry
	return entry.limiter, true
}

// RateLimitMiddleware 速率限制中间件
func RateLimitMiddleware(limiter *IPRateLimiter) gin.HandlerFunc {
	return func(c *gin.Context) {
		path := c.Request.URL.Path
		if path == "/ready" && net.ParseIP(extractIPFromAddress(c.Request.RemoteAddr)).IsLoopback() {
			c.Next()
			return
		}
		cleanIP := extractIPFromAddress(c.ClientIP())
		ipLimiter, allowed := limiter.GetLimiter(cleanIP)
		if !allowed {
			c.JSON(403, gin.H{
				"error": "您已被限制访问",
			})
			c.Abort()
			return
		}

		if path == "/" || path == "/images" || path == "/search" || path == "/favicon.ico" || strings.HasPrefix(path, "/assets/") {
			c.Next()
			return
		}
		if !ipLimiter.Allow() {
			c.JSON(429, gin.H{
				"error": "请求频率过快，暂时限制访问",
			})
			c.Abort()
			return
		}

		c.Next()
	}
}
