import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "./icons";

export type ThemeMode = "light" | "dark" | "system";
export type CornerStyle = "rounded" | "sharp";
export type DensityMode = "comfortable" | "compact";
export type Product = "personal" | "org" | "admin";

interface ThemeApi {
  mode: ThemeMode;
  resolved: "light" | "dark";
  setMode: (mode: ThemeMode) => void;
  cycle: () => void;
  corners: CornerStyle;
  setCorners: (corners: CornerStyle) => void;
  toggleCorners: () => void;
  density: DensityMode;
  setDensity: (density: DensityMode) => void;
}

const ThemeContext = createContext<ThemeApi | null>(null);
const STORAGE_KEY = "lockkeep.theme";
const CORNERS_KEY = "lockkeep.corners";
const DENSITY_KEY = "lockkeep.density";

function systemTheme(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function readMode(): ThemeMode {
  if (typeof localStorage === "undefined") return "system";
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored === "light" || stored === "dark" || stored === "system"
    ? stored
    : "system";
}

function readCorners(): CornerStyle {
  if (typeof localStorage === "undefined") return "sharp";
  const stored = localStorage.getItem(CORNERS_KEY);
  return stored === "rounded" || stored === "sharp" ? stored : "sharp";
}

function readDensity(): DensityMode {
  if (typeof localStorage === "undefined") return "comfortable";
  const stored = localStorage.getItem(DENSITY_KEY);
  return stored === "comfortable" || stored === "compact"
    ? stored
    : "comfortable";
}

export function ThemeProvider({
  children,
  product,
  uiSettingsUrl,
}: {
  children: ReactNode;
  product: Product;
  uiSettingsUrl?: string;
}) {
  const [mode, setModeState] = useState<ThemeMode>(readMode);
  const [corners, setCornersState] = useState<CornerStyle>(readCorners);
  const [density, setDensityState] = useState<DensityMode>(readDensity);
  const [system, setSystem] = useState<"light" | "dark">(systemTheme);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystem(mq.matches ? "dark" : "light");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!uiSettingsUrl) return;
    let cancelled = false;
    void fetch(uiSettingsUrl, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            corners?: CornerStyle;
            defaultTheme?: ThemeMode;
            density?: DensityMode;
          } | null,
        ) => {
          if (cancelled || !data) return;
          const forceAdminDefaults = product !== "admin";
          if ((forceAdminDefaults || !localStorage.getItem(STORAGE_KEY)) && data.defaultTheme) {
            setModeState(data.defaultTheme);
          }
          if ((forceAdminDefaults || !localStorage.getItem(CORNERS_KEY)) && data.corners) {
            setCornersState(data.corners);
          }
          if ((forceAdminDefaults || !localStorage.getItem(DENSITY_KEY)) && data.density) {
            setDensityState(data.density);
          }
        },
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [uiSettingsUrl, product]);

  const resolved = mode === "system" ? system : mode;

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.product = product;
    document.documentElement.dataset.corners = corners;
    document.documentElement.dataset.density = density;
  }, [resolved, product, corners, density]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    localStorage.setItem(STORAGE_KEY, next);
  }, []);

  const cycle = useCallback(() => {
    setMode(
      mode === "light" ? "dark" : mode === "dark" ? "system" : "light",
    );
  }, [mode, setMode]);

  const setCorners = useCallback((next: CornerStyle) => {
    setCornersState(next);
    localStorage.setItem(CORNERS_KEY, next);
  }, []);

  const toggleCorners = useCallback(() => {
    setCorners(corners === "rounded" ? "sharp" : "rounded");
  }, [corners, setCorners]);

  const setDensity = useCallback((next: DensityMode) => {
    setDensityState(next);
    localStorage.setItem(DENSITY_KEY, next);
  }, []);

  const value = useMemo(
    () => ({
      mode,
      resolved,
      setMode,
      cycle,
      corners,
      setCorners,
      toggleCorners,
      density,
      setDensity,
    }),
    [mode, resolved, setMode, cycle, corners, setCorners, toggleCorners, density, setDensity],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeApi {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}

export function ThemeToggle() {
  const { mode, cycle } = useTheme();
  const icon = mode === "light" ? "sun" : mode === "dark" ? "moon" : "monitor";
  const label =
    mode === "light"
      ? "Light theme"
      : mode === "dark"
        ? "Dark theme"
        : "System theme";
  return (
    <button
      type="button"
      className="btn btn-ghost btn-icon"
      onClick={cycle}
      title={`${label} — click to change`}
      aria-label={`Theme: ${label}`}
    >
      <Icon name={icon} size={16} />
    </button>
  );
}

export function CornerToggle() {
  const { corners, toggleCorners } = useTheme();
  const isSharp = corners === "sharp";
  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      style={{ minWidth: 74, justifyContent: "center" }}
      onClick={toggleCorners}
      title={`Corners: ${corners} — click to toggle`}
      aria-label={`Corners: ${corners}`}
    >
      {isSharp ? "Sharp" : "Rounded"}
    </button>
  );
}
