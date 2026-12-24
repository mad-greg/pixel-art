"""Bilinear look-ups into the half-metre rasters, compiled."""

from __future__ import annotations

import numpy as np
from numba import njit, prange


@njit(cache=True, parallel=True, fastmath=False)
def bilinear(arr, fr, fc, jump, out):
    """Sample arr at fractional rows / columns; across steps higher than `jump` the nearest cell wins (jump < 0: never)."""
    h, w = arr.shape
    for i in prange(len(fr)):
        r = min(max(fr[i], 0.0), h - 1.0); c = min(max(fc[i], 0.0), w - 1.0)
        r0 = int(r); c0 = int(c)
        r1 = min(r0 + 1, h - 1); c1 = min(c0 + 1, w - 1)
        y = np.float32(r - r0); x = np.float32(c - c0)
        a = np.float32(arr[r0, c0]); b = np.float32(arr[r0, c1]); p = np.float32(arr[r1, c0]); q = np.float32(arr[r1, c1])
        if jump >= 0 and max(a, b, p, q) - min(a, b, p, q) > jump:
            out[i] = np.float32(arr[r0 if y < 0.5 else r1, c0 if x < 0.5 else c1])
        else:
            out[i] = (a * (1 - x) + b * x) * (1 - y) + (p * (1 - x) + q * x) * y


@njit(cache=True, parallel=True)
def bilinear_rgb(arr, fr, fc, out):
    h, w, _ = arr.shape
    for i in prange(len(fr)):
        r = min(max(fr[i], 0.0), h - 1.0); c = min(max(fc[i], 0.0), w - 1.0)
        r0 = int(r); c0 = int(c)
        r1 = min(r0 + 1, h - 1); c1 = min(c0 + 1, w - 1)
        y = np.float32(r - r0); x = np.float32(c - c0)
        for k in range(3):
            out[i, k] = (np.float32(arr[r0, c0, k]) * (1 - x) + np.float32(arr[r0, c1, k]) * x) * (1 - y) + (
                np.float32(arr[r1, c0, k]) * (1 - x) + np.float32(arr[r1, c1, k]) * x) * y


HALF = np.arange(65536, dtype=np.uint16).view(np.float16).astype(np.float32)      # every half-precision number there is


@njit(cache=True, parallel=True)
def bilinear_half(arr, half, fr, fc, jump, out):
    """Same as `bilinear` for float16 rasters, handed over as uint16 bit patterns."""
    h, w = arr.shape
    for i in prange(len(fr)):
        r = min(max(fr[i], 0.0), h - 1.0); c = min(max(fc[i], 0.0), w - 1.0)
        r0 = int(r); c0 = int(c)
        r1 = min(r0 + 1, h - 1); c1 = min(c0 + 1, w - 1)
        y = np.float32(r - r0); x = np.float32(c - c0)
        a = half[arr[r0, c0]]; b = half[arr[r0, c1]]; p = half[arr[r1, c0]]; q = half[arr[r1, c1]]
        if jump >= 0 and max(a, b, p, q) - min(a, b, p, q) > jump:
            out[i] = half[arr[r0 if y < 0.5 else r1, c0 if x < 0.5 else c1]]
        else:
            out[i] = (a * (1 - x) + b * x) * (1 - y) + (p * (1 - x) + q * x) * y
