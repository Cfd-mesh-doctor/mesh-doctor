// SPDX-License-Identifier: GPL-3.0-or-later
// A case's own page (/cases/:name): everything about one case in one place, as the plan drew it (PLAN.md section 4),
// each part in brief, leading to the screen that has all of it. Its results first: the judge's verdict and the numbers
// its results page leads with (ClA, CdA, ClA/CdA and the aero balance, each ± how sure it is, with how far its forces
// still drift; a half model's doubled for the whole car, as its line says), with Its results and Compare…; without its
// axles, its balance's Set its axles leads to them, below. Then its mesh (its cells, its
// repair runs with their verdicts and reports, Repair…), its solve (a case Mesh Doctor made: its run; a case you made
// with a result: Plan a transient run…; the copies and transient runs made from it), its pictures and its A/B tests.
// Under its results, its aero balance: where its axles are, set here (Set axles…, API 1.28), and each axle's load
// and its centre of pressure once its results give them (its share on the front axle leads its results, above; a
// half model's loads doubled for the whole car); its results' balance tile leads here (#axles). Then
// its forces per part (API 1.33, PartsForces.tsx, which its results page shows too): each part's drag and downforce
// or lift with its share as a bar, its walls on opening it, and the check against its run's total, as a parts job
// worked them out, which Work out forces per part starts (#parts). Then its domain size (API 1.34, DomainCheck.tsx,
// which its results page shows too): the blockage and the room around the model against the usual limits, the ground
// under it and its wheels, with the engine's plain warnings, read from the case before a run (#domain). Then
// its wall layers (API 1.29): on each wall that asked for layers, how many grew and how thick, beside what its
// snappyHexMeshDict asks for, with the engine's plain warnings where they are missing or thin, and its first layer
// with the y+ it gives by a flat-plate estimate before a run (API 1.32; the Solve dialogs' note on them leads here,
// #walls). Then its y+ (API 1.30, WallYplus.tsx, which its results page shows too): each wall's against the range
// its treatment needs, as a yplus job worked it out, which Work out y+ starts (#yplus).
// The Cases screen's names lead here, as does the case named under a repair run, a repair job and an A/B test, and
// Its case on a run's, a case's results', a set of pictures', a repair's report's and an A/B test's pages and on each
// side Compare compares (CaseName.tsx). Each part asks the engine for its own list, so one an older engine lacks, or
// that fails, leaves the others as they are.
import {
  ArrowLeft, ArrowLeftRight, ChartLine, FlaskConical, FolderOpen, Hourglass, Image, Layers, Play, Ruler, Scale, Wrench,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { AbStateBadge, JudgeBadge, RunStateBadge, ToneBadge, VerdictBadge } from "@/components/shared/badges";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { NUMBERS, ROW_NAME, RowCard } from "@/components/shared/listRow";
import { More } from "@/components/shared/More";
import { EmptyState, Field, PageHeader } from "@/components/shared/page";
import { When } from "@/components/shared/When";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useAppPath, useEngine } from "@/engine/context";
import {
  IDLE_POLL_MS, useAbtests, useCases, useJobs, usePictureSets, useRepairs, useResultsList, useRuns, useTemplates,
  useVariants, useWalls,
} from "@/engine/hooks";
import { isActive, type CaseResults } from "@/engine/types";
import { caseName } from "@/engine/verdict";
import { cellsField } from "@/estimate/estimate";
import { formatCellCount, formatCount, formatInt, formatNumber, keepUnits } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { changeText } from "@/pages/report/tone";
import { abRows } from "@/report/abtest";
import { axesOf, coord, rearOf } from "./axles";
import { AxlesDialog, type CaseAxles } from "./AxlesDialog";
import { Go, ITEM, LINE, Part, Unloaded, Warnings } from "./casePart";
import { AXLES_ID, DOMAIN_ID, PARTS_ID, WALLS_ID, YPLUS_ID, casePath, caseRepairs, madeFromCase } from "./caseView";
import { comparePagePath } from "./compareView";
import { setHeading, setPath } from "./pictureSets";
import { LeadCells } from "./LeadCells";
import { joined, madeFromNode } from "./MadeFrom";
import { Mean, Ratio } from "./Mean";
import { carBalance, copText, halfModel, times } from "./raceNumbers";
import { resultsPagePath, spanText, verticalWord } from "./resultsView";
import { RunLine } from "./RunLine";
import { MakePicturesDialog } from "./MakePictures";
import { runRows } from "./solveStart";
import { StartRepairDialog } from "./StartRepair";
import { CasePlanDialog } from "./TransientPlan";
import {
  WALL_STATES, askLine, estimateFact, estimateValue, hasEstimates, mmText, motionWord, pastEdge, plateLine, wallsBadge,
  wallsOf,
} from "./wallsView";
import { DomainCheck } from "./DomainCheck";
import { PartsForces } from "./PartsForces";
import { WallYplus } from "./WallYplus";
import { rangeText } from "./yplusView";

