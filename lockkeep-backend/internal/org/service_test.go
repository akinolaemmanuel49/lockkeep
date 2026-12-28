package org

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/seal"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/store"
	"github.com/golang-jwt/jwt/v5"
	"go.mongodb.org/mongo-driver/v2/bson"
)

type memOrgRepo struct {
	accounts      map[bson.ObjectID]domain.Account
	profiles      map[bson.ObjectID]domain.Profile
	orgs          map[bson.ObjectID]domain.Organization
	memberships   map[bson.ObjectID]domain.Membership
	projects      map[bson.ObjectID]domain.Project
	paths         map[bson.ObjectID]domain.SecretPath
	versions      map[bson.ObjectID]domain.SecretVersion
	serviceTokens map[bson.ObjectID]domain.ServiceToken
	syncTargets   map[bson.ObjectID]domain.SyncTarget
	invites       map[bson.ObjectID]domain.OrgInvite
	oidcPolicies  map[bson.ObjectID]domain.OIDCTrustPolicy
	audits        []domain.AuditEvent
}

func newMemOrgRepo() *memOrgRepo {
	return &memOrgRepo{
		accounts:      make(map[bson.ObjectID]domain.Account),
		profiles:      make(map[bson.ObjectID]domain.Profile),
		orgs:          make(map[bson.ObjectID]domain.Organization),
		memberships:   make(map[bson.ObjectID]domain.Membership),
		projects:      make(map[bson.ObjectID]domain.Project),
		paths:         make(map[bson.ObjectID]domain.SecretPath),
		versions:      make(map[bson.ObjectID]domain.SecretVersion),
		serviceTokens: make(map[bson.ObjectID]domain.ServiceToken),
		syncTargets:   make(map[bson.ObjectID]domain.SyncTarget),
		invites:       make(map[bson.ObjectID]domain.OrgInvite),
		oidcPolicies:  make(map[bson.ObjectID]domain.OIDCTrustPolicy),
	}
}

func (r *memOrgRepo) seedUser(email, name string) (domain.Account, domain.Profile) {
	a := domain.Account{ID: bson.NewObjectID(), Email: email, Status: domain.AccountStatusActive}
	p := domain.Profile{ID: bson.NewObjectID(), AccountID: a.ID, DisplayName: name}
	r.accounts[a.ID] = a
	r.profiles[p.ID] = p
	return a, p
}

