// SPDX-License-Identifier: GPL-3.0-or-later
// A case's wall y+ (GET /yplus/{case}, API 1.30), a part of its own page (CasePage.tsx, #yplus) and of its results
// page (CaseResults.tsx): each wall's against the range its treatment needs, as its newest yplus job worked it out,
// which Work out y+ starts.
import { Gauge, ListChecks } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Link } from "react-router";
import { ToneBadge } from "@/components/shared/badges";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { NUMBERS, ROW_NAME, RowCard } from "@/components/shared/listRow";
import { More } from "@/components/shared/More";
import { When } from "@/components/shared/When";
import { Button } from "@/components/ui/button";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useAppPath, useEngine } from "@/engine/context";
import { asEngineError, explain } from "@/engine/errors";
import { useStartJob } from "@/engine/hooks";
import { isActive } from "@/engine/types";
import { formatCount, formatNumber, keepUnits } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { cn } from "@/lib/utils";
import { Go, LINE, LINK, Part, Warnings } from "./casePart";
import { useCaseYplus } from "./caseYplus";
import { TREATMENTS, YPLUS_STATES, areaText, rangeText, yplusBadge, yplusText, yplusWalls } from "./yplusView";

/** y+ on each wall at its latest result (API 1.30), as its newest yplus job worked it out: each wall's state, its
 *  treatment and the y+ that needs, its y+ by area (mean, 95th percentile, highest) and the share of its area in, under
 *  and over that range, with the engine's plain warnings; on a phone a card per wall. Work out y+ starts a yplus job,
 *  which only reads the case; while it works, or when it failed, the card says so. `solved`: it has a written result;
 *  `id`: a place a link leads to (its case's page's #yplus); `children`: what the page it is on says first (its
 *  results page: that this y+ is of a time before their window ends). */
export function WallYplus({ name, solved, id, children }: {
  name: string; solved: boolean; id?: string; children?: ReactNode;
}) {
  const { mode } = useEngine();
  const to = useAppPath();
  const { info, can, job, q } = useCaseYplus(name);
  const start = useStartJob();
  const phone = usePhone();
  const whyId = useId();
  const working = job != null && isActive(job.state);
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
      id={id}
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
      {children}
      {working && (
        <p className={LINE}>
          Being worked out at its latest result{job.started && <>, started <When iso={job.started} /></>}: see {jobLink}.
        </p>
      )}
      {failed && (
        <p className="text-[0.8125rem] text-danger">
          The last try stopped with an error: {keepUnits(failed.error || `exit code ${failed.exitCode ?? "?"}`)}. See {jobLink} for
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
                      `mean ${yplusText(w.mean)}, 95\u00a0% ${yplusText(w.p95)}, highest ${yplusText(w.max)}`,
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
                      <TH className={cn(NUMBERS, "hidden xl:table-cell")}>95&nbsp;%</TH>
                      <TH className={cn(NUMBERS, "hidden xl:table-cell")}>Highest</TH>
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
                        <TD className={cn(NUMBERS, "hidden xl:table-cell")}>{yplusText(w.p95)}</TD>
                        <TD className={cn(NUMBERS, "hidden xl:table-cell")}>{yplusText(w.max)}</TD>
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
            {doc.notes.map((n) => <p key={n} className={LINE}>{keepUnits(n)}</p>)}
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
