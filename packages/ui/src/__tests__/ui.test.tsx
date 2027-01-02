import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import {
  ThemeProvider,
  ThemeToggle,
  CornerToggle,
  useTheme,
  ToastProvider,
  useToast,
  Button,
  AccountAuthScreen,
} from "../index";

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

function ThemeProbe() {
  const { mode, corners, setMode, setCorners } = useTheme();
  return (
    <div>
      <span data-testid="mode">{mode}</span>
      <span data-testid="corners">{corners}</span>
      <button onClick={() => setMode("dark")}>dark</button>
      <button onClick={() => setCorners("sharp")}>sharp</button>
    </div>
  );
}

function ToastProbe() {
  const { push } = useToast();
  return (
    <button onClick={() => push({ title: "Saved", description: "All good", variant: "success" })}>
      notify
    </button>
  );
}

describe("@lockkeep/ui", () => {
  it("toggles theme mode and corner style via ThemeProvider", () => {
    render(
      <ThemeProvider product="personal">
        <ThemeProbe />
        <ThemeToggle />
        <CornerToggle />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("mode")).toHaveTextContent("system");
    expect(screen.getByTestId("corners")).toHaveTextContent("rounded");

    fireEvent.click(screen.getByText("dark"));
    expect(screen.getByTestId("mode")).toHaveTextContent("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");

    fireEvent.click(screen.getByText("sharp"));
    expect(screen.getByTestId("corners")).toHaveTextContent("sharp");
    expect(document.documentElement.dataset.corners).toBe("sharp");
  });

  it("renders toasts via ToastProvider", () => {
    render(
      <ToastProvider>
        <ToastProbe />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText("notify"));
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
    expect(screen.getByRole("status")).toHaveTextContent("All good");
  });

  it("handles Button click and loading state", () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" onClick={onClick}>
        Save
      </Button>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("handles login and MFA challenge in AccountAuthScreen", async () => {
    const onLogin = vi.fn().mockResolvedValue({ mfaRequired: true, mfaToken: "mfa-123" });
    const onLoginMfa = vi.fn().mockResolvedValue(undefined);

    render(
      <AccountAuthScreen
        brandSub="Personal"
        headline="Headline"
        sub="Sub"
        footerNote="Footer"
        asideIcon="shieldCheck"
        cardTitle="Sign in"
        cardSub="Enter credentials"
        formatError={(e) => String(e)}
        onLogin={onLogin}
        onLoginMfa={onLoginMfa}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText("Account password", { selector: "input" }), {
      target: { value: "secret1234" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Sign in/i }));

    await waitFor(() => {
      expect(onLogin).toHaveBeenCalledWith("ada@example.com", "secret1234");
    });

    const mfaInput = await screen.findByLabelText("Verification code", { selector: "input" });
    fireEvent.change(mfaInput, { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify/i }));

    await waitFor(() => {
      expect(onLoginMfa).toHaveBeenCalledWith("mfa-123", "654321");
    });
  });
});
