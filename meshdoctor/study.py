# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""Studies: a template's cases made and solved over one of its settings in turn (a sweep), and each force against it.

    python3 -m meshdoctor study                                      the studies, newest first
    python3 -m meshdoctor study <name>                               one study: each case's value, state and forces
    python3 -m meshdoctor study <name> --template T --vary S --values A,B,C [--size Z] [--<setting> V ...]
                                [--to N] [--np P]                    make a study and run it here
    python3 -m meshdoctor study <name> --continue [--np P]           go on with a study where it stopped
    python3 -m meshdoctor study <name> --csv                         its table for a lap simulation

A study varies one of a template's settings (GET /templates: the wheel and wing template's speed, wing angle or ground
clearance, which is its ride height).  For each of its values in turn, it makes a case of the template with that value
and the study's other settings, as a solve with a template does (solve.py), and solves it to iteration N (2,000 by
default) on P processes (4).  Its cases are <name>-1, <name>-2, ... in the order of its values, each an ordinary run
(GET /runs).  It holds the one big job's place from its first case to its last (jobs.busy), so nothing else starts in
between; and before it starts, the disk guard checks that all its cases and their solves fit.  A Stop on one of its
runs, a cancel or a restart ends it there, and going on with it (--continue, or a study job with its name alone) picks
it up: a case solved to N is kept, one stopped part way is continued from its latest written iteration, and one whose
making didn't finish is made again, only when it is the study's own (its marker names the study's template, mesh size
and that case's settings).  A case that fails is noted, and the study goes on to the next; going on with it again
tries that case again.  Its plan and where it is are in the workspace (.studies/<name>/study.json).

Its answer (GET /api/v1/studies/{name}) gives each solved case's forces over its judge's window, as results.py gives
them: each force group's drag and vertical force (the mean, and its noise: the larger of its uncertainty and its
drift, as compare.py judges a difference), CdA and ClA (each force over the case's own q, so a sweep of the speed
compares in m2), and with the case's axles its share on the front axle.  Its cases give their vertical force one way,
as most of them do (downforce on a tie): a case's own results give lift when its whole model's force points up
(caseinfo.describe), as a race car's can at a high ride height, and the study turns that case's over, so its curves,
peaks and table compare like with like.  And for each group, where its ClA is highest:
whether that is at an end of the values solved (the peak may lie beyond them: vary it further) and whether it stands
clear of its neighbours' noise (a ground-effect curve: downforce rising as the gap closes, then falling).  --csv (GET
/api/v1/studies/{name}/csv) is the table a lap simulation takes: a row per solved case, in the order of the setting.
"""
import csv, io, json, math, os, re, shutil, signal, subprocess, sys, time

import compare
import config
import diskguard
import jobs
import md_api
import prog
import ramguard
import results
import solve
import templates

PKG = os.path.dirname(os.path.abspath(__file__))
STUDIES = jobs.STUDIES                # in the workspace: a folder per study, with its plan and where it is
FILE = os.path.basename(jobs.STUDY_FILE)
NAME = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,59}$")    # its cases add -1, -2, ...: still a case's name (80)
NAME_RULE = "a study's name is letters, digits and _ . - (not . or - first), at most 60 characters"
MIN_VALUES, MAX_VALUES = 2, 20
TO, NP = 2000, 4                      # each case solved to this iteration on this many processes, unless asked
POLL_S = 2.0                          # how often a case's progress is read into the study's while it solves
END_WAIT_S = 30                       # how long a case's solve may take to end after the study was cancelled
CASE_STATES = ("waiting", "running", "done", "failed", "stopped", "cancelled")


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _say(text):
    print(text, flush=True)


def _g(v):
    return f"{v:g}"


def folder(name, ws=None):
    return os.path.join(ws or config.settings()["workspace"], STUDIES, name)


def path_of(name, ws=None):
    return os.path.join(folder(name, ws), FILE)


def load(name):
    """Study `name`'s file, or None when there is none (or it can't be read)."""
    if not NAME.match(name):
        return None
    path = path_of(name)
    if os.path.islink(path) or os.path.islink(folder(name)):
        return None                    # its own files only, never through a link
    doc = md_api._read_json(path)
    return doc if isinstance(doc, dict) and isinstance(doc.get("points"), list) else None


def cases_of(name, n):
    """The names of a study's n cases in the cases folder: <name>-1 to <name>-n."""
    return [f"{name}-{k}" for k in range(1, n + 1)]


