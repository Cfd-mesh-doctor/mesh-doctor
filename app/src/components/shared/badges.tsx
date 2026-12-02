// SPDX-License-Identifier: GPL-3.0-or-later
// Coloured labels for a job's state, a repair's verdict, the judge's, an A/B test's state, a solve's, a study's and
// a wall's layers.
import {
  Ban, CircleCheck, CircleDashed, CircleMinus, CircleStop, CircleX, LoaderCircle, TriangleAlert, type LucideIcon,
} from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Tip } from "@/components/ui/tooltip";
import type { JobState, RunShown, StudyState } from "@/engine/types";
import { verdictText, type Verdict } from "@/engine/verdict";
import type { AbState } from "@/report/abtest";
import { judgeText } from "@/report/summary";
import { TAP_HEIGHT, WithTerm } from "./Term";

/** The judge's reason for "not converged", as the engine words it ("plateau/oscillation") or the demo does. */
const PLATEAU = /plateau ?\/ ?oscillation/;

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

const STUDY: Record<StudyState, { label: string; tone: BadgeTone; icon: LucideIcon; spin?: boolean }> = {
  waiting: { label: "Waiting", tone: "neutral", icon: CircleDashed },
  running: { label: "Running", tone: "primary", icon: LoaderCircle, spin: true },
  done: { label: "Done", tone: "success", icon: CircleCheck },
  failed: { label: "Failed", tone: "danger", icon: CircleX },
  stopped: { label: "Stopped", tone: "neutral", icon: CircleStop },
  cancelled: { label: "Cancelled", tone: "warning", icon: Ban },
  interrupted: { label: "Interrupted", tone: "warning", icon: TriangleAlert },
};

/** What a study is doing (GET /studies' state), or one of its cases (`point`: Solving and Solved, as a run's). */
export function StudyStateBadge({ state, point = false }: { state: StudyState; point?: boolean }) {
  const s = STUDY[state] ?? STUDY.waiting;
  const Icon = s.icon;
  return (
    <Badge tone={s.tone}>
      <Icon className={s.spin ? "animate-spin" : undefined} aria-hidden />
      {point && state === "running" ? "Solving" : point && state === "done" ? "Solved" : s.label}
    </Badge>
  );
}

const TONE_ICON: Partial<Record<BadgeTone, LucideIcon>> = {
  success: CircleCheck, warning: TriangleAlert, danger: CircleX, neutral: CircleMinus,
};

/** A state in a word and its tone, with the icon of its tone, so it isn't told by its colour alone: a wall's layers
 *  (wallsView.ts' WALL_STATES), or the worst of a case's walls (wallsBadge). */
export function ToneBadge({ shown }: { shown: { label: string; tone: BadgeTone } }) {
  const Icon = TONE_ICON[shown.tone] ?? CircleMinus;
  return (
    <Badge tone={shown.tone}>
      <Icon aria-hidden />
      {shown.label}
    </Badge>
  );
}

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
 * ("plateau/oscillation") on hover or focus, or after it with `why`, where there is room for it. `term`: that reason
 * linked to the glossary's entry for it, where one run's verdict stands alone; not in a list or Compare's two sides,
 * where each would link it again, nor in a phone's card, which is a link itself. `plain`: just the badge, for a
 * phone's card, which says why in words of its own (summary.ts' judgeHint): a touch shows no hint, and under the card's link the
 * hint was a Tab stop for nothing.
 */
export function JudgeBadge({ verdict, why, term = false, plain = false }: {
  verdict: string | null | undefined; why?: boolean; term?: boolean; plain?: boolean;
}) {
  if (!verdict) return <span className="text-xs text-muted-foreground">–</span>;
  const v = judgeText(verdict);
  const badge = <Badge tone={v.tone} className="whitespace-normal">{v.label}</Badge>;
  if (plain) return badge;
  if (why) {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
        {badge}
        {v.why && (
          <span className="text-[0.8125rem] text-muted-foreground">
            {term ? <WithTerm text={v.why} word={PLATEAU} name="plateau" className={TAP_HEIGHT} /> : v.why}
          </span>
        )}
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
