import { useState, type FormEvent } from "react";
import {
  Banner,
  Button,
  Field,
  Icon,
  Input,
  PasswordInput,
} from "@lockkeep/ui";
import { errorMessage } from "@lockkeep/core";
import { useSession } from "../session";
import { ORG_APP_URL, PERSONAL_APP_URL } from "../api";

export function AuthScreen() {
  const { login, loginMfa, bootError } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [error, setError] = useState<string | null>(bootError);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mfaToken) {
        await loginMfa(mfaToken, mfaCode.trim());
        return;
      }
      const res = await login(email.trim(), password);
      if (res.mfaRequired && res.mfaToken) {
        setMfaToken(res.mfaToken);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-layout">
      <aside className="auth-aside">
        <div className="row">
          <span
            className="brand-mark"
            style={{ background: "rgba(255,255,255,.14)", boxShadow: "none" }}
          >
            <Icon name="shieldCheck" size={17} />
          </span>
          <div>
            <div className="brand-name">LockKeep</div>
            <div className="brand-sub">Platform Admin</div>
          </div>
        </div>
        <div>
          <p className="aside-copy">Operational visibility without secret access.</p>
          <p className="aside-sub">
            Monitor CPU, memory, HTTP throughput, storage footprint, and
            platform-wide UI appearance — with zero visibility into user or
            organization secrets.
          </p>
        </div>
        <div className="small" style={{ color: "rgba(255,255,255,.45)" }}>
          Restricted to ADMIN_EMAILS allowlist
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <div className="row" style={{ gap: 8 }}>
            <span className="brand-mark">
              <Icon name="shieldCheck" size={16} />
            </span>
            <div className="grow">
              <div className="brand-name">LockKeep Admin</div>
              <div className="brand-sub">Sign in with an administrator account</div>
            </div>
          </div>

          {error && (
            <Banner tone="danger" icon="alert">
              {error}
            </Banner>
          )}

          <form className="stack" onSubmit={onSubmit}>
            {mfaToken ? (
              <>
                <Banner tone="accent" icon="shieldCheck">
                  Enter your 6-digit authenticator code or a recovery code.
                </Banner>
                <Field label="Verification code" htmlFor="admin-mfa">
                  <Input
                    id="admin-mfa"
                    autoFocus
                    className="mono"
                    placeholder="123456 or XXXXX-XXXXX"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                  />
                </Field>
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  block
                  loading={submitting}
                  disabled={!mfaCode.trim()}
                >
                  Verify & sign in
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setMfaToken(null);
                    setMfaCode("");
                  }}
                >
                  Back
                </Button>
              </>
            ) : (
              <>
                <Field label="Admin email" htmlFor="admin-email">
                  <Input
                    id="admin-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="admin@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>
                <Field label="Account password" htmlFor="admin-password">
                  <PasswordInput
                    id="admin-password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </Field>
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  block
                  loading={submitting}
                >
                  Sign in
                </Button>
              </>
            )}
          </form>

          <div className="auth-alt">
            <a href={PERSONAL_APP_URL}>Personal Vault</a> ·{" "}
            <a href={ORG_APP_URL}>Organizations</a>
          </div>
        </div>
      </main>
    </div>
  );
}
