# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""The wall layers snappyHexMesh added to a case: on each patch that asked for layers, how many grew and how thick
they are, against what its snappyHexMeshDict asks for, with plain warnings where they are missing or thin.

    python3 -m meshdoctor walls <case> [--json]

<case> is a case in the cases folder, or its folder; it is only read.  snappyHexMesh ends its layer addition with a
table in its log (log.snappyHexMesh, where runApplication writes it):

    patch  faces    layers   overall thickness
                             [m]       [%]
    -----  -----    ------   ---       ---
    ground 10716    3        0.0248    83.4
    ahmed  17510    4.78     0.0073    88.7

each patch's faces, the mean number of layers over them (a face whose layers were taken out counts 0), and their
mean overall thickness, in m and as a share of the thickness asked for.  The last such table in the newest
log.snappyHexMesh* that has one is read (from its last TAIL bytes).  What each patch asked for is its nSurfaceLayers
in system/snappyHexMeshDict's addLayersControls, as snappyHexMesh takes it: the entries of its layers dictionary in
order, each by a patch's name, a regular expression in quotes or a group the patch is in (its mesh's boundary file),
a later one overriding an earlier one; a $name in it is looked up as OpenFOAM's macros are.

A patch's layers are `full` with at least FULL of the layers asked for on average and THIN of the thickness; `thin`
with fewer (some of its faces have none) or thinner ones; `missing` with under MISSING of the layers asked for;
`none` where none grew; and `empty` on a patch with no faces.  Each but full and empty has a plain warning: layers
missing on a wing's trailing edge or in a ground gap can move its forces with no other sign.  Without a table, the
state says why: addLayers off, no patch asking for layers, snappyHexMesh still running or stopped by an error, or no
log.  GET /api/v1/walls/{case} answers the same.

