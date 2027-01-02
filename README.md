# LockKeep

LockKeep is a self-hosted secrets manager with two products that share one
cryptographic core:

- **Personal** — a zero-knowledge password and credential vault, available as a
  web app and a Manifest V3 browser extension with autofill and save prompts.
- **Organizations** — a shared vault for teams, with role-based access,
  projects, HashiCorp-KV-style versioned secret paths, and an audit trail.

The personal vault is encrypted end-to-end in the browser: the server stores
ciphertext and never receives the master password. Shared organization secrets
are encrypted at rest with a server-managed key so every authorized member can
read the current version.

---

## Repository layout

```
.
├── apps/
│   ├── personal/            React web app for the personal vault
│   ├── personal-extension/  WXT + React MV3 browser extension
│   ├── org/                 React web app for organizations
│   ├── admin/               React web app for privacy-preserving metrics & UI defaults
│   ├── mobile-personal/     Expo React Native app for the personal vault
│   └── mobile-org/          Expo React Native app for organizations
├── ci/
│   └── github-action/       Composite GitHub Action to pull CI secrets
├── docs/
│   └── SECRETS-ARCHITECTURE.md  Crypto & secret handling reference
├── examples/
│   └── ci-demo/             Zero-dependency demo app & CI test harness
├── packages/
│   ├── core/                Shared types, crypto, and API clients
│   └── ui/                  Design tokens, icons, and React primitives
├── lockkeep-backend/        Go services (personal-api, org-api, lockkeep-ci)
└── infra/                   Docker Compose deployment
```

The repository is an npm workspace: `packages/*` and `apps/*` are installed and
built together from the root.

---

## Architecture

```
                    ┌──────────────────────┐
  Personal web ────▶│     personal-api     │──┐
  Extension ──────▶│ accounts, profiles,  │  │
                    │ zero-knowledge vault │  │
                    └──────────────────────┘  │
                                              ├──▶ MongoDB
                    ┌──────────────────────┐  │
  Organizations ──▶│       org-api        │──┘
                    │ orgs, roles,         │
                    │ projects, secrets    │
                    └──────────────────────┘
```

`personal-api` issues access and refresh tokens. `org-api` validates the same
access tokens but owns its own routes, schema, and deployable. Both services are
built from the same Go module and share the MongoDB connection layer.

### Personal vault

- Accounts hold credentials; each account has exactly one profile (display
  identity and vault owner).
- A 64-byte key is derived client-side with Argon2id from the master password
  and server-stored salt/parameters. The first half is the AES-256-GCM vault
  key; the second half is hashed into the verifier the server stores.
- Vault items keep a non-sensitive `name`, `type`, and `metadata` in the clear
  so lists and extension matching work without unlocking. Everything else lives
  in an encrypted `secret` payload.
- Supported item types: login, payment card, secure note, identity, API key,
  and SSH key.
- Web and extension share the same crypto and API clients from
  `packages/core`.
- The extension supports inline Shadow DOM autofill on login forms (including
  2-step logins) and persists the unlocked session in RAM-only
  `browser.storage.session` with a 30-minute rolling TTL.

### Organizations

- Organization → projects → secret paths. Paths are versioned; every write
  appends a new version and old versions stay retrievable.
- Keys inside a secret path can be marked as `secret` (masked, default) or `env`
  (plain environment variable).
- Memberships link a profile to an organization with one of four roles:
  `owner`, `admin`, `developer`, or `readonly`.
- Organization keys are derived from `LOCKKEEP_KEK` with HKDF-SHA256, then
  scoped per organization and per secret path. Secret values are sealed with
  AES-256-GCM using the path key.
- CI/CD workflows support both **pull-based runtime injection** (project-scoped
  `lk_svc_...` service tokens, `lockkeep-ci` CLI, and `ci/github-action` with
  automatic `::add-mask::` on `secret` keys) and **one-way push/sync** to GitHub
  Actions repositories/environments (manual or auto-sync, opt-in pruning).
- All membership, project, secret, service token, sync target, and CI export/write
  actions write an audit event.

See [docs/SECRETS-ARCHITECTURE.md](docs/SECRETS-ARCHITECTURE.md) for full
cryptographic details and [examples/ci-demo/README.md](examples/ci-demo/README.md)
for an end-to-end CI walkthrough.

