// SPDX-License-Identifier: GPL-3.0-or-later
// The engine at a glance, leading with what a race-car user came for: the newest solved case's numbers (ClA, CdA,
// ClA/CdA and the aero balance, as its results page leads with them) with the judge's verdict, and what is running now
// with how far each job has come. Then the counts, the whole way through (the tiles: its cases, its repair runs, its
// solved cases, its pictures and its active jobs), then its recent jobs and repair runs (each finished one opens its
// report); on your own engine, until its first repair run, Where to start comes first: from a case to its results,
// each step ticked off from what the engine lists. Both start a repair here (the repair dialog), and give the command
// that does the same in a terminal. The engine's version is in the sidebar's footer and on Settings, not here.
import {
  Activity, ArrowRight, ChartLine, FolderOpen, FolderPlus, Image, ListChecks, TriangleAlert, Wrench,
} from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router";
import { When } from "@/components/shared/When";
import { StepList, type Step } from "@/components/shared/Steps";
import { CopyCommand } from "@/components/shared/CopyCommand";
import { DashboardLink } from "@/components/shared/DashboardLink";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { InlineCode, TextWithCode } from "@/components/shared/InlineCode";
import { Symbols } from "@/components/shared/Sym";
import { NoJobsYet } from "@/components/shared/NoJobsYet";
import { JobStateBadge, JudgeBadge, VerdictBadge } from "@/components/shared/badges";
import { CARD_LINK, OPENS_ON_PHONE, PHONE_CARD } from "@/components/shared/listCard";
import { ACTION, ROW_NAME, ROW_NAME_LINK, RowCard, RowName, TIME } from "@/components/shared/listRow";
import { EmptyState, PageHeader, StatTile, TableSkeleton } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardTitleRow } from "@/components/ui/card";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { repairCommand } from "@/engine/commands";
import { useAppPath, useEngine, usePairing } from "@/engine/context";
import { asEngineError } from "@/engine/errors";
import { useCases, useEngineInfo, useJobs, usePictureSets, useRepairs, useResultsList, useRuns } from "@/engine/hooks";
import { isActive, type CaseResults, type Job, type JobKind } from "@/engine/types";
import { caseName, improvedCleanly, madeWorse, newestFirst, runStep, runUpdated, verdictWhy } from "@/engine/verdict";
import { formatCellCount, formatCount } from "@/lib/format";
import { DOCS } from "@/lib/site";
import { usePhone } from "@/lib/usePhone";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { FIRST_RUN_SETUP } from "@/pages/install/commands";
import { CaseName } from "./CaseName";
import { AXLES_ID, casePath } from "./caseView";
import { JobLine, ProgressCell, RunLink } from "./JobParts";
import { NewCaseDialog } from "./NewCase";
import { picturesHint, solvedHint } from "./overviewText";
import { makingPictures } from "./pictureSets";
import { halfModel, leadNumbers, type LeadNumber, type LeadWhy } from "./raceNumbers";
import { resultsPagePath, windowSpan } from "./resultsView";
import { jobOf, runLink, shownJobState } from "./runs";
import { StartRepairDialog } from "./StartRepair";

/** Repairs a copy of a case, in WSL or a Linux terminal: what the app's repair dialog does. */
const REPAIR_COMMAND = "meshdoctor full <case> <name>";
/** What the command's two blanks stand for (`<name>` could be read as your own name), with the mark that ends the
 * sentence there: each blank is kept whole on a line with what's written against it ("<case>," and "<name>).": the
 * mark isn't left at the start of a line). */
const blanks = (end: "." | ",") => (
  <TextWithCode
    text={"(putting a case's name in place of `<case>`, and a name for the repaired copy in place of `<name>`)" + end}
  />
);

const LINK = "font-medium text-primary underline-offset-4 hover:underline";
/** A card's link to its screen, beside its title: 24 px tall, for a finger. */
const TITLE_LINK =
  "inline-flex min-h-6 shrink-0 items-center gap-1 text-[0.8125rem] font-medium whitespace-nowrap text-primary hover:underline";
/** How many repair runs the Overview lists: the newest. */
const RUNS_SHOWN = 6;
/** How many active jobs Running now lists: the newest. */
const ACTIVE_SHOWN = 3;

