import { Badge } from "@lockkeep/ui";
import type { OrgRole } from "@lockkeep/core";

const meta: Record<
  OrgRole,
  { label: string; tone: "accent" | "neutral" | "success" | "warning" }
> = {
  owner: { label: "Owner", tone: "accent" },
  admin: { label: "Admin", tone: "success" },
  developer: { label: "Developer", tone: "warning" },
  readonly: { label: "Read-only", tone: "neutral" },
};

export function RoleBadge({ role }: { role: OrgRole }) {
  const m = meta[role];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

export function roleLabel(role: OrgRole): string {
  return meta[role].label;
}

export const ASSIGNABLE_ROLES: OrgRole[] = [
  "admin",
  "developer",
  "readonly",
];

export const ROLE_GUIDE: Array<{ role: OrgRole; description: string }> = [
  {
    role: "owner",
    description: "Full control, including deleting the organization.",
  },
  {
    role: "admin",
    description: "Manage members, projects, secrets and settings.",
  },
  {
    role: "developer",
    description: "Read and write secrets; cannot manage the organization.",
  },
  {
    role: "readonly",
    description: "Inspect projects and read secrets; no changes.",
  },
];
