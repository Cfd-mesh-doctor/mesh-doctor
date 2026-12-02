# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""What a case says about itself: force groups, flow direction, up axis, density.

Nothing here knows any particular model.  Everything comes from the case
(postProcessing/, 0*/U, system/) or from config.py:

  force groups   every postProcessing/<name>/<time>/forces.dat (or force.dat)
  moments        on each forces.dat line after its forces, or in moment.dat or moments.dat
                 beside a force.dat; about the CofR its header gives, moved to the origin
  total group    the group with the largest mean |drag| (it contains the others)
  flow           the freestream vector in 0*/U (inlet patch first; binary fields and
                 `$variables` are handled), else the config `flow_axis` (+x)
  up             the config `up_axis`, else a forceCoeffs `liftDir`, else whichever
                 cross-flow axis carries the larger mean total force (downforce/lift
                 beats side force on cars and wings); vertical force is "downforce"
                 when it points down
  rho, |U|       rhoInf in system/, |freestream| from 0*/U

Standard library only.
"""
import gzip, os, re

import config

NUM = r"[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?"
LINE = re.compile(r"^(\S+)\s+(\(.*)$")      # t ((px py pz) (vx vy vz)) [((mpx mpy mpz) (mvx mvy mvz))]
INNER = re.compile(r"\(([^()]*)\)")         # each (x y z) in it
COFR = re.compile(r"^#\s*CofR\s*:\s*\(([^)]*)\)")
MOMENT_FILES = ("moment.dat", "moments.dat")  # beside a force.dat whose lines are columns (total_x ...)
AXES = "xyz"


def read_text(path, n=-1):
    """Text of a file (at most n characters); raises OSError like open()."""
    with open(path, encoding="utf-8", errors="replace") as f:
        return f.read(n)


def _time_dirs(d):
    try:
        ts = [(float(t), os.path.join(d, t)) for t in os.listdir(d) if re.fullmatch(NUM, t)]
    except OSError:
        return []
    return [p for _, p in sorted(ts)]


def force_files(case, pp_dir="postProcessing"):
    """{group: [forces.dat files in time order]} for every forces function object."""
    out = {}
    pp = os.path.join(case, pp_dir)
    try:
        groups = sorted(os.listdir(pp))
    except OSError:
        return out
    for g in groups:
        files = []
        for td in _time_dirs(os.path.join(pp, g)):
            for name in ("forces.dat", "force.dat", "forceCoeffs.dat"):
                f = os.path.join(td, name)
                if os.path.isfile(f):
                    files.append(f)
                    break
        if files:
            out[g] = files
    return out


def _header_vec(line):
    m = re.search(r"\(\s*(" + NUM + r")\s+(" + NUM + r")\s+(" + NUM + r")\s*\)", line)
    return [float(m.group(i)) for i in (1, 2, 3)] if m else None


def _coeff_rows(lines, rho):
    """forceCoeffs.dat back to forces: F = 1/2 rho U^2 A (Cd dragDir + Cl liftDir).
    The file has no side-force coefficient, so the third axis stays 0."""
    hv, cols, rows = {}, None, []
    for line in lines:
        if line.startswith("#"):
            m = re.match(r"#\s*(\w+)\s*:\s*(.+)$", line)
            if m:
                hv[m.group(1)] = m.group(2).strip()
            h = line[1:].split()
            if h[:1] == ["Time"]:
                cols = h
            continue
        if not cols or "Cd" not in cols or "Cl" not in cols:
            continue
        try:
            q = 0.5 * rho * float(hv["magUInf"]) ** 2 * float(hv["Aref"])
            dd, ld = _header_vec(hv["dragDir"]), _header_vec(hv["liftDir"])
            t = line.split()
            cd, cl = float(t[cols.index("Cd")]), float(t[cols.index("Cl")])
            rows.append((float(t[0]), *(q * (cd * dd[i] + cl * ld[i]) for i in range(3))))
        except (KeyError, ValueError, IndexError, TypeError):
            pass
    return rows


def _cofr(lines):
    """The CofR a forces file's header gives, (x, y, z), or None."""
    for line in lines:
        if not line.startswith("#"):
            break
        m = COFR.match(line)
        if m:
            try:
                v = tuple(float(x) for x in m.group(1).split())
            except ValueError:
                return None
            return v if len(v) == 3 else None
    return None


