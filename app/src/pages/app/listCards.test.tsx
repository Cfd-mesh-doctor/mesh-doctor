// SPDX-License-Identifier: GPL-3.0-or-later
// On a phone, a list's row is a card that opens as a whole, as the Jobs screen's: one link in it, which stretches over
// the card (its ::after), so a finger can tap anywhere on it rather than on a name 17 px tall. A case it names is a
// second link, over that one and 24 px tall (CaseName.tsx).
import { screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoTransport } from "@/demo/transport";
import { stubPhone } from "@/test/phone";
import { renderScreen } from "@/test/render";
import { AbTests } from "./AbTests";
import { Cases } from "./Cases";
import { Overview } from "./Overview";
import { Pictures } from "./Pictures";
import { Repairs } from "./Repairs";
import { Results } from "./Results";
import { Solve } from "./Solve";

const open = (ui: ReactNode, path: string) => renderScreen(ui, { path, transport: demoTransport(undefined, 0) });

/** A card's own link: the one that stretches over it. */
const own = (card: HTMLElement) => within(card).getAllByRole("link").filter((a) => a.className.includes("max-sm:after:inset-0"));

/** Once the engine's cases are in, as the case a card names is a link only then. */
const casesIn = () => waitFor(() => expect(document.querySelector('a[href^="/demo/cases/"]')).not.toBeNull());

/** The cards of the list named `name`, once it's in, each checked: one link, which stretches over its card, and the
 *  case it names, if any, a link of its own over it, 24 px tall. */
async function cards(name: string): Promise<HTMLElement[]> {
  const items = within(await screen.findByRole("list", { name })).getAllByRole("listitem");
  for (const card of items) {
    expect(own(card), card.textContent ?? "").toHaveLength(1);
    for (const other of within(card).getAllByRole("link").filter((a) => !own(card).includes(a))) {
      expect(other.getAttribute("href"), card.textContent ?? "").toMatch(/^\/demo\/cases\/[^/]+$/);
      expect(other).toHaveClass("max-sm:relative", "max-sm:min-h-6");
    }
    expect(card.className).toMatch(/(^|\s)(max-sm:)?relative(\s|$)/);
    // Anything else in it that takes the focus sits above the link, so a tap reaches it (listCard.ts): under it, a
    // finger can't, and the Tab stops on something a touch screen never shows.
    const others = card.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
    for (const other of others) expect(other.className, `${other.tagName} ${other.textContent ?? ""}`).toMatch(/(^|\s)relative(\s|$)/);
  }
  return items;
}

/** A card's numbers and time, on the line of their own under its name and badge (RowCard's), whole. */
const facts = (card: HTMLElement) => card.querySelector("p.tabular-nums")?.textContent;

