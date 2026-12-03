// SPDX-License-Identifier: GPL-3.0-or-later
// Accessibility basics on every page, with no extra library: the page's language, one top heading, one main
// landmark, a name on every control and picture the accessibility tree shows (read from Playwright's ARIA snapshot,
// the browser's own tree), ids used once, and a skip link as the first thing Tab reaches; every piece of text's
// contrast against what it sits on, in light mode and in dark (WCAG AA: 4.5:1, or 3:1 for large text); on a phone,
// every control's size for a finger (WCAG 2.5.8: 24 by 24 px); with the browser's own text size made larger (WCAG
// 1.4.4: 200 %), every word growing with it, nothing reaching past the window's edge or cut off, and no icon squeezed;
// and with a reader's own wider spacing of lines, letters and words (WCAG 1.4.12), nothing past the edge or cut off.
// Where the app's menu and the site's show in place of the sidebar and the site's links, the last three look at them
// open too. The contrast sweep opens every dialog as well, which no screen shows until it opens.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { UNIT_AFTER } from "../src/lib/format";
import { mockEngine, pairingLink } from "./engine";
import { whollyInSight } from "./sight";

/** Every page and screen, the demo's for the app's. */
const SCREENS = [
  "/", "/connect", "/install", "/report", "/report?sample=ahmed35-medium-fix", "/estimate", "/how-it-works",
  "/accuracy", "/gallery", "/docs", "/troubleshooting", "/limits", "/safety", "/glossary", "/your-own-case", "/claude-code", "/dashboard-tour", "/architecture", "/nowhere",
  "/demo", "/demo/cases", "/demo/repairs", "/demo/jobs", "/demo/settings", "/demo/estimate", "/demo/repairs/ahmed35-medium-fix/report",
  "/demo/pictures", "/demo/pictures/ahmed-25-medium/2000", "/demo/results", "/demo/results/ahmed-25-coarse",
  "/demo/compare?a=ahmed-25-coarse&b=ahmed-25-medium&mesh=true", "/demo/nowhere",
  "/demo/solve", "/demo/solve/ahmed-25-coarse", "/demo/abtests", "/demo/abtests/ahmed25-coarse-fix", "/demo/first-run",
  "/demo/cases/ahmed-25-medium", "/demo/studies", "/demo/studies/ride-height",
  // a study's case: its results (three force groups, each drifting) and its run, each under its study's way through
  "/demo/results/ride-height-2", "/demo/solve/ride-height-1",
];

/** Goes to a page and waits for it to settle: its data, its heading, and past the screens' fade-in. */
async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  await page.locator("h1, main").first().waitFor();
  await page.waitForTimeout(300);
}

/** Hands `look` each screen, and then the app's menu and the site's, open, where their buttons show: under the
 *  sidebar's breakpoint and the site's menu button's (both 64rem), which in rem move with the browser's own text size.
 *  Says how many menus it opened. */
async function everyScreen(page: Page, look: (where: string) => Promise<void>): Promise<number> {
  for (const path of SCREENS) {
    await open(page, path);
    await look(path);
  }
  let menus = 0;
  for (const [path, button, under] of [["/demo/jobs", "Open navigation", "64rem"], ["/", "Open menu", "64rem"]] as const) {
    await open(page, path);
    if (!(await page.evaluate((under) => matchMedia(`(width < ${under})`).matches, under))) continue;
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.waitForTimeout(300); // slid in
    await look(`${path} with its menu open`);
    menus++;
  }
  return menus;
}

/** The dialogs the demo opens, as [its screen, the button that opens it]: each job's, the confirms, Verify install and a
 *  cluster in 3D; with no button, the screen opens with one, a job's details. */
const DIALOGS: [string, string | null][] = [
  ["/demo/solve", "New case…"], ["/demo/solve", "Solve a case you made…"], ["/demo/solve", "Verify install…"],
  ["/demo/solve/ahmed-25-coarse", "Continue…"], ["/demo/solve/ahmed-25-coarse", "Make pictures…"],
  ["/demo/solve/ahmed-25-coarse", "Start a transient run…"], ["/demo/cases", "Repair pitzDaily…"],
  ["/demo/repairs", "Start a repair…"], ["/demo/abtests", "Start an A/B test…"], ["/demo/studies", "Start a study…"],
  ["/demo/abtests/ahmed25-coarse-fix", "Run longer…"], ["/demo/pictures", "Make pictures…"],
  ["/demo/pictures/ahmed-25-medium/2000", "Delete…"], ["/demo/jobs?show=active", "Cancel…"],
  ["/demo/repairs/ahmed35-medium-fix/report", "View cluster 1 in 3D"],
  ["/demo/jobs?job=20261121-130610-abtest-ahmed25-medium-fix-13c2", null],
];

/** The open dialog, once it has popped in, and its name. */
async function shown(page: Page): Promise<[Locator, string]> {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(300);
  return [dialog, await dialog.evaluate((d) => document.getElementById(d.getAttribute("aria-labelledby") ?? "")?.textContent ?? "")];
}

/** With an engine paired (the mock), Solve's New case given a name that's taken: the words under its field show, and
 *  under its Make case, greyed, why. */
async function newCaseTaken(page: Page): Promise<Locator> {
  await page.goto("/app/solve");
  await page.getByRole("button", { name: "New case…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New case" });
  await dialog.getByRole("textbox", { name: "Name of the new case" }).fill("wing");
  await expect(dialog.getByText("A case with this name exists already. Pick another name.")).toBeVisible();
  await expect(dialog.getByText("Fix what's marked above first.")).toBeVisible();
  return dialog;
}

async function pairMock(page: Page) {
  await mockEngine(page, { noJobs: true });
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
}

/** Hands `look` each dialog open, with the page behind it hidden, as from a screen reader: the demo's (DIALOGS) and its
 *  tour's first step; then, with an engine paired, New case with a name that's taken and Forget this engine's confirm.
 *  Says each one's name. */
async function everyDialog(page: Page, look: (where: string) => Promise<void>): Promise<string[]> {
  const names: string[] = [];
  const each = async (where: string) => {
    const [, name] = await shown(page);
    names.push(name);
    await look(`${where}, ${name}`);
  };
  for (const [path, button] of DIALOGS) {
    await open(page, path);
    if (button) await page.getByRole("main").getByRole("button", { name: button, exact: true }).first().click();
    await each(path);
  }
  await open(page, "/demo/jobs");
  await page.getByText(/^Demo: recorded from/).locator("..").getByRole("button", { name: "Take the tour" }).click();
  await each("/demo/jobs");
  await pairMock(page);
  await newCaseTaken(page);
  await each("/app/solve");
  await page.goto("/app/settings");
  await page.getByRole("button", { name: "Forget this engine…" }).click();
  await each("/app/settings");
  return names;
}

