import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Avatar,
  Badge,
  Banner,
  Button,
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
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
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
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="brand">
          <span className="brand-mark">
            <Icon name="building" size={16} />
          </span>
          <div className="grow">
            <div className="brand-name">LockKeep</div>
            <div className="brand-sub">For organizations</div>
          </div>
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
              aria-current={view === item.id ? "page" : undefined}
              onClick={() => {
                onNavigate(item.id);
                setSidebarOpen(false);
              }}
            >
              <Icon name={item.icon} size={16} />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="nav-section" />

        <div className="sidebar-footer">
          <div className="row" style={{ padding: "4px 6px 8px" }}>
            <Avatar name={profile?.displayName ?? "?"} src={profile?.avatarUrl} />
            <div className="grow truncate">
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
            onClick={() => setSidebarOpen((v) => !v)}
          />
          <div className="row grow" style={{ minWidth: 0 }}>
            <span className="small muted">Organizations</span>
            <Icon name="chevronRight" size={13} style={{ color: "var(--text-subtle)" }} />
            <span className="small" style={{ fontWeight: 600 }}>
              {orgName}
            </span>
          </div>
          <ThemeToggle />
          <Button
            size="sm"
            icon="shieldCheck"
            onClick={() => window.open(PERSONAL_APP_URL, "_blank", "noopener")}
          >
            Personal vault
          </Button>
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
        <div
          onClick={() => setSidebarOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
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

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        className="org-switcher"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="org-badge">{initials || "O"}</span>
        <span className="grow" style={{ minWidth: 0 }}>
          <span className="brand-name truncate" style={{ display: "block" }}>
            {orgName}
          </span>
          <span className="brand-sub truncate" style={{ display: "block" }}>
            Switch organization
          </span>
        </span>
        <RoleBadge role={role} />
        <Icon name="chevronDown" size={14} style={{ color: "var(--text-subtle)" }} />
      </button>
      {open && (
        <div
          className="menu-panel"
          role="menu"
          style={{ left: 0, right: 0, top: "calc(100% + 6px)", maxHeight: 300, overflowY: "auto" }}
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
