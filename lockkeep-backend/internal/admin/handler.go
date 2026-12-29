// Package admin exposes privacy-preserving resource metrics and platform UI
// appearance settings. It never reads, counts, or exposes user secrets.
package admin

import (
	"context"
	"log"
	"net/http"
	"runtime"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/httpapi"
	"github.com/gin-gonic/gin"
)

type SettingsStore interface {
	GetUISettings(ctx context.Context) (*domain.PlatformUISettings, error)
	UpsertUISettings(ctx context.Context, settings *domain.PlatformUISettings) error
}

type Handler struct {
	store SettingsStore
}

func NewHandler(store SettingsStore) *Handler {
	return &Handler{store: store}
}

func MetricsHandler(
	serviceName string,
	collector *httpapi.MetricsCollector,
	storageFn func(context.Context) (domain.StorageMetrics, error),
) gin.HandlerFunc {
	return func(c *gin.Context) {
		var mem runtime.MemStats
		runtime.ReadMemStats(&mem)

		storage := domain.StorageMetrics{}
		status := "ok"
		if storageFn != nil {
			s, err := storageFn(c.Request.Context())
			if err != nil {
				status = "degraded"
			} else {
				storage = s
			}
		}

		c.JSON(http.StatusOK, domain.ResourceMetrics{
			Service:       serviceName,
			Status:        status,
			UptimeSeconds: collector.UptimeSeconds(),
			GoVersion:     runtime.Version(),
			NumCPU:        runtime.NumCPU(),
			NumGoroutine:  runtime.NumGoroutine(),
			Memory: domain.MemoryMetrics{
				AllocBytes:      mem.Alloc,
				HeapInuseBytes:  mem.HeapInuse,
				SysBytes:        mem.Sys,
				TotalAllocBytes: mem.TotalAlloc,
				NumGC:           mem.NumGC,
			},
			HTTP:    collector.Snapshot(),
			Storage: storage,
		})
	}
}

func (h *Handler) GetUISettings(c *gin.Context) {
	settings, err := h.store.GetUISettings(c.Request.Context())
	if err != nil {
		log.Printf("admin get ui-settings error: %v", err)
		httpapi.Fail(c, http.StatusInternalServerError, "internal_error", "internal server error")
		return
	}
	c.JSON(http.StatusOK, settings)
}

func (h *Handler) UpdateUISettings(c *gin.Context) {
	var in struct {
		Corners      string `json:"corners"`
		DefaultTheme string `json:"defaultTheme"`
		Density      string `json:"density"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	if in.Corners != "rounded" && in.Corners != "sharp" {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "corners must be 'rounded' or 'sharp'")
		return
	}
	if in.DefaultTheme != "system" && in.DefaultTheme != "light" && in.DefaultTheme != "dark" {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "defaultTheme must be 'system', 'light', or 'dark'")
		return
	}
	if in.Density != "comfortable" && in.Density != "compact" {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "density must be 'comfortable' or 'compact'")
		return
	}

	settings := &domain.PlatformUISettings{
		Corners:      in.Corners,
		DefaultTheme: in.DefaultTheme,
		Density:      in.Density,
		UpdatedBy:    httpapi.Email(c),
	}
	if err := h.store.UpsertUISettings(c.Request.Context(), settings); err != nil {
		log.Printf("admin update ui-settings error: %v", err)
		httpapi.Fail(c, http.StatusInternalServerError, "internal_error", "internal server error")
		return
	}
	c.JSON(http.StatusOK, settings)
}
