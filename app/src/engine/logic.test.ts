// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  elapsed, formatCellCount, formatCells, formatCount, formatDuration, formatPercent, formatRelative, keepUnits, toMillis,
} from "@/lib/format";
import { EngineError, explain } from "./errors";
import { ACTIVE_POLL_MS, IDLE_POLL_MS, jobsPollInterval } from "./hooks";
import { browserCantReachLocal } from "./permission";
import type { Job, JobList, RepairSummary } from "./types";
import {
  caseName, improvedCleanly, latestFinished, madeWorse, newestFirst, runStep, runUpdated, verdictText, verdictWhy,
} from "./verdict";

const job = (state: Job["state"]): Job => ({
  schemaVersion: "1.0", id: `20261121-120000-repair-x-${state.slice(0, 4).padEnd(4, "0")}`, kind: "repair",
  params: {}, name: "x", state, runner: "local", created: "2026-11-21T18:00:00Z", log: "x.log",
});

describe("verdicts", () => {
  it("puts the engine's lists into words", () => {
    expect(verdictText({ improved: ["nSkew", "maxSkewness"], regressions: [], unchanged: [] })).toMatchObject({
      tone: "success", label: "Improved 2",
    });
    expect(verdictText({ improved: ["a", "b"], regressions: ["c"], unchanged: [] })).toMatchObject({
      tone: "warning", label: "2 better, 1 worse",
    });
    expect(verdictText({ improved: [], regressions: ["c"], unchanged: [] })).toMatchObject({ tone: "danger" });
    expect(verdictText({ improved: [], regressions: [], unchanged: ["nSkew"] })).toMatchObject({ label: "Unchanged" });
    expect(verdictText(null)).toBeNull();
  });

  it("names the numbers that changed as the report does, not by their keys", () => {
    expect(verdictText({ improved: ["maxSkewness", "minVolRatio"], regressions: ["maxNonOrtho"], unchanged: [] })?.detail)
      .toBe("Better: max skewness and min volume ratio. Worse: max non-orthogonality.");
    expect(verdictText({ improved: ["nConcaveCells", "maxNonOrtho", "minWeight"], regressions: [], unchanged: [] })?.detail)
      .toBe("Better: concave cells, max non-orthogonality and min face weight.");
    // A number this app doesn't know yet keeps its key.
    expect(verdictText({ improved: [], regressions: ["nNewCheck"], unchanged: [] })?.detail).toBe("Worse: nNewCheck.");
  });

  it("says which numbers changed for a phone's card, and nothing when none did or there's no verdict", () => {
    expect(verdictWhy({ improved: ["maxSkewness"], regressions: [], unchanged: [] })).toBe("Better: max skewness.");
    expect(verdictWhy({ improved: [], regressions: [], unchanged: ["nSkew"] })).toBeNull();
    expect(verdictWhy(null)).toBeNull();
  });

  it("counts a repair as clean only with no regression", () => {
    expect(improvedCleanly({ improved: ["a"], regressions: [], unchanged: [] })).toBe(true);
    expect(improvedCleanly({ improved: ["a"], regressions: ["b"], unchanged: [] })).toBe(false);
    expect(improvedCleanly(undefined)).toBe(false);
    expect(madeWorse({ improved: ["a"], regressions: ["b"], unchanged: [] })).toBe(true);
    expect(madeWorse({ improved: ["a"], regressions: [], unchanged: [] })).toBe(false);
    expect(madeWorse(null)).toBe(false);
  });

  it("reads where an unfinished run stopped", () => {
    const run = { name: "x", status: { step: "checkMesh (before)", time: "2026-11-21 13:19:07" } };
    expect(runStep(run)).toBe("checkMesh (before)");
    expect(runUpdated(run)).toBe("2026-11-21 13:19:07");
    expect(runStep({ name: "y", status: {} })).toBeNull();
    expect(runUpdated({ name: "y", status: { time: 5 } })).toBeNull();
  });

  it("finds the case name in a worker path", () => {
    expect(caseName("/home/user/cases/ahmed-25-coarse")).toBe("ahmed-25-coarse");
    expect(caseName("/home/user/cases/ahmed/")).toBe("ahmed");
    expect(caseName("C:\\cases\\wing")).toBe("wing");
    expect(caseName(null)).toBeNull();
  });
});

