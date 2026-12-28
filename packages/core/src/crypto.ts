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

export function itemAAD(itemId: string): string {
  return `lockkeep:item:${itemId}`;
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
  aad?: string,
): Promise<Secret> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(plaintext);
  const alg: AesGcmParams = aad
    ? { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) }
    : { name: "AES-GCM", iv };
  const ciphertext = await crypto.subtle.encrypt(alg, key, data);
  const full = new Uint8Array(ciphertext);
  return {
    ciphertext: bytesToHex(full.slice(0, full.length - 16)),
    iv: bytesToHex(iv),
    tag: bytesToHex(full.slice(full.length - 16)),
    version: aad ? 2 : 1,
  };
}

export async function decryptString(
  secret: Secret,
  key: CryptoKey,
  aad?: string,
): Promise<string> {
  const encryptedBytes = hexToBytes(secret.ciphertext);
  const ivBytes = hexToBytes(secret.iv);
  const tagBytes = hexToBytes(secret.tag);
  const full = new Uint8Array(encryptedBytes.length + tagBytes.length);
  full.set(encryptedBytes, 0);
  full.set(tagBytes, encryptedBytes.length);
  const alg: AesGcmParams =
    secret.version === 2 && aad
      ? {
          name: "AES-GCM",
          iv: ivBytes,
          additionalData: new TextEncoder().encode(aad),
        }
      : { name: "AES-GCM", iv: ivBytes };
  const decrypted = await crypto.subtle.decrypt(alg, key, full);
  return new TextDecoder().decode(decrypted);
}

export async function encryptJSON(
  value: unknown,
  key: CryptoKey,
  aad?: string,
): Promise<Secret> {
  return encryptString(JSON.stringify(value), key, aad);
}

export async function decryptJSON<T>(
  secret: Secret,
  key: CryptoKey,
  aad?: string,
): Promise<T> {
  return JSON.parse(await decryptString(secret, key, aad)) as T;
}

export async function encryptFields(
  fields: ItemFields,
  key: CryptoKey,
  aad?: string,
): Promise<Secret> {
  return encryptJSON(fields, key, aad);
}

export async function decryptItem(
  item: VaultItem,
  key: CryptoKey,
): Promise<DecryptedItem> {
  const aad = item.secret.version === 2 ? itemAAD(item.id) : undefined;
  const plaintext = await decryptString(item.secret, key, aad);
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
        // Mark corrupt items explicitly so callers never overwrite them blindly.
        return {
          ...item,
          fields: blankFields(item.type),
          corrupt: true,
        };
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
  const username = typeof meta.username === "string" ? meta.username : "";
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
    return new URL(url.includes("://") ? url : `https://${url}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function parseUrlParts(raw: string | undefined): { protocol: string; hostname: string } {
  if (!raw) return { protocol: "", hostname: "" };
  const trimmed = raw.trim();
  if (!trimmed) return { protocol: "", hostname: "" };
  const hasScheme = trimmed.includes("://");
  try {
    const u = new URL(hasScheme ? trimmed : `https://${trimmed}`);
    return {
      protocol: hasScheme ? u.protocol.toLowerCase() : "",
      hostname: u.hostname.toLowerCase(),
    };
  } catch {
    return { protocol: "", hostname: "" };
  }
}

const MULTI_TENANT_SUFFIXES = new Set([
  "github.io",
  "gitlab.io",
  "vercel.app",
  "netlify.app",
  "herokuapp.com",
  "pages.dev",
  "fly.dev",
  "appspot.com",
  "amazonaws.com",
  "cloudfront.net",
  "azurewebsites.net",
  "workers.dev",
  "onrender.com",
  "railway.app",
  "web.app",
  "firebaseapp.com",
  "co.uk",
  "com.au",
  "co.jp",
  "org.uk",
]);

function isPublicOrMultiTenantSuffix(domain: string): boolean {
  if (!domain.includes(".")) return true;
  return MULTI_TENANT_SUFFIXES.has(domain);
}

export function matchItemToHost(
  item: { type: VaultItemType; metadata?: Record<string, unknown> },
  targetUrlOrHost: string,
): boolean {
  if (item.type !== "login") return false;
  const meta = item.metadata ?? {};
  const storedRaw = typeof meta.url === "string" ? meta.url : "";
  const stored = parseUrlParts(storedRaw);
  const target = parseUrlParts(targetUrlOrHost);
  if (!stored.hostname || !target.hostname) return false;

  // Never autofill an https:// credential onto an insecure http:// page.
  if (stored.protocol === "https:" && target.protocol === "http:") {
    return false;
  }

  if (target.hostname === stored.hostname) return true;

  // Allow subdomain matching only when the parent domain is not a multi-tenant suffix.
  if (
    target.hostname.endsWith(`.${stored.hostname}`) &&
    !isPublicOrMultiTenantSuffix(stored.hostname)
  ) {
    return true;
  }
  if (
    stored.hostname.endsWith(`.${target.hostname}`) &&
    !isPublicOrMultiTenantSuffix(target.hostname)
  ) {
    return true;
  }
  return false;
}
