// SPDX-License-Identifier: GPL-3.0-or-later
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DEMO_TEMPLATES, demoTransport } from "@/demo/transport";
import type { Transport } from "@/engine/client";
import { EngineError, explain } from "@/engine/errors";
import type { Job, MachineInfo } from "@/engine/types";
import { savePairing } from "@/engine/pairing";
import { renderScreen } from "@/test/render";
import {
  OLD_ENGINE_CASES, caseStep, changedSettings, checkCaseName, checkSetting, newCaseCommand, rangeText, settingsOf,
  settingsText, suggestName, takenCaseNames, withUnit, type TemplateSetting,
} from "./caseStart";
import { Solve } from "./Solve";

const [AHMED, WHEEL] = DEMO_TEMPLATES.items as [typeof DEMO_TEMPLATES.items[0], typeof DEMO_TEMPLATES.items[0]];
const job = (name: string, state: Job["state"], kind: Job["kind"] = "case") =>
  ({ id: `20261123-120000-${kind}-${name}-ab12`, kind, name, state, params: {} }) as Job;
const MACHINE: MachineInfo = { cpus: 8, cores: 4, memoryMb: 16_000, ramLimitMb: null };

describe("a new case's name and command", () => {
  it("is the template's first word and the size, or the template's name when it has one size, then -2, -3…", () => {
    expect(suggestName(AHMED, "coarse", new Set())).toBe("ahmed-coarse");
    expect(suggestName(AHMED, "coarse", new Set(["ahmed-coarse", "ahmed-coarse-2"]))).toBe("ahmed-coarse-3");
    expect(suggestName(WHEEL, "medium", new Set(["wing"]))).toBe("wheel-wing");
  });

  it("can't be a case's, or that of a new case being made; one that stopped is made again", () => {
    const jobs = [job("a1", "running"), job("a2", "failed"), job("a3", "cancelled"), job("a4", "done"), job("r", "failed", "repair")];
    expect([...takenCaseNames(["wing"], jobs)].sort()).toEqual(["a1", "a2", "a3", "a4", "wing"]); // a repair's isn't a case
    expect(checkCaseName("wing", ["wing"], jobs).problem).toMatch(/A case with this name exists already/);
    expect(checkCaseName("a1", [], jobs).problem).toMatch(/is being made now/);
    expect(checkCaseName("a2", [], jobs)).toEqual({ problem: null, again: jobs[1] });
    expect(checkCaseName("a3", [], jobs).again).toBe(jobs[2]);
    expect(checkCaseName("a4", [], jobs)).toEqual({ problem: null, again: null }); // gone from Cases: the engine decides
    expect(checkCaseName("", [], jobs).problem).toMatch(/Give the new case a name/);
    for (const bad of ["my case", ".x", "a/b"]) expect(checkCaseName(bad, [], jobs).problem, bad).toMatch(/Use only letters/);
  });

  it("is meshdoctor new in a terminal, with the size when it isn't the template's own", () => {
    expect(newCaseCommand(AHMED, "medium", "ahmed")).toBe("meshdoctor new ahmed-body ahmed");
    expect(newCaseCommand(AHMED, "fine", "ahmed")).toBe("meshdoctor new ahmed-body ahmed --size fine");
  });

  it("has each setting that differs from the template's own: as its option in the command, and in the name", () => {
    expect(newCaseCommand(WHEEL, "medium", "w", { aoa: 8, clearance: 35 })).toBe("meshdoctor new wheel-wing w --aoa 8 --clearance 35");
    expect(newCaseCommand(WHEEL, "medium", "w", {})).toBe("meshdoctor new wheel-wing w");
    expect(suggestName(WHEEL, "medium", new Set(), { aoa: 8 })).toBe("wheel-wing-aoa8");
    expect(suggestName(WHEEL, "medium", new Set(["wheel-wing-speed20-aoa7.5"]), { speed: 20, aoa: 7.5 }))
      .toBe("wheel-wing-speed20-aoa7.5-2");
    expect(checkCaseName("wheel-wing-speed20-aoa7.5", [], []).problem).toBeNull();     // a name the engine takes
  });

  it("is made in steps the Jobs screen says in plain words", () => {
    expect(caseStep("snappyHexMesh: adding layers")).toBe("Adding layers at the walls (snappyHexMesh)");
    expect(caseStep("geometry")).toBe("Making the geometry");
    expect(caseStep("something new")).toBe("something new");
    expect(caseStep(null)).toBeNull();
  });

  it("that's taken is explained in plain words", () => {
    const e = new EngineError("exists", "a case named wing exists already; pick another name (a case you made is never changed)", 409);
    expect(explain(e)).toMatchObject({ title: "A case with that name already exists" });
  });
});

