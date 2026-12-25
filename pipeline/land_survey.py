"""Ground of the official survey: yards, car parks, garden walls, stairs and pools exactly where the surveyors put them.

    python3 -m pipeline.land_survey            # after: build_streets fields; then: build_streets terrain

Source: Amtliche Vermessung, canton Zurich, open data (https://maps.zh.ch/wfs/OGDZHWFS), kept in <cache>/survey/.
Streets and paths are drawn from their own centre lines (road_network.py); what is surveyed as street or pavement beyond
them (wide pavements, squares, mouths of streets) is paved in smooth pieces here.
"""

from __future__ import annotations

import json
import os

import cv2
import numpy as np
from scipy import ndimage

from .config import E_MIN, N_MAX, RAW_CACHE_DIR

SRC, OUT = RAW_CACHE_DIR / "survey", RAW_CACHE_DIR / "scene_streets"
FINE = 4                                                              # raster cells per metre while drawing
SLAB, WARM, GRAVEL, ASPHALT, WALK, SIDE, LANE = 1, 2, 3, 4, 5, 6, 7             # what lies there; SIDE and LANE look like the streets' own


def rings(feature) -> list[np.ndarray]:
    g = feature["geometry"]
    parts = g["coordinates"] if g["type"].startswith("Multi") else [g["coordinates"]]
    if g["type"].endswith("LineString"):
        return [np.asarray(p, np.float64)[:, :2] for p in parts]
    return [np.asarray(r, np.float64)[:, :2] for p in parts for r in p]


def cells(r: np.ndarray, k: float = FINE) -> np.ndarray:
    """World metres -> fixed point raster coordinates (3 bits), pixel centres on whole numbers."""
    return np.round(np.stack([(r[:, 0] - E_MIN) * k - 0.5, (N_MAX - r[:, 1]) * k - 0.5], 1) * 8).astype(np.int32)


def load(name: str) -> list[dict]:
    return json.load(open(SRC / f"{name}.json"))["features"]


