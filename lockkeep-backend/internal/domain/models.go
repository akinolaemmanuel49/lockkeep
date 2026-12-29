// Package domain defines the data model for LockKeep's two products:
//
//   - Personal vault: Account (authN) → Profile (identity) → zero-knowledge
//     VaultItem records. The server never sees plaintext.
//   - Shared vault: Account → Profile → Membership(Organization, role) →
//     Project → secret path (HashiCorp KV-style, versioned, server-managed).
//
// Accounts own credentials. Profiles are the public identity used everywhere
// else, so authentication concerns never leak into product/org data.
package domain

import (
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
)

// ─── Accounts & profiles ──────────────────────────────────────────────────

type AccountStatus string

const (
	AccountStatusActive    AccountStatus = "active"
	AccountStatusSuspended AccountStatus = "suspended"
)

// Account is the authentication principal. It holds credentials only.
type Account struct {
	ID                   bson.ObjectID `bson:"_id,omitempty" json:"id"`
	Email                string        `bson:"email" json:"email"`
	PasswordHash         string        `bson:"password_hash,omitempty" json:"-"`
	EmailVerified        bool          `bson:"email_verified" json:"emailVerified"`
	Status               AccountStatus `bson:"status" json:"status"`
	TOTPEnabled          bool          `bson:"totp_enabled" json:"totpEnabled"`
	TOTPSecretCiphertext []byte        `bson:"totp_secret_ciphertext,omitempty" json:"-"`
	TOTPSecretNonce      []byte        `bson:"totp_secret_nonce,omitempty" json:"-"`
	TOTPRecoveryHashes   []string      `bson:"totp_recovery_hashes,omitempty" json:"-"`
	CreatedAt            time.Time     `bson:"created_at" json:"createdAt"`
	UpdatedAt            time.Time     `bson:"updated_at" json:"updatedAt"`
	LastLoginAt          *time.Time    `bson:"last_login_at,omitempty" json:"lastLoginAt,omitempty"`
}

// RefreshSession tracks server-side refresh tokens for rotation and revocation.
type RefreshSession struct {
	ID         bson.ObjectID  `bson:"_id,omitempty" json:"id"`
	AccountID  bson.ObjectID  `bson:"account_id" json:"accountId"`
	TokenHash  string         `bson:"token_hash" json:"-"`
	FamilyID   string         `bson:"family_id" json:"familyId"`
	ExpiresAt  time.Time      `bson:"expires_at" json:"expiresAt"`
	RevokedAt  *time.Time     `bson:"revoked_at,omitempty" json:"revokedAt,omitempty"`
	ReplacedBy *bson.ObjectID `bson:"replaced_by,omitempty" json:"replacedBy,omitempty"`
	CreatedAt  time.Time      `bson:"created_at" json:"createdAt"`
}

// Profile is the product-facing identity. Exactly one profile per account.
type Profile struct {
	ID          bson.ObjectID `bson:"_id,omitempty" json:"id"`
	AccountID   bson.ObjectID `bson:"account_id" json:"accountId"`
	DisplayName string        `bson:"display_name" json:"displayName"`
	AvatarURL   *string       `bson:"avatar_url,omitempty" json:"avatarUrl,omitempty"`
	CreatedAt   time.Time     `bson:"created_at" json:"createdAt"`
	UpdatedAt   time.Time     `bson:"updated_at" json:"updatedAt"`
}

// ─── Personal vault (zero-knowledge) ──────────────────────────────────────

type KDFParams struct {
	Algorithm   string `bson:"algorithm" json:"algorithm"`
	Salt        string `bson:"salt" json:"salt"`
	Memory      int    `bson:"memory" json:"memory"`
	Iterations  int    `bson:"iterations" json:"iterations"`
	Parallelism int    `bson:"parallelism" json:"parallelism"`
}

// PersonalVault holds the client-derived verification hash and KDF parameters.
// The master key never leaves the client.
type PersonalVault struct {
	ID               bson.ObjectID `bson:"_id,omitempty" json:"id"`
	ProfileID        bson.ObjectID `bson:"profile_id" json:"profileId"`
	Version          uint32        `bson:"version" json:"version"`
	VerificationHash string        `bson:"verification_hash" json:"-"`
	KDF              KDFParams     `bson:"kdf" json:"kdf"`
	CreatedAt        time.Time     `bson:"created_at" json:"createdAt"`
	UpdatedAt        time.Time     `bson:"updated_at" json:"updatedAt"`
}

