// SPDX-License-Identifier: GPL-3.0-or-later
// A case's own page (/cases/:name): its results (the numbers its results page leads with), its mesh and repair runs, its solve, its pictures and its A/B tests,
// each leading to the screen that has all of it; a case the engine doesn't have; a case you made, with what Mesh Doctor
// made from it; and an engine too old for a part's list, or one that fails, which leaves the other parts as they are.
// Its aero balance: its axles, set in a form (POST /cases/{case}/axles, API 1.28) or cleared, the demo's that can't be.
// Its wall layers (GET /walls/{case}, API 1.29): a table of its walls, a phone's cards, the engine's warnings, and why
// a case has none to show; each wall's first layer and its y+ estimated before a run (API 1.32), against the range its
// treatment needs, with the plate it comes from. Its y+ (GET /yplus/{case}, API 1.30): each wall's against the range
// its treatment needs, Work out y+ starting a yplus job, the job at work or failed, and an engine too old for it. Its
// domain size (GET /domain/{case}, API 1.34): each measure against its usual limit, a phone's cards, the engine's
// warnings and notes, and a 2D case it doesn't check.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import recordedYplus from "@/demo/yplus.json";
import { demoTransport } from "@/demo/transport";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import recordedMedium from "@/demo/results-medium.json";
import type { CaseResults, Domain, Job, Walls, YPlus } from "@/engine/types";
import { formatDateTime, formatRelative, keepUnits } from "@/lib/format";
import { stubPhone } from "@/test/phone";
import { renderScreen } from "@/test/render";
import { CasePage } from "./CasePage";

/** An engine that answers each route in `answers` (its query left out), throws an EngineError given for one, and
 *  answers any other route, or one given as undefined, as one it lacks. */
function engine(answers: Record<string, unknown>): Transport {
  return {
    kind: "engine",
    scope: "test",
    request: async <T,>(_m: string, p: string) => {
      const route = p.split("?")[0]!;
      const a = answers[route];
      if (a === undefined) throw new EngineError("not-found", `no route ${route}`, 404);
      if (a instanceof EngineError) throw a;
      return structuredClone(a) as T;
    },
  };
}

/** Every list the page asks for, empty: a case you made, never repaired, solved or pictured. */
const EMPTY = {
  "/repairs": { items: [] }, "/jobs": { items: [] }, "/runs": { items: [] }, "/results": { items: [], waiting: [] },
  "/pictures": { items: [] }, "/abtests": { items: [] }, "/variants": { items: [] },
};

const open = (name: string, answers: Record<string, unknown>) =>
  renderScreen(<CasePage />, { path: "/app/cases/:name", at: `/app/cases/${name}`, transport: engine(answers) });

const href = (link: HTMLElement) => link.getAttribute("href");

const MINUS = String.fromCharCode(0x2212);

/** An engine as `engine`'s that keeps what it is asked (method, route, body) and takes a case's axles: POST
 *  /cases/{case}/axles puts them in its cases list, /axles/delete takes them out; or refuses both with `refuse`. */
function axlesEngine(answers: Record<string, unknown>, refuse?: EngineError) {
  const asked: { method: string; path: string; body?: unknown }[] = [];
  const cases = answers["/cases"] as { axles?: Record<string, unknown> };
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(method: string, p: string, body?: unknown) => {
      const route = p.split("?")[0]!;
      asked.push(body === undefined ? { method, path: route } : { method, path: route, body });
      const m = /^\/cases\/([^/]+)\/axles(\/delete)?$/.exec(route);
      if (method === "POST" && m) {
        if (refuse) throw refuse;
        const name = decodeURIComponent(m[1]!);
        if (m[2]) {
          delete cases.axles![name];
          return { case: name, deleted: true } as T;
        }
        cases.axles![name] = body;
        return { case: name, ...(body as object) } as T;
      }
      const a = answers[route];
      if (a === undefined) throw new EngineError("not-found", `no route ${route}`, 404);
      if (a instanceof EngineError) throw a;
      return structuredClone(a) as T;
    },
  };
  return { transport, posts: () => asked.filter((a) => a.method === "POST") };
}

/** The line under a part's title, whole: its words and the time in it. */
const lineOf = (part: HTMLElement) => part.querySelector("h2")!.closest("div")!.nextElementSibling!.textContent;

/** A part's value, by its label. */
const valueOf = (part: HTMLElement, label: string) => within(part).getByText(label).nextElementSibling;

/** The numbers a part leads with, as its terms read: each one's label, value and note. */
const leadOf = (part: HTMLElement) => Array.from(part.querySelectorAll("dl > div"))
  .map((cell) => Array.from(cell.children).map((c) => c.textContent!.replace(/\u00a0/g, " ")));

