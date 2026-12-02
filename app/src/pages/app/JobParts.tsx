// SPDX-License-Identifier: GPL-3.0-or-later
// A job's link to where its run shows, and its progress, as the Jobs screen's rows and cards show them and the
// Overview's Running now does.
import { Link } from "react-router";
import { When } from "@/components/shared/When";
import { withVariant } from "@/components/shared/withVariant";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/misc";
import { useAppPath } from "@/engine/context";
import { isActive, type Job } from "@/engine/types";
import { formatPercent } from "@/lib/format";
import { settingsOf, stepText } from "@/report/abtest";
import { caseStep } from "./caseStart";
import { isAbJob, runPath } from "./jobView";
import { pictureStep } from "./pictureSets";

/** The table's link to where a job's run shows, named like the Overview's report links and the A/B tests list's
 * buttons, or nothing. Left out on phones, where the row opens the details and they have it too, so the table keeps
 * to the screen. */
export function RunLink({ job }: { job: Job }) {
  const to = useAppPath();
  const path = runPath(job);
  if (!path) return null;
  const what = job.kind === "solve" ? `the run ${job.name}` : `the A/B test of ${job.name}`;
  const [text, label] = job.kind === "case"
    ? ["Case", `The case ${job.name} on Cases`]
    : job.kind === "tplan"
    ? ["Plan", `The transient plan of ${job.name}`]
    : job.kind === "yplus"
    ? ["Case", `The case ${job.name}`]
    : job.kind === "pictures"
    ? (isActive(job.state) ? ["Follow", `Follow the pictures of ${job.name}`] : ["Pictures", `The pictures of ${job.name}`])
    : !isAbJob(job) && job.kind !== "solve"
    ? ["Report", `Report of ${job.name}`]
    : isActive(job.state)
      ? ["Follow", `Follow ${what}`]
      : ["Open", `Open ${what}`];
  return (
    <Button variant="link" size="sm" className="hidden sm:inline-flex" asChild>
      <Link to={to(path)} aria-label={label}>{text}</Link>
    </Button>
  );
}

/** A job's progress. `jobs`: every job, whose A/B test job says whether a continuation's test is of solver settings. */
export function ProgressCell({ job, jobs }: { job: Job; jobs?: readonly Job[] }) {
  if (isActive(job.state)) {
    const f = job.progress?.fraction;
    // An A/B job's step reads as on its test's page ("Solving on the repaired mesh", not "solving fixed"). A long step
    // takes a second line: on one, it widened the column and took the room a job's name needs for its line.
    const settings = isAbJob(job) ? settingsOf(job.name, { jobs: jobs ?? [job] }) : null;
    const step = isAbJob(job) ? stepText(job.progress?.step, settings)
      : job.kind === "case" ? caseStep(job.progress?.step)
      : job.kind === "pictures" ? pictureStep(job.progress?.step) : job.progress?.step;
    return (
      <div className="min-w-40">
        <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
          <span className="line-clamp-2 text-muted-foreground">
            {step ? withVariant(step, settings) : job.state === "queued" ? "Waiting to start" : "Starting"}
          </span>
          <span className="shrink-0 font-medium whitespace-nowrap tabular-nums">{f == null ? "" : formatPercent(f)}</span>
        </div>
        <Progress value={f} label={`${job.name} progress`} />
      </div>
    );
  }
  if (job.state === "failed") return <span className="line-clamp-2 text-xs text-danger">{job.error || `Exit code ${job.exitCode ?? "?"}`}</span>;
  if (job.state === "cancelled") return <span className="text-xs text-muted-foreground">Stopped by request</span>;
  return <span className="text-xs text-muted-foreground">Finished <When iso={job.finished} /></span>;
}
