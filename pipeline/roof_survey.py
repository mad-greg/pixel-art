"""Real roofs: a clean straight-down picture of every roof, joined from the aerial surveys.

    python -m pipeline.roof_survey

Every survey is moved back by the lean of the house (facade_survey.py), so ridges, roof windows, chimneys, solar panels
and terraces lie where the model has them, and brought to one exposure. The median of the surveys has no parked shadows,
no passing leaves and little noise. Slopes that face away from the sun are lifted to the tone of the lit ones; light is
added again by the renderer. Stored house by house at 10 cm.
"""

from __future__ import annotations

from multiprocessing import Pool

import numba as nb
import numpy as np

from .facade_survey import OUT, Photo, _raster, _tile_order, ground_at, ground_heights, load_buildings

STEP = 0.10
USE = ["z2024", "z2026", "f2025"]                     # the three latest: what has been built or fitted since is there
_job: dict = {}


@nb.njit(cache=True, fastmath=True)
def _move_back(img, zz, who, x0, y1, lx, ly, gz, we, no, res, out, ok):
    h, w = zz.shape
    H, W = img.shape[0], img.shape[1]
    for r in range(h):
        for c in range(w):
            if who[r, c] < 0:
                continue
            dz = zz[r, c] - gz
            fx = (x0 + (c + 0.5) * STEP + dz * lx - we) * res - 0.5
            fy = (no - (y1 - (r + 0.5) * STEP) - dz * ly) * res - 0.5
            x, y = int(fx), int(fy)
            if x < 0 or y < 0 or x >= W - 1 or y >= H - 1:
                continue
            ax, ay = fx - x, fy - y
            s = 0.0
            for q in range(3):
                v = (img[y, x, q] * (1 - ax) + img[y, x + 1, q] * ax) * (1 - ay) + (img[y + 1, x, q] * (1 - ax) + img[y + 1, x + 1, q] * ax) * ay
                out[r, c, q] = v
                s += v
            ok[r, c] = s > 6.0


def _start(name, V, bi, st, order, cut) -> None:
    nb.set_num_threads(1)
    _job.update(photo=Photo(name), lean=np.load(OUT / f"lean_{name}.npy"), V=V, bi=bi, st=st, order=order, cut=cut, dem=ground_heights())


def plan_of(b, V, st, order, cut):
    """Height and top triangle of the roof of house b on a 10 cm grid."""
    k = order[cut[b] : cut[b + 1]]
    k = k[st[k] == 1]
    if not len(k):
        return None
    P = V[k]
    x0, x1 = np.floor(P[:, :, 0].min() * 2) / 2, P[:, :, 0].max()
    y0, y1 = P[:, :, 1].min(), np.ceil(P[:, :, 1].max() * 2) / 2
    w, h = int(np.ceil((x1 - x0) / STEP)) + 1, int(np.ceil((y1 - y0) / STEP)) + 1
    if w < 8 or h < 8:
        return None
    zz, who = np.full((h, w), -1e9), np.full((h, w), -1, np.int64)
    _raster((P[:, :, 0] - x0) / STEP, (y1 - P[:, :, 1]) / STEP, P[:, :, 2], zz, who, 0)
    return zz, who, k, x0, y1


def _one(b):
    p = plan_of(b, _job["V"], _job["st"], _job["order"], _job["cut"])
    if p is None:
        return b, None, None
    zz, who, k, x0, y1 = p
    h, w = zz.shape
    lx, ly = _job["lean"][b, :2]
    own = _job["V"][_job["order"][_job["cut"][b] : _job["cut"][b + 1]]].reshape(-1, 3)
    gz = float(np.median(ground_at(_job["dem"], own[:, 0], own[:, 1])))
    m = 0.3 * float(own[:, 2].max() - gz) + 1.0
    img, we, no = _job["photo"].window(x0 - m, y1 - h * STEP - m, x0 + w * STEP + m, y1 + m)
    out, ok = np.zeros((h, w, 3), np.float32), np.zeros((h, w), np.bool_)
    if min(img.shape[:2]) > 8:
        _move_back(img.astype(np.float32), zz, who, x0, y1, lx, ly, gz, we, no, float(_job["photo"].res), out, ok)
    return b, (out + 0.5).astype(np.uint8), ok


def survey(name: str) -> None:
    V, _, bi, st, meta = load_buildings()
    order = np.argsort(bi, kind="stable")
    cut = np.searchsorted(bi[order], np.arange(len(meta) + 1))
    parts, index, at = [], np.zeros((len(meta), 3), np.int64), 0
    with Pool(3, _start, (name, V, bi, st, order, cut)) as pool:
        for b, out, ok in pool.imap(_one, _tile_order(meta), chunksize=24):
            if out is None:
                continue
            index[b] = at, *ok.shape
            parts.append(np.dstack([out, ok.astype(np.uint8) * 255]).reshape(-1))
            at += parts[-1].size
    np.savez(OUT / f"roof_{name}.npz", index=index, data=np.concatenate(parts))
    print(f"[roofs] {name}: {(index[:, 1] > 0).sum()} roofs, {at / 4e6:.0f} M pixels", flush=True)


