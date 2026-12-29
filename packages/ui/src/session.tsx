import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type SessionStatus = "loading" | "anon" | "authed";

export interface SessionClient<TMe, TAccount, TProfile> {
  tokens?: {
    get: () => unknown;
    set: (tokens: null) => void;
  };
  refreshSession: () => Promise<unknown>;
  me: () => Promise<TMe>;
  login: (input: { email: string; password: string }) => Promise<{
    mfa_required?: boolean;
    mfa_token?: string;
  }>;
  loginMfa: (input: { mfa_token: string; code: string }) => Promise<unknown>;
  register: (input: {
    email: string;
    password: string;
    displayName: string;
  }) => Promise<unknown>;
  logout: () => Promise<unknown> | void;
  updateMe: (input: {
    displayName?: string;
    avatarUrl?: string;
  }) => Promise<{ profile: TProfile }>;
  _accountType?: TAccount;
}

export interface SessionApi<TMe, TAccount, TProfile> {
  status: SessionStatus;
  account: TAccount | null;
  profile: TProfile | null;
  me: TMe | null;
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
  logout: () => void;
  refreshMe: () => Promise<TMe | null>;
  updateProfile: (input: {
    displayName?: string;
    avatarUrl?: string;
  }) => Promise<void>;
}

export function createSessionContext<
  TMe extends { account: TAccount; profile: TProfile },
  TAccount,
  TProfile,
>({
  client,
  tokens,
  formatError,
}: {
  client: SessionClient<TMe, TAccount, TProfile>;
  tokens?: { get: () => unknown; set: (value: null) => void };
  formatError: (err: unknown) => string;
}) {
  const tokenStore = tokens ?? client.tokens;
  const SessionContext = createContext<SessionApi<TMe, TAccount, TProfile> | null>(
    null,
  );

  function SessionProvider({ children }: { children: ReactNode }) {
    const [status, setStatus] = useState<SessionStatus>("loading");
    const [me, setMe] = useState<TMe | null>(null);
    const [bootError, setBootError] = useState<string | null>(null);

    const adopt = useCallback((next: TMe | null) => {
      setMe(next);
      setStatus(next ? "authed" : "anon");
    }, []);

    useEffect(() => {
      let cancelled = false;
      void (async () => {
        try {
          if (tokenStore && !tokenStore.get()) {
            await client.refreshSession();
          }
          const res = await client.me();
          if (!cancelled) adopt(res);
        } catch (err) {
          if (cancelled) return;
          const msg = formatError(err);
          if (msg && msg !== "missing refresh token" && msg !== "unauthorized") {
            setBootError(msg);
          }
          tokenStore?.set(null);
          setStatus("anon");
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [adopt]);

    const afterAuth = useCallback(async () => {
      setBootError(null);
      const full = await client.me();
      adopt(full);
    }, [adopt]);

    const login = useCallback(
      async (email: string, password: string) => {
        const res = await client.login({ email, password });
        if (res.mfa_required && res.mfa_token) {
          return { mfaRequired: true, mfaToken: res.mfa_token };
        }
        await afterAuth();
        return { mfaRequired: false };
      },
      [afterAuth],
    );

    const loginMfa = useCallback(
      async (mfaToken: string, code: string) => {
        await client.loginMfa({ mfa_token: mfaToken, code });
        await afterAuth();
      },
      [afterAuth],
    );

    const register = useCallback(
      async (email: string, password: string, displayName: string) => {
        await client.register({ email, password, displayName });
        await afterAuth();
      },
      [afterAuth],
    );

    const logout = useCallback(() => {
      void client.logout();
      adopt(null);
    }, [adopt]);

    const refreshMe = useCallback(async () => {
      try {
        const next = await client.me();
        adopt(next);
        return next;
      } catch {
        return null;
      }
    }, [adopt]);

    const updateProfile = useCallback(
      async (input: { displayName?: string; avatarUrl?: string }) => {
        const { profile } = await client.updateMe(input);
        setMe((prev) => (prev ? { ...prev, profile } : prev));
      },
      [],
    );

    const value = useMemo<SessionApi<TMe, TAccount, TProfile>>(
      () => ({
        status,
        account: me?.account ?? null,
        profile: me?.profile ?? null,
        me,
        bootError,
        login,
        loginMfa,
        register,
        logout,
        refreshMe,
        updateProfile,
      }),
      [
        status,
        me,
        bootError,
        login,
        loginMfa,
        register,
        logout,
        refreshMe,
        updateProfile,
      ],
    );

    return (
      <SessionContext.Provider value={value}>
        {children}
      </SessionContext.Provider>
    );
  }

  function useSession(): SessionApi<TMe, TAccount, TProfile> {
    const ctx = useContext(SessionContext);
    if (!ctx) {
      throw new Error("useSession must be used inside SessionProvider");
    }
    return ctx;
  }

  return { SessionProvider, useSession };
}

