# LockKeep Secrets Architecture (Personal vs. Organizations)

LockKeep splits secrets across two products with intentionally different trust models:

1. **Personal Vault** (`personal-api`, `apps/personal`, `apps/personal-extension`) — **zero-knowledge, client-side encryption**. The server never sees plaintext secrets or the master password.
2. **Organization Vault & CI** (`org-api`, `apps/org`, `lockkeep-ci`) — **server-managed envelope encryption**. The server encrypts secrets at rest under `LOCKKEEP_KEK` so authorized team members and CI/CD pipelines can read, version, and sync shared secrets.

---

## Side-by-Side Comparison

| Aspect | Personal Vault | Organization Vault & CI |
|---|---|---|
| **Trust model** | Zero-knowledge (server stores opaque ciphertext) | Server-managed (server decrypts for authorized members & CI) |
| **Encryption boundary** | Browser / Extension (`packages/core/src/crypto.ts`) | `org-api` backend (`lockkeep-backend/internal/seal/seal.go`) |
| **Root key material** | User's master password + per-vault 32-byte random salt | Deployment secret `LOCKKEEP_KEK` |
| **Key derivation** | Argon2id (`m=65536`, `t=3`, `p=4`, `dkLen=64`) | HKDF-SHA256 (`"lockkeep:path:<orgID>:<pathID>"`) |
| **Cipher** | AES-256-GCM (random 12-byte IV, separate 16-byte tag) | AES-256-GCM (random 12-byte nonce, AAD-bound) |
| **AAD / isolation** | Per-user AES-256 key (`enc = derived[0:32]`), v2 binds `lockkeep:item:<itemId>` | Per-path/target key + AAD `orgID\|pathID\|version` |
| **Auth verifier** | `sha256(derived[32:64])` compared in constant time | Role-based membership (`owner`, `admin`, `developer`, `readonly`) or `lk_svc_...` token |
| **Versioning** | Mutable `personal_vault_items` documents | Immutable KV versions (`org_secret_paths` + `org_secret_versions`) |
| **Key classification** | Typed items (`login`, `payment_card`, `secure_note`, `identity`, `api_key`, `ssh_key`) | Per-key `KeyKind` (`secret` vs. `env`) |
| **MongoDB collections** | `personal_vaults`, `personal_vault_items` | `org_secret_paths`, `org_secret_versions`, `org_service_tokens`, `org_sync_targets`, `org_audit_events` |

---

## 1. Personal Vault (Zero-Knowledge)

### Separate Account Password vs. Master Password
- **Account password**: Used only for authentication (`bcrypt` hash on `accounts`). Authenticating returns short-lived JWT access/refresh tokens.
- **Master password**: Never sent to `personal-api`. Used strictly on the client to derive the vault encryption key and verifier.

### Client-Side Key Derivation & Verification
Implemented in `packages/core/src/crypto.ts` (`deriveKeys`) and `lockkeep-backend/internal/personal/service.go`:

1. Client generates a 32-byte random salt (`generateSaltHex`) and runs **Argon2id** (`DEFAULT_KDF`: `memory: 65536` KiB, `iterations: 3`, `parallelism: 4`, `dkLen: 64`).
2. The 64-byte output is split in half:
   - Bytes `0..31`: imported into WebCrypto as the `AES-GCM` 256-bit `encryptionKey`.
   - Bytes `32..63`: hashed with `SHA-256` to produce `verificationHash`.
3. Temporary byte buffers (`derived`, `enc`, `verify`) are zeroed immediately (`fill(0)`).
4. During `setupVault`, the client sends only `{ verificationHash, kdfParams }` to `personal-api` (stored in `personal_vaults`).
5. On unlock, the client fetches `kdfParams`, re-derives both halves locally, and sends `verificationHash` to `verifyVault`, which compares it using `hmac.Equal` and returns the encrypted `VaultItem` list.