describe("a case's own page", () => {
  it("shows the demo's medium Ahmed body whole: its results, repair, run, pictures and A/B test, each a link on", async () => {
    renderScreen(<CasePage />, {
      path: "/demo/cases/:name", at: "/demo/cases/ahmed-25-medium", transport: demoTransport(undefined, 0),
    });
    expect(await screen.findByRole("heading", { level: 1, name: "ahmed-25-medium" })).toBeInTheDocument();
    expect(await screen.findByText(/^Made from the .+ template · .+ cells · recorded demo$/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Cases" }).map(href)).toEqual(["/demo/cases"]);

    // Its results over the judge's window, with its numbers.
    expect(href(await screen.findByRole("link", { name: "Its results" }))).toBe("/demo/results/ahmed-25-medium");
    expect(href(screen.getByRole("link", { name: "Compare…" }))).toBe("/demo/compare?a=ahmed-25-medium");
    // as its results page leads with them: a half model's doubled for the whole car, and said so
    const results = screen.getByRole("heading", { level: 2, name: "Results" }).closest("section")!;
    expect(lineOf(results)).toBe("Steady · iterations 0 to 2,000 · over the judge's window · a half model, doubled for the whole car");
    expect(leadOf(results)).toEqual([
      ["ClA (lift)", "0.03307 m²", "± 0.00013 m² · drift 0.4 %"],
      ["CdA", "0.03138 m²", "± 0.000034 m² · drift 0.1 %"],
      ["ClA/CdA", "1.05", "± 0.0043 · its lift over its drag"],
      ["Aero balance (front)", "23.2 %", "± 0.022 points · centre of pressure 0.802 m behind the front axle"],
    ]);

    // Its repair run, to its report.
    const repairs = await screen.findByRole("list", { name: "Repair runs of ahmed-25-medium" });
    expect(href(within(repairs).getByRole("link", { name: "Report of ahmed25-medium-fix" })))
      .toBe("/demo/repairs/ahmed25-medium-fix/report");
    expect(screen.getByRole("button", { name: "Repair…" })).toBeInTheDocument();

    // Its solve run, and the pictures made of it.
    expect(href(await screen.findByRole("link", { name: "Its run" }))).toBe("/demo/solve/ahmed-25-medium");
    const sets = await screen.findByRole("list", { name: "Sets of pictures of ahmed-25-medium" });
    expect(href(within(sets).getByRole("link", { name: "Written time 2000" }))).toBe("/demo/pictures/ahmed-25-medium/2000");
    expect(within(sets).getByText("5 pictures")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Make pictures…" })).toBeInTheDocument();

    // The A/B test of its repair.
    const tests = await screen.findByRole("list", { name: "A/B tests of ahmed-25-medium" });
    expect(href(within(tests).getByRole("link", { name: "ahmed25-medium-fix" }))).toBe("/demo/abtests/ahmed25-medium-fix");
  });

  it("leads its results with a whole model's numbers as they are, and its balance's axles to set below", async () => {
    const wing = { ...structuredClone(recordedMedium), case: "wing", symmetry: [], axles: null, balanceGroup: null } as unknown as CaseResults;
    open("wing", {
      ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 835_565 }, axles: {} }, "/results": { items: [wing], waiting: [] },
    });
    const results = (await screen.findByRole("link", { name: "Its results" })).closest("section")!;
    expect(lineOf(results)).toBe("Steady · iterations 0 to 2,000 · over the judge's window");
    expect(leadOf(results)).toEqual([
      ["ClA (lift)", "0.01654 m²", "± 0.000065 m² · drift 0.4 %"],
      ["CdA", "0.01569 m²", "± 0.000017 m² · drift 0.1 %"],
      ["ClA/CdA", "1.05", "± 0.0043 · its lift over its drag"],
      ["Aero balance (front)", "–", "Set its axles below"],
    ]);
    // to its Aero balance part, on this page
    expect(href(within(results).getByRole("link", { name: "Set its axles" }))).toBe("/app/cases/wing#axles");
    expect(screen.getByRole("region", { name: "Aero balance" })).toHaveAttribute("id", "axles");
  });

  it("says when the engine has no such case, and leads back to Cases", async () => {
    open("gone", { ...EMPTY, "/cases": { items: ["wing"], cells: { wing: null } } });
    expect(await screen.findByText("No such case")).toBeInTheDocument();
    expect(screen.getByText("The engine's cases folder has no case named gone: it may have been renamed or deleted."))
      .toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Cases" }).map(href)).toEqual(["/app/cases", "/app/cases"]);
    expect(screen.queryByRole("heading", { name: "Mesh" })).not.toBeInTheDocument();
  });

  it("shows a case you made: what each part waits for, its transient plan, and the cases Mesh Doctor made from it", async () => {
    open("wing", {
      ...EMPTY,
      "/cases": {
        items: ["wing", "wing-copy", "wing-tr"], cells: { wing: 2_400_000, "wing-copy": 2_400_000, "wing-tr": null },
        made: { "wing-copy": { copyOf: "wing" }, "wing-tr": { transientOf: "wing" } }, results: { wing: "350", "wing-tr": null },
      },
    });
    expect(await screen.findByText(/^A case you made · .+ cells$/)).toBeInTheDocument();
    expect(await screen.findByText(/^No force history yet: a case shows its results once it has solved/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Its results" })).not.toBeInTheDocument();
    expect(await screen.findByText("Not repaired yet: a repair works on a copy, and leaves the case as it is.")).toBeInTheDocument();
    expect(screen.getByText(/^A case you made: solved in a terminal of your own, or as a copy/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Plan a transient run…" })).toBeInTheDocument();
    expect(href(screen.getByRole("link", { name: "wing-copy" }))).toBe("/app/cases/wing-copy");
    expect(href(screen.getByRole("link", { name: "wing-tr" }))).toBe("/app/cases/wing-tr");
    expect(screen.getByText("Copies of it, solved")).toBeInTheDocument();
    expect(screen.getByText("Transient runs of it")).toBeInTheDocument();
    // It has a result, so pictures of it can be made; nothing to A/B test until a repair has a verdict.
    expect(await screen.findByText("No pictures yet: a set shows cuts through its flow and its vortices.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Make pictures…" })).toBeInTheDocument();
    expect(await screen.findByText(/^No A\/B tests yet: one solves a repair run's original and repaired meshes/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Go to A/B tests" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Repair…" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("says what a copy or a transient run was made from, that case's name the link to its page", async () => {
    const cases = {
      items: ["wing", "wing-copy", "wing-tr", "gone-copy"],
      cells: { wing: 2_400_000, "wing-copy": 2_400_000, "wing-tr": null, "gone-copy": null },
      made: { "wing-copy": { copyOf: "wing" }, "wing-tr": { transientOf: "wing" }, "gone-copy": { copyOf: "gone" } },
    };
    const copy = open("wing-copy", { ...EMPTY, "/cases": cases });
    const wing = await screen.findByRole("link", { name: "wing" });
    expect(href(wing)).toBe("/app/cases/wing");
    expect(wing.parentElement).toHaveTextContent(/^A copy of wing · .+ cells$/);
    copy.unmount();

    const transient = open("wing-tr", { ...EMPTY, "/cases": cases });
    expect((await screen.findByRole("link", { name: "wing" })).parentElement).toHaveTextContent(/^A transient run of wing$/);
    transient.unmount();

    // A case renamed or deleted since keeps its name as text.
    open("gone-copy", { ...EMPTY, "/cases": cases });
    expect(await screen.findByText(/^A copy of/)).toHaveTextContent(/^A copy of gone$/);
    expect(screen.queryByRole("link", { name: "gone" })).toBeNull();
  });

  it("says which parts an older engine lacks and which failed, and shows the rest", async () => {
    open("wing", {
      ...EMPTY,
      "/cases": { items: ["wing"], cells: { wing: 52_000 } },
      "/repairs": new EngineError("timeout", "no answer in 10 s"),
      "/results": undefined, "/pictures": undefined, "/abtests": undefined,
    });
    expect(await screen.findByText("Repair runs didn't load. The engine took too long to answer.")).toBeInTheDocument();
    // An engine without GET /results, /pictures or /abtests says so with a 404, as for any route it lacks.
    expect(await screen.findByText("Your engine is older than results (API 1.23): update Mesh Doctor to see them here."))
      .toBeInTheDocument();
    expect(await screen.findByText("Your engine is older than pictures (API 1.17): update Mesh Doctor to see them here."))
      .toBeInTheDocument();
    expect(await screen.findByText("Your engine is older than A/B tests (API 1.3): update Mesh Doctor to see them here."))
      .toBeInTheDocument();
    expect(screen.getByText("52,000 cells")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Repair…" })).toBeInTheDocument();
    // GET /cases without axles: an engine older than the aero balance
    const balance = screen.getByRole("region", { name: "Aero balance" });
    expect(within(balance).getByText("Your engine is older than the aero balance (API 1.28): update Mesh Doctor to set its axles here."))
      .toBeInTheDocument();
    expect(within(balance).queryByRole("button")).not.toBeInTheDocument();
    // nor GET /walls/{case}, nor GET /domain/{case}
    expect(await screen.findByText("Your engine is older than wall layers (API 1.29): update Mesh Doctor to see them here."))
      .toBeInTheDocument();
    expect(await screen.findByText("Your engine is older than domain size checks (API 1.34): update Mesh Doctor to see "
      + "them here.")).toBeInTheDocument();
  });
});

/** A wing's wall layers as the engine reads them: one wall grew, one is thin, one mostly missing, and a patch with
 *  no faces, which is no wall. */
const WING_WALLS: Walls = {
  case: "wing", log: "log.snappyHexMesh", updated: "2026-11-30T09:15:00Z", state: "added", note: null,
  settings: { relativeSizes: true, expansionRatio: 1.2, finalLayerThickness: 0.4 }, percent: 71.4,
  patches: [
    { name: "mainplane", faces: 41_200, layers: 2.95, asked: 3, thickness: 0.00077, percent: 98.1, state: "full" },
    { name: "flap", faces: 18_400, layers: 2.4, asked: 3, thickness: 0.00048, percent: 72.3, state: "thin" },
    { name: "endplate", faces: 9_800, layers: 1.2, asked: 3, thickness: 0.0002, percent: 38, state: "missing" },
    { name: "plinth", faces: 0, layers: 0, asked: null, thickness: 0, percent: 0, state: "empty" },
  ],
  warnings: [
    "Most of endplate's layers are missing: 1.2 of the 3 asked for on average, 38 % of the thickness.",
    "Some of flap's faces have fewer layers than asked: 2.4 of the 3 asked for on average, 72.3 % of the thickness.",
  ],
};

describe("a case's wall layers on its own page", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("shows the demo's walls: each one's layers beside what it asked for, and what its dictionary asks of them", async () => {
    renderScreen(<CasePage />, {
      path: "/demo/cases/:name", at: "/demo/cases/ahmed-25-medium", transport: demoTransport(undefined, 0),
    });
    const table = await screen.findByRole("table", { name: "Wall layers of ahmed-25-medium" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Wall", "Layers grew",
      "Layers", "Thickness (mm)", "Of asked (%)", "First layer (mm)", "Estimated y+", "Needs", "Faces"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell").map((c) => c.textContent))).toEqual([
      ["ground", "Grew", "3 of 3", "21", "98.8", "5.51", "Moving", "30 to 300", "16,542"],    // a rolling road: none
      ["ahmed", "Grew", "4.77 of 5", "6.17", "87.7", "0.788", "83", "30 to 300", "24,628"],
    ]);
    // the thickness and its share from a wide screen, the range and the faces from a wider one: names on a line
    expect(within(table).getAllByRole("columnheader").map((h) => h.className.match(/\b(\w+):table-cell/)?.[1] ?? ""))
      .toEqual(["", "", "", "xl", "xl", "", "", "2xl", "2xl"]);
    // the numbers right-aligned in tabular figures, as every list's
    expect(within(rows[0]!).getAllByRole("cell")[2]).toHaveClass("text-right", "tabular-nums");
    const part = table.closest("section")!;
    expect(within(part).getByText("All grew")).toBeInTheDocument();
    expect(lineOf(part)).toMatch(/^2 walls · 92\.2\u00a0% of the thickness asked for · From log\.snappyHexMesh, \d+ hours ago /);
    expect(within(part).getByText("Asked for: each layer 1.25 times as thick as the one under it; the outermost 0.4 of "
      + "the cell size; none where all of them would be under 0.1 of the cell size.")).toBeInTheDocument();
    expect(within(part).getByText("Estimated y+: from a flat plate 1.04 m long (its lRef) at 40 m/s, with \u03bd "
      + "1.5e-5 m²/s, so u\u03c4 1.58 m/s.")).toBeInTheDocument();
    expect(within(part).queryByRole("note")).not.toBeInTheDocument();          // no warnings
    expect(within(part).getByText("How to read it")).toBeInTheDocument();
  });

  it("says why the demo's pitzDaily has none to show: its mesh was made without snappyHexMesh", async () => {
    renderScreen(<CasePage />, { path: "/demo/cases/:name", at: "/demo/cases/pitzDaily", transport: demoTransport(undefined, 0) });
    expect(await screen.findByText(/^No log\.snappyHexMesh in this case: the wall layers are read from the table at the /))
      .toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Wall layers of pitzDaily" })).not.toBeInTheDocument();
  });

  it("badges the walls that fell short, gives the engine's warnings, and leaves out a patch with no faces", async () => {
    open("wing", { ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 2_400_000 } }, "/walls/wing": WING_WALLS });
    const table = await screen.findByRole("table", { name: "Wall layers of wing" });
    // an engine older than API 1.32: no first layer, estimated y+ or range to show, so its thickness always shows
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent))
      .toEqual(["Wall", "Layers grew", "Layers", "Thickness (mm)", "Of asked (%)", "Faces"]);
    expect(within(table).getAllByRole("columnheader")[3]).not.toHaveClass("hidden");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell").slice(0, 4).map((c) => c.textContent))).toEqual([
      ["mainplane", "Grew", "2.95 of 3", "0.77"], ["flap", "Thin", "2.4 of 3", "0.48"],
      ["endplate", "Mostly missing", "1.2 of 3", "0.2"],
    ]);
    const part = table.closest("section")!;
    expect(within(part).getByText("1 of 3 missing")).toBeInTheDocument();
    expect(lineOf(part)).toBe(
      `3 walls · 71.4\u00a0% of the thickness asked for · From log.snappyHexMesh, ${formatRelative(WING_WALLS.updated!)}`
      + ` (${formatDateTime(WING_WALLS.updated!)})`);
    const note = within(part).getByRole("note");
    expect(within(note).getAllByRole("listitem").map((li) => li.textContent))
      .toEqual(WING_WALLS.warnings.map(keepUnits));
    expect(within(part).getByText("Asked for: each layer 1.2 times as thick as the one under it; the outermost 0.4 of "
      + "the cell size.")).toBeInTheDocument();
  });

  it("gives each wall's first layer and its estimated y+, the edge of its range it is past, and why one has none", async () => {
    open("wing", { ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 2_400_000 } }, "/walls/wing": WING_ESTIMATED });
    const table = await screen.findByRole("table", { name: "Wall layers of wing" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell").slice(5, 8).map((c) => c.textContent))).toEqual([
      ["0.121", "9.4, under 30", "30 to 300"], ["0.0752", "Slips", "30 to 300"], ["–", "–", "under 300"],
    ]);
    // the edge it is past in the warning's ink, beside its value
    expect(within(rows[0]!).getByText(", under 30")).toHaveClass("text-warning");
    const part = table.closest("section")!;
    expect(within(part).getByText("Estimated y+: from a flat plate 0.28 m long (its wing's chord) at 25 m/s, with \u03bd "
      + "1.5e-5 m²/s, so u\u03c4 1.18 m/s.")).toBeInTheDocument();
    expect(within(within(part).getByRole("note")).getAllByRole("listitem").map((li) => li.textContent))
      .toEqual(WING_ESTIMATED.warnings.map(keepUnits));
    await userEvent.click(within(part).getByText("How to read it"));
    expect(within(part).getByText(/Only a still wall has one: a moving ground or a turning wheel has no such shear\./))
      .toBeInTheDocument();
  });

  it("says why no wall has an estimate when none has", async () => {
    const why = "No y+ estimate: the case doesn't give a length for it (lRef of a forceCoeffs function in system/).";
    open("wing", { ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 2_400_000 } },
      "/walls/wing": { ...WING_ESTIMATED, estimate: null, estimateNote: why,
        patches: WING_ESTIMATED.patches.map((p) => ({ ...p, yplus: null, fits: null })) } });
    const table = await screen.findByRole("table", { name: "Wall layers of wing" });
    expect(within(table.closest("section")!).getByText(why)).toBeInTheDocument();
    expect(within(table).getAllByRole("columnheader")).toHaveLength(9);
  });

  it("says why a case has no table yet: snappyHexMesh still at it", async () => {
    open("wing", {
      ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 2_400_000 } },
      "/walls/wing": { ...WING_WALLS, state: "unfinished", patches: [], warnings: [], percent: null,
        note: "log.snappyHexMesh has no table of wall layers yet: snappyHexMesh is still running, or stopped before it added them." },
    });
    const why = await screen.findByText("log.snappyHexMesh has no table of wall layers yet: snappyHexMesh is still running, "
      + "or stopped before it added them.");
    expect(lineOf(why.closest("section")!)).toMatch(/^From log\.snappyHexMesh, /);
    expect(screen.queryByRole("table", { name: "Wall layers of wing" })).not.toBeInTheDocument();
  });

  it("on a phone gives each wall as a card: its name and badge, then its layers, thickness and faces on a line", async () => {
    stubPhone();
    open("wing", { ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 2_400_000 } }, "/walls/wing": WING_WALLS });
    const list = await screen.findByRole("list", { name: "Wall layers of wing" });
    expect(screen.queryByRole("table", { name: "Wall layers of wing" })).not.toBeInTheDocument();
    const cards = within(list).getAllByRole("listitem");
    expect(cards.map((c) => c.textContent)).toEqual([
      "mainplaneGrew2.95 of 3 layers · 0.77\u00a0mm, 98.1\u00a0% of asked · 41,200 faces",
      "flapThin2.4 of 3 layers · 0.48\u00a0mm, 72.3\u00a0% of asked · 18,400 faces",
      "endplateMostly missing1.2 of 3 layers · 0.2\u00a0mm, 38\u00a0% of asked · 9,800 faces",
    ]);
    expect(within(cards[0]!).queryByRole("link")).not.toBeInTheDocument();        // a wall has no page of its own
  });

  it("on a phone adds each wall's first layer and its estimated y+ to its card", async () => {
    stubPhone();
    open("wing", { ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 2_400_000 } }, "/walls/wing": WING_ESTIMATED });
    const list = await screen.findByRole("list", { name: "Wall layers of wing" });
    expect(within(list).getAllByRole("listitem").map((c) => c.textContent)).toEqual([
      "mainplaneGrew2.95 of 3 layers · 0.77\u00a0mm, 98.1\u00a0% of asked · first layer 0.121\u00a0mm, y+ about 9.4, under 30 · "
        + "41,200 faces",
      "flapThin2.4 of 3 layers · 0.48\u00a0mm, 72.3\u00a0% of asked · first layer 0.0752\u00a0mm, slips · 18,400 faces",
      "endplateMostly missing1.2 of 3 layers · 0.2\u00a0mm, 38\u00a0% of asked · 9,800 faces",   // no first layer to tell
    ]);
  });
});