def _columns(lines):
    """{t: (x, y, z)} of the total_x, total_y and total_z columns of a force.dat or moment.dat, and its header's
    CofR."""
    idx, out = None, {}
    for line in lines:
        if line.startswith("#"):
            h = line[1:].split()
            if "total_x" in h:
                idx = h.index("total_x")
            continue
        if idx is None:
            continue
        t = line.split()
        try:
            out[float(t[0])] = (float(t[idx]), float(t[idx + 1]), float(t[idx + 2]))
        except (ValueError, IndexError):
            pass
    return out, _cofr(lines)


def _about_origin(m, c, f):
    """A moment m about point c moved to the origin: m + c x f."""
    return (m[0] + c[1] * f[2] - c[2] * f[1], m[1] + c[2] * f[0] - c[0] * f[2], m[2] + c[0] * f[1] - c[1] * f[0])


def _rows(path, rho=1.0, moments=False):
    """[(t, Fx, Fy, Fz)] from one forces file; handles both OpenFOAM forces
    layouts and forceCoeffs.dat (converted with rho = rhoInf).  Each line's
    vectors are added up: pressure, viscous and porous.  With `moments`,
    [(t, Fx, Fy, Fz, Mx, My, Mz)]: the moment about the origin, from the one the
    file gives about the CofR in its header (on each line after the forces, or
    in a moment.dat or moments.dat beside a force.dat); Mx, My and Mz are None
    where it gives none, or no CofR (a forceCoeffs.dat)."""
    rows = []
    try:
        lines = read_text(path).splitlines()
    except OSError:
        return rows
    if os.path.basename(path) == "forceCoeffs.dat":
        return [r + (None, None, None) for r in _coeff_rows(lines, rho)] if moments else _coeff_rows(lines, rho)
    cofr = _cofr(lines) if moments else None
    columns = {}
    for line in lines:
        if line.startswith("#"):
            if "total_x" in line[1:].split():
                columns = None              # a force.dat of columns: read whole below
            continue
        if columns is None:
            break
        m = LINE.match(line)
        if not m:
            continue
        try:
            vs = [[float(x) for x in v.split()] for v in INNER.findall(m.group(2))]
            if not vs or any(len(v) != 3 for v in vs):
                continue
            half = len(vs) // 2 if len(vs) in (4, 6) else len(vs)       # forces, then moments: 2 or 3 vectors each
            f = tuple(sum(v[i] for v in vs[:half]) for i in range(3))
            row = (float(m.group(1)), *f)
            if moments:
                mo = tuple(sum(v[i] for v in vs[half:]) for i in range(3)) if half < len(vs) and cofr else None
                row += _about_origin(mo, cofr, f) if mo else (None, None, None)
            rows.append(row)
        except ValueError:
            pass
    if columns is None:                     # force.dat in columns (total_x ...), its moments beside it
        forces, cofr = _columns(lines)
        mom, mc = {}, None
        if moments:
            for name in MOMENT_FILES:
                try:
                    mom, mc = _columns(read_text(os.path.join(os.path.dirname(path), name)).splitlines())
                except OSError:
                    continue
                break
        c = mc or cofr
        rows = []
        for t in sorted(forces):
            f = forces[t]
            if not moments:
                rows.append((t, *f))
            else:
                mo = mom.get(t)
                rows.append((t, *f, *(_about_origin(mo, c, f) if mo and c else (None, None, None))))
    return rows


