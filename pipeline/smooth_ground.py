"""Exact per-pixel ground: every screen pixel is traced to the one spot of terrain it shows and painted there.

The former ground painter splatted 12 cm samples onto the canvas, which left ragged kerbs, wobbling centre lines and
speckle. Here each screen column walks through the terrain from front to back (terrain, kerbs, platforms, quay walls
and vineyard rows are all part of one height profile), so edges land exactly where the street geometry puts them.
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from numba import njit, prange
from scipy import ndimage

from .config import E_MIN, N_MAX, RAW_CACHE_DIR
from .road_network import FIELD_RES, load_strokes

STREET_DIR = RAW_CACHE_DIR / "scene_streets"

# riser classes (vertical faces between two neighbouring ground samples)
R_NONE, R_KERB, R_STONE, R_QUAY, R_PLATFORM, R_SOFT = 0, 1, 2, 3, 4, 5


class StreetData:
    """Memory-mapped street fields plus the flattened centre lines they refer to."""

    def __init__(self, base: Path = STREET_DIR):
        def mm(n):
            return np.load(base / f"{n}.npy", mmap_mode="r")

        self.carr, self.walk, self.seg = mm("street_carr"), mm("street_walk"), mm("street_seg")
        self.path_sdf, self.path_seg = mm("path_sdf"), mm("path_seg")
        self.rail_sdf, self.rail_seg = mm("rail_sdf"), mm("rail_seg")
        over = (self.carr[::4, ::4] < -500) & (self.rail_sdf[::4, ::4] < -200)
        self.under = ndimage.binary_dilation(over, iterations=9)     # metres: below railway bridges
        self.strokes = load_strokes(base / "street_strokes.npz")
        self.path_strokes = load_strokes(base / "path_strokes.npz")
        self.rail_strokes = load_strokes(base / "rail_strokes.npz")
        self.st = _flatten(self.strokes, base)
        self.pt = _flatten(self.path_strokes, None)
        self.rl = _flatten(self.rail_strokes, None)


def _flatten(strokes, base: Path | None) -> np.ndarray:
    """rows: e, n, s, hw, sw, kind, marks, crossing distance, yield distance, stroke start, stroke end"""
    rows = []
    first = 0
    cross = {}
    if base is not None and (base / "crossings.npy").exists():
        for sid, s0 in np.load(base / "crossings.npy"):
            cross.setdefault(int(sid), []).append(float(s0))
    for k, st in enumerate(strokes):
        n = len(st.e)
        xw = np.full(n, 99.0)
        for s0 in cross.get(k, []):
            d = st.s - s0
            xw = np.where(np.abs(d) < np.abs(xw), d, xw)
        yd = np.full(n, 99.0)
        if base is not None:
            for s0, other, idx in st.joints:
                if idx < 0 or strokes[int(other)].rank < 5 or st.rank >= strokes[int(other)].rank:
                    continue
                o = strokes[int(other)]
                gap = float(o.hw[min(int(idx), len(o.hw) - 1)]) + 0.35
                d = np.abs(st.s - s0) - gap
                yd = np.where(np.abs(d) < np.abs(yd), d, yd)
        rows.append(np.stack([st.e, st.n, st.s, st.hw, st.sw, st.kind.astype(float), np.full(n, float(st.marks)), xw, yd,
                              np.full(n, float(first)), np.full(n, float(first + n))]))
        first += n
    return np.concatenate(rows, 1).T.copy()


@njit(cache=True, inline="always")
def _bil(a, fr, fc):
    h, w = a.shape
    if fr < 0.0:
        fr = 0.0
    if fc < 0.0:
        fc = 0.0
    r = int(fr); c = int(fc)
    if r > h - 2:
        r = h - 2; fr = float(h - 1)
    if c > w - 2:
        c = w - 2; fc = float(w - 1)
    tr = fr - r; tc = fc - c
    return ((1 - tr) * ((1 - tc) * a[r, c] + tc * a[r, c + 1]) + tr * ((1 - tc) * a[r + 1, c] + tc * a[r + 1, c + 1]))


@njit(cache=True, inline="always")
def _hash(ix, iy):
    h = (ix * 374761393 + iy * 668265263) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0


@njit(cache=True, inline="always")
def vnoise(x, y):
    """Smooth value noise in 0..1."""
    ix = math.floor(x); iy = math.floor(y)
    fx = x - ix; fy = y - iy
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    ix = int(ix); iy = int(iy)
    a = _hash(ix, iy); b = _hash(ix + 1, iy); c = _hash(ix, iy + 1); d = _hash(ix + 1, iy + 1)
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy


@njit(cache=True, inline="always")
def _locate(tab, i, e, n):
    """Exact position relative to the centre line near sample i: (distance, signed lateral, sample index, fraction)."""
    lo = max(int(tab[i, 9]), i - 4); hi = min(int(tab[i, 10]) - 1, i + 5)
    best = 1e18; bl = 0.0; bi = i; bt = 0.0
    for k in range(lo, hi):
        x0 = tab[k, 0]; y0 = tab[k, 1]
        dx = tab[k + 1, 0] - x0; dy = tab[k + 1, 1] - y0
        l2 = dx * dx + dy * dy
        ux = e - x0; uy = n - y0
        t = (ux * dx + uy * dy) / l2
        tc = 0.0 if t < 0 else (1.0 if t > 1 else t)
        ex = ux - tc * dx; ey = uy - tc * dy
        d2 = ex * ex + ey * ey
        if d2 < best:
            best = d2; bi = k; bt = tc
            bl = (dx * uy - dy * ux) / math.sqrt(l2)
    d = math.sqrt(best)
    return d, (d if bl >= 0 else -d), bi, bt


@njit(cache=True, inline="always")
def _mix(a, b, t):
    return a + (b - a) * t


@njit(cache=True, inline="always")
def _sstep(a, b, x):
    t = (x - a) / (b - a)
    t = 0.0 if t < 0 else (1.0 if t > 1 else t)
    return t * t * (3 - 2 * t)


@njit(cache=True, inline="always")
def road_snow(lat, hw, kind, e, n):
    """Snow left on a carriageway, 0..15: main roads are ploughed, side streets keep it between the wheel tracks."""
    al = abs(lat)
    edge = _sstep(hw - 0.75, hw - 0.15, al + 0.5 * (vnoise(e * 0.7, n * 0.7) - 0.5))
    if kind <= 2.5:
        v = max(0.10, 0.85 * edge)
    else:
        w = abs(al - 0.52 * hw) if hw > 2.2 else abs(al - 0.78)
        v = max(0.86 * _sstep(0.16, 0.52, w), edge)
        if kind <= 3.5:
            v *= 0.72
    return int(min(15.0, max(0.0, 15.0 * v)))


@njit(cache=True)
def street_rgb(carr, walk, dist, lat, s, hw, sw, kind, marks, xw, yd, e, n, out):
    """Paint one point of a street. Returns 0 outside, 1 carriageway, 2 kerb, 3 sidewalk. Used by ground and bridges."""
    motorway = kind <= 1.5
    if carr < 0.0:
        big = vnoise(e * 0.13, n * 0.13) - 0.5
        fine = vnoise(e * 1.1 + 7.0, n * 1.1) - 0.5
        if motorway:
            r, g, b = 88.0, 93.0, 102.0
        else:
            m = 1.0 if kind <= 3.5 else 0.0                         # main and collector roads are a touch darker
            r, g, b = 105.0 - 7.0 * m, 109.0 - 6.0 * m, 116.0 - 4.0 * m
        v = 5.0 * big + 2.2 * fine
        al = abs(lat)
        if hw > 2.2:                                                # soft wheel tracks
            wt = abs(al - 0.52 * hw)
            v += 2.6 * (1.0 - _sstep(0.25, 0.75, wt))
        r += v; g += v; b += v
        if sw > 0.45 and carr > -0.34:                              # double row of setts along the kerb
            j = (s * 3.2) % 1.0
            q = -6.0 if j < 0.2 else 0.0
            r, g, b = 122.0 + q, 122.0 + q, 122.0 + q
        elif sw <= 0.45 and not motorway and carr > -0.16:
            r, g, b = r + 9.0, g + 8.0, b + 4.0
        line = 0
        near_x = abs(xw) < 4.2
        if motorway:
            if abs(al - (hw - 0.95)) < 0.11:
                line = 1
            elif al < 0.10 and (s % 12.0) < 5.0 and kind < 0.5:
                line = 1
        else:
            if marks > 0.5 and al < 0.095 and (s % 7.0) < 3.0 and not near_x and carr < -1.2:
                line = 1
            if kind < 2.5 and hw > 3.3 and abs(al - (hw - 1.30)) < 0.07 and (s % 3.0) < 1.7 and not near_x and carr < -0.9:
                line = 2
            if abs(xw) < 1.75 and carr < -0.42:                     # Swiss zebra: yellow bars along the driving direction
                p = (lat + 0.25) % 1.0
                if p < 0.5:
                    line = 2
            if yd > 0.0 and yd < 0.62 and carr < -0.30:             # give-way teeth
                p = abs(((lat + 0.40) % 0.80) - 0.40)
                if p < 0.33 * (yd / 0.62):
                    line = 1
        if line == 1:
            r, g, b = 232.0, 234.0, 234.0
        elif line == 2:
            r, g, b = 240.0, 196.0, 62.0
        out[0] = r; out[1] = g; out[2] = b
        return 1
    if sw > 0.45 and walk < 0.0:
        if carr < 0.20:
            q = -13.0 if (s % 1.0) < 0.07 else 0.0
            out[0] = 186.0 + q; out[1] = 184.0 + q; out[2] = 176.0 + q
            return 2
        v = 6.0 * (vnoise(e * 0.31 + 3.0, n * 0.31) - 0.5)
        if (s % 1.6) < 0.07:
            v -= 9.0
        if walk > -0.13:
            v -= 14.0
        out[0] = 160.0 + v; out[1] = 159.0 + v; out[2] = 154.0 + v
        return 3
    return 0


@njit(cache=True, parallel=True)
def paint_streets(e, n, carr_g, walk_g, seg, st, path_sdf, path_seg, pt, rail_sdf, rail_seg, rl, under, plat, lake, block, paved, square,
                  rgb, zoff, cls, snow):
    """Overlay streets, railways and paths on painted ground (flat point arrays).

    cls: 0 untouched, 1 carriageway, 2 kerb, 3 sidewalk, 4 path, 5 railway, 6 darkened verge
    Where the ground beside is `paved` as well, one surface runs into the other without a rim. On a `square` of asphalt
    (1) a street without markings or pavement does not show; on asphalt, slabs and pavements (2) paths do not show.
    """
    inv = 1.0 / FIELD_RES
    m = len(e)
    fh, fw = carr_g.shape
    for i in prange(m):
        if lake[i]:
            continue
        fc = (e[i] - E_MIN) * inv - 0.5
        fr = (N_MAX - n[i]) * inv - 0.5
        r = min(fh - 1, max(0, int(fr + 0.5))); c = min(fw - 1, max(0, int(fc + 0.5)))
        out = np.empty(3)
        k = seg[r, c]
        verge = 9.0
        if k >= 0 and not block[i]:
            carr = 0.001 * _bil(carr_g, fr, fc); walk = 0.001 * _bil(walk_g, fr, fc)
            if walk < 1.2:
                d, lat, j, t = _locate(st, k, e[i], n[i])
                hw = _mix(st[j, 3], st[j + 1, 3], t); sw = _mix(st[j, 4], st[j + 1, 4], t)
                w = _sstep(0.02, 0.10, abs(carr - (d - hw)))
                carr = _mix(d - hw, carr, w)
                w = _sstep(0.02, 0.10, abs(walk - (d - hw - sw)))
                walk = _mix(d - hw - sw, walk, w)
                if paved[i]:
                    walk = min(walk, -0.2) if walk < 0.0 else walk
                    carr = min(carr, -0.2) if carr < 0.0 and sw <= 0.45 else carr
                q = street_rgb(carr, walk, d, lat, _mix(st[j, 2], st[j + 1, 2], t), hw, sw, st[j, 5], st[j, 6],
                               _mix(st[j, 7], st[j + 1, 7], t), _mix(st[j, 8], st[j + 1, 8], t), e[i], n[i], out)
                if q > 0 and not (square[i] & 1 and sw <= 0.45 and st[j, 6] <= 0.5 and out[1] < 150.0):
                    rgb[i, 0] = out[0]; rgb[i, 1] = out[1]; rgb[i, 2] = out[2]
                if q > 0:
                    cls[i] = q
                    if q == 1:
                        snow[i] = 64 + road_snow(lat, hw, st[j, 5], e[i], n[i])
                    zoff[i] = 0.0 if q == 1 else 0.13
                    continue
                verge = min(carr if sw < 0.45 else walk, verge)
        k = rail_seg[r, c]
        if k >= 0 and plat[i] > 0.0:
            sd = 0.001 * _bil(rail_sdf, fr, fc)
            if sd < 1.45:
                d, lat, j, t = _locate(rl, k, e[i], n[i])
                s = _mix(rl[j, 2], rl[j + 1, 2], t)
                if sd < 1.05 and under[min(r // 4, under.shape[0] - 1), min(c // 4, under.shape[1] - 1)]:
                    rgb[i, 0] = 158.0; rgb[i, 1] = 158.0; rgb[i, 2] = 154.0      # the tracks are up on the bridge: bare concrete
                    continue
                if sd < 1.05:
                    v = 16.0 * (_hash(int(e[i] * 7.0), int(n[i] * 7.0)) - 0.5) + 9.0 * (vnoise(e[i] * 0.5, n[i] * 0.5) - 0.5)
                    rr, gg, bb = 126.0 + v, 119.0 + v, 110.0 + v
                    if sd > 0.70:
                        rr -= 22.0; gg -= 20.0; bb -= 18.0
                    z = 0.0
                    if d < 1.28:
                        p = (s % 0.64)
                        if p < 0.27:
                            rr, gg, bb = 150.0 + 0.4 * v, 146.0 + 0.4 * v, 138.0 + 0.4 * v
                            z = 0.05
                        elif d < 1.2:
                            rr -= 9.0; gg -= 9.0; bb -= 9.0
                        a = abs(abs(lat) - 0.7175)
                        if a < 0.062:
                            rr, gg, bb = 202.0, 207.0, 214.0
                            z = 0.16
                        elif a < 0.14:
                            rr, gg, bb = 96.0, 78.0, 66.0
                    rgb[i, 0] = rr; rgb[i, 1] = gg; rgb[i, 2] = bb
                    zoff[i] = z; cls[i] = 5
                    continue
                verge = min(verge, sd - 1.05)
        k = path_seg[r, c]
        if k >= 0 and not block[i]:
            sd = 0.001 * _bil(path_sdf, fr, fc)
            if sd < 0.0 and square[i] & 2:
                continue
            if sd < 0.0:
                j = int(k)
                kind = pt[j, 5]
                v = 7.0 * (vnoise(e[i] * 0.6, n[i] * 0.6) - 0.5) + 5.0 * (_hash(int(e[i] * 5.0), int(n[i] * 5.0)) - 0.5)
                if kind == 1.0:
                    rr, gg, bb = 172.0 + v, 168.0 + v, 158.0 + v
                else:
                    rr, gg, bb = 190.0 + v, 176.0 + v, 150.0 + v
                if sd > -0.13 and not paved[i]:
                    rr -= 16.0; gg -= 15.0; bb -= 14.0
                if kind == 0.0:                                     # farm track: grass strip between two ruts
                    d, lat, j, t = _locate(pt, k, e[i], n[i])
                    a = _sstep(0.42, 0.24, d + 0.25 * (vnoise(e[i] * 1.6, n[i] * 1.6) - 0.5))
                    if a > 0.5:
                        cls[i] = 6
                        for q in range(3):                          # the meadow around, a little taller
                            rgb[i, q] = rgb[i, q] * 0.93 + 0.4 * v
                        continue
                rgb[i, 0] = rr; rgb[i, 1] = gg; rgb[i, 2] = bb
                cls[i] = 4
                continue
            verge = min(verge, sd)
        if verge < 0.5 and not paved[i]:
            f = 0.86 + 0.14 * _sstep(0.0, 0.5, verge)
            rgb[i, 0] *= f; rgb[i, 1] *= f; rgb[i, 2] *= f
            cls[i] = 6


@njit(cache=True, parallel=True)
def march(Z, valid, y0, dd, sp, cpz, base_z, plinth_z, shift_y, mpp, H, hit, frac, fi, fz):
    """Front-to-back walk through every screen column.

    Z[nd, W] heights on a (depth, column) lattice, d = y0 + i*dd. hit[H, W] receives the far sample index of the
    visible segment (-1 = none) and frac the position between the two samples.
    """
    nd, W = Z.shape
    for x in prange(W):
        top = -1.0e9
        prev_ok = False
        yp = 0.0
        for i in range(nd):
            if not valid[i, x]:
                prev_ok = False
                continue
            y = sp * (y0 + i * dd) + cpz * (Z[i, x] - base_z)
            if not prev_ok:                                          # the model starts here: its cut face goes down to the plinth
                foot = sp * (y0 + i * dd) + cpz * (plinth_z - base_z)
                for r in range(max(0, int(math.ceil(shift_y - y / mpp))), min(H - 1, int(math.floor(shift_y - max(foot, top) / mpp))) + 1):
                    fi[r, x] = i
                    fz[r, x] = base_z + ((shift_y - r) * mpp - sp * (y0 + i * dd)) / cpz
            if y > top:
                lo = top if prev_ok and top >= yp else (yp if prev_ok else y - sp * dd)
                if prev_ok and top > yp:
                    lo = top
                r1 = int(math.floor(shift_y - lo / mpp))        # rows with y_up in (lo, y]
                r0 = int(math.ceil(shift_y - y / mpp))
                if r0 < H and r1 >= 0:
                    span = y - yp if prev_ok else 1.0
                    for r in range(max(0, r0), min(H - 1, r1) + 1):
                        yy = (shift_y - r) * mpp
                        if yy <= lo and prev_ok:
                            continue
                        hit[r, x] = i
                        f = (yy - yp) / span if prev_ok and span > 1e-9 else 1.0
                        frac[r, x] = 0.0 if f < 0 else (1.0 if f > 1 else f)
                top = y
            yp = y
            prev_ok = True


def flatten_streets_in_dem(dem: np.ndarray, sd: StreetData, lake: np.ndarray, paved: np.ndarray) -> np.ndarray:
    """Give every street, track bed and path a level cross-section that melts into the terrain at its edges.

    The laser terrain is first freed from its half-metre staircase; paved yards and car parks become even, and the
    shore keeps its height right up to the quay wall instead of crumbling into the water.
    """
    h, w = dem.shape
    land = (~lake).astype(np.float32)
    dem = np.where(lake, dem, ndimage.gaussian_filter(dem * land, 1.1) / np.maximum(ndimage.gaussian_filter(land, 1.1), 1e-3))
    dem = dem.astype(np.float32)
    pv = ndimage.gaussian_filter(paved.astype(np.float32), 1.5)
    even = ndimage.gaussian_filter(dem * paved, 7.0) / np.maximum(ndimage.gaussian_filter(paved.astype(np.float32), 7.0), 1e-3)
    a = np.clip(pv * 1.6 - 0.3, 0.0, 1.0) * np.clip(1.6 - np.abs(even - dem), 0.0, 1.0)
    dem = dem * (1 - a) + even * a
    dist = ndimage.distance_transform_edt(~lake).astype(np.float32) * 0.5
    ring = ((dist > 1.5) & (dist < 6.0)).astype(np.float32)
    bank = ndimage.gaussian_filter(dem * ring, 6.0) / np.maximum(ndimage.gaussian_filter(ring, 6.0), 1e-4)
    a = np.clip((3.6 - dist) / 2.4, 0.0, 1.0)                        # carried on below the water line: the wall is upright
    rr, cc = np.ogrid[:h, :w]
    ee = E_MIN + (cc + 0.5) * 0.5; nn = N_MAX - (rr + 0.5) * 0.5
    a = np.where((ee > 2684284) & (ee < 2684332) & (nn > 1241440) & (nn < 1241522), 0.0, a * a * (3 - 2 * a))      # bathing beach
    dem = np.where(ndimage.gaussian_filter(ring, 6.0) > 1e-3, dem * (1 - a) + np.where(lake, bank, np.minimum(bank, dem + 2.5)) * a, dem).astype(np.float32)
    dem_s = ndimage.gaussian_filter(dem, 1.2)
    out = dem.astype(np.float32).copy()
    for tab, seg, sdf, reach, soft in (
        (sd.pt, sd.path_seg, sd.path_sdf, 0.2, 1.0),
        (sd.rl, sd.rail_seg, sd.rail_sdf, 1.2, 1.4),
        (sd.st, sd.seg, sd.walk, 0.35, 1.7),
    ):
        zc = ndimage.map_coordinates(dem_s, [(N_MAX - tab[:, 1]) * 2 - 0.5, (tab[:, 0] - E_MIN) * 2 - 0.5], order=1, mode="nearest")
        zs = zc.copy()
        starts = np.unique(tab[:, 9]).astype(int)
        ends = np.append(starts[1:], len(tab))
        for a, b in zip(starts, ends):
            if b - a > 8:
                zs[a:b] = ndimage.gaussian_filter1d(zc[a:b], 5.0, mode="nearest")
        s4 = np.maximum(np.asarray(seg[::2, ::2])[:h, :w], np.asarray(seg[1::2, 1::2])[:h, :w])
        f4 = 0.0005 * (np.asarray(sdf[::2, ::2], np.float32)[:h, :w] + np.asarray(sdf[1::2, 1::2], np.float32)[:h, :w])
        near = (s4 >= 0) & (f4 < reach + soft + 1.0) & (~lake)
        tgt = np.where(near, zs[np.maximum(s4, 0)], 0.0).astype(np.float32)
        wt = near.astype(np.float32)
        num = ndimage.gaussian_filter(tgt, 2.2); den = ndimage.gaussian_filter(wt, 2.2)
        lvl = num / np.maximum(den, 1e-4)
        a = np.clip((reach + soft - f4) / soft, 0.0, 1.0)
        a = np.where(near, a * a * (3 - 2 * a), 0.0)
        out = out * (1 - a) + lvl * a
    return out.astype(np.float32)


def level_pools(dem: np.ndarray, soft: np.ndarray, lake: np.ndarray) -> np.ndarray:
    """Water lies level: every pool gets one height together with its stone rim, and the ground climbs or falls beside it."""
    basin = (soft >= 30) & (~lake)
    lab, count = ndimage.label(basin)
    if not count:
        return dem
    level = np.append(0.0, ndimage.median(dem, lab, np.arange(1, count + 1)))
    away, near = ndimage.distance_transform_edt(~basin, return_indices=True)
    a = np.clip(1.0 - (away * 0.5 - 0.4) / 1.5, 0.0, 1.0)
    a = np.where(lake, 0.0, a * a * (3.0 - 2.0 * a))
    return (dem * (1.0 - a) + level[lab[near[0], near[1]]] * a).astype(np.float32)


# ---------------------------------------------------------------------------------------------------------------------
# Turf
# ---------------------------------------------------------------------------------------------------------------------
@njit(cache=True, parallel=True)
def paint_turf(e, n, u, y, kind, tone, near_house, far_road, winter, rgb):
    """Calm, painterly grass: broad soft tone drifts, small brush-stroke tufts, sparse flowers in open meadows.

    kind: 0 skip, 1 garden/meadow, 2 park, 3 forest floor
    """
    for i in prange(len(e)):
        k = kind[i]
        if k == 0:
            continue
        big = vnoise(e[i] * 0.021 + 5.0, n[i] * 0.021) * 0.6 + vnoise(e[i] * 0.055, n[i] * 0.055 + 9.0) * 0.4
        mid = vnoise(e[i] * 0.23, n[i] * 0.23)
        v = 0.62 * big + 0.38 * mid
        q = math.floor(v * 9.0) / 9.0 + 0.055                       # soft posterised brush areas
        v = 0.45 * v + 0.55 * q
        if k == 1:
            r = _mix(78.0, 122.0, v); g = _mix(116.0, 152.0, v); b = _mix(56.0, 72.0, v)
            t = tone[i]
            r += 0.45 * t; g += 0.55 * t; b += 0.15 * t
            if far_road[i] > 6.0 and not near_house[i]:              # mown swaths follow the slope of the hill
                w = _sstep(6.0, 16.0, far_road[i])
                q = math.sin((e[i] * 0.94 + n[i] * 0.34 + 5.0 * vnoise(e[i] * 0.012, n[i] * 0.012)) * 1.05)
                q = 1.0 if q > 0.12 else (-1.0 if q < -0.12 else q / 0.12)
                f = 1.0 + 0.030 * q * w
                r = r * f + 5.0 * w; g = g * f + 6.0 * w; b *= f
        elif k == 2:
            r = _mix(74.0, 106.0, v); g = _mix(120.0, 150.0, v); b = _mix(58.0, 70.0, v)
        else:
            r = _mix(52.0, 78.0, v); g = _mix(84.0, 104.0, v); b = _mix(42.0, 50.0, v)
        # tufts: short upright strokes on a jittered lattice in picture space
        cx = math.floor(u[i] / 0.95); cy = math.floor(y[i] / 0.62)
        h = _hash(int(cx), int(cy))
        if h < 0.34:
            jx = (cx + 0.2 + 0.6 * _hash(int(cx) + 91, int(cy))) * 0.95
            jy = (cy + 0.2 + 0.5 * _hash(int(cx), int(cy) + 57)) * 0.62
            dx = u[i] - jx; dy = y[i] - jy
            if 0.0 <= dy < 0.24 and abs(dx) < 0.17:
                a = abs(abs(dx) - 0.11 * (dy / 0.24))
                if a < 0.045:
                    f = 1.13 if h < 0.17 else 0.86
                    r *= f; g *= f; b *= f
        if winter:                                                    # dormant turf, leaf litter below the trees
            l = 0.35 * r + 0.55 * g + 0.10 * b
            if k == 3:
                q = _hash(int(math.floor(u[i] / 0.33)), int(math.floor(y[i] / 0.22)))
                f = l / 92.0 * (0.86 + 0.28 * q)
                r, g, b = 128.0 * f, 104.0 * f, 74.0 * f
            else:
                f = l / 128.0
                w = 0.45 + 0.5 * vnoise(e[i] * 0.05 + 11.0, n[i] * 0.05)
                r = f * _mix(118.0, 142.0, w); g = f * _mix(134.0, 138.0, w); b = f * _mix(82.0, 92.0, w)
        elif k == 1 and far_road[i] > 7.0 and not near_house[i]:
            cx = math.floor(u[i] / 2.3); cy = math.floor(y[i] / 1.5)
            h = _hash(int(cx) + 311, int(cy) - 77)
            patch = vnoise(e[i] * 0.045 + 40.0, n[i] * 0.045)
            if h < 0.55 * _sstep(0.50, 0.75, patch):
                dx = u[i] - (cx + 0.5 + 0.7 * (h * 7.3 % 1.0 - 0.5)) * 2.3
                dy = y[i] - (cy + 0.5 + 0.7 * (h * 13.7 % 1.0 - 0.5)) * 1.5
                if dx * dx + 2.0 * dy * dy < 0.0121:
                    if h * 31.0 % 1.0 < 0.5:
                        r, g, b = 226.0, 222.0, 196.0
                    else:
                        r, g, b = 228.0, 200.0, 84.0
        rgb[i, 0] = r; rgb[i, 1] = g; rgb[i, 2] = b


@njit(cache=True)
def paint_stream(idx, e, n, soft, rgb, z):
    """A brook in its bed: pebbled banks, clear shallow water, small riffles."""
    for i in idx:
        q = _hash(int(math.floor(e[i] / 0.34)), int(math.floor(n[i] / 0.34)))
        t = (soft[i] - 70.0) / 70.0 + 0.16 * (vnoise(e[i] * 1.3, n[i] * 1.3) - 0.5)
        if t < 0.34:
            v = 30.0 * (q - 0.5)
            rgb[i, 0] = 158.0 + v; rgb[i, 1] = 152.0 + v; rgb[i, 2] = 138.0 + v
            z[i] -= 0.10
        else:
            d = min(1.0, (t - 0.34) / 0.5)
            w = vnoise(e[i] * 2.6 + 1.5 * vnoise(e[i] * 0.5, n[i] * 0.5), n[i] * 2.6)
            rgb[i, 0] = _mix(112.0, 66.0, d); rgb[i, 1] = _mix(142.0, 116.0, d); rgb[i, 2] = _mix(132.0, 124.0, d)
            if w > 0.80:
                rgb[i, 0] += 62.0; rgb[i, 1] += 56.0; rgb[i, 2] += 52.0
            z[i] -= 0.30


@njit(cache=True)
def paint_pond(idx, e, n, soft, rgb, z, surf):
    """Still water: a damp bank, light shallows, a dark green middle and a few long streaks of sky."""
    for i in idx:
        t = soft[i]
        if t < 0.5:
            d = 1.0 - 0.34 * _sstep(0.10, 0.45, t)
            rgb[i, 0] *= d; rgb[i, 1] *= d; rgb[i, 2] *= d
            z[i] -= 0.20 * _sstep(0.10, 0.5, t)
            continue
        d = _sstep(0.5, 1.0, t)
        u = 0.2079 * e[i] + 0.9781 * n[i]; v = 0.2079 * n[i] - 0.9781 * e[i]          # along and across the picture
        rgb[i, 0] = _mix(104.0, 52.0, d); rgb[i, 1] = _mix(134.0, 92.0, d); rgb[i, 2] = _mix(122.0, 96.0, d)
        row = math.floor(v / 1.5); col = math.floor((u + 2.3 * (row % 2)) / 6.5)
        q = _hash(int(col), int(row)); q2 = _hash(int(row) + 17, int(col) - 5)
        x = u + 2.3 * (row % 2) - (col + 0.5) * 6.5 - 1.6 * (q2 - 0.5); y = v - (row + 0.5) * 1.5 - 0.5 * (q - 0.5)
        half = 1.0 + 1.5 * q2
        if q < 0.55 and d > 0.9 and abs(x) < half and abs(y) < 0.13 * (1.0 - (x / half) ** 2):
            rgb[i, 0] += 34.0; rgb[i, 1] += 36.0; rgb[i, 2] += 38.0
        z[i] -= 0.20
        surf[i] = 9


@njit(cache=True, parallel=True)
def paint_hedges(e, n, inside, height, skip, winter, z0, rgb, z, surf):
    """Clipped hedges and shrubs: rounded tops in small leaf clumps, part of the terrain profile."""
    for i in prange(len(e)):
        if skip[i] or inside[i] < 0.08:
            continue
        cx = math.floor(e[i] / 0.30); cy = math.floor(n[i] / 0.30)
        q = _hash(int(cx), int(cy))
        d = inside[i] + 0.22 * (vnoise(e[i] * 1.7, n[i] * 1.7) - 0.5) + 0.08 * (q - 0.5)
        if d < 0.16:
            continue
        f = _sstep(0.10, 0.75, d)
        h = height[i] * (0.55 + 0.45 * f) * (0.93 + 0.14 * vnoise(e[i] * 0.8, n[i] * 0.8))
        z[i] = z0[i] + h
        t = 0.25 + 0.45 * f + 0.34 * (q - 0.5) + 0.25 * (vnoise(e[i] * 0.35, n[i] * 0.35) - 0.5)
        t = math.floor(min(0.99, max(0.0, t)) * 5.0) / 4.0
        rgb[i, 0] = _mix(42.0, 112.0, t); rgb[i, 1] = _mix(80.0, 152.0, t); rgb[i, 2] = _mix(40.0, 62.0, t)
        if winter:                                                    # box and yew stay green, beech hedges turn copper
            if _hash(int(math.floor(e[i] / 9.0)), int(math.floor(n[i] / 9.0))) < 0.42:
                rgb[i, 0] = _mix(84.0, 156.0, t); rgb[i, 1] = _mix(60.0, 116.0, t); rgb[i, 2] = _mix(44.0, 74.0, t)
            else:
                rgb[i, 0] = _mix(38.0, 88.0, t); rgb[i, 1] = _mix(66.0, 122.0, t); rgb[i, 2] = _mix(42.0, 66.0, t)
        surf[i] = 40


# ---------------------------------------------------------------------------------------------------------------------
# From lattice to picture
# ---------------------------------------------------------------------------------------------------------------------
@njit(cache=True, parallel=True)
def resolve(hit, frac, Z, OK, RGB, MAT, OBJ, SURF, CLS, NX, NY, NZ, LAKE, PLAT, WALL, y0, dd, sp, cp, zex, base_z, lake_z, ulo, mpp,
            vx, vy, zbuf, rgb, mat, obj, surf, norm):
    H, W = hit.shape
    nd = Z.shape[0]
    for r in prange(H):
        for x in range(W):
            i = hit[r, x]
            if i < 0:
                continue
            f = frac[r, x]
            p = i - 1 if i > 0 else i
            z1 = Z[i, x]; z0 = Z[p, x]
            z = z0 + (z1 - z0) * f
            d = y0 + (i - 1 + f) * dd
            dep = cp * d - sp * (z - base_z) * zex
            if dep > zbuf[r, x]:
                continue
            q = i if f >= 0.5 else p
            cr = RGB[q, x, 0]; cg = RGB[q, x, 1]; cb = RGB[q, x, 2]
            nx = NX[q, x]; ny = NY[q, x]; nz = NZ[q, x]
            m = MAT[q, x]; o = OBJ[q, x]; sf = SURF[q, x]
            slope = (z1 - z0) / dd
            a = max(0, i - 6); b = min(nd - 1, i + 5)
            rise = Z[b, x] - Z[a, x]                                 # across the whole wall, so its edges do not follow the cells
            masonry = i > 0 and WALL[p, x] + (WALL[i, x] - WALL[p, x]) * f > 0.42
            face = False; left = 0.0
            if masonry:                                              # stone up to a hand below the crest, then the flat top
                t = 0.0; c = 0.0
                for g in range(-10, 11, 2):
                    if 0 <= x + g < W and OK[i, x + g]:
                        w = -1e9
                        for j in range(i, min(nd, i + 9)):
                            if OK[j, x + g] and Z[j, x + g] > w and WALL[j, x + g] > 0.42:
                                w = Z[j, x + g]
                        if w > -1e8:
                            t += w - Z[i, x + g]; c += 1.0           # height still to come, on average along the wall
                left = t / max(c, 1.0) + z1 - z
                face = c > 0.0 and left > 0.20
            if (slope > 0.80 and not masonry or face) and i > 0:
                u = ulo + x * mpp
                wall = False
                if LAKE[p, x] == 1 and LAKE[i, x] != 1:              # quay wall
                    wall = True
                    if z < lake_z + 0.16:
                        cr, cg, cb = 74.0, 86.0, 88.0
                    elif z1 - z < 0.16 and z1 - lake_z > 0.35:
                        cr, cg, cb = 186.0, 182.0, 172.0
                    else:
                        c = math.floor((z - lake_z) / 0.34)
                        jx = (u + (c % 2) * 0.45) / 0.9
                        t = 9.0 * (_hash(int(math.floor(jx)), int(c)) - 0.5)
                        k = -16.0 if (jx % 1.0) < 0.07 or ((z - lake_z) / 0.34 % 1.0) < 0.14 else 0.0
                        cr, cg, cb = 150.0 + t + k, 146.0 + t + k, 136.0 + t + k
                    sf = 6; m = 6; o = 0
                elif CLS[i, x] == 2 or (CLS[i, x] == 3 and CLS[p, x] != 3):
                    if z1 - z0 < 0.4:
                        cr, cg, cb = 150.0, 148.0, 141.0
                        sf = 6
                elif PLAT[i, x] == 1:
                    cr, cg, cb = 124.0, 121.0, 115.0
                    sf = 6
                elif sf == 40 or SURF[i, x] == 40:                   # leafy side of a hedge
                    q2 = _hash(int(math.floor(u / 0.30)), int(math.floor(z / 0.24)))
                    k = 0.52 + 0.30 * min(1.0, (z - Z[a, x]) / 1.2) + 0.22 * (q2 - 0.5)
                    k *= 1.25
                    cr, cg, cb = cr * k, cg * k, cb * k
                    sf = 40
                    nx, ny, nz = vx * 0.6, vy * 0.6, 0.75
                elif o == 250000:
                    cr *= 0.66; cg *= 0.66; cb *= 0.66
                elif face:                                           # retaining wall of split Jura stone
                    wall = True
                    c = math.floor(z / 0.30)
                    jx = (u + (c % 2) * 0.35 + 0.2 * _hash(int(c), 3)) / 0.72
                    t = 15.0 * (_hash(int(math.floor(jx)), int(c)) - 0.5)
                    k = -20.0 if (jx % 1.0) < 0.09 or (z / 0.30 % 1.0) < 0.17 else 0.0
                    cr, cg, cb = 158.0 + t + k, 151.0 + t + k, 137.0 + t + k
                    k0 = min(nd - 1, i + 1); k1 = min(nd - 1, i + 2)
                    if WALL[k0, x] + (WALL[k1, x] - WALL[k0, x]) * f < 0.42 or left < 0.34:      # coping stones along the top
                        cr, cg, cb = 188.0, 182.0, 168.0
                    sf = 6; m = 6; o = 0
                if wall or CLS[i, x] == 2 or (CLS[i, x] == 3 and CLS[p, x] != 3) or PLAT[i, x] == 1:
                    nx, ny, nz = vx, vy, 0.12
            if sf == 1 or sf == 3 or sf == 4:                        # steep banks a little darker, without following the cells
                k = 1.0 - 0.10 * _sstep(0.9, 1.6, rise / ((b - a) * dd))
                cr *= k; cg *= k; cb *= k
            zbuf[r, x] = dep
            rgb[r, x, 0] = cr; rgb[r, x, 1] = cg; rgb[r, x, 2] = cb
            mat[r, x] = m; obj[r, x] = o; surf[r, x] = sf
            norm[r, x, 0] = nx; norm[r, x, 1] = ny; norm[r, x, 2] = nz


def depth_range(scene, camera, shift_x, shift_y, W, H, r0, r1, c0, c1, active, plinth_z):
    """Which slice of terrain (distance from the viewer) this picture can possibly show."""
    rr, cc = np.meshgrid(np.arange(r0, r1, 4), np.arange(c0, c1, 4), indexing="ij")
    ok = active[rr, cc]
    rr, cc = rr[ok], cc[ok]
    edge = scene.__dict__.get("_edge_cells")
    if edge is None:
        edge = scene._edge_cells = np.nonzero(active & ~ndimage.binary_erosion(active))
    ne = len(edge[0]) // 3 + (len(edge[0]) % 3 > 0)
    rr = np.concatenate([edge[0][::3], rr]); cc = np.concatenate([edge[1][::3], cc])
    e = E_MIN + (cc + 0.5) * 0.5
    n = N_MAX - (rr + 0.5) * 0.5
    z = np.minimum(scene.dem[rr, cc], 1e4)
    px, py, _ = camera.project(e, n, z)
    m = 3.0 / camera.mpp
    low = py.copy()
    low[:ne] += camera.basis[3] * camera.z_exag * (z[:ne] - plinth_z) / camera.mpp       # cut faces reach far down
    v = (px + shift_x > -m) & (px + shift_x < W + m) & (low + shift_y > -2 * m) & (py + shift_y < H + 2 * m)
    if not v.any():
        return None
    er, ed, _, _ = camera.basis
    d = (e[v] - camera.center_e) * ed[0] + (n[v] - camera.center_n) * ed[1]
    return float(d.min()) - 4.0, float(d.max()) + 4.0


def render_ground(scene, camera, shift_x, shift_y, W, H, r0, r1, c0, c1, active, soft, plinth_z, shade, lake_z,
                  zbuf, rgb_buf, mat_buf, obj_buf, norm_buf, surf_buf, chunk_rows: int = 192) -> None:
    """Paint the visible terrain into the picture buffers. `shade(e, n)` supplies everything that is not a street."""
    rng = depth_range(scene, camera, shift_x, shift_y, W, H, r0, r1, c0, c1, active, plinth_z)
    if rng is None:
        return
    sd: StreetData = scene.streets
    er, ed, sp, cp = camera.basis
    mpp = camera.mpp
    dd = mpp / sp
    k0, k1 = int(math.floor(rng[0] / dd)), int(math.ceil(rng[1] / dd))
    nd = k1 - k0 + 1
    y0 = k0 * dd
    us = (np.arange(W) - shift_x) * mpp
    Z = np.empty((nd, W), np.float32); RGB = np.empty((nd, W, 3), np.float32)
    MAT = np.zeros((nd, W), np.uint8); SURF = np.zeros((nd, W), np.uint8); CLS = np.zeros((nd, W), np.uint8)
    OBJ = np.zeros((nd, W), np.int32); LAKE = np.zeros((nd, W), np.uint8); PLAT = np.zeros((nd, W), np.uint8)
    NX = np.zeros((nd, W), np.float32); NY = np.zeros((nd, W), np.float32); NZ = np.ones((nd, W), np.float32)
    OK = np.zeros((nd, W), np.bool_)
    WALL = np.zeros((nd, W), np.float32)
    for a in range(0, nd, chunk_rows):
        b = min(nd, a + chunk_rows)
        ds = y0 + np.arange(a, b) * dd
        U = np.broadcast_to(us[None, :], (b - a, W)); D = np.broadcast_to(ds[:, None], (b - a, W))
        E = camera.center_e + U * er[0] + D * ed[0]
        N = camera.center_n + U * er[1] + D * ed[1]
        cc = np.floor((E - E_MIN) * 2).astype(np.int32); rr = np.floor((N_MAX - N) * 2).astype(np.int32)
        gh, gw = active.shape
        inside = (cc >= 2) & (cc < gw - 2) & (rr >= 2) & (rr < gh - 2)
        ok = inside.copy()
        ok[inside] = active[rr[inside], cc[inside]]
        rim = inside.copy()
        rim[inside] = soft[rr[inside], cc[inside]] < 0.9
        if rim.any():
            fr = (N_MAX - N[rim]) * 2 - 0.5; fc = (E[rim] - E_MIN) * 2 - 0.5
            ok[rim] = ndimage.map_coordinates(soft, [fr, fc], order=1) >= 0.62
        OK[a:b] = ok
        if not ok.any():
            continue
        e, n = E[ok], N[ok]
        g = shade(e, n, U[ok])
        cls = np.zeros(len(e), np.uint8)
        zoff = np.zeros(len(e), np.float32)
        snow = np.zeros(len(e), np.uint8)
        paint_streets(e, n, sd.carr, sd.walk, sd.seg, sd.st, sd.path_sdf, sd.path_seg, sd.pt, sd.rail_sdf, sd.rail_seg, sd.rl, sd.under,
                      g["plat"], g["lake"], g["block"], (g["surf"] == 5) | (g["surf"] == 6), g["asphalt"], g["rgb"], zoff, cls, snow)
        fade = g["fade"]                                             # neighbouring villages step back a little
        g["rgb"][fade] = 0.80 * g["rgb"][fade] + 0.20 * g["rgb"][fade].mean(axis=1, keepdims=True)
        road = (cls >= 1) & (cls <= 5)
        z = np.where(road, g["z0"] + zoff, g["z"])
        surf = g["surf"]
        surf[cls == 1] = snow[cls == 1]; surf[(cls == 2) | (cls == 3)] = 6; surf[cls == 4] = 7; surf[cls == 5] = 8
        mat = g["mat"]
        mat[road] = 6; mat[cls == 5] = 14
        Z[a:b][ok] = z; RGB[a:b][ok] = g["rgb"]; MAT[a:b][ok] = mat; SURF[a:b][ok] = surf; CLS[a:b][ok] = cls
        OBJ[a:b][ok] = np.where(road, 0, g["obj"]); LAKE[a:b][ok] = g["lake"]
        WALL[a:b][ok] = np.where(road | g["lake"] | (surf == 10) | (surf == 11), 0.0, g["wall"])      # sports fields reach across
        PLAT[a:b][ok] = (g["plat"] <= 0.0) & (~g["lake"])
        nx, ny, nz = g["n"]
        NX[a:b][ok] = nx; NY[a:b][ok] = ny; NZ[a:b][ok] = nz
    hit = np.full((H, W), -1, np.int32); frac = np.zeros((H, W), np.float32)
    fi = np.full((H, W), -1, np.int32); fz = np.zeros((H, W), np.float32)
    march(Z, OK, y0, dd, sp, cp * camera.z_exag, camera.base_z, plinth_z, shift_y, mpp, H, hit, frac, fi, fz)
    from .cutaway import paint_faces

    fi[hit >= 0] = -1
    paint_faces(fi, fz, us, y0, dd, sp, cp, camera.z_exag, camera.base_z, plinth_z, lake_z, camera.center_e, camera.center_n,
                er[0], er[1], ed[0], ed[1], soft, np.asarray(scene.dem), np.asarray(scene.lake_mask).astype(np.uint8), np.asarray(scene.bathy_z),
                zbuf, rgb_buf, mat_buf, obj_buf, norm_buf)
    resolve(hit, frac, Z, OK, RGB, MAT, OBJ, SURF, CLS, NX, NY, NZ, LAKE, PLAT, WALL, y0, dd, sp, cp, camera.z_exag, camera.base_z,
            lake_z, us[0], mpp, -ed[0], -ed[1], zbuf, rgb_buf, mat_buf, obj_buf, surf_buf, norm_buf)
