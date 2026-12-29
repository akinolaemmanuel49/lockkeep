import { useEffect, useMemo, useState } from "react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  CopyButton,
  CornerToggle,
  Dialog,
  EmptyState,
  Icon,
  IconButton,
  Input,
  Menu,
  useTheme,
  useToast,
  formatRelative,
  type IconName,
} from "@lockkeep/ui";
import {
  analyzePasswordHealth,
  errorMessage,
  type DecryptedItem,
  type PasswordHealthReport,
  type VaultItemType,
} from "@lockkeep/core";
import { useSession } from "../session";
import { useVault } from "../vault";
import {
  ITEM_TYPES,
  displayHost,
  normalizeUrl,
  typeIcon,
  typeLabel,
} from "../itemFields";
import { ORG_APP_URL } from "../api";
import { ItemEditorDialog } from "./ItemEditor";
import { SettingsDialog } from "./Settings";

type Filter =
  | { kind: "all" }
  | { kind: "favorites" }
  | { kind: "archive" }
  | { kind: "health" }
  | { kind: "type"; type: VaultItemType };

function filterTitle(filter: Filter): string {
  switch (filter.kind) {
    case "all":
      return "All items";
    case "favorites":
      return "Favorites";
    case "archive":
      return "Archive";
    case "health":
      return "Password health";
    case "type":
      return typeLabel(filter.type);
  }
}

