// SPDX-License-Identifier: GPL-3.0-or-later
// A case's forces per part (GET /parts/{case}, API 1.33) as its newest parts job worked them out, for its own page's
// Forces per part and its results page's (PartsForces): both ask with the same key.
import { useEngineInfo, useJobs, useParts } from "@/engine/hooks";
import { partsJobOf } from "./partsView";

/** Whether the engine can work out forces per part (it lists the parts job kind), the newest parts job of case
 *  `name`, and its forces per part, asked for once the engine can and again as that job moves on. */
export function useCaseParts(name: string) {
  const info = useEngineInfo();
  const jobs = useJobs();
  const can = info.data?.jobKinds?.includes("parts") ?? false;
  const job = partsJobOf(jobs.data?.items, name);
  const q = useParts(name, can, job ? `${job.id}:${job.state}` : null);
  return { info, can, job, q };
}