def signed(mask: np.ndarray, calm: float = 0.0) -> np.ndarray:
    """Metres to the outline, negative inside, on the half-metre grid; `calm` rounds off what is smaller than that many cells."""
    d = cv2.distanceTransform((mask == 0).astype(np.uint8), cv2.DIST_L2, 5) - cv2.distanceTransform((mask > 0).astype(np.uint8), cv2.DIST_L2, 5)
    d = d - np.sign(d) * 0.5
    if calm > 0.0:
        d = cv2.GaussianBlur(np.clip(d, -24, 24), (0, 0), calm)
    h, w = d.shape
    return (np.clip(d, -24, 24).reshape(h // 2, 2, w // 2, 2).mean((1, 3)) / FINE).astype(np.float32)


def greenness(gh: int, gw: int) -> tuple[np.ndarray, np.ndarray]:
    """What the photographs say about every half metre, before the leaves are out and in summer: above zero grows something."""
    from PIL import Image

    vote, summer = np.zeros((2, gh, gw), np.float32)

    def look(p):
        p = p.astype(np.float32)
        y = p @ np.array([0.30, 0.59, 0.11], np.float32)
        g = (2 * p[..., 1] - p[..., 0] - p[..., 2]) / np.maximum(y, 24)
        g = np.where((p[..., 0] - p[..., 1]) / np.maximum(y, 24) > 0.09, 0.0, g)     # sand and the floors of playgrounds
        return np.clip((g - 0.075) / 0.06, -1, 1) * np.clip((y - 28) / 45, 0, 1)      # deep shade says little

    photo = np.load(RAW_CACHE_DIR / "ortho_10cm.npy", mmap_mode="r")
    for r in range(0, gh, 256):
        p = np.asarray(photo[r * 5 : (r + 256) * 5, : gw * 5, :3])
        h, w = p.shape[0] // 5, p.shape[1] // 5
        vote[r : r + h, :w] += look(p[: h * 5, : w * 5].reshape(h, 5, w, 5, 3).mean((1, 3)))
    for year in ("ortho_s_2024", "ortho_s_2026"):
        for f in sorted((RAW_CACHE_DIR / "ortho_zh" / year).glob("*.jpg")):
            e, n = map(int, f.stem.split("_"))
            im = Image.open(f)
            im.draft("RGB", (800, 800))
            v = look(np.asarray(im.convert("RGB").resize((400, 400), Image.BOX)))
            c0, r0 = int(round((e - E_MIN) * 2)), int(round((N_MAX - n - 200) * 2))
            a, b, c, d = max(r0, 0), min(r0 + 400, gh), max(c0, 0), min(c0 + 400, gw)
            if b > a and d > c:
                summer[a:b, c:d] += v[a - r0 : b - r0, c - c0 : d - c0]
    return vote, summer / 2


def soft_kinds(kind: np.ndarray) -> None:
    """The kinds of paving as soft fields, so that the renderer can draw their borders as curves."""
    for k in range(1, 8):
        np.save(OUT / f"soft_yard_{k}.npy", np.round(cv2.GaussianBlur((kind == k).astype(np.float32), (0, 0), 2.2) * 200).astype(np.uint8))


def soft_walls(single: list[dict], lines: list[dict], roofs: np.ndarray) -> None:
    """Garden and retaining walls as distances on quarter-metre cells: 0.42 on the edge, so every edge comes out straight.

    Walls are thinner than the half metre of the other maps, so they are drawn sixteen times finer, strip by strip,
    and at least 0.4 m wide.
    """
    gh, gw = roofs.shape
    solid, drawn = ([[cells(r, 16.0) for r in rings(f)] for f in g if f["properties"]["artzh"] == "Mauer"] for g in (single, lines))
    soft = np.zeros((gh * 2, gw * 2), np.float32)
    pad = 6                                                          # quarter-metre rows seen beyond each strip
    for top in range(0, gh * 2, 400):
        rows = min(400, gh * 2 - top)
        strip = np.ones(((rows + 2 * pad) * 4, gw * 8), np.uint8)
        up = np.array([0, (top - pad) * 4 * 8], np.int32)
        for group, thick in ((solid, 3), (drawn, 7)):
            for rr in group:
                rr = [r - up for r in rr]
                if max(r[:, 1].max() for r in rr) < -200 or min(r[:, 1].min() for r in rr) > (strip.shape[0] + 25) * 8:
                    continue
                if group is solid:
                    cv2.fillPoly(strip, rr, 0, cv2.LINE_8, 3)        # all rings at once: a wall around a garden has a hole
                cv2.polylines(strip, rr, group is solid, 0, thick, cv2.LINE_8, 3)
        far = cv2.distanceTransform(strip, cv2.DIST_L2, 5) - cv2.distanceTransform(1 - strip, cv2.DIST_L2, 5)
        far = far.reshape(rows + 2 * pad, 4, gw * 2, 4).mean((1, 3), dtype=np.float32)[pad:pad + rows] / 16.0
        soft[top:top + rows] = np.clip(0.42 + (0.08 - far) / 1.2, 0.0, 1.0)
    lake = np.load(RAW_CACHE_DIR / "scene_05m" / "lake_mask.npy") > 0
    no = (ndimage.distance_transform_edt(~lake) < 5) | roofs         # quay walls belong to the shore, house walls to the houses
    soft[np.repeat(np.repeat(no, 2, 0), 2, 1)] = 0
    np.save(OUT / "soft_wall.tmp.npy", np.round(soft * 200).astype(np.uint8))
    os.replace(OUT / "soft_wall.tmp.npy", OUT / "soft_wall.npy")


def trim_streets(paved: np.ndarray) -> int:
    """Pavements only where the survey has them; and a street that ends in a square or at a hedge stops where the paving does."""
    from .road_network import load_strokes

    out = cv2.GaussianBlur(np.clip(cv2.distanceTransform(1 - paved, cv2.DIST_L2, 5) - cv2.distanceTransform(paved, cv2.DIST_L2, 5), -24, 24),
                           (0, 0), 2.0) / FINE
    maps = {nm: np.load(OUT / f"{nm}.npy") for nm in ("street_carr", "street_walk")}
    n = 0
    for st in load_strokes(OUT / "street_strokes.npz"):
        held = {0 if j[0] < 1.0 else -1 for j in st.joints if j[2] >= 0}
        for i in (0, -1):
            if i in held or st.elev[i] or st.length < 6.0:
                continue
            x, y, reach = (st.e[i] - E_MIN) * FINE, (N_MAX - st.n[i]) * FINE, (float(st.hw[i]) + float(st.sw[i]) + 2.5) * FINE
            x0, y0, x1, y1 = int(x - reach) - 12, int(y - reach) - 12, int(x + reach) + 13, int(y + reach) + 13
            if x0 < 0 or y0 < 0 or x1 > paved.shape[1] or y1 > paved.shape[0]:
                continue
            k = int(np.argmin(np.abs(st.s - (reach / FINE if i == 0 else st.length - reach / FINE))))
            if out[int((N_MAX - st.n[k]) * FINE), int((st.e[k] - E_MIN) * FINE)] > -0.8:       # the survey knows no street here
                continue
            yy, xx = np.mgrid[y0:y1, x0:x1]
            far = np.clip((np.hypot(xx - x, yy - y) - reach) / 12.0, 0, 1)
            limit = out[y0:y1, x0:x1] - 8.0 * far                    # fades out along the street
            if ((maps["street_walk"][y0:y1, x0:x1] < 0) & (limit > 0.3)).sum() < 1.5 * FINE * FINE:
                continue
            n += 1
            for m in maps.values():
                m[y0:y1, x0:x1] = np.maximum(m[y0:y1, x0:x1], np.round(np.clip(limit, -8, 10) * 1000).astype(m.dtype))
    carr, walk = maps["street_carr"], maps["street_walk"]
    beside = carr > 0
    edge = np.maximum(walk, np.round(np.clip(out, -8, 10) * 1000).astype(walk.dtype))
    left = beside & (edge < 0) & (edge < carr - 500)                 # what remains of the pavements, none narrower than half a metre
    # outside it a true distance: the levelling of the terrain follows this field outwards
    far = np.minimum(cv2.distanceTransform((~left).astype(np.uint8), cv2.DIST_L2, 5) * (1000 / FINE) - 300, 10000).astype(walk.dtype)
    far = np.where(edge > carr - 500, carr, np.minimum(carr, np.maximum(edge, far)))
    walk[beside] = np.where(left, edge, far)[beside]
    for nm, m in maps.items():
        np.save(OUT / f"{nm}.tmp.npy", m)
        os.replace(OUT / f"{nm}.tmp.npy", OUT / f"{nm}.npy")
    return n


def main() -> None:
    der = RAW_CACHE_DIR / "scene_05m_derived"
    gh, gw = np.load(der / "dem.npy", mmap_mode="r").shape
    shape = (gh * 2, gw * 2)
    cover, single, lines = load("bodenbedeckung_f"), load("einzelobjekte_f"), load("einzelobjekte_l")

    def draw(items, kinds) -> np.ndarray:
        m = np.zeros(shape, np.uint8)
        for f in items:
            if f["properties"]["artzh"] in kinds:
                cv2.fillPoly(m, [cells(r) for r in rings(f)], 1, cv2.LINE_8, 3)
        return m

    # yards and car parks, reaching under the edge of the streets beside them
    yard = draw(cover, {"Hausumschwung befestigt", "Andere befestigte Fläche"})
    park = draw(cover, {"Parkplatz"})
    road = draw(cover, {"Strasse, Weg", "Trottoir", "Veloweg, Fussweg", "Verkehrsinsel befestigt", "Landwirtschaftsstrasse"})
    # some whole gardens are surveyed as paved: where the photographs agree on green there is a lawn, with a soft outline
    # (what a tree hides stays as surveyed, and so do paths)
    low = (np.load(RAW_CACHE_DIR / "scene_05m" / "chm.npy", mmap_mode="r")[:gh, :gw] < 1.3).astype(np.float32)
    share = cv2.GaussianBlur(low, (0, 0), 2.4)
    spring, summer = (cv2.GaussianBlur(v * low, (0, 0), 2.4) / np.maximum(share, 0.05) for v in greenness(gh, gw))
    every = (road | yard | park | draw(single, {"Brücke, Passerelle", "Treppe"})).astype(np.uint8)
    print(f"[survey] {trim_streets(every)} ends of streets trimmed", flush=True)
    disc = lambda k: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    half = np.minimum(yard[::2, ::2], yard[1::2, 1::2])
    seen = ((spring > 0.12) & (summer > 0.12) & (share > 0.3)).astype(np.uint8) & cv2.morphologyEx(half, cv2.MORPH_OPEN, disc(9))
    seen = cv2.morphologyEx(cv2.morphologyEx(seen, cv2.MORPH_CLOSE, disc(5)), cv2.MORPH_OPEN, disc(7))
    grown = seen & half
    bare = cv2.morphologyEx(((share > 0.3) & (np.minimum(spring, summer) < -0.1)).astype(np.uint8), cv2.MORPH_OPEN, disc(5))
    for f in cover:                                                  # a block that is mostly garden is one under its trees, too
        if f["properties"]["artzh"] == "Hausumschwung befestigt":
            m = np.zeros((gh, gw), np.uint8) if len(rings(f)[0]) > 40 else None
            if m is None:
                continue
            cv2.fillPoly(m, [cells(r, 2.0) for r in rings(f)], 1, cv2.LINE_8, 3)
            if (m & grown).sum() > max(400, 0.25 * m.sum()):
                grown |= m & half & (bare == 0)
    lab, k = ndimage.label(grown)
    size = np.bincount(lab.ravel(), minlength=k + 1)
    size[0] = 0
    grown = cv2.resize((size[lab] >= 100).astype(np.float32), None, fx=2, fy=2, interpolation=cv2.INTER_LINEAR)      # from 25 m2
    grown = cv2.GaussianBlur(grown, (0, 0), 2.5) > 0.5
    before = int(yard.sum())
    yard[grown & (yard > 0)] = 0
    lab, k = ndimage.label(yard)
    size = np.bincount(lab.ravel(), minlength=k + 1)
    size[0] = 0
    yard = (size[lab] >= 6 * FINE * FINE).astype(np.uint8)
    print(f"[survey] {(before - int(yard.sum())) / FINE / FINE:.0f} m2 surveyed as paved are gardens", flush=True)
    near = lambda m, metres: cv2.distanceTransform((m == 0).astype(np.uint8), cv2.DIST_L2, 5) < metres * FINE
    # wide pavements, squares and mouths of streets that the drawn streets and paths do not reach: smooth pieces, no slivers
    walk = draw(cover, {"Trottoir", "Verkehrsinsel befestigt"})
    beyond = [np.load(OUT / f"{nm}.npy", mmap_mode="r") > 0 for nm in ("street_walk", "path_sdf")]
    deck = draw(single, {"Brücke, Passerelle"})                       # what is surveyed there lies on the bridge, not below
    spare = (road & (yard == 0) & (park == 0) & (deck == 0) & beyond[0] & (beyond[1] | (walk > 0))).astype(np.uint8)
    lone = spare & draw(cover, {"Veloweg, Fussweg"})                  # narrow footpaths count where none is drawn beside them
    for nm in ("street_walk", "path_sdf"):
        lone &= (np.load(OUT / f"{nm}.npy", mmap_mode="r") > 1000).astype(np.uint8)
    spare = cv2.morphologyEx(spare, cv2.MORPH_OPEN, disc(8)) | cv2.morphologyEx(lone, cv2.MORPH_OPEN, disc(4))
    lab, k = ndimage.label(spare)
    size = np.bincount(lab.ravel(), minlength=k + 1)
    size[0] = 0
    spare = (size[lab] >= 8 * FINE * FINE).astype(np.uint8)
    print(f"[survey] {int(spare.sum()) / FINE / FINE:.0f} m2 of pavements and squares beside the drawn streets", flush=True)
    spare = near(spare, 1.2) & (road > 0) & (yard == 0) & (park == 0)
    spare = (cv2.GaussianBlur(spare.astype(np.float32), (0, 0), 1.6) > 0.5) & (park == 0)
    yard |= spare.astype(np.uint8)
    solid = yard | park | (beyond[0] == 0) | (beyond[1] == 0) | np.repeat(np.repeat(np.load(der / "bldg_roof_mask.npy") > 0, 2, 0), 2, 1)
    lab, k = ndimage.label(solid == 0)                               # crumbs of lawn between paving, street and house
    size = np.bincount(lab.ravel(), minlength=k + 1)
    size[0] = 10**9
    yard |= (size[lab] < 6 * FINE * FINE).astype(np.uint8)
    solid = (solid | yard).astype(np.uint8)                          # and gaps narrower than half a metre
    yard |= cv2.morphologyEx(solid, cv2.MORPH_CLOSE, disc(3)) & (1 - solid)
    yard |= (near(yard, 1.0) & (beyond[0] == 0)).astype(np.uint8)    # no grass between a yard and the street before it
    yard |= (near(yard, 1.6) & (road > 0) & (park == 0)).astype(np.uint8)
    park |= (near(park, 1.0) & (road > 0) & (yard == 0)).astype(np.uint8)
    np.save(OUT / "yard_sdf.npy", signed(yard, 1.4).astype(np.float16))
    np.save(OUT / "parking_sdf.npy", signed(park).astype(np.float16))

    # what the yards are covered with, from the photograph; bays square to the long side of every car park
    photo = np.load(RAW_CACHE_DIR / "ortho_10cm.npy", mmap_mode="r")
    small = np.asarray(photo[2::5, 2::5, :3])[:gh, :gw]
    kind = np.zeros((gh, gw), np.uint8)
    lot, table = np.zeros((gh, gw), np.uint8), [np.zeros(6)]
    count = np.zeros(6, int)
    street = np.load(OUT / "street_carr.npy", mmap_mode="r")         # millimetres to the kerb on a quarter-metre grid
    for f in cover:
        art = f["properties"]["artzh"]
        if art not in ("Hausumschwung befestigt", "Andere befestigte Fläche", "Parkplatz"):
            continue
        rr = [cells(r, 2.0) for r in rings(f)]
        xy = np.concatenate(rr) / 8.0
        x0, y0 = np.floor(xy.min(0)).astype(int) - 4
        x1, y1 = np.ceil(xy.max(0)).astype(int) + 5
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, gw), min(y1, gh)
        if x1 <= x0 or y1 <= y0:
            continue
        m = np.zeros((y1 - y0, x1 - x0), np.uint8)
        cv2.fillPoly(m, [r - np.array([x0, y0]) * 8 for r in rr], 1, cv2.LINE_8, 3)
        wide = cv2.dilate(m, np.ones((7, 7), np.uint8)) > 0
        if art == "Parkplatz" and len(table) < 255:
            (cx, cy), (a, b), ang = cv2.minAreaRect(rings(f)[0].astype(np.float32) - np.float32([E_MIN, N_MAX]))
            if a < b:
                a, b, ang = b, a, ang + 90
            t = np.radians(ang)
            table.append(np.array([np.cos(t), np.sin(t), cx + E_MIN, cy + N_MAX, a, b]))
            sub = lot[y0:y1, x0:x1]
            sub[wide & ((sub == 0) | (m > 0))] = len(table) - 1
            continue
        # wide yards and narrow paths of one polygon are judged apart
        broad = cv2.dilate(cv2.morphologyEx(np.pad(m, 6), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))), np.ones((5, 5), np.uint8))[6:-6, 6:-6]
        sub = kind[y0:y1, x0:x1]
        for part, is_broad in (((m > 0) & (broad == 0), False), ((m > 0) & (broad > 0), True)):
            lab, cnt = ndimage.label(part)
            for i, sl in enumerate(ndimage.find_objects(lab), 1):
                q = lab[sl] == i
                c = small[y0:y1, x0:x1][sl][q].astype(np.float32)
                lum = c @ np.array([0.3, 0.59, 0.11], np.float32)
                c = c[(lum > 92) & (c[:, 1] - c[:, 0] < 4)]           # without shade, cars and branches
                if len(c) < 6:
                    k = ASPHALT if is_broad else WARM
                else:
                    c = np.median(c, 0)
                    y, warm = float(c @ np.array([0.3, 0.59, 0.11])), float(c[0] - c[2])
                    if is_broad:
                        k = ASPHALT if y < 176 and warm < 24 else GRAVEL if warm > 13 else SLAB
                    else:
                        k = ASPHALT if y < 122 and warm < 8 else GRAVEL if warm > 17 else WARM if warm > 7 else SLAB
                if k == ASPHALT and float(np.asarray(street[2 * y0:2 * y1:2, 2 * x0:2 * x1:2])[m > 0].min(initial=9999)) > 2000:
                    k = WALK if art == "Andere befestigte Fläche" else SLAB          # no carriage gets there
                count[k] += 1
                sub[sl][q] = k
        whole = sub * (m > 0)                                        # corners and rims belong to the yard they lie on
        lab = np.zeros_like(whole, np.int32)
        cnt = 0
        for k in np.unique(whole[whole > 0]):
            one, c = ndimage.label(whole == k)
            lab[one > 0] = one[one > 0] + cnt
            cnt += c
        size = np.bincount(lab.ravel(), minlength=cnt + 1)
        size[0] = 0
        small_ones = (lab > 0) & (size[lab] < min(100, 0.25 * size.max()))          # 25 m2
        if small_ones.any() and (lab > 0).any():
            near_i = ndimage.distance_transform_edt((lab == 0) | small_ones, return_indices=True)[1]
            sub[small_ones] = sub[near_i[0], near_i[1]][small_ones]
        ring = wide & (sub == 0)                                     # one cell further, for the smooth edge
        if ring.any():
            near_i = ndimage.distance_transform_edt(m == 0, return_indices=True)[1]
            sub[ring] = sub[near_i[0], near_i[1]][ring]
    half = spare[::2, ::2] & (kind == 0)
    share = lambda m: cv2.GaussianBlur(m.astype(np.float32), (0, 0), 3.0)[::2, ::2]
    kind[half] = np.where(share(draw(cover, {"Veloweg, Fussweg"})) > 0.4, WALK, np.where(share(walk) > 0.4, SIDE, LANE))[half]
    away, near_i = ndimage.distance_transform_edt(kind == 0, return_indices=True)
    kind = np.where(away < 8, kind[near_i[0], near_i[1]], 0).astype(np.uint8)        # yards reach under the streets beside them
    np.save(OUT / "yard_kind.npy", kind)
    soft_kinds(kind)
    np.save(OUT / "parking_lot.npy", lot)
    np.save(OUT / "parking_table.npy", np.array(table))

    # garden and retaining walls
    wall = draw(single, {"Mauer"})
    cv2_line = [cells(r) for f in lines if f["properties"]["artzh"] == "Mauer" for r in rings(f)]
    cv2.polylines(wall, cv2_line, False, 1, 1, cv2.LINE_8, 3)
    soft_walls(single, lines, np.load(der / "bldg_roof_mask.npy") > 0)

    # pools and basins: a stone rim outside, water inside
    pool = draw(cover, {"Wasserbecken"})
    s = signed(pool)
    np.save(OUT / "soft_pool_survey.npy", np.round(np.clip(0.5 - s / 0.8, 0, 1) * 200).astype(np.uint8))

    # stairs with their real treads: the direction is measured on the drawn edges of the steps
    stair = draw(single, {"Treppe"})
    mids, dirs = [], []
    for f in lines:
        if f["properties"]["artzh"] == "Treppe":
            for r in rings(f):
                v = np.diff(r, axis=0); l = np.hypot(*v.T)
                for i in np.nonzero(l > 0.5)[0]:
                    mids.append((r[i] + r[i + 1]) / 2); dirs.append((v[i, 0] / l[i], v[i, 1] / l[i], l[i]))
    mids, dirs = np.array(mids), np.array(dirs)
    ang = np.zeros((gh, gw), np.float32)
    keep = np.zeros(shape, np.uint8)
    n = 0
    for f in single:
        if f["properties"]["artzh"] != "Treppe":
            continue
        r = rings(f)
        lo, hi = r[0].min(0) - 0.2, r[0].max(0) + 0.2
        inside = (mids > lo).all(1) & (mids < hi).all(1)
        if inside.sum() >= 2:
            a = 2 * np.arctan2(dirs[inside, 1], dirs[inside, 0]); w = dirs[inside, 2]
            t = 0.5 * np.arctan2((w * np.sin(a)).sum(), (w * np.cos(a)).sum()) + np.pi / 2
        else:                                                        # no edges drawn: steps lie across the long way
            (_, (a, b), deg) = cv2.minAreaRect(r[0].astype(np.float32) - np.float32([E_MIN, N_MAX]))
            t = np.radians(deg if a >= b else deg + 90)
        q = np.array([cells(np.array([lo, hi]), 2.0) / 8.0]).reshape(2, 2)
        x0, y1, x1, y0 = int(q[0, 0]) - 2, int(q[0, 1]) + 3, int(q[1, 0]) + 3, int(q[1, 1]) - 2
        ang[max(y0, 0) : max(y1, 0), max(x0, 0) : max(x1, 0)] = t
        cv2.fillPoly(keep, [cells(x) for x in r], 1, cv2.LINE_8, 3)
        n += 1
    np.save(OUT / "steps_sdf.npy", signed(keep).astype(np.float16))
    np.save(OUT / "steps_ang.npy", ang)
    print(f"[survey] yards: slabs {count[SLAB]}, warm {count[WARM]}, gravel {count[GRAVEL]}, asphalt {count[ASPHALT]}; "
          f"{len(table) - 1} car parks, {n} stairs, {ndimage.label(pool)[1]} pools, {(wall > 0).sum() / FINE**2:.0f} m2 of walls")


if __name__ == "__main__":
    main()
