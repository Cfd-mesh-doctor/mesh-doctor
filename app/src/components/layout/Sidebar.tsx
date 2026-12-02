// SPDX-License-Identifier: GPL-3.0-or-later
// Navigation. Screens that later milestones add are listed already, marked "Soon", so the shape of the
// whole app is visible from day one: under Coming next, folded away until it's opened, so the screens that work
// come first. At its foot: Settings, the docs, the tour and a first run, step by step. The screen open is lit, as is
// the item of a screen it leads to (Results, on the Compare screen): the item says aria-current, "page" or "true".
// On a short screen (a phone on its side, a laptop's window made short) it all scrolls as one, the foot after the
// list, under its logo, which stays: the foot once kept its place, and left the list a strip to scroll in.
import {
  BookOpen, Calculator, ChartLine, ChevronDown, Compass, FlaskConical, FolderOpen, Footprints, Image, LayoutDashboard,
  ListChecks, Play, Settings, SlidersHorizontal, Toolbox, Wrench,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Link, matchPath, useLocation } from "react-router";
import { Logo } from "@/components/brand/Logo";
import { Dot } from "@/components/ui/badge";
import { CHOSEN_IN_HIGH_CONTRAST } from "@/components/ui/misc";
import { useAppPath, useEngine } from "@/engine/context";
import { useJobs } from "@/engine/hooks";
import { isActive } from "@/engine/types";
import { APP_VERSION } from "@/lib/site";
import { readItem, writeItem } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { useConnection } from "./connection";

interface Item {
  label: string;
  icon: LucideIcon;
  path?: string;
  soon?: string;
  /** Screens outside its path that it leads to, which light it too. */
  also?: string[];
}

// Solve sets cases up and runs them, so it comes after Cases, before what's done to a case (a repair, then an A/B
// test of it, or a study of a template's cases over one setting), and then the pictures of a solved one's flow and
// its results.
const MAIN: Item[] = [
  { label: "Overview", icon: LayoutDashboard, path: "" },
  { label: "Cases", icon: FolderOpen, path: "/cases" },
  { label: "Solve", icon: Play, path: "/solve" },
  { label: "Repairs", icon: Wrench, path: "/repairs" },
  { label: "A/B tests", icon: FlaskConical, path: "/abtests" },
  { label: "Studies", icon: SlidersHorizontal, path: "/studies" },
  { label: "Pictures", icon: Image, path: "/pictures" },
  { label: "Results", icon: ChartLine, path: "/results", also: ["/compare"] },
  { label: "Jobs", icon: ListChecks, path: "/jobs" },
  { label: "Size estimator", icon: Calculator, path: "/estimate" },
];

const NEXT: Item[] = [
  { label: "Local tools", icon: Toolbox, soon: "Zone repair, full-car pipeline, workbooks" },
];

/** Kept in this browser once Coming next is opened or folded again: it stays as it was left. */
const NEXT_OPEN = "md-coming-next";
/** Each sidebar on the page (the wide screen's and the phone menu's), so the list opens and folds in both at once,
 * even where the browser keeps nothing. */
const sidebars = new Set<(open: boolean) => void>();

/** Whether Coming next is open: folded away until it's opened. */
function useComingNext(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => readItem(NEXT_OPEN) === "open");
  useEffect(() => {
    sidebars.add(setOpen);
    return () => {
      sidebars.delete(setOpen);
    };
  }, []);
  const set = (next: boolean) => {
    writeItem(NEXT_OPEN, next ? "open" : "closed");
    sidebars.forEach((s) => s(next));
  };
  return [open, set];
}

/** A row of the sidebar: 36 px tall, or taller where its name goes on to a second line, rather than being cut off, as
 *  it doesn't fit (with a reader's own wider letter and word spacing, WCAG 1.4.12, or a longer name). */
const ROW = "flex min-h-9 items-center gap-3 rounded-lg px-3 py-1.5 text-left text-sm font-medium transition-colors";

function NavItem({ item, onNavigate, active }: { item: Item; onNavigate?: () => void; active?: number }) {
  const to = useAppPath();
  const { pathname } = useLocation();
  const Icon = item.icon;
  const base = `group ${ROW}`;
  if (item.path === undefined) {
    return (
      <div className={cn(base, "cursor-default text-muted-foreground/70")} aria-disabled>
        <Icon className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 break-words">
          {item.label}
          {/* What it will hold, under its name: a hover title is out of reach of a touch screen and the keyboard. */}
          {item.soon && <span className="block text-xs font-normal text-muted-foreground">{item.soon}</span>}
        </span>
        <span className="shrink-0 rounded border border-border px-1.5 text-[0.625rem] font-semibold tracking-wide uppercase">Soon</span>
      </div>
    );
  }
  // Its own screen, or one under it (Overview: only its own); else a screen it leads to.
  const at = (path: string, end: boolean) => matchPath({ path: to(path), end }, pathname) != null;
  const here = at(item.path, item.path === "");
  const near = !here && (item.also ?? []).some((p) => at(p, false));
  const on = here || near;
  return (
    <Link
      to={to(item.path)}
      onClick={onNavigate}
      aria-current={here ? "page" : near ? "true" : undefined}
      className={cn(base, on
        ? cn("bg-surface text-foreground shadow-card ring-1 ring-border", CHOSEN_IN_HIGH_CONTRAST)
        : "text-muted-foreground hover:bg-surface-2 hover:text-foreground")}
    >
      <Icon className={cn("size-4 shrink-0", on && "text-primary")} />
      <span className="min-w-0 flex-1 break-words">{item.label}</span>
      {active ? (
        <>
          <span aria-hidden className="shrink-0 rounded-full bg-primary-soft px-1.5 text-[0.6875rem] font-semibold text-primary tabular-nums">
            {active}
          </span>
          {/* Said as "Jobs (1 active)", not as a bare "Jobs 1": running or waiting their turn, as the Jobs
              screen's Active filter counts them. */}
          <span className="sr-only"> ({active} active)</span>
        </>
      ) : null}
    </Link>
  );
}

