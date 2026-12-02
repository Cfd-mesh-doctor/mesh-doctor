// SPDX-License-Identifier: GPL-3.0-or-later
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_ANSWERS, demoTransport } from "@/demo/transport";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import { savePairing } from "@/engine/pairing";
import type { JobList } from "@/engine/types";
import { stubPhone } from "@/test/phone";
import { renderScreen } from "@/test/render";
import { said } from "@/test/said";
import { Jobs } from "./Jobs";

const path = "/demo/jobs";
/** The demo's jobs: one running, six done and one cancelled. */
const open = (at: string) => renderScreen(<Jobs />, { path, at, transport: demoTransport(undefined, 0) });
const filter = () => screen.getByRole("radiogroup", { name: "Show jobs" });
/** The table's rows, without its head. */
const rows = () => screen.getAllByRole("row").slice(1);

describe("the Jobs screen on a phone", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows each job as a card, a running one's progress and Cancel under its name and state, and opens its details", async () => {
    stubPhone();
    open(path);
    await screen.findAllByRole("button", { name: "ahmed25-medium-fix" });
    expect(screen.queryByRole("table")).toBeNull();
    const cards = () => within(screen.getByRole("list", { name: "Jobs" })).getAllByRole("listitem");
    expect(cards()).toHaveLength(8);
    const runningCard = cards().find((c) => c.textContent?.includes("Running"))!;
    const running = within(runningCard);
    expect(running.getByText("A/B test")).toBeInTheDocument();
    expect(running.getByText("Solving on the repaired mesh")).toBeInTheDocument();
    // its numbers and time last, as on every list's card: how long it has run, and when it started; a job that has
    // ended, how long it took and when it ended
    const facts = (card: HTMLElement) => card.querySelector("p.tabular-nums")?.textContent;
    expect(facts(runningCard)).toMatch(/^\d+\s(h|min|s)\b.* · started .+ \(.+\)$/);
    expect(facts(cards().find((c) => c.textContent?.includes("pitzdaily-fix"))!)).toMatch(/^\d+\s(h|min|s)\b.* · finished .+ \(.+\)$/);
    expect(facts(cards().find((c) => c.textContent?.includes("ahmed25-fine-strict"))!)).toMatch(/cancelled .+ \(.+\)$/);
    const ask = running.getByRole("button", { name: "Cancel…" });
    await userEvent.click(ask);
    const confirm = await screen.findByRole("dialog", { name: "Cancel ahmed25-medium-fix?" });
    await userEvent.click(within(confirm).getByRole("button", { name: "Keep running" }));
    await waitFor(() => expect(ask).toHaveFocus());
    // A finished job has no button of its own: its card opens its details, as a row does.
    const done = cards().find((c) => c.textContent?.includes("pitzdaily-fix"))!;
    expect(within(done).queryByRole("button", { name: "Cancel…" })).toBeNull();
    await userEvent.click(done);
    expect(await screen.findByRole("dialog", { name: "pitzdaily-fix" })).toBeInTheDocument();
  });
});

