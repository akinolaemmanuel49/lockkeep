import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  Avatar,
  Badge,
  Banner,
  Button,
  CornerToggle,
  Icon,
  IconButton,
  Menu,
  ThemeToggle,
  useToast,
  type IconName,
} from "@lockkeep/ui";
import { canManageMembers, errorMessage, type PendingInvite } from "@lockkeep/core";
import { useOrgs } from "../orgs";
import { useSession } from "../session";
import { RoleBadge } from "../roles";
import { clients, PERSONAL_APP_URL } from "../api";

export type OrgView = "projects" | "members" | "audit" | "settings";

const NAV: Array<{ id: OrgView; label: string; icon: IconName }> = [
  { id: "projects", label: "Projects", icon: "folderKanban" },
  { id: "members", label: "Members", icon: "users" },
  { id: "audit", label: "Audit log", icon: "activity" },
  { id: "settings", label: "Settings", icon: "settings" },
];

export function Shell({
  view,
  onNavigate,
  children,
}: {
  view: OrgView;
  onNavigate: (view: OrgView) => void;
  children: ReactNode;
}) {
  const { current, orgs, role, selectOrg, refresh } = useOrgs();
  const { profile, logout } = useSession();
  const toast = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("lockkeep.org.sidebarCollapsed") === "1";
    } catch {
      return false;
    }
  });
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("lockkeep.org.sidebarCollapsed", next ? "1" : "0");
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };
  const [urlInviteToken, setUrlInviteToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("invite");
  });

  useEffect(() => {
    void clients.org
      .listPendingInvites()
      .then(setPendingInvites)
      .catch(() => undefined);
  }, []);

  const acceptUrlInvite = async () => {
    if (!urlInviteToken) return;
    try {
      const summary = await clients.org.acceptInvite(urlInviteToken);
      toast.push({
        title: "Joined organization",
        description: summary.organization.name,
        variant: "success",
      });
      setUrlInviteToken(null);
      window.history.replaceState({}, "", window.location.pathname);
      await refresh();
      selectOrg(summary.organization.slug);
    } catch (err) {
      toast.push({
        title: "Could not accept invite",
        description: errorMessage(err),
        variant: "error",
      });
    }
  };

  const orgName = current?.organization.name ?? "Organizations";
  const orgSlug = current?.organization.slug ?? "";
  const initials = orgName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="app">
      <aside className={`sidebar ${sidebarOpen ? "open" : ""} ${sidebarCollapsed ? "collapsed" : ""}`}>
        <div className="brand">
          <span className="brand-mark">
            <Icon name="building" size={16} />
          </span>
          <div className="grow brand-text">
            <div className="brand-name">LockKeep</div>
            <div className="brand-sub">For organizations</div>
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

        <OrgSwitcher
          orgName={orgName}
          initials={initials}
          orgs={orgs.map((o) => ({
            slug: o.organization.slug,
            name: o.organization.name,
            role: o.role,
          }))}
          activeSlug={orgSlug}
          role={role}
          onSelect={selectOrg}
          onCreate={() => onNavigate("settings")}
          canCreate={canManageMembers(role)}
        />

        <div className="nav-section nav-label">Organization</div>
        <nav className="stack" style={{ gap: 2 }}>
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className="nav-item"
              title={item.label}
              aria-current={view === item.id ? "page" : undefined}
              onClick={() => {
                onNavigate(item.id);
                setSidebarOpen(false);
              }}
            >
              <Icon name={item.icon} size={16} />
              <span className="nav-item-label">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="nav-section" />

        <div className="sidebar-footer">
          <div className="row" style={{ padding: "4px 6px 8px" }}>
            <Avatar name={profile?.displayName ?? "?"} src={profile?.avatarUrl} />
            <div className="grow truncate sidebar-footer-text">
              <div className="small" style={{ fontWeight: 600 }}>
                {profile?.displayName}
              </div>
              <div className="small subtle">Signed in</div>
            </div>
            <Menu
              items={[
                {
                  label: "Personal vault",
                  icon: "shieldCheck",
                  onClick: () => window.open(PERSONAL_APP_URL, "_blank", "noopener"),
                },
                "separator",
                {
                  label: "Sign out",
                  icon: "logout",
                  danger: true,
                  onClick: logout,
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
          <div className="row grow" style={{ minWidth: 0 }}>
            <span className="small muted hide-mobile">Organizations</span>
            <Icon name="chevronRight" size={13} className="hide-mobile" style={{ color: "var(--text-subtle)" }} />
            <span className="small truncate" style={{ fontWeight: 600 }}>
              {orgName}
            </span>
          </div>
          <CornerToggle />
          <ThemeToggle />
          <span className="hide-mobile">
            <Button
              size="sm"
              icon="shieldCheck"
              onClick={() => window.open(PERSONAL_APP_URL, "_blank", "noopener")}
            >
              Personal vault
            </Button>
          </span>
        </header>
        <div className="page">
          {urlInviteToken && (
            <div style={{ marginBottom: 14 }}>
              <Banner tone="accent" icon="users">
                <div className="row wrap" style={{ gap: 8 }}>
                  <span className="grow">
                    You have an organization invitation link. Accept to join?
                  </span>
                  <Button size="sm" variant="primary" onClick={() => void acceptUrlInvite()}>
                    Accept invite
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setUrlInviteToken(null);
                      window.history.replaceState({}, "", window.location.pathname);
                    }}
                  >
                    Dismiss
                  </Button>
                </div>
              </Banner>
            </div>
          )}
          {pendingInvites.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <Banner tone="accent" icon="users">
                You have {pendingInvites.length} pending organization{" "}
                {pendingInvites.length === 1 ? "invitation" : "invitations"}:{" "}
                {pendingInvites.map((i) => `${i.orgName} (${i.role})`).join(", ")}.
                Ask an admin for the invite link to accept.
              </Banner>
            </div>
          )}
          {children}
        </div>
      </div>

      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close sidebar"
          onClick={() => setSidebarOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            border: 0,
            padding: 0,
            background: "rgba(10,12,20,.4)",
            zIndex: 90,
          }}
        />
      )}
    </div>
  );
}

