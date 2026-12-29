import { useState, type ReactNode } from "react";
import {
  Avatar,
  CornerToggle,
  Icon,
  IconButton,
  Menu,
  ThemeToggle,
  type IconName,
} from "@lockkeep/ui";
import { useSession } from "../session";
import { ORG_APP_URL, PERSONAL_APP_URL } from "../api";

export type AdminView = "metrics" | "appearance";

const NAV: Array<{ id: AdminView; label: string; icon: IconName }> = [
  { id: "metrics", label: "Resource usage", icon: "activity" },
  { id: "appearance", label: "UI appearance", icon: "settings" },
];

export function AdminShell({
  view,
  onNavigate,
  children,
}: {
  view: AdminView;
  onNavigate: (view: AdminView) => void;
  children: ReactNode;
}) {
  const { account, profile, logout } = useSession();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("lockkeep.admin.sidebarCollapsed") === "1";
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("lockkeep.admin.sidebarCollapsed", next ? "1" : "0");
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };

  return (
    <div className="app">
      <aside
        className={`sidebar ${sidebarOpen ? "open" : ""} ${collapsed ? "collapsed" : ""}`}
      >
        <div className="brand">
          <span className="brand-mark">
            <Icon name="shieldCheck" size={16} />
          </span>
          <div className="grow brand-text">
            <div className="brand-name">LockKeep</div>
            <div className="brand-sub">Platform Admin</div>
          </div>
          <IconButton
            icon={collapsed ? "chevronRight" : "chevronLeft"}
            label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="desktop-only"
            onClick={toggleCollapsed}
          />
          <IconButton
            icon="x"
            label="Close navigation"
            className="mobile-only"
            onClick={() => setSidebarOpen(false)}
          />
        </div>

        <div className="nav-section nav-label">Platform</div>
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
              <div className="small subtle truncate">{account?.email}</div>
            </div>
            <Menu
              items={[
                {
                  label: "Personal vault",
                  icon: "shieldCheck",
                  onClick: () => window.open(PERSONAL_APP_URL, "_blank", "noopener"),
                },
                {
                  label: "Organizations",
                  icon: "building",
                  onClick: () => window.open(ORG_APP_URL, "_blank", "noopener"),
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
            <span className="small muted">Admin</span>
            <Icon name="chevronRight" size={13} style={{ color: "var(--text-subtle)" }} />
            <span className="small" style={{ fontWeight: 600 }}>
              {view === "metrics" ? "Resource usage" : "UI appearance"}
            </span>
          </div>
          <CornerToggle />
          <ThemeToggle />
        </header>
        <div className="page">{children}</div>
      </div>

      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(10,12,20,.4)",
            zIndex: 90,
            border: 0,
            borderRadius: 0,
          }}
        />
      )}
    </div>
  );
}
