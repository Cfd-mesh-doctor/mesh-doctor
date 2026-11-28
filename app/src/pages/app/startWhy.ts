// SPDX-License-Identifier: GPL-3.0-or-later
// Why a job dialog's start button can't start yet, in words said under it (StartButton, dialogParts.tsx), and its form's
// submit, which, while it can't, puts the focus on the first field to fix.
import type { FormEvent } from "react";
import { JOB_KIND_LABEL, type Job } from "@/engine/types";
import { focusFirstWrong } from "@/lib/firstWrong";

/** Why a start button is off when a field says what's wrong with it. */
export const FIX = "Fix what's marked above first.";
/** Why it is off while a list it checks against (the names taken) hasn't come yet. */
export const WAIT = "Waiting for the engine's answer.";

/** What a job the engine is running asks of a new one: the engine runs one big job at a time. */
export function busyWhy(busy: Job | undefined): string | undefined {
  return busy && `${JOB_KIND_LABEL[busy.kind] ?? busy.kind} ${busy.name} has to finish first.`;
}

/** The first of these reasons that holds, in words: why a start button is off. */
export function firstWhy(reasons: [unknown, string | undefined][]): string | undefined {
  return reasons.find(([holds]) => holds)?.[1];
}

/** A start form's submit: the job when it can start, else the focus on the first field to fix, which says what's
 *  wrong with it. */
export function onStart(ready: boolean, submit: () => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (ready) submit();
    else focusFirstWrong(e.currentTarget);
  };
}