def _load_join(names, V, Nrm, st, order, cut) -> None:
    files = [np.load(OUT / f"roof_{n}.npz") for n in names]
    D = [f["data"] for f in files]
    # one exposure: channel by channel the spread of tones of the first survey
    curves, qs = [], np.linspace(1, 99, 25)
    ref = D[0].reshape(-1, 4)[::23]
    ref = ref[ref[:, 3] > 0]
    for d in D:
        p = d.reshape(-1, 4)[::23]
        p = p[p[:, 3] > 0]
        curves.append([np.interp(np.arange(256), np.percentile(p[:, c], qs), np.percentile(ref[:, c], qs)).astype(np.float32) for c in range(3)])
    org = np.zeros((len(cut) - 1, 2))
    for b in range(len(org)):
        if files[0]["index"][b][1]:
            org[b] = plan_of(b, V, st, order, cut)[3:5]
    _job.update(plants=solar_plants(files[0]["index"], org, V, st, order, cut), index=files[0]["index"], D=D, curves=curves, V=V, Nrm=Nrm, st=st, order=order, cut=cut)


def solar_plants(index, origin, V, st, order, cut) -> dict:
    """House -> area of its solar panels in m2, from the federal register of power plants (188 in the frame)."""
    import json
    from scipy import ndimage as ndi

    out, shared = {}, []
    for q in json.load(open(OUT / "solar_plants.json"))["results"]:
        e, n = q["geometry"]["coordinates"]
        p = q["properties"]
        kw = float(p["total_power"].split()[0])
        year = int(p["beginning_of_operation"].split(".")[-1])
        best = (1.5, -1)                                             # the point lies on its house, or a step beside it
        for b in np.nonzero((index[:, 1] > 0) & (np.abs(origin[:, 0] - e) < 120) & (np.abs(origin[:, 1] - n) < 120))[0]:
            _, h, w = index[b]
            x, y = (e - origin[b, 0]) / STEP, (origin[b, 1] - n) / STEP
            if not (-15 < x < w + 15 and -15 < y < h + 15):
                continue
            who = plan_of(b, V, st, order, cut)[1]
            yy, xx = np.nonzero(who[::4, ::4] >= 0)
            if len(yy):
                best = min(best, (np.hypot(xx * 4 - x, yy * 4 - y).min() * STEP, b))
        if best[1] >= 0:
            area = kw * float(np.interp(year, [2008, 2024], [7.4, 4.9]))
            out[best[1]] = out.get(best[1], 0.0) + area
            if kw > 60 and area > 0.45 * index[best[1], 1] * index[best[1], 2] * STEP * STEP:
                shared.append((best[1], area))
    known = set(out)
    for b, area in shared:                                           # one plant on the roofs of a whole estate
        near = np.hypot(*(origin - origin[b]).T) < 130
        for o in np.nonzero(near & (index[:, 1] * index[:, 2] * STEP * STEP > 250))[0]:
            if o not in known:
                out[o] = max(out.get(o, 0.0), area / 4)
    return out


def _panels(raw, seen, inside, face, newest: int, area: float):
    """Where the panels lie: dark blue rectangles in the newest survey, up to the area the register gives.

    Houses the register does not know get only what cannot be anything else (warm-water collectors, mostly).
    """
    from scipy import ndimage as ndi

    look, blue = [], None
    for i, (p, s) in enumerate(zip(raw, seen)):
        q = np.stack([ndi.uniform_filter(p[:, :, c].astype(np.float32), 3 if area else 5) for c in range(3)], 2)
        y = q @ np.array([0.30, 0.59, 0.11], np.float32)
        d = q[:, :, 2] - q[:, :, 0]
        look.append(s & inside & (y > 44) & (y < 118) & (d > np.where(y < 95, 3 if area else 11, np.where((face == 8) & (area > 0), 3, 11))))
        if i == newest:
            blue = d - 0.25 * y + 25 - np.where(np.isin(face, (0, 7)), 24, 0)    # hardly ever on a north slope
    k = 5 if area else 9
    m = ndi.binary_opening(ndi.binary_closing(look[newest], np.ones((3, 3))), np.ones((k, k)))
    lab, n = ndi.label(m)
    out = np.zeros(inside.shape, bool)
    before = np.logical_or.reduce([l for i, l in enumerate(look) if i != newest])
    found = []
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        q = lab[sl] == i
        size = q.sum() * STEP * STEP
        if size < 0.8:
            continue
        yy, xx = np.nonzero(q)
        xy = np.stack([xx - xx.mean(), yy - yy.mean()], 1)
        _, ax = np.linalg.eigh(xy.T @ xy)
        r = xy @ ax
        fill = size / (np.ptp(r[:, 0]) * np.ptp(r[:, 1]) * STEP * STEP + 1e-6)
        if area:
            found.append((float(np.median(blue[sl][q])) + 14 * fill, size, sl, q))
        elif 3.0 < size < 40 and fill > 0.72 and before[sl][q].mean() > 0.7 and not np.isin(face[sl][q], (0, 7)).mean() > 0.3:
            out[sl] |= q
    left = 1.25 * area
    for score, size, sl, q in sorted(found, key=lambda f: -f[0]):
        if left < 1.0:
            break
        if size > 1.25 * left:                                       # keep the bluest part of a region that is too large
            v = ndi.uniform_filter(np.where(q, blue[sl], -60).astype(np.float32), 9)
            q = q & (v >= np.quantile(v[q], 1 - left / size))
            size = left
        out[sl] |= q
        left -= size
    return out


