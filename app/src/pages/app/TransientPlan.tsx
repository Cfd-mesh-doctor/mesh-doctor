// SPDX-License-Identifier: GPL-3.0-or-later
// A solved run's transient plan, on its page (Run.tsx). A steady run that won't settle may be a flow that is unsteady
// in fact, which only a transient run with averaged forces solves. Plan a transient run starts a tplan job (API 1.6),
// which works out from the run's result the time step such a run would need at each Courant number, which cells set
// it (where they are, and what may make them fast: the nearest wall, the flow's speed, a poor shape) and what it
// would cost (GET /tplans/{name}). While it plans, the card says so; once made, it shows the plan, and
// says when the run has been solved further since. The case is only read. With a plan, Start a transient run… starts
// one (TransientDialog in SolveDialog.tsx): a new case of the run's mesh, settings and latest result, solved in time;
// the transient runs made of the run are listed under the plan. The Cases screen plans a case you made that has a
// result (GET /cases' `results`, API 1.8) the same way, in a dialog (CasePlanDialog): planned only, as a transient run
// starts from a solved run of a case Mesh Doctor made. While Plan can't plan (the demo, an engine from before the
// plan), it stays in the Tab order and says why beside it, as a dialog's start button does.
import { Hourglass, RotateCw, Waves } from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { TextWithCode } from "@/components/shared/InlineCode";
import { Term } from "@/components/shared/Term";
import { Button } from "@/components/ui/button";
import { CardMore } from "@/components/shared/More";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { DialogActions, DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useAppPath, useEngine } from "@/engine/context";
import { asEngineError } from "@/engine/errors";
import { useCases, useEngineInfo, useJobs, useStartJob, useTransientPlan } from "@/engine/hooks";
import { isActive, type RunDetail, type TransientPlan } from "@/engine/types";
import { formatInt, keepUnits } from "@/lib/format";
import { JobDialog, StartButton } from "./dialogParts";
import { TransientDialog } from "./SolveDialog";
import { WAIT } from "./startWhy";
import {
  cellSetLine, planHeadline, planIteration, planJobOf, planMade, planProcs, planRows, planStale, regionLines, setBy,
} from "./tplan";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";
const NUM = "text-right tabular-nums";

/** For an engine from before the tplan job (API 1.6). */
export const OLD_ENGINE_TPLAN = "Your engine is older than this page and can't plan a transient run from here yet. "
  + "Update Mesh Doctor (`git pull` in its folder) and restart the engine.";

/** The plan: its time step and hours at each largest Courant number, which cells set it, and where it came from;
 * `since`: what has been solved or written since, when the plan is from an earlier result. */
function PlanView({ plan, what, since }: { plan: TransientPlan; what: "run" | "case"; since: string | null }) {
  const rows = planRows(plan);
  const regions = regionLines(plan);
  const saved = cellSetLine(plan);
  return (
    <div className="space-y-4 text-sm">
      <p className="font-medium">{planHeadline(plan)}</p>
      <Table aria-label="The time step and time of a transient run at each largest Courant number">
        <THead>
          <TR>
            <TH>Largest <Term name="courant">Courant number</Term></TH>
            <TH className={NUM}>Time step</TH>
            <TH className={NUM}>Steps</TH>
            <TH className={NUM}>Time on {planProcs(plan)}</TH>
            <TH className={NUM}>Without the {formatInt(plan.top)} fastest cells</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.co}>
              <TD className="tabular-nums">{r.co}</TD>
              <TD className={NUM}>{r.step}</TD>
              <TD className={NUM}>{r.steps}</TD>
              <TD className={NUM}>{r.time}</TD>
              <TD className={NUM}>{r.without}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <div>
        <p>{setBy(plan)}</p>
        {regions.length > 0 && (
          <>
            <p className="mt-2 text-muted-foreground">Where the fastest are, fastest first:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
              {regions.map((l) => <li key={l}>{l}</li>)}
            </ul>
          </>
        )}
        {saved && <p className="mt-2 text-muted-foreground"><TextWithCode text={saved} /></p>}
      </div>
      {plan.notes && plan.notes.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-[0.8125rem] text-muted-foreground" aria-label="What the plan assumes">
          {plan.notes.map((n) => <li key={n}>{keepUnits(n)}</li>)}
        </ul>
      )}
      <p className="text-[0.8125rem] text-muted-foreground">
        {planMade(plan, what)}
        {since && <> {since}</>}
      </p>
    </div>
  );
}

/** The transient plan of case `name` as it stands: whether the engine plans (API 1.6), its newest tplan job, the plan
 * that job made, and Plan (`begin`: a new tplan job). */
