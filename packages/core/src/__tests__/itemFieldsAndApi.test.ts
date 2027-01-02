import { describe, expect, it, vi } from "vitest";
import {
  ITEM_TYPE_META,
  OrgClient,
  canDeleteOrg,
  canManageMembers,
  canManageOrg,
  canWriteSecrets,
  decryptedItemSubtitle,
  deriveKeys,
  displayHost,
  emptyFields,
  exportVaultKey,
  generatePassword,
  generateSaltHex,
  importVaultKey,
  localStorageTokens,
  metadataFor,
  normalizeUrl,
  parseImportJSON,
  passwordStrength,
  primaryCopyFor,
  roleAtLeast,
  typeLabel,
  type DecryptedItem,
} from "../index";

describe("itemFields, roles, and portability", () => {
  it("handles all 6 item types, metadata, primaryCopyFor, and subtitles", () => {
    expect(ITEM_TYPE_META).toHaveLength(6);
    expect(typeLabel("api_key")).toBe("API key");
    expect(emptyFields("secure_note")).toEqual({ body: "" });
    expect(
      metadataFor("login", { username: "jane", password: "pw", url: "https://a.com" }),
    ).toEqual({ url: "https://a.com", username: "jane" });
    expect(metadataFor("api_key", { key: "k", service: "Stripe" })).toEqual({
      service: "Stripe",
    });

    const apiItem: DecryptedItem = {
      id: "1",
      profileId: "p",
      type: "api_key",
      name: "Stripe",
      fields: { key: "sk_test_123", service: "Stripe" },
      favorite: false,
      archived: false,
      createdAt: "",
      updatedAt: "",
    };
    expect(primaryCopyFor(apiItem)).toEqual({
      label: "API key",
      value: "sk_test_123",
    });
    expect(decryptedItemSubtitle(apiItem)).toBe("Stripe");

    const cardItem: DecryptedItem = {
      ...apiItem,
      type: "payment_card",
      fields: { cardholder: "Jane", number: "4111111111114242", expiry: "12/29", cvc: "123" },
    };
    expect(decryptedItemSubtitle(cardItem)).toContain("4242");
  });

  it("generates strong passwords and scores strength", () => {
    const pw = generatePassword(20, true);
    expect(pw).toHaveLength(20);
    expect(passwordStrength(pw).score).toBe(4);
    expect(passwordStrength("123").score).toBe(0);
    expect(displayHost("https://example.com/login")).toBe("example.com");
    expect(normalizeUrl("example.com")).toBe("https://example.com");
  });

  it("enforces role hierarchy helpers", () => {
    expect(roleAtLeast("owner", "admin")).toBe(true);
    expect(roleAtLeast("developer", "admin")).toBe(false);
    expect(canWriteSecrets("developer")).toBe(true);
    expect(canWriteSecrets("read-only")).toBe(false);
    expect(canManageMembers("admin")).toBe(true);
    expect(canManageOrg("admin")).toBe(true);
    expect(canDeleteOrg("owner")).toBe(true);
    expect(canDeleteOrg("admin")).toBe(false);
  });

  it("filters invalid item types in parseImportJSON", () => {
    const raw = JSON.stringify({
      items: [
        { type: "login", name: "Valid", fields: { username: "a", password: "b" } },
        { type: "evil_type", name: "Invalid", fields: {} },
      ],
    });
    const parsed = parseImportJSON(raw);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.name).toBe("Valid");
  });

  it("exports and re-imports extractable vault keys", async () => {
    const derived = await deriveKeys(
      "correct horse battery staple",
      {
        algorithm: "argon2id",
        salt: generateSaltHex(),
        memory: 16384,
        iterations: 2,
        parallelism: 1,
      },
      { extractable: true },
    );
    const hex = await exportVaultKey(derived.encryptionKey);
    const reimported = await importVaultKey(hex);
    expect(reimported.algorithm.name).toBe("AES-GCM");
  });
});

describe("OrgClient and localStorageTokens", () => {
  it("persists tokens in memory/storage and calls OrgClient endpoints", async () => {
    const map = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => map.set(k, v),
        removeItem: (k: string) => map.delete(k),
        clear: () => map.clear(),
      },
    });
    const store = localStorageTokens("lk.test.tokens");
    expect(store.get()).toBeNull();
    store.set({ accessToken: "acc-1", refreshToken: "ref-1" });
    expect(store.get()?.accessToken).toBe("acc-1");

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ organizations: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = new OrgClient({
      baseUrl: "https://org.example.com/api/orgs/v1",
      tokens: store,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const orgs = await client.listOrgs();
    expect(orgs).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
