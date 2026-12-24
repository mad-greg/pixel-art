"""One record per house and per wall: colour, storeys, kind of house, balconies, chimneys and dormers.

    python -m pipeline.facade_profiles

Sources, strongest first:
  1. the straightened aerial views of the walls (facade_survey.py): wall colour
  2. the laser survey: balcony platforms, chimneys, lift housings, dormers
  3. the federal building register: storeys, year of construction, use, number of flats
  4. what is usual for a house of that age, use and size in this town, for whatever these leave open. Windows belong
     here: the photographs are too steep to read single windows, so they follow storeys, wall length and age.
"""

from __future__ import annotations

import csv
import io
import json
import subprocess
import zipfile

import numba as nb
import numpy as np

from .config import RAW_CACHE_DIR
from .facade_survey import CELL, OUT, SURVEYS, ground_at, ground_heights, load_buildings, wall_planes

REGISTER_URL = "https://public.madd.bfs.admin.ch/zh.zip"
COMMUNES = {"135"}                                   # Kilchberg; neighbours at the rim have no entry and use the defaults

# median facade of the town, the anchor of the colour scale: a slightly warm white
TOWN_WALL = np.array([229.0, 223.0, 209.0])


def register() -> list[dict]:
    """Entries of the federal register of buildings for the town."""
    p = RAW_CACHE_DIR / "gwr" / "kilchberg.json"
    if not p.exists():
        p.parent.mkdir(exist_ok=True)
        z = p.parent / "zh.zip"
        subprocess.run(["curl", "-sf", "--retry", "3", "-o", str(z), REGISTER_URL], check=True)
        with zipfile.ZipFile(z) as f:
            text = io.TextIOWrapper(f.open("gebaeude_batiment_edificio.csv"), encoding="utf-8-sig")
            rows = [r for r in csv.DictReader(text, delimiter="\t") if r["GGDENR"] in COMMUNES]
        json.dump(rows, open(p, "w"))
        z.unlink()
    return json.load(open(p))


PERIOD_YEAR = {"8011": 1890, "8012": 1932, "8013": 1953, "8014": 1965, "8015": 1975, "8016": 1983, "8017": 1988,
               "8018": 1993, "8019": 1998, "8020": 2003, "8021": 2008, "8022": 2013, "8023": 2019}


def match_register(V, bi, st, meta, numbers: dict | None = None) -> np.ndarray:
    """Year, storeys, use class and flats of every model building; 0 where the register knows nothing.

    numbers: filled with federal building number (EGID) -> model building.
    """
    out = np.zeros((len(meta), 5))
    rows = [r for r in register() if r["GSTAT"] in ("1003", "1004") and r["GKODE"]]
    pts = np.array([[float(r["GKODE"]), float(r["GKODN"])] for r in rows])
    roof = st == 1
    T, tb = V[roof][:, :, :2], bi[roof]
    lo, hi = T.min(1), T.max(1)
    hits: dict[int, list[int]] = {}
    centre = np.array([[m["e"], m["n"]] for m in meta])
    for i, p in enumerate(pts):
        c = np.nonzero((lo[:, 0] <= p[0]) & (hi[:, 0] >= p[0]) & (lo[:, 1] <= p[1]) & (hi[:, 1] >= p[1]))[0]
        b = -1
        for t in c:
            a, q, r = T[t]
            d = (q[1] - r[1]) * (a[0] - r[0]) + (r[0] - q[0]) * (a[1] - r[1])
            if abs(d) < 1e-9:
                continue
            u = ((q[1] - r[1]) * (p[0] - r[0]) + (r[0] - q[0]) * (p[1] - r[1])) / d
            v = ((r[1] - a[1]) * (p[0] - r[0]) + (a[0] - r[0]) * (p[1] - r[1])) / d
            if u >= -0.01 and v >= -0.01 and u + v <= 1.01:
                b = int(tb[t])
                break
        if b < 0:
            d2 = ((centre - p) ** 2).sum(1)
            if d2.min() < 36.0:
                b = int(d2.argmin())
        if b >= 0:
            hits.setdefault(b, []).append(i)
            if numbers is not None:
                numbers[int(rows[i]["EGID"])] = b
    num = lambda s: float(s) if s else 0.0
    for b, ii in hits.items():
        # the entry with the most flats and storeys speaks for the house, an outbuilding in the same outline does not
        r = max((rows[i] for i in ii), key=lambda r: (num(r["GANZWHG"]) > 0, num(r["GASTW"]), num(r["GAREA"])))
        year = num(r["GBAUJ"]) or PERIOD_YEAR.get(r["GBAUP"], 0)
        out[b] = year, num(r["GASTW"]), num(r["GKLAS"]), sum(num(rows[i]["GANZWHG"]) for i in ii), len(ii)
    return out


