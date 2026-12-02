// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Locator, type Page } from "@playwright/test";
import { testReport } from "../src/report/testReport";
import { ENGINE, MATCHING, mockEngine, pairingLink, PLAN, run, transientRun } from "./engine";
import { whollyInSight } from "./sight";
import { lineBreaks } from "./text";

test.describe("in a browser that hasn't seen the tour", () => {
  test.use({ storageState: { cookies: [], origins: [] } }); // the other tests start with the tour seen

  test("on a phone your app's note offering the tour says it stays in the menu, where the sidebar is", async ({ page }) => {
    await mockEngine(page);
    await page.goto(pairingLink());
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
    const note = page.getByRole("note", { name: "Tour" });
    await expect(note).toContainText("It stays in the menu for later.", { useInnerText: true });
    await expect(note).not.toContainText("sidebar", { useInnerText: true });
  });
});

test("on a phone nothing scrolls sideways, and the menu works", async ({ page }) => {
  // every page at three widths, 25 of them: more than test.slow()'s 90 s while the other tests run alongside
  test.setTimeout(180_000);
  // The device's own width (412 px), then a small phone: the Jobs filter once fit the first and not the second.
  // Then the smallest phones (320 px), where the home and pairing pages were once 18-20 px too wide.
  for (const width of [page.viewportSize()?.width ?? 412, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of [
      "/", "/connect", "/install", "/report", "/estimate?cells=31.1", "/how-it-works", "/accuracy", "/gallery", "/docs",
      "/troubleshooting", "/limits", "/safety", "/glossary", "/your-own-case", "/claude-code", "/dashboard-tour", "/architecture", "/demo", "/demo/jobs", "/demo/cases", "/demo/repairs", "/demo/settings", "/demo/estimate?cells=31.1",
      "/demo/repairs/ahmed25-medium-fix/report", "/demo/repairs/ahmed35-medium-fix/report", "/demo/solve/ahmed-25-coarse",
      "/demo/cases/ahmed-25-medium",
    ]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} is wider than a ${width} px screen`).toBeLessThanOrEqual(1);
    }
  }
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Jobs" }).click();
  await expect(page).toHaveURL(/\/demo\/jobs$/);
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("on a phone your own app before its first case doesn't scroll sideways: the set-up lines scroll in their block", async ({ page }) => {
  const engine = await mockEngine(page, { noJobs: true });
  engine.cases = [];
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
  for (const width of [page.viewportSize()?.width ?? 412, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    // Where to start and the empty Cases list each give the First run's set-up lines, longer than a phone is wide.
    for (const [path, part] of [["/app", "Where to start"], ["/app/cases", "No cases found"]] as const) {
      await page.goto(path);
      await expect(page.getByRole("main").getByText(part, { exact: true })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} is wider than a ${width} px screen`).toBeLessThanOrEqual(1);
      const block = page.getByRole("main").locator("pre", { hasText: "cp -r $FOAM_TUTORIALS/" });
      expect(await block.evaluate((el) => el.scrollWidth > el.clientWidth), `${path}: the block scrolls`).toBe(true);
    }
  }
});

test("on a phone your own app's top bar fits down to 320 px, whatever the engine says", async ({ page }) => {
  test.slow(); // six states at five widths, and the engine that isn't running is asked three times
  const engine = await mockEngine(page, { noJobs: true });
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
  const header = page.locator("header").first();
  // Each state, and the short word it says under 400 px; under 360 px the colour theme gives way (it's in Settings
  // too). At 320 px "Connected" once left no room for the theme button, so every screen scrolled sideways.
  const states: [string, string, () => Promise<unknown> | void][] = [
    ["Connected", "Connected", () => {}],
    ["Engine offline", "Offline", () => { engine.down = true; }],
    ["Pair again", "Pair again", () => { engine.down = false; engine.wrongKey = true; }],
    ["Version mismatch", "Mismatch", () => { engine.wrongKey = false; engine.apiVersion = "2.0"; }],
    // Something else answers at the engine's address (its preflight goes on to the pretend engine).
    ["Engine error", "Error", () => {
      engine.apiVersion = "1.0";
      return page.route(`${ENGINE}/api/v1/`, (r) => r.request().method() === "OPTIONS" ? r.fallback() : r.fulfill({
        status: 200, headers: { "Access-Control-Allow-Origin": "http://localhost:4173", "Content-Type": "text/html" },
        body: "<html>another program</html>",
      }));
    }],
    // The engine's first answer has yet to come.
    ["Connecting…", "Waiting…", () => page.route(`${ENGINE}/api/v1/`, () => {})],
  ];
  for (const [label, short, set] of states) {
    await set();
    await page.setViewportSize({ width: 412, height: 800 });
    await page.goto("/app/settings");
    await expect(header.getByRole("link", { name: label, exact: true })).toBeVisible({ timeout: 10_000 });
    for (const width of [412, 400, 375, 360, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(header.getByRole("link", { name: width < 400 ? short : label, exact: true })).toBeVisible();
      await expect(header.getByRole("button", { name: "Colour theme" })).toBeVisible({ visible: width >= 360 });
      expect((await header.getByText("Mesh Doctor").boundingBox())?.height, `${width} px`).toBeLessThan(24);
      // The last button ends inside the bar's margin, the same as the menu button's on the left.
      const room = await header.evaluate((h) => {
        const ends = [...h.querySelectorAll("a, button")].filter((e) => e.getClientRects().length > 0)
          .map((e) => e.getBoundingClientRect().right);
        return h.getBoundingClientRect().left + h.clientWidth - parseFloat(getComputedStyle(h).paddingRight) - Math.max(...ends);
      });
      expect(room, `${label} at ${width} px runs into the top bar's margin`).toBeGreaterThanOrEqual(-0.5);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${label}: Settings is wider than a ${width} px screen`).toBeLessThanOrEqual(1);
    }
  }
});

test("on the smallest phones your own app's screens don't scroll sideways", async ({ page }) => {
  test.slow(); // 7 screens at two widths, each asking the pretend engine: more than the default 30 s alongside others
  await mockEngine(page);
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, part] of [
      ["/app", "Where to start"], ["/app/jobs", "wing-fix"], ["/app/cases", "motorBike"], ["/app/solve", "Ready to solve?"], ["/app/first-run", "Make a coarse Ahmed case"],
      ["/app/estimate?cells=31.1", "Size estimator"], ["/app/settings", "Appearance"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("main").getByText(part).first()).toBeVisible();
      await expect(page.getByText("Asking the engine about its computer…")).toHaveCount(0); // the estimator's answer
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} is wider than a ${width} px screen`).toBeLessThanOrEqual(1);
    }
  }
});

