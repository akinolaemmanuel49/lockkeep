// Command migrate-v3 migrates the legacy LockKeep schema into the v3 product
// model:
//
//	legacy users/identities/vault  → accounts, profiles, personal_vaults,
//	                                 personal_vault_items
//	legacy workspaces/memberships  → organizations, org_memberships
//	legacy applications            → org_projects
//	legacy environments/env_secrets→ org_secret_paths/org_secret_versions
//	legacy audit_events            → org_audit_events
//
// Environment secrets are decrypted with the legacy per-environment DEK
// (unwrapped with LOCKKEEP_KEK) and re-encrypted with the v3 per-organization
// per-path sealing key. Personal vault items are opaque ciphertext and are
// copied verbatim.
//
// Usage:
//
//	go run ./cmd/migrate-v3             # migrate
//	go run ./cmd/migrate-v3 -dry-run    # report only, no writes
//	go run ./cmd/migrate-v3 -skip-secrets
package main

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/config"
	appcrypto "github.com/akinolaemmanuel49/lockkeep-backend/internal/crypto"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/v3/seal"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/v3/store"
	"github.com/joho/godotenv"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type migrator struct {
	ctx        context.Context
	db         *mongo.Database
	sealer     *seal.Sealer
	kek        []byte
	hasKEK     bool
	dry        bool
	skipSecret bool
	stats      map[string]int
	skipped    map[string]int
}

func main() {
	dry := flag.Bool("dry-run", false, "report what would change without writing")
	skipSecrets := flag.Bool("skip-secrets", false, "skip environment secret re-encryption")
	flag.Parse()

	if err := godotenv.Load(); err != nil {
		log.Println("No .env file found")
	}
	cfg := config.Load()
	ctx := context.Background()

	client, err := mongo.Connect(options.Client().ApplyURI(cfg.MongoURI))
	if err != nil {
		log.Fatalf("connect mongo: %v", err)
	}
	defer func() {
		if err := client.Disconnect(ctx); err != nil {
			log.Printf("disconnect: %v", err)
		}
	}()

	db := client.Database("lockkeep")
	sealer, err := seal.New([]byte(cfg.KeyWrappingKey))
	if err != nil {
		log.Fatalf("initialise sealer: %v", err)
	}

	m := &migrator{
		ctx:        ctx,
		db:         db,
		sealer:     sealer,
		hasKEK:     cfg.KeyWrappingKey != "",
		dry:        *dry,
		skipSecret: *skipSecrets,
		stats:      map[string]int{},
		skipped:    map[string]int{},
	}
	if m.hasKEK {
		kek, err := appcrypto.DeriveKey([]byte(cfg.KeyWrappingKey), nil, appcrypto.LocalMasterKeyID, 32)
		if err != nil {
			log.Fatalf("derive legacy KEK: %v", err)
		}
		m.kek = kek
	}

	if !m.dry {
		if err := store.New(db).EnsureIndexes(ctx); err != nil {
			log.Fatalf("ensure indexes: %v", err)
		}
	}

	if err := m.run(); err != nil {
		log.Fatalf("migration failed: %v", err)
	}

	log.Printf("migration complete (dry-run=%v)", m.dry)
	for _, name := range sortedKeys(m.stats) {
		log.Printf("  %-28s %6d", name, m.stats[name])
	}
	for _, name := range sortedKeys(m.skipped) {
		log.Printf("  SKIPPED %-20s %6d", name, m.skipped[name])
	}
	if !m.hasKEK && !m.skipSecret {
		log.Println("WARNING: LOCKKEEP_KEK was empty; organization secrets were not migrated. Re-run with the production key.")
	}
}

func (m *migrator) run() error {
	if err := m.migrateAccounts(); err != nil {
		return err
	}
	if err := m.migratePersonalVaults(); err != nil {
		return err
	}
	if err := m.migrateOrganizations(); err != nil {
		return err
	}
	if err := m.migrateProjects(); err != nil {
		return err
	}
	if err := m.migrateSecrets(); err != nil {
		return err
	}
	return m.migrateAudit()
}

// ─── Accounts & profiles ──────────────────────────────────────────────────

