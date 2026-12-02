// SPDX-License-Identifier: GPL-3.0-or-later
// A force coefficient's symbol (Cd, Cl, CdA, ClA) in the mono font, as a variant's name is (withVariant.tsx): the
// app's font draws a lowercase l as it draws a capital I, so in it ClA reads as "CIA" and Cl as "CI". The font's l
// with a tail (Inter's cv05) isn't in the build the app bundles, which has none of Inter's alternates; the mono
// font's l has a tail and its I has bars. Cd and CdA are in it too, so a pair reads as a pair ("CdA and ClA",
// "ClA/CdA").

import { keepUnits } from "@/lib/format";

/** The symbols, each a word of its own: not one inside a longer name (CdChart, aClA), and ClA/CdA as one. Its one
 *  group keeps a symbol in a split, at the odd places. */
const SYMBOL = /(?<![\w-])(ClA\/CdA|C[dl]A?)(?![\w-])/;

/** A symbol in the mono font (index.css's .sym), whole on its line; a page translator leaves it as it is. */
export function Sym({ text }: { text: string }) {
  return <span className="sym" translate="no">{text}</span>;
}

/** Words written as one string (the docs' text, an engine's or a check's sentence, a label) with each force
 *  coefficient's symbol in them as a Sym, and each number kept on its line with its unit (keepUnits: "0.6 GB",
 *  never "0.6" at a line's end and "GB" on the next); the words as they are when they name none. */
export function Symbols({ text }: { text: string }) {
  const kept = keepUnits(text);
  const parts = kept.split(SYMBOL);
  if (parts.length === 1) return kept;
  return <>{parts.map((part, i) => (i % 2 ? <Sym key={i} text={part} /> : part))}</>;
}
