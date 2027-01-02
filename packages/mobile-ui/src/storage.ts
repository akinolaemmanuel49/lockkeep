import type { Tokens, TokensAdapter } from "@lockkeep/core";

export interface AsyncKVStorage {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export function defaultSecureStorage(): AsyncKVStorage {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("expo-secure-store") as AsyncKVStorage;
}

export function stripTrailingSlashes(value: string): string {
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
  storageKey: string,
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
