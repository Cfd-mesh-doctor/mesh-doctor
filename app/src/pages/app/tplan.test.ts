// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import type { Job, TransientPlan } from "@/engine/types";
import {
  cellSetLine, flowText, formatHours, formatPoint, formatSize, formatStep, planHeadline, planIteration, planJobOf,
  planMade, planProcs, planRows, planStale, regionLines, setBy,
} from "./tplan";

/** The plan the engine's own test makes (TransientPlanTest.test_plan): 500 cells on 2 processes, 5 fast ones in a
 * cluster, 20 m/s past a body 2 m long, 2 s a steady iteration, planned at Courant numbers 1 and 5. */
const PLAN: TransientPlan = {
  schemaVersion: "1.0", case: "ahmed", time: "300", processors: 2, cells: 500,
  courantPerSecond: { median: 13, p99: 16, p999: 996, p9999: 1000, max: 1000, withoutTop: 16 },
  top: 5, cellsWithin2x: 5,
  regions: [{ nCells: 5, centre: [5.02, 2, 1], bbox: [], h: 0.01, maxRate: 1000 }],
  speed: 20, length: 2, flowTime: 0.8, flowTimeSource: "8 L/U", secondsPerIteration: 2, outerCorrectors: 3,
  options: [
    { maxCo: 1, deltaT: 1e-3, deltaTWithoutTop: 1 / 16, stepsPerSecond: 1000, hoursPerFlowSecond: 3 * 2 / 1e-3 / 3600,
      steps: 800, hours: 800 * 3 * 2 / 3600, hoursWithoutTop: 13 * 3 * 2 / 3600 },
    { maxCo: 5, deltaT: 5e-3, deltaTWithoutTop: 5 / 16, stepsPerSecond: 200, hoursPerFlowSecond: 3 * 2 / 5e-3 / 3600,
      steps: 160, hours: 160 * 3 * 2 / 3600, hoursWithoutTop: 3 * 3 * 2 / 3600 },
  ],
  seconds: 12.4,
  notes: ["Hours assume one PIMPLE outer iteration costs about one steady iteration."],
};

const job = (name: string, kind: Job["kind"], state: Job["state"], id = `${kind}-${name}-${state}`) =>
  ({ id, kind, name, state, params: { name } }) as Partial<Job> as Job;

describe("a transient plan's numbers", () => {
  it("writes a time step in the unit that reads best", () => {
    expect([2.13e-5, 1.07e-4, 9.996e-4, 2.5e-3, 0.0213, 0.9996, 1.234].map(formatStep))
      .toEqual(["21\u00a0µs", "110\u00a0µs", "1\u00a0ms", "2.5\u00a0ms", "21\u00a0ms", "1\u00a0s", "1.2\u00a0s"]);
  });

  it("writes hours of wall time as minutes, hours, or hours and days", () => {
    expect([0.005, 0.267, 1.333, 16.3, 160.4, 1234].map(formatHours))
      .toEqual(["under a minute", "16\u00a0min", "1.3\u00a0h", "16\u00a0h", "160\u00a0h (6.7\u00a0days)", "1,200\u00a0h (51\u00a0days)"]);
  });

  it("writes a cell's size, a place and the processes", () => {
    expect([0.0021, 0.0095, 0.012, 0.45, 1.23].map(formatSize)).toEqual(["2.1\u00a0mm", "9.5\u00a0mm", "1.2\u00a0cm", "45\u00a0cm", "1.2\u00a0m"]);
    expect(formatPoint([0.2134, -0.0512, 0.19])).toBe("(0.213, −0.0512, 0.19) m");
    expect([planProcs(PLAN), planProcs({ ...PLAN, processors: 1 }), planProcs({ ...PLAN, processors: undefined })])
      .toEqual(["2 processes", "one process", "one process"]);
  });
});

