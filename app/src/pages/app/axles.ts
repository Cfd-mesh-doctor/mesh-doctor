// SPDX-License-Identifier: GPL-3.0-or-later
// A case's axles as its own page sets them (POST /cases/{case}/axles, API 1.28): the front axle's coordinate along the
// flow axis, where its front tyres touch the ground; the wheelbase; and the ground's coordinate along the up axis, in
// metres in the case's own axes. What is typed is checked as the engine checks it (balance.check), so the form says
// what's wrong before it asks; and the rear axle is a wheelbase downstream of the front, the way the flow runs.
import type { AxlesBody } from "@/engine/types";
import { formatNumber } from "@/lib/format";

/** The farthest coordinate the engine takes (balance.LIMIT), and the longest wheelbase (balance.WHEELBASE_MAX), in m. */
export const LIMIT = 1000;
export const WHEELBASE_MAX = 100;

/** The axles' fields as typed. */
export interface AxlesText {
  front: string;
  wheelbase: string;
  ground: string;
}

export type AxlesKey = keyof AxlesText;

/** A number of metres as typed: "-1.044", "0.5", "1e-3"; null for anything else (an empty field too). */
export function metres(s: string): number | null {
  const t = s.trim().replace(/\u2212/g, "-");            // a minus sign copied from the page
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
}

/** What is wrong with each field typed, as the engine would say it; none where it is right. */
export function axlesProblems(t: AxlesText): Partial<Record<AxlesKey, string>> {
  const out: Partial<Record<AxlesKey, string>> = {};
  const front = metres(t.front), wheelbase = metres(t.wheelbase), ground = t.ground.trim() === "" ? 0 : metres(t.ground);
  if (t.front.trim() === "") out.front = "Give the front axle's place along the flow axis, in m.";
  else if (front == null) out.front = "The front axle is a number of metres.";
  else if (Math.abs(front) > LIMIT) out.front = `The front axle is within ${formatNumber(LIMIT)}\u00a0m of the origin.`;
  if (t.wheelbase.trim() === "") out.wheelbase = "Give the wheelbase, the distance between the axles, in m.";
  else if (wheelbase == null) out.wheelbase = "The wheelbase is a number of metres.";
  else if (!(wheelbase > 0 && wheelbase <= WHEELBASE_MAX)) {
    out.wheelbase = `The wheelbase is more than 0\u00a0m and at most ${formatNumber(WHEELBASE_MAX)}\u00a0m.`;
  }
  if (ground == null) out.ground = "The ground is a number of metres, or empty for 0.";
  else if (Math.abs(ground) > LIMIT) out.ground = `The ground is within ${formatNumber(LIMIT)}\u00a0m of the origin.`;
  return out;
}

/** The axles typed, as the engine takes them, or null while a field is wrong. */
export function axlesOf(t: AxlesText): AxlesBody | null {
  if (Object.keys(axlesProblems(t)).length) return null;
  return { front: metres(t.front)!, wheelbase: metres(t.wheelbase)!, ground: t.ground.trim() === "" ? 0 : metres(t.ground)! };
}

/** A case's axles as its fields start: what is set, or nothing (the ground empty, for 0). */
export function axlesText(a: { front: number; wheelbase: number; ground: number } | null | undefined): AxlesText {
  return a ? { front: String(a.front), wheelbase: String(a.wheelbase), ground: a.ground === 0 ? "" : String(a.ground) }
    : { front: "", wheelbase: "", ground: "" };
}

/** A case's axes as its results give them ("-x", "z"): the flow axis's letter and which way the flow runs along it,
 *  and the up axis's letter; null where they aren't known (no results yet). */
export interface Axes {
  flow: string;
  sign: 1 | -1;
  up: string;
}

export function axesOf(a: { flow?: string | null; up?: string | null } | null | undefined): Axes | null {
  const m = /^([+-]?)([xyz])$/.exec(a?.flow ?? "");
  const up = /^[+-]?([xyz])$/.exec(a?.up ?? "");
  return m && up ? { flow: m[2]!, sign: m[1] === "-" ? -1 : 1, up: up[1]! } : null;
}

/** The rear axle's coordinate: a wheelbase downstream of the front, the way the flow runs. */
export const rearOf = (front: number, wheelbase: number, axes: Axes) => front + axes.sign * wheelbase;

/** A coordinate as the page writes it: "−1.044", with a minus sign. */
export const coord = (x: number) => formatNumber(x).replace(/^-/, "\u2212");

/** A coordinate in m as the page writes it: "−1.044 m". */
export const coordText = (x: number) => `${coord(x)}\u00a0m`;

/** The command that sets them in a terminal. */
export function axlesCommand(name: string, a: AxlesBody | null): string {
  const n = (x: number | undefined, s: string) => (x == null ? s : String(x));
  return `meshdoctor axles ${name} --front ${n(a?.front, "X")} --wheelbase ${n(a?.wheelbase, "W")}`
    + (a?.ground ? ` --ground ${a.ground}` : "");
}