/** A line of the ARIA snapshot for a control or picture with no name: `- button`, `- img`, `- link [disabled]:`. */
const UNNAMED = /^\s*- (button|link|textbox|searchbox|combobox|checkbox|radio|switch|slider|spinbutton|listbox|option|tab|menuitem|img)(?: \[[^\]]*\])*:?$/;

async function problems(page: Page): Promise<string[]> {
  const dom = await page.evaluate(() => {
    const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
    return {
      lang: document.documentElement.lang,
      h1: document.querySelectorAll("h1").length,
      main: document.querySelectorAll("main, [role=main]").length,
      repeated: [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))],
    };
  });
  const out: string[] = [];
  if (!dom.lang) out.push("no language on <html>");
  if (dom.h1 !== 1) out.push(`${dom.h1} h1 headings`);
  if (dom.main !== 1) out.push(`${dom.main} main landmarks`);
  for (const id of dom.repeated) out.push(`id "${id}" used more than once`);
  const tree = await page.locator("body").ariaSnapshot();
  for (const line of tree.split("\n")) if (UNNAMED.test(line)) out.push(`no name: ${line.trim()}`);
  return out;
}

/** On a page just opened: the first Tab must reach the skip link, and Enter on it must move the focus to the main
 *  landmark. */
async function skipProblems(page: Page): Promise<string[]> {
  await page.keyboard.press("Tab");
  const first = await page.evaluate(() => {
    const el = document.activeElement;
    return !el || el === document.body ? "nothing" : (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40);
  });
  if (first !== "Skip to the content") return [`the first Tab reaches "${first}", not the skip link`];
  await page.keyboard.press("Enter");
  const now = await page.evaluate(() => document.activeElement?.tagName);
  return now === "MAIN" ? [] : ["the skip link doesn't move the focus to the main content"];
}

/** Every visible piece of text under WCAG AA's contrast (4.5:1, or 3:1 for large text) against the colours it sits on,
 * as `"text" ratio:1, needs n`. A disabled control's text is left out, as WCAG leaves it out. */
async function lowContrast(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    // The browser turns any CSS colour (oklch too) into sRGB on a 1-pixel canvas.
    const ctx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
    const rgba = (c: string): number[] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
    };
    const over = (top: number[], bottom: number[]) => [0, 1, 2].map((i) => top[i]! * top[3]! + bottom[i]! * (1 - top[3]!));
    const lum = (c: number[]) => {
      const f = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
    };
    // What a piece of text sits on: its own and its ancestors' backgrounds, down to the first solid one.
    const background = (el: Element) => {
      const layers: number[][] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = rgba(getComputedStyle(e).backgroundColor);
        if (c[3]! > 0) layers.push(c);
        if (c[3]! >= 1) break;
      }
      let bg = [255, 255, 255];
      for (const l of layers.reverse()) bg = over(l, bg);
      return bg;
    };
    const out: string[] = [];
    const seen = new Set<Element>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || seen.has(el) || !n.textContent?.trim()) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || cs.visibility === "hidden" || el.closest("svg, script, style, [aria-hidden=true]")) continue;
      if (el.closest("[disabled], [aria-disabled=true]")) continue;
      let opacity = 1;
      for (let e: Element | null = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
      if (opacity < 0.05) continue;
      const bg = background(el);
      const fg = rgba(cs.color);
      const [a, b] = [lum(over([fg[0]!, fg[1]!, fg[2]!, fg[3]! * opacity], bg)), lum(bg)];
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const size = parseFloat(cs.fontSize);
      const need = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700) ? 3 : 4.5;
      if (ratio < need) out.push(`"${n.textContent.trim().replace(/\s+/g, " ").slice(0, 40)}" ${ratio.toFixed(2)}:1, needs ${need}`);
    }
    return out;
  });
}

/** The colour a box shows: its background over its ancestors', down to the first solid one, as "r,g,b". In high
 *  contrast a highlight painted over is a solid box of the menu's own colour, unlike the rest only in its alpha. */
async function shownBackground(at: Locator): Promise<string> {
  return at.evaluate((el) => {
    const ctx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
    const rgba = (c: string): number[] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
    };
    const layers: number[][] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      const c = rgba(getComputedStyle(e).backgroundColor);
      if (c[3]! > 0) layers.push(c);
      if (c[3]! >= 1) break;
    }
    let bg = [255, 255, 255];
    for (const l of layers.reverse()) bg = [0, 1, 2].map((i) => l[i]! * l[3]! + bg[i]! * (1 - l[3]!));
    return bg.map(Math.round).join(",");
  });
}

/** The controls under WCAG 2.5.8's 24 by 24 px for a finger, inside `root`, as `tag "name" WxH`. What a control covers
 *  counts: a link whose ::after stretches over its card (a list's row on a phone) is as big as the card, and a field as
 *  big as its label. Left out: a link or button in a sentence (WCAG's inline exception), one that is hidden, and a
 *  chart's window handles (sliders), as the window's From and To fields do the same (its equivalent exception). */
async function smallTargets(page: Page, root = "body"): Promise<string[]> {
  return page.evaluate((root) => {
    const found: string[] = [];
    const controls = "a[href], button, summary, input:not([type=hidden]), select, textarea, [role=button], [role=link], " +
      "[role=radio], [role=tab], [role=switch], [role=checkbox], [role=menuitem], [role=option]";
    const hitBox = (el: HTMLElement): DOMRect => {
      let box = el.getBoundingClientRect();
      const after = getComputedStyle(el, "::after");
      if (after.content !== "none" && after.position === "absolute") {
        for (let up = el.parentElement; up; up = up.parentElement) {
          if (getComputedStyle(up).position !== "static") {
            box = up.getBoundingClientRect();
            break;
          }
        }
      }
      if (el instanceof HTMLInputElement) {
        for (const label of el.labels ?? []) {
          const b = label.getBoundingClientRect();
          if (b.width * b.height > box.width * box.height) box = b;
        }
      }
      return box;
    };
    for (const el of document.querySelector(root)!.querySelectorAll<HTMLElement>(controls)) {
      const own = el.getBoundingClientRect();
      if (own.width < 1 || own.height < 1 || getComputedStyle(el).visibility === "hidden") continue;
      if (el.closest("[aria-hidden=true], [inert], .sr-only")) continue;
      const inSentence = (el.tagName === "A" || el.tagName === "BUTTON") &&
        [...el.parentElement!.childNodes].some((n) => n !== el && n.nodeType === Node.TEXT_NODE && n.textContent!.trim().length > 2);
      if (inSentence) continue;
      const box = hitBox(el);
      if (box.width >= 24 && box.height >= 24) continue;
      const name = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      found.push(`${el.tagName.toLowerCase()} "${name}" ${Math.round(box.width)}x${Math.round(box.height)}`);
    }
    return [...new Set(found)];
  }, root);
}

