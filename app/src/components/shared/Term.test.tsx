// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Term, WithTerm } from "./Term";

describe("a word the glossary explains", () => {
  it("links to its entry in a new tab, so the screen and what's typed on it stay", () => {
    render(<p>The largest <Term name="courant">Courant number</Term> sets the time step.</p>);
    const link = screen.getByRole("link", { name: "Courant number" });
    expect(link).toHaveAttribute("href", "/glossary#courant-number");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
    expect(link.parentElement).toHaveTextContent("The largest Courant number sets the time step.");
  });

  it("links the first match in a sentence made elsewhere, and leaves one without it as it is", () => {
    const { rerender } = render(<p><WithTerm text="plateau/oscillation; plateau/oscillation" word={/plateau ?\/ ?oscillation/} name="plateau" /></p>);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link")).toHaveTextContent(/^plateau\/oscillation$/);
    expect(screen.getByRole("paragraph")).toHaveTextContent("plateau/oscillation; plateau/oscillation");
    rerender(<p><WithTerm text="steady" word={/plateau ?\/ ?oscillation/} name="plateau" /></p>);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("paragraph")).toHaveTextContent("steady");
  });
});
