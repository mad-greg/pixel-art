"""Shared constants and small maths. Local frame: metres, x = E - 2683700, y = N - 1241550, z = height above sea - 400 (LV95 / LN02)."""
import os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.environ.get('RIDE_BUILD', os.path.join(HERE, '..', 'build'))
DATA, GEO = BUILD + '/data', BUILD + '/geo'
ORG = np.array([2683700., 1241550., 400.])
X0, X1, Y0, Y1 = -600., 1000., -650., 850.          # detailed world, local metres
RES = .5                                             # terrain cell
LAKE = 5.95                                          # lake level (405.95 m)
FPS = 24
SUN_AZ, SUN_EL = 128., 23.                           # degrees from north / above horizon: about 10:10 on 8 October


def sun_vec():
    a, e = np.radians(SUN_AZ), np.radians(SUN_EL)
    return np.array([np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)])


def ss(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    v = np.asarray(v, float)
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


class Raster:
    """North-up grid over the detailed world with bilinear lookup in local metres."""
    def __init__(s, a, res=RES):
        s.a, s.res = a, res

    def rc(s, x, y):
        return (Y1 - np.asarray(y)) / s.res - .5, (np.asarray(x) - X0) / s.res - .5

    def __call__(s, x, y):
        r, c = s.rc(x, y)
        h, w = s.a.shape[:2]
        r, c = np.clip(r, 0, h - 1.001), np.clip(c, 0, w - 1.001)
        i, j = r.astype(int), c.astype(int)
        u, v = r - i, c - j
        if s.a.ndim == 3:
            u, v = u[..., None], v[..., None]
        a = s.a
        return (a[i, j] * (1 - u) + a[i + 1, j] * u) * (1 - v) + (a[i, j + 1] * (1 - u) + a[i + 1, j + 1] * u) * v


def resample(P, step):
    P = np.asarray(P, float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    n = max(2, int(round(d[-1] / step)) + 1)
    q = np.linspace(0, d[-1], n)
    return np.stack([np.interp(q, d, P[:, k]) for k in range(P.shape[1])], 1), q


class Mesh:
    """Accumulates polygons of one corner count with uv and per-vertex attributes."""
    def __init__(s):
        s.v, s.f, s.uv, s.a, s.n = [], [], [], {}, 0

    def add(s, v, f, uv=None, **attr):
        v = np.asarray(v, np.float32).reshape(-1, 3)
        s.v.append(v)
        s.f.append(np.asarray(f, np.int32) + s.n)
        s.uv.append(np.zeros((len(v), 2), np.float32) if uv is None else np.asarray(uv, np.float32).reshape(-1, 2))
        for k, x in attr.items():
            x = np.asarray(x, np.float32)
            if x.ndim == 0 or (x.ndim == 1 and len(x) == 3 and len(v) != 3):
                x = np.broadcast_to(x, (len(v),) + x.shape)
            s.a.setdefault(k, []).append(x)
        s.n += len(v)

    def out(s, name):
        if not s.v:
            return {}
        d = {name + '_v': np.concatenate(s.v), name + '_f': np.concatenate(s.f), name + '_uv': np.concatenate(s.uv)}
        for k, x in s.a.items():
            d[f'{name}_a_{k}'] = np.concatenate(x)
        return d


BOX_F = np.array([[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]])


def box(o, ax, ay, az, lo, hi):
    """Corners of a box spanned by three axes from origin o."""
    c = np.array([[lo[0], lo[1], lo[2]], [hi[0], lo[1], lo[2]], [hi[0], hi[1], lo[2]], [lo[0], hi[1], lo[2]],
                  [lo[0], lo[1], hi[2]], [hi[0], lo[1], hi[2]], [hi[0], hi[1], hi[2]], [lo[0], hi[1], hi[2]]], float)
    return np.asarray(o) + c @ np.stack([ax, ay, az])


def tube(P, R, n=8, cap=False):
    """Quad tube along points P with radii R."""
    P = np.asarray(P, float); R = np.broadcast_to(np.asarray(R, float), (len(P),))
    T = unit(np.gradient(P, axis=0)); up = np.array([0, 0, 1.]) if abs(T[0, 2]) < .9 else np.array([1., 0, 0])
    N = unit(np.cross(T[0], up)); Ns = [N]
    for t in T[1:]:
        N = unit(N - t * (N @ t)); Ns.append(N)
    N = np.array(Ns); B = np.cross(T, N); a = np.arange(n) / n * 2 * np.pi
    V = P[:, None] + (N[:, None] * np.cos(a)[None, :, None] + B[:, None] * np.sin(a)[None, :, None]) * R[:, None, None]
    i = np.arange(len(P) - 1)[:, None] * n; j = np.arange(n)[None]; k = (j + 1) % n
    F = np.stack([i + j, i + k, i + n + k, i + n + j], -1).reshape(-1, 4)
    L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    uv = np.stack([np.broadcast_to(a / 6.2832, (len(P), n)), np.broadcast_to(L[:, None], (len(P), n))], -1).reshape(-1, 2)
    V = V.reshape(-1, 3)
    if cap:
        m = len(V); V = np.concatenate([V, P[:1], P[-1:]]); uv = np.concatenate([uv, [[0, 0], [0, 0]]]); e = (len(P) - 1) * n; j = np.arange(n); k = (j + 1) % n
        F = np.concatenate([F, np.stack([np.full(n, m), k, j, np.full(n, m)], -1), np.stack([np.full(n, m + 1), e + j, e + k, np.full(n, m + 1)], -1)])
    return V, F, uv
def _px_sun(a=np.radians(128.), e=np.radians(31.)): return (float(np.sin(a) * np.cos(e)), float(np.cos(a) * np.cos(e)), float(np.sin(e)))
PX_SUN = _px_sun()                                   # the pixel world has a higher, midday sun