function usePlanOf(name: string) {
  const info = useEngineInfo();
  const jobs = useJobs();
  const start = useStartJob();
  const job = planJobOf(jobs.data?.items, name);
  const planning = job != null && isActive(job.state);
  const can = info.data?.jobKinds?.includes("tplan") ?? false;
  const old = info.data != null && !can;
  const plan = useTransientPlan(name, can, job ? `${job.id}:${job.state}` : null);
  const code = plan.isError ? asEngineError(plan.error).code : null;
  const shown = plan.data;
  const failed = !planning && job?.state === "failed" ? job : undefined;
  const cancelled = !planning && !shown && job?.state === "cancelled";
  const begin = () => start.mutate({ kind: "tplan", params: { name } });
  return { can, old, waiting: info.isPending, job, planning, plan, code, shown, failed, cancelled, start, begin };
}

/** Why Plan (or Plan again) can't plan, in words, or none when it can or the job it asked for is starting: the demo,
 *  an engine from before the plan (said above it too), the engine's answer still on its way, or a plan being made. */
function planWhy(p: ReturnType<typeof usePlanOf>, demo: boolean, what: "run" | "case"): string | undefined {
  if (demo) {
    return p.shown
      ? `The demo can't plan again: with your own engine paired, this plans from the ${what}'s latest result.`
      : `The demo can't plan: with your own engine paired, this reads the ${what}'s result and doesn't solve, about 2\u00a0s `
        + "for half a million cells.";
  }
  if (p.old) return "Your engine can't plan yet: update it, as said above.";
  if (p.waiting) return WAIT;
  if (p.planning) return "A plan is on its way: it shows here once made.";
  return undefined;
}

/** What the plan's job is doing, how it ended, or why there is no plan: a run's card and a case's dialog say it. */
function PlanStatus({ p, name, what }: { p: ReturnType<typeof usePlanOf>; name: string; what: "run" | "case" }) {
  const to = useAppPath();
  const { old, planning, job, failed, cancelled, start, code, plan } = p;
  return (
    <>
      {old && <p className="text-sm text-muted-foreground"><TextWithCode text={OLD_ENGINE_TPLAN} /></p>}
      {planning && job && (
        <div className="text-sm">
          <p>
            {job.state === "queued" ? "Waiting to start" : "Planning"}: OpenFOAM works out each cell&apos;s Courant
            number from this {what}&apos;s result, in a throwaway case of links to it.{" "}
            <Link to={to(`/jobs?job=${encodeURIComponent(job.id)}`)} className={LINK}>Its job</Link>
          </p>
          <Progress className="mt-2 max-w-sm" value={undefined} label={`Planning a transient run of ${name}`} />
        </div>
      )}
      {failed && (
        <p className="text-sm text-danger">
          The plan stopped with an error: {keepUnits(failed.error || `exit code ${failed.exitCode ?? "?"}`)}. See{" "}
          <Link to={to(`/jobs?job=${encodeURIComponent(failed.id)}`)} className={LINK}>its job</Link> for its log.
        </p>
      )}
      {cancelled && <p className="text-sm text-muted-foreground">Its job was cancelled before the plan was made.</p>}
      {start.isError && <ErrorPanel compact error={start.error} />}
      {code != null && code !== "not-found" && (
        <ErrorPanel compact error={plan.error} onRetry={() => void plan.refetch()} retrying={plan.isFetching} />
      )}
    </>
  );
}

