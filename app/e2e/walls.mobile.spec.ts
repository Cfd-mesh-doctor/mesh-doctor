// SPDX-License-Identifier: GPL-3.0-or-later
// On a phone, a case's wall layers are a card per wall, in the table's order, that fits the screen, with each wall's
// first layer and its estimated y+ (API 1.32).
import { expect, test } from "@playwright/test";
import { mockEngine, pairingLink, wallsDoc } from "./engine";

test("on a phone each wall's layers are a card that fits the screen", async ({ page }) => {
  await mockEngine(page, { walls: { wing: wallsDoc("wing") } });
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).tap();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
  await page.goto("/app/cases/wing");
  const list = page.getByRole("list", { name: "Wall layers of wing" });
  await expect(list.getByRole("listitem")).toHaveCount(4);
  const endplate = list.getByRole("listitem").nth(3);
  await expect(endplate).toContainText("endplate");
  await expect(endplate).toContainText("Mostly missing");
  await expect(endplate).toContainText("1.2 of 3 layers");
  await expect(endplate).toContainText("0.2 mm, 38 % of asked");
  await expect(endplate).toContainText("9,800 faces");
  await expect(list.getByRole("listitem").nth(1)).toContainText("first layer 0.21 mm, y+ about 14, under 30");
  await expect(list.getByRole("listitem").nth(0)).toContainText("first layer 0.58 mm, moving");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
