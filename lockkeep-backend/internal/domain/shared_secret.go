package domain

import (
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
)

type SharedSecretScope string

const (
	ScopeWorkspace SharedSecretScope = "workspace"
	ScopeTeam      SharedSecretScope = "team"
)

type SharedSecret struct {
	ID          bson.ObjectID     `bson:"_id,omitempty" json:"id"`
	WorkspaceID bson.ObjectID     `bson:"workspace_id" json:"workspaceId"`
	TeamID      *bson.ObjectID    `bson:"team_id,omitempty" json:"teamId,omitempty"`
	Scope       SharedSecretScope `bson:"scope" json:"scope"`

	Name        string   `bson:"name" json:"name"`
	Description *string  `bson:"description,omitempty" json:"description,omitempty"`
	Category    string   `bson:"category" json:"category"`
	Tags        []string `bson:"tags" json:"tags"`

	EncryptedData []byte `bson:"encrypted_data" json:"-"`
	Nonce         []byte `bson:"nonce" json:"-"`
	KeyVersion    int    `bson:"key_version" json:"-"`

	CreatedBy bson.ObjectID  `bson:"created_by" json:"createdBy"`
	CreatedAt time.Time      `bson:"created_at" json:"createdAt"`
	UpdatedBy *bson.ObjectID `bson:"updated_by,omitempty" json:"updatedBy,omitempty"`
	UpdatedAt time.Time      `bson:"updated_at" json:"updatedAt"`
}