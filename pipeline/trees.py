"""Trees as small 3-D sculptures: crowns are bunches of leafy spheres, spruces are tiered cones, winter trees are real
branch skeletons. The same shapes are handed to the sun-shadow map, so every shadow fits its tree.
"""

from __future__ import annotations

import math

import numpy as np
from numba import njit

from .smooth_ground import _hash

# 0 oak/beech, 1 spruce/fir, 2 birch, 3 willow, 4 poplar/cypress, 5 orchard, 6 copper beech, 7 linden/maple
RAMPS = np.array([
    [[30, 54, 36], [42, 74, 40], [60, 98, 44], [84, 124, 52], [112, 150, 62], [142, 174, 80]],
    [[18, 40, 38], [26, 56, 44], [38, 74, 52], [54, 94, 60], [74, 116, 70], [98, 138, 84]],
    [[44, 70, 42], [62, 94, 46], [88, 122, 54], [118, 150, 64], [148, 176, 80], [178, 200, 106]],
    [[42, 66, 46], [60, 88, 54], [84, 112, 64], [112, 138, 78], [140, 162, 94], [168, 186, 116]],
    [[24, 48, 36], [36, 66, 42], [52, 88, 50], [72, 112, 58], [96, 136, 70], [124, 160, 86]],
    [[38, 64, 38], [54, 88, 42], [78, 116, 50], [106, 144, 60], [136, 168, 74], [166, 192, 98]],
    [[38, 20, 32], [54, 28, 40], [73, 36, 46], [94, 47, 52], [119, 62, 60], [148, 84, 72]],
    [[34, 60, 38], [48, 82, 42], [68, 108, 48], [94, 136, 56], [122, 162, 68], [154, 184, 90]],
], dtype=np.float64)

BARK = np.array([[104, 86, 72], [92, 72, 60], [150, 143, 130], [126, 104, 78], [104, 88, 74], [98, 78, 70], [92, 80, 78],
                 [108, 92, 78]], dtype=np.float64)
TWIG = np.array([[126, 106, 90], [92, 72, 60], [134, 110, 98], [176, 146, 82], [132, 112, 92], [128, 98, 92],
                 [116, 92, 92], [132, 112, 92]], dtype=np.float64)

MAXB = 20


@njit(cache=True)
def crown(sp, h, rad, tid, B):
    """Leaf spheres of one tree relative to its foot (dE, dN, dz, r). Returns (count, trunk top)."""
    def rnd(k):
        return _hash(tid * 17 + k * 131, tid + k * 7)

    if sp == 1:
        R = max(0.95, min(rad * 1.05, 0.30 * h))
        k = 0
        for j in range(9):
            f = 0.10 + 0.86 * j / 8.0
            B[k, 0] = 0.0; B[k, 1] = 0.0; B[k, 2] = h * f; B[k, 3] = max(0.14, R * (1.0 - f) * 0.98)
            k += 1
        return k, h * 0.16
    if sp == 4:
        R = max(0.75, min(rad * 0.75, 0.15 * h))
        k = 0
        for j in range(10):
            f = 0.12 + 0.80 * j / 9.0
            w = math.sin(math.pi * min(1.0, 0.16 + 0.80 * f)) ** 0.7
            B[k, 0] = (rnd(k) - 0.5) * 0.35 * R; B[k, 1] = (rnd(k + 40) - 0.5) * 0.35 * R
            B[k, 2] = h * f; B[k, 3] = max(0.3, R * w)
            k += 1
        return k, h * 0.2
    tf = 0.27; K = 15; q = 0.47; spread = 0.62
    R = max(0.22 * h, rad * 1.18)
    if sp == 2:
        tf = 0.30; K = 18; q = 0.36; spread = 0.72; R = max(0.20 * h, rad * 0.95)
    elif sp == 3:
        tf = 0.14; K = 17; q = 0.44; spread = 0.66; R = max(0.28 * h, rad * 1.25)
    elif sp == 5:
        tf = 0.30; K = 12; q = 0.50; spread = 0.58; R = max(0.26 * h, rad * 1.1)
    if h < 4.0:
        tf = 0.18
    b = 0.5 * h * (1.0 - tf)
    R = min(R, 1.55 * b)
    g = math.sqrt(R * b)
    cz = h - b
    B[0, 0] = 0.0; B[0, 1] = 0.0; B[0, 2] = cz; B[0, 3] = 0.70 * min(R, b)
    ga = math.pi * (3.0 - math.sqrt(5.0))
    ph = rnd(3) * 6.283
    for i in range(1, K):
        zz = 1.0 - 2.0 * (i - 0.5) / (K - 1)
        rr = math.sqrt(max(0.0, 1.0 - zz * zz))
        a = ph + ga * i + 0.7 * (rnd(i) - 0.5)
        s = spread * (0.88 + 0.26 * rnd(i + 30))
        r = q * g * (0.80 + 0.42 * rnd(i + 60))
        if zz < -0.55:
            r *= 0.78
        B[i, 0] = R * s * rr * math.cos(a); B[i, 1] = R * s * rr * math.sin(a)
        B[i, 2] = min(h - r, cz + b * s * zz); B[i, 3] = min(r, 0.72 * b)
    return K, cz


