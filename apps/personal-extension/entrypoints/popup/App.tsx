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
  Select,
  Spinner,
  Textarea,
  ThemeProvider,
  ToastProvider,
  useTheme,
  type CornerStyle,
  type DensityMode,
  type ThemeMode,
} from "@lockkeep/ui";
import {
  analyzePasswordHealth,
  decryptItem,
  decryptItems,
  deriveKeys,
  encryptFields,
  errorMessage,
  exportVaultKey,
  hostOf,
  importVaultKey,
  itemAAD,
  matchItemToHost,
  type ApiKeyFields,
  type CardFields,
  type DecryptedItem,
  type IdentityFields,
  type ItemFields,
  type LoginFields,
  type MeResult,
  type NoteFields,
  type SSHKeyFields,
  type VaultItemType,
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
  emptyFields,
  generatePassword,
  ITEM_TYPES,
  itemSubtitle,
  metadataFor,
  passwordStrength,
  primaryCopyFor,
  typeLabel,
} from "../../lib/itemFields";
import {
  DEFAULT_DISPLAY_PREFS,
  DISPLAY_PREFS_KEY,
  SESSION_TTL_MS,
  type CapturedLogin,
  type DisplayMode,
  type DisplayPrefs,
  type DockSide,
  type RuntimeMessage,
  type VaultSession,
} from "../../lib/messages";

type Phase = "loading" | "anon" | "novault" | "locked" | "unlocked";
type PopupView = "vault" | "health" | "generator" | "settings" | "edit";
type CategoryFilter = "all" | "favorites" | VaultItemType;

function readSurface(): DisplayMode {
  if (typeof window === "undefined") return "popup";
  const raw = new URLSearchParams(window.location.search).get("surface");
  return raw === "docked" || raw === "undocked" ? raw : "popup";
}

export function App() {
  const [apiUrl, setApiUrl] = useState(() => getConfiguredApiUrl());

  return (
    <ThemeProvider product="personal" uiSettingsUrl={`${apiUrl}/ui-settings`}>
      <ToastProvider>
        <PopupApp onApiUrlChange={setApiUrl} />
      </ToastProvider>
    </ThemeProvider>
  );
}

