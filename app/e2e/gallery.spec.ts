// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "@playwright/test";

test("the gallery: from the landing page, every picture loads from the site itself, and nothing is sent", async ({ page }) => {
  const sent: string[] = [];
  const origins = new Set<string>();
  page.on("request", (r) => {
    origins.add(new URL(r.url()).origin);
    if (r.method() !== "GET") sent.push(`${r.method()} ${r.url()}`);
  });
  await page.goto("/");
  await page.getByRole("link", { name: "The pictures it makes" }).click();
  await expect(page).toHaveURL(/\/gallery$/);
  await expect(page.getByRole("heading", { level: 1, name: "Gallery" })).toBeVisible();
  await expect(page).toHaveTitle("Gallery · Mesh Doctor");

  const pictures = page.getByRole("main").getByRole("img");
  await expect(pictures).toHaveCount(8);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate((i: HTMLImageElement) => (i.complete ? i.naturalWidth : 0))).toBeGreaterThan(0);
    // Laid out at the picture's own shape (width and height attributes), so nothing jumps while it loads.
    const box = await picture.boundingBox();
    const [w, h] = await picture.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]);
    expect(Math.abs((box?.width ?? 0) / (box?.height ?? 1) - (w ?? 1) / (h ?? 1))).toBeLessThan(0.02);
  }
  await expect(page.getByRole("link", { name: "Speed on the centreline" })).toHaveAttribute("target", "_blank");
  expect([...origins]).toEqual(["http://localhost:4173"]);
  expect(sent).toEqual([]);
});

test("the gallery in the dark theme: each render and chart as its dark twin, the screenshot as it is", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("md-theme", "dark"));
  await page.goto("/gallery");
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  const pictures = page.getByRole("main").getByRole("img");
  await expect(pictures).toHaveCount(8);
  const twins: boolean[] = [];
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate((i: HTMLImageElement) => (i.complete ? i.naturalWidth : 0))).toBeGreaterThan(0);
    twins.push(/\.dark[-.]/.test((await picture.getAttribute("src")) ?? ""));
  }
  expect(twins).toEqual([true, true, true, true, true, true, true, false]);
  // A chart's twin is drawn on the renders' dark grey, as the page around it is dark.
  const chart = page.getByRole("img", { name: "Residuals", exact: true });
  const corner = await chart.evaluate((img: HTMLImageElement) => {
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    return [...g.getImageData(2, 2, 1, 1).data.slice(0, 3)];
  });
  expect(corner).toEqual([0x21, 0x24, 0x29]);
});
