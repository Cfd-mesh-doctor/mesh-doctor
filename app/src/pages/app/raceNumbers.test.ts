// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import type { CaseResults, ForceHistoryGroup, ResultForce, ResultGroup } from "@/engine/types";
import {
  DEFAULT_SPEEDS, SORTS, areaText, atSpeeds, carBalance, copText, frontShares, halfModel, lead, leadNumbers, listLead,
  overQ, parseSpeeds, percentText, powerText, ratio, sortCases, sortOf, times, uText, type SortKey,
} from "./raceNumbers";

const force = (mean: number, u: number | null = 0.25): ResultForce => ({ mean, sd: 0.4, drift: 0.002, u, n: 400 });

const group = (name: string, more: Partial<ResultGroup> = {}): ResultGroup => ({
  name, total: false, patches: ["body"], drag: force(16), vertical: force(8, 0.125), CdA: null, ClA: null, LD: 0.5,
  Aref: null, Cd: null, Cl: null, ...more,
});

/** A car's results at 40 m/s (144 km/h): 16 N of drag and 8 N of downforce, q 1,000 Pa. */
function doc(more: Partial<CaseResults> = {}): CaseResults {
  return {
    schemaVersion: "1.2", case: "car", transient: false, axes: { flow: "-x", up: "z", vertical: "downforce" },
    Uinf: 40, rho: 1.25, q: 1000, cells: 1000, start: 0, end: 2000, window: { from: 1600, to: 2000, how: "judge", n: 400 },
    groups: [group("total", { total: true })], residuals: {}, verdict: "converged (steady)", symmetry: [], warnings: [],
    ...more,
  };
}

