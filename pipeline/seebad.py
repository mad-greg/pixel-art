"""Seebad Kilchberg (Seestrasse 205) as it stands: wave roofs of 1968, pool, diving platform out in the lake, slide, shingle.

Plan measured on the aerial photo of swisstopo (SWISSIMAGE), heights and materials after photographs of the bath. The ground is
painted pixel by pixel in the finished terrain (`paint_ground`), everything that stands on it is built from solids (`build`).
Coordinates here are metres east of 2684000 and north of 1241000.
"""

from __future__ import annotations

import math

import numpy as np
from numba import njit, prange

from .config import LAKE_SURFACE_Z as LAKE

E0, N0 = 2684000.0, 1241000.0
BOX = (258.0, 366.0, 368.0, 566.0)                                    # east, north, east, north of everything here
HOUSES = ("seebad_bathhouse", "seebad_kiosk", "seebad_south", "seebad_boathouse")      # survey models this module replaces

# --- plan ---------------------------------------------------------------------------------------------------------------
TERRACE = [(294.5, 491.3), (309.4, 464.1), (306.3, 462.1), (301.7, 460.0), (299.2, 458.3), (294.4, 455.4), (289.4, 462.9), (283.4, 460.0), (271.7, 479.0)]
WALKWAY = [(271.7, 479.0), (294.5, 491.3), (309.4, 464.1), (312.0, 465.6), (296.0, 494.6), (270.8, 480.8)]
POOL = [(292.9, 486.3), (302.9, 469.3), (293.0, 463.6), (287.3, 473.0), (281.1, 467.9), (276.1, 476.7)]
POOL_STEPS = [(281.1, 467.9), (287.3, 473.0)]
ASPHALT = [(284.6, 429.4), (298.1, 443.1), (303.75, 448.3), (300.0, 455.8), (295.0, 453.3), (291.0, 451.0), (287.0, 453.6), (283.4, 460.0), (289.4, 462.9),
           (294.4, 455.4), (299.2, 458.3), (301.7, 460.0), (306.3, 462.1), (309.4, 464.1), (312.4, 465.6), (314.2, 460.6), (319.2, 451.4), (314.6, 447.0),
           (310.0, 446.2), (305.6, 444.6), (292.9, 433.1), (286.25, 424.2), (283.6, 418.0), (288.0, 411.4), (292.4, 406.2), (300.0, 400.0), (297.6, 397.6),
           (289.0, 404.0), (281.6, 408.8), (274.4, 415.6), (270.0, 421.0)]
SAIL = [(303.1, 458.1), (307.9, 460.6), (311.7, 454.4), (306.9, 450.8)]
PINGPONG = [(300.0, 402.1), (302.5, 404.0), (306.7, 399.2), (300.8, 394.6)]
SLABS = [(324.6, 431.7), (327.1, 433.2), (336.4, 417.3), (333.75, 416.0)]
SUN_TERRACE = [(336.4, 417.5), (339.0, 420.4), (341.7, 420.0), (353.3, 399.2), (345.4, 391.6), (342.0, 394.8), (344.0, 396.7)]
SOUTH_PATH = [(342.1, 395.0), (345.7, 391.8), (325.8, 376.25), (322.9, 378.75)]
SHINGLE = [(321.0, 449.6), (325.0, 441.0), (327.1, 433.2), (336.4, 417.3), (339.0, 420.4), (341.7, 420.0), (353.3, 399.2), (345.7, 391.8), (339.0, 386.6),
           (344.0, 379.0), (352.0, 377.0), (364.0, 400.0), (358.0, 412.0), (351.0, 424.0), (340.0, 440.0), (331.0, 453.0)]
SPLASH_PAD = [(297.9, 383.3), (305.4, 390.0), (313.75, 375.8), (307.7, 370.0)]
SPLASH_UPPER = [(301.1, 383.3), (305.8, 387.3), (309.6, 381.7), (305.0, 379.2)]
SPLASH_LOWER = [(304.4, 377.5), (308.6, 378.4), (309.6, 374.2), (306.8, 372.0), (304.2, 375.6)]
SPLASH_RUN = [(304.8, 379.3), (308.0, 380.6), (308.4, 378.2), (305.0, 377.2)]
GROUNDS = [(271.0, 480.9), (296.0, 494.8), (313.2, 465.6), (323.0, 453.0), (366.0, 420.0), (366.0, 396.0), (353.0, 376.5), (344.0, 379.0), (338.6, 385.6),
           (325.8, 376.25), (322.9, 378.75), (313.75, 375.8), (307.7, 369.8), (297.6, 383.3), (297.0, 389.0), (289.8, 390.0), (268.0, 414.0), (262.5, 431.0),
           (288.0, 454.2), (283.0, 460.0)]
SHELF = [(311.8, 463.8), (323.5, 469.6), (347.0, 429.0), (339.0, 420.0), (321.0, 446.0)]       # shallow water between the jetties
BATHING_JETTY = [(311.0, 464.2), (331.4, 475.0)]
SOUTH_JETTY = [(337.6, 418.2), (358.6, 429.6)]
SLIDE = [(322.1, 443.75), (322.7, 445.8), (323.75, 447.3), (325.4, 447.95), (328.3, 448.0), (330.0, 448.75), (330.95, 450.4), (331.0, 452.1), (330.2, 453.5), (329.3, 455.0)]
TERRACE_Z = 407.5
STEPS = ((312.1, 459.6), (317.9, 451.0), (314.4, 460.9), (320.0, 452.2))                        # upper edge, lower edge
BOULDERS = [(354.2, 406.7, 0.7), (354.0, 414.9, 0.9), (342.4, 419.8, 0.6), (347.7, 421.9, 0.7), (334.6, 422.2, 0.7), (341.7, 426.9, 0.7), (330.7, 430.4, 0.6),
            (336.9, 434.1, 0.55), (335.1, 437.4, 0.8), (333.2, 437.4, 0.75), (336.9, 433.9, 0.6), (330.6, 430.2, 0.7), (318.4, 454.0, 0.5), (323.4, 452.4, 0.8)]
MOLE = [(354.3, 406.4), (356.0, 406.9), (357.8, 406.2), (359.2, 405.0), (360.1, 403.4), (360.6, 401.6), (359.6, 400.2), (358.6, 398.6), (357.7, 396.9), (356.6, 395.0),
        (355.0, 392.8), (353.0, 391.4), (351.2, 390.4), (349.8, 389.0), (348.8, 387.0), (347.7, 385.0), (347.2, 382.8), (346.8, 380.8)]


@njit(cache=True, parallel=True)
def _inside(e, n, poly):
    """Signed distance to the outline of a polygon, positive inside."""
    out = np.empty(len(e), np.float32)
    k = len(poly)
    for i in prange(len(e)):
        best = 1e9; inn = False
        for a in range(k):
            b = (a + 1) % k
            ax = poly[a, 0]; ay = poly[a, 1]; dx = poly[b, 0] - ax; dy = poly[b, 1] - ay
            px = e[i] - ax; py = n[i] - ay
            t = (px * dx + py * dy) / (dx * dx + dy * dy)
            t = 0.0 if t < 0 else (1.0 if t > 1 else t)
            qx = px - t * dx; qy = py - t * dy
            d = qx * qx + qy * qy
            if d < best:
                best = d
            if (ay > n[i]) != (poly[b, 1] > n[i]) and e[i] < (poly[b, 0] - ax) * (n[i] - ay) / (poly[b, 1] - ay) + ax:
                inn = not inn
        best = math.sqrt(best)
        out[i] = best if inn else -best
    return out


def _curve(pts, k=8):
    """Smooth line through the points."""
    p = np.asarray(pts, float)
    q = np.concatenate([[2 * p[0] - p[1]], p, [2 * p[-1] - p[-2]]])
    out = []
    for i in range(1, len(q) - 2):
        for t in np.arange(k) / k:
            a, b, c, d = q[i - 1], q[i], q[i + 1], q[i + 2]
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out + [p[-1]])


