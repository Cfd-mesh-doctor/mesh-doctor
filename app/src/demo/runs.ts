// SPDX-License-Identifier: GPL-3.0-or-later
// The demo's runs (GET /runs, API 1.6), which the recording's engine predates: the solves of the two cases it has the
// results of (results.ts), the coarse and medium 25° Ahmed bodies. They are the accuracy check's solves of the Ahmed
// body template (docs/validation.md): each meshed by the template's Allmesh, split onto 6 processes and solved to
// 2,000 iterations, as New case makes a case and a solve job solves it, so the demo lists both cases as made from the
// template (GET /cases' `made`, transport.ts). Recorded through the engine's own API from a copy of those cases, with
// the marker a case job leaves and the status a solve job leaves written by the engine's own code at the times their
// logs give, and no folder paths: runs.json has the runs as GET /runs lists them, each one's judge (GET /judge?case=)
// and its comparison with the accuracy check (GET /runs/{name}/validation), and the coarse run's transient plan (GET
// /tplans/{name}), made from its 6 processes' result as a tplan job makes it; run-coarse.json and run-medium.json
// have each run's page (GET /runs/{name}/live), its residuals and forces every 4th iteration, to 4 figures. Each run
// ended when its forces were last written (results.ts' forcesWritten), a few hours before the demo is asked, after
// as long as it took: 14 minutes for the coarse mesh, 33 for the medium one. With them, the runs of the demo's study's
// five cases, each as recorded (studyCases.ts): their pages, their judges, and the engine's refusal of an accuracy
// check of a case not made from the Ahmed body template.
import { EngineError } from "@/engine/errors";
import type { CaseJudge, Run, RunDetail, RunList, RunLive, RunValidation, TransientPlan } from "@/engine/types";
import { toMillis } from "@/lib/format";
import { RECORDED, forcesWritten } from "./results";
import { isStudyCase, notAhmed, studyJudge, studyRunPage, studyRuns } from "./studyCases";

type Name = (typeof RECORDED)[number];
interface Recorded {
  items: Run[];
  validation: Record<Name, RunValidation>;
  judge: Record<Name, CaseJudge>;
  tplan: Partial<Record<Name, TransientPlan>>;
}
const recording = async () => (await import("./runs.json")).default as unknown as Recorded;
/** Each run's page, without the run and the time it is asked, which the demo adds. */
const PAGES: Record<Name, () => Promise<{ default: unknown }>> = {
  "ahmed-25-coarse": () => import("./run-coarse.json"),
  "ahmed-25-medium": () => import("./run-medium.json"),
};
const isRun = (name: string): name is Name => (RECORDED as readonly string[]).includes(name);

/** The template the demo's runs' cases are made from, as GET /cases' `made` names it. */
export const DEMO_RUNS_TEMPLATE = "ahmed-body";

export const DEMO_CASE_JUDGE_NOTE = "The demo recorded the judge of its runs' cases only, each over its own window: "
  + "connect your own engine to judge another case, or over another window.";

/** As the engine says it. */
const noRun = (name: string) => new EngineError("not-found", `no run ${name}`, 404);
const utc = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** A recorded run with its times moved: it ended when its forces were last written, a few hours before `now`, after
 *  as long as it took. */
function moved(run: Run, now: number): Run {
  const by = toMillis(forcesWritten(run.name as Name, now)) - toMillis(run.finished);
  const at = (t: string | null) => (t == null ? t : utc(toMillis(t) + by));
  return { ...run, started: at(run.started), updated: at(run.updated), finished: at(run.finished) };
}

/** The demo's runs, newest first (by when each was last updated), as GET /runs lists them: the Ahmed bodies' and its
 *  study's cases'. */
export async function demoRuns(now = Date.now()): Promise<RunList> {
  const items = [...structuredClone((await recording()).items).map((r) => moved(r, now)), ...await studyRuns(now)];
  return { items: items.sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? "")) };
}

/** GET /runs/{name}: the run with its links, as the engine gives them; not-found as the engine words it. */
export async function demoRun(name: string, now = Date.now()): Promise<RunDetail> {
  const run = (await demoRuns(now)).items.find((r) => r.name === name);
  if (!run) throw noRun(name);
  const me = `/api/v1/runs/${name}`;
  return { ...run, links: { self: me, stop: `${me}/stop`, judge: `/api/v1/judge?case=${name}` } };
}

/** GET /runs/{name}/live: the run's page as recorded, with the run and the time it is asked (in s, as the engine's
 *  clock gives it). */
export async function demoRunLive(name: string, now = Date.now()): Promise<RunLive> {
  const run = (await demoRuns(now)).items.find((r) => r.name === name);
  if (!run) throw noRun(name);
  if (isStudyCase(name)) return studyRunPage(name, run, now);
  const page = structuredClone((await PAGES[name as Name]()).default) as Omit<RunLive, "run" | "now">;
  return { ...page, run, now: now / 1000 };
}

/** GET /runs/{name}/validation: how an Ahmed body's run compares with the wind tunnel and with the accuracy check's run
 *  of the same mesh, which it is: the same drag, give or take its rounding. A study case's isn't made from that
 *  template, as the engine says. */
export async function demoRunValidation(name: string): Promise<RunValidation> {
  if (isStudyCase(name)) throw notAhmed(name);
  if (!isRun(name)) throw noRun(name);
  return structuredClone((await recording()).validation[name]);
}

/** POST /runs/{name}/stop: the demo's runs have ended, and the engine says so. */
export function demoStopRun(name: string): never {
  if (!isRun(name) && !isStudyCase(name)) throw noRun(name);
  throw new EngineError("not-ready", `${name} isn't solving now`, 409);
}

/** GET /tplans/{name}: the coarse run's plan; any other case has none, as the engine says. */
export async function demoTransientPlan(name: string): Promise<TransientPlan> {
  const plan = isRun(name) ? (await recording()).tplan[name] : undefined;
  if (!plan) throw new EngineError("not-found", `no transient plan of ${name}: a tplan job makes one`, 404);
  return structuredClone(plan);
}

/** GET /judge?case=: a recorded run's judge over its own window (an Ahmed body's, or a study case's); refusals as the
 *  engine words them, and another of the demo's cases (named in `cases`), or another window, need your own engine. */
export async function demoCaseJudge(query: URLSearchParams, cases: readonly string[]): Promise<CaseJudge> {
  const name = query.get("case");
  if (name == null) throw new EngineError("bad-request", "missing query parameter case", 400);
  if (!cases.includes(name)) throw new EngineError("not-found", `no case ${name} in the cases folder`, 404);
  if (!(isRun(name) || isStudyCase(name)) || ["window", "avgFrom", "log"].some((k) => query.has(k))) {
    throw new EngineError("unavailable", DEMO_CASE_JUDGE_NOTE, 503);
  }
  return isStudyCase(name) ? studyJudge(name) : structuredClone((await recording()).judge[name as Name]);
}
