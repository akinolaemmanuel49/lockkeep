import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Badge,
  Banner,
  Button,
  Field,
  Icon,
  IconButton,
  Input,
  PasswordInput,
  Spinner,
} from "@lockkeep/ui";
import {
  decryptItems,
  deriveKeys,
  encryptFields,
  errorMessage,
  exportVaultKey,
  hostOf,
  importVaultKey,
  matchItemToHost,
  type DecryptedItem,
  type LoginFields,
  type MeResult,
} from "@lockkeep/core";
import { api, PERSONAL_APP_URL, tokens } from "../../lib/api";
import {
  SESSION_TTL_MS,
  type CapturedLogin,
  type RuntimeMessage,
  type VaultSession,
} from "../../lib/messages";

type Phase =
  | "loading"
  | "anon"
  | "novault"
  | "locked"
  | "unlocked";

export function App() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [me, setMe] = useState<MeResult | null>(null);
  const [items, setItems] = useState<DecryptedItem[]>([]);
  const [key, setKey] = useState<CryptoKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("Working…");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<{ id?: number; url?: string }>({});
  const [captures, setCaptures] = useState<CapturedLogin[]>([]);

  const refreshCaptures = useCallback(async () => {
    try {
      const res = (await browser.runtime.sendMessage({
        type: "LK_PENDING",
      } satisfies RuntimeMessage)) as { captures?: CapturedLogin[] };
      setCaptures(res?.captures ?? []);
    } catch {
      setCaptures([]);
    }
  }, []);

  const loadTab = useCallback(async () => {
    try {
      const [active] = await browser.tabs.query({
        active: true,
        currentWindow: true,
      });
      setTab({ id: active?.id, url: active?.url });
    } catch {
      setTab({});
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await loadTab();
      await refreshCaptures();
      if (!tokens.get()) {
        void browser.runtime
          .sendMessage({ type: "LK_CLEAR_SESSION" } satisfies RuntimeMessage)
          .catch(() => {});
        if (!cancelled) setPhase("anon");
        return;
      }
      try {
        const res = (await browser.runtime.sendMessage({
          type: "LK_GET_SESSION",
        } satisfies RuntimeMessage)) as { session?: VaultSession | null };
        if (res?.session) {
          const importedKey = await importVaultKey(res.session.keyHex);
          if (cancelled) return;
          setMe(res.session.me);
          setItems(res.session.items);
          setKey(importedKey);
          setPhase("unlocked");
          return;
        }
      } catch {
        // Fall through to normal auth/locked check if session restore fails.
      }
      try {
        const result = await api.me();
        if (cancelled) return;
        setMe(result);
        setPhase(result.vault.hasVault ? "locked" : "novault");
      } catch {
        api.logout();
        if (!cancelled) setPhase("anon");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadTab, refreshCaptures]);

  const host = hostOf(tab.url);

  const loginItems = useMemo(
    () => items.filter((item) => item.type === "login" && !item.archived),
    [items],
  );

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = loginItems.filter((item) => {
      if (!q) return true;
      const meta = item.metadata ?? {};
      return [item.name, String(meta.username ?? ""), String(meta.url ?? "")]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
    if (!host) return list;
    return [...list].sort((a, b) => {
      const am = matchItemToHost(a, host) ? 0 : 1;
      const bm = matchItemToHost(b, host) ? 0 : 1;
      return am - bm || a.name.localeCompare(b.name);
    });
  }, [loginItems, query, host]);

  const signOut = () => {
    api.logout();
    void browser.runtime
      .sendMessage({ type: "LK_CLEAR_SESSION" } satisfies RuntimeMessage)
      .catch(() => {});
    setMe(null);
    setItems([]);
    setKey(null);
    setPhase("anon");
  };

  const lock = () => {
    void browser.runtime
      .sendMessage({ type: "LK_CLEAR_SESSION" } satisfies RuntimeMessage)
      .catch(() => {});
    setKey(null);
    setItems([]);
    setPhase("locked");
  };

  const unlock = async (password: string) => {
    setBusy(true);
    setBusyLabel("Deriving vault key…");
    setError(null);
    try {
      const kdf = await api.getKDF();
      const derived = await deriveKeys(password, kdf, { extractable: true });
      setBusyLabel("Verifying…");
      const res = await api.verifyVault(derived.verificationHash);
      setBusyLabel("Decrypting items…");
      const decrypted = await decryptItems(res.items, derived.encryptionKey);
      const currentMe = me ?? (await api.me());
      const keyHex = await exportVaultKey(derived.encryptionKey);
      await browser.runtime.sendMessage({
        type: "LK_SET_SESSION",
        session: {
          keyHex,
          items: decrypted,
          me: currentMe,
          expiresAt: Date.now() + SESSION_TTL_MS,
        },
      } satisfies RuntimeMessage);
      setMe(currentMe);
      setKey(derived.encryptionKey);
      setItems(decrypted);
      setPhase("unlocked");
    } catch (err) {
      const message = errorMessage(err);
      setError(
        message === "invalid vault password"
          ? "That master password is not correct."
          : message,
      );
    } finally {
      setBusy(false);
    }
  };

  const fill = async (item: DecryptedItem) => {
    const fields = item.fields as LoginFields;
    if (!tab.id) {
      setStatus("No active tab to fill.");
      return;
    }
    try {
      const res = (await browser.tabs.sendMessage(tab.id, {
        type: "LK_FILL",
        username: fields.username ?? "",
        password: fields.password ?? "",
      } satisfies RuntimeMessage)) as { ok?: boolean };
      if (res?.ok) {
        setStatus("Filled on this page.");
        window.setTimeout(() => window.close(), 550);
      } else {
        setStatus("No password field found on this page.");
      }
    } catch {
      setStatus("This page cannot be filled. Open a login form and try again.");
    }
  };

  const copyPassword = async (item: DecryptedItem) => {
    const fields = item.fields as LoginFields;
    try {
      await navigator.clipboard.writeText(fields.password ?? "");
      setStatus("Password copied.");
    } catch {
      setStatus("Clipboard access was denied.");
    }
  };

  const saveCapture = async (capture: CapturedLogin) => {
    if (!key) return;
    setBusy(true);
    setBusyLabel("Saving login…");
    try {
      const fields: LoginFields = {
        username: capture.username,
        password: capture.password,
        url: capture.url,
        notes: "",
      };
      const secret = await encryptFields(fields, key);
      const created = await api.createItem({
        type: "login",
        name: hostOf(capture.url) || "New login",
        metadata: {
          url: capture.url,
          username: capture.username,
        },
        secret,
      });
      const nextItems = [{ ...created, fields }, ...items];
      setItems(nextItems);
      await browser.runtime.sendMessage({
        type: "LK_UPDATE_SESSION_ITEMS",
        items: nextItems,
      } satisfies RuntimeMessage);
      await browser.runtime.sendMessage({
        type: "LK_DISMISS_CAPTURE",
        id: capture.id,
      } satisfies RuntimeMessage);
      await refreshCaptures();
      setStatus("Login saved to your vault.");
    } catch (err) {
      setStatus(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const dismissCapture = async (capture: CapturedLogin) => {
    await browser.runtime.sendMessage({
      type: "LK_DISMISS_CAPTURE",
      id: capture.id,
    } satisfies RuntimeMessage);
    await refreshCaptures();
  };

  return (
    <div className="popup-shell">
      <header className="popup-head">
        <span className="brand-mark" style={{ width: 30, height: 30, borderRadius: 9 }}>
          <Icon name="shieldCheck" size={15} />
        </span>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="brand-name">LockKeep</div>
          <div className="brand-sub truncate">
            {me?.profile.displayName ?? "Personal vault"}
          </div>
        </div>
        {phase === "unlocked" && (
          <IconButton icon="lock" label="Lock vault" onClick={lock} />
        )}
        {phase !== "loading" && phase !== "anon" && (
          <IconButton icon="logout" label="Sign out" onClick={signOut} />
        )}
      </header>

      <div className="popup-body">
        {status && (
          <div className="small" style={{ marginBottom: 10 }}>
            <Banner tone="accent" icon="info">
              {status}
            </Banner>
          </div>
        )}

        {phase === "loading" && (
          <div className="center" style={{ padding: "30px 0" }}>
            <Spinner label="Opening vault…" />
          </div>
        )}

        {phase === "anon" && <LoginForm onDone={(result) => {
          setMe(result);
          setPhase(result.vault.hasVault ? "locked" : "novault");
        }} />}

        {phase === "novault" && (
          <div className="stack">
            <Banner tone="accent" icon="fingerprint">
              Your personal vault is not set up yet. Open LockKeep Personal to
              create your master password.
            </Banner>
            <Button
              variant="primary"
              block
              icon="external"
              onClick={() => window.open(`${PERSONAL_APP_URL}`, "_blank", "noopener")}
            >
              Open LockKeep Personal
            </Button>
          </div>
        )}

        {phase === "locked" && (
          <UnlockForm busy={busy} busyLabel={busyLabel} error={error} onUnlock={unlock} />
        )}

        {phase === "unlocked" && (
          <div className="stack">
            <div className="row small">
              <Icon name="globe" size={13} style={{ color: "var(--text-subtle)" }} />
              <span className="subtle truncate grow">{host || "No active site"}</span>
              {host && <Badge tone="neutral">{host}</Badge>}
            </div>

            {captures.length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                {captures.map((capture) => (
                  <div className="popup-capture" key={capture.id}>
                    <div className="small" style={{ fontWeight: 600 }}>
                      Save login for {hostOf(capture.url) || "this site"}?
                    </div>
                    <div className="small subtle truncate" style={{ marginBottom: 7 }}>
                      {capture.username || "no username"}
                    </div>
                    <div className="row">
                      <Button
                        size="sm"
                        variant="primary"
                        icon="plus"
                        loading={busy}
                        onClick={() => void saveCapture(capture)}
                      >
                        Save
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void dismissCapture(capture)}
                      >
                        Dismiss
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <Input
              placeholder="Search logins…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />

            {loginItems.length === 0 ? (
              <div className="center small muted" style={{ padding: "22px 0", textAlign: "center" }}>
                No logins yet. Save one from a login page or add it in the web app.
              </div>
            ) : (
              <div className="stack" style={{ gap: 2 }}>
                {visibleItems.map((item) => {
                  const fields = item.fields as LoginFields;
                  const meta = item.metadata ?? {};
                  const matches = host ? matchItemToHost(item, host) : false;
                  return (
                    <div className="popup-item" key={item.id}>
                      <span className={`type-dot type-${item.type}`} />
                      <button
                        type="button"
                        className="grow"
                        style={{
                          background: "none",
                          border: 0,
                          padding: 0,
                          textAlign: "left",
                          cursor: "pointer",
                          minWidth: 0,
                        }}
                        onClick={() => void fill(item)}
                        title="Fill this login"
                      >
                        <div className="name">{item.name}</div>
                        <div className="host">
                          {fields.username || String(meta.url ?? "") || "login"}
                        </div>
                      </button>
                      {matches && <Badge tone="success">Match</Badge>}
                      <IconButton
                        icon="copy"
                        label="Copy password"
                        onClick={() => void copyPassword(item)}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <footer className="popup-foot">
        <Button
          size="sm"
          variant="ghost"
          icon="external"
          onClick={() => window.open(PERSONAL_APP_URL, "_blank", "noopener")}
        >
          Open vault
        </Button>
        <div className="grow" />
        <span className="small subtle">Zero-knowledge</span>
      </footer>
    </div>
  );
}

function LoginForm({ onDone }: { onDone: (me: MeResult) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login({ email: email.trim(), password });
      onDone(await api.me());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="stack" onSubmit={submit}>
      <div className="small muted">
        Sign in with your LockKeep account. Your account password is separate from
        your vault master password.
      </div>
      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}
      <Field label="Email">
        <Input
          type="email"
          autoComplete="email"
          autoFocus
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <Field label="Account password">
        <PasswordInput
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
        loading={busy}
        disabled={!email || !password}
      >
        Sign in
      </Button>
      <div className="small subtle center">
        Need an account?{" "}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ height: "auto", padding: 0 }}
          onClick={() => window.open(PERSONAL_APP_URL, "_blank", "noopener")}
        >
          Create one in the web app
        </button>
      </div>
    </form>
  );
}

function UnlockForm({
  busy,
  busyLabel,
  error,
  onUnlock,
}: {
  busy: boolean;
  busyLabel: string;
  error: string | null;
  onUnlock: (password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await onUnlock(password);
  };

  return (
    <form className="stack" onSubmit={submit}>
      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}
      <div className="center" style={{ padding: "6px 0" }}>
        <span className="brand-mark" style={{ width: 40, height: 40, borderRadius: 12 }}>
          <Icon name="lock" size={19} />
        </span>
      </div>
      <div className="small muted center" style={{ textAlign: "center" }}>
        Unlock with your master password. It never leaves this device.
      </div>
      <Field label="Master password">
        <PasswordInput
          autoFocus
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
        loading={busy}
        disabled={!password}
      >
        {busy ? busyLabel : "Unlock vault"}
      </Button>
    </form>
  );
}