test("every page has a language, one top heading, one main landmark, named controls and pictures, unique ids and a skip link first", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const found: string[] = [];
  for (const path of SCREENS) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await page.locator("h1, main").first().waitFor();
    for (const p of [...(await problems(page)), ...(await skipProblems(page))]) found.push(`${path}: ${p}`);
  }
  expect(found).toEqual([]);
});

test("the skip link shows only while it has the focus, and the next Tab goes into the page's content", async ({ page }) => {
  for (const path of ["/docs", "/demo"]) {
    await page.goto(path);
    await page.locator("h1").first().waitFor();
    const skip = page.getByRole("link", { name: "Skip to the content" });
    await expect(skip).not.toBeInViewport();
    await page.keyboard.press("Tab");
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    await expect(skip).not.toBeInViewport();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.closest("main") !== null), path).toBe(true);
    expect(new URL(page.url()).hash, path).toBe("");
  }
});

test("when a link opens another screen, the focus goes to its heading: from the sidebar, the header or a phone's menu, though a filter keeps it", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("md-tour-seen", "1"));
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, "/demo");
  await page.locator("aside").getByRole("link", { name: "Cases", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Cases" })).toBeFocused();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("main")), "the next Tab starts in the screen").toBe(true);
  // A filter changes only the address's query: the screen is the same, so the focus stays on the filter.
  await open(page, "/demo/jobs");
  const done = page.getByRole("radio", { name: /^Done/ });
  await done.click();
  await expect(page).toHaveURL(/show=done/);
  await page.waitForTimeout(300);
  await expect(done).toBeFocused();
  await open(page, "/");
  await page.locator("header").getByRole("link", { name: "Docs", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Docs" })).toBeFocused();
  // A phone's menu hands the focus back to its button as it closes; the new screen's heading takes it from there.
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/demo");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Repairs", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Repairs" })).toBeFocused();
});

test("each tab's title says what's in it, and the demo's that they're the demo's, so with your own app open too the tabs differ", async ({ page }) => {
  for (const [path, title] of [
    ["/demo/jobs", "Demo: Jobs · Mesh Doctor"],
    ["/demo/solve/ahmed-25-coarse", "Demo: Solve run of ahmed-25-coarse · Mesh Doctor"],
    ["/demo/repairs/ahmed35-medium-fix/report", "Demo: Report of ahmed35-medium-fix · Mesh Doctor"],
    ["/report?sample=ahmed35-medium-fix", "Report of ahmed35-medium-fix · Mesh Doctor"], // as the app's report says
  ] as const) {
    await page.goto(path);
    await expect(page, path).toHaveTitle(title);
  }
  await mockEngine(page);
  await page.goto(pairingLink());
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 5000 });
  await expect(page).toHaveTitle("Overview · Mesh Doctor");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Jobs/ }).click();
  await expect(page).toHaveTitle("Jobs · Mesh Doctor");
});

test("the sweep notices a skip link that is missing or doesn't move the focus", async ({ page }) => {
  await page.goto("/docs");
  await page.locator("h1").first().waitFor();
  // Clicks stopped before the page sees them: the link is followed as a plain "#main" link, which moves no focus.
  await page.evaluate(() => window.addEventListener("click", (e) => e.stopPropagation(), true));
  expect(await skipProblems(page)).toEqual(["the skip link doesn't move the focus to the main content"]);
  await page.goto("/docs");
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => document.querySelector('a[href="#main"]')?.remove());
  const found = await skipProblems(page);
  expect(found).toHaveLength(1);
  expect(found[0]).toMatch(/^the first Tab reaches ".+", not the skip link$/);
});

test("the sweep finds what it looks for", async ({ page }) => {
  await page.goto("/docs");
  await page.waitForLoadState("networkidle");
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => {
    document.documentElement.removeAttribute("lang");
    const main = document.querySelector("main")!;
    const add = (tag: string, props: Record<string, string> = {}) => main.appendChild(Object.assign(document.createElement(tag), props));
    add("h1", { textContent: "Second" });
    add("button").appendChild(document.createElementNS("http://www.w3.org/2000/svg", "svg")).setAttribute("aria-hidden", "true");
    add("img", { src: "/favicon.svg" });
    add("a", { href: "/docs" });
    add("span", { id: "twice" });
    add("span", { id: "twice" });
  });
  const found = await problems(page);
  expect(found).toContain("no language on <html>");
  expect(found).toContain("2 h1 headings");
  expect(found).toContain('id "twice" used more than once');
  for (const role of ["button", "img", "link"]) expect(found.filter((p) => p.startsWith(`no name: - ${role}`)), role).toHaveLength(1);
  expect(found).toHaveLength(6);
});

// On a laptop, and on a phone, where a list's rows are cards and the app's menu and the site's show in place of the
// sidebar and the site's links (with a menu open, the page behind it is hidden from the sweep, as from a screen reader).
for (const width of [1280, 390] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`in ${theme} mode in a ${width} px window, every piece of text on every screen${width < 1024 ? " and in its menus" : ""} reads at 4.5:1 or more (3:1 when large), but a disabled control's`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.addInitScript((t) => window.localStorage.setItem("md-theme", t), theme);
      await page.setViewportSize({ width, height: 900 });
      const found: string[] = [];
      const menus = await everyScreen(page, async (where) => {
        for (const p of await lowContrast(page)) found.push(`${where}: ${p}`);
      });
      expect(found).toEqual([]);
      expect(menus, "the app's menu and the site's, on the phone").toBe(width < 1024 ? 2 : 0);
    });
  }
}

