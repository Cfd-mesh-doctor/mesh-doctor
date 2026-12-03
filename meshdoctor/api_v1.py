# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 The Mesh Doctor authors
"""Mesh Doctor HTTP API, version 1 (docs/architecture.md, "API v1").

A table of routes that knows nothing about the HTTP server:

    status, document, headers = handle(method, path, query, body, content_type)

server.py runs the security checks first (host, origin, launch token) and then
hands every /api/v1 request here, so another server (or a test) can use the
same table.  Every answer is JSON but a picture's (a Raw: a file's bytes and their
media type) and a study's table for a lap simulation (text/csv).  Errors always look like

    {"error": {"code": "busy", "message": "another OpenFOAM job is running; ..."}}

with the HTTP status from STATUS.  The OpenAPI description is built from the
same table (GET /api/v1/openapi.json), so it cannot drift from the code.
"""
import json, math, os, re, threading, time

import balance
import domain
import jobs
import md_api
import parts
import pictures
import ramguard
import schema
import solve
import study
import templates
import tplan
import validate
import version
import walls
import yplus

API_VERSION = "1.37"
PREFIX = "/api/v1"
WRITES_MAX = solve.transient.MAX_WRITES   # the most times a stretch of a transient run writes
MAX_BODY = 64 * 1024

# error code -> HTTP status.  md_api refusals carry one of these codes.
STATUS = {
    "bad-request": 400, "forbidden": 403, "not-found": 404, "method-not-allowed": 405,
    "exists": 409, "finished": 409, "busy": 409, "not-ready": 409, "not-enough-memory": 409, "not-enough-disk": 409,
    "schema-version": 409,
    "too-large": 413, "unsupported-media-type": 415, "unsupported": 422,
    "internal": 500, "unavailable": 503,
}
NAME = {"type": "string", "pattern": md_api.SAFE.pattern,
        "description": "plain folder name: letters, digits, _ . - (no leading dot), at most 80 characters"}
# a template's settings, each a number by its name (GET /templates says which ones a template has, and their ranges)
SETTINGS = {"type": "object", "additionalProperties": {"type": "number"}}

# Routes that need the live monitor in server.py, which registers them with provide().
_live = {}


class ApiError(Exception):
    def __init__(self, code, message, headers=None):
        super().__init__(message)
        self.code, self.message, self.headers = code, message, headers or {}


class Raw:
    """An answer that isn't JSON: a file's bytes and their media type (a picture: GET /pictures/.../{file})."""
    def __init__(self, data, ctype):
        self.data, self.ctype = data, ctype


def error_doc(code, message):
    return {"error": {"code": code, "message": message}}


def provide(**funcs):
    """server.py hands over its live-monitor functions: abtest_live(label), live()."""
    _live.update(funcs)


# --------------------------------------------------------------------------
# the route table

class Route:
    def __init__(self, method, template, func, summary, query, ok, status, body, params=None, ctype="application/json"):
        self.method, self.template, self.func, self.summary = method, template, func, summary
        self.query, self.ok, self.status, self.body = query, ok, status, body
        self.params, self.ctype = params or {}, ctype       # path parameters' own schemas; the answer's media type
        self.names = re.findall(r"{(\w+)}", template)
        parts = re.split(r"({\w+})", template)
        self.rx = re.compile("^" + "".join(f"(?P<{x[1:-1]}>[^/]+)" if x.startswith("{") else re.escape(x)
                                           for x in parts) + "$")
        self.op = func.__name__.strip("_")


ROUTES = []


def route(method, template, summary, query=None, ok=None, status=200, body=None, params=None,
          ctype="application/json"):
    """Register a handler f(path_args, query_args, body) -> document (a Raw, for a ctype that isn't JSON).  `params`:
    a path parameter's schema, where its name alone doesn't say it."""
    def deco(f):
        ROUTES.append(Route(method, template, f, summary, query or {}, ok, status, body, params, ctype))
        return f
    return deco


def _items(of):
    return {"type": "object", "required": ["items"], "properties": {"items": {"type": "array", "items": of}}}


def _ref(kind):
    """A response that is one of the versioned result documents (served under /schemas)."""
    return {"$ref": f"schemas/{kind}"}


def _name(v):
    if not md_api.SAFE.match(v):
        raise ApiError("bad-request", "bad name: " + NAME["description"])
    return v


def _found(doc, what):
    if doc is None:
        raise ApiError("not-found", f"no {what}")
    err = doc.get("error") if isinstance(doc, dict) else None
    if isinstance(err, dict) and err.get("code") == "schema-version":
        raise ApiError("schema-version", err.get("message", "newer file version"))
    return doc


@route("GET", "/", "This API: its version, the result-file versions, the OpenAPI document",
       ok={"type": "object", "required": ["apiVersion", "schemas"], "properties": {
           "apiVersion": {"type": "string", "description": "major.minor of this API"},
           "version": {"type": "string", "description": "the Mesh Doctor release"},
           "schemas": {"type": "object", "additionalProperties": {"type": "string"},
                       "description": "result-document kind: its schema version"},
           "openapi": {"type": "string"},
           "jobKinds": {"type": "array", "items": {"type": "string"}}}})
def info(p, q, b):
    return {"apiVersion": API_VERSION, "version": version.VERSION, "schemas": dict(schema.VERSIONS),
            "openapi": PREFIX + "/openapi.json", "jobKinds": sorted(JOBS)}


@route("GET", "/openapi.json", "This API described in OpenAPI 3.1", ok={"type": "object"})
def openapi_json(p, q, b):
    return openapi()


@route("GET", "/schemas/{kind}", "JSON Schema of a versioned result document (repair, abtest, judge, map)",
       ok={"type": "object"})
def result_schema(p, q, b):
    if p["kind"] not in schema.VERSIONS:
        raise ApiError("not-found", "no schema " + p["kind"][:40])
    return schema.schema(p["kind"])


_COORD = {"type": "number", "minimum": -balance.LIMIT, "maximum": balance.LIMIT}
AXLES = {
    "type": "object", "required": ["front", "wheelbase", "ground"], "additionalProperties": False,
    "description": "a case's axles, in metres in its own axes: what its aero balance is about",
    "properties": {
        "front": dict(_COORD, description="the front axle's coordinate along the flow axis, where its tyres touch the "
                                          "ground"),
        "wheelbase": {"type": "number", "exclusiveMinimum": 0, "maximum": balance.WHEELBASE_MAX,
                      "description": "the distance between the axles: the rear axle is this far downstream"},
        "ground": dict(_COORD, description="the ground's coordinate along the up axis")}}
AXLES_BODY = dict(AXLES, required=["front", "wheelbase"], properties=dict(
    AXLES["properties"], ground=dict(_COORD, default=0, description="the ground's coordinate along the up axis "
                                                                    "(default 0)")))


@route("GET", "/cases", "Source cases this worker may read (never changed: a new case from a template goes in a "
       "new folder, listed once its mesh is made), with their sizes and which ones Mesh Doctor made",
       ok={"type": "object", "required": ["items", "cells"], "properties": {
           "items": {"type": "array", "items": {"type": "string"}},
           "cells": {"type": "object", "additionalProperties": {"type": ["integer", "null"]},
                     "description": "each case's cell count, from its mesh's owner header (summed over processors "
                                    "for a decomposed case); null when the header doesn't say (API 1.2)"},
           "made": {"type": "object", "additionalProperties": {
                        "type": "object", "additionalProperties": False, "properties": {
                            "template": {"type": "string", "description": "the template a case job made it from"},
                            "settings": dict(SETTINGS, description="with a template that has settings: the ones it "
                                                                   "was made with, each one (API 1.27)"),
                            "copyOf": {"type": "string",
                                       "description": "the case you made that a solve job copied it from, to solve"},
                            "transientOf": {"type": "string",
                                            "description": "the steady run a solve job made it a transient run of"}}},
                    "description": "the cases Mesh Doctor made, each with what from: a template, or a case you made "
                                   "(a copy of it, to solve); the cases a solve job takes (API 1.6)"},
           "results": {"type": "object", "additionalProperties": {"type": ["string", "null"]},
                       "description": "each case's latest written time with its face flux (phi), the result a "
                                      "transient plan starts from (a tplan job); null before one (API 1.8)"},
           "axles": {"type": "object", "additionalProperties": AXLES,
                     "description": "each case's axles, where they are set (POST /cases/{case}/axles): its results "
                                    "then give its aero balance (API 1.28)"}}})
def cases(p, q, b):
    names = md_api.sources()
    root = md_api.run_dir()
    made = {n: m for n, m in ((n, md_api.made(os.path.join(root, n))) for n in names) if m is not None}
    return {"items": names, "cells": {n: ramguard.mesh_cells(os.path.join(root, n)) for n in names}, "made": made,
            "results": {n: _result(os.path.join(root, n)) for n in names}, "axles": balance.listing(names)}


@route("POST", "/cases/{case}/axles", "Set a case's axles: where its front axle is along the flow axis (where its "
       "tyres touch the ground), its wheelbase and where its ground is, in metres in its own axes, so its results give "
       "its aero balance (the front and rear axles' shares of its vertical force, the share on the front axle and its "
       "centre of pressure, from the moments its forces function objects write) and a whole model's yaw and roll "
       "moments. They are kept in the workspace, never in the case, and replace any set before. Needs the token or "
       "pairing key (API 1.28)",
       body=AXLES_BODY,
       ok={"type": "object", "required": ["case", "front", "wheelbase", "ground"], "additionalProperties": False,
           "properties": {"case": NAME, **AXLES["properties"]}})
def set_axles(p, q, b):
    return _answer(balance.put(_name(p["case"]), b))


@route("POST", "/cases/{case}/axles/delete", "Clear a case's axles: its results then give no balance. Needs the token "
       "or pairing key (API 1.28)",
       ok={"type": "object", "required": ["case", "deleted"], "properties": {
           "case": NAME, "deleted": {"type": "boolean", "description": "whether it had axles set"}}})
def clear_axles(p, q, b):
    return _answer(balance.clear(_name(p["case"])))


def _result(case):
    """The case's latest written time with its face flux (tplan.latest_time), or None; None too when it can't be
    read, as a case removed while it was listed."""
    try:
        return tplan.latest_time(case)[0]
    except (OSError, ValueError):
        return None


@route("GET", "/repairs", "Repair runs in the workspace, with their status and verdict",
       ok=_items({"type": "object", "required": ["name", "status"], "properties": {
           "name": {"type": "string"},
           "status": {"type": "object", "description": "the repair's own status.json (step, state); {} if none"},
           "source": {"type": ["string", "null"],
                      "description": "the source case's folder on the worker (finished runs)"},
           "profile": {"type": ["string", "null"]},
           "verdict": {"type": ["object", "null"], "required": ["improved", "regressions", "unchanged"],
                       "description": "checkMesh numbers that got better, worse, or stayed the same (finished runs)",
                       "properties": {k: {"type": "array", "items": {"type": "string"}}
                                      for k in ("improved", "regressions", "unchanged")}},
           "finished": {"type": ["string", "null"], "description": "the worker's local time, yyyy-mm-dd hh:mm:ss"},
           "nCells": {"type": ["integer", "null"]}}}))
def repairs(p, q, b):
    return {"items": md_api.results()}


@route("GET", "/repairs/{name}", "Result of a finished repair (meshDoctor/result.json)", ok=_ref("repair"))
def repair(p, q, b):
    return _found(md_api.result(_name(p["name"])), "finished result for repair " + p["name"])


# One defect cluster's shapes for a 3D view, as repair.cluster writes them (meshDoctor/clusters_<tag>/<id>.json).
_POLYGON = {"type": "array", "items": {"type": "number"},
            "description": "the polygon's corners in order, x y z after x y z, in metres"}
CLUSTER = {
    "type": "object", "required": ["cells", "ctx"],
    "properties": {
        "cells": {"type": "array", "description": "every face of the cells beside the cluster's failing faces "
                                                  "(at most 6000)",
                  "items": {"type": "object", "required": ["cell", "face", "bad", "hot", "xyz"], "properties": {
                      "cell": {"type": "integer", "description": "the cell, numbered in its processor's mesh when "
                                                                 "the case is decomposed"},
                      "face": {"type": "integer", "description": "the face, numbered like the cell"},
                      "bad": {"type": "number", "description": "the face's badness: its worst measure divided by "
                                                               "that measure's target, so above 1 fails the target"},
                      "hot": {"type": "boolean", "description": "one of this cluster's failing faces"},
                      "xyz": _POLYGON}}},
        "ctx": {"type": "array", "description": "boundary faces near the cluster (any patch but processor "
                                                "boundaries), to show where it is (at most 8000)",
                "items": {"type": "object", "required": ["patch", "xyz"], "properties": {
                    "patch": {"type": "string", "description": "the patch the face is on"},
                    "xyz": _POLYGON}}}}}


@route("GET", "/repairs/{name}/clusters/{id}", "Geometry of one defect cluster, before or after the repair",
       query={"tag": {"schema": {"enum": ["before", "after", "report"], "default": "before"},
                      "description": "which cluster list: before or after the repair, or the report"}},
       ok=CLUSTER)
def repair_cluster(p, q, b):
    if not re.fullmatch(r"[0-9]{1,9}", p["id"]):
        raise ApiError("bad-request", "cluster id must be a number")
    return _found(md_api.cluster(_name(p["name"]), q["tag"], p["id"]), f"cluster {p['id']} ({q['tag']})")


@route("GET", "/repairs/{name}/log", "The repair sweeps from the repair log",
       ok={"type": "object", "required": ["text"], "properties": {"text": {"type": "string"}}})
def repair_log(p, q, b):
    if not os.path.isdir(os.path.join(md_api.md_dir(), _name(p["name"]), "meshDoctor")):
        raise ApiError("not-found", "no repair run " + p["name"])
    return {"text": md_api.log_tail(p["name"])}


@route("GET", "/repairs/{name}/report",
       "Portable report: the repair, its map and its A/B test in one file, worker paths replaced (open it in /report)",
       query={"ab": {"schema": NAME, "description": "A/B test label to include (default: the run's own, if any)"}},
       ok=_ref("report"))
def repair_report(p, q, b):
    import report
    try:
        return report.build(_name(p["name"]), q.get("ab"))
    except FileNotFoundError as e:
        raise ApiError("not-found", str(e))
    except schema.SchemaError as e:
        raise ApiError("schema-version", getattr(e, "why", "newer file version"))


_TEXT = {"type": ["string", "null"]}
AB_BRIEF = {"type": "object", "required": ["step", "updated", "finished", "ratios", "verdict"], "properties": {
    "step": dict(_TEXT, description="its last step (ab_status.json): copying base, solving base, copying fixed, "
                                    "solving fixed, hotspots base or fixed, extending fixed <from> -> <to>, or done "
                                    "(done, but the SOURCE CASE CHANGED during the run: the case changed meanwhile); "
                                    "null when it has none"),
    "updated": dict(_TEXT, description="when that step began: the worker's local time, yyyy-mm-dd hh:mm:ss"),
    "finished": dict(_TEXT, description="when both runs had ended (ab_result.json): the worker's local time"),
    "ratios": {"type": "object", "additionalProperties": {"type": "number"},
               "description": "each field's median initial residual over the test's window, repaired ÷ original "
                              "mesh: below 1 the repaired mesh converges further (empty until both runs have ended)"},
    "verdict": dict(_TEXT, description="the judge's verdict on the repaired-mesh run, saved when `ab extend` "
                                       "continued the test; null otherwise (GET /abtests/{name}/judge judges any run)")}}


@route("GET", "/abtests", "A/B solver tests in the workspace, with each one's last step and outcome",
       ok={"type": "object", "required": ["items", "tests"], "properties": {
           "items": {"type": "array", "items": {"type": "string"}},
           "tests": {"type": "object", "additionalProperties": AB_BRIEF,
                     "description": "each test in items: its last step and, once both runs have ended, its outcome "
                                    "(API 1.3)"}}})
def abtests(p, q, b):
    names = md_api.ab_list()
    return {"items": names, "tests": {n: md_api.ab_brief(n) for n in names}}


_NUMBER = {"type": ["number", "null"]}
RESIDUALS = {"type": ["object", "null"], "required": ["cols", "rows"],
             "description": "a run's initial residuals: from its residuals function object, else from its solver "
                            "logs, thinned evenly to at most 400 rows and the last; null before the run has any",
             "properties": {
                 "cols": {"type": "array", "items": {"type": "string"}, "description": "Time, then each field"},
                 "rows": {"type": "array", "items": {"type": "array", "items": _NUMBER},
                          "description": "one row per iteration, in the order of cols (null: not solved then)"}}}
_MODE = {"type": "object", "required": ["from", "to", "summary", "nearDefects", "top"], "properties": {
    "from": {"type": ["string", "number", "null"], "description": "the earlier written time"},
    "to": {"type": ["string", "number", "null"], "description": "the later written time"},
    "summary": {"type": "object", "description": "the map's own numbers (foamResidualHotspots' summary)"},
    "nearDefects": dict(_NUMBER, description="the share of the change that lies near the mesh's defects, 0 to 1"),
    "top": {"type": "array", "description": "where the solution moves most, largest share first (at most 8)",
            "items": {"type": "object", "required": ["share", "nCells", "centroid"], "properties": {
                "share": {"type": "number", "description": "this group's share of the change, 0 to 1"},
                "nCells": {"type": "number", "description": "cells in the group"},
                "centroid": {"type": "array", "items": {"type": "number"}, "description": "x y z, in metres"},
                "h": dict(_NUMBER, description="the cells' typical size there, in metres"),
                "maxNonOrtho": dict(_NUMBER, description="the worst non-orthogonality there, in degrees")}}}}}
