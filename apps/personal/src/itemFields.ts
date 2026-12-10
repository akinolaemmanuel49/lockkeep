import type { IconName } from "@lockkeep/ui";
import type { ItemFields, VaultItemType } from "@lockkeep/core";

export const ITEM_TYPES: Array<{
  type: VaultItemType;
  label: string;
  icon: IconName;
}> = [
  { type: "login", label: "Login", icon: "globe" },
  { type: "payment_card", label: "Payment card", icon: "card" },
  { type: "secure_note", label: "Secure note", icon: "note" },
  { type: "identity", label: "Identity", icon: "user" },
  { type: "api_key", label: "API key", icon: "key" },
  { type: "ssh_key", label: "SSH key", icon: "terminal" },
];

export function typeLabel(type: VaultItemType): string {
  return ITEM_TYPES.find((t) => t.type === type)?.label ?? type;
}

export function typeIcon(type: VaultItemType): IconName {
  return ITEM_TYPES.find((t) => t.type === type)?.icon ?? "key";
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
    const f = fields as { url?: string; username?: string };
    if (f.url) meta.url = f.url;
    if (f.username) meta.username = f.username;
  }
  if (type === "api_key") {
    const f = fields as { service?: string };
    if (f.service) meta.service = f.service;
  }
  if (type === "identity") {
    const f = fields as { email?: string };
    if (f.email) meta.email = f.email;
  }
  if (type === "payment_card") {
    const f = fields as { cardholder?: string };
    if (f.cardholder) meta.cardholder = f.cardholder;
  }
  return meta;
}

const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%^&*-_=+?";

export function generatePassword(length = 20): string {
  const pools = [LOWER, UPPER, DIGITS, SYMBOLS];
  const all = pools.join("");
  const bytes = crypto.getRandomValues(new Uint32Array(length));
  const chars = Array.from(bytes, (n, i) => {
    const pool = i < pools.length ? (pools[i] as string) : all;
    return pool[n % pool.length] as string;
  });
  // Fisher–Yates with fresh entropy so the guaranteed classes are not
  // predictable by position.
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
