# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""A solved case's results: each force group's drag and vertical force over an averaging window, how sure they are,
its coefficients, how far its residuals fell, and plain warnings.

    python3 -m meshdoctor results <case> [--from T] [--to T] [--json]

<case> is a case in the cases folder with a force history (a run Mesh Doctor solved, or a case you solved yourself),
or its folder; it is only read.  The averaging window is the judge's by default (abtest.judge): a steady run's last
two judge windows (each half the run's iterations, 10 to 200), a transient run's from when its forces settled, else
its last two windows of time steps.  --from and --to set it (iterations, or seconds of flow); --to alone takes the run
as it was then, as the judge's --to does.

For each force group (caseinfo: every forces or forceCoeffs function object's postProcessing folder), its drag and its
vertical force (downforce or lift, as caseinfo.describe reads the case) over the window: the mean, the standard
deviation, the drift (the change between the window's two halves, over the mean) and the uncertainty of the mean
(abtest.batch_means: the larger of the 95 % interval of 5 batch means and half their spread), in N.  CdA and ClA are
those forces over q = 1/2 rho U^2 (m^2: rho the case's rhoInf, U its freestream speed), and L/D the vertical force over
the drag.  Cd and Cl are given only for a group whose patches a forceCoeffs function object covers with its own Aref,
with its own magUInf and rhoInf, as OpenFOAM's forceCoeffs takes them; like ClA, Cl is in the vertical force's own
direction (positive downforce, for a car with downforce).  Each residual's first level (the largest of its first
values), its final level (the median of its last values up to the window's end) and how many orders it fell; and the
judge's verdict on the run.  With the case's axles (balance.py: set per case, kept in the workspace), each group
whose forces function object writes its moments has its balance too: the front and rear axles' shares of its
vertical force (N), the share on the front axle and its centre of pressure (m behind the front axle), each over the
window as its forces are (the share and the centre of pressure as ratios of its means: ratio_quantity); balanceGroup names the group whose balance is the whole car's (the total group, or one
over the same patches when the total's function object writes no moments).  A whole model (no single symmetry
plane) has each group's side force too (N), and with its axles its yaw and roll moments (N m).  Plain warnings: a
drift over DRIFT_WARN says to run longer before comparing; a single symmetry plane in the mesh's boundary says the
forces may be for half a model; axles that can't be used, as its forces have no moments, and a vertical force too
small for a share on the front axle.  GET /api/v1/results/{case} answers the same, and GET /api/v1/results (listing)
gives every case's in the cases folder that has a force history, newest first.
GET /api/v1/results/{case}/forces (history) gives each group's drag and vertical force over the whole run, thinned to
about POINTS runs of values, each kept by its lowest and highest, for charts, and with its axles the front axle's
share of the vertical force.
"""
import argparse, json, math, os, re, statistics, sys, time

import abtest
import balance
import caseinfo
import pictures
import prog
import ramguard
import schema
import tplan
import transient

DRIFT_WARN = 0.01    # a drift over 1 %: run longer before comparing (the cfd-results skill's rule)
SMALL = 0.01         # a force under 1 % of the total group's drag is too small for its drift to be judged
POINTS = 1000        # a force history for charts: thinned to this many runs of values, each kept by its extremes
FIRST = 10           # a residual's first level: the largest of its first FIRST values
LAST = 20            # its final level: the median of its last LAST values up to the window's end
SYMMETRY = ("symmetryPlane", "symmetry")
WORDS = {"drag": "drag", "downforce": "downforce", "lift": "lift"}
NAMED = re.compile(r"(?<![\w.:#$-])([A-Za-z_][\w.:-]*)\s*\{")    # a dictionary's name and its opening brace
ASK = object()      # of_case and history: the axles of the case of that name in the cases folder (balance.get)


def _own(body):
    """A dictionary's own entries: the text of `name { ... }` at its first level, its sub-dictionaries left out."""
    out, depth = [], 0
    for ch in body:
        if ch in "{}":
            depth += 1 if ch == "{" else -1
        elif depth == 1:
            out.append(ch)
    return "".join(out)


def _dicts(text):
    """(name, its own entries' text) of each dictionary `name { ... }` in `text`, at any depth, wherever its name
    stands on its line (a generated case may write one after other entries), its braces matched."""
    for m in NAMED.finditer(text):
        depth, i = 0, m.end() - 1
        while i < len(text):
            depth += {"{": 1, "}": -1}.get(text[i], 0)
            if depth == 0:
                yield m.group(1), _own(text[m.end() - 1:i + 1])
                break
            i += 1


def function_objects(case):
    """{name: {"type", "patches", "Aref", "magUInf", "rhoInf"}} of the forces and forceCoeffs function objects in
    system/controlDict and system/functions, comments left out (a number None where the object doesn't give it; the
    first of a name counts)."""
    out = {}
    for f in ("controlDict", "functions"):
        for name, body in _dicts(transient.blank(transient.read(os.path.join(case, "system", f)))):
            kind = re.search(r"\btype\s+(forces|forceCoeffs)\s*;", body)
            if name in out or not kind:
                continue
            pats = re.search(r"\bpatches\s*\(([^)]*)\)", body)

            def number(key):
                v = re.search(r"\b" + key + r"\s+(" + caseinfo.NUM + r")\s*;", body)
                return float(v.group(1)) if v else None
            out[name] = {"type": kind.group(1), "patches": [w.strip('"') for w in pats.group(1).split()] if pats else None,
                         "Aref": number("Aref"), "magUInf": number("magUInf"), "rhoInf": number("rhoInf")}
    return out


def _coeff_header(path):
    """{"Aref", "magUInf"} from the header of a forceCoeffs.dat, as OpenFOAM writes them."""
    head = {}
    try:
        with open(path, encoding="utf-8", errors="replace") as fh:
            for line in fh:
                if not line.startswith("#"):
                    break
                m = re.match(r"#\s*(Aref|magUInf)\s*:\s*(" + caseinfo.NUM + r")\s*$", line)
                if m:
                    head[m.group(1)] = float(m.group(2))
    except OSError:
        pass
    return head


def reference(case, group, objects, rho):
    """(Aref, q) of the forceCoeffs function object that covers group `group`'s patches (the group's own, or one with
    the same patches), q = 1/2 rhoInf magUInf^2 with its own settings (rho, the case's, where it gives none); (None,
    None) when none does."""
    own = objects.get(group) or {}
    found = [own] if own.get("type") == "forceCoeffs" else []
    if own.get("patches"):
        found += [o for o in objects.values() if o["type"] == "forceCoeffs" and o is not own
                  and sorted(o["patches"] or []) == sorted(own["patches"])]
    for o in found:
        a, u, r = o["Aref"], o["magUInf"], o["rhoInf"] or rho
        if a and u and r:
            return a, 0.5 * r * u * u
    files = caseinfo.force_files(case).get(group) or []
    if files and files[-1].endswith("forceCoeffs.dat") and rho:     # a forceCoeffs group set up outside system/
        head = _coeff_header(files[-1])
        if head.get("Aref") and head.get("magUInf"):
            return head["Aref"], 0.5 * rho * head["magUInf"] ** 2
    return None, None


def symmetry_planes(case):
    """The symmetry patches of the case's mesh (its whole mesh's boundary, else processor0's)."""
    procs = pictures.processors(case)
    b = pictures.boundary(case) or (pictures.boundary(case, procs[0]) if procs else {})
    return [p for p, (kind, _) in b.items() if kind in SYMMETRY]


def quantity(values):
    """The mean, standard deviation, drift and uncertainty of the mean (None with fewer than 25 values) of a force
    over the window, in N; None with fewer than 2 values.  Values that aren't finite (a diverged run's) are left out."""
    values = [v for v in values if math.isfinite(v)]
    if len(values) < 2:
        return None
    mean = statistics.fmean(values)
    half = len(values) // 2
    a, b = statistics.fmean(values[:half]), statistics.fmean(values[half:])
    bm = abtest.batch_means(values)
    return {"mean": mean, "sd": statistics.pstdev(values),
            "drift": abs(b - a) / abs(mean) if mean else (0.0 if a == b else None),
            "u": bm["u"] if bm else None, "n": len(values)}


def ratio_quantity(top, bottom, scale=1.0):
    """A ratio of two forces over the window, as quantity() gives a force: scale times the ratio of their means (not
    the mean of each value's ratio, which a swinging bottom skews: one of 2 N and one of 10 N under a top of 1 N and
    3 N average 0.4, against the 0.333 of their means), its standard deviation by the delta method, its drift between
    the ratios of the window's two halves and its uncertainty from the ratios of 5 batch means, as abtest.batch_means
    gives a force's (None with fewer than 25 values); None with fewer than 2 values or a bottom whose mean is 0.
    Pairs that aren't finite (a diverged run's) are left out."""
    rows = [(a, b) for a, b in zip(top, bottom) if math.isfinite(a) and math.isfinite(b)]

    def ratio(part):
        mb = statistics.fmean(b for _, b in part)
        return scale * statistics.fmean(a for a, _ in part) / mb if mb else None

    mean = ratio(rows) if len(rows) >= 2 else None
    if mean is None:
        return None
    mb = statistics.fmean(b for _, b in rows)
    half = len(rows) // 2
    ra, rb = ratio(rows[:half]), ratio(rows[half:])
    if ra is None or rb is None:
        drift = None
    else:
        drift = abs(rb - ra) / abs(mean) if mean else (0.0 if ra == rb else None)
    sd = statistics.pstdev([(scale * a - mean * b) / mb for a, b in rows])
    nb, u = 5, None
    n = len(rows) // nb
    if n >= 5:
        bm = [ratio(rows[i * n:(i + 1) * n]) for i in range(nb)]
        if None not in bm:
            u = max(abtest.T95.get(nb - 1, 2.0) * statistics.stdev(bm) / nb ** 0.5, (max(bm) - min(bm)) / 2)
    return {"mean": mean, "sd": sd, "drift": drift, "u": u, "n": len(rows)}


def _upto(table, to):
    return abtest.upto(table, to) if to is not None else table


def window(res, frc, d, total, unsteady, t_from=None, t_to=None):
    """(from, to, how) of the averaging window: the forces after `from` up to and with `to`.  How: "given" (--from),
    "settled" (a transient run's forces, from when they settled), or "judge" (the judge's: a steady run's last two
    windows of iterations, a transient run's last two windows of time steps)."""
    s = caseinfo.series(frc, d, total, "drag")
    end = s[-1][0] if s else None
    to = end if t_to is None or end is None else min(t_to, end)
    if t_from is not None:
        return t_from, to, "given"
    if not s:
        return None, to, "judge"
    w = abtest.auto_window(len(res.get("Time") or []) or len(s))
    if unsteady:
        settled = abtest.settled_at(frc, d, total)
        if settled is not None:
            return settled, to, "settled"
        return s[max(0, len(s) - 2 * w - 1)][0], to, "judge"
    return max(0, to - 2 * w), to, "judge"                # a run shorter than two windows: all of it


def residual_levels(res):
    """{field: {"first", "final", "orders"}}: the largest of its first FIRST values, the median of its last LAST
    values, and how many orders of ten it fell between them (None where it can't say)."""
    out = {}
    for k, v in res.items():
        if k == "Time":
            continue
        x = [r for r in v if r is not None]
        if not x:
            continue
        first, final = max(x[:FIRST]), statistics.median(x[-LAST:])
        orders = math.log10(first / final) if first > 0 and final > 0 else None
        out[k] = {"first": first, "final": final, "orders": round(orders, 2) + 0.0 if orders is not None else None}
    return out


def updated(case):
    """When the case's force history was last written (UTC, ISO 8601), or None."""
    stamps = []
    for files in caseinfo.force_files(case).values():
        for f in files:
            try:
                stamps.append(os.path.getmtime(f))
            except OSError:
                pass
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(max(stamps))) if stamps else None


def axles_of(case, name):
    """The axles of case folder `case` (balance.get): those of the case of that name in the cases folder, when that
    is this folder; else None."""
    import md_api
    if not md_api.SAFE.match(name or ""):
        return None
    found = tplan._case(name)
    return balance.get(name) if found and os.path.realpath(found) == os.path.realpath(case) else None


def of_case(case, t_from=None, t_to=None, name=None, axles=ASK):
    """The results document of case folder `case` (results schema), or raises ValueError(code, message), the message
    naming no folders.  Its balance takes `axles` ({"front", "wheelbase", "ground"}, or None for none), by default
    the case's own (axles_of)."""
    name = name or os.path.basename(os.path.normpath(case))
    if t_from is not None and t_to is not None and t_from >= t_to:
        raise ValueError("bad-request", f"the window's from ({t_from:g}) must come before its to ({t_to:g})")
    axles = axles_of(case, name) if axles is ASK else axles
    frc = caseinfo.parse_forces(case, moments=True)
    if not frc:
        raise ValueError("not-ready", f"{name} has no force history yet: its forces or forceCoeffs function objects "
                                      "write one, in postProcessing, as it solves")
    res = abtest.parse_residuals(case)
    res, frc_to = _upto(res, t_to), {g: _upto(F, t_to) for g, F in frc.items()}
    frc_to = {g: F for g, F in frc_to.items() if F.get("Time")}
    if not frc_to:
        raise ValueError("not-ready", f"{name}'s force history starts after {t_to:g}")
    unsteady = caseinfo.transient(case)
    d = caseinfo.describe(case, frc_to)
    total = d["total"]
    if len(frc_to[total]["Time"]) < 2:
        raise ValueError("not-ready", f"{name} has too few forces to average yet: let it solve longer")
    t0, t1, how = window(res, frc_to, d, total, unsteady, t_from, t_to)
    if t0 is not None and t1 is not None and t0 >= t1:
        raise ValueError("not-ready", f"{name}'s forces end at {t1:g}, before the window's from ({t0:g}): pick an "
                                      "earlier from, or let it solve longer")
    rho, uinf = d["rho"], d["Uinf"]
    q = 0.5 * rho * uinf * uinf if rho and uinf else None
    objects = function_objects(case)
    vert = d["vertical"]
    sym = symmetry_planes(case)
    whole = len(sym) != 1                   # a single symmetry plane may be half a model: no side force, yaw or roll
    groups, drift = [], []
    ref = None
    for g in d["groups"]:
        got = {}
        for what in ("drag", "vertical"):
            got[what] = quantity([v for t, v in caseinfo.series(frc_to, d, g, what) if t0 < t <= t1])
        if got["drag"] is None:
            continue
        if g == total:
            ref = abs(got["drag"]["mean"])
        area, qc = reference(case, g, objects, rho)
        dm = got["drag"]["mean"]
        vm = got["vertical"]["mean"] if got["vertical"] else None
        groups.append({
            "name": g, "total": g == total, "patches": (objects.get(g) or {}).get("patches"),
            "drag": got["drag"], "vertical": got["vertical"],
            "CdA": dm / q if q else None, "ClA": vm / q if q and vm is not None else None,
            "LD": vm / dm if vm is not None and dm else None,
            "Aref": area, "Cd": dm / (qc * area) if area else None,
            "Cl": vm / (qc * area) if area and vm is not None else None,
            **group_balance(frc_to[g], d, axles, whole, t0, t1, dm)})
    if not groups:
        raise ValueError("not-ready", f"{name} has no forces to average between {t0:g} and {t1:g}: pick a wider "
                                      "window, or let it solve longer")
    groups.sort(key=lambda r: (not r["total"], -abs(r["drag"]["mean"])))
    for r in groups:
        for what, word in (("drag", "drag"), ("vertical", WORDS[vert])):
            v = r[what]
            if v and v["drift"] is not None and v["drift"] > DRIFT_WARN and abs(v["mean"]) >= SMALL * (ref or 0):
                drift.append(f"{r['name']} {word} {v['drift'] * 100:.1f} %")
    warnings = []
    if drift:
        warnings.append("Still drifting over the window (over 1 % between its two halves): " + ", ".join(drift)
                        + ". Run longer before comparing these with another run.")
    moments = any("Mx" in F for F in frc_to.values())
    whose = balance_group(groups, objects)
    if axles and not moments:
        warnings.append("No balance: its force history has no moments (a forces function object writes them with "
                        "its forces, about its CofR; a forceCoeffs one doesn't), so its axles can't be used.")
    elif axles and whose is None:
        warnings.append(f"No balance for the whole: its total group ({groups[0]['name']}) has no moments, and no "
                        "group over the same patches has; each group with moments has its own.")
    elif axles and next(r for r in groups if r["name"] == whose)["balance"]["share"] is None:
        warnings.append(f"No share on the front axle or centre of pressure: its {WORDS[vert]} is under "
                        f"{balance.SHARE_MIN * 100:g} % of its drag.")
    if len(sym) == 1:
        warnings.append(f"Its mesh has a symmetry plane ({sym[0]}): if it is half a model, its forces, CdA and ClA "
                        "are for the half, so double them for the whole; Cd and Cl are as its forceCoeffs takes them.")
    if q is None:
        warnings.append("No CdA or ClA: " + ("its freestream speed isn't found in its 0/U" if not uinf
                                             else "its rhoInf isn't found in its system folder") + ".")
    judged = abtest.judge(case, None, to=t_to)
    times = frc_to[total]["Time"]
    doc = {"case": name, "transient": unsteady,
           "axes": {"flow": ("-" if d["flowSign"] < 0 else "+") + "xyz"[d["flowAxis"]], "up": "xyz"[d["upAxis"]],
                    "vertical": vert, "source": d["source"]},
           "Uinf": uinf, "rho": rho, "q": q, "cells": ramguard.mesh_cells(case), "updated": updated(case),
           "axles": {**axles, "rear": balance.rear(d, axles)} if axles else None, "moments": moments,
           "balanceGroup": whose,
           "start": times[0], "end": times[-1],
           "window": {"from": t0, "to": t1, "how": how, "n": groups[0]["drag"]["n"]},
           "groups": groups, "residuals": residual_levels(abtest.upto(res, t1) if res.get("Time") else res),
           "verdict": judged.get("verdict"), "symmetry": sym, "warnings": warnings}
    return schema.stamp(doc, "results")


def balance_group(groups, objects):
    """The group whose balance is the case's: the total group (groups[0]) when it has one, else a group with one over
    the same patches (a forces function object beside a forceCoeffs one); None without."""
    total = groups[0]
    if total["balance"]:
        return total["name"]
    same = sorted((objects.get(total["name"]) or {}).get("patches") or [])
    for r in groups[1:]:
        if r["balance"] and same and sorted((objects.get(r["name"]) or {}).get("patches") or []) == same:
            return r["name"]
    return None


def group_balance(F, d, axles, whole, t0, t1, drag_mean):
    """One force group's {"balance", "side", "yaw", "roll"} over the window (t0, t1] (results schema), from its table
    F (caseinfo.parse_forces(moments=True)'s): its balance with axles and moments, else None; a whole model's side
    force, and its yaw and roll moments with axles and moments, else None."""
    cols = balance.columns(F, d, axles)
    keys = ("Fx", "Fy", "Fz")
    inw = [i for i, t in enumerate(F["Time"]) if t0 < t <= t1]
    out = {"balance": None, "side": quantity([cols["side"][i] for i in inw]) if whole else None, "yaw": None,
           "roll": None}
    if cols["rear"] is None:
        return out
    rows = [(d["upSign"] * F[keys[d["upAxis"]]][i], cols["rear"][i]) for i in inw]
    rows = [(v, r) for v, r in rows if math.isfinite(v) and math.isfinite(r)]     # a diverged run's left out
    vertical, back = [v for v, _ in rows], [r for _, r in rows]
    front = [v - r for v, r in zip(vertical, back)]
    given = balance.share_given(vertical, drag_mean)
    out["balance"] = {"front": quantity(front), "rear": quantity(back),
                      "share": ratio_quantity(front, vertical) if given else None,
                      "cop": ratio_quantity(back, vertical, axles["wheelbase"]) if given else None}
    if whole:
        out["yaw"], out["roll"] = (quantity([cols[k][i] for i in inw]) for k in ("yaw", "roll"))
    return out


def thin(n, columns, runs=POINTS):
    """The indices of an n-long history to keep for a chart: all of them up to 2 * runs; else the first and the last,
    and in each of `runs` runs of them each column's lowest and highest, so a swing or a spike still shows; in order."""
    if n <= 2 * runs:
        return list(range(n))
    keep = {0, n - 1}
    for b in range(runs):
        lo, hi = b * n // runs, (b + 1) * n // runs
        for col in columns:
            span = range(lo, hi)
            keep.add(min(span, key=col.__getitem__))
            keep.add(max(span, key=col.__getitem__))
    return sorted(keep)


def history(case, name=None, axles=ASK):
    """Each force group's drag and vertical force over the case's whole force history, in N and in the directions its
    results use (axes.vertical: positive downforce for a car with downforce), thinned for a chart (thin(): `n` says how
    many values there were); the total group first, then by drag.  With axles (as of_case takes them) and its
    moments, each group's front axle's share of its vertical force too (`front`, in N; else null).  Raises
    ValueError(code, message) as of_case does, the message naming no folders."""
    name = name or os.path.basename(os.path.normpath(case))
    axles = axles_of(case, name) if axles is ASK else axles
    frc = {g: F for g, F in caseinfo.parse_forces(case, moments=True).items() if F.get("Time")}
    if not frc:
        raise ValueError("not-ready", f"{name} has no force history yet: its forces or forceCoeffs function objects "
                                      "write one, in postProcessing, as it solves")
    d = caseinfo.describe(case, frc)
    groups = []
    for g in d["groups"]:
        vert = dict(caseinfo.series(frc, d, g, "vertical"))
        back = balance.columns(frc[g], d, axles)["rear"]
        back = dict(zip(frc[g]["Time"], back)) if back is not None else {}
        rows = [(t, v, vert.get(t), back.get(t)) for t, v in caseinfo.series(frc, d, g, "drag")
                if math.isfinite(t) and math.isfinite(v)]
        rows = [(t, v, w if w is not None and math.isfinite(w) else None,
                 w - r if w is not None and r is not None and math.isfinite(w - r) else None) for t, v, w, r in rows]
        if not rows:
            continue
        drag = [r[1] for r in rows]
        whole = all(r[2] is not None for r in rows)
        front = bool(back) and all(r[3] is not None for r in rows)
        keep = thin(len(rows), [drag] + ([[r[2] for r in rows]] if whole else [])
                    + ([[r[3] for r in rows]] if front else []))
        groups.append({"name": g, "total": g == d["total"], "n": len(rows), "t": [rows[i][0] for i in keep],
                       "drag": [rows[i][1] for i in keep], "vertical": [rows[i][2] for i in keep],
                       "front": [rows[i][3] for i in keep] if front else None})
    groups.sort(key=lambda r: (not r["total"], -abs(statistics.fmean(r["drag"]))))
    return {"case": name, "transient": caseinfo.transient(case), "vertical": d["vertical"], "groups": groups}


def listing():
    """GET /results: {"items": the results document of each case in the cases folder with a force history, over the
    judge's window, newest first (by when its forces were last written); "waiting": each case whose forces can't be
    averaged yet, with why ({"case", "why"}, naming no folders)}."""
    import md_api
    items, waiting = [], []
    for name in md_api.sources():
        case = tplan._case(name)
        if not case or not caseinfo.force_files(case):
            continue
        try:
            items.append(of_case(case, name=name))
        except ValueError as e:
            waiting.append({"case": name, "why": e.args[1] if len(e.args) > 1 else str(e)})
        except (OSError, ArithmeticError, LookupError, TypeError):      # one unreadable case doesn't hide the rest
            waiting.append({"case": name, "why": f"{name}'s force files couldn't be read"})
    items.sort(key=lambda doc: doc["updated"] or "", reverse=True)
    return {"items": items, "waiting": waiting}


def of(name, t_from=None, t_to=None):
    """GET /results/{case}: (the results document of case `name` in the cases folder, None), or (None, (code,
    message)) naming no folders."""
    import md_api
    if not md_api.SAFE.match(name):
        return None, ("bad-request", "bad case name")
    case = tplan._case(name)
    if not case:
        return None, ("not-found", f"no case {name} in the cases folder")
    try:
        return of_case(case, t_from, t_to, name), None
    except ValueError as e:
        return None, (e.args[0], e.args[1])


def forces_of(name):
    """GET /results/{case}/forces: (the force history of case `name` in the cases folder, None), or (None, (code,
    message)) naming no folders."""
    import md_api
    if not md_api.SAFE.match(name):
        return None, ("bad-request", "bad case name")
    case = tplan._case(name)
    if not case:
        return None, ("not-found", f"no case {name} in the cases folder")
    try:
        return history(case, name), None
    except ValueError as e:
        return None, (e.args[0], e.args[1])


def _n(x, digits=3):
    return "-" if x is None else f"{x:.{digits}g}"


def text(doc):
    """The results document as plain lines, for a terminal."""
    w = doc["window"]
    unit = "s" if doc["transient"] else ""
    span = (f"from {w['from']:g}{unit} to {w['to']:g}{unit}" if w["from"] is not None else f"to {w['to']:g}{unit}")
    how = {"given": "as asked", "settled": "from when its forces settled", "judge": "the judge's window"}[w["how"]]
    vert = WORDS[doc["axes"]["vertical"]]
    cells = f"{doc['cells']:,}" if doc["cells"] else "?"
    lines = [f"{doc['case']}: {'transient' if doc['transient'] else 'steady'}, {cells} cells, forces "
             f"{doc['start']:g}{unit} to {doc['end']:g}{unit}; averaged {span} ({how}, {w['n']} values)",
             f"verdict: {doc['verdict']}",
             f"q = {_n(doc['q'], 4)} Pa (rho {_n(doc['rho'], 4)} kg/m3, U {_n(doc['Uinf'], 4)} m/s)", ""]
    head = f"{'group':<24} {'drag N':>10} {'sd':>8} {'drift':>7} {'+/-':>8} {vert + ' N':>12} {'drift':>7} {'+/-':>8}" \
           f" {'CdA':>7} {'ClA':>7} {'L/D':>6} {'Cd':>6} {'Cl':>6}"
    lines.append(head)
    for r in doc["groups"]:
        dr, vt = r["drag"], r["vertical"] or {}
        pct = lambda v: "-" if v.get("drift") is None else f"{v['drift'] * 100:.1f}%"     # noqa: E731
        lines.append(f"{(r['name'] + (' *' if r['total'] else ''))[:24]:<24} {_n(dr['mean'], 5):>10} "
                     f"{_n(dr['sd'], 3):>8} {pct(dr):>7} {_n(dr['u'], 2):>8} {_n(vt.get('mean'), 5):>12} "
                     f"{pct(vt):>7} {_n(vt.get('u'), 2):>8} {_n(r['CdA'], 3):>7} {_n(r['ClA'], 3):>7} "
                     f"{_n(r['LD'], 3):>6} {_n(r['Cd'], 3):>6} {_n(r['Cl'], 3):>6}")
    lines.append("(* the total group: the one with the most drag)")
    ax = doc.get("axles")
    if ax:
        lines.append("")
        lines.append(f"balance (front axle at {ax['front']:g} m, rear at {ax['rear']:g} m, wheelbase "
                     f"{ax['wheelbase']:g} m, ground at {ax['ground']:g} m):")
        for r in doc["groups"]:
            b = r.get("balance")
            if not b:
                continue
            share = f", {b['share']['mean'] * 100:.1f} % on the front axle" if b["share"] else ""
            cop = f", centre of pressure {b['cop']['mean']:.3f} m behind it" if b["cop"] else ""
            lines.append(f"  {r['name']}: front {_n(b['front']['mean'] if b['front'] else None, 4)} N, rear "
                         f"{_n(b['rear']['mean'] if b['rear'] else None, 4)} N{share}{cop}")
    if any(r.get("side") for r in doc["groups"]):
        lines.append("")
        lines.append("whole model (side force positive to the left, yaw turning its nose left, roll leaning it "
                     "right):")
        for r in doc["groups"]:
            if r.get("side"):
                more = "".join(f", {k} {_n(r[k]['mean'], 3)} N m" for k in ("yaw", "roll") if r.get(k))
                lines.append(f"  {r['name']}: side force {_n(r['side']['mean'], 3)} N{more}")
    if doc["residuals"]:
        lines.append("")
        lines.append("residuals: " + ", ".join(
            f"{k} {_n(v['first'], 2)} to {_n(v['final'], 2)}"
            + (f" ({v['orders']:.1f} orders)" if v["orders"] is not None else "") for k, v in doc["residuals"].items()))
    for w_ in doc["warnings"]:
        lines.append("")
        lines.append("warning: " + w_)
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(prog=prog.name() + " results", description=__doc__.split("\n\n")[0])
    ap.add_argument("case", help="a case with a force history: its name in the cases folder, or its folder (only "
                                 "read)")
    ap.add_argument("--from", dest="t_from", type=float, help="average from this iteration or time on (default: the "
                                                              "judge's window)")
    ap.add_argument("--to", dest="t_to", type=float, help="up to this iteration or time: the run as it was then "
                                                          "(default: its end)")
    ap.add_argument("--json", action="store_true", help="the results document (results schema) as JSON")
    a = ap.parse_args(argv)
    case = a.case if os.path.isdir(a.case) else tplan._case(a.case)
    if not case:
        sys.exit(f"results: no case {a.case} in the cases folder")
    try:
        doc = of_case(os.path.abspath(case), a.t_from, a.t_to)
    except ValueError as e:
        sys.exit(f"results: {e.args[1]}")
    print(json.dumps(doc, indent=1) if a.json else text(doc))


if __name__ == "__main__":
    main(sys.argv[1:])