/** An engine from before a list's routes answers not-found: it has none of them to list, rather than failing to. */
const tooOld = (q: { isError: boolean; error: unknown }) => q.isError && asEngineError(q.error).code === "not-found";

/** What the engine has made after its cases, for Where to start: its solves (GET /runs), its sets of pictures and its
 * solved cases (GET /results); none from an engine too old to list them, or before it has answered. */
interface Made {
  runs: number;
  pictures: number;
  solved: number;
}

/**
 * A newcomer's way through, from a case to its results, each step ticked off from what the engine lists: 1. a case in
 * its cases folder (New case makes one from a template; an engine from before New case gets the README's First run,
 * which sets up OpenFOAM's motorBike tutorial where the engine looks), 2. a repair of a copy of it (started here, or
 * with the first case's command, the names filled in), 3. an A/B test of the repair, 4. a solve, 5. pictures of its
 * flow, 6. its results. The first step not done is the one thing to do next. It shows until the first repair run, so
 * the steps after a repair can only wait; those after it a case solved first ticks off are done. `cases`: the cases
 * the engine found; `jobs`: its jobs, for a step whose job waits or runs (a new case, a repair); `canMake`: it makes
 * cases from templates.
 */
function WhereToStart({ cases, jobs, made, canMake }: {
  cases: readonly string[]; jobs: readonly Job[]; made: Made; canMake: boolean;
}) {
  const to = useAppPath();
  const id = useId();
  const screen = (path: string, label: string) => <Link to={to(path)} className={LINK}>{label}</Link>;
  const busy = (kind: JobKind) => jobs.some((j) => j.kind === kind && isActive(j.state));
  // The first case the engine finds by its name alone, so its command needs no blanks filled in.
  const first = cases.find((c) => repairCommand(c, []) !== null);
  // The repair dialog, which offers that same case first, and the New case dialog.
  const [starting, setStarting] = useState(false);
  const [making, setMaking] = useState(false);
  const start = <Button size="sm" onClick={() => setStarting(true)}><Wrench aria-hidden /> Start a repair…</Button>;
  const aCase: Step = cases.length
    ? {
        title: "Make a case",
        state: "done",
        text: <>{screen("/cases", formatCount(cases.length, "case"))} in the engine's cases folder.</>,
      }
    : busy("case")
      ? {
          title: "Make a case",
          state: "running",
          text: (
            <>
              A new case is being made, and ticks this off once its mesh is made. Its progress is under Running
              now, below, and on the {screen("/jobs?show=active", "Jobs screen")}.
            </>
          ),
        }
      : canMake
        ? {
            title: "Make a case",
            state: "next",
            action: <Button size="sm" onClick={() => setMaking(true)}><FolderPlus aria-hidden /> New case…</Button>,
            text: (
              <>
                None yet. New case makes one from a template, such as the Ahmed body, and meshes it on the
                engine&apos;s computer. For cases of your own, the {screen("/cases", "Cases screen")} says how to point
                the engine at their folder.
              </>
            ),
          }
        : {
            title: "Make a case",
            state: "next",
            // The README's First run, its set-up here to copy: a newcomer needn't leave the app to find what to type.
            block: FIRST_RUN_SETUP.join("\n"),
            text: (
              <>
                None found yet. To try Mesh Doctor on OpenFOAM's motorBike tutorial, run these in a WSL or Linux
                terminal: they copy the tutorial into $FOAM_RUN, where the engine looks, and mesh it, which takes a few
                minutes. The README's{" "}
                <a href={DOCS.firstRun} target="_blank" rel="noreferrer" className={LINK}>First run</a> has the rest. For
                cases of your own, the {screen("/cases", "Cases screen")} says how to point the engine at their folder.
              </>
            ),
          };
  const repair: Step = !cases.length
    ? {
        title: "Repair it",
        state: "later",
        text: "Then a repair, started here or with one command, works on a copy of it, never the case itself.",
      }
    : busy("repair")
      ? {
          title: "Repair it",
          state: "running",
          text: (
            <>
              A repair is under way, and shows on this page once its copy is made. Its progress is under Running
              now, below, and on the {screen("/jobs?show=active", "Jobs screen")}.
            </>
          ),
        }
      : first
        ? {
            title: "Repair it",
            state: "next",
            action: start,
            command: repairCommand(first, []) ?? undefined,
            text: (
              <>
                Start it here, or run this in a WSL or Linux terminal. It repairs a copy of{" "}
                <InlineCode text={first} trail="," /> never the case itself. The run shows on this page
                once the copy is made, and its verdict when it finishes.
                {cases.length > 1 && <> Each other case has its own command on the {screen("/cases", "Cases screen")}.</>}
              </>
            ),
          }
        : {
            // No case the engine finds by its name alone: the command with its blanks, said in words.
            title: "Repair it",
            state: "next",
            action: start,
            command: REPAIR_COMMAND,
            text: (
              <>
                Start it here, or run this in a WSL or Linux terminal {blanks(".")} It repairs a copy, never the case itself. The run shows on
                this page once the copy is made, and its verdict when it finishes.
              </>
            ),
          };
  const steps: Step[] = [
    aCase,
    repair,
    {
      // A test of a repair can't come before one: until then this step waits.
      title: "Test the repair",
      state: "later",
      text: (
        <>
          An A/B test solves the case on its original mesh and on the repaired one, and says whether the repair helps
          the solver: on the {screen("/abtests", "A/B tests screen")}, or from the repair&apos;s report.
        </>
      ),
    },
    made.runs || made.solved
      ? {
          title: "Solve it",
          state: "done",
          text: made.runs
            ? <>{screen("/solve", formatCount(made.runs, "run"))} on the Solve screen.</>
            : <>{screen("/results", formatCount(made.solved, "solved case"))} on the Results screen.</>,
        }
      : {
          title: "Solve it",
          state: "later",
          text: (
            <>
              Solve runs OpenFOAM on the engine&apos;s computer, and a run&apos;s page charts its residuals and forces
              as it goes: on the {screen("/solve", "Solve screen")}.
            </>
          ),
        },
    made.pictures
      ? {
          title: "Picture it",
          state: "done",
          text: <>{screen("/pictures", formatCount(made.pictures, "set"))} of pictures of the flow.</>,
        }
      : {
          title: "Picture it",
          state: "later",
          text: (
            <>
              ParaView draws the solved flow on the engine&apos;s computer: plane cuts, the vortices and any spots of
              unphysical pressure, on the {screen("/pictures", "Pictures screen")}.
            </>
          ),
        },
    made.solved
      ? {
          title: "Read its results",
          state: "done",
          text: <>The {screen("/results", "Results screen")} has {formatCount(made.solved, "solved case")}.</>,
        }
      : {
          title: "Read its results",
          state: "later",
          text: (
            <>
              Each solved case&apos;s drag and downforce or lift, and how sure each mean is, on the{" "}
              {screen("/results", "Results screen")}, where Compare puts two side by side.
            </>
          ),
        },
  ];
  const done = steps.filter((s) => s.state === "done").length;
  return (
    <Card className="mb-6" aria-labelledby={id} data-tour="start">
      <CardHeader className="block">
        <CardTitleRow>
          <CardTitle id={id}>Where to start</CardTitle>
          <span className="shrink-0 text-[0.8125rem] whitespace-nowrap text-muted-foreground">
            {done} of {steps.length} done
          </span>
        </CardTitleRow>
        <CardDescription>
          The whole way through, from a case to its results. Each step ticks itself off once the engine lists it. Or{" "}
          <Link to={to("/first-run")} className={LINK}>try it on the Ahmed body</Link>: a case made from a template,
          solved, repaired and A/B tested, each step started here.
        </CardDescription>
      </CardHeader>
      <StepList steps={steps} />
      <StartRepairDialog open={starting} onOpenChange={setStarting} />
      <NewCaseDialog open={making} onOpenChange={setMaking} />
    </Card>
  );
}

