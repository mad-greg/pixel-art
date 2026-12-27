"""Open shelters, fountains and noise barriers of the official survey as solid shapes.

The survey knows every carport, covered walk, bus shelter, fountain and barrier by outline. Height comes from the laser survey, the
tone of a roof from the aerial photograph (one tone for each roof). Nothing here is placed by hand.
"""

from __future__ import annotations

import json
from functools import lru_cache

import cv2
import numpy as np
from numba import njit

from .config import E_MIN, N_MAX, RAW_CACHE_DIR

SHELTER_ID, FOUNTAIN_ID, BARRIER_ID = 236100, 236500, 236700
STONE, STONE_TOP, WATER, WET = (172, 168, 158), (204, 200, 190), (92, 160, 172), (104, 108, 108)
POST = (92, 96, 102)


@njit(cache=True)
def _flat(x, y, d, start, rgb, mat, oid, Z, RGB, MAT, OBJ, NRM, SHD):
    """Fills a level face of any outline, with holes; `start` holds where each ring begins and, last, the length."""
    H, W = Z.shape
    best = 0.0; ib = 1; ic = 2                                       # the plane through the face
    n0 = start[1]
    for i in range(1, n0):
        for j in range(i + 1, n0, max(1, n0 // 24)):
            c = abs((x[i] - x[0]) * (y[j] - y[0]) - (x[j] - x[0]) * (y[i] - y[0]))
            if c > best:
                best = c; ib = i; ic = j
    if best < 1e-6:
        return
    det = (x[ib] - x[0]) * (y[ic] - y[0]) - (x[ic] - x[0]) * (y[ib] - y[0])
    gx = ((d[ib] - d[0]) * (y[ic] - y[0]) - (d[ic] - d[0]) * (y[ib] - y[0])) / det
    gy = ((x[ib] - x[0]) * (d[ic] - d[0]) - (x[ic] - x[0]) * (d[ib] - d[0])) / det
    cut = np.empty(len(x))
    for yy in range(max(0, int(np.ceil(y.min()))), min(H - 1, int(np.floor(y.max()))) + 1):
        k = 0
        for r in range(len(start) - 1):
            a, b = start[r], start[r + 1]
            for i in range(a, b):
                j = i + 1 if i + 1 < b else a
                if (y[i] <= yy) != (y[j] <= yy):
                    cut[k] = x[i] + (yy - y[i]) * (x[j] - x[i]) / (y[j] - y[i]); k += 1
        cut[:k].sort()
        for q in range(0, k - 1, 2):
            for xx in range(max(0, int(np.ceil(cut[q]))), min(W - 1, int(np.floor(cut[q + 1]))) + 1):
                v = d[0] + gx * (xx - x[0]) + gy * (yy - y[0])
                if v < Z[yy, xx]:
                    Z[yy, xx] = v
                    for c in range(3):
                        RGB[yy, xx, c] = rgb[c]
                    NRM[yy, xx, 0] = 0.0; NRM[yy, xx, 1] = 0.0; NRM[yy, xx, 2] = 1.0
                    MAT[yy, xx] = mat; OBJ[yy, xx] = oid; SHD[yy, xx] = False


def _area(r) -> float:
    r = r - r[0]
    return 0.5 * float(np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1]))


def _pieces(rings):
    """The outline cut into strips between the heights of its corners: what the shadow map needs."""
    rows = np.unique(np.concatenate([r[:, 1] for r in rings]).round(2))
    out = []
    for lo, hi in zip(rows, rows[1:]):
        if hi - lo < 0.02:
            continue
        m, cut = (lo + hi) / 2, []
        for r in rings:
            for a, b in zip(r, np.roll(r, -1, 0)):
                if (a[1] <= m) != (b[1] <= m):
                    s = (b[0] - a[0]) / (b[1] - a[1])
                    cut.append((a[0] + (m - a[1]) * s, a[0] + (lo - a[1]) * s, a[0] + (hi - a[1]) * s))
        cut.sort()
        for p, q in zip(cut[::2], cut[1::2]):
            out += [((p[1], lo), (q[1], lo), (q[2], hi)), ((p[1], lo), (q[2], hi), (p[2], hi))]
    return out


