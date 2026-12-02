// SPDX-License-Identifier: GPL-3.0-or-later
// On a phone, a case's forces per part are a card per part, then the model's total, that fit the screen: each part's
// drag and lift with its share as a bar, its CdA, ClA and friction, and its walls under Its walls (API 1.33); its
// grouping dialog's fields one above the other, in the screen.
import { expect, test } from "@playwright/test";

test("on a phone each part's forces are a card that fits the screen, with its walls under Its walls", async ({ page }) => {
  await page.goto("/demo/cases/ahmed-25-coarse#parts");
  const list = page.getByRole("list", { name: "Forces per part of ahmed-25-coarse" });
  const cards = list.locator(":scope > li");
  await expect(cards).toHaveCount(2);
  const ahmed = cards.nth(0);
  await expect(ahmed).toContainText("ahmed");
  await expect(ahmed).toContainText(/Drag\s*30\.59\sN\s*100\s%/);
  await expect(ahmed).toContainText(/Lift\s*43\.79\sN\s*100\s%/);
  await expect(ahmed).toContainText("CdA 0.03174 m² · ClA 0.04543 m² · friction 16.3");
  await ahmed.getByText("Its walls", { exact: true }).tap();
  await expect(ahmed.getByRole("list", { name: "Walls of ahmed" })).toContainText(/ahmed drag 30\.59\sN · lift 43\.79\sN/);
  await expect(cards.nth(1)).toContainText("Model total");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("on a phone the grouping dialog's fields stand one above the other, in the screen", async ({ page }) => {
  await page.goto("/demo/cases/ahmed-25-coarse#parts");
  await page.getByRole("button", { name: "Group its walls…" }).tap();
  const dialog = page.getByRole("dialog", { name: "Parts of ahmed-25-coarse" });
  await expect(dialog).toBeVisible();
  const name = (await dialog.getByLabel("Name of part 1").boundingBox())!;
  const patterns = (await dialog.getByLabel("Walls or patterns of part 1").boundingBox())!;
  expect(patterns.y).toBeGreaterThan(name.y + name.height);
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