/** Why one of the newest results' numbers isn't there, in a few words: its results page says the rest. Its axles are
 *  set on its case's page, which the words lead to. */
function NewestWhy({ why, name }: { why: LeadWhy; name: string }) {
  const to = useAppPath();
  if (why === "no-axles") {
    return <><Link to={to(`${casePath(name)}#${AXLES_ID}`)} className={LINK}>Set its axles</Link> on its case&apos;s page</>;
  }
  return <>{why === "no-q" ? "Without q, ½ ρ U²: its results say why"
    : why === "old" ? "Needs a newer engine" : "Not worked out: its results say why"}</>;
}

/** One of the newest results' numbers: its label, marked when the force it is of still drifts over 1 % (as the
 *  engine warns: its results page says so), its value, and its note or why it isn't there. */
function LeadCell({ n, name }: { n: LeadNumber; name: string }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-muted-foreground">
        <span><Symbols text={n.label} /></span>
        {n.warn && (
          <>
            <TriangleAlert className="size-3.5 shrink-0 text-warning" aria-hidden />
            <span className="sr-only">(still drifting over 1 %)</span>
          </>
        )}
      </dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{n.value}</dd>
      {(n.note || n.why) && (
        <dd className="mt-1 text-xs wrap-break-word text-muted-foreground">
          {n.note ?? (n.why && <NewestWhy why={n.why} name={name} />)}
        </dd>
      )}
    </div>
  );
}

