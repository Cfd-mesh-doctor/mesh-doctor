// SPDX-License-Identifier: GPL-3.0-or-later
// Small pieces: progress bar, loading placeholder, text field, segmented control and its choices' counts.
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * How a chosen thing shows in Windows' high contrast (forced colours), which paints the page's own colours over and
 * drops its shadows and rings, so a choice shown by them alone looks like the rest: in the system's own colours for a
 * selection, which it keeps, with the words, icons and counts in it in the selection's text colour, straight on it (a
 * count's own pill would keep its light colour under the white words). A switch's chosen option (Segmented) and the
 * sidebar's current screen use it.
 */
export const CHOSEN_IN_HIGH_CONTRAST =
  "forced-colors:bg-[color:Highlight] forced-colors:text-[color:HighlightText] forced-colors:forced-color-adjust-none " +
  "forced-colors:[&_*]:bg-transparent forced-colors:[&_*]:text-[color:HighlightText]";

/** A bar of how far something has got. In high contrast its track keeps an edge and its fill the selection's colour,
 *  as both would otherwise take the page's colour and the bar vanish. */
export function Progress({ value, tone = "primary", label, className }: {
  value: number | null | undefined; tone?: "primary" | "success" | "danger" | "neutral"; label?: string; className?: string;
}) {
  const v = value == null || !Number.isFinite(value) ? null : Math.max(0, Math.min(1, value));
  const colour = { primary: "bg-primary", success: "bg-success", danger: "bg-danger", neutral: "bg-muted-foreground" }[tone];
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v == null ? undefined : Math.round(v * 100)}
      className={cn(
        "h-1.5 w-full overflow-hidden rounded-full bg-surface-2 ring-1 ring-inset ring-border",
        "forced-colors:border forced-colors:border-[color:CanvasText]",
        className,
      )}
    >
      {/* With no value yet, a faint bar across the whole track: a third of it would read as 33 %, the more so when
          it stands still for those who ask for less motion. */}
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-500 forced-colors:bg-[color:Highlight] forced-colors:forced-color-adjust-none",
          colour,
          v == null && "w-full animate-pulse opacity-30",
        )}
        style={v == null ? undefined : { width: `${v * 100}%` }}
      />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-surface-2", className)} aria-hidden />;
}

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm shadow-card placeholder:text-muted-foreground " +
          "focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0",
        className,
      )}
      {...props}
    />
  );
}

export function Segmented<T extends string>({ value, onChange, options, label, wrap }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string;
  /** Options that don't fit on one line go on to the next, so every one shows, rather than scrolling sideways. */
  wrap?: boolean;
}) {
  return (
    // On a narrow phone the options scroll sideways inside the control instead of widening the page (with no
    // scrollbar, the last one is cut at the edge), or, with `wrap`, go on to a second line.
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "inline-flex max-w-full rounded-lg border border-border bg-surface-2 p-0.5",
        wrap ? "flex-wrap gap-y-0.5" : "overflow-x-auto [scrollbar-width:none]",
      )}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "shrink-0 rounded-md px-2.5 py-1 text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground",
            "transition-colors hover:text-foreground sm:px-3",
            value === o.value && cn("bg-surface text-foreground shadow-card", CHOSEN_IN_HIGH_CONTRAST),
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A segmented control's choice with how many it has, as a filter's: no count until there is one to give (the list
 * loading, or one that didn't load), so a 0 always means none. */
export function CountLabel({ text, count }: { text: string; count?: number | null }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {text}
      {count != null && <span className="text-[0.6875rem] text-muted-foreground tabular-nums">{count}</span>}
    </span>
  );
}
