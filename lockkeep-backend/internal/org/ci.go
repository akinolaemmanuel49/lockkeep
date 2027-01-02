package org

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/cisync"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"go.mongodb.org/mongo-driver/v2/bson"
)

const serviceTokenPrefix = "lk_svc_"

var ciKeyPattern = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

// ValidCIKeyName reports whether a secret/env key is safe for shell, dotenv, and $GITHUB_ENV export.
func ValidCIKeyName(k string) bool {
	return ciKeyPattern.MatchString(k)
}

// ─── Service tokens ───────────────────────────────────────────────────────

type CreateServiceTokenInput struct {
	Name          string            `json:"name"`
	Scope         domain.TokenScope `json:"scope"`
	PathPrefixes  []string          `json:"pathPrefixes"`
	ExpiresInDays int               `json:"expiresInDays"`
}

type CreatedServiceToken struct {
	Token     *domain.ServiceToken `json:"token"`
	Plaintext string               `json:"plaintext"`
}

func (s *Service) ListServiceTokens(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug string) ([]domain.ServiceToken, error) {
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
	tokens, err := s.store.ListServiceTokensByProject(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	if tokens == nil {
		tokens = []domain.ServiceToken{}
	}
	return tokens, nil
}

func (s *Service) CreateServiceToken(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug string, in CreateServiceTokenInput) (*CreatedServiceToken, error) {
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

	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return nil, ErrInvalidInput
	}
	scope := in.Scope
	if scope == "" {
		scope = domain.TokenScopeRead
	}
	if !scope.Valid() {
		return nil, ErrInvalidInput
	}

	prefixes := normalizePathPrefixes(in.PathPrefixes)
	plaintext, prefix, tokenHash, err := generateServiceToken()
	if err != nil {
		return nil, err
	}

	now := time.Now()
	var expiresAt *time.Time
	if in.ExpiresInDays > 0 {
		exp := now.Add(time.Duration(in.ExpiresInDays) * 24 * time.Hour)
		expiresAt = &exp
	}

	doc := &domain.ServiceToken{
		ID:             bson.NewObjectID(),
		OrganizationID: org.ID,
		ProjectID:      p.ID,
		Name:           in.Name,
		Prefix:         prefix,
		TokenHash:      tokenHash,
		Scope:          scope,
		PathPrefixes:   prefixes,
		ExpiresAt:      expiresAt,
		CreatedBy:      profileID,
		CreatedAt:      now,
	}
	if err := s.store.CreateServiceToken(ctx, doc); err != nil {
		return nil, err
	}
	s.audit(ctx, &org.ID, &profileID, "ci_token.create", "service_token", doc.ID.Hex(), bson.M{
		"project": p.Slug,
		"name":    doc.Name,
		"scope":   doc.Scope,
	})
	return &CreatedServiceToken{Token: doc, Plaintext: plaintext}, nil
}

func (s *Service) RevokeServiceToken(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug, tokenID string) error {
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
	id, ok := objectID(tokenID)
	if !ok {
		return ErrInvalidInput
	}
	tok, err := s.store.FindServiceTokenByID(ctx, id, p.ID)
	if err != nil {
		return err
	}
	if tok == nil {
		return ErrTokenNotFound
	}
	if tok.RevokedAt == nil {
		now := time.Now()
		if err := s.store.RevokeServiceToken(ctx, tok.ID, now); err != nil {
			return err
		}
	}
	s.audit(ctx, &org.ID, &profileID, "ci_token.revoke", "service_token", tok.ID.Hex(), bson.M{
		"project": p.Slug,
		"name":    tok.Name,
	})
	return nil
}

// ─── Sync targets ─────────────────────────────────────────────────────────

type CreateSyncTargetInput struct {
	Name         string `json:"name"`
	Provider     string `json:"provider"`
	PathPrefix   string `json:"pathPrefix"`
	Repo         string `json:"repo"`
	Environment  string `json:"environment"`
	Token        string `json:"token"`
	AutoSync     bool   `json:"autoSync"`
	PruneRemoved bool   `json:"pruneRemoved"`
}

type UpdateSyncTargetInput struct {
	Name         *string `json:"name"`
	PathPrefix   *string `json:"pathPrefix"`
	Repo         *string `json:"repo"`
	Environment  *string `json:"environment"`
	Token        *string `json:"token"`
	AutoSync     *bool   `json:"autoSync"`
	PruneRemoved *bool   `json:"pruneRemoved"`
}

