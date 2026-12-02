// SPDX-License-Identifier: GPL-3.0-or-later
// A case's wall layers in words (GET /walls/{case}, API 1.29), for its own page: each wall's state as a badge, the
// card's in one (the worst of its walls'), and what its snappyHexMeshDict asks of the layers' thickness, in the
// engine's own words (meshdoctor walls' "asked for" line); each wall's first layer and the y+ it gives by a flat-plate
// estimate before a run, against the range its wall treatment needs, with the plate it comes from (API 1.32); and for
// the Solve dialogs, what they say before a first solve.
import type { BadgeTone } from "@/components/ui/badge";
import type { WallPatch, Walls } from "@/engine/types";
import { formatNumber } from "@/lib/format";
import { inWords } from "@/report/measures";

export interface Shown { label: string; tone: BadgeTone }

/** Each wall's state, as the engine says it: full is at least 90 % of the layers asked for and 60 % of the thickness;
 *  thin, fewer or thinner; missing, under half the layers asked for; none, no layers grew; empty, a patch with no
 *  faces. */
export const WALL_STATES: Record<WallPatch["state"], Shown> = {
  full: { label: "Grew", tone: "success" },
  thin: { label: "Thin", tone: "warning" },
  missing: { label: "Mostly missing", tone: "danger" },
  none: { label: "None grew", tone: "danger" },
  empty: { label: "No faces", tone: "neutral" },
};

/** The walls a table lists: each patch that asked for layers and has faces. */
export const wallsOf = (doc: Walls): WallPatch[] => doc.patches.filter((p) => p.state !== "empty");

/** The card's badge: how many of its walls have layers missing (none grew, or under half), else how many are thin,
 *  else that all grew; null without a table. */
export function wallsBadge(doc: Walls): Shown | null {
  const walls = wallsOf(doc);
  if (doc.state !== "added" || !walls.length) return null;
  const n = walls.length;
  const count = (k: number, word: string) => (k < n ? `${k} of ${n} ${word}`
    : n > 1 ? `All ${word}` : word.charAt(0).toUpperCase() + word.slice(1));
  const missing = walls.filter((p) => p.state === "none" || p.state === "missing").length;
  if (missing) return { label: count(missing, "missing"), tone: "danger" };
  const thin = walls.filter((p) => p.state === "thin").length;
  if (thin) return { label: count(thin, "thin"), tone: "warning" };
  return { label: count(n, "grew"), tone: "success" };
}

/** A thickness in m as mm, to 3 figures. */
export function mmText(m: number | null | undefined): string {
  return m == null ? "–" : formatNumber(m * 1000, 3);
}

/** What its snappyHexMeshDict asks of the layers' thickness, as `meshdoctor walls` says it (walls.ask_line): each
 *  setting it gives, the sizes as shares of the cell size with relativeSizes on, else in mm; "" when it says none. */
export function askLine(s: Walls["settings"]): string {
  if (!s) return "";
  const size = (x: number) => (s.relativeSizes === true ? `${formatNumber(x, 3)} of the cell size`
    : s.relativeSizes === false ? `${mmText(x)}\u00a0mm` : formatNumber(x, 3));
  const parts: string[] = [];
  if (s.expansionRatio != null) parts.push(`each layer ${formatNumber(s.expansionRatio, 3)} times as thick as the one under it`);
  if (s.firstLayerThickness != null) parts.push(`the one at the wall ${size(s.firstLayerThickness)}`);
  if (s.finalLayerThickness != null) parts.push(`the outermost ${size(s.finalLayerThickness)}`);
  if (s.thickness != null) parts.push(`all of them ${size(s.thickness)}`);
  if (s.minThickness != null) parts.push(`none where all of them would be under ${size(s.minThickness)}`);
  return parts.join("; ");
}

/** A wall's y+ estimated before a run, to 3 figures: "83"; "–" with none. */
export const estimateValue = (p: WallPatch) => formatNumber(p.yplus, 3);

/** Which edge of the range its treatment needs a wall's estimated y+ is past, in words: "under 30", "over 300"; ""
 *  in range or with none. */
export function pastEdge(p: WallPatch): string {
  if (!p.range || !p.fits || p.fits === "in" || p.yplus == null) return "";
  return p.fits === "under" ? `under ${formatNumber(p.range.from, 3)}` : `over ${formatNumber(p.range.to, 3)}`;
}

/** Why a wall has no y+ estimate when the way it moves is why: "Moving" (a rolling road, a turning wheel), "Slips";
 *  "" otherwise. */
export const motionWord = (p: WallPatch) => (p.motion === "moving" ? "Moving" : p.motion === "slip" ? "Slips" : "");

/** A wall's estimated y+ in a phone's card: "first layer 0.788 mm, y+ about 83", with the edge it is past ("y+ about
 *  420, over 300"), or why it has none ("first layer 5.51 mm, moving"); "" without a first layer (an engine older
 *  than API 1.32, or layers that didn't grow). */
