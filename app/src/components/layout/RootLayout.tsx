// SPDX-License-Identifier: GPL-3.0-or-later
import { Outlet, ScrollRestoration, type Location } from "react-router";
import { useFocusOnNewScreen } from "@/lib/useFocusOnNewScreen";
import { SkipLink } from "./SkipLink";

/** Where the scroll position of a page is remembered. A page opened from outside the site (a typed, shared or
 *  bookmarked link) has no key of its own: React Router calls them all "default", so a shared link to a step
 *  (/how-it-works#judge) would open where some other page was left in this tab. Those are remembered by address. */
function scrollKey(location: Location): string {
  return location.key === "default" ? `${location.pathname}${location.search}${location.hash}` : location.key;
}

/** Around every page: a new page starts at its top, or at the section a link names (/#how), and Back
 *  returns to where you were. The skip link comes first, so it is the first thing Tab reaches. When a link opens
 *  another screen, the focus goes to its heading, so a screen reader says where you are (useFocusOnNewScreen). */
export function RootLayout() {
  useFocusOnNewScreen();
  return (
    <>
      <ScrollRestoration getKey={scrollKey} />
      <SkipLink />
      <Outlet />
    </>
  );
}
