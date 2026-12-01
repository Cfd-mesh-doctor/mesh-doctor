# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""New cases from the templates in examples/: a copy in the cases folder under a new name, meshed by its Allmesh.
A solve of a case you made makes a new case the same way: a copy of its mesh and settings, not its results (copy()).

    python3 -m meshdoctor new                                       the templates, their mesh sizes and settings
    python3 -m meshdoctor new <template> <name> [--size S] [--replace] [--<setting> V ...]

A template's settings (API 1.27) change the case it makes: the wheel and wing template's --speed (m/s), --aoa (the
wing's angle, degrees), --clearance (the wing's lowest point above the ground, its ride height, mm) and --sink (how far
the tyre sits in the ground, mm).  Each is checked against its range, and the case's marker keeps them all, the
template's own value where none was given; a case made with the template's own values is the template as it is.

A new case always goes in a new folder: Mesh Doctor never changes a case you made.  A name that is taken is
refused, except a case made here before (it holds a .meshdoctor-case.json), which --replace deletes and makes
again, as after a mesh that failed.  The free memory and disk space are checked first (the RAM guard's mesh figure,
and the disk guard's: the mesh and its sets, from the cells it makes).  The app starts the same thing as a `case`
job (POST /api/v1/jobs), which runs `templates.py make`; a solve job with a template makes its case the same way
(build()), then solves it (solve.py).
"""
import json, math, os, re, shlex, shutil, signal, subprocess, sys, time

import config
import diskguard
import jobs
import md_api
import prog
import ramguard

PKG = os.path.dirname(os.path.abspath(__file__))
EXAMPLES = os.path.join(os.path.dirname(PKG), "examples")
MARKER = jobs.CASE_MARKER              # in every case made here: jobs.py reads its step as the job's progress,
                                      # and md_api.sources() lists the case only once its state is done
LOGS = ".cases"                       # the case jobs' logs, in the workspace
SAFE = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$")      # md_api.SAFE: plain folder names only
POLL_S = 2.0

# Each template's mesh sizes: the cells each one made (OpenFOAM 14, docs/validation.md and the templates'
# READMEs), and the background blocks that make it in system/blockMeshDict (None: the template's own).
TEMPLATES = {
    "ahmed-body": {
        "label": "Ahmed body",
        "about": "The standard test shape for car aerodynamics: a box with a rounded nose and a 25° slanted rear, "
                 "measured in wind tunnels many times. A half model at 40 m/s over a moving ground.",
        "blocks": "(130 15 15)",
        "size": "medium",
        "settings": [],                 # its speed is the accuracy check's
        "sizes": {
            "coarse": {"label": "Coarse", "cells": 480_000, "blocks": "(104 12 12)",
                       "about": "for a quick look; its drag comes out 7 % above the medium mesh's"},
            "medium": {"label": "Medium", "cells": 836_000, "blocks": None,
                       "about": "the accuracy check's mesh, with drag within 2 % of the wind tunnel's"},
            "fine": {"label": "Fine", "cells": 1_570_000, "blocks": "(164 19 19)",
                     "about": "twice the medium mesh's cells, for the same drag"},
        },
    },
    "wheel-wing": {
        "label": "Wheel and front wing",
        "about": "A front wing in ground effect ahead of a rolling 18-inch wheel, with the forces on each part. "
                 "A full model at 15 m/s over a moving ground; your own parts can take the demo geometry's place.",
        "blocks": "(60 26 14)",
        "size": "medium",
        # What a case of it can be made with (API 1.27), each a number in its unit; the defaults are the template's own.
        "settings": [
            {"name": "speed", "label": "Speed", "unit": "m/s", "default": 15, "min": 5, "max": 40,
             "about": "the car's speed: the air's and the moving ground's, and the wheel's rolling (the speed over its "
                      "rolling radius)"},
            {"name": "aoa", "label": "Wing angle", "unit": "°", "default": 6, "min": 0, "max": 15,
             "about": "the wing's angle of attack: its trailing edge raised above its leading edge"},
            {"name": "clearance", "label": "Ground clearance", "unit": "mm", "default": 50, "min": 20, "max": 200,
             "about": "the wing's lowest point above the ground: its ride height"},
            {"name": "sink", "label": "Tyre sink", "unit": "mm", "default": 5, "min": 2, "max": 10,
             "about": "how far the tyre sits in the ground, for a flat contact patch the mesher can fill"},
        ],
        "sizes": {
            "medium": {"label": "Medium", "cells": 920_000, "blocks": None, "about": "the template's tested mesh"},
        },
    },
}
SIZES = ["coarse", "medium", "fine"]
# The wheel and wing template's shapes as make_wheel_wing.py makes them (a test checks its constants): the wheel's
# radius and its centre's y, and the wing's chord; and the top of its snappyHexMeshDict's close box (level 3), which the
# box around the wing and its ground gap (level 4) stays under.
WHEEL_R, WHEEL_Y, WING_CHORD, CLOSE_TOP = 0.2286, 0.45, 0.28, 0.35
# Allmesh's steps, from the logs runApplication writes in the case (log.<program>), and snappyHexMesh's phases
# from its own log, latest first.
SNAPPY = ((b"Shrinking and layer addition phase", "snappyHexMesh: adding layers"),
          (b"Morphing phase", "snappyHexMesh: snapping"),
          (b"Refinement phase", "snappyHexMesh: refining"))
# What a copy leaves out: the template's accuracy check, and anything a run made there.
SKIP = {"Allvalidate", "postProcessing", "polyMesh", "extendedFeatureEdgeMesh", "dynamicCode", "__pycache__"}
# What a copy of a case you made leaves out (copy()): what its runs wrote beside its mesh and settings.
RESULTS = {"postProcessing", "dynamicCode", "VTK", "__pycache__"}


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def found(name):
    """Is template `name` here (its folder with its Allmesh)?"""
    return name in TEMPLATES and os.path.isfile(os.path.join(EXAMPLES, name, "Allmesh"))


def listing():
    """The templates this engine has, for GET /templates: name, label, about, default size, sizes and settings."""
    return [{"name": n, "label": t["label"], "about": t["about"], "size": t["size"],
             "sizes": [{"name": s, "label": v["label"], "cells": v["cells"], "about": v["about"]}
                       for s, v in t["sizes"].items()],
             "settings": [dict(d) for d in t["settings"]]}
            for n, t in TEMPLATES.items() if found(n)]


def setting_defs(template):
    """A template's settings: name, label, unit, default, min, max, about."""
    return TEMPLATES.get(template, {}).get("settings", [])


def _g(v):
    return f"{v:g}"


def _with(v, unit):
    """A value with its unit: 15 m/s, 6°."""
    return f"{_g(v)}{'' if unit == '°' else ' '}{unit}"


def _range(d):
    """A setting's range in words: 5 to 40 m/s."""
    return f"{_g(d['min'])} to {_with(d['max'], d['unit'])}"


def settings_problem(template, given):
    """What's wrong with settings `given` ({name: number}) for `template`, as (code, message), or None."""
    if given is None:
        return None
    if not isinstance(given, dict):
        return "bad-request", "settings are names, each with a number"
    defs = {d["name"]: d for d in setting_defs(template)}
    for k, v in given.items():
        d = defs.get(k)
        if d is None:
            have = ", ".join(defs) or "none"
            return "bad-request", f"the {TEMPLATES[template]['label']} template has no setting {str(k)[:20]} (its " \
                                  f"settings: {have})"
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            return "bad-request", f"{d['label'].lower()} is a number from {_range(d)}"
        if not d["min"] <= v <= d["max"]:
            return "bad-request", f"{d['label'].lower()} is {_range(d)}, not {_with(v, d['unit'])}"
    return None


def settled(template, given=None):
    """Every setting of `template`, with its default where `given` names none: {name: number}."""
    return {d["name"]: (given or {}).get(d["name"], d["default"]) for d in setting_defs(template)}


def made_with(template, settings=None):
    """What a case's marker keeps of its settings: {"settings": every one} for a template that has some, else {}."""
    v = settled(template, settings)
    return {"settings": v} if v else {}


def parse_settings(template, rest, options=None):
    """The settings a command line gives (--name value), as {name: number}; raises ValueError naming the first that
    isn't a number, or an option that is neither a setting of the template nor one of the command's (`options`, each
    with whether it takes a value: new's own by default)."""
    options = OPTIONS if options is None else options
    given, defs = {}, {"--" + d["name"]: d for d in setting_defs(template)}
    i = 0
    while i < len(rest):
        a = rest[i]
        if a in defs:
            try:
                v = float(rest[i + 1])
            except (IndexError, ValueError):
                raise ValueError(f"{a} takes a number from {_range(defs[a])}") from None
            given[a[2:]] = int(v) if v.is_integer() else v
            i += 2
        elif a.startswith("--") and a not in options:
            have = ", ".join(defs) or "none"
            raise ValueError(f"{a} isn't an option here (the {TEMPLATES[template]['label']} template's settings: "
                             f"{have})")
        else:
            i += 2 if options.get(a) else 1
    return given


OPTIONS = {"--size": True, "--replace": False}      # the command's own options: whether each takes a value


def settings_text(template, values):
    """The settings that differ from the template's own, in words ("speed 20 m/s, wing angle 8°"), or ""."""
    return ", ".join(f"{d['label'].lower()} {_with(values[d['name']], d['unit'])}"
                     for d in setting_defs(template) if d["name"] in values and values[d["name"]] != d["default"])


def made_here(case):
    """Did a case job make this folder (it holds the marker, and isn't a link to somewhere else)?"""
    return os.path.isdir(case) and not os.path.islink(case) and os.path.isfile(os.path.join(case, MARKER))


def refusal(name, replace=False):
    """Why <cases>/<name> can't be made now, as (code, message) with no paths, or None."""
    if not SAFE.match(name):
        return "bad-request", "a case name is letters, digits and _ . - (not . or - first), at most 80 characters"
    s = config.settings()
    case = os.path.join(s["cases"], name)
    real, ws = os.path.realpath(case), os.path.realpath(s["workspace"])
    if real == ws or ws.startswith(real + os.sep):
        return "bad-request", f"{name} is the engine's workspace folder; pick another name"
    if not os.path.lexists(case):
        return None
    if made_here(case):
        if replace:
            return None
        return "exists", (f"a case named {name} exists already (made from a template here); pick another name, "
                          "or replace it")
    return "exists", f"a case named {name} exists already; pick another name (a case you made is never changed)"


def problem(template, size, settings=None):
    """What's wrong with a template, size and settings, as (code, message), or None."""
    if not found(template):
        return "not-found", f"no template {template[:40]} here"
    t = TEMPLATES[template]
    if size not in t["sizes"]:
        return "bad-request", f"the {t['label']} template has no {size[:20]} mesh; its sizes: {', '.join(t['sizes'])}"
    return settings_problem(template, settings)


def setting_args(settings):
    """A command line's settings: --name value for each one given (its value whole: repr, not rounded)."""
    return [x for k, v in (settings or {}).items() for x in (f"--{k}", repr(v))]


def start(template, size, name, replace=False, settings=None):
    """Start a case job (POST /jobs, kind "case"): the job, or a refusal, as md_api's other starts answer."""
    why = problem(template, size, settings) or refusal(name, replace)
    if why:
        return md_api._refuse(*why)
    ws = config.settings()["workspace"]
    config.ensure_workspace(ws)
    os.makedirs(os.path.join(ws, LOGS), mode=0o700, exist_ok=True)
    cmd = [sys.executable, os.path.join(PKG, "templates.py"), "make", template, name, "--size", size,
           *setting_args(settings)]
    params = {"template": template, "size": size, "name": name, "replace": replace,
              **({"settings": dict(settings)} if settings else {})}
    return md_api._submit("case", params, name,
                          cmd + (["--replace"] if replace else []), log=f"{LOGS}/{name}.log",
                          ram=(TEMPLATES[template]["sizes"][size]["cells"], "mesh"),
                          disk=case_disk(template, size, name))


def case_disk(template, size, name=None):
    """What making case `name` of `template` at `size` writes into the cases folder, for the disk guard: (MB, its
    folder, what needs it, with its verb): its mesh and the sets snappyHexMesh writes of its layers (diskguard.made_mb),
    from the cells it makes."""
    cases = config.settings()["cases"]
    return (diskguard.made_mb(TEMPLATES[template]["sizes"][size]["cells"]),
            os.path.join(cases, name) if name else cases, f"{name or 'the new case'}'s mesh needs")


def disk_of(template, size):
    """GET /disk/case: what making a case of `template` at `size` writes, as start's disk guard counts it: ((MB, the
    cases folder, what), None), or (None, the refusal start would give)."""
    why = problem(template, size)
    return (None, md_api._refuse(*why)) if why else (case_disk(template, size), None)


# --------------------------------------------------------------------------
# making a case (the job's command, and the CLI's)

class Status:
    """The marker file: what the case was made from (a template and its size, or the case it is a copy of: copyOf),
    and where the making is (the job's progress)."""

    def __init__(self, case, **origin):
        self.path = os.path.join(case, MARKER)
        self.doc = {"madeBy": "Mesh Doctor", **origin, "created": now(),
                    "state": "running", "step": "", "time": now(), "cells": None}

    def step(self, step):
        if step != self.doc["step"]:
            self.doc.update(step=step, time=now())
            self._write()

    def end(self, state, cells=None):
        self.doc.update(state=state, time=now(), cells=cells, **({"step": "done"} if state == "done" else {}))
        self._write()

    def _write(self):
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.doc, f, indent=1)
        os.replace(tmp, self.path)


