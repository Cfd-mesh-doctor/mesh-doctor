// SPDX-License-Identifier: GPL-3.0-or-later
// A case's own page (CasePage.tsx): its address, and what the engine's lists say of it: its repair runs, and the cases
// Mesh Doctor made from it (copies of it, and transient runs of its solve).
import type { CaseList, RepairSummary } from "@/engine/types";
import { caseName } from "@/engine/verdict";

/** A case's own page, under /app or /demo. */
export const casePath = (name: string) => `/cases/${encodeURIComponent(name)}`;

/** Where a link to a case's axles leads, on its own page: its aero balance part. */
export const AXLES_ID = "axles";
/** Where a case's page has its wall layers (WallsPart), its wall y+ (WallYplus), its forces per part (PartsForces)
 *  and its domain size (DomainCheck). */
export const WALLS_ID = "walls";
export const YPLUS_ID = "yplus";
export const PARTS_ID = "parts";
export const DOMAIN_ID = "domain";

/** Its repair runs, the latest finished first and the unfinished last, as the Cases screen takes its latest. */
export function caseRepairs(repairs: readonly RepairSummary[] | undefined, name: string): RepairSummary[] {
  return (repairs ?? []).filter((r) => caseName(r.source) === name)
    .sort((a, b) => (b.finished ?? "").localeCompare(a.finished ?? ""));
}

/** The cases Mesh Doctor made from it, by name: copies of it (a solve of a case you made solves a copy), and
 *  transient runs of its solve. */
export function madeFromCase(made: CaseList["made"], name: string): { copies: string[]; transient: string[] } {
  const all = Object.entries(made ?? {});
  const of = (key: "copyOf" | "transientOf") => all.filter(([, m]) => m[key] === name).map(([n]) => n).sort();
  return { copies: of("copyOf"), transient: of("transientOf") };
}
