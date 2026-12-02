// SPDX-License-Identifier: GPL-3.0-or-later
// A study's curve: one force group's coefficient (ClA or CdA) against the setting the study varies. A dot for each
// solved case, ringed in the surface's colour, with a bar of ± its noise (how far its mean may still move), the dots
// joined in the order of the setting, and the case where ClA is highest ringed in the page's ink. One series, so its
// card's heading names it and it needs no key. Each value the study solves has its tick, solved or not yet. Pointing
// at a case, or tapping it, gives its numbers under the chart; the cases' table is the same data as text.
import { useEffect, useRef, useState } from "react";
import { niceTicks } from "@/components/charts/scale";
import { MARK, type Hue } from "@/components/charts/palette";
import { Sym } from "@/components/shared/Sym";
import { formatNumber, keepUnits } from "@/lib/format";
import { cn } from "@/lib/utils";
import { withUnit } from "./caseStart";
import { areaWithNoise, xDomain, yDomain, type CurvePoint, type Measure } from "./studyView";

/** The plot's height, without the room for the axes' numbers and words. */
const PLOT = 168;
/** The room around the plot, which grows with the browser's text size (`f`: 1 at the default 16 px). */
const margins = (f: number) => ({ top: 22 * f, right: 18 * f, bottom: 40 * f, left: 54 * f });