describe("polling", () => {
  it("is quick only while a job is active", () => {
    const list = (...s: Job["state"][]): JobList => ({ items: s.map(job) });
    expect(jobsPollInterval(list("done", "running"))).toBe(ACTIVE_POLL_MS);
    expect(jobsPollInterval(list("queued"))).toBe(ACTIVE_POLL_MS);
    expect(jobsPollInterval(list("done", "failed", "cancelled"))).toBe(IDLE_POLL_MS);
    expect(jobsPollInterval(undefined)).toBe(IDLE_POLL_MS);
  });
});

describe("errors in plain words", () => {
  it("has a fix for the usual problems", () => {
    expect(explain(new EngineError("unreachable", "x"), "https://app.test")).toMatchObject({
      command: "meshdoctor serve",
    });
    expect(explain(new EngineError("unreachable", "x"), "https://app.test").hint).toContain("https://app.test");
    expect(explain(new EngineError("permission-denied", "x")).title).toMatch(/blocked/);
    expect(explain(new EngineError("busy", "x")).title).toMatch(/Another OpenFOAM job/);
    expect(explain(new Error("boom")).hint).toBe("boom");
  });
});

describe("browsers", () => {
  it("knows Safari can't reach localhost, and others can", () => {
    const safari = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
    const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
    const edge = `${chrome} Edg/142.0.0.0`;
    expect(browserCantReachLocal(safari)).toBe(true);
    expect(browserCantReachLocal(chrome)).toBe(false);
    expect(browserCantReachLocal(edge)).toBe(false);
  });
});

describe("formats", () => {
  it("formats durations, sizes and shares", () => {
    // A unit is joined to its number by a no-break space, so a line never breaks between them.
    expect(formatDuration(12)).toBe("12\u00a0s");
    expect(formatDuration(252)).toBe("4\u00a0min 12\u00a0s");
    expect(formatDuration(7500)).toBe("2\u00a0h 05\u00a0min");
    expect(formatDuration(null)).toBe("–");
    expect(formatCells(478901)).toBe("0.48\u00a0M");
    expect(formatCells(1565115)).toBe("1.57\u00a0M");
    expect(formatCells(31_100_000)).toBe("31.1\u00a0M");
    // in millions, as the docs, the accuracy check and the estimator write a mesh's size; small meshes whole
    expect(formatCells(5_000_000)).toBe("5\u00a0M");
    expect(formatCells(100_000)).toBe("0.1\u00a0M");
    expect(formatCells(99_999)).toBe("99,999");
    expect(formatCellCount(478_901)).toBe("0.48\u00a0M\u00a0cells");
    expect(formatCellCount(12_225)).toBe("12,225 cells");
    expect(formatCellCount(1)).toBe("1 cell");
    expect(formatPercent(0.4)).toBe("40\u00a0%");
    expect(formatPercent(1.7)).toBe("100\u00a0%");
  });

  it("keeps each number in the engine's sentences with its % sign or unit, and leaves the rest as it is", () => {
    /** A text with its no-break spaces written as ~. */
    const nb = (s: string) => s.replaceAll("~", "\u00a0");
    expect(keepUnits("upperWall: only 0 % of its area has y+ from 30 to 300, where wall functions work. 100 % is "
      + "under 30, where the first cells are too thin for wall functions."))
      .toBe(nb("upperWall: only 0~% of its area has y+ from 30 to 300, where wall functions work. 100~% is under 30, "
        + "where the first cells are too thin for wall functions."));
    expect(keepUnits("mainplane's first layer, 0.21 mm, gives a y+ of about 14; the ground moves at 20 m/s, a wheel "
      + "at 72.7 rad/s (1.5 %)."))
      .toBe(nb("mainplane's first layer, 0.21~mm, gives a y+ of about 14; the ground moves at 20~m/s, a wheel at "
        + "72.7~rad/s (1.5~%)."));
    expect(keepUnits("needs 12.5 GB, 3 GB free; 0.002 s, 4 min, 2 h; 3 L, 1.57 M cells, 200 N, 300 K, 101325 Pa, "
      + "0.056 m\u00b2, 1.1 m\u00b3, 72.3 \u00b0, 50 Hz"))
      .toBe(nb("needs 12.5~GB, 3~GB free; 0.002~s, 4~min, 2~h; 3~L, 1.57~M cells, 200~N, 300~K, 101325~Pa, 0.056~m\u00b2, "
        + "1.1~m\u00b3, 72.3~\u00b0, 50~Hz"));
    // the engine's plain text for an area, a volume and a density (API 1.35's compare: each run's air, CdA in m2)
    expect(keepUnits("a runs at 40 m/s in air of 1.205 kg/m3 and b at 30 m/s; 0.52 m2 of CdA, 2.5 m3"))
      .toBe(nb("a runs at 40~m/s in air of 1.205~kg/m3 and b at 30~m/s; 0.52~m2 of CdA, 2.5~m3"));
    // a transient plan's time step, in microseconds or milliseconds (the micro sign, as tplan writes it)
    expect(keepUnits("a time step of 40 µs, or 0.04 ms")).toBe(nb("a time step of 40~µs, or 0.04~ms"));
    // a word that starts as a unit does is no unit; nor is a number's next number, or its noun in words
    const plain = "3 models, 2 hours, 5 steps, 3 of 3 layers, 1600 x 900, 30 to 300, 1 Mesh, 4.7 model lengths, "
      + "2 kgs, 3 m23";
    expect(keepUnits(plain)).toBe(plain);
  });

  it("says a count with its noun, singular for one", () => {
    expect(formatCount(1, "job")).toBe("1 job");
    expect(formatCount(0, "job")).toBe("0 jobs");
    expect(formatCount(2, "job kind")).toBe("2 job kinds");
    expect(formatCount(1, "job kind")).toBe("1 job kind");
    expect(formatCount(1234, "case")).toBe("1,234 cases");
    expect(formatCount(3, "match", "matches")).toBe("3 matches");
  });

  it("measures time between ISO stamps", () => {
    expect(elapsed("2026-11-21T19:00:00Z", "2026-11-21T19:01:30Z")).toBe(90);
    expect(elapsed(null)).toBeNull();
    const now = Date.parse("2026-11-21T19:10:00Z");
    expect(formatRelative("2026-11-21T19:09:50Z", now)).toBe("just now");
    expect(formatRelative("2026-11-21T19:05:00Z", now)).toBe("5 minutes ago");
    // repairs give the worker's local time without a zone; it must parse everywhere, Safari included
    expect(toMillis("2026-11-21 13:01:32")).toBe(new Date(2026, 10, 21, 13, 1, 32).getTime());
    expect(toMillis("")).toBeNaN();
  });
});

