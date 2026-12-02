// SPDX-License-Identifier: GPL-3.0-or-later
// A case's wall layers in words (wallsView.ts): the card's badge from its walls' states, what its snappyHexMeshDict
// asks of their thickness, as meshdoctor walls says it, each wall's first layer and its y+ estimated before a run with
// the plate it comes from (API 1.32), and what they say before a first solve.
import { describe, expect, it } from "vitest";
import type { WallPatch, Walls } from "@/engine/types";
import {
  askLine, estimateFact, estimateValue, hasEstimates, layersNote, mmText, motionWord, nuText, pastEdge, plateLine,
  wallsBadge, wallsOf,
} from "./wallsView";

const wall = (name: string, state: WallPatch["state"]): WallPatch =>
  ({ name, faces: state === "empty" ? 0 : 100, layers: 3, asked: 3, thickness: 0.01, percent: 90, state });
const doc = (...states: WallPatch["state"][]): Walls => ({
  case: "car", log: "log.snappyHexMesh", updated: "2026-12-01T10:00:00Z", state: "added", note: null, settings: null,
  percent: 90, patches: states.map((s, i) => wall(`w${i}`, s)), warnings: [],
});

describe("a case's wall layers in words", () => {
  it("badges the card by the worst of its walls: missing, then thin, else all grew; an empty patch isn't a wall", () => {
    expect(wallsBadge(doc("full", "full"))).toEqual({ label: "All grew", tone: "success" });
    expect(wallsBadge(doc("full"))).toEqual({ label: "Grew", tone: "success" });
    expect(wallsBadge(doc("full", "thin", "missing"))).toEqual({ label: "1 of 3 missing", tone: "danger" });
    expect(wallsBadge(doc("none", "missing", "empty"))).toEqual({ label: "All missing", tone: "danger" });
    expect(wallsBadge(doc("thin", "full", "thin"))).toEqual({ label: "2 of 3 thin", tone: "warning" });
    expect(wallsBadge(doc("thin"))).toEqual({ label: "Thin", tone: "warning" });
    expect(wallsOf(doc("full", "empty")).map((p) => p.name)).toEqual(["w0"]);
    expect(wallsBadge(doc("empty"))).toBeNull();
    expect(wallsBadge({ ...doc(), state: "no-log", log: null })).toBeNull();
  });

  it("says what its snappyHexMeshDict asks of the layers' thickness, as the engine does", () => {
    expect(askLine({ relativeSizes: true, expansionRatio: 1.25, finalLayerThickness: 0.4, minThickness: 0.1 })).toBe(
      "each layer 1.25 times as thick as the one under it; the outermost 0.4 of the cell size; none where all of them "
      + "would be under 0.1 of the cell size");
    expect(askLine({ relativeSizes: false, firstLayerThickness: 0.0002, thickness: 0.004 }))
      .toBe("the one at the wall 0.2\u00a0mm; all of them 4\u00a0mm");
    expect(askLine({ expansionRatio: 1.2, finalLayerThickness: 0.3 }))
      .toBe("each layer 1.2 times as thick as the one under it; the outermost 0.3");
    expect(askLine({})).toBe("");
    expect(askLine(null)).toBe("");
    expect([mmText(0.0073), mmText(0.0248), mmText(7.73e-5), mmText(null)]).toEqual(["7.3", "24.8", "0.0773", "–"]);
  });

  it("says before a first solve where its layers are missing, else thin, else that they grew; nothing without a table", () => {
    const missing = doc("full", "missing", "none");
    Object.assign(missing.patches[1]!, { layers: 1.2, asked: 5 });
    missing.patches[2]!.layers = 0;
    expect(layersNote(missing)).toEqual({ tone: "warn", text: "Its wall layers are missing on w1 (1.2 of 5 grew) and w2 "
      + "(none of 3 grew): there the cells at the wall are the mesh's own, not thin layers along it, so y+ is whatever "
      + "their size makes it, and the forces on those walls are less sure." });
    const one = doc("thin", "missing");
    one.patches[1]!.layers = 1;
    expect(layersNote(one)?.text).toMatch(/^Its wall layers are missing on w1 \(1 of 3 grew\): .+ forces on that wall are less sure\.$/);
    const thin = doc("thin", "full", "thin");
    Object.assign(thin.patches[0]!, { layers: 2.1, percent: 48 });
    thin.patches[2]!.percent = 55;
    expect(layersNote(thin)).toEqual({ tone: "info", text: "Its wall layers are thin on w0 (2.1 of 3 grew, 48\u00a0% of "
      + "the thickness asked for) and w2 (3 of 3 grew, 55\u00a0% of the thickness asked for)." });
    expect(layersNote(doc("full", "full"))).toEqual({ tone: "ok", text: "Its wall layers grew on both its walls: "
      + "90\u00a0% of the thickness asked for." });
    expect(layersNote(doc("full", "empty"))?.text).toBe("Its wall layers grew on its wall: 90\u00a0% of the thickness asked for.");
    expect(layersNote({ ...doc("full", "full", "full"), percent: null })?.text).toBe("Its wall layers grew on all 3 of its walls.");
    expect(layersNote({ ...doc(), state: "no-log", log: null })).toBeNull();
    expect(layersNote(doc("empty"))).toBeNull();
  });
});

