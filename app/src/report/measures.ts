// SPDX-License-Identifier: GPL-3.0-or-later
// checkMesh's numbers by name, for a report's table of them and for a repair's verdict, which says which of them got
// better or worse. Apart from the report's other words (summary.ts), so the verdict, which every screen can show,
// needs only these.

/** checkMesh's numbers, in the order the engine's pages show them. */
export const CHECKMESH: [string, string][] = [
  ["nWrongPyramids", "Inverted face pyramids"],
  ["nBadTets", "Bad face tets"],
  ["maxNonOrtho", "Max non-orthogonality (°)"],
  ["avgNonOrtho", "Mean non-orthogonality (°)"],
  ["nSevereNonOrtho", "Severely non-orthogonal faces"],
  ["maxSkewness", "Max skewness"],
  ["nSkew", "Highly skewed faces"],
  ["nLowWeight", "Low-weight faces"],
  ["minWeight", "Min face weight"],
  ["nSmallDeterminant", "Small-determinant cells"],
  ["minDeterminant", "Min cell determinant"],
  ["nConcaveCells", "Concave cells"],
  ["nLowVolRatio", "Low volume-ratio faces"],
  ["minVolRatio", "Min volume ratio"],
  ["failedChecks", "Failed checkMesh checks"],
];

/** A number's name ("Max non-orthogonality (°)"), or its key when it's one this app doesn't know. */
export function measureLabel(key: string): string {
  return CHECKMESH.find(([k]) => k === key)?.[1] ?? key;
}

/** The same in a sentence, without its unit: "max non-orthogonality"; a key this app doesn't know stays as it is. */
export function measureWords(key: string): string {
  const label = measureLabel(key);
  if (label === key) return key;
  const words = label.replace(/ \(°\)$/, "");
  return words.charAt(0).toLowerCase() + words.slice(1);
}

/** Words as a list in a sentence: "a", "a and b", "a, b and c". */
export function inWords(items: readonly string[]): string {
  if (items.length < 2) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
