// SPDX-License-Identifier: GPL-3.0-or-later
// The solves of the cases Mesh Doctor made (API 1.6): the Solve screen's Runs card and its Solve dialog, and a run's
// page with its charts, judge, Stop and Continue, and a run of the Ahmed body template's comparison with the accuracy
// check; a transient run's, in seconds.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import type { Job, MachineInfo, Made, PictureSetBrief, Run, RunValidation, WallPatch, Walls } from "@/engine/types";
import { demoTransport } from "@/demo/transport";
import { stubPhone } from "@/test/phone";
import { renderScreen } from "@/test/render";
import { wholeText } from "@/test/text";
import { RunPage } from "./Run";
import { Solve } from "./Solve";
import { OLD_ENGINE_RUNS } from "./solveStart";
import { OLD_ENGINE_VERIFY } from "./VerifyInstall";

const MACHINE: MachineInfo = { cpus: 8, cores: 4, memoryMb: 16_000, ramLimitMb: null };
const HOUR_AGO = new Date(Date.now() - 3_600_000).toISOString();

const run = (name: string, more: Partial<Run> = {}): Run => ({
  name, state: "running", step: "solving", iteration: 120, start: 0, end: 200, written: 100, nProcs: 4, stretches: [],
  started: HOUR_AGO, updated: new Date().toISOString(), finished: null, error: null, ...more,
});
const stopped = (name: string) => run(name, {
  state: "stopped", step: "done", iteration: 150, end: 150, written: 150, stretches: [{ from: 0, to: 150 }], finished: HOUR_AGO,
});
const job = (name: string, state: Job["state"], kind: Job["kind"] = "solve", more: Partial<Job> = {}) =>
  ({ id: `20261123-120000-${kind}-${name}-ab12`, kind, name, state, params: { name }, ...more }) as Job;

/** A run's page data as the engine's live monitor gives it: p and Ux falling, a body's forces settling, a live judge. */
function liveOf(r: Run) {
  const ts = Array.from({ length: Number(r.iteration ?? 0) }, (_, i) => i + 1);
  return {
    name: r.name, run: r, stages: [{ name: "First solve", from: r.start, to: r.end ?? 0 }],
    current: { name: "First solve", from: r.start, to: r.end ?? 0 },
    solver: r.state === "running"
      ? { state: "running", iteration: r.iteration, end: r.end, wall_per_it: 0.5, eta: ((r.end ?? 0) - (r.iteration ?? 0)) * 0.5 }
      : { state: "done", iteration: r.iteration, end: r.end },
    residuals: { cols: ["Time", "p", "Ux"], rows: ts.map((t) => [t, 0.3 / t, 0.1 / t]) },
    forces: { body: ts.map((t) => [t, 40 + 10 / t, 150 - 50 / t]) },
    forceInfo: { total: "body", groups: ["body"], vertical: "downforce", flow: "+x", up: "z", source: {} },
    judge: {
      window: 50, level: "warn", verdict: "not converged yet", avgFrom: 70,
      average: { drag: { mean: 42.1, u: 0.4 }, downforce: { mean: 149.6, u: 0.3 } },
    },
    now: Date.now() / 1000,
  };
}

/** A transient run of steady run "s" (API 1.6), solving from 0 to 0.001 s on 4 processes, at 0.0005 s with 0.00025 s
 * written; and its page data: 30 time steps of 16.7 µs, 1.4 s each, its residuals and forces over time, and the
 * transient judge in time steps, as the live page answers it for one. */
const T = (more: Partial<Run> = {}): Run => run("t", {
  iteration: 0.0005, start: 0, end: 0.001, written: 0.00025,
  transient: { steady: "s", at: "300", maxCo: 1, model: "DDES" }, ...more,
});
function transientLive(r: Run) {
  const ts = Array.from({ length: 30 }, (_, i) => (i + 1) * 1.67e-5);
  return {
    ...liveOf(r),
    solver: r.state === "running"
      ? { state: "running", iteration: r.iteration, end: r.end, deltaT: 1.67e-5, wall_per_it: 1.4, eta: 42 }
      : { state: "stopped", iteration: r.iteration, end: r.end, deltaT: 1.67e-5 },
    residuals: { cols: ["Time", "p", "Ux"], rows: ts.map((t) => [t, 0.01, 0.002]) },
    forces: { body: ts.map((t) => [t, 40 + Math.sin(t * 1e5), 150]) },
    steps: { cols: ["Time", "deltaT", "coMean", "coMax"], rows: ts.map((t, i) => [t, 1.67e-5, 0.05, 0.9 + 0.01 * (i % 3)]) },
    judge: {
      transient: true, window: 15, group: "body", verdict: "statistically stationary, but check: k bounded in 90% of steps",
      flags: ["k bounded in 90% of steps"], average: { drag: { mean: 40.2, u: 0.3 } }, axes: { flow: "+x", up: "z" },
      settled: r.state === "running" ? null : 0.0001,
    },
  };
}

/** A coarse Ahmed body run of the template solved to `to` in one stretch, on 6 processes, in 15 minutes. */
const solved = (name: string, to: number) => run(name, {
  state: "done", step: "done", iteration: to, end: to, written: to, nProcs: 6, stretches: [{ from: 0, to }],
  started: new Date(Date.now() - 960_000).toISOString(), finished: new Date(Date.now() - 60_000).toISOString(),
});

/** GET /runs/{name}/validation of a coarse Ahmed body run solved to 2,000, as a real one with OpenFOAM 14 answered
 * it; and of one solved to 1,000, as Try it on the Ahmed body solves its case, short of the accuracy check's 2,000. */
const MATCHING: RunValidation = {
  name: "verify-install", state: "done", template: "ahmed-body", size: "coarse", slant: 25, cells: 478_901,
  iterations: 2000, window: 500, cd: 0.2986, cl: 0.2978, drift: -0.11,
  tunnel: { cd: 0.285, difference: 4.76 },
  published: { cd: 0.299, cl: 0.298, iterations: 2000, difference: -0.15 },
  comparable: true, matches: true,
};
const SHORT: RunValidation = {
  ...MATCHING, name: "ahmed", iterations: 1000, window: 250, cd: 0.3049, cl: 0.2902, drift: 0.62,
  tunnel: { cd: 0.285, difference: 6.98 }, published: { ...MATCHING.published, difference: 1.97 },
  comparable: false, matches: false,
};

/** Your own engine (or the demo, by `kind`) with these made cases, runs and jobs, and the free space of its disk in MB
 * (`freeMb`, 393 GB by default; `noDisk`: it doesn't say, as an engine before API 1.7), where solving any case takes
 * what the coarse Ahmed body's does; its comparison of a run with the accuracy check by the run's name (an error it
 * throws), else unsupported, as for a run not made from the Ahmed body template. */
