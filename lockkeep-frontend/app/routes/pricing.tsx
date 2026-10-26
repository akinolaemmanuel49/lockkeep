import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { requireAuth } from "~/lib/auth-guard";
import type { Route } from "./+types/pricing";
import type { Workspace, WorkspaceTier } from "~/types";
import { useToast } from "~/providers/toast";
import Nameplate from "~/components/Nameplate";
import { fetchWorkspaces } from "~/lib/api/workspaces";

export const clientLoader = () => {
  return requireAuth();
};

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Pricing — LockKeep" },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

const tierInfo: Record<
  WorkspaceTier,
  {
    label: string;
    description: string;
    monthlyPrice: number;
    yearlyPrice: number;
    features: string[];
    limits: Record<string, string | number>;
  }
> = {
  free: {
    label: "Free",
    description: "For individuals and small projects",
    monthlyPrice: 0,
    yearlyPrice: 0,
    features: [
      "1 workspace",
      "Up to 3 team members",
      "2 environments per application",
      "50 secrets per environment",
      "7-day audit log retention",
      "Basic RBAC",
    ],
    limits: {
      workspaces: 1,
      members: 3,
      serviceAccounts: 0,
      apiKeys: 0,
      environments: 2,
      secrets: 50,
      auditRetention: "7 days",
    },
  },
  pro: {
    label: "Pro",
    description: "For growing teams",
    monthlyPrice: 12,
    yearlyPrice: 115,
    features: [
      "5 workspaces",
      "Up to 25 team members",
      "5 service accounts per workspace",
      "10 API keys per service account",
      "5 environments per application",
      "500 secrets per environment",
      "90-day audit log retention",
      "Custom roles",
      "Priority support",
    ],
    limits: {
      workspaces: 5,
      members: 25,
      serviceAccounts: 5,
      apiKeys: 10,
      environments: 5,
      secrets: 500,
      auditRetention: "90 days",
    },
  },
  enterprise: {
    label: "Enterprise",
    description: "For organizations with advanced needs",
    monthlyPrice: 49,
    yearlyPrice: 470,
    features: [
      "Unlimited workspaces",
      "Unlimited team members",
      "Unlimited service accounts",
      "Unlimited API keys",
      "Unlimited environments",
      "Unlimited secrets",
      "1-year audit log retention",
      "SSO/SAML authentication",
      "Custom roles",
      "SIEM export",
      "Dedicated support",
      "SLA guarantee",
    ],
    limits: {
      workspaces: "∞",
      members: "∞",
      serviceAccounts: "∞",
      apiKeys: "∞",
      environments: "∞",
      secrets: "∞",
      auditRetention: "365 days",
    },
  },
};

const limitLabels: Record<string, string> = {
  workspaces: "Workspaces",
  members: "Team Members",
  serviceAccounts: "Service Accounts",
  apiKeys: "API Keys per SA",
  environments: "Environments / App",
  secrets: "Secrets / Environment",
  auditRetention: "Audit Log Retention",
};

function getPriceForTier(
  tier: WorkspaceTier,
  billingCycle: "monthly" | "yearly",
): number {
  return billingCycle === "monthly"
    ? tierInfo[tier].monthlyPrice
    : tierInfo[tier].yearlyPrice;
}

function getSuggestedTier(limitHit: string | null): WorkspaceTier {
  if (!limitHit) return "free";
  switch (limitHit) {
    case "serviceAccounts":
    case "apiKeys":
    case "environments":
    case "secrets":
    case "workspaces":
      return "pro";
    default:
      return "pro";
  }
}

