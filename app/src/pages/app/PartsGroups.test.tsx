// SPDX-License-Identifier: GPL-3.0-or-later
// A case's walls grouped into parts from its Forces per part (POST /parts/{case}/groups, API 1.33): the demo's, which
// shows what a part takes as it is typed and the command that keeps it, but can't keep one; with your own engine, the
// dialog started from the parts guessed from the walls' names, a part added, moved and removed, Save sending it and
// the card grouped by it at once; what's wrong said at its field, with the focus on the first; and Back to guessed
// parts clearing it.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import recorded from "@/demo/parts.json";
import { demoTransport } from "@/demo/transport";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import type { Parts } from "@/engine/types";
import { renderScreen } from "@/test/render";
import { CasePage } from "./CasePage";

const docs = recorded as unknown as Record<string, Parts>;
const base = docs["ahmed-25-coarse"]!;
const WALLS = ["fw_main", "fw_flap", "rw_main", "body", "wheel_fl"];

/** The car's forces per part, grouped as guessed from its walls' names, or as set (Front wing by fw*, Body, Wheels). */
function carParts(grouping: "set" | "guessed"): Parts {
  const wall = base.patches.find((p) => p.model)!;
  const parts: [string, string[], string[]][] = grouping === "set"
    ? [["Front wing", ["fw*"], ["fw_main", "fw_flap"]], ["Body", ["body"], ["body"]], ["Wheels", ["wheel_fl"], ["wheel_fl"]],
       ["rw_main", ["rw_main"], ["rw_main"]]]
    : [["Front wing", ["fw_main", "fw_flap"], ["fw_main", "fw_flap"]], ["Rear wing", ["rw_main"], ["rw_main"]],
       ["Wheels", ["wheel_fl"], ["wheel_fl"]], ["body", ["body"], ["body"]]];
  return {
    ...structuredClone(base), case: "car", grouping,
    patches: [...WALLS.map((name) => ({ ...wall, name })), ...base.patches.filter((p) => !p.model)],
    groups: parts.map(([name, patterns, patches]) => ({ ...base.groups[0]!, name, patterns, patches })),
  };
}

/** Your own engine with a solved car whose forces per part are worked out: what it was sent to group them, which
 *  groups them as set (or as guessed again, cleared) at once. */
function carEngine(grouping: "set" | "guessed" = "guessed") {
  const posted: { route: string; body: unknown }[] = [];
  let now = grouping;
  const answers: Record<string, unknown> = {
    "/repairs": { items: [] }, "/runs": { items: [] }, "/results": { items: [], waiting: [] },
    "/pictures": { items: [] }, "/abtests": { items: [] }, "/variants": { items: [] }, "/jobs": { items: [] },
    "/": { apiVersion: "1.33", version: "0.5.0", jobKinds: ["solve", "yplus", "parts"] },
    "/cases": { items: ["car"], cells: { car: 12_400_000 }, results: { car: "1500" } },
    "/yplus/car": new EngineError("not-found", "no y+ of car: a yplus job works it out", 404),
  };
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(method: string, p: string, body?: unknown) => {
      const route = p.split("?")[0]!;
      if (method === "POST" && route.startsWith("/parts/car/groups")) {
        posted.push({ route, body });
        const cleared = route.endsWith("/delete");
        now = cleared ? "guessed" : "set";
        return (cleared ? { case: "car", deleted: true } : { case: "car", ...(body as object) }) as T;
      }
      if (route === "/parts/car") return carParts(now) as T;
      const a = answers[route];
      if (a === undefined) throw new EngineError("not-found", `no route ${route}`, 404);
      if (a instanceof EngineError) throw a;
      return structuredClone(a) as T;
    },
  };
  return { transport, posted };
}

/** The card's line under its title. */
const lineOf = (part: HTMLElement) => part.querySelector("h2")!.closest("div")!.nextElementSibling!.textContent;

async function openCar(grouping: "set" | "guessed" = "guessed") {
  const user = userEvent.setup();
  const engine = carEngine(grouping);
  renderScreen(<CasePage />, { path: "/app/cases/:name", at: "/app/cases/car", transport: engine.transport });
  const table = await screen.findByRole("table", { name: "Forces per part of car" });
  await user.click(screen.getByRole("button", { name: "Group its walls…" }));
  const dialog = await screen.findByRole("dialog", { name: "Parts of car" });
  return { user, ...engine, table, dialog };
}

const name = (n: number) => screen.getByLabelText(`Name of part ${n}`);
const patterns = (n: number) => screen.getByLabelText(`Walls or patterns of part ${n}`);