test("on the smallest phones Verify install's answer fits, on the Solve screen and its run's page, its chart within the card", async ({ page }) => {
  const solved = run("verify-install", { state: "done", step: "done", iteration: 2000, written: 2000, nProcs: 6,
    stretches: [{ from: 0, to: 2000 }], finished: new Date().toISOString() });
  await mockEngine(page, { made: { "verify-install": { template: "ahmed-body" } }, runs: [solved], noJobs: true,
    validations: { "verify-install": MATCHING } });
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, title] of [["/app/solve", "Verify install"], ["/app/solve/verify-install", "Against the accuracy check"]] as const) {
      await page.goto(path);
      const card = page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
      const chart = card.getByRole("img", { name: /^Drag coefficient of each case/ });
      await expect(chart).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} is wider than a ${width} px screen`).toBeLessThanOrEqual(1);
      const [c, k] = [await card.boundingBox(), await chart.boundingBox()];
      expect(k!.x + k!.width, `${title}'s chart is wider than its card at ${width} px`).toBeLessThanOrEqual(c!.x + c!.width + 1);
    }
  }
});

test("on the smallest phones a transient run's charts write two times or more on their time axis", async ({ page }) => {
  // its time steps of 20 µs to 0.0005 s, where a step of 0.0005 s left one number on the axis
  const stopped = transientRun("ahmed-coarse-ddes", { state: "stopped", step: "done", iteration: 0.0005, written: 0.0005,
    end: 0.0005, stretches: [{ from: 0, to: 0.0005 }], finished: new Date().toISOString() });
  await mockEngine(page, { made: { "ahmed-coarse": { template: "ahmed-body" }, "ahmed-coarse-ddes": { transientOf: "ahmed-coarse" } },
    runs: [stopped], noJobs: true, kinds: ["repair", "abtest", "abextend", "case", "solve", "tplan"] });
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/app/solve/ahmed-coarse-ddes");
    for (const name of ["Initial residual of p per time step, log scale", "Downforce from body over time"]) {
      const chart = page.getByRole("img", { name });
      await expect(chart).toBeVisible();
      // the axis's numbers, centred under their ticks (its name, centred too, is words)
      const centred = await chart.locator('text[text-anchor="middle"]').allTextContents();
      const times = centred.filter((t) => /^[0-9.]+$/.test(t));
      expect(times.length, `${name} at ${width} px: ${centred.join(" | ")}`).toBeGreaterThanOrEqual(2);
    }
  }
});

test("on the smallest phones a run's transient plan fits, its table scrolling in its own box", async ({ page }) => {
  const solved = run("ahmed-coarse", { state: "done", step: "done", iteration: 300, end: 300, written: 300, nProcs: 6,
    stretches: [{ from: 0, to: 300 }], finished: new Date().toISOString() });
  await mockEngine(page, { made: { "ahmed-coarse": { template: "ahmed-body" } }, runs: [solved], noJobs: true,
    kinds: ["repair", "case", "solve", "tplan"], tplans: { "ahmed-coarse": PLAN } });
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/app/solve/ahmed-coarse");
    const table = page.getByRole("table", { name: "The time step and time of a transient run at each largest Courant number" });
    await expect(table).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `the run's page is wider than a ${width} px screen`).toBeLessThanOrEqual(1);
    const box = await table.locator("xpath=..").boundingBox();
    expect(box!.x + box!.width, `the table's box is wider than a ${width} px screen`).toBeLessThanOrEqual(width + 1);
    expect(await table.locator("xpath=..").evaluate((el) => el.scrollWidth > el.clientWidth), `the table scrolls at ${width} px`)
      .toBe(true);
    const button = await page.getByRole("button", { name: "Plan again" }).boundingBox();
    expect(button!.x + button!.width, `Plan again is cut off at ${width} px`).toBeLessThanOrEqual(width + 1);
  }
});

/** The code on the page (each code element in its main part, but in a block of code) that is plain code in running
 * text, not InlineCode's box, or that one line could hold but is on two, sticks out of its line, or has what's written
 * against it ("(" before it, ")," after it) on another line: what's wrong, and how many it checked. A command split at a
 * line's end ("meshdoctor", then "serve" on the next line) doesn't read as one. */
async function codeOffItsLine(page: Page): Promise<readonly [string[], number]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const range = document.createRange();
    let seen = 0;
    for (const code of document.querySelectorAll("main code")) {
      if (code.closest("pre")) continue; // a block of code
      seen++;
      // Code in running text as InlineCode shows it: a box, with what's written against the code in it. Only code in
      // a part that scrolls sideways on purpose (a table, a command to copy) may be plain.
      const box = code.closest(".code-box");
      if (!box) {
        let scrolls = false;
        for (let up: Element | null = code; up && up !== document.body && !scrolls; up = up.parentElement) {
          scrolls = /auto|scroll/.test(getComputedStyle(up).overflowX);
        }
        if (!scrolls && code.getClientRects().length) out.push(`${code.textContent}: plain code, not InlineCode`);
        continue;
      }
      const parent = box.parentElement!;
      const text = code.firstChild;
      if (!(text instanceof Text) || code.childNodes.length !== 1 || !box.getClientRects().length) continue; // hidden
      // The block its lines are in, and how wide those are.
      let block = parent;
      while (getComputedStyle(block).display.startsWith("inline")) block = block.parentElement!;
      const style = getComputedStyle(block);
      if (/auto|scroll/.test(style.overflowX)) continue; // a block that scrolls sideways on purpose
      const left = block.getBoundingClientRect().left + block.clientLeft + parseFloat(style.paddingLeft);
      const line = block.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      // How wide the box is on one line.
      const probe = box.cloneNode(true) as HTMLElement;
      Object.assign(probe.style, { position: "absolute", visibility: "hidden", whiteSpace: "nowrap", maxWidth: "none" });
      parent.append(probe);
      const width = probe.getBoundingClientRect().width;
      probe.remove();
      // The lines it is on: its characters' tops.
      const tops = new Set<number>();
      for (let i = 0; i < text.length; i++) {
        range.setStart(text, i);
        range.setEnd(text, i + 1);
        const r = range.getBoundingClientRect();
        if (r.height) tops.add(Math.round(r.top));
      }
      const name = code.textContent;
      if (width + 1 < line && tops.size > 1) { // a pixel to spare, for rounding
        out.push(`${name}: on ${tops.size} lines, though one line holds it (${Math.round(width)} of ${Math.round(line)} px)`);
      }
      if (box.getBoundingClientRect().right > left + line + 0.5) out.push(`${name}: sticks out of its line`);
      // What's written against it with no space stays on its line: a "(" left at a line's end reads badly.
      const middle = (t: Text, i: number) => {
        range.setStart(t, i);
        range.setEnd(t, i + 1);
        const r = range.getBoundingClientRect();
        return r.top + r.height / 2;
      };
      const prev = box.previousSibling;
      const next = box.nextSibling;
      if (prev instanceof Text && /\S$/.test(prev.data) && Math.abs(middle(prev, prev.length - 1) - middle(text, 0)) > 6) {
        out.push(`${name}: the ${prev.data.slice(-1)} before it is on another line`);
      }
      if (next instanceof Text && /^\S/.test(next.data) && Math.abs(middle(next, 0) - middle(text, text.length - 1)) > 6) {
        out.push(`${name}: the ${next.data[0]} after it is on another line`);
      }
    }
    return [out, seen] as const;
  });
}

