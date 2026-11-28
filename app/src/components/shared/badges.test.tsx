// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { JudgeBadge } from "./badges";

describe("the judge's badge with its reason", () => {
  it("links the reason to the glossary where one run's verdict stands alone, as tall as a finger needs", () => {
    render(<JudgeBadge verdict="not converged (plateau/oscillation)" why term />);
    expect(screen.getByText("Not converged")).toBeInTheDocument();
    const reason = screen.getByRole("link", { name: "plateau/oscillation" });
    expect(reason).toHaveAttribute("href", "/glossary#plateau--oscillation");
    expect(reason).toHaveClass("min-h-6");
  });

  it("leaves it as words in a list, Compare's two sides or a phone's card", () => {
    render(<JudgeBadge verdict="not converged (plateau/oscillation)" why />);
    expect(screen.getByText("plateau/oscillation")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