def _join_one(b):
    from scipy import ndimage as ndi

    a0, h, w = _job["index"][b]
    if h == 0:
        return b, None, None, None
    zz, who, k, x0, y1 = plan_of(b, _job["V"], _job["st"], _job["order"], _job["cut"])
    inside = who >= 0
    if inside.sum() < 40:
        return b, None, None, None
    v, raw = np.empty((3, h, w, 3), np.float32), []
    seen = np.empty((3, h, w), bool)
    for i, d in enumerate(_job["D"]):
        p = d[a0 : a0 + h * w * 4].reshape(h, w, 4)
        seen[i] = p[:, :, 3] > 0
        raw.append(p[:, :, :3])
        for c in range(3):
            v[i, :, :, c] = _job["curves"][i][c][p[:, :, c]]
    v[~seen] = np.where(seen.any(0), 0, 128)[None].repeat(3, 0)[~seen][:, None]
    new = USE.index("z2026")                                         # re-roofed since: the newest picture alone counts
    lum = v @ np.array([0.30, 0.59, 0.11], np.float32)
    both = inside & seen.all(0)
    if both.sum() > 400:
        lit = [float(np.percentile(lum[i][both], 70)) for i in range(3)]
        old = [l for i, l in enumerate(lit) if i != new]
        if min(abs(lit[new] - l) for l in old) > 34 and abs(old[0] - old[1]) < 22:
            v[:] = v[new]
            seen[:] = seen[new]
            print(f"[roofs] house {b} has a new roof", flush=True)
    n_ok = seen.sum(0)
    lo, hi = v.min(0), np.where(seen[..., None], v, -1).max(0)
    m = np.where((n_ok == 3)[..., None], v.sum(0) - v.min(0) - v.max(0), np.where((n_ok == 0)[..., None], 128.0, hi))
    # slopes: group by direction, lift each to the lightest large one
    n = _job["Nrm"][k][np.maximum(who, 0)]
    up = np.abs(n[:, :, 2])
    az = (np.degrees(np.arctan2(n[:, :, 0], n[:, :, 1])) // 45).astype(int) % 8
    face = np.where(up > 0.965, 8, az)
    green = (m[:, :, 1] - m[:, :, 0] > 7) & (m[:, :, 1] - m[:, :, 2] > 9)
    solar = _panels(raw, seen, inside, face, USE.index("z2026"), _job["plants"].get(b, 0.0))
    med = {}
    for f in range(9):
        q = inside & (face == f) & ~green & ~solar
        if q.sum() > 150:
            med[f] = np.median(m[q], 0)
    pitched = [c for f, c in med.items() if f < 8]
    if pitched:
        best = max(pitched, key=lambda c: c.sum())
        for f, c in med.items():
            if f < 8:
                m[inside & (face == f)] *= np.clip(best / np.maximum(c, 12), 1.0, 2.2)
    q = inside & ~green & ~solar
    tone = np.median(m[q], 0) if q.sum() > 60 else (np.median(m[inside & ~solar], 0) if (inside & ~solar).sum() > 60 else np.array([120.0, 112, 108]))
    for c in range(3):
        m[:, :, c] = ndi.median_filter(m[:, :, c], 5)
    a = np.dstack([np.clip(m, 0, 255).astype(np.uint8), np.where(solar, 128, inside * 255).astype(np.uint8)])
    return b, a, (x0, y1), tone


def join() -> None:
    """Middle one of the three surveys in one exposure, slopes brought to one light."""
    V, Nrm, bi, st, meta = load_buildings()
    order = np.argsort(bi, kind="stable")
    cut = np.searchsorted(bi[order], np.arange(len(meta) + 1))
    n = len(meta)
    parts, index, at = [], np.zeros((n, 3), np.int64), 0
    origin, tone = np.zeros((n, 2)), np.zeros((n, 3), np.float32)
    _load_join(USE, V, Nrm, st, order, cut)
    with Pool(3) as pool:                                            # the pictures are shared with the children
        for b, a, o, c in pool.imap(_join_one, range(n), chunksize=16):
            if a is None:
                continue
            index[b] = at, *a.shape[:2]
            origin[b], tone[b] = o, c
            parts.append(a.reshape(-1))
            at += a.size
    np.savez(OUT / "roofs.npz", index=index, origin=origin, tone=tone, data=np.concatenate(parts))
    print(f"[roofs] joined {len(parts)} roofs", flush=True)


if __name__ == "__main__":
    import sys

    todo = sys.argv[1:] or [*USE, "join"]
    for what in todo:
        join() if what == "join" else survey(what)
