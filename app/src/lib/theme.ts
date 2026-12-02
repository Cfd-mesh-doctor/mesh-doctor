// SPDX-License-Identifier: GPL-3.0-or-later
// Light, dark or follow the system. public/theme.js applies the saved choice before the first paint;
// this keeps every control that shows the theme in step, and what has a dark twin (a picture made on a dark
// background) on the side the page shows.
import { useSyncExternalStore } from "react";
import { readItem, writeItem } from "./storage";

export type Theme = "light" | "dark" | "system";
const KEY = "md-theme";

export function savedTheme(): Theme {
  const t = readItem(KEY);
  return t === "light" || t === "dark" ? t : "system";
}

function systemDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyTheme(t: Theme): void {
  document.documentElement.classList.toggle("dark", t === "dark" || (t === "system" && systemDark()));
}

let current: Theme = typeof window === "undefined" ? "system" : savedTheme();
const listeners = new Set<() => void>();

export function setTheme(t: Theme): void {
  current = t;
  writeItem(KEY, t);
  applyTheme(t);
  listeners.forEach((l) => l());
}

/** Once, at start: apply the saved theme and follow the system while "system" is chosen. */
export function initTheme(): void {
  applyTheme(current);
  if (typeof window.matchMedia !== "function") return;
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (current === "system") applyTheme("system");
  });
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, () => current, () => current);
  return [theme, setTheme];
}

/** Whether the page is dark now: the class on <html> that applyTheme (or public/theme.js, before the first paint)
 * puts there, whichever choice put it. */
function darkNow(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark");
}

function onDarkChange(l: () => void): () => void {
  const o = new MutationObserver(l);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => o.disconnect();
}

/** Whether the page shows dark, kept in step as the theme or the system's choice changes: for what has a dark twin,
 * such as a picture made on a dark background. */
export function useDarkPage(): boolean {
  return useSyncExternalStore(onDarkChange, darkNow, () => false);
}
