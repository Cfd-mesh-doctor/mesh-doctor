// SPDX-License-Identifier: GPL-3.0-or-later
// The parts of a row that two lists show alike, in every list's pattern (listRow.tsx): a job's numbers and time on a
// phone's card, as the Jobs screen and the Overview's Recent jobs give them, and a repair run's name, line and badge,
// as the Repairs screen and the Overview's Repair runs give them.
import type { ReactNode } from "react";
import { Link } from "react-router";
import { When } from "@/components/shared/When";
import { JobStateBadge, VerdictBadge } from "@/components/shared/badges";
import { ROW_NAME, ROW_NAME_LINK } from "@/components/shared/listRow";
import { isActive, type Job, type JobState, type RepairSummary } from "@/engine/types";
import { caseName, runStep, runUpdated, verdictWhy } from "@/engine/verdict";
import { elapsed, formatDuration } from "@/lib/format";
import { CaseName } from "./CaseName";
import { runLink, shownJobState } from "./runs";

/** How long a job ran, or a running one has so far: a dash before it starts. */
export function jobDuration(j: Job): string {
  return formatDuration(elapsed(j.started, isActive(j.state) ? null : j.finished));
}

/** What a job ended as, in the word a phone's card says when: "finished 3 min ago". */
const ENDED: Partial<Record<JobState, string>> = { done: "finished", failed: "failed", cancelled: "cancelled" };

/** When a job ran, on a phone's card: when a waiting one was asked for, a running one started, or one that has ended
 *  ended; with how long it has run before it, its numbers before its time as on every list. */
export function jobFacts(j: Job): ReactNode[] {
  const when = j.state === "queued" ? <>waiting since <When iso={j.created} /></>
    : isActive(j.state) ? j.started && <>started <When iso={j.started} /></>
      : j.finished && <>{ENDED[j.state] ?? "ended"} <When iso={j.finished} /></>;
  return [j.started && jobDuration(j), when];
}

/** The limits a run's checkMesh used, named as the engine's dashboard names them. */
const LIMITS: Record<string, string> = { openfoam: "OpenFOAM's", strict: "Strict" };

/**
 * A repair run's parts, for a table's row or a phone's card: its name (the link to its report, or to the details of
 * the job making it, once it has either), what it is of, its badge, the limits it used, and on a phone its badge's
 * hint in words, which a tap can't open. `job`: the job making it or that made it; `to`: the app's path of a screen.
 */
export function repairRow(r: RepairSummary, job: Job | undefined, to: (path: string) => string, phone: boolean) {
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
}
