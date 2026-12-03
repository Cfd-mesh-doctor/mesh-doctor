// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LineChart, type Level, type LineSeries } from "./LineChart";
import { GREY, HUES, groupHues, hueOf } from "./palette";
import { meanWidth, nearest, nearestIndex, niceTicks, runningMean, thin } from "./scale";

const line = (name: string, y: (number | null)[]): LineSeries => ({
  name, stroke: "stroke-primary", swatch: "bg-primary", x: y.map((_, i) => i + 1), y,
});

describe("line chart", () => {
  it("picks round ticks", () => {
    expect(niceTicks(0, 200, 4)).toEqual([0, 50, 100, 150, 200]);
    expect(niceTicks(1, 60, 6)).toEqual([10, 20, 30, 40, 50, 60]);
    expect(niceTicks(0.1, 0.35, 5)).toEqual([0.1, 0.15, 0.2, 0.25, 0.3, 0.35]);
    expect(niceTicks(5, 5, 4)).toEqual([5]);
  });

  it("gives two ticks or more when asked for two, as a phone's narrow axis asks: the next finer round step", () => {
    // a transient run's time steps of 20 µs to 0.0005 s: a step of 0.0005 left only 0.0005 inside
    expect(niceTicks(2e-5, 5e-4, 2)).toEqual([2e-4, 4e-4]);
    // a steady run of 300 iterations: a step of 200 left only 200
    expect(niceTicks(1, 300, 2)).toEqual([100, 200, 300]);
    expect(niceTicks(1, 9, 2)).toEqual([2, 4, 6, 8]);
    expect(niceTicks(0.6, 1.4, 2)).toEqual([0.6, 0.8, 1, 1.2, 1.4]);
    expect(niceTicks(0.95, 1.05, 2)).toEqual([0.95, 1, 1.05]);
    // where the round step leaves two already, or one is asked for, as before
    expect(niceTicks(0, 0.2088, 2)).toEqual([0, 0.2]);
    expect(niceTicks(0, 2000, 2)).toEqual([0, 1000, 2000]);
    expect(niceTicks(2e-5, 5e-4, 1)).toEqual([5e-4]);
    // at the far end of a number's precision it still ends, with a thousand at most
    for (const [lo, hi] of [[1, 1 + 2 ** -52], [1e300, 1.0000000000000002e300], [0, 1e-300]] as const) {
      const t = niceTicks(lo, hi, 2);
      expect(t.length).toBeGreaterThan(0);
      expect(t.length).toBeLessThanOrEqual(1000);
    }
  });

  it("thins long histories but keeps each column's spikes", () => {
    const pts: [number, number][] = Array.from({ length: 1000 }, (_, i) => [i, i === 503 ? 99 : 1]);
    const out = thin(pts, 100);
    expect(out.length).toBeLessThanOrEqual(200);
    expect(out).toContainEqual([503, 99]);
    expect(out.map((p) => p[0])).toEqual([...out.map((p) => p[0])].sort((a, b) => a - b));
    expect(thin(pts.slice(0, 50), 100)).toHaveLength(50);
  });

  it("finds the point nearest a position", () => {
    const pts: [number, number][] = [[1, 5], [2, 6], [10, 7]];
    expect([nearest(pts, 0), nearest(pts, 2.4), nearest(pts, 7), nearest([], 1)]).toEqual([[1, 5], [2, 6], [10, 7], null]);
  });

  it("draws one line per series, on a log scale without zeros or gaps", () => {
    const { container } = render(
      <LineChart log label="residuals" series={[line("a", [1, 0.1, null, 0.01]), line("b", [1, 0, 0.5, 0.2])]} />,
    );
    expect(screen.getByRole("img", { name: "residuals" })).toBeInTheDocument();
    const paths = [...container.querySelectorAll("path")].map((p) => p.getAttribute("d") ?? "");
    expect(paths).toHaveLength(2);
    expect(paths.map((d) => d.split(/[ML]/).filter(Boolean).length)).toEqual([3, 3]);
    expect(screen.getByText("1e-2")).toBeInTheDocument();
  });

  it("writes its x axis as asked, and keeps the label at its right end inside the chart", () => {
    const s: LineSeries = {
      name: "p", stroke: "stroke-primary", swatch: "bg-primary", x: [1e-4, 2e-4, 3e-4, 4e-4, 5e-4], y: [1, 2, 3, 2, 1],
    };
    const view = render(<LineChart label="p over time" series={[s]} />);
    expect(screen.getByText("5.000e-4")).toBeInTheDocument();                 // formatNumber's
    view.unmount();
    const seconds = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4 });
    render(<LineChart label="p over time" series={[s]} xFormat={(x) => seconds.format(x)} />);
    expect(screen.queryByText(/e-4$/)).toBeNull();
    // 640 px wide (no layout in tests): the first label at its tick, the last moved left of the right end's (626)
    expect(Number(screen.getByText("0.0001").getAttribute("x"))).toBe(50);
    const last = Number(screen.getByText("0.0005").getAttribute("x"));
    expect(last).toBeLessThan(626);
    expect(last + 3.3 * "0.0005".length).toBeLessThanOrEqual(639);
  });

  it("shades the part from a band's x on, with its name above it, and draws none past the end", () => {
    const view = render(<LineChart label="drag" series={[line("a", [1, 2, 3, 2, 1])]} band={{ from: 3, label: "averaged" }} />);
    // 640 px wide (no layout in tests), x from 1 to 5 over 576 px from 50: 3 is at 338, and the band ends at 626
    const name = screen.getByText("averaged");
    const rect = name.previousElementSibling!;
    expect([rect.tagName, rect.getAttribute("x"), rect.getAttribute("width")]).toEqual(["rect", "338", "288"]);
    // its name above the plot, which starts 14 px lower for it (at 24), so that no line crosses it: the top point
    // (3, at 338) is drawn at the plot's top, below the name's baseline
    expect([rect.getAttribute("y"), name.getAttribute("y")]).toEqual(["24", "20"]);
    expect(view.container.querySelector("path")!.getAttribute("d")).toContain("L338.0 24.0");
    view.unmount();
    render(<LineChart label="drag" series={[line("a", [1, 2, 3, 2, 1])]} band={{ from: 6, label: "averaged" }} />);
    expect(screen.queryByText("averaged")).toBeNull();
  });

  it("shades a band up to its end, with edges that move by the keys or the pointer and say where they were let go", () => {
    const moved: [number, number | null][] = [];
    const onChange = (from: number, to: number | null) => { moved.push([from, to]); };
    const series = [line("a", [1, 2, 3, 2, 1])];
    const chart = (from: number, to: number | null) => (
      <LineChart label="drag" series={series} band={{ from, to, label: "averaged", onChange }} />
    );
    const view = render(chart(2, 4));
    // x from 1 to 5 over 576 px from 50: 2 is at 194 and 4 at 482
    const rect = screen.getByText("averaged").previousElementSibling!;
    expect([rect.getAttribute("x"), rect.getAttribute("width")]).toEqual(["194", "288"]);
    const start = screen.getByRole("slider", { name: "Start of the averaged part" });
    const end = screen.getByRole("slider", { name: "End of the averaged part" });
    expect([start.getAttribute("aria-valuenow"), end.getAttribute("aria-valuenow")]).toEqual(["2", "4"]);

    // a key moves its edge to the next point, and letting go of it says where, once
    fireEvent.keyDown(start, { key: "ArrowRight" });
    expect(start).toHaveAttribute("aria-valuenow", "3");
    expect(moved).toEqual([]);
    fireEvent.keyUp(start, { key: "ArrowRight" });
    expect(moved).toEqual([[3, 4]]);
    // never onto or past the other edge
    fireEvent.keyDown(start, { key: "ArrowRight" });
    fireEvent.keyUp(start, { key: "ArrowRight" });
    expect(start).toHaveAttribute("aria-valuenow", "3");
    expect(moved).toEqual([[3, 4]]);
    // the band given anew ends the move; End takes the end to the last point, which is up to the end: null
    view.rerender(chart(3, 4));
    fireEvent.keyDown(end, { key: "End" });
    fireEvent.keyUp(end, { key: "End" });
    expect(moved.at(-1)).toEqual([3, null]);

    // dragged: from 3 (at 338) to 2 (at 194), only while a button is down; let go, it says so
    view.rerender(chart(3, null));
    expect(end).toHaveAttribute("aria-valuenow", "5");
    fireEvent.pointerDown(start, { pointerId: 1, buttons: 1, clientX: 338 });
    fireEvent.pointerMove(start, { pointerId: 1, buttons: 1, clientX: 200 });
    expect(start).toHaveAttribute("aria-valuenow", "2");
    fireEvent.pointerMove(start, { pointerId: 1, buttons: 0, clientX: 60 });
    expect(start).toHaveAttribute("aria-valuenow", "2");
    fireEvent.pointerUp(start, { pointerId: 1 });
    expect(moved.at(-1)).toEqual([2, null]);
    // a key move is let go of by leaving the edge, too
    view.rerender(chart(2, null));
    fireEvent.keyDown(end, { key: "ArrowLeft", shiftKey: true });
    fireEvent.focusOut(end);
    expect(moved.at(-1)).toEqual([2, 4]);
    expect(moved).toHaveLength(4);

    // without onChange, no edges to move
    view.unmount();
    render(<LineChart label="drag" series={series} band={{ from: 2, label: "averaged" }} />);
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("fits its y axis to the lines from yFrom on, cutting what came before at the plot's edges", () => {
    const series = [line("a", [100, 2, 3, 2, 1])];
    const yTicks = (c: HTMLElement) => [...c.querySelectorAll('text[text-anchor="end"]')].map((t) => t.textContent);
    const view = render(<LineChart label="drag" series={series} yFrom={2} />);
    expect(yTicks(view.container).at(-1)).toBe("3");
    const cut = view.container.querySelector("g[clip-path]")!;
    expect(cut.querySelector("path")).not.toBeNull();
    expect(view.container.querySelector(`clipPath[id="${cut.getAttribute("clip-path")!.slice(5, -1)}"] rect`)).not.toBeNull();
    // past every line's end: fits them all, as without; and without, nothing is cut
    view.unmount();
    const all = render(<LineChart label="drag" series={series} yFrom={9} />);
    expect(yTicks(all.container).at(-1)).toBe("100");
    all.unmount();
    const plain = render(<LineChart label="drag" series={series} />);
    expect(plain.container.querySelector("[clip-path]")).toBeNull();
  });

  it("says when there is nothing to draw", () => {
    render(<LineChart log label="residuals" empty="No residuals" series={[line("a", [0, null])]} />);
    expect(screen.getByText("No residuals")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("takes a running mean centred on each point, of fewer near the ends, and of more for a longer run", () => {
    const pts: [number, number][] = [[0, 10], [1, 20], [2, 10], [3, 20], [4, 10], [5, 20], [6, 10]];
    const m = runningMean(pts, 3);
    expect(m.map((p) => p[0])).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // each of 3: the 3 around each point, and at the ends the first and last 3
    expect(m.map((p) => p[1])).toEqual([40 / 3, 40 / 3, 50 / 3, 40 / 3, 50 / 3, 40 / 3, 40 / 3]);
    expect(runningMean(pts, 1)).toEqual(pts);
    expect(runningMean([], 5)).toEqual([]);
    // fewer values than the window: each the mean of them all
    expect(runningMean([[0, 1], [1, 2], [2, 6]], 5).map((p) => p[1])).toEqual([3, 3, 3]);
    // a large force keeps its digits: the sums are from its first value
    expect(runningMean([[0, 1e9 + 1], [1, 1e9 + 3], [2, 1e9 + 5]], 3)[1]![1]).toBe(1e9 + 3);
    expect([meanWidth(10), meanWidth(200), meanWidth(501), meanWidth(2000)]).toEqual([5, 9, 21, 81]);
    expect(nearestIndex([[1, 5], [2, 6], [10, 7]], 7)).toBe(2);
    expect(nearestIndex([], 7)).toBe(-1);
  });

  it("draws a swinging force thin and light under its running mean, and a mean over the window dotted over its band", () => {
    const swing = Array.from({ length: 200 }, (_, i) => 16 + (i % 2 ? 8 : -8));
    const level: Level = { name: "mean over the window", y: 16, u: 0.5, from: 101, stroke: "stroke-chart-2", fill: "fill-chart-2" };
    const { container } = render(
      <LineChart label="lift" series={[{ ...line("Lift", swing), stroke: "stroke-chart-2", swatch: "bg-chart-2", smooth: true }]}
        levels={[level]} />,
    );
    const faint = container.querySelector("path[data-faint]")!;
    expect(faint).toHaveClass("stroke-chart-2");
    expect(faint).toHaveAttribute("stroke-opacity", "0.35");
    expect(faint).toHaveAttribute("stroke-width", "1");
    const mean = [...container.querySelectorAll("path:not([data-faint])")];
    expect(mean).toHaveLength(1);
    expect(mean[0]).toHaveAttribute("stroke-width", "2");
    // the values a zig-zag 8 N either side of 16; their running mean, each of 9, swings a ninth as far, its ends too
    const span = (d: string) => {
      const ys = d.split(/[ML]/).filter(Boolean).map((xy) => Number(xy.split(" ")[1]));
      return Math.max(...ys) - Math.min(...ys);
    };
    const values = span(faint.getAttribute("d")!);
    expect(values).toBeGreaterThan(100);
    expect(span(mean[0]!.getAttribute("d")!) / values).toBeCloseTo(1 / 9, 3);
    // the mean over the window: from 101 to the end, a row of dots ringed in the surface's colour, over a band of ± 0.5
    const dots = container.querySelector('line[data-level="mean over the window"]')!;
    expect(dots).toHaveClass("stroke-chart-2");
    expect(dots).toHaveAttribute("stroke-dasharray", "0 9");
    expect(dots.previousElementSibling).toHaveClass("stroke-surface");
    expect(dots.previousElementSibling).toHaveAttribute("stroke-width", "6");
    const band = container.querySelector('rect[data-level="mean over the window"]')!;
    expect(band).toHaveClass("fill-chart-2");
    expect(Number(band.getAttribute("x"))).toBeCloseTo(Number(dots.getAttribute("x1")));
    expect(Number(band.getAttribute("height"))).toBeGreaterThan(0);
  });

  it("reads out a point's value, its running mean, and the mean over the window it is in", () => {
    const swing = Array.from({ length: 200 }, (_, i) => 16 + (i % 2 ? 8 : -8));
    const level: Level = { name: "mean over the window", y: 16.02, u: 0.48, from: 101, stroke: "stroke-chart-1", fill: "fill-chart-1" };
    const { container } = render(
      <LineChart label="lift" series={[{ ...line("Lift", swing), smooth: true }]} levels={[level]} />,
    );
    const area = container.querySelector("rect.touch-pan-y")!;
    // no layout in tests: the area is 1 px wide, so a pointer at x 0.25 is a quarter of the way along, before the window
    fireEvent.pointerMove(area, { clientX: 0.25 });
    expect(screen.getByText("running mean")).toBeInTheDocument();
    expect(screen.queryByText("mean over the window")).toBeNull();
    fireEvent.pointerMove(area, { clientX: 0.75 });
    expect(screen.getByText("mean over the window").nextElementSibling).toHaveTextContent("16.02 ± 0.48");
    fireEvent.pointerLeave(area);
    expect(screen.queryByText("running mean")).toBeNull();
  });

  it("draws a running line its caller gives (a share's, a ratio of running means) in place of its values' running mean", () => {
    const swing = Array.from({ length: 200 }, (_, i) => 25 + (i % 2 ? 5 : -5));
    // the given line: level at 24 (not the values' mean of 25), with no value at the 10th point
    const running = swing.map((_, i) => (i === 10 ? null : 24));
    const { container } = render(
      <LineChart label="share" series={[{ ...line("Share", swing), smooth: true, running, runningName: "running share" }]} />,
    );
    const drawn = container.querySelector("path:not([data-faint])")!;
    const ys = drawn.getAttribute("d")!.split(/[ML]/).filter(Boolean).map((xy) => Number(xy.split(" ")[1]));
    expect(new Set(ys).size).toBe(1);                              // flat: the line given, not a mean of the values
    const area = container.querySelector("rect.touch-pan-y")!;
    fireEvent.pointerMove(area, { clientX: 0.5 });
    expect(screen.getByText("running share").nextElementSibling).toHaveTextContent("24");
    expect(screen.queryByText("running mean")).toBeNull();
  });

  it("fits its y axis to a mean's band too", () => {
    const { container } = render(
      <LineChart label="drag" series={[line("Drag", [10, 11, 10, 11])]}
        levels={[{ name: "mean", y: 30, u: 5, from: 2, stroke: "stroke-chart-1", fill: "fill-chart-1" }]} />,
    );
    const texts = [...container.querySelectorAll('text[text-anchor="end"]')].map((x) => Number(x.textContent));
    expect(Math.max(...texts)).toBeGreaterThanOrEqual(35);
  });

  it("names two to four lines at their right-hand ends, beside the plot, a line's height apart where they end close", () => {
    // wheel and total end 0.1 apart, on a scale from 0 to 12; the wing halfway down
    const series = [
      line("forcesTotal", [10, 11, 11.6]), line("forcesWheel", [9, 10, 11.5]), line("forcesWing", [1, 5, 6]),
    ];
    const view = render(<LineChart label="drag" series={series} endLabels />);
    const svg = view.container;
    expect([...svg.querySelectorAll("[data-end-label]")].map((g) => g.getAttribute("data-end-label")))
      .toEqual(["forcesTotal", "forcesWheel", "forcesWing"]);
    // the plot gives up its right-hand side to them: 10 px to the longest's 76 (11 letters guessed at 0.62 of 11 px
    // each in tests), and 4 after it, so its grid ends at 550 of the chart's 640
    expect(svg.querySelector("line.stroke-border")).toHaveAttribute("x2", "550");
    const name = (n: string) => svg.querySelector(`[data-end-label="${n}"] text`)!;
    const lead = (n: string) => svg.querySelector(`[data-end-label="${n}"] line`)!;
    for (const [i, n] of ["forcesTotal", "forcesWheel", "forcesWing"].entries()) {
      expect(name(n)).toHaveTextContent(n);
      expect(name(n)).toHaveAttribute("x", "560");
      expect(name(n)).toHaveClass("fill-muted-foreground"); // in the text's colour, its short line in the line's
      expect(lead(n)).toHaveClass("stroke-primary");
      // from its line's end, at the plot's right edge, to its name
      const end = svg.querySelectorAll("path")[i]!.getAttribute("d")!.split(/[ML]/).filter(Boolean).at(-1)!.split(" ");
      expect(Number(lead(n).getAttribute("x1"))).toBeCloseTo(Number(end[0]) + 1, 0);
      expect(Number(lead(n).getAttribute("y1"))).toBeCloseTo(Number(end[1]), 0);
      expect(Number(lead(n).getAttribute("x2"))).toBe(557);
      expect(lead(n).getAttribute("y2")).toBe(name(n).getAttribute("y"));
    }
    const y = (n: string) => Number(name(n).getAttribute("y"));
    // the total above the wheel, as their lines end, a line's height (1.25 times 11 px) apart; the wing where it ends
    expect(y("forcesWheel") - y("forcesTotal")).toBeCloseTo(13.75, 5);
    expect(y("forcesWing")).toBeCloseTo(Number(lead("forcesWing").getAttribute("y1")), 5);

    // one line, five, or none asked for: no names, and the plot to the chart's edge (14 px from it)
    for (const chart of [
      <LineChart key="one" label="drag" series={series.slice(0, 1)} endLabels />,
      <LineChart key="five" label="drag" series={[...series, line("a", [1, 2, 3]), line("b", [3, 2, 1])]} endLabels />,
      <LineChart key="plain" label="drag" series={series} />,
    ]) {
      view.rerender(chart);
      expect(svg.querySelector("[data-end-label]")).toBeNull();
      expect(svg.querySelector("line.stroke-border")).toHaveAttribute("x2", "626");
    }
  });

  it("leaves its lines to the key where their names would squeeze the plot, as on a narrow phone", () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(220);
    try {
      const view = render(
        <LineChart label="drag" endLabels series={[line("forcesTotal", [1, 2, 3]), line("forcesWheel", [3, 2, 1])]} />,
      );
      expect(view.container.querySelector("[data-end-label]")).toBeNull();
      expect(view.container.querySelector("line.stroke-border")).toHaveAttribute("x2", "206");
      // short names fit: the plot keeps more than half of it, and 120 px
      view.rerender(<LineChart label="drag" endLabels series={[line("a", [1, 2, 3]), line("b", [3, 2, 1])]} />);
      expect([...view.container.querySelectorAll("[data-end-label]")]).toHaveLength(2);
    } finally {
      width.mockRestore();
    }
  });

  it("gives each force group a colour of its own: the total group's the first, then by name, grey past five", () => {
    const hues = groupHues([
      { name: "wheels" }, { name: "frontWing" }, { name: "forcesTotal", total: true }, { name: "rearWing" },
      { name: "floor" }, { name: "sidepods" }, { name: "frontWing" },
    ]);
    expect([...hues.keys()]).toEqual(["forcesTotal", "floor", "frontWing", "rearWing", "sidepods", "wheels"]);
    expect([...hues.values()]).toEqual([...HUES, GREY]);
    // the same group, the same colour, whichever screen lists them in whichever order
    expect(groupHues([{ name: "rearWing" }, { name: "forcesTotal", total: true }, { name: "frontWing" }]).get("rearWing"))
      .toBe(HUES[2]);
    expect(hueOf(hues, "nothing")).toBe(HUES[0]);
    expect(hueOf(hues, null)).toBe(HUES[0]);
  });
});
