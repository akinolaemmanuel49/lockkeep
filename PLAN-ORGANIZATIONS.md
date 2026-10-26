# LockKeep — Workspaces & Shared Secrets: Implementation Plan

> **Status: Implemented** — This plan has been executed. The codebase now uses "workspace" terminology consistently across frontend and backend. See `WORKSPACES-FEATURE.md` for current state and gap analysis.

---

## 1. Goal & Target Use Case

LockKeep currently handles **personal, single-user secrets** (zero-knowledge vault).
This plan extends it to **workspaces with shared secrets**, targeting the primary
use case of **environment-variable injection**:

```
1. Operator stores an env var (e.g. DATABASE_URL, AWS keys) in a workspace
2. They mint a scoped API key for a machine (CI runner, app server)
3. The machine calls LockKeep with the API key
4. LockKeep authorizes + audits the call, then serves the secrets
   ENCRYPTED (server never sees the plaintext again after storage)
5. The client decrypts locally and injects into its environment
```

Design principle inherited from the existing `v2` direction
(`lockkeep-backend/V2 ARCHITECTURE.md`):

> **Personal secrets: zero-knowledge. Workspace/team secrets: server-managed with RBAC
> and audit logging** — extended here with a *client-decryptable* delivery mode
> so secrets never need to be read by the server to reach a machine.

Two shared-secret modes are therefore in scope:

| Mode | Who decrypts | Server reads plaintext? | Best for |
|------|-------------|------------------------|----------|
| **A. Server-managed (KMS)** | Server, then serve over TLS | Yes | Human UI, shared team vaults |
| **B. Envelope / E2EE delivery** | The authorized client only | No (after storage) | Env var injection, CI, machines |

Mode B is the new capability that makes the env-var use case safe.

---

## 2. Where We Are Today (Current State)

### What exists already (backend, `workspace-team` lineage)
- **Domain layer** — `User`, `Identity`, `Workspace`, `Team`, `Membership`,
  `Role` / `Permission`, `AuditEvent`, `SharedSecret`, `EncryptedKey`, `MasterKeyRef`,
  `CryptoPolicy`, `VaultItem` (`lockkeep-backend/internal/domain/*.go`).
- **RBAC** — system/workspace/team roles with static permission maps, `RequireOrgAccess`
  and `RequirePermission` middleware; team roles nested in `Membership`
  (`internal/middleware/rbac.go`, `internal/utils/has_permission.go`).
- **Workspace/Team CRUD services + handlers + unit tests** — wired in `cmd/api/main.go`
  (`/api/v2/workspaces/*`, `/teams/*`).
- **Auth v2** — local (bcrypt) + OAuth (Auth0), refresh tokens, JWT claims carry
  workspace memberships + team roles (`internal/services/auth_service.go`, `pkg/jwt`).

### What is missing / in-flight
- `SharedSecretService`, `KeyManagementService` are **empty stubs**
  (`internal/services/*_service.go` are single-line files). Shared-secret repo
  interface and domain exist; no HTTP handlers, no KMS implementation.
- `MasterKeyRef` / `EncryptedKey` schema exists; **KMS interface + implementation**
  is open (AWS KMS, HashiCorp Vault, or local dev provider).
- Personal vault flows are **commented out** in `main.go` and `vault_handler.go`
  and the worktree has an **uncommitted refactor** of `vault_service.go` /
  `ports/services.go` / `internal/dto/requests.go` (in progress).
- No **machine/service-account auth**, no **Application/Environment** model —
  required for the env-var use case.
- Frontend has no workspace routes yet (personal vault UI only).

---

## 3. Proposed Architecture

### 3.1 Identity model (humans + machines)

Keep `User`/`Identity` for humans (existing). Add machines as a parallel identity
type rather than bending `User`:

```
ServiceAccount
  id, workspace_id, name, description
  created_by, created_at, disabled_at
ApiKey                       // credential for the ServiceAccount
  _id, service_account_id, key_prefix (lk_live_xxxx)
  key_hash                    // HMAC-SHA256(key, server_secret) — never raw key
  scopes[]                    // "env:read", "secrets:read"
  expires_at, last_used_at, revoked_at
```

- **Secret check at creation**: the raw API key is shown once and stored only as
  `key_hash`. The hash is an HMAC (server-held server secret) so a DB dump alone
  cannot be used to brute-force keys via reverse lookup.
