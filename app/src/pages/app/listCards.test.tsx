// SPDX-License-Identifier: GPL-3.0-or-later
// On a phone, a list's row is a card that opens as a whole, as the Jobs screen's: one link in it, which stretches over
// the card (its ::after), so a finger can tap anywhere on it rather than on a name 17 px tall.
import { screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoTransport } from "@/demo/transport";
import { stubPhone } from "@/test/phone";
import { renderScreen } from "@/test/render";
import { AbTests } from "./AbTests";
import { Overview } from "./Overview";
import { Pictures } from "./Pictures";
import { Repairs } from "./Repairs";

const open = (ui: ReactNode, path: string) => renderScreen(ui, { path, transport: demoTransport(undefined, 0) });

/** The cards of the list named `name`, once it's in, each checked: one link, which stretches over its card. */
async function cards(name: string): Promise<HTMLElement[]> {
  const items = within(await screen.findByRole("list", { name })).getAllByRole("listitem");
  for (const card of items) {
    const links = within(card).getAllByRole("link");
    expect(links, card.textContent ?? "").toHaveLength(1);
    expect(links[0]!.className).toContain("max-sm:after:inset-0");
    expect(card.className).toMatch(/(^|\s)(max-sm:)?relative(\s|$)/);
    // Anything else in it that takes the focus sits above the link, so a tap reaches it (listCard.ts): under it, a
    // finger can't, and the Tab stops on something a touch screen never shows.
    const others = card.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
    for (const other of others) expect(other.className, `${other.tagName} ${other.textContent ?? ""}`).toMatch(/(^|\s)relative(\s|$)/);
  }
  return items;
}

describe("on a phone, a list's row is a card that opens as a whole", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("on Repairs: each run's name is the link of its card, with its case and verdict, and no table", async () => {
    stubPhone();
    open(<Repairs />, "/demo/repairs");
    const runs = await cards("Repair runs");
    expect(runs).toHaveLength(6);
    expect(screen.queryByRole("table")).toBeNull();
    const run = within(runs.find((c) => c.textContent?.includes("ahmed25-medium-fix"))!);
    expect(run.getByRole("link")).toHaveAccessibleName("ahmed25-medium-fix");
    expect(run.getByRole("link")).toHaveAttribute("href", "/demo/repairs/ahmed25-medium-fix/report");
    expect(run.getByText("ahmed-25-medium")).toBeInTheDocument(); // its case
    expect(run.getByText("Unchanged")).toBeInTheDocument();
    // A run that changed some numbers says which, in words, as its badge's hint does on a wider screen.
    const mixed = within(runs.find((c) => c.textContent?.includes("pitzdaily-fix"))!);
    expect(mixed.getByText("2 better, 1 worse")).toBeInTheDocument();
    expect(mixed.getByText("Better: max skewness and min volume ratio. Worse: max non-orthogonality.")).toBeInTheDocument();
    expect(run.queryByText(/^Better: |^Worse: /)).toBeNull(); // one that changed none: its badge says it
  });

  it("on A/B tests: each test's name is the link of its card, with its state", async () => {
    stubPhone();
    open(<AbTests />, "/demo/abtests");
    const tests = await cards("A/B tests");
    expect(tests.map((c) => within(c).getByRole("link").getAttribute("href"))).toEqual(
      expect.arrayContaining(["/demo/abtests/ahmed25-coarse-fix", "/demo/abtests/ahmed25-medium-fix"]),
    );
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("on Pictures: each set's case is the link of its card", async () => {
    stubPhone();
    open(<Pictures />, "/demo/pictures");
    const [set] = await cards("Picture sets");
    expect(within(set!).getByRole("link")).toHaveAttribute("href", "/demo/pictures/ahmed-25-medium/2000");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("on the Overview: a recent job opens its details, a repair run its report or its job", async () => {
    stubPhone();
    open(<Overview />, "/demo");
    const jobs = await cards("Recent jobs");
    expect(jobs.length).toBeGreaterThan(0);
    for (const job of jobs) expect(within(job).getByRole("link").getAttribute("href")).toMatch(/^\/demo\/jobs\?job=/);
    const runs = await cards("Repair runs");
    expect(runs).toHaveLength(6);
    expect(within(runs.find((c) => c.textContent?.includes("ahmed25-medium-fix"))!).getByRole("link"))
      .toHaveAccessibleName("Report of ahmed25-medium-fix");
    expect(within(runs.find((c) => c.textContent?.includes("ahmed35-medium-fix"))!)
      .getByText("Better: concave cells, max non-orthogonality, min face weight and min volume ratio.")).toBeInTheDocument();
  });

  it("on a wider screen, a run's verdict keeps its hint, which the Tab reaches, and no words of its own", async () => {
    open(<Repairs />, "/demo/repairs");
    const row = (await screen.findByText("pitzdaily-fix")).closest("tr")!;
    expect(within(row).getByText("2 better, 1 worse").parentElement).toHaveAttribute("tabindex", "0");
    expect(within(row).queryByText(/^Better: /)).toBeNull();
  });
});
