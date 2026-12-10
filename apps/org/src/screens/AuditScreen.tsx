import { useCallback, useEffect, useMemo, useState } from "react";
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
  if (action.includes("create") || action.includes("add")) return "success";
  if (action.includes("update") || action.includes("role") || action.includes("write"))
    return "accent";
  return "neutral";
}

function friendlyAction(action: string): string {
  return action
    .replace(/[._]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function actorLabel(event: AuditEvent): string {
  if (!event.actorProfileId) return "System";
  return event.actorProfileId.slice(-8);
}

export function AuditScreen() {
  const { current } = useOrgs();
  const slug = current?.organization.slug ?? "";
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState(100);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      setEvents(await clients.org.listAudit(slug, limit));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [slug, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return events;
    return events.filter((e) =>
      [e.action, e.resourceType, e.resourceId ?? "", e.actorProfileId ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [events, query]);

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

      <div className="row wrap" style={{ marginBottom: 16 }}>
        <div style={{ position: "relative", flex: "1 1 260px", maxWidth: 380 }}>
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
            placeholder="Filter events…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ paddingLeft: 30 }}
          />
        </div>
        <Select
          value={String(limit)}
          onChange={(e) => setLimit(Number(e.target.value))}
          style={{ width: 150 }}
        >
          <option value="50">Last 50</option>
          <option value="100">Last 100</option>
          <option value="200">Last 200</option>
          <option value="500">Last 500</option>
        </Select>
        <div className="grow" />
        <Badge tone="neutral">{filtered.length} events</Badge>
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
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="activity"
            title={events.length === 0 ? "No activity yet" : "No matching events"}
            description={
              events.length === 0
                ? "Actions in this organization will appear here."
                : "Try a different filter."
            }
          />
        ) : (
          <div className="list">
            {filtered.map((event) => (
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
                  <div className="mono">{actorLabel(event)}</div>
                  <div title={formatDate(event.createdAt)}>
                    {formatRelative(event.createdAt)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="small subtle row" style={{ marginTop: 14 }}>
        <Icon name="lock" size={13} />
        Audit metadata never includes secret values — only paths, ids and actions.
      </div>
    </div>
  );
}
