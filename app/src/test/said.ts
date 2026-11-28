// SPDX-License-Identifier: GPL-3.0-or-later
// What a screen reader was last told through the page's live region (lib/announce.ts), for a test to check.

/** The words now in the live region that announce() adds to the page; "" before it has said anything. */
export const said = () => document.querySelector("body > [aria-live]")?.textContent ?? "";
