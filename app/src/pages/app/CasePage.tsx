// SPDX-License-Identifier: GPL-3.0-or-later
// A case's own page (/cases/:name): everything about one case in one place, as the plan drew it (PLAN.md section 4),
// each part in brief, leading to the screen that has all of it. Its results first: the judge's verdict, its drag, its
// downforce or lift, L/D and how far they still drift, with Its results and Compare…. Then its mesh (its cells, its
// repair runs with their verdicts and reports, Repair…), its solve (a case Mesh Doctor made: its run; a case you made
// with a result: Plan a transient run…; the copies and transient runs made from it), its pictures and its A/B tests.
// Under its results, its aero balance: where its axles are, set here (Set axles…, API 1.28), and the share of its
// downforce or lift on the front axle once its results give it; its results' balance tile leads here (#axles). Then
// its wall layers (API 1.29): on each wall that asked for layers, how many grew and how thick, beside what its
// snappyHexMeshDict asks for, with the engine's plain warnings where they are missing or thin. Then its y+ (API 1.30):
// each wall's against the range its treatment needs, as a yplus job worked it out, which Work out y+ starts.
// The Cases screen's names lead here, as do a run's, a case's results' and a set of pictures' pages (Its case). Each
// part asks the engine for its own list, so one an older engine lacks, or that fails, leaves the others as they are.
import {
  ArrowLeft, ArrowLeftRight, ChartLine, FlaskConical, FolderOpen, Gauge, Hourglass, Image, Layers, ListChecks, Play,
  Ruler, Scale, TriangleAlert, Wrench, type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router";
import { AbStateBadge, JudgeBadge, RunStateBadge, ToneBadge, VerdictBadge } from "@/components/shared/badges";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { NUMBERS, ROW_NAME, RowCard } from "@/components/shared/listRow";
import { More } from "@/components/shared/More";
import { EmptyState, Field, PageHeader } from "@/components/shared/page";
import { When } from "@/components/shared/When";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardTitleRow } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useAppPath, useEngine } from "@/engine/context";
import { asEngineError, explain } from "@/engine/errors";
import {
  IDLE_POLL_MS, useAbtests, useCases, useEngineInfo, useJobs, usePictureSets, useRepairs, useResultsList, useRuns,
  useStartJob, useTemplates, useVariants, useWalls, useYplus,
} from "@/engine/hooks";
import { isActive, type CaseResults } from "@/engine/types";
import { caseName } from "@/engine/verdict";
import { cellsField } from "@/estimate/estimate";
import { formatCellCount, formatCount, formatInt, formatNumber } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { changeText } from "@/pages/report/tone";
import { abRows } from "@/report/abtest";
import { axesOf, coord, rearOf } from "./axles";
import { AxlesDialog, type CaseAxles } from "./AxlesDialog";
import { AXLES_ID, casePath, caseRepairs, madeFromCase } from "./caseView";
import { comparePagePath } from "./compareView";
import { setHeading, setPath } from "./pictureSets";
import { carBalance, percentText, uText } from "./raceNumbers";
import { sentence } from "./readiness";
import { DriftBadge } from "./Results";
import { headlineDrift, newtons, plusMinus, resultsPagePath, spanText, totalGroup, verticalWord } from "./resultsView";
import { RunLine } from "./RunLine";
import { MakePicturesDialog } from "./MakePictures";
import { madeFrom, runRows } from "./solveStart";
import { StartRepairDialog } from "./StartRepair";
import { CasePlanDialog } from "./TransientPlan";
import { WALL_STATES, askLine, mmText, wallsBadge, wallsOf } from "./wallsView";
import {
  TREATMENTS, YPLUS_STATES, areaText, rangeText, yplusBadge, yplusJobOf, yplusText, yplusWalls,
} from "./yplusView";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";
/** A link of its own in a list or a line: 24 px tall for a finger (WCAG 2.5.8). */
const ITEM = `${LINK} inline-flex min-h-6 items-center wrap-anywhere`;
const LINE = "text-[0.8125rem] text-muted-foreground";

/** One part of the page: its title with its icon and what goes beside it (a verdict, a state), a line under it, what
 *  it shows, and the buttons that lead on. One with an id is a place a link leads to (/cases/a#axles): it takes the
 *  focus there, so a screen reader reads it, and stops below the site's top bar. */
