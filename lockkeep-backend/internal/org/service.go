// Package org implements the shared-vault product: organizations, roles,
// projects, and HashiCorp-KV-style versioned secret paths.
package org

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/cisync"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/seal"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/store"
	"go.mongodb.org/mongo-driver/v2/bson"
)

var (
	ErrOrgNotFound        = errors.New("organization not found")
	ErrProjectNotFound    = errors.New("project not found")
	ErrSecretNotFound     = errors.New("secret not found")
	ErrProfileNotFound    = errors.New("no account found for that email")
	ErrTokenNotFound      = errors.New("service token not found")
	ErrSyncTargetNotFound = errors.New("sync target not found")
	ErrUnauthorizedToken  = errors.New("invalid or expired service token")
	ErrForbidden          = errors.New("insufficient role for this action")
	ErrConflict           = errors.New("already exists")
	ErrInvalidInput       = errors.New("invalid input")
	ErrOwnerImmutable     = errors.New("the organization owner cannot be changed here")
)

var (
	slugPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,62}$`)
	pathPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/-]*$`)
)

type Service struct {
	store         *store.Store
	sealer        *seal.Sealer
	syncProviders map[string]cisync.Provider
}

func NewService(s *store.Store, sealer *seal.Sealer) *Service {
	return &Service{
		store:  s,
		sealer: sealer,
		syncProviders: map[string]cisync.Provider{
			"github": cisync.NewGitHubProvider(),
		},
	}
}

// ─── DTOs ─────────────────────────────────────────────────────────────────

type OrgSummary struct {
	Organization *domain.Organization `json:"organization"`
	Role         domain.OrgRole       `json:"role"`
}

type MemberView struct {
	ProfileID   string         `json:"profileId"`
	DisplayName string         `json:"displayName"`
	AvatarURL   *string        `json:"avatarUrl,omitempty"`
	Email       string         `json:"email"`
	Role        domain.OrgRole `json:"role"`
	JoinedAt    time.Time      `json:"joinedAt"`
}

type SecretView struct {
	ID             string                    `json:"id"`
	Path           string                    `json:"path"`
	Version        int                       `json:"version"`
	CurrentVersion int                       `json:"currentVersion"`
	LatestVersion  int                       `json:"latestVersion"`
	Data           map[string]any            `json:"data"`
	KeyTypes       map[string]domain.KeyKind `json:"keyTypes,omitempty"`
	Metadata       bson.M                    `json:"metadata,omitempty"`
	CreatedAt      time.Time                 `json:"createdAt"`
	UpdatedAt      time.Time                 `json:"updatedAt"`
}

type VersionView struct {
	Version   int       `json:"version"`
	CreatedAt time.Time `json:"createdAt"`
	Destroyed bool      `json:"destroyed"`
}

// ─── Organizations ────────────────────────────────────────────────────────

func (s *Service) ListOrgs(ctx context.Context, profileID bson.ObjectID) ([]OrgSummary, error) {
	memberships, err := s.store.ListMembershipsByProfile(ctx, profileID)
	if err != nil {
		return nil, err
	}
	ids := make([]bson.ObjectID, 0, len(memberships))
	for _, m := range memberships {
		ids = append(ids, m.OrganizationID)
	}
	orgs, err := s.store.FindOrganizationsByIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	byID := make(map[bson.ObjectID]*domain.Organization, len(orgs))
	for i := range orgs {
		byID[orgs[i].ID] = &orgs[i]
	}
	out := make([]OrgSummary, 0, len(memberships))
	for _, m := range memberships {
		if o, ok := byID[m.OrganizationID]; ok {
			out = append(out, OrgSummary{Organization: o, Role: m.Role})
		}
	}
	return out, nil
}

type CreateOrgInput struct {
	Name string `json:"name"`
	Slug string `json:"slug"`
}

