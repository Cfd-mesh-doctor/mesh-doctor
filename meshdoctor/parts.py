# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""Forces per part: where a solved case's drag and its downforce come from, part by part, worked out after its run.

A run's force function objects give the forces on the groups of walls set before it solved.  This works out the force
on each of its walls after the run, at a written time, so a breakdown needs nothing set before it: OpenFOAM's forces
function object on each wall patch, run by foamPostProcess in a throwaway shadow case of links to the case (as a yplus
job's), in parallel for a case split onto its processes.  A transient run's time with a mean flow (UMean and pMean,
written once its averaging is on) gives its mean forces: in the shadow, U and p are links to UMean and pMean, and
system/fvSolution a copy given a pressure reference, which pMean needs as it has no fixed value on any patch (the
forces don't use it); the pressure's forces are the mean's, and the friction's take the mean flow with the eddy
viscosity at that time, so they are near enough.

    python3 -m meshdoctor parts <case> [--time T] [--json] [-o parts.json]
    python3 -m meshdoctor parts <case> --set-groups groups.json        its grouping, kept for it
    python3 -m meshdoctor parts <case> --clear-groups                  back to the grouping guessed from its names

<case> is a case in the cases folder, or its folder; it is only read.  Its model is the walls its run's total force
group covers (its forces function object's patches: names, groups or patterns, as its pictures take them); the other
walls, as the ground, are listed with their forces but kept out of the model's total and its parts' shares.  A case
with no forces function object has every wall in its model but those named like a ground, a road or a tunnel.

The parts are the model's walls in groups: the case's own grouping, kept in the workspace
(<workspace>/.partgroups/<case>.json), each group a name and patterns on the walls' names (fnmatch, in any case:
model_fw* as Front wing), a wall taken by the first group with a pattern that fits it; else a grouping guessed from
common names (GUESS: fw or front wing as Front wing, wheel, tyre or rim as Wheels, and so on).  A wall no group takes
is a part of its own.  A new grouping needs no new OpenFOAM run: GET /api/v1/parts/{case} groups the walls' forces as
the grouping is then.

For each wall, each part and the model as a whole: its drag, its vertical force (downforce or lift, as the run's
results read the case: caseinfo.describe) and on a whole model its side force (positive to the car's left), each
split into the pressure's and the friction's (viscous), in N; for each part its share of the model's drag and of its
vertical force (where the model's is at least SHARE_MIN of its drag), and its CdA and ClA over q = 1/2 rho U^2.  The
sum over the model's walls is checked against the run's own total force group at that time, or for a mean flow
against its mean over the averaging, weighted by the time steps as the averaging weights them: a warning beyond CHECK
(CHECK_MEAN for a mean flow).  The web app starts the same as a `parts` job (POST /api/v1/jobs) on a case in the cases
folder, which writes it to <workspace>/.parts/<case>.json; GET /api/v1/parts/{case} answers it.
"""
import argparse, fnmatch, glob, json, os, re, shlex, shutil, sys, tempfile, time

import caseinfo, config, md_api, prog, ramguard, schema, tplan, transient, yplus

PKG = os.path.dirname(os.path.abspath(__file__))
FOLDER = ".parts"            # in the workspace: <case>.json, the forces a parts job worked out on each wall, and its log
GROUPINGS = ".partgroups"    # in the workspace: <case>.json, a case's grouping of its walls into parts
DICT = "parts.functions"     # in the shadow case: the forces function objects foamPostProcess runs there (its -dict)
OBJECT = "part%d"            # a wall's forces function object, by its place in the list: its postProcessing folder
REFERENCE = "\n    pRefCell        0;\n    pRefValue       0;\n"   # for a mean flow's p, in fvSolution's PIMPLE, SIMPLE
CHECK, CHECK_MEAN = 0.01, 0.05   # how far the model's walls' sum may be from the run's own total: an instant's, a mean's
SHARE_MIN = 0.05             # a share of the vertical force where the model's is at least 5 % of its drag
RHO_AIR = 1.225              # kg/m3: air at 15 °C at sea level, where the case gives no rhoInf
GROUPS_MAX, PATTERNS_MAX = 40, 100
GROUP_NAME = re.compile(r"[^\x00-\x1f\x7f]{1,60}")   # a part's name: printable text, at most 60 characters
PATTERN = re.compile(r"[\w.:+*?!\[\]-]{1,120}")      # a pattern on the walls' names: a patch name's characters, fnmatch's
OUTSIDE = re.compile(r"ground|road|tunnel|domain", re.I)     # walls kept out of a model no force function object names
SPLIT = re.compile(r"(?<=[a-z])(?=[A-Z0-9])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[A-Z])(?=[0-9])|(?<=[0-9])(?=[A-Za-z])")
# The parts a grouping is guessed with, in this order, each with the words or word pairs in a wall's name that make it
# that part (words(): model_FW_main is model fw main); the first that fits takes the wall.  A word of 4 letters or more
# fits a word it starts (wheel: wheelfl), one of 5 or more a word it is in (wheel: rearwheel).
GUESS = (
    ("Front wing", ("fw", "fwing", "frontwing", ("front", "wing"))),
    ("Rear wing", ("rw", "rwing", "rearwing", ("rear", "wing"), "drs")),
    ("Wheels", ("wheel", "tyre", "tyres", "tire", "tires", "rim", "rims", "hub", "hubs")),
    ("Floor", ("floor", "diffuser", "undertray", ("under", "tray"), "splitter", "plank", "skid")),
    ("Sidepods", ("sidepod", ("side", "pod"), ("side", "pods"), "radiator", "rad")),
    ("Nose", ("nose",)),
    ("Driver", ("driver", "helmet", "head")),
    ("Suspension", ("suspension", "wishbone", "aarm", ("a", "arm"), "pushrod", "pullrod", "tierod", ("push", "rod"),
                    ("pull", "rod"), ("tie", "rod"), "upright", "damper")),
    ("Wings", ("wing", "flap", "endplate", "gurney")),
    ("Body", ("body", "chassis", "monocoque", "tub", "cockpit", ("engine", "cover"))),
)


def _sig(v, digits=6):
    """v to `digits` significant figures (a zero without its sign); None stays None."""
    if v is None:
        return None
    v = float(f"{v:.{digits}g}")
    return 0.0 if v == 0 else v


# ---- the grouping -------------------------------------------------------------------------------------------------
def words(name):
    """A wall's name as lower-case words: model_FW_main, modelFWMain and model-fw-main all give model fw main."""
    return re.sub(r"[^a-z0-9]+", " ", SPLIT.sub(" ", name).lower()).split()


def _fits(key, ws):
    if isinstance(key, tuple):                       # a pair: both words, one after the other
        return any(ws[i:i + len(key)] == list(key) for i in range(len(ws)))
    return any(w == key or (len(key) >= 4 and w.startswith(key)) or (len(key) >= 5 and key in w) for w in ws)


def guess(walls):
    """A grouping of these walls guessed from their names (GUESS): [{"name", "patterns"}] of the parts that take any,
    in GUESS's order, each with the names of the walls it takes as its patterns."""
    out, taken = [], set()
    for part, keys in GUESS:
        mine = [w for w in walls if w not in taken and any(_fits(k, words(w)) for k in keys)]
        if mine:
            out.append({"name": part, "patterns": mine})
            taken.update(mine)
    return out


def grouped(walls, grouping):
    """[(name, patterns, its walls)]: each group of the grouping with the walls it takes (each wall the first group's
    with a pattern that fits its name: fnmatch, in any case), then each wall none takes, alone, in the walls' order."""
    taken, out = set(), []
    for g in grouping:
        mine = [w for w in walls if w not in taken and any(fnmatch.fnmatchcase(w.lower(), p.lower())
                                                           for p in g["patterns"])]
        taken.update(mine)
        out.append((g["name"], list(g["patterns"]), mine))
    names = {g["name"].lower() for g in grouping}
    return out + [(w + " (wall)" if w.lower() in names else w, [w], [w]) for w in walls if w not in taken]


def check_grouping(body):
    """(the grouping, None) from a request's body, {"groups": [{"name", "patterns"}, ...]}; or (None, why not)."""
    if not isinstance(body, dict) or set(body) != {"groups"} or not isinstance(body["groups"], list):
        return None, 'send the grouping as {"groups": [{"name": ..., "patterns": [...]}, ...]}'
    groups = body["groups"]
    if not 1 <= len(groups) <= GROUPS_MAX:
        return None, f"give from 1 to {GROUPS_MAX} groups"
    out, seen = [], set()
    for g in groups:
        if not isinstance(g, dict) or set(g) != {"name", "patterns"}:
            return None, "each group is a name and its patterns"
        name, pats = g["name"], g["patterns"]
        if not isinstance(name, str) or not GROUP_NAME.fullmatch(name) or name.strip() != name:
            return None, "a group's name is 1 to 60 characters of text, with no space at either end"
        if name.lower() in seen:
            return None, f"two groups are named {name}"
        seen.add(name.lower())
        if not isinstance(pats, list) or not 1 <= len(pats) <= PATTERNS_MAX or \
                not all(isinstance(p, str) and PATTERN.fullmatch(p) for p in pats):
            return None, (f"{name}: give 1 to {PATTERNS_MAX} patterns, each a wall's name or a pattern on the walls' "
                          "names (* for any characters, ? for one)")
        out.append({"name": name, "patterns": list(dict.fromkeys(pats))})
    return out, None


def grouping_file(name):
    return os.path.join(config.settings()["workspace"], GROUPINGS, name + ".json")


def grouping(name):
    """Case `name`'s grouping as set, [{"name", "patterns"}], or None while it has none (or one this can't read)."""
    if not md_api.SAFE.match(name or ""):
        return None
    try:
        with open(grouping_file(name), encoding="utf-8") as f:
            got, why = check_grouping(json.load(f))
    except (OSError, ValueError):
        return None
    return got if why is None else None


def set_grouping(name, body):
    """POST /parts/{case}/groups: ({"case", "groups"} as kept, None), or (None, (code, message)).  The case is only
    read: the grouping goes in the workspace, whole (written, then moved into place), in place of any before it."""
    import balance
    _, why = balance._case(name)
    if why:
        return None, why
    groups, bad = check_grouping(body)
    if bad:
        return None, ("bad-request", bad)
    ws = config.settings()["workspace"]
    config.ensure_workspace(ws)
    os.makedirs(os.path.join(ws, GROUPINGS), mode=0o700, exist_ok=True)
    path = grouping_file(name)
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"groups": groups}, f)
    os.replace(tmp, path)
    return {"case": name, "groups": groups}, None


def clear_grouping(name):
    """POST /parts/{case}/groups/delete: ({"case", "deleted": whether it had one}, None), or (None, (code, message)):
    its parts are then guessed from its walls' names."""
    if not md_api.SAFE.match(name):
        return None, ("bad-request", "bad case name")
    try:
        os.remove(grouping_file(name))
        return {"case": name, "deleted": True}, None
    except FileNotFoundError:
        return {"case": name, "deleted": False}, None


# ---- forces -------------------------------------------------------------------------------------------------------
def along(F, d, whole):
    """Force vector F as {"drag", "vertical", "side"} in the case's axes (d: caseinfo.describe's): the side force, to
    the car's left (balance.frame), on a whole model only."""
    import balance
    left = balance.frame(d)[2]
    return {"drag": d["flowSign"] * F[d["flowAxis"]], "vertical": d["upSign"] * F[d["upAxis"]],
            "side": sum(F[i] * left[i] for i in range(3)) if whole else None}


def _rounded(f):
    return {k: _sig(v) for k, v in f.items()}


def total_of(patches, whole):
    """The sum of these walls' forces: {"drag", "vertical", "side", "pressure", "viscous"}."""
    def add(rows):
        return {"drag": _sig(sum(r["drag"] for r in rows)), "vertical": _sig(sum(r["vertical"] for r in rows)),
                "side": _sig(sum(r["side"] for r in rows)) if whole else None}
    return {**add(patches), "pressure": add([p["pressure"] for p in patches]),
            "viscous": add([p["viscous"] for p in patches])}


def shares(f, total, q):
    """A part's {"dragShare", "verticalShare", "CdA", "ClA"}: its shares of the model's total, the vertical's where the
    model's vertical force is at least SHARE_MIN of its drag; its coefficients where q is known."""
    td, tv = total["drag"], total["vertical"]
    return {"dragShare": _sig(f["drag"] / td, 4) if td else None,
            "verticalShare": _sig(f["vertical"] / tv, 4) if tv and abs(tv) >= SHARE_MIN * abs(td) else None,
            "CdA": _sig(f["drag"] / q) if q else None, "ClA": _sig(f["vertical"] / q) if q else None}


def regroup(doc, sets=None):
    """The doc with its parts (groups) from its model's walls, grouped as `sets` (a case's own grouping) or as guessed
    from their names."""
    model = [p for p in doc["patches"] if p["model"]]
    names = [p["name"] for p in model]
    by = {p["name"]: p for p in model}
    whole = doc["axes"]["whole"]
    groups = []
    for name, pats, mine in grouped(names, sets or guess(names)):
        f = total_of([by[w] for w in mine], whole)
        groups.append({"name": name, "patterns": pats, "patches": mine, **f, **shares(f, doc["total"], doc["q"])})
    return dict(doc, grouping="set" if sets else "guessed", groups=groups)


def functions(walls, rho):
    """The functions file foamPostProcess reads with -dict: a forces function object on each wall (OBJECT, by its
    place), its patch named as it is (a name, never a pattern, unquoted), its moments about the origin."""
    out = ["FoamFile\n{\n    format      ascii;\n    class       dictionary;\n    object      functions;\n}\n\n"]
    for i, w in enumerate(walls):
        out.append(f"{OBJECT % i}\n{{\n    type            forces;\n    libs            (\"libforces.so\");\n"
                   f"    patches         ({w});\n    rho             rhoInf;\n    rhoInf          {rho!r};\n"
                   "    CofR            (0 0 0);\n    log             no;\n}\n\n")
    return "".join(out)


def mean_pressure(case, into, roots, t):
    """For a mean flow, after yplus.shadow (U a link to UMean): p in each root of the shadow a link to its pMean, and
    the shadow's system a folder of links to the case's files but fvSolution, a copy with a pressure reference
    (REFERENCE) just inside its PIMPLE and SIMPLE dictionaries, where their own entries come after it and win: pMean
    has no fixed value on any patch, and the solver won't read a p without a reference (the forces don't use it)."""
    for root in roots:
        d = os.path.join(root, t)
        names = os.listdir(d)
        for name in names:
            if name in ("p", "p.gz"):
                os.remove(os.path.join(d, name))           # a link the shadow made
        for name in names:
            if name in ("pMean", "pMean.gz"):
                os.symlink(os.readlink(os.path.join(d, name)), os.path.join(d, "p" + name[5:]))
    system, src = os.path.join(into, "system"), os.path.join(case, "system")
    os.remove(system)                                       # the shadow's link to the case's system: the link alone
    os.makedirs(system)
    for name in sorted(os.listdir(src)):
        if name != "fvSolution":
            os.symlink(os.path.join(src, name), os.path.join(system, name))
    text = transient.read(os.path.join(src, "fvSolution"))
    for algorithm in ("PIMPLE", "SIMPLE"):
        span = transient.block(text, algorithm)
        if span:
            inside = transient.blank(text).index("{", span[0]) + 1
            text = text[:inside] + REFERENCE + text[inside:]
    with open(os.path.join(system, "fvSolution"), "w", encoding="utf-8") as f:
        f.write(text)


def run(into, t, nproc, solver):
    """foamPostProcess at time t in the shadow case, with the forces function objects of its functions file (DICT):
    (exit code, its log)."""
    import abtest                      # sh(): runs under the OpenFOAM environment from config.py
    par, flag = (f"mpirun --oversubscribe -np {nproc} ", "-parallel ") if nproc > 1 else ("", "")
    cmd = f"{par}foamPostProcess {flag}-solver {solver} -dict {shlex.quote(os.path.join(into, DICT))} -time {t}"
    r = abtest.sh(cmd, os.path.join(into, "log.foamPostProcess"), into)
    return r["exit"], os.path.join(into, r["log"])


def forces_in(path):
    """(pressure, viscous): the force vectors on the last line of a forces.dat OpenFOAM's forces function object wrote
    (its forces, pressure then viscous and maybe porous, then its moments), or of a force.dat in columns (total_x,
    pressure_x, viscous_x, porous_x ...); a porous force is counted with the pressure's.  ValueError without one."""
    cols, last = None, None
    for line in caseinfo.read_text(path).splitlines():
        if line.startswith("#"):
            head = line[1:].split()
            if "pressure_x" in head:
                cols = head
        elif line.strip():
            last = line
    if last is None:
        raise ValueError(f"{os.path.basename(path)} has no forces in it")
    if cols:
        v = last.split()
        try:
            def get(k):
                return [float(v[cols.index(f"{k}_{a}")]) for a in "xyz"] if f"{k}_x" in cols else [0.0] * 3
            p, vis, por = get("pressure"), get("viscous"), get("porous")
        except (ValueError, IndexError):
            raise ValueError(f"{os.path.basename(path)}'s last line isn't its forces") from None
        return tuple(a + b for a, b in zip(p, por)), tuple(vis)
    m = caseinfo.LINE.match(last)
    try:
        vs = [[float(x) for x in s.split()] for s in caseinfo.INNER.findall(m.group(2))] if m else []
    except ValueError:
        vs = []
    if len(vs) not in (2, 3, 4, 6) or any(len(x) != 3 for x in vs):
        raise ValueError(f"{os.path.basename(path)}'s last line isn't its forces")
    half = len(vs) // 2 if len(vs) in (4, 6) else len(vs)
    pressure = [a + b for a, b in zip(vs[0], vs[2])] if half == 3 else vs[0]
    return tuple(pressure), tuple(vs[1])


def fatal(log):
    """What OpenFOAM's first FOAM FATAL error in a log says, its lines up to the file or function it names, or None:
    foamPostProcess goes on (and ends with 0) when the solver it is given can't read the case."""
    text = caseinfo.read_text(log) if os.path.isfile(log) else ""
    at = text.find("FOAM FATAL")
    if at < 0:
        return None
    said = []
    for line in text[at:].splitlines()[1:]:
        line = line.strip()
        if line.startswith(("file:", "From ", "in file", "End")) or (said and not line):
            break
        if line:
            said.append(line)
    return " ".join(said) or None


def read_all(into, n, log=None):
    """[(pressure, viscous)] of each of the n walls, from the files their function objects wrote in the shadow; a
    RuntimeError with OpenFOAM's own error (in its log) where they wrote none."""
    out = []
    for i in range(n):
        found = sorted(glob.glob(os.path.join(into, "postProcessing", OBJECT % i, "*", "force*.dat")))
        if not found:
            why = fatal(log) if log else None
            raise RuntimeError(f"foamPostProcess wrote no forces for wall {i + 1} of {n}"
                               + (f": {why}" if why else ""))
        out.append(forces_in(found[-1]))
    return out


def against(frc, d, t, began, got, whole):
    """The run's own total force group (d["total"]) at time t, or with `began` its mean over (began, t] weighted by
    its time steps, beside `got` (the model's walls' sum): {"group", "over", "from", "drag", "vertical", "off"}, off
    the larger of the drag's and the vertical force's differences over the larger of the two; None where its history
    doesn't reach t (or has no group)."""
    F = frc.get(d.get("total") or "")
    if not F or not F["Time"]:
        return None
    T, keys = float(t), ("Fx", "Fy", "Fz")
    near = 1e-9 * max(1.0, abs(T))
    if began is None:
        at = [i for i, ti in enumerate(F["Time"]) if abs(ti - T) <= near]
        if not at:
            return None
        vec = [F[k][at[-1]] for k in keys]
    else:
        rows = [i for i, ti in enumerate(F["Time"]) if began < ti <= T + near]
        if not rows or abs(F["Time"][rows[-1]] - T) > near:
            return None
        weights, prev = [], began
        for i in rows:
            weights.append(F["Time"][i] - prev)
            prev = F["Time"][i]
        span = sum(weights)
        if span <= 0:
            return None
        vec = [sum(F[k][i] * w for i, w in zip(rows, weights)) / span for k in keys]
    run = along(vec, d, whole)
    scale = max(abs(run["drag"]), abs(run["vertical"]))
    off = max(abs(got["drag"] - run["drag"]), abs(got["vertical"] - run["vertical"])) / scale if scale else None
    return {"group": d["total"], "over": "time" if began is None else "mean", "from": began,
            "drag": _sig(run["drag"]), "vertical": _sig(run["vertical"]), "off": _sig(off, 3)}


def _names(xs):
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


def model_walls(case, d, dec, walls):
    """(the walls of its model, how they were found: "forces" (the patches of its force function objects, as its
    pictures take them) or "walls" (every wall but those named like a ground, a road or a tunnel), what named them)."""
    import pictures
    total = d["total"] if d else None
    names = pictures.named(case, total)
    if names:
        found = pictures.walls(case, total, split=dec)
        model = [w for w in walls if w in found]
        if model:
            return model, "forces", names
    return [w for w in walls if not OUTSIDE.search(w)], "walls", []


def of_case(case, t=None, name=None, keep=None, sets=None):
    """The forces on each wall of case folder `case` (only read) at time t (default: its latest result), as a dict in
    the parts schema, grouped as `sets` (a grouping; default: guessed).  keep: a folder to leave the shadow case in
    (for debugging); by default it is removed."""
    import pictures, results
    case = os.path.abspath(case)
    name = name or os.path.basename(os.path.normpath(case))
    if t is None:
        t, dec = tplan.latest_time(case)
        if t is None:
            raise ValueError(f"{name} has no solved result to work out forces per part from (a written time with its "
                             "face flux, phi): solve it first")
    else:
        if not tplan.TIME_DIR.match(t):          # it goes on foamPostProcess's command line
            raise ValueError(f"not a time: {t!r}")
        procs = tplan._procs(case)
        dec = bool(procs) and bool(tplan._field(os.path.join(procs[0], t), "phi"))
        if not dec and not tplan._field(os.path.join(case, t), "phi"):
            raise ValueError(f"{name} has no result at time {t} (its face flux, phi)")
    root = tplan._procs(case)[0] if dec else case
    at = os.path.join(root, t)
    if not tplan._field(at, "U") or not tplan._field(at, "p"):
        raise ValueError(f"{name} has no flow (U and p) at time {t}")
    mean = bool(tplan._field(at, "UMean")) and bool(tplan._field(at, "pMean"))
    solver = yplus.solver_of(case)
    if solver != "incompressibleFluid":
        raise ValueError(f"forces per part are worked out for an incompressible run (incompressibleFluid); {name}'s "
                         f"solver is {solver}")
    patches = pictures.boundary(case, os.path.basename(root) if dec else None)
    walls = [p for p, (ty, _) in patches.items() if ty == "wall"]
    if not walls:
        raise ValueError(f"{name} has no walls (patches of type wall in its mesh's boundary file)")
    frc = caseinfo.parse_forces(case)
    d = caseinfo.describe(case, frc) if frc else None
    model, how, named = model_walls(case, d, dec, walls)
    if not model:
        raise ValueError(f"{name} has no walls of a model: its walls ({_names(walls)}) are named like a ground, a road "
                         "or a tunnel, and no forces function object names its model")
    odd = [w for w in walls if not yplus.SAFE_PATCH.fullmatch(w)]
    todo = [w for w in walls if w not in odd]
    fo = results.function_objects(case).get(d["total"]) if d else None
    rho = (fo or {}).get("rhoInf") or caseinfo.rho_inf(case)
    rho_from = "case" if rho else "air"
    rho = rho or RHO_AIR
    began = transient.average_from(at, float(t)) if mean else None
    ok, msg = ramguard.check(case, "post")
    if not ok:
        raise MemoryError(msg)
    into = keep or tempfile.mkdtemp(prefix="meshdoctor_parts_")
    t0 = time.time()
    try:
        roots = yplus.shadow(case, t, dec, into, mean)          # with mean, U a link to UMean
        if mean:
            mean_pressure(case, into, roots, t)
        with open(os.path.join(into, DICT), "w") as f:
            f.write(functions(todo, rho))
        code, log = run(into, t, len(roots), solver)
        if code != 0:
            tail = (caseinfo.read_text(log) or "").strip().splitlines()[-6:]
            raise RuntimeError("foamPostProcess failed (exit %d): %s" % (code, " / ".join(tail)))
        got = read_all(into, len(todo), log)
    finally:
        if not keep:
            shutil.rmtree(into, ignore_errors=True)
    sym = results.symmetry_planes(case)
    whole = len(sym) != 1
    vec = [sum(p[k] + v[k] for (p, v), w in zip(got, todo) if w in model) for k in range(3)]
    if d is None:                                # no force history: its axes from 0/U and the walls' own sum
        d = caseinfo.describe(case, {"walls": {"Time": [float(t)], "Fx": [vec[0]], "Fy": [vec[1]], "Fz": [vec[2]]}})
        d["total"] = None
    rows = []
    for w, (p, v) in zip(todo, got):
        rows.append({"name": w, "model": w in model, **_rounded(along([a + b for a, b in zip(p, v)], d, whole)),
                     "pressure": _rounded(along(p, d, whole)), "viscous": _rounded(along(v, d, whole))})
    total = total_of([r for r in rows if r["model"]], whole)
    uinf = d["Uinf"]
    q = 0.5 * rho * uinf * uinf if uinf else None
    total.update(CdA=_sig(total["drag"] / q) if q else None, ClA=_sig(total["vertical"] / q) if q else None)
    check = against(frc, d, t, began, total, whole) if d.get("total") and how == "forces" else None
    warnings, notes = [], []
    if check and check["off"] is not None and check["off"] > (CHECK_MEAN if mean else CHECK):
        warnings.append(f"The model's walls add up to {check['off'] * 100:.1f} % off its run's own total "
                        f"({check['group']}) {'over its averaging' if mean else f'at {t}'}: its total may cover other "
                        "walls than these, or a different part of them.")
    if len(sym) == 1:
        warnings.append(f"Its mesh has a symmetry plane ({sym[0]}): if it is half a model, its forces, CdA and ClA are "
                        "for the half, so double them for the whole; its shares are as they are.")
    unsteady = caseinfo.transient(case)
    if mean:
        notes.append(f"From the mean flow (UMean and pMean) at {t} s"
                     + (f", averaged from {began:g} s" if began is not None else "")
                     + f": the pressure's forces are the mean's; the friction's take the mean flow with the eddy "
                       f"viscosity at {t} s, so they are near, not exact.")
    elif unsteady:
        notes.append(f"At {t} s, one instant of a transient run: its forces swing about their mean, which its results "
                     "average.")
    else:
        notes.append(f"At iteration {t}, the run's latest written: its results average its forces over a window, so "
                     "their totals differ from these by how much they swing.")
    outside = [r["name"] for r in rows if not r["model"]]
    if outside:
        notes.append(f"Not of the model: {_names(outside)}, "
                     + (f"which its total force group ({d['total']}) doesn't cover" if how == "forces" and d["total"]
                        else "which its force function objects don't name" if how == "forces"
                        else "named like a ground, a road or a tunnel")
                     + ": listed, not counted in its total or its parts' shares.")
    if how == "walls":
        notes.append("No forces function object names its model, so its model is every wall but those named like a "
                     "ground, a road or a tunnel.")
    if rho_from == "air":
        notes.append(f"No rhoInf in its settings: its forces in N are for air at 15 °C ({RHO_AIR:g} kg/m3); the "
                     "shares, CdA and ClA don't depend on it.")
    if odd:
        notes.append(f"Not worked out: {_names(odd)}, {'a name' if len(odd) == 1 else 'names'} that can't go in a "
                     "forces function object as it is.")
    doc = {"case": name, "time": t, "flow": "mean" if mean else "instant", "decomposed": dec,
           "processors": len(roots) if dec else 1, "solver": solver,
           "axes": {"flow": ("-" if d["flowSign"] < 0 else "+") + "xyz"[d["flowAxis"]], "up": "xyz"[d["upAxis"]],
                    "vertical": d["vertical"], "whole": whole},
           "Uinf": _sig(uinf), "rho": rho, "rhoFrom": rho_from, "q": _sig(q),
           "model": {"how": how, "names": named}, "patches": rows, "total": total, "run": check,
           "warnings": warnings, "notes": notes, "seconds": round(time.time() - t0, 1)}
    return schema.stamp(regroup(doc, sets), "parts")


def _pct(x):
    return "" if x is None else f"{x * 100:.0f} %"


def text(doc):
    """A case's forces per part as lines of text."""
    flow = " (its mean flow)" if doc["flow"] == "mean" else ""
    vert = doc["axes"]["vertical"]
    how = "as set" if doc["grouping"] == "set" else "guessed from its walls' names"
    lines = [f"{doc['case']}: forces per part at time {doc['time']}{flow}, in N; its parts {how}"]
    width = max([len(g["name"]) for g in doc["groups"]] + [5])
    lines.append(f"  {'':<{width}} {'drag':>10} {'share':>6} {vert:>10} {'share':>6} {'CdA':>8} {'ClA':>8}")

    def row(label, f, sh):
        return (f"  {label:<{width}} {f['drag']:>10.4g} {_pct(sh.get('dragShare')):>6} {f['vertical']:>10.4g} "
                f"{_pct(sh.get('verticalShare')):>6} {'' if f.get('CdA') is None else format(f['CdA'], '.4g'):>8} "
                f"{'' if f.get('ClA') is None else format(f['ClA'], '.4g'):>8}")
    for g in doc["groups"]:
        lines.append(row(g["name"], g, g) + ("" if g["patches"] else "  (takes no wall)"))
    lines.append(row("Model", doc["total"], {}))
    for r in doc["patches"]:
        if not r["model"]:
            lines.append(f"  {r['name']} (not of the model): drag {r['drag']:.4g}, {vert} {r['vertical']:.4g}")
    c = doc["run"]
    if c:
        lines.append(f"  The run's own total ({c['group']}{', its mean' if c['over'] == 'mean' else ''}): drag "
                     f"{c['drag']:.4g}, {vert} {c['vertical']:.4g}"
                     + ("" if c["off"] is None else f", {c['off'] * 100:.2f} % off"))
    lines += [f"  ! {x}" for x in doc["warnings"]] + [f"  {x}" for x in doc["notes"]]
    return "\n".join(lines)


# ---- the job ----------------------------------------------------------------------------------------------------
def out_file(name):
    return os.path.join(config.settings()["workspace"], FOLDER, name + ".json")


def refusal(name):
    """Why the forces per part of case `name` can't be worked out now, as (code, message) with no paths, or None."""
    if not md_api.SAFE.match(name):
        return "bad-request", "bad case name"
    case = tplan._case(name)
    if case is None:
        return "not-found", f"no case {name} in the cases folder"
    if tplan.latest_time(case)[0] is None:
        return "not-ready", (f"{name} has no solved result to work out forces per part from (a written time with its "
                             "face flux, phi): solve it first")
    solver = yplus.solver_of(case)
    if solver != "incompressibleFluid":
        return "not-ready", (f"forces per part are worked out for an incompressible run (incompressibleFluid); "
                             f"{name}'s solver is {solver}")
    return None


def start(name):
    """Start a parts job (POST /jobs, kind "parts"): the job, or a refusal, as md_api's other starts answer.  It works
    from the case's latest result, only reads the case, and writes to <workspace>/.parts/<name>.json; what it worked
    out before stays until the new one is whole."""
    why = refusal(name)
    if why:
        return md_api._refuse(*why)
    ws = config.settings()["workspace"]
    config.ensure_workspace(ws)
    os.makedirs(os.path.join(ws, FOLDER), mode=0o700, exist_ok=True)
    case = tplan._case(name)
    cmd = [sys.executable, os.path.join(PKG, "parts.py"), case, "-o", out_file(name)]
    return md_api._submit("parts", {"name": name}, name, cmd, log=f"{FOLDER}/{name}.log",
                          result=f"{FOLDER}/{name}.json", ram=(case, "post"))


def of(name):
    """GET /parts/{case}: (the forces per part a parts job worked out of case `name`, grouped as its grouping is now,
    None), or (None, (code, message))."""
    if not md_api.SAFE.match(name):
        return None, ("bad-request", "bad case name")
    try:
        doc = schema.read(out_file(name), "parts")
    except schema.SchemaError as e:
        return None, ("schema-version", f"the forces per part of {name}: {getattr(e, 'why', 'newer file version')}")
    except (OSError, ValueError):
        return None, ("not-found", f"no forces per part of {name}: a parts job works them out")
    try:
        return schema.stamp(regroup(doc, grouping(name)), "parts"), None
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        return None, ("not-found", f"no forces per part of {name}: a parts job works them out")


def main(argv=None):
    ap = argparse.ArgumentParser(prog=prog.name() + " parts", description=__doc__.split("\n\n")[0])
    ap.add_argument("case", help="a case with a written result: its name in the cases folder, or its folder (only "
                                 "read)")
    ap.add_argument("--time", help="the written time to work them out at (default: the latest with its face flux, "
                                   "phi)")
    ap.add_argument("--json", action="store_true", help="print it as JSON, as GET /api/v1/parts/{case} gives it")
    ap.add_argument("-o", "--out", help="write it here as JSON, whole, instead of printing it")
    ap.add_argument("--set-groups", metavar="FILE", help="keep this grouping for a case in the cases folder, from a "
                    'JSON file: {"groups": [{"name": "Front wing", "patterns": ["model_fw*"]}, ...]}; nothing is run')
    ap.add_argument("--clear-groups", action="store_true", help="clear a case's grouping: its parts are guessed from "
                                                                "its walls' names again; nothing is run")
    a = ap.parse_args(argv)
    if a.set_groups or a.clear_groups:
        if not md_api.SAFE.match(a.case):           # a folder: its path is no case's name
            sys.exit("parts: a grouping is kept for a case in the cases folder: give its name")
        if a.clear_groups:
            got, why = clear_grouping(a.case)
        else:
            try:
                with open(a.set_groups, encoding="utf-8") as f:
                    body = json.load(f)
            except (OSError, ValueError) as e:
                sys.exit(f"parts: {getattr(e, 'strerror', None) or e}")
            got, why = set_grouping(a.case, body)
        if why:
            sys.exit(f"parts: {why[1]}")
        print(json.dumps(got, indent=1))
        return
    case = a.case if os.path.isdir(a.case) else tplan._case(a.case)
    if not case:
        sys.exit(f"parts: no case {a.case} in the cases folder")
    named = None if os.path.isdir(a.case) else a.case
    try:
        doc = of_case(case, a.time, named, sets=grouping(named) if named else None)
    except (ValueError, RuntimeError, MemoryError) as e:
        sys.exit(f"parts: {e}")
    except OSError as e:
        sys.exit(f"parts: {e.strerror or e}")
    if a.out:                   # written whole, then put in place: a reader never sees half of it
        print(text(doc), file=sys.stderr)
        tmp = f"{a.out}.{os.getpid()}.tmp"
        with open(tmp, "w") as f:
            json.dump(doc, f, indent=1)
        os.replace(tmp, a.out)
    else:
        print(json.dumps(doc, indent=1) if a.json else text(doc))


if __name__ == "__main__":
    main(sys.argv[1:])
