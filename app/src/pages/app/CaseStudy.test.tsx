// SPDX-License-Identifier: GPL-3.0-or-later
// A study's case under the header of its run's page and its results page (CaseStudy.tsx): the study it is a case of,
// its value of the setting and its place in the order solved, and the nearest case made either side of it by value,
// each the link to that case's same page; nothing for a case no study has, nor from an engine before API 1.36.
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import { renderScreen } from "@/test/render";
import { studyDoc } from "@/test/studies";
import { CaseStudy } from "./CaseStudy";

/** An engine with study rh (src/test/studies.ts), or one before API 1.36, which has no GET /studies. */
function engine(studies: boolean): Transport {
  return {
    kind: "engine",
    scope: "test",
    async request<T>(_method: string, path: string): Promise<T> {
      if (studies && path === "/studies") return { items: [studyDoc()] } as T;
      throw new EngineError("not-found", `no such API route: ${path}`, 404);
    },
  };
}

const show = (name: string, page: "run" | "results", studies = true) =>
  renderScreen(<CaseStudy name={name} page={page} />, { path: "/app/x", transport: engine(studies) });

describe("a study's case", () => {
  it("on its run's page: its study, its value and place, and the cases either side, each to its run's page", async () => {
    show("rh-2", "run");
    const nav = await screen.findByRole("navigation", { name: "Its study, rh" });
    expect(nav).toHaveTextContent(/^Case 2 of 5 of the study rh, at ground clearance 40\smm/);
    expect(within(nav).getByRole("link", { name: "rh" })).toHaveAttribute("href", "/app/studies/rh");
    expect(within(nav).getByRole("link", { name: /^Lower ground clearance: rh-1, 30\smm$/ }))
      .toHaveAttribute("href", "/app/solve/rh-1");
    expect(within(nav).getByRole("link", { name: /^Higher ground clearance: rh-3, 50\smm$/ }))
      .toHaveAttribute("href", "/app/solve/rh-3");
  });

  it("on its results page, steps to the results of the cases either side, but none past one not made yet", async () => {
    show("rh-4", "results");
    const nav = await screen.findByRole("navigation", { name: "Its study, rh" });
    expect(nav).toHaveTextContent(/^Case 4 of 5 of the study rh, at ground clearance 60\smm/);
    expect(within(nav).getByRole("link", { name: /^Lower ground clearance: rh-3, 50\smm$/ }))
      .toHaveAttribute("href", "/app/results/rh-3");
    expect(within(nav).queryByRole("link", { name: /^Higher/ })).toBeNull();   // rh-5 (80 mm) waits, not made yet
  });

  it("says nothing of a case no study has, nor from an engine before API 1.36", async () => {
    const own = show("wing", "run");
    await waitFor(() => expect(own.qc.getQueryCache().find({ queryKey: ["test", "studies"] })?.state.status).toBe("success"));
    expect(screen.queryByRole("navigation")).toBeNull();
    own.unmount();

    const old = show("rh-2", "run", false);
    await waitFor(() => expect(old.qc.getQueryCache().find({ queryKey: ["test", "studies"] })?.state.status).toBe("error"));
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