/**
 * The newest solved case's numbers (the engine lists the newest first), as its results page leads with them
 * (raceNumbers.leadNumbers): ClA, CdA and ClA/CdA, each ± how sure it is, with the drift of the force each is of, and
 * the aero balance with its centre of pressure. A half model's are doubled for the whole car, as its page doubles them
 * unless told otherwise, and the line says so. Its name leads to its results, with the judge's verdict beside it; the
 * line under them says what they are averaged over and when its forces were written; every case's results are a link
 * beside the title. Two by two on a phone, four across from a tablet's width.
 */
function NewestResults({ doc }: { doc: CaseResults }) {
  const to = useAppPath();
  const id = useId();
  const half = halfModel(doc);
  return (
    <Card className="mb-6" aria-labelledby={id}>
      <CardHeader className="block">
        <CardTitleRow>
          <CardTitle id={id} className="flex items-center gap-2">
            <ChartLine className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            Newest results
          </CardTitle>
          <Link to={to("/results")} className={TITLE_LINK}>
            All results <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </CardTitleRow>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link to={to(resultsPagePath(doc.case))}
            className={cn(ROW_NAME, "inline-flex min-h-6 items-center text-sm underline-offset-4 hover:underline")}>
            {doc.case}
          </Link>
          <JudgeBadge verdict={doc.verdict} />
        </div>
        <CardDescription>
          Averaged over {windowSpan(doc)}
          {doc.updated && <> · forces written <When iso={doc.updated} /></>}
          {half && <> · a half model, doubled for the whole car</>}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4 sm:gap-x-6">
          {leadNumbers(doc, half).map((n) => <LeadCell key={n.label} n={n} name={doc.case} />)}
        </dl>
      </CardContent>
    </Card>
  );
}

/** When an active job started, or since when it has waited its turn. */
const since = (j: Job) => (j.started
  ? <>started <When iso={j.started} /></>
  : <>waiting since <When iso={j.created} /></>);

/**
 * What is running now, while anything is: each active job (running, or waiting its turn, as one big job runs at a
 * time), newest first, with how far it has come as the Jobs screen says it (JobParts.tsx) and where its run shows
 * (Follow); its name opens its details on the Jobs screen. On a phone each is a card in that order, which opens them.
 * `jobs`: every job, as an A/B test's step says what its continuation tests.
 */
