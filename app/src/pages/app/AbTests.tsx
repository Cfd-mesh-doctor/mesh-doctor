// SPDX-License-Identifier: GPL-3.0-or-later
// Every A/B test in the engine's workspace, running ones first, then newest first: what each is doing and, once
// both its runs have ended, whether the second run's residuals ended lower: on the repaired mesh, or with other
// solver settings. A test of a repair has the name of the repair run it tests, one of solver settings
// `<case>_<variant>`; each opens on its own screen (AbTest.tsx), live while it runs. Start an A/B test starts one
// from a finished repair (StartAbTest.tsx). An engine older than API 1.3 only names its tests: the list then has
// their jobs' states, and each test's own screen has the rest.
import { FlaskConical, Wrench } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { AbStateBadge } from "@/components/shared/badges";
import { CARD_LINK, PHONE_CARD } from "@/components/shared/listCard";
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
import { formatDateTime, formatRelative } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { useTitle } from "@/lib/useTitle";
import { abRows, outcomeText, stepText } from "@/report/abtest";
import { changeText } from "@/pages/report/tone";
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
            <Button size="sm" onClick={onStart}><FlaskConical aria-hidden /> Start an A/B test</Button>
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
  /** A test's name, its link; its case and what it is doing, with its result on a phone; and its state: a table's row
   *  or a phone's card. */
  const parts = (r: (typeof rows)[number]) => {
    const path = `/abtests/${encodeURIComponent(r.name)}`;
    const doing = r.state === "running" || r.state === "unfinished" ? stepText(r.step ?? r.job?.progress?.step, r.settings) : null;
    return {
      path,
      name: <Link to={to(path)} className={`font-medium wrap-anywhere underline-offset-4 hover:underline ${CARD_LINK}`}>{r.name}</Link>,
      about: (
        <div className="text-xs text-muted-foreground wrap-anywhere">
          {withVariant([r.caseName, doing ?? (r.settings && `${r.settings} settings`)].filter(Boolean).join(" · ") || "–", r.settings)}
          {r.outcome && (
            <span className="sm:hidden"> · <span className={changeText(r.outcome.change)}>{r.outcome.ratio.toFixed(2)}×</span></span>
          )}
        </div>
      ),
      badge: <AbStateBadge state={r.state} queued={r.job?.state === "queued"} />,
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
              <Button onClick={() => setStarting(true)}><FlaskConical aria-hidden /> Start an A/B test</Button>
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
          // On a phone, a test is a card that opens as a whole, as the Jobs screen's: its name, its case and result
          // under it, its state beside them. Its name alone was its link, 17 px tall.
          <ul className="divide-y divide-border" aria-label="A/B tests">
            {rows.map((r) => {
              const p = parts(r);
              return (
                <li key={r.name} className={PHONE_CARD}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">{p.name}{p.about}</div>
                    {p.badge}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                {/* As on the Repairs screen: the result and the link from sm, Finished from md. */}
                <TH>Test</TH>
                <TH>State</TH>
                <TH className="hidden text-right sm:table-cell">
                  {rows.some((r) => r.settings) ? "Second run ÷ first" : "Repaired ÷ original"}
                </TH>
                <TH className="hidden md:table-cell">Finished</TH>
                <TH className="hidden text-right sm:table-cell"><span className="sr-only">Open</span></TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => {
                const p = parts(r);
                return (
                  <TR key={r.name}>
                    <TD>{p.name}{p.about}</TD>
                    <TD>{p.badge}</TD>
                    <TD className="hidden text-right text-[0.8125rem] whitespace-nowrap tabular-nums sm:table-cell">
                      {r.outcome ? (
                        <><span className={changeText(r.outcome.change)}>{r.outcome.ratio.toFixed(2)}×</span>
                          <span className="text-muted-foreground"> {outcomeText(r.outcome)}</span></>
                      ) : "–"}
                    </TD>
                    <TD className="hidden text-[0.8125rem] whitespace-nowrap text-muted-foreground md:table-cell"
                      title={r.finished ? formatDateTime(r.finished) : undefined}>
                      {r.finished ? formatRelative(r.finished) : "–"}
                    </TD>
                    <TD className="hidden text-right sm:table-cell">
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
