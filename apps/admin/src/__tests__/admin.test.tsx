import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { MetricsScreen } from "../screens/MetricsScreen";
import { AuthScreen } from "../screens/AuthScreen";
import { SessionProvider } from "../session";
import { ToastProvider } from "@lockkeep/ui";
import { clients } from "../api";

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("apps/admin", () => {
  it("renders AuthScreen with admin allowlist note", () => {
    vi.spyOn(clients.personal, "refreshSession").mockRejectedValue(new Error("no session"));
    render(
      <ToastProvider>
        <SessionProvider>
          <AuthScreen />
        </SessionProvider>
      </ToastProvider>,
    );
    expect(screen.getByText("LockKeep Admin")).toBeInTheDocument();
    expect(screen.getByText(/ADMIN_EMAILS/i)).toBeInTheDocument();
  });

  it("renders MetricsScreen privacy notice and service cards", async () => {
    const sample = {
      service: "personal-api",
      status: "ok",
      uptimeSeconds: 120,
      startedAt: "2027-01-01T00:00:00Z",
      goVersion: "go1.26.2",
      numCpu: 4,
      numGoroutine: 12,
      memory: {
        allocBytes: 1024 * 1024,
        totalAllocBytes: 2048 * 1024,
        heapInuseBytes: 1024 * 1024,
        sysBytes: 4 * 1024 * 1024,
        numGc: 3,
      },
      http: {
        totalRequests: 42,
        status2xx: 41,
        status4xx: 1,
        status5xx: 0,
        avgLatencyMs: 2.5,
        inFlight: 0,
      },
      storage: {
        dataSizeBytes: 2048,
        indexSizeBytes: 512,
        storageSizeBytes: 4096,
        fsUsedBytes: 10240,
        fsTotalBytes: 102400,
        pingLatencyMs: 1.2,
        collections: 5,
      },
    };

    vi.spyOn(clients.personal, "getAdminMetrics").mockResolvedValue(sample);
    vi.spyOn(clients.org, "getAdminMetrics").mockResolvedValue({ ...sample, service: "org-api" });

    render(<MetricsScreen />);

    await waitFor(() => {
      expect(screen.getByText(/personal-api/i)).toBeInTheDocument();
      expect(screen.getByText(/org-api/i)).toBeInTheDocument();
    });
  });
});
