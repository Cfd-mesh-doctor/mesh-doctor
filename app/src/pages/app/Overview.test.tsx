// SPDX-License-Identifier: GPL-3.0-or-later
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import coarse from "@/demo/results.json";
import { DEMO_ANSWERS, demoTransport } from "@/demo/transport";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import { IDLE_POLL_MS } from "@/engine/hooks";
import { savePairing } from "@/engine/pairing";
import type { CaseResults, JobList, RepairList } from "@/engine/types";
import { DOCS } from "@/lib/site";
import { FIRST_RUN_SETUP } from "@/pages/install/commands";
import { stubPhone } from "@/test/phone";
import { renderScreen } from "@/test/render";
import { Overview } from "./Overview";
import { picturesHint, solvedHint } from "./overviewText";

/** Opens the Overview on the demo's engine: eight jobs, one of them running, unless told otherwise. */
const open = (answers = DEMO_ANSWERS) => renderScreen(<Overview />, { path: "/demo", transport: demoTransport(answers, 0) });

/** The demo's answers with its running job finished, so none runs. */
function noneRunning() {
  const answers = structuredClone(DEMO_ANSWERS);
  for (const job of (answers["/jobs"] as JobList).items) if (job.state === "running") job.state = "done";
  return answers;
}

describe("the Overview's tiles", () => {
  it("lead each to its screen, as a newcomer taps one", async () => {
    open();
    const tiles: [RegExp, string][] = [
      [/^Source cases \d/, "/demo/cases"], [/^Repair runs \d/, "/demo/repairs"],
      [/^Solved cases \d/, "/demo/results"], [/^Picture sets \d/, "/demo/pictures"], [/^Active jobs \d/, "/demo/jobs?show=active"],
    ];
    for (const [name, href] of tiles) {
      expect(await screen.findByRole("link", { name }), String(name)).toHaveAttribute("href", href);
    }
  });

  it("lead to every job while none is active", async () => {
    open(noneRunning());
    expect(await screen.findByRole("link", { name: /^Active jobs 0 8 jobs on record$/ })).toHaveAttribute("href", "/demo/jobs");
  });
});

describe("the Overview's active-jobs tile", () => {
  it("leads to the active job while one runs, and says so", async () => {
    open();
    expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expect(await screen.findByText("Active jobs")).toBeInTheDocument(); // running or waiting: not "Jobs running"
    expect(await screen.findByRole("link", { name: "Active jobs 1 Show the active job" })).toHaveAttribute("href", "/demo/jobs?show=active");
    expect(screen.queryByText(/jobs on record/)).toBeNull(); // what it opens has the note's one line to itself
  });

  it("counts the jobs on record while none runs", async () => {
    open(noneRunning());
    expect(await screen.findByText("8 jobs on record")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Show the active/ })).toBeNull();
  });

  it("says “1 job on record” for one", async () => {
    const answers = noneRunning();
    const list = answers["/jobs"] as JobList;
    list.items = list.items.slice(0, 1);
    open(answers);
    expect(await screen.findByText("1 job on record")).toBeInTheDocument();
  });
});

describe("the Overview's recent jobs", () => {
  it("link each job's details on the Jobs screen", async () => {
    open();
    // In its own card: the run's name under Repair runs leads to the same details, as its job was cancelled.
    const card = await screen.findByRole("region", { name: "Recent jobs" });
    expect(await within(card).findByRole("link", { name: "ahmed25-fine-strict" }))
      .toHaveAttribute("href", "/demo/jobs?job=20261121-130141-repair-ahmed25-fine-strict-0266");
  });
});

/** Opens the Overview of your own engine, paired, before anything has run on it (or with these repair runs; null: the
 * runs never come; and with these cases and jobs, none by default: it answers with the cases as they are then);
 * `failing` lists the lists it fails to answer. It runs repairs alone, as an engine of API 1.0 does, unless given
 * `kinds`, and is too old to list solves, results or pictures unless given `made`. */
function ownEngine(failing: string[] = [], runs: unknown[] | null = [],
  { cases = [], jobs = [], kinds = ["repair"], made }: {
    cases?: string[]; jobs?: unknown[]; kinds?: string[]; made?: { runs: unknown[]; results: unknown[]; sets: unknown[] };
  } = {}) {
  savePairing({ engine: "http://localhost:8765", key: "TestKey_0123456789abcdefghijklmnopqrstuvwxy", paired: "2026-11-22T12:00:00Z" });
  const asked: string[] = [];
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(_method: string, path: string) => {
      const route = path.split("?")[0]!;
      asked.push(route);
      if (failing.includes(route)) throw new EngineError("unreachable", "nothing answered");
      if (route === "/") return { apiVersion: "1.0", version: "0.1.0", jobKinds: kinds } as T;
      if (made && route === "/runs") return { items: made.runs } as T;
      if (made && route === "/results") return { items: made.results, waiting: [] } as T;
      if (made && route === "/pictures") return { items: made.sets } as T;
      if (route === "/repairs") return runs ? ({ items: runs } as T) : new Promise<T>(() => {});
      if (route === "/cases") return { items: [...cases] } as T;
      if (route === "/jobs") return { items: jobs } as T;
      throw new EngineError("not-found", `no route ${route}`, 404);
    },
  };
  return { ...renderScreen(<Overview />, { path: "/app", transport }), asked };
}
const COPY_REPAIR = "Copy “meshdoctor full <case> <name>”";
/** What the command's blanks stand for, said wherever the command is (<name> could be read as your own name). */
const BLANKS = "(putting a case's name in place of <case>, and a name for the repaired copy in place of <name>)";
/** The innermost elements that say what the blanks stand for. */
const saysBlanks = (el: Element | null): boolean => (el?.textContent ?? "").includes(BLANKS);
const blanksSaid = () => screen.queryAllByText((_, el) => saysBlanks(el) && !Array.from(el!.children).some(saysBlanks));

