import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardHeader,
  Select,
  Spinner,
  Stat,
} from "@lockkeep/ui";
import { ApiError, errorMessage, type ResourceMetrics } from "@lockkeep/core";
import { clients } from "../api";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatUptime(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ${sec % 60}s`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}

export function MetricsScreen() {
  const [personal, setPersonal] = useState<ResourceMetrics | null>(null);
  const [org, setOrg] = useState<ResourceMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intervalSec, setIntervalSec] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [pRes, oRes] = await Promise.allSettled([
        clients.personal.getAdminMetrics(),
        clients.org.getAdminMetrics(),
      ]);
      if (
        (pRes.status === "rejected" && pRes.reason instanceof ApiError && pRes.reason.status === 403) ||
        (oRes.status === "rejected" && oRes.reason instanceof ApiError && oRes.reason.status === 403)
      ) {
        setForbidden(true);
        return;
      }
      setForbidden(false);
      if (pRes.status === "fulfilled") setPersonal(pRes.value);
      if (oRes.status === "fulfilled") setOrg(oRes.value);
      if (pRes.status === "rejected" && oRes.status === "rejected") {
        setError(errorMessage(pRes.reason));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (intervalSec <= 0) return;
    const id = window.setInterval(() => void load(), intervalSec * 1000);
    return () => window.clearInterval(id);
  }, [intervalSec, load]);

  if (forbidden) {
    return (
      <Banner tone="danger" icon="alert">
        Access denied. Add your account email to <code className="mono">ADMIN_EMAILS</code>{" "}
        in the backend environment to view administrator metrics.
      </Banner>
    );
  }

  return (
    <div className="stack-lg" style={{ maxWidth: 1120 }}>
      <div className="page-header">
        <div>
          <div className="title-xl">Resource usage &amp; metrics</div>
          <div className="sub">
            Live runtime, HTTP, and storage telemetry for both LockKeep services.
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Select
            value={String(intervalSec)}
            onChange={(e) => setIntervalSec(Number(e.target.value))}
            style={{ width: 150 }}
          >
            <option value="0">Auto-refresh: Off</option>
            <option value="5">Every 5s</option>
            <option value="15">Every 15s</option>
          </Select>
          <Button icon="refresh" onClick={() => void load()} loading={loading}>
            Refresh
          </Button>
        </div>
      </div>

      <Banner tone="accent" icon="lock">
        Privacy guarantee: this console only receives runtime CPU/memory, HTTP
        counters, and aggregate MongoDB byte sizes. It never queries or counts
        user secrets, vault items, or secret paths.
      </Banner>

      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}

      {loading && !personal && !org ? (
        <div className="center" style={{ padding: 48 }}>
          <Spinner label="Loading metrics…" />
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))",
            gap: 16,
          }}
        >
          {personal && <ServiceCard metrics={personal} />}
          {org && <ServiceCard metrics={org} />}
        </div>
      )}
    </div>
  );
}

function ServiceCard({ metrics }: { metrics: ResourceMetrics }) {
  return (
    <Card>
      <CardHeader
        title={metrics.service}
        description={`${metrics.goVersion} · ${metrics.numCpu} CPU(s) · ${metrics.numGoroutine} goroutines`}
        actions={
          <Badge tone={metrics.status === "ok" ? "success" : "warning"}>
            {metrics.status}
          </Badge>
        }
      />
      <div className="card-body stack-lg">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 12,
          }}
        >
          <Stat label="Uptime" value={formatUptime(metrics.uptimeSeconds)} />
          <Stat label="Heap in use" value={formatBytes(metrics.memory.heapInuseBytes)} hint={`Sys ${formatBytes(metrics.memory.sysBytes)}`} />
          <Stat
            label="HTTP requests"
            value={String(metrics.http.totalRequests)}
            hint={`${metrics.http.status2xx} 2xx · ${metrics.http.status4xx} 4xx · ${metrics.http.status5xx} 5xx`}
          />
          <Stat
            label="Avg HTTP latency"
            value={`${metrics.http.avgLatencyMs.toFixed(2)} ms`}
            hint={`${metrics.http.inFlight} in flight`}
          />
          <Stat
            label="MongoDB data + index"
            value={formatBytes(metrics.storage.dataSizeBytes + metrics.storage.indexSizeBytes)}
            hint={`Storage ${formatBytes(metrics.storage.storageSizeBytes)}`}
          />
          <Stat
            label="MongoDB ping"
            value={`${metrics.storage.pingLatencyMs.toFixed(2)} ms`}
            hint={`${metrics.storage.collections} collections`}
          />
        </div>
      </div>
    </Card>
  );
}
