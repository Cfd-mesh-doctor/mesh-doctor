// SPDX-License-Identifier: GPL-3.0-or-later
// Coloured labels for a job's state, a repair's verdict, the judge's, an A/B test's state and a solve's.
import {
  Ban, CircleCheck, CircleDashed, CircleMinus, CircleStop, CircleX, LoaderCircle, TriangleAlert, type LucideIcon,
} from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Tip } from "@/components/ui/tooltip";
import type { JobState, RunShown } from "@/engine/types";
import { verdictText, type Verdict } from "@/engine/verdict";
import type { AbState } from "@/report/abtest";
import { judgeText } from "@/report/summary";

const JOB: Record<JobState, { label: string; tone: BadgeTone; icon: LucideIcon; spin?: boolean }> = {
  queued: { label: "Queued", tone: "neutral", icon: CircleDashed },
  running: { label: "Running", tone: "primary", icon: LoaderCircle, spin: true },
  done: { label: "Done", tone: "success", icon: CircleCheck },
  failed: { label: "Failed", tone: "danger", icon: CircleX },
  cancelled: { label: "Cancelled", tone: "warning", icon: Ban },
};

export function JobStateBadge({ state }: { state: JobState }) {
  const s = JOB[state] ?? JOB.queued;
  const Icon = s.icon;
  return (
    <Badge tone={s.tone}>
      <Icon className={s.spin ? "animate-spin" : undefined} aria-hidden />
      {s.label}
    </Badge>
  );
}

const AB: Record<AbState, { label: string; tone: BadgeTone; icon: LucideIcon; spin?: boolean }> = {
  running: { label: "Running", tone: "primary", icon: LoaderCircle, spin: true },
  done: { label: "Finished", tone: "success", icon: CircleCheck },
  changed: { label: "Case changed", tone: "warning", icon: TriangleAlert },
  failed: { label: "Failed", tone: "danger", icon: CircleX },
  cancelled: { label: "Cancelled", tone: "warning", icon: Ban },
  unfinished: { label: "Not finished", tone: "neutral", icon: CircleDashed },
};

/** What an A/B test is doing. `queued`: its job waits for its turn, so it says Queued rather than Running. */
export function AbStateBadge({ state, queued }: { state: AbState; queued?: boolean }) {
  const s = queued && state === "running" ? { label: "Queued", tone: "neutral" as const, icon: CircleDashed } : AB[state];
  const Icon = s.icon;
  return (
    <Badge tone={s.tone}>
      <Icon className={"spin" in s && s.spin ? "animate-spin" : undefined} aria-hidden />
      {s.label}
    </Badge>
  );
}

const RUN: Record<RunShown, { label: string; tone: BadgeTone; icon: LucideIcon; spin?: boolean }> = {
  queued: { label: "Queued", tone: "neutral", icon: CircleDashed },
  running: { label: "Solving", tone: "primary", icon: LoaderCircle, spin: true },
  done: { label: "Solved", tone: "success", icon: CircleCheck },
  stopped: { label: "Stopped", tone: "neutral", icon: CircleStop },
  failed: { label: "Failed", tone: "danger", icon: CircleX },
  cancelled: { label: "Cancelled", tone: "warning", icon: Ban },
  interrupted: { label: "Interrupted", tone: "warning", icon: TriangleAlert },
  unsolved: { label: "Not solved", tone: "neutral", icon: CircleMinus },
};

/** What a solve is doing (solveStart.ts's runShown): its job's state while that waits or runs, else the run's. */
export function RunStateBadge({ state }: { state: RunShown }) {
  const s = RUN[state] ?? RUN.unsolved;
  const Icon = s.icon;
  return (
    <Badge tone={s.tone}>
      <Icon className={s.spin ? "animate-spin" : undefined} aria-hidden />
      {s.label}
    </Badge>
  );
}

/**
 * The judge's verdict on a solve's forces, as a badge like a repair's: a word or two ("Not converged"), with why
 * ("plateau/oscillation") on hover or focus, or after it with `why`, where there is room for it.
 */
export function JudgeBadge({ verdict, why }: { verdict: string | null | undefined; why?: boolean }) {
  if (!verdict) return <span className="text-xs text-muted-foreground">–</span>;
  const v = judgeText(verdict);
  const badge = <Badge tone={v.tone} className="whitespace-normal">{v.label}</Badge>;
  if (why) {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
        {badge}
        {v.why && <span className="text-[0.8125rem] text-muted-foreground">{v.why}</span>}
      </span>
    );
  }
  if (!v.why) return badge;
  return (
    <Tip label={`${v.label}: ${v.why}`}>
      <span tabIndex={0} className="rounded-md">{badge}</span>
    </Tip>
  );
}

/**
 * The repair's verdict: how many checkMesh numbers got better or worse. Hover for which ones.
 * `pending` is the last step of a run with no verdict yet (still running, or stopped). `empty` says, in words, that
 * there is neither: without it, that shows as a dash, a table's empty cell.
 * `plain`: just the badge, for a phone's card. A touch doesn't show a hint, and the card's link covers the card, so
 * there the hint showed nothing and was a Tab stop for nothing: the card says which numbers changed in words of its
 * own (verdictWhy).
 */
export function VerdictBadge({ verdict, pending, empty, plain }: {
  verdict: Verdict | null | undefined; pending?: string | null; empty?: string; plain?: boolean;
}) {
  const v =
    verdictText(verdict) ??
    (pending
      ? { tone: "neutral" as const, label: "Not finished", detail: `No verdict yet. Last step: ${pending}.` }
      : null);
  if (!v) return empty ? <Badge tone="neutral">{empty}</Badge> : <span className="text-xs text-muted-foreground">–</span>;
  const badge = <Badge tone={v.tone}>{v.label}</Badge>;
  if (plain) return badge;
  return (
    <Tip label={v.detail}>
      <span tabIndex={0} className="rounded-md">{badge}</span>
    </Tip>
  );
}
