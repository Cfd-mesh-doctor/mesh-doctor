// SPDX-License-Identifier: GPL-3.0-or-later
// The demo: answers recorded from a real engine (the public Ahmed-body example, see fixtures.json's
// "_about"; two cases' results, see results.ts, and their runs, see runs.ts; a study of the wheel and front wing
// template, see studies.ts, and its five cases' runs and results, see studyCases.ts), served without any engine. It can cancel its own jobs and delete its set of pictures,
// in this tab only; it cannot start anything.
import type { Method, Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import type {
  AbtestDetail, CaseList, Job, JobList, MachineInfo, PictureSet, Readiness, RepairList, TemplateList, VariantList,
} from "@/engine/types";
import { caseName } from "@/engine/verdict";
import { toMillis } from "@/lib/format";
import { RECORDED } from "@/report/samples";
import { DEMO_JUDGE_NOTE, DEMO_LIVE_NOTE, RECORDED_ABTESTS, briefOf, demoAbtest, recordedJudge } from "./abtests";
import { DEMO_CLUSTERS_NOTE, recordedCluster } from "./clusters";
import recorded from "./fixtures.json";
import { briefOfSet, demoPictureSet, demoPictureSrc } from "./pictures";
import { RECORDED as RECORDED_CASES, demoAbtestForces, demoCompare, demoResultsAnswer } from "./results";
import {
  DEMO_RUNS_TEMPLATE, demoCaseJudge, demoRun, demoRunLive, demoRuns, demoRunValidation, demoStopRun, demoTransientPlan,
} from "./runs";
import { demoStudies, demoStudy, demoStudyTable } from "./studies";
import { STUDY_CASES_LISTED } from "./studyCases";
import templates from "./templates.json";
import { demoWalls } from "./walls";
import { demoDomain } from "./domain";
import { demoParts } from "./parts";
import { demoYplus } from "./yplus";

type Answers = Record<string, unknown>;

/** The demo engine's computer, written by hand (the recording's engine predates GET /machine): a laptop that
 *  gives WSL 25 GB and 8 cores. */
export const DEMO_MACHINE: MachineInfo = { cpus: 8, cores: 8, memoryMb: 25_600, ramLimitMb: null };

const found = (group: Readiness["checks"][number]["group"], id: string, label: string, what: string) =>
  ({ id, label, group, state: "ok" as const, found: what, fix: null, command: null });

/** The demo engine's self check (GET /check), written by hand as its computer is (the recording's engine predates
 *  it): ready, on Ubuntu 22.04's Python, numpy and ParaView (its version as `pvbatch --version` says it), with
 *  20.8 GB of the laptop's 25 GB free. The cells that fit are the engine's RAM guard's for that memory. The demo
 *  answers it as checked at the time it's asked. */
export const DEMO_READINESS: Omit<Readiness, "checked"> = {
  ready: true,
  checks: [
    found("python", "python", "Python", "3.10.12"),
    found("python", "numpy", "numpy", "1.21.5"),
    found("folders", "cases", "Cases folder", "found"),
    found("folders", "workspace", "Workspace", "private (700)"),
    found("openfoam", "openfoam", "OpenFOAM", "OpenFOAM 14"),
    ...["foamRun", "checkMesh", "decomposePar", "foamDictionary", "mpirun", "foamMeshDoctor", "foamResidualHotspots",
      "foamCourantCells"].map((p) => found("programs", p, p, "found")),
    found("pictures", "pvbatch", "ParaView", "5.10.0-RC1"),
    found("memory", "memory", "Memory", "20.8 GB available"),
  ],
  memory: { availableMb: 21_300, limitMb: null, cells: { repair: 14_191_274, solve: 15_768_082 } },
};

/** The cases the demo engine can make (GET /templates, API 1.5), which the recording's engine predates: the engine's
 *  own list, which the engine's tests keep equal to it (tests/test_units.py, TemplatesTest). */
export const DEMO_TEMPLATES = templates as TemplateList;

/** The solver-setting presets for an A/B test's second run (GET /variants), which the recording's engine predates:
 *  Mesh Doctor's own, as it names them. */
export const DEMO_VARIANTS: VariantList = {
  items: [
    { name: "simplec", label: "SIMPLEC (consistent yes, U 0.9)" },
    { name: "simplec2", label: "SIMPLEC, heavier relaxation (U 0.7, turbulence 0.5)" },
    { name: "relax", label: "SIMPLE, low relaxation (p 0.2, U 0.5)" },
    { name: "lts", label: "pseudo-transient local time stepping (localEuler)" },
  ],
};

/**
 * Each case's size, which the recording's engine predates (API 1.2 added `cells` to GET /cases): the cell count
 * the recording's own repairs give for their case, or null for a case it never repaired. Answers that already
 * say, or have no cases, stay as they are.
 */
export function withCaseSizes(answers: Answers): Answers {
  const cases = answers["/cases"] as CaseList | undefined;
  if (!cases || cases.cells) return answers;
  const repairs = (answers["/repairs"] as RepairList | undefined)?.items ?? [];
  const cells = Object.fromEntries(cases.items.map((name) =>
    [name, repairs.find((r) => caseName(r.source) === name && r.nCells != null)?.nCells ?? null]));
  return { ...answers, "/cases": { ...cases, cells } };
}

/**
 * The cases Mesh Doctor made, which the recording's engine predates (API 1.6 added `made` to GET /cases): the two the
 * demo has runs of (runs.ts), made from the Ahmed body template, as the accuracy check's were. Answers that already
 * say stay as they are.
 */
export function withMadeCases(answers: Answers): Answers {
  const cases = answers["/cases"] as CaseList | undefined;
  if (!cases || cases.made) return answers;
  const made = Object.fromEntries(RECORDED_CASES.filter((n) => cases.items.includes(n))
    .map((n) => [n, { template: DEMO_RUNS_TEMPLATE }]));
  return { ...answers, "/cases": { ...cases, made } };
}

/** Where the demo's two Ahmed bodies' axles are: at the body's nose and tail, 1.044 m apart on the ground, as
 *  OpenFOAM's own front and rear lift split it (its forceCoeffs's CofR and lRef). An Ahmed body has no wheels. */
export const DEMO_AXLES = { front: 0, wheelbase: 1.044, ground: 0 };

/**
 * The axles of the cases the demo has results of, which the recording's engine predates (API 1.28 added `axles` to GET
 * /cases): so their results give their aero balance, worked out from the real runs' moments with these axles
 * (results.json and results-medium.json). Answers that already say stay as they are.
 */
export function withAxles(answers: Answers): Answers {
  const cases = answers["/cases"] as CaseList | undefined;
  if (!cases || cases.axles) return answers;
  const axles = Object.fromEntries(RECORDED_CASES.filter((n) => cases.items.includes(n)).map((n) => [n, { ...DEMO_AXLES }]));
  return { ...answers, "/cases": { ...cases, axles } };
}

/**
 * The demo's study's five cases (studyCases.ts), which the recording's engine predates: listed with its other cases,
 * as GET /cases listed them in the study's own folder (each one's size, and the template and settings it was made
 * with), in the engine's order. Answers that already list one stay as they are.
 */
export function withStudyCases(answers: Answers): Answers {
  const cases = answers["/cases"] as CaseList | undefined;
  const study = STUDY_CASES_LISTED;
  if (!cases || study.items.some((n) => cases.items.includes(n))) return answers;
  return {
    ...answers,
    "/cases": {
      ...cases,
      items: [...cases.items, ...study.items].sort(),
      cells: { ...cases.cells, ...study.cells },
      made: { ...cases.made, ...study.made },
    },
  };
}

/** The API version the demo answers as: its answers after the recording's (its computer, its self check, its
 *  templates, results, comparisons and pictures) are written by hand as an engine of this version gives them. */
export const DEMO_API_VERSION = "1.36";

/** The kinds of job an engine of that version runs, as GET / lists them. */
export const DEMO_JOB_KINDS = [
  "abextend", "abtest", "case", "parts", "pictures", "repair", "solve", "study", "tplan", "yplus",
];

/**
 * What the demo engine says of itself (GET /): the recording's answer, made at API 1.0 when its engine ran repairs and
 * A/B tests alone, with the version and the kinds of job of the engine its later answers stand for. So the Overview
 * says what the engine shown can do: repairs, A/B tests, solves and pictures (the demo still starts none of them).
 */
export function withInfo(answers: Answers): Answers {
  const info = answers["/"] as Record<string, unknown> | undefined;
  if (!info) return answers;
  return { ...answers, "/": { ...info, apiVersion: DEMO_API_VERSION, jobKinds: [...DEMO_JOB_KINDS] } };
}

/** The demo's answers: the recording, with the cases' sizes and the ones Mesh Doctor made added, its study's cases
 *  listed, and its engine's version brought up to date. */
export const DEMO_ANSWERS: Answers =
  withInfo(withStudyCases(withAxles(withMadeCases(withCaseSizes((recorded as { answers: Answers }).answers)))));

const DELAY_MS = 220;

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new EngineError("aborted", "Cancelled"));
    }, { once: true });
  });
}

