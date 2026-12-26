"""Things people made: the bicycle and the rider's gloved hands (implicit surfaces), a red roadster, the S8, lamps, rails, boats and the steamer."""
import json
import numpy as np
from numba import njit, prange
from skimage.measure import marching_cubes
from scipy.ndimage import gaussian_filter1d
from common import *

O = {}; X, Y, Z = np.eye(3)


# ---------------------------------------------------------------- implicit bodies
@njit(parallel=True, fastmath=True)
def field(ax, ay, az, A, B, Ra, Rb, k):
    """Smooth union of tapered capsules sampled on a grid."""
    o = np.empty((len(ax), len(ay), len(az)), np.float32)
    for i in prange(len(ax)):
        for j in range(len(ay)):
            for l in range(len(az)):
                s = 0.
                for n in range(len(A)):
                    px, py, pz = ax[i] - A[n, 0], ay[j] - A[n, 1], az[l] - A[n, 2]; bx, by, bz = B[n, 0] - A[n, 0], B[n, 1] - A[n, 1], B[n, 2] - A[n, 2]; t = min(1., max(0., (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz + 1e-12)))
                    d = np.sqrt((px - bx * t) ** 2 + (py - by * t) ** 2 + (pz - bz * t) ** 2) - (Ra[n] + (Rb[n] - Ra[n]) * t); s += np.exp(-d / k[n])
                o[i, j, l] = -np.log(s + 1e-30) * k.mean()
    return o


def blob(caps, h, k):
    """caps: (a, b, ra, rb). Returns a triangle mesh as degenerate quads."""
    A, Bb, Ra, Rb = (np.array([c[i] for c in caps], float) for i in range(4)); r = max(Ra.max(), Rb.max()) + 4 * h + .6 * k; lo, hi = np.minimum(A, Bb).min(0) - r, np.maximum(A, Bb).max(0) + r; g = [np.arange(lo[i], hi[i], h) for i in range(3)]
    f = field(*g, A, Bb, Ra, Rb, np.full(len(A), k)); v, t, n, _ = marching_cubes(f, 0., spacing=(h,) * 3); return v + lo, np.c_[t, t[:, 0]]


def chain(P, R): return [(P[i], P[i + 1], R[i], R[i + 1]) for i in range(len(P) - 1)]


def hand():
    """Left hand on the brake hood, wrist to finger tips, then the forearm in its sleeve."""
    F = [([.540, .186, 1.062], [.583, .188, 1.046], [.603, .191, 1.008], [.596, .194, .972]), ([.546, .208, 1.060], [.592, .212, 1.036], [.606, .211, .996], [.592, .209, .966]), ([.540, .231, 1.047], [.580, .240, 1.016], [.585, .234, .980], [.567, .221, .962]), ([.526, .249, 1.030], [.558, .259, 1.000], [.562, .247, .968], [.546, .231, .954])]
    c = []; tips = []
    for i, f in enumerate(F): r = [.0125, .0108, .0098, .0085] if i < 3 else [.0112, .0095, .0085, .0075]; c += chain(f, r); c.append(([.452, .222 + .004 * (i - 1.5), 1.050 - .003 * i], f[0], .019, .0145)); tips += [f[2], f[3]]
    c += chain(([.462, .200, 1.046], [.508, .170, 1.040], [.545, .163, 1.020], [.566, .172, 1.004]), [.018, .0135, .0115, .0095]); c.append(([.418, .232, 1.049], [.47, .222, 1.050], .0225, .022))
    v, f = blob(c, .0018, .0045); P = np.array(tips); d = np.min(np.linalg.norm(v[:, None] - P[None], axis=2), 1) - .014; skin = ss(.004, .002, d) if False else 1 - ss(.0, .003, d); m = Mesh(); m.add(v, f, v[:, :2] * 10, skin=skin.astype(np.float32), y=v[:, 1]); O.update(m.out('hand'))
    c = chain(([.412, .236, 1.047], [.36, .256, 1.035], [.27, .285, 1.005], [.21, .300, .990], [.12, .262, 1.07], [.0, .225, 1.17], [-.25, .19, 1.20]), [.0315, .038, .046, .047, .053, .062, .07]); v, f = blob(c, .0035, .006); m = Mesh(); t = np.linalg.norm(v - [.428, .231, 1.049], axis=1); m.add(v, f, np.c_[t, v[:, 1]]); O.update(m.out('sleeve'))


