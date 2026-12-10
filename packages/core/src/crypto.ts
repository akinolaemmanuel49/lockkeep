import { argon2idAsync } from "@noble/hashes/argon2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/hashes/utils.js";
import type {
  DecryptedItem,
  ItemFields,
  KDFParams,
  Secret,
  VaultItem,
  VaultItemType,
} from "./types";

export const DEFAULT_KDF: KDFParams = {
  algorithm: "argon2id",
  salt: "",
  memory: 65536,
  iterations: 3,
  parallelism: 4,
};

export interface DerivedKeys {
  encryptionKey: CryptoKey;
  verificationHash: string;
}

export function generateSaltHex(): string {
  return bytesToHex(randomBytes(32));
}

/**
 * Derive the vault encryption key and the verification hash from the master
 * password and server-stored KDF parameters. The 64-byte output is split: the
 * first half is the AES-256 key, the second half is hashed into the verifier
 * the server compares against. The raw material is zeroed afterwards.
 */
export async function deriveKeys(
  password: string,
  params: KDFParams,
  opts?: { extractable?: boolean },
): Promise<DerivedKeys> {
  if (!params.salt) {
    throw new Error("KDF salt is missing");
  }
  const passwordBytes = new TextEncoder().encode(password);
  const salt = hexToBytes(params.salt);

  const derived = await argon2idAsync(passwordBytes, salt, {
    t: params.iterations,
    m: params.memory,
    p: params.parallelism,
    dkLen: 64,
  });

  const enc = derived.slice(0, 32);
  const verify = derived.slice(32);
  const encryptionKey = await crypto.subtle.importKey(
    "raw",
    enc,
    { name: "AES-GCM", length: 256 },
    opts?.extractable ?? false,
    ["encrypt", "decrypt"],
  );
  const verificationHash = bytesToHex(sha256(verify));

  derived.fill(0);
  enc.fill(0);
  verify.fill(0);

  return { encryptionKey, verificationHash };
}

/** Export an extractable AES-GCM vault key to hex for RAM-only session storage. */
export async function exportVaultKey(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", key);
  return bytesToHex(new Uint8Array(raw));
}

/** Import a hex-encoded AES-GCM vault key back into a CryptoKey. */
export async function importVaultKey(
  hex: string,
  extractable = false,
): Promise<CryptoKey> {
  const bytes = hexToBytes(hex);
  try {
    return await crypto.subtle.importKey(
      "raw",
      bytes,
      { name: "AES-GCM", length: 256 },
      extractable,
      ["encrypt", "decrypt"],
    );
  } finally {
    bytes.fill(0);
  }
}

export async function encryptString(
  plaintext: string,
  key: CryptoKey,
): Promise<Secret> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    data,
  );
  const full = new Uint8Array(ciphertext);
  return {
    ciphertext: bytesToHex(full.slice(0, full.length - 16)),
    iv: bytesToHex(iv),
    tag: bytesToHex(full.slice(full.length - 16)),
    version: 1,
  };
}

export async function decryptString(
  secret: Secret,
  key: CryptoKey,
): Promise<string> {
  const encryptedBytes = hexToBytes(secret.ciphertext);
  const ivBytes = hexToBytes(secret.iv);
  const tagBytes = hexToBytes(secret.tag);
  const full = new Uint8Array(encryptedBytes.length + tagBytes.length);
  full.set(encryptedBytes, 0);
  full.set(tagBytes, encryptedBytes.length);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: ivBytes },
    key,
    full,
  );
  return new TextDecoder().decode(decrypted);
}

export async function encryptJSON(
  value: unknown,
  key: CryptoKey,
): Promise<Secret> {
  return encryptString(JSON.stringify(value), key);
}

export async function decryptJSON<T>(
  secret: Secret,
  key: CryptoKey,
): Promise<T> {
  return JSON.parse(await decryptString(secret, key)) as T;
}

export async function encryptFields(
  fields: ItemFields,
  key: CryptoKey,
): Promise<Secret> {
  return encryptJSON(fields, key);
}

export async function decryptItem(
  item: VaultItem,
  key: CryptoKey,
): Promise<DecryptedItem> {
  const plaintext = await decryptString(item.secret, key);
  const parsed = JSON.parse(plaintext) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("vault item does not contain a fields object");
  }
  return { ...item, fields: parsed as ItemFields };
}

export async function decryptItems(
  items: VaultItem[],
  key: CryptoKey,
): Promise<DecryptedItem[]> {
  return Promise.all(
    items.map(async (item) => {
      try {
        return await decryptItem(item, key);
      } catch {
        // A single corrupt/foreign item should not blank the whole vault.
        return { ...item, fields: { body: "" } as ItemFields };
      }
    }),
  );
}

export function blankFields(type: VaultItemType): ItemFields {
  switch (type) {
    case "login":
      return { username: "", password: "" };
    case "payment_card":
      return { cardholder: "", number: "", expiry: "", cvc: "" };
    case "secure_note":
      return { body: "" };
    case "identity":
      return { firstName: "", lastName: "" };
    case "api_key":
      return { key: "" };
    case "ssh_key":
      return { privateKey: "" };
  }
}

export function itemSubtitle(item: VaultItem): string {
  const meta = item.metadata ?? {};
  const url = typeof meta.url === "string" ? meta.url : "";
  const username =
    typeof meta.username === "string" ? meta.username : "";
  if (url && username) return `${username} · ${prettyHost(url)}`;
  if (url) return prettyHost(url);
  if (username) return username;
  return item.type.replace("_", " ");
}

function prettyHost(raw: string): string {
  try {
    return new URL(raw.includes("://") ? raw : `https://${raw}`).host;
  } catch {
    return raw;
  }
}

export function hostOf(url: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(url.includes("://") ? url : `https://${url}`).hostname;
  } catch {
    return "";
  }
}

export function matchItemToHost(
  item: { type: VaultItemType; metadata?: Record<string, unknown> },
  hostname: string,
): boolean {
  if (item.type !== "login") return false;
  const meta = item.metadata ?? {};
  const host = hostOf(typeof meta.url === "string" ? meta.url : "");
  if (!host || !hostname) return false;
  return (
    hostname === host ||
    hostname.endsWith(`.${host}`) ||
    host.endsWith(`.${hostname}`)
  );
}
