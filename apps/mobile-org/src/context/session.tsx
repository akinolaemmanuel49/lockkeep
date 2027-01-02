import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  createClients,
  type Account,
  type MeResult,
  type OrgClient,
  type PersonalClient,
  type Profile,
} from "@lockkeep/core";
import {
  createSecureTokenStore,
  DEFAULT_ORG_API_URL,
  DEFAULT_PERSONAL_API_URL,
  getConfiguredUrls,
  setConfiguredUrls,
} from "../lib/storage";
import {
  authenticateBiometric,
  getBiometricLockEnabled,
  isBiometricAvailable,
  setBiometricLockEnabled,
} from "../lib/biometrics";

export type SessionStatus = "loading" | "anon" | "authed";

interface SessionContextValue {
  status: SessionStatus;
  clients: { personal: PersonalClient; org: OrgClient };
  personalUrl: string;
  orgUrl: string;
  account: Account | null;
  profile: Profile | null;
  me: MeResult | null;
  biometricReady: boolean;
  biometricLock: boolean;
  biometricUnlocked: boolean;
  unlockBiometric: () => Promise<boolean>;
  toggleBiometricLock: (enabled: boolean) => Promise<void>;
  login: (
    email: string,
    password: string,
  ) => Promise<{ mfaRequired: boolean; mfaToken?: string }>;
  loginMfa: (mfaToken: string, code: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<MeResult | null>;
  updateUrls: (personalUrl: string, orgUrl: string) => Promise<void>;
}

const tokenStore = createSecureTokenStore("lockkeep.mobile.org.tokens");
const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [personalUrl, setPersonalUrl] = useState(DEFAULT_PERSONAL_API_URL);
  const [orgUrl, setOrgUrl] = useState(DEFAULT_ORG_API_URL);
  const [clients, setClients] = useState(() =>
    createClients({
      personalUrl: DEFAULT_PERSONAL_API_URL,
      orgUrl: DEFAULT_ORG_API_URL,
      tokens: tokenStore,
    }),
  );
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [me, setMe] = useState<MeResult | null>(null);
  const [biometricReady, setBiometricReady] = useState(false);
  const [biometricLock, setBiometricLock] = useState(false);
  const [biometricUnlocked, setBiometricUnlocked] = useState(true);

  const loadMe = useCallback(
    async (target: {
      personal: PersonalClient;
      org: OrgClient;
    }): Promise<MeResult | null> => {
      try {
        const res = await target.personal.me();
        setMe(res);
        setStatus("authed");
        return res;
      } catch {
        setMe(null);
        setStatus("anon");
        return null;
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      const [urls, , bioReady, bioEnabled] = await Promise.all([
        getConfiguredUrls(),
        tokenStore.hydrate(),
        isBiometricAvailable(),
        getBiometricLockEnabled(),
      ]);
      if (!active) return;
      setPersonalUrl(urls.personalUrl);
      setOrgUrl(urls.orgUrl);
      setBiometricReady(bioReady);
      const lockActive = bioReady && bioEnabled;
      setBiometricLock(lockActive);
      setBiometricUnlocked(!lockActive);

      const nextClients = createClients({
        personalUrl: urls.personalUrl,
        orgUrl: urls.orgUrl,
        tokens: tokenStore,
      });
      setClients(nextClients);

      if (!tokenStore.get()) {
        setStatus("anon");
        return;
      }
      try {
        await nextClients.personal.refreshSession();
      } catch {
        if (!active) return;
        tokenStore.set(null);
        setMe(null);
        setStatus("anon");
        return;
      }
      if (!active) return;
      await loadMe(nextClients);
    })();
    return () => {
      active = false;
    };
  }, [loadMe]);

  const unlockBiometric = useCallback(async () => {
    const ok = await authenticateBiometric("Unlock LockKeep Organizations");
    if (ok) setBiometricUnlocked(true);
    return ok;
  }, []);

  const toggleBiometricLock = useCallback(async (enabled: boolean) => {
    await setBiometricLockEnabled(enabled);
    setBiometricLock(enabled);
    setBiometricUnlocked(true);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await clients.personal.login({ email, password });
      if (res.mfa_required && res.mfa_token) {
        return { mfaRequired: true, mfaToken: res.mfa_token };
      }
      setBiometricUnlocked(true);
      await loadMe(clients);
      return { mfaRequired: false };
    },
    [clients, loadMe],
  );

  const loginMfa = useCallback(
    async (mfaToken: string, code: string) => {
      await clients.personal.loginMfa({ mfa_token: mfaToken, code });
      setBiometricUnlocked(true);
      await loadMe(clients);
    },
    [clients, loadMe],
  );

  const register = useCallback(
    async (email: string, password: string, displayName: string) => {
      await clients.personal.register({ email, password, displayName });
      setBiometricUnlocked(true);
      await loadMe(clients);
    },
    [clients, loadMe],
  );

  const logout = useCallback(async () => {
    try {
      await clients.personal.logout();
    } catch {
      // Ignore network errors.
    }
    tokenStore.set(null);
    setMe(null);
    setStatus("anon");
  }, [clients]);

  const updateUrls = useCallback(async (nextP: string, nextO: string) => {
    const saved = await setConfiguredUrls(nextP, nextO);
    setPersonalUrl(saved.personalUrl);
    setOrgUrl(saved.orgUrl);
    setClients(
      createClients({
        personalUrl: saved.personalUrl,
        orgUrl: saved.orgUrl,
        tokens: tokenStore,
      }),
    );
    setMe(null);
    setStatus("anon");
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      status,
      clients,
      personalUrl,
      orgUrl,
      account: me?.account ?? null,
      profile: me?.profile ?? null,
      me,
      biometricReady,
      biometricLock,
      biometricUnlocked,
      unlockBiometric,
      toggleBiometricLock,
      login,
      loginMfa,
      register,
      logout,
      refreshMe: () => loadMe(clients),
      updateUrls,
    }),
    [
      status,
      clients,
      personalUrl,
      orgUrl,
      me,
      biometricReady,
      biometricLock,
      biometricUnlocked,
      unlockBiometric,
      toggleBiometricLock,
      login,
      loginMfa,
      register,
      logout,
      loadMe,
      updateUrls,
    ],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
