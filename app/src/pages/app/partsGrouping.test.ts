// SPDX-License-Identifier: GPL-3.0-or-later
// A case's grouping of its walls into parts as its dialog edits it: patterns read as the engine's fnmatch reads them,
// in any case; each wall the first part's that fits it, the rest each a part of its own; the dialog started from the
// parts its forces are grouped into now; the grouping checked as the engine checks it, and sent or typed as a command.
import { describe, expect, it } from "vitest";
import type { Parts } from "@/engine/types";
import {
  groupingCommand, groupingOf, groupingProblems, patternRegExp, rowsOf, splitPatterns, takenBy, takesText, type PartRow,
} from "./partsGrouping";

const fits = (pattern: string, wall: string) => patternRegExp(pattern)?.test(wall.toLowerCase()) ?? false;
const row = (key: number, name: string, patterns: string): PartRow => ({ key, name, patterns });

describe("a case's grouping of its walls into parts", () => {
  it("reads a pattern as fnmatch does, in any case, fitting a wall's whole name", () => {
    expect(fits("fw*", "FW_main")).toBe(true);
    expect(fits("model_fw*", "model_FW_flap")).toBe(true);
    expect(fits("fw*", "rw_main")).toBe(false);
    expect(fits("fw", "fw_main")).toBe(false);          // the whole name, not a part of it
    expect(fits("wheel_?", "wheel_l")).toBe(true);
    expect(fits("wheel_?", "wheel_fl")).toBe(false);
    expect(fits("wheel_[lr]", "wheel_R")).toBe(true);
    expect(fits("wheel_[lr]", "wheel_f")).toBe(false);
    expect(fits("wheel_[!lr]", "wheel_f")).toBe(true);
    expect(fits("wheel_[!lr]", "wheel_l")).toBe(false);
    expect(fits("[a-c]x", "bX")).toBe(true);
    expect(fits("[a-]", "-")).toBe(true);
    // what a regular expression would read otherwise is itself
    expect(fits("a.b", "a.b")).toBe(true);
    expect(fits("a.b", "axb")).toBe(false);
    expect(fits("a+b", "a+b")).toBe(true);
    expect(fits("[", "[")).toBe(true);                  // a [ with no ] after it
    expect(fits("x[y", "x[y")).toBe(true);
    expect(fits("[]]", "]")).toBe(true);                // a ] just after [ is in the set
    expect(fits("[!]]", "a")).toBe(true);
    expect(fits("[!]]", "]")).toBe(false);
    expect(fits("**", "anything")).toBe(true);
    expect(patternRegExp("[z-a]")).toBeNull();          // a range the wrong way round fits nothing
    expect(splitPatterns(" fw*, rw_main  fw*,,body ")).toEqual(["fw*", "rw_main", "body"]);
  });

  it("gives each wall to the first part that fits it, says how many a part above took, and leaves the rest alone", () => {
    const walls = ["fw_main", "fw_flap", "rw_main", "body", "wheel_fl", "wheel_rr"];
    const { takes, left } = takenBy([
      row(0, "Front wing", "fw*"), row(1, "Wings", "*_main, *flap"), row(2, "", ""), row(3, "Wheels", "WHEEL_*"),
    ], walls);
    expect(takes.get(0)).toEqual({ walls: ["fw_main", "fw_flap"], above: 0 });
    expect(takes.get(1)).toEqual({ walls: ["rw_main"], above: 2 });
    expect(takes.has(2)).toBe(false);                   // an empty row takes nothing and counts for nothing
    expect(takes.get(3)).toEqual({ walls: ["wheel_fl", "wheel_rr"], above: 0 });
    expect(left).toEqual(["body"]);
    expect(takesText(undefined)).toBe("Its walls' names, or patterns on them: * for any characters, ? for one.");
    expect(takesText({ walls: [], above: 0 })).toBe("Takes no wall: none's name fits.");
    expect(takesText({ walls: [], above: 2 })).toBe("Takes no wall: the 2 walls its patterns fit are taken by a part above.");
    expect(takesText({ walls: ["rw_main"], above: 1 }))
      .toBe("Takes 1 wall: rw_main; 1 wall its patterns fit is taken by a part above.");
    expect(takesText({ walls: Array.from({ length: 10 }, (_, i) => `w${i}`), above: 0 }))
      .toBe("Takes 10 walls: w0, w1, w2, w3, w4, w5, w6, w7 and 2 more.");
  });

  it("starts from the parts its forces are grouped into, but not the part of its own each lone wall is", () => {
    const group = (name: string, patterns: string[], patches: string[]) => ({ name, patterns, patches });
    const doc = {
      groups: [
        group("Front wing", ["fw_main", "fw_flap"], ["fw_main", "fw_flap"]),
        group("nose", ["nose_*"], ["nose_cone"]),        // a part named nose
        group("body", ["body"], ["body"]),               // a lone wall
        group("nose (wall)", ["nose"], ["nose"]),        // a lone wall named as a part is
        group("Driver", ["helmet*"], []),                // a part that takes no wall
        group("Floor", ["floor"], ["floor"]),            // named apart from its one wall
      ],
    } as unknown as Parts;
    expect(rowsOf(doc)).toEqual([
      { name: "Front wing", patterns: "fw_main, fw_flap" }, { name: "nose", patterns: "nose_*" },
      { name: "Driver", patterns: "helmet*" }, { name: "Floor", patterns: "floor" },
    ]);
  });

  it("checks a grouping as the engine does, and sends its parts in order, each name trimmed and each pattern once", () => {
    expect(groupingOf([row(0, " Front wing ", "fw*, fw*  ,fw_main"), row(1, "", ""), row(2, "Aile arrière", "aile_é*")]))
      .toEqual({ groups: [{ name: "Front wing", patterns: ["fw*", "fw_main"] }, { name: "Aile arrière", patterns: ["aile_é*"] }] });
    const problems = (rows: PartRow[]) => Object.fromEntries(groupingProblems(rows).rows);
    expect(groupingProblems([row(0, "", "")])).toMatchObject({ none: true, many: false });
    expect(groupingOf([row(0, "", " ")])).toBeNull();
    expect(problems([row(0, "", "fw*"), row(1, "Floor", "")])).toEqual({
      0: { name: "Give it a name." }, 1: { patterns: "Give it a wall's name or a pattern." },
    });
    expect(problems([row(0, "Floor", "floor*"), row(1, "floor", "diffuser*")]))
      .toEqual({ 1: { name: "Another part is named floor." } });
    expect(problems([row(0, "x".repeat(61), "floor/1")])).toEqual({ 0: {
      name: "At most 60 characters.",
      patterns: "floor/1: only letters, digits, _ . : + - and * ? [ ] ! make a wall's name or a pattern.",
    } });
    expect(problems([row(0, "Front\twing", "fw*")])).toEqual({ 0: { name: "Plain text only: no tabs." } });
    expect(problems([row(0, "Walls", Array.from({ length: 101 }, (_, i) => `w${i}`).join(","))]))
      .toEqual({ 0: { patterns: "At most 100 walls' names or patterns." } });
    const many = Array.from({ length: 41 }, (_, i) => row(i, `Part ${i}`, `w${i}`));
    expect(groupingProblems(many).many).toBe(true);
    expect(groupingOf(many)).toBeNull();
    expect(groupingOf(many.slice(0, 40))?.groups).toHaveLength(40);
  });

  it("gives the command that keeps it in a terminal, a ' in a part's name quoted for the shell", () => {
    expect(groupingCommand("car", { groups: [{ name: "Driver's head", patterns: ["helmet*"] }] })).toBe(
      `printf '%s' '{"groups":[{"name":"Driver'\\''s head","patterns":["helmet*"]}]}' | meshdoctor parts car --set-groups /dev/stdin`);
    expect(groupingCommand("car", null)).toBe(
      `printf '%s' '{"groups":[{"name":"NAME","patterns":["PATTERN"]}]}' | meshdoctor parts car --set-groups /dev/stdin`);
  });
});
