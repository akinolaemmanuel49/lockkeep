// Package server wires the shared HTTP middleware for both services.
package server

import (
	"context"
	"net/http"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/httpapi"
	"github.com/gin-gonic/gin"
)

const DefaultMaxBodyBytes = 2 << 20 // 2 MiB

func New(allowedOrigins []string) *gin.Engine {
	return NewWithHealth(allowedOrigins, nil)
}

func NewWithHealth(allowedOrigins []string, healthCheck func(context.Context) error) *gin.Engine {
	r, _ := NewWithMetrics(allowedOrigins, healthCheck)
	return r
}

func NewWithMetrics(allowedOrigins []string, healthCheck func(context.Context) error) (*gin.Engine, *httpapi.MetricsCollector) {
	metrics := httpapi.NewMetricsCollector()
	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery())
	r.Use(metrics.Middleware())
	r.Use(httpapi.SecurityHeaders())
	r.Use(httpapi.MaxBodyBytes(DefaultMaxBodyBytes))
	r.Use(httpapi.CORS(allowedOrigins))
	r.GET("/healthz", func(c *gin.Context) {
		if healthCheck != nil {
			ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
			defer cancel()
			if err := healthCheck(ctx); err != nil {
				c.JSON(http.StatusServiceUnavailable, gin.H{"status": "unhealthy"})
				return
			}
		}
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})
	return r, metrics
}
