// SPDX-License-Identifier: GPL-3.0-or-later
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderScreen } from "@/test/render";
import { Estimate } from "./Estimate";

describe("Size estimator", () => {
  it("works out the example, follows the fields and keeps them in the address", async () => {
    const { router } = renderScreen(<Estimate />, { path: "/estimate" });
    expect(screen.getByRole("heading", { name: "Size estimator" })).toBeInTheDocument();
    expect(document.title).toBe("Size estimator · Mesh Doctor");
    // The example: 5 M cells, 1000 iterations, 26 GB, 6 ranks, $0.84 an hour.
    expect(screen.getByLabelText("Mesh size")).toHaveValue("5");
    expect(screen.getAllByText("10.5 GB")).toHaveLength(2); // the tile and snappyHexMesh's row
    expect(screen.getByText("2.2 h")).toBeInTheDocument();
    expect(screen.getByText("about 3.3 h, $2.74")).toBeInTheDocument();
    expect(screen.queryAllByText("too big")).toHaveLength(0);

    const cells = screen.getByLabelText("Mesh size");
    await userEvent.clear(cells);
    await userEvent.type(cells, "31.1");
    expect(router.state.location.search).toBe("?cells=31.1");
    expect(screen.getAllByText("too big")).toHaveLength(4);
    expect(screen.getByText(/The solver needs 54\.4 GB, more than 90 % of 26 GB/)).toBeInTheDocument();
    expect(screen.getByText(/ran out of memory: trim the mesh/)).toBeInTheDocument();
    expect(screen.getByText("about 19.0 h, $16")).toBeInTheDocument();

    const ranks = screen.getByLabelText("Solver ranks on this computer");
    await userEvent.clear(ranks);
    await userEvent.type(ranks, "6.5");
    expect(ranks).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Enter a whole number from 1 to 4,096.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Fill in every field with a number in range");

    await userEvent.click(screen.getByRole("button", { name: /back to the example/i }));
    expect(router.state.location.search).toBe("");
    expect(screen.getByLabelText("Mesh size")).toHaveValue("5");
  });

  it("answers in a line above the fields, as on a phone the answers are two screens down, and follows them", async () => {
    renderScreen(<Estimate />, { path: "/estimate" });
    const line = () => screen.getByText(/ on a cloud machine\.$|^Fill in every field/, { selector: "p:not([role])" });
    const cells = screen.getByLabelText("Mesh size");
    expect(line().compareDocumentPosition(cells) & Node.DOCUMENT_POSITION_FOLLOWING, "above the fields").toBeTruthy();
    // the example: everything fits, so the time here and on a cloud machine
    expect(line()).toHaveTextContent(/^Fits in 26 GB\. About 2\.2 h on this computer, or 3\.3 h and \$2\.74 on a cloud machine\.$/);

    // the solve fits, its biggest step (meshing) doesn't
    await userEvent.clear(cells);
    await userEvent.type(cells, "12");
    expect(line()).toHaveTextContent(
      /^The solve fits in 26 GB, snappyHexMesh doesn't\. About 5\.3 h on this computer, or 7\.5 h and \$6\.28 on a cloud machine\.$/);
    // the solve doesn't fit: a cloud machine only
    await userEvent.clear(cells);
    await userEvent.type(cells, "31.1");
    expect(line()).toHaveTextContent(/^Too big for 26 GB\. About 19\.0 h and \$16 on a cloud machine\.$/);
    // a field out of range: no answer, and why
    await userEvent.clear(cells);
    expect(line()).toHaveTextContent(/^Fill in every field with a number in range to see the estimate\.$/);
  });

  it("says a solve under a minute as it is, not about under one", () => {
    renderScreen(<Estimate />, { path: "/estimate", at: "/estimate?cells=0.01&iters=10" });
    expect(screen.getByText(/ on a cloud machine\.$/, { selector: "p" }))
      .toHaveTextContent(/^Fits in 26 GB\. Under 1 min on this computer, or 15 min and \$0\.21 on a cloud machine\.$/);
  });

  it("says what memory to enter, in WSL on Windows and on Linux", () => {
    renderScreen(<Estimate />, { path: "/estimate" });
    // On Linux there is no WSL: OpenFOAM may use the computer's own memory.
    expect(screen.getByLabelText("Memory for OpenFOAM")).toHaveAccessibleDescription(
      "On Windows, what WSL may use: about 26\u00a0GB on a 32\u00a0GB PC. On Linux, the computer's memory.");
  });

  it("opens an estimate from a link", () => {
    renderScreen(<Estimate />, { path: "/estimate", at: "/estimate?cells=0.84&iters=300&cores=4" });
    expect(screen.getByLabelText("Mesh size")).toHaveValue("0.84");
    expect(screen.getByLabelText("Iterations")).toHaveValue("300");
    expect(screen.getByText("10 min")).toBeInTheDocument();
    expect(screen.getByText("about 24 min, $0.34")).toBeInTheDocument();
    expect(screen.getByText("0.9 core h")).toBeInTheDocument();
  });

  it("copies a link to the estimate, with the fields that aren't the example's", async () => {
    const user = userEvent.setup(); // its clipboard stands in for the browser's
    renderScreen(<Estimate />, { path: "/estimate", at: "/estimate?iters=1000&cells=31.1" });
    const button = screen.getByRole("button", { name: "Copy link" });
    await user.click(button);
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/estimate?cells=31.1`);
    expect(button).toHaveAccessibleName("Copied");
    // On paper the same link stands in for the button.
    expect(screen.getByText(/^Open this estimate again at /))
      .toHaveTextContent(`Open this estimate again at ${window.location.origin}/estimate?cells=31.1`);
  });
});
