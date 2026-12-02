# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""Jobs: the only place that starts long-running work (docs/architecture.md, "Jobs").

A job is a file <workspace>/.jobs/<id>.json (schemas/job.schema.json):

    {"schemaVersion": "1.0", "id": "20261111-213000-repair-mb-3fa2", "kind": "repair",
     "params": {...}, "name": "mb", "state": "running", "runner": "local",
     "created": "...", "started": "...", "finished": null, "pid": 4242, "exitCode": null,
     "log": "mb.log", "result": "mb/meshDoctor/result.json", "error": null}

States: queued -> running -> done | failed | cancelled.  Paths in a job file are
relative to the workspace, so a job means the same thing on another worker.

The LocalRunner starts `jobrun.py`, a small wrapper that runs the command in its
own process group, writes the log, and records the end state and exit code.
Admission rules live here so every client gets them: one big job at a time
(running jobs, solves and studies run in a terminal, whose status files name their
processes, plus OpenFOAM processes started outside Mesh Doctor), the RAM guard, and the disk
guard for each job that writes a case of its own: a repair's copy, an A/B test's
runs and their extension, a new case, a solve, and a study's cases.
Progress is read from each tool's own status file when a job is read.

    python3 -m meshdoctor jobs [list | show <id> | cancel <id>]
"""
import calendar, json, os, re, secrets, signal, stat, subprocess, sys, time

import config
import diskguard
import prog
import ramguard
import schema

PKG = os.path.dirname(os.path.abspath(__file__))
WRAPPER = os.path.join(PKG, "jobrun.py")
SOLVERS = ("foamRun", "snappyHexMesh", "foamMeshDoctor")
ACTIVE = ("queued", "running")
# In a new case a case job makes (templates.py): its template, its size, and how far the making is.
CASE_MARKER = ".meshdoctor-case.json"
# In a case a solve job solves (solve.py): the run's state, iteration and the stretches solved so far.
SOLVE_STATUS = ".meshdoctor-solve.json"
# The studies' folder in the workspace (study.py): one per study, with its own file, its plan, each case's state and
# where it is.
STUDIES = ".studies"
STUDY_FILE = STUDIES + "/{name}/study.json"
# In a written time a picture job is joining from a run's processes (pictures.join): not joined until it has gone, so a
# join cut short isn't taken for one that is whole (pictures.times, solve.times).
JOINING = ".meshdoctor-joining"
ID = re.compile(r"^[0-9]{8}-[0-9]{6}-[a-z]+-[A-Za-z0-9_.-]{1,80}-[0-9a-f]{4}$")
PICTURE_SET = re.compile(r"^[0-9][0-9.eE+-]{0,39}(_mean)?$")     # pictures.SET: a set's folder, the time it pictures
SAFE = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$")      # md_api.SAFE: a case's folder name
START_GRACE = 60          # seconds a queued job may wait for its wrapper before it counts as lost
SPAWN_TIMEOUT = 30        # seconds the wrapper has to say its pid (jobrun.detach)


class Refused(Exception):
    """A job that may not start now.  code is one of api_v1.STATUS."""
    def __init__(self, code, message):
        super().__init__(message)
        self.code, self.message = code, message


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def workspace():
    return config.settings()["workspace"]


def jobs_dir(ws=None):
    return os.path.join(ws or workspace(), ".jobs")


def path_of(job_id, ws=None):
    if not ID.match(job_id):
        raise ValueError("bad job id")
    return os.path.join(jobs_dir(ws), job_id + ".json")


def save(path, job):
    """Write a job file atomically (readers never see half a file)."""
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(schema.stamp(job, "job"), f, indent=1)
    os.replace(tmp, path)


def load(path):
    return schema.read(path, "job")


def update(path, **fields):
    job = load(path)
    job.update(fields)
    save(path, job)
    return job


# --------------------------------------------------------------------------
# processes on this machine

def procs():
    """[(pid, command name, full command line)] of this machine's processes, from /proc."""
    out = []
    try:
        pids = [d for d in os.listdir("/proc") if d.isdigit()]
    except OSError:
        return out
    for pid in pids:
        try:
            with open(f"/proc/{pid}/comm", encoding="utf-8", errors="replace") as f:
                comm = f.read().strip()
            with open(f"/proc/{pid}/cmdline", "rb") as f:
                cmd = f.read().replace(b"\0", b" ").decode("utf-8", "replace").strip()
        except OSError:
            continue           # the process ended while we looked
        out.append((int(pid), comm, cmd))
    return out


