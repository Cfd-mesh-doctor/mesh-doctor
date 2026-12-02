// SPDX-License-Identifier: GPL-3.0-or-later
// The Solve screen: OpenFOAM cases set up and run on the computer the engine runs on. It leads with what you came to
// do: its buttons start a case, New case (a case made from a template, API 1.5, NewCase.tsx), and Solve a case you
// made… (a copy of one of yours, which Mesh Doctor never changes, CopyDialog; /solve?copy=<case> opens it with that
// case picked, as the Cases screen's plan of a case you made links it). Under them, Ready to solve?, the engine's self
// check (GET /check, API 1.4: what `meshdoctor check` prints, as JSON), in a line: what it found that a solve needs
// most, with Show the checks for the list (each check with what it found, and a warning's or a problem's fix with its
// command to copy, then the largest mesh the free memory takes), which opens by itself for a warning or a problem.
// Then Runs: each case Mesh Doctor made with its solve (API 1.6: GET /runs), in the row pattern of every list
// (listRow.tsx): its name with what it is doing and how far it has come, its state, its cells, when it ended, and its
// page (Run.tsx), or Solve… for one not solved yet (SolveDialog.tsx); a transient run of a solved run (started from
// that run's page) is listed as one, in seconds. Last, Verify install solves the coarse Ahmed body as
// the accuracy check did and compares its drag (VerifyInstall.tsx).
import { ChevronDown, CircleCheck, CircleX, CopyPlus, FolderPlus, Play, RefreshCw, Search, TriangleAlert } from "lucide-react";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { RunStateBadge } from "@/components/shared/badges";
import { CopyCommand } from "@/components/shared/CopyCommand";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { InlineCode, TextWithCode } from "@/components/shared/InlineCode";
import { EmptyState, PageHeader } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardMore } from "@/components/shared/More";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, CardTitleRow } from "@/components/ui/card";
import { Progress, Skeleton } from "@/components/ui/misc";
import { useAppPath, useEngine } from "@/engine/context";
import { asEngineError } from "@/engine/errors";
import { useCases, useJobs, useReadiness, useRuns, useTemplates } from "@/engine/hooks";
import { isActive, type Readiness, type ReadinessCheck, type Template } from "@/engine/types";
import { formatCellCount, formatCells, formatCount, formatDateTime, keepUnits } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { SearchInput } from "@/components/shared/SearchInput";
import { When } from "@/components/shared/When";
import { ACTION, NUMBERS, ROW_NAME, ROW_NAME_LINK, RowCard, RowName, TIME } from "@/components/shared/listRow";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { NewCaseDialog } from "./NewCase";
import { RunLine } from "./RunLine";
import { useFilterSaid, useNameFilter } from "./nameFilter";
import { CopyDialog, SolveDialog } from "./SolveDialog";
import { CHECK_COMMAND, OLD_ENGINE, cellsAtMost, foundLine, sentence } from "./readiness";
import {
  OLD_ENGINE_RUNS, current, runRows, stretchFraction, type RunRow,
} from "./solveStart";
import { VerifyInstall } from "./VerifyInstall";

const STATE = {
  ok: { icon: CircleCheck, colour: "text-success", said: "OK" },
  warn: { icon: TriangleAlert, colour: "text-warning", said: "Warning" },
  fail: { icon: CircleX, colour: "text-danger", said: "Problem" },
} as const;

/** The checks' groups, in the engine's order; programs go under OpenFOAM, whose environment finds them. Pictures:
 * ParaView, which only pictures of the flow need (API 1.14; an older engine doesn't check it, and has no section). */
const SECTIONS: { title: string; groups: ReadinessCheck["group"][] }[] = [
  { title: "Python", groups: ["python"] },
  { title: "Folders", groups: ["folders"] },
  { title: "OpenFOAM", groups: ["openfoam", "programs"] },
  { title: "Pictures", groups: ["pictures"] },
  { title: "Memory", groups: ["memory"] },
];

function StateIcon({ state }: { state: ReadinessCheck["state"] }) {
  const s = STATE[state];
  return (
    <>
      <s.icon className={cn("mt-0.5 size-4 shrink-0", s.colour)} aria-hidden />
      <span className="sr-only">{s.said}: </span>
    </>
  );
}