def case_settings(doc, value):
    """The settings of a study's case with `value` of the setting it varies: every one of its template's."""
    return templates.settled(doc["template"], {**doc["settings"], doc["setting"]: value})


def _number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def plan_problem(template, size, setting, values, settings=None, to=None, nproc=None):
    """What's wrong with a new study's plan, as (code, message), or None: a template with settings and one of its mesh
    sizes, the setting it varies and MIN_VALUES to MAX_VALUES values of it, each in its range and each once, its other
    settings in theirs, a whole iteration to solve to and 1 to 64 processes."""
    if template is None or setting is None or values is None:
        return "bad-request", "a new study needs a template, the setting it varies and its values"
    why = templates.problem(template, size or solve.own_size(template), settings)
    if why:
        return why
    label = templates.TEMPLATES[template]["label"]
    defs = {d["name"]: d for d in templates.setting_defs(template)}
    if not defs:
        return "bad-request", f"the {label} template has no settings to vary"
    d = defs.get(setting)
    if d is None:
        return "bad-request", f"the {label} template has no setting {str(setting)[:20]} (its settings: " \
                              f"{', '.join(defs)})"
    if settings and setting in settings:
        return "bad-request", f"{d['label'].lower()} is the setting the study varies: give its values, not a setting"
    if not isinstance(values, list) or not MIN_VALUES <= len(values) <= MAX_VALUES:
        return "bad-request", f"a study takes {MIN_VALUES} to {MAX_VALUES} values of {d['label'].lower()}"
    for v in values:
        why = templates.settings_problem(template, {setting: v})
        if why:
            return why
    seen = set()
    for v in values:
        if v in seen:
            return "bad-request", f"each value comes once: {templates._with(v, d['unit'])} is there twice"
        seen.add(v)
    if to is not None and (not _number(to) or not float(to).is_integer() or not 1 <= to <= solve.MAX_ITERS):
        return "bad-request", f"the iteration to solve each case to is a whole number from 1 to {solve.MAX_ITERS:,}"
    if nproc is not None and (isinstance(nproc, bool) or not isinstance(nproc, int) or not 1 <= nproc <= 64):
        return "bad-request", "the processes for each case's solve are a whole number from 1 to 64"
    return None


def refusal(name, template=None, size=None, setting=None, values=None, settings=None, to=None, nproc=None):
    """Why study `name` can't start now, as (code, message) naming no folders, or None.  With a template, a setting or
    values, it is a new study: a sound plan (plan_problem), a name no study has and its cases' names free in the cases
    folder.  With its name alone (and its processes), it goes on with study `name`, which must have a case left to
    solve."""
    if not NAME.match(name):
        return "bad-request", NAME_RULE
    doc = load(name)
    if template is None and setting is None and values is None:
        if size is not None or settings or to is not None:
            return "bad-request", "a study goes on with its own plan: give its name alone (and its processes, if others)"
        if doc is None:
            return "not-found", f"no study {name}: a new study needs a template, the setting it varies and its values"
        if not templates.found(doc["template"]):
            return "not-found", f"no template {doc['template'][:40]} here, which {name} is made from"
        if all(p["state"] == "done" for p in doc["points"]):
            return "finished", f"{name} is done: each of its {len(doc['points'])} cases is solved to iteration " \
                               f"{doc['to']:,}"
        if nproc is not None and (isinstance(nproc, bool) or not isinstance(nproc, int) or not 1 <= nproc <= 64):
            return "bad-request", "the processes for each case's solve are a whole number from 1 to 64"
        return None
    if doc is not None:
        return "exists", f"a study named {name} exists already: pick another name, or go on with it (its name alone)"
    why = plan_problem(template, size, setting, values, settings, to, nproc)
    if why:
        return why
    for case in cases_of(name, len(values)):
        why = templates.refusal(case)
        if why:
            return ("exists", f"a case named {case} exists already in the cases folder: pick another name for the "
                              "study") if why[0] == "exists" else why
    return None


