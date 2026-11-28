// SPDX-License-Identifier: GPL-3.0-or-later
// The frame around every app screen: sidebar, top bar, and the demo notice when showing recorded data.
import { ArrowRight, Compass, Info, Menu as MenuIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useMatches } from "react-router";
import { Logo } from "@/components/brand/Logo";
import { AppTour } from "@/components/shared/AppTour";
import { TOUR_SEEN, TOUR_STEPS, engineTourSteps } from "@/components/shared/tourSteps";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/dialog";
import { useAppPath, useEngine } from "@/engine/context";
import { useAskAgainWhenBack, useRepairs } from "@/engine/hooks";
import { latestFinished } from "@/engine/verdict";
import { focusOnce } from "@/lib/focusOnce";
import { REPO_URL } from "@/lib/site";
import { canStore, readItem, writeItem } from "@/lib/storage";
import { TitleMark } from "@/lib/useTitle";
import { ConnectionPill } from "./ConnectionPill";
import { useJobEndsSaid } from "./jobEnds";
import { Sidebar } from "./Sidebar";
import { ThemeMenu } from "./ThemeMenu";

export interface RouteHandle {
  title?: string;
}

function usePageTitle(): string | undefined {
  const matches = useMatches();
  for (let i = matches.length - 1; i >= 0; i--) {
    const t = (matches[i]?.handle as RouteHandle | undefined)?.title;
    if (t) return t;
  }
  return undefined;
}

function DemoNotice({ onTour }: { onTour: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-info/20 bg-info-soft px-4 py-2 text-[0.8125rem] text-info">
      <span className="inline-flex items-center gap-2">
        {/* Its size kept as the words wrap beside it, on a phone. */}
        <Info className="size-4 shrink-0" />
        Demo: recorded from a real run of the public Ahmed-body example. Nothing here runs.
      </span>
      {/* A minute's walk through the app in plain words: the first thing a newcomer to the demo can do. */}
      <button
        type="button"
        onClick={onTour}
        className="inline-flex min-h-6 items-center gap-1 font-semibold underline-offset-4 hover:underline"
      >
        <Compass className="size-3.5" /> Take the tour
      </button>
      <Link to="/connect" className="inline-flex min-h-6 items-center gap-1 font-semibold underline-offset-4 hover:underline">
        Connect your own engine <ArrowRight className="size-3.5" />
      </Link>
    </div>
  );
}

/**
 * The phone's menu opens on the screen you're on (or on its first, where it lists none), brought into sight, so a
 * screen reader says where you are and the Tab goes on from there; not on its first button, Coming next, below the
 * list and, on a phone on its side, out of sight.
 */
function openOnYourScreen(e: Event) {
  const menu = e.target as HTMLElement;
  const item = menu.querySelector<HTMLElement>('[aria-current="page"], [aria-current="true"]') ?? menu.querySelector<HTMLElement>("nav a");
  if (!item) return;
  e.preventDefault();
  item.focus();
}

/** Your own app's offer of its tour, on its front page until it's taken or turned down. */
function TourOffer({ onTour, onDecline }: { onTour: () => void; onDecline: () => void }) {
  return (
    <div
      role="note"
      aria-label="Tour"
      className="mb-6 flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary-soft p-4 sm:flex-row sm:items-center"
    >
      <p className="flex min-w-0 flex-1 items-start gap-3 text-sm">
        <Compass className="mt-0.5 size-4 shrink-0 text-primary" />
        <span>
          <strong className="font-semibold">New to Mesh Doctor?</strong> A one-minute tour shows where things are and
          what each screen tells you. It stays in the <span className="hidden lg:inline">sidebar</span>
          <span className="lg:hidden">menu</span> for later.
        </span>
      </p>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" onClick={onTour}>Take the tour</Button>
        <Button size="sm" variant="ghost" onClick={onDecline}>No thanks</Button>
      </div>
    </div>
  );
}

/** Says each job's end to a screen reader, whichever screen is open (jobEnds.ts). A component of its own, so a new
 *  list of jobs every few seconds renders only this, not the frame and its screen. */