def slab(pen, rings, z, thick, rgb, oid, edge=None):
    """Level plate of any outline with an edge of `thick` metres."""
    flat = np.concatenate(rings)
    x, y, d = pen.cam.project(flat[:, 0], flat[:, 1], np.full(len(flat), float(z)))
    start = np.cumsum([0] + [len(r) for r in rings]).astype(np.int64)
    _flat(x + pen.sx, y + pen.sy, d, start, np.asarray(rgb, np.float64), pen.mat, oid, *pen.b)
    for t in _pieces(rings):
        pen.casters.append(np.array([(*p, z) for p in t], np.float64))
    for i, r in enumerate(rings):
        s = 1.0 if (_area(r) > 0) == (i == 0) else -1.0              # which side of the ring is outside
        for a, b in zip(r, np.roll(r, -1, 0)):
            t = b - a
            pen.face([(*a, z - thick), (*b, z - thick), (*b, z), (*a, z)], rgb if edge is None else edge, (s * t[1], -s * t[0], 0.0), oid, cast=False)


def _features(kind):
    for f in json.loads((RAW_CACHE_DIR / "survey" / "einzelobjekte_f.json").read_text())["features"]:
        if f["properties"].get("artzh") == kind:
            rings = [np.asarray(r, float)[:, :2] for r in f["geometry"]["coordinates"]]
            yield [r[:-1] if np.allclose(r[0], r[-1]) else r for r in rings]


def _cells(rings, res, shape):
    """Window of a grid of `res` metres and the cells inside the outline."""
    p = [np.stack([(r[:, 0] - E_MIN) / res, (N_MAX - r[:, 1]) / res], 1) for r in rings]
    x0, y0 = np.floor(p[0].min(0)).astype(int)
    x1, y1 = np.ceil(p[0].max(0)).astype(int) + 1
    if x0 < 0 or y0 < 0 or x1 > shape[1] or y1 > shape[0]:
        return None
    m = np.zeros((y1 - y0, x1 - x0), np.uint8)
    cv2.fillPoly(m, [np.round((q - [x0, y0]) * 16 - 8).astype(np.int32) for q in p], 1, cv2.LINE_8, 4)
    return (slice(y0, y1), slice(x0, x1)), m > 0


@lru_cache(maxsize=1)
def shelters():
    """[(outline, height above ground, tone)] of the open roofs that no building model covers."""
    chm = np.load(RAW_CACHE_DIR / "scene_05m" / "chm.npy", mmap_mode="r")
    house = np.load(RAW_CACHE_DIR / "scene_05m_derived" / "bldg_roof_mask.npy", mmap_mode="r")
    ortho = np.load(RAW_CACHE_DIR / "ortho_10cm.npy", mmap_mode="r")
    out = []
    for rings in _features("Unterstand"):
        c = _cells(rings, 0.5, chm.shape)
        if c is None or not c[1].any() or (np.asarray(house[c[0]])[c[1]] > 0).mean() > 0.5:
            continue
        lo, mid, hi = np.percentile(np.asarray(chm[c[0]])[c[1]], (25, 50, 75))
        if mid < 1.7:                                                # the laser saw nothing there
            continue
        h = float(np.clip(mid if hi - lo < 1.5 else max(lo, 2.4), 2.1, 6.5))
        c = _cells(rings, 0.1, ortho.shape[:2])
        px = np.asarray(ortho[c[0]])[c[1]][:, :3].astype(float)
        y = px @ (0.299, 0.587, 0.114)
        lit = px[y > 78]
        tone = np.median(lit, 0) if len(lit) > max(30, 0.15 * len(px)) else np.array([150.0, 151.0, 150.0])
        y = float(tone @ (0.299, 0.587, 0.114))
        hue = tone - y
        hue *= min(1.0, 34.0 / max(1.0, hue.max() - hue.min()))
        out.append((rings, h, np.clip(np.clip(y, 104, 196) + hue, 40, 220)))
    return out