describe("a case's walls grouped into parts", () => {
  it("in the demo shows what a part takes as it is typed and the command that keeps it, but can't keep one", async () => {
    const user = userEvent.setup();
    renderScreen(<CasePage />, {
      path: "/demo/cases/:name", at: "/demo/cases/ahmed-25-coarse", transport: demoTransport(undefined, 0),
    });
    await screen.findByRole("table", { name: "Forces per part of ahmed-25-coarse" });
    await user.click(screen.getByRole("button", { name: "Group its walls…" }));
    const dialog = await screen.findByRole("dialog", { name: "Parts of ahmed-25-coarse" });
    // its one wall is a part of its own, as guessed: an empty part to start with
    expect(name(1)).toHaveValue("");
    expect(patterns(1)).toHaveAccessibleDescription("Its walls' names, or patterns on them: * for any characters, ? for one.");
    expect(within(dialog).getByText("Each wall no part takes is a part of its own: ahmed.")).toBeInTheDocument();
    await user.type(name(1), "Body");
    await user.type(patterns(1), "AHM*");
    expect(patterns(1)).toHaveAccessibleDescription("Takes 1 wall: ahmed.");
    expect(within(dialog).getByText("Every wall is in a part: 1 wall.")).toBeInTheDocument();
    expect(within(dialog).getByText(/^The demo can't keep a grouping\./)).toBeInTheDocument();
    expect(within(dialog).getByText(
      `printf '%s' '{"groups":[{"name":"Body","patterns":["AHM*"]}]}' | meshdoctor parts ahmed-25-coarse --set-groups /dev/stdin`,
    )).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    await user.click(within(dialog).getAllByRole("button", { name: "Close" })[0]!); // (the other is the corner's)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("with your own engine starts from the guessed parts, adds, moves and removes one, and Save groups the card by it", async () => {
    const { user, posted, table } = await openCar();
    // the guessed parts, but body, a lone wall that is a part of its own anyway
    expect([1, 2, 3].map((n) => [name(n), patterns(n)].map((x) => (x as HTMLInputElement).value))).toEqual([
      ["Front wing", "fw_main, fw_flap"], ["Rear wing", "rw_main"], ["Wheels", "wheel_fl"],
    ]);
    expect(screen.queryByLabelText("Name of part 4")).not.toBeInTheDocument();
    expect(screen.getByText("Each wall no part takes is a part of its own: body.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back to guessed parts" })).not.toBeInTheDocument();

    await user.clear(patterns(1));
    await user.type(patterns(1), "fw*");
    expect(patterns(1)).toHaveAccessibleDescription("Takes 2 walls: fw_main, fw_flap.");
    // a part added: the focus on its name
    await user.click(screen.getByRole("button", { name: "Add a part" }));
    expect(name(4)).toHaveFocus();
    await user.type(name(4), "Body");
    await user.type(patterns(4), "body, *_main");
    expect(patterns(4)).toHaveAccessibleDescription("Takes 1 wall: body; 2 walls its patterns fit are taken by a part above.");
    expect(screen.getByText("Every wall is in a part: 5 walls.")).toBeInTheDocument();
    // moved up above Wheels, the focus kept on the button pressed; the first part can't go up
    const up = screen.getByRole("button", { name: "Move Body up" });
    await user.click(up);
    expect(name(3)).toHaveValue("Body");
    expect(screen.getByRole("button", { name: "Move Body up" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Move Front wing up" })).toHaveAttribute("aria-disabled", "true");
    // Rear wing removed, the focus on the next part's name: Body takes its wall now, as no part above takes it
    await user.click(screen.getByRole("button", { name: "Remove Rear wing" }));
    expect(name(2)).toHaveValue("Body");
    expect(name(2)).toHaveFocus();
    expect(screen.getByText("Every wall is in a part: 5 walls.")).toBeInTheDocument();
    expect(patterns(2)).toHaveAccessibleDescription("Takes 2 walls: rw_main, body; 1 wall its patterns fit is taken by a part above.");

    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(posted).toEqual([{ route: "/parts/car/groups", body: { groups: [
      { name: "Front wing", patterns: ["fw*"] }, { name: "Body", patterns: ["body", "*_main"] },
      { name: "Wheels", patterns: ["wheel_fl"] },
    ] } }]);
    // the card asks again, grouped by it at once
    const part = table.closest("section")!;
    await waitFor(() => expect(lineOf(part)).toMatch(/^4 parts of 5 walls, as grouped for it · /));
    expect(within(table).getByRole("button", { name: "Body 1 wall" })).toBeInTheDocument();
  });

  it("says what's wrong at its field, and Save puts the focus on the first, sending nothing", async () => {
    const { user, posted } = await openCar();
    await user.click(screen.getByRole("button", { name: "Add a part" }));
    await user.type(patterns(4), "nose*");
    // its name isn't typed yet, so its field doesn't say so: Save does
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(save).toHaveAccessibleDescription("Part 4: give it a name.");
    expect(name(4)).not.toHaveAttribute("aria-invalid");
    await user.type(name(3), "s"); // Wheelss: fine
    await user.clear(name(2));
    await user.type(name(2), "front WING");
    expect(name(2)).toHaveAccessibleDescription("Another part is named front WING.");
    expect(save).toHaveAccessibleDescription("Fix what's marked above first.");
    await user.click(save);
    expect(name(2)).toHaveFocus();
    expect(name(4)).toHaveAttribute("aria-invalid", "true");
    expect(name(4)).toHaveAccessibleDescription("Give it a name.");
    expect(posted).toEqual([]);
    expect(screen.getByRole("dialog", { name: "Parts of car" })).toBeInTheDocument();
  });

  it("with a grouping set, Back to guessed parts clears it", async () => {
    const { user, posted, table } = await openCar("set");
    expect(lineOf(table.closest("section")!)).toMatch(/, as grouped for it · /);
    // set parts as they are, Front wing by fw*; rw_main, a lone wall, not among them
    expect(patterns(1)).toHaveValue("fw*");
    expect(screen.queryByLabelText("Name of part 4")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to guessed parts" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(posted).toEqual([{ route: "/parts/car/groups/delete", body: undefined }]);
    await waitFor(() => expect(lineOf(table.closest("section")!)).toMatch(/, guessed from their names · /));
  });
});