describe("the race-car numbers", () => {
  it("takes a mesh with a single symmetry plane for half a car", () => {
    expect(halfModel(doc({ symmetry: ["symmetry"] }))).toBe(true);
    expect(halfModel(doc())).toBe(false);
    expect(halfModel(doc({ symmetry: ["top", "side"] }))).toBe(false); // a tunnel's walls, not a half car's plane
  });

  it("gives a force over q with how sure it is, doubled for a half model's whole car", () => {
    // in binary fractions, so each is the number written
    expect(overQ(force(8, 0.125), 1000)).toEqual({ value: 0.008, u: 0.000125 });
    expect(overQ(force(8, 0.125), 1000, 2)).toEqual({ value: 0.016, u: 0.00025 });
    expect(overQ(force(8, null), 1000)).toEqual({ value: 0.008, u: null });
    expect(overQ(force(8), null)).toBeNull();
    expect(overQ(null, 1000)).toBeNull();
  });

  it("gives a force times k with how sure it is, as a half model's axle loads are doubled for the whole car", () => {
    expect(times(force(8, 0.125), 2)).toEqual({ mean: 16, sd: 0.8, drift: 0.002, u: 0.25, n: 400 });
    expect(times(force(8, null), 2)).toEqual({ mean: 16, sd: 0.8, drift: 0.002, u: null, n: 400 });
    expect(times(force(8), 1)).toEqual(force(8));
    expect(times(null, 2)).toBeNull();
    expect(times(undefined, 2)).toBeNull();
  });

  it("gives a ratio's uncertainty from both its forces'", () => {
    const r = ratio(force(8, 0.125), force(16, 0.25));
    expect(r?.value).toBe(0.5);
    expect(r?.u).toBeCloseTo(Math.hypot(0.125 / 16, (8 * 0.25) / 256), 12);
    expect(ratio(force(0, 0.125), force(16, 0.25))).toEqual({ value: 0, u: 0.125 / 16 }); // no downforce: still a u
    expect(ratio(force(8), force(0))).toBeNull();
    expect(ratio(force(8, null), force(16))?.u).toBeNull();
  });

  it("leads with ClA, CdA and ClA/CdA, doubling the areas but not their ratio", () => {
    const half = lead(doc(), false);
    expect(half.cla).toEqual({ value: 0.008, u: 0.000125 });
    expect(half.cda).toEqual({ value: 0.016, u: 0.00025 });
    expect(half.eff?.value).toBe(0.5);
    expect(half.front).toBeNull();
    expect(half.cop).toBeNull();
    const whole = lead(doc(), true);
    expect(whole.cla).toEqual({ value: 0.016, u: 0.00025 });
    expect(whole.cda).toEqual({ value: 0.032, u: 0.0005 });
    expect(whole.eff).toEqual(half.eff);
    expect(lead(doc({ q: null }), true).cla).toBeNull();
  });

  it("takes the balance of the group balanceGroup names, the same for a whole car as for a half", () => {
    const balance = { front: force(3.36, 0.03), rear: force(4.64, 0.03), share: force(0.42, 0.004), cop: force(0.87, 0.006) };
    // the total group is a forceCoeffs one with no moments: the balance is a forces object's over the same patches
    const d = doc({
      balanceGroup: "forces",
      groups: [group("total", { total: true, balance: null }), group("forces", { balance })],
    });
    expect(carBalance(d)).toBe(balance);
    for (const doubled of [false, true]) {
      expect(lead(d, doubled).front).toEqual({ value: 0.42, u: 0.004 });
      expect(lead(d, doubled).cop).toBe(0.87);
    }
    expect(carBalance(doc({ balanceGroup: null }))).toBeNull();
    expect(carBalance(doc())).toBeNull(); // an engine before API 1.28
  });

  it("words the four numbers a case leads with, the same on its results page and the Overview", () => {
    const words = (d: CaseResults, doubled = false) => leadNumbers(d, doubled)
      .map((n) => [n.label, n.value, n.note?.replace(/\u00a0/g, " ") ?? n.why ?? null, n.warn]);
    // 8 N of downforce and 16 N of drag over q 1,000 Pa; an engine of API 1.27, without the balance.
    expect(words(doc())).toEqual([
      ["ClA (downforce)", "0.008\u00a0m²", "± 0.00013 m² · drift 0.2 %", false],
      ["CdA", "0.016\u00a0m²", "± 0.00025 m² · drift 0.2 %", false],
      ["ClA/CdA", "0.5", "± 0.011 · its downforce over its drag", false],
      ["Aero balance (front)", "–", "old", false],
    ]);
    // doubled for the whole car: the areas, not their ratio
    expect(words(doc(), true).map(([, v]) => v)).toEqual(["0.016\u00a0m²", "0.032\u00a0m²", "0.5", "–"]);
    // without q: no areas, and why; without its axles, or with a balance not worked out, why
    expect(words(doc({ q: null })).map(([, v, w]) => [v, w])).toEqual([
      ["–", "no-q"], ["–", "no-q"], ["0.5", "± 0.011 · its downforce over its drag"], ["–", "old"]]);
    expect(words(doc({ axles: null }))[3]![2]).toBe("no-axles");
    expect(words(doc({ axles: { front: 0, rear: -1, wheelbase: 1, ground: 0 }, balanceGroup: null }))[3]![2])
      .toBe("not-worked-out");
    // a force that still drifts over 1 % marks its number, and their ratio
    const drifting = doc({ groups: [group("total", { total: true, vertical: { ...force(8, 0.125), drift: 0.02 } })] });
    expect(words(drifting).map(([, , , warn]) => warn)).toEqual([true, false, true, false]);
    expect(areaText(null)).toBe("–");
  });

  it("writes how sure a number is to two significant figures, never as an exponent", () => {
    expect(uText(2.01492e-5)).toBe("0.000020");
    expect(uText(2.10386e-4)).toBe("0.00021");
    expect(uText(0.0063197)).toBe("0.0063");
    expect(uText(0.41)).toBe("0.41");
    expect(uText(12.3)).toBe("12");
    expect(uText(0)).toBe("0");
  });

  it("writes a share, a centre of pressure and a power in plain units", () => {
    expect(percentText(0.254)).toBe("25.4\u00a0%");
    expect(copText(0.8494)).toBe("0.849\u00a0m behind the front axle");
    expect(copText(-0.12)).toBe("0.12\u00a0m ahead of the front axle");
    expect(powerText(27.64)).toBe("27.6\u00a0W");
    expect(powerText(1289.6)).toBe("1.29\u00a0kW");
    expect(powerText(999.96)).toBe("1\u00a0kW"); // not "1,000 W"
  });

  it("reads the speeds typed, smallest first, each once, or says what's wrong", () => {
    expect(parseSpeeds("40, 60 80;100")).toEqual({ speeds: DEFAULT_SPEEDS });
    expect(parseSpeeds(" 100 40 40 60.5 ")).toEqual({ speeds: [40, 60.5, 100] });
    expect(parseSpeeds("")).toEqual({ problem: "Type a speed or more, in km/h: 40, 60, 80, 100, say." });
    expect(parseSpeeds("60 fast")).toEqual({ problem: "fast isn't a speed: type numbers in km/h, with commas or spaces between." });
    expect(parseSpeeds("-40")).toHaveProperty("problem");
    expect(parseSpeeds("0")).toEqual({ problem: "A speed is over 0 and up to 400\u00a0km/h: 0 isn't." });
    expect(parseSpeeds("401")).toEqual({ problem: "A speed is over 0 and up to 400\u00a0km/h: 401 isn't." });
    expect(parseSpeeds("1 2 3 4 5 6 7 8 9")).toEqual({ problem: "Up to 8 speeds: that's 9." });
  });

  it("scales its forces by the square of the speed, its run's own speed among them, and its drag power by the cube", () => {
    const rows = atSpeeds(doc(), [72, 180])!;
    expect(rows.map((r) => [r.kmh, r.own])).toEqual([[72, false], [144, true], [180, false]]);
    const [slow, own, fast] = rows;
    expect(slow!.ms).toBeCloseTo(20, 12);
    expect(slow!.drag).toBeCloseTo(4, 12);       // 16 N x (20/40)^2
    expect(slow!.vertical).toBeCloseTo(2, 12);
    expect(slow!.power).toBeCloseTo(80, 12);     // 4 N x 20 m/s
    expect(own).toEqual({ kmh: 144, ms: 40, vertical: 8, drag: 16, power: 640, own: true });
    expect(fast!.drag).toBeCloseTo(25, 12);      // (50/40)^2
    // doubled for a half model's whole car; a speed typed as its own isn't twice in the table
    const doubled = atSpeeds(doc(), [144], 2)!;
    expect(doubled).toEqual([{ kmh: 144, ms: 40, vertical: 16, drag: 32, power: 1280, own: true }]);
    // no downforce or lift: none at any speed
    expect(atSpeeds(doc({ groups: [group("total", { total: true, vertical: null })] }), [72])![0]!.vertical).toBeNull();
    expect(atSpeeds(doc({ Uinf: null }), [72])).toBeNull();
  });
});

