# Find surface faces with unphysical pressure (Cp below LIM) on a solved OpenFOAM case, say how much
# extra force each spot carries against its surroundings, and render close-ups of the worst spot.
#   pvbatch --force-offscreen-rendering pressure_spots.py <case.foam> decomposed|reconstructed OUTDIR PREFIX
#       --walls p1,p2,... [--uinf 15] [--rho 1.205] [--mean] [--dark] [--axes FLOW,UP]
#       (--mean: a transient run's mean pressure, pMean)
# Axes: x forward (flow toward -x), z up. Read-only on the case. Forces use OpenFOAM's sign convention: drag = -Fx, downforce = -Fz.
# --axes FLOW,UP: a case in other axes (--axes +z,+y: its flow goes toward +z, y is up), turned into these as it is
# read (turn.py), nothing written in it; the places and the forces it prints are in its own axes (drag and downforce
# are along its flow and its up), and so is --at.
# --dark: each picture twice, as it is (on white, with dark ink) and as NAME.dark.png on a dark background with light
# ink, for a page in a dark theme.
import math
import os
import sys

import numpy as np
import turn
from paraview.simple import *
from paraview import servermanager as sm
from vtk.util.numpy_support import vtk_to_numpy as v2n

CASE, KIND, OUT, PREFIX = sys.argv[1:5]
# Options after PREFIX:
#   --note "first line of the picture note, {it} = iteration"   (default: 'OpenFOAM result, iteration {it}')
#   --at x,y,z,nx,ny,nz    render the three pictures at this place (normal into the wall) even when no spot is found
#   --atnote "second line of the note at --at; {cpmin} = the lowest Cp within 10 cm of the place"


def opt(name):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv[5:-1] else None


NOTE1 = opt('--note') or 'OpenFOAM result, iteration {it}'
AT = [float(v) for v in opt('--at').split(',')] if opt('--at') else None
ATNOTE = opt('--atnote') or 'At the chosen place the lowest Cp within 10 cm is {cpmin}.'
os.makedirs(OUT, exist_ok=True)
if not opt('--walls'):
    sys.exit('give the wall patches of the model: --walls body,wing,wheel')
UINF = float(opt('--uinf') or 15)
RHO = float(opt('--rho') or 1.205)   # the forces function object's rhoInf
MEAN = '--mean' in sys.argv[5:]      # a transient run's mean flow: pMean in place of p
PF, FLOW = ('pMean', ' of the mean flow') if MEAN else ('p', '')
Q = 0.5 * UINF ** 2                  # kinematic dynamic pressure (p is p/rho)
LIM, NEAR = -5.0, 0.05        # Cp below LIM is a spot; spot faces within NEAR (m) of each other form one spot
CAR = opt('--walls').split(',')
try:
    TURN = turn.of(opt('--axes') or turn.SCRIPTS)   # the case's own axes into the scripts': flow toward -x, z up
except ValueError as e:
    sys.exit(str(e))
W, H = 1920, 1080
INK = [0.12, 0.12, 0.14]
PAPER, NIGHT, NIGHT_INK = [1.0, 1.0, 1.0], [0.13, 0.14, 0.16], [0.90, 0.91, 0.93]   # --dark's background, ink
TWIN = '--dark' in sys.argv[5:]         # each picture also as NAME.dark.png, on NIGHT with NIGHT_INK


def setp(proxy, **kw):
    for k, val in kw.items():
        try:
            setattr(proxy, k, val)
        except Exception as e:
            print('  note: could not set %s: %s' % (k, e))


def reader(patches):
    r = OpenFOAMReader(FileName=CASE)
    r.CaseType = 'Decomposed Case' if KIND == 'decomposed' else 'Reconstructed Case'
    r.SkipZeroTime = 1
    r.UpdatePipelineInformation()
    r.MeshRegions = ['patch/' + p for p in patches]
    r.CellArrays = [PF]
    return r


def own(v):
    """A turned place, vector or force in the case's own axes."""
    return turn.back(TURN, v)