def bike():
    red, blk, steel, tape = Mesh(), Mesh(), Mesh(), Mesh()
    def tb(m, P, R, n=14, cap=True): v, f, uv = tube(P, R, n, cap); m.add(v, f, uv)
    bar = np.array([[.50, 0, .985], [.50, .06, .985], [.502, .13, .985], [.51, .17, .984], [.535, .192, .981], [.570, .199, .974], [.600, .203, .952], [.608, .206, .915], [.592, .209, .875], [.555, .211, .852], [.50, .212, .846], [.46, .213, .845]]); q, _ = resample(bar, .01); q = gaussian_filter1d(q, 2., axis=0, mode='nearest')
    for sg in (1, -1): p = q * [1, sg, 1]; k = np.searchsorted(q[:, 1], .075); tb(blk, p[:k + 1], .0158); tb(tape, p[k:], .0168)
    tb(blk, [[.405, 0, .972], [.43, 0, .976], [.498, 0, .986]], [.021, .018, .021]); tb(blk, [[.50, -.03, .985], [.50, .03, .985]], .0205); tb(blk, [[.392, 0, 1.0], [.408, 0, .945]], .0215)
    tb(red, [[.408, 0, .945], [.450, 0, .80]], [.024, .030]); tb(red, [[.405, 0, .925], [.05, 0, .90], [-.14, 0, .88]], [.022, .019, .017]); tb(red, [[.445, 0, .82], [.25, 0, .57], [.02, 0, .29]], [.026, .029, .028]); tb(red, [[-.17, 0, .97], [.0, 0, .29]], .018)
    for y in (.052, -.052): tb(red, [[.452, y * .5, .79], [.470, y, .73], [.560, y * 1.05, .42], [.600, y * 1.05, .34]], [.019, .015, .010, .007])
    tb(red, [[.450, 0, .80], [.462, 0, .755]], .030)
    for sg in (1, -1):                                     # brake hoods and levers
        c = chain(([.545, .197 * sg, .990], [.575, .199 * sg, 1.004], [.612, .200 * sg, 1.022], [.624, .200 * sg, 1.040]), [.0175, .0165, .0150, .0125]); v, f = blob(c, .002, .003); blk.add(v, f); tb(steel, [[.618, .200 * sg, 1.012], [.632, .203 * sg, .975], [.628, .208 * sg, .92], [.608, .212 * sg, .875]], [.006, .0075, .0065, .005], 8)
    blk.add(box([.590, 0, 1.012], unit([1, 0, .34]), Y, unit([-.34, 0, 1]), (-.045, -.027, -.007), (.045, .027, .006)), BOX_F); tb(blk, [[.50, .0, 1.0], [.55, 0, 1.0]], .008)
    scr = box([.590, 0, 1.012], unit([1, 0, .34]), Y, unit([-.34, 0, 1]), (-.040, -.0235, 0), (.040, .0235, .0066))[4:]; m = Mesh(); m.add(scr, [[0, 1, 2, 3]], [[1, 0], [1, 1], [0, 1], [0, 0]]); O.update(m.out('screen'))
    for n, m in (('red', red), ('blk', blk), ('steel', steel), ('tape', tape)): O.update(m.out('bike_' + n))
    w, r, s = Mesh(), Mesh(), Mesh(); a = np.linspace(0, 2 * np.pi, 121); circ = lambda R: np.stack([np.cos(a) * R, 0 * a, np.sin(a) * R], 1)      # wheel about the origin, axle along y
    v, f, uv = tube(circ(.326), .0145, 12); w.add(v, f, uv); v, f, uv = tube(circ(.300), .0125, 8); v[:, 1] *= .8; r.add(v, f, uv); v, f, uv = tube([[0, -.045, 0], [0, .045, 0]], .016, 10, True); r.add(v, f, uv)
    for i in range(20): t = i / 20 * 6.2832; sg = 1 if i % 2 else -1; v, f, uv = tube([[np.cos(t + .3 * sg) * .016, .03 * sg, np.sin(t + .3 * sg) * .016], [np.cos(t) * .292, 0, np.sin(t) * .292]], .0011, 4); s.add(v, f, uv)
    v, f, uv = tube([[.21, .008, .19], [.235, .008, .212]], .003, 5, True); r.add(v, f, uv)
    for n, m in (('tyre', w), ('rim', r), ('spoke', s)): O.update(m.out('wheel_' + n))


