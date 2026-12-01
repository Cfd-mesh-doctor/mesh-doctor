// SPDX-License-Identifier: GPL-3.0-or-later
// The New case dialog's checks: the name the case gets, suggested from the template, its size and the settings that
// differ from its own, and kept clear of the engine's cases and of earlier new cases; each setting's number, checked
// against its range as the engine does; and the command that makes the same case in a terminal. And a case's settings
// in words, where the case's template is said.
import { isPlainName } from "@/engine/commands";
import { isActive, type Job, type Template } from "@/engine/types";

/** For an engine from before API 1.5, which has no templates to make cases from. */
export const OLD_ENGINE_CASES = "Your engine is older than this page and can't make cases from templates yet. Update "
  + "Mesh Doctor (`git pull` in its folder) and restart the engine.";

/** One of a template's settings (API 1.27): its name (in a job's `settings`, and the command line's --name), label,
 * unit, the template's own value and its range. */
export type TemplateSetting = Template["settings"][number];

/** A template's settings; none for a template as an engine before API 1.27 lists it, without them. */
export function settingsOf(
  template: Partial<Pick<Template, "settings">> | null | undefined,
): readonly TemplateSetting[] {
  return template?.settings ?? [];
}

/** A setting's value with its unit: "20 m/s", "35 mm", "8°" (a degree sign takes no space). */
export function withUnit(value: number, unit: string): string {
  return unit === "°" ? `${value}°` : `${value}\u00a0${unit}`;
}

/** A setting's range in its unit: "5 to 40 m/s", "0 to 15°". */
export const rangeText = (s: TemplateSetting): string => `${s.min} to ${withUnit(s.max, s.unit)}`;

/** A number as a person types one: digits, perhaps with a point and a sign (not 1e3, 0x10 or 7,5). */
const TYPED_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

/** A setting as typed: its number, and what's wrong with it, as the engine says it ("Speed is 5 to 40 m/s, not
 * 50 m/s."), or null. */
export function checkSetting(s: TemplateSetting, typed: string): { value: number | null; problem: string | null } {
  const text = typed.trim();
  if (!TYPED_NUMBER.test(text)) {
    return { value: null, problem: `Give the ${lowerFirst(s.label)} as a number, ${rangeText(s)}.` };
  }
  const value = Number(text);
  if (value < s.min || value > s.max) {
    return { value, problem: `${s.label} is ${rangeText(s)}, not ${withUnit(value, s.unit)}.` };
  }
  return { value, problem: null };
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** The settings whose value differs from the template's own, in its order: what a job's `settings` and the command
 * take (the engine gives the others the template's own), and what a case's pages say. */
export function changedSettings(defs: readonly TemplateSetting[],
                                values: Readonly<Record<string, number | null | undefined>> | null | undefined,
): Record<string, number> {
  const changed: Record<string, number> = {};
  for (const s of defs) {
    const value = values?.[s.name];
    if (typeof value === "number" && value !== s.default) changed[s.name] = value;
  }
  return changed;
}

/** The settings a case was made with that differ from its template's own, in words: "speed 20 m/s, wing angle 8°";
 * null when none do, or when the template's settings aren't known (an engine before API 1.27, or its templates not
 * read yet). */
export function settingsText(defs: readonly TemplateSetting[],
                             values: Readonly<Record<string, number>> | null | undefined): string | null {
  const changed = changedSettings(defs, values);
  const words = defs.flatMap((s) => {
    const value = changed[s.name];
    return value === undefined ? [] : [`${lowerFirst(s.label)} ${withUnit(value, s.unit)}`];
  });
  return words.length ? words.join(", ") : null;
}

/** The terminal command that makes the same case: `meshdoctor new`, with the size when it isn't the template's own,
 * and each setting that differs from the template's own as its option (--aoa 8). */
export function newCaseCommand(template: Template, size: string, name: string,
                               settings: Readonly<Record<string, number>> = {}): string {
  const options = Object.entries(settings).map(([key, value]) => ` --${key} ${value}`).join("");
  return `meshdoctor new ${template.name} ${name}${size === template.size ? "" : ` --size ${size}`}${options}`;
}

/** Names a new case can't take without a word: every case's, and every earlier new case's (the engine lists a new case
 * only once its mesh is made, so one being made or that stopped is known here by its job). */
export function takenCaseNames(cases: readonly string[] | undefined, jobs: readonly Job[] | undefined): Set<string> {
  return new Set([...(cases ?? []), ...(jobs ?? []).filter((j) => j.kind === "case").map((j) => j.name)]);
}

/** A free name for a template's case: the template's first word and the size ("ahmed-coarse"), or its whole name when
 * it has one size ("wheel-wing"), with each setting that differs from the template's own ("wheel-wing-aoa8"), then
 * -2, -3… while that is taken. */
export function suggestName(template: Template, size: string, taken: ReadonlySet<string>,
                            settings: Readonly<Record<string, number>> = {}): string {
  const base = (template.sizes.length > 1 ? `${template.name.split("-")[0]}-${size}` : template.name)
    + Object.entries(settings).map(([key, value]) => `-${key}${value}`).join("");
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** A new case's steps, as the engine names them (meshdoctor/jobs.py), in plain words with the program at work. */
const CASE_STEPS: Record<string, string> = {
  copying: "Copying the template",
  geometry: "Making the geometry",
  surfaceFeatures: "Finding the shape's edges (surfaceFeatures)",
  blockMesh: "Making the background mesh (blockMesh)",
  "snappyHexMesh: refining": "Refining the mesh around the shape (snappyHexMesh)",
  "snappyHexMesh: snapping": "Snapping the mesh to the shape (snappyHexMesh)",
  "snappyHexMesh: adding layers": "Adding layers at the walls (snappyHexMesh)",
  checkMesh: "Checking the mesh (checkMesh)",
  done: "Done",
};

/** A new case job's step in plain words; one this app doesn't know reads as the engine says it. */
export function caseStep(step: string | null | undefined): string | null {
  return step ? (CASE_STEPS[step] ?? step) : null;
}

export interface CaseNameCheck {
  /** what's wrong with the name, or null when the engine will take it */
  problem: string | null;
  /** an earlier new case of this name that stopped before its mesh was made: making it again replaces what it left */
  again: Job | null;
}

/** Whether a new case can have this name. The engine makes again only a case it made itself, and the app asks it to
 * only for a new case that failed or was cancelled, never for a case that has its mesh. */
export function checkCaseName(name: string, cases: readonly string[], jobs: readonly Job[]): CaseNameCheck {
  const no = (problem: string): CaseNameCheck => ({ problem, again: null });
  if (!name) return no("Give the new case a name.");
  if (!isPlainName(name)) return no("Use only letters, digits and _ . - (not . or - first), at most 80 characters.");
  if (cases.includes(name)) return no("A case with this name exists already. Pick another name.");
  const last = jobs.find((j) => j.kind === "case" && j.name === name);          // the engine lists the newest first
  if (last && isActive(last.state)) return no("A new case with this name is being made now. Pick another name.");
  if (last && (last.state === "failed" || last.state === "cancelled")) return { problem: null, again: last };
  return { problem: null, again: null };
}
