// SPDX-License-Identifier: GPL-3.0-or-later
// A case's domain size in a real browser (API 1.34): on the demo's case page, its half Ahmed body against the usual
// limits, its blockage over 1.5 % in its badge and the engine's warning, its room enough, its ground moving with the
// air, and how to read it; the same at the foot of its results page, above its Wall y+; and the demo's 2D pitzDaily,
// which isn't checked.
import { expect, test, type Page } from "@playwright/test";

/** The Domain size card: the section under its heading. */
const card = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Domain size" }) });

test("the demo's case page puts its half Ahmed body against the usual limits", async ({ page }) => {
  await page.goto("/demo/cases/ahmed-25-medium");
  const table = page.getByRole("table", { name: "Domain size of ahmed-25-medium" });
  await expect(table.getByRole("row")).toHaveCount(7);
  await expect(table.getByRole("row", { name: /^Blockage Over 1\.5\s% or less 2\.49\s%$/ })).toBeVisible();
  await expect(table.getByRole("row", { name: /^Room ahead Enough 3\sL or more 3\.83\sL$/ })).toBeVisible();
  await expect(table.getByRole("row", { name: /^Room behind Enough 5\sL or more 7\.62\sL$/ })).toBeVisible();
  await expect(table.getByRole("row", { name: /^Ground With the air Moving with the air 40\sm\/s$/ })).toBeVisible();
  await expect(card(page).getByText("Outside limits", { exact: true })).toBeVisible();
  await expect(card(page).getByText(/^Model length L\s=\s1\.044\sm · frontal area 0\.056\sm², its half · clearance 50\smm$/))
    .toBeVisible();
  await expect(card(page).getByRole("note")).toContainText(/^The model blocks 2\.49\s% of the domain's cross-section/);
  await card(page).getByText("How to read it").click();
  await expect(card(page).getByText(/^L is the model's length along the flow, and the room around it is in model lengths/))
    .toBeVisible();
});

test("the demo's results page has it at its foot, above its Wall y+", async ({ page }) => {
  await page.goto("/demo/results/ahmed-25-coarse");
  const table = page.getByRole("table", { name: "Domain size of ahmed-25-coarse" });
  await expect(table.getByRole("row", { name: /^Blockage Over / })).toBeVisible();
  await expect(card(page).getByText("Outside limits", { exact: true })).toBeVisible();
  const yplus = page.getByRole("table", { name: "Wall y+ of ahmed-25-coarse" });
  await expect(yplus).toBeVisible();
  const [domainTop, yplusTop] = await Promise.all([table, yplus].map(async (t) => (await t.boundingBox())!.y));
  expect(domainTop).toBeLessThan(yplusTop!);
});

test("the demo's pitzDaily is 2D: its box isn't checked", async ({ page }) => {
  await page.goto("/demo/cases/pitzDaily");
  await expect(card(page).getByText("A 2D or axisymmetric case (an empty or wedge patch): its box isn't checked here."))
    .toBeVisible();
  await expect(card(page).getByText("Not checked", { exact: true })).toBeVisible();
  await expect(card(page).getByRole("table")).toHaveCount(0);
});
