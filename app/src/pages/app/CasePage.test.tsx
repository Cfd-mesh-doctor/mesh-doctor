// SPDX-License-Identifier: GPL-3.0-or-later
// A case's own page (/cases/:name): its results, its mesh and repair runs, its solve, its pictures and its A/B tests,
// each leading to the screen that has all of it; a case the engine doesn't have; a case you made, with what Mesh Doctor
// made from it; and an engine too old for a part's list, or one that fails, which leaves the other parts as they are.
// Its aero balance: its axles, set in a form (POST /cases/{case}/axles, API 1.28) or cleared, the demo's that can't be.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { demoTransport } from "@/demo/transport";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import { renderScreen } from "@/test/render";
import { CasePage } from "./CasePage";

/** An engine that answers each route in `answers` (its query left out), throws an EngineError given for one, and
 *  answers any other route, or one given as undefined, as one it lacks. */
function engine(answers: Record<string, unknown>): Transport {
  return {
    kind: "engine",
    scope: "test",
    request: async <T,>(_m: string, p: string) => {
      const route = p.split("?")[0]!;
      const a = answers[route];
      if (a === undefined) throw new EngineError("not-found", `no route ${route}`, 404);
      if (a instanceof EngineError) throw a;
      return structuredClone(a) as T;
    },
  };
}

/** Every list the page asks for, empty: a case you made, never repaired, solved or pictured. */
const EMPTY = {
  "/repairs": { items: [] }, "/jobs": { items: [] }, "/runs": { items: [] }, "/results": { items: [], waiting: [] },
  "/pictures": { items: [] }, "/abtests": { items: [] }, "/variants": { items: [] },
};

const open = (name: string, answers: Record<string, unknown>) =>
  renderScreen(<CasePage />, { path: "/app/cases/:name", at: `/app/cases/${name}`, transport: engine(answers) });

const href = (link: HTMLElement) => link.getAttribute("href");

const MINUS = String.fromCharCode(0x2212);

/** An engine as `engine`'s that keeps what it is asked (method, route, body) and takes a case's axles: POST
 *  /cases/{case}/axles puts them in its cases list, /axles/delete takes them out; or refuses both with `refuse`. */
function axlesEngine(answers: Record<string, unknown>, refuse?: EngineError) {
  const asked: { method: string; path: string; body?: unknown }[] = [];
  const cases = answers["/cases"] as { axles?: Record<string, unknown> };
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(method: string, p: string, body?: unknown) => {
      const route = p.split("?")[0]!;
      asked.push(body === undefined ? { method, path: route } : { method, path: route, body });
      const m = /^\/cases\/([^/]+)\/axles(\/delete)?$/.exec(route);
      if (method === "POST" && m) {
        if (refuse) throw refuse;
        const name = decodeURIComponent(m[1]!);
        if (m[2]) {
          delete cases.axles![name];
          return { case: name, deleted: true } as T;
        }
        cases.axles![name] = body;
        return { case: name, ...(body as object) } as T;
      }
      const a = answers[route];
      if (a === undefined) throw new EngineError("not-found", `no route ${route}`, 404);
      if (a instanceof EngineError) throw a;
      return structuredClone(a) as T;
    },
  };
  return { transport, posts: () => asked.filter((a) => a.method === "POST") };
}

/** A part's value, by its label. */
const valueOf = (part: HTMLElement, label: string) => within(part).getByText(label).nextElementSibling;

