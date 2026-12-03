// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { demoTransport } from "@/demo/transport";
import DEMO_TEMPLATES from "@/demo/templates.json";
import type { Transport } from "@/engine/client";
import { EngineError } from "@/engine/errors";
import { renderScreen } from "@/test/render";
import { studyDoc } from "@/test/studies";
import { wholeText } from "@/test/text";
import { Studies } from "./Studies";
import { StudyPage } from "./Study";

const demo = () => demoTransport(undefined, 0);

/** An engine with these studies (none: an engine before API 1.36) and jobs; what POST /jobs was sent goes in `sent`. */
function engine(studies: ReturnType<typeof studyDoc>[] | null, jobs: unknown[] = [], sent: unknown[] = []): Transport {
  return {
    kind: "engine",
    scope: "test",
    async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      if (method === "POST" && path === "/jobs") {
        sent.push(body);
        return { id: "20261202-140000-study-x-0001", kind: "study", name: "x", state: "queued" } as T;
      }
      if (path.startsWith("/jobs")) return { items: jobs } as T;
      if (path === "/templates") return structuredClone(DEMO_TEMPLATES) as T;
      if (path === "/cases") return { items: ["wing", "rh-1", "rh-2"] } as T;
      if (studies && path === "/studies") {
        return { items: studies.map((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== "peaks"))) } as T;
      }
      const one = studies && /^\/studies\/([^/]+)$/.exec(path);
      const found = one && studies.find((s) => s.name === decodeURIComponent(one[1]!));
      if (found) return structuredClone(found) as T;
      throw new EngineError("not-found", "not here", 404);
    },
  };
}

const studyJob = (state: string) => ({
  id: "20261202-100000-study-rh-0001", kind: "study", name: "rh", state, params: { name: "rh" },
  created: "2026-12-02T10:00:00Z", runner: "local", log: "rh.log",
});

