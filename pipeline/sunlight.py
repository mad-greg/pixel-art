"""Sunlight and shade computed per pixel: a real shadow map (houses, bridges, trees) and broad ambient occlusion."""

from __future__ import annotations

import math

import numpy as np
from numba import njit, prange
from scipy import ndimage

from .config import E_MIN, N_MAX
from .smooth_ground import _bil, _hash, vnoise
from .trees import MAXB, crown, skeleton, visible_trees

RES = 0.10


@njit(cache=True)
def _tri(a, b, t, res, m):
    h, w = m.shape
    for i in range(len(a)):
        x0, x1, x2 = a[i, 0], a[i, 1], a[i, 2]
        y0, y1, y2 = b[i, 0], b[i, 1], b[i, 2]
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9:
            continue
        xa = max(0, int(math.ceil(min(x0, x1, x2)))); xb = min(w - 1, int(math.floor(max(x0, x1, x2))))
        ya = max(0, int(math.ceil(min(y0, y1, y2)))); yb = min(h - 1, int(math.floor(max(y0, y1, y2))))
        inv = 1.0 / den
        for y in range(ya, yb + 1):
            for x in range(xa, xb + 1):
                p = ((y1 - y2) * (x - x2) + (x2 - x1) * (y - y2)) * inv
                q = ((y2 - y0) * (x - x2) + (x0 - x2) * (y - y2)) * inv
                r = 1.0 - p - q
                if p < -1e-5 or q < -1e-5 or r < -1e-5:
                    continue
                v = p * t[i, 0] + q * t[i, 1] + r * t[i, 2]
                if v > m[y, x]:
                    m[y, x] = v


@njit(cache=True)
def _tree_shadow(e, n, z, hh, rad, sp, tid, ra, va, sa, a0, b0, res, leaf, m):
    h, w = m.shape
    B = np.empty((MAXB, 4)); S = np.empty((620, 8))
    for q in range(len(e)):
        s = sp[q]
        wood = (not leaf) and not (s == 1 or s == 4)
        if wood:
            c = skeleton(s, hh[q], rad[q], tid[q], S)
        else:
            c, tt = crown(s, hh[q], rad[q], tid[q], B)
            S[0, :] = np.array([0.0, 0.0, 0.0, 0.0, 0.0, tt, 0.25, 0.2])
            for i in range(c):
                E = e[q] + B[i, 0]; N = n[q] + B[i, 1]; Z = z[q] + B[i, 2]; r = B[i, 3]
                a = (E * ra[0] + N * ra[1] - a0) / res; b = (E * va[0] + N * va[1] + Z * va[2] - b0) / res
                t = E * sa[0] + N * sa[1] + Z * sa[2]
                k = r / res
                for y in range(max(0, int(b - k)), min(h - 1, int(b + k) + 1) + 1):
                    for x in range(max(0, int(a - k)), min(w - 1, int(a + k) + 1) + 1):
                        dx = x - a; dy = y - b
                        # leafy edge: clumps of about 35 cm belong to the crown as a whole
                        gx = math.floor(x / 3.5); gy = math.floor(y / 3.5)
                        ux = (gx + 0.5) * 3.5 - a; uy = (gy + 0.5) * 3.5 - b
                        rr = 0.6 * (dx * dx + dy * dy) + 0.4 * (ux * ux + uy * uy)
                        if rr < k * k * (0.92 + 0.16 * _hash(int(gx), int(gy))):
                            v = t + math.sqrt(max(0.0, r * r - rr * res * res)) * 0.5
                            if v > m[y, x]:
                                m[y, x] = v
            c = 1
        for i in range(c):
            E0 = e[q] + S[i, 0]; N0 = n[q] + S[i, 1]; Z0 = z[q] + S[i, 2]
            E1 = e[q] + S[i, 3]; N1 = n[q] + S[i, 4]; Z1 = z[q] + S[i, 5]
            x0 = (E0 * ra[0] + N0 * ra[1] - a0) / res; x1 = (E1 * ra[0] + N1 * ra[1] - a0) / res
            y0 = (E0 * va[0] + N0 * va[1] + Z0 * va[2] - b0) / res; y1 = (E1 * va[0] + N1 * va[1] + Z1 * va[2] - b0) / res
            t0 = E0 * sa[0] + N0 * sa[1] + Z0 * sa[2]; t1 = E1 * sa[0] + N1 * sa[1] + Z1 * sa[2]
            half = max(0.5, 0.5 * S[i, 6] / res)
            if S[i, 6] < 0.035:
                continue
            ln = math.hypot(x1 - x0, y1 - y0)
            for k in range(int(ln * 1.5) + 2):
                f = min(1.0, k / max(1.0, ln * 1.5))
                cx = x0 + (x1 - x0) * f; cy = y0 + (y1 - y0) * f; t = t0 + (t1 - t0) * f
                for y in range(max(0, int(math.ceil(cy - half))), min(h - 1, int(math.floor(cy + half))) + 1):
                    for x in range(max(0, int(math.ceil(cx - half))), min(w - 1, int(math.floor(cx + half))) + 1):
                        if t > m[y, x]:
                            m[y, x] = t


