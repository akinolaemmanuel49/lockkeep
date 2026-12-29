import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@lockkeep/ui/styles.css";
import "./style.css";
import { App } from "./App";

try {
  const rootEl = document.documentElement;
  const theme = localStorage.getItem("lockkeep.theme") || "system";
  const resolved =
    theme === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;
  rootEl.dataset.theme = resolved === "dark" ? "dark" : "light";
  rootEl.dataset.corners =
    localStorage.getItem("lockkeep.corners") === "sharp" ? "sharp" : "rounded";
  rootEl.dataset.density =
    localStorage.getItem("lockkeep.density") === "compact"
      ? "compact"
      : "comfortable";
} catch {
  // Ignore storage errors.
}

const root = document.getElementById("root");
if (!root) throw new Error("Root element missing");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
