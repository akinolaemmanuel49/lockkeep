import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardHeader,
  CopyButton,
  Dialog,
  EmptyState,
  Field,
  Icon,
  IconButton,
  Input,
  PasswordInput,
  Select,
  Spinner,
  Switch,
  formatDate,
  formatRelative,
  useToast,
} from "@lockkeep/ui";
import {
  errorMessage,
  type CreatedServiceToken,
  type OIDCTrustPolicy,
  type Project,
  type ServiceToken,
  type SyncTarget,
  type TokenScope,
} from "@lockkeep/core";
import { clients, ORG_API_URL } from "../api";

export function ProjectCISection({
  orgSlug,
  project,
}: {
  orgSlug: string;
  project: Project;
}) {
  const toast = useToast();
  const [tokens, setTokens] = useState<ServiceToken[]>([]);
  const [targets, setTargets] = useState<SyncTarget[]>([]);
  const [oidcPolicies, setOidcPolicies] = useState<OIDCTrustPolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [oidcModalOpen, setOidcModalOpen] = useState(false);
  const [createdToken, setCreatedToken] = useState<CreatedServiceToken | null>(
    null,
  );
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const [targetModalOpen, setTargetModalOpen] = useState(false);
  const [editingTarget, setEditingTarget] = useState<SyncTarget | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<SyncTarget | null>(null);

  const load = useCallback(async () => {
    if (!orgSlug) return;
    setLoading(true);
    setError(null);
    try {
      const [tokenList, targetList, policyList] = await Promise.all([
        clients.org.listServiceTokens(orgSlug, project.slug),
        clients.org.listSyncTargets(orgSlug, project.slug),
        clients.org.listOIDCPolicies(orgSlug, project.slug),
      ]);
      setTokens(tokenList);
      setTargets(targetList);
      setOidcPolicies(policyList);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [orgSlug, project.slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const revokeToken = async (tok: ServiceToken) => {
    setRevokingId(tok.id);
    try {
      await clients.org.revokeServiceToken(orgSlug, project.slug, tok.id);
      toast.push({
        title: "Service token revoked",
        description: tok.name,
        variant: "success",
      });
      await load();
    } catch (err) {
      toast.push({
        title: "Could not revoke token",
        description: errorMessage(err),
        variant: "error",
      });
    } finally {
      setRevokingId(null);
    }
  };

  const runSync = async (target: SyncTarget) => {
    setSyncingId(target.id);
    try {
      const res = await clients.org.runSyncTarget(
        orgSlug,
        project.slug,
        target.id,
      );
      toast.push({
        title: "Synced to GitHub Actions",
        description: `${res.secretsUpserted} secret(s), ${res.varsUpserted} var(s) upserted${
          res.secretsDeleted + res.varsDeleted > 0
            ? `, ${res.secretsDeleted + res.varsDeleted} pruned`
            : ""
        }.`,
        variant: "success",
      });
      await load();
    } catch (err) {
      toast.push({
        title: "Sync failed",
        description: errorMessage(err),
        variant: "error",
      });
      await load();
    } finally {
      setSyncingId(null);
    }
  };

  const confirmDeleteTarget = async () => {
    if (!deletingTarget) return;
    try {
      await clients.org.deleteSyncTarget(
        orgSlug,
        project.slug,
        deletingTarget.id,
      );
      toast.push({
        title: "Sync target deleted",
        description: deletingTarget.name,
        variant: "success",
      });
      setDeletingTarget(null);
      await load();
    } catch (err) {
      toast.push({
        title: "Could not delete sync target",
        description: errorMessage(err),
        variant: "error",
      });
    }
  };

  if (loading) {
    return (
      <Card>
        <div className="center" style={{ padding: 40 }}>
          <Spinner label="Loading CI & Sync settings…" />
        </div>
      </Card>
    );
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      {error && (
        <Banner tone="danger" icon="alert">
          {error}{" "}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void load()}
          >
            Retry
          </button>
        </Banner>
      )}

      <Card>
        <CardHeader
          title="Service Tokens (Pull / CLI)"
          description="Authenticate CI pipelines and lockkeep-ci against this project."
          actions={
            <Button
              size="sm"
              variant="primary"
              icon="plus"
              onClick={() => setTokenModalOpen(true)}
            >
              New token
            </Button>
          }
        />
        {tokens.length === 0 ? (
          <EmptyState
            icon="terminal"
            title="No service tokens yet"
            description="Create a project-scoped service token to pull or update env vars and secrets in CI."
            action={
              <Button icon="plus" onClick={() => setTokenModalOpen(true)}>
                New token
              </Button>
            }
          />
        ) : (
          <div className="list">
            {tokens.map((tok) => {
              const revoked = Boolean(tok.revokedAt);
              const expired =
                tok.expiresAt && new Date(tok.expiresAt).getTime() <= Date.now();
              return (
                <div className="list-row" key={tok.id}>
                  <span className="leading">
                    <Icon name="key" size={15} />
                  </span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row wrap" style={{ gap: 6 }}>
                      <span className="primary">{tok.name}</span>
                      <span className="mono small muted">{tok.prefix}…</span>
                      <Badge tone={tok.scope === "write" ? "warning" : "neutral"}>
                        {tok.scope}
                      </Badge>
                      {revoked && <Badge tone="danger">Revoked</Badge>}
                      {!revoked && expired && <Badge tone="warning">Expired</Badge>}
                    </div>
                    <div className="secondary">
                      {tok.pathPrefixes?.length
                        ? `Prefixes: ${tok.pathPrefixes.join(", ")}`
                        : "All project paths"}
                      {" · "}
                      {tok.lastUsedAt
                        ? `Last used ${formatRelative(tok.lastUsedAt)}`
                        : "Never used"}
                      {tok.expiresAt
                        ? ` · Expires ${formatDate(tok.expiresAt)}`
                        : ""}
                    </div>
                  </div>
                  {!revoked && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={revokingId === tok.id}
                      onClick={() => void revokeToken(tok)}
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="GitHub Actions Sync (Push)"
          description="Push LockKeep env vars (plain) and secrets (sealed) directly into a GitHub repository or environment."
          actions={
            <Button
              size="sm"
              variant="primary"
              icon="plus"
              onClick={() => {
                setEditingTarget(null);
                setTargetModalOpen(true);
              }}
            >
              Add GitHub target
            </Button>
          }
        />
        {targets.length === 0 ? (
          <EmptyState
            icon="refresh"
            title="No GitHub sync targets"
            description="Connect a GitHub repository to push project variables and encrypted secrets on demand or automatically."
            action={
              <Button
                icon="plus"
                onClick={() => {
                  setEditingTarget(null);
                  setTargetModalOpen(true);
                }}
              >
                Add GitHub target
              </Button>
            }
          />
        ) : (
          <div className="list">
            {targets.map((target) => (
              <div className="list-row" key={target.id}>
                <span className="leading">
                  <Icon name="code" size={15} />
                </span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <span className="primary">{target.name}</span>
                    <span className="mono small muted">{target.repo}</span>
                    {target.environment && (
                      <Badge tone="accent">{target.environment}</Badge>
                    )}
                    {target.autoSync && <Badge tone="success">Auto-sync</Badge>}
                    {target.pruneRemoved && <Badge tone="warning">Prune</Badge>}
                    {target.lastStatus === "ok" && (
                      <Badge tone="success">Synced</Badge>
                    )}
                    {target.lastStatus === "error" && (
                      <Badge tone="danger">Error</Badge>
                    )}
                  </div>
                  <div className="secondary">
                    {target.pathPrefix
                      ? `Prefix: ${target.pathPrefix}`
                      : "All project paths"}
                    {" · "}
                    {target.lastSyncedAt
                      ? `Last sync ${formatRelative(target.lastSyncedAt)}`
                      : "Not synced yet"}
                    {target.lastError ? ` · ${target.lastError}` : ""}
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <Button
                    size="sm"
                    icon="refresh"
                    loading={syncingId === target.id}
                    onClick={() => void runSync(target)}
                  >
                    Sync now
                  </Button>
                  <IconButton
                    icon="edit"
                    label="Edit sync target"
                    onClick={() => {
                      setEditingTarget(target);
                      setTargetModalOpen(true);
                    }}
                  />
                  <IconButton
                    icon="trash"
                    label="Delete sync target"
                    onClick={() => setDeletingTarget(target)}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="GitHub OIDC Trust Policies (Keyless CI)"
          description="Allow GitHub Actions workflows to exchange OIDC JWTs for short-lived project CI tokens."
          actions={
            <Button
              size="sm"
              variant="primary"
              icon="plus"
              onClick={() => setOidcModalOpen(true)}
            >
              Add OIDC policy
            </Button>
          }
        />
        {oidcPolicies.length === 0 ? (
          <EmptyState
            icon="shieldCheck"
            title="No OIDC trust policies"
            description="Add a policy matching your GitHub repository to pull secrets without static service tokens."
          />
        ) : (
          <div className="list">
            {oidcPolicies.map((pol) => (
              <div className="list-row" key={pol.id}>
                <span className="leading">
                  <Icon name="shieldCheck" size={15} />
                </span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <span className="primary">{pol.name}</span>
                    <span className="mono small muted">{pol.repository}</span>
                    <Badge tone={pol.scope === "write" ? "warning" : "neutral"}>
                      {pol.scope}
                    </Badge>
                    {pol.environment && <Badge tone="accent">{pol.environment}</Badge>}
                    {pol.refPattern && <Badge tone="neutral">{pol.refPattern}</Badge>}
                  </div>
                  <div className="secondary">
                    Audience: {pol.audience} · Max TTL: {pol.maxTtlSeconds}s
                  </div>
                </div>
                <IconButton
                  icon="trash"
                  label="Delete OIDC policy"
                  onClick={async () => {
                    await clients.org.deleteOIDCPolicy(orgSlug, project.slug, pol.id);
                    await load();
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </Card>

      <CreateOIDCPolicyDialog
        open={oidcModalOpen}
        onClose={() => setOidcModalOpen(false)}
        orgSlug={orgSlug}
        project={project}
        onCreated={() => void load()}
      />

      <CreateTokenDialog
        open={tokenModalOpen}
        onClose={() => setTokenModalOpen(false)}
        orgSlug={orgSlug}
        project={project}
        onCreated={(created) => {
          setCreatedToken(created);
          void load();
        }}
      />

      <CreatedTokenDialog
        created={createdToken}
        onClose={() => setCreatedToken(null)}
      />

      <SyncTargetDialog
        open={targetModalOpen}
        onClose={() => {
          setTargetModalOpen(false);
          setEditingTarget(null);
        }}
        orgSlug={orgSlug}
        project={project}
        editing={editingTarget}
        onSaved={() => void load()}
      />

      <Dialog
        open={deletingTarget !== null}
        onClose={() => setDeletingTarget(null)}
        title="Delete sync target?"
        description="Existing secrets and variables in GitHub are left untouched."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeletingTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmDeleteTarget}>
              Delete target
            </Button>
          </>
        }
      >
        <div className="panel mono">
          {deletingTarget?.name} ({deletingTarget?.repo})
        </div>
      </Dialog>
    </div>
  );
}

function CreateTokenDialog({
  open,
  onClose,
  orgSlug,
  project,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  orgSlug: string;
  project: Project;
  onCreated: (created: CreatedServiceToken) => void;
}) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState<TokenScope>("read");
  const [prefixes, setPrefixes] = useState("");
  const [expiresInDays, setExpiresInDays] = useState("90");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setScope("read");
    setPrefixes("");
    setExpiresInDays("90");
    setError(null);
  }, [open]);

  const submit = async () => {
    setError(null);
    if (!name.trim()) {
      setError("Token name is required.");
      return;
    }
    setSaving(true);
    try {
      const parsedPrefixes = prefixes
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const days = Number.parseInt(expiresInDays, 10);
      const created = await clients.org.createServiceToken(
        orgSlug,
        project.slug,
        {
          name: name.trim(),
          scope,
          pathPrefixes: parsedPrefixes.length ? parsedPrefixes : undefined,
          expiresInDays: Number.isFinite(days) && days > 0 ? days : 0,
        },
      );
      onCreated(created);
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
      title="New CI service token"
      description="Tokens are scoped to this project and shown only once."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={submit}>
            Create token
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
          placeholder="github-actions-prod"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label="Scope">
        <Select
          value={scope}
          onChange={(e) => setScope(e.target.value as TokenScope)}
        >
          <option value="read">Read (pull secrets & env vars)</option>
          <option value="write">Read & Write (pull and set secrets)</option>
        </Select>
      </Field>
      <Field
        label="Path prefixes (optional)"
        hint="Comma-separated prefixes, e.g. prod, shared/common. Leave blank for all paths."
      >
        <Input
          className="mono"
          placeholder="prod, shared"
          value={prefixes}
          onChange={(e) => setPrefixes(e.target.value)}
        />
      </Field>
      <Field
        label="Expires in (days)"
        hint="Use 0 for a non-expiring token."
      >
        <Input
          type="number"
          min={0}
          value={expiresInDays}
          onChange={(e) => setExpiresInDays(e.target.value)}
        />
      </Field>
    </Dialog>
  );
}

function CreatedTokenDialog({
  created,
  onClose,
}: {
  created: CreatedServiceToken | null;
  onClose: () => void;
}) {
  if (!created) return null;

  const ghSnippet = `- name: Load LockKeep env & secrets
  uses: ./ci/github-action
  with:
    api-url: ${ORG_API_URL}
    token: \${{ secrets.LOCKKEEP_SERVICE_TOKEN }}`;

  const cliSnippet = `LOCKKEEP_API_URL="${ORG_API_URL}" \\
LOCKKEEP_TOKEN="${created.plaintext}" \\
lockkeep-ci run -- npm test`;

  return (
    <Dialog
      open={Boolean(created)}
      onClose={onClose}
      wide
      title="Service token created"
      description="Copy this token now. You will not be able to view it again."
      footer={
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <Banner tone="accent" icon="alert">
        Store this token in your CI provider&apos;s secret store (for example
        GitHub Actions secret <span className="mono">LOCKKEEP_SERVICE_TOKEN</span>).
      </Banner>
      <Field label="Token">
        <div className="row">
          <Input className="mono grow" readOnly value={created.plaintext} />
          <CopyButton value={created.plaintext} label="Copy token" />
        </div>
      </Field>
      <Field label="GitHub Action usage">
        <div className="stack" style={{ gap: 6 }}>
          <pre className="secret-json">{ghSnippet}</pre>
          <div className="row">
            <div className="grow" />
            <CopyButton value={ghSnippet} label="Copy YAML" />
          </div>
        </div>
      </Field>
      <Field label="lockkeep-ci usage">
        <div className="stack" style={{ gap: 6 }}>
          <pre className="secret-json">{cliSnippet}</pre>
          <div className="row">
            <div className="grow" />
            <CopyButton value={cliSnippet} label="Copy command" />
          </div>
        </div>
      </Field>
    </Dialog>
  );
}

function SyncTargetDialog({
  open,
  onClose,
  orgSlug,
  project,
  editing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  orgSlug: string;
  project: Project;
  editing: SyncTarget | null;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [repo, setRepo] = useState("");
  const [environment, setEnvironment] = useState("");
  const [pathPrefix, setPathPrefix] = useState("");
  const [token, setToken] = useState("");
  const [autoSync, setAutoSync] = useState(false);
  const [pruneRemoved, setPruneRemoved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setName(editing.name);
      setRepo(editing.repo);
      setEnvironment(editing.environment ?? "");
      setPathPrefix(editing.pathPrefix ?? "");
      setToken("");
      setAutoSync(editing.autoSync);
      setPruneRemoved(editing.pruneRemoved);
    } else {
      setName("");
      setRepo("");
      setEnvironment("");
      setPathPrefix("");
      setToken("");
      setAutoSync(false);
      setPruneRemoved(false);
    }
  }, [open, editing]);

  const submit = async () => {
    setError(null);
    if (!name.trim() || !repo.trim()) {
      setError("Name and GitHub repository (owner/repo) are required.");
      return;
    }
    if (!editing && !token.trim()) {
      setError("A GitHub Fine-Grained PAT is required.");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await clients.org.updateSyncTarget(orgSlug, project.slug, editing.id, {
          name: name.trim(),
          repo: repo.trim(),
          environment: environment.trim(),
          pathPrefix: pathPrefix.trim(),
          token: token.trim() || undefined,
          autoSync,
          pruneRemoved,
        });
        toast.push({
          title: "Sync target updated",
          description: name.trim(),
          variant: "success",
        });
      } else {
        await clients.org.createSyncTarget(orgSlug, project.slug, {
          name: name.trim(),
          provider: "github",
          repo: repo.trim(),
          environment: environment.trim() || undefined,
          pathPrefix: pathPrefix.trim() || undefined,
          token: token.trim(),
          autoSync,
          pruneRemoved,
        });
        toast.push({
          title: "Sync target created",
          description: repo.trim(),
          variant: "success",
        });
      }
      onSaved();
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
      wide
      title={editing ? `Edit ${editing.name}` : "Add GitHub Actions sync target"}
      description="Fine-Grained PATs are sealed with LOCKKEEP_KEK at rest."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={submit}>
            {editing ? "Save changes" : "Create target"}
          </Button>
        </>
      }
    >
      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}
      <Field label="Target name">
        <Input
          autoFocus
          placeholder="web-production"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label="GitHub repository" hint="Format: owner/repo">
        <Input
          className="mono"
          placeholder="acme/web"
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
        />
      </Field>
      <Field
        label="GitHub environment (optional)"
        hint="Leave blank to sync repository-level Actions secrets and variables."
      >
        <Input
          className="mono"
          placeholder="production"
          value={environment}
          onChange={(e) => setEnvironment(e.target.value)}
        />
      </Field>
      <Field
        label="LockKeep path prefix (optional)"
        hint="Sync only paths under this prefix, e.g. prod. Leave blank for all project paths."
      >
        <Input
          className="mono"
          placeholder="prod"
          value={pathPrefix}
          onChange={(e) => setPathPrefix(e.target.value)}
        />
      </Field>
      <Field
        label={editing ? "Replace GitHub PAT (optional)" : "GitHub Fine-Grained PAT"}
        hint="Requires Secrets (Read & Write) and Variables (Read & Write) permissions on the target repo."
      >
        <PasswordInput
          placeholder={editing ? "Leave blank to keep existing PAT" : "github_pat_..."}
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
      </Field>
      <div className="row wrap" style={{ gap: 18 }}>
        <div className="row" style={{ gap: 8 }}>
          <Switch
            checked={autoSync}
            onChange={setAutoSync}
            label="Auto-sync on secret updates"
          />
          <span className="small">Auto-sync on secret updates</span>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Switch
            checked={pruneRemoved}
            onChange={setPruneRemoved}
            label="Delete removed keys from GitHub"
          />
          <span className="small">Delete removed keys from GitHub</span>
        </div>
      </div>
    </Dialog>
  );
}


function CreateOIDCPolicyDialog({
  open,
  onClose,
  orgSlug,
  project,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  orgSlug: string;
  project: Project;
  onCreated: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [repository, setRepository] = useState("");
  const [refPattern, setRefPattern] = useState("refs/heads/main");
  const [environment, setEnvironment] = useState("");
  const [audience, setAudience] = useState("lockkeep");
  const [scope, setScope] = useState<TokenScope>("read");
  const [prefixes, setPrefixes] = useState("");
  const [maxTtlSeconds, setMaxTtlSeconds] = useState("900");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setRepository("");
    setRefPattern("refs/heads/main");
    setEnvironment("");
    setAudience("lockkeep");
    setScope("read");
    setPrefixes("");
    setMaxTtlSeconds("900");
    setError(null);
  }, [open]);

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      await clients.org.createOIDCPolicy(orgSlug, project.slug, {
        name: name.trim(),
        repository: repository.trim(),
        refPattern: refPattern.trim() || undefined,
        environment: environment.trim() || undefined,
        audience: audience.trim() || "lockkeep",
        scope,
        pathPrefixes: prefixes
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        maxTtlSeconds: Number(maxTtlSeconds) || 900,
      });
      toast.push({ title: "OIDC trust policy added", variant: "success" });
      onCreated();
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
      wide
      title="Add GitHub OIDC Trust Policy"
      description="Exchange GitHub Actions OIDC JWTs for short-lived LockKeep tokens."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!name.trim() || !repository.trim()}
            onClick={() => void submit()}
          >
            Create policy
          </Button>
        </>
      }
    >
      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}
      <div className="row wrap">
        <Field label="Policy name">
          <Input
            placeholder="prod-deploy"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="GitHub repository (owner/repo)">
          <Input
            placeholder="acme/web-app"
            value={repository}
            onChange={(e) => setRepository(e.target.value)}
          />
        </Field>
      </div>
      <div className="row wrap">
        <Field label="Ref pattern (optional)" hint="Supports trailing * wildcard">
          <Input
            placeholder="refs/heads/main"
            value={refPattern}
            onChange={(e) => setRefPattern(e.target.value)}
          />
        </Field>
        <Field label="Environment (optional)">
          <Input
            placeholder="production"
            value={environment}
            onChange={(e) => setEnvironment(e.target.value)}
          />
        </Field>
      </div>
      <div className="row wrap">
        <Field label="Audience">
          <Input
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
          />
        </Field>
        <Field label="Scope">
          <Select value={scope} onChange={(e) => setScope(e.target.value as TokenScope)}>
            <option value="read">read</option>
            <option value="write">write</option>
          </Select>
        </Field>
        <Field label="Max TTL (seconds)">
          <Input
            type="number"
            min={60}
            max={3600}
            value={maxTtlSeconds}
            onChange={(e) => setMaxTtlSeconds(e.target.value)}
          />
        </Field>
      </div>
      <Field label="Path prefixes (optional, comma-separated)">
        <Input
          placeholder="prod, shared"
          value={prefixes}
          onChange={(e) => setPrefixes(e.target.value)}
        />
      </Field>
    </Dialog>
  );
}
