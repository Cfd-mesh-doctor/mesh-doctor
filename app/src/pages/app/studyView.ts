// SPDX-License-Identifier: GPL-3.0-or-later
// A study (API 1.36) in words and numbers: a template's cases over the values of one of its settings, solved in turn.
// Its values with their unit, how far it has come and what its state means; each force group's curve against the
// setting, with each case's noise; where a group's ClA is highest, in a sentence that says whether that is a peak; and
// the Start a study dialog's checks, as the engine makes them (meshdoctor/study.py): the values as typed, a name free
// for the study and its cases, the iteration and processes, and the command that starts the same study in a terminal.
import type { StudyBrief, StudyDetail, StudyPeak, StudyPoint, StudyState, Template } from "@/engine/types";
import { formatCount, formatNumber } from "@/lib/format";
import { checkSetting, rangeText, withUnit, type TemplateSetting } from "./caseStart";

/** A study's name, as the engine takes it: its cases are named after it, <name>-1 to <name>-n. */
export const STUDY_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,59}$/;
export const MIN_VALUES = 2;
export const MAX_VALUES = 20;
/** The iteration each case is solved to, and the processes each solve takes, where the dialog isn't given others: the
 *  engine's own. */
export const STUDY_TO = 2000;
export const STUDY_NP = 4;
/** The most iterations a solve takes (meshdoctor/solve.py's MAX_ITERS) and the most processes. */
export const MAX_ITERS = 100_000;
export const MAX_NP = 64;

/** The two coefficients a study's curves show: the vertical force's and the drag's, each over the dynamic pressure. */
export type Measure = "ClA" | "CdA";

/** A study's values in words with their unit, in the order solved: "30, 40, 50, 60 and 80 mm", "0 and 6°". */
export function valuesText(values: readonly number[], unit: string): string {
  if (!values.length) return "";
  const last = withUnit(values[values.length - 1]!, unit);
  return values.length === 1 ? last : `${values.slice(0, -1).join(", ")} and ${last}`;
}

/** A study's values in short: how many, from the lowest to the highest ("5 values, 30 to 80 mm"). */
export function spanText(values: readonly number[], unit: string): string {
  if (!values.length) return "no values";
  const lo = Math.min(...values), hi = Math.max(...values);
  return `${formatCount(values.length, "value")}, ${lo} to ${withUnit(hi, unit)}`;
}

/** How many of its cases are solved: "3 of 5 solved". */
export function solvedText(points: readonly Pick<StudyPoint, "state">[]): string {
  return `${points.filter((p) => p.state === "done").length} of ${points.length} solved`;
}

/** A case's value of the setting a study varies, in words: "ground clearance 40 mm". */
export const settingAt = (study: Pick<StudyBrief, "label" | "unit">, value: number): string =>
  `${study.label.toLowerCase()} ${withUnit(value, study.unit)}`;

/** Whether a study's case has been made, so it has a run's page: one still waiting hasn't, unless it waits to go on
 *  (a stopped study's), which has its iteration. */
export const isMade = (p: Pick<StudyPoint, "state" | "iteration">): boolean => p.state !== "waiting" || p.iteration != null;

/** A case of a study: the study, its place in the order solved (case k of n, as its name's number has it), and the
 *  nearest case made each way in the order of the setting, to step to. */
export interface CaseOfStudy {
  study: StudyBrief;
  point: StudyBrief["points"][number];
  k: number;
  n: number;
  lower: StudyBrief["points"][number] | null;
  higher: StudyBrief["points"][number] | null;
}

/** The study a case is one of (GET /studies lists each one's cases), and where it stands in it; null for a case no
 *  study has. */
export function caseOfStudy(studies: readonly StudyBrief[] | undefined, name: string): CaseOfStudy | null {
  for (const study of studies ?? []) {
    const k = study.points.findIndex((p) => p.case === name);
    if (k < 0) continue;
    const point = study.points[k]!;
    const made = study.points.filter((p) => p !== point && isMade(p));
    const below = made.filter((p) => p.value < point.value).sort((a, b) => b.value - a.value);
    const above = made.filter((p) => p.value > point.value).sort((a, b) => a.value - b.value);
    return { study, point, k: k + 1, n: study.points.length, lower: below[0] ?? null, higher: above[0] ?? null };
  }
  return null;
}

