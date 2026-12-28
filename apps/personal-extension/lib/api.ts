import { localStorageTokens, PersonalClient } from "@lockkeep/core";

export const DEFAULT_PERSONAL_API_URL =
  (import.meta.env.VITE_PERSONAL_API_URL as string | undefined) ??
  (import.meta.env.WXT_PERSONAL_API_URL as string | undefined) ??
  "http://localhost:8000/api/personal/v1";

export const PERSONAL_APP_URL =
  (import.meta.env.VITE_PERSONAL_APP_URL as string | undefined) ??
  "http://localhost:5173";

const API_URL_STORAGE_KEY = "lockkeep.extension.apiUrl";

export const tokens = localStorageTokens("lockkeep.extension.tokens");

export function getConfiguredApiUrl(): string {
  try {
    const saved = localStorage.getItem(API_URL_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim().replace(/\/+$/, "");
  } catch {
    // Ignore storage errors.
  }
  return DEFAULT_PERSONAL_API_URL;
}

export function setConfiguredApiUrl(url: string): void {
  const clean = url.trim().replace(/\/+$/, "");
  if (!clean) {
    localStorage.removeItem(API_URL_STORAGE_KEY);
  } else {
    localStorage.setItem(API_URL_STORAGE_KEY, clean);
  }
  api = new PersonalClient({
    baseUrl: getConfiguredApiUrl(),
    tokens,
  });
}

export let api = new PersonalClient({
  baseUrl: getConfiguredApiUrl(),
  tokens,
});
