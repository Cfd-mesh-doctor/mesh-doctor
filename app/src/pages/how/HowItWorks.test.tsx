// SPDX-License-Identifier: GPL-3.0-or-later
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { SAMPLES } from "@/report/samples";
import { renderScreen } from "@/test/render";
import { HowItWorks } from "./HowItWorks";

describe("How it works", () => {
  it("puts a button by each step's heading that copies the step's address", async () => {
    const user = userEvent.setup(); // its clipboard stands in for the browser's
    renderScreen(<HowItWorks />, { path: "/how-it-works" });
    const steps = within(screen.getByRole("navigation", { name: "On this page" })).getAllByRole("link");
    expect(screen.getAllByRole("button", { name: /^Copy a link to/ })).toHaveLength(steps.length);
    await user.click(screen.getByRole("button", { name: "Copy a link to “Detect”" }));
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/how-it-works#detect`);
    expect(screen.getByRole("region", { name: /Detect/ })).toBe(document.getElementById("detect"));
  });

  it("links each \"See one\" straight to its sample report", () => {
    renderScreen(<HowItWorks />, { path: "/how-it-works" });
    const names = SAMPLES.map((s) => s.name);
    for (const [label, name] of [["the 25° sample", "ahmed25-medium-fix"], ["the 35° sample", "ahmed35-medium-fix"]] as const) {
      expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", `/report?sample=${name}`);
      expect(names).toContain(name);
    }
  });

  it("lists the seven steps, and each contents link leads to its step", async () => {
    const { router } = renderScreen(<HowItWorks />, { path: "/how-it-works" });
    expect(screen.getByRole("heading", { level: 1, name: "How Mesh Doctor works" })).toBeInTheDocument();
    expect(document.title).toBe("How it works · Mesh Doctor");
    const steps = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(steps).toEqual([
      "From a case to a comparison", "Each step is a command", "01Detect", "02Highlight", "03Correct",
      "04Did it help? The A/B test", "05The convergence judge", "06Hotspots and the map", "07The dashboard",
    ]);

    const links = within(screen.getByRole("navigation", { name: "On this page" })).getAllByRole("link");
    expect(links).toHaveLength(7);
    for (const a of links) {
      const id = a.getAttribute("href")?.split("#")[1] ?? "";
      const step = document.getElementById(id);
      expect(step, a.textContent ?? "").not.toBeNull();
      expect(within(step as HTMLElement).getByRole("heading", { level: 2 }).textContent).toBe(a.textContent);
    }
    await userEvent.click(screen.getByRole("link", { name: "The convergence judge" }));
    expect(router.state.location).toMatchObject({ pathname: "/how-it-works", hash: "#judge" });
  });

  it("leads with the whole path, each step with its commands and a link to where it is told", async () => {
    const { router } = renderScreen(<HowItWorks />, { path: "/how-it-works" });
    expect(screen.getByText(/takes a race-car case in OpenFOAM from its mesh to its downforce/)).toBeInTheDocument();
    const card = screen.getByRole("heading", { level: 2, name: "From a case to a comparison" }).closest("section");
    const steps = within(card as HTMLElement).getAllByRole("listitem");
    expect(steps.map((s) => within(s).getByRole("heading", { level: 3 }).textContent)).toEqual([
      "Make a case", "Check and repair its mesh", "Solve it", "Read its numbers", "Compare",
    ]);
    expect(steps.map((s) => Array.from(s.querySelectorAll("code"), (c) => c.textContent))).toEqual([
      ["meshdoctor new"], ["meshdoctor full", "meshdoctor ab"], ["meshdoctor solve", "meshdoctor judge"],
      ["meshdoctor results", "meshdoctor pictures"], ["meshdoctor compare"],
    ]);

    // The first leads to Your own case; the others each to the part of this page that tells it.
    const links = steps.map((s) => within(s).getByRole("link"));
    expect(links[0]).toHaveAttribute("href", "/your-own-case");
    expect(links.slice(1).map((a) => a.getAttribute("href")?.split("#")[1])).toEqual([
      "detect", "judge", "results", "compare",
    ]);
    expect(document.getElementById("results")?.textContent).toBe("A solved case's results");
    expect(document.getElementById("compare")?.textContent).toMatch(/^meshdoctor compare <a> <b>/);
    await userEvent.click(links[4] as HTMLElement);
    expect(router.state.location).toMatchObject({ pathname: "/how-it-works", hash: "#compare" });
  });

  it("shows the doc's tables, with its code as code", () => {
    renderScreen(<HowItWorks />, { path: "/how-it-works" });
    const commands = screen.getByRole("table", { name: "What each command needs and gives" });
    expect(within(commands).getAllByRole("row")).toHaveLength(15);
    expect(within(commands).getAllByRole("row").slice(1, 5).map((r) => within(r).getAllByRole("cell")[0]?.textContent))
      .toEqual(["new", "inspect, fix, full", "ab", "solve"]);
    expect(within(commands).getByText("constant/polyMesh").tagName).toBe("CODE");

    const profiles = screen.getByRole("table", { name: "The targets of each profile" });
    const strict = within(profiles).getByRole("row", { name: /strict/ });
    expect(within(strict).getAllByRole("cell").map((c) => c.textContent)).toEqual(["strict", "60°", "3", "4", "0.1", "0.05"]);

    const verdicts = screen.getByRole("table", { name: "The verdicts for a steady run" });
    expect(within(verdicts).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0]?.textContent)).toEqual([
      "converged", "statistically steady", "still converging", "not converged",
    ]);
  });
});
