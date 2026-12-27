"""Draws the walls, balconies and roof objects of the ordinary houses from their records (facade_profiles.py).

Walls are painted point by point in wall coordinates: metres along the wall and height above sea. Balconies, chimneys,
lift housings and dormers are real geometry added to the building mesh, so they hide, overlap and catch light like the
rest of the house.
"""

from __future__ import annotations

import math

import numba as nb
import numpy as np

from . import closed_walls
from .config import RAW_CACHE_DIR
from .facade_profiles import BARN, INTERWAR, MODERN, NB, NEW, OLD, POSTWAR, PUBLIC, SHED, WORKS

PROFILES = RAW_CACHE_DIR / "facades" / "profiles.npz"

# materials of a wall
PLASTER, BOARDS, PLANKS, BRICK, CONCRETE, SHEET = range(6)
# materials of added geometry
ROW = 3                                                              # a dormer that stands in a row
SLAB, BARS, GLASS, PANEL, SHAFT, CAP, TILES, UNIT, DORMER_WALL, TIMBER_RAIL, DORMER_FRONT = range(20, 31)


def _hash(*v) -> float:
    h = 2166136261
    for x in v:
        h = ((h ^ (int(x) & 0xFFFFFFFF)) * 16777619) & 0xFFFFFFFF
        h ^= h >> 15
    return (h * 2654435761 & 0xFFFFFFFF) / 4294967296.0


def _luma(c) -> float:
    return float(0.30 * c[0] + 0.59 * c[1] + 0.11 * c[2])


# usual wall colours by age, where no photograph shows the wall (plain Zurich-lakeside plaster tones)
USUAL = {
    OLD: [(233, 226, 208), (238, 234, 222), (231, 214, 178), (226, 206, 170), (222, 216, 202), (236, 224, 192)],
    INTERWAR: [(235, 229, 212), (238, 235, 226), (230, 216, 184), (226, 218, 200), (222, 205, 182), (232, 222, 196)],
    POSTWAR: [(233, 229, 218), (238, 236, 230), (226, 219, 203), (221, 213, 198), (230, 220, 198)],
    MODERN: [(236, 233, 224), (228, 220, 204), (222, 204, 180), (232, 226, 212), (216, 206, 192)],
    NEW: [(240, 239, 235), (233, 231, 225), (222, 218, 209), (206, 200, 190), (238, 235, 228)],
    PUBLIC: [(234, 231, 222), (226, 220, 206)],
    WORKS: [(224, 222, 216), (210, 208, 202)],
    SHED: [(226, 221, 210), (212, 206, 194), (146, 112, 82), (128, 98, 74)],
    BARN: [(122, 92, 68), (138, 106, 78)],
}
SHUTTERS = [(66, 98, 74), (84, 112, 88), (104, 112, 116), (126, 72, 56), (92, 74, 60), (146, 152, 150), (58, 84, 102), (174, 168, 154)]


