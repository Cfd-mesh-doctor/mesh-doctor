// SPDX-License-Identifier: GPL-3.0-or-later
// A case's y+ in words: the range a treatment needs, the card's badge (the worst of its walls'), a case's newest
// yplus job, and its results' warning of the walls out of range, with whether its y+ is of a time before theirs.
import { describe, expect, it } from "vitest";
import recorded from "@/demo/yplus.json";
import type { Job, YPlus } from "@/engine/types";
import { areaText, rangeText, yplusBadge, yplusBehind, yplusJobOf, yplusWalls, yplusWarning } from "./yplusView";

const COARSE = (recorded as unknown as Record<string, YPlus>)["ahmed-25-coarse"]!;
const wall = (name: string, state: YPlus["patches"][number]["state"]) => ({ ...COARSE.patches[1]!, name, state });

describe("a case's y+ in words", () => {
  it("says the range a wall's treatment needs", () => {
    expect(rangeText({ from: 30, to: 300 })).toBe("30 to 300");
    expect(rangeText({ from: 0, to: 300 })).toBe("under 300");
    expect(rangeText({ from: 0, to: 1 })).toBe("under 1");
    expect(rangeText(null)).toBe("–");
    expect([areaText(76.75), areaText(null)]).toEqual(["76.8\u00a0%", "–"]);
  });

  it("badges the worst of its walls, leaving out one with no faces or no range to judge it by", () => {
    const of = (...states: YPlus["patches"][number]["state"][]) =>
      yplusBadge({ ...COARSE, patches: states.map((s, i) => wall(`w${i}`, s)) });
    expect(of("good", "fair", "poor", "poor")).toEqual({ label: "2 of 4 out of range", tone: "danger" });
    expect(of("good", "fair", "unknown")).toEqual({ label: "1 of 2 partly in range", tone: "warning" });
    expect(of("good", "good", "empty")).toEqual({ label: "All in range", tone: "success" });
    expect(of("poor")).toEqual({ label: "Out of range", tone: "danger" });
    expect(of("unknown", "empty")).toBeNull();
    expect(yplusWalls({ ...COARSE, patches: [wall("a", "good"), wall("b", "empty")] }).map((p) => p.name)).toEqual(["a"]);
  });

  it("finds a case's newest yplus job: the jobs list is newest first", () => {
    const job = (id: string, kind: string, name: string) => ({ id, kind, name }) as Job;
    const jobs = [job("3", "solve", "wing"), job("2", "yplus", "wing"), job("1", "yplus", "wing"), job("0", "yplus", "flap")];
    expect(yplusJobOf(jobs, "wing")?.id).toBe("2");
    expect(yplusJobOf(jobs, "body")).toBeUndefined();
  });

  it("warns its results of the walls out of range, those out on most of their area first, each with its share in range", () => {
    const docs = recorded as unknown as Record<string, YPlus>;
    const why = ": there the first cells are thinner or taller than the wall treatment assumes, which moves the shear, "
      + "the drag and where the flow leaves the wall. Wall y+, below, has each wall's.";
    expect(yplusWarning(COARSE)).toBe(`Wall y+ is out of range on part of ground (76.8\u00a0% of its area in range)${why}`);
    expect(yplusWarning(docs["ahmed-25-medium"]!)).toBe(
      `Wall y+ is out of range on part of ground (76.1\u00a0% of its area in range) and ahmed (79\u00a0%)${why}`);
    expect(yplusWarning(docs.pitzDaily!)).toBe(
      `Wall y+ is out of range on most of upperWall (0\u00a0% of its area in range) and lowerWall (0\u00a0%)${why}`);
    const mixed = { ...COARSE, patches: [{ ...wall("wing", "fair"), inRange: 70 }, { ...wall("flap", "poor"), inRange: 12 },
      wall("body", "good"), wall("spare", "empty")] };
    expect(yplusWarning(mixed)).toBe(
      `Wall y+ is out of range on most of flap (12\u00a0% of its area in range) and on part of wing (70\u00a0%)${why}`);
    expect(yplusWarning({ ...COARSE, patches: [wall("a", "good"), wall("b", "unknown"), wall("c", "empty")] })).toBeNull();
  });

  it("says when a y+ is of a time before its results' window ends: worked out before the run went on", () => {
    expect([yplusBehind(COARSE, 3000), yplusBehind(COARSE, 2000), yplusBehind(COARSE, null)]).toEqual([true, false, false]);
    expect([yplusBehind({ ...COARSE, time: "0.4" }, 0.5), yplusBehind({ ...COARSE, time: "0.5" }, 0.5)]).toEqual([true, false]);
  });
});