def remove_models(scene) -> None:
    """The survey models of these houses are plain blocks: take them out of the mesh (its length stays, other files count on it)."""
    ids = [scene.lm_idx[k] for k in HOUSES if k in scene.lm_idx]
    gone = np.isin(np.asarray(scene.bldg_idx), ids)
    scene.verts = np.array(scene.verts)
    scene.verts[gone] = scene.verts[gone][:, :1]
    scene.casts = np.asarray(scene.casts) & ~gone


def level_ground(dem: np.ndarray, lake: np.ndarray) -> np.ndarray:
    """The laser survey smears edges: the terrace of the pool is flat up to its quay wall, the shingle runs out into the lake."""
    from scipy import ndimage

    from .config import E_MIN, N_MAX

    r0, r1, c0, c1 = int((N_MAX - N0 - BOX[3]) * 2), int((N_MAX - N0 - BOX[1]) * 2), int((E0 + BOX[0] - E_MIN) * 2), int((E0 + BOX[2] - E_MIN) * 2)
    rr, cc = np.mgrid[r0:r1, c0:c1]
    e, n = (E_MIN - E0 + (cc + 0.5) / 2).ravel(), (N_MAX - N0 - (rr + 0.5) / 2).ravel()
    at = lambda poly: _inside(e, n, np.array(poly, float)).reshape(rr.shape)
    out = np.array(dem)
    z = out[r0:r1, c0:c1]
    dry = ~np.asarray(lake[r0:r1, c0:c1], bool)
    flat = np.maximum(at(TERRACE), at(WALKWAY))
    k = np.clip(flat / 2.0 + 1.0, 0, 1) * (z > LAKE + 0.3)
    z[:] = z * (1 - k) + TERRACE_Z * k
    z[at(POOL) > 0.1] = TERRACE_Z - 0.12
    far = ndimage.distance_transform_edt(dry) / 2
    beach = at(SHINGLE)
    slope = LAKE + 0.02 + 0.17 * far
    k = np.clip(beach / 1.5 + 0.5, 0, 1) * dry
    z[:] = np.where(k > 0, z * (1 - k) + np.minimum(z, slope) * k, z)
    return out


def on_beach(e, n) -> np.ndarray:
    """Where the shingle meets the lake without a wall (whole coordinates)."""
    e, n = np.asarray(e, np.float64) - E0, np.asarray(n, np.float64) - N0
    out = (e > BOX[0]) & (e < BOX[2]) & (n > BOX[1]) & (n < BOX[3])
    if out.any():
        out[out] = _inside(e[out], n[out], np.array(SHINGLE, float)) > -0.6
    return out


# --- ground -------------------------------------------------------------------------------------------------------------

def paint_ground(camera, sx, sy, zbuf, rgb, mat, obj, norm, surf, preset, winter) -> None:
    """Repaints the visible terrain of the bath: lawn, paths, concrete, pool, shingle, shallow water, jetties."""
    H, W = zbuf.shape
    e = np.array([BOX[0], BOX[2], BOX[2], BOX[0]] * 2) + E0
    n = np.array([BOX[1], BOX[1], BOX[3], BOX[3]] * 2) + N0
    x, y, _ = camera.project(e, n, np.repeat([LAKE - 1.0, LAKE + 4.0], 4))
    x0, x1 = max(0, int(x.min() + sx)), min(W, int(x.max() + sx) + 2)
    y0, y1 = max(0, int(y.min() + sy)), min(H, int(y.max() + sy) + 2)
    if x0 >= x1 or y0 >= y1:
        return
    win = np.s_[y0:y1, x0:x1]
    m, o = mat[win], obj[win]
    ground = (zbuf[win] < 1e8) & (((m == 6) & (o == 0)) | (m == 4) | (o == 250000) | (o == 259999))
    yy, xx = np.nonzero(ground)
    if not len(yy):
        return
    yy += y0; xx += x0
    er, ed, sp, cp = camera.basis
    um = (xx - sx) * camera.mpp
    up = -(yy - sy) * camera.mpp
    dep = zbuf[yy, xx].astype(np.float64)
    d = sp * up + cp * dep
    z = (cp * up - sp * dep) / camera.z_exag + camera.base_z
    e = camera.center_e - E0 + um * er[0] + d * ed[0]
    n = camera.center_n - N0 + um * er[1] + d * ed[1]
    keep = (e > BOX[0]) & (e < BOX[2]) & (n > BOX[1]) & (n < BOX[3])
    yy, xx, um, up, z, e, n = (a[keep] for a in (yy, xx, um, up, z, e, n))
    m, o = mat[yy, xx], obj[yy, xx]
    col, nrm, sf, ob = rgb[yy, xx].copy(), norm[yy, xx].copy(), surf[yy, xx].copy(), o.copy()
    at = lambda poly: _inside(e, n, np.array(poly, float))
    from .smooth_ground import paint_turf, vnoise

    noise = np.vectorize(vnoise, otypes=[np.float32])
    water, pier = m == 4, o == 250000

    # jetties: grey concrete at the bath, weathered planks at the harbour
    if pier.any():
        i = np.nonzero(pier)[0]
        top = z[i] > np.median(z[i]) - 0.10
        for line, base in ((BATHING_JETTY, (190, 187, 179)), (SOUTH_JETTY, (190, 187, 179)), (None, (158, 151, 141))):
            if line is None:
                j = i; k = np.ones(len(i), bool); u = (0.88, 0.475); o0 = (300.0, 483.0); gap = 0.42
            else:
                a, b = np.array(line); u = (b - a) / np.hypot(*(b - a)); o0 = a; gap = 3.4
                k = np.abs((e[i] - a[0]) * -u[1] + (n[i] - a[1]) * u[0]) < 2.4
                k &= ((e[i] - a[0]) * u[0] + (n[i] - a[1]) * u[1] > -2) & ((e[i] - a[0]) * u[0] + (n[i] - a[1]) * u[1] < np.hypot(*(b - a)) + 2)
                j = i[k]
            if not len(j):
                continue
            s = (e[j] - o0[0]) * u[0] + (n[j] - o0[1]) * u[1]
            c = np.array(base, np.float32) * (1 + 0.05 * (_h(np.floor(s / gap)) - 0.5))[:, None]
            c[(s % gap) < 0.07] *= 0.80
            col[j] = np.where(top[k][:, None] if line is not None else top[:, None], c, c * 0.62)
            if line is not None:
                i, top = i[~k], top[~k]
                if not len(i):
                    break

    # shallow water over stones between the two bathing jetties
    if water.any():
        i = np.nonzero(water)[0]
        near = np.clip(_inside(e[i], n[i], np.array(SHELF, float)) / 3.0 + 0.55, 0, 1)
        out = np.clip(1.0 - _shore(e[i], n[i]) / 13.0, 0, 1)
        k = (near * out)[:, None] * (0.55 + 0.25 * noise(e[i] * 0.55, n[i] * 0.55))[:, None]
        col[i] = col[i] * (1 - k) + col[i] * np.array([1.62, 1.16, 0.90], np.float32) * k

    land = ~water & ~pier & (at(GROUNDS) > 0)
    concrete, asphalt = np.array([196, 191, 180], np.float32), np.array([126, 121, 121], np.float32)
    grain = noise(e * 2.1, n * 2.1)
    turf = np.empty((len(e), 3), np.float32)
    zero = np.zeros(len(e), np.float32)
    paint_turf(e + E0, n + N0, um, -up, np.where(land, 2, 0).astype(np.uint8), zero, np.ones(len(e), bool), zero, winter, turf)

    def lay(on, c, code, flat=True):
        on = on & land
        col[on] = c[on] if np.ndim(c) == 2 else c
        sf[on] = code; ob[on] = 0
        if flat:
            nrm[on] = (0, 0, 1)

    lay(land, turf, 1)
    slab = lambda poly, base, size, a: _slabs(e, n, poly, base, size, a, grain)
    lay(at(ASPHALT) > 0, asphalt * (0.97 + 0.07 * grain)[:, None], 6)
    pebble = _h(np.floor(e / 0.19) * 7.0 + np.floor(n / 0.15) * 131.0)
    q = np.array([184, 176, 162], np.float32) * (0.90 + 0.20 * pebble)[:, None]
    q[pebble > 0.90] = (206, 200, 190); q[pebble < 0.07] = (140, 130, 120)
    beach = at(SHINGLE) > 0
    wet = np.clip((z - LAKE) / 0.5, 0, 1)[:, None]
    lay(beach, q * (0.70 + 0.30 * wet), 7)
    lay(at(SLABS) > 0, slab(SLABS, concrete, 2.6, math.atan2(-14.4, 9.1)), 6)
    lay(at(SUN_TERRACE) > 0, slab(SUN_TERRACE, concrete * 0.98, 3.2, math.atan2(-14.4, 9.1)), 6)
    lay(at(SOUTH_PATH) > 0, slab(SOUTH_PATH, concrete * 0.97, 2.6, math.atan2(15.6, 19.9)), 6)
    lay(at(SAIL) > 0, slab(SAIL, concrete * 1.03, 2.6, math.atan2(2.5, 4.8)), 6)
    lay(at(PINGPONG) > 0, slab(PINGPONG, concrete * 0.95, 2.0, math.atan2(1.9, 2.5)), 6)
    lay(at(WALKWAY) > 0, slab(WALKWAY, concrete * 0.82, 1.2, math.atan2(-27.2, 14.9)), 6)
    lay(at(TERRACE) > 0, slab(TERRACE, concrete, 2.5, math.atan2(-27.2, 14.9)), 6)
    up_l, lo_l = np.array(REST[1]), np.array(REST[0])
    lay((lo_l[0] < _uv(e, n)[0]) & (_uv(e, n)[0] < 34.6) & (_uv(e, n)[1] > 9) & (_uv(e, n)[1] < 14.0), concrete * 1.02, 6)

    # the big pool: pale blue, white rim, broad steps into the shallow arm, seams of the floor and the rope across
    p = at(POOL)
    lay(p > -0.42, np.array([232, 234, 232], np.float32), 12)
    light = {"night": (34, 98, 120), "sunset": (92, 166, 186)}.get(preset, (122, 208, 222))
    swell = 0.5 + 0.5 * np.sin(1.3 * e + 0.8 * n + 1.6 * np.sin(0.9 * n - 0.5 * e))
    c = np.array(light, np.float32) + (swell * 9.0)[:, None]
    a, b = np.array(POOL_STEPS); u = (b - a) / np.hypot(*(b - a)); v = np.array([-u[1], u[0]])
    s = (e - a[0]) * v[0] + (n - a[1]) * v[1]
    r = (e - a[0]) * u[0] + (n - a[1]) * u[1]
    stair = (s > 0) & (s < 1.6) & (r > 0) & (r < np.hypot(*(b - a)))
    c[stair] *= (1.0 + 0.05 * (np.floor(s[stair] / 0.4) % 2) + 0.05)[:, None]
    corner = np.array(POOL[3])
    for tip, shade in (((292.9, 486.0), 0.93), ((302.7, 469.5), 0.93)):
        w = np.array(tip) - corner; w /= np.hypot(*w)
        near = np.abs((e - corner[0]) * w[1] - (n - corner[1]) * w[0]) < 0.10
        c[near] *= shade
    w = np.array([297.9, 477.8]) - corner; w /= np.hypot(*w)
    r = (e - corner[0]) * w[0] + (n - corner[1]) * w[1]
    rope = (np.abs((e - corner[0]) * w[1] - (n - corner[1]) * w[0]) < 0.11) & (r > 0)
    c[rope] = np.where(((r[rope] % 1.2) < 0.6)[:, None], (238, 240, 238), (216, 74, 62))
    cover = {"night": (24, 34, 46), "sunset": (92, 100, 116)}.get(preset, (96, 118, 126))
    if winter:
        c = np.repeat(np.array([cover], np.float32), len(e), 0)
    lay(p > 0, c, 12)
    ob[(p > 0) & land] = 259999

    # paddling pools on their apron of concrete
    lay(at(SPLASH_PAD) > 0, slab(SPLASH_PAD, concrete * 0.98, 2.4, math.atan2(6.7, 7.5)), 6)
    for basin in (SPLASH_UPPER, SPLASH_LOWER, SPLASH_RUN):
        p = at(basin)
        lay(p > -0.22, np.array([226, 220, 200], np.float32), 6)
        lay(p > 0, np.array([206, 194, 160], np.float32) * (0.96 + 0.06 * grain)[:, None] if winter else np.array(light, np.float32) * 1.04 + (swell * 8.0)[:, None], 6 if winter else 12)

    rgb[yy, xx] = np.clip(col, 0, 250); norm[yy, xx] = nrm; surf[yy, xx] = sf; obj[yy, xx] = ob