def parse_forces(case, pp_dir="postProcessing", moments=False):
    """{group: {"Time": [...], "Fx": [...], "Fy": [...], "Fz": [...]}}; a restart's later file wins.  With
    `moments`, a group whose every row has a moment has its "Mx", "My" and "Mz" about the origin too (_rows)."""
    out = {}
    ff = force_files(case, pp_dir)
    rho = (rho_inf(case) or 1.0) if any(f.endswith("forceCoeffs.dat") for fs in ff.values() for f in fs) else 1.0
    for g, files in ff.items():
        byt = {}
        for f in files:
            for row in _rows(f, rho, moments):
                byt[row[0]] = row[1:]
        if byt:
            ts = sorted(byt)
            out[g] = {"Time": ts, "Fx": [byt[t][0] for t in ts], "Fy": [byt[t][1] for t in ts],
                      "Fz": [byt[t][2] for t in ts]}
            if moments and all(byt[t][3] is not None for t in ts):
                out[g].update({"Mx": [byt[t][3] for t in ts], "My": [byt[t][4] for t in ts],
                               "Mz": [byt[t][5] for t in ts]})
    return out


CHUNK = 400_000
NCOMP = {b"scalar": 1, b"vector": 3, b"symmTensor": 6, b"tensor": 9}


def field_text(path):
    """A field file as text with a big nonuniform internalField list left out.

    A binary list is seeked over (its length is in the header), so a field of
    millions of cells costs two small reads.  An ASCII list is scanned in chunks
    until boundaryField.  Returns None when the file can't be read."""
    try:
        fh = open(path, "rb")
    except OSError:
        return None
    with fh:
        head = fh.read(CHUNK)
        m = re.search(rb"internalField\s+nonuniform\s+List<(\w+)>\s*(\d+)\s*\(", head)
        if not m:
            return head.decode("utf-8", "replace")
        if re.search(rb"\bformat\s+binary", head[:m.start()]):
            size = 4 if re.search(rb"scalar\s*=\s*32", head[:m.start()]) else 8
            fh.seek(m.end() + int(m.group(2)) * NCOMP.get(m.group(1), 3) * size)
            return (head[:m.start()] + fh.read(CHUNK)).decode("utf-8", "replace")
        buf, at = head, head.find(b"boundaryField", m.end())
        while at < 0:
            more = fh.read(4 * CHUNK)
            if not more:
                return head[:m.start()].decode("utf-8", "replace")
            buf = buf[-32:] + more
            at = buf.find(b"boundaryField")
        return (head[:m.start()] + buf[at:at + CHUNK]).decode("utf-8", "replace")


def boundary_field(path):
    """(the bytes of a field file from its boundaryField to its end, whether it is binary, the size of its scalars
    in bytes), every patch's entry whole: its internalField's list seeked over (binary) or scanned past in chunks
    (ASCII), plain or .gz; None when it can't be read or has no boundaryField."""
    try:
        fh = (gzip.open if path.endswith(".gz") else open)(path, "rb")
    except OSError:
        return None
    try:
        with fh:
            head = fh.read(CHUNK)
            m = re.search(rb"internalField\s+nonuniform\s+List<(\w+)>\s*(\d+)\s*\(", head)
            top = head[:m.start()] if m else head
            binary = re.search(rb"\bformat\s+binary", top) is not None
            size = 4 if re.search(rb"scalar\s*=\s*32", top) else 8
            if m and binary:
                fh.seek(m.end() + int(m.group(2)) * NCOMP.get(m.group(1), 3) * size)
                buf = fh.read()
            else:
                buf, at = head, head.find(b"boundaryField", m.end() if m else 0)
                while at < 0:
                    more = fh.read(4 * CHUNK)
                    if not more:
                        return None
                    buf = buf[-32:] + more
                    at = buf.find(b"boundaryField")
                buf = buf[at:] + fh.read()
    except (OSError, EOFError):
        return None
    at = buf.find(b"boundaryField")
    return (buf[at:], binary, size) if at >= 0 else None


def _vector(txt, value, variables):
    """(x, y, z) from `uniform (x y z)`, `uniform $name` or `$name`, else None."""
    value = value.strip()
    v = re.fullmatch(r"(?:uniform\s+)?\$\{?(\w+)\}?", value)
    if v:
        value = variables.get(v.group(1), "")
    m = re.search(r"\(\s*(" + NUM + r")\s+(" + NUM + r")\s+(" + NUM + r")\s*\)", value)
    return [float(m.group(i)) for i in (1, 2, 3)] if m else None


