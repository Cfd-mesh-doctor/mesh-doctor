// SPDX-License-Identifier: GPL-3.0-or-later
// Every list on the app's screens in one row pattern (listRow.tsx), and the tables of a study's cases, a case's walls,
// its forces and Compare, in a real browser: each one's table keeps to its card at every width it shows at (from 640 px; a
// phone's cards below that), so none scrolls its numbers or its action out of sight; and a verdict's badge keeps to
// one line, as a number does.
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
  ["/demo/studies", (p) => p.getByRole("table")],
  // The Overview's two lists, and a run's pictures on its page.
  ["/demo", (p) => p.getByRole("region", { name: "Recent jobs" }).getByRole("table")],
  ["/demo", (p) => p.getByRole("region", { name: "Repair runs" }).getByRole("table")],
  ["/demo/solve/ahmed-25-medium",
    (p) => p.locator("section").filter({ has: p.getByRole("heading", { name: "Pictures of its flow" }) }).getByRole("table")],
  // And the tables of a study's cases, a case's walls' y+ (on its results page and its own page alike) and Compare's two.
  ["/demo/studies/ride-height", (p) => p.getByRole("table")],
  ["/demo/results/ahmed-25-medium", (p) => p.getByRole("table", { name: "Wall y+ of ahmed-25-medium" })],
  ["/demo/compare?a=ahmed-25-coarse&b=ahmed-25-medium", (p) => p.getByRole("table", { name: "Differences" })],
  ["/demo/compare?a=ahmed-25-coarse&b=ahmed-25-medium", (p) => p.getByRole("table", { name: "Aero balance" })],
  // And a study's case's forces: three groups, each with a drift's warning (its table was 41 px wider than its card at
  // 1024 px)
  ["/demo/results/ride-height-2",
    (p) => p.locator("section").filter({ has: p.getByRole("heading", { name: "Forces", exact: true }) }).getByRole("table")],
];

test("every list's table, and a study's, a case's walls' and forces' and Compare's, keeps to its card at every width", async ({ page }) => {
  // 16 tables at 11 widths each.
  test.slow();
  for (const [path, table] of LISTS) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(path);
    // A slow test's room: on a busy PC (a half's 4 workers, or a solve in WSL) a list's first rows came after 5 s.
    await expect(table(page).getByRole("row").nth(1)).toBeVisible({ timeout: 15_000 });
    // Each side of each breakpoint: where a column joins (640, 768, 1024, 1280) or the sidebar takes its room (1024).
    for (const width of [640, 700, 767, 768, 900, 1023, 1024, 1100, 1279, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const over = await table(page).evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth);
      expect(over, `${path}: the table scrolls sideways in its card at ${width} px`).toBeLessThanOrEqual(0);
    }
  }
});

test("a case's name and its verdict on the Results list keep their lines from 768 px up, as a job's do", async ({ page }) => {
  await page.goto("/demo/results");
  const names = page.getByRole("table").locator("tbody td:first-child a");
  await expect(names).toHaveCount(7); // the demo's cases with results: its two Ahmed bodies and its study's five
  // At 1280 px "ahmed-25-medium" broke after "ahmed-25-": a name that may break anywhere took the least of the room.
  // And the judge's verdict broke in two, "Not" over "converged", from 768 to 1440 px.
  const verdicts = page.getByRole("table").getByText(/^(Not converged|Converged)$/);
  await expect(verdicts).toHaveCount(7);
  for (const width of [768, 900, 1023, 1024, 1100, 1279, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const el of [...await names.all(), ...await verdicts.all()]) {
      expect(await lineBreaks(el), `${await el.textContent()} at ${width} px`).toEqual([]);
    }
  }
});

test("a case's name under a run or a job leads to its page: on a phone, a link of its own over its card", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("md-tour-seen", "1"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo/repairs");
  const card = page.getByRole("list", { name: "Repair runs" }).getByRole("listitem").filter({ hasText: "ahmed35-medium-fix" });
  const link = card.getByRole("link", { name: "ahmed-35-medium" });
  await expect(link).toHaveAttribute("href", "/demo/cases/ahmed-35-medium");
  // As tall as a finger needs, and over the link that covers the rest of the card: a tap on it opens the case's page,
  // not the run's report.
  await link.scrollIntoViewIfNeeded();
  const box = (await link.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(24);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page).toHaveURL(/\/demo\/cases\/ahmed-35-medium$/);
  await expect(page.getByRole("heading", { level: 1, name: "ahmed-35-medium" })).toBeVisible();
  // a tap beside it on the card still opens the report
  await page.goBack();
  await card.scrollIntoViewIfNeeded();
  const rest = (await card.boundingBox())!;
  await page.mouse.click(rest.x + rest.width - 24, rest.y + rest.height - 12);
  await expect(page).toHaveURL(/\/demo\/repairs\/ahmed35-medium-fix\/report$/);

  // On Jobs, whose rows open a job's details: a click on a repair's case opens the case's page, and no details.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/demo/jobs");
  const row = page.getByRole("row").filter({ has: page.getByRole("button", { name: "ahmed35-medium-fix", exact: true }) });
  await expect(row).toContainText("Repair of ahmed-35-medium");
  // its line on one line at 1280 px, the case's name whole
  expect(await lineBreaks(row.getByRole("link", { name: "ahmed-35-medium" }).locator(".."))).toEqual([]);
  await row.getByRole("link", { name: "ahmed-35-medium" }).click();
  await expect(page).toHaveURL(/\/demo\/cases\/ahmed-35-medium$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