describe("a template's settings", () => {
  const [SPEED, AOA] = settingsOf(WHEEL) as [TemplateSetting, TemplateSetting];
  const ALL = { speed: 20, aoa: 6, clearance: 35, sink: 5 };

  it("are each a number within its range, said as the engine says it", () => {
    expect([withUnit(20, "m/s"), withUnit(8, "°"), rangeText(SPEED), rangeText(AOA)])
      .toEqual(["20\u00a0m/s", "8°", "5 to 40\u00a0m/s", "0 to 15°"]);
    expect(checkSetting(SPEED, "20")).toEqual({ value: 20, problem: null });
    expect(checkSetting(AOA, " 7.5 ")).toEqual({ value: 7.5, problem: null });
    expect(checkSetting(AOA, ".5")).toEqual({ value: 0.5, problem: null });
    expect(checkSetting(SPEED, "50")).toEqual({ value: 50, problem: "Speed is 5 to 40\u00a0m/s, not 50\u00a0m/s." });
    expect(checkSetting(AOA, "16").problem).toBe("Wing angle is 0 to 15°, not 16°.");
    for (const typed of ["", "7,5", "1e1", "0x10", "fast", "-"]) {
      expect(checkSetting(AOA, typed), typed).toEqual({ value: null, problem: "Give the wing angle as a number, 0 to 15°." });
    }
  });

  it("that differ from the template's own are said in words, and none of a template an older engine lists", () => {
    expect(changedSettings(settingsOf(WHEEL), ALL)).toEqual({ speed: 20, clearance: 35 });
    expect(changedSettings(settingsOf(WHEEL), { aoa: null, sink: 3, camber: 2 })).toEqual({ sink: 3 });  // its own only
    expect(settingsText(settingsOf(WHEEL), ALL)).toBe("speed 20\u00a0m/s, ground clearance 35\u00a0mm");
    expect(settingsText(settingsOf(WHEEL), { aoa: 8 })).toBe("wing angle 8°");
    expect(settingsText(settingsOf(WHEEL), { speed: 15, aoa: 6 })).toBeNull();                       // the template's own
    expect(settingsText(settingsOf(WHEEL), undefined)).toBeNull();
    expect(settingsOf(AHMED)).toEqual([]);
    expect(settingsOf({})).toEqual([]);                  // as an engine before API 1.27 lists a template: no settings
    expect(settingsText(settingsOf({}), ALL)).toBeNull();
  });
});

/** Your own engine, paired: its templates (none: older than API 1.5), cases, jobs and a 16 GB computer. */
/** The cells of the Ahmed body's meshes, for what GET /disk/case says each takes (API 1.12). */
const CELLS: Record<string, number> = { coarse: 480_000, medium: 836_000, fine: 1_570_000 };

