# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""A car's aero balance: how its vertical force splits between its front and rear axles, the share on the front
axle and where the centre of pressure is; and for a whole model, its side force and its yaw and roll moments.

    python3 -m meshdoctor axles <case>                                  its axles
    python3 -m meshdoctor axles <case> --front X --wheelbase W [--ground Z]
    python3 -m meshdoctor axles <case> --clear

The axles are a case's own setting, kept in the engine's workspace (<workspace>/.axles/<case>.json), never in the
case: the front axle's coordinate along the flow axis (where its tyres touch the ground), the wheelbase, and the
ground's coordinate along the up axis (0 unless given), in metres, in the case's own axes.  The rear axle is a
wheelbase downstream of the front.  GET /api/v1/cases lists each case's, POST /api/v1/cases/{case}/axles sets
them, and POST /api/v1/cases/{case}/axles/delete clears them.

A forces function object writes each force group's moment about its CofR as well as its force (forces.dat, or a
moment.dat beside a force.dat); caseinfo.parse_forces(moments=True) moves it to the origin.  The rear axle's share of
the vertical force is the moment about the front tyres' contact line, on the ground, over the wheelbase, so the
drag's pitching moment counts: a drag high above the ground loads the rear axle, as a lap simulation's axle loads
take it.  The front axle's share is the rest.  Both are in the vertical force's own direction (positive downforce,
for a car with downforce).  The share on the front axle (the front's over the vertical force) and the centre of
pressure (how far behind the front axle the vertical force acts: the rear's share over it, times the wheelbase) are
given only where the vertical force is at least SHARE_MIN of the drag and keeps its direction over the window.

A whole model's side force is positive to the car's left; its yaw moment is about the vertical line through the
middle of the wheelbase at the lateral coordinate 0, positive turning its nose to the left; its roll moment is about
the line along the car's length on the ground below that, positive leaning it to its right.  A model with a single
symmetry plane may be half a car: it has none of the three.
"""
import argparse, json, math, os, sys

import config
import prog

AXLES = ".axles"        # in the workspace: <case>.json, a case's axles
KEYS = ("front", "wheelbase", "ground")
LIMIT = 1000.0          # m: the farthest coordinate taken
WHEELBASE_MAX = 100.0   # m
SHARE_MIN = 0.05        # the share on the front axle and the centre of pressure: a vertical force of 5 % of the drag


def axles_file(name):
    return os.path.join(config.settings()["workspace"], AXLES, name + ".json")


def check(doc):
    """(the axles, None) from a request's body: {"front", "wheelbase", "ground"} in m, the ground 0 unless given; or
    (None, why not)."""
    if not isinstance(doc, dict):
        return None, "send the axles as a JSON object: front, wheelbase and ground, in metres"
    extra = sorted(str(k) for k in doc if k not in KEYS)
    if extra:
        return None, f"no setting {extra[0][:40]}: the axles are front, wheelbase and ground"
    out = {}
    for k in KEYS:
        v = doc.get(k)
        if v is None and k == "ground":
            v = 0.0
        if v is None:
            return None, f"give the {k}: " + ("the front axle's coordinate along the flow axis, in m" if k == "front"
                                               else "the distance between the axles, in m")
        if isinstance(v, bool) or not isinstance(v, (int, float)) or (isinstance(v, float) and not math.isfinite(v)):
            return None, f"the {k} is a number of metres"
        try:
            out[k] = float(v)
        except OverflowError:                   # an integer too large to be a float: out of range below
            out[k] = math.inf if v > 0 else -math.inf
    if not 0 < out["wheelbase"] <= WHEELBASE_MAX:
        return None, f"the wheelbase is more than 0 m and at most {WHEELBASE_MAX:g} m"
    for k in ("front", "ground"):
        if abs(out[k]) > LIMIT:
            return None, f"the {k} is within {LIMIT:g} m of the origin"
    return out, None


def get(name):
    """Case `name`'s axles, {"front", "wheelbase", "ground"}, or None while it has none (or a file this can't read)."""
    import md_api
    if not md_api.SAFE.match(name or ""):
        return None
    try:
        with open(axles_file(name), encoding="utf-8") as f:
            doc, why = check(json.load(f))
    except (OSError, ValueError):
        return None
    return doc if why is None else None


def listing(names):
    """{name: its axles} of each of `names` that has some (GET /cases)."""
    return {n: a for n, a in ((n, get(n)) for n in names) if a is not None}


def _case(name):
    """(the case folder of `name` in the cases folder, None), or (None, (code, message)) naming no folders."""
    import md_api, tplan
    if not md_api.SAFE.match(name):
        return None, ("bad-request", "bad case name")
    case = tplan._case(name)
    if not case:
        return None, ("not-found", f"no case {name} in the cases folder")
    return case, None


def put(name, doc):
    """POST /cases/{case}/axles: (its axles as saved, with the case's name, None), or (None, (code, message)).  The
    case is only read: the axles go in the workspace, a file at a time (written whole, then moved into place)."""
    case, why = _case(name)
    if why:
        return None, why
    axles, bad = check(doc)
    if bad:
        return None, ("bad-request", bad)
    ws = config.settings()["workspace"]
    config.ensure_workspace(ws)
    os.makedirs(os.path.join(ws, AXLES), mode=0o700, exist_ok=True)
    path = axles_file(name)
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(axles, f)
    os.replace(tmp, path)
    return {"case": name, **axles}, None


def clear(name):
    """POST /cases/{case}/axles/delete: ({"case", "deleted": whether it had some}, None), or (None, (code,
    message))."""
    import md_api
    if not md_api.SAFE.match(name):
        return None, ("bad-request", "bad case name")
    try:
        os.remove(axles_file(name))
        return {"case": name, "deleted": True}, None
    except FileNotFoundError:
        return {"case": name, "deleted": False}, None


# ---- the balance -----------------------------------------------------------------------------------------------
def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def frame(d):
    """The car's own directions from caseinfo.describe's d, as unit vectors: (forward, up, left).  Forward is against
    the flow (the car's nose faces it), up is the up axis's plus side, and left is up x forward."""
    f, u = [0.0] * 3, [0.0] * 3
    f[d["flowAxis"]], u[d["upAxis"]] = -float(d["flowSign"]), 1.0
    return tuple(f), tuple(u), _cross(u, f)


def rear(d, axles):
    """The rear axle's coordinate along the flow axis: a wheelbase downstream of the front axle's."""
    return axles["front"] + d["flowSign"] * axles["wheelbase"]


def points(d, axles):
    """(the front tyres' contact point, the middle of the wheelbase): on the ground at the lateral coordinate 0."""
    f, _, _ = frame(d)
    pf = [0.0] * 3
    pf[d["flowAxis"]], pf[d["upAxis"]] = axles["front"], axles["ground"]
    return tuple(pf), tuple(pf[i] - 0.5 * axles["wheelbase"] * f[i] for i in range(3))


def columns(F, d, axles):
    """Each row of force group table F (caseinfo.parse_forces(moments=True)'s): {"side": the side force (N,
    positive to the left), "rear": the rear axle's share of the vertical force (N, in its direction: d["upSign"]),
    "yaw", "roll": the moments (N m)}; rear, yaw and roll are None without moments in F or without axles."""
    f, u, left = frame(d)
    n = len(F["Time"])
    out = {"side": [F["Fx"][i] * left[0] + F["Fy"][i] * left[1] + F["Fz"][i] * left[2] for i in range(n)],
           "rear": None, "yaw": None, "roll": None}
    if axles is None or "Mx" not in F:
        return out
    pf, pm = points(d, axles)
    right, wb, vs = tuple(-x for x in left), axles["wheelbase"], d["upSign"]
    back, yaw, roll = [], [], []
    for i in range(n):
        force = (F["Fx"][i], F["Fy"][i], F["Fz"][i])
        m0 = (F["Mx"][i], F["My"][i], F["Mz"][i])
        mf, mm = _cross(pf, force), _cross(pm, force)
        at_front = (m0[0] - mf[0], m0[1] - mf[1], m0[2] - mf[2])          # M about p = M about 0 - p x F
        at_middle = (m0[0] - mm[0], m0[1] - mm[1], m0[2] - mm[2])
        # The ground pushes up on the rear axle by the moment about the front contact line over the wheelbase.
        back.append(-vs * _dot(at_front, right) / wb)
        yaw.append(_dot(at_middle, u))
        roll.append(_dot(at_middle, f))
    out.update(rear=back, yaw=yaw, roll=roll)
    return out


def shares(vertical, back, drag_mean, wheelbase):
    """(the share on the front axle, the centre of pressure behind the front axle in m) per value, from the vertical
    force and its rear share; (None, None) where the vertical force is under SHARE_MIN of the drag's mean or changes
    direction."""
    if not vertical:
        return None, None
    mean = sum(vertical) / len(vertical)
    if abs(mean) < SHARE_MIN * abs(drag_mean) or not mean or any(v * mean <= 0 for v in vertical):
        return None, None
    return [(v - r) / v for v, r in zip(vertical, back)], [r / v * wheelbase for v, r in zip(vertical, back)]


def text(name, axles, d=None):
    """A case's axles in a line."""
    if axles is None:
        return f"{name}: no axles set (meshdoctor axles {name} --front X --wheelbase W)"
    line = (f"{name}: front axle at {axles['front']:g} m along the flow axis, wheelbase {axles['wheelbase']:g} m, "
            f"ground at {axles['ground']:g} m")
    return line + (f"; rear axle at {rear(d, axles):g} m" if d else "")


def main(argv=None):
    ap = argparse.ArgumentParser(prog=prog.name() + " axles", description=__doc__.split("\n\n")[0])
    ap.add_argument("case", help="a case in the cases folder (only read: its axles go in the workspace)")
    ap.add_argument("--front", type=float, help="the front axle's coordinate along the flow axis, where its tyres "
                                                "touch the ground (m)")
    ap.add_argument("--wheelbase", type=float, help="the distance between the axles (m)")
    ap.add_argument("--ground", type=float, default=0.0, help="the ground's coordinate along the up axis (m, "
                                                              "default %(default)s)")
    ap.add_argument("--clear", action="store_true", help="forget its axles")
    a = ap.parse_args(argv)
    if a.clear:
        if a.front is not None or a.wheelbase is not None:
            ap.error("give --clear alone, or --front and --wheelbase")
        doc, why = clear(a.case)
        if why:
            sys.exit(f"axles: {why[1]}")
        print(f"{a.case}: axles {'cleared' if doc['deleted'] else 'were not set'}")
        return
    if a.front is None and a.wheelbase is None:
        case, why = _case(a.case)
        if why:
            sys.exit(f"axles: {why[1]}")
        print(text(a.case, get(a.case)))
        return
    doc, why = put(a.case, {"front": a.front, "wheelbase": a.wheelbase, "ground": a.ground})
    if why:
        sys.exit(f"axles: {why[1]}")
    print(text(a.case, doc))


if __name__ == "__main__":
    main(sys.argv[1:])