// The same in each dialog, which no screen shows until it opens: a dialog sits on its own colour, and some words show
// only there (a field's mistake, why a greyed start button can't start yet). On a phone, the Cases rows' line under a
// case's name too (which numbers its latest repair changed), so the screens' sweep is known to look at it.
for (const width of [1280, 390] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`in ${theme} mode in a ${width} px window, every piece of text in every dialog reads at 4.5:1 or more (3:1 when large), but a disabled control's`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.addInitScript((t) => window.localStorage.setItem("md-theme", t), theme);
      await page.emulateMedia({ reducedMotion: "reduce" }); // no pop-in while measuring
      await page.setViewportSize({ width, height: 900 });
      const found: string[] = [];
      if (width < 768) {
        await open(page, "/demo/cases");
        await expect(page.getByRole("main").getByText(/^(Better|Worse): /).first()).toBeVisible();
        for (const p of await lowContrast(page)) found.push(`/demo/cases: ${p}`);
      }
      const names = await everyDialog(page, async (where) => {
        for (const p of await lowContrast(page)) found.push(`${where}: ${p}`);
      });
      expect(found).toEqual([]);
      expect(names).toHaveLength(DIALOGS.length + 3);
      expect(names).toContain("New case");
    });
  }
}

test("the contrast sweep finds text under 4.5:1, and leaves out large text over 3:1 and a disabled control's", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("md-theme", "light"));
  await page.goto("/docs");
  await page.waitForLoadState("networkidle");
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => {
    const main = document.querySelector("main")!;
    const add = (tag: string, text: string, style: string) => {
      const el = main.appendChild(document.createElement(tag));
      el.textContent = text;
      el.setAttribute("style", `display:block;background:#fff;${style}`);
      return el;
    };
    add("span", "Grey words", "color:#808080;font-size:14px"); // 3.9:1
    add("span", "Large grey words", "color:#808080;font-size:24px"); // 3.9:1, enough for large text
    add("button", "Greyed out", "color:#999;font-size:14px").setAttribute("disabled", ""); // 2.8:1, disabled
  });
  expect(await lowContrast(page)).toEqual(['"Grey words" 3.95:1, needs 4.5']);
});

// Windows' high contrast (forced colours) paints the page's own colours over and drops its shadows and rings, so what
// shows a choice by them alone looks like the rest: a switch's chosen option, the sidebar's current screen, a bar.
test("in Windows' high contrast, a switch's chosen option, the sidebar's current screen and a progress bar still show", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "forced colours are emulated in Chromium");
  test.setTimeout(60_000);
  await page.addInitScript(() => window.localStorage.setItem("md-tour-seen", "1"));
  await page.emulateMedia({ forcedColors: "active" });
  await page.setViewportSize({ width: 1280, height: 800 });
  const found: string[] = [];
  for (const path of ["/demo/jobs", "/demo/settings", "/demo/solve/ahmed-25-coarse", "/demo/repairs/ahmed35-medium-fix/report"]) {
    await open(page, path);
    found.push(...(await page.evaluate((path) => {
      const bg = (el: Element) => getComputedStyle(el).backgroundColor;
      const res: string[] = [];
      const groups = document.querySelectorAll("[role=radiogroup]");
      if (!groups.length) res.push(`${path}: no switch to look at`);
      for (const group of groups) {
        const chosen = group.querySelector("[aria-checked=true]"), other = group.querySelector("[aria-checked=false]");
        if (chosen && other && bg(chosen) === bg(other)) res.push(`${path}: ${group.getAttribute("aria-label")}'s chosen option looks like the rest`);
      }
      const current = document.querySelector("aside [aria-current=page]"), link = document.querySelector("aside a:not([aria-current])");
      if (!current || !link) res.push(`${path}: no sidebar to look at`);
      else if (bg(current) === bg(link)) res.push(`${path}: the sidebar's current screen looks like the rest`);
      const bars = document.querySelectorAll("[role=progressbar]");
      if (path === "/demo/jobs" && !bars.length) res.push(`${path}: no running job's bar to look at`);
      for (const bar of bars) {
        if (bg(bar.firstElementChild!) === bg(bar) || getComputedStyle(bar).borderTopWidth === "0px") res.push(`${path}: a progress bar vanishes`);
      }
      return res;
    }, path)));
  }
  expect(found).toEqual([]);
});

// The same in what pops up, which the test above doesn't open. The theme menu's item under the keys showed by its
// background alone, which high contrast painted over, so the arrow keys moved through the menu unseen. New case's
// chosen mesh size, and its Make case greyed beside Cancel, with why under it, for a name that's taken. And on a
// phone, the line under a Cases row's name.
test("in Windows' high contrast, the theme menu's item under the keys, New case's chosen size and greyed Make case, and a phone's Cases line still show", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "forced colours are emulated in Chromium");
  test.setTimeout(60_000);
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, "/");
  await page.getByRole("button", { name: "Colour theme" }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await page.keyboard.press("ArrowDown");
  const lit = menu.locator("[data-highlighted]");
  await expect(lit).toHaveCount(1);
  expect(await shownBackground(lit), "the item under the keys looks like the rest")
    .not.toBe(await shownBackground(menu.locator("[role=menuitemradio]:not([data-highlighted])").first()));
  expect(await lowContrast(page), "the menu, open").toEqual([]);
  await page.keyboard.press("Escape");

  await pairMock(page);
  const dialog = await newCaseTaken(page);
  const sizes = dialog.getByRole("radiogroup", { name: "Mesh" });
  expect(await shownBackground(sizes.getByRole("radio", { checked: true })), "the chosen size looks like the rest")
    .not.toBe(await shownBackground(sizes.getByRole("radio", { checked: false }).first()));
  const opacity = (l: Locator) => l.evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(await opacity(dialog.getByRole("button", { name: "Make case" })), "Make case doesn't look greyed").toBeLessThan(1);
  expect(await opacity(dialog.getByRole("button", { name: "Cancel", exact: true }))).toBe(1);
  expect(await lowContrast(page), "New case, open").toEqual([]);

  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/demo/cases");
  const line = page.getByRole("main").getByText(/^(Better|Worse): /).first();
  await expect(line).toBeVisible();
  expect(await lowContrast(page), "a phone's Cases").toEqual([]);
});

