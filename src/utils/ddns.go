package utils

import (
	"context"
	"log"
	"net"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

func parseNetworks(entries []string) (networks []*net.IPNet, names []string) {
	seen := map[string]bool{}
	for _, raw := range entries {
		s := strings.TrimSpace(raw)
		if addr := net.ParseIP(s); addr != nil {
			bits := 128
			if v4 := addr.To4(); v4 != nil {
				bits = 32
				addr = v4
			}
			networks = append(networks, &net.IPNet{IP: addr, Mask: net.CIDRMask(bits, bits)})
		} else if _, network, err := net.ParseCIDR(s); err == nil {
			networks = append(networks, network)
		} else {
			name := strings.ToLower(strings.TrimSuffix(s, "."))
			if !seen[name] {
				names = append(names, name)
				seen[name] = true
			}
		}
	}
	return
}

type dnsSnapshot struct {
	addresses map[netip.Addr]bool
	byName    map[string][]string
	expires   time.Time
}
type ddnsPolicy struct {
	names    []string
	snapshot atomic.Pointer[dnsSnapshot]
	busy     atomic.Bool
}

func (d *ddnsPolicy) matches(ip string, now time.Time) bool {
	current := d.snapshot.Load()
	if current == nil || !now.Before(current.expires) {
		return false
	}
	addr, err := netip.ParseAddr(ip)
	return err == nil && current.addresses[addr.Unmap()]
}

// DNS work is independent of the request path. Only the current configuration
// is scheduled for subsequent refreshes.
func (i *IPRateLimiter) RefreshDNS() {
	d := &i.dns
	if len(d.names) == 0 || !d.busy.CompareAndSwap(false, true) {
		return
	}
	go func() {
		defer d.busy.Store(false)
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		d.refresh(ctx, net.DefaultResolver.LookupNetIP)
	}()
}

func (d *ddnsPolicy) refresh(ctx context.Context, lookup func(context.Context, string, string) ([]netip.Addr, error)) {
	next := &dnsSnapshot{byName: make(map[string][]string), addresses: make(map[netip.Addr]bool)}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, name := range d.names {
		wg.Go(func() {
			ips, err := lookup(ctx, "ip", name+".")
			if err != nil || len(ips) == 0 {
				log.Printf("allowlist DNS unavailable: %s", name)
				return
			}
			mu.Lock()
			defer mu.Unlock()
			for _, ip := range ips {
				if ip.IsValid() && !ip.IsUnspecified() && !ip.IsMulticast() {
					next.addresses[ip.Unmap()] = true
					next.byName[name] = append(next.byName[name], ip.Unmap().String())
				}
			}
		})
	}
	wg.Wait()
	next.expires = time.Now().Add(75 * time.Second)
	d.snapshot.Store(next)
}

// DNSStatus is for the authenticated console only.
func (i *IPRateLimiter) DNSStatus() map[string][]string {
	out := make(map[string][]string, len(i.dns.names))
	current := i.dns.snapshot.Load()
	for _, name := range i.dns.names {
		out[name] = []string{}
		if current != nil && time.Now().Before(current.expires) && len(current.byName[name]) > 0 {
			out[name] = current.byName[name]
		}
	}
	return out
}
