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
  type MeResult,
  type Profile,
} from "@lockkeep/core";
import { clients, tokens } from "./api";

type Status = "loading" | "anon" | "authed";

interface SessionApi {
  status: Status;
  account: Account | null;
  profile: Profile | null;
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
  updateProfile: (input: { displayName?: string }) => Promise<void>;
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
        if (!tokens.get()) {
          await clients.personal.refreshSession();
        }
        const res = await clients.personal.me();
        if (!cancelled) adopt(res);
      } catch (err) {
        if (cancelled) return;
        const msg = errorMessage(err);
        if (msg && msg !== "missing refresh token" && msg !== "unauthorized") {
          setBootError(msg);
        }
        tokens.set(null);
        setStatus("anon");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adopt]);

  const login = useCallback(
    async (email: string, password: string) => {
      setBootError(null);
      const res = await clients.personal.login({ email, password });
      if (res.mfa_required && res.mfa_token) {
        return { mfaRequired: true, mfaToken: res.mfa_token };
      }
      adopt(await clients.personal.me());
      return { mfaRequired: false };
    },
    [adopt],
  );

  const loginMfa = useCallback(
    async (mfaToken: string, code: string) => {
      setBootError(null);
      await clients.personal.loginMfa({ mfa_token: mfaToken, code });
      adopt(await clients.personal.me());
    },
    [adopt],
  );

  const register = useCallback(
    async (email: string, password: string, displayName: string) => {
      setBootError(null);
      await clients.personal.register({ email, password, displayName });
      adopt(await clients.personal.me());
    },
    [adopt],
  );

  const logout = useCallback(() => {
    void clients.personal.logout();
    adopt(null);
  }, [adopt]);

  const updateProfile = useCallback(
    async (input: { displayName?: string }) => {
      const { profile } = await clients.personal.updateMe(input);
      setMe((prev) => (prev ? { ...prev, profile } : prev));
    },
    [],
  );

  const value = useMemo<SessionApi>(
    () => ({
      status,
      account: me?.account ?? null,
      profile: me?.profile ?? null,
      bootError,
      login,
      loginMfa,
      register,
      logout,
      updateProfile,
    }),
    [status, me, bootError, login, loginMfa, register, logout, updateProfile],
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