const TIME_KEYS = new Set(["created", "started", "finished", "updated", "time"]);
/** A date, as the engine writes its times (2026-11-21T18:00:00Z): not a written time of a case, such as a picture
 * job's "300", which Date.parse reads as the year 300. */
const DATE = /^\d{4}-\d\d-\d\d/;

function eachTime(doc: unknown, fn: (t: number, text: string) => number): void {
  if (Array.isArray(doc)) {
    doc.forEach((d) => eachTime(d, fn));
  } else if (doc && typeof doc === "object") {
    const o = doc as Record<string, unknown>;
    for (const [k, v] of Object.entries(o)) {
      if (TIME_KEYS.has(k) && typeof v === "string" && DATE.test(v) && Number.isFinite(toMillis(v))) {
        o[k] = new Date(fn(toMillis(v), v)).toISOString();
      } else {
        eachTime(v, fn);
      }
    }
  }
}

/** Moves every recorded time so the newest is a few minutes ago: the demo always looks recent. Returns the shift. */
export function shiftTimes(data: Answers, now = Date.now()): number {
  let newest = -Infinity;
  eachTime(data, (t) => {
    newest = Math.max(newest, t);
    return t;
  });
  if (!Number.isFinite(newest)) return 0;
  const by = now - 4 * 60_000 - newest;
  moveTimes(data, by);
  return by;
}