func (s *Service) CreateOrg(ctx context.Context, profileID bson.ObjectID, in CreateOrgInput) (*OrgSummary, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return nil, ErrInvalidInput
	}
	slug := strings.ToLower(strings.TrimSpace(in.Slug))
	if slug == "" {
		slug = slugify(in.Name)
	}
	if !slugPattern.MatchString(slug) {
		return nil, ErrInvalidInput
	}
	existing, err := s.store.FindOrganizationBySlug(ctx, slug)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, ErrConflict
	}

	now := time.Now()
	org := &domain.Organization{
		ID:                 bson.NewObjectID(),
		Name:               in.Name,
		Slug:               slug,
		CreatedByProfileID: profileID,
		Tier:               domain.TierFree,
		CreatedAt:          now,
		UpdatedAt:          now,
	}
	if err := s.store.CreateOrganization(ctx, org); err != nil {
		return nil, err
	}
	membership := &domain.Membership{
		ID:             bson.NewObjectID(),
		OrganizationID: org.ID,
		ProfileID:      profileID,
		Role:           domain.OrgRoleOwner,
	}
	if err := s.store.CreateMembership(ctx, membership); err != nil {
		_ = s.store.DeleteOrganization(ctx, org.ID)
		return nil, err
	}
	s.audit(ctx, &org.ID, &profileID, "org.create", "organization", org.ID.Hex(), nil)
	return &OrgSummary{Organization: org, Role: domain.OrgRoleOwner}, nil
}

func (s *Service) GetOrg(ctx context.Context, profileID bson.ObjectID, slug string) (*OrgSummary, error) {
	org, _, err := s.actor(ctx, profileID, slug, domain.PermOrgRead)
	if err != nil {
		return nil, err
	}
	m, err := s.store.FindMembership(ctx, org.ID, profileID)
	if err != nil {
		return nil, err
	}
	return &OrgSummary{Organization: org, Role: m.Role}, nil
}

type UpdateOrgInput struct {
	Name *string `json:"name"`
	Slug *string `json:"slug"`
}

func (s *Service) UpdateOrg(ctx context.Context, profileID bson.ObjectID, slug string, in UpdateOrgInput) (*domain.Organization, error) {
	org, _, err := s.actor(ctx, profileID, slug, domain.PermOrgManage)
	if err != nil {
		return nil, err
	}
	set := bson.M{}
	if in.Name != nil {
		name := strings.TrimSpace(*in.Name)
		if name == "" {
			return nil, ErrInvalidInput
		}
		set["name"] = name
	}
	if in.Slug != nil {
		newSlug := strings.ToLower(strings.TrimSpace(*in.Slug))
		if !slugPattern.MatchString(newSlug) {
			return nil, ErrInvalidInput
		}
		if newSlug != org.Slug {
			existing, err := s.store.FindOrganizationBySlug(ctx, newSlug)
			if err != nil {
				return nil, err
			}
			if existing != nil {
				return nil, ErrConflict
			}
			set["slug"] = newSlug
		}
	}
	if len(set) > 0 {
		if err := s.store.UpdateOrganization(ctx, org.ID, set); err != nil {
			return nil, err
		}
		s.audit(ctx, &org.ID, &profileID, "org.update", "organization", org.ID.Hex(), nil)
	}
	return s.store.FindOrganizationByID(ctx, org.ID)
}

func (s *Service) DeleteOrg(ctx context.Context, profileID bson.ObjectID, slug string) error {
	org, _, err := s.actor(ctx, profileID, slug, domain.PermOrgDelete)
	if err != nil {
		return err
	}
	projects, err := s.store.ListProjects(ctx, org.ID)
	if err != nil {
		return err
	}
	for _, p := range projects {
		_, _ = s.store.DeleteSecretVersionsByProject(ctx, p.ID)
		_, _ = s.store.DeleteSecretPathsByProject(ctx, p.ID)
		_ = s.store.DeleteProject(ctx, p.ID)
	}
	_, _ = s.store.DeleteMembershipsByOrg(ctx, org.ID)
	s.audit(ctx, &org.ID, &profileID, "org.delete", "organization", org.ID.Hex(), nil)
	return s.store.DeleteOrganization(ctx, org.ID)
}