def _h(v):
    s = np.sin(np.asarray(v, np.float64) * 12.9898 + 4.137) * 43758.5453
    return (s - np.floor(s)).astype(np.float32)


def _shore(e, n):
    """Metres from the beach, roughly."""
    a, b = np.array((318.0, 453.0)), np.array((345.0, 420.0))
    u = (b - a) / np.hypot(*(b - a))
    return np.abs((e - a[0]) * -u[1] + (n - a[1]) * u[0])


def _slabs(e, n, poly, base, size, a, grain):
    """Concrete poured in fields, with joints."""
    o, c, s = np.array(poly[0]), math.cos(a), math.sin(a)
    u = (e - o[0]) * c + (n - o[1]) * s + 0.001
    v = -(e - o[0]) * s + (n - o[1]) * c + 0.001
    k = 0.975 + 0.05 * _h(np.floor(u / size) * 3.0 + np.floor(v / size) * 17.0) + 0.05 * (grain - 0.5)
    k = np.where(((u % size) < 0.07) | ((v % size) < 0.07), k * 0.86, k)
    return np.asarray(base, np.float32) * k[:, None].astype(np.float32)


# --- houses -------------------------------------------------------------------------------------------------------------
CONCRETE, PALE, SHELL = (188, 183, 173), (206, 202, 193), (148, 143, 136)
SLAT, GAP, GLASS, STEEL, TIMBER = (186, 136, 90), (96, 66, 46), (44, 60, 80), (206, 212, 220), (170, 128, 88)
RO, RU, RV = np.array((263.7, 431.0)), np.array((0.7475, 0.6643)), np.array((0.6643, -0.7475))      # restaurant: corner, along, across
REST = ((0.0, 12.6, 0.0, 13.9, 4), (12.6, 33.6, 0.0, 10.3, 7))                                     # u0, u1, v0, v1, shells
CO, CU, CV = np.array((260.0, 415.7)), np.array((0.6430, -0.7660)), np.array((0.7660, 0.6430))      # changing rooms
CHANGE = ((0.0, 10.5, 0.0, 5.2, 4), (10.5, 21.4, 0.0, 10.8, 4), (21.4, 31.6, 5.5, 11.0, 4), (31.6, 44.5, 5.5, 17.0, 5))


def _uv(e, n):
    return (e - RO[0]) * RU[0] + (n - RO[1]) * RU[1], (e - RO[0]) * RV[0] + (n - RO[1]) * RV[1]


