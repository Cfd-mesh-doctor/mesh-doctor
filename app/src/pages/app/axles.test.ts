// SPDX-License-Identifier: GPL-3.0-or-later
// A case's axles as its page's form takes them: metres as typed, what's wrong with each field as the engine would say
// it, the body POST /cases/{case}/axles takes, the rear axle a wheelbase downstream, and the command that does the same.
import { describe, expect, it } from "vitest";
import { axesOf, axlesCommand, axlesOf, axlesProblems, axlesText, coord, coordText, metres, rearOf } from "./axles";

const MINUS = String.fromCharCode(0x2212);
const NB = String.fromCharCode(0xa0);

describe("a case's axles as typed", () => {
  it("reads metres as the engine takes them, with a minus sign copied from the page", () => {
    expect(metres("1.044")).toBe(1.044);
    expect(metres(" -0.5 ")).toBe(-0.5);
    expect(metres(`${MINUS}1.044`)).toBe(-1.044);
    expect(metres(".5")).toBe(0.5);
    expect(metres("2.")).toBe(2);
    expect(metres("+2")).toBe(2);
    expect(metres("1e-3")).toBe(0.001);
    for (const s of ["", " ", "1,5", "abc", "1.2.3", "Infinity", "NaN", "0x10", "1e999", "- 1"]) expect(metres(s)).toBeNull();
  });

  it("says what's wrong with each field, as the engine would", () => {
    const t = (front: string, wheelbase: string, ground = "") => axlesProblems({ front, wheelbase, ground });
    expect(t("0", "1.044")).toEqual({});
    expect(t("-1000", "100", "1000")).toEqual({});
    expect(t("", "")).toEqual({
      front: "Give the front axle's place along the flow axis, in m.",
      wheelbase: "Give the wheelbase, the distance between the axles, in m.",
    });
    expect(t("a", "b", "c")).toEqual({
      front: "The front axle is a number of metres.",
      wheelbase: "The wheelbase is a number of metres.",
      ground: "The ground is a number of metres, or empty for 0.",
    });
    expect(t("1000.5", "0", "-1001")).toEqual({
      front: "The front axle is within 1,000\u00a0m of the origin.",
      wheelbase: "The wheelbase is more than 0\u00a0m and at most 100\u00a0m.",
      ground: "The ground is within 1,000\u00a0m of the origin.",
    });
    expect(t("0", "-1.5").wheelbase).toBe("The wheelbase is more than 0\u00a0m and at most 100\u00a0m.");
    expect(t("0", "100.01").wheelbase).toBe("The wheelbase is more than 0\u00a0m and at most 100\u00a0m.");
  });

  it("gives the engine's body only once every field is right, an empty ground as 0", () => {
    expect(axlesOf({ front: "0", wheelbase: "1.044", ground: "" })).toEqual({ front: 0, wheelbase: 1.044, ground: 0 });
    expect(axlesOf({ front: "-0.2", wheelbase: "1.53", ground: "0.01" })).toEqual({ front: -0.2, wheelbase: 1.53, ground: 0.01 });
    expect(axlesOf({ front: "0", wheelbase: "0", ground: "" })).toBeNull();
    expect(axlesOf({ front: "", wheelbase: "1.53", ground: "" })).toBeNull();
  });

  it("starts its fields from what is set, a ground of 0 empty", () => {
    expect(axlesText({ front: 0, wheelbase: 1.044, ground: 0 })).toEqual({ front: "0", wheelbase: "1.044", ground: "" });
    expect(axlesText({ front: -0.2, wheelbase: 1.53, ground: 0.01 })).toEqual({ front: "-0.2", wheelbase: "1.53", ground: "0.01" });
    expect(axlesText(null)).toEqual({ front: "", wheelbase: "", ground: "" });
  });

  it("puts the rear axle a wheelbase downstream, the way its results say the flow runs", () => {
    const minusX = axesOf({ flow: "-x", up: "z" });
    expect(minusX).toEqual({ flow: "x", sign: -1, up: "z" });
    expect(rearOf(0, 1.044, minusX!)).toBeCloseTo(-1.044, 12);
    const plusY = axesOf({ flow: "+y", up: "-z" });
    expect(plusY).toEqual({ flow: "y", sign: 1, up: "z" });
    expect(rearOf(0.5, 1.5, plusY!)).toBe(2);
    expect(axesOf({ flow: "z", up: "y" })).toEqual({ flow: "z", sign: 1, up: "y" });
    expect(axesOf(undefined)).toBeNull();
    expect(axesOf({ flow: "sideways", up: "z" })).toBeNull();
    expect(axesOf({ flow: "-x" })).toBeNull();
  });

  it("writes a coordinate with a minus sign, and the command that sets them in a terminal", () => {
    expect(coord(-1.044)).toBe(`${MINUS}1.044`);
    expect(coord(0)).toBe("0");
    expect(coordText(-1.044)).toBe(`${MINUS}1.044${NB}m`);
    expect(coordText(1.53)).toBe(`1.53${NB}m`);
    expect(axlesCommand("car", { front: 0, wheelbase: 1.53, ground: 0 })).toBe("meshdoctor axles car --front 0 --wheelbase 1.53");
    expect(axlesCommand("car", { front: -0.2, wheelbase: 1.53, ground: 0.01 }))
      .toBe("meshdoctor axles car --front -0.2 --wheelbase 1.53 --ground 0.01");
    expect(axlesCommand("car", null)).toBe("meshdoctor axles car --front X --wheelbase W");
  });
});