// ─── Members ──────────────────────────────────────────────────────────────

func (s *Service) ListMembers(ctx context.Context, profileID bson.ObjectID, slug string) ([]MemberView, error) {
	org, _, err := s.actor(ctx, profileID, slug, domain.PermMemberRead)
	if err != nil {
		return nil, err
	}
	memberships, err := s.store.ListMembershipsByOrg(ctx, org.ID)
	if err != nil {
		return nil, err
	}
	profileIDs := make([]bson.ObjectID, 0, len(memberships))
	for _, m := range memberships {
		profileIDs = append(profileIDs, m.ProfileID)
	}
	profiles, err := s.store.FindProfilesByIDs(ctx, profileIDs)
	if err != nil {
		return nil, err
	}
	accountIDs := make([]bson.ObjectID, 0, len(profiles))
	profileByID := make(map[bson.ObjectID]*domain.Profile, len(profiles))
	for i := range profiles {
		profileByID[profiles[i].ID] = &profiles[i]
		accountIDs = append(accountIDs, profiles[i].AccountID)
	}
	accounts, err := s.store.FindAccountsByIDs(ctx, accountIDs)
	if err != nil {
		return nil, err
	}
	emailByAccount := make(map[bson.ObjectID]string, len(accounts))
	for _, a := range accounts {
		emailByAccount[a.ID] = a.Email
	}

	out := make([]MemberView, 0, len(memberships))
	for _, m := range memberships {
		p, ok := profileByID[m.ProfileID]
		if !ok {
			continue
		}
		out = append(out, MemberView{
			ProfileID:   p.ID.Hex(),
			DisplayName: p.DisplayName,
			AvatarURL:   p.AvatarURL,
			Email:       emailByAccount[p.AccountID],
			Role:        m.Role,
			JoinedAt:    m.JoinedAt,
		})
	}
	return out, nil
}

type AddMemberInput struct {
	Email string         `json:"email"`
	Role  domain.OrgRole `json:"role"`
}

func (s *Service) AddMember(ctx context.Context, actorID bson.ObjectID, slug string, in AddMemberInput) (*MemberView, error) {
	org, _, err := s.actor(ctx, actorID, slug, domain.PermMemberManage)
	if err != nil {
		return nil, err
	}
	if !in.Role.Valid() || in.Role == domain.OrgRoleOwner {
		return nil, ErrInvalidInput
	}
	account, err := s.store.FindAccountByEmail(ctx, strings.ToLower(strings.TrimSpace(in.Email)))
	if err != nil {
		return nil, err
	}
	if account == nil {
		return nil, ErrProfileNotFound
	}
	profile, err := s.store.FindProfileByAccount(ctx, account.ID)
	if err != nil {
		return nil, err
	}
	if profile == nil {
		return nil, ErrProfileNotFound
	}
	existing, err := s.store.FindMembership(ctx, org.ID, profile.ID)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, ErrConflict
	}
	m := &domain.Membership{
		ID:             bson.NewObjectID(),
		OrganizationID: org.ID,
		ProfileID:      profile.ID,
		Role:           in.Role,
	}
	if err := s.store.CreateMembership(ctx, m); err != nil {
		return nil, err
	}
	s.audit(ctx, &org.ID, &actorID, "member.add", "membership", profile.ID.Hex(), bson.M{"role": in.Role})
	return &MemberView{
		ProfileID: profile.ID.Hex(), DisplayName: profile.DisplayName,
		AvatarURL: profile.AvatarURL, Email: account.Email, Role: m.Role, JoinedAt: m.JoinedAt,
	}, nil
}

type UpdateMemberInput struct {
	Role domain.OrgRole `json:"role"`
}

