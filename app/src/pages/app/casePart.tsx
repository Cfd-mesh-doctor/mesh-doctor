// SPDX-License-Identifier: GPL-3.0-or-later
// The parts a case's own page (CasePage.tsx) is made of, which its results page borrows for its Wall y+ (WallYplus):
// a part with its icon, title, badge, line and buttons; what a part's list says when it didn't load; a button that
// leads to another page; and the engine's plain warnings in a note.
import { TriangleAlert, type LucideIcon } from "lucide-react";
import { useEffect, useId, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardTitleRow } from "@/components/ui/card";
import { asEngineError, explain } from "@/engine/errors";
import { keepUnits } from "@/lib/format";
import { cn } from "@/lib/utils";
import { sentence } from "./readiness";

export const LINK = "font-medium text-primary underline-offset-4 hover:underline";
/** A link of its own in a list or a line: 24 px tall for a finger (WCAG 2.5.8). */
export const ITEM = `${LINK} inline-flex min-h-6 items-center wrap-anywhere`;
export const LINE = "text-[0.8125rem] text-muted-foreground";

/** One part of the page: its title with its icon and what goes beside it (a verdict, a state), a line under it, what
 *  it shows, and the buttons that lead on. One with an id is a place a link leads to (/cases/a#axles): it takes the
 *  focus there, so a screen reader reads it, and stops below the site's top bar. As it comes after the parts above
 *  it, which load on their own, it scrolls itself into view once it is there. */
export function Part({ id, icon: Icon, title, badge, line, children, actions }: {
  id?: string; icon: LucideIcon; title: string; badge?: ReactNode; line?: ReactNode; children?: ReactNode;
  actions?: ReactNode;
}) {
  const titleId = useId();
  const { hash } = useLocation();
  useEffect(() => {
    if (id && hash === `#${id}`) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [hash, id]);
  return (
    <Card id={id} tabIndex={id ? -1 : undefined} aria-labelledby={id ? titleId : undefined}
      className={cn("flex flex-col",
        id && "scroll-mt-20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none")}>
      <CardHeader className="block">
        <CardTitleRow>
          <CardTitle id={titleId} className="flex items-center gap-2">
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            {title}
          </CardTitle>
          {badge}
        </CardTitleRow>
        {line && <CardDescription>{line}</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {children}
        {actions && <div className="mt-auto flex flex-wrap gap-2 pt-1">{actions}</div>}
      </CardContent>
    </Card>
  );
}

/** What a part's list says when it didn't load: an engine older than the list, or why it failed. */
export function Unloaded({ error, what, since }: { error: unknown; what: string; since: string }) {
  const e = asEngineError(error);
  return (
    <p className={LINE}>
      {e.code === "not-found"
        ? `Your engine is older than ${what} (API ${since}): update Mesh Doctor to see them here.`
        : `${sentence(what)} didn't load. ${explain(e).title}.`}
    </p>
  );
}

/** A button that leads to another page. */
export function Go({ to, icon: Icon, children, primary }: { to: string; icon: LucideIcon; children: ReactNode; primary?: boolean }) {
  return (
    <Button variant={primary ? "secondary" : "ghost"} size="sm" asChild>
      <Link to={to}><Icon aria-hidden />{children}</Link>
    </Button>
  );
}

/** The engine's plain warnings, in a note, each number kept with its unit. */
export function Warnings({ items }: { items: readonly string[] }) {
  if (!items.length) return null;
  return (
    <div role="note" className="rounded-lg border border-warning/25 bg-warning-soft/60 p-3">
      <div className="flex gap-2.5">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <ul className="min-w-0 space-y-1 text-[0.8125rem] text-muted-foreground">
          {items.map((w) => <li key={w}>{keepUnits(w)}</li>)}
        </ul>
      </div>
    </div>
  );
}
