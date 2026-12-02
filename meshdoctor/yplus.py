# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""y+ on each wall: how far the first cells are from the walls, in wall units, at a written result.

A wall treatment works with first cells of one height: wall functions want their centres in the log layer, y+ from
30 to 300; a low-Re treatment (nut 0 at the wall) or a transition model wants them in the viscous sublayer, y+ under
1; Spalding's wall function fits any y+ under 300.  This runs OpenFOAM's yPlus function object at a written time,
then foamToVTK on the wall patches, and works out each wall's y+ with its faces weighted by their area: its mean, 95th
percentile and highest, the share of its area in each band (under 1, 1 to 5, 5 to 30, 30 to 300, over 300) and in
the range its treatment needs (from nut's condition on it at that time, and the case's turbulence model), with plain
warnings where much of it is out of that range.  Where the time has a mean flow (UMean, a transient run's average),
y+ comes from it.

    python3 -m meshdoctor yplus <case> [--time T] [--json] [-o yplus.json]

<case> is a case in the cases folder, or its folder.  It is only read: OpenFOAM runs in a throwaway shadow case whose
settings, mesh and fields at that time are links to it (all but yPlus, which OpenFOAM writes there), so what it
writes lands in a temporary folder.  A case split onto its processes is read in parallel, as it is.  The web app
starts the same as a `yplus` job (POST /api/v1/jobs) on a case in the cases folder, which writes it to
<workspace>/.yplus/<case>.json; GET /api/v1/yplus/{case} answers it.
"""
import argparse, array, bisect, glob, json, math, os, re, shutil, sys, tempfile, time

import caseinfo, config, md_api, prog, ramguard, schema, tplan, transient

PKG = os.path.dirname(os.path.abspath(__file__))
FOLDER = ".yplus"              # in the workspace: <case>.json, the y+ a yplus job worked out of that case, and its log
WRITES = ("yPlus",)            # what OpenFOAM writes in the shadow's time folder: never a link there
EDGES = (1.0, 5.0, 30.0, 300.0)     # the bands' edges: viscous sublayer, its edge, buffer layer, log layer, above it
RANGES = {"wall-functions": (30.0, 300.0), "spalding": (0.0, 300.0), "low-re": (0.0, 1.0)}
TREATMENTS = ("wall-functions", "spalding", "low-re", "laminar", "unknown")
STATES = ("good", "fair", "poor", "unknown", "empty")
GOOD, FAIR = 90.0, 50.0        # % of a wall's area in the range its treatment needs: good from 90, fair from 50
SIDE = 5.0                     # % of a wall's area under or over its range that a warning names
LOW_RE = ("nutLowReWallFunction", "fixedValue", "uniformFixedValue", "calculated")    # nut 0 at the wall (or near)
SAFE_PATCH = re.compile(r"[A-Za-z0-9_][\w.:+-]{0,199}")   # a patch name that goes on foamToVTK's command line as it is
VTK_TYPES = {"float": ("f", 4), "double": ("d", 8), "int": ("i", 4), "vtktypeint32": ("i", 4), "long": ("q", 8),
             "vtktypeint64": ("q", 8)}
NUMBER = re.compile(rb"\S+")
PATCH_TYPE = re.compile(rb'([^\s{}();"]+)\s*\{\s*type\s+([^\s;{}]+)\s*;')   # a patch's entry: name { type X;
LIST_START = re.compile(rb"\bList<(\w+)>\s*(\d+)\s*\(")
PAREN = re.compile(rb"[()]")
WORDS = {"wall-functions": "wall functions", "spalding": "Spalding's wall function",
         "low-re": "a low-Re treatment (nut 0 at the wall)", "laminar": "laminar flow",
         "unknown": "a wall treatment Mesh Doctor doesn't know"}


# ---- the case ---------------------------------------------------------------------------------------------------
def solver_of(case):
    """The solver module its controlDict names (OpenFOAM 14's foamRun), for foamPostProcess -solver; else
    incompressibleFluid."""
    txt = transient.plain(transient.read(os.path.join(case, "system", "controlDict")))
    m = re.search(r"^[ \t]*solver[ \t]+(\w+)[ \t]*;", txt, re.M)
    return m.group(1) if m else "incompressibleFluid"


def model_of(case):
    """(simulationType, its model) from constant/momentumTransport, each None where it can't be told."""
    txt = transient.plain(transient.read(os.path.join(case, "constant", "momentumTransport")))
    m = re.search(r"^[ \t]*simulationType[ \t]+(\w+)[ \t]*;", txt, re.M)
    kind = m.group(1) if m else None
    if kind not in ("RAS", "LES"):
        return kind, None
    span = transient.block(txt, kind)
    m = span and re.search(r"\b(?:model|RASModel|LESModel)\s+(\w+)\s*;", txt[span[0]:span[1]])
    return kind, m.group(1) if m else None


def transition(model):
    """Whether a turbulence model predicts transition (kOmegaSSTLM): it needs y+ under 1 on every wall."""
    return bool(model) and model.endswith("LM")


def nut_types(root, t):
    """{patch: nut's condition on it} from the nut OpenFOAM wrote at time t in `root` (the case, or its first
    processor's folder, which lists every patch), each patch's list of values skipped over, binary or ASCII; {}
    without one."""
    path = tplan._field(os.path.join(root, t), "nut")
    got = caseinfo.boundary_field(path) if path else None
    if not got:
        return {}
    raw, binary, size = got
    out, at = {}, 0
    while True:
        p, lst = PATCH_TYPE.search(raw, at), LIST_START.search(raw, at)
        if lst and (not p or lst.start() < p.start()):       # a patch's values: over them, unread
            n = int(lst.group(2)) * caseinfo.NCOMP.get(lst.group(1), 1)
            if binary:
                at = lst.end() + n * size
            else:                                           # ASCII: to the ")" that closes it
                depth, at = 1, lst.end()
                for c in PAREN.finditer(raw, at):
                    depth += 1 if c.group() == b"(" else -1
                    if depth == 0:
                        at = c.end()
                        break
                else:
                    at = len(raw)
            continue
        if not p:
            return out
        out[p.group(1).decode("utf-8", "replace")] = p.group(2).decode("utf-8", "replace")
        at = p.end()


def treatment(nut):
    """A wall's treatment (TREATMENTS) from nut's condition on it."""
    if not nut:
        return "unknown"
    if nut == "nutUSpaldingWallFunction":
        return "spalding"
    if nut in LOW_RE:
        return "low-re"
    return "wall-functions" if nut.endswith("WallFunction") else "unknown"


# ---- the shadow case: OpenFOAM writes there, the case is only read ------------------------------------------------
def shadow(case, t, decomposed, into, mean=False):
    """Build a case in `into` whose settings, mesh and fields at time t are links to `case`: each file of that time
    but what OpenFOAM writes (WRITES) and its uniform folder; with `mean`, U a link to the mean flow UMean.  Its
    roots (the shadow, or its processor folders)."""
    for d in ("system", "constant"):
        os.symlink(os.path.join(case, d), os.path.join(into, d))
    roots = [(p, os.path.join(into, os.path.basename(p))) for p in tplan._procs(case)] if decomposed else [(case, into)]
    for src, dst in roots:
        os.makedirs(os.path.join(dst, t))
        if decomposed:
            os.symlink(os.path.join(src, "constant"), os.path.join(dst, "constant"))
        for name in sorted(os.listdir(os.path.join(src, t))):
            base = name[:-3] if name.endswith(".gz") else name
            if base in WRITES or name == "uniform" or (mean and base == "U"):
                continue
            os.symlink(os.path.join(src, t, name), os.path.join(dst, t, name))
            if mean and base == "UMean":
                os.symlink(os.path.join(src, t, name), os.path.join(dst, t, "U" + name[len(base):]))
    return [dst for _, dst in roots]


def run(into, t, nproc, solver, skip):
    """OpenFOAM's yPlus at time t in the shadow case, then foamToVTK of y+ on its patches but `skip`: (exit code, the
    log of the step that failed and its name), (0, None, None) when both ran."""
    import abtest                      # sh(): runs under the OpenFOAM environment from config.py
    par, flag = (f"mpirun --oversubscribe -np {nproc} ", "-parallel ") if nproc > 1 else ("", "")
    steps = (("foamPostProcess", f"{par}foamPostProcess {flag}-solver {solver} -func yPlus -time {t}"),
             ("foamToVTK", f"{par}foamToVTK {flag}{'-noLinks ' if nproc > 1 else ''}-time {t} -noInternal "
                           f"-noPointValues -noFaceZones -fields '(yPlus)' -excludePatches '({' '.join(skip)})'"))
    for tool, cmd in steps:
        r = abtest.sh(cmd, os.path.join(into, f"log.{tool}"), into)
        if r["exit"] != 0:
            return r["exit"], os.path.join(into, r["log"]), tool
    return 0, None, None


# ---- foamToVTK's files --------------------------------------------------------------------------------------------
class _Vtk:
    """A cursor over a legacy VTK file's bytes, ASCII or binary (big-endian, as the format has it)."""

    def __init__(self, raw):
        self.raw, self.at = raw, 0
        head = [self.line() for _ in range(3)]
        if not head[0].startswith("# vtk DataFile") or head[2] not in ("ASCII", "BINARY"):
            raise ValueError("not a legacy VTK file")
        self.binary = head[2] == "BINARY"

    def line(self):
        """The next line that isn't blank, stripped; "" at the end."""
        while self.at < len(self.raw):
            end = self.raw.find(b"\n", self.at)
            end = len(self.raw) if end < 0 else end
            s, self.at = self.raw[self.at:end].strip(), end + 1
            if s:
                return s.decode("ascii", "replace")
        return ""

    def values(self, n, kind):
        """The next n numbers, of VTK type `kind`, as an array."""
        code, size = VTK_TYPES.get(kind.lower(), (None, 0))
        if code is None:
            raise ValueError(f"numbers of type {kind} not read")
        if self.binary:
            end = self.at + n * size
            if end > len(self.raw):
                raise ValueError("cut short")
            out = array.array(code)
            out.frombytes(self.raw[self.at:end])
            if sys.byteorder == "little":
                out.byteswap()
            self.at = end
            return out
        out, conv, end = array.array("d" if code in "fd" else code), float if code in "fd" else int, self.at
        if n:
            for m in NUMBER.finditer(self.raw, self.at):
                out.append(conv(m.group()))
                end = m.end()
                if len(out) == n:
                    break
        if len(out) < n:
            raise ValueError("cut short")
        self.at = end
        return out


def read_vtk(path, field="yPlus"):
    """(areas, values): each face's area (m2) and its `field`, in a legacy VTK polydata file of one patch, as foamToVTK
    writes it (POINTS, POLYGONS, then CELL_DATA as a FIELD of arrays or as SCALARS), ASCII or binary."""
    with open(path, "rb") as fh:
        v = _Vtk(fh.read())
    pts = polys = values = None
    nfaces = where = n = None
    while True:
        line = v.line()
        if not line:
            break
        word, *rest = line.split()
        if word == "DATASET":
            if rest != ["POLYDATA"]:
                raise ValueError(f"a {' '.join(rest)} data set, not polygons")
        elif word == "POINTS":
            pts = v.values(3 * int(rest[0]), rest[1])
        elif word == "POLYGONS":
            nfaces, polys = int(rest[0]), v.values(int(rest[1]), "int")
        elif word in ("VERTICES", "LINES", "TRIANGLE_STRIPS"):
            v.values(int(rest[1]), "int")
        elif word in ("CELL_DATA", "POINT_DATA"):
            where, n = word, int(rest[0])
        elif word == "FIELD":
            for _ in range(int(rest[1])):
                name, ncomp, ntuples, kind = v.line().split()
                got = v.values(int(ncomp) * int(ntuples), kind)
                if where == "CELL_DATA" and name == field and ncomp == "1":
                    values = got
        elif word == "SCALARS":
            ncomp = int(rest[2]) if len(rest) > 2 else 1
            if not v.line().startswith("LOOKUP_TABLE"):
                raise ValueError("SCALARS without a LOOKUP_TABLE")
            got = v.values(n * ncomp, rest[1])
            if where == "CELL_DATA" and rest[0] == field and ncomp == 1:
                values = got
        else:
            raise ValueError(f"{word} not read")
    if pts is None or polys is None or values is None:
        raise ValueError(f"no {'points' if pts is None else 'faces' if polys is None else field}")
    areas = array.array("d")
    i = 0
    try:
        while i < len(polys):
            k = polys[i]
            areas.append(_area(pts, polys[i + 1:i + 1 + k]))
            i += 1 + k
    except IndexError:
        raise ValueError("a face's corner isn't one of its points") from None
    if len(areas) != nfaces or len(values) != nfaces:
        raise ValueError(f"{len(areas)} faces and {len(values)} values of {field}, not {nfaces}")
    return areas, array.array("d", values)


def _area(p, ids):
    """The area of the polygon through points `ids` of flat x y z array `p` (Newell's method: any polygon, planar or
    not, by its vector area)."""
    if len(ids) < 3:
        raise IndexError
    nx = ny = nz = 0.0
    j = 3 * ids[-1]
    x0, y0, z0 = p[j], p[j + 1], p[j + 2]
    for i in ids:
        i *= 3
        x1, y1, z1 = p[i], p[i + 1], p[i + 2]
        nx += (y0 - y1) * (z0 + z1)
        ny += (z0 - z1) * (x0 + x1)
        nz += (x0 - x1) * (y0 + y1)
        x0, y0, z0 = x1, y1, z1
    return 0.5 * math.sqrt(nx * nx + ny * ny + nz * nz)


def read_walls(roots, walls):
    """{wall: (areas, values)} from foamToVTK's files in the shadow's roots, every processor's together."""
    out = {}
    for w in walls:
        a, y, found = array.array("d"), array.array("d"), False
        for r in roots:
            for f in sorted(glob.glob(os.path.join(glob.escape(r), "VTK", glob.escape(w), "*.vtk"))):
                found = True
                try:
                    areas, values = read_vtk(f)
                except (ValueError, OSError) as e:
                    raise ValueError(f"foamToVTK's file of wall {w}: {e}") from None
                a.extend(areas)
                y.extend(values)
        if not found:
            raise ValueError(f"foamToVTK wrote nothing of wall {w}")
        out[w] = (a, y)
    return out


# ---- the numbers ------------------------------------------------------------------------------------------------
def _sig(x, n=4):
    return float(f"{x:.{n}g}") if x is not None and math.isfinite(x) else None


def _pct(part, whole):
    return round(100.0 * part / whole, 2) if whole > 0 else None


def bands_of(band, total):
    """Each band's share of an area (%), from its area in each."""
    lows = (0.0,) + EDGES
    return [{"from": lo, "to": hi, "percent": _pct(a, total)}
            for lo, hi, a in zip(lows, EDGES + (None,), band)]


def stats(areas, values, rng):
    """A wall's y+ over its faces, each weighted by its area: {"faces", "area" (m2), "min", "mean", "p95", "max",
    "inRange", "below", "above" (the shares of its area in range `rng`, under it and over it, %; None without one),
    "band": its area in each band (m2, by EDGES)}."""
    total = math.fsum(areas)
    band = [0.0] * (len(EDGES) + 1)
    out = {"faces": len(values), "area": total, "min": None, "mean": None, "p95": None, "max": None,
           "inRange": None, "below": None, "above": None, "band": band}
    if not values or total <= 0:
        return out
    pairs = sorted(zip(values, areas))
    lo, hi = rng or (None, None)
    inr = below = above = acc = 0.0
    p95 = None
    for y, a in pairs:
        band[bisect.bisect_right(EDGES, y)] += a
        acc += a
        if p95 is None and acc >= 0.95 * total:
            p95 = y
        if rng:
            if y < lo:
                below += a
            elif y > hi:
                above += a
            else:
                inr += a
    out.update(min=pairs[0][0], max=pairs[-1][0], p95=p95 if p95 is not None else pairs[-1][0],
               mean=math.fsum(y * a for y, a in pairs) / total)
    if rng:
        out.update(inRange=_pct(inr, total), below=_pct(below, total), above=_pct(above, total), inArea=inr)
    return out


def state(s):
    """A wall's y+ in a word (STATES), from its stats."""
    if not s["faces"]:
        return "empty"
    if s["inRange"] is None:
        return "unknown"
    return "good" if s["inRange"] >= GOOD else "fair" if s["inRange"] >= FAIR else "poor"


def _names(names):
    """"a", "a and b", "a, b and c"."""
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def _range_words(rng):
    lo, hi = rng
    return f"under {hi:g}" if lo == 0 else f"from {lo:g} to {hi:g}"


def warning(name, tr, rng, s, trans):
    """A plain warning for a wall that is fair or poor; None for one that is good."""
    if state(s) not in ("fair", "poor"):
        return None
    why = ("as a transition model needs" if trans else
           {"wall-functions": "where wall functions work", "spalding": "where Spalding's wall function fits",
            "low-re": "as nut 0 at the wall needs, to resolve the viscous sublayer"}[tr])
    out = f"{name}: only {s['inRange']:.0f} % of its area has y+ {_range_words(rng)}, {why}."
    if s["below"] >= SIDE:
        out += f" {s['below']:.0f} % is under {rng[0]:g}, where the first cells are too thin for wall functions."
    if s["above"] >= SIDE:
        out += f" {s['above']:.0f} % is over {rng[1]:g}, where they are too tall."
    return out


def of_case(case, t=None, name=None, keep=None):
    """The y+ on the walls of case folder `case` (only read) at time t (default: its latest result), as a dict in the
    yplus schema.  keep: a folder to leave the shadow case in (for debugging); by default it is removed."""
    import pictures                    # boundary(): the mesh's patches and their types
    case = os.path.abspath(case)
    name = name or os.path.basename(os.path.normpath(case))
    if t is None:
        t, dec = tplan.latest_time(case)
        if t is None:
            raise ValueError(f"{name} has no solved result to work out y+ from (a written time with its face flux, "
                             "phi): solve it first")
    else:
        if not tplan.TIME_DIR.match(t):          # it goes on the OpenFOAM command lines
            raise ValueError(f"not a time: {t!r}")
        procs = tplan._procs(case)
        dec = bool(procs) and bool(tplan._field(os.path.join(procs[0], t), "phi"))
        if not dec and not tplan._field(os.path.join(case, t), "phi"):
            raise ValueError(f"{name} has no result at time {t} (its face flux, phi)")
    root = tplan._procs(case)[0] if dec else case
    if not tplan._field(os.path.join(root, t), "U"):
        raise ValueError(f"{name} has no velocity (U) at time {t}")
    mean = bool(tplan._field(os.path.join(root, t), "UMean"))
    solver = solver_of(case)
    kind, model = model_of(case)
    patches = pictures.boundary(case, os.path.basename(root) if dec else None)
    walls = [p for p, (ty, _) in patches.items() if ty == "wall"]
    if not walls:
        raise ValueError(f"{name} has no walls (patches of type wall in its mesh's boundary file)")
    odd = [w for w in walls if not SAFE_PATCH.fullmatch(w)]
    skip = [p for p in patches if p not in walls and SAFE_PATCH.fullmatch(p)] + (['"procBoundary.*"'] if dec else [])
    ok, msg = ramguard.check(case, "post")
    if not ok:
        raise MemoryError(msg)
    into = keep or tempfile.mkdtemp(prefix="meshdoctor_yplus_")
    t0 = time.time()
    try:
        roots = shadow(case, t, dec, into, mean)
        code, log, tool = run(into, t, len(roots), solver, skip)
        if code != 0:
            tail = (caseinfo.read_text(log) or "").strip().splitlines()[-6:]
            raise RuntimeError("%s failed (exit %d): %s" % (tool, code, " / ".join(tail)))
        got = read_walls(roots, [w for w in walls if w not in odd])
    finally:
        if not keep:
            shutil.rmtree(into, ignore_errors=True)
    nut, trans = nut_types(root, t), transition(model)
    rows, warnings, notes = [], [], []
    every = {"faces": 0, "area": 0.0, "weighted": 0.0, "max": None, "band": [0.0] * (len(EDGES) + 1),
             "ranged": 0.0, "inRange": 0.0}
    for w in walls:
        if w in odd:
            continue
        tr = "laminar" if kind == "laminar" else treatment(nut.get(w))
        rng = None if tr == "laminar" else RANGES["low-re"] if trans else RANGES.get(tr)
        s = stats(*got[w], rng)
        rows.append({"name": w, "faces": s["faces"], "area": _sig(s["area"], 6), "min": _sig(s["min"]),
                     "mean": _sig(s["mean"]), "p95": _sig(s["p95"]), "max": _sig(s["max"]), "nut": nut.get(w),
                     "treatment": tr, "range": {"from": rng[0], "to": rng[1]} if rng else None,
                     "inRange": s["inRange"], "below": s["below"], "above": s["above"],
                     "bands": bands_of(s["band"], s["area"]), "state": state(s)})
        why = rng and warning(w, tr, rng, s, trans)
        if why:
            warnings.append(why)
        if tr == "unknown" and kind != "laminar":
            notes.append(f"{w}: nut's condition there ({nut.get(w) or 'not found'}) isn't one Mesh Doctor knows, so "
                         "its y+ isn't judged against a range.")
        every["faces"] += s["faces"]
        every["area"] += s["area"]
        if s["faces"] and s["area"] > 0:
            every["weighted"] += s["mean"] * s["area"]
            every["max"] = s["max"] if every["max"] is None else max(every["max"], s["max"])
            every["band"] = [a + b for a, b in zip(every["band"], s["band"])]
            if rng:
                every["ranged"] += s["area"]
                every["inRange"] += s["inArea"]
    if trans:
        wf = [r["name"] for r in rows if r["treatment"] in ("wall-functions", "spalding")]
        if wf:
            warnings.insert(0, f"{model} predicts transition, which needs a low-Re treatment and y+ under 1 on every "
                               f"wall, but {_names(wf)} {'has' if len(wf) == 1 else 'have'} wall functions.")
    if kind == "laminar":
        notes.append("The case is laminar: its y+ is shown, but with no wall treatment to judge it by.")
    if mean:
        notes.append(f"y+ comes from the mean flow (UMean) of time {t}; where wall functions take it from k, as "
                     "nutkWallFunction does, from k at that time.")
    if odd:
        notes.append(f"Not read: {_names(odd)}, {'a name' if len(odd) == 1 else 'names'} that can't go on foamToVTK's "
                     "command line as it is.")
    area = every["area"]
    doc = {"case": name, "time": t, "decomposed": dec, "processors": len(roots) if dec else 1,
           "flow": "mean" if mean else "instant", "solver": solver, "simulationType": kind, "model": model,
           "transition": trans,
           "walls": {"faces": every["faces"], "area": _sig(area, 6),
                     "mean": _sig(every["weighted"] / area) if area > 0 else None, "max": _sig(every["max"]),
                     "inRange": _pct(every["inRange"], every["ranged"]) if every["ranged"] > 0 else None,
                     "bands": bands_of(every["band"], area)},
           "patches": rows, "warnings": warnings, "notes": notes, "seconds": round(time.time() - t0, 1)}
    return schema.stamp(doc, "yplus")


def text(doc):
    """A case's y+ as lines of text."""
    flow = " (its mean flow)" if doc["flow"] == "mean" else ""
    model = f", {doc['model']}" if doc["model"] else ""
    lines = [f"{doc['case']}: y+ on its walls at time {doc['time']}{flow}{model}"]
    for p in doc["patches"]:
        if not p["faces"]:
            lines.append(f"  {p['name']}: no faces")
            continue
        rng = p["range"]
        within = (f"; {_range_words((rng['from'], rng['to']))} on {p['inRange']:.0f} % of its area ({p['state']})"
                  if rng else "")
        lines.append(f"  {p['name']}: {p['faces']} faces, y+ {p['mean']:.3g} on average, 95 % under {p['p95']:.3g}, "
                     f"highest {p['max']:.3g}; {WORDS[p['treatment']]}{within}")
    w = doc["walls"]
    if w["inRange"] is not None and len(doc["patches"]) > 1:
        lines.append(f"  All walls: {w['inRange']:.0f} % of their area in their range")
    lines += [f"  ! {x}" for x in doc["warnings"]] + [f"  {x}" for x in doc["notes"]]
    return "\n".join(lines)


# ---- the job ----------------------------------------------------------------------------------------------------
def out_file(name):
    return os.path.join(config.settings()["workspace"], FOLDER, name + ".json")


def refusal(name):
    """Why the y+ of case `name` can't be worked out now, as (code, message) with no paths, or None."""
    if not md_api.SAFE.match(name):
        return "bad-request", "bad case name"
    case = tplan._case(name)
    if case is None:
        return "not-found", f"no case {name} in the cases folder"
    if tplan.latest_time(case)[0] is None:
        return "not-ready", (f"{name} has no solved result to work out y+ from (a written time with its face flux, "
                             "phi): solve it first")
    return None


def start(name):
    """Start a yplus job (POST /jobs, kind "yplus"): the job, or a refusal, as md_api's other starts answer.  It works
    from the case's latest result, only reads the case, and writes to <workspace>/.yplus/<name>.json; what it worked
    out before stays until the new one is whole."""
    why = refusal(name)
    if why:
        return md_api._refuse(*why)
    ws = config.settings()["workspace"]
    config.ensure_workspace(ws)
    os.makedirs(os.path.join(ws, FOLDER), mode=0o700, exist_ok=True)
    case = tplan._case(name)
    cmd = [sys.executable, os.path.join(PKG, "yplus.py"), case, "-o", out_file(name)]
    return md_api._submit("yplus", {"name": name}, name, cmd, log=f"{FOLDER}/{name}.log",
                          result=f"{FOLDER}/{name}.json", ram=(case, "post"))


def of(name):
    """GET /yplus/{case}: (the y+ a yplus job worked out of case `name`, None), or (None, (code, message))."""
    if not md_api.SAFE.match(name):
        return None, ("bad-request", "bad case name")
    try:
        return schema.read(out_file(name), "yplus"), None
    except schema.SchemaError as e:
        return None, ("schema-version", f"the y+ of {name}: {getattr(e, 'why', 'newer file version')}")
    except (OSError, ValueError):
        return None, ("not-found", f"no y+ of {name}: a yplus job works it out")


def main(argv=None):
    ap = argparse.ArgumentParser(prog=prog.name() + " yplus", description=__doc__.split("\n\n")[0])
    ap.add_argument("case", help="a case with a written result: its name in the cases folder, or its folder (only "
                                 "read)")
    ap.add_argument("--time", help="the written time to work it out at (default: the latest with its face flux, phi)")
    ap.add_argument("--json", action="store_true", help="print it as JSON, as GET /api/v1/yplus/{case} gives it")
    ap.add_argument("-o", "--out", help="write it here as JSON, whole, instead of printing it")
    a = ap.parse_args(argv)
    case = a.case if os.path.isdir(a.case) else tplan._case(a.case)
    if not case:
        sys.exit(f"yplus: no case {a.case} in the cases folder")
    try:
        doc = of_case(case, a.time, None if os.path.isdir(a.case) else a.case)
    except (ValueError, RuntimeError, MemoryError) as e:
        sys.exit(f"yplus: {e}")
    except OSError as e:
        sys.exit(f"yplus: {e.strerror or e}")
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