function PopupApp({
  onApiUrlChange,
}: {
  onApiUrlChange: (url: string) => void;
}) {
  const { corners } = useTheme();
  const surface = useMemo(() => readSurface(), []);
  const [displayPrefs, setDisplayPrefs] = useState<DisplayPrefs>(DEFAULT_DISPLAY_PREFS);
  const [phase, setPhase] = useState<Phase>("loading");
  const [view, setView] = useState<PopupView>("vault");
  const [category, setCategory] = useState<CategoryFilter>("all");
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
  const [creatingNew, setCreatingNew] = useState(false);
  const [totpTick, setTotpTick] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    try {
      void browser.storage?.local
        ?.set({ "lockkeep.corners": corners })
        .catch(() => undefined);
    } catch {
      // Ignore storage errors outside extension context.
    }
  }, [corners]);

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

  useEffect(() => {
    let cancelled = false;
    void browser.runtime
      .sendMessage({ type: "LK_GET_DISPLAY_PREFS" } satisfies RuntimeMessage)
      .then((res) => {
        const prefs = (res as { prefs?: DisplayPrefs } | undefined)?.prefs;
        if (!cancelled && prefs) setDisplayPrefs(prefs);
      })
      .catch(() => undefined);

    const onStorageChange = (
      changes: Record<string, { newValue?: unknown }>,
      areaName: string,
    ) => {
      if (areaName !== "local" || !changes[DISPLAY_PREFS_KEY]) return;
      const next = changes[DISPLAY_PREFS_KEY].newValue as
        | Partial<DisplayPrefs>
        | undefined;
      if (!next) return;
      setDisplayPrefs({
        mode:
          next.mode === "docked" ||
          next.mode === "popup" ||
          next.mode === "undocked"
            ? next.mode
            : DEFAULT_DISPLAY_PREFS.mode,
        dockSide:
          next.dockSide === "left" || next.dockSide === "right"
            ? next.dockSide
            : DEFAULT_DISPLAY_PREFS.dockSide,
      });
    };

    try {
      browser.storage?.onChanged?.addListener(onStorageChange);
    } catch {
      // Ignore outside extension context.
    }
    return () => {
      cancelled = true;
      try {
        browser.storage?.onChanged?.removeListener(onStorageChange);
      } catch {
        // Ignore outside extension context.
      }
    };
  }, []);

  const applyDisplayPrefs = useCallback(
    async (next: DisplayPrefs, activate = true) => {
      setDisplayPrefs(next);
      try {
        await browser.runtime.sendMessage({
          type: "LK_SET_DISPLAY_PREFS",
          prefs: next,
          activate,
        } satisfies RuntimeMessage);
        if (activate && surface === "popup" && next.mode !== "popup") {
          window.close();
        }
      } catch (err) {
        setStatus(errorMessage(err));
      }
    },
    [surface],
  );

  const loadTab = useCallback(async () => {
    try {
      if (surface === "docked") {
        const current = await browser.tabs.getCurrent();
        if (current) {
          setTab({ id: current.id, url: current.url });
          return;
        }
      }
      if (surface === "undocked") {
        const windows = await browser.windows.getAll({
          populate: true,
          windowTypes: ["normal"],
        });
        const targetWin = windows.find((w) => w.focused) ?? windows[0];
        const active = targetWin?.tabs?.find((t) => t.active);
        setTab({ id: active?.id, url: active?.url });
        return;
      }
      const [active] = await browser.tabs.query({
        active: true,
        currentWindow: true,
      });
      setTab({ id: active?.id, url: active?.url });
    } catch {
      setTab({});
    }
  }, [surface]);

  useEffect(() => {
    if (surface !== "undocked") return;
    const onActivated = () => void loadTab();
    const onUpdated = (
      _tabId: number,
      changeInfo: { url?: string; status?: string },
    ) => {
      if (changeInfo.url || changeInfo.status === "complete") {
        void loadTab();
      }
    };
    try {
      browser.tabs.onActivated.addListener(onActivated);
      browser.tabs.onUpdated.addListener(onUpdated);
    } catch {
      // Ignore outside extension context.
    }
    return () => {
      try {
        browser.tabs.onActivated.removeListener(onActivated);
        browser.tabs.onUpdated.removeListener(onUpdated);
      } catch {
        // Ignore outside extension context.
      }
    };
  }, [loadTab, surface]);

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

  const activeItems = useMemo(
    () => items.filter((item) => !item.archived),
    [items],
  );

  const counts = useMemo(() => {
    const byType = new Map<VaultItemType, number>();
    let favorites = 0;
    for (const item of activeItems) {
      byType.set(item.type, (byType.get(item.type) ?? 0) + 1);
      if (item.favorite) favorites++;
    }
    return { all: activeItems.length, favorites, byType };
  }, [activeItems]);

  const healthReport = useMemo(
    () => analyzePasswordHealth(items),
    [items],
  );

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = activeItems
      .filter((item) => {
        if (category === "favorites") return item.favorite;
        if (category !== "all") return item.type === category;
        return true;
      })
      .filter((item) => {
        if (!q) return true;
        const meta = item.metadata ?? {};
        return [
          item.name,
          item.type,
          String(meta.username ?? ""),
          String(meta.url ?? ""),
          String(meta.service ?? ""),
          String(meta.email ?? ""),
          String(meta.cardholder ?? ""),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q);
      });

    return [...list].sort((a, b) => {
      const am =
        tab.url && a.type === "login" && matchItemToHost(a, tab.url) ? 0 : 1;
      const bm =
        tab.url && b.type === "login" && matchItemToHost(b, tab.url) ? 0 : 1;
      return am - bm || a.name.localeCompare(b.name);
    });
  }, [activeItems, category, query, tab.url]);

  const signOut = () => {
    void api.logout();
    void browser.runtime
      .sendMessage({ type: "LK_CLEAR_SESSION" } satisfies RuntimeMessage)
      .catch(() => {});
    setMe(null);
    setItems([]);
    setKey(null);
    setEditingItem(null);
    setCreatingNew(false);
    setView("vault");
    setPhase("anon");
  };

  const lock = () => {
    void browser.runtime
      .sendMessage({ type: "LK_CLEAR_SESSION" } satisfies RuntimeMessage)
      .catch(() => {});
    setKey(null);
    setItems([]);
    setEditingItem(null);
    setCreatingNew(false);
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
        if (surface === "popup") {
          window.setTimeout(() => window.close(), 550);
        }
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
      const decrypted = await decryptItem(created, key);
      await syncSessionItems([decrypted, ...items]);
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

  const createVaultItem = async (
    type: VaultItemType,
    name: string,
    fields: ItemFields,
  ) => {
    if (!key) return;
    setBusy(true);
    try {
      const secret = await encryptFields(fields, key);
      const created = await api.createItem({
        type,
        name: name.trim(),
        metadata: metadataFor(type, fields),
        secret,
      });
      const decrypted = await decryptItem(created, key);
      await syncSessionItems([decrypted, ...items]);
      setCreatingNew(false);
      setEditingItem(null);
      setView("vault");
      setStatus(`${typeLabel(type)} added.`);
    } catch (err) {
      setStatus(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const updateVaultItem = async (
    item: DecryptedItem,
    name: string,
    fields: ItemFields,
  ) => {
    if (!key) return;
    setBusy(true);
    try {
      const secret = await encryptFields(fields, key, itemAAD(item.id));
      const updated = await api.updateItem(item.id, {
        type: item.type,
        name: name.trim(),
        metadata: metadataFor(item.type, fields),
        secret,
        favorite: item.favorite,
        archived: item.archived,
      });
      const decrypted = await decryptItem(updated, key);
      const next = items.map((it) => (it.id === item.id ? decrypted : it));
      await syncSessionItems(next);
      setEditingItem(null);
      setCreatingNew(false);
      setView("vault");
      setStatus("Item updated.");
    } catch (err) {
      setStatus(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleFavorite = async (item: DecryptedItem) => {
    if (!key) return;
    try {
      const secret = await encryptFields(
        item.fields,
        key,
        itemAAD(item.id),
      );
      const updated = await api.updateItem(item.id, {
        type: item.type,
        name: item.name.trim(),
        metadata: metadataFor(item.type, item.fields),
        secret,
        favorite: !item.favorite,
        archived: item.archived,
      });
      const decrypted = await decryptItem(updated, key);
      await syncSessionItems(
        items.map((it) => (it.id === item.id ? decrypted : it)),
      );
    } catch (err) {
      setStatus(errorMessage(err));
    }
  };

  const deleteVaultItem = async (item: DecryptedItem) => {
    setBusy(true);
    try {
      await api.deleteItem(item.id);
      await syncSessionItems(items.filter((it) => it.id !== item.id));
      setEditingItem(null);
      setCreatingNew(false);
      setView("vault");
      setStatus("Item deleted.");
    } catch (err) {
      setStatus(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const openNewItem = () => {
    setEditingItem(null);
    setCreatingNew(true);
    setView("edit");
  };

  const openEditItem = (item: DecryptedItem) => {
    setCreatingNew(false);
    setEditingItem(item);
    setView("edit");
  };

  const defaultNewType: VaultItemType =
    category === "all" || category === "favorites" ? "login" : category;

  return (
    <div className="popup-shell">
      <header className="popup-head">
        <span className="brand-mark" style={{ width: 30, height: 30 }}>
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
              icon="plus"
              label="New item"
              onClick={openNewItem}
            />
            <IconButton
              icon="shield"
              label={`Password health (${healthReport.score}%)`}
              onClick={() => setView(view === "health" ? "vault" : "health")}
            />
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
        {surface === "docked" && (
          <>
            <IconButton
              icon={displayPrefs.dockSide === "right" ? "chevronLeft" : "chevronRight"}
              label={
                displayPrefs.dockSide === "right"
                  ? "Dock sidebar to left"
                  : "Dock sidebar to right"
              }
              onClick={() =>
                void applyDisplayPrefs({
                  mode: "docked",
                  dockSide: displayPrefs.dockSide === "right" ? "left" : "right",
                })
              }
            />
            <IconButton
              icon="x"
              label="Close sidebar"
              onClick={() => {
                void browser.runtime
                  .sendMessage({ type: "LK_CLOSE_SIDEBAR" } satisfies RuntimeMessage)
                  .catch(() => undefined);
              }}
            />
          </>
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
            displayPrefs={displayPrefs}
            onChangeDisplayPrefs={(next) => void applyDisplayPrefs(next, true)}
            onSaved={(nextUrl) => {
              onApiUrlChange(nextUrl);
              setView("vault");
              setStatus("Settings saved.");
            }}
            onBack={() => setView("vault")}
          />
        ) : view === "generator" ? (
          <GeneratorView
            onCopy={(pw) => void copyText(pw, "Generated password")}
            onBack={() => setView("vault")}
          />
        ) : view === "health" && phase === "unlocked" ? (
          <HealthView
            items={items}
            onEdit={openEditItem}
            onBack={() => setView("vault")}
          />
        ) : view === "edit" && (creatingNew || editingItem) ? (
          <ItemFormView
            editing={creatingNew ? null : editingItem}
            defaultType={defaultNewType}
            busy={busy}
            onCreate={(type, name, fields) =>
              void createVaultItem(type, name, fields)
            }
            onSave={(name, fields) => {
              if (editingItem) void updateVaultItem(editingItem, name, fields);
            }}
            onDelete={() => {
              if (editingItem) void deleteVaultItem(editingItem);
            }}
            onBack={() => {
              setCreatingNew(false);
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
                  placeholder="Search vault…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />

                <div className="popup-cats" role="tablist" aria-label="Categories">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={category === "all"}
                    data-active={category === "all" ? "true" : "false"}
                    className="popup-cat"
                    onClick={() => setCategory("all")}
                  >
                    All ({counts.all})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={category === "favorites"}
                    data-active={category === "favorites" ? "true" : "false"}
                    className="popup-cat"
                    onClick={() => setCategory("favorites")}
                  >
                    Favorites{counts.favorites > 0 ? ` (${counts.favorites})` : ""}
                  </button>
                  {ITEM_TYPES.map((t) => {
                    const count = counts.byType.get(t.type) ?? 0;
                    const active = category === t.type;
                    return (
                      <button
                        key={t.type}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-active={active ? "true" : "false"}
                        className="popup-cat"
                        onClick={() => setCategory(t.type)}
                      >
                        {t.label}
                        {count > 0 ? ` (${count})` : ""}
                      </button>
                    );
                  })}
                </div>

                {visibleItems.length === 0 ? (
                  <div className="center small muted" style={{ padding: "22px 0", textAlign: "center" }}>
                    {activeItems.length === 0
                      ? "No items yet. Click + above to add one."
                      : "No items match this filter."}
                  </div>
                ) : (
                  <div className="stack" style={{ gap: 2 }}>
                    {visibleItems.map((item) => {
                      const matches =
                        item.type === "login" && tab.url
                          ? matchItemToHost(item, tab.url)
                          : false;
                      const loginFields =
                        item.type === "login" ? (item.fields as LoginFields) : null;
                      const copyTarget = primaryCopyFor(item);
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
                            onClick={() =>
                              item.type === "login"
                                ? void fill(item)
                                : openEditItem(item)
                            }
                            title={
                              item.type === "login"
                                ? "Fill this login"
                                : "View or edit item"
                            }
                          >
                            <div className="name">{item.name}</div>
                            <div className="host">{itemSubtitle(item)}</div>
                          </button>
                          {matches && <Badge tone="success">Match</Badge>}
                          {loginFields?.totp && (
                            <TotpPill
                              secret={loginFields.totp}
                              tick={totpTick}
                              onCopy={(code) => void copyText(code, "2FA code")}
                            />
                          )}
                          <IconButton
                            icon="star"
                            label={item.favorite ? "Remove favorite" : "Favorite"}
                            style={{
                              color: item.favorite
                                ? "var(--accent)"
                                : undefined,
                            }}
                            onClick={() => void toggleFavorite(item)}
                          />
                          {copyTarget && (
                            <IconButton
                              icon="copy"
                              label={`Copy ${copyTarget.label.toLowerCase()}`}
                              onClick={() =>
                                void copyText(copyTarget.value, copyTarget.label)
                              }
                            />
                          )}
                          <IconButton
                            icon="edit"
                            label={`Edit ${typeLabel(item.type).toLowerCase()}`}
                            onClick={() => openEditItem(item)}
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
          Vault
        </Button>
        <div className="grow" />
        <div className="popup-mode-switch" role="group" aria-label="Extension display mode">
          {(
            [
              { id: "docked", label: "Docked" },
              { id: "popup", label: "Popup" },
              { id: "undocked", label: "Undocked" },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              className="popup-mode-btn"
              data-active={displayPrefs.mode === m.id ? "true" : "false"}
              onClick={() =>
                void applyDisplayPrefs({
                  ...displayPrefs,
                  mode: m.id,
                })
              }
            >
              {m.label}
            </button>
          ))}
        </div>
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
        <span className="brand-mark" style={{ width: 40, height: 40 }}>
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

function HealthView({
  items,
  onEdit,
  onBack,
}: {
  items: DecryptedItem[];
  onEdit: (item: DecryptedItem) => void;
  onBack: () => void;
}) {
  const report = useMemo(() => analyzePasswordHealth(items), [items]);
  const tone =
    report.score >= 80 ? "success" : report.score >= 50 ? "warning" : "danger";

  return (
    <div className="stack">
      <div className="row">
        <strong className="grow">Password health</strong>
        <Badge tone={tone}>{report.score}% score</Badge>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>

      {report.totalLogins === 0 ? (
        <div className="small muted">
          Add at least one login item to audit password strength and reuse.
        </div>
      ) : (
        <>
          <div className="small muted">
            Audited locally across {report.totalLogins} active login
            {report.totalLogins === 1 ? "" : "s"}.
          </div>

          {report.weak.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              <div className="small" style={{ fontWeight: 600 }}>
                Weak passwords ({report.weak.length})
              </div>
              {report.weak.map(({ item, reason }) => (
                <div className="popup-health-row" key={`weak-${item.id}`}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="small truncate" style={{ fontWeight: 600 }}>
                      {item.name}
                    </div>
                    <div className="small subtle truncate">{reason}</div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => onEdit(item)}>
                    Update
                  </Button>
                </div>
              ))}
            </div>
          )}

          {report.reused.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              <div className="small" style={{ fontWeight: 600 }}>
                Reused passwords ({report.reused.length} group
                {report.reused.length === 1 ? "" : "s"})
              </div>
              {report.reused.flatMap((group) =>
                group.items.map((item) => (
                  <div className="popup-health-row" key={`reused-${item.id}`}>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="small truncate" style={{ fontWeight: 600 }}>
                        {item.name}
                      </div>
                      <div className="small subtle">
                        Shared across {group.items.length} logins
                      </div>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => onEdit(item)}>
                      Change
                    </Button>
                  </div>
                )),
              )}
            </div>
          )}

          {report.missingTotp.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              <div className="small" style={{ fontWeight: 600 }}>
                Missing TOTP 2FA ({report.missingTotp.length})
              </div>
              {report.missingTotp.map((item) => (
                <div className="popup-health-row" key={`totp-${item.id}`}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="small truncate" style={{ fontWeight: 600 }}>
                      {item.name}
                    </div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => onEdit(item)}>
                    Add TOTP
                  </Button>
                </div>
              ))}
            </div>
          )}

          {report.weak.length === 0 &&
            report.reused.length === 0 &&
            report.missingTotp.length === 0 && (
              <Banner tone="accent" icon="shieldCheck">
                All logins use strong, unique passwords with 2FA enabled.
              </Banner>
            )}
        </>
      )}
    </div>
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
  const [pw, setPw] = useState(() => generatePassword(20, true));

  const strength = useMemo(() => passwordStrength(pw), [pw]);

  const regen = (len = length, sym = symbols) => {
    setPw(generatePassword(len, sym));
  };

  return (
    <div className="stack">
      <div className="row">
        <strong className="grow">Password generator</strong>
        <Badge tone={strength.tone}>{strength.label}</Badge>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
      <div className="popup-codebox mono small">{pw}</div>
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
  displayPrefs,
  onChangeDisplayPrefs,
  onSaved,
  onBack,
}: {
  displayPrefs: DisplayPrefs;
  onChangeDisplayPrefs: (next: DisplayPrefs) => void;
  onSaved: (nextApiUrl: string) => void;
  onBack: () => void;
}) {
  const { corners, setCorners, mode, setMode, density, setDensity } = useTheme();
  const [apiUrl, setApiUrl] = useState(() => getConfiguredApiUrl());

  const save = (e: FormEvent) => {
    e.preventDefault();
    setConfiguredApiUrl(apiUrl);
    onSaved(getConfiguredApiUrl());
  };

  return (
    <form className="stack" onSubmit={save}>
      <div className="row">
        <strong className="grow">Extension settings</strong>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>

      <div className="row" style={{ gap: 8 }}>
        <div className="grow">
          <Field label="Display mode">
            <Select
              value={displayPrefs.mode}
              onChange={(e) =>
                onChangeDisplayPrefs({
                  ...displayPrefs,
                  mode: e.target.value as DisplayMode,
                })
              }
            >
              <option value="docked">Docked sidebar</option>
              <option value="popup">Toolbar popup</option>
              <option value="undocked">Undocked window</option>
            </Select>
          </Field>
        </div>
        <div className="grow">
          <Field label="Sidebar side">
            <Select
              value={displayPrefs.dockSide}
              onChange={(e) =>
                onChangeDisplayPrefs({
                  ...displayPrefs,
                  dockSide: e.target.value as DockSide,
                })
              }
            >
              <option value="right">Right (default)</option>
              <option value="left">Left</option>
            </Select>
          </Field>
        </div>
      </div>

      <Field label="Corner style">
        <Select
          value={corners}
          onChange={(e) => setCorners(e.target.value as CornerStyle)}
        >
          <option value="rounded">Rounded</option>
          <option value="sharp">Sharp (no rounded edges)</option>
        </Select>
      </Field>

      <div className="row" style={{ gap: 8 }}>
        <div className="grow">
          <Field label="Theme">
            <Select
              value={mode}
              onChange={(e) => setMode(e.target.value as ThemeMode)}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </Select>
          </Field>
        </div>
        <div className="grow">
          <Field label="Density">
            <Select
              value={density}
              onChange={(e) => setDensity(e.target.value as DensityMode)}
            >
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </Select>
          </Field>
        </div>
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

function ItemFormView({
  editing,
  defaultType,
  busy,
  onCreate,
  onSave,
  onDelete,
  onBack,
}: {
  editing: DecryptedItem | null;
  defaultType: VaultItemType;
  busy: boolean;
  onCreate: (type: VaultItemType, name: string, fields: ItemFields) => void;
  onSave: (name: string, fields: ItemFields) => void;
  onDelete: () => void;
  onBack: () => void;
}) {
  const [type, setType] = useState<VaultItemType>(
    editing?.type ?? defaultType,
  );
  const [name, setName] = useState(editing?.name ?? "");
  const [fields, setFields] = useState<ItemFields>(() =>
    editing ? editing.fields : emptyFields(defaultType),
  );

  useEffect(() => {
    if (editing) {
      setType(editing.type);
      setName(editing.name);
      setFields(editing.fields);
    } else {
      setType(defaultType);
      setName("");
      setFields(emptyFields(defaultType));
    }
  }, [editing, defaultType]);

  const set = (patch: Record<string, unknown>) => {
    setFields((prev) => ({ ...prev, ...patch }) as ItemFields);
  };

  const login = fields as LoginFields;
  const strength = useMemo(
    () => passwordStrength(login.password ?? ""),
    [login.password],
  );

  const changeType = (next: VaultItemType) => {
    setType(next);
    setFields(emptyFields(next));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editing) {
      onSave(name, fields);
    } else {
      onCreate(type, name, fields);
    }
  };

  return (
    <form className="stack" onSubmit={submit}>
      <div className="row">
        <strong className="grow">
          {editing ? `Edit ${editing.name}` : "New vault item"}
        </strong>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Cancel
        </Button>
      </div>

      {!editing && (
        <Field label="Item type">
          <Select
            value={type}
            onChange={(e) => changeType(e.target.value as VaultItemType)}
          >
            {ITEM_TYPES.map((t) => (
              <option key={t.type} value={t.type}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
      )}

      <Field label="Name">
        <Input
          autoFocus
          placeholder="e.g. GitHub, Stripe API"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>

      {type === "login" && (
        <>
          <Field label="Username">
            <Input
              value={login.username ?? ""}
              onChange={(e) => set({ username: e.target.value })}
            />
          </Field>
          <Field label="Password">
            <div className="row" style={{ gap: 6 }}>
              <div className="grow">
                <PasswordInput
                  value={login.password ?? ""}
                  onChange={(e) => set({ password: e.target.value })}
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => set({ password: generatePassword(20, true) })}
              >
                Generate
              </Button>
            </div>
            {login.password && (
              <div className="row" style={{ marginTop: 4 }}>
                <Badge tone={strength.tone}>{strength.label}</Badge>
              </div>
            )}
          </Field>
          <Field label="Website URL">
            <Input
              placeholder="https://example.com"
              value={login.url ?? ""}
              onChange={(e) => set({ url: e.target.value })}
            />
          </Field>
          <Field label="TOTP secret">
            <Input
              placeholder="Optional base32 secret"
              value={login.totp ?? ""}
              onChange={(e) => set({ totp: e.target.value })}
            />
          </Field>
          <Field label="Notes">
            <Textarea
              rows={2}
              value={login.notes ?? ""}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </Field>
        </>
      )}

      {type === "api_key" && (
        <>
          <Field label="Service">
            <Input
              placeholder="e.g. OpenAI, Stripe"
              value={(fields as ApiKeyFields).service ?? ""}
              onChange={(e) => set({ service: e.target.value })}
            />
          </Field>
          <Field label="API key">
            <PasswordInput
              value={(fields as ApiKeyFields).key ?? ""}
              onChange={(e) => set({ key: e.target.value })}
            />
          </Field>
          <Field label="Notes">
            <Textarea
              rows={2}
              value={(fields as ApiKeyFields).notes ?? ""}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </Field>
        </>
      )}

      {type === "payment_card" && (
        <>
          <Field label="Cardholder">
            <Input
              value={(fields as CardFields).cardholder ?? ""}
              onChange={(e) => set({ cardholder: e.target.value })}
            />
          </Field>
          <Field label="Card number">
            <PasswordInput
              value={(fields as CardFields).number ?? ""}
              onChange={(e) => set({ number: e.target.value })}
            />
          </Field>
          <div className="row" style={{ gap: 8 }}>
            <div className="grow">
              <Field label="Expiry">
                <Input
                  placeholder="MM/YY"
                  value={(fields as CardFields).expiry ?? ""}
                  onChange={(e) => set({ expiry: e.target.value })}
                />
              </Field>
            </div>
            <div style={{ width: 96 }}>
              <Field label="CVC">
                <PasswordInput
                  value={(fields as CardFields).cvc ?? ""}
                  onChange={(e) => set({ cvc: e.target.value })}
                />
              </Field>
            </div>
          </div>
          <Field label="Notes">
            <Textarea
              rows={2}
              value={(fields as CardFields).notes ?? ""}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </Field>
        </>
      )}

      {type === "secure_note" && (
        <Field label="Note">
          <Textarea
            rows={5}
            value={(fields as NoteFields).body ?? ""}
            onChange={(e) => set({ body: e.target.value })}
          />
        </Field>
      )}

      {type === "identity" && (
        <>
          <div className="row" style={{ gap: 8 }}>
            <div className="grow">
              <Field label="First name">
                <Input
                  value={(fields as IdentityFields).firstName ?? ""}
                  onChange={(e) => set({ firstName: e.target.value })}
                />
              </Field>
            </div>
            <div className="grow">
              <Field label="Last name">
                <Input
                  value={(fields as IdentityFields).lastName ?? ""}
                  onChange={(e) => set({ lastName: e.target.value })}
                />
              </Field>
            </div>
          </div>
          <Field label="Email">
            <Input
              type="email"
              value={(fields as IdentityFields).email ?? ""}
              onChange={(e) => set({ email: e.target.value })}
            />
          </Field>
          <Field label="Phone">
            <Input
              value={(fields as IdentityFields).phone ?? ""}
              onChange={(e) => set({ phone: e.target.value })}
            />
          </Field>
          <Field label="Address">
            <Input
              value={(fields as IdentityFields).address ?? ""}
              onChange={(e) => set({ address: e.target.value })}
            />
          </Field>
          <Field label="Notes">
            <Textarea
              rows={2}
              value={(fields as IdentityFields).notes ?? ""}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </Field>
        </>
      )}

      {type === "ssh_key" && (
        <>
          <Field label="Public key">
            <Textarea
              rows={2}
              value={(fields as SSHKeyFields).publicKey ?? ""}
              onChange={(e) => set({ publicKey: e.target.value })}
            />
          </Field>
          <Field label="Private key">
            <Textarea
              rows={4}
              value={(fields as SSHKeyFields).privateKey ?? ""}
              onChange={(e) => set({ privateKey: e.target.value })}
            />
          </Field>
          <Field label="Passphrase">
            <PasswordInput
              value={(fields as SSHKeyFields).passphrase ?? ""}
              onChange={(e) => set({ passphrase: e.target.value })}
            />
          </Field>
        </>
      )}

      <div className="row">
        <Button
          type="submit"
          size="sm"
          variant="primary"
          loading={busy}
          disabled={!name.trim()}
        >
          {editing ? "Save" : "Add item"}
        </Button>
        <div className="grow" />
        {editing && (
          <Button
            type="button"
            size="sm"
            variant="danger"
            loading={busy}
            onClick={onDelete}
          >
            Delete
          </Button>
        )}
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
  const view = new DataView(msg);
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