def solver_running():
    """True while an OpenFOAM solver, mesher or repair runs on this machine."""
    if not os.path.isdir("/proc"):
        return True            # can't tell: refuse rather than overload the machine
    return any(comm in SOLVERS or any(x in cmd.split()[:3] for x in SOLVERS) for _, comm, cmd in procs())


def _wrapper_alive(pid, job_id):
    """Is pid still this job's wrapper (and not a reused pid)?"""
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as f:
            cmd = f.read().decode("utf-8", "replace")
    except (OSError, TypeError):
        return False
    return "jobrun.py" in cmd and job_id in cmd


def started(pid):
    """When process `pid` started, in clock ticks after the machine booted (/proc/<pid>/stat), or None."""
    try:
        with open(f"/proc/{pid}/stat", "rb") as f:
            stat = f.read().decode("ascii", "replace")
        return int(stat[stat.rindex(")") + 2:].split()[19])      # the fields after "(comm)" from the 3rd: the 22nd
    except (OSError, TypeError, ValueError, IndexError):
        return None


def solve_alive(name, doc, command="solve"):
    """Is the process that a run's status file `doc` names still solving case `name`?  solve.py writes its own pid
    and start time into the file.  The process must still run, with a command line that names a solve (meshdoctor
    solve, or a job's solve.py) and the case, and have started when the file says, so that a pid used again by another
    process isn't taken for it.  A solve run in a terminal has no job: this is how the engine knows it runs.  With
    `command` "study", the same for a study's file (study.py) and the study `name`."""
    pid = doc.get("pid") if isinstance(doc, dict) else None
    if type(pid) is not int or pid <= 0:
        return False
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as f:
            args = f.read().decode("utf-8", "replace").split("\0")
    except OSError:
        return False
    if name not in args or not any(a == command or os.path.basename(a) == command + ".py" for a in args):
        return False
    return doc.get("pidStart") is None or started(pid) == doc.get("pidStart")


def solving_outside():
    """A case solving outside a job (meshdoctor solve, in a terminal): the first in the cases folder whose status
    file says running and names its live solve (solve_alive), or None."""
    root = config.settings()["cases"]
    try:
        names = sorted(n for n in os.listdir(root) if SAFE.match(n))
    except OSError:
        return None
    for name in names:
        try:
            with open(os.path.join(root, name, SOLVE_STATUS), encoding="utf-8") as f:
                doc = json.load(f)
        except (OSError, ValueError):
            continue
        if isinstance(doc, dict) and doc.get("state") == "running" and solve_alive(name, doc):
            return name
    return None


def studying_outside(ws=None):
    """A study running outside a job (meshdoctor study, in a terminal): the first in the workspace whose file says
    running and names its live process (solve_alive), or None.  It holds the one big job's place between its cases
    too, when no solve runs."""
    try:
        names = sorted(n for n in os.listdir(os.path.join(ws or workspace(), STUDIES)) if SAFE.match(n))
    except OSError:
        return None
    for name in names:
        try:
            with open(os.path.join(ws or workspace(), STUDY_FILE.format(name=name)), encoding="utf-8") as f:
                doc = json.load(f)
        except (OSError, ValueError):
            continue
        if isinstance(doc, dict) and doc.get("state") == "running" and solve_alive(name, doc, "study"):
            return name
    return None


# --------------------------------------------------------------------------
# reading jobs

# kind -> (status file relative to the workspace, or in the cases folder, [(step prefix, fraction)]); {set} is a
# picture job's set: its time, with _mean for a mean flow's
PROGRESS = {
    "repair": ("{name}/meshDoctor/status.json", [
        ("fingerprinting", 0.03), ("checkMesh (before)", 0.08), ("inspect", 0.15),
        ("correcting", 0.25), ("checkMesh (after)", 0.75), ("collapsing", 0.8),
        ("grouping", 0.9), ("done", 1.0)]),
    "abtest": ("{name}_ab/ab_status.json", [
        ("copying base", 0.02), ("solving base", 0.05), ("copying fixed", 0.45), ("solving fixed", 0.5),
        ("hotspots", 0.92), ("done", 1.0)]),
    "abextend": ("{name}_ab/ab_status.json", [("extending", 0.1), ("hotspots", 0.92), ("done", 1.0)]),
    # templates.py's marker in the new case: Allmesh's steps, each where it started in a real run (the coarse Ahmed
    # body, 57 s on one core: snappyHexMesh refined until 25 %, snapped until 59 % and added layers until 91 %)
    "case": ("{cases}/{name}/" + CASE_MARKER, [
        ("copying", 0.01), ("geometry", 0.02), ("surfaceFeatures", 0.03), ("blockMesh", 0.04),
        ("snappyHexMesh: refining", 0.05), ("snappyHexMesh: snapping", 0.25), ("snappyHexMesh: adding layers", 0.6),
        ("checkMesh", 0.9), ("done", 1.0)]),
    # solve.py's status file in the case; while solving, its own fraction follows the iterations
    "solve": ("{cases}/{name}/" + SOLVE_STATUS, [
        ("copying", 0.0), ("meshing", 0.0), ("decomposing", 0.01), ("potentialFoam", 0.03), ("solving", 0.05),
        ("reconstructing", 0.97), ("done", 1.0)]),
    # pictures.py's status file beside the set it makes (pictures.STATUS): its own fraction, from how long each of its
    # steps took on the coarse Ahmed body (pictures.COST), so only "done" is a step here
    "pictures": (".pictures/{name}/{set}.status.json", [("done", 1.0)]),
    # study.py's own file: its fraction from its cases, each its solve's (the one solving now: its own fraction)
    "study": (STUDY_FILE, [("done", 1.0)]),
}


