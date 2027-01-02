import {
  createContext,
  createElement,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useColorScheme } from "react-native";

export type CornerStyle = "rounded" | "sharp";

export interface ThemeColors {
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentText: string;
  danger: string;
  success: string;
  warning: string;
}

const LIGHT: ThemeColors = {
  bg: "#f8fafc",
  surface: "#ffffff",
  surfaceAlt: "#f1f5f9",
  border: "#e2e8f0",
  text: "#0f172a",
  textMuted: "#64748b",
  accent: "#4f46e5",
  accentText: "#ffffff",
  danger: "#dc2626",
  success: "#16a34a",
  warning: "#d97706",
};

const DARK: ThemeColors = {
  bg: "#0b1120",
  surface: "#111827",
  surfaceAlt: "#1e293b",
  border: "#334155",
  text: "#f8fafc",
  textMuted: "#94a3b8",
  accent: "#6366f1",
  accentText: "#ffffff",
  danger: "#ef4444",
  success: "#22c55e",
  warning: "#f59e0b",
};

interface ThemeContextValue {
  dark: boolean;
  colors: ThemeColors;
  corners: CornerStyle;
  radius: number;
  setCorners: (c: CornerStyle) => void;
  toggleDark: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const sys = useColorScheme();
  const [overrideDark, setOverrideDark] = useState<boolean | null>(null);
  const [corners, setCorners] = useState<CornerStyle>("rounded");
  const dark = overrideDark ?? sys === "dark";

  const value = useMemo<ThemeContextValue>(
    () => ({
      dark,
      colors: dark ? DARK : LIGHT,
      corners,
      radius: corners === "sharp" ? 0 : 10,
      setCorners,
      toggleDark: () => setOverrideDark((d) => !(d ?? sys === "dark")),
    }),
    [dark, corners, sys],
  );

  return createElement(ThemeContext.Provider, { value }, children);
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
