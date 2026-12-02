// SPDX-License-Identifier: GPL-3.0-or-later
// What a run's line says under its name, on Solve's list and on its case's page: where it is, or where it ended and
// when (the exact time said after it, as in the lists; not on Solve's list, whose rows give it a column of its own); a
// transient run's, in seconds, and what it is a transient run of, that case's name the link to its page (MadeFrom.tsx).
import { When } from "@/components/shared/When";
import type { Template } from "@/engine/types";
import { formatCellCount } from "@/lib/format";
import { joined, madeFromNode } from "./MadeFrom";
import { atText, current, isTransient, ofText, solveStep, type RunRow } from "./solveStart";

export function RunLine({ row, cells, templates, origin = true, time = true }: {
  row: RunRow;
  cells?: number | null;
  /** The engine's templates (GET /templates), to name the one a case was made from. */
  templates?: readonly Template[];
  /** Whether a case not solved yet says what it was made from, and its cells (Solve's list), rather than that it
   *  isn't solved (its own page, which says the rest above it). */
  origin?: boolean;
  /** Whether it says when the run ended: not where its row has a column for that. */
  time?: boolean;
}) {
  const { run, shown } = row;
  const now = current(run, shown);
  const made = origin ? joined([madeFromNode(row.made, templates, true), cells != null && formatCellCount(cells)], ", ")
    : null;
  const transient = isTransient(run) || row.made?.transientOf != null;
  const at = (n: number) => atText(n, transient);
  const when = time && run?.finished ? <>, <When iso={run.finished} /></> : null;
  const from = transient ? madeFromNode(row.made, templates) : null;
  const of = from != null ? <>{" ("}{from})</> : null;
  switch (shown) {
    case "unsolved": return <>{made ?? "Not solved yet"}</>;
    case "queued": return <>Waiting to start</>;
    case "running":
      return (
        <>
          {[solveStep(now?.step) ?? "Starting",
            now?.iteration != null && now.end != null && ofText(now.iteration, now.end, transient)]
            .filter(Boolean).join(" · ")}
          {of}
        </>
      );
    case "done": return <>Solved to {at(run?.written ?? 0)}{when}{of}</>;
    case "stopped": return <>Stopped at {at(run?.written ?? 0)}{when}{of}</>;
    case "cancelled": return <>Cancelled{run?.written ? `, written to ${at(run.written)}`
      : ` before it wrote ${transient ? "a time" : "an iteration"}`}{when}</>;
    case "failed": return <>Stopped with an error{run?.written ? `, written to ${at(run.written)}` : ""}{when}</>;
    case "interrupted": return <>Its solve is gone, written to {at(run?.written ?? 0)}</>;
  }
}
