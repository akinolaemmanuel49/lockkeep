// Package httpapi holds transport-level helpers shared by both services.
package httpapi

import (
	"net/http"
	"strings"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/auth"
	"github.com/gin-gonic/gin"
)

const (
	CtxAccountID = "account_id"
	CtxProfileID = "profile_id"
	CtxEmail     = "email"
)

// Auth validates the bearer token and stores the account/profile in context.
func Auth(manager *auth.Manager) gin.HandlerFunc {
	return func(c *gin.Context) {
		header := c.GetHeader("Authorization")
		if !strings.HasPrefix(header, "Bearer ") {
			Fail(c, http.StatusUnauthorized, "unauthorized", "missing bearer token")
			return
		}
		claims, err := manager.ValidateAccess(strings.TrimSpace(strings.TrimPrefix(header, "Bearer ")))
		if err != nil {
			Fail(c, http.StatusUnauthorized, "unauthorized", "invalid or expired token")
			return
		}
		if _, ok := auth.ObjectID(claims.AccountID); !ok {
			Fail(c, http.StatusUnauthorized, "unauthorized", "invalid account claim")
			return
		}
		if _, ok := auth.ObjectID(claims.ProfileID); !ok {
			Fail(c, http.StatusUnauthorized, "unauthorized", "invalid profile claim")
			return
		}
		c.Set(CtxAccountID, claims.AccountID)
		c.Set(CtxProfileID, claims.ProfileID)
		c.Set(CtxEmail, claims.Email)
		c.Next()
	}
}

// CORS allows the configured browser origins. An entry ending in "*" acts as a
// prefix rule so browser-extension origins (chrome-extension://<id>) can be
// allowed without pinning the unpacked extension id.
func CORS(allowedOrigins []string) gin.HandlerFunc {
	exact := make(map[string]struct{}, len(allowedOrigins))
	var prefixes []string
	for _, o := range allowedOrigins {
		o = strings.TrimSpace(o)
		if o == "" || o == "*" {
			continue
		}
		if strings.HasSuffix(o, "*") {
			prefix := strings.TrimSuffix(o, "*")
			if prefix != "" {
				prefixes = append(prefixes, prefix)
			}
			continue
		}
		exact[o] = struct{}{}
	}
	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		allowedOrigin := false
		if origin != "" {
			if _, ok := exact[origin]; ok {
				allowedOrigin = true
			}
			for _, p := range prefixes {
				if strings.HasPrefix(origin, p) {
					allowedOrigin = true
					break
				}
			}
		}
		if allowedOrigin {
			c.Header("Access-Control-Allow-Origin", origin)
			c.Header("Access-Control-Allow-Credentials", "true")
			c.Header("Vary", "Origin")
			c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization")
			c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		}
		if c.Request.Method == http.MethodOptions {
			if !allowedOrigin && origin != "" {
				c.AbortWithStatus(http.StatusForbidden)
				return
			}
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

type errorBody struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func Fail(c *gin.Context, status int, code, message string) {
	c.AbortWithStatusJSON(status, errorBody{Code: code, Message: message})
}

func AccountID(c *gin.Context) string { return c.GetString(CtxAccountID) }
func ProfileID(c *gin.Context) string { return c.GetString(CtxProfileID) }
func Email(c *gin.Context) string     { return c.GetString(CtxEmail) }
