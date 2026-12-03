// SPDX-License-Identifier: GPL-3.0-or-later
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_TEMPLATES, demoTransport } from "@/demo/transport";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import { savePairing } from "@/engine/pairing";
import { formatDateTime, formatRelative } from "@/lib/format";
import { DOCS } from "@/lib/site";
import { FIRST_RUN_SETUP } from "@/pages/install/commands";
import { stubPhone } from "@/test/phone";
import { renderScreen } from "@/test/render";
import { said } from "@/test/said";
import { Cases } from "./Cases";

const path = "/demo/cases";
/** The demo's cases: ahmed-25-coarse, -fine and -medium, ahmed-35-medium, pitzDaily and its study's ride-height-1 to -5. */
const open = (at: string) => renderScreen(<Cases />, { path, at, transport: demoTransport(undefined, 0) });
/** The table's rows, without its head. */
const rows = () => screen.getAllByRole("row").slice(1);

describe("the Cases screen", () => {
  it("keeps what's typed in its filter box in the address, so a reload or a link keeps it, and says what it found", async () => {
    const { router } = open(`${path}?q=pitz`);
    expect(await screen.findByText("1 of 10 cases")).toBeInTheDocument();
    const box = screen.getByRole("searchbox", { name: "Filter cases" });
    expect(box).toHaveValue("pitz");
    expect(rows()).toHaveLength(1);

    await userEvent.clear(box);
    expect(router.state.location.search).toBe("");
    expect(rows()).toHaveLength(10);

    await userEvent.type(box, "ahmed-25");
    expect(router.state.location.search).toBe("?q=ahmed-25");
    expect(screen.getByText("3 of 10 cases")).toBeInTheDocument();
    expect(rows()).toHaveLength(3);
    // and a screen reader hears it once the typing stops, as the box keeps the focus
    await waitFor(() => expect(said()).toBe("3 of 10 cases"), { timeout: 2000 });
  });

  it("puts the cursor in its filter box on “/”, as the site's search boxes do", async () => {
    const user = userEvent.setup();
    open(path);
    expect(await screen.findByText("10 of 10 cases")).toBeInTheDocument();
    const box = screen.getByRole("searchbox", { name: "Filter cases" });
    expect(box).toHaveAttribute("aria-keyshortcuts", "/");
    await user.keyboard("/");
    expect(box).toHaveFocus();
    expect(box).toHaveValue("");
  });
});

/** Opens the Cases screen of your own engine, paired, with these cases, or whose cases don't load (null); and with
 * these repair runs (none by default), runs that never come (null), or runs that don't load ("broken"). */
function ownEngine(cases: string[] | null, at = "/app/cases", runs: unknown[] | null | "broken" = []) {
  savePairing({ engine: "http://localhost:8765", key: "TestKey_0123456789abcdefghijklmnopqrstuvwxy", paired: "2026-11-22T12:00:00Z" });
  const asked: string[] = [];
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(_method: string, path: string) => {
      const route = path.split("?")[0]!;
      asked.push(route);
      if (route === "/repairs" && runs === null) return new Promise<T>(() => {});
      if (route === "/repairs" && runs !== "broken") return { items: runs } as T;
      if (route === "/cases" && cases) return { items: cases } as T;
      throw new EngineError("internal", "internal error; details are in the server window", 500);
    },
  };
  return { ...renderScreen(<Cases />, { path: "/app/cases", at, transport }), asked };
}
/** Your own engine, paired, with a case you made (mine), one Mesh Doctor made from the wheel and wing template at a
 *  wing angle of its own (wing-8), and a copy of that one. */
function madeEngine() {
  savePairing({ engine: "http://localhost:8765", key: "TestKey_0123456789abcdefghijklmnopqrstuvwxy", paired: "2026-11-22T12:00:00Z" });
  const settings = { speed: 15, aoa: 8, clearance: 50, sink: 5 };
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(_method: string, path: string) => {
      const route = path.split("?")[0]!;
      if (route === "/repairs") return { items: [] } as T;
      if (route === "/templates") return structuredClone(DEMO_TEMPLATES) as T;
      if (route === "/cases") {
        return { items: ["mine", "wing-8", "wing-8-copy"], made: {
          "wing-8": { template: "wheel-wing", size: "medium", settings },
          "wing-8-copy": { copyOf: "wing-8", template: "wheel-wing", size: "medium", settings },
        } } as T;
      }
      throw new EngineError("internal", "internal error; details are in the server window", 500);
    },
  };
  return renderScreen(<Cases />, { path: "/app/cases", transport });
}
/** A finished repair run of a case, with no verdict. */
const run = (name: string, source: string) =>
  ({ name, finished: "2026-11-21 12:05:00", nCells: 1000, profile: "openfoam", source, status: {}, verdict: null });
