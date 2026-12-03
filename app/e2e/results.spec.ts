// SPDX-License-Identifier: GPL-3.0-or-later
// The Results screen in a real browser: the demo's recorded case from the sidebar, the list's order, its headline
// numbers, its force charts and its own page, which says the demo can't average over another window; with your own
// engine, the cases' results asked for with the pairing key, newest first, and another window averaged, kept in the
// address and undone with Back, and one asked for from the charts, by a key and by dragging an edge of the window;
// a chart of several force groups names each line at its end, the names apart where two lines end close; and a case's
// numbers go two by two on a phone, one too wide for half the row with a reader's own text spacing taking it to itself.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { KEY, mockEngine, pairingLink, resultsDoc } from "./engine";
import { TEXT_SPACING } from "./text";

/** Pairs with the pretend engine. */
async function pair(page: Page) {
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
}

test("the demo's results: the sidebar opens them, its case's page has its numbers, and no other window", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("complementary").getByRole("link", { name: "Results" }).click();
  await expect(page).toHaveURL(/\/demo\/results$/);
  await expect(page.getByRole("heading", { level: 1, name: "Results" })).toBeVisible();
  const row = page.getByRole("row", { name: /ahmed-25-coarse/ });
  await expect(row).toContainText("Steady · iterations 0 to 2,000 · 0.48 M cells · a half model, doubled");
  await expect(row).toContainText("0.03344"); // its CdA, a half model's doubled for the whole car
  await expect(row).toContainText("24.6 %"); // its aero balance: the share of its lift on the front axle
  await expect(row).toContainText("Not converged");
  // the least drag first, kept in the address: the medium mesh's; then the newest first again
  const sort = page.getByRole("combobox", { name: "Sort" });
  await sort.selectOption("Least drag first");
  await expect(page).toHaveURL(/\/demo\/results\?sort=drag$/);
  await expect(page.getByRole("row").nth(1)).toContainText("ahmed-25-medium");
  await sort.selectOption("Newest first");
  await expect(page).toHaveURL(/\/demo\/results$/);
  await expect(page.getByRole("row").nth(1)).toContainText("ahmed-25-coarse");

  await row.getByRole("link", { name: "ahmed-25-coarse", exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/results\/ahmed-25-coarse$/);
  await expect(page.getByRole("heading", { level: 1, name: "ahmed-25-coarse" })).toBeVisible();
  await expect(page.getByText("Averaged over the judge's window: after iteration 1,600, up to 2,000 (400 values)")).toBeVisible();
  // half a model: doubled for the whole, as its line says instead of the engine's warning of its symmetry plane
  await expect(page.getByRole("checkbox", { name: /^Double it for the whole car/ })).toBeChecked();
  await expect(page.getByText("0.03344 m²")).toBeVisible();
  await expect(page.getByRole("table", { name: "The whole car's lift, drag and drag power at each speed" })).toBeVisible();
  // its forces over the run, of forcesTotal, the group its aero balance is of, with its share on the front axle
  await expect(page.getByRole("img", { name: "Drag of forcesTotal over the run, in N" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Lift of forcesTotal over the run, in N" })).toBeVisible();
  await expect(page.getByRole("img", { name: "The share of forcesTotal's lift on the front axle over the run, in %" })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Start of the averaged part" }).first()).toHaveAttribute("aria-valuenow", "1600");
  // the total ticked too: both groups' running means on one chart, each in its colour, forcesTotal's share alone
  const total = page.getByRole("checkbox", { name: "forceCoeffs (total)" });
  await total.check();
  await expect(page.getByRole("img", { name: "Drag of forceCoeffs and forcesTotal over the run, in N" })).toBeVisible();
  await expect(page.getByRole("img", { name: "The share on the front axle of the lift of forcesTotal over the run, in %" }))
    .toBeVisible();
  await total.uncheck();
  await expect(page.getByRole("img", { name: "Drag of forcesTotal over the run, in N" })).toBeVisible();

  await page.getByLabel("From (iteration)").fill("1000");
  await page.getByRole("button", { name: "Average" }).click();
  await expect(page).toHaveURL(/\/demo\/results\/ahmed-25-coarse\?from=1000$/);
  await expect(page.getByText("Not in the demo")).toBeVisible();
  await page.getByRole("button", { name: "The judge's window" }).click();
  await expect(page).toHaveURL(/\/demo\/results\/ahmed-25-coarse$/);
  await expect(page.getByText("0.03344 m²")).toBeVisible();
});

test("with your own engine, the results come with the key, and another window is averaged and undone with Back", async ({ page }) => {
  const older = new Date(Date.now() - 7_200_000).toISOString();
  const engine = await mockEngine(page, { caseResults: [resultsDoc("wing"), resultsDoc("motorBike", { updated: older })] });
  await pair(page);
  await page.getByRole("complementary").getByRole("link", { name: "Results" }).click();
  const rows = page.getByRole("row");
  await expect(rows.nth(1)).toContainText("wing");
  await expect(rows.nth(2)).toContainText("motorBike");
  await expect(rows.nth(1)).toContainText("Converged");

  await page.getByRole("link", { name: "wing", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/results\/wing$/);
  await page.getByLabel("From (iteration)").fill("1000");
  await page.getByLabel("From (iteration)").press("Enter");
  await expect(page).toHaveURL(/\/app\/results\/wing\?from=1000$/);
  await expect(page.getByText("Averaged over the window asked for: after iteration 1,000, up to 2,000 (1,000 values)")).toBeVisible();
  await expect(page.getByText("20 N", { exact: true })).toBeVisible();
  const asked = engine.requests.filter((r) => new URL(r.url()).pathname.startsWith("/api/v1/results") && r.method() === "GET");
  expect(asked.map((r) => new URL(r.url()).search)).toContain("?from=1000");
  expect(asked.every((r) => r.headers()["x-md-key"] === KEY)).toBe(true);

  await page.goBack();
  await expect(page).toHaveURL(/\/app\/results\/wing$/);
  await expect(page.getByText("Averaged over the judge's window: after iteration 1,600, up to 2,000 (400 values)")).toBeVisible();
  await expect(page.getByLabel("From (iteration)")).toHaveValue("");

  // from the charts: Shift and an arrow move the window's start a tenth of the run earlier, letting go asks for it
  const start = page.getByRole("slider", { name: "Start of the averaged part" }).first();
  await expect(start).toHaveAttribute("aria-valuenow", "1600");
  await start.focus();
  await start.press("Shift+ArrowLeft");
  await expect(page).toHaveURL(/\/app\/results\/wing\?from=1400$/);
  await expect(page.getByText("Averaged over the window asked for: after iteration 1,400, up to 2,000 (600 values)")).toBeVisible();
  // and its end dragged left, to an iteration of the history's, every 10th
  const end = page.getByRole("slider", { name: "End of the averaged part" }).first();
  await end.scrollIntoViewIfNeeded();
  const box = (await end.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page).toHaveURL(/\/app\/results\/wing\?from=1400&to=1\d\d0$/);
  await expect(page.getByText(/Averaged over the window asked for: after iteration 1,400, up to 1,\d\d0/)).toBeVisible();
  await expect(page.getByLabel("To (iteration)")).toHaveValue(/^1\d\d0$/);
});

/** The space between the first symbol named `name` on the page and the word after it, in px: the label of a row of
 *  items (a tile's, a number's on the Overview) is one item, so its space isn't dropped at an item's start. */
async function spaceAfter(page: Page, name: string): Promise<number> {
  return page.evaluate((n) => {
    const sym = [...document.querySelectorAll(".sym")].find((e) => e.textContent === n)!;
    const range = document.createRange();
    range.setStart(sym.nextSibling!, 1);
    range.setEnd(sym.nextSibling!, 2);
    return range.getBoundingClientRect().left - sym.getBoundingClientRect().right;
  }, name);
}

/** A chart's line names (LineChart's endLabels): each one's text and box, top to bottom. */
async function endNames(chart: Locator) {
  const names = chart.locator("[data-end-label] text");
  const out: { name: string; box: { x: number; y: number; width: number; height: number } }[] = [];
  for (const n of await names.all()) out.push({ name: (await n.textContent()) ?? "", box: (await n.boundingBox())! });
  return out.sort((a, b) => a.box.y - b.box.y);
}

// The demo's ride-height-2 has three force groups, whose drag lines (the total's and the wheel's) end about 1 N apart:
// on a laptop, a phone, and a phone with the browser's text at 24 px, each chart of the three names each line at its
// end, inside the chart and apart, or, where they'd squeeze its plot, leaves them to the key.
for (const [width, size] of [[1280, 16], [390, 16], [390, 24]] as const) {
  test(`a chart of several force groups names each line at its end, inside the chart and apart, at ${width} px with the text at ${size} px`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium" && size !== 16, "the text size setting is set through Chrome's own protocol");
    if (size !== 16) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: size, fixed: Math.round((size * 13) / 16) } });
    }
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/demo/results/ride-height-2");
    await page.getByRole("checkbox", { name: "forcesWheel" }).check();
    await page.getByRole("checkbox", { name: "forcesWing" }).check();
    for (const what of ["Drag", "Downforce"]) {
      const chart = page.getByRole("img", { name: `${what} of forcesTotal, forcesWheel and forcesWing over the run, in N` });
      await expect(chart).toBeVisible();
      const names = await endNames(chart);
      if (width === 390 && names.length === 0) continue; // the key alone, where they'd squeeze the plot
      expect(names.map((n) => n.name).sort()).toEqual(["forcesTotal", "forcesWheel", "forcesWing"]);
      const svg = (await chart.boundingBox())!;
      for (const { name, box } of names) {
        expect(box.x + box.width, `${what}: ${name} inside the chart`).toBeLessThanOrEqual(svg.x + svg.width + 0.5);
        expect(box.y, `${what}: ${name} inside the chart`).toBeGreaterThanOrEqual(svg.y - 0.5);
        expect(box.y + box.height, `${what}: ${name} inside the chart`).toBeLessThanOrEqual(svg.y + svg.height + 0.5);
      }
      for (let i = 1; i < names.length; i++) {
        expect(names[i]!.box.y, `${what}: ${names[i]!.name} clear of ${names[i - 1]!.name}`)
          .toBeGreaterThanOrEqual(names[i - 1]!.box.y + names[i - 1]!.box.height - 0.5);
      }
      // in the order their lines end: the total's drag highest, then the wheel's; the wing's downforce highest
      expect(names[0]!.name).toBe(what === "Drag" ? "forcesTotal" : "forcesWing");
      if (what === "Drag") expect(names[1]!.name).toBe("forcesWheel");
    }
    // at 1280 px there's room on both charts, which a phone may give the key alone
    if (width === 1280) {
      await expect(page.locator("[data-end-label]")).toHaveCount(6);
    }
  });
}

