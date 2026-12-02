// SPDX-License-Identifier: GPL-3.0-or-later
// A link's words and the arrow after them, as the home page's steps and How it works' path have them.
import { ArrowRight } from "lucide-react";

/** A link's words with an arrow after them that stays with the last word when they wrap. */
export function Trailing({ text }: { text: string }) {
  const at = text.lastIndexOf(" ") + 1;
  return (
    <span>
      {text.slice(0, at)}
      <span className="whitespace-nowrap">
        {text.slice(at)}<ArrowRight className="ml-1 inline size-3.5 align-[-0.125em]" aria-hidden />
      </span>
    </span>
  );
}