ABTEST = {"type": "object", "required": ["status", "result", "live", "modes"], "properties": {
    "status": {"type": ["object", "null"], "description": "the test's own ab_status.json: its last step and when "
               "that began, the worker's local time (see the steps in GET /abtests); null when it has none",
               "properties": {"step": {"type": "string"}, "time": {"type": "string"}}},
    "result": {"anyOf": [_ref("abtest"), {"type": "null"}],
               "description": "ab_result.json without the runs' residual histories (live has them). It is written "
                              "as each run ends, so while the repaired-mesh run solves it holds the original-mesh "
                              "run alone; null before that"},
    "live": {"type": "object", "required": ["base", "fixed"],
             "description": "each run's residuals as they are now: the original mesh (base) and the repaired one "
                            "(fixed), its continuations included",
             "properties": {"base": RESIDUALS, "fixed": RESIDUALS}},
    "modes": {"type": "array", "items": _MODE,
              "description": "slow-oscillation maps (abtest.py mode): where the repaired-mesh run's solution moves "
                             "between two written times a few hundred iterations apart"}}}


@route("GET", "/abtests/{name}", "An A/B test: its step, result (abtest schema), each run's residuals as they are "
       "now, and oscillation maps", ok=ABTEST)
def abtest(p, q, b):
    d = md_api.ab(_name(p["name"]))
    if not d or not d.pop("exists", False):
        raise ApiError("not-found", "no A/B test " + p["name"])
    if isinstance(d.get("result"), dict):
        _found(d["result"], "")
    return d


_STAGE = {"type": "object", "required": ["name", "from", "to"], "properties": {
    "name": {"type": "string", "description": "the settings of this stretch: the A/B run, or a continuation"},
    "from": {"type": "number"}, "to": {"type": "number"}}}
_TABLE = {"type": "object", "properties": RESIDUALS["properties"],
          "description": "initial residuals ({cols, rows} as in GET /abtests/{name}); {} before the run has any"}
LIVE = {"type": "object", "required": ["label", "status", "stages", "current", "solver", "residuals",
                                       "baseResiduals", "judge", "now"], "properties": {
    "label": {"type": "string", "description": "the A/B test"},
    "status": {"type": "object", "description": "its ab_status.json, as in GET /abtests/{name}; {} when it has none"},
    "stages": {"type": "array", "items": _STAGE,
               "description": "the repaired-mesh run's stretches: the A/B run, then each continuation"},
    "current": dict(_STAGE, description="the stretch the run is in now"),
    "solver": {"type": "object", "required": ["state", "end"],
               "description": "the repaired-mesh run's newest solver log", "properties": {
                   "state": {"enum": ["pending", "running", "done", "error", "stopped"],
                             "description": "pending: no log yet; stopped: running, but its log has not changed for "
                                            "5 minutes"},
                   "iteration": {"type": "number", "description": "the last iteration in the log"},
                   "end": {"type": "number", "description": "the iteration it runs to (endTime)"},
                   "wall_per_it": {"type": "number",
                                   "description": "seconds per iteration: the median of the last 40, or their mean "
                                                  "when the log's whole-second clock makes that 0; left out until it "
                                                  "can tell"},
                   "eta": {"type": "number", "description": "seconds left at that pace (while running; a "
                                                           "transient run's: its time steps left at its latest "
                                                           "time step)"},
                   "deltaT": {"type": "number", "description": "a transient run's latest time step in s, from its "
                                                              "log (API 1.6)"},
                   "clock": {"type": "number"}, "log": {"type": "string"},
                   "error": {"type": "string", "description": "the log's FOAM FATAL message (state error)"},
                   "idle_s": {"type": "number", "description": "seconds since the log changed (state stopped)"}}},
    "residuals": dict(_TABLE, description="the repaired-mesh run's residuals, at most 1500 rows; {} before it has any"),
    "baseResiduals": dict(_TABLE, description="the original-mesh run's residuals, at most 400 rows; {} if none"),
    "forces": {"type": "object", "description": "each force group's [iteration, drag, vertical] rows"},
    "forceInfo": {"type": "object", "description": "how to read them: total, groups, vertical, flow, up, source"},
    "judge": {"type": "object", "required": ["window"],
              "description": "the live judge, on the stretch the run is in (the same limits as abtest.judge)",
              "properties": {
                  "window": {"type": "integer", "description": "iterations judged"},
                  "verdict": {"type": "string", "description": "collecting: ... until the stretch has 40 iterations"},
                  "level": {"enum": ["ok", "warn", "err"]},
                  "average": {"type": "object", "description": "averaged forces with their uncertainty (batch means)"},
                  "avgFrom": {"type": "number"}}},
    "savedJudge": {"type": ["object", "null"], "description": "the verdict `ab extend` saved (fixedJudge)"},
    "settings": {"type": "object"}, "proc": {"type": "object"},
    "source": dict(_TEXT, description="the source case"), "variant": dict(_TEXT, description="second-run settings"),
    "labels": {"type": "array", "items": {"type": "string"}, "description": "every A/B test, as GET /abtests"},
    "now": {"type": "number", "description": "the worker's clock, seconds since 1970"}}}


@route("GET", "/abtests/{name}/live", "The steady-run page data: stages, residuals, forces, live judge", ok=LIVE)
def abtest_live(p, q, b):
    if not os.path.isdir(os.path.join(md_api.md_dir(), _name(p["name"]) + "_ab")):
        raise ApiError("not-found", "no A/B test " + p["name"])
    if "abtest_live" not in _live:
        raise ApiError("unavailable", "the live monitor is not running in this server")
    return _live["abtest_live"](p["name"])


@route("GET", "/live/abtest", "The A/B test running now, or else the one updated last: the same steady-run page "
       "data as /abtests/{name}/live, with its name in `label`", ok=LIVE)
def live_abtest(p, q, b):
    if "abtest_live" not in _live:
        raise ApiError("unavailable", "the live monitor is not running in this server")
    d = _live["abtest_live"]("")              # an empty name: the server picks the active test
    if not isinstance(d, dict) or "label" not in d:
        raise ApiError("not-found", "no A/B test in the workspace yet")
    return d


@route("GET", "/abtests/{name}/judge", "Is one side of an A/B test converged?  The judge on its original-mesh "
       "(base) or repaired-mesh (fixed) run; with `to`, as the run was at that iteration, so both sides can be "
       "judged over the same iterations",
       query={"side": {"schema": {"enum": ["base", "fixed"]}, "required": True,
                       "description": "base: the original mesh; fixed: the repaired mesh"},
              "window": {"schema": {"type": "integer", "minimum": 10, "maximum": 100000},
                         "description": "iterations to judge (default: half the run, 10 to 200)"},
              "to": {"schema": {"type": "number", "minimum": 0},
                     "description": "judge the run as it was at this iteration (default: all of it)"},
              "avgFrom": {"schema": {"type": "number", "minimum": 0},
                          "description": "average forces from this iteration on (default: the last 2 windows)"}},
       ok=_ref("judge"))
def abtest_judge(p, q, b):
    import abtest as ab, caseinfo, compare  # only reads the logs and force files
    side = q["side"]
    case = compare.ab_run(_name(p["name"]), side)      # a test made with --base-from: the run it reused
    if not case:
        raise ApiError("not-found", f"no {side} run in A/B test {p['name']}")
    # log.foamRun_hot is the one-iteration hotspot run made after the test, not part of it
    logs = [f for f in caseinfo.solver_logs(case) if not f.endswith("_hot")] or None
    out = ab.judge(case, q.get("window"), avg_from=q.get("avgFrom"), to=q.get("to"), logs=logs)
    out["run"] = os.path.relpath(case, md_api.md_dir()).replace(os.sep, "/")
    return out


_live_judged = {}                           # (case, window, avgFrom, logs' size and time) -> verdict


@route("GET", "/live/judge", "Is the live (transient) run converged?  The transient judge on the live case's "
       "transient log (log.ddes*, else log.foamRun*): force means, per-time-step convergence, Courant number",
       query={"window": {"schema": {"type": "integer", "minimum": 10, "maximum": 100000},
                         "description": "time steps to judge (default: half the run, 10 to 200)"},
              "avgFrom": {"schema": {"type": "number", "minimum": 0},
                          "description": "average forces from this flow time on, in s (default: the last 2 windows)"}},
       ok=_ref("judge"))
def live_judge(p, q, b):
    if "live_case" not in _live:
        raise ApiError("unavailable", "the live monitor is not running in this server")
    case = _live["live_case"]() or ""
    if not os.path.isfile(os.path.join(case, "system", "controlDict")):
        raise ApiError("not-found", "this server watches no live case")
    import abtest as ab, caseinfo           # only reads the logs and force files
    logs = caseinfo.solver_logs(case, ("log.ddes*",)) or caseinfo.solver_logs(case)
    try:
        key = (case, q.get("window"), q.get("avgFrom"),
               tuple((f, os.path.getsize(f), os.path.getmtime(f)) for f in logs))
    except OSError:
        key = None                              # a log went away meanwhile: judge without the cache
    if not logs:
        raise ApiError("not-found", "the live case has no solver log yet")
    if key is None or key not in _live_judged:
        out = ab.judge(case, q.get("window"), avg_from=q.get("avgFrom"), logs=logs)
        if key is None:
            return out
        if len(_live_judged) >= 8:            # the log grows every step: keep only recent answers
            _live_judged.clear()
        _live_judged[key] = out
    return _live_judged[key]


@route("GET", "/maps", "Repair runs that have a repair map", ok=_items({"type": "string"}))
def maps(p, q, b):
    return {"items": md_api.map_list()}


@route("GET", "/maps/{name}", "Repair map: where the mesh was repaired, over where the flow does not settle",
       ok=_ref("map"))
def repair_map(p, q, b):
    return _found(md_api.mapdata(_name(p["name"])), "map for " + p["name"])


@route("GET", "/judge", "Is this source case converged?  Steady or transient verdict from its logs and forces",
       query={"case": {"schema": NAME, "required": True,
                       "description": "a case in the cases folder: a source case (GET /cases), or a folder "
                                      "with just system/ and the solver logs"},
              "window": {"schema": {"anyOf": [{"type": "integer", "minimum": 10, "maximum": 100000},
                                              {"enum": ["auto"]}], "default": 200},
                         "description": "iterations (steady) or time steps (transient) to judge, or auto: half the "
                                        "run's, 10 to 200, as meshdoctor judge <case> auto and a transient run's page "
                                        "judge it (API 1.11)"},
              "avgFrom": {"schema": {"type": "number", "minimum": 0},
                          "description": "average forces from this time on (default: the window)"},
              "log": {"schema": {"type": "string", "pattern": r"^log\.[A-Za-z0-9_.*-]{1,60}$"},
                      "description": "solver log file name or pattern in the case folder, such as log.pimple "
                                     "(default log.foamRun*)"}},
       ok=_ref("judge"))
def judge(p, q, b):
    case = os.path.join(md_api.run_dir(), q["case"])
    ws = md_api.md_dir().rstrip("/")
    if not os.path.isfile(os.path.join(case, "system", "controlDict")) or \
            (ws + "/").startswith(case.rstrip("/") + "/"):
        raise ApiError("not-found", "no case " + q["case"] + " in the cases folder")
    import abtest as ab, caseinfo           # only reads the logs and force files
    logs = None
    if q.get("log"):
        logs = caseinfo.solver_logs(case, (q["log"],))
        if not logs:
            raise ApiError("not-found", f"no log matches {q['log']} in case {q['case']}")
    window = None if q["window"] == "auto" else q["window"]       # auto: abtest.auto_window, from the run's length
    return ab.judge(case, window, avg_from=q.get("avgFrom"), logs=logs)


@route("GET", "/results", "The results of each case in the cases folder with a force history, newest first (by when "
       "its forces were last written), each over the judge's window as GET /results/{case} gives it; the cases whose "
       "forces can't be averaged yet in `waiting`, with why (API 1.23)",
       ok={"type": "object", "required": ["items", "waiting"], "properties": {
           "items": {"type": "array", "items": _ref("results")},
           "waiting": {"type": "array", "description": "the cases with a force history too short to average yet, or "
                                                       "that couldn't be read",
                       "items": {"type": "object", "required": ["case", "why"],
                                 "properties": {"case": {"type": "string"},
                                                "why": {"type": "string", "description": "why, in plain words"}}}}}})
def results_list(p, q, b):
    import results                         # only reads the cases' force files and logs
    return results.listing()


@route("GET", "/results/{case}", "A solved case's results: each force group's drag and vertical force over an "
       "averaging window (the judge's by default), how sure they are, its coefficients, how far its residuals fell, "
       "and plain warnings; `case` is a case in the cases folder with a force history: a run (GET /runs), or a case "
       "you solved yourself (GET /cases) (API 1.23). With its axles (POST /cases/{case}/axles), each group whose "
       "forces function object writes moments has its balance: its front and rear axles' shares of its vertical "
       "force, the share on the front axle and its centre of pressure; a whole model, each group's side force and "
       "yaw and roll moments (API 1.28)",
       query={"from": {"schema": {"type": "number", "minimum": 0},
                       "description": "average the forces after this iteration (a transient run's: this second of "
                                      "flow) (default: the judge's window)"},
              "to": {"schema": {"type": "number", "minimum": 0},
                     "description": "up to and with this iteration or second: the run as it was then (default: its "
                                    "end)"}},
       ok=_ref("results"))
def results_of(p, q, b):
    import results                         # only reads the case's force files and logs
    return _answer(results.of(_name(p["case"]), q.get("from"), q.get("to")))


_SERIES = {"type": "array", "items": {"type": "number"}}
FORCE_HISTORY = {
    "type": "object", "required": ["case", "transient", "vertical", "groups"],
    "properties": {
        "case": {"type": "string"},
        "transient": {"type": "boolean", "description": "its times are seconds of flow; else iterations"},
        "vertical": {"enum": ["downforce", "lift"], "description": "what its vertical force is, as its results say"},
        "groups": {"type": "array", "description": "each force group: the total group first, then by drag",
                   "items": {"type": "object", "required": ["name", "total", "n", "t", "drag", "vertical"],
                             "properties": {
                                 "name": {"type": "string"}, "total": {"type": "boolean"},
                                 "n": {"type": "integer", "description": "its values before thinning"},
                                 "t": dict(_SERIES, description="each iteration or time kept"),
                                 "drag": dict(_SERIES, description="its drag then, in N"),
                                 "vertical": {"type": "array", "items": {"type": ["number", "null"]},
                                              "description": "its downforce or lift then, in N; null where it has "
                                                             "none"},
                                 "front": {"type": ["array", "null"], "items": {"type": ["number", "null"]},
                                           "description": "the front axle's share of its vertical force then, in N "
                                                          "and in its direction, with the case's axles and its "
                                                          "moments; else null (API 1.28)"}}}}}}


@route("GET", "/results/{case}/forces", "A case's force history for charts: each force group's drag and vertical force "
       "over the whole run, in N and in the directions its results use, thinned to about 1000 runs of values, each "
       "kept by its lowest and highest, so a swing or a spike still shows (API 1.24), and with its axles the front "
       "axle's share of each one's vertical force (API 1.28)", ok=FORCE_HISTORY)
def results_forces(p, q, b):
    import results                         # only reads the case's force files
    return _answer(results.forces_of(_name(p["case"])))


