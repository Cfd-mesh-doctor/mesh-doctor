// SPDX-License-Identifier: GPL-3.0-or-later
// Every A/B test in the engine's workspace, running ones first, then newest first: what each is doing and, once
// both its runs have ended, whether the second run's residuals ended lower: on the repaired mesh, or with other
// solver settings. A test of a repair has the name of the repair run it tests, one of solver settings
// `<case>_<variant>`; each opens on its own screen (AbTest.tsx), live while it runs. Start an A/B test starts one
// from a finished repair (StartAbTest.tsx). An engine older than API 1.3 only names its tests: the list then has
// their jobs' states, and each test's own screen has the rest. Its rows as every list's (listRow.tsx): a test and its
// case, its state, its result, when it finished and Open last; on a phone each test is a card in that order.
import { FlaskConical, Wrench } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { When } from "@/components/shared/When";
import { AbStateBadge } from "@/components/shared/badges";
import { ACTION, NUMBERS, ROW_NAME_LINK, RowCard, RowName, TIME } from "@/components/shared/listRow";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { EmptyState, PageHeader, TableSkeleton } from "@/components/shared/page";
import { withVariant } from "@/components/shared/withVariant";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { useAppPath } from "@/engine/context";
import { ACTIVE_POLL_MS, IDLE_POLL_MS, useAbtests, useJobs, useRepairs, useVariants } from "@/engine/hooks";
import { isActive } from "@/engine/types";
import { caseName } from "@/engine/verdict";
import { formatRelative } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { cn } from "@/lib/utils";
import { useTitle } from "@/lib/useTitle";
import { abRows, outcomeText, stepText } from "@/report/abtest";
import { changeText } from "@/pages/report/tone";
import { CaseName } from "./CaseName";
import { StartAbTestDialog } from "./StartAbTest";
import { testableRuns } from "./abStart";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";

function NoTestsYet({ canStart, onStart }: { canStart: boolean; onStart: () => void }) {
  const to = useAppPath();
  return (
    <EmptyState
      icon={FlaskConical}
      title="No A/B tests yet"
      action={(
        <div className="flex flex-wrap justify-center gap-2">
          {canStart && (
            <Button size="sm" onClick={onStart}><FlaskConical aria-hidden /> Start an A/B test…</Button>
          )}
          <Button variant="secondary" size="sm" asChild>
            <Link to={to("/repairs")}><Wrench aria-hidden /> Go to your repairs</Link>
          </Button>
        </div>
      )}
    >
      An A/B test solves a case twice to see what helps the solver: on the original mesh and on its repaired copy, or
      on the original mesh with the case&apos;s settings and with other ones. It starts from a finished
      repair{canStart ? "" : ", so repair a case first"}; each test shows here while it runs.
    </EmptyState>
  );
}

