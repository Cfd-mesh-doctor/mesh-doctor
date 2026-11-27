// SPDX-License-Identifier: GPL-3.0-or-later
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { Link, Outlet, RouterProvider, createMemoryRouter, useNavigate } from "react-router";
import { describe, expect, it } from "vitest";
import { useFocusOnNewScreen } from "./useFocusOnNewScreen";

/** A site's frame: its links, a dialog that stays open (as the app tour does) and the screen in its main. */
function Frame() {
  useFocusOnNewScreen();
  const navigate = useNavigate();
  return (
    <>
      <nav>
        <Link to="/next">Next</Link>
        <Link to="/?show=done">Done only</Link>
        <Link to="/next#part">A part</Link>
        <Link to="/slow">Slow</Link>
      </nav>
      <div role="dialog" data-state="open">
        <button type="button" onClick={() => void navigate("/next")}>Next step</button>
      </div>
      <main><Outlet /></main>
    </>
  );
}

/** A screen whose heading comes after its data. */
function Slow() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 50);
    return () => clearTimeout(t);
  }, []);
  return ready ? <h1>Slow</h1> : <p>Loading…</p>;
}

function open() {
  const router = createMemoryRouter([{
    element: <Frame />,
    children: [
      { path: "/", element: <h1>Home</h1> },
      { path: "/next", element: <><h1>Next</h1><section id="part"><h2>A part</h2></section></> },
      { path: "/slow", element: <Slow /> },
    ],
  }]);
  render(<RouterProvider router={router} />);
}

/** Past the moment the hook waits before it moves the focus. */
const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));

describe("the focus when a link opens another screen", () => {
  it("is left alone on the first load", async () => {
    open();
    await settle();
    expect(document.body).toHaveFocus();
  });

  it("goes to the new screen's heading, which keeps it only until it loses it", async () => {
    const user = userEvent.setup();
    open();
    await user.click(screen.getByRole("link", { name: "Next" }));
    const heading = screen.getByRole("heading", { level: 1, name: "Next" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(heading).toHaveAttribute("tabindex", "-1");
    await user.tab();
    expect(heading).not.toHaveAttribute("tabindex");
  });

  it("stays where it is when only the query changes, as a filter does", async () => {
    const user = userEvent.setup();
    open();
    const filter = screen.getByRole("link", { name: "Done only" });
    await user.click(filter);
    await settle();
    expect(filter).toHaveFocus();
  });

  it("goes to the section a link names", async () => {
    const user = userEvent.setup();
    open();
    await user.click(screen.getByRole("link", { name: "A part" }));
    await waitFor(() => expect(document.getElementById("part")).toHaveFocus());
  });

  it("stays in a dialog that is still open, as the app tour is when it opens a screen", async () => {
    const user = userEvent.setup();
    open();
    const next = screen.getByRole("button", { name: "Next step" });
    await user.click(next);
    expect(await screen.findByRole("heading", { level: 1, name: "Next" })).toBeInTheDocument();
    await settle();
    expect(next).toHaveFocus();
  });

  it("waits for a heading that comes after the screen's data", async () => {
    const user = userEvent.setup();
    open();
    await user.click(screen.getByRole("link", { name: "Slow" }));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Slow" })).toHaveFocus());
  });
});
