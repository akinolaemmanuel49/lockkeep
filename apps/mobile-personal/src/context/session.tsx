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
  PersonalClient,
  type Account,
  type MeResult,
  type Profile,
} from "@lockkeep/core";
import {
  createSecureTokenStore,
  DEFAULT_PERSONAL_API_URL,
} from "../lib/storage";
import { clearBiometricVaultKey } from "../lib/biometrics";

export type SessionStatus = "loading" | "anon" | "authed";

interface SessionContextValue {
  status: SessionStatus;
  client: PersonalClient;
  apiUrl: string;
  account: Account | null;
  profile: Profile | null;
  me: MeResult | null;
  bootError: string | null;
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
}

const tokenStore = createSecureTokenStore("lockkeep.mobile.personal.tokens");
const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const apiUrl = DEFAULT_PERSONAL_API_URL;
  const [client] = useState(
    () =>
      new PersonalClient({
        baseUrl: DEFAULT_PERSONAL_API_URL,
        tokens: tokenStore,
      }),
  );
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [me, setMe] = useState<MeResult | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const loadMe = useCallback(
    async (targetClient: PersonalClient): Promise<MeResult | null> => {
      try {
        const res = await targetClient.me();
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
      await tokenStore.hydrate();
      if (!active) return;

      if (!tokenStore.get()) {
        setStatus("anon");
        return;
      }
      try {
        await client.refreshSession();
      } catch {
        if (!active) return;
        tokenStore.set(null);
        setMe(null);
        setStatus("anon");
        return;
      }
      if (!active) return;
      await loadMe(client);
    })();
    return () => {
      active = false;
    };
  }, [client, loadMe]);

  const login = useCallback(
    async (email: string, password: string) => {
      setBootError(null);
      const res = await client.login({ email, password });
      if (res.mfa_required && res.mfa_token) {
        return { mfaRequired: true, mfaToken: res.mfa_token };
      }
      await loadMe(client);
      return { mfaRequired: false };
    },
    [client, loadMe],
  );

  const loginMfa = useCallback(
    async (mfaToken: string, code: string) => {
      await client.loginMfa({ mfa_token: mfaToken, code });
      await loadMe(client);
    },
    [client, loadMe],
  );

  const register = useCallback(
    async (email: string, password: string, displayName: string) => {
      await client.register({ email, password, displayName });
      await loadMe(client);
    },
    [client, loadMe],
  );

  const logout = useCallback(async () => {
    try {
      await client.logout();
    } catch {
      // Ignore network errors on logout.
    }
    tokenStore.set(null);
    await clearBiometricVaultKey();
    setMe(null);
    setStatus("anon");
  }, [client]);

  const value = useMemo<SessionContextValue>(
    () => ({
      status,
      client,
      apiUrl,
      account: me?.account ?? null,
      profile: me?.profile ?? null,
      me,
      bootError,
      login,
      loginMfa,
      register,
      logout,
      refreshMe: () => loadMe(client),
    }),
    [
      status,
      client,
      apiUrl,
      me,
      bootError,
      login,
      loginMfa,
      register,
      logout,
      loadMe,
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
