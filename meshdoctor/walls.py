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


def asked(names, d, groups=None):
    """{name: the nSurfaceLayers snappyHexMeshDict d asks of patch `name`, or None where it can't be told} for each
    of `names`; groups: {patch: the groups it is in}."""
    alc = get(d, "addLayersControls")
    layers = get(alc, "layers")
    out = dict.fromkeys(names)
    if not isinstance(layers, Dict):
        return out
    for key, spec in layers:
        if not isinstance(spec, Dict):
            continue
        test = _test(key)
        n = _number(get(spec, "nSurfaceLayers"), [d, alc, layers, spec])
        n = int(n) if n is not None and n >= 0 and n == int(n) else None
        for name in names:
            if test(name) or any(test(g) for g in (groups or {}).get(name, ())):
                out[name] = n
    return out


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
    layers it "asked" for and its "state" (PATCH_STATES), "warnings"}."""
    name = name or os.path.basename(os.path.normpath(case))
    sd = os.path.join(case, "system", "snappyHexMeshDict")
    raw = _read(sd)
    d = parse(raw) if raw is not None else Dict()
    doc = {"case": name, "log": None, "updated": None, "state": "no-log", "note": None, "settings": settings(d),
           "percent": None, "patches": [], "warnings": []}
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
    want = asked([r["name"] for r in rows], d, groups(case))
    patches = [dict(r, asked=want[r["name"]], state=state(r, want[r["name"]])) for r in rows]
    weighed = [p for p in patches if p["percent"] is not None and p["faces"]]
    faces = sum(p["faces"] for p in weighed)
    doc.update(state="added", patches=patches, warnings=warnings(patches),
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
    rows = [("patch", "faces", "layers", "asked", "thickness", "% of asked", "")]
    for p in doc["patches"]:
        rows.append((p["name"], f"{p['faces']:,}", _g(p["layers"]) if p["layers"] is not None else "-",
                     str(p["asked"]) if p["asked"] is not None else "?", _mm(p["thickness"]),
                     _g(p["percent"]) if p["percent"] is not None else "-", p["state"]))
    widths = [max(len(r[i]) for r in rows) for i in range(7)]
    lines.append("")
    for r in rows:
        lines.append("  ".join(c.ljust(w) if i in (0, 6) else c.rjust(w)
                               for i, (c, w) in enumerate(zip(r, widths))).rstrip())
    if doc["percent"] is not None:
        lines.append("")
        lines.append(f"over all its walls: {doc['percent']:g} % of the thickness asked for")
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
