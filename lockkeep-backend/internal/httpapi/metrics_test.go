package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/auth"
	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/v2/bson"
)

func TestAuthMiddlewareAndMaxBodyBytes(t *testing.T) {
	gin.SetMode(gin.TestMode)
	mgr := auth.NewManager([]byte("0123456789abcdef0123456789abcdef"), []byte("fedcba9876543210fedcba9876543210"), time.Minute, time.Hour)

	r := gin.New()
	r.Use(MaxBodyBytes(16))
	r.GET("/protected", Auth(mgr), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"account": AccountID(c), "profile": ProfileID(c), "email": Email(c)})
	})

	// Missing token -> 401
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/protected", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}

	// Valid token -> 200
	aid := bson.NewObjectID().Hex()
	pid := bson.NewObjectID().Hex()
	tok, _, err := mgr.GeneratePair(auth.Claims{AccountID: aid, ProfileID: pid, Email: "jane@example.com"})
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodGet, "/protected", nil)
	req.Header.Set("Authorization", "Bearer "+tok)
	recOK := httptest.NewRecorder()
	r.ServeHTTP(recOK, req)
	if recOK.Code != http.StatusOK || !strings.Contains(recOK.Body.String(), "jane@example.com") {
		t.Fatalf("expected 200 with email, got %d: %s", recOK.Code, recOK.Body.String())
	}
}

func TestMetricsCollectorSnapshot(t *testing.T) {
	gin.SetMode(gin.TestMode)
	mc := NewMetricsCollector()
	r := gin.New()
	r.Use(mc.Middleware())
	r.GET("/ok", func(c *gin.Context) { c.Status(http.StatusOK) })
	r.GET("/bad", func(c *gin.Context) { c.Status(http.StatusBadRequest) })
	r.GET("/err", func(c *gin.Context) { c.Status(http.StatusInternalServerError) })

	for _, path := range []string{"/ok", "/bad", "/err"} {
		r.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, path, nil))
	}

	snap := mc.Snapshot()
	if snap.TotalRequests != 3 || snap.Status2xx != 1 || snap.Status4xx != 1 || snap.Status5xx != 1 {
		t.Fatalf("unexpected snapshot: %+v", snap)
	}
}
