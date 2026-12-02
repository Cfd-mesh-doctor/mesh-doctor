// SPDX-License-Identifier: GPL-3.0-or-later
// The race-car numbers a case's results lead with: ClA, CdA and ClA/CdA, each ± how sure it is; the share of its
// downforce or lift on the front axle, with its centre of pressure (results 1.2: the balance of the group its
// balanceGroup names); and its downforce or lift, drag and drag power at the speeds you pick, from its run's by the
// square of the speed. A mesh with a single symmetry plane may be half a car: doubled, its ClA, CdA and forces are the
// whole car's, while its ClA/CdA, front axle's share and centre of pressure are the same for both halves. A force
// history's share on the front axle over the run is drawn from its front axle's force and its vertical force. The
// Results screen lists every case by the same numbers, a half model's doubled, in the order you pick: the newest
// first, or the best first by one of them.
import { meanWidth, runningMean, type Pt } from "@/components/charts/scale";
import type { CaseResults, ForceHistoryGroup, ResultForce, ResultGroup } from "@/engine/types";
import { formatNumber } from "@/lib/format";
import { driftText, driftWarns, totalGroup, verticalWord } from "./resultsView";

/** A number and how sure it is: the uncertainty of its mean, null where its forces have too few values for one. */
export interface Sure { value: number; u: number | null }

/** Its mesh has a single symmetry plane, so it may be half a car (the engine gives it no side force, yaw or roll). */
export const halfModel = (doc: CaseResults) => doc.symmetry.length === 1;

/** A force over q, in m², times factor (2: a half model's, for the whole car); null without q or the force. */
export function overQ(f: ResultForce | null | undefined, q: number | null, factor = 1): Sure | null {
  if (!f || !q) return null;
  return { value: (factor * f.mean) / q, u: f.u == null ? null : (factor * f.u) / q };
}

/** A force times k (2: a half model's, for the whole car), with how sure it is. */
export const times = (f: ResultForce | null | undefined, k: number): ResultForce | null =>
  f ? { ...f, mean: k * f.mean, sd: k * f.sd, u: f.u == null ? null : k * f.u } : null;

/** One force over another (its downforce or lift over its drag), with the uncertainty their two give it, taken as
 *  independent; null without either, or over a mean of 0. */
export function ratio(top: ResultForce | null | undefined, bottom: ResultForce | null | undefined): Sure | null {
  if (!top || !bottom || bottom.mean === 0) return null;
  const b = bottom.mean;
  const u = top.u == null || bottom.u == null ? null : Math.hypot(top.u / b, (top.mean * bottom.u) / (b * b));
  return { value: top.mean / b, u };
}

type Balance = NonNullable<ResultGroup["balance"]>;

/** The whole car's balance: that of the group its balanceGroup names (the total group, or a forces function object's
 *  over the same patches). Null without the case's axles, moments in its forces, or an engine of API 1.28. */
export function carBalance(doc: CaseResults): Balance | null {
  const g = doc.balanceGroup == null ? undefined : doc.groups.find((x) => x.name === doc.balanceGroup);
  return g?.balance ?? null;
}

/** A share on the front axle is given where the vertical force is at least this much of the drag, as the engine gives
 *  one (its balance.SHARE_MIN): a share of next to nothing swings without meaning. */
export const SHARE_MIN = 0.05;

/** A force group's share of its vertical force on the front axle over its run, in %, for a chart: at each of its
 *  times (null where it has no front axle's force, or its vertical force is under SHARE_MIN of its drag), and its
 *  running line, the running mean of the front axle's force over that of its vertical force (as its mean over a
 *  window is a ratio of means, which a swinging vertical force doesn't skew), of as many values in a row as a force's
 *  running mean on its charts. Null without its front axle's force over the run (API 1.28, with its axles and
 *  moments). */
