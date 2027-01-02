# LockKeep Security Audit & Hardening Report

This document summarizes the codebase security review, bug fixes, OWASP ZAP passive baseline scan results, and hardening changes implemented on branch `feat/audit-security-coverage-docs`.

## 1. Executive Summary

LockKeep's architecture separates:
- **Zero-knowledge Personal Vault** (`personal-api` + `apps/personal` + `apps/personal-extension`): client-side Argon2id KDF and AES-256-GCM encryption (`@lockkeep/core`), with ciphertext-only storage on the server.
- **Organization Secret Manager** (`org-api` + `apps/org` + `lockkeep-ci`): server-sealed AES-256-GCM envelopes (`internal/seal`), role-based access control (`owner`, `admin`, `developer`, `readonly`), OIDC workload identity federation, and audit logging.
- **Privacy-Preserving Admin Console** (`apps/admin`): runtime CPU/memory, HTTP counters, and aggregate MongoDB storage sizes only (`ADMIN_EMAILS` allowlist) — zero visibility into secret payloads or per-user counts.

## 2. Vulnerabilities & Bugs Remediated

### Backend (`lockkeep-backend`)
1. **AES-GCM Nonce Length Panic (`internal/crypto/secrets.go`)**:
   - *Risk*: `gcm.Open` panics if `len(nonce) != gcm.NonceSize()` when supplied malformed ciphertext.
   - *Fix*: Validate `len(nonce) != gcm.NonceSize()` before `gcm.Open` and return `ErrCiphertextTampered`.
2. **Seal KeyRing Fallback Version (`internal/seal/seal.go`)**:
   - *Risk*: `NewRing` fallback could select a `currentVersion` higher than available keys; custom `itoa` duplicated stdlib.
   - *Fix*: Enforce valid key fallback selection and replace custom `itoa` with `strconv.Itoa`.
3. **HTTP Security Headers & Rate Limiter Memory Growth (`internal/httpapi/middleware.go`)**:
   - *Risk*: Missing `Content-Security-Policy` and `Permissions-Policy` on API responses; unbounded `clients` map in `RateLimit()` could allow memory exhaustion under IP churn.
   - *Fix*: Added `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Permissions-Policy`, and conditional `Strict-Transport-Security` in `SecurityHeaders()`; capped `RateLimit()` `clients` map at `maxClients = 10000`.
4. **CORS Preflight & Wildcard Handling (`internal/httpapi/httpapi.go`)**:
   - *Risk*: Empty origin prefix matching `*` and permissive preflight behavior for disallowed origins.
   - *Fix*: Fixed prefix matching and explicitly return `403` for disallowed CORS preflights.
5. **Trusted Proxies Configuration (`internal/server/server.go`)**:
   - *Risk*: Gin's default `SetTrustedProxies` trusts all proxies, allowing `X-Forwarded-For` spoofing of rate-limit client IPs.
   - *Fix*: Default `r.SetTrustedProxies(nil)` and make trusted proxies explicitly configurable via `TRUSTED_PROXIES`.
6. **Refresh Cookie Scope & Logout Rate Limiting (`internal/personal/handler.go`, `cmd/personal-api/main.go`)**:
   - *Risk*: `lk_refresh` cookie lacked strict path scoping and production `Secure` enforcement; `POST /auth/logout` lacked rate limiting.
   - *Fix*: Scoped `lk_refresh` path to `/api/personal/v1/auth`, enforced `Secure` when `LOCKKEEP_ENV=production`, and applied `authRateLimit` to `POST /auth/logout`.
7. **Timing Side-Channel, Password Bounds, KDF Bounds & Vault Rotation (`internal/personal/service.go`)**:
   - *Risk*: Missing dummy bcrypt check when `account == nil` in `Login`; bcrypt silently truncates >72-byte passwords; unvalidated `AvatarURL` schemes; unbounded Argon2id KDF parameters; incomplete `RotateVault` item coverage check.
   - *Fix*: Added dummy `bcrypt.CompareHashAndPassword` on missing account, rejected >72-byte passwords, validated `https://`/`http://` `AvatarURL` schemes, enforced Argon2id KDF bounds (`validKDF`), and enforced strict 1:1 `seen` coverage in `RotateVault`.
