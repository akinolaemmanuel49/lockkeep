import { useState, type FormEvent } from "react";
import {
  Banner,
  Button,
  Field,
  Icon,
  Input,
  PasswordInput,
  type IconName,
} from "@lockkeep/ui";
import { errorMessage } from "@lockkeep/core";
import { useSession } from "../session";
import { PERSONAL_APP_URL } from "../api";

export function AuthScreen() {
  const { login, loginMfa, register, bootError } = useSession();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [error, setError] = useState<string | null>(bootError);
  const [submitting, setSubmitting] = useState(false);

  const features: Array<{ icon: IconName; title: string; body: string }> = [
    {
      icon: "users",
      title: "Organizations with real roles",
      body: "One account, many organizations, a different role in each.",
    },
    {
      icon: "database",
      title: "Versioned secret paths",
      body: "HashiCorp-style paths keep every value and its history.",
    },
    {
      icon: "activity",
      title: "Audit by default",
      body: "Every read, write and membership change is recorded.",
    },
  ];

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mfaToken) {
        await loginMfa(mfaToken, mfaCode.trim());
        return;
      }
      if (mode === "login") {
        const res = await login(email.trim(), password);
        if (res.mfaRequired && res.mfaToken) {
          setMfaToken(res.mfaToken);
        }
      } else {
        await register(email.trim(), password, displayName.trim());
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
            <Icon name="building" size={17} />
          </span>
          <div>
            <div className="brand-name">LockKeep</div>
            <div className="brand-sub">For organizations</div>
          </div>
        </div>
        <div>
          <p className="aside-copy">Shared secrets, clear ownership.</p>
          <p className="aside-sub">
            A home for team credentials, API keys and configuration — with
            versioning, roles and an audit trail that your security team will
            actually like.
          </p>
          <div className="auth-features">
            {features.map((f) => (
              <div className="auth-feature" key={f.title}>
                <span className="fi">
                  <Icon name={f.icon} size={15} />
                </span>
                <div>
                  <div style={{ fontWeight: 600, color: "#fff" }}>{f.title}</div>
                  <div style={{ color: "rgba(255,255,255,.62)" }}>{f.body}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="small" style={{ color: "rgba(255,255,255,.45)" }}>
          Server-managed envelope encryption · Comprehensive audit log
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <div className="row" style={{ gap: 8 }}>
            <span className="brand-mark">
              <Icon name="building" size={16} />
            </span>
            <div className="grow">
              <div className="brand-name">LockKeep Organizations</div>
              <div className="brand-sub">Sign in to your shared vault</div>
            </div>
          </div>

          <div className="tabs" role="tablist" style={{ width: "100%" }}>
            <button
              type="button"
              role="tab"
              className="tab"
              aria-selected={mode === "login"}
              style={{ flex: 1 }}
              onClick={() => setMode("login")}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              className="tab"
              aria-selected={mode === "register"}
              style={{ flex: 1 }}
              onClick={() => setMode("register")}
            >
              Create account
            </button>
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
                  Two-factor authentication is enabled. Enter your 6-digit
                  authenticator code or a recovery code.
                </Banner>
                <Field label="Verification code" htmlFor="org-mfa">
                  <Input
                    id="org-mfa"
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
                  Back to sign in
                </Button>
              </>
            ) : (
              <>
                {mode === "register" && (
                  <Field label="Display name" htmlFor="org-name">
                    <Input
                      id="org-name"
                      autoComplete="name"
                      placeholder="Ada Lovelace"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  </Field>
                )}
                <Field label="Email" htmlFor="org-email">
                  <Input
                    id="org-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>
                <Field
                  label="Password"
                  htmlFor="org-password"
                  hint={
                    mode === "register"
                      ? "Your account works across personal and organization vaults."
                      : undefined
                  }
                >
                  <PasswordInput
                    id="org-password"
                    required
                    minLength={8}
                    autoComplete={
                      mode === "register" ? "new-password" : "current-password"
                    }
                    placeholder="••••••••••••"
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
                  {mode === "login" ? "Sign in" : "Create account"}
                </Button>
              </>
            )}
          </form>

          <div className="auth-alt">
            Looking for your personal passwords?{" "}
            <a href={PERSONAL_APP_URL}>Open LockKeep Personal →</a>
          </div>
        </div>
      </main>
    </div>
  );
}