func (s *Service) ListSyncTargets(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug string) ([]domain.SyncTarget, error) {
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
	targets, err := s.store.ListSyncTargetsByProject(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	if targets == nil {
		targets = []domain.SyncTarget{}
	}
	return targets, nil
}

func (s *Service) CreateSyncTarget(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug string, in CreateSyncTargetInput) (*domain.SyncTarget, error) {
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

	provider := strings.ToLower(strings.TrimSpace(in.Provider))
	if provider == "" {
		provider = "github"
	}
	if _, ok := s.syncProviders[provider]; !ok {
		return nil, ErrInvalidInput
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Repo = strings.TrimSpace(in.Repo)
	in.Token = strings.TrimSpace(in.Token)
	if in.Name == "" || !validOwnerRepo(in.Repo) || in.Token == "" {
		return nil, ErrInvalidInput
	}

	now := time.Now()
	target := &domain.SyncTarget{
		ID:             bson.NewObjectID(),
		OrganizationID: org.ID,
		ProjectID:      p.ID,
		Name:           in.Name,
		Provider:       provider,
		PathPrefix:     strings.Trim(strings.TrimSpace(in.PathPrefix), "/"),
		Repo:           in.Repo,
		Environment:    strings.TrimSpace(in.Environment),
		AutoSync:       in.AutoSync,
		PruneRemoved:   in.PruneRemoved,
		CreatedBy:      profileID,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	ct, nonce, kv, err := s.sealer.SealJSONVersioned(org.ID, target.ID, 1, map[string]string{"token": in.Token})
	if err != nil {
		return nil, err
	}
	target.CredentialCiphertext = ct
	target.CredentialNonce = nonce
	target.KeyVersion = kv

	if err := s.store.CreateSyncTarget(ctx, target); err != nil {
		return nil, err
	}
	s.audit(ctx, &org.ID, &profileID, "ci_sync.create", "sync_target", target.ID.Hex(), bson.M{
		"project":  p.Slug,
		"provider": target.Provider,
		"repo":     target.Repo,
	})
	return target, nil
}

func (s *Service) UpdateSyncTarget(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug, targetID string, in UpdateSyncTargetInput) (*domain.SyncTarget, error) {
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
	id, ok := objectID(targetID)
	if !ok {
		return nil, ErrInvalidInput
	}
	target, err := s.store.FindSyncTargetByID(ctx, id, p.ID)
	if err != nil {
		return nil, err
	}
	if target == nil {
		return nil, ErrSyncTargetNotFound
	}

	set := bson.M{}
	if in.Name != nil {
		name := strings.TrimSpace(*in.Name)
		if name == "" {
			return nil, ErrInvalidInput
		}
		set["name"] = name
	}
	if in.PathPrefix != nil {
		set["path_prefix"] = strings.Trim(strings.TrimSpace(*in.PathPrefix), "/")
	}
	if in.Repo != nil {
		repo := strings.TrimSpace(*in.Repo)
		if !validOwnerRepo(repo) {
			return nil, ErrInvalidInput
		}
		set["repo"] = repo
	}
	if in.Environment != nil {
		set["environment"] = strings.TrimSpace(*in.Environment)
	}
	if in.AutoSync != nil {
		set["auto_sync"] = *in.AutoSync
	}
	if in.PruneRemoved != nil {
		set["prune_removed"] = *in.PruneRemoved
	}
	if in.Token != nil && strings.TrimSpace(*in.Token) != "" {
		ct, nonce, kv, err := s.sealer.SealJSONVersioned(org.ID, target.ID, 1, map[string]string{"token": strings.TrimSpace(*in.Token)})
		if err != nil {
			return nil, err
		}
		set["credential_ciphertext"] = ct
		set["credential_nonce"] = nonce
		set["key_version"] = kv
	}
	if len(set) > 0 {
		set["updated_at"] = time.Now()
		if err := s.store.UpdateSyncTarget(ctx, target.ID, set); err != nil {
			return nil, err
		}
		s.audit(ctx, &org.ID, &profileID, "sync_target.update", "sync_target", target.ID.Hex(), bson.M{
			"project": p.Slug,
			"repo":    target.Repo,
		})
	}
	return s.store.FindSyncTargetByID(ctx, target.ID, p.ID)
}

func (s *Service) DeleteSyncTarget(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug, targetID string) error {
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
	id, ok := objectID(targetID)
	if !ok {
		return ErrInvalidInput
	}
	target, err := s.store.FindSyncTargetByID(ctx, id, p.ID)
	if err != nil {
		return err
	}
	if target == nil {
		return ErrSyncTargetNotFound
	}
	if err := s.store.DeleteSyncTarget(ctx, target.ID); err != nil {
		return err
	}
	s.syncLocksMu.Lock()
	delete(s.syncLocks, target.ID)
	s.syncLocksMu.Unlock()
	s.audit(ctx, &org.ID, &profileID, "ci_sync.delete", "sync_target", target.ID.Hex(), bson.M{
		"project": p.Slug,
		"repo":    target.Repo,
	})
	return nil
}

func (s *Service) RunSyncTarget(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug, targetID string) (*cisync.SyncResult, error) {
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
	id, ok := objectID(targetID)
	if !ok {
		return nil, ErrInvalidInput
	}
	target, err := s.store.FindSyncTargetByID(ctx, id, p.ID)
	if err != nil {
		return nil, err
	}
	if target == nil {
		return nil, ErrSyncTargetNotFound
	}
	return s.executeSyncTarget(ctx, org, p, target, &profileID)
}

func (s *Service) lockForTarget(targetID bson.ObjectID) *sync.Mutex {
	s.syncLocksMu.Lock()
	defer s.syncLocksMu.Unlock()
	mu, ok := s.syncLocks[targetID]
	if !ok {
		mu = &sync.Mutex{}
		s.syncLocks[targetID] = mu
	}
	return mu
}

func (s *Service) executeSyncTarget(ctx context.Context, org *domain.Organization, p *domain.Project, target *domain.SyncTarget, actorID *bson.ObjectID) (*cisync.SyncResult, error) {
	mu := s.lockForTarget(target.ID)
	mu.Lock()
	defer mu.Unlock()

	if fresh, err := s.store.FindSyncTargetByID(ctx, target.ID, p.ID); err == nil && fresh != nil {
		target = fresh
	}

	provider, ok := s.syncProviders[target.Provider]
	if !ok {
		return nil, ErrInvalidInput
	}

	var cred struct {
		Token string `json:"token"`
	}
	if err := s.sealer.OpenJSONVersioned(org.ID, target.ID, 1, target.KeyVersion, target.CredentialCiphertext, target.CredentialNonce, &cred); err != nil {
		return nil, err
	}

	paths, err := s.store.ListSecretPaths(ctx, p.ID, "")
	if err != nil {
		return nil, err
	}
	sort.Slice(paths, func(i, j int) bool { return paths[i].Path < paths[j].Path })

	var entries []cisync.Entry
	for _, pathDoc := range paths {
		if !matchPathPrefix(pathDoc.Path, target.PathPrefix) {
			continue
		}
		v, err := s.store.FindSecretVersion(ctx, pathDoc.ID, pathDoc.CurrentVersion)
		if err != nil {
			return nil, err
		}
		if v == nil || v.Destroyed {
			continue
		}
		data := map[string]any{}
		if err := s.sealer.OpenJSONVersioned(org.ID, pathDoc.ID, v.Version, v.KeyVersion, v.Ciphertext, v.Nonce, &data); err != nil {
			return nil, err
		}
		keys := make([]string, 0, len(data))
		for k := range data {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			entries = append(entries, cisync.Entry{
				Path:  pathDoc.Path,
				Key:   k,
				Value: stringifyValue(data[k]),
				Kind:  domain.NormalizeKeyKind(pathDoc.KeyTypes[k]),
			})
		}
	}

	now := time.Now()
	res, syncErr := provider.Sync(ctx, cisync.SyncPlan{
		Repo:           target.Repo,
		Environment:    target.Environment,
		Token:          cred.Token,
		Entries:        entries,
		PruneRemoved:   target.PruneRemoved,
		PrevSecretKeys: target.SyncedSecretKeys,
		PrevVarKeys:    target.SyncedVarKeys,
	})
	if syncErr != nil {
		_ = s.store.UpdateSyncTarget(ctx, target.ID, bson.M{
			"last_synced_at": now,
			"last_status":    "error",
			"last_error":     syncErr.Error(),
			"updated_at":     now,
		})
		s.audit(ctx, &org.ID, actorID, "ci_sync.run", "sync_target", target.ID.Hex(), bson.M{
			"project": p.Slug,
			"repo":    target.Repo,
			"status":  "error",
			"error":   syncErr.Error(),
		})
		return nil, syncErr
	}

	_ = s.store.UpdateSyncTarget(ctx, target.ID, bson.M{
		"last_synced_at":     now,
		"last_status":        "ok",
		"last_error":         "",
		"synced_secret_keys": res.SyncedSecretKeys,
		"synced_var_keys":    res.SyncedVarKeys,
		"updated_at":         now,
	})
	s.audit(ctx, &org.ID, actorID, "ci_sync.run", "sync_target", target.ID.Hex(), bson.M{
		"project":         p.Slug,
		"repo":            target.Repo,
		"status":          "ok",
		"secretsUpserted": res.SecretsUpserted,
		"varsUpserted":    res.VarsUpserted,
		"secretsDeleted":  res.SecretsDeleted,
		"varsDeleted":     res.VarsDeleted,
	})
	return res, nil
}

func (s *Service) triggerAutoSync(org *domain.Organization, p *domain.Project, changedPath string) {
	s.syncWG.Add(1)
	go func() {
		defer s.syncWG.Done()
		ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
		defer cancel()
		targets, err := s.store.ListSyncTargetsByProject(ctx, p.ID)
		if err != nil {
			return
		}
		for i := range targets {
			if !targets[i].AutoSync || !matchPathPrefix(changedPath, targets[i].PathPrefix) {
				continue
			}
			for attempt := 0; attempt < 3; attempt++ {
				if _, err := s.executeSyncTarget(ctx, org, p, &targets[i], nil); err == nil {
					break
				}
				select {
				case <-ctx.Done():
					return
				case <-time.After(time.Duration(250*(1<<attempt)) * time.Millisecond):
				}
			}
		}
	}()
}

// ─── CI runtime pull & write ──────────────────────────────────────────────

type CIExportEntry struct {
	Path  string         `json:"path"`
	Key   string         `json:"key"`
	Value string         `json:"value"`
	Kind  domain.KeyKind `json:"kind"`
}

type CIExportResult struct {
	OrgSlug     string                    `json:"orgSlug"`
	ProjectSlug string                    `json:"projectSlug"`
	Entries     []CIExportEntry           `json:"entries"`
	Values      map[string]string         `json:"values"`
	KeyTypes    map[string]domain.KeyKind `json:"keyTypes"`
}

type CISetSecretInput struct {
	Path     string                    `json:"path"`
	Data     map[string]any            `json:"data"`
	KeyTypes map[string]domain.KeyKind `json:"keyTypes"`
	Merge    bool                      `json:"merge"`
}

func (s *Service) AuthenticateServiceToken(ctx context.Context, rawToken string) (*domain.ServiceToken, *domain.Organization, *domain.Project, error) {
	rawToken = strings.TrimSpace(rawToken)
	if strings.HasPrefix(rawToken, oidcTokenPrefix) {
		return s.validateEphemeralOIDCToken(ctx, rawToken)
	}
	if !strings.HasPrefix(rawToken, serviceTokenPrefix) {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	tok, err := s.store.FindServiceTokenByHash(ctx, hashServiceToken(rawToken))
	if err != nil {
		return nil, nil, nil, err
	}
	if tok == nil || tok.RevokedAt != nil {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	if tok.ExpiresAt != nil && !tok.ExpiresAt.After(time.Now()) {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	org, err := s.store.FindOrganizationByID(ctx, tok.OrganizationID)
	if err != nil {
		return nil, nil, nil, err
	}
	if org == nil {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	p, err := s.store.FindProjectByID(ctx, tok.ProjectID, org.ID)
	if err != nil {
		return nil, nil, nil, err
	}
	if p == nil {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	return tok, org, p, nil
}

func (s *Service) CIExportSecrets(ctx context.Context, rawToken, prefix string) (*CIExportResult, error) {
	tok, org, p, err := s.AuthenticateServiceToken(ctx, rawToken)
	if err != nil {
		return nil, err
	}
	prefix = strings.Trim(strings.TrimSpace(prefix), "/")
	if prefix != "" && !pathAllowed(prefix, tok.PathPrefixes) {
		return nil, ErrForbidden
	}

	paths, err := s.store.ListSecretPaths(ctx, p.ID, "")
	if err != nil {
		return nil, err
	}
	sort.Slice(paths, func(i, j int) bool { return paths[i].Path < paths[j].Path })

	byKey := make(map[string]CIExportEntry)
	for _, pathDoc := range paths {
		if !matchPathPrefix(pathDoc.Path, prefix) || !pathAllowed(pathDoc.Path, tok.PathPrefixes) {
			continue
		}
		v, err := s.store.FindSecretVersion(ctx, pathDoc.ID, pathDoc.CurrentVersion)
		if err != nil {
			return nil, err
		}
		if v == nil || v.Destroyed {
			continue
		}
		data := map[string]any{}
		if err := s.sealer.OpenJSONVersioned(org.ID, pathDoc.ID, v.Version, v.KeyVersion, v.Ciphertext, v.Nonce, &data); err != nil {
			return nil, err
		}
		keys := make([]string, 0, len(data))
		for k := range data {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			trimmedKey := strings.TrimSpace(k)
			if trimmedKey == "" {
				continue
			}
			byKey[trimmedKey] = CIExportEntry{
				Path:  pathDoc.Path,
				Key:   trimmedKey,
				Value: stringifyValue(data[k]),
				Kind:  domain.NormalizeKeyKind(pathDoc.KeyTypes[k]),
			}
		}
	}

	keys := make([]string, 0, len(byKey))
	for k := range byKey {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	entries := make([]CIExportEntry, 0, len(keys))
	values := make(map[string]string, len(keys))
	keyTypes := make(map[string]domain.KeyKind, len(keys))
	for _, k := range keys {
		entry := byKey[k]
		entries = append(entries, entry)
		values[k] = entry.Value
		keyTypes[k] = entry.Kind
	}

	_ = s.store.TouchServiceToken(ctx, tok.ID, time.Now())
	s.audit(ctx, &org.ID, nil, "ci.export", "service_token", tok.ID.Hex(), bson.M{
		"project": p.Slug,
		"prefix":  prefix,
		"keys":    len(entries),
	})
	return &CIExportResult{
		OrgSlug:     org.Slug,
		ProjectSlug: p.Slug,
		Entries:     entries,
		Values:      values,
		KeyTypes:    keyTypes,
	}, nil
}

func (s *Service) CISetSecret(ctx context.Context, rawToken string, in CISetSecretInput) (*SecretView, error) {
	tok, org, p, err := s.AuthenticateServiceToken(ctx, rawToken)
	if err != nil {
		return nil, err
	}
	if tok.Scope != domain.TokenScopeWrite {
		return nil, ErrForbidden
	}
	in.Path = strings.Trim(strings.TrimSpace(in.Path), "/")
	if !pathPattern.MatchString(in.Path) || len(in.Data) == 0 {
		return nil, ErrInvalidInput
	}
	for k := range in.Data {
		if !ValidCIKeyName(k) {
			return nil, ErrInvalidInput
		}
	}
	if !pathAllowed(in.Path, tok.PathPrefixes) {
		return nil, ErrForbidden
	}

	existing, err := s.store.FindSecretPathByPath(ctx, p.ID, in.Path)
	if err != nil {
		return nil, err
	}

	now := time.Now()
	if existing == nil {
		pathDoc := &domain.SecretPath{
			ID:             bson.NewObjectID(),
			OrganizationID: org.ID,
			ProjectID:      p.ID,
			Path:           in.Path,
			CurrentVersion: 1,
			LatestVersion:  1,
			KeyTypes:       normalizeKeyTypes(in.Data, in.KeyTypes),
			CreatedBy:      tok.CreatedBy,
			CreatedAt:      now,
			UpdatedAt:      now,
		}
		if err := s.store.CreateSecretPath(ctx, pathDoc); err != nil {
			return nil, err
		}
		if err := s.writeVersion(ctx, pathDoc, 1, in.Data, tok.CreatedBy); err != nil {
			_ = s.store.DeleteSecretPath(ctx, pathDoc.ID)
			return nil, err
		}
		_ = s.store.TouchServiceToken(ctx, tok.ID, now)
		s.audit(ctx, &org.ID, nil, "ci.write", "secret_path", pathDoc.ID.Hex(), bson.M{
			"project": p.Slug,
			"path":    in.Path,
			"version": 1,
			"tokenId": tok.ID.Hex(),
		})
		s.triggerAutoSync(org, p, pathDoc.Path)
		return s.view(ctx, pathDoc, 1, in.Data, pathDoc.Metadata)
	}

	var mergedData map[string]any
	var mergedTypes map[string]domain.KeyKind
	var next int
	for attempt := 0; attempt < 3; attempt++ {
		existing, err = s.store.FindSecretPathByPath(ctx, p.ID, in.Path)
		if err != nil || existing == nil {
			return nil, ErrSecretNotFound
		}
		mergedData = make(map[string]any, len(in.Data))
		mergedTypes = make(map[string]domain.KeyKind, len(in.KeyTypes))
		if in.Merge {
			curVer, err := s.store.FindSecretVersion(ctx, existing.ID, existing.CurrentVersion)
			if err != nil {
				return nil, err
			}
			if curVer != nil && !curVer.Destroyed {
				prevData := map[string]any{}
				if err := s.sealer.OpenJSONVersioned(org.ID, existing.ID, curVer.Version, curVer.KeyVersion, curVer.Ciphertext, curVer.Nonce, &prevData); err != nil {
					return nil, err
				}
				for k, v := range prevData {
					mergedData[k] = v
				}
			}
			for k, kt := range existing.KeyTypes {
				mergedTypes[k] = kt
			}
		}
		for k, v := range in.Data {
			mergedData[k] = v
		}
		for k, kt := range in.KeyTypes {
			mergedTypes[k] = kt
		}
		if !in.Merge && in.KeyTypes == nil {
			for k, kt := range existing.KeyTypes {
				mergedTypes[k] = kt
			}
		}

		next = existing.LatestVersion + 1
		err = s.writeVersion(ctx, existing, next, mergedData, tok.CreatedBy)
		if err == nil {
			break
		}
		if !isDuplicateKeyErr(err) {
			return nil, err
		}
	}
	if err != nil {
		return nil, err
	}
	normalizedKT := normalizeKeyTypes(mergedData, mergedTypes)
	if err := s.store.UpdateSecretPath(ctx, existing.ID, bson.M{
		"current_version": next,
		"latest_version":  next,
		"key_types":       normalizedKT,
		"updated_by":      tok.CreatedBy,
	}); err != nil {
		return nil, err
	}
	existing.CurrentVersion = next
	existing.LatestVersion = next
	existing.KeyTypes = normalizedKT
	existing.UpdatedAt = now

	_ = s.store.TouchServiceToken(ctx, tok.ID, now)
	s.audit(ctx, &org.ID, nil, "ci.write", "secret_path", existing.ID.Hex(), bson.M{
		"project": p.Slug,
		"path":    existing.Path,
		"version": next,
		"tokenId": tok.ID.Hex(),
	})
	s.triggerAutoSync(org, p, existing.Path)
	return s.view(ctx, existing, next, mergedData, existing.Metadata)
}

// ─── Formatting & helpers ─────────────────────────────────────────────────

func FormatDotenv(entries []CIExportEntry) string {
	out, _ := FormatDotenvSafe(entries)
	return out
}

func FormatDotenvSafe(entries []CIExportEntry) (string, error) {
	var b strings.Builder
	for _, e := range entries {
		if !ValidCIKeyName(e.Key) {
			return "", fmt.Errorf("%w: invalid key name %q", ErrInvalidInput, e.Key)
		}
		b.WriteString(e.Key)
		b.WriteByte('=')
		if needsDotenvQuote(e.Value) {
			b.WriteString(strconv.Quote(e.Value))
		} else {
			b.WriteString(e.Value)
		}
		b.WriteByte('\n')
	}
	return b.String(), nil
}

func FormatShell(entries []CIExportEntry) string {
	out, _ := FormatShellSafe(entries)
	return out
}

func FormatShellSafe(entries []CIExportEntry) (string, error) {
	var b strings.Builder
	for _, e := range entries {
		if !ValidCIKeyName(e.Key) {
			return "", fmt.Errorf("%w: invalid key name %q", ErrInvalidInput, e.Key)
		}
		b.WriteString("export ")
		b.WriteString(e.Key)
		b.WriteByte('=')
		b.WriteString(shellQuote(e.Value))
		b.WriteByte('\n')
	}
	return b.String(), nil
}

func FormatGitHubEnv(entries []CIExportEntry) string {
	out, _ := FormatGitHubEnvSafe(entries)
	return out
}

func FormatGitHubEnvSafe(entries []CIExportEntry) (string, error) {
	var b strings.Builder
	for _, e := range entries {
		if !ValidCIKeyName(e.Key) {
			return "", fmt.Errorf("%w: invalid key name %q", ErrInvalidInput, e.Key)
		}
		if strings.ContainsAny(e.Value, "\r\n") {
			delim := githubEnvDelimiter(e.Value)
			b.WriteString(e.Key)
			b.WriteString("<<")
			b.WriteString(delim)
			b.WriteByte('\n')
			b.WriteString(e.Value)
			if !strings.HasSuffix(e.Value, "\n") {
				b.WriteByte('\n')
			}
			b.WriteString(delim)
			b.WriteByte('\n')
		} else {
			b.WriteString(e.Key)
			b.WriteByte('=')
			b.WriteString(e.Value)
			b.WriteByte('\n')
		}
	}
	return b.String(), nil
}

func needsDotenvQuote(v string) bool {
	if v == "" {
		return true
	}
	return strings.ContainsAny(v, " \t\r\n#\"'\\$`")
}

func shellQuote(v string) string {
	return "'" + strings.ReplaceAll(v, "'", "'\\''") + "'"
}

func githubEnvDelimiter(v string) string {
	base := "__LOCKKEEP_EOF__"
	delim := base
	for i := 1; strings.Contains(v, delim); i++ {
		delim = fmt.Sprintf("__LOCKKEEP_EOF_%d__", i)
	}
	return delim
}

func normalizeKeyTypes(data map[string]any, raw map[string]domain.KeyKind) map[string]domain.KeyKind {
	if len(data) == 0 {
		return nil
	}
	out := make(map[string]domain.KeyKind, len(data))
	for k := range data {
		var kind domain.KeyKind
		if raw != nil {
			kind = raw[k]
		}
		out[k] = domain.NormalizeKeyKind(kind)
	}
	return out
}

func normalizePathPrefixes(prefixes []string) []string {
	seen := make(map[string]bool, len(prefixes))
	var out []string
	for _, p := range prefixes {
		clean := strings.Trim(strings.TrimSpace(p), "/")
		if clean == "" || seen[clean] {
			continue
		}
		seen[clean] = true
		out = append(out, clean)
	}
	return out
}

func matchPathPrefix(path, prefix string) bool {
	prefix = strings.Trim(strings.TrimSpace(prefix), "/")
	if prefix == "" {
		return true
	}
	return path == prefix || strings.HasPrefix(path, prefix+"/")
}

func pathAllowed(path string, prefixes []string) bool {
	if len(prefixes) == 0 {
		return true
	}
	for _, p := range prefixes {
		if matchPathPrefix(path, p) {
			return true
		}
	}
	return false
}

func validOwnerRepo(repo string) bool {
	parts := strings.Split(repo, "/")
	return len(parts) == 2 && parts[0] != "" && parts[1] != "" && !strings.ContainsAny(repo, " \t\r\n")
}

func generateServiceToken() (plaintext, prefix, tokenHash string, err error) {
	buf := make([]byte, 32)
	if _, err := io.ReadFull(rand.Reader, buf); err != nil {
		return "", "", "", err
	}
	plaintext = serviceTokenPrefix + hex.EncodeToString(buf)
	prefix = plaintext[:len(serviceTokenPrefix)+8]
	tokenHash = hashServiceToken(plaintext)
	return plaintext, prefix, tokenHash, nil
}

func hashServiceToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func stringifyValue(v any) string {
	switch val := v.(type) {
	case string:
		return val
	case nil:
		return ""
	default:
		b, err := json.Marshal(val)
		if err != nil {
			return fmt.Sprint(val)
		}
		return string(b)
	}
}