describe("the Results screen's order", () => {
  /** A case named `name`, of `drag` N of drag and `vertical` N of downforce (or of lift) over q 1,000 Pa, with `share`
   *  of it on the front axle where it has its axles set. */
  function named(name: string, o: { drag: number; vertical: number; lift?: boolean; share?: number; more?: Partial<CaseResults> }) {
    const balance = o.share == null ? null : { front: force(1), rear: force(1), share: force(o.share, 0.004), cop: force(0.8) };
    return doc({
      case: name, axes: { flow: "-x", up: "z", vertical: o.lift ? "lift" : "downforce" }, balanceGroup: balance ? "total" : null,
      groups: [group("total", { total: true, drag: force(o.drag), vertical: force(o.vertical), balance })], ...o.more,
    });
  }

  // As the engine lists them, the newest first: one without q (no ClA or CdA: no rho or Uinf), half a body that lifts
  // (doubled: ClA -0.02 and CdA 0.02 m²), a body that lifts (ClA -0.016, CdA 0.016) and a wing (ClA 0.12, CdA 0.04).
  const items = [
    named("noq", { drag: 20, vertical: 4, more: { q: null } }),
    named("half", { drag: 10, vertical: 10, lift: true, share: 0.3, more: { symmetry: ["symmetry"] } }),
    named("body", { drag: 16, vertical: 16, lift: true }),
    named("wing", { drag: 40, vertical: 120, share: 0.42 }),
  ];
  const order = (key: SortKey) => sortCases(items, key).map((d) => d.case);

  it("lists the newest first as the engine does, or the best first by a number, a half model's doubled", () => {
    expect(order("newest")).toEqual(["noq", "half", "body", "wing"]);
    // a lift is a downforce below 0; half a body doubled lifts more than the body (as a half, it would lift less)
    expect(order("downforce")).toEqual(["wing", "body", "half", "noq"]);
    expect(order("drag")).toEqual(["body", "half", "wing", "noq"]);
    // the two bodies tie (as much lift as drag), so in the engine's order; the ratio needs no q
    expect(order("ratio")).toEqual(["wing", "noq", "half", "body"]);
    // those without a balance last, in the engine's order
    expect(order("front")).toEqual(["wing", "half", "noq", "body"]);
    expect(items.map((d) => d.case)).toEqual(["noq", "half", "body", "wing"]); // the list itself as it was
    expect(listLead(items[1]!).cda?.value).toBe(0.02);
    expect(listLead(items[2]!).cda?.value).toBe(0.016);
  });

  it("reads the order an address asks for, the newest first for anything else, and names each in words", () => {
    expect(sortOf("drag")).toBe("drag");
    expect(sortOf("front")).toBe("front");
    for (const v of [null, undefined, "", "best", "toString", "Drag"]) expect(sortOf(v)).toBe("newest");
    expect(SORTS.map((s) => s.label)).toEqual([
      "Newest first", "Most downforce first", "Least drag first", "Most downforce for its drag first",
      "Most on the front axle first",
    ]);
  });
});

