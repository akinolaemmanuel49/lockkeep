import http from "node:http";
import { pathToFileURL } from "node:url";
import { formatReport, loadConfig } from "./config.mjs";

export function createServer(config) {
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok", appEnv: config.env.APP_ENV }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/config") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(formatReport(config));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });
}

function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes("--check");
  const config = loadConfig(process.env);

  if (!config.ok) {
    console.error(
      `Configuration check failed. Missing required keys: ${config.missing.join(", ")}`,
    );
    console.error(formatReport(config));
    process.exit(1);
  }

  if (checkOnly) {
    console.log("Configuration check passed.");
    console.log(formatReport(config));
    process.exit(0);
  }

  const server = createServer(config);
  server.listen(config.env.PORT, () => {
    console.log(
      `lockkeep-ci-demo listening on http://localhost:${config.env.PORT} (APP_ENV=${config.env.APP_ENV})`,
    );
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
