package domain

import "time"

type RoleID string

// System roles
const (
	RoleSystemAdmin RoleID = "system:admin"
	RoleSystemUser  RoleID = "system:user"
)

// Workspace roles
const (
	RoleWorkspaceOwner  RoleID = "workspace:owner"
	RoleWorkspaceAdmin  RoleID = "workspace:admin"
	RoleWorkspaceMember RoleID = "workspace:member"
)

// Team roles
const (
	RoleTeamAdmin RoleID = "team:admin"
	RoleTeamUser  RoleID = "team:user"
	RoleTeamRead  RoleID = "team:read"
)

type RoleScope string

const (
	RoleScopeSystem    RoleScope = "system"
	RoleScopeWorkspace RoleScope = "workspace"
	RoleScopeTeam      RoleScope = "team"
)

type Role struct {
	ID          RoleID       `bson:"_id" json:"id"`
	Name        string       `bson:"name" json:"name"`
	Description string       `bson:"description" json:"description"`
	Scope       RoleScope    `bson:"scope" json:"scope"`
	Permissions []Permission `bson:"permissions" json:"permissions"`
	CreatedAt   time.Time    `bson:"created_at" json:"createdAt"`
}

// Role assignment maps
var RolePermissions = map[RoleID][]Permission{
	RoleSystemAdmin: {
		PermSecretRead, PermSecretWrite, PermSecretDelete, PermSecretShare,
		PermWorkspaceRead, PermWorkspaceManage, PermWorkspaceDelete,
		PermTeamRead, PermTeamManage,
		PermMemberInvite, PermMemberRemove, PermMemberRole,
	},
	RoleSystemUser: {
		PermSecretRead, PermSecretWrite, PermSecretDelete,
	},
	RoleWorkspaceOwner: {
		PermSecretRead, PermSecretWrite, PermSecretDelete, PermSecretShare,
		PermWorkspaceRead, PermWorkspaceManage, PermWorkspaceDelete,
		PermTeamRead, PermTeamManage,
		PermMemberInvite, PermMemberRemove, PermMemberRole,
	},
	RoleWorkspaceAdmin: {
		PermSecretRead, PermSecretWrite, PermSecretDelete, PermSecretShare,
		PermWorkspaceRead, PermWorkspaceManage,
		PermTeamRead, PermTeamManage,
		PermMemberInvite, PermMemberRemove, PermMemberRole,
	},
	RoleWorkspaceMember: {
		PermSecretRead,
	},
	RoleTeamAdmin: {
		PermSecretRead, PermSecretWrite, PermSecretDelete, PermSecretShare,
		PermTeamRead, PermTeamManage,
		PermMemberInvite, PermMemberRemove, PermMemberRole,
	},
	RoleTeamUser: {
		PermSecretRead, PermSecretWrite,
	},
	RoleTeamRead: {
		PermSecretRead,
	},
}
