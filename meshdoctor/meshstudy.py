# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""A mesh study of three meshes: how far each force still is from the value the mesh converges to.

    python3 -m meshdoctor meshstudy <a> <b> <c> [--from T] [--to T] [--json]

<a>, <b> and <c> are three cases in the cases folder with a force history: one design meshed three times (a
template's three mesh sizes, or yours).  They are only read.  All three are averaged over the same window, as
compare.py averages two: up to the shortest run's end (or --to), from the latest of their judges' starts (or --from).

They are put in order by their cells, finest first: 1, 2 and 3.  Each mesh's representative cell size is the cube
root of its domain's volume over its cells (Celik et al., "Procedure for estimation and reporting of uncertainty due
to discretization in CFD applications", J. Fluids Eng. 130 (2008) 078001), so for one domain the refinement ratios
are r21 = (N1/N2)^(1/3) and r32 = (N2/N3)^(1/3), which Celik asks to be over 1.3.

For each force group in all three (by name; their total groups together), its drag and its vertical force: phi1,
phi2 and phi3 (each mesh's mean), the changes e21 = phi2 - phi1 and e32 = phi3 - phi2, each judged against its two
means' noise in quadrature (compare.noise's: the larger of a mean's uncertainty and its drift), and how they converge:
  noise        both changes are inside their noise: the three meshes agree as closely as the runs can tell, so
               there's no order to find
  settled      the fine and the medium mesh agree inside the noise, the coarse one doesn't: the medium mesh is fine
               enough for it (the order would be the noise's)
  monotonic    0 < e21/e32 < 1: the apparent order p, from Celik's fixed-point iteration (his eq. 5 to 7); the
               extrapolated value phi_ext = (r21^p phi1 - phi2) / (r21^p - 1); the approximate relative error
               e_a21 = |e21 / phi1| and the extrapolated one, |(phi_ext - phi1) / phi_ext|; the fine-grid convergence
               index GCI21 = 1.25 e_a21 / (r21^p - 1), and the band it gives phi1 (GCI21 |phi1|); GCI32 likewise; and
               GCI32 / (r21^p GCI21), about 1 where the meshes are in the asymptotic range
  oscillating  e21/e32 < 0: all of that as Celik works it out (with s = -1), but flagged: the order and the band are
               less to be trusted
  diverging    e21/e32 >= 1: the finer mesh moved it as much as the coarser one did, or more: no order and no band
Plain warnings: refinement ratios under 1.3, domains that differ, three not made from one template with the same
settings, runs at different speeds or air densities (studied in CdA and ClA where each has a rhoInf, as compare.py
compares them), vertical forces that don't all point the same way, a run still drifting, too few values to know the
noise, and groups not all three have.  GET /api/v1/meshstudy?a=&b=&c= answers the same.
"""
import argparse, json, math, os, sys

import caseinfo
import compare
import meshset
import prog
import results
import tplan

CELIK_R = 1.3        # Celik's least refinement ratio between two meshes
SAFETY = 1.25        # the convergence index's factor of safety, for three meshes (Roache's, as Celik takes it)
ITERATIONS = 200     # the apparent order's fixed-point iteration, at most
TOL = 1e-12
P_MAX = 30.0         # past this, an order isn't one (and r^p soon overflows)
CONVERGENCE = ("noise", "settled", "monotonic", "oscillating", "diverging")
WORDS = {"noise": "the same inside the noise", "settled": "settled by the medium mesh", "monotonic": "converging",
         "oscillating": "oscillating", "diverging": "not converging"}


def order(e21, e32, r21, r32):
    """The apparent order p of three meshes whose values change by e21 (fine to medium) and e32 (medium to coarse),
    refined by r21 and r32: Celik's eq. 5 to 7, p = |ln|e32/e21| + q(p)| / ln r21 with q(p) = ln((r21^p - s) /
    (r32^p - s)) and s the sign of e32/e21, by fixed-point iteration from q = 0.  None where a change is zero, a
    ratio isn't over 1, or it doesn't settle on a positive order."""
    if not e21 or not e32 or r21 <= 1 or r32 <= 1:
        return None
    s = 1.0 if e32 / e21 > 0 else -1.0
    ln, lr = math.log(abs(e32 / e21)), math.log(r21)
    p = abs(ln) / lr
    for _ in range(ITERATIONS):
        a, b = r21 ** p - s, r32 ** p - s
        if a <= 0 or b <= 0:
            return None
        nxt = abs(ln + math.log(a / b)) / lr
        if not 0 < nxt <= P_MAX:
            return None
        if abs(nxt - p) <= TOL * max(1.0, nxt):
            return nxt
        p = nxt
    return None


def _quad(x, y):
    return math.hypot(x, y) if x is not None and y is not None else None


def estimate(phi, r21, r32, noise=(None, None, None)):
    """What three meshes' values `phi` (phi1, phi2, phi3: the finest first), refined by r21 and r32, say of the value
    the mesh converges to (see the module's help): the changes e21 and e32, each one's noise (its two values' `noise`
    in quadrature, None where one isn't known), how they converge, and where it converges, the apparent order p, the
    extrapolated value, the relative errors (fractions), the convergence indices and the band (in the values' units)."""
    p1, p2, p3 = phi
    e21, e32 = p2 - p1, p3 - p2
    n21, n32 = _quad(noise[0], noise[1]), _quad(noise[1], noise[2])
    out = {"phi": [p1, p2, p3], "e21": e21, "e32": e32, "noise21": n21, "noise32": n32, "convergence": None,
           "p": None, "extrapolated": None, "ea21": None, "eext21": None, "gci21": None, "gci32": None,
           "asymptotic": None, "band": None}
    quiet21 = e21 == 0 or (n21 is not None and abs(e21) <= n21)
    quiet32 = e32 == 0 or (n32 is not None and abs(e32) <= n32)
    if quiet21 and quiet32:
        out["convergence"] = "noise"
    elif quiet21:
        out["convergence"] = "settled"
    elif e32 == 0 or e21 / e32 >= 1:
        out["convergence"] = "diverging"
    else:
        out["convergence"] = "oscillating" if e21 / e32 < 0 else "monotonic"
        p = order(e21, e32, r21, r32)
        if p is not None:
            k21, k32 = r21 ** p - 1, r32 ** p - 1
            ext = (r21 ** p * p1 - p2) / k21
            ea21 = abs(e21 / p1) if p1 else None
            ea32 = abs(e32 / p2) if p2 else None
            gci21 = None if ea21 is None else SAFETY * ea21 / k21
            gci32 = None if ea32 is None else SAFETY * ea32 / k32
            out.update(p=p, extrapolated=ext, ea21=ea21, eext21=abs((ext - p1) / ext) if ext else None,
                       gci21=gci21, gci32=gci32,
                       asymptotic=gci32 / (r21 ** p * gci21) if gci21 and gci32 is not None else None,
                       band=None if gci21 is None else gci21 * abs(p1))
    return out


def _vertical_of(doc):
    return doc["axes"]["vertical"]


def _window(cases, names, t_from, t_to):
    """Each case's results over one window, as compare averages two, and the window: {"from", "to", "how"}."""
    if t_from is not None and t_to is not None and t_from >= t_to:
        raise ValueError("bad-request", f"the window's from ({t_from:g}) must come before its to ({t_to:g})")
    if len({caseinfo.transient(c) for c in cases}) > 1:
        raise ValueError("bad-request", f"{', '.join(names[:-1])} and {names[-1]} aren't all steady or all transient: "
                                        "a mesh study averages all three over one window, in one unit")
    ends = [compare._end(c, n) for c, n in zip(cases, names)]
    to = min(ends)                                                      # up to the shortest run's end
    if t_from is not None and t_from >= to:
        raise ValueError("not-ready", f"{names[ends.index(to)]}'s forces end at {to:g}, before the window's from "
                                      f"({t_from:g}): pick an earlier from, or let it solve longer")
    to = to if t_to is None else min(to, t_to)
    if t_from is not None:
        return [results.of_case(c, t_from, to, n) for c, n in zip(cases, names)], {"from": t_from, "to": to,
                                                                                    "how": "given"}
    docs = [results.of_case(c, None, to, n) for c, n in zip(cases, names)]     # the latest of their judges' starts
    starts = [d["window"]["from"] for d in docs]
    frm = None if None in starts else max(starts)
    if frm is not None:
        docs = [d if s == frm else results.of_case(c, frm, to, n) for d, s, c, n in zip(docs, starts, cases, names)]
    return docs, {"from": frm, "to": to, "how": "judges"}


def study(cases, names, t_from=None, t_to=None):
    """The mesh study of the three case folders `cases`, named `names`, in any order (see the module's help); raises
    ValueError(code, message), the message naming no folders."""
    docs, window = _window(cases, names, t_from, t_to)
    for d in docs:
        if not d["cells"]:
            raise ValueError("not-ready", f"{d['case']} has no mesh to count its cells in (constant/polyMesh), which "
                                          "a mesh study's refinement ratios are worked out from")
    if len({d["cells"] for d in docs}) < 3:
        raise ValueError("bad-request", "two of them have the same number of cells: a mesh study needs three meshes "
                                        "of different sizes")
    at = sorted(range(3), key=lambda i: -docs[i]["cells"])             # the finest first
    docs, cases, names = [docs[i] for i in at], [cases[i] for i in at], [names[i] for i in at]
    n1, n2, n3 = (d["cells"] for d in docs)
    r21, r32 = (n1 / n2) ** (1 / 3), (n2 / n3) ** (1 / 3)
    qs = [d["q"] for d in docs]
    coeffs = all(qs) and any(compare._apart(q, qs[0], compare.Q_SAME) for q in qs[1:])
    k = [1 / q for q in qs] if coeffs else [1, 1, 1]
    ups = [_vertical_of(d) for d in docs]
    same_up = len(set(ups)) == 1
    totals = [compare._total(d) for d in docs]
    by_name = [{g["name"]: g for g in d["groups"]} for d in docs]
    named = [g["name"] for g in docs[0]["groups"] if all(g["name"] in b for b in by_name[1:])]
    rows = [[by_name[i][n] for i in range(3)] for n in named]           # like with like, by name
    if all(totals) and not any(r[0] is totals[0] and r[1] is totals[1] and r[2] is totals[2] for r in rows):
        rows.insert(0, totals)                                          # else the three totals, whatever their names
    rows.sort(key=lambda r: r[0] is not totals[0])                      # the total first

    def force(row, key):
        vs = [compare.scaled(g[key], s) for g, s in zip(row, k)]
        if not all(vs):
            return None
        return estimate([v["mean"] for v in vs], r21, r32, [compare.noise(v) for v in vs])

    groups = [{"name": r[0]["name"], "names": [g["name"] for g in r], "total": r[0] is totals[0],
               "patches": r[0]["patches"], "drag": force(r, "drag"),
               "vertical": force(r, "vertical") if same_up else None} for r in rows]
    made = [compare.origin(c) for c in cases]

    warnings = []
    if min(r21, r32) < CELIK_R:
        warnings.append(f"They are refined by {r21:.2f} and {r32:.2f} (each mesh's cell size over the next finer "
                        f"one's, the cube root of their cells' ratio), where Celik's procedure asks for over "
                        f"{CELIK_R:g}: the changes between them may be too small next to the noise to give an order.")
    if all(made) and len({(m["template"], json.dumps(m.get("settings"), sort_keys=True)) for m in made}) > 1:
        warnings.append("They aren't all made from one template with the same settings: a mesh study is of one design "
                        "meshed three times, or part of each change is the design's.")
    for i in (0, 1):                                                    # fine and medium, medium and coarse
        box = next((r for r in meshset.compare(cases[i], cases[i + 1], names[i], names[i + 1])["differ"]
                    if r["kind"] == "domain"), None)
        if box:
            warnings.append(f"Their domains differ, {names[i]}'s {box['a']} and {names[i + 1]}'s {box['b']}: a mesh "
                            "study keeps the domain and changes only the cells, or part of each change is the domain's.")
            break
    speeds = [d["Uinf"] for d in docs]
    if coeffs:
        warnings.append("They run at different speeds or air densities, so they are studied in CdA and ClA (each "
                        "force over its own run's q = 1/2 rho U^2), not in N.")
    elif all(speeds) and any(compare._apart(u ** 2, speeds[0] ** 2, compare.Q_SAME) for u in speeds[1:]):
        lacks = [d["case"] for d in docs if not d["q"]]                 # their speeds differ, but a rhoInf is missing
        one = len(lacks) == 1
        warnings.append(f"They run at different speeds, but {' and '.join(lacks)} {'has' if one else 'have'} no "
                        "rhoInf, so they are studied in N, which grow with the speed squared: give "
                        f"{'its' if one else 'their'} forces function object{'' if one else 's'} rhoInf to study "
                        "them in CdA and ClA.")
    if not same_up:
        warnings.append("Their vertical forces don't all point the same way ("
                        + ", ".join(f"{n}'s {u}" for n, u in zip(names, ups)) + "): only their drag is studied.")
    drifting = [d["case"] for d in docs if any(w.startswith("Still drifting") for w in d["warnings"])]
    if drifting:
        one = len(drifting) == 1
        warnings.append(f"{' and '.join(drifting)} {'is' if one else 'are'} still drifting over the window (over 1 % "
                        f"between {'its' if one else 'their'} halves): run longer, or each change is partly the "
                        "drift's.")
    if any(x and (x["noise21"] is None or x["noise32"] is None) for g in groups for x in (g["drag"], g["vertical"])):
        warnings.append("Too few values in the window (under 25) to know each mean's noise, so no change is judged "
                        "against it: pick a longer window, or let them solve longer.")
    studied = {g["name"] for r in rows for g in r}
    only = sorted({g["name"] for d in docs for g in d["groups"]} - studied)
    if only:
        warnings.append(f"Not studied, as not all three have it: {', '.join(only)}.")
    return {"cases": [compare._side(d, m) for d, m in zip(docs, made)], "window": window,
            "ratios": {"r21": r21, "r32": r32}, "vertical": ups[0] if same_up else None,
            "basis": "coefficients" if coeffs else "forces", "groups": groups, "warnings": warnings}


def of(a=None, b=None, c=None, t_from=None, t_to=None):
    """GET /meshstudy: (the mesh study of cases a, b and c in the cases folder, None), or (None, (code, message))
    naming no folders."""
    import md_api
    names = (a, b, c)
    if any(n is None for n in names):
        return None, ("bad-request", "give a, b and c: three cases, one design meshed three times")
    if not all(md_api.SAFE.match(n) for n in names):
        return None, ("bad-request", "bad case name")
    if len(set(names)) < 3:
        return None, ("bad-request", "pick three different cases")
    cases = [tplan._case(n) for n in names]
    for n, case in zip(names, cases):
        if not case:
            return None, ("not-found", f"no case {n} in the cases folder")
    try:
        return study(cases, list(names), t_from, t_to), None
    except ValueError as e:
        return None, (e.args[0], e.args[1])


def _n(x, digits=4):
    return "-" if x is None else f"{x:.{digits}g}"


def _pct(x):
    return "-" if x is None else f"{x * 100:.2f} %"


def text(doc):
    """The study in words, as `meshdoctor meshstudy` prints it."""
    unit = "m^2" if doc["basis"] == "coefficients" else "N"
    meshes = ", ".join("{} ({:,} cells)".format(s["case"], s["cells"]) for s in doc["cases"])
    r = doc["ratios"]
    out = [f"Mesh study: {meshes}, finest first; refined by {r['r21']:.3f} and {r['r32']:.3f}"]
    w = doc["window"]
    out.append(f"Window: after {_n(w['from'])} up to {_n(w['to'])} ({w['how']})")
    for g in doc["groups"]:
        for key, word in (("drag", "drag"), ("vertical", doc["vertical"] or "vertical")):
            x = g[key]
            if not x:
                continue
            line = f"  {g['name']} {word} ({unit}): {' / '.join(_n(v) for v in x['phi'])}, {WORDS[x['convergence']]}"
            if x["p"] is not None:
                line += (f"; order {x['p']:.2f}, extrapolated {_n(x['extrapolated'])}, GCI21 {_pct(x['gci21'])} "
                         f"(+/- {_n(x['band'], 3)} {unit})")
            out.append(line)
    out += [f"Note: {m}" for m in doc["warnings"]]
    return "\n".join(out)


def main(argv=None):
    ap = argparse.ArgumentParser(prog=prog.name() + " meshstudy", description=__doc__.split("\n\n")[0])
    ap.add_argument("cases", nargs=3, metavar="case", help="three cases with a force history, one design meshed three "
                                                           "times, in any order: their names in the cases folder, or "
                                                           "their folders (only read)")
    ap.add_argument("--from", dest="t_from", type=float, metavar="T",
                    help="average all three after this iteration or second (default: the latest of their judges' "
                         "starts)")
    ap.add_argument("--to", dest="t_to", type=float, metavar="T",
                    help="up to and with this iteration or second (default: the shortest run's end)")
    ap.add_argument("--json", action="store_true", help="print the study as JSON (as GET /api/v1/meshstudy)")
    args = ap.parse_args(argv)
    cases = [x if os.path.isdir(x) else tplan._case(x) for x in args.cases]
    for x, case in zip(args.cases, cases):
        if not case:
            sys.exit(f"no case {x} in the cases folder, and no folder of that name")
    names = [os.path.basename(os.path.normpath(x)) for x in cases]
    try:
        doc = study(cases, names, args.t_from, args.t_to)
    except ValueError as e:
        sys.exit(e.args[1])
    print(json.dumps(doc, indent=1) if args.json else text(doc))


if __name__ == "__main__":
    main()
