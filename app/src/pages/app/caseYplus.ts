// SPDX-License-Identifier: GPL-3.0-or-later
// A case's wall y+ (GET /yplus/{case}, API 1.30) as its newest yplus job worked it out, for its own page's Wall y+
// (WallYplus) and its results page, which says the walls out of range with its warnings: both ask with the same key.
import { useEngineInfo, useJobs, useYplus } from "@/engine/hooks";
import { yplusJobOf } from "./yplusView";

/** Whether the engine can work out y+ (it lists the yplus job kind), the newest yplus job of case `name`, and its
 *  y+, asked for once the engine can and again as that job moves on. */
export function useCaseYplus(name: string) {
  const info = useEngineInfo();
  const jobs = useJobs();
  const can = info.data?.jobKinds?.includes("yplus") ?? false;
  const job = yplusJobOf(jobs.data?.items, name);
  const q = useYplus(name, can, job ? `${job.id}:${job.state}` : null);
  return { info, can, job, q };
}
