// SPDX-License-Identifier: GPL-3.0-or-later
import { createContext, useContext, useEffect } from "react";
import { APP_NAME } from "./site";

/**
 * Said first in each screen's title where it's given, "Demo: Jobs · Mesh Doctor": the app's frame gives "Demo" on the
 * demo's screens, so with your own app open too their tabs don't look alike. First, as a narrow tab shows only that.
 */
export const TitleMark = createContext<string | undefined>(undefined);

/** The page's description for search results: its own, or the site's (index.html's, kept on the tag) without one. */
function describe(text?: string): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (!meta) return;
  meta.dataset.site ??= meta.content;
  meta.content = text ?? meta.dataset.site;
}

/** The browser tab's title, "Jobs · Mesh Doctor" (in the demo "Demo: Jobs · Mesh Doctor"), and the page's description
 *  when it has its own. */
export function useTitle(title?: string, description?: string): void {
  const mark = useContext(TitleMark);
  useEffect(() => {
    document.title = title
      ? `${mark ? `${mark}: ` : ""}${title} · ${APP_NAME}`
      : `${APP_NAME}: race-car aero in OpenFOAM, from mesh to downforce`;
    describe(description);
  }, [title, description, mark]);
}
