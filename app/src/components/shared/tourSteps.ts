// SPDX-License-Identifier: GPL-3.0-or-later
// The app tour's steps, in plain words: where things are and what each screen tells you. No imports, so the browser
// tests (e2e/) can load it too.

/** Kept in this browser once a tour has been open (the demo's or your own app's) or turned down, so the demo opens its
 * tour by itself, and your own app offers its tour, only the first time. */
export const TOUR_SEEN = "md-tour-seen";

export interface TourStep {
  title: string;
  text: string;
  /** The screen the step opens, under the app's own address (/demo or /app); a step without one stays where it is. */
  page?: string;
  /** The part of that screen the step rings: the element with this `data-tour`. */
  spot?: string;
}

/** The demo's tour. */
export const TOUR_STEPS: readonly TourStep[] = [
  {
    title: "Welcome to Mesh Doctor",
    text: "This demo replays a real run of the public Ahmed-body example. Nothing here runs, so click anything you like. The tour opens each screen in turn and takes a minute or two.",
  },
  {
    title: "Overview: the whole picture",
    text: "The Overview leads with your newest solved case's numbers, as its results page gives them, and what is running now. The tiles under them follow the whole way through: your source cases, your repair runs with how many of them improved the mesh, your solved cases with how many converged, the pictures of their flow, and the jobs running now. Each opens its screen. Below them are the latest jobs and repair runs.",
    page: "",
    spot: "tiles",
  },
  {
    title: "Cases: the meshes you start from",
    text: "Cases lists the OpenFOAM cases the engine found, with each one's size and the verdict of its latest repair. Mesh Doctor only ever reads a case: every repair works on a copy. To repair one, press Repair… in its row, or copy its repair command and run it in a WSL or Linux terminal.",
    page: "/cases",
    spot: "cases",
  },
  {
    title: "Solve: run a case in OpenFOAM",
    text: "Solve runs OpenFOAM on the engine's computer. New case, at the top, makes a ready-made case from a template, such as the Ahmed body, and meshes it; Solve under Runs then solves it, and Solve a case you made solves a copy of one of yours. Ready to solve? says in a line whether the computer has everything a solve needs. A run's page draws its residuals and forces as it solves and says whether it has converged. For a first run step by step, open Try it on the Ahmed body, at the foot of the menu.",
    page: "/solve",
    spot: "new-case",
  },
  {
    title: "Repairs: every repair run",
    text: "Repairs lists every repair run, newest first, with its verdict: whether the repair made the mesh better. Each finished run opens its report, and Start a repair, at the top, starts another, always on a copy of the case.",
    page: "/repairs",
    spot: "repairs",
  },
  {
    title: "A/B tests: does the solver do better?",
    text: "An A/B test solves a case twice, on the original mesh and on the repaired one, and compares how well each run converges. Start one here or from a finished repair's report; each test's page follows it while it runs.",
    page: "/abtests",
    spot: "abtests",
  },
  {
    title: "Pictures: see the flow",
    text: "Pictures has ParaView draw a solved case's flow on the engine's computer: plane cuts through it, its vortices and any spots of unphysical pressure, at a written time or of a transient run's mean flow. Make pictures starts a set; each set's page shows its pictures, and a cut over time plays through its written times.",
    page: "/pictures",
    spot: "pictures",
  },
  {
    title: "Results: each solved case's forces",
    text: "Results lists each solved case's drag and downforce or lift, averaged over the end of its run, with how sure each mean is and whether its forces still drift. A case's page charts its forces over the run. Compare puts two cases, or an A/B test's two runs, side by side and says whether each difference is real or inside the noise.",
    page: "/results",
    spot: "results",
  },
  {
    title: "Jobs: what is running",
    text: "Repairs, A/B tests, new cases, solves, transient plans and pictures run as jobs, whether started here or from the engine's dashboard, and Jobs shows their progress live. Cancel stops a job that is running; a job's link opens what it makes: a repair's report, an A/B test, a new case, a solve's run, a transient plan or a set of pictures. A repair run in a terminal shows on the Overview instead.",
    page: "/jobs",
    spot: "jobs",
  },
  {
    title: "Reports: did the repair help?",
    text: "A report opens with its verdict. Below it are the checkMesh numbers before and after the repair, and where the mesh was repaired. When the repaired mesh was also run in the solver, it says whether the solver did better; if not, your own engine's report offers to start that test.",
    // A repair that made the mesh better, so its report has something to show: the numbers it improved, and where.
    page: "/repairs/ahmed35-medium-fix/report",
    spot: "verdict",
  },
];

/** Your own app's Overview step while the engine lists no repair run: the Overview then opens with Where to start,
 * the whole way through from a case to its results, which the step rings. */
export const FIRST_STEPS_TOUR_STEP: TourStep = {
  title: "Overview: where to start",
  // Short, so the tour's box stays low enough for Where to start to show above it on a laptop's screen.
  text: "Until your first repair, the Overview opens with Where to start: six steps from a case to its results, each ticked off once the engine lists it. Next marks the one to do now.",
  page: "",
  spot: "start",
};

/** Your own app's tour: its own welcome, and a report step that opens the report of `report`, your latest finished
 * repair, or stays on Jobs, where a job's report opens, before one has finished. With `noRuns` (the engine lists no repair run
 * yet), its Overview step is about Where to start, which the Overview opens with until then. */
export function engineTourSteps(report: string | null, noRuns = false): readonly TourStep[] {
  // The demo's steps from Cases to Jobs are your own app's too, as they are; the welcome, the Overview and the report
  // are its own.
  const overview = TOUR_STEPS[1]!;
  const screens = TOUR_STEPS.slice(2, -1);
  const reports = TOUR_STEPS[TOUR_STEPS.length - 1]!;
  return [
    {
      title: "Welcome to Mesh Doctor",
      text: "This browser is paired with the Mesh Doctor engine on your computer, so these screens show your own cases, solves, repair runs, A/B tests, pictures, results and jobs, read from the engine. Your meshes stay on your computer. The tour opens each screen in turn and takes a minute or two.",
    },
    noRuns ? FIRST_STEPS_TOUR_STEP : overview,
    ...screens,
    report === null
      ? {
          title: reports.title,
          text: "No repair has finished yet. When one has, Report beside it on the Overview, or beside its job here, opens its report: the verdict first, then the checkMesh numbers before and after the repair, and where the mesh was repaired.",
        }
      : { ...reports, page: `/repairs/${encodeURIComponent(report)}/report` },
  ];
}
