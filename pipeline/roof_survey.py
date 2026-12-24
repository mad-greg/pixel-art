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

from .facade_profiles import match_register
from .facade_survey import OUT, Photo, _raster, _tile_order, ground_at, ground_heights, load_buildings

STEP = 0.10
ALSO = ["f2022"]                                                      # one more for the colour of the roofs
# Roofs worth drawing by hand, from the plan of the newest photograph: metres along and across the longest walls
# ("panels": rows of solar modules, "glass": roof lights behind a strip of white louvres, "hatch": vents and doors).
BY_HAND = {
    (2684117.9, 1241416.6): [                                        # Lindt Home of Chocolate
        *(("panels", *r) for r in ((0.6, 9.2, 7.0, 48.6), (9.2, 14.2, 41.6, 46.6), (15.4, 54.6, 38.6, 48.9), (9.2, 28.2, 7.0, 14.4),
                                   (28.7, 59.6, 9.2, 14.4), (60.0, 75.6, 7.0, 14.4), (78.0, 90.0, 10.8, 14.6), (82.6, 90.0, 14.6, 31.2),
                                   (14.3, 75.6, 17.0, 20.1), (20.6, 41.0, 20.5, 21.7), (43.6, 70.0, 20.5, 21.7), (73.6, 75.4, 21.7, 32.5))),
        *(("glass", a, a + 12.3, 22.9, 33.3) for a in (17.9, 32.1, 46.1, 60.2)),
        *(("hatch", a - 0.8, a + 0.8, d - 0.8, d + 0.8) for a, d in ((31.3, 34.4), (42.3, 34.4), (77.8, 29.6), (78.0, 22.6), (14.8, 31.6), (14.8, 22.2))),
        ("hatch", 9.0, 14.4, 48.4, 49.8),
    ],
}
WINDS = {w: 45 * i for i, w in enumerate(("Norden", "Nordost", "Osten", "Südost", "Süden", "Südwest", "Westen", "Nordwest"))}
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
    _job["model"] = V, *(load_buildings()[i] for i in (2, 3, 4))
    boxes = {}
    for r in np.load(OUT / "profiles.npz")["roof_objects"]:         # chimneys and dormers with the shade beside them
        boxes.setdefault(int(r[0]), []).append((r[2], r[3], 0.75 + 0.6 * float(np.hypot(r[6], r[7]))))
    more = [np.load(OUT / f"roof_{n}.npz") for n in ALSO]            # for the colour alone
    assert all((f["index"] == files[0]["index"]).all() for f in more)
    where = np.array([(q["e"], q["n"]) for q in _job["model"][3]])
    _job["by_hand"] = {int(np.hypot(*(where - k).T).argmin()): p for k, p in BY_HAND.items()}
    typical = []
    for d in (*D, *(f["data"] for f in more)):
        p = d.reshape(-1, 4)[::23]
        typical.append(np.log(np.maximum(np.percentile(p[p[:, 3] > 0][:, :3], 68, axis=0), 8.0)))
    _job["typical"] = np.array(typical, np.float32)
    _job.update(more=[f["data"] for f in more], objects=boxes, plants=solar_plants(files[0]["index"], org, V, st, order, cut), index=files[0]["index"], D=D, curves=curves, V=V, Nrm=Nrm, st=st, order=order, cut=cut)


def solar_plants(index, origin, V, st, order, cut) -> dict:
    """House -> (area of its solar panels in m2, directions they face in degrees), from the federal register of power plants."""
    import json
    from scipy import ndimage as ndi

    out, shared = {}, []
    numbers: dict[int, int] = {}
    match_register(*_job["model"], numbers)
    for q in json.load(open(OUT / "solar_plants.json"))["results"]:
        e, n = q["geometry"]["coordinates"]
        p = q["properties"]
        kw = float(p["total_power"].split()[0])
        year = int(p["beginning_of_operation"].split(".")[-1])
        own = numbers.get(int(p["egid"] or 0), -1)                    # by building number; without one the point lies on its house, or a step beside it
        best = (0.0, own) if own >= 0 and index[own, 1] else (1.5, -1)
        for b in () if best[1] >= 0 else np.nonzero((index[:, 1] > 0) & (np.abs(origin[:, 0] - e) < 120) & (np.abs(origin[:, 1] - n) < 120))[0]:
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
            faces = [WINDS[w] for w in p.get("detail_orientation_de") or () if w in WINDS]
            had = out.get(best[1], (0.0, []))
            out[best[1]] = had[0] + area, had[1] + faces
            if kw > 60 and area > 0.45 * index[best[1], 1] * index[best[1], 2] * STEP * STEP:
                shared.append((best[1], area))
    known = set(out)
    for b, area in shared:                                           # one plant on the roofs of a whole estate
        near = np.hypot(*(origin - origin[b]).T) < 130
        for o in np.nonzero(near & (index[:, 1] * index[:, 2] * STEP * STEP > 250))[0]:
            if o not in known:                                       # its flat roofs, that is
                out[o] = max(out.get(o, (0.0,))[0], area / 4), [-1]
    return out


