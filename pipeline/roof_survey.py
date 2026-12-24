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
USE = ["z2024", "z2020", "z2021", "z2018", "z2026", "f2025", "f2022"]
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


def join() -> None:
    """Median of the surveys in one exposure, slopes brought to one light."""
    from scipy import ndimage as ndi

    V, Nrm, bi, st, meta = load_buildings()
    order = np.argsort(bi, kind="stable")
    cut = np.searchsorted(bi[order], np.arange(len(meta) + 1))
    S = [np.load(OUT / f"roof_{n}.npz") for n in USE if (OUT / f"roof_{n}.npz").exists()]
    index = S[0]["index"]
    D = [s["data"] for s in S]
    # one exposure: channel by channel the spread of tones of the reference survey
    curves = []
    ref = D[0].reshape(-1, 4)[::7]
    ref = ref[ref[:, 3] > 0]
    qs = np.linspace(1, 99, 25)
    for d in D:
        p = d.reshape(-1, 4)[::7]
        p = p[p[:, 3] > 0]
        curves.append([np.interp(np.arange(256), np.percentile(p[:, c], qs), np.percentile(ref[:, c], qs)).astype(np.float32) for c in range(3)])
    parts, out_index, at = [], np.zeros((len(meta), 3), np.int64), 0
    origin, tone = np.zeros((len(meta), 2)), np.zeros((len(meta), 3), np.float32)
    for b in range(len(meta)):
        a0, h, w = index[b]
        if h == 0:
            continue
        zz, who, k, x0, y1 = plan_of(b, V, st, order, cut)
        views = np.full((len(D), h, w, 3), np.nan, np.float32)
        for i, d in enumerate(D):
            p = d[a0 : a0 + h * w * 4].reshape(h, w, 4)
            for c in range(3):
                views[i, :, :, c] = curves[i][c][p[:, :, c]]
            views[i][p[:, :, 3] == 0] = np.nan
        inside = who >= 0
        if inside.sum() < 40:
            continue
        with np.errstate(all="ignore"):
            import warnings

            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                m = np.nanmedian(views, 0)
        m[np.isnan(m)] = 128.0
        # slopes: group by direction, lift each to the lightest large one
        n = Nrm[k][np.maximum(who, 0)]
        up = np.abs(n[:, :, 2])
        az = (np.degrees(np.arctan2(n[:, :, 0], n[:, :, 1])) // 45).astype(int) % 8
        face = np.where(up > 0.965, 8, az)
        green = (m[:, :, 1] - m[:, :, 0] > 7) & (m[:, :, 1] - m[:, :, 2] > 9)
        med = {}
        for f in range(9):
            q = inside & (face == f) & ~green
            if q.sum() > 150:
                med[f] = np.median(m[q], 0)
        pitched = {f: c for f, c in med.items() if f < 8}
        if pitched:
            best = max(pitched.values(), key=lambda c: c.sum())
            for f, c in pitched.items():
                q = inside & (face == f)
                g = np.clip(best / np.maximum(c, 12), 1.0, 2.2)
                m[q] = m[q] * g
        q = inside & ~green
        tone[b] = np.median(m[q], 0) if q.sum() > 60 else np.median(m[inside], 0)
        for c in range(3):
            m[:, :, c] = ndi.median_filter(m[:, :, c], 3)
        a = np.dstack([np.clip(m, 0, 255).astype(np.uint8), inside.astype(np.uint8) * 255])
        out_index[b] = at, h, w
        origin[b] = x0, y1
        parts.append(a.reshape(-1))
        at += a.size
    np.savez(OUT / "roofs.npz", index=out_index, origin=origin, tone=tone, data=np.concatenate(parts))
    print(f"[roofs] joined {len(parts)} roofs from {len(D)} surveys", flush=True)


if __name__ == "__main__":
    import sys

    todo = sys.argv[1:] or [*USE, "join"]
    for what in todo:
        join() if what == "join" else survey(what)
