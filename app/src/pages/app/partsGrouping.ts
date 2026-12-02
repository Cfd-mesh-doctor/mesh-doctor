// SPDX-License-Identifier: GPL-3.0-or-later
// A case's grouping of its walls into parts (POST /parts/{case}/groups, API 1.33) as its dialog (PartsGroupsDialog.tsx)
// edits it: each part a name and its walls' names or patterns on them, read as the engine reads them (Python's
// fnmatch, in any case: * for any characters, ? for one, [ab] for either), a wall going to the first part that fits it
// and one none takes being a part of its own; what each part takes as it is typed, and the grouping checked as the
// engine checks it (parts.check_grouping) before it is sent.
import type { Parts, PartsGroupsBody } from "@/engine/types";
import { formatCount } from "@/lib/format";

/** As the engine's parts.py: at most 40 parts, each with at most 100 walls' names or patterns, and a name of 1 to 60
 *  characters. */
export const GROUPS_MAX = 40;
export const PATTERNS_MAX = 100;
export const NAME_MAX = 60;
/** A pattern on the walls' names: a patch name's characters and fnmatch's, 1 to 120 of them (parts.PATTERN, whose \w
 *  is any letter or digit). */
const PATTERN = /^[\p{L}\p{N}_.:+*?![\]-]{1,120}$/u;

/**
 * A pattern as a RegExp for a wall's name in lower case, as Python's fnmatch.translate reads it in lower case: * any
 * characters, ? one, [ab] one of them, [!ab] one not, a [ with no ] after it itself and a ] just after [ or [! in the
 * set; null where it can't be read (a range the wrong way round, [z-a]), which fits no wall.
 */
export function patternRegExp(pattern: string): RegExp | null {
  const p = pattern.toLowerCase();
  let out = "";
  let star = false;
  for (let i = 0; i < p.length;) {
    const c = p[i++]!;
    if (c === "*") {
      if (!star) out += ".*";                      // a run of stars is one
      star = true;
      continue;
    }
    star = false;
    if (c === "?") out += ".";
    else if (c === "[") {
      let j = i;
      if (p[j] === "!") j++;
      if (p[j] === "]") j++;
      while (j < p.length && p[j] !== "]") j++;
      if (j >= p.length) out += "\\[";
      else {
        let set = p.slice(i, j).replace(/\\/g, "\\\\");
        i = j + 1;
        if (!set) out += "(?!)";                   // an empty set: nothing
        else if (set === "!") out += ".";          // none of nothing: anything
        else {
          if (set[0] === "!") set = "^" + set.slice(1);
          else if (set[0] === "^" || set[0] === "[") set = "\\" + set;
          out += `[${set.replace(/]/g, "\\]")}]`;
        }
      }
    } else out += c.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
  }
  try {
    return new RegExp(`^${out}$`, "s");
  } catch {
    return null;
  }
}

/** The walls' names or patterns typed for a part: split at commas and spaces, each once. */
export const splitPatterns = (text: string): string[] => [...new Set(text.split(/[\s,]+/).filter(Boolean))];

/** A part as its dialog's form has it: its name and its walls' names or patterns as typed; `key` keeps it apart. */
export interface PartRow {
  key: number;
  name: string;
  patterns: string;
}

/** Whether a row counts: one with anything typed in it (an empty one is left out). */
export const typed = (r: PartRow) => r.name.trim() !== "" || r.patterns.trim() !== "";

/** What a typed row takes of the model's walls: those its patterns fit that no row above took, and how many more
 *  they fit that one did. */
export interface Takes {
  walls: string[];
  above: number;
}

/** What each typed row takes, as the engine would group the walls now (each the first row's whose patterns fit its
 *  name), and the walls none takes, each a part of its own, in the walls' order. */
export function takenBy(rows: readonly PartRow[], walls: readonly string[]): { takes: Map<number, Takes>; left: string[] } {
  const taken = new Set<string>();
  const takes = new Map<number, Takes>();
  for (const r of rows) {
    if (!typed(r)) continue;
    const res = splitPatterns(r.patterns).map(patternRegExp);
    const fit = walls.filter((w) => {
      const name = w.toLowerCase();
      return res.some((re) => re?.test(name));
    });
    const mine = fit.filter((w) => !taken.has(w));
    for (const w of mine) taken.add(w);
    takes.set(r.key, { walls: mine, above: fit.length - mine.length });
  }
  return { takes, left: walls.filter((w) => !taken.has(w)) };
}

