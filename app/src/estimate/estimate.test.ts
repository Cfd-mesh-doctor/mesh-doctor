// SPDX-License-Identifier: GPL-3.0-or-later
// The reference numbers come from the engine's own script (skills/cfd-results/scripts/size_estimate.py) run with
// the same inputs; the page words some of them more precisely (cents, tenths of a core hour).
import { describe, expect, it } from "vitest";
import { DEFAULTS, cellsField, coreHours, duration, estimate, gigabytes, money, parseField } from "./estimate";

const gb = (e: ReturnType<typeof estimate>) => e.memory.map((s) => gigabytes(s.gb));

describe("size estimate", () => {
  it("matches the engine's script for a 5.1 M-cell case, 1500 iterations", () => {
    const e = estimate({ ...DEFAULTS, cells: 5.1, iterations: 1500 });
    expect(gb(e)).toEqual(["10.7\u00a0GB", "8.9\u00a0GB", "9.7\u00a0GB", "3.4\u00a0GB", "8.1\u00a0GB"]);
    expect(e.memory.every((s) => s.fits)).toBe(true);
    expect(e.peak.key).toBe("snappy");
    expect(duration(e.local.seconds)).toBe("3.4\u00a0h");
    expect(duration(e.cloud.seconds)).toBe("4.9\u00a0h");
    expect(money(e.cloud.cost)).toBe("$4.08"); // the script: "$4"
    expect(coreHours(e.simscale.coreHours)).toBe("21");
  });

  it("matches it for a 31.1 M-cell car, which only the cloud can solve", () => {
    const e = estimate({ ...DEFAULTS, cells: 31.1 });
    expect(gb(e)).toEqual(["65.3\u00a0GB", "54.4\u00a0GB", "59.1\u00a0GB", "20.8\u00a0GB", "47.2\u00a0GB"]);
    expect(e.memory.map((s) => s.fits)).toEqual([false, false, false, true, false]);
    expect(e.local.fits).toBe(false);
    expect(duration(e.local.seconds)).toBe("13.7\u00a0h");
    expect(duration(e.cloud.seconds)).toBe("19.0\u00a0h");
    expect(money(e.cloud.cost)).toBe("$16");
    expect(e.cloud.decomposeFits).toBe(true); // 59 GB of the machine's 96
    expect(coreHours(e.simscale.coreHours)).toBe("90");
    expect(e.simscale.tooBig).toBe(true);
    expect(estimate({ ...DEFAULTS, cells: 50 }).cloud.decomposeFits).toBe(false); // 95 GB
  });

  it("matches it for a small Ahmed body on 4 ranks", () => {
    const e = estimate({ ...DEFAULTS, cells: 0.84, iterations: 300, cores: 4 });
    expect(gb(e)).toEqual(["1.8\u00a0GB", "1.5\u00a0GB", "1.6\u00a0GB", "0.6\u00a0GB", "1.8\u00a0GB"]);
    expect(duration(e.local.seconds)).toBe("10\u00a0min");
    expect(duration(e.cloud.seconds)).toBe("24\u00a0min");
    expect(money(e.cloud.cost)).toBe("$0.34"); // the script: "$0"
    expect(coreHours(e.simscale.coreHours)).toBe("0.9"); // the script: "1"
  });

  it("words times, sizes and money", () => {
    expect(duration(10)).toBe("under 1\u00a0min");
    expect(duration(5399)).toBe("90\u00a0min");
    expect(duration(5400)).toBe("1.5\u00a0h");
    expect(gigabytes(1234.56)).toBe("1,234.6\u00a0GB");
    expect(money(1234.4)).toBe("$1,234");
    expect(coreHours(12345.6)).toBe("12,346");
  });

  it("accepts only sensible numbers", () => {
    expect(parseField("cells", " 5.1 ")).toBe(5.1);
    expect(parseField("cells", "")).toBeNull();
    expect(parseField("cells", "0")).toBeNull();
    expect(parseField("cells", "abc")).toBeNull();
    expect(parseField("cores", "6.5")).toBeNull();
    expect(parseField("iterations", "1e3")).toBe(1000);
    expect(parseField("price", "0")).toBe(0);
    expect(parseField("ram", "100000")).toBeNull();
  });

  it("gives a mesh's size in millions, exactly, and none the field would refuse", () => {
    expect(cellsField(12_225)).toBe("0.012225");
    expect(cellsField(1_565_115)).toBe("1.565115");
    expect(cellsField(31_100_000)).toBe("31.1");
    expect(cellsField(1000)).toBe("0.001"); // the smallest the field takes
    expect(cellsField(999)).toBeNull();
    expect(cellsField(null)).toBeNull();
    expect(cellsField(undefined)).toBeNull();
    // read back by the form ("For 12,225 cells" multiplies by a million), each is the mesh's own count
    for (const n of [12_225, 478_901, 835_565, 1_565_115, 987_654_321]) {
      expect(Math.round((parseField("cells", cellsField(n) ?? "") ?? 0) * 1e6)).toBe(n);
    }
  });
});
