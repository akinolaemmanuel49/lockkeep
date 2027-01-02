import {
  createSecureTokenStore,
  defaultSecureStorage,
  isAllowedApiUrl,
  stripTrailingSlashes,
  type AsyncKVStorage,
} from "@lockkeep/mobile-ui/storage";

export { createSecureTokenStore, isAllowedApiUrl, type AsyncKVStorage };

export const DEFAULT_PERSONAL_API_URL =
  process.env.EXPO_PUBLIC_PERSONAL_API_URL ??
  "http://localhost:8000/api/personal/v1";

const API_URL_KEY = "lockkeep.mobile.personal.apiUrl";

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
