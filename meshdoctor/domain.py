# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""Is the box big enough?  A case's domain against its model: the blockage, the room ahead, behind, beside and above
it in model lengths, and whether its ground moves and its wheels turn, with the usual limits as plain warnings.

    python3 -m meshdoctor domain <case> [--json]

<case> is a case in the cases folder, or its folder; it is only read, before it is meshed or after it is solved.

The domain is the box of the mesh as checkMesh found it ("Overall domain bounding box" in log.checkMesh) when that
log is newer than system/blockMeshDict, else that dictionary's vertices (times its scale or convertToMeters, a $name
looked up as OpenFOAM's macros are), else the box log.blockMesh or log.snappyHexMesh gives.  Which patch lies on which
face of it comes from checkMesh's patch bounding boxes (checkMesh -allGeometry) or the blockMeshDict's boundary.

The model is the surfaces snappyHexMeshDict's refinementSurfaces make walls of: each triSurfaceMesh of its geometry,
read from constant/geometry or constant/triSurface (STL, ascii or binary, or OBJ; gzipped too), times its scale.  A
surface as long as most of the domain (ROAD of it) is a road or a tunnel, not the model, and the model is cut to the
domain, as snappyHexMesh cuts it (a whole car's surface in a half domain is its half).  Its box gives its length L
along the flow; its frontal area is what its triangles cover seen along the flow: drawn on a grid RASTER pixels across
the larger side of its box, each pixel whose centre a triangle covers counted.  Without surfaces to read, the walls
checkMesh lists inside the domain give its box, but no frontal area.

The flow comes from 0/U's free stream (else the config's flow_axis, else +x).  Up is the config's up_axis, else the
axis of the domain's face a ground patch lies on (one named ground, floor, road, belt or bottom), else a forceCoeffs
liftDir's, else z (y for a flow along z); the floor is the face of the domain on that axis nearer the model.

Room, in model lengths L: ahead (from the model's front to the inlet's face of the domain), behind (from its back to
the outlet's face), beside (to the nearer side: a side the model touches is a half model's symmetry plane and is
left out) and above (to the top); its clearance is the gap under it, in m.  The blockage is its frontal area over
the domain's cross-section, in % (a half model's halves both).