type VaultItemType string

const (
	ItemLogin    VaultItemType = "login"
	ItemCard     VaultItemType = "payment_card"
	ItemNote     VaultItemType = "secure_note"
	ItemIdentity VaultItemType = "identity"
	ItemAPIKey   VaultItemType = "api_key"
	ItemSSHKey   VaultItemType = "ssh_key"
)

func (t VaultItemType) Valid() bool {
	switch t {
	case ItemLogin, ItemCard, ItemNote, ItemIdentity, ItemAPIKey, ItemSSHKey:
		return true
	}
	return false
}

// Secret is opaque client-side ciphertext. The server stores it verbatim.
type Secret struct {
	Ciphertext string `bson:"ciphertext" json:"ciphertext"`
	IV         string `bson:"iv" json:"iv"`
	Tag        string `bson:"tag" json:"tag"`
	Version    uint32 `bson:"version,omitempty" json:"version,omitempty"`
}

type VaultItem struct {
	ID        bson.ObjectID `bson:"_id,omitempty" json:"id"`
	ProfileID bson.ObjectID `bson:"profile_id" json:"profileId"`
	Type      VaultItemType `bson:"type" json:"type"`
	Name      string        `bson:"name" json:"name"`
	Metadata  bson.M        `bson:"metadata,omitempty" json:"metadata,omitempty"`
	Secret    Secret        `bson:"secret" json:"secret"`
	Favorite  bool          `bson:"favorite" json:"favorite"`
	Archived  bool          `bson:"archived" json:"archived"`
	CreatedAt time.Time     `bson:"created_at" json:"createdAt"`
	UpdatedAt time.Time     `bson:"updated_at" json:"updatedAt"`
}

// ─── Organizations (shared vault) ─────────────────────────────────────────

type OrgRole string

const (
	OrgRoleOwner     OrgRole = "owner"
	OrgRoleAdmin     OrgRole = "admin"
	OrgRoleDeveloper OrgRole = "developer"
	OrgRoleReadonly  OrgRole = "readonly"
)

func (r OrgRole) Valid() bool {
	switch r {
	case OrgRoleOwner, OrgRoleAdmin, OrgRoleDeveloper, OrgRoleReadonly:
		return true
	}
	return false
}

type Tier string

const (
	TierFree       Tier = "free"
	TierPro        Tier = "pro"
	TierEnterprise Tier = "enterprise"
)

type Organization struct {
	ID                 bson.ObjectID `bson:"_id,omitempty" json:"id"`
	Name               string        `bson:"name" json:"name"`
	Slug               string        `bson:"slug" json:"slug"`
	CreatedByProfileID bson.ObjectID `bson:"created_by_profile_id" json:"createdByProfileId"`
	Tier               Tier          `bson:"tier" json:"tier"`
	CreatedAt          time.Time     `bson:"created_at" json:"createdAt"`
	UpdatedAt          time.Time     `bson:"updated_at" json:"updatedAt"`
}

// Membership links a profile to an organization with a single role. A profile
// can belong to many organizations, with a different role in each.
type Membership struct {
	ID             bson.ObjectID `bson:"_id,omitempty" json:"id"`
	OrganizationID bson.ObjectID `bson:"organization_id" json:"organizationId"`
	ProfileID      bson.ObjectID `bson:"profile_id" json:"profileId"`
	Role           OrgRole       `bson:"role" json:"role"`
	JoinedAt       time.Time     `bson:"joined_at" json:"joinedAt"`
	UpdatedAt      time.Time     `bson:"updated_at" json:"updatedAt"`
}

type Project struct {
	ID             bson.ObjectID `bson:"_id,omitempty" json:"id"`
	OrganizationID bson.ObjectID `bson:"organization_id" json:"organizationId"`
	Name           string        `bson:"name" json:"name"`
	Slug           string        `bson:"slug" json:"slug"`
	Description    *string       `bson:"description,omitempty" json:"description,omitempty"`
	CreatedBy      bson.ObjectID `bson:"created_by" json:"createdBy"`
	CreatedAt      time.Time     `bson:"created_at" json:"createdAt"`
	UpdatedAt      time.Time     `bson:"updated_at" json:"updatedAt"`
}

// KeyKind distinguishes plain environment variables from masked secrets inside
// a SecretPath. Empty or unknown values default to KeyKindSecret.
type KeyKind string

