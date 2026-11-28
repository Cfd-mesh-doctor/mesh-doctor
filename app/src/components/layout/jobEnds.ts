// SPDX-License-Identifier: GPL-3.0-or-later
// A job's end, said to a screen reader on whichever app screen is open (WCAG 4.1.3): its badge turns Done, Failed or
// Cancelled on the Jobs screen, on its run's page and on the Overview, but a change in the page isn't read by itself,
// so someone who started a repair and went on to another screen wouldn't hear that it had ended. The frame asks for
// the jobs anyway (the sidebar counts the active ones), so this asks the engine for nothing more.
import { useEffect, useRef } from "react";
import { useEngine } from "@/engine/context";
import { useJobs } from "@/engine/hooks";
import { JOB_KIND_LABEL, isActive, type Job, type JobState } from "@/engine/types";
import { announce } from "@/lib/announce";

type Ended = Exclude<JobState, "queued" | "running">;

/** How a job's end is said, after its kind and name: "Repair ahmed25-fine-fix is done." */
const ENDED: Record<Ended, string> = { done: "is done", failed: "failed", cancelled: "was cancelled" };

const ended = (s: JobState): s is Ended => !isActive(s);

/** The words for the jobs that have ended since the last look (`before`: each job's state then, by its id), the ones
 *  that were waiting or running then and aren't now; "" when none has. A job first seen over isn't news: it ended
 *  before the screen opened. */
export function jobEndsSaid(before: ReadonlyMap<string, JobState>, now: readonly Job[]): string {
  const words: string[] = [];
  for (const j of now) {
    const was = before.get(j.id);
    if (was === undefined || !isActive(was) || !ended(j.state)) continue;
    words.push(`${JOB_KIND_LABEL[j.kind] ?? j.kind} ${j.name} ${ENDED[j.state] ?? j.state}.`);
  }
  return words.join(" ");
}

/** Says each job's end as the jobs list comes in, once: for the app's frame, on every screen. */
export function useJobEndsSaid() {
  const { transport } = useEngine();
  const scope = transport?.scope;
  const jobs = useJobs();
  // Each job's state at the last look, and whose engine's list it was: another engine's jobs are news to nobody.
  const seen = useRef<{ scope: string | undefined; states: Map<string, JobState> } | null>(null);
  useEffect(() => {
    const items = jobs.data?.items;
    if (!items) return;
    const last = seen.current;
    const said = last && last.scope === scope ? jobEndsSaid(last.states, items) : "";
    seen.current = { scope, states: new Map(items.map((j) => [j.id, j.state])) };
    if (said) announce(said);
  }, [jobs.data, scope]);
}