/** Its grouping as its dialog starts it: the parts its forces are grouped into now, each with its patterns, but not
 *  the part of its own each wall none takes is (named as the wall, or "wall (wall)" where a part has its name), as a
 *  wall none takes is one anyway. */
export function rowsOf(doc: Parts): { name: string; patterns: string }[] {
  const own = (g: Parts["groups"][number]) => g.patterns.length === 1 && g.patches.length === 1
    && g.patches[0] === g.patterns[0] && (g.name === g.patterns[0] || g.name === `${g.patterns[0]} (wall)`);
  return doc.groups.filter((g) => !own(g)).map((g) => ({ name: g.name, patterns: g.patterns.join(", ") }));
}

/** What's wrong with a typed row, field by field, as the engine would answer it. */
export interface RowProblems {
  name?: string;
  patterns?: string;
}

/** Its rows' problems (only the typed ones'), whether it has no part, and whether it has more than it may. */
export function groupingProblems(rows: readonly PartRow[]): { rows: Map<number, RowProblems>; none: boolean; many: boolean } {
  const out = new Map<number, RowProblems>();
  const seen = new Set<string>();
  const counted = rows.filter(typed);
  for (const r of counted) {
    const p: RowProblems = {};
    const name = r.name.trim();
    if (!name) p.name = "Give it a name.";
    else if ([...name].length > NAME_MAX) p.name = `At most ${NAME_MAX} characters.`;
    else if ([...name].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) {
      p.name = "Plain text only: no tabs.";
    } else if (seen.has(name.toLowerCase())) p.name = `Another part is named ${name}.`;
    if (name) seen.add(name.toLowerCase());
    const patterns = splitPatterns(r.patterns);
    const bad = patterns.find((x) => !PATTERN.test(x));
    if (!patterns.length) p.patterns = "Give it a wall's name or a pattern.";
    else if (patterns.length > PATTERNS_MAX) p.patterns = `At most ${PATTERNS_MAX} walls' names or patterns.`;
    else if (bad) p.patterns = `${bad}: only letters, digits, _ . : + - and * ? [ ] ! make a wall's name or a pattern.`;
    if (p.name || p.patterns) out.set(r.key, p);
  }
  return { rows: out, none: counted.length === 0, many: counted.length > GROUPS_MAX };
}

/** The grouping to send (POST /parts/{case}/groups): its typed parts in order, each name trimmed and its patterns
 *  each once; null while something in it is wrong, or it has no part. */
export function groupingOf(rows: readonly PartRow[]): PartsGroupsBody | null {
  const check = groupingProblems(rows);
  if (check.none || check.many || check.rows.size > 0) return null;
  return { groups: rows.filter(typed).map((r) => ({ name: r.name.trim(), patterns: splitPatterns(r.patterns) })) };
}

/** Some walls' names for a line: up to `max`, then how many more. */
export function wallsText(walls: readonly string[], max = 8): string {
  return walls.length > max ? `${walls.slice(0, max).join(", ")} and ${walls.length - max} more` : walls.join(", ");
}

/** What a row takes, said under its patterns as they are typed; how to type them while it is empty. */
export function takesText(t: Takes | undefined): string {
  if (!t) return "Its walls' names, or patterns on them: * for any characters, ? for one.";
  const above = (n: number) => `${formatCount(n, "wall")} its patterns fit ${n > 1 ? "are" : "is"} taken by a part above`;
  if (!t.walls.length) return t.above ? `Takes no wall: the ${above(t.above)}.` : "Takes no wall: none's name fits.";
  return `Takes ${formatCount(t.walls.length, "wall")}: ${wallsText(t.walls)}${t.above ? `; ${above(t.above)}` : ""}.`;
}

/** The command that keeps this grouping for the case in a WSL or Linux terminal, as Save does: its JSON on the
 *  command's input (a ' in a part's name quoted for the shell); NAME and PATTERN where it isn't ready to send. */
export function groupingCommand(name: string, body: PartsGroupsBody | null): string {
  const json = JSON.stringify(body ?? { groups: [{ name: "NAME", patterns: ["PATTERN"] }] });
  return `printf '%s' '${json.replace(/'/g, "'\\''")}' | meshdoctor parts ${name} --set-groups /dev/stdin`;
}
