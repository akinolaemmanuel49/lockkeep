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

export const DEFAULT_ORG_API_URL =
  process.env.EXPO_PUBLIC_ORG_API_URL ?? "http://localhost:8001/api/orgs/v1";

const PERSONAL_URL_KEY = "lockkeep.mobile.org.personalApiUrl";
const ORG_URL_KEY = "lockkeep.mobile.org.orgApiUrl";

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
