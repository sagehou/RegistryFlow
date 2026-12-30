package utils

import (
	"container/list"
	"fmt"
	"net"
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

// 可信反代
var trustedProxyCIDRs = []string{
	"127.0.0.0/8",
	"10.0.0.0/8",
	"172.16.0.0/12",
	"192.168.0.0/16",
}

// ConfigureTrustedProxies 可信反代
func ConfigureTrustedProxies(router *gin.Engine) {
	_ = router.SetTrustedProxies(trustedProxyCIDRs)
}

// IPRateLimiter IP限流器结构体
type IPRateLimiter struct {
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

	whitelist := make([]*net.IPNet, 0, len(cfg.Security.WhiteList))
	for _, item := range cfg.Security.WhiteList {
		if item = strings.TrimSpace(item); item != "" {
			if !strings.Contains(item, "/") {
				if strings.Contains(item, ":") {
					item += "/128"
				} else {
					item += "/32"
				}
			}
			_, ipnet, err := net.ParseCIDR(item)
			if err == nil {
				whitelist = append(whitelist, ipnet)
			} else {
				fmt.Printf("警告: 无效的白名单IP格式: %s\n", item)
			}
		}
	}

	blacklist := make([]*net.IPNet, 0, len(cfg.Security.BlackList))
	for _, item := range cfg.Security.BlackList {
		if item = strings.TrimSpace(item); item != "" {
			if !strings.Contains(item, "/") {
				if strings.Contains(item, ":") {
					item += "/128"
				} else {
					item += "/32"
				}
			}
			_, ipnet, err := net.ParseCIDR(item)
			if err == nil {
				blacklist = append(blacklist, ipnet)
			} else {
				fmt.Printf("警告: 无效的黑名单IP格式: %s\n", item)
			}
		}
	}

	ratePerSecond := rate.Limit(float64(cfg.RateLimit.RequestLimit) / (cfg.RateLimit.PeriodHours * 3600))

	burstSize := cfg.RateLimit.RequestLimit

	limiter := &IPRateLimiter{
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

	if isIPInCIDRList(cleanIP, i.whitelist) {
		return i.whitelistLimiter, true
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
		if path == "/" || path == "/images" || path == "/search" ||
			path == "/favicon.ico" ||
			strings.HasPrefix(path, "/assets/") {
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