The ground is the patch on the floor under the model, and its velocity in 0/U: still, slip, or moving with the air (a
rolling road moves as fast as the air, the same way, in the car's frame) or not.  The wheels are the patches named
wheel, tyre, tire or rim: still, or turning (rotatingWallVelocity), and on the ground the speed and the way their tread
moves where it meets it, against the road's.

The usual limits, each a warning where a case falls short of it: a blockage under BLOCKAGE %; at least AHEAD L ahead,
BEHIND L behind and SIDE L beside and above; and for a model near the ground (under NEAR L), a ground that moves with
the air and wheels that turn with it.  GET /api/v1/domain/{case} answers the same.
"""
import argparse, gzip, json, math, os, re, struct, sys, threading, zlib
from array import array

import caseinfo
import prog
import walls

AXES = "xyz"
BLOCKAGE = 1.5              # %: the usual limit of a model's frontal area over the domain's cross-section
BLOCKAGE_HIGH = 5.0         # %: beyond it a wind tunnel corrects its forces for blockage
AHEAD, BEHIND, SIDE = 3.0, 5.0, 1.0     # model lengths: the usual least room ahead, behind, and beside and above
NEAR = 0.5                  # model lengths: a model under this high above the floor feels the ground
ROAD = 0.9                  # a surface or a wall as long as this share of the domain is a road or a tunnel
TOUCH = 1e-3                # model lengths: a model this close to a face of the domain touches it
SPEED_OFF = 0.05            # a ground or a tread this share of the air's speed off it doesn't move with the road
RASTER = 400                # pixels across the larger side of the model's box, seen along the flow
TRIANGLES_MAX = 6_000_000   # the most triangles drawn for the frontal area (6 floats each kept to draw them)
SURFACE_BYTES = 2 * 1024 ** 3   # the most bytes of surface files read, gzipped ones counted as on disk
HEAD = 4 * 1024 * 1024      # bytes: the most of a log read, from its start
CHUNK = 8 * 1024 * 1024     # bytes: an ascii surface file is read this much at a time
FORMATS = (".stl", ".stla", ".stlb", ".obj")
FOLDERS = (("constant", "geometry"), ("constant", "triSurface"))
NUM = walls.NUM
VEC = r"\(\s*(" + NUM + r")\s+(" + NUM + r")\s+(" + NUM + r")\s*\)"
LOG_BOX = (("checkMesh", re.compile(r"Overall domain bounding box\s*" + VEC + r"\s*" + VEC)),
           ("blockMesh", re.compile(r"^\s*boundingBox:\s*" + VEC + r"\s*" + VEC, re.M)),
           ("snappyHexMesh", re.compile(r"^Overall mesh bounding box\s*:\s*" + VEC + r"\s*" + VEC, re.M)))
PATCH_BOX = re.compile(r"^\s*(\S+)\s+" + VEC + r"\s+" + VEC + r"\s*$")
FLOOR_NAMES = re.compile(r"ground|floor|road|belt|bottom", re.I)   # a patch on a face of the domain
GROUND_NAMES = re.compile(r"ground|road", re.I)                     # any patch, where its face can't be told
NOT_WALLS = ("empty", "wedge", "symmetry", "symmetryPlane", "cyclic", "cyclicAMI", "processor", "processorCyclic")
STL_ASCII = re.compile(rb"(?m)^[ \t]*(endsolid|solid)\b[ \t]*([^\r\n]*)")
VERTEX = re.compile(rb"vertex\s+(\S+\s+\S+\s+\S+)")

_cache, _lock = {}, threading.Lock()     # the model's surfaces as read: their files' sizes and times -> what they gave
CACHED = 8                  # the most cases' surfaces kept, and at most TRIANGLES_MAX triangles' corners in all


# ---- the domain ------------------------------------------------------------------------------------------------------
def _box(m, at=1):
    """A bounding box from 6 numbers in a match's groups: ([min], [max]), or None where it isn't one."""
    try:
        xs = [float(m.group(at + k)) for k in range(6)]
    except (TypeError, ValueError):
        return None
    lo, hi = xs[:3], xs[3:]
    return (lo, hi) if all(map(math.isfinite, xs)) and all(lo[k] <= hi[k] for k in range(3)) else None


def _logs(case, app):
    """The case's logs of OpenFOAM's `app` (log.<app>, log.<app>.<suffix>), the newest first: [(mtime, name)]."""
    try:
        names = os.listdir(case)
    except OSError:
        return []
    out = []
    for n in names:
        if n == "log." + app or n.startswith("log." + app + "."):
            try:
                out.append((os.path.getmtime(os.path.join(case, n)), n))
            except OSError:
                pass
    return sorted(out, reverse=True)


def _head(path, n=HEAD):
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            return f.read(n)
    except OSError:
        return None


def log_box(case, app):
    """(the domain's box, the log's name, when it was written) from the newest log of `app` that gives one; with its
    patches' boxes ({patch: box}) for checkMesh; else None."""
    rx = dict(LOG_BOX)[app]
    for when, log in _logs(case, app):
        txt = _head(os.path.join(case, log))
        m = rx.search(txt or "")
        box = _box(m) if m else None
        if box:
            patches = {}
            i = txt.find("Patch bounding boxes", m.end())
            for line in txt[i:].splitlines()[1:] if i >= 0 else []:
                pm = PATCH_BOX.match(line)
                if not pm:
                    break
                pb = _box(pm, 2)
                if pb:
                    patches[pm.group(1)] = pb
            return box, log, when, patches
    return None


def _block_dict(case):
    """(path, the blockMeshDict as a walls.Dict) from system/ or constant/polyMesh/; (None, None) without one."""
    for parts in (("system", "blockMeshDict"), ("constant", "polyMesh", "blockMeshDict")):
        path = os.path.join(case, *parts)
        raw = walls._read(path)
        if raw is not None:
            return path, walls.parse(raw)
    return None, None


def _groups(toks, size=None):
    """The lists of numbers in a list of lists' tokens ("(" "(" a b c ")" ... ")"): [[a, b, c], ...], each `size`
    long if given; None where the tokens are anything else."""
    if len(toks) < 2 or toks[0] != "(" or toks[-1] != ")":
        return None
    out, cur = [], None
    for t in toks[1:-1]:
        if t == "(" and cur is None:
            cur = []
        elif t == ")" and cur is not None:
            if size and len(cur) != size:
                return None
            out.append(cur)
            cur = None
        elif cur is not None:
            x = walls._finite(t)
            if x is None:
                return None
            cur.append(x)
        else:
            return None
    return out if cur is None else None


def _boundary(toks):
    """{patch: (its type, [its faces, each its vertices' indices])} from the tokens of a blockMeshDict's boundary
    list ("(" name "{" type patch ";" faces "(" "(" 0 1 2 3 ")" ")" ";" "}" ... ")")."""
    out, i, n = {}, 1, len(toks)
    if not toks or toks[0] != "(":
        return out
    while i + 1 < n and toks[i + 1] == "{":
        name, j, depth = toks[i], i + 2, 1
        while j < n and depth:
            depth += (toks[j] == "{") - (toks[j] == "}")
            j += 1
        body = toks[i + 2:j - 1]
        kind = body[body.index("type") + 1] if "type" in body[:-1] else None
        faces = []
        if "faces" in body:
            k, level, seen = body.index("faces") + 1, 0, []
            while k < len(body):
                seen.append(body[k])
                level += (body[k] == "(") - (body[k] == ")")
                k += 1
                if level == 0:
                    break
            faces = [[int(x) for x in f] for f in (_groups(seen) or []) if all(x == int(x) for x in f)]
        out[name] = (kind, faces)
        i = j
    return out


def block_box(case):
    """(the domain's box, the patches' faces {patch: [(axis, 0 for its low face or 1 for its high one, the face's
    box)]}, {patch: type}, the dictionary's path) from the case's blockMeshDict; None where its vertices can't be read
    (a #calc, a vertex by name or a projection)."""
    path, d = _block_dict(case)
    if d is None:
        return None
    pts = _groups(walls._expand(walls.get(d, "vertices"), [d]) or [], 3)
    if not pts:
        return None
    scale = walls._number(walls.get(d, "scale"), [d]) or walls._number(walls.get(d, "convertToMeters"), [d]) or 1.0
    pts = [[x * scale for x in p] for p in pts]
    lo = [min(p[k] for p in pts) for k in range(3)]
    hi = [max(p[k] for p in pts) for k in range(3)]
    if any(hi[k] <= lo[k] for k in range(3)):
        return None
    box = (lo, hi)
    faces, kinds = {}, {}
    for name, (kind, fs) in _boundary(walls._expand(walls.get(d, "boundary"), [d]) or []).items():
        kinds[name] = kind
        for f in fs:
            if not all(0 <= v < len(pts) for v in f):
                continue
            fb = ([min(pts[v][k] for v in f) for k in range(3)], [max(pts[v][k] for v in f) for k in range(3)])
            on = _on_face(fb, box)
            if on:
                faces.setdefault(name, []).append(on + (fb,))
    return box, faces, kinds, path


def _on_face(b, box):
    """(axis, 0 or 1) of the domain's face that box b lies flat on, else None."""
    size = max(box[1][k] - box[0][k] for k in range(3))
    tol = 1e-6 * size
    for a in range(3):
        if b[1][a] - b[0][a] <= tol:
            for side in (0, 1):
                if abs(b[side][a] - box[side][a]) <= tol:
                    return a, side
    return None


def domain_of(case):
    """{"box", "from": what gave it, "log": the log read or None, "faces": {patch: [(axis, side, face box)]},
    "patchBoxes": checkMesh's {patch: box}, "kinds": {patch: type}}, or None without a box."""
    block = block_box(case)
    try:
        dict_when = os.path.getmtime(block[3]) if block else None
    except OSError:
        dict_when = None
    check = log_box(case, "checkMesh")
    out = None
    if check and (dict_when is None or check[2] >= dict_when):
        out = {"box": check[0], "from": "checkMesh", "log": check[1]}
    elif block:
        out = {"box": block[0], "from": "blockMeshDict", "log": None}
    else:
        for app in ("blockMesh", "snappyHexMesh"):
            got = log_box(case, app)
            if got:
                out = {"box": got[0], "from": app, "log": got[1]}
                break
    if out is None:
        return None
    out.update(faces={}, patchBoxes=check[3] if check else {}, kinds=dict(block[2]) if block else {})
    if out["patchBoxes"]:
        for name, b in out["patchBoxes"].items():
            on = _on_face(b, out["box"])
            if on:
                out["faces"][name] = [on + (b,)]
    elif block and block[0] == out["box"]:
        out["faces"] = block[1]
    return out


def boundary_types(case):
    """{patch: type} from the mesh's boundary file (constant/polyMesh's, else the first processor's); {} without."""
    for parts in (("constant", "polyMesh", "boundary"), ("processor0", "constant", "polyMesh", "boundary")):
        txt = walls._read(os.path.join(case, *parts))
        if txt is None:
            continue
        txt = walls.COMMENT.sub(lambda m: m.group(1) or " ", txt)
        out = {}
        for name, body in re.findall(r'([^\s{}();"]+)\s*\{([^{}]*)\}', txt):
            m = re.search(r"\btype\s+(\w+)\s*;", body)
            if name != "FoamFile":
                out[name] = m.group(1) if m else None
        return out
    return {}


# ---- the model's surfaces --------------------------------------------------------------------------------------------
def surfaces(case):
    """The surfaces snappyHexMeshDict's refinementSurfaces make walls of: [(name, file path or None, scale, why not)]
    in its geometry's order; why not: a plain reason where its file isn't found or isn't a kind read here."""
    raw = walls._read(os.path.join(case, "system", "snappyHexMeshDict"))
    if raw is None:
        return []
    d = walls.parse(raw)
    geo, cmc = walls.get(d, "geometry"), walls.get(d, "castellatedMeshControls")
    walls_of = walls.get(cmc, "refinementSurfaces")
    wanted = {k.strip('"') for k, v in (walls_of if isinstance(walls_of, walls.Dict) else [])
              if isinstance(v, walls.Dict)}
    out = []
    for key, entry in geo if isinstance(geo, walls.Dict) else []:
        if not isinstance(entry, walls.Dict):
            continue
        scopes = [d, entry]
        kind = walls._word(walls.get(entry, "type"), scopes) or ""
        if "triSurface" not in kind:
            continue
        name = (walls._word(walls.get(entry, "name"), scopes) or key).strip('"')
        if name not in wanted:
            continue
        file = (walls._word(walls.get(entry, "file"), scopes) or key).strip('"')
        scale = walls._number(walls.get(entry, "scale"), scopes) or 1.0
        out.append((name,) + _find(case, file) + (scale,))
    return [(n, path, scale, why) for n, path, why, scale in out]


def _find(case, file):
    """(the path of surface file `file` in the case, None), or (None, why not)."""
    if os.path.isabs(file) or ".." in file.replace("\\", "/").split("/") or "$" in file:
        return None, f"{file}: not a plain file name in the case"
    base = file.lower()[:-3] if file.lower().endswith(".gz") else file.lower()
    if not base.endswith(FORMATS):
        return None, f"{file}: only STL and OBJ surfaces are read here"
    for parts in FOLDERS:
        for name in (file, file + ".gz") if not file.endswith(".gz") else (file,):
            path = os.path.join(case, *parts, name)
            if os.path.isfile(path):
                return path, None
    return None, f"{file}: not in constant/geometry or constant/triSurface"


def _open(path):
    return gzip.open(path, "rb") if path.endswith(".gz") else open(path, "rb")


class _Budget:
    """How many more triangles' corners may be kept; once one batch doesn't fit, none more are."""

    def __init__(self, n):
        self.left = n

    def take(self, k):
        if k > self.left:
            self.left = -1
            return False
        self.left -= k
        return True


class _Surface:
    """What a surface's triangles give as they are read: its box, each region's box, and each triangle's corners
    seen along the flow (6 arrays: the first, second and third corner's two cross-flow coordinates), while the
    budget lasts."""

    def __init__(self, cross, budget):
        self.cross, self.budget, self.n = cross, budget, 0
        self.lo, self.hi, self.regions = [math.inf] * 3, [-math.inf] * 3, {}
        self.corners = [array("f") for _ in range(6)]

    def add(self, region, xyz, stride, start):
        """Triangles from a flat sequence: each `stride` numbers from `start`, its 3 corners' x y z in a row."""
        cols = [xyz[start + k::stride] for k in range(9)]
        count = len(cols[8])
        if not count:
            return
        cols = [c[:count] for c in cols]
        rlo, rhi = self.regions.setdefault(region, ([math.inf] * 3, [-math.inf] * 3))
        for a in range(3):
            lo = min(min(cols[a]), min(cols[3 + a]), min(cols[6 + a]))
            hi = max(max(cols[a]), max(cols[3 + a]), max(cols[6 + a]))
            self.lo[a], self.hi[a] = min(self.lo[a], lo), max(self.hi[a], hi)
            rlo[a], rhi[a] = min(rlo[a], lo), max(rhi[a], hi)
        self.n += count
        if self.budget.take(count):
            i, j = self.cross
            for c, k in enumerate((i, j, 3 + i, 3 + j, 6 + i, 6 + j)):
                self.corners[c].extend(cols[k])


def _ascii_stl(f, s):
    rest, region = b"", ""
    while True:
        chunk = f.read(CHUNK)
        buf, rest = rest + chunk, b""
        if chunk:
            cut = buf.rfind(b"endfacet")
            if cut < 0:
                if len(buf) > 4 * CHUNK:
                    raise ValueError("no facets in its first bytes: not an STL")
                rest = buf
                continue
            buf, rest = buf[:cut + 8], buf[cut + 8:]
        at = 0
        for m in list(STL_ASCII.finditer(buf)) + [None]:
            piece = buf[at:m.start() if m else len(buf)]
            nums = b" ".join(VERTEX.findall(piece)).split()
            if nums:
                s.add(region, [float(x) for x in nums], 9, 0)
            if m:
                region = m.group(2).decode("utf-8", "replace").strip() if m.group(1) == b"solid" else region
                at = m.end()
        if not chunk:
            return


def _binary_stl(f, s):
    head = f.read(84)
    if len(head) < 84:
        raise ValueError("shorter than an STL's header")
    left = struct.unpack("<I", head[80:84])[0]
    per = 20000
    full = struct.Struct("<" + "12fH" * per)
    while left:
        k = min(per, left)
        buf = f.read(50 * k)
        k = len(buf) // 50
        if not k:
            return                                  # shorter than its header says: what it has
        vals = (full if k == per else struct.Struct("<" + "12fH" * k)).unpack(buf[:50 * k])
        s.add("", vals, 13, 3)
        left -= k


def _obj(f, s):
    xs, region, tri = array("d"), "", []
    for raw in f:
        line = raw.split(b"#", 1)[0].split()
        if not line:
            continue
        key = line[0]
        if key == b"v" and len(line) >= 4:
            xs.extend(float(t) for t in line[1:4])
        elif key == b"f" and len(line) >= 4:
            n = len(xs) // 3
            idx = []
            for t in line[1:]:
                v = int(t.split(b"/", 1)[0])
                v = v - 1 if v > 0 else n + v
                if not 0 <= v < n:
                    raise ValueError("a face names a vertex it doesn't have")
                idx.append(3 * v)
            for k in range(1, len(idx) - 1):         # a polygon as a fan of triangles
                for v in (idx[0], idx[k], idx[k + 1]):
                    tri.extend(xs[v:v + 3])
            if len(tri) >= 9 * 20000:
                s.add(region, tri, 9, 0)
                tri = []
        elif key in (b"g", b"o"):
            if tri:
                s.add(region, tri, 9, 0)
                tri = []
            region = b" ".join(line[1:]).decode("utf-8", "replace")
    if tri:
        s.add(region, tri, 9, 0)


def read_surface(path, scale, cross, budget):
    """A surface file's _Surface: its triangles seen along the flow (`cross`: the two cross-flow axes), their corners
    kept while the budget (a _Budget) lasts."""
    s = _Surface(cross, budget)
    low = path.lower()[:-3] if path.lower().endswith(".gz") else path.lower()
    with _open(path) as f:
        if low.endswith(".obj"):
            _obj(f, s)
        else:
            head = f.read(1024)
            f.seek(0)
            ascii_ = head.lstrip()[:5].lower() == b"solid" and (b"facet" in head or b"endsolid" in head)
            (_ascii_stl if ascii_ and not low.endswith(".stlb") else _binary_stl)(f, s)
    if scale != 1.0:
        s.lo, s.hi = [x * scale for x in s.lo], [x * scale for x in s.hi]
        s.regions = {r: ([x * scale for x in lo], [x * scale for x in hi]) for r, (lo, hi) in s.regions.items()}
        s.corners = [array("f", (x * scale for x in c)) for c in s.corners]
    return s


def frontal_area(corner_sets, lo, hi):
    """The area (m^2) the triangles cover on the rectangle lo..hi of the cross-flow plane, by the pixels of a grid
    RASTER across its larger side whose centres they cover; corner_sets: each surface's 6 arrays of corners."""
    w, h = hi[0] - lo[0], hi[1] - lo[1]
    if w <= 0 or h <= 0:
        return 0.0
    px = max(w, h) / RASTER
    ni, nj = max(1, int(w / px + 0.5)), max(1, int(h / px + 0.5))
    grid, ones, inv = bytearray(ni * nj), b"\x01" * ni, 1.0 / px
    ceil, floor = math.ceil, math.floor
    for p1, q1, p2, q2, p3, q3 in corner_sets:
        for t in range(len(p1)):
            # in pixels, pixel (k, l)'s centre at (k, l)
            u1, u2, u3 = (p1[t] - lo[0]) * inv - 0.5, (p2[t] - lo[0]) * inv - 0.5, (p3[t] - lo[0]) * inv - 0.5
            if (u1 < 0 and u2 < 0 and u3 < 0) or (u1 > ni - 1 and u2 > ni - 1 and u3 > ni - 1):
                continue
            v1, v2, v3 = (q1[t] - lo[1]) * inv - 0.5, (q2[t] - lo[1]) * inv - 0.5, (q3[t] - lo[1]) * inv - 0.5
            j0, j1 = max(0, ceil(min(v1, v2, v3))), min(nj - 1, floor(max(v1, v2, v3)))
            if j0 > j1:
                continue
            i0, i1 = max(0, ceil(min(u1, u2, u3))), min(ni - 1, floor(max(u1, u2, u3)))
            if i0 > i1:
                continue
            for row in range(j0, j1 + 1):
                xs = []
                for ua, va, ub, vb in ((u1, v1, u2, v2), (u2, v2, u3, v3), (u3, v3, u1, v1)):
                    if va == vb:
                        if va == row:
                            xs += (ua, ub)
                    elif min(va, vb) <= row <= max(va, vb):
                        xs.append(ua + (row - va) * (ub - ua) / (vb - va))
                if xs:
                    a, b = max(i0, ceil(min(xs))), min(i1, floor(max(xs)))
                    if a <= b:
                        grid[row * ni + a:row * ni + b + 1] = ones[:b - a + 1]
    return grid.count(1) * px * px


def _stamp(path):
    try:
        st = os.stat(path)
    except OSError:
        return None
    return path, st.st_size, st.st_mtime_ns


def model_of(case, flow_axis, box):
    """The model from its surfaces: {"lo", "hi" (cut to the domain's box, if any), "frontalArea" (m^2, or None),
    "surfaces": [{"name", "file", "triangles"}], "regions": {patch: (lo, hi)}, "notes": [...]}; None without a
    surface read (its notes in "notes" then, as {"notes": [...]})."""
    found = surfaces(case)
    notes = [f"The surface {n} isn't read: {why}." for n, _, _, why in found if why]
    found = [(n, p, sc) for n, p, sc, why in found if not why]
    if not found:
        return None, notes
    if sum(os.path.getsize(p) for _, p, _ in found) > SURFACE_BYTES:
        return None, notes + [f"The model's surfaces are over {SURFACE_BYTES // 1024 ** 3} GB: too big to read here."]
    cross = tuple(a for a in range(3) if a != flow_axis)
    key = (tuple(_stamp(p) + (sc,) for _, p, sc in found), cross)
    with _lock:
        hit = _cache.get(key)
    if hit is None:
        read, failed, budget = [], [], _Budget(TRIANGLES_MAX)
        for name, path, scale in found:
            try:
                s = read_surface(path, scale, cross, budget)
            except (OSError, ValueError, EOFError, struct.error, zlib.error) as e:
                failed.append(f"The surface {name} ({os.path.basename(path)}) can't be read: {e}.")
                continue
            if s.n:
                read.append((name, path, s))
            else:
                failed.append(f"The surface {name} ({os.path.basename(path)}) has no triangles.")
        hit = (read, failed)
        with _lock:
            _cache[key] = hit
            while len(_cache) > CACHED or (len(_cache) > 1 and sum(
                    len(s.corners[0]) for r, _ in _cache.values() for _, _, s in r) > TRIANGLES_MAX):
                _cache.pop(next(iter(_cache)))
    read, failed = hit
    out_notes = notes + failed
    kept = []
    for name, path, s in read:
        size = max(s.hi[a] - s.lo[a] for a in range(3))
        if box and any(s.hi[a] - s.lo[a] > 2 * (box[1][a] - box[0][a]) for a in range(3)):
            out_notes.append(f"The surface {name} is {size:.3g} m across, far larger than the domain: if it is in mm, "
                             "a scale of 0.001 in its geometry entry reads it in m.")
            continue
        if box and (s.hi[flow_axis] - s.lo[flow_axis]) >= ROAD * (box[1][flow_axis] - box[0][flow_axis]):
            out_notes.append(f"The surface {name} runs along most of the domain: taken as a road or a tunnel, not "
                             f"the model.")
            continue
        kept.append((name, path, s))
    if not kept:
        return None, out_notes
    lo = [min(s.lo[a] for _, _, s in kept) for a in range(3)]
    hi = [max(s.hi[a] for _, _, s in kept) for a in range(3)]
    if box:
        lo, hi = [max(lo[a], box[0][a]) for a in range(3)], [min(hi[a], box[1][a]) for a in range(3)]
        if any(hi[a] <= lo[a] for a in range(3)):
            return None, out_notes + ["The model's surfaces lie outside the domain."]
    n = sum(s.n for _, _, s in kept)
    area = None
    if all(len(s.corners[0]) == s.n for _, _, s in kept):
        i, j = cross
        area = frontal_area([s.corners for _, _, s in kept], (lo[i], lo[j]), (hi[i], hi[j]))
    else:
        out_notes.append(f"The model's surfaces have {n:,} triangles: over the {TRIANGLES_MAX:,} drawn here for its "
                         "frontal area, so it has none.")
    regions = {}
    for name, _, s in kept:
        for r, rb in s.regions.items():
            regions[name if len(s.regions) == 1 else f"{name}_{r}"] = rb
    return {"lo": lo, "hi": hi, "frontalArea": area, "regions": regions,
            "surfaces": [{"name": name, "file": os.path.basename(path), "triangles": s.n}
                         for name, path, s in kept]}, out_notes


def walls_model(dom, kinds, flow_axis):
    """The model from checkMesh's patch boxes: the walls inside the domain (not flat on one of its faces, nor as long
    as most of it): {"lo", "hi", "patches": [names]}, or None."""
    box, names, lo, hi = dom["box"], [], [math.inf] * 3, [-math.inf] * 3
    length = box[1][flow_axis] - box[0][flow_axis]
    for name, b in dom["patchBoxes"].items():
        if kinds.get(name, "wall") != "wall" or _on_face(b, box) or \
                b[1][flow_axis] - b[0][flow_axis] >= ROAD * length:
            continue
        names.append(name)
        lo, hi = [min(lo[a], b[0][a]) for a in range(3)], [max(hi[a], b[1][a]) for a in range(3)]
    if not names or any(hi[a] <= lo[a] for a in range(3)):
        return None
    return {"lo": lo, "hi": hi, "patches": names}


# ---- the ground and the wheels ---------------------------------------------------------------------------------------
def _velocity(entry, scopes):
    """A wall's velocity from its condition in 0/U: (0 0 0) for noSlip, else the vector it fixes; None where it
    gives none (slip, a turning wheel, a condition not read here)."""
    if not isinstance(entry, walls.Dict):
        return None
    scopes = list(scopes) + [entry]
    kind = walls._word(walls.get(entry, "type"), scopes)
    if kind == "noSlip":
        return 0.0, 0.0, 0.0
    key = {"fixedValue": "value", "movingWallVelocity": "value", "translatingWallVelocity": "U"}.get(kind)
    return walls._vector(walls.get(entry, key), scopes) if key else None


def _omega(entry, scopes):
    toks = walls._expand(walls.get(entry, "omega"), list(scopes) + [entry]) or []
    toks = toks[1:] if toks[:1] == ["constant"] else toks
    return walls._finite(toks[0]) if len(toks) == 1 else None


def _norm(v):
    return math.sqrt(sum(x * x for x in v))


def _wheel(name, entry, scopes, floor, up, air, box):
    """A wheel's {"patch", "motion", "omega", "tread", "withRoad"}: on the ground, how fast and which way its tread
    moves where it meets it, against the road's speed (the air's, in the car's frame)."""
    motion = walls.motion(entry, scopes)
    out = {"patch": name, "motion": motion, "omega": None, "tread": None, "withRoad": None}
    if not isinstance(entry, walls.Dict) or walls._word(walls.get(entry, "type"), list(scopes) + [entry]) != \
            "rotatingWallVelocity":
        return out
    sc = list(scopes) + [entry]
    omega, origin, axis = _omega(entry, scopes), walls._vector(walls.get(entry, "origin"), sc), \
        walls._vector(walls.get(entry, "axis"), sc)
    out["omega"] = omega
    if omega is None or origin is None or axis is None or not _norm(axis) or floor is None or not air:
        return out
    if box and box[0][up] - floor > 0.05 * (box[1][up] - box[0][up]):
        return out                                  # not on the ground
    n = [x / _norm(axis) for x in axis]
    r = [(floor - origin[k]) if k == up else 0.0 for k in range(3)]   # from its axle down to the ground
    v = [omega * (n[1] * r[2] - n[2] * r[1]), omega * (n[2] * r[0] - n[0] * r[2]), omega * (n[0] * r[1] - n[1] * r[0])]
    out["tread"] = _sig(_norm(v))
    out["withRoad"] = _norm([v[k] - air[k] for k in range(3)]) <= SPEED_OFF * _norm(air)
    return out


def _sig(x, n=4):
    return float(f"{x:.{n}g}") if x is not None and math.isfinite(x) else None


# ---- the check -------------------------------------------------------------------------------------------------------
def of_case(case, name=None):
    """Is case folder `case`'s box big enough (only read): {"case", "template", "flow", "up", "domain", "model",
    "room", "blockage", "half", "ground", "wheels", "limits", "notes", "warnings"} (see GET /domain/{case})."""
    import templates
    name = name or os.path.basename(os.path.normpath(case))
    fa, fs, speed, ffrom = caseinfo.flow(case)
    air = caseinfo.freestream(case)
    notes, warnings = [], []
    doc = {"case": name, "template": walls._made_from(case),
           "flow": {"axis": AXES[fa], "sign": fs, "speed": _sig(speed), "from": ffrom},
           "up": None, "domain": None, "model": None, "room": None, "blockage": None, "half": False,
           "ground": None, "wheels": [], "limits": {"blockage": BLOCKAGE, "ahead": AHEAD, "behind": BEHIND,
                                                    "beside": SIDE, "above": SIDE},
           "notes": notes, "warnings": warnings}
    kinds = boundary_types(case)
    if any(k in ("empty", "wedge") for k in kinds.values()):
        notes.append("A 2D or axisymmetric case (an empty or wedge patch): its box isn't checked here.")
        return doc
    dom = domain_of(case)
    if dom:
        kinds = kinds or dom["kinds"]
        box = dom["box"]
        doc["domain"] = {"min": [_sig(x, 6) for x in box[0]], "max": [_sig(x, 6) for x in box[1]],
                         "size": [_sig(box[1][a] - box[0][a]) for a in range(3)], "from": dom["from"]}
    else:
        box = None
        notes.append("No domain to check: no system/blockMeshDict whose vertices can be read, and no log of "
                     "checkMesh, blockMesh or snappyHexMesh with its box.")
    model, more = model_of(case, fa, box)
    notes += more
    via = "surfaces"
    if model is None and dom and dom["patchBoxes"]:
        model, via = walls_model(dom, kinds, fa), "checkMesh"
    if model is None:
        notes.append("No model found: no surface its snappyHexMeshDict makes walls of could be read, and no wall "
                     "inside the domain in its log.checkMesh.")
        return doc
    lo, hi = model["lo"], model["hi"]
    length = hi[fa] - lo[fa]
    if length <= 0:
        notes.append("The model has no length along the flow.")
        return doc

    # up, and the floor
    floor_pick, floor_names = None, [n for n in (dom or {}).get("faces", {}) if FLOOR_NAMES.search(n)]
    for n in floor_names:
        for a, side, _ in dom["faces"][n]:
            if a != fa:
                floor_pick = floor_pick or (a, side, n)
    setting, lift = caseinfo._axis_setting("up_axis"), caseinfo.lift_dir(case)
    if setting and setting[0] != fa:
        up, sign, ufrom = setting[0], setting[1], "config up_axis"
    elif floor_pick:
        up, sign, ufrom = floor_pick[0], 1 if floor_pick[1] == 0 else -1, "ground"
    else:
        up = lift[0] if lift and lift[0] != fa else (2 if fa != 2 else 1)
        ufrom = "forceCoeffs liftDir" if lift and lift[0] != fa else "default"
        sign = 1 if not box or lo[up] - box[0][up] <= box[1][up] - hi[up] else -1
    doc["up"] = {"axis": AXES[up], "sign": sign, "from": ufrom}
    side_axis = 3 - fa - up
    doc["model"] = {"min": [_sig(x, 6) for x in lo], "max": [_sig(x, 6) for x in hi], "length": _sig(length),
                    "width": _sig(hi[side_axis] - lo[side_axis]), "height": _sig(hi[up] - lo[up]),
                    "frontalArea": _sig(model.get("frontalArea")), "from": via,
                    "surfaces": model.get("surfaces", []), "walls": model.get("patches", [])}
    if box is None:
        return doc

    # room, in model lengths
    tol = TOUCH * length
    up_room = (box[1][up] - hi[up]) if sign > 0 else (lo[up] - box[0][up])
    clearance = (lo[up] - box[0][up]) if sign > 0 else (box[1][up] - hi[up])
    sides = [lo[side_axis] - box[0][side_axis], box[1][side_axis] - hi[side_axis]]
    open_sides = [s for s in sides if s > tol]
    half = len(open_sides) == 1
    ahead = (box[1][fa] - hi[fa]) if fs < 0 else (lo[fa] - box[0][fa])
    behind = (lo[fa] - box[0][fa]) if fs < 0 else (box[1][fa] - hi[fa])
    room = {"ahead": _sig(ahead / length, 3), "behind": _sig(behind / length, 3),
            "beside": _sig(min(open_sides) / length, 3) if open_sides else None,
            "above": _sig(up_room / length, 3), "clearance": _sig(max(clearance, 0.0), 4)}
    doc["room"], doc["half"] = room, half
    if half:
        notes.append("A half model: it touches one side of the domain, its symmetry plane; its blockage is the "
                     "same as the whole model's in the whole domain.")
    elif not open_sides:
        notes.append("The model spans the domain's whole width, from side to side: no room beside it to check.")
    section = (box[1][side_axis] - box[0][side_axis]) * (box[1][up] - box[0][up])
    area = model.get("frontalArea")
    if area is not None and section > 0:
        doc["blockage"] = _sig(100.0 * area / section, 3)
    elif area is None and via == "checkMesh":
        notes.append("No frontal area, so no blockage: the model's surfaces can't be read (its box comes from "
                     "checkMesh's walls).")

    # the ground and the wheels
    floor = box[0][up] if sign > 0 else box[1][up]
    on_ground = clearance < NEAR * length
    ground = _ground(dom, kinds, up, sign, lo, hi, fa, side_axis)
    names = sorted(set(kinds) | set(model.get("regions", {})) | set(dom["patchBoxes"]))
    wheel_names = [n for n in names if _is_wheel(n) and n != ground]
    grp = walls.groups(case)
    conds, scopes = walls.conditions(([ground] if ground else []) + wheel_names, case, "U", grp)
    if ground:
        v = _velocity(conds.get(ground), scopes)
        motion = walls.motion(conds.get(ground), scopes)
        with_air = None
        if v is not None and air and _norm(air):
            with_air = _norm([v[k] - air[k] for k in range(3)]) <= SPEED_OFF * _norm(air)
        doc["ground"] = {"patch": ground, "motion": motion, "speed": _sig(_norm(v)) if v is not None else None,
                         "withAir": with_air}
    for n in wheel_names:
        wb = dom["patchBoxes"].get(n) or model.get("regions", {}).get(n)
        doc["wheels"].append(_wheel(n, conds.get(n), scopes, floor, up, air, wb))

    # the usual limits
    if doc["blockage"] is not None and doc["blockage"] > BLOCKAGE:
        b = doc["blockage"]
        warnings.append(f"The model blocks {b:.3g} % of the domain's cross-section: the usual limit is {BLOCKAGE:g} %. "
                        "Above it the domain's sides and top squeeze the air past the model, so its forces read high: "
                        "more drag, and more downforce or lift, than in the open. Make the domain wider or taller."
                        + (f" Over {BLOCKAGE_HIGH:g} %, even a wind tunnel corrects its forces for it." if
                           b > BLOCKAGE_HIGH else ""))
    if room["ahead"] is not None and room["ahead"] < AHEAD:
        warnings.append(f"The inlet is {room['ahead']:.2g} model lengths ahead of the model: the usual least is "
                        f"{AHEAD:g}, so that the air meets it as it would in the open. Move the inlet further ahead.")
    if room["behind"] is not None and room["behind"] < BEHIND:
        warnings.append(f"The outlet is {room['behind']:.2g} model lengths behind the model: the usual least is "
                        f"{BEHIND:g}, so that its wake leaves the domain whole and the outlet doesn't push back on "
                        "it. Move the outlet further back.")
    if room["beside"] is not None and room["beside"] < SIDE:
        warnings.append(f"The nearer side of the domain is {room['beside']:.2g} model lengths from the model: the "
                        f"usual least is {SIDE:g}. Move the sides out.")
    if room["above"] is not None and room["above"] < SIDE:
        warnings.append(f"The top of the domain is {room['above']:.2g} model lengths above the model: the usual "
                        f"least is {SIDE:g}. Raise the top.")
    g = doc["ground"]
    if on_ground and g and g["motion"] == "still":
        warnings.append(f"The ground under the model ({g['patch']}) is still, as in a wind tunnel without a rolling "
                        "road. A car on a road sees the road move with the air: a still ground grows a boundary "
                        "layer under it that the real car never sees, which changes its downforce. Give the ground "
                        "the air's velocity (fixedValue or movingWallVelocity), unless the run is to match a "
                        "fixed-ground tunnel.")
    elif on_ground and g and g["motion"] == "moving" and g["withAir"] is False:
        warnings.append(f"The ground under the model ({g['patch']}) moves at {g['speed']:.3g} m/s, but not with the "
                        f"air ({_norm(air):.3g} m/s along {'-' if fs < 0 else '+'}{AXES[fa]}): a road moves as fast "
                        "as the air, the same way, under a car. Give it the air's velocity.")
    if on_ground and g and g["motion"] == "moving":
        still = [w["patch"] for w in doc["wheels"] if w["motion"] == "still"]
        if still:
            warnings.append(f"The wheels {', '.join(still)} are still on a moving ground: a car's wheels turn with "
                            "the road. Give them a rotatingWallVelocity: about each wheel's axle, at the car's speed "
                            "over its rolling radius.")
    for w in doc["wheels"]:
        if w["withRoad"] is False:
            warnings.append(f"The wheel {w['patch']} turns, but its tread moves at {w['tread']:.3g} m/s where it meets "
                            f"the ground, not with the road ({_norm(air):.3g} m/s, the air's speed, the same way): "
                            "check its omega (the speed over its rolling radius, the height of its axle above the "
                            "ground), its axis's sign and its origin, the middle of its axle.")
    if warnings and doc["template"] in templates.TEMPLATES and _same(_template_box(doc["template"]), box):
        notes.append(f"This is the {templates.TEMPLATES[doc['template']]['label']} template's own domain, sized to "
                     "run quickly on a PC: a model of your own needs one that meets the usual limits.")
    return doc


def _template_box(template):
    import templates
    got = block_box(os.path.join(templates.EXAMPLES, template))
    return got[0] if got else None


def _same(a, b):
    """Whether two boxes are the same, to a millionth of their size."""
    if not a or not b:
        return False
    tol = 1e-6 * max(b[1][k] - b[0][k] for k in range(3))
    return all(abs(a[s][k] - b[s][k]) <= tol for s in (0, 1) for k in range(3))


def _ground(dom, kinds, up, sign, lo, hi, fa, side_axis):
    """The patch on the floor of the domain under the model (one named like a ground first), else a patch named
    ground or road; None where none is."""
    floor_side = 0 if sign > 0 else 1
    under = []
    for n, fs in (dom or {}).get("faces", {}).items():
        for a, side, fb in fs:
            if a == up and side == floor_side:
                over = all(fb[0][k] <= hi[k] and fb[1][k] >= lo[k] for k in (fa, side_axis))
                under.append((not FLOOR_NAMES.search(n), not over, n))
    if under:
        return sorted(under)[0][2]
    named = sorted(n for n in kinds if GROUND_NAMES.search(n))
    return named[0] if named else None


def _is_wheel(name):
    low = name.lower()
    if "wheel" in low or "tyre" in low:
        return True
    words = re.findall(r"[a-z]+", re.sub(r"([a-z])([A-Z])", r"\1 \2", name).lower())
    return any(w in ("tire", "tires", "rim", "rims") for w in words)


def of(name):
    """GET /domain/{case}: (the check of case `name` in the cases folder, None), or (None, (code, message)) naming no
    folders."""
    import md_api, tplan
    if not md_api.SAFE.match(name):
        return None, ("bad-request", "bad case name")
    case = tplan._case(name)
    if not case:
        return None, ("not-found", f"no case {name} in the cases folder")
    return of_case(case, name), None


# ---- the command -----------------------------------------------------------------------------------------------------
FROM = {"checkMesh": "the mesh, by its log.checkMesh", "blockMeshDict": "system/blockMeshDict",
        "blockMesh": "log.blockMesh", "snappyHexMesh": "log.snappyHexMesh"}
MOVES = {"still": "still", "moving": "moving", "slip": "a slip wall", None: "its motion can't be told"}


def _m(x):
    return f"{x:.3g} m" if x is not None else "-"


def _l(x, least):
    return f"{x:.3g} L (at least {least:g})" if x is not None else "-"


def text(doc):
    """The check as plain text, for the command."""
    fl, up = doc["flow"], doc["up"]
    lines = [f"{doc['case']}: is the box big enough?"]
    speed = f" at {fl['speed']:.3g} m/s" if fl["speed"] else ""
    lines.append(f"flow      toward {'-' if fl['sign'] < 0 else '+'}{fl['axis']}{speed} (from {fl['from']})"
                 + (f"; up {'-' if up['sign'] < 0 else '+'}{up['axis']} (from {up['from']})" if up else ""))
    d, m, r = doc["domain"], doc["model"], doc["room"]
    if d:
        lines.append(f"domain    {' x '.join(f'{s:.3g}' for s in d['size'])} m (from {FROM[d['from']]})"
                     + (", a half model's" if doc["half"] else ""))
    if m:
        area = f"; frontal area {m['frontalArea']:.3g} m^2" if m["frontalArea"] is not None else ""
        whence = ", ".join(s["file"] for s in m["surfaces"]) if m["from"] == "surfaces" else \
            "checkMesh's walls: " + ", ".join(m["walls"])
        lines.append(f"model     {_m(m['length'])} long (L), {_m(m['width'])} wide, {_m(m['height'])} high{area} "
                     f"(from {whence})")
    if r:
        lim = doc["limits"]
        lines.append(f"room      ahead {_l(r['ahead'], lim['ahead'])}, behind {_l(r['behind'], lim['behind'])}, "
                     f"beside {_l(r['beside'], lim['beside'])}, above {_l(r['above'], lim['above'])}; "
                     f"clearance {r['clearance'] * 1000:.3g} mm")
    if doc["blockage"] is not None:
        lines.append(f"blockage  {doc['blockage']:.3g} % (under {doc['limits']['blockage']:g})")
    g = doc["ground"]
    if g:
        how = MOVES[g["motion"]]
        if g["motion"] == "moving":
            how += f" at {g['speed']:.3g} m/s, " + ("with the air" if g["withAir"] else "not with the air") \
                if g["speed"] is not None else ""
        lines.append(f"ground    {g['patch']}: {how}")
    for w in doc["wheels"]:
        how = MOVES[w["motion"]] if w["omega"] is None else f"turning at {w['omega']:.4g} rad/s"
        if w["tread"] is not None:
            how += f", its tread at {w['tread']:.3g} m/s on the ground, " + \
                ("with the road" if w["withRoad"] else "not with the road")
        lines.append(f"wheel     {w['patch']}: {how}")
    for n in doc["notes"]:
        lines += ["", n]
    for w in doc["warnings"]:
        lines += ["", "warning: " + w]
    return "\n".join(lines)


def main(argv=None):
    import tplan
    ap = argparse.ArgumentParser(prog=prog.name() + " domain", description=__doc__.split("\n\n")[0])
    ap.add_argument("case", help="a case: its name in the cases folder, or its folder (only read)")
    ap.add_argument("--json", action="store_true", help="the check as JSON, as GET /api/v1/domain/{case} gives it")
    a = ap.parse_args(argv)
    case = a.case if os.path.isdir(a.case) else tplan._case(a.case)
    if not case:
        sys.exit(f"domain: no case {a.case} in the cases folder")
    doc = of_case(os.path.abspath(case), None if os.path.isdir(a.case) else a.case)
    print(json.dumps(doc, indent=1) if a.json else text(doc))


if __name__ == "__main__":
    main(sys.argv[1:])
