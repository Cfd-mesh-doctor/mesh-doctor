// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { api } from "@/engine/client";
import type { CompareAsk, Job } from "@/engine/types";
import { DEMO_CLUSTERS_NOTE, RECORDED_CLUSTERS, recordedCluster } from "./clusters";
import clusters from "./clusters.json";
import recorded from "./fixtures.json";
import compared from "./compare.json";
import domain from "./domain.json";
import forces from "./forces.json";
import forcesAb from "./forces-ab.json";
import forcesMedium from "./forces-medium.json";
import {
  DEMO_AB_FORCES_NOTE, DEMO_COMPARE_NOTE, DEMO_RESULTS_NOTE, RECORDED, RECORDED_COMPARE_AB, RECORDED_RESULTS,
} from "./results";
import results from "./results.json";
import resultsMedium from "./results-medium.json";
import runCoarse from "./run-coarse.json";
import runMedium from "./run-medium.json";
import { DEMO_CASE_JUDGE_NOTE } from "./runs";
import runs from "./runs.json";
import { RECORDED_STUDY, STUDY_CASES, STUDY_FINISHED } from "./studies";
import study from "./study.json";
import studyAnswers from "./study-answers.json";
import studyListed from "./study-cases.json";
import studyCase1 from "./study/ride-height-1.json";
import studyCase2 from "./study/ride-height-2.json";
import studyCase3 from "./study/ride-height-3.json";
import studyCase4 from "./study/ride-height-4.json";
import studyCase5 from "./study/ride-height-5.json";
import { isStudyCase } from "./studyCases";
import {
  DEMO_AXLES, demoTransport, shiftTimes, withAxles, withCaseSizes, withMadeCases, withStudyCases,
} from "./transport";
import { MESHED_BEFORE_RUN_MS } from "./walls";
import walls from "./walls.json";

const job = (id: string, state: Job["state"], at: string): Job => ({
  schemaVersion: "1.0", id, kind: "repair", params: {}, name: id, state, runner: "local", created: at, started: at, log: "x.log",
});

const answers = () => ({
  "/": { apiVersion: "1.0", schemas: {} },
  "/jobs": {
    items: [job("20261121-120000-repair-a-0001", "running", "2026-11-21T18:00:00Z"),
      job("20261121-110000-repair-b-0002", "done", "2026-11-21T17:00:00Z")],
  },
});

