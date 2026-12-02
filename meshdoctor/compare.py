# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""Two runs' results compared over the same window: is each force's difference real, or inside the noise?

    python3 -m meshdoctor compare <a> <b> [--from T] [--to T] [--mesh] [--json]
    python3 -m meshdoctor compare --abtest <name> [--from T] [--to T] [--json]

<a> and <b> are cases in the cases folder with a force history (runs Mesh Doctor solved, or cases you solved
yourself), or their folders; --abtest compares an A/B test's two runs: its original mesh's as a, its repaired mesh's
as b (of a test of solver settings on one mesh: its settings' run as a, the variant's as b; of a test that reused an
earlier test's original-mesh run, with --base-from, that run as a).  They are only read.

The window is the same for both: up to the shorter run's end (or --to), from the later of their judges' starts (or
--from), each as results.py averages it.  Two runs that aren't both steady or both transient can't share one (its
iterations and seconds of flow): each is then averaged over its own judge's window.

For each force group in both (by name; the two total groups go together when their names differ), its drag and its
vertical force: each side's mean, b's difference from a in N and in % of a's, and the noise it is judged against: the
two sides' noise added in quadrature, each side's the larger of its mean's uncertainty (abtest.batch_means', which a
slow oscillation widens) and its drift in N.  A difference larger than its noise is real; else it is inside the
noise, as the cfd-results skill says.  A force under 1 % of the total drag is marked small.  Two cases made from the
same template at two mesh sizes are a mesh study (any two are with --mesh: one design meshed twice): each force then
also says whether it moves less between the two meshes than it swings (the larger standard deviation), the skill's
test of mesh independence.  Plain warnings: a design comparison's meshes more than CELLS_SAME apart in cells, a half
model against a whole one, vertical forces that point opposite ways, a run still drifting, too few values to judge,
and groups only one of them has.  With both cases' axles (balance.py), each group with a balance in both
compares that too: its front and rear axles' shares of the vertical force, as each force, and its share on the front
axle, its difference in points of the vertical force; an A/B test's two runs take the axles of the case it was made
from, as they are one car.  A plain warning says when only one of them has its axles set, or when theirs differ.

Two runs at different speeds or air densities (their q = 1/2 rho U^2 more than Q_SAME apart) are compared in
coefficients, not newtons (basis: coefficients): each force over its own run's q, its drag as CdA and its vertical
force as ClA (m^2), and each axle's share of it as that axle's ClA, with a plain warning that says so (and, for two
speeds, that a coefficient still moves a little with the Reynolds number).  Two designs, and two meshes of one, are
also compared by how they are meshed, from their dictionaries (meshset.py: the domain, the background cells, the
refinement levels and the layers): each setting that differs, side by side (meshing), with a plain warning for two
designs meshed differently, and for a mesh study whose domains differ; an A/B test's two runs are one mesh and its
repair, so theirs isn't compared.
GET /api/v1/compare?a=&b= (or ?abtest=) answers the same, and GET /api/v1/abtests/{name}/forces?side=base|fixed
gives each run of an A/B test its force history for charts, as GET /api/v1/results/{case}/forces gives a case's.
"""
import argparse, json, math, os, sys

import caseinfo
import meshset
import prog
import results
import schema
import tplan

CELLS_SAME = 0.02    # a design comparison's meshes: cells within 2 % of each other (the cfd-results skill's 1 to 2 %)
Q_SAME = 1e-3        # two runs' q within 0.1 %: their forces compare in N; further apart, in CdA and ClA
SPEED_SAME = 1e-6    # two speeds or densities: the same within this share
CHAIN = 8            # how many copies and transient runs origin() follows back
KINDS = {"design": "two designs", "mesh": "a mesh study: one design at two mesh sizes",
         "abtest": "an A/B test's two runs"}


def origin(case):
    """The template, mesh size and settings case folder `case` was made from, {"template", "size", "settings"} (the
    settings only for a template that has some, API 1.27), following a run back through the case it is a copy or a
    transient run of (md_api.made); None for a case you made yourself."""
    import jobs, md_api
    for _ in range(CHAIN):
        doc = md_api._read_json(os.path.join(case, jobs.CASE_MARKER))
        if not isinstance(doc, dict) or doc.get("state") != "done":
            return None
        back = doc.get("copyOf") or doc.get("transientOf")
        if not back:
            t, s, v = doc.get("template"), doc.get("size"), md_api.settings_of(doc)
            return {"template": str(t), "size": str(s), **({"settings": v} if v else {})} if t and s else None
        if not md_api.SAFE.match(str(back)):
            return None
        case = os.path.join(md_api.run_dir(), str(back))
    return None


def noise(v):
    """How far a force's mean (results.quantity's) may still move, in N: the larger of its uncertainty and its drift;
    None while its uncertainty isn't known (fewer than 25 values)."""
    if not v or v.get("u") is None:
        return None
    return max(v["u"], abs((v.get("drift") or 0.0) * v["mean"]))