### Item Encryption & Plaintext Metadata
- Sensitive payloads (`LoginFields`, `CardFields`, `NoteFields`, `IdentityFields`, `ApiKeyFields`, `SSHKeyFields`) are JSON-serialized and encrypted client-side with `AES-256-GCM` (`encryptFields` / `encryptString`), producing `{ ciphertext, iv, tag, version: 1 | 2 }` stored verbatim in `personal_vault_items`. Version `2` binds `lockkeep:item:<itemId>` as AAD while `version: 1` items remain transparently readable.
- Master password rotation (`POST /me/vault/rotate`) re-encrypts all items client-side with the new key and `version: 2` AAD in a single request.
- Account 2FA (`TOTP`) secrets are sealed at rest using `TOTP_ENCRYPTION_KEY` (or HKDF from `JWT_SECRET`), with 8 single-use SHA-256 hashed recovery codes.
- Non-sensitive `type`, `name`, and `metadata` (such as login `url` and `username` for list display and hostname matching) remain unencrypted so lists and extension host matching work without unlocking.

### Web App vs. Chrome Extension Session Handling
- **Web Apps (`apps/personal`, `apps/org`)**: Keep short-lived JWT access tokens in memory (`memoryTokens()`) and rotate sessions via `HttpOnly`, `SameSite=Lax` refresh cookies (`credentials: "include"`). `apps/personal` derives `encryptionKey` with `extractable: false` in React memory; refreshing the page locks the vault.
- **Chrome Extension (`apps/personal-extension`)**: Derives `encryptionKey` with `{ extractable: true }` so the popup can persist the active session (`keyHex`, decrypted items, profile summary, `expiresAt`) in RAM-only `browser.storage.session` (30-minute rolling TTL, never written to disk). Pending credential captures are also kept out of `storage.local` with a 10-minute TTL, `LK_PENDING`/`LK_DISMISS_CAPTURE`/session messages reject content-script senders (`!sender.tab`), and the inline autofill menu uses a `closed` Shadow DOM with `event.isTrusted` checks and scheme/public-suffix-aware host matching.

---

## 2. Organization Vault (Server-Managed Shared Vault)

Organizations share secrets across teammates and automated pipelines, so the server manages encryption and access control.

### Key Hierarchy & Envelope Sealing
Implemented in `lockkeep-backend/internal/seal/seal.go` and `lockkeep-backend/internal/crypto/`:

1. Deployment configures `LOCKKEEP_KEK` or a versioned key ring via `LOCKKEEP_KEKS=1:<key1>,2:<key2>` + `LOCKKEEP_KEK_VERSION=2` (if unset in development, `org-api` generates an ephemeral 32-byte key in memory and warns; `APP_ENV=production` refuses to start without a configured KEK).
2. For each secret path (or sync target), `Sealer.pathKey(keyVersion, orgID, pathID)` derives a distinct 32-byte AES-256 key via **HKDF-SHA256** (`keyVersion` defaults to `1` for legacy records).
3. `POST /orgs/:orgSlug/rewrap` re-encrypts older `key_version` secret versions and sync targets to the active KEK version.
   - `info = "lockkeep:path:" + orgID.Hex() + ":" + pathID.Hex()`
   - A compromised ciphertext or derived key for one path does not expose sibling paths or other organizations.
3. `Sealer.SealJSON` encrypts the JSON secret map using **AES-256-GCM** with a fresh random 12-byte nonce and **Additional Authenticated Data (AAD)** binding the ciphertext to its exact location and version:
   - `aad = orgID.Hex() + "|" + pathID.Hex() + "|" + version`
   - Moving ciphertext across orgs, paths, or versions fails GCM authentication (`ErrCiphertextTampered`).

### Immutable KV Versioning & Integrity
Implemented in `lockkeep-backend/internal/org/service.go`:

- `org_secret_paths` stores the path pointer (`path`, `current_version`, `latest_version`, `key_types`, `metadata`).
- `org_secret_versions` stores immutable versioned snapshots (`version`, `ciphertext`, `nonce`, `data_hash = sha256(ciphertext)`, `destroyed`).
- Every write (`CreateSecret`, `UpdateSecret`, `CISetSecret`) creates a new version (`LatestVersion + 1`) and updates `CurrentVersion` so historical versions remain readable.

### Per-Key Classification (`secret` vs. `env`)
- Each key inside a `SecretPath` has a `KeyKind` in `key_types`:
  - `"secret"` (default): masked in the Org UI until revealed, masked with `::add-mask::` in CI pull workflows, and pushed as encrypted **GitHub Actions Secrets**.
  - `"env"`: shown unmasked with an `Env` badge in the Org UI, exported unmasked to `$GITHUB_ENV` without `::add-mask::`, and pushed as plain **GitHub Actions Variables**.