/** The wing's walls from an engine of API 1.32: each one's first layer and its y+ estimated from a flat plate as long
 *  as its chord, the mainplane's under the range wall functions need, the flap slipping, the endplate's layers too few
 *  to tell its first. */
const WING_ESTIMATED: Walls = {
  ...WING_WALLS,
  patches: [
    { ...WING_WALLS.patches[0]!, ratio: 1.2, firstLayer: 0.000121, treatment: "wall-functions", range: { from: 30, to: 300 },
      motion: "still", yplus: 9.4, fits: "under" },
    { ...WING_WALLS.patches[1]!, ratio: 1.2, firstLayer: 0.0000752, treatment: "wall-functions",
      range: { from: 30, to: 300 }, motion: "slip", yplus: null, fits: null },
    { ...WING_WALLS.patches[2]!, ratio: 1.2, firstLayer: null, treatment: "spalding", range: { from: 0, to: 300 },
      motion: "still", yplus: null, fits: null },
    { ...WING_WALLS.patches[3]!, ratio: 1.2, firstLayer: null, treatment: "unknown", range: null, motion: null, yplus: null,
      fits: null },
  ],
  warnings: [
    ...WING_WALLS.warnings,
    "mainplane's first layer, 0.121 mm, gives a y+ of about 9.4 by a flat-plate estimate: under the 30 wall functions "
      + "need, so a thicker one would suit it better.",
  ],
  estimate: { speed: 25, nu: 1.5e-5, length: 0.28, lengthFrom: "chord", reynolds: 466_700, cf: 0.004101, uTau: 1.18 },
  estimateNote: null,
};