def rider():
    """Only his shadow and reflection are ever seen."""
    c = chain(([-.12, 0, .98], [-.05, 0, 1.12], [.02, 0, 1.24], [.06, 0, 1.30]), [.15, .16, .17, .10]) + chain(([.07, 0, 1.33], [.13, 0, 1.44]), [.06, .10]) + chain(([.05, 0, 1.50], [.18, 0, 1.50]), [.10, .09]); knee = [([-.12, .09, .96], [.24, .10, .82], [.05, .11, .40], [.17, .11, .33]), ([-.12, -.09, .96], [.18, -.10, .62], [-.10, -.11, .22], [.03, -.11, .16])]
    for k in knee: c += chain(k, [.095, .062, .045, .04])
    v, f = blob(c, .02, .015); m = Mesh(); m.add(v, f); w = tube(np.stack([np.cos(np.linspace(0, 6.2832, 41)) * .33 - .40, np.zeros(41), np.sin(np.linspace(0, 6.2832, 41)) * .33 + .34], 1), .015, 6); m.add(*w); O.update(m.out('rider'))


# ---------------------------------------------------------------- cars
def loft(m, sec, col, close=False, **a):
    """sec: [stations, points, 3] for the left half (y >= 0), mirrored."""
    n, k = sec.shape[:2]; i, j = np.mgrid[0:n - 1, 0:k - 1]; q = i * k + j
    for sg in (1, -1):
        v = sec.reshape(-1, 3) * [1, sg, 1]; f = np.stack([q, q + 1, q + k + 1, q + k], -1).reshape(-1, 4); m.add(v, f if sg < 0 else f[:, ::-1], np.zeros((len(v), 2)), col=np.tile(col, (len(v), 1)), **a)


