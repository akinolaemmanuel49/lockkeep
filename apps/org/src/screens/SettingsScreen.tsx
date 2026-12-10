import { useEffect, useState } from "react";
import {
  Badge,
  Banner,
  Button,
  Card,
  Dialog,
  Field,
  Icon,
  Input,
  Tabs,
  useToast,
} from "@lockkeep/ui";
import {
  canDeleteOrg,
  canManageOrg,
  errorMessage,
  type OrgRole,
} from "@lockkeep/core";
import { clients } from "../api";
import { useOrgs } from "../orgs";
import { useSession } from "../session";
import { ROLE_GUIDE, RoleBadge } from "../roles";
import { PageHeader } from "./Shell";

type Tab = "general" | "organization" | "profile" | "roles";

export function SettingsScreen() {
  const { current, role, refresh, selectOrg, createOrg } = useOrgs();
  const { account, profile, updateProfile } = useSession();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("general");

  const [name, setName] = useState(current?.organization.name ?? "");
  const [slug, setSlug] = useState(current?.organization.slug ?? "");
  const [savingOrg, setSavingOrg] = useState(false);
  const [orgError, setOrgError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [savingProfile, setSavingProfile] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setName(current?.organization.name ?? "");
    setSlug(current?.organization.slug ?? "");
    setOrgError(null);
  }, [current?.organization.id, current?.organization.name, current?.organization.slug]);

  useEffect(() => {
    setDisplayName(profile?.displayName ?? "");
  }, [profile?.displayName]);

  if (!current) return null;
  const org = current.organization;
  const canManage = canManageOrg(role);

  const saveOrg = async () => {
    if (!name.trim()) {
      setOrgError("Organization name is required.");
      return;
    }
    setSavingOrg(true);
    setOrgError(null);
    try {
      await clients.org.updateOrg(org.slug, {
        name: name.trim(),
        slug: slug.trim() === org.slug ? undefined : slug.trim(),
      });
      await refresh();
      if (slug.trim()) selectOrg(slug.trim());
      toast.push({
        title: "Organization updated",
        description: "Changes are visible to every member.",
        variant: "success",
      });
    } catch (err) {
      setOrgError(errorMessage(err));
    } finally {
      setSavingOrg(false);
    }
  };

  const saveProfile = async () => {
    setSavingProfile(true);
    try {
      await updateProfile({ displayName: displayName.trim() });
      toast.push({
        title: "Profile updated",
        description: "Your display name is shared across both products.",
        variant: "success",
      });
    } catch (err) {
      toast.push({
        title: "Could not update profile",
        description: errorMessage(err),
        variant: "error",
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const removeOrg = async () => {
    if (deleteConfirm.trim().toLowerCase() !== org.slug.toLowerCase()) return;
    setDeleting(true);
    try {
      await clients.org.deleteOrg(org.slug);
      toast.push({
        title: "Organization deleted",
        description: org.name,
        variant: "success",
      });
      setDeleteOpen(false);
      await refresh();
    } catch (err) {
      toast.push({
        title: "Could not delete organization",
        description: errorMessage(err),
        variant: "error",
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <PageHeader
        title="Settings"
        sub="Organization, account and role reference."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
            New organization
          </Button>
        }
      />

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "general", label: "General" },
          { id: "organization", label: "Organization" },
          { id: "profile", label: "Your profile" },
          { id: "roles", label: "Roles" },
        ]}
      />

      <div className="stack-lg">
        {tab === "general" && (
          <Card>
            <div className="card-header">
              <div className="grow">
                <div className="title-md">Organization details</div>
                <div className="small muted">
                  Shown across the shared vault and audit trail.
                </div>
              </div>
              <RoleBadge role={role} />
            </div>
            <div className="card-body stack">
              {orgError && (
                <Banner tone="danger" icon="alert">
                  {orgError}
                </Banner>
              )}
              <Field label="Name">
                <Input
                  value={name}
                  disabled={!canManage}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field
                label="Slug"
                hint="Used in API paths and CLI references. Changing it updates your organization URL."
              >
                <Input
                  className="mono"
                  value={slug}
                  disabled={!canManage}
                  onChange={(e) =>
                    setSlug(
                      e.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9-]+/g, "-"),
                    )
                  }
                />
              </Field>
              <div className="row wrap">
                <Badge tone="neutral">{`Tier: ${org.tier}`}</Badge>
                <Badge tone="neutral">{role === "owner" ? "Owner" : role}</Badge>
                <span className="small subtle mono">{org.id}</span>
              </div>
              {canManage ? (
                <div>
                  <Button
                    variant="primary"
                    loading={savingOrg}
                    disabled={
                      name.trim() === org.name && slug.trim() === org.slug
                    }
                    onClick={saveOrg}
                  >
                    Save changes
                  </Button>
                </div>
              ) : (
                <Banner tone="neutral" icon="lock">
                  Only owners and admins can change organization settings.
                </Banner>
              )}
            </div>
          </Card>
        )}

        {tab === "organization" && (
          <Card>
            <div className="card-header">
              <div className="grow">
                <div className="title-md">Danger zone</div>
                <div className="small muted">
                  Deleting an organization removes every project, secret and
                  version permanently.
                </div>
              </div>
            </div>
            <div className="card-body stack">
              <Banner tone="danger" icon="alert">
                This cannot be undone. Members will lose access immediately.
              </Banner>
              <div>
                <Button
                  variant="danger"
                  icon="trash"
                  disabled={!canDeleteOrg(role)}
                  onClick={() => {
                    setDeleteConfirm("");
                    setDeleteOpen(true);
                  }}
                >
                  Delete organization
                </Button>
              </div>
              {!canDeleteOrg(role) && (
                <div className="small subtle">
                  Only the organization owner can delete it.
                </div>
              )}
            </div>
          </Card>
        )}

        {tab === "profile" && (
          <Card>
            <div className="card-header">
              <div className="grow">
                <div className="title-md">Your profile</div>
                <div className="small muted">
                  Separate from your account credentials. Shared by both
                  products.
                </div>
              </div>
            </div>
            <div className="card-body stack">
              <Field label="Display name">
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </Field>
              <Field label="Email" hint="Used to sign in and to be added to organizations.">
                <Input value={account?.email ?? ""} disabled />
              </Field>
              <div className="row wrap small subtle">
                <Icon name="user" size={13} />
                <span>Profile ID</span>
                <span className="mono">{profile?.id}</span>
              </div>
              <div>
                <Button
                  variant="primary"
                  loading={savingProfile}
                  disabled={
                    !displayName.trim() ||
                    displayName === profile?.displayName
                  }
                  onClick={saveProfile}
                >
                  Save profile
                </Button>
              </div>
            </div>
          </Card>
        )}

        {tab === "roles" && (
          <Card>
            <div className="card-header">
              <div className="grow">
                <div className="title-md">Roles in this organization</div>
                <div className="small muted">
                  Roles are scoped per organization. You may hold a different role
                  elsewhere.
                </div>
              </div>
            </div>
            <div className="list">
              {ROLE_GUIDE.map((r) => (
                <div className="list-row" key={r.role}>
                  <span className="leading">
                    <Icon name="users" size={14} />
                  </span>
                  <div className="grow">
                    <div className="primary">
                      <RoleBadge role={r.role as OrgRole} />
                    </div>
                    <div className="secondary">{r.description}</div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      <CreateOrgDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={async (input) => {
          const created = await createOrg(input);
          selectOrg(created.organization.slug);
          toast.push({
            title: "Organization created",
            description: created.organization.name,
            variant: "success",
          });
        }}
      />

      <Dialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete organization?"
        description="Every project, secret path and version will be permanently removed."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              disabled={deleteConfirm.trim().toLowerCase() !== org.slug.toLowerCase()}
              onClick={removeOrg}
            >
              Delete forever
            </Button>
          </>
        }
      >
        <Field
          label={`Type "${org.slug}" to confirm`}
          hint="This action cannot be undone."
        >
          <Input
            className="mono"
            autoFocus
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
          />
        </Field>
      </Dialog>
    </div>
  );
}

function CreateOrgDialog({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (input: { name: string; slug?: string }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setSlug("");
    setError(null);
  }, [open]);

  const submit = async () => {
    if (!name.trim()) {
      setError("Organization name is required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onCreate({
        name: name.trim(),
        slug: slug.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New organization"
      description="You become the owner. Invite members once it is created."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={submit}>
            Create organization
          </Button>
        </>
      }
    >
      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}
      <Field label="Name">
        <Input
          autoFocus
          placeholder="Acme Inc"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label="Slug" hint="Optional. Derived from the name if left blank.">
        <Input
          className="mono"
          placeholder="acme"
          value={slug}
          onChange={(e) =>
            setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-"))
          }
        />
      </Field>
    </Dialog>
  );
}
