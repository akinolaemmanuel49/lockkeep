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
	"go.mongodb.org/mongo-driver/v2/mongo/options"
	"go.mongodb.org/mongo-driver/v2/mongo/readpref"
)

type Store struct {
	Accounts         mongo.Collection[domain.Account, bson.ObjectID]
	RefreshSessions  mongo.Collection[domain.RefreshSession, bson.ObjectID]
	Profiles         mongo.Collection[domain.Profile, bson.ObjectID]
	Vaults           mongo.Collection[domain.PersonalVault, bson.ObjectID]
	VaultItems       mongo.Collection[domain.VaultItem, bson.ObjectID]
	Organizations    mongo.Collection[domain.Organization, bson.ObjectID]
	Memberships      mongo.Collection[domain.Membership, bson.ObjectID]
	OrgInvites       mongo.Collection[domain.OrgInvite, bson.ObjectID]
	Projects         mongo.Collection[domain.Project, bson.ObjectID]
	SecretPaths      mongo.Collection[domain.SecretPath, bson.ObjectID]
	SecretVersions   mongo.Collection[domain.SecretVersion, bson.ObjectID]
	ServiceTokens    mongo.Collection[domain.ServiceToken, bson.ObjectID]
	SyncTargets      mongo.Collection[domain.SyncTarget, bson.ObjectID]
	OIDCPolicies     mongo.Collection[domain.OIDCTrustPolicy, bson.ObjectID]
	AuditEvents      mongo.Collection[domain.AuditEvent, bson.ObjectID]
	PlatformSettings mongo.Collection[domain.PlatformUISettings, string]

	db *driver.Database
}

func New(db *driver.Database) *Store {
	return &Store{
		Accounts:         mongo.NewCollection[domain.Account, bson.ObjectID](db, "accounts"),
		RefreshSessions:  mongo.NewCollection[domain.RefreshSession, bson.ObjectID](db, "refresh_sessions"),
		Profiles:         mongo.NewCollection[domain.Profile, bson.ObjectID](db, "profiles"),
		Vaults:           mongo.NewCollection[domain.PersonalVault, bson.ObjectID](db, "personal_vaults"),
		VaultItems:       mongo.NewCollection[domain.VaultItem, bson.ObjectID](db, "personal_vault_items"),
		Organizations:    mongo.NewCollection[domain.Organization, bson.ObjectID](db, "organizations"),
		Memberships:      mongo.NewCollection[domain.Membership, bson.ObjectID](db, "org_memberships"),
		OrgInvites:       mongo.NewCollection[domain.OrgInvite, bson.ObjectID](db, "org_invites"),
		Projects:         mongo.NewCollection[domain.Project, bson.ObjectID](db, "org_projects"),
		SecretPaths:      mongo.NewCollection[domain.SecretPath, bson.ObjectID](db, "org_secret_paths"),
		SecretVersions:   mongo.NewCollection[domain.SecretVersion, bson.ObjectID](db, "org_secret_versions"),
		ServiceTokens:    mongo.NewCollection[domain.ServiceToken, bson.ObjectID](db, "org_service_tokens"),
		SyncTargets:      mongo.NewCollection[domain.SyncTarget, bson.ObjectID](db, "org_sync_targets"),
		OIDCPolicies:     mongo.NewCollection[domain.OIDCTrustPolicy, bson.ObjectID](db, "org_oidc_policies"),
		AuditEvents:      mongo.NewCollection[domain.AuditEvent, bson.ObjectID](db, "org_audit_events"),
		PlatformSettings: mongo.NewCollection[domain.PlatformUISettings, string](db, "platform_settings"),
		db:               db,
	}
}

