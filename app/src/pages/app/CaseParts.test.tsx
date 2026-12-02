// SPDX-License-Identifier: GPL-3.0-or-later
// A case's forces per part (API 1.33) on its own page and its results page: the demo's, each part's drag and lift
// with its share, a half model's doubled for the whole car, its walls on opening it and the check against its run's
// total; pitzDaily's, a wall pushing each way with shares past 100 % and below 0, and no run to check it against;
// with your own engine, Work out forces per part starting a parts job and the card saying it is at work, and an engine
// older than it asking to be updated; on a phone, a card per part and the model's total; on its results page, at its
// foot, doubled as its numbers are, by the same switch.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import recorded from "@/demo/parts.json";
import { demoTransport } from "@/demo/transport";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import type { Job, Parts } from "@/engine/types";
import { stubPhone } from "@/test/phone";
import { renderScreen } from "@/test/render";
import { CasePage } from "./CasePage";
import { CaseResultsPage } from "./CaseResults";

const NBSP = "\u00a0";
const MINUS = "\u2212";
const docs = recorded as unknown as Record<string, Parts>;

const demoCase = (name: string) =>
  renderScreen(<CasePage />, { path: "/demo/cases/:name", at: `/demo/cases/${name}`, transport: demoTransport(undefined, 0) });

/** A table's body rows, each as its cells' text. */
const cells = (table: HTMLElement) =>
  within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));

/** The card's line under its title. */
const lineOf = (part: HTMLElement) => part.querySelector("h2")!.closest("div")!.nextElementSibling!.textContent;

/** Every list the page asks for, empty: a case you made, never repaired, solved or pictured. */
const EMPTY = {
  "/repairs": { items: [] }, "/runs": { items: [] }, "/results": { items: [], waiting: [] },
  "/pictures": { items: [] }, "/abtests": { items: [] }, "/variants": { items: [] },
};

/** A parts job of the wing. */
const partsJob = (state: Job["state"]) => ({
  schemaVersion: "1.0", id: `20261202-050000-parts-wing-${state}`, kind: "parts", name: "wing", state, runner: "local",
  params: { name: "wing" }, log: "x.log", created: new Date().toISOString(), started: new Date().toISOString(),
  finished: null,
}) as Job;

/** Your own engine with a solved case you made, the wing: its jobs as they are started (POST /jobs), what it was sent,
 *  and its forces per part not worked out yet. `kinds`: the jobs it runs. */
function wingEngine(kinds: string[]) {
  const jobs: Job[] = [];
  const posted: unknown[] = [];
  const answers: Record<string, unknown> = {
    ...EMPTY, "/": { apiVersion: kinds.includes("parts") ? "1.33" : "1.32", version: "0.5.0", jobKinds: kinds },
    "/cases": { items: ["wing"], cells: { wing: 2_400_000 }, results: { wing: "1500" } },
    "/parts/wing": new EngineError("not-found", "no forces per part of wing: a parts job works them out", 404),
    "/yplus/wing": new EngineError("not-found", "no y+ of wing: a yplus job works it out", 404),
  };
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(method: string, p: string, body?: unknown) => {
      const route = p.split("?")[0]!;
      if (method === "POST" && route === "/jobs") {
        posted.push(body);
        jobs.unshift(partsJob("running"));
        return structuredClone(jobs[0]) as T;
      }
      if (route === "/jobs") return { items: structuredClone(jobs) } as T;
      const a = answers[route];
      if (a === undefined) throw new EngineError("not-found", `no route ${route}`, 404);
      if (a instanceof EngineError) throw a;
      return structuredClone(a) as T;
    },
  };
  return { transport, posted };
}

