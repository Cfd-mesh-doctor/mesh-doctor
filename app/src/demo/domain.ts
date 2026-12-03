// SPDX-License-Identifier: GPL-3.0-or-later
// The demo's domain checks (GET /domain/{case}, API 1.34), which the recording's engine predates: each of its cases' as
// the engine reads them (domain.json, recorded with `meshdoctor domain --json` from the same cases, with no folder
// paths). Every Ahmed body is the validation's half model in the same box: 2.49 % blockage, over the usual 1.5 %, with
// 3.83 model lengths ahead, 7.62 behind, 1.25 beside and 1.11 above, and the ground moving with the air at 40 m/s.
// pitzDaily is 2D, which isn't checked. The demo's study's cases have theirs as recorded from the study's own folder
// (studyCases.ts): the Wheel and front wing template's own small box, 2.94 % blockage.
import { EngineError } from "@/engine/errors";
import type { Domain } from "@/engine/types";
import { isStudyCase, studyDomain } from "./studyCases";

const recording = async () => (await import("./domain.json")).default as unknown as Record<string, Domain>;

/** GET /domain/{case}: a case's domain check as recorded; not-found as the engine words it for a case the demo doesn't
 *  have. */
export async function demoDomain(name: string, cases: readonly string[]): Promise<Domain> {
  if (isStudyCase(name) && cases.includes(name)) return studyDomain(name);
  const doc = (await recording())[name];
  if (!doc || !cases.includes(name)) throw new EngineError("not-found", `no case ${name} in the cases folder`, 404);
  return structuredClone(doc);
}
