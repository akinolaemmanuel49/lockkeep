import { createClients, localStorageTokens } from "@lockkeep/core";

export const PERSONAL_API_URL =
  import.meta.env.VITE_PERSONAL_API_URL ??
  "http://localhost:8000/api/personal/v1";

export const ORG_API_URL =
  import.meta.env.VITE_ORG_API_URL ?? "http://localhost:8001/api/orgs/v1";

export const PERSONAL_APP_URL =
  import.meta.env.VITE_PERSONAL_APP_URL ?? "http://localhost:5173";

export const tokens = localStorageTokens("lockkeep.org.tokens");

export const clients = createClients({
  personalUrl: PERSONAL_API_URL,
  orgUrl: ORG_API_URL,
  tokens,
});