_NUMBER_OR_NULL = {"type": ["number", "null"]}
WALLS = {
    "type": "object",
    "required": ["case", "log", "updated", "state", "note", "settings", "percent", "patches", "warnings"],
    "properties": {
        "case": {"type": "string"},
        "log": {"type": ["string", "null"], "description": "the log read, by its name in the case "
                                                           "(log.snappyHexMesh); null without one"},
        "updated": {"type": ["string", "null"], "description": "when that log was last written (UTC)"},
        "state": {"enum": list(walls.STATES),
                  "description": "added: its log has the table of the layers snappyHexMesh added; off: addLayers is "
                                 "off; none: no patch asks for layers (or the table is in a form not read); "
                                 "unfinished: snappyHexMesh is still running, or stopped before adding them; failed: "
                                 "it stopped with an error first; no-log: the case has no log.snappyHexMesh"},
        "note": {"type": ["string", "null"], "description": "why it has no table, in plain words; null when added"},
        "settings": {"type": ["object", "null"],
                     "description": "what its snappyHexMeshDict's addLayersControls says of the layers' thickness, "
                                    "each setting it gives (relativeSizes: whether the thicknesses are shares of the "
                                    "cell beside them, else in m); null without addLayersControls",
                     "properties": dict({"relativeSizes": {"type": "boolean"}},
                                        **{k: {"type": "number"} for k in walls.SETTINGS[1:]}),
                     "additionalProperties": False},
        "percent": dict(_NUMBER_OR_NULL, description="the layers' thickness over all its patches' faces, as a share "
                                                     "of the thickness asked for (%)"),
        "patches": {"type": "array", "description": "each patch that asked for layers, in the log's order",
                    "items": {"type": "object",
                              "required": ["name", "faces", "layers", "thickness", "percent", "asked", "state"],
                              "properties": {
                                  "name": {"type": "string"},
                                  "faces": {"type": "integer", "minimum": 0},
                                  "layers": dict(_NUMBER_OR_NULL, description="the mean number of layers over its "
                                                                              "faces (a face without counts 0)"),
                                  "thickness": dict(_NUMBER_OR_NULL, description="their mean overall thickness, in m"),
                                  "percent": dict(_NUMBER_OR_NULL, description="that as a share of the thickness "
                                                                               "asked for (%)"),
                                  "asked": {"type": ["integer", "null"], "minimum": 0,
                                            "description": "the layers its snappyHexMeshDict asks for (nSurfaceLayers); "
                                                           "null where it can't be told"},
                                  "state": {"enum": list(walls.PATCH_STATES),
                                            "description": "full: at least 90 % of the layers asked for and 60 % of "
                                                           "the thickness; thin: fewer or thinner; missing: under half "
                                                           "the layers asked for; none: no layers grew; empty: a patch "
                                                           "with no faces"},
                                  "ratio": {"type": ["number", "null"], "minimum": 0,
                                            "description": "its layers' expansion ratio, each layer's thickness over "
                                                           "the one under it: the one asked for, else worked out as "
                                                           "snappyHexMesh does from the two thicknesses its "
                                                           "addLayersControls (or its own entry) gives; null where it "
                                                           "can't be told (API 1.32)"},
                                  "firstLayer": {"type": ["number", "null"], "minimum": 0,
                                                 "description": "the thickness of its layer at the wall, in m, where "
                                                                "its layers grew: their thickness there over 1 + r + "
                                                                "... + r^(n-1), as if a face has all the layers asked "
                                                                "for or none; null where none or few grew, or without "
                                                                "the ratio (API 1.32)"},
                                  "treatment": {"enum": list(yplus.TREATMENTS),
                                                "description": "its wall treatment, from nut's condition on it in 0/ "
                                                               "and the turbulence model, as a yplus job judges a "
                                                               "run's (API 1.32)"},
                                  "range": {"type": ["object", "null"],
                                            "description": "the y+ its treatment needs: 30 to 300 for wall functions, "
                                                           "under 300 for Spalding's, under 1 for a low-Re treatment "
                                                           "and on every wall with a transition model; null for "
                                                           "laminar flow or a treatment not known (API 1.32)",
                                            "required": ["from", "to"],
                                            "properties": {"from": {"type": "number", "minimum": 0},
                                                           "to": {"type": "number", "minimum": 0}},
                                            "additionalProperties": False},
                                  "motion": {"type": ["string", "null"], "enum": list(walls.MOTIONS) + [None],
                                             "description": "how its velocity condition in 0/U moves it: still "
                                                            "(noSlip, or a fixed velocity of zero), moving (a rolling "
                                                            "road, a turning wheel), slip (no friction there); null "
                                                            "where it can't be told (API 1.32)"},
                                  "yplus": dict(_NUMBER_OR_NULL, description="its y+ estimated before a run: its "
                                                                             "first layer over the viscous length of "
                                                                             "the flat plate in `estimate` (y1 u_tau "
                                                                             "/ nu), on a still wall; null without "
                                                                             "(API 1.32)"),
                                  "fits": {"type": ["string", "null"], "enum": list(walls.FITS) + [None],
                                           "description": "that estimate against its range: in it, under it or over "
                                                          "it; null without either (API 1.32)"}}}},
        "warnings": {"type": "array", "items": {"type": "string"},
                     "description": "plain warnings: where layers are missing or thin, where a wall's estimated y+ is "
                                    "out of the range its treatment needs, and a snappyHexMeshDict changed after the "
                                    "mesh was made"},
        "estimate": {"type": ["object", "null"],
                     "description": "the flat plate the walls' y+ estimates come from: as long as the case's lRef "
                                    "(else the wheel-and-wing template's wing chord), at its speed (0/U's inlet) and "
                                    "viscosity (nu), with its Reynolds number, its skin friction where it ends (Cf = "
                                    "0.026 Re^(-1/7)) and its shear velocity u_tau = U sqrt(Cf / 2); null where no "
                                    "wall has an estimate (API 1.32)",
                     "required": ["speed", "nu", "length", "lengthFrom", "reynolds", "cf", "uTau"],
                     "properties": {"speed": {"type": "number", "minimum": 0, "description": "m/s"},
                                    "nu": {"type": "number", "minimum": 0, "description": "m^2/s"},
                                    "length": {"type": "number", "minimum": 0, "description": "m"},
                                    "lengthFrom": {"enum": ["lRef", "chord"],
                                                   "description": "lRef: a forceCoeffs function's; chord: the "
                                                                  "wheel-and-wing template's wing"},
                                    "reynolds": {"type": "number", "minimum": 0},
                                    "cf": {"type": "number", "minimum": 0},
                                    "uTau": {"type": "number", "minimum": 0, "description": "m/s"}},
                     "additionalProperties": False},
        "estimateNote": {"type": ["string", "null"],
                         "description": "why no wall has a y+ estimate, in plain words: the case doesn't give its "
                                        "speed, viscosity or a length, or its walls with layers move, slip or have "
                                        "no first layer to tell; null when one has, or without a table (API 1.32)"}}}


@route("GET", "/walls/{case}", "The wall layers snappyHexMesh added to a case: on each patch that asked for layers, "
       "its faces, how many layers grew on average and how thick they are (in m, and as a share of the thickness "
       "asked for), from the table at the end of its log.snappyHexMesh, beside the layers its snappyHexMeshDict asks "
       "for, with plain warnings where they are missing or thin; `case` is a case in the cases folder (API 1.29); "
       "each wall's first layer and its y+ estimated before a run from a flat plate, beside the range its wall "
       "treatment needs (API 1.32)",
       ok=WALLS)
def walls_of(p, q, b):
    return _answer(walls.of(_name(p["case"])))      # only reads the case's log and dictionaries


_AXIS = {"enum": list(domain.AXES)}
_POINT = {"type": "array", "items": {"type": "number"}, "minItems": 3, "maxItems": 3}
_MOTION = {"type": ["string", "null"], "enum": list(walls.MOTIONS) + [None]}
DOMAIN = {
    "type": "object",
    "required": ["case", "template", "flow", "up", "domain", "model", "room", "blockage", "half", "ground", "wheels",
                 "limits", "notes", "warnings"],
    "properties": {
        "case": {"type": "string"},
        "template": {"type": ["string", "null"],
                     "description": "the template the case was made from, by its marker; null for one Mesh Doctor "
                                    "didn't make"},
        "flow": {"type": "object", "required": ["axis", "sign", "speed", "from"], "additionalProperties": False,
                 "description": "where the air goes: along `axis`, toward its `sign` end",
                 "properties": {"axis": _AXIS, "sign": {"enum": [-1, 1]},
                                "speed": dict(_NUMBER_OR_NULL, description="the free stream's speed (m/s) in 0/U; "
                                                                           "null where it gives none"),
                                "from": {"enum": ["0/U", "config flow_axis", "default +x"]}}},
        "up": {"type": ["object", "null"], "required": ["axis", "sign", "from"], "additionalProperties": False,
               "description": "which way is up: the config's up_axis, else the axis of the domain's face a ground "
                              "patch lies on, else a forceCoeffs liftDir's, else z (y for a flow along z), the floor "
                              "being the face on it nearer the model; null without a model",
               "properties": {"axis": _AXIS, "sign": {"enum": [-1, 1]},
                              "from": {"enum": ["config up_axis", "ground", "forceCoeffs liftDir", "default"]}}},
        "domain": {"type": ["object", "null"], "required": ["min", "max", "size", "from"],
                   "additionalProperties": False,
                   "description": "the domain's box, in m: the mesh's as checkMesh found it when its log is newer than "
                                  "system/blockMeshDict, else that dictionary's vertices, else log.blockMesh's or "
                                  "log.snappyHexMesh's box; null without any",
                   "properties": {"min": _POINT, "max": _POINT, "size": _POINT,
                                  "from": {"enum": ["checkMesh", "blockMeshDict", "blockMesh", "snappyHexMesh"]}}},
        "model": {"type": ["object", "null"],
                  "required": ["min", "max", "length", "width", "height", "frontalArea", "from", "surfaces", "walls"],
                  "additionalProperties": False,
                  "description": "the model: the surfaces its snappyHexMeshDict makes walls of (STL or OBJ, in "
                                 "constant/geometry or constant/triSurface), cut to the domain as snappyHexMesh cuts "
                                 "them; else the walls checkMesh lists inside the domain; null without either",
                  "properties": {
                      "min": _POINT, "max": _POINT,
                      "length": {"type": "number", "minimum": 0, "description": "L: along the flow, in m"},
                      "width": {"type": "number", "minimum": 0, "description": "across the flow, side to side, in m"},
                      "height": {"type": "number", "minimum": 0, "description": "up, in m"},
                      "frontalArea": dict(_NUMBER_OR_NULL, description="the area its surfaces cover seen along the "
                                                                       "flow, in m^2 (a half model's half); null from "
                                                                       "checkMesh's walls, or over "
                                                                       f"{domain.TRIANGLES_MAX:,} triangles"),
                      "from": {"enum": ["surfaces", "checkMesh"]},
                      "surfaces": {"type": "array", "description": "the surfaces read, each its name in "
                                                                   "snappyHexMeshDict, its file and its triangles",
                                   "items": {"type": "object", "required": ["name", "file", "triangles"],
                                             "additionalProperties": False,
                                             "properties": {"name": {"type": "string"}, "file": {"type": "string"},
                                                            "triangles": {"type": "integer", "minimum": 0}}}},
                      "walls": {"type": "array", "items": {"type": "string"},
                                "description": "from checkMesh, the walls taken as the model"}}},
        "room": {"type": ["object", "null"], "required": ["ahead", "behind", "beside", "above", "clearance"],
                 "additionalProperties": False,
                 "description": "the room around the model, in model lengths L; null without a domain or a model",
                 "properties": {
                     "ahead": dict(_NUMBER_OR_NULL, description="from its front to the domain's inlet face"),
                     "behind": dict(_NUMBER_OR_NULL, description="from its back to the domain's outlet face"),
                     "beside": dict(_NUMBER_OR_NULL, description="to the nearer side: a side it touches is a half "
                                                                 "model's symmetry plane and left out; null where it "
                                                                 "touches both"),
                     "above": dict(_NUMBER_OR_NULL, description="to the domain's top"),
                     "clearance": dict(_NUMBER_OR_NULL, description="the gap under it, in m: 0 where it touches the "
                                                                    "ground")}},
        "blockage": dict(_NUMBER_OR_NULL, description="its frontal area over the domain's cross-section, in %; null "
                                                      "without a frontal area"),
        "half": {"type": "boolean", "description": "a half model: it touches one side of the domain"},
        "ground": {"type": ["object", "null"], "required": ["patch", "motion", "speed", "withAir"],
                   "additionalProperties": False,
                   "description": "the patch on the floor under the model (else one named ground or road) and its "
                                  "velocity in 0/U; null where none is found",
                   "properties": {
                       "patch": {"type": "string"},
                       "motion": dict(_MOTION, description="still (noSlip, or a fixed velocity of zero), moving, "
                                                           "slip; null where it can't be told"),
                       "speed": dict(_NUMBER_OR_NULL, description="how fast it moves, in m/s"),
                       "withAir": {"type": ["boolean", "null"],
                                   "description": "whether it moves with the air, as a road does under a car: as fast, "
                                                  f"the same way, within {domain.SPEED_OFF:.0%} of the air's speed; "
                                                  "null where either can't be told"}}},
        "wheels": {"type": "array", "description": "the patches named wheel, tyre, tire or rim",
                   "items": {"type": "object", "required": ["patch", "motion", "omega", "tread", "withRoad"],
                             "additionalProperties": False,
                             "properties": {
                                 "patch": {"type": "string"},
                                 "motion": dict(_MOTION, description="still, moving (a turning wheel), slip; null "
                                                                     "where it can't be told"),
                                 "omega": dict(_NUMBER_OR_NULL, description="a rotatingWallVelocity's rad/s"),
                                 "tread": dict(_NUMBER_OR_NULL, description="on the ground, how fast its tread moves "
                                                                            "where it meets it, in m/s"),
                                 "withRoad": {"type": ["boolean", "null"],
                                              "description": "whether that is with the road: the air's velocity, "
                                                             f"within {domain.SPEED_OFF:.0%} of its speed"}}}},
        "limits": {"type": "object", "required": ["blockage", "ahead", "behind", "beside", "above"],
                   "additionalProperties": False,
                   "description": "the usual limits: the most blockage (%), the least room (model lengths)",
                   "properties": {k: {"type": "number"} for k in ("blockage", "ahead", "behind", "beside", "above")}},
        "notes": {"type": "array", "items": {"type": "string"},
                  "description": "what to know, in plain words: a half model, why something can't be told"},
        "warnings": {"type": "array", "items": {"type": "string"},
                     "description": "plain warnings where the case falls short of a usual limit"}}}


@route("GET", "/domain/{case}", "Is the box big enough?  A case's domain against its model, before or after it is "
       "meshed: the blockage (its frontal area over the domain's cross-section), the room ahead, behind, beside and "
       "above it in model lengths, whether its ground moves with the air and its wheels turn with the road, and plain "
       "warnings where it falls short of the usual limits; `case` is a case in the cases folder (API 1.34)",
       ok=DOMAIN)
def domain_check(p, q, b):
    return _answer(domain.of(_name(p["case"])))     # only reads the case: its dictionaries, surfaces and logs


@route("GET", "/yplus/{case}", "y+ on each wall of a case, as a yplus job worked it out at its latest result: each "
       "wall's faces and area, its y+ weighted by area (mean, 95th percentile, highest), the share of its area in each "
       "band (under 1, 1 to 5, 5 to 30, 30 to 300, over 300) and in the range its wall treatment needs (from nut's "
       "condition on it and the case's turbulence model), with plain warnings where much of it is out of that range; a "
       "transient run's from its mean flow (API 1.30)", ok=_ref("yplus"))
def yplus_of(p, q, b):
    doc, why = yplus.of(_name(p["case"]))
    if why:
        raise ApiError(*why)
    return doc


PART_GROUP = {"type": "object", "required": ["name", "patterns"], "additionalProperties": False,
              "description": "a part: its name, and the walls it takes by their names",
              "properties": {
                  "name": {"type": "string", "pattern": "^" + parts.GROUP_NAME.pattern + "$",
                           "description": "its name, as the app shows it: 1 to 60 characters, no space at either end"},
                  "patterns": {"type": "array", "items": {"type": "string", "pattern": "^" + parts.PATTERN.pattern
                                                          + "$"},
                               "description": f"1 to {parts.PATTERNS_MAX} walls' names, or patterns on them (fnmatch, "
                                             "in any case: * for any characters, ? for one, [ab] for either)"}}}
GROUPING = {"type": "object", "required": ["groups"], "additionalProperties": False,
            "properties": {"groups": {"type": "array", "items": PART_GROUP,
                                      "description": f"1 to {parts.GROUPS_MAX} parts, in order: a wall goes to the "
                                                     "first whose patterns fit its name, and one none takes is a part "
                                                     "of its own"}}}


@route("GET", "/parts/{case}", "Forces per part of a case, as a parts job worked them out at its latest result: the "
       "forces on each of its walls (OpenFOAM's forces on each wall patch, after the run), the model's walls (those "
       "its total force group covers) grouped into parts by name, as its grouping is now (POST "
       "/parts/{case}/groups, else guessed from the walls' names), each part's drag, vertical force and on a whole "
       "model its side force, split into the pressure's and the friction's, its share of the model's drag and "
       "vertical force, and its CdA and ClA, with the model's sum checked against its run's own total; a transient "
       "run's from its mean flow (API 1.33)", ok=_ref("parts"))
def parts_of(p, q, b):
    return _answer(parts.of(_name(p["case"])))


@route("POST", "/parts/{case}/groups", "Set how a case's walls group into parts: each part a name and patterns on "
       "the walls' names, a wall going to the first that fits it, and one none takes a part of its own. Kept in the "
       "workspace, never in the case, in place of any set before; GET /parts/{case} groups its forces by it at once, "
       "with no new run. Needs the token or pairing key (API 1.33)",
       body=GROUPING,
       ok={"type": "object", "required": ["case", "groups"], "additionalProperties": False,
           "properties": {"case": NAME, "groups": GROUPING["properties"]["groups"]}})
def set_parts_groups(p, q, b):
    return _answer(parts.set_grouping(_name(p["case"]), b))


@route("POST", "/parts/{case}/groups/delete", "Clear a case's grouping: its parts are guessed from its walls' names "
       "again. Needs the token or pairing key (API 1.33)",
       ok={"type": "object", "required": ["case", "deleted"], "properties": {
           "case": NAME, "deleted": {"type": "boolean", "description": "whether it had a grouping set"}}})