/** `onTour` opens the app tour: the sidebar offers it when the app has one to give. */
export function Sidebar({ onNavigate, onTour }: { onNavigate?: () => void; onTour?: () => void }) {
  const to = useAppPath();
  const { mode } = useEngine();
  const jobs = useJobs();
  const active = jobs.data?.items.filter((j) => isActive(j.state)).length ?? 0;
  const conn = useConnection();
  const [nextOpen, setNextOpen] = useComingNext();
  const nextId = useId();
  // Once it's scrolled, a line under the logo's row, as the top bar has, so what's under it reads as scrolled away.
  const [scrolled, setScrolled] = useState(false);
  return (
    // What the Tab reaches is scrolled clear of the logo's row, and its focus ring clear of the edges.
    <div
      className="flex h-full scroll-pt-16 scroll-pb-3 flex-col overflow-y-auto"
      onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
    >
      <div
        className={cn(
          "sticky top-0 z-10 flex h-14 shrink-0 items-center border-b bg-sidebar px-4",
          scrolled ? "border-border" : "border-transparent",
        )}
      >
        <Link to={to()} onClick={onNavigate} className="rounded-md">
          <Logo tag={mode === "demo" ? "Demo" : undefined} />
        </Link>
      </div>
      {/* As tall as its items, or the room left where there's more, so the foot goes to the screen's foot. */}
      <nav className="flex-1 space-y-6 px-3 py-3" aria-label="Main">
        <div className="space-y-0.5">
          {MAIN.map((i) => (
            <NavItem key={i.label} item={i} onNavigate={onNavigate} active={i.path === "/jobs" ? active : undefined} />
          ))}
        </div>
        <div>
          {/* Said as "Coming next 1 screen": the count is how many are coming. */}
          <button
            type="button"
            aria-expanded={nextOpen}
            aria-controls={nextId}
            onClick={() => setNextOpen(!nextOpen)}
            className="flex min-h-7 w-full items-center gap-2 rounded-md px-3 text-left text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase transition-colors hover:text-foreground"
          >
            Coming next{" "}
            <span className="shrink-0 rounded-full border border-border px-1.5 text-[0.625rem] tabular-nums">{NEXT.length}</span>{" "}
            <span className="sr-only">{NEXT.length === 1 ? "screen" : "screens"}</span>
            <ChevronDown className={cn("ml-auto size-3.5 shrink-0 transition-transform", nextOpen && "rotate-180")} aria-hidden />
          </button>
          <div id={nextId} hidden={!nextOpen} className="mt-1 space-y-0.5">
            {NEXT.map((i) => <NavItem key={i.label} item={i} />)}
          </div>
        </div>
      </nav>
      <div className="space-y-0.5 border-t border-border px-3 py-3">
        <NavItem item={{ label: "Settings", icon: Settings, path: "/settings" }} onNavigate={onNavigate} />
        {/* The site's Docs page, in a new tab so the app stays as it is. */}
        <a
          href="/docs"
          target="_blank"
          rel="noreferrer"
          className={cn(ROW, "text-muted-foreground hover:bg-surface-2 hover:text-foreground")}
        >
          <BookOpen className="size-4 shrink-0" />
          Documentation
        </a>
        {onTour && (
          // Always at hand, as the banner's link is gone once the page scrolls. From the phone's menu, the menu
          // closes as the tour opens.
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              onTour();
            }}
            className={cn(ROW, "w-full text-muted-foreground hover:bg-surface-2 hover:text-foreground")}
          >
            <Compass className="size-4 shrink-0" />
            Take the tour
          </button>
        )}
        {/* A first run from start to finish, each step started in the app: always at hand, as the Overview's Getting
            started goes after the first repair, and the Solve screen's Runs card links it only while it lists none. */}
        <NavItem item={{ label: "Try it on the Ahmed body", icon: Footprints, path: "/first-run" }} onNavigate={onNavigate} />
        <div className="mt-2 flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-muted-foreground">
          <Dot tone={conn.tone} />
          <span className="min-w-0 break-words" title={conn.detail}>{conn.label}</span>
          <span className="ml-auto shrink-0 tabular-nums">v{APP_VERSION}</span>
        </div>
      </div>
    </div>
  );
}