export function StudyChart({ points, values, measure, setting, unit, hue, peak = null, group }: {
  points: readonly CurvePoint[];
  /** each value the study solves, each a tick */
  values: readonly number[];
  measure: Measure;
  /** the setting's label: Ground clearance */
  setting: string;
  unit: string;
  hue: Hue;
  /** the value where this group's ClA is highest, ringed */
  peak?: number | null;
  /** the force group, as the chart's label says it */
  group: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [rem, setRem] = useState(16); // the browser's text size
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measureBox = (w: number) => {
      setRem(parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
      setWidth(w > 0 ? Math.max(200, Math.round(w)) : 480); // 0: no layout (tests)
    };
    measureBox(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => measureBox(entries[0]?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const w = width ?? 480;
  const f = rem / 16;
  const M = margins(f);
  const height = M.top + PLOT + M.bottom;
  const [x0, x1] = xDomain(values);
  const [y0, y1] = yDomain(points);
  const X = (v: number) => M.left + ((v - x0) / (x1 - x0)) * (w - M.left - M.right);
  const Y = (v: number) => M.top + (1 - (v - y0) / (y1 - y0)) * PLOT;
  const yTicks = niceTicks(y0, y1, 4);
  const xTicks = [...values].sort((a, b) => a - b);
  // A value's number is up to about 4 characters: every other one where two would touch (a phone, larger text).
  const closest = Math.min(Infinity, ...xTicks.slice(1).map((v, i) => X(v) - X(xTicks[i]!)));
  const every = closest < 30 * f ? 2 : 1;
  const line = points.map((p, i) => `${i ? "L" : "M"}${X(p.value).toFixed(1)},${Y(p.mean).toFixed(1)}`).join(" ");
  const a = active == null ? undefined : points[active];
  // Each case's column: from halfway to the case before to halfway to the next, so a tap anywhere near it finds it.
  const edges = points.map((p, i) => {
    const left = i === 0 ? M.left : (X(points[i - 1]!.value) + X(p.value)) / 2;
    const right = i === points.length - 1 ? w - M.right : (X(p.value) + X(points[i + 1]!.value)) / 2;
    return [left, right] as const;
  });
  const label = keepUnits(`${measure} of ${group} against ${setting.toLowerCase()}: `
    + points.map((p) => `${withUnit(p.value, unit)}, ${areaWithNoise(p)}`).join("; ") + ".");

  return (
    <div>
      <div ref={box} className="relative w-full touch-pan-y select-none" style={{ height }}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") setActive(null); }}>
        {width != null && (
          <svg width={w} height={height} role="img" aria-label={label} className="block">
            <g className="text-[0.6875rem] tabular-nums">
              <text x={M.left - 8 * f} y={M.top - 10 * f} textAnchor="end" className="fill-muted-foreground">
                <tspan className="sym">{measure}</tspan> m²
              </text>
              {yTicks.map((t) => (
                <g key={t}>
                  <line x1={M.left} x2={w - M.right} y1={Y(t)} y2={Y(t)} className="stroke-border" />
                  <text x={M.left - 8 * f} y={Y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground">
                    {formatNumber(t, 3)}
                  </text>
                </g>
              ))}
              {xTicks.map((v, k) => (
                <g key={v}>
                  <line x1={X(v)} x2={X(v)} y1={M.top + PLOT} y2={M.top + PLOT + 4} className="stroke-muted-foreground" />
                  {(k % every === 0 || k === xTicks.length - 1) && (
                    <text x={X(v)} y={M.top + PLOT + 16 * f} textAnchor="middle" className="fill-muted-foreground">{v}</text>
                  )}
                </g>
              ))}
              <line x1={M.left} x2={w - M.right} y1={M.top + PLOT} y2={M.top + PLOT} className="stroke-muted-foreground" />
              <text x={M.left + (w - M.left - M.right) / 2} y={height - 4 * f} textAnchor="middle" className="fill-muted-foreground">
                {setting}{unit === "°" ? " in degrees" : ` in ${unit}`}
              </text>
            </g>
            {a && <line x1={X(a.value)} x2={X(a.value)} y1={M.top} y2={M.top + PLOT} className="stroke-border" strokeWidth={2} />}
            <path d={line} fill="none" className={hue.stroke} strokeWidth={MARK.width} strokeLinejoin="round" />
            {points.map((p) => p.noise != null && p.noise > 0 && (
              <g key={`bar-${p.value}`} className={hue.stroke} strokeWidth={1.5} strokeLinecap="round">
                <line x1={X(p.value)} x2={X(p.value)} y1={Y(p.mean - p.noise)} y2={Y(p.mean + p.noise)} />
                <line x1={X(p.value) - 4} x2={X(p.value) + 4} y1={Y(p.mean - p.noise)} y2={Y(p.mean - p.noise)} />
                <line x1={X(p.value) - 4} x2={X(p.value) + 4} y1={Y(p.mean + p.noise)} y2={Y(p.mean + p.noise)} />
              </g>
            ))}
            {points.map((p, i) => (
              <circle key={`dot-${p.value}`} cx={X(p.value)} cy={Y(p.mean)} r={active === i ? 6 : 4.5}
                className={cn(hue.fill, "stroke-surface")} strokeWidth={2} />
            ))}
            {points.filter((p) => p.value === peak).map((p) => (
              <g key="peak">
                <circle cx={X(p.value)} cy={Y(p.mean)} r={10} fill="none" className="stroke-foreground" strokeWidth={1.5} />
                <text x={X(p.value)} y={Y(p.mean + (p.noise ?? 0)) - 12} textAnchor="middle"
                  className="fill-foreground text-[0.6875rem] font-medium">highest</text>
              </g>
            ))}
            {points.map((p, i) => (
              <rect key={`hit-${p.value}`} data-point={i} x={edges[i]![0]} y={M.top} width={Math.max(1, edges[i]![1] - edges[i]![0])}
                height={PLOT} fill="transparent" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} />
            ))}
          </svg>
        )}
      </div>
      <p aria-hidden className="mt-1 min-h-10 text-[0.8125rem] text-muted-foreground">
        {a ? (
          <>
            <span className="font-medium text-foreground">{a.case}</span>: {setting.toLowerCase()} {withUnit(a.value, unit)},{" "}
            <Sym text={measure} /> {areaWithNoise(a)}{a.value === peak && ", the highest"}.
          </>
        ) : "Point at a case, or tap it, for its numbers."}
      </p>
    </div>
  );
}