def clear_parts_groups(p, q, b):
    return _answer(parts.clear_grouping(_name(p["case"])))


@route("GET", "/abtests/{name}/forces", "One run of an A/B test's force history for charts, as GET "
       "/results/{case}/forces gives a case's: its original mesh's run (base) or its repaired mesh's (fixed), or of a "
       "test of solver settings on one mesh its settings' and the variant's, named as GET /compare names that run. A "
       "test that reused another's original-mesh run (--base-from) gives that run's (API 1.26)",
       query={"side": {"schema": {"enum": ["base", "fixed"]}, "required": True,
                       "description": "base: the original mesh's run (or its settings'); fixed: the repaired mesh's "
                                      "(or the variant's)"}},
       ok=FORCE_HISTORY)
def abtest_forces(p, q, b):
    import compare                         # only reads the run's force files
    return _answer(compare.ab_forces(_name(p["name"]), q["side"]))


_MEAN_N = {"type": "number", "description": "its mean over the window, in N (as CdA or ClA in m^2, over its run's q, "
                                            "where basis is coefficients)"}
COMPARED = {
    "type": ["object", "null"], "required": ["a", "b", "diff", "pct", "noise", "real", "swing", "meshOk", "small"],
    "description": "one force of both, in N, or in m^2 where the comparison's basis is coefficients (API 1.35): null "
                   "where one of them has none, or for vertical forces that point opposite ways",
    "properties": {
        "a": _MEAN_N, "b": _MEAN_N, "diff": {"type": "number", "description": "b's mean less a's, in N (or m^2)"},
        "pct": {"type": ["number", "null"], "description": "diff in % of a's mean; null when a's is 0"},
        "noise": {"type": ["number", "null"],
                  "description": "what diff is judged against, in N (or m^2): each side's noise (the larger of its "
                                 "mean's uncertainty and its drift) added in quadrature; null with under 25 values"},
        "real": {"type": ["boolean", "null"],
                 "description": "diff is larger than its noise; false: inside the noise; null: too few values to say"},
        "swing": {"type": "number", "description": "the larger of the two standard deviations, in N (or m^2)"},
        "meshOk": {"type": ["boolean", "null"],
                   "description": "a mesh study only: it moves no more between the two meshes than it swings"},
        "small": {"type": "boolean", "description": "under 1 % of the total drag: too small to judge by its %"}}}
COMPARE_SIDE = {
    "type": "object",
    "required": ["case", "transient", "cells", "start", "end", "window", "verdict", "vertical", "symmetry", "made",
                 "warnings"],
    "properties": {
        "case": {"type": "string"}, "transient": {"type": "boolean"},
        "cells": {"type": ["integer", "null"]}, "start": {"type": "number"}, "end": {"type": "number"},
        "window": {"type": "object", "required": ["from", "to", "how", "n"], "description": "its own results' window",
                   "properties": {"from": {"type": ["number", "null"]}, "to": {"type": ["number", "null"]},
                                  "how": {"enum": ["given", "settled", "judge"]}, "n": {"type": "integer"}}},
        "verdict": {"type": ["string", "null"]}, "vertical": {"enum": ["downforce", "lift"]},
        "symmetry": {"type": "array", "items": {"type": "string"}},
        "made": {"type": ["object", "null"], "required": ["template", "size"],
                 "properties": {"template": {"type": "string"}, "size": {"type": "string"},
                                "settings": dict(SETTINGS, description="the template's settings it was made with, "
                                                                       "for a template that has some (API 1.27)")},
                 "description": "the template, mesh size and settings it was made from, back through the cases it "
                                "is a copy or a transient run of; null for a case you made"},
        "axles": {"type": ["object", "null"], "required": ["front", "wheelbase", "ground", "rear"],
                  "description": "the axles its balance is about, as its results give them; null without (API 1.28)",
                  "properties": {**AXLES["properties"],
                                 "rear": {"type": "number", "description": "the rear axle's coordinate along the "
                                                                           "flow axis"}}},
        "balanceGroup": {"type": ["string", "null"],
                         "description": "the force group whose balance is its whole car's, as its results say "
                                        "(API 1.28)"},
        "Uinf": {"type": ["number", "null"],
                 "description": "its free stream's speed, m/s, as its results read it; null where 0/U doesn't give "
                                "it (API 1.35)"},
        "rho": {"type": ["number", "null"],
                "description": "its air's density, kg/m^3: its rhoInf; null without one (API 1.35)"},
        "q": {"type": ["number", "null"],
              "description": "its dynamic pressure 1/2 rho Uinf^2, Pa, which its CdA and ClA are its forces over; null "
                             "without both (API 1.35)"},
        "warnings": {"type": "array", "items": {"type": "string"}, "description": "its own results' warnings"}}}
MESHING = {
    "type": ["object", "null"], "required": ["differ", "same", "notes"],
    "description": "how the two are meshed, from their dictionaries (system/blockMeshDict and "
                   "system/snappyHexMeshDict), side by side; null for an A/B test's two runs, one mesh and its repair "
                   "(API 1.35)",
    "properties": {
        "differ": {"type": "array", "description": "each setting that differs, in the dictionaries' order",
                   "items": {"type": "object", "required": ["kind", "what", "a", "b"], "properties": {
                       "kind": {"enum": ["domain", "cells", "surface", "region", "feature", "between", "layers"],
                                "description": "domain: the box; cells: the background cells; surface: a surface's "
                                               "refinement levels (or all of theirs, with no names in common); "
                                               "region: a refinement region's mode and levels; feature: a feature "
                                               "edge file's level; between: nCellsBetweenLevels; layers: the "
                                               "addLayers switch, a thickness setting or a patch's layers"},
                       "what": {"type": "string", "description": "the setting, in words"},
                       "a": {"type": "string", "description": "a's, in words (none where it has none)"},
                       "b": {"type": "string", "description": "b's, in words"}}}},
        "same": {"type": "array", "items": {"type": "string"},
                 "description": "what was read in both and found the same, in words (the domain, the background "
                                "cells, ...)"},
        "notes": {"type": "array", "items": {"type": "string"},
                  "description": "what couldn't be compared, and why"}}}
_SHARE ={"type": "number", "description": "the share on the front axle over the window: a fraction of the vertical "
                                           "force (0.4 is 40 %)"}
SHARE_COMPARED = dict(COMPARED, description="the share on the front axle of both, as fractions of the vertical force: "
                                            "its diff (0.01 is a point) and noise are fractions too; null where one "
                                            "of them has none", properties=dict(
    COMPARED["properties"], a=_SHARE, b=_SHARE,
    diff={"type": "number", "description": "b's share less a's"},
    pct={"type": "null", "description": "none for a share: its diff is in points already"},
    noise={"type": ["number", "null"], "description": "what diff is judged against: both sides' noise added in "
                                                      "quadrature, in fractions; null with under 25 values"},
    swing={"type": "number", "description": "the larger of the two standard deviations, in fractions"},
    small={"type": "boolean", "description": "always false: a share isn't a force"}))
BALANCE_COMPARED = {
    "type": ["object", "null"], "required": ["front", "rear", "share"],
    "description": "the balance of both (API 1.28): null unless both have one (each case's axles set, and moments in "
                   "its forces), or for vertical forces that point opposite ways",
    "properties": {"front": dict(COMPARED, description="the front axle's share of the vertical force, in N (its ClA, "
                                                       "m^2, where basis is coefficients)"),
                   "rear": dict(COMPARED, description="the rear axle's share of the vertical force, in N (its ClA, "
                                                      "m^2, where basis is coefficients)"),
                   "share": SHARE_COMPARED}}
COMPARE = {
    "type": "object", "required": ["a", "b", "kind", "window", "vertical", "cells", "groups", "warnings"],
    "properties": {
        "a": COMPARE_SIDE, "b": COMPARE_SIDE,
        "kind": {"enum": ["design", "mesh", "abtest"],
                 "description": "mesh: a mesh study, one design at two mesh sizes (two cases made from one template "
                                "at two sizes with the same settings, or any two with mesh=true); abtest: an A/B "
                                "test's two runs, its original mesh's (a) and its repaired mesh's (b), or of a test of "
                                "solver settings on one mesh, its settings' (a) and the variant's (b); design: any "
                                "other two"},
        "window": {"type": ["object", "null"], "required": ["from", "to", "how"],
                   "description": "the window both are averaged over (the forces after from, up to and with to); null "
                                  "when one is steady and the other transient, each then over its own judge's",
                   "properties": {"from": {"type": ["number", "null"]}, "to": {"type": "number"},
                                  "how": {"enum": ["given", "judges"],
                                          "description": "judges: from the later of their judges' starts"}}},
        "vertical": {"type": ["string", "null"], "enum": ["downforce", "lift", None],
                     "description": "what both vertical forces are; null when they point opposite ways"},
        "cells": {"type": ["number", "null"], "description": "b's cells less a's, as a fraction of a's"},
        "basis": {"enum": ["forces", "coefficients"],
                  "description": "forces: each force compared in N; coefficients: the two run at different speeds or "
                                 "air densities (their q more than 0.1 % apart), so each force is compared over its "
                                 "own run's q, its drag as CdA and its vertical force as ClA, in m^2 (API 1.35)"},
        "meshing": MESHING,
        "groups": {"type": "array", "description": "each force group in both, by name, a's total group first "
                                                   "(with b's total when their names differ)",
                   "items": {"type": "object", "required": ["name", "nameB", "total", "patches", "drag", "vertical"],
                             "properties": {
                                 "name": {"type": "string"},
                                 "nameB": {"type": "string", "description": "its name in b (the totals' may differ)"},
                                 "total": {"type": "boolean",
                                           "description": "a's total group: the one its results take for the "
                                                          "whole model"},
                                 "patches": {"type": ["array", "null"], "items": {"type": "string"}},
                                 "drag": COMPARED, "vertical": COMPARED, "balance": BALANCE_COMPARED}}},
        "warnings": {"type": "array", "items": {"type": "string"}}}}

STUDIED = {
    "type": ["object", "null"],
    "required": ["phi", "e21", "e32", "noise21", "noise32", "convergence", "p", "extrapolated", "ea21", "eext21",
                 "gci21", "gci32", "asymptotic", "band"],
    "description": "a force on the three meshes (in N, or in m^2 as CdA or ClA where basis is coefficients) and what "
                   "they say of the value the mesh converges to, by Celik et al.'s procedure (J. Fluids Eng. 130, "
                   "2008, 078001); null where not all three have it",
    "properties": {
        "phi": {"type": "array", "items": {"type": "number"}, "minItems": 3, "maxItems": 3,
                "description": "its mean on each mesh, the finest first: phi1, phi2, phi3"},
        "e21": {"type": "number", "description": "phi2 less phi1: the change from the fine mesh to the medium one"},
        "e32": {"type": "number", "description": "phi3 less phi2: the change from the medium mesh to the coarse one"},
        "noise21": {"type": ["number", "null"],
                    "description": "the noise e21 is judged against: its two means' (each the larger of its "
                                   "uncertainty and its drift, as GET /compare judges a difference) in quadrature; "
                                   "null with too few values to know it"},
        "noise32": {"type": ["number", "null"], "description": "the noise e32 is judged against, likewise"},
        "convergence": {"enum": ["noise", "settled", "monotonic", "oscillating", "diverging"],
                        "description": "noise: both changes inside their noise, the three meshes agreeing as closely "
                                       "as the runs can tell; settled: the fine and medium meshes agree inside it and "
                                       "the coarse one doesn't, so the medium mesh is fine enough; monotonic: 0 < "
                                       "e21/e32 < 1; oscillating: e21/e32 < 0, its order and band worked out as "
                                       "Celik does but less to be trusted; diverging: e21/e32 >= 1, the finer mesh "
                                       "moving it as much as the coarser one or more, with no order"},
        "p": {"type": ["number", "null"],
              "description": "the apparent order, where it converges (monotonic or oscillating) and Celik's "
                             "fixed-point iteration settles on a positive one; else null, as is all below"},
        "extrapolated": {"type": ["number", "null"],
                         "description": "the Richardson extrapolated value, (r21^p phi1 - phi2) / (r21^p - 1)"},
        "ea21": {"type": ["number", "null"], "description": "the approximate relative error |e21 / phi1|, a fraction"},
        "eext21": {"type": ["number", "null"],
                   "description": "the extrapolated relative error |(extrapolated - phi1) / extrapolated|, a fraction"},
        "gci21": {"type": ["number", "null"],
                  "description": "the fine-grid convergence index, 1.25 ea21 / (r21^p - 1), a fraction: phi1 is "
                                 "within it of the converged value about 95 % of the time"},
        "gci32": {"type": ["number", "null"], "description": "the medium mesh's convergence index, a fraction"},
        "asymptotic": {"type": ["number", "null"],
                       "description": "gci32 / (r21^p gci21): about 1 where the meshes are in the asymptotic range"},
        "band": {"type": ["number", "null"],
                 "description": "gci21 times |phi1|: the band about the fine mesh's value, in its units"}}}

MESH_STUDY = {
    "type": "object", "required": ["cases", "window", "ratios", "vertical", "basis", "groups", "warnings"],
    "properties": {
        "cases": {"type": "array", "items": COMPARE_SIDE, "minItems": 3, "maxItems": 3,
                  "description": "the three cases, the finest (the most cells) first: meshes 1, 2 and 3"},
        "window": {"type": "object", "required": ["from", "to", "how"],
                   "description": "the window all three are averaged over (the forces after from, up to and with to)",
                   "properties": {"from": {"type": ["number", "null"]}, "to": {"type": "number"},
                                  "how": {"enum": ["given", "judges"],
                                          "description": "judges: from the latest of their judges' starts"}}},
        "ratios": {"type": "object", "required": ["r21", "r32"],
                   "description": "the refinement ratios, each mesh's representative cell size (the cube root of "
                                  "its domain's volume over its cells) over the next finer one's; Celik asks for "
                                  "over 1.3",
                   "properties": {"r21": {"type": "number", "description": "(N1/N2)^(1/3)"},
                                  "r32": {"type": "number", "description": "(N2/N3)^(1/3)"}}},
        "vertical": {"type": ["string", "null"], "enum": ["downforce", "lift", None],
                     "description": "what all three vertical forces are; null when they don't all point the same "
                                    "way, and only their drag is studied"},
        "basis": {"enum": ["forces", "coefficients"],
                  "description": "forces: in N; coefficients: they run at different speeds or air densities, so "
                                 "each force is over its own run's q, its drag as CdA and its vertical force as ClA, "
                                 "in m^2"},
        "groups": {"type": "array", "description": "each force group all three have, by name, the total groups first "
                                                   "(together when their names differ)",
                   "items": {"type": "object", "required": ["name", "names", "total", "patches", "drag", "vertical"],
                             "properties": {
                                 "name": {"type": "string"},
                                 "names": {"type": "array", "items": {"type": "string"}, "minItems": 3, "maxItems": 3,
                                           "description": "its name in each, the finest first (the totals' may "
                                                          "differ)"},
                                 "total": {"type": "boolean"},
                                 "patches": {"type": ["array", "null"], "items": {"type": "string"}},
                                 "drag": STUDIED, "vertical": STUDIED}}},
        "warnings": {"type": "array", "items": {"type": "string"}}}}


@route("GET", "/compare", "Two runs' results compared over the same window, up to the shorter run's end, from the "
       "later of their judges' starts unless from is given: each force group's drag and vertical force in both, b's "
       "difference from a in N and %, and whether it is real or inside the noise (both means' uncertainty and drift); "
       "a mesh study (one template at two sizes with the same settings, or mesh=true) also says whether each moves "
       "less between the meshes than it swings; and plain warnings (API 1.25). With both cases' axles, each "
       "group's balance too: its front and rear axles' shares of the vertical force and the share on the front axle "
       "(an A/B test's runs take its source case's axles) (API 1.28). Two runs at different speeds or air densities "
       "are compared in CdA and ClA, not N (basis), and two designs, or two meshes of one, by how they are meshed "
       "too: each setting of their blockMeshDict and snappyHexMeshDict that differs, side by side (meshing), with a "
       "warning for two designs meshed differently (API 1.35)",
       query={"a": {"schema": NAME, "description": "a case in the cases folder with a force history (GET /results)"},
              "b": {"schema": NAME, "description": "the case to compare with a: each difference is b's less a's"},
              "abtest": {"schema": NAME, "description": "instead of a and b: an A/B test (GET /abtests), its original "
                                                        "mesh's run as a and its repaired mesh's as b (of a test of "
                                                        "solver settings on one mesh, its settings' and the variant's)"},
              "from": {"schema": {"type": "number", "minimum": 0},
                       "description": "average both after this iteration or second of flow (default: the later of "
                                      "their judges' starts)"},
              "to": {"schema": {"type": "number", "minimum": 0},
                     "description": "up to and with this iteration or second (default: the shorter run's end)"},
              "mesh": {"schema": {"type": "boolean"},
                       "description": "true: a and b are a mesh study, one design at two mesh sizes (two cases made "
                                      "from one template at two sizes with the same settings are one without it): "
                                      "each force also says whether it moves less between the meshes than it "
                                      "swings"}},
       ok=COMPARE)
