// SPDX-License-Identifier: GPL-3.0-or-later
import { act, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Transport } from "@/engine/client";
import type { Job, JobList, JobState } from "@/engine/types";
import { renderScreen } from "@/test/render";
import { jobEndsSaid, useJobEndsSaid } from "./jobEnds";

/** What the app said to a screen reader, in order. */
const told = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/announce", () => ({ announce: (text: string) => { told.push(text); } }));
beforeEach(() => { told.length = 0; });

const job = (name: string, state: JobState, kind: Job["kind"] = "repair"): Job => ({
  id: `20261127-120000-${kind}-${name}`, kind, name, state, created: "2026-11-27T12:00:00Z", log: "log", params: {},
  runner: "local", schemaVersion: "1.0",
});
const states = (...jobs: Job[]) => new Map(jobs.map((j) => [j.id, j.state]));

describe("a job's end, in words", () => {
  it("names each job that was waiting or running and has ended, by its kind and name, and how it ended", () => {
    const before = states(job("a-fix", "running"), job("b-fix", "queued"), job("c-fix", "running", "abtest"),
      job("d", "running", "solve"));
    const now = [job("a-fix", "done"), job("b-fix", "failed"), job("c-fix", "cancelled", "abtest"), job("d", "running", "solve")];
    expect(jobEndsSaid(before, now)).toBe("Repair a-fix is done. Repair b-fix failed. A/B test c-fix was cancelled.");
  });

  it("says nothing of a job that was over already, or that it first sees over", () => {
    expect(jobEndsSaid(states(job("a-fix", "done")), [job("a-fix", "done"), job("new-fix", "failed")])).toBe("");
    expect(jobEndsSaid(new Map(), [job("a-fix", "done")])).toBe("");
    expect(jobEndsSaid(states(job("a-fix", "queued")), [job("a-fix", "running")])).toBe(""); // started, not ended
  });
});

function Watch() {
  useJobEndsSaid();
  return null;
}

describe("a job's end, said to a screen reader on whichever screen is open", () => {
  it("is said once, when the jobs list first shows it, not of the jobs over when the screen opened", async () => {
    const list: JobList = { items: [job("ahmed-25-coarse-fix", "running"), job("old-fix", "done")] } as JobList;
    const transport: Transport = { kind: "engine", scope: "ends", request: async <T,>() => structuredClone(list) as T };
    const { qc } = renderScreen(<Watch />, { transport });
    await waitFor(() => expect(qc.getQueryData(["ends", "jobs"])).toBeDefined());
    expect(told).toEqual([]);

    const progress = { fraction: 0.5, step: "checkMesh", updated: null };
    act(() => { qc.setQueryData(["ends", "jobs"], { items: [{ ...job("ahmed-25-coarse-fix", "running"), progress }, job("old-fix", "done")] }); });
    expect(told).toEqual([]); // a running job's progress isn't news

    act(() => { qc.setQueryData(["ends", "jobs"], { items: [job("ahmed-25-coarse-fix", "done"), job("old-fix", "done")] }); });
    await waitFor(() => expect(told).toEqual(["Repair ahmed-25-coarse-fix is done."]));
    act(() => { qc.setQueryData(["ends", "jobs"], { items: [{ ...job("ahmed-25-coarse-fix", "done"), finished: "2026-11-27T12:05:00Z" }, job("old-fix", "done")] }); });
    expect(told).toEqual(["Repair ahmed-25-coarse-fix is done."]); // said once
  });
});
