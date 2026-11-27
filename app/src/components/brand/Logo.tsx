// SPDX-License-Identifier: GPL-3.0-or-later
// The mark: a hexagon of mesh cells with one cell picked out, the same as the favicon.
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7 shrink-0", className)} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#0e7c86" />
      <path d="M16 16 24.2 11.25v9.5z" fill="#86e3e8" />
      <g fill="none" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
        <path d="M16 6.5 24.2 11.25v9.5L16 25.5l-8.2-4.75v-9.5z" />
        <path d="M16 6.5V25.5M7.8 11.25l16.4 9.5M24.2 11.25l-16.4 9.5" />
      </g>
    </svg>
  );
}

/** `inBar`: in a top bar, which has no room for the name under 20rem (320 px at the default text size, and wider as the
 *  browser's text is made larger): there only the mark shows, and the name stays for screen readers. */
export function Logo({ className, tag, inBar }: { className?: string; tag?: string; inBar?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className={cn("text-[0.9375rem] font-semibold tracking-tight whitespace-nowrap", inBar && "max-[20rem]:sr-only")}>
        Mesh Doctor
      </span>
      {tag && (
        <span className="rounded-md border border-border px-1.5 py-px text-[0.6875rem] font-medium text-muted-foreground">
          {tag}
        </span>
      )}
    </span>
  );
}