def compare_runs(p, q, b):
    import compare                         # only reads the two runs' force files and logs
    return _answer(compare.of(q.get("a"), q.get("b"), q.get("abtest"), q.get("from"), q.get("to"), q.get("mesh")))


@route("GET", "/meshstudy", "A mesh study of three cases, one design meshed three times, over the same window, up to "
       "the shortest run's end, from the latest of their judges' starts unless from is given: each force group's drag "
       "and vertical force on each mesh, the finest first, how they converge (inside the noise, settled, monotonic, "
       "oscillating or diverging), and where they converge, the apparent order, the Richardson extrapolated value and "
       "the grid convergence index, by Celik et al.'s procedure (J. Fluids Eng. 2008); and plain warnings (API 1.37)",
       query={"a": {"schema": NAME, "description": "a case in the cases folder with a force history (GET /results)"},
              "b": {"schema": NAME, "description": "another mesh of the same design"},
              "c": {"schema": NAME, "description": "a third: the three in any order, put in order by their cells"},
              "from": {"schema": {"type": "number", "minimum": 0},
                       "description": "average all three after this iteration or second of flow (default: the "
                                      "latest of their judges' starts)"},
              "to": {"schema": {"type": "number", "minimum": 0},
                     "description": "up to and with this iteration or second (default: the shortest run's end)"}},
       ok=MESH_STUDY)
def mesh_study(p, q, b):
    import meshstudy                       # only reads the three runs' force files and logs
    return _answer(meshstudy.of(q.get("a"), q.get("b"), q.get("c"), q.get("from"), q.get("to")))


@route("GET", "/live", "The live (transient) case: forces, averaging window, time step, processes, memory",
       ok={"type": "object"})
def live(p, q, b):
    if "live" not in _live:
        raise ApiError("unavailable", "the live monitor is not running in this server")
    return _live["live"]()


@route("GET", "/templates", "Cases the engine can make (a `case` job): the templates in examples/, each with its "
       "mesh sizes and about how many cells each one makes (API 1.5), and the settings a case of it can be made with "
       "(API 1.27)",
       ok=_items({"type": "object", "required": ["name", "label", "about", "size", "sizes", "settings"], "properties": {
           "settings": {"type": "array", "description": "what a case of it can be made with (a case or solve job's "
                                                         "settings), each a number in its unit; none for a template "
                                                         "whose case is made only as it is", "items": {
               "type": "object", "required": ["name", "label", "unit", "default", "min", "max", "about"],
               "properties": {
                   "name": {"type": "string", "description": "the setting's name in a job's settings, and the "
                                                             "command line's --name"},
                   "label": {"type": "string"}, "unit": {"type": "string"},
                   "default": {"type": "number", "description": "the template's own value"},
                   "min": {"type": "number"}, "max": {"type": "number"},
                   "about": {"type": "string", "description": "what it sets, in a sentence"}}}},
           "name": {"type": "string", "description": "the template's folder in examples/, as a case job names it"},
           "label": {"type": "string"},
           "about": {"type": "string", "description": "what the case is, in a sentence or two"},
           "size": {"enum": templates.SIZES, "description": "the size a case job makes when it names none"},
           "sizes": {"type": "array", "items": {
               "type": "object", "required": ["name", "label", "cells", "about"], "properties": {
                   "name": {"enum": templates.SIZES},
                   "label": {"type": "string"},
                   "cells": {"type": "integer", "minimum": 1,
                             "description": "about how many cells the mesh has, as OpenFOAM 14 made it here"},
                   "about": {"type": "string", "description": "what the size is for"}}}}}}))
def list_templates(p, q, b):
    return {"items": templates.listing()}


_INT_OR_NULL = {"type": ["integer", "null"]}
_NUM_OR_NULL = {"type": ["number", "null"]}
RUN = {"type": "object", "required": ["name", "state", "step", "iteration", "start", "end", "written", "nProcs",
                                       "stretches", "started", "updated", "finished", "error"], "properties": {
    "name": {"type": "string", "description": "the case it solves: a case in the cases folder that Mesh Doctor made"},
    "state": {"enum": ["running", "done", "stopped", "failed", "cancelled", "interrupted"],
              "description": "stopped: ended at a written iteration before its end (Stop); interrupted: its status "
                             "says running but nothing solves it: no job, and no solve in a terminal (the computer "
                             "restarted, or the job or the solve was killed)"},
    "step": {"type": "string", "description": "copying (a copy of a case you made), meshing or meshing: <its mesh's "
                                             "step> (a case made from a template first), decomposing, potentialFoam, "
                                             "solving, reconstructing or done"},
    "iteration": dict(_NUM_OR_NULL, description="the last iteration in its solver log (a transient run's: the time "
                                                "in s, as are its other times)"),
    "start": {"type": "number", "description": "the iteration the latest stretch started from"},
    "end": dict(_NUM_OR_NULL, description="the iteration the latest stretch runs to (endTime)"),
    "written": {"type": "number", "description": "the latest iteration written, which a continuation starts from"},
    "nProcs": dict(_INT_OR_NULL, description="the processes it runs on; 1: the case isn't split"),
    "stretches": {"type": "array", "description": "the stretches solved so far, oldest first", "items": {
        "type": "object", "required": ["from", "to"],
        "properties": {"from": {"type": "number"}, "to": {"type": "number"}}}},
    "started": dict(_TEXT, description="when the latest stretch started (UTC)"),
    "updated": dict(_TEXT, description="when its status last changed (UTC)"),
    "finished": dict(_TEXT, description="when the latest stretch ended (UTC); null while it runs"),
    "error": dict(_TEXT, description="why it failed (state failed), naming no folders"),
    "transient": {"type": ["object", "null"], "required": ["steady", "at", "maxCo", "model"],
                  "description": "a transient run: the steady run it started from, and the time of that run's result "
                                 "it took (at), its largest Courant number and its model; null for a steady run "
                                 "(API 1.6)", "properties": {
                      "steady": {"type": "string"}, "at": {"type": "string"},
                      "maxCo": {"type": ["number", "null"]}, "model": {"type": ["string", "null"]},
                      "writes": {"type": "integer", "minimum": 1, "maximum": WRITES_MAX,
                                 "description": "the times each of its stretches writes, evenly to its end: it keeps "
                                                "every one (4 for a run that never asked) (API 1.10)"}}},
    "averaging": {"type": ["object", "null"], "required": ["from", "settled", "written"],
                  "description": "a transient run's averaged flow (the fieldAverage meanFlow: UMean, pMean, UPrime2Mean "
                                 "and pPrime2Mean in each time it writes), which the solve switches on once its forces "
                                 "have settled, as the transient judge finds that; all null until then; null for a "
                                 "steady run, or a transient run with none (made before API 1.9 and not solved "
                                 "since, as its next solve gives it one; or with a fieldAverage of its own) (API "
                                 "1.9)", "properties": {
                      "from": dict(_NUM_OR_NULL, description="the time it averages from, in s: the latest time "
                                                             "written with it less its averaging's totalTime, else the "
                                                             "time the solver was at when it was switched on"),
                      "settled": dict(_NUM_OR_NULL, description="when its forces had settled then, in s"),
                      "written": dict(_NUM_OR_NULL, description="the latest time written with it, in s; null before "
                                                                "one")}},
    "times": {"type": "array", "items": {"type": "number"},
              "description": "the written times it keeps, oldest first, not its start: its processors' and its own "
                             "when it is split (a transient run keeps every one; a steady run as many as its "
                             "controlDict's purgeWrite says) (API 1.10)"},
    "joined": {"type": "array", "items": {"type": "number"},
               "description": "those of its times that are joined, the whole mesh's, in the case's own folder: every "
                              "one when it isn't split, else the latest of each stretch (API 1.10), and any other a "
                              "picture job has joined to picture it (API 1.19)"}}}
RUN_ONE = dict(RUN, properties=dict(RUN["properties"], links={
    "type": "object", "description": "itself, Stop, and its convergence judge (GET /judge?case=; a transient run's "
                                     "with window=auto, over the last half of its time steps as its page judges it, "
                                     "API 1.11)"}))


def _run_out(run):
    me = f"{PREFIX}/runs/{run['name']}"
    judge = f"{PREFIX}/judge?case={run['name']}" + ("&window=auto" if run.get("transient") else "")
    return dict(run, links={"self": me, "stop": me + "/stop", "judge": judge})


@route("GET", "/runs", "Solves of cases Mesh Doctor made (`solve` jobs), the newest first (API 1.6)", ok=_items(RUN))
def list_runs(p, q, b):
    return {"items": solve.runs()}


@route("GET", "/runs/{name}", "One run: its state, the iteration it is at, the stretches solved, and its links "
       "(API 1.6)", ok=RUN_ONE)
def get_run(p, q, b):
    return _run_out(_found(solve.describe(_name(p["name"])), "run " + p["name"]))


@route("POST", "/runs/{name}/stop", "Stop a run at a written iteration: it writes the iteration it is at and ends, "
       "so a later solve job continues from there.  Needs the token or pairing key (API 1.6)", ok=RUN_ONE)
def stop_run(p, q, b):
    run, why = solve.stop(_name(p["name"]))
    if why:
        raise ApiError(*why)
    return _run_out(run)


_AGAINST = {"type": "number", "description": "percent: this run's drag against it"}
VALIDATION = {"type": "object", "required": ["name", "state", "template", "size", "slant", "cells", "iterations",
                                              "window", "cd", "cl", "drift", "tunnel", "published", "comparable",
                                              "matches"], "properties": {
    "name": {"type": "string", "description": "the run: a case made from the Ahmed body template"},
    "state": RUN["properties"]["state"],
    "template": {"type": "string", "description": "the template it was made from (ahmed-body)"},
    "size": {"enum": templates.SIZES, "description": "its mesh: the accuracy check has a run of each"},
    "slant": {"type": "integer", "description": "the body's rear slant, in degrees"},
    "cells": dict(_INT_OR_NULL, description="its mesh's cells"),
    "iterations": {"type": "integer", "description": "the last iteration with force coefficients"},
    "window": {"type": "integer", "description": "the iterations its drag and lift are averaged over: the last "
                                                 "quarter, as the accuracy check takes them"},
    "cd": {"type": "number", "description": "its drag coefficient: the window's mean"},
    "cl": {"type": "number", "description": "its lift coefficient: the window's mean"},
    "drift": {"type": "number", "description": "percent: the drag of the window's second half against its first; "
                                               "near 0 once it has settled"},
    "tunnel": {"type": "object", "required": ["cd", "difference"], "properties": {
        "cd": {"type": "number", "description": "the wind tunnel's drag coefficient (Ahmed, Ramm & Faltin 1984)"},
        "difference": _AGAINST}},
    "published": {"type": "object", "required": ["cd", "cl", "iterations", "difference"],
                  "description": "the accuracy check's run of the same mesh (docs/validation.md)", "properties": {
                      "cd": {"type": "number"}, "cl": {"type": "number"},
                      "iterations": {"type": "integer", "description": "what it was solved to"},
                      "difference": _AGAINST}},
    "comparable": {"type": "boolean", "description": "solved to the accuracy check's iterations or more"},
    "matches": {"type": "boolean", "description": f"comparable, and its drag within {validate.MATCH:g} % of the "
                                                  "accuracy check's: the install gives the same answer"}}}


@route("GET", "/runs/{name}/validation", "Verify install: how a run of the Ahmed body template compares with the "
       "wind tunnel and with the accuracy check's run of the same mesh (docs/validation.md), its drag and lift taken "
       "over the last quarter of its iterations (API 1.6)", ok=VALIDATION)
def run_validation(p, q, b):
    doc, why = validate.of_run(_name(p["name"]))
    if why:
        raise ApiError(*why)
    return doc


_SOLVER = LIVE["properties"]["solver"]
_STEPS = {"type": "object", "required": ["cols", "rows"],
          "description": "a transient run's time steps from its solver logs, only for a transient run: its time "
                         "step (deltaT, s) and Courant number (coMean, coMax) at each; at most 1500 rows, past that "
                         "each row a run of steps: its last time, their mean time step and Courant number and the "
                         "largest of their largest",
          "properties": {"cols": {"type": "array", "items": {"type": "string"},
                                  "description": "Time, deltaT, coMean, coMax"},
                         "rows": {"type": "array", "items": {"type": "array", "items": _NUMBER},
                                  "description": "one row per time step, in the order of cols (null: not in the "
                                                 "log)"}}}
RUN_LIVE = {"type": "object", "required": ["name", "run", "stages", "current", "solver", "residuals", "forces",
                                           "forceInfo", "judge", "now"], "properties": {
    "name": {"type": "string", "description": "the case it solves"},
    "run": dict(RUN, description="the run, as GET /runs/{name} has it"),
    "stages": {"type": "array", "items": _STAGE,
               "description": "its stretches: the first solve, then each continuation; while it solves, the stretch "
                              "it is in comes last"},
    "current": dict(_STAGE, description="the stretch it is in now, or else its last"),
    "solver": dict(_SOLVER, description="the solver log of the stretch it is in (log.foamRun, or log.foamRun_to_<end> "
                                        "for a continuation); stopped: its log ended without End (a Stop's ends "
                                        "with it) or hasn't changed for 5 minutes"),
    "residuals": dict(_TABLE, description="its initial residuals over all its stretches, at most 1500 rows; {} "
                                          "before it has any"),
    "forces": LIVE["properties"]["forces"], "forceInfo": LIVE["properties"]["forceInfo"],
    "steps": _STEPS,
    "judge": dict(LIVE["properties"]["judge"], description="the live judge on the whole run, whose stretches share "
                                                           "their settings (the same limits as abtest.judge); a "
                                                           "transient run's is the transient judge, in time steps, as "
                                                           "GET /judge?case=&window=auto answers it: over the last half "
                                                           "of its time steps (10 to 200), its forces averaged from when they "
                                                           "settled (`settled`), judged again at most every 15 s while "
                                                           "it solves"),
    "now": LIVE["properties"]["now"]}}


@route("GET", "/runs/{name}/live", "A run's page data: its stretches, the solver's iteration and pace, its residuals "
       "and forces, and the live judge (API 1.6)", ok=RUN_LIVE)
def run_live(p, q, b):
    name = _name(p["name"])
    if "run_live" not in _live:
        raise ApiError("unavailable", "the live monitor is not running in this server")
    return _found(_live["run_live"](name), "run " + name)


@route("GET", "/tplans/{name}", "The transient plan a tplan job made of a case: from its latest result, the time "
       "step a transient run of it would need at each Courant number, which cells set it (where they are, their "
       "nearest wall, the flow's speed and their shape there, and the cell set of them it wrote), and the steps and "
       "hours such a run would take (API 1.6)", ok=_ref("tplan"))
def transient_plan(p, q, b):
    doc, why = tplan.of(_name(p["name"]))
    if why:
        raise ApiError(*why)
    return doc


@route("GET", "/variants", "Solver-setting variants an A/B second run can use",
       ok=_items({"type": "object", "required": ["name", "label"],
                  "properties": {"name": {"type": "string"}, "label": {"type": "string"}}}))
def variants(p, q, b):
    return {"items": md_api.variants()}


# --- pictures of the flow (pictures.py): the sets made, a set, one picture -------------------------------------
SET_NAME = {"type": "string", "pattern": pictures.SET.pattern,
            "description": "a set of pictures: the written time pictured, as its folder says it (with _mean: its "
                           "mean flow)"}
_SET = {"case": dict(NAME, description="the case pictured, in the cases folder"), "set": SET_NAME,
        "time": {"type": "string", "description": "the written time pictured, as its folder says it"},
        "mean": {"type": "boolean",
                 "description": "of a transient run's mean flow (UMean and pMean), not of the flow at that time"},
        "kinds": {"type": "array", "items": {"enum": list(pictures.ALL_KINDS)},
                  "description": "what it has, in order (times, a cut over time: API 1.20; fastest, the cells "
                                 "that set the time step: API 1.21)"},
        "made": {"type": ["string", "null"],
                 "description": "when it was made (UTC, ISO 8601); null while a job makes it for the first time"}}
PICTURE_SETS = {"type": "object", "required": list(_SET) + ["count", "job"], "properties": dict(_SET, **{
    "count": {"type": ["integer", "null"], "minimum": 0,
              "description": "its pictures; null while a job makes it for the first time"},
    "job": {"type": ["object", "null"], "required": ["id", "state"],
            "description": "its latest picture job (GET /jobs/{job}): one that made it, or makes it again now; null "
                           "when none did (meshdoctor pictures in a terminal)",
            "properties": {"id": {"type": "string", "pattern": jobs.ID.pattern},
                           "state": {"enum": ["queued", "running", "done", "failed", "cancelled"]}}}})}