def differ(a, b, ref, mesh):
    """Force a against force b (results.quantity's), or None without both: their means, b's difference from a in N
    and in % of a's, its noise and whether it is larger (real: None when the noise isn't known), the swing (the larger
    standard deviation), whether it is small (under results.SMALL of the total drag `ref`), and in a mesh study
    whether it moves no more between the meshes than it swings (meshOk)."""
    if not a or not b:
        return None
    diff = b["mean"] - a["mean"]
    na, nb = noise(a), noise(b)
    n = math.hypot(na, nb) if na is not None and nb is not None else None
    swing = max(a["sd"], b["sd"])
    return {"a": a["mean"], "b": b["mean"], "diff": diff, "pct": diff / abs(a["mean"]) * 100 if a["mean"] else None,
            "noise": n, "real": None if n is None else abs(diff) > n, "swing": swing,
            "meshOk": abs(diff) <= swing if mesh else None,
            "small": max(abs(a["mean"]), abs(b["mean"])) < results.SMALL * ref}


def scaled(v, k):
    """A force (results.quantity's) times k: over its run's q (k = 1/q), its coefficient times area, in m^2.  Its
    mean, standard deviation and uncertainty scale with it; its drift (a share) and its count don't."""
    if not v or k == 1:
        return v
    return {**v, "mean": v["mean"] * k, "sd": v["sd"] * k, "u": None if v.get("u") is None else v["u"] * k}


def balance_of(g, h, ref, mesh, k=(1, 1)):
    """Group g's balance against group h's (results' groups), or None unless both have one: the front and rear axles'
    shares of the vertical force as differ gives a force (each times its side's k, as their forces are), and the
    share on the front axle as a fraction of it (its diff in fractions too; pct and small, for a force, are None and
    False)."""
    ba, bb = g.get("balance"), h.get("balance")
    if not ba or not bb:
        return None
    share = differ(ba["share"], bb["share"], ref, mesh)
    if share:
        share.update(pct=None, small=False)
    return {"front": differ(scaled(ba["front"], k[0]), scaled(bb["front"], k[1]), ref, mesh),
            "rear": differ(scaled(ba["rear"], k[0]), scaled(bb["rear"], k[1]), ref, mesh), "share": share}


def _apart(x, y, tol):
    return abs(y - x) > tol * abs(x)


def air(na, A, nb, B):
    """The words for two runs' speeds and densities where they differ (results' Uinf and rho), and whether their
    speeds do."""
    du = _apart(A["Uinf"], B["Uinf"], SPEED_SAME)
    dr = _apart(A["rho"], B["rho"], SPEED_SAME)
    if du and dr:
        return (f"{na} runs at {A['Uinf']:g} m/s in air of {A['rho']:g} kg/m3 and {nb} at {B['Uinf']:g} m/s in air "
                f"of {B['rho']:g} kg/m3"), True
    if du:
        return f"{na} runs at {A['Uinf']:g} m/s and {nb} at {B['Uinf']:g} m/s", True
    return f"{na}'s air is {A['rho']:g} kg/m3 (its rhoInf) and {nb}'s {B['rho']:g} kg/m3", False


def _axles(name, ax):
    return f"{name}'s front axle at {ax['front']:g} m, wheelbase {ax['wheelbase']:g} m, ground at {ax['ground']:g} m"