class Watch:
    """Which step Allmesh is at: the newest log.<program> in the case, and snappyHexMesh's phase from its log."""

    def __init__(self, case):
        self.case, self.read, self.phase = case, 0, SNAPPY[-1][1]

    def step(self):
        has = lambda p: os.path.exists(os.path.join(self.case, "log." + p))
        for program in ("checkMesh", "snappyHexMesh", "blockMesh", "surfaceFeatures"):
            if has(program):
                return self._snappy() if program == "snappyHexMesh" else program
        return "geometry"

    def _snappy(self):
        try:
            with open(os.path.join(self.case, "log.snappyHexMesh"), "rb") as f:
                f.seek(self.read)
                new = f.read()
        except OSError:
            return self.phase
        whole = new[:new.rfind(b"\n") + 1]          # a line still being written is read next time
        self.read += len(whole)
        self.phase = next((step for line, step in SNAPPY if line in whole), self.phase)
        return self.phase


def _skip(src):
    def skip(folder, names):
        top = os.path.samefile(folder, src)
        return [n for n in names if n in SKIP or n.startswith(("log.", "processor"))
                or n.endswith((".stl", ".eMesh", ".foam", ".pyc")) or (top and n.replace(".", "", 1).isdigit())]
    return skip


def _results(src, case):
    """copy()'s ignore: in the case's own folder, the times past 0, the split, the logs and what function objects
    wrote; anywhere in it, Mesh Doctor's own files (a marker, a run's status) and a link round to a folder the copy
    is walking through, or to the copy (_round)."""
    into = os.path.realpath(case)

    def skip(folder, names):
        top = os.path.samefile(folder, src)
        walked = _walked(src, folder)
        return [n for n in names if n.startswith(".meshdoctor") or _round(os.path.join(folder, n), walked, into)
                or (top and (n in RESULTS or n.startswith(("log.", "processor")) or _later(n)))]
    return skip


