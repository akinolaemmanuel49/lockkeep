// Package store provides the MongoDB persistence layer for the LockKeep model.
// It intentionally keeps one concrete store instead of a repository interface
// per aggregate: the model is small and the two services share it.
package store

import (
	"context"
	"errors"
	"regexp"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/infrastructure/persistence/mongo"
	"go.mongodb.org/mongo-driver/v2/bson"
	driver "go.mongodb.org/mongo-driver/v2/mongo"
)

type Store struct {
	Accounts       mongo.Collection[domain.Account, bson.ObjectID]
	Profiles       mongo.Collection[domain.Profile, bson.ObjectID]
	Vaults         mongo.Collection[domain.PersonalVault, bson.ObjectID]
	VaultItems     mongo.Collection[domain.VaultItem, bson.ObjectID]
	Organizations  mongo.Collection[domain.Organization, bson.ObjectID]
	Memberships    mongo.Collection[domain.Membership, bson.ObjectID]
	Projects       mongo.Collection[domain.Project, bson.ObjectID]
	SecretPaths    mongo.Collection[domain.SecretPath, bson.ObjectID]
	SecretVersions mongo.Collection[domain.SecretVersion, bson.ObjectID]
	ServiceTokens  mongo.Collection[domain.ServiceToken, bson.ObjectID]
	SyncTargets    mongo.Collection[domain.SyncTarget, bson.ObjectID]
	AuditEvents    mongo.Collection[domain.AuditEvent, bson.ObjectID]

	db *driver.Database
}

func New(db *driver.Database) *Store {
	return &Store{
		Accounts:       mongo.NewCollection[domain.Account, bson.ObjectID](db, "accounts"),
		Profiles:       mongo.NewCollection[domain.Profile, bson.ObjectID](db, "profiles"),
		Vaults:         mongo.NewCollection[domain.PersonalVault, bson.ObjectID](db, "personal_vaults"),
		VaultItems:     mongo.NewCollection[domain.VaultItem, bson.ObjectID](db, "personal_vault_items"),
		Organizations:  mongo.NewCollection[domain.Organization, bson.ObjectID](db, "organizations"),
		Memberships:    mongo.NewCollection[domain.Membership, bson.ObjectID](db, "org_memberships"),
		Projects:       mongo.NewCollection[domain.Project, bson.ObjectID](db, "org_projects"),
		SecretPaths:    mongo.NewCollection[domain.SecretPath, bson.ObjectID](db, "org_secret_paths"),
		SecretVersions: mongo.NewCollection[domain.SecretVersion, bson.ObjectID](db, "org_secret_versions"),
		ServiceTokens:  mongo.NewCollection[domain.ServiceToken, bson.ObjectID](db, "org_service_tokens"),
		SyncTargets:    mongo.NewCollection[domain.SyncTarget, bson.ObjectID](db, "org_sync_targets"),
		AuditEvents:    mongo.NewCollection[domain.AuditEvent, bson.ObjectID](db, "org_audit_events"),
		db:             db,
	}
}

func (s *Store) EnsureIndexes(ctx context.Context) error {
	indexes := []struct {
		coll interface {
			EnsureIndex(context.Context, []string, bool) error
		}
		fields []string
		unique bool
	}{
		{s.Accounts, []string{"email"}, true},
		{s.Profiles, []string{"account_id"}, true},
		{s.Vaults, []string{"profile_id"}, true},
		{s.VaultItems, []string{"profile_id", "updated_at"}, false},
		{s.Organizations, []string{"slug"}, true},
		{s.Memberships, []string{"organization_id", "profile_id"}, true},
		{s.Memberships, []string{"profile_id"}, false},
		{s.Projects, []string{"organization_id", "slug"}, true},
		{s.SecretPaths, []string{"project_id", "path"}, true},
		{s.SecretVersions, []string{"secret_path_id", "version"}, true},
		{s.ServiceTokens, []string{"token_hash"}, true},
		{s.ServiceTokens, []string{"project_id", "created_at"}, false},
		{s.SyncTargets, []string{"project_id", "created_at"}, false},
		{s.AuditEvents, []string{"organization_id", "created_at"}, false},
	}
	for _, idx := range indexes {
		if err := idx.coll.EnsureIndex(ctx, idx.fields, idx.unique); err != nil {
			return err
		}
	}
	return nil
}

