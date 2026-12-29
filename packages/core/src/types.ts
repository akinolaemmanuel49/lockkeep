// ─── Accounts & profiles ───────────────────────────────────────────────────

export type AccountStatus = "active" | "suspended";

export interface Account {
  id: string;
  email: string;
  emailVerified: boolean;
  status: AccountStatus;
  totpEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface Profile {
  id: string;
  accountId: string;
  displayName: string;
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

// ─── Personal vault ────────────────────────────────────────────────────────

export type KDFAlgorithm = "argon2id";

export interface KDFParams {
  algorithm: KDFAlgorithm;
  salt: string;
  memory: number;
  iterations: number;
  parallelism: number;
}

export interface VaultSummary {
  version: number;
  kdf: KDFParams;
  hasVault: boolean;
}

export interface MeResult {
  account: Account;
  profile: Profile;
  vault: VaultSummary;
}

export interface AuthResult {
  account?: Account;
  profile?: Profile;
  access_token?: string;
  refresh_token?: string;
  mfa_required?: boolean;
  mfa_token?: string;
}

export interface MFASetupResult {
  secret: string;
  provisioningUri: string;
}

export interface MFAEnableResult {
  enabled: boolean;
  recoveryCodes: string[];
}

export interface Secret {
  ciphertext: string;
  iv: string;
  tag: string;
  version?: number;
}

export type VaultItemType =
  | "login"
  | "payment_card"
  | "secure_note"
  | "identity"
  | "api_key"
  | "ssh_key";

export interface VaultItem {
  id: string;
  profileId: string;
  type: VaultItemType;
  name: string;
  metadata?: Record<string, unknown>;
  secret: Secret;
  favorite: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VaultItemInput {
  type: VaultItemType;
  name: string;
  metadata?: Record<string, unknown>;
  secret: Secret;
  favorite?: boolean;
  archived?: boolean;
}

// Decrypted payloads, keyed by item type. These never leave the client in
// plaintext: the whole object is AES-GCM sealed before it hits the API.
export interface LoginFields {
  username: string;
  password: string;
  url?: string;
  totp?: string;
  notes?: string;
}

export interface CardFields {
  cardholder: string;
  number: string;
  expiry: string;
  cvc: string;
  notes?: string;
}

export interface NoteFields {
  body: string;
}

export interface IdentityFields {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  address?: string;
  notes?: string;
}

export interface ApiKeyFields {
  key: string;
  service?: string;
  notes?: string;
}

export interface SSHKeyFields {
  privateKey: string;
  publicKey?: string;
  passphrase?: string;
}

export type ItemFields =
  | LoginFields
  | CardFields
  | NoteFields
  | IdentityFields
  | ApiKeyFields
  | SSHKeyFields;

export interface DecryptedItem extends Omit<VaultItem, "secret"> {
  fields: ItemFields;
  corrupt?: boolean;
}

// ─── Organizations (shared vault) ──────────────────────────────────────────

export type OrgRole = "owner" | "admin" | "developer" | "readonly";
export type Tier = "free" | "pro" | "enterprise";

export interface Organization {
  id: string;
  name: string;
  slug: string;
  createdByProfileId: string;
  tier: Tier;
  createdAt: string;
  updatedAt: string;
}

export interface OrgSummary {
  organization: Organization;
  role: OrgRole;
}

export interface Member {
  profileId: string;
  displayName: string;
  avatarUrl?: string;
  email: string;
  role: OrgRole;
  joinedAt: string;
}

export interface Project {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type KeyKind = "secret" | "env";
export type TokenScope = "read" | "write";

export interface SecretPath {
  id: string;
  organizationId: string;
  projectId: string;
  path: string;
  currentVersion: number;
  latestVersion: number;
  keyTypes?: Record<string, KeyKind>;
  metadata?: Record<string, unknown>;
  createdBy: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SecretView {
  id: string;
  path: string;
  version: number;
  currentVersion: number;
  latestVersion: number;
  data: Record<string, unknown>;
  keyTypes?: Record<string, KeyKind>;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceToken {
  id: string;
  organizationId: string;
  projectId: string;
  name: string;
  prefix: string;
  scope: TokenScope;
  pathPrefixes?: string[];
  expiresAt?: string;
  lastUsedAt?: string;
  revokedAt?: string;
  createdBy: string;
  createdAt: string;
}

export interface CreatedServiceToken {
  token: ServiceToken;
  plaintext: string;
}

export interface SyncTarget {
  id: string;
  organizationId: string;
  projectId: string;
  name: string;
  provider: string;
  pathPrefix: string;
  repo: string;
  environment?: string;
  autoSync: boolean;
  pruneRemoved: boolean;
  syncedSecretKeys?: string[];
  syncedVarKeys?: string[];
  lastSyncedAt?: string;
  lastStatus?: string;
  lastError?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SyncResult {
  secretsUpserted: number;
  varsUpserted: number;
  secretsDeleted: number;
  varsDeleted: number;
  syncedSecretKeys: string[];
  syncedVarKeys: string[];
}

export interface SecretVersionInfo {
  version: number;
  createdAt: string;
  destroyed: boolean;
}

export interface AuditEvent {
  id: string;
  organizationId?: string;
  actorProfileId?: string;
  actorName?: string;
  actorEmail?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface AuditPage {
  events: AuditEvent[];
  total: number;
  limit: number;
  offset: number;
}

export interface AuditFilter {
  action?: string;
  resourceType?: string;
  actorProfileId?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface DiffEntry {
  key: string;
  oldValue?: unknown;
  newValue?: unknown;
}

export interface SecretDiff {
  fromVersion: number;
  toVersion: number;
  added: DiffEntry[];
  removed: DiffEntry[];
  changed: DiffEntry[];
  unchanged: string[];
}

export interface OrgInvite {
  id: string;
  organizationId: string;
  email?: string;
  role: OrgRole;
  invitedBy: string;
  expiresAt: string;
  acceptedAt?: string;
  revokedAt?: string;
  createdAt: string;
}

export interface CreatedOrgInvite {
  invite: OrgInvite;
  token: string;
}

export interface PendingInvite {
  id: string;
  orgId: string;
  orgName: string;
  orgSlug: string;
  role: OrgRole;
  expiresAt: string;
  createdAt: string;
}

export interface OIDCTrustPolicy {
  id: string;
  organizationId: string;
  projectId: string;
  name: string;
  issuer: string;
  audience: string;
  repository: string;
  refPattern?: string;
  environment?: string;
  scope: TokenScope;
  pathPrefixes?: string[];
  maxTtlSeconds: number;
  createdBy: string;
  createdAt: string;
}

export interface RewrapResult {
  versionsRewrapped: number;
  syncTargetsRewrapped: number;
  currentKeyVersion: number;
}

// ─── Role helpers ──────────────────────────────────────────────────────────

const roleRank: Record<OrgRole, number> = {
  readonly: 0,
  developer: 1,
  admin: 2,
  owner: 3,
};

export function roleAtLeast(role: OrgRole, required: OrgRole): boolean {
  return roleRank[role] >= roleRank[required];
}

export function canWriteSecrets(role: OrgRole): boolean {
  return roleAtLeast(role, "developer");
}

export function canManageMembers(role: OrgRole): boolean {
  return roleAtLeast(role, "admin");
}

export function canManageOrg(role: OrgRole): boolean {
  return roleAtLeast(role, "admin");
}

export function canDeleteOrg(role: OrgRole): boolean {
  return role === "owner";
}


// ─── Platform UI & Privacy-Preserving Resource Metrics ────────────────────

export interface PlatformUISettings {
  id: string;
  corners: "rounded" | "sharp";
  defaultTheme: "system" | "light" | "dark";
  density: "comfortable" | "compact";
  updatedBy?: string;
  updatedAt?: string;
}

export interface ResourceMetrics {
  service: string;
  status: string;
  uptimeSeconds: number;
  goVersion: string;
  numCpu: number;
  numGoroutine: number;
  memory: {
    allocBytes: number;
    heapInuseBytes: number;
    sysBytes: number;
    totalAllocBytes: number;
    numGc: number;
  };
  http: {
    totalRequests: number;
    inFlight: number;
    status2xx: number;
    status4xx: number;
    status5xx: number;
    avgLatencyMs: number;
  };
  storage: {
    dataSizeBytes: number;
    storageSizeBytes: number;
    indexSizeBytes: number;
    fsUsedBytes: number;
    fsTotalBytes: number;
    collections: number;
    pingLatencyMs: number;
  };
}