describe("the latest finished repair run", () => {
  const run = (name: string, finished: string | null): RepairSummary =>
    ({ name, finished, nCells: null, profile: null, source: null, status: {}, verdict: null });

  it("is the one that finished last by the worker's clock, whatever the list's order", () => {
    expect(latestFinished([run("a", "2026-11-20 23:59:59"), run("b", "2026-11-21 00:00:00"), run("c", "2026-11-09 12:00:00")])).toBe("b");
    expect(latestFinished([run("b", "2026-11-21 00:00:00"), run("a", "2026-11-20 23:59:59")])).toBe("b");
  });

  it("is none before a run has finished", () => {
    expect(latestFinished([run("running", null)])).toBeNull();
    expect(latestFinished([])).toBeNull();
    expect(latestFinished()).toBeNull();
  });
});

describe("the repair runs, newest first", () => {
  const run = (name: string, finished: string | null, time?: string): RepairSummary =>
    ({ name, finished, nCells: null, profile: null, source: null, status: time ? { step: "x", time } : {}, verdict: null });

  it("puts each run by when it last moved: when it finished, or, under way, its status's last time", () => {
    const runs = [
      run("a", "2026-11-20 10:00:00"),
      run("b", "2026-11-22 09:00:00"),
      run("under-way", null, "2026-11-22 09:30:00"),
      run("stuck", null, "2026-11-19 08:00:00"), // stopped long ago, never finished
      run("c", "2026-11-21 23:59:59"),
    ];
    expect(newestFirst(runs).map((r) => r.name)).toEqual(["under-way", "b", "c", "a", "stuck"]);
    expect(runs.map((r) => r.name)).toEqual(["a", "b", "under-way", "stuck", "c"]); // the list itself is left as it was
  });

  it("puts a run that says neither last, and keeps the engine's order (by name) between runs that moved together", () => {
    const runs = [run("x", null), run("m", "2026-11-21 10:00:00"), run("k", "2026-11-21 10:00:00")];
    expect(newestFirst(runs).map((r) => r.name)).toEqual(["m", "k", "x"]);
  });
});
