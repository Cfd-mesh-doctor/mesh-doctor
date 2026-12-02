// SPDX-License-Identifier: GPL-3.0-or-later
// The header and footer of the public pages (home, how it works, report viewer, estimator). The app screens have
// their own sidebar.
// Under a laptop's width (64rem, as the app's sidebar) a menu that slides in from the left holds the site's links, as
// the app's does; from a tablet's (48rem) the three most used show beside it in the header, and from a laptop's all
// six: at 48rem all six didn't fit with the buttons, so the page scrolled sideways up to about 50rem.
import {
  BookOpen, Calculator, CirclePlay, Download, FileSearch, Images, Menu as MenuIcon, Rocket, ShieldCheck, Target,
  Workflow,
} from "lucide-react";
import { useState } from "react";
import { Link, NavLink } from "react-router";
import { Logo } from "@/components/brand/Logo";
import { ThemeMenu } from "@/components/layout/ThemeMenu";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/dialog";
import { usePairing } from "@/engine/context";
import { DOCS, REPO_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

const navLink = "hover:text-foreground";
/** A header link shown only from a laptop's width: under it, it is in the menu. */
const wideOnly = "hidden lg:inline";
const menuItem = "flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors " +
  "hover:bg-surface-2 hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0";

/** The site's links, every one, in the menu under a laptop's width, where the header shows some of them or none. */
function PhoneMenu({ onNavigate }: { onNavigate: () => void }) {
  const page = ({ isActive }: { isActive: boolean }) => cn(menuItem, isActive && "bg-surface-2 text-foreground");
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center px-4">
        <Link to="/" onClick={onNavigate} className="rounded-md"><Logo /></Link>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3" aria-label="Site menu">
        <NavLink to="/how-it-works" onClick={onNavigate} className={page}><Workflow aria-hidden />How it works</NavLink>
        <NavLink to="/accuracy" onClick={onNavigate} className={page}><Target aria-hidden />Accuracy check</NavLink>
        <NavLink to="/gallery" onClick={onNavigate} className={page}><Images aria-hidden />Gallery</NavLink>
        <Link to="/#privacy" onClick={onNavigate} className={menuItem}><ShieldCheck aria-hidden />Privacy</Link>
        <Link to="/#start" onClick={onNavigate} className={menuItem}><Rocket aria-hidden />Get started</Link>
        <NavLink to="/install" onClick={onNavigate} className={page}><Download aria-hidden />Install</NavLink>
        <NavLink to="/report" onClick={onNavigate} className={page}><FileSearch aria-hidden />Report viewer</NavLink>
        <NavLink to="/estimate" onClick={onNavigate} className={page}><Calculator aria-hidden />Size estimator</NavLink>
        <NavLink to="/demo" onClick={onNavigate} className={page}><CirclePlay aria-hidden />Demo</NavLink>
        <NavLink to="/docs" onClick={onNavigate} className={page}><BookOpen aria-hidden />Docs</NavLink>
      </nav>
    </div>
  );
}

export function PublicHeader() {
  const { pairing } = usePairing();
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-30 border-b border-border/70 bg-background/80 backdrop-blur print:hidden">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6 md:gap-6">
        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="icon-sm" className="-ml-1.5 lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
            <MenuIcon />
          </Button>
          <Link to="/" className="rounded-md"><Logo className="whitespace-nowrap" inBar /></Link>
        </div>
        <nav className="hidden items-center gap-5 text-sm text-muted-foreground md:flex" aria-label="Site">
          <NavLink to="/how-it-works" className={({ isActive }) => cn(navLink, isActive && "font-medium text-foreground")}>
            How it works
          </NavLink>
          <Link to="/#privacy" className={cn(navLink, wideOnly)}>Privacy</Link>
          <Link to="/#start" className={navLink}>Get started</Link>
          <NavLink to="/report" className={({ isActive }) => cn(navLink, wideOnly, isActive && "font-medium text-foreground")}>
            Report viewer
          </NavLink>
          <NavLink to="/estimate" className={({ isActive }) => cn(navLink, wideOnly, isActive && "font-medium text-foreground")}>
            Estimator
          </NavLink>
          <NavLink to="/docs" className={({ isActive }) => cn(navLink, isActive && "font-medium text-foreground")}>
            Docs
          </NavLink>
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          <ThemeMenu />
          <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
            <Link to="/demo">Demo</Link>
          </Button>
          <Button size="sm" asChild>
            {/* "Open app" on the smallest phones (under 360 px), where the whole header just fits that way; under 320 px
                the logo's name gives way to its mark too (wider, with the browser's text made larger). */}
            <Link to={pairing ? "/app" : "/connect"}>Open <span className="max-[22.5rem]:hidden">the </span>app</Link>
          </Button>
        </div>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <PhoneMenu onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </header>
  );
}

export function PublicFooter() {
  // Each link as tall as a finger needs (24 px), the rows 4 px apart: the footer is as tall as it was.
  const footLink = `${navLink} inline-flex min-h-6 items-center`;
  const ext = { target: "_blank", rel: "noreferrer", className: footLink };
  return (
    <footer className="border-t border-border print:hidden">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 text-[0.8125rem] text-muted-foreground sm:px-6 md:flex-row md:items-start md:justify-between">
        <div className="max-w-md space-y-3">
          <Logo />
          <p>
            Free software under the GPL-3.0-or-later licence. This offering is not approved or endorsed by OpenCFD
            Limited, producer and distributor of the OpenFOAM software and owner of the OPENFOAM® and OpenCFD® trade
            marks.
          </p>
        </div>
        {/* Two columns 1 rem apart on a phone, so "Troubleshooting" fits its column at a large text size */}
        <nav className="grid grid-cols-2 gap-x-4 gap-y-1 sm:gap-x-10" aria-label="Footer">
          <a href={REPO_URL} {...ext}>Source code</a>
          <Link to="/docs" className={footLink}>Docs</Link>
          <Link to="/install" className={footLink}>Install</Link>
          <Link to="/troubleshooting" className={footLink}>Troubleshooting</Link>
          <Link to="/how-it-works" className={footLink}>How it works</Link>
          <Link to="/glossary" className={footLink}>Glossary</Link>
          <Link to="/accuracy" className={footLink}>Accuracy check</Link>
          <Link to="/gallery" className={footLink}>Gallery</Link>
          <Link to="/safety" className={footLink}>Safety model</Link>
          <Link to="/limits" className={footLink}>Limits</Link>
          <a href={DOCS.example} {...ext}>Worked example</a>
          <a href={DOCS.license} {...ext}>Licence</a>
          <Link to="/report" className={footLink}>Report viewer</Link>
          <Link to="/estimate" className={footLink}>Size estimator</Link>
          <Link to="/demo" className={footLink}>Demo</Link>
        </nav>
      </div>
    </footer>
  );
}
