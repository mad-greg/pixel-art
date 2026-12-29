"""Where boats lie in the harbours: place, heading, length, beam and colour of every boat in the aerial photograph.

    python3 -m pipeline.harbour_boats          # a minute; writes docs/js/sim/harbour_boats.js

The photograph only says what lies where. The boats themselves are drawn as shapes by docs/js/render/boats.js.
"""

from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np

from .config import E_MIN, N_MAX, RAW_CACHE_DIR
from .land_survey import cells, load, rings

DOCS = Path(__file__).resolve().parents[1] / "docs"
STREETS = RAW_CACHE_DIR / "scene_streets"
OFFSHORE = 130.0                                                      # metres from the shore
LEVELS = (24, 30, 37, 45, 54, 64, 76, 90)                             # how much a boat stands out from the water around it


U = (0.40684, 6.7570e-5, 3.17913e-4)                                  # place in the picture of (east, north) at the level of the lake,
V = (0.71036, 3.61656e-4, -7.6873e-5)                                 # seen from this point:
ORIGIN = (2684286.0, 1241470.0)
NOT_BOATS = ((2684369.6, 1241438.6), (2683612.9, 1243009.8), (2684600.3, 1240539.2), (2684290.3, 1241497.3))      # grey planks of a jetty, of two decks and of the second raft of the Seebad


def _boat(pts: np.ndarray) -> dict | None:
    """A blob of picture points (0.1 m) as a boat, if it has the size and shape of one."""
    if not 330 < len(pts) < 4200:
        return None
    box = cv2.minAreaRect(pts)
    (x, y), (a, b), _ = box
    q = cv2.boxPoints(box)
    s1, s2 = q[1] - q[0], q[2] - q[1]
    axis = s1 if np.hypot(*s1) >= np.hypot(*s2) else s2
    long, wide = max(a, b) / 10, min(a, b) / 10
    fill = len(pts) / max(a * b, 1)
    if not (3.8 < long < 12.5 and 1.2 < wide < 3.9 and 1.9 < long / wide < 4.6 and fill > 0.62):
        return None
    ax = axis / np.hypot(*axis)                                       # the bow is the narrow end
    t = (pts - [x, y]) @ ax
    s = np.abs((pts - [x, y]) @ np.array([-ax[1], ax[0]]))
    lo, hi = t.min(), t.max()
    width = lambda k: np.percentile(s[k], 90) if k.any() else 0.0
    fore, aft = width(t > lo + 0.85 * (hi - lo)), width(t < lo + 0.15 * (hi - lo))
    if fore > aft:
        ax = -ax
    return {"x": x, "y": y, "ax": ax, "long": long, "wide": wide, "good": fill + 0.3 * abs(fore - aft) / max(fore, aft, 1)}


def _jetties(shape) -> np.ndarray:
    m = (np.load(STREETS / "pier_mask.npy") > 0).astype(np.uint8)
    for f in load("einzelobjekte_f"):
        if f["properties"]["art"] == "Landungssteg":
            cv2.fillPoly(m, [cells(r, 2.0) for r in rings(f)], 1, cv2.LINE_8, 3)
    return m > 0