class Facades:
    """Everything the painter needs, laid out in flat arrays."""

    def __init__(self, landmarks: set[int], n_tri: int, known=None):
        """`known`: walls whose colour is on record, {house: colour}; it goes before the one measured in the photographs."""
        z = np.load(PROFILES)
        self.tri_wall = z["tri_wall"].astype(np.int64)
        W, top, foot = z["walls"], z["top"], z["foot"]
        more = closed_walls.load()
        if more is not None:                                         # walls the building model leaves out come last
            self.tri_wall = np.concatenate([self.tri_wall, more["wall"] + len(W)])
            W, top, foot = np.concatenate([W, more["walls"]]), np.concatenate([top, more["top"]]), np.concatenate([foot, more["foot"]])
        self.indoors = set() if more is None else set(more["inside"].tolist())
        assert len(self.tri_wall) == n_tri, "facade profiles belong to another building model"
        self.walls, self.top, self.foot = W, top, foot
        self.eave, self.h = z["eave"], z["storey"]
        self.kind = z["kind"].copy()
        self.register = z["register"]
        nb_ = len(self.kind)
        self.mine = np.ones(nb_, bool)
        self.mine[[i for i in landmarks if i >= 0]] = False
        self._colours(z["rgb"], z["sure"], known or {})
        self._columns()
        self._platforms(z["balconies"])
        self.roof_objects = self._rows(z["roof_objects"].copy())

    # -- colours --------------------------------------------------------------------------------------------------------

    def _colours(self, rgb, sure, known) -> None:
        n = len(self.kind)
        self.rgb = np.zeros((n, 3), np.float32)
        self.material = np.zeros(n, np.int64)
        self.trim, self.plinth = np.zeros((n, 3), np.float32), np.zeros((n, 3), np.float32)
        self.shutter, self.frame = np.zeros((n, 3), np.float32), np.zeros((n, 3), np.float32)
        for b in range(n):
            k = int(self.kind[b])
            usual = np.array(USUAL[k][int(_hash(b, 1) * len(USUAL[k]))], float)
            c = rgb[b].copy()
            trust = min(1.0, sure[b] / 45.0) * (0.55 if k == SHED else 1.0)
            if trust > 0.05:
                y = _luma(c)
                # haze and overexposure in the photographs take colour away; walls in half shade come out too dark
                tint = (c - y) * 1.75 + np.array([1.8, 0.3, -5.0])
                y = min(244.0, y if y > 200 else 200 - (200 - y) * 0.86)
                spread = np.abs(tint).max()
                if spread > 1:
                    tint *= 52 * math.tanh(spread / 52) / spread
                c = np.clip(y + tint, 34, 247)
                c = c * trust + usual * (1 - trust)
            else:
                c = usual
            if b in known:
                c = np.array(known[b], float)
            y = _luma(c)
            warm = c[0] - c[2]
            self.rgb[b] = c
            if k in (SHED, BARN) and y < 165 and warm > 18:
                self.material[b] = PLANKS
            elif y < 150 and warm > 34:
                self.material[b] = BOARDS if c[0] - c[1] < 62 else BRICK
            elif k in (WORKS,) and y < 200 and abs(warm) < 16:
                self.material[b] = SHEET
            elif k in (POSTWAR, NEW, PUBLIC) and y < 178 and abs(warm) < 20:
                self.material[b] = CONCRETE
            light = y > 196
            if k == OLD:
                self.trim[b] = (222, 215, 200) if light else (232, 226, 212)
            elif k == INTERWAR:
                self.trim[b] = np.clip(c * (0.90 if light else 1.12), 40, 246)
            else:
                self.trim[b] = np.clip(c * 0.93, 40, 246)
            self.plinth[b] = (164, 158, 147) if k in (OLD, BARN) else np.clip(np.array([168, 166, 161]) * 0.6 + c * 0.28, 60, 214)
            r = _hash(b, 2)
            if (k == OLD and r < 0.80) or (k == INTERWAR and r < 0.66) or (k == POSTWAR and r < 0.22):
                self.shutter[b] = SHUTTERS[int(_hash(b, 3) * (6 if k == OLD else 8))]
            if k in (NEW,) or (k == MODERN and r > 0.7) or k == WORKS:
                self.frame[b] = (62, 66, 72)
            elif k in (OLD, INTERWAR, POSTWAR, MODERN, PUBLIC):
                self.frame[b] = (240, 239, 233) if r < 0.82 else (124, 92, 66)
            else:
                self.frame[b] = (206, 204, 196)

    # -- windows --------------------------------------------------------------------------------------------------------

    def _columns(self) -> None:
        W = self.walls
        L = W[:, 5] - W[:, 4]
        by_b: dict[int, list[int]] = {}
        for k in range(len(W)):
            by_b.setdefault(int(W[k, 0]), []).append(k)
        #            spacing, half width, height, sill
        shape = {OLD: (2.75, 0.52, 1.55, 0.85), INTERWAR: (3.1, 0.60, 1.42, 0.90), POSTWAR: (3.6, 0.85, 1.36, 0.92), MODERN: (3.8, 0.95, 1.45, 0.88),
                 NEW: (4.0, 1.25, 2.18, 0.12), PUBLIC: (3.0, 0.90, 1.75, 0.85), WORKS: (3.3, 1.35, 1.55, 1.05), SHED: (3.4, 0.40, 0.70, 1.25), BARN: (4.6, 0.45, 0.80, 1.35)}
        start, count, cols = np.zeros(len(W), np.int64), np.zeros(len(W), np.int64), []
        self.win_h, self.win_sill = np.zeros(len(self.kind)), np.zeros(len(self.kind))
        self.bay = np.zeros(len(self.kind))
        for b, ks in by_b.items():
            kd = int(self.kind[b])
            sp, hw, wh, sill = shape[kd]
            sp *= 0.90 + 0.22 * _hash(b, 4)
            hw *= 0.92 + 0.18 * _hash(b, 13)
            sp = max(sp, 2 * hw + (1.35 if self.shutter[b].any() else 0.8))
            if kd in (POSTWAR, MODERN) and _hash(b, 5) < 0.35:
                wh, sill = 2.05, 0.18                                  # French windows
            sill = min(sill, max(0.62, 0.30 * self.h[b])) if sill > 0.3 else sill
            wh = min(wh, self.h[b] - 0.38 - sill)
            self.win_h[b], self.win_sill[b], self.bay[b] = wh, sill, sp
            for k in ks:
                start[k] = len(cols)
                if L[k] < 1.9:
                    continue
                az = math.degrees(math.atan2(W[k, 1], W[k, 2])) % 360
                bright = 45 < az < 290                             # lake and sun side carry the rooms, the north side the stairs
                m = 0.95 + hw + (0.45 if self.shutter[b].any() else 0.0)
                n = int((L[k] - 2 * m) / sp) + 1 if L[k] > 2 * m else (1 if L[k] > 2 * hw + 1.2 else 0)
                if kd == SHED:
                    n = min(n, 1) if _hash(b, k, 6) < 0.5 else 0
                if kd == BARN:
                    n = min(n, 2)
                side = hw if bright else hw * 0.82
                for i in range(n):
                    if not bright and n >= 3 and _hash(b, k, i, 7) < 0.34:
                        continue
                    cols.append((L[k] / 2 + (i - (n - 1) / 2) * sp, side))
                count[k] = len(cols) - start[k]
        self.col_start, self.col_n = start, count
        self.cols = np.array(cols, float).reshape(-1, 2)
        self._doors(by_b, L)

    def _doors(self, by_b, L) -> None:
        """One front door for every house, on the wall whose foot lies highest among the larger ones (the street side of the slope)."""
        self.door = np.full(len(self.walls), -1.0)
        for b, ks in by_b.items():
            kd = int(self.kind[b])
            best, score = -1, -1e9
            for k in ks:
                if k in self.indoors or L[k] < 2.8 or self.walls[k, 7] - self.foot[k].mean() < 2.5 or self.foot[k].max() - self.foot[k].min() > 1.6:
                    continue
                if self.walls[k, 6] > self.foot[k].mean() - 0.05 and self.walls[k, 6] - self.foot[k].min() > 0.6:
                    continue
                s = self.foot[k].mean() * 0.8 + min(L[k], 12) * 0.25 + 2.0 * _hash(b, k, 8)
                if kd == SHED:
                    s = L[k] + 0.5 * _hash(b, k, 8)
                if s > score:
                    best, score = k, s
            if best < 0:
                continue
            if kd in (SHED, BARN):
                self.door[best] = L[best] / 2
                continue
            c = self.cols[self.col_start[best] : self.col_start[best] + self.col_n[best]]
            if len(c) >= 2:                                              # between two windows if there is room, else in a window's place
                i = int(np.argmin(np.abs(c[:, 0] - L[best] / 2)))
                self.door[best] = c[i, 0]
            else:
                self.door[best] = min(L[best] - 1.0, L[best] * 0.32)

    # -- balconies ------------------------------------------------------------------------------------------------------

    def _platforms(self, bal) -> None:
        """Balcony slabs: wall, from, to, depth, height of the slab, style of the rail."""
        W = self.walls
        out = []
        self.under = np.zeros((len(W), 4), np.float64)                   # from, to, lowest and highest slab: rooms open onto it
        for k, a, b_, depth, low in bal:
            k = int(k)
            b = int(W[k, 0])
            if not self.mine[b] or self.kind[b] in (SHED, BARN):
                continue
            lines = self.eave[b] - 0.25 - np.arange(1, 9) * self.h[b]
            ground = float(np.interp(0.5 * (a + b_), np.linspace(0, W[k, 5] - W[k, 4], NB), self.foot[k]))
            fits = [z for z in lines if low - 1.5 <= z <= low + 0.45]
            if not fits:
                continue
            z = fits[int(np.argmin([abs(low - 0.35 - q) for q in fits]))]
            if z - ground < 1.9:
                continue
            flats = self.register[b, 3]
            stack = [z] + ([q for q in lines if q < z - 0.5 and q - ground > 1.9] if flats >= 3 else [])
            kd = int(self.kind[b])
            r = _hash(b, 9)
            rail = {OLD: BARS if r < 0.6 else TIMBER_RAIL, INTERWAR: BARS if r < 0.6 else PANEL, POSTWAR: PANEL if r < 0.6 else BARS,
                    MODERN: BARS if r < 0.6 else PANEL, NEW: GLASS if r < 0.75 else BARS}.get(kd, BARS)
            for q in stack:
                out.append((k, a, b_, depth, q, rail))
            self.under[k] = (a, b_, min(stack), max(stack)) if self.under[k, 1] == 0 else (
                min(a, self.under[k, 0]), max(b_, self.under[k, 1]), min(min(stack), self.under[k, 2]), max(max(stack), self.under[k, 3]))
        self.platforms = np.array(out, float).reshape(-1, 6)

    # -- geometry -------------------------------------------------------------------------------------------------------

    def geometry(self, roof_tone, pitched):
        """Triangles of balconies and roof objects: corners, normals, house, material, colour, and u, v of every corner."""
        P, M, C, B, U = [], [], [], [], []

        def quad(p, mat, col, b, uv, ref=None):
            """Two triangles (or one) that face away from ref."""
            p = np.asarray(p, float)
            if len(p) == 3:
                p, uv = p[[0, 1, 2, 2]], [*uv, uv[2]]
            if ref is not None and np.dot(np.cross(p[1] - p[0], p[2] - p[0]), p.mean(0) - ref) < 0:
                p, uv = p[::-1], uv[::-1]
            for i in ((0, 1, 2), (0, 2, 3)):
                P.append(p[list(i)]); M.append(mat); C.append(col); B.append(b); U.append([uv[j] for j in i])

        def box(o, ax, ay, z0, z1, mat, col, b, top=None, topcol=None):
            """Upright box on corner o with edge vectors ax, ay."""
            o, ax, ay = (np.array([*v, 0.0]) for v in (o, ax, ay))
            lift = lambda q, z: q + np.array([0, 0, z])
            c = [o, o + ax, o + ax + ay, o + ay]
            mid = o + 0.5 * (ax + ay) + np.array([0, 0, 0.5 * (z0 + z1)])
            for i in range(4):
                a, d = c[i], c[(i + 1) % 4]
                w = float(np.linalg.norm(d - a))
                quad([lift(a, z0), lift(d, z0), lift(d, z1), lift(a, z1)], mat, col, b, [(0, 0), (w, 0), (w, z1 - z0), (0, z1 - z0)], mid)
            quad([lift(q, z1) for q in c], mat if top is None else top, col if topcol is None else topcol, b, [(0, 0), (1, 0), (1, 1), (0, 1)], mid)
            if mat == SLAB:
                quad([lift(q, z0) for q in c], mat, col, b, [(0, 0), (1, 0), (1, 1), (0, 1)], mid)

        W = self.walls
        for k, a, b_, depth, z, rail in self.platforms:
            k = int(k)
            b, nx, ny, off, u0 = int(W[k, 0]), W[k, 1], W[k, 2], W[k, 3], W[k, 4]
            t, n = np.array([-ny, nx]), np.array([nx, ny])
            o = n * (off - 0.02) + t * (u0 + a)
            ax, ay = t * (b_ - a), n * depth
            slab = np.clip(self.rgb[b] * 0.35 + np.array([226, 224, 217]) * 0.65, 0, 244)
            box(o, ax, ay, z - 0.20, z, SLAB, slab, b)
            col = {BARS: (88, 92, 98), GLASS: (178, 204, 214), TIMBER_RAIL: (124, 90, 62)}.get(int(rail))
            if col is None:
                col = np.clip(self.rgb[b] * (0.96 if _hash(b, 10) < 0.6 else 0.84), 0, 245)
            z0, z1 = z + 0.0, z + 0.98
            e = 0.04
            p0, p1 = o + ay + n * -e, o + ax + ay + n * -e
            lift = lambda q, zz: np.array([q[0], q[1], zz])
            w, d = b_ - a, depth
            inner = lift(o + 0.5 * ax + 0.4 * ay, z)
            quad([lift(p0, z0), lift(p1, z0), lift(p1, z1), lift(p0, z1)], rail, col, b, [(0, 0), (w, 0), (w, 1), (0, 1)], inner)
            for s0, s1 in ((o, p0), (p1, o + ax)):
                quad([lift(s0, z0), lift(s1, z0), lift(s1, z1), lift(s0, z1)], rail, col, b, [(0, 0), (d, 0), (d, 1), (0, 1)], inner)
        self.flues = []                                              # house, place and top of every chimney
        per: dict[int, int] = {}
        for b, what, e, n_, z, peak, we, wn, gx, gy, wide in sorted(self.roof_objects.tolist(), key=lambda r: -r[5]):
            b = int(b)
            if what == ROW and not pitched[b]:
                what = 0
            if not self.mine[b] and what != ROW and not (what == 0 and pitched[b]):
                continue                                             # landmarks bring their own roofs; their chimneys are surveyed
            per[b] = per.get(b, 0) + (what != ROW)
            if what != ROW and per[b] > (9 if self.kind[b] in (WORKS, PUBLIC) else 4):
                continue
            # objects stand square to the longest wall of their house
            ks = np.nonzero(W[:, 0] == b)[0]
            k = ks[np.argmax(W[ks, 5] - W[ks, 4])]
            t, n = np.array([-W[k, 2], W[k, 1]]), np.array([W[k, 1], W[k, 2]])
            c = np.array([e, n_])
            if what == 0:
                hw = 0.30 + 0.14 * _hash(b, e * 10, 11)
                hd = 0.28
                top = z + float(np.clip(peak * 1.05 + 0.1, 0.75, 1.75))
                r = _hash(b, 12)
                col = (166, 110, 88) if self.kind[b] in (OLD, INTERWAR) and r < 0.45 else ((198, 192, 180) if r < 0.75 else (134, 132, 130))
                box(c - t * hw - n * hd, t * 2 * hw, n * 2 * hd, z - 0.9, top, SHAFT, col, b)
                box(c - t * (hw + 0.07) - n * (hd + 0.07), t * 2 * (hw + 0.07), n * 2 * (hd + 0.07), top, top + 0.12, CAP, (92, 92, 94), b)
                self.flues.append((b, e, n_, top + 0.12))
            elif what == 1:
                hw, hd = np.clip(we / 2, 0.45, 5.0), np.clip(wn / 2, 0.45, 5.0)
                box(c - t * hw - n * hd, t * 2 * hw, n * 2 * hd, z - 0.1, z + float(np.clip(peak, 0.5, 3.4)), UNIT, (176, 178, 180), b)
            else:
                g = float(np.hypot(gx, gy))
                if not 0.25 < g < 2.2:
                    continue
                self._dormer(quad, b, c, -np.array([gx, gy]) / g, g, z, float(np.clip(peak, 0.9, 1.9)), float(np.clip(wide, 1.2, 7.0)), roof_tone[b])
        P = np.array(P, float).reshape(-1, 3, 3)
        nrm = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
        nrm /= np.maximum(1e-9, np.linalg.norm(nrm, axis=1, keepdims=True))
        return P, nrm, np.array(B, np.int64), np.array(M, np.int64), np.array(C, float).reshape(-1, 3), np.array(U, float).reshape(-1, 3, 2)

    @staticmethod
    def _rows(o):
        """Four or more small things at one height on a slope are a row of dormers, however small; no house has such a row of chimneys."""
        for b in np.unique(o[:, 0]):
            i = np.nonzero((o[:, 0] == b) & (o[:, 1] != 1) & (np.hypot(o[:, 8], o[:, 9]) > 0.25) & (o[:, 5] > 0.7) & (o[:, 5] < 2.4))[0]
            for z in np.sort(o[i, 4]):
                q = i[(o[i, 4] >= z) & (o[i, 4] < z + 0.45)]
                if len(q) >= 4 and (o[q, 1] == 2).sum() + (o[q, 1] == 0).sum() == len(q):
                    o[q, 1] = ROW
                    o[q, 5] = np.median(o[q, 5])
                    o[q, 10] = np.clip(o[q, 10], 1.35, None)
                    i = np.setdiff1d(i, q)
        return o

    def _dormer(self, quad, b, c, s, g, z, peak, w, tone) -> None:
        """Dormer on a slope: c its middle, s the way down, g the slope, w its width."""
        a = np.array([-s[1], s[0]])
        half = min(0.9, 0.42 * peak / g + 0.25)
        zb = z - g * half                                            # roof under the front wall
        zt = z + peak
        gable = w < 2.7
        rise = min(0.45 * w, 0.42 * (zt - zb)) if gable else 0.0
        ze = zt - rise
        at = lambda along, back, h: np.array([*(c + s * (half - back) + a * along), h])
        cells = max(1, int((w - 0.2) / 1.15))
        wall, tile = np.clip(self.rgb[b] * 0.97, 0, 246), np.clip(tone * 0.97, 20, 235)
        ref = at(0, 1.0, zb)
        quad([at(-w / 2, 0, zb), at(w / 2, 0, zb), at(w / 2, 0, ze), at(-w / 2, 0, ze)], DORMER_FRONT, wall, b, [(0, 0), (cells, 0), (cells, 1), (0, 1)], ref)
        back = lambda h: max(0.2, (h - zb) / g)                       # there the height h meets the roof again
        for side in (-1, 1):
            quad([at(side * w / 2, 0, zb), at(side * w / 2, 0, ze), at(side * w / 2, back(ze), ze)], DORMER_WALL, wall, b, [(0, 0), (0, 1), (1, 1)], ref)
        o, lip = 0.16, 0.14
        if gable:
            quad([at(-w / 2, 0, ze), at(w / 2, 0, ze), at(0, 0, zt)], DORMER_WALL, wall, b, [(0, 0), (1, 0), (0, 1)], ref)
            drop = rise * o / (w / 2)
            for side in (-1, 1):
                quad([at(side * (w / 2 + o), -lip, ze - drop + 0.05), at(side * (w / 2 + o), back(ze - drop), ze - drop + 0.05), at(0, back(zt), zt + 0.05), at(0, -lip, zt + 0.05)],
                     TILES, tile, b, [(0, 0), (1, 0), (1, 1), (0, 1)], ref)
        else:
            f = 0.10 * g                                              # shed dormer, its roof falls gently forwards
            deep = (zt + 0.05 - zb) / max(0.05, g - f)
            quad([at(-w / 2 - o, -lip, zt + 0.05), at(w / 2 + o, -lip, zt + 0.05), at(w / 2 + o, deep, zt + 0.05 + f * deep), at(-w / 2 - o, deep, zt + 0.05 + f * deep)],
                 TILES, tile, b, [(0, 0), (1, 0), (1, 1), (0, 1)], ref)

    def paint(self, tri, owner, e, n, z, mode: int):
        """Colour and material of wall points. mode 0 day, 1 evening, 2 night. Returns rgb, code (0 wall, 1 glass, 2 lit glass)."""
        k = self.tri_wall[tri]
        none = k < 0
        w = self.walls[np.maximum(k, 0)]
        u = (-w[:, 2] * e + w[:, 1] * n - w[:, 4]).astype(np.float64)
        b = w[:, 0].astype(np.int64)
        rgb, code = np.zeros((len(k), 3), np.float32), np.zeros(len(k), np.uint8)
        _paint(k, b, u, z.astype(np.float64), self.walls[:, 5] - self.walls[:, 4], self.top, self.foot, self.col_start, self.col_n, self.cols, self.door, self.under,
               self.kind.astype(np.int64), self.eave, self.h, self.win_h, self.win_sill, self.rgb.astype(np.float64), self.material, self.trim.astype(np.float64),
               self.plinth.astype(np.float64), self.shutter.astype(np.float64), self.frame.astype(np.float64), mode, rgb, code)
        if none.any():
            rgb[none] = self.rgb[owner[none]]
        return rgb, code


