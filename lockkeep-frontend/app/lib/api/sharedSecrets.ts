import { config } from "~/config";
import type {
  CreateApplicationInput,
  CreateEnvironmentInput,
  CreateSecretInput,
  UpdateSecretInput,
  WorkspaceApplication,
  WorkspaceEnvironment,
  WorkspaceEnvSecret,
} from "~/types";
import { authFetch } from "./core";

const orgBase = (slug: string) =>
  `${config.LOCKKEEP_API_URI}/workspaces/${encodeURIComponent(slug)}`;

const appBase = (workspaceSlug: string, appSlug: string) =>
  `${orgBase(workspaceSlug)}/applications/${encodeURIComponent(appSlug)}`;

const envBase = (workspaceSlug: string, appSlug: string, envSlug: string) =>
  `${appBase(workspaceSlug, appSlug)}/environments/${encodeURIComponent(envSlug)}`;

async function asError(res: Response, fallback: string): Promise<Error> {
  try {
    const body = await res.json();
    return new Error(body.error || fallback);
  } catch {
    return new Error(fallback);
  }
}

// ─── Applications ────────────────────────────────────────────────

export async function fetchApplications(
  slug: string,
): Promise<WorkspaceApplication[]> {
  const res = await authFetch(`${orgBase(slug)}/applications`, {
    method: "GET",
  });
  if (!res.ok) throw await asError(res, "Failed to fetch applications");
  const data = await res.json();
  return data.applications ?? [];
}

export async function createApplication(
  slug: string,
  input: CreateApplicationInput,
): Promise<WorkspaceApplication> {
  const res = await authFetch(`${orgBase(slug)}/applications`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await asError(res, "Failed to create application");
  const data = await res.json();
  return data.application;
}

export async function fetchApplication(
  workspaceSlug: string,
  appSlug: string,
): Promise<WorkspaceApplication> {
  const res = await authFetch(`${appBase(workspaceSlug, appSlug)}`, {
    method: "GET",
  });
  if (!res.ok) throw await asError(res, "Failed to fetch application");
  const data = await res.json();
  return data.application;
}

export async function deleteApplication(
  workspaceSlug: string,
  appSlug: string,
): Promise<void> {
  const res = await authFetch(`${appBase(workspaceSlug, appSlug)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw await asError(res, "Failed to delete application");
}

// ─── Environments ────────────────────────────────────────────────

export async function fetchEnvironments(
  workspaceSlug: string,
  appSlug: string,
): Promise<WorkspaceEnvironment[]> {
  const res = await authFetch(`${appBase(workspaceSlug, appSlug)}/environments`, {
    method: "GET",
  });
  if (!res.ok) throw await asError(res, "Failed to fetch environments");
  const data = await res.json();
  return data.environments ?? [];
}

export async function createEnvironment(
  workspaceSlug: string,
  appSlug: string,
  input: CreateEnvironmentInput,
): Promise<WorkspaceEnvironment> {
  const res = await authFetch(`${appBase(workspaceSlug, appSlug)}/environments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await asError(res, "Failed to create environment");
  const data = await res.json();
  return data.environment;
}

export async function deleteEnvironment(
  workspaceSlug: string,
  appSlug: string,
  envSlug: string,
): Promise<void> {
  const res = await authFetch(`${envBase(workspaceSlug, appSlug, envSlug)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw await asError(res, "Failed to delete environment");
}

// ─── Secrets ─────────────────────────────────────────────────────

export interface SecretsPaginationMeta {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
  hasMore: boolean;
}

export interface SecretsListResponse {
  secrets: WorkspaceEnvSecret[];
  meta?: SecretsPaginationMeta;
}

export async function fetchSecrets(
  workspaceSlug: string,
  appSlug: string,
  envSlug: string,
  options: { page?: number; limit?: number; all?: boolean } = {},
): Promise<SecretsListResponse> {
  const params = new URLSearchParams();
  if (options.all) {
    params.set("all", "true");
  } else if (options.page !== undefined || options.limit !== undefined) {
    if (options.page !== undefined) params.set("page", String(options.page));
    if (options.limit !== undefined) params.set("limit", String(options.limit));
  }
  const query = params.toString();
  const res = await authFetch(
    `${envBase(workspaceSlug, appSlug, envSlug)}/secrets${query ? `?${query}` : ""}`,
    { method: "GET" },
  );
  if (!res.ok) throw await asError(res, "Failed to fetch secrets");
  const data = await res.json();
  return { secrets: data.secrets ?? [], meta: data.meta };
}

export async function fetchAllSecrets(
  workspaceSlug: string,
  appSlug: string,
  envSlug: string,
): Promise<WorkspaceEnvSecret[]> {
  const res = await fetchSecrets(workspaceSlug, appSlug, envSlug, { all: true });
  return res.secrets;
}

export async function createSecret(
  workspaceSlug: string,
  appSlug: string,
  envSlug: string,
  input: CreateSecretInput,
): Promise<WorkspaceEnvSecret> {
  const res = await authFetch(`${envBase(workspaceSlug, appSlug, envSlug)}/secrets`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await asError(res, "Failed to save secret");
  const data = await res.json();
  return data.secret;
}

export async function updateSecret(
  workspaceSlug: string,
  appSlug: string,
  envSlug: string,
  key: string,
  input: UpdateSecretInput,
): Promise<WorkspaceEnvSecret> {
  const res = await authFetch(
    `${envBase(workspaceSlug, appSlug, envSlug)}/secrets/${encodeURIComponent(key)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) throw await asError(res, "Failed to save secret");
  const data = await res.json();
  return data.secret;
}

export async function deleteSecret(
  workspaceSlug: string,
  appSlug: string,
  envSlug: string,
  key: string,
): Promise<void> {
  const res = await authFetch(
    `${envBase(workspaceSlug, appSlug, envSlug)}/secrets/${encodeURIComponent(key)}`,
    { method: "DELETE" },
  );
  if (!res.ok) throw await asError(res, "Failed to delete secret");
}