describe("a case's forces per part", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("shows the demo's: its part's drag and lift with their shares, doubled for the whole car, and the check against its run", async () => {
    demoCase("ahmed-25-coarse");
    const table = await screen.findByRole("table", { name: "Forces per part of ahmed-25-coarse" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(
      ["Part", "Drag (N)", "Lift (N)", "CdA (m²)", "ClA (m²)", "Friction"]);
    // 15.2974 N of drag and 21.896 N of lift on the half, doubled; 16.3 % of its drag is friction
    expect(cells(table)).toEqual([
      ["ahmed 1 wall", `30.59100${NBSP}%`, `43.79100${NBSP}%`, "0.03174", "0.04543", `16.3${NBSP}%`],
      ["Model total", `30.59100${NBSP}%`, `43.79100${NBSP}%`, "0.03174", "0.04543", `16.3${NBSP}%`],
    ]);
    const part = table.closest("section")!;
    expect(within(part).getByText("Matches its run")).toBeInTheDocument();
    expect(lineOf(part)).toBe("1 part of 1 wall, guessed from their names · written time 2000 · a half model, doubled");
    // (text content with its no-break spaces read as spaces)
    expect(within(part).getByText(/^Checked against/)).toHaveTextContent("Checked against its run's own total force "
      + "group, forceCoeffs, at written time 2000: 30.59 N of drag and 43.79 N of lift, under 0.01 % from its parts' "
      + "sum.");
    expect(within(part).getByText(/^A half model:/)).toHaveTextContent("A half model: its forces, CdA and ClA are "
      + "doubled for the whole car, as its results are; its shares are as they are.");
    // the engine's own warning of its symmetry plane is that line; the ground is said apart, not counted
    expect(within(part).queryByRole("note")).not.toBeInTheDocument();
    expect(within(part).getByText(/^Not of the model: ground, /)).toBeInTheDocument();
    const again = within(part).getByRole("button", { name: "Work out again" });
    expect(again).toHaveAttribute("aria-disabled", "true");
    expect(again).toHaveAccessibleDescription("The demo can't work them out again: with your own engine paired, this "
      + "reads the case's latest result.");
  });

  it("opens a part to show its walls, each with its drag and lift, and closes it again", async () => {
    const user = userEvent.setup();
    demoCase("ahmed-25-medium");
    const table = await screen.findByRole("table", { name: "Forces per part of ahmed-25-medium" });
    const ahmed = within(table).getByRole("button", { name: "ahmed 1 wall" });
    expect(ahmed).toHaveAttribute("aria-expanded", "false");
    expect(within(table).queryByRole("list", { name: "Walls of ahmed" })).not.toBeInTheDocument();
    await user.click(ahmed);
    expect(ahmed).toHaveAttribute("aria-expanded", "true");
    const walls = within(table).getByRole("list", { name: "Walls of ahmed" });
    expect(ahmed).toHaveAttribute("aria-controls", walls.closest("td")!.id);
    expect(within(walls).getAllByRole("listitem").map((li) => li.textContent))
      .toEqual([`ahmed drag 29.05${NBSP}N · lift 36.75${NBSP}N`]);
    await user.click(ahmed);
    expect(within(table).queryByRole("list", { name: "Walls of ahmed" })).not.toBeInTheDocument();
  });

  it("gives a part pushing the other way a share below 0, past which the other's is over 100 %, and says when there's no run to check", async () => {
    demoCase("pitzDaily");
    const table = await screen.findByRole("table", { name: "Forces per part of pitzDaily" });
    const pitz = docs.pitzDaily!;
    expect(pitz.groups.map((g) => g.verticalShare)).toEqual([10.86, -9.858]);
    expect(cells(table).map((r) => r.slice(0, 3))).toEqual([
      ["upperWall 1 wall", `2.152e-439.6${NBSP}%`, `9.312e-41,086${NBSP}%`],
      ["lowerWall 1 wall", `3.286e-460.4${NBSP}%`, `${MINUS}8.455e-4${MINUS}986${NBSP}%`],
      ["Model total", `5.437e-4100${NBSP}%`, `8.577e-5100${NBSP}%`],
    ]);
    const part = table.closest("section")!;
    expect(lineOf(part)).toBe("2 parts of 2 walls, guessed from their names · written time 285");
    expect(within(part).getByText("Not checked against its run: it has no force history of this model at this time."))
      .toBeInTheDocument();
    expect(within(part).queryByText(/^A half model:/)).not.toBeInTheDocument();
    expect(within(part).queryByText(/its run$/)).not.toBeInTheDocument(); // no badge without a check
    // ClA in the engine's notes in the mono font, so it can't be read as CIA
    expect(within(part).getByText(/^No rhoInf in its settings:/).querySelector("[translate=no], .font-mono"))
      .toHaveTextContent(/^(CdA|ClA)$/);
  });

  it("with your own engine, Work out forces per part starts a parts job, then says it is at work, with its job", async () => {
    const user = userEvent.setup();
    const { transport, posted } = wingEngine(["solve", "yplus", "parts"]);
    renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/wing", transport });
    expect(await screen.findByText(/^Not worked out yet\. Work out forces per part runs OpenFOAM's forces on each /))
      .toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Work out forces per part" }));
    expect(posted).toEqual([{ kind: "parts", params: { name: "wing" } }]);
    const at = await screen.findByText(/^Being worked out at its latest result/);
    expect(at).toHaveTextContent(/^Being worked out at its latest result, started .+: see its job\.$/);
    expect(within(at).getByRole("link", { name: "its job" }))
      .toHaveAttribute("href", "/app/jobs?job=20261202-050000-parts-wing-running");
    expect(screen.getByRole("button", { name: "Work out forces per part" })).toHaveAccessibleDescription("They're being "
      + "worked out: they show here once done.");
  });

  it("asks an engine older than forces per part to be updated", async () => {
    const { transport } = wingEngine(["solve", "yplus"]);
    renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/wing", transport });
    expect(await screen.findByText("Your engine is older than forces per part (API 1.33): update Mesh Doctor to see "
      + "them here.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Work out forces per part" })).toHaveAccessibleDescription("Your engine "
      + "can't work them out yet: update it, as said above.");
  });

  it("on a phone gives each part as a card, with its walls under Its walls, then the model's total", async () => {
    stubPhone();
    demoCase("ahmed-25-coarse");
    const list = await screen.findByRole("list", { name: "Forces per part of ahmed-25-coarse" });
    const [ahmed, total] = within(list).getAllByRole("listitem").filter((li) => li.parentElement === list);
    // (text content with its no-break spaces read as spaces)
    expect(ahmed).toHaveTextContent(/^ahmed ?1 wallDrag30\.59 N100 %Lift43\.79 N100 %/);
    expect(ahmed).toHaveTextContent("CdA 0.03174 m² · ClA 0.04543 m² · friction 16.3 % of its drag");
    expect(within(ahmed!).getByText("Its walls")).toBeInTheDocument();
    expect(total).toHaveTextContent(/^Model total ?its parts' sumDrag30\.59 N100 %Lift43\.79 N100 %/);
    expect(within(total!).queryByText("Its walls")).not.toBeInTheDocument();
  });

  it("on its results page stands at its foot, doubled as its numbers are, by the same switch", async () => {
    const user = userEvent.setup();
    renderScreen(<CaseResultsPage />, {
      path: "/demo/results/:name", at: "/demo/results/ahmed-25-coarse", transport: demoTransport(undefined, 0),
    });
    expect(await screen.findByText("0.03344 m²")).toBeInTheDocument(); // its CdA, doubled for the whole body
    const table = await screen.findByRole("table", { name: "Forces per part of ahmed-25-coarse" });
    expect(cells(table)[1]!.slice(0, 2)).toEqual(["Model total", `30.59100${NBSP}%`]);
    await user.click(screen.getByRole("checkbox", { name: /^Double it for the whole car/ }));
    expect(cells(table)[1]!.slice(0, 2)).toEqual(["Model total", `15.3100${NBSP}%`]);
    const part = table.closest("section")!;
    expect(lineOf(part)).toBe("1 part of 1 wall, guessed from their names · written time 2000");
    // the engine's warning of its symmetry plane says the forces are the half's, as they are now
    expect(within(within(part).getByRole("note")).getByRole("listitem")).toHaveTextContent(/^Its mesh has a symmetry plane/);
    expect(screen.queryByText(/^Worked out at iteration/)).not.toBeInTheDocument(); // of 2,000, where its window ends
  });
});