func (r *memOrgRepo) CreateOrganization(_ context.Context, o *domain.Organization) error {
	r.orgs[o.ID] = *o
	return nil
}
func (r *memOrgRepo) FindOrganizationBySlug(_ context.Context, slug string) (*domain.Organization, error) {
	for _, o := range r.orgs {
		if o.Slug == slug {
			cp := o
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memOrgRepo) FindOrganizationByID(_ context.Context, id bson.ObjectID) (*domain.Organization, error) {
	o, ok := r.orgs[id]
	if !ok {
		return nil, nil
	}
	cp := o
	return &cp, nil
}
func (r *memOrgRepo) UpdateOrganization(_ context.Context, id bson.ObjectID, set bson.M) error {
	if o, ok := r.orgs[id]; ok {
		if n, ok := set["name"].(string); ok {
			o.Name = n
		}
		if s, ok := set["slug"].(string); ok {
			o.Slug = s
		}
		r.orgs[id] = o
	}
	return nil
}
func (r *memOrgRepo) FindOrganizationsByIDs(_ context.Context, ids []bson.ObjectID) ([]domain.Organization, error) {
	var out []domain.Organization
	for _, id := range ids {
		if o, ok := r.orgs[id]; ok {
			out = append(out, o)
		}
	}
	return out, nil
}
func (r *memOrgRepo) DeleteOrganization(_ context.Context, id bson.ObjectID) error {
	delete(r.orgs, id)
	return nil
}
func (r *memOrgRepo) CreateMembership(_ context.Context, m *domain.Membership) error {
	if m.JoinedAt.IsZero() {
		m.JoinedAt = time.Now()
	}
	r.memberships[m.ID] = *m
	return nil
}
func (r *memOrgRepo) FindMembership(_ context.Context, orgID, profileID bson.ObjectID) (*domain.Membership, error) {
	for _, m := range r.memberships {
		if m.OrganizationID == orgID && m.ProfileID == profileID {
			cp := m
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memOrgRepo) ListMembershipsByOrg(_ context.Context, orgID bson.ObjectID) ([]domain.Membership, error) {
	var out []domain.Membership
	for _, m := range r.memberships {
		if m.OrganizationID == orgID {
			out = append(out, m)
		}
	}
	return out, nil
}
func (r *memOrgRepo) ListMembershipsByProfile(_ context.Context, profileID bson.ObjectID) ([]domain.Membership, error) {
	var out []domain.Membership
	for _, m := range r.memberships {
		if m.ProfileID == profileID {
			out = append(out, m)
		}
	}
	return out, nil
}
func (r *memOrgRepo) UpdateMembershipRole(_ context.Context, id bson.ObjectID, role domain.OrgRole) error {
	if m, ok := r.memberships[id]; ok {
		m.Role = role
		r.memberships[id] = m
	}
	return nil
}
func (r *memOrgRepo) DeleteMembership(_ context.Context, id bson.ObjectID) error {
	delete(r.memberships, id)
	return nil
}
func (r *memOrgRepo) DeleteMembershipsByOrg(_ context.Context, orgID bson.ObjectID) (int64, error) {
	var n int64
	for id, m := range r.memberships {
		if m.OrganizationID == orgID {
			delete(r.memberships, id)
			n++
		}
	}
	return n, nil
}
func (r *memOrgRepo) FindAccountByEmail(_ context.Context, email string) (*domain.Account, error) {
	for _, a := range r.accounts {
		if a.Email == email {
			cp := a
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memOrgRepo) FindAccountsByIDs(_ context.Context, ids []bson.ObjectID) ([]domain.Account, error) {
	var out []domain.Account
	for _, id := range ids {
		if a, ok := r.accounts[id]; ok {
			out = append(out, a)
		}
	}
	return out, nil
}
func (r *memOrgRepo) FindProfileByAccount(_ context.Context, accountID bson.ObjectID) (*domain.Profile, error) {
	for _, p := range r.profiles {
		if p.AccountID == accountID {
			cp := p
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memOrgRepo) FindProfileByID(_ context.Context, id bson.ObjectID) (*domain.Profile, error) {
	p, ok := r.profiles[id]
	if !ok {
		return nil, nil
	}
	cp := p
	return &cp, nil
}
func (r *memOrgRepo) FindProfilesByIDs(_ context.Context, ids []bson.ObjectID) ([]domain.Profile, error) {
	var out []domain.Profile
	for _, id := range ids {
		if p, ok := r.profiles[id]; ok {
			out = append(out, p)
		}
	}
	return out, nil
}
func (r *memOrgRepo) CreateProject(_ context.Context, p *domain.Project) error {
	r.projects[p.ID] = *p
	return nil
}
func (r *memOrgRepo) FindProjectBySlug(_ context.Context, orgID bson.ObjectID, slug string) (*domain.Project, error) {
	for _, p := range r.projects {
		if p.OrganizationID == orgID && p.Slug == slug {
			cp := p
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memOrgRepo) FindProjectByID(_ context.Context, id, orgID bson.ObjectID) (*domain.Project, error) {
	p, ok := r.projects[id]
	if !ok || p.OrganizationID != orgID {
		return nil, nil
	}
	cp := p
	return &cp, nil
}
func (r *memOrgRepo) ListProjects(_ context.Context, orgID bson.ObjectID) ([]domain.Project, error) {
	var out []domain.Project
	for _, p := range r.projects {
		if p.OrganizationID == orgID {
			out = append(out, p)
		}
	}
	return out, nil
}
func (r *memOrgRepo) UpdateProject(_ context.Context, id bson.ObjectID, set bson.M) error {
	if p, ok := r.projects[id]; ok {
		if n, ok := set["name"].(string); ok {
			p.Name = n
		}
		r.projects[id] = p
	}
	return nil
}
func (r *memOrgRepo) DeleteProject(_ context.Context, id bson.ObjectID) error {
	delete(r.projects, id)
	return nil
}
func (r *memOrgRepo) DeleteSecretPathsByProject(_ context.Context, projectID bson.ObjectID) (int64, error) {
	var n int64
	for id, sp := range r.paths {
		if sp.ProjectID == projectID {
			delete(r.paths, id)
			n++
		}
	}
	return n, nil
}
func (r *memOrgRepo) DeleteSecretVersionsByProject(_ context.Context, projectID bson.ObjectID) (int64, error) {
	var n int64
	for id, sv := range r.versions {
		if sv.ProjectID == projectID {
			delete(r.versions, id)
			n++
		}
	}
	return n, nil
}
func (r *memOrgRepo) CreateSecretPath(_ context.Context, p *domain.SecretPath) error {
	r.paths[p.ID] = *p
	return nil
}
func (r *memOrgRepo) FindSecretPathByPath(_ context.Context, projectID bson.ObjectID, path string) (*domain.SecretPath, error) {
	for _, p := range r.paths {
		if p.ProjectID == projectID && p.Path == path {
			cp := p
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memOrgRepo) FindSecretPathByID(_ context.Context, id, projectID bson.ObjectID) (*domain.SecretPath, error) {
	p, ok := r.paths[id]
	if !ok || p.ProjectID != projectID {
		return nil, nil
	}
	cp := p
	return &cp, nil
}
func (r *memOrgRepo) ListSecretPaths(_ context.Context, projectID bson.ObjectID, _ string) ([]domain.SecretPath, error) {
	var out []domain.SecretPath
	for _, p := range r.paths {
		if p.ProjectID == projectID {
			out = append(out, p)
		}
	}
	return out, nil
}
func (r *memOrgRepo) UpdateSecretPath(_ context.Context, id bson.ObjectID, set bson.M) error {
	if p, ok := r.paths[id]; ok {
		if cv, ok := set["current_version"].(int); ok {
			p.CurrentVersion = cv
		}
		if lv, ok := set["latest_version"].(int); ok {
			p.LatestVersion = lv
		}
		if kt, ok := set["key_types"].(map[string]domain.KeyKind); ok {
			p.KeyTypes = kt
		}
		r.paths[id] = p
	}
	return nil
}
func (r *memOrgRepo) DeleteSecretPath(_ context.Context, id bson.ObjectID) error {
	delete(r.paths, id)
	return nil
}
func (r *memOrgRepo) DeleteSecretVersionsByPath(_ context.Context, pathID bson.ObjectID) (int64, error) {
	var n int64
	for id, v := range r.versions {
		if v.SecretPathID == pathID {
			delete(r.versions, id)
			n++
		}
	}
	return n, nil
}
func (r *memOrgRepo) CreateSecretVersion(_ context.Context, v *domain.SecretVersion) error {
	r.versions[v.ID] = *v
	return nil
}
func (r *memOrgRepo) FindSecretVersion(_ context.Context, pathID bson.ObjectID, version int) (*domain.SecretVersion, error) {
	for _, v := range r.versions {
		if v.SecretPathID == pathID && v.Version == version {
			cp := v
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memOrgRepo) ListSecretVersions(_ context.Context, pathID bson.ObjectID) ([]domain.SecretVersion, error) {
	var out []domain.SecretVersion
	for _, v := range r.versions {
		if v.SecretPathID == pathID {
			out = append(out, v)
		}
	}
	return out, nil
}
func (r *memOrgRepo) DestroySecretVersion(_ context.Context, id bson.ObjectID) error {
	if v, ok := r.versions[id]; ok {
		v.Destroyed = true
		v.Ciphertext = nil
		v.Nonce = nil
		r.versions[id] = v
	}
	return nil
}
func (r *memOrgRepo) UpdateSecretVersionCiphertext(_ context.Context, id bson.ObjectID, keyVersion int, ct, nonce []byte) error {
	if v, ok := r.versions[id]; ok {
		v.KeyVersion = keyVersion
		v.Ciphertext = ct
		v.Nonce = nonce
		r.versions[id] = v
	}
	return nil
}
func (r *memOrgRepo) ListSecretVersionsByOrg(_ context.Context, orgID bson.ObjectID) ([]domain.SecretVersion, error) {
	var out []domain.SecretVersion
	for _, v := range r.versions {
		if v.OrganizationID == orgID && !v.Destroyed {
			out = append(out, v)
		}
	}
	return out, nil
}
func (r *memOrgRepo) CreateServiceToken(_ context.Context, t *domain.ServiceToken) error {
	r.serviceTokens[t.ID] = *t
	return nil
}
func (r *memOrgRepo) ListServiceTokensByProject(_ context.Context, projectID bson.ObjectID) ([]domain.ServiceToken, error) {
	var out []domain.ServiceToken
	for _, t := range r.serviceTokens {
		if t.ProjectID == projectID {
			out = append(out, t)
		}
	}
	return out, nil
}
func (r *memOrgRepo) FindServiceTokenByHash(_ context.Context, hash string) (*domain.ServiceToken, error) {
	for _, t := range r.serviceTokens {
		if t.TokenHash == hash {
			cp := t
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memOrgRepo) FindServiceTokenByID(_ context.Context, id, projectID bson.ObjectID) (*domain.ServiceToken, error) {
	t, ok := r.serviceTokens[id]
	if !ok || t.ProjectID != projectID {
		return nil, nil
	}
	cp := t
	return &cp, nil
}
func (r *memOrgRepo) RevokeServiceToken(_ context.Context, id bson.ObjectID, at time.Time) error {
	if t, ok := r.serviceTokens[id]; ok {
		t.RevokedAt = &at
		r.serviceTokens[id] = t
	}
	return nil
}
func (r *memOrgRepo) TouchServiceToken(_ context.Context, id bson.ObjectID, at time.Time) error {
	if t, ok := r.serviceTokens[id]; ok {
		t.LastUsedAt = &at
		r.serviceTokens[id] = t
	}
	return nil
}
func (r *memOrgRepo) DeleteServiceTokensByProject(_ context.Context, projectID bson.ObjectID) (int64, error) {
	var n int64
	for id, t := range r.serviceTokens {
		if t.ProjectID == projectID {
			delete(r.serviceTokens, id)
			n++
		}
	}
	return n, nil
}
func (r *memOrgRepo) DeleteServiceTokensByOrg(_ context.Context, orgID bson.ObjectID) (int64, error) {
	var n int64
	for id, t := range r.serviceTokens {
		if t.OrganizationID == orgID {
			delete(r.serviceTokens, id)
			n++
		}
	}
	return n, nil
}
func (r *memOrgRepo) CreateSyncTarget(_ context.Context, t *domain.SyncTarget) error {
	r.syncTargets[t.ID] = *t
	return nil
}
func (r *memOrgRepo) ListSyncTargetsByProject(_ context.Context, projectID bson.ObjectID) ([]domain.SyncTarget, error) {
	var out []domain.SyncTarget
	for _, t := range r.syncTargets {
		if t.ProjectID == projectID {
			out = append(out, t)
		}
	}
	return out, nil
}
func (r *memOrgRepo) ListSyncTargetsByOrg(_ context.Context, orgID bson.ObjectID) ([]domain.SyncTarget, error) {
	var out []domain.SyncTarget
	for _, t := range r.syncTargets {
		if t.OrganizationID == orgID {
			out = append(out, t)
		}
	}
	return out, nil
}
func (r *memOrgRepo) FindSyncTargetByID(_ context.Context, id, projectID bson.ObjectID) (*domain.SyncTarget, error) {
	t, ok := r.syncTargets[id]
	if !ok || t.ProjectID != projectID {
		return nil, nil
	}
	cp := t
	return &cp, nil
}
func (r *memOrgRepo) UpdateSyncTarget(_ context.Context, id bson.ObjectID, set bson.M) error {
	if t, ok := r.syncTargets[id]; ok {
		if kv, ok := set["key_version"].(int); ok {
			t.KeyVersion = kv
		}
		if ct, ok := set["credential_ciphertext"].([]byte); ok {
			t.CredentialCiphertext = ct
		}
		if n, ok := set["credential_nonce"].([]byte); ok {
			t.CredentialNonce = n
		}
		r.syncTargets[id] = t
	}
	return nil
}
func (r *memOrgRepo) DeleteSyncTarget(_ context.Context, id bson.ObjectID) error {
	delete(r.syncTargets, id)
	return nil
}
func (r *memOrgRepo) DeleteSyncTargetsByProject(_ context.Context, projectID bson.ObjectID) (int64, error) {
	var n int64
	for id, t := range r.syncTargets {
		if t.ProjectID == projectID {
			delete(r.syncTargets, id)
			n++
		}
	}
	return n, nil
}
func (r *memOrgRepo) DeleteSyncTargetsByOrg(_ context.Context, orgID bson.ObjectID) (int64, error) {
	var n int64
	for id, t := range r.syncTargets {
		if t.OrganizationID == orgID {
			delete(r.syncTargets, id)
			n++
		}
	}
	return n, nil
}
func (r *memOrgRepo) CreateOrgInvite(_ context.Context, inv *domain.OrgInvite) error {
	r.invites[inv.ID] = *inv
	return nil
}
func (r *memOrgRepo) ListOrgInvites(_ context.Context, orgID bson.ObjectID) ([]domain.OrgInvite, error) {
	var out []domain.OrgInvite
	for _, inv := range r.invites {
		if inv.OrganizationID == orgID {
			out = append(out, inv)
		}
	}
	return out, nil
}
func (r *memOrgRepo) ListPendingInvitesByEmail(_ context.Context, email string, now time.Time) ([]domain.OrgInvite, error) {
	var out []domain.OrgInvite
	for _, inv := range r.invites {
		if inv.Email == email && inv.AcceptedAt == nil && inv.RevokedAt == nil && inv.ExpiresAt.After(now) {
			out = append(out, inv)
		}
	}
	return out, nil
}
func (r *memOrgRepo) FindOrgInviteByHash(_ context.Context, hash string) (*domain.OrgInvite, error) {
	for _, inv := range r.invites {
		if inv.TokenHash == hash {
			cp := inv
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memOrgRepo) FindOrgInviteByID(_ context.Context, id, orgID bson.ObjectID) (*domain.OrgInvite, error) {
	inv, ok := r.invites[id]
	if !ok || inv.OrganizationID != orgID {
		return nil, nil
	}
	cp := inv
	return &cp, nil
}
func (r *memOrgRepo) MarkOrgInviteAccepted(_ context.Context, id bson.ObjectID, at time.Time) error {
	if inv, ok := r.invites[id]; ok {
		inv.AcceptedAt = &at
		r.invites[id] = inv
	}
	return nil
}
func (r *memOrgRepo) RevokeOrgInvite(_ context.Context, id bson.ObjectID, at time.Time) error {
	if inv, ok := r.invites[id]; ok {
		inv.RevokedAt = &at
		r.invites[id] = inv
	}
	return nil
}
func (r *memOrgRepo) DeleteOrgInvitesByOrg(_ context.Context, orgID bson.ObjectID) (int64, error) {
	var n int64
	for id, inv := range r.invites {
		if inv.OrganizationID == orgID {
			delete(r.invites, id)
			n++
		}
	}
	return n, nil
}
func (r *memOrgRepo) CreateOIDCPolicy(_ context.Context, p *domain.OIDCTrustPolicy) error {
	r.oidcPolicies[p.ID] = *p
	return nil
}
func (r *memOrgRepo) ListOIDCPoliciesByProject(_ context.Context, projectID bson.ObjectID) ([]domain.OIDCTrustPolicy, error) {
	var out []domain.OIDCTrustPolicy
	for _, p := range r.oidcPolicies {
		if p.ProjectID == projectID {
			out = append(out, p)
		}
	}
	return out, nil
}
func (r *memOrgRepo) FindOIDCPolicyByID(_ context.Context, id, projectID bson.ObjectID) (*domain.OIDCTrustPolicy, error) {
	p, ok := r.oidcPolicies[id]
	if !ok || p.ProjectID != projectID {
		return nil, nil
	}
	cp := p
	return &cp, nil
}
func (r *memOrgRepo) DeleteOIDCPolicy(_ context.Context, id bson.ObjectID) error {
	delete(r.oidcPolicies, id)
	return nil
}
func (r *memOrgRepo) DeleteOIDCPoliciesByProject(_ context.Context, projectID bson.ObjectID) (int64, error) {
	var n int64
	for id, p := range r.oidcPolicies {
		if p.ProjectID == projectID {
			delete(r.oidcPolicies, id)
			n++
		}
	}
	return n, nil
}
func (r *memOrgRepo) DeleteOIDCPoliciesByOrg(_ context.Context, orgID bson.ObjectID) (int64, error) {
	var n int64
	for id, p := range r.oidcPolicies {
		if p.OrganizationID == orgID {
			delete(r.oidcPolicies, id)
			n++
		}
	}
	return n, nil
}
func (r *memOrgRepo) LogAudit(_ context.Context, e *domain.AuditEvent) {
	r.audits = append(r.audits, *e)
}
func (r *memOrgRepo) ListAuditFiltered(_ context.Context, orgID bson.ObjectID, f store.AuditFilter) ([]domain.AuditEvent, int64, error) {
	var filtered []domain.AuditEvent
	for _, ev := range r.audits {
		if ev.OrganizationID == nil || *ev.OrganizationID != orgID {
			continue
		}
		if f.Action != "" && ev.Action != f.Action {
			continue
		}
		if f.ResourceType != "" && ev.ResourceType != f.ResourceType {
			continue
		}
		filtered = append(filtered, ev)
	}
	total := int64(len(filtered))
	start := f.Offset
	if start > len(filtered) {
		return []domain.AuditEvent{}, total, nil
	}
	end := len(filtered)
	if f.Limit > 0 && start+f.Limit < end {
		end = start + f.Limit
	}
	return filtered[start:end], total, nil
}

func TestKVv2RollbackDiffDestroyAndPrefixAndDeleteOrg(t *testing.T) {
	repo := newMemOrgRepo()
	_, owner := repo.seedUser("owner@example.com", "Owner")
	_, dev := repo.seedUser("dev@example.com", "Dev")

	ring, err := seal.NewRing(map[int][]byte{
		1: []byte("kek-v1-secret-material-32-bytes!!"),
		2: []byte("kek-v2-secret-material-32-bytes!!"),
	}, 1)
	if err != nil {
		t.Fatal(err)
	}
	svc := NewService(repo, ring)
	ctx := context.Background()

	orgSum, err := svc.CreateOrg(ctx, owner.ID, CreateOrgInput{Name: "Acme"})
	if err != nil {
		t.Fatal(err)
	}
	proj, err := svc.CreateProject(ctx, owner.ID, orgSum.Organization.Slug, CreateProjectInput{Name: "API"})
	if err != nil {
		t.Fatal(err)
	}

	// Create two paths to test segment-boundary ListSecrets.
	s1, err := svc.CreateSecret(ctx, owner.ID, orgSum.Organization.Slug, proj.Slug, SecretInput{
		Path: "prod/db",
		Data: map[string]any{"HOST": "db1", "PASS": "v1pass"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateSecret(ctx, owner.ID, orgSum.Organization.Slug, proj.Slug, SecretInput{
		Path: "production/db",
		Data: map[string]any{"HOST": "db2"},
	}); err != nil {
		t.Fatal(err)
	}
	listed, err := svc.ListSecrets(ctx, owner.ID, orgSum.Organization.Slug, proj.Slug, "prod")
	if err != nil || len(listed) != 1 || listed[0].Path != "prod/db" {
		t.Fatalf("expected only prod/db, got %#v err=%v", listed, err)
	}

	// Update to v2, diff v1 vs v2, rollback to v1 (creating v3), destroy v2.
	if _, err := svc.UpdateSecret(ctx, owner.ID, orgSum.Organization.Slug, proj.Slug, s1.ID, SecretInput{
		Path: "prod/db",
		Data: map[string]any{"HOST": "db1", "PASS": "v2pass", "NEW_KEY": "added"},
	}); err != nil {
		t.Fatal(err)
	}
	diff, err := svc.DiffSecretVersions(ctx, owner.ID, orgSum.Organization.Slug, proj.Slug, s1.ID, 1, 2)
	if err != nil || len(diff.Added) != 1 || len(diff.Changed) != 1 {
		t.Fatalf("unexpected diff: %#v err=%v", diff, err)
	}
	rolled, err := svc.RollbackSecret(ctx, owner.ID, orgSum.Organization.Slug, proj.Slug, s1.ID, 1)
	if err != nil || rolled.Version != 3 || rolled.Data["PASS"] != "v1pass" {
		t.Fatalf("RollbackSecret failed: %#v err=%v", rolled, err)
	}
	if err := svc.DestroySecretVersion(ctx, owner.ID, orgSum.Organization.Slug, proj.Slug, s1.ID, 3); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected destroying current version to fail, got %v", err)
	}
	if err := svc.DestroySecretVersion(ctx, owner.ID, orgSum.Organization.Slug, proj.Slug, s1.ID, 2); err != nil {
		t.Fatalf("DestroySecretVersion(2): %v", err)
	}

	// Invites & ownership transfer.
	inv, err := svc.CreateInvite(ctx, owner.ID, orgSum.Organization.Slug, CreateInviteInput{Email: "dev@example.com", Role: domain.OrgRoleDeveloper})
	if err != nil {
		t.Fatal(err)
	}
	pending, err := svc.ListPendingInvites(ctx, "dev@example.com")
	if err != nil || len(pending) != 1 {
		t.Fatalf("ListPendingInvites: %#v err=%v", pending, err)
	}
	if _, err := svc.AcceptInvite(ctx, dev.ID, "dev@example.com", inv.Token); err != nil {
		t.Fatalf("AcceptInvite: %v", err)
	}
	if err := svc.TransferOwnership(ctx, owner.ID, orgSum.Organization.Slug, dev.ID.Hex()); err != nil {
		t.Fatalf("TransferOwnership: %v", err)
	}

	// Audit page resolves actor names.
	page, err := svc.ListAuditPage(ctx, dev.ID, orgSum.Organization.Slug, store.AuditFilter{Limit: 10})
	if err != nil || page.Total == 0 || page.Events[0].ActorName == "" {
		t.Fatalf("ListAuditPage: %#v err=%v", page, err)
	}

	// DeleteOrg cleans up service tokens too.
	if _, err := svc.CreateServiceToken(ctx, dev.ID, orgSum.Organization.Slug, proj.Slug, CreateServiceTokenInput{Name: "ci"}); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteOrg(ctx, dev.ID, orgSum.Organization.Slug); err != nil {
		t.Fatalf("DeleteOrg: %v", err)
	}
	if len(repo.serviceTokens) != 0 {
		t.Fatalf("expected service tokens to be cleaned up on DeleteOrg, got %d", len(repo.serviceTokens))
	}
}

func TestCIKeyInjectionGuardAndOIDCExchange(t *testing.T) {
	// Reject dangerous key names in FormatShellSafe / FormatGitHubEnvSafe.
	if _, err := FormatShellSafe([]CIExportEntry{{Key: "BAD;rm -rf /", Value: "1"}}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected injection key to be rejected, got %v", err)
	}
	if _, err := FormatGitHubEnvSafe([]CIExportEntry{{Key: "BAD\nPATH=/evil", Value: "1"}}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected newline key to be rejected, got %v", err)
	}

	// OIDC JWKS exchange test.
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	jwksSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"keys": []map[string]any{{
				"kid": "k1",
				"kty": "RSA",
				"alg": "RS256",
				"use": "sig",
				"n":   base64.RawURLEncoding.EncodeToString(priv.N.Bytes()),
				"e":   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(priv.E)).Bytes()),
			}},
		})
	}))
	defer jwksSrv.Close()

	repo := newMemOrgRepo()
	_, owner := repo.seedUser("ci@example.com", "CI Owner")
	sealer, _ := seal.New([]byte("kek-v1-secret-material-32-bytes!!"))
	svc := NewService(repo, sealer).WithOIDC([]byte("jwt-secret-32-bytes-minimum!!!!!"), jwksSrv.URL)
	ctx := context.Background()

	orgSum, _ := svc.CreateOrg(ctx, owner.ID, CreateOrgInput{Name: "Acme"})
	proj, _ := svc.CreateProject(ctx, owner.ID, orgSum.Organization.Slug, CreateProjectInput{Name: "Web"})
	_, _ = svc.CreateSecret(ctx, owner.ID, orgSum.Organization.Slug, proj.Slug, SecretInput{
		Path: "prod",
		Data: map[string]any{"API_KEY": "secret-val"},
	})
	_, err = svc.CreateOIDCPolicy(ctx, owner.ID, orgSum.Organization.Slug, proj.Slug, CreateOIDCPolicyInput{
		Name:       "main-deploy",
		Repository: "acme/web",
		RefPattern: "refs/heads/main",
		Audience:   "lockkeep",
		Scope:      domain.TokenScopeRead,
	})
	if err != nil {
		t.Fatal(err)
	}

	now := time.Now()
	oidcTok := jwt.NewWithClaims(jwt.SigningMethodRS256, githubOIDCClaims{
		Repository: "acme/web",
		Ref:        "refs/heads/main",
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    defaultGitHubIssuer,
			Audience:  jwt.ClaimStrings{"lockkeep"},
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(5 * time.Minute)),
		},
	})
	oidcTok.Header["kid"] = "k1"
	signedOIDC, err := oidcTok.SignedString(priv)
	if err != nil {
		t.Fatal(err)
	}

	exchanged, err := svc.ExchangeOIDC(ctx, OIDCExchangeInput{Org: orgSum.Organization.Slug, Project: proj.Slug, Token: signedOIDC})
	if err != nil || !strings.HasPrefix(exchanged.Token, oidcTokenPrefix) {
		t.Fatalf("ExchangeOIDC failed: %#v err=%v", exchanged, err)
	}

	exported, err := svc.CIExportSecrets(ctx, exchanged.Token, "")
	if err != nil || exported.Values["API_KEY"] != "secret-val" {
		t.Fatalf("CIExportSecrets with OIDC token failed: %#v err=%v", exported, err)
	}
}