def _end(case, name):
    """When case's total force group ends (results.of_case's `end`); raises its not-ready without a force history."""
    frc = {g: F for g, F in caseinfo.parse_forces(case).items() if F.get("Time")}
    if not frc:
        raise ValueError("not-ready", f"{name} has no force history yet: its forces or forceCoeffs function objects "
                                      "write one, in postProcessing, as it solves")
    return frc[caseinfo.describe(case, frc)["total"]]["Time"][-1]


def _total(doc):
    return next((g for g in doc["groups"] if g["total"]), None)


def _side(doc, made):
    """One side's own results, briefly."""
    return {"case": doc["case"], "transient": doc["transient"], "cells": doc["cells"], "start": doc["start"],
            "end": doc["end"], "window": doc["window"], "verdict": doc["verdict"],
            "vertical": doc["axes"]["vertical"], "symmetry": doc["symmetry"], "made": made,
            "axles": doc["axles"], "balanceGroup": doc["balanceGroup"], "Uinf": doc["Uinf"], "rho": doc["rho"],
            "q": doc["q"], "warnings": doc["warnings"]}


def compare(case_a, case_b, t_from=None, t_to=None, names=(None, None), abtest=False, study=False,
            axles=(results.ASK, results.ASK)):
    """The comparison of case folders case_a and case_b (see the module's help), a mesh study if `study`, each with its
    `axles` as results.of_case takes them (by default each case's own); raises ValueError(code, message), the message
    naming no folders."""
    xa, xb = axles
    na, nb = (n or os.path.basename(os.path.normpath(c)) for n, c in zip(names, (case_a, case_b)))
    if t_from is not None and t_to is not None and t_from >= t_to:
        raise ValueError("bad-request", f"the window's from ({t_from:g}) must come before its to ({t_to:g})")
    if caseinfo.transient(case_a) != caseinfo.transient(case_b):
        if t_from is not None or t_to is not None:
            raise ValueError("bad-request", f"{na} and {nb} aren't both steady or both transient, so their windows "
                                            "are in different units (iterations and seconds of flow): leave from and "
                                            "to out, and each is averaged over its own judge's window")
        A, B, shared = results.of_case(case_a, name=na, axles=xa), results.of_case(case_b, name=nb, axles=xb), None
    else:
        ends = _end(case_a, na), _end(case_b, nb)
        to = min(ends)                                                  # up to the shorter run's end
        if t_from is not None and t_from >= to:
            raise ValueError("not-ready", f"{na if ends[0] <= ends[1] else nb}'s forces end at {to:g}, before the "
                                          f"window's from ({t_from:g}): pick an earlier from, or let it solve longer")
        to = to if t_to is None else min(to, t_to)
        if t_from is not None:
            frm, how = t_from, "given"
            A, B = results.of_case(case_a, frm, to, na, xa), results.of_case(case_b, frm, to, nb, xb)
        else:                                                           # the later of their judges' starts
            A, B = results.of_case(case_a, None, to, na, xa), results.of_case(case_b, None, to, nb, xb)
            starts = [A["window"]["from"], B["window"]["from"]]
            frm, how = (None if None in starts else max(starts)), "judges"
            if frm is not None:
                A = A if starts[0] == frm else results.of_case(case_a, frm, to, na, xa)
                B = B if starts[1] == frm else results.of_case(case_b, frm, to, nb, xb)
        shared = {"from": frm, "to": to, "how": how}
    oa, ob = (None, None) if abtest else (origin(case_a), origin(case_b))
    # one design at two mesh sizes: the same template with the same settings (API 1.27), else two designs
    mesh = study or bool(oa and ob and oa["template"] == ob["template"] and oa["size"] != ob["size"]
                         and oa.get("settings") == ob.get("settings"))
    kind = "abtest" if abtest else "mesh" if mesh else "design"
    coeffs = bool(A["q"] and B["q"] and _apart(A["q"], B["q"], Q_SAME))     # two speeds or densities: CdA and ClA
    k = (1 / A["q"], 1 / B["q"]) if coeffs else (1, 1)
    ta, tb = _total(A), _total(B)
    ref = max(abs(t["drag"]["mean"]) * s for t, s in zip((ta, tb), k) if t) if ta or tb else 0.0
    same_up = A["axes"]["vertical"] == B["axes"]["vertical"]
    by_b = {g["name"]: g for g in B["groups"]}
    pairs = [(g, by_b[g["name"]]) for g in A["groups"] if g["name"] in by_b]      # like with like, by name
    if ta and tb and all(g is not ta and h is not tb for g, h in pairs):
        pairs.insert(0, (ta, tb))                                       # else the two totals, whatever their names
    pairs.sort(key=lambda p: p[0] is not ta)                            # a's total first
    groups = [{"name": g["name"], "nameB": h["name"], "total": g is ta, "patches": g["patches"],
               "drag": differ(scaled(g["drag"], k[0]), scaled(h["drag"], k[1]), ref, mesh),
               "vertical": differ(scaled(g["vertical"], k[0]), scaled(h["vertical"], k[1]), ref, mesh)
               if same_up else None,
               "balance": balance_of(g, h, ref, mesh, k) if same_up else None} for g, h in pairs]
    only = [(n, [g["name"] for g in d["groups"] if all(g is not p[i] for p in pairs)])
            for i, (n, d) in enumerate(((na, A), (nb, B)))]

    warnings = []
    if shared is None:
        warnings.append(f"{na} and {nb} aren't both steady or both transient: each is averaged over its own judge's "
                        "window.")
    if coeffs:
        words, speeds = air(na, A, nb, B)
        warnings.append(f"{words}, so they are compared in CdA and ClA (each force over its own run's q = 1/2 rho "
                        "U^2), not in N." + (" A coefficient still moves a little with the speed, as its Reynolds "
                                             "number does, so part of a small difference may be the speed's."
                                             if speeds else ""))
    elif A["Uinf"] and B["Uinf"] and _apart(A["Uinf"] ** 2, B["Uinf"] ** 2, Q_SAME):
        lacks = [n for n, d in ((na, A), (nb, B)) if not d["q"]]       # their speeds differ, but a rhoInf is missing
        one = len(lacks) == 1
        warnings.append(f"{na} runs at {A['Uinf']:g} m/s and {nb} at {B['Uinf']:g} m/s, but {' and '.join(lacks)}"
                        f"{' has' if one else ' have'} no rhoInf, so they are compared in N, which grow with the speed "
                        f"squared: give {'its' if one else 'their'} forces function object"
                        f"{'' if one else 's'} rhoInf to compare them in CdA and ClA.")
    ca, cb = A["cells"], B["cells"]
    cells = (cb - ca) / ca if ca and cb else None
    meshing = None if abtest else meshset.compare(case_a, case_b, na, nb)
    made = meshing["differ"] if meshing and kind == "design" else []
    far = kind == "design" and cells is not None and abs(cells) > CELLS_SAME
    if far or made:
        how = [f"differ by {abs(cells) * 100:.1f} % in cells ({ca:,} and {cb:,})"] if far else []
        how += [f"are made differently, in their {meshset.named(made)}"] if made else []
        warnings.append(f"Their meshes {' and '.join(how)}: a design comparison wants both meshed the same way"
                        f"{', with cells within 2 %' if far else ''}, or part of the difference is the mesh's.")
    box = next((r for r in meshing["differ"] if r["kind"] == "domain"), None) if kind == "mesh" else None
    if box:
        warnings.append(f"Their domains differ, {na}'s {box['a']} and {nb}'s {box['b']}: a mesh study keeps the "
                        "domain and changes only the cells, or part of the difference is the domain's.")
    if not same_up:
        warnings.append(f"{na}'s vertical force is {A['axes']['vertical']} and {nb}'s is {B['axes']['vertical']}: "
                        "they point opposite ways, so only their drag is compared.")
    half = [d["case"] for d in (A, B) if len(d["symmetry"]) == 1]
    if len(half) == 1:
        warnings.append(f"Only {half[0]} has a symmetry plane: if it is half a model, double its forces before "
                        "comparing them with the other's.")
    drifting = [d["case"] for d in (A, B) if any(w.startswith("Still drifting") for w in d["warnings"])]
    if drifting:
        one = len(drifting) == 1
        warnings.append(f"{' and '.join(drifting)} {'is' if one else 'are'} still drifting over the window (over 1 % "
                        f"between {'its' if one else 'their'} halves): run longer before trusting a small difference.")
    pa, pb = (_ax(d) for d in (A, B))
    if (pa is None) != (pb is None):
        has, lacks = (na, nb) if pa else (nb, na)
        warnings.append(f"Only {has} has its axles set, so their balance isn't compared: set {lacks}'s too.")
    elif pa and pa != pb:
        warnings.append(f"Their axles differ ({_axles(na, pa)}; {_axles(nb, pb)}): each balance is about its own.")
    if any(x and x["real"] is None for r in groups for x in (r["drag"], r["vertical"])):
        warnings.append("Too few values in the window (under 25) to say how sure each mean is, so no difference is "
                        "judged: pick a longer window, or let them solve longer.")
    if any(x for _, x in only):
        warnings.append("Not compared, as only one of them has it: "
                        + "; ".join(f"{n}'s {', '.join(x)}" for n, x in only if x) + ".")
    return {"a": _side(A, oa), "b": _side(B, ob), "kind": kind, "window": shared,
            "vertical": A["axes"]["vertical"] if same_up else None, "cells": cells,
            "basis": "coefficients" if coeffs else "forces", "groups": groups, "meshing": meshing,
            "warnings": warnings}