def _under_walls(zz, inside, rise: float, reach: float):
    """Places at the foot of a higher part of the house: loggias and set-back terraces, dark in every photograph."""
    from scipy import ndimage as ndi

    high = ndi.maximum_filter(np.where(inside, zz, -1e3), 5)
    foot = inside & (high > zz + rise)
    return inside & (ndi.distance_transform_edt(~foot) * STEP < reach)


def _rectangles(cell, least: int, most: int):
    """A ragged set of grid cells as a few plain rectangles, largest first; what is left over is dropped."""
    left, out = cell.copy(), np.zeros_like(cell)
    for _ in range(most):
        h, best = np.zeros(cell.shape[1], int), (0, None)
        for r in range(cell.shape[0]):
            h = np.where(left[r], h + 1, 0)
            stack = []
            for c in range(len(h) + 1):
                now = h[c] if c < len(h) else 0
                start = c
                while stack and stack[-1][1] >= now:
                    start, tall = stack.pop()
                    size = tall * (c - start)
                    if size > best[0]:
                        best = size, (r - tall + 1, r + 1, start, c)
                if now:
                    stack.append((start, now))
        if best[0] < least:
            break
        a, b, c, d = best[1]
        left[a:b, c:d], out[a:b, c:d] = False, True
    return out


def _panels(raw, seen, inside, face, newest: int, area: float, dark, north):
    """Where the panels lie: dark blue rectangles in the newest survey, up to the area the register gives.

    Houses the register does not know get only what cannot be anything else (warm-water collectors, mostly).
    """
    from scipy import ndimage as ndi

    look, blue = [], None
    for i, (p, s) in enumerate(zip(raw, seen)):
        q = np.stack([ndi.uniform_filter(p[:, :, c].astype(np.float32), 3 if area else 5) for c in range(3)], 2)
        y = q @ np.array([0.30, 0.59, 0.11], np.float32)
        d = q[:, :, 2] - q[:, :, 0]
        look.append(s & inside & ~dark & (y > 44) & (y < 118) & (d > np.where(y < 95, 3 if area else 11, np.where((face == 8) & (area > 0), 3, 11))))
        if i == newest:
            blue = d - 0.25 * y + 25 - 24 * north    # hardly ever on a north slope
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


def _sunlit(p, seen, usable, face) -> np.ndarray:
    """Colour of the sunlit side of a roof in one photograph; zeros if it does not show it."""
    q = usable & seen
    best = np.zeros(3, np.float32)
    for f in np.unique(face[q]) if q.sum() > 60 else ():
        r = q & (face == f)
        if r.sum() > max(60, 0.12 * q.sum()):
            c = np.median(p[r], 0).astype(np.float32)
            if c.sum() > best.sum():
                best = c
    return best


def _true_colours(lit: np.ndarray, pitched: np.ndarray) -> np.ndarray:
    """One colour per roof from several photographs, each corrected for its own exposure and haze (houses, surveys, 3)."""
    log = np.log(np.maximum(lit, 8.0))
    log[lit.sum(2) < 60] = np.nan
    mean = np.nanmedian(log[pitched], 0)                             # the typical tiled roof of the town, survey by survey
    log += np.mean([mean[-1], mean[-2]], 0)[None, None] - mean[None]
    with np.errstate(all="ignore"):
        out = np.exp(np.nanmedian(log, 1))
    return np.nan_to_num(out).astype(np.float32)


