# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""How a case is meshed, from its dictionaries, and two cases' settings side by side: a comparison of two designs
wants both meshed the same way, or part of their difference is the mesh's, whatever their cell counts say.

From system/blockMeshDict (or constant/polyMesh's): the domain's box (domain.block_box: its vertices, scaled, a $name
in them looked up) and each block's cells, and with one block their size along each axis.  From
system/snappyHexMeshDict, as snappyHexMesh takes it (walls.parse: a $name looked up, an #include left out): each
refinementSurfaces entry's levels, and each of its regions' by the patch snappyHexMesh makes of it (surface_region);
each refinementRegions entry's mode and levels (not where its box is: a template moves its boxes with its parts);
each features entry's level; nCellsBetweenLevels; the addLayers switch, addLayersControls' thickness settings
(walls.settings) and each entry of its layers dictionary, by its keyword: its nSurfaceLayers and its own thickness
settings.

Two cases are compared by name.  A surface or feature file only one of them has is a part of one design, not a way of
meshing, and is left out; with no surface names in common, their surfaces' levels are compared as a whole (the lowest
to the highest).  A refinement region is only a way of meshing, so one that only one of them has differs ("none" in
the other); so does a layers entry only one of them has for a patch both have (a surface of its snappyHexMeshDict,
one of its regions' patches or a patch of its blockMeshDict, by its plain name).  It only reads the cases.
"""
import os

import domain
import walls

SAME = 1e-6          # two domains' corners, or two background cells' sizes: the same within this share of the box
CUBE = 1e-3          # a background cell this close to a cube is said as one size
SHOWN = 3            # the most settings a warning names, the rest counted


def _g(x):
    return f"{x:.4g}"


def _strip(key):
    return key[1:-1] if len(key) >= 2 and key[0] == key[-1] == '"' else key


def _int(x):
    return int(x) if x is not None and x == int(x) else None


def _close(a, b, tol):
    return abs(a - b) <= tol


# ---- what a case's dictionaries say ---------------------------------------------------------------------------------
def blocks(d):
    """Each block's cells [nx, ny, nz] in blockMeshDict d (walls.parse's), in order; None where they can't be read
    (no blocks, or cells that aren't plain whole numbers)."""
    toks = walls._expand(walls.get(d, "blocks"), [d])
    if not toks or toks[0] != "(":
        return None
    out, i, n = [], 1, len(toks)
    while i < n:
        if toks[i] != "hex":
            i += 1
            continue
        groups, j = [], i + 1
        while j < n and len(groups) < 2 and toks[j] != "hex":
            if toks[j] == "(":
                try:
                    k = toks.index(")", j)
                except ValueError:
                    return None
                groups.append(toks[j + 1:k])
                j = k + 1
            else:
                j += 1                          # a zone's name, between the vertices and the cells
        cells = [walls._finite(t) for t in groups[1]] if len(groups) == 2 else []
        if len(cells) != 3 or any(c is None or c < 1 or _int(c) is None for c in cells):
            return None
        out.append([int(c) for c in cells])
        i = j
    return out or None


def _levels(value, scopes):
    """A refinementSurfaces entry's level (min max) as [min, max], else None."""
    toks = walls._expand(value, scopes) or []
    nums = [walls._finite(t) for t in toks if t not in ("(", ")")]
    if len(nums) != 2 or any(_int(x) is None for x in nums):
        return None
    return [int(nums[0]), int(nums[1])]


def _region_levels(entry, scopes):
    """A refinementRegions entry's levels: [[distance, level]] (distance None for inside or outside), from its level
    or its levels; None where neither can be read."""
    mode = walls._word(walls.get(entry, "mode"), scopes)
    one = walls._number(walls.get(entry, "level"), scopes)
    if one is not None and _int(one) is not None:
        return [[None, int(one)]]
    pairs = domain._groups(walls._expand(walls.get(entry, "levels"), scopes) or [], 2)
    if not pairs or any(_int(lv) is None for _, lv in pairs):
        return None
    if mode in ("inside", "outside"):
        return [[None, int(lv)] for _, lv in pairs[:1]]
    return [[dist, int(lv)] for dist, lv in pairs]


def _features(value):
    """{file: level} of a features list's entries ({ file "name"; level n; } or levels ((d n) ...), the finest)."""
    toks, out, i = value if isinstance(value, list) else [], {}, 0
    while i < len(toks):
        if toks[i] != "{":
            i += 1
            continue
        j = i + 1
        while j < len(toks) and toks[j] != "}":
            j += 1
        body, file, level, k = toks[i + 1:j], None, None, 0
        while k < len(body):
            key, val = body[k], []
            k += 1
            while k < len(body) and body[k] != ";":
                val.append(body[k])
                k += 1
            k += 1
            if key == "file" and len(val) == 1:
                file = _strip(val[0])
            elif key == "level" and len(val) == 1:
                level = _int(walls._finite(val[0]))
            elif key == "levels":
                pairs = domain._groups(val, 2)
                lv = [_int(p[1]) for p in pairs or []]
                level = max(lv) if lv and None not in lv else None
        if file and level is not None:
            out[file] = level
        i = j + 1
    return out


def read(case):
    """How case folder `case` is meshed, from its dictionaries: {"domain": {"lo", "hi"} or None, "blocks": [[nx, ny,
    nz]] or None, "boundary": its blockMeshDict's patches, "snappy": whether it has a snappyHexMeshDict, "surfaces":
    {patch: [min, max]}, "regions": {name:
    {"mode", "levels"}}, "features": {file: level}, "between": nCellsBetweenLevels or None, "layers": {"on": the
    addLayers switch or None, "settings": walls.settings', "patches": {keyword: {"n", and its own thickness
    settings}}}}."""
    box = domain.block_box(case)
    _, bd = domain._block_dict(case)
    out = {"domain": {"lo": list(box[0][0]), "hi": list(box[0][1])} if box else None,
           "blocks": blocks(bd) if bd is not None else None, "boundary": sorted(box[2]) if box else [],
           "snappy": False, "surfaces": {}, "regions": {}, "features": {}, "between": None,
           "layers": {"on": None, "settings": {}, "patches": {}}}
    raw = walls._read(os.path.join(case, "system", "snappyHexMeshDict"))
    if raw is None:
        return out
    d = walls.parse(raw)
    out["snappy"] = True
    cmc = walls.get(d, "castellatedMeshControls")
    sc = [d, cmc]
    surf = walls.get(cmc, "refinementSurfaces")
    for key, entry in surf if isinstance(surf, walls.Dict) else []:
        if not isinstance(entry, walls.Dict):
            continue
        name = _strip(key)
        lv = _levels(walls.get(entry, "level"), sc + [surf, entry])
        if lv:
            out["surfaces"][name] = lv
        regs = walls.get(entry, "regions")
        for rk, rentry in regs if isinstance(regs, walls.Dict) else []:
            rl = _levels(walls.get(rentry, "level"), sc + [surf, entry, regs, rentry]) \
                if isinstance(rentry, walls.Dict) else None
            if rl:
                out["surfaces"][f"{name}_{_strip(rk)}"] = rl
    regions = walls.get(cmc, "refinementRegions")
    for key, entry in regions if isinstance(regions, walls.Dict) else []:
        if not isinstance(entry, walls.Dict):
            continue
        scopes = sc + [regions, entry]
        mode = walls._word(walls.get(entry, "mode"), scopes)
        lv = _region_levels(entry, scopes)
        if mode and lv:
            out["regions"][_strip(key)] = {"mode": mode, "levels": lv}
    out["features"] = _features(walls._expand(walls.get(cmc, "features"), sc) or walls.get(cmc, "features"))
    between = walls._number(walls.get(cmc, "nCellsBetweenLevels"), sc)
    out["between"] = _int(between)
    alc = walls.get(d, "addLayersControls")
    lay = out["layers"]
    lay["on"] = walls._switch(walls.get(d, "addLayers"), [d])
    lay["settings"] = walls.settings(d) or {}
    entries = walls.get(alc, "layers")
    for key, spec in entries if isinstance(entries, walls.Dict) else []:
        if not isinstance(spec, walls.Dict):
            continue
        scopes = [d, alc, entries, spec]
        n = walls._number(walls.get(spec, "nSurfaceLayers"), scopes)
        own = {k: walls._number(walls.get(spec, k), scopes) for k in walls.SETTINGS if k != "relativeSizes"}
        lay["patches"][_strip(key)] = {"n": _int(n) if n is not None and n >= 0 else None,
                                       **{k: v for k, v in own.items() if v is not None}}
    return out


# ---- in words -------------------------------------------------------------------------------------------------------
def domain_words(dom):
    lo, hi = dom["lo"], dom["hi"]
    return f"{' x '.join(_g(h - l) for l, h in zip(lo, hi))} m from ({' '.join(_g(x) for x in lo)})"


def sizes(m):
    """A single block's cells' size along each axis (m), else None."""
    if not m["domain"] or not m["blocks"] or len(m["blocks"]) != 1:
        return None
    lo, hi = m["domain"]["lo"], m["domain"]["hi"]
    return [(h - l) / n for l, h, n in zip(lo, hi, m["blocks"][0])]


def cells_words(m):
    bl = m["blocks"]
    if len(bl) != 1:
        return f"{len(bl)} blocks, {sum(a * b * c for a, b, c in bl):,} cells"
    head = " x ".join(str(n) for n in bl[0])
    s = sizes(m)
    if not s:
        return head
    cube = all(_close(x, s[0], CUBE * s[0]) for x in s)
    return f"{head}, each {_g(s[0]) if cube else ' x '.join(_g(x) for x in s)} m"


def level_words(lv):
    return f"level {lv[0]}" if lv[0] == lv[1] else f"levels {lv[0]} to {lv[1]}"


def region_words(r):
    lv = r["levels"]
    if all(dist is None for dist, _ in lv):
        return f"level {lv[0][1]} {r['mode']}"
    return "levels " + ", ".join(f"{level} within {_g(dist)} m" for dist, level in lv)


THICK = {"finalLayerThickness": "final thickness", "firstLayerThickness": "first thickness",
         "thickness": "overall thickness", "minThickness": "least thickness", "expansionRatio": "expansion ratio"}


def setting_words(key, value, relative):
    if key == "relativeSizes":
        return "relative to the cells" if value else "in m"
    if key == "expansionRatio":
        return _g(value)
    return f"{_g(value)} of the cell" if relative else f"{_g(value * 1000)} mm"


def layer_words(spec, relative):
    n = spec.get("n")
    head = "layers" if n is None else f"{n} layer{'' if n == 1 else 's'}"
    own = [f"{THICK[k]} {setting_words(k, spec[k], relative)}" for k in THICK if k in spec]
    return ", ".join([head] + own)


# ---- two cases side by side ------------------------------------------------------------------------------------------
def _named(a, b):
    """The names both {name: ...} have, in a's order."""
    return [k for k in a if k in b]


def _either(a, b):
    """The names either {name: ...} has, a's in its order and then b's others."""
    return list(a) + [k for k in b if k not in a]


def _who(names):
    return " and ".join(names), len(names) == 1


def patches(m):
    """The patches a case's dictionaries name (read()'s): its surfaces', their regions' and its blockMeshDict's."""
    return set(m["surfaces"]) | set(m["boundary"])


def compare(case_a, case_b, name_a, name_b):
    """How case folders case_a and case_b are meshed, side by side: {"differ": [{"kind", "what", "a", "b"}] in the
    order of the dictionaries, "same": what was read in both and found the same, in words, "notes": what couldn't be
    compared and why}."""
    ma, mb = read(case_a), read(case_b)
    differ, same, notes = [], [], []

    def row(kind, what, a, b):
        differ.append({"kind": kind, "what": what, "a": a, "b": b})

    # the domain and its background cells
    if ma["domain"] and mb["domain"]:
        da, db = ma["domain"], mb["domain"]
        tol = SAME * max(h - l for l, h in zip(da["lo"], da["hi"]))
        if all(_close(x, y, tol) for k in ("lo", "hi") for x, y in zip(da[k], db[k])):
            same.append("the domain")
        else:
            row("domain", "Domain", domain_words(da), domain_words(db))
    if ma["blocks"] and mb["blocks"]:
        sa, sb = sizes(ma), sizes(mb)       # one block each: the cells' size, which a larger domain keeps with more
        if (all(_close(x, y, SAME * max(x, y)) for x, y in zip(sa, sb)) if sa and sb else ma["blocks"] == mb["blocks"]):
            same.append("the background cells")
        else:
            row("cells", "Background cells", cells_words(ma), cells_words(mb))
    missing = [w for w, k in (("domains", "domain"), ("background cells", "blocks")) if not (ma[k] and mb[k])]
    if missing:
        who, one = _who([n for n, m in ((name_a, ma), (name_b, mb)) if not (m["domain"] and m["blocks"])])
        notes.append(f"Their {' and '.join(missing)} aren't compared: {who} {'has' if one else 'have'} no "
                     "system/blockMeshDict read here (one with plain numbers for its vertices and its blocks' cells).")

    # what snappyHexMesh is asked to refine and grow
    lacking = [n for n, m in ((name_a, ma), (name_b, mb)) if not m["snappy"]]
    if lacking:
        who, one = _who(lacking)
        notes.append(f"Their refinement and layers aren't compared: {who} {'has' if one else 'have'} no "
                     "system/snappyHexMeshDict.")
        return {"differ": differ, "same": same, "notes": notes}
    shared = _named(ma["surfaces"], mb["surfaces"])
    if shared:
        rows = [(n, ma["surfaces"][n], mb["surfaces"][n]) for n in shared if ma["surfaces"][n] != mb["surfaces"][n]]
        for n, a, b in rows:
            row("surface", f"Refinement of {n}", level_words(a), level_words(b))
        if not rows:
            same.append("the surfaces' levels")
    elif ma["surfaces"] and mb["surfaces"]:
        whole = [[min(v[0] for v in m["surfaces"].values()), max(v[1] for v in m["surfaces"].values())]
                 for m in (ma, mb)]
        if whole[0] != whole[1]:
            row("surface", "Refinement of the surfaces", level_words(whole[0]), level_words(whole[1]))
        else:
            same.append("the surfaces' levels")
    names = _either(ma["regions"], mb["regions"])        # a box is only a way of meshing: one in one of them differs
    rows = [(n, ma["regions"].get(n), mb["regions"].get(n)) for n in names
            if ma["regions"].get(n) != mb["regions"].get(n)]
    for n, a, b in rows:
        row("region", f"Refinement region {n}", region_words(a) if a else "none", region_words(b) if b else "none")
    if names and not rows:
        same.append("the refinement regions' levels")
    shared = _named(ma["features"], mb["features"])
    rows = [(n, ma["features"][n], mb["features"][n]) for n in shared if ma["features"][n] != mb["features"][n]]
    for n, a, b in rows:
        row("feature", f"Feature edges of {n}", f"level {a}", f"level {b}")
    if shared and not rows:
        same.append("the feature edges' levels")
    if ma["between"] is not None and mb["between"] is not None:
        if ma["between"] != mb["between"]:
            row("between", "Cells between levels", str(ma["between"]), str(mb["between"]))
        else:
            same.append("the cells between levels")

    # the layers
    la, lb = ma["layers"], mb["layers"]
    if la["on"] is not None and lb["on"] is not None and la["on"] != lb["on"]:
        row("layers", "Layers", "on" if la["on"] else "off", "on" if lb["on"] else "off")
    elif la["on"] is False and lb["on"] is False:
        same.append("the layers (off in both)")
    else:
        before = len(differ)
        ra, rb = (bool(s["settings"].get("relativeSizes")) for s in (la, lb))
        for k in walls.SETTINGS:
            va, vb = la["settings"].get(k), lb["settings"].get(k)
            if va != vb and not (k == "relativeSizes" and bool(va) == bool(vb)):
                what = "Layers' sizes" if k == "relativeSizes" else f"Layers' {THICK[k]}"
                row("layers", what, "not set" if va is None else setting_words(k, va, ra),
                    "not set" if vb is None else setting_words(k, vb, rb))
        both = patches(ma) & patches(mb)
        names = [n for n in _either(la["patches"], lb["patches"])
                 if (n in la["patches"] and n in lb["patches"]) or n in both]
        for n in names:
            a, b = la["patches"].get(n), lb["patches"].get(n)
            if a != b or (ra != rb and a and len(a) > 1):
                row("layers", f"Layers on {n}", layer_words(a, ra) if a else "none",
                    layer_words(b, rb) if b else "none")
        if len(differ) == before:
            same.append("the layers")
    return {"differ": differ, "same": same, "notes": notes}


def named(rows):
    """What differs, in words for a sentence (each row's what, its first letter small unless a name's), the first
    SHOWN and how many more."""
    words = [r["what"][0].lower() + r["what"][1:] for r in rows[:SHOWN]]
    more = len(rows) - SHOWN
    if more > 0:
        words.append(f"{more} more setting{'' if more == 1 else 's'}")
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]
