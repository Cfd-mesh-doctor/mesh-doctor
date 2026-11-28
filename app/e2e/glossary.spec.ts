// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "@playwright/test";

test("the glossary: from the footer, its twelve words, and its link to How it works stays on the site", async ({ page }) => {
  const sent: string[] = [];
  const origins = new Set<string>();
  page.on("request", (r) => {
    origins.add(new URL(r.url()).origin);
    if (r.method() !== "GET") sent.push(`${r.method()} ${r.url()}`);
  });
  await page.goto("/");
  await page.getByRole("navigation", { name: "Footer" }).getByRole("link", { name: "Glossary" }).click();
  await expect(page).toHaveURL(/\/glossary$/);
  await expect(page.getByRole("heading", { level: 1, name: "Glossary" })).toBeVisible();
  await expect(page).toHaveTitle("Glossary · Mesh Doctor");
  await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveCount(12);

  await page.getByRole("region", { name: "The judge's verdict" }).getByRole("link", { name: "How it works" }).click();
  await expect(page).toHaveURL(/\/how-it-works$/);
  expect([...origins]).toEqual(["http://localhost:4173"]);
  expect(sent).toEqual([]);
});

test("a word in a repair's report opens its entry in a new tab, in sight, and the report stays", async ({ page }) => {
  await page.goto("/report?sample=ahmed35-medium-fix");
  const word = page.getByRole("main").getByRole("link", { name: "non-orthogonality", exact: true });
  await expect(word).toHaveCount(1);
  const [tab] = await Promise.all([page.waitForEvent("popup"), word.click()]);
  await expect(tab).toHaveURL(/\/glossary#non-orthogonality$/);
  await expect(tab.getByRole("heading", { level: 2, name: "Non-orthogonality" })).toBeInViewport();
  await expect(page).toHaveURL(/\/report\?sample=ahmed35-medium-fix$/);
});
