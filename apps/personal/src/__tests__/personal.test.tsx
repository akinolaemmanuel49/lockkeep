import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { AuthScreen } from "../screens/AuthScreens";
import { SessionProvider } from "../session";
import { ToastProvider } from "@lockkeep/ui";
import { api } from "../api";

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("apps/personal", () => {
  it("renders AuthScreen with zero-knowledge messaging", () => {
    vi.spyOn(api, "refreshSession").mockRejectedValue(new Error("no session"));
    render(
      <ToastProvider>
        <SessionProvider>
          <AuthScreen />
        </SessionProvider>
      </ToastProvider>,
    );
    expect(screen.getByText("LockKeep Personal")).toBeInTheDocument();
    expect(screen.getByText(/Zero-knowledge encryption/i)).toBeInTheDocument();
  });
});