def _ax(doc):
    """A results document's axles as set (its rear axle's coordinate left out), or None."""
    ax = doc.get("axles")
    return {k: ax[k] for k in ("front", "wheelbase", "ground")} if ax else None


def ab_axles(result):
    """The axles of the case an A/B test was made from (its ab_result.json's source, when that is the case of its name
    in the cases folder: results.axles_of), for both its runs, as they are one car; None without."""
    src = str(result.get("source") or "").rstrip("/") if isinstance(result, dict) else ""
    return results.axles_of(src, os.path.basename(src)) if src else None


def ab_names(abtest, result):
    """What an A/B test's two runs are called, from its ab_result.json (abtest.py's, or None while it has none): its
    original and repaired mesh's, the repaired one with its settings variant if it has one; or, for a test of solver
    settings on one mesh (no fixedName), its settings' and the variant's."""
    variant = result.get("variant") if isinstance(result, dict) else None
    if variant and isinstance(result, dict) and result.get("fixedName") is None:
        return f"{abtest} (its settings)", f"{abtest} ({variant})"
    return f"{abtest} (original mesh)", f"{abtest} (repaired mesh{f', {variant}' if variant else ''})"


def reused_base(test):
    """The A/B test folder (its name in the workspace) whose original-mesh run the test in folder `test` reused
    (--base-from), if any.  Only its folder name is taken from the file, so the answer stays in the workspace."""
    import md_api
    try:
        prev = schema.read(os.path.join(md_api.md_dir(), test, "ab_result.json"), "abtest").get("baseReusedFrom")
    except (OSError, ValueError):
        return None
    prev = os.path.basename(str(prev or "").rstrip("/"))
    return prev if prev.endswith("_ab") and md_api.SAFE.match(prev[:-3]) and prev != test else None