export function VaultScreen() {
  const { profile } = useSession();
  const vault = useVault();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>({ kind: "all" });
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<DecryptedItem | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"list" | "detail">("list");
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("lockkeep.personal.sidebarCollapsed") === "1";
    } catch {
      return false;
    }
  });
  const [pendingDelete, setPendingDelete] = useState<DecryptedItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("lockkeep.personal.sidebarCollapsed", next ? "1" : "0");
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vault.items
      .filter((item) => {
        switch (filter.kind) {
          case "archive":
            return item.archived;
          case "favorites":
            return item.favorite && !item.archived;
          case "type":
            return item.type === filter.type && !item.archived;
          default:
            return !item.archived;
        }
      })
      .filter((item) => {
        if (!q) return true;
        const meta = item.metadata ?? {};
        const haystack = [
          item.name,
          item.type,
          typeof meta.url === "string" ? meta.url : "",
          typeof meta.username === "string" ? meta.username : "",
          typeof meta.service === "string" ? meta.service : "",
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      });
  }, [vault.items, filter, query]);

  const selected =
    visible.find((item) => item.id === selectedId) ?? visible[0] ?? null;

  useEffect(() => {
    if (selectedId && !vault.items.some((i) => i.id === selectedId)) {
      setSelectedId(null);
    }
  }, [vault.items, selectedId]);

  const counts = useMemo(() => {
    const byType = new Map<VaultItemType, number>();
    let favorites = 0;
    let archived = 0;
    for (const item of vault.items) {
      if (item.archived) {
        archived++;
        continue;
      }
      byType.set(item.type, (byType.get(item.type) ?? 0) + 1);
      if (item.favorite) favorites++;
    }
    return { byType, favorites, archived, all: vault.items.length - archived };
  }, [vault.items]);

  const healthReport = useMemo(
    () => analyzePasswordHealth(vault.items),
    [vault.items],
  );

  const openNew = () => {
    setEditing(null);
    setEditorOpen(true);
  };

  const openEdit = (item: DecryptedItem) => {
    setEditing(item);
    setEditorOpen(true);
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await vault.remove(pendingDelete.id);
      toast.push({
        title: "Item deleted",
        description: `${pendingDelete.name} was removed from your vault.`,
        variant: "success",
      });
      setPendingDelete(null);
      setSelectedId(null);
    } catch (err) {
      toast.push({
        title: "Could not delete item",
        description: errorMessage(err),
        variant: "error",
      });
    } finally {
      setDeleting(false);
    }
  };

  const navItems: Array<{
    key: string;
    label: string;
    icon: IconName;
    filter: Filter;
    count?: number;
  }> = [
    {
      key: "all",
      label: "All items",
      icon: "grid",
      filter: { kind: "all" },
      count: counts.all,
    },
    {
      key: "favorites",
      label: "Favorites",
      icon: "star",
      filter: { kind: "favorites" },
      count: counts.favorites,
    },
  ];

  return (
    <div className="app">
      <aside className={`sidebar ${sidebarOpen ? "open" : ""} ${sidebarCollapsed ? "collapsed" : ""}`}>
        <div className="brand">
          <span className="brand-mark">
            <Icon name="shieldCheck" size={16} />
          </span>
          <div className="grow brand-text">
            <div className="brand-name">LockKeep</div>
            <div className="brand-sub">Personal vault</div>
          </div>
          <IconButton
            icon={sidebarCollapsed ? "chevronRight" : "chevronLeft"}
            label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="desktop-only"
            onClick={toggleSidebarCollapsed}
          />
          <IconButton
            icon="x"
            label="Close navigation"
            className="mobile-only"
            onClick={() => setSidebarOpen(false)}
          />
        </div>

        <nav className="stack" style={{ gap: 2 }}>
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              className="nav-item"
              title={item.label}
              aria-current={
                filter.kind === item.filter.kind ? "page" : undefined
              }
              onClick={() => {
                setFilter(item.filter);
                setMobilePane("list");
                setSidebarOpen(false);
              }}
            >
              <Icon name={item.icon} size={16} />
              <span className="nav-item-label">{item.label}</span>
              {item.count ? <span className="count">{item.count}</span> : null}
            </button>
          ))}
        </nav>

        <div className="nav-section nav-label">Categories</div>
        <nav className="stack" style={{ gap: 2 }}>
          {ITEM_TYPES.map((t) => (
            <button
              key={t.type}
              type="button"
              className="nav-item"
              title={t.label}
              aria-current={
                filter.kind === "type" && filter.type === t.type
                  ? "page"
                  : undefined
              }
              onClick={() => {
                setFilter({ kind: "type", type: t.type });
                setMobilePane("list");
                setSidebarOpen(false);
              }}
            >
              <Icon name={t.icon} size={16} />
              <span className="nav-item-label">{t.label}</span>
              {counts.byType.get(t.type) ? (
                <span className="count">{counts.byType.get(t.type)}</span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="nav-section" />

        <button
          type="button"
          className="nav-item"
          title="Password health"
          aria-current={filter.kind === "health" ? "page" : undefined}
          onClick={() => {
            setFilter({ kind: "health" });
            setMobilePane("list");
            setSidebarOpen(false);
          }}
        >
          <Icon name="shieldCheck" size={16} />
          <span className="nav-item-label">Password health</span>
          {healthReport.totalLogins > 0 ? (
            <span className="count">{healthReport.score}%</span>
          ) : null}
        </button>

        <button
          type="button"
          className="nav-item"
          title="Archive"
          aria-current={filter.kind === "archive" ? "page" : undefined}
          onClick={() => {
            setFilter({ kind: "archive" });
            setMobilePane("list");
            setSidebarOpen(false);
          }}
        >
          <Icon name="archive" size={16} />
          <span className="nav-item-label">Archive</span>
          {counts.archived ? <span className="count">{counts.archived}</span> : null}
        </button>

        <div className="sidebar-footer">
          <div className="row" style={{ padding: "4px 6px 8px" }}>
            <Avatar name={profile?.displayName ?? "?"} src={profile?.avatarUrl} />
            <div className="grow truncate sidebar-footer-text">
              <div className="small" style={{ fontWeight: 600 }}>
                {profile?.displayName}
              </div>
              <div className="small subtle truncate">End-to-end encrypted</div>
            </div>
            <Menu
              items={[
                { label: "Settings", icon: "settings", onClick: () => setSettingsOpen(true) },
                "separator",
                {
                  label: "Lock vault",
                  icon: "lock",
                  onClick: vault.lock,
                },
                {
                  label: "Open shared vault",
                  icon: "building",
                  onClick: () => window.open(ORG_APP_URL, "_blank", "noopener"),
                },
              ]}
            />
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <IconButton
            icon="menu"
            label="Open navigation"
            className="mobile-only"
            onClick={() => setSidebarOpen((v) => !v)}
          />
          <div style={{ position: "relative", flex: "1 1 140px", maxWidth: 360, minWidth: 0 }}>
            <Icon
              name="search"
              size={15}
              style={{
                position: "absolute",
                left: 11,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--text-subtle)",
              }}
            />
            <Input
              placeholder="Search vault…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ paddingLeft: 33 }}
              aria-label="Search vault"
            />
          </div>
          <div className="spacer desktop-only" />
          <CornerToggle />
          <ThemeToggleButton />
          <Button variant="primary" icon="plus" onClick={openNew}>
            <span className="hide-mobile">New item</span>
          </Button>
        </header>

        <div className="vault-shell" data-mobile-view={mobilePane}>
          {filter.kind === "health" ? (
            <section className="vault-detail" style={{ gridColumn: "1 / -1" }}>
              <PasswordHealthView
                report={healthReport}
                onSelect={(item) => {
                  openEdit(item);
                }}
              />
            </section>
          ) : (
            <>
              <section className="vault-list-pane">
            <div className="vault-toolbar">
              <div className="row">
                <div className="grow">
                  <div className="title-md">{filterTitle(filter)}</div>
                  <div className="small subtle">
                    {visible.length} {visible.length === 1 ? "item" : "items"}
                  </div>
                </div>
                <IconButton
                  icon="plus"
                  label="New item"
                  onClick={openNew}
                />
              </div>
            </div>
            <div className="vault-list-scroll">
              {visible.length === 0 ? (
                <EmptyState
                  icon={vault.items.length === 0 ? "lock" : "search"}
                  title={
                    vault.items.length === 0
                      ? "Your vault is empty"
                      : "Nothing matches"
                  }
                  description={
                    vault.items.length === 0
                      ? "Add your first login, card, or note."
                      : "Try a different search or category."
                  }
                  action={
                    vault.items.length === 0 ? (
                      <Button variant="primary" icon="plus" onClick={openNew}>
                        Add your first item
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <div className="list">
                  {visible.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="list-row"
                      aria-selected={selected?.id === item.id}
                      onClick={() => {
                        setSelectedId(item.id);
                        setMobilePane("detail");
                      }}
                    >
                      <span className={`type-dot type-${item.type}`} />
                      <span className="grow" style={{ minWidth: 0 }}>
                        <div className="primary truncate">{item.name}</div>
                        <div className="secondary truncate">
                          {subtitleFor(item)}
                        </div>
                      </span>
                      {item.favorite && (
                        <Icon
                          name="star"
                          size={13}
                          style={{ color: "var(--warning)" }}
                        />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="vault-detail">
            <div className="mobile-only" style={{ marginBottom: 12 }}>
              <Button
                size="sm"
                variant="ghost"
                icon="chevronLeft"
                onClick={() => setMobilePane("list")}
              >
                All items
              </Button>
            </div>
            {selected ? (
              <ItemDetail
                key={selected.id}
                item={selected}
                onEdit={() => openEdit(selected)}
                onDelete={() => setPendingDelete(selected)}
                onFavorite={() => void vault.toggleFavorite(selected.id)}
                onArchive={() => void vault.toggleArchive(selected.id)}
              />
            ) : (
              <EmptyState
                icon="shieldCheck"
                title="Select an item"
                description="Choose something from the list, or add a new item to get started."
                action={
                  <Button icon="plus" onClick={openNew}>
                    New item
                  </Button>
                }
              />
            )}
          </section>
            </>
          )}
        </div>
      </div>

      <ItemEditorDialog
        open={editorOpen}
        editing={editing}
        defaultType={filter.kind === "type" ? filter.type : "login"}
        onClose={() => setEditorOpen(false)}
      />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />

      <Dialog
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title="Delete item?"
        description="This permanently removes the encrypted item. It cannot be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              onClick={confirmDelete}
            >
              Delete permanently
            </Button>
          </>
        }
      >
        <div className="panel">
          <div className="row">
            <span className="leading">
              <Icon name="trash" size={16} />
            </span>
            <div>
              <div className="title-md">{pendingDelete?.name}</div>
              <div className="small muted">
                {pendingDelete ? typeLabel(pendingDelete.type) : ""}
              </div>
            </div>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function ThemeToggleButton() {
  const { mode, cycle } = useTheme();
  const icon = mode === "light" ? "sun" : mode === "dark" ? "moon" : "monitor";
  return (
    <IconButton
      icon={icon}
      label={`Theme: ${mode}`}
      onClick={cycle}
    />
  );
}

function subtitleFor(item: DecryptedItem): string {
  const meta = item.metadata ?? {};
  if (typeof meta.url === "string" && meta.url) {
    return displayHost(meta.url);
  }
  if (typeof meta.username === "string" && meta.username) {
    return meta.username;
  }
  if (typeof meta.service === "string" && meta.service) {
    return meta.service;
  }
  return typeLabel(item.type);
}

function ItemDetail({
  item,
  onEdit,
  onDelete,
  onFavorite,
  onArchive,
}: {
  item: DecryptedItem;
  onEdit: () => void;
  onDelete: () => void;
  onFavorite: () => void;
  onArchive: () => void;
}) {
  const fields = item.fields as unknown as Record<string, string | undefined>;
  const meta = item.metadata ?? {};
  const url = typeof meta.url === "string" ? meta.url : fields.url;

  return (
    <div className="stack-lg">
      <div className="detail-head">
        <span className="detail-icon">
          <Icon name={typeIcon(item.type)} size={22} />
        </span>
        <div className="grow">
          <div className="title-xl">{item.name}</div>
          <div className="row small muted" style={{ marginTop: 5 }}>
            <Badge tone="accent">{typeLabel(item.type)}</Badge>
            {item.archived && <Badge tone="warning">Archived</Badge>}
            <span>Updated {formatRelative(item.updatedAt)}</span>
          </div>
        </div>
        <IconButton
          icon="star"
          label={item.favorite ? "Remove favorite" : "Add favorite"}
          onClick={onFavorite}
          style={
            item.favorite ? { color: "var(--warning)" } : undefined
          }
        />
        <Button size="sm" icon="edit" onClick={onEdit}>
          Edit
        </Button>
        <Menu
          items={[
            {
              label: item.archived ? "Unarchive" : "Archive",
              icon: "archive",
              onClick: onArchive,
            },
            {
              label: "Delete",
              icon: "trash",
              danger: true,
              onClick: onDelete,
            },
          ]}
        />
      </div>

      {item.type === "login" && (
        <>
          <div className="detail-section">
            <div className="detail-grid">
              {(fields.username || fields.url) && (
                <div className="field-block">
                  <span className="k">Username</span>
                  <div className="row">
                    <span className="v mono grow truncate">
                      {fields.username || "—"}
                    </span>
                    {fields.username && (
                      <CopyButton value={fields.username} />
                    )}
                  </div>
                </div>
              )}
              {url && (
                <div className="field-block">
                  <span className="k">Website</span>
                  <div className="row">
                    <a
                      href={normalizeUrl(url)}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="truncate"
                    >
                      {displayHost(url)}
                    </a>
                    <Icon name="external" size={13} />
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="detail-section">
            <SecretRow label="Password" value={fields.password ?? ""} />
            {fields.totp && (
              <div style={{ marginTop: 14 }}>
                <TotpRow secret={fields.totp} />
              </div>
            )}
          </div>
        </>
      )}

      {item.type === "payment_card" && (
        <div className="detail-section stack">
          <div className="detail-grid">
            <div className="field-block">
              <span className="k">Cardholder</span>
              <span className="v">{fields.cardholder || "—"}</span>
            </div>
            <div className="field-block">
              <span className="k">Expiry</span>
              <span className="v mono">{fields.expiry || "—"}</span>
            </div>
          </div>
          <SecretRow label="Card number" value={fields.number ?? ""} />
          <SecretRow label="Security code" value={fields.cvc ?? ""} />
        </div>
      )}

      {item.type === "secure_note" && (
        <div className="detail-section">
          <div className="field-block">
            <span className="k">Note</span>
            <div className="panel" style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>
              {fields.body || "This note is empty."}
            </div>
          </div>
        </div>
      )}

      {item.type === "identity" && (
        <div className="detail-section detail-grid">
          <Info label="First name" value={fields.firstName} />
          <Info label="Last name" value={fields.lastName} />
          <Info label="Email" value={fields.email} />
          <Info label="Phone" value={fields.phone} />
          <Info label="Address" value={fields.address} />
        </div>
      )}

      {item.type === "api_key" && (
        <div className="detail-section stack">
          <Info label="Service" value={fields.service} />
          <SecretRow label="API key" value={fields.key ?? ""} />
        </div>
      )}

      {item.type === "ssh_key" && (
        <div className="detail-section stack">
          <SecretRow label="Private key" value={fields.privateKey ?? ""} lines />
          <SecretRow label="Public key" value={fields.publicKey ?? ""} lines />
          <SecretRow label="Passphrase" value={fields.passphrase ?? ""} />
        </div>
      )}

      {fields.notes && (
        <div className="detail-section">
          <div className="field-block">
            <span className="k">Notes</span>
            <div style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>
              {fields.notes}
            </div>
          </div>
        </div>
      )}

      <div className="detail-section">
        <div className="detail-grid">
          <Info label="Created" value={formatRelative(item.createdAt)} />
          <Info label="Last updated" value={formatRelative(item.updatedAt)} />
          <Info label="Item ID" value={item.id} mono />
        </div>
      </div>

      <Card>
        <div className="card-body row">
          <Icon name="lock" size={15} style={{ color: "var(--text-subtle)" }} />
          <div className="small muted grow">
            This item is encrypted with your master key. The server only stores
            ciphertext.
          </div>
        </div>
      </Card>
    </div>
  );
}

function Info({
  label,
  value,
  mono,
}: {
  label: string;
  value?: string;
  mono?: boolean;
}) {
  return (
    <div className="field-block">
      <span className="k">{label}</span>
      <span className={`v ${mono ? "mono" : ""}`}>{value || "—"}</span>
    </div>
  );
}

function scheduleClipboardClear(copiedValue: string, onCleared?: () => void) {
  if (!copiedValue) return;
  window.setTimeout(() => {
    void navigator.clipboard
      ?.readText?.()
      .then((cur) => {
        if (cur === copiedValue) {
          return navigator.clipboard.writeText("").then(() => onCleared?.());
        }
      })
      .catch(() => undefined);
  }, 30_000);
}

function SecretRow({
  label,
  value,
  lines,
}: {
  label: string;
  value: string;
  lines?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const toast = useToast();
  const masked = lines
    ? "•".repeat(Math.min(value.length, 48))
    : "•".repeat(Math.min(value.length, 24));
  return (
    <div className="field-block">
      <span className="k">{label}</span>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div
          className="secret-value grow"
          style={
            lines
              ? { whiteSpace: "pre-wrap", wordBreak: "break-word", paddingTop: 6 }
              : undefined
          }
        >
          {visible ? value || "—" : value ? masked : "—"}
        </div>
        <IconButton
          icon={visible ? "eyeOff" : "eye"}
          label={visible ? `Hide ${label}` : `Reveal ${label}`}
          onClick={() => setVisible((v) => !v)}
        />
        <Button
          size="sm"
          variant="ghost"
          icon="copy"
          disabled={!value}
          onClick={() => {
            void navigator.clipboard
              .writeText(value)
              .then(() => {
                toast.push({
                  title: `${label} copied`,
                  description: "Clipboard will clear in 30s.",
                  variant: "success",
                });
                scheduleClipboardClear(value);
              })
              .catch(() => undefined);
          }}
        >
          Copy
        </Button>
      </div>
    </div>
  );
}

function TotpRow({ secret }: { secret: string }) {
  const [code, setCode] = useState("······");
  const [remaining, setRemaining] = useState(30);
  const toast = useToast();

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const now = Date.now();
        const period = 30;
        const next = await generateTOTP(secret, period);
        if (cancelled) return;
        setCode(next);
        setRemaining(period - Math.floor((now / 1000) % period));
      } catch {
        if (!cancelled) setCode("invalid");
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [secret]);

  return (
    <div className="field-block">
      <span className="k">One-time code</span>
      <div className="row">
        <div className="secret-value grow" style={{ letterSpacing: 3 }}>
          {code}
        </div>
        <Badge tone={remaining <= 5 ? "warning" : "neutral"}>
          {remaining}s
        </Badge>
        <CopyButton
          value={code}
          label="Copy code"
        />
      </div>
      <span className="hint">
        Rotates every 30 seconds.{" "}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ height: "auto", padding: 0 }}
          onClick={() => {
            void navigator.clipboard
              .writeText(code)
              .then(() =>
                toast.push({ title: "Code copied", variant: "success" }),
              )
              .catch(() => undefined);
          }}
        >
          Copy now
        </button>
      </span>
    </div>
  );
}

function base32Decode(input: string): Uint8Array {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = input.replace(/[\s=]/g, "").toUpperCase();
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

async function generateTOTP(secret: string, period: number): Promise<string> {
  const keyBytes = base32Decode(secret);
  if (keyBytes.length === 0) throw new Error("invalid secret");
  const counter = Math.floor(Date.now() / 1000 / period);
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setUint32(0, Math.floor(counter / 2 ** 32));
  view.setUint32(4, counter >>> 0);
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes as unknown as BufferSource,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, buffer));
  const offset = (sig[sig.length - 1] as number) & 0x0f;
  const binary =
    (((sig[offset] as number) & 0x7f) << 24) |
    ((sig[offset + 1] as number) << 16) |
    ((sig[offset + 2] as number) << 8) |
    (sig[offset + 3] as number);
  return String(binary % 1_000_000).padStart(6, "0");
}

function PasswordHealthView({
  report,
  onSelect,
}: {
  report: PasswordHealthReport;
  onSelect: (item: DecryptedItem) => void;
}) {
  const scoreTone =
    report.score >= 80 ? "success" : report.score >= 50 ? "warning" : "danger";

  return (
    <div className="stack-lg" style={{ maxWidth: 760 }}>
      <div className="row">
        <div className="grow">
          <div className="title-xl">Password health</div>
          <div className="small muted">
            Computed locally on your device across {report.totalLogins} active{" "}
            {report.totalLogins === 1 ? "login" : "logins"}.
          </div>
        </div>
        <Badge tone={scoreTone}>{report.score}% score</Badge>
      </div>

      {report.totalLogins === 0 ? (
        <EmptyState
          icon="shieldCheck"
          title="No logins to audit yet"
          description="Add login items to see password strength, reuse, and 2FA coverage."
        />
      ) : (
        <>
          <Card>
            <div className="card-body stack">
              <div className="title-md">
                Weak passwords ({report.weak.length})
              </div>
              {report.weak.length === 0 ? (
                <div className="small subtle">No weak passwords detected.</div>
              ) : (
                report.weak.map(({ item, reason }) => (
                  <div className="row" key={item.id}>
                    <div className="grow">
                      <div style={{ fontWeight: 600 }}>{item.name}</div>
                      <div className="small subtle">{reason}</div>
                    </div>
                    <Button size="sm" onClick={() => onSelect(item)}>
                      Update
                    </Button>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <div className="card-body stack">
              <div className="title-md">
                Reused passwords ({report.reused.length} groups)
              </div>
              {report.reused.length === 0 ? (
                <div className="small subtle">Every login uses a unique password.</div>
              ) : (
                report.reused.map((group, idx) => {
                  const first = group.items[0];
                  return (
                    <div className="row wrap" key={idx}>
                      <span className="small grow">
                        Shared across:{" "}
                        {group.items.map((i) => i.name).join(", ")}
                      </span>
                      {first && (
                        <Button size="sm" onClick={() => onSelect(first)}>
                          Rotate
                        </Button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </Card>

          <Card>
            <div className="card-body stack">
              <div className="title-md">
                Missing TOTP 2FA ({report.missingTotp.length})
              </div>
              {report.missingTotp.length === 0 ? (
                <div className="small subtle">All logins have TOTP configured.</div>
              ) : (
                report.missingTotp.slice(0, 10).map((item) => (
                  <div className="row" key={item.id}>
                    <div className="grow small">{item.name}</div>
                    <Button size="sm" variant="ghost" onClick={() => onSelect(item)}>
                      Add TOTP
                    </Button>
                  </div>
                ))
              )}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