function engine(o: {
  made?: Record<string, Made>; runs?: Run[]; jobs?: Job[]; live?: (r: Run) => unknown; noRuns?: boolean;
  kind?: "engine" | "demo"; freeMb?: number; noDisk?: boolean; validations?: Record<string, RunValidation | EngineError>;
  /** its API version (GET /), when it says one */
  api?: string;
  /** the cases of yours in its cases folder: mine, unless given */
  yours?: string[];
  /** its sets of pictures (API 1.17); none, as an older engine, unless given */
  pictures?: PictureSetBrief[];
  /** its cases' wall layers (API 1.29), by name; none, as an older engine, unless given */
  walls?: Record<string, Walls>;
} = {}) {
  const posted: { path: string; body?: unknown }[] = [];
  const judged: string[] = [];
  const validated: string[] = [];
  const runs = new Map((o.runs ?? []).map((r) => [r.name, structuredClone(r)]));
  const transport: Transport = {
    kind: o.kind ?? "engine",
    scope: "test",
    request: async <T,>(method: string, path: string, body?: unknown) => {
      const route = path.split("?")[0]!;
      if (method === "POST") {
        posted.push({ path, body });
        if (route === "/jobs") {
          const p = (body as { params: { name: string } }).params;
          return job(p.name, "queued", "solve", { params: p }) as T;
        }
        const stop = /^\/runs\/([^/]+)\/stop$/.exec(route);
        if (stop) return structuredClone(runs.get(decodeURIComponent(stop[1]!))) as T;
      }
      const made = o.made ?? {};
      if (route === "/cases") {
        const items = [...(o.yours ?? ["mine"]), ...Object.keys(made)];
        return { items, cells: Object.fromEntries(items.map((n) => [n, 480_000])), made } as T;
      }
      if (route === "/runs" && !o.noRuns) return { items: [...runs.values()] } as T;
      if (route === "/jobs") return { items: o.jobs ?? [] } as T;
      if (route === "/machine") return MACHINE as T;
      if (route === "/disk" && !o.noDisk) {
        const query = new URLSearchParams(path.split("?")[1] ?? "");
        const name = query.get("case");
        const more = Number(query.get("writes") ?? 4) - 4;     // a transient run's written times past 4 (API 1.10)
        return { freeMb: o.freeMb ?? 402_339, keepMb: 1024, case: name == null ? null : {
          name, copyMb: 65, transientMb: 103, solveMb: { several: 212, one: 78 },
          continueMb: { several: 39 + 20 * more, one: 0 },
        } } as T;
      }
      if (route === "/" && o.api) {
        return { apiVersion: o.api, version: "0.2.0", jobKinds: ["repair", "abtest", "abextend", "case", "solve",
          "tplan"] } as T;
      }
      if (route === "/pictures" && o.pictures) {
        const of = new URLSearchParams(path.split("?")[1] ?? "").get("case");
        return { items: o.pictures.filter((s) => s.case === of) } as T;
      }
      const walls = /^\/walls\/([^/]+)$/.exec(route);
      const wallsOf = walls && o.walls?.[decodeURIComponent(walls[1]!)];
      if (wallsOf) return structuredClone(wallsOf) as T;
      if (route === "/judge") {
        judged.push(path);
        return {
          verdict: "converged", window: 200, group: "body",
          average: { drag: { mean: 41.8, u: 0.2, from: 50, to: 150 }, downforce: { mean: 149.7, u: 0.1, from: 50, to: 150 } },
        } as T;
      }
      const val = /^\/runs\/([^/]+)\/validation$/.exec(route);
      if (val) {
        const name = decodeURIComponent(val[1]!);
        validated.push(name);
        const v = o.validations?.[name];
        if (v instanceof EngineError) throw v;
        if (v) return structuredClone(v) as T;
        throw new EngineError("unsupported", `${name} isn't made from the Ahmed body template`, 422);
      }
      const m = /^\/runs\/([^/]+)(\/live)?$/.exec(route);
      const r = m && runs.get(decodeURIComponent(m[1]!));
      if (m && r && m[2]) {
        const doc = (o.live ?? liveOf)(r);
        if (doc instanceof EngineError) throw doc;
        return doc as T;
      }
      if (m && r) return structuredClone(r) as T;
      throw new EngineError("not-found", `no such API route ${route}`, 404);
    },
  };
  return { transport, posted, judged, validated };
}

const solvePage = (o: Parameters<typeof engine>[0], at?: string) => {
  const e = engine(o);
  return { ...renderScreen(<Solve />, { path: "/app/solve", at, transport: e.transport }), posted: e.posted };
};
const runPage = (name: string, o: Parameters<typeof engine>[0]) => {
  const e = engine(o);
  return {
    ...renderScreen(<RunPage />, { path: "/app/solve/:name", at: `/app/solve/${name}`, transport: e.transport }),
    posted: e.posted, judged: e.judged, validated: e.validated,
  };
};
const dialog = () => within(screen.getByRole("dialog"));

/** A case's wall layers (API 1.29), each wall's state as given: 3 layers asked for, 90 % of the thickness. */
const layers = (...states: WallPatch["state"][]): Walls => ({
  case: "c", log: "log.snappyHexMesh", updated: "2026-12-01T10:00:00Z", state: "added", note: null, settings: null,
  percent: 90, warnings: [],
  patches: states.map((state, i) => ({ name: `w${i}`, faces: 100, layers: 3, asked: 3, thickness: 0.01, percent: 90, state })),
});
/** A run's page's card that compares it with the accuracy check. */
const COMPARED = "Against the accuracy check";
const compared = () => within(screen.getByRole("heading", { name: COMPARED }).closest("section")!);

