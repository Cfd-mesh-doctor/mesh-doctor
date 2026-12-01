// SPDX-License-Identifier: GPL-3.0-or-later
// A case's own page (/cases/:name): its results, its mesh and repair runs, its solve, its pictures and its A/B tests,
// each leading to the screen that has all of it; a case the engine doesn't have; a case you made, with what Mesh Doctor
// made from it; and an engine too old for a part's list, or one that fails, which leaves the other parts as they are.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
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
  });
});
