// SPDX-License-Identifier: GPL-3.0-or-later
// The Results screen (GET /results, API 1.23): each case's ClA, CdA, ClA/CdA and aero balance (a half model's
// doubled), verdict and drift over the judge's window, in the order picked, the cases not averaged yet, and an engine
// too old to say; a case's page (GET /results/{case}), its
// numbers first: what they are over, its headline numbers, its warnings under them, every force group's forces and
// coefficients and its residuals, and another window asked for in its address, which the engine (or the demo, which
// can't) answers. On a phone, each case a card, and on a case's page each force group's forces and coefficients. Its
// wall y+ at its foot, as its case's page has it, the walls out of range said with its warnings.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_RESULTS_NOTE } from "@/demo/results";
import recordedYplus from "@/demo/yplus.json";
import { demoTransport } from "@/demo/transport";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import type { CaseResults, ForceHistory, ResultForce, ResultsList, YPlus } from "@/engine/types";
import { formatDateTime } from "@/lib/format";
import { stubPhone } from "@/test/phone";
import { renderScreen } from "@/test/render";
import { said } from "@/test/said";
import { wholeText } from "@/test/text";
import { CaseResultsPage } from "./CaseResults";
import { Results } from "./Results";
import { chartWindow, headlineDrift, resultsPagePath, waitingParts, windowOf, windowProblem } from "./resultsView";

const ago = (ms: number) => new Date(Date.now() - ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const force = (mean: number, more: Partial<ResultForce> = {}): ResultForce =>
  ({ mean, sd: 0.448, drift: 0.002, u: 0.0097, n: 400, ...more });

/** A steady case's results over the judge's window: its total group, and a mirror too small for its drift to count. */
function results(name: string, more: Partial<CaseResults> = {}): CaseResults {
  return {
    schemaVersion: "1.1", case: name, transient: false, axes: { flow: "-x", up: "z", vertical: "lift" },
    Uinf: 40, rho: 1.205, q: 964, cells: 478_901, updated: ago(3_600_000), start: 0, end: 2000,
    window: { from: 1600, to: 2000, how: "judge", n: 400 },
    groups: [
      {
        name: "forceCoeffs", total: true, patches: ["body"], drag: force(16.1191), vertical: force(16.066, { drift: 0.0079, u: 0.101 }),
        CdA: 0.016721, ClA: 0.016666, LD: 0.9967, Aref: 0.056, Cd: 0.29859, Cl: 0.29761,
      },
      {
        name: "mirrors", total: false, patches: ["mirrorL", "mirrorR"], drag: force(0.05, { drift: 0.3 }),
        vertical: force(0.01, { drift: 0.5 }), CdA: 5.2e-5, ClA: 1e-5, LD: 0.2, Aref: null, Cd: null, Cl: null,
      },
    ],
    residuals: { p: { first: 1, final: 0.0139, orders: 1.86 }, Ux: { first: 0.28, final: 0.00645, orders: 1.64 } },
    verdict: "converged (steady)", symmetry: [], warnings: [], ...more,
  };
}

/** Its force history as GET /results/{case}/forces gives it (API 1.24): each group's, at 201 of its 2,001 values from
 *  its forces' start to their end (every 10th iteration of 2,000), settling to its mean with a small swing; a group
 *  with a balance has its front axle's force too (API 1.28), the share of its vertical force its balance says. */
function history(doc: CaseResults): ForceHistory {
  const t = Array.from({ length: 201 }, (_, i) => doc.start + (i * (doc.end - doc.start)) / 200);
  const settle = (mean: number, swing: number) => t.map((_, i) => mean * (1 + 0.5 * Math.exp(-i / 20)) + swing * Math.sin(i / 3));
  return {
    case: doc.case, transient: doc.transient, vertical: doc.axes.vertical,
    groups: doc.groups.map((g) => {
      const vertical = settle(g.vertical?.mean ?? 0, 0.3);
      const share = g.balance?.share?.mean;
      return {
        name: g.name, total: g.total, n: 2001, t, drag: settle(g.drag?.mean ?? 0, 0.1), vertical,
        ...(share == null ? {} : { front: vertical.map((v) => v * share) }),
      };
    }),
  };
}

/** A case's results with its axles set and its total group's balance: 42 % on the front axle. */
function balanced(name: string, more: Partial<CaseResults> = {}): CaseResults {
  const doc = results(name, {
    schemaVersion: "1.2", axles: { front: 0.2, ground: 0, rear: 1.73, wheelbase: 1.53 }, moments: true, balanceGroup: "forceCoeffs",
    ...more,
  });
  doc.groups[0]!.balance = {
    front: force(6.75, { u: 0.03 }), rear: force(9.32, { u: 0.03 }), share: force(0.42, { u: 0.004 }), cop: force(0.87, { u: 0.006 }),
  };
  return doc;
}

/** Your own engine with these results; `waiting`: the cases it can't average yet; `old`: one before API 1.23, which
 * has no results routes; `oldForces`: one of API 1.23, with no force histories; `refuse`: what it answers for a case;
 * `holdForces`: a force history is answered only once it settles; `yplus`: it works out y+ (API 1.30), and this is
 * every case's, or why there is none.
 * A window asked for is averaged as given, with 20 N of drag, unless it starts at or after the forces' end. */
function engine(o: {
  docs?: CaseResults[]; waiting?: ResultsList["waiting"]; old?: boolean; oldForces?: boolean; refuse?: Record<string, EngineError>;
  holdForces?: Promise<void>; yplus?: YPlus | EngineError;
} = {}) {
  const asked: string[] = [];
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(_method: string, path: string) => {
      asked.push(path);
      const [route = "", query = ""] = path.split("?");
      if (o.old) throw new EngineError("not-found", "no such API route", 404);
      if (route === "/results") return { items: o.docs ?? [], waiting: o.waiting ?? [] } as T;
      if (o.yplus && route === "/") return { apiVersion: "1.31", version: "0.5.0", jobKinds: ["solve", "yplus"] } as T;
      if (o.yplus && route === "/jobs") return { items: [] } as T;
      if (o.yplus && route.startsWith("/yplus/")) {
        if (o.yplus instanceof EngineError) throw o.yplus;
        return structuredClone(o.yplus) as T;
      }
      const m = /^\/results\/([^/]+)(\/forces)?$/.exec(route);
      if (!m || (m[2] && o.oldForces)) throw new EngineError("not-found", `no such API route ${route}`, 404);
      const name = decodeURIComponent(m[1]!);
      const refused = o.refuse?.[name];
      if (refused) throw refused;
      const doc = (o.docs ?? []).find((d) => d.case === name);
      if (!doc) throw new EngineError("not-found", `no case ${name} in the cases folder`, 404);
      if (m[2]) {
        await o.holdForces;
        return history(doc) as T;
      }
      const q = new URLSearchParams(query);
      if (!q.has("from") && !q.has("to")) return structuredClone(doc) as T;
      const from = q.has("from") ? Number(q.get("from")) : doc.window.from!;
      const to = q.has("to") ? Number(q.get("to")) : doc.end;
      if (from >= doc.end) {
        throw new EngineError("not-ready", `${name}'s forces end at ${doc.end}, before the window's from (${from}): pick an earlier one`, 409);
      }
      const given = structuredClone(doc);
      given.window = { from, to, how: "given", n: to - from };
      given.groups[0]!.drag = force(20);
      return given as T;
    },
  };
  return { transport, asked };
}

