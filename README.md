# Mesh Doctor

Race-car aero in OpenFOAM, from mesh to downforce. Mesh Doctor makes a case from a template or takes yours, repairs its mesh's bad cells, solves it, and gives its downforce, drag and balance with how sure each is, then compares two designs:

1. **Make a case** from a template at the mesh size you pick (the Ahmed body, a test shape of car aero, or a wheel with a front wing on a moving ground), or bring your own OpenFOAM case.
2. **Check and repair its mesh**: it finds the cells OpenFOAM's own checks call bad, shows where they are, and corrects them **inside the mesh**: mesh points are moved, and faces that point moves cannot fix are collapsed. Your CAD and meshing settings are never touched. An A/B solver test runs the case on the original and the repaired mesh to show whether the repair helped.
3. **Solve it**, steady or as a transient DDES run, on the cores you give it; a convergence judge reads its residuals and forces and says when they have settled.
4. **Read its numbers**: its downforce, drag, their ratio and the balance between the axles, each with how sure it is; whether its box is big enough, its wall layers and y+, the forces on each part, and pictures of its flow (ParaView).
5. **Compare** two designs, or two meshes of one: each difference, whether it is bigger than the noise, and how they are meshed.

Your own case is never modified: every job works on a copy, or reads it through links. A local dashboard shows all of it, and so does the [web app](https://mesh-doctor.vercel.app), which is only the screens: the work stays on your PC.

For **OpenFOAM 14 (openfoam.org)** on Linux, Windows through WSL, Docker, or a Slurm cluster.

- [How it works](docs/how-it-works.md): each step from a case to a comparison, the command behind it, and which steps need simulation results
- [Glossary](docs/glossary.md): the words a newcomer meets first (checkMesh's measures, residuals, the judge's verdicts, the Courant number), in plain words
- [Dashboard tour](docs/dashboard.md)
- [Safety model](docs/safety.md): what protects your cases and your machine
- [Limits](docs/limits.md): what it does not do, and the experimental tools
- [Architecture](docs/architecture.md): layers, versioned results, the API and jobs, and the path to a website
- [AI agents](AGENTS.md): which skill guide to read for each task (works with any AI coding tool)
- [Worked example](examples/ahmed-body/README.md): the Ahmed body from STL to wind-tunnel comparison; copy it for your own case ([templates](docs/templates.md))
- [Gallery](docs/gallery.md): the pictures and charts the scripts make
- [Accuracy check](docs/validation.md): three meshes and two slant angles against the wind tunnel, and where steady RANS goes wrong
- [Troubleshooting](docs/troubleshooting.md): error messages and their fixes · [Changelog](CHANGELOG.md)
- [Claude Code plugin](docs/claude.md): CFD skills for Claude (OpenFOAM, SimScale, ParaView, cloud solves), installed with `/plugin marketplace add Cfd-mesh-doctor/mesh-doctor`; then type `/testrun`

## Quickstart

You need OpenFOAM 14 from openfoam.org and Python 3.8 or newer. numpy is needed only for the repair map. Pick your platform:

### One command (Windows or Ubuntu 22.04)

From a clone of this repository:

```powershell
powershell -ExecutionPolicy Bypass -File tools\setup_windows.ps1     # Windows: WSL + Ubuntu, then everything below
```
```bash
bash tools/setup_linux.sh                                          # Ubuntu 22.04 or inside WSL
```

They install only what is missing (OpenFOAM 14, numpy/matplotlib/PIL, ParaView, then `./Allwmake`), make OpenFOAM
and the `meshdoctor` command (a link in `~/.local/bin`) work in new terminals, and finish with
`tools/toolkit_check.py`. Add `-DryRun` / `--dry-run` to see the steps first, `-NoParaView` / `--no-paraview` to
skip ParaView. The first WSL install needs an administrator PowerShell and a restart; run the script again
afterwards. The steps by hand:

### Windows (WSL)
1. Install Ubuntu 22.04 from the Microsoft Store (or `wsl --install -d Ubuntu-22.04`), then follow **Linux** below inside the Ubuntu window.
2. Start the dashboard inside WSL: `meshdoctor serve`.
3. Open `http://localhost:8765` in your Windows browser. WSL forwards the port to Windows' own localhost only, not to the network.

Keep cases inside the WSL file system (`~/...`), not under `/mnt/c`: OpenFOAM is many times slower on Windows drives.

### Linux (Ubuntu 22.04, or WSL)

```bash
# OpenFOAM 14 (skip if you have it)
sudo sh -c "wget -qO /etc/apt/trusted.gpg.d/openfoam.asc https://dl.openfoam.org/gpg.key"
echo "deb http://dl.openfoam.org/ubuntu jammy main" | sudo tee /etc/apt/sources.list.d/openfoam.list
sudo apt update && sudo apt install openfoam14 python3-numpy

# Mesh Doctor
git clone https://github.com/Cfd-mesh-doctor/mesh-doctor mesh-doctor && cd mesh-doctor
. /opt/openfoam14/etc/bashrc
./Allwmake                    # builds foamMeshDoctor and foamResidualHotspots
bin/meshdoctor check          # says "ready", or lists what is missing
```

To type just `meshdoctor`, add the clone's `bin/` folder to your PATH (or link `bin/meshdoctor` into `~/.local/bin`, as the setup scripts do). With pip instead: `pip install ".[map]"` in a virtual environment (or `pipx install .`) gives the same command; `./Allwmake` is still needed for the OpenFOAM utilities.

### Docker (OpenFOAM included)

```bash
docker build -t meshdoctor .
docker run --rm -p 127.0.0.1:8765:8765 -v /path/to/cases:/cases:ro -v meshdoctor-work:/work meshdoctor
```

Then open `http://localhost:8765`. Cases are mounted read-only; results go to the `meshdoctor-work` volume. Always publish the port as `127.0.0.1:8765:8765`. Plain `8765:8765` would put the dashboard on your network. Any other command runs as `docker run ... meshdoctor <command>`.

### University cluster (Apptainer + Slurm, single node)
1. Build `meshdoctor.sif` from `cluster/meshdoctor.def` (needs root or `--fakeroot`, so usually on your own Linux machine), and copy it to the cluster.
2. Submit a job. Heavy work goes through the scheduler, never on the login node:

   ```bash
   export MESHDOCTOR_WORKSPACE=$HOME/meshdoctor-work      # outside every case
   sbatch cluster/slurm/repair.sbatch <source case> <run name>
   sbatch cluster/slurm/abtest.sbatch <source case> <run name>
   ```

   The image is taken from `$MESHDOCTOR_IMAGE`, else `~/meshdoctor.sif`. Adjust `--mem`, `--time` and your cluster's partition/account lines at the top of each file.
3. To see the dashboard for a cluster run, start `meshdoctor serve` there and reach it through an SSH tunnel (see **Running it**).

For an install shared by several users, `./Allwmake -site` puts the utilities in OpenFOAM's site folder.

## First run: the motorBike tutorial

This uses OpenFOAM's own motorBike case, so you can try everything before using your own cases (about 15–20 minutes on 4 cores, 1–2 GB of memory).

```bash
. /opt/openfoam14/etc/bashrc
mkdir -p $FOAM_RUN && cd $FOAM_RUN
cp -r $FOAM_TUTORIALS/incompressibleFluid/motorBikeSteady motorBike
cp $FOAM_TUTORIALS/resources/geometry/motorBike.obj.gz motorBike/constant/geometry/
(cd motorBike && surfaceFeatures && blockMesh && snappyHexMesh) > mesh.log

meshdoctor full motorBike mb                   # copy, checkMesh, repair, checkMesh
meshdoctor ab motorBike mb --iters 200 --np 4  # solve original vs repaired mesh
meshdoctor map mb --hot "Original=$FOAM_RUN/meshdoctor/mb_ab/base" --hot "Repaired=$FOAM_RUN/meshdoctor/mb_ab/fixed"
meshdoctor serve                               # http://localhost:8765/meshdoctor
```

- `full` prints its verdict: which checkMesh numbers improved, and any that got worse (there should be none). For this mesh, typically every skewed and low-weight face is gone, with no check worse. The full record is in `$FOAM_RUN/meshdoctor/mb/meshDoctor/result.json`.
- `ab` runs both solves on copies and compares residuals, forces and where the residuals are highest. `--iters 200` is enough to see a difference; use more for a converged answer.
- `map` draws where the mesh was repaired on top of where the flow will not settle.
- With OpenFOAM loaded, the default source folder is `$FOAM_RUN` and the workspace is `$FOAM_RUN/meshdoctor`; `meshdoctor config` shows the ones in use.
- A command's `<case>` is a case folder, or the name of a case in the source folder, so `meshdoctor full motorBike mb` works from any folder.

## Running it

```bash
meshdoctor help                       # every command; <command> --help for its options
meshdoctor new <template> <name>      # a new case from a template, meshed (meshdoctor new lists them)
meshdoctor new wheel-wing low --clearance 35  # with a template's settings: here the wing 35 mm off the ground
meshdoctor solve <case> [--to N]      # solve a case made here to iteration N, or continue it there
meshdoctor solve <case> <name>        # solve a copy of a case you made, as the new case <name>
meshdoctor solve <name> --steady <run> # a transient run (DDES) of a solved steady run, to a time in s
meshdoctor full <case> <name>         # repair a copy of <case> as <workspace>/<name>
meshdoctor ab <case> <name>           # A/B solver test: original vs repaired mesh
meshdoctor judge <case>               # is this run converged? (steady or transient)
meshdoctor results <case>             # its forces, coefficients and residuals, over the judge's window
meshdoctor compare <a> <b>            # two runs' forces: is each difference real or inside the noise?
meshdoctor study <name> --template T --vary S --values A,B,C  # a sweep: a case for each value of one setting, solved in turn
meshdoctor axles <case>               # where its axles are (--front X --wheelbase W): its aero balance
meshdoctor domain <case>              # is the box big enough? blockage, room around the model, ground, wheels
meshdoctor walls <case>               # the wall layers snappyHexMesh added, and each wall's y+ before a run
meshdoctor yplus <case>               # each wall's y+ after a run, against the range its treatment needs
meshdoctor parts <case>               # forces per part: where its drag and downforce come from, by wall
meshdoctor transient-plan <case>      # a steady run won't settle: time step and hours of a transient run
meshdoctor pictures <case>            # pictures of a solved case's flow, drawn by ParaView
meshdoctor schema <kind> <file>       # check a result file against its versioned schema
meshdoctor jobs [list|show|cancel]    # jobs started from the dashboard or the API
meshdoctor report <name> [--html]     # one portable file: repair, map and A/B, paths removed
meshdoctor report --viewer            # the viewer alone, one file: opens report files anywhere
meshdoctor serve [--case <case>]      # dashboard; --case picks the live run to watch
meshdoctor pair [--new] [--open]      # pair the web app with this engine; --new replaces the key
```

Without the `bin/` launcher or pip, `python3 -m meshdoctor <command>` from the clone does the same.

**Verify your install:** `meshdoctor solve <name> --template <template>` makes a case from a template, then solves it, in one go. `meshdoctor solve verify-install --template ahmed-body --size coarse --to 2000 --np 6` solves the coarse Ahmed body as the accuracy check did, in about 15 minutes; its drag should be within 2 % of the check's (see [Accuracy check](docs/validation.md#verify-your-install)). The web app's Verify install does the same.

**Sharing a result:** `meshdoctor report <name>` writes one file with the repair, its map and its A/B test, with this machine's paths removed. Open it at `http://localhost:8765/report`, or send the `--html` version, which opens anywhere with a double-click and never goes online. `--viewer` writes the empty viewer as one file, for a shared folder or a static web host. It still holds the case's geometry and patch names, so share it like the case itself.

The dashboard's data is also a versioned JSON API under `/api/v1`, described at `http://localhost:8765/api/v1/openapi.json` (see [Architecture](docs/architecture.md#api-v1)). Starting a job through it needs the launch token from a dashboard page, or the web app's pairing key.

**The web app:** the same engine also works from the Mesh Doctor web app, a static site at `https://mesh-doctor.vercel.app` (source in [`app/`](app/)). It runs in your browser and talks straight to the engine on this computer, so your cases and results never go to the site. From it you repair meshes and test the repairs (A/B tests), make and solve cases, sweep one of a template's settings over several values (a study), plan and start transient runs and make pictures of a solved case's flow, each followed as a job, and read the reports, each case's results, a study's curves and comparisons of two runs. Start the engine with `meshdoctor serve` and leave its window open, then, from a second window, run `meshdoctor pair --open` once for each browser: it opens the pairing link, which holds the key, so treat it like a password. Chrome and Edge ask once to let the site reach apps on your device; Safari doesn't allow it. How it is kept safe: [Safety](docs/safety.md#the-dashboard-answers-only-you).

**On another machine** (a cluster node, a lab PC): the dashboard listens on 127.0.0.1 only. Reach it through an SSH tunnel, never a public address:

```bash
ssh -L 8765:localhost:8765 <you>@<host>
```

Then open `http://localhost:8765` on your own computer.

**Memory:** a repair needs about 1.5 KB per cell, a solve about 1.35 KB per cell and a new case's mesh about 2.2 KB per cell, plus 0.5 GB. Mesh Doctor refuses a job that would not fit in free memory; `meshdoctor check` shows how many cells fit now. Only one big job runs at a time.

**Disk:** a solve first checks that the new case it makes (a copy of your case, a transient run or a template's mesh) and what it writes as it goes fit on the disk, with 1 GB to spare. On several processes a solve of a template's case writes about 3.3 times the size of its mesh: its split, the two written times it keeps and its latest time joined. Inside WSL, the Windows drive that holds Linux's own disk counts too.

## Configuration
Settings come from environment variables, else `~/.config/meshdoctor/config.ini`, else defaults. `meshdoctor config` prints the values in use and where each came from.

```ini
[paths]
# where the dashboard looks for source cases (default $FOAM_RUN, else ~/OpenFOAM/run)
cases = ~/cases
# where every copy and result goes (default <cases>/meshdoctor); keep it outside every case
workspace = ~/meshdoctor-work
# the case shown on the live transient page
# live_case = ~/cases/myRun
# only if the case does not say: flow from 0/U, up from forceCoeffs liftDir or the forces
# flow_axis = -x
# up_axis = z
# the most memory a job may use, in MB
# ram_limit_mb = 16000

[app]
# web app addresses that may use this engine once paired, separated by spaces
# (default https://mesh-doctor.vercel.app); add your own build's address here
# app_origins = https://mesh-doctor.vercel.app http://localhost:5173
```

Comments go on their own lines. Each setting has an environment variable that wins over the file: `MESHDOCTOR_CASES`, `MESHDOCTOR_WORKSPACE`, `MESHDOCTOR_FOAM_BASHRC` (the OpenFOAM bashrc, found automatically when OpenFOAM is loaded), `MESHDOCTOR_LIVE_CASE`, `MESHDOCTOR_FLOW_AXIS`, `MESHDOCTOR_UP_AXIS`, `MESHDOCTOR_RAM_LIMIT_MB` and `MESHDOCTOR_APP_ORIGINS`. `MESHDOCTOR_CONFIG` points to another config file, and `MESHDOCTOR_KEY_FILE` to another pairing key file (default `~/.config/meshdoctor/app.key`).

Force groups, flow direction and the up axis are read from each case (the `forces` or `forceCoeffs` function objects and `0/U`), so most cases need no settings.

## Contributing: the data guard
This repository must never contain simulation data, CAD, spreadsheets, personal paths or team names. After cloning, turn on the guard hooks once:

```bash
git config core.hooksPath .githooks
```

- `pre-commit` checks every staged file, and `pre-push` checks the whole history.
- `python3 tools/data_guard.py --tree` checks at any time.
- Private words to block (team or project names) go in `.data-guard-private.txt`, which is git-ignored and never committed.
- Tests: `python3 -m unittest discover -s tests`, `python3 tests/security_check.py --start`, and with OpenFOAM loaded `tests/integration_motorbike.sh`. A new test module takes `setUpModule` and `tearDownModule` from `tests/leakcheck.py`, so a file it leaves open fails it.

## Licence
Copyright (C) 2026 The Mesh Doctor authors (see `AUTHORS`).

GPL-3.0-or-later (see `LICENSE`), because the C++ utilities link against OpenFOAM, which is GPL-3. OpenFOAM is a registered trademark of OpenCFD Ltd; this project is not affiliated with or endorsed by OpenCFD or the OpenFOAM Foundation.