def ab_run(abtest, side):
    """The folder of A/B test `abtest`'s run on `side`, or None while it has none: base, its original mesh's (of a
    test of solver settings on one mesh, its settings'); fixed, its repaired mesh's (or the variant's).  A test made
    with --base-from keeps only the forces of the earlier test's original-mesh run it reused: that run is its base."""
    import md_api

    def is_run(test):
        return os.path.isfile(os.path.join(md_api.md_dir(), test, side, "system", "controlDict"))
    test = abtest + "_ab"
    if side == "base" and not is_run(test):
        test = reused_base(test) or test
    return os.path.join(md_api.md_dir(), test, side) if is_run(test) else None


def ab_forces(abtest, side):
    """GET /abtests/{name}/forces: (the force history of A/B test `abtest`'s run on `side` (base or fixed), as
    results.history gives a case's, named as its comparison names that run, None), or (None, (code, message)) naming
    no folders."""
    import md_api
    if not md_api.SAFE.match(abtest):
        return None, ("bad-request", "bad A/B test name")
    if side not in ("base", "fixed"):
        return None, ("bad-request", "side is base (the original mesh's run) or fixed (the repaired mesh's)")
    case = ab_run(abtest, side)
    if not case:
        return None, ("not-found", f"no {side} run in A/B test {abtest}")
    result = md_api._read_json(os.path.join(md_api.md_dir(), abtest + "_ab", "ab_result.json"))
    try:
        return results.history(case, ab_names(abtest, result)[side == "fixed"], ab_axles(result)), None
    except ValueError as e:
        return None, (e.args[0], e.args[1])


