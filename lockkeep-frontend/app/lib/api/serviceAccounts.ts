import { config } from "~/config";
import type {
  ApiKeyRecord,
  ApiKeyScope,
  MintedApiKey,
  ServiceAccount,
} from "~/types";
import { authFetch } from "./core";

const orgBase = (slug: string) =>
  `${config.LOCKKEEP_API_URI}/workspaces/${encodeURIComponent(slug)}`;

const accountsBase = (workspaceSlug: string) =>
  `${orgBase(workspaceSlug)}/service-accounts`;

const accountBase = (workspaceSlug: string, accountId: string) =>
  `${accountsBase(workspaceSlug)}/${encodeURIComponent(accountId)}`;

async function asError(res: Response, fallback: string): Promise<Error> {
  try {
    const body = await res.json();
    return new Error(body.error || fallback);
  } catch {
    return new Error(fallback);
  }
}

export async function fetchServiceAccounts(
  workspaceSlug: string,
): Promise<ServiceAccount[]> {
  const res = await authFetch(accountsBase(workspaceSlug), { method: "GET" });
  if (!res.ok) throw await asError(res, "Failed to fetch service accounts");
  const data = await res.json();
  return data.serviceAccounts ?? [];
}

export async function createServiceAccount(
  workspaceSlug: string,
  input: { name: string; description?: string },
): Promise<ServiceAccount> {
  const res = await authFetch(accountsBase(workspaceSlug), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await asError(res, "Failed to create service account");
  const data = await res.json();
  return data.serviceAccount;
}

export async function deleteServiceAccount(
  workspaceSlug: string,
  accountId: string,
): Promise<void> {
  const res = await authFetch(accountBase(workspaceSlug, accountId), {
    method: "DELETE",
  });
  if (!res.ok) throw await asError(res, "Failed to delete service account");
}

export async function fetchApiKeys(
  workspaceSlug: string,
  accountId: string,
): Promise<ApiKeyRecord[]> {
  const res = await authFetch(`${accountBase(workspaceSlug, accountId)}/api-keys`, {
    method: "GET",
  });
  if (!res.ok) throw await asError(res, "Failed to fetch API keys");
  const data = await res.json();
  return data.apiKeys ?? [];
}

export async function mintApiKey(
  workspaceSlug: string,
  accountId: string,
  input: {
    applicationSlug: string;
    environmentSlug: string;
    scopes: ApiKeyScope[];
    expiresAt?: string;
  },
): Promise<MintedApiKey> {
  const res = await authFetch(`${accountBase(workspaceSlug, accountId)}/api-keys`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await asError(res, "Failed to mint API key");
  const data = await res.json();
  return { apiKey: data.apiKey, key: data.key };
}

export async function revokeApiKey(
  workspaceSlug: string,
  accountId: string,
  keyId: string,
): Promise<void> {
  const res = await authFetch(
    `${accountBase(workspaceSlug, accountId)}/api-keys/${encodeURIComponent(keyId)}`,
    { method: "DELETE" },
  );
  if (!res.ok) throw await asError(res, "Failed to revoke API key");
}