const list = (e = engine()) => ({ ...renderScreen(<Results />, { path: "/app/results", transport: e.transport }), ...e });
const page = (name: string, e = engine(), query = "") => ({
  ...renderScreen(<CaseResultsPage />, { path: "/app/results/:name", at: `/app/results/${name}${query}`, transport: e.transport }),
  ...e,
});
const row = (name: string) => screen.getByRole("link", { name }).closest("tr")!;

/** The demo's coarse Ahmed body's y+, as its yplus job worked it out: its ground partly in range, its body in range. */
const COARSE_YPLUS = (recordedYplus as unknown as Record<string, YPlus>)["ahmed-25-coarse"]!;

describe("the Results screen's words", () => {
  it("puts a window in the page's address and reads it back, refusing what isn't one", () => {
    expect(resultsPagePath("car")).toBe("/results/car");
    expect(resultsPagePath("a b", { from: 1000, to: null })).toBe("/results/a%20b?from=1000");
    expect(resultsPagePath("car", { from: 0.1, to: 0.3 })).toBe("/results/car?from=0.1&to=0.3");
    expect(windowOf(new URLSearchParams("from=1000&to=1500"))).toEqual({ from: 1000, to: 1500 });
    expect(windowOf(new URLSearchParams("from=-1&to=x"))).toEqual({ from: null, to: null });
    expect(windowProblem("", "")).toBeNull();
    expect(windowProblem("1000", "")).toBeNull();
    expect(windowProblem("x", "")).toBe("From must be a number of 0 or more.");
    expect(windowProblem("", "-5")).toBe("To must be a number of 0 or more.");
    expect(windowProblem("2000", "1000")).toBe("From must come before To.");
  });

  it("shades the window the address asks for on the charts, else the one averaged over, up to the end without a To", () => {
    const doc = results("car");
    expect(chartWindow({ from: null, to: null }, doc)).toEqual({ from: 1600, to: null });
    expect(chartWindow({ from: 1000, to: null }, doc)).toEqual({ from: 1000, to: null });
    expect(chartWindow({ from: null, to: 1800 }, doc)).toEqual({ from: 1600, to: 1800 });
    expect(chartWindow({ from: 500, to: 900 }, undefined)).toEqual({ from: 500, to: 900 });
    expect(chartWindow({ from: null, to: 900 }, undefined)).toBeNull();
    const short = results("car", { window: { from: 1600, to: 1900, how: "judge", n: 300 } });
    expect(chartWindow({ from: null, to: null }, short)).toEqual({ from: 1600, to: 1900 });
  });

  it("judges only a drift of a force large enough, as the engine does, and stands a waiting case's name out", () => {
    expect(headlineDrift(results("car"))).toBe(0.0079);
    // a lift of 0.05 N against 16 N of drag is too small for its drift to count
    const tiny = results("car");
    tiny.groups[0]!.vertical = force(0.05, { drift: 0.9 });
    expect(headlineDrift(tiny)).toBe(0.002);
    expect(waitingParts({ case: "run1", why: "run1 has too few forces to average yet" })).toEqual(["run1", " has too few forces to average yet"]);
    expect(waitingParts({ case: "run1", why: "run1's force files couldn't be read" })).toEqual(["run1", "'s force files couldn't be read"]);
    expect(waitingParts({ case: "run1", why: "something else" })).toEqual(["run1", ": something else"]);
  });
});

describe("Results", () => {
  it("lists each case's ClA, CdA, ClA/CdA, aero balance, verdict and drift over the judge's window, each linked to its page", async () => {
    const drifting = results("wing", { verdict: "not converged (plateau/oscillation)", updated: ago(7_200_000) });
    drifting.groups[0]!.vertical = force(120.5, { drift: 0.031, u: 2.4 });
    drifting.axes.vertical = "downforce";
    list(engine({ docs: [balanced("car"), drifting] }));

    const car = within(await waitFor(() => row("car")));
    expect(screen.getByRole("link", { name: "car" })).toHaveAttribute("href", "/app/results/car");
    // in every list's order (listRow.tsx): the case, its verdict, its numbers right-aligned in tabular figures, when its
    // forces were written, and Open last; its numbers those its results page leads with
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Case", "Verdict", "ClA (m²)", "CdA (m²)", "ClA/CdA", "Aero balance (front)", "Forces written", "Open",
    ]);
    for (const name of ["ClA (m²)", "CdA (m²)", "ClA/CdA"]) {
      expect(screen.getByRole("columnheader", { name })).toHaveClass("text-right", "tabular-nums");
    }
    // its symbols in the mono font, so ClA can't be read as CIA
    expect(screen.getByRole("columnheader", { name: "ClA (m²)" }).querySelector(".sym")).toHaveTextContent(/^ClA$/);
    expect(car.getByRole("link", { name: "Open the results of car" })).toHaveAttribute("href", "/app/results/car");
    expect(car.getByText(/Steady · iterations 0 to 2,000 · 0\.48 M cells/)).toBeInTheDocument();
    // its lift and its drag over q (964 Pa), each ± how sure it is, and their ratio: a whole model's as they are
    expect(car.getByText("0.01667")).toBeInTheDocument();
    expect(car.getByText("lift ± 0.00010")).toBeInTheDocument();
    expect(car.getByText("0.01672")).toBeInTheDocument();
    expect(car.getByText("± 0.000010")).toBeInTheDocument();
    expect(car.getByText("0.997")).toBeInTheDocument();
    expect(car.getByText("± 0.0063")).toBeInTheDocument();
    // its forces in N are on its results page, not here
    expect(car.queryByText("16.12")).not.toBeInTheDocument();
    // its aero balance, once its axles are set: the share of its lift on the front axle, ± how sure it is
    expect(screen.getByRole("columnheader", { name: "Aero balance (front)" })).toBeInTheDocument();
    expect(car.getByText("42.0 %")).toBeInTheDocument();
    expect(car.getByText("± 0.40 points")).toBeInTheDocument();
    expect(car.getByText("Converged")).toBeInTheDocument(); // the judge's "converged (steady)", why on hover
    expect(car.getByText("drift 0.8 %")).toBeInTheDocument(); // under its verdict, named as no heading names it
    expect(car.getByText("1 hour ago")).toBeInTheDocument();
    // only its total group: the mirrors' 30 % drift isn't its headline
    expect(car.queryByText("drift 30.0 %")).not.toBeInTheDocument();

    const wing = within(row("wing"));
    expect(wing.getByText("0.125")).toBeInTheDocument(); // 120.5 N of downforce over q
    expect(wing.getByText("downforce ± 0.0025")).toBeInTheDocument();
    expect(wing.getByText("7.48")).toBeInTheDocument();
    expect(wing.getByText("–")).toBeInTheDocument(); // no axles set: no balance
    expect(wing.getByText("Not converged")).toBeInTheDocument();
    expect(wing.getByText("drift 3.1 %").closest("[title]")).toHaveAttribute("title", expect.stringMatching(/run it longer before comparing/));
    expect(screen.queryByText("Not averaged yet")).not.toBeInTheDocument();
    // two cases with results, so two to compare
    expect(screen.getByRole("link", { name: "Compare two cases" })).toHaveAttribute("href", "/app/compare");
  });

  it("doubles a half model's ClA and CdA for the whole car, and says so in its line", async () => {
    list(engine({ docs: [results("half", { symmetry: ["symmetry"] })] }));
    const half = within(await waitFor(() => row("half")));
    expect(half.getByText("Steady · iterations 0 to 2,000 · 0.48 M cells · a half model, doubled")).toBeInTheDocument();
    expect(half.getByText("0.03333")).toBeInTheDocument();
    expect(half.getByText("lift ± 0.00021")).toBeInTheDocument();
    expect(half.getByText("0.03344")).toBeInTheDocument();
    expect(half.getByText("0.997")).toBeInTheDocument(); // their ratio, the same for both halves
  });

  it("lists the cases it can't average yet, and why", async () => {
    list(engine({ docs: [results("car")], waiting: [{ case: "run2", why: "run2 has too few forces to average yet: let it solve longer" }] }));
    expect(await screen.findByText("Not averaged yet")).toBeInTheDocument();
    expect(screen.getByText("run2")).toHaveClass("font-medium");
    expect(screen.getByText("has too few forces to average yet: let it solve longer")).toBeInTheDocument();
  });

  it("says how a case gets results when none has any, and points to Solve", async () => {
    list(engine({ waiting: [{ case: "run2", why: "run2 has too few forces to average yet: let it solve longer" }] }));
    expect(await screen.findByText("No results yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Solve" })).toHaveAttribute("href", "/app/solve");
    expect(screen.getByText("Not averaged yet")).toBeInTheDocument();
  });

  it("says an engine before API 1.23 can't show results, and asks it only once", async () => {
    const { asked } = list(engine({ old: true }));
    expect(await screen.findByText("Your engine can't show results yet")).toBeInTheDocument();
    expect(screen.getByText(/API 1\.22 or older/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(asked).toEqual(["/results"]);
  });

  it("says why the list didn't load", async () => {
    const e = engine();
    e.transport.request = async () => { throw new EngineError("internal", "boom", 500); };
    list(e);
    expect(await screen.findByText("The results didn't load")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("The engine hit an error");
  });
});

/** A wing's results: 120.5 N of downforce and 40 N of drag, the most downforce and the most drag. */
function wingResults(): CaseResults {
  const wing = results("wing");
  wing.axes.vertical = "downforce";
  wing.groups[0]!.vertical = force(120.5);
  wing.groups[0]!.drag = force(40);
  return wing;
}

/** The cases' names in the order listed: the table's rows, or a phone's cards. */
const listed = () => (screen.queryByRole("table")
  ? screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("link")[0]!.textContent)
  : within(screen.getByRole("list", { name: "Results" })).getAllByRole("listitem")
    .map((li) => within(li).getAllByRole("link")[0]!.textContent));

