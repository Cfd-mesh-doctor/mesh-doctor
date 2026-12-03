// SPDX-License-Identifier: GPL-3.0-or-later
// The demo's wall layers (GET /walls/{case}, API 1.29), which the recording's engine predates: each of its cases' as
// the engine reads them, from the table at the end of its log.snappyHexMesh and from its snappyHexMeshDict (walls.json,
// recorded with `meshdoctor walls --json` from the same cases, with no folder paths). On every Ahmed body the layers
// grew as asked: all 3 on the ground and about 4.8 of the 5 on the body, at 83 to 99 % of the thickness asked for.
// Recorded again at API 1.32, each wall's first layer and its y+ estimated before a run: on the body 0.69 to 0.93 mm,
// a y+ of about 72 to 98 from a flat plate as long as its lRef at 40 m/s, in the 30 to 300 its wall functions need
// (its runs' own were 43 to 59 on average, 73 to 102 at the 95th percentile); the ground moves with the air, so it
// has none. pitzDaily's mesh is blockMesh's alone, so it has none to show. A case with a run (runs.ts) was meshed just before
// its run started, as the coarse one's log says; the others when the recording's times put them, moved as the coarse
// run's times are. The demo's study's cases have theirs as recorded from the study's own folder (studyCases.ts).
import { EngineError } from "@/engine/errors";
import type { Walls } from "@/engine/types";
import { toMillis } from "@/lib/format";
import { demoRuns } from "./runs";
import { isStudyCase, studyWalls } from "./studyCases";

const recording = async () => (await import("./walls.json")).default as unknown as Record<string, Walls>;
const recordedRuns = async () => (await import("./runs.json")).default.items as { name: string; started: string | null }[];

/** How long before its run started a case with a run was meshed: the coarse one's log was written 6 s before. */
export const MESHED_BEFORE_RUN_MS = 6_000;
/** The run whose times move the others' meshes. */
const COARSE = "ahmed-25-coarse";

const utc = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** GET /walls/{case}: a case's wall layers, with when its log was written moved as the demo's runs are; not-found as the
 *  engine words it for a case the demo doesn't have. */
export async function demoWalls(name: string, cases: readonly string[], now = Date.now()): Promise<Walls> {
  if (isStudyCase(name) && cases.includes(name)) return studyWalls(name, now);
  const doc = (await recording())[name];
  if (!doc || !cases.includes(name)) throw new EngineError("not-found", `no case ${name} in the cases folder`, 404);
  const out = structuredClone(doc);
  if (out.updated) {
    const runs = (await demoRuns(now)).items;
    const own = runs.find((r) => r.name === name)?.started;
    const moved = runs.find((r) => r.name === COARSE)?.started;
    const recorded = (await recordedRuns()).find((r) => r.name === COARSE)?.started;
    if (own) out.updated = utc(toMillis(own) - MESHED_BEFORE_RUN_MS);
    else if (moved && recorded) out.updated = utc(toMillis(out.updated) + toMillis(moved) - toMillis(recorded));
  }
  return out;
}