test("on a phone a command or file name in running text stays whole on a line whenever the line can hold it, with what's written against it", async ({ page }) => {
  test.slow(); // every page at three widths
  // Split at a line's end ("meshdoctor", then "serve --port 8766" on the next line), a command doesn't read as one.
  const wrong: string[] = [];
  let checked = 0;
  for (const path of [
    "/", "/connect", "/install", "/report", "/estimate?cells=31.1", "/how-it-works", "/accuracy", "/gallery", "/docs",
    "/troubleshooting", "/limits", "/safety", "/glossary", "/your-own-case", "/claude-code", "/dashboard-tour", "/architecture", "/demo", "/demo/jobs", "/demo/cases", "/demo/repairs", "/demo/settings", "/demo/estimate?cells=31.1",
    "/demo/repairs/ahmed25-medium-fix/report",
  ]) {
    await page.setViewportSize({ width: 412, height: 800 });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    for (const width of [412, 360, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const [found, boxes] = await codeOffItsLine(page);
      checked += boxes;
      wrong.push(...found.map((what) => `${path} at ${width} px: ${what}`));
    }
  }
  expect(wrong).toEqual([]);
  expect(checked, "code checked").toBeGreaterThan(300);
});

// Your own app's pages, where a case's name is in running text: Where to start before anything has run (its first
// case's repair, never the case itself), and the First run's case and the repair of a copy of it. What the command's
// blanks stand for ("<case>,", "<name>).") is on the demo's Overview, which the check above opens.
const firstRunRepair = { name: "ahmed-coarse-fix", source: "ahmed-coarse", finished: "2026-11-24 10:00:00",
  nCells: 480_000, profile: "medium", status: {}, verdict: { improved: ["maxNonOrth"], regressions: [], summary: "" } };
const appPages: [string, string, Parameters<typeof mockEngine>[1], string[]][] = [
  ["Where to start", "/app", { noJobs: true }, ["wing"]],
  ["the First run", "/app/first-run", { noJobs: true, made: { "ahmed-coarse": { template: "ahmed-body" } },
    repairs: [firstRunRepair], runs: [run("ahmed-coarse", { state: "done", step: "done", iteration: 1000, end: 1000,
      written: 1000, stretches: [{ from: 0, to: 1000 }], finished: "2026-11-24T09:00:00Z" })] },
  ["ahmed-coarse", "ahmed-coarse-fix"]],
];
for (const [label, path, opts, codes] of appPages) {
  test(`on a phone a case's name in ${label}'s running text stays whole on a line, with what's written against it`, async ({ page }) => {
    await mockEngine(page, opts);
    await page.goto(pairingLink());
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
    await page.goto(path);
    const main = page.getByRole("main");
    for (const code of codes) await expect(main.locator(".code-box code", { hasText: code }).first()).toBeVisible();
    const wrong: string[] = [];
    for (const width of [412, 360, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const [found, boxes] = await codeOffItsLine(page);
      expect(boxes, `${path} at ${width} px: code checked`).toBeGreaterThanOrEqual(codes.length);
      wrong.push(...found.map((what) => `${path} at ${width} px: ${what}`));
    }
    expect(wrong).toEqual([]);
  });
}

test("on a phone a card's description runs across the card, under its title and what's beside it", async ({ page }) => {
  await mockEngine(page);
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
  await page.setViewportSize({ width: 320, height: 800 });
  // Beside the state badge, Settings' Engine card once had six lines of three words or so.
  for (const [path, title, beside, description] of [
    ["/app/settings", "Engine", "Connected", "Mesh Doctor on this computer."],
    ["/app", "Where to start", "of 6 done", "The whole way through, from a case to its results."],
    ["/app/first-run", "Steps", "of 6 done", "Each starts here, and ticks itself off"],
    ["/app", "Recent jobs", "All jobs", "Jobs of every kind, newest first"],
    ["/app", "Repair runs", "All repairs", "Newest first. The verdict compares"],
    ["/demo/settings", "Engine", "Demo data", "The demo shows data recorded"],
  ] as const) {
    await page.goto(path);
    const card = page.locator("section", { has: page.getByRole("heading", { name: title, exact: true }) });
    const [head, t, b, d] = await Promise.all([
      card.locator("> div").first().evaluate((h) => {
        const cs = getComputedStyle(h);
        const r = h.getBoundingClientRect();
        return { left: r.left + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.paddingRight) };
      }),
      card.getByRole("heading", { name: title, exact: true }).boundingBox(),
      card.getByText(beside).first().boundingBox(),
      card.getByText(description).boundingBox(),
    ]);
    if (!t || !b || !d) throw new Error(`${title}: a part is missing`);
    expect(Math.abs(b.y + b.height / 2 - (t.y + t.height / 2)), `${title}: "${beside}" is beside the title`).toBeLessThan(4);
    expect(d.y, `${title}: the description is under both`).toBeGreaterThanOrEqual(Math.max(t.y + t.height, b.y + b.height) - 1);
    expect(d.width, `${title}: the description has the card's width`).toBeGreaterThanOrEqual(head.right - head.left - 1);
  }
});

test("on a phone Settings' buttons line up on the left when they wrap; on a wider screen Forget this engine is apart", async ({ page }) => {
  await mockEngine(page);
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
  for (const width of [320, 412, 800]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/app/settings");
    const footer = page.getByRole("button", { name: "Forget this engine…" }).locator("..");
    const { left, right, buttons } = await footer.evaluate((f) => {
      const cs = getComputedStyle(f);
      const r = f.getBoundingClientRect();
      return {
        left: r.left + parseFloat(cs.paddingLeft),
        right: r.right - parseFloat(cs.paddingRight),
        buttons: [...f.children].map((b) => {
          const box = b.getBoundingClientRect();
          return { name: (b.textContent ?? "").trim(), left: box.left, right: box.right, middle: (box.top + box.bottom) / 2 };
        }),
      };
    });
    expect(buttons.map((b) => b.name)).toEqual(["Test connection", "Pair again", "Forget this engine…"]);
    const lines = new Set(buttons.map((b) => Math.round(b.middle)));
    if (width < 640) {
      expect(lines.size, `${width} px: the buttons wrap`).toBeGreaterThan(1);
      // Each line starts at the left: one that starts further in is a button left on its own at the right.
      for (const [i, b] of buttons.entries()) {
        const before = buttons[i - 1];
        if (!before || Math.abs(before.middle - b.middle) > 4) {
          expect(b.left, `${width} px: ${b.name} starts its line at the left`).toBeLessThan(left + 1);
        }
      }
    } else {
      expect(lines.size, `${width} px: the buttons share a line`).toBe(1);
      expect(buttons[2]!.right, `${width} px: Forget this engine is at the right`).toBeGreaterThan(right - 1);
    }
  }
});

test("on a small phone an open report fits the screen", async ({ page }) => {
  // Six A/B fields with long numbers, as a real k-omega run has: the table once widened the page. With a
  // repair map, whose canvas has to fit too.
  const report = testReport({ map: true }) as { documents: { abtest: Record<string, Record<string, unknown>> } };
  const ab = report.documents.abtest;
  for (const f of ["Uy", "Uz", "k", "omega"]) {
    (ab.residualRatioFixedOverBase as Record<string, number>)[f] = 1.0042;
    (ab.base!.residuals as Record<string, unknown>)[f] = { mean: 0.000467123 };
    (ab.fixed!.residuals as Record<string, unknown>)[f] = { mean: 0.000465871 };
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/report");
  await page.getByLabel("Choose a report file").setInputFiles({
    name: "ahmed25-fine-fix.mdreport.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(report)),
  });
  await expect(page.getByRole("heading", { name: "ahmed25-fine-fix" })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Side view of the model's wall faces/ })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "the open report is wider than a 360 px screen").toBeLessThanOrEqual(1);
});

test("on a small phone, jobs show progress under the name and every filter shows whole", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/demo/jobs");
  // On a phone a job is a card: a running one's step shows once, under its name, and its Cancel is inside the card
  // (in a table it was off the card's side, past the progress).
  const running = page.getByRole("listitem").filter({ hasText: "A/B test" })
    .filter({ has: page.getByRole("button", { name: "ahmed25-medium-fix", exact: true }) });
  await expect(running.getByText("Solving on the repaired mesh").filter({ visible: true })).toHaveCount(1);
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const cancel = await running.getByRole("button", { name: "Cancel…" }).boundingBox();
    const card = await running.boundingBox();
    expect(cancel && card && cancel.x + cancel.width <= card.x + card.width, `Cancel inside its card at ${width} px`).toBe(true);
  }
  // The filter's five choices need 356 px: on a phone the ones that don't fit go on to a second line, so none is cut
  // at the edge (Cancelled was, at "Canc", with the rest scrolled out of sight), down to the smallest phones.
  const filter = page.getByRole("radiogroup", { name: "Show jobs" });
  for (const width of [412, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const cut = await filter.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return Array.from(el.querySelectorAll<HTMLElement>('[role="radio"]'))
        .filter((r) => r.getBoundingClientRect().right > box.right + 0.5 || r.scrollWidth > r.clientWidth)
        .map((r) => r.innerText);
    });
    expect(cut, `filter choices cut at ${width} px`).toEqual([]);
    expect(await filter.evaluate((el) => el.scrollWidth - el.clientWidth), `the filter scrolls at ${width} px`).toBeLessThanOrEqual(0);
  }
  await page.getByRole("radio", { name: /Cancelled/ }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "ahmed25-fine-strict" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "pitzdaily-fix" })).toHaveCount(0);
  // With room, the choices keep to one line.
  await page.setViewportSize({ width: 768, height: 800 });
  const tops = await filter.evaluate((el) =>
    Array.from(el.querySelectorAll('[role="radio"]')).map((r) => Math.round(r.getBoundingClientRect().top)));
  expect(new Set(tops).size, "the filter's lines at 768 px").toBe(1);
});