class _Yard:
    """Short names for drawing in one straight frame."""

    def __init__(self, pen, o, u, v, z, oid):
        self.pen, self.o, self.u, self.v, self.z, self.oid = pen, o, u, v, z, oid

    def p(self, a, b, h):
        q = self.o + a * self.u + b * self.v
        return q[0] + E0, q[1] + N0, self.z + h

    def face(self, pts, rgb, nrm, **kw):
        a, b, c = nrm
        q = a * self.u + b * self.v
        self.pen.face([self.p(*k) for k in pts], rgb, (q[0], q[1], c), self.oid, **kw)

    def block(self, a0, a1, b0, b1, h0, h1, rgb, top=None, **kw):
        for s, a in ((-1, a0), (1, a1)):
            self.face([(a, b0, h0), (a, b1, h0), (a, b1, h1), (a, b0, h1)], rgb, (s, 0, 0), **kw)
        for s, b in ((-1, b0), (1, b1)):
            self.face([(a0, b, h0), (a1, b, h0), (a1, b, h1), (a0, b, h1)], rgb, (0, s, 0), **kw)
        self.face([(a0, b0, h1), (a1, b0, h1), (a1, b1, h1), (a0, b1, h1)], rgb if top is None else top, (0, 0, 1), **kw)

    def bar(self, a, b, w, rgb, **kw):
        self.pen.bar(self.p(*a), self.p(*b), w, rgb, self.oid, **kw)


def _slats(y, side, at, a0, a1, h0, h1):
    """Wall of horizontal larch battens; `side` is the axis the wall looks along, `at` its place there."""
    quad = (lambda s, t, l, h, off: (s, at + off, l + h)) if side == 1 else None
    put = lambda s, h, off: (s, at + off, h) if side == 1 else (at + off, s, h)
    nrm = (0, 1, 0) if side == 1 else (1, 0, 0)
    y.face([put(a0, h0, 0), put(a1, h0, 0), put(a1, h1, 0), put(a0, h1, 0)], GAP, nrm)
    k = max(1, round((h1 - h0) / 0.24))
    for i in range(k):
        b = h0 + (h1 - h0) * i / k
        y.face([put(a0, b + 0.05, 0.03), put(a1, b + 0.05, 0.03), put(a1, b + (h1 - h0) / k, 0.03), put(a0, b + (h1 - h0) / k, 0.03)],
               np.array(SLAT) * (0.94 + 0.10 * float(_h(i * 3.7 + a0))), nrm, bias=0.03, cast=False)


def _shells(y, u0, u1, v0, v1, count, low=2.75, rise=0.85, over=0.9):
    """Row of concrete shells that hang between ridges, a strip of glass on every ridge."""
    pitch = (u1 - u0) / count
    curve = lambda t: low + rise * (2 * t - 1) ** 2
    parts = 8
    for i in range(count):
        a = u0 + i * pitch
        for j in range(parts):
            t0, t1 = j / parts, (j + 1) / parts
            p0, p1, z0, z1 = a + t0 * pitch, a + t1 * pitch, curve(t0), curve(t1)
            tone = np.array(SHELL) * (0.90 + 0.14 * abs(t0 + t1 - 1)) * (0.97 + 0.06 * float(_h(i * 5.0 + u0)))      # rain leaves the hollow darker
            y.face([(p0, v0 - over, z0), (p1, v0 - over, z1), (p1, v1 + over, z1), (p0, v1 + over, z0)], tone, (z0 - z1, 0, p1 - p0), mat=8)
            for v, s in ((v1 + over, 1), (v0 - over, -1)):
                y.face([(p0, v, z0 - 0.17), (p1, v, z1 - 0.17), (p1, v, z1 + 0.02), (p0, v, z0 + 0.02)], PALE, (0, s, 0), bias=0.02)
    top = low + rise
    for i in range(count + 1):
        a = u0 + i * pitch
        y.block(a - 0.16, a + 0.16, v0 - over + 0.1, v1 + over - 0.1, top - 0.10, top + 0.07, (150, 156, 162), top=(214, 224, 230), mat=8)
    for s, a in ((-1, u0), (1, u1)):                                 # end beams
        y.face([(a + s * 0.17, v0 - over, top - 0.34), (a + s * 0.17, v1 + over, top - 0.34), (a + s * 0.17, v1 + over, top + 0.05), (a + s * 0.17, v0 - over, top + 0.05)],
               PALE, (s, 0, 0), bias=0.02)


def _under(y, u0, u1, v0, v1, count, low=2.75, rise=0.85):
    """The walls below: a dark band that follows the waves, down to the head of the battens."""
    y.block(u0 + 0.05, u1 - 0.05, v0, v1, 0.0, low - 0.1, (58, 56, 56), mat=7)
    pitch = (u1 - u0) / count
    curve = lambda t: low + rise * (2 * t - 1) ** 2 - 0.12
    for i in range(count):
        for j in range(8):
            a, b = u0 + (i + j / 8) * pitch, u0 + (i + (j + 1) / 8) * pitch
            for v, k in ((v1, 1), (v0, -1)):
                y.face([(a, v, low - 0.15), (b, v, low - 0.15), (b, v, curve((j + 1) / 8)), (a, v, curve(j / 8))], (58, 56, 56), (0, k, 0), mat=7)
    for u, k in ((u0 + 0.05, -1), (u1 - 0.05, 1)):
        y.face([(u, v0, low - 0.15), (u, v1, low - 0.15), (u, v1, low + rise - 0.2), (u, v0, low + rise - 0.2)], (70, 67, 66), (k, 0, 0), mat=7)


def _restaurant(pen, z):
    y = _Yard(pen, RO, RU, RV, z, 254101)
    for u0, u1, v0, v1, k in REST:
        _under(y, u0, u1, v0, v1, k)
        _shells(y, u0, u1, v0, v1, k)
    lo, up = REST
    _slats(y, 1, lo[3], lo[0] + 0.2, 6.0, 0.0, 2.35)                 # towards the path: battens, the hatch, columns
    y.face([(6.3, lo[3] + 0.02, 0.95), (12.3, lo[3] + 0.02, 0.95), (12.3, lo[3] + 0.02, 2.35), (6.3, lo[3] + 0.02, 2.35)], GLASS, (0, 1, 0), bias=0.03, mat=10)
    _slats(y, 1, lo[3], 6.3, 12.4, 0.0, 0.95)
    _slats(y, 0, lo[1], up[3], lo[3], 0.0, 2.35)
    pitch = (up[1] - up[0]) / up[4]
    for i in range(up[4]):                                           # the glazed dining room behind the terrace
        a = up[0] + i * pitch
        if i == 0:
            _slats(y, 1, up[3], a + 0.1, a + pitch, 0.0, 2.45)
            continue
        y.face([(a + 0.12, up[3] + 0.02, 0.08), (a + pitch - 0.12, up[3] + 0.02, 0.08), (a + pitch - 0.12, up[3] + 0.02, 2.5), (a + 0.12, up[3] + 0.02, 2.5)], GLASS, (0, 1, 0), bias=0.03, mat=10)
        for t in (0.33, 0.67):
            y.bar((a + pitch * t, up[3] + 0.05, 0.08), (a + pitch * t, up[3] + 0.05, 2.5), 0.07, (66, 70, 76), cast=False)
    for t0, t1 in ((0.3, 3.3), (3.5, 6.8), (7.0, 10.1)):              # gable towards the lake
        y.face([(up[1] + 0.02, t0, 0.08), (up[1] + 0.02, t1, 0.08), (up[1] + 0.02, t1, 2.5), (up[1] + 0.02, t0, 2.5)], GLASS, (1, 0, 0), bias=0.03, mat=10)
        y.bar((up[1] + 0.05, (t0 + t1) / 2, 0.08), (up[1] + 0.05, (t0 + t1) / 2, 2.5), 0.07, (66, 70, 76), cast=False)
    for i in range(up[4] + 1):
        a = up[0] + i * pitch
        y.block(a - 0.14, a + 0.14, up[3] + 0.5, up[3] + 0.78, 0.0, 2.95, CONCRETE)
    if not pen.winter:                                               # white awnings, parasols and tables of the terrace
        for i in range(1, up[4]):
            a = up[0] + i * pitch
            y.face([(a + 0.08, up[3] + 0.8, 2.72), (a + pitch - 0.08, up[3] + 0.8, 2.72), (a + pitch - 0.08, up[3] + 3.0, 2.38), (a + 0.08, up[3] + 3.0, 2.38)],
                   (240, 240, 236), (0, 0.15, 1), bias=0.01)
        for a in (up[1] + 2.0, up[1] + 5.0):
            for b in (1.6, 5.0):
                e, n, _ = y.p(a, b, 0)
                pen.table(e, n, z, (196, 194, 188), 254140)
                pen.parasol(e + 0.3, n + 0.5, z, 1.5, (244, 244, 240), (236, 236, 231), 254140, h=2.25, sides=4, turn=0.73)
    # the two small shells between the restaurant and the changing rooms
    q = _Yard(pen, np.array((264.8, 419.2)), np.array((0.74, -0.67)), np.array((0.67, 0.74)), z - 0.1, 254102)
    _under(q, 0.0, 5.0, 0.2, 5.0, 2, 2.35, 0.7)
    _shells(q, 0.0, 5.0, 0.2, 5.0, 2, 2.35, 0.7, 0.4)