// ─── Accounts ─────────────────────────────────────────────────────────────

func (s *Store) CreateAccount(ctx context.Context, a *domain.Account) error {
	return s.Accounts.Create(ctx, *a)
}

func (s *Store) FindAccountByEmail(ctx context.Context, email string) (*domain.Account, error) {
	a, err := s.Accounts.FindOne(ctx, mongo.Query{Filter: bson.M{"email": email}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &a, nil
}

func (s *Store) FindAccountByID(ctx context.Context, id bson.ObjectID) (*domain.Account, error) {
	a, err := s.Accounts.FindByID(ctx, id)
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &a, nil
}

func (s *Store) TouchLogin(ctx context.Context, id bson.ObjectID) error {
	now := time.Now()
	_, err := s.Accounts.UpdateByID(ctx, id, mongo.Update{Set: bson.M{"last_login_at": now}})
	return err
}

func (s *Store) UpdateAccountPassword(ctx context.Context, id bson.ObjectID, hash string) error {
	_, err := s.Accounts.UpdateByID(ctx, id, mongo.Update{Set: bson.M{"password_hash": hash}})
	return err
}

func (s *Store) FindAccountsByIDs(ctx context.Context, ids []bson.ObjectID) ([]domain.Account, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	res, err := s.Accounts.FindMany(ctx, mongo.Query{Filter: bson.M{"_id": bson.M{"$in": ids}}}, nil, mongo.Page{})
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

// ─── Profiles ─────────────────────────────────────────────────────────────

func (s *Store) CreateProfile(ctx context.Context, p *domain.Profile) error {
	return s.Profiles.Create(ctx, *p)
}

func (s *Store) FindProfileByAccount(ctx context.Context, accountID bson.ObjectID) (*domain.Profile, error) {
	p, err := s.Profiles.FindOne(ctx, mongo.Query{Filter: bson.M{"account_id": accountID}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &p, nil
}

func (s *Store) FindProfileByID(ctx context.Context, id bson.ObjectID) (*domain.Profile, error) {
	p, err := s.Profiles.FindByID(ctx, id)
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &p, nil
}

func (s *Store) UpdateProfile(ctx context.Context, id bson.ObjectID, set bson.M) error {
	_, err := s.Profiles.UpdateByID(ctx, id, mongo.Update{Set: set})
	return err
}

func (s *Store) FindProfilesByIDs(ctx context.Context, ids []bson.ObjectID) ([]domain.Profile, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	res, err := s.Profiles.FindMany(ctx, mongo.Query{Filter: bson.M{"_id": bson.M{"$in": ids}}}, nil, mongo.Page{})
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

// ─── Personal vault ───────────────────────────────────────────────────────

func (s *Store) UpsertVault(ctx context.Context, v *domain.PersonalVault) error {
	existing, err := s.Vaults.FindOne(ctx, mongo.Query{Filter: bson.M{"profile_id": v.ProfileID}})
	if err != nil && !errors.Is(err, mongo.ErrNotFound) {
		return err
	}
	if err == nil {
		v.ID = existing.ID
		_, err = s.Vaults.Replace(ctx, existing.ID, *v)
		return err
	}
	return s.Vaults.Create(ctx, *v)
}

func (s *Store) FindVault(ctx context.Context, profileID bson.ObjectID) (*domain.PersonalVault, error) {
	v, err := s.Vaults.FindOne(ctx, mongo.Query{Filter: bson.M{"profile_id": profileID}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &v, nil
}

func (s *Store) CreateVaultItem(ctx context.Context, item *domain.VaultItem) error {
	return s.VaultItems.Create(ctx, *item)
}

func (s *Store) ListVaultItems(ctx context.Context, profileID bson.ObjectID) ([]domain.VaultItem, error) {
	res, err := s.VaultItems.FindMany(ctx,
		mongo.Query{Filter: bson.M{"profile_id": profileID}},
		[]mongo.SortField{{Field: "updated_at", Order: mongo.Descending}},
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

func (s *Store) FindVaultItem(ctx context.Context, id, profileID bson.ObjectID) (*domain.VaultItem, error) {
	item, err := s.VaultItems.FindOne(ctx, mongo.Query{Filter: bson.M{"_id": id, "profile_id": profileID}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &item, nil
}

func (s *Store) UpdateVaultItem(ctx context.Context, item *domain.VaultItem) error {
	_, err := s.VaultItems.Replace(ctx, item.ID, *item)
	return err
}

func (s *Store) DeleteVaultItem(ctx context.Context, id, profileID bson.ObjectID) error {
	return s.VaultItems.DeleteOne(ctx, mongo.Query{Filter: bson.M{"_id": id, "profile_id": profileID}})
}

// ─── Organizations & memberships ──────────────────────────────────────────

func (s *Store) CreateOrganization(ctx context.Context, o *domain.Organization) error {
	return s.Organizations.Create(ctx, *o)
}

func (s *Store) FindOrganizationBySlug(ctx context.Context, slug string) (*domain.Organization, error) {
	o, err := s.Organizations.FindOne(ctx, mongo.Query{Filter: bson.M{"slug": slug}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &o, nil
}

func (s *Store) FindOrganizationByID(ctx context.Context, id bson.ObjectID) (*domain.Organization, error) {
	o, err := s.Organizations.FindByID(ctx, id)
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &o, nil
}

func (s *Store) UpdateOrganization(ctx context.Context, id bson.ObjectID, set bson.M) error {
	_, err := s.Organizations.UpdateByID(ctx, id, mongo.Update{Set: set})
	return err
}

func (s *Store) FindOrganizationsByIDs(ctx context.Context, ids []bson.ObjectID) ([]domain.Organization, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	res, err := s.Organizations.FindMany(ctx, mongo.Query{Filter: bson.M{"_id": bson.M{"$in": ids}}}, nil, mongo.Page{})
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

func (s *Store) DeleteOrganization(ctx context.Context, id bson.ObjectID) error {
	return s.Organizations.DeleteByID(ctx, id)
}

func (s *Store) CreateMembership(ctx context.Context, m *domain.Membership) error {
	if m.JoinedAt.IsZero() {
		m.JoinedAt = time.Now()
	}
	return s.Memberships.Create(ctx, *m)
}

func (s *Store) FindMembership(ctx context.Context, orgID, profileID bson.ObjectID) (*domain.Membership, error) {
	m, err := s.Memberships.FindOne(ctx, mongo.Query{Filter: bson.M{"organization_id": orgID, "profile_id": profileID}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &m, nil
}

func (s *Store) ListMembershipsByOrg(ctx context.Context, orgID bson.ObjectID) ([]domain.Membership, error) {
	res, err := s.Memberships.FindMany(ctx,
		mongo.Query{Filter: bson.M{"organization_id": orgID}},
		[]mongo.SortField{{Field: "joined_at", Order: mongo.Ascending}},
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

func (s *Store) ListMembershipsByProfile(ctx context.Context, profileID bson.ObjectID) ([]domain.Membership, error) {
	res, err := s.Memberships.FindMany(ctx,
		mongo.Query{Filter: bson.M{"profile_id": profileID}},
		nil,
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

func (s *Store) CountMembershipsByOrg(ctx context.Context, orgID bson.ObjectID) (int64, error) {
	return s.Memberships.Count(ctx, mongo.Query{Filter: bson.M{"organization_id": orgID}})
}

func (s *Store) UpdateMembershipRole(ctx context.Context, id bson.ObjectID, role domain.OrgRole) error {
	_, err := s.Memberships.UpdateByID(ctx, id, mongo.Update{Set: bson.M{"role": role}})
	return err
}

func (s *Store) DeleteMembership(ctx context.Context, id bson.ObjectID) error {
	return s.Memberships.DeleteByID(ctx, id)
}

func (s *Store) DeleteMembershipsByOrg(ctx context.Context, orgID bson.ObjectID) (int64, error) {
	return s.Memberships.DeleteMany(ctx, mongo.Query{Filter: bson.M{"organization_id": orgID}})
}

// ─── Projects ─────────────────────────────────────────────────────────────

func (s *Store) CreateProject(ctx context.Context, p *domain.Project) error {
	return s.Projects.Create(ctx, *p)
}

func (s *Store) FindProjectBySlug(ctx context.Context, orgID bson.ObjectID, slug string) (*domain.Project, error) {
	p, err := s.Projects.FindOne(ctx, mongo.Query{Filter: bson.M{"organization_id": orgID, "slug": slug}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &p, nil
}

func (s *Store) FindProjectByID(ctx context.Context, id, orgID bson.ObjectID) (*domain.Project, error) {
	p, err := s.Projects.FindOne(ctx, mongo.Query{Filter: bson.M{"_id": id, "organization_id": orgID}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &p, nil
}

func (s *Store) ListProjects(ctx context.Context, orgID bson.ObjectID) ([]domain.Project, error) {
	res, err := s.Projects.FindMany(ctx,
		mongo.Query{Filter: bson.M{"organization_id": orgID}},
		[]mongo.SortField{{Field: "name", Order: mongo.Ascending}},
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

func (s *Store) UpdateProject(ctx context.Context, id bson.ObjectID, set bson.M) error {
	_, err := s.Projects.UpdateByID(ctx, id, mongo.Update{Set: set})
	return err
}

func (s *Store) DeleteProject(ctx context.Context, id bson.ObjectID) error {
	return s.Projects.DeleteByID(ctx, id)
}

func (s *Store) DeleteSecretPathsByProject(ctx context.Context, projectID bson.ObjectID) (int64, error) {
	return s.SecretPaths.DeleteMany(ctx, mongo.Query{Filter: bson.M{"project_id": projectID}})
}

func (s *Store) DeleteSecretVersionsByProject(ctx context.Context, projectID bson.ObjectID) (int64, error) {
	return s.SecretVersions.DeleteMany(ctx, mongo.Query{Filter: bson.M{"project_id": projectID}})
}

// ─── Secret paths & versions ──────────────────────────────────────────────

func (s *Store) CreateSecretPath(ctx context.Context, p *domain.SecretPath) error {
	return s.SecretPaths.Create(ctx, *p)
}

func (s *Store) FindSecretPathByPath(ctx context.Context, projectID bson.ObjectID, path string) (*domain.SecretPath, error) {
	p, err := s.SecretPaths.FindOne(ctx, mongo.Query{Filter: bson.M{"project_id": projectID, "path": path}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &p, nil
}

func (s *Store) FindSecretPathByID(ctx context.Context, id, projectID bson.ObjectID) (*domain.SecretPath, error) {
	p, err := s.SecretPaths.FindOne(ctx, mongo.Query{Filter: bson.M{"_id": id, "project_id": projectID}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &p, nil
}

func (s *Store) ListSecretPaths(ctx context.Context, projectID bson.ObjectID, prefix string) ([]domain.SecretPath, error) {
	filter := bson.M{"project_id": projectID}
	if prefix != "" {
		filter["path"] = bson.M{"$regex": "^" + regexp.QuoteMeta(prefix)}
	}
	res, err := s.SecretPaths.FindMany(ctx,
		mongo.Query{Filter: filter},
		[]mongo.SortField{{Field: "path", Order: mongo.Ascending}},
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

func (s *Store) UpdateSecretPath(ctx context.Context, id bson.ObjectID, set bson.M) error {
	_, err := s.SecretPaths.UpdateByID(ctx, id, mongo.Update{Set: set})
	return err
}

func (s *Store) DeleteSecretPath(ctx context.Context, id bson.ObjectID) error {
	return s.SecretPaths.DeleteByID(ctx, id)
}

func (s *Store) DeleteSecretVersionsByPath(ctx context.Context, pathID bson.ObjectID) (int64, error) {
	return s.SecretVersions.DeleteMany(ctx, mongo.Query{Filter: bson.M{"secret_path_id": pathID}})
}

func (s *Store) CreateSecretVersion(ctx context.Context, v *domain.SecretVersion) error {
	return s.SecretVersions.Create(ctx, *v)
}

func (s *Store) FindSecretVersion(ctx context.Context, pathID bson.ObjectID, version int) (*domain.SecretVersion, error) {
	v, err := s.SecretVersions.FindOne(ctx, mongo.Query{Filter: bson.M{"secret_path_id": pathID, "version": version}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &v, nil
}

func (s *Store) ListSecretVersions(ctx context.Context, pathID bson.ObjectID) ([]domain.SecretVersion, error) {
	res, err := s.SecretVersions.FindMany(ctx,
		mongo.Query{Filter: bson.M{"secret_path_id": pathID}},
		[]mongo.SortField{{Field: "version", Order: mongo.Descending}},
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

// ─── Service tokens & CI sync targets ─────────────────────────────────────

func (s *Store) CreateServiceToken(ctx context.Context, t *domain.ServiceToken) error {
	return s.ServiceTokens.Create(ctx, *t)
}

func (s *Store) ListServiceTokensByProject(ctx context.Context, projectID bson.ObjectID) ([]domain.ServiceToken, error) {
	res, err := s.ServiceTokens.FindMany(ctx,
		mongo.Query{Filter: bson.M{"project_id": projectID}},
		[]mongo.SortField{{Field: "created_at", Order: mongo.Descending}},
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

func (s *Store) FindServiceTokenByHash(ctx context.Context, hash string) (*domain.ServiceToken, error) {
	t, err := s.ServiceTokens.FindOne(ctx, mongo.Query{Filter: bson.M{"token_hash": hash}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &t, nil
}

func (s *Store) FindServiceTokenByID(ctx context.Context, id, projectID bson.ObjectID) (*domain.ServiceToken, error) {
	t, err := s.ServiceTokens.FindOne(ctx, mongo.Query{Filter: bson.M{"_id": id, "project_id": projectID}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &t, nil
}

func (s *Store) RevokeServiceToken(ctx context.Context, id bson.ObjectID, at time.Time) error {
	_, err := s.ServiceTokens.UpdateByID(ctx, id, mongo.Update{Set: bson.M{"revoked_at": at}})
	return err
}

func (s *Store) TouchServiceToken(ctx context.Context, id bson.ObjectID, at time.Time) error {
	_, err := s.ServiceTokens.UpdateByID(ctx, id, mongo.Update{Set: bson.M{"last_used_at": at}})
	return err
}

func (s *Store) DeleteServiceTokensByProject(ctx context.Context, projectID bson.ObjectID) (int64, error) {
	return s.ServiceTokens.DeleteMany(ctx, mongo.Query{Filter: bson.M{"project_id": projectID}})
}

func (s *Store) CreateSyncTarget(ctx context.Context, t *domain.SyncTarget) error {
	return s.SyncTargets.Create(ctx, *t)
}

func (s *Store) ListSyncTargetsByProject(ctx context.Context, projectID bson.ObjectID) ([]domain.SyncTarget, error) {
	res, err := s.SyncTargets.FindMany(ctx,
		mongo.Query{Filter: bson.M{"project_id": projectID}},
		[]mongo.SortField{{Field: "created_at", Order: mongo.Descending}},
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

func (s *Store) FindSyncTargetByID(ctx context.Context, id, projectID bson.ObjectID) (*domain.SyncTarget, error) {
	t, err := s.SyncTargets.FindOne(ctx, mongo.Query{Filter: bson.M{"_id": id, "project_id": projectID}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &t, nil
}

func (s *Store) UpdateSyncTarget(ctx context.Context, id bson.ObjectID, set bson.M) error {
	_, err := s.SyncTargets.UpdateByID(ctx, id, mongo.Update{Set: set})
	return err
}

func (s *Store) DeleteSyncTarget(ctx context.Context, id bson.ObjectID) error {
	return s.SyncTargets.DeleteByID(ctx, id)
}

func (s *Store) DeleteSyncTargetsByProject(ctx context.Context, projectID bson.ObjectID) (int64, error) {
	return s.SyncTargets.DeleteMany(ctx, mongo.Query{Filter: bson.M{"project_id": projectID}})
}

// ─── Audit ────────────────────────────────────────────────────────────────

func (s *Store) LogAudit(ctx context.Context, e *domain.AuditEvent) {
	_ = s.AuditEvents.Create(ctx, *e)
}

func (s *Store) ListAudit(ctx context.Context, orgID bson.ObjectID, limit int) ([]domain.AuditEvent, error) {
	if limit <= 0 {
		limit = 100
	}
	res, err := s.AuditEvents.FindMany(ctx,
		mongo.Query{Filter: bson.M{"organization_id": orgID}},
		[]mongo.SortField{{Field: "created_at", Order: mongo.Descending}},
		mongo.Page{Limit: limit},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

// Raw exposes the underlying database for migrations.
func (s *Store) Raw() *driver.Database { return s.db }