/** Moves every time in a document by the same shift: a recorded report, so it agrees with the demo's answers. */
export function moveTimes(doc: unknown, by: number): void {
  eachTime(doc, (t) => t + by);
}

/** A time the engine wrote in its own documents (result.json, ab_result.json): its computer's local time, no zone. */
const ZONELESS = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/;
const asUtc = (text: string) => Date.parse(`${text.replace(" ", "T")}Z`);

/**
 * What to add to the engine's zone-less times, read as UTC, to get the real time: its computer's distance from UTC
 * (+6 h for the recording, made at UTC−6). The API answers in UTC, so a page that read these times in the visitor's
 * zone would put a recorded report hours away from the rest of the demo anywhere but the recording's zone. A run's
 * finished time is in both the repairs list (UTC) and its report (local), so their difference gives it, rounded to
 * 15 minutes as zones are. Null when either is missing.
 */
export function recordingToUtc(report: RecordedReport, finishedUtc: string | null | undefined): number | null {
  const local = (report.documents?.repair as { finished?: unknown } | undefined)?.finished;
  if (typeof local !== "string" || !ZONELESS.test(local) || !finishedUtc) return null;
  const diff = toMillis(finishedUtc) - asUtc(local);
  const q = 15 * 60_000;
  return Number.isFinite(diff) ? Math.round(diff / q) * q : null;
}

/** Writes every zone-less time in a document as the UTC time it was, given `toUtc` from recordingToUtc. */
export function zonelessToUtc(doc: unknown, toUtc: number): void {
  eachTime(doc, (t, text) => (ZONELESS.test(text) ? asUtc(text) + toUtc : t));
}

/** The parts of a recorded report the demo changes. */
interface RecordedReport {
  created?: string;
  documents?: Record<string, unknown>;
  contents?: Record<string, unknown>;
  redacted?: { paths?: number };
}

/** A path the engine replaced reads workspace/... or cases/..., or is the whole string workspace or cases
 *  (report.py's Redactor; "worst cases" in a sentence is a word, not a path). */
