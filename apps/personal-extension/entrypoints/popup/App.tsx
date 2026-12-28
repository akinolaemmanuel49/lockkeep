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
  itemAAD,
  matchItemToHost,
  type DecryptedItem,
  type LoginFields,
  type MeResult,
} from "@lockkeep/core";
import {
  api,
  DEFAULT_PERSONAL_API_URL,
  getConfiguredApiUrl,
  PERSONAL_APP_URL,
  setConfiguredApiUrl,
  tokens,
} from "../../lib/api";
import {
  SESSION_TTL_MS,
  type CapturedLogin,
  type RuntimeMessage,
  type VaultSession,
} from "../../lib/messages";

type Phase = "loading" | "anon" | "novault" | "locked" | "unlocked";
type PopupView = "vault" | "generator" | "settings" | "edit";

export function App() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [view, setView] = useState<PopupView>("vault");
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
  const [editingItem, setEditingItem] = useState<DecryptedItem | null>(null);
  const [totpTick, setTotpTick] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = window.setInterval(
      () => setTotpTick(Math.floor(Date.now() / 1000)),
      1000,
    );
    return () => window.clearInterval(id);
  }, []);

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
        void api.logout();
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
    if (!tab.url) return list;
    return [...list].sort((a, b) => {
      const am = matchItemToHost(a, tab.url!) ? 0 : 1;
      const bm = matchItemToHost(b, tab.url!) ? 0 : 1;
      return am - bm || a.name.localeCompare(b.name);
    });
  }, [loginItems, query, tab.url]);

  const signOut = () => {
    void api.logout();
    void browser.runtime
      .sendMessage({ type: "LK_CLEAR_SESSION" } satisfies RuntimeMessage)
      .catch(() => {});
    setMe(null);
    setItems([]);
    setKey(null);
    setView("vault");
    setPhase("anon");
  };

  const lock = () => {
    void browser.runtime
      .sendMessage({ type: "LK_CLEAR_SESSION" } satisfies RuntimeMessage)
      .catch(() => {});
    setKey(null);
    setItems([]);
    setView("vault");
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

  const syncSessionItems = async (nextItems: DecryptedItem[]) => {
    setItems(nextItems);
    await browser.runtime.sendMessage({
      type: "LK_UPDATE_SESSION_ITEMS",
      items: nextItems,
    } satisfies RuntimeMessage);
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

  const copyText = async (val: string, label: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setStatus(`${label} copied.`);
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
      await syncSessionItems([{ ...created, fields }, ...items]);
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

  const updateLoginItem = async (
    item: DecryptedItem,
    name: string,
    fields: LoginFields,
  ) => {
    if (!key) return;
    setBusy(true);
    try {
      const secret = await encryptFields(fields, key, itemAAD(item.id));
      const updated = await api.updateItem(item.id, {
        type: "login",
        name: name.trim(),
        metadata: {
          ...(item.metadata ?? {}),
          url: fields.url ?? "",
          username: fields.username ?? "",
        },
        secret,
        favorite: item.favorite,
        archived: item.archived,
      });
      const next = items.map((it) =>
        it.id === item.id ? { ...updated, fields } : it,
      );
      await syncSessionItems(next);
      setEditingItem(null);
      setView("vault");
      setStatus("Login updated.");
    } catch (err) {
      setStatus(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const deleteLoginItem = async (item: DecryptedItem) => {
    setBusy(true);
    try {
      await api.deleteItem(item.id);
      await syncSessionItems(items.filter((it) => it.id !== item.id));
      setEditingItem(null);
      setView("vault");
      setStatus("Login deleted.");
    } catch (err) {
      setStatus(errorMessage(err));
    } finally {
      setBusy(false);
    }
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
          <>
            <IconButton
              icon="key"
              label="Password generator"
              onClick={() => setView(view === "generator" ? "vault" : "generator")}
            />
            <IconButton
              icon="lock"
              label="Lock vault"
              onClick={lock}
            />
          </>
        )}
        <IconButton
          icon="settings"
          label="Extension settings"
          onClick={() => setView(view === "settings" ? "vault" : "settings")}
        />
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

        {view === "settings" ? (
          <SettingsView
            onSaved={() => {
              setView("vault");
              setStatus("API URL updated.");
            }}
            onBack={() => setView("vault")}
          />
        ) : view === "generator" ? (
          <GeneratorView
            onCopy={(pw) => void copyText(pw, "Generated password")}
            onBack={() => setView("vault")}
          />
        ) : view === "edit" && editingItem ? (
          <EditLoginView
            item={editingItem}
            busy={busy}
            onSave={(name, fields) => void updateLoginItem(editingItem, name, fields)}
            onDelete={() => void deleteLoginItem(editingItem)}
            onBack={() => {
              setEditingItem(null);
              setView("vault");
            }}
          />
        ) : (
          <>
            {phase === "loading" && (
              <div className="center" style={{ padding: "30px 0" }}>
                <Spinner label="Opening vault…" />
              </div>
            )}

            {phase === "anon" && (
              <LoginForm
                onDone={(result) => {
                  setMe(result);
                  setPhase(result.vault.hasVault ? "locked" : "novault");
                }}
              />
            )}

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
                      const matches = tab.url ? matchItemToHost(item, tab.url) : false;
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
                          {fields.totp && (
                            <TotpPill
                              secret={fields.totp}
                              tick={totpTick}
                              onCopy={(code) => void copyText(code, "2FA code")}
                            />
                          )}
                          <IconButton
                            icon="copy"
                            label="Copy password"
                            onClick={() => void copyText(fields.password ?? "", "Password")}
                          />
                          <IconButton
                            icon="edit"
                            label="Edit login"
                            onClick={() => {
                              setEditingItem(item);
                              setView("edit");
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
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
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mfaToken) {
        await api.loginMfa({ mfa_token: mfaToken, code: mfaCode.trim() });
        onDone(await api.me());
        return;
      }
      const res = await api.login({ email: email.trim(), password });
      if (res.mfa_required && res.mfa_token) {
        setMfaToken(res.mfa_token);
        return;
      }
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
        {mfaToken
          ? "Enter the 6-digit code from your authenticator app or a recovery code."
          : "Sign in with your LockKeep account. Your account password is separate from your vault master password."}
      </div>
      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}
      {mfaToken ? (
        <Field label="2FA code">
          <Input
            autoFocus
            placeholder="123456 or XXXXX-XXXXX"
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value)}
          />
        </Field>
      ) : (
        <>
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
        </>
      )}
      <Button
        type="submit"
        variant="primary"
        size="lg"
        block
        loading={busy}
        disabled={mfaToken ? !mfaCode.trim() : !email || !password}
      >
        {mfaToken ? "Verify 2FA" : "Sign in"}
      </Button>
      {mfaToken && (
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
      )}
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

function GeneratorView({
  onCopy,
  onBack,
}: {
  onCopy: (pw: string) => void;
  onBack: () => void;
}) {
  const [length, setLength] = useState(20);
  const [symbols, setSymbols] = useState(true);
  const [pw, setPw] = useState(() => makePassword(20, true));

  const regen = (len = length, sym = symbols) => {
    setPw(makePassword(len, sym));
  };

  return (
    <div className="stack">
      <div className="row">
        <strong className="grow">Password generator</strong>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
      <div
        className="mono small"
        style={{
          padding: 10,
          borderRadius: 8,
          background: "var(--bg-subtle)",
          wordBreak: "break-all",
        }}
      >
        {pw}
      </div>
      <Field label={`Length: ${length}`}>
        <input
          type="range"
          min={12}
          max={48}
          value={length}
          onChange={(e) => {
            const next = Number(e.target.value);
            setLength(next);
            regen(next, symbols);
          }}
        />
      </Field>
      <label className="row small" style={{ gap: 8 }}>
        <input
          type="checkbox"
          checked={symbols}
          onChange={(e) => {
            setSymbols(e.target.checked);
            regen(length, e.target.checked);
          }}
        />
        Include symbols
      </label>
      <div className="row">
        <Button size="sm" variant="primary" icon="copy" onClick={() => onCopy(pw)}>
          Copy
        </Button>
        <Button size="sm" variant="ghost" onClick={() => regen()}>
          Regenerate
        </Button>
      </div>
    </div>
  );
}

function SettingsView({
  onSaved,
  onBack,
}: {
  onSaved: () => void;
  onBack: () => void;
}) {
  const [apiUrl, setApiUrl] = useState(() => getConfiguredApiUrl());

  const save = (e: FormEvent) => {
    e.preventDefault();
    setConfiguredApiUrl(apiUrl);
    onSaved();
  };

  return (
    <form className="stack" onSubmit={save}>
      <div className="row">
        <strong className="grow">Extension settings</strong>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
      <Field label="Personal API URL" hint={`Default: ${DEFAULT_PERSONAL_API_URL}`}>
        <Input
          value={apiUrl}
          onChange={(e) => setApiUrl(e.target.value)}
          placeholder={DEFAULT_PERSONAL_API_URL}
        />
      </Field>
      <div className="row">
        <Button type="submit" size="sm" variant="primary">
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setApiUrl(DEFAULT_PERSONAL_API_URL)}
        >
          Reset default
        </Button>
      </div>
    </form>
  );
}

function EditLoginView({
  item,
  busy,
  onSave,
  onDelete,
  onBack,
}: {
  item: DecryptedItem;
  busy: boolean;
  onSave: (name: string, fields: LoginFields) => void;
  onDelete: () => void;
  onBack: () => void;
}) {
  const initial = item.fields as LoginFields;
  const [name, setName] = useState(item.name);
  const [username, setUsername] = useState(initial.username ?? "");
  const [password, setPassword] = useState(initial.password ?? "");
  const [url, setUrl] = useState(initial.url ?? "");
  const [totp, setTotp] = useState(initial.totp ?? "");

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(name, {
          ...initial,
          username,
          password,
          url: url || undefined,
          totp: totp || undefined,
        });
      }}
    >
      <div className="row">
        <strong className="grow">Edit login</strong>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Cancel
        </Button>
      </div>
      <Field label="Name">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Username">
        <Input value={username} onChange={(e) => setUsername(e.target.value)} />
      </Field>
      <Field label="Password">
        <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label="Website URL">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} />
      </Field>
      <Field label="TOTP secret">
        <Input value={totp} onChange={(e) => setTotp(e.target.value)} />
      </Field>
      <div className="row">
        <Button type="submit" size="sm" variant="primary" loading={busy} disabled={!name.trim()}>
          Save
        </Button>
        <div className="grow" />
        <Button type="button" size="sm" variant="danger" loading={busy} onClick={onDelete}>
          Delete
        </Button>
      </div>
    </form>
  );
}

