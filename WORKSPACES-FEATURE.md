# LockKeep Workspaces Feature — Documentation & Gap Analysis

> Current state: `ui/v2` branch merged with `fix/org-service-rollback-cascade` (secrets pagination + frontend formatting). This doc reflects the codebase as of commit `86cfaef` on `ui/v2`.

---

## 1. Feature Overview

Workspaces are the **multi-user/shared-secrets layer** of LockKeep. They map 1:1 to **Organizations** in the backend API.

- **Frontend term**: Workspace (user-facing)
- **Backend term**: Organization (API, database)
- **Purpose**: Team collaboration on shared secrets with RBAC, audit logging, and machine-to-machine (M2M) environment-variable injection.

---

## 2. Data Model (Frontend Types)

```typescript
// Core workspace (organization)
Workspace {
  id: string
  name: string
  slug: string
  ownerId: string
  settings: { require2FA: boolean; defaultTeamRole: string }
  createdAt, updatedAt: ISO8601
}

// Teams inside a workspace
WorkspaceTeam {
  id: string
  organizationId: string
  name: string
  slug: string
  createdAt, updatedAt: ISO8601
}

// Applications (projects) inside a workspace
WorkspaceApplication {
  id: string
  organizationId: string
  name: string
  slug: string
  description?: string
  createdBy: string
  createdAt, updatedAt: ISO8601
}

// Environments (dev/staging/prod) inside an application
WorkspaceEnvironment {
  id: string
  organizationId: string
  applicationId: string
  name: string
  slug: string
  isProtected: boolean  // prod environments flagged
  createdBy: string
  createdAt, updatedAt: ISO8601
}

// Secrets inside an environment
SharedSecretKind = "env" | "note" | "file" | "json"
WorkspaceEnvSecret {
  key: string
  kind: SharedSecretKind
  version: number
  value?: string        // plaintext (server decrypts for human API)
  createdAt, updatedAt: ISO8601
}
```

---

## 3. API Surface (Backend → Frontend Mapping)

| Frontend Function | Backend Route | Auth | RBAC |
|-------------------|---------------|------|------|
| `fetchWorkspaces()` | `GET /api/v2/organizations` | JWT | — |
| `createWorkspace()` | `POST /api/v2/organizations` | JWT | — |
| `fetchWorkspace(slug)` | `GET /api/v2/organizations/:orgSlug` | JWT | RequireOrgAccess |
| `updateWorkspace()` | `PATCH /api/v2/organizations/:orgSlug` | JWT | Owner or PermOrgManage |
| `deleteWorkspace()` | `DELETE /api/v2/organizations/:orgSlug` | JWT | Owner only |
| `fetchWorkspaceTeams()` | `GET /api/v2/organizations/:orgSlug/teams` | JWT | RequireOrgAccess |
| `createWorkspaceTeam()` | `POST /api/v2/organizations/:orgSlug/teams` | JWT | PermTeamManage |
| `fetchApplications()` | `GET /api/v2/organizations/:orgSlug/applications` | JWT | RequireOrgAccess |
| `createApplication()` | `POST /api/v2/organizations/:orgSlug/applications` | JWT | PermSecretWrite |
| `fetchEnvironments()` | `GET /api/v2/organizations/:orgSlug/applications/:appSlug/environments` | JWT | RequireOrgAccess |
| `createEnvironment()` | `POST /api/v2/organizations/:orgSlug/applications/:appSlug/environments` | JWT | PermSecretWrite |
| `fetchSecrets()` | `GET /api/v2/organizations/:orgSlug/applications/:appSlug/environments/:envSlug/secrets` | JWT | RequireOrgAccess |
| `createSecret()` | `POST /api/v2/.../secrets` | JWT | PermSecretWrite |
| `updateSecret()` | `PUT /api/v2/.../secrets/:key` | JWT | PermSecretWrite |
| `deleteSecret()` | `DELETE /api/v2/.../secrets/:key` | JWT | PermSecretWrite |
| **Paginated** | `?page=N&limit=M` | JWT | — |
| **All secrets** | `?all=true` | JWT | — |

---

## 4. Current UI Routes

```
/workspaces                    → Workspaces list + create modal
/workspaces/:slug              → Workspace detail (overview, teams, members, applications)
/workspaces/:slug/applications/:appSlug  → Application detail (secrets via ApplicationSecrets component)
```

