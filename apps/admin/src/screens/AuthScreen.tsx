import { AccountAuthScreen } from "@lockkeep/ui";
import { errorMessage } from "@lockkeep/core";
import { useSession } from "../session";
import { ORG_APP_URL, PERSONAL_APP_URL } from "../api";

export function AuthScreen() {
  const { login, loginMfa, bootError } = useSession();

  return (
    <AccountAuthScreen
      brandSub="Platform Admin"
      headline="Operational visibility without secret access."
      sub="Monitor CPU, memory, HTTP throughput, storage footprint, and platform-wide UI appearance — with zero visibility into user or organization secrets."
      footerNote="Restricted to ADMIN_EMAILS allowlist"
      asideIcon="shieldCheck"
      cardTitle="LockKeep Admin"
      cardSub="Sign in with an administrator account"
      emailId="admin-email"
      passwordId="admin-password"
      mfaId="admin-mfa"
      bootError={bootError}
      formatError={errorMessage}
      onLogin={login}
      onLoginMfa={loginMfa}
      footer={
        <div className="auth-alt">
          <a href={PERSONAL_APP_URL}>Personal Vault</a> ·{" "}
          <a href={ORG_APP_URL}>Organizations</a>
        </div>
      }
    />
  );
}
