# A case in other axes, turned as the picture scripts read it: their cameras need the flow toward -x and z up.
#
# --axes FLOW,UP names a case's own axes, each a signed axis: --axes +z,+y says its flow goes toward +z and y is up
# (a model drawn Y-up in CAD, its nose toward -z). The default, -x,+z, is the scripts' own and needs no turn. A script
# puts a Transform after each reader (turned()) that turns the case's points and every vector it carries (U, UMean, a
# cell's and a point's), so the case is drawn as if it had been made with the flow toward -x and z up: nothing is
# written in it. The turn is a rotation, never a mirror, so a car's left stays its left (+y, from the side). A cut list
# names its planes in the case's own axes (cut_in() turns a cut to draw it, cut_out() turns one back), and a place a
# picture names is given in them too (back(), own()).
# Standard library only: ParaView is imported by turned() alone, so the engine's tests check the rest.
import re

AXES = 'xyz'
SAME = ((1, 0, 0), (0, 1, 0), (0, 0, 1))
SCRIPTS = '-x,+z'                   # the scripts' own axes: --axes as it is when nothing needs turning


def parse(text):
    """'FLOW,UP' ('+z,+y', or '-x,z': a sign may be left out for +) as ((axis, sign), (axis, sign)), axis 0, 1, 2
    for x, y, z; ValueError unless it is two signed axes across each other."""
    parts = (text or '').replace(' ', '').lower().split(',')
    found = [re.fullmatch(r'([+-]?)([xyz])', p) for p in parts]
    if len(parts) != 2 or not all(found):
        raise ValueError("--axes takes the way the flow goes and the way up, each a signed axis, e.g. +z,+y (not %r)"
                         % text)
    (fa, fs), (ua, us) = [(AXES.index(m.group(2)), -1 if m.group(1) == '-' else 1) for m in found]
    if fa == ua:
        raise ValueError('--axes: the flow and up are on one axis (%s)' % text)
    return (fa, fs), (ua, us)


def det(R):
    return (R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) - R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0])
            + R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0]))


def matrix(flow, up):
    """The turn as rows, turned = R . case: the flow's way to -x, up to +z, and the third axis to y, whichever way
    keeps it a rotation."""
    (fa, fs), (ua, us) = flow, up
    R = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
    R[0][fa], R[2][ua], R[1][3 - fa - ua] = -fs, us, 1
    if det(R) < 0:
        R[1][3 - fa - ua] = -1
    return tuple(tuple(row) for row in R)


def of(text):
    """The turn that --axes `text` asks for (matrix(*parse(text)))."""
    return matrix(*parse(text))


def _mul(A, B):
    return tuple(tuple(sum(A[i][k] * B[k][j] for k in range(3)) for j in range(3)) for i in range(3))


def _quarter(axis, deg):
    """A turn about an axis by a multiple of 90 degrees, as integers."""
    c, s = {0: (1, 0), 90: (0, 1), 180: (-1, 0), 270: (0, -1)}[deg % 360]
    if axis == 0:
        return ((1, 0, 0), (0, c, -s), (0, s, c))
    if axis == 1:
        return ((c, 0, s), (0, 1, 0), (-s, 0, c))
    return ((c, -s, 0), (s, c, 0), (0, 0, 1))


def euler(R):
    """The Rotate of ParaView's Transform, [about x, about y, about z] in degrees, that turns as R does. ParaView's
    transform (vtkPVTransform) turns a point about y first, then about x, then about z: R = Rz . Rx . Ry."""
    want = tuple(tuple(row) for row in R)
    for rx in (0, 90, 180, 270):
        for ry in (0, 90, 180, 270):
            for rz in (0, 90, 180, 270):
                if _mul(_quarter(2, rz), _mul(_quarter(0, rx), _quarter(1, ry))) == want:
                    return [rx, ry, rz]
    raise ValueError('not a turn by quarter turns: %r' % (R,))


def apply(R, p):
    """A point or a vector of the case, turned."""
    return [sum(R[i][j] * p[j] for j in range(3)) for i in range(3)]


def back(R, p):
    """A turned point or vector, in the case's own axes (R's transpose turns it back)."""
    return [sum(R[j][i] * p[j] for j in range(3)) for i in range(3)]


def own(R, k):
    """The case's own axis that turned axis k is, and which way: ('z', -1) when turned k points toward the case's -z."""
    j = [abs(v) for v in R[k]].index(1)
    return AXES[j], R[k][j]


def way(R, k, sign=1):
    """The way turned axis k points (its - way, with sign -1) in the case's own axes, as words: '+y', '-z'."""
    letter, s = own(R, k)
    return ('+' if s * sign > 0 else '-') + letter


def num(v, digits=3):
    """v to `digits` decimals, a zero without a minus (a turn leaves -1e-17 where a model's side was at 0)."""
    s = '%.*f' % (digits, v)
    return s[1:] if s.startswith('-') and float(s) == 0 else s


def _box(turn, b):
    lo, hi = turn(b[0::2]), turn(b[1::2])
    out = []
    for k in range(3):
        out += sorted((lo[k], hi[k]))
    return out


def box(R, b):
    """A box of the case, [x0, x1, y0, y1, z0, z1], turned (an axis's two ends swap where it turns the other way)."""
    return _box(lambda p: apply(R, p), b)


def box_back(R, b):
    """A turned box in the case's own axes."""
    return _box(lambda p: back(R, p), b)


def cut_in(R, cut):
    """A cut of a cut list, its plane, place and box in the case's own axes, as the scripts draw it: turned, its
    other keys as they are."""
    i = AXES.index(cut['plane'])
    k = [abs(R[m][i]) for m in range(3)].index(1)                  # the turned axis the plane's own axis is
    return dict(cut, plane=AXES[k], at=R[k][i] * float(cut['at']), box=box(R, [float(v) for v in cut['box']]))


def cut_out(R, cut):
    """A cut as the scripts drew it, in the case's own axes (cut_in turned back)."""
    k = AXES.index(cut['plane'])
    letter, s = own(R, k)
    return dict(cut, plane=letter, at=s * float(cut['at']), box=box_back(R, [float(v) for v in cut['box']]))


def turned(src, R):
    """`src` turned by R: a Transform after it that turns its points and every vector it carries, cells' and points'
    (TransformAllInputVectors); `src` itself when R is no turn."""
    if tuple(tuple(row) for row in R) == SAME:
        return src
    from paraview.simple import Transform
    t = Transform(Input=src)
    t.Transform = 'Transform'
    t.Transform.Rotate = euler(R)
    t.TransformAllInputVectors = 1
    return t


def check(R, before, after):
    """Stop when the bounds after a turn aren't the bounds before it, turned by R (a ParaView that turned another way
    would draw the case on its side, or upside down)."""
    want = box(R, before)
    size = max(before[1] - before[0], before[3] - before[2], before[5] - before[4], 1e-9)
    if any(abs(a - w) > 1e-6 * size for a, w in zip(after, want)):
        raise RuntimeError('the turn came out wrong: the bounds %s turned should be %s, and are %s'
                           % ([round(v, 4) for v in before], [round(v, 4) for v in want], [round(v, 4) for v in after]))