def faces(patch, t):
    """Face area vectors (pointing out of the fluid, like OpenFOAM's Sf), face centres and p, turned."""
    r = reader([patch])
    m = MergeBlocks(Input=turn.turned(r, TURN))
    m.UpdatePipeline(t)
    turn.check(TURN, r.GetDataInformation().GetBounds(), m.GetDataInformation().GetBounds())
    g = sm.Fetch(m)
    pts = v2n(g.GetPoints().GetData()).astype(float)
    ca = g.GetCells()
    off = v2n(ca.GetOffsetsArray()).astype(np.int64)
    con = v2n(ca.GetConnectivityArray()).astype(np.int64)
    p = v2n(g.GetCellData().GetArray(PF)).astype(float)
    n = np.diff(off)
    nxt = np.arange(len(con)) + 1
    nxt[off[1:] - 1] = off[:-1]
    R = pts[con] - pts[np.repeat(con[off[:-1]], n)]          # relative to each face's first point
    S = 0.5 * np.add.reduceat(np.cross(R, R[nxt]), off[:-1], axis=0)   # Newell area vector
    C = np.add.reduceat(pts[con], off[:-1], axis=0) / n[:, None]
    return S, C, p


t = max(reader(CAR[:1]).TimestepValues)
print('time', t)
spots, tot, at_low = [], np.zeros(3), []
for patch in CAR:
    S, C, p = faces(patch, t)
    A = np.linalg.norm(S, axis=1)
    Cp = p / Q
    F = RHO * p[:, None] * S
    tot += F.sum(0)
    f = F.sum(0)
    f = own(f)
    print('%s: %d faces, %.3f m2, pressure force (%.2f, %.2f, %.2f) N, Cp %.1f .. %.2f'
          % (patch, len(p), A.sum(), f[0], f[1], f[2], Cp.min(), Cp.max()))
    low = []                                                  # the lowest Cp, at up to 3 places NEAR apart
    for i in np.argsort(Cp)[:5000]:
        if all(np.linalg.norm(C[i] - C[j]) > NEAR for j in low):
            low.append(i)
            if len(low) == 3:
                break
    print('   lowest Cp: ' + ';  '.join('%.1f at (%.3f, %.3f, %.3f)' % ((Cp[i],) + tuple(own(C[i])))
                                       for i in low))
    if AT:
        near = np.where(np.linalg.norm(C - np.array(AT[:3]), axis=1) < 2 * NEAR)[0]
        if len(near):
            j = near[np.argmin(Cp[near])]
            at_low.append((Cp[j], patch, C[j]))
    idx = np.where(Cp < LIM)[0]
    left = set(idx.tolist())
    while left:
        i0 = min(left, key=lambda i: Cp[i])
        cl = idx[np.linalg.norm(C[idx] - C[i0], axis=1) < NEAR]
        cl = np.array([i for i in cl if i in left])
        left -= set(cl.tolist())
        nb = (np.linalg.norm(C - C[i0], axis=1) < 2 * NEAR) & (Cp >= LIM)
        pref = (p[nb] * A[nb]).sum() / A[nb].sum()
        dF = RHO * ((p[cl] - pref)[:, None] * S[cl]).sum(0)
        c = (C[cl] * A[cl, None]).sum(0) / A[cl].sum()
        nrm = S[cl].sum(0)
        nrm = nrm / np.linalg.norm(nrm)
        oc, on = own(c), own(nrm)
        print('   spot at (%.3f, %.3f, %.3f): %d faces, %.0f mm2, Cp min %.1f, surroundings Cp %.2f;'
              ' vs surroundings it adds drag %.2f N, downforce %.2f N, side %.2f N; normal into the wall (%.2f, %.2f, %.2f)'
              % (oc[0], oc[1], oc[2], len(cl), A[cl].sum() * 1e6, Cp[cl].min(), pref / Q,
                 -dF[0], -dF[2], dF[1], on[0], on[1], on[2]))
        spots.append((Cp[cl].min(), c, nrm, patch, dF))
print('model pressure force (%.2f, %.2f, %.2f) N' % tuple(own(tot)))
if spots:
    dsum = sum(s[4] for s in spots)
    print('all spots together add drag %.2f N, downforce %.2f N' % (-dsum[0], -dsum[2]))
if not spots and not AT:
    sys.exit(0)

# ---------------------------------------------------------------- pictures of the worst spot (or of the --at place)
if AT:                                                      # given in the case's own axes
    c, nrm = np.array(turn.apply(TURN, AT[:3])), np.array(turn.apply(TURN, AT[3:6])) / np.linalg.norm(AT[3:6])
    best = min(at_low, key=lambda s: s[0]) if at_low else None
    NOTE2 = ATNOTE.replace('{cpmin}', '%.1f (on the %s)' % (best[0], best[1]) if best else 'not found (no wall faces)')
    WHAT = 'the place'
    print('lowest Cp within %.0f cm of the place: %s' % (200 * NEAR, NOTE2))
