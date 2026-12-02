// SPDX-License-Identifier: GPL-3.0-or-later
// A case's force charts with several groups (ForceCharts.tsx): each group's running mean, as a chart draws a
// swinging force's, and the groups as a chart's label names them.
import { meanWidth, runningMean, type Pt } from "@/components/charts/scale";

/** A force's running mean over the run, as a chart draws a swinging force's (meanWidth values in a row): a chart of
 *  several groups draws each one's. */
export function runningLine(t: readonly number[], y: readonly (number | null | undefined)[]): { x: number[]; y: number[] } {
  const pts: Pt[] = [];
  t.forEach((x, i) => {
    const v = y[i];
    if (Number.isFinite(x) && typeof v === "number" && Number.isFinite(v)) pts.push([x, v]);
  });
  if (pts.some((p, i) => i > 0 && p[0] < pts[i - 1]![0])) pts.sort((a, b) => a[0] - b[0]);
  const mean = pts.length ? runningMean(pts, meanWidth(pts.length)) : [];
  return { x: mean.map((p) => p[0]), y: mean.map((p) => p[1]) };
}

/** Groups as a chart's label names them: up to three by name, else how many. */
export function groupsText(names: readonly string[]): string {
  if (names.length > 3) return `${names.length} groups`;
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