describe("on a phone, a list's row is a card that opens as a whole", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("on Repairs: each run's name is the link of its card, with its case and verdict, and no table", async () => {
    stubPhone();
    open(<Repairs />, "/demo/repairs");
    await casesIn();
    const runs = await cards("Repair runs");
    expect(runs).toHaveLength(6);
    expect(screen.queryByRole("table")).toBeNull();
    const card = runs.find((c) => c.textContent?.includes("ahmed25-medium-fix"))!;
    const run = within(card);
    expect(own(card)[0]).toHaveAccessibleName("ahmed25-medium-fix");
    expect(own(card)[0]).toHaveAttribute("href", "/demo/repairs/ahmed25-medium-fix/report");
    // its case, the way to its page
    expect(run.getByRole("link", { name: "ahmed-25-medium" })).toHaveAttribute("href", "/demo/cases/ahmed-25-medium");
    expect(run.getByText("Unchanged")).toBeInTheDocument();
    // its numbers and time on a line of their own, as on every list's card: its cells, its limits and when it finished
    expect(facts(runs.find((c) => c.textContent?.includes("ahmed25-medium-fix"))!))
      .toMatch(/^[\d.]+\sM\scells · (OpenFOAM's|Strict) limits · finished .+ \(.+\)$/);
    // A run that changed some numbers says which, in words, as its badge's hint does on a wider screen.
    const mixed = within(runs.find((c) => c.textContent?.includes("pitzdaily-fix"))!);
    expect(mixed.getByText("2 better, 1 worse")).toBeInTheDocument();
    expect(mixed.getByText("Better: max skewness and min volume ratio. Worse: max non-orthogonality.")).toBeInTheDocument();
    expect(run.queryByText(/^Better: |^Worse: /)).toBeNull(); // one that changed none: its badge says it
  });

  it("on A/B tests: each test's name is the link of its card, with its state", async () => {
    stubPhone();
    open(<AbTests />, "/demo/abtests");
    await casesIn();
    const tests = await cards("A/B tests");
    expect(tests.map((c) => own(c)[0]!.getAttribute("href"))).toEqual(
      expect.arrayContaining(["/demo/abtests/ahmed25-coarse-fix", "/demo/abtests/ahmed25-medium-fix"]),
    );
    expect(screen.queryByRole("table")).toBeNull();
    // a test that has ended: its result in its colour with what it means, then when it finished, on a line of their
    // own; a running one has neither yet
    const [ended, running] = ["ahmed25-coarse-fix", "ahmed25-medium-fix"].map((n) => tests.find((c) => c.textContent?.startsWith(n))!);
    expect(facts(ended!)).toMatch(/^1\.00× about the same · finished .+ \(.+\)$/);
    expect(within(ended!).getByText("1.00×").closest("p")).toHaveClass("tabular-nums");
    expect(facts(running!)).toBeUndefined();
  });

  it("on Pictures: each set's case is the link of its card", async () => {
    stubPhone();
    open(<Pictures />, "/demo/pictures");
    const [set] = await cards("Picture sets");
    expect(within(set!).getByRole("link")).toHaveAttribute("href", "/demo/pictures/ahmed-25-medium/2000");
    expect(screen.queryByRole("table")).toBeNull();
    expect(facts(set!)).toMatch(/^\d+ pictures · made .+ \(.+\)$/); // how many, and when it was made
  });

  it("on Results: each case's name is the link of its card, its verdict beside it and why under it, then its forces and when", async () => {
    stubPhone();
    open(<Results />, "/demo/results");
    const items = await cards("Results");
    const coarse = items.find((c) => c.textContent?.startsWith("ahmed-25-coarse"))!;
    const card = within(coarse);
    expect(card.getByRole("link")).toHaveAttribute("href", "/demo/results/ahmed-25-coarse");
    // its badge beside its name and its line, as every list's card has it
    const head = card.getByRole("link").closest("div")!.parentElement!;
    expect(within(head).getByText("Not converged")).toBeInTheDocument();
    expect(card.getByText("Not converged: plateau/oscillation")).toBeInTheDocument();
    expect(card.getByText("CdA")).toBeInTheDocument(); // its numbers as its results page leads with them
    expect(facts(coarse)).toMatch(/^forces written .+ \(.+\)$/);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("on Solve: each run's name is the link of its card, with where it ended, its state, its cells and when", async () => {
    stubPhone();
    open(<Solve />, "/demo/solve");
    const runs = await cards("Runs");
    expect(runs.map((c) => within(c).getByRole("link").getAttribute("href"))).toEqual(["/demo/solve/ahmed-25-coarse",
      "/demo/solve/ahmed-25-medium", ...[5, 4, 3, 2, 1].map((i) => `/demo/solve/ride-height-${i}`)]);
    expect(runs[0]).toHaveTextContent(/^ahmed-25-coarseSolved to iteration 2,000Solved[\d.,]+\s(M\s)?cells · 4 hours ago \(.+\)$/);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("on Cases: each case's name is the link of its card, its actions over it", async () => {
    stubPhone();
    open(<Cases />, "/demo/cases");
    const items = within(await screen.findByRole("list", { name: "Cases" })).getAllByRole("listitem");
    expect(items).toHaveLength(10);
    for (const card of items) {
      const [own, ...others] = within(card).getAllByRole("link");
      expect(own).toHaveAttribute("href", `/demo/cases/${own!.textContent}`);
      expect(own!.className).toContain("max-sm:after:inset-0");
      expect(card).toHaveClass("relative");
      // its actions, its report and its estimate, over the link that covers the card
      for (const other of [...others, ...within(card).getAllByRole("button")]) expect(other).toHaveClass("relative");
    }
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("on the Overview: a recent job opens its details, a repair run its report or its job", async () => {
    stubPhone();
    open(<Overview />, "/demo");
    await casesIn();
    const jobs = await cards("Recent jobs");
    expect(jobs.length).toBeGreaterThan(0);
    for (const job of jobs) expect(own(job)[0]!.getAttribute("href")).toMatch(/^\/demo\/jobs\?job=/);
    // a repair's names its case, the way to its page
    const repair = jobs.find((c) => c.textContent?.startsWith("ahmed25-fine-strict"))!;
    expect(within(repair).getByRole("link", { name: "ahmed-25-fine" }).parentElement).toHaveTextContent(/^Repair of ahmed-25-fine$/);
    // how long it ran and when it ended, on a line of their own, as on the Jobs screen's cards
    expect(facts(repair)).toMatch(/^6\ss · cancelled .+ \(.+\)$/);
    const runs = await cards("Repair runs");
    expect(runs).toHaveLength(6);
    // As on the Repairs screen: a run's name is the link that covers its card, its case a link of its own, then its
    // cells and when it finished.
    const run = runs.find((c) => c.textContent?.includes("ahmed25-medium-fix"))!;
    expect(own(run)[0]).toHaveAccessibleName("ahmed25-medium-fix");
    expect(own(run)[0]).toHaveAttribute("href", "/demo/repairs/ahmed25-medium-fix/report");
    expect(within(run).getByRole("link", { name: "ahmed-25-medium" })).toHaveAttribute("href", "/demo/cases/ahmed-25-medium");
    expect(facts(run)).toMatch(/^[\d.]+\sM\scells · finished .+ \(.+\)$/);
    expect(within(runs.find((c) => c.textContent?.includes("ahmed35-medium-fix"))!)
      .getByText("Better: concave cells, max non-orthogonality, min face weight and min volume ratio.")).toBeInTheDocument();
  });

  it.each([
    ["Repairs", <Repairs key="r" />, "/demo/repairs", ["Run", "Verdict", "Cells", "Limits", "Finished", "Open"], "Cells"],
    ["A/B tests", <AbTests key="a" />, "/demo/abtests", ["Test", "State", "Repaired ÷ original", "Finished", "Open"], "Repaired ÷ original"],
    ["Pictures", <Pictures key="p" />, "/demo/pictures", ["Set", "State", "Pictures", "Made", "Open"], "Pictures"],
  ] as const)("on a wider screen, %s lists its rows in every list's order, its numbers right-aligned and Open last", async (_, ui, path, heads, numbers) => {
    open(ui, path);
    const table = within(await screen.findByRole("table"));
    expect(table.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(heads);
    expect(table.getByRole("columnheader", { name: numbers })).toHaveClass("text-right", "tabular-nums");
    expect(table.getAllByRole("columnheader").at(-1)).toHaveClass("text-right");
  });

  it("on a wider screen, the Overview's recent jobs and repair runs list their rows in every list's order", async () => {
    open(<Overview />, "/demo");
    for (const [card, heads, numbers] of [
      ["Recent jobs", ["Job", "State", "Duration", "Started", "Actions"], "Duration"],
      ["Repair runs", ["Run", "Verdict", "Cells", "Finished", "Open"], "Cells"],
    ] as const) {
      const table = within(await within(await screen.findByRole("region", { name: card })).findByRole("table"));
      expect(table.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(heads);
      expect(table.getByRole("columnheader", { name: numbers })).toHaveClass("text-right", "tabular-nums");
      expect(table.getAllByRole("columnheader").at(-1)).toHaveClass("text-right");
    }
    // A job's name opens its details, and its action where its run shows; a run's name and Open, its report.
    const jobs = within(screen.getByRole("region", { name: "Recent jobs" }));
    const job = jobs.getByRole("link", { name: "ahmed35-medium-fix" }).closest("tr")!;
    expect(within(job).getByRole("link", { name: "ahmed35-medium-fix" })).toHaveAttribute("href", expect.stringMatching(/^\/demo\/jobs\?job=/));
    expect(within(job).getByRole("link", { name: "Report of ahmed35-medium-fix" }))
      .toHaveAttribute("href", "/demo/repairs/ahmed35-medium-fix/report");
    const run = within(screen.getByRole("region", { name: "Repair runs" })).getByRole("link", { name: "ahmed35-medium-fix" }).closest("tr")!;
    expect(within(run).getByRole("link", { name: "ahmed35-medium-fix" })).toHaveAttribute("href", "/demo/repairs/ahmed35-medium-fix/report");
    expect(within(run).getByRole("link", { name: "Report of ahmed35-medium-fix" })).toHaveAttribute("href", "/demo/repairs/ahmed35-medium-fix/report");
  });

  it("on a wider screen, a run's verdict keeps its hint, which the Tab reaches, and no words of its own", async () => {
    open(<Repairs />, "/demo/repairs");
    const row = (await screen.findByText("pitzdaily-fix")).closest("tr")!;
    expect(within(row).getByText("2 better, 1 worse").parentElement).toHaveAttribute("tabindex", "0");
    expect(within(row).queryByText(/^Better: /)).toBeNull();
  });
});