def _changing_rooms(pen, z):
    y = _Yard(pen, CO, CU, CV, z, 254103)
    for u0, u1, v0, v1, k in CHANGE:
        _under(y, u0, u1, v0, v1, k)
        _shells(y, u0, u1, v0, v1, k, over=0.7)
        pitch = (u1 - u0) / k
        for i in range(k):
            a = u0 + i * pitch
            _slats(y, 1, v1, a + 0.15, a + pitch - 0.15, 0.0, 2.3)
            y.block(a - 0.13, a + 0.13, v1, v1 + 0.12, 0.0, 2.8, CONCRETE)
    last = CHANGE[-1]
    _slats(y, 0, last[1], last[2] + 0.2, last[3] - 0.2, 0.0, 2.3)
    for (_, u1, _, v1, _), (_, _, _, w1, _) in zip(CHANGE, CHANGE[1:]):
        if w1 < v1:
            _slats(y, 0, u1, w1, v1, 0.0, 2.3)


def _boathouse(pen):
    """Boathouse of the sailing school in the water: white, open boat bays, a ribbon of windows, a timber deck as roof."""
    P = np.array([(300.0, 505.2), (309.7, 501.5), (312.8, 496.0), (310.0, 491.2), (303.2, 487.5), (301.2, 490.8), (295.0, 495.8)])
    z0, z1, oid, white = LAKE - 0.1, LAKE + 3.7, 254104, (232, 232, 228)
    c = P.mean(0)
    for i in range(len(P)):
        a, b = P[i], P[(i + 1) % len(P)]
        u = (b - a) / np.hypot(*(b - a)); nn = np.array([u[1], -u[0]]); ln = np.hypot(*(b - a))
        if nn @ ((a + b) / 2 - c) < 0:
            nn = -nn
        q = lambda s, h, off=0.0: (*(a + u * s + nn * off + (E0, N0)), h)
        wall = lambda s0, s1, h0, h1, rgb, bias=0.0, mat=7, cast=False: pen.face([q(s0, h0), q(s1, h0), q(s1, h1), q(s0, h1)], rgb, (*nn, 0), oid, mat, bias, cast)
        wall(0, ln, z0, z1, white, cast=True)
        if i == 0:                                                   # two bays towards the lake
            for s0, s1 in ((0.6, ln / 2 - 0.25), (ln / 2 + 0.25, ln - 0.6)):
                wall(s0, s1, z0, z0 + 2.75, (38, 48, 58), 0.03)
        elif i in (1, 2, 3):
            wall(0.35, ln - 0.35, z0 + 1.55, z0 + 2.75, GLASS, 0.03, 10)
            for s in np.arange(0.35, ln, (ln - 0.7) / max(2, round(ln / 1.3))):
                pen.bar(q(s, z0 + 1.55, 0.02), q(s, z0 + 2.75, 0.02), 0.09, white, oid, 7, cast=False)
    pen.face([(*(p + (E0, N0)), z1) for p in P], (226, 226, 222), (0, 0, 1), oid, 8)
    inner = c + (P - c) * 0.93
    pen.face([(*(p + (E0, N0)), z1) for p in inner], (186, 130, 92), (0, 0, 1), oid, bias=0.02, cast=False)
    u = np.array((0.62, -0.785))
    for s in np.arange(-9, 9, 0.6):                                  # boards
        v = np.array((-u[1], u[0]))
        hits = []
        for a, b in zip(inner, np.roll(inner, -1, 0)):
            fa, fb = (a - c) @ v - s, (b - c) @ v - s
            if fa * fb < 0:
                hits.append(a + (b - a) * fa / (fa - fb))
        if len(hits) == 2:
            pen.bar((*(hits[0] + (E0, N0)), z1 - 0.01), (*(hits[1] + (E0, N0)), z1 - 0.01), 0.05, (152, 102, 70), oid, cast=False)
    for a, b in zip(P, np.roll(P, -1, 0)):
        _rail(pen, a, b, z1, STEEL, 244981, wires=2)
    pen.box((309.0 + E0, 496.0 + N0), (0.50, 0.866), 2.0, 1.6, z1, z1 + 0.12, white, oid)
    deck = [(286.2, 498.2), (290.0, 501.2), (294.8, 498.0), (293.5, 493.7), (290.5, 492.0)]
    pen.face([(e + E0, n + N0, LAKE + 1.35) for e, n in deck], (196, 146, 102), (0, 0, 1), 254105)
    for (a, b), (c1, d1) in zip(deck, deck[1:] + deck[:1]):
        m = np.array([d1 - b, a - c1]); mid = np.array([(a + c1) / 2 - 291, (b + d1) / 2 - 497])
        m = m if m @ mid > 0 else -m
        pen.face([(a + E0, b + N0, LAKE + 1.05), (c1 + E0, d1 + N0, LAKE + 1.05), (c1 + E0, d1 + N0, LAKE + 1.35), (a + E0, b + N0, LAKE + 1.35)], (128, 92, 62), (*m, 0), 254105)


def _rail(pen, a, b, z, rgb, oid, h=1.0, every=1.8, wires=1, w=0.06):
    a, b = np.asarray(a, float), np.asarray(b, float)
    k = max(1, round(np.hypot(*(b - a)) / every))
    P = [a + (b - a) * i / k + (E0, N0) for i in range(k + 1)]
    for p in P:
        pen.bar((*p, z), (*p, z + h), w, rgb, oid)
    for i in range(wires + 1):
        q = z + h * (1 - i / (wires + 1))
        pen.bar((*P[0], q), (*P[-1], q), w, rgb, oid)


# --- in and at the lake -------------------------------------------------------------------------------------------------
PLATFORM = np.array((350.56, 466.7))                                 # its western corner
PD, PP = np.array((0.5133, -0.8582)), np.array((0.8582, 0.5133))     # along the edge that faces the bath, and out into the lake
DECK = LAKE + 0.62
TOP = LAKE + 3.02                                                    # upper board above the water


