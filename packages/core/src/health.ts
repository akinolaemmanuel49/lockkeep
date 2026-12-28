import type { DecryptedItem, LoginFields } from "./types";

export interface WeakPasswordIssue {
  item: DecryptedItem;
  reason: string;
}

export interface ReusedPasswordGroup {
  items: DecryptedItem[];
}

export interface PasswordHealthReport {
  totalLogins: number;
  score: number;
  weak: WeakPasswordIssue[];
  reused: ReusedPasswordGroup[];
  missingTotp: DecryptedItem[];
}

const COMMON_WEAK = new Set([
  "password",
  "password123",
  "123456",
  "12345678",
  "qwerty",
  "letmein",
  "admin",
  "welcome",
  "iloveyou",
  "changeme",
]);

export function evaluatePasswordWeakness(password: string): string | null {
  if (!password) return "Empty password";
  if (COMMON_WEAK.has(password.toLowerCase())) return "Commonly guessed password";
  if (password.length < 10) return "Too short (under 10 characters)";
  let classes = 0;
  if (/[a-z]/.test(password)) classes++;
  if (/[A-Z]/.test(password)) classes++;
  if (/[0-9]/.test(password)) classes++;
  if (/[^A-Za-z0-9]/.test(password)) classes++;
  if (classes < 3) return "Low character variety (mix upper, lower, digits, symbols)";
  return null;
}

export function analyzePasswordHealth(items: DecryptedItem[]): PasswordHealthReport {
  const logins = items.filter((i) => i.type === "login" && !i.archived && !i.corrupt);
  const weak: WeakPasswordIssue[] = [];
  const missingTotp: DecryptedItem[] = [];
  const byPassword = new Map<string, DecryptedItem[]>();

  for (const item of logins) {
    const f = item.fields as LoginFields;
    const pw = f.password ?? "";
    const reason = evaluatePasswordWeakness(pw);
    if (reason) {
      weak.push({ item, reason });
    }
    if (pw) {
      const list = byPassword.get(pw) ?? [];
      list.push(item);
      byPassword.set(pw, list);
    }
    if (!f.totp?.trim()) {
      missingTotp.push(item);
    }
  }

  const reused: ReusedPasswordGroup[] = [];
  let reusedItemCount = 0;
  for (const group of byPassword.values()) {
    if (group.length > 1) {
      reused.push({ items: group });
      reusedItemCount += group.length;
    }
  }

  let score = 100;
  if (logins.length > 0) {
    const weakPenalty = Math.round((weak.length / logins.length) * 45);
    const reusedPenalty = Math.round((reusedItemCount / logins.length) * 40);
    const totpPenalty = Math.round((missingTotp.length / logins.length) * 15);
    score = Math.max(0, 100 - weakPenalty - reusedPenalty - totpPenalty);
  }

  return {
    totalLogins: logins.length,
    score,
    weak,
    reused,
    missingTotp,
  };
}