func (s *Service) UpdateMemberRole(ctx context.Context, actorID bson.ObjectID, slug, targetProfileID string, in UpdateMemberInput) error {
	org, _, err := s.actor(ctx, actorID, slug, domain.PermMemberManage)
	if err != nil {
		return err
	}
	if !in.Role.Valid() || in.Role == domain.OrgRoleOwner {
		return ErrInvalidInput
	}
	targetID, ok := objectID(targetProfileID)
	if !ok {
		return ErrInvalidInput
	}
	m, err := s.store.FindMembership(ctx, org.ID, targetID)
	if err != nil {
		return err
	}
	if m == nil {
		return ErrProfileNotFound
	}
	if m.Role == domain.OrgRoleOwner {
		return ErrOwnerImmutable
	}
	if err := s.store.UpdateMembershipRole(ctx, m.ID, in.Role); err != nil {
		return err
	}
	s.audit(ctx, &org.ID, &actorID, "member.update", "membership", targetID.Hex(), bson.M{"role": in.Role})
	return nil
}

func (s *Service) RemoveMember(ctx context.Context, actorID bson.ObjectID, slug, targetProfileID string) error {
	org, _, err := s.actor(ctx, actorID, slug, domain.PermMemberManage)
	if err != nil {
		return err
	}
	targetID, ok := objectID(targetProfileID)
	if !ok {
		return ErrInvalidInput
	}
	m, err := s.store.FindMembership(ctx, org.ID, targetID)
	if err != nil {
		return err
	}
	if m == nil {
		return ErrProfileNotFound
	}
	if m.Role == domain.OrgRoleOwner {
		return ErrOwnerImmutable
	}
	if err := s.store.DeleteMembership(ctx, m.ID); err != nil {
		return err
	}
	s.audit(ctx, &org.ID, &actorID, "member.remove", "membership", targetID.Hex(), nil)
	return nil
}

// ─── Projects ─────────────────────────────────────────────────────────────

type CreateProjectInput struct {
	Name        string  `json:"name"`
	Slug        string  `json:"slug"`
	Description *string `json:"description"`
}

func (s *Service) ListProjects(ctx context.Context, profileID bson.ObjectID, slug string) ([]domain.Project, error) {
	org, _, err := s.actor(ctx, profileID, slug, domain.PermOrgRead)
	if err != nil {
		return nil, err
	}
	projects, err := s.store.ListProjects(ctx, org.ID)
	if err != nil {
		return nil, err
	}
	if projects == nil {
		projects = []domain.Project{}
	}
	return projects, nil
}

func (s *Service) CreateProject(ctx context.Context, profileID bson.ObjectID, orgSlug string, in CreateProjectInput) (*domain.Project, error) {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermProjectManage)
	if err != nil {
		return nil, err
	}
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return nil, ErrInvalidInput
	}
	slug := strings.ToLower(strings.TrimSpace(in.Slug))
	if slug == "" {
		slug = slugify(in.Name)
	}
	if !slugPattern.MatchString(slug) {
		return nil, ErrInvalidInput
	}
	existing, err := s.store.FindProjectBySlug(ctx, org.ID, slug)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, ErrConflict
	}
	now := time.Now()
	p := &domain.Project{
		ID:             bson.NewObjectID(),
		OrganizationID: org.ID,
		Name:           in.Name,
		Slug:           slug,
		Description:    in.Description,
		CreatedBy:      profileID,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	if err := s.store.CreateProject(ctx, p); err != nil {
		return nil, err
	}
	s.audit(ctx, &org.ID, &profileID, "project.create", "project", p.ID.Hex(), nil)
	return p, nil
}

func (s *Service) GetProject(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug string) (*domain.Project, error) {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermOrgRead)
	if err != nil {
		return nil, err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrProjectNotFound
	}
	return p, nil
}

type UpdateProjectInput struct {
	Name        *string `json:"name"`
	Description *string `json:"description"`
}

