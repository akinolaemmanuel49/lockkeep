import { useState, type FormEvent, type ReactNode } from "react";
import {
  Badge,
  Banner,
  Button,
  Field,
  Icon,
  Input,
  PasswordInput,
  Spinner,
  type IconName,
} from "@lockkeep/ui";
import { errorMessage } from "@lockkeep/core";
import { useSession } from "../session";
import { useVault } from "../vault";
import { passwordStrength } from "../itemFields";
import { ORG_APP_URL } from "../api";

function AuthAside({
  headline,
  sub,
  features,
}: {
  headline: string;
  sub: string;
  features: Array<{ icon: IconName; title: string; body: string }>;
}) {
  return (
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
          <div className="brand-sub">Personal vault</div>
        </div>
      </div>
      <div>
        <p className="aside-copy">{headline}</p>
        <p className="aside-sub">{sub}</p>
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
        Zero-knowledge by design · Built for the browser
      </div>
    </aside>
  );
}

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
      <AuthAside
        headline="Every password, quietly kept."
        sub="A vault only you can unlock — with autofill that follows you to every login page."
        features={[
          {
            icon: "fingerprint",
            title: "Zero-knowledge encryption",
            body: "Your master key is derived on-device. We only ever store ciphertext.",
          },
          {
            icon: "globe",
            title: "Autofill everywhere",
            body: "Save and fill credentials with the LockKeep browser extension.",
          },
          {
            icon: "sparkles",
            title: "Cards, notes & keys",
            body: "Logins, payment cards, secure notes, identities, API and SSH keys.",
          },
        ]}
      />
      <main className="auth-main">
        <div className="auth-card">
          <div className="row" style={{ gap: 8 }}>
            <span className="brand-mark">
              <Icon name="shieldCheck" size={16} />
            </span>
            <div className="grow">
              <div className="brand-name">LockKeep Personal</div>
              <div className="brand-sub">Sign in to your vault</div>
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
                <Field label="Verification code" htmlFor="mfa-code">
                  <Input
                    id="mfa-code"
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
                  <Field label="Display name" htmlFor="name">
                    <Input
                      id="name"
                      autoComplete="name"
                      placeholder="Ada Lovelace"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  </Field>
                )}
                <Field label="Email" htmlFor="email">
                  <Input
                    id="email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>
                <Field
                  label="Account password"
                  htmlFor="password"
                  hint={
                    mode === "register"
                      ? "At least 8 characters. Separate from your vault master password."
                      : undefined
                  }
                >
                  <PasswordInput
                    id="password"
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
            Managing a team?{" "}
            <a href={ORG_APP_URL}>Open LockKeep for organizations →</a>
          </div>
        </div>
      </main>
    </div>
  );
}

function AuthFrame({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="auth-main" style={{ minHeight: "100vh" }}>
      <div className="auth-card">
        <div className="center" style={{ flexDirection: "column", gap: 10 }}>
          <span
            className="brand-mark"
            style={{ width: 44, height: 44, borderRadius: 14 }}
          >
            <Icon name="lock" size={21} />
          </span>
          <div style={{ textAlign: "center" }}>
            <div className="title-xl">{title}</div>
            <div className="muted" style={{ marginTop: 4 }}>
              {subtitle}
            </div>
          </div>
        </div>
        {children}
        {footer}
      </div>
    </div>
  );
}

export function OnboardingScreen() {
  const { profile, logout } = useSession();
  const { setup, busy, busyLabel } = useVault();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const strength = passwordStrength(password);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 12) {
      setError("Use at least 12 characters for your master password.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    try {
      await setup(password);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <AuthFrame
      title="Create your vault"
      subtitle={
        <>
          Welcome, {profile?.displayName}. One more step before your first
          secret.
        </>
      }
      footer={
        <div className="auth-alt">
          Signed in as {profile?.displayName} ·{" "}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={logout}
            style={{ height: "auto", padding: 0 }}
          >
            Use another account
          </button>
        </div>
      }
    >
      <Banner tone="accent" icon="fingerprint">
        Your <strong>master password</strong> unlocks the vault and never leaves
        this device. It is different from your account password, and it cannot
        be recovered — not even by us.
      </Banner>

      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}

      <form className="stack" onSubmit={submit}>
        <Field label="Master password" htmlFor="master">
          <PasswordInput
            id="master"
            autoFocus
            autoComplete="new-password"
            placeholder="A long, memorable passphrase"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {password && (
          <div className="row small">
            <Badge tone={strength.tone}>{strength.label}</Badge>
            <span className="subtle">
              Aim for four or more words, or 20+ random characters.
            </span>
          </div>
        )}
        <Field label="Confirm master password" htmlFor="confirm">
          <PasswordInput
            id="confirm"
            autoComplete="new-password"
            placeholder="Type it again"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          block
          loading={busy}
        >
          {busy ? busyLabel : "Create vault"}
        </Button>
      </form>
    </AuthFrame>
  );
}

export function UnlockScreen() {
  const { profile, logout } = useSession();
  const { unlock, busy, busyLabel } = useVault();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await unlock(password);
    } catch (err) {
      const message = errorMessage(err);
      setError(
        message === "invalid vault password"
          ? "That master password is not correct."
          : message,
      );
      setPassword("");
    }
  };

  return (
    <AuthFrame
      title="Vault locked"
      subtitle={
        <span className="row" style={{ justifyContent: "center" }}>
          <Badge tone="neutral" dot>
            {profile?.displayName}
          </Badge>
        </span>
      }
      footer={
        <div className="auth-alt">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={logout}
            style={{ height: "auto", padding: 0 }}
          >
            Sign out
          </button>
          <span className="subtle"> · Locks automatically after 15 minutes</span>
        </div>
      }
    >
      {busy ? (
        <div className="center" style={{ padding: "26px 0" }}>
          <Spinner label={busyLabel} />
        </div>
      ) : (
        <form className="stack" onSubmit={submit}>
          {error && (
            <Banner tone="danger" icon="alert">
              {error}
            </Banner>
          )}
          <Field label="Master password" htmlFor="unlock">
            <PasswordInput
              id="unlock"
              autoFocus
              autoComplete="current-password"
              placeholder="Unlock your vault"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            block
            disabled={!password}
          >
            Unlock vault
          </Button>
        </form>
      )}
      <Banner tone="neutral" icon="info">
        Forgot your master password? It cannot be reset. Sign out to start a new
        vault, but existing items will be unrecoverable.
      </Banner>
    </AuthFrame>
  );
}