def new_plan(name, template, size, setting, values, settings=None, to=None, nproc=None):
    """A new study's file, every case waiting: its template, mesh size, the setting it varies and its values, the
    other settings (every one the template has, its own value where none is given), what each case is solved to and
    on how many processes."""
    size = size or solve.own_size(template)
    others = {k: v for k, v in templates.settled(template, settings).items() if k != setting}
    return {"name": name, "template": template, "size": size, "setting": setting, "values": list(values),
            "settings": others, "to": int(to) if to is not None else TO, "np": nproc or NP, "created": now(),
            "started": None, "finished": None, "state": "waiting", "step": "", "fraction": 0.0, "time": now(),
            "error": None, "points": [{"value": v, "case": c, "state": "waiting", "iteration": None, "error": None}
                                      for v, c in zip(values, cases_of(name, len(values)))]}


def own_case(case, doc, value):
    """Is the folder `case` this study's case of `value`: a case made here (templates.made_here) whose marker names the
    study's template, its mesh size and that case's settings?"""
    if not templates.made_here(case):
        return False
    made = md_api._read_json(os.path.join(case, jobs.CASE_MARKER))
    return isinstance(made, dict) and made.get("template") == doc["template"] and made.get("size") == doc["size"] \
        and made.get("settings") == case_settings(doc, value)


def left(doc):
    """The cases of study file `doc` still to solve (each not done), in its order."""
    return [p for p in doc["points"] if p["state"] != "done"]


def disk_need(doc):
    """What a study's cases still to solve need on the disk, as solve.disk_need counts a solve with a template: each
    one's mesh and its sets, and what its solve writes from the start (on several processes or one); as much for a
    case stopped part way, which needs less.  (MB, what needs it, with its verb)."""
    t = solve.template_disk(doc["template"], doc["size"])
    n = len(left(doc))
    each = t["madeMb"] + t["solveMb"]["several" if doc["np"] > 1 else "one"]
    return each * n, f"{n} cases of {doc['name']} and their solves need" if n != 1 else \
        f"the case of {doc['name']} left and its solve need"


def start(name, template=None, size=None, setting=None, values=None, settings=None, to=None, nproc=None):
    """Start a study job (POST /jobs, kind "study"): the job, or a refusal, as md_api's other starts answer.  With a
    template, a setting and values, a new study; with its name alone, it goes on with study `name` (on `nproc`
    processes from now on, else its own)."""
    why = refusal(name, template, size, setting, values, settings, to, nproc)
    if why:
        return md_api._refuse(*why)
    go_on = template is None and setting is None and values is None
    if go_on:
        doc = load(name)
        doc["np"] = nproc or doc["np"]
        args = ["--continue", "--np", str(doc["np"])]
    else:
        doc = new_plan(name, template, size, setting, values, settings, to, nproc)
        args = ["--template", doc["template"], "--size", doc["size"], "--vary", setting,
                "--values", ",".join(repr(v) for v in doc["values"]), *templates.setting_args(settings),
                "--to", str(doc["to"]), "--np", str(doc["np"])]
    os.makedirs(folder(name), mode=0o700, exist_ok=True)          # its job's log goes in it
    cmd = [sys.executable, os.path.join(PKG, "study.py"), "run", name, *args]
    params = {"name": name, "template": doc["template"], "size": doc["size"], "setting": doc["setting"],
              "values": doc["values"], **({"settings": dict(settings)} if settings else {}), "to": doc["to"],
              "np": doc["np"], **({"continued": True} if go_on else {})}
    need = disk_need(doc)
    first = solve.case_dir(left(doc)[0]["case"])
    return md_api._submit("study", params, name, cmd, log=f"{STUDIES}/{name}/{time.strftime('%Y%m%d-%H%M%S')}.log",
                          ram=(templates.TEMPLATES[doc["template"]]["sizes"][doc["size"]]["cells"], "mesh"),
                          disk=(need[0], first, need[1]))


