package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func TestCORSCredentialsOnlyForAllowedOrigins(t *testing.T) {
	r := gin.New()
	r.Use(CORS([]string{"https://app.lockkeep.dev", "chrome-extension://*"}))
	r.GET("/ping", func(c *gin.Context) { c.Status(http.StatusOK) })

	// Allowed exact origin
	req1 := httptest.NewRequest(http.MethodGet, "/ping", nil)
	req1.Header.Set("Origin", "https://app.lockkeep.dev")
	w1 := httptest.NewRecorder()
	r.ServeHTTP(w1, req1)
	if w1.Header().Get("Access-Control-Allow-Origin") != "https://app.lockkeep.dev" {
		t.Fatalf("expected allowed origin header, got %q", w1.Header().Get("Access-Control-Allow-Origin"))
	}
	if w1.Header().Get("Access-Control-Allow-Credentials") != "true" {
		t.Fatal("expected Allow-Credentials=true for allowed origin")
	}

	// Disallowed origin must NOT receive Allow-Credentials
	req2 := httptest.NewRequest(http.MethodGet, "/ping", nil)
	req2.Header.Set("Origin", "https://evil.example")
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, req2)
	if w2.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("unexpected Allow-Origin for disallowed origin")
	}
	if w2.Header().Get("Access-Control-Allow-Credentials") != "" {
		t.Fatal("Allow-Credentials must not be set for disallowed origin")
	}
}

func TestSecurityHeadersAndRateLimit(t *testing.T) {
	r := gin.New()
	r.Use(SecurityHeaders())
	r.Use(MaxBodyBytes(16))
	r.Use(RateLimit(60, 2))
	r.POST("/echo", func(c *gin.Context) {
		var body map[string]any
		if err := c.ShouldBindJSON(&body); err != nil {
			c.Status(http.StatusBadRequest)
			return
		}
		c.Status(http.StatusOK)
	})

	for i := 0; i < 2; i++ {
		req := httptest.NewRequest(http.MethodPost, "/echo", strings.NewReader(`{"a":1}`))
		req.RemoteAddr = "192.0.2.10:1234"
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("request %d expected 200, got %d", i, w.Code)
		}
		if w.Header().Get("X-Content-Type-Options") != "nosniff" {
			t.Fatal("missing X-Content-Type-Options")
		}
	}

	// 3rd request exceeds burst=2
	req3 := httptest.NewRequest(http.MethodPost, "/echo", strings.NewReader(`{"a":1}`))
	req3.RemoteAddr = "192.0.2.10:1234"
	w3 := httptest.NewRecorder()
	r.ServeHTTP(w3, req3)
	if w3.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 rate limit, got %d", w3.Code)
	}
}
