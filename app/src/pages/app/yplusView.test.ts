// SPDX-License-Identifier: GPL-3.0-or-later
// A case's y+ in words: the range a treatment needs, the card's badge (the worst of its walls'), and a case's newest
// yplus job.
import { describe, expect, it } from "vitest";
import recorded from "@/demo/yplus.json";
import type { Job, YPlus } from "@/engine/types";
import { areaText, rangeText, yplusBadge, yplusJobOf, yplusWalls } from "./yplusView";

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
});