func (s *Service) UpdateProject(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug string, in UpdateProjectInput) (*domain.Project, error) {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermProjectManage)
	if err != nil {
		return nil, err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrProjectNotFound
	}
	set := bson.M{}
	if in.Name != nil {
		name := strings.TrimSpace(*in.Name)
		if name == "" {
			return nil, ErrInvalidInput
		}
		set["name"] = name
	}
	if in.Description != nil {
		set["description"] = *in.Description
	}
	if len(set) > 0 {
		if err := s.store.UpdateProject(ctx, p.ID, set); err != nil {
			return nil, err
		}
	}
	return s.store.FindProjectByID(ctx, p.ID, org.ID)
}

func (s *Service) DeleteProject(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug string) error {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermProjectManage)
	if err != nil {
		return err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return err
	}
	if p == nil {
		return ErrProjectNotFound
	}
	_, _ = s.store.DeleteSecretVersionsByProject(ctx, p.ID)
	_, _ = s.store.DeleteSecretPathsByProject(ctx, p.ID)
	_, _ = s.store.DeleteServiceTokensByProject(ctx, p.ID)
	_, _ = s.store.DeleteSyncTargetsByProject(ctx, p.ID)
	if err := s.store.DeleteProject(ctx, p.ID); err != nil {
		return err
	}
	s.audit(ctx, &org.ID, &profileID, "project.delete", "project", p.ID.Hex(), nil)
	return nil
}

// ─── Secrets (KV v2) ──────────────────────────────────────────────────────

func (s *Service) ListSecrets(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug, prefix string) ([]domain.SecretPath, error) {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermSecretRead)
	if err != nil {
		return nil, err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrProjectNotFound
	}
	paths, err := s.store.ListSecretPaths(ctx, p.ID, prefix)
	if err != nil {
		return nil, err
	}
	if paths == nil {
		paths = []domain.SecretPath{}
	}
	return paths, nil
}

type SecretInput struct {
	Path     string                    `json:"path"`
	Data     map[string]any            `json:"data"`
	KeyTypes map[string]domain.KeyKind `json:"keyTypes"`
	Metadata bson.M                    `json:"metadata"`
}

func (s *Service) CreateSecret(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug string, in SecretInput) (*SecretView, error) {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermSecretWrite)
	if err != nil {
		return nil, err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrProjectNotFound
	}
	in.Path = strings.Trim(strings.TrimSpace(in.Path), "/")
	if !pathPattern.MatchString(in.Path) || len(in.Data) == 0 {
		return nil, ErrInvalidInput
	}
	existing, err := s.store.FindSecretPathByPath(ctx, p.ID, in.Path)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, ErrConflict
	}
	now := time.Now()
	path := &domain.SecretPath{
		ID:             bson.NewObjectID(),
		OrganizationID: org.ID,
		ProjectID:      p.ID,
		Path:           in.Path,
		CurrentVersion: 1,
		LatestVersion:  1,
		KeyTypes:       normalizeKeyTypes(in.Data, in.KeyTypes),
		Metadata:       in.Metadata,
		CreatedBy:      profileID,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	if err := s.store.CreateSecretPath(ctx, path); err != nil {
		return nil, err
	}
	if err := s.writeVersion(ctx, path, 1, in.Data, profileID); err != nil {
		_ = s.store.DeleteSecretPath(ctx, path.ID)
		return nil, err
	}
	s.audit(ctx, &org.ID, &profileID, "secret.write", "secret_path", path.ID.Hex(), bson.M{"path": in.Path, "version": 1})
	s.triggerAutoSync(org, p, path.Path)
	return s.view(ctx, path, 1, in.Data, in.Metadata)
}

