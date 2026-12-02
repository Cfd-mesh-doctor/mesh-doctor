// SPDX-License-Identifier: GPL-3.0-or-later
// Every list on the app's screens in one row pattern (listRow.tsx), in a real browser: each one's table keeps to its
// card at every width it shows at (from 640 px; a phone's cards below that), so none scrolls its numbers or its
// action out of sight.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { lineBreaks } from "./text";

const LISTS: [string, (p: Page) => Locator][] = [
  ["/demo/cases", (p) => p.getByRole("table")],
  ["/demo/repairs", (p) => p.getByRole("table")],
  ["/demo/jobs", (p) => p.getByRole("table")],
  ["/demo/solve", (p) => p.getByRole("table", { name: "Runs" })],
  ["/demo/results", (p) => p.getByRole("table")],
  ["/demo/pictures", (p) => p.getByRole("table")],
  ["/demo/abtests", (p) => p.getByRole("table")],
];

test("every list's table keeps to its card at every width, so none scrolls its numbers or its action out of sight", async ({ page }) => {
  // 7 screens at 11 widths each.
  test.slow();
  for (const [path, table] of LISTS) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(path);
    await expect(table(page).getByRole("row").nth(1)).toBeVisible();
    // Each side of each breakpoint: where a column joins (640, 768, 1024, 1280) or the sidebar takes its room (1024).
    for (const width of [640, 700, 767, 768, 900, 1023, 1024, 1100, 1279, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const over = await table(page).evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth);
      expect(over, `${path}: the table scrolls sideways in its card at ${width} px`).toBeLessThanOrEqual(0);
    }
  }
});

test("a case's name on the Results list keeps its line from 768 px up, as a job's does", async ({ page }) => {
  await page.goto("/demo/results");
  const names = page.getByRole("table").locator("tbody td:first-child a");
  await expect(names).toHaveCount(2); // the demo's two cases with results
  // At 1280 px "ahmed-25-medium" broke after "ahmed-25-": a name that may break anywhere took the least of the room.
  for (const width of [768, 900, 1023, 1024, 1100, 1279, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of await names.all()) {
      expect(await lineBreaks(name), `${await name.textContent()} at ${width} px`).toEqual([]);
    }
  }
});