def _walked(src, folder):
    """The real folders a walk from case `src` down to `folder` goes through: src's, and each one on the way."""
    path, out = src, [os.path.realpath(src)]
    rel = os.path.relpath(folder, src)
    for part in [] if rel == os.curdir else rel.split(os.sep):
        path = os.path.join(path, part)
        out.append(os.path.realpath(path))
    return out


def _round(path, walked, into):
    """Is `path` a link round to one of the `walked` folders or a folder holding one (again -> ., up -> .., the cases
    folder), or to the copy (`into`), a folder holding it or one in it?  copytree follows links, so the copy has files
    of its own a solve can't write through; it would follow these round and round, copying the case into itself
    some 40 levels deep, until the system says too many levels of links or the disk is full."""
    if not os.path.islink(path):
        return False
    to = os.path.realpath(path)

    def holds(a, b):                            # a is the folder b, or one b is in
        return b == a or b.startswith(a.rstrip(os.sep) + os.sep)
    return any(holds(to, w) for w in walked) or holds(to, into) or holds(into, to)


def _later(name):
    """Is this the name of a time folder past 0, a written result?"""
    try:
        return float(name) > 0
    except ValueError:
        return False


def copy(src, case):
    """Copy case `src`'s mesh and settings, not its results, into the new folder `case` (its marker is in it): the
    copy's cell count.  Its initial fields are its 0 folder, or 0.orig when it has no 0, as its Allrun would copy."""
    shutil.copytree(src, case, ignore=_results(src, case), dirs_exist_ok=True, ignore_dangling_symlinks=True)
    zero, orig = os.path.join(case, "0"), os.path.join(case, "0.orig")
    if not os.path.isdir(zero) and os.path.isdir(orig):
        shutil.copytree(orig, zero)
    return ramguard.mesh_cells(case)