describe("the Results screen's order", () => {
  it("lists the newest first, or the best first by the number picked, kept in the address beside its filter", async () => {
    const user = userEvent.setup();
    // as the engine lists them, the newest first: a body that lifts, a wing, and half a body, doubled for the whole
    const { router } = list(engine({ docs: [results("car"), wingResults(), results("half", { symmetry: ["symmetry"] })] }));
    await screen.findByRole("link", { name: "car" });
    expect(listed()).toEqual(["car", "wing", "half"]);
    const sort = screen.getByRole("combobox", { name: "Sort" });
    expect(sort).toHaveValue("newest");
    expect(within(sort).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Newest first", "Most downforce first", "Least drag first", "Most downforce for its drag first",
      "Most on the front axle first",
    ]);
    // a lift is a downforce below 0: half a body's, doubled, is more lift than the whole body's
    await user.selectOptions(sort, "Most downforce first");
    expect(router.state.location.search).toBe("?sort=downforce");
    expect(listed()).toEqual(["wing", "car", "half"]);
    await user.selectOptions(sort, "Least drag first");
    expect(listed()).toEqual(["car", "half", "wing"]);
    // the two bodies tie, as much lift as drag, so in the engine's order
    await user.selectOptions(sort, "Most downforce for its drag first");
    expect(listed()).toEqual(["wing", "car", "half"]);
    // with a filter by name too: both in the address
    await user.selectOptions(sort, "Least drag first");
    await user.type(screen.getByRole("searchbox", { name: "Filter results" }), "a");
    expect(router.state.location.search).toBe("?sort=drag&q=a");
    expect(listed()).toEqual(["car", "half"]);
    // the newest first again: the address keeps the filter alone
    await user.selectOptions(sort, "Newest first");
    expect(router.state.location.search).toBe("?q=a");
    expect(listed()).toEqual(["car", "half"]);
  });

  it("reads its order from the address, and has none to pick with a single case", async () => {
    const e = engine({ docs: [results("car"), wingResults()] });
    renderScreen(<Results />, { path: "/app/results", at: "/app/results?sort=downforce", transport: e.transport });
    await screen.findByRole("link", { name: "car" });
    expect(screen.getByRole("combobox", { name: "Sort" })).toHaveValue("downforce");
    expect(listed()).toEqual(["wing", "car"]);
    cleanup();
    list(engine({ docs: [results("car")] }));
    await screen.findByRole("link", { name: "car" });
    expect(screen.queryByRole("combobox", { name: "Sort" })).toBeNull();
  });
});

describe("the Results screen's filter by name", () => {
  it("keeps the cases whose name has what's typed, in the address, those not averaged yet too, and says what it found, or that none does", async () => {
    const user = userEvent.setup();
    const waiting = [{ case: "run2", why: "run2 has too few forces to average yet" }];
    const { router } = list(engine({ docs: [results("car"), results("wing")], waiting }));
    expect(await screen.findByRole("link", { name: "car" })).toBeInTheDocument();
    const box = screen.getByRole("searchbox", { name: "Filter results" });
    await user.type(box, "WI"); // whatever the case of its letters
    expect(router.state.location.search).toBe("?q=WI");
    expect(screen.getByRole("link", { name: "wing" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "car" })).toBeNull();
    expect(screen.queryByText("Not averaged yet")).toBeNull();
    await waitFor(() => expect(said()).toBe("1 of 2 cases with results"), { timeout: 2000 }); // once the typing stops
    // still two cases to compare, whatever is typed
    expect(screen.getByRole("link", { name: "Compare two cases" })).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, "run2");
    expect(screen.getByRole("heading", { name: "No case with results matches" })).toBeInTheDocument();
    expect(screen.getByText("Not averaged yet")).toBeInTheDocument();
    await waitFor(() => expect(said()).toBe("No case with results matches, 1 case not averaged yet"), { timeout: 2000 });
    await user.clear(box);
    expect(router.state.location.search).toBe("");
    expect(screen.getByRole("link", { name: "car" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "wing" })).toBeInTheDocument();
  });
});

