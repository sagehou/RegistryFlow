package utils

import (
	"strconv"
	"testing"
)

func TestLimiterEvictsOldest(t *testing.T) {
	l := NewLoginLimiter()
	first, _ := l.GetLimiter("first")
	for i := 1; i < MaxIPCacheSize; i++ {
		l.GetLimiter(strconv.Itoa(i))
	}
	l.GetLimiter("first")
	l.GetLimiter("extra")
	l.Cleanup()
	if len(l.ips) != MaxIPCacheSize || l.ips["1"] != nil || l.ips["first"].limiter != first {
		t.Fatal("LRU lost a hot bucket")
	}
}
