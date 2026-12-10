import { localStorageTokens, PersonalClient } from "@lockkeep/core";

export const PERSONAL_API_URL =
  import.meta.env.VITE_PERSONAL_API_URL ??
  "http://localhost:8000/api/personal/v1";

export const ORG_APP_URL =
  import.meta.env.VITE_ORG_APP_URL ?? "http://localhost:5174";

export const tokens = localStorageTokens("lockkeep.personal.tokens");

export const api = new PersonalClient({
  baseUrl: PERSONAL_API_URL,
  tokens,
});