TAPS = np.array([(0.0, 0.0), (0.62, 0.18), (-0.35, 0.60), (-0.55, -0.32), (0.30, -0.62), (0.92, -0.35), (0.42, 0.90), (-0.95, 0.25),
                 (-0.20, -0.97)])


@njit(cache=True, parallel=True)
def _light(zbuf, mat, norm, camc, er, ed, sps, cps, zex, base_z, mpp, sx, sy, sun, ra, va, a0, b0, res, solid, trees, taps,
           dem, blur, gr0, gc0, sig, wgt, vis, ao):
    H, W = zbuf.shape
    h, w = solid.shape
    nt = len(taps)
    for y in prange(H):
        for x in range(W):
            m = mat[y, x]
            if m <= 3 or zbuf[y, x] > 1e8:
                continue
            u = (x - sx) * mpp; yu = (sy - y) * mpp; dep = zbuf[y, x]
            d = yu * sps + dep * cps
            z = base_z + (yu * cps - dep * sps) / zex
            E = camc[0] + u * er[0] + d * ed[0]; N = camc[1] + u * er[1] + d * ed[1]
            # --- sky openness -------------------------------------------------------------------------------------
            fr = (N_MAX - N) * 2.0 - 0.5 - gr0; fc = (E - E_MIN) * 2.0 - 0.5 - gc0
            if m not in (11, 12):
                occ = 0.0
                wall = m == 7 or m == 9 or m == 10
                for k in range(len(sig)):
                    if m == 8 and k == 0:
                        continue
                    r2 = fr; c2 = fc
                    if wall:                                          # look out from the facade, not into the house
                        o2 = 2.0 * (0.8 + 1.5 * sig[k])
                        r2 = fr - norm[y, x, 1] * o2; c2 = fc + norm[y, x, 0] * o2
                    q = (_bil(blur[k], r2, c2) - z - 0.12) / (1.15 * sig[k])
                    if q > 0:
                        occ += wgt[k] * (q if q < 1.0 else 1.0) * (0.6 if m == 8 else 1.0)
                if wall:                                              # facades darken softly towards the ground
                    q = (z - _bil(dem, fr, fc)) / 3.2
                    q = 0.0 if q < 0 else (1.0 if q > 1 else q)
                    occ += 0.20 * (1.0 - q) * (1.0 - q)
                ao[y, x] = 1.0 - min(0.9, occ)
            # --- sun ----------------------------------------------------------------------------------------------
            tree = m in (11, 12)
            nx, ny, nz = norm[y, x, 0], norm[y, x, 1], norm[y, x, 2]
            nl = nx * sun[0] + ny * sun[1] + nz * sun[2]
            if nl <= 0.0 and not tree:
                vis[y, x] = 0.0
                continue
            off = 0.0 if tree else 0.10
            E2 = E + nx * off; N2 = N + ny * off; Z2 = z + nz * off
            a = (E2 * ra[0] + N2 * ra[1] - a0) / res; b = (E2 * va[0] + N2 * va[1] + Z2 * va[2] - b0) / res
            t = E2 * sun[0] + N2 * sun[1] + Z2 * sun[2]
            ia = int(a + 0.5); ib = int(b + 0.5)
            if ia < 2 or ib < 2 or ia > w - 3 or ib > h - 3:
                continue
            gap = 0.0
            for by in (-2, 0, 2):
                for bx in (-2, 0, 2):
                    v = solid[ib + by, ia + bx]
                    if not tree:
                        v = max(v, trees[ib + by, ia + bx])
                    if v - t > gap:
                        gap = v - t
            if gap < 0.22:
                continue
            rk = (0.055 + 0.010 * min(gap, 24.0)) / res
            bias = 0.9 if tree else 0.18
            lit = 0.0
            for k in range(nt):
                ja = int(a + taps[k, 0] * rk + 0.5); jb = int(b + taps[k, 1] * rk + 0.5)
                ja = min(w - 1, max(0, ja)); jb = min(h - 1, max(0, jb))
                v = solid[jb, ja]
                if v - t > bias:
                    continue
                if not tree and trees[jb, ja] - t > bias + 0.05:
                    lit += 0.12                                      # a little light always filters through leaves
                    continue
                lit += 1.0
            vis[y, x] = lit / nt


