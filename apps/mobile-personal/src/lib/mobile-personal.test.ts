import { describe, expect, it } from "vitest";
import { createSubtleAesGcmShim } from "./crypto-polyfill";
import { generateTotpCode } from "./totp";
import {
  createSecureTokenStore,
  isAllowedApiUrl,
  type AsyncKVStorage,
} from "./storage";

describe("mobile-personal crypto shim and storage", () => {
  it("encrypts and decrypts AES-256-GCM with AAD and rejects tampered AAD", async () => {
    const subtle = createSubtleAesGcmShim();
    const rawKey = new Uint8Array(32).fill(7);
    const key = await subtle.importKey("raw", rawKey, "AES-GCM", true, [
      "encrypt",
      "decrypt",
    ]);
    const exported = new Uint8Array(await subtle.exportKey("raw", key));
    expect(exported).toEqual(rawKey);

    const iv = new Uint8Array(12).fill(3);
    const aad = new TextEncoder().encode("lockkeep:item:abc");
    const plaintext = new TextEncoder().encode("super-secret-payload");

    const ciphertext = await subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: aad },
      key,
      plaintext,
    );
    const decrypted = await subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: aad },
      key,
      ciphertext,
    );
    expect(new TextDecoder().decode(decrypted)).toBe("super-secret-payload");

    const badAad = new TextEncoder().encode("lockkeep:item:tampered");
    await expect(
      subtle.decrypt(
        { name: "AES-GCM", iv, additionalData: badAad },
        key,
        ciphertext,
      ),
    ).rejects.toThrow();
  });

  it("validates API URLs and hydrates/persists tokens in AsyncKVStorage", async () => {
    expect(isAllowedApiUrl("https://api.lockkeep.dev/v1")).toBe(true);
    expect(isAllowedApiUrl("http://localhost:8000/api/personal/v1")).toBe(true);
    expect(isAllowedApiUrl("http://192.168.1.5:8000")).toBe(false);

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

    const store = createSecureTokenStore("test.tokens", memStorage);
    expect(await store.hydrate()).toBeNull();
    store.set({ accessToken: "acc", refreshToken: "ref" });
    expect(store.get()?.accessToken).toBe("acc");

    // Re-hydrate from persisted storage
    const store2 = createSecureTokenStore("test.tokens", memStorage);
    const hydrated = await store2.hydrate();
    expect(hydrated?.refreshToken).toBe("ref");
  });

  it("generates RFC 6238 TOTP codes for Base32 secrets and otpauth URIs", () => {
    // RFC 6238 test vector for "12345678901234567890" at T = 59s -> 287082
    const res = generateTotpCode("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 59_000);
    expect(res).toEqual({ code: "287082", remaining: 1 });
    const uriRes = generateTotpCode(
      "otpauth://totp/LockKeep:ada@example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=LockKeep",
      59_000,
    );
    expect(uriRes).toEqual({ code: "287082", remaining: 1 });
    expect(generateTotpCode("not-base32!")).toBeNull();
  });
});
