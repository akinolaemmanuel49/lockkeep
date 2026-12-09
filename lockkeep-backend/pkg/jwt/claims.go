package jwt

import "github.com/golang-jwt/jwt/v5"

type Claims struct {
	UserID     string           `json:"sub"`
	Email      string           `json:"email"`
	SystemRole string           `json:"system_role"`
	Workspaces []WorkspaceClaim `json:"workspaces,omitempty"`
	jwt.RegisteredClaims
}

type WorkspaceClaim struct {
	WorkspaceID string            `json:"workspace_id"`
	Role        string            `json:"role"`
	TeamRoles   map[string]string `json:"team_roles,omitempty"`
}
