// SPDX-License-Identifier: GPL-3.0-or-later
// A case's wall layers in words (GET /walls/{case}, API 1.29), for its own page: each wall's state as a badge, the
// card's in one (the worst of its walls'), and what its snappyHexMeshDict asks of the layers' thickness, in the
// engine's own words (meshdoctor walls' "asked for" line).
import type { BadgeTone } from "@/components/ui/badge";
import type { WallPatch, Walls } from "@/engine/types";
import { formatNumber } from "@/lib/format";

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
    : s.relativeSizes === false ? `${mmText(x)} mm` : formatNumber(x, 3));
  const parts: string[] = [];
  if (s.expansionRatio != null) parts.push(`each layer ${formatNumber(s.expansionRatio, 3)} times as thick as the one under it`);
  if (s.firstLayerThickness != null) parts.push(`the one at the wall ${size(s.firstLayerThickness)}`);
  if (s.finalLayerThickness != null) parts.push(`the outermost ${size(s.finalLayerThickness)}`);
  if (s.thickness != null) parts.push(`all of them ${size(s.thickness)}`);
  if (s.minThickness != null) parts.push(`none where all of them would be under ${size(s.minThickness)}`);
  return parts.join("; ");
}