const (
	KeyKindSecret KeyKind = "secret"
	KeyKindEnv    KeyKind = "env"
)

func (k KeyKind) Valid() bool {
	return k == KeyKindSecret || k == KeyKindEnv
}

func NormalizeKeyKind(k KeyKind) KeyKind {
	if k == KeyKindEnv {
		return KeyKindEnv
	}
	return KeyKindSecret
}

// SecretPath is the current pointer for a HashiCorp-KV-style secret path.
// Values live in SecretVersion documents so history is preserved.
type SecretPath struct {
	ID             bson.ObjectID      `bson:"_id,omitempty" json:"id"`
	OrganizationID bson.ObjectID      `bson:"organization_id" json:"organizationId"`
	ProjectID      bson.ObjectID      `bson:"project_id" json:"projectId"`
	Path           string             `bson:"path" json:"path"`
	CurrentVersion int                `bson:"current_version" json:"currentVersion"`
	LatestVersion  int                `bson:"latest_version" json:"latestVersion"`
	KeyTypes       map[string]KeyKind `bson:"key_types,omitempty" json:"keyTypes,omitempty"`
	Metadata       bson.M             `bson:"metadata,omitempty" json:"metadata,omitempty"`
	CreatedBy      bson.ObjectID      `bson:"created_by" json:"createdBy"`
	UpdatedBy      *bson.ObjectID     `bson:"updated_by,omitempty" json:"updatedBy,omitempty"`
	CreatedAt      time.Time          `bson:"created_at" json:"createdAt"`
	UpdatedAt      time.Time          `bson:"updated_at" json:"updatedAt"`
}

type SecretVersion struct {
	ID             bson.ObjectID `bson:"_id,omitempty" json:"id"`
	OrganizationID bson.ObjectID `bson:"organization_id" json:"organizationId"`
	ProjectID      bson.ObjectID `bson:"project_id" json:"projectId"`
	SecretPathID   bson.ObjectID `bson:"secret_path_id" json:"secretPathId"`
	Path           string        `bson:"path" json:"path"`
	Version        int           `bson:"version" json:"version"`
	KeyVersion     int           `bson:"key_version,omitempty" json:"keyVersion,omitempty"`
	Ciphertext     []byte        `bson:"ciphertext" json:"-"`
	Nonce          []byte        `bson:"nonce" json:"-"`
	DataHash       string        `bson:"data_hash" json:"dataHash"`
	CreatedBy      bson.ObjectID `bson:"created_by" json:"createdBy"`
	CreatedAt      time.Time     `bson:"created_at" json:"createdAt"`
	Destroyed      bool          `bson:"destroyed" json:"destroyed"`
}

type TokenScope string

const (
	TokenScopeRead  TokenScope = "read"
	TokenScopeWrite TokenScope = "write"
)

func (s TokenScope) Valid() bool {
	return s == TokenScopeRead || s == TokenScopeWrite
}

// ServiceToken authenticates CI/CD jobs against a single project. Only the
// SHA-256 hash is stored; the raw token (lk_svc_...) is returned once at creation.
type ServiceToken struct {
	ID             bson.ObjectID `bson:"_id,omitempty" json:"id"`
	OrganizationID bson.ObjectID `bson:"organization_id" json:"organizationId"`
	ProjectID      bson.ObjectID `bson:"project_id" json:"projectId"`
	Name           string        `bson:"name" json:"name"`
	Prefix         string        `bson:"prefix" json:"prefix"`
	TokenHash      string        `bson:"token_hash" json:"-"`
	Scope          TokenScope    `bson:"scope" json:"scope"`
	PathPrefixes   []string      `bson:"path_prefixes,omitempty" json:"pathPrefixes,omitempty"`
	ExpiresAt      *time.Time    `bson:"expires_at,omitempty" json:"expiresAt,omitempty"`
	LastUsedAt     *time.Time    `bson:"last_used_at,omitempty" json:"lastUsedAt,omitempty"`
	RevokedAt      *time.Time    `bson:"revoked_at,omitempty" json:"revokedAt,omitempty"`
	CreatedBy      bson.ObjectID `bson:"created_by" json:"createdBy"`
	CreatedAt      time.Time     `bson:"created_at" json:"createdAt"`
}