def _join_one(b):
    from scipy import ndimage as ndi

    a0, h, w = _job["index"][b]
    if h == 0:
        return b, None, None, None, None, None
    zz, who, k, x0, y1 = plan_of(b, _job["V"], _job["st"], _job["order"], _job["cut"])
    inside = who >= 0
    if inside.sum() < 40:
        return b, None, None, None, None, None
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
    n = _job["Nrm"][k][np.maximum(who, 0)]
    up = np.abs(n[:, :, 2])
    az = (np.degrees(np.arctan2(n[:, :, 0], n[:, :, 1])) // 45).astype(int) % 8
    face = np.where(up > 0.965, 8, az)
    both, fresh, keep = inside & seen.all(0), False, [new]
    if both.sum() > 400:
        lit = [float(np.percentile(lum[i][both], 70)) for i in range(3)]
        old = [l for i, l in enumerate(lit) if i != new]
        if min(abs(lit[new] - l) for l in old) > 34 and abs(old[0] - old[1]) < 22:
            v[:] = v[new]
            seen[:] = seen[new]
            fresh = True
            print(f"[roofs] house {b} has a new roof", flush=True)
    # ... or in another colour: one glance per photograph, each against the typical roof of its year
    views = raw + [d[a0 : a0 + h * w * 4].reshape(h, w, 4)[:, :, :3] for d in _job["more"]]
    full = [*seen, *(d[a0 : a0 + h * w * 4].reshape(h, w, 4)[:, :, 3] > 0 for d in _job["more"])]
    glance = np.stack([_sunlit(p, s, inside, face) for p, s in zip(views, full)])
    if (glance.sum(1) > 60).all() and not fresh:
        l = np.log(np.maximum(glance, 8.0)) - _job["typical"]
        l = np.stack([l[:, 0] - l[:, 2], l[:, 1] - (l[:, 0] + l[:, 2]) / 2, 0.45 * l.mean(1)], 1)
        far = np.linalg.norm(l[:, None] - l[None], axis=2)
        fed = USE.index("f2025")
        tint = [(p[:, :, 0].astype(np.float32) - p[:, :, 2]) / np.maximum(p.astype(np.float32).mean(2), 24) - (np.exp(w[0]) - np.exp(w[2])) / np.exp(w).mean()
                for p, w in zip(views, _job["typical"])]
        most = (np.abs(tint[new] - np.median([q for i, q in enumerate(tint) if i != new], 0))[inside] > 0.13).mean() > 0.5
        early = [i for i in range(len(l)) if i not in (new, fed)]
        others = [i for i in range(len(l)) if i != new]
        if most and far[new][others].min() > max(0.16, 1.6 * np.median([far[i, j] for i in others for j in others if i < j])):
            fresh = True
            v[:], seen[:] = v[new], seen[new]
        elif far[new, fed] < 0.12 and min(far[new][early].min(), far[fed][early].min()) > 0.2:
            fresh, keep = True, [new, fed]
            for i in range(len(v)):
                if i not in keep:
                    v[i], seen[i] = v[new], seen[new]
    n_ok = seen.sum(0)
    lo, hi = v.min(0), np.where(seen[..., None], v, -1).max(0)
    m = np.where((n_ok == 3)[..., None], v.sum(0) - v.min(0) - v.max(0), np.where((n_ok == 0)[..., None], 128.0, hi))
    # slopes: group by direction, lift each to the lightest large one
    green = (m[:, :, 1] - m[:, :, 0] > 7) & (m[:, :, 1] - m[:, :, 2] > 9)
    area, winds = _job["plants"].get(b, (0.0, []))
    bar = (face == 8) & _under_walls(zz, inside, 1.2, 2.6)
    way = np.degrees(np.arctan2(n[:, :, 0], n[:, :, 1]) + np.where(n[:, :, 2] < 0, np.pi, 0))
    if not winds:
        bar |= (face < 8) & (np.cos(np.radians(way)) > 0.35)
    if winds:                                                        # the register knows which way they face
        off = np.min([np.abs((way - w + 180) % 360 - 180) if w >= 0 else np.full(way.shape, 180.0) for w in winds], 0)
        bar |= (face < 8) & (off > 62)
    solar = _panels(raw, seen, inside, face, USE.index("z2026"), area, bar, (face < 8) & (np.cos(np.radians(way)) > 0.2) & (not winds))
    plan = _job["by_hand"].get(b)
    if plan:
        drawn, solar = _by_hand(plan, inside, *_square(8, face, n, inside), (x0, y1))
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
    alpha = inside * np.uint8(255)
    windows = _roof_windows(m, med, inside, face, n, solar, green, (x0, y1), _job["objects"].get(b, ()))
    m, things = _calm(m, zz, inside & ~solar, face, n, tone, green, (x0, y1))
    things = things + windows + _panel_grids(solar, inside, face, n, (x0, y1))
    if plan:
        things = drawn
    m = np.clip(m, 0, 255).astype(np.uint8)
    for i, (area, _) in enumerate(things[:255]):                           # pixels a drawn thing may cover: its number and a mark
        alpha[area] = 128
        m[area] = i, 0, 0
    clear = inside & ~green & ~solar
    clear = clear if clear.sum() > 200 else inside & ~solar
    if (face[clear] < 8).mean() > 0.6:                               # not the terrace of a tiled house
        clear &= face < 8
    for d in _job["more"]:
        p = d[a0 : a0 + h * w * 4].reshape(h, w, 4)
        raw.append(p[:, :, :3])
        seen = np.concatenate([seen, p[None, :, :, 3] > 0])
    lit = np.stack([_sunlit(p, s, clear, face) for p, s in zip(raw, seen)])
    if fresh:
        lit[[i for i in range(len(lit)) if i not in keep]] = 0
    return b, np.dstack([m, alpha]), (x0, y1), tone, (lit, float((face[inside] < 8).mean())), [row for _, row in things[:255]]


def _levels(on, zz) -> list:
    """Connected flat parts of a roof, one per level: (slice, mask)."""
    from scipy import ndimage as ndi

    step = np.zeros_like(on)
    dz = np.abs(np.diff(zz, axis=0)) > 0.25
    step[1:] |= dz
    dz = np.abs(np.diff(zz, axis=1)) > 0.25
    step[:, 1:] |= dz
    lab, k = ndi.label(on & ~step)
    return [(sl, lab[sl] == i) for i, sl in enumerate(ndi.find_objects(lab), 1) if (lab[sl] == i).sum() * STEP * STEP > 3.0]


def _fields(q, room, u, v, origin, colour, size) -> tuple | None:
    """An area seen in the photograph as a plain shape: whole squares of a grid that lies along the edges of the roof."""
    from scipy import ndimage as ndi

    gy, gx = np.mgrid[: q.shape[0], : q.shape[1]]
    ge, gs = origin[0] + (gx + 0.5) * STEP, origin[1] - (gy + 0.5) * STEP
    a, d = ge * u[0] + gs * u[1], ge * v[0] + gs * v[1]
    a0, d0 = np.percentile(a[q], 2), np.percentile(d[q], 2)
    ca, cd = np.floor((a - a0) / size).astype(int) + 3, np.floor((d - d0) / size).astype(int) + 3
    ok = (ca >= 0) & (cd >= 0) & (ca < 250) & (cd < 250)
    key = np.where(ok, ca * 256 + cd, 0)
    have, area = (np.bincount(key[ok & m], minlength=65536).reshape(256, 256) for m in (q, room))
    cell = (have > 0.5 * np.maximum(area, 1)) & (area > 0.5 * (size / STEP) ** 2)
    two = np.ones((2, 2))
    cell = ndi.binary_opening(ndi.binary_closing(np.pad(cell, 3), two), two)[3:-3, 3:-3] & (area > 0)
    if not cell.any():
        return None
    rows, cols = np.nonzero(cell.any(1))[0], np.nonzero(cell.any(0))[0]
    box = np.s_[rows[0] : rows[-1] + 1, cols[0] : cols[-1] + 1]
    cell[box] = _rectangles(cell[box], max(4, int(0.2 * cell.sum())), 3)
    if not cell.any():
        return None
    where = cell.reshape(-1)[key] & ok & room
    r, g, b = (int(round(float(c))) for c in np.clip(colour, 0, 255))
    return where, (3.0, u[0], u[1], a0, d0, size, size, r * 65536.0 + g * 256.0 + b)


def _stone(c) -> np.ndarray:
    """Haze tints pale slabs pink in the photographs; in clear light they are nearly neutral."""
    y = float(c @ np.array([0.30, 0.59, 0.11]))
    k = np.clip((y - 125) / 45, 0, 1)
    d = c - y
    d[1] = max(d[1], 0.55 * d[0] + 0.45 * d[2])
    return y + d * (1 - 0.55 * k)


def _calm(m, zz, on, face, n, tone, green, origin) -> tuple[np.ndarray, list]:
    """The roof as a painter would sum it up. The photograph says what is there and in which colour; the shapes are drawn.

    Every slope and every flat level has one covering. On flat levels lie planted beds (the whole level inside its
    border, or clean rectangular fields), terraces and domes. Soot, puddles and shadows are not there: the renderer
    casts its own shadows. Returns the coverings and the list of drawn things.
    """
    from scipy import ndimage as ndi

    out, things = np.empty_like(m), []
    out[:] = tone
    w = np.array([0.30, 0.59, 0.11], np.float32)
    s = np.stack([ndi.median_filter(m[:, :, c], 5) for c in range(3)], 2)
    y, y0 = s @ w, max(float(tone @ w), 12.0)
    warm, warm0 = (s[:, :, 0] - s[:, :, 2]) / np.maximum(y, 12), float(tone[0] - tone[2]) / y0
    planted = float(tone[1] - tone[0]) > 3 and float(tone[1] - tone[2]) > 12
    flat = on & (face == 8)
    uv = _square(8, face, n, on) if flat.sum() > 100 else None
    shade = _under_walls(zz, on, 1.2, 3.0)
    for sl, r in _levels(flat, zz) if uv else ():
        g, c = r & green[sl], s[sl]
        plain = r & ~green[sl]
        share = g.sum() / r.sum()
        own = _stone(np.median(c[plain], 0)) if plain.sum() > 60 else tone
        whole = np.median(c[r], 0)
        sedum = float(whole @ w) < 152 and r.sum() * STEP * STEP > 60
        if shade[sl][r].mean() > 0.6 and float(whole @ w) < 105:     # a loggia, dark in every photograph: ordinary slabs
            out[sl][r] = [168.0, 163.0, 154.0]
            continue
        if 0.10 < share <= 0.45 and sedum:                           # stonecrop, green here and red there: one covering
            out[sl][r] = whole
            own, g, plain = whole, np.zeros_like(g), r
        if share > 0.45:                                             # a planted roof: beds inside a strip of gravel
            bed = np.median(c[g], 0)
            inner = ndi.distance_transform_edt(np.pad(r, 1))[1:-1, 1:-1] * STEP > 0.55
            rim = own if plain.sum() > 60 and not planted else np.array([150.0, 146.0, 136.0])
            out[sl][r] = rim
            out[sl][r & inner] = bed
            continue
        fy, fw = max(float(own @ w), 12.0), float(own[0] - own[2]) / max(float(own @ w), 12.0)
        if abs(fy - y0) > 14 or abs(fw - warm0) > 0.14 or planted or own is whole:
            out[sl][r] = own
        else:
            own, fy, fw = tone, y0, warm0
        corner = (origin[0] + sl[1].start * STEP, origin[1] - sl[0].start * STEP)
        for q, least in ((g, 4.0), (plain & (warm[sl] > fw + 0.13) & (y[sl] > 0.62 * fy), 4.0)):
            if q is g and q.any() and float(np.median((c[:, :, 1] - c[:, :, 0])[q])) < 10:
                continue
            if q.sum() * STEP * STEP >= least:                       # beds and wooden terraces
                f = _fields(q, r, *uv, corner, np.median(c[q], 0), 1.0)
                if f and f[0].sum() * STEP * STEP >= least:
                    where = np.zeros_like(on)
                    where[sl] = f[0]
                    things.append((where, f[1]))
        if r.sum() * STEP * STEP < 45:                               # terraces: chairs and parasols change every summer
            continue
        dome = ndi.binary_opening(plain & (y[sl] > fy + 22), np.ones((5, 5)))
        edge = ndi.distance_transform_edt(np.pad(r, 1))[1:-1, 1:-1] * STEP
        lab, k = ndi.label(dome)
        found = []
        for j, s2 in enumerate(ndi.find_objects(lab), 1):            # domes and hatches: upright rectangles
            yy, xx = np.nonzero(lab[s2] == j)
            size = len(yy) * STEP * STEP
            if not 0.8 < size < 6.0 or np.median(edge[s2][yy, xx]) < 0.9:
                continue
            e, t = corner[0] + (xx + s2[1].start + 0.5) * STEP, corner[1] - (yy + s2[0].start + 0.5) * STEP
            a, d = e * uv[0][0] + t * uv[0][1], e * uv[1][0] + t * uv[1][1]
            (a0, a1), (d0, d1) = np.percentile(a, [3, 97]), np.percentile(d, [3, 97])
            la, ld = a1 - a0 + STEP, d1 - d0 + STEP
            if size < 0.72 * la * ld or max(la, ld) > 3.2 * min(la, ld):
                continue
            la, ld = (next((k for k in (1.0, 1.5, 2.0, 3.0) if s < k + 0.25), 4.0) for s in (la, ld))      # the sizes they are made in
            ce, cs = uv[0] * (a0 + a1) / 2 + uv[1] * (d0 + d1) / 2
            gy, gx = np.ogrid[: on.shape[0], : on.shape[1]]
            ge, gs = origin[0] + (gx + 0.5) * STEP - ce, origin[1] - (gy + 0.5) * STEP - cs
            where = (np.abs(ge * uv[0][0] + gs * uv[0][1]) < la / 2 + 0.2) & (np.abs(ge * uv[1][0] + gs * uv[1][1]) < ld / 2 + 0.2)
            if (where & on).sum() < 0.9 * la * ld / STEP / STEP or any((where & o).any() for _, o, _ in found):
                continue
            found.append((la * ld, where & on, (4.0, uv[0][0], uv[0][1], ce, cs, la / 2, ld / 2, 0.0)))
        things += [(o, row) for _, o, row in sorted(found, key=lambda f: -f[0])[:8]]
    for f in range(8):                                               # slopes roofed in another material
        lab, k = ndi.label(on & (face == f))
        for j, sl in enumerate(ndi.find_objects(lab), 1):
            b = (lab[sl] == j) & ~green[sl]
            if b.sum() * STEP * STEP < 6.0:
                continue
            c = np.median(s[sl][b], 0)
            if abs(float(c[0] - c[2]) / max(float(c @ w), 12.0) - warm0) > 0.17:
                out[sl][lab[sl] == j] = c * min(1.6, y0 / max(float(c @ w), 12.0))
    return out, things


def _square(face_id, face, n, inside):
    """Directions along the eaves and down the slope of one face of a roof; flat roofs follow their longest edge."""
    q = inside & (face == face_id)
    if face_id < 8:
        d = np.median(n[q], 0)[:2] * np.sign(np.median(n[q][:, 2]) + 1e-9)
        if np.hypot(*d) > 0.05:
            d = d / np.hypot(*d)
            return np.array([-d[1], d[0]]), d
    import cv2

    m = np.pad(q.astype(np.uint8), 2)
    sides = [np.zeros((1, 2))]
    for c in cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)[0]:
        c = cv2.approxPolyDP(c, 3.0, True)[:, 0].astype(float)
        sides.append(np.roll(c, -1, 0) - c)
    sides = np.concatenate(sides)
    long, way = np.hypot(*sides.T), np.arctan2(sides[:, 1], sides[:, 0]) % (np.pi / 2)
    long = np.where(long > 12, long, 0.0)                            # walls decide, not corners
    turn = np.radians(np.arange(0, 90, 0.25))
    off = np.abs((way[None] - turn[:, None] + np.pi / 4) % (np.pi / 2) - np.pi / 4)
    a = turn[np.argmax((long * np.exp(-((off / np.radians(2.0)) ** 2))).sum(1))]
    yy, xx = np.nonzero(q)                                           # and the longer extent runs along
    if np.ptp(xx * np.cos(a) + yy * np.sin(a)) < np.ptp(-xx * np.sin(a) + yy * np.cos(a)):
        a += np.pi / 2
    u = np.array([np.cos(a), -np.sin(a)])                            # rows run south
    return u, np.array([-u[1], u[0]])


