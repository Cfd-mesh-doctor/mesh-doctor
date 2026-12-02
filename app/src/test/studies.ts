// SPDX-License-Identifier: GPL-3.0-or-later
// A study as the engine gives it (GET /studies/{name}, API 1.36), for the tests of the Studies screens.
import type { StudyDetail } from "@/engine/types";

/** A case's forces: the whole model's ClA and CdA, and the wing's ClA. */
const forces = (cla: number, cda: number, wing: number) => ({
  Uinf: 15, rho: 1.225, q: 137.8, vertical: "downforce" as const, window: { from: 1500, to: 2000 }, verdict: "converged",
  groups: [
    { name: "total", total: true, ClA: { mean: cla, noise: 0.0004 }, CdA: { mean: cda, noise: 0.0002 }, drag: null, vertical: null, LD: null },
    { name: "wing", total: false, ClA: { mean: wing, noise: null }, CdA: null, drag: null, vertical: null, LD: null },
  ],
  front: { mean: 41.2, noise: 0.3 }, warnings: [],
});

/** Study rh: ground clearance 30, 40, 50, 60 and 80 mm, three solved, the fourth stopped part way, the last waiting. */
export function studyDoc(over: Partial<StudyDetail> = {}): StudyDetail {
  const point = (k: number, value: number, state: StudyDetail["points"][number]["state"], f: ReturnType<typeof forces> | null) =>
    ({ value, case: `rh-${k}`, state, iteration: state === "done" ? 2000 : state === "stopped" ? 812 : null, error: null,
       forces: f, why: null });
  return {
    name: "rh", template: "wheel-wing", size: "medium", setting: "clearance", label: "Ground clearance", unit: "mm",
    values: [30, 40, 50, 60, 80], settings: { speed: 20, aoa: 6, sink: 5 }, to: 2000, np: 4,
    created: "2026-12-02T10:00:00Z", started: "2026-12-02T10:00:05Z", finished: "2026-12-02T13:00:00Z",
    state: "stopped", step: "rh-4 (4 of 5): stopped", fraction: 0.7, time: "2026-12-02T13:00:00Z", error: null,
    points: [
      point(1, 30, "done", forces(0.03, 0.015, 0.02)),
      point(2, 40, "done", forces(0.0334, 0.0152, 0.022)),
      point(3, 50, "done", forces(0.0341, 0.0155, 0.021)),
      point(4, 60, "stopped", null),
      point(5, 80, "waiting", null),
    ],
    peaks: [
      { group: "total", value: 50, ClA: { mean: 0.0341, noise: 0.0004 }, edge: true, clear: null },
      { group: "wing", value: 40, ClA: { mean: 0.022, noise: null }, edge: false, clear: null },
    ],
    links: {},
    ...over,
  } as StudyDetail;
}
