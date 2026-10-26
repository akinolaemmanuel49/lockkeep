import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { requireAuth } from "~/lib/auth-guard";
import type { Route } from "./+types/workspaces.upgrade";
import type { WorkspaceTier } from "~/types";
import { useToast } from "~/providers/toast";
import Nameplate from "~/components/Nameplate";
import { createWorkspace } from "~/lib/api/workspaces";

export const clientLoader = () => {
  return requireAuth();
};

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Choose Plan — LockKeep" },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

const tierInfo: Record<WorkspaceTier, {
  label: string;
  description: string;
  monthlyPrice: number;
  yearlyPrice: number;
  features: string[];
  limits: Record<string, string | number>;
}> = {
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

export default function WorkspaceUpgrade() {
  const { addToast } = useToast();
  const navigate = useNavigate();
  const { slug } = useParams<"slug">();
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">("monthly");
  const [selectedTier, setSelectedTier] = useState<WorkspaceTier>("free");
  const [isProcessing, setIsProcessing] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [name, setName] = useState("");
  const [workspaceSlug, setWorkspaceSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);

  const price = billingCycle === "monthly"
    ? tierInfo[selectedTier].monthlyPrice
    : tierInfo[selectedTier].yearlyPrice;

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !workspaceSlug.trim()) {
      addToast("Name and slug are required", "error");
      return;
    }

    setIsProcessing(true);
    try {
      const ws = await createWorkspace({
        name: name.trim(),
        slug: workspaceSlug.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""),
        tier: selectedTier === "free" ? undefined : selectedTier,
      });
      addToast("Workspace established", "success");
      navigate(`/workspaces/${ws.slug}`);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : "Failed to create workspace",
        "error",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const tiers: WorkspaceTier[] = ["free", "pro", "enterprise"];

  // If user already selected a tier and we're showing payment, show payment form
  // Otherwise show tier selection
  if (showPayment && price > 0) {
    return (
      <div className="min-h-screen bg-coal-950 py-16 md:py-24 px-4">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-8">
            <Nameplate>Payment</Nameplate>
            <h1 className="mt-3 font-display text-3xl font-semibold text-ivory">
              Complete your {tierInfo[selectedTier].label} upgrade
            </h1>
            <p className="mt-2 text-sand-400">
              ${price}/{billingCycle === "monthly" ? "month" : "year"}
            </p>
          </div>

          <div className="plate p-6 space-y-4">
            <div className="bg-sand-900/50 rounded-lg p-4 text-left">
              <p className="text-sm text-sand-400 mb-2">Workspace Details</p>
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt className="text-sand-500">Name</dt>
                  <dd className="text-ivory font-mono">{name}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-sand-500">Slug</dt>
                  <dd className="text-ivory font-mono">{workspaceSlug}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-sand-500">Plan</dt>
                  <dd className="text-ivory">{tierInfo[selectedTier].label} ({billingCycle})</dd>
                </div>
                <div className="flex justify-between border-t border-brass-500/10 pt-2">
                  <dt className="text-sand-500 font-semibold">Total</dt>
                  <dd className="text-ivory font-semibold">${price}/{billingCycle === "monthly" ? "month" : "year"}</dd>
                </div>
              </dl>
            </div>

            <div className="bg-sand-900/50 rounded-lg p-4 border border-brass-500/20">
              <p className="text-sm text-sand-500 mb-3">
                <strong>Note:</strong> Paystack integration is not yet implemented.
                This is a placeholder for the payment flow.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={handlePaymentComplete}
                  disabled={isProcessing}
                  className="lk-btn lk-btn--primary flex-1"
                >
                  {isProcessing ? "Processing..." : `Pay ${price} via Paystack`}
                </button>
                <button
                  onClick={() => setShowPayment(false)}
                  className="lk-btn lk-btn--ghost"
                >
                  Back
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-coal-950 py-16 md:py-24 px-4">
      <div className="max-w-6xl mx-auto">

        {/* Header */}
        <div className="mb-12 text-center">
          <Nameplate>{slug ? "Upgrade Workspace" : "Choose Your Plan"}</Nameplate>
          <h1 className="mt-3 font-display text-4xl md:text-5xl font-semibold tracking-tight text-ivory">
            {slug
              ? `Upgrade <span className="text-brass-400">${slug}</span>`
              : "Start with the right plan for your team"}
          </h1>
          <p className="mt-4 text-lg text-sand-400 max-w-2xl mx-auto">
            {slug
              ? "Unlock more workspaces, team members, service accounts, and advanced features."
              : "All plans include unlimited personal vaults. Workspace features scale with your team."}
          </p>

          {/* Billing toggle */}
          <div className="mt-8 flex items-center justify-center gap-4">
            <span className={`text-sm font-medium ${billingCycle === "monthly" ? "text-ivory" : "text-sand-500"}`}>
              Monthly
            </span>
            <button
              onClick={() => setBillingCycle(billingCycle === "monthly" ? "yearly" : "monthly")}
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
            <span className={`text-sm font-medium ${billingCycle === "yearly" ? "text-ivory" : "text-sand-500"}`}>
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

            return (
              <article
                key={tier}
                className={`relative plate p-6 transition-all ${
                  isSelected
                    ? "border-brass-400/50 ring-2 ring-brass-400/30 scale-[1.02] z-10"
                    : "border-brass-500/10"
                }`}
                onClick={() => setSelectedTier(tier)}
              >
                {/* Popular badge for Pro */}
                {tier === "pro" && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-brass-500 px-3 py-1 text-[0.625rem] font-semibold text-coal-950">
                      Most Popular
                    </span>
                  </div>
                )}

                {/* Tier header */}
                <div className="mb-6">
                  <h3 className="font-display text-2xl font-medium text-ivory">{info.label}</h3>
                  <p className="mt-1 text-sm text-sand-500">{info.description}</p>

                  <div className="mt-4 flex items-baseline gap-2">
                    <span className="font-display text-4xl font-semibold text-ivory">
                      ${price}
                    </span>
                    <span className="text-sand-500">/month</span>
                    {billingCycle === "yearly" && price > 0 && (
                      <span className="ml-2 text-sm text-patina-400">
                        (billed ${info.yearlyPrice}/year)
                      </span>
                    )}
                  </div>
                </div>

                {/* Feature list */}
                <ul className="space-y-3 mb-6">
                  {info.features.map((feature, i) => (
                    <li key={i} className="flex items-start gap-3 text-sm text-sand-300">
                      <svg
                        className="mt-0.5 h-5 w-5 shrink-0 text-patina-400"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                      >
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                      {feature}
                    </li>
                  ))}
                </ul>

                {/* Select button */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedTier(tier);
                  }}
                  className={`w-full py-3 rounded-lg font-semibold transition-colors ${
                    isSelected
                      ? "bg-brass-500 text-coal-950 hover:bg-brass-400"
                      : "bg-sand-800 text-ivory hover:bg-sand-700 border border-brass-500/20"
                  }`}
                >
                  {isSelected ? "Selected" : "Select"}
                </button>

                {/* Limits summary */}
                <details className="mt-4">
                  <summary className="text-xs font-medium text-sand-500 hover:text-sand-300 cursor-pointer">
                    View limits
                  </summary>
                  <dl className="mt-3 space-y-2 text-xs text-sand-500">
                    {Object.entries(info.limits).map(([key, value]) => (
                      <div key={key} className="flex justify-between">
                        <span className="capitalize">{key.replace(/([A-Z])/g, " $1")}</span>
                        <span className="font-mono text-sand-300">{value}</span>
                      </div>
                    ))}
                  </dl>
                </details>
              </article>
            );
          })}
        </div>

        {/* Workspace creation form */}
        <div className="plate p-6 max-w-2xl mx-auto">
          <h2 className="font-display text-xl font-medium text-ivory mb-6 text-center">
            {slug ? "Upgrade Workspace" : "Create Your Workspace"}
          </h2>

          <form onSubmit={handleCreateWorkspace} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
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

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold uppercase tracking-[0.14em] text-sand-500">
                Slug *
              </label>
              <input
                type="text"
                value={workspaceSlug}
                onChange={(e) => {
                  setWorkspaceSlug(e.target.value);
                  setSlugTouched(true);
                }}
                placeholder="e.g., acme-payments"
                required
                className="lk-input"
              />
              <p className="text-xs text-sand-600">
                URL-friendly identifier. Used in workspace URLs.
              </p>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={isProcessing}
                className="lk-btn lk-btn--primary w-full"
              >
                {isProcessing
                  ? "Creating..."
                  : selectedTier === "free"
                  ? "Create Free Workspace"
                  : `Create ${tierInfo[selectedTier].label} Workspace`}
              </button>
            </div>

            <p className="text-xs text-center text-sand-600">
              {selectedTier === "free"
                ? "Free tier: 1 workspace, 3 members, 2 environments/app, 50 secrets/env"
                : `Selected: ${tierInfo[selectedTier].label} — ${price}/${billingCycle === "monthly" ? "month" : "year"} (billed ${billingCycle})`}
            </p>
          </form>
        </div>

      </div>
    </div>
  );
}