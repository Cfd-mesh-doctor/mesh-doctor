// SPDX-License-Identifier: GPL-3.0-or-later
// The Glossary page says what each word means: it must say exactly what the doc says, and every word a screen links
// to must be one of its entries.
import { describe, expect, it } from "vitest";
import { TERMS, termHref } from "@/lib/glossary";
import { docNames, markdownSections, readDoc } from "@/test/markdown";
import { GLOSSARY, INTRO } from "./terms";

const DOC = readDoc("glossary.md");

describe("the Glossary page's text", () => {
  it("is docs/glossary.md: its opening paragraph, then each word's paragraphs", () => {
    const opening = (DOC.split(/\r?\n## /)[0] ?? "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("# "));
    expect(INTRO).toBe(opening.join(" "));
    expect(markdownSections(DOC)).toEqual(GLOSSARY);
  });

  it("explains the words a newcomer meets first, each in a paragraph or two", () => {
    expect(GLOSSARY.map((s) => s.title)).toEqual([
      "Mesh and cells", "checkMesh", "Non-orthogonality", "Skewness", "Volume ratio", "Residuals",
      "Steady and transient runs", "The judge's verdict", "Plateau / oscillation", "DDES and URANS", "Courant number",
      "Averaging window",
    ]);
    for (const s of GLOSSARY) expect(s.blocks.length, s.title).toBeLessThanOrEqual(2);
  });

  it("links only to docs the repository has", () => {
    const targets = [...JSON.stringify(GLOSSARY).matchAll(/\]\(([^)#\s]+)/g)].map((m) => m[1]);
    expect(targets).toEqual(["how-it-works.md"]);
    for (const target of targets) expect(docNames()).toContain(target);
  });
});

describe("the words the app's screens link to", () => {
  it("are each an entry of the glossary, at its section's anchor", () => {
    const ids = GLOSSARY.map((s) => s.id);
    for (const [name, id] of Object.entries(TERMS)) expect(ids, name).toContain(id);
    expect(termHref("courant")).toBe("/glossary#courant-number");
    expect(termHref("plateau")).toBe("/glossary#plateau--oscillation"); // GitHub's anchor for "Plateau / oscillation"
  });
});
