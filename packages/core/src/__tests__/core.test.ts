import { describe, expect, it } from "vitest";
import {
  decryptItem,
  decryptItems,
  deriveKeys,
  encryptFields,
  generateSaltHex,
  itemAAD,
  matchItemToHost,
  type VaultItem,
} from "../crypto";
import { analyzePasswordHealth } from "../health";
import {
  decryptEncryptedVault,
  exportEncryptedVault,
  exportVaultJSON,
  parseImportCSV,
  parseImportJSON,
} from "../portability";
import { memoryTokens, PersonalClient } from "../api";

describe("core crypto v1/v2 AAD & host matching", () => {
  it("encrypts v2 with AAD and transparently decrypts legacy v1", async () => {
    const kdf = {
      algorithm: "argon2id" as const,
      salt: generateSaltHex(),
      memory: 1024,
      iterations: 1,
      parallelism: 1,
    };
    const { encryptionKey } = await deriveKeys("master-passphrase-123", kdf);

    // v1 (no AAD)
    const v1Secret = await encryptFields({ username: "ada", password: "pw1" }, encryptionKey);
    expect(v1Secret.version).toBe(1);
    const v1Item: VaultItem = {
      id: "item-1",
      profileId: "p1",
      type: "login",
      name: "V1",
      secret: v1Secret,
      favorite: false,
      archived: false,
      createdAt: "",
      updatedAt: "",
    };
    const dec1 = await decryptItem(v1Item, encryptionKey);
    expect((dec1.fields as { password: string }).password).toBe("pw1");

    // v2 (AAD bound to item ID)
    const v2Secret = await encryptFields(
      { username: "ada", password: "pw2" },
      encryptionKey,
      itemAAD("item-2"),
    );
    expect(v2Secret.version).toBe(2);
    const v2Item: VaultItem = { ...v1Item, id: "item-2", secret: v2Secret };
    const dec2 = await decryptItem(v2Item, encryptionKey);
    expect((dec2.fields as { password: string }).password).toBe("pw2");

    // Swapping ciphertext to another item ID fails GCM auth and marks item corrupt.
    const swapped: VaultItem = { ...v2Item, id: "item-evil" };
    const [res] = await decryptItems([swapped], encryptionKey);
    expect(res?.corrupt).toBe(true);
  });

  it("enforces scheme safety and multi-tenant suffix guards in matchItemToHost", () => {
    const httpsLogin = { type: "login" as const, metadata: { url: "https://app.example.com/login" } };
    expect(matchItemToHost(httpsLogin, "https://app.example.com")).toBe(true);
    expect(matchItemToHost(httpsLogin, "https://auth.app.example.com")).toBe(true);
    expect(matchItemToHost(httpsLogin, "http://app.example.com")).toBe(false);

    const pagesLogin = { type: "login" as const, metadata: { url: "https://alice.github.io" } };
    expect(matchItemToHost(pagesLogin, "https://alice.github.io")).toBe(true);
    expect(matchItemToHost(pagesLogin, "https://github.io")).toBe(false);
    expect(matchItemToHost(pagesLogin, "https://bob.github.io")).toBe(false);
  });
});

describe("password health & vault portability", () => {
  it("analyzes weak, reused, and missing TOTP logins", () => {
    const base = {
      profileId: "p1",
      type: "login" as const,
      favorite: false,
      archived: false,
      createdAt: "",
      updatedAt: "",
    };
    const report = analyzePasswordHealth([
      { ...base, id: "1", name: "A", fields: { username: "u", password: "password" } },
      { ...base, id: "2", name: "B", fields: { username: "u", password: "password" } },
      { ...base, id: "3", name: "C", fields: { username: "u", password: "Strong!Password99", totp: "JBSWY3DPEHPK3PXP" } },
    ]);
    expect(report.totalLogins).toBe(3);
    expect(report.weak.length).toBe(2);
    expect(report.reused.length).toBe(1);
    expect(report.missingTotp.length).toBe(2);
    expect(report.score).toBeLessThan(80);
  });

  it("exports and decrypts encrypted vault backups and parses CSV", async () => {
    const items = [
      {
        id: "1",
        profileId: "p1",
        type: "login" as const,
        name: "GitHub",
        favorite: true,
        archived: false,
        createdAt: "",
        updatedAt: "",
        fields: { username: "ada", password: "s3cr3t!Password", url: "https://github.com" },
      },
    ];
    const plain = exportVaultJSON(items);
    expect(parseImportJSON(JSON.stringify(plain))).toHaveLength(1);

    const enc = await exportEncryptedVault(items, "backup-passphrase-123");
    const dec = await decryptEncryptedVault(enc, "backup-passphrase-123");
    expect(dec).toHaveLength(1);
    expect(dec[0]?.name).toBe("GitHub");

    const csv = "name,url,username,password\nAcme,https://acme.test,bob,pw123\n";
    const parsedCsv = parseImportCSV(csv);
    expect(parsedCsv).toHaveLength(1);
    expect(parsedCsv[0]?.name).toBe("Acme");
  });
});

describe("PersonalClient single-flight refresh & MFA", () => {
  it("deduplicates concurrent 401 refresh calls", async () => {
    let refreshCalls = 0;
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/refresh")) {
        refreshCalls++;
        return new Response(
          JSON.stringify({ access_token: "new-acc", refresh_token: "new-ref" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      const callsAfterRefresh = refreshCalls > 0;
      if (!callsAfterRefresh) {
        return new Response(JSON.stringify({ code: "unauthorized", message: "expired" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const tokens = memoryTokens();
    tokens.set({ accessToken: "old", refreshToken: "ref" });
    const client = new PersonalClient({
      baseUrl: "http://localhost:8000/api/personal/v1",
      tokens,
      fetchImpl: fetchMock,
      credentials: "include",
    });

    const [a, b] = await Promise.all([client.listItems(), client.listItems()]);
    expect(a).toEqual([]);
    expect(b).toEqual([]);
    expect(refreshCalls).toBe(1);
  });
});