/** One line of the list: its state, its name, and what was found, with anything more under that. */
function Row({ state, label, children }: { state: ReadinessCheck["state"]; label: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-3 py-2.5">
      <StateIcon state={state} />
      <div className="min-w-0 flex-1 text-sm sm:flex sm:gap-4">
        <div className="font-medium text-foreground sm:w-36 sm:shrink-0">{label}</div>
        <div className="min-w-0 flex-1 text-muted-foreground">{children}</div>
      </div>
    </li>
  );
}

/** A check, and for a warning or a problem its fix and the command for it. */
function CheckRow({ check }: { check: ReadinessCheck }) {
  return (
    <Row state={check.state} label={check.label}>
      <p className={cn(check.state !== "ok" && "text-foreground")}>{keepUnits(check.found)}</p>
      {check.fix && <p className="mt-1"><TextWithCode text={keepUnits(sentence(check.fix))} /></p>}
      {check.command && <CopyCommand command={check.command} className="mt-2 max-w-md" />}
    </Row>
  );
}

/** The programs: each one missing on its own line with its fix, the ones found together on one. */
function Programs({ checks }: { checks: ReadinessCheck[] }) {
  const ok = checks.filter((c) => c.state === "ok");
  const not = checks.filter((c) => c.state !== "ok");
  return (
    <>
      {not.map((c) => <CheckRow key={c.id} check={c} />)}
      {ok.length > 0 && (
        <Row state="ok" label="Programs">
          <p>{ok.length === checks.length ? `All ${checks.length} found` : `${ok.length} of ${checks.length} found`}</p>
          <p className="mt-1 font-mono text-[0.75rem] wrap-anywhere">{ok.map((c) => c.label).join(" · ")}</p>
        </Row>
      )}
    </>
  );
}

/** The memory, and the largest mesh a repair or a solve can take in it, by the engine's own RAM guard. */
function MemoryRow({ check, memory }: { check: ReadinessCheck; memory: Readiness["memory"] }) {
  const to = useAppPath();
  const { repair, solve } = memory.cells;
  const limited = memory.limitMb != null && memory.availableMb === memory.limitMb;
  return (
    <Row state={check.state} label={check.label}>
      <p className={cn(check.state !== "ok" && "text-foreground")}>
        {keepUnits(check.found)}
        {limited && <> (the engine&apos;s RAM limit, <InlineCode text="ram_limit_mb" />)</>}
      </p>
      {check.fix && <p className="mt-1"><TextWithCode text={keepUnits(sentence(check.fix))} /></p>}
      {repair != null && solve != null && (
        <p className="mt-1">
          Enough to repair a mesh of up to about {cellsAtMost(repair)} cells, or to solve one of up to about{" "}
          {cellsAtMost(solve)}, by the engine&apos;s RAM guard, which stops a job that wouldn&apos;t fit. How long a
          solve takes: the{" "}
          <Link to={to("/estimate")} className="font-medium text-primary hover:underline">size estimator</Link>.
        </p>
      )}
    </Row>
  );
}

function Verdict({ doc }: { doc: Readiness }) {
  const problems = doc.checks.filter((c) => c.state === "fail").length;
  const warnings = doc.checks.filter((c) => c.state === "warn").length;
  if (!doc.ready) {
    return <Badge tone="danger"><CircleX aria-hidden /> {formatCount(problems || 1, "problem")} to fix</Badge>;
  }
  if (warnings) return <Badge tone="warning"><TriangleAlert aria-hidden /> Ready, {formatCount(warnings, "warning")}</Badge>;
  return <Badge tone="success"><CircleCheck aria-hidden /> Ready</Badge>;
}

