import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Banner,
  Button,
  Card,
  EmptyState,
  Icon,
  Input,
  Select,
  Spinner,
  formatDate,
  formatRelative,
} from "@lockkeep/ui";
import { errorMessage, type AuditEvent } from "@lockkeep/core";
import { clients } from "../api";
import { useOrgs } from "../orgs";
import { PageHeader } from "./Shell";

function actionTone(action: string): "success" | "danger" | "accent" | "neutral" {
  if (action.includes("delete") || action.includes("remove") || action.includes("destroy"))
    return "danger";
  if (action.includes("create") || action.includes("add") || action.includes("accept"))
    return "success";
  if (action.includes("update") || action.includes("role") || action.includes("write") || action.includes("rollback"))
    return "accent";
  return "neutral";
}

function friendlyAction(action: string): string {
  return action
    .replace(/[._]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function actorLabel(event: AuditEvent): string {
  if (event.actorName) {
    return event.actorEmail
      ? `${event.actorName} (${event.actorEmail})`
      : event.actorName;
  }
  if (!event.actorProfileId) return "System";
  return event.actorProfileId.slice(-8);
}

export function AuditScreen() {
  const { current } = useOrgs();
  const slug = current?.organization.slug ?? "";
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);
  const [offset, setOffset] = useState(0);
  const [actionFilter, setActionFilter] = useState("");
  const [resourceFilter, setResourceFilter] = useState("");

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      const page = await clients.org.listAuditPage(slug, {
        limit,
        offset,
        action: actionFilter.trim() || undefined,
        resourceType: resourceFilter || undefined,
      });
      setEvents(page.events);
      setTotal(page.total);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [slug, limit, offset, actionFilter, resourceFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="page" style={{ maxWidth: 1080 }}>
      <PageHeader
        title="Audit log"
        sub="Every read, write and membership change is recorded for this organization."
        actions={
          <Button icon="refresh" onClick={() => void load()} loading={loading}>
            Refresh
          </Button>
        }
      />

      <div className="row wrap" style={{ marginBottom: 16, gap: 8 }}>
        <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 300 }}>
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
            placeholder="Exact action (e.g. secret.write)…"
            value={actionFilter}
            onChange={(e) => {
              setOffset(0);
              setActionFilter(e.target.value);
            }}
            style={{ paddingLeft: 30 }}
          />
        </div>
        <Select
          value={resourceFilter}
          onChange={(e) => {
            setOffset(0);
            setResourceFilter(e.target.value);
          }}
          style={{ flex: "1 1 150px", maxWidth: 200 }}
        >
          <option value="">All resources</option>
          <option value="organization">Organization</option>
          <option value="membership">Membership</option>
          <option value="org_invite">Invite</option>
          <option value="project">Project</option>
          <option value="secret_path">Secret path</option>
          <option value="service_token">Service token</option>
          <option value="sync_target">Sync target</option>
          <option value="oidc_policy">OIDC policy</option>
        </Select>
        <Select
          value={String(limit)}
          onChange={(e) => {
            setOffset(0);
            setLimit(Number(e.target.value));
          }}
          style={{ flex: "0 1 130px" }}
        >
          <option value="25">25 / page</option>
          <option value="50">50 / page</option>
          <option value="100">100 / page</option>
          <option value="250">250 / page</option>
        </Select>
        <div className="grow" />
        <Badge tone="neutral">{total} total</Badge>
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
            <Spinner label="Loading audit events…" />
          </div>
        ) : events.length === 0 ? (
          <EmptyState
            icon="activity"
            title="No matching audit events"
            description="Adjust filters or perform an action in this organization."
          />
        ) : (
          <div className="list">
            {events.map((event) => (
              <div className="list-row" key={event.id}>
                <span className="leading">
                  <Icon name="activity" size={14} />
                </span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row wrap" style={{ gap: 8 }}>
                    <span className="primary">{friendlyAction(event.action)}</span>
                    <Badge tone={actionTone(event.action)}>{event.resourceType}</Badge>
                  </div>
                  <div className="secondary truncate">
                    {event.resourceId ? (
                      <span className="mono">{event.resourceId}</span>
                    ) : (
                      "—"
                    )}
                  </div>
                </div>
                <div className="small subtle" style={{ textAlign: "right" }}>
                  <div>{actorLabel(event)}</div>
                  <div title={formatDate(event.createdAt)}>
                    {formatRelative(event.createdAt)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="row" style={{ marginTop: 12 }}>
        <Button
          size="sm"
          variant="ghost"
          disabled={offset === 0 || loading}
          onClick={() => setOffset(Math.max(0, offset - limit))}
        >
          Previous
        </Button>
        <span className="small subtle">
          Showing {total === 0 ? 0 : offset + 1}–{Math.min(offset + events.length, total)} of {total}
        </span>
        <Button
          size="sm"
          variant="ghost"
          disabled={offset + limit >= total || loading}
          onClick={() => setOffset(offset + limit)}
        >
          Next
        </Button>
        <div className="grow" />
        <div className="small subtle row">
          <Icon name="lock" size={13} />
          Audit metadata never includes secret values.
        </div>
      </div>
    </div>
  );
}