export function frontShares(g: ForceHistoryGroup): { y: (number | null)[]; running: (number | null)[] } | null {
  const front = g.front;
  if (!front) return null;
  const y: (number | null)[] = g.t.map(() => null);
  const running: (number | null)[] = g.t.map(() => null);
  const keep: number[] = [];
  g.t.forEach((t, i) => {
    const [f, v, d] = [front[i], g.vertical[i], g.drag[i]];
    if (!Number.isFinite(t) || f == null || v == null || d == null || ![f, v, d].every(Number.isFinite)) return;
    keep.push(i);
    if (v !== 0 && Math.abs(v) >= SHARE_MIN * Math.abs(d)) y[i] = (100 * f) / v;
  });
  if (!keep.length) return { y, running };
  const width = meanWidth(keep.length);
  const mean = (col: readonly (number | null)[]) =>
    runningMean(keep.map((i) => [g.t[i]!, col[i]!] as Pt), width).map((p) => p[1]);
  const [rf, rv, rd] = [mean(front), mean(g.vertical), mean(g.drag)];
  keep.forEach((i, k) => {
    const [f, v, d] = [rf[k]!, rv[k]!, rd[k]!];
    if (v !== 0 && Math.abs(v) >= SHARE_MIN * Math.abs(d)) running[i] = (100 * f) / v;
  });
  return { y, running };
}

/** What its results lead with. */
export interface Lead {
  /** its downforce or lift over q, in m², in its own direction */
  cla: Sure | null;
  /** its drag over q, in m² */
  cda: Sure | null;
  /** ClA/CdA: its downforce or lift over its drag, the same for the whole car as for a half */
  eff: Sure | null;
  /** the share of its downforce or lift on the front axle, a fraction (0.4 is 40 %) */
  front: Sure | null;
  /** its centre of pressure: how far behind the front axle its downforce or lift acts, in m (ahead of it: negative) */
  cop: number | null;
}

/** Its total group's ClA, CdA and ClA/CdA, and the whole car's balance; doubled: a half model's, for the whole car. */
export function lead(doc: CaseResults, doubled: boolean): Lead {
  const g = totalGroup(doc);
  const factor = doubled ? 2 : 1;
  const b = carBalance(doc);
  return {
    cla: overQ(g?.vertical, doc.q, factor),
    cda: overQ(g?.drag, doc.q, factor),
    eff: ratio(g?.vertical, g?.drag),
    front: b?.share ? { value: b.share.mean, u: b.share.u } : null,
    cop: b?.cop?.mean ?? null,
  };
}

/** How sure a number is, to two significant figures, written out (0.000020, not 2.0e-5), as small areas' are. */
export function uText(u: number): string {
  if (u === 0 || !Number.isFinite(u)) return formatNumber(u);
  const decimals = Math.max(0, 1 - Math.floor(Math.log10(Math.abs(u))));
  return u.toFixed(Math.min(decimals, 12));
}

/** A share as a percentage, to a tenth: "25.4 %". */
export const percentText = (x: number) => `${(x * 100).toFixed(1)}\u00a0%`;

/** Where its centre of pressure is: "0.849 m behind the front axle", or ahead of it. */
export const copText = (m: number) => `${formatNumber(Math.abs(m), 3)}\u00a0m ${m < 0 ? "ahead of" : "behind"} the front axle`;

/** A power in W, or in kW from 1,000 W once rounded: "27.6 W", "1.29 kW", "1 kW" (not "1,000 W"). */
export const powerText = (w: number) =>
  Math.abs(Number(w.toPrecision(3))) < 1000 ? `${formatNumber(w, 3)}\u00a0W` : `${formatNumber(w / 1000, 3)}\u00a0kW`;

/** Why one of the numbers a case's results lead with isn't there: its ClA's and CdA's, without q (½ ρ U², from its rho
 *  and Uinf); its aero balance's, from an engine older than the balance (API 1.28), before its axles are set, or when
 *  the engine couldn't work it out (its warnings say why). */
export type LeadWhy = "no-q" | "old" | "no-axles" | "not-worked-out";

/** One of the numbers a case's results lead with, in words: its label and value; its note (± how sure it is, with the
 *  drift of the force it is of, or what it is), or why it isn't there; and whether that force still drifts over 1 %,
 *  as the engine warns. */
