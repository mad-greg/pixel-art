"""Small things in the picture as solid shapes: parked cars, benches, fences, posts, lamps, parasols, gravestones.

Everything is built from flat faces and round bars in metres and lands in the same buffers as the houses, so the common
light falls on it. The faces are also kept as triangles and take part in the shadow map of `sunlight.py`.
"""

from __future__ import annotations

import math

import numpy as np
from numba import njit


@njit(cache=True)
def _poly(x, y, d, rgb, n, mat, oid, Z, RGB, MAT, OBJ, NRM, SHD):
    """Fills a flat convex face; depth runs evenly over it."""
    H, W = Z.shape
    k = len(x)
    area = 0.0
    for i in range(k):
        j = (i + 1) % k
        area += x[i] * y[j] - x[j] * y[i]
    if abs(area) < 1e-6:
        return
    s = 1.0 if area > 0 else -1.0
    # the plane through the face
    best = 0.0; ia = 1; ib = 2
    for i in range(1, k - 1):
        for j in range(i + 1, k):
            c = abs((x[i] - x[0]) * (y[j] - y[0]) - (x[j] - x[0]) * (y[i] - y[0]))
            if c > best:
                best = c; ia = i; ib = j
    det = (x[ia] - x[0]) * (y[ib] - y[0]) - (x[ib] - x[0]) * (y[ia] - y[0])
    gx = ((d[ia] - d[0]) * (y[ib] - y[0]) - (d[ib] - d[0]) * (y[ia] - y[0])) / det
    gy = ((x[ia] - x[0]) * (d[ib] - d[0]) - (x[ib] - x[0]) * (d[ia] - d[0])) / det
    for yy in range(max(0, int(math.ceil(y.min()))), min(H - 1, int(math.floor(y.max()))) + 1):
        lo = -1e18; hi = 1e18
        for i in range(k):
            j = (i + 1) % k
            ex = (x[j] - x[i]) * s; ey = (y[j] - y[i]) * s
            # inside: ex * (yy - y[i]) - ey * (xx - x[i]) >= 0
            c = ex * (yy - y[i]) + ey * x[i]
            if ey > 1e-12:
                hi = min(hi, c / ey)
            elif ey < -1e-12:
                lo = max(lo, c / ey)
            elif c < -1e-9:
                lo = 1e18
        for xx in range(max(0, int(math.ceil(lo - 1e-6))), min(W - 1, int(math.floor(hi + 1e-6))) + 1):
            v = d[0] + gx * (xx - x[0]) + gy * (yy - y[0])
            if v < Z[yy, xx]:
                Z[yy, xx] = v
                for c in range(3):
                    RGB[yy, xx, c] = rgb[c]; NRM[yy, xx, c] = n[c]
                MAT[yy, xx] = mat; OBJ[yy, xx] = oid; SHD[yy, xx] = False


@njit(cache=True)
def _bar(x0, y0, d0, x1, y1, d1, r, side, front, rgb, mat, oid, Z, RGB, MAT, OBJ, NRM, SHD):
    """Round bar with round ends, `r` in pixels; light runs around it."""
    H, W = Z.shape
    dx = x1 - x0; dy = y1 - y0
    L2 = dx * dx + dy * dy
    L = math.sqrt(L2)
    for yy in range(max(0, int(min(y0, y1) - r)), min(H - 1, int(max(y0, y1) + r) + 1) + 1):
        for xx in range(max(0, int(min(x0, x1) - r)), min(W - 1, int(max(x0, x1) + r) + 1) + 1):
            t = 0.0 if L2 < 1e-9 else ((xx - x0) * dx + (yy - y0) * dy) / L2
            t = 0.0 if t < 0 else (1.0 if t > 1 else t)
            qx = xx - x0 - t * dx; qy = yy - y0 - t * dy
            if qx * qx + qy * qy > r * r:
                continue
            v = d0 + t * (d1 - d0)
            if v < Z[yy, xx]:
                a = 0.0 if L < 1e-6 else (qx * -dy + qy * dx) / (L * r)
                a = max(-1.0, min(1.0, a)); b = math.sqrt(1.0 - a * a)
                Z[yy, xx] = v
                for c in range(3):
                    RGB[yy, xx, c] = rgb[c]; NRM[yy, xx, c] = side[c] * a + front[c] * b
                MAT[yy, xx] = mat; OBJ[yy, xx] = oid; SHD[yy, xx] = False


