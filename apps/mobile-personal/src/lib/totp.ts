import { hmac } from "@noble/hashes/hmac.js";
import { sha1 } from "@noble/hashes/legacy.js";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function decodeBase32(input: string): Uint8Array | null {
  const clean = input.replace(/[\s=-]/g, "").toUpperCase();
  if (!clean) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function parseTotpInput(raw: string): {
  secret: string;
  period: number;
  digits: number;
} {
  const trimmed = raw.trim();
  if (trimmed.toLowerCase().startsWith("otpauth://")) {
    try {
      const url = new URL(trimmed);
      const secret = url.searchParams.get("secret") ?? "";
      const period = Number(url.searchParams.get("period") ?? "30") || 30;
      const digits = Number(url.searchParams.get("digits") ?? "6") || 6;
      return { secret, period, digits };
    } catch {
      return { secret: trimmed, period: 30, digits: 6 };
    }
  }
  return { secret: trimmed, period: 30, digits: 6 };
}

/** Generate a RFC 6238 TOTP code and remaining seconds in the current window. */
export function generateTotpCode(
  rawSecret: string,
  nowMs = Date.now(),
): { code: string; remaining: number } | null {
  const { secret, period, digits } = parseTotpInput(rawSecret);
  const key = decodeBase32(secret);
  if (!key || key.length === 0) return null;

  const epochSec = Math.floor(nowMs / 1000);
  const counter = Math.floor(epochSec / period);
  const remaining = period - (epochSec % period);

  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) {
    msg[i] = c & 0xff;
    c = Math.floor(c / 256);
  }

  const digest = hmac(sha1, key, msg);
  const offset = digest[digest.length - 1] & 0x0f;
  const bin =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  const mod = 10 ** Math.min(Math.max(digits, 6), 8);
  const code = String(bin % mod).padStart(digits, "0");
  return { code, remaining };
}