# --------------------------------------------------------------------------
# running a study (the job's command, and the CLI's)

class Study:
    """The study's file while it runs: its state, its step and fraction (the job's progress), each case's state, and
    the process running it (pid and pidStart, so the engine can tell it runs, with or without a job)."""

    def __init__(self, doc):
        self.doc, self.path = doc, path_of(doc["name"])
        doc.update(state="running", started=now(), finished=None, error=None, step="", fraction=0.0, time=now(),
                   pid=os.getpid(), pidStart=jobs.started(os.getpid()))
        for p in doc["points"]:
            if p["state"] in ("running", "cancelled"):            # cut short last time: it goes on from where it is
                p["state"] = "waiting"
        self._write()

    def at(self, i, step, fraction=0.0):
        """Case i is at `step` of its making or solve, `fraction` of the way through it."""
        p, n = self.doc["points"][i], len(self.doc["points"])
        self.doc.update(step=f"{p['case']} ({i + 1} of {n}){': ' + step if step else ''}",
                        fraction=min(1.0, (i + max(0.0, min(1.0, fraction))) / n), time=now())
        self._write()

    def case(self, i, state, error=None, iteration=None):
        self.doc["points"][i].update(state=state, error=error,
                                     **({} if iteration is None else {"iteration": iteration}))
        self.doc["time"] = now()
        self._write()

    def end(self, state, error=None):
        if state == "cancelled":
            for p in self.doc["points"]:
                if p["state"] == "running":
                    p["state"] = "cancelled"
        self.doc.update(state=state, error=error, time=now(), finished=now(),
                        **({"step": "done", "fraction": 1.0} if state == "done" else {}))
        self._write()

    def _write(self):
        tmp = f"{self.path}.{os.getpid()}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.doc, f, indent=1)
        os.replace(tmp, self.path)


def _solve(args, follow):
    """Make and solve, or go on solving, one of the study's cases: solve.py run with `args`, in a process of its own
    whose command line names the case, so the engine sees it solve as it sees a solve in a terminal (jobs.solve_alive),
    calling follow() every POLL_S while it runs.  Its exit code.  Cut short (cancelled), it waits up to END_WAIT_S for
    the solve, which the same signal reached, to say so in its status file."""
    p = subprocess.Popen([sys.executable, os.path.join(PKG, "solve.py"), "run", *args], stdin=subprocess.DEVNULL)
    try:
        while True:
            try:
                return p.wait(timeout=POLL_S)
            except subprocess.TimeoutExpired:
                follow()
    finally:
        if p.poll() is None:
            try:
                p.wait(timeout=END_WAIT_S)
            except subprocess.TimeoutExpired:
                pass


def _one(study, i):
    """Make and solve case i of the study, or go on with it: "done", "failed" or "stopped" (a Stop on its run)."""
    doc = study.doc
    p, to = doc["points"][i], doc["to"]
    case, want = solve.case_dir(p["case"]), case_settings(doc, p["value"])
    make = ["--template", doc["template"], "--size", doc["size"], *templates.setting_args(want)]
    if os.path.lexists(case):
        if not own_case(case, doc, p["value"]):
            why = (f"a case named {p['case']} is in the cases folder, which this study didn't make: rename or move it, "
                   "then go on with the study")
            _say(why)
            study.case(i, "failed", why)
            return "failed"
        made = md_api._read_json(os.path.join(case, jobs.CASE_MARKER))
        if made.get("state") != "done":
            _say(f"{p['case']}: its making didn't finish; making it again")
            shutil.rmtree(case)
        else:
            at = solve.latest(case)
            if at >= to:
                study.case(i, "done", iteration=at)
                return "done"
            make = []                       # made: solved from the start, or continued from its latest iteration
    _say(f"{p['case']}: {doc['setting']} {_g(p['value'])} ({i + 1} of {len(doc['points'])})")
    study.case(i, "running")
    study.at(i, "making" if make else "solving")

    def follow():
        st = solve.status_of(case) or {}
        frac = st.get("fraction")
        study.at(i, str(st.get("step") or ""), frac if _number(frac) else 0.0)
    rc = _solve([p["case"], *make, "--to", str(to), "--np", str(doc["np"])], follow)
    run = solve.describe(p["case"]) or {}
    written = solve.latest(case) if os.path.isdir(case) else 0
    if rc == 0 and run.get("state") == "done" and written >= to:
        study.case(i, "done", iteration=written)
        return "done"
    if rc == 0 and run.get("state") == "stopped":
        study.case(i, "stopped", iteration=written)
        return "stopped"
    made = md_api._read_json(os.path.join(case, jobs.CASE_MARKER)) or {}
    why = run.get("error") or made.get("error") or f"its solve ended with exit code {rc}"
    study.case(i, "failed", why, iteration=written or None)
    _say(f"{p['case']} failed: {why}")
    return "failed"


