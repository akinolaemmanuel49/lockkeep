import { useCallback, useEffect, useMemo, useState } from "react";
import {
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
  Textarea,
  formatDate,
  formatRelative,
  useToast,
} from "@lockkeep/ui";
import {
  canManageOrg,
  canWriteSecrets,
  errorMessage,
  roleAtLeast,
  type KeyKind,
  type Project,
  type SecretDiff,
  type SecretPath,
  type SecretVersionInfo,
  type SecretView,
} from "@lockkeep/core";
import { clients } from "../api";
import { useOrgs } from "../orgs";
import { ProjectCISection } from "./ProjectCISection";

interface KV {
  key: string;
  value: string;
  kind: KeyKind;
}

function toRows(
  data: Record<string, unknown>,
  keyTypes?: Record<string, KeyKind>,
): KV[] {
  const rows = Object.entries(data).map(([key, value]) => ({
    key,
    value: typeof value === "string" ? value : JSON.stringify(value, null, 2),
    kind: (keyTypes?.[key] === "env" ? "env" : "secret") as KeyKind,
  }));
  return rows.length ? rows : [{ key: "", value: "", kind: "secret" }];
}

function fromRows(rows: KV[]): {
  data: Record<string, unknown>;
  keyTypes: Record<string, KeyKind>;
} {
  const data: Record<string, unknown> = {};
  const keyTypes: Record<string, KeyKind> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (key) {
      data[key] = row.value;
      keyTypes[key] = row.kind;
    }
  }
  return { data, keyTypes };
}