# ---------------------------------------------------------------------------------------------------------------------
# Colour
# ---------------------------------------------------------------------------------------------------------------------

def wall_pictures():
    """All straightened views: (survey, wall, picture rows upwards, slope of the view, certainty of the lean)."""
    for name in SURVEYS:
        p = OUT / f"walls_{name}.npz"
        if not p.exists():
            continue
        z = np.load(p)
        data = z["data"]
        for k, at, h, w, slope, sure in z["index"]:
            at, h, w = int(at), int(h), int(w)
            yield name, int(k), data[at : at + h * w * 4].reshape(h, w, 4), float(slope), float(sure)


@nb.njit(cache=True, fastmath=True)
def _common(px, key):
    """Middle of the largest cloud of similar colours, lighter clouds first."""
    count = np.zeros(48 * 48 * 48, np.int32)
    for k in key:
        count[k] += 1
    best, score, share = np.zeros(3, np.float32), -1.0, 0.0
    for _ in range(12):
        v = int(np.argmax(count))
        if count[v] == 0:
            break
        count[v] = 0
        c = np.zeros(3)
        n = 0
        for i in range(len(px)):
            if key[i] == v:
                c += px[i]
                n += 1
        c /= n
        for _ in range(3):
            s, n = np.zeros(3), 0
            for i in range(len(px)):
                if abs(px[i, 0] - c[0]) < 20 and abs(px[i, 1] - c[1]) < 20 and abs(px[i, 2] - c[2]) < 20:
                    s += px[i]
                    n += 1
            if n == 0:
                break
            c = s / n
        part = n / len(px)
        q = part * (0.35 + (0.30 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255.0)
        if q > score:
            score, share = q, part
            best[:] = c.astype(np.float32)
    return best, share


def plaster(a: np.ndarray):
    """Colour of the bare wall in a view, the share of the wall it covers and its pixels. None if too little is seen.

    The foot of a wall hides behind hedges and cars and its top shows eaves and gutter, so the middle counts; there the
    most common colour is taken, lighter ones first: windows are darker, trees greener.
    """
    rows = np.nonzero((a[:, :, 3] > 0).mean(1) > 0.25)[0]
    if len(rows) < 10:
        return None
    lo, hi = rows[0], rows[-1]
    m = a[int(lo + 0.45 * (hi - lo)) : int(lo + 0.88 * (hi - lo)) + 1]
    every = max(1, int((m.shape[0] * m.shape[1] / 5000) ** 0.5))
    m = m[::every, ::every]
    px = m[m[:, :, 3] > 0][:, :3].astype(np.float32)
    if len(px) * every * every < 50 or len(px) < 25:
        return None
    green = (px[:, 1] - px[:, 0] > 6) & (px[:, 1] - px[:, 2] > 6)
    n = len(px)
    px = px[~green]
    if len(px) < 0.35 * n or len(px) < 20:
        return None
    q = np.stack([px @ np.array([0.30, 0.59, 0.11], np.float32) / 12.0, (px[:, 0] - px[:, 1]) / 6.0 + 20, (px[:, 1] - px[:, 2]) / 6.0 + 20], 1)
    q = q.astype(np.int64).clip(0, 47)
    best, share = _common(px, q[:, 0] * 2304 + q[:, 1] * 48 + q[:, 2])
    return best, len(px) * every * every * share, float(share)


def _weighted(v: np.ndarray, w: np.ndarray, q: float) -> float:
    o = np.argsort(v)
    c = np.cumsum(w[o])
    return float(v[o][np.searchsorted(c, q * c[-1])])


def wall_samples(W_: np.ndarray) -> np.ndarray:
    """Plaster colour in every usable view: survey, wall, azimuth, slope, certainty, r, g, b, pixels, share."""
    rec = []
    for s, k, a, slope, sure in wall_pictures():
        if slope < 0.05 or a.shape[1] < 12:
            continue
        p = plaster(a)
        if p is not None:
            az = np.degrees(np.arctan2(W_[k, 1], W_[k, 2])) % 360
            rec.append((SURVEYS.index(s), k, az, slope, sure, *p[0], p[1], p[2]))
    return np.array(rec)


def true_colours(R: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Samples freed from the light of their photograph: colour, and how well lit the wall was (0..1).

    In every survey and direction the brightest walls are white ones; they show the colour of the light there.
    """
    Y = R[:, 5:8] @ np.array([0.30, 0.59, 0.11])
    est = np.zeros((len(R), 3))
    lit = np.zeros(len(R))
    white = np.array([243.0, 241.0, 235.0])
    for s in range(len(SURVEYS)):
        refs = np.zeros((24, 3))
        for b in range(24):
            q = np.nonzero((R[:, 0] == s) & (np.abs((R[:, 2] - b * 15 + 180) % 360 - 180) < 26))[0]
            if len(q) < 12:
                continue
            top = q[Y[q] >= np.percentile(Y[q], 86)]
            refs[b] = np.median(R[top, 5:8], axis=0)
        known = refs[:, 0] > 0
        full = np.percentile(refs[known].mean(1), 90)
        for b in range(24):
            if not known[b]:
                refs[b] = refs[known].mean(0)
        q = np.nonzero(R[:, 0] == s)[0]
        f = R[q, 2] / 15.0
        i = f.astype(int) % 24
        t = (f - np.floor(f))[:, None]
        ref = refs[i] * (1 - t) + refs[(i + 1) % 24] * t
        est[q] = R[q, 5:8] / ref * white
        lit[q] = np.clip((ref.mean(1) / full - 0.62) / 0.33, 0.05, 1.0)
    return est, lit


def house_colours(R: np.ndarray, est: np.ndarray, lit: np.ndarray, W_: np.ndarray, n: int, since: np.ndarray):
    """Wall colour of every house and how sure it is (0 = no view)."""
    owner = W_[R[:, 1].astype(int), 0].astype(int)
    rgb, sure = np.zeros((n, 3)), np.zeros(n)
    Y = est @ np.array([0.30, 0.59, 0.11])
    # shade from trees and neighbours only takes light away: compare with what a wall in the open would show
    w = np.minimum(R[:, 8], 4000) ** 0.5 * np.clip(R[:, 3] / 0.12, 0.3, 1.3) * lit**1.5 * np.clip(R[:, 4] / 4.0, 0.4, 1.2)
    raw = R[:, 5:8]
    y0 = raw @ np.array([0.30, 0.59, 0.11])
    w = w * np.clip((y0 - 45.0) / 95.0, 0.03, 1.0)                          # deep shade shows the sky's blue, not the wall
    w = w * np.where((raw[:, 2] > raw[:, 0] + 8) & (y0 < 125), 0.08, 1.0)
    leafy = (raw[:, 1] > raw[:, 0] + 3) & (raw[:, 1] > raw[:, 2] + 8) & (y0 < 190)
    w = w * np.where(leafy, 0.10, 1.0) * np.clip((R[:, 9] - 0.10) / 0.35, 0.15, 1.0)
    taken = np.array([int(s[1:]) for s in SURVEYS])[R[:, 0].astype(int)]
    w = w * np.where(taken > since[owner], 1.0, 1e-6)                        # older pictures show the house that stood there before
    order = np.argsort(owner, kind="stable")
    cut = np.searchsorted(owner[order], np.arange(n + 1))
    for b in range(n):
        k = order[cut[b] : cut[b + 1]]
        if not len(k):
            continue
        y = _weighted(Y[k], w[k], 0.62)
        g = k[(Y[k] >= 0.72 * y) & (Y[k] <= 1.35 * y)]
        r = _weighted(est[g, 0] / Y[g], w[g], 0.5)
        bl = _weighted(est[g, 2] / Y[g], w[g], 0.5)
        gr = (1.0 - 0.30 * r - 0.11 * bl) / 0.59
        rgb[b] = np.array([r, gr, bl]) * y
        sure[b] = w[k].sum()
    return np.clip(rgb, 20, 246), sure


# ---------------------------------------------------------------------------------------------------------------------
# Structure
# ---------------------------------------------------------------------------------------------------------------------

SHED, OLD, INTERWAR, POSTWAR, MODERN, NEW, PUBLIC, WORKS, BARN = range(9)
NB = 24                                              # points of a wall's top and foot line


def wall_lines(V, tri_wall, W_, dem):
    """Top edge and ground line of every wall at NB points along it."""
    n = len(W_)
    top = np.full((n, NB), -1e9)
    k = tri_wall
    q = np.nonzero(k >= 0)[0]
    w = W_[k[q]]
    u = V[q, :, 0] * -w[:, 2:3] + V[q, :, 1] * w[:, 1:2]
    span = np.maximum(0.05, w[:, 5] - w[:, 4])
    for a, b in ((0, 1), (1, 2), (2, 0)):
        for s in np.linspace(0, 1, 97):
            f = (u[:, a] * (1 - s) + u[:, b] * s - w[:, 4]) / span * NB
            z = V[q, a, 2] * (1 - s) + V[q, b, 2] * s
            np.maximum.at(top, (k[q], np.clip(f.astype(int), 0, NB - 1)), z)
    for i in np.nonzero((top < -1e8).any(1))[0]:
        good = np.nonzero(top[i] > -1e8)[0]
        top[i] = np.interp(np.arange(NB), good, top[i][good]) if len(good) else W_[i, 7]
    s = (np.arange(NB) + 0.5) / NB
    uu = W_[:, 4:5] + s * (W_[:, 5:6] - W_[:, 4:5])
    off = W_[:, 3:4] + 0.45
    foot = ground_at(dem, W_[:, 1:2] * off - W_[:, 2:3] * uu, W_[:, 2:3] * off + W_[:, 1:2] * uu)
    return top, np.maximum(foot, W_[:, 6:7])


def storeys(meta, reg, pitched, W_, top, foot):
    """Eaves line, storey height and storeys below the eaves of every house. Floor lines hang from the eaves, so a
    house on the slope shows its garden floor on the lake side."""
    n = len(meta)
    eave, h, count = np.zeros(n), np.zeros(n), np.zeros(n, int)
    L = W_[:, 5] - W_[:, 4]
    for b in range(n):
        k = np.nonzero((W_[:, 0] == b) & (L > 1.5))[0]
        if not len(k):
            eave[b], h[b], count[b] = meta[b]["z_roof"], 2.8, 1
            continue
        edge = top[k][:, 1:-1].min(1) if pitched[b] else np.median(top[k], 1)
        ground = foot[k].mean(1)
        w = L[k] * np.maximum(0.1, edge - ground) ** 2
        z, g = _weighted(edge, w, 0.5), _weighted(ground, w, 0.5)
        rise = max(2.3, z - g)
        known = int(reg[b, 1])
        lo, hi = max(1, int(np.ceil((rise - 0.3) / 3.5))), max(1, int((rise + 0.1) / 2.45))
        options = range(lo, max(lo, hi) + 1)
        cost = lambda c: abs((rise - 0.25) / c - 2.85) + (0.0 if not known else 0.25 * abs(c - known) + (0.25 if c < known - 1 else 0.0))
        c = min(options, key=cost)
        eave[b], count[b], h[b] = z, c, float(np.clip((rise - 0.25) / c, 2.45, 4.4))
    return eave, h, count


def house_kinds(meta, reg, pitched):
    """What sort of house: age and use decide windows, shutters, surrounds and plinth."""
    kind = np.zeros(len(meta), np.uint8)
    for b, m in enumerate(meta):
        year, floors, use, flats, _ = reg[b]
        area = m["footprint_w"] * m["footprint_l"]
        if use in (1242, 1252) or m["height"] < 4.0 or area < 40 or min(m["footprint_w"], m["footprint_l"]) < 4.2 or (use == 1274 and area < 90 and m["height"] < 5.5):
            kind[b] = SHED
        elif use in (1271, 1276, 1278):
            kind[b] = BARN
        elif use in (1251, 1230, 1220) and area > 250:
            kind[b] = WORKS
        elif use in (1261, 1263, 1264, 1265, 1272):
            kind[b] = PUBLIC
        else:
            year = year or (1925 if pitched[b] else 1978)
            kind[b] = OLD if year < 1919 else INTERWAR if year < 1946 else POSTWAR if year < 1976 else MODERN if year < 2006 else NEW
    return kind


def balconies(W_, top, foot, dem, dsm, plan_mask, eave, h):
    """Platforms beside walls in the laser survey: wall, from, to (along the wall), depth, height above sea."""
    found = []
    L = W_[:, 5] - W_[:, 4]
    for k in np.nonzero((L > 2.6) & (W_[:, 7] - foot.mean(1) > 4.6))[0]:
        b, nx, ny, off, u0, u1, z0, z1 = W_[k]
        b = int(b)
        us = np.arange(u0 + 0.25, u1 - 0.2, 0.25)
        ds = np.array([0.6, 0.9, 1.2, 1.5, 1.8, 2.1, 2.5])
        e = nx * (off + ds[:, None]) - ny * us
        n = ny * (off + ds[:, None]) + nx * us
        z = ground_at(dsm, e, n)
        g = np.interp(us, np.linspace(u0, u1, NB), foot[k])
        t = np.interp(us, np.linspace(u0, u1, NB), top[k])
        roofed = ground_at(plan_mask, e, n) > 0
        hh = z - g
        ok = (hh > 2.1) & (z < t - 1.3) & ~roofed
        base = np.median(np.where(ok[:3], z[:3], np.nan), 0) if ok[:3].any() else np.full(len(us), np.nan)
        flat = ok[:3].sum(0) >= 2
        spread = np.where(ok[:3], z[:3], np.nan)
        with np.errstate(all="ignore"):
            flat &= (np.nanmax(spread, 0) - np.nanmin(spread, 0)) < 0.9
        i = 0
        while i < len(us):
            if not flat[i]:
                i += 1
                continue
            j = i
            while j + 1 < len(us) and flat[j + 1] and abs(np.nanmin(spread[:, j + 1]) - np.nanmin(spread[:, i])) < 0.8:
                j += 1
            if us[j] - us[i] >= 1.6:
                zz = np.where(ok[:, i : j + 1], z[:, i : j + 1], np.nan)
                low = np.nanpercentile(zz[:3], 25)
                rough = np.nanstd(zz[:3])
                deep = [d for q, d in enumerate(ds) if np.nanmean(ok[q, i : j + 1] & (np.abs(z[q, i : j + 1] - low) < 1.3)) > 0.6]
                if rough < 0.55 and deep:
                    found.append((k, us[i] - u0 - 0.15, us[j] - u0 + 0.15, max(1.0, min(2.6, deep[-1] + 0.2)), low))
            i = j + 1
    return np.array(found)


def roof_objects(V, bi, st, meta, dsm, pitched):
    """Chimneys, lift housings and dormers that stand out of the modelled roof in the laser survey."""
    from scipy import ndimage as ndi

    from .roof_survey import STEP, plan_of

    order = np.argsort(bi, kind="stable")
    cut = np.searchsorted(bi[order], np.arange(len(meta) + 1))
    out = []
    for b, m in enumerate(meta):
        if m["objektart"] not in ("Gebaeude Einzelhaus", "Im Bau"):
            continue
        p = plan_of(b, V, st, order, cut)
        if p is None:
            continue
        zz, who, _, x0, y1 = p
        s = int(round(0.5 / STEP))
        gh, gw = zz.shape[0] // s, zz.shape[1] // s
        if gh < 6 or gw < 6:
            continue
        Z = np.where(who >= 0, zz, np.nan)[: gh * s, : gw * s].reshape(gh, s, gw, s)
        inside = (who[: gh * s, : gw * s].reshape(gh, s, gw, s) >= 0).all((1, 3))
        inside = ndi.binary_erosion(inside)
        with np.errstate(all="ignore"):
            roof = np.where(inside, np.nan_to_num(Z, nan=0).max((1, 3)), np.nan)
        e = x0 + (np.arange(gw) + 0.5) * 0.5
        n = y1 - (np.arange(gh) + 0.5) * 0.5
        E, N = np.meshgrid(e, n)
        d = ground_at(dsm, E, N) - roof
        d = np.where(np.isnan(d), 0, d)
        lab, cnt = ndi.label(d > 0.45)
        if cnt == 0 or (d[inside] > 0.45).mean() > 0.35:                 # trees over the roof, or the house was rebuilt
            continue
        for i, sl in enumerate(ndi.find_objects(lab), 1):
            q = lab[sl] == i
            area = q.sum() * 0.25
            peak = float(np.percentile(d[sl][q], 80))
            box = (sl[1].stop - sl[1].start) * 0.5, (sl[0].stop - sl[0].start) * 0.5
            if area < 0.5 or area > 60 or peak > 5.0 or q.mean() < 0.5:
                continue
            ring = ndi.binary_dilation(lab == i, iterations=2) & (lab == 0) & inside
            if ring.sum() < 4 or np.abs(d[ring]).mean() > 0.35 or d[sl][q].std() > 0.9:
                continue
            ce, cn = (E[sl][q] * d[sl][q]).sum() / d[sl][q].sum(), (N[sl][q] * d[sl][q]).sum() / d[sl][q].sum()
            z = float(np.nanmedian(roof[sl][q]))
            kind = 0 if area <= 1.75 and peak > 0.6 else (1 if not pitched[b] else 2)
            if kind == 2 and (area < 2.5 or peak < 0.7):
                continue
            A = np.stack([E[ring] - ce, N[ring] - cn, np.ones(ring.sum())], 1)       # slope of the roof under it
            gx, gy = np.linalg.lstsq(A, roof[ring], rcond=None)[0][:2]
            g = float(np.hypot(gx, gy))
            a, across = E[sl][q] - ce, N[sl][q] - cn
            wide = float(np.ptp(-a * gy + across * gx) / g + 0.4) if g > 0.1 else box[0]
            out.append((b, kind, ce, cn, z, peak, max(0.5, box[0] - 0.2), max(0.5, box[1] - 0.2), gx, gy, wide))
    return np.array(out)


def build() -> None:
    V, Nrm, bi, st, meta = load_buildings()
    dem = ground_heights()
    dsm = np.load(RAW_CACHE_DIR / "scene_streets" / "dsm_05m.npy", mmap_mode="r")
    n = len(meta)
    roof = st == 1
    steep = np.bincount(bi[roof & (np.abs(Nrm[:, 2]) < 0.93)], minlength=n)
    pitched = steep / np.maximum(1, np.bincount(bi[roof], minlength=n)) >= 0.18
    tri_wall, W_ = wall_planes(V, Nrm, bi, st)
    top, foot = wall_lines(V, tri_wall, W_, dem)
    reg = match_register(V, bi, st, meta)
    print(f"[profiles] register knows {(reg[:, 4] > 0).sum()} of {n} houses, storeys of {(reg[:, 1] > 0).sum()}")
    eave, h, count = storeys(meta, reg, pitched, W_, top, foot)
    kind = house_kinds(meta, reg, pitched)
    R = wall_samples(W_)
    est, lit = true_colours(R)
    since = np.where(reg[:, 0] >= 2015, reg[:, 0], 0)
    rgb, sure = house_colours(R, est, lit, W_, n, since)
    print(f"[profiles] wall colour measured for {(sure > 0).sum()} houses")
    mask = np.load(RAW_CACHE_DIR / "bldg_roof_mask_05m.npy", mmap_mode="r")
    bal = balconies(W_, top, foot, dem, dsm, mask, eave, h)
    print(f"[profiles] {len(bal)} balcony platforms on {len({int(W_[int(r[0]), 0]) for r in bal})} houses")
    obj = roof_objects(V, bi, st, meta, dsm, pitched)
    print(f"[profiles] on the roofs: {(obj[:, 1] == 0).sum()} chimneys, {(obj[:, 1] == 1).sum()} housings, {(obj[:, 1] == 2).sum()} dormers")
    np.savez_compressed(OUT / "profiles.npz", tri_wall=tri_wall, walls=W_, top=top, foot=foot, register=reg, eave=eave, storey=h,
                        storeys=count, kind=kind, rgb=rgb, sure=sure, balconies=bal, roof_objects=obj)


if __name__ == "__main__":
    build()
