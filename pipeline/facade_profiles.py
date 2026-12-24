"""One record per house and per wall: colour, material, storeys, window grid, balconies, shutters.

    python -m pipeline.facade_profiles

Sources, strongest first:
  1. the straightened aerial views of the walls (facade_survey.py): wall colour, window columns and rows, balcony bands
  2. the federal building register (storeys, year of construction, use, number of flats)
  3. what is usual for a house of that age, use and size in this town, for whatever the first two leave open
"""

from __future__ import annotations

import csv
import io
import json
import subprocess
import zipfile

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


def match_register(V, bi, st, meta) -> np.ndarray:
    """Year, storeys, use class and flats of every model building; 0 where the register knows nothing."""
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


def plaster(a: np.ndarray):
    """Colour of the bare wall in a view, the share of the wall it covers and its pixels. None if too little is seen.

    The foot of a wall hides behind hedges and cars and its top shows eaves and gutter, so the middle counts; there the
    most common colour is taken, lighter ones first: windows are darker, trees greener.
    """
    rows = np.nonzero((a[:, :, 3] > 0).mean(1) > 0.25)[0]
    if len(rows) < 10:
        return None
    lo, hi = rows[0], rows[-1]
    m = a[int(lo + 0.32 * (hi - lo)) : int(lo + 0.90 * (hi - lo)) + 1]
    px = m[m[:, :, 3] > 0][:, :3].astype(np.float32)
    if len(px) < 50:
        return None
    green = (px[:, 1] - px[:, 0] > 6) & (px[:, 1] - px[:, 2] > 6)
    n = len(px)
    px = px[~green]
    if len(px) < 0.35 * n or len(px) < 40:
        return None
    y = px @ np.array([0.30, 0.59, 0.11], np.float32)
    q = np.stack([y / 12.0, (px[:, 0] - px[:, 1]) / 6.0 + 20, (px[:, 1] - px[:, 2]) / 6.0 + 20], 1).astype(int).clip(0, 47)
    key = q[:, 0] * 2304 + q[:, 1] * 48 + q[:, 2]
    vals, count = np.unique(key, return_counts=True)
    best, score = None, -1.0
    for v in vals[np.argsort(-count)[:12]]:
        c = px[key == v].mean(0)
        for _ in range(3):
            near = np.abs(px - c).max(1) < 20
            c = px[near].mean(0)
        s = near.mean() * (0.35 + (c @ np.array([0.30, 0.59, 0.11])) / 255.0)
        if s > score:
            best, score, share = c, s, near.mean()
    return best, len(px) * share, float(share)


def _weighted(v: np.ndarray, w: np.ndarray, q: float) -> float:
    o = np.argsort(v)
    c = np.cumsum(w[o])
    return float(v[o][np.searchsorted(c, q * c[-1])])


def wall_samples(W_: np.ndarray) -> np.ndarray:
    """Plaster colour in every usable view: survey, wall, azimuth, slope, certainty, r, g, b, pixels, share."""
    rec = []
    for s, k, a, slope, sure in wall_pictures():
        if slope < 0.05:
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


def house_colours(R: np.ndarray, est: np.ndarray, lit: np.ndarray, W_: np.ndarray, n: int):
    """Wall colour of every house and how sure it is (0 = no view)."""
    owner = W_[R[:, 1].astype(int), 0].astype(int)
    rgb, sure = np.zeros((n, 3)), np.zeros(n)
    Y = est @ np.array([0.30, 0.59, 0.11])
    # shade from trees and neighbours only takes light away: compare with what a wall in the open would show
    w = np.minimum(R[:, 8], 4000) ** 0.5 * np.clip(R[:, 3] / 0.12, 0.3, 1.3) * lit**1.5 * np.clip(R[:, 4] / 4.0, 0.4, 1.2)
    order = np.argsort(owner, kind="stable")
    cut = np.searchsorted(owner[order], np.arange(n + 1))
    for b in range(n):
        k = order[cut[b] : cut[b + 1]]
        if not len(k):
            continue
        y = _weighted(Y[k], w[k], 0.70)
        g = k[Y[k] >= 0.72 * y]
        r = _weighted(est[g, 0] / Y[g], w[g], 0.5)
        bl = _weighted(est[g, 2] / Y[g], w[g], 0.5)
        gr = (1.0 - 0.30 * r - 0.11 * bl) / 0.59
        rgb[b] = np.array([r, gr, bl]) * y
        sure[b] = w[k].sum()
    return np.clip(rgb, 20, 246), sure
