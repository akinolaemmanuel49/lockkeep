import { useCallback, useEffect, useState } from "react";
import {
  Avatar,
  Badge,
  Banner,
  Button,
  Card,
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
  canManageMembers,
  errorMessage,
  type Member,
  type OrgRole,
} from "@lockkeep/core";
import { clients } from "../api";
import { useOrgs } from "../orgs";
import { useSession } from "../session";
import { ASSIGNABLE_ROLES, RoleBadge, roleLabel } from "../roles";
import { PageHeader } from "./Shell";

export function MembersScreen() {
  const { current, role } = useOrgs();
  const { profile } = useSession();
  const toast = useToast();
  const slug = current?.organization.slug ?? "";
  const canManage = canManageMembers(role);

  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null);
  const [removing, setRemoving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      setMembers(await clients.org.listMembers(slug));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [slug]);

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
            <Button variant="primary" icon="plus" onClick={() => setInviteOpen(true)}>
              Add member
            </Button>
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
                      style={{ width: 150 }}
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
                    <IconButton
                      icon="trash"
                      label={`Remove ${member.displayName}`}
                      onClick={() => setRemoveTarget(member)}
                    />
                  )}
                  {!canManage && <span style={{ width: 30 }} />}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="small subtle row" style={{ marginTop: 14 }}>
        <Icon name="info" size={14} />
        Owners cannot be removed or demoted. Transfer ownership is not available
        in this version.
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
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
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