function OrgSwitcher({
  orgName,
  initials,
  orgs,
  activeSlug,
  role,
  onSelect,
  onCreate,
  canCreate,
}: {
  orgName: string;
  initials: string;
  orgs: Array<{ slug: string; name: string; role: import("@lockkeep/core").OrgRole }>;
  activeSlug: string;
  role: import("@lockkeep/core").OrgRole;
  onSelect: (slug: string) => void;
  onCreate: () => void;
  canCreate: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({
    position: "fixed",
    visibility: "hidden",
  });

  const updatePosition = useCallback(() => {
    const trigger = ref.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;
    const rect = trigger.getBoundingClientRect();
    const pad = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.max(rect.width, 220);
    const left = Math.max(pad, Math.min(rect.left, Math.max(pad, vw - width - pad)));
    const ph = panel.offsetHeight || 200;
    const spaceBelow = vh - rect.bottom - pad;
    const spaceAbove = rect.top - pad;
    let top = rect.bottom + 6;
    if (spaceBelow < ph + 6 && spaceAbove > spaceBelow) {
      top = Math.max(pad, rect.top - 6 - ph);
    } else {
      top = Math.max(pad, Math.min(top, Math.max(pad, vh - ph - pad)));
    }
    setPanelStyle({
      position: "fixed",
      left,
      top,
      width,
      right: "auto",
      maxHeight: Math.min(300, Math.max(120, vh - pad * 2)),
      overflowY: "auto",
      zIndex: 120,
      visibility: "visible",
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onReposition = () => updatePosition();
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, updatePosition]);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        className="org-switcher"
        title={`Switch organization (${orgName})`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="org-badge">{initials || "O"}</span>
        <span className="grow org-switcher-text" style={{ minWidth: 0 }}>
          <span className="brand-name truncate" style={{ display: "block" }}>
            {orgName}
          </span>
          <span className="brand-sub truncate" style={{ display: "block" }}>
            Switch organization
          </span>
        </span>
        <RoleBadge role={role} />
        <Icon name="chevronDown" size={14} className="org-switcher-chevron" style={{ color: "var(--text-subtle)" }} />
      </button>
      {open && (
        <div
          ref={panelRef}
          className="menu-panel"
          role="menu"
          style={panelStyle}
        >
          {orgs.map((o) => (
            <button
              key={o.slug}
              type="button"
              role="menuitem"
              className="menu-item"
              style={{ justifyContent: "space-between" }}
              onClick={() => {
                setOpen(false);
                onSelect(o.slug);
              }}
            >
              <span className="row">
                <Icon name="building" size={15} />
                <span className="truncate">{o.name}</span>
              </span>
              {o.slug === activeSlug ? (
                <Icon name="check" size={14} />
              ) : (
                <RoleBadge role={o.role} />
              )}
            </button>
          ))}
          {canCreate && (
            <>
              <div className="menu-sep" />
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  setOpen(false);
                  onCreate();
                }}
              >
                <Icon name="plus" size={15} />
                Create organization
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function PageHeader({
  title,
  sub,
  actions,
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        <div className="title-xl">{title}</div>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {actions && <div className="row wrap">{actions}</div>}
    </div>
  );
}

export function EmptyOrg() {
  const { profile } = useSession();
  return (
    <div className="center" style={{ minHeight: "calc(100vh - 120px)" }}>
      <div className="stack" style={{ alignItems: "center", maxWidth: 420, textAlign: "center", gap: 10 }}>
        <span className="brand-mark" style={{ width: 52, height: 52, borderRadius: 16 }}>
          <Icon name="building" size={24} />
        </span>
        <div className="title-lg">Welcome, {profile?.displayName}</div>
        <p className="muted" style={{ margin: 0 }}>
          You are not a member of any organization yet. Create one to start
          sharing API keys, credentials and configuration with your team.
        </p>
        <Badge tone="neutral">No organizations</Badge>
      </div>
    </div>
  );
}