/** A wall with a first layer and a y+ estimate against wall functions' range, as an engine of API 1.32 gives it. */
const est = (name: string, firstLayer: number | null, yplus: number | null, more: Partial<WallPatch> = {}): WallPatch => ({
  ...wall(name, "full"), ratio: 1.25, firstLayer, treatment: "wall-functions", range: { from: 30, to: 300 },
  motion: "still", yplus, fits: yplus == null ? null : yplus < 30 ? "under" : yplus > 300 ? "over" : "in", ...more,
});
const PLATE: NonNullable<Walls["estimate"]> = {
  speed: 40, nu: 1.5e-5, length: 1.044, lengthFrom: "lRef", reynolds: 2_784_000, cf: 0.003121, uTau: 1.58,
};
const estimated = (...walls: WallPatch[]): Walls => ({ ...doc(), patches: walls, estimate: PLATE, estimateNote: null });

describe("each wall's first layer and its y+ estimated before a run", () => {
  it("gives each wall's estimate with the edge of its range it is past, or why it has none", () => {
    const body = est("ahmed", 0.000788, 83);
    const over = est("wing", 0.004, 420, { treatment: "spalding", range: { from: 0, to: 300 } });
    const under = est("flap", 0.0001, 11);
    const ground = est("ground", 0.00551, null, { motion: "moving" });
    const slips = est("top", 0.0002, null, { motion: "slip" });
    expect([body, over, under, ground, slips].map(estimateValue)).toEqual(["83", "420", "11", "–", "–"]);
    expect([body, over, under, ground].map(pastEdge)).toEqual(["", "over 300", "under 30", ""]);
    expect([ground, slips, body].map(motionWord)).toEqual(["Moving", "Slips", ""]);
    expect([body, over, under, ground, slips].map(estimateFact)).toEqual([
      "first layer 0.788\u00a0mm, y+ about 83", "first layer 4\u00a0mm, y+ about 420, over 300",
      "first layer 0.1\u00a0mm, y+ about 11, under 30", "first layer 5.51\u00a0mm, moving",
      "first layer 0.2\u00a0mm, slips"]);
    // no first layer (layers that didn't grow, or an engine older than API 1.32): nothing to say
    expect(estimateFact(est("splitter", null, null, { motion: null }))).toBe("");
    expect(estimateFact(wall("old", "full"))).toBe("");
    expect(estimateFact(est("laminar", 0.001, 110, { treatment: "laminar", range: null, fits: null })))
      .toBe("first layer 1\u00a0mm, y+ about 110");
  });

  it("says the plate its estimates come from, or why there are none; nothing from an older engine", () => {
    expect(plateLine(estimated(est("ahmed", 0.000788, 83)))).toBe("Estimated y+: from a flat plate 1.04\u00a0m long "
      + "(its lRef) at 40\u00a0m/s, with \u03bd 1.5e-5\u00a0m²/s, so u\u03c4 1.58\u00a0m/s.");
    expect(plateLine({ ...estimated(), estimate: { ...PLATE, lengthFrom: "chord", length: 0.28, speed: 22.5 } }))
      .toMatch(/^Estimated y\+: from a flat plate 0\.28\u00a0m long \(its wing's chord\) at 22\.5\u00a0m\/s, /);
    const why = "No y+ estimate: the case doesn't give a length for it (lRef of a forceCoeffs function in system/).";
    expect(plateLine({ ...doc(), estimate: null, estimateNote: why })).toBe(why);
    expect(plateLine(doc())).toBe("");
    expect([nuText(1.5e-5), nuText(1.516e-5), nuText(1e-6)]).toEqual(["1.5e-5", "1.52e-5", "1e-6"]);
    expect([hasEstimates(doc()), hasEstimates({ ...doc(), estimate: null, estimateNote: why }),
      hasEstimates(estimated())]).toEqual([false, true, true]);
  });

  it("adds to what the layers say before a first solve: a warning where it is out of range, else where it is in", () => {
    expect(layersNote(estimated(est("ground", 0.00551, null, { motion: "moving" }), est("ahmed", 0.000788, 83))))
      .toEqual({ tone: "ok", text: "Its wall layers grew on both its walls: 90\u00a0% of the thickness asked for. By a "
        + "flat-plate estimate, its y+ is in the range its wall treatment needs on ahmed (about 83)." });
    expect(layersNote(estimated(est("ahmed", 0.004, 420), est("wing", 0.002, 210)))).toEqual({ tone: "warn",
      text: "Its wall layers grew on both its walls: 90\u00a0% of the thickness asked for. By a flat-plate estimate, its "
        + "y+ is out of the range its wall treatment needs on ahmed (about 420, over 300): a thinner first layer would "
        + "suit it better." });
    const mixed = estimated(est("ahmed", 0.004, 420), est("wing", 0.0001, 11), est("flap", 0.0001, 12));
    expect(layersNote(mixed)?.text).toMatch(/ on ahmed \(about 420, over 300\), wing \(about 11, under 30\) and flap \(about 12, under 30\): a thinner first layer where it is over, and a thicker one where it is under, would suit them better\.$/);
    // after the layers' own warning, which stays first
    const missing = estimated(est("ahmed", 0.0001, 11), { ...est("endplate", null, null), state: "missing", layers: 1.2 });
    expect(layersNote(missing)).toMatchObject({ tone: "warn" });
    expect(layersNote(missing)?.text).toMatch(/^Its wall layers are missing on endplate \(1\.2 of 3 grew\): .+ less sure\. By a flat-plate estimate, its y\+ is out of the range its wall treatment needs on ahmed \(about 11, under 30\): a thicker first layer would suit it better\.$/);
    // a laminar case has no range to judge by, so nothing is added
    expect(layersNote(estimated(est("ahmed", 0.001, 110, { treatment: "laminar", range: null, fits: null })))?.text)
      .toBe("Its wall layers grew on its wall: 90\u00a0% of the thickness asked for.");
  });
});
