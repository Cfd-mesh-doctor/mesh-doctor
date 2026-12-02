// SPDX-License-Identifier: GPL-3.0-or-later
// Which kind of run a job is and where its run shows, for the Jobs screen and the Overview's Running now (their
// parts: JobParts.tsx).
import { isActive, type Job } from "@/engine/types";
import { setOfJob, setPath } from "./pictureSets";

/** An A/B test, or its continuation to more iterations. */
export const isAbJob = (job: Job) => job.kind === "abtest" || job.kind === "abextend";
/** A solve, or a transient plan of a run: both show on the run's page (Run.tsx), and are named after the run. */
export const isRunJob = (job: Job) => job.kind === "solve" || job.kind === "tplan";

/** Where a job's run shows, or null while it has nothing to show. A job is named after its run. An A/B job's is its
 * test's page, running or not: it follows a running test, and says how a stopped one ended. A solve's and a transient
 * plan's is the run's page, running or not too: it follows the solve (or says it is starting, or why it didn't), and
 * shows the plan (or that it is being made). A repair's is its run's report, once the repair is done
 * (GET /repairs/{name}/report). A new case's is the case on Cases, once it has its mesh. A picture job's is the page
 * of the set it makes, while it makes it and once it has (one that failed or was cancelled made none, or kept the one
 * made before). A y+ job's, or a forces per part job's, is its case's own page, once it is done. A study's is its
 * page, running or not: it follows the study's cases as each is solved, and says how a stopped one ended. */
export function runPath(job: Job): string | null {
  if (isAbJob(job)) return `/abtests/${encodeURIComponent(job.name)}`;
  if (job.kind === "study") return `/studies/${encodeURIComponent(job.name)}`;
  if (isRunJob(job)) return `/solve/${encodeURIComponent(job.name)}`;
  if (job.kind === "pictures") {
    const set = setOfJob(job);
    return set && (isActive(job.state) || job.state === "done") ? setPath(set.name, set.set) : null;
  }
  if (job.state !== "done") return null;
  if (job.kind === "case") return `/cases?q=${encodeURIComponent(job.name)}`;
  if (job.kind === "yplus" || job.kind === "parts") return `/cases/${encodeURIComponent(job.name)}`;
  return job.kind === "repair" ? `/repairs/${encodeURIComponent(job.name)}/report` : null;
}