def _variables(txt, path, case):
    """`name (x y z);` entries of the file and of the files it #includes."""
    out = {}
    texts = [txt]
    for inc in re.findall(r'#include(?:Etc)?\s+"([^"]+)"', txt)[:8]:
        f = inc.replace("$FOAM_CASE", case).replace("${FOAM_CASE}", case)
        f = f if os.path.isabs(f) else os.path.join(os.path.dirname(path), f)
        try:
            texts.append(read_text(f, CHUNK))
        except OSError:
            pass
    for t in texts:
        for k, val in re.findall(r"^\s*(\w+)\s+(\([^;()]*\))\s*;", t, re.M):
            out.setdefault(k, val)
    return out


TIME_LINE = re.compile(r"^Time = (" + NUM + r")s?\s*$")
RES_LINE = re.compile(r"Solving for (\w+), Initial residual = (" + NUM + r")")


PIMPLE_LINE = re.compile(r"^PIMPLE: Iteration (\d+)")
COURANT_LINE = re.compile(r"^Courant Number mean: (" + NUM + r") max: (" + NUM + r")")
BOUNDING_LINE = re.compile(r"^bounding (\w+)")
DELTAT_LINE = re.compile(r"^deltaT = (" + NUM + r")\s*$")


def transient(case):
    """True unless system/fvSchemes says ddtSchemes { default steadyState; }."""
    path = os.path.join(case, "system", "fvSchemes")
    m = re.search(r"ddtSchemes\s*\{([^}]*)\}", read_text(path) if os.path.isfile(path) else "")
    d = re.search(r"default\s+(\w+)", m.group(1)) if m else None
    return bool(d) and d.group(1) != "steadyState"


def step_stats(paths, field="p"):
    """Per time step of a transient log: [{t, first, last, outer, deltaT, coMean,
    coMax, bounded}].  `first` is the initial residual of the first `field` solve
    in the step, `last` that of the first solve in the last PIMPLE outer iteration
    (how far the outer loop converged the step), `deltaT` the step's time step (the
    log's deltaT line before it, which an adjustable time step prints, else the time
    since the step before), `bounded` the names of fields bounded in the step.
    Values are None where the log does not say."""
    steps, byt = [], {}
    for path in paths:
        try:
            fh = open(path, encoding="utf-8", errors="replace")
        except OSError:
            continue
        with fh:
            cur, dt = None, None
            for line in fh:
                m = TIME_LINE.match(line)
                if m:
                    t = float(m.group(1))
                    cur = byt[t] = {"t": t, "first": None, "last": None, "outer": 0, "deltaT": dt,
                                    "coMean": None, "coMax": None, "bounded": [], "_new": True}
                    dt = None
                    continue
                m = DELTAT_LINE.match(line)
                if m:                       # printed before the Time line of the step it is for
                    dt = float(m.group(1))
                    continue
                if cur is None:
                    continue
                m = PIMPLE_LINE.match(line)
                if m:
                    cur["outer"], cur["_new"] = int(m.group(1)), True
                    continue
                m = RES_LINE.search(line)
                if m and m.group(1) == field and cur["_new"]:
                    r = float(m.group(2))
                    if cur["first"] is None:
                        cur["first"] = r
                    cur["last"], cur["_new"] = r, False
                    continue
                m = COURANT_LINE.match(line)
                if m:
                    cur["coMean"], cur["coMax"] = float(m.group(1)), float(m.group(2))
                    continue
                m = BOUNDING_LINE.match(line)
                if m and m.group(1) not in cur["bounded"]:
                    cur["bounded"].append(m.group(1))
    prev = None
    for t in sorted(byt):
        s = byt[t]
        s.pop("_new")
        if s["deltaT"] is None and prev is not None:
            s["deltaT"] = t - prev          # a fixed time step: the time since the step before
        prev = t
        if s["first"] is not None:
            steps.append(s)
    return steps