def of(a=None, b=None, abtest=None, t_from=None, t_to=None, mesh=None):
    """GET /compare: (the comparison of cases a and b in the cases folder, a mesh study if `mesh`, or of A/B test
    `abtest`'s two runs, None), or (None, (code, message)) naming no folders."""
    import md_api
    if abtest is not None:
        if a is not None or b is not None:
            return None, ("bad-request", "give a and b (two cases) or abtest (an A/B test's two runs), not both")
        if mesh:
            return None, ("bad-request", "mesh is for two cases, a and b, not an A/B test")
        if not md_api.SAFE.match(abtest):
            return None, ("bad-request", "bad A/B test name")
        cases = [ab_run(abtest, t) for t in ("base", "fixed")]      # a test made with --base-from: the run it reused
        if not all(cases):
            return None, ("not-found", f"no A/B test {abtest} with both its runs")
        result = md_api._read_json(os.path.join(md_api.md_dir(), abtest + "_ab", "ab_result.json"))
        names, ax = ab_names(abtest, result), ab_axles(result)
        axles = ax, ax
    else:
        if a is None or b is None:
            return None, ("bad-request", "give a and b (two cases to compare), or abtest (an A/B test's two runs)")
        if not (md_api.SAFE.match(a) and md_api.SAFE.match(b)):
            return None, ("bad-request", "bad case name")
        if a == b:
            return None, ("bad-request", "pick two different cases to compare")
        cases = [tplan._case(n) for n in (a, b)]
        for n, c in zip((a, b), cases):
            if not c:
                return None, ("not-found", f"no case {n} in the cases folder")
        names, axles = (a, b), (results.ASK, results.ASK)
    try:
        return compare(cases[0], cases[1], t_from, t_to, names, abtest is not None, bool(mesh), axles), None
    except ValueError as e:
        return None, (e.args[0], e.args[1])


def _n(x, digits=4):
    return "-" if x is None else f"{x:.{digits}g}"


def verdict(x):
    """A compared force's verdict in words."""
    words = "too few values to judge" if x["real"] is None else "real" if x["real"] else "inside the noise"
    if x["meshOk"] is not None:
        words += "; moves less than it swings" if x["meshOk"] else "; moves more than it swings: not mesh-independent"
    return words + (" (small)" if x["small"] else "")


