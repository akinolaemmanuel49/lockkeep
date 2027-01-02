# LockKeep Feature Roadmap & Suggestions

This document outlines prioritized feature recommendations across LockKeep Personal, Organizations, Browser Extension, Admin Console, Mobile Apps, and Platform Security.

## 1. Security & Cryptography
- **Passkeys / WebAuthn MFA & Passwordless Unlock**: Support FIDO2/WebAuthn hardware keys and platform authenticators alongside TOTP.
- **Breach & Reuse Watchtower**: Offline k-anonymity (HIBP-style range API) password breach checks and duplicate/weak password scoring across vault items.
- **Emergency Access / Vault Recovery**: Cryptographic shamir-secret-sharing or designated trusted contact recovery for Personal Vaults.
- **Automatic Clipboard Auto-Clear**: Configurable clipboard wipe timer (e.g., 30s) in Personal web, Extension, and Mobile apps after copying secrets.
- **CI Active ZAP Gate**: Add scheduled `zap-api-scan.py` (with OpenAPI spec) and `zap-baseline.py` checks in GitHub Actions against ephemeral staging containers.

## 2. Personal Vault & Browser Extension
- **Vault Folders & Tags**: Hierarchical folders and multi-tag filtering in addition to item type tabs.
- **Secure File & Document Attachments**: Client-side AES-GCM encrypted file attachments (e.g., recovery PDFs, SSH certs) with chunked upload.
- **Extension Passkey & TOTP Auto-Submit**: Inline TOTP code badge on detected 2FA inputs and keyboard shortcut (`Ctrl+Shift+L`) quick-fill switcher.
- **Auto-Lock Policies**: Configurable idle timeout, lock-on-browser-close, and lock-on-sleep settings synced locally.

## 3. Organizations & CI/CD
- **Secret Approval Workflows (Just-in-Time Access)**: Two-person approval for reading or promoting production environment secrets.
- **Dynamic / Ephemeral Database & Cloud Leases**: Short-lived PostgreSQL, AWS STS, or GCP token generation with automatic revocation.
- **Webhook & SIEM Audit Streaming**: Real-time audit log export to Datadog, Splunk, S3, or Slack/PagerDuty on sensitive events (`secret.read`, `member.role_changed`, `token.created`).
- **Kubernetes Operator / CSI Driver**: Sync LockKeep Org secrets directly into Kubernetes `Secret` objects or ephemeral tmpfs volumes.

## 4. Admin Console & Operations
- **Prometheus `/metrics` & OpenTelemetry**: Optional `/metrics` endpoint (protected by bearer token) for Grafana dashboards alongside the built-in Admin Console.
- **Audit Anomaly Alerts**: Aggregate rate-limit spike and 4xx/5xx error-rate alerts without exposing user or secret identifiers.

## 5. Mobile Apps (`apps/mobile-personal` & `apps/mobile-org`)
- **Biometric Unlock (`expo-local-authentication`) + `expo-secure-store`**: Hardware-backed vault key wrapping for instant Face ID / Touch ID / Fingerprint unlock.
- **OS Autofill Provider Integration**: Native iOS `ASAuthorizationController` / Android AutofillService extensions backed by the encrypted local vault cache.
- **Offline Read-Only Vault Cache**: Encrypted local SQLite/SecureStore snapshot for viewing credentials without network connectivity.
