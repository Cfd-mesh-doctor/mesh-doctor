// SPDX-License-Identifier: GPL-3.0-or-later
import type { Locator } from "@playwright/test";

/** Whether an element is wholly in sight: on the screen, and the one a tap finds at its top, its middle and its foot,
 *  so not under what stays put over a list as it scrolls (a menu's top, a sticky bar). */
export function whollyInSight(el: Locator): Promise<boolean> {
  return el.evaluate((e) => {
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.top < 0 || r.bottom > window.innerHeight) return false;
    const x = r.left + Math.min(24, r.width / 2);
    return [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2].every((y) => e.contains(document.elementFromPoint(x, y)));
  });
}
