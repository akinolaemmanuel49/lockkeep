import { useCallback, useEffect, useState } from "react";
import {
  Banner,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Icon,
  Input,
  Spinner,
  Textarea,
  formatRelative,
  slugify,
  useToast,
} from "@lockkeep/ui";
import {
  canManageOrg,
  errorMessage,
  roleAtLeast,
  type Project,
} from "@lockkeep/core";
import { clients } from "../api";
import { useOrgs } from "../orgs";

export function ProjectsScreen({
  onOpen,
}: {
  onOpen: (project: Project) => void;
}) {
  const { current, role } = useOrgs();
  const toast = useToast();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const slug = current?.organization.slug ?? "";

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      setProjects(await clients.org.listProjects(slug));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const canCreate = roleAtLeast(role, "admin");

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="title-xl">Projects</div>
          <div className="sub">
            Each project holds its own tree of versioned secret paths.
          </div>
        </div>
        {canCreate && (
          <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
            New project
          </Button>
        )}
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

      {loading ? (
        <div className="center" style={{ padding: 40 }}>
          <Spinner label="Loading projects…" />
        </div>
      ) : projects.length === 0 ? (
        <Card>
          <EmptyState
            icon="folderKanban"
            title="No projects yet"
            description={
              canCreate
                ? "Create a project to start organising secrets by application or environment."
                : "An owner or admin can create the first project."
            }
            action={
              canCreate ? (
                <Button
                  variant="primary"
                  icon="plus"
                  onClick={() => setCreateOpen(true)}
                >
                  Create project
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
            gap: 14,
          }}
        >
          {projects.map((project) => (
            <button
              key={project.id}
              type="button"
              className="card card-pad"
              style={{
                textAlign: "left",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
              onClick={() => onOpen(project)}
            >
              <div className="row">
                <span className="detail-icon" style={{ width: 38, height: 38 }}>
                  <Icon name="folderKanban" size={18} />
                </span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="title-md truncate">{project.name}</div>
                  <div className="small subtle mono truncate">
                    {project.slug}
                  </div>
                </div>
                <Icon name="chevronRight" size={16} style={{ color: "var(--text-subtle)" }} />
              </div>
              <div
                className="small muted"
                style={{
                  minHeight: 38,
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                }}
              >
                {project.description || "No description"}
              </div>
              <div className="row small subtle">
                <Icon name="clock" size={13} />
                Updated {formatRelative(project.updatedAt)}
              </div>
            </button>
          ))}
        </div>
      )}

      <NewProjectDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(project) => {
          setProjects((prev) => [...prev, project]);
          toast.push({
            title: "Project created",
            description: project.name,
            variant: "success",
          });
          onOpen(project);
        }}
      />
    </div>
  );
}

function NewProjectDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (project: Project) => void;
}) {
  const { current } = useOrgs();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setSlug("");
    setDescription("");
    setError(null);
  }, [open]);

  const submit = async () => {
    if (!current) return;
    if (!name.trim()) {
      setError("Project name is required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const project = await clients.org.createProject(current.organization.slug, {
        name: name.trim(),
        slug: slug.trim() || slugify(name),
        description: description.trim() || undefined,
      });
      onCreated(project);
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
      title="New project"
      description="Projects group secret paths for one application or team."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={submit}>
            Create project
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
          placeholder="Payments API"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (!slug || slug === slugify(name)) setSlug(slugify(e.target.value));
          }}
        />
      </Field>
      <Field label="Slug" hint="Used in URLs and CLI paths.">
        <Input
          className="mono"
          placeholder="payments-api"
          value={slug}
          onChange={(e) => setSlug(slugify(e.target.value))}
        />
      </Field>
      <Field label="Description">
        <Textarea
          style={{ minHeight: 70 }}
          placeholder="What lives in this project?"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <div className="small subtle row">
        <Icon name="shield" size={13} />
        Only organization admins and owners can create projects.
      </div>
    </Dialog>
  );
}
