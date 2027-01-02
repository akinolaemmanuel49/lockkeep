import {
  createSecureTokenStore,
  isAllowedApiUrl,
  type AsyncKVStorage,
} from "@lockkeep/mobile-ui/storage";

export { createSecureTokenStore, isAllowedApiUrl, type AsyncKVStorage };

export const DEFAULT_PERSONAL_API_URL =
  process.env.EXPO_PUBLIC_PERSONAL_API_URL ??
  "https://lockkeep-personal-api.onrender.com/api/personal/v1";

export const DEFAULT_ORG_API_URL =
  process.env.EXPO_PUBLIC_ORG_API_URL ??
  "https://lockkeep-org-api.onrender.com/api/orgs/v1";
