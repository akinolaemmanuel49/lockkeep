package org

import (
	"context"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/store"
	"go.mongodb.org/mongo-driver/v2/bson"
)

// Repository defines the persistence operations required by the org service.
// *store.Store satisfies this interface.
type Repository interface {
	CreateOrganization(ctx context.Context, o *domain.Organization) error
	FindOrganizationBySlug(ctx context.Context, slug string) (*domain.Organization, error)
	FindOrganizationByID(ctx context.Context, id bson.ObjectID) (*domain.Organization, error)
	UpdateOrganization(ctx context.Context, id bson.ObjectID, set bson.M) error
	FindOrganizationsByIDs(ctx context.Context, ids []bson.ObjectID) ([]domain.Organization, error)
	DeleteOrganization(ctx context.Context, id bson.ObjectID) error

	CreateMembership(ctx context.Context, m *domain.Membership) error
	FindMembership(ctx context.Context, orgID, profileID bson.ObjectID) (*domain.Membership, error)
	ListMembershipsByOrg(ctx context.Context, orgID bson.ObjectID) ([]domain.Membership, error)
	ListMembershipsByProfile(ctx context.Context, profileID bson.ObjectID) ([]domain.Membership, error)
	UpdateMembershipRole(ctx context.Context, id bson.ObjectID, role domain.OrgRole) error
	DeleteMembership(ctx context.Context, id bson.ObjectID) error
	DeleteMembershipsByOrg(ctx context.Context, orgID bson.ObjectID) (int64, error)

	FindAccountByEmail(ctx context.Context, email string) (*domain.Account, error)
	FindAccountsByIDs(ctx context.Context, ids []bson.ObjectID) ([]domain.Account, error)
	FindProfileByAccount(ctx context.Context, accountID bson.ObjectID) (*domain.Profile, error)
	FindProfileByID(ctx context.Context, id bson.ObjectID) (*domain.Profile, error)
	FindProfilesByIDs(ctx context.Context, ids []bson.ObjectID) ([]domain.Profile, error)

	CreateProject(ctx context.Context, p *domain.Project) error
	FindProjectBySlug(ctx context.Context, orgID bson.ObjectID, slug string) (*domain.Project, error)
	FindProjectByID(ctx context.Context, id, orgID bson.ObjectID) (*domain.Project, error)
	ListProjects(ctx context.Context, orgID bson.ObjectID) ([]domain.Project, error)
	UpdateProject(ctx context.Context, id bson.ObjectID, set bson.M) error
	DeleteProject(ctx context.Context, id bson.ObjectID) error
	DeleteSecretPathsByProject(ctx context.Context, projectID bson.ObjectID) (int64, error)
	DeleteSecretVersionsByProject(ctx context.Context, projectID bson.ObjectID) (int64, error)

	CreateSecretPath(ctx context.Context, p *domain.SecretPath) error
	FindSecretPathByPath(ctx context.Context, projectID bson.ObjectID, path string) (*domain.SecretPath, error)
	FindSecretPathByID(ctx context.Context, id, projectID bson.ObjectID) (*domain.SecretPath, error)
	ListSecretPaths(ctx context.Context, projectID bson.ObjectID, prefix string) ([]domain.SecretPath, error)
	UpdateSecretPath(ctx context.Context, id bson.ObjectID, set bson.M) error
	DeleteSecretPath(ctx context.Context, id bson.ObjectID) error
	DeleteSecretVersionsByPath(ctx context.Context, pathID bson.ObjectID) (int64, error)

	CreateSecretVersion(ctx context.Context, v *domain.SecretVersion) error
	FindSecretVersion(ctx context.Context, pathID bson.ObjectID, version int) (*domain.SecretVersion, error)
	ListSecretVersions(ctx context.Context, pathID bson.ObjectID) ([]domain.SecretVersion, error)
	DestroySecretVersion(ctx context.Context, id bson.ObjectID) error
	UpdateSecretVersionCiphertext(ctx context.Context, id bson.ObjectID, keyVersion int, ciphertext, nonce []byte) error
	ListSecretVersionsByOrg(ctx context.Context, orgID bson.ObjectID) ([]domain.SecretVersion, error)

	CreateServiceToken(ctx context.Context, t *domain.ServiceToken) error
	ListServiceTokensByProject(ctx context.Context, projectID bson.ObjectID) ([]domain.ServiceToken, error)
	FindServiceTokenByHash(ctx context.Context, hash string) (*domain.ServiceToken, error)
	FindServiceTokenByID(ctx context.Context, id, projectID bson.ObjectID) (*domain.ServiceToken, error)
	RevokeServiceToken(ctx context.Context, id bson.ObjectID, at time.Time) error
	TouchServiceToken(ctx context.Context, id bson.ObjectID, at time.Time) error
	DeleteServiceTokensByProject(ctx context.Context, projectID bson.ObjectID) (int64, error)
	DeleteServiceTokensByOrg(ctx context.Context, orgID bson.ObjectID) (int64, error)

	CreateSyncTarget(ctx context.Context, t *domain.SyncTarget) error
	ListSyncTargetsByProject(ctx context.Context, projectID bson.ObjectID) ([]domain.SyncTarget, error)
	ListSyncTargetsByOrg(ctx context.Context, orgID bson.ObjectID) ([]domain.SyncTarget, error)
	FindSyncTargetByID(ctx context.Context, id, projectID bson.ObjectID) (*domain.SyncTarget, error)
	UpdateSyncTarget(ctx context.Context, id bson.ObjectID, set bson.M) error
	DeleteSyncTarget(ctx context.Context, id bson.ObjectID) error
	DeleteSyncTargetsByProject(ctx context.Context, projectID bson.ObjectID) (int64, error)
	DeleteSyncTargetsByOrg(ctx context.Context, orgID bson.ObjectID) (int64, error)

	CreateOrgInvite(ctx context.Context, inv *domain.OrgInvite) error
	ListOrgInvites(ctx context.Context, orgID bson.ObjectID) ([]domain.OrgInvite, error)
	ListPendingInvitesByEmail(ctx context.Context, email string, now time.Time) ([]domain.OrgInvite, error)
	FindOrgInviteByHash(ctx context.Context, hash string) (*domain.OrgInvite, error)
	FindOrgInviteByID(ctx context.Context, id, orgID bson.ObjectID) (*domain.OrgInvite, error)
	MarkOrgInviteAccepted(ctx context.Context, id bson.ObjectID, at time.Time) error
	RevokeOrgInvite(ctx context.Context, id bson.ObjectID, at time.Time) error
	DeleteOrgInvitesByOrg(ctx context.Context, orgID bson.ObjectID) (int64, error)

	CreateOIDCPolicy(ctx context.Context, p *domain.OIDCTrustPolicy) error
	ListOIDCPoliciesByProject(ctx context.Context, projectID bson.ObjectID) ([]domain.OIDCTrustPolicy, error)
	FindOIDCPolicyByID(ctx context.Context, id, projectID bson.ObjectID) (*domain.OIDCTrustPolicy, error)
	DeleteOIDCPolicy(ctx context.Context, id bson.ObjectID) error
	DeleteOIDCPoliciesByProject(ctx context.Context, projectID bson.ObjectID) (int64, error)
	DeleteOIDCPoliciesByOrg(ctx context.Context, orgID bson.ObjectID) (int64, error)

	LogAudit(ctx context.Context, e *domain.AuditEvent)
	ListAuditFiltered(ctx context.Context, orgID bson.ObjectID, f store.AuditFilter) ([]domain.AuditEvent, int64, error)
}