/** The run's transient plan: Plan a transient run, the job while it plans, and the plan once made. */
export function TransientPlanCard({ run }: { run: RunDetail }) {
  const to = useAppPath();
  const { mode } = useEngine();
  const p = usePlanOf(run.name);
  const { can, old, planning, code, shown, failed, cancelled, start } = p;
  // Plan can plan; else it says why beside it, in place of what it does.
  const ready = can && !planning && !start.isPending && mode !== "demo";
  const why = planWhy(p, mode === "demo", "run");
  const id = useId();
  const cases = useCases();
  // The transient runs made of this run (GET /cases' `made`: `transientOf`), by name.
  const made = Object.entries(cases.data?.made ?? {}).filter(([, m]) => m.transientOf === run.name).map(([n]) => n).sort();
  const [starting, setStarting] = useState(false);
  const body = old || planning || failed || cancelled || shown || (code != null && code !== "not-found") || start.isError
    || made.length > 0;

  return (
    <Card>
      <CardHeader className="block">
        <CardTitle>Plan a transient run</CardTitle>
        <CardDescription>The time step a transient run of it would need, and how long it would take.</CardDescription>
        <CardMore label="How it works">
          A steady run that won&apos;t settle (the judge&apos;s
          &ldquo;<Term name="plateau">plateau / oscillation</Term>&rdquo;) can be a flow that is
          unsteady in fact, such as a wing-tip vortex or a wake. A transient run with averaged forces is then the way on,
          and it costs far more: this works out from the run&apos;s result the time step it would need, which cells set
          it, and how long it would take. It only reads the case. With a plan, Start a transient run starts one, as
          a new case.
        </CardMore>
      </CardHeader>
      {body && (
        <CardContent className="space-y-4">
          <PlanStatus p={p} name={run.name} what="run" />
          {shown && (
            <PlanView plan={shown} what="run" since={planStale(shown, run)
              ? `The run has been solved to iteration ${formatInt(run.written)} since: Plan again plans from there.` : null} />
          )}
          {made.length > 0 && (
            <p className="text-sm">
              Transient {made.length === 1 ? "run" : "runs"} of it:{" "}
              {made.map((n, i) => (
                <span key={n}>
                  {i > 0 && ", "}
                  <Link to={to(`/solve/${encodeURIComponent(n)}`)} className={`font-mono text-[0.8125rem] ${LINK}`}>{n}</Link>
                </span>
              ))}
            </p>
          )}
        </CardContent>
      )}
      <CardFooter className="flex-wrap">
        {shown && (
          <Button size="sm" disabled={!can || planning} onClick={() => setStarting(true)}>
            <Waves aria-hidden /> Start a transient run…
          </Button>
        )}
        <Button size="sm" variant={shown ? "secondary" : "primary"} aria-disabled={!ready || undefined}
          aria-describedby={id} onClick={() => { if (ready) p.begin(); }}>
          {shown ? <RotateCw aria-hidden /> : <Hourglass aria-hidden />} {shown ? "Plan again" : "Plan a transient run"}
        </Button>
        <span id={id} className="text-muted-foreground">
          {why ?? (shown ? "Plans again from the run's latest result."
            : "It reads the result and doesn't solve: about 2\u00a0s for half a million cells.")}
        </span>
      </CardFooter>
      {shown && <TransientDialog open={starting} onOpenChange={setStarting} target={{ run, plan: shown }} />}
    </Card>
  );
}

/**
 * The Cases screen's Plan a transient run of a case you made, once it has a result (`result`: its latest written time
 * with its face flux, GET /cases' `results`, API 1.8): the plan a tplan job makes of it, as of a run. A transient run
 * starts from a solved run of a case Mesh Doctor made, so a case you made is planned only: Solve a case you made…, on
 * the Solve screen, solves a copy of it, and that run's page starts one. The dialog links it with this case picked
 * (/solve?copy=<case>).
 */
export function CasePlanDialog({ name, result, open, onOpenChange }: {
  name: string;
  result: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const to = useAppPath();
  const { mode } = useEngine();
  const p = usePlanOf(name);
  const { can, planning, shown, start } = p;
  const t = shown ? planIteration(shown) : null;
  const later = t != null && Number(result) > t;
  return (
    <JobDialog open={open} onOpenChange={onOpenChange} wide>
      <DialogTitle>Plan a transient run of {name}</DialogTitle>
      <DialogDescription>
        From its result at time {result}: the time step a transient run would need at each largest Courant number,
        which cells set it, and how long it would take. It only reads the case: about 2&nbsp;s for half a million cells.
      </DialogDescription>
      <div className="mt-4 space-y-4">
        <PlanStatus p={p} name={name} what="case" />
        {shown && (
          <PlanView plan={shown} what="case"
            since={later ? `The case has a later result since, at time ${result}: Plan again plans from there.` : null} />
        )}
        <p className="text-[0.8125rem] text-muted-foreground">
          A transient run starts from a solved run of a case Mesh Doctor made:{" "}
          <Link to={to(`/solve?copy=${encodeURIComponent(name)}`)} className={LINK}>Solve a case you made…</Link>, on
          the Solve screen with this case picked, solves a copy of it, and that run&apos;s page starts one.
        </p>
      </div>
      <DialogActions>
        <DialogClose asChild>
          <Button variant="secondary">Done</Button>
        </DialogClose>
        <StartButton ready={can && !planning && !start.isPending && mode !== "demo"} pending={start.isPending}
          why={planWhy(p, mode === "demo", "case")} onClick={p.begin}>
          {shown ? <RotateCw aria-hidden /> : <Hourglass aria-hidden />} {shown ? "Plan again" : "Plan"}
        </StartButton>
      </DialogActions>
    </JobDialog>
  );
}