func (m *migrator) migrateAccounts() error {
	users, err := m.find("users", bson.M{})
	if err != nil {
		return err
	}

	identities, err := m.find("identities", bson.M{"auth_method": "local"})
	if err != nil {
		return err
	}
	passwordByUser := map[bson.ObjectID]string{}
	lastLoginByUser := map[bson.ObjectID]*time.Time{}
	for _, identity := range identities {
		userID, ok := oid(identity, "user_id")
		if !ok {
			continue
		}
		if hash := str(identity, "password_hash"); hash != "" {
			passwordByUser[userID] = hash
		}
		if t, ok := timeOf(identity, "last_login_at"); ok {
			copied := t
			lastLoginByUser[userID] = &copied
		}
	}

	for _, user := range users {
		userID, ok := oid(user, "_id")
		if !ok {
			continue
		}
		email := str(user, "email")
		if email == "" {
			m.skipped["users_without_email"]++
			continue
		}
		created := mustTime(user, "created_at")
		updated := mustTime(user, "updated_at")

		account := bson.M{
			"email":          strings.ToLower(email),
			"email_verified": true,
			"status":         "active",
			"created_at":     created,
			"updated_at":     updated,
		}
		hash := passwordByUser[userID]
		if hash == "" {
			// Very old user documents kept the hash inline instead of in an
			// identity record.
			hash = str(user, "password_hash")
		}
		if hash != "" {
			account["password_hash"] = hash
		}
		if lastLogin := lastLoginByUser[userID]; lastLogin != nil {
			account["last_login_at"] = *lastLogin
		}
		if err := m.upsert("accounts", userID, account); err != nil {
			return err
		}
		m.stats["accounts"]++

		profile := bson.M{
			"account_id":   userID,
			"display_name": firstNonEmpty(str(user, "username"), strings.Split(email, "@")[0]),
			"created_at":   created,
			"updated_at":   updated,
		}
		if avatar := str(user, "avatar_url"); avatar != "" {
			profile["avatar_url"] = avatar
		}
		if err := m.upsert("profiles", userID, profile); err != nil {
			return err
		}
		m.stats["profiles"]++
	}
	return nil
}

func (m *migrator) migratePersonalVaults() error {
	users, err := m.find("users", bson.M{})
	if err != nil {
		return err
	}
	for _, user := range users {
		userID, ok := oid(user, "_id")
		if !ok {
			continue
		}
		vault, hasVault := doc(user, "vault")
		kdf, hasKDF := doc(vault, "kdf")
		verification := str(vault, "verification_hash")
		version := intOf(vault, "version")
		if !hasVault || !hasKDF {
			// Very old user documents stored vault metadata at the top level.
			verification = firstNonEmpty(verification, str(user, "verification_hash"))
			if topKDF, ok := doc(user, "kdf_params"); ok {
				kdf, hasKDF = topKDF, true
			}
			if version == 0 {
				version = 1
			}
		}
		if verification == "" || !hasKDF || str(kdf, "salt") == "" {
			m.skipped["users_without_vault"]++
			continue
		}
		created := mustTime(user, "created_at")
		updated := mustTime(user, "updated_at")
		v := bson.M{
			"profile_id":        userID,
			"version":           version,
			"verification_hash": verification,
			"kdf": bson.M{
				"algorithm":   str(kdf, "algorithm"),
				"salt":        str(kdf, "salt"),
				"memory":      intOf(kdf, "memory"),
				"iterations":  intOf(kdf, "iterations"),
				"parallelism": intOf(kdf, "parallelism"),
			},
			"created_at": created,
			"updated_at": updated,
		}
		if err := m.upsert("personal_vaults", userID, v); err != nil {
			return err
		}
		m.stats["personal_vaults"]++
	}

	items, err := m.find("vault", bson.M{})
	if err != nil {
		return err
	}
	for _, item := range items {
		id, ok := oid(item, "_id")
		if !ok {
			continue
		}
		userID, ok := oid(item, "user_id")
		if !ok {
			m.skipped["vault_items_without_user"]++
			continue
		}
		itemType := str(item, "type")
		switch itemType {
		case "login", "payment_card", "secure_note", "identity", "api_key", "ssh_key":
		case "environment":
			// Legacy environment type has no v3 equivalent; notes are the
			// closest lossless container because the payload stays encrypted.
			itemType = "secure_note"
		default:
			itemType = "secure_note"
		}
		secret, hasSecret := doc(item, "secret")
		name := str(item, "name")
		if !hasSecret || name == "" || str(secret, "ciphertext") == "" {
			// Pre-v2 item documents kept a single encrypted field
			// (encrypted_password/iv/tag) and cannot be decrypted by the v3
			// client. Leave the source document untouched and report it.
			m.skipped["vault_items_legacy_v1"]++
			continue
		}
		record := bson.M{
			"profile_id": userID,
			"type":       itemType,
			"name":       name,
			"secret": bson.M{
				"ciphertext": str(secret, "ciphertext"),
				"iv":         str(secret, "iv"),
				"tag":        str(secret, "tag"),
				"version":    intOf(secret, "version"),
			},
			"favorite":   false,
			"archived":   false,
			"created_at": mustTime(item, "created_at"),
			"updated_at": mustTime(item, "updated_at"),
		}
		metadata := bson.M{}
		if nested, ok := doc(item, "metadata"); ok {
			for key, value := range nested {
				metadata[key] = value
			}
		}
		if url := str(item, "site_url"); url != "" {
			metadata["site_url"] = url
		}
		if identifier := str(item, "identifier"); identifier != "" {
			metadata["identifier"] = identifier
		}
		if normalized := normalizeItemMetadata(metadata); len(normalized) > 0 {
			record["metadata"] = normalized
		}
		if err := m.upsert("personal_vault_items", id, record); err != nil {
			return err
		}
		m.stats["personal_vault_items"]++
	}
	return nil
}