func (s *Store) Ping(ctx context.Context) error {
	if s.db == nil {
		return errors.New("database not initialized")
	}
	return s.db.Client().Ping(ctx, readpref.Primary())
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
		{s.RefreshSessions, []string{"token_hash"}, true},
		{s.RefreshSessions, []string{"account_id", "family_id"}, false},
		{s.Profiles, []string{"account_id"}, true},
		{s.Vaults, []string{"profile_id"}, true},
		{s.VaultItems, []string{"profile_id", "updated_at"}, false},
		{s.Organizations, []string{"slug"}, true},
		{s.Memberships, []string{"organization_id", "profile_id"}, true},
		{s.Memberships, []string{"profile_id"}, false},
		{s.OrgInvites, []string{"token_hash"}, true},
		{s.OrgInvites, []string{"organization_id", "created_at"}, false},
		{s.OrgInvites, []string{"email"}, false},
		{s.Projects, []string{"organization_id", "slug"}, true},
		{s.SecretPaths, []string{"project_id", "path"}, true},
		{s.SecretVersions, []string{"secret_path_id", "version"}, true},
		{s.ServiceTokens, []string{"token_hash"}, true},
		{s.ServiceTokens, []string{"project_id", "created_at"}, false},
		{s.SyncTargets, []string{"project_id", "created_at"}, false},
		{s.OIDCPolicies, []string{"project_id", "created_at"}, false},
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

func (s *Store) UpdateAccountTOTP(ctx context.Context, id bson.ObjectID, enabled bool, ciphertext, nonce []byte, recoveryHashes []string) error {
	_, err := s.Accounts.UpdateByID(ctx, id, mongo.Update{Set: bson.M{
		"totp_enabled":           enabled,
		"totp_secret_ciphertext": ciphertext,
		"totp_secret_nonce":      nonce,
		"totp_recovery_hashes":   recoveryHashes,
	}})
	return err
}

// ─── Refresh sessions ─────────────────────────────────────────────────────

func (s *Store) CreateRefreshSession(ctx context.Context, rs *domain.RefreshSession) error {
	return s.RefreshSessions.Create(ctx, *rs)
}

func (s *Store) FindRefreshSessionByHash(ctx context.Context, hash string) (*domain.RefreshSession, error) {
	rs, err := s.RefreshSessions.FindOne(ctx, mongo.Query{Filter: bson.M{"token_hash": hash}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &rs, nil
}

func (s *Store) MarkRefreshSessionReplaced(ctx context.Context, id, replacedBy bson.ObjectID, at time.Time) error {
	_, err := s.RefreshSessions.UpdateByID(ctx, id, mongo.Update{Set: bson.M{
		"replaced_by": replacedBy,
		"revoked_at":  at,
	}})
	return err
}

func (s *Store) RevokeRefreshSession(ctx context.Context, id bson.ObjectID, at time.Time) error {
	_, err := s.RefreshSessions.UpdateByID(ctx, id, mongo.Update{Set: bson.M{"revoked_at": at}})
	return err
}

func (s *Store) RevokeRefreshFamily(ctx context.Context, familyID string, at time.Time) error {
	_, err := s.RefreshSessions.UpdateMany(ctx,
		mongo.Query{Filter: bson.M{"family_id": familyID, "revoked_at": bson.M{"$exists": false}}},
		mongo.Update{Set: bson.M{"revoked_at": at}},
	)
	return err
}

func (s *Store) RevokeAllAccountRefreshSessions(ctx context.Context, accountID bson.ObjectID, at time.Time) error {
	_, err := s.RefreshSessions.UpdateMany(ctx,
		mongo.Query{Filter: bson.M{"account_id": accountID, "revoked_at": bson.M{"$exists": false}}},
		mongo.Update{Set: bson.M{"revoked_at": at}},
	)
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
	now := time.Now()
	v.UpdatedAt = now
	if v.CreatedAt.IsZero() {
		v.CreatedAt = now
	}
	if s.db != nil {
		doc := bson.M{
			"profile_id":        v.ProfileID,
			"version":           v.Version,
			"verification_hash": v.VerificationHash,
			"kdf":               v.KDF,
			"created_at":        v.CreatedAt,
			"updated_at":        v.UpdatedAt,
		}
		_, err := s.db.Collection("personal_vaults").UpdateOne(
			ctx,
			bson.M{"profile_id": v.ProfileID},
			bson.M{"$set": doc},
			options.UpdateOne().SetUpsert(true),
		)
		return err
	}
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

func (s *Store) DestroySecretVersion(ctx context.Context, id bson.ObjectID) error {
	_, err := s.SecretVersions.UpdateByID(ctx, id, mongo.Update{Set: bson.M{
		"destroyed":  true,
		"ciphertext": []byte{},
		"nonce":      []byte{},
		"data_hash":  "",
	}})
	return err
}

func (s *Store) UpdateSecretVersionCiphertext(ctx context.Context, id bson.ObjectID, keyVersion int, ciphertext, nonce []byte) error {
	_, err := s.SecretVersions.UpdateByID(ctx, id, mongo.Update{Set: bson.M{
		"key_version": keyVersion,
		"ciphertext":  ciphertext,
		"nonce":       nonce,
	}})
	return err
}

func (s *Store) ListSecretVersionsByOrg(ctx context.Context, orgID bson.ObjectID) ([]domain.SecretVersion, error) {
	res, err := s.SecretVersions.FindMany(ctx,
		mongo.Query{Filter: bson.M{"organization_id": orgID, "destroyed": bson.M{"$ne": true}}},
		nil,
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

func (s *Store) DeleteServiceTokensByOrg(ctx context.Context, orgID bson.ObjectID) (int64, error) {
	return s.ServiceTokens.DeleteMany(ctx, mongo.Query{Filter: bson.M{"organization_id": orgID}})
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

func (s *Store) DeleteSyncTargetsByOrg(ctx context.Context, orgID bson.ObjectID) (int64, error) {
	return s.SyncTargets.DeleteMany(ctx, mongo.Query{Filter: bson.M{"organization_id": orgID}})
}

func (s *Store) ListSyncTargetsByOrg(ctx context.Context, orgID bson.ObjectID) ([]domain.SyncTarget, error) {
	res, err := s.SyncTargets.FindMany(ctx,
		mongo.Query{Filter: bson.M{"organization_id": orgID}},
		nil,
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

// ─── Org invites ──────────────────────────────────────────────────────────

func (s *Store) CreateOrgInvite(ctx context.Context, inv *domain.OrgInvite) error {
	return s.OrgInvites.Create(ctx, *inv)
}

func (s *Store) ListOrgInvites(ctx context.Context, orgID bson.ObjectID) ([]domain.OrgInvite, error) {
	res, err := s.OrgInvites.FindMany(ctx,
		mongo.Query{Filter: bson.M{"organization_id": orgID}},
		[]mongo.SortField{{Field: "created_at", Order: mongo.Descending}},
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

func (s *Store) ListPendingInvitesByEmail(ctx context.Context, email string, now time.Time) ([]domain.OrgInvite, error) {
	res, err := s.OrgInvites.FindMany(ctx,
		mongo.Query{Filter: bson.M{
			"email":       email,
			"accepted_at": bson.M{"$exists": false},
			"revoked_at":  bson.M{"$exists": false},
			"expires_at":  bson.M{"$gt": now},
		}},
		[]mongo.SortField{{Field: "created_at", Order: mongo.Descending}},
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

func (s *Store) FindOrgInviteByHash(ctx context.Context, hash string) (*domain.OrgInvite, error) {
	inv, err := s.OrgInvites.FindOne(ctx, mongo.Query{Filter: bson.M{"token_hash": hash}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &inv, nil
}

func (s *Store) FindOrgInviteByID(ctx context.Context, id, orgID bson.ObjectID) (*domain.OrgInvite, error) {
	inv, err := s.OrgInvites.FindOne(ctx, mongo.Query{Filter: bson.M{"_id": id, "organization_id": orgID}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &inv, nil
}

func (s *Store) MarkOrgInviteAccepted(ctx context.Context, id bson.ObjectID, at time.Time) error {
	_, err := s.OrgInvites.UpdateByID(ctx, id, mongo.Update{Set: bson.M{"accepted_at": at}})
	return err
}

func (s *Store) RevokeOrgInvite(ctx context.Context, id bson.ObjectID, at time.Time) error {
	_, err := s.OrgInvites.UpdateByID(ctx, id, mongo.Update{Set: bson.M{"revoked_at": at}})
	return err
}

func (s *Store) DeleteOrgInvitesByOrg(ctx context.Context, orgID bson.ObjectID) (int64, error) {
	return s.OrgInvites.DeleteMany(ctx, mongo.Query{Filter: bson.M{"organization_id": orgID}})
}

// ─── OIDC trust policies ──────────────────────────────────────────────────

func (s *Store) CreateOIDCPolicy(ctx context.Context, p *domain.OIDCTrustPolicy) error {
	return s.OIDCPolicies.Create(ctx, *p)
}

func (s *Store) ListOIDCPoliciesByProject(ctx context.Context, projectID bson.ObjectID) ([]domain.OIDCTrustPolicy, error) {
	res, err := s.OIDCPolicies.FindMany(ctx,
		mongo.Query{Filter: bson.M{"project_id": projectID}},
		[]mongo.SortField{{Field: "created_at", Order: mongo.Descending}},
		mongo.Page{},
	)
	if err != nil {
		return nil, err
	}
	return res.Data, nil
}

func (s *Store) FindOIDCPolicyByID(ctx context.Context, id, projectID bson.ObjectID) (*domain.OIDCTrustPolicy, error) {
	p, err := s.OIDCPolicies.FindOne(ctx, mongo.Query{Filter: bson.M{"_id": id, "project_id": projectID}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &p, nil
}

func (s *Store) DeleteOIDCPolicy(ctx context.Context, id bson.ObjectID) error {
	return s.OIDCPolicies.DeleteByID(ctx, id)
}

func (s *Store) DeleteOIDCPoliciesByProject(ctx context.Context, projectID bson.ObjectID) (int64, error) {
	return s.OIDCPolicies.DeleteMany(ctx, mongo.Query{Filter: bson.M{"project_id": projectID}})
}

func (s *Store) DeleteOIDCPoliciesByOrg(ctx context.Context, orgID bson.ObjectID) (int64, error) {
	return s.OIDCPolicies.DeleteMany(ctx, mongo.Query{Filter: bson.M{"organization_id": orgID}})
}

// ─── Audit ────────────────────────────────────────────────────────────────

type AuditFilter struct {
	Action         string
	ResourceType   string
	ActorProfileID *bson.ObjectID
	From           *time.Time
	To             *time.Time
	Limit          int
	Offset         int
}

func (s *Store) LogAudit(ctx context.Context, e *domain.AuditEvent) {
	_ = s.AuditEvents.Create(ctx, *e)
}

func (s *Store) ListAudit(ctx context.Context, orgID bson.ObjectID, limit int) ([]domain.AuditEvent, error) {
	events, _, err := s.ListAuditFiltered(ctx, orgID, AuditFilter{Limit: limit})
	return events, err
}

func (s *Store) ListAuditFiltered(ctx context.Context, orgID bson.ObjectID, f AuditFilter) ([]domain.AuditEvent, int64, error) {
	limit := f.Limit
	if limit <= 0 {
		limit = 50
	}
	if limit > 500 {
		limit = 500
	}
	offset := f.Offset
	if offset < 0 {
		offset = 0
	}
	filter := bson.M{"organization_id": orgID}
	if f.Action != "" {
		filter["action"] = f.Action
	}
	if f.ResourceType != "" {
		filter["resource_type"] = f.ResourceType
	}
	if f.ActorProfileID != nil {
		filter["actor_profile_id"] = *f.ActorProfileID
	}
	if f.From != nil || f.To != nil {
		rangeQ := bson.M{}
		if f.From != nil {
			rangeQ["$gte"] = *f.From
		}
		if f.To != nil {
			rangeQ["$lte"] = *f.To
		}
		filter["created_at"] = rangeQ
	}
	res, err := s.AuditEvents.FindMany(ctx,
		mongo.Query{Filter: filter},
		[]mongo.SortField{{Field: "created_at", Order: mongo.Descending}},
		mongo.Page{Limit: limit, Offset: offset},
	)
	if err != nil {
		return nil, 0, err
	}
	return res.Data, res.TotalCount, nil
}

// Raw exposes the underlying database for migrations.
func (s *Store) Raw() *driver.Database { return s.db }

// ─── Platform UI settings & privacy-preserving storage stats ──────────────

const uiSettingsDocID = "ui"

func defaultPlatformUISettings() *domain.PlatformUISettings {
	return &domain.PlatformUISettings{
		ID:           uiSettingsDocID,
		Corners:      "rounded",
		DefaultTheme: "system",
		Density:      "comfortable",
	}
}

func (s *Store) GetUISettings(ctx context.Context) (*domain.PlatformUISettings, error) {
	doc, err := s.PlatformSettings.FindByID(ctx, uiSettingsDocID)
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return defaultPlatformUISettings(), nil
		}
		return nil, err
	}
	if doc.Corners == "" {
		doc.Corners = "rounded"
	}
	if doc.DefaultTheme == "" {
		doc.DefaultTheme = "system"
	}
	if doc.Density == "" {
		doc.Density = "comfortable"
	}
	return &doc, nil
}

func (s *Store) UpsertUISettings(ctx context.Context, settings *domain.PlatformUISettings) error {
	settings.ID = uiSettingsDocID
	settings.UpdatedAt = time.Now()
	if s.db != nil {
		_, err := s.db.Collection("platform_settings").UpdateOne(
			ctx,
			bson.M{"_id": uiSettingsDocID},
			bson.M{"$set": bson.M{
				"corners":       settings.Corners,
				"default_theme": settings.DefaultTheme,
				"density":       settings.Density,
				"updated_by":    settings.UpdatedBy,
				"updated_at":    settings.UpdatedAt,
			}},
			options.UpdateOne().SetUpsert(true),
		)
		return err
	}
	existing, err := s.PlatformSettings.FindByID(ctx, uiSettingsDocID)
	if err == nil && existing.ID != "" {
		_, err = s.PlatformSettings.Replace(ctx, uiSettingsDocID, *settings)
		return err
	}
	return s.PlatformSettings.Create(ctx, *settings)
}

// StorageStats returns aggregate byte-size and ping metrics for the database
// without reading or exposing document/secret counts.
func (s *Store) StorageStats(ctx context.Context) (domain.StorageMetrics, error) {
	var out domain.StorageMetrics
	if s.db == nil {
		return out, nil
	}
	start := time.Now()
	if err := s.Ping(ctx); err != nil {
		return out, err
	}
	out.PingLatencyMs = float64(time.Since(start).Microseconds()) / 1000.0

	var raw struct {
		DataSize    int64 `bson:"dataSize"`
		StorageSize int64 `bson:"storageSize"`
		IndexSize   int64 `bson:"indexSize"`
		FSUsedSize  int64 `bson:"fsUsedSize"`
		FSTotalSize int64 `bson:"fsTotalSize"`
		Collections int64 `bson:"collections"`
	}
	if err := s.db.RunCommand(ctx, bson.D{{Key: "dbStats", Value: 1}, {Key: "scale", Value: 1}}).Decode(&raw); err != nil {
		return out, err
	}
	out.DataSizeBytes = raw.DataSize
	out.StorageSizeBytes = raw.StorageSize
	out.IndexSizeBytes = raw.IndexSize
	out.FSUsedBytes = raw.FSUsedSize
	out.FSTotalBytes = raw.FSTotalSize
	out.Collections = raw.Collections
	return out, nil
}
