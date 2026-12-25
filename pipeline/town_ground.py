"""What lies where in the town, as drawn: one kind of ground for every half metre, and everything that stands in the way.

    python3 -m pipeline.town_ground            # writes scene_streets/ground_kind.npy and a picture to look at

The simulation's network (pipeline/town_network.py) is laid over this map, and tests/audit_town.mjs measures against it.
"""

from __future__ import annotations

import json
import math

import cv2
import numpy as np
from scipy import ndimage

from . import road_network as rn
from .config import E_MIN, N_MAX, RAW_CACHE_DIR

RES = 0.5
STREETS = RAW_CACHE_DIR / "scene_streets"

(LAND, ROAD, PAVEMENT, PATH, YARD, PARKING, PITCH, RAIL, PLATFORM, MOTORWAY,
 PARK, WATER, HOUSE, WALL, FENCE, HEDGE, CAR, POOL, TRUNK) = range(19)
NAMES = ("land", "road", "pavement", "path", "yard", "parking", "pitch", "rail", "platform", "motorway",
         "park", "water", "house", "wall", "fence", "hedge", "car", "pool", "trunk")
SOLID = WATER                        # this kind and all after it cannot be walked on
COLOURS = np.array([(206, 219, 182), (120, 124, 134), (222, 214, 200), (240, 200, 120), (188, 184, 178), (150, 160, 186), (214, 130, 92),
                    (110, 90, 80), (250, 236, 140), (70, 74, 84), (178, 206, 150), (104, 164, 206), (150, 70, 66), (40, 40, 40), (20, 110, 60),
                    (60, 140, 60), (220, 40, 180), (60, 210, 230), (90, 60, 30)], np.uint8)


def cells(e, n, k: float = 1 / RES):
    return np.stack([(np.asarray(e) - E_MIN) * k, (N_MAX - np.asarray(n)) * k], -1)


def features(name: str, kinds: tuple[str, ...]):
    for f in json.loads((RAW_CACHE_DIR / "survey" / f"{name}.json").read_text())["features"]:
        if f["properties"].get("artzh", "").startswith(kinds):
            g = f["geometry"]
            for poly in ([g["coordinates"]] if g["type"] in ("Polygon", "LineString") else g["coordinates"]):
                yield [np.asarray(r, float)[:, :2] for r in (poly if g["type"] != "LineString" else [poly])]


def fill(shape, polys, grow: float = 0.0) -> np.ndarray:
    m = np.zeros(shape, np.uint8)
    for rings in polys:
        q = [np.round(cells(r[:, 0], r[:, 1]) * 16).astype(np.int32) for r in rings]
        cv2.fillPoly(m, q, 1, cv2.LINE_8, 4)
    if grow:
        m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(2 * grow / RES) | 1,) * 2))
    return m > 0


def lines(shape, segs, width: float) -> np.ndarray:
    m = np.zeros(shape, np.uint8)
    for s in segs:
        q = np.round(cells(np.array([p[0] for p in s]), np.array([p[1] for p in s])) * 16).astype(np.int32)
        cv2.polylines(m, [q], False, 1, max(1, round(width / RES)), cv2.LINE_8, 4)
    return m > 0