Components:
- `Workspaces.tsx` — list + create
- `workspace.$slug.tsx` — detail, teams CRUD, owner actions (edit/delete)
- `WorkspaceApplications.tsx` — embedded in detail; applications CRUD
- `workspace.$slug.applications.$appSlug.tsx` — secrets management via `ApplicationSecrets.tsx`
- `ApplicationSecrets.tsx` — full secrets CRUD with pagination (5/page), batch import, replication from other envs

---

## 5. Implemented Features (✅ Done)

- [x] Workspace CRUD (create, read, update, delete)
- [x] Workspace list with owner badge
- [x] Team CRUD inside workspace
- [x] Application CRUD (name, slug, description)
- [x] Environment CRUD (name, slug, isProtected flag)
- [x] Secret CRUD with kinds: env, note, file, json
- [x] Secret versioning (auto-increment on update)
- [x] **Pagination** for secrets (page/limit query params, default `all=true` for compat)
- [x] **Pagination UI** (Prev/Next, "Showing X-Y of Z")
- [x] Batch secret creation (replicate from another env, import from `.env` file)
- [x] Secret reveal/hide toggle
- [x] RBAC enforcement on backend (PermSecretWrite, PermTeamManage, etc.)
- [x] Soft-delete for service accounts (`disabled_at`)
- [x] Audit logging infrastructure (domain + repo + service stubs)

---

## 6. Feature Gaps (🔴 Missing / Incomplete)

### 6.1 Members & Invitations (High Priority)
| Gap | Description |
|-----|-------------|
| **Invite members** | No UI or API to invite users to a workspace |
| **Accept invitations** | No invitation token flow |
| **Member list** | "Members & Roles" section shows only owner (hardcoded) |
| **Role assignment** | No UI to assign team roles to members |
| **Remove members** | No delete member action |

**Backend**: `MembershipRepository` + `OrganizationService` have `Create`, `FindByUserAndOrg`, `UpdateRole`, `Delete` but no invitation flow. `org_handler.go` has no `/members` routes.

### 6.2 Service Accounts / Machine Access (High Priority)
| Gap | Description |
|-----|-------------|
| **Create service account** | API exists (`POST /service-accounts`) but no UI |
| **List service accounts** | API exists, no UI |
| **Mint API key** | API exists (`POST /service-accounts/:id/api-keys`), no UI |
| **List/revoke API keys** | API exists, no UI |
| **Machine access component** | `MachineAccess.tsx` exists but is a stub — only shows info text |

**Frontend**: `MachineAccess.tsx` imported in `ApplicationSecrets.tsx` but renders placeholder.

### 6.3 Application/Environment Management Gaps
| Gap | Description |
|-----|-------------|
| **Edit application** | No PATCH handler in frontend (only create/delete) |
| **Edit environment** | No PATCH handler in frontend |
| **Delete environment** | Backend has route, frontend missing delete button in `ApplicationSecrets` |
| **Environment protection** | `isProtected` flag stored but no enforcement logic |

### 6.4 Secrets Management Gaps
| Gap | Description |
|-----|-------------|
| **Secret history/versions** | Version stored but no UI to view/restore previous versions |
| **Secret sharing link** | No "share secret" or "generate access link" feature |
| **Bulk delete** | No multi-select + bulk delete |
| **Search/filter** | No search by key, filter by kind |
| **Export .env** | Machine API exists (`/machine/secrets`) but no human-facing export |

### 6.5 Audit & Compliance
| Gap | Description |
|-----|-------------|
| **Audit log UI** | Domain + repo exist, no handler, no frontend |
| **Per-secret audit trail** | Not exposed |
| **Export audit log** | Not implemented |

### 6.6 Settings & Configuration
| Gap | Description |
|-----|-------------|
| **2FA enforcement** | `require2FA` stored, no enforcement middleware |
| **Default team role** | `defaultTeamRole` stored, not applied on member join |
| **Workspace settings page** | No dedicated settings tab |
| **Danger zone** | Only delete; no "transfer ownership", "archive workspace" |

