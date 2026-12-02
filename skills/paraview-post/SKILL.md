---
name: paraview-post
description: Make CFD pictures and charts from OpenFOAM results with ParaView (pvbatch, offscreen, in WSL/Linux) - plane cuts coloured by U/Cp/Cp,t, Q-criterion vortex iso-surfaces, unphysical pressure spot finding, contact sheets, and residual/force convergence charts. Use when the user wants flow pictures, vortex views, cut planes, or convergence plots of an OpenFOAM case.
---

# ParaView post-processing (offscreen)

Scripts are in `scripts/` next to this file. All are read-only on the case. Axes convention: x forward (flow goes
toward -x), z up, model on a ground at z = 0. A case in other axes is turned into these as the scripts read it,
with `--axes` (below), rather than by editing their cameras.

For a solved case, `meshdoctor pictures <case>` (the mesh-doctor skill) runs these scripts for you as one job: the
cuts, vortices and pressure spots of a written time, or of a transient run's mean flow, read through a folder of
links so a case you made is never written to, with the memory checked first and a list of what each picture shows.
Use the scripts by hand for what it doesn't make: other cuts and views, charts, contact sheets.

## Cases in other axes

Give each ParaView script `--axes FLOW,UP`, the case's own: the way its flow goes and the way up, each a signed axis.
A model drawn Y-up in CAD with its nose toward -z is `--axes +z,+y`; the default, `-x,+z`, turns nothing. The script
turns what it reads (`scripts/turn.py`: a Transform after each reader that turns the points and every vector, U and
UMean, cells' and points' alike), so the case is drawn as if it had been made with the flow toward -x and z up, and
nothing is written in it. It is a rotation, never a mirror: the car's left stays its left. A cut list (`cuts.json`)
names its planes, places and boxes in the case's own axes, and the pictures name places in them too: the auto cuts'
titles and list, a pressure spot, the forces `pressure_spots.py` prints, the places of `fastest_cells.py`. The vortices
are then coloured by the streamwise vorticity, named so. Each script checks the turn against the walls' bounds and
stops if ParaView turned another way. A turned read holds the points and the velocity twice: about 0.04 KB a cell more
memory. `meshdoctor pictures` passes `--axes` itself, from the case's flow (0/U) and up axis (the `up_axis` setting,
else a forceCoeffs `liftDir`, else the cross-flow axis with the larger force), as its forces are read, and the set's
notes say so.

To turn a copy instead, for other tools, keep only `constant/`, `system/` and the time to render (tested on OpenFOAM
14):

```bash
cp -r case/constant case/system case_tk/ && cp -r case/<time> case_tk/ && cd case_tk
foamDictionary system/controlDict -entry startFrom -set latestTime   # transformPoints works on the start time
transformPoints -rotateFields "Rx=90"          # y up -> z up      (mesh points and the vector fields of <time>)
transformPoints -rotateFields "Rz=180"         # flow toward +x -> toward -x
transformPoints "translate=(0 0 0.123)"        # ground to z = 0 (minus the ground height after rotating)
```

Without `-rotateFields` only the mesh turns and `U` points the wrong way. `postProcessing/` force files are not
rotated: chart those from the original case with `plot_convergence.py --drag/--down` instead. Check with
`checkMesh` (bounding box) before rendering.

## Setup