def run(name, template=None, size=None, setting=None, values=None, settings=None, to=None, nproc=None):
    """Run study `name`: a new one with a template, a setting and its values (new_plan), else go on with it.  Each case
    left in turn (_one), then the study ends done (every case solved), failed (one or more failed: going on with it
    tries them again) or stopped (a Stop on one of its runs).  0 when every case is solved or it was stopped, 1 when a
    case failed or the study couldn't start; cancelled, it says so in its file and ends as the signal would."""
    why = refusal(name, template, size, setting, values, settings, to, nproc)
    if why:
        _say(why[1])
        return 1
    if template is None and setting is None and values is None:
        doc = load(name)
        doc["np"] = nproc or doc["np"]
    else:
        doc = new_plan(name, template, size, setting, values, settings, to, nproc)
    os.makedirs(folder(name), mode=0o700, exist_ok=True)
    study = Study(doc)

    def term(sig, frame):                       # cancelled: say so in the study's file, then end as the signal would
        study.end("cancelled")
        sys.exit(128 + sig)
    before = signal.getsignal(signal.SIGTERM)
    signal.signal(signal.SIGTERM, term)
    try:
        for i, p in enumerate(doc["points"]):
            if p["state"] == "done" and solve.latest(solve.case_dir(p["case"])) >= doc["to"]:
                continue
            if _one(study, i) == "stopped":
                study.end("stopped", f"{p['case']} was stopped at iteration {p['iteration'] or 0:,}: go on with the "
                                     "study to solve it on")
                _say(f"{name}: stopped at {p['case']}")
                return 0
        failed = [p for p in doc["points"] if p["state"] != "done"]
        if failed:
            study.end("failed", f"{len(failed)} of {len(doc['points'])} cases failed: "
                                + ", ".join(p["case"] for p in failed) + "; go on with the study to try them again")
            _say(f"{name}: {study.doc['error']}")
            return 1
        study.end("done")
        _say(f"{name}: each of its {len(doc['points'])} cases is solved to iteration {doc['to']:,}")
        return 0
    except KeyboardInterrupt:
        study.end("cancelled")
        _say("stopped")
        return 130
    finally:
        signal.signal(signal.SIGTERM, signal.SIG_DFL if before is None else before)


# --------------------------------------------------------------------------
# what GET /studies and /studies/{name} answer

def running(name, doc):
    """Is study `name` running now: its file says so and names its live process (jobs.solve_alive)?"""
    return doc.get("state") == "running" and jobs.solve_alive(name, doc, "study")


def _out(doc):
    """A study's file as the API shows it: without its process, its state checked against it (a study whose process
    is gone says interrupted), and the setting's label and unit."""
    out = {k: v for k, v in doc.items() if k not in ("pid", "pidStart")}
    if doc.get("state") == "running" and not running(doc["name"], doc):
        out["state"] = "interrupted"
    d = next((d for d in templates.setting_defs(doc["template"]) if d["name"] == doc["setting"]), None)
    out["label"], out["unit"] = (d["label"], d["unit"]) if d else (doc["setting"], "")
    return out


