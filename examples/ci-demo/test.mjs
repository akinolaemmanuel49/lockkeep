import test from "node:test";
import assert from "node:assert/strict";
import { formatReport, loadConfig } from "./config.mjs";
import { createServer } from "./server.mjs";

test("fails when required env vars and secrets are missing", () => {
  const cfg = loadConfig({});
  assert.equal(cfg.ok, false);
  assert.deepEqual(cfg.missing, ["APP_ENV", "DATABASE_URL", "API_SIGNING_KEY"]);
  assert.equal(cfg.secrets.DATABASE_URL.present, false);
  assert.equal(cfg.secrets.API_SIGNING_KEY.present, false);
});

test("loads valid config and redacts raw secret values", () => {
  const secretDb = "postgres://user:super-secret-password@db.internal:5432/app";
  const secretKey = "signing-key-do-not-leak-in-logs";
  const cfg = loadConfig({
    APP_ENV: "staging",
    PORT: "4500",
    FEATURE_FLAG_BETA: "true",
    RELEASE_SHA: "abc1234",
    DATABASE_URL: secretDb,
    API_SIGNING_KEY: secretKey,
  });

  assert.equal(cfg.ok, true);
  assert.deepEqual(cfg.missing, []);
  assert.equal(cfg.env.APP_ENV, "staging");
  assert.equal(cfg.env.PORT, 4500);
  assert.equal(cfg.env.FEATURE_FLAG_BETA, "true");
  assert.equal(cfg.env.RELEASE_SHA, "abc1234");
  assert.equal(cfg.secrets.DATABASE_URL.present, true);
  assert.equal(cfg.secrets.DATABASE_URL.length, secretDb.length);
  assert.equal(cfg.secrets.API_SIGNING_KEY.present, true);
  assert.equal(cfg.secrets.API_SIGNING_KEY.length, secretKey.length);

  const report = formatReport(cfg);
  assert.equal(report.includes(secretDb), false);
  assert.equal(report.includes(secretKey), false);
  assert.match(report, /sha256Prefix/);
});

test("HTTP server exposes /health and /config without leaking secrets", async () => {
  const secretDb = "postgres://ci:topsecret@localhost:5432/demo";
  const secretKey = "hmac-secret-value";
  const cfg = loadConfig({
    APP_ENV: "production",
    DATABASE_URL: secretDb,
    API_SIGNING_KEY: secretKey,
  });

  const server = createServer(cfg);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const base = `http://127.0.0.1:${addr.port}`;

    const healthRes = await fetch(`${base}/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), {
      status: "ok",
      appEnv: "production",
    });

    const configRes = await fetch(`${base}/config`);
    assert.equal(configRes.status, 200);
    const bodyText = await configRes.text();
    assert.equal(bodyText.includes(secretDb), false);
    assert.equal(bodyText.includes(secretKey), false);
    const parsed = JSON.parse(bodyText);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.env.APP_ENV, "production");
    assert.equal(parsed.secrets.DATABASE_URL.present, true);
    assert.equal(parsed.secrets.API_SIGNING_KEY.present, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