def solver_logs(case, names=("log.foamRun*",)):
    """The case's solver logs, oldest first (a later log wins where times repeat)."""
    import glob
    files = [f for n in names for f in glob.glob(os.path.join(case, n))]
    return sorted(set(files), key=lambda f: os.path.getmtime(f))


def log_residuals(paths):
    """Initial residuals per time step read from solver logs, for cases without a
    `residuals` function object: {"Time": [...], field: [...]} (None where a field
    was not solved).  The first solve of a field in a time step counts, which is
    what the residuals function object records."""
    byt, fields = {}, []
    for path in paths:
        try:
            fh = open(path, encoding="utf-8", errors="replace")
        except OSError:
            continue
        with fh:
            cur = None
            for line in fh:
                m = TIME_LINE.match(line)
                if m:
                    cur = byt[float(m.group(1))] = {}
                    continue
                if cur is None:
                    continue
                m = RES_LINE.search(line)
                if m and m.group(1) not in cur:
                    cur[m.group(1)] = float(m.group(2))
                    if m.group(1) not in fields:
                        fields.append(m.group(1))
    ts = [t for t in sorted(byt) if byt[t]]
    if not ts:
        return {}
    out = {"Time": ts}
    for f in fields:
        out[f] = [byt[t].get(f) for t in ts]
    return out


_fs_cache = {}


def freestream(case):
    """freestream_uncached, remembered until one of the U files changes."""
    names = ["0", "0.orig", "0.warm", "0.cold"]
    stamp = []
    for f in [os.path.join(case, n, "U") for n in names] + \
             [os.path.join(case, "processor0", n, "U") for n in names]:
        try:
            stamp.append(os.stat(f).st_mtime)
        except OSError:
            stamp.append(None)
    hit = _fs_cache.get(case)
    if hit and hit[0] == stamp:
        return hit[1]
    v = freestream_uncached(case)
    _fs_cache[case] = (stamp, v)
    return v


def freestream_uncached(case):
    """The freestream velocity vector from the case's initial U.

    Looks at 0, 0.orig, 0.warm, 0.cold (also in processor0): first the value of a
    patch whose name contains "inlet" or whose type is freestream-like, then a
    uniform internalField, then any non-zero uniform vector."""
    names = ["0", "0.orig", "0.warm", "0.cold"]
    cands = [os.path.join(case, n, "U") for n in names] + \
            [os.path.join(case, "processor0", n, "U") for n in names]
    for f in cands:
        txt = field_text(f)
        if not txt:
            continue
        var = _variables(txt, f, case)
        i = txt.find("boundaryField")
        bnd = txt[i:] if i >= 0 else ""
        tries = []
        for name, body in re.findall(r'("?[\w.*|()-]+"?)\s*\{([^{}]*)\}', bnd):
            typ = re.search(r"\btype\s+(\w+)", body)
            inletish = "inlet" in name.lower() or (typ and "freestream" in typ.group(1).lower())
            for key in ("freestreamValue", "inletValue", "value"):
                m = re.search(r"\b" + key + r"\s+([^;]+);", body)
                if m:
                    tries.append((0 if inletish else 2, m.group(1)))
        m = re.search(r"internalField\s+([^;]+);", txt)
        if m:
            tries.append((1, m.group(1)))
        for _, val in sorted(tries, key=lambda x: x[0]):
            v = _vector(txt, val, var)
            if v and any(abs(x) > 1e-12 for x in v):
                return v
    return None


def lift_dir(case):
    """liftDir of a forceCoeffs function object in system/, as (axis, sign), else None."""
    sysd = os.path.join(case, "system")
    try:
        names = sorted(os.listdir(sysd))
    except OSError:
        return None
    for n in names:
        try:
            txt = read_text(os.path.join(sysd, n), CHUNK)
        except OSError:
            continue
        m = re.search(r"^\s*liftDir\s*\(\s*(" + NUM + r")\s+(" + NUM + r")\s+(" + NUM + r")\s*\)", txt, re.M)
        if m:
            v = [float(m.group(i)) for i in (1, 2, 3)]
            a = max(range(3), key=lambda i: abs(v[i]))
            if abs(v[a]) > 0.9 * sum(x * x for x in v) ** 0.5:      # axis-aligned only
                return a, (1 if v[a] > 0 else -1)
    return None


