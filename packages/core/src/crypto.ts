import { argon2idAsync } from "@noble/hashes/argon2.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";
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
): Promise<DerivedKeys> {
  if (!params.salt) {
    throw new Error("KDF salt is missing");
  }
  const passwordBytes = new TextEncoder().encode(password);
  const salt = hexToBytes(params.salt);

  let derived: Uint8Array;
  switch (params.algorithm) {
    case "argon2id":
      derived = await argon2idAsync(passwordBytes, salt, {
        t: params.iterations,
        m: params.memory,
        p: params.parallelism,
        dkLen: 64,
      });
      break;
    case "scrypt": {
      // Legacy vaults store the scrypt cost as N/1024, so multiply it back
      // to avoid locking out every account created before v3.
      derived = await scryptAsync(passwordBytes, salt, {
        N: params.memory * 1024,
        r: 8,
        p: params.parallelism,
        dkLen: 64,
      });
      break;
    }
    default:
      throw new Error(`Unsupported KDF algorithm: ${String(params.algorithm)}`);
  }

  const enc = derived.slice(0, 32);
  const verify = derived.slice(32);
  const encryptionKey = await crypto.subtle.importKey(
    "raw",
    enc,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const verificationHash = bytesToHex(sha256(verify));

  derived.fill(0);
  enc.fill(0);
  verify.fill(0);

  return { encryptionKey, verificationHash };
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
  let fields: ItemFields;
  try {
    const parsed = JSON.parse(plaintext) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("not a fields object");
    }
    fields = parsed as ItemFields;
  } catch {
    // Pre-v3 vaults encrypted a single string per record rather than a JSON
    // fields object. Keep those records usable after migration.
    fields = legacyFields(item, plaintext);
  }
  return { ...item, fields };
}

function legacyFields(item: VaultItem, plaintext: string): ItemFields {
  const meta = item.metadata ?? {};
  const text = (key: string): string => {
    const value = meta[key];
    return typeof value === "string" ? value : "";
  };
  switch (item.type) {
    case "login":
      return {
        username: text("username") || text("identifier"),
        password: plaintext,
        url: text("url") || text("siteUrl"),
        notes: text("notes"),
      };
    case "payment_card":
      return {
        cardholder: text("cardholder") || text("cardHolder"),
        number: plaintext,
        expiry: text("expiry") || text("expiresAt"),
        cvc: "",
        notes: text("notes"),
      };
    case "identity":
      return {
        firstName: text("firstName"),
        lastName: text("lastName"),
        email: text("email"),
        phone: text("phone"),
        address: text("address"),
        notes: text("notes"),
      };
    case "api_key":
      return {
        key: plaintext,
        service: text("service") || text("issuer"),
        notes: text("notes"),
      };
    case "ssh_key":
      return {
        privateKey: plaintext,
        publicKey: text("publicKey"),
        passphrase: text("passphrase"),
      };
    case "secure_note":
      return { body: plaintext };
  }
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