def copy_size(src, case=None):
    """The bytes copy() writes copying case `src` into the new folder `case` (by default one in the same folder that
    no case can be named, for a copy not yet named): what it copies, links followed as it follows them, and 0.orig
    once more when there's no 0, which it copies to 0 too."""
    case = case or os.path.join(os.path.dirname(os.path.abspath(src)), ".meshdoctor-copy")
    total = diskguard.size(src, _results(src, case))
    zero, orig = os.path.join(src, "0"), os.path.join(src, "0.orig")
    if not os.path.isdir(zero) and os.path.isdir(orig):
        total += diskguard.size(orig)
    return total


def _blocks(case, old, new):
    """Set the background mesh's blocks in system/blockMeshDict (the size); False if the template's aren't there."""
    path = os.path.join(case, "system", "blockMeshDict")
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if text.count(old) != 1:
        return False
    with open(path, "w", encoding="utf-8") as f:
        f.write(text.replace(old, new))
    return True


def _sub(case, rel, pattern, fn):
    """Replace the one match of `pattern` (by lines) in the case's file `rel` with fn(match); False if it isn't there
    once."""
    path = os.path.join(case, rel)
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if len(re.findall(pattern, text, re.M)) != 1:
        return False
    with open(path, "w", encoding="utf-8") as f:
        f.write(re.sub(pattern, fn, text, count=1, flags=re.M))
    return True


