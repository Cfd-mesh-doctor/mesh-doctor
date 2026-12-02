// SPDX-License-Identifier: GPL-3.0-or-later
// A case's force charts, on its results page (GET /results/{case}/forces, API 1.24): a force group's drag and its
// downforce or lift over the whole run, a chart each with one axis, and the averaging window shaded on both. Its
// edges can be dragged, or moved with the arrow keys, to average over another, which the page keeps in its address
// as From and To do. Each chart's scale fits the forces after the run's first tenth, as a run starts far from where
// it settles. The total group's by default; a picker gives another's where there are more. Each force is drawn in
// its group's colour (palette.ts), thin and light under its running mean, with its mean over the window the numbers
// were averaged over dotted across it, over a band of ± how sure it is, as the page's tables give it. With the case's
// axles and a group's moments (API 1.28), a third chart has the share of its downforce or lift on the front axle,
// whose line is its front axle's running mean over its vertical force's; the group the case's balance is of comes
// first where the total group has none.
import { useEffect, useId, useState } from "react";
import { ChartKey, KeyItem } from "@/components/charts/ChartKey";
import { LineChart, type Band, type Level } from "@/components/charts/LineChart";
import { groupHues, hueOf } from "@/components/charts/palette";
import { meanWidth } from "@/components/charts/scale";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { CardMore } from "@/components/shared/More";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { asEngineError } from "@/engine/errors";
import { useForceHistory } from "@/engine/hooks";
import { formatInt } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FIELD } from "./dialogParts";
import { SHARE_MIN, frontShares } from "./raceNumbers";
import { timeNumber } from "./solveStart";

/** The part of a run its numbers are averaged over: after `from`, up to `to` (null: to the end). */
export interface ChartWindow {
  from: number;
  to: number | null;
}

/** A force's mean over a window, ± how sure it is. */
export interface ForceMean {
  mean: number;
  u?: number | null;
}

/** The means the page's numbers are, each group's by its name (its share on the front axle in %), and the window they
 *  are over. */
export interface WindowMeans extends ChartWindow {
  groups: ReadonlyMap<string, { drag?: ForceMean | null; vertical?: ForceMean | null; share?: ForceMean | null }>;
}

/** What the read-out and the key call a mean over the window. */
export const WINDOW_MEAN = "mean over the window";

/** What a share's chart is called, and what its read-out calls its running line. */
export const SHARE_CHART = "On the front axle";
export const RUNNING_SHARE = "running share";

