// SPDX-License-Identifier: GPL-3.0-or-later
// A job dialog's start button (StartButton, dialogParts.tsx): while its job can't start it stays in the Tab order,
// greyed, saying why under it, and a press puts the focus on the first field to fix (onStart, startWhy.ts); the
// words for why.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import type { Job } from "@/engine/types";
import { StartButton } from "./dialogParts";
import { busyWhy, firstWhy, FIX, onStart } from "./startWhy";

/** A start form as the dialogs have it: a name field, marked wrong when `wrong`, Cancel and the start button. */
function Form({ ready, wrong = false, pending, why, submit }: {
  ready: boolean; wrong?: boolean; pending?: boolean; why?: string; submit: () => void;
}) {
  return (
    <form onSubmit={onStart(ready, submit)} noValidate>
      <label>
        Name <input aria-invalid={wrong || undefined} />
      </label>
      <Button type="button" variant="secondary">Cancel</Button>
      <StartButton ready={ready} pending={pending} why={why}>Start</StartButton>
    </form>
  );
}

const start = () => screen.getByRole("button", { name: "Start" });

describe("a job dialog's start button", () => {
  it("starts the job when it can, with nothing said under it", async () => {
    const user = userEvent.setup();
    const submit = vi.fn();
    render(<Form ready why={FIX} submit={submit} />);
    expect(start()).not.toHaveAttribute("aria-disabled");
    expect(start()).not.toHaveAccessibleDescription();
    expect(screen.queryByText(FIX)).toBeNull();
    await user.click(start());
    expect(submit).toHaveBeenCalledOnce();
  });

  it("while it can't, stays in the Tab order, greyed, saying why; a press puts the focus on the field to fix", async () => {
    const user = userEvent.setup();
    const submit = vi.fn();
    render(<Form ready={false} wrong why={FIX} submit={submit} />);
    // Not `disabled`, which would take it out of the Tab order and hide why from a keyboard or a screen reader.
    expect(start()).not.toBeDisabled();
    expect(start()).toHaveAttribute("aria-disabled", "true");
    expect(start()).toHaveAccessibleDescription(FIX);
    expect(screen.getByText(FIX)).toBeVisible();
    await user.tab();
    await user.tab();
    await user.tab();
    expect(start()).toHaveFocus(); // after the name field and Cancel
    await user.keyboard("{Enter}");
    expect(submit).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
  });

  it("with no field marked wrong, a press keeps the focus on it, where its reason is read", async () => {
    const user = userEvent.setup();
    const submit = vi.fn();
    render(<Form ready={false} why="Pick a case first." submit={submit} />);
    await user.click(start());
    expect(submit).not.toHaveBeenCalled();
    expect(start()).toHaveFocus();
    expect(start()).toHaveAccessibleDescription("Pick a case first.");
  });

  it("outside a form, does what it does when it can, and nothing while it can't", async () => {
    const user = userEvent.setup();
    const begin = vi.fn();
    const { rerender } = render(<StartButton ready={false} why="The demo can't plan." onClick={begin}>Plan</StartButton>);
    const plan = screen.getByRole("button", { name: "Plan" });
    expect(plan).toHaveAttribute("type", "button");
    expect(plan).toHaveAttribute("aria-disabled", "true");
    expect(plan).toHaveAccessibleDescription("The demo can't plan.");
    await user.click(plan);
    expect(begin).not.toHaveBeenCalled();
    rerender(<StartButton ready why="The demo can't plan." onClick={begin}>Plan</StartButton>);
    expect(plan).not.toHaveAttribute("aria-disabled");
    await user.click(plan);
    expect(begin).toHaveBeenCalledOnce();
  });

  it("says nothing under it while the job it started is on its way", () => {
    render(<Form ready={false} pending why={FIX} submit={vi.fn()} />);
    expect(start()).toHaveAttribute("aria-disabled", "true");
    expect(start()).not.toHaveAccessibleDescription();
    expect(screen.queryByText(FIX)).toBeNull();
  });
});

describe("the words for why a job can't start", () => {
  it("are the first reason that holds, or none", () => {
    expect(firstWhy([[false, "Pick a case first."], [true, FIX], [true, "Later."]])).toBe(FIX);
    expect(firstWhy([[null, "Pick a case first."], [0, FIX]])).toBeUndefined();
    expect(firstWhy([[true, undefined]])).toBeUndefined(); // a reason with no words: nothing said
  });

  it("name a job the engine is running, which has to finish first", () => {
    expect(busyWhy({ kind: "repair", name: "pitzdaily-fix" } as Job)).toBe("Repair pitzdaily-fix has to finish first.");
    expect(busyWhy({ kind: "abtest", name: "ahmed-ab" } as Job)).toBe("A/B test ahmed-ab has to finish first.");
    expect(busyWhy({ kind: "later", name: "x" } as unknown as Job)).toBe("later x has to finish first."); // a newer engine's
    expect(busyWhy(undefined)).toBeUndefined();
  });
});
