import { gcm } from "@noble/ciphers/aes.js";

interface AesGcmKey {
  type: "secret";
  extractable: boolean;
  algorithm: { name: "AES-GCM"; length: number };
  usages: KeyUsage[];
  _raw: Uint8Array;
}

function toBytes(input: BufferSource): Uint8Array {
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
}

/**
 * Pure-JS WebCrypto SubtleCrypto AES-256-GCM shim backed by @noble/ciphers.
 * Used when Hermes does not provide globalThis.crypto.subtle natively.
 */
export function createSubtleAesGcmShim(): SubtleCrypto {
  const shim = {
    async importKey(
      format: KeyFormat,
      keyData: BufferSource,
      algorithm: AlgorithmIdentifier | AesKeyAlgorithm,
      extractable: boolean,
      keyUsages: KeyUsage[],
    ): Promise<CryptoKey> {
      if (format !== "raw") {
        throw new Error(`Unsupported key format: ${format}`);
      }
      const algName =
        typeof algorithm === "string" ? algorithm : algorithm.name;
      if (algName !== "AES-GCM") {
        throw new Error(`Unsupported algorithm: ${algName}`);
      }
      const raw = new Uint8Array(toBytes(keyData));
      const key: AesGcmKey = {
        type: "secret",
        extractable,
        algorithm: { name: "AES-GCM", length: raw.byteLength * 8 },
        usages: keyUsages,
        _raw: raw,
      };
      return key as unknown as CryptoKey;
    },

    async exportKey(format: KeyFormat, key: CryptoKey): Promise<ArrayBuffer> {
      if (format !== "raw") {
        throw new Error(`Unsupported export format: ${format}`);
      }
      const internal = key as unknown as AesGcmKey;
      if (!internal.extractable) {
        throw new Error("Key is not extractable");
      }
      const copy = new Uint8Array(internal._raw.byteLength);
      copy.set(internal._raw);
      return copy.buffer;
    },

    async encrypt(
      algorithm: AesGcmParams,
      key: CryptoKey,
      data: BufferSource,
    ): Promise<ArrayBuffer> {
      const internal = key as unknown as AesGcmKey;
      const iv = toBytes(algorithm.iv);
      const aad = algorithm.additionalData
        ? toBytes(algorithm.additionalData)
        : undefined;
      const cipher = gcm(internal._raw, iv, aad);
      const out = cipher.encrypt(toBytes(data));
      const buf = new Uint8Array(out.byteLength);
      buf.set(out);
      return buf.buffer;
    },

    async decrypt(
      algorithm: AesGcmParams,
      key: CryptoKey,
      data: BufferSource,
    ): Promise<ArrayBuffer> {
      const internal = key as unknown as AesGcmKey;
      const iv = toBytes(algorithm.iv);
      const aad = algorithm.additionalData
        ? toBytes(algorithm.additionalData)
        : undefined;
      const cipher = gcm(internal._raw, iv, aad);
      const out = cipher.decrypt(toBytes(data));
      const buf = new Uint8Array(out.byteLength);
      buf.set(out);
      return buf.buffer;
    },
  };
  return shim as unknown as SubtleCrypto;
}

/** Install getRandomValues and SubtleCrypto AES-GCM polyfills for Hermes. */
export function installCryptoPolyfill(): void {
  const g = globalThis as unknown as {
    crypto?: {
      getRandomValues?: <T extends ArrayBufferView>(array: T) => T;
      subtle?: SubtleCrypto;
    };
  };
  if (!g.crypto) {
    g.crypto = {};
  }
  if (typeof g.crypto.getRandomValues !== "function") {
    // Lazy-require expo-crypto so Node/Vitest tests do not load native modules.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ExpoCrypto = require("expo-crypto") as {
      getRandomValues: <T extends ArrayBufferView>(array: T) => T;
    };
    g.crypto.getRandomValues = (arr) => ExpoCrypto.getRandomValues(arr);
  }
  if (!g.crypto.subtle) {
    g.crypto.subtle = createSubtleAesGcmShim();
  }
}
