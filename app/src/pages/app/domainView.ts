// SPDX-License-Identifier: GPL-3.0-or-later
// Is the box big enough? A case's domain against its model (GET /domain/{case}, API 1.34), in the words its card shows
// (DomainCheck.tsx): each measure against its usual limit with its state (the blockage, and the room ahead, behind,
// beside and above in model lengths), the ground under the model against the air and each wheel's tread against the
// road, each a warning where the engine's own plain warnings say it falls short; the card's badge, its line and what
// the check read.
import type { Domain, DomainWheel } from "@/engine/types";
import { formatCount, formatNumber } from "@/lib/format";
import { inWords } from "@/report/measures";
import type { Shown } from "./wallsView";

const NB = "\u00a0";
/** A model under this many model lengths above the floor feels the ground (the engine's NEAR): only then does a still
 *  ground, or one that doesn't move with the air, fall short. */
export const NEAR = 0.5;

/** Whether an engine of this API version checks a case's domain (1.34 on), as GET / says it. */
export function checksDomain(apiVersion: string | null | undefined): boolean {
  const m = /^(\d+)\.(\d+)/.exec(apiVersion ?? "");
  return m != null && (Number(m[1]) > 1 || (Number(m[1]) === 1 && Number(m[2]) >= 34));
}

/** One row of the check: what it measures, this case's value, the usual limit and its state. */
export interface DomainRow { key: string; what: string; value: string; usual: string; state: Shown }

/** Each row's state: a warning where the engine warns of it. */
export const ROW_STATES = {
  within: { label: "Within", tone: "success" },
  over: { label: "Over", tone: "warning" },
  enough: { label: "Enough", tone: "success" },
  short: { label: "Short", tone: "warning" },
  spans: { label: "Spans the width", tone: "neutral" },
  withAir: { label: "With the air", tone: "success" },
  notWithAirNear: { label: "Not with the air", tone: "warning" },
  notWithAir: { label: "Not with the air", tone: "neutral" },
  stillNear: { label: "Still", tone: "warning" },
  still: { label: "Still", tone: "neutral" },
  slip: { label: "Slips", tone: "neutral" },
  turns: { label: "Turns", tone: "neutral" },
  withRoad: { label: "With the road", tone: "success" },
  notWithRoad: { label: "Not with the road", tone: "warning" },
  unknown: { label: "Can't tell", tone: "neutral" },
} satisfies Record<string, Shown>;

const ROOM = [["ahead", "Room ahead"], ["behind", "Room behind"], ["beside", "Room beside"], ["above", "Room above"]] as const;

/** Where the domain's box was read, the air's way and which way is up, in words. */
const BOX_FROM: Record<NonNullable<Domain["domain"]>["from"], string> = {
  checkMesh: "the mesh's, from log.checkMesh",
  blockMeshDict: "the one system/blockMeshDict makes",
  blockMesh: "log.blockMesh's",
  snappyHexMesh: "log.snappyHexMesh's",
};
const FLOW_FROM: Record<Domain["flow"]["from"], string> = {
  "0/U": "from 0/U",
  "config flow_axis": "from the config's flow_axis",
  "default +x": "by default",
};
const UP_FROM: Record<NonNullable<Domain["up"]>["from"], string> = {
  "config up_axis": "from the config's up_axis",
  ground: "from the side its ground patch is on",
  "forceCoeffs liftDir": "from forceCoeffs' liftDir",
  default: "by default",
};

const speed = (v: number) => `${formatNumber(v, 3)}${NB}m/s`;
const axisText = (a: { axis: string; sign: number }) => `${a.sign < 0 ? "−" : "+"}${a.axis}`;
/** A list in words, its first few and how many more past them. */
const listed = (items: readonly string[], most = 4) =>
  items.length <= most ? inWords(items) : `${items.slice(0, most - 1).join(", ")} and ${items.length - most + 1} more`;

/** A length in metres, in mm under a metre. */
export function lengthText(m: number): string {
  return m < 1 ? `${formatNumber(m * 1000, 3)}${NB}mm` : `${formatNumber(m, 4)}${NB}m`;
}

/** Whether the model is near enough the floor to feel it: under NEAR model lengths above it. */
export function nearGround(doc: Domain): boolean {
  const c = doc.room?.clearance;
  return c != null && doc.model != null && c < NEAR * doc.model.length;
}

function motionValue(motion: "still" | "moving" | "slip" | null, v: number | null): string {
  if (motion === "still") return "Still";
  if (motion === "slip") return "Slips";
  return v != null ? speed(v) : "–";
}

function groundState(doc: Domain, g: NonNullable<Domain["ground"]>): Shown {
  if (g.withAir === true) return ROW_STATES.withAir;
  const near = nearGround(doc);
  if (g.motion === "still") return near ? ROW_STATES.stillNear : ROW_STATES.still;
  if (g.motion === "moving" && g.withAir === false) return near ? ROW_STATES.notWithAirNear : ROW_STATES.notWithAir;
  return g.motion === "slip" ? ROW_STATES.slip : ROW_STATES.unknown;
}

