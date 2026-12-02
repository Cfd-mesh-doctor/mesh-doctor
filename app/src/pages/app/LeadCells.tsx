// SPDX-License-Identifier: GPL-3.0-or-later
// The four numbers a case's results lead with (raceNumbers.leadNumbers: ClA, CdA, ClA/CdA and the aero balance), as a
// list of terms, where a case is shown in brief: the Overview's newest solved case, and the Results part of a case's
// own page. Each with its note (± how sure it is, the drift of the force it is of, what it is) or why it isn't there
// in a few words, its results page saying the rest; a number whose force still drifts over 1 % is marked, for a screen
// reader too. Two by two on a phone, four across from a tablet's width. Its results page has them as tiles.
import { TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { TILE_NUMBER } from "@/components/shared/page";
import { Symbols } from "@/components/shared/Sym";
import { useAppPath } from "@/engine/context";
import type { CaseResults } from "@/engine/types";
import { AXLES_ID, casePath } from "./caseView";
import { leadNumbers, type LeadNumber, type LeadWhy } from "./raceNumbers";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";

/** Why one of its numbers isn't there, in a few words: its results page says the rest. Its axles are set on its case's
 *  page, which the words lead to: below them, on that page itself (`here`). */
function Why({ why, name, here }: { why: LeadWhy; name: string; here: boolean }) {
  const to = useAppPath();
  if (why === "no-axles") {
    return (
      <>
        <Link to={to(`${casePath(name)}#${AXLES_ID}`)} className={LINK}>Set its axles</Link>
        {here ? " below" : <> on its case&apos;s page</>}
      </>
    );
  }
  return <>{why === "no-q" ? "Without q, ½ ρ U²: its results say why"
    : why === "old" ? "Needs a newer engine" : "Not worked out: its results say why"}</>;
}

/** One of its numbers: its label, marked when the force it is of still drifts over 1 % (as the engine warns: its
 *  results page says so), its value, and its note or why it isn't there. */
function LeadCell({ n, name, here }: { n: LeadNumber; name: string; here: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-muted-foreground">
        <span><Symbols text={n.label} /></span>
        {n.warn && (
          <>
            <TriangleAlert className="size-3.5 shrink-0 text-warning" aria-hidden />
            <span className="sr-only">(still drifting over 1&nbsp;%)</span>
          </>
        )}
      </dt>
      <dd className={`mt-1 ${TILE_NUMBER}`}>{n.value}</dd>
      {(n.note || n.why) && (
        <dd className="mt-1 text-xs wrap-break-word text-muted-foreground">
          {n.note ?? (n.why && <Why why={n.why} name={name} here={here} />)}
        </dd>
      )}
    </div>
  );
}

/** Its four numbers; doubled: a half model's, for the whole car (the line above them says so). `here`: on its case's
 *  own page, whose Aero balance part, below, sets its axles. */
export function LeadCells({ doc, doubled, here = false }: { doc: CaseResults; doubled: boolean; here?: boolean }) {
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-5 min-[18.75rem]:grid-cols-2 sm:grid-cols-4 sm:gap-x-6">
      {leadNumbers(doc, doubled).map((n) => <LeadCell key={n.label} n={n} name={doc.case} here={here} />)}
    </dl>
  );
}