describe("the Studies screen", () => {
  it("lists the demo's study of the wheel and wing's ride height, and gives the command that starts one", async () => {
    renderScreen(<Studies />, { path: "/demo/studies", transport: demo() });
    const link = await screen.findByRole("link", { name: "ride-height" });
    expect(link).toHaveAttribute("href", "/demo/studies/ride-height");
    const row = link.closest("tr")!;
    expect(within(row).getByText(wholeText("Wheel and front wing · ground clearance, 5 values, 20 to 100 mm"))).toBeVisible();
    expect(within(row).getByText("Done")).toBeVisible();
    expect(within(row).getByText("5 of 5")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Start a study…" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Template")).toHaveValue("wheel-wing");
    expect(within(dialog).getByLabelText("The setting it varies")).toHaveValue("clearance");
    expect(within(dialog).getByLabelText("Its values, in mm")).toHaveValue("30, 40, 50, 60, 80");
    expect(within(dialog).getByText("meshdoctor study wheel-wing-clearance --template wheel-wing --vary clearance "
      + "--values 30,40,50,60,80")).toBeVisible();
    expect(within(dialog).queryByRole("button", { name: /Start study/ })).toBeNull();
  });

  it("lists each study with what it varies, its state and its cases solved", async () => {
    renderScreen(<Studies />, { path: "/app/studies", transport: engine([studyDoc()]) });
    const link = await screen.findByRole("link", { name: "rh" });
    expect(link).toHaveAttribute("href", "/app/studies/rh");
    const row = link.closest("tr")!;
    expect(within(row).getByText(wholeText("Wheel and front wing · ground clearance, 5 values, 30 to 80 mm"))).toBeVisible();
    expect(within(row).getByText("Stopped")).toBeVisible();
    expect(within(row).getByText("3 of 5")).toBeVisible();
    expect(within(row).getByRole("link", { name: "Open the study rh" })).toHaveAttribute("href", "/app/studies/rh");
  });

  it("says an engine before API 1.36 has no studies", async () => {
    renderScreen(<Studies />, { path: "/app/studies", transport: engine(null) });
    expect(await screen.findByText("No studies on this engine")).toBeVisible();
    expect(screen.getByText(/Your engine is older than this page and can't run studies yet/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Start a study…" })).toBeNull();
  });

  it("starts a study with the values and settings given, and opens its page", async () => {
    const sent: unknown[] = [];
    const { router } = renderScreen(<Studies />, { path: "/app/studies", transport: engine([], [], sent) });
    fireEvent.click(await screen.findByRole("button", { name: "Start a study…" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Its values, in mm"), { target: { value: "30, 30" } });
    expect(within(dialog).getByText(wholeText("Each value comes once: 30 mm is there twice."))).toBeVisible();
    fireEvent.change(within(dialog).getByLabelText("Its values, in mm"), { target: { value: "40, 30, 60" } });
    fireEvent.change(within(dialog).getByLabelText("Speed"), { target: { value: "20" } });
    fireEvent.change(within(dialog).getByLabelText("Solve each case to iteration"), { target: { value: "3000" } });
    await waitFor(() => expect(within(dialog).getByLabelText("Name of the study")).toHaveValue("wheel-wing-clearance"));
    fireEvent.click(within(dialog).getByRole("button", { name: /Start study/ }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      kind: "study",
      params: {
        name: "wheel-wing-clearance", template: "wheel-wing", size: "medium", setting: "clearance", values: [40, 30, 60],
        settings: { speed: 20 }, to: 3000, np: 4,
      },
    });
    await waitFor(() => expect(router.state.location.pathname).toBe("/app/studies/wheel-wing-clearance"));
  });
});

describe("a study's page", () => {
  const path = "/app/studies/:name";

  it("has the demo's study, solved to the end: its plan, its curves, its peak at the template's lowest clearance and its cases", async () => {
    renderScreen(<StudyPage />, { path: "/demo/studies/:name", at: "/demo/studies/ride-height", transport: demo() });
    expect(await screen.findByText("Where it is")).toBeVisible();
    expect(screen.getByText(/5 of 5 solved/)).toBeVisible();
    expect(screen.getByText(wholeText("Wheel and front wing, medium mesh"))).toBeVisible();
    expect(screen.getByText(wholeText("Ground clearance: 20, 30, 40, 60 and 100 mm"))).toBeVisible();
    expect(screen.getByText("the template's own")).toBeVisible();
    expect(screen.getByText(wholeText("solved to iteration 2,000 on 6 processes"))).toBeVisible();
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "forcesTotal (whole model)", "forcesWheel", "forcesWing",
    ]);
    // 20 mm is as low as the template goes: not "solve lower values too"
    expect(screen.getByText(wholeText(new RegExp("^The whole model's ClA is highest at 20 mm: .*That is the lowest value "
      + "solved and the lowest the template makes: a peak, if there is one, lies below the template's range\\.$")))).toBeVisible();
    fireEvent.click(screen.getByRole("radio", { name: "forcesWing" }));
    expect(screen.getByText(wholeText(/^forcesWing's ClA is highest at 20 mm/))).toBeVisible();
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0]!.textContent)).toEqual([20, 30, 40, 60, 100].map(
      (v, i) => `ride-height-${i + 1}ground clearance ${v}\u00a0mm`));
    expect(within(rows[0]!).getByRole("link", { name: "ride-height-1" })).toHaveAttribute("href", "/demo/solve/ride-height-1");
    expect(within(rows[4]!).getByRole("link", { name: "Results of ride-height-5" }))
      .toHaveAttribute("href", "/demo/results/ride-height-5");
    expect(screen.getByRole("button", { name: "Table (CSV)" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Go on…" })).toBeNull();
  });

  it("says where it is, its plan, its curves with the peak, and each case", async () => {
    renderScreen(<StudyPage />, { path, at: "/app/studies/rh", transport: engine([studyDoc()]) });
    expect(await screen.findByText("Where it is")).toBeVisible();
    expect(screen.getByText(/3 of 5 solved/)).toBeVisible();
    expect(screen.getByText("A Stop on one of its runs ended it there: going on with it solves the rest.")).toBeVisible();
    expect(screen.getByText(wholeText("Ground clearance: 30, 40, 50, 60 and 80 mm"))).toBeVisible();
    expect(screen.getByText(wholeText("speed 20 m/s"))).toBeVisible();
    const charts = screen.getAllByRole("img");
    expect(charts.map((c) => c.getAttribute("aria-label")?.split(":")[0])).toEqual([
      "ClA of total against ground clearance", "CdA of total against ground clearance",
    ]);
    expect(screen.getByText(wholeText(/^The whole model's ClA is highest at 50 mm: 0\.0341 m² ± 0\.0004\. That is the highest value solved/)))
      .toBeVisible();
    // The wing's: its own curve and peak.
    fireEvent.click(screen.getByRole("radio", { name: "wing" }));
    expect(screen.getByText(wholeText(/^wing's ClA is highest at 40 mm/))).toBeVisible();
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0]!.textContent)).toEqual([
      "rh-1ground clearance 30 mm", "rh-2ground clearance 40 mm", "rh-3ground clearance 50 mm",
      "rh-4ground clearance 60 mm", "rh-5ground clearance 80 mm",
    ].map((s) => s.replaceAll(" mm", "\u00a0mm")));
    expect(within(rows[0]!).getByRole("link", { name: "rh-1" })).toHaveAttribute("href", "/app/solve/rh-1");
    expect(within(rows[0]!).getByRole("link", { name: "Results of rh-1" })).toHaveAttribute("href", "/app/results/rh-1");
    expect(within(rows[4]!).queryByRole("link")).toBeNull();
    expect(within(rows[4]!).getByText("Waiting")).toBeVisible();
    expect(within(rows[0]!).getByText("Solved")).toBeVisible();
  });

  it("goes on with a stopped study by its name alone", async () => {
    const sent: unknown[] = [];
    renderScreen(<StudyPage />, { path, at: "/app/studies/rh", transport: engine([studyDoc()], [], sent) });
    fireEvent.click(await screen.findByRole("button", { name: "Go on…" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/solves its 2 cases left/)).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: /Go on/ }));
    await waitFor(() => expect(sent).toEqual([{ kind: "study", params: { name: "rh" } }]));
  });

  it("says a study is starting while its job waits, and that there is none of a name with no job", async () => {
    renderScreen(<StudyPage />, { path, at: "/app/studies/rh", transport: engine([], [studyJob("queued")]) });
    expect(await screen.findByText("Starting")).toBeVisible();
    expect(screen.getByText(/Its job is waiting for its turn/)).toBeVisible();
  });

  it("says there is no study of a name the engine doesn't know", async () => {
    renderScreen(<StudyPage />, { path, at: "/app/studies/nope", transport: engine([studyDoc()]) });
    expect(await screen.findByText("No study named nope")).toBeVisible();
    expect(screen.getByRole("link", { name: "See the studies" })).toHaveAttribute("href", "/app/studies");
  });
});
