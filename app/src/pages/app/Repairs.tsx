// SPDX-License-Identifier: GPL-3.0-or-later
// Every repair run in the engine's workspace, newest first: its case, size, limits and verdict, its report once it
// has finished, and the job of a run the engine is making; Start a repair… starts one (StartRepair.tsx). The filter lives
// in the address (?show=worse), so a reload or a link keeps it, and counts each choice's runs once the list is in;
// so does the filter by name beside it (?q=), which the counts follow. Its rows as every list's (listRow.tsx): a run
// and its case (the link to its page, CaseName.tsx), its verdict, its cells, its limits, when it finished and Open
// last; on a phone each run is a card in that order, its case a link of its own over it.
import { FolderOpen, Search, Wrench } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { When } from "@/components/shared/When";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { SearchInput } from "@/components/shared/SearchInput";
import { JobStateBadge, VerdictBadge } from "@/components/shared/badges";
import { ACTION, NUMBERS, ROW_NAME, ROW_NAME_LINK, RowCard, RowName, TIME } from "@/components/shared/listRow";
import { EmptyState, PageHeader, TableSkeleton } from "@/components/shared/page";
import { Term } from "@/components/shared/Term";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CountLabel, Segmented } from "@/components/ui/misc";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { useAppPath } from "@/engine/context";
import { useJobs, useRepairs } from "@/engine/hooks";
import { caseName, newestFirst, runStep, runUpdated, verdictWhy } from "@/engine/verdict";
import { formatCellCount, formatCells, formatCount, formatRelative } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { cn } from "@/lib/utils";
import { useTitle } from "@/lib/useTitle";
import { CaseName } from "./CaseName";
import { useFilterSaid, useNameFilter } from "./nameFilter";
import { RUN_FILTERS, jobOf, runGroup, runLink, shownJobState, type RunFilter } from "./runs";
import { StartRepairDialog } from "./StartRepair";

/** The limits a run's checkMesh used, named as the engine's dashboard names them. */
const LIMITS: Record<string, string> = { openfoam: "OpenFOAM's", strict: "Strict" };

const LINK = "font-medium text-primary underline-offset-4 hover:underline";

/** No run yet: where one starts. Each case on the Cases screen has its own Repair button and repair command. */
function NoRunsYet({ onStart }: { onStart: () => void }) {
  const to = useAppPath();
  return (
    <EmptyState
      icon={Wrench}
      title="No repair runs yet"
      action={(
        <div className="flex flex-wrap justify-center gap-2">
          <Button size="sm" onClick={onStart}><Wrench aria-hidden /> Start a repair…</Button>
          <Button variant="secondary" size="sm" asChild>
            <Link to={to("/cases")}><FolderOpen aria-hidden /> Go to your cases</Link>
          </Button>
        </div>
      )}
    >
      Start one here, or from its case on the Cases screen, which also gives the command that does the same in a WSL
      or Linux terminal. The run shows here once its copy is made, and its verdict and report when it finishes.
    </EmptyState>
  );
}

