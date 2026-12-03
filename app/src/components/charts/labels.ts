// SPDX-License-Identifier: GPL-3.0-or-later
// A chart's lines named at their right-hand ends (LineChart's endLabels): how wide a name is, and where each goes so
// that none runs into the next where two lines end close together.

let ctx: CanvasRenderingContext2D | null | undefined;

/** How wide `text` is, in px, at `size` px in `family` (a computed style's font-family): measured on a canvas, or about
 *  0.62 of the size a character, a little wider than most text, where there's none to measure on (in tests). */
export function textWidth(text: string, size: number, family: string): number {
  if (ctx === undefined) {
    try {
      ctx = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    } catch {
      ctx = null;
    }
  }
  const guess = text.length * size * 0.62;
  if (!ctx) return guess;
  ctx.font = `${size}px ${family}`;
  // a font the canvas can't read leaves its last one, whose size isn't this one's
  return ctx.font.startsWith(`${size}px`) ? ctx.measureText(text).width : guess;
}

/** Where to put names wanted at `want` (px down a chart, in any order) so that each is at least `gap` from the next,
 *  all from `lo` to `hi`: where some would run into each other, they're spread `gap` apart about the middle of where
 *  they're wanted, in the same order down. Returns each one's place, in `want`'s order. Where `hi` - `lo` can't hold
 *  them all, they start at `lo`. */
export function spreadLabels(want: readonly number[], gap: number, lo: number, hi: number): number[] {
  const order = want.map((_, i) => i).sort((a, b) => want[a]! - want[b]!);
  // runs of names that touch: each is placed by the middle of where its names are wanted, inside lo to hi
  const runs: { n: number; sum: number }[] = [];
  const first = (r: { n: number; sum: number }) => {
    const span = (r.n - 1) * gap;
    return Math.max(lo, Math.min(hi - span, r.sum / r.n - span / 2));
  };
  for (const i of order) {
    let r = { n: 1, sum: want[i]! };
    while (runs.length) {
      const p = runs[runs.length - 1]!;
      if (first(p) + p.n * gap <= first(r) + 1e-9) break;
      runs.pop();
      r = { n: p.n + r.n, sum: p.sum + r.sum };
    }
    runs.push(r);
  }
  const out = new Array<number>(want.length);
  let k = 0;
  for (const r of runs) {
    const top = first(r);
    for (let j = 0; j < r.n; j++) out[order[k++]!] = top + j * gap;
  }
  return out;
}
