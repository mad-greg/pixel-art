"""The outline of the lake as the surveyors drew it: straight quay walls, sharp harbour corners, reed belts in the water.

    python3 -m pipeline.shoreline              # a few seconds

Writes <cache>/scene_streets/lake_sdf.npy: 0.5 on the shore line, 1 out in the water, 0 on land, from exact distances to
the surveyed edges. Where survey and terrain disagree by more than a metre (landfill, boat ramps) the terrain holds.
"""

from __future__ import annotations

import numpy as np
from numba import njit
from scipy import ndimage
from scipy.special import erf

from .config import E_MIN, N_MAX, RAW_CACHE_DIR
from .land_survey import OUT, load, rings

REACH = 5.0                                                           # metres to both sides of the line that are measured


@njit(cache=True)
def _fill(rows, cols, part, first, inside):
    """Even-odd filling at exact cell centres; `part` = ring by ring vertices in cells, `first` = where rings start."""
    h, w = inside.shape
    for y in range(rows[0], rows[1]):
        xs = []
        for k in range(len(first) - 1):
            for i in range(first[k], first[k + 1]):
                j = i + 1 if i + 1 < first[k + 1] else first[k]
                ya, yb = part[i, 1], part[j, 1]
                if (ya <= y) != (yb <= y):
                    xs.append(part[i, 0] + (y - ya) / (yb - ya) * (part[j, 0] - part[i, 0]))
        xs.sort()
        for q in range(0, len(xs) - 1, 2):
            for x in range(max(cols[0], int(np.ceil(xs[q]))), min(cols[1], int(np.floor(xs[q + 1])) + 1)):
                inside[y, x] = True


@njit(cache=True)
def _reach(segs, reach, best):
    """Distance (in cells) from every cell near a segment to the nearest one."""
    h, w = best.shape
    for ax, ay, bx, by in segs:
        dx, dy = bx - ax, by - ay
        l2 = max(dx * dx + dy * dy, 1e-12)
        for y in range(max(0, int(min(ay, by) - reach)), min(h, int(max(ay, by) + reach) + 2)):
            for x in range(max(0, int(min(ax, bx) - reach)), min(w, int(max(ax, bx) + reach) + 2)):
                t = min(1.0, max(0.0, ((x - ax) * dx + (y - ay) * dy) / l2))
                d = np.hypot(x - ax - t * dx, y - ay - t * dy)
                if d < best[y, x]:
                    best[y, x] = d


def main() -> None:
    soft = np.load(RAW_CACHE_DIR / "scene_05m_derived" / "lake_sdf_05m.npy").astype(np.float32)
    old = soft >= 0.5
    h, w = old.shape
    inside, edges = np.zeros((h, w), np.bool_), []
    for f in load("bodenbedeckung_f"):
        if f["properties"]["art"] not in ("stehendes Gewässer", "Schilfgürtel"):
            continue
        g = f["geometry"]
        for poly in g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]:
            rs = [np.stack([(np.asarray(r)[:, 0] - E_MIN) * 2 - 0.5, (N_MAX - np.asarray(r)[:, 1]) * 2 - 0.5], 1) for r in poly]
            rs = [r[:-1] if np.allclose(r[0], r[-1]) else r for r in rs]
            part, first = np.concatenate(rs), np.cumsum([0] + [len(r) for r in rs])
            lo, hi = part.min(0), part.max(0)
            if hi[0] < 0 or hi[1] < 0 or lo[0] > w or lo[1] > h:
                continue
            _fill((max(0, int(lo[1])), min(h, int(hi[1]) + 2)), (0, w), part, first, inside)
            for r in rs:
                n = np.roll(r, -1, 0)
                for a, b in zip(r, n):                               # short pieces, so that borders between two sheets of water can go
                    if max(a[0], b[0]) < -20 or min(a[0], b[0]) > w + 20 or max(a[1], b[1]) < -20 or min(a[1], b[1]) > h + 20:
                        continue
                    k = max(1, int(np.ceil(np.hypot(*(b - a)) / 2.0)))
                    p = a + (b - a) * (np.arange(k + 1) / k)[:, None]
                    edges.append(np.concatenate([p[:-1], p[1:]], 1))
    segs = np.concatenate(edges)
    mid, along = (segs[:, :2] + segs[:, 2:]) / 2, segs[:, 2:] - segs[:, :2]
    across = np.stack([-along[:, 1], along[:, 0]], 1) / np.maximum(np.hypot(along[:, 0], along[:, 1]), 1e-9)[:, None]
    sides = [ndimage.map_coordinates(inside.astype(np.float32), (mid + s * 0.9 * across).T[::-1], order=0, mode="nearest") > 0.5 for s in (1, -1)]
    shore = segs[~(sides[0] & sides[1])]
    best = np.full((h, w), REACH * 2, np.float32)
    _reach(shore, REACH * 2, best)
    d = np.where(inside, -best, best) / 2                             # metres, negative in the water
    out = (0.5 * (1.0 - erf(d / (0.475 * np.sqrt(2.0))))).astype(np.float32)
    lab, k = ndimage.label((old != inside) & (np.abs(d) > 1.0))
    size = np.bincount(lab.ravel(), minlength=k + 1)
    size[0] = 0
    keep = ndimage.gaussian_filter(ndimage.binary_dilation(size[lab] >= 8, iterations=5).astype(np.float32), 1.5)
    keep = np.clip(keep * 1.6, 0, 1)
    out = out * (1 - keep) + soft * keep
    OUT.mkdir(parents=True, exist_ok=True)
    np.save(OUT / "lake_sdf.npy", out.astype(np.float16))
    print(f"[shore] {len(shore)} pieces of shore line, {int((size >= 8).sum())} places as in the terrain", flush=True)
    for i in np.argsort(-size)[: int((size >= 8).sum())]:
        yy, xx = np.nonzero(lab == i) if size[i] < 1e6 else ([0], [0])
        print(f"   {size[i] / 4:7.0f} m2 at {E_MIN + np.mean(xx) / 2:.0f}, {N_MAX - np.mean(yy) / 2:.0f}: {'water' if old[yy[0], xx[0]] else 'land'}")


if __name__ == "__main__":
    main()
