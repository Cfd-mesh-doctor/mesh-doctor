// SPDX-License-Identifier: GPL-3.0-or-later
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Symbols } from "./Sym";

/** What `text` reads as, with each symbol in brackets. */
function marked(text: string): string {
  const { container } = render(<p><Symbols text={text} /></p>);
  container.querySelectorAll(".sym").forEach((s) => { s.textContent = `[${s.textContent}]`; });
  return container.textContent ?? "";
}

describe("Symbols", () => {
  it("puts each force coefficient's symbol in the mono font, a translator leaving it as it is", () => {
    const { container } = render(<p><Symbols text="ClA (downforce)" /></p>);
    const sym = container.querySelector("span.sym");
    expect(sym).toHaveTextContent(/^ClA$/);
    expect(sym).toHaveAttribute("translate", "no");
    expect(container).toHaveTextContent(/^ClA \(downforce\)$/);
    expect(marked("Each force group's CdA and ClA, and its Cd and Cl.")).toBe("Each force group's [CdA] and [ClA], and its [Cd] and [Cl].");
    expect(marked("Lift Cl 0.295; Cd 0.280 (Cd 0.299)")).toBe("Lift [Cl] 0.295; [Cd] 0.280 ([Cd] 0.299)");
  });

  it("keeps ClA/CdA as one, and a symbol inside a longer name as it is", () => {
    expect(marked("ClA/CdA: its downforce over its drag")).toBe("[ClA/CdA]: its downforce over its drag");
    expect(marked("Cl/Cd")).toBe("[Cl]/[Cd]");
    expect(marked("CdChart, aClA, Cl2, Cd-max, the Clark Y and Cp,t")).toBe("CdChart, aClA, Cl2, Cd-max, the Clark Y and Cp,t");
  });

  it("is the words as they are when they name none", () => {
    const { container } = render(<p><Symbols text="Aero balance (front)" /></p>);
    expect(container.querySelector(".sym")).toBeNull();
    expect(container).toHaveTextContent(/^Aero balance \(front\)$/);
    expect(marked("")).toBe("");
  });
});
