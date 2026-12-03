// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { spreadLabels, textWidth } from "./labels";

describe("a chart's line names", () => {
  it("stay where their lines end where they're apart", () => {
    expect(spreadLabels([100, 20, 60], 14, 0, 200)).toEqual([100, 20, 60]);
    expect(spreadLabels([20, 34], 14, 0, 200)).toEqual([20, 34]); // just touching
    expect(spreadLabels([], 14, 0, 200)).toEqual([]);
  });

  it("spread a line's height apart about the middle of where they're wanted, in the same order down", () => {
    // two ending 4 px apart: 7 px each side of their middle, the lower one still the lower
    expect(spreadLabels([52, 48], 14, 0, 200)).toEqual([57, 43]);
    // a third joining two that were spread: all three about their middle
    expect(spreadLabels([10, 20, 30], 14, 0, 200)).toEqual([6, 20, 34]);
    // apart from the others, one stays put
    expect(spreadLabels([150, 190, 195], 14, 0, 200)).toEqual([150, 185.5, 199.5]);
  });

  it("keep inside the plot's height, and start at its top where it can't hold them all", () => {
    expect(spreadLabels([2, 4], 14, 7, 200)).toEqual([7, 21]);
    expect(spreadLabels([199, 198], 14, 0, 200)).toEqual([200, 186]);
    expect(spreadLabels([50, 50, 50, 50], 14, 0, 30)).toEqual([0, 14, 28, 42]);
  });

  it("are measured, or guessed a little wide where there's no canvas to measure them on", () => {
    expect(textWidth("forcesTotal", 11, "sans-serif")).toBeCloseTo(11 * 11 * 0.62);
    expect(textWidth("", 11, "sans-serif")).toBe(0);
  });
});
