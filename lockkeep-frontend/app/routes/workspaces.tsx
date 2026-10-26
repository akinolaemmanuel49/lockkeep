import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { requireAuth } from "~/lib/auth-guard";
import type { Route } from "./+types/workspaces";
import { fetchWorkspaces, createWorkspace } from "~/lib/api/workspaces";
import type { Workspace, WorkspaceTier } from "~/types";
import { useToast } from "~/providers/toast";
import Nameplate from "~/components/Nameplate";
import VaultDial from "~/components/VaultDial";

export const clientLoader = () => {
  return requireAuth();
};

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Workspaces — LockKeep" },
    {
      name: "description",
      content:
        "Manage your LockKeep workspaces: shared spaces for teams, environments, and secrets.",
    },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function TierBadge({ tier }: { tier: WorkspaceTier }) {
  const styles: Record<WorkspaceTier, string> = {
    free: "bg-sand-700/30 text-sand-300 border-sand-500/30",
    pro: "bg-brass-500/20 text-brass-300 border-brass-500/40",
    enterprise:
      "bg-vermillion-500/20 text-vermillion-300 border-vermillion-500/40",
  };
  const labels: Record<WorkspaceTier, string> = {
    free: "Free",
    pro: "Pro",
    enterprise: "Enterprise",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[0.625rem] font-semibold uppercase tracking-[0.14em] ${styles[tier]}`}
    >
      {labels[tier]}
    </span>
  );
}

export default function Workspaces() {
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Modal state for creating additional workspaces
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [createTier, setCreateTier] = useState<WorkspaceTier | undefined>();

  // Parse query params from pricing page on mount
  useEffect(() => {
    const tierParam = searchParams.get("tier") as WorkspaceTier | null;
    const billingParam = searchParams.get("billing") as
      | "monthly"
      | "yearly"
      | null;
    const redirectParam = searchParams.get("redirect");

    if (tierParam && ["free", "pro", "enterprise"].includes(tierParam)) {
      setCreateTier(tierParam);
    }
    // Clear redirect param after reading
    if (redirectParam) {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("redirect");
      newParams.delete("tier");
      newParams.delete("billing");
      setSearchParams(newParams, { replace: true });
    }
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const ws = await fetchWorkspaces();
        if (!cancelled) setWorkspaces(ws);
      } catch (err) {
        if (!cancelled) {
          addToast(
            err instanceof Error ? err.message : "Failed to load workspaces",
            "error",
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [addToast]);

  const openCreate = () => {
    // First workspace: simple inline creation (handled by empty state)
    // Additional workspaces: open modal
    if (workspaces.length === 0) return;

    const highestTier = getUserHighestTier(workspaces);
    const limit = getWorkspaceLimit(highestTier);

    if (workspaces.length >= limit) {
      // At limit - show pricing page
      navigate("/pricing?limit=workspaces");
      return;
    }

    // Under limit - open quick create modal with current tier
    const highest = getUserHighestTier(workspaces);
    setCreateTier(highest);
    setName("");
    setSlug("");
    setSlugTouched(false);
    setIsCreateOpen(true);
  };

  const handleNameChange = (value: string) => {
    setName(value);
    if (!slugTouched) setSlug(slugify(value));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !slug.trim()) {
      addToast("Name and slug are required", "error");
      return;
    }

    setIsCreating(true);
    try {
      const ws = await createWorkspace({
        name: name.trim(),
        slug: slugify(slug),
        tier: createTier === "free" ? undefined : createTier,
      });
      addToast("Workspace established", "success");
      setIsCreateOpen(false);
      setCreateTier(undefined);
      navigate(`/workspaces/${ws.slug}`);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : "Failed to create workspace",
        "error",
      );
    } finally {
      setIsCreating(false);
    }
  };

  // Determine if user is creating their first workspace
  const isFirstWorkspace = workspaces.length === 0;
  const highestTier = getUserHighestTier(workspaces);
  const workspaceLimit = getWorkspaceLimit(highestTier);
  const atWorkspaceLimit = workspaces.length >= workspaceLimit;

  // For first workspace, use tier from pricing page if available
  const firstWorkspaceTier = isFirstWorkspace
    ? createTier || "free"
    : undefined;

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Nameplate>Shared Floor</Nameplate>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-ivory">
            Your Workspaces
          </h1>
        </div>
        <button onClick={openCreate} className="lk-btn lk-btn--primary">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          {isFirstWorkspace ? "Create First Workspace" : "Add Workspace"}
        </button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center gap-3 py-24 text-sand-500">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-brass-600 border-t-brass-400" />
          <span>Loading workspaces...</span>
        </div>
      ) : isFirstWorkspace ? (
        // FIRST WORKSPACE - Simple inline creation with tier from pricing
        <div className="flex flex-col items-center py-20 text-center max-w-md mx-auto">
          <VaultDial size={120} className="text-brass-700 opacity-60" />
          <p className="mt-5 font-display text-lg font-medium text-sand-400">
            No workspaces yet
          </p>
          <p className="mt-1 mb-6 max-w-sm text-sm text-sand-600">
            Create your first workspace to start sharing secrets with your team.
          </p>

          <form onSubmit={handleCreate} className="w-full flex flex-col gap-4">
            <div className="flex flex-col gap-1.5 text-left">
              <label className="text-xs font-semibold uppercase tracking-[0.14em] text-sand-500">
                Workspace Name *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Acme Payments"
                required
                autoFocus
                className="lk-input"
              />
            </div>

            <div className="flex flex-col gap-1.5 text-left">
              <label className="text-xs font-semibold uppercase tracking-[0.14em] text-sand-500">
                Slug *
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-sand-600">
                  /workspaces/
                </span>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(slugify(e.target.value));
                  }}
                  placeholder="acme-payments"
                  required
                  className="lk-input pl-28 font-mono"
                />
              </div>
            </div>

            {createTier && createTier !== "free" && (
              <p className="text-xs text-center text-brass-400">
                Creating with {createTier} tier
              </p>
            )}

            <p className="text-xs text-center text-sand-600">
              {firstWorkspaceTier && firstWorkspaceTier !== "free"
                ? `${firstWorkspaceTier} tier: ${getTierDescription(firstWorkspaceTier)}`
                : "Free tier: 1 workspace, 3 members, 2 environments/app, 50 secrets/env"}
            </p>

            <button
              type="submit"
              disabled={isCreating}
              className="lk-btn lk-btn--primary w-full"
            >
              {isCreating
                ? "Creating..."
                : firstWorkspaceTier && firstWorkspaceTier !== "free"
                  ? `Create ${firstWorkspaceTier} Workspace`
                  : "Create Free Workspace"}
            </button>
          </form>

          <p className="mt-4 text-xs text-sand-500">
            Need more?{" "}
            <a href="/pricing" className="underline hover:text-brass-400">
              View Pro & Enterprise plans
            </a>
          </p>
        </div>
      ) : (
        // HAS WORKSPACES - Show list + quick add
        <>
          {atWorkspaceLimit && (
            <div className="mb-6 plate p-4 border border-brass-500/20 bg-brass-500/10">
              <div className="flex items-center gap-3">
                <svg
                  className="h-5 w-5 text-brass-400 shrink-0"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
                    clipRule="evenodd"
                  />
                </svg>
                <div>
                  <p className="text-sm font-medium text-brass-300">
                    Workspace limit reached
                  </p>
                  <p className="text-xs text-sand-500">
                    Your {highestTier} plan allows {workspaceLimit} workspace
                    {workspaceLimit !== 1 ? "s" : ""}.{" "}
                    <a
                      href="/pricing?limit=workspaces"
                      className="underline hover:text-brass-400"
                    >
                      Upgrade to create more
                    </a>
                    .
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {workspaces.map((ws) => (
              <Link
                key={ws.id}
                to={`/workspaces/${ws.slug}`}
                className="plate group p-6 transition-colors hover:border-brass-400/40"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-xl font-medium text-ivory">
                      {ws.name}
                    </h2>
                    <p className="mt-1 truncate font-mono text-sm text-brass-400/80">
                      /workspaces/{ws.slug}
                    </p>
                  </div>
                  <TierBadge tier={ws.tier} />
                </div>

                <div className="mt-5 flex items-center gap-2 border-t border-brass-500/10 pt-3">
                  <span className="text-[0.625rem] uppercase tracking-[0.18em] text-sand-600">
                    Registered
                  </span>
                  <span className="h-px flex-1 bg-brass-500/15" />
                  <span className="font-mono text-[0.625rem] text-sand-600">
                    {new Date(ws.createdAt).toLocaleDateString()}
                  </span>
                </div>

                <div className="mt-4 flex items-center gap-2 text-sm font-medium text-brass-300">
                  Enter workspace
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="transition-transform group-hover:translate-x-1"
                  >
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}

      {/* Quick Create Modal for additional workspaces */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-coal-950/85 p-4 backdrop-blur-sm">
          <div
            className="plate w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5">
              <Nameplate>New Workspace</Nameplate>
              <h2 className="mt-1.5 font-display text-xl font-medium text-ivory">
                Add Workspace
              </h2>
              <p className="mt-1 text-sm text-sand-500">
                Your {highestTier} plan: {workspaces.length}/{workspaceLimit}{" "}
                workspaces used
              </p>
            </div>

            <form onSubmit={handleCreate} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold uppercase tracking-[0.14em] text-sand-500">
                  Name *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g., Acme Payments"
                  required
                  autoFocus
                  className="lk-input"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold uppercase tracking-[0.14em] text-sand-500">
                  Slug *
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-sand-600">
                    /workspaces/
                  </span>
                  <input
                    type="text"
                    value={slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setSlug(slugify(e.target.value));
                    }}
                    placeholder="acme-payments"
                    required
                    className="lk-input pl-28 font-mono"
                  />
                </div>
              </div>

              {createTier && createTier !== "free" && (
                <p className="text-xs text-center text-brass-400">
                  Creating with {createTier} tier
                </p>
              )}

              <div className="mt-2 flex justify-end gap-3 border-t border-brass-500/15 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreateOpen(false);
                    setCreateTier(undefined);
                  }}
                  className="lk-btn lk-btn--ghost"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="lk-btn lk-btn--primary"
                >
                  {isCreating
                    ? "Creating..."
                    : createTier && createTier !== "free"
                      ? `Create ${createTier} Workspace`
                      : "Create Workspace"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function getUserHighestTier(workspaces: Workspace[]): WorkspaceTier {
  let highest: WorkspaceTier = "free";
  for (const ws of workspaces) {
    if (ws.tier === "enterprise") return "enterprise";
    if (ws.tier === "pro" && highest === "free") highest = "pro";
  }
  return highest;
}

function getWorkspaceLimit(tier: WorkspaceTier): number {
  switch (tier) {
    case "free":
      return 1;
    case "pro":
      return 5;
    case "enterprise":
      return 999;
    default:
      return 1;
  }
}

function getTierDescription(tier: WorkspaceTier): string {
  switch (tier) {
    case "pro":
      return "5 workspaces, 25 members, 5 service accounts, 10 API keys/SA, 5 envs/app, 500 secrets/env";
    case "enterprise":
      return "Unlimited workspaces, members, service accounts, API keys, environments, secrets";
    default:
      return "Free tier: 1 workspace, 3 members, 2 environments/app, 50 secrets/env";
  }
}