def half(a: np.ndarray, how=np.min) -> np.ndarray:
    """Quarter-metre fields on half-metre cells."""
    h, w = a.shape
    return how(np.asarray(a).reshape(h // 2, 2, w // 2, 2), axis=(1, 3))


def court_fences(meta: dict) -> list:
    """The screens behind the tennis courts, the nets, and the enclosures around the clubs, as pixel_shader draws them."""
    out = []
    for sf in meta.get("sports_fields", []):
        ca, sa = math.cos(sf["angle"]), math.sin(sf["angle"])

        def at(u, v):
            return sf["e"] + u * ca - v * sa, sf["n"] + u * sa + v * ca

        if sf["kind"] in ("tennis", "tennis_pad"):
            hl, hw = max(14.2, 0.5 * sf["length"] + 1.1), max(7.0, 0.5 * sf["width"] + 0.8)
            out += [[at(s * hl, -hw), at(s * hl, hw)] for s in (-1, 1)] + [[at(0, -6.2), at(0, 6.2)]]
        elif sf["kind"] == "football":
            hl, hw = max(28.0, 0.5 * sf["length"] - 2.2), max(18.0, 0.5 * sf["width"] - 2.0)
            for s in (-1, 1):
                out.append([at(s * hl, -3.7), at(s * (hl + 2.2), -3.7), at(s * (hl + 2.2), 3.7), at(s * hl, 3.7)])
                out.append([at(s * 10 - 2.6, hw + 2.2), at(s * 10 + 2.6, hw + 2.2)])
    return out + [[tuple(p) for p in ring] for ring in meta.get("sports_enclosures", [])]


def build() -> np.ndarray:
    S5, D5 = RAW_CACHE_DIR / "scene_05m", RAW_CACHE_DIR / "scene_05m_derived"
    mm = lambda p: np.load(p, mmap_mode="r")
    carr = half(mm(STREETS / "street_carr.npy"), np.mean) / 1000.0
    walk = half(mm(STREETS / "street_walk.npy"), np.mean) / 1000.0
    shape = carr.shape
    k = np.full(shape, LAND, np.uint8)
    meta = json.loads((RAW_CACHE_DIR / "buildings_kilchberg_meta.json").read_text())

    yard = np.asarray(mm(STREETS / "yard_sdf.npy"))
    k[yard < 0] = YARD
    k[(np.asarray(mm(STREETS / "soft_park.npy")) > 100) & (k == LAND)] = PARK
    k[np.asarray(mm(STREETS / "parking_sdf.npy")) < 0] = PARKING
    k[np.asarray(mm(STREETS / "soft_pitch.npy")) > 100] = PITCH
    k[half(mm(STREETS / "path_sdf.npy"), np.mean) < 50] = PATH
    k[np.asarray(mm(STREETS / "steps_sdf.npy")) < 0.05] = PATH
    k[half(mm(STREETS / "rail_sdf.npy"), np.mean) < 0] = RAIL
    k[np.asarray(mm(D5 / "platform_sdf_05m.npy")) < 0] = PLATFORM
    k[walk < 0] = PAVEMENT
    k[carr < 0] = ROAD

    strokes = rn.load_strokes(STREETS / "street_strokes.npz")
    fast = rn.KIND_ID["motorway"], rn.KIND_ID["ramp"]
    m = np.zeros(shape, np.uint8)
    for s in strokes:
        q = np.isin(s.kind, fast)
        if q.sum() > 3:
            cv2.polylines(m, [np.round(cells(s.e[q], s.n[q]) * 16).astype(np.int32)], False, 1, round(2 * float(s.hw[q].max()) / RES) + 1, cv2.LINE_8, 4)
    k[(m > 0) & (carr < 0.3)] = MOTORWAY

    lake = (np.asarray(mm(S5 / "lake_mask.npy")) > 0) & ~(np.asarray(mm(STREETS / "pier_mask.npy")) > 0)
    k[(np.asarray(mm(STREETS / "pier_mask.npy")) > 0)] = PATH
    k[lake] = WATER
    k[(np.asarray(mm(STREETS / "soft_stream.npy")) > 120) & ~np.isin(k, (ROAD, PAVEMENT, PATH, RAIL, MOTORWAY))] = WATER
    k[np.asarray(mm(STREETS / "soft_pool.npy")) > 100] = POOL

    k[(half(mm(STREETS / "soft_wall.npy"), np.max) > 84) & ~np.isin(k, (ROAD, PATH))] = WALL
    k[(np.asarray(mm(S5 / "hedge_mask.npy")) > 0) & ~np.isin(k, (ROAD, PAVEMENT, PATH))] = HEDGE
    from .town_objects import barriers
    k[lines(shape, [b[0] for b in barriers()], 0.5)] = FENCE
    k[lines(shape, court_fences(meta), 0.5)] = FENCE
    houses = fill(shape, features("bodenbedeckung_f", ("Gebäude", "Nebengebäude")))
    k[houses & (carr > -0.3)] = HOUSE

    tree = np.stack([np.load(S5 / f"tree_{c}.npy") for c in "en"], 1)
    q = np.round(cells(tree[:, 0], tree[:, 1]) - 0.5).astype(int)
    ok = (q[:, 0] >= 0) & (q[:, 1] >= 0) & (q[:, 0] < shape[1]) & (q[:, 1] < shape[0])
    q = q[ok]
    free = np.isin(k[q[:, 1], q[:, 0]], (LAND, PARK, YARD, PARKING))
    k[q[free, 1], q[free, 0]] = TRUNK

    from types import SimpleNamespace

    from .solids import parked_cars
    scene = SimpleNamespace(parking_sdf_05m=mm(STREETS / "parking_sdf.npy"), parking_lot=mm(STREETS / "parking_lot.npy"),
                            parking_table=np.load(STREETS / "parking_table.npy"), bldg_roof_mask=mm(D5 / "bldg_roof_mask.npy"),
                            hedge_mask=mm(D5 / "hedge_mask.npy"))
    cars = parked_cars(scene)
    boxes = []
    for e, n, a, *_ in cars:
        c, s = math.cos(a), math.sin(a)
        boxes.append([np.array([(e + l * c - w * s, n + l * s + w * c) for l, w in ((2.15, 0.9), (2.15, -0.9), (-2.15, -0.9), (-2.15, 0.9))])])
    k[fill(shape, boxes)] = CAR
    np.save(STREETS / "parked_cars.npy", np.array([c[:3] for c in cars]))
    print(f"[ground] {len(cars)} parked cars, {ok.sum()} trees")
    return k


def main() -> None:
    k = build()
    np.save(STREETS / "ground_kind.npy", k)
    n = np.bincount(k.ravel(), minlength=len(NAMES)) * RES * RES / 1e4
    print("[ground] hectares:", ", ".join(f"{a} {b:.1f}" for a, b in zip(NAMES, n)))
    cv2.imwrite(str(STREETS / "ground_kind.png"), COLOURS[k][:, :, ::-1])


if __name__ == "__main__":
    main()