test("on a short screen the sidebar scrolls as one, its foot after its list, and the Tab brings each item into sight, clear of its top", async ({ page }) => {
  // A laptop's window made short: the sidebar's foot (Settings, the docs, the tour, a first run) once kept its place,
  // and its nine screens scrolled in what was left.
  await page.addInitScript(() => window.localStorage.setItem("md-tour-seen", "1"));
  await page.setViewportSize({ width: 1280, height: 480 });
  await open(page, "/demo/jobs");
  const aside = page.locator("aside");
  const nav = aside.getByRole("navigation", { name: "Main" });
  expect(await nav.evaluate((n) => n.scrollHeight - n.clientHeight), "the list scrolls on its own").toBeLessThanOrEqual(1);
  const buttons = new Set(["Coming next", "Take the tour"]);
  const item = (name: string) => aside.getByRole(buttons.has(name) ? "button" : "link", { name: new RegExp(`^${name}`) });
  const on = ["Overview", "Cases", "Solve", "Repairs", "A/B tests", "Studies", "Pictures", "Results", "Jobs", "Size estimator",
    "Coming next", "Settings", "Documentation", "Take the tour", "Try it on the Ahmed body"];
  // A line under the logo's row once the rest has scrolled under it, as under the top bar; none before.
  const line = () => aside.getByRole("link").first().evaluate((a) => getComputedStyle(a.parentElement!).borderBottomColor);
  expect(await line(), "a line under the logo's row before anything has scrolled").toBe("rgba(0, 0, 0, 0)");
  await aside.getByRole("link").first().focus(); // the logo
  for (const name of on) {
    await page.keyboard.press("Tab");
    await expect(item(name)).toBeFocused();
    expect(await whollyInSight(item(name)), `${name}, as the Tab reaches it`).toBe(true);
  }
  await expect.poll(line, "no line under the logo's row once the rest has scrolled under it").not.toBe("rgba(0, 0, 0, 0)");
  for (const name of on.slice(0, -1).reverse()) {
    await page.keyboard.press("Shift+Tab");
    await expect(item(name)).toBeFocused();
    expect(await whollyInSight(item(name)), `${name}, as the Tab goes back to it`).toBe(true);
  }
});

test("on a phone every control a finger taps is 24 by 24 px or more, but one in a sentence, in its menus too", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const found: string[] = [];
  const menus = await everyScreen(page, async (where) => {
    for (const p of await smallTargets(page)) found.push(`${where}: ${p}`);
  });
  expect(found).toEqual([]);
  expect(menus, "the app's menu and the site's").toBe(2);
});

test("the size sweep finds a control under 24 px, and leaves out one in a sentence, a card's link and a labelled box", async ({ page }) => {
  await page.goto("/docs");
  await page.waitForLoadState("networkidle");
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = ".card-link::after{content:'';position:absolute;inset:0}";
    const box = document.querySelector("main")!.appendChild(document.createElement("div"));
    box.id = "sizes";
    const add = <K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text = "", style = "") => {
      const el = parent.appendChild(document.createElement(tag));
      if (text) el.append(text);
      if (style) el.setAttribute("style", style);
      return el;
    };
    add(box, "button", "Small", "height:20px;padding:0 4px;font-size:12px;line-height:20px");
    const sentence = add(box, "p", "Read the ");
    add(sentence, "a", "limits").setAttribute("href", "/limits");
    sentence.append(" first, or ");
    add(sentence, "button", "change the window");
    sentence.append(" later.");
    const card = add(box, "div", "", "position:relative;padding:16px");
    const link = add(card, "a", "Safety");
    link.href = "/safety";
    link.className = "card-link";
    const label = add(box, "label", "", "display:block;padding:8px");
    add(label, "input", "", "width:14px;height:14px").type = "checkbox";
    label.append(" Mesh");
  });
  const found = await smallTargets(page, "#sizes");
  expect(found).toHaveLength(1);
  expect(found[0]).toMatch(/^button "Small" \d+x20$/);
});

/** Each piece of text in `root` whose size doesn't follow the browser's own text size: with the root element's text
 *  made twice its size, as that setting does, each should be twice its size too, but one sized in px stays as it was
 *  (and so does one in em inside it). */