const COARSE_YPLUS = (recordedYplus as unknown as Record<string, YPlus>)["ahmed-25-coarse"]!;

/** A wing's y+: its mainplane in range, its flap partly, its endplate out of range, and a patch with no faces. */
const WING_YPLUS: YPlus = {
  ...structuredClone(COARSE_YPLUS), case: "wing", time: "1500",
  patches: [
    { ...COARSE_YPLUS.patches[1]!, name: "mainplane" },
    { ...COARSE_YPLUS.patches[0]!, name: "flap" },
    { ...COARSE_YPLUS.patches[1]!, name: "endplate", mean: 12.5, p95: 24, max: 61, inRange: 21, below: 79, above: 0,
      state: "poor" },
    { ...COARSE_YPLUS.patches[1]!, name: "spare", faces: 0, state: "empty" },
  ],
  warnings: ["endplate: only 21 % of its area has y+ from 30 to 300, where wall functions work. 79 % is under 30, "
    + "where the first cells are too thin for wall functions."],
};

/** Your own engine that works out y+, and a case you made with a result. */
const WING = {
  ...EMPTY, "/": { apiVersion: "1.31", version: "0.5.0", jobKinds: ["solve", "yplus"] },
  "/cases": { items: ["wing"], cells: { wing: 2_400_000 }, results: { wing: "1500" } },
};
const NOT_YET = new EngineError("not-found", "no y+ of wing: a yplus job works it out", 404);