export interface LeadNumber {
  label: string;
  value: string;
  note?: string;
  why?: LeadWhy;
  warn: boolean;
}

/** An area in m², to 4 significant figures: "0.03344 m²"; "–" without one. */
export const areaText = (x: number | null | undefined) => (x == null ? "–" : `${formatNumber(x)}\u00a0m²`);

/**
 * The four numbers a case's results lead with, on its results page and the Overview alike: ClA (its downforce or lift
 * over q), CdA and ClA/CdA from its total group, and the whole car's aero balance (front), with its centre of pressure.
 * Each part of a note is whole on a line ("± 0.00021 m²", "drift 0.8 %"), so a narrow tile breaks between them.
 * Doubled: a half model's, for the whole car.
 */
export function leadNumbers(doc: CaseResults, doubled: boolean): LeadNumber[] {
  const g = totalGroup(doc);
  const word = verticalWord(doc).toLowerCase();
  const n = lead(doc, doubled);
  const whole = (s: string) => s.replace(/ /g, "\u00a0");
  const parts = (...xs: (string | false | null | undefined)[]) =>
    xs.filter((x): x is string => typeof x === "string" && x !== "").join(" · ") || undefined;
  const pm = (s: Sure | null, unit = "") => s?.u != null && whole(`± ${uText(s.u)}${unit}`);
  const drift = (f: ResultForce | null | undefined) => f?.drift != null && whole(`drift ${driftText(f.drift)}`);
  const noQ: LeadWhy | undefined = doc.q == null ? "no-q" : undefined;
  const [lifts, drags] = [driftWarns(g?.vertical, doc), driftWarns(g?.drag, doc)];
  return [
    {
      label: `ClA (${word})`, value: areaText(n.cla?.value), warn: lifts,
      note: n.cla ? parts(pm(n.cla, "\u00a0m²"), drift(g?.vertical)) : undefined, why: n.cla ? undefined : noQ,
    },
    {
      label: "CdA", value: areaText(n.cda?.value), warn: drags,
      note: n.cda ? parts(pm(n.cda, "\u00a0m²"), drift(g?.drag)) : undefined, why: n.cda ? undefined : noQ,
    },
    {
      label: "ClA/CdA", value: formatNumber(n.eff?.value, 3), warn: lifts || drags,
      note: parts(pm(n.eff), `its ${word} over its drag`),
    },
    {
      label: "Aero balance (front)", value: n.front ? percentText(n.front.value) : "–", warn: false,
      note: n.front
        ? parts(n.front.u != null && whole(`± ${uText(n.front.u * 100)} points`),
          n.cop != null && `centre of pressure ${copText(n.cop)}`)
        : undefined,
      why: n.front ? undefined : doc.axles === undefined ? "old" : doc.axles === null ? "no-axles" : "not-worked-out",
    },
  ];
}

/** Its numbers on a list (the Results screen's): a half model's ClA and CdA doubled for the whole car, as its results
 *  page doubles them unless told otherwise. */
export const listLead = (doc: CaseResults): Lead => lead(doc, halfModel(doc));

/** The orders the Results screen can list its cases in: the newest first, as the engine lists them, or by one of the
 *  numbers their results lead with, the best first. A lift is a downforce below 0, so a car's that makes some sorts
 *  above a body's that lifts. */
export const SORTS = [
  { key: "newest", label: "Newest first" },
  { key: "downforce", label: "Most downforce first" },
  { key: "drag", label: "Least drag first" },
  { key: "ratio", label: "Most downforce for its drag first" },
  { key: "front", label: "Most on the front axle first" },
] as const;

export type SortKey = (typeof SORTS)[number]["key"];

/** The order an address's ?sort= asks for; the newest first for anything else. */
export const sortOf = (v: string | null | undefined): SortKey => SORTS.find((s) => s.key === v)?.key ?? "newest";

/** The number a case is sorted by, as the list shows it (a half model's doubled), the best the largest: its downforce
 *  over q (ClA, its lift's below 0), its drag's below 0 (the least drag first), its downforce over its drag, or its
 *  share on the front axle; null where it has none. */