/** Its results over the judge's window: the numbers its results page leads with (LeadCells.tsx, as the Overview has
 *  the newest case's), a half model's doubled for the whole car, as its results page doubles them unless told
 *  otherwise, and said so. */
function ResultsPart({ name, doc, pending, error, solved }: {
  name: string; doc: CaseResults | undefined; pending: boolean; error: unknown; solved: boolean | null;
}) {
  const to = useAppPath();
  const half = doc ? halfModel(doc) : false;
  return (
    <Part
      icon={ChartLine}
      title="Results"
      badge={doc?.verdict ? <JudgeBadge verdict={doc.verdict} why /> : undefined}
      line={doc ? [
        doc.transient ? "Transient" : "Steady", spanText(doc), "over the judge's window",
        ...(half ? ["a half model, doubled for the whole car"] : []),
      ].join(" · ") : undefined}
      actions={doc && (
        <>
          <Go to={to(resultsPagePath(name))} icon={ChartLine} primary>Its results</Go>
          <Go to={to(comparePagePath({ a: name }))} icon={ArrowLeftRight}>Compare…</Go>
        </>
      )}
    >
      {doc ? (
        <LeadCells doc={doc} doubled={half} here />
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

/** Its aero balance (API 1.28): each axle's load and its centre of pressure once its results give them (its share
 *  on the front axle leads its Results part, above it), a half model's loads doubled for the whole car as its results
 *  page gives them; where its axles are, each axle's load above its place; and the form that sets them. Its results'
 *  balance tile leads here (#axles). */
function AxlesPart({ name, all, doc, onSet }: {
  name: string;
  /** GET /cases' axles: undefined from an engine older than API 1.28 */
  all: Readonly<Record<string, CaseAxles>> | undefined;
  doc: CaseResults | undefined;
  onSet: () => void;
}) {
  const to = useAppPath();
  const set = all?.[name];
  const axes = axesOf(doc?.axes);
  const word = doc ? verticalWord(doc).toLowerCase() : "downforce or lift";
  const b = doc ? carBalance(doc) : null;
  const k = doc && halfModel(doc) ? 2 : 1;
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
          Set where its axles are, and its results give how its {word} splits between them: each axle&apos;s load,
          the share on the front axle and its centre of pressure.
        </p>
      ) : (
        <>
          {b && (
            <dl className="mb-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
              <Field label="Front axle load (N)"><Mean f={times(b.front, k)} /></Field>
              <Field label="Rear axle load (N)"><Mean f={times(b.rear, k)} /></Field>
              <Field label="Centre of pressure" className="col-span-2">
                {b.cop ? <Ratio text={copText(b.cop.mean)} u={b.cop.u} unit="m" /> : "–"}
              </Field>
            </dl>
          )}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
            <Field label={`Front axle${x} (m)`}><span className="tabular-nums">{coord(set.front)}</span></Field>
            <Field label={`Rear axle${x} (m)`}>
              <span className="tabular-nums">{axes ? coord(rearOf(set.front, set.wheelbase, axes)) : "–"}</span>
            </Field>
            <Field label="Wheelbase (m)"><span className="tabular-nums">{coord(set.wheelbase)}</span></Field>
            <Field label={`Ground${axes ? `, ${axes.up}` : ""} (m)`}><span className="tabular-nums">{coord(set.ground)}</span></Field>
          </dl>
          {b && k === 2 && (
            <p className={LINE}>
              Its mesh has a symmetry plane, so its axle loads are the whole car&apos;s, doubled, as its results give them.
            </p>
          )}
          {!b && (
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
 *  warnings. From an engine of API 1.32 on, each wall's first layer, the y+ it gives by a flat-plate estimate before a
 *  run (or that the wall moves or slips, which has none) and the range its wall treatment needs, with the plate it
 *  comes from. Without the table, why: no log (a mesh made another way), layers off, none asked for, or snappyHexMesh
 *  still at it. On a phone each wall is a card in the table's order. The Solve dialogs' note on its layers leads
 *  here (#walls). */
function WallsPart({ name }: { name: string }) {
  const walls = useWalls(name);
  const phone = usePhone();
  const doc = walls.data;
  const shown = doc ? wallsOf(doc) : [];
  const badge = doc ? wallsBadge(doc) : null;
  const asked = doc ? askLine(doc.settings) : "";
  const est = doc ? hasEstimates(doc) : false;
  const plate = doc ? plateLine(doc) : "";
  // With the first layer and its y+, the total thickness and its share from xl, and the range and faces from 2xl:
  // so a laptop's table keeps each wall's name on a line.
  const wide = est ? "hidden xl:table-cell" : "";
  const faces = est ? "hidden 2xl:table-cell" : "hidden md:table-cell";
  const label = `Wall layers of ${name}`;
  return (
    <Part
      id={WALLS_ID}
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
          : doc?.state !== "added" ? <p className={LINE}>{keepUnits(doc?.note ?? "")}</p>
            : (
              <>
                {phone ? (
                  <ul aria-label={label} className="-mx-5 divide-y divide-border border-y border-border">
                    {shown.map((p) => (
                      <RowCard key={p.name} opens={false} name={<span className={ROW_NAME}>{p.name}</span>}
                        badge={<ToneBadge shown={WALL_STATES[p.state]} />}
                        facts={[
                          `${formatNumber(p.layers, 3)}${p.asked != null ? ` of ${p.asked}` : ""} layers`,
                          `${mmText(p.thickness)}\u00a0mm${p.percent != null ? `, ${formatNumber(p.percent, 3)}\u00a0% of asked` : ""}`,
                          estimateFact(p),
                          formatCount(p.faces, "face"),
                        ].filter(Boolean)} />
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
                          <TH className={cn(NUMBERS, wide)}>Thickness (mm)</TH>
                          <TH className={cn(NUMBERS, wide)}>Of asked (%)</TH>
                          {est && (
                            <>
                              <TH className={NUMBERS}>First layer (mm)</TH>
                              <TH className={NUMBERS}>Estimated y+</TH>
                              <TH className="hidden 2xl:table-cell">Needs</TH>
                            </>
                          )}
                          <TH className={cn(NUMBERS, faces)}>Faces</TH>
                        </TR>
                      </THead>
                      <TBody>
                        {shown.map((p) => (
                          <TR key={p.name}>
                            <TD className={ROW_NAME}>{p.name}</TD>
                            <TD><ToneBadge shown={WALL_STATES[p.state]} /></TD>
                            <TD className={NUMBERS}>
                              {formatNumber(p.layers, 3)}{p.asked != null && ` of ${p.asked}`}
                            </TD>
                            <TD className={cn(NUMBERS, wide)}>{mmText(p.thickness)}</TD>
                            <TD className={cn(NUMBERS, wide)}>{formatNumber(p.percent, 3)}</TD>
                            {est && (
                              <>
                                <TD className={NUMBERS}>{mmText(p.firstLayer)}</TD>
                                <TD className={NUMBERS}>
                                  {p.yplus != null ? (
                                    <>
                                      {estimateValue(p)}
                                      {pastEdge(p) && <span className="text-warning">, {pastEdge(p)}</span>}
                                    </>
                                  ) : motionWord(p) ? <span className="text-muted-foreground">{motionWord(p)}</span> : "–"}
                                </TD>
                                <TD className="hidden whitespace-nowrap 2xl:table-cell">{rangeText(p.range ?? null)}</TD>
                              </>
                            )}
                            <TD className={cn(NUMBERS, faces)}>{formatInt(p.faces)}</TD>
                          </TR>
                        ))}
                      </TBody>
                    </Table>
                  </div>
                )}
                <Warnings items={doc.warnings} />
                {asked && <p className={LINE}>Asked for: {asked}.</p>}
                {plate && <p className={LINE}>{plate}</p>}
                <More label="How to read it">
                  Read from the table snappyHexMesh writes at the end of its log once it has added the layers. Layers:
                  how many grew on average over the wall&apos;s faces, a face without any counting 0. Of asked: their
                  thickness as a share of the thickness its snappyHexMeshDict asks for. A wall&apos;s layers grew with
                  at least 90&nbsp;% of the layers asked for and 60&nbsp;% of the thickness; they are thin with fewer or
                  thinner ones, and mostly missing under half the layers asked for. Layers missing on a wing&apos;s
                  trailing edge or in a ground gap can move its forces with no other sign.
                  {est && (
                    <>
                      {" "}First layer: the one at the wall, from their thickness where they grew and the expansion
                      ratio. Estimated y+: what that first layer gives before a run, on a flat plate as long as the
                      case&apos;s lRef at its speed, whose skin friction (Cf = 0.026&nbsp;Re<sup>−1/7</sup>) gives the
                      shear velocity u&tau; = U&nbsp;&radic;(Cf/2), so y+ = first layer &times; u&tau; / &nu;. Only a
                      still wall has one: a moving ground or a turning wheel has no such shear. Needs: the y+ its wall
                      treatment needs, as Wall y+ below judges a run&apos;s. The real y+ varies along a wall, highest
                      where the flow is fastest: Work out y+ gives it once it has solved.
                    </>
                  )}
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

  // What it was made from, the case a copy or a transient run was made from the link to that case's page.
  const origin = made ? madeFromNode(made, templates.data?.items, true) : "A case you made";
  const header = (
    <PageHeader
      title={name}
      description={joined([
        exists && origin,
        exists && cells != null && formatCellCount(cells),
        mode === "demo" && "recorded demo",
      ])}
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
        <PartsForces id={PARTS_ID} name={name} solved={pictured} />
        <DomainCheck id={DOMAIN_ID} name={name} />
        <WallsPart name={name} />
        <WallYplus id={YPLUS_ID} name={name} solved={pictured} />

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
