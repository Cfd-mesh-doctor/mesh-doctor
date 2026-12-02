// SPDX-License-Identifier: GPL-3.0-or-later
// One row pattern for every list on the app's screens (Cases, Repairs, Jobs, Solve's runs, Results, Pictures and A/B
// tests, the Overview's Running now, Recent jobs and Repair runs, and a run's pictures on its page), so each reads the
// same way: its name in the app's own type, with its line below; its badge; its numbers,
// right-aligned in tabular figures, with their unit in the column's heading; its time; and its action last. On a
// phone, which has no room for the columns, each row is a card in the same order (RowCard): its name and line with
// its badge beside them, what its badge says in words where a tap can't open its hint, its numbers and time on a line
// under them, and its actions last, above the link that covers the card (listCard.ts). A case its line names is a
// link of its own to the case's page (pages/app/CaseName.tsx), over the card's link on a phone too.
import { Fragment, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { CARD_LINK, PHONE_CARD } from "./listCard";

/** A row's name where it has no page to open yet. */
export const ROW_NAME = "font-medium wrap-anywhere";

/** A row's name as the link to its page, which covers its card on a phone. */
export const ROW_NAME_LINK = `${ROW_NAME} underline-offset-4 hover:underline ${CARD_LINK}`;

/** The line under a row's name: what it is, or where it is. */
export const ROW_LINE = "text-xs text-muted-foreground wrap-anywhere";

/** A column of numbers, its heading and its cells alike: right-aligned, in tabular figures, so their digits line up. */
export const NUMBERS = "text-right tabular-nums whitespace-nowrap";

/** A cell of the row's time: when it finished, or was made. */
export const TIME = "text-[0.8125rem] whitespace-nowrap text-muted-foreground";

/** The last column, the row's action, and its heading: right-aligned. */
export const ACTION = "text-right";

/** A row's name and the line under it: a table's first cell. */
export function RowName({ name, line, children }: { name: ReactNode; line?: ReactNode; children?: ReactNode }) {
  return (
    <div className="min-w-0">
      {name}
      {line != null && line !== false && <div className={ROW_LINE}>{line}</div>}
      {children}
    </div>
  );
}

/**
 * A row on a phone: a card in its table's order. Its name and line, with its badge beside them; under them, what else
 * it has (its badge's hint in words, which a tap can't open, or how far a running job has come); its numbers and time
 * on a line of their own; and its actions last, each `relative` so a tap reaches it over the card's link. A card
 * whose name links its page opens as a whole, and is shaded under the pointer.
 */
export function RowCard({ name, line, badge, facts, actions, opens = true, className, children, ...li }:
  Omit<ComponentProps<"li">, "children"> & {
    name: ReactNode;
    line?: ReactNode;
    badge?: ReactNode;
    /** its numbers and its time, in its table's order: the ones it has (null, false and "" are left out) */
    facts?: readonly ReactNode[];
    actions?: ReactNode;
    /** whether its name links its page */
    opens?: boolean;
    children?: ReactNode;
  }) {
  const shown = (facts ?? []).filter((f) => f != null && f !== false && f !== "");
  return (
    <li className={cn(opens ? PHONE_CARD : "px-4 py-3.5", className)} {...li}>
      <div className="flex items-start justify-between gap-3">
        <RowName name={name} line={line} />
        {badge}
      </div>
      {children}
      {shown.length > 0 && (
        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
          {shown.map((f, i) => <Fragment key={i}>{i > 0 && " · "}{f}</Fragment>)}
        </p>
      )}
      {actions && <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">{actions}</div>}
    </li>
  );
}