else:
    worst = min((s for s in spots if s[1][1] >= 0), key=lambda s: s[0], default=min(spots, key=lambda s: s[0]))
    cmin, c, nrm, patch, dF = worst
    NOTE2 = ('Spot on the %s at x %s, y %s, z %s m: Cp down to %.0f, far below anything the real flow can reach.'
             % ((patch,) + tuple(turn.num(v) for v in own(c)) + (cmin,)))
    WHAT = 'the spot'
V = CreateView('RenderView')
V.ViewSize = [W, H]
setp(V, OrientationAxesVisibility=0, UseColorPaletteForBackground=0)
setp(V, Background=list(PAPER), UseFXAA=1)
try:
    _DisableFirstRenderCameraReset()
except Exception:
    pass
cpf = Calculator(Input=turn.turned(reader(CAR), TURN))
cpf.AttributeType = 'Cell Data'
cpf.ResultArrayName = 'Cp'
cpf.Function = '%s/%g' % (PF, Q)
d = Show(cpf, V)
ColorBy(d, ('CELLS', 'Cp'))
l = GetColorTransferFunction('Cp')
setp(l, AutomaticRescaleRangeMode='Never')
l.RGBPoints = [LIM, 0.231, 0.299, 0.754, 0.0, 0.865, 0.865, 0.865, 1.0, 0.706, 0.016, 0.150]
l.RescaleTransferFunction(LIM, 1.0)
setp(l, UseBelowRangeColor=1, BelowRangeColor=[0.85, 0.0, 0.85])
d.SetScalarBarVisibility(V, True)
sb = GetScalarBar(l, V)
setp(sb, Title='Cp  (magenta: below %g)' % LIM, ComponentTitle='', TitleColor=INK, LabelColor=INK,
     TitleFontSize=22, LabelFontSize=20, ScalarBarLength=0.4, ScalarBarThickness=22, RangeLabelFormat='%.0f')
TXT = Text(Text=' ')
TD = Show(TXT, V)
setp(TD, FontSize=22, Color=INK, Justification='Left')
for loc in ['Upper Left Corner', 'UpperLeftCorner']:
    try:
        TD.WindowLocation = loc
        break
    except Exception:
        pass
Render(V)
NOTE = NOTE1.replace('{it}', '%g' % t) + ': Cp%s on the model (cell values).\n' % FLOW + NOTE2


def theme(dark):
    """The view's background, its title's ink and every colour bar's: on white with dark ink, or (`dark`) on NIGHT
    with NIGHT_INK."""
    ink, paper = (NIGHT_INK, NIGHT) if dark else (INK, PAPER)
    setp(V, Background=list(paper))
    setp(TD, Color=list(ink))
    for r in V.Representations:
        if r.GetXMLName() == 'ScalarBarWidgetRepresentation':
            setp(r, TitleColor=list(ink), LabelColor=list(ink))


def save(name):
    """The view as OUT/name.png, and with --dark also as OUT/name.dark.png, on the dark background (theme)."""
    SaveScreenshot(os.path.join(OUT, name + '.png'), V, ImageResolution=[W, H])
    if TWIN:
        theme(True)
        try:
            SaveScreenshot(os.path.join(OUT, name + '.dark.png'), V, ImageResolution=[W, H])
        finally:
            theme(False)


def look(name, title, dirn, dist, edges=False):
    dirn = np.array(dirn, float)
    dirn = dirn / np.linalg.norm(dirn)
    up = np.array([0.0, 0.0, 1.0]) if abs(dirn[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
    d.SetRepresentationType('Surface With Edges' if edges else 'Surface')
    if edges:
        d.EdgeColor = [0.20, 0.20, 0.26]
    V.CameraFocalPoint = list(c)
    V.CameraPosition = list(c + dirn * dist)
    V.CameraViewUp = list(up)
    V.CameraViewAngle = 30.0
    V.CameraParallelProjection = 0
    TXT.Text = title + '\n' + NOTE
    Render(V)
    save(name)
    print('saved', name)


side = 1.0 if c[1] >= 0 else -1.0
look(PREFIX + '_Cp_spot_closeup', 'Close-up, looking straight at %s from the air side, with the surface mesh' % WHAT,
     -nrm, 0.16, edges=True)
look(PREFIX + '_Cp_spot_normal', 'Same direction, further back', -nrm, 0.7)
look(PREFIX + '_Cp_spot_side', 'From the side of the model', [0.15, side, 0.25], 1.3)
