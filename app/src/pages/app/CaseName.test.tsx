// SPDX-License-Identifier: GPL-3.0-or-later
// A case's name leads to its own page wherever the app names it (CaseName.tsx): under a repair run on Repairs, beside
// a repair job's kind on Jobs, under an A/B test on A/B tests, and as Its case on the pages of a repair's report, an
// A/B test and a case's results, and on each side Compare compares. A link only once the engine's cases are in and
// have it: one it no longer has keeps its name as text, in the same box.
import type { QueryClient } from "@tanstack/react-query";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DEMO_ANSWERS, demoTransport } from "@/demo/transport";
import type { CaseList } from "@/engine/types";
import { renderScreen } from "@/test/render";
import { AbTest } from "./AbTest";
import { AbTests } from "./AbTests";
import { CaseResultsPage } from "./CaseResults";
import { ComparePage } from "./Compare";
import { Jobs } from "./Jobs";
import { RepairReport } from "./RepairReport";
import { Repairs } from "./Repairs";

const demo = () => demoTransport(undefined, 0);

/** The demo, its cases folder without `gone`: renamed or deleted since its runs were made. */
function without(gone: string) {
  const answers = structuredClone(DEMO_ANSWERS);
  const cases = answers["/cases"] as CaseList;
  cases.items = cases.items.filter((n) => n !== gone);
  return demoTransport(answers, 0);
}

/** Once the engine's cases are in: before then, no case's name is a link. */
const casesIn = (qc: QueryClient) => waitFor(() => {
  expect(qc.getQueryCache().find({ queryKey: ["demo", "cases"] })?.state.status).toBe("success");
});

describe("a case's name", () => {
  it("under a repair run on Repairs is the link to its page, and the same box as text where the engine hasn't it", async () => {
    renderScreen(<Repairs />, { path: "/demo/repairs", transport: without("ahmed-25-fine") });
    const row = (await screen.findByRole("link", { name: "ahmed35-medium-fix" })).closest("tr")!;
    const link = await within(row).findByRole("link", { name: "ahmed-35-medium" });
    expect(link).toHaveAttribute("href", "/demo/cases/ahmed-35-medium");
    // underlined in the line's colour; on a phone a link of its own over the card's, 24 px tall
    expect(link).toHaveClass("underline", "max-sm:relative", "max-sm:min-h-6");
    // a case the engine no longer has: its name as text, in the same box
    const gone = within(screen.getByRole("link", { name: "ahmed25-fine-fix" }).closest("tr")!).getByText("ahmed-25-fine");
    expect(gone.tagName).toBe("SPAN");
    expect(gone).toHaveClass("max-sm:relative", "max-sm:min-h-6");
    expect(screen.queryByRole("link", { name: "ahmed-25-fine" })).toBeNull();
  });

  it("beside a repair job's kind on Jobs leads to its page, and a click on it doesn't open the job's details", async () => {
    const { router } = renderScreen(<Jobs />, { path: "/demo/jobs", transport: demo() });
    const row = (await screen.findByRole("button", { name: "ahmed35-medium-fix" })).closest("tr")!;
    const link = await within(row).findByRole("link", { name: "ahmed-35-medium" });
    expect(link.parentElement).toHaveTextContent(/^Repair of ahmed-35-medium$/);
    expect(link).toHaveAttribute("href", "/demo/cases/ahmed-35-medium");
    // an A/B test's job names its test, whose page names the case
    const ab = screen.getAllByRole("row").find((r) => r.textContent?.startsWith("ahmed25-coarse-fixA/B test"))!;
    expect(within(ab).queryByRole("link", { name: /^ahmed-25-/ })).toBeNull();
    await userEvent.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe("/demo/cases/ahmed-35-medium"));
    expect(router.state.location.search).toBe(""); // the row's own click didn't open the job's details on the way
  });

  it("under an A/B test on A/B tests leads to its page, with what a running test is doing after it", async () => {
    renderScreen(<AbTests />, { path: "/demo/abtests", transport: demo() });
    const ended = (await screen.findByRole("link", { name: "ahmed25-coarse-fix" })).closest("tr")!;
    expect(await within(ended).findByRole("link", { name: "ahmed-25-coarse" })).toHaveAttribute("href", "/demo/cases/ahmed-25-coarse");
    const running = screen.getByRole("link", { name: "ahmed25-medium-fix" }).closest("tr")!;
    const link = within(running).getByRole("link", { name: "ahmed-25-medium" });
    expect(link.parentElement!.textContent).toMatch(/^ahmed-25-medium · \S/);
  });

  it("is Its case on a repair's report", async () => {
    renderScreen(<RepairReport />, { path: "/demo/repairs/:name/report", at: "/demo/repairs/ahmed25-coarse-fix/report", transport: demo() });
    expect(await screen.findByRole("link", { name: "Its case" })).toHaveAttribute("href", "/demo/cases/ahmed-25-coarse");
  });

  it.each([
    ["an A/B test's page", () => renderScreen(<AbTest />, { path: "/demo/abtests/:name", at: "/demo/abtests/ahmed25-coarse-fix", transport: demo() })],
    ["a case's results page", () => renderScreen(<CaseResultsPage />, { path: "/demo/results/:name", at: "/demo/results/ahmed-25-coarse", transport: demo() })],
  ])("is Its case on %s", async (_, open) => {
    open();
    expect(await screen.findByRole("link", { name: "Its case" })).toHaveAttribute("href", "/demo/cases/ahmed-25-coarse");
  });

  it("is no Its case where the engine no longer has the case", async () => {
    const { qc } = renderScreen(<RepairReport />, {
      path: "/demo/repairs/:name/report", at: "/demo/repairs/ahmed25-fine-fix/report", transport: without("ahmed-25-fine"),
    });
    expect(await screen.findByText(/from the recorded demo/)).toBeInTheDocument();
    await casesIn(qc);
    expect(screen.queryByRole("link", { name: "Its case" })).toBeNull();
    expect(screen.getByRole("link", { name: "Repairs" })).toBeInTheDocument(); // the way back is still there
  });

  it("is Its case on each side Compare compares, beside the link to its results", async () => {
    renderScreen(<ComparePage />, { path: "/demo/compare", at: "/demo/compare?a=ahmed-25-coarse&b=ahmed-25-medium", transport: demo() });
    for (const name of ["ahmed-25-coarse", "ahmed-25-medium"]) {
      const its = await screen.findByRole("link", { name: `Its case, ${name}` });
      expect(its).toHaveAttribute("href", `/demo/cases/${name}`);
      expect(its).toHaveTextContent(/^Its case$/);
      // in the line that names the side, after its results' link
      expect(within(its.parentElement!).getByRole("link", { name })).toHaveAttribute("href", `/demo/results/${name}`);
    }
  });
});