---

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Go 1.25, Gin |
| Database | MongoDB |
| Personal web | React 19, TypeScript, Vite |
| Organization web | React 19, TypeScript, Vite |
| Extension | WXT, Manifest V3, React |
| Shared UI | Hand-rolled design system on plain CSS |
| Crypto | Argon2id, AES-256-GCM, HKDF-SHA256, NaCl sealed boxes (`nacl/box`) |
| Auth | Email + password, JWT access/refresh tokens |

---

## Getting started

### Prerequisites

- Go 1.25+
- Node.js 20+ and npm
- A local MongoDB instance or replica set

### Install

```bash
npm install
```

### Configure the backend

Copy `lockkeep-backend/.env.example` to `lockkeep-backend/.env` and set at
minimum:

```env
PORT=8000
MONGODB_URI=mongodb://localhost:27017/lockkeep
ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174,http://lockkeep.localhost,chrome-extension://*
JWT_SECRET=replace-with-at-least-32-random-characters
JWT_REFRESH_SECRET=replace-with-a-different-secret
LOCKKEEP_KEK=replace-with-32-random-hex-bytes
```

Generate a stable wrapping key with `openssl rand -hex 32`. Keep it safe:
changing or losing `LOCKKEEP_KEK` makes existing organization secret versions
unreadable.

### Run the services

```bash
cd lockkeep-backend
go run ./cmd/personal-api   # http://localhost:8000
go run ./cmd/org-api        # http://localhost:8001
```

Both processes read the same `.env`. Run them in separate terminals, or set
`PORT=8001` for the org service.

### Run the apps

```bash
npm run dev:personal    # http://localhost:5173
npm run dev:org         # http://localhost:5174
npm run dev:admin       # http://localhost:5175
npm run dev:extension   # WXT dev build for the browser extension
```

The apps default to `http://localhost:8000/api/personal/v1` and
`http://localhost:8001/api/orgs/v1`. Override these with
`VITE_PERSONAL_API_URL`, `VITE_ORG_API_URL`, `VITE_PERSONAL_APP_URL`, and
`VITE_ORG_APP_URL` (see `apps/personal/.env.example` and `apps/org/.env.example`).

---

## Environment variables

| Variable | Service | Purpose |
|---|---|---|
| `APP_ENV` | both | `development` (default) or `production` (enforces non-default JWT secrets & KEK) |
| `PORT` | both | Listen port (default `8000`) |
| `MONGODB_URI` | both | MongoDB connection string |
| `ALLOWED_ORIGINS` | both | Comma-separated CORS allowlist; supports `chrome-extension://*` and `moz-extension://*` prefixes |
| `JWT_SECRET` | both | Access-token signing key (≥32 characters) |
| `JWT_REFRESH_SECRET` | both | Refresh-token signing key, independent of `JWT_SECRET` |
| `TOTP_ENCRYPTION_KEY` | `personal-api` | Optional key for encrypting account 2FA TOTP secrets |
| `LOCKKEEP_KEK` | `org-api` | Server-side key material for organization secret encryption (v1) |
| `LOCKKEEP_KEKS` | `org-api` | Optional comma-separated versioned KEK ring (`1:<k1>,2:<k2>`) for rotation |
| `LOCKKEEP_KEK_VERSION` | `org-api` | Active KEK version to use for new writes |
| `OIDC_JWKS_URL` | `org-api` | JWKS endpoint for GitHub Actions OIDC verification |
| `ADMIN_EMAILS` | both | Comma-separated email allowlist for `/admin/*` endpoints |

If `LOCKKEEP_KEK` is empty, `org-api` generates an ephemeral key and logs a
warning; restarting the service then makes existing shared secrets unreadable.
Always set it outside local experimentation.

---

## API overview

### `personal-api` — `/api/personal/v1`

