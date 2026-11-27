// SPDX-License-Identifier: GPL-3.0-or-later
// Where the focus goes when a link opens another screen.
import { useEffect, useRef } from "react";
import { useLocation, useMatches } from "react-router";
import { focusOnce } from "@/lib/focusOnce";

/** How long a new screen's heading may take to come: after the screen's own code loads, or its data. */
const WAIT_MS = 3000;

/** Where the focus should be left as it is: already in the new screen's content, or in a dialog still open. */
const STAYS = "main, [role=dialog]:not([data-state=closed]), [role=alertdialog]:not([data-state=closed])";

/**
 * When a link opens another screen, moves the focus to its heading, or to the section the link names (/docs#limits):
 * a screen reader says the new screen's name, and the next Tab starts in its content rather than in the sidebar or
 * back at the top. The heading takes the focus as the skip link's main does, only until it loses it (focusOnce), and
 * without scrolling, as the page already starts at its top, at that section, or where Back left it.
 *
 * Not on the first load, which starts at the top with the skip link first. Nor when only the query (a filter, a
 * window), the hash, or a screen's own part of the address (another time of a set of pictures) changes: a screen is
 * its route, and it is still the same one. And not when the focus is where it should stay: in a dialog still open
 * (the app tour opens each screen in turn), or already in the new screen's content. It waits a moment first, so that
 * a dialog the link closed (the phone's menu) has handed the focus back to what opened it, and then moves it on.
 */
export function useFocusOnNewScreen() {
  const matches = useMatches();
  const screen = matches[matches.length - 1]?.id;
  const { hash } = useLocation();
  const shown = useRef(screen);
  useEffect(() => {
    if (screen === shown.current) return;
    shown.current = screen;
    const target = () =>
      (hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null) ??
      document.querySelector<HTMLElement>("main h1");
    /** Moves the focus, if the screen's heading (or section) is there yet; says whether it was. */
    const move = () => {
      const el = target();
      if (!el) return false;
      const now = document.activeElement;
      if (!now || now === document.body || !now.closest(STAYS)) focusOnce(el, { preventScroll: true });
      return true;
    };
    let observer: MutationObserver | undefined;
    let stop: number | undefined;
    const timer = window.setTimeout(() => {
      if (move()) return;
      observer = new MutationObserver(() => {
        if (move()) observer?.disconnect();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      stop = window.setTimeout(() => observer?.disconnect(), WAIT_MS);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(stop);
      observer?.disconnect();
    };
  }, [screen, hash]);
}
