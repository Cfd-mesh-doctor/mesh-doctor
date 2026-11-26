// SPDX-License-Identifier: GPL-3.0-or-later
// The Overview's words for what the engine lists: what it can do, from the kinds of job it runs, and how its solved
// cases and its sets of pictures stand.
import { isActive, type JobKind, type JobState } from "@/engine/types";
import { formatCount } from "@/lib/format";
import { judgeTone } from "@/report/summary";

/** The kinds of job that say what an engine can do, in the order of the way through. An A/B extension is part of an
 * A/B test, and a new case and a transient plan part of solving, so they go without saying. */
const CAN_DO: readonly (readonly [JobKind, string])[] = [
  ["repair", "repairs"], ["abtest", "A/B tests"], ["solve", "solves"], ["pictures", "pictures"],
];

/**
 * What an engine can do, in words, from the kinds of job it lists (GET /): "Repairs, A/B tests, solves and pictures",
 * or "Repairs only" from one that runs no other kind. Null when it lists none of them.
 */
export function engineCanDo(kinds: readonly string[] | null | undefined): string | null {
  const words = CAN_DO.filter(([k]) => kinds?.includes(k)).map(([, w]) => w);
  if (!words.length) return null;
  const text = words.length === 1 ? `${words[0]} only` : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * How the solved cases stand, by the judge's verdict on each: "1 of 2 converged", "All converged", "None converged
 * yet". A transient run's "statistically stationary" counts as converged: its forces have settled into a steady swing.
 */
export function solvedHint(items: readonly { verdict?: string | null }[]): string {
  const n = items.length;
  if (!n) return "None yet";
  const c = items.filter((r) => r.verdict && ["success", "info"].includes(judgeTone(r.verdict))).length;
  if (c === n) return n === 1 ? "Converged" : "All converged";
  if (c === 0) return n === 1 ? "Not converged yet" : "None converged yet";
  return `${c} of ${n} converged`;
}

/** The sets of pictures, in words: how many pictures they hold and of how many cases ("12 pictures of 1 case"), or
 * how many are being made while a job makes one. */
export function picturesHint(sets: readonly { case: string; count?: number | null; job?: { state: JobState } | null }[]): string {
  if (!sets.length) return "None yet";
  const making = sets.filter((s) => s.job != null && isActive(s.job.state)).length;
  if (making) return `${formatCount(making, "set")} being made`;
  const pictures = sets.reduce((n, s) => n + (s.count ?? 0), 0);
  return `${formatCount(pictures, "picture")} of ${formatCount(new Set(sets.map((s) => s.case)).size, "case")}`;
}