# ---------------------------------------------------------------------------------------------------------------------
# Painter
# ---------------------------------------------------------------------------------------------------------------------

@nb.njit(cache=True)
def _h(a, b, c, d):
    h = np.uint32(2166136261)
    for x in (a, b, c, d):
        h = np.uint32((h ^ np.uint32(x & 0xFFFFFFFF)) * np.uint32(16777619))
        h ^= h >> np.uint32(15)
    h = np.uint32(h * np.uint32(2654435761))
    return (h >> np.uint32(8)) / 16777216.0


@nb.njit(cache=True)
def _along(line, f):
    x = f * NB - 0.5
    if x <= 0:
        return line[0]
    if x >= NB - 1:
        return line[NB - 1]
    i = int(x)
    return line[i] + (line[i + 1] - line[i]) * (x - i)


@nb.njit(cache=True)
def _glass(b, f, c, du, dz, hw, wh, kind, mode, frame, out):
    """A window seen from outside; du from its middle, dz from its lower edge. Returns 1 glass, 2 lit, 0 frame."""
    r = _h(b, f, c, 1)
    q = _h(b, f, c, 2)
    au = abs(du)
    t = 0.055 if kind < 8 else 0.05
    edge = au > hw - t or dz < t or dz > wh - t
    wide = hw > 0.62
    bar = False
    if kind == OLD or kind == INTERWAR:
        bar = au < 0.035 or (kind == OLD and abs(dz - wh * 0.66) < 0.028)
    elif wide:
        parts = 2 if hw < 1.15 else 3
        s = (du + hw) / (2 * hw) * parts
        bar = abs(s - round(s)) * (2 * hw / parts) < 0.035
    if edge or bar:
        k = 0.92 if edge else 1.0
        if mode == 2:
            k *= 0.9
        for i in range(3):
            out[i] = frame[i] * k
        return 0
    lit = (mode == 2 and r < 0.47) or (mode == 1 and r < 0.20)
    blind = 0.0
    if kind >= POSTWAR and q < 0.42:
        blind = (0.25 + 1.6 * q) * wh                               # roller shutter part way down
    if blind > 0 and dz > wh - blind:
        lam = (dz / 0.13) % 1.0
        g = 204.0 if lam > 0.28 else 176.0
        if mode == 2 and lit:
            out[0], out[1], out[2] = 214.0, 184.0, 134.0
            return 0
        out[0], out[1], out[2] = g, g - 2, g - 6
        return 0
    v = dz / wh
    if lit:
        warm = _h(b, f, c, 3)
        out[0] = 255.0
        out[1] = 206.0 + 26 * warm - 18 * v
        out[2] = 122.0 + 62 * warm - 26 * v
        if au > hw * 0.62 and q > 0.5:                              # curtains glow a little darker
            out[0], out[1], out[2] = 238.0, out[1] * 0.86, out[2] * 0.82
        return 2
    if mode == 2:
        out[0], out[1], out[2] = 30.0 + 12 * v, 40.0 + 16 * v, 62.0 + 24 * v
        return 1
    # sky in the glass: dark room below, light above, one slanted glint
    g = v + du * 0.18 + 0.12 * (r - 0.5)
    if g > 0.62:
        a0, a1, a2 = 118.0, 146.0, 168.0
    elif g > 0.36:
        a0, a1, a2 = 78.0, 104.0, 128.0
    else:
        a0, a1, a2 = 50.0, 68.0, 88.0
    if q > 0.55 and au > hw * 0.60:                                 # curtains
        a0, a1, a2 = a0 * 0.4 + 128, a1 * 0.4 + 126, a2 * 0.4 + 120
    if mode == 1:
        a0, a1, a2 = a0 * 1.12 + 10, a1 * 0.92, a2 * 0.96
    out[0], out[1], out[2] = a0, a1, a2
    return 1


