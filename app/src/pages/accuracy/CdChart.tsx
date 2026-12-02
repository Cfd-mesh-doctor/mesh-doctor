// SPDX-License-Identifier: GPL-3.0-or-later
// The drag coefficient of each validation case against the wind tunnel's: a dot for the Mesh Doctor run, a dark
// tick for the wind tunnel (a reference, like a target mark, not a second coloured series), and a line for the
// gap. Pointing at or tapping a case gives all its numbers; the table under the chart is the same data as text.
import { TriangleAlert } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Sym } from "@/components/shared/Sym";
import { cn } from "@/lib/utils";
import type { Case } from "./results";

/** The room around the plot, for the axis' numbers and words: it grows with the browser's text size (`f`: 1 at the
 *  default 16 px), so 0.20 and 0.45 aren't cut at its sides nor the axis' name run into them. */
const margins = (f: number) => ({ top: 4, right: 14 * f, bottom: 34 * f, left: 14 * f });
// Per case: its label, then its track. The label wraps rather than being cut off, on a narrow chart or with the
// browser's text made larger, and its row grows with it: one line at the default size is 18.75 px, a row of 50 px.
const LINE = 18.75;
const UNDER = 31.25; // the row under its label
const TRACK = 32; // the track's height, at the row's foot
const STEP = 0.05;

/** The axis: 0.2 to 0.45, which the accuracy check's cases need, and wider by steps of 0.05 for a case outside it
 * (an install whose answer is far off). */
function axis(cases: readonly Case[]): { domain: [number, number]; ticks: number[] } {
  const all = cases.flatMap((c) => [c.cd, c.tunnel]).filter(Number.isFinite);
  const lo = Math.min(0.2, Math.floor(Math.min(...all) / STEP + 1e-9) * STEP);
  const hi = Math.max(0.45, Math.ceil(Math.max(...all) / STEP - 1e-9) * STEP);
  const ticks: number[] = [];
  for (let i = 0; lo + i * STEP <= hi + 1e-9; i++) ticks.push(Number((lo + i * STEP).toFixed(2)));
  return { domain: [lo, hi], ticks };
}

export function CdChart({ cases }: { cases: Case[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const labels = useRef<(HTMLDivElement | null)[]>([]);
  const [heads, setHeads] = useState<number[]>([]); // each label's height, as laid out
  const [rem, setRem] = useState(16); // the browser's text size
  const readRem = () => setRem(parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);

  useLayoutEffect(() => {
    const els = labels.current.slice(0, cases.length);
    const measure = () => {
      readRem();
      const next = els.map((el) => el?.offsetHeight ?? 0);
      setHeads((was) => (was.length === next.length && was.every((h, i) => h === next[i]) ? was : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    for (const el of els) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [cases, width]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (w: number) => {
      readRem();
      setWidth(w > 0 ? Math.max(220, Math.round(w)) : 640); // 0: no layout (tests)
    };
    measure(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => measure(entries[0]?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const w = width ?? 640;
  const f = rem / 16;
  const M = margins(f);
  const rowOf = (i: number) => (heads[i] || LINE) + UNDER; // 0: not laid out yet (tests)
  const above = (i: number) => cases.slice(0, i).reduce((sum, _, j) => sum + rowOf(j), 0);
  const laid = cases.map((c, i) => ({ c, i, top: M.top + above(i), row: rowOf(i) }));
  const height = M.top + above(cases.length) + M.bottom;
  const { domain: [lo, hi], ticks } = axis(cases);
  const X = (v: number) => M.left + ((v - lo) / (hi - lo)) * (w - M.left - M.right);
  // Every other tick's number where they'd touch (a phone with its text made larger): a number is about 27 px wide.
  const every = (w - M.left - M.right) / Math.max(1, ticks.length - 1) < 27 * f + 6 ? 2 : 1;
  const label = "Drag coefficient of each case, the Mesh Doctor run against the wind tunnel: " +
    cases.map((c) => `${c.name}, ${c.cd.toFixed(3)} against ${c.tunnel} (${c.difference})`).join("; ") + ".";
  const a = active == null ? undefined : cases[active];

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-hidden>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-primary" />Mesh Doctor run</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 rounded-full bg-foreground" />Wind tunnel</span>
      </div>
      <div ref={box} className="relative w-full touch-pan-y select-none" style={{ height }}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") setActive(null); }}>
        {width != null && (
          <>
            <svg width={w} height={height} role="img" aria-label={label} className="block">
              <g className="text-[0.6875rem] tabular-nums">
                {ticks.map((t, k) => (
                  <g key={t}>
                    <line x1={X(t)} x2={X(t)} y1={M.top} y2={height - M.bottom} className="stroke-border" />
                    {k % every === 0 && (
                      <text x={X(t)} y={height - M.bottom + 16 * f} textAnchor="middle" className="fill-muted-foreground">{t.toFixed(2)}</text>
                    )}
                  </g>
                ))}
                <text x={M.left + (w - M.left - M.right) / 2} y={height - 3 * f} textAnchor="middle" className="fill-muted-foreground">
                  drag coefficient <tspan className="sym">Cd</tspan>
                </text>
              </g>
              {laid.map(({ c, i, top: y0, row }) => {
                const ty = y0 + row - TRACK / 2;
                const xs = X(c.cd), xt = X(c.tunnel);
                return (
                  <g key={c.name}>
                    <rect x={0} y={y0} width={w} height={row} rx={6} className={active === i ? "fill-surface-2/60" : "fill-transparent"} />
                    <line x1={xt} x2={xs} y1={ty} y2={ty} className="stroke-muted-foreground" strokeWidth={2} strokeLinecap="round" />
                    <line x1={xt} x2={xt} y1={ty - 8} y2={ty + 8} className="stroke-foreground" strokeWidth={2} strokeLinecap="round" />
                    <circle cx={xs} cy={ty} r={5} className="fill-primary stroke-surface" strokeWidth={2} />
                    <rect data-row={i} x={0} y={y0} width={w} height={row} fill="transparent"
                      onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} />
                  </g>
                );
              })}
            </svg>
            {laid.map(({ c, i, top }) => (
              <div key={c.name} ref={(el) => { labels.current[i] = el; }} aria-hidden
                className="pointer-events-none absolute flex items-start justify-between gap-2 text-[0.78125rem]"
                style={{ top: top + 2, left: M.left, right: M.right }}>
                <span className="min-w-0 font-medium wrap-break-word">
                  {c.name}<span className="font-normal text-muted-foreground max-[25rem]:hidden"> · {c.cells}</span>
                </span>
                <span className={cn("inline-flex shrink-0 items-center gap-1 tabular-nums", c.miss && "font-medium")}>
                  {c.miss && <TriangleAlert className="size-3.5 text-warning" />}
                  {c.difference}
                </span>
              </div>
            ))}
          </>
        )}
      </div>
      <p aria-hidden className="mt-2 min-h-10 text-[0.8125rem] text-muted-foreground">
        {a ? (
          <>
            <span className="font-medium text-foreground">{a.name}</span> ({a.cells} cells): <Sym text="Cd" />{" "}
            {a.cd.toFixed(3)} against {a.tunnel} in the wind tunnel, {a.difference}. Lift <Sym text="Cl" />{" "}
            {a.cl.toFixed(3)}; drift over the last {a.window ?? 500}{" "}
            iterations {a.drift}{a.time && <>; solved in {a.time}</>}.
            {a.miss && " Steady RANS keeps the flow on the slant here, while in the tunnel it separates."}
          </>
        ) : "Point at a case, or tap it, for all its numbers."}
      </p>
    </div>
  );
}
