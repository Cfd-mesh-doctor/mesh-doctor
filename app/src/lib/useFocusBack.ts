// SPDX-License-Identifier: GPL-3.0-or-later
// A dialog that gives the focus back as it closes. Radix gives it back only to a Dialog.Trigger, so a dialog that a
// button opens through state, as most of the app's are (a row's button, a header's Delete…), left the focus on the
// page's body as it closed: the next Tab started again at the top of the page (WCAG 2.4.3).
import { useRef } from "react";

/** A DialogContent's onOpenAutoFocus and onCloseAutoFocus, to spread on it: what had the focus as the dialog opened
 *  gets it back as the dialog closes, unless it has gone from the page (a start that moved on to another screen, a
 *  set of pictures deleted). */
export function useFocusBack() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    },
    onCloseAutoFocus: (e: Event) => {
      e.preventDefault();
      if (opener.current?.isConnected) opener.current.focus();
    },
  };
}
