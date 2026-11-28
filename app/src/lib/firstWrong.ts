// SPDX-License-Identifier: GPL-3.0-or-later
// A form sent with a mistake. Its fields say what's wrong with them (aria-invalid, and their words tied to them with
// aria-describedby), but a press of its button did nothing else: the focus stayed on the button and a screen reader
// heard nothing (WCAG 3.3.1). This puts the focus on the first field marked wrong, which reads it with its words.

/** Puts the focus on the form's first field marked wrong (aria-invalid), if it has one; says whether it had. */
export function focusFirstWrong(form: HTMLFormElement | null): boolean {
  const field = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
  field?.focus();
  return field != null;
}
