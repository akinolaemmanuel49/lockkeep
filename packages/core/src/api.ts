import type {
  Account,
  AuditEvent,
  AuditFilter,
  AuditPage,
  AuthResult,
  CreatedOrgInvite,
  CreatedServiceToken,
  KDFParams,
  KeyKind,
  MFAEnableResult,
  MFASetupResult,
  MeResult,
  Member,
  OIDCTrustPolicy,
  OrgInvite,
  OrgRole,
  OrgSummary,
  Organization,
  PendingInvite,
  PlatformUISettings,
  Profile,
  Project,
  ResourceMetrics,
  RewrapResult,
  Secret,
  SecretDiff,
  SecretPath,
  SecretVersionInfo,
  SecretView,
  ServiceToken,
  SyncResult,
  SyncTarget,
  TokenScope,
  VaultItem,
  VaultItemInput,
} from "./types";

// ─── Tokens ────────────────────────────────────────────────────────────────

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export interface TokensAdapter {
  get(): Tokens | null;
  set(tokens: Tokens | null): void;
}

export function memoryTokens(): TokensAdapter {
  let current: Tokens | null = null;
  return {
    get() {
      return current;
    },
    set(tokens) {
      current = tokens;
    },
  };
}

export function localStorageTokens(
  key = "lockkeep.tokens",
): TokensAdapter {
  return {
    get() {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<Tokens>;
        if (!parsed.accessToken || !parsed.refreshToken) return null;
        return {
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
        };
      } catch {
        return null;
      }
    },
    set(tokens) {
      if (!tokens) {
        localStorage.removeItem(key);
        return;
      }
      localStorage.setItem(key, JSON.stringify(tokens));
    },
  };
}

// ─── Errors ────────────────────────────────────────────────────────────────

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }

  get isNetwork(): boolean {
    return this.status === 0;
  }
}

// ─── Transport ─────────────────────────────────────────────────────────────

export interface ClientOptions {
  baseUrl: string;
  tokens: TokensAdapter;
  fetchImpl?: typeof fetch;
  credentials?: RequestCredentials;
}

type Init = Omit<RequestInit, "body"> & { body?: unknown };

export class HttpClient {
  protected readonly baseUrl: string;
  readonly tokens: TokensAdapter;
  private readonly fetchImpl: typeof fetch;
  private readonly credentials?: RequestCredentials;
  private refreshHandler: (() => Promise<void>) | null = null;
  private refreshing: Promise<void> | null = null;

  constructor(opts: ClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.tokens = opts.tokens;
    this.fetchImpl = opts.fetchImpl ?? fetch.bind(globalThis);
    this.credentials = opts.credentials;
  }

  setRefreshHandler(handler: () => Promise<void>): void {
    this.refreshHandler = handler;
  }

  /** raw performs a single attempt and never triggers a refresh. */
  protected async raw<T>(path: string, init: Init = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    if (init.body !== undefined && !(init.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    const tokens = this.tokens.get();
    if (tokens?.accessToken) {
      headers.set("Authorization", `Bearer ${tokens.accessToken}`);
    }

    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        credentials: init.credentials ?? this.credentials,
        headers,
        body:
          init.body === undefined || init.body instanceof FormData
            ? (init.body as BodyInit | undefined)
            : JSON.stringify(init.body),
      });
    } catch (err) {
      throw new ApiError(
        0,
        "network_error",
        err instanceof Error ? err.message : "Network request failed",
      );
    }

    if (res.status === 204) return undefined as T;

    const text = await res.text();
    const payload = text ? safeJSON(text) : null;
    if (!res.ok) {
      const body = payload as { code?: string; message?: string } | null;
      throw new ApiError(
        res.status,
        body?.code ?? "request_failed",
        body?.message ?? `Request failed (${res.status})`,
      );
    }
    return payload as T;
  }

  protected async request<T>(path: string, init: Init = {}): Promise<T> {
    try {
      return await this.raw<T>(path, init);
    } catch (err) {
      const canRefresh =
        err instanceof ApiError &&
        err.status === 401 &&
        this.refreshHandler !== null &&
        !path.includes("/auth/refresh");
      if (!canRefresh) throw err;
      await this.ensureRefreshed();
      return this.raw<T>(path, init);
    }
  }

  /** Ensure only one refresh is in flight for concurrent 401s. */
  protected async ensureRefreshed(): Promise<void> {
    if (!this.refreshHandler) throw new ApiError(401, "unauthorized", "Session expired");
    if (!this.refreshing) {
      this.refreshing = this.refreshHandler()
        .catch((err) => {
          this.tokens.set(null);
          throw err;
        })
        .finally(() => {
          this.refreshing = null;
        });
    }
    await this.refreshing;
  }
}

function safeJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ─── Personal product client ───────────────────────────────────────────────

export class PersonalClient extends HttpClient {
  constructor(opts: ClientOptions) {
    super(opts);
    this.setRefreshHandler(() => this.refreshSession());
  }

  private applyAuth(res: AuthResult): AuthResult {
    if (res.access_token) {
      this.tokens.set({
        accessToken: res.access_token,
        refreshToken: res.refresh_token ?? "",
      });
    }
    return res;
  }

  async register(input: {
    email: string;
    password: string;
    displayName: string;
  }): Promise<AuthResult> {
    const res = await this.raw<AuthResult>("/auth/register", {
      method: "POST",
      body: input,
    });
    return this.applyAuth(res);
  }

  async login(input: { email: string; password: string }): Promise<AuthResult> {
    const res = await this.raw<AuthResult>("/auth/login", {
      method: "POST",
      body: input,
    });
    if (!res.mfa_required) {
      this.applyAuth(res);
    }
    return res;
  }

  async loginMfa(input: { mfa_token: string; code: string }): Promise<AuthResult> {
    const res = await this.raw<AuthResult>("/auth/login/mfa", {
      method: "POST",
      body: input,
    });
    return this.applyAuth(res);
  }

  async refreshSession(): Promise<void> {
    const tokens = this.tokens.get();
    const res = await this.raw<AuthResult>("/auth/refresh", {
      method: "POST",
      body: tokens?.refreshToken ? { refresh_token: tokens.refreshToken } : {},
    });
    this.applyAuth(res);
  }

  async logout(): Promise<void> {
    const tokens = this.tokens.get();
    try {
      await this.raw("/auth/logout", {
        method: "POST",
        body: tokens?.refreshToken ? { refresh_token: tokens.refreshToken } : {},
      });
    } catch {
      // Clear local tokens even if server logout fails.
    } finally {
      this.tokens.set(null);
    }
  }

  setupMfa(): Promise<MFASetupResult> {
    return this.request("/me/mfa/setup", { method: "POST" });
  }

  enableMfa(code: string): Promise<MFAEnableResult> {
    return this.request("/me/mfa/enable", { method: "POST", body: { code } });
  }

  disableMfa(input: { password: string; code: string }): Promise<{ ok: boolean }> {
    return this.request("/me/mfa/disable", { method: "POST", body: input });
  }

  async regenerateRecoveryCodes(input: {
    password: string;
    code: string;
  }): Promise<string[]> {
    const res = await this.request<{ recoveryCodes: string[] }>(
      "/me/mfa/recovery-codes",
      { method: "POST", body: input },
    );
    return res.recoveryCodes;
  }

  cryptoPolicy(): Promise<{
    version: number;
    kdfParams: KDFParams;
  }> {
    return this.raw("/crypto-policy");
  }

  me(): Promise<MeResult> {
    return this.request("/me");
  }

  updateMe(input: {
    displayName?: string;
    avatarUrl?: string;
  }): Promise<{ profile: Profile }> {
    return this.request("/me", { method: "PATCH", body: input });
  }

  changePassword(input: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ ok: boolean }> {
    return this.request("/me/password", { method: "POST", body: input });
  }

  getKDF(): Promise<KDFParams> {
    return this.request("/me/vault/kdf");
  }

  setupVault(input: {
    verificationHash: string;
    kdfParams: KDFParams;
    reset?: boolean;
  }): Promise<{ ok: boolean }> {
    return this.request("/me/vault/setup", { method: "POST", body: input });
  }

  rotateVault(input: {
    currentVerificationHash: string;
    newVerificationHash: string;
    kdfParams: KDFParams;
    items: Array<{ id: string; secret: Secret }>;
  }): Promise<{ ok: boolean }> {
    return this.request("/me/vault/rotate", { method: "POST", body: input });
  }

  verifyVault(verificationHash: string): Promise<{
    success: boolean;
    items: VaultItem[];
  }> {
    return this.request("/me/vault/verify", {
      method: "POST",
      body: { verificationHash },
    });
  }