| Method | Path | Description |
|---|---|---|
| `POST` | `/auth/register` | Create an account and profile |
| `POST` | `/auth/login` | Issue a token pair (or MFA challenge if 2FA enabled) |
| `POST` | `/auth/login/mfa` | Complete 2FA login with TOTP or recovery code |
| `POST` | `/auth/refresh` | Rotate the access & refresh token pair |
| `POST` | `/auth/logout` | Revoke the active refresh session and clear cookie |
| `GET` | `/crypto-policy` | Current KDF parameters |
| `GET` | `/ui-settings` | Public platform UI defaults (corners, theme, density) |
| `GET` | `/admin/metrics` | Privacy-preserving runtime/HTTP/storage telemetry (`ADMIN_EMAILS` only) |
| `GET/PUT` | `/admin/ui-settings` | Read or update platform UI defaults (`ADMIN_EMAILS` only) |
| `GET` | `/me` | Account, profile, and vault summary |
| `PATCH` | `/me` | Update the display name |
| `POST` | `/me/password` | Change the account password (revokes active sessions) |
| `POST` | `/me/mfa/setup` | Generate TOTP 2FA secret & provisioning URI |
| `POST` | `/me/mfa/enable` | Verify TOTP code, enable 2FA, return 8 recovery codes |
| `POST` | `/me/mfa/disable` | Disable 2FA (requires password + code) |
| `POST` | `/me/mfa/recovery-codes` | Regenerate 8 single-use recovery codes |
| `GET` | `/me/vault/kdf` | Vault KDF parameters |
| `POST` | `/me/vault/setup` | Store KDF parameters and verifier |
| `POST` | `/me/vault/rotate` | Rotate master password and re-encrypted items |
| `POST` | `/me/vault/verify` | Verify the master password |
| `GET` | `/me/vault/items` | List item metadata |
| `POST` | `/me/vault/items` | Create an item |
| `GET` | `/me/vault/items/:itemID` | Read an item |
| `PUT` | `/me/vault/items/:itemID` | Update an item |
| `DELETE` | `/me/vault/items/:itemID` | Delete an item |

### `org-api` — `/api/orgs/v1`

User management routes require a JWT bearer token; CI routes accept a
project-scoped service token (`Authorization: Bearer lk_svc_...`).

| Method | Path | Description |
|---|---|---|
| `GET` | `/orgs` | List the caller's organizations |
| `POST` | `/orgs` | Create an organization |
| `GET/PATCH/DELETE` | `/orgs/:orgSlug` | Read, update, or delete an organization |
| `GET/POST` | `/orgs/:orgSlug/members` | List or add members |
| `PATCH/DELETE` | `/orgs/:orgSlug/members/:profileID` | Change a role or remove a member |
| `GET/POST` | `/orgs/:orgSlug/projects` | List or create projects |
| `GET/PATCH/DELETE` | `/orgs/:orgSlug/projects/:projectSlug` | Read, update, or delete a project |
| `GET/POST` | `/orgs/:orgSlug/projects/:projectSlug/secrets` | List or create secret paths |
| `GET/PUT/DELETE` | `/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID` | Read, update, or delete a secret path |
| `GET` | `/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID/versions` | List version history |
| `POST` | `/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID/rollback` | Roll back to a historical version |
| `POST` | `/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID/versions/:version/destroy` | Permanently destroy a non-current version |
| `GET` | `/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID/diff` | Diff two secret versions |
| `GET/POST` | `/orgs/:orgSlug/invites` | List or create shareable organization invites |
| `DELETE` | `/orgs/:orgSlug/invites/:inviteID` | Revoke an invitation |
| `GET` | `/invites/pending` | List pending invitations for the caller's email |
| `POST` | `/invites/:token/accept` | Accept an invitation |
| `POST` | `/invites/:token/decline` | Decline an invitation |
| `POST` | `/orgs/:orgSlug/transfer-ownership` | Transfer organization ownership (owner-only) |
| `POST` | `/orgs/:orgSlug/rewrap` | Re-wrap older KEK versions to active KEK |
| `GET/POST` | `/orgs/:orgSlug/projects/:projectSlug/oidc-policies` | List or create GitHub OIDC trust policies |
| `DELETE` | `/orgs/:orgSlug/projects/:projectSlug/oidc-policies/:policyID` | Delete an OIDC trust policy |
| `POST` | `/ci/oidc/exchange` | Exchange a GitHub OIDC JWT for an ephemeral CI token |
| `GET/POST` | `/orgs/:orgSlug/projects/:projectSlug/tokens` | List or mint CI service tokens |
| `DELETE` | `/orgs/:orgSlug/projects/:projectSlug/tokens/:tokenID` | Revoke a CI service token |
| `GET/POST` | `/orgs/:orgSlug/projects/:projectSlug/sync-targets` | List or create CI sync targets |
| `PATCH/DELETE` | `/orgs/:orgSlug/projects/:projectSlug/sync-targets/:targetID` | Update or delete a sync target |
| `POST` | `/orgs/:orgSlug/projects/:projectSlug/sync-targets/:targetID/sync` | Run a sync target immediately |
| `GET` | `/ci/secrets` | Export project env vars & secrets (`json`, `dotenv`, `shell`, `github-env`) |
| `PUT` | `/ci/secrets` | Create or update secrets from CI (`write` token required) |
| `GET` | `/orgs/:orgSlug/audit` | Read audit events |
| `GET` | `/admin/metrics` | Privacy-preserving runtime/HTTP/storage telemetry (`ADMIN_EMAILS` only) |