def _z(v):
    return f"{v:.3f}".rstrip("0").rstrip(".")


def _entry(key, value, comment):
    """A line of initial/conditions as the template writes it: key, value; and its comment at column 28."""
    return f"{key:<16}{(value + ';').ljust(11)} // {comment}"


def wing_box(clearance, aoa):
    """The z range of the wheel and wing case's level-4 box around the wing and its ground gap, in m, for a clearance
    in m and an angle in degrees: from under half the gap (at most 0.02) to 0.06 above the trailing edge's height
    (the wing's thickness and a margin), 0.02 to 0.14 for the template's own."""
    zmin = min(0.02, math.floor(clearance / 2 / 0.005 + 1e-9) * 0.005)
    zmax = math.ceil((clearance + WING_CHORD * math.sin(math.radians(aoa)) + 0.06) / 0.01 - 1e-9) * 0.01
    return round(zmin, 3), round(zmax, 2)


def wheel_wing(case, v):
    """A wheel and wing case's settings `v` (all of them) into its files: the speed into initial/conditions (the
    free stream, its turbulence, and the wheel's rotation over its rolling radius), the wheel's centre into initial/U,
    and the box around the wing and its ground gap into system/snappyHexMeshDict; the template's own values give its
    files as they are.  Allmesh's arguments for make_wheel_wing.py (in m), or None where a file hasn't the template's
    line."""
    u, aoa, clear, sink = v["speed"], v["aoa"], v["clearance"] / 1000, v["sink"] / 1000
    k = 1.5 * (0.005 * u) ** 2                  # 0.5 % turbulence intensity
    omega = math.sqrt(k) / (0.09 ** 0.25 * 0.1)  # over a 0.1 m length scale
    rolling = WHEEL_R - sink
    zmin, zmax = wing_box(clear, aoa)
    edits = [
        ("initial/conditions", r"^Uinf\b.*$",
         lambda m: _entry("Uinf", f"(-{_g(u)} 0 0)", f"car speed {_g(u)} m/s: the air flows toward -x")),
        ("initial/conditions", r"^kInf\b.*$",
         lambda m: _entry("kInf", f"{k:.2g}", f"0.5 % turbulence intensity: k = 1.5 (0.005 * {_g(u)})^2")),
        ("initial/conditions", r"^omegaInf\b.*$",
         lambda m: _entry("omegaInf", f"{omega:.2g}", "k^0.5 / (Cmu^0.25 * 0.1 m)")),
        ("initial/conditions", r"^omegaWheel\b.*$",
         lambda m: _entry("omegaWheel", f"{u / rolling:.2f}", f"wheel rotation, rad/s = {_g(u)} / {rolling:.6g} "
                                                               "(centre height = rolling radius)")),
        ("initial/U", r"^(\s*origin\s+)\([^)]*\)", lambda m: f"{m.group(1)}(0 {_g(WHEEL_Y)} {rolling:.6g})"),
        ("system/snappyHexMeshDict",
         r"^(\s*wingZone\s*\{\s*type box;\s*min \(\S+ \S+ )\S+(\);\s*max \(\S+ \S+ )\S+(\);)",
         lambda m: f"{m.group(1)}{_z(zmin)}{m.group(2)}{_z(zmax)}{m.group(3)}"),
    ]
    for rel, pattern, fn in edits:
        if not _sub(case, rel, pattern, fn):
            return None
    return ["--aoa", _g(aoa), "--clearance", _g(clear), "--sink", _g(sink)]