describe("demo transport", () => {
  it("answers recorded routes and nothing else", async () => {
    const t = demoTransport(answers(), 0);
    await expect(api.info(t)).resolves.toMatchObject({ apiVersion: "1.0" });
    await expect(api.repairs(t)).rejects.toMatchObject({ code: "not-found" });
  });

  it("cancels a running job for the rest of the visit", async () => {
    const data = answers();
    const t = demoTransport(data, 0);
    const out = await api.cancelJob(t, "20261121-120000-repair-a-0001");
    expect(out.state).toBe("cancelled");
    const jobs = await api.jobs(t);
    expect(jobs.items[0]?.state).toBe("cancelled");
    expect(data["/jobs"].items[0]?.state).toBe("running"); // the recording itself is untouched
    await expect(api.cancelJob(t, "20261121-110000-repair-b-0002")).rejects.toMatchObject({ code: "finished" });
  });

  it("answers its cases' y+ as recorded, and as the engine words a case it doesn't have", async () => {
    const t = demoTransport(undefined, 0);
    const doc = await t.request<{ case: string; patches: { name: string; state: string }[] }>("GET", "/yplus/ahmed-25-coarse");
    expect([doc.case, doc.patches.map((p) => `${p.name} ${p.state}`)]).toEqual(["ahmed-25-coarse", ["ground fair", "ahmed good"]]);
    await expect(t.request("GET", "/yplus/nothing")).rejects.toMatchObject({ code: "not-found" });
    const info = await t.request<{ apiVersion: string; jobKinds: string[] }>("GET", "/");
    expect([info.apiVersion, info.jobKinds.includes("study")]).toEqual(["1.36", true]);
  });

  it("answers its cases' forces per part as recorded, and as the engine words a case it doesn't have", async () => {
    const t = demoTransport(undefined, 0);
    type Doc = { case: string; groups: { name: string; dragShare: number }[]; run: { off: number } | null };
    const doc = await t.request<Doc>("GET", "/parts/ahmed-25-medium");
    expect([doc.case, doc.groups.map((g) => `${g.name} ${g.dragShare}`), doc.run!.off < 1e-4])
      .toEqual(["ahmed-25-medium", ["ahmed 1"], true]);
    const pitz = await t.request<Doc>("GET", "/parts/pitzDaily");
    expect([pitz.groups.map((g) => g.name), pitz.run]).toEqual([["upperWall", "lowerWall"], null]);
    await expect(t.request("GET", "/parts/nothing")).rejects.toMatchObject({ code: "not-found" });
    const info = await t.request<{ jobKinds: string[] }>("GET", "/");
    expect(info.jobKinds.includes("parts")).toBe(true);
  });

  it("has the gallery's set of pictures, serves them, and deletes it for the rest of the visit only", async () => {
    const fetch = vi.fn(async () => new Response(new Uint8Array([0x89, 0x50]), { headers: { "Content-Type": "image/png" } }));
    vi.stubGlobal("fetch", fetch);
    try {
      const t = demoTransport(answers(), 0);
      const sets = await api.pictureSets(t, null);
      expect(sets.items).toEqual([expect.objectContaining({ case: "ahmed-25-medium", set: "2000", count: 5, job: null })]);
      await expect(api.pictureSets(t, "another")).resolves.toEqual({ items: [] });
      const set = await api.pictureSet(t, "ahmed-25-medium", "2000");
      expect(set.pictures.map((p) => p.kind)).toEqual(["cuts", "cuts", "cuts", "vortices", "vortices"]);
      const blob = await api.picture(t, "ahmed-25-medium", "2000", "cuts/c1_side_centre_U.png");
      expect(blob.size).toBe(2);
      expect(String((fetch.mock.calls[0] as unknown[])[0])).toMatch(/ahmed_c1_side_centre_U/);
      expect(set.pictures.map((p) => p.dark)).toEqual(set.pictures.map((p) => p.file.replace(/\.png$/, ".dark.png")));
      await api.picture(t, "ahmed-25-medium", "2000", "cuts/c1_side_centre_U.dark.png");        // its dark twin
      expect(String((fetch.mock.calls[1] as unknown[])[0])).toMatch(/ahmed_c1_side_centre_U\.dark/);
      await expect(api.picture(t, "ahmed-25-medium", "2000", "cuts/nothing.png")).rejects.toMatchObject({ code: "not-found" });
      await expect(api.deletePictures(t, "ahmed-25-medium", "2000"))
        .resolves.toEqual({ case: "ahmed-25-medium", set: "2000", deleted: 5 });
      await expect(api.pictureSets(t, null)).resolves.toEqual({ items: [] });
      await expect(api.pictureSet(t, "ahmed-25-medium", "2000")).rejects.toMatchObject({ code: "not-found" });
      // the next visit has it again
      await expect(api.pictureSets(demoTransport(answers(), 0), null)).resolves.toMatchObject({ items: [{ set: "2000" }] });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("moves dates only, not the written time a picture job pictures", () => {
    const data = { "/jobs": { items: [{ ...job("j", "done", "2026-11-21T18:00:00Z"), params: { name: "a", time: "300" } }] } };
    shiftTimes(data, Date.parse("2026-11-25T00:00:00Z"));
    expect(data["/jobs"].items[0]?.params).toEqual({ name: "a", time: "300" });
    expect(data["/jobs"].items[0]?.created).toBe("2026-11-24T23:56:00.000Z");
  });

  it("never starts anything, nor sets or clears a case's axles", async () => {
    const t = demoTransport(answers(), 0);
    await expect(t.request("POST", "/jobs", { kind: "repair" })).rejects.toMatchObject({ code: "forbidden" });
    const cant = { code: "forbidden", message: "The demo can't set a case's axles. Connect your own engine to set them." };
    await expect(api.setAxles(t, "ahmed-25-coarse", { front: 0, wheelbase: 1.5, ground: 0 })).rejects.toMatchObject(cant);
    await expect(api.clearAxles(t, "ahmed-25-coarse")).rejects.toMatchObject(cant);
  });

  it("moves recorded times so the newest is a few minutes ago", () => {
    const data = answers();
    const now = Date.parse("2027-03-01T12:00:00Z");
    shiftTimes(data, now);
    const items = data["/jobs"].items;
    expect(Date.parse(items[0]!.started!)).toBe(now - 4 * 60_000);
    expect(Date.parse(items[0]!.started!) - Date.parse(items[1]!.started!)).toBe(3600_000); // gaps kept
  });

  it("ships a recording that the screens can read", async () => {
    const t = demoTransport((recorded as { answers: Record<string, unknown> }).answers, 0);
    const info = await api.info(t);
    expect(info.apiVersion.startsWith("1.")).toBe(true);
    const [cases, jobs, repairs] = await Promise.all([api.cases(t), api.jobs(t), api.repairs(t)]);
    expect(Array.isArray(cases.items)).toBe(true);
    expect(Array.isArray(jobs.items)).toBe(true);
    expect(Array.isArray(repairs.items)).toBe(true);
  });

  it("says each case's size, as the recording's own repairs counted it", async () => {
    // The recording's engine predates API 1.2; these are the cell counts its repairs of each case give, and its study's
    // cases' as the study's engine counted them.
    expect((await api.cases(demoTransport(undefined, 0))).cells).toEqual({
      "ahmed-25-coarse": 478_901, "ahmed-25-fine": 1_565_115, "ahmed-25-medium": 835_565, "ahmed-35-medium": 837_235,
      pitzDaily: 12_225, "ride-height-1": 920_843, "ride-height-2": 938_124, "ride-height-3": 925_825,
      "ride-height-4": 944_660, "ride-height-5": 969_434,
    });
    const repairs = { items: [{ name: "wing-fix", source: "~/cases/wing", nCells: 2_000_000 }] };
    expect(withCaseSizes({ "/cases": { items: ["wing", "bracket"] }, "/repairs": repairs })["/cases"])
      .toEqual({ items: ["wing", "bracket"], cells: { wing: 2_000_000, bracket: null } });
    // an engine that already says is left alone, and so are answers without cases
    const told = { "/cases": { items: ["wing"], cells: { wing: 5 } }, "/repairs": repairs };
    expect(withCaseSizes(told)).toBe(told);
    const none = { "/repairs": repairs };
    expect(withCaseSizes(none)).toBe(none);
  });

  it("has the shapes of three recorded clusters, and says which for any other", async () => {
    const t = demoTransport(answers(), 0);
    const c = await api.cluster(t, "ahmed35-medium-fix", 0, "before");
    expect([c.cells.length, c.cells.filter((f) => f.hot).length, c.ctx.length]).toEqual([30, 6, 69]);
    for (const [run, id, tag] of [["ahmed35-medium-fix", 3, "before"], ["ahmed35-medium-fix", 0, "after"], ["pitzdaily-fix", 0, "before"]] as const) {
      await expect(api.cluster(t, run, id, tag)).rejects.toMatchObject({ code: "not-found", message: DEMO_CLUSTERS_NOTE });
    }
  });

  it("records clusters where the 35° report puts them: their failing faces sit at the cluster's middle", async () => {
    const report = (await import("@/report/samples/ahmed35-medium-fix.mdreport.json")).default;
    const listed = report.documents.repair.clustersBefore;
    for (const id of RECORDED_CLUSTERS.ids) {
      const shape = await recordedCluster(RECORDED_CLUSTERS.run, "before", id);
      const corners = (shape?.cells ?? []).filter((f) => f.hot).flatMap((f) => f.xyz);
      const middle = [0, 1, 2].map((k) => corners.filter((_, i) => i % 3 === k).reduce((a, b) => a + b, 0) / (corners.length / 3));
      const want = listed[id];
      expect(corners.length).toBeGreaterThan(0);
      middle.forEach((v, k) => expect(Math.abs(v - (want?.centroid[k] ?? NaN))).toBeLessThan(3 * (want?.h ?? 0)));
    }
  });

  it("checks its computer as ready just now, with the meshes the engine's RAM guard would let it take", async () => {
    const before = Date.now() - 1000;
    const doc = await api.readiness(demoTransport(answers(), 0));
    expect(doc.ready).toBe(true);
    expect(doc.checks.every((c) => c.state === "ok" && c.fix === null && c.command === null)).toBe(true);
    expect(Date.parse(doc.checked)).toBeGreaterThanOrEqual(before);
    // As ramguard.max_cells works them out: the free memory less 512 MB of headroom, over each job's KB per cell.
    const free = doc.memory.availableMb!;
    expect(doc.memory.cells).toEqual({ repair: Math.floor((free - 512) * 1024 / 1.5), solve: Math.floor((free - 512) * 1024 / 1.35) });
    expect(doc.checks.find((c) => c.id === "memory")?.found).toBe(`${(free / 1024).toFixed(1)} GB available`);
  });

  it("has the results of its recorded cases, their forces written 4 and 5 h ago, and says what it didn't record", async () => {
    const t = demoTransport({ ...answers(), "/cases": { items: [...RECORDED, "ahmed-25-fine"] } }, 0);
    const list = await api.resultsList(t);
    // newest first: the Ahmed bodies', 4 and 5 h ago, then its study's cases', the last one solved first
    expect(list.items.map((d) => d.case)).toEqual([RECORDED_RESULTS, "ahmed-25-medium", ...[...STUDY_CASES].reverse()]);
    expect(list.waiting).toEqual([]);
    const doc = await api.caseResults(t, RECORDED_RESULTS, { from: null, to: null });
    expect(doc).toMatchObject({ schemaVersion: "1.2", balanceGroup: "forcesTotal", transient: false, window: { from: 1600, to: 2000, how: "judge", n: 400 } });
    const hours = (Date.now() - Date.parse(doc.updated!)) / 3_600_000;
    expect(hours).toBeGreaterThan(3.99);
    expect(hours).toBeLessThan(4.01);
    // its coefficients are its forces over q, and over its forceCoeffs's own q Aref
    const g = doc.groups[0]!;
    expect(g).toMatchObject({ name: "forceCoeffs", total: true, patches: ["ahmedGroup"] });
    expect(g.CdA).toBeCloseTo(g.drag!.mean / doc.q!, 9);
    expect(g.Cd).toBeCloseTo(g.drag!.mean / (doc.q! * g.Aref!), 9);
    expect(g.LD).toBeCloseTo(g.vertical!.mean / g.drag!.mean, 9);
    await expect(api.caseResults(t, RECORDED_RESULTS, { from: 1000, to: null }))
      .rejects.toMatchObject({ code: "unavailable", message: DEMO_RESULTS_NOTE });
    await expect(api.caseResults(t, "ahmed-25-fine", { from: null, to: null }))
      .rejects.toMatchObject({ code: "unavailable", message: expect.stringContaining(
        `${RECORDED.join(", ")} and the study ${RECORDED_STUDY}'s cases only`) });
    await expect(api.caseResults(t, "nope", { from: null, to: null })).rejects.toMatchObject({ code: "not-found" });

    // its force history: each group's every 4th iteration, the total group first, whose window's mean is its results'
    const h = await api.forceHistory(t, RECORDED_RESULTS);
    expect(h).toMatchObject({ case: RECORDED_RESULTS, transient: false, vertical: "lift" });
    expect(h.groups.map((x) => [x.name, x.total, x.n, x.t.length, x.drag.length, x.vertical.length])).toEqual([
      ["forceCoeffs", true, 501, 501, 501, 501], ["forcesTotal", false, 501, 501, 501, 501],
    ]);
    const f = h.groups[0]!;
    expect([f.t[0], f.t[1], f.t.at(-1)]).toEqual([0, 4, 2000]);
    const inWindow = f.t.flatMap((x, i) => (x > 1600 ? [f.drag[i]!] : []));
    expect(inWindow).toHaveLength(100);
    expect(inWindow.reduce((s, v) => s + v, 0) / inWindow.length).toBeCloseTo(g.drag!.mean, 1);
    await expect(api.forceHistory(t, "ahmed-25-fine")).rejects.toMatchObject({ code: "unavailable" });
    await expect(api.forceHistory(t, "nope")).rejects.toMatchObject({ code: "not-found" });
    await expect(t.request("GET", "/results/nope/more")).rejects.toMatchObject({ code: "not-found" });

    // the medium mesh's, for the comparison: its forces written 5 h ago, its forcesTotal group the total one
    const medium = await api.caseResults(t, "ahmed-25-medium", { from: null, to: null });
    expect(medium).toMatchObject({ case: "ahmed-25-medium", cells: 835_565, window: { from: 1600, to: 2000, n: 400 } });
    expect((Date.now() - Date.parse(medium.updated!)) / 3_600_000).toBeCloseTo(5, 1);
    expect(medium.groups.map((x) => [x.name, x.total])).toEqual([["forcesTotal", true], ["forceCoeffs", false]]);
    const mh = await api.forceHistory(t, "ahmed-25-medium");
    expect(mh.groups.map((x) => [x.name, x.total, x.t.length, x.t.at(-1)])).toEqual([
      ["forcesTotal", true, 501, 2000], ["forceCoeffs", false, 501, 2000],
    ]);
  });

  it("has its study of the wheel and wing's ride height, finished 6 h ago, before the Ahmed bodies' runs, and its table", async () => {
    const t = demoTransport(undefined, 0);
    const values = [20, 30, 40, 60, 100];
    const list = await api.studies(t);
    expect(list.items.map((s) => [s.name, s.template, s.size, s.setting, s.values, s.settings, s.to, s.np, s.state]))
      .toEqual([[RECORDED_STUDY, "wheel-wing", "medium", "clearance", values, { speed: 15, aoa: 6, sink: 5 }, 2000, 6, "done"]]);
    const s = list.items[0]!;
    expect(s.points.map((p) => [p.case, p.value, p.state, p.iteration]))
      .toEqual(STUDY_CASES.map((c, i) => [c, values[i], "done", 2000]));
    // made and finished as far apart as the real one, finished 6 h before the demo is asked
    expect((Date.now() - Date.parse(s.finished!)) / 3_600_000).toBeCloseTo(6, 2);
    const rec = study.study;
    expect(rec.finished).toBe(STUDY_FINISHED);
    expect(Date.parse(s.finished!) - Date.parse(s.created)).toBe(Date.parse(rec.finished!) - Date.parse(rec.created));
    expect(Date.parse(s.started!)).toBeGreaterThanOrEqual(Date.parse(s.created));

    // in full: each case's forces over its judge's window, its ClA its downforce over its own q, and each group's peak
    const doc = await api.study(t, RECORDED_STUDY);
    expect([doc.created, doc.finished]).toEqual([s.created, s.finished]);
    expect(doc.points.map((p) => [p.case, p.forces?.window, p.forces?.vertical, p.forces?.groups.map((g) => g.name)]))
      .toEqual(STUDY_CASES.map((c) => [c, { from: 1600, to: 2000, how: "judge", n: 400 }, "downforce",
        ["forcesTotal", "forcesWheel", "forcesWing"]]));
    for (const p of doc.points) {
      for (const g of p.forces!.groups) expect(g.ClA!.mean).toBeCloseTo(g.vertical!.mean / p.forces!.q!, 9);
    }
    expect(doc.peaks.map((p) => p.group)).toEqual(["forcesTotal", "forcesWheel", "forcesWing"]);

    // its table for a lap simulation: a row per case, in the order of its values
    const table = await (await api.studyTable(t, RECORDED_STUDY)).text();
    expect(table.trim().split("\n").map((r) => [r.split(",")[0], r.split(",").at(-1)]))
      .toEqual([["clearance_mm", "case"], ...STUDY_CASES.map((c, i) => [String(values[i]), c])]);

    await expect(api.study(t, "rh")).rejects.toMatchObject({ code: "not-found", message: "no study rh" });
    await expect(api.studyTable(t, "rh")).rejects.toMatchObject({ code: "not-found", message: "no study rh" });
  });

  it("has its study's cases as its own: their runs and pages, results, force histories, judges, walls and domains", async () => {
    // One moment for the whole test: each answer moves the study's times from the clock, to the second
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    onTestFinished(() => { vi.useRealTimers(); });
    const t = demoTransport(undefined, 0);
    const refused = (p: Promise<unknown>, code: string, message: string) => expect(p).rejects.toMatchObject({ code, message });
    // listed with its other cases, as the study's engine listed them: made from the wheel and front wing template
    const cases = await api.cases(t);
    expect(cases.items).toEqual([...recorded.answers["/cases"].items, ...STUDY_CASES]);
    const values = [20, 30, 40, 60, 100];
    for (const [i, c] of STUDY_CASES.entries()) {
      expect(cases.made?.[c]).toEqual({ template: "wheel-wing", settings: { speed: 15, aoa: 6, clearance: values[i], sink: 5 } });
      expect(cases.cells?.[c]).toBe(studyListed.cells[c]);
      expect(cases.axles?.[c]).toBeUndefined();          // none set, so their results give no aero balance
    }

    // each one's run, solved one after another, the last ending as the study did
    const doc = await api.study(t, RECORDED_STUDY);
    const runs = (await api.runs(t)).items.filter((r) => isStudyCase(r.name));
    expect(runs.map((r) => [r.name, r.state, r.written, r.nProcs, r.stretches, r.times])).toEqual(
      [...STUDY_CASES].reverse().map((c) => [c, "done", 2000, 6, [{ from: 0, to: 2000 }], [1500, 2000]]));
    expect(runs[0]!.finished).toBe(doc.finished);
    for (const [i, r] of runs.slice(1).entries()) expect(Date.parse(r.finished!)).toBeLessThanOrEqual(Date.parse(runs[i]!.started!));

    for (const c of STUDY_CASES) {
      const run = runs.find((r) => r.name === c)!;
      expect(await api.run(t, c)).toMatchObject({ name: c, links: { self: `/api/v1/runs/${c}`, judge: `/api/v1/judge?case=${c}` } });
      // its page: its residuals and its three force groups every 4th iteration, the forces its history's
      const live = await api.runLive(t, c);
      expect(live.run).toEqual(run);
      expect(live.stages).toEqual([{ name: "First solve", from: 0, to: 2000 }]);
      expect(live.residuals.rows!.map((r) => r[0])).toEqual(Array.from({ length: 501 }, (_, i) => 4 * i));
      // At 100 mm the whole model lifts a little, so that case's own forces are lift (its study gives them as
      // downforce, as most of its cases do: study.one_way)
      const vertical = c === "ride-height-5" ? "lift" : "downforce";
      expect(live.forceInfo).toMatchObject({ total: "forcesTotal", groups: ["forcesTotal", "forcesWheel", "forcesWing"],
                                             vertical });
      const h = await api.forceHistory(t, c);
      expect([h.case, h.transient, h.vertical]).toEqual([c, false, vertical]);
      const forces = live.forces as Record<string, number[][]>;
      expect(h.groups.map((g) => [g.name, g.total, g.n, g.t.length, g.front])).toEqual([
        ["forcesTotal", true, 501, 501, null], ["forcesWheel", false, 501, 501, null], ["forcesWing", false, 501, 501, null],
      ]);
      for (const g of h.groups) expect(forces[g.name]).toEqual(g.t.map((x, i) => [x, g.drag[i], g.vertical[i]]));

      // its results over its judge's window, its forces last written as its run ended; the study's numbers are theirs
      const res = await api.caseResults(t, c, { from: null, to: null });
      expect(res).toMatchObject({ case: c, window: { from: 1600, to: 2000, how: "judge", n: 400 }, axles: null, balanceGroup: null });
      const written = Date.parse(run.finished!) - Date.parse(res.updated!);
      expect(written).toBeGreaterThanOrEqual(0);
      expect(written).toBeLessThan(10_000);
      const point = doc.points.find((p) => p.case === c)!;
      expect(point.forces!.groups.map((g) => g.drag!.mean)).toEqual(res.groups.map((g) => g.drag!.mean));
      const total = h.groups[0]!;
      const inWindow = total.t.flatMap((x, i) => (x > 1600 ? [total.drag[i]!] : []));
      expect(inWindow.reduce((sum, v) => sum + v, 0) / inWindow.length).toBeCloseTo(res.groups[0]!.drag!.mean, 1);
      await refused(api.caseResults(t, c, { from: 1000, to: null }), "unavailable", DEMO_RESULTS_NOTE);

      // its judge; its walls, meshed once its run had started (the study makes each case as it comes to it); its box
      expect(await api.caseJudge(t, c)).toMatchObject({ transient: false, window: 200, group: "forcesTotal" });
      const w = await api.walls(t, c);
      expect([w.case, w.state, w.patches.map((p) => p.name)]).toEqual([c, "added", ["model_wing", "model_wheel"]]);
      expect(Date.parse(w.updated!)).toBeGreaterThan(Date.parse(run.started!));
      expect(Date.parse(w.updated!)).toBeLessThan(Date.parse(run.finished!));
      const d = await api.domain(t, c);
      expect([d.case, d.template, d.half, d.blockage]).toEqual([c, "wheel-wing", false, 2.94]);

      // what the engine refuses of it, it refuses the same way: no yplus or parts job was run on it, and it isn't
      // an Ahmed body for the accuracy check
      await refused(api.yplus(t, c), "not-found", `no y+ of ${c}: a yplus job works it out`);
      await refused(api.parts(t, c), "not-found", `no forces per part of ${c}: a parts job works them out`);
      await refused(api.runValidation(t, c), "unsupported", `${c} isn't made from the Ahmed body template: the accuracy `
        + "check has only that template's runs to compare with");
      await refused(api.stopRun(t, c), "not-ready", `${c} isn't solving now`);
      await refused(api.transientPlan(t, c), "not-found", `no transient plan of ${c}: a tplan job makes one`);
    }
  });

  it("lists its study's cases with its others, as the study's engine listed them, and leaves an answer that has one alone", () => {
    expect(withStudyCases({ "/cases": { items: ["ahmed-25-coarse", "zz"], cells: { "ahmed-25-coarse": 1 }, made: {} } })["/cases"])
      .toEqual({ items: ["ahmed-25-coarse", ...STUDY_CASES, "zz"], cells: { "ahmed-25-coarse": 1, ...studyListed.cells },
                 made: studyListed.made });
    const told = { "/cases": { items: ["ride-height-1"] } };
    expect(withStudyCases(told)).toBe(told);
    const none = { "/jobs": { items: [] } };
    expect(withStudyCases(none)).toBe(none);
  });

  it("has the solves of its recorded cases, ended when their forces were last written, and their pages", async () => {
    const t = demoTransport(undefined, 0);
    const list = await api.runs(t);
    // newest first: the Ahmed bodies', then its study's cases' (in their own test)
    expect(list.items.map((r) => [r.name, r.state, r.step, r.written, r.nProcs, r.stretches, r.transient, r.times])).toEqual([
      ["ahmed-25-coarse", "done", "done", 2000, 6, [{ from: 0, to: 2000 }], null, [1500, 2000]],
      ["ahmed-25-medium", "done", "done", 2000, 6, [{ from: 0, to: 2000 }], null, [2000]],
      ...[...STUDY_CASES].reverse().map((c) => [c, "done", "done", 2000, 6, [{ from: 0, to: 2000 }], null, [1500, 2000]]),
    ]);
    // Each ended when its forces were last written, 4 and 5 h ago, after as long as it took: 14 and 33 minutes.
    const [coarse, medium] = list.items;
    const ago = (t: string | null | undefined) => (Date.now() - Date.parse(t!)) / 3_600_000;
    expect(ago(coarse!.finished)).toBeCloseTo(4, 2);
    expect(ago(medium!.finished)).toBeCloseTo(5, 2);
    expect((Date.parse(coarse!.finished!) - Date.parse(coarse!.started!)) / 1000).toBe(14 * 60 + 9);
    expect((Date.parse(medium!.finished!) - Date.parse(medium!.started!)) / 1000).toBe(33 * 60 + 12);
    expect(coarse!.updated).toBe(coarse!.finished);
    // Its cases are the ones Mesh Doctor made, from the Ahmed body template (and its study's, from the wheel and wing's).
    expect((await api.cases(t)).made).toEqual({
      "ahmed-25-coarse": { template: "ahmed-body" }, "ahmed-25-medium": { template: "ahmed-body" }, ...studyListed.made,
    });

    // One run, with its links as the engine gives them
    expect(await api.run(t, "ahmed-25-medium")).toMatchObject({
      name: "ahmed-25-medium", state: "done",
      links: { self: "/api/v1/runs/ahmed-25-medium", stop: "/api/v1/runs/ahmed-25-medium/stop", judge: "/api/v1/judge?case=ahmed-25-medium" },
    });
    // Its page: its stretch, the solver's end, its residuals and forces every 4th iteration, and the live judge
    const live = await api.runLive(t, "ahmed-25-coarse");
    expect(live.run).toMatchObject({ name: "ahmed-25-coarse", state: "done", written: 2000 });
    expect(live.stages).toEqual([{ name: "First solve", from: 0, to: 2000 }]);
    expect(live.solver).toMatchObject({ state: "done", log: "log.foamRun", iteration: 2000, end: 2000 });
    expect(live.residuals.cols).toEqual(["Time", "p", "Ux", "Uy", "Uz", "k", "omega"]);
    expect(live.residuals.rows!.map((r) => r[0])).toEqual(Array.from({ length: 501 }, (_, i) => 4 * i));
    const forces = live.forces as Record<string, number[][]>;
    expect(Object.entries(forces).map(([g, s]) => [g, s.length, s[1]![0], s.at(-1)![0]])).toEqual([
      ["forceCoeffs", 501, 4, 2000], ["forcesTotal", 501, 4, 2000],
    ]);
    expect(live.forceInfo).toMatchObject({ total: "forceCoeffs", vertical: "lift", flow: "-x", up: "z" });
    expect(live.judge).toMatchObject({ verdict: "not converged: plateau / oscillation", level: "err" });
    expect(Math.abs(live.now * 1000 - Date.now())).toBeLessThan(5_000);
    expect((await api.runLive(t, "ahmed-25-medium")).forceInfo).toMatchObject({ total: "forcesTotal" });

    // The engine's judge on the whole run, how it compares with the accuracy check's run of the same mesh (which it
    // is), and the coarse run's transient plan, from its 6 processes' result
    const judge = await api.caseJudge(t, "ahmed-25-coarse");
    expect(judge).toMatchObject({ transient: false, window: 200, group: "forceCoeffs" });
    expect(await api.runValidation(t, "ahmed-25-coarse")).toMatchObject({
      size: "coarse", cells: 478_901, iterations: 2000, window: 500, cd: 0.2986, published: { cd: 0.299 }, matches: true,
    });
    expect(await api.runValidation(t, "ahmed-25-medium")).toMatchObject({ size: "medium", cells: 835_565, cd: 0.2802, matches: true });
    expect(await api.transientPlan(t, "ahmed-25-coarse")).toMatchObject({
      case: "ahmed-25-coarse", time: "2000", processors: 6, decomposed: true, cells: 478_901, cellSet: { cells: 100, whole: true },
    });

    // Refusals as the engine words them; another case's judge, or another window, need your own engine
    const refused = (p: Promise<unknown>, code: string, message: string) => expect(p).rejects.toMatchObject({ code, message });
    await refused(api.transientPlan(t, "ahmed-25-medium"), "not-found", "no transient plan of ahmed-25-medium: a tplan job makes one");
    await refused(api.run(t, "nope"), "not-found", "no run nope");
    await refused(api.runLive(t, "nope"), "not-found", "no run nope");
    await refused(api.runValidation(t, "nope"), "not-found", "no run nope");
    await refused(api.stopRun(t, "ahmed-25-coarse"), "not-ready", "ahmed-25-coarse isn't solving now");
    await refused(api.stopRun(t, "nope"), "not-found", "no run nope");
    await refused(api.caseJudge(t, "pitzDaily"), "unavailable", DEMO_CASE_JUDGE_NOTE);
    await refused(api.caseJudge(t, "nope"), "not-found", "no case nope in the cases folder");
    await refused(t.request("GET", "/judge?case=ahmed-25-coarse&window=300"), "unavailable", DEMO_CASE_JUDGE_NOTE);
    await refused(t.request("GET", "/judge"), "bad-request", "missing query parameter case");
    await expect(t.request("GET", "/runs/ahmed-25-coarse/more")).rejects.toMatchObject({ code: "not-found" });
  });

  it("lists the cases it has runs of as made from the Ahmed body template, and leaves an answer that says alone", () => {
    expect(withMadeCases({ "/cases": { items: ["ahmed-25-coarse", "wing"] } })["/cases"])
      .toEqual({ items: ["ahmed-25-coarse", "wing"], made: { "ahmed-25-coarse": { template: "ahmed-body" } } });
    const told = { "/cases": { items: ["ahmed-25-coarse"], made: {} } };
    expect(withMadeCases(told)).toBe(told);
    const none = { "/jobs": { items: [] } };
    expect(withMadeCases(none)).toBe(none);
  });

  it("lists the axles of the cases it has results of, and leaves an answer that says alone", () => {
    expect(withAxles({ "/cases": { items: ["ahmed-25-coarse", "wing"] } })["/cases"])
      .toEqual({ items: ["ahmed-25-coarse", "wing"], axles: { "ahmed-25-coarse": DEMO_AXLES } });
    const told = { "/cases": { items: ["ahmed-25-coarse"], axles: {} } };
    expect(withAxles(told)).toBe(told);
    const none = { "/jobs": { items: [] } };
    expect(withAxles(none)).toBe(none);
  });

  it("compares the coarse and medium meshes, as a mesh study or two designs, and its finished A/B test's two runs", async () => {
    const t = demoTransport({ ...answers(), "/cases": { items: [...RECORDED, "ahmed-25-fine"] } }, 0);
    const ask = (q: Partial<CompareAsk>) =>
      api.compare(t, { a: null, b: null, abtest: null, mesh: false, from: null, to: null, ...q });
    const [coarse, medium] = RECORDED;
    const mesh = await ask({ a: coarse, b: medium, mesh: true });
    expect(mesh).toMatchObject({ kind: "mesh", a: { case: coarse, cells: 478_901 }, b: { case: medium, cells: 835_565 },
                                 window: { from: 1600, to: 2000, how: "judges" }, vertical: "lift", warnings: [] });
    // each force group paired with the other's by name, the total ones first
    expect(mesh.groups.map((g) => [g.name, g.nameB, g.total])).toEqual([
      ["forceCoeffs", "forceCoeffs", true], ["forcesTotal", "forcesTotal", false],
    ]);
    const drag = mesh.groups[0]!.drag!;
    expect(drag.diff).toBeCloseTo(drag.b - drag.a, 9);
    expect([drag.real, drag.meshOk]).toEqual([true, false]);
    const design = await ask({ a: coarse, b: medium });
    expect(design.kind).toBe("design");
    expect(design.warnings[0]).toMatch(/^Their meshes differ by 74\.5 % in cells \(478,901 and 835,565\) and are made differently, in their background cells: /);
    // API 1.35: both ran at 40 m/s in the same air, so they are compared in N; and how they are meshed, by setting
    expect([design.basis, design.a.Uinf, design.a.rho, design.a.q, design.b.q]).toEqual(["forces", 40, 1.205, 964, 964]);
    const cells = { kind: "cells", what: "Background cells", a: "104 x 12 x 12, each 0.125 m", b: "130 x 15 x 15, each 0.1 m" };
    for (const c of [mesh, design]) {
      expect(c.meshing?.differ).toEqual([cells]);
      expect(c.meshing?.same).toEqual(["the domain", "the surfaces' levels", "the refinement regions' levels",
                                       "the feature edges' levels", "the cells between levels", "the layers"]);
    }
    expect(mesh.warnings).toEqual([]);                  // a mesh study changes only the cells, as this one does
    const ab = await ask({ abtest: RECORDED_COMPARE_AB });
    expect(ab).toMatchObject({ kind: "abtest", a: { case: `${RECORDED_COMPARE_AB} (original mesh)`, made: null },
                               b: { case: `${RECORDED_COMPARE_AB} (repaired mesh)` } });
    expect(ab.groups.every((g) => g.drag?.diff === 0 && g.drag.real === false)).toBe(true);
    expect([ab.basis, ab.meshing]).toEqual(["forces", null]);    // one mesh, repaired: nothing to compare in how

    // the rest isn't in the demo, and what the engine refuses it refuses the same way
    const refused = (q: Partial<CompareAsk>, code: string, message?: string) =>
      expect(ask(q)).rejects.toMatchObject(message == null ? { code } : { code, message });
    await refused({ a: medium, b: coarse }, "unavailable", DEMO_COMPARE_NOTE);
    await refused({ a: coarse, b: "ahmed-25-fine" }, "unavailable", DEMO_COMPARE_NOTE);
    await refused({ a: coarse, b: medium, from: 1000 }, "unavailable", DEMO_COMPARE_NOTE);
    await refused({ abtest: RECORDED_COMPARE_AB, to: 100 }, "unavailable", DEMO_COMPARE_NOTE);
    await refused({ abtest: "ahmed25-medium-fix" }, "unavailable", DEMO_COMPARE_NOTE);
    await refused({ abtest: "nope" }, "not-found", "no A/B test nope with both its runs");
    await refused({ a: coarse, b: "nope" }, "not-found", "no case nope in the cases folder");
    await refused({ a: coarse, b: coarse }, "bad-request", "pick two different cases to compare");
    await refused({ a: coarse }, "bad-request");
    await expect(t.request("GET", `/compare?abtest=${RECORDED_COMPARE_AB}&a=${coarse}`))
      .rejects.toMatchObject({ code: "bad-request" });
  });

  it("has its finished A/B test's two runs' forces, named as compared, and refuses as the engine does", async () => {
    const t = demoTransport(answers(), 0);
    const base = await api.abtestForces(t, RECORDED_COMPARE_AB, "base");
    const fixed = await api.abtestForces(t, RECORDED_COMPARE_AB, "fixed");
    expect([base.case, fixed.case]).toEqual([compared.abtest.a.case, compared.abtest.b.case]);
    // every iteration of its 201 (and the one before), each group the comparison has, the total one first
    for (const run of [base, fixed]) {
      expect([run.transient, run.vertical]).toEqual([false, "lift"]);
      expect(run.groups.map((g) => [g.name, g.total, g.n, g.t.length, g.drag.length, g.t.at(-1)])).toEqual([
        ["forcesTotal", true, 202, 202, 202, 201], ["forceCoeffs", false, 202, 202, 202, 201],
      ]);
    }
    expect(compared.abtest.groups.map((g) => g.name)).toEqual(base.groups.map((g) => g.name));
    // the same forces on both meshes, as the comparison says
    expect(fixed.groups[0]!.drag.at(-1)).toBe(base.groups[0]!.drag.at(-1));
    const refused = (path: string, code: string, message: string) =>
      expect(t.request("GET", path)).rejects.toMatchObject({ code, message });
    await refused(`/abtests/${RECORDED_COMPARE_AB}/forces`, "bad-request", "missing query parameter side");
    await refused(`/abtests/${RECORDED_COMPARE_AB}/forces?side=both`, "bad-request", "side: 'both' not one of ['base', 'fixed']");
    await refused("/abtests/nope/forces?side=base", "not-found", "no base run in A/B test nope");
    await refused("/abtests/ahmed25-medium-fix/forces?side=fixed", "unavailable", DEMO_AB_FORCES_NOTE);
  });

  it("has its cases' wall layers, each meshed before its run, and refuses a case it doesn't have", async () => {
    // One moment for the whole test: the runs and the wall layers each move the demo's times from the clock, to the
    // second, and a second that turns between the two would part them by a second less
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    onTestFinished(() => { vi.useRealTimers(); });
    const t = demoTransport(undefined, 0);
    const live = (await api.runs(t)).items;
    for (const name of ["ahmed-25-coarse", "ahmed-25-medium"]) {
      const doc = await api.walls(t, name);
      expect([doc.case, doc.state, doc.log]).toEqual([name, "added", "log.snappyHexMesh"]);
      expect(doc.patches.map((p) => [p.name, p.asked, p.state])).toEqual([["ground", 3, "full"], ["ahmed", 5, "full"]]);
      // meshed just before its run started, as the coarse one's log says
      const started = live.find((r) => r.name === name)!.started!;
      expect(Date.parse(started) - Date.parse(doc.updated!)).toBe(MESHED_BEFORE_RUN_MS);
    }
    // a case with no run: when the recording puts it, moved as the coarse run's times are
    const coarse = live.find((r) => r.name === "ahmed-25-coarse")!.started!;
    const recordedCoarse = runs.items.find((r) => r.name === "ahmed-25-coarse")!.started!;
    const fine = await api.walls(t, "ahmed-25-fine");
    expect(Date.parse(fine.updated!) - Date.parse(coarse))
      .toBe(Date.parse(walls["ahmed-25-fine"].updated) - Date.parse(recordedCoarse));
    expect(fine.patches.map((p) => p.percent)).toEqual([99, 96.2]);
    // pitzDaily's mesh is blockMesh's alone: no log to read
    const pitz = await api.walls(t, "pitzDaily");
    expect([pitz.state, pitz.log, pitz.updated, pitz.patches]).toEqual(["no-log", null, null, []]);
    expect(pitz.note).toMatch(/^No log\.snappyHexMesh in this case: the wall layers are read from the table at the end of /);
    await expect(api.walls(t, "wing")).rejects.toMatchObject({ code: "not-found", message: "no case wing in the cases folder" });
    // every case has its walls: its study's cases' as recorded from the study (in their own test)
    expect([...Object.keys(walls), ...STUDY_CASES].sort()).toEqual((await api.cases(t)).items.slice().sort());
  });

  it("has its cases' domain checks, each Ahmed body's blockage over the usual, and refuses a case it doesn't have", async () => {
    const t = demoTransport(undefined, 0);
    for (const name of ["ahmed-25-coarse", "ahmed-25-medium", "ahmed-25-fine", "ahmed-35-medium"]) {
      const doc = await api.domain(t, name);
      // the validation's half model in the same box, the ground moving with the air
      expect([doc.case, doc.half, doc.blockage, doc.model?.surfaces.map((s) => s.file), doc.model?.length])
        .toEqual([name, true, 2.49, ["ahmed.stl"], 1.044]);
      expect(doc.room).toEqual({ ahead: 3.83, behind: 7.62, beside: 1.25, above: 1.11, clearance: 0.05 });
      expect([doc.ground?.motion, doc.ground?.withAir, doc.wheels, doc.up?.from]).toEqual(["moving", true, [], "ground"]);
      expect(doc.warnings).toHaveLength(1);
      expect(doc.warnings[0]).toMatch(/^The model blocks 2\.49 % of the domain's cross-section: the usual limit is 1\.5 %\./);
    }
    // the medium mesh's checkMesh log is older than its blockMeshDict, so its box is that dictionary's
    expect((await api.domain(t, "ahmed-25-medium")).domain?.from).toBe("blockMeshDict");
    // pitzDaily is 2D: its box isn't checked
    const pitz = await api.domain(t, "pitzDaily");
    expect([pitz.domain, pitz.model, pitz.room, pitz.blockage, pitz.warnings]).toEqual([null, null, null, null, []]);
    expect(pitz.notes).toEqual(["A 2D or axisymmetric case (an empty or wedge patch): its box isn't checked here."]);
    await expect(api.domain(t, "wing")).rejects.toMatchObject({ code: "not-found", message: "no case wing in the cases folder" });
    expect([...Object.keys(domain), ...STUDY_CASES].sort()).toEqual((await api.cases(t)).items.slice().sort());
  });

  it("ships no paths from the recording machine", () => {
    expect(JSON.stringify(clusters)).not.toMatch(/\/home\/|\/mnt\/|\/tmp\/|[A-Z]:\\\\|Users[\\/]/);
    expect(JSON.stringify(results)).not.toMatch(/\/home\/|\/mnt\/|\/tmp\/|[A-Z]:\\\\|Users[\\/]/);
    expect(JSON.stringify(forces)).not.toMatch(/\/home\/|\/mnt\/|\/tmp\/|[A-Z]:\\\\|Users[\\/]/);
    for (const doc of [resultsMedium, forcesMedium, compared, forcesAb, runs, runCoarse, runMedium, walls, domain, study,
      studyListed, studyAnswers, studyCase1, studyCase2, studyCase3, studyCase4, studyCase5]) {
      expect(JSON.stringify(doc)).not.toMatch(/\/home\/|\/mnt\/|\/tmp\/|[A-Z]:\\\\|Users[\\/]/);
    }
    const text = JSON.stringify(recorded);
    expect(text).not.toMatch(/\/home\/|\/mnt\/|\/tmp\/|[A-Z]:\\\\|Users[\\/]/);
  });
});