function Checks({ doc }: { doc: Readiness }) {
  const memory = doc.checks.find((c) => c.group === "memory");
  return (
    <div className="space-y-4">
      {SECTIONS.map((s) => {
        const checks = doc.checks.filter((c) => s.groups.includes(c.group));
        if (checks.length === 0) return null;
        const programs = checks.filter((c) => c.group === "programs");
        const foamMissing = s.title === "OpenFOAM" && programs.length === 0;
        return (
          <section key={s.title} aria-label={s.title}>
            <h3 className="text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">{s.title}</h3>
            <ul className="divide-y divide-border">
              {checks.filter((c) => c.group !== "programs" && c.group !== "memory").map((c) => <CheckRow key={c.id} check={c} />)}
              {programs.length > 0 && <Programs checks={programs} />}
              {s.title === "Memory" && memory && <MemoryRow check={memory} memory={doc.memory} />}
            </ul>
            {foamMissing && (
              <p className="mt-1 text-[0.8125rem] text-muted-foreground">
                The programs a repair, an A/B test and a solve run are checked once OpenFOAM is found.
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Ready to solve?, in a line: what the engine's computer has that a solve needs most, and Show the checks for the
 * list, which opens by itself while a check warns or fails, and shuts again once all pass (unless opened or shut by
 * hand), so a computer with everything a solve needs takes no more of the screen than that line. */
function ReadinessCard() {
  const { mode } = useEngine();
  const readiness = useReadiness();
  const doc = readiness.data;
  const old = readiness.isError && !doc && asEngineError(readiness.error).code === "not-found";
  const whose = mode === "demo" ? "the demo engine's computer" : "the engine's computer";
  const needsSeeing = doc != null && doc.checks.some((c) => c.state !== "ok");
  const [shown, setShown] = useState<boolean | null>(null);
  const open = shown ?? needsSeeing;
  const list = useId();
  return (
    <Card>
      <CardHeader className="block">
        <CardTitleRow>
          <CardTitle>Ready to solve?</CardTitle>
          {doc ? <Verdict doc={doc} /> : old ? <Badge>Not checked</Badge> : readiness.isPending ? <Skeleton className="h-5 w-16" /> : null}
        </CardTitleRow>
        {doc && <CardDescription className="text-pretty">{foundLine(doc)}</CardDescription>}
      </CardHeader>
      {doc ? (
        open && (
          <CardContent id={list}>
            <p className="mb-4 text-[0.8125rem] text-muted-foreground">
              What {whose} has: Python, its folders, OpenFOAM 14 and the programs a repair, an A/B test and a solve
              run, ParaView for pictures of the flow, and the memory that&apos;s free. A warning doesn&apos;t stop a
              job; a problem does, until it&apos;s fixed.
            </p>
            <Checks doc={doc} />
          </CardContent>
        )
      ) : (
        <CardContent>
          {old ? (
            <div className="text-sm text-muted-foreground">
              <p>
                <TextWithCode text={OLD_ENGINE} />
              </p>
              <CopyCommand command={CHECK_COMMAND} className="mt-3 max-w-sm" />
            </div>
          ) : readiness.isError ? (
            <ErrorPanel compact error={readiness.error} onRetry={() => void readiness.refetch()} retrying={readiness.isFetching} />
          ) : (
            <div className="space-y-3" aria-busy>
              <p role="status" className="text-sm text-muted-foreground">Checking the engine&apos;s computer…</p>
              {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className={cn("h-4", i % 2 ? "w-56" : "w-72")} />)}
            </div>
          )}
        </CardContent>
      )}
      {doc && (
        <CardFooter className="flex-wrap">
          <Button variant="secondary" size="sm" aria-expanded={open} aria-controls={open ? list : undefined}
            onClick={() => setShown(!open)}>
            <ChevronDown className={cn("transition-transform", open && "rotate-180")} aria-hidden />
            {open ? "Hide the checks" : "Show the checks"}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void readiness.refetch()} disabled={readiness.isFetching}>
            <RefreshCw className={cn(readiness.isFetching && "animate-spin")} /> {readiness.isFetching ? "Checking…" : "Check again"}
          </Button>
          <span className="text-muted-foreground">
            Checked {formatDateTime(doc.checked)}. In a terminal: <InlineCode text={CHECK_COMMAND} />
          </span>
        </CardFooter>
      )}
    </Card>
  );
}

/** New case, at the top: a ready-made case to try things on, made from a template (the Ahmed body, the standard shape
 * for car aerodynamics, or a wheel and a front wing), which the engine copies into its cases folder and meshes; its
 * dialog says so. The tour's Solve step rings it. */
function NewCaseButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" data-tour="new-case" onClick={() => setOpen(true)}>
        <FolderPlus aria-hidden /> New case…
      </Button>
      <NewCaseDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

/** Solve a case you made…, at the top: a copy of a case of yours, which Mesh Doctor never changes, made and solved in
 * one job (CopyDialog). An address opens it with a case of yours picked (/solve?copy=<case>, as the Cases screen's
 * plan of a case you made links it), then drops it, so coming back to this screen doesn't open it again. An engine
 * from before the solve job (API 1.6) can't, as Runs says. */
function SolveCopyButton() {
  const runs = useRuns(false);
  const old = runs.isError && !runs.data && asEngineError(runs.error).code === "not-found";
  const [params, setParams] = useSearchParams();
  const [copying, setCopying] = useState<string | null>(() => params.get("copy"));
  useEffect(() => {
    if (!params.has("copy")) return;
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("copy");
      return next;
    }, { replace: true, preventScrollReset: true });
  }, [params, setParams]);
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setCopying("")} disabled={old}>
        <CopyPlus aria-hidden /> Solve a case you made…
      </Button>
      {copying != null && (
        <CopyDialog open source={copying || undefined} onOpenChange={(o) => { if (!o) setCopying(null); }} />
      )}
    </>
  );
}

/** What one case Mesh Doctor made, with its solve, shows in its row (listRow.tsx): its name, a link to its run's page
 * once it has one, with where it is under it and how far a running solve has come; its state; its cells; when it
 * ended; and its action, Follow or Open its page, or Solve… one not solved yet. */
function useRunParts(templates: readonly Template[] | undefined) {
  const to = useAppPath();
  return (row: RunRow, cells: number | null | undefined, onSolve: () => void) => {
    const path = row.run != null || row.job != null ? to(`/solve/${encodeURIComponent(row.name)}`) : null;
    const now = current(row.run, row.shown);
    const live = row.shown === "running" || row.shown === "queued";
    return {
      path,
      name: path ? <Link to={path} className={ROW_NAME_LINK}>{row.name}</Link> : <span className={ROW_NAME}>{row.name}</span>,
      line: <RunLine row={row} templates={templates} time={false} />,
      progress: row.shown === "running" && (
        <Progress className="mt-2 max-w-xs" value={now ? stretchFraction(now) : undefined}
          label={`Progress of the solve of ${row.name}`} />
      ),
      badge: <RunStateBadge state={row.shown} />,
      cells,
      finished: row.run?.finished ? <When iso={row.run.finished} /> : null,
      // a link's look, as every list's actions have; on a phone, over the card's link and in line with its words
      solve: row.shown === "unsolved" && (
        <Button size="sm" variant="link" className="relative max-sm:px-0" onClick={onSolve} aria-label={`Solve ${row.name}…`}>
          <Play aria-hidden /> Solve…
        </Button>
      ),
      open: path && (
        <Button variant="link" size="sm" asChild>
          <Link to={path} aria-label={`${live ? "Follow" : "Open"} the run ${row.name}`}>{live ? "Follow" : "Open"}</Link>
        </Button>
      ),
    };
  };
}

/** The cases Mesh Doctor made, each with its solve (API 1.6): the ones made with New case, and the copies it solves
 * of cases you made, which it never changes (Solve a case you made…). */
function Runs() {
  const jobs = useJobs();
  const cases = useCases();
  const templates = useTemplates();
  const active = jobs.data?.items.some((j) => j.kind === "solve" && isActive(j.state)) ?? false;
  const runs = useRuns(active);
  const [solving, setSolving] = useState<string | null>(null);
  const to = useAppPath();
  const phone = usePhone();
  const parts = useRunParts(templates.data?.items);
  const old = runs.isError && !runs.data && asEngineError(runs.error).code === "not-found";
  const rows = useMemo(() => runRows(cases.data?.made, runs.data?.items, jobs.data?.items), [cases.data, runs.data, jobs.data]);
  const loading = runs.isPending || cases.isPending;
  // The runs whose name has what's typed in the filter box, kept in the address (?q=) as on Cases.
  const { query, setQuery, matches } = useNameFilter();
  const named = rows.filter((r) => matches(r.name));
  // What the filter found, said to a screen reader once the typing in the box stops, in the list's own words.
  useFilterSaid(query, old || runs.isError || loading || !rows.length ? undefined
    : named.length ? `${named.length} of ${formatCount(rows.length, "run")}` : "No run matches");
  // The runs in their table (a phone's cards), once there are some the filter keeps; else what there is instead.
  const listed = !old && !runs.isError && !loading && named.length > 0;
  // Cases that didn't load: the runs' cells, and which of them were made, are unknown.
  const casesError = cases.isError && !old && (
    <ErrorPanel compact className="mt-3" error={cases.error} onRetry={() => void cases.refetch()} retrying={cases.isFetching} />
  );
  return (
    <Card className="mt-6">
      <CardHeader className="block">
        <CardTitle>Runs</CardTitle>
        <CardDescription>Each case Mesh Doctor made, with its solve.</CardDescription>
        <CardMore label="How it works">
          A run&apos;s page draws its residuals and forces as it solves, says when it has converged, and stops,
          continues or plans a transient run of it.
        </CardMore>
        {rows.length > 0 && (
          <SearchInput
            icon={Search}
            className="mt-3 w-full sm:w-56"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter runs"
            aria-label="Filter runs"
            autoComplete="off"
            spellCheck={false}
          />
        )}
      </CardHeader>
      {listed ? (
        <>
          {phone ? (
            // On a phone, a run is a card in the same order, which opens its page as a whole once it has one.
            <ul className="divide-y divide-border border-t border-border" aria-label="Runs">
              {named.map((r) => {
                const p = parts(r, cases.data?.cells?.[r.name], () => setSolving(r.name));
                return (
                  <RowCard key={r.name} opens={p.path != null} name={p.name} line={p.line} badge={p.badge}
                    facts={[p.cells != null && formatCellCount(p.cells), p.finished]} actions={p.solve}>
                    {p.progress}
                  </RowCard>
                );
              })}
            </ul>
          ) : (
            <Table aria-label="Runs">
              <THead className="border-t">
                <TR className="hover:bg-transparent">
                  <TH>Run</TH>
                  <TH>State</TH>
                  <TH className={NUMBERS}>Cells</TH>
                  <TH>Finished</TH>
                  <TH className={ACTION}><span className="sr-only">Open</span></TH>
                </TR>
              </THead>
              <TBody>
                {named.map((r) => {
                  const p = parts(r, cases.data?.cells?.[r.name], () => setSolving(r.name));
                  return (
                    <TR key={r.name}>
                      <TD><RowName name={p.name} line={p.line}>{p.progress}</RowName></TD>
                      <TD>{p.badge}</TD>
                      <TD className={cn(NUMBERS, "text-[0.8125rem]")}>{formatCells(p.cells)}</TD>
                      <TD className={TIME}>{p.finished ?? "–"}</TD>
                      <TD className={ACTION}>{p.solve || p.open}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
          {casesError && <CardContent className="pt-1">{casesError}</CardContent>}
        </>
      ) : (
        <CardContent>
          {old ? (
            <p className="text-sm text-muted-foreground"><TextWithCode text={OLD_ENGINE_RUNS} /></p>
          ) : runs.isError ? (
            <ErrorPanel compact error={runs.error} onRetry={() => void runs.refetch()} retrying={runs.isFetching} />
          ) : loading ? (
            <div className="space-y-3" aria-busy>
              <p role="status" className="text-sm text-muted-foreground">Asking the engine for its runs…</p>
              <Skeleton className="h-4 w-64" />
            </div>
          ) : rows.length === 0 ? (
            <EmptyState icon={Play} title="No runs yet" className="py-6">
              Make a case from a template with New case, or solve a copy of one of yours: both are at the top of this
              screen. New here?{" "}
              <Link to={to("/first-run")} className="font-medium text-primary underline-offset-4 hover:underline">
                Try it on the Ahmed body</Link>, step by step.
            </EmptyState>
          ) : (
            <EmptyState icon={Search} title="No run matches" className="py-6">Try another part of its name.</EmptyState>
          )}
          {casesError}
        </CardContent>
      )}
      <CardFooter className="flex-wrap">
        <span className="text-muted-foreground">
          In a terminal: <InlineCode text="meshdoctor new" /> lists the templates,{" "}
          <InlineCode text="meshdoctor solve <case>" /> solves a case made here, and{" "}
          <InlineCode text="meshdoctor solve <your-case> <name>" /> a copy of one of yours.
        </span>
      </CardFooter>
      {solving && (
        <SolveDialog open onOpenChange={(o) => { if (!o) setSolving(null); }}
          target={{ name: solving, run: null, transientOf: cases.data?.made?.[solving]?.transientOf }} />
      )}
    </Card>
  );
}

export function Solve() {
  useTitle("Solve");
  return (
    <>
      <PageHeader
        title="Solve"
        description="Make a case from a template, or solve a copy of one of yours, on the computer the engine runs on."
        actions={<><SolveCopyButton /><NewCaseButton /></>}
      />
      <ReadinessCard />
      <Runs />
      <VerifyInstall />
    </>
  );
}