def car(name, L, W, H, roadster, seed=0):
    body, dark, glass, chrome = Mesh(), Mesh(), Mesh(), Mesh(); u = np.linspace(0, 1, 57); x = (.5 - u) * L; w = W / 2 * (1 - .20 * np.clip(1 - u / .10, 0, 1) ** 2 - .16 * np.clip((u - .90) / .10, 0, 1) ** 2 - .10 * np.clip(1 - u / .24, 0, 1) ** 2); belt = np.interp(u, [0, .02, .10, .30, .55, .80, .97, 1], [.46, .58, .68, .80, .83, .87, .85, .62] if roadster else [.52, .68, .80, .93, .96, .98, .94, .70]); belt = gaussian_filter1d(belt, 1.2, mode='nearest'); zb = np.interp(u, [0, .04, .94, 1], [.32, .19, .20, .38]); hood = belt + np.interp(u, [0, .12, .3, .6, 1], [0, .03, .06, .02, .03])
    arch = np.maximum(0, 1 - ((x - (.31 * L)) / .40) ** 2) + np.maximum(0, 1 - ((x + .315 * L) / .40) ** 2); hip = .035 * arch
    s = np.stack([np.stack([x, w * .55, zb], 1), np.stack([x, w * .93, zb], 1), np.stack([x, w * .985, zb + .10], 1), np.stack([x, w + hip * .4, zb + .5 * (belt - zb)], 1), np.stack([x, w * .985 + hip * .5, belt - .10], 1), np.stack([x, w * .93 + hip * .3, belt - .015 + hip], 1), np.stack([x, w * .80, belt + .012 + hip], 1), np.stack([x, w * .45, hood], 1), np.stack([x, 0 * x, hood + .008], 1)], 1); loft(body, s, [1, 1, 1])
    for k in (0, -1): v = np.concatenate([s[k], s[k][::-1] * [1, -1, 1]]); c = v.mean(0); n = len(v); i = np.arange(n); body.add(np.r_[v, [c]], np.stack([i, (i + 1) % n, np.full(n, n), i], -1), None, col=np.ones((n + 1, 3)))
    xw = (.31 * L, -.315 * L)
    for a in xw:
        for sg in (1, -1):
            yy = (W / 2 - .02) * sg; v, f, uv = tube([[a, yy - .20 * sg, .325], [a, yy + .028 * sg, .325]], .365, 28, True); dark.add(v, f, uv, col=np.tile([.012, .012, .012], (len(v), 1)))
            v, f, uv = tube([[a, yy - .1 * sg, .31], [a, yy + .036 * sg, .31]], .31, 28, True); dark.add(v, f, uv, col=np.tile([.02, .02, .02], (len(v), 1))); v, f, uv = tube([[a, yy, .31], [a, yy + .042 * sg, .31]], .215, 24, True); chrome.add(v, f, uv, col=np.tile([.30, .31, .32], (len(v), 1)))
            for t in range(5): e = np.array([np.cos(t * 1.2566), 0, np.sin(t * 1.2566)]); o = np.cross(e, Y); chrome.add(box([a, yy + .044 * sg, .31], e, o, Y * sg, (.03, -.028, 0), (.20, .028, .010)), BOX_F, None, col=np.tile([.55, .56, .58], (8, 1)))
    if roadster:
        cx0, cx1 = .06 * L, -.22 * L; v = box([0, 0, 0], X, Y, Z, (cx1, -.60, .80), (cx0, .60, .905)); dark.add(v, BOX_F, None, col=np.tile([.02, .018, .016], (8, 1))); ws = np.array([[.105 * L, .62, .86], [.105 * L, -.62, .86], [.03 * L, -.50, H], [.03 * L, .50, H]]); glass.add(ws, [[0, 1, 2, 3]]); v, f, uv = tube(ws[[0, 3, 2, 1]], .022, 6); dark.add(v, f, uv, col=np.tile([.03, .03, .03], (len(v), 1)))
        for sg in (1, -1): v, f = blob(chain(([-.19 * L, .33 * sg, .80], [-.20 * L, .33 * sg, 1.08]), [.17, .12]), .02, .02); dark.add(v, f, None, col=np.tile([.16, .07, .035], (len(v), 1)))
        c = chain(([-.13 * L, .33, .85], [-.14 * L, .33, 1.0]), [.18, .17]) + chain(([-.12 * L, .33, 1.10], [-.12 * L, .33, 1.20]), [.055, .095]) + chain(([-.12 * L, .50, 1.0], [-.05 * L, .52, .92], [.03 * L, .40, .98]), [.06, .045, .035]); v, f = blob(c, .015, .015); q = np.where((v[:, 2] > 1.10)[:, None], [.42, .24, .16], [.55, .53, .48]); q = np.where((v[:, 2] > 1.235)[:, None], [.06, .05, .05], q); dark.add(v, f, None, col=q); a = np.linspace(0, 6.2832, 25); v, f, uv = tube(np.stack([.02 * L + 0 * a - .06 * np.sin(a), .33 + .18 * np.cos(a), .96 + .16 * np.sin(a)], 1), .013, 6); dark.add(v, f, uv, col=np.tile([.02, .02, .02], (len(v), 1)))
        v = box([0, 0, 0], X, Y, Z, (-.30 * L, -.56, .86), (-.235 * L, .56, .97)); dark.add(v, BOX_F, None, col=np.tile([.025, .025, .028], (8, 1)))
    else:
        t = np.linspace(0, 1, 25); gx = np.interp(t, [0, 1], [.20 * L, -.44 * L]); top = np.interp(t, [0, .30, .5, .80, 1], [.93, H - .06, H, H - .05, 1.0]); top = gaussian_filter1d(top, 1.3, mode='nearest'); gw = W / 2 * np.interp(t, [0, .3, .8, 1], [.80, .74, .72, .76]); g = np.stack([np.stack([gx, W / 2 * .90 * np.ones(25), .93 * np.ones(25)], 1), np.stack([gx, gw * 1.02, .93 + (top - .93) * .55], 1), np.stack([gx, gw * .93, .93 + (top - .93) * .93], 1)], 1); loft(glass, g, [1, 1, 1]); r = np.stack([g[:, 2], np.stack([gx, gw * .75, top - .004], 1), np.stack([gx, 0 * gx, top + .012], 1)], 1); loft(glass, r[:9], [1, 1, 1]); loft(body, r[8:22], [1, 1, 1]); loft(glass, r[21:], [1, 1, 1])
        for q in (.30, .62): i = int(q * 24); v, f, uv = tube(np.array([g[i, 0], g[i, 1], g[i, 2]]), .035, 6); body.add(v, f, uv, col=np.ones((len(v), 3))); body.add(v * [1, -1, 1], f[:, ::-1], uv, col=np.ones((len(v), 3)))
    for sg in (1, -1):
        v, f = blob([([.455 * L, .55 * sg, .60 if roadster else .70], [.43 * L, .66 * sg, .62 if roadster else .73], .062, .055)], .012, .01); chrome.add(v, f, None, col=np.tile([.9, .92, .95], (len(v), 1))); v, f = blob([([-.488 * L, .52 * sg, .72 if roadster else .84], [-.47 * L, .66 * sg, .73 if roadster else .86], .055, .05)], .012, .01); dark.add(v, f, None, col=np.tile([.35, .01, .01], (len(v), 1))); v, f = blob([([.085 * L, .86 * sg, .93 if roadster else 1.02], [.085 * L, .98 * sg, .95 if roadster else 1.04], .06, .05)], .012, .01); body.add(v, f, None, col=np.ones((len(v), 3)))
    dark.add(box([.49 * L, 0, .40], X, Y, Z, (-.06, -.42, -.09), (.012, .42, .08)), BOX_F, None, col=np.tile([.01, .01, .01], (8, 1)))
    for e, z in ((.5, .52), (-.5, .62)): chrome.add(box([e * L, 0, z - .02], X, Y, Z, (-.02, -.26, -.055), (.022, .26, .055)), BOX_F, None, col=np.tile([.8, .8, .78], (8, 1)))
    for n, m in (('body', body), ('dark', dark), ('glass', glass), ('chrome', chrome)): O.update(m.out(f'{name}_{n}'))