@njit(cache=True)
def _seg(x0, y0, d0, x1, y1, d1, w0, w1, col, lit, zbuf, rgb, mat, obj, surf, norm, m, o, sf, sfs):
    """Tapered stroke in picture space (pixels), shaded across its width, never thinner than one sample."""
    H, W = zbuf.shape
    w = max(w0, w1) * 0.5 + 1.0
    xa = max(0, int(math.floor(min(x0, x1) - w))); xb = min(W - 1, int(math.ceil(max(x0, x1) + w)))
    ya = max(0, int(math.floor(min(y0, y1) - w))); yb = min(H - 1, int(math.ceil(max(y0, y1) + w)))
    if xb < xa or yb < ya:
        return
    dx = x1 - x0; dy = y1 - y0
    l2 = dx * dx + dy * dy
    if l2 < 1e-9:
        return
    ln = math.sqrt(l2)
    for y in range(ya, yb + 1):
        for x in range(xa, xb + 1):
            t = ((x - x0) * dx + (y - y0) * dy) / l2
            if t < 0.0:
                t = 0.0
            elif t > 1.0:
                t = 1.0
            ex = x - (x0 + t * dx); ey = y - (y0 + t * dy)
            half = max(0.52, 0.5 * (w0 + (w1 - w0) * t))
            if ex * ex + ey * ey > half * half:
                continue
            d = d0 + (d1 - d0) * t
            if d >= zbuf[y, x]:
                continue
            c = (dx * ey - dy * ex) / ln / half                      # -1 .. 1 across the branch
            f = 0.86 + 0.26 * c * lit
            zbuf[y, x] = d
            rgb[y, x, 0] = col[0] * f; rgb[y, x, 1] = col[1] * f; rgb[y, x, 2] = col[2] * f
            mat[y, x] = m; obj[y, x] = o
            surf[y, x] = sf
            snow = 0.0
            if sfs > 0 and ey <= 0.0:
                snow = min(1.0, 1.5 * abs(dx) / ln)
            norm[y, x, 0] = snow; norm[y, x, 1] = 0.0; norm[y, x, 2] = 1.0


