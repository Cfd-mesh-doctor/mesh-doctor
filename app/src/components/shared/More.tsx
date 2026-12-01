// SPDX-License-Identifier: GPL-3.0-or-later
// The rest of what a screen or a card says about itself, closed until asked for: a screen's How this screen works
// (PageHeader's `more`), and a card's How to read it or How it works under its one line, so its numbers and charts come
// first. Cards opened with two to five lines of grey before their data, so at 1280 px the first screen of a run or a
// comparison was half prose (the 12-01 design review).
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function More({ label, children, className, bodyClassName = "text-[0.8125rem]" }: {
  label: string; children: ReactNode; className?: string; bodyClassName?: string;
}) {
  return (
    <details className={cn("group", className)}>
      <summary className="inline-flex min-h-6 cursor-pointer list-none items-center gap-1 rounded-md text-[0.8125rem] font-medium text-primary hover:underline [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
        {label}
      </summary>
      <div className={cn("mt-2 border-l-2 border-border pl-3 text-pretty text-muted-foreground", bodyClassName)}>
        {children}
      </div>
    </details>
  );
}

/** A card's, under the one line its header says: how to read its numbers, or how what it starts works. */
export function CardMore({ label = "How to read it", children }: { label?: string; children: ReactNode }) {
  return <More label={label} className="mt-1.5 max-w-3xl">{children}</More>;
}
