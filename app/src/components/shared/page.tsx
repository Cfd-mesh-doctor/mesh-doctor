// SPDX-License-Identifier: GPL-3.0-or-later
// Pieces every screen uses: its header, number tiles, the empty state.
import { ChevronRight, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { Link } from "react-router";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { More } from "./More";

/**
 * A screen's title, what it is for in a sentence, and its buttons. The rest of how it works, when there is more to
 * say, is `more`: under a "How this screen works" that opens, so the screen itself comes first.
 */
export function PageHeader({ title, description, more, actions }: {
  title: string; description?: ReactNode; more?: ReactNode; actions?: ReactNode;
}) {
  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-sm text-pretty text-muted-foreground">{description}</p>}
        </div>
        {/* The buttons wrap on the smallest phones rather than pushing the page sideways (Solve has two). */}
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {/* Below the row of the title and the buttons, so opening it doesn't move the buttons. */}
      {more && <More label="How this screen works" className="mt-2 max-w-2xl" bodyClassName="text-sm">{more}</More>}
    </div>
  );
}

/** A tile's number (StatTile's, and LeadCells'): text-lg on the smallest phones (under 360 px), text-xl on others and
 *  text-2xl from a tablet's width (768 px), in rem, so it grows with the browser's text size. A number keeps its unit
 *  on its line ("0.03344 m²"), so a tile has to have room for both: two tiles a row from 300 px, as a case's four
 *  numbers are on a phone's first screen, and one below. */
export const TILE_NUMBER = "text-lg font-semibold tracking-tight tabular-nums min-[22.5rem]:text-xl md:text-2xl";

/**
 * A number with its label, an icon and a note under it. With `to`, the whole tile is a link to the screen it counts
 * (the Overview's lead to Cases, Repairs and the rest): a chevron after its label says so, and its edge takes the
 * link's colour under the pointer. A tile that links has no link of its own inside it: its note says what it opens.
 */
export function StatTile({ label, value, hint, icon: Icon, loading, tone, to, className }: {
  label: ReactNode; value: ReactNode; hint?: ReactNode; icon?: LucideIcon; loading?: boolean;
  tone?: "primary" | "success" | "warning" | "danger"; to?: string;
  /** its place in a grid (the columns it spans) or a row that wraps (its share of the row), on the tile or on the link
   *  around it */
  className?: string;
}) {
  const ring = tone ? { primary: "text-primary", success: "text-success", warning: "text-warning", danger: "text-danger" }[tone] : "text-muted-foreground";
  const tile = (
    <Card className={cn("p-4", to ? "h-full transition-colors group-hover:border-primary/50" : className)}>
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-0.5 text-[0.8125rem] font-medium text-muted-foreground">
          {/* A label with a symbol in it (Sym) is one item of the row, so the space after the symbol stays */}
          {typeof label === "string" ? label : <span>{label}</span>}
          {to && <ChevronRight className="size-3.5 shrink-0 transition-colors group-hover:text-primary" aria-hidden />}
        </span>
        {Icon && <Icon className={cn("size-4", ring)} aria-hidden />}
      </div>
      <div className={cn("mt-2", TILE_NUMBER)}>
        {loading ? <Skeleton className="h-8 w-20" /> : value}
      </div>
      {/* A note wraps rather than being cut off: it can be why a run won't fit ("8 ranks; does not fit in memory"), or
          the list of the numbers a repair made worse. */}
      {hint && (
        <div className="mt-1 text-xs wrap-break-word text-muted-foreground">
          {loading ? <Skeleton className="h-3.5 w-28" /> : hint}
        </div>
      )}
    </Card>
  );
  return to ? <Link to={to} className={cn("group block rounded-xl", className)}>{tile}</Link> : tile;
}

export function EmptyState({ icon: Icon, title, children, action, className, heading: Heading = "h3" }: {
  icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode; className?: string;
  /** The title's heading level: h1 when the empty state is the whole page (one that doesn't exist). */
  heading?: "h1" | "h2" | "h3";
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-12 text-center", className)}>
      <div className="grid size-11 place-items-center rounded-xl bg-surface-2 ring-1 ring-border">
        <Icon className="size-5 text-muted-foreground" aria-hidden />
      </div>
      <Heading className="mt-4 text-sm font-semibold">{title}</Heading>
      {/* Neither is wider than the empty state, so a command or a block of code in it scrolls inside, rather than
          the page on a phone. */}
      {children && <div className="mt-1 w-full max-w-md text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-5 max-w-full">{action}</div>}
    </div>
  );
}

/** Rows of grey bars while a table loads. */
export function TableSkeleton({ rows = 4, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-border" aria-busy>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-6 px-4 py-3.5">
          {Array.from({ length: cols }, (_, c) => (
            <Skeleton key={c} className={cn("h-4", c === 0 ? "w-48" : "w-20")} />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * A label above a value, for detail lists. A value wraps rather than being cut off: on a narrow phone, or with the
 * browser's text made larger, a number with its uncertainty ("16.12 ± 0.0097") or a licence's name can be wider than
 * its column. A mono value (a path, an address, a key) does too, as its end is often the part that tells it apart; it
 * breaks at its hyphens or slashes first, and inside a word only where a part doesn't fit on a line. className is
 * its place in the list's grid (col-span-2: two columns wide).
 */
export function Field({ label, children, mono, className }: {
  label: ReactNode; children: ReactNode; mono?: boolean; className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 text-sm", mono ? "font-mono text-[0.8125rem] wrap-anywhere" : "wrap-break-word")}>
        {mono && typeof children === "string" ? breakAfterSlashes(children) : children}
      </dd>
    </div>
  );
}

/** A name with a break offered where each word of its camelCase starts (forceCoeffs: force, Coeffs), so a narrow
 *  column breaks it there before anywhere else; a <wbr> adds no text, so it reads and copies as it is. */
export function CamelCaseName({ name }: { name: string }) {
  const parts = name.replace(/([a-z0-9])([A-Z])/g, "$1\u0000$2").split("\u0000");
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {part}
        </Fragment>
      ))}
    </>
  );
}

/** A path with a break offered after each slash, as browsers don't break there on their own. A <wbr> adds no text,
 *  so the path copies as it is. */
function breakAfterSlashes(text: string): ReactNode {
  const parts = text.split("/");
  return parts.map((part, i) => (
    <Fragment key={i}>
      {part}
      {i < parts.length - 1 && <>/<wbr /></>}
    </Fragment>
  ));
}
