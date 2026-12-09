package middleware

import (
	"net/http"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/ports"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/utils"
	"github.com/akinolaemmanuel49/lockkeep-backend/pkg/jwt"
	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/v2/bson"
)

const (
	CtxKeyWorkspaceID = "workspaceID"
	CtxKeyTeamID      = "teamID"
	CtxKeyMembership  = "membership"
)

// RequireOrgAccess verifies the user is a member of the requested workspace
func RequireWorkspaceAccess(membershipRepo ports.MembershipRepository, workspaceRepo ports.WorkspaceRepository) gin.HandlerFunc {
	return func(c *gin.Context) {
		userID := c.GetString(CtxKeyUserID)
		workspaceSlug := c.Param("workspaceSlug")

		// Resolve slug to workspace
		workspace, err := workspaceRepo.FindBySlug(c.Request.Context(), workspaceSlug)
		if err != nil || workspace == nil {
			c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "workspace not found"})
			return
		}

		objUserID, err := bson.ObjectIDFromHex(userID)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "invalid user"})
			return
		}

		membership, err := membershipRepo.FindByUserAndWorkspace(c.Request.Context(), objUserID, workspace.ID)
		if err != nil || membership == nil {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "not a member of this workspace"})
			return
		}

		c.Set(CtxKeyWorkspaceID, workspace.ID.Hex())
		c.Set(CtxKeyMembership, membership)
		c.Next()
	}
}

// RequirePermission checks if the user has a specific permission.
//
// It prefers the authoritative DB membership loaded by RequireOrgAccess (see
// CtxKeyMembership) so permissions reflect the current workspace state
// rather than the JWT snapshot taken at login — a freshly created workspace is
// usable immediately without re-issuing the access token. It falls back to the
// workspace claims embedded in the token only when no membership is in context.
func RequirePermission(perm domain.Permission) gin.HandlerFunc {
	return func(c *gin.Context) {
		claims := c.MustGet(CtxKeyClaims).(*jwt.Claims)

		// System admin bypass
		if claims.SystemRole == string(domain.RoleSystemAdmin) {
			c.Next()
			return
		}

		if membership, ok := c.Get(CtxKeyMembership); ok {
			m, ok := membership.(*domain.Membership)
			if ok && m != nil {
				if utils.HasPermission(m.RoleID, perm) {
					c.Next()
					return
				}

				teamID := c.GetString(CtxKeyTeamID)
				for _, tr := range m.TeamRoles {
					if teamID != "" && tr.TeamID.Hex() == teamID {
						if utils.HasPermission(tr.RoleID, perm) {
							c.Next()
							return
						}
					}
				}

				c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "insufficient permissions"})
				return
			}
		}

		workspaceID := c.GetString(CtxKeyWorkspaceID)
		if workspaceID == "" {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "workspace context required"})
			return
		}

		for _, workspace := range claims.Workspaces {
			if workspace.WorkspaceID == workspaceID {
				if utils.HasPermission(domain.RoleID(workspace.Role), perm) {
					c.Next()
					return
				}

				teamID := c.GetString(CtxKeyTeamID)
				if teamID != "" {
					if teamRole, ok := workspace.TeamRoles[teamID]; ok {
						if utils.HasPermission(domain.RoleID(teamRole), perm) {
							c.Next()
							return
						}
					}
				}
			}
		}

		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "insufficient permissions"})
	}
}