def _by_hand(plan, inside, u, v, origin) -> tuple[list, np.ndarray]:
    """The drawn things of one roof from its entry in BY_HAND, and the area they cover."""
    yy, xx = np.nonzero(inside)
    e, s = origin[0] + (xx + 0.5) * STEP, origin[1] - (yy + 0.5) * STEP
    a0, d0 = (e * u[0] + s * u[1]).min(), (e * v[0] + s * v[1]).min()
    gy, gx = np.mgrid[: inside.shape[0], : inside.shape[1]]
    ge, gs = origin[0] + (gx + 0.5) * STEP, origin[1] - (gy + 0.5) * STEP
    a, d = ge * u[0] + gs * u[1] - a0, ge * v[0] + gs * v[1] - d0
    out, cover = [], np.zeros_like(inside)
    for what, a1, a2, d1, d2 in plan:
        area = inside & (a > a1) & (a < a2) & (d > d1) & (d < d2)
        cover |= area
        ca, cd = a0 + (a1 + a2) / 2, d0 + (d1 + d2) / 2
        centre = u * ca + v * cd
        if what == "panels":
            m, r = max(1, round((a2 - a1) / 1.72)), max(1, round((d2 - d1 + 0.25) / 1.30))
            row = (1.0, u[0], u[1], a0 + a1, d0 + d1, (a2 - a1) / m, (d2 - d1 + 0.25) / r, 0.19)
        else:
            row = (5.0 if what == "glass" else 4.0, u[0], u[1], *centre, (a2 - a1) / 2, (d2 - d1) / 2, 0.0)
        out.append((area, row))
    return out, cover