---

## Security model

- Personal vault plaintext never leaves the browser. The server stores KDF
  parameters, a verifier hash, and AES-GCM ciphertext.
- Access tokens are short-lived (5 minutes); refresh tokens last 7 days. The
  refresh endpoint lives on `personal-api`; the org client delegates refresh to
  it.
- Organization secret values are encrypted with per-organization,
  per-path keys derived from `LOCKKEEP_KEK`. The plaintext key is never written
  to MongoDB.
- Role checks run on every organization route. Owners cannot be removed or
  reassigned through the member endpoints.
- Audit events record who changed what, without secret values.

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev:personal` | Run the personal web app |
| `npm run dev:org` | Run the organization web app |
| `npm run dev:admin` | Run the platform admin web app |
| `npm run dev:extension` | Run the extension in dev mode |
| `npm run build:personal` | Build the personal web app |
| `npm run build:org` | Build the organization web app |
| `npm run build:admin` | Build the platform admin web app |
| `npm run build:extension` | Build the extension |
| `npm run typecheck` | Type-check every npm workspace |
| `npm test` | Run `@lockkeep/core` Vitest unit tests |
| `cd lockkeep-backend && go test -race ./...` | Run backend race-checked tests |

### Make targets

The root `Makefile` wraps the common workflows. Run `make help` for the full
list.

| Command | Description |
|---|---|
| `make env` | Create `lockkeep-backend/.env` from the example if missing |
| `make install` | Install npm and Go dependencies |
| `make start-personal-api` | Start only the personal API |
| `make start-org-api` | Start only the organizations API |
| `make start-personal` | Start only the personal web app |
| `make start-org` | Start only the organizations web app |
| `make start-admin` | Start only the platform admin web app |
| `make start-backend` | Start both APIs together |
| `make start` | Start both APIs and both web apps |
| `make start-all` | Start everything, including the extension |
| `make test` | Run Go tests and type-check every npm workspace |
| `make test-auth` | Run one Go test package |
| `make check` | Format check, `go vet`, and all tests |
| `make build` | Build all Go packages, apps, and the extension |
| `make build-ci-cli` | Build the `lockkeep-ci` CLI binary |
| `make clean` | Remove build artifacts |

Ports can be overridden: `make start PERSONAL_API_PORT=9000 ORG_API_PORT=9001`.

---

## Deployment

`infra/docker-compose.yml` runs `mongo:7`, `personal-api` (port `8000`), and `org-api` (port `8001`) on an internal `lockkeep-net` network with healthchecks and non-root containers. Copy `.env.example` to `.env` at the repository root and set `JWT_SECRET`, `JWT_REFRESH_SECRET`, and `LOCKKEEP_KEK`, then run:

```bash
docker compose -f infra/docker-compose.yml up -d --build
```

The Compose file includes Traefik labels for `api.lockkeep.localhost`. Point the web apps at the matching public URLs when building for production.

---

## Mobile Apps (Expo React Native)

Two standalone Expo apps share `@lockkeep/core` with the web apps and extension:

- **`apps/mobile-personal` (`@lockkeep/mobile-personal`)**: Zero-knowledge Personal Vault with client-side Argon2id + AES-256-GCM (`@noble/ciphers` SubtleCrypto shim), `expo-secure-store` token & biometric key storage, `expo-local-authentication` unlock, password generator, and vault health checks.
- **`apps/mobile-org` (`@lockkeep/mobile-org`)**: LockKeep Organizations with org switching, projects, environments, versioned secret history & rollback, member list & invites, audit log, and optional biometric app-lock.

```bash
# Start Expo dev servers
npm run dev:mobile-personal
npm run dev:mobile-org
```

Both apps include `eas.json` (`development`, `preview`, `production` profiles) for EAS Build.