describe("a transient plan in words", () => {
  it("says the time step at a Courant number of 1, the steps for the flow time and the hours", () => {
    expect(flowText(PLAN)).toBe("0.8\u00a0s of flow (8 body lengths)");
    expect(flowText({ ...PLAN, flowTimeSource: "given" })).toBe("0.8\u00a0s of flow");
    expect(planHeadline(PLAN)).toBe("At a largest Courant number of 1, which DES and LES need, the time step is 1\u00a0ms: "
      + "800 steps for 0.8\u00a0s of flow (8 body lengths), about 1.3\u00a0h on 2 processes.");
    expect(planHeadline({ ...PLAN, options: PLAN.options.slice(1) })).toBe("At a largest Courant number of 5, the time "
      + "step is 5\u00a0ms: 160 steps for 0.8\u00a0s of flow (8 body lengths), about 16\u00a0min on 2 processes.");
  });

  it("without a flow time, the hours for each 0.1 s of flow; without the run's pace, the time step alone", () => {
    const bare = { maxCo: 1, deltaT: 1e-3, deltaTWithoutTop: 1 / 16, stepsPerSecond: 1000 };  // no pace
    const open = { ...bare, hoursPerFlowSecond: 3 * 2 / 1e-3 / 3600 };                          // no flow time
    expect(planHeadline({ ...PLAN, flowTime: null, flowTimeSource: null, options: [open] })).toBe("At a largest "
      + "Courant number of 1, which DES and LES need, the time step is 1\u00a0ms: about 10\u00a0min for each 0.1\u00a0s of flow on 2 "
      + "processes.");
    expect(planHeadline({ ...PLAN, flowTime: null, options: [bare] }))
      .toBe("At a largest Courant number of 1, which DES and LES need, the time step is 1\u00a0ms.");
    expect(planRows({ ...PLAN, flowTime: null, options: [open, bare] })).toEqual([
      { co: "1", step: "1\u00a0ms", steps: "–", time: "10\u00a0min per 0.1\u00a0s", without: "63\u00a0ms" },
      { co: "1", step: "1\u00a0ms", steps: "–", time: "–", without: "63\u00a0ms" },
    ]);
  });

  it("tables each Courant number planned for, with and without the fastest cells", () => {
    expect(planRows(PLAN)).toEqual([
      { co: "1", step: "1\u00a0ms", steps: "800", time: "1.3\u00a0h", without: "63\u00a0ms, 1\u00a0min" },
      { co: "5", step: "5\u00a0ms", steps: "160", time: "16\u00a0min", without: "310\u00a0ms, under a minute" },
    ]);
  });

  it("says which cells set the time step, and where the fastest are", () => {
    expect(setBy(PLAN)).toBe("5 cells of 500 are within 2× of the largest Courant number: they set the time step. "
      + "Without the 5 fastest, it could be 63× larger: so few cells set the pace of the whole run.");
    expect(setBy({ ...PLAN, cellsWithin2x: 1, courantPerSecond: { ...PLAN.courantPerSecond, withoutTop: 950 } }))
      .toBe("1 cell of 500 is within 2× of the largest Courant number: it sets the time step. Leaving out the 5 fastest "
        + "would hardly change it.");
    expect(regionLines(PLAN)).toEqual(["5 cells near (5.02, 2, 1) m, about 1\u00a0cm across"]);
    expect(cellSetLine(PLAN)).toBeNull();
  });

  it("says what may make the fastest places fast, from foamCourantCells, and where it saved them as a cell set", () => {
    // TransientPlanTest.test_plan_from_foamCourantCells's: the place's nearest wall and its cells' median distance
    // from it, the fastest flow there, and its shape, said where it's poor
    const g = { ...PLAN.regions[0]!, wall: "body", wallDist: 0.005, speed: 34, aspectRatio: 40, maxNonOrtho: 70 };
    const plan = { ...PLAN, regions: [g], cellSet: { name: "fastestCells", cells: 5 } };
    expect(regionLines(plan)).toEqual(["5 cells near (5.02, 2, 1) m, about 1\u00a0cm across and 5\u00a0mm from the wall body, "
      + "where the flow is up to 34\u00a0m/s; non-orthogonal up to 70°"]);
    expect(regionLines({ ...plan, regions: [{ ...g, wallDist: null, speed: null, aspectRatio: 340, maxNonOrtho: 64 }] }))
      .toEqual(["5 cells near (5.02, 2, 1) m, about 1\u00a0cm across, by the wall body; stretched to an aspect ratio of 340"]);
    expect(regionLines({ ...plan, regions: [{ ...g, wall: null, speed: 120, maxNonOrtho: 80, aspectRatio: 1200.4 }] }))
      .toEqual(["5 cells near (5.02, 2, 1) m, about 1\u00a0cm across, where the flow is up to 120\u00a0m/s; non-orthogonal up "
        + "to 80°, stretched to an aspect ratio of 1,200"]);
    expect(cellSetLine(plan)).toBe("The 5 fastest are saved as the cell set `fastestCells` in the workspace "
      + "(`.tplans/ahmed.sets`, laid out as the case is): copy its folders into the case to see them in paraFoam "
      + "(Include Sets) or pick them with topoSet.");
  });

  it("says a split case's cell set is for its whole mesh too, or for each process only (as before 1.2)", () => {
    const split = { ...PLAN, schemaVersion: "1.2", decomposed: true, cellSet: { name: "fastestCells", cells: 5, whole: true } };
    expect(cellSetLine(split)).toBe("The 5 fastest are saved as the cell set `fastestCells` in the workspace "
      + "(`.tplans/ahmed.sets`, laid out as the case is: for its whole mesh and for each of its 2 processes): copy its "
      + "folders into the case to see them in paraFoam (Include Sets) or pick them with topoSet.");
    // the case had no whole mesh it was split from (a note says why), or an engine before 1.2 planned it
    const only = "The 5 fastest are saved as the cell set `fastestCells` in the workspace (`.tplans/ahmed.sets`, laid "
      + "out as the case is: for each of its 2 processes only): copy its folders into the case to see them in paraFoam "
      + "(Include Sets, as a Decomposed Case) or pick them with topoSet run in parallel.";
    expect(cellSetLine({ ...split, cellSet: { ...split.cellSet, whole: false } })).toBe(only);
    expect(cellSetLine({ ...split, schemaVersion: "1.1", cellSet: { name: "fastestCells", cells: 5 } })).toBe(only);
    expect(cellSetLine({ ...split, processors: 1 })).toMatch(/laid out as the case is: for its whole mesh and for its one process\): /);
    // a case that isn't split: its set is on its whole mesh, as ever
    expect(cellSetLine({ ...split, decomposed: false, processors: 1 })).toBe(cellSetLine({ ...PLAN, cellSet: split.cellSet }));
  });

  it("says what it was planned from, and whether the run has been solved further since", () => {
    expect(planMade(PLAN)).toBe("Planned from iteration 300 of this run, in 12\u00a0s.");
    expect(planMade(PLAN, "case")).toBe("Planned from its result at time 300, in 12\u00a0s.");     // a case you made's
    expect([planStale(PLAN, { written: 300 }), planStale(PLAN, { written: 600 })]).toEqual([false, true]);
    expect([planIteration({ ...PLAN, time: "0.25" }), planIteration({ ...PLAN, time: "" })]).toEqual([0.25, null]);
    expect(planMade({ ...PLAN, time: "latest", seconds: undefined })).toBe("Planned from time latest of this run.");
  });

  it("follows the newest plan job of the run", () => {
    const jobs = [job("wing", "tplan", "running"), job("ahmed", "solve", "done"), job("ahmed", "tplan", "failed", "new"),
      job("ahmed", "tplan", "done", "old")];
    expect(planJobOf(jobs, "ahmed")?.id).toBe("new");
    expect(planJobOf(jobs, "mine")).toBeUndefined();
    expect(planJobOf(undefined, "ahmed")).toBeUndefined();
  });
});
