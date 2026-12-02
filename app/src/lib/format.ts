// SPDX-License-Identifier: GPL-3.0-or-later
// Number, size, time and date formats used on every screen.

const nf = new Intl.NumberFormat("en-US");

/** Milliseconds from an engine time: ISO 8601 (jobs, UTC) or "yyyy-mm-dd hh:mm:ss" (repairs: the
 *  worker's local time, which is this computer's). Safari can't parse the second form as written. */
export function toMillis(t: string | null | undefined): number {
  if (!t) return NaN;
  return Date.parse(/^\d{4}-\d\d-\d\d \d/.test(t) ? t.replace(" ", "T") : t);
}

export function formatInt(n: number | null | undefined): string {
  return n == null || !Number.isFinite(n) ? "–" : nf.format(Math.round(n));
}

const nfAll = new Intl.NumberFormat("en-US", { maximumFractionDigits: 20 });

/** A measured value: 4 significant digits (0.00312, 71.34), whole numbers in full (1,234,567), and an
 *  exponent when very small or big (2.150e-7). The same rules as the engine's own pages. */
export function formatNumber(x: number | null | undefined, digits = 4): string {
  if (x == null || !Number.isFinite(x)) return "–";
  if (Number.isInteger(x)) return nf.format(x);
  const a = Math.abs(x);
  if (a < 1e-3 || a >= 1e6) return x.toExponential(digits - 1);
  const r = Number(x.toPrecision(digits));
  return a >= 1000 ? nfAll.format(r) : String(r);
}

/** A count with its noun, which is singular for one: "1 job", "3 jobs", "1 job kind". The plural is the noun with an
 *  s unless given. */
export function formatCount(n: number, one: string, many = `${one}s`): string {
  return `${nf.format(n)} ${n === 1 ? one : many}`;
}

const millions2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const millions1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** A mesh's size as every screen writes it: in millions, as the docs, the accuracy check and the size estimator do.
 *  478 901 cells → "0.48 M", 1 565 115 → "1.57 M", 31 100 000 → "31.1 M"; under 100 000 the whole count ("12,225").
 *  This in a column headed Cells; formatCellCount in a line or a sentence. Each unit is joined to its number by a
 *  no-break space, as in every format here, so a line never breaks between them ("0.48" at a line's end, "M" on the
 *  next). */
export function formatCells(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "–";
  if (n >= 1e5) return `${(n >= 1e7 ? millions1 : millions2).format(n / 1e6)}\u00a0M`;
  return nf.format(Math.round(n));
}

/** A mesh's size with its noun, in a line or a sentence: "0.48 M cells", "12,225 cells", "1 cell". */
export function formatCellCount(n: number): string {
  return n >= 1e5 ? `${formatCells(n)}\u00a0cells` : formatCount(Math.round(n), "cell");
}

export function formatPercent(fraction: number | null | undefined, digits = 0): string {
  if (fraction == null || !Number.isFinite(fraction)) return "–";
  return `${(Math.max(0, Math.min(1, fraction)) * 100).toFixed(digits)}\u00a0%`;
}

/** Seconds → "2 h 05 min", "4 min 12 s", "12 s". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "–";
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h) return `${h}\u00a0h ${String(m).padStart(2, "0")}\u00a0min`;
  if (m) return `${m}\u00a0min ${String(r).padStart(2, "0")}\u00a0s`;
  return `${r}\u00a0s`;
}

/** Time between two ISO times (or from one until now). */
export function elapsed(fromIso: string | null | undefined, toIso?: string | null, now = Date.now()): number | null {
  if (!fromIso) return null;
  const a = toMillis(fromIso);
  const b = toIso ? toMillis(toIso) : now;
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, (b - a) / 1000) : null;
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** ISO time → "3 min ago", "yesterday", or a date for anything older than a week. */
export function formatRelative(iso: string | null | undefined, now = Date.now()): string {
  const t = toMillis(iso);
  if (!Number.isFinite(t)) return "–";
  const d = (t - now) / 1000;
  const a = Math.abs(d);
  if (a < 45) return "just now";
  if (a < 3600) return rtf.format(Math.round(d / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(d / 3600), "hour");
  if (a < 7 * 86400) return rtf.format(Math.round(d / 86400), "day");
  return formatDate(iso);
}

export function formatDate(iso: string | null | undefined): string {
  const t = toMillis(iso);
  return Number.isFinite(t)
    ? new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
    : "–";
}

export function formatDateTime(iso: string | null | undefined): string {
  const t = toMillis(iso);
  return Number.isFinite(t)
    ? new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : "–";
}

/** A unit the engine writes after a number and a plain space: % or ‰, degrees, a length, an area or a volume (mm,
 *  m², m³, or as it writes them in plain text, m2 and m3), a speed's, a rate's or a density's first part (m/s, rad/s,
 *  kg/m3), a time (µs to h), a force, a pressure, a temperature, a size in bytes, a frequency, revolutions, model
 *  lengths (L) or millions (M); a whole word only, so "3 mm" but not "3 models". The browser tests' sweep of every
 *  page looks for the same (a11y.spec.ts). */
export const UNIT_AFTER =/(\d) (%|‰|°C?|[kcmµ]?m[²³23]?|kg|ms|µs|min|s|h|[kM]?N|k?Pa|K|[kKMGT]i?B|k?Hz|rad|rpm|L|M)(?![\p{L}\d])/gu;

/** The engine's own sentences as the app shows them (its warnings, notes and messages, which it writes with plain
 *  spaces): each number kept with the % sign or unit after it by a no-break space, as every format here keeps its
 *  own, so a narrow screen doesn't break "100 %" in two. Symbols (Sym.tsx) keeps them in every string it shows: the
 *  docs' text, a sentence with code in it, a label. */
export function keepUnits(text: string): string {
  return text.replace(UNIT_AFTER, "$1\u00a0$2");
}
