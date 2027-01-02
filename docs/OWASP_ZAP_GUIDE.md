# Beginner's Guide to OWASP ZAP on LockKeep

OWASP ZAP (Zed Attack Proxy) is an open-source web application security scanner maintained by the OWASP community. It helps developers find common security misconfigurations, missing headers, and vulnerabilities in APIs and web applications before they reach production.

## 1. Passive Baseline Scan vs. Active Scan

- **Passive Baseline Scan (`zap-baseline.py`)**: Crawls/spiders the target for a short time and inspects HTTP requests and responses **without** sending attack payloads. It is safe to run locally or in CI and catches missing security headers (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`), server version leaks, cookie flag issues, and information disclosures.
- **Active Scan (`zap-full-scan.py` / `zap-api-scan.py`)**: Actively sends fuzzing/injection payloads (SQLi, XSS, path traversal). Only run active scans against disposable local/staging environments—never production.

## 2. Running ZAP Locally with Docker

You do not need to install ZAP natively on your host machine. You can run the official container image (`ghcr.io/zaproxy/zaproxy:stable`).

### Important Docker Desktop for Linux Note (`host.docker.internal`)
If you use Docker Desktop on Linux, `--network host` routes `localhost` to the Docker VM rather than your host machine, causing `Connection refused` errors. Instead, bind your local service and pass `--add-host=host.docker.internal:host-gateway`, then target `http://host.docker.internal:<port>`.

### Step A: Start LockKeep Backends & Built Static Web Apps
1. Start `personal-api` on `:8000` and `org-api` on `:8001` (for example via `make dev-backend`).
2. Build and serve the static frontend bundles with Python's HTTP server (Vite's dev server blocks `Host: host.docker.internal` by default):
   ```bash
   npm run build
   python3 -m http.server 5183 --directory apps/personal/dist &
   python3 -m http.server 5184 --directory apps/org/dist &
   ```

### Step B: Run `zap-baseline.py` Against Each Target
Create an output directory (e.g., `/tmp/zap-reports`) and run:

```bash
# 1. Personal API
docker run --rm --add-host=host.docker.internal:host-gateway \
  -v /tmp/zap-reports:/zap/wrk:rw \
  ghcr.io/zaproxy/zaproxy:stable zap-baseline.py \
  -t http://host.docker.internal:8000/healthz \
  -r personal-api.html -J personal-api.json

# 2. Org API
docker run --rm --add-host=host.docker.internal:host-gateway \
  -v /tmp/zap-reports:/zap/wrk:rw \
  ghcr.io/zaproxy/zaproxy:stable zap-baseline.py \
  -t http://host.docker.internal:8001/healthz \
  -r org-api.html -J org-api.json

# 3. Personal Web App
docker run --rm --add-host=host.docker.internal:host-gateway \
  -v /tmp/zap-reports:/zap/wrk:rw \
  ghcr.io/zaproxy/zaproxy:stable zap-baseline.py \
  -t http://host.docker.internal:5183 \
  -r personal-web.html -J personal-web.json

# 4. Org Web App
docker run --rm --add-host=host.docker.internal:host-gateway \
  -v /tmp/zap-reports:/zap/wrk:rw \
  ghcr.io/zaproxy/zaproxy:stable zap-baseline.py \
  -t http://host.docker.internal:5184 \
  -r org-web.html -J org-web.json
```

## 3. Reading ZAP Results (`PASS` / `WARN` / `FAIL`)

- **PASS**: Checks that ran and found no issues.
- **WARN**: Medium/Low/Informational findings (such as missing frontend security headers) that did not cross the failure threshold.
- **FAIL**: High-severity issues or rules explicitly configured to fail the build.

### LockKeep Scan Findings & Remediations

1. **`personal-api` & `org-api`**:
   - Result: **PASS: 62, WARN: 0, FAIL: 0** (0 alerts in JSON).
   - `SecurityHeaders()` middleware in `lockkeep-backend/internal/httpapi/middleware.go` sets `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy`.

2. **`personal` & `org` Web Bundles**:
   - Result:
     - `personal`: **PASS: 56, WARN: 6, FAIL: 0**
     - `org`: **PASS: 57, WARN: 5, FAIL: 0**
   - Alerts observed when served from local static HTTP server:
     - `10038` — *Content Security Policy (CSP) Header Not Set* (Medium)
     - `10020` — *Missing Anti-clickjacking Header* (Medium)
     - `10021` — *X-Content-Type-Options Header Missing* (Low)
     - `10036` — *Server Leaks Version Information via "Server" HTTP Response Header Field* (Low — emitted by `python3 -m http.server`)
     - `10096` — *Timestamp Disclosure - Unix* (Low — bundled JS constants in `personal`)
     - `10109` — *Modern Web Application* (Informational)
   - **Fix Applied**: Added `vercel.json` header policies in `apps/personal/vercel.json`, `apps/org/vercel.json`, and `apps/admin/vercel.json` setting `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.
