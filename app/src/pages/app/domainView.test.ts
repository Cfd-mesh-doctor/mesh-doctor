// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import recorded from "@/demo/domain.json";
import type { Domain } from "@/engine/types";
import { checksDomain, domainBadge, domainLine, domainRows, lengthText, nearGround, sourceLine } from "./domainView";

const NB = "\u00a0";
/** A text with its no-break spaces written as ~. */
const nb = (s: string) => s.replaceAll("~", NB);
const docs = recorded as unknown as Record<string, Domain>;
const ahmed = docs["ahmed-25-coarse"]!;
const rowsOf = (doc: Domain) => domainRows(doc).map((r) => [r.what, r.state.label, r.state.tone, r.value, r.usual]);

/** A car on a road moving with the air: one wheel still, one turning with the road, one the wrong way, one off it. */
const car: Domain = {
  ...ahmed,
  case: "car",
  half: false,
  blockage: 1.2,
  model: { ...ahmed.model!, length: 3.2, frontalArea: 1.1 },
  room: { ahead: 3.1, behind: 4.2, beside: 2, above: 2.4, clearance: 0.03 },
  ground: { patch: "road", motion: "moving", speed: 20, withAir: true },
  wheels: [
    { patch: "wheel_fl", motion: "still", omega: null, tread: null, withRoad: null },
    { patch: "wheel_fr", motion: "moving", omega: 72.7, tread: 20, withRoad: true },
    { patch: "wheel_rl", motion: "moving", omega: -72.7, tread: 20, withRoad: false },
    { patch: "wheel_rr", motion: "moving", omega: 72.7, tread: null, withRoad: null },
  ],
  warnings: ["The outlet is …", "The wheels wheel_fl are still …", "The wheel wheel_rl turns, but …"],
  notes: [],
};

