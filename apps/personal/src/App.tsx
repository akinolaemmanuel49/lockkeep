import { Icon, Spinner, ThemeProvider, ToastProvider } from "@lockkeep/ui";
import { SessionProvider, useSession } from "./session";
import { VaultProvider, useVault } from "./vault";
import {
  AuthScreen,
  OnboardingScreen,
  UnlockScreen,
} from "./screens/AuthScreens";
import { VaultScreen } from "./screens/VaultScreen";
import { PERSONAL_API_URL } from "./api";

function Root() {
  const { status, me } = useSession();
  const vault = useVault();

  if (status === "loading") {
    return (
      <div className="center" style={{ minHeight: "100vh" }}>
        <div className="stack" style={{ alignItems: "center", gap: 14 }}>
          <span className="brand-mark" style={{ width: 44, height: 44 }}>
            <Icon name="shieldCheck" size={21} />
          </span>
          <Spinner label="Opening LockKeep…" />
        </div>
      </div>
    );
  }

  if (status === "anon") return <AuthScreen />;

  if (!me?.vault.hasVault) return <OnboardingScreen />;

  if (vault.locked) return <UnlockScreen />;

  return <VaultScreen />;
}

export function App() {
  return (
    <ThemeProvider product="personal" uiSettingsUrl={`${PERSONAL_API_URL}/ui-settings`}>
      <ToastProvider>
        <SessionProvider>
          <VaultProvider>
            <Root />
          </VaultProvider>
        </SessionProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