APPLY = {"wheel-wing": wheel_wing}      # each template with settings: what puts them into a copy of it


def _say(text):
    print(text, flush=True)


def make(template, name, size, replace=False, settings=None):
    """Copy the template into <cases>/<name>, set its size and settings, and run its Allmesh; 0 when the case has its
    mesh."""
    t, s = TEMPLATES[template], TEMPLATES[template]["sizes"][size]
    cases = config.settings()["cases"]
    case = os.path.join(cases, name)
    why = refusal(name, replace)
    if why:
        _say(why[1])
        return 1
    if os.path.lexists(case):
        _say(f"replacing {name}, which a template made here before")
        shutil.rmtree(case)
    os.makedirs(cases, exist_ok=True)
    try:
        os.mkdir(case)
    except FileExistsError:
        _say(f"a case named {name} exists already; pick another name")
        return 1
    status = Status(case, template=template, size=size, **made_with(template, settings))

    def stop(sig, frame):                       # cancelled: say so in the marker, then end as the signal would
        status.end("cancelled")
        sys.exit(128 + sig)
    before = signal.getsignal(signal.SIGTERM)
    signal.signal(signal.SIGTERM, stop)
    try:
        why = build(case, name, t, s, status)
        if why:
            _say(why)
        return 1 if why else 0
    except KeyboardInterrupt:
        status.end("cancelled")
        _say("stopped")
        return 130
    finally:
        signal.signal(signal.SIGTERM, signal.SIG_DFL if before is None else before)