# ---------------------------------------------------------------- railway
def train():
    """A double-deck S-Bahn coach, 25 m, origin at rail level; the nose version has a sloped cab."""
    for nm, nose in (('coach', 0), ('cab', 1)):
        b, g = Mesh(), Mesh(); x = np.linspace(-12.3, 12.3, 50); t = np.clip((x - 10.6) / 1.7, 0, 1) * nose; top = 4.55 - 1.5 * t ** 1.6; hw = 1.40 - .16 * t ** 2; pr = [(.93, .55), (1., .9), (1., 2.35), (1., 3.45), (.90, 4.05), (.62, 4.42), (0, 4.55)]
        s = np.stack([np.stack([x + 0 * t, hw * a, np.minimum(z, top - (4.55 - z) * (1 - .6 * t))], 1) for a, z in pr], 1); n, k = s.shape[:2]; i, j = np.mgrid[0:n - 1, 0:k - 1]; q = i * k + j; f = np.stack([q, q + 1, q + k + 1, q + k], -1).reshape(-1, 4)
        for sg in (1, -1): v = s.reshape(-1, 3) * [1, sg, 1]; b.add(v, f, np.stack([v[:, 0], v[:, 2]], 1))
        for e in (0, -1): v = np.concatenate([s[e], s[e][::-1] * [1, -1, 1]]); c = len(v); i = np.arange(c); b.add(np.r_[v, [v.mean(0)]], np.stack([i, (i + 1) % c, np.full(c, c), i], -1), np.r_[v[:, [0, 2]], [v[:, [0, 2]].mean(0)]])
        for sg in (1, -1):
            for lo, hi in ((1.35, 2.05), (2.85, 3.45)):
                for a in np.arange(-10.6, 10., 1.9): g.add(box([a, 1.405 * sg, 0], X, Z, Y * sg, (0, lo, -.02), (1.55, hi, .008)), BOX_F)
        if nose: g.add(np.array([[11.0, -1.05, 4.0], [11.0, 1.05, 4.0], [12.33, 1.0, 2.7], [12.33, -1.0, 2.7]]) + [.06, 0, .12], [[0, 1, 2, 3]])
        for a in (-9, -7, 7, 9):
            for sg in (1, -1): v, f, uv = tube([[a, .68 * sg, .46], [a, .82 * sg, .46]], .46, 18, True); g.add(v, f, uv)
        O.update(b.out(f'{nm}_body')); O.update(g.out(f'{nm}_glass'))