describe("a force history's share on the front axle", () => {
  /** 100 values of a group whose lift swings between 10 and 30 N, its front axle's force a third of it on the low
   *  swings and a fifth on the high ones; 16 N of drag. */
  const swinging = (more: Partial<ForceHistoryGroup> = {}): ForceHistoryGroup => {
    const t = Array.from({ length: 100 }, (_, i) => i + 1);
    const vertical = t.map((_, i) => (i % 2 ? 30 : 10));
    return {
      name: "forces", total: true, n: 100, t, drag: t.map(() => 16), vertical,
      front: vertical.map((v) => (v === 10 ? 10 / 3 : 6)), ...more,
    };
  };

  it("gives each value's share in %, and a running line that is a ratio of running means, as the window's share is", () => {
    const s = frontShares(swinging())!;
    expect(s.y[0]).toBeCloseTo(100 / 3);
    expect(s.y[1]).toBeCloseTo(20);
    // its running line, of 5 values in a row (at the 51st, three low swings and two high ones): the front axle's mean
    // (4.4 N) over the lift's (18 N), 24.4 %, not the mean of their shares (28 %), which a low swing weighs as much as
    // a high one
    expect(s.running[50]).toBeCloseTo((100 * 4.4) / 18, 6);
    expect(s.running[50]).not.toBeCloseTo(28, 1);
  });

  it("gives none where the lift is under 5 % of the drag, or a value is missing; and none at all without its front axle's", () => {
    const g = swinging();
    g.vertical[4] = 0.5;                                       // under 0.8 N, 5 % of 16
    g.front![6] = null;
    const s = frontShares(g)!;
    expect(s.y[4]).toBeNull();
    expect(s.y[6]).toBeNull();
    expect(s.running[6]).toBeNull();
    expect(s.y[5]).not.toBeNull();
    expect(frontShares(swinging({ front: null }))).toBeNull();
    expect(frontShares(swinging({ front: undefined }))).toBeNull();
  });
});