/** A yplus job of the wing. */
const yplusJob = (state: Job["state"], more: Partial<Job> = {}) => ({
  schemaVersion: "1.0", id: `20261202-040000-yplus-wing-${state}`, kind: "yplus", name: "wing", state, runner: "local",
  params: { name: "wing" }, log: "x.log", created: new Date().toISOString(), started: new Date().toISOString(),
  finished: null, ...more,
}) as Job;

describe("a case's y+ on its own page", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("keeps each number in the engine's warnings with its % sign, as the demo's pitzDaily's (a break there split 100 and %)", async () => {
    renderScreen(<CasePage />, { path: "/demo/cases/:name", at: "/demo/cases/pitzDaily", transport: demoTransport(undefined, 0) });
    const part = await screen.findByRole("region", { name: "Wall y+" });
    const said = (await within(part).findByRole("note")).querySelectorAll("li");
    expect(Array.from(said, (li) => li.textContent)).toEqual(["upperWall", "lowerWall"].map((wall) => `${wall}: only `
      + "0\u00a0% of its area has y+ from 30 to 300, where wall functions work. 100\u00a0% is under 30, where the first "
      + "cells are too thin for wall functions."));
  });

  it("shows the demo's: each wall's y+ against the range its treatment needs, the warnings, and why it can't work it out again", async () => {
    renderScreen(<CasePage />, {
      path: "/demo/cases/:name", at: "/demo/cases/ahmed-25-coarse", transport: demoTransport(undefined, 0),
    });
    const table = await screen.findByRole("table", { name: "Wall y+ of ahmed-25-coarse" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(
      ["Wall", "y+", "Treatment", "Needs", "Mean", "95\u00a0%", "Highest", "In range (%)", "Under (%)", "Over (%)"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell").map((c) => c.textContent))).toEqual([
      ["ground", "Partly in range", "Wall functions", "30 to 300", "158", "541", "761", "76.8", "6.56", "16.7"],
      ["ahmed", "In range", "Wall functions", "30 to 300", "58.9", "102", "269", "95.7", "4.33", "0"],
    ]);
    const part = table.closest("section")!;
    expect(within(part).getByText("1 of 2 partly in range")).toBeInTheDocument();
    expect(lineOf(part)).toBe("2 walls · 77.5\u00a0% of their area in range · written time 2000 · kOmegaSST");
    expect(within(within(part).getByRole("note")).getAllByRole("listitem").map((li) => li.textContent))
      .toEqual(COARSE_YPLUS.warnings.map(keepUnits));
    const again = within(part).getByRole("button", { name: "Work out again" });
    expect(again).toHaveAttribute("aria-disabled", "true");
    expect(again).toHaveAccessibleDescription("The demo can't work it out again: with your own engine paired, this "
      + "reads the case's latest result.");
  });

  it("starts a yplus job when it hasn't been worked out, then says it is at work, with its job", async () => {
    const user = userEvent.setup();
    const jobs: Job[] = [];
    const posted: unknown[] = [];
    const answers: Record<string, unknown> = { ...WING, "/yplus/wing": NOT_YET };
    const transport: Transport = {
      kind: "engine",
      scope: "test",
      request: async <T,>(method: string, p: string, body?: unknown) => {
        const route = p.split("?")[0]!;
        if (method === "POST" && route === "/jobs") {
          posted.push(body);
          jobs.unshift(yplusJob("running"));
          return structuredClone(jobs[0]) as T;
        }
        if (route === "/jobs") return { items: structuredClone(jobs) } as T;
        const a = answers[route];
        if (a === undefined) throw new EngineError("not-found", `no route ${route}`, 404);
        if (a instanceof EngineError) throw a;
        return structuredClone(a) as T;
      },
    };
    renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/wing", transport });
    expect(await screen.findByText(/^Not worked out yet\. Work out y\+ runs OpenFOAM's yPlus on its latest result in a /))
      .toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Work out y+" }));
    expect(posted).toEqual([{ kind: "yplus", params: { name: "wing" } }]);
    const at = await screen.findByText(/^Being worked out at its latest result/);
    expect(at).toHaveTextContent(/^Being worked out at its latest result, started .+: see its job\.$/);
    expect(within(at).getByRole("link", { name: "its job" })).toHaveAttribute("href", "/app/jobs?job=20261202-040000-yplus-wing-running");
    expect(screen.queryByText(/^Not worked out yet/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Work out y+" })).toHaveAccessibleDescription("It's being worked out: it "
      + "shows here once done.");
  });

  it("badges the walls out of range, leaves out a patch with no faces, and on a phone gives each wall as a card", async () => {
    stubPhone();
    open("wing", { ...WING, "/yplus/wing": WING_YPLUS });
    const list = await screen.findByRole("list", { name: "Wall y+ of wing" });
    expect(screen.queryByRole("table", { name: "Wall y+ of wing" })).not.toBeInTheDocument();
    expect(within(list).getAllByRole("listitem").map((c) => c.textContent)).toEqual([
      "mainplaneIn rangeWall functions, needs 30 to 300 · mean 58.9, 95\u00a0% 102, highest 269 · 95.7\u00a0% in range, "
        + "4.33\u00a0% under, 0\u00a0% over",
      "flapPartly in rangeWall functions, needs 30 to 300 · mean 158, 95\u00a0% 541, highest 761 · 76.8\u00a0% in range, "
        + "6.56\u00a0% under, 16.7\u00a0% over",
      "endplateOut of rangeWall functions, needs 30 to 300 · mean 12.5, 95\u00a0% 24, highest 61 · 21\u00a0% in range, "
        + "79\u00a0% under, 0\u00a0% over",
    ]);
    const part = list.closest("section")!;
    expect(within(part).getByText("1 of 3 out of range")).toBeInTheDocument();
    expect(within(part).getByRole("button", { name: "Work out again" })).not.toHaveAttribute("aria-disabled");
  });

  it("says when its last try failed, with its job, and keeps Work out y+ to try again", async () => {
    const failed = yplusJob("failed", { error: "foamPostProcess stopped: no nut at 1500", finished: new Date().toISOString() });
    open("wing", { ...WING, "/jobs": { items: [failed] }, "/yplus/wing": NOT_YET });
    const said = await screen.findByText(/^The last try stopped with an error: foamPostProcess stopped: no nut at 1500\. See /);
    expect(within(said).getByRole("link", { name: "its job" })).toHaveAttribute("href", `/app/jobs?job=${failed.id}`);
    expect(screen.getByRole("button", { name: "Work out y+" })).not.toHaveAttribute("aria-disabled");
  });

  it("says when the engine is older than y+, and that a case needs a solved result first", async () => {
    open("wing", { ...WING, "/": { apiVersion: "1.29", version: "0.4.0", jobKinds: ["solve"] } });
    expect(await screen.findByText("Your engine is older than wall y+ (API 1.30): update Mesh Doctor to see it here."))
      .toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Work out y+" })).toHaveAccessibleDescription("Your engine can't work it "
      + "out yet: update it, as said above.");
  });

  it("asks for a solved result before it can work y+ out", async () => {
    open("wing", { ...WING, "/cases": { items: ["wing"], cells: { wing: 2_400_000 }, results: { wing: null } },
      "/yplus/wing": NOT_YET });
    expect(await screen.findByText("Not worked out yet. It comes from a solved result: solve it first.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Work out y+" })).toHaveAccessibleDescription("Solve it first: y+ comes "
      + "from a solved result.");
  });
});

describe("a case's aero balance on its own page", () => {
  let scrolled: HTMLElement[] = [];
  afterEach(() => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    scrolled = [];
  });

  it("gives the demo's axle loads, doubled, and its axles; its form gives the command, as the demo can't set them", async () => {
    const user = userEvent.setup();
    renderScreen(<CasePage />, {
      path: "/demo/cases/:name", at: "/demo/cases/ahmed-25-coarse", transport: demoTransport(undefined, 0),
    });
    const part = await screen.findByRole("region", { name: "Aero balance" });
    // each axle's load, a half model's doubled for the whole car as its results give them, and its centre of pressure;
    // its share on the front axle leads its Results part, above, so this part doesn't say it again
    expect(await within(part).findByText("Front axle load (N)")).toBeInTheDocument();
    expect(valueOf(part, "Front axle load (N)")).toHaveTextContent(/^7\.902\s±\s0\.042$/);
    expect(valueOf(part, "Rear axle load (N)")).toHaveTextContent(/^24\.23\s±\s0\.16$/);
    expect(valueOf(part, "Centre of pressure")).toHaveTextContent(/^0\.787\sm behind the front axle\s±\s0\.00028\sm$/);
    expect(within(part).getByText(
      "Its mesh has a symmetry plane, so its axle loads are the whole car's, doubled, as its results give them.",
    )).toBeInTheDocument();
    expect(part).not.toHaveTextContent("%");
    expect(valueOf(part, "Front axle, x (m)")).toHaveTextContent(/^0$/);
    expect(valueOf(part, "Rear axle, x (m)")).toHaveTextContent(`${MINUS}1.044`);
    expect(valueOf(part, "Wheelbase (m)")).toHaveTextContent(/^1\.044$/);
    expect(valueOf(part, "Ground, z (m)")).toHaveTextContent(/^0$/);

    await user.click(within(part).getByRole("button", { name: "Change axles…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Axles of ahmed-25-coarse" }));
    expect(dialog.getByRole("img", { name: /^A car from the side, the flow coming from the left/ })).toBeInTheDocument();
    expect(dialog.getByLabelText("Front axle, x (m)")).toHaveValue("0");
    expect(dialog.getByLabelText("Ground, z (m)")).toHaveValue("");
    const wheelbase = dialog.getByLabelText("Wheelbase (m)");
    expect(wheelbase).toHaveValue("1.044");
    expect(wheelbase).toHaveAccessibleDescription(new RegExp(`^Its rear axle at x\\s=\\s${MINUS}1\\.044\\sm\\.$`));
    expect(dialog.getByText(/^The demo can't set a case's axles\./)).toBeInTheDocument();
    expect(dialog.getByText("meshdoctor axles ahmed-25-coarse --front 0 --wheelbase 1.044")).toBeInTheDocument();
    await user.clear(wheelbase);
    await user.type(wheelbase, "1.5");
    expect(dialog.getByText("meshdoctor axles ahmed-25-coarse --front 0 --wheelbase 1.5")).toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: "Clear its axles" })).not.toBeInTheDocument();
    await user.click(dialog.getAllByRole("button", { name: "Close" })[0]!); // the footer's, before the corner's
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("gives a whole model's axle loads as they are", async () => {
    const wing = { ...structuredClone(recordedMedium), case: "wing", symmetry: [] } as unknown as CaseResults;
    open("wing", {
      ...EMPTY,
      "/cases": { items: ["wing"], cells: { wing: 835_565 }, axles: { wing: { front: 0, wheelbase: 1.044, ground: 0 } } },
      "/results": { items: [wing], waiting: [] },
    });
    const part = await screen.findByRole("region", { name: "Aero balance" });
    expect(await within(part).findByText("Front axle load (N)")).toBeInTheDocument();
    expect(valueOf(part, "Front axle load (N)")).toHaveTextContent(/^3\.702\s±\s0\.011$/);
    expect(valueOf(part, "Rear axle load (N)")).toHaveTextContent(/^12\.24\s±\s0\.051$/);
    expect(valueOf(part, "Centre of pressure")).toHaveTextContent(/^0\.802\sm behind the front axle\s±\s0\.00023\sm$/);
    expect(valueOf(part, "Rear axle, x (m)")).toHaveTextContent(`${MINUS}1.044`);
    expect(part).not.toHaveTextContent("symmetry plane");
  });

  it("sets a case's axles in a form that says what each one is, and then shows them", async () => {
    const user = userEvent.setup();
    const e = axlesEngine({ ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 52_000 }, axles: {} } });
    renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/wing", transport: e.transport });
    const part = await screen.findByRole("region", { name: "Aero balance" });
    expect(within(part).getByText("Set where its axles are, and its results give how its downforce or lift splits between "
      + "them: each axle's load, the share on the front axle and its centre of pressure.")).toBeInTheDocument();
    await user.click(within(part).getByRole("button", { name: "Set axles…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Axles of wing" }));
    // No results yet, so no axes: the rear axle's place waits for them.
    expect(dialog.getByText("The rear axle's place shows once it has results: they say which way the flow runs."))
      .toBeInTheDocument();

    // Save says what it waits for; pressed, each field says what's wrong with it, and the first takes the focus.
    const save = dialog.getByRole("button", { name: "Save" });
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(save).toHaveAccessibleDescription("Give the front axle's place along the flow axis, in m.");
    const front = dialog.getByLabelText("Front axle (m)");
    expect(front).not.toHaveAttribute("aria-invalid");
    await user.click(save);
    expect(front).toHaveFocus();
    expect(front).toHaveAttribute("aria-invalid", "true");
    expect(front).toHaveAccessibleDescription("Give the front axle's place along the flow axis, in m.");
    const wheelbase = dialog.getByLabelText("Wheelbase (m)");
    expect(wheelbase).toHaveAccessibleDescription("Give the wheelbase, the distance between the axles, in m.");
    expect(dialog.getByLabelText("Ground (m)")).not.toHaveAttribute("aria-invalid");
    expect(save).toHaveAccessibleDescription("Fix what's marked above first.");

    await user.type(front, `${MINUS}0.2`);
    await user.type(wheelbase, "150");
    expect(wheelbase).toHaveAccessibleDescription("The wheelbase is more than 0\u00a0m and at most 100\u00a0m.");
    await user.clear(wheelbase);
    await user.type(wheelbase, "1.53");
    expect(wheelbase).toHaveAccessibleDescription("To its rear axle, downstream.");
    expect(save).not.toHaveAttribute("aria-disabled");
    expect(e.posts()).toEqual([]);
    await user.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(e.posts()).toEqual([{ method: "POST", path: "/cases/wing/axles", body: { front: -0.2, wheelbase: 1.53, ground: 0 } }]);

    // Asked again, the engine's cases list has them: the rear axle's place and the balance wait for its results.
    expect(await within(part).findByRole("button", { name: "Change axles…" })).toBeInTheDocument();
    expect(valueOf(part, "Front axle (m)")).toHaveTextContent(`${MINUS}0.2`);
    expect(valueOf(part, "Rear axle (m)")).toHaveTextContent("–");
    expect(valueOf(part, "Wheelbase (m)")).toHaveTextContent("1.53");
    expect(valueOf(part, "Ground (m)")).toHaveTextContent(/^0$/);
    expect(within(part).queryByText("Front axle load (N)")).not.toBeInTheDocument();
    expect(within(part).getByText("Its results give its balance once it has solved.")).toBeInTheDocument();
  });

  it("clears a case's axles", async () => {
    const user = userEvent.setup();
    const e = axlesEngine({
      ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 52_000 }, axles: { wing: { front: 0.2, wheelbase: 1.53, ground: 0.01 } } },
    });
    renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/wing", transport: e.transport });
    const part = await screen.findByRole("region", { name: "Aero balance" });
    expect(valueOf(part, "Ground (m)")).toHaveTextContent("0.01");
    await user.click(within(part).getByRole("button", { name: "Change axles…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Axles of wing" }));
    expect(dialog.getByLabelText("Front axle (m)")).toHaveValue("0.2");
    expect(dialog.getByLabelText("Ground (m)")).toHaveValue("0.01");
    await user.click(dialog.getByRole("button", { name: "Clear its axles" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(e.posts()).toEqual([{ method: "POST", path: "/cases/wing/axles/delete" }]);
    expect(await within(part).findByRole("button", { name: "Set axles…" })).toBeInTheDocument();
  });

  it("says why the engine refused them, and keeps the form as it was", async () => {
    const user = userEvent.setup();
    const e = axlesEngine({ ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 52_000 }, axles: {} } },
      new EngineError("bad-request", "the wheelbase is too long for this case", 400));
    renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/wing", transport: e.transport });
    await user.click(await screen.findByRole("button", { name: "Set axles…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Axles of wing" }));
    await user.type(dialog.getByLabelText("Front axle (m)"), "0");
    await user.type(dialog.getByLabelText("Wheelbase (m)"), "99");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("the wheelbase is too long for this case");
    expect(dialog.getByLabelText("Wheelbase (m)")).toHaveValue("99");
    expect(e.posts()).toHaveLength(1);
  });

  it("is where a link to a case's axles leads: it scrolls itself into view once it is there", async () => {
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value(this: HTMLElement) {
        scrolled.push(this);
      },
    });
    const e = axlesEngine({ ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 52_000 }, axles: {} } });
    renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/wing#axles", transport: e.transport });
    const part = await screen.findByRole("region", { name: "Aero balance" });
    expect(part).toHaveAttribute("id", "axles");
    expect(part).toHaveAttribute("tabindex", "-1");
    await waitFor(() => expect(scrolled).toEqual([part]));
  });
});