@nb.njit(cache=True)
def _paint(K, B, U, Z, LEN, TOP, FOOT, CS, CN, COLS, DOOR, UNDER, KIND, EAVE, STOREY, WH, SILL, RGB, MAT, TRIM, PLINTH, SHUT, FRAME, mode, out, code):
    px = np.zeros(3)
    for i in range(len(K)):
        k, b, u, z = K[i], B[i], U[i], Z[i]
        if k < 0:
            continue
        kind, L = KIND[b], LEN[k]
        f01 = u / max(L, 0.05)
        top, foot = _along(TOP[k], f01), _along(FOOT[k], f01)
        above, below = z - foot, top - z
        h, eave = STOREY[b], EAVE[b]
        mat = MAT[b]
        r, g, bl = RGB[b, 0], RGB[b, 1], RGB[b, 2]
        m = 1.0
        # --- the wall itself
        if mat == BOARDS:
            s = (z / 0.17) % 1.0
            m = 0.86 if s < 0.22 else 1.0 + 0.05 * (_h(b, int(z / 0.17), 0, 4) - 0.5)
        elif mat == PLANKS:
            s = (u / 0.19) % 1.0
            m = 0.84 if s < 0.20 else 1.0 + 0.07 * (_h(b, int(u / 0.19), 0, 4) - 0.5)
        elif mat == BRICK:
            row = int(z / 0.16)
            m = 0.90 if (z / 0.16) % 1.0 < 0.2 or ((u + 0.15 * (row & 1)) / 0.32) % 1.0 < 0.13 else 1.0 + 0.10 * (_h(b, row, int((u + 0.15 * (row & 1)) / 0.32), 4) - 0.5)
        elif mat == SHEET:
            m = 0.93 if (u / 0.30) % 1.0 < 0.3 else 1.0
        elif mat == CONCRETE:
            m = 0.93 if ((eave - z) / h) % 1.0 < 0.03 or (u / 2.6) % 1.0 < 0.02 else 1.0
        if u < 0.10 or L - u < 0.10:
            m *= 1.05
        if below < 0.55:
            m *= 0.80 if below < 0.30 else 0.90                      # shade of the eaves
        if above < 0.9:
            m *= 0.93 + 0.07 * max(0.0, above) / 0.9
        r, g, bl = r * m, g * m, bl * m
        what = 0
        done = False
        # --- front door, garage door
        d = DOOR[k]
        if d >= 0:
            dc = _along(FOOT[k], d / L)
            zz = z - dc
            au = abs(u - d)
            if kind == SHED or kind == BARN:
                hw = min(1.35, 0.5 * L - 0.35) if L > 2.7 else 0.45
                hh = min(2.15, top - dc - 0.4)
                if kind == BARN:
                    hw, hh = min(1.7, 0.5 * L - 0.5), min(3.1, top - dc - 0.5)
                if hw > 0.3 and hh > 1.6 and au < hw + 0.07 and zz < hh + 0.07:
                    done = True
                    if au > hw or zz > hh:
                        r, g, bl = r * 0.80, g * 0.80, bl * 0.80
                    else:
                        c0 = _h(b, 0, 0, 5)
                        if kind == BARN:
                            r, g, bl = 92.0, 66.0, 48.0
                        elif c0 < 0.5:
                            r, g, bl = 208.0, 207.0, 202.0
                        elif c0 < 0.75:
                            r, g, bl = 142.0, 144.0, 146.0
                        else:
                            r, g, bl = 126.0, 92.0, 66.0
                        s = (zz / 0.42) % 1.0 if hw > 0.6 and kind == SHED else ((u - d + 9) / 0.24) % 1.0
                        if s < 0.12:
                            r, g, bl = r * 0.86, g * 0.86, bl * 0.86
                        if zz > hh - 0.12:
                            r, g, bl = r * 0.72, g * 0.72, bl * 0.72
            elif zz > -0.6 and zz < 2.75 and au < 0.95:
                hw = 0.52
                if zz < 0.16:
                    if au < 0.80:
                        done = True
                        r, g, bl = 186.0, 182.0, 174.0
                elif zz < 2.22 and au < hw + 0.10:
                    done = True
                    if au > hw or zz > 2.12:
                        r, g, bl = TRIM[b, 0], TRIM[b, 1], TRIM[b, 2]
                    else:
                        c0 = _h(b, 0, 0, 6)
                        if kind >= MODERN:
                            r, g, bl = 88.0, 92.0, 98.0
                        elif c0 < 0.4:
                            r, g, bl = 118.0, 82.0, 56.0
                        elif c0 < 0.6:
                            r, g, bl = 74.0, 98.0, 78.0
                        elif c0 < 0.8:
                            r, g, bl = 134.0, 64.0, 54.0
                        else:
                            r, g, bl = 232.0, 230.0, 224.0
                        if zz > 1.2 and zz < 1.95 and au < 0.28:       # pane in the leaf
                            what = _glass(b, 90, 0, u - d, zz - 1.2, 0.33, 0.8, POSTWAR if kind > POSTWAR else kind, mode, FRAME[b], px)
                            r, g, bl = px[0], px[1], px[2]
                        elif au > hw - 0.05:
                            r, g, bl = r * 0.8, g * 0.8, bl * 0.8
                elif zz >= 2.36 and zz < 2.50:
                    done = True                                        # small roof over the door
                    r, g, bl = 122.0, 124.0, 128.0
                elif zz >= 2.22 and zz < 2.36:
                    r, g, bl = r * 0.72, g * 0.72, bl * 0.72
        # --- windows
        if not done and CN[k] > 0 and h > 0:
            q = (eave - 0.25 - z) / h
            fl = int(math.floor(q))                                   # 0 = storey under the eaves, -1 = attic, 1.. further down
            for fq in (fl, fl - 1):
                zf = eave - 0.25 - (fq + 1) * h
                on_balcony = UNDER[k, 1] > 0 and u > UNDER[k, 0] - 0.4 and u < UNDER[k, 1] + 0.4 and zf > UNDER[k, 2] - 0.4 and zf < UNDER[k, 3] + 0.4
                sill, wh = SILL[b], WH[b]
                if on_balcony:
                    sill, wh = 0.06, min(2.15, h - 0.5)
                dz = z - zf - sill
                if dz < -0.35 or dz > wh + 0.35:
                    continue
                for c in range(CS[k], CS[k] + CN[k]):
                    uc, hw = COLS[c, 0], COLS[c, 1]
                    if abs(u - uc) > hw + 0.75:
                        continue
                    hw_, sill_, wh_ = hw, sill, wh
                    if fq < 0:                                        # attic window in the gable
                        hw_, sill_, wh_ = min(hw, 0.55), 0.75, min(1.25, wh)
                        if _h(b, k, 0, 7) < 0.15:
                            continue
                    if d >= 0 and abs(uc - d) < hw_ + 0.95 and zf + sill_ < _along(FOOT[k], d / L) + 2.6 and kind != SHED:
                        continue
                    a0, a1 = (uc - hw_ - 0.1) / L, (uc + hw_ + 0.1) / L
                    ground = max(_along(FOOT[k], a0), _along(FOOT[k], a1))
                    roof = min(_along(TOP[k], a0), _along(TOP[k], a1))
                    zw = zf + sill_
                    if zw < ground + (0.02 if sill_ < 0.3 else 0.55):
                        if sill_ >= 0.3 or zw + 1.4 < ground:
                            # a cellar window where the slope leaves too little room
                            continue
                        lift = ground + 0.05 - zw
                        zw, wh_ = zw + lift, wh_ - lift
                        if wh_ < 1.0:
                            continue
                    if zw + wh_ > roof - 0.30:
                        wh_ = roof - 0.30 - zw
                        if wh_ < 0.75:
                            continue
                    du, dz = u - uc, z - zw
                    au = abs(du)
                    sh = SHUT[b, 0] > 0 and fq >= 0 and hw_ < 0.95 and not on_balcony
                    if au <= hw_ and dz >= 0 and dz <= wh_:
                        what = _glass(b, fq, c - CS[k] + 16 * (k % 64), du, dz, hw_, wh_, kind, mode, FRAME[b], px)
                        r, g, bl = px[0], px[1], px[2]
                        if dz > wh_ - 0.13 and what > 0 and what != 2:
                            r, g, bl = r * 0.66, g * 0.66, bl * 0.66        # the reveal throws shade on the glass
                        if kind == NEW and sill_ < 0.3 and dz < 0.95 and not on_balcony and zw - ground > 1.2:
                            if dz > 0.88 or dz < 0.05:                    # glass guard before a floor-high window
                                r, g, bl, what = 150.0, 156.0, 162.0, 0
                            else:
                                r, g, bl = r * 0.72 + 44, g * 0.72 + 52, bl * 0.72 + 56
                        done = True
                    elif dz >= -0.11 and dz < 0 and au <= hw_ + 0.12 and sill_ > 0.3:
                        r, g, bl = min(246.0, TRIM[b, 0] * 1.05), min(246.0, TRIM[b, 1] * 1.05), min(246.0, TRIM[b, 2] * 1.05)
                        done = True
                    elif dz >= -0.20 and dz < -0.11 and au <= hw_ + 0.10 and sill_ > 0.3:
                        r, g, bl = r * 0.82, g * 0.82, bl * 0.82
                        done = True
                    elif sh and au > hw_ + 0.03 and au <= hw_ + 0.03 + min(0.55, hw_ * 0.95) and dz >= -0.03 and dz <= wh_ + 0.03:
                        x = au - hw_ - 0.03
                        sw = min(0.55, hw_ * 0.95)
                        s0, s1, s2 = SHUT[b, 0], SHUT[b, 1], SHUT[b, 2]
                        if x < 0.05 or x > sw - 0.05 or dz < 0.05 or dz > wh_ - 0.05 or abs(dz - wh_ * 0.5) < 0.035:
                            f = 1.08
                        elif (dz / 0.125) % 1.0 < 0.42:
                            f = 0.78
                        else:
                            f = 0.96
                        r, g, bl = min(246.0, s0 * f), min(246.0, s1 * f), min(246.0, s2 * f)
                        done = True
                    elif (kind == OLD or kind == INTERWAR or kind == PUBLIC) and au <= hw_ + (0.13 if kind == OLD else 0.08) and dz >= 0 and dz <= wh_ + (0.15 if kind == OLD else 0.09):
                        r, g, bl = TRIM[b, 0], TRIM[b, 1], TRIM[b, 2]
                        done = True
                    if done:
                        break
                if done:
                    break
        # --- shade below balconies
        if UNDER[k, 1] > 0 and what != 2 and u > UNDER[k, 0] and u < UNDER[k, 1]:
            zs = UNDER[k, 3]
            while zs > UNDER[k, 2] - 0.3:
                dd = zs - 0.2 - z
                if dd > 0 and dd < 1.5:
                    m = 0.74 + 0.26 * (dd / 1.5) ** 1.5
                    r, g, bl = r * m, g * m, bl * m
                    break
                zs -= h
        # --- plinth
        ph = 0.45 if kind != OLD else 0.62
        if not done and above < ph and kind != SHED and below > 0.4:
            r, g, bl = PLINTH[b, 0], PLINTH[b, 1], PLINTH[b, 2]
            if above > ph - 0.07:
                r, g, bl = r * 1.10, g * 1.10, bl * 1.10
            elif above < 0.14:
                r, g, bl = r * 0.86, g * 0.86, bl * 0.86
        out[i, 0], out[i, 1], out[i, 2] = min(250.0, r), min(250.0, g), min(250.0, bl)
        code[i] = what


