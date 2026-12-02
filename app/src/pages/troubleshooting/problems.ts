// SPDX-License-Identifier: GPL-3.0-or-later
// The problems of docs/troubleshooting.md, section by section, each table exactly as the doc writes it (`code` in
// backticks, **bold**). problems.test.ts compares them with the doc, so the page can't fall behind it.
import type { DocTable } from "@/lib/docTable";

export interface ProblemGroup {
  /** the section's anchor, as GitHub makes it from the doc's heading */
  id: string;
  title: string;
  table: DocTable;
}

export const GROUPS: ProblemGroup[] = [
  {
    id: "openfoam-runs",
    title: "OpenFOAM runs",
    table: {
      head: ["You see", "Why", "Fix"],
      rows: [
        [
          "A restarted parallel run starts again at time 0, and `postProcessing/*/0/*.dat` is overwritten",
          "`startFrom latestTime` looks at the case's root folder, which only holds `0/` in a decomposed case",
          "`startFrom startTime; startTime <last time in processor0>;`",
        ],
        [
          "`Cannot find patchField entry for procBoundary...`",
          "fields copied into `processor*/0` as they are (`decomposePar -copyZero`) without the processor patches",
          "let `decomposePar` split the fields (no `-copyZero`), or add `#includeEtc \"caseDicts/setConstraintTypes\"` to every field",
        ],
        [
          "`decomposePar` ignores your method",
          "OpenFOAM 14 reads `decomposer`, not `method`",
          "set both in `decomposeParDict`",
        ],
        [
          "The run is 2-3x slower than expected",
          "many separate `forces` function objects; running on battery; heavy apps on Windows; a forgotten ParaView in WSL",
          "one forces object (or fewer, written less often); plug in; close apps; check `ps -eo comm,rss --sort=-rss` in WSL",
        ],
        [
          "WSL (and the run) stopped overnight",
          "Windows Update updated WSL, or the PC slept",
          "pause updates and sleep during long runs; restart from the last save",
        ],
        [
          "A long run is very slow with max non-orthogonality around 65",
          "non-orthogonal correctors on every step",
          "`nNonOrthogonalCorrectors 0` was stable at 65 degrees; repair the mesh (Mesh Doctor) first",
        ],
        [
          "`pgrep -f name` finds a process that isn't there",
          "it matches its own `bash -lc '...name...'` command line",
          "`pgrep -x name` or `ps -C name`",
        ],
      ],
    },
  },
  {
    id: "snappyhexmesh",
    title: "snappyHexMesh",
    table: {
      head: ["You see", "Why", "Fix"],
      rows: [
        [
          "Holes or missing parts in the mesh",
          "hollow bodies in the CAD export (STEP `BREP_WITH_VOIDS`) or an STL that is not closed",
          "fill voids in CAD; `surfaceCheck model.stl` must say \"Surface is closed\"",
        ],
        [
          "Dozens of tiny wall patches (\"spots\")",
          "micro faces at CAD joints",
          "heal or merge them in CAD before export",
        ],
        [
          "Thin plates come out ragged",
          "cells larger than about 1/3 of the plate thickness",
          "refine that surface (and holes in it) further",
        ],
        [
          "Far more cells than planned",
          "refinement sizes snap down to the next level; volume boxes at fine levels cost far more than volume / cell size^3",
          "read \"Cells per refinement level\" in the log; request sizes just above a level; keep fine levels in small boxes",
        ],
        [
          "Out of memory while meshing",
          "~2.1 GB per million cells, serial",
          "`skills/cfd-results/scripts/size_estimate.py`; mesh in parallel or on a bigger machine",
        ],
      ],
    },
  },
  {
    id: "mesh-doctor",
    title: "Mesh Doctor",
    table: {
      head: ["You see", "Why", "Fix"],
      rows: [
        [
          "\"Mesh Doctor runs on Linux\"",
          "started from Windows Python",
          "run inside WSL: `wsl python3 -m meshdoctor ...`",
        ],
        [
          "`No module named meshdoctor`",
          "started outside the repository folder",
          "`cd` to the repository, or use `bin/meshdoctor`",
        ],
        [
          "Nothing improved, nothing regressed",
          "the mesh is already within every target",
          "fine; to push max non-orthogonality lower, try `meshdoctor experimental ratchet`",
        ],
        [
          "The A/B test refuses the repaired copy",
          "faces were collapsed (topology changed)",
          "the A/B test needs point moves only; compare with a fresh solve instead",
        ],
        [
          "The source must be serial",
          "only `processor*/` holds the mesh",
          "reconstruct in a copy first (`reconstructPar -constant`)",
        ],
      ],
    },
  },
  {
    id: "web-app",
    title: "Web app",
    table: {
      head: ["You see", "Why", "Fix"],
      rows: [
        [
          "\"The engine isn't answering\"",
          "`meshdoctor serve` isn't running, or listens on another port than the pairing link names; or the site's address isn't in the engine's `app_origins` (your own build or a fork)",
          "start it with `meshdoctor serve` in WSL or a Linux terminal, then **Try again**; for another site address, add it to `app_origins` (README, Configuration) and restart the engine",
        ],
        [
          "\"Your browser blocked the connection\"",
          "Chrome or Edge asked to let the site reach apps on your device, and it was blocked",
          "the icon left of the address bar → Site settings → allow \"Apps on device\" (Local network access), then try again",
        ],
        [
          "\"This browser needs pairing again\"",
          "the key was replaced (`meshdoctor pair --new`; a running engine keeps the old one until it restarts), or this browser's site data was cleared",
          "if you ran `meshdoctor pair --new` since the engine started, restart it first (Ctrl+C in its window, then `meshdoctor serve`); then `meshdoctor pair --open` in a second WSL or Linux terminal (the engine keeps its own busy), or paste the link it prints on the Connect page",
        ],
        [
          "\"This engine version doesn't match the app\"",
          "the engine's API is a different major version from the app's",
          "`git pull` in the repository, then restart `meshdoctor serve`",
        ],
        [
          "\"Unexpected answer\"",
          "another program uses the engine's port (8765, unless `--port` or `MESHDOCTOR_PORT` sets another), so it answers instead of the engine",
          "start the engine on a free port (`meshdoctor serve --port 8766`), then pair again for it: `meshdoctor pair --open --port 8766` in a second WSL or Linux terminal; or stop the other program (`ss -ltnp` in WSL or Linux, or `netstat -ano` in a Windows terminal, shows what holds the port)",
        ],
        [
          "Safari never connects",
          "Safari doesn't let websites reach this computer",
          "use Chrome or Edge",
        ],
        [
          "\"Another OpenFOAM job is running\"",
          "the engine runs one big job at a time, and a repair or an A/B test is already waiting or running, or an OpenFOAM run started outside Mesh Doctor is",
          "wait for it to finish, or cancel it on the **Jobs** screen (a run started outside Mesh Doctor stops in its own window), then start yours again",
        ],
        [
          "\"Not enough free disk space\"",
          "before it starts a solve, a repair, an A/B test or a new case, the engine works out the space the job writes (its copy or its new case, and its results), and the disk it writes on has less free (it keeps 1 GB spare): the cases folder's for a solve or a new case, the engine's workspace's for a repair or an A/B test. Inside WSL, Linux's own disk is a file on a Windows drive, C: unless it was moved, and that drive can fill first",
          "delete runs or results you no longer need, such as old runs' processor folders and written times, or free space on the Windows drive, then try again",
        ],
        [
          "\"Not enough free memory\"",
          "before it starts a job, the engine works out the memory it needs from the case's size, and the computer has less free",
          "close other programs or stop other OpenFOAM runs, then try again; on Windows, WSL can also be given more memory in `.wslconfig`",
        ],
        [
          "\"A run with that name already exists\"",
          "the engine has a repair run of that name, which the list on screen didn't show yet",
          "pick another name: the app never replaces a run, so the one with that name keeps its results",
        ],
        [
          "\"A case with that name already exists\"",
          "the cases folder has a case of that name, which the list on screen didn't show yet: one you made, or a new case made here",
          "pick another name: Mesh Doctor never changes a case you made, and **New case** makes one of its own again only when its job failed or was cancelled",
        ],
        [
          "\"An A/B test with that name already exists\"",
          "an A/B test takes the name of the run it tests, and that run has been tested, which the list on screen didn't show yet",
          "tick **Replace** to run it again (its results are deleted), or run it longer from the test's own page",
        ],
      ],
    },
  },
  {
    id: "paraview-pvbatch",
    title: "ParaView (pvbatch)",
    table: {
      head: ["You see", "Why", "Fix"],
      rows: [
        [
          "Ready to solve? (or `meshdoctor check`) warns: ParaView, pvbatch not found",
          "ParaView isn't installed (`tools/setup_linux.sh --no-paraview` leaves it out); only pictures of the flow need it",
          "`sudo apt install paraview python3-paraview` (about 600 MB), then check again",
        ],
        [
          "Make pictures (or `meshdoctor pictures`) refuses: \"ParaView isn't installed, or pvbatch doesn't start\"",
          "a picture job checks ParaView before it starts: `pvbatch` isn't found, or `pvbatch --version` fails",
          "install it as the row above says; if it is installed, run `pvbatch --version` in WSL or Linux to see why it doesn't start",
        ],
        [
          "A set's notes, or its job's failure, say `ParaView stopped (exit -9)`",
          "ParaView ran out of memory and Linux stopped it. The engine checks the free memory before a picture job starts (about 0.6 GB a million cells, 0.9 GB for a time read split, 1.4 to 1.9 GB for a cut over time), but other programs can take some while it runs",
          "close other programs, then make the set again; make fewer kinds at once (a cut over time takes the most); on Windows, WSL can be given more memory in `.wslconfig`",
        ],
        [
          "A picture is blank: all background, with nothing drawn",
          "ParaView drew nothing offscreen: its drawing (OpenGL) doesn't work where the engine runs. A computer's first set starts with a self test that catches this (next row)",
          "start the engine again with Mesa's software drawing, `LIBGL_ALWAYS_SOFTWARE=1 meshdoctor serve` (or the same before `meshdoctor pictures`): slower, but it needs no graphics driver; then make the set again",
        ],
        [
          "A set's notes say \"ParaView's self test didn't pass\"",
          "a computer's first set starts with a self test, a test vortex that must come out red; the reason in brackets says what went wrong, and the set's pictures may be blank or wrongly coloured. The test runs again with each set until it passes",
          "if ParaView drew nothing offscreen, as the row above; if the test vortex came out blue or turns the wrong way, the scripts are tested with Ubuntu 22.04's ParaView 5.10, so with another version don't trust the vortices' colours; otherwise the job's log says why",
        ],
        [
          "`No module named paraview`",
          "pvbatch can't find its own Python modules",
          "`PYTHONPATH=/usr/lib/python3/dist-packages pvbatch ...`",
        ],
        [
          "Empty fields at time 0",
          "the case's `0/` files use `#includeEtc`, which ParaView 5.10 can't parse",
          "read solver-written times (`SkipZeroTime`, the default in the scripts)",
        ],
        [
          "White holes in cut planes",
          "polyhedral cells not decomposed",
          "set `Decomposepolyhedra = 1` on the reader (more memory)",
        ],
        [
          "Points inside the body show 0 m/s on probe planes",
          "probe points outside the fluid",
          "clip on `vtkValidPointMask > 0.5`",
        ],
        [
          "Views look sideways, from below, or from the wrong end",
          "the scripts took the wrong axes: run by hand on a case in other axes without `--axes`, or `meshdoctor pictures` found the wrong up axis (a side force larger than the vertical one, and no `liftDir`; the set's notes say which axes it took)",
          "by hand, give each script `--axes FLOW,UP` (`+z,+y`: the flow goes toward +z, y is up); for `meshdoctor pictures`, set `up_axis` and make the set again. See the paraview-post skill \"Cases in other axes\"",
        ],
        [
          "Colour range ruined by one face",
          "`ColorBy` resets to the data range",
          "re-apply fixed ranges after every `ColorBy`",
        ],
      ],
    },
  },
  {
    id: "simscale",
    title: "SimScale",
    table: {
      head: ["You see", "Why", "Fix"],
      rows: [
        [
          "\"This name is not allowed\" on Simulation runs",
          "a comma or period in a force-group or mesh name",
          "letters, digits, spaces and `( ) - + _` only",
        ],
        [
          "\"multiple-regions-in-single-region-mesh\"",
          "the solid bodies are still next to the flow volume",
          "delete them after creating the flow volume",
        ],
        [
          "\"No instance with sufficient computational resources\" at mesh start",
          "automatic sizing estimated far too many cells",
          "switch to manual sizing",
        ],
        [
          "Solver crash at start or \"out-of-memory\", no core hours charged",
          "mesh too big for the Community plan (~14M cells)",
          "trim to about 10-13M",
        ],
        [
          "A run can't be continued",
          "Community runs report `isContinuable: false`",
          "start a fresh run with a higher end time (it repeats the first part exactly)",
        ],
      ],
    },
  },
  {
    id: "google-cloud",
    title: "Google Cloud",
    table: {
      head: ["You see", "Why", "Fix"],
      rows: [
        [
          "Can't create a VM with more than 12 vCPUs",
          "the free trial caps CPUs at 12 across all regions",
          "12 vCPU / 96 GB custom N2, or upgrade the account (the owner's decision)",
        ],
        [
          "Restarting the VM does nothing",
          "the startup script runs once (marker file)",
          "raise `iterations` and use a new marker / script, see the cloud-solve-gcp skill",
        ],
        [
          "No `cfdrun: started` on serial port 1",
          "gcloud not ready yet, or the bucket metadata key is missing",
          "wait 3 min; check the `bucket` metadata key",
        ],
      ],
    },
  },
];