@njit(cache=True)
def skeleton(sp, h, rad, tid, S):
    """Branch segments (x0 y0 z0 x1 y1 z1 w0 w1) of a leafless tree, relative to its foot.

    Limbs grow into the same crown the tree carries in summer, so its shape and its shadow stay recognisable.
    """
    cap = S.shape[0]
    n = 0
    tf = 0.24 if sp != 3 else 0.20
    R = max(0.23 * h, rad * 1.18)
    if sp == 4:
        R = 0.13 * h
    elif sp == 2:
        R = max(0.18 * h, rad * 0.95)
    top = h * (1.0 - tf)
    R = min(R, 0.80 * top)
    w0 = min(0.62, 0.05 * h ** 0.85 + 0.04)
    tt = h * tf
    lx = (_hash(tid, 5) - 0.5) * 0.06 * h; ly = (_hash(tid, 6) - 0.5) * 0.06 * h
    # the leader runs up into the crown in three slightly bent pieces
    px = 0.0; py = 0.0; pz = -0.1; w = w0
    ax = np.empty((4, 4))
    for i in range(3):
        f = (0.42, 0.62, 0.82)[i]
        qx_ = lx * f + (_hash(tid, 12 + i) - 0.5) * 0.05 * h; qy_ = ly * f + (_hash(tid, 15 + i) - 0.5) * 0.05 * h
        S[n, 0] = px; S[n, 1] = py; S[n, 2] = pz; S[n, 3] = qx_; S[n, 4] = qy_; S[n, 5] = h * f
        S[n, 6] = w; S[n, 7] = w * (0.74, 0.60, 0.40)[i]
        ax[i, 0] = qx_; ax[i, 1] = qy_; ax[i, 2] = h * f; ax[i, 3] = S[n, 7]
        w = S[n, 7]; px = qx_; py = qy_; pz = h * f
        n += 1
    q = np.empty((cap, 10))
    head = 0; tail = 0
    nb = 8 if h > 5.0 else 6
    a0 = _hash(tid, 11) * 6.283
    for i in range(nb):
        f = 0.22 + 0.56 * i / (nb - 1) + 0.05 * (_hash(tid, 60 + i) - 0.5)      # height on the leader
        z = h * f
        k = 0
        z0 = -0.1; x0 = 0.0; y0 = 0.0
        while k < 2 and z > ax[k, 2]:
            z0 = ax[k, 2]; x0 = ax[k, 0]; y0 = ax[k, 1]; k += 1
        g = (z - z0) / (ax[k, 2] - z0)
        az = a0 + 2.39996 * i + (_hash(tid, 20 + i) - 0.5) * 0.5
        el = 0.42 + 0.62 * (i / (nb - 1.0)) + 0.22 * (_hash(tid, 30 + i) - 0.5)
        if sp == 4:
            el = 1.15
        elif sp == 2:
            el += 0.22
        # reach the crown ellipsoid in this direction
        cz = tt + 0.5 * top; hz = 0.5 * top
        reach = 0.0
        for m in range(1, 24):
            l = m * 0.045 * h
            dz = (z + l * math.sin(el) - cz) / hz; dr = l * math.cos(el) / R
            if dz * dz + dr * dr > 1.0:
                break
            reach = l
        reach = max(reach, 0.16 * h)
        q[tail, 0] = x0 + (ax[k, 0] - x0) * g; q[tail, 1] = y0 + (ax[k, 1] - y0) * g; q[tail, 2] = z
        q[tail, 3] = az; q[tail, 4] = el; q[tail, 5] = reach * 0.46; q[tail, 6] = w0 * (0.52 - 0.22 * i / nb)
        q[tail, 7] = 1.0; q[tail, 8] = i; q[tail, 9] = reach
        tail += 1
    while head < tail and n < cap - 1:
        x, y, z, az, el, ln, w, lev, key, reach = q[head]
        head += 1
        x1 = x + ln * math.cos(el) * math.cos(az); y1 = y + ln * math.cos(el) * math.sin(az); z1 = z + ln * math.sin(el)
        if sp == 3 and lev >= 3.0:                                    # willow twigs hang
            z1 = z - ln * 1.25; x1 = x + 0.30 * ln * math.cos(az); y1 = y + 0.30 * ln * math.sin(az)
        z1 = min(z1, h)
        S[n, 0] = x; S[n, 1] = y; S[n, 2] = z; S[n, 3] = x1; S[n, 4] = y1; S[n, 5] = z1; S[n, 6] = w; S[n, 7] = w * 0.60
        n += 1
        if lev >= 4.0:
            continue
        kids = 4 if lev == 2.0 else 3
        for c in range(kids):
            k = int(key) * 5 + c + 1
            r1 = _hash(tid * 3 + k, 71 + int(lev)); r2 = _hash(tid * 5 + k, 171 + int(lev)); r3 = _hash(tid * 7 + k, 271)
            if tail >= cap:
                break
            t = 1.0 if c == 0 else 0.34 + 0.58 * (c - 1 + r3) / (kids - 1)
            side = 1.0 if (c + int(key)) % 2 == 0 else -1.0
            q[tail, 0] = x + (x1 - x) * t; q[tail, 1] = y + (y1 - y) * t; q[tail, 2] = z + (z1 - z) * t
            q[tail, 3] = az + (0.35 * (r1 - 0.5) if c == 0 else side * (0.55 + 0.75 * r1))
            q[tail, 4] = min(1.45, max(0.0, el + (0.18 + 0.5 * (r2 - 0.5) if sp != 3 else 0.1)))
            q[tail, 5] = ln * (0.74 if c == 0 else 0.62) * (0.80 + 0.36 * r2)
            q[tail, 6] = w * (0.60 if c == 0 else 0.46)
            q[tail, 7] = lev + 1.0; q[tail, 8] = k % 100000; q[tail, 9] = reach
            tail += 1
    return n