test("on a small phone a job's details fit the screen, scrolling inside rather than cut off", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 }); // the running A/B test's details were 759 px tall here
  await page.emulateMedia({ reducedMotion: "reduce" }); // no pop-in while measuring
  await page.goto("/demo/jobs?job=20261121-130610-abtest-ahmed25-medium-fix-13c2");
  const details = page.getByRole("dialog", { name: "ahmed25-medium-fix" });
  await expect(details).toBeVisible();
  const box = (await details.boundingBox())!;
  expect(box.y, "the title is above the screen").toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, "the buttons are below the screen").toBeLessThanOrEqual(667);
  await details.getByRole("button", { name: "Close", exact: true }).first().click(); // scrolled to, inside the dialog
  await expect(details).toBeHidden();
});

test("on a small phone the New case dialog fits the screen, with its command in a block of its own", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ reducedMotion: "reduce" }); // no pop-in while measuring
  await page.goto("/demo/solve");
  await page.getByRole("button", { name: "New case…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New case" });
  await expect(dialog.getByRole("textbox", { name: "Name of the new case" })).toHaveValue("ahmed-medium");
  const box = (await dialog.boundingBox())!;
  expect(box.x, "the dialog starts off the screen").toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, "the dialog ends off the screen").toBeLessThanOrEqual(360);
  const mesh = (await dialog.getByRole("radiogroup", { name: "Mesh" }).boundingBox())!;
  expect(mesh.x + mesh.width, "the mesh sizes are cut off").toBeLessThanOrEqual(box.x + box.width);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "the page is wider than a 360 px screen").toBeLessThanOrEqual(1);
  await expect(dialog.getByRole("button", { name: "Copy “meshdoctor new ahmed-body ahmed-medium”" })).toBeVisible();
});

