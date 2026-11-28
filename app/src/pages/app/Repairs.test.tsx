// SPDX-License-Identifier: GPL-3.0-or-later
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DEMO_ANSWERS, demoTransport } from "@/demo/transport";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import type { Job, RepairSummary } from "@/engine/types";
import { renderScreen } from "@/test/render";
import { said } from "@/test/said";
import { Repairs } from "./Repairs";
import { jobOf, runGroup, runLink, shownJobState } from "./runs";

const path = "/demo/repairs";
/** The demo's six runs: three unchanged, one improved, one that made a number worse, and one cancelled. */
const open = (at = path) => renderScreen(<Repairs />, { path, at, transport: demoTransport(undefined, 0) });
const filter = () => screen.getByRole("radiogroup", { name: "Show repair runs" });
/** The table's rows, without its head. */
const rows = () => screen.getAllByRole("row").slice(1);

const run = (verdict: RepairSummary["verdict"]): RepairSummary => ({ name: "r", status: {}, verdict });

describe("a repair run's group", () => {
  it("is its verdict's, and a run that made any number worse is worse, whatever else it improved", () => {
    expect(runGroup(run({ improved: ["maxSkewness"], regressions: [], unchanged: [] }))).toBe("improved");
    expect(runGroup(run({ improved: [], regressions: [], unchanged: ["maxSkewness"] }))).toBe("unchanged");
    expect(runGroup(run({ improved: ["maxSkewness"], regressions: ["minVolRatio"], unchanged: [] }))).toBe("worse");
    expect(runGroup(run(null))).toBe("unfinished");
  });
});

describe("where a repair run leads", () => {
  const job = (state: Job["state"]) => ({ id: "j1", kind: "repair", name: "r", state }) as Job;

  it("is its report once it has a verdict, else its job: Progress while it runs, Details once it stopped", () => {
    expect(runLink(run({ improved: [], regressions: [], unchanged: [] }), job("done"))).toEqual({ path: "/repairs/r/report", label: "Report" });
    expect(runLink(run(null), job("running"))).toEqual({ path: "/jobs?job=j1", label: "Progress" });
    expect(runLink(run(null), job("failed"))).toEqual({ path: "/jobs?job=j1", label: "Details" });
    expect(runLink(run(null), undefined)).toBeNull(); // made in a terminal and not finished: nowhere to go
  });

  it("shows its job's state in place of its verdict only while the job says why it has none", () => {
    expect(shownJobState(run(null), job("running"))).toBe("running");
    expect(shownJobState(run(null), job("cancelled"))).toBe("cancelled");
    expect(shownJobState(run(null), job("done"))).toBeNull(); // finished without a verdict: "No verdict"
    expect(shownJobState(run({ improved: [], regressions: [], unchanged: [] }), job("running"))).toBeNull();
    expect(shownJobState(run(null), undefined)).toBeNull();
  });

  it("takes the run's newest repair job, and never an A/B test of the same name", () => {
    const jobs = [
      { id: "ab", kind: "abtest", name: "r", state: "running" },
      { id: "new", kind: "repair", name: "r", state: "done" },
      { id: "old", kind: "repair", name: "r", state: "failed" },
    ] as Job[];
    expect(jobOf(jobs, "r")?.id).toBe("new");
    expect(jobOf(jobs, "other")).toBeUndefined();
  });
});

describe("the Repairs screen", () => {
  it("lists every run with its case and verdict, each named link going to its report", async () => {
    open();
    const report = await screen.findByRole("link", { name: "ahmed35-medium-fix" });
    expect(screen.getByRole("link", { name: "checkMesh" })).toHaveAttribute("href", "/glossary#checkmesh"); // in the glossary
    expect(report).toHaveAttribute("href", "/demo/repairs/ahmed35-medium-fix/report");
    expect(rows()).toHaveLength(6);
    const row = report.closest("tr")!;
    expect(row).toHaveTextContent("ahmed-35-medium"); // its case
    expect(within(row).getByText("Improved 4")).toBeInTheDocument();
    expect(within(row).getByText("Strict")).toBeInTheDocument(); // the limits its checkMesh used
    expect(within(row).getByRole("link", { name: "Report of ahmed35-medium-fix" })).toHaveAttribute("href", "/demo/repairs/ahmed35-medium-fix/report");
    await waitFor(() => expect(document.title).toBe("Repairs · Mesh Doctor"));
  });

  it("says what the job of a run without a verdict did, and links its details", async () => {
    open();
    const stopped = await screen.findByRole("link", { name: "ahmed25-fine-strict" }); // the demo's cancelled repair
    const details = "/demo/jobs?job=20261121-130141-repair-ahmed25-fine-strict-0266";
    expect(stopped).toHaveAttribute("href", details);
    const row = stopped.closest("tr")!;
    expect(within(row).getByText("Cancelled")).toBeInTheDocument();
    expect(row).toHaveTextContent("checkMesh (before)"); // its last step, as it has no case to name yet
    expect(within(row).getByRole("link", { name: "Details of ahmed25-fine-strict" })).toHaveAttribute("href", details);
  });

  it("keeps its filter in the address, so a reload or a link keeps it", async () => {
    const { router } = open(`${path}?show=worse`);
    expect(await screen.findByRole("link", { name: "pitzdaily-fix" })).toBeInTheDocument();
    expect(within(filter()).getByRole("radio", { checked: true })).toHaveTextContent(/^Worse/);
    expect(rows()).toHaveLength(1);
    expect(within(filter()).getByRole("radio", { name: /^Unchanged/ })).toHaveTextContent("Unchanged3");

    await userEvent.click(within(filter()).getByRole("radio", { name: /^Improved/ }));
    expect(router.state.location.search).toBe("?show=improved");
    expect(rows()).toHaveLength(1);

    await userEvent.click(within(filter()).getByRole("radio", { name: /^Not finished/ }));
    expect(rows()).toHaveLength(1);

    await userEvent.click(within(filter()).getByRole("radio", { name: /^All/ }));
    expect(router.state.location.search).toBe("");
    expect(rows()).toHaveLength(6);
  });

  it("shows every run for a filter it doesn't know", async () => {
    open(`${path}?show=everything`);
    expect(await screen.findByRole("link", { name: "pitzdaily-fix" })).toBeInTheDocument();
    expect(rows()).toHaveLength(6);
  });
});

