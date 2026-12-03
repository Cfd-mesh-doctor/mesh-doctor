// SPDX-License-Identifier: GPL-3.0-or-later
// The demo's study's five cases (studies.ts) as its own, as the Ahmed bodies are: recorded through the engine's own
// code from the five cases the study made and solved, with no folder paths. study-cases.json has them as GET /cases
// lists them (each one's size, and the template and settings it was made with); study-answers.json each one's run
// as GET /runs lists it, its results over its judge's window (GET /results/{case}), its wall layers (GET
// /walls/{case}), its domain check (GET /domain/{case}) and its judge (GET /judge?case=); study/<case>.json its force
// history (GET /results/{case}/forces) and its run's page (GET /runs/{name}/live), each every 4th iteration to 4
// figures, as the Ahmed bodies' are, the page's forces the history's own. No yplus or parts job was run on them, so
// they have no y+ or forces per part, as the engine says. Their times move with the study's (studyShift): its cases
// were meshed and solved one after another, the last finishing when the study did.
import { EngineError } from "@/engine/errors";
import type { CaseJudge, CaseList, CaseResults, Domain, ForceHistory, Run, RunLive, Walls } from "@/engine/types";
import { toMillis } from "@/lib/format";
import listed from "./study-cases.json";
import { STUDY_CASES, studyShift } from "./studies";

type StudyCase = (typeof STUDY_CASES)[number];

/** The study's cases as GET /cases listed them: their names, sizes, and the template and settings each was made with. */
export const STUDY_CASES_LISTED = listed as Required<Pick<CaseList, "items" | "cells" | "made">>;

interface Recorded {
  runs: Run[];
  results: Record<StudyCase, CaseResults>;
  walls: Record<StudyCase, Walls>;
  domain: Record<StudyCase, Domain>;
  judge: Record<StudyCase, CaseJudge>;
}
const recording = async () => (await import("./study-answers.json")).default as unknown as Recorded;

/** A run's page without the run, its forces and the time it is asked, which the demo adds. */
type Page = Omit<RunLive, "run" | "now" | "forces">;
const HISTORIES: Record<StudyCase, () => Promise<{ default: unknown }>> = {
  "ride-height-1": () => import("./study/ride-height-1.json"),
  "ride-height-2": () => import("./study/ride-height-2.json"),
  "ride-height-3": () => import("./study/ride-height-3.json"),
  "ride-height-4": () => import("./study/ride-height-4.json"),
  "ride-height-5": () => import("./study/ride-height-5.json"),
};
const history = async (name: StudyCase) =>
  structuredClone((await HISTORIES[name]()).default) as { forces: ForceHistory; page: Page };

/** Is `name` one of the study's cases? */
export const isStudyCase = (name: string): name is StudyCase => (STUDY_CASES as readonly string[]).includes(name);

/** A time of the recording (UTC, to the second) moved by `by` ms. */
const moved = (t: string, by: number) => new Date(toMillis(t) + by).toISOString().replace(/\.\d{3}Z$/, "Z");

/** The study's cases' runs, newest first, as GET /runs lists them, with their times moved. */
export async function studyRuns(now = Date.now()): Promise<Run[]> {
  const by = studyShift(now);
  return structuredClone((await recording()).runs).map((r) => ({
    ...r,
    started: r.started && moved(r.started, by),
    updated: r.updated && moved(r.updated, by),
    finished: r.finished && moved(r.finished, by),
  }));
}

/** A study case's results over its judge's window, with when its forces were last written moved. */
export async function studyResults(name: StudyCase, now = Date.now()): Promise<CaseResults> {
  const doc = structuredClone((await recording()).results[name]);
  if (doc.updated) doc.updated = moved(doc.updated, studyShift(now));
  return doc;
}

/** A study case's force history for its charts: every 4th iteration's forces, so none thinned. */
export async function studyForces(name: StudyCase): Promise<ForceHistory> {
  return (await history(name)).forces;
}

/** A study case's run's page (GET /runs/{name}/live) as recorded, its forces its history's, with `run` (the run as GET
 *  /runs gives it now) and the time it is asked (in s, as the engine's clock gives it). */
export async function studyRunPage(name: StudyCase, run: Run, now = Date.now()): Promise<RunLive> {
  const { forces, page } = await history(name);
  const rows = Object.fromEntries(forces.groups.map((g) => [g.name, g.t.map((t, i) => [t, g.drag[i]!, g.vertical[i]!])]));
  return { ...page, forces: rows, run, now: now / 1000 } as RunLive;
}

/** A study case's wall layers, with when its snappyHexMesh log was written moved. */
export async function studyWalls(name: StudyCase, now = Date.now()): Promise<Walls> {
  const doc = structuredClone((await recording()).walls[name]);
  if (doc.updated) doc.updated = moved(doc.updated, studyShift(now));
  return doc;
}

/** A study case's domain check. */
export async function studyDomain(name: StudyCase): Promise<Domain> {
  return structuredClone((await recording()).domain[name]);
}

/** A study case's judge, over its own window. */
export async function studyJudge(name: StudyCase): Promise<CaseJudge> {
  return structuredClone((await recording()).judge[name]);
}

/** The engine's words for an accuracy check of a run not made from the Ahmed body template. */
export const notAhmed = (name: string) => new EngineError("unsupported", `${name} isn't made from the Ahmed body `
  + "template: the accuracy check has only that template's runs to compare with", 422);
