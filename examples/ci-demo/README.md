# LockKeep CI Demo App

A zero-dependency Node.js demo app for testing every part of LockKeep's organization CI workflow:

1. **Pull-based injection** via `lockkeep-ci` (`export`, `run`, `github-env`)
2. **Pull-based GitHub Action** via [`ci/github-action`](../../ci/github-action/action.yml)
3. **One-way GitHub Actions Push/Sync** from the LockKeep Org web app
4. **CI write-back** via `lockkeep-ci set --merge`

---

## Expected Environment Variables & Secrets

| Key | Kind | Required | Default | Purpose |
|---|---|---|---|---|
| `APP_ENV` | `env` | Yes | — | Plain environment name (e.g. `staging`, `production`) |
| `PORT` | `env` | No | `4010` | HTTP server port |
| `FEATURE_FLAG_BETA` | `env` | No | `false` | Plain feature toggle |
| `RELEASE_SHA` | `env` | No | `dev` | Release SHA (can be updated from CI via `set --merge`) |
| `DATABASE_URL` | `secret` | Yes | — | Secret connection string (only SHA-256 prefix & length are shown) |
| `API_SIGNING_KEY` | `secret` | Yes | — | Secret signing key (only SHA-256 prefix & length are shown) |

Raw secret values are **never** printed to stdout or returned by HTTP endpoints; [config.mjs](./config.mjs) replaces them with `{ present, length, sha256Prefix }`.

---

## 1. Prerequisites

Start the LockKeep backend and web apps, and build the CI CLI:

```bash
make start
make build-ci-cli
```

- Org web app: `http://localhost:5174`
- Org API: `http://localhost:8001/api/orgs/v1`

---

## 2. Create the Sample Secret Path in LockKeep

1. Open the Org web app (`http://localhost:5174`) and create or open a project (for example, `demo-app`).
2. Click **New secret**, set **Path** to `prod/ci-demo`, and add these fields with their **Key kind**:

| Key | Example Value | Kind |
|---|---|---|
| `APP_ENV` | `production` | `Env var` |
| `FEATURE_FLAG_BETA` | `true` | `Env var` |
| `RELEASE_SHA` | `initial` | `Env var` |
| `DATABASE_URL` | `postgres://app:supersecret@db.internal:5432/prod` | `Secret` |
| `API_SIGNING_KEY` | `lk_signing_super_secret_key` | `Secret` |

3. Save the secret path. Notice in the detail view that `Env` keys are readable inline while `Secret` keys stay masked until revealed.

---

## 3. Test Pull-Based Injection Locally (`lockkeep-ci`)

1. In your project, switch to the **CI & Sync** tab.
2. Under **Service Tokens (Pull / CLI)**, click **New token**:
   - Name: `ci-demo-local`
   - Scope: `Read` (or `Read & Write` if you also want to test `set`)
   - Path prefixes: `prod/ci-demo`
3. Copy the generated `lk_svc_...` token and export it in your shell:

```bash
export LOCKKEEP_API_URL=http://localhost:8001/api/orgs/v1
export LOCKKEEP_TOKEN=lk_svc_...
export LOCKKEEP_PREFIX=prod/ci-demo
```

### Run the automated simulation script

```bash
./examples/ci-demo/scripts/simulate-ci.sh
```

This tests:
- `lockkeep-ci export --format dotenv`
- `lockkeep-ci run -- node examples/ci-demo/server.mjs --check`
- `lockkeep-ci github-env` (verifying `::add-mask::` is emitted only for `secret` keys, while both `env` and `secret` keys are written to `$GITHUB_ENV`)

To also test CI write-back (requires a `write`-scoped token):

```bash
./examples/ci-demo/scripts/simulate-ci.sh --write-path prod/ci-demo
```

### Run the HTTP server with injected secrets

```bash
./lockkeep-backend/lockkeep-ci run --prefix prod/ci-demo -- node examples/ci-demo/server.mjs
```

Then inspect the running server:

```bash
curl -s http://localhost:4010/health
curl -s http://localhost:4010/config
```

You should see plain env vars (`APP_ENV`, `FEATURE_FLAG_BETA`, `RELEASE_SHA`) and redacted secret fingerprints (`present: true`, `length`, `sha256Prefix`) with zero raw secrets exposed.

---

## 4. Test Pull & Push in GitHub Actions

A complete reference workflow is in [workflow.github-actions.yml](./workflow.github-actions.yml).

### Option A: Pull at job runtime (`./ci/github-action`)
1. Expose your `org-api` URL to the runner (e.g. repository variable `LOCKKEEP_ORG_API_URL`).
2. Add your `lk_svc_...` token as a GitHub Actions secret `LOCKKEEP_SERVICE_TOKEN`.
3. Copy [workflow.github-actions.yml](./workflow.github-actions.yml) into `.github/workflows/ci-demo.yml` and trigger `pull-at-runtime`.
   - `APP_ENV`, `FEATURE_FLAG_BETA`, and `RELEASE_SHA` are exported to `$GITHUB_ENV`.
   - `DATABASE_URL` and `API_SIGNING_KEY` receive `::add-mask::` before being exported to `$GITHUB_ENV`.

### Option B: Push/Sync from LockKeep to GitHub Actions
1. Create a GitHub **Fine-Grained Personal Access Token** scoped to the target repository with:
   - **Secrets**: Read and write
   - **Variables**: Read and write
   - **Environments** (if syncing to an environment like `production`): Read and write
2. In LockKeep's **CI & Sync** tab, click **Add GitHub target**:
   - Repository: `owner/repo`
   - Environment: optional (e.g. `production`, or blank for repo-level)
   - Path prefix: `prod/ci-demo`
   - Optional toggles:
     - **Auto-sync on secret updates**: automatically re-pushes whenever `prod/ci-demo` changes in LockKeep or via `lockkeep-ci set`.
     - **Delete removed keys from GitHub**: only deletes keys that LockKeep previously synced; pre-existing GitHub secrets/vars are never touched.
3. Click **Sync now**. In GitHub → *Settings → Secrets and variables → Actions*:
   - `DATABASE_URL` and `API_SIGNING_KEY` appear under **Secrets**.
   - `APP_ENV`, `FEATURE_FLAG_BETA`, and `RELEASE_SHA` appear under **Variables**.

---

## 5. Run Standalone Unit Tests

Run the demo app's own zero-dependency tests at any time:

```bash
npm --prefix examples/ci-demo test
# or:
node --test examples/ci-demo/test.mjs
```

---

## Troubleshooting

- **`Configuration check failed. Missing required keys: ...`**: Make sure `prod/ci-demo` contains `APP_ENV`, `DATABASE_URL`, and `API_SIGNING_KEY`, or that your token's `pathPrefixes` includes `prod/ci-demo`.
- **`HTTP 403` on `lockkeep-ci set`**: Ensure the service token was created with `write` scope (`Read & Write`).
- **`github ... failed (403/404)` on Sync**: Confirm the Fine-Grained PAT has `Secrets: Read & write` and `Variables: Read & write` on the exact `owner/repo` (and that the GitHub environment exists if an environment name is configured).
