// SPDX-License-Identifier: GPL-3.0-or-later
// The Studies screens in a real browser: the demo's, which has none, says what a study is and gives the command that
// starts one; with your own engine, a study from the sidebar to its page: where it is, its curves of ClA and CdA
// against the setting with the highest ClA ringed, a case's numbers on pointing at it, another force group's curves,
// its cases, and its table for a lap simulation saved as a file.
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { studyDoc } from "../src/test/studies";
import { mockEngine, pairingLink } from "./engine";

/** Pairs with the pretend engine. */
async function pair(page: Page) {
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
}

test("the demo has no studies: it says what one is, and gives the command that starts one", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("complementary").getByRole("link", { name: "Studies" }).click();
  await expect(page).toHaveURL(/\/demo\/studies$/);
  await expect(page.getByRole("heading", { level: 1, name: "Studies" })).toBeVisible();
  await expect(page.getByText("No studies yet")).toBeVisible();
  await page.getByRole("button", { name: "Start a study…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Its values, in mm").fill("30, 50, 70");
  await expect(dialog.getByText("3 values, 30 to 70 mm, solved in this order", { exact: false })).toBeVisible();
  await expect(dialog.getByText(
    "meshdoctor study wheel-wing-clearance --template wheel-wing --vary clearance --values 30,50,70")).toBeVisible();
});

test("with your own engine, a study's page draws its curves, gives a case's numbers and saves its table", async ({ page }) => {
  await mockEngine(page, { studies: [studyDoc()], kinds: ["repair", "solve", "study"] });
  await pair(page);
  await page.getByRole("complementary").getByRole("link", { name: "Studies" }).click();
  await expect(page.getByRole("row", { name: /rh/ })).toContainText("3 of 5");
  await page.getByRole("link", { name: "rh", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/studies\/rh$/);
  await expect(page.getByText("3 of 5 solved", { exact: false })).toBeVisible();

  const cla = page.getByRole("img", { name: /^ClA of total against ground clearance/ });
  await expect(cla).toBeVisible();
  await expect(page.getByText(/^The whole model's ClA is highest at 50\smm/)).toBeVisible();
  await cla.locator("rect[data-point='0']").hover();
  await expect(page.getByText(/rh-1: ground clearance 30\smm, ClA 0\.03\sm²\s±\s0\.0004/)).toBeVisible();

  await page.getByRole("radio", { name: "wing" }).click();
  await expect(page.getByRole("img", { name: /^ClA of wing against ground clearance/ })).toBeVisible();
  await expect(page.getByText(/^wing's ClA is highest at 40\smm/)).toBeVisible();

  await expect(page.getByRole("row", { name: /rh-3/ })).toContainText("Solved");
  await expect(page.getByRole("link", { name: "Results of rh-3" })).toHaveAttribute("href", "/app/results/rh-3");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Table (CSV)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("rh.csv");
  expect(await readFile(await file.path(), "utf-8")).toMatch(/^clearance_mm,ClA_m2,CdA_m2\n30,0\.03,0\.015\n/);
});