function Part({ id, icon: Icon, title, badge, line, children, actions }: {
  id?: string; icon: LucideIcon; title: string; badge?: ReactNode; line?: ReactNode; children?: ReactNode;
  actions?: ReactNode;
}) {
  const titleId = useId();
  return (
    <Card id={id} tabIndex={id ? -1 : undefined} aria-labelledby={id ? titleId : undefined}
      className={cn("flex flex-col",
        id && "scroll-mt-20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none")}>
      <CardHeader className="block">
        <CardTitleRow>
          <CardTitle id={titleId} className="flex items-center gap-2">
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            {title}
          </CardTitle>
          {badge}
        </CardTitleRow>
        {line && <CardDescription>{line}</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {children}
        {actions && <div className="mt-auto flex flex-wrap gap-2 pt-1">{actions}</div>}
      </CardContent>
    </Card>
  );
}

/** What a part's list says when it didn't load: an engine older than the list, or why it failed. */
function Unloaded({ error, what, since }: { error: unknown; what: string; since: string }) {
  const e = asEngineError(error);
  return (
    <p className={LINE}>
      {e.code === "not-found"
        ? `Your engine is older than ${what} (API ${since}): update Mesh Doctor to see them here.`
        : `${sentence(what)} didn't load. ${explain(e).title}.`}
    </p>
  );
}

/** A button that leads to another page. */
function Go({ to, icon: Icon, children, primary }: { to: string; icon: LucideIcon; children: ReactNode; primary?: boolean }) {
  return (
    <Button variant={primary ? "secondary" : "ghost"} size="sm" asChild>
      <Link to={to}><Icon aria-hidden />{children}</Link>
    </Button>
  );
}

/** The engine's plain warnings, in a note. */
function Warnings({ items }: { items: readonly string[] }) {
  if (!items.length) return null;
  return (
    <div role="note" className="rounded-lg border border-warning/25 bg-warning-soft/60 p-3">
      <div className="flex gap-2.5">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <ul className="min-w-0 space-y-1 text-[0.8125rem] text-muted-foreground">
          {items.map((w) => <li key={w}>{w}</li>)}
        </ul>
      </div>
    </div>
  );
}

/** Its results over the judge's window, as the Results screen's cards give them. */
function ResultsPart({ name, doc, pending, error, solved }: {
  name: string; doc: CaseResults | undefined; pending: boolean; error: unknown; solved: boolean | null;
}) {
  const to = useAppPath();
  const g = doc ? totalGroup(doc) : undefined;
  return (
    <Part
      icon={ChartLine}
      title="Results"
      badge={doc?.verdict ? <JudgeBadge verdict={doc.verdict} why /> : undefined}
      line={doc ? [doc.transient ? "Transient" : "Steady", spanText(doc), "over the judge's window"].join(" · ") : undefined}
      actions={doc && (
        <>
          <Go to={to(resultsPagePath(name))} icon={ChartLine} primary>Its results</Go>
          <Go to={to(comparePagePath({ a: name }))} icon={ArrowLeftRight}>Compare…</Go>
        </>
      )}
    >
      {doc ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          <Field label="Drag (N)">
            <span className="tabular-nums">{newtons(g?.drag)}</span>{" "}
            <span className="text-xs text-muted-foreground">{plusMinus(g?.drag)}</span>
          </Field>
          <Field label={`${verticalWord(doc)} (N)`}>
            <span className="tabular-nums">{newtons(g?.vertical)}</span>{" "}
            <span className="text-xs text-muted-foreground">{plusMinus(g?.vertical)}</span>
          </Field>
          <Field label="L/D"><span className="tabular-nums">{formatNumber(g?.LD, 3)}</span></Field>
          <Field label="Drift"><DriftBadge drift={headlineDrift(doc)} /></Field>
        </dl>
      ) : pending ? (
        <p className={LINE}>…</p>
      ) : error ? (
        <Unloaded error={error} what="results" since="1.23" />
      ) : (
        <p className={LINE}>
          {solved === false
            ? "Not solved yet: its forces show here, averaged over the judge's window, once it solves."
            : "No force history yet: a case shows its results once it has solved with a forces or forceCoeffs "
              + "function object."}
        </p>
      )}
    </Part>
  );
}

