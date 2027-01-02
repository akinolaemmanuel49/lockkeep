// Package server wires the shared HTTP middleware for both services.
package server

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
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
	var trustedProxies []string
	if raw := strings.TrimSpace(os.Getenv("TRUSTED_PROXIES")); raw != "" {
		for _, p := range strings.Split(raw, ",") {
			if p = strings.TrimSpace(p); p != "" {
				trustedProxies = append(trustedProxies, p)
			}
		}
	}
	_ = r.SetTrustedProxies(trustedProxies)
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

// ListenAndServeGraceful runs an HTTP server and shuts it down cleanly on SIGINT/SIGTERM.
func ListenAndServeGraceful(ctx context.Context, name, port string, handler http.Handler, onShutdown func()) {
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	sigCtx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("%s listening on :%s", name, port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()

	<-sigCtx.Done()
	log.Printf("%s shutting down...", name)
	shutdownCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("%s shutdown error: %v", name, err)
	}
	if onShutdown != nil {
		onShutdown()
	}
}
