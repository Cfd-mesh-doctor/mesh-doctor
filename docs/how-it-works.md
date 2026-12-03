# How Mesh Doctor works

Mesh Doctor takes a race-car case in OpenFOAM from its mesh to its downforce, a step at a time:

1. **Make a case** from a template at the mesh size you pick, or take your own ([starting your own case](templates.md)).
2. **Check and repair its mesh**: find the faces OpenFOAM's own checks call bad, show where they are and correct them inside the mesh (sections 1 to 3 below); an A/B test solves both meshes to show whether the repair helped (section 4).
3. **Solve it**, steady or as a transient DDES run; the convergence judge says when its forces have settled (section 5).
4. **Read its numbers**: its downforce, drag and balance, each with how sure it is, whether its box is big enough, its wall layers and y+, the forces on each part and pictures of its flow (section 5's parts).
5. **Compare** two designs, or two meshes of one: each difference, whether it is bigger than the noise, and how they are meshed (section 5, with a solved case's results).

Each step is a command, or a job started from the web app or the dashboard. Your own case is only ever read: a job works on a copy, or reads it through links. The repair looks only at the mesh and needs no simulation results; the rest runs or reads a simulation.

| Command | Needs | Gives |
|---|---|---|
| `new` | a template and the mesh size you pick | a meshed case in a new folder, ready to solve |
| `inspect`, `fix`, `full` | a mesh (`constant/polyMesh`, serial or decomposed) | bad faces found, highlighted and corrected on a copy |
| `ab` | a case that runs (`0/`, `constant/`, `system/`) and a repaired copy from `full` | both meshes solved, residuals, forces and hotspots compared |
| `solve` | a case made with `new`, or one of yours to solve a copy of | its run, steady or transient, on the cores you give it |
| `judge` | a run's log or residuals, and its forces | a convergence verdict |
| `results` | a solved case, and its axles (`axles`) for its balance | its downforce, drag and balance over a window, each with its uncertainty |
| `compare` | two solved cases, or an A/B test | each difference, whether it is bigger than the noise, and how two cases are meshed |
| `study` | a template with settings, one of them and its values | a case for each value, solved in turn, and each force against the setting |
| `domain`, `walls`, `yplus`, `parts` | a case (`walls`: meshed; `yplus`, `parts`: solved) | its box's size, its wall layers, y+ on each wall, the forces on each part |
| `pictures` | a solved case, and ParaView | pictures of its flow: cuts, vortices, pressure spots |
| `transient-plan` | a solved steady run | a transient run's time step and hours |
| `ab hotspots`, `ab mode` | a solved case with written times | where the residuals, or a slow oscillation, are largest |
| `map` | a `full` run, plus optional hotspot layers | repairs drawn over hotspots, side and top views |
| `serve` | any of the above | the dashboard pages |

## 1. Detect

`foamMeshDoctor` (an OpenFOAM 14 utility in `foam/`) scores every face with OpenFOAM's own quality formulas, the same ones `checkMesh` and `snappyHexMesh` use:
- non-orthogonality;
- skewness (internal and boundary faces);
- face weight;
- the volume ratio of the two cells either side;
- face pyramids (an inverted pyramid means a cell is turned inside out).

A face's **badness** is its worst metric divided by its target, for example `nonOrtho / 65` or `0.05 / weight`. A face with badness 1 or less meets every target; 100 or more means an inverted pyramid. The targets come from a profile:

| Profile | Non-ortho | Skew | Boundary skew | Min weight | Min volume ratio |
|---|---|---|---|---|---|
| `openfoam` (default) | 65° | 4 | 4 | 0.05 | 0.01 |
| `strict` | 60° | 3 | 4 | 0.1 | 0.05 |

Choose one with `--profile strict`. Bad faces close together are grouped into **defect clusters**, so you see a handful of problem regions rather than thousands of faces.

## 2. Highlight

The worst faces, the cells around them and the nearby wall faces are written to `<copy>/meshDoctor/`, and the dashboard's Mesh Doctor page shows them in 3D, with the clusters listed by size. `inspect` stops here.

## 3. Correct

`fix` runs `foamMeshDoctor -fix` on the copy. It only **moves mesh points**:
- no cells are added or removed, so the decomposition, fields and patch names stay valid;
- points on walls may slide only along the wall: inside the plane on flat patches, re-projected onto the original surface on smooth curved walls, and along the original edge on feature edges. Corners, sharp edges, patch-to-patch junctions and processor boundaries never move, so the geometry is kept;
- a point move is accepted only if the worst face around that point gets better (or stays equal while the total badness drops), and no face pyramid or cell volume becomes invalid. The local worst quality can never get worse;
- passes repeat while they still help (up to 3).

Some faces cannot be fixed by moving points, typically inverted pyramids squeezed between walls. For those, `fix` **collapses** just those faces with OpenFOAM's `collapseEdges`, smooths with one more Mesh Doctor pass, and keeps the result only if `checkMesh` shows no regression; otherwise it puts the mesh back. This step does change the topology (a few faces and points fewer), so the A/B test cannot be used on such a copy. See [limits](limits.md).

`full` does copy → `checkMesh` → fix → `checkMesh`, and writes `<copy>/meshDoctor/result.json`. It records:
- every command run, with its log and exit code;
- the OpenFOAM version;
- checkMesh before and after, and the verdict (`improved`, `regressions`, `unchanged`);
- the defect clusters before and after;
- the largest point move;
- a checksum of the source case taken before and after (see [safety](safety.md)).

## 4. Did it help? The A/B test

`meshdoctor ab <case> <name>` makes two copies of your case with the **same setup**: one with the original mesh, one with the points from `<workspace>/<name>`. It solves both with `foamRun` for `--iters` iterations on `--np` cores. Both runs get the same split across cores (scotch, which depends only on the mesh connectivity), so the only difference is where the points are. A case without a `system/decomposeParDict` (one you run in serial) gets one in both copies.

It writes `<workspace>/<name>_ab/ab_result.json` with, for both runs:
- residual levels, and the ratio repaired / original for each field (below 1 means the repaired mesh converges further);
- force means and how much they oscillate;
- seconds per iteration;
- the residual hotspots (next section).

Options:
- `--init 0` starts both from the case's `0/` fields; `--init 0.warm` or another folder starts from a solution you already have. Without `--init`, they start from `0.warm` when the case has one, else from `0/`.
- `--variant simplec|simplec2|relax|lts` changes a solver setting on the second run instead. With `-` as the name, it compares a setting on the original mesh only.
- `ab extend <name> <endIter>` continues the second run to iteration `<endIter>`; give it the same `<name>`, or the A/B test's folder.

## 5. The convergence judge

`meshdoctor judge <case> [window|auto] [--to N]` compares the last `window` iterations with the ones before (`auto`: half the run, 10 to 200). `--to N` judges the run as it was at iteration N, leaving out what came after, so two runs can be judged over the same iterations; the steady-run page does this for both runs of an A/B test (`GET /api/v1/abtests/{name}/judge?side=base|fixed&to=N`). It reads residuals from the `residuals` function object, or else from `log.foamRun*`, and reads forces from `forces` or `forceCoeffs`:

| Verdict | Means |
|---|---|
| converged | p residual below 1e-4, forces drift and oscillate less than 0.5 % |
| statistically steady | forces stationary (drift < 1 %, oscillation < 2 %) but residuals not low: use the window means |
| still converging | the p residual is still falling (by more than 10 % between windows) |
| not converged | residuals flat and forces still moving: a plateau or a slow oscillation |

Averages come with an uncertainty from batch means, so a slow swing is not hidden by a long average.

**Transient runs** (any `ddtSchemes` other than `steadyState`) get their own verdict, with `window` counted in time steps. Oscillating forces are expected there, so it asks three separate questions:
- are the force means stationary (drift under 2 % between the last two windows)?
- did each time step converge, meaning p fell below 1e-3 by the last PIMPLE outer iteration?
- is the time step sane: max Courant at most 1 (needed for DES/LES), and no field bounded in more than 5 % of steps?

The answer is "converged", "statistically stationary, but check: …" or "still developing", with every failed check named. Logs not called `log.foamRun*` are passed with `--log`, for example `meshdoctor judge <case> 500 --log log.pimple`.

The means start where the forces settled: MSER-5, a standard rule for cutting off the start of a run, finds for the drag and for the vertical force the start that makes the mean's standard error least, looking in the first half of the run only. Once both have settled, the means are from the later of the two (`settled`); until then they are over the last two windows.

Forces are reported as drag (along the flow) and the vertical force, named **downforce** or **lift** by its sign:
- the flow direction is read from `0/U`, preferring an inlet patch;
- the up axis comes from, in order: the `up_axis` setting, the `liftDir` of `forceCoeffs`, or the cross-flow axis with the larger force.

### A solved case's results

`meshdoctor results <case> [--from T] [--to T] [--json]` (`GET /api/v1/results/{case}?from=&to=`; `GET /api/v1/results` gives every case's that has a force history, newest first, and `GET /api/v1/results/{case}/forces` each group's forces over the whole run, thinned for charts) gives each force group's drag and vertical force over an averaging window: the judge's by default (a steady run's last two judge windows, a transient run's from when its forces settled), or the one `--from` and `--to` give, in iterations or a transient run's seconds. For each it gives the mean, the standard deviation, the drift between the window's two halves and the uncertainty of the mean from batch means, in N. With them come CdA and ClA (the forces over q = ½ρU², ρ the case's `rhoInf` and U its freestream speed), L/D, and Cd and Cl for a group that a `forceCoeffs` function object covers, with that object's own `Aref`, `magUInf` and `rhoInf`. Each residual's first and final level and how many orders it fell are listed, with the judge's verdict. It warns in plain words when a force still drifts by more than 1 % over the window (run longer before comparing it with another run), and when the mesh has a single symmetry plane, since then the forces may be for half a model. With the case's axles set (`meshdoctor axles <case> --front X --wheelbase W [--ground Z]`, or `POST /api/v1/cases/{case}/axles`: where its front tyres touch the ground along the flow axis, its wheelbase and where its ground is, in its own axes, kept in the workspace, never in the case), each group whose `forces` function object writes moments also has its aero balance: the front and rear axles' shares of its vertical force, from its moments about the front tyres' contact line on the ground (so the drag's pitching moment counts), the share on the front axle and its centre of pressure behind the front axle. A `forceCoeffs` function object writes no moments, so a balance needs a `forces` one. The share is left out when the vertical force is under 5 % of the drag. A whole model, without a single symmetry plane, also has each group's side force and its yaw and roll moments. It only reads the case.

`meshdoctor compare <a> <b> [--from T] [--to T] [--json]` (`GET /api/v1/compare?a=&b=`, or `?abtest=` for an A/B test's original and repaired runs) averages two runs over the same window: up to the shorter run's end, from the later of their judges' starts, unless `--from` and `--to` say otherwise. For each force group in both, by name (the two total groups go together when their names differ), it gives b's difference from a in N and in %, and whether that is real: larger than its noise, which is each side's uncertainty of the mean or its drift, whichever is larger, added in quadrature. Otherwise the difference is inside the noise. Two cases made from the same template at two mesh sizes are a mesh study (as any two are with `--mesh`, `?mesh=true`: one design meshed twice), which also says whether each force moves less between the meshes than it swings. It warns when a design comparison's meshes differ by more than 2 % in cells, when only one is a half model, when their vertical forces point opposite ways, and when one is still drifting. Two runs at different speeds or air densities are compared in CdA and ClA, each force over its own run's q = ½ρU², not in N, and it says so: a coefficient still moves a little with the speed, as its Reynolds number does. Two designs, and two meshes of one, are also compared by how they are meshed, from their `system/blockMeshDict` and `system/snappyHexMeshDict`: the domain, the background cells, each surface's and refinement region's levels, the feature edges, the cells between levels and the layers, each setting that differs side by side. It warns when two designs are meshed differently, whatever their cell counts, and when a mesh study's domains differ. With both cases' axles it compares their balance too: the front and rear axles' shares, and the share on the front axle in points, each real or inside the noise; an A/B test's two runs take the axles of the case it was made from, and it warns when only one has its axles set or theirs differ. A steady run and a transient one are each averaged over their own judge's window. It only reads the two runs. An A/B test that reused an earlier test's original-mesh run (`--base-from`) is compared with that run, and `GET /api/v1/abtests/{name}/forces?side=base|fixed` gives each run of an A/B test its force history for charts, as `GET /api/v1/results/{case}/forces` gives a case's.

In the web app, the Results screen lists each solved case's ClA, CdA, ClA/CdA and aero balance (the share on the front axle) with its verdict and drift, a half model's ClA and CdA doubled for the whole car, the newest first or the best first by any of them. A case's own page leads with them too, and sets its axles. Its results page leads with them, and has the table, its forces over the whole run with the averaging window shaded (drag its edges to average over another; tick several force groups to draw them together, each one's running mean in its colour and, up to four on a chart, named at its end), and Compare…, which puts another case beside it; an A/B test's page has Compare forces for its two runs. The Compare screen shows the table, both sides' forces on one chart for each force, and the same picture of each side by side.

### Studies: one setting over several values

`meshdoctor study <name> --template T --vary S --values A,B,C [--size Z] [--<setting> V ...] [--to N] [--np P]` (a `study` job through `POST /api/v1/jobs`; `meshdoctor study` alone, or `GET /api/v1/studies`, lists them, newest first) sweeps one of a template's settings, such as the wheel and wing template's ground clearance (its ride height), its wing angle or its speed. For each of 2 to 20 values in turn it makes a case of the template with that value and the study's other settings, as a solve with a template does, and solves it to iteration N (2,000 by default) on P processes (4). Its cases are `<name>-1` to `<name>-n`, in the order of its values, each an ordinary run with its own results. It holds the one big job's place from its first case to its last, so nothing else starts in between, and before it starts the disk guard checks that all its cases and their solves fit. A Stop on one of its runs, a cancel or a restart ends it there, and `--continue` (or a study job with its name alone) goes on with it: a case solved to N is kept, one stopped part way is continued from its latest written iteration, and one whose making didn't finish is made again, if the study made it. A case that fails is noted and the study goes on to the next; going on with it again tries that case again. Its plan and where it is are kept in the workspace (`.studies/<name>/study.json`).

`meshdoctor study <name>` (`GET /api/v1/studies/{name}`) gives each solved case's forces over its judge's window, as its results give them: each force group's drag and vertical force with its noise (the larger of its uncertainty and its drift, as `compare` judges a difference), its CdA and ClA over the case's own q (so a sweep of the speed compares in m²), and with the case's axles its share on the front axle. For each group it says where its ClA is highest: whether that is at an end of the values solved (the peak may lie beyond them: vary it further), and whether it stands clear of its neighbours' noise, as the peak of a ground-effect curve does (downforce rising as the gap closes, then falling). `--csv` (`GET /api/v1/studies/{name}/csv`) writes the table a lap simulation takes: a row per solved case in the order of the setting, with the whole model's ClA, CdA and share on the front axle and their noise, its forces in N, each other group's ClA and CdA, the speed, the air's density and the judge's verdict. In the web app, the Studies screen lists the studies and starts one, and a study's page follows it as it runs: each force group's ClA and CdA against the setting, each case's noise as a bar and the highest ClA ringed, its cases in a table, and its table for a lap simulation to save. A study's case says so under the header of its run's page and its results page, with the cases either side of it a step away.

### Is the box big enough?

`meshdoctor domain <case> [--json]` (`GET /api/v1/domain/{case}`) checks a case's domain against its model, before it is meshed or after. The domain is the mesh's box as checkMesh found it, else the one `system/blockMeshDict` makes; the model is the surfaces snappyHexMesh makes walls of (STL or OBJ in `constant/geometry` or `constant/triSurface`), cut to the domain as snappyHexMesh cuts them, so a whole car's surface in a half domain counts as its half. Its frontal area is what its triangles cover seen along the flow, drawn on a grid of pixels. From these it gives the blockage, the frontal area over the domain's cross-section, and the room ahead of the model, behind it, beside it and above it, in model lengths (L, its length along the flow), against the usual limits: a blockage under 1.5 %, and at least 3 L ahead, 5 L behind and 1 L beside and above. Short of them, the domain's walls squeeze the air past the model so its forces read high, or the outlet cuts its wake short. For a model near the ground it also reads `0/U`: the ground should move with the air, as a road moves under a car, and the wheels turn with it, their tread meeting the ground at the road's speed and the same way. A still ground, still wheels on a moving ground, or a wheel turning the wrong way or at the wrong speed each get a warning. It only reads the case.

### Its wall layers

`meshdoctor walls <case> [--json]` (`GET /api/v1/walls/{case}`) reads the table snappyHexMesh writes at the end of its log (`log.snappyHexMesh`) once it has added the wall layers: on each patch that asked for layers, its faces, how many layers grew on average (a face without any counts 0), and their thickness, in m and as a share of the thickness asked for. It sets each beside the layers the case's `system/snappyHexMeshDict` asks of that patch, read as snappyHexMesh reads them, and says in plain words where they fell short: none grew, mostly missing (under half the layers asked for), or thin (under 90 % of them, or under 60 % of the thickness). Layers missing on a wing's trailing edge or in a ground gap can move its forces with no other sign. From their thickness and the expansion ratio (asked for, or worked out from two of the thicknesses as snappyHexMesh does) it gives each wall's first layer, the one at the wall, as if a face has all the layers asked for or none; and before a run, the y+ that first layer gives by a flat-plate estimate: a plate as long as the case's lRef (or, for the wheel-and-wing template, its wing's chord) at its speed and viscosity (0/U's inlet, nu) has a skin friction Cf = 0.026 Re^(-1/7), so a shear velocity u_τ = U √(Cf/2) and y+ = y₁ u_τ / ν, set against the range the wall's treatment needs, as below, with a warning where it is out. Only a still wall gets one: a moving ground or a turning wheel has no such shear. It is a check of the mesh before a long solve; the real y+ varies along a wall, highest where the flow is fastest. A case's own page in the web app shows them, with its walls' states, and before a first solve, or a copy's, the Solve dialog names the walls where they are missing or thin, and where the estimated y+ is out of range; a mesh made without snappyHexMesh has none to show. It only reads the case.

### Its walls' y+

`meshdoctor yplus <case> [--time T] [--json]` (a `yplus` job through `POST /api/v1/jobs`; `GET /api/v1/yplus/{case}` answers it) works out y+ on each wall at a written result: how far its first cells' centres are from the wall, in wall units. It runs OpenFOAM's yPlus function object, then foamToVTK of the walls, in a throwaway shadow case of links to the case, and weights each face by its area: each wall's mean, 95th percentile and highest y+, and the share of its area under 1, from 1 to 5, 5 to 30, 30 to 300 and over 300. It sets these against the range the wall's treatment needs, from nut's condition on it: 30 to 300 for wall functions, under 300 for Spalding's, and under 1 for a low-Re treatment (nut 0 at the wall) or on any wall with a transition model (kOmegaSSTLM). A wall is good with 90 % of its area in its range, fair with half, and poor with less, and a warning says which way it is out: first cells too thin for wall functions, or too tall. A transient run's y+ comes from its mean flow (UMean). It only reads the case. In the web app, a case's own page shows each wall's y+ beside its layers, with Work out y+ to start the job, and its results page shows it at its foot, naming the walls out of range among what to know before comparing it.

### Forces per part

`meshdoctor parts <case> [--time T] [--json]` (a `parts` job through `POST /api/v1/jobs`; `GET /api/v1/parts/{case}` answers it) works out where a solved car's drag and downforce come from, part by part, after the run: a run's force function objects give only the groups of walls set before it solved. It runs OpenFOAM's forces function object on each wall patch with `foamPostProcess`, in a throwaway shadow case of links to the case, at a written time, and gives each wall's drag, its vertical force (downforce or lift, as the case's results read it) and, on a whole model, its side force, each split into the pressure's and the friction's. The model is the walls its run's total force group covers (that forces function object's patches); the others, as the ground, are listed but kept out of its total. A case with no forces function object has every wall in its model but those named like a ground, a road or a tunnel. The model's walls are grouped into parts by name: the case's own grouping (`meshdoctor parts <case> --set-groups groups.json`, or `POST /api/v1/parts/{case}/groups`: each part a name and patterns on the walls' names, such as `model_fw*`, a wall going to the first part that fits it), kept in the workspace, else one guessed from common names (fw or front wing, rear wing, wheel, tyre or rim, floor or diffuser, sidepod, nose, and so on); a wall no part takes is a part of its own, and a new grouping needs no new run. Each part gets its share of the model's drag and vertical force, and its CdA and ClA over q = ½ρU². The model's sum is checked against the run's own total at that time, with a warning beyond 1 %. A transient run's comes from its mean flow: in the shadow, U and p are links to UMean and pMean, and `fvSolution` a copy given a pressure reference, as pMean has no fixed value on any patch; the pressure's forces are then the mean's, and the friction's near it, as they take the eddy viscosity at that time. Its check is against the run's total averaged over the same time, as the averaging weights it, with a warning beyond 5 %. It only reads the case. In the web app, a case's own page shows each part's drag and downforce or lift with its share of the model's as a bar (one pushing the other way reaches left of a zero line), its CdA, ClA and how much of its drag is friction, its walls on opening it, and the check against its run's total as a badge, with Work out forces per part to start the job and Group its walls… to set its parts (each a name and its walls' names or patterns, what each takes shown as you type), taken at once with no new run; its results page shows them at its foot. A half model's forces, CdA and ClA are doubled for the whole car, as its results are; its shares are as they are.

### Pictures of the flow

`meshdoctor pictures <case> [--time T] [--kinds cuts,vortices,spots,times,fastest] [--mean]` (a `pictures` job through `POST /api/v1/jobs`; `GET /api/v1/pictures` lists the sets) has ParaView's `pvbatch` draw a solved case's flow offscreen, with the paraview-post scripts:
- **cuts**: plane cuts coloured by speed, the pressure coefficient Cp or the total pressure coefficient Cp,t, from the case's own `cuts.json` (a case made from the Ahmed body template has one), or three made from the model's size;
- **vortices**: Q-criterion surfaces coloured by x-vorticity, at three levels scaled by the free-stream speed;
- **spots**: wall faces with unphysical pressure (Cp below -5, a numerical error), the worst one close up;
- **times**, only when asked: the first cut's speed at each written time up to the one pictured, at most 50;
- **fastest**, only when asked: the cells that set a transient run's time step, found as the transient plan finds them, drawn with the walls.

It pictures the latest written time unless `--time` names another; with `--mean`, a transient run's mean flow, each cut also showing how much the speed swings about it. The case is only read: ParaView reads it through a folder of links in the workspace, and the set goes in the workspace's `.pictures/<case>/<time>/`, its `pictures.json` listing each picture and what it shows. The one exception is a time of a run Mesh Doctor made that is still split onto its processes: it is joined first (`reconstructPar -time`) into the run's own folder, as its solve would. A case you made is read as it is, split. The scripts' cameras need the flow toward -x with z up: a case in other axes, its flow and up axis as its forces are read, is turned as ParaView reads it, its velocity too, so nothing is written in it, and its set's notes say so; its pictures name places in its own axes, as its cut list does. Each picture is made twice, on white and on a dark background, and each view fits the model with a small margin whatever its size. A computer's first set starts with a self test, a test vortex that must come out red, which catches ParaView drawing nothing offscreen. Before a job starts, the engine checks the free memory (about 0.6 GB a million cells, more for a time read split, a cut over time or a case turned) and disk space.

In the web app, the Pictures screen lists the sets, and Make pictures… starts one: a run or a case, its time, the kinds and the mean flow, with the memory and disk space it needs shown first. A set's page shows its pictures by kind, two across, each opening large with Download, and in the dark theme the ones made on a dark background; a cut over time plays through its times. A solved run's page lists its own sets.

### When a steady run cannot converge: the transient plan

A steady run that plateaus on a physically unsteady flow (a wing-tip vortex, a tyre wake) will not converge however long it runs. The way on is a transient run with time-averaged forces, which costs far more. `meshdoctor transient-plan <case>` says how much before you start one:
- it runs Mesh Doctor's `foamCourantCells` on the steady result (OpenFOAM's `CourantNo` function where that isn't built), which gives each cell's Courant number per second of time step, `0.5 Σ|φ| / V`;
- with `adjustTimeStep`, the largest of these sets the time step: `dt = maxCo / max`;
- for each max Courant number (`--co`, default 1, 5 and 20) it gives the time step, the number of steps for the flow time, and the hours, from the steady run's seconds per iteration and `--outer` PIMPLE iterations per step (default 3);
- the flow time is `--flow-time`, or 8 body lengths of flow from `--length` or a `forceCoeffs` `lRef`; without one, the plan gives hours per 0.1 s of flow;
- it finds the 100 fastest cells (`--top`) and groups them by place, and says how much larger the time step would be without them. A few tiny cells often set the time step for the whole mesh. With `foamCourantCells`, each place also says what may make it fast: its nearest wall and how far from it the cells are, the flow's speed there, and the cells' shape (aspect ratio and non-orthogonality);
- `--sets <folder>` also writes those cells as the cell set `fastestCells`, laid out as the case is (`[processorN/]constant/polyMesh/sets/fastestCells`): copy its folders into the case to see the cells in paraFoam (Include Sets) or to pick them with `topoSet`. A case split on processes gets it for each process, and for its whole mesh too where it has the one it was split from: each cell is found there by its processor's `cellProcAddressing`. Without that, it is for each process only (in paraFoam, a Decomposed Case), and the plan says why.

The case is only read: OpenFOAM runs in a temporary shadow case whose mesh, settings, flux and velocity are links to it. The answer is a versioned JSON document (`tplan` schema). DES and LES need max Co ≤ 1. URANS with enough outer correctors usually runs higher, so the plan shows both.

In the web app, a solved run's page has Plan a transient run: the engine makes the same plan as a job and the page shows it, with the hours on the run's own processes and where the fastest cells are. The job saves their cell set in the workspace, in `.tplans/<case>.sets`. The Cases screen plans a case you made the same way once it has a result: Plan a transient run, under its name.

**The transient run itself:** `meshdoctor solve <name> --steady <run>` makes the new case `<name>` a transient run of a solved steady run: its mesh, settings and latest result with its face flux, solved in time from there, so with no `potentialFoam`. By default it is DDES (`kOmegaSSTDES` with F2 shielding, so the boundary layers stay RANS and the wake's eddies are resolved), with second-order time steps (`backward`), `LUST` for the velocity, PIMPLE with 3 outer correctors and a time step OpenFOAM adjusts to a largest Courant number of 1 (`--co`; DDES takes 2 at most). Its first time step is the plan's, when one was made of the same result. `--model URANS` keeps the steady run's own RAS model and can run at a Courant number up to 20, with its outer correctors relaxed above 1. It runs 8 flow times over the body (8 L/U) unless `--to` gives the time in s, and writes four times a stretch unless `--writes W` asks for more or fewer (up to 200), evenly to its end, keeping every one: the flow at each time, for pictures of it over time; `meshdoctor solve <name> --to S` continues it from its latest written time, and a continuation's `--writes` goes for its later stretches too. On several processes each time stays split on them, but the latest of each stretch, which is joined: ParaView opens them all as a Decomposed Case. It averages its flow from when its forces have settled, so the start-up isn't in the average: its function objects go in `system/functions`, which OpenFOAM reads again when it changes as the run solves, with a `fieldAverage` (`UMean`, `pMean`, `UPrime2Mean` and `pPrime2Mean`: the mean flow and how much it swings) that is off at first. The solve checks the forces before each stretch and every half a minute as it solves, and switches it on once they have settled; each time written from then on holds the average, and a continuation carries it on. The steady run is only read.

In the web app, a solved run's plan has Start a transient run: you give its name, DDES or URANS, the largest Courant number (the dialog shows the plan's time step, steps and hours at it), the time to solve to (8 L/U by default), the times it writes a stretch, each kept, with the disk space they take said first, and the processes. Its page follows it in seconds: its time and time step, its residuals and forces over time, its time step and Courant number (mean and largest) at each time step, and the transient judge over the last half of its time steps, its means from when the forces settled (shaded on the forces chart), and from when the run averages its flow, with the latest time written with the average, and the written times it keeps. Stop and Continue work as for a steady run, with the time in s; Continue asks the times it writes a stretch too.

## 6. Hotspots and the map

`foamResidualHotspots` finds the cells where the solution still changes most:
- either over one iteration (a residual map);
- or between two written times (`ab mode`), which catches a slow oscillation's shape.

The A/B test reports what share of the top hotspot cells lies near the defect clusters, for each mesh. If hotspots sit on defects in the original and move away after the repair, the bad cells were what held the run back.

`meshdoctor map <name> --hot "Label=<case>"` draws, on side and top views of the model:
- the defect clusters before and after repair;
- the top hotspot cells of each layer.

The ground plane is found from the geometry and left out of the drawing. Its normal is taken as "up".

## 7. The dashboard

`meshdoctor serve` shows four pages. See the [dashboard tour](dashboard.md).
- `/meshdoctor`: start repairs and A/B tests, view highlighted cells and results;
- `/meshmap`: the map;
- `/run`: a steady run as it happens (residuals, forces and the live judge);
- `/`: a transient run as it happens (forces, averaging window, time step), and the transient judge's three answers for it, refreshed once a minute.

Starting a job from the page runs the same commands as the command line, and so does starting one from the web app.
