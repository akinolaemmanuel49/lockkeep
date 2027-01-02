import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { AuthScreen } from "../screens/AuthScreen";
import { SessionProvider } from "../session";
import { ToastProvider } from "@lockkeep/ui";
import { clients } from "../api";

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("apps/org", () => {
  it("renders AuthScreen with organization features", () => {
    vi.spyOn(clients.personal, "refreshSession").mockRejectedValue(new Error("no session"));
    render(
      <ToastProvider>
        <SessionProvider>
          <AuthScreen />
        </SessionProvider>
      </ToastProvider>,
    );
    expect(screen.getByText("LockKeep Organizations")).toBeInTheDocument();
    expect(screen.getByText(/Versioned secret paths/i)).toBeInTheDocument();
  });
});
