"""The cut edge of the model: strata, moraine and the glass-clear lake section, one exact vertical face per column."""

from __future__ import annotations

import math

import numpy as np
from numba import njit, prange
from scipy import ndimage

from .config import E_MIN, N_MAX
from .smooth_ground import _bil, _hash, _mix, _sstep, vnoise


def soft_outline(active: np.ndarray) -> np.ndarray:
    """Model outline as a smooth field: inside where >= 0.62."""
    return ndimage.gaussian_filter(active.astype(np.float32), 2.0)


def drop_shadow(scene, camera, soft, plinth_z, shift_x, shift_y, W, H, rgb, mat, code) -> None:
    """Soft shadow of the whole model on the museum table."""
    er, ed, sp, cp = camera.basis
    yy, xx = np.meshgrid(np.arange(H, dtype=np.float32), np.arange(W, dtype=np.float32), indexing="ij")
    u = (xx - shift_x) * camera.mpp
    z = plinth_z - 11.0
    d = ((shift_y - yy) * camera.mpp - cp * camera.z_exag * (z - camera.base_z)) / sp
    e = camera.center_e + u * er[0] + d * ed[0] - 14.0
    n = camera.center_n + u * er[1] + d * ed[1] + 12.0
    wide = scene.__dict__.get("_wide_outline")
    if wide is None:
        wide = scene._wide_outline = ndimage.gaussian_filter(soft[::8, ::8], 2.6)
    v = ndimage.map_coordinates(wide, [((N_MAX - n) * 2 - 4.0) / 8, ((e - E_MIN) * 2 - 4.0) / 8], order=1, cval=0.0)
    v = np.clip((v - 0.12) / 0.62, 0.0, 1.0)
    v = v * v * (3 - 2 * v)
    rgb *= (1.0 - 0.44 * v)[:, :, None]
    mat[v > 0.02] = code


@njit(cache=True, parallel=True)
def paint_faces(fi, fz, us, y0, dd, sp, cp, zex, base_z, plinth_z, lake_z, ce, cn, er0, er1, ed0, ed1, soft, dem, lake, bathy,
                zbuf, rgb, mat, obj, norm):
    """fi: lattice row of the cut edge seen through this pixel (-1 none), fz: height on that face."""
    H, W = fi.shape
    h, w = soft.shape
    for r in prange(H):
        for x in range(W):
            i = fi[r, x]
            if i < 0:
                continue
            z = fz[r, x]
            d = y0 + i * dd
            e = ce + us[x] * er0 + d * ed0; n = cn + us[x] * er1 + d * ed1
            fc = (e - E_MIN) * 2 - 0.5; fr = (N_MAX - n) * 2 - 0.5
            gx = _bil(soft, fr, fc + 2.0) - _bil(soft, fr, fc - 2.0)
            gy = _bil(soft, fr - 2.0, fc) - _bil(soft, fr + 2.0, fc)
            g = math.sqrt(gx * gx + gy * gy) + 1e-6
            ri = min(h - 1, max(0, int(fr + 0.5))); ci = min(w - 1, max(0, int(fc + 0.5)))
            floor = max(_bil(bathy, fr, fc), plinth_z + 7.0)
            water = lake[ri, ci] > 0 and lake_z - floor > 0.45
            top = lake_z if water else _bil(dem, fr, fc)
            depth = top - z
            up = z - plinth_z
            q = _hash(int(math.floor(e * 2.0)) + 31 * int(math.floor(n * 2.0)), int(math.floor(z * 2.5)))
            warp = 3.2 * math.sin(e * 0.0055 + n * 0.0031) + 1.6 * math.cos(e * 0.013 - n * 0.0095) + 0.7 * math.sin(e * 0.031 + n * 0.024)
            b = z + warp
            v = 0.50 * math.sin(b * 0.28) + 0.30 * math.sin(b * 0.71 + 1.3) + 0.20 * math.cos(b * 1.45 - 0.6)
            v += 0.05 * (vnoise(e * 0.3 + n * 0.3, z * 1.2) - 0.5)
            if v > 0.52:
                R, G, B = 160.0, 141.0, 108.0
            elif v > 0.18:
                R, G, B = 147.0, 133.0, 111.0
            elif v < -0.34:
                R, G, B = 95.0, 89.0, 82.0
            else:
                R, G, B = 115.0, 111.0, 103.0
            k = 0.97 + 0.06 * q + 0.05 * (vnoise(e * 0.06 + n * 0.06, z * 0.5) - 0.5)
            R *= k; G *= k; B *= k
            m = 2
            if not water:
                soil = 2.6 + 0.6 * math.sin(e * 0.18 + n * 0.15)
                turf = 0.60 + 0.22 * math.sin(e * 0.35 + n * 0.28) + 0.35 * vnoise((e + n) * 1.8, 1.0)
                if depth < turf:
                    R, G, B = (88.0, 128.0, 60.0) if depth < turf - 0.28 else (62.0, 92.0, 46.0)
                elif depth < soil:
                    k = 0.92 + 0.16 * q
                    R, G, B = 94.0 * k, 71.0 * k, 52.0 * k
                elif depth < 11.0 + 2.0 * vnoise((e + n) * 0.12, 5.0):
                    if q < 0.13:
                        R, G, B = 184.0, 176.0, 158.0
                    elif q > 0.88:
                        R, G, B = 108.0, 103.0, 96.0
                    else:
                        k = 0.96 + 0.08 * q
                        R, G, B = 156.0 * k, 137.0 * k, 105.0 * k
            elif z >= floor:
                m = 3
                t1 = min(1.0, depth / 12.0); t2 = min(1.0, max(0.0, (depth - 12.0) / 30.0))
                R = _mix(58.0, _mix(30.0, 16.0, t2), t1); G = _mix(134.0, _mix(88.0, 46.0, t2), t1); B = _mix(130.0, _mix(106.0, 74.0, t2), t1)
                s = abs(((e * 0.18 + n * 0.18 + z * 0.75) % 24.0) - 3.0)          # slanting rays of light in the water
                a = (1.0 - _sstep(0.6, 3.0, s)) * math.exp(-depth / 13.0)
                R += 16.0 * a; G += 24.0 * a; B += 22.0 * a
                a = 0.35 * (1.0 - _sstep(0.0, 1.8, z - floor))
                R = _mix(R, 56.0, a); G = _mix(G, 98.0, a); B = _mix(B, 92.0, a)
                a = 1.0 - _sstep(0.12, 0.42, depth)
                R = _mix(R, 196.0, a); G = _mix(G, 232.0, a); B = _mix(B, 230.0, a)
            elif floor - z <= 1.6:
                k = 0.90 + 0.2 * q
                R, G, B = 126.0 * k, 120.0 * k, 107.0 * k
            if up < 2.4:
                R, G, B, m = 44.0, 47.0, 55.0, 2
            elif up < 3.0:
                R, G, B, m = 82.0, 87.0, 98.0, 2
            dep = cp * d - sp * (z - base_z) * zex + 0.10
            if dep >= zbuf[r, x]:
                continue
            zbuf[r, x] = dep
            rgb[r, x, 0] = R; rgb[r, x, 1] = G; rgb[r, x, 2] = B
            mat[r, x] = m; obj[r, x] = 0
            norm[r, x, 0] = -gx / g; norm[r, x, 1] = -gy / g; norm[r, x, 2] = 0.12
