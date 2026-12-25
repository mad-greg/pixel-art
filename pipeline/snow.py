"""Fresh snow on the finished albedo picture: roofs, meadows, branches; streets are ploughed or carry wheel tracks."""

from __future__ import annotations

import math

from numba import njit, prange

from .smooth_ground import _hash, _mix, _sstep, vnoise


@njit(cache=True, parallel=True)
def lay_snow(gx0, gy0, ss, surf, norm, rgb):
    """Cover `rgb` in place. gx0, gy0: picture position of this window, so neighbouring tiles agree."""
    H, W = surf.shape
    for r in prange(H):
        for c in range(W):
            s = surf[r, c]
            if s == 0 or s == 9 or s == 19:
                continue
            x = (c + gx0) / ss; y = (r + gy0) / ss
            R = rgb[r, c, 0]; G = rgb[r, c, 1]; B = rgb[r, c, 2]
            lum = 0.30 * R + 0.59 * G + 0.11 * B
            nz = norm[r, c, 2]
            big = vnoise(x * 0.030, y * 0.052)
            mid = vnoise(x * 0.16 + 9.0, y * 0.28)
            q = _hash(int(math.floor(x / 2.0)), int(math.floor(y)))
            keep = 0.10                                               # how much of the texture below still shows
            if s >= 64:
                a = (s - 64) / 15.0
                a = _sstep(0.10, 0.72, a + 0.10 * (mid - 0.5)) * 0.96
            elif 20 <= s < 40:
                a = 0.94 * norm[r, c, 0]
                keep = 0.16
            elif s == 40:
                a = 0.86 if mid + 0.35 * (q - 0.5) > 0.30 else 0.22
                if nz < 0.8:
                    a *= 0.45
                keep = 0.30
            elif s == 41:
                a = 0.985 * _sstep(0.22, 0.52, nz)
                keep = 0.16
            elif s == 42:
                a = 0.92 * _sstep(0.55, 0.85, nz)
            elif s == 43:
                a = 0.88 * _sstep(0.45, 0.80, nz)
                keep = 0.20
            elif s == 4:
                a = 0.96 if G >= R else 0.30
            elif s == 3:
                a = 0.74 + 0.22 * big
                keep = 0.35
            elif s == 6:
                a = (0.88 + 0.08 * big) * _sstep(0.30, 0.75, nz)       # trodden, a little greyer than the meadows
                keep = 0.22
            elif s == 7:
                a = 0.86 + 0.10 * big
                keep = 0.25
            elif s == 8:
                a = 0.12 if (lum > 190.0 or lum < 86.0) else 0.74 + 0.22 * mid
                keep = 0.40
            elif s == 12:                                             # on the winter cover of a pool
                a = 0.94 * _sstep(0.45, 0.80, nz)
                keep = 0.40
            elif s == 13:
                a = 0.80 * _sstep(0.45, 0.80, nz)
                keep = 0.35
            else:                                                     # meadows, pitches: a few blades poke through
                a = 0.99
                if q > 0.985 and big < 0.55:
                    a = 0.45
                a *= 0.80 + 0.20 * _sstep(0.46, 0.80, nz)             # thinner on steep banks
            if a <= 0.0:
                continue
            t = 1.0 + 0.030 * (big - 0.5) + 0.016 * (mid - 0.5)
            k = 1.0 + keep * max(-0.6, min(0.35, (lum - 135.0) / 135.0))
            rgb[r, c, 0] = _mix(R, 207.0 * t * k, a)
            rgb[r, c, 1] = _mix(G, 215.0 * t * k, a)
            rgb[r, c, 2] = _mix(B, 227.0 * t * k, a)
