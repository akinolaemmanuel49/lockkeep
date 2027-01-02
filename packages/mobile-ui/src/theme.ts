import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useColorScheme } from "react-native";

export type CornerStyle = "rounded" | "sharp";
export type ThemeMode = "light" | "dark" | "system";
export type DensityMode = "comfortable" | "compact";
export type MobileProduct = "personal" | "org";

export interface ThemeColors {
  bg: string;
  bgElevated: string;
  surface: string;
  surfaceAlt: string;
  surface3: string;
  sidebar: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  accent: string;
  accentHover: string;
  accentWeak: string;
  accentText: string;
  danger: string;
  dangerWeak: string;
  success: string;
  successWeak: string;
  warning: string;
  warningWeak: string;
}

const LIGHT_BASE: Omit<ThemeColors, "accent" | "accentHover" | "accentWeak" | "accentText"> = {
  bg: "#f7f7f9",
  bgElevated: "#ffffff",
  surface: "#ffffff",
  surfaceAlt: "#f3f3f6",
  surface3: "#ebebf0",
  sidebar: "#fbfbfd",
  border: "#e4e4ea",
  borderStrong: "#d3d3dc",
  text: "#16161d",
  textMuted: "#5f5f70",
  textSubtle: "#8f8fa3",
  danger: "#d92d20",
  dangerWeak: "#fef3f2",
  success: "#067647",
  successWeak: "#ecfdf3",
  warning: "#b54708",
  warningWeak: "#fffaeb",
};

const DARK_BASE: Omit<ThemeColors, "accent" | "accentHover" | "accentWeak" | "accentText"> = {
  bg: "#0c0c11",
  bgElevated: "#14141b",
  surface: "#14141b",
  surfaceAlt: "#1b1b24",
  surface3: "#23232e",
  sidebar: "#101016",
  border: "#262631",
  borderStrong: "#34343f",
  text: "#f2f2f7",
  textMuted: "#a4a4b5",
  textSubtle: "#74748a",
  danger: "#ff6b5e",
  dangerWeak: "#2a1512",
  success: "#4ade80",
  successWeak: "#0f2418",
  warning: "#fbbf24",
  warningWeak: "#291f0c",
};

function productAccent(product: MobileProduct, dark: boolean) {
  if (product === "org") {
    return dark
      ? {
          accent: "#a78bfa",
          accentHover: "#c4b5fd",
          accentWeak: "#241b3a",
          accentText: "#0b0b12",
        }
      : {
          accent: "#7c3aed",
          accentHover: "#6d28d9",
          accentWeak: "#f3ecfe",
          accentText: "#ffffff",
        };
  }
  return dark
    ? {
        accent: "#8b8bf5",
        accentHover: "#a0a0ff",
        accentWeak: "#20203a",
        accentText: "#0b0b12",
      }
    : {
        accent: "#5b5bd6",
        accentHover: "#4f4fca",
        accentWeak: "#ededfc",
        accentText: "#ffffff",
      };
}

interface ThemeContextValue {
  product: MobileProduct;
  dark: boolean;
  mode: ThemeMode;
  colors: ThemeColors;
  corners: CornerStyle;
  density: DensityMode;
  radius: number;
  radiusSm: number;
  radiusCard: number;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  children,
  product = "personal",
  uiSettingsUrl,
}: {
  children: ReactNode;
  product?: MobileProduct;
  uiSettingsUrl?: string;
}) {
  const sys = useColorScheme();
  const [mode, setMode] = useState<ThemeMode>("system");
  const [corners, setCorners] = useState<CornerStyle>("sharp");
  const [density, setDensity] = useState<DensityMode>("comfortable");

  useEffect(() => {
    if (!uiSettingsUrl) return;
    let cancelled = false;
    void fetch(uiSettingsUrl)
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
          if (
            data.defaultTheme === "light" ||
            data.defaultTheme === "dark" ||
            data.defaultTheme === "system"
          ) {
            setMode(data.defaultTheme);
          }
          if (data.corners === "sharp" || data.corners === "rounded") {
            setCorners(data.corners);
          }
          if (data.density === "comfortable" || data.density === "compact") {
            setDensity(data.density);
          }
        },
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [uiSettingsUrl]);

  const dark = mode === "system" ? sys === "dark" : mode === "dark";

  const value = useMemo<ThemeContextValue>(
    () => ({
      product,
      dark,
      mode,
      colors: {
        ...(dark ? DARK_BASE : LIGHT_BASE),
        ...productAccent(product, dark),
      },
      corners,
      density,
      radius: corners === "sharp" ? 0 : 10,
      radiusSm: corners === "sharp" ? 0 : 8,
      radiusCard: corners === "sharp" ? 0 : 13,
    }),
    [product, dark, mode, corners, density],
  );

  return createElement(ThemeContext.Provider, { value }, children);
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