@njit(cache=True)
def paint_trees(px, py, pd, dem_dummy, h, rad, sp, tid, er, ed, sps, cps, zex, mpp, L, leaf, zbuf, rgb, mat, obj, surf, norm):
    H, W = zbuf.shape
    B = np.empty((MAXB, 4)); S = np.empty((620, 8))
    out = np.empty(3)
    CX, CY = 0.40, 0.27                                               # leaf clump size in metres
    for q in range(len(px)):
        s = sp[q]; hh = h[q]; t = tid[q]
        oid = 100000 + t
        jit = 0.93 + 0.14 * _hash(t, 77)
        warm = (_hash(t, 78) - 0.5) * 12.0
        evergreen = s == 1 or (s == 4)
        k, tt = crown(s, hh, rad[q], t, B)
        vz = cps * zex / mpp
        if not leaf and not evergreen:
            n = skeleton(s, hh, rad[q], t, S)
            for i in range(n):
                a = S[i]
                x0 = px[q] + (a[0] * er[0] + a[1] * er[1]) / mpp; x1 = px[q] + (a[3] * er[0] + a[4] * er[1]) / mpp
                e0 = a[0] * ed[0] + a[1] * ed[1]; e1 = a[3] * ed[0] + a[4] * ed[1]
                y0 = py[q] - sps * e0 / mpp - a[2] * vz; y1 = py[q] - sps * e1 / mpp - a[5] * vz
                d0 = pd[q] + cps * e0 - sps * zex * a[2]; d1 = pd[q] + cps * e1 - sps * zex * a[5]
                f = min(1.0, max(0.0, (a[6] - 0.03) / 0.18))
                for c in range(3):
                    out[c] = (TWIG[s, c] + (BARK[s, c] - TWIG[s, c]) * f) * jit
                _seg(x0, y0, d0, x1, y1, d1, a[6] / mpp, a[7] / mpp, out, -1.0 if L[0] < 0 else 1.0,
                     zbuf, rgb, mat, obj, surf, norm, 12, oid, 30 + s, 1)
            continue
        # trunk
        w0 = min(0.60, 0.05 * hh ** 0.85 + 0.05) * (0.8 if s == 2 else 1.0)
        for c in range(3):
            out[c] = BARK[s, c] * jit
        _seg(px[q], py[q], pd[q] - 0.1, px[q], py[q] - tt * vz, pd[q] - sps * zex * tt, w0 / mpp, 0.7 * w0 / mpp, out,
             -1.0 if L[0] < 0 else 1.0, zbuf, rgb, mat, obj, surf, norm, 12, oid, 19, 0)
        if s == 2:                                                    # birch bark marks
            n = max(4, int(tt * 2.6))
            for j in range(n):
                yy = int(py[q] - (j + 0.25 + 0.5 * _hash(t, j)) / n * tt * vz)
                side = _hash(t, j + 50)
                xa = px[q] + (-0.5 if side < 0.5 else -0.1) * w0 / mpp; xb = xa + (0.45 + 0.25 * _hash(t, j + 90)) * w0 / mpp
                for yk in range(yy, yy + 1 + (j + t) % 2):
                    for xx in range(int(xa), int(xb) + 1):
                        if 0 <= yk < H and 0 <= xx < W and obj[yk, xx] == oid and surf[yk, xx] == 19:
                            rgb[yk, xx, 0] *= 0.50; rgb[yk, xx, 1] *= 0.50; rgb[yk, xx, 2] *= 0.52
        elif s != 1 and s != 4 and hh > 4.0:                         # a few limbs reaching into the crown
            for j in range(4):
                a = 6.283 * (j + _hash(t, j)) / 4.0
                ln = 0.30 * hh * (0.7 + 0.5 * _hash(t, j + 9))
                x0 = px[q]; y0 = py[q] - tt * vz * (0.42 + 0.10 * j); d0 = pd[q] - sps * zex * tt * (0.42 + 0.10 * j)
                _seg(x0, y0, d0, x0 + ln * 0.8 * math.cos(a) / mpp, y0 - ln * vz * 0.75, d0 - sps * zex * 0.75 * ln,
                     0.5 * w0 / mpp, 0.2 * w0 / mpp, out, 1.0, zbuf, rgb, mat, obj, surf, norm, 12, oid, 19, 0)
        # crown box in picture space
        xa = 1e9; xb = -1e9; ya = 1e9; yb = -1e9
        zlo = 1e9; zhi = -1e9; rmax = 0.0
        for i in range(k):
            r = B[i, 3]
            bx = (B[i, 0] * er[0] + B[i, 1] * er[1]) / mpp
            e = B[i, 0] * ed[0] + B[i, 1] * ed[1]
            by = -sps * e / mpp - B[i, 2] * vz
            xa = min(xa, bx - r / mpp); xb = max(xb, bx + r / mpp); ya = min(ya, by - r / mpp); yb = max(yb, by + r / mpp)
            zlo = min(zlo, B[i, 2] - r); zhi = max(zhi, B[i, 2] + r); rmax = max(rmax, abs(bx) * mpp + r)
        cxm = 0.5 * (xa + xb); cym = 0.5 * (ya + yb)
        ax = 0.5 * (xb - xa); ay = 0.5 * (yb - ya)
        x0i = max(0, int(px[q] + xa - 3)); x1i = min(W - 1, int(px[q] + xb + 3))
        y0i = max(0, int(py[q] + ya - 3)); y1i = min(H - 1, int(py[q] + yb + 3))
        if x1i < x0i or y1i < y0i:
            continue
        cxs = CX * (0.80 if s in (2, 1) else 1.0); cys = CY * (0.80 if s in (2, 1) else 1.0)
        if s == 3:
            cxs, cys = 0.24, 0.62
        if s == 4:
            cxs, cys = 0.26, 0.40
        for y in range(y0i, y1i + 1):
            for x in range(x0i, x1i + 1):
                mx = (x - px[q]) * mpp; my = (py[q] - y) * mpp        # metres right / up from the foot
                gx = math.floor(mx / cxs); gy = math.floor(my / cys)
                best = 1e9; lx = 0.0; ly = 0.0; lk = 0
                for jy in range(-1, 2):
                    for jx in range(-1, 2):
                        ix = int(gx + jx); iy = int(gy + jy)
                        ox = (ix + 0.5 + 0.62 * (_hash(ix + t * 31, iy) - 0.5)) * cxs
                        oy = (iy + 0.5 + 0.62 * (_hash(ix, iy + t * 37) - 0.5)) * cys
                        dx = (mx - ox) / cxs; dy = (my - oy) / cys
                        dd = dx * dx + dy * dy + (0.35 * dy if dy > 0 else 0.0)
                        if dd < best:
                            best = dd; lx = ox; ly = oy; lk = ix * 7919 + iy
                if s == 1:                                            # spruce: drooping tiers
                    vh = ly / (cps * zex)
                    f = vh / hh
                    if f < 0.09 or f > 1.0:
                        continue
                    T = max(5.0, min(11.0, hh * 0.85))
                    ff = (f - 0.09) / 0.91
                    g = ff * T
                    fr = g - math.floor(g)
                    R = max(0.95, min(rad[q] * 1.05, 0.30 * hh))
                    wd = R * (1.0 - ff) * (0.66 + 0.46 * (1.0 - fr)) + 0.05
                    if abs(lx) > wd * (0.92 + 0.22 * (_hash(lk, t) - 0.5)):
                        continue
                    nx = lx / wd
                    tone = 0.34 + 0.34 * (nx * L[0] + 0.40) + 0.30 * (1.0 - fr) - 0.24 * fr + 0.24 * (_hash(lk, t + 5) - 0.5)
                    d = pd[q] - sps * zex * vh - cps * wd * math.sqrt(max(0.0, 1.0 - nx * nx)) * 0.9
                else:
                    bd = 1e18; bi = -1; bnx = 0.0; bny = 0.0; bnz = 0.0
                    for i in range(k):
                        e = B[i, 0] * ed[0] + B[i, 1] * ed[1]
                        bx = B[i, 0] * er[0] + B[i, 1] * er[1]
                        by = sps * e + B[i, 2] * cps * zex
                        r = B[i, 3]
                        ux = lx - bx; uy = ly - by
                        rr = ux * ux + uy * uy
                        if rr > r * r:
                            continue
                        c = math.sqrt(r * r - rr)
                        d = cps * e - sps * zex * B[i, 2] - c
                        if d < bd:
                            bd = d; bi = i; bnx = ux / r; bny = uy / r; bnz = c / r
                    if bi < 0:
                        continue
                    cnx = ((x - px[q]) - cxm) / ax; cny = -((y - py[q]) - cym) / ay
                    cl = cnx * cnx + cny * cny
                    cnz = math.sqrt(max(0.05, 1.0 - min(cl, 0.95)))
                    vx = 0.52 * bnx + 0.48 * cnx; vy = 0.52 * bny + 0.48 * cny; vz_ = 0.52 * bnz + 0.48 * cnz
                    li = vx * L[0] + vy * L[1] + vz_ * L[2]
                    tone = 0.10 + 0.60 * li + 0.20 * vy + 0.24 * (_hash(lk, t + 5) - 0.5)
                    if bny < -0.35:
                        tone -= 0.12
                    d = pd[q] + bd
                if d >= zbuf[y, x]:
                    continue
                if best < 0.10 and (y & 1) == 0:
                    tone += 0.03
                tone = min(0.999, max(0.0, tone))
                j = int(tone * 6.0)
                a = tone * 6.0 - j
                a = 0.22 * a                                          # nearly flat tones keep the drawn look
                j2 = min(5, j + 1)
                edge = 0.90 if best > 0.42 else 1.0
                for c in range(3):
                    out[c] = (RAMPS[s, j, c] * (1 - a) + RAMPS[s, j2, c] * a) * jit * edge
                zbuf[y, x] = d
                rgb[y, x, 0] = out[0] + warm * (0 if s == 1 else 1); rgb[y, x, 1] = out[1] + 0.35 * warm; rgb[y, x, 2] = out[2]
                mat[y, x] = 11; obj[y, x] = oid; surf[y, x] = 20 + s
                norm[y, x, 0] = min(1.0, max(0.0, (tone - 0.34) * 3.2)); norm[y, x, 1] = 0.0; norm[y, x, 2] = 1.0


