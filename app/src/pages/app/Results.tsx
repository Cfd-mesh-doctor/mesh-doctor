// SPDX-License-Identifier: GPL-3.0-or-later
// The results of the solved cases in the engine's cases folder (GET /results, API 1.23), each one's race-car numbers as
// its results page leads with them (raceNumbers.ts): ClA (its downforce or lift over q), CdA and ClA/CdA, each ± how
// sure it is, and its aero balance (the share of its downforce or lift on the front axle, with its axles set: API
// 1.28); a half model's ClA and CdA doubled for the whole car, as its line says; the judge's verdict and how far its
// forces still drift, over the judge's window. Newest first, as the engine lists them, or the best first by one of
// those numbers (Sort, kept in the address as the filter is). A case opens on its own page (CaseResults.tsx), with its
// forces in N, every force group, its coefficients and residuals, and another window to average over. The cases whose
// forces can't be averaged yet are listed with why. Asked for every 15 s: a run that solves writes its forces as it
// goes. Its rows as every list's (listRow.tsx): a case, its verdict (with its drift under it), its numbers, when its
// forces were written and Open last; on a phone each case is a card in that order, its numbers two by two.
import { ArrowLeftRight, ChartLine, Hourglass, Play, Search, TriangleAlert } from "lucide-react";
import { useId } from "react";
import { Link, useSearchParams } from "react-router";
import { When } from "@/components/shared/When";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { SearchInput } from "@/components/shared/SearchInput";
import { Sym, Symbols } from "@/components/shared/Sym";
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
import { FIELD } from "./dialogParts";
import { useFilterSaid, useNameFilter } from "./nameFilter";
import { formatCellCount, formatCount, formatNumber, formatRelative } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { cn } from "@/lib/utils";
import { useTitle } from "@/lib/useTitle";
import { judgeHint, judgeText } from "@/report/summary";
import {
  SORTS, areaText, halfModel, listLead, percentText, sortCases, sortOf, uText, type Lead, type SortKey, type Sure,
} from "./raceNumbers";
import { DRIFT_WARN, driftText, headlineDrift, resultsPagePath, spanText, verticalWord, waitingParts } from "./resultsView";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";

/** An engine without the results routes (before API 1.23) answers not-found. */
const tooOld = (q: { isError: boolean; error: unknown }) => q.isError && asEngineError(q.error).code === "not-found";

/** The headline drift: a warning over 1 % (run longer before comparing), else plain; `named` says "drift" before it,
 *  where no heading or label says what it is (under the verdict, on the list). */
export function DriftBadge({ drift, named = false }: { drift: number | null; named?: boolean }) {
  const text = `${named ? "drift " : ""}${driftText(drift)}`;
  if (drift != null && drift > DRIFT_WARN) {
    return (
      <Badge tone="warning" title="Its forces still change by this much between the window's two halves: run it longer before comparing">
        <TriangleAlert aria-hidden /> {text}
      </Badge>
    );
  }
  return <span className="text-[0.8125rem] tabular-nums text-muted-foreground">{text}</span>;
}

/** A column's heading that may take two lines, as a long one's would widen the table past its card. */
const WRAPS = "whitespace-normal";

/** A column of numbers here, with half the left padding: right-aligned, the room before them is blank anyway, and the
 *  table needs it beside the sidebar (at 1024 px it was 4 px wider than its card). */
const NUMS = cn(NUMBERS, "pl-2");

/** What its aero balance is called on the list: the share on the front axle, as its results page's tile has it. */
const BALANCE = "Aero balance (front)";

/** How sure one of its numbers is, as its results page's tiles write it, whole on its line: "± 0.000020"; "" where its
 *  forces have too few values to say. */
const pm = (s: Sure | null) => (s?.u == null ? "" : `±\u00a0${uText(s.u)}`);

/** The share of its downforce or lift on the front axle and ± how sure it is, in points: "–" without one (no axles
 *  set, no moments in its forces, or an engine before API 1.28). */
function balanceParts(n: Lead): [string, string] {
  const s = n.front;
  return s ? [percentText(s.value), s.u == null ? "" : `±\u00a0${uText(s.u * 100)}\u00a0points`] : ["–", ""];
}

/** A case's second line: steady or transient, the span its forces cover and its cells; a half model's says its ClA and
 *  CdA are doubled (for the whole car, as the screen's How it works says, and the Overview and its case's page say it
 *  in full), in short, as the line is under a name in a column. */
function about(doc: CaseResults): string {
  return [
    doc.transient ? "Transient" : "Steady",
    spanText(doc),
    doc.cells != null && formatCellCount(doc.cells),
    halfModel(doc) && "a half model, doubled",
  ].filter((x): x is string => typeof x === "string").join(" · ");
}

/** The list's order, kept in the address (?sort=) beside its filter, so a reload or a link keeps it: the newest first
 *  unless another is picked. */
function useSort(): [SortKey, (key: SortKey) => void] {
  const [params, setParams] = useSearchParams();
  const sort = sortOf(params.get("sort"));
  const setSort = (key: SortKey) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (key === "newest") next.delete("sort");
      else next.set("sort", key);
      return next;
    }, { replace: true, preventScrollReset: true });
  return [sort, setSort];
}

/**
 * On a phone, each case a card in the table's order (RowCard): its name and what it is, the judge's verdict beside
 * them and why in words under them, then its numbers two by two, as its results page's tiles have them (each with its
 * unit, ± how sure it is), and the drift; and when its forces were written. A table there had room for three
 * columns, so a name broke mid-word ("ahmed-25-") and the drift was left out.
 */