PICTURE_SET = {"type": "object", "required": list(_SET) + ["notes", "pictures"], "properties": dict(_SET, **{
    "notes": {"type": "array", "items": {"type": "string"}, "description": "what was left out, and why"},
    "pictures": {"type": "array", "items": {"type": "object", "required": ["file", "kind", "title"], "properties": {
        "file": {"type": "string", "pattern": f"^({'|'.join(pictures.ALL_KINDS)})/" + pictures.FILE.pattern[1:],
                 "description": "<kind>/<file>, which GET /pictures/{case}/{set}/{kind}/{file} serves"},
        "kind": {"enum": list(pictures.ALL_KINDS)},
        "title": {"type": "string", "description": "what it shows"},
        "time": {"type": "string", "pattern": pictures.TIME_NAME.pattern,
                 "description": "the written time a picture of a cut over time (times) shows, as its folder names "
                                "it; its set lists them oldest first (API 1.20)"},
        "dark": {"type": "string", "pattern": f"^({'|'.join(pictures.ALL_KINDS)})/" + pictures.FILE.pattern[1:],
                 "description": "the same picture on a dark background with light ink, for a page in a dark "
                                "theme: <kind>/<its file's name>.dark.png, which GET /pictures/{case}/{set}/{kind}/"
                                "{file} serves too; none in a set made before API 1.31"}}}}})}


def _set(v):
    if not pictures.SET.match(v):
        raise ApiError("bad-request", "bad set: " + SET_NAME["description"])
    return v


def _answer(answer):
    """The document of a (document, why not) answer, or the refusal."""
    doc, why = answer
    if why:
        raise ApiError(*why)
    return doc


@route("GET", "/pictures", "The sets of pictures of the flow in the workspace, newest first: each set made, with its "
       "case, the time pictured, whether it is of a transient run's mean flow, its kinds, how many pictures it has "
       "and when it was made, and each one a picture job is making for the first time; each with its latest job "
       "(API 1.17)", query={"case": {"schema": NAME, "description": "only this case's sets"}},
       ok=_items(PICTURE_SETS))
def list_pictures(p, q, b):
    return {"items": pictures.sets(q.get("case"))}


@route("GET", "/pictures/{case}/{set}", "A set of pictures: each one's file and what it shows, and the notes on what "
       "was left out and why; 409 not-ready while a job makes it for the first time (API 1.17)", ok=PICTURE_SET,
       params={"set": SET_NAME})
def picture_set(p, q, b):
    return _answer(pictures.one(_name(p["case"]), _set(p["set"])))


@route("GET", "/pictures/{case}/{set}/{kind}/{file}", "One picture of a set: the PNG file ParaView made (image/png, "
       "the one answer that isn't JSON).  Only a picture its set lists (or its dark twin: API 1.31) is read, in the "
       "set's own folders and never through a link, and only a PNG file (API 1.17)",
       ok={"type": "string", "contentMediaType": "image/png", "description": "the PNG file"}, ctype="image/png",
       params={"set": SET_NAME, "kind": {"enum": list(pictures.ALL_KINDS)},
               "file": {"type": "string", "pattern": pictures.FILE.pattern, "description": "a plain .png name"}})
def picture(p, q, b):
    return Raw(_answer(pictures.picture(_name(p["case"]), _set(p["set"]), p["kind"], p["file"])), "image/png")


@route("POST", "/pictures/{case}/{set}/delete", "Delete a set of pictures Mesh Doctor made, with its job's log; not "
       "while a job makes it (409 busy), and never a folder it didn't make (422 unsupported).  Needs the token or "
       "pairing key (API 1.17)",
       ok={"type": "object", "required": ["case", "set", "deleted"], "properties": {
           "case": _SET["case"], "set": SET_NAME,
           "deleted": {"type": "integer", "minimum": 0, "description": "how many pictures it had"}}},
       params={"set": SET_NAME})
def delete_pictures(p, q, b):
    return _answer(pictures.delete(_name(p["case"]), _set(p["set"])))


# --- studies (API 1.36) ---------------------------------------------------
STUDY_NAME = {"type": "string", "pattern": study.NAME.pattern,
              "description": "a study's name: letters, digits, _ . - (no leading dot), at most 60 characters"}
_MEAN_NOISE = {"type": ["object", "null"], "required": ["mean", "noise"], "properties": {
    "mean": {"type": "number"},
    "noise": dict(_NUM_OR_NULL, description="how far the mean may still move: the larger of its uncertainty (5 "
                                            "batch means) and its drift, as GET /compare judges a difference; null "
                                            "with too few values to say")}}
STUDY_FORCES = {"type": ["object", "null"], "required": ["Uinf", "rho", "q", "vertical", "window", "verdict", "groups",
                                                          "front", "warnings"],
                "description": "the case's forces over its judge's window, as GET /results/{case} gives them; null "
                               "until it is solved (with why), or for a case that isn't", "properties": {
    "Uinf": dict(_NUM_OR_NULL, description="its free stream's speed, m/s"),
    "rho": dict(_NUM_OR_NULL, description="its air's density, kg/m3"),
    "q": dict(_NUM_OR_NULL, description="its dynamic pressure, 1/2 rho U^2, Pa: CdA and ClA are its forces over it"),
    "vertical": {"enum": ["downforce", "lift"], "description": "what its vertical force is, positive: the same for "
                                                               "each of a study's cases, as most of them give it "
                                                               "(downforce on a tie)"},
    "window": {"type": "object", "description": "the iterations averaged over (from, to], how they were chosen and "
                                                "how many values"},
    "verdict": dict(_TEXT, description="the judge's verdict on its run"),
    "groups": {"type": "array", "description": "each force group, the total first", "items": {
        "type": "object", "required": ["name", "total", "drag", "vertical", "CdA", "ClA", "LD"], "properties": {
            "name": {"type": "string"}, "total": {"type": "boolean", "description": "the whole model's"},
            "drag": dict(_MEAN_NOISE, description="N"), "vertical": dict(_MEAN_NOISE, description="N"),
            "CdA": dict(_MEAN_NOISE, description="m2: its drag over q"),
            "ClA": dict(_MEAN_NOISE, description="m2: its vertical force over q, positive downforce on a model "
                                                 "with downforce"),
            "LD": dict(_NUM_OR_NULL, description="its vertical force over its drag")}}},
    "front": dict(_MEAN_NOISE, description="%: the share of the whole model's vertical force on the front axle, "
                                           "with the case's axles (POST /cases/{case}/axles); null without"),
    "warnings": {"type": "array", "items": {"type": "string"}}}}
STUDY_POINT = {"type": "object", "required": ["value", "case", "state", "iteration", "error"], "properties": {
    "value": {"type": "number", "description": "its value of the setting the study varies"},
    "case": {"type": "string", "description": "its case in the cases folder: <study>-1, <study>-2, ..."},
    "state": {"enum": list(study.CASE_STATES),
              "description": "waiting: not made yet, or to go on; stopped: a Stop on its run ended it part way, "
                             "and the study with it; cancelled: the study was cancelled while it ran"},
    "iteration": dict(_INT_OR_NULL, description="the iteration it is solved to, once its solve has ended"),
    "error": dict(_TEXT, description="why it failed, naming no folders"),
    "forces": STUDY_FORCES,
    "why": dict(_TEXT, description="why a solved or stopped case has no forces to give")}}
STUDY = {"type": "object", "required": ["name", "template", "size", "setting", "label", "unit", "values", "settings",
                                         "to", "np", "created", "started", "finished", "state", "step", "fraction",
                                         "time", "error", "points", "links"], "properties": {
    "name": STUDY_NAME,
    "template": {"type": "string", "description": "the template its cases are made from (GET /templates)"},
    "size": {"enum": templates.SIZES, "description": "their mesh size"},
    "setting": {"type": "string", "description": "the setting it varies, by its name in GET /templates"},
    "label": {"type": "string", "description": "that setting's label (Ground clearance)"},
    "unit": {"type": "string", "description": "its unit (mm)"},
    "values": {"type": "array", "items": {"type": "number"}, "description": "its values, in the order solved"},
    "settings": dict(SETTINGS, description="the template's other settings, the same for each case (every one)"),
    "to": {"type": "integer", "description": "the iteration each case is solved to"},
    "np": {"type": "integer", "description": "the processes each case's solve takes from its start"},
    "created": {"type": "string", "description": "when it was made (UTC)"},
    "started": dict(_TEXT, description="when it last started, or went on (UTC)"),
    "finished": dict(_TEXT, description="when it last ended (UTC); null while it runs"),
    "state": {"enum": ["waiting", "running", "done", "failed", "stopped", "cancelled", "interrupted"],
              "description": "done: every case solved; failed: it went through every case and one or more failed "
                             "(going on with it tries them again); stopped: a Stop on one of its runs ended it there; "
                             "interrupted: its file says running but nothing runs it (the computer restarted, or its "
                             "job was killed)"},
    "step": {"type": "string", "description": "where it is: <case> (<k> of <n>): <its run's step>"},
    "fraction": {"type": "number", "minimum": 0, "maximum": 1, "description": "how far through its cases it is"},
    "time": {"type": "string", "description": "when it last changed (UTC)"},
    "error": dict(_TEXT, description="why it failed or stopped, naming no folders"),
    "points": {"type": "array", "items": STUDY_POINT, "description": "its cases, in the order of its values"},
    "links": {"type": "object", "description": "itself and its table for a lap simulation"}}}
STUDY_ONE = dict(STUDY, required=STUDY["required"] + ["peaks"], properties=dict(STUDY["properties"], peaks={
    "type": "array", "description": "for each force group in every solved case, where its ClA is highest", "items": {
        "type": "object", "required": ["group", "value", "ClA", "edge", "clear"], "properties": {
            "group": {"type": "string"}, "value": {"type": "number", "description": "the setting's value there"},
            "ClA": dict(_MEAN_NOISE, type="object"),
            "edge": {"type": "boolean", "description": "at the lowest or highest value solved: the peak may lie "
                                                       "beyond them"},
            "clear": {"type": ["boolean", "null"],
                      "description": "higher than each neighbour by more than their noise added in quadrature; "
                                     "null while a noise isn't known"}}}}))


def _study_out(doc):
    me = f"{PREFIX}/studies/{doc['name']}"
    out = dict(doc, links={"self": me, "csv": me + "/csv"})
    if "peaks" in doc:
        out["points"] = [dict(p, links={"run": f"{PREFIX}/runs/{p['case']}",
                                        "results": f"{PREFIX}/results/{p['case']}"}) for p in doc["points"]]
    return out


def _study(v):
    if not study.NAME.match(v):
        raise ApiError("bad-request", "bad study name: " + study.NAME_RULE)
    return v


@route("GET", "/studies", "The studies in the workspace, newest first: each one's plan (its template, the setting it "
       "varies and its values), its state and step, and each case's state, without their forces (API 1.36)",
       ok=_items(STUDY))
def list_studies(p, q, b):
    return {"items": [_study_out(d) for d in study.listing()]}


@route("GET", "/studies/{name}", "One study: its plan, its state, and each case's state and, once it is solved, its "
       "forces over its judge's window (each force group's drag, vertical force, CdA and ClA, each with its noise; "
       "with the case's axles its share on the front axle), and for each group where its ClA is highest, at an end of "
       "the values or inside them, and clear of its neighbours' noise or not (API 1.36)",
       ok=STUDY_ONE, params={"name": STUDY_NAME})
def get_study(p, q, b):
    return _study_out(_answer(study.describe(_study(p["name"]))))


@route("GET", "/studies/{name}/csv", "A study's table for a lap simulation (text/csv): a row per solved case in the "
       "order of the setting, with the whole model's ClA, CdA and share on the front axle and their noise, its "
       "vertical force and drag in N, each other force group's ClA and CdA, the speed, the air's density, the judge's "
       "verdict and the case (API 1.36)",
       ok={"type": "string", "contentMediaType": "text/csv", "description": "the table, a header row first"},
       ctype="text/csv", params={"name": STUDY_NAME})
def study_csv(p, q, b):
    return Raw(_answer(study.csv_text(_study(p["name"]))).encode("utf-8"), "text/csv; charset=utf-8")


# --- jobs -----------------------------------------------------------------
# One entry per kind: the params it takes (a JSON Schema, also used in the
# OpenAPI document) and how to start it.  Every job works on copies.

def _params(props, required):
    return {"type": "object", "required": required, "additionalProperties": False, "properties": props}


REPLACE = {"type": "boolean", "default": False,
           "description": "replace an existing run of the same name (its results are deleted)"}


def _set_link(n, p):
    """A picture job's link to the set it makes (GET /pictures/{case}/{set})."""
    at = p.get("time")
    return {"pictures": f"{PREFIX}/pictures/{n}/{pictures.set_name(at, p.get('mean') is True)}"} \
        if isinstance(at, str) else {}


