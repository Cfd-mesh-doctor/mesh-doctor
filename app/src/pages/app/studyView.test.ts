// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import type { Template } from "@/engine/types";
import { studyDoc } from "@/test/studies";
import type { TemplateSetting } from "./caseStart";
import {
  areaWithNoise, canGoOn, caseOfStudy, cellWithNoise, checkStudyName, columnDecimals, curve, groupsOf, isMade, noiseText,
  parseValues, peakText, settingAt, solvedText, spanText, stateText, studyCommand, suggestStudyName, suggestValues,
  valuesText, wholeProblem, xDomain, yDomain,
} from "./studyView";

/** A no-break space, as the app joins a number and its unit: "~" in an expected string. */
const nb = (s: string) => s.replaceAll("~", String.fromCharCode(160));

const CLEARANCE: TemplateSetting = {
  name: "clearance", label: "Ground clearance", unit: "mm", default: 50, min: 20, max: 200,
  about: "the wing's lowest point above the road",
};
const AOA: TemplateSetting = { name: "aoa", label: "Wing angle", unit: "°", default: 6, min: 0, max: 15, about: "its angle" };

describe("a study in words", () => {
  it("says its values with their unit, in short, and how many cases are solved", () => {
    expect(valuesText([30, 40, 50, 60, 80], "mm")).toBe(nb("30, 40, 50, 60 and 80~mm"));
    expect(valuesText([0, 6], "°")).toBe("0 and 6°");
    expect(spanText([80, 30, 50], "mm")).toBe(nb("3 values, 30 to 80~mm"));
    expect(solvedText(studyDoc().points)).toBe("3 of 5 solved");
  });

  it("says what its state means, and goes on only when it ended with a case left", () => {
    const s = studyDoc();
    expect(stateText(s)).toBe("A Stop on one of its runs ended it there: going on with it solves the rest.");
    expect(stateText({ ...s, state: "running", step: "rh-4 (4 of 5): solving" })).toBe("rh-4 (4 of 5): solving");
    expect(stateText({ ...s, state: "done" })).toBe("Done: each of its 5 cases is solved to iteration 2,000.");
    const failed = { ...s, state: "failed" as const, points: s.points.map((p, i) => ({ ...p, state: i === 3 ? "failed" as const : "done" as const })) };
    expect(stateText(failed)).toBe("It went through every case and one failed: going on with it tries it again.");
    expect([canGoOn(s), canGoOn(failed), canGoOn({ ...s, state: "running" }), canGoOn({ ...s, state: "waiting" })])
      .toEqual([true, true, false, false]);
    expect(canGoOn({ ...s, state: "done", points: s.points.map((p) => ({ ...p, state: "done" as const })) })).toBe(false);
  });
});

describe("a study's case", () => {
  it("is the study's, with its place in the order solved and the nearest case made either side by value", () => {
    const rh = studyDoc();
    const two = caseOfStudy([rh], "rh-2")!;
    expect([two.study.name, two.k, two.n, two.point.value, two.lower?.case, two.higher?.case])
      .toEqual(["rh", 2, 5, 40, "rh-1", "rh-3"]);
    // rh-4 (60 mm) stopped part way; rh-5 (80 mm) waits, not made yet, so there is none above it to step to.
    const four = caseOfStudy([rh], "rh-4")!;
    expect([four.k, four.lower?.case, four.higher]).toEqual([4, "rh-3", null]);
    expect(caseOfStudy([rh], "rh-1")!.lower).toBeNull();
    expect(caseOfStudy([rh], "wing")).toBeNull();
    expect(caseOfStudy(undefined, "rh-1")).toBeNull();
  });

  it("steps by value, not by name, for values solved out of their order", () => {
    const done = (k: number, value: number) =>
      ({ value, case: `rh-${k}`, state: "done" as const, iteration: 2000, error: null, forces: null, why: null });
    const rh = studyDoc({ values: [50, 30, 40], points: [done(1, 50), done(2, 30), done(3, 40)] });
    const first = caseOfStudy([rh], "rh-1")!;
    expect([first.k, first.n, first.lower?.case, first.higher]).toEqual([1, 3, "rh-3", null]);
    const second = caseOfStudy([rh], "rh-2")!;
    expect([second.lower, second.higher?.case]).toEqual([null, "rh-3"]);
  });

  it("is made once it isn't waiting, or waits to go on with its iteration; and says its value in words", () => {
    expect(isMade({ state: "waiting", iteration: null })).toBe(false);
    expect(isMade({ state: "waiting", iteration: 812 })).toBe(true);
    expect(isMade({ state: "running", iteration: null })).toBe(true);
    expect(settingAt(studyDoc(), 40)).toBe(nb("ground clearance 40~mm"));
    expect(settingAt({ label: "Wing angle", unit: "°" }, 6)).toBe("wing angle 6°");
  });
});