### RBAC & Audit Trail
- Access is gated by `OrgRole` permissions (`domain.Role.Has(...)`):
  - `owner` / `admin`: full org, member, project, secret, token, sync-target, and audit access.
  - `developer`: read & write secrets (`PermSecretRead`, `PermSecretWrite`).
  - `readonly`: read secrets (`PermSecretRead`).
- Every secret read, write, delete, token action, and sync run emits a structured `AuditEvent` in `org_audit_events`.

---

## 3. Organization CI & Sync Flows

### Pull-Based Runtime Injection (`lk_svc_...` Tokens)
Implemented in `lockkeep-backend/internal/org/ci.go`, `ci_handler.go`, `cmd/lockkeep-ci`, and `ci/github-action/action.yml`:

- Project managers (`PermProjectManage`) mint project-scoped `ServiceToken`s (`lk_svc_` + 32 random bytes hex). Only the **SHA-256 hash** (`token_hash`) and short `prefix` are stored in `org_service_tokens`.
- Tokens support `read` or `write` scope, optional segment-boundary `pathPrefixes`, and optional expiration, and can be revoked immediately.
- CI endpoints (`/api/orgs/v1/ci/secrets`):
  - `GET`: verifies token hash/expiry/revocation, enforces `pathPrefixes`, decrypts matching current versions, merges keys deterministically, and returns `json`, `dotenv`, `shell`, or `github-env`.
  - `PUT`: requires `write` scope, supports `merge: true` to merge keys into the next version, and triggers matching auto-sync targets.

### One-Way Push/Sync (GitHub Actions)
Implemented in `lockkeep-backend/internal/cisync/github.go`:

- A `SyncTarget` (`org_sync_targets`) stores a GitHub Fine-Grained PAT sealed at rest using `Sealer.SealJSON(org.ID, target.ID, 1, ...)`.
- On manual **Sync now** or automatic **Auto-sync** (triggered asynchronously on `CreateSecret`, `UpdateSecret`, `DeleteSecret`, and `CISetSecret`):
  1. `org-api` decrypts the target PAT and matching project secrets.
  2. For `secret` keys, it fetches the repo or environment public key from GitHub and encrypts each value using **libsodium sealed boxes** (`golang.org/x/crypto/nacl/box.SealAnonymous`) before `PUT`ting to GitHub's Secrets API.
  3. For `env` keys, it upserts plain GitHub Actions Variables (`PATCH` with `POST` fallback on `404`).
  4. If `PruneRemoved` is enabled, it deletes only keys listed in `SyncedSecretKeys` / `SyncedVarKeys` that are no longer present—never touching pre-existing GitHub secrets or variables.

---

## 4. Operational Tradeoffs & Reminders

- **Lost personal master password**: Cannot be recovered by the server. Resetting/replacing the vault cannot decrypt old `personal_vault_items`.
- **`LOCKKEEP_KEK` must be persistent**: Rotating or losing `LOCKKEEP_KEK` without re-encrypting makes all existing `org_secret_versions` and `org_sync_targets` PATs unreadable.
- **Keep `LOCKKEEP_KEK`, `JWT_SECRET`, and `JWT_REFRESH_SECRET` out of git**: Configure them via `.env` / deployment secrets only.


---

## 5. Admin Platform Privacy Boundary

- **Allowlist (`ADMIN_EMAILS`)**: `/admin/*` routes on both `personal-api` and `org-api` require an authenticated JWT whose account email is listed in `ADMIN_EMAILS` (`403 forbidden` otherwise).
- **Zero Secret Access**: Admin handlers never query `personal_vault_items`, `org_secret_paths`, `org_secret_versions`, `org_service_tokens`, or `org_sync_targets`. Even MongoDB `dbStats` explicitly omits `objects` (document counts) and returns only aggregate byte sizes (`dataSizeBytes`, `storageSizeBytes`, `indexSizeBytes`, `fsUsedBytes`, `fsTotalBytes`), `collections`, and `pingLatencyMs`.
- **Platform UI Defaults**: `GET /api/personal/v1/ui-settings` serves non-sensitive appearance defaults (`corners`, `defaultTheme`, `density`) that individual users can override locally in their browser.