def _diving_platform(pen):
    """Concrete platform on posts with the 3 m board on a wedge of concrete and the low board beside it."""
    oid, side, top = 254110, (166, 161, 151), (204, 200, 190)
    y = _Yard(pen, PLATFORM, PD, PP, 0.0, oid)
    for a in (0.7, 2.5, 4.3):
        for b in (0.7, 4.3):
            y.block(a - 0.16, a + 0.16, b - 0.16, b + 0.16, LAKE - 0.4, DECK - 0.2, (92, 96, 96))
    y.block(0.0, 5.0, 0.0, 5.0, DECK - 0.32, DECK, side, top=top)
    for t in (1.25, 2.5, 3.75):
        y.bar((t, 0.05, DECK), (t, 4.95, DECK), 0.03, (178, 173, 163), cast=False)
    # low board, from the middle of the platform out over its southern edge
    for a in (2.0, 3.9):
        y.block(a - 0.10, a + 0.10, 0.55, 1.15, DECK, DECK + 0.30, (150, 156, 162))
    y.block(1.8, 6.9, 0.60, 1.10, DECK + 0.30, DECK + 0.38, (176, 184, 192), top=(238, 240, 240))
    for b in (0.38, 1.34):
        for a in (2.6, 3.8, 5.0):
            y.bar((a, b, DECK), (a, b, DECK + 1.25), 0.05, STEEL)
        for h in (0.65, 1.25):
            y.bar((2.6, b, DECK + h), (5.0, b, DECK + h), 0.05, STEEL)
    # the tower: s runs along the upper board, which looks almost due north
    foot = PLATFORM + 3.15 * PD + 2.75 * PP
    su = np.array((-0.196, 0.9806)); sv = np.array((0.9806, 0.196))
    t = _Yard(pen, foot, su, sv, 0.0, oid)
    w = 0.17
    wedge = [(1.72, DECK), (2.50, DECK), (3.25, TOP - 0.24), (1.72, TOP - 0.24)]
    for s in (-1, 1):
        t.face([(a, s * w, h) for a, h in wedge], side, (0, s, 0))
    for (a0, h0), (a1, h1), nn in ((wedge[1], wedge[2], (1.9, 0, -0.62)), (wedge[3], wedge[0], (-1, 0, 0))):
        t.face([(a0, -w, h0), (a0, w, h0), (a1, w, h1), (a1, -w, h1)], side, nn)
    t.block(0.80, 1.08, -w, w, DECK, TOP - 0.24, side)
    t.block(0.0, 3.45, -0.52, 0.52, TOP - 0.24, TOP - 0.06, (176, 171, 161), top=(210, 206, 196))
    t.block(1.0, 5.15, -0.25, 0.25, TOP - 0.02, TOP + 0.06, (150, 160, 170), top=(240, 242, 242))
    for b in (-0.52, 0.52):
        for a in (0.05, 1.15, 2.3, 3.4):
            t.bar((a, b, TOP - 0.06), (a, b, TOP + 1.0), 0.05, STEEL)
        for h in (0.48, 1.0):
            t.bar((0.05, b, TOP + h), (3.4, b, TOP + h), 0.05, STEEL)
    for b in (-0.33, 0.33):                                          # steep steps up
        t.bar((-0.95, b, DECK), (0.05, b, TOP), 0.07, STEEL)
        t.bar((-0.95, b, DECK + 0.9), (0.05, b, TOP + 1.0), 0.05, STEEL)
        t.bar((-0.95, b, DECK), (-0.95, b, DECK + 0.9), 0.05, STEEL)
    for i in range(1, 9):
        a = -0.95 + i / 9
        t.bar((a, -0.33, DECK + (TOP - DECK) * i / 9), (a, 0.33, DECK + (TOP - DECK) * i / 9), 0.07, (176, 184, 192))
    for a, b, da, db in ((0.0, 1.6, -1, 0), (5.0, 4.0, 1, 0)):         # ladders out of the water
        for k in (-0.24, 0.24):
            q = (a + da * 0.12, b + k)
            y.bar((*q, LAKE - 0.2), (*q, DECK + 0.85), 0.06, STEEL)
            y.bar((*q, DECK + 0.85), (a - da * 0.35, b + k, DECK + 0.85), 0.06, STEEL)
        for h in (0.05, 0.3):
            y.bar((a + da * 0.12, b - 0.24, LAKE + h), (a + da * 0.12, b + 0.24, LAKE + h), 0.06, STEEL)
    y.pen.box((*(PLATFORM + 0.5 * PD + 3.9 * PP + (E0, N0)),), tuple(PD), 0.22, 0.36, DECK, DECK + 0.42, (236, 188, 40), oid)


def _slide(pen, z):
    """Slide of stainless steel: a tower with a ladder on the lawn, two bends, the end just over the water."""
    line = _curve(SLIDE, 6)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))]); s /= s[-1]
    top = z + 2.35
    h = top + (LAKE + 0.25 - top) * (0.93 * s + 0.07 * np.sin(s * math.pi / 2)) * np.where(s > 0.9, 1.0, 1.0)
    h = np.maximum(h, LAKE + 0.22)
    t = np.gradient(line, axis=0); t /= np.hypot(*t.T)[:, None]
    v = np.stack([-t[:, 1], t[:, 0]], 1) * 0.34
    P = line + (E0, N0); oid = 254111
    for i in range(len(P) - 1):
        a, b, va, vb = P[i], P[i + 1], v[i], v[i + 1]
        pen.face([(*(a - va), h[i]), (*(b - vb), h[i + 1]), (*(b + vb), h[i + 1]), (*(a + va), h[i])], (196, 203, 210), (0, 0, 1), oid)
        for k in (-1, 1):
            o0, o1 = a + k * va * 1.12, b + k * vb * 1.12
            q = [(*o0, h[i] - 0.10), (*o1, h[i + 1] - 0.10), (*o1, h[i + 1] + 0.34), (*o0, h[i] + 0.34)]
            pen.face(q, (168, 177, 188), (*(k * va), 0), oid)
            pen.face(q, (150, 159, 170), (*(-k * va), 0), oid)
            pen.bar(q[3], q[2], 0.07, (232, 236, 240), oid, cast=False)
    for i in (9, 20, 32, 42):
        if h[i] > LAKE + 0.5:
            pen.bar((*P[i], LAKE - 0.4), (*P[i], h[i]), 0.13, (150, 158, 166), oid)
    a = P[0]; u = -t[0]; w = np.array((-u[1], u[0]))
    pen.box(tuple(a + u * 0.5), tuple(u), 0.5, 0.45, top - 0.08, top, (170, 178, 188), oid)
    for p, q in ((0.0, 0.45), (0.0, -0.45), (1.0, 0.45), (1.0, -0.45)):
        c = a + u * p + w * q
        pen.bar((*c, z - 0.1), (*c, top + 1.0), 0.08, STEEL, oid)
    for q in (0.45, -0.45):
        for k in (0.5, 1.0):
            pen.bar((*(a + w * q), top + k), (*(a + u + w * q), top + k), 0.06, STEEL, oid)
        pen.bar((*(a + u * 1.0 + w * q * 0.7), top), (*(a + u * 1.9 + w * q * 0.7), z), 0.08, STEEL, oid)
    for i in range(1, 8):
        c = a + u * (1.0 + 0.9 * i / 8)
        pen.bar((*(c - w * 0.31), top + (z - top) * i / 8), (*(c + w * 0.31), top + (z - top) * i / 8), 0.07, (184, 192, 200), oid)


def _rock(pen, e, n, z, r, seed, oid=254112, h=0.72):
    """Rounded boulder."""
    q = lambda k: float(_h(seed * 7.31 + k * 1.93))
    tone = ((158, 134, 120), (146, 140, 132), (134, 122, 114), (170, 158, 144))[int(q(90) * 4)]
    ang = np.arange(8) / 8 * 2 * math.pi + q(1)
    rad = np.array([r * (0.82 + 0.34 * q(i + 2)) for i in range(8)])
    c = np.array((e + E0, n + N0))
    rings = [[(c[0] + math.cos(a) * d * f, c[1] + math.sin(a) * d * f * 0.86, z + g * r * h * 1.5) for a, d in zip(ang, rad)] for f, g in ((1.0, -0.25), (0.98, 0.25), (0.74, 0.62), (0.36, 0.78))]
    for low, high in zip(rings, rings[1:]):
        for i in range(8):
            j = (i + 1) % 8
            p = np.array([low[i], low[j], high[j], high[i]])
            nn = np.cross(p[2] - p[0], p[3] - p[1]); mid = p.mean(0) - (*c, z - 0.2)
            pen.face(p, np.array(tone) * (0.94 + 0.12 * q(i + 20)), nn if nn @ mid > 0 else -nn, oid)
    pen.face(rings[-1], tone, (0, 0, 1), oid)