describe("Results on a phone", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows each case as a card: its name, what it is and its verdict, then its numbers two by two", async () => {
    stubPhone();
    list(engine({ docs: [balanced("car")] }));
    const card = within((await screen.findByRole("link", { name: "car" })).closest("li")!);
    expect(screen.queryByRole("table")).toBeNull();
    expect(card.getByText("Steady · iterations 0 to 2,000 · 0.48 M cells")).toBeInTheDocument();
    // its verdict beside its name, as every list's card has its badge, with no hint to Tab to under the card's link,
    // and why in words under them: a phone has no hover
    expect(card.getByText("Converged").closest("[tabindex]")).toBeNull();
    expect(card.getByText("Converged: steady")).toBeInTheDocument();
    // and when its forces were written, last
    expect(card.getByText("forces written").querySelector("time")).toHaveTextContent("1 hour ago");
    // its numbers as its results page's tiles have them, each with its label, its unit and how sure it is together,
    // in their order, and the drift last
    const terms = Array.from(card.getByText("Drift").closest("dl")!.querySelectorAll("dt"));
    expect(terms.map((dt) => [dt.textContent, dt.nextElementSibling!.textContent!.replace(/\u00a0/g, " ")])).toEqual([
      ["ClA (lift)", "0.01667 m² ± 0.00010"],
      ["CdA", "0.01672 m² ± 0.000010"],
      ["ClA/CdA", "0.997 ± 0.0063"],
      ["Aero balance (front)", "42.0 % ± 0.40 points"],
      ["Drift", "0.8 %"],
    ]);
  });

  it("puts its cards in the order picked", async () => {
    stubPhone();
    const e = engine({ docs: [results("car"), wingResults()] });
    renderScreen(<Results />, { path: "/app/results", at: "/app/results?sort=downforce", transport: e.transport });
    await screen.findByRole("link", { name: "car" });
    expect(screen.queryByRole("table")).toBeNull();
    expect(listed()).toEqual(["wing", "car"]);
    expect(screen.getByRole("combobox", { name: "Sort" })).toHaveValue("downforce");
  });

  it("shows each force group's forces and coefficients as a card: its name whole, its numbers two by two", async () => {
    stubPhone();
    const doc = results("car");
    doc.groups[0]!.drag = force(16.1191, { drift: 0.02 }); // a drift over 1 % warns on a card too
    page("car", engine({ docs: [doc] }));
    const card = async (title: string) => (await screen.findByRole("heading", { name: title })).closest("section")!;
    const groups = (c: HTMLElement) => within(c).getAllByRole("listitem");
    const value = (li: HTMLElement, label: string) =>
      within(li).getByText((_, el) => el?.tagName === "DT" && el.textContent === label).nextElementSibling as HTMLElement;
    const warns = (el: HTMLElement) => within(el).queryByTitle(/run it longer/) !== null;

    // its forces: the drag's on the left and the lift's on the right, then L/D; the standard deviation from xl, as in
    // the table, so the words don't say it
    const forces = await card("Forces");
    expect(within(forces).queryByRole("table")).toBeNull();
    expect(within(forces).getByText(/^Each force group's mean/)).toHaveTextContent(
      "Each force group's mean over the window, in N, ± how sure it is and its drift.");
    expect(within(forces).getByText(/^How sure it is: the 95 % interval of 5 batch means, from 25 values\. Its drift:/))
      .not.toBeVisible(); // under How to read it
    const [total, mirrors] = groups(forces);
    expect(within(total!).getByText("forceCoeffs")).toBeInTheDocument();
    expect(within(total!).getByText("Total")).toBeInTheDocument();
    expect(within(total!).getByText("body")).toBeInTheDocument();
    expect(value(total!, "Drag (N)")).toHaveTextContent("16.12 ± 0.0097");
    expect(value(total!, "Lift (N)")).toHaveTextContent("16.07 ± 0.1");
    expect(value(total!, "Drag drift")).toHaveTextContent("2.0 %");
    expect(warns(value(total!, "Drag drift"))).toBe(true);
    expect(value(total!, "Lift drift")).toHaveTextContent("0.8 %");
    expect(warns(value(total!, "Lift drift"))).toBe(false);
    expect(value(total!, "L/D")).toHaveTextContent("0.997");
    // the mirrors: no Total, and too small for their 30 % drift to warn of
    expect(within(mirrors!).getByText("mirrorL, mirrorR")).toBeInTheDocument();
    expect(within(mirrors!).queryByText("Total")).toBeNull();
    expect(value(mirrors!, "Drag drift")).toHaveTextContent("30.0 %");
    expect(warns(value(mirrors!, "Drag drift"))).toBe(false);

    // its coefficients: the drag's on the left and the lift's on the right, then the area they are over
    const coefficients = await card("Coefficients");
    expect(within(coefficients).queryByRole("table")).toBeNull();
    const [totalC, mirrorsC] = groups(coefficients);
    expect(within(totalC!).getByText("forceCoeffs")).toBeInTheDocument();
    expect(value(totalC!, "CdA (m²)")).toHaveTextContent("0.01672");
    expect(value(totalC!, "ClA (m²)")).toHaveTextContent("0.01667");
    expect(value(totalC!, "Cd")).toHaveTextContent("0.2986");
    expect(value(totalC!, "Cl")).toHaveTextContent("0.2976");
    expect(value(totalC!, "Aref (m²)")).toHaveTextContent("0.056");
    expect(value(mirrorsC!, "Cd")).toHaveTextContent("–"); // no forceCoeffs covers them
    // its residuals stay a table: on a phone without First (from sm), so Fell fits a 320 px screen
    const residuals = within(await card("Residuals"));
    expect(residuals.getByRole("table")).toBeInTheDocument();
    expect(residuals.getByRole("columnheader", { name: "First" })).toHaveClass("hidden", "sm:table-cell");
    expect(residuals.getByText("1.9 orders")).toBeInTheDocument();
  });
});