function RunningNow({ active, jobs }: { active: readonly Job[]; jobs: readonly Job[] }) {
  const to = useAppPath();
  const phone = usePhone();
  const id = useId();
  const shown = active.slice(0, ACTIVE_SHOWN);
  const details = (j: Job) => to(`/jobs?job=${encodeURIComponent(j.id)}`);
  return (
    <Card className="mb-6" aria-labelledby={id}>
      <CardHeader className="block">
        <CardTitleRow>
          <CardTitle id={id} className="flex items-center gap-2">
            <Activity className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            Running now
          </CardTitle>
          <Link to={to("/jobs?show=active")} className={TITLE_LINK}>
            All active jobs <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </CardTitleRow>
      </CardHeader>
      {phone ? (
        <ul className="divide-y divide-border border-t border-border" aria-label="Running now">
          {shown.map((j) => (
            <RowCard key={j.id} name={<Link to={details(j)} className={ROW_NAME_LINK}>{j.name}</Link>}
              line={<JobLine job={j} />} badge={<JobStateBadge state={j.state} />} facts={[since(j)]}>
              <div className="mt-2.5"><ProgressCell job={j} jobs={jobs} /></div>
            </RowCard>
          ))}
        </ul>
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Job</TH>
              <TH>State</TH>
              <TH className="w-2/5">Progress</TH>
              <TH className="hidden xl:table-cell">Started</TH>
              <TH className={ACTION}><span className="sr-only">Actions</span></TH>
            </TR>
          </THead>
          <TBody>
            {shown.map((j) => (
              <TR key={j.id}>
                <TD>
                  <RowName line={<JobLine job={j} />} name={(
                    <Link to={details(j)} className={cn(ROW_NAME, "underline-offset-4 hover:underline")}>{j.name}</Link>
                  )} />
                </TD>
                <TD><JobStateBadge state={j.state} /></TD>
                <TD><ProgressCell job={j} jobs={jobs} /></TD>
                <TD className={cn(TIME, "hidden xl:table-cell")}>{since(j)}</TD>
                <TD className={ACTION}><RunLink job={j} /></TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {active.length > shown.length && (
        <p className="border-t border-border px-5 py-3 text-[0.8125rem] text-muted-foreground">
          The {shown.length} newest of {formatCount(active.length, "active job")}. All of them are on the{" "}
          <Link to={to("/jobs?show=active")} className={LINK}>Jobs screen</Link>.
        </p>
      )}
    </Card>
  );
}

export function Overview() {
  useTitle("Overview");
  const { mode } = useEngine();
  const { pairing } = usePairing();
  const to = useAppPath();
  const info = useEngineInfo();
  const cases = useCases();
  const jobs = useJobs();
  const repairs = useRepairs();
  const jobItems = jobs.data?.items ?? [];
  const phone = usePhone();
  const active = jobItems.filter((j) => isActive(j.state));
  // The way on from a repair: the solves, the solved cases and their pictures.
  const runs = useRuns(active.some((j) => j.kind === "solve"));
  const results = useResultsList();
  const sets = usePictureSets(makingPictures(jobItems));
  // The newest solved case, which the engine lists first.
  const newest = results.data?.items[0];

  const repairItems = repairs.data?.items ?? [];
  const improved = repairItems.filter((r) => improvedCleanly(r.verdict)).length;
  const worse = repairItems.filter((r) => madeWorse(r.verdict)).length;
  const engineLabel = mode === "demo" ? "Recorded demo" : pairing?.engine.replace(/^http:\/\//, "");
  // The engine has answered that it has no repair runs yet (not: the list didn't load).
  const noRuns = repairs.isSuccess && repairItems.length === 0;
  // A newcomer's way through, at the top of your own engine's Overview (the demo has runs already) until its first
  // repair run is listed. Not while its cases are unknown: a list that didn't load isn't empty.
  const whereToStart = mode === "engine" && noRuns && cases.isSuccess;
  // What didn't load, and why, at the top: the engine's own answer first, else the first list that failed. Try again
  // asks again for each one that failed. (An engine too old for the solves, results or pictures has none of them to
  // list: their tiles say so.)
  // The Start a repair card's dialog.
  const [starting, setStarting] = useState(false);
  const queries = [info, cases, jobs, repairs];
  const failed = queries.find((q) => q.isError);
  // Easier than filling in the command's blanks: each case's own command, on the Cases screen.
  const ownCommands = (
    <>
      On the{" "}
      <Link to={to("/cases")} className="font-medium text-primary underline-offset-4 hover:underline">Cases screen</Link>,
      each case has its own, with the names filled in.
    </>
  );
  /** A tile's note for a list the engine is too old to give, or that didn't load. */
  const notListed = (q: { isError: boolean; error: unknown }) =>
    tooOld(q) ? "Needs a newer engine" : q.isError ? "Didn't load" : undefined;

  return (
    <>
      <PageHeader
        title="Overview"
        description={
          <>
            Mesh Doctor on {mode === "demo" ? "a recorded engine" : "this computer"}
            {engineLabel && <span className="ml-2 font-mono text-[0.75rem] text-muted-foreground">{engineLabel}</span>}
          </>
        }
      />
      {failed && (
        <ErrorPanel
          className="mb-6"
          error={failed.error}
          onRetry={() => {
            for (const q of queries) if (q.isError) void q.refetch();
          }}
          retrying={queries.some((q) => q.isError && q.isFetching)}
        />
      )}
      {whereToStart && (
        <WhereToStart
          cases={cases.data?.items ?? []}
          jobs={jobItems}
          canMake={info.data?.jobKinds?.includes("case") ?? false}
          made={{
            runs: runs.data?.items.length ?? 0,
            pictures: sets.data?.items.length ?? 0,
            solved: results.data?.items.length ?? 0,
          }}
        />
      )}

      {/* What a race-car user came for, first: the newest solved case's numbers, and what is running now. */}
      {newest && <NewestResults doc={newest} />}
      {active.length > 0 && <RunningNow active={active} jobs={jobItems} />}

      {/* Then the counts, the way through in its order: the cases, their repairs, the solved cases and their pictures,
          then the jobs. Two by two on a phone (the jobs' across both), three then two from a tablet's width (the two
          a half each: a third left a hole), five across from 1280 px. Each tile leads to its screen, as a newcomer
          taps one. */}
      <div data-tour="tiles" className="grid grid-cols-2 gap-3 rounded-xl sm:grid-cols-6 sm:gap-4 xl:grid-cols-5">
        <StatTile
          className="sm:col-span-2 xl:col-span-1"
          label="Source cases"
          icon={FolderOpen}
          to={to("/cases")}
          loading={cases.isPending}
          value={cases.data?.items.length ?? "–"}
          hint={cases.data?.items.length === 0 ? (
            // None found is the first thing to fix: the tile leads to the Cases screen, which says where the engine
            // looks and how to point it at another folder, and its note says so, in the link's colour.
            <span className="font-medium text-primary">Where the engine looks</span>
          ) : "Only ever read, never changed"}
        />
        <StatTile
          className="sm:col-span-2 xl:col-span-1"
          label="Repair runs"
          icon={Wrench}
          tone="success"
          to={to("/repairs")}
          loading={repairs.isPending}
          value={repairs.data ? repairItems.length : "–"}
          hint={!repairs.data ? undefined : repairItems.length ? (
            `${improved} improved, ${worse ? `${worse} made worse` : "none worse"}`
          ) : (
            // Not "0 improved, none worse": before the first run there is nothing to compare yet.
            "None yet"
          )}
        />
        <StatTile
          className="sm:col-span-2 xl:col-span-1"
          label="Solved cases"
          icon={ChartLine}
          to={to("/results")}
          loading={results.isPending}
          value={results.data ? results.data.items.length : "–"}
          // How many the judge says converged, as the repairs' tile says how many improved.
          hint={results.data ? solvedHint(results.data.items) : notListed(results)}
        />
        <StatTile
          className="sm:col-span-3 xl:col-span-1"
          label="Picture sets"
          icon={Image}
          to={to("/pictures")}
          loading={sets.isPending}
          value={sets.data ? sets.data.items.length : "–"}
          hint={sets.data ? picturesHint(sets.data.items) : notListed(sets)}
        />
        <StatTile
          className="col-span-2 sm:col-span-3 xl:col-span-1"
          label="Active jobs"
          icon={ListChecks}
          tone={active.length ? "primary" : undefined}
          // While jobs are active (running, or waiting their turn: one big job runs at a time), the tile leads to them,
          // as the Jobs screen keeps its filter in its address; else to every job.
          to={to(active.length ? "/jobs?show=active" : "/jobs")}
          loading={jobs.isPending}
          value={jobs.data ? active.length : "–"}
          hint={!jobs.data ? undefined : active.length ? (
            // Its note says so, in the link's colour. The count of jobs on record gives way: both don't fit on the
            // note's one line in a tile a third of the page wide.
            <span className="font-medium text-primary">
              {active.length === 1 ? "Show the active job" : "Show the active jobs"}
            </span>
          ) : jobItems.length ? `${formatCount(jobItems.length, "job")} on record` : (
            // Not "0 jobs on record": as the list under it says, none has been started yet.
            "No jobs yet"
          )}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader className="block">
            <CardTitleRow>
              <CardTitle>Recent jobs</CardTitle>
              <Link
                to={to("/jobs")}
                className={TITLE_LINK}
              >
                All jobs <ArrowRight className="size-3.5" />
              </Link>
            </CardTitleRow>
            <CardDescription>Jobs of every kind, newest first</CardDescription>
          </CardHeader>
          {jobs.isPending ? (
            <TableSkeleton rows={4} cols={3} />
          ) : jobItems.length === 0 ? (
            // A list that didn't load isn't empty: the message at the top says why, and no first steps are offered.
            jobs.isError ? <EmptyState icon={ListChecks} title="The jobs didn't load" /> : <NoJobsYet here />
          ) : phone ? (
            // On a phone, a job is a card that opens as a whole, its details on the Jobs screen, as that screen's
            // cards do: its name and kind, its state beside them. Its name alone was its link, 17 px tall. A
            // running job's progress is in Running now, above, not again here.
            <ul className="divide-y divide-border border-t border-border" aria-label="Recent jobs">
              {jobItems.slice(0, 6).map((j) => (
                <li key={j.id} className={PHONE_CARD}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link to={to(`/jobs?job=${encodeURIComponent(j.id)}`)}
                        className={`font-medium wrap-anywhere underline-offset-4 hover:underline ${CARD_LINK}`}>
                        {j.name}
                      </Link>
                      <div className="text-xs text-muted-foreground wrap-anywhere"><JobLine job={j} /></div>
                    </div>
                    <JobStateBadge state={j.state} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Job</TH>
                  <TH>State</TH>
                  <TH className="hidden text-right sm:table-cell">Started</TH>
                </TR>
              </THead>
              <TBody>
                {jobItems.slice(0, 6).map((j) => (
                  <TR key={j.id}>
                    <TD>
                      {/* Each job opens its details on the Jobs screen, which keeps them in its address. */}
                      <Link to={to(`/jobs?job=${encodeURIComponent(j.id)}`)} className="font-medium underline-offset-4 hover:underline">
                        {j.name}
                      </Link>
                      <div className="text-xs text-muted-foreground wrap-anywhere"><JobLine job={j} /></div>
                    </TD>
                    <TD className="sm:w-48">
                      <JobStateBadge state={j.state} />
                    </TD>
                    <TD className="hidden text-right text-[0.8125rem] whitespace-nowrap text-muted-foreground sm:table-cell">
                      {j.started ? <When iso={j.started} /> : "–"}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>

        <Card className="xl:col-span-2">
          {/* Like Recent jobs: the screen with every run is a link beside the title. */}
          <CardHeader className="block">
            <CardTitleRow>
              <CardTitle>Repair runs</CardTitle>
              <Link
                to={to("/repairs")}
                className={TITLE_LINK}
              >
                All repairs <ArrowRight className="size-3.5" />
              </Link>
            </CardTitleRow>
            <CardDescription>Newest first. The verdict compares checkMesh before and after</CardDescription>
          </CardHeader>
          {repairs.isPending ? (
            <TableSkeleton rows={4} cols={2} />
          ) : repairs.isError && repairItems.length === 0 ? (
            <EmptyState icon={Wrench} title="The repair runs didn't load" />
          ) : noRuns && whereToStart ? (
            // Where to start, at the top of the page, has the steps to the first run and its command: not again here.
            <EmptyState icon={Wrench} title="No repair runs yet">
              Each repair shows here once its copy is made, and its verdict and report when it finishes.
            </EmptyState>
          ) : noRuns ? (
            // The first step, where you look for your runs, when Where to start doesn't show (the cases didn't load):
            // the command card at the bottom of the page gives way to it.
            <EmptyState icon={Wrench} title="No repair runs yet"
              action={<CopyCommand command={REPAIR_COMMAND} className="max-w-full text-left" />}>
              Repair a copy of one of{" "}
              <Link to={to("/cases")} className="font-medium text-primary underline-offset-4 hover:underline">your cases</Link>{" "}
              with this in a WSL or Linux terminal {blanks(",")} or from the engine's dashboard: the run shows here once its
              copy is made.{" "}
              {ownCommands}
            </EmptyState>
          ) : (
            <ul className="divide-y divide-border border-t border-border" aria-label="Repair runs">
              {newestFirst(repairItems).slice(0, RUNS_SHOWN).map((r) => {
                const job = jobOf(jobItems, r.name);
                const link = runLink(r, job);
                const state = shownJobState(r, job);
                // On a phone, which numbers got better or worse, in words: its badge has no hint there (a touch
                // doesn't show one, and the Report link covers the card).
                const why = phone && !state ? verdictWhy(r.verdict) : null;
                return (
                <li key={r.name} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-3 ${link ? OPENS_ON_PHONE : ""}`}>
                  {/* The whole name and case, wrapping rather than cut off (a long name breaks at its hyphens first).
                      On phones the verdict and Report go under them, so the name has the card's width, and the
                      whole run opens its Report. */}
                  <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                    <div className="text-sm font-medium wrap-anywhere">{r.name}</div>
                    <div className="text-xs text-muted-foreground wrap-anywhere">
                      {r.source ? <CaseName name={caseName(r.source)} /> : (runStep(r) ?? "Starting")}
                      {/* The size or the time stays on one line with its dot. */}
                      {r.source
                        ? r.nCells != null && <>{" "}<span className="whitespace-nowrap">· {formatCellCount(r.nCells)}</span></>
                        : runUpdated(r) && <>{" "}<span className="whitespace-nowrap">· <When iso={runUpdated(r)} /></span></>}
                    </div>
                  </div>
                  {/* A list's own badge: a run with no verdict says so, not with a dash; one that a job is making says
                      what the job is doing (running, failed, cancelled), as on the Repairs screen. */}
                  {state ? (
                    <JobStateBadge state={state} />
                  ) : (
                    <VerdictBadge verdict={r.verdict} pending={runStep(r)} empty="No verdict" plain={phone} />
                  )}
                  {/* Its report, or else its job's progress or details. */}
                  {link && (
                    <Link to={to(link.path)} aria-label={`${link.label} of ${r.name}`}
                      className={`shrink-0 text-[0.8125rem] font-medium text-primary hover:underline ${CARD_LINK}`}>
                      {link.label}
                    </Link>
                  )}
                  {why && <p className="basis-full text-xs wrap-break-word text-muted-foreground">{why}</p>}
                </li>
                );
              })}
            </ul>
          )}
          {/* The list keeps to the newest: it says there are more, where they all are, and where each case's latest is. */}
          {repairItems.length > RUNS_SHOWN && (
            <p className="border-t border-border px-5 py-3 text-[0.8125rem] text-muted-foreground">
              The {RUNS_SHOWN} newest of {formatCount(repairItems.length, "run")}. All of them are on the{" "}
              <Link to={to("/repairs")} className={LINK}>Repairs screen</Link>, and each case&apos;s latest on the{" "}
              <Link to={to("/cases")} className={LINK}>Cases screen</Link>.
            </p>
          )}
        </Card>
      </div>

      {/* Once the runs are known, or didn't load: an engine with none has the command in Where to start or its empty
          list instead, so showing the card while they load would show it and then take it away again. */}
      {!repairs.isPending && !noRuns && (
        <Card className="mt-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
            <Wrench className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            {/* The app's own way first. This card is also where the engine's dashboard stays linked once the empty
                lists that first offer it have gone, and where the command for a terminal stays. */}
            <CardTitle>Start a repair</CardTitle>
            <CardDescription>
              Pick one of your cases: the engine repairs a copy of it, so the case itself is never
              changed, and the run shows under Repair runs once the copy is made. Or start one from <DashboardLink />,
              or with this command in a WSL or Linux terminal {blanks(".")} {ownCommands}
            </CardDescription>
          </div>
          <div className="flex flex-col items-start gap-2 sm:w-80">
            <Button size="sm" onClick={() => setStarting(true)}><Wrench aria-hidden /> Start a repair…</Button>
            <CopyCommand command={REPAIR_COMMAND} className="w-full" />
          </div>
        </Card>
      )}
      <StartRepairDialog open={starting} onOpenChange={setStarting} />
    </>
  );
}