Each patch's first layer, the one at the wall, comes from its row and the dictionary: where layers grew, their
thickness over 1 + r + ... + r^(n-1), with n the layers asked for (as if a face has them all or none, so their mean
thickness where they grew is the table's times n over its mean number) and r the expansion ratio: the one asked for,
else worked out as snappyHexMesh does from the two thicknesses addLayersControls gives (it takes two of SPECS, and a
patch's entry in layers can give only those two again).  Before a run, that gives each wall a y+ to judge: a flat
plate as long as the case's lRef (else the wheel-and-wing template's wing chord) at its speed (0/U's inlet) and
viscosity (nu) has a shear velocity u_tau = U sqrt(Cf / 2), with Cf = CF Re^(-1/7), so y+ = y1 u_tau / nu, beside the
range its wall treatment needs (from 0/nut and the turbulence model, as a yplus job judges a run's).  Only a still wall
has one (noSlip, or a fixed velocity of zero, in 0/U): a moving ground or a turning wheel has no such shear.  The
real y+ varies along a wall, highest where the flow is fastest; a yplus job after a run tells it.
"""
import argparse, json, math, os, re, sys, time

import prog

LOG = "log.snappyHexMesh"
LOGS_MAX = 4                    # the most logs read for a table, newest first
TAIL = 8 * 1024 * 1024          # bytes: the most of a log read, from its end
TEXT_MAX = 1024 * 1024          # bytes: the most of snappyHexMeshDict or a boundary file read
ROWS_MAX = 10000
FULL = 0.9                      # full: at least 90 % of the layers asked for, on average over a patch's faces,
THIN = 0.6                      # and at least 60 % of the thickness asked for
MISSING = 0.5                   # missing: under half the layers asked for
NUM = r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?"
VALUE = r"(?:" + NUM + r"|[-+]?(?:nan|inf))"
HEAD = re.compile(r"^[ \t]*patch[ \t]+faces[ \t]+layers[ \t]+overall thickness[ \t]*\r?$", re.M)
ROW = re.compile(r"\s*(\S+)\s+(\d+)\s+(" + VALUE + r")\s+(" + VALUE + r")\s+(" + VALUE + r")\s*", re.I)
RULE = re.compile(r"[\s\[\]m%-]*")       # the table's units and dashes, under its head
COMMENT = re.compile(r'("(?:[^"\\]|\\.)*")|//[^\n]*|/\*.*?(?:\*/|$)', re.S)
TOKEN = re.compile(r'"(?:[^"\\]|\\.)*"|[{};()]|[^\s{};()"]+')
MACRO = re.compile(r"\$\{?(\w+)\}?")
ON, OFF = {"true", "on", "yes", "y", "t"}, {"false", "off", "no", "n", "f", "none"}
SETTINGS = ("relativeSizes", "expansionRatio", "finalLayerThickness", "firstLayerThickness", "thickness",
            "minThickness")
STATES = ("added", "off", "none", "unfinished", "failed", "no-log")
PATCH_STATES = ("full", "thin", "missing", "none", "empty")
SPECS = ("firstLayerThickness", "finalLayerThickness", "thickness", "expansionRatio")    # snappyHexMesh takes two
MOTIONS = ("still", "moving", "slip")      # a wall's velocity condition in 0/U: only a still one has an estimate
SLIPS = ("slip", "partialSlip", "symmetry", "symmetryPlane")
FITS = ("in", "under", "over")             # an estimated y+ against the range its wall treatment needs
CF = 0.026                      # a flat plate's turbulent skin friction where it ends: Cf = CF Re^(-1/7) (White's)
INITIAL = ("0", "0.orig")       # where a case's initial fields are
INCLUDES_MAX = 8                # the most files an initial field #includes that are read, for its $names


# ---- the log's table --------------------------------------------------------------------------------------------
def _finite(s):
    try:
        x = float(s)
    except ValueError:
        return None
    return x if math.isfinite(x) else None


def table(txt):
    """The rows of the last layer table in a snappyHexMesh log's text: [{"name", "faces", "layers", "thickness",
    "percent"}] (each value that isn't a finite number None), or None when it has no table."""
    heads = list(HEAD.finditer(txt))
    if not heads:
        return None
    at = heads[-1].end()
    rows = []
    for line in txt[at:at + 100 * ROWS_MAX].split("\n")[1:]:
        m = ROW.fullmatch(line)
        if m and len(rows) < ROWS_MAX:
            rows.append({"name": m.group(1), "faces": int(m.group(2)), "layers": _finite(m.group(3)),
                         "thickness": _finite(m.group(4)), "percent": _finite(m.group(5))})
        elif rows or not RULE.fullmatch(line):
            break
    return rows


def _tail(path, n=TAIL):
    """The last n bytes of a file, as text."""
    with open(path, "rb") as f:
        f.seek(0, os.SEEK_END)
        f.seek(max(0, f.tell() - n))
        return f.read(n).decode("utf-8", "replace")


def _logs(case):
    """The case's snappyHexMesh logs (log.snappyHexMesh*), newest first: [(when it was written, its name)]."""
    try:
        names = [n for n in os.listdir(case) if n.startswith(LOG)]
    except OSError:
        return []
    out = []
    for n in names:
        path = os.path.join(case, n)
        try:
            if os.path.isfile(path):
                out.append((os.path.getmtime(path), n))
        except OSError:
            pass
    return sorted(out, reverse=True)


# ---- snappyHexMeshDict --------------------------------------------------------------------------------------------
class Dict(list):
    """A dictionary's entries in order, [(keyword, value)]: a value is a Dict, or its tokens up to its ;."""


def _read(path, n=TEXT_MAX):
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            return f.read(n)
    except OSError:
        return None


def tokens(txt):
    """An OpenFOAM dictionary's tokens, its comments left out: words, "strings" (with their quotes), { } ; ( )."""
    return TOKEN.findall(COMMENT.sub(lambda m: m.group(1) or " ", txt))


def parse(txt):
    """An OpenFOAM dictionary's text as a Dict.  A directive (#include "file", #inputMode merge, ...) is left out
    with its argument, and so is a dictionary with no keyword; a list's braces stay in its value."""
    toks, root = tokens(txt), Dict()
    stack, i, n = [root], 0, len(toks)
    while i < n:
        t = toks[i]
        i += 1
        if t == "}":
            if len(stack) > 1:
                stack.pop()
        elif t == "{":
            stack.append(Dict())
        elif t in (";", "(", ")"):
            pass
        elif t.startswith("#"):
            if i < n and toks[i] not in ("{", "}", ";"):
                i += 1
        elif i < n and toks[i] == "{":
            sub = Dict()
            stack[-1].append((t, sub))
            stack.append(sub)
            i += 1
        else:
            value, level = [], 0
            while i < n and not (level <= 0 and toks[i] in (";", "}")):
                level += (toks[i] == "(") - (toks[i] == ")")
                value.append(toks[i])
                i += 1
            i += i < n and toks[i] == ";"
            stack[-1].append((t, value))
    return root


def get(d, key):
    """The value of `key` in Dict d (its last: a later entry overrides an earlier one), else None."""
    if not isinstance(d, Dict):
        return None
    return next((v for k, v in reversed(d) if k == key), None)


def _word(value, scopes):
    """An entry's value as one word, a $name in it looked up from the innermost of scopes out; else None."""
    for _ in range(8):
        if not isinstance(value, list) or isinstance(value, Dict) or len(value) != 1:
            return None
        m = MACRO.fullmatch(value[0])
        if not m:
            return value[0]
        value = next((v for sc in reversed(scopes) if isinstance(sc, Dict)
                      for k, v in reversed(sc) if k == m.group(1)), None)
    return None


def _number(value, scopes):
    w = _word(value, scopes)
    return _finite(w) if w is not None else None


def _switch(value, scopes):
    w = (_word(value, scopes) or "").lower()
    return True if w in ON else False if w in OFF else None


def settings(d):
    """What addLayersControls in snappyHexMeshDict d says of the layers' thickness: {"relativeSizes": a switch, and
    the others as numbers}, each that it gives; None without addLayersControls."""
    alc = get(d, "addLayersControls")
    if not isinstance(alc, Dict):
        return None
    out = {}
    for k in SETTINGS:
        v = get(alc, k)
        x = None if v is None else _switch(v, [d, alc]) if k == "relativeSizes" else _number(v, [d, alc])
        if x is not None:
            out[k] = x
    return out


def _test(key):
    """A layers entry's keyword as a test of a name: a regular expression in quotes (the whole name), else the name."""
    if len(key) >= 2 and key[0] == key[-1] == '"':
        try:
            rx = re.compile(key[1:-1][:200])
        except re.error:
            return lambda name: False
        return lambda name: rx.fullmatch(name) is not None
    return lambda name: name == key


def specs(names, d, groups=None):
    """{name: what snappyHexMeshDict d asks of patch `name`'s layers} for each of `names`: {"asked": its
    nSurfaceLayers (None where it can't be told), and each of SPECS addLayersControls gives, as a number}, the entries
    of its layers dictionary that name the patch overriding them in order, as snappyHexMesh takes them: an entry gives
    only the two of SPECS that addLayersControls gives.  groups: {patch: the groups it is in}."""
    alc = get(d, "addLayersControls")
    top = {k: v for k, v in (settings(d) or {}).items() if k in SPECS}
    out = {name: dict(top, asked=None) for name in names}
    layers = get(alc, "layers")
    if not isinstance(layers, Dict):
        return out
    for key, spec in layers:
        if not isinstance(spec, Dict):
            continue
        test = _test(key)
        scopes = [d, alc, layers, spec]
        n = _number(get(spec, "nSurfaceLayers"), scopes)
        n = int(n) if n is not None and n >= 0 and n == int(n) else None
        own = {k: _number(get(spec, k), scopes) for k in top}
        for name in names:
            if test(name) or any(test(g) for g in (groups or {}).get(name, ())):
                out[name]["asked"] = n
                out[name].update((k, v) for k, v in own.items() if v is not None)
    return out


def asked(names, d, groups=None):
    """{name: the nSurfaceLayers snappyHexMeshDict d asks of patch `name`, or None where it can't be told} for each
    of `names`; groups: {patch: the groups it is in}."""
    return {name: s["asked"] for name, s in specs(names, d, groups).items()}


def _sum(r, n):
    """1 + r + ... + r^(n-1): a stack of n layers' thickness over its first's, each r times the one under it."""
    if abs(r - 1) < 1e-12:
        return float(n)
    try:
        return (r ** n - 1) / (r - 1)
    except OverflowError:
        return math.inf


def _grow(target, n):
    """The r > 0 with _sum(r, n) == target (n > 1), by bisection; None where there is none (target <= 1)."""
    if not target > 1 or not math.isfinite(target):
        return None
    lo, hi = 0.0, 2.0
    while _sum(hi, n) < target:
        hi *= 2
        if hi > 1e6:
            return None
    for _ in range(200):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if _sum(mid, n) < target else (lo, mid)
    return (lo + hi) / 2


def ratio(spec):
    """The expansion ratio of a patch's layers, from its specs(): the one asked for, else worked out as snappyHexMesh
    does from the overall thickness and the first or the outermost layer's, for the layers asked for; None where it
    can't be told (addLayersControls must give two of SPECS)."""
    given = [k for k in SPECS if k in spec]
    if len(given) != 2:
        return None
    if "expansionRatio" in spec:
        return spec["expansionRatio"] if spec["expansionRatio"] > 0 else None
    n, total = spec.get("asked"), spec.get("thickness")
    if not n or total is None or total <= 0:
        return None                                 # (the first and the outermost alone: snappyHexMesh refuses that)
    if n == 1:
        return 1.0
    if "firstLayerThickness" in spec:               # total = first (1 + r + ... + r^(n-1))
        first = spec["firstLayerThickness"]
        return _grow(total / first, n) if first > 0 else None
    final = spec["finalLayerThickness"]             # total = final (1 + 1/r + ... + 1/r^(n-1))
    inv = _grow(total / final, n) if final > 0 else None
    return 1 / inv if inv else None


def first_layer(p, r):
    """The thickness in m of patch p's layer at the wall, where its layers grew: their mean thickness there (its row's,
    times the layers asked for over the mean number, as if a face has them all or none) over _sum(r, n), n the layers
    asked for (else as many as grew, on average); None where none or few grew, or without r."""
    mean, t = p["layers"], p["thickness"]
    if p["state"] not in ("full", "thin") or not mean or not t or t <= 0 or not r or r <= 0:
        return None
    n = p["asked"] or max(1, round(mean))
    whole = t * n / mean if p["asked"] and mean < n else t
    return whole / _sum(r, n)


def groups(case):
    """{patch: [the groups it is in]} from the mesh's boundary file (constant/polyMesh's, else the first processor's),
    as far as it can be read; else {}."""
    for parts in (("constant", "polyMesh", "boundary"), ("processor0", "constant", "polyMesh", "boundary")):
        txt = _read(os.path.join(case, *parts))
        if txt is None:
            continue
        txt, out = COMMENT.sub(lambda m: m.group(1) or " ", txt), {}
        for name, body in re.findall(r'([^\s{}();"]+)\s*\{([^{}]*)\}', txt):
            m = re.search(r"\binGroups\s+(?:List<word>\s*)?\d*\s*\(([^()]*)\)", body)
            out[name] = m.group(1).split() if m else []
        return out
    return {}


# ---- the case's flow, before a run: for the y+ estimate --------------------------------------------------------------
def initial(case, field):
    """The case's initial `field` (0/, else 0.orig/) as a Dict, and the scopes a $name in it is looked up in: the files
    it #includes from inside the case, then its own entries; (None, []) without one.  A big nonuniform internalField (a
    field a serial run wrote there) is skipped over, as caseinfo reads fields."""
    import caseinfo
    for t in INITIAL:
        folder = os.path.join(case, t)
        raw = caseinfo.field_text(os.path.join(folder, field))
        if raw is None:
            continue
        d, scopes = parse(raw), []
        plain = COMMENT.sub(lambda m: m.group(1) or " ", raw)
        for inc in re.findall(r'^[ \t]*#include[ \t]+"([^"$]+)"', plain, re.M)[:INCLUDES_MAX]:
            path = os.path.normpath(os.path.join(folder, inc))
            if os.path.isabs(inc) or not path.startswith(os.path.normpath(case) + os.sep):
                continue                            # only a file in the case
            txt = _read(path)
            if txt is not None:
                scopes.append(parse(txt))
        return d, scopes + [d]
    return None, []


def conditions(names, case, field, groups=None):
    """({name: the entry (a Dict) the boundaryField of the case's initial `field` gives patch `name`, as OpenFOAM takes
    it: its own, else the last that names a group it is in, else the last regular expression in quotes that matches
    it; None where none does or there is no such file}, the scopes a $name in them is looked up in: initial()'s).
    groups: {patch: the groups it is in}."""
    d, scopes = initial(case, field)
    out = dict.fromkeys(names)
    bf = get(d, "boundaryField")
    entries = [(k, v) for k, v in bf if isinstance(v, Dict)] if isinstance(bf, Dict) else []
    for name in names:
        own = [v for k, v in entries if k == name]
        mine = [v for k, v in entries if not k.startswith('"') and k in (groups or {}).get(name, ())]
        like = [v for k, v in entries if k.startswith('"') and _test(k)(name)]
        out[name] = (own or mine or like or [None])[-1]
    return out, scopes


def _expand(value, scopes, depth=8):
    """An entry's tokens with each $name in them replaced by its value, looked up from the innermost of scopes out;
    None where one can't be."""
    out = []
    for t in value if isinstance(value, list) and not isinstance(value, Dict) else []:
        m = MACRO.fullmatch(t)
        if not m:
            out.append(t)
            continue
        v = next((v for sc in reversed(scopes) if isinstance(sc, Dict) for k, v in reversed(sc) if k == m.group(1)),
                 None)
        v = _expand(v, scopes, depth - 1) if depth > 0 and isinstance(v, list) and not isinstance(v, Dict) else None
        if v is None:
            return None
        out.extend(v)
    return out


def _vector(value, scopes):
    """A condition's vector value ("uniform (0 0 0)", "constant (1 0 0)", "$Uinf", ...) as 3 numbers, else None."""
    v = [t for t in _expand(value, scopes) or [] if t not in ("uniform", "constant", "(", ")")]
    xs = [_finite(t) for t in v]
    return tuple(xs) if len(xs) == 3 and None not in xs else None


def motion(entry, scopes=()):
    """How a wall's velocity condition (its entry in 0/U) moves it (MOTIONS): still (noSlip, or a fixed velocity of
    zero), moving (any other velocity it gives the wall: a rolling road, a turning wheel), slip (no friction there), or
    None where it can't be told.  scopes: where a $name in it is looked up (conditions()')."""
    if not isinstance(entry, Dict):
        return None
    scopes = list(scopes) + [entry]
    kind = _word(get(entry, "type"), scopes)
    if kind == "noSlip":
        return "still"
    if kind in SLIPS:
        return "slip"
    if kind == "rotatingWallVelocity":                  # its omega a number, else a function of time: it turns
        return "still" if _number(get(entry, "omega"), scopes) == 0 else "moving"
    key = {"fixedValue": "value", "movingWallVelocity": "value", "translatingWallVelocity": "U"}.get(kind)
    v = _vector(get(entry, key), scopes) if key else None
    return None if v is None else "still" if not any(v) else "moving"


def viscosity(case):
    """The case's kinematic viscosity nu in m^2/s, from constant/physicalProperties (OpenFOAM 11 on) or its
    transportProperties ("nu 1.5e-05;", with or without its dimensions); None where it gives none (a compressible
    case's comes from its thermophysical properties)."""
    for f in ("physicalProperties", "transportProperties"):
        raw = _read(os.path.join(case, "constant", f))
        if raw is None:
            continue
        d = parse(raw)
        v = get(d, "nu")
        x = _number(v[-1:], [d]) if isinstance(v, list) and not isinstance(v, Dict) else None
        if x is not None and x > 0:
            return x
    return None


def _made_from(case, depth=4):
    """The template the case was made from, by its marker: its own, or that of the case it is a copy of (or the
    steady case a transient one was made from), in the cases folder; None for a case Mesh Doctor didn't make."""
    import templates, tplan
    for _ in range(depth):
        try:
            with open(os.path.join(case, templates.MARKER), encoding="utf-8") as f:
                made = json.load(f)
        except (OSError, ValueError):
            return None
        if not isinstance(made, dict):
            return None
        if isinstance(made.get("template"), str):
            return made["template"]
        source = made.get("copyOf") or made.get("transientOf")
        case = tplan._case(source) if isinstance(source, str) else None
        if not case:
            return None
    return None


def length(case):
    """A length for the flat plate in m and what it is: (lRef, "lRef") of a forceCoeffs function in system/, else
    (the wing's chord, "chord") for a case of the wheel-and-wing template; (None, None) without one."""
    import templates, tplan
    ref = tplan.ref_length(case)
    if ref and ref > 0:
        return ref, "lRef"
    if _made_from(case) == "wheel-wing":
        return templates.WING_CHORD, "chord"
    return None, None


def flat_plate(speed, nu, length_):
    """A flat plate of length_ (m) at speed (m/s) in air of viscosity nu (m^2/s): {"reynolds", "cf": its turbulent
    skin friction where it ends, CF Re^(-1/7), "uTau": U sqrt(Cf / 2), its shear velocity in m/s}."""
    re_ = speed * length_ / nu
    cf = CF * re_ ** (-1 / 7)
    return {"reynolds": re_, "cf": cf, "uTau": speed * math.sqrt(cf / 2)}


def _sig(x, n=4):
    return float(f"{x:.{n}g}") if x is not None and math.isfinite(x) else None


def _who(tr, trans):
    """Who needs a wall's y+ range, with its verb's s: ("wall functions", "") or ("a transition model", "s")."""
    if trans:
        return "a transition model", "s"
    return {"wall-functions": ("wall functions", ""), "spalding": ("Spalding's wall function", "s"),
            "low-re": ("a low-Re treatment", "s")}.get(tr, ("its wall treatment", "s"))


def estimate(case, patches, groups=None):
    """Each wall's y+ before a run, from its first layer and a flat plate (the module's doc): the patches get
    "treatment" and "range" (from 0/nut and the turbulence model, as yplus.py judges a run's), "motion" (MOTIONS, from
    0/U), "yplus" (the estimate, on a still wall) and "fits" (FITS against its range), in place; returns (the plate:
    {"speed", "nu", "length", "lengthFrom", "reynolds", "cf", "uTau"}, or None where no wall has an estimate from it;
    why none has, or None; a plain warning for each wall whose estimate is out of its range)."""
    import caseinfo, yplus
    names = [p["name"] for p in patches]
    kind, model = yplus.model_of(case)
    trans = yplus.transition(model)
    (nut, nut_scopes), (vel, vel_scopes) = conditions(names, case, "nut", groups), conditions(names, case, "U", groups)
    u = caseinfo.freestream(case)
    speed = math.sqrt(sum(x * x for x in u)) if u else None
    nu = viscosity(case)
    ref, frm = length(case)
    needs = (("its speed (the inlet's velocity in 0/U)", speed),
             ("its viscosity (nu in constant/physicalProperties)", nu),
             ("a length for it (lRef of a forceCoeffs function in system/)", ref))
    missing = [what for what, have in needs if not have]
    plate = None if missing else dict(flat_plate(speed, nu, ref), speed=speed, nu=nu, length=ref, lengthFrom=frm)
    out = []
    for p in patches:
        entry = nut[p["name"]]
        tr = "laminar" if kind == "laminar" else \
            yplus.treatment(_word(get(entry, "type"), nut_scopes + [entry]) if entry else None)
        rng = None if tr == "laminar" else yplus.RANGES["low-re"] if trans else yplus.RANGES.get(tr)
        moves = motion(vel[p["name"]], vel_scopes)
        y = _sig(p["firstLayer"] * plate["uTau"] / nu, 2) if plate and p["firstLayer"] and moves == "still" else None
        fits = None if y is None or not rng else "under" if y < rng[0] else "over" if y > rng[1] else "in"
        p.update(treatment=tr, range={"from": rng[0], "to": rng[1]} if rng else None, motion=moves, yplus=y,
                 fits=fits)
        if fits in ("under", "over"):
            who, s = _who(tr, trans)
            edge, side = (f"under the {rng[0]:g} {who} need{s}", "thicker") if fits == "under" else \
                (f"over the {rng[1]:g} {who} allow{s}", "thinner")
            out.append(f"{p['name']}'s first layer, {_mm(p['firstLayer'])}, gives a y+ of about {y:g} by a flat-plate "
                       f"estimate: {edge}, so a {side} one would suit it better.")
    why = None
    if missing:
        why = f"No y+ estimate: the case doesn't give {yplus._names(missing)}."
    elif not any(p["yplus"] is not None for p in patches):
        layered = [p for p in patches if p["firstLayer"]]
        plate, why = None, (
            "No y+ estimate: its walls with layers all move or slip (0/U), where a flat plate's estimate doesn't "
            "hold." if layered else
            "No y+ estimate: no wall's first layer can be told: that takes layers that grew, and an expansion ratio "
            "(or two of the thicknesses) in addLayersControls.")
    if plate:
        plate = {k: _sig(v) if isinstance(v, float) else v for k, v in plate.items()}
    return plate, why, out


# ---- the document ---------------------------------------------------------------------------------------------
def state(row, n_asked):
    """A patch's layers in a word (PATCH_STATES), from its row of the table and the layers it asked for."""
    if not row["faces"]:
        return "empty"
    if not row["layers"]:
        return "none"
    count = row["layers"] / n_asked if n_asked else None
    thick = row["percent"] / 100 if row["percent"] is not None else None
    if count is not None and count < MISSING:
        return "missing"
    if (count is not None and count < FULL) or (thick is not None and thick < THIN):
        return "thin"
    return "full"


def _g(x):
    return f"{x:.3g}"


def warnings(patches):
    """A plain warning for each patch whose layers aren't full: none first, then missing, then thin."""
    order = {"none": 0, "missing": 1, "thin": 2}
    out = []
    for p in sorted((p for p in patches if p["state"] in order), key=lambda p: order[p["state"]]):
        name, n = p["name"], p["asked"]
        of = f" of the {n} asked for" if n else ""
        thick = f", {_g(p['percent'])} % of the thickness" if p["percent"] is not None else ""
        if p["state"] == "none":
            out.append(f"No layers grew on {name}: its cells at the wall are the snapped cells, far thicker than "
                       "planned, so its forces and where its flow separates are less trustworthy.")
        elif p["state"] == "missing":
            out.append(f"Most of {name}'s layers are missing: {_g(p['layers'])}{of} on average{thick}. Where they "
                       "are missing, its cells at the wall are far thicker than planned, so its forces and where its "
                       "flow separates are less trustworthy.")
        elif n and p["layers"] / n < FULL:
            out.append(f"Some of {name}'s faces have fewer layers than asked: {_g(p['layers'])}{of} on average"
                       f"{thick}.")
        else:
            out.append(f"{name}'s layers are thinner than asked: {_g(p['percent'])} % of the thickness on average, "
                       "so its cells at the wall are thinner, and its y+ lower, than planned.")
    return out


def _iso(t):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def of_case(case, name=None):
    """The wall layers of case folder `case` (only read): {"case", "log": the log read (its name in the case) or
    None, "updated": when it was written, "state" (STATES), "note": why there are none, in plain words (None when
    added), "settings": the layer settings of its snappyHexMeshDict (None without), "percent": the thickness over
    all its patches' faces as a share of what they asked for (%), "patches": each one's row of the table with the
    layers it "asked" for, its "state" (PATCH_STATES), its layers' expansion "ratio", its "firstLayer" (m) and what
    estimate() adds, "warnings", "estimate": the flat plate its y+ estimates come from (None where no wall has one),
    "estimateNote": why no wall has one (None when one has, or without a table)}."""
    name = name or os.path.basename(os.path.normpath(case))
    sd = os.path.join(case, "system", "snappyHexMeshDict")
    raw = _read(sd)
    d = parse(raw) if raw is not None else Dict()
    doc = {"case": name, "log": None, "updated": None, "state": "no-log", "note": None, "settings": settings(d),
           "percent": None, "patches": [], "warnings": [], "estimate": None, "estimateNote": None}
    found = []
    for when, log in _logs(case)[:LOGS_MAX]:
        try:
            txt = _tail(os.path.join(case, log))
        except OSError:
            continue
        found.append((when, log, txt, table(txt)))
        if found[-1][3]:
            break
    if not found:
        doc["note"] = (f"No {LOG} in this case: the wall layers are read from the table at the end of "
                       "snappyHexMesh's log, so a mesh made another way (blockMesh alone, or another mesher) has none "
                       "to show.")
        return doc
    when, log, txt, rows = found[-1] if found[-1][3] else found[0]
    doc.update(log=log, updated=_iso(when))
    if not rows:
        on = _switch(get(d, "addLayers"), [d])
        if "FOAM FATAL" in txt:
            doc.update(state="failed", note=f"snappyHexMesh stopped with an error before it added wall layers: its "
                                            f"{log} says why.")
        elif on is False:
            doc.update(state="off", note="snappyHexMesh added no wall layers: addLayers is off in "
                                         "system/snappyHexMeshDict.")
        elif not re.search(r"^(Finished meshing|End\s*$)", txt, re.M):
            doc.update(state="unfinished", note=f"{log} has no table of wall layers yet: snappyHexMesh is still "
                                                "running, or stopped before it added them.")
        else:
            doc.update(state="none", note=f"{log} has no table of wall layers: no patch asks for any in "
                                          "system/snappyHexMeshDict's addLayersControls, or this OpenFOAM writes "
                                          "it in a form Mesh Doctor doesn't read.")
        return doc
    grp = groups(case)
    want = specs([r["name"] for r in rows], d, grp)
    patches = []
    for r in rows:
        spec = want[r["name"]]
        p = dict(r, asked=spec["asked"], state=state(r, spec["asked"]))
        grow = ratio(spec)
        p.update(ratio=_sig(grow), firstLayer=_sig(first_layer(p, grow), 3))
        patches.append(p)
    plate, why, more = estimate(case, patches, grp)
    weighed = [p for p in patches if p["percent"] is not None and p["faces"]]
    faces = sum(p["faces"] for p in weighed)
    doc.update(state="added", patches=patches, warnings=warnings(patches) + more, estimate=plate, estimateNote=why,
               percent=round(sum(p["faces"] * p["percent"] for p in weighed) / faces, 1) if faces else None)
    try:
        changed = os.path.getmtime(sd) > when + 1
    except OSError:
        changed = False
    if changed and any(p["asked"] is not None for p in patches):
        doc["warnings"].append("system/snappyHexMeshDict was changed after this mesh was made: the layers asked for "
                               "are what it asks for now, which may not be what the mesh was made with.")
    return doc


def of(name):
    """GET /walls/{case}: (the wall layers of case `name` in the cases folder, None), or (None, (code, message))
    naming no folders."""
    import md_api, tplan
    if not md_api.SAFE.match(name):
        return None, ("bad-request", "bad case name")
    case = tplan._case(name)
    if not case:
        return None, ("not-found", f"no case {name} in the cases folder")
    return of_case(case, name), None


# ---- the command --------------------------------------------------------------------------------------------------
def _mm(m):
    return f"{m * 1000:.3g} mm" if m is not None else "-"


def _estimated(p):
    """A patch's estimated y+ in the command's table: the number, with the edge it is past ("690, over 300"), or why
    it has none (a moving or slipping wall)."""
    if p.get("yplus") is not None:
        rng = p.get("range") or {}
        edge = {"under": f", under {rng.get('from', 0):g}", "over": f", over {rng.get('to', 0):g}"}
        return f"{p['yplus']:g}{edge.get(p.get('fits'), '')}"
    return {"moving": "moving", "slip": "slips"}.get(p.get("motion"), "-")


def ask_line(s):
    """What snappyHexMeshDict asks of the layers' thickness, in a line; "" when it says nothing of it."""
    s = s or {}
    size = {True: lambda x: f"{x:g} of the cell size", False: _mm}.get(s.get("relativeSizes"), lambda x: f"{x:g}")
    parts = []
    if "expansionRatio" in s:
        parts.append(f"each layer {s['expansionRatio']:g} times as thick as the one under it")
    for k, what in (("firstLayerThickness", "the one at the wall {}"), ("finalLayerThickness", "the outermost {}"),
                    ("thickness", "all of them {}"), ("minThickness", "none where all of them would be under {}")):
        if k in s:
            parts.append(what.format(size(s[k])))
    return "; ".join(parts)


def text(doc):
    """A case's wall layers as lines of text."""
    head = f"{doc['case']}: wall layers"
    if doc["log"]:
        head += f", from {doc['log']} (written {doc['updated'][:16].replace('T', ' ')} UTC)"
    lines = [head]
    if doc["state"] != "added":
        lines.append(doc["note"])
        return "\n".join(lines)
    line = ask_line(doc["settings"])
    if line:
        lines.append("asked for: " + line)
    rows = [("patch", "faces", "layers", "asked", "thickness", "% of asked", "first layer", "y+ (est.)", "")]
    for p in doc["patches"]:
        rows.append((p["name"], f"{p['faces']:,}", _g(p["layers"]) if p["layers"] is not None else "-",
                     str(p["asked"]) if p["asked"] is not None else "?", _mm(p["thickness"]),
                     _g(p["percent"]) if p["percent"] is not None else "-", _mm(p.get("firstLayer")),
                     _estimated(p), p["state"]))
    widths = [max(len(r[i]) for r in rows) for i in range(len(rows[0]))]
    lines.append("")
    for r in rows:
        lines.append("  ".join(c.ljust(w) if i in (0, len(r) - 1) else c.rjust(w)
                               for i, (c, w) in enumerate(zip(r, widths))).rstrip())
    if doc["percent"] is not None:
        lines.append("")
        lines.append(f"over all its walls: {doc['percent']:g} % of the thickness asked for")
    plate = doc.get("estimate")
    if plate:
        lines.append(f"y+ estimated on its still walls before a run: a flat plate {plate['length']:g} m long "
                     f"({'its lRef' if plate['lengthFrom'] == 'lRef' else 'the wing chord'}) at {plate['speed']:g} m/s,"
                     f" nu {plate['nu']:g} m2/s: u_tau {plate['uTau']:g} m/s; a yplus job after a run tells the real "
                     "one")
    elif doc.get("estimateNote"):
        lines.append(doc["estimateNote"])
    for w in doc["warnings"]:
        lines.append("")
        lines.append("warning: " + w)
    return "\n".join(lines)


def main(argv=None):
    import tplan
    ap = argparse.ArgumentParser(prog=prog.name() + " walls", description=__doc__.split("\n\n")[0])
    ap.add_argument("case", help="a case meshed with snappyHexMesh: its name in the cases folder, or its folder "
                                 "(only read)")
    ap.add_argument("--json", action="store_true", help="the wall layers as JSON, as GET /api/v1/walls/{case} "
                                                        "gives them")
    a = ap.parse_args(argv)
    case = a.case if os.path.isdir(a.case) else tplan._case(a.case)
    if not case:
        sys.exit(f"walls: no case {a.case} in the cases folder")
    doc = of_case(os.path.abspath(case), None if os.path.isdir(a.case) else a.case)
    print(json.dumps(doc, indent=1) if a.json else text(doc))


if __name__ == "__main__":
    main(sys.argv[1:])