// SyncTarget configures one-way push/sync from a project path prefix into an
// external CI provider (e.g. GitHub Actions).
type SyncTarget struct {
	ID                   bson.ObjectID `bson:"_id,omitempty" json:"id"`
	OrganizationID       bson.ObjectID `bson:"organization_id" json:"organizationId"`
	ProjectID            bson.ObjectID `bson:"project_id" json:"projectId"`
	Name                 string        `bson:"name" json:"name"`
	Provider             string        `bson:"provider" json:"provider"`
	PathPrefix           string        `bson:"path_prefix" json:"pathPrefix"`
	Repo                 string        `bson:"repo" json:"repo"`
	Environment          string        `bson:"environment,omitempty" json:"environment,omitempty"`
	CredentialCiphertext []byte        `bson:"credential_ciphertext" json:"-"`
	CredentialNonce      []byte        `bson:"credential_nonce" json:"-"`
	KeyVersion           int           `bson:"key_version,omitempty" json:"keyVersion,omitempty"`
	AutoSync             bool          `bson:"auto_sync" json:"autoSync"`
	PruneRemoved         bool          `bson:"prune_removed" json:"pruneRemoved"`
	SyncedSecretKeys     []string      `bson:"synced_secret_keys,omitempty" json:"syncedSecretKeys,omitempty"`
	SyncedVarKeys        []string      `bson:"synced_var_keys,omitempty" json:"syncedVarKeys,omitempty"`
	LastSyncedAt         *time.Time    `bson:"last_synced_at,omitempty" json:"lastSyncedAt,omitempty"`
	LastStatus           string        `bson:"last_status,omitempty" json:"lastStatus,omitempty"`
	LastError            string        `bson:"last_error,omitempty" json:"lastError,omitempty"`
	CreatedBy            bson.ObjectID `bson:"created_by" json:"createdBy"`
	CreatedAt            time.Time     `bson:"created_at" json:"createdAt"`
	UpdatedAt            time.Time     `bson:"updated_at" json:"updatedAt"`
}

type AuditEvent struct {
	ID             bson.ObjectID  `bson:"_id,omitempty" json:"id"`
	OrganizationID *bson.ObjectID `bson:"organization_id,omitempty" json:"organizationId,omitempty"`
	ActorProfileID *bson.ObjectID `bson:"actor_profile_id,omitempty" json:"actorProfileId,omitempty"`
	Action         string         `bson:"action" json:"action"`
	ResourceType   string         `bson:"resource_type" json:"resourceType"`
	ResourceID     string         `bson:"resource_id,omitempty" json:"resourceId,omitempty"`
	Metadata       bson.M         `bson:"metadata,omitempty" json:"metadata,omitempty"`
	CreatedAt      time.Time      `bson:"created_at" json:"createdAt"`
}

// OrgInvite represents a consent-based invitation to join an organization.
type OrgInvite struct {
	ID             bson.ObjectID `bson:"_id,omitempty" json:"id"`
	OrganizationID bson.ObjectID `bson:"organization_id" json:"organizationId"`
	Email          string        `bson:"email,omitempty" json:"email,omitempty"`
	Role           OrgRole       `bson:"role" json:"role"`
	TokenHash      string        `bson:"token_hash" json:"-"`
	InvitedBy      bson.ObjectID `bson:"invited_by" json:"invitedBy"`
	ExpiresAt      time.Time     `bson:"expires_at" json:"expiresAt"`
	AcceptedAt     *time.Time    `bson:"accepted_at,omitempty" json:"acceptedAt,omitempty"`
	RevokedAt      *time.Time    `bson:"revoked_at,omitempty" json:"revokedAt,omitempty"`
	CreatedAt      time.Time     `bson:"created_at" json:"createdAt"`
}

// OIDCTrustPolicy authorizes GitHub Actions OIDC JWTs to exchange for short-lived
// project-scoped CI tokens without static credentials.
type OIDCTrustPolicy struct {
	ID             bson.ObjectID `bson:"_id,omitempty" json:"id"`
	OrganizationID bson.ObjectID `bson:"organization_id" json:"organizationId"`
	ProjectID      bson.ObjectID `bson:"project_id" json:"projectId"`
	Name           string        `bson:"name" json:"name"`
	Issuer         string        `bson:"issuer" json:"issuer"`
	Audience       string        `bson:"audience" json:"audience"`
	Repository     string        `bson:"repository" json:"repository"`
	RefPattern     string        `bson:"ref_pattern,omitempty" json:"refPattern,omitempty"`
	Environment    string        `bson:"environment,omitempty" json:"environment,omitempty"`
	Scope          TokenScope    `bson:"scope" json:"scope"`
	PathPrefixes   []string      `bson:"path_prefixes,omitempty" json:"pathPrefixes,omitempty"`
	MaxTTLSeconds  int           `bson:"max_ttl_seconds" json:"maxTtlSeconds"`
	CreatedBy      bson.ObjectID `bson:"created_by" json:"createdBy"`
	CreatedAt      time.Time     `bson:"created_at" json:"createdAt"`
}

