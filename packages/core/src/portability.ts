import {
  DEFAULT_KDF,
  decryptString,
  deriveKeys,
  encryptString,
  generateSaltHex,
} from "./crypto";
import type {
  DecryptedItem,
  ItemFields,
  KDFParams,
  LoginFields,
  Secret,
  VaultItemType,
} from "./types";

export interface PortableItem {
  type: VaultItemType;
  name: string;
  metadata?: Record<string, unknown>;
  fields: ItemFields;
  favorite?: boolean;
  archived?: boolean;
}

export interface PlaintextVaultExport {
  format: "lockkeep-vault-json";
  version: 1;
  exportedAt: string;
  items: PortableItem[];
}

export interface EncryptedVaultExport {
  format: "lockkeep-vault-encrypted";
  version: 1;
  exportedAt: string;
  kdf: KDFParams;
  payload: Secret;
}

export function exportVaultJSON(items: DecryptedItem[]): PlaintextVaultExport {
  return {
    format: "lockkeep-vault-json",
    version: 1,
    exportedAt: new Date().toISOString(),
    items: items
      .filter((i) => !i.corrupt)
      .map((i) => ({
        type: i.type,
        name: i.name,
        metadata: i.metadata,
        fields: i.fields,
        favorite: i.favorite,
        archived: i.archived,
      })),
  };
}

export async function exportEncryptedVault(
  items: DecryptedItem[],
  passphrase: string,
): Promise<EncryptedVaultExport> {
  if (!passphrase || passphrase.length < 8) {
    throw new Error("Export passphrase must be at least 8 characters");
  }
  const kdf: KDFParams = { ...DEFAULT_KDF, salt: generateSaltHex() };
  const { encryptionKey } = await deriveKeys(passphrase, kdf);
  const bundle = exportVaultJSON(items);
  const payload = await encryptString(
    JSON.stringify(bundle),
    encryptionKey,
    "lockkeep:export:v1",
  );
  return {
    format: "lockkeep-vault-encrypted",
    version: 1,
    exportedAt: new Date().toISOString(),
    kdf,
    payload,
  };
}

export async function decryptEncryptedVault(
  bundle: EncryptedVaultExport,
  passphrase: string,
): Promise<PortableItem[]> {
  if (bundle.format !== "lockkeep-vault-encrypted" || !bundle.kdf?.salt) {
    throw new Error("Invalid encrypted LockKeep export");
  }
  const { encryptionKey } = await deriveKeys(passphrase, bundle.kdf);
  const plaintext = await decryptString(
    bundle.payload,
    encryptionKey,
    bundle.payload.version === 2 ? "lockkeep:export:v1" : undefined,
  );
  const parsed = JSON.parse(plaintext) as PlaintextVaultExport;
  if (!Array.isArray(parsed.items)) {
    throw new Error("Corrupted export payload");
  }
  return parsed.items;
}

const VALID_ITEM_TYPES = new Set([
  "login",
  "payment_card",
  "secure_note",
  "identity",
  "api_key",
  "ssh_key",
]);

export function parseImportJSON(raw: string): PortableItem[] {
  const parsed = JSON.parse(raw) as Partial<PlaintextVaultExport> | PortableItem[];
  const list = Array.isArray(parsed) ? parsed : parsed.items;
  if (!Array.isArray(list)) {
    throw new Error("Expected a LockKeep JSON export");
  }
  return list
    .filter(
      (i) =>
        i &&
        typeof i.name === "string" &&
        i.fields &&
        typeof i.type === "string" &&
        VALID_ITEM_TYPES.has(i.type),
    )
    .map((i) => ({
      type: i.type,
      name: i.name.trim(),
      metadata: i.metadata,
      fields: i.fields,
      favorite: Boolean(i.favorite),
      archived: Boolean(i.archived),
    }));
}

/**
 * Parse standard password-manager CSV exports (Chrome, Bitwarden, 1Password-style).
 * Supports header columns: name/title, url/login_uri, username/login_username,
 * password/login_password, totp/login_totp, notes.
 */
export function parseImportCSV(csvText: string): PortableItem[] {
  const rows = parseCSVRaws(csvText);
  const headerRow = rows[0];
  if (rows.length < 2 || !headerRow) return [];
  const headers = headerRow.map((h) => h.trim().toLowerCase());
  const idx = (names: string[]) =>
    headers.findIndex((h) => names.includes(h));

  const nameCol = idx(["name", "title", "item name"]);
  const urlCol = idx(["url", "uri", "login_uri", "website"]);
  const userCol = idx(["username", "login_username", "user", "email"]);
  const passCol = idx(["password", "login_password"]);
  const totpCol = idx(["totp", "login_totp", "otp"]);
  const notesCol = idx(["notes", "note", "extra"]);

  const out: PortableItem[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;
    const get = (c: number) => (c >= 0 ? (row[c] ?? "").trim() : "");
    const url = get(urlCol);
    const username = get(userCol);
    const password = get(passCol);
    const totp = get(totpCol);
    const notes = get(notesCol);
    let name = get(nameCol);
    if (!name && url) {
      try {
        name = new URL(url.includes("://") ? url : `https://${url}`).hostname;
      } catch {
        name = url;
      }
    }
    if (!name) name = username || "Imported login";

    const fields: LoginFields = {
      username,
      password,
      ...(url ? { url } : {}),
      ...(totp ? { totp } : {}),
      ...(notes ? { notes } : {}),
    };
    const metadata: Record<string, unknown> = {};
    if (url) metadata.url = url;
    if (username) metadata.username = username;

    out.push({
      type: "login",
      name,
      metadata,
      fields,
    });
  }
  return out;
}

function parseCSVRaws(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