export function estimateFact(p: WallPatch): string {
  if (p.firstLayer == null) return "";
  const first = `first layer ${mmText(p.firstLayer)}\u00a0mm`;
  if (p.yplus != null) {
    const edge = pastEdge(p);
    return `${first}, y+ about ${estimateValue(p)}${edge ? `, ${edge}` : ""}`;
  }
  const why = motionWord(p).toLowerCase();
  return why ? `${first}, ${why}` : first;
}

/** Whether the engine gives first layers and y+ estimates (API 1.32): its walls have them, or its plate's note. */
export const hasEstimates = (doc: Walls) => doc.estimate !== undefined || doc.patches.some((p) => "firstLayer" in p);

/** A kinematic viscosity to 3 figures, in as few as it needs: "1.5e-5". */
export const nuText = (nu: number) => Number(nu.toPrecision(3)).toExponential();

/** The flat plate a case's y+ estimates come from, in a line: its length (and whose it is), its speed and viscosity,
 *  and the shear velocity its skin friction gives; or why no wall has an estimate, in the engine's words; "" from an
 *  engine older than API 1.32. */
export function plateLine(doc: Walls): string {
  const p = doc.estimate;
  if (!p) return doc.estimateNote ?? "";
  const whose = p.lengthFrom === "lRef" ? "its lRef" : "its wing's chord";
  return `Estimated y+: from a flat plate ${formatNumber(p.length, 3)}\u00a0m long (${whose}) at `
    + `${formatNumber(p.speed, 3)}\u00a0m/s, with \u03bd ${nuText(p.nu)}\u00a0m²/s, so u\u03c4 ${formatNumber(p.uTau, 3)}\u00a0m/s.`;
}

/** What a case's estimated y+ says before its first solve: the walls whose estimate is out of the range their wall
 *  treatment needs, each with its value and the edge it is past, and which way the first layer would suit them
 *  better; else the walls in range, each with its value; null with none. */
function estimateWords(walls: WallPatch[]): { out: boolean; text: string } | null {
  const est = walls.filter((p) => p.yplus != null && p.range && p.fits);
  if (!est.length) return null;
  const out = est.filter((p) => p.fits !== "in");
  if (!out.length) {
    return { out: false, text: `By a flat-plate estimate, its y+ is in the range its wall treatment needs on `
      + `${inWords(est.map((p) => `${p.name} (about ${estimateValue(p)})`))}.` };
  }
  const over = out.some((p) => p.fits === "over");
  const under = out.some((p) => p.fits === "under");
  const them = out.length === 1 ? "it" : "them";
  const way = over && under ? `a thinner first layer where it is over, and a thicker one where it is under, would suit ${them} better`
    : `a ${over ? "thinner" : "thicker"} first layer would suit ${them} better`;
  return { out: true, text: `By a flat-plate estimate, its y+ is out of the range its wall treatment needs on `
    + `${inWords(out.map((p) => `${p.name} (about ${estimateValue(p)}, ${pastEdge(p)})`))}: ${way}.` };
}

/** What a case's wall layers say before its first solve (the Solve dialogs), the worst first: a warning naming the
 *  walls where they are missing (none grew, or under half of those asked for), each with how many grew of how many;
 *  else a note of the walls where they are thin, with the share of the thickness; else that they grew; then what its
 *  first layer's y+ estimate says (API 1.32), a warning where it is out of range; null without a table (no log,
 *  layers off, none asked for, snappyHexMesh still at it). */
export interface LayersNote { tone: "ok" | "warn" | "info"; text: string }
export function layersNote(doc: Walls): LayersNote | null {
  const note = layersOwnNote(doc);
  const est = note && estimateWords(wallsOf(doc));
  if (!note || !est) return note;
  return { tone: est.out ? "warn" : note.tone, text: `${note.text} ${est.text}` };
}

function layersOwnNote(doc: Walls): LayersNote | null {
  const walls = wallsOf(doc);
  if (doc.state !== "added" || !walls.length) return null;
  const grew = (p: WallPatch) =>
    `${p.layers === 0 ? "none" : formatNumber(p.layers, 3)}${p.asked != null ? ` of ${p.asked}` : ""} grew`;
  const missing = walls.filter((p) => p.state === "none" || p.state === "missing");
  if (missing.length) {
    return {
      tone: "warn",
      text: `Its wall layers are missing on ${inWords(missing.map((p) => `${p.name} (${grew(p)})`))}: there the cells `
        + "at the wall are the mesh's own, not thin layers along it, so y+ is whatever their size makes it, and the "
        + `forces on ${missing.length === 1 ? "that wall are" : "those walls are"} less sure.`,
    };
  }
  const thin = walls.filter((p) => p.state === "thin");
  if (thin.length) {
    const of = (p: WallPatch) => (p.percent != null ? `, ${formatNumber(p.percent, 3)}\u00a0% of the thickness asked for` : "");
    return { tone: "info", text: `Its wall layers are thin on ${inWords(thin.map((p) => `${p.name} (${grew(p)}${of(p)})`))}.` };
  }
  const n = walls.length;
  const on = n === 1 ? "its wall" : n === 2 ? "both its walls" : `all ${n} of its walls`;
  const all = doc.percent != null ? `: ${formatNumber(doc.percent, 3)}\u00a0% of the thickness asked for` : "";
  return { tone: "ok", text: `Its wall layers grew on ${on}${all}.` };
}
