import { useState, type FormEvent, type ReactNode } from "react";
import { Banner, Button, Field, Input, PasswordInput } from "./components";
import { Icon, type IconName } from "./icons";

export interface AuthFeature {
  icon: IconName;
  title: string;
  body: string;
}

export interface AccountAuthScreenProps {
  brandSub: string;
  headline: string;
  sub: string;
  footerNote: string;
  features?: AuthFeature[];
  asideIcon: IconName;
  cardTitle: string;
  cardSub: string;
  cardIcon?: IconName;
  allowRegister?: boolean;
  emailId?: string;
  passwordId?: string;
  nameId?: string;
  mfaId?: string;
  passwordHint?: string;
  bootError?: string | null;
  formatError: (err: unknown) => string;
  onLogin: (
    email: string,
    password: string,
  ) => Promise<{ mfaRequired: boolean; mfaToken?: string }>;
  onLoginMfa: (mfaToken: string, code: string) => Promise<void>;
  onRegister?: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<void>;
  footer?: ReactNode;
}

export function AccountAuthScreen({
  brandSub,
  headline,
  sub,
  footerNote,
  features,
  asideIcon,
  cardTitle,
  cardSub,
  cardIcon = asideIcon,
  allowRegister = false,
  emailId = "auth-email",
  passwordId = "auth-password",
  nameId = "auth-name",
  mfaId = "auth-mfa",
  passwordHint = "Separate from your vault master password. At least 8 characters.",
  bootError = null,
  formatError,
  onLogin,
  onLoginMfa,
  onRegister,
  footer,
}: AccountAuthScreenProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [error, setError] = useState<string | null>(bootError);
  const [submitting, setSubmitting] = useState(false);

  const isRegister = allowRegister && mode === "register";

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mfaToken) {
        await onLoginMfa(mfaToken, mfaCode.trim());
        return;
      }
      if (!isRegister) {
        const res = await onLogin(email.trim(), password);
        if (res.mfaRequired && res.mfaToken) {
          setMfaToken(res.mfaToken);
        }
      } else if (onRegister) {
        await onRegister(email.trim(), password, displayName.trim());
      }
    } catch (err) {
      setError(formatError(err));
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
            <Icon name={asideIcon} size={17} />
          </span>
          <div>
            <div className="brand-name">LockKeep</div>
            <div className="brand-sub">{brandSub}</div>
          </div>
        </div>
        <div>
          <p className="aside-copy">{headline}</p>
          <p className="aside-sub">{sub}</p>
          {features && features.length > 0 && (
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
          )}
        </div>
        <div className="small" style={{ color: "rgba(255,255,255,.45)" }}>
          {footerNote}
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <div className="row" style={{ gap: 8 }}>
            <span className="brand-mark">
              <Icon name={cardIcon} size={16} />
            </span>
            <div className="grow">
              <div className="brand-name">{cardTitle}</div>
              <div className="brand-sub">{cardSub}</div>
            </div>
          </div>

          {allowRegister && !mfaToken && (
            <div className="tabs" role="tablist" style={{ width: "100%" }}>
              <button
                type="button"
                role="tab"
                className="tab"
                style={{ flex: 1 }}
                aria-selected={mode === "login"}
                onClick={() => {
                  setError(null);
                  setMode("login");
                }}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                className="tab"
                style={{ flex: 1 }}
                aria-selected={mode === "register"}
                onClick={() => {
                  setError(null);
                  setMode("register");
                }}
              >
                Create account
              </button>
            </div>
          )}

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
                <Field label="Verification code" htmlFor={mfaId}>
                  <Input
                    id={mfaId}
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
                    setError(null);
                  }}
                >
                  Back to sign in
                </Button>
              </>
            ) : (
              <>
                {isRegister && (
                  <Field label="Display name" htmlFor={nameId}>
                    <Input
                      id={nameId}
                      autoComplete="name"
                      placeholder="Ada Lovelace"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  </Field>
                )}
                <Field label="Email" htmlFor={emailId}>
                  <Input
                    id={emailId}
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>
                <Field
                  label="Account password"
                  htmlFor={passwordId}
                  hint={isRegister ? passwordHint : undefined}
                >
                  <PasswordInput
                    id={passwordId}
                    autoComplete={
                      isRegister ? "new-password" : "current-password"
                    }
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
                  disabled={
                    !email ||
                    !password ||
                    (isRegister && (!displayName.trim() || password.length < 8))
                  }
                >
                  {isRegister ? "Create account" : "Sign in"}
                </Button>
              </>
            )}
          </form>

          {footer}
        </div>
      </main>
    </div>
  );
}

