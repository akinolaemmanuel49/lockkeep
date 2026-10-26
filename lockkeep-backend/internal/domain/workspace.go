package domain

import (
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
)

type WorkspaceTier string

const (
	WorkspaceTierFree       WorkspaceTier = "free"
	WorkspaceTierPro        WorkspaceTier = "pro"
	WorkspaceTierEnterprise WorkspaceTier = "enterprise"
)

type Workspace struct {
	ID        bson.ObjectID `bson:"_id,omitempty" json:"id"`
	Name      string        `bson:"name" json:"name"`
	Slug      string        `bson:"slug" json:"slug"`
	OwnerID   bson.ObjectID `bson:"owner_id" json:"ownerId"`
	Settings  WorkspaceSettings `bson:"settings" json:"settings"`
	Tier      WorkspaceTier `bson:"tier" json:"tier"`
	CreatedAt time.Time     `bson:"created_at" json:"createdAt"`
	UpdatedAt time.Time     `bson:"updated_at" json:"updatedAt"`
}

type WorkspaceSettings struct {
	Require2FA      bool   `bson:"require_2fa" json:"require2FA"`
	DefaultTeamRole RoleID `bson:"default_team_role" json:"defaultTeamRole"`
}