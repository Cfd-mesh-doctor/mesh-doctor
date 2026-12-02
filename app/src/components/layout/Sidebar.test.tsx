// SPDX-License-Identifier: GPL-3.0-or-later
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoTransport } from "@/demo/transport";
import { renderScreen } from "@/test/render";
import { AppLayout } from "./AppLayout";

const show = () => renderScreen(<AppLayout />, { path: "/demo/*", at: "/demo/jobs", transport: demoTransport(undefined, 0) });
const sidebar = () => within(screen.getByRole("complementary"));
const fold = (where = sidebar()) => where.getByRole("button", { name: "Coming next 1 screen" });
const COMING = ["Local tools"];

afterEach(() => vi.restoreAllMocks());

describe("the sidebar's Coming next list", () => {
  it("is folded away at first, saying how many screens are coming, so the nine that work come first", () => {
    show();
    expect(fold()).toHaveAttribute("aria-expanded", "false");
    for (const name of COMING) expect(sidebar().getByText(name)).not.toBeVisible();
    for (const name of ["Overview", "Cases", "Solve", "Repairs", "A/B tests", "Studies", "Pictures", "Results", "Jobs",
      "Size estimator"]) {
      expect(sidebar().getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
    }
  });

  it("opens with a click and stays as it was left in this browser", async () => {
    const user = userEvent.setup();
    const first = show();
    await user.click(fold());
    expect(fold()).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(fold().getAttribute("aria-controls")!)).toBeVisible();
    for (const name of COMING) expect(sidebar().getByText(name)).toBeVisible();
    first.unmount();

    const again = show(); // the next visit
    expect(fold()).toHaveAttribute("aria-expanded", "true");
    await user.click(fold());
    expect(fold()).toHaveAttribute("aria-expanded", "false");
    expect(sidebar().getByText("Local tools")).not.toBeVisible();
    again.unmount();

    show();
    expect(fold()).toHaveAttribute("aria-expanded", "false");
  });

  it("opens in the phone's menu and the wide screen's sidebar alike", async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    const menu = within(await screen.findByRole("dialog", { name: "Navigation" }));
    await user.click(fold(menu));
    expect(fold(menu)).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fold()).toHaveAttribute("aria-expanded", "true");
  });

  it("still opens and folds where this browser keeps nothing", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The site's data is blocked", "SecurityError");
    });
    const user = userEvent.setup();
    show();
    await user.click(fold());
    expect(fold()).toHaveAttribute("aria-expanded", "true");
    expect(sidebar().getByText("A/B tests")).toBeVisible();
    await user.click(fold());
    expect(fold()).toHaveAttribute("aria-expanded", "false");
  });
});

describe("the sidebar's lit item", () => {
  it("is the screen open, or one under it; and Results on the Compare screen, which it leads to", () => {
    const { unmount } = show();
    expect(sidebar().getByRole("link", { name: /^Jobs/ })).toHaveAttribute("aria-current", "page");
    expect(sidebar().getByRole("link", { name: "Overview" })).not.toHaveAttribute("aria-current");
    unmount();
    renderScreen(<AppLayout />, { path: "/demo/*", at: "/demo/results/ahmed-25-coarse", transport: demoTransport(undefined, 0) });
    expect(sidebar().getByRole("link", { name: "Results" })).toHaveAttribute("aria-current", "page");
    cleanup();
    renderScreen(<AppLayout />, { path: "/demo/*", at: "/demo/compare?a=ahmed-25-coarse", transport: demoTransport(undefined, 0) });
    expect(sidebar().getByRole("link", { name: "Results" })).toHaveAttribute("aria-current", "true");
    expect(sidebar().getAllByRole("link").filter((a) => a.hasAttribute("aria-current"))).toHaveLength(1);
  });
});

describe("the sidebar's foot", () => {
  it("keeps Try it on the Ahmed body at hand, after a first run too, and the phone's menu closes as it opens it", async () => {
    const user = userEvent.setup();
    const { router } = show();
    const link = sidebar().getByRole("link", { name: "Try it on the Ahmed body" });
    expect(link).toHaveAttribute("href", "/demo/first-run");
    expect(link).not.toHaveAttribute("aria-current");
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    const menu = within(await screen.findByRole("dialog", { name: "Navigation" }));
    await user.click(menu.getByRole("link", { name: "Try it on the Ahmed body" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe("/demo/first-run");
    expect(sidebar().getByRole("link", { name: "Try it on the Ahmed body" })).toHaveAttribute("aria-current", "page");
  });
});

describe("the phone's menu", () => {
  it("opens on the screen you're on, in its list or its foot, or on its first where it lists none", async () => {
    const user = userEvent.setup();
    for (const [at, name] of [
      ["/demo/jobs", /^Jobs/],
      ["/demo/compare?a=ahmed-25-coarse", /^Results/], // a screen its item leads to
      ["/demo/settings", /^Settings/],
      ["/demo/nowhere", /^Overview/],
    ] as const) {
      renderScreen(<AppLayout />, { path: "/demo/*", at, transport: demoTransport(undefined, 0) });
      await user.click(screen.getByRole("button", { name: "Open navigation" }));
      const menu = within(await screen.findByRole("dialog", { name: "Navigation" }));
      await waitFor(() => expect(menu.getByRole("link", { name }), at).toHaveFocus());
      cleanup();
    }
  });
});

describe("the Coming next list's item", () => {
  it("says what it will hold under its name, not only in a hover title out of reach of touch and the keyboard", async () => {
    const user = userEvent.setup();
    show();
    await user.click(fold());
    const note = sidebar().getByText("Zone repair, full-car pipeline, workbooks");
    expect(note).toBeVisible();
    expect(note.closest("[title]")).toBeNull();
  });
});
