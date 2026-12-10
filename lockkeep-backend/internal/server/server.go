// Package server wires the shared HTTP middleware for both services.
package server

import (
	"net/http"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/httpapi"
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