/** Whether a study is at work, or waits for its job's turn. */
export const isStudyActive = (state: StudyState) => state === "running" || state === "waiting";

/** Whether a study can go on: it ended before each of its cases was solved (failed, stopped, cancelled or
 *  interrupted), and the engine solves the rest when it is started again by its name alone. */
export function canGoOn(study: Pick<StudyBrief, "state" | "points">): boolean {
  return !isStudyActive(study.state) && study.state !== "done" && study.points.some((p) => p.state !== "done");
}

/** What a study's state means, as a sentence for its page: where it is while it runs. */
export function stateText(study: Pick<StudyBrief, "state" | "step" | "to" | "points" | "error">): string {
  const failed = study.points.filter((p) => p.state === "failed").length;
  switch (study.state) {
    case "waiting":
      return "Waiting for its turn: the engine runs one big job at a time.";
    case "running":
      return study.step;
    case "done":
      return `Done: each of its ${formatCount(study.points.length, "case")} is solved to iteration ${study.to.toLocaleString("en-US")}.`;
    case "failed":
      return `It went through every case and ${failed === 1 ? "one" : failed} failed: going on with it tries ${failed === 1 ? "it" : "them"} again.`;
    case "stopped":
      return "A Stop on one of its runs ended it there: going on with it solves the rest.";
    case "cancelled":
      return "It was cancelled: going on with it solves the rest.";
    case "interrupted":
      return "It was running when the engine stopped (the computer restarted, or its job was ended): going on with it "
        + "solves the rest.";
  }
}

/** The force groups of a study's solved cases, the whole model's first, as each case's forces name them. */
export function groupsOf(study: Pick<StudyDetail, "points">): { name: string; total: boolean }[] {
  const seen = new Map<string, boolean>();
  for (const p of study.points) for (const g of p.forces?.groups ?? []) if (!seen.has(g.name)) seen.set(g.name, g.total);
  return [...seen].map(([name, total]) => ({ name, total })).sort((a, b) => Number(b.total) - Number(a.total));
}

/** One case on a curve: its value of the setting, its coefficient's mean and how far that may still move. */
export interface CurvePoint {
  value: number;
  mean: number;
  noise: number | null;
  case: string;
}

/** A force group's curve of `measure` against the setting: each solved case that gives it, in the order of the
 *  setting. */
export function curve(points: readonly StudyPoint[], group: string, measure: Measure): CurvePoint[] {
  return points.flatMap((p) => {
    const m = p.forces?.groups.find((g) => g.name === group)?.[measure];
    return m ? [{ value: p.value, mean: m.mean, noise: m.noise, case: p.case }] : [];
  }).sort((a, b) => a.value - b.value);
}

/** The y axis: the means and their noise, with an eighth of their span around them (a little around one value). */
export function yDomain(points: readonly CurvePoint[]): [number, number] {
  if (!points.length) return [0, 1];
  const lo = Math.min(...points.map((p) => p.mean - (p.noise ?? 0)));
  const hi = Math.max(...points.map((p) => p.mean + (p.noise ?? 0)));
  const pad = hi > lo ? (hi - lo) / 8 : Math.max(Math.abs(hi) / 20, 1e-6);
  return [lo - pad, hi + pad];
}

/** The x axis: the study's values, with a sixteenth of their span on each side, so a dot at an end isn't cut. */
export function xDomain(values: readonly number[]): [number, number] {
  if (!values.length) return [0, 1];
  const lo = Math.min(...values), hi = Math.max(...values);
  const pad = hi > lo ? (hi - lo) / 16 : 1;
  return [lo - pad, hi + pad];
}