export default function Pricing() {
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">(
    "monthly",
  );
  const [selectedTier, setSelectedTier] = useState<WorkspaceTier>("free");
  const [currentWorkspaces, setCurrentWorkspaces] = useState<Workspace[]>([]);
  const [limitHit, setLimitHit] = useState<string | null>(null);
  const [isRedirecting, setIsRedirecting] = useState(false);

  // Parse URL params on mount
  useEffect(() => {
    const tierParam = searchParams.get("tier") as WorkspaceTier | null;
    const billingParam = searchParams.get("billing") as
      | "monthly"
      | "yearly"
      | null;
    const limitParam = searchParams.get("limit");
    const redirectParam = searchParams.get("redirect");

    if (tierParam && ["free", "pro", "enterprise"].includes(tierParam)) {
      setSelectedTier(tierParam);
    }
    if (billingParam && ["monthly", "yearly"].includes(billingParam)) {
      setBillingCycle(billingParam);
    }
    if (limitParam) {
      setLimitHit(limitParam);
      setSelectedTier(getSuggestedTier(limitParam));
    }
    if (redirectParam === "create") {
      // User wants to create a workspace after selecting tier
      handleProceedToCreate();
    }

    // Fetch current workspaces for context
    fetchWorkspaces().then(setCurrentWorkspaces);
  }, [searchParams]);

  const handleProceedToCreate = () => {
    if (isRedirecting) return;
    setIsRedirecting(true);

    const tier = selectedTier === "free" ? undefined : selectedTier;
    const params = new URLSearchParams();
    if (tier) params.set("tier", tier);
    params.set("billing", billingCycle);
    params.set("redirect", "create");

    navigate(`/workspaces?${params.toString()}`);
  };

  const handleTierSelect = (tier: WorkspaceTier) => {
    setSelectedTier(tier);
    // Update URL to reflect selection
    const newParams = new URLSearchParams(searchParams);
    newParams.set("tier", tier);
    setSearchParams(newParams, { replace: true });
  };

  const handleBillingToggle = () => {
    const newCycle = billingCycle === "monthly" ? "yearly" : "monthly";
    setBillingCycle(newCycle);
    const newParams = new URLSearchParams(searchParams);
    newParams.set("billing", newCycle);
    setSearchParams(newParams, { replace: true });
  };

  const tiers: WorkspaceTier[] = ["free", "pro", "enterprise"];
  const isCurrentTierFree =
    currentWorkspaces.length > 0 && currentWorkspaces[0].tier === "free";

  return (
    <div className="min-h-screen bg-coal-950 py-16 md:py-24 px-4">
      <div className="max-w-6xl mx-auto">
        {/* Context Header */}
        <div className="mb-12 text-center">
          <Nameplate>Simple, Transparent Pricing</Nameplate>
          <h1 className="mt-3 font-display text-4xl md:text-5xl font-semibold tracking-tight text-ivory">
            Choose the plan that fits your team
          </h1>
          <p className="mt-4 text-lg text-sand-400 max-w-2xl mx-auto">
            {limitHit && (
              <>
                You hit the{" "}
                <strong className="text-brass-400">
                  {limitLabels[limitHit] || limitHit}
                </strong>{" "}
                limit on the Free tier. Upgrade to unlock more.
              </>
            )}
            {!limitHit && currentWorkspaces.length === 0 && (
              <>
                All plans include unlimited personal vaults. Workspace features
                scale with your team.
              </>
            )}
            {!limitHit && currentWorkspaces.length > 0 && (
              <>
                Your current plan:{" "}
                <strong className="text-brass-400 capitalize">
                  {currentWorkspaces[0]?.tier || "free"}
                </strong>
                . Select a plan to upgrade or create a new workspace.
              </>
            )}
          </p>

          {/* Limit hit indicator */}
          {limitHit && (
            <div className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-brass-500/20 border border-brass-500/30 text-sm">
              <svg
                className="h-4 w-4 text-brass-400"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fillRule="evenodd"
                  d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
                  clipRule="evenodd"
                />
              </svg>
              <span className="text-brass-300">
                Free tier limit reached:{" "}
                <strong>{limitLabels[limitHit] || limitHit}</strong>
              </span>
            </div>
          )}

          {/* Billing toggle */}
          <div className="mt-8 flex items-center justify-center gap-4">
            <span
              className={`text-sm font-medium ${billingCycle === "monthly" ? "text-ivory" : "text-sand-500"}`}
            >
              Monthly
            </span>
            <button
              onClick={handleBillingToggle}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                billingCycle === "yearly" ? "bg-brass-500" : "bg-sand-800"
              }`}
              role="switch"
              aria-checked={billingCycle === "yearly"}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  billingCycle === "yearly" ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
            <span
              className={`text-sm font-medium ${billingCycle === "yearly" ? "text-ivory" : "text-sand-500"}`}
            >
              Yearly
              {billingCycle === "yearly" && (
                <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-brass-500/20 px-2 py-0.5 text-[0.625rem] font-semibold text-brass-300">
                  Save 20%
                </span>
              )}
            </span>
          </div>
        </div>

        {/* Tier Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
          {tiers.map((tier) => {
            const info = tierInfo[tier];
            const isSelected = selectedTier === tier;
            const tierPrice = getPriceForTier(tier, billingCycle);
            const yearlyPrice = info.yearlyPrice;
            const isCurrentTier =
              currentWorkspaces.length > 0 &&
              currentWorkspaces[0].tier === tier;

            return (
              <article
                key={tier}
                className={`relative plate p-6 transition-all ${
                  isSelected
                    ? "border-brass-400/50 ring-2 ring-brass-400/30 scale-[1.02] z-10"
                    : isCurrentTier
                      ? "border-patina-400/30 bg-patina-500/5"
                      : "border-brass-500/10"
                }`}
                onClick={() => handleTierSelect(tier)}
              >
                {/* Current tier badge */}
                {isCurrentTier && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-patina-500 px-3 py-1 text-[0.625rem] font-semibold text-coal-950">
                      Your Current Plan
                    </span>
                  </div>
                )}

                {/* Popular badge for Pro */}
                {tier === "pro" && !isCurrentTier && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-brass-500 px-3 py-1 text-[0.625rem] font-semibold text-coal-950">
                      Most Popular
                    </span>
                  </div>
                )}

                {/* Tier header */}
                <div className="mb-6">
                  <h3 className="font-display text-2xl font-medium text-ivory">
                    {info.label}
                  </h3>
                  <p className="mt-1 text-sm text-sand-500">
                    {info.description}
                  </p>

                  <div className="mt-4 flex items-baseline gap-2">
                    <span className="font-display text-4xl font-semibold text-ivory">
                      ${tierPrice}
                    </span>
                    <span className="text-sand-500">
                      {billingCycle === "monthly" ? "/month" : "/year"}
                    </span>
                    {billingCycle === "yearly" && tierPrice > 0 && (
                      <span className="ml-2 text-sm text-patina-400">
                        (billed ${yearlyPrice}/year)
                      </span>
                    )}
                    {isCurrentTier && tierPrice === 0 && (
                      <span className="ml-2 text-sm text-patina-400">
                        Current
                      </span>
                    )}
                  </div>
                </div>

                {/* Feature list */}
                <ul className="space-y-3 mb-6">
                  {info.features.map((feature, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-3 text-sm text-sand-300"
                    >
                      <svg
                        className="mt-0.5 h-5 w-5 shrink-0 text-patina-400"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                      >
                        <path
                          fillRule="evenodd"
                          d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                          clipRule="evenodd"
                        />
                      </svg>
                      {feature}
                    </li>
                  ))}
                </ul>

                {/* Select button */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleTierSelect(tier);
                  }}
                  className={`w-full py-3 rounded-lg font-semibold transition-colors ${
                    isSelected
                      ? "bg-brass-500 text-coal-950 hover:bg-brass-400"
                      : isCurrentTier
                        ? "bg-patina-500/20 text-patina-300 border border-patina-400/30 hover:bg-patina-500/30"
                        : "bg-sand-800 text-ivory hover:bg-sand-700 border border-brass-500/20"
                  }`}
                  disabled={isCurrentTier && tierPrice === 0}
                >
                  {isSelected
                    ? "Selected"
                    : isCurrentTier && tierPrice === 0
                      ? "Current Plan"
                      : "Choose this plan"}
                </button>

                {/* Limits summary */}
                <details className="mt-4">
                  <summary className="text-xs font-medium text-sand-500 hover:text-sand-300 cursor-pointer">
                    View limits
                  </summary>
                  <dl className="mt-3 space-y-2 text-xs text-sand-500">
                    {Object.entries(info.limits).map(([key, value]) => (
                      <div key={key} className="flex justify-between">
                        <span className="capitalize">
                          {limitLabels[key] || key.replace(/([A-Z])/g, " $1")}
                        </span>
                        <span className="font-mono text-sand-300">{value}</span>
                      </div>
                    ))}
                  </dl>
                </details>
              </article>
            );
          })}
        </div>

        {/* CTA - Proceed to workspace creation */}
        <div className="plate p-6 max-w-2xl mx-auto text-center">
          {isCurrentTierFree && selectedTier === "free" && !limitHit ? (
            <button
              onClick={handleProceedToCreate}
              disabled={isRedirecting}
              className="lk-btn lk-btn--primary w-full md:w-auto"
            >
              {isRedirecting ? "Continuing..." : "Create Free Workspace"}
            </button>
          ) : selectedTier === "free" && limitHit ? (
            <div className="space-y-3">
              <p className="text-sand-400">
                The Free tier doesn't include{" "}
                <strong className="text-brass-400">
                  {limitLabels[limitHit] || limitHit}
                </strong>
                . Please select Pro or Enterprise to continue.
              </p>
            </div>
          ) : (
            <button
              onClick={handleProceedToCreate}
              disabled={isRedirecting}
              className="lk-btn lk-btn--primary w-full md:w-auto"
            >
              {isRedirecting
                ? "Continuing..."
                : `Continue with ${tierInfo[selectedTier].label} — $${getPriceForTier(selectedTier, billingCycle)}/${billingCycle === "monthly" ? "month" : "year"}`}
            </button>
          )}

          <p className="mt-4 text-xs text-center text-sand-600">
            After selecting a plan, you'll create your workspace with the chosen
            tier.
          </p>
        </div>

        {/* Footer note */}
        <p className="mt-8 text-center text-xs text-sand-600">
          All prices in USD. No setup fees. Cancel anytime.{" "}
          <a href="#" className="underline hover:text-brass-400">
            Terms of Service
          </a>{" "}
          ·{" "}
          <a href="#" className="underline hover:text-brass-400">
            Privacy Policy
          </a>
        </p>
      </div>
    </div>
  );
}
