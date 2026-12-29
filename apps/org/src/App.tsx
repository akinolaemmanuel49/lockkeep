import { useEffect, useState } from "react";
import { Icon, Spinner, ThemeProvider, ToastProvider } from "@lockkeep/ui";
import type { Project } from "@lockkeep/core";
import { SessionProvider, useSession } from "./session";
import { OrgsProvider, useOrgs } from "./orgs";
import { AuthScreen } from "./screens/AuthScreen";
import { NoOrgScreen } from "./screens/NoOrgScreen";
import { Shell, type OrgView } from "./screens/Shell";
import { ProjectsScreen } from "./screens/ProjectsScreen";
import { ProjectScreen } from "./screens/ProjectScreen";
import { MembersScreen } from "./screens/MembersScreen";
import { AuditScreen } from "./screens/AuditScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { PERSONAL_API_URL } from "./api";

function OrgApp() {
  const { current } = useOrgs();
  const [view, setView] = useState<OrgView>("projects");
  const [project, setProject] = useState<Project | null>(null);
  const slug = current?.organization.slug;

  useEffect(() => {
    setView("projects");
    setProject(null);
  }, [slug]);

  if (!current) return <NoOrgScreen />;

  const navigate = (next: OrgView) => {
    setProject(null);
    setView(next);
  };

  return (
    <Shell view={view} onNavigate={navigate}>
      {project ? (
        <ProjectScreen
          project={project}
          onBack={() => setProject(null)}
          onDeleted={() => setProject(null)}
        />
      ) : view === "projects" ? (
        <ProjectsScreen onOpen={setProject} />
      ) : view === "members" ? (
        <MembersScreen />
      ) : view === "audit" ? (
        <AuditScreen />
      ) : (
        <SettingsScreen />
      )}
    </Shell>
  );
}

function Root() {
  const { status } = useSession();

  if (status === "loading") {
    return (
      <div className="center" style={{ minHeight: "100vh" }}>
        <div className="stack" style={{ alignItems: "center", gap: 14 }}>
          <span className="brand-mark" style={{ width: 44, height: 44 }}>
            <Icon name="building" size={21} />
          </span>
          <Spinner label="Opening LockKeep Organizations…" />
        </div>
      </div>
    );
  }

  if (status === "anon") return <AuthScreen />;

  return (
    <OrgsProvider>
      <OrgApp />
    </OrgsProvider>
  );
}

export function App() {
  return (
    <ThemeProvider product="org" uiSettingsUrl={`${PERSONAL_API_URL}/ui-settings`}>
      <ToastProvider>
        <SessionProvider>
          <Root />
        </SessionProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