// A case's four numbers sit two by two on a phone, a half of the row each. With a reader's own text spacing (WCAG
// 1.4.12) its ClA and CdA, "0.03333 m²" and "0.03344 m²", are too wide for half a 390 px row: each takes the row to
// itself, rather than running out of its tile (4 px, as they did), and the other two still share theirs evenly.
test("a case's numbers go two by two on a phone, and with a reader's own text spacing one too wide for half the row takes it to itself", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/demo/results/ahmed-25-coarse");
  const tiles = page.getByText("0.03333 m²", { exact: true }).first().locator("xpath=ancestor::section[1]/../section");
  await expect(tiles).toHaveCount(4);
  const boxes = () => tiles.evaluateAll((els) => els.map((el) => {
    const r = el.getBoundingClientRect();
    return { y: Math.round(r.y), width: r.width };
  }));
  // how far each tile's number runs out of the box it's laid out in, in px
  const runs = () => tiles.evaluateAll((els) => els.map((el) => {
    const box = el.querySelector("div.tabular-nums")!;
    const range = document.createRange();
    range.selectNodeContents(box);
    return Math.round(range.getBoundingClientRect().right - box.getBoundingClientRect().right);
  }));
  const [a, b, c, d] = await boxes();
  expect([a!.y === b!.y, c!.y === d!.y, c!.y > a!.y], "two by two").toEqual([true, true, true]);
  for (const t of [b, c, d]) expect(Math.abs(t!.width - a!.width), "each a half").toBeLessThanOrEqual(1);
  expect(Math.max(...(await runs()))).toBeLessThanOrEqual(0);
  await page.addStyleTag({ content: TEXT_SPACING });
  const [a2, b2, c2, d2] = await boxes();
  expect([a2!.y < b2!.y, b2!.y < c2!.y, c2!.y === d2!.y], "ClA, then CdA, each a row to itself, then the other two")
    .toEqual([true, true, true]);
  expect(Math.abs(a2!.width - b2!.width)).toBeLessThanOrEqual(1);
  expect(a2!.width, "the whole row").toBeGreaterThan(2 * c2!.width);
  expect(Math.abs(c2!.width - d2!.width), "the other two evenly").toBeLessThanOrEqual(1);
  expect(Math.max(...(await runs())), "no number runs out of its tile").toBeLessThanOrEqual(0);
});

