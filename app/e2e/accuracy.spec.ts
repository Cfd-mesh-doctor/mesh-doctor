// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "@playwright/test";

test("the accuracy check: from the footer, its chart reads out each case, and nothing is sent", async ({ page }) => {
  const sent: string[] = [];
  const origins = new Set<string>();
  page.on("request", (r) => {
    origins.add(new URL(r.url()).origin);
    if (r.method() !== "GET") sent.push(`${r.method()} ${r.url()}`);
  });
  await page.goto("/");
  await page.getByRole("navigation", { name: "Footer" }).getByRole("link", { name: "Accuracy check" }).click();
  await expect(page).toHaveURL(/\/accuracy$/);
  await expect(page.getByRole("heading", { level: 1, name: "Accuracy check" })).toBeVisible();
  await expect(page).toHaveTitle("Accuracy check · Mesh Doctor");

  // Each dot sits at its Cd: the 35° run (0.408) far right of the 25° ones (0.280 to 0.299).
  await expect(page.getByRole("img", { name: /^Drag coefficient of each case/ })).toBeVisible();
  const dots = await page.locator("svg[role=img] circle").evaluateAll((cs) => cs.map((c) => Number(c.getAttribute("cx"))));
  expect(dots).toHaveLength(4);
  const [coarse = 0, medium = 0, fine = 0, steep = 0] = dots;
  expect(medium).toBeCloseTo(fine, 5);
  expect(coarse).toBeGreaterThan(medium);
  expect(steep - coarse).toBeGreaterThan(5 * (coarse - medium));

  await page.locator('[data-row="3"]').hover();
  await expect(page.getByText(/Steady RANS keeps the flow on the slant here/)).toBeVisible();
  await page.locator('[data-row="1"]').hover();
  await expect(page.getByText(/Cd 0\.280 against 0\.285 in the wind tunnel, −1\.7\s%/)).toBeVisible();
  await expect(page.getByRole("table", { name: "Results of the accuracy check" }).getByRole("row")).toHaveCount(5);
  expect([...origins]).toEqual(["http://localhost:4173"]);
  expect(sent).toEqual([]);
});

// Each case's label wraps rather than being cut off, and its row grows to keep it clear of its track: on a 320 px
// phone, on a phone with the browser's text at 150 %, and on a laptop with it at 200 %. Here and on a solve run's page.
test("the chart's labels wrap rather than being cut off, and keep clear of their tracks, however narrow or large", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the text size setting is set through Chrome's own protocol");
  test.setTimeout(60_000);
  const cdp = await page.context().newCDPSession(page);
  const found: string[] = [];
  for (const [width, size] of [[320, 16], [390, 24], [1280, 32]] as const) {
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: size, fixed: Math.round((size * 13) / 16) } });
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/accuracy", "/demo/solve/ahmed-25-coarse"]) {
      await page.goto(path);
      const chart = page.getByRole("img", { name: /^Drag coefficient of each case/ });
      await chart.waitFor();
      await page.waitForTimeout(300); // the labels measured, and the rows laid out to fit them
      const problems = await chart.evaluate((svg) => {
        const out: string[] = [];
        const top = svg.getBoundingClientRect().top;
        const tracks = [...svg.querySelectorAll("circle")].map((c) => top + Number(c.getAttribute("cy")) - 8); // the tunnel's tick
        const labels = [...svg.parentElement!.querySelectorAll<HTMLElement>(":scope > div")];
        if (labels.length !== tracks.length) return [`${labels.length} labels for ${tracks.length} cases`];
        labels.forEach((label, i) => {
          const name = label.firstElementChild as HTMLElement;
          if (name.scrollWidth > name.clientWidth + 1) out.push(`"${name.textContent}" cut off`);
          const over = label.getBoundingClientRect().bottom - (tracks[i] ?? 0);
          if (over > 0) out.push(`"${name.textContent}" ${Math.round(over)} px over its track`);
        });
        // The axis: no number cut at the chart's sides, none touching the next, and its name clear below them.
        const box = svg.getBoundingClientRect();
        const words = [...svg.querySelectorAll("text")].map((t) => ({ s: t.textContent, r: t.getBoundingClientRect() }));
        const numbers = words.filter((t) => !t.s?.startsWith("drag"));
        const name = words.find((t) => t.s?.startsWith("drag"));
        numbers.forEach((n, k) => {
          if (n.r.left < box.left - 0.5 || n.r.right > box.right + 0.5) out.push(`${n.s} cut at the chart's side`);
          const before = numbers[k - 1];
          if (before && n.r.left < before.r.right + 2) out.push(`${before.s} and ${n.s} touch`);
          if (name && name.r.top < n.r.bottom - 1) out.push(`the axis' name runs into ${n.s}`);
        });
        return out;
      });
      for (const p of problems) found.push(`${width} px at ${size} px, ${path}: ${p}`);
    }
  }
  expect(found).toEqual([]);
});