def _panel_grids(solar, inside, face, n, origin) -> list:
    """Solar panels as whole modules square to the roof: one grid per face, a module counts if the photograph has most of it."""
    from scipy import ndimage as ndi

    out = []
    for f in np.unique(face[solar]) if solar.any() else ():
        q = solar & (face == f)
        if q.sum() < 80:
            continue
        u, v = _square(f, face, n, inside)
        yy, xx = np.nonzero(q)
        e, s = origin[0] + (xx + 0.5) * STEP, origin[1] - (yy + 0.5) * STEP
        a, d = e * u[0] + s * u[1], e * v[0] + s * v[1]
        slope = max(0.45, float(np.median(np.abs(n[q][:, 2]))))
        ma, md = 1.72, 1.05 * slope if f < 8 else 1.30               # a module, foreshortened on the slope; with a gap between rows on flat roofs
        a0, d0 = np.percentile(a, 1.5), np.percentile(d, 1.5)
        gy, gx = np.mgrid[: face.shape[0], : face.shape[1]]
        ge, gs = origin[0] + (gx + 0.5) * STEP, origin[1] - (gy + 0.5) * STEP
        ca = np.floor((ge * u[0] + gs * u[1] - a0) / ma).astype(int)
        cd = np.floor((ge * v[0] + gs * v[1] - d0) / md).astype(int)
        ok = (ca > -3) & (cd > -3) & (ca < 200) & (cd < 200)
        key = np.where(ok, (ca + 3) * 256 + cd + 3, 0)
        count = lambda m: np.bincount(key[ok & m], minlength=203 * 256 + 256)
        have, room = count(q), count(inside & (face == f))
        full = ma * md / STEP / STEP
        cell = ((have > 0.42 * full) & (room > 0.86 * full)).reshape(-1, 256)
        closed = ndi.binary_closing(np.pad(cell, 2), np.ones((3, 3)))[2:-2, 2:-2] & (room.reshape(-1, 256) > 0.93 * full)     # gaps of one module
        cell = cell | closed
        rows, cols = np.nonzero(cell.any(1))[0], np.nonzero(cell.any(0))[0]
        if len(rows):
            box = np.s_[rows[0] : rows[-1] + 1, cols[0] : cols[-1] + 1]
            cell[box] = _rectangles(cell[box], max(3, int(0.06 * cell.sum())), 9)
        if not cell.any():
            continue
        area = cell.reshape(-1)[key] & ok
        area = ndi.binary_dilation(area, iterations=1)
        out.append((area, (1.0, u[0], u[1], a0, d0, ma, md, 0.0 if f < 8 else 0.19)))
    return out