def build(case, name, t, s, status):
    """make()'s work in the new folder, and a solve job's with a template (solve.py): the copy, its size, then Allmesh,
    which `status` follows (the marker; for a solve, the marker and the run's status file).  None once the case has
    its mesh, else why not, naming no folders."""
    status.step("copying")
    template, values = status.doc["template"], status.doc.get("settings") or {}
    differ = settings_text(template, values)
    _say(f"{name}: the {t['label']} template, {s['label'].lower()} mesh (about {s['cells']:,} cells)"
         + (f"; {differ}" if differ else ""))
    src = os.path.join(EXAMPLES, template)
    shutil.copytree(src, case, ignore=_skip(src), dirs_exist_ok=True)
    if s["blocks"] and not _blocks(case, t["blocks"], s["blocks"]):
        status.end("failed")
        return f"the template's system/blockMeshDict has no {t['blocks']} blocks to resize"
    args = []
    if differ:                                  # the template's own values: its files as they are
        args = APPLY[template](case, values)
        if args is None:
            status.end("failed")
            return "the template's files haven't the lines its settings change"
    status.step("geometry")
    bashrc = shlex.quote(config.settings()["bashrc"])
    allmesh = " ".join(["exec sh ./Allmesh", *(shlex.quote(a) for a in args)])
    p = subprocess.Popen(["bash", "-c", f"source {bashrc} >/dev/null 2>&1; "
                          f"[ -n \"$WM_PROJECT_DIR\" ] || exit 2; {allmesh}"], cwd=case, stdin=subprocess.DEVNULL)
    watch = Watch(case)
    while True:
        try:
            rc = p.wait(timeout=POLL_S)
            break
        except subprocess.TimeoutExpired:
            status.step(watch.step())
    cells = ramguard.mesh_cells(case)
    if rc != 0 or not cells:
        at = watch.step()
        status.step(at)                         # where it failed, which a quick Allmesh ends before a poll sees
        status.end("failed")
        if at != "geometry":
            program = at.split(":")[0]
            return f"the mesh failed at {program}: see log.{program} in the case's folder"
        if rc == 2:
            return f"OpenFOAM's environment didn't load: check the bashrc setting ({prog.name()} config)"
        return "the mesh failed while making the geometry: see the job's log"
    status.end("done", cells)
    _say(f"{name}: {cells:,} cells, ready in the cases folder")
    return None


def _print_templates():
    _say(f"Templates ({prog.name()} new <template> <name> [--size S] [--<setting> V ...]):")
    for t in listing():
        _say(f"\n  {t['name']}: {t['label']}. {t['about']}")
        for s in t["sizes"]:
            mark = " (the default)" if s["name"] == t["size"] else ""
            _say(f"    --size {s['name']:<7} about {s['cells']:,} cells{mark}: {s['about']}")
        for d in t["settings"]:
            _say(f"    --{d['name']:<12} {_range(d)} (its own: {_with(d['default'], d['unit'])}): {d['about']}")


def main(argv):
    job = argv[:1] == ["make"]
    args = argv[1:] if job else argv
    if not args:
        _print_templates()
        return 0
    if args[0] in ("-h", "--help") or len(args) < 2:
        print(prog.text(__doc__))
        return 0 if args[:1] in (["-h"], ["--help"]) else 2
    template, name, rest = args[0], args[1], args[2:]
    replace = "--replace" in rest
    size = rest[rest.index("--size") + 1] if "--size" in rest[:-1] else TEMPLATES.get(template, {}).get("size", "")
    try:
        settings = parse_settings(template, rest) if found(template) else {}
    except ValueError as e:
        sys.exit(str(e))
    why = problem(template, size, settings) or refusal(name, replace)
    if why:
        sys.exit(why[1])
    if not job:                                 # a job's memory and disk were checked at its admission (jobs.submit)
        ok, msg = ramguard.check_cells(TEMPLATES[template]["sizes"][size]["cells"], "mesh")
        if ok:
            ok, msg = diskguard.check(*case_disk(template, size, name))
        if not ok:
            sys.exit(msg)
    return make(template, name, size, replace, settings)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