JOBS = {
    "repair": {
        "summary": "copy a source case, checkMesh, repair the copy, checkMesh again",
        "params": _params({"source": dict(NAME, description="source case (GET /cases)"),
                           "name": dict(NAME, description="name of the new workspace run"),
                           "profile": {"enum": ["openfoam", "strict"], "default": "openfoam"},
                           "replace": REPLACE}, ["source", "name"]),
        "start": lambda a: md_api.start(a["source"], a["name"], a["profile"], replace=a["replace"]),
        "links": lambda n, p: {"repair": f"{PREFIX}/repairs/{n}", "log": f"{PREFIX}/repairs/{n}/log"},
    },
    "abtest": {
        "summary": "solve the original and the repaired mesh with the same settings and compare",
        "params": _params({"name": dict(NAME, description="a finished repair run (GET /repairs)"),
                           "iters": {"type": "integer", "minimum": 20, "maximum": 2000, "default": 200},
                           "init": {"enum": ["auto", "0.warm", "0.cold", "0"], "default": "auto",
                                    "description": "the case's folder both runs start from; auto: 0.warm when "
                                                   "the case has one, else 0"},
                           "variant": {"type": "string", "default": "",
                                       "description": "solver-setting variant for the second run (GET /variants)"},
                           "replace": REPLACE}, ["name"]),
        "start": lambda a: md_api.ab_start(a["name"], a["iters"], a["init"], a["variant"], replace=a["replace"]),
        "links": lambda n, p: {"abtest": f"{PREFIX}/abtests/{n}", "live": f"{PREFIX}/abtests/{n}/live"},
    },
    "abextend": {
        "summary": "continue the second run of a finished A/B test and judge it again",
        "params": _params({"name": dict(NAME, description="an A/B test (GET /abtests)"),
                           "to": {"type": "integer", "minimum": 21, "maximum": 5000,
                                  "description": "continue to this iteration, past the one the second run is at "
                                                 "now (the A/B test's iterations, or where an earlier extension "
                                                 "ended)"}}, ["name", "to"]),
        "start": lambda a: md_api.ab_extend(a["name"], a["to"]),
        "links": lambda n, p: {"abtest": f"{PREFIX}/abtests/{n}", "live": f"{PREFIX}/abtests/{n}/live"},
    },
    "case": {
        "summary": "make a new case from a template: copy it into the cases folder under a new name and mesh it",
        "params": _params({"template": dict(NAME, description="a template (GET /templates)"),
                           "size": {"enum": templates.SIZES, "default": "medium",
                                    "description": "one of the template's mesh sizes"},
                           "name": dict(NAME, description="the new case's folder in the cases folder: a name not "
                                                          "taken there"),
                           "settings": dict(SETTINGS, description="the template's settings (GET /templates) to make "
                                                                  "it with, each a number in its unit within its "
                                                                  "range; the template's own value for any not given "
                                                                  "(API 1.27)"),
                           "replace": {"type": "boolean", "default": False,
                                       "description": "make again a case of the same name that an earlier case job "
                                                      "made (deleted first, with everything in it); a case Mesh "
                                                      "Doctor didn't make is never replaced"}}, ["template", "name"]),
        "start": lambda a: templates.start(a["template"], a["size"], a["name"], replace=a["replace"],
                                           settings=a.get("settings")),
        "links": lambda n, p: {"cases": f"{PREFIX}/cases"},
    },
    "solve": {
        "summary": "solve a case Mesh Doctor made to an iteration: while none is written it splits the case, starts "
                   "the flow with potentialFoam and runs foamRun; once one is written it continues from the latest. "
                   "With a source, it first makes the case as a copy of a case you made; with a template, it first "
                   "makes it from the template, as a case job does; with a steady run, it first makes it a transient "
                   "run of that one, solved in time to a time in s",
        "params": _params({"name": dict(NAME, description="a case in the cases folder that Mesh Doctor made (a case "
                                                          "job's, or a copy); with a source or a template, the new "
                                                          "case it makes, a name not taken there"),
                           "source": dict(NAME, description="a case you made, to solve a copy of: its mesh and "
                                                            "settings, not its results, are copied into the cases "
                                                            "folder as name (a case you made is never changed). It "
                                                            "needs its mesh joined, its 0 (or 0.orig) fields and a "
                                                            "steady foamRun setup"),
                           "template": dict(NAME, description="a template (GET /templates) to make the case from "
                                                              "first, as a case job does (Verify install: the Ahmed "
                                                              "body's coarse mesh, solved to 2000)"),
                           "size": {"enum": templates.SIZES, "description": "with a template: one of its mesh sizes "
                                                                            "(default: the template's own)"},
                           "settings": dict(SETTINGS, description="with a template: its settings to make the case "
                                                                  "with, as a case job's (API 1.27)"),
                           "steady": dict(NAME, description="a solved steady run (GET /runs) to start a "
                                                            "transient run of: the new case name takes its mesh, "
                                                            "settings and latest result, and is solved in time "
                                                            "from there, with no potentialFoam (API 1.6)"),
                           "maxCo": {"type": "number", "minimum": 0, "maximum": 20,
                                     "description": "with steady: the largest Courant number the time step keeps "
                                                    "to (default 1; DDES 2 or less)"},
                           "model": {"enum": ["DDES", "URANS"],
                                     "description": "with steady: DDES (kOmegaSSTDES with F2 shielding: the wake's "
                                                    "eddies resolved, the boundary layers RANS; the default), or "
                                                    "URANS (the steady run's RAS model, in time)"},
                           "writes": {"type": "integer", "minimum": 1, "maximum": WRITES_MAX,
                                      "description": "for a transient run, new (with steady) or continued: the times "
                                                     "each stretch writes, evenly to its end, each kept (a new "
                                                     "one's default 4; a continuation's, the run's own), which its "
                                                     "later stretches write too (API 1.10)"},
                           "to": {"type": "number", "minimum": 0, "maximum": solve.MAX_ITERS,
                                  "description": "the iteration to solve to (a whole number; 2000 by default), or "
                                                 "for a transient run the time in s (a new one's default: 8 flow "
                                                 "times over the body, 8 L/U); past the latest written one"},
                           "np": {"type": "integer", "minimum": 1, "maximum": 64, "default": 4,
                                  "description": "processes for a solve from iteration 0 (1: not split); a "
                                                 "continuation keeps the run's own"}}, ["name"]),
        "start": lambda a: solve.start(a["name"], a.get("to"), a["np"], a.get("source"), a.get("template"),
                                       a.get("size"), a.get("steady"), a.get("maxCo"), a.get("model"),
                                       a.get("writes"), a.get("settings")),
        "links": lambda n, p: {"run": f"{PREFIX}/runs/{n}"},
    },
    "tplan": {
        "summary": "plan a transient run of a solved case: from its latest result, the time step its mesh allows at "
                   "each Courant number, which cells set it, and the steps and hours such a run would take. The case "
                   "is only read: OpenFOAM works in a throwaway shadow case of links to it, and the cell set of the "
                   "fastest cells goes in the workspace, beside the plan",
        "params": _params({"name": dict(NAME, description="a case in the cases folder with a solved result: a run "
                                                          "(GET /runs), or a case you made (GET /cases)")}, ["name"]),
        "start": lambda a: tplan.start(a["name"]),
        "links": lambda n, p: {"tplan": f"{PREFIX}/tplans/{n}"},
    },
    "yplus": {
        "summary": "work out y+ on each wall of a solved case at its latest result, with OpenFOAM's yPlus and foamToVTK "
                   "of its walls: each wall's y+ weighted by area, against the range its wall treatment needs; a "
                   "transient run's from its mean flow. The case is only read: OpenFOAM works in a throwaway shadow "
                   "case of links to it, with every file it writes outside the case (API 1.30)",
        "params": _params({"name": dict(NAME, description="a case in the cases folder with a solved result: a run "
                                                          "(GET /runs), or a case you made (GET /cases)")}, ["name"]),
        "start": lambda a: yplus.start(a["name"]),
        "links": lambda n, p: {"yplus": f"{PREFIX}/yplus/{n}"},
    },
    "parts": {
        "summary": "work out the forces on each wall of a solved case at its latest result, with OpenFOAM's forces on "
                   "each wall patch, and group them into parts by name (GET /parts/{case}); a transient run's from its "
                   "mean flow. The case is only read: OpenFOAM works in a throwaway shadow case of links to it, with "
                   "every file it writes outside the case (API 1.33)",
        "params": _params({"name": dict(NAME, description="a case in the cases folder with a solved result: a run "
                                                          "(GET /runs), or a case you made (GET /cases)")}, ["name"]),
        "start": lambda a: parts.start(a["name"]),
        "links": lambda n, p: {"parts": f"{PREFIX}/parts/{n}"},
    },
    "pictures": {
        "summary": "make pictures of a solved case's flow with ParaView, offscreen, at a written time, or of a "
                   "transient run's mean flow: cuts from its cut list (cuts.json) or made from its model's size, its "
                   "vortices, and any spot of unphysical pressure on its walls (Cp below -5: a numerical error). The "
                   "case is only read: ParaView reads it through a folder of links, and the pictures go in the "
                   "workspace, with a list of them; a computer's first set starts with ParaView's self test (API "
                   "1.15; the mean flow and the self test, API 1.16). The one exception: a time of a run Mesh Doctor "
                   "made that is still split onto its processes is joined first, into the run's own folder, as its "
                   "solve joins the latest of each stretch (API 1.19). Asked for, a cut over time: the first cut's "
                   "speed at each written time up to the one pictured, read as they are kept; and a mean flow's cuts "
                   "show how much the speed swings about it (API 1.20). Asked for, the cells that set the time step: "
                   "the 100 with the highest Courant number at that time, as a transient plan finds them, written "
                   "alone by foamToVTK through links in the set's folder and drawn with the walls, from three sides "
                   "and each of the three fastest places close up; not of a mean flow (API 1.21)",
        "params": _params({"name": dict(NAME, description="a case in the cases folder with a written result: a run "
                                                          "(GET /runs), or a case you made (GET /cases)"),
                           "time": {"type": "string", "default": "", "pattern": r"^([0-9][0-9.eE+-]*)?$",
                                    "description": "the written time to picture, as its folder says it (default: "
                                                   "the latest; with mean, the latest with a mean flow). One still "
                                                   "split onto the case's processes (GET /runs' times, not joined) "
                                                   "is joined first, into the run's own folder, when Mesh Doctor "
                                                   "made the run; a case you made is read as it is, split (API "
                                                   "1.19)"},
                           "kinds": {"type": "string", "default": ",".join(pictures.KINDS),
                                     "pattern": "^({0})(,({0}))*$".format("|".join(pictures.ALL_KINDS)),
                                     "description": "what to make, comma-separated: cuts, vortices, spots, times (a "
                                                    "cut over time: the first cut's speed at each written time up to "
                                                    "the one pictured, at most 50 evenly picked, each read as it is "
                                                    "kept, joined or split, none joined for it: API 1.20) and fastest "
                                                    "(the cells that set the time step, with the walls; not with "
                                                    "mean: API 1.21)"},
                           "mean": {"type": "boolean", "default": False,
                                    "description": "a transient run's mean flow (UMean and pMean) in place of the "
                                                   "flow at that time: a time written once its averaging is on (GET "
                                                   "/runs' averaging); its set is <time>_mean (API 1.16)"}},
                          ["name"]),
        "start": lambda a: pictures.start(a["name"], a["time"] or None, tuple(dict.fromkeys(a["kinds"].split(","))),
                                          a["mean"]),
        "links": _set_link,
    },
    "study": {
        "summary": "make and solve a template's cases over one of its settings in turn (a sweep: the wheel and wing "
                   "template's speed, wing angle or ground clearance, its ride height), each as a solve job with a "
                   "template makes and solves one, holding the one big job's place from the first to the last; or, "
                   "with its name alone, go on with a study where it stopped: a case solved is kept, one stopped part "
                   "way is continued, and one that failed or whose making didn't finish is made again. Its cases are "
                   "<name>-1, <name>-2, ... in the cases folder, each an ordinary run (API 1.36)",
        "params": _params({"name": dict(STUDY_NAME, description="a new study's name (its cases' names, <name>-1 to "
                                                                "<name>-n, free in the cases folder), or one to go on "
                                                                "with, given alone"),
                           "template": dict(NAME, description="a new study's template (GET /templates), one with "
                                                              "settings"),
                           "size": {"enum": templates.SIZES, "description": "a new study's mesh size (default: the "
                                                                            "template's own)"},
                           "setting": {"type": "string", "pattern": r"^[A-Za-z][A-Za-z0-9]{0,30}$",
                                       "description": "the setting it varies, by its name in GET /templates"},
                           "values": {"type": "array", "items": {"type": "number"},
                                      "description": f"its values, {study.MIN_VALUES} to {study.MAX_VALUES}, each in "
                                                     "the setting's range and each once, solved in this order"},
                           "settings": dict(SETTINGS, description="the template's other settings, the same for each "
                                                                  "case (the template's own for any not given)"),
                           "to": {"type": "integer", "minimum": 1, "maximum": solve.MAX_ITERS,
                                  "description": f"the iteration each case is solved to (default {study.TO})"},
                           "np": {"type": "integer", "minimum": 1, "maximum": 64,
                                  "description": f"processes for each case's solve from its start (default "
                                                 f"{study.NP}; going on with a study: its own unless given)"}},
                          ["name"]),
        "start": lambda a: study.start(a["name"], a.get("template"), a.get("size"), a.get("setting"),
                                       a.get("values"), a.get("settings"), a.get("to"), a.get("np")),
        "links": lambda n, p: {"study": f"{PREFIX}/studies/{n}"},
    },
}
JOB_REQUEST = {"oneOf": [
    {"type": "object", "required": ["kind", "params"], "additionalProperties": False,
     "description": j["summary"],
     "properties": {"kind": {"enum": [k]}, "params": j["params"]}} for k, j in JOBS.items()]}
def _job_out(job):
    """A job document with the links a client follows (the job, cancelling it, its run)."""
    me = f"{PREFIX}/jobs/{job['id']}"
    params = job.get("params") if isinstance(job.get("params"), dict) else {}
    return dict(job, links={"self": me, "cancel": me + "/cancel", **JOBS[job["kind"]]["links"](job["name"], params)})


def _job(job_id):
    if not jobs.ID.match(job_id):
        raise ApiError("bad-request", "bad job id")
    job = jobs.get(job_id)
    if job is None:
        raise ApiError("not-found", "no job " + job_id)
    return job


@route("GET", "/machine", "The computer this engine runs on, as Linux sees it (inside WSL: what WSL was given): "
       "processors, cores and memory, for the app's size estimator",
       ok={"type": "object", "required": ["cpus", "cores", "memoryMb", "ramLimitMb"], "properties": {
           "cpus": {"type": ["integer", "null"], "description": "logical processors"},
           "cores": {"type": ["integer", "null"],
                     "description": "physical cores (/proc/cpuinfo), so the threads of one core count once; "
                                    "null when it doesn't say"},
           "memoryMb": {"type": ["integer", "null"], "description": "all the memory Linux may use (MemTotal)"},
           "ramLimitMb": {"type": ["integer", "null"],
                          "description": "the ram_limit_mb setting: the most memory a job may use; null if none"}}})
def machine(p, q, b):
    return ramguard.machine()


_SOLVES = {"type": ["object", "null"], "required": ["several", "one"], "properties": {
    "several": {"type": "integer", "minimum": 0, "description": "on several processes"},
    "one": {"type": "integer", "minimum": 0, "description": "on one process"}}}
DISK_CASE = {"type": ["object", "null"], "required": ["name", "copyMb", "transientMb", "solveMb", "continueMb"],
             "description": "with `case`: what solving it takes on the disk", "properties": {
    "name": NAME,
    "copyMb": {"type": "integer", "minimum": 0,
               "description": "a copy of it, as a solve of a case you made makes one: its mesh, settings and initial "
                              "fields, as the copy walks it (links followed)"},
    "transientMb": {"type": ["integer", "null"], "minimum": 0,
                    "description": "a transient run of it: its copy, with its latest result in place of its initial "
                                   "fields; null when it has no joined result to start from"},
    "solveMb": dict(_SOLVES, description="what a solve of it from the start writes as it goes: its split and its "
                                         "written times (meshdoctor/diskguard.py), as a solve of a copy of it or of a "
                                         "transient run of it does too; null when it has no mesh to measure"),
    "continueMb": dict(_SOLVES, description="what a continuation of it writes as it goes: on several processes its "
                                            "latest time joined, and its written times when it keeps every one "
                                            "(purgeWrite 0), a transient run's with its averaged flow, `writes` of "
                                            "them (else its own); null when it has no mesh to measure"),
    "transientSolveMb": dict(_SOLVES, description="what a transient run of it writes as it goes from the start: its "
                                                  "split, and its `writes` written times (else 4), each kept, with its "
                                                  "averaged flow, and on several processes its latest time joined; "
                                                  "null when it has no joined result to start from, or no mesh to "
                                                  "measure (API 1.9)")}}
DISK_TEMPLATE = {"type": ["object", "null"], "required": ["name", "size", "madeMb", "solveMb"],
                 "description": "with `template`: what a solve job that makes a case of it takes on the disk, as its "
                                "disk guard counts it (API 1.13)", "properties": {
    "name": NAME,
    "size": {"enum": templates.SIZES, "description": "the mesh size it counts: `size`, else the template's own"},
    "madeMb": {"type": "integer", "minimum": 0,
               "description": "the new case: its mesh and the sets snappyHexMesh writes of its layers, from the cells "
                              "it makes, as GET /disk/case counts them"},
    "solveMb": dict(_SOLVES, type="object",
                    description="what its solve writes as it goes from the start: its split and its written times "
                                "(meshdoctor/diskguard.py); the disk guard counts the new case and this")}}


@route("GET", "/disk", "The free space for a new case in the cases folder, which the disk guard checks a solve "
       "against, and with `case`, what solving that case takes on the disk, in MB (API 1.7); with `template`, what a "
       "solve that makes a case of it takes, as Verify install's does (API 1.13)",
       query={"case": {"schema": NAME, "description": "a case in the cases folder (GET /cases)"},
              "writes": {"schema": {"type": "integer", "minimum": 1, "maximum": WRITES_MAX},
                         "description": "with `case`: the times each stretch of a transient run writes, for "
                                        "transientSolveMb (a new transient run of it) and, when it is a transient "
                                        "run, continueMb (API 1.10)"},
              "template": {"schema": NAME, "description": "a template (GET /templates), for what a solve job that "
                                                          "makes a case of it takes (API 1.13)"},
              "size": {"schema": JOBS["solve"]["params"]["properties"]["size"],
                       "description": "with `template`: one of its mesh sizes (default: the template's own), as a "
                                      "solve job takes it (API 1.13)"}},
       ok={"type": "object", "required": ["freeMb", "keepMb", "case"], "properties": {
           "freeMb": {"type": ["integer", "null"], "minimum": 0,
                      "description": "the free space for a new case in the cases folder: its disk's, and inside WSL 2 "
                                     "at most that of the Windows drive that holds Linux's own disk; null when it "
                                     "can't be read"},
           "keepMb": {"type": "integer", "minimum": 0,
                      "description": "kept free for everything else: the disk guard refuses a solve when the new case "
                                     "it makes, what it writes and this are more than freeMb"},
           "case": DISK_CASE, "template": DISK_TEMPLATE}})
def disk(p, q, b):
    import diskguard
    root = md_api.run_dir()
    doc = {"freeMb": diskguard.free_mb(root), "keepMb": diskguard.KEEP_MB, "case": None, "template": None}
    if q.get("size") and not q.get("template"):
        raise ApiError("bad-request", "a mesh size goes with a template")
    if q.get("case"):
        if not os.path.isfile(os.path.join(root, q["case"], "system", "controlDict")):
            raise ApiError("not-found", "no case " + q["case"] + " in the cases folder")
        doc["case"] = solve.disk(q["case"], q.get("writes"))
    if q.get("template"):
        why = templates.problem(q["template"], q.get("size") or solve.own_size(q["template"]))
        if why:
            raise ApiError(*why)
        doc["template"] = solve.template_disk(q["template"], q.get("size"))
    return doc


DISK_JOB = {"type": "object", "required": ["needMb", "freeMb", "keepMb", "folder"], "properties": {
    "needMb": {"type": ["integer", "null"], "minimum": 0,
               "description": "what the job writes on the disk as it goes, as the engine's disk guard counts it before "
                              "the job starts (meshdoctor/diskguard.py); null when it can't be measured, and the "
                              "guard lets the job through"},
    "freeMb": {"type": ["integer", "null"], "minimum": 0,
               "description": "the free space of the disk it writes on (inside WSL 2, at most that of the Windows "
                              "drive that holds Linux's own disk); null when it can't be read"},
    "keepMb": {"type": "integer", "minimum": 0,
               "description": "kept free for everything else: the disk guard refuses the job when what it writes and "
                              "this are more than freeMb"},
    "folder": {"enum": ["workspace", "cases"],
               "description": "where it writes: the engine's workspace (a repair, an A/B test, a set of pictures) or "
                              "its cases folder (a new case)"}}}


def _disk_job(planned, folder):
    """A GET /disk/{kind} answer, from what a job's start works out for its disk guard: ((MB, folder, what), None),
    or (None, the refusal the job's start would give), which this gives too."""
    import diskguard
    disk, why = planned
    if why:
        raise ApiError(why.get("code", "bad-request"), why.get("error", "refused"))
    return {"needMb": disk[0], "freeMb": diskguard.free_mb(disk[1]), "keepMb": diskguard.KEEP_MB, "folder": folder}


