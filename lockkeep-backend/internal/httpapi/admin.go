package httpapi

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

// RequireAdmin restricts access to authenticated accounts whose email is in ADMIN_EMAILS.
func RequireAdmin(adminEmails []string) gin.HandlerFunc {
	allowed := make(map[string]struct{}, len(adminEmails))
	for _, e := range adminEmails {
		clean := strings.ToLower(strings.TrimSpace(e))
		if clean != "" {
			allowed[clean] = struct{}{}
		}
	}
	return func(c *gin.Context) {
		email := strings.ToLower(strings.TrimSpace(Email(c)))
		if email == "" || len(allowed) == 0 {
			Fail(c, http.StatusForbidden, "forbidden", "admin access required")
			return
		}
		if _, ok := allowed[email]; !ok {
			Fail(c, http.StatusForbidden, "forbidden", "admin access required")
			return
		}
		c.Next()
	}
}