def rho_inf(case):
    """rhoInf from the case's function-object settings (None if not found)."""
    sysd = os.path.join(case, "system")
    try:
        names = os.listdir(sysd)
    except OSError:
        return None
    for n in sorted(names):
        try:
            txt = read_text(os.path.join(sysd, n), CHUNK)
        except OSError:
            continue
        m = re.search(r"^\s*rhoInf\s+(" + NUM + r")\s*;", txt, re.M)
        if m:
            return float(m.group(1))
    return None


def _axis_setting(key):
    v = (config.settings().get(key) or "").strip().lower()
    m = re.fullmatch(r"([+-]?)([xyz])", v)
    return (AXES.index(m.group(2)), -1 if m.group(1) == "-" else 1) if m else None


def flow(case):
    """(axis index, sign, |U| or None, where it came from)."""
    u = freestream(case)
    if u:
        a = max(range(3), key=lambda i: abs(u[i]))
        return a, (1 if u[a] > 0 else -1), sum(x * x for x in u) ** 0.5, "0/U"
    s = _axis_setting("flow_axis")
    if s:
        return s[0], s[1], None, "config flow_axis"
    return 0, 1, None, "default +x"


def _mean(x):
    return sum(x) / len(x) if x else 0.0


def describe(case, frc=None):
    """How to read the forces of this case.

    Returns {"total": group, "flowAxis", "flowSign", "upAxis", "upSign", "vertical":
    "downforce"|"lift", "Uinf", "rho", "groups": [...], "source": {...}}.
    Drag of a row = flowSign * F[flowAxis]; vertical = upSign * F[upAxis].
    """
    frc = parse_forces(case) if frc is None else frc
    fa, fs, uinf, fsrc = flow(case)
    keys = ("Fx", "Fy", "Fz")
    groups = sorted(frc, key=lambda g: -abs(_mean(frc[g][keys[fa]][-200:])))
    total = groups[0] if groups else None
    cross = [i for i in range(3) if i != fa]
    s = _axis_setting("up_axis")
    ld = lift_dir(case)
    if s and s[0] != fa:
        ua, usrc = s[0], "config up_axis"
    elif ld and ld[0] != fa:
        ua, usrc = ld[0], "forceCoeffs liftDir"
    elif total:
        ua = max(cross, key=lambda i: abs(_mean(frc[total][keys[i]][-200:])))
        usrc = "largest cross-flow force"
    else:
        ua, usrc = cross[0], "default"
    fz = _mean(frc[total][keys[ua]][-200:]) if total else 0.0
    down = fz < 0
    return {"total": total, "groups": groups, "flowAxis": fa, "flowSign": fs,
            "upAxis": ua, "upSign": -1 if down else 1, "vertical": "downforce" if down else "lift",
            "Uinf": uinf, "rho": rho_inf(case),
            "source": {"flow": fsrc, "up": usrc}}


def series(frc, d, group, what):
    """[(t, value)] for one group: what = "drag" or "vertical"."""
    F = frc.get(group)
    if not F:
        return []
    keys = ("Fx", "Fy", "Fz")
    if what == "drag":
        k, s = keys[d["flowAxis"]], d["flowSign"]
    else:
        k, s = keys[d["upAxis"]], d["upSign"]
    return [(t, s * v) for t, v in zip(F["Time"], F[k])]


def every(rows, k):
    """Every kth of rows from the first, and the last: once, as the step may have kept it already. A series thinned
    for a chart (a run's forces and residuals, an A/B test's residual history) then ends where it does."""
    kept = list(rows[::k])
    if rows and (len(rows) - 1) % k:
        kept.append(rows[-1])
    return kept