describe("the Solve screen's runs", () => {
  afterEach(() => vi.unstubAllGlobals());
  const three = () => solvePage({
    made: { a: { template: "ahmed-body" }, b: { template: "wheel-wing" }, c: { template: "ahmed-body" } },
    runs: [run("a"), stopped("b")],
    jobs: [job("a", "running")],
  });

  it("lists each case Mesh Doctor made with its solve, as every list's rows: those solving first, a link to each run's page", async () => {
    three();
    const table = within(await screen.findByRole("table", { name: "Runs" }));
    // its name with where it is, its state, its cells, when it ended, and its action last
    expect(table.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent?.trim())))
      .toEqual([
        ["aSolving (foamRun) · iteration 120 of 200", "Solving", "0.48\u00a0M", "–", "Follow"],
        ["bStopped at iteration 150", "Stopped", "0.48\u00a0M", expect.stringMatching(/^(about )?1 hour ago \(.+\)$/), "Open"], // and the exact time, said after it
        ["cMade from the ahmed-body template", "Not solved", "0.48\u00a0M", "–", "Solve…"],
      ]);
    expect(table.getByRole("columnheader", { name: "Cells" })).toHaveClass("text-right", "tabular-nums");
    expect(table.getByRole("link", { name: "a" })).toHaveAttribute("href", "/app/solve/a");
    expect(table.getByRole("link", { name: "Follow the run a" })).toHaveAttribute("href", "/app/solve/a");
    expect(table.getByRole("link", { name: "b" })).toHaveAttribute("href", "/app/solve/b");
    expect(table.getByRole("link", { name: "Open the run b" })).toHaveAttribute("href", "/app/solve/b");
    expect(table.queryByRole("link", { name: "c" })).toBeNull();
    expect(table.getByRole("link", { name: "a" })).not.toHaveClass("font-mono"); // in the app's own type, as every list's names
    expect(table.getByRole("progressbar", { name: "Progress of the solve of a" })).toHaveAttribute("aria-valuenow", "60");
    expect(table.getAllByRole("button")).toHaveLength(1);
    expect(table.getByRole("button", { name: "Solve c…" })).toBeInTheDocument();
  });

  it("on a phone lists each as a card in the same order, which opens its run's page; Solve… for one not solved yet", async () => {
    stubPhone();
    three();
    const list = within(await screen.findByRole("list", { name: "Runs" }));
    expect(screen.queryByRole("table")).toBeNull();
    const cards = list.getAllByRole("listitem");
    expect(cards.map((c) => c.textContent)).toEqual([
      "aSolving (foamRun) · iteration 120 of 200Solving0.48\u00a0M\u00a0cells",
      expect.stringMatching(/^bStopped at iteration 150Stopped0\.48\sM\scells · (about )?1 hour ago \(.+\)$/),
      "cMade from the ahmed-body templateNot solved0.48\u00a0M\u00a0cells Solve…",
    ]);
    expect(within(cards[0]!).getAllByRole("link")).toHaveLength(1); // its name, which covers the card
    expect(within(cards[0]!).getByRole("link", { name: "a" })).toHaveClass("max-sm:after:inset-0");
    expect(within(cards[0]!).getByRole("progressbar", { name: "Progress of the solve of a" })).toBeInTheDocument();
    expect(within(cards[2]!).queryByRole("link")).toBeNull();
    expect(within(cards[2]!).getByRole("button", { name: "Solve c…" })).toHaveClass("relative");
  });

  it("solves a case with Solve…, on the processes picked, and opens its page", async () => {
    const user = userEvent.setup();
    const { posted, router } = solvePage({ made: { c: { template: "ahmed-body" } } });
    await user.click(await screen.findByRole("button", { name: "Solve c…" }));
    expect(dialog().getByRole("heading", { name: "Solve c" })).toBeInTheDocument();
    expect(dialog().getByRole("textbox", { name: "Solve to iteration" })).toHaveValue("2000");
    const procs = dialog().getByRole("combobox", { name: "Processes" });
    expect(procs).toHaveValue("4");
    expect(within(procs).getAllByRole("option").map((o) => o.textContent)).toEqual(["1", "2", "3", "4"]);
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent(
      /The solve needs about \d+(\.\d)? GB of memory; your engine's computer has 15\.6 GB\./));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent(
      "The solve needs about 212 MB of disk space; the disk the cases are on has 393 GB free."));
    await user.selectOptions(procs, "2");
    expect(procs).toHaveAccessibleDescription(
      "The case is split into 2 parts (decomposePar), each solved by a process of its own (mpirun). A continuation keeps the same. Your engine's computer has 4 cores.");
    await user.click(dialog().getByRole("button", { name: "Solve" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/app/solve/c"));
    expect(posted).toEqual([{ path: "/jobs", body: { kind: "solve", params: { name: "c", to: 2000, np: 2 } } }]);
  });

  it("says first, before a first solve, where its wall layers are missing, with its case's page; nothing without their table", async () => {
    const user = userEvent.setup();
    const missing = layers("full", "missing");
    Object.assign(missing.patches[1]!, { name: "endplate", layers: 1.2 });
    solvePage({ made: { c: { template: "ahmed-body" }, d: { template: "ahmed-body" } }, walls: { c: missing } });
    await user.click(await screen.findByRole("button", { name: "Solve c…" }));
    const note = await dialog().findByText(/^Its wall layers are missing on endplate \(1\.2 of 3 grew\): /);
    expect(note).toHaveTextContent("Its wall layers are missing on endplate (1.2 of 3 grew): there the cells at the wall "
      + "are the mesh's own, not thin layers along it, so y+ is whatever their size makes it, and the forces on that wall "
      + "are less sure. Its case's page has each wall's.");
    expect(dialog().getByRole("link", { name: "Its case's page" })).toHaveAttribute("href", "/app/cases/c#walls");
    // the first of its notes, before the memory's
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent(/The solve needs about \d+(\.\d)? GB of memory/));
    expect(screen.getByRole("dialog").textContent!.indexOf("Its wall layers"))
      .toBeLessThan(screen.getByRole("dialog").textContent!.indexOf("The solve needs"));
    await user.click(dialog().getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Solve d…" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("The solve needs about 212 MB of disk space"));
    expect(screen.getByRole("dialog")).not.toHaveTextContent("wall layers");
  });

  it("won't start a solve while another job runs, and says why", async () => {
    const user = userEvent.setup();
    solvePage({ made: { c: { template: "ahmed-body" } }, jobs: [job("wing-fix", "running", "repair")] });
    await user.click(await screen.findByRole("button", { name: "Solve c…" }));
    expect(await dialog().findByText(/Repair wing-fix is running\. The engine runs one big job at a time/)).toBeInTheDocument();
    expect(dialog().getByRole("button", { name: "Solve" })).toHaveAttribute("aria-disabled", "true");
  });

  it("gives the command in the demo, which can't start jobs", async () => {
    const user = userEvent.setup();
    solvePage({ made: { c: { template: "ahmed-body" } }, kind: "demo" });
    await user.click(await screen.findByRole("button", { name: "Solve c…" }));
    expect(await dialog().findByRole("button", { name: "Copy “meshdoctor solve c --to 2000 --np 4”" })).toBeInTheDocument();
    expect(dialog().queryByRole("button", { name: "Solve" })).toBeNull();
    expect(dialog().getByText(/^The demo can't start jobs\. With your own engine paired, Solve runs this/)).toBeInTheDocument();
  });

  it("says when no case was made yet, and tells an engine before the solve job to update", async () => {
    const view = solvePage({});
    expect(await screen.findByRole("heading", { name: "No runs yet" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Solve a case you made…" })).toBeEnabled();
    view.unmount();
    solvePage({ made: { c: { template: "ahmed-body" } }, noRuns: true });
    const runs = within(screen.getByRole("heading", { name: "Runs" }).closest("section")!);
    expect(await runs.findByText(/^Your engine is older than this page and can't solve cases from here yet/)).toBeInTheDocument();
    expect(OLD_ENGINE_RUNS).toContain("`git pull`");
    expect(screen.queryByRole("table", { name: "Runs" })).toBeNull();
    expect(screen.getByRole("button", { name: "Solve a case you made…" })).toBeDisabled();
  });
});

describe("solving a copy of a case you made", () => {
  it("picks one of yours, suggests a free name for the copy, and starts the job that makes it and solves it", async () => {
    const user = userEvent.setup();
    const { posted, router } = solvePage({ made: { "mine-run": { copyOf: "mine" } } });
    // What it copies, that case's name the link to its page; its cells in their column.
    const mine = await screen.findByRole("link", { name: "mine" });
    expect(mine).toHaveAttribute("href", "/app/cases/mine");
    expect(mine.parentElement).toHaveTextContent(/^A copy of mine$/);
    await user.click(screen.getByRole("button", { name: "Solve a case you made…" }));
    expect(dialog().getByRole("heading", { name: "Solve a copy of a case you made" })).toBeInTheDocument();
    const which = dialog().getByRole("combobox", { name: "Case" });
    expect(within(which).getAllByRole("option").map((o) => o.textContent)).toEqual(["mine (0.48\u00a0M\u00a0cells)"]);
    const name = dialog().getByRole("textbox", { name: "Name of the copy" });
    expect(name).toHaveValue("mine-run-2");                                 // mine-run is taken: the copy before
    await user.clear(name);
    await user.type(name, "mine-run");
    expect(name).toHaveAccessibleDescription("A case with this name is in the cases folder already. Pick another name.");
    expect(dialog().getByRole("button", { name: "Solve a copy" })).toHaveAttribute("aria-disabled", "true");
    await user.clear(name);
    await user.type(name, ".x");
    expect(name).toHaveAccessibleDescription(/^Use only letters, digits/);
    await user.clear(name);
    await user.type(name, "mine-fine");
    expect(dialog().getByRole("textbox", { name: "Solve to iteration" })).toHaveValue("2000");
    expect(dialog().getByRole("combobox", { name: "Processes" })).toHaveValue("4");
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent(/The solve needs about \d+(\.\d)? GB of memory/));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent(
      "The copy and its solve need about 277 MB of disk space; the disk the cases are on has 393 GB free."));
    await user.click(dialog().getByRole("button", { name: "Solve a copy" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/app/solve/mine-fine"));
    expect(posted).toEqual([{ path: "/jobs", body: { kind: "solve", params: { name: "mine-fine", source: "mine", to: 2000, np: 4 } } }]);
  });

  it("says after its layers what its first layer's y+ estimate says: where it is out of range, and which way", async () => {
    const user = userEvent.setup();
    const walls = layers("full", "full");
    Object.assign(walls, { estimateNote: null, estimate: { speed: 40, nu: 1.5e-5, length: 1.044, lengthFrom: "lRef",
      reynolds: 2_784_000, cf: 0.003121, uTau: 1.58 } });
    Object.assign(walls.patches[0]!, { name: "ground", ratio: 1.25, firstLayer: 0.00551, treatment: "wall-functions",
      range: { from: 30, to: 300 }, motion: "moving", yplus: null, fits: null });
    Object.assign(walls.patches[1]!, { name: "body", ratio: 1.25, firstLayer: 0.004, treatment: "spalding",
      range: { from: 0, to: 300 }, motion: "still", yplus: 420, fits: "over" });
    solvePage({ made: { c: { template: "ahmed-body" } }, walls: { c: walls } });
    await user.click(await screen.findByRole("button", { name: "Solve c…" }));
    expect(await dialog().findByText(/^Its wall layers grew on both its walls/)).toHaveTextContent("Its wall layers grew "
      + "on both its walls: 90 % of the thickness asked for. By a flat-plate estimate, its y+ is out of the range its "
      + "wall treatment needs on body (about 420, over 300): a thinner first layer would suit it better. Its case's page "
      + "has each wall's.");
  });

  it("says what the wall layers of the case it copies say: where they are thin", async () => {
    const user = userEvent.setup();
    const thin = layers("full", "thin");
    Object.assign(thin.patches[1]!, { name: "flap", layers: 2.4, percent: 72.3 });
    solvePage({ walls: { mine: thin } });
    await user.click(await screen.findByRole("button", { name: "Solve a case you made…" }));
    expect(await dialog().findByText(/^Its wall layers are thin on flap/)).toHaveTextContent("Its wall layers are thin on "
      + "flap (2.4 of 3 grew, 72.3 % of the thickness asked for). Its case's page has each wall's."); // its space a plain one
    expect(dialog().getByRole("link", { name: "Its case's page" })).toHaveAttribute("href", "/app/cases/mine#walls");
  });

  it("opens from an address with a case of yours picked, as the Cases screen's plan of one links it", async () => {
    const user = userEvent.setup();
    const view = solvePage({ yours: ["mine", "wing"] }, "/app/solve?copy=wing");
    expect(await dialog().findByRole("heading", { name: "Solve a copy of a case you made" })).toBeInTheDocument();
    expect(await dialog().findByRole("combobox", { name: "Case" })).toHaveValue("wing");
    expect(dialog().getByRole("textbox", { name: "Name of the copy" })).toHaveValue("wing-run");
    await waitFor(() => expect(view.router.state.location.search).toBe(""));   // dropped: going back won't open it
    await user.click(dialog().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Solve a case you made…" }));     // the button: the first
    expect(await dialog().findByRole("combobox", { name: "Case" })).toHaveValue("mine");
    view.unmount();
    // a case Mesh Doctor made isn't one of yours to copy: the first of yours is picked
    solvePage({ yours: ["mine", "wing"], made: { "mine-run": { copyOf: "mine" } } }, "/app/solve?copy=mine-run");
    expect(await dialog().findByRole("combobox", { name: "Case" })).toHaveValue("mine");
    expect(dialog().getByRole("textbox", { name: "Name of the copy" })).toHaveValue("mine-run-2");
  });

  it("warns when the copy and what its solve writes won't fit on the disk; an engine before API 1.7 says nothing", async () => {
    const user = userEvent.setup();
    const view = solvePage({ made: { "mine-run": { copyOf: "mine" } }, freeMb: 1200 });
    await user.click(await screen.findByRole("button", { name: "Solve a case you made…" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("The copy and its solve need about 277 MB "
      + "of disk space, more than the disk the cases are on can give: it has 1.2 GB free, and the engine keeps 1.0 GB of "
      + "that for everything else. Delete runs or results you no longer need: the engine refuses a solve that won't fit."));
    expect(dialog().getByRole("button", { name: "Solve a copy" })).not.toHaveAttribute("aria-disabled");              // the engine decides
    await user.selectOptions(dialog().getByRole("combobox", { name: "Processes" }), "1");      // unsplit, it writes less
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "The copy and its solve need about 143 MB of disk space; the disk the cases are on has 1.2 GB free.");
    view.unmount();
    solvePage({ made: { "mine-run": { copyOf: "mine" } }, noDisk: true });
    await user.click(await screen.findByRole("button", { name: "Solve a case you made…" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent(/The solve needs about \d+(\.\d)? GB of memory/));
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/disk space/);
  });

  it("says when there is no case of yours to copy, and gives the command in the demo", async () => {
    const user = userEvent.setup();
    const view = solvePage({ made: { mine: { template: "ahmed-body" } } });     // every case there made here
    await user.click(await screen.findByRole("button", { name: "Solve a case you made…" }));
    expect(await dialog().findByText(/cases folder has no case of yours with a mesh/)).toBeInTheDocument();
    expect(dialog().getByRole("button", { name: "Solve a copy" })).toHaveAttribute("aria-disabled", "true");
    view.unmount();
    solvePage({ kind: "demo" });
    await user.click(await screen.findByRole("button", { name: "Solve a case you made…" }));
    expect(await dialog().findByRole("button", { name: "Copy “meshdoctor solve mine mine-run --to 2000 --np 4”" }))
      .toBeInTheDocument();
    expect(dialog().getByText(/^The demo can't start jobs\. With your own engine paired, Solve a copy runs this/)).toBeInTheDocument();
  });

  it("lists a copy that waits to be made, and its page says what it copies", async () => {
    const copy = job("mine-run", "queued", "solve", { params: { name: "mine-run", source: "mine", to: 2000, np: 4 } });
    const view = solvePage({ jobs: [copy] });
    const table = within(await screen.findByRole("table", { name: "Runs" }));
    expect(table.getAllByRole("row")[1]).toHaveTextContent(/^mine-runWaiting to startQueued/);
    expect(table.getByRole("link", { name: "mine-run" })).toHaveAttribute("href", "/app/solve/mine-run");
    view.unmount();
    runPage("mine-run", { jobs: [copy] });
    const mine = await screen.findByRole("link", { name: "mine" });       // what it copies, the link to its page
    expect(mine).toHaveAttribute("href", "/app/cases/mine");
    expect(mine.parentElement).toHaveTextContent(/^Solve · a copy of mine$/);
    expect(screen.getByRole("heading", { name: "Starting" })).toBeInTheDocument();
  });

  it("names the copying step, with no Stop while it copies", async () => {
    runPage("mine-run", {
      made: { "mine-run": { copyOf: "mine" } }, jobs: [job("mine-run", "running")],
      runs: [run("mine-run", { step: "copying", iteration: 0, written: 0 })],
    });
    expect(await screen.findByRole("heading", { name: "Copying your case" })).toBeInTheDocument();
    expect((await screen.findByRole("link", { name: "mine" })).parentElement)
      .toHaveTextContent(/^Solve · a copy of mine · to iteration 200/);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("says a copy cancelled before its solve began", async () => {
    runPage("mine-run", { jobs: [job("mine-run", "cancelled", "solve", { params: { name: "mine-run", source: "mine" } })] });
    expect(await screen.findByRole("heading", { name: "The solve didn't start" })).toBeInTheDocument();
    expect(screen.getByText(/^It was cancelled before the solve began\. See/)).toBeInTheDocument();
  });
});

describe("a run's page", () => {
  it("follows a solve: its progress and pace, residuals and forces, the live judge, and Stop", async () => {
    const user = userEvent.setup();
    const { posted } = runPage("a", { made: { a: { template: "ahmed-body" } }, runs: [run("a")], jobs: [job("a", "running")] });
    expect(await screen.findByRole("heading", { name: "a", level: 1 })).toBeInTheDocument();
    expect(await screen.findByText("Solve · made from the ahmed-body template · to iteration 200")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Solving (foamRun)" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Progress of the solve of a" })).toHaveAttribute("aria-valuenow", "60");
    expect(await screen.findByText("60 % · iteration 120 of 200 · 0.50 s per iteration · about 40 s left")).toBeInTheDocument();
    expect(screen.getByText("Written to iteration 100, on 4 processes.")).toBeInTheDocument();

    expect(screen.getByRole("img", { name: "Initial residual of p per iteration, log scale" })).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Ux" }));
    expect(screen.getByRole("img", { name: "Initial residual of Ux per iteration, log scale" })).toBeInTheDocument();
    // Its drag and downforce side by side, each thin and light under its running mean, in the total group's colour,
    // with the live judge's window shaded from where its means start and each mean dotted across it
    for (const name of ["Downforce from body per iteration", "Drag from body per iteration"]) {
      const chart = screen.getByRole("img", { name });
      expect(within(chart).getByText("averaged")).toBeInTheDocument();
      expect(chart.querySelector("path[data-faint]")).toHaveClass("stroke-chart-1");
      expect(chart.querySelector('line[data-level="mean over the window"]')).toHaveClass("stroke-chart-1");
      expect(chart.querySelector('rect[data-level="mean over the window"]')).toHaveClass("fill-chart-1");
    }
    expect(screen.getByRole("list", { name: "Lines" })).toHaveTextContent(
      "its valuestheir running meanthe judge's mean over the window, ± how sure it is");
    expect(screen.getByText(/^Each running mean is of 5 values in a row\./)).toBeInTheDocument();
    expect(screen.getByText("The live judge, so far")).toBeInTheDocument();
    // The judge's table gives its means' unit
    expect(screen.getByRole("columnheader", { name: "Mean (N)" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Uncertainty (N)" })).toBeInTheDocument();
    expect(screen.getByText("Not converged yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Job details" })).toHaveAttribute("href", `/app/jobs?job=${job("a", "running").id}`);
    expect(screen.queryByText(/solving in a terminal/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Continue/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Stopping: the solver writes the iteration it has reached, then ends.")).toBeInTheDocument();
    expect(posted).toEqual([{ path: "/runs/a/stop", body: undefined }]);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("follows a solve run in a terminal, which has no job: it says so, and Stop works on it as on a job's", async () => {
    const user = userEvent.setup();
    const { posted } = runPage("t", { made: { t: { template: "ahmed-body" } }, runs: [run("t")] });
    expect(await screen.findByRole("heading", { name: "Solving (foamRun)" })).toBeInTheDocument();
    expect(await screen.findByText(/^It is solving in a terminal/)).toHaveTextContent("It is solving in a terminal "
      + "(meshdoctor solve), not as a job: Stop ends it at the iteration it has reached, which it writes first; "
      + "Ctrl+C in its terminal ends it at the one it wrote last.");
    expect(screen.queryByRole("link", { name: "Job details" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Stopping: the solver writes the iteration it has reached, then ends.")).toBeInTheDocument();
    expect(posted).toEqual([{ path: "/runs/t/stop", body: undefined }]);
  });

  it("lists the sets of pictures of a run that has ended, and makes more of it; one solving has none yet", async () => {
    const user = userEvent.setup();
    const set: PictureSetBrief = {
      case: "b", set: "150", time: "150", mean: false, kinds: ["cuts", "vortices"], made: HOUR_AGO, count: 8, job: null,
    };
    const view = runPage("b", { made: { b: { template: "ahmed-body" } }, runs: [stopped("b")], pictures: [set] });
    const card = (await screen.findByRole("heading", { name: "Pictures of its flow" })).closest("section")!;
    expect(await within(card).findByRole("link", { name: "Written time 150" })).toHaveAttribute("href", "/app/pictures/b/150");
    // its kinds under its time, its state, its 8 pictures, when it was made and Open (Pictures.tsx's rows)
    expect(within(card).getByRole("link", { name: "Written time 150" }).closest("tr"))
      .toHaveTextContent(/^Written time 150cuts and vorticesMade8.+Open$/);
    await user.click(within(card).getByRole("button", { name: "Make pictures…" }));
    expect(await screen.findByRole("dialog", { name: "Make pictures of b" })).toBeInTheDocument();
    view.unmount();
    runPage("a", { made: { a: { template: "ahmed-body" } }, runs: [run("a")], pictures: [] });
    expect(await screen.findByRole("heading", { name: /^Solving/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Pictures of its flow" })).toBeNull();
  });

  it("judges a run that has ended, and continues it from the latest iteration written", async () => {
    const user = userEvent.setup();
    const { posted, router } = runPage("b", { made: { b: { template: "ahmed-body" } }, runs: [stopped("b")] });
    expect(await screen.findByRole("heading", { name: "Stopped at iteration 150" })).toBeInTheDocument();
    expect(screen.getByText("Solved 0 → 150, on 4 processes.")).toBeInTheDocument();
    expect(screen.getByText(/^Stopped by request at iteration 150, which it wrote/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Results" })).toHaveAttribute("href", "/app/results/b");
    expect(await screen.findByText("The judge on the whole run")).toBeInTheDocument();
    expect(screen.getByText("Converged")).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: "Initial residual of p per iteration, log scale" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Continue…" }));
    expect(dialog().getByRole("heading", { name: "Continue b" })).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "The solve continues from iteration 150, the latest written, on the run's 4 processes, to the iteration you give.");
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent(
      "The continuation needs about 39 MB of disk space; the disk the cases are on has 393 GB free."));
    expect(dialog().queryByRole("combobox", { name: "Processes" })).toBeNull();
    const to = dialog().getByRole("textbox", { name: "Solve to iteration" });
    expect(to).toHaveValue("1150");
    await user.clear(to);
    await user.type(to, "150");
    expect(to).toHaveAccessibleDescription("Give one past 150, the latest iteration written: the solve continues from there.");
    expect(dialog().getByRole("button", { name: "Continue" })).toHaveAttribute("aria-disabled", "true");
    await user.clear(to);
    await user.type(to, "400");
    await user.click(dialog().getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ path: "/jobs", body: { kind: "solve", params: { name: "b", to: 400 } } });
    expect(router.state.location.pathname).toBe("/app/solve/b");
  });

  it("says why a run failed, with its job's log, and what an interrupted one kept", async () => {
    const failed = run("f", { state: "failed", step: "solving", error: "foamRun failed (exit code 1)", finished: HOUR_AGO });
    const view = runPage("f", { runs: [failed], jobs: [job("f", "failed")] });
    expect(await screen.findByRole("heading", { name: "Stopped with an error" })).toBeInTheDocument();
    expect(screen.getByText(/^foamRun failed \(exit code 1\)/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "its job" })).toHaveAttribute("href", `/app/jobs?job=${job("f", "failed").id}`);
    view.unmount();

    runPage("i", { runs: [run("i", { state: "interrupted" })] });
    expect(await screen.findByRole("heading", { name: "Interrupted" })).toBeInTheDocument();
    expect(screen.getByText(/or the terminal it was solving in was closed\. What it wrote is kept, to iteration 100/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue…" })).toBeInTheDocument();
  });

  it("shows a solve just started as starting, and says when the engine has no such run", async () => {
    const view = runPage("n", { jobs: [job("n", "queued")] });
    expect(await screen.findByRole("heading", { name: "Starting" })).toBeInTheDocument();
    expect(screen.getByText("Its job is waiting to start")).toBeInTheDocument();
    view.unmount();

    runPage("gone", {});
    expect(await screen.findByText(/^The engine has no solve of this case\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See the runs it has" })).toHaveAttribute("href", "/app/solve");
  });

  it("shows a continuation whose job has started, but not yet written the run, as starting", async () => {
    runPage("b", { runs: [stopped("b")], jobs: [job("b", "running")] });
    expect(await screen.findByRole("heading", { name: "Starting" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Progress of the solve of b" })).not.toHaveAttribute("aria-valuenow");
    expect(screen.getByText("Under way")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Continue…" })).toBeNull();
  });

  it("leaves out the pace until the engine can tell it", async () => {
    runPage("a", {
      runs: [run("a")], jobs: [job("a", "running")],
      live: (r) => ({ ...liveOf(r), solver: { state: "running", iteration: 120, end: 200 } }),
    });
    expect(await screen.findByText("60 % · iteration 120 of 200")).toBeInTheDocument();
  });

  it("follows a transient run in seconds: its time and time step, what it started from, its charts over time", async () => {
    const user = userEvent.setup();
    const off = { from: null, settled: null, written: null };                 // averaging, until its forces settle
    runPage("t", { made: { t: { transientOf: "s" } }, runs: [T({ averaging: off })], jobs: [job("t", "running")],
      live: transientLive });
    // s, which the engine's cases folder hasn't, keeps its name as text, in a box of its own.
    expect(await screen.findByText(/^Solve · a transient run of/)).toHaveTextContent("Solve · a transient run of s · to 0.001 s");
    expect(screen.getByRole("heading", { name: "Solving (foamRun)" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Progress of the solve of t" })).toHaveAttribute("aria-valuenow", "50");
    expect(await screen.findByText("50 % · 0.0005 s of 0.001 s · time step 17 µs · 1.40 s per time step · about 42 s left"))
      .toBeInTheDocument();
    expect(screen.getByText("Written to 0.00025 s, on 4 processes.")).toBeInTheDocument();
    expect(screen.getByText(/^A transient run of/)).toHaveTextContent(
      "A transient run of s: DDES at a largest Courant number of 1, from s's iteration 300.");
    expect(screen.getByText("It averages its flow once its forces have settled: they haven't yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "s" })).toHaveAttribute("href", "/app/solve/s");
    expect(screen.getByRole("img", { name: "Initial residual of p per time step, log scale" })).toBeInTheDocument();
    const residual = screen.getByRole("link", { name: "Initial residual" }); // what residuals are, in the glossary
    expect(residual).toHaveAttribute("href", "/glossary#residuals");
    expect(residual.parentElement).toHaveTextContent(/^Initial residual at each time step, log scale/);
    expect(screen.getByRole("img", { name: "Downforce from body over time" })).toBeInTheDocument();
    expect(screen.getByText(/^A transient run's forces swing with the flow/)).not.toBeVisible(); // under How to read it
    // The live page's judge is the transient judge, in time steps
    expect(screen.getByText("The live judge, so far")).toBeInTheDocument();
    expect(screen.getByText("Judged over the last 15 time steps, flow along +x, z up")).toBeInTheDocument();
    expect(screen.getByText("Statistically stationary, but check")).toBeInTheDocument();
    expect(screen.getByText("k bounded in 90% of steps")).toBeInTheDocument(); // once: in the flags, not after the badge too
    // Its forces haven't settled yet: nothing shaded, and the judge says so
    expect(screen.getByText("Its forces haven't settled yet: the means are over the last two windows.")).toBeInTheDocument();
    expect(screen.queryByText("averaged")).toBeNull();
    // Its time step and Courant number at each time step
    expect(screen.getByRole("heading", { name: "Time step", level: 2 })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Time step over time, in µs" })).toBeInTheDocument();
    expect(screen.getByText("Each time step, in µs.")).toBeInTheDocument();
    expect(screen.getByText(/^OpenFOAM sets each time step so that the largest Courant number stays at 1, the run's setting:/))
      .not.toBeVisible(); // under How to read it
    await user.click(screen.getByRole("radio", { name: "Courant number" }));
    expect(screen.getByRole("img", { name: "Largest and mean Courant number over time" })).toBeInTheDocument();
    expect(screen.getByText("The largest Courant number, and the mean over all the cells.")).toBeInTheDocument();
  });

  it("judges a transient run that has ended in time steps, plans none of it, and continues it by time", async () => {
    const user = userEvent.setup();
    const ended = T({ state: "stopped", step: "done", iteration: 0.00025, written: 0.00025, end: 0.001,
      stretches: [{ from: 0, to: 0.00025 }], finished: HOUR_AGO,
      averaging: { from: 0.00012, settled: 0.0001, written: 0.00025 } });
    const { posted, judged } = runPage("t", { made: { t: { transientOf: "s" } }, runs: [ended], live: transientLive });
    expect(await screen.findByRole("heading", { name: "Stopped at 0.00025\u00a0s" })).toBeInTheDocument();
    expect(screen.getByText("Solved 0 → 0.00025 s, on 4 processes.")).toBeInTheDocument();
    expect(screen.getByText("Stopped by request at 0.00025 s, which it wrote: Continue solves on from there.")).toBeInTheDocument();
    expect(await screen.findByText("The judge on the whole run")).toBeInTheDocument();
    expect(screen.getByText("Statistically stationary, but check")).toBeInTheDocument();
    expect(screen.getByText("k bounded in 90% of steps")).toBeInTheDocument(); // once: in the flags, not after the badge too
    // its means from when its forces settled, shaded on the forces chart
    expect(screen.getByText("The means are from 0.0001 s on, when its forces settled.")).toBeInTheDocument();
    expect(screen.getByText(/The shaded part, from when they settled, is what it averages\.$/)).toBeInTheDocument();
    expect(screen.getAllByText("averaged")).toHaveLength(2);                 // on both its charts
    // and what it averages, from when it switched averaging on
    expect(screen.getByText(/^Its flow is averaged from/)).toHaveTextContent("Its flow is averaged from 0.00012 s, once its "
      + "forces had settled (at 0.0001 s): each time it has written since holds its mean flow and how much it swings "
      + "(UMean, pMean, UPrime2Mean, pPrime2Mean), the latest at 0.00025 s.");
    expect(judged).toEqual([]);                                  // not GET /judge's 200 iterations
    expect(screen.queryByRole("heading", { name: "Plan a transient run" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Continue…" }));
    expect(dialog().getByRole("heading", { name: "Continue t" })).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("The transient run continues from 0.00025 s, the latest time "
      + "written, on the run's 4 processes, to the time you give, writing four times on the way.");
    const to = dialog().getByRole("textbox", { name: "Solve to (s)" });
    expect(to).toHaveValue("0.001");                             // the end it stopped short of
    await user.clear(to);
    await user.type(to, "0.0002");
    expect(to).toHaveAccessibleDescription("Give one past 0.00025\u00a0s, the latest time written: the run continues from there.");
    expect(dialog().getByRole("button", { name: "Continue" })).toHaveAttribute("aria-disabled", "true");
    await user.clear(to);
    await user.type(to, "0.002");
    await user.click(dialog().getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ path: "/jobs", body: { kind: "solve", params: { name: "t", to: 0.002 } } });
  });

  it("says the written times a transient run keeps, and asks an engine at API 1.10 how many it writes on", async () => {
    const user = userEvent.setup();
    const ended = T({ state: "stopped", step: "done", iteration: 0.0004, written: 0.0004, end: 0.001,
      stretches: [{ from: 0, to: 0.0004 }], finished: HOUR_AGO, transient: { steady: "s", at: "300", maxCo: 1,
        model: "DDES", writes: 4 }, times: [0.0001, 0.0002, 0.0003, 0.0004], joined: [0.0004] });
    const { posted } = runPage("t", { made: { t: { transientOf: "s" } }, runs: [ended], live: transientLive, api: "1.10" });
    expect(await screen.findByText(/^It keeps 4 written times/)).toHaveTextContent("It keeps 4 written times, from "
      + "0.0001 s to 0.0004 s; it writes 4 times a stretch. 1 of them is joined, the others split on its processes: "
      + "paraFoam opens them all as a Decomposed Case.");

    await user.click(screen.getByRole("button", { name: "Continue…" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("The transient run continues from 0.0004 s, the latest time "
      + "written, on the run's 4 processes, to the time you give, writing the times you ask for on the way, each kept.");
    const each = "each kept: the flow at that time, with its mean once it averages it, for pictures of the flow over time.";
    const writes = dialog().getByRole("textbox", { name: "Times written" });
    expect(writes).toHaveValue("4");                                       // its own
    expect(writes).toHaveAccessibleDescription(`Every 0.00015\u00a0s, ${each}`);
    expect(await dialog().findByText(/^The continuation needs about/)).toHaveTextContent("The continuation needs about "
      + "39 MB of disk space; the disk the cases are on has 393 GB free.");
    await user.clear(writes);
    await user.type(writes, "12");
    expect(writes).toHaveAccessibleDescription(`Every 0.00005\u00a0s, ${each}`);
    await waitFor(() => expect(dialog().getByText(/^The continuation needs about/)).toHaveTextContent("The continuation "
      + "needs about 199 MB of disk space"));
    await user.clear(writes);
    expect(writes).toHaveAccessibleDescription("Give a whole number from 1 to 200.");
    expect(dialog().getByRole("button", { name: "Continue" })).toHaveAttribute("aria-disabled", "true");
    await user.type(writes, "12");
    await user.click(dialog().getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ path: "/jobs", body: { kind: "solve", params: { name: "t", to: 0.001, writes: 12 } } });
  });

  it("says how a run of the Ahmed body template compares with the accuracy check once it has ended", async () => {
    // Verify install's run, solved to 2,000: the same answer, beside the accuracy check's run as Your install
    const first = runPage("verify-install", {
      made: { "verify-install": { template: "ahmed-body" } }, runs: [solved("verify-install", 2000)],
      validations: { "verify-install": MATCHING },
    });
    expect(await screen.findByRole("heading", { name: COMPARED })).toBeInTheDocument();
    expect(compared().getByText("Its drag against the accuracy check's run of the same mesh, and against the wind tunnel's."))
      .toBeInTheDocument();
    expect(compared().getByText("Verify install's answer, against the accuracy check's run solved to iteration 2,000."))
      .not.toBeVisible(); // under How to read it
    expect(await compared().findByText("Same answer")).toBeInTheDocument();
    expect(compared().getByText(wholeText(/^Its drag is within 2 % of the accuracy check's run of the same mesh \(Cd 0\.299\): your install gives/)))
      .toBeInTheDocument();
    expect(compared().getByRole("img", { name: /^Drag coefficient of each case/ })).toHaveAccessibleName(
      "Drag coefficient of each case, the Mesh Doctor run against the wind tunnel: Accuracy check, coarse mesh, 0.299 "
      + "against 0.285 (+4.8\u00a0%); Your install, coarse mesh, 0.299 against 0.285 (+4.8\u00a0%).");
    expect(compared().getByText(wholeText(/^Cd 0\.2986 and Cl 0\.2978 over the last 500 of its 2,000 iterations, −0\.15 % from/)))
      .toBeInTheDocument();
    expect(compared().getByRole("link", { name: "The whole accuracy check" })).toHaveAttribute("href", "/accuracy");
    expect(first.validated).toEqual(["verify-install"]);
    first.unmount();

    // Another run of the template, solved to 1,000 as the first run's: not comparable yet, beside it as This run
    runPage("ahmed", { made: { ahmed: { template: "ahmed-body" } }, runs: [solved("ahmed", 1000)],
      validations: { ahmed: SHORT } });
    expect(await screen.findByText("Not comparable yet")).toBeInTheDocument();
    expect(compared().getByText("Made from the Ahmed body template, it compares as Verify install does, against the "
      + "accuracy check's run solved to iteration 2,000.")).not.toBeVisible(); // under How to read it
    expect(compared().getByText(wholeText("Solved to iteration 1,000, and the accuracy check's run of the same mesh (Cd 0.299) "
      + "went to 2,000: continue it there to compare."))).toBeInTheDocument();
    expect(compared().getByRole("img", { name: /^Drag coefficient of each case/ })).toHaveAccessibleName(
      /; This run, coarse mesh, 0\.305 against 0\.285 \(\+7\.0\u00a0%\)\.$/);
    expect(compared().getByText(wholeText(/^Cd 0\.3049 and Cl 0\.2902 over the last 250 of its 1,000 iterations, \+1\.97 % from/)))
      .toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue…" })).toBeInTheDocument();     // to 2,000, to compare
  });

  it("compares no run that solves, isn't of the template or can't be compared; an older engine is told to update", async () => {
    const made: Record<string, Made> = { "verify-install": { template: "ahmed-body" } };
    // While it solves: the live judge says how it goes, and the comparison waits for its end
    const solving = runPage("verify-install", { made, runs: [run("verify-install")], jobs: [job("verify-install", "running")],
      validations: { "verify-install": MATCHING } });
    expect(await screen.findByRole("heading", { name: "Solving (foamRun)" })).toBeInTheDocument();
    expect(await screen.findByText("The live judge, so far")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: COMPARED })).toBeNull();
    expect(solving.validated).toEqual([]);
    solving.unmount();

    // A copy of a case you made: not asked
    const copy = runPage("c", { made: { c: { copyOf: "mine" } }, runs: [solved("c", 2000)] });
    expect(await screen.findByText("The judge on the whole run")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: COMPARED })).toBeNull();
    expect(copy.validated).toEqual([]);
    copy.unmount();

    // A Verify install's name on a run the engine can't compare (made otherwise in a terminal): nothing shows
    const other = runPage("verify-install-3", { made: { "verify-install-3": { copyOf: "mine" } }, runs: [solved("verify-install-3", 2000)] });
    expect(await screen.findByText("The judge on the whole run")).toBeInTheDocument();
    await waitFor(() => expect(other.validated).toEqual(["verify-install-3"]));
    await waitFor(() => expect(screen.queryByRole("heading", { name: COMPARED })).toBeNull());
    other.unmount();

    // An engine from before the comparison: on a Verify install's run, update; on another run of the template, nothing
    const old = new EngineError("not-found", "no such API route /runs/verify-install/validation", 404);
    const older = runPage("verify-install", { made, runs: [solved("verify-install", 2000)], validations: { "verify-install": old } });
    expect(await screen.findByRole("heading", { name: COMPARED })).toBeInTheDocument();
    expect(await compared().findByText(/^Your engine is older than this page and can't verify the install/)).toBeInTheDocument();
    expect(OLD_ENGINE_VERIFY).toContain("`git pull`");
    older.unmount();
    const ahmed = runPage("ahmed", { made: { ahmed: { template: "ahmed-body" } }, runs: [solved("ahmed", 2000)],
      validations: { ahmed: new EngineError("not-found", "no such API route /runs/ahmed/validation", 404) } });
    expect(await screen.findByText("The judge on the whole run")).toBeInTheDocument();
    await waitFor(() => expect(ahmed.validated).toEqual(["ahmed"]));
    await waitFor(() => expect(screen.queryByRole("heading", { name: COMPARED })).toBeNull());
    ahmed.unmount();

    // It failed: what went wrong, and Try again
    runPage("verify-install", { made, runs: [solved("verify-install", 2000)],
      validations: { "verify-install": new EngineError("internal", "the engine failed to read the forces", 500) } });
    expect(await screen.findByRole("heading", { name: COMPARED })).toBeInTheDocument();
    expect(await compared().findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("in the demo, shows a recorded solve: its charts, the judge, the accuracy check, its plan and Continue's command", async () => {
    const user = userEvent.setup();
    renderScreen(<RunPage />, { path: "/demo/solve/:name", at: "/demo/solve/ahmed-25-coarse", transport: demoTransport(undefined, 0) });
    // The template by its label, as the engine's templates name it
    expect(await screen.findByText("Solve · made from the Ahmed body template · to iteration 2,000 · recorded demo"))
      .toBeInTheDocument();
    expect(await screen.findByText("Solved to iteration 2,000")).toBeInTheDocument();
    expect(screen.getByText("Solved 0 → 2,000, on 6 processes.")).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: "Initial residual of p per iteration, log scale" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^Lift from forceCoeffs per iteration/ })).toBeInTheDocument();
    // The engine's judge on the whole run, and the accuracy check's run of the same mesh, which it is
    expect(await screen.findByText("The judge on the whole run")).toBeInTheDocument();
    expect(await compared().findByText("Same answer")).toBeInTheDocument();
    expect(compared().getByText(wholeText(/^Cd 0\.2986 and Cl 0\.2978 over the last 500 of its 2,000 iterations/))).toBeInTheDocument();
    // Its transient plan, from its 6 processes' result; the demo plans nothing again
    expect(await screen.findByText("At a largest Courant number of 1, which DES and LES need, the time step is 18 µs: "
      + "11,371 steps for 0.21 s of flow (8 body lengths), about 3.8 h on 6 processes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Plan again/ })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: /Plan again/ })).toHaveAccessibleDescription("The demo can't plan again: "
      + "with your own engine paired, this plans from the run's latest result.");
    // Continue… gives the command, as the demo can't start jobs
    await user.click(screen.getByRole("button", { name: "Continue…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Continue ahmed-25-coarse" }));
    expect(dialog.getByText(/^The demo can't start jobs\. With your own engine paired, Continue runs this/)).toBeInTheDocument();
    expect(dialog.getByText("meshdoctor solve ahmed-25-coarse --to 3000")).toBeInTheDocument();
  });

  it("says when the engine's server has no live monitor, and still says how the run stands", async () => {
    runPage("a", {
      runs: [run("a")], jobs: [job("a", "running")],
      live: () => new EngineError("unavailable", "the live monitor is not running in this server", 503),
    });
    expect(await screen.findByText(/^This engine's server has no live monitor/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Solving (foamRun)" })).toBeInTheDocument();
    expect(screen.getByText("iteration 120 of 200", { exact: false })).toBeInTheDocument();
  });
});
