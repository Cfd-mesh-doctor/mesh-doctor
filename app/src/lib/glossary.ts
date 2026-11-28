// SPDX-License-Identifier: GPL-3.0-or-later
// The glossary's words a screen links to (components/shared/Term.tsx), each the anchor of its section in
// docs/glossary.md, as GitHub and the site's Glossary page give its heading. terms.test.ts checks each is one.

export const TERMS = {
  checkMesh: "checkmesh",
  nonOrtho: "non-orthogonality",
  skewness: "skewness",
  volumeRatio: "volume-ratio",
  residuals: "residuals",
  judge: "the-judges-verdict",
  plateau: "plateau--oscillation",
  models: "ddes-and-urans",
  courant: "courant-number",
} as const;

export type TermName = keyof typeof TERMS;

/** Where a word's entry is: the Glossary page at its section. */
export const termHref = (name: TermName) => `/glossary#${TERMS[name]}`;