def _roof_windows(m, med, inside, face, n, solar, green, origin, objects) -> list:
    """Roof windows on tiled slopes: small upright rectangles of glass, told from soot, shade and chimneys by shape and hue."""
    from scipy import ndimage as ndi

    out = []
    w = np.array([0.30, 0.59, 0.11], np.float32)
    for f, tone in med.items():
        if f == 8:
            continue
        q = inside & (face == f)
        base = np.maximum(tone, 12)
        ref = np.median(m[q & ~solar], 0)
        d = m - ref
        dy, warm, warm0 = d @ w, (m[:, :, 0] - m[:, :, 2]) / np.maximum(m @ w, 12), float(ref[0] - ref[2]) / max(float(ref @ w), 12)
        cool = warm < warm0 - 0.10
        hit = q & ~solar & ~green & (((np.abs(dy) > 20) & cool) | (dy > 34) | (warm < warm0 - 0.22))
        hit = ndi.binary_opening(ndi.binary_closing(hit, np.ones((3, 3))), np.ones((4, 4)))
        lab, k = ndi.label(hit)
        u, v = _square(f, face, n, inside)
        slope = max(0.45, float(np.median(np.abs(n[q][:, 2]))))
        for i, sl in enumerate(ndi.find_objects(lab), 1):
            b = lab[sl] == i
            size = b.sum() * STEP * STEP
            if not 0.35 < size < 3.4:
                continue
            yy, xx = np.nonzero(b)
            e, s = origin[0] + (xx + sl[1].start + 0.5) * STEP, origin[1] - (yy + sl[0].start + 0.5) * STEP
            a, c = e * u[0] + s * u[1], e * v[0] + s * v[1]
            (a0, a1), (c0, c1) = np.percentile(a, [3, 97]), np.percentile(c, [3, 97])
            la, lc = a1 - a0 + STEP, c1 - c0 + STEP
            if size / (la * lc) < 0.68 or not 0.45 < la < 2.6 or not 0.4 < lc / slope < 2.6:
                continue
            ce, cs = u * (a0 + a1) / 2 + v * (c0 + c1) / 2
            if any(np.hypot(ce - o[0], cs - o[1]) < o[2] for o in objects):
                continue
            wide = 0.78 if la < 0.98 else (1.14 if la < 1.34 else (1.34 if la < 1.75 else 2.3))           # the sizes roof windows come in
            tall = (0.98 if lc / slope < 1.1 else (1.18 if lc / slope < 1.5 else 1.6)) * slope
            gy, gx = np.ogrid[: face.shape[0], : face.shape[1]]
            ge, gs = origin[0] + (gx + 0.5) * STEP - ce, origin[1] - (gy + 0.5) * STEP - cs
            area = (np.abs(ge * u[0] + gs * u[1]) < wide / 2 + 0.2) & (np.abs(ge * v[0] + gs * v[1]) < tall / 2 + 0.2)
            if (area & ~q).sum() > 0.15 * area.sum():
                continue
            out.append((area, (2.0, u[0], u[1], ce, cs, wide / 2, tall / 2, 0.0)))
    return out