export function ForceCharts({ name, window: w, means, balanceGroup, onWindow, onDrawn, className }: {
  name: string;
  /** the window to shade, or null where it isn't known */
  window: ChartWindow | null;
  /** the means over the window the page's numbers are for, drawn on the charts */
  means?: WindowMeans | null;
  /** the group whose balance is the whole car's (its results' balanceGroup): shown first where the total group has no
   *  front axle's force over the run */
  balanceGroup?: string | null;
  /** asks for the window where its edges were let go */
  onWindow?: (from: number, to: number | null) => void;
  /** told once its charts are drawn: they're taller than the line that stood for them while their history was read,
   *  so what's under them has moved down */
  onDrawn?: () => void;
  className?: string;
}) {
  const id = useId();
  const q = useForceHistory(name);
  const [picked, setPicked] = useState<string | null>(null);
  const drawn = q.isSuccess;
  useEffect(() => {
    if (drawn) onDrawn?.();
  }, [drawn, onDrawn]);

  if (q.isPending) {
    return (
      <Card className={cn("mb-4 p-5", className)}>
        <p role="status" className="text-sm text-muted-foreground">Reading its force history…</p>
      </Card>
    );
  }
  if (q.isError) {
    const e = asEngineError(q.error);
    if (e.code === "not-found" && e.message.startsWith("no such API route")) {
      return (
        <Card className={cn("mb-4 p-5", className)}>
          <p className="text-sm font-semibold">Your engine can&apos;t chart its forces yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            It is older than the force charts (it speaks API 1.23). Update Mesh Doctor on your computer, then see each
            force over the whole run here, and move the averaging window by dragging its edges.
          </p>
        </Card>
      );
    }
    // No such case, no forces yet, or not in the demo: the page says so itself.
    if (e.code === "not-found" || e.code === "not-ready" || e.code === "unavailable") return null;
    return (
      <ErrorPanel compact className={cn("mb-4", className)} error={q.error} onRetry={() => void q.refetch()}
        retrying={q.isFetching} />
    );
  }

  const doc = q.data;
  const total = doc.groups[0];
  const car = total?.front ? undefined : doc.groups.find((x) => x.name === balanceGroup && x.front);
  const g = doc.groups.find((x) => x.name === picked) ?? car ?? total;
  if (!g) return null;
  const word = doc.vertical === "downforce" ? "Downforce" : "Lift";
  const hue = hueOf(groupHues(doc.groups), g.name);
  const band: Band | undefined = w ? { from: w.from, to: w.to, label: "averaged", onChange: onWindow } : undefined;
  const [t0, t1] = [g.t[0], g.t.at(-1)];
  const yFrom = t0 != null && t1 != null && t1 > t0 ? t0 + (t1 - t0) / 10 : undefined;
  const m = means?.groups.get(g.name);
  const shares = frontShares(g);
  // the groups that have a share where this one hasn't: its forces have no moments
  const others = shares ? [] : doc.groups.filter((x) => x.front).map((x) => x.name);
  const levelOf = (f: ForceMean | null | undefined): Level[] => (f && means ? [{
    name: WINDOW_MEAN, y: f.mean, u: f.u, from: means.from, to: means.to, stroke: hue.stroke, fill: hue.fill,
  }] : []);
  const chart = (what: string, label: string, unit: string, y: readonly (number | null)[], mean: ForceMean | null | undefined,
                 running?: readonly (number | null)[]) => (
    <figure className="min-w-0">
      <figcaption className="mb-1 text-sm font-medium">{what} ({unit})</figcaption>
      <LineChart height={220} label={`${label} over the run, in ${unit}`} band={band} yFrom={yFrom}
        xLabel={doc.transient ? "time (s)" : "iteration"} xFormat={doc.transient ? timeNumber : formatInt}
        empty={running ? `No share: its ${word.toLowerCase()} is under ${SHARE_MIN * 100} % of its drag`
          : `No ${what.toLowerCase()} written`} levels={levelOf(mean)}
        series={[{
          name: what, stroke: hue.stroke, swatch: hue.swatch, smooth: true, x: g.t, y, running,
          runningName: running ? RUNNING_SHARE : undefined,
        }]} />
    </figure>
  );
  const vertical = word.toLowerCase();
  return (
    <Card className={cn("mb-4", className)}>
      <CardHeader className="block">
        <CardTitle>Forces over the run</CardTitle>
        <CardDescription>
          {g.total ? "The total group's" : `The ${g.name} group's`} drag and {vertical} over the whole run, in N
          {shares ? `, and the share of its ${vertical} on the front axle, in %.` : "."}
        </CardDescription>
        {(w || shares) && (
          <CardMore>
            {w && `The shaded part is the averaging window${onWindow
              ? ": drag its edges, or move them with the arrow keys, to average over another." : "."}`}
            {w && shares && " "}
            {shares && `The share's line is its front axle's running mean over its ${vertical}'s, as its share over `
              + `the window is a ratio of the window's means, which a swinging ${vertical} doesn't skew. It has no value `
              + `where its ${vertical} is under ${SHARE_MIN * 100} % of its drag.`}
          </CardMore>
        )}
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
          {doc.groups.length > 1 && (
            <div className="w-full max-w-xs space-y-1.5">
              <label htmlFor={`${id}-group`} className="block text-sm font-medium">Force group</label>
              <select id={`${id}-group`} className={FIELD} value={g.name} onChange={(e) => setPicked(e.target.value)}>
                {doc.groups.map((x) => (
                  <option key={x.name} value={x.name}>{x.total ? `${x.name} (total)` : x.name}</option>
                ))}
              </select>
            </div>
          )}
          <ChartKey label="Lines">
            <KeyItem kind="faint" stroke={hue.stroke}>its values</KeyItem>
            <KeyItem stroke={hue.stroke}>their running mean</KeyItem>
            {m && <KeyItem kind="level" stroke={hue.stroke} fill={hue.fill}>{WINDOW_MEAN}, ± how sure it is</KeyItem>}
          </ChartKey>
        </div>
        <div className={cn("grid gap-6 lg:grid-cols-2", shares && "2xl:grid-cols-3")}>
          {chart("Drag", `Drag of ${g.name}`, "N", g.drag, m?.drag)}
          {chart(word, `${word} of ${g.name}`, "N", g.vertical, m?.vertical)}
          {shares && chart(SHARE_CHART, `The share of ${g.name}'s ${vertical} on the front axle`, "%", shares.y,
            m?.share, shares.running)}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Each running mean is of {formatInt(meanWidth(g.t.length))} values in a row. Each chart&apos;s scale fits its
          values after the run&apos;s first tenth: larger ones before it run off its edges.
          {g.n > g.t.length && ` Drawn from ${formatInt(g.t.length)} of its ${formatInt(g.n)} values: each stretch's `
            + "lowest and highest, so a swing or a spike still shows."}
          {others.length > 0 && ` ${g.name}'s forces have no moments, so it has no share on the front axle: `
            + `${others.join(" and ")} ${others.length > 1 ? "have" : "has"} one.`}
        </p>
      </CardContent>
    </Card>
  );
}
