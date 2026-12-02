// SPDX-License-Identifier: GPL-3.0-or-later
// A case's wall layers on its own page in a real browser (API 1.29): the demo's, each wall's layers beside what it
// asked for; with your own engine, a wall whose layers are mostly missing and one with fewer than asked, each said in
// words and in the card's badge, with the engine's warnings; and from an older engine, a line asking to update it.
// Before a first solve, Solve…'s note names the wall missing its layers, and leads to them on its case's page.
import { expect, test, type Page } from "@playwright/test";
import { mockEngine, pairingLink, wallsDoc } from "./engine";

/** Pairs with the pretend engine. */
async function pair(page: Page) {
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
}

/** The Wall layers card: the section under its heading. */
const card = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Wall layers" }) });

test("the demo's case page shows each wall's layers beside what it asked for", async ({ page }) => {
  await page.goto("/demo/cases/ahmed-25-medium");
  const table = page.getByRole("table", { name: "Wall layers of ahmed-25-medium" });
  await expect(table).toBeVisible();
  await expect(table.getByRole("row", { name: /^ground Grew 3 3 / })).toBeVisible();
  await expect(table.getByRole("row", { name: /^ahmed Grew 4\.7\d 5 / })).toBeVisible();
  await expect(card(page).getByText("All grew", { exact: true })).toBeVisible();
  await expect(card(page).getByText(/^Asked for: each layer 1\.\d+ times as thick as the one under it; /)).toBeVisible();
  await expect(card(page).getByRole("note")).toHaveCount(0); // nothing to warn of
});

test("with your own engine, a wall missing its layers and one with fewer are said, and an older engine asks to update", async ({ page }) => {
  await mockEngine(page, { walls: { wing: wallsDoc("wing") } });
  await pair(page);
  await page.goto("/app/cases/wing");
  const table = page.getByRole("table", { name: "Wall layers of wing" });
  await expect(table.getByRole("row", { name: /^endplate Mostly missing 1\.2 3 0\.2 38 / })).toBeVisible();
  await expect(table.getByRole("row", { name: /^flap Thin 2\.4 3 0\.48 72\.3 / })).toBeVisible();
  await expect(card(page).getByText("1 of 4 missing", { exact: true })).toBeVisible();
  await expect(card(page).getByText(/^4 walls · 84\.8\u00a0% of the thickness asked for · From log\.snappyHexMesh, 2 hours ago/))
    .toBeVisible();
  const note = card(page).getByRole("note");
  await expect(note.getByRole("listitem")).toHaveText([/^Most of endplate's layers are missing: /, /^Some of flap's faces /]);
  await expect(card(page).getByText("Asked for: each layer 1.2 times as thick as the one under it; the outermost 0.4 of the "
    + "cell size; none where all of them would be under 0.1 of the cell size.")).toBeVisible();

  await page.goto("/app/cases/motorBike");
  await expect(card(page).getByText("Your engine is older than wall layers (API 1.29): update Mesh Doctor to see them here."))
    .toBeVisible();
});

test("Solve… of a case missing its layers names the wall, and leads to its case's page, which scrolls to them", async ({ page }) => {
  await mockEngine(page, { made: { "wheel-wing": { template: "wheel-wing" } }, runs: [], noJobs: true,
    walls: { "wheel-wing": wallsDoc("wheel-wing") } });
  await pair(page);
  await page.goto("/app/solve");
  await page.getByRole("table", { name: "Runs" }).getByRole("button", { name: "Solve wheel-wing…" }).click();
  const dialog = page.getByRole("dialog", { name: "Solve wheel-wing" });
  await expect(dialog.getByText(/^Its wall layers are missing on endplate \(1\.2 of 3 grew\): /)).toBeVisible();
  await dialog.getByRole("link", { name: "Its case's page" }).click();
  await expect(page).toHaveURL(/\/app\/cases\/wheel-wing#walls$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Wall layers" })).toBeInViewport();
});