// ─── Organizations ────────────────────────────────────────────────────────

func (m *migrator) migrateOrganizations() error {
	workspaces, err := m.find("workspaces", bson.M{})
	if err != nil {
		return err
	}
	for _, workspace := range workspaces {
		id, ok := oid(workspace, "_id")
		if !ok {
			continue
		}
		owner, _ := oid(workspace, "owner_id")
		tier := str(workspace, "tier")
		if tier == "" {
			tier = "free"
		}
		record := bson.M{
			"name":                  str(workspace, "name"),
			"slug":                  str(workspace, "slug"),
			"created_by_profile_id": owner,
			"tier":                  tier,
			"created_at":            mustTime(workspace, "created_at"),
			"updated_at":            mustTime(workspace, "updated_at"),
		}
		if record["slug"] == "" {
			record["slug"] = slugify(str(workspace, "name"), id.Hex())
		}
		if err := m.upsert("organizations", id, record); err != nil {
			return err
		}
		m.stats["organizations"]++
	}

	memberships, err := m.find("memberships", bson.M{})
	if err != nil {
		return err
	}
	for _, membership := range memberships {
		id, ok := oid(membership, "_id")
		if !ok {
			continue
		}
		userID, ok := oid(membership, "user_id")
		if !ok {
			m.skipped["memberships_without_user"]++
			continue
		}
		workspaceID, ok := oid(membership, "workspace_id")
		if !ok {
			m.skipped["memberships_without_workspace"]++
			continue
		}
		role := legacyRole(str(membership, "role_id"))
		if teamRoles, ok := arr(membership, "team_roles"); ok {
			for _, raw := range teamRoles {
				teamRole, ok := asDoc(raw)
				if !ok {
					continue
				}
				if candidate := legacyRole(str(teamRole, "role_id")); roleRank(candidate) > roleRank(role) {
					role = candidate
				}
			}
		}
		joined := mustTime(membership, "joined_at")
		updated := mustTime(membership, "updated_at")
		record := bson.M{
			"organization_id": workspaceID,
			"profile_id":      userID,
			"role":            role,
			"joined_at":       joined,
			"updated_at":      updated,
		}
		if err := m.upsert("org_memberships", id, record); err != nil {
			return err
		}
		m.stats["org_memberships"]++
	}
	return nil
}

func (m *migrator) migrateProjects() error {
	applications, err := m.find("applications", bson.M{})
	if err != nil {
		return err
	}
	for _, application := range applications {
		id, ok := oid(application, "_id")
		if !ok {
			continue
		}
		orgID, ok := oid(application, "workspace_id")
		if !ok {
			m.skipped["projects_without_workspace"]++
			continue
		}
		createdBy, _ := oid(application, "created_by")
		record := bson.M{
			"organization_id": orgID,
			"name":            str(application, "name"),
			"slug":            str(application, "slug"),
			"created_by":      createdBy,
			"created_at":      mustTime(application, "created_at"),
			"updated_at":      mustTime(application, "updated_at"),
		}
		if description := str(application, "description"); description != "" {
			record["description"] = description
		}
		if record["slug"] == "" {
			record["slug"] = slugify(str(application, "name"), id.Hex())
		}
		if err := m.upsert("org_projects", id, record); err != nil {
			return err
		}
		m.stats["org_projects"]++
	}
	return nil
}