describe("a study's curves", () => {
  it("names its force groups, the whole model's first", () => {
    expect(groupsOf(studyDoc())).toEqual([{ name: "total", total: true }, { name: "wing", total: false }]);
    expect(groupsOf({ points: [] })).toEqual([]);
  });

  it("gives a group's curve in the order of the setting, from the solved cases that have it", () => {
    const s = studyDoc({ points: [...studyDoc().points].reverse() });
    expect(curve(s.points, "total", "ClA")).toEqual([
      { value: 30, mean: 0.03, noise: 0.0004, case: "rh-1" },
      { value: 40, mean: 0.0334, noise: 0.0004, case: "rh-2" },
      { value: 50, mean: 0.0341, noise: 0.0004, case: "rh-3" },
    ]);
    expect(curve(s.points, "wing", "CdA")).toEqual([]);
  });

  it("frames the axes around the means and their noise, and the values", () => {
    const [lo, hi] = yDomain([{ value: 1, mean: 1, noise: 0.5, case: "a" }, { value: 2, mean: 3, noise: null, case: "b" }]);
    expect([lo, hi]).toEqual([0.5 - 2.5 / 8, 3 + 2.5 / 8]);
    expect(yDomain([])).toEqual([0, 1]);
    expect(xDomain([30, 80, 50])).toEqual([30 - 50 / 16, 80 + 50 / 16]);
  });

  it("writes a coefficient with its unit and its noise in its decimals", () => {
    expect(areaWithNoise({ mean: 0.0341, noise: 0.0004 })).toBe(nb("0.0341~m² ±~0.0004"));
    expect(areaWithNoise({ mean: 0.0341, noise: null })).toBe(nb("0.0341~m²"));
    expect(areaWithNoise(null)).toBe("–");
    expect([noiseText(0.00004, "0.0341"), noiseText(0.012, "1.25"), noiseText(0.2, "3")]).toEqual(["0.00004", "0.01", "0.2"]);
  });

  it("writes a table's means in their column's decimals, with their noise and without their unit", () => {
    expect(columnDecimals([0.03, 0.0334, 0.00002])).toBe(4);
    expect(cellWithNoise({ mean: 0.03, noise: 0.0004 }, 4)).toBe(nb("0.0300 ±~0.0004"));
    expect(cellWithNoise({ mean: 0.00002, noise: null }, 4)).toBe("2.000e-5");
    expect(cellWithNoise(undefined, 4)).toBe("–");
  });

  it("says where ClA is highest and whether that is a peak", () => {
    const s = studyDoc();
    expect(peakText(s.peaks[0]!, s, true)).toBe(nb("The whole model's ClA is highest at 50~mm: 0.0341~m² ±~0.0004. That "
      + "is the highest value solved, so the peak may lie above it: solve higher values too."));
    const inside = { group: "wing", value: 40, ClA: { mean: 0.022, noise: 0.0003 }, edge: false };
    expect(peakText({ ...inside, clear: true }, s, false)).toBe(nb("wing's ClA is highest at 40~mm: 0.022~m² ±~0.0003. It "
      + "is higher than both its neighbours by more than their noise: a peak."));
    expect(peakText({ ...inside, clear: false }, s, false)).toMatch(/Its neighbours are within their noise of it/);
    expect(peakText({ ...inside, clear: null }, s, false)).toMatch(/noise isn't known yet, so it may not be a peak\.$/);
    expect(peakText({ ...inside, value: 30, edge: true, clear: null }, s, false))
      .toMatch(/That is the lowest value solved, so the peak may lie below it: solve lower values too\.$/);
    // At an end of the template's own range, it says so, rather than to solve values the template can't make.
    expect(peakText(s.peaks[0]!, s, true, { min: 20, max: 50 })).toBe(nb("The whole model's ClA is highest at 50~mm: "
      + "0.0341~m² ±~0.0004. That is the highest value solved and the highest the template makes: a peak, if there is "
      + "one, lies above the template's range."));
    expect(peakText(s.peaks[0]!, s, true, { min: 20, max: 200 })).toMatch(/so the peak may lie above it: solve higher values too\.$/);
    expect(peakText({ ...inside, value: 30, edge: true, clear: null }, s, false, { min: 30, max: 200 }))
      .toMatch(/That is the lowest value solved and the lowest the template makes: a peak, if there is one, lies below the template's range\.$/);
  });
});

describe("Start a study's checks", () => {
  it("takes 2 to 20 values in the setting's range, each once, in the order typed", () => {
    expect(parseValues("50, 30 40;60 80", CLEARANCE)).toEqual({ values: [50, 30, 40, 60, 80], problem: null });
    expect(parseValues("", CLEARANCE).problem).toBe(nb("Give the values of ground clearance to solve, apart by commas: 2 "
      + "to 20 of them, 20 to 200~mm."));
    expect(parseValues("30, 250", CLEARANCE).problem).toBe(nb("Ground clearance is 20 to 200~mm, not 250~mm."));
    expect(parseValues("30, 4o", CLEARANCE).problem).toBe(nb("Give the ground clearance as a number, 20 to 200~mm."));
    expect(parseValues("30, 40, 30", CLEARANCE).problem).toBe(nb("Each value comes once: 30~mm is there twice."));
    expect(parseValues("30", CLEARANCE).problem).toBe("A study takes 2 to 20 values of ground clearance, not 1.");
    expect(parseValues(Array.from({ length: 21 }, (_, i) => 20 + i).join(","), CLEARANCE).problem)
      .toBe("A study takes 2 to 20 values of ground clearance, not 21.");
  });

  it("starts from five values around the setting's own, or across its range", () => {
    expect(suggestValues(CLEARANCE)).toEqual([30, 40, 50, 60, 80]);
    expect(suggestValues(AOA)).toEqual([4, 5, 6, 7, 10]);
    expect(suggestValues({ ...AOA, default: 0 })).toEqual([0, 4, 8, 11, 15]);
  });

  it("checks the study's name and its cases' names, and suggests a free one", () => {
    expect(checkStudyName("", 5, [], [])).toBe("Give the study a name.");
    expect(checkStudyName("-rh", 5, [], [])).toMatch(/^Use only letters/);
    expect(checkStudyName("x".repeat(61), 5, [], [])).toMatch(/at most 60 characters/);
    expect(checkStudyName("rh", 5, ["rh"], [])).toMatch(/^A study with this name exists already/);
    expect(checkStudyName("rh", 5, [], ["rh-5"])).toBe("A case named rh-5 exists already: pick another name for the study.");
    expect(checkStudyName("rh", 4, [], ["rh-5"])).toBeNull();
    expect(suggestStudyName("wheel-wing", "clearance", 5, [], [])).toBe("wheel-wing-clearance");
    expect(suggestStudyName("wheel-wing", "clearance", 5, ["wheel-wing-clearance"], ["wheel-wing-clearance-2-3"]))
      .toBe("wheel-wing-clearance-3");
  });

  it("checks a whole number in its range", () => {
    expect(wholeProblem("2000", "The iteration is", 1, 100_000)).toBeNull();
    expect(wholeProblem("0", "The iteration is", 1, 100_000)).toBe("The iteration is a whole number from 1 to 100,000.");
    expect(wholeProblem("2.5", "The processes are", 1, 64)).toBe("The processes are a whole number from 1 to 64.");
  });

  it("gives the command that starts the same study, with what isn't the engine's own", () => {
    const template = { name: "wheel-wing", size: "coarse" } as Template;
    const plan = { name: "rh", template, size: "coarse", setting: "clearance", values: [30, 40, 50], settings: {}, to: 2000, np: 4 };
    expect(studyCommand(plan)).toBe("meshdoctor study rh --template wheel-wing --vary clearance --values 30,40,50");
    expect(studyCommand({ ...plan, size: "medium", settings: { speed: 20, aoa: 8 }, to: 3000, np: 8 })).toBe(
      "meshdoctor study rh --template wheel-wing --vary clearance --values 30,40,50 --size medium --speed 20 --aoa 8 "
      + "--to 3000 --np 8");
  });
});
