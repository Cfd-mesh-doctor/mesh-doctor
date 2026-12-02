// SPDX-License-Identifier: GPL-3.0-or-later
// What a case Mesh Doctor made was made from, in words (solveStart.ts' madeFrom), with the case it was made from as
// the link to that case's page (CaseName.tsx) once the engine is known to have it: "a copy of ahmed-25-medium", "a
// transient run of ahmed-25-medium". A template has no page: its name stays words. On the Cases screen's rows, Solve's
// runs, a case's page and its runs' line, a run's page and a case's results; a case's page also lists the other way
// round, the copies and transient runs made from it, each a link.
import { Fragment, type ReactNode } from "react";
import type { Made, Template } from "@/engine/types";
import { CaseName } from "./CaseName";
import { sentence } from "./readiness";
import { madeFrom } from "./solveStart";

/** The case a case was made from: the steady run it is a transient run of, or the case it copies. */
export const sourceOf = (made: Made | null | undefined): string | null => made?.transientOf ?? made?.copyOf ?? null;

/** What a case was made from, with the case it was made from as a link; null for a case it can't say (one you made).
 *  `start`: as the start of a sentence ("A copy of …"). */
export function madeFromNode(made: Made | null | undefined,
  templates?: readonly (Pick<Template, "name" | "label"> & Partial<Pick<Template, "settings">>)[],
  start = false): ReactNode {
  const words = madeFrom(made, templates);
  if (!words) return null;
  const text = start ? sentence(words) : words;
  const source = sourceOf(made);
  const at = source ? text.lastIndexOf(source) : -1;
  if (!source || at < 0) return text;
  return <>{text.slice(0, at)}<CaseName name={source} />{text.slice(at + source.length)}</>;
}

/** A line's parts, each words or words with a link, joined by `by`: the ones it has (null, false and "" left out), and
 *  null with none, so a header says nothing rather than an empty line. */
export function joined(parts: readonly ReactNode[], by = " · "): ReactNode {
  const shown = parts.filter((p) => p != null && p !== false && p !== "");
  if (shown.length === 0) return null;
  return <>{shown.map((p, i) => <Fragment key={i}>{i > 0 && by}{p}</Fragment>)}</>;
}
