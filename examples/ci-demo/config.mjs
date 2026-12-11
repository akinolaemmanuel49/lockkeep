import { createHash } from "node:crypto";

const REQUIRED_ENV = ["APP_ENV"];
const REQUIRED_SECRETS = ["DATABASE_URL", "API_SIGNING_KEY"];

function fingerprint(value) {
  const hash = createHash("sha256").update(value, "utf8").digest("hex");
  return {
    present: true,
    length: value.length,
    sha256Prefix: hash.slice(0, 12),
  };
}

/**
 * Validate and normalize CI-injected environment variables and secrets.
 * Raw secret values are never stored in the returned structure.
 */
export function loadConfig(env = process.env) {
  const missing = [];

  for (const key of [...REQUIRED_ENV, ...REQUIRED_SECRETS]) {
    if (!env[key] || String(env[key]).trim() === "") {
      missing.push(key);
    }
  }

  const rawPort = env.PORT ? Number.parseInt(String(env.PORT), 10) : 4010;
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 4010;

  const secrets = {};
  for (const key of REQUIRED_SECRETS) {
    const val = env[key];
    secrets[key] =
      val && String(val).trim() !== ""
        ? fingerprint(String(val))
        : { present: false, length: 0, sha256Prefix: null };
  }

  return {
    ok: missing.length === 0,
    missing,
    env: {
      APP_ENV: env.APP_ENV ? String(env.APP_ENV) : "",
      PORT: port,
      FEATURE_FLAG_BETA: String(env.FEATURE_FLAG_BETA ?? "false"),
      RELEASE_SHA: String(env.RELEASE_SHA ?? "dev"),
    },
    secrets,
  };
}

/** Format a safe, secret-redacted configuration report. */
export function formatReport(config) {
  return JSON.stringify(config, null, 2);
}
