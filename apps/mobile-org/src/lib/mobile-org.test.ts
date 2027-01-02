import { describe, expect, it } from "vitest";
import { canDeleteOrg, canManageOrg, canWriteSecrets } from "@lockkeep/core";
import {
  createSecureTokenStore,
  DEFAULT_ORG_API_URL,
  DEFAULT_PERSONAL_API_URL,
  isAllowedApiUrl,
  type AsyncKVStorage,
} from "./storage";

describe("mobile-org storage and role helpers", () => {
  it("defaults to Render HTTPS API URLs and persists tokens securely", async () => {
    expect(DEFAULT_PERSONAL_API_URL).toMatch(/^https:\/\/lockkeep-personal-api\.onrender\.com/);
    expect(DEFAULT_ORG_API_URL).toMatch(/^https:\/\/lockkeep-org-api\.onrender\.com/);
    expect(isAllowedApiUrl("https://org.lockkeep.dev/api/orgs/v1")).toBe(true);
    expect(isAllowedApiUrl("http://127.0.0.1:8001/api/orgs/v1")).toBe(true);
    expect(isAllowedApiUrl("http://evil.example.com/api")).toBe(false);

    const map = new Map<string, string>();
    const memStorage: AsyncKVStorage = {
      getItemAsync: async (k) => map.get(k) ?? null,
      setItemAsync: async (k, v) => {
        map.set(k, v);
      },
      deleteItemAsync: async (k) => {
        map.delete(k);
      },
    };

    const store = createSecureTokenStore("org.tokens", memStorage);
    store.set({ accessToken: "a1", refreshToken: "r1" });
    expect(store.get()?.accessToken).toBe("a1");

    const store2 = createSecureTokenStore("org.tokens", memStorage);
    expect((await store2.hydrate())?.refreshToken).toBe("r1");
  });

  it("enforces role permissions consistently", () => {
    expect(canDeleteOrg("owner")).toBe(true);
    expect(canDeleteOrg("admin")).toBe(false);
    expect(canManageOrg("admin")).toBe(true);
    expect(canManageOrg("developer")).toBe(false);
    expect(canWriteSecrets("developer")).toBe(true);
    expect(canWriteSecrets("readonly")).toBe(false);
  });
});
