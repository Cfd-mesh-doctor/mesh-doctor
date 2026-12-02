// SPDX-License-Identifier: GPL-3.0-or-later
// The demo's y+ (GET /yplus/{case}, API 1.30), which the recording's engine predates: each of its cases' as a yplus job
// works it out at its latest result (yplus.json, recorded with `meshdoctor yplus --json` from copies of the same cases).
// Every Ahmed body has wall functions, which need y+ from 30 to 300: on the body 79 to 96 % of its area is in range and
// the rest under it; on the ground 70 to 77 %, the rest partly under and partly over it. pitzDaily's walls are under 30
// all over: their first cells are thinner than wall functions assume.
import { EngineError } from "@/engine/errors";
import type { YPlus } from "@/engine/types";

const recording = async () => (await import("./yplus.json")).default as unknown as Record<string, YPlus>;

/** GET /yplus/{case}: a case's y+; not-found as the engine words it for a case the demo doesn't have. */
export async function demoYplus(name: string, cases: readonly string[]): Promise<YPlus> {
  const doc = (await recording())[name];
  if (!cases.includes(name)) throw new EngineError("not-found", `no case ${name} in the cases folder`, 404);
  if (!doc) throw new EngineError("not-found", `no y+ of ${name}: a yplus job works it out`, 404);
  return structuredClone(doc);
}
