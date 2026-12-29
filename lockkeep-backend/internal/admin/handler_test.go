package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/httpapi"
	"github.com/gin-gonic/gin"
)

type memSettingsStore struct {
	settings *domain.PlatformUISettings
}

func (m *memSettingsStore) GetUISettings(_ context.Context) (*domain.PlatformUISettings, error) {
	if m.settings == nil {
		return &domain.PlatformUISettings{
			ID:           "ui",
			Corners:      "rounded",
			DefaultTheme: "system",
			Density:      "comfortable",
		}, nil
	}
	cp := *m.settings
	return &cp, nil
}

func (m *memSettingsStore) UpsertUISettings(_ context.Context, s *domain.PlatformUISettings) error {
	cp := *s
	m.settings = &cp
	return nil
}

func TestAdminRequireAdminAndMetricsPrivacy(t *testing.T) {
	gin.SetMode(gin.TestMode)
	collector := httpapi.NewMetricsCollector()
	st := &memSettingsStore{}
	h := NewHandler(st)

	r := gin.New()
	r.Use(collector.Middleware())
	// Inject email via test header to exercise RequireAdmin without JWT boilerplate.
	r.Use(func(c *gin.Context) {
		if em := c.GetHeader("X-Test-Email"); em != "" {
			c.Set(httpapi.CtxEmail, em)
		}
		c.Next()
	})
	r.GET("/ui-settings", h.GetUISettings)
	adm := r.Group("/admin")
	adm.Use(httpapi.RequireAdmin([]string{"admin@lockkeep.dev"}))
	{
		adm.GET("/metrics", MetricsHandler("personal-api", collector, func(context.Context) (domain.StorageMetrics, error) {
			return domain.StorageMetrics{
				DataSizeBytes:    1024,
				StorageSizeBytes: 4096,
				IndexSizeBytes:   512,
				Collections:      5,
				PingLatencyMs:    1.25,
			}, nil
		}))
		adm.PUT("/ui-settings", h.UpdateUISettings)
	}

	// Non-admin is rejected with 403.
	req403 := httptest.NewRequest(http.MethodGet, "/admin/metrics", nil)
	req403.Header.Set("X-Test-Email", "user@lockkeep.dev")
	w403 := httptest.NewRecorder()
	r.ServeHTTP(w403, req403)
	if w403.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin, got %d", w403.Code)
	}

	// Admin receives resource metrics with zero secret/document counts.
	req200 := httptest.NewRequest(http.MethodGet, "/admin/metrics", nil)
	req200.Header.Set("X-Test-Email", "admin@lockkeep.dev")
	w200 := httptest.NewRecorder()
	r.ServeHTTP(w200, req200)
	if w200.Code != http.StatusOK {
		t.Fatalf("expected 200 for admin, got %d", w200.Code)
	}
	body := w200.Body.String()
	for _, forbiddenField := range []string{"objects", "secret", "vaultItem", "ciphertext"} {
		if strings.Contains(strings.ToLower(body), strings.ToLower(forbiddenField)) {
			t.Fatalf("metrics response must not contain %q: %s", forbiddenField, body)
		}
	}

	// Admin updates UI settings to sharp + compact.
	putReq := httptest.NewRequest(http.MethodPut, "/admin/ui-settings", strings.NewReader(`{"corners":"sharp","defaultTheme":"dark","density":"compact"}`))
	putReq.Header.Set("Content-Type", "application/json")
	putReq.Header.Set("X-Test-Email", "admin@lockkeep.dev")
	putW := httptest.NewRecorder()
	r.ServeHTTP(putW, putReq)
	if putW.Code != http.StatusOK {
		t.Fatalf("expected 200 on PUT ui-settings, got %d: %s", putW.Code, putW.Body.String())
	}

	// Public GET /ui-settings reflects updated defaults.
	getW := httptest.NewRecorder()
	r.ServeHTTP(getW, httptest.NewRequest(http.MethodGet, "/ui-settings", nil))
	var out domain.PlatformUISettings
	if err := json.Unmarshal(getW.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if out.Corners != "sharp" || out.DefaultTheme != "dark" || out.Density != "compact" {
		t.Fatalf("unexpected UI settings: %#v", out)
	}
}
