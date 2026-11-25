// SPDX-License-Identifier: GPL-3.0-or-later
// A phone's screen for a test: jsdom has no matchMedia, so usePhone says it isn't one and a list shows its table.
import { vi } from "vitest";

/** matchMedia answering as a phone's screen does: narrower than Tailwind's sm, and nothing else (not dark, not print).
 *  Undo it with vi.unstubAllGlobals(). */
export function stubPhone(): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "not all and (min-width: 40rem)", media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
    dispatchEvent: () => false,
  }));
}