function ResultCards({ items }: { items: readonly CaseResults[] }) {
  const to = useAppPath();
  return (
    <ul className="divide-y divide-border" aria-label="Results">
      {items.map((doc, i) => {
        const n = listLead(doc);
        const [front, sure] = balanceParts(n);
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
              <Field label={<Symbols text={`ClA (${verticalWord(doc).toLowerCase()})`} />}>
                <span className="tabular-nums">{areaText(n.cla?.value)}</span>{" "}
                <span className="text-xs text-muted-foreground">{pm(n.cla)}</span>
              </Field>
              <Field label={<Sym text="CdA" />}>
                <span className="tabular-nums">{areaText(n.cda?.value)}</span>{" "}
                <span className="text-xs text-muted-foreground">{pm(n.cda)}</span>
              </Field>
              <Field label={<Sym text="ClA/CdA" />}>
                <span className="tabular-nums">{formatNumber(n.eff?.value, 3)}</span>{" "}
                <span className="text-xs text-muted-foreground">{pm(n.eff)}</span>
              </Field>
              <Field label={BALANCE}>
                <span className="tabular-nums">{front}</span>{" "}
                <span className="text-xs text-muted-foreground">{sure}</span>
              </Field>
              <Field label="Drift"><DriftBadge drift={headlineDrift(doc)} /></Field>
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
  // in the order picked: the newest first, as the engine lists them, unless another is picked
  const [sort, setSort] = useSort();
  const shown = sortCases(named, sort);
  const sortId = useId();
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
        description={<Symbols text="Each solved case's ClA, CdA, ClA/CdA and aero balance, averaged over the judge's window." />}
        more={
          <>
            Each mean comes with how sure it is, and each case with the judge&apos;s verdict and how far its forces
            still drift. <Sym text="ClA" /> and <Sym text="CdA" /> are its downforce or lift and its drag over q,
            ½ρU², so cases solved at different speeds compare; a half model&apos;s (its mesh has a single symmetry
            plane) are doubled for the whole car, as its page doubles them. The aero balance is the share of its
            downforce or lift on the front axle, once its axles are set on its case&apos;s page. Sort puts the best
            first by any of them; a lift counts as a downforce below 0. A case&apos;s own page has its forces in N,
            every force group, its coefficients and residuals, and averages over another window. Cases solve on the{" "}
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
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-3 sm:px-4">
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
            {/* Its order, once there are two to put in one: on a phone a line of its own under the filter, the
                longest choice cut rather than the line wider than the card at 320 px */}
            {items.length > 1 && (
              <div className="flex w-full min-w-0 items-center gap-2 sm:ml-auto sm:w-auto">
                <label htmlFor={sortId} className="shrink-0 text-[0.8125rem] font-medium text-muted-foreground">Sort</label>
                <select id={sortId} className={cn(FIELD, "min-w-0 flex-1 sm:w-auto sm:flex-none")} value={sort}
                  onChange={(e) => setSort(sortOf(e.target.value))}>
                  {SORTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              </div>
            )}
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
          <ResultCards items={shown} />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                {/* In every list's order (listRow.tsx): the case, its verdict, its numbers, its time and Open. The table
                    shows from 640 px, a phone's cards below that: its case, its ClA, CdA, ClA/CdA and aero balance
                    always; its verdict and its drift under it from md, below which the case's second line says its
                    verdict (a column of the drift's own took 102 px: with a study's drifting cases, their badges
                    wider, the table was 40 px wider than its card at 768 px and 59 at 1280);
                    when its forces were written and Open from xl, below which its name opens it (from lg, the sidebar
                    takes the room: at 1024 px the table was 108 px wider than its card). Its ClA's line says whether
                    it is a downforce or a lift, as its results page's tile does. */}
                <TH>Case</TH>
                <TH className="hidden md:table-cell">Verdict</TH>
                <TH className={NUMS}><Symbols text="ClA (m²)" /></TH>
                <TH className={NUMS}><Symbols text="CdA (m²)" /></TH>
                <TH className={NUMS}><Sym text="ClA/CdA" /></TH>
                {/* The long heading wraps, so the table keeps to its card from 768 px up with the sidebar beside it */}
                <TH className={cn(NUMS, WRAPS)}>{BALANCE}</TH>
                <TH className="hidden xl:table-cell">Forces written</TH>
                <TH className={cn(ACTION, "hidden xl:table-cell")}><span className="sr-only">Open</span></TH>
              </TR>
            </THead>
            <TBody>
              {shown.map((doc, i) => {
                const n = listLead(doc);
                const [front, sure] = balanceParts(n);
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
                    <TD className="hidden md:table-cell">
                      <JudgeBadge verdict={doc.verdict} />
                      <div className="mt-1"><DriftBadge drift={headlineDrift(doc)} named /></div>
                    </TD>
                    <TD className={NUMS}>
                      {formatNumber(n.cla?.value)}
                      {/* its word and its ± on a line each where the table needs the room (at 1024 px, beside the
                          sidebar, it was 8 px wider than its card), the ± with its number whole; on one line from
                          1280 px, where the table has room for it */}
                      {n.cla && (
                        <div className="text-xs whitespace-normal text-muted-foreground xl:whitespace-nowrap">
                          {verticalWord(doc).toLowerCase()} {pm(n.cla)}
                        </div>
                      )}
                    </TD>
                    <TD className={NUMS}>
                      {formatNumber(n.cda?.value)}
                      <div className="text-xs text-muted-foreground">{pm(n.cda)}</div>
                    </TD>
                    <TD className={NUMS}>
                      {formatNumber(n.eff?.value, 3)}
                      <div className="text-xs text-muted-foreground">{pm(n.eff)}</div>
                    </TD>
                    <TD className={NUMS}>
                      {front}
                      {sure && <div className="text-xs text-muted-foreground">{sure}</div>}
                    </TD>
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
