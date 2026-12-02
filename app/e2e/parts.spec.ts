// SPDX-License-Identifier: GPL-3.0-or-later
// A case's forces per part in a real browser (API 1.33): the demo's, each part's drag and lift with its share as a
// bar, a half model's doubled for the whole car, its walls on opening it and the check against its run's total, the
// card scrolled into view from #parts; pitzDaily's, a wall pushing each way, their lift's bars on either side of the
// zero line; and at its results page's foot, doubled by its switch as its numbers are.
import { expect, test, type Page } from "@playwright/test";

/** The Forces per part card: the section under its heading. */
const card = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Forces per part" }) });

test("the demo's case page shows each part's forces with its share, opens its walls, and checks them against its run", async ({ page }) => {
  await page.goto("/demo/cases/ahmed-25-coarse#parts");
  const table = page.getByRole("table", { name: "Forces per part of ahmed-25-coarse" });
  await expect(table).toBeVisible();
  await expect(card(page)).toBeInViewport();
  // at 1280 px every column: its drag and lift doubled for the whole body, each with its share, CdA, ClA and friction
  await expect(table.getByRole("row", { name: /^ahmed 1 wall 30\.59 100\s% 43\.79 100\s% 0\.03174 0\.04543 16\.3\s%$/ }))
    .toBeVisible();
  await expect(table.getByRole("row", { name: /^Model total 30\.59 100\s% 43\.79 100\s% 0\.03174 0\.04543 16\.3\s%$/ }))
    .toBeVisible();
  await expect(card(page).getByText("Matches its run", { exact: true })).toBeVisible();
  await expect(card(page).getByText(/^Checked against its run's own total force group, forceCoeffs, at written time 2000: /))
    .toBeVisible();
  const ahmed = table.getByRole("button", { name: "ahmed 1 wall" });
  await ahmed.click();
  await expect(ahmed).toHaveAttribute("aria-expanded", "true");
  await expect(table.getByRole("list", { name: "Walls of ahmed" }).getByRole("listitem"))
    .toHaveText([/^ahmed drag 30\.59\sN · lift 43\.79\sN$/]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("pitzDaily's walls push either way: their lift's bars stand on each side of the zero line", async ({ page }) => {
  await page.goto("/demo/cases/pitzDaily#parts");
  const table = page.getByRole("table", { name: "Forces per part of pitzDaily" });
  await expect(table.getByRole("row", { name: /^lowerWall 1 wall 3\.286e-4 60\.4\s% \u22128\.455e-4 \u2212986\s% / })).toBeVisible();
  // each part's lift bar: its fill and the zero line, in its row's third cell
  const bars = await table.locator("tbody tr").evaluateAll((rows) => rows.slice(0, 2).map((row) => {
    const track = row.querySelectorAll("td")[2]!.querySelector("span[aria-hidden]")!;
    const [fill, zero] = [...track.children].map((c) => c.getBoundingClientRect());
    return { fillLeft: fill!.left, fillRight: fill!.right, zero: zero!.left, track: track.getBoundingClientRect().width };
  }));
  expect(bars).toHaveLength(2);
  const [up, down] = bars;
  expect(Math.abs(up!.fillLeft - up!.zero)).toBeLessThanOrEqual(1);   // from the zero line to the right
  expect(up!.fillRight - up!.zero).toBeGreaterThan(up!.track * 0.4);
  expect(Math.abs(down!.fillRight - down!.zero)).toBeLessThanOrEqual(1); // to the left of it
  expect(down!.zero - down!.fillLeft).toBeGreaterThan(down!.track * 0.4);
  await expect(card(page).getByText("Not checked against its run: it has no force history of this model at this time."))
    .toBeVisible();
});

test("a case's results page has them at its foot, doubled by its switch as its numbers are", async ({ page }) => {
  await page.goto("/demo/results/ahmed-25-coarse");
  const table = page.getByRole("table", { name: "Forces per part of ahmed-25-coarse" });
  const total = table.getByRole("row", { name: /^Model total / });
  await expect(total).toHaveAccessibleName(/^Model total 30\.59 100\s% /);
  await page.getByRole("checkbox", { name: /^Double it for the whole car/ }).uncheck();
  await expect(total).toHaveAccessibleName(/^Model total 15\.3 100\s% 21\.9 100\s% /);
  await expect(card(page).getByRole("note")).toContainText("Its mesh has a symmetry plane");
});