def join() -> None:
    """Middle one of the three surveys in one exposure, slopes brought to one light."""
    V, Nrm, bi, st, meta = load_buildings()
    order = np.argsort(bi, kind="stable")
    cut = np.searchsorted(bi[order], np.arange(len(meta) + 1))
    n = len(meta)
    parts, index, at = [], np.zeros((n, 3), np.int64), 0
    origin, tone = np.zeros((n, 2)), np.zeros((n, 3), np.float32)
    things, first = [], np.zeros(n, np.int64)                        # panels and roof windows, and where those of a house begin
    lit, pitched = np.zeros((n, len(USE) + len(ALSO), 3), np.float32), np.zeros(n, bool)
    _load_join(USE, V, Nrm, st, order, cut)
    with Pool(3) as pool:                                            # the pictures are shared with the children
        for b, a, o, c, colour, t in pool.imap(_join_one, range(n), chunksize=16):
            if a is None:
                continue
            index[b] = at, *a.shape[:2]
            origin[b], tone[b], first[b] = o, c, len(things)
            things += t
            lit[b], pitched[b] = colour[0], colour[1] > 0.7
            parts.append(a.reshape(-1))
            at += a.size
    things = np.array(things, np.float64).reshape(-1, 8)
    np.savez(OUT / "roofs.npz", index=index, origin=origin, tone=tone, data=np.concatenate(parts), things=things, first=first, colour=_true_colours(lit, pitched), lit=lit)
    print(f"[roofs] joined {len(parts)} roofs, {(things[:, 0] == 1).sum()} fields of solar panels, {(things[:, 0] == 2).sum()} roof windows", flush=True)


if __name__ == "__main__":
    import sys

    todo = sys.argv[1:] or [*USE, "join"]
    for what in todo:
        join() if what == "join" else survey(what)
