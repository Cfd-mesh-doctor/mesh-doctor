// SPDX-License-Identifier: GPL-3.0-or-later
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderScreen } from "@/test/render";
import { Glossary } from "./Glossary";
import { GLOSSARY } from "./terms";

describe("Glossary", () => {
  it("shows the doc's opening, then each word as a section at its anchor, listed on the page too", () => {
    renderScreen(<Glossary />, { path: "/glossary" });
    expect(screen.getByRole("heading", { level: 1, name: "Glossary" })).toBeInTheDocument();
    expect(document.title).toBe("Glossary · Mesh Doctor");
    expect(screen.getByText(/^The words a newcomer meets first in Mesh Doctor/)).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(GLOSSARY.map((s) => s.title));
    const courant = screen.getByRole("region", { name: "Courant number" });
    expect(courant).toHaveAttribute("id", "courant-number"); // where a screen's Courant number opens it
    expect(courant).toHaveTextContent("How many cells the flow crosses in one time step");
    expect(within(screen.getByRole("region", { name: "The judge's verdict" })).getByRole("link", { name: "How it works" }))
      .toHaveAttribute("href", "/how-it-works");
  });
});