/** A car's domain as the engine checks it: a whole model on a road moving with the air, its outlet close behind it, a
 *  wheel still and one turning against the road. */
const CAR_DOMAIN: Domain = {
  case: "car", template: null, half: false, blockage: 1.21,
  domain: { from: "checkMesh", min: [-12, -6, 0], max: [18.2, 6, 8], size: [30.2, 12, 8] },
  model: {
    from: "surfaces", length: 3.2, width: 1.4, height: 1.1, frontalArea: 1.16, min: [0, -0.7, 0.03],
    max: [3.2, 0.7, 1.13], surfaces: [{ name: "car", file: "car.stl", triangles: 812_400 }], walls: [],
  },
  room: { ahead: 3.75, behind: 4.69, beside: 1.66, above: 2.15, clearance: 0.03 },
  limits: { blockage: 1.5, ahead: 3, behind: 5, beside: 1, above: 1 },
  flow: { axis: "x", sign: 1, speed: 20, from: "0/U" },
  up: { axis: "z", sign: 1, from: "ground" },
  ground: { patch: "road", motion: "moving", speed: 20, withAir: true },
  wheels: [
    { patch: "wheel_front", motion: "still", omega: null, tread: null, withRoad: null },
    { patch: "wheel_rear", motion: "moving", omega: -72.7, tread: 20, withRoad: false },
  ],
  notes: [],
  warnings: [
    "The outlet is 4.7 model lengths behind the model: the usual least is 5, so that its wake leaves the domain whole "
      + "and the outlet doesn't push back on it. Move the outlet further back.",
    "The wheels wheel_front are still on a moving ground: a car's wheels turn with the road. Give them a "
      + "rotatingWallVelocity: about each wheel's axle, at the car's speed over its rolling radius.",
    "The wheel wheel_rear turns, but its tread moves at 20 m/s where it meets the ground, not with the road (20 m/s, "
      + "the air's speed, the same way): check its omega (the speed over its rolling radius, the height of its axle "
      + "above the ground), its axis's sign and its origin, the middle of its axle.",
  ],
};
/** A car you made, and your own engine that checks its domain. */
const CAR = { ...EMPTY, "/cases": { items: ["car"], cells: { car: 8_100_000 } }, "/domain/car": CAR_DOMAIN };
/** A table's rows, each cell's words with plain spaces. */
const cellsOf = (table: HTMLElement) => within(table).getAllByRole("row").slice(1)
  .map((r) => within(r).getAllByRole("cell").map((c) => c.textContent!.replace(/\u00a0/g, " ")));

