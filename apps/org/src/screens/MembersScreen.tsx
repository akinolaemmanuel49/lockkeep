import { useCallback, useEffect, useState } from "react";
import {
  Avatar,
  Badge,
  Banner,
  Button,
  Card,
  CopyButton,
  Dialog,
  EmptyState,
  Field,
  Icon,
  IconButton,
  Input,
  Menu,
  Select,
  Spinner,
  formatDate,
  useToast,
} from "@lockkeep/ui";
import {
  canDeleteOrg,
  canManageMembers,
  errorMessage,
  type CreatedOrgInvite,
  type Member,
  type OrgInvite,
  type OrgRole,
} from "@lockkeep/core";
import { clients } from "../api";
import { useOrgs } from "../orgs";
import { useSession } from "../session";
import { ASSIGNABLE_ROLES, RoleBadge, roleLabel } from "../roles";
import { PageHeader } from "./Shell";

export function MembersScreen() {
  const { current, role, refresh } = useOrgs();
  const { profile } = useSession();
  const toast = useToast();
  const slug = current?.organization.slug ?? "";
  const canManage = canManageMembers(role);
  const isOwner = canDeleteOrg(role);

  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<OrgInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<CreatedOrgInvite | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null);
  const [transferTarget, setTransferTarget] = useState<Member | null>(null);
  const [removing, setRemoving] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      const [memberList, inviteList] = await Promise.all([
        clients.org.listMembers(slug),
        canManage ? clients.org.listInvites(slug) : Promise.resolve([]),
      ]);
      setMembers(memberList);
      setInvites(inviteList);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [slug, canManage]);

  useEffect(() => {
    void load();
  }, [load]);

  const changeRole = async (member: Member, next: OrgRole) => {
    if (next === member.role) return;
    setBusyId(member.profileId);
    try {
      await clients.org.updateMember(slug, member.profileId, next);
      setMembers((prev) =>
        prev.map((m) =>
          m.profileId === member.profileId ? { ...m, role: next } : m,
        ),
      );
      toast.push({
        title: "Role updated",
        description: `${member.displayName} is now ${roleLabel(next)}.`,
        variant: "success",
      });
    } catch (err) {
      toast.push({
        title: "Could not update role",
        description: errorMessage(err),
        variant: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const removeMember = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await clients.org.removeMember(slug, removeTarget.profileId);
      setMembers((prev) =>
        prev.filter((m) => m.profileId !== removeTarget.profileId),
      );
      toast.push({
        title: "Member removed",
        description: `${removeTarget.displayName} no longer has access.`,
        variant: "success",
      });
      setRemoveTarget(null);
    } catch (err) {
      toast.push({
        title: "Could not remove member",
        description: errorMessage(err),
        variant: "error",
      });
    } finally {
      setRemoving(false);
    }
  };

  const counts = members.reduce<Record<OrgRole, number>>(
    (acc, m) => {
      acc[m.role] += 1;
      return acc;
    },
    { owner: 0, admin: 0, developer: 0, readonly: 0 },
  );

  return (
    <div className="page" style={{ maxWidth: 1080 }}>
      <PageHeader
        title="Members"
        sub="Everyone in this organization and the role they hold. Roles are per organization."
        actions={
          canManage ? (
            <div className="row" style={{ gap: 8 }}>
              <Button icon="link" onClick={() => setLinkModalOpen(true)}>
                Create invite link
              </Button>
              <Button variant="primary" icon="plus" onClick={() => setInviteOpen(true)}>
                Add member
              </Button>
            </div>
          ) : undefined
        }
      />

      <div className="row wrap" style={{ gap: 8, marginBottom: 18 }}>
        <Badge tone="neutral">{members.length} members</Badge>
        <Badge tone="accent">{counts.owner} owner</Badge>
        <Badge tone="success">{counts.admin} admin</Badge>
        <Badge tone="warning">{counts.developer} developer</Badge>
        <Badge tone="neutral">{counts.readonly} read-only</Badge>
      </div>

      {error && (
        <Banner tone="danger" icon="alert">
          {error}{" "}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
            Retry
          </button>
        </Banner>
      )}

      <Card>
        {loading ? (
          <div className="center" style={{ padding: 44 }}>
            <Spinner label="Loading members…" />
          </div>
        ) : members.length === 0 ? (
          <EmptyState
            icon="users"
            title="No members yet"
            description="Add teammates by email. They must already have a LockKeep account."
            action={
              canManage ? (
                <Button icon="plus" onClick={() => setInviteOpen(true)}>
                  Add member
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="list">
            {members.map((member) => {
              const isSelf = member.profileId === profile?.id;
              return (
                <div className="list-row" key={member.profileId}>
                  <Avatar name={member.displayName} src={member.avatarUrl} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="primary truncate">
                      {member.displayName}
                      {isSelf && (
                        <span className="small subtle" style={{ marginLeft: 6 }}>
                          you
                        </span>
                      )}
                    </div>
                    <div className="secondary truncate">{member.email}</div>
                  </div>
                  <div className="small subtle hide-mobile">
                    Joined {formatDate(member.joinedAt)}
                  </div>
                  {canManage && member.role !== "owner" && !isSelf ? (
                    <Select
                      style={{ flex: "0 1 140px", minWidth: 110 }}
                      value={member.role}
                      disabled={busyId === member.profileId}
                      onChange={(e) =>
                        void changeRole(member, e.target.value as OrgRole)
                      }
                    >
                      {ASSIGNABLE_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {roleLabel(r)}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <RoleBadge role={member.role} />
                  )}
                  {canManage && member.role !== "owner" && !isSelf && (
                    <div className="row" style={{ gap: 4 }}>
                      {isOwner && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setTransferTarget(member)}
                        >
                          Make owner
                        </Button>
                      )}
                      <IconButton
                        icon="trash"
                        label={`Remove ${member.displayName}`}
                        onClick={() => setRemoveTarget(member)}
                      />
                    </div>
                  )}
                  {!canManage && <span style={{ width: 30 }} />}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {canManage && invites.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <Card>
            <div className="card-header">
            <div className="grow">
              <div className="title-md">Invitations</div>
              <div className="small muted">Shareable invite links</div>
            </div>
            <Badge tone="neutral">{invites.length}</Badge>
          </div>
          <div className="list">
            {invites.map((inv) => {
              const revoked = Boolean(inv.revokedAt);
              const accepted = Boolean(inv.acceptedAt);
              return (
                <div className="list-row" key={inv.id}>
                  <div className="grow">
                    <div className="row" style={{ gap: 6 }}>
                      <span className="primary">{inv.email || "Any email"}</span>
                      <RoleBadge role={inv.role} />
                      {accepted && <Badge tone="success">Accepted</Badge>}
                      {revoked && <Badge tone="danger">Revoked</Badge>}
                    </div>
                    <div className="secondary">
                      Expires {formatDate(inv.expiresAt)}
                    </div>
                  </div>
                  {!accepted && !revoked && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await clients.org.revokeInvite(slug, inv.id);
                        await load();
                      }}
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
          </Card>
        </div>
      )}

      <div className="small subtle row" style={{ marginTop: 14 }}>
        <Icon name="info" size={14} />
        Owners cannot be removed or demoted directly. Use "Make owner" to transfer ownership.
      </div>

      <InviteDialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        onAdded={(member) => {
          setMembers((prev) => [...prev, member]);
          toast.push({
            title: "Member added",
            description: `${member.displayName} joined as ${roleLabel(member.role)}.`,
            variant: "success",
          });
        }}
      />

      <Dialog
        open={transferTarget !== null}
        onClose={() => setTransferTarget(null)}
        title="Transfer organization ownership?"
        description="You will become an admin and the selected member will become the sole owner."
        footer={
          <>
            <Button variant="ghost" onClick={() => setTransferTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={transferring}
              onClick={async () => {
                if (!transferTarget) return;
                setTransferring(true);
                try {
                  await clients.org.transferOwnership(slug, transferTarget.profileId);
                  toast.push({
                    title: "Ownership transferred",
                    description: `${transferTarget.displayName} is now owner.`,
                    variant: "success",
                  });
                  setTransferTarget(null);
                  await refresh();
                  await load();
                } catch (err) {
                  toast.push({
                    title: "Could not transfer ownership",
                    description: errorMessage(err),
                    variant: "error",
                  });
                } finally {
                  setTransferring(false);
                }
              }}
            >
              Transfer ownership
            </Button>
          </>
        }
      >
        <div className="panel row">
          <Avatar
            name={transferTarget?.displayName ?? "?"}
            src={transferTarget?.avatarUrl}
          />
          <div>
            <div className="title-md">{transferTarget?.displayName}</div>
            <div className="small muted">{transferTarget?.email}</div>
          </div>
        </div>
      </Dialog>

      <CreateInviteLinkDialog
        open={linkModalOpen}
        slug={slug}
        onClose={() => setLinkModalOpen(false)}
        onCreated={(res) => {
          setCreatedInvite(res);
          void load();
        }}
      />

      <Dialog
        open={createdInvite !== null}
        onClose={() => setCreatedInvite(null)}
        title="Invite link created"
        description="Share this link with your teammate. It can only be viewed once."
        footer={
          <Button variant="primary" onClick={() => setCreatedInvite(null)}>
            Done
          </Button>
        }
      >
        {createdInvite && (
          <div className="row">
            <Input
              className="mono grow"
              readOnly
              value={`${window.location.origin}/?invite=${createdInvite.token}`}
            />
            <CopyButton
              value={`${window.location.origin}/?invite=${createdInvite.token}`}
            />
          </div>
        )}
      </Dialog>

      <Dialog
        open={removeTarget !== null}
        onClose={() => setRemoveTarget(null)}
        title="Remove member?"
        description="They will immediately lose access to this organization's projects and secrets."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoveTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={removing} onClick={removeMember}>
              Remove member
            </Button>
          </>
        }
      >
        <div className="panel row">
          <Avatar
            name={removeTarget?.displayName ?? "?"}
            src={removeTarget?.avatarUrl}
          />
          <div>
            <div className="title-md">{removeTarget?.displayName}</div>
            <div className="small muted">{removeTarget?.email}</div>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function CreateInviteLinkDialog({
  open,
  slug,
  onClose,
  onCreated,
}: {
  open: boolean;
  slug: string;
  onClose: () => void;
  onCreated: (res: CreatedOrgInvite) => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("developer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setEmail("");
    setRole("developer");
    setError(null);
  }, [open]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await clients.org.createInvite(slug, {
        email: email.trim() || undefined,
        role,
      });
      onCreated(res);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create invite link"
      description="Optionally restrict the link to a specific email address."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            Create link
          </Button>
        </>
      }
    >
      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}
      <Field label="Email (optional)">
        <Input
          type="email"
          placeholder="teammate@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <Field label="Role">
        <Select value={role} onChange={(e) => setRole(e.target.value as OrgRole)}>
          {ASSIGNABLE_ROLES.map((r) => (
            <option key={r} value={r}>
              {roleLabel(r)}
            </option>
          ))}
        </Select>
      </Field>
    </Dialog>
  );
}

function InviteDialog({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (member: Member) => void;
}) {
  const { current } = useOrgs();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("developer");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmail("");
    setRole("developer");
    setError(null);
  }, [open]);

  const submit = async () => {
    if (!current) return;
    const normalizedEmail = email.trim().toLowerCase();
    const atIndex = normalizedEmail.indexOf("@");
    const dotIndex = normalizedEmail.indexOf(".", atIndex + 1);
    const validEmail =
      atIndex > 0 &&
      atIndex === normalizedEmail.lastIndexOf("@") &&
      dotIndex > atIndex + 1 &&
      dotIndex < normalizedEmail.length - 1 &&
      !normalizedEmail.includes(" ") &&
      normalizedEmail === email.trim();
    if (!validEmail) {
      setError("Enter a valid email address.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const member = await clients.org.addMember(current.organization.slug, {
        email: email.trim().toLowerCase(),
        role,
      });
      onAdded(member);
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
      title="Add member"
      description="The person must already have a LockKeep account."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={submit}>
            Add member
          </Button>
        </>
      }
    >
      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}
      <Field label="Email" hint="We look up their existing profile by email.">
        <Input
          autoFocus
          type="email"
          placeholder="teammate@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <Field label="Role">
        <Select value={role} onChange={(e) => setRole(e.target.value as OrgRole)}>
          {ASSIGNABLE_ROLES.map((r) => (
            <option key={r} value={r}>
              {roleLabel(r)}
            </option>
          ))}
        </Select>
      </Field>
      <div className="panel small muted">
        <strong>Developer</strong> can read and write secrets.{" "}
        <strong>Read-only</strong> can inspect without changes.{" "}
        <strong>Admin</strong> can also manage members and projects.
      </div>
    </Dialog>
  );
}
