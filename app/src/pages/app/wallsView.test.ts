// SPDX-License-Identifier: GPL-3.0-or-later
// A case's wall layers in words (wallsView.ts): the card's badge from its walls' states, what its snappyHexMeshDict
// asks of their thickness, as meshdoctor walls says it, and what they say before a first solve.
import { describe, expect, it } from "vitest";
import type { WallPatch, Walls } from "@/engine/types";
import { askLine, layersNote, mmText, wallsBadge, wallsOf } from "./wallsView";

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
      .toBe("the one at the wall 0.2 mm; all of them 4 mm");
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
