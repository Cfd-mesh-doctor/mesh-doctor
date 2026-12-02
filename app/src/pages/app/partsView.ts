// SPDX-License-Identifier: GPL-3.0-or-later
// A case's forces per part (GET /parts/{case}, API 1.33) as its Forces per part shows them (PartsForces.tsx): a half
// model's doubled for the whole car, as its results are; each part's share as a bar on its column's scale; the check
// of the model's sum against its run's own total as a badge and a line.
import type { Job, Parts, PartsGroup, PartsPatch } from "@/engine/types";
import { formatNumber } from "@/lib/format";
import type { Shown } from "./wallsView";

/** The newest parts job of case `name` (the jobs list is newest first). */
export const partsJobOf = (jobs: readonly Job[] | undefined, name: string) =>
  jobs?.find((j) => j.kind === "parts" && j.name === name);

/** How far the model's sum may be from its run's own total, as the engine checks it: an instant's 1 %, a mean's 5 %
 *  (it swings over the averaging, which the friction's forces don't follow exactly). */
export const CHECK = 0.01;
export const CHECK_MEAN = 0.05;

/** What its numbers are multiplied by: 2 for a half model (its mesh has one symmetry plane), doubled for the whole car
 *  as its results are, unless `doubled` is false; else 1. Shares are as they are either way. */
export const partsFactor = (doc: Parts, doubled = true) => (doubled && !doc.axes.whole ? 2 : 1);

/** The engine's warning that a half model's forces are the half's, which the card says itself once it doubles them. */
const isHalfWarning = (w: string) => /symmetry plane/.test(w) && /double them/.test(w);

/** Its warnings as the card shows them: the half model's left out once its numbers are doubled. */
export const partsWarnings = (doc: Parts, factor: number) =>
  factor === 2 ? doc.warnings.filter((w) => !isHalfWarning(w)) : doc.warnings;

/** A force in N, or a CdA or ClA in m², with a true minus sign. */
export const signed = (x: number | null | undefined, digits = 4) => formatNumber(x, digits).replace(/^-/, "\u2212");

/** A share of the model's force (a fraction) in %: "–" where the engine leaves it out. */
export const shareText = (x: number | null | undefined) =>
  x == null ? "–" : `${signed(Math.abs(x) < 1e-9 ? 0 : x * 100, 3)}\u00a0%`;

/** The vertical force's name, as its results call it. */
export const verticalWord = (doc: Parts) => (doc.axes.vertical === "downforce" ? "Downforce" : "Lift");

/** A column's scale for its bars: from its lowest share or 0 to its highest or 1 (100 %), so a part's bar is as long
 *  as its share when every share is from 0 to 100 %, and one pushing the other way reaches left of the zero line. */
export interface Scale { lo: number; hi: number }
export function shareScale(shares: readonly (number | null)[]): Scale {
  const known = shares.filter((s): s is number => s != null && Number.isFinite(s));
  return { lo: Math.min(0, ...known), hi: Math.max(1, ...known) };
}

/** Where a share's bar starts and how wide it is on `scale`, in % of the track, and where its zero line is. */
export function barOf(share: number, { lo, hi }: Scale): { left: number; width: number; zero: number } {
  const at = (v: number) => ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * 100;
  const zero = at(0);
  const end = at(share);
  return { left: Math.min(zero, end), width: Math.abs(end - zero), zero };
}

/** The share of a part's drag that is the friction's (viscous), the rest being the pressure's: null without drag. */
export const frictionShare = (g: Pick<PartsGroup, "drag" | "viscous">) =>
  Math.abs(g.drag) > 1e-12 ? g.viscous.drag / g.drag : null;

/** Each part's walls as the doc lists them, in its mesh's order. */
export const wallsOf = (doc: Parts, g: PartsGroup): PartsPatch[] =>
  doc.patches.filter((p) => g.patches.includes(p.name));

/** The walls it works out that aren't of its model (a ground, a road or a tunnel): listed, never counted. */
export const notModel = (doc: Parts) => doc.patches.filter((p) => !p.model);

/** How far the model's sum is from its run's own total, in words: under 0.01 % reads as such. */
export const offText = (off: number) => (off < 1e-4 ? "under 0.01\u00a0%" : `${formatNumber(off * 100, 2)}\u00a0%`);

/** The check of the model's sum against its run's own total as a badge: whether they agree, within 1 % (5 % for a
 *  mean flow), or how far apart they are; null without its run's total. */
export function partsBadge(doc: Parts): Shown | null {
  const off = doc.run?.off;
  if (doc.run == null || off == null) return null;
  return off <= (doc.run.over === "mean" ? CHECK_MEAN : CHECK)
    ? { label: "Matches its run", tone: "success" }
    : { label: `${offText(off)} off its run`, tone: "warning" };
}
