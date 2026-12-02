// SPDX-License-Identifier: GPL-3.0-or-later
// The results of the solved cases in the engine's cases folder (GET /results, API 1.23), newest first: each one's
// drag, its downforce or lift, L/D, its aero balance (the share of its downforce or lift on the front axle, with its
// axles set: API 1.28), the judge's verdict and how far its forces still drift, over the judge's window.
// A case opens on its own page (CaseResults.tsx), with every force group, its coefficients and residuals, and another
// window to average over. The cases whose forces can't be averaged yet are listed with why. Asked for every 15 s: a
// run that solves writes its forces as it goes. Its rows as every list's (listRow.tsx): a case, its verdict, its
// numbers, when its forces were written and Open last; on a phone each case is a card in that order, its forces two
// by two.
import { ArrowLeftRight, ChartLine, Hourglass, Play, Search, TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { When } from "@/components/shared/When";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { SearchInput } from "@/components/shared/SearchInput";
import { ACTION, NUMBERS, ROW_NAME_LINK, RowCard, RowName, TIME } from "@/components/shared/listRow";
import { JudgeBadge } from "@/components/shared/badges";
import { EmptyState, Field, PageHeader, TableSkeleton } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { useAppPath } from "@/engine/context";
import { asEngineError } from "@/engine/errors";
import { useResultsList } from "@/engine/hooks";
import type { CaseResults, ResultsList } from "@/engine/types";
import { comparePagePath } from "./compareView";
import { useFilterSaid, useNameFilter } from "./nameFilter";
import { formatCellCount, formatCount, formatNumber, formatRelative } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { cn } from "@/lib/utils";
import { useTitle } from "@/lib/useTitle";
import { judgeHint, judgeText } from "@/report/summary";
import { carBalance, percentText, uText } from "./raceNumbers";
import {
  DRIFT_WARN, driftText, headlineDrift, newtons, plusMinus, resultsPagePath, spanText, totalGroup, verticalWord,
  waitingParts,
} from "./resultsView";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";

/** An engine without the results routes (before API 1.23) answers not-found. */
const tooOld = (q: { isError: boolean; error: unknown }) => q.isError && asEngineError(q.error).code === "not-found";

/** The headline drift: a warning over 1 % (run longer before comparing), else plain. */
export function DriftBadge({ drift }: { drift: number | null }) {
  if (drift != null && drift > DRIFT_WARN) {
    return (
      <Badge tone="warning" title="Its forces still change by this much between the window's two halves: run it longer before comparing">
        <TriangleAlert aria-hidden /> {driftText(drift)}
      </Badge>
    );
  }
  return <span className="text-[0.8125rem] tabular-nums text-muted-foreground">{driftText(drift)}</span>;
}

/** A column's heading that may take two lines, as a long one's would widen the table past its card. */
const WRAPS = "whitespace-normal";

/** A column of numbers here, with half the left padding: right-aligned, the room before them is blank anyway, and the
 *  table needs it beside the sidebar (at 1024 px it was 4 px wider than its card). */
const NUMS = cn(NUMBERS, "pl-2");

/** What its aero balance is called on the list: the share on the front axle, as its results page's tile has it. */
const BALANCE = "Aero balance (front)";

/** The share of its downforce or lift on the front axle and ± how sure it is, in points: "–" without one (no axles
 *  set, no moments in its forces, or an engine before API 1.28). */
function balanceParts(doc: CaseResults): [string, string] {
  const s = carBalance(doc)?.share;
  return s ? [percentText(s.mean), s.u == null ? "" : `± ${uText(s.u * 100)} points`] : ["–", ""];
}

/** A case's second line: steady or transient, the span its forces cover and its cells. */
function about(doc: CaseResults): string {
  return [
    doc.transient ? "Transient" : "Steady",
    spanText(doc),
    doc.cells != null && formatCellCount(doc.cells),
  ].filter((x): x is string => typeof x === "string").join(" · ");
}

/**
 * On a phone, each case a card in the table's order (RowCard): its name and what it is, the judge's verdict beside
 * them and why in words under them, then its forces two by two, and when they were written. A table there had room
 * for three columns, so a name broke mid-word ("ahmed-25-") and L/D and the drift were left out.
 */
function ResultCards({ items }: { items: readonly CaseResults[] }) {
  const to = useAppPath();
  return (
    <ul className="divide-y divide-border" aria-label="Results">
      {items.map((doc, i) => {
        const g = totalGroup(doc);
        const [front, sure] = balanceParts(doc);
        const why = judgeHint(doc.verdict);
        return (
          // the first case is what the tour keeps above its box, as the list under the filter box may not fit there
          <RowCard key={doc.case} data-tour-keep={i === 0 ? "" : undefined}
            name={<Link to={to(resultsPagePath(doc.case))} className={ROW_NAME_LINK}>{doc.case}</Link>}
            line={about(doc)}
            badge={doc.verdict && <JudgeBadge verdict={doc.verdict} plain />}
            facts={[doc.updated && <>forces written <When iso={doc.updated} /></>]}>
            {why && <p className="mt-1 text-xs wrap-break-word text-muted-foreground">{why}</p>}
            <dl className="mt-3 mb-2 grid grid-cols-2 gap-x-4 gap-y-3">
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
              <Field label={BALANCE}>
                <span className="tabular-nums">{front}</span>{" "}
                <span className="text-xs text-muted-foreground">{sure}</span>
              </Field>
            </dl>
          </RowCard>
        );
      })}
    </ul>
  );
}

function NoResultsYet() {
  const to = useAppPath();
  return (
    <EmptyState
      icon={ChartLine}
      title="No results yet"
      action={(
        <Button variant="secondary" size="sm" asChild>
          <Link to={to("/solve")}><Play aria-hidden /> Go to Solve</Link>
        </Button>
      )}
    >
      A case in the engine&apos;s cases folder shows here once it has solved with a forces or forceCoeffs function
      object: Mesh Doctor averages its forces over the judge&apos;s window and says how sure they are. A run that
      solves shows here as it goes.
    </EmptyState>
  );
}

/** The cases with a force history that can't be averaged yet, and why. */
function Waiting({ waiting }: { waiting: ResultsList["waiting"] }) {
  return (
    <Card className="mt-4">
      <CardHeader>
        <div>
          <CardTitle>Not averaged yet</CardTitle>
          <CardDescription>These cases have begun a force history, but there isn&apos;t enough of it to average.</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2 text-sm">
          {waiting.map((w) => {
            const [name, rest] = waitingParts(w);
            return (
              <li key={w.case} className="flex gap-2">
                <Hourglass className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 wrap-anywhere">
                  <span className="font-medium">{name}</span>
                  <span className="text-muted-foreground">{rest}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

export function Results() {
  useTitle("Results");
  const to = useAppPath();
  const phone = usePhone();
  const q = useResultsList();
  const old = tooOld(q);
  const items = q.data?.items ?? [];
  // The cases whose name has what's typed in the filter box, kept in the address (?q=) as on Cases.
  const { query, setQuery, matches } = useNameFilter();
  const named = items.filter((doc) => matches(doc.case));
  // and the cases not averaged yet the same way, while there is a box to type in (the list has results)
  const waiting = (q.data?.waiting ?? []).filter((w) => !items.length || matches(w.case));
  // What the filter found, said to a screen reader once the typing in the box stops, in the list's own words, and
  // the cases not averaged yet that it found under it.
  useFilterSaid(query, !q.data || old || !items.length ? undefined : [
    named.length ? `${named.length} of ${formatCount(items.length, "case")} with results` : "No case with results matches",
    ...(waiting.length ? [`${formatCount(waiting.length, "case")} not averaged yet`] : []),
  ].join(", "));

  return (
    <>
      <PageHeader
        title="Results"
        description="Each solved case's drag, downforce or lift, L/D and aero balance, averaged over the judge's window."
        more={
          <>
            Each mean comes with how sure it is, and each case with the judge&apos;s verdict and how far its forces
            still drift. The aero balance is the share of its downforce or lift on the front axle, once its axles are
            set on its case&apos;s page. A case&apos;s own page has every force group, its coefficients and residuals,
            and averages over another window. Cases solve on the{" "}
            <Link to={to("/solve")} className={LINK}>Solve screen</Link>.
          </>
        }
        actions={q.data && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[0.8125rem] text-muted-foreground">
              Updated {formatRelative(new Date(q.dataUpdatedAt).toISOString())}
            </span>
            {items.length > 1 && (
              <Button variant="secondary" asChild>
                <Link to={to(comparePagePath())}><ArrowLeftRight />Compare two cases</Link>
              </Button>
            )}
          </div>
        )}
      />
      {q.isError && !old && (
        <ErrorPanel className="mb-6" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      )}
      <Card data-tour="results">
        {items.length > 0 && (
          <div className="border-b border-border px-3 py-3 sm:px-4">
            <SearchInput
              icon={Search}
              className="w-full sm:w-56"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter results"
              aria-label="Filter results"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        )}
        {q.isPending ? (
          <TableSkeleton rows={4} cols={5} />
        ) : old ? (
          <EmptyState icon={ChartLine} title="Your engine can't show results yet">
            It is older than the Results screen (it speaks API 1.22 or older). Update Mesh Doctor on your computer,
            then see them here.
          </EmptyState>
        ) : !items.length ? (
          // A list that didn't load isn't empty: the message above says why, and no first step is offered.
          q.isError ? <EmptyState icon={ChartLine} title="The results didn't load" /> : <NoResultsYet />
        ) : !named.length ? (
          <EmptyState icon={Search} title="No case with results matches">Try another part of its name.</EmptyState>
        ) : phone ? (
          <ResultCards items={named} />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                {/* In every list's order (listRow.tsx): the case, its verdict, its numbers, its time and Open. The table
                    shows from 640 px, a phone's cards below that: its case, forces, L/D and aero balance always; its
                    verdict and the drift from md, below which the case's second line says its verdict; when its
                    forces were written and Open from xl, below which its name opens it (from lg, the sidebar takes the
                    room: at 1024 px the table was 108 px wider than its card). */}
                <TH>Case</TH>
                <TH className="hidden md:table-cell">Verdict</TH>
                <TH className={NUMS}>Drag (N)</TH>
                {/* The long headings wrap, so the table keeps to its card from 768 px up with the sidebar beside it */}
                <TH className={cn(NUMS, WRAPS)}>Downforce or lift (N)</TH>
                <TH className={NUMS}>L/D</TH>
                <TH className={cn(NUMS, WRAPS)}>{BALANCE}</TH>
                <TH className={cn(NUMS, "hidden md:table-cell")}>Drift</TH>
                <TH className="hidden xl:table-cell">Forces written</TH>
                <TH className={cn(ACTION, "hidden xl:table-cell")}><span className="sr-only">Open</span></TH>
              </TR>
            </THead>
            <TBody>
              {named.map((doc, i) => {
                const g = totalGroup(doc);
                const [front, sure] = balanceParts(doc);
                return (
                  <TR key={doc.case} data-tour-keep={i === 0 ? "" : undefined}>
                    <TD>
                      <RowName
                        // From 768 px a name keeps its line, as on the Jobs screen: the table shares its spare room by
                        // how long each column's text is, and a name that may break anywhere took the least of it
                        // ("ahmed-25-" / "medium" at 1280 px).
                        name={<Link to={to(resultsPagePath(doc.case))} className={cn(ROW_NAME_LINK, "md:whitespace-nowrap md:wrap-normal")}>{doc.case}</Link>}
                        line={(
                          <>
                            {about(doc)}
                            {doc.verdict && <span className="md:hidden"> · {judgeText(doc.verdict).label}</span>}
                          </>
                        )}
                      />
                    </TD>
                    <TD className="hidden md:table-cell"><JudgeBadge verdict={doc.verdict} /></TD>
                    <TD className={NUMS}>
                      {newtons(g?.drag)}
                      <div className="text-xs text-muted-foreground">{plusMinus(g?.drag)}</div>
                    </TD>
                    <TD className={NUMS}>
                      {newtons(g?.vertical)}
                      <div className="text-xs text-muted-foreground">
                        {verticalWord(doc).toLowerCase()} {plusMinus(g?.vertical)}
                      </div>
                    </TD>
                    <TD className={NUMS}>{formatNumber(g?.LD, 3)}</TD>
                    <TD className={NUMS}>
                      {front}
                      {sure && <div className="text-xs text-muted-foreground">{sure}</div>}
                    </TD>
                    <TD className={cn(NUMS, "hidden md:table-cell")}><DriftBadge drift={headlineDrift(doc)} /></TD>
                    <TD className={cn(TIME, "hidden xl:table-cell")}><When iso={doc.updated} /></TD>
                    <TD className={cn(ACTION, "hidden xl:table-cell")}>
                      <Button variant="link" size="sm" asChild>
                        <Link to={to(resultsPagePath(doc.case))} aria-label={`Open the results of ${doc.case}`}>Open</Link>
                      </Button>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
      {!old && waiting.length > 0 && <Waiting waiting={waiting} />}
    </>
  );
}