def _job_query(kind, name, description=None):
    """A GET /disk/{kind} query parameter that is job `kind`'s own parameter `name` (its schema from JOBS)."""
    sch = JOBS[kind]["params"]["properties"][name]
    return {"schema": sch, "description": description or sch.get("description", "")}


@route("GET", "/disk/repair", "What a repair of a case writes in the engine's workspace, as the disk guard counts it "
       "before the repair starts (its copy, a backup of each mesh's points, the sets it writes, and room to collapse "
       "faces in the mesh it repairs), and the free space there, in MB (API 1.12)",
       query={"source": {"schema": NAME, "required": True, "description": "the case to repair (GET /cases)"}},
       ok=DISK_JOB)
def disk_repair(p, q, b):
    return _disk_job(md_api.repair_disk(q["source"]), "workspace")


@route("GET", "/disk/abtest", "What an A/B test of a finished repair writes in the engine's workspace, as the disk "
       "guard counts it before the test starts (a copy of the case for each run it solves, with its split and two "
       "written times; one run when it reuses an earlier test's first run), and the free space there, in MB "
       "(API 1.12)",
       query={"name": {"schema": NAME, "required": True, "description": "a finished repair run (GET /repairs)"},
              "iters": _job_query("abtest", "iters", "each run's iterations, as the test would take them (an earlier "
                                                     "test's first run is reused only with the same ones)"),
              "init": _job_query("abtest", "init"), "variant": _job_query("abtest", "variant")},
       ok=DISK_JOB)
def disk_abtest(p, q, b):
    return _disk_job(md_api.ab_disk(q["name"], q["iters"], q["init"], q["variant"]), "workspace")


@route("GET", "/disk/abextend", "What running an A/B test's second run longer writes in the engine's workspace, as the "
       "disk guard counts it before it starts (the times it writes, split), and the free space there, in MB "
       "(API 1.12)",
       query={"name": {"schema": NAME, "required": True, "description": "an A/B test (GET /abtests)"},
              "to": dict(_job_query("abextend", "to"), required=True)},
       ok=DISK_JOB)
def disk_abextend(p, q, b):
    return _disk_job(md_api.extend_disk(q["name"], q["to"]), "workspace")


@route("GET", "/disk/case", "What making a new case from a template writes in the cases folder, as the disk guard "
       "counts it before the case job starts (its mesh, and the sets snappyHexMesh writes of its layers), and the "
       "free space there, in MB (API 1.12)",
       query={"template": {"schema": NAME, "required": True, "description": "a template (GET /templates)"},
              "size": _job_query("case", "size")},
       ok=DISK_JOB)
def disk_case(p, q, b):
    return _disk_job(templates.disk_of(q["template"], q["size"]), "cases")


DISK_PICTURES = dict(DISK_JOB, required=DISK_JOB["required"] + ["join"], properties=dict(DISK_JOB["properties"], join={
    "type": ["object", "null"], "required": ["time", "processes", "needMb", "freeMb", "sameDisk"],
    "description": "when the time pictured is still split onto the processes of a run Mesh Doctor made, the job joins "
                   "it first, into the run's own folder in the cases folder (reconstructPar), and this is what that "
                   "writes; null when it doesn't (a joined time, or a case you made, which is read as it is) "
                   "(API 1.19)", "properties": {
        "time": {"type": "string", "description": "the time it joins, as its folders say it"},
        "processes": {"type": "integer", "minimum": 1, "description": "the processes it is split onto"},
        "needMb": {"type": ["integer", "null"], "minimum": 0,
                   "description": "the joined time, counted as its fields take split (joined, they take a little "
                                  "less: the faces the processes share go)"},
        "freeMb": {"type": ["integer", "null"], "minimum": 0,
                   "description": "the free space of the run's folder's disk; null when it can't be read"},
        "sameDisk": {"type": "boolean",
                     "description": "it is the workspace's disk, so the guard counts the set and the join together "
                                    "against freeMb"}}}))


@route("GET", "/disk/pictures", "What a picture job writes in the engine's workspace, as the disk guard counts it "
       "before the job starts (about 0.3 MB a picture: one per colour of each cut, per vortex level and view, "
       "and the worst spot's three views), and the free space there, in MB (API 1.18); and a time it joins first, "
       "split onto the processes of a run Mesh Doctor made, in the run's own folder (API 1.19)",
       query={"name": dict(_job_query("pictures", "name"), required=True), "time": _job_query("pictures", "time"),
              "kinds": _job_query("pictures", "kinds"), "mean": _job_query("pictures", "mean")},
       ok=DISK_PICTURES)
def disk_pictures(p, q, b):
    import diskguard
    planned, why = pictures.disk_of(q["name"], q["time"] or None, tuple(dict.fromkeys(q["kinds"].split(","))),
                                    q["mean"])
    doc = _disk_job((planned and planned["set"], why), "workspace")
    join = planned["join"]
    doc["join"] = None if join is None else {
        "time": planned["time"], "processes": join[2], "needMb": join[0], "freeMb": diskguard.free_mb(join[1]),
        "sameDisk": diskguard.same_disk(join[1], planned["set"][1])}
    return doc


NULL_TEXT = {"type": ["string", "null"]}
CELLS = {"type": ["integer", "null"], "minimum": 0}
READINESS = {"type": "object", "required": ["ready", "checks", "memory", "checked"], "properties": {
    "ready": {"type": "boolean",
              "description": "no check failed: a repair, an A/B test and a solve can run here (a warning doesn't "
                             "stop them)"},
    "checks": {"type": "array", "items": {
        "type": "object", "required": ["id", "label", "group", "state", "found", "fix", "command"], "properties": {
            "id": {"type": "string",
                   "description": "python, numpy, cases, workspace, openfoam, pvbatch (API 1.14), memory, or a "
                                  "program's name"},
            "label": {"type": "string"},
            "group": {"enum": ["python", "folders", "openfoam", "programs", "pictures", "memory"],
                      "description": "programs are checked only once an OpenFOAM environment is found; pictures: "
                                     "ParaView's pvbatch, which only pictures of the flow need, so a warning without "
                                     "it (API 1.14)"},
            "state": {"enum": ["ok", "warn", "fail"]},
            "found": {"type": "string", "description": "what the check found"},
            "fix": dict(NULL_TEXT, description="what to do about a warning or a failure; a command, setting or "
                                               "file name in it is in backticks"),
            "command": dict(NULL_TEXT, description="the command for the fix, to copy: one that does it, or one "
                                                   "that shows what it needs")}}},
    "memory": {"type": "object", "required": ["availableMb", "limitMb", "cells"], "properties": {
        "availableMb": {"type": ["integer", "null"],
                        "description": "the memory free now (MemAvailable), at most ram_limit_mb: what the RAM "
                                       "guard checks a job against; null when it is unknown"},
        "limitMb": {"type": ["integer", "null"], "description": "the ram_limit_mb setting; null if none"},
        "cells": {"type": "object", "required": ["repair", "solve"],
                  "properties": {"repair": CELLS, "solve": CELLS},
                  "description": "the largest mesh, in cells, that the RAM guard lets a repair or a solve take in "
                                 "that memory; null when it is unknown"}}},
    "checked": {"type": "string", "description": "when the checks ran (UTC)"}}}
# One check at a time: a request that comes while one runs gets its answer, and one just after reuses it.
_check = {"lock": threading.Lock(), "at": -1e9, "doc": None}
CHECK_REUSE_S = 2.0


@route("GET", "/check", "Is this computer ready?  `meshdoctor check` as JSON: Python, numpy, the folders, "
       "OpenFOAM 14, the programs a repair, an A/B test and a solve run, ParaView for pictures of the flow (API "
       "1.14), and the memory, each with what was found and the fix, never this machine's folders (API 1.4)",
       ok=READINESS)
def readiness(p, q, b):
    asked = time.monotonic()
    with _check["lock"]:
        if _check["doc"] is None or _check["at"] < asked - CHECK_REUSE_S:
            import selfcheck                # sources OpenFOAM's bashrc in a shell: a second or two
            _check["doc"] = selfcheck.report()
            _check["at"] = time.monotonic()
        return _check["doc"]


@route("GET", "/jobs", "Jobs on this worker, newest first, with their progress",
       query={"state": {"schema": {"enum": ["queued", "running", "done", "failed", "cancelled"]},
                        "description": "only jobs in this state"},
              "limit": {"schema": {"type": "integer", "minimum": 1, "maximum": 1000, "default": 50}}},
       ok=_items(_ref("job")))
def list_jobs(p, q, b):
    return {"items": [_job_out(j) for j in jobs.list_jobs(state=q.get("state"), limit=q["limit"])]}


@route("GET", "/jobs/{job}", "One job: state, progress (the tool's own step), exit code, error", ok=_ref("job"))
def get_job(p, q, b):
    return _job_out(_job(p["job"]))


@route("POST", "/jobs/{job}/cancel",
       "Stop a queued or running job and everything it started.  Needs the token or pairing key.",
       ok=_ref("job"))
def cancel_job(p, q, b):
    if _job(p["job"])["state"] not in jobs.ACTIVE:
        raise ApiError("finished", "job already finished")
    return _job_out(jobs.cancel(p["job"]))


@route("POST", "/jobs",
       "Start a repair, A/B test, A/B extension, new case, solve, transient plan, set of pictures, wall y+, forces "
       "per part or study.  Needs the launch token (X-MD-Token) or the pairing key (X-MD-Key).", body=JOB_REQUEST,
       ok=_ref("job"), status=202)
def start_job(p, q, b):
    if not isinstance(b, dict) or b.get("kind") not in JOBS:
        raise ApiError("bad-request", "body must be {\"kind\": one of %s, \"params\": {...}}" % sorted(JOBS))
    job = JOBS[b["kind"]]
    extra = sorted(set(b) - {"kind", "params"})
    params = b.get("params", {})
    problems = [f"unexpected {k}" for k in extra] + schema.check(params, job["params"])
    if problems:
        raise ApiError("bad-request", "; ".join(x.replace("$.", "params.").replace("$:", "params:")
                                                 for x in problems[:5]))
    args = {k: s["default"] for k, s in job["params"]["properties"].items() if "default" in s}
    args.update(params)
    r = job["start"](args)
    if not r.get("ok"):
        raise ApiError(r.get("code", "bad-request"), r.get("error", "refused"))
    return _job_out(r["job"])


# --------------------------------------------------------------------------
# dispatch

def _query_args(spec, query):
    out = {}
    for k, s in spec.items():
        sch = s["schema"]
        if k not in query:
            if s.get("required"):
                raise ApiError("bad-request", f"missing query parameter {k}")
            if "default" in sch:
                out[k] = sch["default"]
            continue
        out[k] = _query_value(k, query[k], sch)
    return out


def _query_value(k, v, sch):
    """Query parameter k's text v as its schema takes it, or ApiError: an integer, a number or a boolean (true or
    false) when its type says so, checked against the schema. With anyOf, the first alternative it fits, such as a
    number in a range or a word of an enum (GET /judge's window: iterations, or auto)."""
    if sch.get("type") == "boolean":                       # GET /disk/pictures' mean
        if v not in ("true", "false"):
            raise ApiError("bad-request", f"{k} must be true or false")
        v = v == "true"
    if "anyOf" in sch:
        for alt in sch["anyOf"]:
            try:
                return _query_value(k, v, alt)
            except ApiError:
                pass
        raise ApiError("bad-request", f"{k} must be " + " or ".join(map(_said, sch["anyOf"])))
    try:
        v = int(v) if sch.get("type") == "integer" else float(v) if sch.get("type") == "number" else v
    except ValueError:
        raise ApiError("bad-request", f"{k} must be a {sch['type']}")
    if isinstance(v, float) and not math.isfinite(v):           # nan, inf: never valid, never in JSON
        raise ApiError("bad-request", f"{k} must be a finite number")
    problems = schema.check(v, sch)
    if problems:
        raise ApiError("bad-request", f"{k}: " + problems[0].split(": ", 1)[-1])
    return v


def _said(sch):
    """An anyOf alternative of a query parameter's schema in words, for the answer that refuses its value."""
    if "enum" in sch:
        return " or ".join(map(str, sch["enum"]))
    what = "a whole number" if sch.get("type") == "integer" else "a number"
    lo, hi = sch.get("minimum"), sch.get("maximum")
    return what + (f" from {lo} to {hi}" if lo is not None and hi is not None else "")


def _no_number(word):
    raise ValueError(f"{word} is not a JSON number")


def _finite(text):
    v = float(text)
    if not math.isfinite(v):
        raise ValueError(f"{text} is too large a number")
    return v


def handle(method, path, query=None, body=b"", content_type=""):
    """(HTTP status, JSON document or a Raw, extra headers) for one request below PREFIX.
    `query` is {name: first value}.  Unexpected exceptions are the caller's to log."""
    try:
        return _handle(method, path, query or {}, body, content_type)
    except ApiError as e:
        return STATUS[e.code], error_doc(e.code, e.message), e.headers


def _handle(method, path, query, body, content_type):
    sub = path[len(PREFIX):] if path.startswith(PREFIX) else path
    sub = sub or "/"
    matches = [(r, m) for r in ROUTES for m in [r.rx.match(sub)] if m]
    if not matches:
        raise ApiError("not-found", "no such API route")
    hit = [(r, m) for r, m in matches if r.method == method]
    if not hit:
        allow = ", ".join(sorted({r.method for r, _ in matches}))
        raise ApiError("method-not-allowed", f"use {allow} here", {"Allow": allow})
    r, m = hit[0]
    doc = None
    if r.body is not None:
        if content_type.split(";")[0].strip().lower() != "application/json":
            raise ApiError("unsupported-media-type", "send the body as application/json")
        if len(body) > MAX_BODY:
            raise ApiError("too-large", f"body over {MAX_BODY} bytes")
        try:                                # NaN, Infinity and 1e999 are no JSON numbers: refused, not inf
            doc = json.loads(body.decode("utf-8") or "null", parse_constant=_no_number, parse_float=_finite)
        except (UnicodeDecodeError, ValueError):
            raise ApiError("bad-request", "body is not valid JSON")
    return r.status, r.func(m.groupdict(), _query_args(r.query, query), doc), {}


# --------------------------------------------------------------------------
# OpenAPI 3.1, built from the table above

def openapi():
    err = {"$ref": "#/components/schemas/Error"}
    paths = {}
    for r in ROUTES:
        op = {"operationId": r.op, "summary": r.summary, "parameters": [], "responses": {
            str(r.status): {"description": "OK" if r.status == 200 else "Accepted",
                            "content": {r.ctype: {"schema": r.ok or {"type": "object"}}}},
            "default": {"description": "Error (the code says which; see STATUS in api_v1.py)",
                        "content": {"application/json": {"schema": err}}}}}
        for n in r.names:
            sch = r.params[n] if n in r.params else \
                {"type": "string", "pattern": r"^[0-9]{1,9}$"} if n == "id" else \
                {"enum": sorted(schema.VERSIONS)} if n == "kind" else \
                {"type": "string", "pattern": jobs.ID.pattern} if n == "job" else NAME
            op["parameters"].append({"name": n, "in": "path", "required": True, "schema": sch})
        for n, s in r.query.items():
            op["parameters"].append({"name": n, "in": "query", "required": bool(s.get("required")),
                                     "description": s.get("description", ""), "schema": s["schema"]})
        if not op["parameters"]:
            del op["parameters"]
        if r.body is not None:
            op["requestBody"] = {"required": True, "content": {"application/json": {"schema": r.body}}}
            op["security"] = [{"launchToken": []}, {"pairingKey": []}]
        paths.setdefault(r.template, {})[r.method.lower()] = op
    return {
        "openapi": "3.1.0",
        "info": {"title": "Mesh Doctor API", "version": API_VERSION,
                 "description": "Race-car aero in OpenFOAM, from mesh to downforce: makes a case from a "
                                "template or takes yours, repairs its mesh's bad cells (and tests whether the "
                                "repair helped the solver), solves it, gives its downforce, drag and balance with "
                                "how sure each is, and compares two designs.  Served by `meshdoctor serve` on "
                                "127.0.0.1 only: requests must name this machine in Host, may not come from "
                                "another site's page (Origin), and POST requests need the launch token from the "
                                "dashboard page.  The Mesh Doctor web app (an address in app_origins) sends the "
                                "pairing key instead, on every request.",
                 "license": {"name": "GPL-3.0-or-later", "identifier": "GPL-3.0-or-later"}},
        "servers": [{"url": PREFIX}],
        "paths": paths,
        "components": {
            "schemas": {"Error": {
                "type": "object", "required": ["error"],
                "properties": {"error": {"type": "object", "required": ["code", "message"],
                                         "properties": {"code": {"enum": sorted(STATUS)},
                                                        "message": {"type": "string"}}}}}},
            "securitySchemes": {"launchToken": {
                "type": "apiKey", "in": "header", "name": "X-MD-Token",
                "description": "made fresh at each server start and written into the dashboard pages "
                               "(<meta name=\"md-token\">), which other sites cannot read"},
                "pairingKey": {
                "type": "apiKey", "in": "header", "name": "X-MD-Key",
                "description": "the web app's key from `meshdoctor pair` (~/.config/meshdoctor/app.key); "
                               "accepted only from an address in app_origins, on every /api/v1 request"}}},
    }