function sortValue(doc: CaseResults, key: SortKey): number | null {
  const n = listLead(doc);
  const down = doc.axes.vertical === "downforce" ? 1 : -1;
  if (key === "downforce") return n.cla ? down * n.cla.value : null;
  if (key === "drag") return n.cda ? -n.cda.value : null;
  if (key === "ratio") return n.eff ? down * n.eff.value : null;
  if (key === "front") return n.front ? n.front.value : null;
  return null;
}

/** The cases in the order asked for: the newest first, as the engine lists them; else by its number, the best first,
 *  those without one last, and those that tie in the engine's order. */
export function sortCases(items: readonly CaseResults[], key: SortKey): CaseResults[] {
  if (key === "newest") return [...items];
  const keyed = items.map((doc, i) => ({ doc, i, v: sortValue(doc, key) }));
  keyed.sort((a, b) => (a.v == null || b.v == null
    ? Number(a.v == null) - Number(b.v == null) || a.i - b.i
    : b.v - a.v || a.i - b.i));
  return keyed.map((k) => k.doc);
}

/** The speeds the table starts with, in km/h: a small race car's, from a hairpin to its top speed. */
export const DEFAULT_SPEEDS = [40, 60, 80, 100];
export const SPEEDS_TEXT = DEFAULT_SPEEDS.join(", ");
export const MAX_SPEEDS = 8;
/** The fastest speed it takes, in km/h. */
export const TOP_SPEED = 400;
/** km/h in a m/s. */
export const KMH = 3.6;

/** The speeds typed, in km/h, between commas, semicolons or spaces: smallest first, each once; or what's wrong. */
export function parseSpeeds(text: string): { speeds: number[] } | { problem: string } {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return { problem: `Type a speed or more, in km/h: ${SPEEDS_TEXT}, say.` };
  const speeds: number[] = [];
  for (const p of parts) {
    const v = /^\d*\.?\d+$/.test(p) ? Number(p) : NaN;
    if (!Number.isFinite(v)) return { problem: `${p} isn't a speed: type numbers in km/h, with commas or spaces between.` };
    if (v <= 0 || v > TOP_SPEED) return { problem: `A speed is over 0 and up to ${TOP_SPEED}\u00a0km/h: ${p} isn't.` };
    if (!speeds.includes(v)) speeds.push(v);
  }
  if (speeds.length > MAX_SPEEDS) return { problem: `Up to ${MAX_SPEEDS} speeds: that's ${speeds.length}.` };
  return { speeds: speeds.sort((a, b) => a - b) };
}

/** Its forces at one speed. */
export interface SpeedRow {
  kmh: number;
  ms: number;
  /** its downforce or lift there, in N, in its own direction; null where it has none */
  vertical: number | null;
  /** its drag there, in N */
  drag: number;
  /** the power its drag takes there, in W */
  power: number;
  /** its run's own speed */
  own: boolean;
}

/** Its total group's forces at each speed (km/h) and at its run's own, smallest first: its run's means by the square
 *  of the speed (as they are while its coefficients don't change with it), times factor (2: a half model's, for the
 *  whole car). Null without its freestream speed or its drag. */
export function atSpeeds(doc: CaseResults, kmh: number[], factor = 1): SpeedRow[] | null {
  const g = totalGroup(doc);
  const U = doc.Uinf == null ? 0 : Math.abs(doc.Uinf);
  if (!g?.drag || !U) return null;
  const { drag, vertical } = g;
  const own = U * KMH;
  const near = (v: number) => Math.abs(v - own) < 0.05; // a speed typed as its own, to a tenth of a km/h
  const all = kmh.some(near) ? kmh : [...kmh, own].sort((a, b) => a - b);
  return all.map((v) => {
    const isOwn = near(v);
    const ms = isOwn ? U : v / KMH;
    const s = factor * (ms / U) ** 2;
    const d = drag.mean * s;
    return { kmh: isOwn ? own : v, ms, vertical: vertical ? vertical.mean * s : null, drag: d, power: d * ms, own: isOwn };
  });
}
