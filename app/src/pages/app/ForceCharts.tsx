// SPDX-License-Identifier: GPL-3.0-or-later
// A case's force charts, on its results page (GET /results/{case}/forces, API 1.24): its force groups' drag and
// downforce or lift over the whole run, a chart each with one axis, and the averaging window shaded on both. Its
// edges can be dragged, or moved with the arrow keys, to average over another, which the page keeps in its address
// as From and To do. Each chart's scale fits the forces after the run's first tenth, as a run starts far from where
// it settles. The total group's by default; check boxes, each with its group's colour (palette.ts), add others where
// there are more. One group's forces are drawn thin and light under their running mean, with its mean over the window
// the numbers were averaged over dotted across it, over a band of ± how sure it is, as the page's tables give it;
// several groups' are each one's running mean and mean over the window, in its colour, so a front wing's, a rear
// wing's and a floor's downforce settle side by side; up to four on a chart are each named at the line's end too
// (LineChart's endLabels), as colour alone doesn't tell them apart. With the total and three or more others, the
// total has charts of its own, above theirs, so it doesn't squash them. Past the five colours a group is grey, so one
// grey group at a time. With the case's axles and a group's moments (API 1.28), a third chart has the share of its
// downforce or lift on the front axle, whose line is its front axle's running mean over its vertical force's; the
// group the case's balance is of comes first where the total group has none.
import { useEffect, useId, useState } from "react";
import { ChartKey, GroupSwatch, KeyItem } from "@/components/charts/ChartKey";
import { LineChart, type Band, type Level, type LineSeries } from "@/components/charts/LineChart";
import { GREY, NEUTRAL, groupHues, hueOf } from "@/components/charts/palette";
import { meanWidth } from "@/components/charts/scale";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { CardMore } from "@/components/shared/More";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { asEngineError } from "@/engine/errors";
import { useForceHistory } from "@/engine/hooks";
import type { ForceHistoryGroup } from "@/engine/types";
import { formatInt } from "@/lib/format";
import { cn } from "@/lib/utils";
import { groupsText, runningLine } from "./forceGroups";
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

