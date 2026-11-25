// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CamelCaseName, PageHeader } from "./page";

describe("a screen's header", () => {
  it("says what the screen is for in a sentence, and the rest under How this screen works, shut until it's opened", async () => {
    render(<PageHeader title="Cases" description="The cases, each with its latest repair." more="Every repair works on a copy." />);
    expect(screen.getByRole("heading", { level: 1, name: "Cases" })).toBeInTheDocument();
    expect(screen.getByText("The cases, each with its latest repair.")).toBeVisible();
    const rest = screen.getByText("Every repair works on a copy.");
    expect(rest).not.toBeVisible();
    await userEvent.click(screen.getByText("How this screen works"));
    expect(rest).toBeVisible();
  });

  it("has no How this screen works when its sentence says it all", () => {
    render(<PageHeader title="Solve" description="Make a case, or solve one of yours." />);
    expect(screen.queryByText("How this screen works")).toBeNull();
  });
});

describe("a camelCase name", () => {
  it("offers a break where each of its words starts, and reads as it is", () => {
    const { container } = render(<p><CamelCaseName name="forceCoeffs2Wing" /> <CamelCaseName name="body" /></p>);
    const p = container.querySelector("p")!;
    expect(p.textContent).toBe("forceCoeffs2Wing body");
    const breaks = [...p.childNodes].map((n) => (n.nodeName === "WBR" ? "|" : n.textContent)).join("");
    expect(breaks).toBe("force|Coeffs2|Wing body");
  });
});