describe("a case's results", () => {
  it("shows its headline numbers, its forces and coefficients by group, its residuals and its window", async () => {
    const doc = results("car");
    page("car", engine({ docs: [doc] }));
    expect(await screen.findByText("0.01672 m²")).toBeInTheDocument(); // its CdA
    expect(screen.getByRole("heading", { name: "car" })).toBeInTheDocument();
    // when its forces were written, and the exact time: a touch screen can't hover for it
    expect(screen.getByText(/^Results · Steady, iterations 0 to 2,000 · 0\.48 M cells · forces written 1 hour ago \(.+\)$/))
      .toHaveTextContent(`(${formatDateTime(doc.updated)})`);
    expect(screen.getByRole("link", { name: "Results" })).toHaveAttribute("href", "/app/results");
    expect(screen.getByRole("link", { name: "Compare…" })).toHaveAttribute("href", "/app/compare?a=car");
    expect(screen.getByRole("link", { name: "judge's verdict" })).toHaveAttribute("href", "/glossary#the-judges-verdict");
    expect(screen.queryByRole("link", { name: "Its run" })).toBeNull();    // a case you made, with no run listed
    // its race-car numbers: ClA, CdA and ClA/CdA, each ± how sure it is, with its force's drift
    expect(screen.getByText(wholeText("ClA (lift)"))).toBeInTheDocument();
    expect(screen.getByText("0.01667 m²")).toBeInTheDocument();
    expect(screen.getByText("± 0.00010 m² · drift 0.8 %")).toBeInTheDocument();
    expect(screen.getByText("± 0.000010 m² · drift 0.2 %")).toBeInTheDocument();
    expect(screen.getByText("± 0.0063 · its lift over its drag")).toBeInTheDocument();
    // no aero balance from an engine before API 1.28
    expect(screen.getByText("Your engine is older than the balance (API 1.28): update Mesh Doctor for it")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument(); // a whole model: nothing to double
    // its forces at other speeds, from its run's at 40 m/s (144 km/h) by the square of the speed
    const speeds = within(screen.getByRole("table", { name: "Its lift, drag and drag power at each speed" }));
    expect(speeds.getAllByRole("row")).toHaveLength(6); // its header; 40, 60, 80 and 100 km/h; its run's 144
    expect(speeds.getByText("Its run")).toBeInTheDocument();
    expect(speeds.getByText("16.07 N")).toBeInTheDocument();
    expect(speeds.getByText("7.773 N")).toBeInTheDocument(); // its drag at 100 km/h: 16.12 N x (27.8 / 40)²
    expect(speeds.getByText("216 W")).toBeInTheDocument();
    expect(speeds.getByText("645 W")).toBeInTheDocument(); // its run's: 16.12 N x 40 m/s
    expect(screen.getByText("Averaged over the judge's window: after iteration 1,600, up to 2,000 (400 values)")).toBeInTheDocument();
    expect(screen.getByText("Converged")).toBeInTheDocument();
    expect(screen.getByText("steady")).toBeInTheDocument(); // why, after it
    expect(screen.getByRole("button", { name: "The judge's window" })).toBeDisabled();

    // each group in both tables, the total one marked
    expect(screen.getAllByText("Total")).toHaveLength(2);
    expect(screen.getAllByText("mirrorL, mirrorR")).toHaveLength(2);
    // the mirrors are too small for their drift to warn of
    expect(screen.getByText("30.0 %").closest("[title]")).toBeNull();
    expect(screen.getByText(wholeText(/CdA and ClA are each force over q, ½ ρ U² = 964 Pa \(ρ 1\.205 kg\/m³, U 40 m\/s\)/)))
      .toBeInTheDocument();
    expect(screen.getByText("p")).toBeInTheDocument();
    expect(screen.getByText("1.9 orders")).toBeInTheDocument();
    expect(screen.getByText("0.00645")).toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("leads with its numbers, and what they are over; its warnings under them; the window's form under its charts", async () => {
    const user = userEvent.setup();
    const scrolled: Element[] = []; // jsdom has no scrolling: note what would have scrolled into view
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value(this: Element) { scrolled.push(this); },
    });
    try {
      page("car", engine({ docs: [results("car", { warnings: ["Its mesh has a symmetry plane (symmetry): if it is half a model, double its forces."] })] }));
      const cda = await screen.findByText("0.01672 m²");
      const chart = await screen.findByRole("img", { name: "Drag of forceCoeffs over the run, in N" });
      const order = [
        screen.getByText("Averaged over the judge's window: after iteration 1,600, up to 2,000 (400 values)"),
        screen.getByText("Converged"),
        cda,
        screen.getByRole("note"),
        screen.getByRole("table", { name: "Its lift, drag and drag power at each speed" }),
        screen.getByRole("columnheader", { name: "Drag (N)" }), // every group's forces
        chart,
        screen.getByRole("form", { name: "Averaging window" }),
        screen.getByRole("columnheader", { name: "CdA (m²)" }), // every group's coefficients
      ];
      order.slice(1).forEach((el, i) => {
        expect(order[i]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING, `${i + 1} after ${i}`).toBeTruthy();
      });
      // the window's form says how to ask for another, not again which it is
      expect(screen.getByText("To average its forces over other iterations, type From and To, or drag the edges of the shaded part on the charts above.")).toBeInTheDocument();

      // Change the window, by the numbers: the window's From in sight, and focused to type in
      await user.click(screen.getByRole("button", { name: "Change the window" }));
      const from = screen.getByLabelText("From (iteration)");
      expect(from).toHaveFocus();
      expect(scrolled).toEqual([from]);
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("brings the window's From back into sight once the charts above it are drawn, if Change the window came first", async () => {
    // Read, the force history draws charts much taller than the line that stood for them, which pushed the form down,
    // out of sight, on a phone (a flaky browser test, pass 329).
    const user = userEvent.setup();
    const scrolled: Element[] = [];
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value(this: Element) { scrolled.push(this); },
    });
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    try {
      page("car", engine({ docs: [results("car")], holdForces: held }));
      await screen.findByText("16.12 N");
      expect(screen.getByText("Reading its force history…")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Change the window" }));
      const from = screen.getByLabelText("From (iteration)");
      expect(scrolled).toEqual([from]);
      release();
      await screen.findByRole("img", { name: "Drag of forceCoeffs over the run, in N" });
      await waitFor(() => expect(scrolled).toEqual([from, from]));
      expect(from).toHaveFocus();
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("says its warnings under its numbers, and marks a drift over 1 %", async () => {
    const doc = results("car", { warnings: ["Still drifting over the window (over 1 % between its two halves): forceCoeffs drag 2.0 %. Run longer before comparing these with another run."] });
    doc.groups[0]!.drag = force(16.1, { drift: 0.02 });
    page("car", engine({ docs: [doc] }));
    expect(await screen.findByRole("note")).toHaveTextContent(/Before you compare it.*forceCoeffs drag 2\.0 %/);
    expect(screen.getByText("± 0.000010 m² · drift 2.0 %")).toBeInTheDocument();
    expect(screen.getByText("2.0 %").closest("[title]")).toHaveAttribute("title", expect.stringMatching(/run it longer/));
  });

  it("averages over a window typed in, keeps it in the address, and goes back to the judge's", async () => {
    const user = userEvent.setup();
    const { asked, router } = page("car", engine({ docs: [results("car")] }));
    await screen.findByText("16.12 N");
    await user.type(screen.getByLabelText("From (iteration)"), "1000");
    await user.click(screen.getByRole("button", { name: "Average" }));
    expect(await screen.findByText("Averaged over the window asked for: after iteration 1,000, up to 2,000 (1,000 values)")).toBeInTheDocument();
    expect(screen.getByText("20 N")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?from=1000");
    expect(asked).toContain("/results/car?from=1000");
    expect(screen.getByLabelText("From (iteration)")).toHaveValue("1000");

    await user.click(screen.getByRole("button", { name: "The judge's window" }));
    expect(await screen.findByText(/Averaged over the judge's window/)).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
    expect(screen.getByLabelText("From (iteration)")).toHaveValue("");
  });

  it("charts its total group's drag and lift over the run with the window shaded, and another group's when picked", async () => {
    const user = userEvent.setup();
    page("car", engine({ docs: [results("car")] }));
    expect(await screen.findByRole("img", { name: "Drag of forceCoeffs over the run, in N" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Lift of forceCoeffs over the run, in N" })).toBeInTheDocument();
    expect(screen.getByText("The total group's drag and lift over the whole run, in N.")).toBeInTheDocument();
    expect(screen.getByText("The shaded part is the averaging window: drag its edges, or move them with the arrow keys, to average over another."))
      .not.toBeVisible(); // under How to read it
    for (const start of screen.getAllByRole("slider", { name: "Start of the averaged part" })) {
      expect(start).toHaveAttribute("aria-valuenow", "1600");
    }
    expect(screen.getAllByRole("slider", { name: "End of the averaged part" })[0]).toHaveAttribute("aria-valuenow", "2000");
    expect(screen.getByText(/after the run's first tenth: larger ones before it run off its edges\. Drawn from 201 of its 2,001 values: each stretch's lowest and highest, so a swing or a spike still shows\.$/)).toBeInTheDocument();
    // each force thin and light under its running mean, with its mean over the window the numbers are for dotted
    // across it, in the total group's colour, the first, as its row in the tables
    expect(screen.getByText(/^Each running mean is of 9 values in a row\./)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Lines" })).toHaveTextContent(
      "its valuestheir running meanmean over the window, ± how sure it is");
    const drag = screen.getByRole("img", { name: "Drag of forceCoeffs over the run, in N" });
    expect(drag.querySelector("path[data-faint]")).toHaveClass("stroke-chart-1");
    expect(drag.querySelector('line[data-level="mean over the window"]')).toHaveClass("stroke-chart-1");
    const rows = screen.getAllByRole("columnheader", { name: "Force group" })[0]!.closest("table")!.querySelectorAll("tbody tr");
    expect([...rows].map((r) => r.querySelector("span[aria-hidden]")?.getAttribute("class"))).toEqual([
      expect.stringContaining("bg-chart-1"), expect.stringContaining("bg-chart-2"),
    ]);
    // the total's box can't be unticked while it is the only one; ticking mirrors draws both, each one's running mean
    // in its colour, as its row, and no values thin and light
    const totalBox = screen.getByRole("checkbox", { name: "forceCoeffs (total)" });
    expect(totalBox).toBeChecked();
    expect(totalBox).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "mirrors" }));
    const both = screen.getByRole("img", { name: "Drag of forceCoeffs and mirrors over the run, in N" });
    expect(both.querySelector("path[data-faint]")).toBeNull();
    expect([...both.querySelectorAll("path:not([data-faint])")].map((p) => p.getAttribute("class")))
      .toEqual(expect.arrayContaining(["stroke-chart-1", "stroke-chart-2"]));
    // and each named at its line's end, as colour alone doesn't tell them apart
    expect([...both.querySelectorAll("[data-end-label]")].map((x) => x.textContent)).toEqual(["forceCoeffs", "mirrors"]);
    expect(screen.getByText("The drag and lift of forceCoeffs and mirrors over the whole run, in N, each in its colour."))
      .toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Lines" })).toHaveTextContent(
      "each group's running meanmean over the window, ± how sure it is");
    // then mirrors alone: its values and running mean in its own colour, as its row
    await user.click(totalBox);
    expect(screen.getByRole("img", { name: "Drag of mirrors over the run, in N" }).querySelector("path[data-faint]"))
      .toHaveClass("stroke-chart-2");
    expect(screen.getByText(/The mirrors group's drag and lift/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "mirrors" })).toBeDisabled();
  });

  it("draws several force groups on one chart, the total on charts of its own beside three others, one grey at a time", async () => {
    const user = userEvent.setup();
    const doc = results("car");
    const part = doc.groups[1]!;
    // seven groups: the total and six parts, in the order of their names, so the total has the first colour, body to
    // nose the next four, and wheels and wing are grey
    doc.groups = [doc.groups[0]!, ...["body", "floor", "mirrors", "nose", "wheels", "wing"].map((name) => ({ ...part, name }))];
    page("car", engine({ docs: [doc] }));
    await screen.findByRole("img", { name: "Drag of forceCoeffs over the run, in N" });
    const box = (name: string) => screen.getByRole("checkbox", { name });
    expect(screen.getByRole("group", { name: "Force groups" })).toHaveAccessibleDescription(
      "Tick one or more: with several, each one's running mean in its colour, named at its end where there's room (up "
      + "to four on a chart); past the five colours, grey, one at a time.");
    await user.click(box("wing"));
    const two = screen.getByRole("img", { name: "Drag of forceCoeffs and wing over the run, in N" });
    expect(two.querySelector('line[data-level="forceCoeffs\'s mean over the window"]')).toHaveClass("stroke-chart-1");
    expect(two.querySelector('line[data-level="wing\'s mean over the window"]')).toHaveClass("stroke-muted-foreground");
    expect(box("wheels")).toBeDisabled(); // a second grey would look like the first
    // the total and three others: the total's charts first, then theirs, each captioned with whose they are
    await user.click(box("floor"));
    await user.click(box("nose"));
    expect(screen.getByRole("img", { name: "Drag of forceCoeffs over the run, in N" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Drag of floor, nose and wing over the run, in N" })).toBeInTheDocument();
    expect(screen.getByText("Drag of floor, nose and wing (N)")).toBeInTheDocument();
    // each line named at its end: the total alone on its charts, needing none
    const ends = (name: string) => [...screen.getByRole("img", { name }).querySelectorAll("[data-end-label]")]
      .map((x) => x.textContent);
    expect(ends("Drag of floor, nose and wing over the run, in N")).toEqual(["floor", "nose", "wing"]);
    expect(ends("Drag of forceCoeffs over the run, in N")).toEqual([]);
    expect(screen.getByText(/ The total, forceCoeffs, has charts of its own, so the others' lines aren't squashed under it\.$/))
      .toBeInTheDocument();
    // without the total, one chart each again
    await user.click(box("forceCoeffs (total)"));
    expect(screen.getByRole("img", { name: "Lift of floor, nose and wing over the run, in N" })).toBeInTheDocument();
    expect(screen.getByText("Drag (N)", { selector: "figcaption" })).toBeInTheDocument();
    expect(screen.queryByText(/has charts of its own/)).not.toBeInTheDocument();
    // a fourth part: named by how many
    await user.click(box("body"));
    expect(ends("Drag of 4 groups over the run, in N")).toEqual(["body", "floor", "nose", "wing"]);
    // a fifth: past four on a chart, the key alone names them
    await user.click(box("mirrors"));
    expect(ends("Drag of 5 groups over the run, in N")).toEqual([]);
  });

  it("averages over the window its edges are moved to on a chart, and keeps it in the address", async () => {
    const { asked, router } = page("car", engine({ docs: [results("car")] }));
    const [start] = await screen.findAllByRole("slider", { name: "Start of the averaged part" });
    // Shift and an arrow: a tenth of the run, 200 iterations, earlier
    fireEvent.keyDown(start!, { key: "ArrowLeft", shiftKey: true });
    expect(start).toHaveAttribute("aria-valuenow", "1400");
    fireEvent.keyUp(start!, { key: "ArrowLeft" });
    expect(await screen.findByText("Averaged over the window asked for: after iteration 1,400, up to 2,000 (600 values)")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?from=1400");
    expect(asked).toContain("/results/car?from=1400");
    expect(screen.getByLabelText("From (iteration)")).toHaveValue("1400");
    // its end dragged to iteration 1,800: 9 tenths of the way along the plot's 576 px from 50 (640 px wide in tests)
    const [end] = screen.getAllByRole("slider", { name: "End of the averaged part" });
    fireEvent.pointerDown(end!, { pointerId: 1, buttons: 1, clientX: 626 });
    fireEvent.pointerMove(end!, { pointerId: 1, buttons: 1, clientX: 50 + 0.9 * 576 });
    fireEvent.pointerUp(end!, { pointerId: 1 });
    expect(await screen.findByText("Averaged over the window asked for: after iteration 1,400, up to 1,800 (400 values)")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?from=1400&to=1800");
    expect(screen.getByLabelText("To (iteration)")).toHaveValue("1800");
  });

  it("says an engine of API 1.23 can't chart its forces, and still shows its numbers", async () => {
    page("car", engine({ docs: [results("car")], oldForces: true }));
    expect(await screen.findByText("Your engine can't chart its forces yet")).toBeInTheDocument();
    expect(screen.getByText("16.12 N")).toBeInTheDocument();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
  });

  it("says what is wrong with a window before asking for it", async () => {
    const user = userEvent.setup();
    const { asked } = page("car", engine({ docs: [results("car")] }));
    await screen.findByText("16.12 N");
    await user.type(screen.getByLabelText("From (iteration)"), "2000");
    await user.type(screen.getByLabelText("To (iteration)"), "1000");
    expect(screen.getByText("From must come before To.")).toBeInTheDocument();
    expect(screen.getByLabelText("From (iteration)")).toHaveAttribute("aria-invalid", "true");
    await user.click(screen.getByRole("button", { name: "Average" }));
    expect(asked.filter((p) => p.startsWith("/results/") && p.includes("?"))).toEqual([]); // no window asked for
    expect(screen.getByLabelText("From (iteration)")).toHaveFocus(); // the field to fix, which says what's wrong
  });

  it("says why a window can't be averaged, and keeps the window to change", async () => {
    page("car", engine({ docs: [results("car")] }), "?from=3000");
    expect(await screen.findByText("Nothing to average")).toBeInTheDocument();
    expect(screen.getByText("car's forces end at 2000, before the window's from (3000): pick an earlier one")).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue("3000");
    expect(screen.getByRole("button", { name: "The judge's window" })).toBeEnabled();
    // its forces stay charted, to move the window back to where there are some
    expect(await screen.findByRole("img", { name: "Drag of forceCoeffs over the run, in N" })).toBeInTheDocument();
  });

  it("says a case with too few forces has nothing to average yet", async () => {
    page("run2", engine({ refuse: { run2: new EngineError("not-ready", "run2 has too few forces to average yet: let it solve longer", 409) } }));
    expect(await screen.findByText("Nothing to average")).toBeInTheDocument();
    expect(screen.getByText("run2 has too few forces to average yet: let it solve longer")).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Averaging window" })).not.toBeInTheDocument();
  });

  it("says when there is no such case, or the engine is too old to say", async () => {
    page("gone", engine({ docs: [] }));
    expect(await screen.findByText("No such case")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See the cases with results" })).toHaveAttribute("href", "/app/results");
  });

  it("says an engine before API 1.23 can't show a case's results", async () => {
    page("car", engine({ old: true }));
    expect(await screen.findByText("Your engine can't show results yet")).toBeInTheDocument();
  });

  it("says a transient run's window in seconds of flow", async () => {
    const doc = results("ddes", { transient: true, start: 0.001, end: 0.3, window: { from: 0.12, to: 0.3, how: "settled", n: 1800 } });
    page("ddes", engine({ docs: [doc] }));
    expect(await screen.findByText(/Transient, 0\.001 s to 0\.3 s of flow/)).toBeInTheDocument();
    expect(screen.getByText("Averaged from when its forces settled: after 0.12 s, up to 0.3 s (1,800 values)")).toBeInTheDocument();
    expect(screen.getByLabelText("From (s)")).toBeInTheDocument();
  });

  it("doubles a half model's numbers for the whole car, says so instead of the engine's warning, and not once you say it isn't half a car", async () => {
    const user = userEvent.setup();
    const warning = "Its mesh has a symmetry plane (symmetryPlane): if it is half a model, its forces, CdA and ClA are for the half, so double them for the whole; Cd and Cl are as its forceCoeffs takes them.";
    page("car", engine({ docs: [results("car", { symmetry: ["symmetryPlane"], warnings: [warning] })] }));
    const doubled = await screen.findByRole("checkbox", { name: /^Double it for the whole car/ });
    expect(doubled).toBeChecked();
    expect(screen.getByText(/^Its mesh has a symmetry plane \(symmetryPlane\), so it may be half a car/)).toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    // ClA and CdA doubled, and how sure they are; ClA/CdA the same for both halves
    expect(screen.getByText("0.03333 m²")).toBeInTheDocument();
    expect(screen.getByText("0.03344 m²")).toBeInTheDocument();
    expect(screen.getByText("± 0.00021 m² · drift 0.8 %")).toBeInTheDocument();
    expect(screen.getByText("± 0.0063 · its lift over its drag")).toBeInTheDocument();
    // its forces at other speeds, the whole car's; its forces by group, the half's, as its run gives them
    const whole = within(screen.getByRole("table", { name: "The whole car's lift, drag and drag power at each speed" }));
    expect(whole.getByText("32.24 N")).toBeInTheDocument();
    expect(screen.getByText("16.12")).toBeInTheDocument();

    await user.click(doubled);
    expect(doubled).not.toBeChecked();
    expect(screen.getByText("0.01667 m²")).toBeInTheDocument();
    expect(screen.getByText("0.01672 m²")).toBeInTheDocument();
    const half = within(screen.getByRole("table", { name: "Its lift, drag and drag power at each speed" }));
    expect(half.getByText("16.12 N")).toBeInTheDocument();
  });

  it("takes its forces to the speeds you type, and says what is wrong with them, keeping the last speeds' table", async () => {
    const user = userEvent.setup();
    page("car", engine({ docs: [results("car")] }));
    const field = await screen.findByLabelText("Speeds (km/h)");
    expect(field).toHaveValue("40, 60, 80, 100");
    const table = () => within(screen.getByRole("table", { name: "Its lift, drag and drag power at each speed" }));
    await user.clear(field);
    await user.type(field, "200 72");
    expect(table().getAllByRole("row")).toHaveLength(4); // its header; 72 km/h, its run's 144 and 200 km/h
    expect(table().getByText("4.03 N")).toBeInTheDocument(); // its drag at 20 m/s: 16.12 N x (20 / 40)²
    expect(table().getByText("80.6 W")).toBeInTheDocument();
    expect(table().getByText("31.09 N")).toBeInTheDocument();
    expect(table().getByText("1.73 kW")).toBeInTheDocument();
    expect(field).not.toHaveAttribute("aria-invalid");

    await user.type(field, " fast");
    expect(screen.getByText("fast isn't a speed: type numbers in km/h, with commas or spaces between.")).toBeInTheDocument();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription("fast isn't a speed: type numbers in km/h, with commas or spaces between.");
    expect(table().getAllByRole("row")).toHaveLength(4); // the last speeds' table stays
  });

  it("leads with the whole car's aero balance once its axles are set: the share on the front axle and its centre of pressure", async () => {
    const doc = balanced("car");
    // a whole model: its side force, yaw and roll too
    Object.assign(doc.groups[0]!, { side: force(0.5, { u: 0.01 }), yaw: force(-1.2, { u: 0.02 }), roll: force(0.31, { u: 0.01 }) });
    page("car", engine({ docs: [doc] }));
    expect(await screen.findAllByText("42.0 %")).toHaveLength(2); // its tile, and its Aero balance card
    expect(screen.getByText("Aero balance (front)")).toBeInTheDocument();
    expect(screen.getByText("± 0.40 points · centre of pressure 0.87 m behind the front axle")).toBeInTheDocument();
    // the card: the axles it is about, each axle's load, the share and centre of pressure, and the side force, yaw and roll
    expect(screen.getByText("How its lift splits between its axles, from the moments of forceCoeffs.")).toBeInTheDocument();
    const caseLink = screen.getByRole("link", { name: "case's page" });
    expect(caseLink).toHaveAttribute("href", "/app/cases/car#axles");
    expect(caseLink.parentElement).toHaveTextContent(/^Its front axle at x = 0\.2 m, its rear at x = 1\.73 m \(a wheelbase of 1\.53 m\), its ground at z = 0 m, as set on its case's page\. The moments are about the front tyres' line on the ground, so its drag's pitching moment counts\.$/);
    expect(caseLink.parentElement).not.toBeVisible(); // under How to read it
    expect(screen.getByText("6.75")).toBeInTheDocument();
    expect(screen.getByText("9.32")).toBeInTheDocument();
    expect(screen.getByText("0.87 m behind the front axle")).toBeInTheDocument();
    expect(screen.getByText("± 0.0060 m")).toBeInTheDocument();
    for (const label of ["Front axle (N)", "Rear axle (N)", "On the front axle", "Centre of pressure", "Side force (N)", "Yaw (N m)", "Roll (N m)"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText("-1.2")).toBeInTheDocument();
    // and charted over the run: the share of its lift on the front axle, its line the running mean of its front
    // axle's force over its lift's, with its mean over the window dotted across it, ± how sure it is
    const share = await screen.findByRole("img", { name: "The share of forceCoeffs's lift on the front axle over the run, in %" });
    expect(screen.getByText("On the front axle (%)", { selector: "figcaption" })).toBeInTheDocument();
    expect(screen.getByText("The total group's drag and lift over the whole run, in N, and the share of its lift on the front axle, in %."))
      .toBeInTheDocument();
    expect(screen.getByText(/^The shaded part is the averaging window: .+ The share's line is its front axle's running mean over its lift's, as its share over the window is a ratio of the window's means, which a swinging lift doesn't skew\. It has no value where its lift is under 5 % of its drag\.$/))
      .not.toBeVisible(); // under How to read it
    expect(share.querySelector("path[data-faint]")).toHaveClass("stroke-chart-1");
    expect(share.querySelector('line[data-level="mean over the window"]')).toHaveClass("stroke-chart-1");
    expect(screen.queryByText(/has no share on the front axle/)).not.toBeInTheDocument();
  });

  it("leads to its case's page to set its axles, for its aero balance", async () => {
    page("car", engine({ docs: [results("car", { schemaVersion: "1.2", axles: null, moments: false, balanceGroup: null })] }));
    const link = await screen.findByRole("link", { name: "Set its axles" });
    expect(link).toHaveAttribute("href", "/app/cases/car#axles");
    expect(link.parentElement).toHaveTextContent(/^Set its axles on its case's page$/);
  });

  it("says the walls whose y+ is out of range with its warnings, and its Wall y+ at its foot, as its case's page has it", async () => {
    page("car", engine({ docs: [results("car")], yplus: { ...structuredClone(COARSE_YPLUS), case: "car", time: "1500" } }));
    const warning = await screen.findByText(/^Wall y\+ is out of range on part of ground \(76\.8\s% of its area in range\): /);
    expect(warning.closest("[role=note]")).toHaveTextContent(/^Before you compare it/);
    const table = await screen.findByRole("table", { name: "Wall y+ of car" });
    expect(within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0]!.textContent))
      .toEqual(["ground", "ahmed"]);
    // at its foot, after its residuals
    expect(screen.getByText("1.9 orders").compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // of iteration 1,500: worked out before its window's end, which Work out again catches up with
    expect(screen.getByText("Worked out at iteration 1,500, before this window's end at 2,000: Work out again reads its "
      + "latest result.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Work out again" })).not.toHaveAttribute("aria-disabled");
  });

  it("shows no Wall y+ from an engine that can't work it out, nor a Domain size before API 1.34; one that hasn't worked y+ out says so, and warns of nothing", async () => {
    page("car", engine({ docs: [results("car")] }));
    expect(await screen.findByText("0.01672 m²")).toBeInTheDocument();
    expect(screen.queryByText("Wall y+")).not.toBeInTheDocument();
    expect(screen.queryByText("Domain size")).not.toBeInTheDocument();
    cleanup();
    page("car", engine({ docs: [results("car")], yplus: new EngineError("not-found", "no y+ of car: a yplus job works it out", 404) }));
    expect(await screen.findByText(/^Not worked out yet\. Work out y\+ runs OpenFOAM's yPlus on its latest result/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Work out y+" })).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    cleanup();
    page("car", engine({ docs: [results("car")], yplus: { ...structuredClone(COARSE_YPLUS), case: "car" } }));
    expect(await screen.findByRole("table", { name: "Wall y+ of car" })).toBeInTheDocument();
    expect(screen.queryByText(/^Worked out at /)).not.toBeInTheDocument(); // of iteration 2,000, where its window ends
    expect(screen.queryByText("Domain size")).not.toBeInTheDocument();      // an engine of API 1.31
  });

  it("in the demo, shows its recorded results and says it can't average over another window", async () => {
    const user = userEvent.setup();
    renderScreen(<CaseResultsPage />, { path: "/demo/results/:name", at: "/demo/results/ahmed-25-coarse", transport: demoTransport(undefined, 0) });
    expect(await screen.findByText("0.03344 m²")).toBeInTheDocument(); // its CdA, doubled for the whole body
    expect(screen.getByText(/recorded demo/)).toBeInTheDocument();
    // half a model: doubled, as its line says instead of the engine's warning of its symmetry plane
    expect(screen.getByRole("checkbox", { name: /^Double it for the whole car/ })).toBeChecked();
    // its recorded y+: its ground partly out of range, the one thing to know before you compare it (the engine's
    // warning of its symmetry plane is that line), and its Wall y+ at its foot
    const warning = await screen.findByText(/^Wall y\+ is out of range on part of ground \(76\.8\s% of its area in range\): /);
    const note = warning.closest<HTMLElement>("[role=note]")!;
    expect(note).toHaveTextContent(/^Before you compare it/);
    expect(within(note).getAllByRole("listitem")).toEqual([warning]);
    const yplus = (await screen.findByRole("table", { name: "Wall y+ of ahmed-25-coarse" })).closest("section")!;
    expect(within(yplus).getByRole("button", { name: "Work out again" })).toHaveAccessibleDescription(
      "The demo can't work it out again: with your own engine paired, this reads the case's latest result.");
    // its domain size at its foot too, above its Wall y+: the half body's blockage over the usual 1.5 %
    const domain = (await screen.findByRole("table", { name: "Domain size of ahmed-25-coarse" })).closest("section")!;
    expect(within(domain).getByText("Outside limits")).toBeInTheDocument();
    expect(within(domain).getByRole("note")).toHaveTextContent(/^The model blocks 2\.49\s% of the domain's cross-section/);
    expect(domain.compareDocumentPosition(yplus) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // its aero balance, from the real run's moments about the body's nose and tail: its axle loads doubled, its share not
    expect(screen.getAllByText("24.6 %")).toHaveLength(2);
    expect(screen.getByText("± 0.027 points · centre of pressure 0.787 m behind the front axle")).toBeInTheDocument();
    expect(screen.getByText("How its lift splits between its axles, from the moments of forcesTotal.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "case's page" }).parentElement).toHaveTextContent(
      /^Its front axle at x = 0 m, its rear at x = −1\.044 m \(a wheelbase of 1\.044 m\), its ground at z = 0 m, as set on its case's page\. .+ Its axle loads are the whole car's, doubled/);
    expect(screen.getByText("7.902")).toBeInTheDocument();
    expect(screen.getByText("24.23")).toBeInTheDocument();
    expect(screen.queryByText("Side force (N)")).not.toBeInTheDocument(); // half a model
    // its recorded solve's page
    expect(await screen.findByRole("link", { name: "Its run" })).toHaveAttribute("href", "/demo/solve/ahmed-25-coarse");
    // its recorded forces, every 4th iteration's: of forcesTotal first, the group its balance is of, with its share
    // on the front axle, as the total group (a forceCoeffs) writes no moments
    expect(await screen.findByRole("img", { name: "Drag of forcesTotal over the run, in N" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Lift of forcesTotal over the run, in N" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "The share of forcesTotal's lift on the front axle over the run, in %" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "forcesTotal" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "forceCoeffs (total)" })).not.toBeChecked();
    expect(screen.queryByText(/Drawn from/)).not.toBeInTheDocument();
    // both: forcesTotal's share alone, as forceCoeffs has no moments
    await user.click(screen.getByRole("checkbox", { name: "forceCoeffs (total)" }));
    expect(screen.getByRole("img", { name: "The share on the front axle of the lift of forcesTotal over the run, in %" }))
      .toBeInTheDocument();
    expect(screen.getByText(/ forceCoeffs has no moments, so no share on the front axle\.$/)).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "forcesTotal" }));
    expect(screen.getByRole("img", { name: "Drag of forceCoeffs over the run, in N" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /on the front axle/ })).not.toBeInTheDocument();
    expect(screen.getByText(/ forceCoeffs's forces have no moments, so it has no share on the front axle: forcesTotal has one\.$/))
      .toBeInTheDocument();
    await user.type(screen.getByLabelText("From (iteration)"), "1000");
    await user.click(screen.getByRole("button", { name: "Average" }));
    expect(await screen.findByText("Not in the demo")).toBeInTheDocument();
    expect(screen.getByText(DEMO_RESULTS_NOTE)).toBeInTheDocument();
  });
});
