package httpapi

import (
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// SecurityHeaders sets defensive HTTP response headers for all API endpoints.
func SecurityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("X-Frame-Options", "DENY")
		c.Header("Referrer-Policy", "no-referrer")
		c.Header("Cache-Control", "no-store")
		c.Next()
	}
}

// MaxBodyBytes bounds incoming request bodies to prevent memory exhaustion.
func MaxBodyBytes(limit int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Body != nil && limit > 0 {
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit)
		}
		c.Next()
	}
}

type bucket struct {
	tokens   float64
	lastSeen time.Time
}

// RateLimit enforces a per-client-IP token bucket rate limit.
func RateLimit(requestsPerMinute int, burst int) gin.HandlerFunc {
	if requestsPerMinute <= 0 || burst <= 0 {
		return func(c *gin.Context) { c.Next() }
	}
	ratePerSec := float64(requestsPerMinute) / 60.0
	var (
		mu      sync.Mutex
		clients = make(map[string]*bucket)
		lastGC  = time.Now()
	)
	return func(c *gin.Context) {
		ip := c.ClientIP()
		if ip == "" {
			ip = "unknown"
		}
		now := time.Now()

		mu.Lock()
		if now.Sub(lastGC) > 5*time.Minute {
			for k, b := range clients {
				if now.Sub(b.lastSeen) > 10*time.Minute {
					delete(clients, k)
				}
			}
			lastGC = now
		}

		b, ok := clients[ip]
		if !ok {
			b = &bucket{tokens: float64(burst), lastSeen: now}
			clients[ip] = b
		} else {
			elapsed := now.Sub(b.lastSeen).Seconds()
			b.tokens += elapsed * ratePerSec
			if b.tokens > float64(burst) {
				b.tokens = float64(burst)
			}
			b.lastSeen = now
		}

		allowed := b.tokens >= 1.0
		if allowed {
			b.tokens -= 1.0
		}
		mu.Unlock()

		if !allowed {
			c.Header("Retry-After", "60")
			Fail(c, http.StatusTooManyRequests, "rate_limited", "too many requests; please try again shortly")
			return
		}
		c.Next()
	}
}
