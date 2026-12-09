import { localStorageTokens, PersonalClient } from "@lockkeep/core";

export const PERSONAL_API_URL =
  (import.meta.env.VITE_PERSONAL_API_URL as string | undefined) ??
  (import.meta.env.WXT_PERSONAL_API_URL as string | undefined) ??
  "http://localhost:8000/api/personal/v1";

export const PERSONAL_APP_URL =
  (import.meta.env.VITE_PERSONAL_APP_URL as string | undefined) ??
  "http://localhost:5173";

export const tokens = localStorageTokens("lockkeep.extension.tokens");

export const api = new PersonalClient({
  baseUrl: PERSONAL_API_URL,
  tokens,
});
