import { describe, expect, it, beforeEach } from "vitest";
import {
  isAllowedApiUrl,
  setConfiguredApiUrl,
  getConfiguredApiUrl,
  DEFAULT_PERSONAL_API_URL,
} from "../api";

describe("apps/personal-extension api url validation", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("allows https and localhost/127.0.0.1 http URLs only", () => {
    expect(isAllowedApiUrl("https://vault.example.com/api/personal/v1")).toBe(true);
    expect(isAllowedApiUrl("http://localhost:8000/api/personal/v1")).toBe(true);
    expect(isAllowedApiUrl("http://127.0.0.1:8000/api/personal/v1")).toBe(true);
    expect(isAllowedApiUrl("http://evil.example.com/api")).toBe(false);
    expect(isAllowedApiUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedApiUrl("not-a-url")).toBe(false);
  });

  it("persists valid URLs, strips trailing slashes, and rejects insecure remote URLs", () => {
    setConfiguredApiUrl("https://vault.example.com/api/");
    expect(getConfiguredApiUrl()).toBe("https://vault.example.com/api");

    expect(() => setConfiguredApiUrl("http://remote.example.com/api")).toThrow(/https:\/\//);

    setConfiguredApiUrl("   ");
    expect(getConfiguredApiUrl()).toBe(DEFAULT_PERSONAL_API_URL);
  });
});