test("on a small phone a job's result path breaks after its slash, not inside a name", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 }); // it broke as "fix_ab/ab_result." / "json" here
  await page.goto("/demo/jobs?job=20261121-130610-abtest-ahmed25-medium-fix-13c2");
  const details = page.getByRole("dialog", { name: "ahmed25-medium-fix" });
  const result = details.locator("dt", { hasText: /^Result$/ }).locator("xpath=following-sibling::dd");
  await expect(result).toHaveText("ahmed25-medium-fix_ab/ab_result.json"); // the offered breaks add no text
  const breaks = await lineBreaks(result);
  expect(breaks).toContain("ahmed25-medium-fix_ab/");
  for (const before of breaks) expect(before, "the path breaks inside a name").toMatch(/[-/]$/);
});

/** A case's card on the Cases screen, on a phone: its name is the card's link. */
const caseCard = (page: Page, name: string) => page.getByRole("list", { name: "Cases" }).getByRole("listitem")
  .filter({ has: page.getByRole("link", { name, exact: true }) });

test("on a small phone, a case's card gives its size on a line of its own, and its estimate with its actions", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/demo/cases");
  const card = caseCard(page, "pitzDaily");
  // No columns on a phone: the size shows once, on the line under its name and verdict, and its estimate with the
  // case's actions.
  await expect(card.getByText(/12,225 cells/).filter({ visible: true })).toHaveCount(1);
  await card.getByRole("link", { name: "Size estimate for pitzDaily" }).click();
  await expect(page).toHaveURL(/\/demo\/estimate\?cells=0\.012225$/);
  await expect(page.getByLabel("Mesh size")).toHaveValue("0.012225");
});

test("on a small phone the Overview's repair runs are cards with their whole names, cases and numbers; wider, a table", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/demo");
  const runs = page.getByRole("list", { name: "Repair runs" }).getByRole("listitem");
  await expect(runs).toHaveCount(6);
  // Nothing in a run is cut off: no line of it is wider than its box (they were cut with "…").
  const cut = () => runs.evaluateAll((items) =>
    items.flatMap((li) => [...li.querySelectorAll("div, p")].filter((d) => d.scrollWidth > d.clientWidth + 1).map((d) => d.textContent)));
  expect(await cut()).toEqual([]);
  // As on the Repairs screen: its name, the link that covers its card, on a line of its own with its verdict beside it
  // and its case under it; then its cells and when it finished, on a line of their own. (Running now and Recent jobs
  // have its A/B test's job, of the same name.)
  const named = () => page.getByRole("link", { name: "ahmed25-medium-fix", exact: true });
  const run = runs.filter({ has: named() });
  await expect(run.getByRole("link", { name: "ahmed-25-medium", exact: true })).toBeVisible();
  await expect(run.locator("p.tabular-nums")).toHaveText(/^\d+\.\d+\sM\scells · finished .+$/); // \s: a unit's no-break space
  expect((await run.getByRole("link", { name: "ahmed25-medium-fix", exact: true }).boundingBox())!.height, "the name has a line of its own")
    .toBeLessThan(26);
  // From 640 px a table, as on the Repairs screen: its cells and when it finished while the card is a whole row wide,
  // and its Report beside its name; at 1280 px, where it is two fifths of one beside the recent jobs, its name (the
  // link to its report) and its verdict, each name and case on a line of its own; its Report again from 1536 px.
  const table = page.getByRole("region", { name: "Repair runs" }).getByRole("table");
  const heads = () => table.locator("th").evaluateAll((ths) => ths.filter((t) => t.getClientRects().length).map((t) => t.textContent));
  for (const [width, shown] of [
    [768, ["Run", "Verdict", "Cells", "Finished", "Open"]], [1280, ["Run", "Verdict"]], [1536, ["Run", "Verdict", "Open"]],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(heads, `${width} px`).toEqual(shown);
    const row = table.getByRole("row").filter({ has: named() });
    const own = (await row.getByRole("link", { name: "ahmed25-medium-fix", exact: true }).boundingBox())!;
    if (shown.length !== 2) {
      const report = (await row.getByRole("link", { name: "Report of ahmed25-medium-fix" }).boundingBox())!;
      expect(report.y, `${width} px: the Report sits beside the name`).toBeLessThan(own.y + own.height);
    }
    // Each run's name (its cell's first line) and its case's, the link to its page.
    const lines = await table.locator("tbody td:first-child > div > :first-child, tbody td:first-child a[href*='/cases/']")
      .evaluateAll((names) => names.filter((e) => e.getClientRects().length > 1).map((e) => e.textContent));
    expect(lines, `${width} px: a name or a case broken onto two lines`).toEqual([]);
    expect(await table.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth), `${width} px: it scrolls sideways`)
      .toBeLessThanOrEqual(0);
  }
});

test("on a small phone your own long repair-run name wraps at its hyphens, rather than being cut off", async ({ page }) => {
  const name = "wing-endplate-v3-with-whiskers-strict-limits-fix"; // wider than a 360 px phone's card
  await mockEngine(page, {
    repairs: [{ name, finished: "2026-11-21 12:05:00", nCells: 1_250_000, profile: "medium", source: "wing-endplate-v3", status: {}, verdict: null }],
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
  const text = page.getByRole("main").getByText(name, { exact: true });
  await expect(text).toBeVisible();
  expect(await text.evaluate((d) => d.scrollWidth - d.clientWidth), "the name is cut off").toBeLessThanOrEqual(1);
  const breaks = await lineBreaks(text);
  expect(breaks.length, "the name doesn't wrap").toBeGreaterThan(0);
  for (const before of breaks) expect(before, "the name breaks inside a word").toMatch(/-$/);
  await expect(page.getByRole("main").getByText("No verdict", { exact: true })).toBeVisible(); // not a bare dash
});

test("on a phone the top bar and the case names each stay on one line", async ({ page }) => {
  // Under 400 px the demo's pill says just "Demo", so "Mesh Doctor" keeps its line down to 320 px.
  for (const [width, pill] of [[412, "Demo data"], [360, "Demo"], [320, "Demo"]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/demo/cases");
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: pill, exact: true })).toBeVisible();
    expect((await header.getByText("Mesh Doctor").boundingBox())?.height, `${width} px`).toBeLessThan(24);
    // A case's card has its verdict beside its name and its Report with its actions, so the names keep their room.
    const card = caseCard(page, "ahmed-25-medium");
    expect((await card.getByRole("link", { name: "ahmed-25-medium", exact: true }).boundingBox())?.height, `${width} px`)
      .toBeLessThan(26);
    await expect(card.getByRole("link", { name: "Report of ahmed25-medium-fix" })).toBeVisible();
  }
});