def lamp():
    m = Mesh(); v, f, uv = tube([[0, 0, -.3], [0, 0, 3], [0, 0, 6.6], [.10, 0, 6.95], [.5, 0, 7.1], [1.1, 0, 7.15]], [.075, .065, .05, .045, .04, .035], 10); m.add(v, f, uv); m.add(box([1.35, 0, 7.13], X, Y, Z, (-.35, -.13, -.05), (.35, .13, .05)), BOX_F); O.update(m.out('lamp'))
    m = Mesh(); v, f, uv = tube([[0, 0, -.3], [0, 0, 2.6]], .03, 8, True); m.add(v, f, uv); O.update(m.out('post'))
    m = Mesh(); v, f, uv = tube([[0, 0, -1], [0, 0, 7.6]], [.13, .10], 8); m.add(v, f, uv); v, f, uv = tube([[0, 0, 6.6], [3.4, 0, 7.1]], .045, 6); m.add(v, f, uv); v, f, uv = tube([[0, 0, 5.6], [3.4, 0, 5.75]], .03, 6); m.add(v, f, uv); O.update(m.out('mast'))


def boats():
    h, c = Mesh(), Mesh(); u = np.linspace(0, 1, 25); x = (u - .5) * 6.4; w = 1.12 * np.sin(np.pi * np.clip(.16 + .62 * (1 - u) + .0, 0, 1)) * (1 - u ** 7) ** .8 * 1.0; dk = .72 + .25 * u ** 2; s = np.stack([np.stack([x, 0 * x, -.35 + .5 * u ** 4], 1), np.stack([x, w * .7, -.18 + .4 * u ** 3], 1), np.stack([x, w, .30 + .2 * u], 1), np.stack([x, w * 1.03, dk], 1), np.stack([x, w * .92, dk + .02], 1), np.stack([x, 0 * x, dk + .30 * np.sin(np.pi * np.clip(u * 1.15, 0, 1))], 1)], 1); loft(h, s[:, :4], [1, 1, 1]); loft(c, s[:, 3:], [1, 1, 1]); v = np.concatenate([s[0, :4], s[0, :4][::-1] * [1, -1, 1]]); n = len(v); i = np.arange(n); h.add(np.r_[v, [v.mean(0)]], np.stack([i, (i + 1) % n, np.full(n, n), i], -1), None, col=np.ones((n + 1, 3))); O.update(h.out('boat_hull')); O.update(c.out('boat_cover'))
    m = Mesh(); v, f, uv = tube([[.6, 0, .8], [.6, 0, 8.2]], [.05, .03], 8); m.add(v, f, uv); v, f, uv = tube([[.6, 0, 1.6], [-2.6, 0, 1.55]], .09, 8, True); m.add(v, f, uv)
    for q in ([3.1, 0, 1.0], [-3.1, 0, .9]): v, f, uv = tube([[.6, 0, 8.1], q], .006, 4); m.add(v, f, uv)
    O.update(m.out('mast_boat'))
    b, g, r = Mesh(), Mesh(), Mesh(); u = np.linspace(0, 1, 41); x = (u - .5) * 46; w = 4.4 * (1 - np.clip((u - .55) / .45, 0, 1) ** 2.6) * (1 - .35 * np.clip((.12 - u) / .12, 0, 1) ** 2); dk = 1.9 + 1.1 * np.clip((u - .6) / .4, 0, 1) ** 2; s = np.stack([np.stack([x, w * .75, -.6 + 0 * x], 1), np.stack([x, w * .95, .5 + 0 * x], 1), np.stack([x, w, dk], 1), np.stack([x, 0 * x, dk], 1)], 1); loft(b, s, [1, 1, 1])                 # the steamer
    for lo, hi, z, h, k in ((-19, 13, 1.9, 2.4, .86), (-17, 9, 4.3, 2.3, .80)):
        b.add(box([0, 0, z], X, Y, Z, (lo, -4.2 * k, h - .18), (hi + .8, 4.2 * k, h)), BOX_F, None, col=np.ones((8, 3))); g.add(box([0, 0, z], X, Y, Z, (lo + .4, -3.9 * k, .8), (hi, 3.9 * k, h - .18)), BOX_F); b.add(box([0, 0, z], X, Y, Z, (lo + .4, -3.92 * k, 0), (hi, 3.92 * k, .8)), BOX_F, None, col=np.ones((8, 3)))
        for a in np.arange(lo + .4, hi, 2.): b.add(box([a, 0, z], X, Y, Z, (0, -3.94 * k, .7), (.25, 3.94 * k, h - .1)), BOX_F, None, col=np.ones((8, 3)))
    b.add(box([6.5, 0, 6.6], X, Y, Z, (0, -1.8, 0), (3.4, 1.8, 2.2)), BOX_F, None, col=np.ones((8, 3))); g.add(box([6.5, 0, 6.6], X, Y, Z, (.2, -1.82, 1.0), (3.42, 1.82, 1.8)), BOX_F); v, f, uv = tube([[-3, 0, 6.4], [-3.3, 0, 9.4]], 1.0, 18, True); r.add(v, f, uv); v, f, uv = tube([[-18.6, 0, 6.5], [-19.6, 0, 9]], .05, 6); b.add(v, f, uv, col=np.ones((len(v), 3))); r.add(box([-19.5, 0, 7.9], X, Z, Y, (-1.5, 0, 0), (0, 1.0, .02)), BOX_F)
    O.update(b.out('ship_white')); O.update(g.out('ship_glass')); O.update(r.out('ship_red'))
    m = Mesh(); a = np.linspace(-1, 1, 9)              # gull
    for sg in (1, -1): y = np.linspace(0, .55, 6); z = .10 * np.sin(y * 4.2) ; v = np.stack([np.stack([.09 - .25 * y ** 2, y * sg, z], 1), np.stack([-.05 - .35 * y ** 2, y * sg, z], 1)], 1).reshape(-1, 3); i = np.arange(5) * 2; m.add(v, np.stack([i, i + 1, i + 3, i + 2], -1))
    v, f = blob([([.17, 0, .0], [-.14, 0, .0], .04, .015), ([.17, 0, .01], [.21, 0, .01], .033, .02)], .008, .006); m.add(v, f); O.update(m.out('gull'))


if __name__ == '__main__':
    hand(); bike(); rider(); car('mx5', 3.92, 1.73, 1.23, True); car('hatch', 4.2, 1.80, 1.50, False); train(); lamp(); boats(); np.savez(f'{GEO}/props.npz', **O); print({k: len(v) for k, v in O.items() if k.endswith('_f')})