/** The table row of the case with this name. */
const caseRow = (name: string) => rows().find((r) => within(r).queryByText(name, { exact: true }))!;
/** A phone's card of the case with this name: its name is the card's link. */
const caseCard = (name: string) => within(screen.getByRole("link", { name }).closest("li")!);
const COPY = /^Copy repair command/;

describe("a case Mesh Doctor made", () => {
  it("says under its name what from: its template, with the settings that differ from the template's own", async () => {
    madeEngine();
    expect(await screen.findByText("Made from the Wheel and front wing template (wing angle 8°)")).toBeInTheDocument();
    expect(within(caseRow("wing-8")).getByText("Made from the Wheel and front wing template (wing angle 8°)"))
      .toBeInTheDocument();
    // A copy names the case it copies as the link to that case's page.
    const of = within(caseRow("wing-8-copy")).getByRole("link", { name: "wing-8" });
    expect(of).toHaveAttribute("href", "/app/cases/wing-8");
    expect(of.parentElement).toHaveTextContent(/^A copy of wing-8$/);
    expect(within(caseRow("mine")).queryByText(/^(Made from|A copy of) /)).toBeNull();          // a case you made
  });
});

describe("the Cases screen of your own engine", () => {
  it("with no cases, says where the engine looks and how to point it at another folder", async () => {
    ownEngine([]);
    expect(await screen.findByRole("heading", { name: "No cases found" })).toBeInTheDocument();
    // No filter box over it, nor 0 of 0 cases: there's nothing to filter, and its first step comes first.
    expect(screen.queryByRole("searchbox", { name: "Filter cases" })).toBeNull();
    expect(screen.queryByText(/ of 0 cases$/)).toBeNull();
    expect(screen.getByRole("button", { name: "Copy “MESHDOCTOR_CASES=~/cases meshdoctor serve”" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    // ...and how to get a first case: New case on Solve makes one from a template, or the README's First run sets up
    // the motorBike tutorial where the engine looks.
    expect(screen.getByRole("link", { name: "New case" })).toHaveAttribute("href", "/app/solve");
    const firstRun = screen.getByRole("link", { name: "First run" });
    expect(firstRun).toHaveAttribute("href", DOCS.firstRun);
    expect(firstRun).toHaveAttribute("target", "_blank");
    expect(firstRun.closest("p")).toHaveTextContent(
      "Or, to try Mesh Doctor on OpenFOAM's motorBike tutorial, run these in a WSL or Linux terminal: they " +
      "copy it into $FOAM_RUN, where the engine looks, and mesh it, which takes a few minutes. The README's First run " +
      "has the rest.");
    // ...with its set-up lines to copy, as Where to start gives them: the README's own (commands.test.ts).
    const setup = screen.getByText((_, el) => el?.tagName === "CODE" && el.textContent === FIRST_RUN_SETUP.join("\n"));
    expect(within(setup.closest("div")!).getByRole("button", { name: /^Copy/ })).toBeInTheDocument();
  });

  it("whose cases didn't load says so under the message that says why, not that nothing matches the filter", async () => {
    ownEngine(null, "/app/cases?q=wing");
    expect(await screen.findByRole("heading", { name: "The cases didn't load" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("The engine hit an error");
    expect(screen.queryByRole("heading", { name: "No case matches" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "No cases found" })).toBeNull();
    expect(screen.queryByRole("searchbox", { name: "Filter cases" })).toBeNull(); // nothing for it to filter
  });

  it("counts one case as “1 of 1 case”, and none shown of it as “0 of 1 case”", async () => {
    ownEngine(["wing"]);
    expect(await screen.findByText("1 of 1 case")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox", { name: "Filter cases" }), "pitz");
    expect(screen.getByText("0 of 1 case")).toBeInTheDocument();
  });

  it("gives each case its own repair command, naming the copy with a name no run has yet", async () => {
    ownEngine(["wing", "pitz", "my case"], undefined, [run("wing-fix", "wing"), run("pitz-fix-2", "pitz")]);
    // wing-fix is taken (the repair would replace it), pitz-fix isn't
    expect(await screen.findByRole("button", { name: "Copy repair command: meshdoctor full wing wing-fix-2" }))
      .toBeInTheDocument();
    expect(within(caseRow("wing")).getAllByRole("button", { name: COPY })).toHaveLength(1);
    expect(within(caseRow("pitz")).getByRole("button", { name: "Copy repair command: meshdoctor full pitz pitz-fix" }))
      .toBeInTheDocument();
    // The engine finds a case by its name only when that is a plain folder name: none for this one.
    expect(within(caseRow("my case")).queryByRole("button", { name: COPY })).toBeNull();
  });

  it("copies the command, then says it did", async () => {
    const user = userEvent.setup(); // its clipboard stands in for the browser's
    ownEngine(["wing"]);
    const button = await screen.findByRole("button", { name: "Copy repair command: meshdoctor full wing wing-fix" });
    // focused, its tip shows the command, kept whole on a line where the tip can hold it (InlineCode)
    act(() => button.focus());
    const [tip] = await screen.findAllByText("meshdoctor full wing wing-fix", { selector: "code" });
    expect(tip).toHaveClass("code-box");
    await user.click(button);
    expect(await navigator.clipboard.readText()).toBe("meshdoctor full wing wing-fix");
    expect(await screen.findByRole("button", { name: "Copied" })).toBe(button);
  });

  it("offers no command until the runs are known, as the copy's name must be one no run has", async () => {
    ownEngine(["wing"], undefined, null); // the runs never come
    expect(await screen.findByText("1 of 1 case")).toBeInTheDocument();
    expect(screen.getAllByText("…").length).toBeGreaterThan(0); // still loading
    expect(screen.queryByRole("button", { name: COPY })).toBeNull();
  });

  it("offers no command when the runs didn't load", async () => {
    ownEngine(["wing"], undefined, "broken");
    expect(await screen.findByText("1 of 1 case")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("…")).toBeNull()); // the runs have answered
    expect(screen.queryByRole("button", { name: COPY })).toBeNull();
  });

  it("says when the repair runs didn't load, and why, rather than that no case was repaired", async () => {
    const { asked } = ownEngine(["wing"], undefined, "broken");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The engine hit an error"); // why, at the top
    expect(screen.getByText("· repair runs didn't load")).toBeInTheDocument(); // and what, next to the count
    expect(screen.getByText("1 of 1 case")).toBeInTheDocument();
    // Unknown, not none: not 0 in the Repair runs column, but a dash.
    expect(within(caseRow("wing")).getAllByRole("cell")[2]).toHaveTextContent(/^–$/);
    // Try again asks again for the runs alone: the cases loaded.
    const count = (route: string) => asked.filter((r) => r === route).length;
    const [cases, runs] = [count("/cases"), count("/repairs")];
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(count("/repairs")).toBe(runs + 1));
    expect(count("/cases")).toBe(cases);
  });

  it("says nothing failed when the runs load, and counts them", async () => {
    ownEngine(["wing", "cyl"], undefined, [run("wing-fix", "wing")]);
    // in every list's order: its name, its latest verdict, its repair runs and cells, right-aligned in tabular figures,
    // when it was last repaired (the exact time, which a screen reader says after it), and its actions last
    await waitFor(() => expect(within(caseRow("wing")).getAllByRole("cell")[2]).toHaveTextContent(/^1$/));
    const cells = within(caseRow("wing")).getAllByRole("cell");
    expect(cells.map((c) => c.textContent)).toEqual([
      "wing1,000 cells · Estimate", "No verdict", "1", "1,000Estimate", expect.any(String),
      "Repair…Copy repair commandCopied",
    ]);
    expect(cells[4]).toHaveTextContent(`${formatRelative("2026-11-21 12:05:00")} (${formatDateTime("2026-11-21 12:05:00")})`);
    expect(cells[2]).toHaveClass("text-right", "tabular-nums");
    expect(screen.getByRole("columnheader", { name: "Repair runs" })).toHaveClass("text-right", "tabular-nums");
    expect(within(caseRow("cyl")).getAllByRole("cell")[2]).toHaveTextContent(/^0$/); // never repaired
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/didn't load/)).toBeNull();
  });

  it("says “No verdict”, in words, for a latest run with none, where a case never repaired keeps its dash", async () => {
    ownEngine(["wing", "cyl"], undefined, [run("wing-fix", "wing")]);
    expect(await screen.findByText("No verdict")).toBeInTheDocument();
    expect(within(caseRow("wing")).getAllByRole("cell")[1]).toHaveTextContent(/^No verdict$/);
    expect(within(caseRow("wing")).queryByRole("link", { name: "Report of wing-fix" })).toBeNull(); // nothing to report
    expect(within(caseRow("cyl")).getAllByRole("cell")[1]).toHaveTextContent(/^–$/);
  });

  it("says how to repair a case: its Repair button and the Jobs screen, or its command in a terminal", async () => {
    ownEngine(["wing"]);
    expect(await screen.findByText(/To repair one, press Repair… in its row and follow the job on the Jobs screen, or copy/))
      .toHaveTextContent(/copy its repair command and run it in a WSL or Linux terminal\. The run shows up here when it finishes\.$/);
    expect(await screen.findByRole("button", { name: "Repair wing…" })).toBeInTheDocument();
  });
});

describe("the demo's Cases screen", () => {
  it("gives each case its Repair button and its command too", async () => {
    open(path);
    // The demo's runs are named ahmed25-medium-fix, pitzdaily-fix and so on: other names than these.
    expect(await screen.findByRole("button", { name: "Copy repair command: meshdoctor full pitzDaily pitzDaily-fix" }))
      .toBeInTheDocument();
    expect(within(caseRow("ahmed-25-medium")).getByRole("button", { name: COPY }))
      .toHaveAccessibleName("Copy repair command: meshdoctor full ahmed-25-medium ahmed-25-medium-fix");
    expect(screen.getAllByRole("button", { name: COPY })).toHaveLength(10);
    expect(screen.getAllByRole("button", { name: /^Repair / })).toHaveLength(10);
  });
});

// On a phone each case is a card in every list's order; a verdict's hint (which numbers its run made better or worse)
// doesn't open on a tap, so the card says it in words.
describe("the demo's Cases screen on a phone", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const PITZ = "Better: max skewness and min volume ratio. Worse: max non-orthogonality.";

  it("says on a case's card which numbers its latest run changed, with its badge no Tab stop of its own", async () => {
    stubPhone();
    open(path);
    expect(await screen.findByText(PITZ)).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
    const pitz = caseCard("pitzDaily");
    expect(pitz.getByText(PITZ)).toBeVisible();
    expect(pitz.getByText("2 better, 1 worse").closest("[tabindex]")).toBeNull(); // a hint a tap wouldn't open
    expect(caseCard("ahmed-35-medium").getByText(/^Better: .+\.$/)).toBeVisible();
    // An unchanged run made nothing better or worse: its badge says all there is.
    expect(caseCard("ahmed-25-coarse").getByText("Unchanged")).toBeVisible();
    expect(caseCard("ahmed-25-coarse").queryByText(/^(Better|Worse): /)).toBeNull();
  });

  it("gives a case's runs, its cells and when it was last repaired on a line of their own, its actions last", async () => {
    stubPhone();
    ownEngine(["wing", "cyl"], undefined, [run("wing-fix", "wing")]);
    const wing = within((await screen.findByRole("link", { name: "wing" })).closest("li")!);
    expect(await wing.findByText(/^1 run · 1,000 cells · repaired$/)).toHaveTextContent(
      `1 run · 1,000 cells · repaired ${formatRelative("2026-11-21 12:05:00")} (${formatDateTime("2026-11-21 12:05:00")})`);
    expect(wing.getByText("No verdict")).toBeInTheDocument(); // beside its name
    expect(wing.getByRole("button", { name: "Repair wing…" })).toBeInTheDocument();
    expect(wing.getByRole("link", { name: "Size estimate for wing" })).toBeInTheDocument();
    const cyl = within(screen.getByRole("link", { name: "cyl" }).closest("li")!);
    expect(cyl.getByText("Not repaired yet")).toBeInTheDocument();
    expect(cyl.queryByText("No verdict")).toBeNull(); // no badge for a case never repaired
  });

  it("but on a computer's screen leaves them to its badge's hint, which a pointer or the Tab opens", async () => {
    open(path);
    expect(await screen.findByText("2 better, 1 worse")).toBeVisible();
    const pitz = caseRow("pitzDaily");
    expect(within(pitz).queryByText(PITZ)).toBeNull();
    expect(within(pitz).getByText("2 better, 1 worse").closest("[tabindex]")).toHaveAttribute("tabindex", "0");
  });
});