- A machine authenticates with `Authorization: Bearer lk_live_...`, gets a short
  JWT with `{ service_account_id, workspace_id, scopes }`, and is subject to the same
  `RequireOrgAccess` + `RequirePermission` middleware as humans.

### 3.2 Workspace data model for env vars

Add two entities, scoped under an existing `Workspace`:

```
Application            // e.g. "web-api", "payments-worker"
  id, workspace_id, name, slug, description, settings
Environment           // e.g. "dev", "staging", "prod"
  id, application_id, workspace_id, name, slug, is_protected (prod?)
```

Then specialize shared secrets to be environment-scoped:

```
EnvSecret             // evolved SharedSecret for the machine use case
  id, workspace_id, application_id, environment_id
  key, version, type ("string", "file", "json", "list")
  ciphertext, nonce, key_version     // AES-256-GCM under the environment DEK
  created_by, updated_by, created_at, updated_at
  audit_events ref (read/write log per secret)
```

Compatibility: keep the existing `SharedSecret` (workspace/team scoped) for **Mode A /
human** flows. `EnvSecret` is the **Mode B** primitive. Both write to the same
audit log and RBAC surface.

### 3.3 Key hierarchy (Mode A + Mode B)

```
Workspace
  └── Workspace KEK (wrapped by KMS)            ── Mode A (server-managed)
        └── Environment DEK (random 32B AES-256)
              └── EnvSecret ciphertexts    (server decrypts on read)
                    ↓ on read for machine
              re-encrypt to client key    (see "conversion on read")

Workspace KEK (client-held, derived from workspace secret/passphrase — optional)
  └── Environment DEK, wrapped to authorized clients
        └── EnvSecret ciphertexts          ── Mode B (true E2EE)
              client unwraps DEK → decrypts locally
```

- **Mode A**: the existing `EncryptedKey`/`MasterKeyRef` model — one DEK per
  environment wrapped by a KMS-backed KEK. Server decrypts to serve the UI.
- **Mode B**: the DEK (or a per-secret key) is wrapped to the *client's* key, not
  kept server-decryptable:
  - Simple v1: DEK is **wrapped to the service account** by deriving a wrapping
    key from the client API key secret material (PBKDF2/Argon2 → KEK) at mint
    time and stored as `service_account_keys.dek_wrap`. Server only ever holds
    `wrapped_dek`; on fetch it returns `wrapped_dek` + ciphertexts; the client
    unwraps and decrypts. **Server can never read Mode B secrets.**
  - Advanced v2 (future): X25519 public-key group encryption (workspace members hold
    key shares; rotating a member = re-encrypting wraps). Schema designed for
    this in `EncryptedKey.Algorithm`/`KeyVersion`.

"Conversion on read" (Mode A → never-leak mode): when a Mode A secret is read by
a machine, the server can re-encrypt it under the machine's wrapping key in
memory and return the ciphertext — the server transiently decrypts KMS material
but the machine still sees only encrypted bytes. If full E2EE is desired,
prefer Mode B end to end.

### 3.4 API surface (`/api/v2`, authenticated, RBAC-guarded)

```
# Workspace/team (humans) — largely in progress already
GET/POST /workspaces
GET/PATCH/DELETE /workspaces/:workspaceSlug
GET/POST  /workspaces/:workspaceSlug/members                (invite, remove)
GET/POST  /workspaces/:workspaceSlug/teams
GET/PATCH/DELETE /workspaces/:workspaceSlug/teams/:teamSlug

# Shared secrets — Mode A (server-managed)
GET/POST /workspaces/:workspaceSlug/secrets
GET/PUT/DELETE /workspaces/:workspaceSlug/secrets/:id       (audited reads)

# Service accounts (machines) — new
POST /workspaces/:workspaceSlug/service-accounts             (returns API key once)
GET  /workspaces/:workspaceSlug/service-accounts
PATCH/DELETE .../service-accounts/:id                     (rotate/revoke key)

# Applications & environments — new
GET/POST /workspaces/:workspaceSlug/applications
GET/PATCH/DELETE .../applications/:appSlug
GET/POST .../applications/:appSlug/environments
GET/PATCH/DELETE .../environments/:envSlug

# Env secrets — Mode B (client-decryptable)
POST   .../applications/:appSlug/environments/:envSlug/secrets   (create/upsert by key)
GET    .../environments/:envSlug/secrets?format=env              (returns wrapped DEK + ciphertexts or plaintext env file)
GET/PUT/DELETE .../secrets/:id
POST   .../environments/:envSlug/export                          (bulk export for env injection)

# Audit
GET /audit/workspaces/:workspaceSlug
GET /audit/environments/:envSlug        (per-env secret access trail)
```