  async listItems(): Promise<VaultItem[]> {
    const res = await this.request<{ items: VaultItem[] }>("/me/vault/items");
    return res.items;
  }

  async createItem(input: VaultItemInput): Promise<VaultItem> {
    const res = await this.request<{ item: VaultItem }>("/me/vault/items", {
      method: "POST",
      body: input,
    });
    return res.item;
  }

  async getItem(id: string): Promise<VaultItem> {
    const res = await this.request<{ item: VaultItem }>(
      `/me/vault/items/${id}`,
    );
    return res.item;
  }

  async updateItem(id: string, input: VaultItemInput): Promise<VaultItem> {
    const res = await this.request<{ item: VaultItem }>(
      `/me/vault/items/${id}`,
      { method: "PUT", body: input },
    );
    return res.item;
  }

  deleteItem(id: string): Promise<void> {
    return this.request(`/me/vault/items/${id}`, { method: "DELETE" });
  }

  getUISettings(): Promise<PlatformUISettings> {
    return this.raw("/ui-settings");
  }

  getAdminMetrics(): Promise<ResourceMetrics> {
    return this.request("/admin/metrics");
  }

  getAdminUISettings(): Promise<PlatformUISettings> {
    return this.request("/admin/ui-settings");
  }

  updateAdminUISettings(input: {
    corners: "rounded" | "sharp";
    defaultTheme: "system" | "light" | "dark";
    density: "comfortable" | "compact";
  }): Promise<PlatformUISettings> {
    return this.request("/admin/ui-settings", { method: "PUT", body: input });
  }
}

// ─── Organization product client ───────────────────────────────────────────

export class OrgClient extends HttpClient {
  async listOrgs(): Promise<OrgSummary[]> {
    const res = await this.request<{ organizations: OrgSummary[] }>("/orgs");
    return res.organizations;
  }

  createOrg(input: { name: string; slug?: string }): Promise<OrgSummary> {
    return this.request("/orgs", { method: "POST", body: input });
  }

  getOrg(slug: string): Promise<OrgSummary> {
    return this.request(`/orgs/${encodeURIComponent(slug)}`);
  }

  updateOrg(
    slug: string,
    input: { name?: string; slug?: string },
  ): Promise<Organization> {
    return this.request(`/orgs/${encodeURIComponent(slug)}`, {
      method: "PATCH",
      body: input,
    });
  }

  deleteOrg(slug: string): Promise<void> {
    return this.request(`/orgs/${encodeURIComponent(slug)}`, {
      method: "DELETE",
    });
  }

  async listMembers(slug: string): Promise<Member[]> {
    const res = await this.request<{ members: Member[] }>(
      `/orgs/${encodeURIComponent(slug)}/members`,
    );
    return res.members;
  }

  addMember(
    slug: string,
    input: { email: string; role: OrgRole },
  ): Promise<Member> {
    return this.request(`/orgs/${encodeURIComponent(slug)}/members`, {
      method: "POST",
      body: input,
    });
  }

