// SPDX-License-Identifier: GPL-3.0-or-later
// Several force groups on one chart: each one's running mean as the chart draws a swinging force's, and the groups
// as a chart's label names them.
import { describe, expect, it } from "vitest";
import { meanWidth, runningMean } from "@/components/charts/scale";
import { groupsText, runningLine } from "./forceGroups";

describe("several force groups on one chart", () => {
  it("gives a force's running mean as the chart draws one, leaving out what isn't a number", () => {
    const t = Array.from({ length: 40 }, (_, i) => i * 10);
    const y = t.map((_, i) => (i === 7 ? null : 5 + Math.sin(i)));
    const line = runningLine(t, y);
    const pts = t.flatMap((x, i) => (y[i] == null ? [] : [[x, y[i]!] as [number, number]]));
    expect(line.x).toEqual(pts.map((p) => p[0]));
    expect(line.y).toEqual(runningMean(pts, meanWidth(pts.length)).map((p) => p[1]));
    expect(line.x).not.toContain(70);
    expect(runningLine([], [])).toEqual({ x: [], y: [] });
    // out of order, as a restarted run's may be: in order of x
    expect(runningLine([2, 1], [4, 3]).x).toEqual([1, 2]);
  });

  it("names up to three groups, and more by how many", () => {
    expect(groupsText(["wing"])).toBe("wing");
    expect(groupsText(["wing", "floor"])).toBe("wing and floor");
    expect(groupsText(["wing", "floor", "nose"])).toBe("wing, floor and nose");
    expect(groupsText(["a", "b", "c", "d"])).toBe("4 groups");
  });
});
