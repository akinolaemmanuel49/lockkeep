// Package server wires the shared HTTP middleware for both v3 services.
package server

import (
	"net/http"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/v3/httpapi"
	"github.com/gin-gonic/gin"
)

func New(allowedOrigins []string) *gin.Engine {
	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery())
	r.Use(httpapi.CORS(allowedOrigins))
	r.GET("/healthz", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})
	return r
}
