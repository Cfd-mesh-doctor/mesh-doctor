// SPDX-License-Identifier: GPL-3.0-or-later
// A word the glossary explains (docs/glossary.md, the site's Glossary page), where a screen first uses it: a link to
// its entry, underlined with dots as a word to look up is, in the text's own colour. It opens in a new tab, so the
// screen, and anything typed on it, stays as it is.
import type { ReactNode } from "react";
import { termHref, type TermName } from "@/lib/glossary";
import { cn } from "@/lib/utils";

/** `className`: more of its look, as TAP_HEIGHT where the word stands alone. */
export function Term({ name, children, className }: { name: TermName; children: ReactNode; className?: string }) {
  return (
    <a
      href={termHref(name)}
      target="_blank"
      rel="noreferrer"
      className={cn("underline decoration-dotted underline-offset-[3px] hover:decoration-solid", className)}
    >
      {children}
    </a>
  );
}

/** `text` with the first match of `word` linked to `name`'s entry, or as it is when `word` isn't in it: for a word in
 *  a sentence made elsewhere, such as the judge's reason for its verdict. */
export function WithTerm({ text, word, name, className }: {
  text: string; word: RegExp; name: TermName; className?: string;
}) {
  const m = word.exec(text);
  if (!m) return <>{text}</>;
  return <>{text.slice(0, m.index)}<Term name={name} className={className}>{m[0]}</Term>{text.slice(m.index + m[0].length)}</>;
}

/** As tall as a finger needs (24 px), for a word that stands alone: one in a sentence may be as tall as its line. */
export const TAP_HEIGHT = "inline-flex min-h-6 items-center";
