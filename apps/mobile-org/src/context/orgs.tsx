import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { OrgSummary, PendingInvite } from "@lockkeep/core";
import { useSession } from "./session";

interface OrgsContextValue {
  orgs: OrgSummary[];
  current: OrgSummary | null;
  invites: PendingInvite[];
  loading: boolean;
  selectOrg: (slug: string) => void;
  reload: () => Promise<void>;
  createOrg: (name: string) => Promise<void>;
  acceptInvite: (token: string) => Promise<void>;
  declineInvite: (token: string) => Promise<void>;
}

const OrgsContext = createContext<OrgsContextValue | null>(null);

export function OrgsProvider({ children }: { children: ReactNode }) {
  const { status, clients } = useSession();
  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (status !== "authed") return;
    setLoading(true);
    try {
      const [orgList, invList] = await Promise.all([
        clients.org.listOrgs(),
        clients.org.listPendingInvites(),
      ]);
      setOrgs(orgList);
      setInvites(invList);
      if (orgList.length > 0 && !selectedSlug) {
        setSelectedSlug(orgList[0].organization.slug);
      }
    } finally {
      setLoading(false);
    }
  }, [status, clients, selectedSlug]);

  useEffect(() => {
    if (status === "authed") {
      void reload();
    } else {
      setOrgs([]);
      setInvites([]);
      setSelectedSlug(null);
    }
  }, [status, reload]);

  const current = useMemo(() => {
    if (orgs.length === 0) return null;
    return orgs.find((o) => o.organization.slug === selectedSlug) ?? orgs[0];
  }, [orgs, selectedSlug]);

  const createOrg = useCallback(
    async (name: string) => {
      const created = await clients.org.createOrg({ name });
      await reload();
      setSelectedSlug(created.organization.slug);
    },
    [clients, reload],
  );

  const acceptInvite = useCallback(
    async (token: string) => {
      await clients.org.acceptInvite(token);
      await reload();
    },
    [clients, reload],
  );

  const declineInvite = useCallback(
    async (token: string) => {
      await clients.org.declineInvite(token);
      await reload();
    },
    [clients, reload],
  );

  const value = useMemo<OrgsContextValue>(
    () => ({
      orgs,
      current,
      invites,
      loading,
      selectOrg: setSelectedSlug,
      reload,
      createOrg,
      acceptInvite,
      declineInvite,
    }),
    [orgs, current, invites, loading, reload, createOrg, acceptInvite, declineInvite],
  );

  return <OrgsContext.Provider value={value}>{children}</OrgsContext.Provider>;
}

export function useOrgs() {
  const ctx = useContext(OrgsContext);
  if (!ctx) throw new Error("useOrgs must be used inside OrgsProvider");
  return ctx;
}