/** Its aero balance (API 1.28): where its axles are, the share of its downforce or lift on the front axle once its
 *  results give it, and the form that sets them. Its results' balance tile leads here (#axles): the part comes after
 *  its cases list, so it scrolls itself into view once it is there. */
function AxlesPart({ name, all, doc, onSet }: {
  name: string;
  /** GET /cases' axles: undefined from an engine older than API 1.28 */
  all: Readonly<Record<string, CaseAxles>> | undefined;
  doc: CaseResults | undefined;
  onSet: () => void;
}) {
  const to = useAppPath();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === `#${AXLES_ID}`) document.getElementById(AXLES_ID)?.scrollIntoView({ block: "start" });
  }, [hash]);
  const set = all?.[name];
  const axes = axesOf(doc?.axes);
  const word = doc ? verticalWord(doc).toLowerCase() : "downforce or lift";
  const share = doc ? carBalance(doc)?.share : null;
  const x = axes ? `, ${axes.flow}` : "";
  return (
    <Part
      id={AXLES_ID}
      icon={Scale}
      title="Aero balance"
      actions={all && (
        <Button variant="secondary" size="sm" onClick={onSet}>
          <Ruler aria-hidden />{set ? "Change axles…" : "Set axles…"}
        </Button>
      )}
    >
      {!all ? (
        <p className={LINE}>
          Your engine is older than the aero balance (API 1.28): update Mesh Doctor to set its axles here.
        </p>
      ) : !set ? (
        <p className={LINE}>
          Set where its axles are, and its results give how its {word} splits between them: the share on the front
          axle and its centre of pressure.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
            <Field label="On the front axle">
              {share ? (
                <>
                  <span className="tabular-nums">{percentText(share.mean)}</span>{" "}
                  {share.u != null && (
                    <span className="text-xs whitespace-nowrap text-muted-foreground">± {uText(share.u * 100)} points</span>
                  )}
                </>
              ) : "–"}
            </Field>
            <Field label={`Front axle${x} (m)`}><span className="tabular-nums">{coord(set.front)}</span></Field>
            <Field label={`Rear axle${x} (m)`}>
              <span className="tabular-nums">{axes ? coord(rearOf(set.front, set.wheelbase, axes)) : "–"}</span>
            </Field>
            <Field label="Wheelbase (m)"><span className="tabular-nums">{coord(set.wheelbase)}</span></Field>
            <Field label={`Ground${axes ? `, ${axes.up}` : ""} (m)`}><span className="tabular-nums">{coord(set.ground)}</span></Field>
          </dl>
          {!share && (
            <p className={LINE}>
              {!doc ? "Its results give its balance once it has solved."
                : <>Its results give no balance: <Link to={to(resultsPagePath(name))} className={ITEM}>their notes</Link> say why.</>}
            </p>
          )}
        </>
      )}
    </Part>
  );
}

/** Its wall layers (API 1.29), from the table snappyHexMesh writes at the end of its log: on each wall that asked for
 *  layers, its state, how many grew on average and how many it asked for, their thickness in mm and as a share of the
 *  thickness asked for, and its faces; what its snappyHexMeshDict asks of their thickness, and the engine's plain
 *  warnings. Without the table, why: no log (a mesh made another way), layers off, none asked for, or snappyHexMesh
 *  still at it. On a phone each wall is a card in the table's order. */