def _steps(pen, z):
    """Broad concrete steps from the terrace down into the lake."""
    a, b, c, d = (np.array(p) for p in STEPS)
    k = 6
    for i in range(k):
        t0, t1 = i / k, (i + 1) / k
        h = z - (z - LAKE + 0.12) * (i + 0.6) / k
        q = [a + (c - a) * t0, b + (d - b) * t0, b + (d - b) * t1, a + (c - a) * t1]
        out = np.array(((d - b)[0], (d - b)[1]))
        pen.face([(*(p + (E0, N0)), h) for p in q], np.array((202, 198, 188)) * (1.0 if i < k - 1 else 0.72), (0, 0, 1), 254113, bias=0.05)
        pen.face([(*(q[2] + (E0, N0)), h - 0.3), (*(q[3] + (E0, N0)), h - 0.3), (*(q[3] + (E0, N0)), h), (*(q[2] + (E0, N0)), h)], (146, 142, 133), (*out, 0), 254113, bias=0.05)
    m = (b + d) / 2
    for s in (0.0, 0.5):
        p, q = a + (b - a) * (0.25 + s), c + (d - c) * (0.25 + s)
        pen.bar((*(p + (E0, N0)), z), (*(p + (E0, N0)), z + 0.9), 0.06, STEEL, 254113)
        pen.bar((*(q + (E0, N0)), LAKE), (*(q + (E0, N0)), LAKE + 0.95), 0.06, STEEL, 254113)
        pen.bar((*(p + (E0, N0)), z + 0.9), (*(q + (E0, N0)), LAKE + 0.95), 0.06, STEEL, 254113)


def _posts(pen):
    """Red posts with a rope: the border of the shallow water."""
    a, b = np.array((323.8, 469.4)), np.array((347.0, 429.0))
    k = 13
    P = [a + (b - a) * i / k + (E0, N0) for i in range(1, k)]
    for p in P:
        pen.bar((*p, LAKE - 0.4), (*p, LAKE + 1.0), 0.17, (206, 58, 48), 244982)
        pen.bar((*p, LAKE + 0.78), (*p, LAKE + 0.88), 0.18, (240, 238, 232), 244982, cast=False)
    for p, q in zip(P, P[1:]):
        m = (p + q) / 2
        pen.bar((*p, LAKE + 0.62), (*m, LAKE + 0.34), 0.05, (196, 176, 120), 244982, cast=False)
        pen.bar((*m, LAKE + 0.34), (*q, LAKE + 0.62), 0.05, (196, 176, 120), 244982, cast=False)


def _ladder(pen, e, n, out, z, oid=244983):
    out = np.array(out) / np.hypot(*out); w = np.array((-out[1], out[0])) * 0.26
    p = np.array((e + E0, n + N0)) + out * 0.10
    for s in (-1, 1):
        pen.bar((*(p + s * w), LAKE - 0.2), (*(p + s * w), z + 0.85), 0.07, STEEL, oid)
        pen.bar((*(p + s * w), z + 0.85), (*(p + s * w - out * 0.5), z + 0.85), 0.07, STEEL, oid)
    for h in (LAKE + 0.1, LAKE + 0.4, LAKE + 0.7):
        pen.bar((*(p - w), h), (*(p + w), h), 0.07, STEEL, oid)


def _playground(pen, z):
    """Climbing house of timber with a shingled roof, a bridge and a green slide."""
    y = _Yard(pen, np.array((319.4, 384.4)), np.array((0.766, -0.643)), np.array((0.643, 0.766)), z, 254120)
    for a in (0.0, 1.7):
        for b in (0.0, 1.7):
            y.block(a - 0.07, a + 0.07, b - 0.07, b + 0.07, 0.0, 2.75, (134, 98, 66))
    y.block(-0.1, 1.8, -0.1, 1.8, 1.10, 1.22, (150, 110, 74))
    for b in (-0.06, 1.76):
        for h in (1.5, 1.85):
            y.bar((0, b, h), (1.7, b, h), 0.10, (150, 110, 74))
    for s in (-1, 1):                                                 # roof
        y.face([(-0.35, 0.85, 3.5), (2.05, 0.85, 3.5), (2.05, 0.85 + s * 1.35, 2.5), (-0.35, 0.85 + s * 1.35, 2.5)], (152, 112, 76), (0, s * 1.0, 1.35))
    y.face([(1.75, -0.2, 2.7), (1.75, 1.9, 2.7), (1.75, 0.85, 3.42)], (120, 88, 60), (1, 0, 0))
    for i in range(9):                                                # bridge to the second tower
        y.block(1.95 + i * 0.32, 2.17 + i * 0.32, 0.35, 1.35, 1.08 - 0.10 * math.sin(i / 8 * math.pi), 1.16 - 0.10 * math.sin(i / 8 * math.pi), (160, 120, 82))
    for b in (0.3, 1.4):
        y.bar((1.8, b, 1.9), (4.9, b, 1.9), 0.07, (150, 110, 74))
        for a in (4.9, 5.9):
            y.block(a - 0.07, a + 0.07, b - 0.07, b + 0.07, 0.0, 2.1, (134, 98, 66))
    y.block(4.8, 6.0, 0.2, 1.5, 1.10, 1.20, (150, 110, 74))
    y.face([(6.0, 0.5, 1.2), (6.0, 1.2, 1.2), (8.3, 1.2, 0.25), (8.3, 0.5, 0.25)], (104, 206, 60), (0.4, 0, 1))
    for b in (0.5, 1.2):
        y.face([(6.0, b, 1.2), (8.3, b, 0.25), (8.3, b, 0.45), (6.0, b, 1.42)], (72, 168, 44), (0, 1 if b > 1 else -1, 0))


def _table_tennis(pen, e, n, z, a):
    pen.on(e + E0, n + N0, z, a)
    for x in (-0.8, 0.8):
        pen._block(x - 0.08, x + 0.08, -0.55, 0.55, 0.0, 0.7, (150, 148, 142), 254121)
    pen._block(-1.37, 1.37, -0.76, 0.76, 0.70, 0.77, (58, 128, 84), 254121, top=(74, 154, 100))
    pen.loc([(-0.03, -0.8, 0.77), (-0.03, 0.8, 0.77), (-0.03, 0.8, 0.93), (-0.03, -0.8, 0.93)], (232, 236, 236), (-1, 0, 0), 254121)
    pen.loc([(0.03, -0.8, 0.77), (0.03, 0.8, 0.77), (0.03, 0.8, 0.93), (0.03, -0.8, 0.93)], (232, 236, 236), (1, 0, 0), 254121)
    pen.loc([(-1.34, -0.02, 0.775), (1.34, -0.02, 0.775), (1.34, 0.02, 0.775), (-1.34, 0.02, 0.775)], (232, 236, 236), (0, 0, 1), 254121, bias=0.02, cast=False)