/** An engine of your own whose /repairs answer is given (null: it doesn't answer; "slow": not yet). */
function ownEngine(repairs: RepairSummary[] | null | "slow") {
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(_method: string, route: string) => {
      const at = route.split("?")[0];
      if (at === "/repairs") {
        if (repairs === "slow") return new Promise<T>(() => {}); // an answer that doesn't come
        if (repairs) return { items: repairs } as T;
      }
      if (at === "/jobs") return { items: [] } as T;
      throw new EngineError("unreachable", "nothing answered");
    },
  };
  return renderScreen(<Repairs />, { path: "/app/repairs", transport });
}

describe("the Repairs screen before any run", () => {
  it("says where a repair starts, with a way to the cases", async () => {
    ownEngine([]);
    expect(await screen.findByRole("heading", { name: "No repair runs yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to your cases" })).toHaveAttribute("href", "/app/cases");
  });

  it("doesn't call a list that didn't load empty", async () => {
    ownEngine(null);
    expect(await screen.findByRole("heading", { name: "The repair runs didn't load" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "No repair runs yet" })).toBeNull();
  });
});

/** The filters over the list, where they show: the verdicts' choice and the box for a name. */
const filters = () => [
  screen.queryByRole("radiogroup", { name: "Show repair runs" }),
  screen.queryByRole("searchbox", { name: "Filter repair runs" }),
];

describe("the Repairs screen's filters", () => {
  it("show once the list has something in it, each choice with its count", async () => {
    open();
    expect(await screen.findByRole("link", { name: "pitzdaily-fix" })).toBeInTheDocument();
    expect(within(filter()).getAllByRole("radio").map((r) => r.textContent))
      .toEqual(["All6", "Improved1", "Unchanged3", "Worse1", "Not finished1"]);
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
    expect(await screen.findByRole("heading", { name: "The repair runs didn't load" })).toBeInTheDocument();
    expect(filters()).toEqual([null, null]);
  });

  it("don't show over an empty list, so its first step comes first", async () => {
    ownEngine([]);
    expect(await screen.findByRole("heading", { name: "No repair runs yet" })).toBeInTheDocument();
    expect(filters()).toEqual([null, null]);
  });
});

it("the demo's recorded runs are the ones the screen counts", () => {
  expect((DEMO_ANSWERS["/repairs"] as { items: unknown[] }).items).toHaveLength(6);
});

describe("the Repairs screen's filter by name", () => {
  it("keeps the runs whose name or case has what's typed, in the address beside the verdict's filter, counts them and says what it found", async () => {
    const { router } = open(`${path}?show=worse`);
    expect(await screen.findByRole("link", { name: "pitzdaily-fix" })).toBeInTheDocument();
    const box = screen.getByRole("searchbox", { name: "Filter repair runs" });
    await userEvent.type(box, "ahmed25");
    expect(router.state.location.search).toBe("?show=worse&q=ahmed25");
    expect(screen.getByRole("heading", { name: "No repair runs in this view" })).toBeInTheDocument();
    await waitFor(() => expect(said()).toBe("No repair runs in this view"), { timeout: 2000 }); // as the typing stops
    await userEvent.click(within(filter()).getByRole("radio", { name: /^All/ }));
    expect(router.state.location.search).toBe("?q=ahmed25");
    expect(rows()).toHaveLength(4);
    expect(within(filter()).getByRole("radio", { name: /^All/ })).toHaveTextContent("All4");
    await userEvent.clear(box);
    await userEvent.type(box, "PITZ"); // whatever the case of its letters
    expect(rows()).toHaveLength(1);
    await waitFor(() => expect(said()).toBe("1 of 6 repair runs"), { timeout: 2000 });
    await userEvent.clear(box);
    await userEvent.type(box, "nothing-like-it");
    expect(screen.getByRole("heading", { name: "No repair run matches" })).toBeInTheDocument();
    await waitFor(() => expect(said()).toBe("No repair run matches"), { timeout: 2000 });
  });
});