// ─── Permissions ──────────────────────────────────────────────────────────

type Permission string

const (
	PermOrgRead       Permission = "org:read"
	PermOrgManage     Permission = "org:manage"
	PermOrgDelete     Permission = "org:delete"
	PermMemberRead    Permission = "member:read"
	PermMemberManage  Permission = "member:manage"
	PermProjectManage Permission = "project:manage"
	PermSecretRead    Permission = "secret:read"
	PermSecretWrite   Permission = "secret:write"
	PermSecretDelete  Permission = "secret:delete"
)

var rolePermissions = map[OrgRole]map[Permission]bool{
	OrgRoleOwner: {
		PermOrgRead: true, PermOrgManage: true, PermOrgDelete: true,
		PermMemberRead: true, PermMemberManage: true, PermProjectManage: true,
		PermSecretRead: true, PermSecretWrite: true, PermSecretDelete: true,
	},
	OrgRoleAdmin: {
		PermOrgRead: true, PermOrgManage: true,
		PermMemberRead: true, PermMemberManage: true, PermProjectManage: true,
		PermSecretRead: true, PermSecretWrite: true, PermSecretDelete: true,
	},
	OrgRoleDeveloper: {
		PermOrgRead:    true,
		PermMemberRead: true,
		PermSecretRead: true, PermSecretWrite: true,
	},
	OrgRoleReadonly: {
		PermOrgRead:    true,
		PermMemberRead: true,
		PermSecretRead: true,
	},
}

func (r OrgRole) Has(p Permission) bool {
	perms, ok := rolePermissions[r]
	if !ok {
		return false
	}
	return perms[p]
}

// ─── Platform UI & Privacy-Preserving Resource Metrics ────────────────────

type PlatformUISettings struct {
	ID           string    `bson:"_id" json:"id"`
	Corners      string    `bson:"corners" json:"corners"`
	DefaultTheme string    `bson:"default_theme" json:"defaultTheme"`
	Density      string    `bson:"density" json:"density"`
	UpdatedBy    string    `bson:"updated_by,omitempty" json:"updatedBy,omitempty"`
	UpdatedAt    time.Time `bson:"updated_at" json:"updatedAt"`
}

type MemoryMetrics struct {
	AllocBytes      uint64 `json:"allocBytes"`
	HeapInuseBytes  uint64 `json:"heapInuseBytes"`
	SysBytes        uint64 `json:"sysBytes"`
	TotalAllocBytes uint64 `json:"totalAllocBytes"`
	NumGC           uint32 `json:"numGc"`
}

type HTTPMetrics struct {
	TotalRequests uint64  `json:"totalRequests"`
	InFlight      int64   `json:"inFlight"`
	Status2xx     uint64  `json:"status2xx"`
	Status4xx     uint64  `json:"status4xx"`
	Status5xx     uint64  `json:"status5xx"`
	AvgLatencyMs  float64 `json:"avgLatencyMs"`
}

// StorageMetrics intentionally omits document/object counts so administrators
// can monitor disk and index usage without knowing how many secrets exist.
type StorageMetrics struct {
	DataSizeBytes    int64   `json:"dataSizeBytes"`
	StorageSizeBytes int64   `json:"storageSizeBytes"`
	IndexSizeBytes   int64   `json:"indexSizeBytes"`
	FSUsedBytes      int64   `json:"fsUsedBytes"`
	FSTotalBytes     int64   `json:"fsTotalBytes"`
	Collections      int64   `json:"collections"`
	PingLatencyMs    float64 `json:"pingLatencyMs"`
}

type ResourceMetrics struct {
	Service       string         `json:"service"`
	Status        string         `json:"status"`
	UptimeSeconds int64          `json:"uptimeSeconds"`
	GoVersion     string         `json:"goVersion"`
	NumCPU        int            `json:"numCpu"`
	NumGoroutine  int            `json:"numGoroutine"`
	Memory        MemoryMetrics  `json:"memory"`
	HTTP          HTTPMetrics    `json:"http"`
	Storage       StorageMetrics `json:"storage"`
}
