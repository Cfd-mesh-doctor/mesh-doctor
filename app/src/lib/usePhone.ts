// SPDX-License-Identifier: GPL-3.0-or-later
// Whether the screen is a phone's: narrower than Tailwind's sm (40rem, 640 px at the usual text size), the width below
// which a list shows its rows as cards rather than as a table squeezed into three columns.
import { useSyncExternalStore } from "react";

/** The same width as Tailwind's `max-sm:`, in the same unit, so the cards and the CSS change over together. */
const PHONE = "not all and (min-width: 40rem)";

function subscribe(changed: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

/** Without matchMedia (tests, very old browsers) it is not a phone: the table shows. */
const isPhone = () => typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches;

export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, isPhone, () => false);
}
