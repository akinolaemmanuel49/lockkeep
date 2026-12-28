import { useState } from "react";
import { Icon, Spinner, ThemeProvider, ToastProvider } from "@lockkeep/ui";
import { SessionProvider, useSession } from "./session";
import { AuthScreen } from "./screens/AuthScreen";
import { AdminShell, type AdminView } from "./screens/AdminShell";
import { MetricsScreen } from "./screens/MetricsScreen";
import { AppearanceScreen } from "./screens/AppearanceScreen";
import { PERSONAL_API_URL } from "./api";

function Root() {
  const { status } = useSession();
  const [view, setView] = useState<AdminView>("metrics");

  if (status === "loading") {
    return (
      <div className="center" style={{ minHeight: "100vh" }}>
        <div className="stack" style={{ alignItems: "center", gap: 14 }}>
          <span className="brand-mark" style={{ width: 44, height: 44 }}>
            <Icon name="shieldCheck" size={21} />
          </span>
          <Spinner label="Opening LockKeep Admin…" />
        </div>
      </div>
    );
  }

  if (status === "anon") return <AuthScreen />;

  return (
    <AdminShell view={view} onNavigate={setView}>
      {view === "metrics" ? <MetricsScreen /> : <AppearanceScreen />}
    </AdminShell>
  );
}

export function App() {
  return (
    <ThemeProvider
      product="admin"
      uiSettingsUrl={`${PERSONAL_API_URL}/ui-settings`}
    >
      <ToastProvider>
        <SessionProvider>
          <Root />
        </SessionProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