export function ProjectScreen({
  project,
  onBack,
  onDeleted,
}: {
  project: Project;
  onBack: () => void;
  onDeleted: () => void;
}) {
  const { current, role } = useOrgs();
  const toast = useToast();
  const slug = current?.organization.slug ?? "";
  const canWrite = canWriteSecrets(role);
  const canManage = canManageOrg(role);

  const [secrets, setSecrets] = useState<SecretPath[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SecretView | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [versions, setVersions] = useState<SecretVersionInfo[]>([]);
  const [viewVersion, setViewVersion] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<SecretView | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SecretPath | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [tab, setTab] = useState<"secrets" | "ci">("secrets");
  const [mobilePane, setMobilePane] = useState<"list" | "detail">("list");
  const [editProject, setEditProject] = useState(false);
  const [deleteProject, setDeleteProject] = useState(false);
  const [diffResult, setDiffResult] = useState<SecretDiff | null>(null);
  const [importEnvOpen, setImportEnvOpen] = useState(false);

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      const list = await clients.org.listSecrets(slug, project.slug);
      setSecrets(list);
      setSelectedId((prev) =>
        prev && list.some((s) => s.id === prev) ? prev : (list[0]?.id ?? null),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [slug, project.slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = secrets.find((s) => s.id === selectedId) ?? null;

  const loadDetail = useCallback(
    async (pathId: string, version: number) => {
      if (!slug) return;
      setDetailLoading(true);
      try {
        const [secret, versionList] = await Promise.all([
          clients.org.getSecret(slug, project.slug, pathId, version || undefined),
          clients.org.listVersions(slug, project.slug, pathId),
        ]);
        setDetail(secret);
        setVersions(versionList);
        setViewVersion(version || secret.currentVersion);
      } catch (err) {
        toast.push({
          title: "Could not load secret",
          description: errorMessage(err),
          variant: "error",
        });
      } finally {
        setDetailLoading(false);
      }
    },
    [slug, project.slug, toast],
  );

  useEffect(() => {
    if (!selected) {
      setDetail(null);
      setVersions([]);
      return;
    }
    void loadDetail(selected.id, 0);
  }, [selected, loadDetail]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return secrets;
    return secrets.filter(
      (s) =>
        s.path.toLowerCase().includes(q) ||
        Object.keys(s.metadata ?? {}).some((k) =>
          String(s.metadata?.[k] ?? "").toLowerCase().includes(q),
        ),
    );
  }, [secrets, query]);

  const confirmDelete = async () => {
    if (!deleteTarget || !slug) return;
    setDeleting(true);
    try {
      await clients.org.deleteSecret(slug, project.slug, deleteTarget.id);
      toast.push({
        title: "Secret deleted",
        description: deleteTarget.path,
        variant: "success",
      });
      setDeleteTarget(null);
      setDetail(null);
      await load();
    } catch (err) {
      toast.push({
        title: "Could not delete secret",
        description: errorMessage(err),
        variant: "error",
      });
    } finally {
      setDeleting(false);
    }
  };

  const removeProject = async () => {
    if (!slug) return;
    try {
      await clients.org.deleteProject(slug, project.slug);
      toast.push({
        title: "Project deleted",
        description: project.name,
        variant: "success",
      });
      onDeleted();
    } catch (err) {
      toast.push({
        title: "Could not delete project",
        description: errorMessage(err),
        variant: "error",
      });
    }
  };

  return (
    <div className="page" style={{ maxWidth: 1280 }}>
      <div className="row small muted">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onBack}
          style={{ paddingLeft: 4 }}
        >
          <Icon name="chevronLeft" size={14} /> Projects
        </button>
        <Icon name="chevronRight" size={12} />
        <span className="truncate">{project.name}</span>
      </div>

      <div className="page-header">
        <div>
          <div className="row" style={{ gap: 10 }}>
            <span className="detail-icon" style={{ width: 40, height: 40 }}>
              <Icon name="folderKanban" size={19} />
            </span>
            <div>
              <div className="title-xl">{project.name}</div>
              <div className="row small muted">
                <span className="mono">{project.slug}</span>
                <Badge tone="neutral">{secrets.length} paths</Badge>
              </div>
            </div>
          </div>
          {project.description && (
            <div className="sub" style={{ marginLeft: 50 }}>
              {project.description}
            </div>
          )}
        </div>
        <div className="row">
          {canWrite && (
            <>
              <Button icon="plus" onClick={() => setImportEnvOpen(true)}>
                Import .env
              </Button>
              <Button
                variant="primary"
                icon="plus"
                onClick={() => setCreateOpen(true)}
              >
                New secret
              </Button>
            </>
          )}
          {canManage && (
            <Menu
              items={[
                {
                  label: "Edit project",
                  icon: "edit",
                  onClick: () => setEditProject(true),
                },
                {
                  label: "Delete project",
                  icon: "trash",
                  danger: true,
                  onClick: () => setDeleteProject(true),
                },
              ]}
            />
          )}
        </div>
      </div>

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

      {canManage && (
        <div className="row" style={{ gap: 8 }}>
          <Button
            size="sm"
            variant={tab === "secrets" ? "primary" : "ghost"}
            icon="key"
            onClick={() => setTab("secrets")}
          >
            Secrets
          </Button>
          <Button
            size="sm"
            variant={tab === "ci" ? "primary" : "ghost"}
            icon="terminal"
            onClick={() => setTab("ci")}
          >
            CI &amp; Sync
          </Button>
        </div>
      )}

      {tab === "ci" && canManage ? (
        <ProjectCISection orgSlug={slug} project={project} />
      ) : (
      <div className="split-grid" data-mobile-view={mobilePane}>
        <div className="split-list">
        <Card>
          <div
            className="card-header"
            style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}
          >
            <div className="row">
              <div className="grow">
                <div className="title-md">Secret paths</div>
                <div className="small subtle">
                  {filtered.length} of {secrets.length}
                </div>
              </div>
              {canWrite && (
                <IconButton
                  icon="plus"
                  label="New secret"
                  onClick={() => setCreateOpen(true)}
                />
              )}
            </div>
            <div style={{ position: "relative" }}>
              <Icon
                name="search"
                size={14}
                style={{
                  position: "absolute",
                  left: 10,
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--text-subtle)",
                }}
              />
              <Input
                placeholder="Filter paths…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ paddingLeft: 30, height: 32 }}
              />
            </div>
          </div>
          {loading ? (
            <div className="center" style={{ padding: 30 }}>
              <Spinner label="Loading paths…" />
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon="key"
              title={secrets.length === 0 ? "No secrets yet" : "No matching paths"}
              description={
                secrets.length === 0
                  ? "Create the first secret path in this project."
                  : "Try a different filter."
              }
              action={
                secrets.length === 0 && canWrite ? (
                  <Button icon="plus" onClick={() => setCreateOpen(true)}>
                    New secret
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="list">
              {filtered.map((secret) => (
                <button
                  key={secret.id}
                  type="button"
                  className="list-row"
                  aria-selected={selectedId === secret.id}
                  onClick={() => {
                    setSelectedId(secret.id);
                    setMobilePane("detail");
                  }}
                >
                  <span className="list-row leading" style={{ width: 28, height: 28 }}>
                    <Icon name="key" size={14} />
                  </span>
                  <span className="grow" style={{ minWidth: 0 }}>
                    <div className="path-cell truncate">{secret.path}</div>
                    <div className="secondary">
                      v{secret.currentVersion} of {secret.latestVersion} ·{" "}
                      {formatRelative(secret.updatedAt)}
                    </div>
                  </span>
                  <Icon
                    name="chevronRight"
                    size={14}
                    style={{ color: "var(--text-subtle)" }}
                  />
                </button>
              ))}
            </div>
          )}
        </Card>
        </div>

        <div className="stack split-detail">
          <div className="mobile-only">
            <Button
              size="sm"
              variant="ghost"
              icon="chevronLeft"
              onClick={() => setMobilePane("list")}
            >
              Secret paths
            </Button>
          </div>
          {!selected ? (
            <Card>
              <EmptyState
                icon="database"
                title="Select a secret path"
                description="Values are versioned. Choosing a path shows its current data and history."
              />
            </Card>
          ) : detailLoading ? (
            <Card>
              <div className="center" style={{ padding: 50 }}>
                <Spinner label="Opening secret…" />
              </div>
            </Card>
          ) : detail ? (
            <>
              <Card>
                <div className="card-header">
                  <span className="detail-icon" style={{ width: 36, height: 36 }}>
                    <Icon name="key" size={16} />
                  </span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="title-md mono truncate">{detail.path}</div>
                    <div className="small subtle">
                      Viewing version {detail.version} · latest v
                      {detail.latestVersion}
                    </div>
                  </div>
                  {detail.version !== detail.currentVersion && (
                    <Badge tone="warning">Historical</Badge>
                  )}
                  <CopyButton value={detail.path} label="Copy path" />
                  {canWrite && (
                    <Button
                      size="sm"
                      icon="edit"
                      onClick={() => {
                        setEditing(detail);
                        setViewVersion(0);
                      }}
                    >
                      New version
                    </Button>
                  )}
                  <Menu
                    items={[
                      {
                        label: "Delete secret",
                        icon: "trash",
                        danger: true,
                        disabled: !roleAtLeast(role, "admin"),
                        onClick: () => setDeleteTarget(selected),
                      },
                    ]}
                  />
                </div>
                <div className="card-body stack">
                  <div className="row wrap">
                    <Field label="Version">
                      <Select
                        value={String(viewVersion)}
                        style={{ minWidth: 160 }}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          void loadDetail(selected.id, next === detail.latestVersion ? 0 : next);
                        }}
                      >
                        {versions.map((v) => (
                          <option key={v.version} value={v.version}>
                            v{v.version}
                            {v.version === detail.latestVersion ? " (latest)" : ""}
                            {v.destroyed ? " — destroyed" : ""}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <div className="grow" />
                    {detail.version > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          try {
                            const d = await clients.org.diffSecretVersions(
                              slug,
                              project.slug,
                              selected.id,
                              detail.version - 1,
                              detail.version,
                            );
                            setDiffResult(d);
                          } catch (err) {
                            toast.push({
                              title: "Could not diff versions",
                              description: errorMessage(err),
                              variant: "error",
                            });
                          }
                        }}
                      >
                        Diff vs v{detail.version - 1}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const lines = Object.entries(detail.data)
                          .map(([k, v]) => `${k}=${String(v ?? "")}`)
                          .join("\n");
                        const blob = new Blob([lines + "\n"], { type: "text/plain" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${detail.path.replace(/\//g, "_")}.env`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                    >
                      Export .env
                    </Button>
                    <CopyButton
                      value={JSON.stringify(detail.data, null, 2)}
                      label="Copy JSON"
                    />
                  </div>

                  <hr className="divider" />

                  <div className="stack">
                    {Object.entries(detail.data).length === 0 ? (
                      <div className="small muted">This version has no data.</div>
                    ) : (
                      Object.entries(detail.data).map(([key, value]) => (
                        <SecretValue
                          key={key}
                          name={key}
                          value={value}
                          kind={detail.keyTypes?.[key] === "env" ? "env" : "secret"}
                        />
                      ))
                    )}
                  </div>

                  <hr className="divider" />

                  <div className="row small subtle wrap">
                    <span>Created {formatDate(detail.createdAt)}</span>
                    <span>·</span>
                    <span>Updated {formatRelative(detail.updatedAt)}</span>
                    <span>·</span>
                    <span className="mono">{detail.id}</span>
                  </div>
                </div>
              </Card>

              <Card>
                <div className="card-header">
                  <div className="grow">
                    <div className="title-md">Version history</div>
                    <div className="small muted">
                      Every write creates an immutable version.
                    </div>
                  </div>
                  <Badge tone="neutral">{versions.length} versions</Badge>
                </div>
                <div className="list">
                  {versions.map((v) => (
                    <div
                      key={v.version}
                      className="list-row"
                      aria-selected={v.version === detail.version}
                    >
                      <span className="leading">
                        <Icon name="clock" size={14} />
                      </span>
                      <button
                        type="button"
                        className="grow"
                        style={{ background: "none", border: 0, textAlign: "left", cursor: "pointer", padding: 0 }}
                        onClick={() =>
                          void loadDetail(
                            selected.id,
                            v.version === detail.latestVersion ? 0 : v.version,
                          )
                        }
                      >
                        <div className="primary">Version {v.version}</div>
                        <div className="secondary">
                          {formatDate(v.createdAt)}
                          {v.destroyed ? " · destroyed" : ""}
                        </div>
                      </button>
                      {v.version === detail.currentVersion && (
                        <Badge tone="success">Current</Badge>
                      )}
                      {canWrite && !v.destroyed && v.version !== detail.currentVersion && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            try {
                              await clients.org.rollbackSecret(
                                slug,
                                project.slug,
                                selected.id,
                                v.version,
                              );
                              toast.push({
                                title: `Rolled back to v${v.version}`,
                                variant: "success",
                              });
                              await loadDetail(selected.id, 0);
                            } catch (err) {
                              toast.push({
                                title: "Rollback failed",
                                description: errorMessage(err),
                                variant: "error",
                              });
                            }
                          }}
                        >
                          Rollback
                        </Button>
                      )}
                      {roleAtLeast(role, "admin") &&
                        !v.destroyed &&
                        v.version !== detail.currentVersion && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={async () => {
                              try {
                                await clients.org.destroySecretVersion(
                                  slug,
                                  project.slug,
                                  selected.id,
                                  v.version,
                                );
                                toast.push({
                                  title: `Destroyed v${v.version}`,
                                  variant: "success",
                                });
                                await loadDetail(selected.id, 0);
                              } catch (err) {
                                toast.push({
                                  title: "Destroy failed",
                                  description: errorMessage(err),
                                  variant: "error",
                                });
                              }
                            }}
                          >
                            Destroy
                          </Button>
                        )}
                    </div>
                  ))}
                </div>
              </Card>
            </>
          ) : null}
        </div>
      </div>
      )}

      <SecretDialog
        open={createOpen || editing !== null}
        onClose={() => {
          setCreateOpen(false);
          setEditing(null);
        }}
        project={project}
        editing={editing}
        onSaved={(saved) => {
          toast.push({
            title: editing ? "New version saved" : "Secret created",
            description: `${saved.path} · v${saved.version}`,
            variant: "success",
          });
          void load();
          setSelectedId(saved.id);
        }}
      />

      <Dialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Delete secret?"
        description="All versions of this path will be removed. This cannot be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={deleting} onClick={confirmDelete}>
              Delete secret
            </Button>
          </>
        }
      >
        <div className="panel mono">{deleteTarget?.path}</div>
      </Dialog>

      <EditProjectDialog
        open={editProject}
        project={project}
        onClose={() => setEditProject(false)}
        onSaved={onBack}
      />

      <Dialog
        open={diffResult !== null}
        onClose={() => setDiffResult(null)}
        wide
        title={
          diffResult
            ? `Diff: v${diffResult.fromVersion} → v${diffResult.toVersion}`
            : "Version diff"
        }
        footer={
          <Button variant="primary" onClick={() => setDiffResult(null)}>
            Close
          </Button>
        }
      >
        {diffResult && (
          <div className="stack">
            {diffResult.added.map((e) => (
              <div className="panel small mono" key={`add-${e.key}`}>
                + {e.key}={String(e.newValue ?? "")}
              </div>
            ))}
            {diffResult.removed.map((e) => (
              <div className="panel small mono" key={`rem-${e.key}`}>
                - {e.key}={String(e.oldValue ?? "")}
              </div>
            ))}
            {diffResult.changed.map((e) => (
              <div className="panel small mono" key={`chg-${e.key}`}>
                ~ {e.key}: {String(e.oldValue ?? "")} → {String(e.newValue ?? "")}
              </div>
            ))}
            {diffResult.added.length === 0 &&
              diffResult.removed.length === 0 &&
              diffResult.changed.length === 0 && (
                <div className="small muted">No differences between these versions.</div>
              )}
          </div>
        )}
      </Dialog>

      <ImportEnvDialog
        open={importEnvOpen}
        slug={slug}
        projectSlug={project.slug}
        onClose={() => setImportEnvOpen(false)}
        onImported={(saved) => {
          toast.push({
            title: "Imported .env",
            description: `${saved.path} · v${saved.version}`,
            variant: "success",
          });
          void load();
          setSelectedId(saved.id);
        }}
      />

      <Dialog
        open={deleteProject}
        onClose={() => setDeleteProject(false)}
        title="Delete project?"
        description="Every secret path and version in this project will be deleted."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteProject(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={removeProject}>
              Delete project
            </Button>
          </>
        }
      >
        <div className="panel">
          <div className="row">
            <Icon name="alert" size={16} style={{ color: "var(--danger)" }} />
            <div>
              <div className="title-md">{project.name}</div>
              <div className="small muted">
                This action is permanent for all team members.
              </div>
            </div>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function SecretValue({
  name,
  value,
  kind,
}: {
  name: string;
  value: unknown;
  kind: KeyKind;
}) {
  const isEnv = kind === "env";
  const [visible, setVisible] = useState(isEnv);
  const text =
    typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const masked = "•".repeat(Math.min(text.length || 1, 28));
  return (
    <div className="field-block">
      <div className="row" style={{ gap: 6 }}>
        <span className="k mono">{name}</span>
        <Badge tone={isEnv ? "accent" : "neutral"}>
          {isEnv ? "Env" : "Secret"}
        </Badge>
      </div>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div
          className="secret-value grow"
          style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}
        >
          {visible ? text || "—" : masked}
        </div>
        {!isEnv && (
          <IconButton
            icon={visible ? "eyeOff" : "eye"}
            label={visible ? `Hide ${name}` : `Reveal ${name}`}
            onClick={() => setVisible((v) => !v)}
          />
        )}
        <CopyButton value={text} />
      </div>
    </div>
  );
}

export function SecretDialog({
  open,
  onClose,
  project,
  editing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  project: Project;
  editing: SecretView | null;
  onSaved: (secret: SecretView) => void;
}) {
  const { current } = useOrgs();
  const slug = current?.organization.slug ?? "";
  const [path, setPath] = useState("");
  const [rows, setRows] = useState<KV[]>([
    { key: "", value: "", kind: "secret" },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setPath(editing.path);
      setRows(toRows(editing.data, editing.keyTypes));
    } else {
      setPath("");
      setRows([{ key: "", value: "", kind: "secret" }]);
    }
  }, [open, editing]);

  const updateRow = (index: number, patch: Partial<KV>) => {
    setRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  };

  const addRow = () =>
    setRows((prev) => [...prev, { key: "", value: "", kind: "secret" }]);
  const removeRow = (index: number) =>
    setRows((prev) =>
      prev.length === 1 ? prev : prev.filter((_, i) => i !== index),
    );

  const submit = async () => {
    if (!slug) return;
    setError(null);
    let cleanPath = path.trim().replace(/^\/+/, "");
    while (cleanPath.endsWith("/")) {
      cleanPath = cleanPath.slice(0, -1);
    }
    if (!editing && !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(cleanPath)) {
      setError(
        "Path must start with a letter or number and may contain letters, numbers, ., _, - and /.",
      );
      return;
    }
    const { data, keyTypes } = fromRows(rows);
    if (Object.keys(data).length === 0) {
      setError("Add at least one key/value pair.");
      return;
    }
    setSaving(true);
    try {
      const saved = editing
        ? await clients.org.updateSecret(slug, project.slug, editing.id, {
            data,
            keyTypes,
          })
        : await clients.org.createSecret(slug, project.slug, {
            path: cleanPath,
            data,
            keyTypes,
          });
      onSaved(saved);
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
      title={editing ? `New version of ${editing.path}` : "New secret"}
      description={
        editing
          ? "Saving creates a new immutable version; previous versions stay readable."
          : "Values are encrypted server-side under this organization's key."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={submit}>
            {editing ? "Save new version" : "Create secret"}
          </Button>
        </>
      }
    >
      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}
      <Field
        label="Path"
        hint={
          editing
            ? "Paths are immutable in this version of LockKeep."
            : "e.g. prod/database/credentials or apps/payments/stripe"
        }
      >
        <Input
          className="mono"
          autoFocus={!editing}
          placeholder="prod/api/database"
          value={path}
          disabled={!!editing}
          onChange={(e) => setPath(e.target.value)}
        />
      </Field>

      <div className="row">
        <span className="label grow">Data</span>
        <Button size="sm" icon="plus" onClick={addRow}>
          Add field
        </Button>
      </div>
      <div className="stack">
        {rows.map((row, index) => (
          <div
            className="kv-row kv-row-typed"
            key={index}
          >
            <Input
              className="mono"
              placeholder="key"
              value={row.key}
              onChange={(e) => updateRow(index, { key: e.target.value })}
            />
            <Input
              className="mono"
              placeholder="value"
              value={row.value}
              onChange={(e) => updateRow(index, { value: e.target.value })}
            />
            <Select
              aria-label="Key kind"
              value={row.kind}
              onChange={(e) =>
                updateRow(index, { kind: e.target.value as KeyKind })
              }
            >
              <option value="secret">Secret</option>
              <option value="env">Env var</option>
            </Select>
            <IconButton
              icon="trash"
              label="Remove field"
              onClick={() => removeRow(index)}
              disabled={rows.length === 1}
            />
          </div>
        ))}
      </div>
      <div className="small subtle row">
        <Icon name="info" size={13} />
        Non-string values are stored as strings from this editor. Use the API or
        CLI for nested JSON.
      </div>
    </Dialog>
  );
}

