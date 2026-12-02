// SPDX-License-Identifier: GPL-3.0-or-later
// What a case was made from (MadeFrom.tsx): the case a copy or a transient run was made from, as the link to its page
// once the engine is known to have it and its name as text where it hasn't; a template's name as words, as a template
// has no page; nothing for a case you made; and a line's parts joined, the ones it has.
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { demoTransport } from "@/demo/transport";
import { renderScreen } from "@/test/render";
import { joined, madeFromNode, sourceOf } from "./MadeFrom";

/** A line on a screen of the demo, whose cases folder has the Ahmed body's cases. */
const line = (node: ReactNode) =>
  renderScreen(<p data-testid="line">{node}</p>, { path: "/demo/cases", transport: demoTransport(undefined, 0) });

describe("what a case was made from", () => {
  it("names the case a copy copies as the link to its page, once the engine is known to have it", async () => {
    line(madeFromNode({ copyOf: "ahmed-25-medium" }, undefined, true));
    const link = await screen.findByRole("link", { name: "ahmed-25-medium" });
    expect(link).toHaveAttribute("href", "/demo/cases/ahmed-25-medium");
    expect(screen.getByTestId("line")).toHaveTextContent(/^A copy of ahmed-25-medium$/);
  });

  it("names the steady run a transient run starts from the same way, mid-sentence, and a gone case's as text", async () => {
    line(<>Solved to 0.5 s ({madeFromNode({ transientOf: "ahmed-25-coarse" })}); {madeFromNode({ copyOf: "renamed" })}</>);
    expect(await screen.findByRole("link", { name: "ahmed-25-coarse" })).toHaveAttribute("href", "/demo/cases/ahmed-25-coarse");
    // The engine's cases are in, and haven't renamed: its name is text, in the same box a link would have.
    expect(screen.queryByRole("link", { name: "renamed" })).toBeNull();
    expect(screen.getByText("renamed").tagName).toBe("SPAN");
    expect(screen.getByTestId("line")).toHaveTextContent(
      /^Solved to 0.5 s \(a transient run of ahmed-25-coarse\); a copy of renamed$/);
  });

  it("says a template's name in words, as a template has no page, and nothing of a case you made", () => {
    const templates = [{ name: "ahmed-body", label: "Ahmed body" }];
    expect(madeFromNode({ template: "ahmed-body" }, templates, true)).toBe("Made from the Ahmed body template");
    expect(madeFromNode({ template: "ahmed-body" }, templates)).toBe("made from the Ahmed body template");
    expect(madeFromNode(null)).toBeNull();
    expect(madeFromNode(undefined, templates, true)).toBeNull();
  });

  it("takes the case a transient run starts from before the one it copies", () => {
    expect(sourceOf({ transientOf: "steady", copyOf: "mine" })).toBe("steady");
    expect(sourceOf({ copyOf: "mine" })).toBe("mine");
    expect(sourceOf({ template: "ahmed-body" })).toBeNull();
    expect(sourceOf(null)).toBeNull();
  });
});

describe("a line's parts, joined", () => {
  it("joins the parts it has, words or words with a link, and is nothing with none", () => {
    render(<p data-testid="parts">{joined(["Solve", null, false, "", <a key="a" href="/x">a copy of x</a>, "to iteration 200"])}</p>);
    expect(screen.getByTestId("parts")).toHaveTextContent(/^Solve · a copy of x · to iteration 200$/);
    expect(screen.getByRole("link", { name: "a copy of x" })).toBeInTheDocument();
    expect(joined([null, false, ""])).toBeNull();
    render(<p data-testid="comma">{joined(["A copy of mine", "0.48 M cells"], ", ")}</p>);
    expect(screen.getByTestId("comma")).toHaveTextContent("A copy of mine, 0.48 M cells");
  });
});
