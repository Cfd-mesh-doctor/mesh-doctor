// SPDX-License-Identifier: GPL-3.0-or-later
// A solved case's results (GET /results/{case}, API 1.23), its numbers first: the window they are averaged over (the
// judge's, unless the address asks for another: ?from=&to=) and the judge's verdict; the race-car numbers
// (raceNumbers.ts): its total group's ClA, CdA and ClA/CdA, each ± how sure it is, with how far the force it is of still
// drifts, and the whole car's aero balance (API 1.28, once its axles are set), a half model's (a mesh with a single
// symmetry plane) doubled for the whole car unless you say it isn't half a car; its plain warnings, under the numbers
// they concern; its aero balance's axle loads, share, centre of pressure (and a whole model's side force, yaw and
// roll); its forces and drag power at the speeds you pick; every force group's forces, as its run gives them.
// Then its force charts (ForceCharts.tsx, API 1.24), a group's forces over
// the whole run with the window shaded: dragging its edges, or moving them with the arrow keys, asks for another, as
// the Averaging window's From and To under them do (Change the window, by the numbers, goes there); then every group's
// coefficients, and how far its residuals fell. While another window is being averaged, the last one's numbers stay,
// dimmed. Compare… opens the Compare screen with this case as a, to pick the case to compare it with; Its run opens
// the page of its solve, when the engine lists one (GET /runs: a case Mesh Doctor made), as that page's Results leads
// here; the header says what such a case was made from, with the settings that differ from its template's own. On a
// phone each force group's forces and coefficients are a card, two by two, as the Results list's cases are, and its
// residuals a table without First. At its foot, its forces per part (API 1.33), its domain size (API 1.34: is the box
// big enough for the forces above to be the open air's?) and its wall y+ (API 1.30) as its case's page has them
// (PartsForces, DomainCheck, WallYplus), with Work out forces per part and Work out y+, each with a line when it is of
// a time before the window ends; a half model's forces per part doubled as its numbers are, by the same switch; the
// walls whose y+ is out of range are said with its warnings, under its numbers.
import { ArrowLeft, ArrowLeftRight, ChartLine, Hourglass, Play, RotateCcw, TriangleAlert } from "lucide-react";
import { useCallback, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { GroupSwatch } from "@/components/charts/ChartKey";
import { groupHues, hueOf, type Hue } from "@/components/charts/palette";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { CamelCaseName, EmptyState, Field, PageHeader, StatTile } from "@/components/shared/page";
import { JudgeBadge } from "@/components/shared/badges";
import { Sym, Symbols } from "@/components/shared/Sym";
import { Term } from "@/components/shared/Term";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardMore } from "@/components/shared/More";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/misc";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { useAppPath, useEngine } from "@/engine/context";
import { asEngineError } from "@/engine/errors";
import { useCaseResults, useCases, useEngineInfo, useRuns, useTemplates } from "@/engine/hooks";
import type { CaseResults, ResultForce, ResultsWindow } from "@/engine/types";
import { focusFirstWrong } from "@/lib/firstWrong";
import { formatCellCount, formatDateTime, formatNumber, formatRelative, keepUnits } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { coordText } from "./axles";
import { ItsCaseButton } from "./CaseName";
import { CaseStudy } from "./CaseStudy";
import { AXLES_ID, casePath } from "./caseView";
import { useCaseParts } from "./caseParts";
import { useCaseYplus } from "./caseYplus";
import { comparePagePath } from "./compareView";
import { DomainCheck } from "./DomainCheck";
import { checksDomain } from "./domainView";
import { ForceCharts, type WindowMeans } from "./ForceCharts";
import { joined, madeFromNode } from "./MadeFrom";
import { Mean, Ratio } from "./Mean";
import {
  DEFAULT_SPEEDS, MAX_SPEEDS, SPEEDS_TEXT, atSpeeds, carBalance, copText, halfModel, leadNumbers, parseSpeeds, percentText,
  powerText, times, type LeadWhy, type SpeedRow,
} from "./raceNumbers";
import { DriftBadge } from "./Results";
import {
  at, chartWindow, driftText, driftWarns, newtons, ordersText, plusMinus, resultsPagePath, spanText, verticalWord,
  windowNumber, windowOf, windowProblem, windowText,
} from "./resultsView";
import { PartsForces } from "./PartsForces";
import { WallYplus } from "./WallYplus";
import { yplusBehind, yplusWarning } from "./yplusView";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";

/** The engine's own warning of a single symmetry plane, which the half model's line under the numbers says instead. */
const SYMMETRY_WARNING = "Its mesh has a symmetry plane (";