function ownEngine({ jobs = [], templates = true, refuse, disk }: {
  /** false: none, as from an engine before API 1.5; "no settings": as an engine before API 1.27 lists them */
  jobs?: Job[]; templates?: boolean | "no settings"; refuse?: EngineError;
  /** the MB free GET /disk/case says (API 1.12): nothing, as an older engine, unless given */
  disk?: number;
} = {}) {
  savePairing({ engine: "http://localhost:8765", key: "TestKey_0123456789abcdefghijklmnopqrstuvwxy", paired: "2026-11-22T12:00:00Z" });
  const posted: unknown[] = [];
  const asked: string[] = [];
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(method: string, path: string, body?: unknown) => {
      const route = path.split("?")[0]!;
      if (method === "POST" && route === "/jobs") {
        posted.push(body);
        if (refuse) throw refuse;
        const p = (body as { params: { name: string } }).params;
        return { ...job(p.name, "queued"), params: p } as T;
      }
      if (route === "/templates" && templates) {
        const list = structuredClone(DEMO_TEMPLATES) as { items: Partial<typeof DEMO_TEMPLATES.items[0]>[] };
        if (templates === "no settings") for (const t of list.items) delete t.settings;
        return list as T;
      }
      if (route === "/cases") return { items: ["wing", "ahmed-medium"], cells: { wing: 12_225, "ahmed-medium": 836_000 } } as T;
      if (route === "/jobs") return { items: jobs } as T;
      if (route === "/machine") return MACHINE as T;
      if (route === "/disk/case" && disk != null) {     // its mesh and the sets beside it, as the engine counts them
        asked.push(path);
        const cells = CELLS[new URLSearchParams(path.split("?")[1]).get("size") ?? "medium"] ?? 0;
        return { needMb: Math.ceil(cells * 0.14 / 1024 * 1.03), freeMb: disk, keepMb: 1024, folder: "cases" } as T;
      }
      throw new EngineError("not-found", "no such API route", 404);
    },
  };
  return { ...renderScreen(<Solve />, { path: "/app/solve", transport }), posted, asked };
}

const dialog = () => within(screen.getByRole("dialog"));
const nameBox = () => dialog().getByRole("textbox", { name: "Name of the new case" });
async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "New case…" }));
  await dialog().findByRole("combobox", { name: "Template" });
}