@njit(cache=True)
def wire(x, y, d, rgb, Z, RGB):
    """Wire netting: a thin veil over what stands behind it."""
    H, W = Z.shape
    det = (x[1] - x[0]) * (y[3] - y[0]) - (x[3] - x[0]) * (y[1] - y[0])
    if abs(det) < 1e-6:
        return
    for yy in range(max(0, int(y.min())), min(H - 1, int(y.max()) + 1) + 1):
        for xx in range(max(0, int(x.min())), min(W - 1, int(x.max()) + 1) + 1):
            u = ((xx - x[0]) * (y[3] - y[0]) - (yy - y[0]) * (x[3] - x[0])) / det
            v = ((yy - y[0]) * (x[1] - x[0]) - (xx - x[0]) * (y[1] - y[0])) / det
            if u < 0 or u > 1 or v < 0 or v > 1 or d[0] + u * (d[1] - d[0]) + v * (d[3] - d[0]) >= Z[yy, xx]:
                continue
            for c in range(3):
                RGB[yy, xx, c] += (rgb[c] - RGB[yy, xx, c]) * 0.34


def plan(l0, l1, w, r, n=3):
    """Rectangle with rounded corners from above: front right, front left, rear left, rear right."""
    out = []
    for l, y, a0 in ((l1 - r, w - r, 90), (l1 - r, r - w, 0), (l0 + r, r - w, -90), (l0 + r, w - r, -180)):
        for i in range(n + 1):
            a = math.radians(a0 - i / n * 90)
            out.append((l + math.cos(a) * r, y + math.sin(a) * r))
    return out


def level(line, z):
    return [(l, w, z(l) if callable(z) else z) for l, w in line]


def _side(j, n=3):
    k = j // (n + 1)
    return ("fr", "fl", "rl", "rr")[k] if j % (n + 1) < n else ("front", "left", "rear", "right")[k]


def part(q, u0, u1, v0, v1):
    q = np.asarray(q, float)
    at = lambda u, v: (q[0] * (1 - u) + q[1] * u) * (1 - v) + (q[3] * (1 - u) + q[2] * u) * v
    return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]