/** Its plain warnings: a drift over 1 %, a symmetry plane, no q. */
function Warnings({ warnings }: { warnings: string[] }) {
  return (
    <div role="note" className="mb-4 rounded-xl border border-warning/25 bg-warning-soft/60 p-4">
      <div className="flex gap-3">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-semibold">Before you compare it</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-muted-foreground">
            {warnings.map((w) => <li key={w}>{keepUnits(w)}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** What its numbers are averaged over, before them: the window in words, and the judge's verdict on the run. Change
 * the window goes to the Averaging window's From, under the charts. */
function Over({ doc, onChange }: { doc: CaseResults; onChange: () => void }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 text-[0.8125rem] text-muted-foreground">
      <p>
        {windowText(doc)}{" "}
        <button type="button" onClick={onChange} className={cn(LINK, "whitespace-nowrap")}>Change the window</button>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span>The <Term name="judge">judge&apos;s verdict</Term></span> <JudgeBadge verdict={doc.verdict} why term />
      </div>
    </div>
  );
}

/** The race-car numbers (raceNumbers.leadNumbers, as the Overview shows its newest case's): its total group's ClA, CdA
 * and ClA/CdA, each ± how sure it is, with the drift of the force each is of (a warning when that counts); and the
 * whole car's aero balance, the share of its downforce or lift on the front axle, with its centre of pressure.
 * Doubled: a half model's, for the whole car. Two by two on a phone, so all four are on its first screen, and four
 * across from 1280 px. Why a number isn't there in this page's words: the note under them says the rest.
 *
 * A row that wraps, not a grid's columns: a tile is never narrower than its number and unit, which keep to one line
 * (a flex item is at least as wide as what can't wrap in it), so where a reader's own letter spacing (WCAG 1.4.12)
 * makes "0.03333 m²" too wide for half a 390 px phone's row, its tile takes the row to itself, rather than the number
 * running out of it. */
function Headline({ doc, doubled }: { doc: CaseResults; doubled: boolean }) {
  const to = useAppPath();
  const why = (w: LeadWhy | undefined): ReactNode =>
    w === "no-q" ? "Without q, ½ ρ U²: the note below says why"
      : w === "old" ? "Your engine is older than the balance (API 1.28): update Mesh Doctor for it"
        : w === "no-axles"
          ? <><Link to={to(`${casePath(doc.case)}#${AXLES_ID}`)} className={LINK}>Set its axles</Link> on its case&apos;s page</>
          : w === "not-worked-out" ? "Not worked out: the note below says why" : undefined;
  return (
    <div className="mb-4 flex flex-wrap gap-3 sm:gap-4">
      {leadNumbers(doc, doubled).map((n) => (
        <StatTile key={n.label} label={<Symbols text={n.label} />} value={n.value} hint={n.note ?? why(n.why)}
          tone={n.warn ? "warning" : undefined} icon={n.warn ? TriangleAlert : undefined} className={TILE_IN_ROW} />
      ))}
    </div>
  );
}

/** Each of Headline's tiles in its row: the whole of it under 300 px, half from there and a quarter from 1280 px, less
 *  the gaps (0.75rem, then 1rem from 640 px), then growing to fill it. Each is half a pixel short of its share, so
 *  two that fit share a row evenly however it rounds, and one too wide for its share takes a row to itself rather than
 *  squeezing the tile beside it. */
const TILE_IN_ROW = "grow basis-full min-[18.75rem]:basis-[calc(50%-0.375rem-0.5px)] sm:basis-[calc(50%-0.5rem-0.5px)] " +
  "xl:basis-[calc(25%-0.75rem-0.5px)]";

/** A half model's line, under the numbers it doubles: a mesh with a single symmetry plane may be half a car, so they
 * are the whole car's, doubled, unless you say it isn't half a car. The forces and coefficients by group stay its
 * run's own. */
function HalfCar({ doc, doubled, onDoubled }: { doc: CaseResults; doubled: boolean; onDoubled: (v: boolean) => void }) {
  return (
    <label className="mb-4 flex items-start gap-2 text-[0.8125rem]">
      <input type="checkbox" checked={doubled} onChange={(e) => onDoubled(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-primary" />
      <span className="min-w-0">
        <span className="font-medium">Double it for the whole car</span>
        <span className="block text-xs wrap-break-word text-muted-foreground">
          Its mesh has a symmetry plane ({doc.symmetry[0]}), so it may be half a car: doubled, its{" "}
          <Sym text="ClA" /> and <Sym text="CdA" /> above, its forces at other speeds and its forces per part below
          are the whole car&apos;s. Its <Sym text="ClA/CdA" />, aero balance and shares are the same either way, and
          its forces and coefficients by group are the half&apos;s, as its run gives them.
        </span>
      </span>
    </label>
  );
}

/** The whole car's aero balance (API 1.28): how its downforce or lift splits between the axles it is about, from the
 * moments of the group balanceGroup names, each ± how sure it is; a whole model's side force, yaw and roll too. A half
 * model's axle loads are the whole car's, doubled, as its tiles are; its share and centre of pressure are the same for
 * both halves. None without the case's axles or moments in its forces (its tile says why). */
function BalanceCard({ doc, doubled }: { doc: CaseResults; doubled: boolean }) {
  const to = useAppPath();
  const b = carBalance(doc);
  const g = doc.groups.find((x) => x.name === doc.balanceGroup);
  if (!b || !g || !doc.axles) return null;
  const k = doubled ? 2 : 1;
  const flow = doc.axes.flow.slice(-1);
  const m = coordText;
  const { front, rear, wheelbase, ground } = doc.axles;
  const whole = g.side != null || g.yaw != null || g.roll != null;
  return (
    <Card className="mb-4">
      <CardHeader>
        <div>
          <CardTitle>Aero balance</CardTitle>
          <CardDescription>
            How its {verticalWord(doc).toLowerCase()} splits between its axles, from the moments of {g.name}.
          </CardDescription>
          <CardMore>
            Its front axle at {flow} = {m(front)}, its rear at {flow} = {m(rear)} (a wheelbase of {m(wheelbase)}), its
            ground at {doc.axes.up} = {m(ground)}, as set on its{" "}
            <Link to={to(`${casePath(doc.case)}#${AXLES_ID}`)} className={LINK}>case&apos;s page</Link>. The moments are
            about the front tyres&apos; line on the ground, so its drag&apos;s pitching moment counts.
            {doubled && " Its axle loads are the whole car's, doubled; its share and centre of pressure are the same for both halves."}
            {!whole && !doubled && " Half a model has no side force, yaw or roll."}
          </CardMore>
        </div>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
          <Field label="Front axle (N)"><Mean f={times(b.front, k)} /></Field>
          <Field label="Rear axle (N)"><Mean f={times(b.rear, k)} /></Field>
          <Field label="On the front axle">
            {b.share ? <Ratio text={percentText(b.share.mean)} u={b.share.u == null ? null : b.share.u * 100} unit="points" /> : "–"}
          </Field>
          <Field label="Centre of pressure">
            {b.cop ? <Ratio text={copText(b.cop.mean)} u={b.cop.u} unit="m" /> : "–"}
          </Field>
          {whole && (
            <>
              <Field label="Side force (N)"><Mean f={g.side ?? null} /></Field>
              <Field label="Yaw (N m)"><Mean f={g.yaw ?? null} /></Field>
              <Field label="Roll (N m)"><Mean f={g.roll ?? null} /></Field>
            </>
          )}
        </dl>
      </CardContent>
    </Card>
  );
}

/** Its downforce or lift, drag and drag power at the speeds you pick, in km/h, and at its run's own: from its run's
 * means by the square of the speed (its drag power by the cube). The speeds are this page's: nothing keeps them. On a
 * phone each speed is a row of three, as the force groups' cards are, as four columns didn't fit 320 px. */
function SpeedsCard({ doc, doubled }: { doc: CaseResults; doubled: boolean }) {
  const id = useId();
  const phone = usePhone();
  const [text, setText] = useState(SPEEDS_TEXT);
  const [speeds, setSpeeds] = useState(DEFAULT_SPEEDS);
  const parsed = parseSpeeds(text);
  const problem = "problem" in parsed ? parsed.problem : null;
  const rows = atSpeeds(doc, speeds, doubled ? 2 : 1);
  const word = verticalWord(doc);
  const N = (x: number | null) => (x == null ? "–" : `${formatNumber(x)}\u00a0N`);
  const speed = (r: SpeedRow) => `${formatNumber(r.kmh, 4)}\u00a0km/h`;
  const ms = (r: SpeedRow) => `${formatNumber(r.ms, 3)}\u00a0m/s`;
  const what = `${doubled ? "The whole car's" : "Its"} ${word.toLowerCase()}, drag and drag power`;
  return (
    <Card className="mb-4">
      <CardHeader>
        <div>
          <CardTitle>At other speeds</CardTitle>
          <CardDescription>
            {rows ? `${what} at each speed.` : "Without its freestream speed (its 0/U), its forces can't be taken to other speeds."}
          </CardDescription>
          {rows && (
            <CardMore>
              From its run&apos;s at {formatNumber(doc.Uinf)}&nbsp;m/s, by the square of the speed (its drag power by the
              cube): as they are while its coefficients don&apos;t change with the speed.
            </CardMore>
          )}
        </div>
      </CardHeader>
      {rows && (
        <>
          <CardContent>
            <label htmlFor={`${id}-speeds`} className="block text-sm font-medium">Speeds (km/h)</label>
            <Input
              id={`${id}-speeds`}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                const p = parseSpeeds(e.target.value);
                if ("speeds" in p) setSpeeds(p.speeds); // a mistake leaves the last speeds' table, under it
              }}
              aria-invalid={problem ? true : undefined}
              aria-describedby={`${id}-hint`}
              autoComplete="off"
              className={cn("mt-1.5 w-full max-w-xs tabular-nums", problem && "border-danger")}
            />
            <p id={`${id}-hint`} className={cn("mt-2 text-xs", problem ? "text-danger" : "text-muted-foreground")}>
              {problem ?? `Up to ${MAX_SPEEDS}, with commas or spaces between. Its run's own speed is there too.`}
            </p>
          </CardContent>
          {phone ? (
            <ul aria-label={`${what} at each speed`} className="divide-y divide-border border-t border-border">
              {rows.map((r) => (
                <li key={r.kmh} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-medium tabular-nums">{speed(r)}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">{ms(r)}</span>
                    {r.own && <Badge tone="primary">Its run</Badge>}
                  </div>
                  {/* Three across from 22.5rem (360 px at the usual text size), two below it with the drag power
                      under them: in a third of a 280 px window, or of a 390 px one with the text at 24 px, "Downforce"
                      ran 5 and 17 px out of its column. */}
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 min-[22.5rem]:grid-cols-3">
                    <Field label={word}><span className="tabular-nums">{N(r.vertical)}</span></Field>
                    <Field label="Drag"><span className="tabular-nums">{N(r.drag)}</span></Field>
                    <Field label="Drag power"><span className="tabular-nums">{powerText(r.power)}</span></Field>
                  </dl>
                </li>
              ))}
            </ul>
          ) : (
            <Table aria-label={`${what} at each speed`}>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Speed</TH>
                  <TH className="text-right">{word}</TH>
                  <TH className="text-right">Drag</TH>
                  <TH className="text-right">Drag power</TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.kmh}>
                    <TD className="whitespace-nowrap">
                      <span className="tabular-nums">{speed(r)}</span>
                      {r.own && <Badge tone="primary" className="ml-2">Its run</Badge>}
                      <div className="text-xs tabular-nums text-muted-foreground">{ms(r)}</div>
                    </TD>
                    <TD className="text-right tabular-nums whitespace-nowrap">{N(r.vertical)}</TD>
                    <TD className="text-right tabular-nums whitespace-nowrap">{N(r.drag)}</TD>
                    <TD className="text-right tabular-nums whitespace-nowrap">{powerText(r.power)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </>
      )}
    </Card>
  );
}

/** The window's form: From and To ask for another window (the address keeps it), and The judge's window goes back.
 * The window the numbers are over, and the judge's verdict, are said by the numbers (Over). `id` starts its fields'
 * ids: From's is `${id}-from`, for Change the window. */
function WindowCard({ id, name, doc, w }: { id: string; name: string; doc: CaseResults | undefined; w: ResultsWindow }) {
  const to = useAppPath();
  const navigate = useNavigate();
  const [from, setFrom] = useState(w.from == null ? "" : String(w.from));
  const [upTo, setUpTo] = useState(w.to == null ? "" : String(w.to));
  const problem = windowProblem(from, upTo);
  const [f, t] = [windowNumber(from), windowNumber(upTo)];
  const crossed = f != null && t != null && f >= t;
  const judges = w.from == null && w.to == null;
  const unit = doc == null ? "" : doc.transient ? " (s)" : " (iteration)";
  const hint = `The forces after From, up to and with To, in ${doc?.transient ? "seconds of flow" : doc ? "iterations"
    : "iterations or a transient run's seconds of flow"}. Leave From empty for the judge's window, and To for the end.`;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (problem) {
      focusFirstWrong(e.currentTarget); // to the field to fix, which says what's wrong
      return;
    }
    void navigate(to(resultsPagePath(name, { from: f, to: t })));
  }
  const field = (key: "from" | "to", label: string, value: string, set: (v: string) => void, bad: boolean) => (
    <div className="space-y-1.5">
      <label htmlFor={`${id}-${key}`} className="block text-sm font-medium">{label}{unit}</label>
      <Input
        id={`${id}-${key}`}
        value={value}
        onChange={(e) => set(e.target.value.trim())}
        inputMode="decimal"
        aria-invalid={bad ? true : undefined}
        aria-describedby={`${id}-hint`}
        autoComplete="off"
        placeholder={key === "from" ? "judge's" : "end"}
        className={cn("w-32 tabular-nums", bad && "border-danger")}
      />
    </div>
  );

  return (
    <Card className="mb-4">
      <CardHeader>
        <div>
          <CardTitle>Averaging window</CardTitle>
          <CardDescription>
            {doc ? `To average its forces over other ${doc.transient ? "times" : "iterations"}, type From and To, or `
              + "drag the edges of the shaded part on the charts above."
              : "Pick the iterations or times to average its forces over."}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate aria-label="Averaging window" className="flex flex-wrap items-end gap-3">
          {field("from", "From", from, setFrom, (from !== "" && f == null) || crossed)}
          {field("to", "To", upTo, setUpTo, (upTo !== "" && t == null) || crossed)}
          <Button type="submit" size="sm" className="mb-px">Average</Button>
          <Button type="button" variant="ghost" size="sm" className="mb-px" disabled={judges}
            onClick={() => void navigate(to(resultsPagePath(name)))}>
            <RotateCcw aria-hidden /> The judge&apos;s window
          </Button>
        </form>
        <p id={`${id}-hint`} className={cn("mt-2 text-xs", problem ? "text-danger" : "text-muted-foreground")}>
          {problem ?? hint}
        </p>
      </CardContent>
    </Card>
  );
}

/** A force's drift: a warning when it counts (over 1 %, of a force large enough to judge), else plain. */
function Drift({ f, doc }: { f: ResultForce | null; doc: CaseResults }) {
  return driftWarns(f, doc) ? <DriftBadge drift={f?.drift ?? null} />
    : <span className="text-[0.8125rem] tabular-nums text-muted-foreground">{driftText(f?.drift)}</span>;
}

/** The standard deviations' columns: they join from xl, where the table has room for them. From md, beside a drift's
 *  warning (a badge as wide as 109 px), the table was 25 px wider than its card at 768 px and 41 at 1024 px, the
 *  sidebar beside it, with a study's drifting cases. */
const SD = "hidden text-right xl:table-cell";

/** A force's three cells: its mean ± how sure it is, its standard deviation (from xl) and its drift. */
function ForceCells({ f, doc }: { f: ResultForce | null; doc: CaseResults }) {
  return (
    <>
      <TD className="text-right tabular-nums whitespace-nowrap">
        {newtons(f)}
        <div className="text-xs text-muted-foreground">{plusMinus(f)}</div>
      </TD>
      <TD className={cn(SD, "tabular-nums text-muted-foreground")}>{formatNumber(f?.sd, 3)}</TD>
      <TD className="text-right"><Drift f={f} doc={doc} /></TD>
    </>
  );
}

const patchesText = (p: string[] | null) => (p ? p.join(", ") : "its patches aren't named in system/");

type Group = CaseResults["groups"][number];

/** The means its numbers are, for its force charts: each group's drag and vertical force over its window, and its
 *  share on the front axle, in %, where it has one. */
function windowMeans(doc: CaseResults | undefined): WindowMeans | null {
  if (doc?.window.from == null) return null;
  const pct = (s: { mean: number; u: number | null } | null | undefined) =>
    s ? { mean: s.mean * 100, u: s.u == null ? null : s.u * 100 } : null;
  return {
    from: doc.window.from, to: doc.window.to,
    groups: new Map(doc.groups.map((g) => [g.name, { drag: g.drag, vertical: g.vertical, share: pct(g.balance?.share) }])),
  };
}

/** A group's name, after its colour on the charts, with its patches under it. */
function GroupName({ g, hues }: { g: Group; hues: Map<string, Hue> }) {
  return (
    <TD>
      <GroupSwatch hue={hueOf(hues, g.name)} className="mr-2" />
      <span className="font-medium wrap-anywhere"><CamelCaseName name={g.name} /></span>
      {g.total && <Badge tone="primary" className="ml-2">Total</Badge>}
      <div className="text-xs text-muted-foreground wrap-anywhere">{patchesText(g.patches)}</div>
    </TD>
  );
}

/**
 * On a phone, each force group a card: its name and patches across the card's width, then its numbers two by two
 * (`fields`), as the Results list's cases are. Their tables there gave a group's name about 70 px, so its patches broke
 * mid-word ("ahmedGrou", "p"), and scrolled sideways by 90 px at 412 px and 182 at 320, with L/D and Cl out of sight.
 */
function GroupCards({ doc, fields }: { doc: CaseResults; fields: (g: Group) => ReactNode }) {
  const hues = groupHues(doc.groups);
  return (
    <ul className="divide-y divide-border border-t border-border">
      {doc.groups.map((g) => (
        <li key={g.name} className="px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <GroupSwatch hue={hueOf(hues, g.name)} />
            <span className="min-w-0 text-sm font-medium wrap-break-word"><CamelCaseName name={g.name} /></span>
            {g.total && <Badge tone="primary">Total</Badge>}
          </div>
          <div className="text-xs text-muted-foreground wrap-break-word">{patchesText(g.patches)}</div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">{fields(g)}</dl>
        </li>
      ))}
    </ul>
  );
}

const num = (x: number | null) => <span className="tabular-nums">{formatNumber(x)}</span>;

function ForcesCard({ doc }: { doc: CaseResults }) {
  const word = verticalWord(doc);
  const hues = groupHues(doc.groups);
  const phone = usePhone();
  return (
    <Card className="mb-4">
      <CardHeader>
        <div>
          <CardTitle>Forces</CardTitle>
          <CardDescription>
            Each force group&apos;s mean over the window, in N, ± how sure it is
            {/* the standard deviation where its column shows */}
            {phone ? " and its drift." : (
              <>
                <span className="xl:hidden"> and its drift.</span>
                <span className="hidden xl:inline">, its standard deviation and its drift.</span>
              </>
            )}
          </CardDescription>
          <CardMore>
            How sure it is: the 95&nbsp;% interval of 5 batch means, from 25 values. Its drift: how far its mean changed
            between the window&apos;s two halves.
          </CardMore>
        </div>
      </CardHeader>
      {/* On a phone, the drag's numbers on the left and the downforce's or lift's on the right; the standard deviation
          shows from xl, as in the table. */}
      {phone ? (
        <GroupCards doc={doc} fields={(g) => (
          <>
            <Field label="Drag (N)"><Mean f={g.drag} /></Field>
            <Field label={`${word} (N)`}><Mean f={g.vertical} /></Field>
            <Field label="Drag drift"><Drift f={g.drag} doc={doc} /></Field>
            <Field label={`${word} drift`}><Drift f={g.vertical} doc={doc} /></Field>
            <Field label="L/D"><span className="tabular-nums">{formatNumber(g.LD, 3)}</span></Field>
          </>
        )} />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Force group</TH>
              <TH className="text-right">Drag (N)</TH>
              <TH className={SD}>sd</TH>
              <TH className="text-right">Drift</TH>
              <TH className="text-right">{word} (N)</TH>
              <TH className={SD}>sd</TH>
              <TH className="text-right">Drift</TH>
              <TH className="text-right">L/D</TH>
            </TR>
          </THead>
          <TBody>
            {doc.groups.map((g) => (
              <TR key={g.name}>
                <GroupName g={g} hues={hues} />
                <ForceCells f={g.drag} doc={doc} />
                <ForceCells f={g.vertical} doc={doc} />
                <TD className="text-right tabular-nums">{formatNumber(g.LD, 3)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

function CoefficientsCard({ doc }: { doc: CaseResults }) {
  const word = verticalWord(doc);
  const hues = groupHues(doc.groups);
  const phone = usePhone();
  const q = doc.q == null
    ? "Without its freestream speed (0/U) and density (rhoInf), CdA and ClA can't be worked out."
    : `CdA and ClA are each force over q, ½ ρ U² = ${formatNumber(doc.q)}\u00a0Pa (ρ ${formatNumber(doc.rho)}\u00a0kg/m³, `
      + `U ${formatNumber(doc.Uinf)}\u00a0m/s).`;
  return (
    <Card className="mb-4">
      <CardHeader>
        <div>
          <CardTitle>Coefficients</CardTitle>
          <CardDescription>
            <Symbols text={doc.q == null ? q : "Each force group's CdA and ClA, and its Cd and Cl."} />
          </CardDescription>
          <CardMore>
            {doc.q != null && <Symbols text={`${q} `} />}<Sym text="Cd" /> and <Sym text="Cl" /> are over ½ ρ U² Aref
            of the forceCoeffs function object that covers its patches; <Sym text="ClA" /> and <Sym text="Cl" /> are
            of its {word.toLowerCase()}.
          </CardMore>
        </div>
      </CardHeader>
      {/* On a phone, the drag's on the left and the downforce's or lift's on the right, then the area they are over */}
      {phone ? (
        <GroupCards doc={doc} fields={(g) => (
          <>
            <Field label={<><Sym text="CdA" /> (m²)</>}>{num(g.CdA)}</Field>
            <Field label={<><Sym text="ClA" /> (m²)</>}>{num(g.ClA)}</Field>
            <Field label={<Sym text="Cd" />}>{num(g.Cd)}</Field>
            <Field label={<Sym text="Cl" />}>{num(g.Cl)}</Field>
            <Field label="Aref (m²)">{num(g.Aref)}</Field>
          </>
        )} />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Force group</TH>
              <TH className="text-right"><Sym text="CdA" /> (m²)</TH>
              <TH className="text-right"><Sym text="ClA" /> (m²)</TH>
              <TH className="hidden text-right sm:table-cell">Aref (m²)</TH>
              <TH className="text-right"><Sym text="Cd" /></TH>
              <TH className="text-right"><Sym text="Cl" /></TH>
            </TR>
          </THead>
          <TBody>
            {doc.groups.map((g) => (
              <TR key={g.name}>
                <GroupName g={g} hues={hues} />
                <TD className="text-right tabular-nums">{formatNumber(g.CdA)}</TD>
                <TD className="text-right tabular-nums">{formatNumber(g.ClA)}</TD>
                <TD className="hidden text-right tabular-nums sm:table-cell">{formatNumber(g.Aref)}</TD>
                <TD className="text-right tabular-nums">{formatNumber(g.Cd)}</TD>
                <TD className="text-right tabular-nums">{formatNumber(g.Cl)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

function ResidualsCard({ doc }: { doc: CaseResults }) {
  const fields = Object.entries(doc.residuals);
  if (!fields.length) return null;
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Residuals</CardTitle>
          <CardDescription>How far each fell up to the window&apos;s end.</CardDescription>
          <CardMore>From the largest of its first 10 values to the median of its last 20.</CardMore>
        </div>
      </CardHeader>
      <Table>
        <THead>
          <TR className="hover:bg-transparent">
            {/* First from sm: on a phone the four columns were 48 px wider than a 320 px screen's card, Fell cut off */}
            <TH>Field</TH>
            <TH className="hidden text-right sm:table-cell">First</TH>
            <TH className="text-right">Final</TH>
            <TH className="text-right">Fell</TH>
          </TR>
        </THead>
        <TBody>
          {fields.map(([field, r]) => (
            <TR key={field}>
              <TD className="font-mono text-[0.8125rem]">{field}</TD>
              <TD className="hidden text-right tabular-nums sm:table-cell">{formatNumber(r.first, 3)}</TD>
              <TD className="text-right tabular-nums">{formatNumber(r.final, 3)}</TD>
              <TD className="text-right tabular-nums whitespace-nowrap">{ordersText(r.orders)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Card>
  );
}

/** The last window's numbers, dimmed while another is averaged. */
function Dim({ busy, children }: { busy: boolean; children: ReactNode }) {
  return <div className={cn("transition-opacity", busy && "opacity-60")} aria-busy={busy || undefined}>{children}</div>;
}

/** Why there are no numbers to show: nothing to average yet, or a window it can't take (not-ready), or one the demo
 * didn't record (unavailable). */
function Refused({ code, message, demo }: { code: string; message: string; demo: boolean }) {
  const title = code === "unavailable" && demo ? "Not in the demo" : "Nothing to average";
  return (
    <Card className="p-5" role="status">
      <div className="flex gap-3">
        <Hourglass className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">{keepUnits(message)}</p>
        </div>
      </div>
    </Card>
  );
}

export function CaseResultsPage() {
  const { name = "" } = useParams();
  useTitle(`Results of ${name}`);
  const { mode } = useEngine();
  const to = useAppPath();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const w = windowOf(params);
  const q = useCaseResults(name, w);
  const doc = q.data;
  const e = q.isError ? asEngineError(q.error) : null;
  const runs = useRuns(false);
  const solved = runs.data?.items.some((r) => r.name === name) ?? false;
  // A case Mesh Doctor made: what from, with the settings it was made with that differ from its template's own.
  const cases = useCases();
  const made = cases.data?.made?.[name];
  const templates = useTemplates(made != null);
  const from = madeFromNode(made, templates.data?.items);
  // Its wall y+, as its case's page has it (API 1.30): the walls out of range are said with its warnings too.
  const yplus = useCaseYplus(name);
  // Its forces per part, as its case's page has them (API 1.33).
  const parts = useCaseParts(name);
  // Its domain size, as its case's page has it, from an engine that checks it (API 1.34).
  const info = useEngineInfo();
  const formId = useId();
  // A half model's numbers are the whole car's, doubled, unless you say it isn't half a car.
  const [doubled, setDoubled] = useState(true);
  // The force charts stand above the window's form, and until their history is read they're a line high: drawn, they
  // push the form down, out of sight. So Change the window, pressed before then, brings From back once they are.
  const drawnFor = useRef<string | null>(null);
  const fromAgain = useRef(false);
  const chartsDrawn = useCallback(() => {
    drawnFor.current = name;
    if (!fromAgain.current) return;
    fromAgain.current = false;
    const from = document.getElementById(`${formId}-from`);
    if (from && document.activeElement === from) from.scrollIntoView({ block: "center" });
  }, [name, formId]);

  // Change the window: the Averaging window's From in sight and focused, to type another start in.
  function changeWindow() {
    const from = document.getElementById(`${formId}-from`);
    if (!from) return;
    from.focus({ preventScroll: true });
    from.scrollIntoView({ block: "center" });
    fromAgain.current = drawnFor.current !== name;
  }

  const sub = joined([
    "Results",
    doc && `${doc.transient ? "Transient" : "Steady"}, ${spanText(doc)}`,
    doc?.cells != null && formatCellCount(doc.cells),
    from,
    // The exact time too, as a run's page gives it: a touch screen or the keyboard can't hover for it.
    doc?.updated && `forces written ${formatRelative(doc.updated)} (${formatDateTime(doc.updated)})`,
    mode === "demo" && "recorded demo",
  ]);
  // Its header, and under it the study it is a case of, if it is one.
  const header = (
    <>
    <PageHeader
      title={name}
      description={sub}
      actions={(
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" asChild>
            <Link to={to("/results")}><ArrowLeft />Results</Link>
          </Button>
          <ItsCaseButton name={name} />
          <Button variant="secondary" asChild>
            <Link to={to(comparePagePath({ a: name }))}><ArrowLeftRight />Compare…</Link>
          </Button>
          {solved && (
            <Button variant="ghost" asChild>
              <Link to={to(`/solve/${encodeURIComponent(name)}`)}><Play />Its run</Link>
            </Button>
          )}
        </div>
      )}
    />
    <CaseStudy name={name} page="results" />
    </>
  );
  // The form starts again from the address's window when it changes (Back, or The judge's window).
  const windowCard = <WindowCard key={`${w.from}:${w.to}`} id={formId} name={name} doc={doc} w={w} />;
  // The charts' window is the address's as soon as it changes, while the numbers for it are still being averaged.
  const charts = (
    <ForceCharts name={name} window={chartWindow(w, doc)} means={windowMeans(doc)} balanceGroup={doc?.balanceGroup}
      onDrawn={chartsDrawn}
      onWindow={(from, upTo) => void navigate(to(resultsPagePath(name, { from, to: upTo })))} />
  );

  if (!doc) {
    if (e?.code === "not-found") {
      const old = e.message.startsWith("no such API route");
      return (
        <>
          {header}
          <Card>
            <EmptyState icon={ChartLine} title={old ? "Your engine can't show results yet" : "No such case"}>
              {old ? "It is older than the Results screen (it speaks API 1.22 or older). Update Mesh Doctor on your "
                + "computer, then see them here." : `The engine has no case ${name} in its cases folder: it may have `
                + "been renamed or deleted. "}
              {!old && <Link to={to("/results")} className={LINK}>See the cases with results</Link>}
            </EmptyState>
          </Card>
        </>
      );
    }
    const asked = w.from != null || w.to != null;
    return (
      <>
        {header}
        {asked && windowCard}
        {e && (e.code === "not-ready" || e.code === "unavailable") ? (
          <>
            <Refused code={e.code} message={e.message} demo={mode === "demo"} />
            {/* the run's forces, to move the window back to where there are some */}
            <div className="mt-4">{charts}</div>
          </>
        ) : q.isError ? (
          <ErrorPanel error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : (
          <Card className="p-5">
            <p role="status" className="text-sm text-muted-foreground">Averaging its forces…</p>
          </Card>
        )}
      </>
    );
  }

  // A half model's line says what the engine's warning of its symmetry plane does, with the choice: not both. The walls
  // whose y+ is out of range follow the engine's warnings.
  const half = halfModel(doc);
  const ydoc = yplus.q.data;
  const pdoc = parts.q.data;
  const yWarning = ydoc ? yplusWarning(ydoc) : null;
  const warnings = [
    ...(half ? doc.warnings.filter((x) => !x.startsWith(SYMMETRY_WARNING)) : doc.warnings),
    ...(yWarning ? [yWarning] : []),
  ];
  return (
    <>
      {header}
      {q.isError && (
        <ErrorPanel compact className="mb-4" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      )}
      {/* its numbers first, and what they are over; the warnings under them; its forces at other speeds; the window's
          form under the charts */}
      <Dim busy={q.isPlaceholderData}>
        <Over doc={doc} onChange={changeWindow} />
        <Headline doc={doc} doubled={half && doubled} />
        {half && <HalfCar doc={doc} doubled={doubled} onDoubled={setDoubled} />}
      </Dim>
      {warnings.length > 0 && <Warnings warnings={warnings} />}
      <Dim busy={q.isPlaceholderData}>
        <BalanceCard doc={doc} doubled={half && doubled} />
        <SpeedsCard doc={doc} doubled={half && doubled} />
        <ForcesCard doc={doc} />
      </Dim>
      {charts}
      {windowCard}
      <Dim busy={q.isPlaceholderData}>
        <CoefficientsCard doc={doc} />
        <ResidualsCard doc={doc} />
      </Dim>
      {/* its forces per part, its domain size and its wall y+ at its foot, where the engine has them */}
      {parts.can && (
        <div className="mt-4">
          <PartsForces name={name} solved doubled={doubled}>
            {pdoc && yplusBehind(pdoc, doc.window.to) && (
              <p className="text-[0.8125rem] text-muted-foreground">
                Worked out at {doc.transient ? "" : "iteration "}{at(doc, Number(pdoc.time))}, before this
                window&apos;s end at {at(doc, doc.window.to)}: Work out again reads its latest result.
              </p>
            )}
          </PartsForces>
        </div>
      )}
      {checksDomain(info.data?.apiVersion) && (
        <div className="mt-4">
          <DomainCheck name={name} />
        </div>
      )}
      {yplus.can && (
        <div className="mt-4">
          <WallYplus name={name} solved>
            {ydoc && yplusBehind(ydoc, doc.window.to) && (
              <p className="text-[0.8125rem] text-muted-foreground">
                Worked out at {doc.transient ? "" : "iteration "}{at(doc, Number(ydoc.time))}, before this
                window&apos;s end at {at(doc, doc.window.to)}: Work out again reads its latest result.
              </p>
            )}
          </WallYplus>
        </div>
      )}
    </>
  );
}