test("on a phone the public pages have a menu", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/report");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Size estimator" }).click();
  await expect(page).toHaveURL(/\/estimate$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Size estimator" })).toBeVisible();
  // A section of the home page, from another page: it opens scrolled to that section.
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/#privacy$/);
  await expect(page.getByRole("heading", { name: "Your meshes never leave your computer" })).toBeInViewport();
});

test("on a phone the doc headings' copy-link buttons always show, as a touch screen can't point at a heading", async ({ page }) => {
  await page.goto("/architecture");
  const button = page.getByRole("button", { name: "Copy a link to “Jobs”" });
  await button.scrollIntoViewIfNeeded();
  await expect.poll(() => button.evaluate((b) => getComputedStyle(b).opacity)).toBe("1");
});

test("on a phone the menu's Take the tour closes the menu and opens the tour", async ({ page }) => {
  await page.goto("/demo/cases");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("dialog", { name: "Navigation" }).getByRole("button", { name: "Take the tour" }).click();
  await expect(page.getByRole("dialog", { name: "Welcome to Mesh Doctor" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1); // the menu has gone
});

test("on a phone the tour brings the part it means into view, clear of the top bar and above the tour", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Take the tour" }).click();
  for (let i = 1; i < 10; i++) await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Reports: did the repair help?" })).toBeVisible();
  // A report's verdict is far down a phone's screen, below its five number tiles.
  const verdict = page.locator('[data-tour="verdict"]');
  await expect(verdict).toHaveAttribute("data-tour-spot", "");
  await expect(async () => {
    const part = await verdict.boundingBox();
    const tour = await page.getByRole("dialog").boundingBox();
    expect(part && tour && part.y >= 56 && part.y < tour.y).toBe(true);
  }).toPass({ timeout: 5000 });
});

test("on a phone the tour's Results step brings the list up, so its first case shows above the tour, not just its head", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Take the tour" }).click();
  for (let i = 1; i < 8; i++) await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Results: each solved case's forces" })).toBeVisible();
  // It stood under the page's words, with only its head above the tour's box: the page ended at the screen's foot, so
  // it couldn't go up until the page had room below it while the tour is open.
  const part = page.locator('[data-tour="results"]');
  await expect(part).toHaveAttribute("data-tour-spot", "");
  await expect(async () => {
    const list = await part.boundingBox();
    const first = await part.locator("li").first().boundingBox(); // on a phone each case is a card
    const tour = await page.getByRole("dialog").boundingBox();
    expect(list && first && tour && list.y >= 56 && first.y + first.height <= tour.y).toBe(true);
  }).toPass({ timeout: 5000 });
});

test("on a phone the tour's Solve step keeps New case in view, above the tour, as the cards above it fill in", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Take the tour" }).click();
  for (let i = 1; i < 4; i++) await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Solve: run a case in OpenFOAM" })).toBeVisible();
  // The readiness card above it fills in once the engine answers, after the step has opened, which pushes it down.
  const part = page.locator('[data-tour="new-case"]');
  await expect(part).toHaveAttribute("data-tour-spot", "");
  await expect(async () => { // where it comes to rest
    const was = await part.boundingBox();
    await page.waitForTimeout(250);
    const now = await part.boundingBox();
    const tour = await page.getByRole("dialog").boundingBox();
    expect(was && now && tour && was.y === now.y && now.y >= 56 && now.y < tour.y).toBe(true);
  }).toPass({ timeout: 5000 });
});

test("on a phone a case's results lead with its numbers: all four on the first screen, the window's form further down", async ({ page }) => {
  // the device's own width, then the smallest phones'
  for (const width of [page.viewportSize()?.width ?? 412, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/demo/results/ahmed-25-coarse");
    await expect(page.getByText("Averaged over the judge's window: after iteration 1,600, up to 2,000 (400 values)")).toBeInViewport();
    // the total group's ClA and CdA, doubled for the whole body, and the labels of its ClA/CdA (each force group's
    // card has an L/D too) and its aero balance; the first ClA/CdA is its tile's, the half model's line names it too
    for (const text of ["0.03333 m²", "0.03344 m²", "ClA/CdA", "Aero balance (front)"]) {
      await expect(page.getByText(text, { exact: true }).first(), `${text} at ${width} px`).toBeInViewport();
    }
    await expect(page.getByRole("form", { name: "Averaging window" })).not.toBeInViewport();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `wider than a ${width} px screen`).toBeLessThanOrEqual(1);
  }
  // Change the window, by the numbers, brings the window's From into view, to type in
  await page.getByRole("button", { name: "Change the window" }).click();
  await expect(page.getByLabel("From (iteration)")).toBeFocused();
  await expect(page.getByLabel("From (iteration)")).toBeInViewport();
});

test("on a phone a case's forces and coefficients are a card per force group, and its residuals fit: every number in sight", async ({ page }) => {
  // the device's own width, then the smallest phones'. Their tables there broke a group's patches mid-word
  // ("ahmedGrou", "p") and scrolled sideways, L/D and Cl out of sight.
  for (const width of [page.viewportSize()?.width ?? 412, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/demo/results/ahmed-25-coarse");
    for (const [title, labels] of [
      ["Forces", ["Drag (N)", "Lift (N)", "Drag drift", "Lift drift", "L/D"]],
      ["Coefficients", ["CdA (m²)", "ClA (m²)", "Cd", "Cl", "Aref (m²)"]],
    ] as const) {
      const card = page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
      const groups = card.getByRole("listitem");
      await expect(groups, `${title} at ${width} px`).toHaveCount(2);
      await expect(card.getByRole("table")).toHaveCount(0);
      const first = groups.first();
      // its name and its patches each on one line
      for (const [text, line] of [["forceCoeffs", 24], ["ahmedGroup", 20]] as const) {
        const box = await first.getByText(text, { exact: true }).boundingBox();
        expect(box && box.height < line, `${title}: ${text} on one line at ${width} px`).toBe(true);
      }
      // its numbers two by two, the drag's on the left: every label in the card, and no number cut short
      const edge = await card.boundingBox();
      const boxes = await Promise.all(labels.map((label) => first.getByText(label, { exact: true }).boundingBox()));
      boxes.forEach((b, i) => {
        expect(b && edge && b.x >= edge.x && b.x + b.width <= edge.x + edge.width, `${title}: ${labels[i]} in its card at ${width} px`).toBe(true);
      });
      const [a, b] = boxes;
      expect(a && b && Math.abs(a.y - b.y) < 1 && b.x > a.x + a.width, `${title}: ${labels[0]} and ${labels[1]} side by side`).toBe(true);
      const cut = await card.locator("dd").evaluateAll((dds) => dds.filter((d) => d.scrollWidth > d.clientWidth).map((d) => d.textContent));
      expect(cut, `${title}'s numbers cut short at ${width} px`).toEqual([]);
    }
    // its residuals stay a table, without First on a phone: how far each fell in its card, not past its edge
    const residuals = page.locator("section").filter({ has: page.getByRole("heading", { name: "Residuals", exact: true }) });
    await expect(residuals.getByRole("columnheader", { name: "First" })).toBeHidden();
    const [card, fell] = [await residuals.boundingBox(), await residuals.getByRole("cell", { name: /orders$/ }).first().boundingBox()];
    expect(card && fell && fell.x + fell.width <= card.x + card.width, `a residual's fall in its card at ${width} px`).toBe(true);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `wider than a ${width} px screen`).toBeLessThanOrEqual(1);
  }
});