describe("a case's own page", () => {
  it("shows the demo's medium Ahmed body whole: its results, repair, run, pictures and A/B test, each a link on", async () => {
    renderScreen(<CasePage />, {
      path: "/demo/cases/:name", at: "/demo/cases/ahmed-25-medium", transport: demoTransport(undefined, 0),
    });
    expect(await screen.findByRole("heading", { level: 1, name: "ahmed-25-medium" })).toBeInTheDocument();
    expect(await screen.findByText(/^Made from the .+ template · .+ cells · recorded demo$/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Cases" }).map(href)).toEqual(["/demo/cases"]);

    // Its results over the judge's window, with its numbers.
    expect(href(await screen.findByRole("link", { name: "Its results" }))).toBe("/demo/results/ahmed-25-medium");
    expect(href(screen.getByRole("link", { name: "Compare…" }))).toBe("/demo/compare?a=ahmed-25-medium");
    expect(screen.getByText("Drag (N)")).toBeInTheDocument();
    expect(screen.getByText("L/D")).toBeInTheDocument();

    // Its repair run, to its report.
    const repairs = await screen.findByRole("list", { name: "Repair runs of ahmed-25-medium" });
    expect(href(within(repairs).getByRole("link", { name: "Report of ahmed25-medium-fix" })))
      .toBe("/demo/repairs/ahmed25-medium-fix/report");
    expect(screen.getByRole("button", { name: "Repair…" })).toBeInTheDocument();

    // Its solve run, and the pictures made of it.
    expect(href(await screen.findByRole("link", { name: "Its run" }))).toBe("/demo/solve/ahmed-25-medium");
    const sets = await screen.findByRole("list", { name: "Sets of pictures of ahmed-25-medium" });
    expect(href(within(sets).getByRole("link", { name: "Written time 2000" }))).toBe("/demo/pictures/ahmed-25-medium/2000");
    expect(within(sets).getByText("5 pictures")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Make pictures…" })).toBeInTheDocument();

    // The A/B test of its repair.
    const tests = await screen.findByRole("list", { name: "A/B tests of ahmed-25-medium" });
    expect(href(within(tests).getByRole("link", { name: "ahmed25-medium-fix" }))).toBe("/demo/abtests/ahmed25-medium-fix");
  });

  it("says when the engine has no such case, and leads back to Cases", async () => {
    open("gone", { ...EMPTY, "/cases": { items: ["wing"], cells: { wing: null } } });
    expect(await screen.findByText("No such case")).toBeInTheDocument();
    expect(screen.getByText("The engine's cases folder has no case named gone: it may have been renamed or deleted."))
      .toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Cases" }).map(href)).toEqual(["/app/cases", "/app/cases"]);
    expect(screen.queryByRole("heading", { name: "Mesh" })).not.toBeInTheDocument();
  });

  it("shows a case you made: what each part waits for, its transient plan, and the cases Mesh Doctor made from it", async () => {
    open("wing", {
      ...EMPTY,
      "/cases": {
        items: ["wing", "wing-copy", "wing-tr"], cells: { wing: 2_400_000, "wing-copy": 2_400_000, "wing-tr": null },
        made: { "wing-copy": { copyOf: "wing" }, "wing-tr": { transientOf: "wing" } }, results: { wing: "350", "wing-tr": null },
      },
    });
    expect(await screen.findByText(/^A case you made · .+ cells$/)).toBeInTheDocument();
    expect(await screen.findByText(/^No force history yet: a case shows its results once it has solved/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Its results" })).not.toBeInTheDocument();
    expect(await screen.findByText("Not repaired yet: a repair works on a copy, and leaves the case as it is.")).toBeInTheDocument();
    expect(screen.getByText(/^A case you made: solved in a terminal of your own, or as a copy/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Plan a transient run…" })).toBeInTheDocument();
    expect(href(screen.getByRole("link", { name: "wing-copy" }))).toBe("/app/cases/wing-copy");
    expect(href(screen.getByRole("link", { name: "wing-tr" }))).toBe("/app/cases/wing-tr");
    expect(screen.getByText("Copies of it, solved")).toBeInTheDocument();
    expect(screen.getByText("Transient runs of it")).toBeInTheDocument();
    // It has a result, so pictures of it can be made; nothing to A/B test until a repair has a verdict.
    expect(await screen.findByText("No pictures yet: a set shows cuts through its flow and its vortices.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Make pictures…" })).toBeInTheDocument();
    expect(await screen.findByText(/^No A\/B tests yet: one solves a repair run's original and repaired meshes/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Go to A/B tests" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Repair…" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("says which parts an older engine lacks and which failed, and shows the rest", async () => {
    open("wing", {
      ...EMPTY,
      "/cases": { items: ["wing"], cells: { wing: 52_000 } },
      "/repairs": new EngineError("timeout", "no answer in 10 s"),
      "/results": undefined, "/pictures": undefined, "/abtests": undefined,
    });
    expect(await screen.findByText("Repair runs didn't load. The engine took too long to answer.")).toBeInTheDocument();
    // An engine without GET /results, /pictures or /abtests says so with a 404, as for any route it lacks.
    expect(await screen.findByText("Your engine is older than results (API 1.23): update Mesh Doctor to see them here."))
      .toBeInTheDocument();
    expect(await screen.findByText("Your engine is older than pictures (API 1.17): update Mesh Doctor to see them here."))
      .toBeInTheDocument();
    expect(await screen.findByText("Your engine is older than A/B tests (API 1.3): update Mesh Doctor to see them here."))
      .toBeInTheDocument();
    expect(screen.getByText("52,000 cells")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Repair…" })).toBeInTheDocument();
    // GET /cases without axles: an engine older than the aero balance
    const balance = screen.getByRole("region", { name: "Aero balance" });
    expect(within(balance).getByText("Your engine is older than the aero balance (API 1.28): update Mesh Doctor to set its axles here."))
      .toBeInTheDocument();
    expect(within(balance).queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("a case's aero balance on its own page", () => {
  let scrolled: HTMLElement[] = [];
  afterEach(() => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    scrolled = [];
  });

  it("shows the demo's axles and the share on its front axle; its form gives the command, as the demo can't set them", async () => {
    const user = userEvent.setup();
    renderScreen(<CasePage />, {
      path: "/demo/cases/:name", at: "/demo/cases/ahmed-25-coarse", transport: demoTransport(undefined, 0),
    });
    const part = await screen.findByRole("region", { name: "Aero balance" });
    expect(await within(part).findByText("24.6 %")).toBeInTheDocument();
    expect(within(part).getByText("± 0.027 points")).toBeInTheDocument();
    expect(valueOf(part, "Front axle, x (m)")).toHaveTextContent(/^0$/);
    expect(valueOf(part, "Rear axle, x (m)")).toHaveTextContent(`${MINUS}1.044`);
    expect(valueOf(part, "Wheelbase (m)")).toHaveTextContent(/^1\.044$/);
    expect(valueOf(part, "Ground, z (m)")).toHaveTextContent(/^0$/);

    await user.click(within(part).getByRole("button", { name: "Change axles…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Axles of ahmed-25-coarse" }));
    expect(dialog.getByRole("img", { name: /^A car from the side, the flow coming from the left/ })).toBeInTheDocument();
    expect(dialog.getByLabelText("Front axle, x (m)")).toHaveValue("0");
    expect(dialog.getByLabelText("Ground, z (m)")).toHaveValue("");
    const wheelbase = dialog.getByLabelText("Wheelbase (m)");
    expect(wheelbase).toHaveValue("1.044");
    expect(wheelbase).toHaveAccessibleDescription(new RegExp(`^Its rear axle at x\\s=\\s${MINUS}1\\.044\\sm\\.$`));
    expect(dialog.getByText(/^The demo can't set a case's axles\./)).toBeInTheDocument();
    expect(dialog.getByText("meshdoctor axles ahmed-25-coarse --front 0 --wheelbase 1.044")).toBeInTheDocument();
    await user.clear(wheelbase);
    await user.type(wheelbase, "1.5");
    expect(dialog.getByText("meshdoctor axles ahmed-25-coarse --front 0 --wheelbase 1.5")).toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: "Clear its axles" })).not.toBeInTheDocument();
    await user.click(dialog.getAllByRole("button", { name: "Close" })[0]!); // the footer's, before the corner's
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("sets a case's axles in a form that says what each one is, and then shows them", async () => {
    const user = userEvent.setup();
    const e = axlesEngine({ ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 52_000 }, axles: {} } });
    renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/wing", transport: e.transport });
    const part = await screen.findByRole("region", { name: "Aero balance" });
    expect(within(part).getByText("Set where its axles are, and its results give how its downforce or lift splits between "
      + "them: the share on the front axle and its centre of pressure.")).toBeInTheDocument();
    await user.click(within(part).getByRole("button", { name: "Set axles…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Axles of wing" }));
    // No results yet, so no axes: the rear axle's place waits for them.
    expect(dialog.getByText("The rear axle's place shows once it has results: they say which way the flow runs."))
      .toBeInTheDocument();

    // Save says what it waits for; pressed, each field says what's wrong with it, and the first takes the focus.
    const save = dialog.getByRole("button", { name: "Save" });
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(save).toHaveAccessibleDescription("Give the front axle's place along the flow axis, in m.");
    const front = dialog.getByLabelText("Front axle (m)");
    expect(front).not.toHaveAttribute("aria-invalid");
    await user.click(save);
    expect(front).toHaveFocus();
    expect(front).toHaveAttribute("aria-invalid", "true");
    expect(front).toHaveAccessibleDescription("Give the front axle's place along the flow axis, in m.");
    const wheelbase = dialog.getByLabelText("Wheelbase (m)");
    expect(wheelbase).toHaveAccessibleDescription("Give the wheelbase, the distance between the axles, in m.");
    expect(dialog.getByLabelText("Ground (m)")).not.toHaveAttribute("aria-invalid");
    expect(save).toHaveAccessibleDescription("Fix what's marked above first.");

    await user.type(front, `${MINUS}0.2`);
    await user.type(wheelbase, "150");
    expect(wheelbase).toHaveAccessibleDescription("The wheelbase is more than 0 m and at most 100 m.");
    await user.clear(wheelbase);
    await user.type(wheelbase, "1.53");
    expect(wheelbase).toHaveAccessibleDescription("To its rear axle, downstream.");
    expect(save).not.toHaveAttribute("aria-disabled");
    expect(e.posts()).toEqual([]);
    await user.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(e.posts()).toEqual([{ method: "POST", path: "/cases/wing/axles", body: { front: -0.2, wheelbase: 1.53, ground: 0 } }]);

    // Asked again, the engine's cases list has them: the rear axle's place and the balance wait for its results.
    expect(await within(part).findByRole("button", { name: "Change axles…" })).toBeInTheDocument();
    expect(valueOf(part, "Front axle (m)")).toHaveTextContent(`${MINUS}0.2`);
    expect(valueOf(part, "Rear axle (m)")).toHaveTextContent("–");
    expect(valueOf(part, "Wheelbase (m)")).toHaveTextContent("1.53");
    expect(valueOf(part, "Ground (m)")).toHaveTextContent(/^0$/);
    expect(valueOf(part, "On the front axle")).toHaveTextContent("–");
    expect(within(part).getByText("Its results give its balance once it has solved.")).toBeInTheDocument();
  });

  it("clears a case's axles", async () => {
    const user = userEvent.setup();
    const e = axlesEngine({
      ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 52_000 }, axles: { wing: { front: 0.2, wheelbase: 1.53, ground: 0.01 } } },
    });
    renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/wing", transport: e.transport });
    const part = await screen.findByRole("region", { name: "Aero balance" });
    expect(valueOf(part, "Ground (m)")).toHaveTextContent("0.01");
    await user.click(within(part).getByRole("button", { name: "Change axles…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Axles of wing" }));
    expect(dialog.getByLabelText("Front axle (m)")).toHaveValue("0.2");
    expect(dialog.getByLabelText("Ground (m)")).toHaveValue("0.01");
    await user.click(dialog.getByRole("button", { name: "Clear its axles" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(e.posts()).toEqual([{ method: "POST", path: "/cases/wing/axles/delete" }]);
    expect(await within(part).findByRole("button", { name: "Set axles…" })).toBeInTheDocument();
  });

  it("says why the engine refused them, and keeps the form as it was", async () => {
    const user = userEvent.setup();
    const e = axlesEngine({ ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 52_000 }, axles: {} } },
      new EngineError("bad-request", "the wheelbase is too long for this case", 400));
    renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/wing", transport: e.transport });
    await user.click(await screen.findByRole("button", { name: "Set axles…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Axles of wing" }));
    await user.type(dialog.getByLabelText("Front axle (m)"), "0");
    await user.type(dialog.getByLabelText("Wheelbase (m)"), "99");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("the wheelbase is too long for this case");
    expect(dialog.getByLabelText("Wheelbase (m)")).toHaveValue("99");
    expect(e.posts()).toHaveLength(1);
  });

  it("is where a link to a case's axles leads: it scrolls itself into view once it is there", async () => {
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value(this: HTMLElement) {
        scrolled.push(this);
      },
    });
    const e = axlesEngine({ ...EMPTY, "/cases": { items: ["wing"], cells: { wing: 52_000 }, axles: {} } });
    renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/wing#axles", transport: e.transport });
    const part = await screen.findByRole("region", { name: "Aero balance" });
    expect(part).toHaveAttribute("id", "axles");
    expect(part).toHaveAttribute("tabindex", "-1");
    await waitFor(() => expect(scrolled).toEqual([part]));
  });
});
