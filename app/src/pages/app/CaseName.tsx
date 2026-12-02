// SPDX-License-Identifier: GPL-3.0-or-later
// A case's name where a screen names it, as the way to its own page (CasePage.tsx): under a repair run on Repairs and
// the Overview, beside a repair job's kind on Jobs and the Overview, and under an A/B test on A/B tests; and Its case,
// in the header of a page about something of a case's (a run, its results, a set of pictures, a repair's report, an
// A/B test) and on each side Compare compares. A link only once the engine's cases folder is known to have it: a
// case renamed or deleted since, or a repair of a folder outside it, keeps its name as text, in the same box, so
// nothing moves when the list comes in.
import { FolderOpen } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useAppPath } from "@/engine/context";
import { useCases } from "@/engine/hooks";
import { cn } from "@/lib/utils";
import { casePath } from "./caseView";

/** Whether the engine's cases folder has a case of this name: not while its list loads, or when it didn't. */
function useCaseKnown(name: string | null | undefined): boolean {
  const cases = useCases();
  return name != null && (cases.data?.items.includes(name) ?? false);
}

/** On a phone, where a row is a card whose whole area is its own link, the case's sits above that one (relative, and
 *  over a link that comes after it, as the Overview's Report does) and is 24 px tall, as a finger needs (WCAG 2.5.8).
 *  As text it has the same box. */
const BOX = "max-sm:relative max-sm:z-[1] max-sm:inline-flex max-sm:min-h-6 max-sm:items-center";

/** Underlined, in the line's own colour: a link of its own on a card that opens as a whole, which a touch can't hover
 *  to find (a glossary word's line is dotted). */
const LOOK = "underline decoration-muted-foreground/50 underline-offset-[3px] hover:text-foreground hover:decoration-current";

/** A case's name, in a row's line: the link to its page once the engine is known to have it; nothing without a name.
 *  In a row that opens on a click (the Jobs screen's), a click on it doesn't open the row too. */
export function CaseName({ name, className }: { name: string | null | undefined; className?: string }) {
  const to = useAppPath();
  const known = useCaseKnown(name);
  if (!name) return null;
  if (!known) return <span className={cn(BOX, className)}>{name}</span>;
  return (
    <Link to={to(casePath(name))} className={cn(BOX, LOOK, className)} onClick={(e) => e.stopPropagation()}>
      {name}
    </Link>
  );
}

/** Its case, as a link at the end of a line about one of two (each side Compare compares): named for its case too,
 *  as the page has two. */
export function ItsCaseLink({ name, className }: { name: string; className?: string }) {
  const to = useAppPath();
  const known = useCaseKnown(name);
  if (!known) return null;
  return (
    <Link to={to(casePath(name))} aria-label={`Its case, ${name}`}
      className={cn("inline-flex min-h-6 shrink-0 items-center gap-1 text-[0.8125rem] font-medium text-primary underline-offset-4 hover:underline", className)}>
      <FolderOpen className="size-3.5 shrink-0" aria-hidden />Its case
    </Link>
  );
}

/** Its case, among a page's buttons: once the engine is known to have the case. */
export function ItsCaseButton({ name }: { name: string | null | undefined }) {
  const to = useAppPath();
  const known = useCaseKnown(name);
  if (!known || !name) return null;
  return (
    <Button variant="ghost" asChild>
      <Link to={to(casePath(name))}><FolderOpen />Its case</Link>
    </Button>
  );
}
