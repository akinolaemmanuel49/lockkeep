import type {
  ApiKeyFields,
  CardFields,
  DecryptedItem,
  IdentityFields,
  ItemFields,
  LoginFields,
  NoteFields,
  SSHKeyFields,
  VaultItemType,
} from "./types";

export const ITEM_TYPE_META: Array<{
  type: VaultItemType;
  label: string;
  iconName: "globe" | "card" | "note" | "user" | "key" | "terminal";
}> = [
  { type: "login", label: "Login", iconName: "globe" },
  { type: "payment_card", label: "Payment card", iconName: "card" },
  { type: "secure_note", label: "Secure note", iconName: "note" },
  { type: "identity", label: "Identity", iconName: "user" },
  { type: "api_key", label: "API key", iconName: "key" },
  { type: "ssh_key", label: "SSH key", iconName: "terminal" },
];

export function typeLabel(type: VaultItemType): string {
  return ITEM_TYPE_META.find((t) => t.type === type)?.label ?? type;
}

export function emptyFields(type: VaultItemType): ItemFields {
  switch (type) {
    case "login":
      return { username: "", password: "", url: "", totp: "", notes: "" };
    case "payment_card":
      return {
        cardholder: "",
        number: "",
        expiry: "",
        cvc: "",
        notes: "",
      };
    case "secure_note":
      return { body: "" };
    case "identity":
      return {
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        address: "",
        notes: "",
      };
    case "api_key":
      return { key: "", service: "", notes: "" };
    case "ssh_key":
      return { privateKey: "", publicKey: "", passphrase: "" };
  }
}

export function metadataFor(
  type: VaultItemType,
  fields: ItemFields,
): Record<string, unknown> {
  const meta: Record<string, unknown> = {};
  if (type === "login") {
    const f = fields as LoginFields;
    if (f.url) meta.url = f.url;
    if (f.username) meta.username = f.username;
  }
  if (type === "api_key") {
    const f = fields as ApiKeyFields;
    if (f.service) meta.service = f.service;
  }
  if (type === "identity") {
    const f = fields as IdentityFields;
    if (f.email) meta.email = f.email;
  }
  if (type === "payment_card") {
    const f = fields as CardFields;
    if (f.cardholder) meta.cardholder = f.cardholder;
  }
  return meta;
}

const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%^&*-_=+?";

export function generatePassword(length = 20, includeSymbols = true): string {
  const pools = includeSymbols
    ? [LOWER, UPPER, DIGITS, SYMBOLS]
    : [LOWER, UPPER, DIGITS];
  const all = pools.join("");
  const bytes = crypto.getRandomValues(new Uint32Array(length));
  const chars = Array.from(bytes, (n, i) => {
    const pool = i < pools.length ? (pools[i] as string) : all;
    return pool[n % pool.length] as string;
  });
  const shuffle = crypto.getRandomValues(new Uint32Array(chars.length));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = (shuffle[i] as number) % (i + 1);
    [chars[i], chars[j]] = [chars[j] as string, chars[i] as string];
  }
  return chars.join("");
}

export interface Strength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  tone: "danger" | "warning" | "success" | "accent";
}

export function passwordStrength(password: string): Strength {
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 14) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score++;
  const clamped = Math.min(score, 4) as Strength["score"];
  const labels = ["Very weak", "Weak", "Fair", "Good", "Strong"] as const;
  const tones = ["danger", "danger", "warning", "accent", "success"] as const;
  return {
    score: clamped,
    label: labels[clamped] as string,
    tone: tones[clamped] as Strength["tone"],
  };
}

export function displayHost(url: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(url.includes("://") ? url : `https://${url}`).host;
  } catch {
    return url;
  }
}

export function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function primaryCopyFor(
  item: DecryptedItem,
): { label: string; value: string } | null {
  switch (item.type) {
    case "login": {
      const f = item.fields as LoginFields;
      return f.password ? { label: "Password", value: f.password } : null;
    }
    case "api_key": {
      const f = item.fields as ApiKeyFields;
      return f.key ? { label: "API key", value: f.key } : null;
    }
    case "payment_card": {
      const f = item.fields as CardFields;
      return f.number ? { label: "Card number", value: f.number } : null;
    }
    case "secure_note": {
      const f = item.fields as NoteFields;
      return f.body ? { label: "Note", value: f.body } : null;
    }
    case "identity": {
      const f = item.fields as IdentityFields;
      if (f.email) return { label: "Email", value: f.email };
      if (f.phone) return { label: "Phone", value: f.phone };
      return null;
    }
    case "ssh_key": {
      const f = item.fields as SSHKeyFields;
      if (f.publicKey) return { label: "Public key", value: f.publicKey };
      if (f.privateKey) return { label: "Private key", value: f.privateKey };
      return null;
    }
  }
}

export function decryptedItemSubtitle(item: DecryptedItem): string {
  const meta = item.metadata ?? {};
  switch (item.type) {
    case "login": {
      const f = item.fields as LoginFields;
      return f.username || String(meta.url ?? "") || "Login";
    }
    case "api_key": {
      const f = item.fields as ApiKeyFields;
      return f.service || String(meta.service ?? "") || "API key";
    }
    case "payment_card": {
      const f = item.fields as CardFields;
      const tail = f.number
        ? `•••• ${f.number.replace(/\s+/g, "").slice(-4)}`
        : "";
      return [f.cardholder, tail].filter(Boolean).join(" · ") || "Payment card";
    }
    case "identity": {
      const f = item.fields as IdentityFields;
      const full = [f.firstName, f.lastName].filter(Boolean).join(" ");
      return f.email || full || "Identity";
    }
    case "secure_note":
      return "Secure note";
    case "ssh_key":
      return "SSH key";
  }
}

