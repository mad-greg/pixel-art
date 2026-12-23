"""The live diorama (github.com/mad-greg/pixel-art) as a map: from world metres to the pixels of its painted tiles and back to their depth."""
import functools, math
import cv2, numpy as np
from common import *

DIO = os.environ.get('DIORAMA', BUILD + '/diorama') + '/docs/'; MPP, IW, IH = .11, 27971, 12294; SHX, SHY = 14158.152, 6617.210435
_a, _b = math.radians(12.), math.radians(102.); ER = np.array([math.sin(_a), math.cos(_a)]); ED = np.array([-math.sin(_b), -math.cos(_b)]); SP, CP = .5, math.sqrt(3) / 2


def proj(p):
    """Local metres (x, y, z) -> column, row in the full diorama picture, and depth in metres (smaller = nearer)."""
    p = np.asarray(p, float); e, n, z = p[..., 0] + ORG[0] - 2683780., p[..., 1] + ORG[1] - 1241890., (p[..., 2] + ORG[2] - 348.) * 1.16; d = e * ED[0] + n * ED[1]
    return (e * ER[0] + n * ER[1]) / MPP + SHX, -(SP * d + CP * z) / MPP + SHY, CP * d - SP * z


@functools.lru_cache(160)
def tile(mode, c, r): return cv2.imread(f'{DIO}assets/tiles/{mode}/{c}_{r}.webp') if 0 <= c < 28 and 0 <= r < 13 else None
def crop(x0, y0, w, h, mode='day'):
    o = np.zeros((h, w, 3), np.uint8)
    for r in range(y0 // 1024, (y0 + h - 1) // 1024 + 1):
        for c in range(x0 // 1024, (x0 + w - 1) // 1024 + 1):
            t = tile(mode, c, r)
            if t is None: continue
            a, b = c * 1024, r * 1024; xa, ya, xb, yb = max(x0, a), max(y0, b), min(x0 + w, a + t.shape[1]), min(y0 + h, b + t.shape[0])
            if xb > xa and yb > ya: o[ya - y0:yb - y0, xa - x0:xb - x0] = t[ya - b:yb - b, xa - a:xb - a]
    return o


@functools.lru_cache(1)
def depth(): d = cv2.imread(DIO + 'assets/kilchberg_depth.png'); return (d[..., 2].astype(np.float32) * 256 + d[..., 1]) / 65535 * 4800 - 2400
def sample(p, tol=1.2):
    """Painted colour (RGB) where the diorama shows these points, and whether it does show them."""
    x, y, z = proj(p); xi, yi = x.astype(int), y.astype(int); ok = (xi >= 0) & (yi >= 0) & (xi < IW) & (yi < IH); c = np.zeros((len(xi), 3), np.uint8); D = depth(); k = np.nonzero(ok)[0]; ok[k] = np.abs(D[np.minimum(yi[k] // 4, D.shape[0] - 1), np.minimum(xi[k] // 4, D.shape[1] - 1)] - z[k]) < tol; key = (yi // 1024) * 100 + xi // 1024
    for q in np.unique(key[ok]):
        t = tile('day', int(q % 100), int(q // 100)); j = np.nonzero(ok & (key == q))[0]
        if t is not None: c[j] = t[yi[j] % 1024, xi[j] % 1024, ::-1]
    return c, ok
