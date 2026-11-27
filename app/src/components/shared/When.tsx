// SPDX-License-Identifier: GPL-3.0-or-later
import { formatDateTime, formatRelative } from "@/lib/format";

/**
 * A time said the short way, "2 hours ago", in a <time> with its exact date and time: a screen reader says it after,
 * and a pointer's hover shows it. A touch screen or the keyboard can't hover, so a run's own page gives the exact time
 * too. With no time, a dash.
 */
export function When({ iso }: { iso: string | null | undefined }) {
  if (!iso) return <>{formatRelative(iso)}</>;
  const exact = formatDateTime(iso);
  return (
    <time dateTime={iso} title={exact}>
      {formatRelative(iso)}
      <span className="sr-only"> ({exact})</span>
    </time>
  );
}
