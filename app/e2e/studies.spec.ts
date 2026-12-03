// SPDX-License-Identifier: GPL-3.0-or-later
// The Studies screens in a real browser: the demo's study of the wheel and front wing's ride height, recorded from a
// real one, from the sidebar to its page, its peak at the template's lowest clearance and its table saved as a file;
// one of its cases' results, recorded from the study's own runs, step to the case beside it, open its run and lead back
// to the study; Start a study gives the command that starts one. With your own engine, a study from the sidebar to its page: where it is, its curves of ClA and CdA
// against the setting with the highest ClA ringed, a case's numbers on pointing at it, another force group's curves,
// its cases, and its table for a lap simulation saved as a file; and a study's case, whose run's page says so, steps to
// the case beside it and leads back to the study.
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { studyDoc } from "../src/test/studies";
import { mockEngine, pairingLink, run } from "./engine";

/** Pairs with the pretend engine. */
async function pair(page: Page) {
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
}

test("the demo's study: its page, its peak at the template's lowest clearance, its table, and its cases", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("complementary").getByRole("link", { name: "Studies" }).click();
  await expect(page).toHaveURL(/\/demo\/studies$/);
  await expect(page.getByRole("row", { name: /ride-height/ })).toContainText("5 of 5");
  await page.getByRole("link", { name: "ride-height", exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/studies\/ride-height$/);
  await expect(page.getByText("5 of 5 solved", { exact: false })).toBeVisible();
  await expect(page.getByRole("img", { name: /^ClA of forcesTotal against ground clearance/ })).toBeVisible();
  await expect(page.getByText(/That is the lowest value solved and the lowest the template makes/)).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Table (CSV)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("ride-height.csv");
  expect(await readFile(await file.path(), "utf-8")).toMatch(/^clearance_mm,[^\n]*,case\n20,[^\n]*,ride-height-1\n/);

  // its cases' own results and runs, recorded from the study's: a case's results, the case beside it, its run, and
  // back to the study
  await page.getByRole("link", { name: "Results of ride-height-2" }).click();
  await expect(page).toHaveURL(/\/demo\/results\/ride-height-2$/);
  await expect(page.getByRole("heading", { level: 1, name: "ride-height-2" })).toBeVisible();
  await expect(page.getByText("Averaged over the judge's window: after iteration 1,600, up to 2,000 (400 values)"))
    .toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("img", { name: "Downforce of forcesTotal over the run, in N" })).toBeVisible();
  const study = page.getByRole("navigation", { name: "Its study, ride-height" });
  await expect(study).toContainText(/Case 2 of 5 of the study ride-height, at ground clearance 30\smm/);
  await study.getByRole("link", { name: /^Higher ground clearance: ride-height-3, 40\smm$/ }).click();
  await expect(page).toHaveURL(/\/demo\/results\/ride-height-3$/);
  await expect(study).toContainText(/Case 3 of 5 of the study ride-height, at ground clearance 40\smm/);
  await page.getByRole("link", { name: "Its run", exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/solve\/ride-height-3$/);
  await expect(page.getByText("Solved 0 → 2,000, on 6 processes.")).toBeVisible();
  await study.getByRole("link", { name: "ride-height", exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/studies\/ride-height$/);

  await page.getByRole("complementary").getByRole("link", { name: "Studies" }).click();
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

test("a study's case says so on its run's page, steps to the case beside it, and leads to the study", async ({ page }) => {
  const solved = (name: string) => run(name, { state: "done", step: "done", iteration: 2000, end: 2000, written: 2000,
    nProcs: 4, stretches: [{ from: 0, to: 2000 }], finished: new Date().toISOString() });
  await mockEngine(page, { studies: [studyDoc()], runs: [solved("rh-2"), solved("rh-3")], noJobs: true,
    kinds: ["repair", "solve", "study"] });
  await pair(page);
  await page.goto("/app/solve/rh-2");
  const study = page.getByRole("navigation", { name: "Its study, rh" });
  await expect(study).toContainText(/Case 2 of 5 of the study rh, at ground clearance 40\smm/);
  await study.getByRole("link", { name: /^Higher ground clearance: rh-3, 50\smm$/ }).click();
  await expect(page).toHaveURL(/\/app\/solve\/rh-3$/);
  await expect(page.getByRole("heading", { level: 1, name: "rh-3" })).toBeVisible();
  await expect(study).toContainText(/Case 3 of 5 of the study rh, at ground clearance 50\smm/);
  await study.getByRole("link", { name: "rh", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/studies\/rh$/);
});