def find(photo) -> list[dict]:
    lake = np.load(STREETS / "lake_sdf.npy").astype(np.float32)
    pier = _jetties(lake.shape)
    roof = np.load(RAW_CACHE_DIR / "scene_05m_derived" / "bldg_roof_mask.npy") > 0
    model = np.load(RAW_CACHE_DIR / "scene_05m" / "diorama_mask.npy")[: lake.shape[0], : lake.shape[1]] > 0
    water = (lake > 0.35) & ~pier & ~roof & model
    out = cv2.distanceTransform(water.astype(np.uint8), cv2.DIST_L2, 5) / 2
    zone = water & (out < OFFSHORE)
    boats, size = [], 200                                             # windows of 100 m, 10 m margin
    for r in range(0, zone.shape[0], size):
        for c in range(0, zone.shape[1], size):
            r0, r1, c0, c1 = max(0, r - 20), min(zone.shape[0], r + size + 20), max(0, c - 20), min(zone.shape[1], c + size + 20)
            z = zone[r0:r1, c0:c1]
            if not z.any():
                continue
            p = cv2.GaussianBlur(np.asarray(photo[r0 * 5:r1 * 5, c0 * 5:c1 * 5, :3]), (0, 0), 0.8)
            h, w = p.shape[:2]
            on = cv2.resize(z.astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST) > 0
            lab = cv2.cvtColor(p, cv2.COLOR_RGB2LAB).astype(np.float32)
            small = lab[::5, ::5].copy()
            small[~z[: small.shape[0], : small.shape[1]]] = np.median(lab[on], 0)
            base = np.stack([cv2.resize(cv2.medianBlur(cv2.resize(small[..., k], None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA).astype(np.uint8), 15), (w, h), interpolation=cv2.INTER_LINEAR) for k in range(3)], 2).astype(np.float32)
            d = lab - base
            far = np.sqrt((0.7 * d[..., 0]) ** 2 + (1.6 * d[..., 1]) ** 2 + (1.6 * d[..., 2]) ** 2)
            far[(d[..., 0] < 8) & (d[..., 2] > -14)] = 0               # shadows and weed are darker or greener, never lighter or bluer
            far[~on] = 0
            far = cv2.medianBlur(np.clip(far, 0, 255).astype(np.uint8), 5)
            found = []                                                # the level at which boats side by side come apart differs
            for level in LEVELS:
                m = cv2.morphologyEx((far > level).astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
                n, ids, stats, _ = cv2.connectedComponentsWithStats(m)
                for i in range(1, n):
                    x, y, bw, bh, area = stats[i]
                    if not 330 < area < 4200:
                        continue
                    pts = np.argwhere(ids[y:y + bh, x:x + bw] == i)[:, ::-1].astype(np.float32) + [x, y]
                    b = _boat(pts.astype(np.float32))
                    if b:
                        found.append((b["good"] + 0.012 * b["long"] * b["wide"], b, pts))
            found.sort(key=lambda f: -f[0])
            taken = np.zeros((h, w), np.bool_)
            for _, b, pts in found:
                yy, xx = pts[:, 1].astype(int), pts[:, 0].astype(int)
                if taken[yy, xx].mean() > 0.25:
                    continue
                taken[yy, xx] = True
                e, nn = E_MIN + c0 * 0.5 + b["x"] / 10, N_MAX - r0 * 0.5 - b["y"] / 10
                if not (r <= (N_MAX - nn) * 2 < r + size and c <= (e - E_MIN) * 2 < c + size):
                    continue
                mask = np.zeros((h, w), np.uint8)
                mask[yy, xx] = 1
                inner = cv2.erode(mask, np.ones((7, 7), np.uint8)) > 0
                rgb = np.median(p[inner if inner.sum() > 100 else mask > 0], 0)
                ring = (cv2.dilate(mask, np.ones((13, 13), np.uint8)) > 0) & (mask == 0)
                ashore = 1 - on[ring].mean()                          # how much of its outline touches land or a jetty
                red, green, blue = map(float, rgb)
                grey = max(red, green, blue) - min(red, green, blue) < 34 and red + green + blue < 480
                if ashore > (0.22 if grey else 0.42) or (green > red + 9 and green > blue + 9) or (grey and b["long"] / b["wide"] > 3.6):
                    continue                                          # stones of the quay, leaves above the water, planks
                boats.append({"e": round(float(e), 1), "n": round(float(nn), 1), "bow": [round(float(b["ax"][0]), 3), round(float(-b["ax"][1]), 3)],
                              "length": round(b["long"], 1), "beam": round(b["wide"], 1), "rgb": [int(v) for v in rgb],
                              "off": round(float(out[int((N_MAX - nn) * 2), int((e - E_MIN) * 2)]), 1)})
    return boats


def _in_the_way(b: dict) -> bool:
    """On the course of the steamer to its landing stage."""
    ships = json.loads((DOCS / "data" / "kilchberg_animations.json").read_text())["ships"]
    here = np.array([U[0] + U[1] * (b["e"] - ORIGIN[0]) + U[2] * (b["n"] - ORIGIN[1]), V[0] + V[1] * (b["e"] - ORIGIN[0]) + V[2] * (b["n"] - ORIGIN[1])])
    for s in ships:
        way = np.array([p[:2] for p in s["pts"]])
        if np.hypot(*((way - here) * [27971 * 0.11, 12293 * 0.22]).T).min() < 14.0:
            return True
    return False


def main() -> None:
    open_photo = lambda y: np.load(RAW_CACHE_DIR / f"ortho_10cm{y}.npy", mmap_mode="r")
    boats = find(open_photo("_2022"))                                 # a day in summer; the two others are from spring
    spring = np.array([(b["e"], b["n"]) for y in ("_2019", "") for b in find(open_photo(y))])
    boats = [b for b in boats if all(np.hypot(b["e"] - e, b["n"] - n) > 3.0 for e, n in NOT_BOATS)]
    boats = [b for b in boats if not _in_the_way(b)]
    at = np.array([(b["e"], b["n"]) for b in boats])
    rows = []
    for i, b in enumerate(boats):
        near = np.hypot(*(at - at[i]).T)
        close = [boats[j] for j in np.nonzero(near < 7.0)[0] if j != i]
        berth = b["off"] < 8.0 or len(close) > 0
        bow = np.array(b["bow"])
        if berth and close:                                           # neighbours lie side by side
            for o in close:
                c = float(np.dot(o["bow"], b["bow"]))
                if abs(c) > 0.88:
                    bow = bow + np.sign(c) * np.array(o["bow"]) * 0.5
            bow = bow / np.hypot(*bow)
        long = float(np.clip(max(b["length"], 2.55 * b["beam"]), 4.6, 11.0))
        x, y = b["e"] - ORIGIN[0], b["n"] - ORIGIN[1]
        rows.append([round(U[0] + U[1] * x + U[2] * y, 5), round(V[0] + V[1] * x + V[2] * y, 5), int(round(np.degrees(np.arctan2(bow[1], bow[0])))) % 360,
                     round(long, 1), int("".join(f"{v:02x}" for v in b["rgb"]), 16), int(berth), int(np.hypot(*(spring - at[i]).T).min() < 3.0)])
    rows.sort(key=lambda r: r[1])
    out = DOCS / "js" / "sim" / "harbour_boats.js"
    out.write_text("/**\n * Boats in the harbours and at their buoys, as the aerial photograph shows them (written by pipeline/harbour_boats.py):\n"
                   " * [u, v, direction of the bow in degrees from east to north, length in m, colour, at a berth, there in spring as well]\n */\n"
                   "export const HARBOUR_BOATS = Object.freeze([\n" + "".join(f"  {r},\n" for r in rows) + "]);\n")
    print(f"[boats] {len(rows)} boats, {sum(r[5] for r in rows)} at berths, {sum(r[6] for r in rows)} all year")


if __name__ == "__main__":
    main()