def visible_trees(scene, margin: float = 0.0):
    return scene.tree_e, scene.tree_n, scene.tree_z, scene.tree_h, scene.tree_rad, scene.tree_species_v13


def render_trees(scene, camera, shift_x, shift_y, W, H, sun_vec, leaf, zbuf, rgb_buf, mat_buf, obj_buf, norm_buf, surf_buf) -> None:
    e, n, z, h, rad, sp = visible_trees(scene)
    px, py, pd = camera.project(e.astype(np.float64), n.astype(np.float64), z.astype(np.float64))
    px = px + shift_x; py = py + shift_y
    er, ed, sps, cps = camera.basis
    r = np.maximum(rad * 1.3, 0.32 * h) / camera.mpp + 6
    top = h * cps * camera.z_exag / camera.mpp + 0.6 * r
    ok = (px + r > 0) & (px - r < W) & (py + 0.6 * r > 0) & (py - top < H)
    if not ok.any():
        return
    sel = np.nonzero(ok)[0]
    sel = sel[np.argsort(-pd[sel])]
    sx = sun_vec[0] * er[0] + sun_vec[1] * er[1]; sd = sun_vec[0] * ed[0] + sun_vec[1] * ed[1]; sz = sun_vec[2]
    L = np.array([sx, sps * sd + cps * sz, -cps * sd + sps * sz], dtype=np.float64)
    L /= np.linalg.norm(L)
    paint_trees(px[sel], py[sel], pd[sel], 0, h[sel].astype(np.float64), rad[sel].astype(np.float64), sp[sel].astype(np.int64),
                sel.astype(np.int64), np.asarray(er, np.float64), np.asarray(ed, np.float64), sps, cps, camera.z_exag, camera.mpp, L,
                leaf, zbuf, rgb_buf, mat_buf, obj_buf, surf_buf, norm_buf)