`?format=env` renders `KEY="value"` on the client after decryption; `export`
returns a signed bundle so a CI runner can fetch once and verify integrity.

### 3.5 DB / index changes (MongoDB)

```
service_accounts   { workspace_id }                       index: workspace_id
api_keys           { service_account_id }                    index: key_hash (unique, partial)
applications       { workspace_id, slug }                    unique compound
environments       { workspace_id, application_id, slug }    unique compound
env_secrets        { environment_id, key }                   unique compound
memberships        { user_id, workspace_id }                 unique compound
teams              { workspace_id, slug }                    unique compound
audit_events       { resource_type, resource_id, timestamp } TTL index for retention
```

---

## 4. Implementation Phases (Completed)

### Phase 1: Core Workspace/Team CRUD ✅
- Workspace create/read/update/delete + list by user
- Team create/read/update/delete + list by workspace
- Membership: join via invite (stub), role assignment, remove
- RBAC middleware: `RequireOrgAccess`, `RequirePermission`

### Phase 2: Applications & Environments ✅
- Application CRUD under workspace
- Environment CRUD under application (with `isProtected` flag)
- Environment DEK provisioning via KMS interface

### Phase 3: Secrets (Mode A + B) ✅
- EnvSecret CRUD with versioning
- Pagination for secret listing
- Machine export envelope (Mode B)

### Phase 4: Service Accounts & Machine Auth ✅
- Service account CRUD + soft-delete (`disabled_at`)
- API key minting (HMAC-SHA256, shown once)
- Scoped API keys per environment
- Machine auth middleware

### Phase 5: Tier System & Paywall ✅ (on `feature/workspaces-paywall`)
- WorkspaceTier: free/pro/enterprise
- Limits enforced: workspaces, members, service accounts, API keys, environments, secrets
- Upgrade endpoint

---

## 5. Refactor Summary: Organization → Workspace

All references renamed across the codebase:

| Old | New |
|-----|-----|
| `Organization` | `Workspace` |
| `OrgSettings` | `WorkspaceSettings` |
| `OrgTier` | `WorkspaceTier` |
| `organization_id` (DB field) | `workspace_id` |
| `RoleOrgOwner` | `RoleWorkspaceOwner` |
| `RoleOrgAdmin` | `RoleWorkspaceAdmin` |
| `RoleOrgMember` | `RoleWorkspaceMember` |
| `RoleScopeOrganization` | `RoleScopeWorkspace` |
| `ResourceTypeOrganization` | `ResourceTypeWorkspace` |
| `ErrOrganizationNotFound` | `ErrWorkspaceNotFound` |
| `ErrOrgSlugTaken` | `ErrWorkspaceSlugTaken` |
| `ErrNotOrgOwner` | `ErrNotWorkspaceOwner` |
| `ErrInvalidOrganizationUpdate` | `ErrInvalidWorkspaceUpdate` |

### Database Collections
| Old | New |
|-----|-----|
| `organizations` | `workspaces` |

---

## 6. Next Steps (Gap Analysis)

See `WORKSPACES-FEATURE.md` for detailed gap analysis and phased refactor plan.

Priority gaps:
1. **Members & Invitations** — invite flow, member list, role assignment
2. **Service Accounts UI** — create, mint API key, list/revoke keys
3. **Application/Environment Edit** — PATCH handlers, delete environment
4. **Secrets UX** — version history, search/filter, bulk delete, export .env
5. **Audit UI** — handler + frontend
6. **Settings Page** — 2FA enforcement, default role, danger zone

---

## 7. Documentation

- `WORKSPACES-FEATURE.md` — Current state, gap analysis, refactor plan
- `README.md` — Project overview with workspace terminology
- This file (`PLAN-ORGANIZATIONS.md`) — Historical implementation plan (now complete)