describe("the Jobs screen", () => {
  it("keeps its filter in the address, so a reload or a link keeps it", async () => {
    const { router } = open(`${path}?show=cancelled`);
    expect(await screen.findByRole("button", { name: "ahmed25-fine-strict" })).toBeInTheDocument();
    expect(within(filter()).getByRole("radio", { checked: true })).toHaveTextContent(/^Cancelled/);
    expect(rows()).toHaveLength(1);

    await userEvent.click(within(filter()).getByRole("radio", { name: /^Done/ }));
    expect(router.state.location.search).toBe("?show=done");
    expect(rows()).toHaveLength(6);

    await userEvent.click(within(filter()).getByRole("radio", { name: /^All/ }));
    expect(router.state.location.search).toBe("");
    expect(rows()).toHaveLength(8);
  });

  it("keeps the open job's details in the address too, so a reload or a link opens them", async () => {
    const strict = "20261121-130141-repair-ahmed25-fine-strict-0266"; // the demo's cancelled job
    const { router } = open(`${path}?show=cancelled&job=${strict}`);
    expect(await screen.findByRole("dialog", { name: "ahmed25-fine-strict" })).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("ahmed25-fine-strict · Jobs · Mesh Doctor")); // the tab names the job

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.search).toBe("?show=cancelled"); // closing keeps the filter
    await waitFor(() => expect(document.title).toBe("Jobs · Mesh Doctor"));

    await userEvent.click(screen.getByRole("button", { name: "ahmed25-fine-strict" }));
    expect(router.state.location.search).toBe(`?show=cancelled&job=${strict}`);
    expect(screen.getByRole("dialog", { name: "ahmed25-fine-strict" })).toBeInTheDocument();
  });

  it("opens nothing when the address names a job that isn't on record", async () => {
    open(`${path}?job=no-such-job`);
    expect(await screen.findByRole("button", { name: "ahmed25-fine-strict" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says plainly when no job is running or waiting, as after the Overview's link once the job is over", async () => {
    const answers = structuredClone(DEMO_ANSWERS);
    for (const job of (answers["/jobs"] as JobList).items) if (job.state === "running") job.state = "done";
    renderScreen(<Jobs />, { path, at: `${path}?show=active`, transport: demoTransport(answers, 0) });
    expect(await screen.findByRole("heading", { name: "No job is running or waiting" })).toBeInTheDocument();
  });

  it("says to pick another filter when one has nothing in it (the demo has no failed job)", async () => {
    open(`${path}?show=failed`);
    expect(await screen.findByRole("heading", { name: "No jobs in this view" })).toBeInTheDocument();
    expect(screen.getByText("Pick another filter to see the rest.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open the engine's dashboard" })).toBeNull();
  });

  it("shows no start time for a queued job, which hasn't started", async () => {
    const answers = structuredClone(DEMO_ANSWERS);
    for (const job of (answers["/jobs"] as JobList).items) {
      if (job.state === "running") Object.assign(job, { state: "queued", started: null, progress: null });
    }
    renderScreen(<Jobs />, { path, transport: demoTransport(answers, 0) });
    await screen.findAllByRole("button", { name: "ahmed25-medium-fix" });
    const queued = rows().find((r) => r.textContent?.includes("Queued"))!;
    expect(queued).toBeDefined();
    expect(within(queued).queryByText(/ago$|just now/)).toBeNull();
  });

  it("says how long a queued job has waited, not how long it has run", async () => {
    const answers = structuredClone(DEMO_ANSWERS);
    for (const job of (answers["/jobs"] as JobList).items) {
      if (job.state === "running") Object.assign(job, { state: "queued", started: null, progress: null });
    }
    renderScreen(<Jobs />, { path, at: `${path}?job=20261121-130610-abtest-ahmed25-medium-fix-13c2`, transport: demoTransport(answers, 0) });
    const details = await screen.findByRole("dialog", { name: "ahmed25-medium-fix" });
    expect(within(details).getByText("Waiting for")).toBeInTheDocument();
    expect(within(details).queryByText("Running for")).toBeNull();
  });

  it("opens an active job's details on Close, not on the red Cancel job", async () => {
    open(`${path}?job=20261121-130610-abtest-ahmed25-medium-fix-13c2`); // the demo's running job
    const details = await screen.findByRole("dialog", { name: "ahmed25-medium-fix" });
    const [close] = within(details).getAllByRole("button", { name: "Close" }); // the footer's, before the corner's
    await waitFor(() => expect(close).toHaveFocus());
    expect(within(details).getByRole("button", { name: /Cancel job/ })).not.toHaveFocus();
  });

  it("hands the focus back to the job's name when its details close, even when they opened from the address", async () => {
    open(`${path}?job=20261121-130141-repair-ahmed25-fine-strict-0266`); // the demo's cancelled job
    await screen.findByRole("dialog", { name: "ahmed25-fine-strict" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByRole("button", { name: "ahmed25-fine-strict" })).toHaveFocus());
  });

  it("leaves the focus in the cancel confirmation that replaces an active job's details, then hands it to the job's name", async () => {
    open(`${path}?job=20261121-130610-abtest-ahmed25-medium-fix-13c2`); // the demo's running job
    const details = await screen.findByRole("dialog", { name: "ahmed25-medium-fix" });
    await userEvent.click(within(details).getByRole("button", { name: /Cancel job/ }));
    const confirm = await screen.findByRole("dialog", { name: "Cancel ahmed25-medium-fix?" });
    const keep = within(confirm).getByRole("button", { name: "Keep running" });
    await waitFor(() => expect(keep).toHaveFocus());
    await new Promise((r) => setTimeout(r, 50)); // the details hand the focus back a moment after they close
    expect(keep).toHaveFocus();

    await userEvent.click(keep); // the details' Cancel job that asked has gone with them
    await waitFor(() => {
      const running = rows().find((r) => r.textContent?.includes("Running"));
      expect(within(running!).getByRole("button", { name: "ahmed25-medium-fix" })).toHaveFocus();
    });
  });

  it("hands the focus back to the row's Cancel button when its confirmation is dismissed", async () => {
    open(path);
    await screen.findAllByRole("button", { name: "ahmed25-medium-fix" });
    const running = rows().find((r) => r.textContent?.includes("Running"))!;
    const ask = within(running).getByRole("button", { name: "Cancel…" });
    await userEvent.click(ask);
    const confirm = await screen.findByRole("dialog", { name: "Cancel ahmed25-medium-fix?" });
    await userEvent.click(within(confirm).getByRole("button", { name: "Keep running" }));
    await waitFor(() => expect(ask).toHaveFocus());
  });

  it("hands the focus to the job's name once the job is cancelled, as its Cancel button has gone", async () => {
    open(path);
    await screen.findAllByRole("button", { name: "ahmed25-medium-fix" });
    const running = rows().find((r) => r.textContent?.includes("Running"))!;
    const name = within(running).getByRole("button", { name: "ahmed25-medium-fix" });
    await userEvent.click(within(running).getByRole("button", { name: "Cancel…" }));
    const confirm = await screen.findByRole("dialog", { name: "Cancel ahmed25-medium-fix?" });
    await userEvent.click(within(confirm).getByRole("button", { name: /Cancel job/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(name).toHaveFocus());
    expect(within(running).queryByRole("button", { name: "Cancel…" })).toBeNull(); // the button that asked has gone
  });

  it("heads the jobs' times Duration, not Took, as a running job's time is so far", async () => {
    open(path);
    await screen.findAllByRole("button", { name: "ahmed25-medium-fix" });
    expect(screen.getByRole("columnheader", { name: "Duration" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Took" })).toBeNull();
    // in every list's order (listRow.tsx): how long it ran, a number right-aligned in tabular figures, before when it
    // started, and its actions last
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent))
      .toEqual(["Job", "State", "Progress", "Duration", "Started", "Actions"]);
    expect(screen.getByRole("columnheader", { name: "Duration" })).toHaveClass("text-right", "tabular-nums");
    // A job of any kind: a set of pictures or a new case isn't a run.
    expect(screen.getByRole("columnheader", { name: "Job" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Run" })).toBeNull();
  });

  it("words the step of a test of solver settings by its settings, a continuation's too, from the test's job", async () => {
    const answers = structuredClone(DEMO_ANSWERS);
    const items = (answers["/jobs"] as JobList).items;
    const running = items.find((j) => j.state === "running")!; // the demo's running A/B job
    items.unshift(
      { ...running, id: "20261123-120000-abextend-wing_lts-0001", kind: "abextend", name: "wing_lts", params: { name: "wing_lts", to: 400 },
        progress: { step: "extending fixed 200 -> 400", fraction: 0.5, updated: null } },
      { ...running, id: "20261123-110000-abtest-wing_lts-0002", kind: "abtest", name: "wing_lts", state: "done",
        params: { name: "wing-fix", iters: 200, init: "auto", variant: "lts" }, progress: null },
    );
    renderScreen(<Jobs />, { path, at: path, transport: demoTransport(answers, 0) });
    const step = "Continuing the run with lts settings from iteration 200 to 400";
    expect(await screen.findAllByText((_, el) => el?.textContent === step && ![...el.children].some((c) => c.textContent === step)))
      .not.toHaveLength(0);
    expect(screen.getAllByText("Solving on the repaired mesh")).not.toHaveLength(0); // the demo's own test is of a repair
  });

  it("links an A/B job to its test's page, to follow it while it runs, and a finished repair to its report", async () => {
    open(path);
    const follow = await screen.findByRole("link", { name: "Follow the A/B test of ahmed25-medium-fix" });
    expect(follow).toHaveAttribute("href", "/demo/abtests/ahmed25-medium-fix");
    expect(follow.parentElement).toContainElement(screen.getByRole("button", { name: "Cancel…" })); // the running test's row still cancels it
    expect(screen.getByRole("link", { name: "Open the A/B test of ahmed25-coarse-fix" })).toHaveAttribute("href", "/demo/abtests/ahmed25-coarse-fix");
    // The repairs of the same names have their reports, as before.
    expect(screen.getByRole("link", { name: "Report of ahmed25-coarse-fix" })).toHaveAttribute("href", "/demo/repairs/ahmed25-coarse-fix/report");
    expect(screen.queryByRole("link", { name: /^Report of ahmed25-fine-strict/ })).toBeNull(); // cancelled: no report
  });

  it("opens an A/B job's test page from its details, running or not, where a repair's details open its report", async () => {
    for (const [id, name] of [["20261121-130610-abtest-ahmed25-medium-fix-13c2", "ahmed25-medium-fix"], ["20261121-130250-abtest-ahmed25-coarse-fix-13d0", "ahmed25-coarse-fix"]]) {
      const { unmount } = open(`${path}?job=${id}`);
      const details = await screen.findByRole("dialog", { name: name! });
      expect(within(details).getByRole("link", { name: "Open A/B test" })).toHaveAttribute("href", `/demo/abtests/${name}`);
      expect(within(details).queryByRole("link", { name: "Open report" })).toBeNull();
      unmount();
    }
    open(`${path}?job=20261121-130031-repair-ahmed25-fine-fix-0fa7`);
    const details = await screen.findByRole("dialog", { name: "ahmed25-fine-fix" });
    expect(within(details).getByRole("link", { name: "Open report" })).toHaveAttribute("href", "/demo/repairs/ahmed25-fine-fix/report");
  });

  it("words a new case's step, and links one that's made to it on Cases, from its row and its details", async () => {
    const answers = structuredClone(DEMO_ANSWERS);
    const items = (answers["/jobs"] as JobList).items;
    const running = items.find((j) => j.state === "running")!;
    const done = items.find((j) => j.state === "done")!;
    const id = "20261123-120000-case-ahmed-coarse-0001";
    items.unshift(
      { ...running, id: "20261123-130000-case-wheel-wing-0002", kind: "case", name: "wheel-wing",
        params: { template: "wheel-wing", size: "medium", name: "wheel-wing", replace: false },
        progress: { step: "snappyHexMesh: snapping", fraction: 0.35, updated: null } },
      { ...done, id, kind: "case", name: "ahmed-coarse", params: { template: "ahmed-body", size: "coarse", name: "ahmed-coarse", replace: false } },
    );
    const view = renderScreen(<Jobs />, { path, at: path, transport: demoTransport(answers, 0) });
    expect(await screen.findAllByText("Snapping the mesh to the shape (snappyHexMesh)")).not.toHaveLength(0);
    expect(screen.getByRole("link", { name: "The case ahmed-coarse on Cases" })).toHaveAttribute("href", "/demo/cases?q=ahmed-coarse");
    expect(screen.queryByRole("link", { name: "The case wheel-wing on Cases" })).toBeNull();     // no mesh yet
    expect(screen.getAllByText("New case")).toHaveLength(2);                                     // their kind
    view.unmount();
    renderScreen(<Jobs />, { path, at: `${path}?job=${id}`, transport: demoTransport(answers, 0) });
    const details = await screen.findByRole("dialog", { name: "ahmed-coarse" });
    expect(within(details).getByRole("link", { name: "Open on Cases" })).toHaveAttribute("href", "/demo/cases?q=ahmed-coarse");
  });

  it("links a solve and a transient plan to the run's page, running or not, from their rows and their details", async () => {
    const answers = structuredClone(DEMO_ANSWERS);
    const items = (answers["/jobs"] as JobList).items;
    const running = items.find((j) => j.state === "running")!;
    const done = items.find((j) => j.state === "done")!;
    const id = "20261124-120000-solve-ahmed-coarse-0001";
    items.unshift(
      { ...running, id: "20261124-130000-solve-wheel-wing-0002", kind: "solve", name: "wheel-wing",
        params: { name: "wheel-wing", to: 500 }, progress: { step: "foamRun", fraction: 0.2, updated: null } },
      { ...done, id, kind: "solve", name: "ahmed-coarse", params: { name: "ahmed-coarse", to: 2000 } },
      { ...done, id: "20261124-140000-tplan-ahmed-coarse-0003", kind: "tplan", name: "ahmed-coarse",
        params: { name: "ahmed-coarse" } },
    );
    const view = renderScreen(<Jobs />, { path, at: path, transport: demoTransport(answers, 0) });
    expect(await screen.findByRole("link", { name: "Follow the run wheel-wing" })).toHaveAttribute("href", "/demo/solve/wheel-wing");
    expect(screen.getByRole("link", { name: "Open the run ahmed-coarse" })).toHaveAttribute("href", "/demo/solve/ahmed-coarse");
    expect(screen.getByRole("link", { name: "The transient plan of ahmed-coarse" })).toHaveAttribute("href", "/demo/solve/ahmed-coarse");
    // Not a repair's report, which a solve or a plan hasn't got.
    expect(screen.queryByRole("link", { name: /^Report of (wheel-wing|ahmed-coarse)$/ })).toBeNull();
    view.unmount();
    renderScreen(<Jobs />, { path, at: `${path}?job=${id}`, transport: demoTransport(answers, 0) });
    const details = await screen.findByRole("dialog", { name: "ahmed-coarse" });
    expect(within(details).getByRole("link", { name: "Open the run" })).toHaveAttribute("href", "/demo/solve/ahmed-coarse");
  });

  it("names a picture job, and links it to its set of pictures, not a report, from its row or its details", async () => {
    const answers = structuredClone(DEMO_ANSWERS);
    const items = (answers["/jobs"] as JobList).items;
    const done = items.find((j) => j.state === "done")!;
    const id = "20261124-150000-pictures-ahmed-coarse-0004";
    items.unshift({ ...done, id, kind: "pictures", name: "ahmed-coarse",
                    params: { name: "ahmed-coarse", time: "300", kinds: ["cuts", "vortices", "spots"] } });
    const view = renderScreen(<Jobs />, { path, at: path, transport: demoTransport(answers, 0) });
    expect(await screen.findAllByText("Pictures")).toHaveLength(2);                 // its kind, and its link's text
    expect(screen.getByRole("link", { name: "The pictures of ahmed-coarse" }))
      .toHaveAttribute("href", "/demo/pictures/ahmed-coarse/300");
    expect(screen.queryByRole("link", { name: "Report of ahmed-coarse" })).toBeNull();          // a repair's, not its
    view.unmount();
    renderScreen(<Jobs />, { path, at: `${path}?job=${id}`, transport: demoTransport(answers, 0) });
    const details = await screen.findByRole("dialog", { name: "ahmed-coarse" });
    expect(within(details).getByText("Pictures")).toBeInTheDocument();
    expect(within(details).getByRole("link", { name: "Open the pictures" }))
      .toHaveAttribute("href", "/demo/pictures/ahmed-coarse/300");
    expect(within(details).queryByRole("link", { name: "Open report" })).toBeNull();
  });

  it("names a y+ job, and links it to its case's own page once it is done, from its row or its details", async () => {
    const answers = structuredClone(DEMO_ANSWERS);
    const items = (answers["/jobs"] as JobList).items;
    const running = items.find((j) => j.state === "running")!;
    const done = items.find((j) => j.state === "done")!;
    const id = "20261202-030000-yplus-ahmed-coarse-0006";
    items.unshift(
      { ...running, id: "20261202-031000-yplus-wheel-wing-0007", kind: "yplus", name: "wheel-wing",
        params: { name: "wheel-wing" }, progress: null },
      { ...done, id, kind: "yplus", name: "ahmed-coarse", params: { name: "ahmed-coarse" } },
    );
    const view = renderScreen(<Jobs />, { path, at: path, transport: demoTransport(answers, 0) });
    expect(await screen.findAllByText("Wall y+")).toHaveLength(2);                    // their kind
    expect(screen.getByRole("link", { name: "The case ahmed-coarse" })).toHaveAttribute("href", "/demo/cases/ahmed-coarse");
    expect(screen.queryByRole("link", { name: "The case wheel-wing" })).toBeNull();      // still working it out
    expect(screen.queryByRole("link", { name: "Report of ahmed-coarse" })).toBeNull();   // a repair's, not its
    view.unmount();
    renderScreen(<Jobs />, { path, at: `${path}?job=${id}`, transport: demoTransport(answers, 0) });
    const details = await screen.findByRole("dialog", { name: "ahmed-coarse" });
    expect(within(details).getByText("Wall y+")).toBeInTheDocument();
    expect(within(details).getByRole("link", { name: "Open the case" })).toHaveAttribute("href", "/demo/cases/ahmed-coarse");
  });

  it("names a study job, and links it to its study, running or not, from its row or its details", async () => {
    const answers = structuredClone(DEMO_ANSWERS);
    const items = (answers["/jobs"] as JobList).items;
    const running = items.find((j) => j.state === "running")!;
    const done = items.find((j) => j.state === "done")!;
    const id = "20261202-100000-study-rh-0001";
    items.unshift(
      { ...running, id: "20261202-120000-study-aoa-0002", kind: "study", name: "aoa", params: { name: "aoa" },
        progress: { step: "aoa-2 (2 of 4): solving", fraction: 0.4, updated: null } },
      { ...done, id, kind: "study", name: "rh", params: { name: "rh" } },
    );
    const view = renderScreen(<Jobs />, { path, at: path, transport: demoTransport(answers, 0) });
    expect(await screen.findAllByText("Study")).not.toHaveLength(0);
    expect(screen.getByRole("link", { name: "The study rh" })).toHaveAttribute("href", "/demo/studies/rh");
    expect(screen.getByRole("link", { name: "Follow the study aoa" })).toHaveAttribute("href", "/demo/studies/aoa");
    view.unmount();
    renderScreen(<Jobs />, { path, at: `${path}?job=${id}`, transport: demoTransport(answers, 0) });
    const details = await screen.findByRole("dialog", { name: "rh" });
    expect(within(details).getByRole("link", { name: "Open the study" })).toHaveAttribute("href", "/demo/studies/rh");
  });

  it("shows a picture job's step in plain words and how far it is, as its status file says", async () => {
    const answers = structuredClone(DEMO_ANSWERS);
    const items = (answers["/jobs"] as JobList).items;
    const done = items.find((j) => j.state === "done")!;
    items.unshift({ ...done, id: "20261125-110000-pictures-ahmed-coarse-0005", kind: "pictures", name: "ahmed-coarse",
                    state: "running", finished: null, exitCode: null,
                    params: { name: "ahmed-coarse", time: "300", kinds: ["cuts", "vortices", "spots"], mean: false },
                    progress: { step: "drawing the vortices", fraction: 0.43, updated: null } });
    renderScreen(<Jobs />, { path, at: path, transport: demoTransport(answers, 0) });
    expect((await screen.findAllByText("Drawing the vortices")).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("progressbar", { name: "ahmed-coarse progress" })[0]).toHaveAttribute("aria-valuenow", "43");
  });

  it("shows every job when the address names a filter it doesn't know", async () => {
    open(`${path}?show=nonsense`);
    expect(await screen.findAllByRole("button", { name: "ahmed25-medium-fix" })).toHaveLength(2);
    expect(within(filter()).getByRole("radio", { checked: true })).toHaveTextContent(/^All/);
    expect(rows()).toHaveLength(8);
  });
});

/** Opens the Jobs screen of your own engine, paired, before any job has run on it (or with these jobs); null: its jobs
 * don't load; "slow": they don't come. */
function ownEngine(jobs: unknown[] | null | "slow" = []) {
  savePairing({ engine: "http://localhost:8765", key: "TestKey_0123456789abcdefghijklmnopqrstuvwxy", paired: "2026-11-22T12:00:00Z" });
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(_method: string, route: string) => {
      if (route.split("?")[0] === "/jobs") {
        if (jobs === "slow") return new Promise<T>(() => {}); // an answer that doesn't come
        if (jobs) return { items: jobs } as T;
      }
      throw new EngineError("unreachable", "nothing answered");
    },
  };
  return renderScreen(<Jobs />, { path: "/app/jobs", transport });
}

/** The filters over the list, where they show: the states' choice and the box for a name. */
const filters = () => [
  screen.queryByRole("radiogroup", { name: "Show jobs" }),
  screen.queryByRole("searchbox", { name: "Filter jobs" }),
];

describe("the Jobs screen's filters", () => {
  it("show once the list has something in it, each choice with its count", async () => {
    open(path);
    expect(await screen.findAllByRole("button", { name: "ahmed25-medium-fix" })).toHaveLength(2);
    expect(within(filter()).getAllByRole("radio").map((r) => r.textContent))
      .toEqual(["All8", "Active1", "Done6", "Failed0", "Cancelled1"]);
    expect(filters().every(Boolean)).toBe(true);
  });

  // With nothing to filter they would be controls that do nothing, over the empty list's first step.
  it("don't show while the list loads", async () => {
    ownEngine("slow");
    await waitFor(() => expect(document.querySelector("[aria-busy]")).not.toBeNull()); // the list's placeholder
    expect(filters()).toEqual([null, null]);
  });

  it("don't show when the list didn't load", async () => {
    ownEngine(null);
    expect(await screen.findByRole("heading", { name: "The jobs didn't load" })).toBeInTheDocument();
    expect(filters()).toEqual([null, null]);
  });

  it("don't show over an empty list, so its first step comes first", async () => {
    ownEngine();
    expect(await screen.findByRole("heading", { name: "No jobs yet" })).toBeInTheDocument();
    expect(filters()).toEqual([null, null]);
  });
});

describe("the Jobs screen before any job has run", () => {
  it("says where jobs start, and opens the engine's own dashboard in a new tab", async () => {
    ownEngine();
    expect(await screen.findByRole("heading", { name: "No jobs yet" })).toBeInTheDocument();
    // Every kind of job, and where each starts: not only repairs and A/B tests.
    expect(screen.getByText(/^Each job shows here while it runs, with its progress: a repair \(a case's Repair button\), an A\/B test \(from a finished repair\), a new case or a solve \(on Solve\), a transient plan \(from a solved run\) and pictures \(on Pictures\), and repairs and A\/B tests started from the engine's own dashboard\./))
      .toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to your cases" })).toHaveAttribute("href", "/app/cases");
    expect(screen.getByRole("link", { name: "Go to Solve" })).toHaveAttribute("href", "/app/solve");
    // A repair run in a terminal (as Where to start says to) isn't a job: the list says where it shows instead.
    const empty = screen.getByRole("heading", { name: "No jobs yet" }).parentElement!;
    expect(empty).toHaveTextContent("A repair run in a terminal isn't a job: it shows under Repair runs on the Overview once its copy is made.");
    expect(within(empty).getByRole("link", { name: "Overview" })).toHaveAttribute("href", "/app");
    const dashboard = screen.getByRole("link", { name: "Open the engine's dashboard" });
    expect(dashboard).toHaveAttribute("href", "http://localhost:8765/meshdoctor");
    expect(dashboard).toHaveAttribute("target", "_blank");
    expect(dashboard).toHaveAttribute("rel", "noreferrer");
  });

  it("doesn't call a list that didn't load empty: the message above says why", async () => {
    ownEngine(null);
    expect(await screen.findByRole("heading", { name: "The jobs didn't load" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "No jobs yet" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Open the engine's dashboard" })).toBeNull();
  });
});

describe("the Jobs screen once jobs have run", () => {
  it("still says where they start: its description links the engine's dashboard, in a new tab", async () => {
    ownEngine((DEMO_ANSWERS["/jobs"] as JobList).items.filter((j) => j.state === "done").slice(0, 1));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(screen.queryByRole("heading", { name: "No jobs yet" })).toBeNull(); // nor its button
    const dashboard = screen.getByRole("link", { name: "the engine's dashboard" });
    expect(dashboard).toHaveAttribute("href", "http://localhost:8765/meshdoctor");
    expect(dashboard).toHaveAttribute("target", "_blank");
    expect(dashboard).toHaveAttribute("rel", "noreferrer");
  });

  it("names the dashboard without linking it in the demo, which has no engine of its own", async () => {
    open(path);
    // The description, and under How this screen works where each kind of job starts, with the Overview's link.
    expect(await screen.findByText("Everything the engine has run or is running, one big job at a time to keep memory safe.")).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === "DIV" && /^Jobs start here or from the engine's dashboard: repairs \(from Cases and Repairs\), A\/B tests \(from A\/B tests or a finished repair's report\), new cases and solves \(from Solve and a run's page\), transient plans \(from a run's page or Cases\) and pictures \(from Pictures\)\. A repair run in a terminal shows on the Overview instead\.$/.test(el.textContent ?? ""))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute("href", "/demo"); // the demo's own
    expect(screen.queryByRole("link", { name: "the engine's dashboard" })).toBeNull();
  });
});

describe("the Jobs screen's filter by name", () => {
  it("keeps the jobs whose name has what's typed, in the address beside the state's filter, counts them and says what it found", async () => {
    const { router } = open(`${path}?show=done`);
    expect(await screen.findByRole("button", { name: "pitzdaily-fix" })).toBeInTheDocument();
    const box = screen.getByRole("searchbox", { name: "Filter jobs" });
    await userEvent.type(box, "PITZ");
    expect(router.state.location.search).toBe("?show=done&q=PITZ");
    expect(rows()).toHaveLength(1);
    expect(within(filter()).getByRole("radio", { name: /^All/ })).toHaveTextContent("All1");
    await waitFor(() => expect(said()).toBe("1 of 8 jobs"), { timeout: 2000 }); // once the typing stops
    await userEvent.clear(box);
    await userEvent.type(box, "nothing-like-it");
    expect(screen.getByRole("heading", { name: "No job matches" })).toBeInTheDocument();
    await waitFor(() => expect(said()).toBe("No job matches"), { timeout: 2000 });
  });
});