function JobEnds() {
  useJobEndsSaid();
  return null;
}

export function AppLayout() {
  const { mode } = useEngine();
  // An engine back after not answering: what failed meanwhile is asked for again, on every screen.
  useAskAgainWhenBack();
  const to = useAppPath();
  const title = usePageTitle();
  const { pathname } = useLocation();
  const home = pathname.replace(/\/+$/, "") === to();
  const [open, setOpen] = useState(false);
  // The app tour, opened from the sidebar (and the demo's banner). The demo's front page also opens it by itself the
  // first time, once per browser; a link straight to another screen (a report someone shared) opens that screen alone,
  // and a browser that can't keep the note that the tour has been open doesn't get it by itself, or it would open on
  // every visit.
  const [tour, setTour] = useState(() => mode === "demo" && home && readItem(TOUR_SEEN) === null && canStore());
  // Your own app offers its tour on its front page instead, with a note: you've just paired, and came to see your own
  // cases. The note goes once the tour has been open or turned down, remembered as the tour is (so, as there, not where
  // that can't be kept).
  const [offer, setOffer] = useState(() => mode === "engine" && readItem(TOUR_SEEN) === null && canStore());
  useEffect(() => {
    if (tour) writeItem(TOUR_SEEN, "1");
  }, [tour]);
  // The demo's tour ends on a recorded report; your own app's on your latest finished repair's, asked of the engine
  // while the tour is open. Before the engine lists a repair run, your own app's Overview opens with Where to start,
  // and the tour's Overview step is about that.
  const repairs = useRepairs(tour && mode === "engine");
  const steps = mode === "demo"
    ? TOUR_STEPS
    : engineTourSteps(latestFinished(repairs.data?.items), repairs.data?.items.length === 0);
  const onTour = () => {
    setOffer(false);
    setTour(true);
  };
  const decline = () => {
    writeItem(TOUR_SEEN, "1");
    setOffer(false);
    const main = document.querySelector("main");
    if (main) focusOnce(main); // the note goes with the focus: on to the page's content
  };
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-r border-border bg-sidebar lg:block print:hidden">
        <Sidebar onTour={onTour} />
      </aside>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent onOpenAutoFocus={openOnYourScreen}>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Sidebar onNavigate={() => setOpen(false)} onTour={onTour} />
        </SheetContent>
      </Sheet>
      <AppTour open={tour} onClose={() => setTour(false)} steps={steps} />
      <JobEnds />
      <div className="flex min-w-0 flex-1 flex-col">
        {mode === "demo" && <DemoNotice onTour={onTour} />}
        {/* On a phone the menu button, the logo and the engine's state share the bar (the state in short under
            400 px), down to 320 px wide: so the gaps are 8 px until there's room, and under 360 px the colour theme
            gives way, as it's in Settings too; under 320 px the logo's name gives way to its mark. Those widths are in
            rem, so with the browser's text made larger they give way sooner, as the words take more room. */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-background/85 px-4 backdrop-blur sm:gap-3 sm:px-6 print:hidden">
          <Button variant="ghost" size="icon-sm" className="lg:hidden" aria-label="Open navigation" onClick={() => setOpen(true)}>
            <MenuIcon />
          </Button>
          <Link to={to()} className="lg:hidden">
            <Logo inBar />
          </Link>
          {title && <span className="hidden text-sm font-medium text-muted-foreground lg:inline">{title}</span>}
          <div className="ml-auto flex items-center gap-1.5">
            <ConnectionPill />
            <ThemeMenu className="max-[22.5rem]:hidden" />
            <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
              <a href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a>
            </Button>
          </div>
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto w-full max-w-6xl">
            {offer && home && <TourOffer onTour={onTour} onDecline={decline} />}
            {/* The demo's screens say in their tab's title that they're the demo's, "Demo: Jobs · Mesh Doctor". */}
            <TitleMark.Provider value={mode === "demo" ? "Demo" : undefined}>
              <Outlet />
            </TitleMark.Provider>
          </div>
        </main>
      </div>
    </div>
  );
}