test("on a phone the Overview's tiles lead to their screens, as a newcomer taps one", async ({ page }) => {
  // each by its number, so the tap waits for its list: Active jobs leads to every job until the demo's running one is
  // listed
  for (const [tile, path, heading] of [
    [/^Solved cases\s*\d/, "/demo/results", "Results"], [/^Picture sets\s*\d/, "/demo/pictures", "Pictures"],
    [/^Source cases\s*\d/, "/demo/cases", "Cases"], [/^Active jobs\s*1/, "/demo/jobs?show=active", "Jobs"],
  ] as const) {
    await page.goto("/demo");
    await page.getByRole("link", { name: tile }).tap();
    await expect(page).toHaveURL(new RegExp(`${path.replace("?", "\\?")}$`));
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  }
});

test("on a phone a repair report's numbers go two by two, the first four on the first screen, and it leads back to Repairs", async ({ page }) => {
  await page.goto("/demo/repairs/ahmed25-coarse-fix/report");
  for (const label of ["checkMesh numbers improved", "Numbers made worse", "Problem clusters", "Largest point move"]) {
    await expect(page.getByText(label, { exact: true }).first(), label).toBeInViewport({ ratio: 1 });
  }
  // Once the grid is laid out: measured at once, in a busy full run, the first two now and then weren't yet.
  const tiles = page.locator("main section");
  await expect.poll(async () => {
    const [a, b] = [await tiles.nth(0).boundingBox(), await tiles.nth(1).boundingBox()];
    return !!(a && b && Math.abs(a.y - b.y) < 1 && b.x > a.x + a.width);
  }, { message: "the first two side by side" }).toBe(true);
  // back to the list a report belongs to
  await page.getByRole("main").getByRole("link", { name: "Repairs", exact: true }).tap();
  await expect(page).toHaveURL(/\/demo\/repairs$/);
});

test("on a phone the actions on the Cases screen's cards are 24 px tall or more, so a tap finds them", async ({ page }) => {
  await page.goto("/demo/cases");
  const main = page.getByRole("main");
  const actions = main.getByRole("button", { name: /^(Repair |Copy repair command: |Plan a transient run of )/ })
    .or(main.getByRole("link", { name: /^(Size estimate for|Report of) / }));
  await expect(actions.first()).toBeVisible();
  const boxes = await actions.evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => {
    const r = e.getBoundingClientRect();
    return { name: e.getAttribute("aria-label") ?? e.textContent, w: r.width, h: r.height };
  }));
  expect(boxes.length, "the demo's five cases' actions").toBeGreaterThanOrEqual(15);
  for (const b of boxes) expect(b.h >= 24 && b.w >= 24, `${b.name}: ${b.w} x ${b.h}`).toBe(true);
});

test("on a phone a picture set leads with its pictures: the first on the first screen, its notes after them", async ({ page }) => {
  // the device's own width, then the smallest phones'
  for (const width of [page.viewportSize()?.width ?? 412, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/demo/pictures/ahmed-25-medium/2000");
    const first = page.getByRole("button", {
      name: "Side cut on the centreline, seen from the side (+y), nose to the left: total pressure coefficient Cp,t", exact: true,
    });
    await expect(first, `the first picture at ${width} px`).toBeInViewport({ ratio: 1 });
    const notes = page.getByRole("region", { name: "Notes" });
    await expect(notes).not.toBeInViewport();
    const [a, b] = [await first.boundingBox(), await notes.boundingBox()];
    expect(a && b && b.y > a.y + a.height, "its notes after its pictures").toBe(true);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `wider than a ${width} px screen`).toBeLessThanOrEqual(1);
  }
});

