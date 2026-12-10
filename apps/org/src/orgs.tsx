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
  type OrgRole,
  type OrgSummary,
} from "@lockkeep/core";
import { clients } from "./api";
import { useSession } from "./session";

const CURRENT_KEY = "lockkeep.org.current";

interface OrgsApi {
  orgs: OrgSummary[];
  loading: boolean;
  error: string | null;
  current: OrgSummary | null;
  role: OrgRole;
  refresh: () => Promise<void>;
  selectOrg: (slug: string) => void;
  createOrg: (input: { name: string; slug?: string }) => Promise<OrgSummary>;
}

const OrgsContext = createContext<OrgsApi | null>(null);

export function OrgsProvider({ children }: { children: ReactNode }) {
  const { status, logout } = useSession();
  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentSlug, setCurrentSlug] = useState<string | null>(() =>
    localStorage.getItem(CURRENT_KEY),
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await clients.org.listOrgs();
      setOrgs(list);
      setCurrentSlug((prev) => {
        if (prev && list.some((o) => o.organization.slug === prev)) {
          return prev;
        }
        return list[0]?.organization.slug ?? null;
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status !== "authed") {
      setOrgs([]);
      setLoading(false);
      return;
    }
    void refresh();
  }, [status, refresh]);

  useEffect(() => {
    if (currentSlug) localStorage.setItem(CURRENT_KEY, currentSlug);
    else localStorage.removeItem(CURRENT_KEY);
  }, [currentSlug]);

  const selectOrg = useCallback((slug: string) => {
    setCurrentSlug(slug);
  }, []);

  const createOrg = useCallback(
    async (input: { name: string; slug?: string }) => {
      const created = await clients.org.createOrg(input);
      await refresh();
      setCurrentSlug(created.organization.slug);
      return created;
    },
    [refresh],
  );

  const current =
    orgs.find((o) => o.organization.slug === currentSlug) ?? orgs[0] ?? null;

  const value = useMemo<OrgsApi>(
    () => ({
      orgs,
      loading,
      error,
      current,
      role: current?.role ?? "readonly",
      refresh,
      selectOrg,
      createOrg,
    }),
    [orgs, loading, error, current, refresh, selectOrg, createOrg, logout],
  );

  return <OrgsContext.Provider value={value}>{children}</OrgsContext.Provider>;
}

export function useOrgs(): OrgsApi {
  const ctx = useContext(OrgsContext);
  if (!ctx) throw new Error("useOrgs must be used inside OrgsProvider");
  return ctx;
}
