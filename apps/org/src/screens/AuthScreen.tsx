import { AccountAuthScreen } from "@lockkeep/ui";
import { errorMessage } from "@lockkeep/core";
import { useSession } from "../session";
import { PERSONAL_APP_URL } from "../api";

export function AuthScreen() {
  const { login, loginMfa, register, bootError } = useSession();

  return (
    <AccountAuthScreen
      brandSub="For organizations"
      headline="Shared secrets, clear ownership."
      sub="A home for team credentials, API keys and configuration — with versioning, roles and an audit trail that your security team will actually like."
      footerNote="Server-sealed at rest · Role-gated · Audited"
      asideIcon="building"
      cardTitle="LockKeep Organizations"
      cardSub="Sign in or create an account"
      allowRegister
      emailId="org-email"
      passwordId="org-password"
      nameId="org-name"
      mfaId="org-mfa"
      features={[
        {
          icon: "users",
          title: "Organizations with real roles",
          body: "One account, many organizations, a different role in each.",
        },
        {
          icon: "database",
          title: "Versioned secret paths",
          body: "HashiCorp-style paths keep every value and its history.",
        },
        {
          icon: "activity",
          title: "Audit by default",
          body: "Every read, write and membership change is recorded.",
        },
      ]}
      bootError={bootError}
      formatError={errorMessage}
      onLogin={login}
      onLoginMfa={loginMfa}
      onRegister={register}
      footer={
        <div className="auth-alt">
          Looking for your personal passwords?{" "}
          <a href={PERSONAL_APP_URL}>Open LockKeep Personal →</a>
        </div>
      }
    />
  );
}
