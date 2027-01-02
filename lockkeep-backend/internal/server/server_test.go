package server

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func TestHealthzAndSecurityHeaders(t *testing.T) {
	r := NewWithHealth([]string{"https://app.lockkeep.dev"}, func(context.Context) error {
		return nil
	})
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	req.Header.Set("Origin", "https://app.lockkeep.dev")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatal("missing X-Content-Type-Options header")
	}
	if rec.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatal("missing X-Frame-Options header")
	}
	if rec.Header().Get("Content-Security-Policy") == "" {
		t.Fatal("missing Content-Security-Policy header")
	}
	if rec.Header().Get("Access-Control-Allow-Origin") != "https://app.lockkeep.dev" {
		t.Fatalf("unexpected CORS header: %q", rec.Header().Get("Access-Control-Allow-Origin"))
	}
}

func TestHealthzUnhealthy(t *testing.T) {
	r := New([]string{"https://app.lockkeep.dev"})
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for nil healthCheck, got %d", rec.Code)
	}

	rErr := NewWithHealth(nil, func(context.Context) error {
		return errors.New("db down")
	})
	recErr := httptest.NewRecorder()
	rErr.ServeHTTP(recErr, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if recErr.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 for failing healthCheck, got %d", recErr.Code)
	}
}

func TestListenAndServeGracefulShutdown(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	called := false
	done := make(chan struct{})
	go func() {
		defer close(done)
		ListenAndServeGraceful(ctx, "test-svc", "0", http.NewServeMux(), func() {
			called = true
		})
	}()
	cancel()
	<-done
	if !called {
		t.Fatal("expected onShutdown callback to run")
	}
}