test("ClA can't be read as CIA: the force coefficients' symbols are in the mono font, whose l has a tail", async ({ page }) => {
  await page.goto("/demo/results/ahmed-25-coarse");
  await expect(page.getByRole("heading", { level: 1, name: "ahmed-25-coarse" })).toBeVisible();
  // the numbers it leads with, its half model's line and its coefficients, each symbol in the mono font, whole
  await expect(page.getByText("ClA (lift)", { exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "ClA (m²)" })).toBeVisible();
  const syms = page.locator(".sym");
  expect(await syms.evaluateAll((els) => [...new Set(els.map((e) => e.textContent))].sort()))
    .toEqual(["Cd", "CdA", "Cl", "ClA", "ClA/CdA"]);
  expect(await syms.evaluateAll((els) => [...new Set(els.map((e) => {
    const s = getComputedStyle(e);
    return `${s.fontFamily.split(",")[0]} ${s.whiteSpace}`;
  }))])).toEqual(['"JetBrains Mono Variable" nowrap']);
  expect(await page.evaluate(() => document.fonts.check('12px "JetBrains Mono Variable"', "ClA"))).toBe(true);
  expect(await spaceAfter(page, "ClA")).toBeGreaterThan(2); // "ClA (lift)", its tile's label

  // the Overview's newest results, as the results page leads with them
  await page.goto("/demo");
  await expect(page.getByRole("region", { name: "Newest results" }).getByText("ClA (lift)", { exact: true })).toBeVisible();
  expect(await spaceAfter(page, "ClA")).toBeGreaterThan(2);
});