def listing():
    """GET /studies: every study in the workspace, newest first (by when it was made), each case's state but not its
    forces."""
    root = os.path.join(config.settings()["workspace"], STUDIES)
    try:
        names = [n for n in os.listdir(root) if NAME.match(n)]
    except OSError:
        return []
    docs = [d for d in (load(n) for n in names) if d]
    return [_out(d) for d in sorted(docs, key=lambda d: d.get("created") or "", reverse=True)]


def _quantity(v, k=1.0):
    """A force (results.quantity's) times k, as a study gives it: its mean and its noise (compare.noise: the larger of
    its uncertainty and its drift; None while it has too few values to say); None without it."""
    if not v:
        return None
    n = compare.noise(v)
    return {"mean": v["mean"] * k, "noise": None if n is None else n * k}


def forces(case):
    """A solved case's forces as a study gives them (results.of: over its judge's window), or (None, why)."""
    doc, why = results.of(case)
    if why:
        return None, why[1]
    q = doc["q"]
    groups = [{"name": g["name"], "total": g["total"], "drag": _quantity(g["drag"]),
               "vertical": _quantity(g["vertical"]),
               "CdA": _quantity(g["drag"], 1 / q) if q else None,
               "ClA": _quantity(g["vertical"], 1 / q) if q else None, "LD": g["LD"]} for g in doc["groups"]]
    whose = next((g for g in doc["groups"] if g["name"] == doc["balanceGroup"]), None)
    bal = whose["balance"] if whose else None
    front = bal["share"] if bal else None
    return {"Uinf": doc["Uinf"], "rho": doc["rho"], "q": q, "vertical": doc["axes"]["vertical"],
            "window": doc["window"], "verdict": doc["verdict"], "groups": groups,
            "front": None if not front else {"mean": front["mean"] * 100,
                                             "noise": None if compare.noise(front) is None
                                             else compare.noise(front) * 100},
            "warnings": doc["warnings"]}, None


def one_way(points):
    """The solved cases of a study (`points` with their forces) given their vertical force one way, as most of them
    give it, downforce on a tie: a case's own results take the way its whole model's force points (caseinfo.describe),
    so a race car's case with a little lift, at a high ride height, would otherwise give its groups' downforce as lift,
    turned over, among the others'.  A case given the other way has each group's vertical force, ClA and L/D turned
    over in place (a noise is a size, and its share on the front axle a ratio of two of them: both stay).  Returns the
    way, or None with no case solved."""
    ways = [p["forces"]["vertical"] for p in points if p.get("forces")]
    if not ways:
        return None
    way = "lift" if ways.count("lift") > ways.count("downforce") else "downforce"
    for p in points:
        f = p.get("forces")
        if not f or f["vertical"] == way:
            continue
        for g in f["groups"]:
            for k in ("vertical", "ClA"):
                if g[k]:
                    g[k] = {**g[k], "mean": -g[k]["mean"]}
            if g["LD"] is not None:
                g["LD"] = -g["LD"]
        f["vertical"] = way
    return way


def peaks(points):
    """For each force group of the solved cases (`points` with their forces), where its ClA is highest: the value, its
    ClA, whether it is at an end of the values solved (edge: the peak may lie beyond them) and whether it stands clear
    of its neighbours, each difference larger than their noise added in quadrature (None while a noise isn't known).
    Groups in the order of the first solved case's; none with fewer than 2 solved cases."""
    solved = sorted((p for p in points if p.get("forces")), key=lambda p: p["value"])
    if len(solved) < 2:
        return []
    out = []
    for g in solved[0]["forces"]["groups"]:
        row = []
        for p in solved:
            h = next((x for x in p["forces"]["groups"] if x["name"] == g["name"]), None)
            row.append((p["value"], h["ClA"] if h else None))
        if any(c is None for _, c in row):
            continue                        # a group not in every solved case, or a case with no q
        k = max(range(len(row)), key=lambda j: row[j][1]["mean"])
        top, said = row[k][1], []
        for j in (k - 1, k + 1):
            if 0 <= j < len(row):
                b = row[j][1]
                said.append(None if top["noise"] is None or b["noise"] is None
                            else top["mean"] - b["mean"] > math.hypot(top["noise"], b["noise"]))
        clear = False if False in said else None if None in said else True
        out.append({"group": g["name"], "value": row[k][0], "ClA": top, "edge": k in (0, len(row) - 1),
                    "clear": clear})
    return out