describe("New case on the Solve screen", () => {
  it("suggests a name from the template and its size, says what the mesh needs, then makes it and opens its job", async () => {
    const user = userEvent.setup();
    const { posted, router } = ownEngine();
    await openDialog(user);
    expect(dialog().getByRole("heading", { name: "New case" })).toBeInTheDocument();
    expect(dialog().getByRole("combobox", { name: "Template" })).toHaveValue("ahmed-body");
    expect(dialog().getByText(/^The standard test shape for car aerodynamics/)).toBeInTheDocument();
    expect(dialog().getByRole("radio", { name: "Medium" })).toBeChecked();
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "About 0.84 M cells: the accuracy check's mesh, with drag within 2 % of the wind tunnel's.");
    expect(nameBox()).toHaveValue("ahmed-medium-2");                     // ahmed-medium is a case already
    expect(screen.getByRole("dialog")).toHaveTextContent("Its mesh needs about 1.8 GB of memory; your engine's computer has 15.6 GB.");

    await user.click(dialog().getByRole("radio", { name: "Coarse" }));
    expect(dialog().getByRole("radio", { name: "Coarse" })).toBeChecked();
    expect(dialog().getByRole("radio", { name: "Medium" })).not.toBeChecked();
    expect(nameBox()).toHaveValue("ahmed-coarse");
    expect(screen.getByRole("dialog")).toHaveTextContent("About 0.48 M cells: for a quick look");
    await user.click(dialog().getByRole("button", { name: "Make case" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/app/jobs"));
    expect(posted).toEqual([{ kind: "case", params: { template: "ahmed-body", size: "coarse", name: "ahmed-coarse", replace: false } }]);
    expect(router.state.location.search).toBe(`?job=${encodeURIComponent(job("ahmed-coarse", "queued").id)}`);
  });

  it("gives the wheel and wing its one mesh, and the template's name", async () => {
    const user = userEvent.setup();
    ownEngine();
    await openDialog(user);
    await user.selectOptions(dialog().getByRole("combobox", { name: "Template" }), "wheel-wing");
    expect(dialog().queryByRole("radiogroup", { name: "Mesh" })).toBeNull();
    expect(screen.getByRole("dialog")).toHaveTextContent("About 0.92 M cells: the template's tested mesh.");
    expect(nameBox()).toHaveValue("wheel-wing");
  });

  it("gives the wheel and wing's settings, each at the template's own, and the ones changed in the name and the job", async () => {
    const user = userEvent.setup();
    const { posted } = ownEngine();
    await openDialog(user);
    expect(dialog().queryByRole("group", { name: "Settings" })).toBeNull();                 // the Ahmed body has none
    await user.selectOptions(dialog().getByRole("combobox", { name: "Template" }), "wheel-wing");
    const group = within(dialog().getByRole("group", { name: "Settings" }));
    expect(group.getAllByRole("textbox").map((f) => (f as HTMLInputElement).value)).toEqual(["15", "6", "50", "5"]);
    expect(["Speed", "Wing angle", "Ground clearance", "Tyre sink"].map((n) => group.getByRole("textbox", { name: n })))
      .toEqual(group.getAllByRole("textbox"));
    const angle = group.getByRole("textbox", { name: "Wing angle" });
    expect(angle).toHaveAccessibleDescription(
      "0 to 15°; the template's own is 6°. The wing's angle of attack: its trailing edge raised above its leading edge.");
    const own = group.getByRole("button", { name: "The template's own values" });
    expect(own).toBeDisabled();
    await user.clear(angle);
    await user.type(angle, "16");
    expect(angle).toHaveAccessibleDescription("Wing angle is 0 to 15°, not 16°.");
    expect(angle).toHaveAttribute("aria-invalid", "true");
    const make = dialog().getByRole("button", { name: "Make case" });
    expect(make).toHaveAttribute("aria-disabled", "true");
    expect(make).toHaveAccessibleDescription("Fix what's marked above first.");
    await user.click(make);
    expect(angle).toHaveFocus();
    expect(posted).toEqual([]);
    await user.clear(angle);
    await user.type(angle, "8");
    const clearance = group.getByRole("textbox", { name: "Ground clearance" });
    await user.clear(clearance);
    await user.type(clearance, "35");
    expect(nameBox()).toHaveValue("wheel-wing-aoa8-clearance35");
    expect(own).toBeEnabled();
    await user.click(make);
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ kind: "case", params: {
      template: "wheel-wing", size: "medium", name: "wheel-wing-aoa8-clearance35", replace: false,
      settings: { aoa: 8, clearance: 35 },
    } });
  });

  it("puts the settings back to the template's own, and another template starts from its own", async () => {
    const user = userEvent.setup();
    ownEngine();
    await openDialog(user);
    const template = dialog().getByRole("combobox", { name: "Template" });
    await user.selectOptions(template, "wheel-wing");
    const speed = () => dialog().getByRole("textbox", { name: "Speed" });
    await user.clear(speed());
    await user.type(speed(), "20");
    expect(nameBox()).toHaveValue("wheel-wing-speed20");
    await user.click(dialog().getByRole("button", { name: "The template's own values" }));
    expect(speed()).toHaveValue("15");
    expect(nameBox()).toHaveValue("wheel-wing");
    await user.clear(speed());
    await user.type(speed(), "30");
    await user.selectOptions(template, "ahmed-body");
    await user.selectOptions(template, "wheel-wing");
    expect(speed()).toHaveValue("15");
  });

  it("makes a case as it is, without settings, from a template an engine before API 1.27 lists", async () => {
    const user = userEvent.setup();
    const { posted } = ownEngine({ templates: "no settings" });
    await openDialog(user);
    await user.selectOptions(dialog().getByRole("combobox", { name: "Template" }), "wheel-wing");
    expect(dialog().queryByRole("group", { name: "Settings" })).toBeNull();
    await user.click(dialog().getByRole("button", { name: "Make case" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ kind: "case", params: { template: "wheel-wing", size: "medium", name: "wheel-wing", replace: false } });
  });

  it("won't take a case's name, and makes again a new case that failed, replacing what it left", async () => {
    const user = userEvent.setup();
    const { posted } = ownEngine({ jobs: [job("ahmed-coarse", "failed")] });
    await openDialog(user);
    await user.click(dialog().getByRole("radio", { name: "Coarse" }));
    expect(nameBox()).toHaveValue("ahmed-coarse-2");                    // the failed one's name isn't suggested
    await user.clear(nameBox());
    await user.type(nameBox(), "wing");
    expect(nameBox()).toHaveAccessibleDescription("A case with this name exists already. Pick another name.");
    const make = dialog().getByRole("button", { name: "Make case" });
    // Greyed out, but in the Tab order, saying why; pressed, it puts the focus on the name to fix.
    expect(make).toHaveAttribute("aria-disabled", "true");
    expect(make).toHaveAccessibleDescription("Fix what's marked above first.");
    await user.click(make);
    expect(nameBox()).toHaveFocus();
    await user.clear(nameBox());
    await user.type(nameBox(), "ahmed-coarse");
    expect(nameBox()).toHaveAccessibleDescription(
      "A new case with this name failed before its mesh was made. Making it again deletes what it left first.");
    await user.click(dialog().getByRole("button", { name: "Make it again" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ kind: "case", params: { name: "ahmed-coarse", size: "coarse", replace: true } });
  });

  it("shows what the engine refuses in plain words, and stays open", async () => {
    const user = userEvent.setup();
    ownEngine({ refuse: new EngineError("exists", "a case named ahmed-medium-2 exists already; pick another name (a case you made is never changed)", 409) });
    await openDialog(user);
    await user.click(dialog().getByRole("button", { name: "Make case" }));
    expect(await dialog().findByText("A case with that name already exists")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("tells an engine older than templates to update", async () => {
    const user = userEvent.setup();
    ownEngine({ templates: false });
    await user.click(screen.getByRole("button", { name: "New case…" }));
    expect(await dialog().findByText((_, el) => el?.tagName === "P" && el.textContent === OLD_ENGINE_CASES.replace(/`/g, "")))
      .toBeInTheDocument();
    expect(dialog().getByText("git pull").tagName).toBe("CODE");
    expect(dialog().getAllByRole("button", { name: "Close" })).toHaveLength(2);    // the corner's and the footer's
    expect(dialog().queryByRole("button", { name: "Make case" })).toBeNull();
  });

  it("in the demo, gives the command that makes the same case in a terminal", async () => {
    const user = userEvent.setup();
    renderScreen(<Solve />, { path: "/demo/solve", transport: demoTransport(undefined, 0) });
    await openDialog(user);
    await user.click(dialog().getByRole("radio", { name: "Fine" }));
    const name = (nameBox() as HTMLInputElement).value;
    expect(name).toBe("ahmed-fine");
    expect(dialog().getByRole("button", { name: `Copy “meshdoctor new ahmed-body ${name} --size fine”` })).toBeInTheDocument();
    expect(dialog().queryByRole("button", { name: "Make case" })).toBeNull();
    // ...with the settings that differ from the template's own, each as its option
    await user.selectOptions(dialog().getByRole("combobox", { name: "Template" }), "wheel-wing");
    const sink = dialog().getByRole("textbox", { name: "Tyre sink" });
    await user.clear(sink);
    await user.type(sink, "3");
    expect(dialog().getByRole("button", { name: "Copy “meshdoctor new wheel-wing wheel-wing-sink3 --sink 3”" })).toBeInTheDocument();
    await user.clear(sink);
    await user.type(sink, "30");                                          // none for settings the engine won't take
    expect(dialog().queryByRole("button", { name: /^Copy “meshdoctor new/ })).toBeNull();
  });
});

describe("what a new case takes on the disk", () => {
  it("says what its mesh and the sets beside it take on the disk the cases are on, for the size picked", async () => {
    const user = userEvent.setup();
    const { asked } = ownEngine({ disk: 1100 });
    await openDialog(user);
    // The medium mesh: 118 MB, more than 1.1 GB free can give with the 1 GB the engine keeps.
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("Its mesh needs about 118 MB of disk space, more "
      + "than the disk the cases are on can give: it has 1.1 GB free, and the engine keeps 1.0 GB of that for everything "
      + "else. Delete runs or results you no longer need: the engine refuses a case that won't fit."));
    expect(asked).toContain("/disk/case?template=ahmed-body&size=medium");
    await user.click(dialog().getByRole("radio", { name: "Coarse" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent(
      "Its mesh needs about 68 MB of disk space; the disk the cases are on has 1.1 GB free."));
    expect(dialog().getByRole("button", { name: "Make case" })).not.toHaveAttribute("aria-disabled");
  });
});
