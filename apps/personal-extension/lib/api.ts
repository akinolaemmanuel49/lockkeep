import { localStorageTokens, PersonalClient } from "@lockkeep/core";

export const DEFAULT_PERSONAL_API_URL =
  (import.meta.env.VITE_PERSONAL_API_URL as string | undefined) ??
  (import.meta.env.WXT_PERSONAL_API_URL as string | undefined) ??
  "https://lockkeep-personal-api.onrender.com/api/personal/v1";
  // "http://localhost:8000/api/personal/v1";

export const PERSONAL_APP_URL =
  (import.meta.env.VITE_PERSONAL_APP_URL as string | undefined) ??
  "https://lockkeep-personal.vercel.app";
  // "http://localhost:5173";

const API_URL_STORAGE_KEY = "lockkeep.extension.apiUrl";

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end--;
  }
  return value.slice(0, end);
}

export const tokens = localStorageTokens("lockkeep.extension.tokens");

export function getConfiguredApiUrl(): string {
  try {
    const saved = localStorage.getItem(API_URL_STORAGE_KEY);
    if (saved && saved.trim()) return stripTrailingSlashes(saved.trim());
  } catch {
    // Ignore storage errors.
  }
  return DEFAULT_PERSONAL_API_URL;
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

export function setConfiguredApiUrl(url: string): void {
  const clean = stripTrailingSlashes(url.trim());
  if (!clean) {
    localStorage.removeItem(API_URL_STORAGE_KEY);
  } else {
    if (!isAllowedApiUrl(clean)) {
      throw new Error(
        "API URL must use https:// (http:// is only allowed for localhost or 127.0.0.1).",
      );
    }
    localStorage.setItem(API_URL_STORAGE_KEY, clean);
  }
  currentApi = new PersonalClient({
    baseUrl: getConfiguredApiUrl(),
    tokens,
  });
}

let currentApi = new PersonalClient({
  baseUrl: getConfiguredApiUrl(),
  tokens,
});

export const api = new Proxy(currentApi, {
  get(_target, property) {
    const value = Reflect.get(currentApi, property, currentApi);
    return typeof value === "function" ? value.bind(currentApi) : value;
  },
  set(_target, property, value) {
    return Reflect.set(currentApi, property, value, currentApi);
  },
});