function wheelValue(w: DomainWheel): string {
  if (w.tread != null) return speed(w.tread);
  if (w.motion === "moving" && w.omega != null) return `${formatNumber(w.omega, 3)}${NB}rad/s`;
  return motionValue(w.motion, null);
}

function wheelState(doc: Domain, w: DomainWheel): Shown {
  if (w.withRoad === true) return ROW_STATES.withRoad;
  if (w.withRoad === false) return ROW_STATES.notWithRoad;
  if (w.motion === "still") {
    return doc.ground?.motion === "moving" && nearGround(doc) ? ROW_STATES.stillNear : ROW_STATES.still;
  }
  if (w.motion === "moving") return ROW_STATES.turns;
  return w.motion === "slip" ? ROW_STATES.slip : ROW_STATES.unknown;
}

/** The check's rows, as its table has them: the blockage and the room around the model against the usual limits (a
 *  half model's room beside is to the side it doesn't touch, as the one it touches is its symmetry plane), then the
 *  ground under it and each wheel. None for a case the engine couldn't check (2D, no domain or no model). */
export function domainRows(doc: Domain): DomainRow[] {
  const { limits, room, ground } = doc;
  const rows: DomainRow[] = [];
  if (doc.blockage != null) {
    rows.push({
      key: "blockage", what: "Blockage", value: `${formatNumber(doc.blockage, 3)}${NB}%`,
      usual: `${formatNumber(limits.blockage)}${NB}% or less`,
      state: doc.blockage > limits.blockage ? ROW_STATES.over : ROW_STATES.within,
    });
  }
  if (room) {
    for (const [key, what] of ROOM) {
      const v = room[key];
      rows.push({
        key, what, value: v == null ? "–" : `${formatNumber(v, 3)}${NB}L`,
        usual: `${formatNumber(limits[key])}${NB}L or more`,
        state: v == null ? (key === "beside" ? ROW_STATES.spans : ROW_STATES.unknown)
          : v < limits[key] ? ROW_STATES.short : ROW_STATES.enough,
      });
    }
  }
  if (ground) {
    rows.push({
      key: "ground", what: /^ground$/i.test(ground.patch) ? "Ground" : `Ground, ${ground.patch}`,
      value: motionValue(ground.motion, ground.speed), usual: "Moving with the air", state: groundState(doc, ground),
    });
  }
  // each wheel by its patch's name, which says it is one (wheel, tyre, tire or rim)
  for (const w of doc.wheels) {
    rows.push({
      key: `wheel ${w.patch}`, what: w.patch, value: wheelValue(w), usual: "Its tread with the road",
      state: wheelState(doc, w),
    });
  }
  return rows;
}

/** The card's badge: whether any measure is outside the usual limits (its table says which), or that the case couldn't
 *  be checked; short, as it shares its line with the title, which doesn't wrap, on a phone at large text too. */
export function domainBadge(doc: Domain): Shown {
  if (!doc.domain || !doc.model) return { label: "Not checked", tone: "neutral" };
  const out = doc.warnings.length > 0 || domainRows(doc).some((r) => r.state.tone === "warning");
  return out ? { label: "Outside limits", tone: "warning" } : { label: "Within limits", tone: "success" };
}

/** The line under its title: the model's length L (the unit its room is in), its frontal area (a half model's half)
 *  and its clearance. */
export function domainLine(doc: Domain): string | null {
  const m = doc.model;
  if (!m || !doc.domain) return null;
  const c = doc.room?.clearance;
  return [
    `Model length L${NB}=${NB}${lengthText(m.length)}`,
    m.frontalArea != null && `frontal area ${formatNumber(m.frontalArea, 3)}${NB}m²${doc.half ? ", its half" : ""}`,
    c != null && (c > 0 ? `clearance ${lengthText(c)}` : "on the ground"),
  ].filter(Boolean).join(" · ");
}

/** What the check read: the model, the domain's box, the air's way and speed, and which way is up; none for a case it
 *  read neither a domain nor a model of. */
export function sourceLine(doc: Domain): string | null {
  const { model: m, domain, flow, up } = doc;
  if (!m && !domain) return null;
  return [
    m && `The model: ${m.from === "surfaces"
      ? listed(m.surfaces.map((s) => `${s.name} (${s.file}, ${formatCount(s.triangles, "triangle")})`))
      : `the walls ${listed(m.walls)}, as checkMesh lists them`}.`,
    domain && `The box: ${BOX_FROM[domain.from]}.`,
    `The air: along ${axisText(flow)}${flow.speed != null ? ` at ${speed(flow.speed)}` : ""}, ${FLOW_FROM[flow.from]}.`,
    up && `Up: ${axisText(up)}, ${UP_FROM[up.from]}.`,
  ].filter(Boolean).join(" ");
}