- Ubuntu 22.04 apt: `paraview`, `python3-paraview` (5.10). Run scripts with
  `PYTHONPATH=/usr/lib/python3/dist-packages pvbatch --force-offscreen-rendering script.py ...`
  (pvbatch can't find its own modules without that PYTHONPATH). On WSL, offscreen rendering works through WSLg.
- Create an empty `case.foam` file in the case folder for the reader.
- Never open the ParaView GUI unless the user asks: it pops up a window on their screen.

## Scripts

| Script | Does |
|---|---|
| `cut_views.py CASE.foam decomposed\|reconstructed OUTDIR CUTS.json "note {it}" --walls a,b [--uinf 15] [--mean] [--dark]` | plane cuts from a JSON list (`cuts_example.json`), or `auto` for three made from the walls' bounds (written to OUTDIR/cuts.json), coloured by U, Cp, Cp,t; the model cut away on the camera side |
| `vortex_views.py CASE.foam OUTDIR "3000,10000,30000" --walls a,b [--zoom PATCH] [--note ...] [--mean] [--dark]` | Q-criterion iso-surfaces coloured by x-vorticity, each view fitted to the model and its near wake (0.4 of its length behind it) with a margin of 3 % of its size, whatever its size, the flat views clear of the title and the colour bar; `--selftest OUTDIR` checks the pipeline: the test vortex must come out red, its verdict in OUTDIR/selftest.json (exit 3 when it didn't pass) |
| `pressure_spots.py CASE.foam kind OUTDIR PREFIX --walls a,b [--uinf] [--rho] [--note ...] [--mean] [--dark]` | finds wall faces with Cp < -5, clusters them, prints each spot's extra force, renders the worst |
| `fastest_cells.py CASE.foam decomposed\|reconstructed OUTDIR CELLS_DIR --walls a,b [--places places.json] [--note ...] [--dark]` | the cells that set the time step (the cell set `fastestCells` that a transient plan writes, as `foamToVTK -cellSet fastestCells` writes it alone: the `*.vtk` files in CELLS_DIR) drawn red with the walls from the side, above and the front, each with a dot at its centre that keeps its size on the screen; and each place in places.json close up, with the walls' surface mesh |
| `plot_convergence.py CASE OUTDIR PREFIX "subtitle" [--total FO] [--parts FO:Label,...] [--drag -x --down -z] [--uinf] [--rho] [--window N] [--dark]` | residual, total-force and per-part force charts + summary CSV and Markdown tables (python3 + matplotlib, no ParaView) |
| `make_contact.py OUTDIR PREFIX sheet.png` | one contact sheet of many renders, for a quick look |

`--mean` (the three ParaView scripts) reads a transient run's mean flow, UMean and pMean (written by its fieldAverage once the averaging is on), in place of U and p; the pictures say so.

`--axes FLOW,UP` (the four ParaView scripts): a case in other axes, turned as it is read (above).

`--dark` (the four ParaView scripts and `plot_convergence.py`) saves each picture twice: as it is, on white with dark
ink, and as `NAME.dark.png` on a dark grey background with light ink (the title and the colour bars; a chart's text,
grid and axes), for a page in a dark theme. Only the background and the ink change, so the colours read the same in
both: a chart's lines keep theirs, each 3:1 or more on the dark grey, and its text is 4.5:1 or more on either.

Wall patch names come from `constant/polyMesh/boundary`. Pick Q levels by trying a few: on a 15 m/s car, 3,000
showed the whole vortex system, 10,000 the main vortices, 30,000 only the strongest cores; 1,000 was clutter.

## Memory and time (31M-cell case, 8 cores)

Reading the volume with cell-to-point peaked ~18 GB; a full picture set ~3.5 min. The Q gradient is single-threaded
(~3 min). A 12M case: ~7 GB. Read the reconstructed case with `Decomposepolyhedra=0` to save memory, unless cuts show
white holes (then 1).

## Traps (each one broke a run)

- A decomposed internal mesh comes with cell data only: add `CellDatatoPointData` before calculators, contours,
  streamlines.
- `ColorBy(rep, None)` throws on a mesh without arrays; set `rep.ColorArrayName = ['POINTS', '']`.
- `ColorBy` resets the colour range to the data range (one bad face at Cp -77 ruins it): re-apply fixed ranges after.
- The first `Render()` refits the camera: call `_DisableFirstRenderCameraReset()` and render once during setup.
- Probe planes (`ResampleWithDataset`): clip on `vtkValidPointMask > 0.5`, or points inside solids show 0 m/s.
- The reader's `MeshRegions` list is empty until `UpdatePipelineInformation()`; regions are `internalMesh` and
  `patch/<name>`.
- 5.10 draws a background behind text only with the text's `ShowBorder = 'Always'` and an RGBA `BackgroundColor`
  (fastest_cells does); none behind colour bars: keep bands of the frame clear instead (cut_views does).
- ParaView's own OpenFOAM reader can't read a cell set. `foamToVTK -cellSet NAME -fields '()' -excludePatches
  '(".*")' -polyhedra polyhedra -noPointValues` writes the set's cells alone (with `-parallel` on a split case, one
  file per processor; with its patches, OpenFOAM 14 stops on a floating-point error there), which the legacy VTK
  reader reads, polyhedra and all. Run it from a folder without a space in its path (OpenFOAM refuses the cwd).
- Surface LIC: load the plugin by path (`LoadPlugin('/usr/lib/x86_64-linux-gnu/paraview-5.10/plugins/SurfaceLIC/SurfaceLIC.so', remote=False, ns=globals())`).
- Case `0/` files using `#includeEtc` read as empty fields in 5.10; solver-written times are fine.
- A background job piped through `| cut` block-buffers its log: watch `ps -C pvbatch` (RSS, %CPU) instead.
- Q extremes are junk from bad polyhedra; never quote max/min Q, only the levels you drew.

## Formulas (incompressible, kinematic p)

Cp = p / (0.5 U^2); Cp,t = (p + 0.5|U|^2) / (0.5 U^2); Q = 0.5(|Omega|^2 - |S|^2); on a Q = q surface |omega| >= 2 sqrt(q).
Free-stream Cp,t slightly above 1 means the inlet pressure sits a little above the outlet's 0: normal.
