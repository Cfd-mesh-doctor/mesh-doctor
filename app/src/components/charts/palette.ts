// SPDX-License-Identifier: GPL-3.0-or-later
// The charts' colours, one system for every screen: each force group has a hue of its own, the total group's the
// first and the others' in the order of their names, so a group's lines, swatches and table rows match on a case's
// results, its run and a comparison. The five hues (index.css's --chart-1 to --chart-5, a set for each theme) are
// told apart next to each other in that order by colour-blind eyes too (OKLab distance x100 of 8 or more in protan,
// deutan and tritan simulations, light and dark); past them the rest are grey. A group's name is always printed by
// its colour, so no colour stands alone. The neutral is the second run on a comparison, drawn dashed.

/** A colour's classes: its line's, its fill's (a band) and a swatch's. */
export interface Hue {
  stroke: string;
  fill: string;
  swatch: string;
}

export const HUES: readonly Hue[] = [
  { stroke: "stroke-chart-1", fill: "fill-chart-1", swatch: "bg-chart-1" },
  { stroke: "stroke-chart-2", fill: "fill-chart-2", swatch: "bg-chart-2" },
  { stroke: "stroke-chart-3", fill: "fill-chart-3", swatch: "bg-chart-3" },
  { stroke: "stroke-chart-4", fill: "fill-chart-4", swatch: "bg-chart-4" },
  { stroke: "stroke-chart-5", fill: "fill-chart-5", swatch: "bg-chart-5" },
];

/** The groups past the five hues. */
export const GREY: Hue = { stroke: "stroke-muted-foreground", fill: "fill-muted-foreground", swatch: "bg-muted-foreground" };

/** The second run on a comparison, drawn dashed: the page's own ink. */
export const NEUTRAL: Hue = { stroke: "stroke-foreground", fill: "fill-foreground", swatch: "bg-foreground" };

/** Each of a case's force groups' hue, by name: the total group's the first, then the others' in the order of their
 *  names. Every screen asks with all of a case's groups, so each group keeps its hue on each. */
export function groupHues(groups: readonly { name: string; total?: boolean }[]): Map<string, Hue> {
  const names = [...new Set(groups.map((g) => g.name))];
  const total = groups.find((g) => g.total)?.name;
  const rest = names.filter((n) => n !== total).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return new Map((total == null ? rest : [total, ...rest]).map((n, i) => [n, HUES[i] ?? GREY]));
}

/** A group's hue in `hues`, or the first where it isn't there (a case whose groups weren't given). */
export function hueOf(hues: Map<string, Hue>, name: string | null | undefined): Hue {
  return (name != null ? hues.get(name) : undefined) ?? HUES[0]!;
}

/** How every chart draws its marks: lines 2 px wide, a comparison's second run dashed, a swinging force's values
 *  thin and light under their running mean, and a mean over the window as a row of dots, each ringed in the
 *  surface's colour so it shows on a running mean of its own colour, over a light band of ± its uncertainty. */
export const MARK = {
  width: 2,
  dash: "5 4",
  faintWidth: 1,
  faintOpacity: 0.35,
  levelWidth: 3,
  levelRing: 6,
  levelDash: "0 9",
  bandOpacity: 0.2,
} as const;
