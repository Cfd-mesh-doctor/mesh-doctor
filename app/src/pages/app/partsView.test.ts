// SPDX-License-Identifier: GPL-3.0-or-later
// Forces per part as its card reads them (API 1.33), on the demo's recorded docs: a half model doubled for the whole
// car, the engine's warning of it left out once it is, the shares in % and as bars on their column's scale (one
// pushing the other way reaching left of the zero line), the friction's share of a part's drag, and the check against
// its run's own total as a badge: within 1 % at a written time, 5 % for a mean flow.
import { describe, expect, it } from "vitest";
import recorded from "@/demo/parts.json";
import type { Job, Parts } from "@/engine/types";
import {
  barOf, frictionShare, notModel, offText, partsBadge, partsFactor, partsJobOf, partsWarnings, shareScale, shareText,
  signed, verticalWord, wallsOf,
} from "./partsView";

const docs = recorded as unknown as Record<string, Parts>;
const coarse = docs["ahmed-25-coarse"]!;
const pitz = docs.pitzDaily!;

describe("forces per part, as its card reads them", () => {
  it("doubles a half model for the whole car unless told not to, and leaves the engine's warning of it out once it does", () => {
    expect([partsFactor(coarse), partsFactor(coarse, false), partsFactor(pitz)]).toEqual([2, 1, 1]);
    expect(coarse.warnings).toHaveLength(1);
    expect(partsWarnings(coarse, 2)).toEqual([]);
    expect(partsWarnings(coarse, 1)).toEqual(coarse.warnings);
  });

  it("writes shares in % with a true minus, and the vertical force as its results name it", () => {
    expect(pitz.groups.map((g) => [shareText(g.dragShare), shareText(g.verticalShare)])).toEqual([
      ["39.6\u00a0%", "1,086\u00a0%"],
      ["60.4\u00a0%", "\u2212986\u00a0%"],
    ]);
    expect([shareText(null), shareText(1), shareText(-1e-12)]).toEqual(["–", "100\u00a0%", "0\u00a0%"]);
    expect([signed(-8.45459e-4), signed(15.2974), signed(null)]).toEqual(["\u22128.455e-4", "15.3", "–"]);
    expect([verticalWord(coarse), verticalWord({ ...coarse, axes: { ...coarse.axes, vertical: "downforce" } })])
      .toEqual(["Lift", "Downforce"]);
  });

  it("draws each share as a bar on its column's scale: from 0 to 100 %, or wider with the zero line inside", () => {
    expect(shareScale([0.4, 0.6, null])).toEqual({ lo: 0, hi: 1 });
    expect(barOf(0.4, { lo: 0, hi: 1 })).toEqual({ left: 0, width: 40, zero: 0 });
    const scale = shareScale(pitz.groups.map((g) => g.verticalShare));
    expect(scale).toEqual({ lo: -9.858, hi: 10.86 });
    const [up, down] = pitz.groups.map((g) => barOf(g.verticalShare!, scale));
    expect(up!.zero).toBeCloseTo(47.58, 2);
    expect([up!.left, up!.left + up!.width]).toEqual([up!.zero, 100]);
    expect([down!.left, down!.left + down!.width]).toEqual([0, down!.zero]);
    expect(barOf(5, { lo: 0, hi: 1 }).width).toBe(100); // never past its track
  });

  it("gives the friction's share of a part's drag, its walls, and the walls not of its model", () => {
    const g = coarse.groups[0]!;
    expect(frictionShare(g)).toBeCloseTo(2.49771 / 15.2974, 6);
    expect(frictionShare({ drag: 0, viscous: g.viscous })).toBeNull();
    expect(wallsOf(coarse, g).map((p) => p.name)).toEqual(["ahmed"]);
    expect(notModel(coarse).map((p) => p.name)).toEqual(["ground"]);
    expect(notModel(pitz)).toEqual([]);
  });

  it("badges the check against its run's own total: within 1 % at a written time, 5 % for a mean flow", () => {
    expect(partsBadge(coarse)).toEqual({ label: "Matches its run", tone: "success" });
    expect(partsBadge(pitz)).toBeNull();
    const off = (o: number, over: "time" | "mean") => ({ ...coarse, run: { ...coarse.run!, over, off: o } });
    expect(partsBadge(off(0.012, "time"))).toEqual({ label: "1.2\u00a0% off its run", tone: "warning" });
    expect(partsBadge(off(0.03, "mean"))).toEqual({ label: "Matches its run", tone: "success" });
    expect(partsBadge(off(0.062, "mean"))).toEqual({ label: "6.2\u00a0% off its run", tone: "warning" });
    expect([offText(1.8e-6), offText(0.0123)]).toEqual(["under 0.01\u00a0%", "1.2\u00a0%"]);
  });

  it("finds a case's newest parts job, never another kind's or another case's", () => {
    const job = (id: string, kind: string, name: string) => ({ id, kind, name }) as unknown as Job;
    const jobs = [job("3", "yplus", "wing"), job("2", "parts", "body"), job("1", "parts", "wing")];
    expect(partsJobOf(jobs, "wing")?.id).toBe("1");
    expect(partsJobOf(jobs, "nose")).toBeUndefined();
    expect(partsJobOf(undefined, "wing")).toBeUndefined();
  });
});
