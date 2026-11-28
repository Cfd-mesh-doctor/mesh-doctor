// SPDX-License-Identifier: GPL-3.0-or-later
// A long list's filter by name, as the Cases screen's: what's typed stays in the address (?q=), beside the list's
// other filters, so a reload or a link keeps it. What it finds is said to a screen reader once the typing stops.
import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";
import { announce } from "@/lib/announce";

export function useNameFilter() {
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const setQuery = (q: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (q) next.set("q", q);
      else next.delete("q");
      return next;
    }, { replace: true, preventScrollReset: true });
  const q = query.trim().toLowerCase();
  /** Whether any of these names has what's typed in it, whatever its case; each does while nothing is typed. */
  const matches = (...names: (string | null | undefined)[]) => !q || names.some((n) => !!n && n.toLowerCase().includes(q));
  return { query, setQuery, matches };
}

/** How long, in milliseconds, after the last change to what's typed in a filter's box what it found is said. */
export const SAID_AFTER = 700;

/**
 * Says what a list's filter found to a screen reader once what's typed in its box has stopped changing (WCAG 4.1.3):
 * the list changes under the box as it's typed, but the box keeps the focus, so nothing else says it found two runs,
 * or none. `said` is what the list shows now, in its own words ("2 of 5 repair runs", "No repair run matches"), or
 * nothing while there's no list to filter. Nothing is said as the screen opens, nor when only the list refreshes.
 */
export function useFilterSaid(query: string, said: string | undefined) {
  // The latest words, for the moment the typing stops: the list may have changed since the last key.
  const words = useRef(said);
  useEffect(() => {
    words.current = said;
  });
  const typed = useRef(query);
  useEffect(() => {
    if (typed.current === query) return;
    typed.current = query;
    const t = setTimeout(() => {
      if (words.current) announce(words.current);
    }, SAID_AFTER);
    return () => clearTimeout(t);
  }, [query]);
}