// ─── Secrets ──────────────────────────────────────────────────────────────

func (m *migrator) migrateSecrets() error {
	environments, err := m.find("environments", bson.M{})
	if err != nil {
		return err
	}
	envByID := map[bson.ObjectID]bson.M{}
	for _, env := range environments {
		if id, ok := oid(env, "_id"); ok {
			envByID[id] = env
		}
	}

	secrets, err := m.find("env_secrets", bson.M{})
	if err != nil {
		return err
	}
	if len(secrets) == 0 {
		return nil
	}
	if m.skipSecret || !m.hasKEK {
		m.skipped["env_secrets_not_migrated"] += len(secrets)
		return nil
	}

	wrappedKeys, err := m.find("encrypted_keys", bson.M{"scope": "environment"})
	if err != nil {
		return err
	}
	wrappedByEnv := map[bson.ObjectID]bson.M{}
	for _, wrapped := range wrappedKeys {
		if id, ok := oid(wrapped, "scope_id"); ok {
			wrappedByEnv[id] = wrapped
		}
	}

	dekCache := map[bson.ObjectID][]byte{}
	pathIDs := map[string]bson.ObjectID{}

	for _, item := range secrets {
		secretID, ok := oid(item, "_id")
		if !ok {
			continue
		}
		envID, ok := oid(item, "environment_id")
		if !ok {
			m.skipped["secrets_without_environment"]++
			continue
		}
		env, ok := envByID[envID]
		if !ok {
			m.skipped["secrets_unknown_environment"]++
			continue
		}
		orgID, ok := oid(env, "workspace_id")
		if !ok {
			m.skipped["secrets_without_organization"]++
			continue
		}
		projectID, ok := oid(env, "application_id")
		if !ok {
			m.skipped["secrets_without_project"]++
			continue
		}

		key := str(item, "key")
		version := intOf(item, "version")
		if version <= 0 {
			version = 1
		}

		dek, ok := dekCache[envID]
		if !ok {
			wrapped, found := wrappedByEnv[envID]
			if !found {
				m.skipped["secrets_missing_env_key"]++
				continue
			}
			dek, err = m.unwrapLegacyDEK(wrapped, envID)
			if err != nil {
				log.Printf("  env %s: unwrap DEK: %v", envID.Hex(), err)
				m.skipped["secrets_unwrap_failed"]++
				continue
			}
			dekCache[envID] = dek
		}

		aad := []byte(fmt.Sprintf("%s|%s|%d", envID.Hex(), key, version))
		plaintext, err := appcrypto.Open(dek, bytesOf(item, "encrypted_data"), bytesOf(item, "nonce"), aad)
		if err != nil {
			log.Printf("  secret %s (%s): decrypt: %v", secretID.Hex(), key, err)
			m.skipped["secrets_decrypt_failed"]++
			continue
		}

		path := strings.Trim(strings.TrimSpace(str(env, "slug"))+"/"+strings.TrimLeft(key, "/"), "/")
		if path == "" {
			path = key
		}
		pathKey := orgID.Hex() + "/" + projectID.Hex() + "/" + path
		pathID, exists := pathIDs[pathKey]
		if !exists {
			// Use the first legacy secret id deterministically so reruns
			// update the same path document.
			pathID = secretID
			pathIDs[pathKey] = pathID
		}
		newVersion := version

		createdBy, _ := oid(item, "created_by")
		created := mustTime(item, "created_at")
		updated := mustTime(item, "updated_at")
		metadata := bson.M{
			"kind":        str(item, "kind"),
			"environment": str(env, "slug"),
			"legacy_id":   secretID.Hex(),
		}

		pathRecord := bson.M{
			"organization_id": orgID,
			"project_id":      projectID,
			"path":            path,
			"current_version": newVersion,
			"latest_version":  newVersion,
			"metadata":        metadata,
			"created_by":      createdBy,
			"created_at":      created,
			"updated_at":      updated,
		}
		if updatedBy, ok := oid(item, "updated_by"); ok {
			pathRecord["updated_by"] = updatedBy
		}
		if err := m.upsert("org_secret_paths", pathID, pathRecord); err != nil {
			return err
		}
		m.stats["org_secret_paths"]++

		data := map[string]any{"value": string(plaintext)}
		ciphertext, nonce, err := m.sealer.SealJSON(orgID, pathID, newVersion, data)
		if err != nil {
			return err
		}
		hash := sha256.Sum256([]byte(fmt.Sprintf("%v", data)))
		versionRecord := bson.M{
			"organization_id": orgID,
			"project_id":      projectID,
			"secret_path_id":  pathID,
			"path":            path,
			"version":         newVersion,
			"ciphertext":      ciphertext,
			"nonce":           nonce,
			"data_hash":       hex.EncodeToString(hash[:]),
			"created_by":      createdBy,
			"created_at":      created,
			"destroyed":       false,
		}
		versionID := deriveVersionID(pathID, newVersion)
		if err := m.upsert("org_secret_versions", versionID, versionRecord); err != nil {
			return err
		}
		m.stats["org_secret_versions"]++
	}
	return nil
}