/** A coefficient with its unit, and its noise after it where it is known: "0.0334 m² ± 0.0005". */
export function areaWithNoise(m: { mean: number; noise: number | null } | null | undefined): string {
  if (!m) return "–";
  const mean = formatNumber(m.mean);
  const area = `${mean}\u00a0m²`;
  return m.noise == null ? area : `${area} ±\u00a0${noiseText(m.noise, mean)}`;
}

/** The decimals a column of means needs, so their points line up: as many as the one that needs most has, as
 *  formatNumber writes it (4 significant digits); one written with a power of ten keeps its own form. */
export function columnDecimals(means: readonly number[]): number {
  return Math.max(0, ...means.map((m) => {
    const s = formatNumber(m);
    return /e/i.test(s) ? 0 : (s.split(".")[1]?.length ?? 0);
  }));
}

/** A table's cell: a mean in its column's decimals, with its noise where it is known ("0.0300 ± 0.0004"); its unit
 *  is in the column's heading. */
export function cellWithNoise(m: { mean: number; noise: number | null } | null | undefined, decimals: number): string {
  if (!m) return "–";
  const mean = /e/i.test(formatNumber(m.mean)) ? formatNumber(m.mean) : m.mean.toFixed(decimals);
  return m.noise == null ? mean : `${mean} ±\u00a0${noiseText(m.noise, mean)}`;
}

/** A noise in its mean's decimals, at least to its own first digit (0.0341 ± 0.0004), as the two are read together;
 *  as formatNumber writes it where the mean is written with a power of ten. */
export function noiseText(noise: number, mean: string): string {
  if (/e/i.test(mean) || !(noise > 0)) return formatNumber(noise, 2);
  const decimals = mean.split(".")[1]?.length ?? 0;
  const first = Math.max(0, -Math.floor(Math.log10(noise)));
  return noise.toFixed(Math.min(8, Math.max(decimals, first)));
}

/** Where a force group's ClA is highest, in a sentence that says whether it is a peak: at an end of the values solved
 *  the peak may lie beyond them, or beyond the template's range when that end is as far as its setting goes (`range`,
 *  the setting's, from GET /templates); inside, it is one when it stands clear of its neighbours' noise. */
export function peakText(
  peak: StudyPeak, study: Pick<StudyDetail, "points" | "unit">, total: boolean,
  range?: Pick<TemplateSetting, "min" | "max">,
): string {
  const solved = study.points.filter((p) => p.forces).map((p) => p.value);
  const at = withUnit(peak.value, study.unit);
  const whose = total ? "The whole model's ClA" : `${peak.group}'s ClA`;
  const first = `${whose} is highest at ${at}: ${areaWithNoise(peak.ClA)}.`;
  if (peak.edge) {
    const low = solved.length > 0 && peak.value <= Math.min(...solved);
    const [end, beyond, more] = low ? ["lowest", "below", "lower"] : ["highest", "above", "higher"];
    if (range && (low ? peak.value <= range.min : peak.value >= range.max)) {
      return `${first} That is the ${end} value solved and the ${end} the template makes: a peak, if there is one, `
        + `lies ${beyond} the template's range.`;
    }
    return `${first} That is the ${end} value solved, so the peak may lie ${beyond} it: solve ${more} values too.`;
  }
  if (peak.clear === true) return `${first} It is higher than both its neighbours by more than their noise: a peak.`;
  if (peak.clear === false) {
    return `${first} Its neighbours are within their noise of it: the peak is near, but solve values closer together, `
      + "or each case longer, to place it.";
  }
  return `${first} Its neighbours' noise isn't known yet, so it may not be a peak.`;
}

/** The values as typed in the dialog (apart by commas or spaces): each a number in the setting's range and each once,
 *  2 to 20 of them, in the order typed, which is the order they are solved; or what's wrong, as the engine says it. */