function EditProjectDialog({
  open,
  project,
  onClose,
  onSaved,
}: {
  open: boolean;
  project: Project;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { current } = useOrgs();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(project.name);
    setDescription(project.description ?? "");
    setError(null);
  }, [open, project]);

  const submit = async () => {
    if (!current) return;
    setSaving(true);
    try {
      await clients.org.updateProject(
        current.organization.slug,
        project.slug,
        { name: name.trim(), description: description.trim() },
      );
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
      title="Edit project"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={submit}>
            Save changes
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
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Description">
        <Textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <div className="small subtle row">
        <Icon name="info" size={13} />
        Slugs are stable so CLI and CI references keep working.
      </div>
    </Dialog>
  );
}


function ImportEnvDialog({
  open,
  slug,
  projectSlug,
  onClose,
  onImported,
}: {
  open: boolean;
  slug: string;
  projectSlug: string;
  onClose: () => void;
  onImported: (saved: SecretView) => void;
}) {
  const [path, setPath] = useState("prod/app");
  const [rawEnv, setRawEnv] = useState("");
  const [defaultKind, setDefaultKind] = useState<KeyKind>("secret");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setRawEnv("");
  }, [open]);

  const submit = async () => {
    setError(null);
    const data: Record<string, unknown> = {};
    const keyTypes: Record<string, KeyKind> = {};
    for (const rawLine of rawEnv.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const clean = line.startsWith("export ") ? line.slice(7).trim() : line;
      const eq = clean.indexOf("=");
      if (eq <= 0) continue;
      const k = clean.slice(0, eq).trim();
      let v = clean.slice(eq + 1).trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      if (k) {
        data[k] = v;
        keyTypes[k] = defaultKind;
      }
    }
    if (!path.trim() || Object.keys(data).length === 0) {
      setError("Provide a secret path and at least one KEY=VALUE line.");
      return;
    }
    setBusy(true);
    try {
      const existing = await clients.org.listSecrets(slug, projectSlug);
      const match = existing.find((s) => s.path === path.trim());
      const saved = match
        ? await clients.org.updateSecret(slug, projectSlug, match.id, {
            data,
            keyTypes,
          })
        : await clients.org.createSecret(slug, projectSlug, {
            path: path.trim(),
            data,
            keyTypes,
          });
      onImported(saved);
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
      title="Import .env"
      description="Create or update a secret path from .env content."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            Import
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
        <Field label="Secret path">
          <Input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="prod/api"
          />
        </Field>
        <Field label="Default key classification">
          <Select
            value={defaultKind}
            onChange={(e) => setDefaultKind(e.target.value as KeyKind)}
          >
            <option value="secret">Secret (masked)</option>
            <option value="env">Env (plain variable)</option>
          </Select>
        </Field>
      </div>
      <Field label="Upload .env file (optional)">
        <input
          type="file"
          accept=".env,.txt,text/plain"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) setRawEnv(await f.text());
          }}
        />
      </Field>
      <Field label=".env contents">
        <Textarea
          className="mono"
          style={{ minHeight: 160 }}
          placeholder={"DATABASE_URL=postgres://...\nNODE_ENV=production"}
          value={rawEnv}
          onChange={(e) => setRawEnv(e.target.value)}
        />
      </Field>
    </Dialog>
  );
}