function WallsPart({ name }: { name: string }) {
  const walls = useWalls(name);
  const phone = usePhone();
  const doc = walls.data;
  const shown = doc ? wallsOf(doc) : [];
  const badge = doc ? wallsBadge(doc) : null;
  const asked = doc ? askLine(doc.settings) : "";
  const label = `Wall layers of ${name}`;
  return (
    <Part
      icon={Layers}
      title="Wall layers"
      badge={badge ? <ToneBadge shown={badge} /> : undefined}
      line={doc?.log && doc.updated ? (
        <>
          {doc.state === "added" && (
            <>
              {formatCount(shown.length, "wall")}
              {doc.percent != null && <> · {formatNumber(doc.percent, 3)}&nbsp;% of the thickness asked for</>}
              {" · "}
            </>
          )}
          From {doc.log}, <When iso={doc.updated} />
        </>
      ) : undefined}
    >
      {walls.isPending ? <p className={LINE}>…</p>
        : walls.isError ? <Unloaded error={walls.error} what="wall layers" since="1.29" />
          : doc?.state !== "added" ? <p className={LINE}>{doc?.note}</p>
            : (
              <>
                {phone ? (
                  <ul aria-label={label} className="-mx-5 divide-y divide-border border-y border-border">
                    {shown.map((p) => (
                      <RowCard key={p.name} opens={false} name={<span className={ROW_NAME}>{p.name}</span>}
                        badge={<ToneBadge shown={WALL_STATES[p.state]} />}
                        facts={[
                          `${formatNumber(p.layers, 3)}${p.asked != null ? ` of ${p.asked}` : ""} layers`,
                          `${mmText(p.thickness)} mm${p.percent != null ? `, ${formatNumber(p.percent, 3)} % of asked` : ""}`,
                          formatCount(p.faces, "face"),
                        ]} />
                    ))}
                  </ul>
                ) : (
                  <div className="-mx-5">
                    <Table aria-label={label}>
                      <THead className="border-t">
                        <TR className="hover:bg-transparent">
                          <TH>Wall</TH>
                          <TH>Layers grew</TH>
                          <TH className={NUMBERS}>Layers</TH>
                          <TH className={NUMBERS}>Asked</TH>
                          <TH className={NUMBERS}>Thickness (mm)</TH>
                          <TH className={NUMBERS}>Of asked (%)</TH>
                          <TH className={cn(NUMBERS, "hidden md:table-cell")}>Faces</TH>
                        </TR>
                      </THead>
                      <TBody>
                        {shown.map((p) => (
                          <TR key={p.name}>
                            <TD className={ROW_NAME}>{p.name}</TD>
                            <TD><ToneBadge shown={WALL_STATES[p.state]} /></TD>
                            <TD className={NUMBERS}>{formatNumber(p.layers, 3)}</TD>
                            <TD className={NUMBERS}>{p.asked ?? "–"}</TD>
                            <TD className={NUMBERS}>{mmText(p.thickness)}</TD>
                            <TD className={NUMBERS}>{formatNumber(p.percent, 3)}</TD>
                            <TD className={cn(NUMBERS, "hidden md:table-cell")}>{formatInt(p.faces)}</TD>
                          </TR>
                        ))}
                      </TBody>
                    </Table>
                  </div>
                )}
                <Warnings items={doc.warnings} />
                {asked && <p className={LINE}>Asked for: {asked}.</p>}
                <More label="How to read it">
                  Read from the table snappyHexMesh writes at the end of its log once it has added the layers. Layers:
                  how many grew on average over the wall&apos;s faces, a face without any counting 0. Of asked: their
                  thickness as a share of the thickness its snappyHexMeshDict asks for. A wall&apos;s layers grew with
                  at least 90&nbsp;% of the layers asked for and 60&nbsp;% of the thickness; they are thin with fewer or
                  thinner ones, and mostly missing under half the layers asked for. Layers missing on a wing&apos;s
                  trailing edge or in a ground gap can move its forces with no other sign.
                </More>
              </>
            )}
    </Part>
  );
}

/** y+ on each wall at its latest result (API 1.30), as its newest yplus job worked it out: each wall's state, its
 *  treatment and the y+ that needs, its y+ by area (mean, 95th percentile, highest) and the share of its area in, under
 *  and over that range, with the engine's plain warnings; on a phone a card per wall. Work out y+ starts a yplus job,
 *  which only reads the case; while it works, or when it failed, the card says so. `solved`: it has a written result. */
