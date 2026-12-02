// SPDX-License-Identifier: GPL-3.0-or-later
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TitleMark, useTitle } from "./useTitle";

function Screen({ title }: { title?: string }) {
  useTitle(title);
  return null;
}

describe("the tab's title", () => {
  it("is the screen's and the app's name, with the demo's mark first where the frame gives it", () => {
    const { rerender } = render(<Screen title="Jobs" />);
    expect(document.title).toBe("Jobs · Mesh Doctor");
    rerender(<TitleMark.Provider value="Demo"><Screen title="Jobs" /></TitleMark.Provider>);
    expect(document.title).toBe("Demo: Jobs · Mesh Doctor");
    rerender(<Screen title="Jobs" />);
    expect(document.title).toBe("Jobs · Mesh Doctor");
  });

  it("is the site's own where the page gives none", () => {
    render(<TitleMark.Provider value="Demo"><Screen /></TitleMark.Provider>);
    expect(document.title).toBe("Mesh Doctor: race-car aero in OpenFOAM, from mesh to downforce");
  });
});