def progress(job, ws):
    """{"step", "fraction", "updated"} from the tool's own status file, a plain file never read through a link, or
    None.  A queued job has none yet: a status file then is an earlier job's (a solve's last stretch, say)."""
    rel, steps = PROGRESS.get(job.get("kind"), (None, []))
    if not rel or job.get("state") == "queued":
        return None
    params = job.get("params") if isinstance(job.get("params"), dict) else {}
    at = str(params.get("time", "")) + ("_mean" if params.get("mean") is True else "")     # a picture job's set
    if "{set}" in rel and not PICTURE_SET.match(at):
        return None
    try:
        fd = os.open(os.path.join(ws, rel.format(name=job["name"], cases=config.settings()["cases"], set=at)),
                     os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    except (OSError, KeyError):
        return None
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_mtime < _epoch(job.get("created")) - 1:
            return None        # not a plain file, or an older run's status file
        with os.fdopen(fd, encoding="utf-8") as f:
            fd = -1            # f closes it
            st = json.load(f)
    except (OSError, ValueError):
        return None
    finally:
        if fd >= 0:
            os.close(fd)
    if not isinstance(st, dict):
        return None
    step = str(st.get("step", ""))
    frac = st.get("fraction")               # a tool that knows its own fraction (a solve: its iterations)
    if not isinstance(frac, (int, float)) or isinstance(frac, bool):
        frac = next((x for p, x in steps if step.startswith(p)), None)
    return {"step": step, "fraction": frac, "updated": st.get("time")}


def _epoch(stamp):
    try:
        return calendar.timegm(time.strptime(stamp, "%Y-%m-%dT%H:%M:%SZ"))
    except (TypeError, ValueError):
        return 0


def refresh(path, ws=None):
    """A job as it stands now: a running job whose wrapper is gone is marked
    failed (machine restarted, or the process was killed), and progress is added."""
    ws = ws or workspace()
    job = load(path)
    lost = None
    if job["state"] == "running" and not _wrapper_alive(job.get("pid"), job["id"]):
        lost = "the job's process ended without reporting (machine restarted, or it was killed)"
    elif job["state"] == "queued" and not _wrapper_alive(job.get("pid"), job["id"]) \
            and time.time() - _epoch(job["created"]) > START_GRACE:
        lost = "the job never started"
    if lost:
        job = update(path, state="failed", finished=now(), error=lost)
    if job["state"] in ACTIVE or job["state"] == "done":
        job["progress"] = progress(job, ws)
    return job


def list_jobs(ws=None, state=None, limit=50):
    ws = ws or workspace()
    try:
        names = sorted((f for f in os.listdir(jobs_dir(ws)) if f.endswith(".json")), reverse=True)
    except OSError:
        return []
    out = []
    for f in names:
        try:
            job = refresh(os.path.join(jobs_dir(ws), f), ws)
        except (OSError, ValueError):
            continue           # unreadable, or from a newer Mesh Doctor
        if state is None or job["state"] == state:
            out.append(job)
            if len(out) >= limit:
                break
    return out


def get(job_id, ws=None):
    """The job, or None."""
    try:
        return refresh(path_of(job_id, ws), ws)
    except (OSError, ValueError):
        return None


def busy(ws=None):
    """Why a big job may not start now, or None."""
    for job in list_jobs(ws, limit=1000):
        if job["state"] in ACTIVE:
            return f"job {job['id']} ({job['kind']} {job['name']}) is {job['state']}; one big job at a time (RAM)"
    studying = studying_outside(ws)             # from its first case to its last, between them too
    if studying:
        return f"the study {studying} is running in a terminal; one big job at a time (RAM)"
    outside = solving_outside()                 # all through it: while it splits the case and starts the flow too
    if outside:
        return f"{outside} is solving in a terminal; one big job at a time (RAM)"
    if solver_running():
        return "another OpenFOAM job is running; one big job at a time (RAM)"
    return None


# --------------------------------------------------------------------------
# starting and cancelling

def _spawn(argv):
    """Start the wrapper detached from the server (its own session, adopted by
    init; see jobrun.detach) and return its pid.  Tests replace this."""
    p = subprocess.Popen(argv[:2] + ["--detach"] + argv[2:], start_new_session=True, stdin=subprocess.DEVNULL,
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        out, _ = p.communicate(timeout=SPAWN_TIMEOUT)
    except subprocess.TimeoutExpired:
        p.kill()                       # and wait for it, which also closes its pipe
        p.communicate()
        raise Refused("internal", "the job runner did not start") from None
    if p.returncode != 0 or not out.strip().isdigit():
        raise Refused("internal", "the job runner did not start")
    return int(out.strip())


def submit(kind, params, name, cmd, log, result=None, ram=None, ws=None, disk=None):
    """Admit and start a job; the job dict, or Refused.

    cmd: the argument list to run (no shell).  log and result: paths relative
    to the workspace.  ram: (case folder, "repair" | "solve") for the RAM guard, or
    (cells, "mesh") for a mesh the job makes.  disk: (MB, folder, what needs it)
    for the disk guard: what the job writes into that folder, or a list of them
    for a job that writes into folders on different disks (a picture job that
    joins a run's time first)."""
    ws = ws or workspace()
    why = busy(ws)
    if why:
        raise Refused("busy", why)
    if ram:
        ok, msg = ramguard.check_cells(*ram) if isinstance(ram[0], int) else ramguard.check(*ram)
        if not ok:
            raise Refused("not-enough-memory", msg)
    for need in (disk if isinstance(disk, list) else [disk] if disk else []):
        ok, msg = diskguard.check(*need)
        if not ok:
            raise Refused("not-enough-disk", msg)
    config.ensure_workspace(ws)
    os.makedirs(jobs_dir(ws), mode=0o700, exist_ok=True)
    job_id = f"{time.strftime('%Y%m%d-%H%M%S')}-{kind}-{name}-{secrets.token_hex(2)}"
    path = path_of(job_id, ws)
    job = {"id": job_id, "kind": kind, "params": params, "name": name, "state": "queued", "runner": "local",
           "created": now(), "started": None, "finished": None, "pid": None, "exitCode": None,
           "log": log, "result": result, "error": None}
    save(path, job)
    job["pid"] = _spawn([sys.executable, WRAPPER, path, os.path.join(ws, log), "--"] + list(cmd))
    return schema.stamp(job, "job")


def cancel(job_id, ws=None, wait=3.0):
    """Ask a running job to stop (SIGTERM to its wrapper, which stops the whole
    process group and records "cancelled").  The job, or None if unknown."""
    # Only the wrapper writes a live job's file (no lost updates); this just signals it.
    job, t0 = get(job_id, ws), time.time()
    while job is not None and job["state"] == "queued" and time.time() - t0 < wait:
        time.sleep(0.2)                       # the wrapper records its pid when it starts
        job = get(job_id, ws)
    if job is None or job["state"] not in ACTIVE:
        return job
    if _wrapper_alive(job.get("pid"), job_id):
        try:
            os.kill(job["pid"], signal.SIGTERM)
        except OSError:
            pass
    t0 = time.time()
    while time.time() - t0 < wait:
        job = get(job_id, ws)
        if job["state"] not in ACTIVE:
            break
        time.sleep(0.2)
    return job


def main(argv):
    if not argv or argv[0] == "list":
        for j in list_jobs(limit=int(argv[1]) if len(argv) > 1 else 20):
            p = j.get("progress") or {}
            print(f"{j['id']:<60} {j['state']:<10} {p.get('step', '') if j['state'] in ACTIVE else j.get('error') or ''}")
        return 0
    if argv[0] in ("show", "cancel") and len(argv) == 2 and ID.match(argv[1]):
        j = get(argv[1]) if argv[0] == "show" else cancel(argv[1])
        if j is None:
            sys.exit("no job " + argv[1])
        print(json.dumps(j, indent=1))
        return 0
    print(prog.text(__doc__))
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