export function parseValues(typed: string, s: TemplateSetting): { values: number[]; problem: string | null } {
  const parts = typed.split(/[\s,;]+/).filter(Boolean);
  const label = s.label.charAt(0).toLowerCase() + s.label.slice(1);
  if (!parts.length) {
    return { values: [], problem: `Give the values of ${label} to solve, apart by commas: ${MIN_VALUES} to ${MAX_VALUES} of them, ${rangeText(s)}.` };
  }
  const values: number[] = [];
  for (const part of parts) {
    const { value, problem } = checkSetting(s, part);
    if (problem || value == null) return { values, problem: problem ?? null };
    if (values.includes(value)) return { values, problem: `Each value comes once: ${withUnit(value, s.unit)} is there twice.` };
    values.push(value);
  }
  if (values.length < MIN_VALUES || values.length > MAX_VALUES) {
    return { values, problem: `A study takes ${MIN_VALUES} to ${MAX_VALUES} values of ${label}, not ${values.length}.` };
  }
  return { values, problem: null };
}

/** Values to start from for a setting: five around the template's own (0.6, 0.8, 1, 1.2 and 1.6 times it, whole and in
 *  its range), or five across its range where those aren't five apart (a template's own of 0). */
export function suggestValues(s: TemplateSetting): number[] {
  const clamp = (v: number) => Math.min(s.max, Math.max(s.min, v));
  const around = [...new Set([0.6, 0.8, 1, 1.2, 1.6].map((k) => clamp(Math.round(s.default * k))))];
  if (around.length === 5) return around;
  return [...new Set([0, 0.25, 0.5, 0.75, 1].map((k) => clamp(Math.round(s.min + k * (s.max - s.min)))))];
}

/** What's wrong with a study's name, or null: the engine's rule, a name no study has, and its cases' names
 *  (<name>-1 to <name>-n) free in the cases folder. */
export function checkStudyName(name: string, n: number, studies: readonly string[], cases: readonly string[]): string | null {
  if (!name) return "Give the study a name.";
  if (!STUDY_NAME.test(name)) return "Use only letters, digits and _ . - (not . or - first), at most 60 characters.";
  if (studies.includes(name)) return "A study with this name exists already. Pick another name, or go on with it from its page.";
  const taken = new Set(cases);
  for (let k = 1; k <= n; k++) {
    if (taken.has(`${name}-${k}`)) return `A case named ${name}-${k} exists already: pick another name for the study.`;
  }
  return null;
}

/** A free name for a study: the template's and the setting's ("wheel-wing-clearance"), then -2, -3… while a study has
 *  it or a case has one of its cases' names. */
export function suggestStudyName(template: string, setting: string, n: number, studies: readonly string[],
                                 cases: readonly string[]): string {
  const base = `${template}-${setting}`.slice(0, 56);
  if (!checkStudyName(base, n, studies, cases)) return base;
  let k = 2;
  while (checkStudyName(`${base}-${k}`, n, studies, cases) && k < 1000) k++;
  return `${base}-${k}`;
}

/** What's wrong with a whole number as typed (the iteration to solve to, the processes), or null: `what` says it,
 *  with its verb ("The processes for each solve are"). */
export function wholeProblem(typed: string, what: string, min: number, max: number): string | null {
  const n = /^\d+$/.test(typed.trim()) ? Number(typed.trim()) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? null
    : `${what} a whole number from ${min.toLocaleString("en-US")} to ${max.toLocaleString("en-US")}.`;
}

/** A new study's plan, as POST /jobs takes it and the command line gives it. */
export interface StudyPlan {
  name: string;
  template: Template;
  size: string;
  setting: string;
  values: readonly number[];
  /** the other settings that differ from the template's own */
  settings: Readonly<Record<string, number>>;
  to: number;
  np: number;
}

/** The terminal command that starts the same study: `meshdoctor study`, with the size, the iteration and the
 *  processes where they aren't the engine's own, and each other setting that differs from the template's own. */
export function studyCommand(p: StudyPlan): string {
  const options = Object.entries(p.settings).map(([key, value]) => ` --${key} ${value}`).join("");
  return `meshdoctor study ${p.name} --template ${p.template.name} --vary ${p.setting} --values ${p.values.join(",")}`
    + (p.size === p.template.size ? "" : ` --size ${p.size}`) + options
    + (p.to === STUDY_TO ? "" : ` --to ${p.to}`) + (p.np === STUDY_NP ? "" : ` --np ${p.np}`);
}
