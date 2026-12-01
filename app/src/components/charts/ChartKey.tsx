// SPDX-License-Identifier: GPL-3.0-or-later
// A chart's key, and a force group's swatch: each kind of mark a chart draws as a short sample of it, in its colour,
// with what it is. The samples are the charts' own marks (palette.ts's MARK): a line, a comparison's second run
// dashed, a swinging force's values thin and light, and a mean over the window dotted over its band.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { MARK, type Hue } from "./palette";

/** How a mark is drawn: a line, a dashed one, a force's values (thin and light), or a mean over the window. */
export type KeyKind = "line" | "dashed" | "faint" | "level";

/** A sample of a mark, 22 px wide, in a colour's stroke (and fill, for a mean's band) classes. */
export function MarkSample({ kind = "line", stroke, fill }: { kind?: KeyKind; stroke: string; fill?: string }) {
  return (
    <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden className="shrink-0">
      {kind === "level" && fill && <rect x="0" y="2" width="22" height="6" className={fill} fillOpacity={MARK.bandOpacity} />}
      {kind === "faint" ? (
        <polyline points="1,8 4,2 7,8 10,2 13,8 16,2 19,8 21,4" fill="none" className={stroke}
          strokeWidth={MARK.faintWidth} strokeOpacity={MARK.faintOpacity} strokeLinejoin="round" />
      ) : kind === "level" ? (
        <line x1="2" x2="20" y1="5" y2="5" className={stroke} strokeWidth={MARK.levelWidth} strokeLinecap="round"
          strokeDasharray={MARK.levelDash} />
      ) : (
        <line x1="0" x2="22" y1="5" y2="5" className={stroke} strokeWidth={MARK.width}
          strokeDasharray={kind === "dashed" ? MARK.dash : undefined} />
      )}
    </svg>
  );
}

/** One of a key's marks, with what it is. */
export function KeyItem({ kind, stroke, fill, children }: {
  kind?: KeyKind; stroke: string; fill?: string; children: ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-center gap-1.5">
      <MarkSample kind={kind} stroke={stroke} fill={fill} />
      <span className="wrap-anywhere">{children}</span>
    </li>
  );
}

/** A chart's key, its marks in a row; `label` names it for screen readers. */
export function ChartKey({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}>
      {children}
    </ul>
  );
}

/** A force group's colour, a dot by its name. */
export function GroupSwatch({ hue, className }: { hue: Hue; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-full", hue.swatch, className)} />;
}