@nb.njit(cache=True)
def paint_parts(M, C, U, V, H, ID, mode, out, code, keep):
    """Balconies and roof objects. keep = False where the eye looks through (between the bars of a rail)."""
    for i in range(len(M)):
        m, u, v = M[i], U[i], V[i]
        r, g, b = C[i, 0], C[i, 1], C[i, 2]
        keep[i], code[i] = True, 0
        f = 1.0
        if m == BARS:
            if v > 0.91 or v < 0.09:
                f = 1.15
            elif (u / 0.28) % 1.0 > 0.36:
                keep[i] = False
        elif m == TIMBER_RAIL:
            if v > 0.88:
                f = 1.12
            elif (u / 0.17) % 1.0 < 0.18:
                f = 0.62
        elif m == GLASS:
            if v > 0.93:
                r, g, b = 122.0, 128.0, 134.0
            elif (u / 1.35) % 1.0 < 0.035:
                f = 0.72
            else:
                f = 1.07 if (u * 0.6 + v) % 1.3 < 0.4 else 1.0
        elif m == PANEL:
            if v > 0.92:
                f = 1.06
            elif v < 0.06:
                f = 0.86
        elif m == SHAFT:
            if (v / 0.21) % 1.0 < 0.16 and r - b > 40:
                f = 0.88
        elif m == UNIT:
            f = 0.90 if (v / 0.32) % 1.0 < 0.3 else 1.0
        elif m == DORMER_FRONT:
            q, v1 = u % 1.0, v / max(0.3, H[i])
            au = abs(q - 0.5)
            if au < 0.36 and v1 > 0.16 and v1 < 0.90:
                if au > 0.31 or v1 < 0.21 or v1 > 0.85 or au < 0.03:
                    r, g, b = 236.0, 234.0, 228.0
                elif mode > 0 and _h(ID[i], int(u), 0, 21) < (0.45 if mode == 2 else 0.2):
                    r, g, b = 255.0, 212.0, 136.0
                    code[i] = 2
                elif mode == 2:
                    r, g, b = 32.0, 44.0, 66.0
                    code[i] = 1
                else:
                    r, g, b = (92.0, 120.0, 144.0) if v1 + 0.3 * q > 0.72 else (52.0, 72.0, 92.0)
                    code[i] = 1
        elif m == TILES:
            f = 0.95
        if mode == 2 and m == GLASS:
            f *= 0.9
        out[i, 0], out[i, 1], out[i, 2] = min(250.0, r * f), min(250.0, g * f), min(250.0, b * f)