async function fixedText(page: Page, root = "body"): Promise<string[]> {
  return page.evaluate((root) => {
    const texts: [Element, number][] = [];
    for (const el of document.querySelectorAll(`${root} *`)) {
      if (![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue; // not shown, or only for a screen reader
      texts.push([el, parseFloat(getComputedStyle(el).fontSize)]);
    }
    document.documentElement.style.fontSize = "200%";
    const found = new Set<string>();
    for (const [el, size] of texts) {
      if (parseFloat(getComputedStyle(el).fontSize) < size * 1.9) {
        found.add(`${el.tagName.toLowerCase()} "${el.textContent!.trim().slice(0, 30)}" ${size}px`);
      }
    }
    document.documentElement.style.removeProperty("font-size");
    return [...found];
  }, root);
}

/** What in `root` reaches past the window's right edge (the outermost box, not one in a box that scrolls sideways),
 *  and any text cut off by the box it's in; for the whole page, also whether it scrolls sideways. With `runs`, also
 *  text that runs out of the box it's laid out in, as an unbroken run wider than the box does: a number and its unit,
 *  kept together on one line, in a tile too narrow for them ("0.03344 m²" in a phone's two tiles a row at a large
 *  text size). Text in a box that scrolls sideways is left out, and so is text in a box that hides what overflows it,
 *  which is cut off (said above); so are code, a chart's words and words for a screen reader only. */
async function spills(page: Page, root = "body", runs = false): Promise<string[]> {
  return page.evaluate(({ root, runs }) => {
    const found: string[] = [];
    const sideways = document.documentElement.scrollWidth - innerWidth;
    if (root === "body" && sideways > 0) found.push(`the page scrolls ${sideways} px sideways`);
    const what = (el: Element) => `${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
    const scroller = (el: Element) => {
      for (let up = el.parentElement; up; up = up.parentElement) {
        if (["auto", "scroll"].includes(getComputedStyle(up).overflowX)) return true;
      }
      return false;
    };
    if (runs) {
      // the box a text is laid out in: its nearest element that isn't inline
      const boxOf = (el: Element) => {
        for (let b: Element | null = el; b; b = b.parentElement) {
          const display = getComputedStyle(b).display;
          if (!display.startsWith("inline") && display !== "contents") return b;
        }
        return document.body;
      };
      const hides = (el: Element, box: Element) => {
        for (let up: Element | null = el; up; up = up.parentElement) {
          if (["hidden", "clip"].includes(getComputedStyle(up).overflowX)) return true;
          if (up === box) break;
        }
        return false;
      };
      const texts = document.createTreeWalker(document.querySelector(root) ?? document.body, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node; node = texts.nextNode()) {
        const parent = node.parentElement;
        if (!parent || !node.textContent!.trim() || parent.closest("svg, code, pre, .sr-only") || scroller(parent)) continue;
        const box = boxOf(parent);
        if (hides(parent, box)) continue;
        const b = box.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(node);
        const out = Math.max(0, ...[...range.getClientRects()].filter((r) => r.width >= 1)
          .map((r) => Math.max(r.right - b.right, b.left - r.left)));
        if (out > 1) found.push(`${what(box)} runs ${Math.round(out)} px out of its box`);
      }
    }
    for (const el of document.querySelectorAll<HTMLElement>(`${root} *`)) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      const past = (box: Element | null) => !!box && box.getBoundingClientRect().right > innerWidth + 1;
      if (past(el) && !past(el.parentElement) && !scroller(el)) {
        found.push(`${what(el)} ${Math.round(r.right - innerWidth)} px past the edge`);
      }
      if (["hidden", "clip"].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1 && el.textContent!.trim()) {
        found.push(`${what(el)} cut off`);
      }
    }
    return found;
  }, { root, runs });
}

/** What in `root` is cut off below by a box that hides what overflows it: words in a box whose height is set, made
 *  taller than it. A description cut to a few lines on purpose (a line clamp, the whole of it a tap away, as a failed
 *  job's error in its details) is left out. */
async function cutBelow(page: Page, root = "body"): Promise<string[]> {
  return page.evaluate((root) => {
    const found: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(`${root} *`)) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1 || !el.textContent!.trim()) continue;
      const style = getComputedStyle(el);
      if (!["hidden", "clip"].includes(style.overflowY) || style.getPropertyValue("-webkit-line-clamp") !== "none") continue;
      if (el.scrollHeight > el.clientHeight + 1) found.push(`${el.tagName.toLowerCase()} "${el.textContent!.trim().slice(0, 30)}" cut off below`);
    }
    return found;
  }, root);
}

/** The pictures in `root` drawn narrower or flatter than they were made (their viewBox, or else their width and
 *  height): an icon in a row gives up some of its width to words that wrap beside it, unless it keeps its size. A
 *  picture made to stretch (preserveAspectRatio none) is left out. */
async function squeezed(page: Page, root = "body"): Promise<string[]> {
  return page.evaluate((root) => {
    const found = new Set<string>();
    for (const svg of document.querySelectorAll<SVGSVGElement>(`${root} svg`)) {
      const r = svg.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1 || svg.getAttribute("preserveAspectRatio") === "none") continue;
      const box = svg.viewBox?.baseVal;
      const [w, h] = box && box.width > 0 && box.height > 0 ? [box.width, box.height]
        : [parseFloat(svg.getAttribute("width") ?? ""), parseFloat(svg.getAttribute("height") ?? "")];
      if (!(w > 0 && h > 0) || Math.abs(r.width - (r.height * w) / h) <= 0.5) continue;
      const name = svg.getAttribute("class")?.match(/\blucide-[\w-]+/)?.[0] ?? "svg";
      const near = (svg.parentElement?.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 30);
      found.add(`${name} by "${near}" ${r.width.toFixed(1)}x${r.height.toFixed(1)}, made ${w}x${h}`);
    }
    return [...found];
  }, root);
}

test("with the browser's own text size made larger, every word on every page grows with it", async ({ page }) => {
  test.setTimeout(120_000);
  const found: string[] = [];
  for (const path of SCREENS) {
    await open(page, path);
    for (const p of await fixedText(page)) found.push(`${path}: ${p}`);
  }
  expect(found).toEqual([]);
});

test("the text size sweep finds text that keeps its size in px, and leaves out text in rem or em", async ({ page }) => {
  await open(page, "/docs");
  await page.evaluate(() => {
    const box = document.querySelector("main")!.appendChild(document.createElement("div"));
    box.id = "texts";
    const add = (parent: HTMLElement, text: string, style: string) => {
      const el = parent.appendChild(document.createElement("p"));
      el.append(text);
      el.setAttribute("style", style);
      return el;
    };
    add(box, "In px", "font-size:13px");
    add(box, "In rem", "font-size:0.8125rem");
    add(box, "In em", "font-size:0.9em");
  });
  expect(await fixedText(page, "#texts")).toEqual(['p "In px" 13px']);
});

// The browser's own text size as its settings set it (which moves the rem breakpoints too, as a root style doesn't):
// 200 % on a laptop, Chrome's "Very large" (24 px) on a smaller one, and 150 % on a phone; and a phone, and a folded
// phone's 280 px cover screen, at the default size (a report's tiles sit two to a row only on the phone). At each, the
// app's menu and the site's show in place of the sidebar and the site's links, so they're looked at open too. No text
// runs out of its box either: a number and its unit stay on one line, so a tile's must have room for both (a case's
// "0.03344 m²" ran out of its tile at 390 px and 24 px, and past the screen's edge).
for (const [width, size] of [[1280, 32], [1024, 24], [390, 24], [390, 16], [280, 16]] as const) {
  test(`with the browser's text at ${size} px in a ${width} px window, nothing on a screen or in its menu reaches past the edge, runs out of its box or is cut off, sideways or below, and no icon is squeezed`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "the text size setting is set through Chrome's own protocol");
    test.setTimeout(120_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: size, fixed: Math.round((size * 13) / 16) } });
    await page.setViewportSize({ width, height: 800 });
    const found: string[] = [];
    const menus = await everyScreen(page, async (where) => {
      for (const p of [...(await spills(page, "body", true)), ...(await cutBelow(page)), ...(await squeezed(page))]) found.push(`${where}: ${p}`);
    });
    expect(found).toEqual([]);
    expect(menus, "the app's menu and the site's").toBe(2);
  });
}

/** WCAG 1.4.12's text spacing, as a reader's own style sheet sets it: lines 1.5 times the text's size apart, letters
 *  0.12 times it and words 0.16 times it, and twice it after a paragraph. */
const TEXT_SPACING = "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } " +
  "p { margin-bottom: 2em !important; }";

