// SPDX-License-Identifier: GPL-3.0-or-later
// Words split across elements: a force coefficient's symbol (Sym), a variant's name or code is an element of its own
// in a line, and getByText's own matching reads only the text an element holds outside the elements in it.

/** A getByText matcher for the innermost element whose words, its elements' too, are `want` (spaces collapsed): one
 *  string, or a pattern they match. */
export function wholeText(want: string | RegExp) {
  const is = (el: Element) => {
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    return typeof want === "string" ? text === want : want.test(text);
  };
  return (_: string, el: Element | null) => !!el && is(el) && ![...el.children].some(is);
}
