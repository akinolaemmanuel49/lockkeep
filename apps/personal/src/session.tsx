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
  errorMessage,
  type Account,
  type AuthResult,
  type MeResult,
  type Profile,
} from "@lockkeep/core";
import { api } from "./api";

type Status = "loading" | "anon" | "authed";

interface SessionApi {
  status: Status;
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
  logout: () => void;
  refreshMe: () => Promise<MeResult | null>;
  updateProfile: (input: {
    displayName?: string;
    avatarUrl?: string;
  }) => Promise<void>;
}

const SessionContext = createContext<SessionApi | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMe] = useState<MeResult | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const adopt = useCallback((next: MeResult | null) => {
    setMe(next);
    setStatus(next ? "authed" : "anon");
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (!api.tokens.get()) {
          await api.refreshSession();
        }
        const res = await api.me();
        if (!cancelled) adopt(res);
      } catch (err) {
        if (cancelled) return;
        const msg = errorMessage(err);
        if (msg && msg !== "missing refresh token" && msg !== "unauthorized") {
          setBootError(msg);
        }
        api.tokens.set(null);
        setStatus("anon");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adopt]);

  const afterAuth = useCallback(
    async (res: AuthResult) => {
      setBootError(null);
      const full = await api.me();
      void res;
      adopt(full);
    },
    [adopt],
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.login({ email, password });
      if (res.mfa_required && res.mfa_token) {
        return { mfaRequired: true, mfaToken: res.mfa_token };
      }
      await afterAuth(res);
      return { mfaRequired: false };
    },
    [afterAuth],
  );

  const loginMfa = useCallback(
    async (mfaToken: string, code: string) => {
      const res = await api.loginMfa({ mfa_token: mfaToken, code });
      await afterAuth(res);
    },
    [afterAuth],
  );

  const register = useCallback(
    async (email: string, password: string, displayName: string) => {
      const res = await api.register({ email, password, displayName });
      await afterAuth(res);
    },
    [afterAuth],
  );

  const logout = useCallback(() => {
    void api.logout();
    adopt(null);
  }, [adopt]);

  const refreshMe = useCallback(async () => {
    try {
      const next = await api.me();
      adopt(next);
      return next;
    } catch {
      return null;
    }
  }, [adopt]);

  const updateProfile = useCallback(
    async (input: { displayName?: string; avatarUrl?: string }) => {
      const { profile } = await api.updateMe(input);
      setMe((prev) => (prev ? { ...prev, profile } : prev));
    },
    [],
  );

  const value = useMemo<SessionApi>(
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
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionApi {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