# ---------------------------------------------------------------------------------------------------------------------
# Roofs
# ---------------------------------------------------------------------------------------------------------------------

CLAY, SLATE, GRAVEL, GREEN, METAL = range(5)


UNDER_TREES = (303, 527)                                             # Rennweg 24 and 26


class Roofs:
    """The measured roof of every house: one clean tone, and what lies on it (roof windows, panels, terraces, beds)."""

    def __init__(self, pitched, walls):
        z = np.load(RAW_CACHE_DIR / "facades" / "roofs.npz")
        self.index, self.origin, self.data, tone = z["index"].astype(np.int64), z["origin"], z["data"], z["tone"].astype(np.float32)
        n = len(tone)
        self.raw, self.tone, self.kind = tone, np.zeros((n, 3), np.float32), np.zeros(n, np.uint8)
        self.has = (self.index[:, 1] > 0) & (tone.sum(1) > 60)
        self.things, self.first = z["things"], z["first"].astype(np.int64)      # solar panels and roof windows as exact shapes
        self.data = np.array(self.data)
        for b in UNDER_TREES:                                        # leaves tint the photographs: back to the roof's own colour
            at, h, w = self.index[b]
            p = self.data[at:at + 4 * h * w].reshape(-1, 4)
            d = p[:, :3].astype(float) - self.raw[b]
            cast = (p[:, 3] == 255) & ((d[:, 2] - d[:, 0] > 6) | (d[:, 1] - d[:, 0] > 6))
            p[cast, :3] = np.clip(np.round(self.raw[b]), 0, 255).astype(p.dtype)
        true = np.minimum(z["colour"] * 1.10, 236.0)                 # as the roofs look in clear light
        self.gain = np.clip((true @ [0.30, 0.59, 0.11]) / np.maximum(tone @ [0.30, 0.59, 0.11], 1.0), 0.74, 1.08)      # the joined pictures are brighter
        self.gain[true.sum(1) < 60] = 0.9
        for b in range(n):
            c = true[b] if self.has[b] and true[b].sum() > 60 else tone[b] if self.has[b] else np.array([158.0, 128.0, 112.0] if pitched[b] else [160.0, 158.0, 152.0])
            if c[0] > c[2]:                                          # haze makes roofs pink; tiles run from grey over brown to red
                least = max(c[1], c[2] + (0.40 if pitched[b] else 0.55) * (c[0] - c[2]))
                red = np.clip((c[0] - c[2] - 34) / 14, 0, 1)         # but a red sheet roof is red
                c = np.array([c[0], least + (c[1] - least) * red, c[2]])
            y, warm = _luma(c), float(c[0] - c[2])
            d = c - y
            if c[1] - c[0] > 3 and c[1] - c[2] > 12:
                self.kind[b] = GREEN
                self.tone[b] = np.clip(y * 0.92 + d * 1.9, 20, 200)
            elif pitched[b] and y > 186 and warm < 12:         # light sheet or membrane
                self.kind[b] = METAL
                self.tone[b] = np.clip(y * 0.96 + d * 1.2, 26, 226)
            elif pitched[b] and warm >= 13:
                self.kind[b] = CLAY
                k = min(1.0, (warm - 13) / 26.0)                    # haze took colour from the photographs: tiles are redder than they look from 3 km up
                hue = d * (1.22 + 0.30 * k) + np.array([9.0, -2.5, -8.0]) * (0.25 + 0.55 * k)
                self.tone[b] = np.clip(float(np.clip(y * 0.80 - 10, 62, 146)) + hue, 24, 224)
            elif pitched[b]:
                self.kind[b] = SLATE
                d = np.array([d[0], min(d[1], max(d[0], d[2])), d[2]])   # slate and sheet are grey, blue or brown, not green
                self.tone[b] = np.clip(float(np.clip(y * 0.80 - 14, 54, 150)) + d * 1.5, 24, 218)
            else:
                self.kind[b] = METAL if y > 192 else GRAVEL
                k = min(1.0, max(0.0, (warm - 15) / 10.0)) * min(1.0, max(0.0, (165 - y) / 15.0))            # beds of stonecrop: olive brown, a little russet
                self.tone[b] = np.clip(float(np.clip(y * 0.94, 84, 212)) + d * (1.0 + 0.045 * min(warm, 10.0) * (warm > 15) + 0.1 * (warm < 0)) + k * np.array([0.0, 3.0, -6.0]), 26, 226)

            y = _luma(self.tone[b])                                  # no roof is orange or pink like a toy
            c = self.tone[b] - y
            span = float(c.max() - c.min())
            if span > 58:
                c *= (58 + 0.35 * (span - 58)) / span
            if self.kind[b] != GREEN and c[0] > 12 and c[1] - c[2] < 0.24 * (c[0] - c[2]):
                c[2] = c[1] - 0.24 * (c[0] - c[2])
            self.tone[b] = np.clip(y + c, 20, 226)
            if self.kind[b] == GREEN:                                # planted, not painted
                g = self.tone[b][1]
                self.tone[b][0], self.tone[b][2] = max(self.tone[b][0], 0.70 * g), max(self.tone[b][2], 0.40 * g)

    def colour(self, b, e, n):
        """Clean colour of roof points, and how much of it is something lying on the roof (0..1, 2 = solar panel)."""
        out, busy = np.empty((len(b), 3), np.float32), np.zeros(len(b), np.float32)
        _roof(b.astype(np.int64), e.astype(np.float64), n.astype(np.float64), self.index, self.origin, self.data, self.raw, self.gain, self.tone, self.kind, self.things, self.first, out, busy)
        return out, busy


