package httpapi

import (
	"sync/atomic"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/gin-gonic/gin"
)

type MetricsCollector struct {
	startedAt      time.Time
	totalRequests  atomic.Uint64
	inFlight       atomic.Int64
	status2xx      atomic.Uint64
	status4xx      atomic.Uint64
	status5xx      atomic.Uint64
	totalLatencyNs atomic.Uint64
}

func NewMetricsCollector() *MetricsCollector {
	return &MetricsCollector{startedAt: time.Now()}
}

func (m *MetricsCollector) Middleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		m.inFlight.Add(1)
		start := time.Now()
		defer func() {
			m.inFlight.Add(-1)
			elapsed := time.Since(start)
			m.totalRequests.Add(1)
			m.totalLatencyNs.Add(uint64(elapsed.Nanoseconds()))
			status := c.Writer.Status()
			switch {
			case status >= 200 && status < 300:
				m.status2xx.Add(1)
			case status >= 400 && status < 500:
				m.status4xx.Add(1)
			case status >= 500:
				m.status5xx.Add(1)
			}
		}()
		c.Next()
	}
}

func (m *MetricsCollector) UptimeSeconds() int64 {
	return int64(time.Since(m.startedAt).Seconds())
}

func (m *MetricsCollector) Snapshot() domain.HTTPMetrics {
	total := m.totalRequests.Load()
	var avgMs float64
	if total > 0 {
		avgMs = float64(m.totalLatencyNs.Load()) / float64(total) / 1e6
	}
	return domain.HTTPMetrics{
		TotalRequests: total,
		InFlight:      m.inFlight.Load(),
		Status2xx:     m.status2xx.Load(),
		Status4xx:     m.status4xx.Load(),
		Status5xx:     m.status5xx.Load(),
		AvgLatencyMs:  avgMs,
	}
}