function YplusPart({ name, solved }: { name: string; solved: boolean }) {
  const { mode } = useEngine();
  const to = useAppPath();
  const info = useEngineInfo();
  const jobs = useJobs();
  const start = useStartJob();
  const phone = usePhone();
  const whyId = useId();
  const can = info.data?.jobKinds?.includes("yplus") ?? false;
  const job = yplusJobOf(jobs.data?.items, name);
  const working = job != null && isActive(job.state);
  const q = useYplus(name, can, job ? `${job.id}:${job.state}` : null);
  const doc = q.data;
  const code = q.isError ? asEngineError(q.error).code : null;
  const shown = doc ? yplusWalls(doc) : [];
  const badge = doc ? yplusBadge(doc) : null;
  const failed = !working && job?.state === "failed" ? job : undefined;
  const demo = mode === "demo";
  const why = demo
    ? `The demo can't work it out${doc ? " again" : ""}: with your own engine paired, this reads the case's latest result.`
    : info.isPending ? "Waiting for your engine's answer."
      : !can ? "Your engine can't work it out yet: update it, as said above."
        : !solved ? "Solve it first: y+ comes from a solved result."
          : working ? "It's being worked out: it shows here once done." : undefined;
  const ready = why == null && !start.isPending;
  const label = `Wall y+ of ${name}`;
  const jobLink = job && <Link to={to(`/jobs?job=${encodeURIComponent(job.id)}`)} className={LINK}>its job</Link>;
  return (
    <Part
      icon={Gauge}
      title="Wall y+"
      badge={badge ? <ToneBadge shown={badge} /> : undefined}
      line={doc ? (
        <>
          {formatCount(shown.length, "wall")}
          {doc.walls.inRange != null && <> · {formatNumber(doc.walls.inRange, 3)}&nbsp;% of their area in range</>}
          {" · "}written time {doc.time}{doc.flow === "mean" && ", its mean flow"}
          {doc.model && <> · {doc.model}</>}
          {job?.state === "done" && job.finished && <> · worked out <When iso={job.finished} /></>}
        </>
      ) : undefined}
      actions={(
        <>
          <Button variant="secondary" size="sm" aria-disabled={!ready || undefined}
            aria-describedby={why ? whyId : undefined} onClick={() => {
              if (ready) start.mutate({ kind: "yplus", params: { name } });
            }}>
            <Gauge aria-hidden />{start.isPending ? "Starting…" : doc ? "Work out again" : "Work out y+"}
          </Button>
          {job && <Go to={to(`/jobs?job=${encodeURIComponent(job.id)}`)} icon={ListChecks}>Its job</Go>}
          {why && <p id={whyId} className={cn(LINE, "basis-full")}>{why}</p>}
        </>
      )}
    >
      {working && (
        <p className={LINE}>
          Being worked out at its latest result{job.started && <>, started <When iso={job.started} /></>}: see {jobLink}.
        </p>
      )}
      {failed && (
        <p className="text-[0.8125rem] text-danger">
          The last try stopped with an error: {failed.error || `exit code ${failed.exitCode ?? "?"}`}. See {jobLink} for
          its log.
        </p>
      )}
      {start.isError && <ErrorPanel compact error={start.error} />}
      {!can && !demo ? (
        info.isPending ? <p className={LINE}>…</p>
          : <p className={LINE}>Your engine is older than wall y+ (API 1.30): update Mesh Doctor to see it here.</p>
      ) : q.isPending && !working ? <p className={LINE}>…</p>
        : !doc ? (
          code === "not-found" ? (
            !working && (
              <p className={LINE}>
                Not worked out yet.{" "}
                {solved ? "Work out y+ runs OpenFOAM's yPlus on its latest result in a throwaway folder of links to it, "
                  + "so the case is only read; it takes seconds."
                  : "It comes from a solved result: solve it first."}
              </p>
            )
          ) : q.isError && <p className={LINE}>Its y+ didn&apos;t load. {explain(asEngineError(q.error)).title}.</p>
        ) : (
          <>
            {phone ? (
              <ul aria-label={label} className="-mx-5 divide-y divide-border border-y border-border">
                {shown.map((w) => (
                  <RowCard key={w.name} opens={false} name={<span className={ROW_NAME}>{w.name}</span>}
                    badge={<ToneBadge shown={YPLUS_STATES[w.state]} />}
                    facts={[
                      `${TREATMENTS[w.treatment]}, needs ${rangeText(w.range)}`,
                      `mean ${yplusText(w.mean)}, 95 % ${yplusText(w.p95)}, highest ${yplusText(w.max)}`,
                      `${areaText(w.inRange)} in range, ${areaText(w.below)} under, ${areaText(w.above)} over`,
                    ]} />
                ))}
              </ul>
            ) : (
              <div className="-mx-5">
                <Table aria-label={label}>
                  <THead className="border-t">
                    <TR className="hover:bg-transparent">
                      <TH>Wall</TH>
                      <TH>y+</TH>
                      <TH className="hidden xl:table-cell">Treatment</TH>
                      <TH>Needs</TH>
                      <TH className={NUMBERS}>Mean</TH>
                      <TH className={cn(NUMBERS, "hidden lg:table-cell")}>95 %</TH>
                      <TH className={cn(NUMBERS, "hidden lg:table-cell")}>Highest</TH>
                      <TH className={NUMBERS}>In range (%)</TH>
                      <TH className={cn(NUMBERS, "hidden md:table-cell")}>Under (%)</TH>
                      <TH className={cn(NUMBERS, "hidden md:table-cell")}>Over (%)</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {shown.map((w) => (
                      <TR key={w.name}>
                        <TD className={ROW_NAME}>{w.name}</TD>
                        <TD><ToneBadge shown={YPLUS_STATES[w.state]} /></TD>
                        <TD className="hidden xl:table-cell">{TREATMENTS[w.treatment]}</TD>
                        <TD className="whitespace-nowrap">{rangeText(w.range)}</TD>
                        <TD className={NUMBERS}>{yplusText(w.mean)}</TD>
                        <TD className={cn(NUMBERS, "hidden lg:table-cell")}>{yplusText(w.p95)}</TD>
                        <TD className={cn(NUMBERS, "hidden lg:table-cell")}>{yplusText(w.max)}</TD>
                        <TD className={NUMBERS}>{formatNumber(w.inRange, 3)}</TD>
                        <TD className={cn(NUMBERS, "hidden md:table-cell")}>{formatNumber(w.below, 3)}</TD>
                        <TD className={cn(NUMBERS, "hidden md:table-cell")}>{formatNumber(w.above, 3)}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            )}
            <Warnings items={doc.warnings} />
            {doc.notes.map((n) => <p key={n} className={LINE}>{n}</p>)}
            <More label="How to read it">
              Worked out by OpenFOAM&apos;s yPlus at the written time shown, each face weighted by its area. Needs: the
              y+ the wall&apos;s treatment needs, from nut&apos;s condition on it: 30 to 300 for wall functions, under
              300 for Spalding&apos;s, which bridges the two, and under 1 where the boundary layer is resolved to the
              wall (a low-Re treatment, or any wall with a transition model). A wall is in range with 90&nbsp;% of its
              area there, and partly with half. Under the range its first cells are thinner than wall functions
              assume, over it they are too tall: either moves its shear, its drag and where the flow leaves it.
            </More>
          </>
        )}
    </Part>
  );
}

export function CasePage() {
  const { name = "" } = useParams();
  useTitle(`Case ${name}`);
  const { mode } = useEngine();
  const to = useAppPath();
  const cases = useCases();
  const repairs = useRepairs();
  const jobs = useJobs();
  const solving = jobs.data?.items.some((j) => j.kind === "solve" && j.name === name && isActive(j.state)) ?? false;
  const runs = useRuns(solving);
  const results = useResultsList();
  const sets = usePictureSets(false, name);
  const abtests = useAbtests(IDLE_POLL_MS);
  const variants = useVariants();
  const made = cases.data?.made?.[name];
  const templates = useTemplates(made != null);
  // The case whose repair dialog is open, and the transient plan of a case you made, when open.
  const [repairing, setRepairing] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [picturing, setPicturing] = useState(false);
  const [axling, setAxling] = useState(false);

  const theirs = useMemo(() => caseRepairs(repairs.data?.items, name), [repairs.data, name]);
  const from = useMemo(() => madeFromCase(cases.data?.made, name), [cases.data, name]);
  const row = useMemo(() => runRows(cases.data?.made, runs.data?.items, jobs.data?.items).find((r) => r.name === name),
    [cases.data, runs.data, jobs.data, name]);
  const tests = useMemo(() => {
    const of = new Map((repairs.data?.items ?? []).map((r) => [r.name, caseName(r.source)]));
    return abRows(abtests.data?.items ?? [], abtests.data?.tests, jobs.data?.items, of, variants.data?.items)
      .filter((r) => r.caseName === name);
  }, [abtests.data, repairs.data, jobs.data, variants.data, name]);
  const doc = results.data?.items.find((d) => d.case === name);
  const cells = cases.data?.cells?.[name] ?? doc?.cells ?? theirs.find((r) => r.nCells != null)?.nCells ?? null;
  const result = made ? null : cases.data?.results?.[name] ?? null;
  const exists = cases.data ? cases.data.items.includes(name) : null;

  const origin = made ? madeFrom(made, templates.data?.items) : "a case you made";
  const header = (
    <PageHeader
      title={name}
      description={[
        exists && origin && sentence(origin),
        exists && cells != null && formatCellCount(cells),
        mode === "demo" && "recorded demo",
      ].filter((x): x is string => typeof x === "string").join(" · ") || undefined}
      actions={(
        <Button variant="secondary" asChild>
          <Link to={to("/cases")}><ArrowLeft />Cases</Link>
        </Button>
      )}
    />
  );

  if (cases.isError && !cases.data) {
    return (
      <>
        {header}
        <ErrorPanel error={cases.error} onRetry={() => cases.refetch()} retrying={cases.isFetching} />
      </>
    );
  }
  if (exists === false) {
    return (
      <>
        {header}
        <Card>
          <EmptyState
            icon={FolderOpen}
            title="No such case"
            action={<Go to={to("/cases")} icon={ArrowLeft} primary>Cases</Go>}
          >
            The engine&apos;s cases folder has no case named {name}: it may have been renamed or deleted.
          </EmptyState>
        </Card>
      </>
    );
  }
  if (exists === null) {
    return (
      <>
        {header}
        <p role="status" className={LINE}>Asking the engine for its cases…</p>
      </>
    );
  }

  const hasPage = row != null && (row.run != null || row.job != null);
  // Pictures are of a time its solve wrote: one with results, a run that wrote one, or a case you made with one.
  const pictured = doc != null || result != null || (row?.run?.written ?? 0) > 0;
  const estimate = cellsField(cells);
  return (
    <>
      {header}
      <div className="space-y-4">
        <ResultsPart name={name} doc={doc} pending={results.isPending} error={results.isError ? results.error : null}
          solved={made ? hasPage : null} />
        <AxlesPart name={name} all={cases.data?.axles} doc={doc} onSet={() => setAxling(true)} />
        <WallsPart name={name} />
        <YplusPart name={name} solved={pictured} />

        <div className="grid gap-4 lg:grid-cols-2">
          <Part
            icon={Wrench}
            title="Mesh"
            line={cells != null ? (
              <>
                <span className="tabular-nums">{formatCellCount(cells)}</span>
                {estimate && <> · <Link to={to(`/estimate?cells=${estimate}`)} className={ITEM}>Size estimate</Link></>}
              </>
            ) : undefined}
            actions={<Button variant="secondary" size="sm" onClick={() => setRepairing(true)}><Wrench aria-hidden />Repair…</Button>}
          >
            {repairs.isPending ? <p className={LINE}>…</p>
              : repairs.isError ? <Unloaded error={repairs.error} what="repair runs" since="1.0" />
                : theirs.length ? (
                  <ul aria-label={`Repair runs of ${name}`} className="divide-y divide-border">
                    {theirs.map((r) => (
                      <li key={r.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm first:pt-0 last:pb-0">
                        {r.verdict ? (
                          <Link to={to(`/repairs/${encodeURIComponent(r.name)}/report`)} aria-label={`Report of ${r.name}`}
                            className={ITEM}>{r.name}</Link>
                        ) : <span className="font-medium wrap-anywhere">{r.name}</span>}
                        <VerdictBadge verdict={r.verdict} empty={r.finished ? "No verdict" : "Not finished"} />
                        {r.finished && <span className={`${LINE} ml-auto whitespace-nowrap`}><When iso={r.finished} /></span>}
                      </li>
                    ))}
                  </ul>
                ) : <p className={LINE}>Not repaired yet: a repair works on a copy, and leaves the case as it is.</p>}
          </Part>

          <Part
            icon={Play}
            title="Solve"
            badge={row ? <RunStateBadge state={row.shown} /> : undefined}
            line={made ? undefined : "A case you made: solved in a terminal of your own, or as a copy (Solve a case you made…)."}
            actions={(
              <>
                {hasPage && <Go to={to(`/solve/${encodeURIComponent(name)}`)} icon={Play} primary>Its run</Go>}
                {made && !hasPage && <Go to={to("/solve")} icon={Play} primary>Go to Solve</Go>}
                {result && (
                  <Button variant="secondary" size="sm" onClick={() => setPlanning(true)}>
                    <Hourglass aria-hidden />Plan a transient run…
                  </Button>
                )}
              </>
            )}
          >
            {row && <p className={LINE}><RunLine row={row} origin={false} /></p>}
            {made && !row && (runs.isPending ? <p className={LINE}>…</p>
              : runs.isError ? <Unloaded error={runs.error} what="runs" since="1.6" /> : null)}
            {(from.copies.length > 0 || from.transient.length > 0) && (
              <dl className="space-y-2">
                {from.copies.length > 0 && <Made label="Copies of it, solved" names={from.copies} />}
                {from.transient.length > 0 && <Made label="Transient runs of it" names={from.transient} />}
              </dl>
            )}
          </Part>

          <Part
            icon={Image}
            title="Pictures"
            actions={pictured && (
              <Button variant="secondary" size="sm" onClick={() => setPicturing(true)}><Image aria-hidden />Make pictures…</Button>
            )}
          >
            {sets.isPending ? <p className={LINE}>…</p>
              : sets.isError ? <Unloaded error={sets.error} what="pictures" since="1.17" />
                : sets.data.items.length ? (
                  <ul aria-label={`Sets of pictures of ${name}`} className="divide-y divide-border">
                    {sets.data.items.map((s) => (
                      <li key={s.set} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm first:pt-0 last:pb-0">
                        <Link to={to(setPath(name, s.set))} className={ITEM}>{setHeading(s)}</Link>
                        {s.count != null && <span className={LINE}>{formatCount(s.count, "picture")}</span>}
                        <span className={`${LINE} ml-auto whitespace-nowrap`}>
                          {s.made ? <When iso={s.made} /> : "Being made"}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : <p className={LINE}>No pictures yet: a set shows cuts through its flow and its vortices.</p>}
          </Part>

          <Part
            icon={FlaskConical}
            title="A/B tests"
            actions={!tests.length && theirs.some((r) => r.verdict)
              ? <Go to={to("/abtests")} icon={FlaskConical}>Go to A/B tests</Go>
              : undefined}
          >
            {abtests.isPending ? <p className={LINE}>…</p>
              : abtests.isError ? <Unloaded error={abtests.error} what="A/B tests" since="1.3" />
                : tests.length ? (
                  <ul aria-label={`A/B tests of ${name}`} className="divide-y divide-border">
                    {tests.map((t) => (
                      <li key={t.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm first:pt-0 last:pb-0">
                        <Link to={to(`/abtests/${encodeURIComponent(t.name)}`)} className={ITEM}>{t.name}</Link>
                        <AbStateBadge state={t.state} queued={t.job?.state === "queued"} />
                        {t.outcome && (
                          <span className={`ml-auto text-[0.8125rem] tabular-nums ${changeText(t.outcome.change)}`}>
                            {t.outcome.ratio.toFixed(2)}×
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={LINE}>
                    No A/B tests yet: one solves a repair run&apos;s original and repaired meshes side by side, to see
                    whether the repair changed the forces.
                  </p>
                )}
          </Part>
        </div>
      </div>

      <StartRepairDialog open={repairing} onOpenChange={setRepairing} source={name} />
      {planning && result && <CasePlanDialog open name={name} result={result} onOpenChange={setPlanning} />}
      <MakePicturesDialog open={picturing} onOpenChange={setPicturing} name={name} />
      <AxlesDialog open={axling} onOpenChange={setAxling} name={name} axles={cases.data?.axles?.[name] ?? null}
        axes={axesOf(doc?.axes)} word={doc ? verticalWord(doc).toLowerCase() : "downforce or lift"} />
    </>
  );
}

/** Cases Mesh Doctor made from this one, each a link to its own page. */
function Made({ label, names }: { label: string; names: readonly string[] }) {
  const to = useAppPath();
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1 text-sm">
        {names.map((n) => <Link key={n} to={to(casePath(n))} className={ITEM}>{n}</Link>)}
      </dd>
    </div>
  );
}
