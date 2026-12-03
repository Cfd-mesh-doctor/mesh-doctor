// SPDX-License-Identifier: GPL-3.0-or-later
// Generated from docs/architecture.md; design.test.ts keeps it equal to the doc. Change the doc, then this.
import type { DocSection } from "@/lib/docSections";

export const TITLE = "Architecture";

export const INTRO = "Where the code is today, where it is going, and why. The goal is that Mesh Doctor can later become a website without a rewrite: the parts that compute, the parts that serve, and the parts that draw stay separate, and they agree on versioned data.";

export const DESIGN: DocSection[] = [
  {
    "id": "the-rule-that-shapes-everything",
    "title": "The rule that shapes everything",
    "blocks": [
      {
        "text": "**Meshing and solving can never run on a web host.** OpenFOAM needs gigabytes of memory and runs for minutes to days. Serverless platforms such as Vercel stop a function after 300–800 s and give it 2–4 GB. So the computing always happens on a **worker**: your own machine, a lab PC, a cluster node, or a cloud VM. A website can only be the front end, plus a thin API that hands jobs to workers and shows their results."
      }
    ]
  },
  {
    "id": "layers",
    "title": "Layers",
    "blocks": [
      {
        "code": " clients      CLI (meshdoctor ...)   local dashboard (web/)   future website\n                  |                        |                        |\n api          ----+---- /api/v1 (JSON, versioned, OpenAPI) ---------+\n                  |\n jobs         Job model + Runner:  LocalRunner (today)  |  Slurm / remote worker (later)\n                  |\n core         case reading, repair, A/B, judge, map, RAM and disk guards, config   (no HTTP, no UI)\n                  |\n OpenFOAM     foamMeshDoctor, foamResidualHotspots, checkMesh, foamRun, ..."
      },
      {
        "text": "Rules between layers:"
      },
      {
        "list": [
          "**core** never imports `api`, `web` or `jobs`, never prints for a UI, and returns plain data (dicts that match the schemas below). The CLI and the API are its only callers.",
          "**jobs** is the only place that starts long-running processes. Admission rules (one big job at a time, the RAM guard, and the disk guard of each job that writes a case) live here, so every client gets them.",
          "**api** translates HTTP to core and jobs calls. It holds the security checks (host and origin, token, plain names) and nothing else.",
          "**web** talks only to `/api/v1`. It never reads files or assumes it is served from the same machine as the worker."
        ]
      }
    ]
  },
  {
    "id": "where-the-code-is-today",
    "title": "Where the code is today",
    "blocks": [
      {
        "table": {
          "head": [
            "Today",
            "Layer",
            "Notes"
          ],
          "rows": [
            [
              "`caseinfo.py`, `ramguard.py`, `diskguard.py`, `config.py`, `mapdata.py`",
              "core",
              "already free of HTTP and UI"
            ],
            [
              "`tplan.py`",
              "core + CLI",
              "the transient plan: `plan()` returns a `tplan` document, from Mesh Doctor's `foamCourantCells` (OpenFOAM's `CourantNo` where it isn't built); it runs OpenFOAM only in a throwaway shadow case, so the case is only read. A `tplan` job (`start()`) writes it to `<workspace>/.tplans/<case>.json`, which `GET /tplans/{name}` answers, and the cell set of the fastest cells to `<workspace>/.tplans/<case>.sets` (a split case's for its whole mesh too, where it has the one it was split from, each cell found by its processor's `cellProcAddressing`)"
            ],
            [
              "`pictures.py`",
              "core + CLI",
              "pictures of a solved case's flow: `make()` runs the paraview-post scripts with ParaView's `pvbatch`, offscreen, on a folder of links to the case in the workspace (its `constant`, `system` and the time pictured), so the case is only read; a time still split onto its processes is read as it is, through links in each `processor*` folder, or, for a run Mesh Doctor made, first joined into the run's own folder with `reconstructPar` (API 1.19); the pictures and `pictures.json`, their list, go in the workspace's `.pictures/<case>/<time>/` (`<time>_mean/` for a transient run's mean flow); a computer's first set starts with the vortex script's self test, in `.pictures/.selftest/`, kept once it has passed; the model's walls are the patches its force function objects name, found in the boundary of the mesh the time is read on (`processor0`'s for a time read split, the whole mesh's otherwise, each falling back to the other; a half model's symmetry plane, which the automatic cuts start from, is found the same way), so a case split onto its processes without a whole mesh has its model and its symmetry plane. A `pictures` job runs it (API 1.15; the mean flow and the self test, API 1.16), and `GET /pictures` lists the sets, whose lists and pictures the API serves (API 1.17); asked for, a cut over time (`times`): the first cut's speed at each written time up to the one pictured, at most 50 evenly picked, read as they are kept (split ones as they are: none is joined for it), each picture with its time; and a mean flow's cuts show how much the speed swings about it, from `UPrime2Mean` (API 1.20); asked for, the cells that set the time step (`fastest`): the 100 with the highest Courant number at the time pictured, found as a transient plan finds them (`tplan.plan`, foamCourantCells), their cell set written in the set's folder and `foamToVTK -cellSet` writing them alone through links there (on the whole mesh, or each processor's own set in parallel), then drawn with the walls from three sides and the three fastest places close up, not for a mean flow (API 1.21); each picture is made twice, on white and beside it on a dark background with light ink (`<name>.dark.png`, the scripts' `--dark`), which its set lists as its dark twin for a page in a dark theme, and the vortex views fit the model and its near wake whatever its size (API 1.31)"
            ],
            [
              "`results.py`",
              "core + CLI",
              "a solved case's results: `of_case()` returns a `results` document: each force group's drag and vertical force over an averaging window (the judge's by default: a steady run's last two judge windows, a transient run's from when its forces settled), with the mean, sd, drift between the window's two halves and the uncertainty of the mean (batch means), in N; CdA and ClA over q = ½ρU² from the case's rhoInf and freestream, L/D, and Cd and Cl only for a group that a forceCoeffs function object covers with its own Aref; each residual's first and final level and the orders it fell, the judge's verdict, and plain warnings (a drift over 1 %, a single symmetry plane: maybe half a model). With the case's axles (`balance.py`), each group whose forces function object writes moments has its balance too: its front and rear axles' shares of its vertical force, the share on the front axle and its centre of pressure; a whole model, each group's side force and yaw and roll moments (results 1.2, API 1.28). `listing()` gives the results of every case with a force history, newest first, and `history()` each group's forces over the whole run, thinned for charts. `meshdoctor results` prints a case's; it only reads the case (API 1.23)"
            ],
            [
              "`compare.py`",
              "core + CLI",
              "two runs' results over the same window (up to the shorter run's end, from the later of their judges' starts): each force group's difference in N and %, real or inside the noise (both means' uncertainty and drift, added in quadrature); a mesh study (one template at two sizes with the same settings, found back through copies and transient runs, or any two with `--mesh`) also says whether each force moves less between the meshes than it swings; plain warnings (meshes over 2 % apart in cells, a half model against a whole one, a run still drifting). `meshdoctor compare` prints it; it only reads the two runs (API 1.25). It also gives each run of an A/B test its force history for charts, a test made with `--base-from` taking the run it reused (API 1.26). With both cases' axles, each group's balance too: its front and rear axles' shares and the share on the front axle, each real or inside the noise, an A/B test's runs taking its source case's axles (API 1.28). Two runs at different speeds or air densities are compared in CdA and ClA, each force over its own run's q, not in N; two designs, and two meshes of one, also by how they are meshed: each setting of their dictionaries that differs, side by side (`meshset.py`), with a warning for two designs meshed differently and for a mesh study whose domains differ (API 1.35)"
            ],
            [
              "`meshstudy.py`",
              "core + CLI",
              "a mesh study of three meshes of one design, by Celik et al.'s procedure (J. Fluids Eng. 2008): all three averaged over the same window, as `compare.py` averages two, put in order by their cells, finest first, and refined by the cube root of their cells' ratios; for each force group all three have, its drag and vertical force on each mesh and how they converge (both changes inside the noise, settled on the medium mesh, monotonic, oscillating or diverging), and where they converge, the apparent order, the Richardson extrapolated value, the relative errors and the grid convergence index, with the band it gives the fine mesh's value; plain warnings (ratios under 1.3, domains or templates that differ, runs at different speeds, vertical forces that point different ways, a run still drifting). `meshdoctor meshstudy` prints it; it only reads the three runs (API 1.37)"
            ],
            [
              "`meshset.py`",
              "core",
              "how a case is meshed, from its dictionaries: `read()` gives its domain's box and background cells (`system/blockMeshDict`: its vertices, scaled, a `$name` in them looked up, and each block's cells) and what its `system/snappyHexMeshDict` asks for (each surface's and its regions' levels, each refinement region's mode and levels, the feature edges' levels, `nCellsBetweenLevels`, the `addLayers` switch, the layers' thickness settings and each entry of its `layers`), and `compare()` sets two cases' side by side by name: each setting that differs in words, what was found the same and what couldn't be read; a refinement region only one of them has differs, a surface only one has is the design's; it only reads the cases (API 1.35)"
            ],
            [
              "`balance.py`",
              "core + CLI",
              "a car's aero balance: a case's axles (its front axle along the flow axis, its wheelbase and its ground, in its own axes), kept in the workspace, never in the case (`meshdoctor axles`, `POST /cases/{case}/axles`); `columns()` moves a force group's moments to the front tyres' contact line on the ground, so its drag's pitching moment counts, for the rear axle's share of its vertical force, and to the middle of the wheelbase for a whole model's yaw and roll; `share_given()` says whether its vertical force is large enough for the share on the front axle and the centre of pressure, which results.py's `ratio_quantity()` gives as ratios of the window's means (API 1.28)"
            ],
            [
              "`domain.py`",
              "core + CLI",
              "is the box big enough: `of_case()` reads a case's domain (its mesh's box from `log.checkMesh` when that is newer than `system/blockMeshDict`, else that dictionary's vertices, scaled, a `$name` in them looked up, else `log.blockMesh`'s or `log.snappyHexMesh`'s box) and its model (the surfaces `snappyHexMeshDict`'s `refinementSurfaces` make walls of: STL, ascii or binary, or OBJ, gzipped too, from `constant/geometry` or `constant/triSurface`, cut to the domain as snappyHexMesh cuts them; else the walls `checkMesh -allGeometry` lists inside the domain), and gives its frontal area (its triangles drawn on a grid of pixels seen along the flow), the blockage, the room ahead, behind, beside and above in model lengths, a half model, the ground's motion against the air's and each wheel's tread against the road's (`0/U`), with plain warnings where a case falls short of the usual limits (`meshdoctor domain`, `GET /domain/{case}`); it only reads the case (API 1.34)"
            ],
            [
              "`walls.py`",
              "core + CLI",
              "the wall layers snappyHexMesh added to a case: `of_case()` reads the last layer table in its `log.snappyHexMesh` (each patch's faces, how many layers grew on average, and their thickness in m and as a share of the thickness asked for) and the layers its `snappyHexMeshDict` asks of each patch, as snappyHexMesh reads them (by its name, a regular expression or a group, a later entry overriding an earlier one), and gives each patch's state (full, thin, missing, none) with plain warnings where they are missing or thin, or why there is no table (`meshdoctor walls`, `GET /walls/{case}`); it only reads the case (API 1.29); from their thickness and the expansion ratio asked for (or worked out from two of the thicknesses, as snappyHexMesh does), each wall's first layer, and the y+ it gives before a run on a flat plate as long as the case's lRef (else the wheel-and-wing template's wing chord) at its speed and viscosity (`0/U`'s inlet, `nu`), with Cf = 0.026 Re^(-1/7), against the range its wall treatment needs (`0/nut` and the turbulence model, as `yplus.py` judges a run's), on each still wall (its condition in `0/U`, a `$name` in it looked up in the field and the files it includes), with a plain warning where it is out (API 1.32)"
            ],
            [
              "`yplus.py`",
              "core + CLI",
              "y+ on each wall of a case at a written result: `of_case()` runs OpenFOAM's yPlus and foamToVTK of the walls in a throwaway shadow case of links to it (in parallel for a case split onto its processes), reads each wall's faces from the VTK files, and gives its y+ weighted by area (mean, 95th percentile, highest), the share of its area in each band and in the range its wall treatment needs (from nut's condition on it and the case's turbulence model), and plain warnings (`meshdoctor yplus`, a `yplus` job, `GET /yplus/{case}`); a transient run's from its mean flow; it only reads the case (API 1.30)"
            ],
            [
              "`parts.py`",
              "core + CLI",
              "forces per part, worked out after the run: `of_case()` runs OpenFOAM's forces function object on each wall patch with `foamPostProcess` in a throwaway shadow case of links to the case (in parallel for a case split onto its processes; a transient run's from its mean flow: UMean and pMean in U's and p's place, and a copy of `fvSolution` given a pressure reference), reads each wall's forces, split into the pressure's and the friction's, and groups the model's walls (those its run's total force group covers) into parts by name: the case's own grouping, kept in the workspace (`<workspace>/.partgroups`), else one guessed from common names (front wing, rear wing, wheels, floor, sidepods ...); each part's drag, vertical force and on a whole model its side force, its shares of the model's, its CdA and ClA, and the model's sum checked against the run's own total (`meshdoctor parts`, a `parts` job, `GET /parts/{case}`); it only reads the case (API 1.33)"
            ],
            [
              "`study.py`",
              "core + CLI",
              "studies: a template's cases made and solved over one of its settings in turn (a sweep of the wheel and wing template's speed, wing angle or ground clearance, its ride height), `<name>-1` to `<name>-n` in the cases folder, each by `solve.py run` in a process of its own whose command line names its case, so each is an ordinary run the engine sees solve; its plan and where it is in the workspace (`<workspace>/.studies/<name>/study.json`), with its own process, so it holds the one big job's place from its first case to its last, as a job or in a terminal (`jobs.busy`). Going on with it keeps each case solved, continues one stopped part way and makes again one of its own whose making didn't finish, never a case it didn't make. `describe()` gives each solved case's forces over its judge's window (`results.of`: each force group's drag, vertical force, CdA and ClA, each with its noise as `compare.noise` gives it, and with its axles its share on the front axle) and for each group where its ClA is highest: at an end of the values or inside them, and clear of its neighbours' noise or not; `csv_text()` the table a lap simulation takes (`meshdoctor study`, a `study` job, `GET /studies/{name}`) (API 1.36)"
            ],
            [
              "`repair.py`, `abtest.py`",
              "core + CLI",
              "the library functions (`full`, `fix`, `judge`, `run_one`, ...) are core; their `main()` is CLI"
            ],
            [
              "`md_api.py`",
              "api",
              "reads results; checks job requests and hands them to `jobs.py`; refusals carry an error code"
            ],
            [
              "`jobs.py`, `jobrun.py`",
              "jobs",
              "job files, admission (one big job, RAM guard, disk guard), the LocalRunner and its wrapper, cancel"
            ],
            [
              "`api_v1.py`",
              "api",
              "the `/api/v1` route table, request checks, error format and OpenAPI document"
            ],
            [
              "`server.py`",
              "api",
              "HTTP, the security checks, the live monitors, and the old `/api/md/*`, `/api/run` and `/api/status` routes"
            ],
            [
              "`web/*.html`",
              "web",
              "five pages: HTML and CSS, plus the page's own script in `web/js/`"
            ],
            [
              "`web/js/md.js`",
              "web",
              "the shared front-end core: `/api/v1` client, jobs, escaping templates, number formats, small DOM helpers"
            ],
            [
              "`web/js/chart.js`",
              "web",
              "the one line chart (log or linear, stage band and marks, hover tooltip)"
            ],
            [
              "`web/js/report.js`",
              "web",
              "the report viewer's script (on `md.js` + `chart.js`); `--html` inlines all three"
            ],
            [
              "`__main__.py`",
              "CLI",
              "dispatches to the scripts"
            ]
          ]
        }
      },
      {
        "text": "The modules import each other by plain name (`import caseinfo`), which `__main__` makes work from a clone, pip and the images. New code keeps that convention until the package is restructured. That restructure is the last step below, not the first, so the tree never goes through a broken state."
      }
    ]
  },
  {
    "id": "results-portable-and-versioned",
    "title": "Results: portable and versioned",
    "blocks": [
      {
        "text": "Every file Mesh Doctor writes for another program to read carries `\"schemaVersion\": \"<major>.<minor>\"`, and has a JSON Schema in `meshdoctor/schemas/`:"
      },
      {
        "table": {
          "head": [
            "File",
            "Written by",
            "Read by"
          ],
          "rows": [
            [
              "`meshDoctor/result.json`",
              "repair",
              "dashboard, map, A/B, reports"
            ],
            [
              "`<name>_ab/ab_result.json`",
              "A/B test",
              "dashboard, reports"
            ],
            [
              "judge output",
              "`judge` (CLI, API)",
              "dashboard live pages, reports"
            ],
            [
              "transient plan",
              "`transient-plan` (CLI), a `tplan` job",
              "people deciding on a transient run; the web app's run page"
            ],
            [
              "wall y+",
              "`yplus` (CLI), a `yplus` job",
              "people checking a mesh's first cells against their wall treatment; the API (`GET /yplus/{case}`)"
            ],
            [
              "forces per part",
              "`parts` (CLI), a `parts` job",
              "people asking where a car's drag and downforce come from, part by part, with no force group set per part before the run; the API (`GET /parts/{case}`, `POST /parts/{case}/groups`)"
            ],
            [
              "pictures",
              "`pictures` (CLI), a `pictures` job",
              "people looking at a solved case's flow; the web app's Pictures screen and a run's page"
            ],
            [
              "results",
              "`results` (CLI), the API (`GET /results`)",
              "people comparing solved cases; the web app's Results screen"
            ],
            [
              "comparisons",
              "`compare` and `meshstudy` (CLI), the API (`GET /compare`, `GET /meshstudy`)",
              "people comparing two designs, two or three mesh sizes or an A/B test's two runs; the web app's Compare screen"
            ],
            [
              "`meshDoctor/map.json`",
              "map",
              "repair map page, reports"
            ],
            [
              "`.jobs/<id>.json`",
              "job runner (`jobs.py`, `jobrun.py`)",
              "API, `meshdoctor jobs`, dashboard"
            ],
            [
              "`<name>.mdreport.json`",
              "`meshdoctor report` (`report.py`)",
              "the report viewer, anywhere"
            ]
          ]
        }
      },
      {
        "list": [
          "A minor bump only adds fields. A major bump changes or removes them.",
          "Readers accept any minor version of the major version they know, and refuse a newer major version with a clear message.",
          "Tests validate real outputs against the schemas, so a field cannot quietly disappear.",
          "`meshdoctor schema <repair|abtest|judge|map|job|report> <file>` checks any file by hand. `meshdoctor/schema.py` holds the versions, the read and write helpers (which stamp the version and refuse a newer major version), and a small validator for the JSON Schema keywords the schemas use (standard library only, like the rest of the package).",
          "Files written before versioning existed have no `schemaVersion`. They are read as \"legacy\" and never re-stamped, so an old file is not mislabelled as 1.0."
        ]
      },
      {
        "text": "This is what makes a **report bundle** possible."
      }
    ]
  },
  {
    "id": "report-bundles",
    "title": "Report bundles",
    "blocks": [
      {
        "text": "`meshdoctor report <name>` writes one file, `<name>.mdreport.json`, that holds a run's versioned documents: the repair result, its repair map and its A/B test, when they exist. `--gzip` makes it about 5× smaller. `--html` writes the viewer with the report inside: one file to email, which opens with a double-click. `--viewer` writes the same one-file viewer with no report in it, for a static host or a shared folder. `GET /api/v1/repairs/{name}/report` returns the same thing."
      },
      {
        "list": [
          "**Worker paths are replaced** before anything is written: `workspace/...`, `cases/...`, or just the file name. Encoded data (the map's base64 images) is never touched. The `redacted` field counts the replacements.",
          "**What stays:** the case's geometry coordinates, patch and force-group names and all the numbers. A report is shared like the case itself; the viewer says so.",
          "**Integrity:** `contents` lists each document's schema version (or `legacy`), size and the sha256 of its sorted compact JSON."
        ]
      },
      {
        "text": "The viewer is `web/report.html` with its script in `web/js/report.js`, on the same `md.js` and `chart.js` as the dashboard pages: no build step and no libraries. It works in three places:"
      },
      {
        "table": {
          "head": [
            "Where",
            "How it gets the report"
          ],
          "rows": [
            [
              "the dashboard, `/report?name=<run>`",
              "from `/api/v1/repairs/{name}/report`"
            ],
            [
              "a static site (shape 2) serving `web/` (the page and `js/`), or the `--viewer` file anywhere",
              "the user picks or drops a `.json`, `.json.gz` or exported `.html` file; it is read in the browser"
            ],
            [
              "an exported `--html` report",
              "the report is inside the page"
            ]
          ]
        }
      },
      {
        "text": "An export (`--html` or `--viewer`) is one file: `report.py` copies `md.js`, `chart.js` and `report.js` into the page and swaps the policy's `script-src 'self'` for the sha256 hash of each one. The page runs exactly those three scripts and nothing else, not even an inline script injected later. That is why no file in `web/js/` may contain a closing script tag or an HTML comment opener: the export refuses to inline one that does."
      },
      {
        "text": "The page's Content-Security-Policy allows no network access except its own server (`connect-src 'self'`), and none at all in an exported report (`connect-src 'none'`). So the viewer cannot send a report anywhere, even by mistake. Everything from the file goes through `MD.html`, which escapes every value, so a report from someone else cannot run code in the page. An exported `.html` opened in the viewer is parsed as an inert document (its scripts never run) and only its report slot is read. Each card renders on its own: a damaged part of a file costs that card, not the page. A report from a newer major version is refused with a clear message."
      }
    ]
  },
  {
    "id": "api-v1",
    "title": "API v1",
    "blocks": [
      {
        "text": "All routes live under `/api/v1` (`meshdoctor/api_v1.py`). The routes are a table that knows nothing about the HTTP server: `handle(method, path, query, body, content_type)` returns a status and a JSON document, or a picture's bytes for the one route that serves a file. `server.py` runs the security checks first and then hands the request over, so another server, or a test, can use the same table."
      },
      {
        "list": [
          "Responses are JSON, but a picture: `GET /pictures/{case}/{set}/{kind}/{file}` answers its PNG file (`image/png`). Errors are always `{\"error\": {\"code\": \"...\", \"message\": \"...\"}}`, with the HTTP status that the code maps to (below). Messages never contain the worker's file paths.",
          "`GET /api/v1/openapi.json` describes the API in OpenAPI 3.1. It is built from the same table, so it cannot drift from the code. The result documents refer to `GET /api/v1/schemas/{kind}`, the JSON Schemas above.",
          "List answers are objects, `{\"items\": [...]}`, so fields can be added later without breaking clients."
        ]
      },
      {
        "table": {
          "head": [
            "v1 route",
            "Old route",
            "Purpose"
          ],
          "rows": [
            [
              "`GET /`",
              "",
              "API version, result-file versions, job kinds"
            ],
            [
              "`GET /openapi.json`, `GET /schemas/{kind}`",
              "",
              "the API description and the result schemas"
            ],
            [
              "`GET /cases`",
              "`/api/md/sources`",
              "source cases the worker may read, with each one's cell count from its mesh's owner header (null when the header doesn't say; API 1.2); a new case from a template is listed once its mesh is made, and `made` names the cases Mesh Doctor made, with what each was made from: a template (`template`, with the `settings` it was made with, for a template that has some: API 1.27), a case you made (`copyOf`: a solve job's copy of it), or a steady run (`transientOf`: a transient run of it): the ones a solve takes (API 1.6); `results` gives each one's latest written time with its face flux (`phi`), the result a transient plan starts from, or null before one (API 1.8); `axles` gives each case's axles where they are set, for its aero balance (API 1.28)"
            ],
            [
              "`POST /cases/{case}/axles`, `POST /cases/{case}/axles/delete`",
              "(new)",
              "set a case's axles (`front`, `wheelbase` and `ground`, in metres in its own axes; `ground` is 0 unless given), kept in the workspace, never in the case, so its results give its aero balance; `400` for axles out of range, `404` for no such case; `…/delete` clears them (`deleted` says whether it had some). Each needs the token or pairing key (API 1.28)"
            ],
            [
              "`GET /repairs`, `GET /repairs/{name}`",
              "`/api/md/results`, `/api/md/result`",
              "repair runs, and a finished run's result (repair schema)"
            ],
            [
              "`GET /repairs/{name}/clusters/{id}?tag=before|after|report`",
              "`/api/md/cluster`",
              "geometry of one defect cluster"
            ],
            [
              "`GET /repairs/{name}/log`",
              "`/api/md/log`",
              "the repair sweeps from the log"
            ],
            [
              "`GET /abtests`, `GET /abtests/{name}`",
              "`/api/md/ablist`, `/api/md/ab`",
              "A/B tests, with each one's last step and, once both runs have ended, its residual ratios and the verdict `ab extend` saved (API 1.3); one test: its step, result (abtest schema), each run's residuals and oscillation maps"
            ],
            [
              "`GET /abtests/{name}/live`",
              "`/api/run?label=`",
              "the steady-run page: stages, forces, residuals, live judge"
            ],
            [
              "`GET /live/abtest`",
              "`/api/run` (no label)",
              "the same, for the A/B test running now (or else the one updated last); its name is in `label`"
            ],
            [
              "`GET /live/judge?window=&avgFrom=`",
              "(new)",
              "the transient judge on the live case's transient log (`log.ddes*`, else `log.foamRun*`): force means stationary, each time step converged, Courant number, bounded fields. Kept until a log changes size or time, since it reads the whole log; the live page asks at most once a minute. 503 when the server has no live monitor, 404 when there is no live case or log"
            ],
            [
              "`GET /maps`, `GET /maps/{name}`",
              "`/api/md/maplist`, `/api/md/map`",
              "repair maps (map schema)"
            ],
            [
              "`GET /abtests/{name}/judge?side=base|fixed&to=&window=&avgFrom=`",
              "(new)",
              "the judge on one run of an A/B test; `to` judges it as it was at that iteration, so both runs can be compared over the same iterations. A test that reused another's original-mesh run (`--base-from`) is judged on that run; `run` in the answer says which"
            ],
            [
              "`GET /judge?case=&window=&avgFrom=&log=`",
              "(CLI only)",
              "convergence verdict for a case in the cases folder (judge schema); `log` picks the solver log, such as `log.pimple`; `window` is the iterations (a transient run's time steps) it judges, 200 by default, or `auto`: half the run's, 10 to 200, as `meshdoctor judge` takes it (API 1.11)"
            ],
            [
              "`GET /live`",
              "`/api/status`",
              "the live (transient) case: forces, averaging window, time step, processes, memory"
            ],
            [
              "`GET /variants`",
              "`/api/md/variants`",
              "solver-setting variants for an A/B second run"
            ],
            [
              "`GET /machine`",
              "",
              "the computer the engine runs on, as Linux sees it (inside WSL, what WSL was given): processors, physical cores, memory and the RAM guard's `ram_limit_mb`; the app's size estimator fills in its memory and solver ranks from it (API 1.1)"
            ],
            [
              "`GET /disk`",
              "(new)",
              "the free space for a new case in the cases folder (inside WSL 2, at most that of the Windows drive that holds Linux's own disk), which the disk guard checks a solve against; with `?case=`, what solving that case takes on the disk: a copy of it, a transient run of it, and a solve from the start or continued, on several processes or one (API 1.7); a new transient run's solve from the start with its averaged flow, `transientSolveMb` (API 1.9); with `&writes=`, what a transient run takes when each stretch writes that many times, each kept: a new one's, and a transient run's continuation (API 1.10); with `?template=&size=` (no size: the template's own), what a solve that makes a case of that template takes, as Verify install's does: the new case, its mesh with the sets beside it, then its solve from the start, on several processes or one (API 1.13)"
            ],
            [
              "`GET /disk/repair?source=`, `GET /disk/abtest?name=&iters=&init=&variant=`, `GET /disk/abextend?name=&to=`, `GET /disk/case?template=&size=`, `GET /disk/pictures?name=&time=&kinds=&mean=`",
              "(new)",
              "what a repair, an A/B test, running an A/B test's second run longer or a new case writes, as the disk guard counts it before the job starts, from the params its job takes (and with the refusals its start gives), and the free space of the disk it writes on, in MB: the workspace's, or the cases folder's for a new case (API 1.12); and a picture job's set, about 0.3 MB a picture, in the workspace (API 1.18), with a time still split onto a run's processes that the job joins first, counted as its fields take split, in the cases folder: with the set when the two are on one disk (`join`, API 1.19)"
            ],
            [
              "`GET /check`",
              "(CLI only)",
              "is this computer ready: `meshdoctor check` as JSON. Python, numpy, the cases folder and the workspace, OpenFOAM 14, the programs a repair, an A/B test and a solve run (`mpirun` among them), ParaView's `pvbatch`, which only pictures of the flow need (a warning without it, API 1.14), and the memory, each `ok`, `warn` or `fail` with what was found, the fix and a command for it, never this machine's folders; and the largest mesh a repair or a solve could take in the memory free now, by the RAM guard. The app's Solve screen opens with it. Each answer runs the checks (a second or two), one at a time (API 1.4)"
            ],
            [
              "`GET /templates`",
              "(CLI only)",
              "the cases the engine can make: the templates in `examples/` (the Ahmed body, a wheel and a front wing), each with its mesh sizes and about how many cells each one makes. A `case` job makes one; `meshdoctor new` lists the same (API 1.5). Each lists its settings too, what a case of it can be made with: the wheel and wing's speed, wing angle, ground clearance and tyre sink, each with its unit, its own value and its range (API 1.27)"
            ],
            [
              "`POST /jobs`",
              "`/api/md/start`, `abstart`, `abextend`",
              "start a repair, A/B test, A/B extension, new case, solve, transient plan, set of pictures, wall y+, forces per part or study (202 Accepted, the job document)"
            ],
            [
              "`GET /jobs?state=&limit=`, `GET /jobs/{job}`",
              "",
              "jobs, newest first, with progress and links to their runs (job schema)"
            ],
            [
              "`POST /jobs/{job}/cancel`",
              "",
              "stop a job and everything it started (`409 finished` if it already ended)"
            ],
            [
              "`GET /runs`, `GET /runs/{name}`",
              "(new)",
              "solves of cases Mesh Doctor made (`solve` jobs, and `meshdoctor solve` in a terminal), newest first: each run's state (`running`, `done`, `stopped` at a written iteration, `failed`, `cancelled`, or `interrupted` when nothing solves it any more: no job, and no solve in a terminal), the iteration it is at, the latest one written and the stretches solved so far (a transient run's in seconds, with `transient`: the steady run it started from, the time of the result it took, its largest Courant number and its model); a transient run's `averaging` says from when it averages its flow, which its solve switches on once its forces have settled (a run made before API 1.9 gets it when it is solved again), when they settled and the latest time written with the average (API 1.9); `times` lists the written times it keeps and `joined` those of them joined in the case's own folder, and a transient run's `transient.writes` says how many times each of its stretches writes, evenly to its end: it keeps every one (API 1.10); one run adds its links, its judge (`GET /judge?case=`; a transient run's with `window=auto`, API 1.11) among them (API 1.6)"
            ],
            [
              "`GET /runs/{name}/live`",
              "(new)",
              "a run's page: its stretches, the solver's iteration, pace and time left (a transient run's: its time steps left, at its latest time step), its residuals and forces over all its stretches, and the live judge (a transient run's: the transient judge, in time steps, as `GET /judge?case=&window=auto` answers it, its means from when its forces settled, judged again at most every 15 s while it solves; and its time steps, `steps`: the time step and the Courant number, mean and largest, at each) (API 1.6)"
            ],
            [
              "`GET /runs/{name}/validation`",
              "(new)",
              "Verify install: a run of the Ahmed body template against the wind tunnel and against the accuracy check's run of the same mesh ([validation.md](validation.md)): its Cd and Cl over the last quarter of its iterations, the drift between that quarter's two halves, and whether it matches (solved to 2000 iterations or more, its drag within 2 % of the accuracy check's); `422 unsupported` for a run made otherwise, `409 not-ready` before it has forces (API 1.6)"
            ],
            [
              "`POST /runs/{name}/stop`",
              "",
              "Stop: the run writes the iteration it is at and ends (`stopAt writeNow`), so a later solve job continues from there (`409 not-ready` if it isn't solving)"
            ],
            [
              "`GET /tplans/{name}`",
              "(new)",
              "the transient plan a `tplan` job made of a case in the cases folder, from its latest result (`tplan` schema): the time step a transient run would need at each max Courant number, which cells set it (where they are, their nearest wall, the flow's speed and their shape there, and the cell set of them the job wrote, and whether it is for the whole mesh), and the steps and hours such a run would take; `404 not-found` before a plan (API 1.6)"
            ],
            [
              "`GET /pictures?case=`",
              "(new)",
              "the sets of pictures of the flow in the workspace (`.pictures/<case>/<set>/`, a set named by the time pictured, `<time>_mean` for a transient run's mean flow), newest first: each set made, with its case, time, kinds, how many pictures it has and when it was made, and each one a `pictures` job is making for the first time (`count` and `made` null until it has made it), each with its latest job and that job's state; `case` keeps one case's (API 1.17)"
            ],
            [
              "`GET /pictures/{case}/{set}`",
              "(new)",
              "one set: each picture's file (`<kind>/<name>.png`) and what it shows, and the notes on what was left out and why; `409 not-ready` while a job makes it for the first time (API 1.17); each picture's dark twin (`dark`: the same picture on a dark background with light ink, `<kind>/<name>.dark.png`, for a page in a dark theme; none in a set made before, API 1.31)"
            ],
            [
              "`GET /pictures/{case}/{set}/{kind}/{file}`",
              "(new)",
              "one picture: the PNG file ParaView made (`image/png`, the one answer that isn't JSON). Only a file the set's list names (a picture or its dark twin, API 1.31) is read, in the set's own folders and never through a link, and only a PNG file (API 1.17)"
            ],
            [
              "`POST /pictures/{case}/{set}/delete`",
              "",
              "delete a set Mesh Doctor made, with its job's log; `409 busy` while a job makes it, and `422 unsupported` for a folder Mesh Doctor didn't make, which is left as it is (API 1.17)"
            ],
            [
              "`GET /results`",
              "(new)",
              "the results of each case in the cases folder with a force history, newest first (by when its forces were last written), each as `GET /results/{case}` gives it over the judge's window; the cases whose forces can't be averaged yet in `waiting`, with why (API 1.23)"
            ],
            [
              "`GET /results/{case}?from=&to=`",
              "(new)",
              "a solved case's results (`results` schema): each force group's drag and vertical force (mean, sd, drift and the uncertainty of the mean, in N), CdA, ClA and L/D, Cd and Cl where a forceCoeffs gives its area, each residual's levels and the orders it fell, the judge's verdict and plain warnings. `from` and `to` set the averaging window (iterations, or a transient run's seconds), the judge's by default; `to` alone takes the run as it was then; `409 not-ready` without a force history (API 1.23). With its axles, each group whose forces function object writes moments has its `balance` (the front and rear axles' shares of its vertical force, the share on the front axle and its centre of pressure), and `balanceGroup` names the group whose balance is the whole car's; a whole model has each group's `side` force and its `yaw` and `roll` moments (results 1.2, API 1.28)"
            ],
            [
              "`GET /results/{case}/forces`",
              "(new)",
              "a case's force history for charts: each force group's drag and vertical force over the whole run, in N and in the directions its results use, thinned to about 1000 runs of values, each kept by its lowest and highest so a swing or a spike still shows (`n` says how many there were); the total group first (API 1.24); with its axles, each group's `front`: the front axle's share of its vertical force (API 1.28)"
            ],
            [
              "`GET /domain/{case}`",
              "(new)",
              "is the box big enough: a case's domain and model (their boxes, the model's length, width, height and frontal area), the room around the model in model lengths, the blockage, whether it is a half model, the ground's motion and whether it moves with the air, each wheel's motion and its tread's speed against the road's, the usual limits, notes and plain warnings; before or after meshing; `404` for a missing case (API 1.34)"
            ],
            [
              "`GET /walls/{case}`",
              "(new)",
              "the wall layers snappyHexMesh added to a case: its log's table, each patch's state and the layers it asked for, what its `snappyHexMeshDict` asks of their thickness, plain warnings, or why it has no table (`state`: `off`, `none`, `unfinished`, `failed`, `no-log`, with a `note`); `404` for a missing case (API 1.29); each wall's first layer and the y+ it gives by a flat-plate estimate before a run, against the range its treatment needs (`estimate`: the plate; `estimateNote`: why there is none), with a warning where it is out (API 1.32)"
            ],
            [
              "`GET /yplus/{case}`",
              "(new)",
              "y+ on each wall of a case, as a `yplus` job worked it out at its latest result (`yplus` schema): each wall's faces and area, its y+ weighted by area (mean, 95th percentile, highest), the share of its area in each band and in the range its wall treatment needs, its state, and plain warnings; a transient run's from its mean flow; `404` before a job has worked it out (API 1.30)"
            ],
            [
              "`GET /parts/{case}`",
              "(new)",
              "forces per part of a case, as a `parts` job worked them out at its latest result (`parts` schema): each wall's drag, vertical force and on a whole model its side force, split into the pressure's and the friction's, and whether it is of the model; the model's total with its CdA and ClA; the model's walls grouped into parts as the case's grouping is when asked (`grouping`: `set` or `guessed`), each part with its shares of the model's drag and vertical force, its CdA and ClA; the run's own total beside the model's sum, plain warnings and notes; a transient run's from its mean flow; `404` before a job has worked them out (API 1.33)"
            ],
            [
              "`POST /parts/{case}/groups`, `POST /parts/{case}/groups/delete`",
              "(new)",
              "set or clear how a case's walls group into parts (`{\"groups\": [{\"name\", \"patterns\"}]}`: up to 40 parts, each a name and up to 100 walls' names or patterns on them, in any case; a wall goes to the first part that fits it, and one none takes is a part of its own), kept in the workspace, never in the case; `GET /parts/{case}` groups its forces by it at once, with no new run. They need the token or the pairing key, as starting a job does (API 1.33)"
            ],
            [
              "`GET /compare?a=&b=&from=&to=&mesh=`",
              "(new)",
              "two runs' results over the same window (`?abtest=`: an A/B test's original and repaired runs): each force group's drag and vertical force in both, b's difference in N and %, its noise and whether it is real; a mesh study's mesh check; each side's cells, window, verdict and what it was made from; a mesh study with `mesh=true`; plain warnings; `400` for a bad pair or window, `404` for a missing case, `409 not-ready` without forces to average (API 1.25); with both cases' axles, each group's `balance`: its front and rear axles' shares and the share on the front axle, each real or inside the noise, an A/B test's runs taking its source case's axles (API 1.28); two runs at different speeds or air densities in CdA and ClA, not N (`basis`, and each side's `Uinf`, `rho` and `q`), and how two designs, or two meshes of one, are meshed: each setting of their `blockMeshDict` and `snappyHexMeshDict` that differs (`meshing`) (API 1.35)"
            ],
            [
              "`GET /abtests/{name}/forces?side=base|fixed`",
              "(new)",
              "one run of an A/B test's force history for charts, as `GET /results/{case}/forces` gives a case's, named as `GET /compare` names the run; a test that reused another's original-mesh run (`--base-from`) gives that run's, as its comparison and its judge take it; `404` for a missing run, `409 not-ready` without forces (API 1.26)"
            ],
            [
              "`GET /meshstudy?a=&b=&c=&from=&to=`",
              "(new)",
              "a mesh study of three cases, one design meshed three times, over the same window (up to the shortest run's end, from the latest of their judges' starts): the three in order by their cells, finest first, with each one's cells, window, verdict and what it was made from; the refinement ratios; for each force group all three have, its drag and vertical force (in CdA and ClA where they run at different speeds or air densities) on each mesh, the changes between them and their noise, how they converge (`noise`, `settled`, `monotonic`, `oscillating` or `diverging`), and where they converge, the apparent order `p`, the `extrapolated` value, the relative errors, the convergence indices `gci21` and `gci32`, the asymptotic ratio and the `band` about the fine mesh's value; plain warnings; `400` for three that aren't three different cases of different sizes or a bad window, `404` for a missing case, `409 not-ready` without forces to average or a mesh to count (API 1.37)"
            ],
            [
              "`GET /studies`",
              "(new)",
              "the studies in the workspace, newest first: each one's plan (its template, mesh size, the setting it varies and its values, its other settings, the iteration and processes of each case's solve), its state (`interrupted` when its file says running and nothing runs it), its step and fraction, and each case's state, iteration and error (API 1.36)"
            ],
            [
              "`GET /studies/{name}`",
              "(new)",
              "one study, as the list gives it, with each solved or stopped case's forces over its judge's window (each force group's drag, vertical force, CdA and ClA, each a mean and its noise; L/D; with the case's axles its share on the front axle; the judge's verdict and the run's warnings) or why it has none, each case's links, and `peaks`: for each group, where its ClA is highest, whether that is at an end of the values solved (`edge`) and whether it is clear of its neighbours' noise (`clear`); `404` for no such study (API 1.36)"
            ],
            [
              "`GET /studies/{name}/csv`",
              "(new)",
              "a study's table for a lap simulation (`text/csv`): a header row, then a row per solved case in the order of the setting, with the whole model's ClA, CdA and share on the front axle and their noise, its vertical force and drag in N with theirs, each other group's ClA and CdA, the speed, the air's density, the judge's verdict and the case (API 1.36)"
            ]
          ]
        }
      },
      {
        "text": "A job request names its kind and its parameters, which are checked against a schema (also in the OpenAPI document) before anything starts. Unknown parameters are refused:"
      },
      {
        "code": "{\"kind\": \"repair\", \"params\": {\"source\": \"motorBike\", \"name\": \"mb\", \"profile\": \"openfoam\"}}\n{\"kind\": \"abtest\", \"params\": {\"name\": \"mb\", \"iters\": 200, \"init\": \"0.warm\", \"variant\": \"\"}}\n{\"kind\": \"abextend\", \"params\": {\"name\": \"mb\", \"to\": 1000}}\n{\"kind\": \"case\", \"params\": {\"template\": \"ahmed-body\", \"size\": \"coarse\", \"name\": \"ahmed\"}}\n{\"kind\": \"case\", \"params\": {\"template\": \"wheel-wing\", \"name\": \"ww-low\", \"settings\": {\"aoa\": 8, \"clearance\": 35}}}\n{\"kind\": \"solve\", \"params\": {\"name\": \"ahmed\", \"to\": 2000, \"np\": 4}}\n{\"kind\": \"solve\", \"params\": {\"name\": \"mb-run\", \"source\": \"motorBike\", \"to\": 2000, \"np\": 4}}\n{\"kind\": \"solve\", \"params\": {\"name\": \"verify-install\", \"template\": \"ahmed-body\", \"size\": \"coarse\", \"to\": 2000, \"np\": 6}}\n{\"kind\": \"solve\", \"params\": {\"name\": \"ahmed-ddes\", \"steady\": \"ahmed\", \"maxCo\": 1, \"to\": 0.2088, \"np\": 6}}\n{\"kind\": \"tplan\", \"params\": {\"name\": \"ahmed\"}}\n{\"kind\": \"yplus\", \"params\": {\"name\": \"ahmed\"}}\n{\"kind\": \"parts\", \"params\": {\"name\": \"ahmed\"}}\n{\"kind\": \"study\", \"params\": {\"name\": \"rh\", \"template\": \"wheel-wing\", \"setting\": \"clearance\", \"values\": [30, 40, 50, 60, 80], \"to\": 2000, \"np\": 4}}\n{\"kind\": \"study\", \"params\": {\"name\": \"rh\"}}",
        "lang": "json"
      },
      {
        "text": "A new repair or A/B test refuses to replace an existing run of the same name (`409 exists`) unless the request says `\"replace\": true`, because the copy step deletes the old run. A new case refuses a name that is taken in the cases folder; there `\"replace\": true` makes again only a case that an earlier case job made (it holds a `.meshdoctor-case.json`), never one you made. A case job's `settings` (`GET /templates` says which a template has) change the case it makes, each a number in its unit within its range (`400 bad-request` for one the template hasn't, or one out of its range), the template's own value for any not given: the wheel and wing's speed goes into its free stream, its turbulence and the wheel's rotation, its wing angle and ground clearance into its geometry and the box refined around the wing, and its tyre sink into the wheel's centre. The case's marker keeps them all, `GET /cases` gives them with its template, and two runs of a template compare as a mesh study only when they were made with the same settings. A solve runs only in a case Mesh Doctor made, once its mesh is made (`422 unsupported` for a case you made): while no iteration is written it splits the case and starts the flow with `potentialFoam`, and once one is written it continues from the latest, on the same split. A case you made is solved through a copy: with a `source`, the solve first makes `name` as a copy of its mesh and settings, not its results (no time past 0, no `processor*`, `postProcessing` or logs), with the marker naming the case it copied. The copy needs the mesh joined in `constant/polyMesh` (`409 not-ready` for one split onto processors only), a `0` or `0.orig` folder and a steady foamRun setup, a `solver` entry and `steadyState` time schemes (`422 unsupported` without them); one that fails or is cancelled is removed, so its name is free again. With a `template` (and a `size`, else the template's own, and its `settings`), the solve first makes `name` from the template as a case job does, then solves it, in one job: its run says `meshing`, then the mesh's own step, while the case is made (Stop works once it solves; a cancel keeps the folder, as a case job's does), and its memory check is the mesh's. That is the web app's Verify install: the coarse Ahmed body solved to 2000 iterations and compared by `GET /runs/{name}/validation`. With a `steady` run (a solved run of a case Mesh Doctor made), the solve first makes `name` a transient run of it: its mesh, settings and latest result, which must be joined (`409 not-ready` while it is on its processors only, or the steady run solves), solved with PIMPLE, `backward` time steps and a time step OpenFOAM adjusts to the largest Courant number `maxCo` (default 1), with the `model`: `DDES`, the default, which starts from a `kOmegaSST` run and takes a `maxCo` of 2 at most, or `URANS` (`422 unsupported` for settings it can't make transient). It starts from the steady flow, so it has no `potentialFoam`, and its times are seconds: its `to` (by default 8 flow times, 8 L/U from the force coefficients' `lRef` and the freestream speed) and its continuations', which must say it. It writes `writes` times a stretch (default 4, up to 200), evenly to its end, and keeps every one, for pictures of the flow over time; a continuation's `writes` goes for its later stretches too (`400 bad-request` with a steady run, a `source` or a `template`). A steady run's `to` is a whole number. A transient plan only reads its case, so it plans a case you made as well as a run; it needs a written result with its face flux (`409 not-ready` before one), and a new plan of a case replaces the last, with its cell set, once it is whole. A `parts` job only reads its case too, so it works out a case you made as well as a run, at its latest result with its face flux (`409 not-ready` before one, or for a run whose solver isn't `incompressibleFluid`); what it works out replaces the last once it is whole, and the case's grouping, set or cleared at any time, groups it when it is read. A study makes its cases, `<name>-1` to `<name>-n`, from its `template` at its `size` (else the template's own), one for each of its `values` of the `setting` it varies (2 to 20, each in its unit within its range), with its other `settings`, and solves each in turn to `to` (default 2000) on `np` processes (default 4), as a solve with a template does; a study of that name, or a name one of its cases would take that is in use in the cases folder, refuses it (`409 exists`). Its name alone goes on with it (on `np` processes from then on, else its own): a case solved to `to` is kept, one stopped is solved on, one whose making didn't finish is made again if the study made it, and one that failed is tried again (`404 not-found` for no such study, `409 finished` once each case is solved). The old routes keep their old behaviour."
      },
      {
        "table": {
          "head": [
            "Error code",
            "HTTP",
            "Meaning"
          ],
          "rows": [
            [
              "`bad-request`",
              "400",
              "a bad name, parameter or body"
            ],
            [
              "`forbidden`",
              "403",
              "unknown Host, another site's Origin, or a missing or wrong launch token"
            ],
            [
              "`not-found`",
              "404",
              "no such route, run, case or log"
            ],
            [
              "`method-not-allowed`",
              "405",
              "wrong method; the `Allow` header says which"
            ],
            [
              "`exists`, `busy`, `not-ready`, `not-enough-memory`, `not-enough-disk`, `schema-version`",
              "409",
              "the request is fine, but the worker's state refuses it: the run exists, another OpenFOAM job is running, the run it needs is not finished, the RAM guard or the disk guard says no, or a result file is from a newer Mesh Doctor"
            ],
            [
              "`too-large`, `unsupported-media-type`",
              "413, 415",
              "job bodies are JSON (`Content-Type: application/json`), at most 64 KB"
            ],
            [
              "`unsupported`",
              "422",
              "something Mesh Doctor cannot do yet, such as an A/B test of a decomposed-only mesh"
            ],
            [
              "`internal`, `unavailable`",
              "500, 503",
              "a bug (details go to the server window), or a route this server does not run"
            ]
          ]
        }
      },
      {
        "text": "The security rules are the same as for the old routes: the Host and Origin checks on every request, and the launch token (`X-MD-Token`) on every POST. Requiring a JSON body adds one more barrier: a plain form on another site can only send form encodings, which `/jobs` refuses with 415. `tests/security_check.py` checks all of this against a running server."
      },
      {
        "text": "Every page uses only `/api/v1`. The old routes still answer for scripts that call them, but each answer carries a `Deprecation` header (RFC 9745, dated 2026-11-11) and a `Link` to the v1 OpenAPI document. They are removed in a major release."
      }
    ]
  },
  {
    "id": "front-end",
    "title": "Front end",
    "blocks": [
      {
        "text": "The pages are plain HTML and CSS with no build step, so they can be served by this server, copied to a static host, or ported to a framework later. Their rules:"
      },
      {
        "list": [
          {
            "text": "**One shared core, `web/js/md.js`,** loaded first by every page:",
            "list": [
              "`MD.api` is the `/api/v1` client. It sends the launch token on every POST and reads the API's one error format into `MD.ApiError` (`.code` is the API's code: `not-found`, `busy`, `exists`, ...; `.api` is false when no Mesh Doctor API answered, such as a static host or a proxy's error page). `MD.api.find` gives `null` for not-found, for runs that have not finished.",
              "`MD.jobs` starts, follows and cancels jobs. If a run of that name exists, `submit` asks before replacing it. The old routes replaced it silently.",
              "`MD.html` is a template tag that escapes every value: ``MD.html`<b>${name}</b>` ``. `MD.render` puts its result into an element and refuses plain strings. Pages build markup only this way (or with `textContent`); `innerHTML` appears only inside `MD.render`.",
              "`MD.fmt` holds the number formats; `MD.ui` the small DOM helpers (a `<dl>` of rows, a progress bar, the live/offline line)."
            ]
          },
          "**One chart, `web/js/chart.js`** (`MD.chart.line`): log or linear y, outliers clipped on request, the start of a run left out of the y scale on request (`settle`, so a steady run's start-up spike does not flatten the forces), a shaded band (the current stage or averaging window), dashed marks where settings changed, a text-only hover tooltip, and 1-2-5 ticks. The tick and range maths are plain functions with their own tests.",
          "**Each page's script is its own file in `web/js/`,** served at `/js/<name>.js` (plain names only).",
          "**Every page gets a Content-Security-Policy header.** It allows nothing from other sites (`default-src 'none'`), connections only to this server, and no framing. Pages whose script is all in files (`STRICT` in `server.py`: every page, the report viewer included) run no inline script at all (`script-src 'self'`). Even if a bug let markup from a run file into the page, it could not run code."
        ]
      },
      {
        "text": "`tests/test_units.py` (`PagesTest`) checks these rules on every page, `tests/js/` tests `md.js` and the chart maths with Node's own test runner (`node --test tests/js/*.test.js`), and `tests/security_check.py` checks the headers and the `/js/` route on a running server."
      }
    ]
  },
  {
    "id": "jobs",
    "title": "Jobs",
    "blocks": [
      {
        "text": "`meshdoctor/jobs.py` is the only place that starts long-running work. A job is a file `<workspace>/.jobs/<id>.json` (`schemas/job.schema.json`):"
      },
      {
        "code": "{\"schemaVersion\": \"1.0\", \"id\": \"20261111-213000-repair-mb-3fa2\", \"kind\": \"repair\",\n \"params\": {\"source\": \"motorBike\", \"name\": \"mb\", \"profile\": \"openfoam\"}, \"name\": \"mb\",\n \"state\": \"running\", \"runner\": \"local\", \"created\": \"2026-11-11T21:30:00Z\", \"started\": \"...\", \"finished\": null,\n \"pid\": 4242, \"exitCode\": null, \"log\": \"mb.log\", \"result\": \"mb/meshDoctor/result.json\", \"error\": null,\n \"progress\": {\"step\": \"checkMesh (after)\", \"fraction\": 0.75, \"updated\": \"...\"}}",
        "lang": "json"
      },
      {
        "list": [
          "**States:** `queued` → `running` → `done` | `failed` | `cancelled`. Paths are relative to the workspace, so a job means the same thing on another worker.",
          "**Admission** happens in `jobs.submit`, so every client gets the same rules. Only one big job runs at a time, judged from the job files, from solves and studies run in a terminal (`meshdoctor solve` and `meshdoctor study`, whose own files name their processes, so a study holds the place between its cases too) and from OpenFOAM processes started outside Mesh Doctor (from `/proc`). The RAM guard runs before the job is written, and the disk guard (`diskguard.py`): for a solve, the new case it makes (a copy of a case you made, a transient run, or a template's mesh) and what it writes as it goes, its split and its written times worked out from the size of its mesh, must fit in the cases folder's free space with 1 GB to spare, and so must a new case's mesh with the sets beside it, and a study's cases still to solve, each counted as a solve with a template. In the workspace's, so must a repair's copy, its points' backup, the sets it writes and room to collapse faces in its mesh; an A/B test's copy of the case for each run it solves, with its split and two written times; and the times running its second run longer writes; and a picture job's set, about 0.3 MB a picture. A picture job that first joins a time still split onto a run's processes counts that time in the cases folder's too, as its fields take split, and the two together when they are on one disk.",
          {
            "text": "**The LocalRunner** starts `jobrun.py`, a small wrapper, detached from the server. Init adopts it, so a finished job leaves no zombie process, and a job keeps running if the server stops. The wrapper:",
            "list": [
              "runs the command, an argument list with no shell, at nice 5 in its own process group;",
              "writes the log;",
              "records `running`, then the end state, exit code and finish time."
            ],
            "after": "The command comes from the wrapper's own arguments, never from the job file. While a job is live, only the wrapper writes its file, so no update is lost."
          },
          "**Cancel** sends SIGTERM to the wrapper. The wrapper stops the whole process group (mpirun ranks included), sends SIGKILL after 30 s, and records `cancelled`.",
          "**Progress** is read when a job is read, from the tool's own `status.json` / `ab_status.json`, a new case's `.meshdoctor-case.json` (which follows its `Allmesh` and snappyHexMesh's phases), a solve's `.meshdoctor-solve.json` (whose fraction follows the iterations, or a transient run's time), a study's `study.json` in the workspace (whose fraction counts its cases, the one solving now by its own), or a picture job's `<set>.status.json` beside the set it makes (whose fraction comes from how long each of its steps took on the coarse Ahmed body: joining a time, the self test, finding the cells that set the time step and each kind's pictures). It holds the current step, and a rough fraction where the step is known. A status file is read only when it is a plain file, never through a link.",
          "**Lost jobs:** a `running` job whose wrapper is gone (machine restarted, process killed) is marked `failed` with a reason the next time it is read. So is a `queued` job that never started within a minute.",
          "**Errors** are the last line of the job's log, with the workspace's and the cases folder's paths removed, because they may be shown on a web page.",
          "`md_api` (and so the old dashboard routes and `/api/v1/jobs`) starts work only through `jobs.submit`. `meshdoctor jobs [list | show <id> | cancel <id>]` follows jobs from the shell. The CLI commands (`full`, `ab`, ...) still run in the foreground without a job file.",
          "**Later runners:** a `SlurmRunner` would submit the sbatch templates and read `squeue`. A remote **worker** would poll a queue over an outgoing connection, so no port on your machine is ever opened to the internet. Both write the same job files."
        ]
      }
    ]
  },
  {
    "id": "three-ways-to-put-it-on-the-web",
    "title": "Three ways to put it on the web",
    "blocks": [
      {
        "table": {
          "head": [
            "Shape",
            "What runs where",
            "Team data",
            "Needs"
          ],
          "rows": [
            [
              "**1. Local (today)**",
              "everything on your machine; the browser talks to 127.0.0.1",
              "stays on your machine",
              "nothing more"
            ],
            [
              "**2. Static report viewer**",
              "a static site (for example Vercel) serves only `web/report.html`; you open a report bundle from your own disk, and it is read in the browser and never uploaded",
              "never on the server",
              "ready: `meshdoctor report --viewer` writes the one file to deploy"
            ],
            [
              "**3. Hosted app + private workers**",
              "the website and API are hosted; workers (your PC, cluster, cloud VM) pull jobs and push results to private storage",
              "stored in the hosted service",
              "real sign-in, per-user storage, a job queue, a worker that connects out, CORS and rate limits, and a decision about which data may leave the team's machines"
            ]
          ]
        }
      },
      {
        "text": "Shape 2 comes first: it is useful on its own (share a result with a teammate as a file), costs nothing to host, and keeps the data rule simple. Shape 3 is only worth building once shapes 1 and 2 are solid, and it needs the team's agreement on where data may live. On Vercel's Hobby plan the production domain is public, so shape 3 would need a paid plan or another host with access control."
      }
    ]
  },
  {
    "id": "order-of-work",
    "title": "Order of work",
    "blocks": [
      {
        "list": [
          "This document. (Done.)",
          "Schemas and `schemaVersion` for the result files, validated in tests. (Done.)",
          "The `/api/v1` router with the error format and `openapi.json`. Old routes become aliases. (Done.)",
          "The job model and `LocalRunner`. `md_api` starts jobs only through it. (Done.)",
          "`meshdoctor report <name>`: the portable bundle, and a viewer that reads only bundles. (Done.)",
          "Shared front-end modules (charts, 3D viewer, API client); pages move to `/api/v1`. (Done: `md.js` and `chart.js` under every page, the report viewer included; every page uses only `/api/v1` and runs no inline script; the old routes are marked deprecated; exports inline the scripts, pinned by hash. Left for later: the WebGL viewer as a module.)",
          "A pluggable auth layer: the launch token now, real sign-in for shape 3.",
          "The package restructure (`core/`, `jobs/`, `api/`) with shims, once the boundaries above are proven."
        ],
        "numbered": true
      },
      {
        "text": "Each step keeps every test passing and every command working, so the tool stays usable while it changes."
      }
    ]
  }
];