const REPLACED = /^(?:workspace|cases)$|(?<![^\s"'=([,:])(?:workspace|cases)\//g;

/** How many of a report's replaced paths a document holds. (A path outside both folders became its file name, which
 *  can't be told from any other word; the recorded reports have none.) */
export function replacedPaths(doc: unknown): number {
  if (typeof doc === "string") return doc.match(REPLACED)?.length ?? 0;
  if (Array.isArray(doc)) return doc.reduce((n: number, d) => n + replacedPaths(d), 0);
  if (doc && typeof doc === "object") return replacedPaths(Object.values(doc));
  return 0;
}

/** A report without one of its documents, as the engine would have written it. */
function withoutDocument(doc: RecordedReport, key: string): void {
  const gone = doc.documents?.[key];
  if (gone === undefined) return;
  delete doc.documents?.[key];
  delete doc.contents?.[key];
  if (typeof doc.redacted?.paths === "number") doc.redacted.paths -= replacedPaths(gone);
}

/**
 * Whether a run's report may hold its A/B test: not while the demo's job list has that test unfinished. The job
 * list was recorded with the 25° medium A/B test still solving its second run, and that run's report afterwards, so
 * its A/B test finishes after the demo's "now". (The engine would already hold the first run's half, written when
 * that run ended; the demo leaves the whole test out rather than cut a recorded document.) A run with no A/B job
 * in the list keeps what its report holds.
 */
export function abTestFinished(jobs: JobList | undefined, run: string): boolean {
  const tests = jobs?.items.filter((j) => j.kind === "abtest" && j.params.name === run) ?? [];
  return tests.length === 0 || tests.some((j) => j.state === "done");
}

export function demoTransport(answers: Answers = DEMO_ANSWERS, delayMs = DELAY_MS): Transport {
  // A private copy, so cancelling a demo job lasts until the page is reloaded and never touches the import.
  const data: Answers = { "/machine": DEMO_MACHINE, "/variants": DEMO_VARIANTS, ...structuredClone(answers) };
  const by = shiftTimes(data);
  const jobs = () => data["/jobs"] as JobList | undefined;
  // Its set of pictures, made three hours ago: the recording's engine had none to list.
  const sets: PictureSet[] = [demoPictureSet(new Date(Date.now() - 3 * 3_600_000).toISOString().replace(/\.\d{3}Z$/, "Z"))];
  const setOf = (route: string) => {
    const m = /^\/pictures\/([^/]+)\/([^/]+)/.exec(route);
    const [name, set] = [decodeURIComponent(m?.[1] ?? ""), decodeURIComponent(m?.[2] ?? "")];
    const found = sets.find((s) => s.case === name && s.set === set);
    if (!found) throw new EngineError("not-found", `no set of pictures ${set} of ${name}`, 404);
    return found;
  };

  /** A recorded report as the engine would send it now: its times moved with the rest of the demo, and without its
   *  A/B test while the job list has that test running (unless `withAbtest`, for the A/B tests' own answers). */
  async function recordedReport(name: string, withAbtest = false): Promise<RecordedReport | null> {
    const sample = RECORDED.find((s) => s.name === name);
    if (!sample) return null;
    const doc = structuredClone((await sample.load()).default) as RecordedReport;
    if (!withAbtest && !abTestFinished(jobs(), name)) withoutDocument(doc, "abtest");
    // The repairs list's times are already moved; the report's are not yet.
    const run = (data["/repairs"] as RepairList | undefined)?.items.find((r) => r.name === name);
    const toUtc = recordingToUtc(doc, run?.finished ? new Date(toMillis(run.finished) - by).toISOString() : null);
    if (toUtc != null) zonelessToUtc(doc, toUtc);
    moveTimes(doc, by);
    return doc;
  }

  /** The demo's A/B tests, each as GET /abtests/{name} answers: a test whose job still runs is at that job's step. */
  async function abtests(): Promise<Map<string, AbtestDetail>> {
    const out = new Map<string, AbtestDetail>();
    for (const name of RECORDED_ABTESTS) {
      const ab = (await recordedReport(name, true))?.documents?.abtest;
      if (!ab || typeof ab !== "object") continue;
      const job = jobs()?.items.find((j) => j.kind === "abtest" && j.name === name);
      const solving = abTestFinished(jobs(), name) ? null
        : { step: job?.progress?.step || "solving fixed", time: job?.progress?.updated ?? job?.started ?? null };
      out.set(name, demoAbtest(ab as Record<string, unknown>, solving));
    }
    return out;
  }

  return {
    kind: "demo",
    scope: "demo",
    async request<T>(method: Method, path: string, _body?: unknown, signal?: AbortSignal): Promise<T> {
      await wait(delayMs, signal);
      const route = path.split("?")[0] || "/";
      if (method === "POST") {
        const stop = /^\/runs\/([^/]+)\/stop$/.exec(route);
        if (stop) demoStopRun(decodeURIComponent(stop[1] ?? ""));
        if (/^\/pictures\/[^/]+\/[^/]+\/delete$/.test(route)) {
          const set = setOf(route);
          sets.splice(sets.indexOf(set), 1);
          return { case: set.case, set: set.set, deleted: set.pictures.length } as T;
        }
        if (/^\/cases\/[^/]+\/axles(\/delete)?$/.test(route)) {
          throw new EngineError("forbidden", "The demo can't set a case's axles. Connect your own engine to set them.", 403);
        }
        if (/^\/parts\/[^/]+\/groups(\/delete)?$/.test(route)) {
          throw new EngineError("forbidden", "The demo can't group a case's walls into parts. Connect your own engine to "
            + "group them.", 403);
        }
        const m = /^\/jobs\/([^/]+)\/cancel$/.exec(route);
        if (!m) throw new EngineError("forbidden", "The demo can't start jobs. Connect your own engine to run Mesh Doctor.", 403);
        const id = decodeURIComponent(m[1] ?? "");
        const list = data["/jobs"] as JobList | undefined;
        const job = list?.items.find((j) => j.id === id);
        if (!job) throw new EngineError("not-found", "no such job", 404);
        if (job.state !== "queued" && job.state !== "running") throw new EngineError("finished", "job already finished", 409);
        const now = new Date().toISOString();
        Object.assign(job, { state: "cancelled", finished: now, exitCode: null, progress: null } satisfies Partial<Job>);
        data[`/jobs/${id}`] = job;
        return structuredClone(job) as T;
      }
      if (route.startsWith("/repairs/") && route.endsWith("/report")) {
        const name = decodeURIComponent(route.slice("/repairs/".length, -"/report".length));
        const doc = await recordedReport(name);
        if (!doc) {
          throw new EngineError("not-found", `The demo has no recorded report of ${name}: only its finished repairs have one`, 404);
        }
        // The engine builds a report when it's asked for one (meshdoctor report.build stamps the time), so it is new.
        doc.created = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
        return doc as T;
      }
      if (route === "/check") return { ...structuredClone(DEMO_READINESS), checked: new Date().toISOString() } as T;
      if (route === "/templates") return structuredClone(DEMO_TEMPLATES) as T;
      if (route === "/runs") return (await demoRuns()) as T;
      const run = /^\/runs\/([^/]+)(\/live|\/validation)?$/.exec(route);
      if (run) {
        const name = decodeURIComponent(run[1] ?? "");
        if (run[2] === "/live") return (await demoRunLive(name)) as T;
        if (run[2] === "/validation") return (await demoRunValidation(name)) as T;
        return (await demoRun(name)) as T;
      }
      const tplan = /^\/tplans\/([^/]+)$/.exec(route);
      if (tplan) return (await demoTransientPlan(decodeURIComponent(tplan[1] ?? ""))) as T;
      if (route === "/judge") {
        const cases = (data["/cases"] as CaseList | undefined)?.items ?? [];
        return (await demoCaseJudge(new URLSearchParams(path.split("?")[1] ?? ""), cases)) as T;
      }
      // Its study of the wheel and front wing's ride height, recorded (studies.ts); its table is a file (blob).
      if (route === "/studies") return (await demoStudies()) as T;
      const study = /^\/studies\/([^/]+)$/.exec(route);
      if (study) return (await demoStudy(decodeURIComponent(study[1] ?? ""))) as T;
      if (route === "/abtests") {
        const tests = await abtests();
        const items = [...tests.keys()].sort();
        return { items, tests: Object.fromEntries(items.map((n) => [n, briefOf(tests.get(n)!)])) } as T;
      }
      const ab = /^\/abtests\/([^/]+)(\/live|\/judge|\/forces)?$/.exec(route);
      if (ab) {
        const name = decodeURIComponent(ab[1] ?? "");
        if (ab[2] === "/forces") {
          const side = new URLSearchParams(path.split("?")[1] ?? "").get("side");
          return (await demoAbtestForces(name, side, [...(await abtests()).keys()])) as T;
        }
        const test = (await abtests()).get(name);
        if (!test) throw new EngineError("not-found", `no A/B test ${name}`, 404);
        if (ab[2] === "/live") throw new EngineError("unavailable", DEMO_LIVE_NOTE, 503);
        if (ab[2] === "/judge") {
          const side = new URLSearchParams(path.split("?")[1] ?? "").get("side") ?? "";
          const judge = await recordedJudge(name, side);
          if (!judge) throw new EngineError("not-found", DEMO_JUDGE_NOTE, 404);
          return judge as T;
        }
        return test as T;
      }
      const cluster = /^\/repairs\/([^/]+)\/clusters\/(\d{1,9})$/.exec(route);
      if (cluster) {
        const tag = new URLSearchParams(path.split("?")[1] ?? "").get("tag") ?? "before";
        const shape = await recordedCluster(decodeURIComponent(cluster[1] ?? ""), tag, Number(cluster[2]));
        if (!shape) throw new EngineError("not-found", DEMO_CLUSTERS_NOTE, 404);
        return structuredClone(shape) as T;
      }
      if (route === "/results" || route.startsWith("/results/")) {
        const cases = (data["/cases"] as CaseList | undefined)?.items ?? [];
        return (await demoResultsAnswer(route, new URLSearchParams(path.split("?")[1] ?? ""), cases)) as T;
      }
      const walls = /^\/walls\/([^/]+)$/.exec(route);
      if (walls) {
        const cases = (data["/cases"] as CaseList | undefined)?.items ?? [];
        return (await demoWalls(decodeURIComponent(walls[1] ?? ""), cases)) as T;
      }
      const domain = /^\/domain\/([^/]+)$/.exec(route);
      if (domain) {
        const cases = (data["/cases"] as CaseList | undefined)?.items ?? [];
        return (await demoDomain(decodeURIComponent(domain[1] ?? ""), cases)) as T;
      }
      const yplus = /^\/yplus\/([^/]+)$/.exec(route);
      if (yplus) {
        const cases = (data["/cases"] as CaseList | undefined)?.items ?? [];
        return (await demoYplus(decodeURIComponent(yplus[1] ?? ""), cases)) as T;
      }
      const parts = /^\/parts\/([^/]+)$/.exec(route);
      if (parts) {
        const cases = (data["/cases"] as CaseList | undefined)?.items ?? [];
        return (await demoParts(decodeURIComponent(parts[1] ?? ""), cases)) as T;
      }
      if (route === "/compare") {
        const cases = (data["/cases"] as CaseList | undefined)?.items ?? [];
        return (await demoCompare(new URLSearchParams(path.split("?")[1] ?? ""), cases, [...(await abtests()).keys()])) as T;
      }
      if (route === "/pictures") {
        const of = new URLSearchParams(path.split("?")[1] ?? "").get("case");
        return { items: sets.filter((s) => of == null || s.case === of).map(briefOfSet) } as T;
      }
      if (/^\/pictures\/[^/]+\/[^/]+$/.test(route)) return structuredClone(setOf(route)) as T;
      if (!(route in data)) throw new EngineError("not-found", "Not in the demo data", 404);
      return structuredClone(data[route]) as T;
    },
    /** A picture of its set, or its dark twin: the bundle's copy of the gallery's; or its study's table. */
    async blob(path: string, signal?: AbortSignal): Promise<Blob> {
      await wait(delayMs, signal);
      const table = /^\/studies\/([^/]+)\/csv$/.exec(path.split("?")[0] ?? "");
      if (table) return demoStudyTable(decodeURIComponent(table[1] ?? ""));
      const set = setOf(path);
      const file = path.split("/").slice(4).map(decodeURIComponent).join("/");
      if (!set.pictures.some((p) => p.file === file || p.dark === file)) {
        throw new EngineError("not-found", `the set ${set.set} of ${set.case} lists no picture ${file}`, 404);
      }
      const res = await fetch(demoPictureSrc(file), { signal });
      if (!res.ok) throw new EngineError("bad-response", `The demo's picture ${file} didn't load`, res.status);
      return res.blob();
    },
  };
}