### 6.7 Frontend Architecture Gaps
| Gap | Description |
|-----|-------------|
| **No React Query / SWR** | All data fetching is manual `useEffect` + `useState` — no caching, no deduping, no background refetch |
| **No optimistic updates** | Create/delete immediately refetch full list |
| **No form validation library** | Manual validation in each component |
| **No loading skeletons** | Spinner text only |
| **No error boundaries** | Errors caught per-component |

---

## 7. Technical Debt / Refactor Opportunities

1. **Extract API layer** — `sharedSecrets.ts` mixes applications, environments, secrets. Split into `applications.ts`, `environments.ts`, `secrets.ts`.
2. **Introduce React Query** — Replace manual fetch with `useQuery`/`useMutation` for caching, invalidation, optimistic updates.
3. **Component library** — `Nameplate`, `KindBadge`, `Field`, `DetailRow` are local to components. Move to shared UI library.
4. **Type safety** — `WorkspaceEnvSecret.value` is `string | undefined` but API always returns it. Make non-optional for list responses.
5. **Error handling** — Standardize error shapes; add `AppError` class with codes.
6. **Testing** — No integration tests for workspace flows; only unit tests for services.

---

## 8. Proposed Refactor Plan (Phased)

### Phase 1: Members & Invitations (2-3 days)
- Backend: Add `/organizations/:orgSlug/members` routes (invite, list, remove, update role)
- Backend: Implement invitation token flow (create token, email send stub, accept endpoint)
- Frontend: Members tab in workspace detail with invite modal, role selector, remove action
- Frontend: Email invitation acceptance page

### Phase 2: Service Accounts & Machine Access (2-3 days)
- Frontend: Service Accounts tab in workspace detail
- Frontend: Create service account modal
- Frontend: Mint API key modal (show raw key once, copy button)
- Frontend: List/revoke API keys table
- Frontend: Replace `MachineAccess.tsx` stub with functional component

### Phase 3: Application/Environment Polish (1-2 days)
- Frontend: Edit application modal
- Frontend: Edit environment modal
- Frontend: Delete environment button (with confirmation)
- Backend: Enforce `isProtected` (require additional confirmation for protected envs)

### Phase 4: Secrets UX Improvements (2-3 days)
- Frontend: Secret version history drawer
- Frontend: Search/filter secrets by key/kind
- Frontend: Bulk actions (multi-select + delete)
- Frontend: Export `.env` button (human-readable)

### Phase 5: Audit & Settings (1-2 days)
- Backend: Audit log handler + pagination
- Frontend: Audit log tab in workspace detail
- Frontend: Workspace settings tab (2FA toggle, default role selector)
- Backend: 2FA enforcement middleware

### Phase 6: Architecture Modernization (3-5 days)
- Introduce TanStack Query (React Query)
- Migrate all workspace data fetching to hooks
- Add optimistic updates for create/delete
- Extract shared UI components
- Add form validation with Zod
- Add error boundary + toast standardization

---

## 9. Backend Service Gaps (from PLAN-ORGANIZATIONS.md)

| Service | Status |
|---------|--------|
| `SharedSecretService` | Stub only — needs implementation |
| `KeyManagementService` | Stub only — needs KMS interface + local dev provider |
| `AuditService` | Missing — only repo exists |
| `MachineAuth` | Middleware exists, service methods need completion |

---

## 10. Paywall / Tiering Considerations (Future Branch)

When locking behind paywall, consider tiering:

| Feature | Free | Pro | Enterprise |
|---------|------|-----|------------|
| Workspaces | 1 | 5 | Unlimited |
| Team members | 3 | 25 | Unlimited |
| Service accounts | 0 | 5 | Unlimited |
| API keys per SA | 0 | 10 | Unlimited |
| Environments per app | 2 | 5 | Unlimited |
| Secrets per env | 50 | 500 | Unlimited |
| Audit log retention | 7 days | 90 days | 1 year |
| SSO/SAML | ❌ | ❌ | ✅ |
| Custom roles | ❌ | ✅ | ✅ |
| SIEM export | ❌ | ❌ | ✅ |

---

## 11. Next Steps

1. **Commit this documentation** to `refactor/workspaces-full-refactor`
2. **Start Phase 1** (Members & Invitations) — highest impact for team collaboration
3. **Track progress** in this doc with checkboxes
4. **Open PRs** per phase for review
5. **After refactor complete**, create `feature/workspaces-paywall` branch for tiering implementation