@nb.njit(cache=True)
def _roof(B, E, N, IDX, ORG, DATA, RAW, GAIN, TONE, KIND, THINGS, FIRST, out, busy):
    for i in range(len(B)):
        b = B[i]
        at, h, w = IDX[b]
        for c in range(3):
            out[i, c] = TONE[b, c]
        if h == 0:
            continue
        fx, fy = (E[i] - ORG[b, 0]) / 0.10 - 0.5, (ORG[b, 1] - N[i]) / 0.10 - 0.5
        x, y = int(math.floor(fx)), int(math.floor(fy))
        ax, ay = fx - x, fy - y
        xn, yn = int(fx + 0.5), int(fy + 0.5)
        beside = False
        if 0 <= xn < w and 0 <= yn < h and DATA[at + 4 * (yn * w + xn) + 3] == 128:
            T = THINGS[FIRST[b] + DATA[at + 4 * (yn * w + xn)]]
            ux, uy = T[1], T[2]
            a, q = E[i] * ux + N[i] * uy, -E[i] * uy + N[i] * ux
            if T[0] == 3.0:                                          # a planted bed or a terrace: whole squares, edges along the roof
                wa, wq = T[3] + (math.floor((a - T[3]) / T[5]) + 0.5) * T[5], T[4] + (math.floor((q - T[4]) / T[6]) + 0.5) * T[6]
                rgb = int(T[7])
                d0, d1, d2 = (rgb >> 16) - RAW[b, 0], ((rgb >> 8) & 255) - RAW[b, 1], (rgb & 255) - RAW[b, 2]
                dy = 0.30 * d0 + 0.59 * d1 + 0.11 * d2
                out[i, 0] = max(18.0, min(240.0, out[i, 0] + dy * 0.9 + 1.1 * (d0 - dy)))
                out[i, 1] = max(18.0, min(240.0, out[i, 1] + dy * 0.9 + 1.1 * (d1 - dy)))
                out[i, 2] = max(18.0, min(240.0, out[i, 2] + dy * 0.9 + 1.1 * (d2 - dy)))
                y = 0.30 * out[i, 0] + 0.59 * out[i, 1] + 0.11 * out[i, 2]
                span = out[i, 0] - out[i, 2]
                if out[i, 0] > out[i, 1] and span > 0.44 * y:         # dry stonecrop is brown, not gold
                    out[i, 0], out[i, 1], out[i, 2] = 1.17 * y, 1.00 * y, 0.72 * y
                elif out[i, 1] > out[i, 0]:                          # and grass on a roof is no neon sign
                    out[i, 0], out[i, 2] = max(out[i, 0], 0.70 * out[i, 1]), max(out[i, 2], 0.40 * out[i, 1])
                busy[i] = 1.0
                continue
            if T[0] == 4.0:                                          # a dome or a hatch: pale top in a darker frame
                a, q = abs(a - (T[3] * ux + T[4] * uy)), abs(q - (-T[3] * uy + T[4] * ux))
                if a > T[5] or q > T[6]:
                    beside = True
                elif a > T[5] - 0.12 or q > T[6] - 0.12:
                    out[i, 0], out[i, 1], out[i, 2] = 138.0, 142.0, 148.0
                else:
                    out[i, 0], out[i, 1], out[i, 2] = 206.0, 214.0, 220.0
                if not beside:
                    busy[i] = 1.0
            elif T[0] == 1.0:                                          # a field of solar panels: is most of this module there?
                a, q = (a - T[3]) / T[5], (q - T[4]) / T[6]
                ca, cq = math.floor(a) + 0.5, math.floor(q) + 0.5
                wa, wq = T[3] + ca * T[5], T[4] + cq * T[6]
                cx, cy = int((wa * ux - wq * uy - ORG[b, 0]) / 0.10), int((ORG[b, 1] - wa * uy - wq * ux) / 0.10)
                there = 0 <= cx < w and 0 <= cy < h and DATA[at + 4 * (cy * w + cx) + 3] == 128
                fa, fq = a - ca + 0.5, (q - cq + 0.5) / (1.0 - T[7])
                if not there or fq > 1.0:
                    beside = True
                elif fa < 0.05 or fq < 0.08 or fa > 0.95 or fq > 0.92:
                    out[i, 0], out[i, 1], out[i, 2] = 78.0, 94.0, 126.0
                else:
                    g = 1.0 + 0.22 * (fq - 0.5) + 0.10 * (_h(int(ca), int(cq), b, 5) - 0.5)
                    out[i, 0], out[i, 1], out[i, 2] = 36.0 * g, 50.0 * g, 86.0 * g
                if not beside:
                    busy[i] = 2.0
            elif T[0] == 5.0:                                        # a glass roof: white bars, panes, louvres at one end
                a, q = a - (T[3] * ux + T[4] * uy) + T[5], q - (-T[3] * uy + T[4] * ux) + T[6]
                la, lq = 2.0 * T[5], 2.0 * T[6]
                pa, pq = (la - 2.6) / 3.0, lq / 7.0
                if a < 0.0 or q < 0.0 or a > la or q > lq:
                    beside = True
                elif a < 2.5:
                    s = 0.90 if q % 1.48 < 0.12 else 1.0
                    out[i, 0], out[i, 1], out[i, 2] = 232.0 * s, 233.0 * s, 230.0 * s
                elif min(q, lq - q) < 0.16 or la - a < 0.16 or (a - 2.5) % pa < 0.16 or q % pq < 0.14:
                    out[i, 0], out[i, 1], out[i, 2] = 224.0, 229.0, 233.0
                else:
                    g = 0.94 + 0.12 * _h(int((a - 2.5) / pa), int(q / pq), b, 3) + 0.22 * max(0.0, 1.0 - abs((a + q) % 9.0 - 2.0) / 1.1)
                    out[i, 0], out[i, 1], out[i, 2] = 70.0 * g, 106.0 * g, 140.0 * g
                if not beside:
                    busy[i] = 1.0
            elif T[0] == 6.0:                                        # silver pipes side by side, on feet
                a, q = a - (T[3] * ux + T[4] * uy) + T[5], q - (-T[3] * uy + T[4] * ux) + T[6]
                if a < 0.0 or q < 0.0 or a > 2.0 * T[5] or q > 2.0 * T[6]:
                    beside = True
                else:
                    t = (q * T[7] / (2.0 * T[6])) % 1.0
                    s = 0.34 if t < 0.16 or t > 0.92 else 1.0 - 0.42 * abs(t - 0.40)
                    s *= 0.80 if a % 3.0 < 0.18 else 1.0
                    out[i, 0], out[i, 1], out[i, 2] = 226.0 * s, 230.0 * s, 234.0 * s
                    busy[i] = 1.0
            elif T[0] == 7.0:                                        # a white hall: low vaults with sickle-shaped roof lights between them
                a, q = a - (T[3] * ux + T[4] * uy) + T[5], (q - (-T[3] * uy + T[4] * ux)) / T[6]
                if a < 0.0 or abs(q) > 1.0 or a > 2.0 * T[5]:
                    beside = True
                else:
                    t = (a * T[7] / (2.0 * T[5])) % 1.0
                    slot = 0.30 * (1.0 - q * q)
                    if t < slot:
                        out[i, 0], out[i, 1], out[i, 2] = 46.0, 54.0, 66.0
                    else:
                        s = 1.0 - 0.13 * t - (0.05 if ((q + 1.0) * T[6]) % 0.9 < 0.12 else 0.0) - (0.08 if t < slot + 0.05 else 0.0)
                        out[i, 0], out[i, 1], out[i, 2] = 236.0 * s, 238.0 * s, 240.0 * s
                    busy[i] = 1.0
            else:                                                    # a roof window: frame, dark glass, a gleam of sky at the top
                a, q = abs(a - (T[3] * ux + T[4] * uy)), q - (-T[3] * uy + T[4] * ux)
                if a > T[5] or abs(q) > T[6]:
                    beside = True
                elif a > T[5] - 0.11 or abs(q) > T[6] - 0.10:
                    out[i, 0], out[i, 1], out[i, 2] = 196.0, 196.0, 192.0
                elif q + 0.35 * a < -0.15 * T[6]:
                    out[i, 0], out[i, 1], out[i, 2] = 122.0, 152.0, 178.0
                else:
                    out[i, 0], out[i, 1], out[i, 2] = 62.0, 84.0, 108.0
                if not beside:
                    busy[i] = 1.0
            if not beside:
                continue
        s0, s1, s2, sw = 0.0, 0.0, 0.0, 0.0
        for yy in (y, y + 1):
            for xx in (x, x + 1):
                if yy < 0 or xx < 0 or yy >= h or xx >= w:
                    continue
                p = at + 4 * (yy * w + xx)
                if DATA[p + 3] != 255:
                    continue
                q = (ax if xx > x else 1 - ax) * (ay if yy > y else 1 - ay)
                s0 += q * DATA[p]
                s1 += q * DATA[p + 1]
                s2 += q * DATA[p + 2]
                sw += q
        if beside:                                                   # the covering around the thing
            for ring in range(1, 9):
                for dx, dy_ in ((ring, 0), (-ring, 0), (0, ring), (0, -ring), (ring, ring), (-ring, -ring), (ring, -ring), (-ring, ring)):
                    xx, yy = xn + dx, yn + dy_
                    if sw <= 0 and 0 <= xx < w and 0 <= yy < h:
                        p = at + 4 * (yy * w + xx)
                        if DATA[p + 3] == 255:
                            s0, s1, s2, sw = float(DATA[p]), float(DATA[p + 1]), float(DATA[p + 2]), 1.0
        if sw < 0.2:
            continue
        s0, s1, s2 = s0 / sw, s1 / sw, s2 / sw
        d0, d1, d2 = s0 - RAW[b, 0], s1 - RAW[b, 1], s2 - RAW[b, 2]
        dy = 0.30 * d0 + 0.59 * d1 + 0.11 * d2
        m = max(abs(dy), 0.8 * abs((d0 - d2)))
        k = max(0.0, min(1.0, (m - 7.0) / 6.0))                      # crisp edges
        if k <= 0:
            continue
        o0, o1, o2 = out[i, 0], out[i, 1], out[i, 2]
        s0, s1, s2 = s0 * GAIN[b], s1 * GAIN[b], s2 * GAIN[b]
        ys = 0.30 * s0 + 0.59 * s1 + 0.11 * s2
        other = max(0.0, min(1.0, (max(abs(dy), 0.8 * abs(d0 - d2) - 8.0) - 14.0) / 12.0))                # a covering of its own, not a shade of the main one
        t0, t1, t2 = ys * 0.92 + 1.15 * (s0 - ys), ys * 0.92 + 1.15 * (s1 - ys), ys * 0.92 + 1.15 * (s2 - ys)
        dy = 15.0 * round(dy / 15.0)                                  # few tones, as drawn
        f = 0.9 if dy > 0 else 0.86
        gc = 0.8 if dy > 20 else 1.35
        out[i, 0] = max(18.0, min(240.0, out[i, 0] + k * (dy * f + gc * (d0 - dy))))
        out[i, 1] = max(18.0, min(240.0, out[i, 1] + k * (dy * f + gc * (d1 - dy))))
        out[i, 2] = max(18.0, min(240.0, out[i, 2] + k * (dy * f + gc * (d2 - dy))))
        out[i, 0] += other * (o0 + k * (t0 - o0) - out[i, 0])
        out[i, 1] += other * (o1 + k * (t1 - o1) - out[i, 1])
        out[i, 2] += other * (o2 + k * (t2 - o2) - out[i, 2])
        if out[i, 1] > out[i, 0] + 3.0 and out[i, 2] < 0.6 * out[i, 1]:                  # planted, not painted
            out[i, 0], out[i, 2] = max(out[i, 0], 0.70 * out[i, 1]), max(out[i, 2], 0.40 * out[i, 1])
        elif 2 <= KIND[b] <= 3 and out[i, 0] > out[i, 1]:
            y0 = 0.30 * out[i, 0] + 0.59 * out[i, 1] + 0.11 * out[i, 2]
            if out[i, 0] - out[i, 2] > 0.44 * y0:
                out[i, 0], out[i, 1], out[i, 2] = 1.17 * y0, y0, 0.72 * y0