export function AbTests() {
  useTitle("A/B tests");
  const to = useAppPath();
  const jobs = useJobs();
  const busy = jobs.data?.items.some((j) => (j.kind === "abtest" || j.kind === "abextend") && isActive(j.state)) ?? false;
  const list = useAbtests(busy ? ACTIVE_POLL_MS : IDLE_POLL_MS);
  const repairs = useRepairs();
  const variants = useVariants();
  const cases = useMemo(() => new Map((repairs.data?.items ?? []).map((r) => [r.name, caseName(r.source)])), [repairs.data]);
  const canStart = testableRuns(repairs.data?.items).length > 0;
  const [starting, setStarting] = useState(false);
  const rows = useMemo(
    () => abRows(list.data?.items ?? [], list.data?.tests, jobs.data?.items, cases, variants.data?.items),
    [list.data, jobs.data, cases, variants.data],
  );
  const old = list.data != null && list.data.tests == null;
  const phone = usePhone();
  /** A test's name, its link; its case and what it is doing; its state; and its result, the second run's ratio in
   *  its colour with what it means: a table's row or a phone's card. */
  const parts = (r: (typeof rows)[number]) => {
    const path = `/abtests/${encodeURIComponent(r.name)}`;
    const doing = r.state === "running" || r.state === "unfinished" ? stepText(r.step ?? r.job?.progress?.step, r.settings) : null;
    // After its case, the link to its page: what it is doing, or the settings its second run has.
    const rest = doing ?? (r.settings ? `${r.settings} settings` : null);
    return {
      path,
      name: <Link to={to(path)} className={ROW_NAME_LINK}>{r.name}</Link>,
      line: r.caseName || rest ? (
        <>
          {r.caseName && <CaseName name={r.caseName} />}
          {r.caseName && rest && " · "}
          {rest && withVariant(rest, r.settings)}
        </>
      ) : "–",
      badge: <AbStateBadge state={r.state} queued={r.job?.state === "queued"} />,
      result: r.outcome && (
        <><span className={changeText(r.outcome.change)}>{r.outcome.ratio.toFixed(2)}×</span>
          <span className="text-muted-foreground"> {outcomeText(r.outcome)}</span></>
      ),
    };
  };

  return (
    <>
      <PageHeader
        title="A/B tests"
        description="Each A/B test solves a case twice and compares how far the runs converge: below 1×, the second run's residuals end lower."
        more={
          <>
            A test of a repair, on the <Link to={to("/repairs")} className={LINK}>Repairs screen</Link>, solves the
            original mesh, then the repaired one, and has the repair&apos;s name; a test of solver settings solves the
            original mesh with the case&apos;s settings, then with other ones, and is named after the case and those
            settings. Start one here, or from a finished repair&apos;s report.
          </>
        }
        actions={(
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            {list.data && (
              <span className="text-[0.8125rem] text-muted-foreground">
                Updated {formatRelative(new Date(list.dataUpdatedAt).toISOString())}
              </span>
            )}
            {canStart && (rows.length > 0 || list.isError) && (
              <Button onClick={() => setStarting(true)}><FlaskConical aria-hidden /> Start an A/B test…</Button>
            )}
          </div>
        )}
      />
      <StartAbTestDialog open={starting} onOpenChange={setStarting} />
      {list.isError && (
        <ErrorPanel className="mb-6" error={list.error} onRetry={() => list.refetch()} retrying={list.isFetching} />
      )}
      {old && rows.length > 0 && (
        <p className="mb-4 text-sm text-muted-foreground">
          Your engine names its A/B tests but is too old to say how each went (it speaks API 1.2 or older). Open a test
          to see it, or update Mesh Doctor.
        </p>
      )}
      <Card data-tour="abtests">
        {list.isPending ? (
          <TableSkeleton rows={3} cols={4} />
        ) : !rows.length ? (
          list.isError ? <EmptyState icon={FlaskConical} title="The A/B tests didn't load" />
            : <NoTestsYet canStart={canStart} onStart={() => setStarting(true)} />
        ) : phone ? (
          // On a phone, a test is a card in the table's order (RowCard) that opens as a whole: its name and case, its
          // state beside them, then its result and when it finished. Its name alone was its link, 17 px tall.
          <ul className="divide-y divide-border" aria-label="A/B tests">
            {rows.map((r) => {
              const p = parts(r);
              return (
                <RowCard key={r.name} name={p.name} line={p.line} badge={p.badge}
                  facts={[p.result, r.finished && <>finished <When iso={r.finished} /></>]} />
              );
            })}
          </ul>
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                {/* In every list's order (listRow.tsx); as on the Repairs screen: the result and the link from sm,
                    Finished from md. */}
                <TH>Test</TH>
                <TH>State</TH>
                <TH className={cn(NUMBERS, "hidden sm:table-cell")}>
                  {rows.some((r) => r.settings) ? "Second run ÷ first" : "Repaired ÷ original"}
                </TH>
                <TH className="hidden md:table-cell">Finished</TH>
                <TH className={cn(ACTION, "hidden sm:table-cell")}><span className="sr-only">Open</span></TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => {
                const p = parts(r);
                return (
                  <TR key={r.name}>
                    <TD><RowName name={p.name} line={p.line} /></TD>
                    <TD>{p.badge}</TD>
                    <TD className={cn(NUMBERS, "hidden text-[0.8125rem] sm:table-cell")}>{p.result || "–"}</TD>
                    <TD className={cn(TIME, "hidden md:table-cell")}>{r.finished ? <When iso={r.finished} /> : "–"}</TD>
                    <TD className={cn(ACTION, "hidden sm:table-cell")}>
                      <Button variant="link" size="sm" asChild>
                        <Link to={to(p.path)} aria-label={`${r.state === "running" ? "Follow" : "Open"} the A/B test of ${r.name}`}>
                          {r.state === "running" ? "Follow" : "Open"}
                        </Link>
                      </Button>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
