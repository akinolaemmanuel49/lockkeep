import type { Tokens, TokensAdapter } from "@lockkeep/core";

export const DEFAULT_PERSONAL_API_URL =
  process.env.EXPO_PUBLIC_PERSONAL_API_URL ??
  "http://localhost:8000/api/personal/v1";

export const DEFAULT_ORG_API_URL =
  process.env.EXPO_PUBLIC_ORG_API_URL ?? "http://localhost:8001/api/orgs/v1";

const PERSONAL_URL_KEY = "lockkeep.mobile.org.personalApiUrl";
const ORG_URL_KEY = "lockkeep.mobile.org.orgApiUrl";

export interface AsyncKVStorage {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

function defaultSecureStorage(): AsyncKVStorage {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("expo-secure-store") as AsyncKVStorage;
}

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end--;
  return value.slice(0, end);
}

export function isAllowedApiUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export interface HydratableTokenStore extends TokensAdapter {
  hydrate(): Promise<Tokens | null>;
}

export function createSecureTokenStore(
  storageKey = "lockkeep.mobile.org.tokens",
  storage: AsyncKVStorage = defaultSecureStorage(),
): HydratableTokenStore {
  let cached: Tokens | null = null;

  return {
    get(): Tokens | null {
      return cached;
    },
    set(tokens: Tokens | null): void {
      cached = tokens;
      if (!tokens) {
        void storage.deleteItemAsync(storageKey).catch(() => {});
      } else {
        void storage
          .setItemAsync(storageKey, JSON.stringify(tokens))
          .catch(() => {});
      }
    },
    async hydrate(): Promise<Tokens | null> {
      try {
        const raw = await storage.getItemAsync(storageKey);
        if (!raw) {
          cached = null;
          return null;
        }
        const parsed = JSON.parse(raw) as Tokens;
        if (parsed?.accessToken && parsed?.refreshToken) {
          cached = parsed;
          return parsed;
        }
      } catch {
        // Ignore malformed storage entries.
      }
      cached = null;
      return null;
    },
  };
}

export async function getConfiguredUrls(
  storage: AsyncKVStorage = defaultSecureStorage(),
): Promise<{ personalUrl: string; orgUrl: string }> {
  let personalUrl = DEFAULT_PERSONAL_API_URL;
  let orgUrl = DEFAULT_ORG_API_URL;
  try {
    const p = await storage.getItemAsync(PERSONAL_URL_KEY);
    if (p && isAllowedApiUrl(p.trim())) personalUrl = stripTrailingSlashes(p.trim());
    const o = await storage.getItemAsync(ORG_URL_KEY);
    if (o && isAllowedApiUrl(o.trim())) orgUrl = stripTrailingSlashes(o.trim());
  } catch {
    // Ignore storage errors.
  }
  return { personalUrl, orgUrl };
}

export async function setConfiguredUrls(
  personalUrl: string,
  orgUrl: string,
  storage: AsyncKVStorage = defaultSecureStorage(),
): Promise<{ personalUrl: string; orgUrl: string }> {
  const p = stripTrailingSlashes(personalUrl.trim());
  const o = stripTrailingSlashes(orgUrl.trim());
  if ((p && !isAllowedApiUrl(p)) || (o && !isAllowedApiUrl(o))) {
    throw new Error(
      "API URLs must use https:// (http:// is only allowed for localhost or 127.0.0.1).",
    );
  }
  if (p) await storage.setItemAsync(PERSONAL_URL_KEY, p);
  else await storage.deleteItemAsync(PERSONAL_URL_KEY);
  if (o) await storage.setItemAsync(ORG_URL_KEY, o);
  else await storage.deleteItemAsync(ORG_URL_KEY);
  return {
    personalUrl: p || DEFAULT_PERSONAL_API_URL,
    orgUrl: o || DEFAULT_ORG_API_URL,
  };
}