func (s *Service) GetSecret(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug, pathID string, version int) (*SecretView, error) {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermSecretRead)
	if err != nil {
		return nil, err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrProjectNotFound
	}
	id, ok := objectID(pathID)
	if !ok {
		return nil, ErrInvalidInput
	}
	pathDoc, err := s.store.FindSecretPathByID(ctx, id, p.ID)
	if err != nil {
		return nil, err
	}
	if pathDoc == nil {
		return nil, ErrSecretNotFound
	}
	if version == 0 {
		version = pathDoc.CurrentVersion
	}
	v, err := s.store.FindSecretVersion(ctx, pathDoc.ID, version)
	if err != nil {
		return nil, err
	}
	if v == nil || v.Destroyed {
		return nil, ErrSecretNotFound
	}
	data := map[string]any{}
	if err := s.sealer.OpenJSON(org.ID, pathDoc.ID, v.Version, v.Ciphertext, v.Nonce, &data); err != nil {
		return nil, err
	}
	s.audit(ctx, &org.ID, &profileID, "secret.read", "secret_path", pathDoc.ID.Hex(), bson.M{"path": pathDoc.Path, "version": v.Version})
	return s.view(ctx, pathDoc, v.Version, data, pathDoc.Metadata)
}

func (s *Service) UpdateSecret(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug, pathID string, in SecretInput) (*SecretView, error) {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermSecretWrite)
	if err != nil {
		return nil, err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrProjectNotFound
	}
	id, ok := objectID(pathID)
	if !ok {
		return nil, ErrInvalidInput
	}
	pathDoc, err := s.store.FindSecretPathByID(ctx, id, p.ID)
	if err != nil {
		return nil, err
	}
	if pathDoc == nil {
		return nil, ErrSecretNotFound
	}
	if len(in.Data) == 0 {
		return nil, ErrInvalidInput
	}
	next := pathDoc.LatestVersion + 1
	if err := s.writeVersion(ctx, pathDoc, next, in.Data, profileID); err != nil {
		return nil, err
	}
	ktSource := pathDoc.KeyTypes
	if in.KeyTypes != nil {
		ktSource = in.KeyTypes
	}
	normalizedKT := normalizeKeyTypes(in.Data, ktSource)
	set := bson.M{
		"current_version": next,
		"latest_version":  next,
		"key_types":       normalizedKT,
		"updated_by":      profileID,
	}
	pathDoc.KeyTypes = normalizedKT
	if in.Metadata != nil {
		set["metadata"] = in.Metadata
		pathDoc.Metadata = in.Metadata
	}
	if err := s.store.UpdateSecretPath(ctx, pathDoc.ID, set); err != nil {
		return nil, err
	}
	pathDoc.CurrentVersion = next
	pathDoc.LatestVersion = next
	pathDoc.UpdatedAt = time.Now()
	s.audit(ctx, &org.ID, &profileID, "secret.write", "secret_path", pathDoc.ID.Hex(), bson.M{"path": pathDoc.Path, "version": next})
	s.triggerAutoSync(org, p, pathDoc.Path)
	return s.view(ctx, pathDoc, next, in.Data, pathDoc.Metadata)
}

func (s *Service) DeleteSecret(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug, pathID string) error {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermSecretDelete)
	if err != nil {
		return err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return err
	}
	if p == nil {
		return ErrProjectNotFound
	}
	id, ok := objectID(pathID)
	if !ok {
		return ErrInvalidInput
	}
	pathDoc, err := s.store.FindSecretPathByID(ctx, id, p.ID)
	if err != nil {
		return err
	}
	if pathDoc == nil {
		return ErrSecretNotFound
	}
	_, _ = s.store.DeleteSecretVersionsByPath(ctx, pathDoc.ID)
	if err := s.store.DeleteSecretPath(ctx, pathDoc.ID); err != nil {
		return err
	}
	s.audit(ctx, &org.ID, &profileID, "secret.delete", "secret_path", pathDoc.ID.Hex(), bson.M{"path": pathDoc.Path})
	s.triggerAutoSync(org, p, pathDoc.Path)
	return nil
}

func (s *Service) ListVersions(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug, pathID string) ([]VersionView, error) {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermSecretRead)
	if err != nil {
		return nil, err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrProjectNotFound
	}
	id, ok := objectID(pathID)
	if !ok {
		return nil, ErrInvalidInput
	}
	pathDoc, err := s.store.FindSecretPathByID(ctx, id, p.ID)
	if err != nil {
		return nil, err
	}
	if pathDoc == nil {
		return nil, ErrSecretNotFound
	}
	versions, err := s.store.ListSecretVersions(ctx, pathDoc.ID)
	if err != nil {
		return nil, err
	}
	out := make([]VersionView, 0, len(versions))
	for _, v := range versions {
		out = append(out, VersionView{Version: v.Version, CreatedAt: v.CreatedAt, Destroyed: v.Destroyed})
	}
	return out, nil
}