def build(scene, pen) -> None:
    """Everything that stands on the ground of the bath and in the water in front of it."""
    if not pen.seen(E0 + 312.0, N0 + 445.0, 407.0, 125.0):
        return
    from .config import E_MIN, N_MAX

    dem = lambda e, n: float(scene.dem[int((N_MAX - N0 - n) * 2), int((E0 + e - E_MIN) * 2)])
    _restaurant(pen, 407.66)
    _changing_rooms(pen, 407.75)
    _boathouse(pen)
    _diving_platform(pen)
    _slide(pen, dem(321.6, 442.6))
    _steps(pen, 407.30)
    _posts(pen)
    for i, (e, n, r) in enumerate(BOULDERS):
        _rock(pen, e, n, max(LAKE, dem(e, n)), r, i)
    for i, (e, n) in enumerate(MOLE):
        for k in range(2):
            _rock(pen, e + 0.9 * (float(_h(i * 3 + k)) - 0.5), n + 0.9 * (float(_h(i * 5 + k + 9)) - 0.5), LAKE + 0.15, 0.62 + 0.30 * float(_h(i * 9 + k)), 40 + i * 2 + k)
    _ladder(pen, 331.4, 475.0, (0.883, 0.469), LAKE + 0.95)
    # railing between the pool and the lake, benches of timber along it
    a, b = np.array(TERRACE[0]), np.array(TERRACE[1])
    z = dem(301, 478)
    zt = TERRACE_Z
    _rail(pen, a, b, zt, (222, 226, 228), 244984, h=1.05, wires=2)
    _rail(pen, TERRACE[8], TERRACE[0], zt, (222, 226, 228), 244984, h=1.05, wires=2)
    u = (b - a) / np.hypot(*(b - a)); v = np.array((-u[1], u[0]))
    v = v if v @ (np.array(POOL).mean(0) - a) > 0 else -v
    for s in (3.2, 7.6, 12.0, 17.6, 22.0, 26.6):
        c = a + u * s + v * 0.75 + (E0, N0)
        pen.box(tuple(c), tuple(u), 1.25, 0.32, zt, zt + 0.45, (146, 96, 66), 254130, top=(172, 118, 82))
    if not pen.winter:
        for s in (5.4, 9.8, 14.6, 19.8, 24.4, 28.4):
            c = a + u * s + v * 1.3 + (E0, N0)
            pen.parasol(c[0], c[1], zt, 1.35, (246, 246, 242), (238, 238, 233), 254131, h=2.1, sides=8)
    # low white walls and planters on the landward side of the pool, two boulders by the inner corner
    for p, q in (((289.6, 462.6), (294.3, 455.8)), ((294.6, 455.7), (299.0, 458.4)), ((301.9, 460.2), (306.1, 462.2))):
        pen.wall(p[0] + E0, p[1] + N0, q[0] + E0, q[1] + N0, zt, zt, 0.75, 0.28, (226, 224, 216), 254132)
    pen.box((304.2 + E0, 461.8 + N0), (0.9, 0.44), 1.9, 0.35, zt, zt + 0.5, (150, 146, 138), 254132, top=(86, 126, 58))
    _rock(pen, 286.2, 467.8, zt, 0.8, 3); _rock(pen, 289.0, 467.3, zt, 0.75, 6)
    # the big white sail by the steps
    zs = 407.4
    Q = [np.array(p) for p in SAIL]
    for p in Q:
        pen.bar((p[0] + E0, p[1] + N0, zs), (p[0] + E0, p[1] + N0, zs + 3.3), 0.11, (226, 228, 230), 254133)
    if not pen.winter:
        c = sum(Q) / 4
        for i in range(4):
            p, q = Q[i], Q[(i + 1) % 4]
            hp, hq = 3.2 if i % 2 else 2.75, 3.2 if (i + 1) % 2 else 2.75
            nn = np.cross((*(q - p), hq - hp), (*(c - p), 3.05 - hp))
            pen.face([(*(p + (E0, N0)), zs + hp), (*(q + (E0, N0)), zs + hq), (*(c + (E0, N0)), zs + 3.05)], (246, 246, 243), nn if nn[2] > 0 else -nn, 254133)
        for k, (e, n) in enumerate(((306.0, 456.6), (308.4, 455.4), (306.6, 453.6))):
            pen.table(e + E0, n + N0, zs, (206, 204, 198), 254134)
    # sun terrace: two raised blocks, two timber decks, the long timber lounger
    tu = np.array((0.487, -0.873))
    zt2 = dem(345, 408)
    for e, n in ((339.8, 414.0), (349.0, 401.9)):
        pen.box((e + E0, n + N0), tuple(tu), 1.25, 1.2, zt2 - 0.1, zt2 + 0.42, (176, 172, 163), 254135, top=(208, 204, 195))
    for e, n in ((346.4, 415.7), (350.2, 408.3)):
        pen.box((e + E0, n + N0), tuple(tu), 2.1, 1.7, zt2 - 0.6, zt2 + 0.30, (150, 104, 74), 254136, top=(182, 130, 94))
        v = np.array((-tu[1], tu[0]))
        for s in np.arange(-1.4, 1.5, 0.35):
            c = np.array((e + E0, n + N0)) + v * s
            pen.bar((*(c - tu * 2.05), zt2 + 0.29), (*(c + tu * 2.05), zt2 + 0.29), 0.04, (146, 100, 70), 254136, cast=False)
    pen.box((349.6 + E0, 397.5 + N0), (0.86, 0.51), 2.9, 0.42, zt2 - 0.1, zt2 + 0.45, (156, 84, 60), 254136, top=(190, 108, 78))
    if not pen.winter:
        for e, n in ((343.4, 411.8), (346.8, 405.6), (350.6, 404.0), (343.0, 401.4), (338.8, 416.6), (347.6, 395.4)):
            pen.parasol(e + E0, n + N0, zt2, 1.45, (246, 246, 242), (238, 238, 233), 254137, h=2.15, sides=8)
        for e, n, turn in ((325.6, 432.4, 0.2), (328.0, 428.2, 0.4), (330.3, 424.2, 0.3), (333.0, 419.6, 0.2)):
            pen.parasol(e + 1.6 + E0, n + 0.9 + N0, dem(e, n), 1.3, (246, 246, 242), (238, 238, 233), 254137, h=2.1, sides=8, turn=turn)
    # paddling pools: a low wall between the basins, a mushroom that rains
    zp = dem(305, 380)
    pen.wall(301.2 + E0, 383.2 + N0, 304.9 + E0, 379.4 + N0, zp, zp, 0.35, 0.2, (226, 220, 200), 254138)
    pen.bar((305.6 + E0, 383.4 + N0, zp), (305.6 + E0, 383.4 + N0, zp + 1.7), 0.12, (232, 232, 228), 254138)
    ring = [(305.6 + E0 + math.cos(a) * 0.75, 383.4 + N0 + math.sin(a) * 0.75, zp + 1.6) for a in np.arange(10) / 10 * 2 * math.pi]
    for p, q in zip(ring, ring[1:] + ring[:1]):
        m = np.array(((p[0] + q[0]) / 2 - 305.6 - E0, (p[1] + q[1]) / 2 - 383.4 - N0))
        pen.face([p, q, (305.6 + E0, 383.4 + N0, zp + 2.0)], (214, 66, 56), (*(m * 0.5), 0.75), 254138)
    _playground(pen, dem(321, 384))
    _table_tennis(pen, 303.3, 400.4, dem(303.3, 400.4), 0.65); _table_tennis(pen, 300.9, 398.0 + 0.4, dem(301, 398.4), 0.65)
    # volleyball net on the upper lawn
    if not pen.winter:
        c, w = np.array((269.0 + E0, 465.5 + N0)), np.array((0.84, 0.542))
        zv = dem(269.0, 465.5)
        p, q = c - w * 4.7, c + w * 4.7
        for k in (p, q):
            pen.bar((*k, zv - 0.1), (*k, zv + 2.45), 0.10, (72, 92, 140), 244985)
        for h in np.arange(1.45, 2.45, 0.2):
            pen.bar((*p, zv + h), (*q, zv + h), 0.03, (120, 122, 122), 244985, cast=False)
        for t in np.linspace(0, 1, 24):
            m = p + (q - p) * t
            pen.bar((*m, zv + 1.45), (*m, zv + 2.4), 0.03, (120, 122, 122), 244985, cast=False)
        pen.bar((*p, zv + 2.42), (*q, zv + 2.42), 0.09, (240, 240, 236), 244985)
    # shower on the terrace edge
    f = (338.4 + E0, 404.6 + N0, dem(338.4, 404.6))
    pen.bar((f[0], f[1], f[2]), (f[0], f[1], f[2] + 2.3), 0.10, STEEL, 254139); pen.bar((f[0], f[1], f[2] + 2.3), (f[0] + 0.45, f[1], f[2] + 2.2), 0.09, STEEL, 254139)
    pen.box((f[0], f[1]), (0.487, -0.873), 1.3, 0.9, f[2] - 0.1, f[2] + 0.12, CONCRETE, 254139, top=PALE)
