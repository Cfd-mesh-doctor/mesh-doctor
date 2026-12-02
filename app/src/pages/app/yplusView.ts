// SPDX-License-Identifier: GPL-3.0-or-later
// A case's y+ in words (GET /yplus/{case}, API 1.30), for its own page: each wall's state and treatment as the engine
// says them, the y+ its treatment needs, the card's badge (the worst of its walls'), and the newest yplus job of a case.
import type { Job, YPlus, YPlusPatch } from "@/engine/types";
import { formatNumber } from "@/lib/format";
import type { Shown } from "./wallsView";

/** Each wall's state, as the engine judges it: good, at least 90 % of its area in the range its treatment needs; fair,
 *  at least half; poor, less; unknown, no range to judge it by; empty, a patch with no faces. */
export const YPLUS_STATES: Record<YPlusPatch["state"], Shown> = {
  good: { label: "In range", tone: "success" },
  fair: { label: "Partly in range", tone: "warning" },
  poor: { label: "Out of range", tone: "danger" },
  unknown: { label: "No range", tone: "neutral" },
  empty: { label: "No faces", tone: "neutral" },
};

/** A wall's treatment, from nut's condition on it. */
export const TREATMENTS: Record<YPlusPatch["treatment"], string> = {
  "wall-functions": "Wall functions",
  spalding: "Spalding's wall function",
  "low-re": "Resolved to the wall",
  laminar: "Laminar",
  unknown: "Not known",
};

/** The y+ a treatment needs, in words: "30 to 300", "under 300", "under 1"; "–" with none. */
export function rangeText(r: YPlusPatch["range"]): string {
  if (!r) return "–";
  return r.from > 0 ? `${formatNumber(r.from, 3)} to ${formatNumber(r.to, 3)}` : `under ${formatNumber(r.to, 3)}`;
}

/** A y+ to 3 figures, "–" for none. */
export const yplusText = (v: number | null | undefined) => formatNumber(v, 3);

/** A share of a wall's area, given in %, to 3 figures: "76.8 %"; "–" for none. */
export const areaText = (v: number | null | undefined) => (v == null ? "–" : `${formatNumber(v, 3)}\u00a0%`);

/** The walls a table lists: each patch with faces. */
export const yplusWalls = (doc: YPlus): YPlusPatch[] => doc.patches.filter((p) => p.state !== "empty");

/** The card's badge: how many of its walls are out of range, else partly in range, else that all are; null with no
 *  wall it can judge. */
export function yplusBadge(doc: YPlus): Shown | null {
  const walls = yplusWalls(doc).filter((p) => p.state !== "unknown");
  if (!walls.length) return null;
  const n = walls.length;
  const count = (k: number, word: string) => (k < n ? `${k} of ${n} ${word}`
    : n > 1 ? `All ${word}` : word.charAt(0).toUpperCase() + word.slice(1));
  const poor = walls.filter((p) => p.state === "poor").length;
  if (poor) return { label: count(poor, "out of range"), tone: "danger" };
  const fair = walls.filter((p) => p.state === "fair").length;
  if (fair) return { label: count(fair, "partly in range"), tone: "warning" };
  return { label: count(n, "in range"), tone: "success" };
}

/** The newest yplus job of case `name` (the jobs list is newest first). */
export const yplusJobOf = (jobs: readonly Job[] | undefined, name: string) =>
  jobs?.find((j) => j.kind === "yplus" && j.name === name);