// A reader's own text spacing on a laptop and on a phone, and there the app's menu and the site's open too: a name
// that doesn't fit goes on to another line, rather than being cut off (as the sidebar's "Try it on the Ahmed body" was).
for (const width of [1280, 390] as const) {
  test(`with a reader's own text spacing (WCAG 1.4.12) in a ${width} px window, nothing reaches past the edge or is cut off`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 800 });
    const found: string[] = [];
    const menus = await everyScreen(page, async (where) => {
      await page.addStyleTag({ content: TEXT_SPACING });
      await page.waitForTimeout(100);
      for (const p of [...(await spills(page)), ...(await cutBelow(page))]) found.push(`${where}: ${p}`);
    });
    expect(found).toEqual([]);
    expect(menus, "the app's menu and the site's, on the phone").toBe(width < 1024 ? 2 : 0);
  });
}

/** The widths at which the page's style sheets change its layout, from 320 px up: each width where one of their media
 *  queries starts or stops applying (Tailwind's breakpoints and the app's own, read from the page, so a new one joins
 *  by itself), in px at the browser's own text size of 16 px. A layout is the same from one to the next, only with more
 *  room, so a page that fits at the narrowest width of each fits all through it. */
async function layoutWidths(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const edges = new Set<number>([320]);
    const px = (n: string, unit: string) => parseFloat(n) * (unit === "px" ? 1 : 16);
    // (min-width: X), (width >= X), (width < X) and "not all and (min-width: X)" change at X; (max-width: X),
    // (width <= X) and (width > X) just past it.
    const RANGE = /\(\s*(min-width|max-width|width\s*(?:>=|<=|<|>))\s*:?\s*([\d.]+)(px|rem|em)\s*\)/g;
    const walk = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSMediaRule) {
          for (const [, how, n, unit] of rule.media.mediaText.matchAll(RANGE)) {
            const x = px(n!, unit!);
            edges.add(/max-width|<=|^width\s*>$/.test(how!.replace(/\s+/g, " ")) ? Math.floor(x) + 1 : Math.ceil(x));
          }
        }
        if ("cssRules" in rule) walk((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        walk(sheet.cssRules);
      } catch { /* another origin's sheet, as a font's: it can't be read, nor does the app lay out with it */ }
    }
    return [...edges].filter((w) => w >= 320).sort((a, b) => a - b);
  });
}

// No page wider than the window at any width from 320 px up (WCAG 1.4.10, and past it): every screen at the
// narrowest width of each of its layouts, and halfway to the next for what grows with the window. The site's header
// was 28 px too wide from 768 px, where all its links showed with its buttons, to about 795 px. Nor does any text run
// out of its box at any of them: a number keeps its unit on its line, so a tile must have room for both at each layout
// (a tile's number is text-xl up to 768 px for that, as a case's four numbers sit four across from 640 px).
test("at the narrowest width of each layout from 320 px up, and halfway to the next, no screen scrolls sideways or has text that runs out of its box", async ({ page }) => {
  test.setTimeout(360_000);
  await open(page, "/");
  const edges = await layoutWidths(page);
  expect(edges, "Tailwind's breakpoints and the app's own").toEqual(expect.arrayContaining([320, 360, 400, 640, 768, 1024, 1280, 1536]));
  const widths = edges.flatMap((w, i) => (i + 1 < edges.length ? [w, Math.round((w + edges[i + 1]!) / 2)] : [w]));
  const found: string[] = [];
  for (const path of SCREENS) {
    await page.setViewportSize({ width: widths[0]!, height: 800 });
    await open(page, path);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const spilt = await spills(page, "body", true);
      if (spilt.length) found.push(`${path} at ${width} px: ${spilt.join("; ")}`);
    }
  }
  expect(found).toEqual([]);
});

test("the spill sweep finds a box past the edge and words cut off, and leaves out a box that scrolls sideways", async ({ page }) => {
  await open(page, "/docs");
  await page.evaluate(() => {
    const box = document.querySelector("main")!.appendChild(document.createElement("div"));
    box.id = "spills";
    const add = (parent: HTMLElement, tag: string, text: string, style: string) => {
      const el = parent.appendChild(document.createElement(tag));
      if (text) el.append(text);
      el.setAttribute("style", style);
      return el;
    };
    add(box, "div", "Too wide", "width:3000px");
    add(add(box, "div", "", "overflow-x:auto;width:200px"), "div", "Scrolls", "width:3000px");
    add(box, "p", "Cut off words", "overflow:hidden;width:40px;white-space:nowrap");
  });
  const found = await spills(page, "#spills");
  expect(found).toHaveLength(2);
  expect(found[0]).toMatch(/^div "Too wide" \d+ px past the edge$/);
  expect(found[1]).toBe('p "Cut off words" cut off');
});

test("the spill sweep finds a number and its unit that run out of their tile, and leaves out ones that wrap, scroll or are cut off", async ({ page }) => {
  await open(page, "/docs");
  await page.evaluate(() => {
    const box = document.querySelector("main")!.appendChild(document.createElement("div"));
    box.id = "runs";
    const add = (parent: HTMLElement, tag: string, text: string, style: string) => {
      const el = parent.appendChild(document.createElement(tag));
      if (text) el.append(text);
      el.setAttribute("style", style);
      return el;
    };
    const tile = "width:110px;font-size:24px";
    add(add(box, "div", "", tile), "span", "0.03344\u00a0m²", ""); // kept on one line: runs out of its tile
    add(box, "div", "0.03344 m²", tile); // a plain space: the unit goes to the next line, inside
    add(add(box, "div", "", "overflow-x:auto;width:110px"), "div", "0.03344 m²", "font-size:24px;white-space:nowrap");
    add(box, "div", "0.03344\u00a0m²", `${tile};overflow:hidden`); // cut off, which the sweep says as that
  });
  const found = await spills(page, "#runs", true);
  expect(found).toHaveLength(2);
  expect(found[0]).toMatch(/^div "0\.03344\sm²" runs \d+ px out of its box$/);
  expect(found[1]).toMatch(/^div "0\.03344\sm²" cut off$/);
});

test("the cut-off-below sweep finds words in a box too short for them, and leaves out one that grows and a description cut to two lines on purpose", async ({ page }) => {
  await open(page, "/docs");
  await page.evaluate(() => {
    const box = document.querySelector("main")!.appendChild(document.createElement("div"));
    box.id = "below";
    const add = (text: string, style: string) => {
      const el = box.appendChild(document.createElement("p"));
      el.append(text);
      el.setAttribute("style", style);
    };
    add("Words in a box too short", "overflow:hidden;height:12px;width:80px");
    add("Words in a box that grows with them", "overflow:hidden;width:80px");
    add("Words cut to two lines on purpose, as a long description is", "overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;width:80px");
  });
  expect(await cutBelow(page, "#below")).toEqual(['p "Words in a box too short" cut off below']);
});