describe("a case's domain size on its own page", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("shows the demo's half Ahmed body against the usual limits: its blockage over, its room enough, its ground moving", async () => {
    renderScreen(<CasePage />, {
      path: "/demo/cases/:name", at: "/demo/cases/ahmed-25-medium", transport: demoTransport(undefined, 0),
    });
    const table = await screen.findByRole("table", { name: "Domain size of ahmed-25-medium" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent))
      .toEqual(["Measure", "State", "Usual", "This case"]);
    expect(cellsOf(table)).toEqual([
      ["Blockage", "Over", "1.5 % or less", "2.49 %"],
      ["Room ahead", "Enough", "3 L or more", "3.83 L"],
      ["Room behind", "Enough", "5 L or more", "7.62 L"],
      ["Room beside", "Enough", "1 L or more", "1.25 L"],
      ["Room above", "Enough", "1 L or more", "1.11 L"],
      ["Ground", "With the air", "Moving with the air", "40 m/s"],
    ]);
    const part = screen.getByRole("region", { name: "Domain size" });
    expect(part).toContainElement(table);
    expect(within(part).getByText("Outside limits")).toBeInTheDocument();
    expect(lineOf(part)!.replace(/\u00a0/g, " "))
      .toBe("Model length L = 1.044 m · frontal area 0.056 m², its half · clearance 50 mm");
    expect(within(part).getByRole("note"))
      .toHaveTextContent(/^The model blocks 2\.49\s% of the domain's cross-section: the usual limit is 1\.5\s%\. /);
    expect(within(part).getByText("A half model: it touches one side of the domain, its symmetry plane; its blockage "
      + "is the same as the whole model's in the whole domain.")).toBeInTheDocument();
    // its checkMesh log is older than its blockMeshDict, so its box is the one that dictionary makes
    expect(within(part).getByText(/^The model: ahmed \(ahmed\.stl, 724 triangles\)\. The box: the one system\/blockMeshDict makes\. The air: along −x at 40\sm\/s, from 0\/U\. Up: \+z, from the side its ground patch is on\.$/))
      .toBeInTheDocument();
    expect(within(part).getByText("How to read it")).toBeInTheDocument();
    // under its forces per part, above its wall layers
    const [parts, walls] = [screen.getByRole("region", { name: "Forces per part" }), screen.getByRole("region", { name: "Wall layers" })];
    expect(parts.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(part.compareDocumentPosition(walls) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says why the demo's pitzDaily isn't checked: it is 2D", async () => {
    renderScreen(<CasePage />, { path: "/demo/cases/:name", at: "/demo/cases/pitzDaily", transport: demoTransport(undefined, 0) });
    expect(await screen.findByText("A 2D or axisymmetric case (an empty or wedge patch): its box isn't checked here."))
      .toBeInTheDocument();
    const part = screen.getByRole("region", { name: "Domain size" });
    expect(within(part).getByText("Not checked")).toBeInTheDocument();
    expect(within(part).queryByRole("table")).not.toBeInTheDocument();
    expect(within(part).queryByText("How to read it")).not.toBeInTheDocument();
  });

  it("badges what falls short, with the engine's warnings: a car's outlet, a wheel still and one against the road", async () => {
    open("car", CAR);
    const table = await screen.findByRole("table", { name: "Domain size of car" });
    expect(cellsOf(table)).toEqual([
      ["Blockage", "Within", "1.5 % or less", "1.21 %"],
      ["Room ahead", "Enough", "3 L or more", "3.75 L"],
      ["Room behind", "Short", "5 L or more", "4.69 L"],
      ["Room beside", "Enough", "1 L or more", "1.66 L"],
      ["Room above", "Enough", "1 L or more", "2.15 L"],
      ["Ground, road", "With the air", "Moving with the air", "20 m/s"],
      ["wheel_front", "Still", "Its tread with the road", "Still"],
      ["wheel_rear", "Not with the road", "Its tread with the road", "20 m/s"],
    ]);
    const part = screen.getByRole("region", { name: "Domain size" });
    expect(within(part).getByText("Outside limits")).toBeInTheDocument();
    expect(lineOf(part)!.replace(/\u00a0/g, " ")).toBe("Model length L = 3.2 m · frontal area 1.16 m² · clearance 30 mm");
    // each number kept with its unit: "20 m/s" never breaks at a line's end
    expect(within(within(part).getByRole("note")).getAllByRole("listitem").map((li) => li.textContent))
      .toEqual(CAR_DOMAIN.warnings.map(keepUnits));
    expect(within(part).getAllByRole("listitem")[2]!.textContent)
      .toMatch(/^The wheel wheel_rear turns, but its tread moves at 20\u00a0m\/s where /);
    expect(within(part).getByText(/^The model: car \(car\.stl, 812,400 triangles\)\. The box: the mesh's, from log\.checkMesh\. The air: along \+x at 20\sm\/s, from 0\/U\./))
      .toBeInTheDocument();
  });

  it("on a phone gives each measure as a card: its name and state, then this case's and the usual", async () => {
    stubPhone();
    open("car", CAR);
    const list = await screen.findByRole("list", { name: "Domain size of car" });
    expect(screen.queryByRole("table", { name: "Domain size of car" })).not.toBeInTheDocument();
    const cards = within(list).getAllByRole("listitem");
    expect(cards).toHaveLength(8);
    expect(cards.slice(0, 3).map((c) => c.textContent!.replace(/\u00a0/g, " "))).toEqual([
      "BlockageWithin1.21 % · usual: 1.5 % or less",
      "Room aheadEnough3.75 L · usual: 3 L or more",
      "Room behindShort4.69 L · usual: 5 L or more",
    ]);
    expect(within(cards[0]!).queryByRole("link")).not.toBeInTheDocument();        // a measure has no page of its own
  });
});

describe("where a link to a case's wall layers, y+ or domain size leads", () => {
  afterEach(() => { delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView; });

  it.each([["walls", "Wall layers"], ["yplus", "Wall y+"], ["domain", "Domain size"]])("#%s: its %s, which scrolls itself into view once it is there",
    async (id, title) => {
      const scrolled: HTMLElement[] = [];
      Object.defineProperty(Element.prototype, "scrollIntoView", {
        configurable: true,
        value(this: HTMLElement) { scrolled.push(this); },
      });
      renderScreen(<CasePage />, { path: "/app/cases/:name", at: `/app/cases/wing#${id}`,
        transport: engine({ ...WING, "/walls/wing": WING_WALLS, "/yplus/wing": WING_YPLUS }) });
      const part = await screen.findByRole("region", { name: title });
      expect(part).toHaveAttribute("id", id);
      expect(part).toHaveAttribute("tabindex", "-1");
      await waitFor(() => expect(scrolled).toEqual([part]));
    });
});
