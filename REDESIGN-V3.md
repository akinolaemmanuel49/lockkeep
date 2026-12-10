# LockKeep v3 — two products, one account

LockKeep v3 splits the old “workspaces” monolith into two products that share an
account system but nothing else:

| | **LockKeep Personal** | **LockKeep for Organizations** |
|---|---|---|
| Shape | Browser extension + web vault | HashiCorp-KV-style shared vault |
| Secrets | Zero-knowledge, encrypted on the client | Server-managed, versioned, audited |
| Top level | Profile → personal vault → items | Organization → project → secret path |
| Roles | None (single owner) | owner / admin / developer / readonly per organization |
| Accent | Indigo `#5b5bd6` | Violet `#7c3aed` |

An **Account** is the authentication principal (email, password, MFA, OAuth).
A **Profile** is the public identity (display name, avatar) and owns product
data. They are 1:1 today, but keeping them separate means credentials never
leak into org membership, audit, or shared-vault documents.

## Repository layout

```
apps/
  personal/            Personal web vault (React + Vite)
  personal-extension/  MV3 browser extension (WXT + React)
  org/                 Organizations web app (React + Vite)
packages/
  core/                Shared types, crypto, API clients
  ui/                  Design tokens, components, icons, theme, toasts
lockkeep-backend/
  cmd/personal-api/    Personal service entrypoint
  cmd/org-api/         Organizations service entrypoint
  cmd/migrate-v3/      Legacy → v3 migration
  internal/v3/         v3 domain, store, auth, seal, HTTP handlers
infra/
  docker-compose.v3.yml
```

The legacy `lockkeep-frontend` and v1/v2 backend handlers are left untouched
while the redesign is validated.

## Data model (MongoDB)

| Collection | Purpose |
|---|---|
| `accounts` | Email, password hash, verification, status |
| `profiles` | Account ID, display name, avatar |
| `personal_vaults` | KDF params + verification hash per profile |
| `personal_vault_items` | Opaque client ciphertext + clear listing metadata |
| `organizations` | Name, slug, tier, creator profile |
| `org_memberships` | Profile ↔ organization with one role |
| `org_projects` | Organization projects (grouping for secret paths) |
| `org_secret_paths` | Current pointer + path metadata |
| `org_secret_versions` | Immutable versioned ciphertext + data hash |
| `org_audit_events` | Who did what, when, to which resource |

Personal vault items keep `name` and a small `metadata` object (`url`,
`username`) in clear so lists and the extension can match them to sites. The
password/notes/fields live in `secret`, encrypted client-side; the server never
has the master password or the item plaintext.

Shared secrets are sealed server-side per organization and per path:

```
orgKey  = HKDF(master, "lockkeep:v3:org:<orgID>")
pathKey = HKDF(master, "lockkeep:v3:path:<orgID>:<pathID>")
AAD     = "<orgID>|<pathID>|<version>"
```

The deployment master key is `LOCKKEEP_KEK`. Losing or rotating it makes
existing shared secret versions unreadable, so set it once and back it up.

## API surface

Both services expose `GET /healthz`, use the same JWT secrets, and accept
`Authorization: Bearer <access token>`. Access tokens last 5 minutes; refresh
tokens last 7 days and are only issued by `personal-api`.

### Personal — `/api/personal/v1`

```
POST   /auth/register
POST   /auth/login
POST   /auth/refresh
GET    /crypto-policy

GET    /me
PATCH  /me
POST   /me/password

GET    /me/vault/kdf
POST   /me/vault/setup
POST   /me/vault/verify

GET    /me/vault/items
POST   /me/vault/items
GET    /me/vault/items/:itemID
PUT    /me/vault/items/:itemID
DELETE /me/vault/items/:itemID
```

### Organizations — `/api/orgs/v1`

```
GET    /orgs
POST   /orgs
GET    /orgs/:orgSlug
PATCH  /orgs/:orgSlug
DELETE /orgs/:orgSlug

GET    /orgs/:orgSlug/members
POST   /orgs/:orgSlug/members
PATCH  /orgs/:orgSlug/members/:profileID
DELETE /orgs/:orgSlug/members/:profileID

GET    /orgs/:orgSlug/projects
POST   /orgs/:orgSlug/projects
GET    /orgs/:orgSlug/projects/:projectSlug
PATCH  /orgs/:orgSlug/projects/:projectSlug
DELETE /orgs/:orgSlug/projects/:projectSlug

GET    /orgs/:orgSlug/projects/:projectSlug/secrets
POST   /orgs/:orgSlug/projects/:projectSlug/secrets
GET    /orgs/:orgSlug/projects/:projectSlug/secrets/:pathID
PUT    /orgs/:orgSlug/projects/:projectSlug/secrets/:pathID
DELETE /orgs/:orgSlug/projects/:projectSlug/secrets/:pathID
GET    /orgs/:orgSlug/projects/:projectSlug/secrets/:pathID/versions

GET    /orgs/:orgSlug/audit
```

Roles map to permissions in `internal/v3/domain`:

