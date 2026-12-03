// SPDX-License-Identifier: GPL-3.0-or-later
// The demo's study (GET /studies, API 1.36), a real one: ride-height, the wheel and front wing template's ground
// clearance at 20, 30, 40, 60 and 100 mm with its other settings its own (15 m/s, the wing at 6°, the tyre 5 mm into
// the road), each case made from its medium mesh (about 920,000 cells) and solved to 2,000 iterations on 6
// processes, one after another, by `meshdoctor study` (study.py) in a folder of its own. Recorded through the engine's
// own code with no folder paths (study.json): the studies as GET /studies lists them, the study as GET
// /studies/ride-height gives it (each case's forces over its judge's window, and where each force group's ClA is
// highest) and its table for a lap simulation (GET /studies/ride-height/csv). It finished a couple of hours before
// the demo is asked, after as long as it took, as the demo moves its other times to look recent. Its cases' own runs
// and results weren't recorded: their pages say so (studyCaseNote), and that your own engine has them.
import { EngineError } from "@/engine/errors";
import type { StudyDetail, StudyList } from "@/engine/types";
import { toMillis } from "@/lib/format";

/** The recorded study, and its cases in the order of its values. */
export const RECORDED_STUDY = "ride-height";
export const STUDY_CASES = [
  "ride-height-1", "ride-height-2", "ride-height-3", "ride-height-4", "ride-height-5",
] as const;

/** How long before the demo is asked its study finished, in hours. */
const FINISHED_HOURS = 2;

interface Recorded { list: StudyList; study: StudyDetail; csv: string }
const recording = async () => (await import("./study.json")).default as unknown as Recorded;

/** Is `name` one of the recorded study's cases? */
export const isStudyCase = (name: string) => (STUDY_CASES as readonly string[]).includes(name);

/** Why the demo has no run or results of one of its study's cases. */
export const studyCaseNote = (name: string) => `The demo recorded the study ${RECORDED_STUDY} itself, not its cases' `
  + `own runs and results: connect your own engine to see ${name}'s.`;

/** As the engine says it. */
const noStudy = (name: string) => new EngineError("not-found", `no study ${name}`, 404);

const TIMES = ["created", "started", "finished", "time"] as const;
type Timed = Partial<Record<(typeof TIMES)[number], string | null>>;

/** A study's answer with its times moved by `by` ms. */
function moved<T extends Timed>(doc: T, by: number): T {
  const out: Timed = structuredClone(doc);
  for (const k of TIMES) {
    const t = out[k];
    if (t) out[k] = new Date(toMillis(t) + by).toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  return out as T;
}

/** The recording, and how far to move its times for its study to have finished FINISHED_HOURS before `now`. */
async function recorded(now: number): Promise<{ rec: Recorded; by: number }> {
  const rec = await recording();
  return { rec, by: now - FINISHED_HOURS * 3600_000 - toMillis(rec.study.finished ?? rec.study.time) };
}

/** The demo's answer to GET /studies: its study. */
export async function demoStudies(now = Date.now()): Promise<StudyList> {
  const { rec, by } = await recorded(now);
  return { items: rec.list.items.map((s) => moved(s, by)) };
}

/** The demo's answer to GET /studies/{name}: its study, or none of that name, as the engine says. */
export async function demoStudy(name: string, now = Date.now()): Promise<StudyDetail> {
  if (name !== RECORDED_STUDY) throw noStudy(name);
  const { rec, by } = await recorded(now);
  return moved(rec.study, by);
}

/** The demo's answer to GET /studies/{name}/csv: its study's table, as the engine wrote it. */
export async function demoStudyTable(name: string): Promise<Blob> {
  if (name !== RECORDED_STUDY) throw noStudy(name);
  return new Blob([(await recording()).csv], { type: "text/csv" });
}