def describe(name):
    """GET /studies/{name}: (the study with each solved case's forces and the peaks, None), or (None, (code,
    message))."""
    if not NAME.match(name):
        return None, ("bad-request", "bad study name: " + NAME_RULE)
    doc = load(name)
    if doc is None:
        return None, ("not-found", f"no study {name}")
    out = _out(doc)
    points = []
    for p in doc["points"]:
        got, why = forces(p["case"]) if p["state"] in ("done", "stopped") else (None, None)
        points.append({**p, "forces": got, "why": why})
    one_way(points)
    out["points"] = points
    out["peaks"] = peaks([p for p in points if p["state"] == "done"])
    return out, None


def _unit_word(unit):
    """A unit in a CSV column's name: mm, deg, m_s."""
    return {"°": "deg", "": ""}.get(unit, re.sub(r"[^A-Za-z0-9]+", "_", unit).strip("_"))


def _cell(v, k=1.0):
    return "" if v is None else f"{v * k:.6g}"


def csv_text(name):
    """GET /studies/{name}/csv: (the table a lap simulation takes, None), or (None, (code, message)).  A row per solved
    case in the order of the setting: its value, the whole model's ClA, CdA and share on the front axle (%) with their
    noise, its vertical force and drag in N with theirs, each other group's ClA and CdA, the speed, the air's density,
    the judge's verdict and the case."""
    doc, why = describe(name)
    if why:
        return None, why
    rows = sorted((p for p in doc["points"] if p["state"] == "done" and p["forces"]), key=lambda p: p["value"])
    vertical = rows[0]["forces"]["vertical"] if rows else "downforce"
    others = []
    for p in rows:
        for g in p["forces"]["groups"]:
            if not g["total"] and g["name"] not in others:
                others.append(g["name"])
    unit = _unit_word(doc["unit"])
    head = [f"{doc['setting']}_{unit}" if unit else doc["setting"], "ClA_m2", "ClA_noise_m2", "CdA_m2",
            "CdA_noise_m2", "front_pct", "front_noise_pct", f"{vertical}_N", f"{vertical}_noise_N", "drag_N",
            "drag_noise_N", *[f"{g}_{c}_m2" for g in others for c in ("ClA", "CdA")], "U_m_s", "rho_kg_m3",
            "verdict", "case"]
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(head)
    for p in rows:
        f = p["forces"]
        total = next(g for g in f["groups"] if g["total"]) if any(g["total"] for g in f["groups"]) else f["groups"][0]

        def two(v):
            return [_cell(v["mean"]), _cell(v["noise"])] if v else ["", ""]
        named = {g["name"]: g for g in f["groups"]}
        w.writerow([_g(p["value"]), *two(total["ClA"]), *two(total["CdA"]), *two(f["front"]), *two(total["vertical"]),
                    *two(total["drag"]),
                    *[_cell((named[g][c] or {}).get("mean")) if g in named else "" for g in others
                      for c in ("ClA", "CdA")],
                    _cell(f["Uinf"]), _cell(f["rho"]), f["verdict"] or "", p["case"]])
    return out.getvalue(), None