@lru_cache(maxsize=1)
def fountains():
    """[(basin outline, round?, spout post or None, direction of the jet)]"""
    out = []
    for rings in _features("Brunnen"):
        r = rings[0]
        a = abs(_area(r))
        if a > 25 or a < 0.5:
            continue
        around = float(np.linalg.norm(r - np.roll(r, -1, 0), axis=1).sum())
        mid = (r.min(0) + r.max(0)) / 2
        if 4 * np.pi * a / around**2 > 0.87 and len(r) > 12:
            out.append((r, True, mid, np.array([1.0, 0.0])))
            continue
        (cx, cy), (w, h), ang = cv2.minAreaRect((r - mid).astype(np.float32))
        t = np.radians(ang)
        u, v = np.array([np.cos(t), np.sin(t)]), np.array([-np.sin(t), np.cos(t)])
        if w < h:
            w, h, u, v = h, w, v, -u
        c = mid + (cx, cy)
        box = np.array([c + i * w / 2 * u + j * h / 2 * v for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        s = -1.0 if u[0] > 0 else 1.0                                # the post stands at the far end from the viewer
        out.append((box, False, c + s * (w / 2 - 0.16) * u, -s * u))
    return out


@lru_cache(maxsize=1)
def barriers():
    """[(corners of the panels along the middle, height above ground, thickness)] of the walls against the noise of trains and cars."""
    chm = np.load(RAW_CACHE_DIR / "scene_05m" / "chm.npy", mmap_mode="r")
    out = []
    for rings in _features("Lärmschutzwand"):
        r = rings[0]
        far = np.linalg.norm(r[:, None] - r[None], axis=2)
        i, j = sorted(np.unravel_index(far.argmax(), far.shape))     # its two ends; the outline runs there and back
        sides = []
        for q in (r[i:j + 1], np.concatenate([r[j:], r[:i + 1]])[::-1]):
            way = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
            n = max(1, round(way[-1] / 4.0)) if not sides else len(sides[0]) - 1
            t = np.linspace(0, way[-1], n + 1)
            sides.append(np.stack([np.interp(t, way, q[:, 0]), np.interp(t, way, q[:, 1])], 1))
        line = (sides[0] + sides[1]) / 2
        row, col = ((N_MAX - line[:, 1]) * 2).astype(int), ((line[:, 0] - E_MIN) * 2).astype(int)
        if len(line) < 2 or row.min() < 1 or col.min() < 1 or row.max() >= chm.shape[0] - 1 or col.max() >= chm.shape[1] - 1:
            continue
        seen = np.array([np.asarray(chm[a - 1:a + 2, b - 1:b + 2]).max() for a, b in zip(row, col)])
        seen = seen[(seen > 1.2) & (seen < 4.5)]                     # neither bare ground nor the tree above
        across = float(np.median(np.linalg.norm(sides[0] - sides[1], axis=1)))
        out.append((line, float(np.clip(np.median(seen), 1.6, 3.0)) if len(seen) else 2.0, float(np.clip(across, 0.2, 0.5))))
    return out


def _posts(rings, house):
    """Places for posts: the corners, and in between where an edge is long."""
    for ring in rings:
        r = cv2.approxPolyDP((ring - ring[0]).astype(np.float32).reshape(-1, 1, 2), 0.45, True).reshape(-1, 2) + ring[0]
        if len(r) < 3:
            continue
        mid = r.mean(0)
        for a, b in zip(r, np.roll(r, -1, 0)):
            n = max(1, round(float(np.linalg.norm(b - a)) / 5.5))
            for k in range(n):
                p = a + (b - a) * k / n
                p = p + (mid - p) * min(0.2, 0.18 / max(0.2, float(np.linalg.norm(mid - p))))
                if not house(*p):
                    yield p


def crane(pen, corners, z, oid):
    """A triangle of steel beams on posts with a trolley, for lifting boats out of the water."""
    steel = np.array([206.0, 210.0, 212.0])
    for a, b in zip(corners, np.roll(corners, -1, 0)):
        pen.bar((*a, z), (*b, z), 0.34, steel, oid)
    side = [float(np.linalg.norm(corners[(k + 1) % 3] - corners[(k + 2) % 3])) for k in range(3)]
    k = int(np.argmin(side))                                         # the rail runs from the short side out to the far corner
    a, b = (corners[(k + 1) % 3] + corners[(k + 2) % 3]) / 2, corners[k]
    pen.bar((*a, z + 0.05), (*b, z + 0.05), 0.26, steel * 0.86, oid)
    c = a + 0.55 * (b - a)
    pen.box(c, (b - a) / np.linalg.norm(b - a), 0.45, 0.3, z - 0.5, z + 0.15, (226, 178, 62), oid)
    pen.bar((*c, z - 0.5), (*c, z - 2.1), 0.07, POST, oid, cast=False)
    pen.box(c, (1.0, 0.0), 0.14, 0.14, z - 2.4, z - 2.1, (70, 74, 82), oid)


def draw(pen, dem, house, on_model, bridge=lambda e, n: None):
    """Draws all of them that are in the picture. `dem(e, n)`: ground; `house(e, n)`: is there a building?
    `bridge(e, n)`: (e, n, height) at the edge of a bridge close by, on which a barrier goes on where the ground drops away."""
    for i, (rings, h, tone) in enumerate(shelters()):
        r = rings[0]
        mid, reach = (r.min(0) + r.max(0)) / 2, float(np.ptp(r, 0).max()) / 2
        if not on_model(*mid) or not pen.seen(*mid, dem(*mid), reach + 8.0):
            continue
        ground = [dem(*p) for p in r[:: max(1, len(r) // 12)]]
        z = float(np.median(ground)) + h
        for p in _posts(rings, house):
            g = dem(*p)
            if g < z - 1.2:
                pen.bar((*p, g), (*p, z - 0.1), 0.14, POST, SHELTER_ID + i)
        corners = cv2.approxPolyDP((r - mid).astype(np.float32).reshape(-1, 1, 2), 0.6, True).reshape(-1, 2) + mid
        if len(corners) == 3 and h > 4.0:                            # three sides, high above the quay: the harbour's boat crane
            crane(pen, corners, z, SHELTER_ID + i)
            continue
        slab(pen, rings, z, 0.22, tone, SHELTER_ID + i, edge=np.minimum(tone * 1.12 + 8, 236))
    moved = [(p, np.array(q)) for line, _, _ in barriers() for p in line
             if (q := bridge(*p)) is not None and q[2] - dem(*p) > 1.5]
    for i, (line, h, thick) in enumerate(barriers()):
        foot = []
        for p in line:
            for o, q in moved:                                       # it swings over to the edge of the bridge and back
                far = float(np.linalg.norm(p - o))
                if far < 0.01:
                    foot.append(q)
                    break
            else:
                far, o, q = min(((float(np.linalg.norm(p - o)), o, q) for o, q in moved), key=lambda v: v[0], default=(99.0, p, p))
                p = p + (q[:2] - o) * max(0.0, 1.0 - far / 16.0)
                foot.append(np.array((*p, dem(*p))))
        tone = np.array([170.0, 167.0, 158.0]) if thick > 0.29 else np.array([146.0, 121.0, 94.0])        # concrete, or boards
        for k, ((*a, za), (*b, zb)) in enumerate(zip(foot[:-1], foot[1:])):
            mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            if not on_model(*mid) or not pen.seen(*mid, dem(*mid), 8.0) or house(*mid):
                continue
            pen.wall(*a, *b, za, zb, h, thick, tone * (1.0 if k % 2 else 0.965), BARRIER_ID + i, top=np.minimum(tone * 1.16, 235))
            pen.bar((*a, za), (*a, za + h + 0.08), 0.20, tone * 0.82, BARRIER_ID + i, cast=False)
    for i, (r, ring, post, way) in enumerate(fountains()):
        mid = (r.min(0) + r.max(0)) / 2
        if not on_model(*mid) or not pen.seen(*mid, dem(*mid), 6.0):
            continue
        oid = FOUNTAIN_ID + i
        z, size = max(dem(*p) for p in r), float(np.ptp(r, 0).max())
        top = z + (0.42 if ring else 0.58)
        slab(pen, [r], top, top - min(dem(*p) for p in r) + 0.2, STONE_TOP, oid, edge=STONE)
        half = np.linalg.norm(r - mid, axis=1).mean()
        rim = min(0.30, 0.20 * half)
        for shrink, tone, up in ((rim, WET, 0.02), (rim * 1.25, WATER, 0.03)):
            slab(pen, [mid + (r - mid) * (1 - shrink / half * 1.15)], top + up, 0.0, tone, oid)
        if ring:
            pen.bar((*post, top), (*post, top + 0.75), 0.30, STONE, oid)
            pen.bar((*post, top + 0.80), (*post, top + 0.88), min(1.0, size * 0.28), STONE_TOP, oid)
        else:
            pen.box(post, way, 0.15, 0.17, top - 0.1, top + 0.85, STONE, oid, top=STONE_TOP)
            pen.bar((*(post + way * 0.15), top + 0.62), (*(post + way * 0.45), top + 0.56), 0.07, (70, 74, 78), oid)


def water(proj_uv, dem, on_model) -> list[dict]:
    """Where the water of each fountain runs: from the spout, to the surface (picture coordinates)."""
    names = {(2683370.4, 1241298.5): "Dorfplatz (Reformierte Kirche)", (2683711.7, 1241492.3): "C.F. Meyer-Haus (Alte Landstrasse)",
             (2683512.9, 1242451.5): "Sanatorium", (2683282.9, 1242025.5): "Stockengut", (2683769.9, 1241223.4): "Broelberg",
             (2683994.3, 1241917.5): "Bendlikon", (2683932.9, 1241938.6): "Bahnhofstrasse"}
    out = []
    for r, ring, post, way in fountains():
        mid = (r.min(0) + r.max(0)) / 2
        if not on_model(*mid):
            continue
        top = max(dem(*p) for p in r) + (0.42 if ring else 0.58)
        if ring:
            reach = 0.55 * float(np.linalg.norm(r - mid, axis=1).mean())
            ways = [np.array([np.cos(a), np.sin(a)]) for a in np.radians((12.0, 102.0 + 45.0, -168.0, -33.0))]
            runs = [((*(post + w * 0.12), top + 0.86), (*(post + w * reach), top)) for w in ways]
        else:
            reach = min(0.95, 0.6 * float(np.linalg.norm(r[1] - r[0])))
            runs = [((*(post + way * 0.45), top + 0.56), (*(post + way * reach), top))]
        near = min(names, key=lambda k: np.hypot(k[0] - mid[0], k[1] - mid[1]))
        u, v = proj_uv(*mid, top)
        item = {"u": u, "v": v, "z": round(float(top), 2), "jets": [[*proj_uv(*a), *proj_uv(*b)] for a, b in runs]}
        if np.hypot(near[0] - mid[0], near[1] - mid[1]) < 3.0:
            item["name"] = names[near]
        out.append(item)
    return out


def smoke(proj_uv, flues, on_model, apart: float = 55.0, most: int = 72) -> list[dict]:
    """Chimneys that smoke on a cold day, spread evenly over the town."""
    out, taken = [], []
    for b, e, n, top in sorted(flues, key=lambda f: (f[0] * 7919 + int(f[1] * 10) * 104729) % 10007):
        if len(out) == most:
            break
        if not on_model(e, n) or any(np.hypot(e - x, n - y) < apart for x, y in taken):
            continue
        taken.append((e, n))
        u, v = proj_uv(e, n, top)
        out.append({"u": u, "v": v, "phase": round(len(out) * 0.6180339887 % 1.0, 2)})
    return out