test("the squeeze sweep finds an icon drawn narrower than it is tall, and leaves out the app's icons, a line made wide and a picture made to stretch", async ({ page }) => {
  await open(page, "/docs");
  await page.evaluate(() => {
    const box = document.querySelector("main")!.appendChild(document.createElement("div"));
    box.id = "icons";
    // Each as lucide draws an icon (24 by 24, sized by a class), in a row 120 px wide beside words that wrap.
    const row = (words: string, size: [number, number], attrs: Record<string, string>) => {
      const p = box.appendChild(document.createElement("p"));
      p.setAttribute("style", "display:flex;gap:6px;width:120px");
      const svg = p.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "svg"));
      for (const [k, v] of Object.entries({ width: String(size[0]), height: String(size[1]), viewBox: `0 0 ${size[0]} ${size[1]}`, ...attrs })) {
        svg.setAttribute(k, v);
      }
      p.append(words);
    };
    // One allowed to give way, as an icon would without the app's own rule; one that keeps its size by that rule.
    row("Words that wrap beside it", [24, 24], { class: "lucide lucide-info", style: "width:16px;height:16px;flex-shrink:1" });
    row("Words that wrap beside this one too", [24, 24], { class: "lucide lucide-check", style: "width:16px;height:16px" });
    row("Words that wrap beside a line", [24, 6], { style: "flex-shrink:0" });
    row("Words that wrap beside a picture", [24, 24], { style: "width:16px;height:16px", preserveAspectRatio: "none" });
  });
  const found = await squeezed(page, "#icons");
  expect(found).toHaveLength(1);
  expect(found[0]).toMatch(/^lucide-info by "Words that wrap beside it" [\d.]+x16\.0, made 24x24$/);
});

// A phone with the browser's text at 150 % is as narrow, in rem, as a 260 px window: there, and under 320 px (a folded
// phone's cover screen is 280 px), the bars keep within the window as the logo's name gives way to its mark.
test("on a phone with the browser's text at 150 %, or one under 320 px, each bar fits as the logo shows only its mark", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the text size setting is set through Chrome's own protocol");
  test.setTimeout(60_000);
  const cdp = await page.context().newCDPSession(page);
  const found: string[] = [];
  for (const [width, size, named] of [[390, 16, true], [390, 24, false], [320, 16, true], [280, 16, false]] as const) {
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: size, fixed: Math.round((size * 13) / 16) } });
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/", "/demo"]) { // the public bar, and the app's
      await open(page, path);
      const at = `${width} px at ${size} px, ${path}`;
      for (const p of await spills(page, "header")) found.push(`${at}: ${p}`);
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (sideways > 0) found.push(`${at}: the page scrolls ${sideways} px sideways`);
      // Out of sight or not, the name is still the link's, for a screen reader.
      const bar = page.getByRole("banner");
      await expect(bar.getByRole("link", { name: "Mesh Doctor", exact: true })).toBeVisible();
      const position = await bar.getByText("Mesh Doctor", { exact: true }).evaluate((el) => getComputedStyle(el).position);
      expect(position === "static", `${at}: the name is ${named ? "" : "not "}shown`).toBe(named);
    }
  }
  expect(found).toEqual([]);
});

/** A number and the unit after it with a plain space between them, where a line can break: "0.77" at a line's end and
 *  "mm" on the next, or "98.1" and "%". In `root`'s text, outside code and pictures (a chart's labels never wrap),
 *  with the units keepUnits keeps in the engine's sentences (format.ts); text shown only at other widths (a phone's
 *  facts) or only to a screen reader is read too, and a number and its unit in two tags of one line are one. Each as
 *  the words around it. */
async function unitsApart(page: Page, root = "body"): Promise<string[]> {
  return page.evaluate(({ root, unit }) => {
    const UNIT = new RegExp(unit, "gu");
    const SKIP = "code, pre, kbd, samp, svg, script, style, noscript, textarea";
    const block = (n: Node) => {
      let el = n.parentElement;
      while (el && /^(inline|contents)/.test(getComputedStyle(el).display)) el = el.parentElement;
      return el;
    };
    const found = new Set<string>();
    for (const top of document.querySelectorAll(root)) {
      const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
      let text = "";
      let last: Element | null = null;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.parentElement?.closest(SKIP)) {
          text += "\n";
          last = null;
          continue;
        }
        const b = block(n);
        if (b !== last) text += "\n";
        last = b;
        text += (n as Text).data.replace(/\n/g, " ");
      }
      for (const line of text.split("\n")) {
        for (const m of line.matchAll(UNIT)) found.add(line.slice(Math.max(0, m.index - 24), m.index + m[0].length + 16).trim());
      }
    }
    return [...found];
  }, { root, unit: UNIT_AFTER.source });
}

test("every number on every page and in every dialog keeps its unit on its line, a no-break space between them", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const found: string[] = [];
  await everyScreen(page, async (where) => {
    for (const f of await unitsApart(page)) found.push(`${where}: ${f}`);
  });
  await everyDialog(page, async (where) => {
    for (const f of await unitsApart(page, "[role=dialog]")) found.push(`${where}: ${f}`);
  });
  expect(found).toEqual([]);
});

test("the units sweep finds a number and its unit apart, in two tags too, and leaves out a no-break space, a word, code and two lines", async ({ page }) => {
  await open(page, "/docs");
  await page.evaluate(() => {
    const box = document.querySelector("main")!.appendChild(document.createElement("div"));
    box.id = "units";
    const add = (...parts: (string | [string, string])[]) => {
      const p = box.appendChild(document.createElement("p"));
      for (const x of parts) {
        if (typeof x === "string") p.append(x);
        else p.appendChild(document.createElement(x[0])).append(x[1]);
      }
    };
    add("A layer 0.77 mm thick");
    add(["span", "98.1"], " % of asked");
    add("40\u00a0mm, 3 models, 2 steps");
    add(["code", "sleep 2 s"]);
    add("12");
    add("s");
  });
  expect(await unitsApart(page, "#units")).toEqual(["A layer 0.77 mm thick", "98.1 % of asked"]);
});