| Role | Read org | Manage org | Manage members | Manage projects | Read secrets | Write secrets | Delete secrets |
|---|---|---|---|---|---|---|---|
| owner | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| admin | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| developer | ✓ | | | | ✓ | ✓ | |
| readonly | ✓ | | | | ✓ | | |

## Local development

Prerequisites: Node 20+, npm 10+, Go 1.25+, MongoDB.

```bash
# 1. Install workspaces
npm install

# 2. Backend (two terminals)
cd lockkeep-backend
go run ./cmd/personal-api        # http://localhost:8000
PORT=8001 go run ./cmd/org-api   # http://localhost:8001

# 3. Frontends
npm run dev:personal             # http://localhost:5173
npm run dev:org                  # http://localhost:5174
```

Both services read `.env` from `lockkeep-backend/`:

```ini
MONGODB_URI=mongodb://localhost:27017/lockkeep
JWT_SECRET=change-me-min-32-characters-long
JWT_REFRESH_SECRET=different-change-me
LOCKKEEP_KEK=change-me-and-keep-it
ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174,chrome-extension://*,moz-extension://*
```

### Frontend environment

| App | Variable | Default |
|---|---|---|
| Personal web | `VITE_PERSONAL_API_URL` | `http://localhost:8000/api/personal/v1` |
| Personal web | `VITE_ORG_APP_URL` | `http://localhost:5174` |
| Organizations | `VITE_PERSONAL_API_URL` | `http://localhost:8000/api/personal/v1` |
| Organizations | `VITE_ORG_API_URL` | `http://localhost:8001/api/orgs/v1` |
| Organizations | `VITE_PERSONAL_APP_URL` | `http://localhost:5173` |
| Extension | `WXT_PERSONAL_API_URL` | `http://localhost:8000/api/personal/v1` |
| Extension | `WXT_PERSONAL_APP_URL` | `http://localhost:5173` |

## Browser extension

The extension is a Manifest V3 build on WXT. It talks to `personal-api` only
and uses the same zero-knowledge vault as the web app.

```bash
npm run build:extension          # -> apps/personal-extension/.output/chrome-mv3
npm run dev:extension            # WXT dev server with reload
```

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select `apps/personal-extension/.output/chrome-mv3`.
3. Sign in with your account, then unlock with your master password.

The popup lists logins, prioritises items whose `url` matches the active tab,
fills fields on request, and offers to save credentials captured on form
submit. Tokens are stored in extension storage; captured logins sit in a
session-scoped queue until saved or dismissed.

## Tests and checks

```bash
npm run typecheck                # all workspaces
npm run build:personal
npm run build:org
npm run build:extension

cd lockkeep-backend
go build ./...
go vet ./internal/v3/...
go test ./internal/v3/...
```

## Deploying the two services

`lockkeep-backend/Dockerfile.v3` builds either entrypoint:

```bash
cd lockkeep-backend
docker build -f Dockerfile.v3 --build-arg SERVICE=personal-api -t lockkeep/personal-api .
docker build -f Dockerfile.v3 --build-arg SERVICE=org-api      -t lockkeep/org-api .
```

`infra/docker-compose.v3.yml` runs both on the existing `lockkeep-network`,
mapping 8000 → personal and 8001 → org. Put both behind the same JWT secrets
and point the web apps at their public URLs.

## Migrating legacy data

`cmd/migrate-v3` copies the old schema into v3 collections in place:

- `users` + `identities` → `accounts`, `profiles`
- user vault metadata + `vault` items → `personal_vaults`, `personal_vault_items`
- `workspaces` + `memberships` → `organizations`, `org_memberships`
- `applications` → `org_projects`
- `environments` + `env_secrets` → `org_secret_paths`, `org_secret_versions`
- `audit_events` → `org_audit_events`

```bash
cd lockkeep-backend
go run ./cmd/migrate-v3 -dry-run     # report only
go run ./cmd/migrate-v3              # write
go run ./cmd/migrate-v3 -skip-secrets
```

Environment secrets are decrypted with the legacy per-environment DEK
(unwrapped with `LOCKKEEP_KEK`) and re-encrypted with the v3 per-organization,
per-path key. If `LOCKKEEP_KEK` is empty, secret migration is skipped with a
warning; rerun with the production key. The tool upserts by legacy `_id`, so
reruns are safe and idempotent.

Personal vault payloads stay opaque: the migration copies their ciphertext and
normalizes the clear metadata keys (`siteUrl` → `url`, `identifier` →
`username`, and so on). The v3 clients keep the legacy scrypt cost convention
(`N = memory × 1024`) and fall back to single-value fields when an old item
decrypts to a plain string rather than a v3 JSON fields object, so existing
vaults remain readable. Item records from the pre-v2 seed shape, which have no
`secret` document, are counted as `vault_items_legacy_v1` and left untouched.

## Design system

`packages/ui` holds the shared neutral SaaS design system: light/dark tokens,
Indigo for Personal and Violet for Organizations, and the component primitives
used by all three clients. `data-product="personal|org"` on the document root
selects the accent. Both web apps and the popup consume the same tokens so the
products feel related without looking identical.
