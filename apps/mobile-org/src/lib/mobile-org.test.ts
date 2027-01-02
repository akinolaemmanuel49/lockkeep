import { describe, expect, it } from "vitest";
import { canDeleteOrg, canManageOrg, canWriteSecrets } from "@lockkeep/core";
import {
  createSecureTokenStore,
  isAllowedApiUrl,
  setConfiguredUrls,
  type AsyncKVStorage,
} from "./storage";

describe("mobile-org storage and role helpers", () => {
  it("validates API URLs and persists tokens securely", async () => {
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

    await expect(
      setConfiguredUrls("http://remote.invalid", "https://org.example.com", memStorage),
    ).rejects.toThrow(/https:\/\//);

    const saved = await setConfiguredUrls(
      "https://auth.example.com/v1/",
      "https://org.example.com/v1/",
      memStorage,
    );
    expect(saved.personalUrl).toBe("https://auth.example.com/v1");
    expect(saved.orgUrl).toBe("https://org.example.com/v1");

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