def text(doc):
    """The comparison as plain lines, for a terminal."""
    A, B, w = doc["a"], doc["b"], doc["window"]
    lines = [f"{A['case']} (a) against {B['case']} (b): {KINDS[doc['kind']]}"]
    for tag, s in (("a", A), ("b", B)):
        made = f", made from {s['made']['template']} ({s['made']['size']})" if s["made"] else ""
        cells = f"{s['cells']:,}" if s["cells"] else "?"
        speed = f", at {s['Uinf']:g} m/s" if s.get("Uinf") else ""
        lines.append(f"  {tag}: {'transient' if s['transient'] else 'steady'}, {cells} cells{made}{speed}; verdict: "
                     f"{s['verdict']}")
    if w:
        unit = "s" if A["transient"] else ""
        span = (f"after {w['from']:g}{unit} up to {w['to']:g}{unit}" if w["from"] is not None
                else f"up to {w['to']:g}{unit}")
        how = "as asked" if w["how"] == "given" else "from the later of their judges' starts"
        lines.append(f"averaged {span} ({how}, up to the shorter run's end)")
    else:
        lines.append("each averaged over its own judge's window")
    lines.append("")
    coeffs = doc.get("basis") == "coefficients"
    u = "m2" if coeffs else "N"
    lines.append(f"{'group':<24} {'force':<10} {'a ' + u:>10} {'b ' + u:>10} {'b - a ' + u:>10} {'%':>7} "
                 f"{'noise ' + u:>9}  verdict")
    vert = ("ClA" if coeffs else results.WORDS[doc["vertical"]]) if doc["vertical"] else None
    for r in doc["groups"]:
        name = r["name"] if r["name"] == r["nameB"] else f"{r['name']}/{r['nameB']}"
        label = name[:22] + " *" if r["total"] else name[:24]
        for key, word in (("drag", "CdA" if coeffs else "drag"), ("vertical", vert)):
            x = r[key]
            if not x:
                continue
            pct = "-" if x["pct"] is None else f"{x['pct']:+.1f}"
            lines.append(f"{label:<24} {word:<10} {_n(x['a'], 5):>10} "
                         f"{_n(x['b'], 5):>10} {_n(x['diff'], 3):>10} {pct:>7} {_n(x['noise'], 2):>9}  {verdict(x)}")
        b = r.get("balance") or {}
        for key, word in (("front", "front axle"), ("rear", "rear axle")):
            x = b.get(key)
            if x:
                pct = "-" if x["pct"] is None else f"{x['pct']:+.1f}"
                lines.append(f"{label:<24} {word:<10} {_n(x['a'], 5):>10} {_n(x['b'], 5):>10} {_n(x['diff'], 3):>10} "
                             f"{pct:>7} {_n(x['noise'], 2):>9}  {verdict(x)}")
        x = b.get("share")
        if x:
            noise = "-" if x["noise"] is None else f"{x['noise'] * 100:.2g}"
            lines.append(f"{label:<24} {'front %':<10} {x['a'] * 100:>10.2f} {x['b'] * 100:>10.2f} "
                         f"{x['diff'] * 100:>+10.2f} {'-':>7} {noise:>9}  {verdict(x)}")
    lines.append("(* a's total group; noise: both means' uncertainty and drift; front %: the share on the front axle, "
                 "its difference and noise in points" + ("; m2: each force over its own run's q" if coeffs else "")
                 + ")")
    m = doc.get("meshing")
    if m:
        lines.append("")
        lines.append("how they are meshed (their dictionaries):" if m["differ"] or m["same"] else
                     "how they are meshed:")
        for r in m["differ"]:
            lines.append(f"  {r['what']}: a {r['a']}; b {r['b']}")
        if m["same"]:
            lines.append(f"  the same: {', '.join(m['same'])}")
        for n in m["notes"]:
            lines.append(f"  {n}")
    for w_ in doc["warnings"]:
        lines.append("")
        lines.append("warning: " + w_)
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(prog=prog.name() + " compare", description=__doc__.split("\n\n")[0])
    ap.add_argument("cases", nargs="*", metavar="case", help="two cases with a force history: their names in the "
                                                             "cases folder, or their folders (only read)")
    ap.add_argument("--abtest", help="an A/B test's name: its two runs, its original mesh's against its repaired "
                                     "mesh's (or its settings' against the variant's)")
    ap.add_argument("--from", dest="t_from", type=float, help="average both after this iteration or time (default: "
                                                              "the later of their judges' starts)")
    ap.add_argument("--to", dest="t_to", type=float, help="up to this iteration or time (default: the shorter run's "
                                                          "end)")
    ap.add_argument("--mesh", action="store_true", help="compare them as a mesh study: one design at two mesh sizes "
                                                        "(two cases made from one template at two sizes with the "
                                                        "same settings are one by themselves)")
    ap.add_argument("--json", action="store_true", help="the comparison as JSON")
    a = ap.parse_args(argv)
    if a.abtest is not None:
        if a.cases or a.mesh:
            ap.error("give two cases (with --mesh for a mesh study), or --abtest, not both")
        doc, why = of(abtest=a.abtest, t_from=a.t_from, t_to=a.t_to)
    else:
        if len(a.cases) != 2:
            ap.error("give two cases to compare, or --abtest <name>")
        cases = [c if os.path.isdir(c) else tplan._case(c) for c in a.cases]
        for n, c in zip(a.cases, cases):
            if not c:
                sys.exit(f"compare: no case {n} in the cases folder")
        if os.path.realpath(cases[0]) == os.path.realpath(cases[1]):
            sys.exit("compare: pick two different cases to compare")
        try:
            doc, why = compare(os.path.abspath(cases[0]), os.path.abspath(cases[1]), a.t_from, a.t_to,
                               study=a.mesh), None
        except ValueError as e:
            doc, why = None, (e.args[0], e.args[1])
    if why:
        sys.exit(f"compare: {why[1]}")
    print(json.dumps(doc, indent=1) if a.json else text(doc))


if __name__ == "__main__":
    main(sys.argv[1:])
