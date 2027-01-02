import type { Tokens, TokensAdapter } from "@lockkeep/core";

export const DEFAULT_PERSONAL_API_URL =
  process.env.EXPO_PUBLIC_PERSONAL_API_URL ??
  "http://localhost:8000/api/personal/v1";

const API_URL_KEY = "lockkeep.mobile.personal.apiUrl";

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

/**
 * Synchronous TokensAdapter backed by an in-memory cache and expo-secure-store.
 * Call hydrate() on app startup before refreshing the session.
 */
export function createSecureTokenStore(
  storageKey = "lockkeep.mobile.personal.tokens",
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

export async function getConfiguredApiUrl(
  storage: AsyncKVStorage = defaultSecureStorage(),
): Promise<string> {
  try {
    const saved = await storage.getItemAsync(API_URL_KEY);
    if (saved && saved.trim() && isAllowedApiUrl(saved.trim())) {
      return stripTrailingSlashes(saved.trim());
    }
  } catch {
    // Ignore storage errors.
  }
  return DEFAULT_PERSONAL_API_URL;
}

export async function setConfiguredApiUrl(
  url: string,
  storage: AsyncKVStorage = defaultSecureStorage(),
): Promise<string> {
  const clean = stripTrailingSlashes(url.trim());
  if (!clean) {
    await storage.deleteItemAsync(API_URL_KEY);
    return DEFAULT_PERSONAL_API_URL;
  }
  if (!isAllowedApiUrl(clean)) {
    throw new Error(
      "API URL must use https:// (http:// is only allowed for localhost or 127.0.0.1).",
    );
  }
  await storage.setItemAsync(API_URL_KEY, clean);
  return clean;
}