describe("domain check", () => {
  it("knows the engines that check a case's domain: API 1.34 on", () => {
    expect(["1.34", "1.35", "2.0", "1.33", "1.4", "", null, undefined].map(checksDomain))
      .toEqual([true, true, true, false, false, false, false, false]);
  });

  it("puts the demo's half Ahmed body against the usual limits: its blockage over, its room enough", () => {
    expect(rowsOf(ahmed)).toEqual([
      ["Blockage", "Over", "warning", nb("2.49~%"), nb("1.5~% or less")],
      ["Room ahead", "Enough", "success", nb("3.83~L"), nb("3~L or more")],
      ["Room behind", "Enough", "success", nb("7.62~L"), nb("5~L or more")],
      ["Room beside", "Enough", "success", nb("1.25~L"), nb("1~L or more")],
      ["Room above", "Enough", "success", nb("1.11~L"), nb("1~L or more")],
      ["Ground", "With the air", "success", nb("40~m/s"), "Moving with the air"],
    ]);
    expect(domainBadge(ahmed)).toEqual({ label: "Outside limits", tone: "warning" });
    expect(domainLine(ahmed)).toBe(nb("Model length L~=~1.044~m · frontal area 0.056~m², its half · clearance 50~mm"));
    expect(sourceLine(ahmed)).toBe(nb("The model: ahmed (ahmed.stl, 724 triangles). The box: the mesh's, from "
      + "log.checkMesh. The air: along −x at 40~m/s, from 0/U. Up: +z, from the side its ground patch is on."));
    expect(sourceLine({ ...ahmed, domain: { ...ahmed.domain!, from: "blockMeshDict" } }))
      .toMatch(/ The box: the one system\/blockMeshDict makes\. /);
    expect(domainBadge({ ...ahmed, blockage: 1.2, warnings: [] })).toEqual({ label: "Within limits", tone: "success" });
  });

  it("judges a car's ground and wheels as the engine warns of them", () => {
    expect(nearGround(car)).toBe(true);
    expect(rowsOf(car)).toEqual([
      ["Blockage", "Within", "success", nb("1.2~%"), nb("1.5~% or less")],
      ["Room ahead", "Enough", "success", nb("3.1~L"), nb("3~L or more")],
      ["Room behind", "Short", "warning", nb("4.2~L"), nb("5~L or more")],
      ["Room beside", "Enough", "success", nb("2~L"), nb("1~L or more")],
      ["Room above", "Enough", "success", nb("2.4~L"), nb("1~L or more")],
      ["Ground, road", "With the air", "success", nb("20~m/s"), "Moving with the air"],
      // still on a moving road
      ["wheel_fl", "Still", "warning", "Still", "Its tread with the road"],
      ["wheel_fr", "With the road", "success", nb("20~m/s"), "Its tread with the road"],
      ["wheel_rl", "Not with the road", "warning", nb("20~m/s"), "Its tread with the road"],
      // turning, its tread not on the ground
      ["wheel_rr", "Turns", "neutral", nb("72.7~rad/s"), "Its tread with the road"],
    ]);
    expect(domainBadge(car)).toEqual({ label: "Outside limits", tone: "warning" });
    expect(domainLine(car)).toBe(nb("Model length L~=~3.2~m · frontal area 1.1~m² · clearance 30~mm"));

    // a still road under it: the road falls short, and a still wheel on it doesn't
    const still: Domain = { ...car, ground: { patch: "road", motion: "still", speed: 0, withAir: false } };
    expect(rowsOf(still).slice(5, 7)).toEqual([
      ["Ground, road", "Still", "warning", "Still", "Moving with the air"],
      ["wheel_fl", "Still", "neutral", "Still", "Its tread with the road"],
    ]);
    // a model high above the floor doesn't feel it: neither a still road nor one against the air falls short
    const high: Domain = { ...still, room: { ...car.room!, clearance: 2 } };
    expect(nearGround(high)).toBe(false);
    expect(domainRows(high)[5]!.state).toEqual({ label: "Still", tone: "neutral" });
    const against: Domain = { ...high, ground: { patch: "road", motion: "moving", speed: 20, withAir: false } };
    expect(domainRows(against)[5]!.state).toEqual({ label: "Not with the air", tone: "neutral" });
    expect(domainRows({ ...against, room: car.room }).at(5)!.state).toEqual({ label: "Not with the air", tone: "warning" });
  });

  it("leaves out what it can't tell: a model that spans the width, no frontal area, checkMesh's walls", () => {
    const spans: Domain = { ...car, room: { ...car.room!, beside: null } };
    expect(rowsOf(spans)[3]).toEqual(["Room beside", "Spans the width", "neutral", "–", nb("1~L or more")]);
    const walled: Domain = {
      ...ahmed,
      half: false,
      blockage: null,
      model: { ...ahmed.model!, from: "checkMesh", frontalArea: null, length: 2, surfaces: [],
        walls: ["body", "wing", "floor", "diffuser", "wheel_fl"] },
      room: { ...ahmed.room!, clearance: 0 },
      flow: { axis: "x", sign: 1, speed: null, from: "default +x" },
      up: null,
    };
    expect(domainRows(walled).map((r) => r.key)).toEqual(["ahead", "behind", "beside", "above", "ground"]);
    expect(domainLine(walled)).toBe(nb("Model length L~=~2~m · on the ground"));
    expect(sourceLine(walled)).toBe("The model: the walls body, wing, floor and 2 more, as checkMesh lists them. The "
      + "box: the mesh's, from log.checkMesh. The air: along +x, by default.");
  });

  it("checks nothing of a 2D case, as the demo's pitzDaily", () => {
    const pitz = docs.pitzDaily!;
    expect(domainRows(pitz)).toEqual([]);
    expect(domainBadge(pitz)).toEqual({ label: "Not checked", tone: "neutral" });
    expect([domainLine(pitz), sourceLine(pitz)]).toEqual([null, null]);
  });

  it("writes a length in mm under a metre", () => {
    expect([lengthText(0.05), lengthText(0.1234), lengthText(1.044), lengthText(4.5)])
      .toEqual([nb("50~mm"), nb("123~mm"), nb("1.044~m"), nb("4.5~m")]);
  });
});