test("on a phone the size estimator answers near the top, and follows what you type without moving the fields", async ({ page }) => {
  // the device's own width, then the smallest phones'
  for (const width of [page.viewportSize()?.width ?? 412, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/demo/estimate");
    // the demo engine's computer: 25 GB and 8 cores
    await expect(page.getByText("Fits in 25 GB.", { exact: true }), `at ${width} px`).toBeInViewport({ ratio: 1 });
    await expect(page.getByText("About 1.6 h on this computer, or 3.3 h and $2.74 on a cloud machine.")).toBeInViewport({ ratio: 1 });
    const cells = page.getByLabel("Mesh size");
    const before = await cells.boundingBox();
    await cells.fill("31.1");
    await expect(page.getByText("Too big for 25 GB.", { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByText("About 19.0 h and $16 on a cloud machine.")).toBeInViewport({ ratio: 1 });
    expect((await cells.boundingBox())?.y, "the field where it was").toBe(before?.y);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `wider than a ${width} px screen`).toBeLessThanOrEqual(1);
  }
});

test("on a phone a list's row opens wherever it's tapped, not just on its name", async ({ page }) => {
  // Each list's first card, tapped near its far corner, away from its name (17 to 20 px tall, its only link before):
  // the page its link opens.
  const lists: [string, (p: Page) => Locator][] = [
    ["/demo/repairs", (p) => p.getByRole("list", { name: "Repair runs" })],
    ["/demo/abtests", (p) => p.getByRole("list", { name: "A/B tests" })],
    ["/demo/pictures", (p) => p.getByRole("list", { name: "Picture sets" })],
    ["/demo", (p) => p.getByRole("list", { name: "Recent jobs" })],
    ["/demo", (p) => p.getByRole("list", { name: "Repair runs" })],
    ["/demo/solve", (p) => p.getByRole("list", { name: "Runs" })],
    ["/demo/solve/ahmed-25-medium", (p) => p.getByRole("list", { name: "Picture sets" })],
    ["/demo/cases", (p) => p.getByRole("list", { name: "Cases" })],
    ["/demo/results", (p) => p.locator('[data-tour="results"]').getByRole("list")],
    ["/docs", (p) => p.getByRole("region", { name: "On this site" }).getByRole("list")],
  ];
  for (const [path, list] of lists) {
    await page.goto(path);
    const card = list(page).getByRole("listitem").first();
    await expect(card).toBeVisible();
    const href = (await card.getByRole("link").first().getAttribute("href"))!;
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    await page.mouse.click(box.x + box.width - 6, box.y + box.height - 6);
    await expect(page, `${path}: its first card's corner opens ${href}`).toHaveURL((url) => url.pathname + url.search === href);
  }
});

test("on a phone a repair run's card says which numbers changed, and a tap anywhere on it, its verdict too, opens it", async ({ page }) => {
  // Its two links in the card's order: its own, which covers the card, and its case's, the way to its page.
  for (const [path, list, link, stops] of [
    ["/demo/repairs", "Repair runs", "pitzdaily-fix", ["pitzdaily-fix", "pitzDaily"]],
    ["/demo", "Repair runs", "pitzdaily-fix", ["pitzdaily-fix", "pitzDaily"]],
  ] as const) {
    await page.goto(path);
    const card = page.getByRole("list", { name: list }).getByRole("listitem").filter({ hasText: "pitzdaily-fix" });
    // Its badge's hint, which a touch doesn't show, in words of its own.
    await expect(card).toContainText("Better: max skewness and min volume ratio. Worse: max non-orthogonality.");
    const own = card.getByRole("link", { name: link, exact: true });
    const href = (await own.getAttribute("href"))!;
    // Once the engine's cases are in, the case it names is a link of its own.
    const stop = (name: string) => card.getByRole("link", { name, exact: true });
    await expect(stop("pitzDaily")).toHaveAttribute("href", "/demo/cases/pitzDaily");
    // The Tab goes through its two links, then out of the card, either way: its badge is no stop of its own.
    const inCard = () => card.evaluate((li) => li.contains(document.activeElement));
    await stop(stops[0]).focus();
    await page.keyboard.press("Tab");
    await expect(stop(stops[1])).toBeFocused();
    await page.keyboard.press("Tab");
    expect(await inCard(), `${path}: the Tab left the card`).toBe(false);
    await page.keyboard.press("Shift+Tab");
    await expect(stop(stops[1])).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(stop(stops[0])).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    expect(await inCard(), `${path}: the Tab back left the card`).toBe(false);
    // A tap on its verdict, under the link that covers the card, opens it as a tap anywhere else on it does.
    const badge = card.getByText("2 better, 1 worse");
    await badge.scrollIntoViewIfNeeded();
    const box = (await badge.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page, `${path}: a tap on its verdict opens ${href}`).toHaveURL((url) => url.pathname === href);
  }
});

test("on a phone a case's card says under its name and verdict which numbers its latest run changed, its verdict no Tab stop", async ({ page }) => {
  await page.goto("/demo/cases");
  const card = caseCard(page, "pitzDaily");
  // Its verdict's hint, which a tap doesn't open, in words of their own, under the badge.
  const why = card.getByText("Better: max skewness and min volume ratio. Worse: max non-orthogonality.");
  await expect(why).toBeVisible();
  const badge = card.getByText("2 better, 1 worse");
  await expect(badge).toBeVisible();
  const [w, b] = [(await why.boundingBox())!, (await badge.boundingBox())!];
  expect(w.y >= b.y + b.height, "the words go under the badge").toBe(true);
  // The Tab goes from the case's name to its first action: the badge, with a hint a tap wouldn't open, is no stop.
  await card.getByRole("link", { name: "pitzDaily", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(card.getByRole("button", { name: "Repair pitzDaily…" })).toBeFocused();
});

test("on a phone held sideways the menu scrolls as one: it opens on your screen with most of the others in sight, and the Tab brings each of the rest into sight", async ({ page }) => {
  // A phone on its side, 390 px tall: the menu's foot (Settings, the docs, the tour, a first run) once kept its place
  // there, and its nine screens scrolled in the 119 px left, two or three at a time; and it opened with the focus on
  // Coming next, out of sight below them.
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/demo/cases");
  await page.getByRole("button", { name: "Open navigation" }).click();
  const menu = page.getByRole("dialog", { name: "Navigation" });
  await expect.poll(async () => (await menu.boundingBox())?.x).toBe(0); // slid in
  const buttons = new Set(["Coming next", "Take the tour", "Close navigation"]);
  const item = (name: string) => menu.getByRole(buttons.has(name) ? "button" : "link", { name: new RegExp(`^${name}`) });
  const screens = ["Overview", "Cases", "Solve", "Repairs", "A/B tests", "Studies", "Pictures", "Results", "Jobs",
    "Size estimator"];
  await expect(item("Cases")).toBeFocused();
  const shown: string[] = [];
  for (const name of screens) if (await whollyInSight(item(name))) shown.push(name);
  expect(shown, "the screens in sight as the menu opens").toEqual(screens.slice(0, Math.max(7, shown.length)));
  // On through the menu with the Tab, then back up: it scrolls to each, none left under its top, where its logo and
  // its close button stay.
  const on = [...screens.slice(2), "Coming next", "Settings", "Documentation", "Take the tour", "Try it on the Ahmed body",
    "Close navigation"];
  for (const name of on) {
    await page.keyboard.press("Tab");
    await expect(item(name)).toBeFocused();
    expect(await whollyInSight(item(name)), `${name}, as the Tab reaches it`).toBe(true);
  }
  for (const name of [...on.slice(0, -1).reverse(), "Cases", "Overview"]) {
    await page.keyboard.press("Shift+Tab");
    await expect(item(name)).toBeFocused();
    expect(await whollyInSight(item(name)), `${name}, as the Tab goes back to it`).toBe(true);
  }
  // Upright, it all fits: nothing scrolls, and the foot keeps its place at the screen's foot.
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await page.setViewportSize({ width: 412, height: 839 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect.poll(async () => (await menu.boundingBox())?.x).toBe(0);
  for (const name of [...screens, "Settings", "Try it on the Ahmed body"]) expect(await whollyInSight(item(name)), name).toBe(true);
  const version = (await menu.getByText(/^v\d/).boundingBox())!;
  expect(839 - (version.y + version.height), "the foot's last line, from the screen's foot").toBeLessThan(40);
});
