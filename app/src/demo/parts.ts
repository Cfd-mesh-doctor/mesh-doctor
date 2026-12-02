// SPDX-License-Identifier: GPL-3.0-or-later
// The demo's forces per part (GET /parts/{case}, API 1.33), which the recording's engine predates: each of its cases'
// as a parts job works them out at its latest result (parts.json, recorded with `meshdoctor parts --json` from copies
// of the same cases). Each Ahmed body is one wall, so one part with all of its drag and lift; its run's own total at
// iteration 2000 agrees with the sum to under 0.001 %, and the ground, which its force groups leave out, is listed
// apart. pitzDaily has no force function object, so its model is its two walls: the upper one pushes up, the lower
// one down, each by ten times their small sum, so their shares of the lift are about +1,090 % and −990 %.
import { EngineError } from "@/engine/errors";
import type { Parts } from "@/engine/types";

const recording = async () => (await import("./parts.json")).default as unknown as Record<string, Parts>;

/** GET /parts/{case}: a case's forces per part; not-found as the engine words it for a case the demo doesn't have. */
export async function demoParts(name: string, cases: readonly string[]): Promise<Parts> {
  const doc = (await recording())[name];
  if (!cases.includes(name)) throw new EngineError("not-found", `no case ${name} in the cases folder`, 404);
  if (!doc) throw new EngineError("not-found", `no forces per part of ${name}: a parts job works them out`, 404);
  return structuredClone(doc);
}
