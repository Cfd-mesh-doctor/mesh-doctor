// SPDX-License-Identifier: GPL-3.0-or-later
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANNOUNCE_DELAY } from "@/lib/announce";
import { said } from "@/test/said";
import { SAID_AFTER, useFilterSaid } from "./nameFilter";

beforeEach(() => {
  vi.useFakeTimers();
  document.querySelector("body > [aria-live]")?.replaceChildren(); // nothing left from the test before
});
afterEach(() => { vi.useRealTimers(); });

/** A filter's box, as typed into, and what its list shows. */
const filter = (query: string, words: string | undefined) =>
  renderHook((p: { query: string; words: string | undefined }) => useFilterSaid(p.query, p.words),
    { initialProps: { query, words } });

describe("what a name filter found, said to a screen reader", () => {
  it("is said once the typing stops, in the list's latest words, not at each key", () => {
    const { rerender } = filter("", "5 of 5 cases");
    vi.advanceTimersByTime(SAID_AFTER + ANNOUNCE_DELAY);
    expect(said()).toBe(""); // nothing as the screen opens
    rerender({ query: "p", words: "2 of 5 cases" });
    vi.advanceTimersByTime(SAID_AFTER - 100);
    rerender({ query: "pi", words: "1 of 5 cases" });
    vi.advanceTimersByTime(SAID_AFTER - 1);
    expect(said()).toBe(""); // still typing: the time starts again at each key
    vi.advanceTimersByTime(1 + ANNOUNCE_DELAY);
    expect(said()).toBe("1 of 5 cases");
  });

  it("says the list's words as they are when the typing stops, as a list may change after the last key", () => {
    const { rerender } = filter("", "5 of 5 cases");
    rerender({ query: "zz", words: "No case matches" });
    rerender({ query: "zz", words: "No case matches." });
    vi.advanceTimersByTime(SAID_AFTER + ANNOUNCE_DELAY);
    expect(said()).toBe("No case matches.");
  });

  it("isn't said when only the list refreshes, nor while there's no list to filter", () => {
    const { rerender } = filter("pitz", "1 of 5 cases"); // opened with a filter, from a link
    rerender({ query: "pitz", words: "1 of 6 cases" }); // a new case listed
    vi.advanceTimersByTime(SAID_AFTER + ANNOUNCE_DELAY);
    expect(said()).toBe("");
    rerender({ query: "pit", words: undefined }); // the list didn't load
    vi.advanceTimersByTime(SAID_AFTER + ANNOUNCE_DELAY);
    expect(said()).toBe("");
  });

  it("isn't said once the list's screen has gone", () => {
    const { rerender, unmount } = filter("", "5 of 5 cases");
    rerender({ query: "p", words: "2 of 5 cases" });
    unmount();
    vi.advanceTimersByTime(SAID_AFTER + ANNOUNCE_DELAY);
    expect(said()).toBe("");
  });
});