def sun_and_sky(scene, camera, shift_x, shift_y, zbuf, mat_buf, norm_buf, sun_vec, leaf: bool):
    """Returns (sun visibility, sky openness), both 0..1, for every pixel."""
    H, W = zbuf.shape
    vis = np.ones((H, W), np.float32); ao = np.ones((H, W), np.float32)
    ys, xs = np.nonzero((mat_buf > 3) & (zbuf < 1e8))
    if len(ys) == 0:
        return vis, ao
    er, ed, sps, cps = (np.asarray(v, np.float64) if isinstance(v, tuple) else v for v in camera.basis)
    st = max(1, len(ys) // 40000)
    yu = (shift_y - ys[::st]) * camera.mpp; dep = zbuf[ys[::st], xs[::st]].astype(np.float64)
    d = yu * sps + dep * cps
    z = camera.base_z + (yu * cps - dep * sps) / camera.z_exag
    u = (xs[::st] - shift_x) * camera.mpp
    E = camera.center_e + u * er[0] + d * ed[0]; N = camera.center_n + u * er[1] + d * ed[1]
    # light frame
    S = np.asarray(sun_vec, np.float64); S = S / np.linalg.norm(S)
    ra = np.array([-S[1], S[0], 0.0]); ra /= np.linalg.norm(ra)
    va = np.cross(S, ra)
    if va[2] < 0:
        ra, va = -ra, -va
    a = E * ra[0] + N * ra[1]; b = E * va[0] + N * va[1] + z * va[2]
    a0 = math.floor(a.min() - 3.0) + 0.0; b0 = math.floor(b.min() - 3.0) + 0.0      # fixed lattice, no seams between tiles
    w = int((a.max() + 3.0 - a0) / RES) + 1; h = int((b.max() + 3.0 - b0) / RES) + 1
    solid = np.full((h, w), -1e9, np.float64); trees = np.full((h, w), -1e9, np.float64)
    props = np.array(scene.prop_shadows, np.float64) if getattr(scene, "prop_shadows", None) else None
    for V in (scene.verts[scene.casts], None if scene.bridge_mesh is None else scene.bridge_mesh["v"][scene.bridge_mesh["m"] < 7], props):
        if V is None:
            continue
        ve, vn, vz = V[:, :, 0], V[:, :, 1], V[:, :, 2]
        ta = (ve * ra[0] + vn * ra[1] - a0) / RES; tb = (ve * va[0] + vn * va[1] + vz * va[2] - b0) / RES
        ok = (ta.max(1) >= 0) & (ta.min(1) < w) & (tb.max(1) >= 0) & (tb.min(1) < h)
        if ok.any():
            tt = ve[ok] * S[0] + vn[ok] * S[1] + vz[ok] * S[2]
            _tri(ta[ok].astype(np.float64), tb[ok].astype(np.float64), tt.astype(np.float64), RES, solid)
    te, tn, tz, th, tr, ts = visible_trees(scene)
    te = te.astype(np.float64); tn = tn.astype(np.float64); tz = tz.astype(np.float64)
    r = np.maximum(tr * 1.4, 0.35 * th) + 1.0
    ta = te * ra[0] + tn * ra[1] - a0; tb = te * va[0] + tn * va[1] + (tz + 0.5 * th) * va[2] - b0
    rb = r + 0.5 * th
    ok = (ta + rb > 0) & (ta - rb < w * RES) & (tb + rb > 0) & (tb - rb < h * RES)
    i = np.nonzero(ok)[0]
    if len(i):
        _tree_shadow(te[i], tn[i], tz[i], th[i].astype(np.float64), tr[i].astype(np.float64), ts[i].astype(np.int64), i.astype(np.int64),
                     ra, va, S, a0, b0, RES, leaf, trees)
    # sky: how much of the surroundings rises above each point, at three scales
    pad = 60
    gr0 = max(0, int((N_MAX - N.max()) * 2) - pad); gr1 = int((N_MAX - N.min()) * 2) + pad
    gc0 = max(0, int((E.min() - E_MIN) * 2) - pad); gc1 = int((E.max() - E_MIN) * 2) + pad
    surf = scene.sky_surface(leaf)[gr0:gr1, gc0:gc1]
    sig = np.array([1.1, 3.0, 8.0]); wgt = np.array([0.34, 0.26, 0.20])
    blur = np.stack([ndimage.gaussian_filter(surf, s * 2.0, truncate=3.0, mode="nearest") for s in sig]).astype(np.float32)
    _light(zbuf, mat_buf, norm_buf, np.array([camera.center_e, camera.center_n], np.float64), er, ed, sps, cps, camera.z_exag,
           camera.base_z, camera.mpp, shift_x, shift_y, S, ra, va, a0, b0, RES, solid, trees, TAPS,
           np.asarray(scene.dem[gr0:gr1, gc0:gc1], np.float32), blur, gr0, gc0, sig, wgt, vis, ao)
    return vis, ao


@njit(cache=True)
def weather_roofs(gx, gy, ss, roof, rgb):
    """Clay and slate roofs: small patches of older and newer tiles (picture-space cells, identical in every tile)."""
    for i in range(len(gx)):
        if not roof[i]:
            continue
        x = gx[i] / ss; y = gy[i] / ss
        cy = math.floor(y / 3.0)
        cx = math.floor((x + 3.0 * (cy % 2)) / 6.0)
        q = _hash(int(cx), int(cy))
        big = vnoise(x * 0.018, y * 0.030) - 0.5
        v = 1.0 + 0.10 * big + 0.075 * (q - 0.5)
        r, g, b = rgb[i, 0], rgb[i, 1], rgb[i, 2]
        if r > 1.28 * g:                                             # clay
            rgb[i, 0] = r * v * 0.955; rgb[i, 1] = g * v * 0.93; rgb[i, 2] = b * v * 0.90
        else:
            v = 1.0 + 0.5 * (v - 1.0)
            rgb[i, 0] = r * v; rgb[i, 1] = g * v; rgb[i, 2] = b * v


@njit(cache=True, parallel=True)
def _lamps(le, ln, lz, order, start, cell, gw, gh, e0, n0, sx, sy, mpp, er, ed, ce, cn, sp, cp, zex, base_z, reach,
           zbuf, mat, norm, albedo, tint, rgb):
    H, W = zbuf.shape
    r2max = reach * reach
    for y in prange(H):
        yu = (sy - y) * mpp
        for x in range(W):
            m = mat[y, x]
            if m < 5 or m == 9 or m == 10:
                continue
            dep = zbuf[y, x]
            d = yu * sp + dep * cp
            z = base_z + (yu * cp - dep * sp) / zex
            u = (x - sx) * mpp
            e = ce + u * er[0] + d * ed[0]; n = cn + u * er[1] + d * ed[1]
            ci = int((e - e0) / cell); ri = int((n - n0) / cell)
            s = 0.0
            for r in range(max(0, ri - 1), min(gh, ri + 2)):
                for c in range(max(0, ci - 1), min(gw, ci + 2)):
                    k = r * gw + c
                    for q in range(start[k], start[k + 1]):
                        i = order[q]
                        a = le[i] - e; b = ln[i] - n; h = lz[i] - z
                        r2 = a * a + b * b + h * h
                        if h < 0.15 or r2 > r2max:
                            continue
                        r1 = math.sqrt(r2)
                        if m == 11 or m == 12:
                            f = 0.55
                        else:
                            f = (a * norm[y, x, 0] + b * norm[y, x, 1] + h * norm[y, x, 2]) / r1
                        if f <= 0.0:
                            continue
                        t = 1.0 - r2 / r2max
                        s += f * math.sqrt(h / r1) / (r2 + 5.0) * t * t
            if s > 0.0:
                s = 1.0 - math.exp(-30.0 * s)
                for k in range(3):
                    rgb[y, x, k] = min(255.0, rgb[y, x, k] + s * tint[k] * albedo[y, x, k])


def lamp_light(scene, camera, shift_x, shift_y, zbuf, mat, norm, albedo, tint, rgb) -> None:
    """Street lamps light whatever stands below them: ground, walls, trees, by distance and angle."""
    reach = 17.0
    grid = scene.__dict__.get("_lamp_cells")
    if grid is None:
        kind = np.asarray(scene.lamp_kind)
        le = np.asarray(scene.lamp_e, np.float64); ln = np.asarray(scene.lamp_n, np.float64)
        lz = np.asarray(scene.lamp_z, np.float64) + np.where(kind <= 1, 4.8, np.where(kind == 2, 4.2, 3.6))
        e0, n0 = le.min() - 1, ln.min() - 1
        gw = int((le.max() - e0) / reach) + 2; gh = int((ln.max() - n0) / reach) + 2
        key = ((ln - n0) / reach).astype(int) * gw + ((le - e0) / reach).astype(int)
        order = np.argsort(key, kind="stable")
        start = np.searchsorted(key[order], np.arange(gw * gh + 1))
        grid = scene._lamp_cells = (le, ln, lz, order, start, gw, gh, e0, n0)
    le, ln, lz, order, start, gw, gh, e0, n0 = grid
    er, ed, sp, cp = camera.basis
    _lamps(le, ln, lz, order, start, reach, gw, gh, e0, n0, float(shift_x), float(shift_y), camera.mpp, er, ed, camera.center_e,
           camera.center_n, sp, cp, camera.z_exag, camera.base_z, reach, zbuf, mat, norm, albedo, np.asarray(tint, np.float64), rgb)
