// SPDX-License-Identifier: GPL-3.0-or-later
// A long list's filter by name, as the Cases screen's: what's typed stays in the address (?q=), beside the list's
// other filters, so a reload or a link keeps it.
import { useSearchParams } from "react-router";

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