def text(doc):
    """A study as plain text: its plan, then a line per case."""
    label = templates.TEMPLATES.get(doc["template"], {}).get("label", doc["template"])
    lines = [f"{doc['name']}: the {label} template ({doc['size']} mesh), {doc['label'].lower()} "
             f"{', '.join(_g(v) for v in doc['values'])} {doc['unit']}, each solved to iteration {doc['to']:,} on "
             f"{doc['np']} process{'' if doc['np'] == 1 else 'es'}; {doc['state']}"
             + (f": {doc['error']}" if doc.get("error") else "")]
    if doc["settings"]:
        lines.append("  the other settings: " + ", ".join(f"{k} {_g(v)}" for k, v in doc["settings"].items()))
    lines.append(f"  {'case':<24} {doc['setting']:>10} {'state':<10} {'ClA m2':>10} {'CdA m2':>10}  noise")
    for p in doc["points"]:
        f = p.get("forces")
        total = next((g for g in f["groups"] if g["total"]), None) if f else None
        cla, cda = (total or {}).get("ClA"), (total or {}).get("CdA")
        noise = "" if not cla or cla["noise"] is None else f"ClA ±{cla['noise']:.3g}"
        lines.append(f"  {p['case']:<24} {_g(p['value']):>10} {p['state']:<10} "
                     f"{_cell(cla['mean']) if cla else '-':>10} {_cell(cda['mean']) if cda else '-':>10}  {noise}"
                     + (f"  ({p['error']})" if p.get("error") else ""))
    for k in doc.get("peaks", []):
        where = "at an end of the values: the peak may lie beyond" if k["edge"] else "inside the values"
        lines.append(f"  {k['group']}: its ClA is highest at {doc['setting']} {_g(k['value'])} ({where}"
                     + ("" if k["clear"] is None else ", clear of its neighbours" if k["clear"]
                        else ", inside its neighbours' noise") + ")")
    return "\n".join(lines)


def _values(text_):
    """--values' numbers: A,B,C."""
    out = []
    for x in text_.split(","):
        v = float(x)
        out.append(int(v) if v.is_integer() else v)
    return out


OPTIONS = {"--template": True, "--size": True, "--vary": True, "--values": True, "--to": True, "--np": True,
           "--continue": False, "--csv": False}


def main(argv):
    job = argv[:1] == ["run"]
    args = argv[1:] if job else argv
    if args[:1] in (["-h"], ["--help"]):
        print(prog.text(__doc__))
        return 0
    if not args:
        for d in listing():
            done = sum(p["state"] == "done" for p in d["points"])
            print(f"{d['name']:<40} {d['state']:<12} {done} of {len(d['points'])} solved  {d['setting']} "
                  + ", ".join(_g(v) for v in d["values"]))
        return 0
    name, rest = args[0], args[1:]

    def word(flag):
        if flag not in rest:
            return None
        i = rest.index(flag) + 1
        if i >= len(rest) or rest[i].startswith("--"):
            sys.exit(f"{flag} takes a value")
        return rest[i]
    if "--csv" in rest:
        out, why = csv_text(name)
        if why:
            sys.exit(why[1])
        sys.stdout.write(out)
        return 0
    template, size, setting = word("--template"), word("--size"), word("--vary")
    try:
        values = None if word("--values") is None else _values(word("--values"))
        to = None if word("--to") is None else float(word("--to"))
        nproc = None if word("--np") is None else int(word("--np"))
        settings = templates.parse_settings(template, rest, OPTIONS) if template and templates.found(template) \
            else None
    except ValueError as e:
        sys.exit(str(e) if str(e).startswith("--") else "--values, --to and --np take numbers")
    if to is not None and to.is_integer():
        to = int(to)
    if not job and not rest:
        doc, why = describe(name)
        if why:
            sys.exit(why[1])
        print(text(doc))
        return 0
    if not job and "--continue" not in rest and template is None:
        sys.exit("make a study with --template, --vary and --values, or go on with one with --continue")
    if not job:                                 # a job's place, memory and disk were checked when it was admitted
        why = refusal(name, template, size, setting, values, settings or None, to, nproc)
        if why:
            sys.exit(why[1])
        busy = jobs.busy()
        if busy:
            sys.exit(busy)
        doc = load(name) if template is None else new_plan(name, template, size, setting, values, settings, to,
                                                             nproc)
        if template is None:
            doc["np"] = nproc or doc["np"]
        ok, msg = ramguard.check_cells(templates.TEMPLATES[doc["template"]]["sizes"][doc["size"]]["cells"], "mesh")
        if not ok:
            sys.exit(msg)
        need = disk_need(doc)
        ok, msg = diskguard.check(need[0], solve.case_dir(left(doc)[0]["case"]), need[1])
        if not ok:
            sys.exit(msg)
    return run(name, template, size, setting, values, settings or None, to, nproc)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
