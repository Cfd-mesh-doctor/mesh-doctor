// SPDX-License-Identifier: GPL-3.0-or-later
// On a phone, a case's domain size is a card per measure, in the table's order, that fits the screen (API 1.34).
import { expect, test } from "@playwright/test";

test("on a phone each measure of the domain is a card that fits the screen", async ({ page }) => {
  await page.goto("/demo/cases/ahmed-25-medium");
  const list = page.getByRole("list", { name: "Domain size of ahmed-25-medium" });
  await expect(list.getByRole("listitem")).toHaveCount(6);
  const blockage = list.getByRole("listitem").first();
  await expect(blockage).toContainText("Blockage");
  await expect(blockage).toContainText("Over");
  await expect(blockage).toContainText(/2\.49\s% · usual: 1\.5\s% or less/);
  await expect(list.getByRole("listitem").last()).toContainText(/^GroundWith the air40\sm\/s · usual: Moving with the air$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
