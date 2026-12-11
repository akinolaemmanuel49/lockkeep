# LockKeep Backend

Go services and CLI for LockKeep. The module builds three binaries from one
codebase:

- `personal-api` — accounts, profiles, and zero-knowledge personal vault items.
- `org-api` — organizations, membership roles, projects, versioned shared
  secrets, CI service tokens, and GitHub Actions sync.
- `lockkeep-ci` — standalone CLI to export, inject, mask, and update org CI
  env vars and secrets.

Both services validate the same JWT access tokens. `personal-api` issues token
pairs; `org-api` only verifies them.

## Requirements

- Go 1.25+
- MongoDB

## Layout

```
├── cmd/
│   ├── personal-api/        Personal vault service entrypoint
│   ├── org-api/             Organization service entrypoint
│   └── lockkeep-ci/         CI/CD CLI entrypoint
├── internal/
│   ├── auth/                JWT token pairs and validation
│   ├── cisync/              External CI push/sync providers (GitHub Actions)
│   ├── config/              Environment configuration
│   ├── crypto/              HKDF and AES-256-GCM helpers
│   ├── domain/              Accounts, profiles, vault items, orgs, secrets
│   ├── httpapi/             Shared auth middleware and request helpers
│   ├── infrastructure/      MongoDB connection and collection wrappers
│   ├── org/                 Organization service and HTTP handlers
│   ├── personal/            Personal vault service and HTTP handlers
│   ├── seal/                Per-org and per-path key derivation and sealing
│   ├── server/              Gin router and CORS middleware
│   └── store/               MongoDB persistence and indexes
├── Dockerfile               Parameterized build for either service
└── go.mod
```

## Configuration

| Variable | Purpose |
|---|---|
| `PORT` | Listen port (default `8000`) |
| `MONGODB_URI` | MongoDB connection string |
| `ALLOWED_ORIGINS` | Comma-separated CORS allowlist; `chrome-extension://*` and `moz-extension://*` prefixes are supported |
| `JWT_SECRET` | Access-token signing key (≥32 characters) |
| `JWT_REFRESH_SECRET` | Refresh-token signing key, independent of `JWT_SECRET` |
| `LOCKKEEP_KEK` | Server-side key material for organization secret encryption |

`LOCKKEEP_KEK` is required by `org-api` in any real deployment. If it is empty,
the service generates a random per-process key and logs a warning, which makes
shared secrets unreadable after a restart.

## Running locally

```bash
cp .env.example .env
go mod download
go run ./cmd/personal-api
```

In a second terminal, expose the org service on another port:

```bash
PORT=8001 go run ./cmd/org-api
```

Both processes share the same MongoDB database and JWT secrets.

## Routes

### Personal — `/api/personal/v1`

Public routes:

- `POST /auth/register`
- `POST /auth/login`
- `POST /auth/refresh`
- `GET /crypto-policy`

Authenticated routes:

- `GET /me`, `PATCH /me`, `POST /me/password`
- `GET /me/vault/kdf`, `POST /me/vault/setup`, `POST /me/vault/verify`
- `GET|POST /me/vault/items`
- `GET|PUT|DELETE /me/vault/items/:itemID`

### Organizations — `/api/orgs/v1`

User management routes require a JWT bearer token:

- `GET|POST /orgs`
- `GET|PATCH|DELETE /orgs/:orgSlug`
- `GET|POST /orgs/:orgSlug/members`
- `PATCH|DELETE /orgs/:orgSlug/members/:profileID`
- `GET|POST /orgs/:orgSlug/projects`
- `GET|PATCH|DELETE /orgs/:orgSlug/projects/:projectSlug`
- `GET|POST /orgs/:orgSlug/projects/:projectSlug/secrets`
- `GET|PUT|DELETE /orgs/:orgSlug/projects/:projectSlug/secrets/:pathID`
- `GET /orgs/:orgSlug/projects/:projectSlug/secrets/:pathID/versions`
- `GET|POST /orgs/:orgSlug/projects/:projectSlug/tokens`
- `DELETE /orgs/:orgSlug/projects/:projectSlug/tokens/:tokenID`
- `GET|POST /orgs/:orgSlug/projects/:projectSlug/sync-targets`
- `PATCH|DELETE /orgs/:orgSlug/projects/:projectSlug/sync-targets/:targetID`
- `POST /orgs/:orgSlug/projects/:projectSlug/sync-targets/:targetID/sync`
- `GET /orgs/:orgSlug/audit`

CI runtime routes require a project service token (`Authorization: Bearer lk_svc_...`):

- `GET /ci/secrets` (supports `?prefix=&format=json|dotenv|shell|github-env`)
- `PUT /ci/secrets` (requires `write` scope)

Both services expose `GET /healthz`.

## Data model

| Collection | Contents |
|---|---|
| `accounts` | Email, bcrypt password hash, verification/status |
| `profiles` | Display identity, one per account |
| `personal_vaults` | KDF parameters and verifier hash |
| `personal_vault_items` | Encrypted personal vault items |
| `organizations` | Organization identity and owner profile |
| `org_memberships` | Profile → organization role |
| `org_projects` | Projects within an organization |
| `org_secret_paths` | Secret path metadata, per-key `key_types`, and current version |
| `org_secret_versions` | Sealed secret values, one document per version |
| `org_service_tokens` | SHA-256-hashed CI service tokens, scopes, and path prefixes |
| `org_sync_targets` | External CI sync configuration and sealed provider PATs |
| `org_audit_events` | Organization audit trail |

## Cryptography

- Personal vault keys are derived in the client with Argon2id. The backend only
  stores the KDF parameters, the salt, and a verifier hash.
- Organization keys use HKDF-SHA256 over `LOCKKEEP_KEK`, scoped by organization
  ID and then by secret path ID (or sync target ID).
- Secret values and sync target credentials are sealed with AES-256-GCM, with
  associated data binding each ciphertext to its organization, path/target, and
  version.
- CI service tokens (`lk_svc_...`) are stored only as SHA-256 hashes.
- Syncing `secret` keys to GitHub Actions encrypts values client-side with the
  repo/environment public key using NaCl sealed boxes (`box.SealAnonymous`).

See [../docs/SECRETS-ARCHITECTURE.md](../docs/SECRETS-ARCHITECTURE.md) for a
full breakdown of both trust models.

## Docker

Build either service from the same Dockerfile:

```bash
docker build --build-arg SERVICE=personal-api -t lockkeep/personal-api .
docker build --build-arg SERVICE=org-api -t lockkeep/org-api .
```

Both images listen on `8000`; the Compose file maps the org container to host
port `8001`.

## Quality checks

```bash
go build ./...
go vet ./...
go test ./...
```
