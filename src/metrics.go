package main

import (
	"github.com/gin-gonic/gin"
	"net/http"
	"runtime"
	"sync/atomic"
	"time"
)

var started = time.Now()
var activeRequests, requests, successCount, sent atomic.Int64

func measure(c *gin.Context) {
	activeRequests.Add(1)
	defer activeRequests.Add(-1)
	c.Next()
	requests.Add(1)
	if c.Writer.Status() < 400 {
		successCount.Add(1)
	}
	if n := c.Writer.Size(); n > 0 {
		sent.Add(int64(n))
	}
}
func metrics(w http.ResponseWriter, r *http.Request) {
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	respond(w, 200, map[string]any{"active": activeRequests.Load(), "requests": requests.Load(), "success": successCount.Load(), "sent": sent.Load(), "heap": mem.Alloc, "uptime": int(time.Since(started).Seconds())})
}