export function Repairs() {
  useTitle("Repairs");
  const to = useAppPath();
  const repairs = useRepairs();
  const jobs = useJobs();
  const [starting, setStarting] = useState(false);
  // No filter, or a word the page doesn't know, shows every run.
  const [params, setParams] = useSearchParams();
  const filter: RunFilter = RUN_FILTERS.find((f) => f === params.get("show")) ?? "all";
  const setFilter = (f: RunFilter) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (f === "all") next.delete("show");
      else next.set("show", f);
      return next;
    }, { replace: true, preventScrollReset: true });

  const { query, setQuery, matches } = useNameFilter();

  const items = useMemo(() => newestFirst(repairs.data?.items ?? []), [repairs.data]);
  // The runs whose name, or their case's, has what's typed in the filter box.
  const named = items.filter((r) => matches(r.name, caseName(r.source)));
  // Each filter's count among the runs the name box keeps (the filters show once the list has a run in it).
  const counts: Record<RunFilter, number> = { all: named.length, improved: 0, unchanged: 0, worse: 0, unfinished: 0 };
  for (const r of named) counts[runGroup(r)]++;
  const shown = filter === "all" ? named : named.filter((r) => runGroup(r) === filter);
  // What the filters found, said to a screen reader once the typing in the box stops, in the list's own words.
  useFilterSaid(query, !repairs.data || !items.length ? undefined
    : !named.length ? "No repair run matches"
      : !shown.length ? "No repair runs in this view"
        : `${shown.length} of ${formatCount(items.length, "repair run")}`);
  const phone = usePhone();
  /** A run's name (its link, when it has a page to open), what it is of, its badge and the limits it used: a table's
   *  row or a phone's card. */
  const parts = (r: (typeof items)[number]) => {
    const job = jobOf(jobs.data?.items, r.name);
    const link = runLink(r, job);
    const step = runStep(r);
    const updated = runUpdated(r);
    const state = shownJobState(r, job);
    return {
      link,
      name: link ? <Link to={to(link.path)} className={ROW_NAME_LINK}>{r.name}</Link> : <span className={ROW_NAME}>{r.name}</span>,
      line: (
        <>
          {/* A finished run names its case, the link to its page; one under way says its last step and when it was. */}
          {r.source ? <CaseName name={caseName(r.source)} /> : (step ?? "Starting")}
          {!r.source && updated && <>{" "}<span className="whitespace-nowrap">· <When iso={updated} /></span></>}
        </>
      ),
      limits: r.profile ? (LIMITS[r.profile] ?? r.profile) : null,
      // A run with no verdict that a job is making says what the job is doing (running, failed, cancelled), rather
      // than only that it hasn't finished.
      badge: state ? <JobStateBadge state={state} />
        : <VerdictBadge verdict={r.verdict} pending={step} empty="No verdict" plain={phone} />,
      // On a phone's card, which numbers got better or worse, in words: its badge has no hint there.
      why: phone && !state ? verdictWhy(r.verdict) : null,
    };
  };

  return (
    <>
      <PageHeader
        title="Repairs"
        description={<>Every repair run, newest first, with its verdict: <Term name="checkMesh">checkMesh</Term> before
          the repair and after it.</>}
        more={
          <>
            A repair works on a copy of a case, so the case itself is never changed. Start one here, or
            from its case on the <Link to={to("/cases")} className={LINK}>Cases screen</Link>.
          </>
        }
        actions={
          <>
            {repairs.data && (
              <span className="text-[0.8125rem] text-muted-foreground">
                Updated {formatRelative(new Date(repairs.dataUpdatedAt).toISOString())}
              </span>
            )}
            {/* Once the list has a run, or didn't load: an empty list has the same button as its first step. */}
            {(items.length > 0 || repairs.isError) && (
              <Button size="sm" onClick={() => setStarting(true)}><Wrench aria-hidden /> Start a repair…</Button>
            )}
          </>
        }
      />
      {repairs.isError && (
        <ErrorPanel className="mb-6" error={repairs.error} onRetry={() => repairs.refetch()} retrying={repairs.isFetching} />
      )}
      <Card data-tour="repairs">
        {/* The filters, once the list has a run in it, as on Solve and Results: over a list still loading, one
            that didn't load or an empty one they could do nothing, and stood over the empty list's first step. */}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-3 sm:px-4">
            {/* Like the Jobs screen's: the choices that don't fit a phone's width go on to a second line, and the
                filter by name on to its own. */}
            <Segmented
              label="Show repair runs"
              wrap
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: <CountLabel text="All" count={counts.all} /> },
                { value: "improved", label: <CountLabel text="Improved" count={counts.improved} /> },
                { value: "unchanged", label: <CountLabel text="Unchanged" count={counts.unchanged} /> },
                { value: "worse", label: <CountLabel text="Worse" count={counts.worse} /> },
                { value: "unfinished", label: <CountLabel text="Not finished" count={counts.unfinished} /> },
              ]}
            />
            <SearchInput
              icon={Search}
              className="w-full sm:ml-auto sm:w-56"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter repair runs"
              aria-label="Filter repair runs"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        )}
        {repairs.isPending ? (
          <TableSkeleton rows={5} cols={4} />
        ) : !items.length ? (
          // A list that didn't load isn't empty: the message above says why, and no first step is offered.
          repairs.isError ? <EmptyState icon={Wrench} title="The repair runs didn't load" /> : <NoRunsYet onStart={() => setStarting(true)} />
        ) : named.length === 0 ? (
          <EmptyState icon={Search} title="No repair run matches">Try another part of its name, or of its case&apos;s.</EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState icon={Wrench} title="No repair runs in this view">Pick another filter to see the rest.</EmptyState>
        ) : phone ? (
          // On a phone, a run is a card in the table's order (RowCard) that opens as a whole once it has a page: its
          // name and case, its verdict beside them, which numbers changed in words, and its cells, limits and when it
          // finished. Its name alone was its link, 17 px tall.
          <ul className="divide-y divide-border" aria-label="Repair runs">
            {shown.map((r) => {
              const p = parts(r);
              return (
                <RowCard key={r.name} opens={p.link != null} name={p.name} line={p.line} badge={p.badge}
                  facts={[r.nCells != null && formatCellCount(r.nCells), p.limits && `${p.limits} limits`,
                    r.finished && <>finished <When iso={r.finished} /></>]}>
                  {/* Under both, as a screen reader reads it after the badge: the badge's hint, which a tap can't show. */}
                  {p.why && <p className="mt-1 text-xs wrap-break-word text-muted-foreground">{p.why}</p>}
                </RowCard>
              );
            })}
          </ul>
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                {/* In every list's order (listRow.tsx). A column shows from the width where the card has room for it,
                    as on the Jobs screen: Finished and the link from sm, Cells from md, Limits from xl. */}
                <TH>Run</TH>
                <TH>Verdict</TH>
                <TH className={cn(NUMBERS, "hidden md:table-cell")}>Cells</TH>
                <TH className="hidden xl:table-cell">Limits</TH>
                <TH className="hidden sm:table-cell">Finished</TH>
                <TH className={cn(ACTION, "hidden sm:table-cell")}><span className="sr-only">Open</span></TH>
              </TR>
            </THead>
            <TBody>
              {shown.map((r) => {
                const p = parts(r);
                return (
                  <TR key={r.name}>
                    <TD><RowName name={p.name} line={p.line} /></TD>
                    <TD>{p.badge}</TD>
                    <TD className={cn(NUMBERS, "hidden text-[0.8125rem] md:table-cell")}>{formatCells(r.nCells)}</TD>
                    <TD className="hidden text-[0.8125rem] xl:table-cell">{p.limits ?? "–"}</TD>
                    <TD className={cn(TIME, "hidden sm:table-cell")}>{r.finished ? <When iso={r.finished} /> : "–"}</TD>
                    <TD className={cn(ACTION, "hidden sm:table-cell")}>
                      {p.link && (
                        <Button variant="link" size="sm" asChild>
                          <Link to={to(p.link.path)} aria-label={`${p.link.label} of ${r.name}`}>{p.link.label}</Link>
                        </Button>
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
      <StartRepairDialog open={starting} onOpenChange={setStarting} />
    </>
  );
}
