// SPDX-License-Identifier: GPL-3.0-or-later
// A case's own page: its address, its repair runs in order, and the cases Mesh Doctor made from it.
import { describe, expect, it } from "vitest";
import type { RepairSummary } from "@/engine/types";
import { casePath, caseRepairs, madeFromCase } from "./caseView";

const repair = (name: string, source: string, finished: string | null) =>
  ({ name, source, finished, verdict: null }) as unknown as RepairSummary;

describe("a case's own page", () => {
  it("has its name in its address, as one part", () => {
    expect(casePath("ahmed-25-medium")).toBe("/cases/ahmed-25-medium");
    expect(casePath("wing v2/old")).toBe("/cases/wing%20v2%2Fold");
  });

  it("lists its own repair runs, the latest finished first and the unfinished last", () => {
    const runs = [
      repair("wing-old", "~/cases/wing", "2026-11-20T10:00:00Z"),
      repair("bracket-fix", "~/cases/bracket", "2026-11-22T10:00:00Z"),
      repair("wing-running", "~/cases/wing", null),
      repair("wing-new", "~/runs/wing/", "2026-11-21T10:00:00Z"),
    ];
    expect(caseRepairs(runs, "wing").map((r) => r.name)).toEqual(["wing-new", "wing-old", "wing-running"]);
    expect(caseRepairs(runs, "nothing")).toEqual([]);
    expect(caseRepairs(undefined, "wing")).toEqual([]);
  });

  it("finds the copies of it and the transient runs of its solve, by name, and nothing a template made", () => {
    const made = {
      "wing-copy-2": { copyOf: "wing" }, "wing-copy": { copyOf: "wing" }, "wing-tr": { transientOf: "wing" },
      "other-copy": { copyOf: "other" }, "ahmed-25-coarse": { template: "ahmed-body" },
    };
    expect(madeFromCase(made, "wing")).toEqual({ copies: ["wing-copy", "wing-copy-2"], transient: ["wing-tr"] });
    expect(madeFromCase(made, "ahmed-25-coarse")).toEqual({ copies: [], transient: [] });
    expect(madeFromCase(undefined, "wing")).toEqual({ copies: [], transient: [] });
  });
});