func (m *migrator) unwrapLegacyDEK(wrapped bson.M, envID bson.ObjectID) ([]byte, error) {
	ciphertext := bytesOf(wrapped, "ciphertext")
	nonce := bytesOf(wrapped, "nonce")
	if len(ciphertext) == 0 || len(nonce) == 0 {
		return nil, errors.New("wrapped key is empty")
	}
	block, err := aes.NewCipher(m.kek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return gcm.Open(nil, nonce, ciphertext, []byte("environment:"+envID.Hex()))
}

// ─── Audit ────────────────────────────────────────────────────────────────

func (m *migrator) migrateAudit() error {
	events, err := m.find("audit_events", bson.M{})
	if err != nil {
		return err
	}
	for _, event := range events {
		id, ok := oid(event, "_id")
		if !ok {
			continue
		}
		record := bson.M{
			"action":        str(event, "action"),
			"resource_type": str(event, "resource_type"),
			"created_at":    mustTime(event, "timestamp"),
		}
		if orgID, ok := oid(event, "workspace_id"); ok {
			record["organization_id"] = orgID
		}
		if actorID, ok := oid(event, "user_id"); ok {
			record["actor_profile_id"] = actorID
		}
		if resourceID, ok := oid(event, "resource_id"); ok {
			record["resource_id"] = resourceID.Hex()
		}
		metadata := bson.M{}
		for _, key := range []string{"success", "error_reason", "ip_address", "user_agent", "request_id", "session_id", "decrypted"} {
			if value, ok := event[key]; ok && value != nil {
				metadata[key] = value
			}
		}
		if len(metadata) > 0 {
			record["metadata"] = metadata
		}
		if err := m.upsert("org_audit_events", id, record); err != nil {
			return err
		}
		m.stats["org_audit_events"]++
	}
	return nil
}

// ─── Helpers ──────────────────────────────────────────────────────────────

func (m *migrator) find(collection string, filter bson.M) ([]bson.M, error) {
	cursor, err := m.db.Collection(collection).Find(m.ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("find %s: %w", collection, err)
	}
	defer cursor.Close(m.ctx)
	var docs []bson.M
	if err := cursor.All(m.ctx, &docs); err != nil {
		return nil, fmt.Errorf("decode %s: %w", collection, err)
	}
	return docs, nil
}

func (m *migrator) upsert(collection string, id bson.ObjectID, doc bson.M) error {
	if m.dry {
		return nil
	}
	_, err := m.db.Collection(collection).ReplaceOne(
		m.ctx,
		bson.M{"_id": id},
		doc,
		options.Replace().SetUpsert(true),
	)
	if err != nil {
		return fmt.Errorf("upsert %s/%s: %w", collection, id.Hex(), err)
	}
	return nil
}

// normalizeItemMetadata maps the field names used by the legacy clients onto
// the v3 metadata keys, so lists and the extension can match items by URL and
// username without a client-side rewrite.
func normalizeItemMetadata(in bson.M) bson.M {
	if len(in) == 0 {
		return nil
	}
	aliases := map[string]string{
		"siteUrl":    "url",
		"site_url":   "url",
		"identifier": "username",
		"cardHolder": "cardholder",
		"expiresAt":  "expiry",
		"issuer":     "service",
	}
	out := bson.M{}
	// Canonical keys win over aliases regardless of map iteration order.
	for key, value := range in {
		if _, alias := aliases[key]; !alias {
			out[key] = value
		}
	}
	for key, value := range in {
		target, alias := aliases[key]
		if !alias {
			continue
		}
		if _, exists := out[target]; !exists {
			out[target] = value
		}
	}
	return out
}

func legacyRole(roleID string) string {
	switch roleID {
	case "workspace:owner", "system:admin":
		return "owner"
	case "workspace:admin":
		return "admin"
	case "team:admin", "team:user":
		return "developer"
	default:
		return "readonly"
	}
}

func roleRank(role string) int {
	switch role {
	case "owner":
		return 3
	case "admin":
		return 2
	case "developer":
		return 1
	default:
		return 0
	}
}

func deriveVersionID(pathID bson.ObjectID, version int) bson.ObjectID {
	sum := sha256.Sum256([]byte(pathID.Hex() + ":" + fmt.Sprint(version)))
	var raw [12]byte
	copy(raw[:], sum[:12])
	return bson.ObjectID(raw)
}

func slugify(name, fallback string) string {
	var b strings.Builder
	lastDash := false
	for _, r := range strings.ToLower(name) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
			lastDash = false
		case !lastDash && b.Len() > 0:
			b.WriteByte('-')
			lastDash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if out == "" {
		return fallback
	}
	return out
}

func oid(doc bson.M, key string) (bson.ObjectID, bool) {
	value, ok := doc[key]
	if !ok {
		return bson.ObjectID{}, false
	}
	switch v := value.(type) {
	case bson.ObjectID:
		return v, true
	case string:
		id, err := bson.ObjectIDFromHex(v)
		return id, err == nil
	}
	return bson.ObjectID{}, false
}

// asDoc normalizes the embedded document shapes the driver can return. The v2
// driver decodes nested documents as bson.D even when the parent is bson.M, so
// the migration must accept both representations.
func asDoc(value any) (bson.M, bool) {
	switch v := value.(type) {
	case bson.M:
		return v, true
	case bson.D:
		out := make(bson.M, len(v))
		for _, e := range v {
			out[e.Key] = e.Value
		}
		return out, true
	case map[string]any:
		return bson.M(v), true
	}
	return nil, false
}

func doc(doc bson.M, key string) (bson.M, bool) {
	value, ok := doc[key]
	if !ok {
		return nil, false
	}
	return asDoc(value)
}

func arr(doc bson.M, key string) (bson.A, bool) {
	value, ok := doc[key]
	if !ok {
		return nil, false
	}
	switch v := value.(type) {
	case bson.A:
		return v, true
	case []any:
		return bson.A(v), true
	}
	return nil, false
}

func str(doc bson.M, key string) string {
	value, ok := doc[key]
	if !ok || value == nil {
		return ""
	}
	switch v := value.(type) {
	case string:
		return v
	case *string:
		if v == nil {
			return ""
		}
		return *v
	default:
		return fmt.Sprint(v)
	}
}

func intOf(doc bson.M, key string) int {
	value, ok := doc[key]
	if !ok {
		return 0
	}
	switch v := value.(type) {
	case int:
		return v
	case int32:
		return int(v)
	case int64:
		return int(v)
	case uint32:
		return int(v)
	case uint64:
		return int(v)
	case float64:
		return int(v)
	}
	return 0
}

func bytesOf(doc bson.M, key string) []byte {
	value, ok := doc[key]
	if !ok {
		return nil
	}
	switch v := value.(type) {
	case []byte:
		return v
	case bson.Binary:
		return v.Data
	}
	return nil
}

func timeOf(doc bson.M, key string) (time.Time, bool) {
	value, ok := doc[key]
	if !ok || value == nil {
		return time.Time{}, false
	}
	switch v := value.(type) {
	case time.Time:
		return v, true
	case bson.DateTime:
		return v.Time(), true
	case int64:
		return time.UnixMilli(v), true
	case int32:
		return time.UnixMilli(int64(v)), true
	case float64:
		return time.UnixMilli(int64(v)), true
	}
	return time.Time{}, false
}

func mustTime(doc bson.M, key string) time.Time {
	if t, ok := timeOf(doc, key); ok {
		return t
	}
	return time.Now()
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}

func sortedKeys(m map[string]int) []string {
	keys := make([]string, 0, len(m))
	for key := range m {
		keys = append(keys, key)
	}
	for i := 0; i < len(keys); i++ {
		for j := i + 1; j < len(keys); j++ {
			if keys[j] < keys[i] {
				keys[i], keys[j] = keys[j], keys[i]
			}
		}
	}
	return keys
}
