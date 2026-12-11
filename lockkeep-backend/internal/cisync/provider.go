// Package cisync pushes LockKeep project env vars and secrets to external CI
// providers such as GitHub Actions.
package cisync

import (
	"context"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
)

type Entry struct {
	Path  string
	Key   string
	Value string
	Kind  domain.KeyKind
}

type SyncPlan struct {
	Repo           string
	Environment    string
	Token          string
	Entries        []Entry
	PruneRemoved   bool
	PrevSecretKeys []string
	PrevVarKeys    []string
}

type SyncResult struct {
	SecretsUpserted  int      `json:"secretsUpserted"`
	VarsUpserted     int      `json:"varsUpserted"`
	SecretsDeleted   int      `json:"secretsDeleted"`
	VarsDeleted      int      `json:"varsDeleted"`
	SyncedSecretKeys []string `json:"syncedSecretKeys"`
	SyncedVarKeys    []string `json:"syncedVarKeys"`
}

type Provider interface {
	Name() string
	Sync(ctx context.Context, plan SyncPlan) (*SyncResult, error)
}