  updateMember(slug: string, profileId: string, role: OrgRole): Promise<void> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/members/${profileId}`,
      { method: "PATCH", body: { role } },
    );
  }

  removeMember(slug: string, profileId: string): Promise<void> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/members/${profileId}`,
      { method: "DELETE" },
    );
  }

  async listProjects(slug: string): Promise<Project[]> {
    const res = await this.request<{ projects: Project[] }>(
      `/orgs/${encodeURIComponent(slug)}/projects`,
    );
    return res.projects;
  }

  createProject(
    slug: string,
    input: { name: string; slug?: string; description?: string },
  ): Promise<Project> {
    return this.request(`/orgs/${encodeURIComponent(slug)}/projects`, {
      method: "POST",
      body: input,
    });
  }

  getProject(slug: string, projectSlug: string): Promise<Project> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}`,
    );
  }

  updateProject(
    slug: string,
    projectSlug: string,
    input: { name?: string; description?: string },
  ): Promise<Project> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}`,
      { method: "PATCH", body: input },
    );
  }

  deleteProject(slug: string, projectSlug: string): Promise<void> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}`,
      { method: "DELETE" },
    );
  }

  async listSecrets(
    slug: string,
    projectSlug: string,
    prefix?: string,
  ): Promise<SecretPath[]> {
    const query = prefix ? `?prefix=${encodeURIComponent(prefix)}` : "";
    const res = await this.request<{ secrets: SecretPath[] }>(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/secrets${query}`,
    );
    return res.secrets;
  }

  createSecret(
    slug: string,
    projectSlug: string,
    input: {
      path: string;
      data: Record<string, unknown>;
      keyTypes?: Record<string, KeyKind>;
      metadata?: Record<string, unknown>;
    },
  ): Promise<SecretView> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/secrets`,
      { method: "POST", body: input },
    );
  }

  getSecret(
    slug: string,
    projectSlug: string,
    pathId: string,
    version?: number,
  ): Promise<SecretView> {
    const query = version ? `?version=${version}` : "";
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/secrets/${pathId}${query}`,
    );
  }

  updateSecret(
    slug: string,
    projectSlug: string,
    pathId: string,
    input: {
      data: Record<string, unknown>;
      keyTypes?: Record<string, KeyKind>;
      metadata?: Record<string, unknown>;
    },
  ): Promise<SecretView> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/secrets/${pathId}`,
      { method: "PUT", body: input },
    );
  }

  deleteSecret(
    slug: string,
    projectSlug: string,
    pathId: string,
  ): Promise<void> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/secrets/${pathId}`,
      { method: "DELETE" },
    );
  }

  async listVersions(
    slug: string,
    projectSlug: string,
    pathId: string,
  ): Promise<SecretVersionInfo[]> {
    const res = await this.request<{ versions: SecretVersionInfo[] }>(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/secrets/${pathId}/versions`,
    );
    return res.versions;
  }

  rollbackSecret(
    slug: string,
    projectSlug: string,
    pathId: string,
    version: number,
  ): Promise<SecretView> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/secrets/${pathId}/rollback`,
      { method: "POST", body: { version } },
    );
  }

  destroySecretVersion(
    slug: string,
    projectSlug: string,
    pathId: string,
    version: number,
  ): Promise<{ ok: boolean }> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/secrets/${pathId}/versions/${version}/destroy`,
      { method: "POST" },
    );
  }

  diffSecretVersions(
    slug: string,
    projectSlug: string,
    pathId: string,
    from: number,
    to: number,
  ): Promise<SecretDiff> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/secrets/${pathId}/diff?from=${from}&to=${to}`,
    );
  }

  async listAudit(slug: string, limit = 100): Promise<AuditEvent[]> {
    const page = await this.listAuditPage(slug, { limit });
    return page.events;
  }

  listAuditPage(slug: string, filter: AuditFilter = {}): Promise<AuditPage> {
    const params = new URLSearchParams();
    if (filter.limit) params.set("limit", String(filter.limit));
    if (filter.offset) params.set("offset", String(filter.offset));
    if (filter.action) params.set("action", filter.action);
    if (filter.resourceType) params.set("resourceType", filter.resourceType);
    if (filter.actorProfileId) params.set("actorProfileId", filter.actorProfileId);
    if (filter.from) params.set("from", filter.from);
    if (filter.to) params.set("to", filter.to);
    const qs = params.toString();
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/audit${qs ? `?${qs}` : ""}`,
    );
  }

  async listInvites(slug: string): Promise<OrgInvite[]> {
    const res = await this.request<{ invites: OrgInvite[] }>(
      `/orgs/${encodeURIComponent(slug)}/invites`,
    );
    return res.invites;
  }

  createInvite(
    slug: string,
    input: { email?: string; role: OrgRole; expiresInDays?: number },
  ): Promise<CreatedOrgInvite> {
    return this.request(`/orgs/${encodeURIComponent(slug)}/invites`, {
      method: "POST",
      body: input,
    });
  }

  revokeInvite(slug: string, inviteId: string): Promise<void> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/invites/${inviteId}`,
      { method: "DELETE" },
    );
  }

  async listPendingInvites(): Promise<PendingInvite[]> {
    const res = await this.request<{ invites: PendingInvite[] }>(
      "/invites/pending",
    );
    return res.invites;
  }

  acceptInvite(token: string): Promise<OrgSummary> {
    return this.request(`/invites/${encodeURIComponent(token)}/accept`, {
      method: "POST",
    });
  }

  declineInvite(token: string): Promise<void> {
    return this.request(`/invites/${encodeURIComponent(token)}/decline`, {
      method: "POST",
    });
  }

  transferOwnership(slug: string, profileId: string): Promise<{ ok: boolean }> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/transfer-ownership`,
      { method: "POST", body: { profileId } },
    );
  }

  rewrapOrgSecrets(slug: string): Promise<RewrapResult> {
    return this.request(`/orgs/${encodeURIComponent(slug)}/rewrap`, {
      method: "POST",
    });
  }

  async listOIDCPolicies(
    slug: string,
    projectSlug: string,
  ): Promise<OIDCTrustPolicy[]> {
    const res = await this.request<{ policies: OIDCTrustPolicy[] }>(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/oidc-policies`,
    );
    return res.policies;
  }

  createOIDCPolicy(
    slug: string,
    projectSlug: string,
    input: {
      name: string;
      issuer?: string;
      audience?: string;
      repository: string;
      refPattern?: string;
      environment?: string;
      scope?: TokenScope;
      pathPrefixes?: string[];
      maxTtlSeconds?: number;
    },
  ): Promise<OIDCTrustPolicy> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/oidc-policies`,
      { method: "POST", body: input },
    );
  }

  deleteOIDCPolicy(
    slug: string,
    projectSlug: string,
    policyId: string,
  ): Promise<void> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/oidc-policies/${policyId}`,
      { method: "DELETE" },
    );
  }

  async listServiceTokens(
    slug: string,
    projectSlug: string,
  ): Promise<ServiceToken[]> {
    const res = await this.request<{ tokens: ServiceToken[] }>(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/tokens`,
    );
    return res.tokens;
  }

  createServiceToken(
    slug: string,
    projectSlug: string,
    input: {
      name: string;
      scope?: TokenScope;
      pathPrefixes?: string[];
      expiresInDays?: number;
    },
  ): Promise<CreatedServiceToken> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/tokens`,
      { method: "POST", body: input },
    );
  }

  revokeServiceToken(
    slug: string,
    projectSlug: string,
    tokenId: string,
  ): Promise<void> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/tokens/${tokenId}`,
      { method: "DELETE" },
    );
  }

  async listSyncTargets(
    slug: string,
    projectSlug: string,
  ): Promise<SyncTarget[]> {
    const res = await this.request<{ targets: SyncTarget[] }>(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/sync-targets`,
    );
    return res.targets;
  }

  createSyncTarget(
    slug: string,
    projectSlug: string,
    input: {
      name: string;
      provider?: string;
      pathPrefix?: string;
      repo: string;
      environment?: string;
      token: string;
      autoSync?: boolean;
      pruneRemoved?: boolean;
    },
  ): Promise<SyncTarget> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/sync-targets`,
      { method: "POST", body: input },
    );
  }

  updateSyncTarget(
    slug: string,
    projectSlug: string,
    targetId: string,
    input: {
      name?: string;
      pathPrefix?: string;
      repo?: string;
      environment?: string;
      token?: string;
      autoSync?: boolean;
      pruneRemoved?: boolean;
    },
  ): Promise<SyncTarget> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/sync-targets/${targetId}`,
      { method: "PATCH", body: input },
    );
  }

  deleteSyncTarget(
    slug: string,
    projectSlug: string,
    targetId: string,
  ): Promise<void> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/sync-targets/${targetId}`,
      { method: "DELETE" },
    );
  }

  runSyncTarget(
    slug: string,
    projectSlug: string,
    targetId: string,
  ): Promise<SyncResult> {
    return this.request(
      `/orgs/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectSlug)}/sync-targets/${targetId}/sync`,
      { method: "POST" },
    );
  }

  getAdminMetrics(): Promise<ResourceMetrics> {
    return this.request("/admin/metrics");
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong. Please try again.";
}

export interface Clients {
  personal: PersonalClient;
  org: OrgClient;
}

export function createClients(opts: {
  personalUrl: string;
  orgUrl: string;
  tokens?: TokensAdapter;
  fetchImpl?: typeof fetch;
  credentials?: RequestCredentials;
}): Clients {
  const tokens = opts.tokens ?? localStorageTokens();
  const personal = new PersonalClient({
    baseUrl: opts.personalUrl,
    tokens,
    fetchImpl: opts.fetchImpl,
    credentials: opts.credentials,
  });
  const org = new OrgClient({
    baseUrl: opts.orgUrl,
    tokens,
    fetchImpl: opts.fetchImpl,
    credentials: opts.credentials,
  });
  org.setRefreshHandler(() => personal.refreshSession());
  return { personal, org };
}

export type { Account, AuthResult, Member, MeResult, Organization, Project };