8. **Org Path Traversal, Audit Logging & Invite Decline (`internal/org/service.go`)**:
   - *Risk*: `CreateSecret` paths containing `..` or `//`; `DiffSecretVersions` lacked audit event; `DeclineInvite` allowed declining open link invites (`inv.Email == ""`).
   - *Fix*: Rejected `..` and `//` in `CreateSecret`, added `"secret.diff"` audit event, and rejected `DeclineInvite` on open invites with `ErrForbidden`.
9. **CI Sync Lock Leak & Stale Target State (`internal/org/ci.go`)**:
   - *Risk*: `syncLocks[target.ID]` leaked on `DeleteSyncTarget`; `executeSyncTarget` used pre-lock `SyncTarget` state.
   - *Fix*: Delete `syncLocks[target.ID]` on deletion and reload `SyncTarget` after `mu.Lock()`.
10. **OIDC JWKS Refresh DoS & JWT Algorithm Pinning (`internal/org/oidc.go`)**:
    - *Risk*: Unknown `kid` could trigger unbounded JWKS fetches; JWT parsing lacked explicit `WithExpirationRequired()`, `WithValidMethods(...)`, and `FindOIDCPolicyByID` validation in `validateEphemeralOIDCToken`.
    - *Fix*: Added a 30s JWKS unknown-`kid` cooldown, pinned valid signing algorithms, required `exp`, and verified policy existence.
11. **CI CLI Buffer & Key Name Validation (`lockkeep-backend/cmd/lockkeep-ci/main.go`, `ci/github-action/action.yml`, `.github/workflows/ci.yml`)**:
    - *Risk*: Default 64 KiB scanner limit on `.env` parsing; unvalidated CI key names in `cmdGitHubEnv`; multiline `$GITHUB_ENV` values dropping trailing newlines; default workflow permissions.
    - *Fix*: Increased scanner buffer to 1 MiB, enforced `validCIKeyName`, preserved trailing newlines in `action.yml`, and set `permissions: contents: read` in `.github/workflows/ci.yml`.

### Frontend & Browser Extension
12. **Corrupt Item Guard (`apps/personal/src/vault.tsx`)**: Guarded `corrupt` vault items in `toggleFavorite` and `toggleArchive` to avoid overwriting undecryptable payloads.
13. **Import Type Allowlist (`packages/core/src/portability.ts`)**: Whitelisted `VaultItemType` values in `parseImportJSON`.
14. **Untrusted Event & Frame Guards (`apps/personal-extension/entrypoints/content.ts`, `background.ts`)**: Enforced `e.isTrusted` on `keydown`/`handleTrigger` and `frameId === 0` + `sender.url` checks in background message handlers.
15. **API URL Transport Enforcement (`apps/personal-extension/lib/api.ts`, `entrypoints/popup/App.tsx`)**: Restricted `setConfiguredApiUrl` to `https://` (or `http://localhost` / `http://127.0.0.1` for local dev) with visible UI error feedback.
16. **Frontend Security Headers (`apps/personal/vercel.json`, `apps/org/vercel.json`, `apps/admin/vercel.json`)**: Added `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and `Content-Security-Policy` headers based on OWASP ZAP baseline findings.

## 3. OWASP ZAP Passive Baseline Scan Summary

| Target | PASS | WARN | FAIL | Notes |
| --- | ---: | ---: | ---: | --- |
| `personal-api` (`:8000/healthz`) | 62 | 0 | 0 | Clean passive baseline |
| `org-api` (`:8001/healthz`) | 62 | 0 | 0 | Clean passive baseline |
| `personal` built web (`:5183`) | 56 | 6 | 0 | Remediated via `apps/personal/vercel.json` |
| `org` built web (`:5184`) | 57 | 5 | 0 | Remediated via `apps/org/vercel.json` |

See [OWASP_ZAP_GUIDE.md](file:///home/biteater0/develop/projects/lockkeep/docs/OWASP_ZAP_GUIDE.md) for full details and reproducible Docker commands.
