// SPDX-License-Identifier: GPL-3.0-or-later
// The rest of what a card or a screen says about itself: closed under its label until asked for.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CardMore, More } from "./More";

describe("a card's or a screen's more", () => {
  it("keeps the rest closed under How to read it until asked for", async () => {
    const user = userEvent.setup();
    render(<CardMore>Each mean is over the window.</CardMore>);
    const body = screen.getByText("Each mean is over the window.");
    expect(body).not.toBeVisible();
    await user.click(screen.getByText("How to read it"));
    expect(body).toBeVisible();
    await user.click(screen.getByText("How to read it"));
    expect(body).not.toBeVisible();
  });

  it("takes a label of its own", () => {
    render(<More label="How it works">What it starts.</More>);
    expect(screen.getByText("How it works").closest("summary")).not.toBeNull();
    expect(screen.getByText("What it starts.")).not.toBeVisible();
  });
});