/** How many groups, the total among them, give the total charts of its own: three or more others beside it. */
export const MANY = 4;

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
  const [picked, setPicked] = useState<readonly string[] | null>(null);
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
  const first = car ?? total;
  if (!first) return null;
  const hues = groupHues(doc.groups);
  const grey = (n: string) => hues.get(n) === GREY;
  // the groups shown, in the run's order: the first by default, and never none
  const chosen = doc.groups.filter((x) => (picked ?? [first.name]).includes(x.name));
  const shown = chosen.length ? chosen : [first];
  const names = shown.map((x) => x.name);
  const toggle = (n: string, on: boolean) => {
    const next = on ? [...names, n] : names.filter((x) => x !== n);
    if (next.length) setPicked(next);
  };
  const g = shown[0]!;
  const one = shown.length === 1;
  const word = doc.vertical === "downforce" ? "Downforce" : "Lift";
  const vertical = word.toLowerCase();
  const hue = hueOf(hues, g.name);
  const band: Band | undefined = w ? { from: w.from, to: w.to, label: "averaged", onChange: onWindow } : undefined;
  const [t0, t1] = [g.t[0], g.t.at(-1)];
  const yFrom = t0 != null && t1 != null && t1 > t0 ? t0 + (t1 - t0) / 10 : undefined;
  const m = means?.groups.get(g.name);
  const sharesOf = new Map(shown.map((x) => [x.name, frontShares(x)]));
  const shares = sharesOf.get(g.name) ?? null;
  const shared = shown.filter((x) => sharesOf.get(x.name));
  // the groups that have a share where none shown has: their forces have no moments
  const others = shared.length ? [] : doc.groups.filter((x) => x.front).map((x) => x.name);
  const unshared = shared.length ? shown.filter((x) => !sharesOf.get(x.name)).map((x) => x.name) : [];
  const split = shown.length >= MANY && shown.some((x) => x.total);
  const rows: ForceHistoryGroup[][] = split ? [shown.filter((x) => x.total), shown.filter((x) => !x.total)] : [shown];
  const anyMeans = means != null && shown.some((x) => means.groups.get(x.name));
  const levelOf = (f: ForceMean | null | undefined): Level[] => (f && means ? [{
    name: WINDOW_MEAN, y: f.mean, u: f.u, from: means.from, to: means.to, stroke: hue.stroke, fill: hue.fill,
  }] : []);
  const plot = (label: string, unit: string, empty: string, series: LineSeries[], levels: Level[]) => (
    <LineChart height={220} label={`${label} over the run, in ${unit}`} band={band} yFrom={yFrom}
      xLabel={doc.transient ? "time (s)" : "iteration"} xFormat={doc.transient ? timeNumber : formatInt}
      empty={empty} levels={levels} series={series} endLabels />
  );
  const chart = (what: string, label: string, unit: string, y: readonly (number | null)[], mean: ForceMean | null | undefined,
                 running?: readonly (number | null)[]) => (
    <figure className="min-w-0">
      <figcaption className="mb-1 text-sm font-medium">{what} ({unit})</figcaption>
      {plot(label, unit, running ? `No share: its ${vertical} is under ${SHARE_MIN * 100}\u00a0% of its drag`
        : `No ${what.toLowerCase()} written`, [{
        name: what, stroke: hue.stroke, swatch: hue.swatch, smooth: true, x: g.t, y, running,
        runningName: running ? RUNNING_SHARE : undefined,
      }], levelOf(mean))}
    </figure>
  );
  // several groups' running means on one chart, each in its colour, with its mean over the window
  const several = (what: string, caption: string, label: string, unit: string, gs: readonly ForceHistoryGroup[],
                   line: (x: ForceHistoryGroup) => { x: readonly number[]; y: readonly (number | null)[] } | null,
                   mean: (x: ForceHistoryGroup) => ForceMean | null | undefined) => {
    const series: LineSeries[] = [];
    const levels: Level[] = [];
    for (const x of gs) {
      const l = line(x);
      if (!l) continue;
      const h = hueOf(hues, x.name);
      series.push({ name: x.name, stroke: h.stroke, swatch: h.swatch, x: l.x, y: l.y });
      const f = mean(x);
      if (f && means) {
        levels.push({ name: `${x.name}'s ${WINDOW_MEAN}`, y: f.mean, u: f.u, from: means.from, to: means.to,
          stroke: h.stroke, fill: h.fill });
      }
    }
    return (
      <figure key={`${what}-${caption}`} className="min-w-0">
        <figcaption className="mb-1 text-sm font-medium">{caption} ({unit})</figcaption>
        {plot(label, unit, `No ${what.toLowerCase()} written`, series, levels)}
      </figure>
    );
  };
  const meanOf = (x: ForceHistoryGroup) => means?.groups.get(x.name);
  const rowCharts = (gs: ForceHistoryGroup[]) => {
    const of = groupsText(gs.map((x) => x.name));
    const lead = (what: string) => (split ? `${what} of ${of}` : what);
    const withShare = gs.filter((x) => sharesOf.get(x.name));
    return (
      <div key={of} className={cn("grid gap-6 lg:grid-cols-2", shared.length > 0 && "2xl:grid-cols-3")}>
        {several("Drag", lead("Drag"), `Drag of ${of}`, "N", gs, (x) => runningLine(x.t, x.drag), (x) => meanOf(x)?.drag)}
        {several(word, lead(word), `${word} of ${of}`, "N", gs, (x) => runningLine(x.t, x.vertical),
          (x) => meanOf(x)?.vertical)}
        {withShare.length > 0 && several(SHARE_CHART, split ? `${SHARE_CHART}, ${of}` : SHARE_CHART,
          `The share on the front axle of the ${vertical} of ${groupsText(withShare.map((x) => x.name))}`, "%", withShare,
          (x) => {
            const s = sharesOf.get(x.name);
            return s ? { x: x.t, y: s.running } : null;
          }, (x) => meanOf(x)?.share)}
      </div>
    );
  };
  const greyShown = shown.some((x) => grey(x.name));
  return (
    <Card className={cn("mb-4", className)}>
      <CardHeader className="block">
        <CardTitle>Forces over the run</CardTitle>
        <CardDescription>
          {one ? (
            <>
              {g.total ? "The total group's" : `The ${g.name} group's`} drag and {vertical} over the whole run, in N
              {shares ? `, and the share of its ${vertical} on the front axle, in %.` : "."}
            </>
          ) : (
            <>
              The drag and {vertical} of {groupsText(names)} over the whole run, in N, each in its colour
              {shared.length ? `, and the share of each one's ${vertical} on the front axle, in %.` : "."}
            </>
          )}
        </CardDescription>
        {(w || shared.length > 0) && (
          <CardMore>
            {w && `The shaded part is the averaging window${onWindow
              ? ": drag its edges, or move them with the arrow keys, to average over another." : "."}`}
            {w && shared.length > 0 && " "}
            {shared.length > 0 && `The share's line is its front axle's running mean over its ${vertical}'s, as its share `
              + `over the window is a ratio of the window's means, which a swinging ${vertical} doesn't skew. It has no `
              + `value where its ${vertical} is under ${SHARE_MIN * 100}\u00a0% of its drag.`}
          </CardMore>
        )}
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
          {doc.groups.length > 1 && (
            <fieldset className="min-w-0" aria-describedby={`${id}-groups`}>
              <legend className="mb-1.5 text-sm font-medium">Force groups</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {doc.groups.map((x) => {
                  const on = names.includes(x.name);
                  // never none; and past the five colours, one grey group at a time
                  const locked = on ? names.length === 1 : grey(x.name) && greyShown;
                  return (
                    <label key={x.name} className={cn("inline-flex min-h-6 items-center gap-2 text-sm", locked && !on && "text-muted-foreground")}>
                      <input type="checkbox" checked={on} disabled={locked}
                        onChange={(e) => toggle(x.name, e.target.checked)} className="size-4 shrink-0 accent-primary" />
                      <GroupSwatch hue={hueOf(hues, x.name)} />
                      <span className="wrap-anywhere">{x.total ? `${x.name} (total)` : x.name}</span>
                    </label>
                  );
                })}
              </div>
              <p id={`${id}-groups`} className="mt-1 text-xs text-muted-foreground">
                Tick one or more: with several, each one&apos;s running mean in its colour, named at its end where
                there&apos;s room (up to four on a chart{/* LineChart's MAX_END_LABELS */})
                {hues.size > 5 && "; past the five colours, grey, one at a time"}.
              </p>
            </fieldset>
          )}
          {one ? (
            <ChartKey label="Lines">
              <KeyItem kind="faint" stroke={hue.stroke}>its values</KeyItem>
              <KeyItem stroke={hue.stroke}>their running mean</KeyItem>
              {m && <KeyItem kind="level" stroke={hue.stroke} fill={hue.fill}>{WINDOW_MEAN}, ± how sure it is</KeyItem>}
            </ChartKey>
          ) : (
            <ChartKey label="Lines">
              <KeyItem stroke={NEUTRAL.stroke}>each group&apos;s running mean</KeyItem>
              {anyMeans && (
                <KeyItem kind="level" stroke={NEUTRAL.stroke} fill={NEUTRAL.fill}>{WINDOW_MEAN}, ± how sure it is</KeyItem>
              )}
            </ChartKey>
          )}
        </div>
        {one ? (
          <div className={cn("grid gap-6 lg:grid-cols-2", shares && "2xl:grid-cols-3")}>
            {chart("Drag", `Drag of ${g.name}`, "N", g.drag, m?.drag)}
            {chart(word, `${word} of ${g.name}`, "N", g.vertical, m?.vertical)}
            {shares && chart(SHARE_CHART, `The share of ${g.name}'s ${vertical} on the front axle`, "%", shares.y,
              m?.share, shares.running)}
          </div>
        ) : (
          <div className="space-y-6">{rows.map(rowCharts)}</div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Each running mean is of {formatInt(meanWidth(g.t.length))} values in a row. Each chart&apos;s scale fits its
          values after the run&apos;s first tenth: larger ones before it run off its edges.
          {g.n > g.t.length && ` Drawn from ${formatInt(g.t.length)} of its ${formatInt(g.n)} values: each stretch's `
            + "lowest and highest, so a swing or a spike still shows."}
          {split && ` The total, ${shown.find((x) => x.total)!.name}, has charts of its own, so the others' lines aren't `
            + "squashed under it."}
          {others.length > 0 && ` ${groupsText(names)}'s forces have no moments, so ${one ? "it has" : "they have"} no `
            + `share on the front axle: ${others.join(" and ")} ${others.length > 1 ? "have" : "has"} one.`}
          {unshared.length > 0 && ` ${groupsText(unshared)} ${unshared.length > 1 ? "have" : "has"} no moments, so no `
            + "share on the front axle."}
        </p>
      </CardContent>
    </Card>
  );
}