function TotpPill({
  secret,
  tick,
  onCopy,
}: {
  secret: string;
  tick: number;
  onCopy: (code: string) => void;
}) {
  const [code, setCode] = useState<string>("");
  const step = Math.floor(tick / 30);

  useEffect(() => {
    let cancelled = false;
    void computeTOTP(secret, step).then((c) => {
      if (!cancelled) setCode(c);
    });
    return () => {
      cancelled = true;
    };
  }, [secret, step]);

  if (!code) return null;
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => onCopy(code)}
      title="Copy 2FA code"
    >
      <span className="mono">{code}</span>
    </Button>
  );
}

function makePassword(length: number, symbols: boolean): string {
  const base = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const sym = "!@#$%^&*()-_=+";
  const alphabet = symbols ? base + sym : base;
  const buf = new Uint32Array(length);
  crypto.getRandomValues(buf);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += alphabet[(buf[i] ?? 0) % alphabet.length];
  }
  return out;
}

async function computeTOTP(secret: string, counter: number): Promise<string> {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  if (!clean) return "";
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new Uint8Array(bytes),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const msg = new ArrayBuffer(8);
  const view = new DataView(bufferOrMsg(msg));
  view.setUint32(4, counter, false);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
  const offset = (sig[sig.length - 1] ?? 0) & 0x0f;
  const num =
    (((sig[offset] ?? 0) & 0x7f) << 24) |
    (((sig[offset + 1] ?? 0) & 0xff) << 16) |
    (((sig[offset + 2] ?? 0) & 0xff) << 8) |
    ((sig[offset + 3] ?? 0) & 0xff);
  return String(num % 1000000).padStart(6, "0");
}

function bufferOrMsg(b: ArrayBuffer): ArrayBuffer {
  return b;
}