func (s *Service) ListAudit(ctx context.Context, profileID bson.ObjectID, orgSlug string, limit int) ([]domain.AuditEvent, error) {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermOrgManage)
	if err != nil {
		return nil, err
	}
	events, err := s.store.ListAudit(ctx, org.ID, limit)
	if err != nil {
		return nil, err
	}
	if events == nil {
		events = []domain.AuditEvent{}
	}
	return events, nil
}

// ─── Internals ────────────────────────────────────────────────────────────

func (s *Service) actor(ctx context.Context, profileID bson.ObjectID, slug string, perm domain.Permission) (*domain.Organization, *domain.Membership, error) {
	org, err := s.store.FindOrganizationBySlug(ctx, strings.ToLower(slug))
	if err != nil {
		return nil, nil, err
	}
	if org == nil {
		return nil, nil, ErrOrgNotFound
	}
	m, err := s.store.FindMembership(ctx, org.ID, profileID)
	if err != nil {
		return nil, nil, err
	}
	if m == nil || !m.Role.Has(perm) {
		return nil, nil, ErrForbidden
	}
	return org, m, nil
}

func (s *Service) writeVersion(ctx context.Context, path *domain.SecretPath, version int, data map[string]any, profileID bson.ObjectID) error {
	ciphertext, nonce, err := s.sealer.SealJSON(path.OrganizationID, path.ID, version, data)
	if err != nil {
		return err
	}
	sum := sha256.Sum256(ciphertext)
	doc := &domain.SecretVersion{
		ID:             bson.NewObjectID(),
		OrganizationID: path.OrganizationID,
		ProjectID:      path.ProjectID,
		SecretPathID:   path.ID,
		Path:           path.Path,
		Version:        version,
		Ciphertext:     ciphertext,
		Nonce:          nonce,
		DataHash:       hex.EncodeToString(sum[:]),
		CreatedBy:      profileID,
		CreatedAt:      time.Now(),
	}
	return s.store.CreateSecretVersion(ctx, doc)
}

func (s *Service) view(_ context.Context, path *domain.SecretPath, version int, data map[string]any, metadata bson.M) (*SecretView, error) {
	return &SecretView{
		ID: path.ID.Hex(), Path: path.Path, Version: version,
		CurrentVersion: path.CurrentVersion, LatestVersion: path.LatestVersion,
		Data: data, KeyTypes: normalizeKeyTypes(data, path.KeyTypes), Metadata: metadata,
		CreatedAt: path.CreatedAt, UpdatedAt: path.UpdatedAt,
	}, nil
}

func (s *Service) audit(ctx context.Context, orgID, actorID *bson.ObjectID, action, resourceType, resourceID string, metadata bson.M) {
	e := &domain.AuditEvent{
		ID:             bson.NewObjectID(),
		OrganizationID: orgID,
		ActorProfileID: actorID,
		Action:         action,
		ResourceType:   resourceType,
		ResourceID:     resourceID,
		Metadata:       metadata,
		CreatedAt:      time.Now(),
	}
	s.store.LogAudit(ctx, e)
}

func objectID(hexStr string) (bson.ObjectID, bool) {
	id, err := bson.ObjectIDFromHex(hexStr)
	if err != nil {
		return bson.ObjectID{}, false
	}
	return id, true
}

func slugify(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	var b strings.Builder
	lastDash := false
	for _, r := range s {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
			lastDash = false
		case r == ' ' || r == '-' || r == '_':
			if !lastDash && b.Len() > 0 {
				b.WriteByte('-')
				lastDash = true
			}
		}
	}
	return strings.Trim(b.String(), "-")
}