describe("the Overview before anything has run", () => {
  it("says how to start: Where to start gives the steps, the jobs card opens the engine's own dashboard", async () => {
    ownEngine();
    const dashboard = await screen.findByRole("link", { name: "Open the engine's dashboard" });
    expect(dashboard).toHaveAttribute("href", "http://localhost:8765/meshdoctor");
    expect(dashboard).toHaveAttribute("target", "_blank");
    expect(await screen.findByRole("region", { name: "Where to start" })).toBeInTheDocument();
    // Or a first run from start to finish, each step started in the app: Try it on the Ahmed body.
    expect(screen.getByRole("link", { name: "try it on the Ahmed body" })).toHaveAttribute("href", "/app/first-run");
    // The empty list of runs says what will show in it: Where to start, at the top, has the steps to the first.
    expect(screen.getByRole("heading", { name: "No repair runs yet" }).parentElement)
      .toHaveTextContent("Each repair shows here once its copy is made, and its verdict and report when it finishes.");
    // The empty list of jobs says a repair run in a terminal isn't a job, and shows on this page: no link to it.
    const noJobs = screen.getByRole("heading", { name: "No jobs yet" }).parentElement!;
    expect(noJobs).toHaveTextContent("A repair run in a terminal isn't a job: it shows under Repair runs on this page once its copy is made.");
    expect(within(noJobs).queryByRole("link", { name: "Overview" })).toBeNull();
    // With no case yet there is nothing to repair: no command, in the list or in a card at the bottom of the page.
    expect(screen.queryAllByRole("button", { name: /^Copy “meshdoctor full/ })).toHaveLength(0);
    expect(screen.queryByRole("heading", { name: "Start a repair" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull(); // everything loaded
    // The engine's version is in the sidebar's footer and on Settings, not a tile of its own here.
    expect(screen.queryByText("v0.1.0")).toBeNull();
    // Nothing solved or running yet: the counts come first after Where to start.
    expect(screen.queryByRole("region", { name: "Newest results" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Running now" })).toBeNull();
    // Too old to list solves, results or pictures: their tiles say so, rather than that there are none.
    expect(screen.getAllByText("Needs a newer engine")).toHaveLength(2);
    // No cases found: the tile leads to the screen that says where the engine looks for them, and says so.
    expect(screen.getByRole("link", { name: "Source cases 0 Where the engine looks" })).toHaveAttribute("href", "/app/cases");
    expect(screen.queryByText("Only ever read, never changed")).toBeNull();
    // No runs: the tile says so, rather than "0 improved, none worse".
    expect(screen.getByText("None yet")).toBeInTheDocument();
    expect(screen.queryByText(/improved/)).toBeNull();
    // No jobs at all: the Active jobs tile says so too, rather than "0 jobs on record".
    expect(within(screen.getByText("Active jobs").closest("section")!).getByText("No jobs yet")).toBeInTheDocument();
    expect(screen.queryByText(/on record/)).toBeNull();
  });

  it("without its cases, keeps the command in the empty list of runs, saying what goes in its blanks", async () => {
    ownEngine(["/cases"]);
    expect(await screen.findByRole("heading", { name: "No repair runs yet" })).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toBeInTheDocument(); // the cases didn't load
    // A list that didn't load isn't empty: Where to start can't say whether a case is there, so it doesn't show.
    expect(screen.queryByRole("region", { name: "Where to start" })).toBeNull();
    expect(screen.getByRole("link", { name: "your cases" })).toHaveAttribute("href", "/app/cases");
    // The command is on the page once: in the empty list, where the card at the bottom of the page gives way to it.
    expect(screen.getAllByRole("button", { name: COPY_REPAIR })).toHaveLength(1);
    expect(screen.queryByRole("heading", { name: "Start a repair" })).toBeNull();
    // The empty list says what goes in the command's blanks, next to it.
    expect(blanksSaid()).toHaveLength(1);
    expect(blanksSaid()[0]).toHaveTextContent(/^Repair a copy of one of your cases with this in a WSL or Linux terminal \(putting/);
    // ...and that each case has its own command on the Cases screen, which is easier.
    expect(blanksSaid()[0]).toHaveTextContent(/On the Cases screen, each case has its own, with the names filled in\.$/);
    expect(screen.getByRole("link", { name: "Cases screen" })).toHaveAttribute("href", "/app/cases");
  });

  it("doesn't call a list that didn't load empty, or offer first steps for it", async () => {
    ownEngine(["/jobs", "/repairs"]);
    expect(await screen.findByRole("heading", { name: "The jobs didn't load" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "The repair runs didn't load" })).toBeInTheDocument();
    expect(screen.queryByText(/^No (jobs|repair runs) yet$/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Open the engine's dashboard" })).toBeNull();
    // The command stays in its card at the bottom of the page.
    expect(screen.getByRole("heading", { name: "Start a repair" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: COPY_REPAIR })).toHaveLength(1);
  });

  it("says why at the top when only a list didn't load, and Try again asks again for that list alone", async () => {
    const { asked } = ownEngine(["/jobs"]);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The engine isn't answering");
    expect(await screen.findByRole("heading", { name: "The jobs didn't load" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "No repair runs yet" })).toBeInTheDocument(); // that one loaded
    const count = (route: string) => asked.filter((r) => r === route).length;
    const [jobs, repairs] = [count("/jobs"), count("/repairs")];
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(count("/jobs")).toBe(jobs + 1));
    expect(count("/repairs")).toBe(repairs);
  });

  it("waits for the repair runs before showing the Start a repair card, so an engine with none doesn't flash it", async () => {
    ownEngine([], null);
    expect(await screen.findByRole("heading", { name: "No jobs yet" })).toBeInTheDocument(); // the jobs have loaded
    // and the lists the engine is too old to give, asked for once it answered
    expect(await screen.findAllByText("Needs a newer engine")).toHaveLength(2);
    // While the runs load, neither the card nor the empty list's command shows: one of them will, once they're known.
    expect(screen.queryByRole("heading", { name: "Start a repair" })).toBeNull();
    expect(screen.queryAllByRole("button", { name: COPY_REPAIR })).toHaveLength(0);
    // Nor Where to start, which shows only once the engine has said it has no runs.
    expect(screen.queryByRole("region", { name: "Where to start" })).toBeNull();
  });

  it("says “No verdict”, in words, for a run with no verdict and no step under way", async () => {
    ownEngine([], [{ name: "wing-fix", finished: "2026-11-21 12:05:00", nCells: 1000, profile: "medium", source: "wing", status: {}, verdict: null }]);
    const run = (await screen.findByText("wing-fix")).closest("tr")!;
    expect(within(run).getByText("No verdict")).toBeInTheDocument();
    expect(within(run).queryByText("–")).toBeNull(); // not a bare dash
    expect(within(run).queryByRole("link", { name: "Report of wing-fix" })).toBeNull(); // nothing to report
  });

  it("lists the six newest runs, one under way first, and says how many there are and where each case's latest is", async () => {
    const run = (name: string, finished: string | null, time = finished) => ({
      name, finished, nCells: 1000, profile: "medium", source: finished ? "/cases/wing" : null,
      status: { step: finished ? "done" : "checkMesh (before)", time }, verdict: null,
    });
    // As the engine gives them: by name.
    ownEngine([], [
      run("a-oldest", "2026-11-20 10:00:00"), run("b", "2026-11-21 08:00:00"), run("c", "2026-11-21 09:00:00"),
      run("d", "2026-11-21 10:00:00"), run("e-newest", "2026-11-22 09:00:00"), run("f", "2026-11-21 11:00:00"),
      run("g", "2026-11-21 12:00:00"), run("z-under-way", null, "2026-11-22 10:00:00"),
    ]);
    // Each row's name, its first cell's first line (listRow.tsx's RowName).
    const table = (await screen.findByText("z-under-way")).closest("table")!;
    expect(within(table).getAllByRole("row").slice(1).map((tr) => tr.querySelector("td > div > :first-child")!.textContent))
      .toEqual(["z-under-way", "e-newest", "g", "f", "d", "c"]);
    const more = screen.getByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith("The 6 newest of"));
    expect(more).toHaveTextContent("The 6 newest of 8 runs. All of them are on the Repairs screen, and each case's latest on the Cases screen.");
    expect(within(more).getByRole("link", { name: "Repairs screen" })).toHaveAttribute("href", "/app/repairs");
    expect(within(more).getByRole("link", { name: "Cases screen" })).toHaveAttribute("href", "/app/cases");
    // Beside the card's title, as All jobs is beside Recent jobs'.
    expect(screen.getByRole("link", { name: "All repairs" })).toHaveAttribute("href", "/app/repairs");
  });

  it("says nothing of more runs when it lists them all", async () => {
    ownEngine([], [{ name: "wing-fix", finished: "2026-11-21 12:05:00", nCells: 1000, profile: "medium", source: "wing", status: {}, verdict: null }]);
    expect(await screen.findByText("wing-fix")).toBeInTheDocument();
    expect(screen.queryByText(/newest of/)).toBeNull();
  });

  it("keeps the command in its card at the bottom once there are repair runs", async () => {
    open();
    expect(await screen.findByRole("heading", { name: "Start a repair" })).toBeInTheDocument();
    expect((await screen.findAllByRole("link", { name: /^Report of / })).length).toBeGreaterThan(0);
    expect(screen.getByText("Only ever read, never changed")).toBeInTheDocument(); // the demo has cases
    expect(screen.queryByText("Where the engine looks")).toBeNull();
    expect(screen.getAllByRole("button", { name: COPY_REPAIR })).toHaveLength(1);
    // The app's own way first. The demo has no engine of its own: the card names the dashboard without linking it.
    expect(screen.getByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith(
      "Pick one of your cases: the engine repairs a copy of it, so the case itself is never changed, and "
      + "the run shows under Repair runs once the copy is made. Or start one from the engine's dashboard, or with this "
      + `command in a WSL or Linux terminal ${BLANKS}.`)))
      .toBeInTheDocument();
    // each blank kept whole on a line with what's written against it, the sentence's full stop too
    const [blankCase] = screen.getAllByText("<case>", { selector: "code" });
    const [blankName] = screen.getAllByText("<name>", { selector: "code" });
    expect(blankCase!.parentElement).toHaveClass("code-box");
    expect(blankCase!.parentElement).toHaveTextContent(/^<case>,$/);
    expect(blankName!.parentElement).toHaveTextContent(/^<name>\)\.$/);
    expect(screen.queryByRole("link", { name: "the engine's dashboard" })).toBeNull();
    // The Cases screen it points to is the demo's own.
    expect(screen.getByRole("link", { name: "Cases screen" })).toHaveAttribute("href", "/demo/cases");
  });
});

describe("the Overview once something has run", () => {
  it("says how to start a repair: from the engine's dashboard, linked in a new tab, or with the command", async () => {
    ownEngine([], [{ name: "wing-fix", finished: "2026-11-21 12:05:00", nCells: 1000, profile: "medium", source: "wing", status: {}, verdict: null }]);
    expect(await screen.findByText("wing-fix")).toBeInTheDocument();
    // Once the empty lists that first offer it have gone, this card keeps the engine's dashboard linked.
    const card = screen.getByRole("heading", { name: "Start a repair" }).closest("div")!;
    const dashboard = within(card).getByRole("link", { name: "the engine's dashboard" });
    expect(dashboard).toHaveAttribute("href", "http://localhost:8765/meshdoctor");
    expect(dashboard).toHaveAttribute("target", "_blank");
    expect(dashboard).toHaveAttribute("rel", "noreferrer");
    expect(screen.getAllByRole("button", { name: COPY_REPAIR })).toHaveLength(1);
    // The card says what goes in the command's blanks.
    expect(blanksSaid()).toHaveLength(1);
    expect(card).toContainElement(blanksSaid()[0]!);
    // ...and points to each case's own command, on the Cases screen.
    expect(within(card).getByRole("link", { name: "Cases screen" })).toHaveAttribute("href", "/app/cases");
    expect(card).toHaveTextContent(/On the Cases screen, each case has its own, with the names filled in\.$/);
    // ...and starts one here: Start a repair opens the repair dialog.
    await userEvent.click(screen.getByRole("button", { name: "Start a repair…" }));
    expect(within(screen.getByRole("dialog")).getByRole("heading", { name: "Start a repair" })).toBeInTheDocument();
    // With a run, the tile counts the verdicts, even when none is in yet.
    expect(screen.getByText("0 improved, none worse")).toBeInTheDocument();
    expect(screen.queryByText("None yet")).toBeNull();
  });
});

describe("the Overview's Where to start", () => {
  afterEach(() => { vi.useRealTimers(); });

  /** The six steps, in order: the whole way through, from a case to its results. */
  const steps = async () => {
    const list = within(await screen.findByRole("region", { name: "Where to start" })).getAllByRole("listitem");
    expect(list.map((li) => within(li).getByRole("heading").textContent))
      .toEqual(["Make a case", "Repair it", "Test the repair", "Solve it", "Picture it", "Read its results"]);
    return list as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  };
  const progress = () => screen.getByRole("region", { name: "Where to start" });
  /** A repair job, waiting its turn. */
  const queued = { schemaVersion: "1.0", id: "20261123-060000-repair-wing-fix-0001", kind: "repair",
    params: { source: "wing", name: "wing-fix" }, name: "wing-fix", state: "queued", runner: "local",
    created: "2026-11-23T06:00:00Z", log: "wing-fix.log" };

  it("with no case yet, gives the README's First run set-up to copy as the step to do next, on an engine without New case", async () => {
    ownEngine();
    const [aCase, repair, test, solve, picture, results] = await steps();
    expect(progress()).toHaveTextContent("0 of 6 done");
    // The step to do next says so, in words and to screen readers.
    expect(aCase).toHaveAttribute("aria-current", "step");
    expect(within(aCase).getByText("Next")).toBeInTheDocument();
    expect(aCase).toHaveTextContent("None found yet. To try Mesh Doctor on OpenFOAM's motorBike tutorial, run these in a "
      + "WSL or Linux terminal: they copy the tutorial into $FOAM_RUN, where the engine looks, and mesh it, which takes a "
      + "few minutes. The README's First run has the rest.");
    // The set-up, to copy: the README's own lines (commands.test.ts keeps them so).
    const copy = within(aCase).getByRole("button", { name: "Copy the 5 lines starting “. /opt/openfoam14/etc/bashrc”" });
    expect(copy.closest("div")!.querySelector("pre")!.textContent).toBe(FIRST_RUN_SETUP.join("\n"));
    const firstRun = within(aCase).getByRole("link", { name: "First run" });
    expect(firstRun).toHaveAttribute("href", DOCS.firstRun);
    expect(firstRun).toHaveAttribute("target", "_blank");
    expect(within(aCase).getByRole("link", { name: "Cases screen" })).toHaveAttribute("href", "/app/cases");
    // The repair waits for a case: no label, and nothing to copy yet.
    expect(repair).not.toHaveAttribute("aria-current");
    expect(repair).toHaveTextContent("Then a repair, started here or with one command, works on a copy of it, never the case itself.");
    expect(within(repair).queryByText(/^(Done|Next|Running)$/)).toBeNull();
    // The way on from a repair waits too, each step saying where it happens.
    for (const [step, link, href] of [[test, "A/B tests screen", "/app/abtests"], [solve, "Solve screen", "/app/solve"],
      [picture, "Pictures screen", "/app/pictures"], [results, "Results screen", "/app/results"]] as const) {
      expect(step).not.toHaveAttribute("aria-current");
      expect(within(step).queryByText(/^(Done|Next|Running)$/)).toBeNull();
      expect(within(step).getByRole("link", { name: link })).toHaveAttribute("href", href);
    }
    expect(test).toHaveTextContent("An A/B test solves the case on its original mesh and on the repaired one, and says "
      + "whether the repair helps the solver: on the A/B tests screen, or from the repair's report.");
    expect(within(progress()).getAllByRole("button")).toEqual([copy]); // the set-up's alone
  });

  it("with no case yet on an engine that makes them, offers New case, and says while one is being made", async () => {
    const { unmount } = ownEngine([], [], { kinds: ["repair", "abtest", "case", "solve"] });
    const [aCase] = await steps();
    expect(aCase).toHaveAttribute("aria-current", "step");
    expect(aCase).toHaveTextContent("None yet. New case makes one from a template, such as the Ahmed body, and meshes it "
      + "on the engine's computer. For cases of your own, the Cases screen says how to point the engine at their folder.");
    expect(screen.queryByRole("button", { name: /^Copy the 5 lines/ })).toBeNull(); // New case, rather than the set-up
    await userEvent.click(within(aCase).getByRole("button", { name: "New case…" }));
    expect(await screen.findByRole("dialog", { name: "New case" })).toBeInTheDocument();
    unmount();
    // While its job waits or runs, the step says so, with no button to make another.
    const making = { ...queued, id: "20261123-060000-case-ahmed-0001", kind: "case", name: "ahmed",
      params: { template: "ahmed-body", size: "coarse", name: "ahmed" } };
    ownEngine([], [], { kinds: ["repair", "case"], jobs: [making] });
    const [busy] = await steps();
    expect(within(busy).getByText("Running")).toBeInTheDocument();
    expect(busy).toHaveTextContent("A new case is being made, and ticks this off once its mesh is made. Its progress is under Running now, below, and on the Jobs screen.");
    // Where to start sits above Running now, which has the job and its bar.
    expect(within(screen.getByRole("region", { name: "Running now" })).getByRole("progressbar")).toBeInTheDocument();
    expect(within(busy).queryAllByRole("button")).toHaveLength(0);
  });

  it("ticks off what a case solved before any repair has made: its run, its pictures and its results", async () => {
    ownEngine([], [], {
      cases: ["ahmed"],
      made: { runs: [{ name: "ahmed", state: "done" }], results: [{ ...structuredClone(coarse), case: "ahmed", verdict: "converged" }],
        sets: [{ case: "ahmed", set: "1000", kinds: ["cuts"], count: 12, made: "2026-11-24T10:00:00Z", job: null }] },
    });
    const [aCase, repair, test, solve, picture, results] = await steps();
    await waitFor(() => expect(progress()).toHaveTextContent("4 of 6 done"));
    for (const step of [aCase, solve, picture, results]) expect(within(step).getByText("Done")).toBeInTheDocument();
    // The first step not done is the one to do next; the test of a repair waits for it.
    expect(repair).toHaveAttribute("aria-current", "step");
    expect(within(test).queryByText(/^(Done|Next|Running)$/)).toBeNull();
    expect(within(solve).getByRole("link", { name: "1 run" })).toHaveAttribute("href", "/app/solve");
    expect(within(picture).getByRole("link", { name: "1 set" })).toHaveAttribute("href", "/app/pictures");
    expect(results).toHaveTextContent("The Results screen has 1 solved case.");
    // ...and the tiles count them, with how they stand.
    expect(within(screen.getByText("Solved cases").closest("section")!).getByText("Converged")).toBeInTheDocument();
    expect(within(screen.getByText("Picture sets").closest("section")!).getByText("12 pictures of 1 case")).toBeInTheDocument();
  });

  it("with a case, ticks that off too and gives its repair command, with the names filled in", async () => {
    ownEngine([], [], { cases: ["motorBike"] });
    const [aCase, repair] = await steps();
    expect(progress()).toHaveTextContent("1 of 6 done");
    expect(within(aCase).getByText("Done")).toBeInTheDocument();
    expect(within(aCase).getByRole("link", { name: "1 case" })).toHaveAttribute("href", "/app/cases");
    expect(repair).toHaveAttribute("aria-current", "step");
    expect(within(repair).getByText("Next")).toBeInTheDocument();
    expect(within(repair).getByRole("button", { name: "Copy “meshdoctor full motorBike motorBike-fix”" })).toBeInTheDocument();
    expect(repair).toHaveTextContent(
      "Start it here, or run this in a WSL or Linux terminal. It repairs a copy of motorBike, never the case itself. The run shows on this page once the copy is made, and its verdict when it finishes.");
    // the case's name kept whole on a line, with the comma after it (InlineCode)
    expect(within(repair).getByText("motorBike", { selector: "code" }).parentElement).toHaveClass("code-box");
    expect(within(repair).getByText("motorBike", { selector: "code" }).parentElement).toHaveTextContent(/^motorBike,$/);
    expect(within(repair).queryByRole("link", { name: "Cases screen" })).toBeNull(); // one case: no others to point to
    // The command is on the page once: the empty list of runs doesn't give it again.
    expect(screen.getAllByRole("button", { name: /^Copy “meshdoctor full/ })).toHaveLength(1);
    // Start a repair opens the repair dialog, on that same case.
    await userEvent.click(within(repair).getByRole("button", { name: "Start a repair…" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Start a repair" })).toBeInTheDocument();
    expect(within(dialog).getByRole("combobox", { name: "Case" })).toHaveValue("motorBike");
  });

  it("with several cases, gives the first command that needs no blanks, and points to the others' on the Cases screen", async () => {
    ownEngine([], [], { cases: ["my wing", "wing", "body"] });
    const [aCase, repair] = await steps();
    expect(within(aCase).getByRole("link", { name: "3 cases" })).toHaveAttribute("href", "/app/cases");
    // "my wing" isn't a plain folder name, so it has no command of its own: the next case's is given.
    expect(within(repair).getByRole("button", { name: "Copy “meshdoctor full wing wing-fix”" })).toBeInTheDocument();
    expect(repair).toHaveTextContent("Each other case has its own command on the Cases screen.");
    expect(within(repair).getByRole("link", { name: "Cases screen" })).toHaveAttribute("href", "/app/cases");
  });

  it("with no case the engine finds by its name alone, gives the command with its blanks, said in words", async () => {
    ownEngine([], [], { cases: ["my wing"] });
    const [, repair] = await steps();
    expect(within(repair).getByRole("button", { name: COPY_REPAIR })).toBeInTheDocument();
    expect(blanksSaid()).toHaveLength(1);
    expect(repair).toContainElement(blanksSaid()[0]!);
  });

  it("says a repair is under way while one waits or runs, with no command to start another", async () => {
    ownEngine([], [], { cases: ["wing"], jobs: [queued] });
    const [, repair] = await steps();
    expect(progress()).toHaveTextContent("1 of 6 done");
    expect(within(repair).getByText("Running")).toBeInTheDocument();
    expect(repair).not.toHaveAttribute("aria-current");
    expect(repair).toHaveTextContent("A repair is under way, and shows on this page once its copy is made. Its progress is under Running now, below, and on the Jobs screen.");
    expect(within(repair).getByRole("link", { name: "Jobs screen" })).toHaveAttribute("href", "/app/jobs?show=active");
    expect(within(repair).queryAllByRole("button")).toHaveLength(0);
  });

  it("ticks off a first case by itself: while the engine has none, the app asks again every 15 s", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const cases: string[] = [];
    ownEngine([], [], { cases });
    await steps();
    expect(progress()).toHaveTextContent("0 of 6 done");
    cases.push("motorBike"); // the README's First run, say
    await act(async () => { await vi.advanceTimersByTimeAsync(IDLE_POLL_MS); });
    await waitFor(() => expect(progress()).toHaveTextContent("1 of 6 done"));
    expect(screen.getByRole("button", { name: "Copy “meshdoctor full motorBike motorBike-fix”" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Copy the 5 lines/ })).toBeNull(); // the set-up has gone with its step
  });

  it("goes once a repair run is listed", async () => {
    ownEngine([], [{ name: "wing-fix", finished: "2026-11-21 12:05:00", nCells: 1000, profile: "medium", source: "wing", status: {}, verdict: null }],
      { cases: ["wing"] });
    expect(await screen.findByText("wing-fix")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Where to start" })).toBeNull();
  });

  it("isn't in the demo, even with no runs: its engine is a recording, with no steps of yours to tick off", async () => {
    const answers = structuredClone(DEMO_ANSWERS);
    (answers["/repairs"] as RepairList).items = [];
    open(answers);
    expect(await screen.findByRole("heading", { name: "No repair runs yet" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Where to start" })).toBeNull();
  });
});

describe("the Overview's tiles", () => {
  it("count the way through on the demo, under its numbers: its solved cases and its pictures", async () => {
    open();
    const tile = async (label: string) => (await screen.findByText(label, { selector: "span" })).closest("section")!;
    // The recording's seven solved cases (two Ahmed bodies and its study's five), none converged, and its one set of
    // pictures.
    const solved = await tile("Solved cases");
    await waitFor(() => expect(within(solved).getByText("None converged yet")).toBeInTheDocument());
    expect(solved).toHaveTextContent(/^Solved cases7None converged yet$/);
    const sets = await tile("Picture sets");
    await waitFor(() => expect(within(sets).getByText(/^\d+ pictures of 1 case$/)).toBeInTheDocument());
    // In the way's order: its cases, their repairs, the solved cases and their pictures, then the jobs. Not the
    // engine's version, which the sidebar's footer and Settings give.
    const grid = screen.getByText("Source cases", { selector: "span" }).closest("[data-tour='tiles']")!;
    const tiles = Array.from(grid.children);
    expect(tiles.map((c) => c.querySelector("span")!.textContent))
      .toEqual(["Source cases", "Repair runs", "Solved cases", "Picture sets", "Active jobs"]);
    expect(screen.queryByText("Engine", { selector: "span" })).toBeNull();
    // Two by two on a phone, the jobs' across both; three then two from a tablet's width, the two a half each, not
    // a third that leaves a hole; five across from 1280 px.
    expect(grid).toHaveClass("grid-cols-2", "sm:grid-cols-6", "xl:grid-cols-5");
    for (const t of tiles.slice(0, 3)) expect(t).toHaveClass("sm:col-span-2", "xl:col-span-1");
    expect(tiles[3]).toHaveClass("sm:col-span-3", "xl:col-span-1");
    expect(tiles[4]).toHaveClass("col-span-2", "sm:col-span-3", "xl:col-span-1");
    // ...after the numbers a race-car user came for, and what is running.
    const lead = await screen.findByRole("region", { name: "Newest results" });
    const running = screen.getByRole("region", { name: "Running now" });
    expect(lead.compareDocumentPosition(running) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(running.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("say in words how the solved cases stand and what the pictures are", () => {
    expect(solvedHint([])).toBe("None yet");
    expect(solvedHint([{ verdict: "converged" }])).toBe("Converged");
    expect(solvedHint([{ verdict: "converged" }, { verdict: "statistically stationary (window 0.4-0.8 s)" }])).toBe("All converged");
    expect(solvedHint([{ verdict: "not converged (plateau/oscillation)" }])).toBe("Not converged yet");
    expect(solvedHint([{ verdict: "still converging" }, { verdict: null }])).toBe("None converged yet");
    expect(solvedHint([{ verdict: "converged" }, { verdict: "too short" }, { verdict: "converged" }])).toBe("2 of 3 converged");
    const set = (c: string, count: number | null, state?: "running") => ({ case: c, count, job: state ? { state } : null });
    expect(picturesHint([])).toBe("None yet");
    expect(picturesHint([set("a", 12), set("a", 3), set("b", 1)])).toBe("16 pictures of 2 cases");
    expect(picturesHint([set("a", 12), set("b", null, "running")])).toBe("1 set being made");
  });
});

describe("the Overview's lead", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  /** Each of a card's numbers: its label, its value and its note. */
  const numbers = (card: HTMLElement) => Array.from(card.querySelectorAll("dl > div"))
    .map((cell) => Array.from(cell.children).map((c) => c.textContent!.replace(/\u00a0/g, " ")));

  it("is the newest solved case's numbers, as its results page gives them: a half model's doubled, and said so", async () => {
    open();
    const card = await screen.findByRole("region", { name: "Newest results" });
    // The engine lists the newest first: the coarse mesh's, its forces written an hour after the medium one's.
    expect(within(card).getByRole("link", { name: "ahmed-25-coarse" })).toHaveAttribute("href", "/demo/results/ahmed-25-coarse");
    expect(within(card).getByText("Not converged")).toBeInTheDocument();
    // (a time's exact date after it, for a screen reader)
    expect(within(card).getByText(/^Averaged over/)).toHaveTextContent(
      /^Averaged over iterations 1,600 to 2,000 · forces written 4 hours ago \(.+\) · a half model, doubled for the whole car$/);
    expect(numbers(card)).toEqual([
      ["ClA (lift)", "0.03333 m²", "± 0.00021 m² · drift 0.8 %"],
      ["CdA", "0.03344 m²", "± 0.000020 m² · drift 0.1 %"],
      ["ClA/CdA", "0.997", "± 0.0063 · its lift over its drag"],
      ["Aero balance (front)", "24.6 %", "± 0.027 points · centre of pressure 0.787 m behind the front axle"],
    ]);
    expect(within(card).getByRole("link", { name: "All results" })).toHaveAttribute("href", "/demo/results");
  });

  it("says why a number isn't there, in a few words, and where its axles are set", async () => {
    // a whole model, without rho or Uinf, and its axles not set: so no balance either
    const wing = { ...structuredClone(coarse), case: "wing", q: null, axles: null, balanceGroup: null, symmetry: [] } as unknown as CaseResults;
    ownEngine([], [], { cases: ["wing"], kinds: ["repair", "solve"], made: { runs: [], results: [wing], sets: [] } });
    const card = await screen.findByRole("region", { name: "Newest results" });
    expect(within(card).getByText(/^Averaged over/)).not.toHaveTextContent("doubled"); // a whole model
    expect(numbers(card)).toEqual([
      ["ClA (lift)", "–", "Without q, ½ ρ U²: its results say why"],
      ["CdA", "–", "Without q, ½ ρ U²: its results say why"],
      ["ClA/CdA", "0.997", "± 0.0063 · its lift over its drag"],
      ["Aero balance (front)", "–", "Set its axles on its case's page"],
    ]);
    expect(within(card).getByRole("link", { name: "Set its axles" })).toHaveAttribute("href", "/app/cases/wing#axles");
  });

  it("marks a number whose force still drifts over 1 %, for a screen reader too", async () => {
    const drifting = structuredClone(coarse) as unknown as CaseResults;
    drifting.groups[0]!.vertical!.drift = 0.03;
    ownEngine([], [], { cases: ["ahmed-25-coarse"], kinds: ["repair", "solve"], made: { runs: [], results: [drifting], sets: [] } });
    const card = await screen.findByRole("region", { name: "Newest results" });
    expect(numbers(card).map(([label]) => label)).toEqual([
      "ClA (lift)(still drifting over 1 %)", "CdA", "ClA/CdA(still drifting over 1 %)", "Aero balance (front)"]);
  });

  it("says what is running now: the demo's A/B test, how far it has come, and where to follow it", async () => {
    open();
    const card = await screen.findByRole("region", { name: "Running now" });
    const row = within(card).getByRole("link", { name: "ahmed25-medium-fix" }).closest("tr")!;
    expect(within(row).getByRole("link", { name: "ahmed25-medium-fix" }))
      .toHaveAttribute("href", "/demo/jobs?job=20261121-130610-abtest-ahmed25-medium-fix-13c2");
    expect(within(row).getByText("A/B test")).toBeInTheDocument();
    expect(within(row).getByText("Running")).toBeInTheDocument();
    expect(within(row).getByText("50 %")).toBeInTheDocument();
    expect(within(row).getByRole("progressbar")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Follow the A/B test of ahmed25-medium-fix" }))
      .toHaveAttribute("href", "/demo/abtests/ahmed25-medium-fix");
    expect(within(card).getByRole("link", { name: "All active jobs" })).toHaveAttribute("href", "/demo/jobs?show=active");
    expect(within(card).queryByText(/newest of/)).toBeNull(); // the one there is
  });

  it("isn't there while nothing runs", async () => {
    open(noneRunning());
    expect(await screen.findByRole("region", { name: "Newest results" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Running now" })).toBeNull();
  });

  it("lists the three newest active jobs, a waiting one since when it waits, and says where the rest are", async () => {
    const job = (n: number, state: "running" | "queued") => ({
      schemaVersion: "1.0", id: `20261123-06000${n}-solve-wing${n}-0001`, kind: "solve", params: { name: `wing${n}` },
      name: `wing${n}`, state, runner: "local", created: `2026-11-23T06:00:0${n}Z`, log: `wing${n}.log`,
      ...(state === "running" ? { started: `2026-11-23T06:00:0${n}Z`, progress: { fraction: 0.25, step: "solving" } } : {}),
    });
    ownEngine([], [], { cases: ["wing"], kinds: ["repair", "solve"],
      jobs: [job(4, "queued"), job(3, "queued"), job(2, "queued"), job(1, "running")] });
    const card = await screen.findByRole("region", { name: "Running now" });
    const rows = within(card).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("link")[0]!.textContent)).toEqual(["wing4", "wing3", "wing2"]);
    expect(within(rows[0]!).getByText("Waiting to start")).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent(/waiting since/);
    const more = within(card).getByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith("The 3 newest"));
    expect(more).toHaveTextContent("The 3 newest of 4 active jobs. All of them are on the Jobs screen.");
    expect(within(more).getByRole("link", { name: "Jobs screen" })).toHaveAttribute("href", "/app/jobs?show=active");
  });

  it("on a phone gives each active job as a card: its name and kind with its state, when it started, its progress", async () => {
    stubPhone();
    open();
    const list = await screen.findByRole("list", { name: "Running now" });
    const [card] = within(list).getAllByRole("listitem");
    expect(within(card!).getByRole("link", { name: "ahmed25-medium-fix" }))
      .toHaveAttribute("href", "/demo/jobs?job=20261121-130610-abtest-ahmed25-medium-fix-13c2");
    expect(card).toHaveTextContent(/^ahmed25-medium-fixA\/B testRunning.*50 %.*started /);
    expect(within(card!).getByRole("progressbar")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("the Overview's repair runs", () => {
  it("say what the job of a run without a verdict did, as the Repairs screen does, and link its details", async () => {
    open();
    // Recent jobs names the run's job too: the run is the one in the Repair runs card.
    const card = (await screen.findByRole("heading", { name: "Repair runs" })).closest("section")!;
    const run = (await within(card).findByText("ahmed25-fine-strict")).closest("tr")!; // the demo's cancelled repair
    expect(within(run).getByText("Cancelled")).toBeInTheDocument();
    expect(within(run).queryByText("Not finished")).toBeNull();
    expect(within(run).getByRole("link", { name: "Details of ahmed25-fine-strict" }))
      .toHaveAttribute("href", "/demo/jobs?job=20261121-130141-repair-ahmed25-fine-strict-0266");
    // A finished run keeps its verdict and report.
    const done = within(card).getByText("ahmed35-medium-fix").closest("tr")!;
    expect(within(done).getByText("Improved 4")).toBeInTheDocument();
    expect(within(done).getByRole("link", { name: "Report of ahmed35-medium-fix" })).toHaveAttribute("href", "/demo/repairs/ahmed35-medium-fix/report");
  });
});