class Solids:
    """Draws into the buffers of one picture and remembers what casts a shadow."""

    def __init__(self, camera, shift, bufs, mat, inside=None, night=False):
        self.cam, self.sx, self.sy = camera, shift[0], shift[1]
        self.b, self.mat, self.night = bufs, mat, night              # zbuf, rgb, mat, obj, norm, shadow
        self.H, self.W = bufs[0].shape
        self.inside = inside                                         # is this spot part of the diorama?
        self.winter = False                                          # parasols, towels and loungers are packed away
        er, ed, sp, cp = camera.basis
        self.toward = np.array([-ed[0] * cp, -ed[1] * cp, sp])       # direction to the camera
        self.casters: list[np.ndarray] = []

    def seen(self, e, n, z, reach=8.0) -> bool:
        x, y, _ = self.cam.project(e, n, z)
        m = reach / self.cam.mpp
        return -m < x + self.sx < self.W + m and -m < y + self.sy < self.H + m and (self.inside is None or self.inside(e, n))

    def face(self, pts, rgb, n, oid, mat=None, bias=0.0, cast=True):
        p = np.asarray(pts, np.float64)
        n = np.asarray(n, np.float64)
        n = n / max(np.linalg.norm(n), 1e-9)
        if cast:
            for i in range(1, len(p) - 1):
                self.casters.append(p[[0, i, i + 1]])
        if n @ self.toward <= 1e-3:
            return
        x, y, d = self.cam.project(p[:, 0], p[:, 1], p[:, 2])
        _poly(x + self.sx, y + self.sy, d - bias, np.asarray(rgb, np.float64), n, self.mat if mat is None else mat, oid, *self.b)

    def bar(self, a, b, width, rgb, oid, mat=None, cast=True):
        a, b = np.asarray(a, np.float64), np.asarray(b, np.float64)
        x, y, d = self.cam.project(np.array([a[0], b[0]]), np.array([a[1], b[1]]), np.array([a[2], b[2]]))
        r = max(width / 2 / self.cam.mpp, 0.75)
        if max(x) + self.sx < -r or min(x) + self.sx > self.W + r or max(y) + self.sy < -r or min(y) + self.sy > self.H + r:
            if min(abs(max(x) + self.sx), abs(min(x) + self.sx - self.W), abs(max(y) + self.sy), abs(min(y) + self.sy - self.H)) > 120:
                return
        along = b - a
        ln = np.linalg.norm(along)
        along = along / ln if ln > 1e-6 else np.array([0.0, 0.0, 1.0])
        side = np.cross(along, self.toward)
        side = side / max(np.linalg.norm(side), 1e-6)
        front = np.cross(side, along)
        if front @ self.toward < 0:
            front = -front
        er = self.cam.basis[0]                                       # side points where the bar's left-hand normal points on the screen
        sx, sy, _ = self.cam.project(np.array([a[0], a[0] + side[0]]), np.array([a[1], a[1] + side[1]]), np.array([a[2], a[2] + side[2]]))
        if (sx[1] - sx[0]) * -(y[1] - y[0]) + (sy[1] - sy[0]) * (x[1] - x[0]) < 0:
            side = -side
        if cast and ln > 0.3:
            w = np.array([er[0], er[1], 0.0]) * width / 2 if abs(along[2]) > 0.7 else np.array([-along[1], along[0], 0.0]) * width / 2
            v = np.array([-w[1], w[0], 0.0]) if abs(along[2]) > 0.7 else np.array([0.0, 0.0, width / 2])
            for q in (w, v):
                self.casters.append(np.array([a - q, a + q, b + q]))
                self.casters.append(np.array([a - q, b + q, b - q]))
        _bar(x[0] + self.sx, y[0] + self.sy, d[0] - 0.03, x[1] + self.sx, y[1] + self.sy, d[1] - 0.03, r, side, front,
             np.asarray(rgb, np.float64), self.mat if mat is None else mat, oid, *self.b)

    def box(self, c, u, half_l, half_w, z0, z1, rgb, oid, top=None, mat=None):
        """Block around `c`; `u` is the direction of its length."""
        u = np.asarray(u, float); v = np.array([-u[1], u[0]])
        q = [np.array([c[0], c[1]]) + a * half_l * u + b * half_w * v for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for i, n in enumerate((-v, u, v, -u)):
            a, b = q[i], q[(i + 1) % 4]
            self.face([(*a, z0), (*b, z0), (*b, z1), (*a, z1)], rgb, (n[0], n[1], 0.0), oid, mat)
        self.face([(*p, z1) for p in q], rgb if top is None else top, (0, 0, 1), oid, mat)

    def wall(self, e0, n0, e1, n1, z0, z1, h, thick, rgb, oid, top=None, mat=None):
        """Wall along a line whose foot runs from z0 to z1."""
        d = np.array([e1 - e0, n1 - n0]); ln = np.hypot(*d)
        if ln < 1e-3:
            return
        d /= ln; v = np.array([-d[1], d[0]]) * thick / 2
        a, b = np.array([e0, n0]), np.array([e1, n1])
        for s in (1, -1):
            self.face([(*(a + s * v), z0 - 0.3), (*(b + s * v), z1 - 0.3), (*(b + s * v), z1 + h), (*(a + s * v), z0 + h)], rgb, (*(s * v), 0), oid, mat)
        for p, z, s in ((a, z0, -1), (b, z1, 1)):
            self.face([(*(p - v), z - 0.3), (*(p + v), z - 0.3), (*(p + v), z + h), (*(p - v), z + h)], rgb, (*(s * d), 0), oid, mat)
        self.face([(*(a - v), z0 + h), (*(b - v), z1 + h), (*(b + v), z1 + h), (*(a + v), z0 + h)], rgb if top is None else top, (0, 0, 1), oid, mat)

    # --- things ---------------------------------------------------------------------------------------------------------

    def on(self, e, n, z, ang):
        """Local frame: along, to the left, up."""
        c, s = math.cos(ang), math.sin(ang)
        self._to = lambda p: (e + c * p[0] - s * p[1], n + s * p[0] + c * p[1], z + p[2])
        self._dir = lambda q: (c * q[0] - s * q[1], s * q[0] + c * q[1], q[2])
        return self

    def loc(self, pts, rgb, n, oid, mat=None, bias=0.0, cast=True):
        self.face([self._to(p) for p in pts], rgb, self._dir(n), oid, mat, bias, cast)

    def loft(self, rings, paint, lid, oid):
        for i in range(len(rings) - 1):
            low, high = np.array(rings[i]), np.array(rings[i + 1])
            c = (low.mean(0) + high.mean(0)) / 2
            for j in range(len(low)):
                m = (j + 1) % len(low)
                q = [low[j], low[m], high[m], high[j]]
                n = np.cross(q[2] - q[0], q[3] - q[1])
                if np.linalg.norm(n) < 1e-7:
                    continue
                if n @ ((q[0] + q[1] + q[2] + q[3]) / 4 - c) < 0:
                    n = -n
                self.loc(q, paint(i, _side(j)), n, oid)
        self.loc(rings[-1], lid, (0, 0, 1), oid)

    def car(self, e, n, z, ang, shape, rgb, oid):
        """The same car as in the moving traffic (docs/js/render/wheels.js), standing."""
        rgb = np.asarray(rgb, float)
        L, W, H, foot, roof, split = CARS[shape]
        h, w, lift = L / 2, W / 2, 0.12 if shape == "suv" else 0.0
        top = lambda l: 0.90 + lift - max(0.0, l - foot[1]) * 0.10 - max(0.0, foot[0] - l) * 0.05
        self.on(e, n, z, ang)
        rings = [level(plan(-h + 0.14, h - 0.16, w - 0.12, 0.34), 0.20 + lift), level(plan(-h + 0.03, h - 0.03, w - 0.03, 0.40), 0.40 + lift),
                 level(plan(-h, h, w, 0.42), 0.58 + lift), level(plan(-h + 0.02, h - 0.05, w, 0.44), 0.73 + lift * 0.8), level(plan(-h + 0.10, h - 0.24, w - 0.07, 0.46), top)]

        def paint(i, side):
            if i == 0:
                return rgb * 0.62 if side in ("left", "right") else DARK
            if i == 1 and side == "front":
                return DARK
            if i == 2 and side in ("fr", "fl"):
                return LAMP
            if i == 2 and side in ("rr", "rl"):
                return TAIL
            return rgb

        self.loft(rings, paint, rgb, oid)
        for s in (-1, 1):                                            # wheels: dark tyre, bright rim, arch
            for l in (L * 0.295, -L * 0.285):
                for r, off, c in ((0.40, 0.012, DARK * 0.7), (0.33, 0.02, DARK), (0.19, 0.03, RIM)):
                    ring = [(l + math.cos(a) * r, s * (w + off), max(0.02, 0.33 + lift * 0.3 + math.sin(a) * r)) for a in np.linspace(0, 2 * math.pi, 14, endpoint=False)]
                    self.loc(ring, c, (0, s, 0.05), oid, bias=0.02 + off, cast=False)
        a = {"fr": (foot[1], w - 0.10, 0.88 + lift), "fl": (foot[1], 0.10 - w, 0.88 + lift), "rl": (foot[0], 0.10 - w, 0.88 + lift), "rr": (foot[0], w - 0.10, 0.88 + lift)}
        b = {"fr": (roof[1], w - 0.26, H), "fl": (roof[1], 0.26 - w, H), "rl": (roof[0], 0.26 - w, H), "rr": (roof[0], w - 0.26, H)}
        sides = {"front": (["fl", "fr"], (H - 0.88, 0, foot[1] - roof[1])), "rear": (["rl", "rr"], (0.88 - H, 0, roof[0] - foot[0])),
                 "left": (["rl", "fl"], (0, -1, 0.26)), "right": (["rr", "fr"], (0, 1, 0.26))}
        for name, ((p, q), nrm) in sides.items():
            f = [a[p], a[q], b[q], b[p]]
            self.loc(f, rgb, nrm, oid)
            panes = [(0.05, 0.95, 0.08, 0.93)] if name == "front" else [(0.08, 0.92, 0.22, 0.90)] if name == "rear" else [(0.07, split - 0.02, 0.14, 0.88), (split + 0.03, 0.93, 0.14, 0.88)]
            for u in panes:
                self.loc(part(f, *u), PANE, nrm, oid, bias=0.03, cast=False)
        self.loc([b["rl"], b["fl"], b["fr"], b["rr"]], rgb, (0, 0, 1), oid)

    def bench(self, e, n, z, ang, oid, wood=(158, 112, 70)):
        """Bench of three slats and a back; `ang` is the direction one looks when sitting."""
        self.on(e, n, z, ang)
        for y in (-0.72, 0.72):
            for x0, x1, h0, h1 in ((-0.24, -0.18, 0.0, 0.84), (0.18, 0.24, 0.0, 0.43), (-0.24, 0.24, 0.37, 0.43)):
                self._block(x0, x1, y - 0.04, y + 0.04, h0, h1, (62, 66, 72), oid)
        for x0, x1 in ((-0.22, -0.09), (-0.06, 0.07), (0.10, 0.23)):
            self._block(x0, x1, -0.95, 0.95, 0.43, 0.48, wood, oid)
        for h0, h1 in ((0.58, 0.69), (0.74, 0.86)):
            self._block(-0.27, -0.23, -0.95, 0.95, h0, h1, wood, oid)

    def _block(self, x0, x1, y0, y1, z0, z1, rgb, oid, top=None, mat=None):
        q = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        for i, nn in enumerate(((0, -1, 0), (1, 0, 0), (0, 1, 0), (-1, 0, 0))):
            a, b = q[i], q[(i + 1) % 4]
            self.loc([(*a, z0), (*b, z0), (*b, z1), (*a, z1)], rgb, nn, oid, mat)
        self.loc([(*p, z1) for p in q], rgb if top is None else top, (0, 0, 1), oid, mat)

    def lounger(self, e, n, z, ang, oid):
        if self.winter:
            return
        self.on(e, n, z, ang)
        self._block(-0.55, 0.95, -0.32, 0.32, 0.22, 0.30, (186, 142, 92), oid)
        self.loc([(-0.55, -0.32, 0.30), (-0.55, 0.32, 0.30), (-1.0, 0.32, 0.68), (-1.0, -0.32, 0.68)], (240, 240, 234), (0.62, 0, 0.78), oid)
        self.loc([(-0.55, -0.26, 0.31), (0.92, -0.26, 0.31), (0.92, 0.26, 0.31), (-0.55, 0.26, 0.31)], (240, 240, 234), (0, 0, 1), oid, bias=0.02)

    def parasol(self, e, n, z, r, a, b, oid, h=2.05, sides=8, turn=0.0):
        """Parasol of eight panels in two colours."""
        if self.winter:
            return
        self.on(e, n, z, turn)
        self.bar((e, n, z), (e, n, z + h + 0.25), 0.07, (226, 224, 216), oid)
        ring = [(math.cos(2 * math.pi * i / sides) * r, math.sin(2 * math.pi * i / sides) * r, h - 0.18) for i in range(sides + 1)]
        for i in range(sides):
            m = 2 * math.pi * (i + 0.5) / sides
            self.loc([ring[i], ring[i + 1], (0, 0, h + 0.28)], a if i % 2 else b, (math.cos(m) * 0.42, math.sin(m) * 0.42, r), oid)

    def towel(self, e, n, z, ang, rgb, oid):
        if self.winter:
            return
        self.on(e, n, z + 0.06, ang)
        for i in range(5):
            self.loc([(-0.95 + 0.38 * i, -0.42, 0), (-0.57 + 0.38 * i, -0.42, 0), (-0.57 + 0.38 * i, 0.42, 0), (-0.95 + 0.38 * i, 0.42, 0)], rgb if i % 2 == 0 else (242, 240, 232), (0, 0, 1), oid, cast=False)

    def table(self, e, n, z, rgb, oid, r=0.42):
        """Small round table with two chairs."""
        ring = [(e + math.cos(a) * r, n + math.sin(a) * r, z + 0.74) for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)]
        self.bar((e, n, z), (e, n, z + 0.72), 0.07, (90, 94, 100), oid)
        self.face(ring, rgb, (0, 0, 1), oid)
        for s in (-1, 1):
            self.on(e + s * 0.75, n + s * 0.2, z, 0.0 if s < 0 else math.pi)
            self._block(-0.2, 0.2, -0.2, 0.2, 0.40, 0.45, rgb, oid)
            self._block(-0.22, -0.18, -0.2, 0.2, 0.45, 0.86, rgb, oid)

    def bale(self, e, n, z, ang, oid):
        """Round bale lying on its side."""
        self.on(e, n, z, ang)
        r, w = 0.66, 0.58
        k = 16
        p = [(math.cos(2 * math.pi * i / k) * r, r + math.sin(2 * math.pi * i / k) * r - 0.03) for i in range(k)]
        for i in range(k):
            a, b = p[i], p[(i + 1) % k]
            m = 2 * math.pi * (i + 0.5) / k
            self.loc([(a[0], -w, a[1]), (b[0], -w, b[1]), (b[0], w, b[1]), (a[0], w, a[1])], (222, 190, 108) if i % 4 else (204, 170, 92), (math.cos(m), 0, math.sin(m)), oid)
        for s in (-1, 1):
            for q, c in ((1.0, (206, 172, 92)), (0.62, (224, 194, 116)), (0.26, (194, 158, 82))):
                self.loc([(x * q, s * w, r + (zz - r) * q) for x, zz in p], c, (0, s, 0), oid, bias=0.03 * (1.1 - q))

    def cow(self, e, n, z, ang, brown, oid, grazing=True):
        self.on(e, n, z, ang)
        coat = (150, 112, 82) if brown else (238, 236, 230)
        patch = (128, 94, 68) if brown else (46, 44, 48)
        leg = (120, 90, 68) if brown else (222, 220, 214)
        for x in (-0.62, 0.58):
            for y in (-0.2, 0.2):
                self._block(x - 0.07, x + 0.07, y - 0.06, y + 0.06, 0.0, 0.7, leg, oid)
        rings = [level(plan(-0.80, 0.78, 0.24, 0.16), 0.58), level(plan(-0.88, 0.84, 0.33, 0.22), 0.86), level(plan(-0.88, 0.84, 0.31, 0.22), 1.16), level(plan(-0.80, 0.76, 0.18, 0.14), 1.36)]
        self.loft(rings, lambda i, s: patch if (s in ("fr", "fl") or (i == 1 and s in ("rr", "rl"))) else coat, coat, oid)
        if not brown:
            self.loc([(-0.35, -0.16, 1.365), (0.2, -0.16, 1.365), (0.2, 0.12, 1.365), (-0.35, 0.12, 1.365)], patch, (0, 0, 1), oid, bias=0.02)
        h0 = 0.18 if grazing else 1.02
        neck = [self._to(p) for p in ((0.78, 0, 1.08), (1.14, 0, h0 + 0.38), (1.30, 0, h0 + 0.05))]
        self.bar(neck[0], neck[1], 0.34, coat, oid)
        self.bar(neck[1], neck[2], 0.26, patch, oid)
        self.bar(self._to((-0.88, 0, 1.2)), self._to((-0.96, 0, 0.6)), 0.06, patch, oid)

    def grave(self, e, n, z, ang, seed, oid):
        """Upright stone behind a small planted bed; `ang` is the direction the stone faces."""
        self.on(e, n, z, ang)
        stone = STONES[seed % len(STONES)]
        w, h = 0.30 + 0.05 * (seed // 7 % 4), 0.72 + 0.09 * (seed // 29 % 5)
        self._block(0.10, 1.55, -w - 0.08, w + 0.08, 0.0, 0.12, (174, 170, 160), oid)
        self.loc([(0.18, -w, 0.13), (1.47, -w, 0.13), (1.47, w, 0.13), (0.18, w, 0.13)], (62, 108, 54), (0, 0, 1), oid, bias=0.02)
        bloom = FLOWERS[seed // 5 % len(FLOWERS)]
        for i in range(1 + seed % 3):
            x, y = 0.45 + 0.38 * i, (0.5 - (seed >> i & 3) / 3) * w
            self.loc([(x - 0.13, y - 0.13, 0.18), (x + 0.13, y - 0.13, 0.18), (x + 0.13, y + 0.13, 0.18), (x - 0.13, y + 0.13, 0.18)], bloom, (0, 0, 1), oid, bias=0.04)
        if seed % 9 == 4:                                            # a cross
            self._block(-0.07, 0.07, -0.08, 0.08, 0.0, 1.25, stone, oid)
            self._block(-0.07, 0.07, -0.34, 0.34, 0.80, 0.95, stone, oid)
            return
        top = [(-w, h - 0.10), (-w * 0.55, h), (w * 0.55, h), (w, h - 0.10)]
        for x, s in ((0.09, 1), (-0.09, -1)):
            self.loc([(x, -w, 0), (x, w, 0)] + [(x, y, zz) for y, zz in reversed(top)], stone, (s, 0, 0), oid)
        line = [(-w, 0)] + top + [(w, 0)]
        for (ya, za), (yb, zb) in zip(line, line[1:]):
            self.loc([(-0.09, ya, za), (0.09, ya, za), (0.09, yb, zb), (-0.09, yb, zb)], np.minimum(np.array(stone) * 1.12, 240), (0, za - zb, yb - ya), oid)


DARK, LAMP, TAIL, RIM = np.array([44.0, 47.0, 56.0]), np.array([246.0, 244.0, 232.0]), np.array([176.0, 34.0, 34.0]), np.array([176.0, 180.0, 186.0])
PANE = np.array([46.0, 60.0, 80.0])
CARS = {"hatch": (4.05, 1.78, 1.50, (-1.90, 0.98), (-1.48, 0.08), 0.48), "sedan": (4.70, 1.84, 1.44, (-1.72, 1.06), (-0.98, 0.14), 0.50),
        "estate": (4.75, 1.84, 1.48, (-2.24, 1.06), (-1.92, 0.12), 0.42), "suv": (4.50, 1.90, 1.68, (-2.12, 1.00), (-1.86, 0.10), 0.45)}
SHAPES = ("hatch", "estate", "suv", "sedan", "hatch", "suv", "estate")
PAINT = ((232, 234, 236), (62, 68, 78), (150, 156, 164), (36, 40, 48), (198, 203, 209), (44, 72, 116), (164, 40, 38), (96, 118, 140), (222, 220, 212), (118, 122, 122), (108, 34, 42), (74, 92, 82))
STONES = ((172, 168, 158), (118, 116, 118), (196, 190, 178), (84, 84, 90), (152, 140, 128), (184, 182, 178), (134, 120, 112))
FLOWERS = ((206, 62, 70), (236, 206, 92), (222, 226, 232), (170, 104, 176), (226, 128, 158), (232, 138, 66))


def parked_cars(scene):
    """Cars in the painted bays of the surveyed car parks: (e, n, angle, shape, colour)."""
    sdf, lot, tab = scene.parking_sdf_05m, scene.parking_lot, scene.parking_table
    from .config import E_MIN, N_MAX

    out = []
    gh, gw = lot.shape
    for k in range(1, len(tab)):
        c, s, ce, cn, long, width = tab[k]
        lengthwise = width < 3.6 and long > 5.0
        pitch = long / max(round(long / (5.6 if lengthwise else 2.5)), 1)
        module = width / max(round(width / 16.0), 1) if width > 21.0 else max(width, 1.0)
        rows = []                                                    # (across, heading)
        if lengthwise:
            rows = [(width / 2, 0.0)]
        else:
            for m in range(int(round(width / module))):
                if module < 13.5:
                    rows.append((m * module + min(5.2, module) / 2, -90.0))
                else:
                    rows += [(m * module + 2.5, -90.0), (m * module + module - 2.5, 90.0)]
        for j, (kv, head) in enumerate(rows):
            for i in range(int(round(long / pitch))):
                h = (k * 73856093 ^ i * 19349663 ^ j * 83492791) & 0x7FFFFFFF
                h = (h ^ h >> 13) * 1274126177 & 0x7FFFFFFF
                if h % 100 >= 46:
                    continue
                ku = (i + 0.5) * pitch - long / 2
                v = kv - width / 2 + ((h >> 8) % 7 - 3) * 0.05
                e, n = ce + ku * c - v * s, cn + ku * s + v * c
                flip = 180.0 if (h >> 12) % 4 == 0 else 0.0
                a = math.atan2(s, c) + math.radians(head + flip + ((h >> 16) % 5 - 2) * 0.6)
                ok = True
                for l, w in ((0, 0), (2.3, 0.95), (2.3, -0.95), (-2.3, 0.95), (-2.3, -0.95), (0, 0.95), (0, -0.95)):
                    r, q = int((N_MAX - n - l * math.sin(a) - w * math.cos(a)) * 2), int((e + l * math.cos(a) - w * math.sin(a) - E_MIN) * 2)
                    if not (0 <= r < gh and 0 <= q < gw) or sdf[r, q] > -0.05 or lot[r, q] != k or scene.bldg_roof_mask[r, q] or scene.hedge_mask[r, q]:
                        ok = False
                        break
                if ok:
                    out.append((e, n, a, SHAPES[(h >> 4) % len(SHAPES)], PAINT[(h >> 20) % len(PAINT)]))
    return out


# fields with graves, from the aerial photograph: west, east, south, north, distance of the rows, distance in the row, rows across?
GRAVES = (
    (2683421.5, 2683437.5, 1241205.0, 1241222.0, 2.7, 1.45, False), (2683406.5, 2683421.0, 1241186.0, 1241199.0, 3.4, 1.7, False),
    (2683423.0, 2683436.0, 1241181.0, 1241200.0, 2.9, 1.4, False), (2683409.0, 2683421.5, 1241162.5, 1241175.0, 2.7, 1.5, True),
    (2683405.0, 2683420.5, 1241147.5, 1241161.0, 2.7, 1.5, True), (2683394.5, 2683401.0, 1241165.0, 1241188.0, 2.9, 1.7, True),
    (2683453.0, 2683467.5, 1241153.5, 1241175.0, 2.3, 1.25, True), (2683438.5, 2683452.5, 1241247.0, 1241261.0, 2.4, 1.25, True),
    (2683426.0, 2683437.0, 1241223.0, 1241243.0, 2.8, 1.5, True),
)


def graves(scene):
    """Graves in the rows of the churchyard: (e, n, angle, seed)."""
    t = math.radians(8.0)
    c, s = math.cos(t), math.sin(t)
    te, tn = np.asarray(scene.tree_e), np.asarray(scene.tree_n)
    near = (te > 2683380) & (te < 2683480) & (tn > 1241130) & (tn < 1241280)
    te, tn = te[near], tn[near]
    out = []
    for k, (e0, e1, n0, n1, gap, step, across) in enumerate(GRAVES):
        a, b = (e1 - e0) / 2, (n1 - n0) / 2
        long, wide = (b, a) if across else (a, b)
        for i in range(int(2 * wide / gap)):
            for j in range(int(2 * long / step)):
                h = (k * 73856093 ^ i * 19349663 ^ j * 83492791) & 0x7FFFFFFF
                h = (h ^ h >> 11) * 1103515245 & 0x7FFFFFFF
                if (h >> 9) % 100 < 12:
                    continue
                r, q = -wide + (i + 0.35) * gap, -long + (j + 0.5) * step
                u, v = (r, q) if across else (q, -r)
                e, n = (e0 + e1) / 2 + u * c - v * s, (n0 + n1) / 2 + u * s + v * c
                ang = t if across else t - math.pi / 2
                foot = [(e + l * math.cos(ang) - w * math.sin(ang), n + l * math.sin(ang) + w * math.cos(ang)) for l, w in ((0, 0), (-0.2, 0.4), (-0.2, -0.4), (1.7, 0.4), (1.7, -0.4))]
                if all(_free(scene, *f) for f in foot) and (len(te) == 0 or np.hypot(te - e, tn - n).min() > 1.2):
                    out.append((e, n, ang, h >> 5))
    return out


def _free(scene, e, n) -> bool:
    """Lawn without a path, wall, hedge or house."""
    from .config import E_MIN, N_MAX

    r, q = int((N_MAX - n) * 2), int((e - E_MIN) * 2)
    r4, q4 = int((N_MAX - n) * 4), int((e - E_MIN) * 4)
    return bool(scene.streets.path_sdf[r4, q4] > 150 and scene.streets.carr[r4, q4] > 300 and scene.yard_pave_sdf_05m[r, q] > 0.1
                and not scene.bldg_roof_mask[r, q] and not scene.hedge_mask[r, q] and scene.wall_at(e, n) < 0.05)
