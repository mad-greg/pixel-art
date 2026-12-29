"""Jetties and landing stages with straight edges.

    python -m pipeline.piers

The scene keeps them as cells of half a metre, which paints as a staircase. This finds the outline of every one, straightens
it (the jetties of the Seebad are known exactly) and stores the distance to that outline for the painting:
scene_streets/pier_{sdf,mask,deck}.npy.
"""

from __future__ import annotations

import numpy as np
from rasterio.features import rasterize, shapes
from rasterio.transform import Affine
from scipy import ndimage
from shapely.geometry import LineString, box, shape
from shapely.ops import unary_union

from .config import E_MIN, N_MAX
from .config import RAW_CACHE_DIR as CACHE_DIR
from .extract_scene import GRID_H, GRID_RES, GRID_W

SEEBAD_BOX = box(2684258.0, 1241412.0, 2684364.0, 1241590.0)
# measured on the aerial photo: the two bathing jetties, then the harbour beside the bath with its quay at the end
SEEBAD = [
    (1.05, [(2684310.8, 1241464.1), (2684331.4, 1241475.0)]),
    (1.10, [(2684337.6, 1241418.2), (2684358.6, 1241429.6)]),
    (1.15, [(2684299.6, 1241483.0), (2684341.4, 1241508.4)]),
    (1.25, [(2684341.0, 1241510.9), (2684344.1, 1241505.2)]),
    (1.00, [(2684281.0, 1241507.2), (2684309.8, 1241526.8), (2684314.0, 1241527.8), (2684325.4, 1241535.2)]),
    (2.55, [(2684321.9, 1241544.6), (2684329.1, 1241533.6)]),
    (0.55, [(2684323.0, 1241545.4), (2684319.4, 1241551.6)]),
    (1.00, [(2684318.8, 1241551.0), (2684313.2, 1241562.6)]),
    (1.00, [(2684272.9, 1241534.2), (2684289.4, 1241545.2), (2684292.4, 1241546.4), (2684313.2, 1241560.4)]),
    (1.00, [(2684262.0, 1241556.0), (2684291.6, 1241576.4)]),
    (1.40, [(2684287.6, 1241584.2), (2684293.2, 1241576.2)]),
]
# platform of the landing stage Kilchberg-Bendlikon: it reaches out from under its roof at both ends
LANDING = (6.3, [(2684066.2, 1242061.6), (2684056.3, 1242089.6)])
# bathing jetty between the boathouses of Mönchhof: a gangway and a platform across its end
HORN_BOX = box(2683495.5, 1243169.0, 2683513.0, 1243188.0)
HORN = [(0.60, [(2683498.2, 1243172.2), (2683506.0, 1243177.7)]), (1.15, [(2683504.4, 1243181.2), (2683508.3, 1243175.3)])]
EDGE = 0.48                                             # value on the outline (threshold of the shader)
SLOPE = 1.6                                             # metres from 0 to 1


def outlines(mask: np.ndarray, grid: Affine) -> list:
    """Straightened outlines of all patches of the mask."""
    found = []
    for geom, value in shapes(mask.astype(np.uint8), mask=mask, transform=grid, connectivity=8):
        rough = shape(geom).buffer(0)
        if not value or rough.area < 3.0:
            continue
        rect = rough.minimum_rotated_rectangle
        if rough.area / rect.area > 0.86:               # a plain rectangle: keep its area
            grow = (np.sqrt(rough.area / rect.area) - 1.0) * min(rect.length / 8, 1.0)
            found.append(rect.buffer(grow, join_style=2))
        else:
            found.append(rough.buffer(0.35, join_style=2).buffer(-0.35, join_style=2).simplify(0.55))
    return [p for p in found if not p.is_empty]


def build() -> None:
    derived = CACHE_DIR / "scene_05m_derived"
    grid = Affine(GRID_RES, 0, E_MIN, 0, -GRID_RES, N_MAX)
    mask = np.array(np.load(derived / "pier_only_mask_05m.npy", mmap_mode="r"), bool)
    deck = np.array(np.load(derived / "pier_deck_h_05m.npy", mmap_mode="r"), np.float32)
    piers = [p for p in outlines(mask, grid) if not any(b.contains(p.representative_point()) for b in (SEEBAD_BOX, HORN_BOX))]
    piers += [LineString(line).buffer(half, cap_style=2, join_style=2) for half, line in [*SEEBAD, *HORN, LANDING]]
    whole = unary_union(piers)

    # distance to the outline: painted eight times finer around the piers, measured, and read at the cell centres
    fine = 8
    sdf = np.zeros((GRID_H, GRID_W), np.float32)
    parts = list(whole.geoms) if whole.geom_type == "MultiPolygon" else [whole]
    for p in parts:
        e0, n0, e1, n1 = p.bounds
        c0, c1 = (int((v - E_MIN) / GRID_RES) for v in (e0 - 3, e1 + 3))
        r0, r1 = (int((N_MAX - v) / GRID_RES) for v in (n1 + 3, n0 - 3))
        c0, r0, c1, r1 = max(c0, 0), max(r0, 0), min(c1, GRID_W), min(r1, GRID_H)
        step = GRID_RES / fine
        local = Affine(step, 0, E_MIN + c0 * GRID_RES, 0, -step, N_MAX - r0 * GRID_RES)
        inside = rasterize([(p, 1)], out_shape=((r1 - r0) * fine, (c1 - c0) * fine), transform=local, dtype=np.uint8) > 0
        dist = (ndimage.distance_transform_edt(inside) - ndimage.distance_transform_edt(~inside)) * step
        at = dist.reshape(r1 - r0, fine, c1 - c0, fine)[:, fine // 2 - 1:fine // 2 + 1, :, fine // 2 - 1:fine // 2 + 1].mean((1, 3))
        view = sdf[r0:r1, c0:c1]
        np.maximum(view, np.clip(EDGE + at / SLOPE, 0, 1), out=view)

    clean = sdf >= EDGE
    near = ndimage.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    out = CACHE_DIR / "scene_streets"
    np.save(out / "pier_sdf.npy", sdf.astype(np.float16))
    np.save(out / "pier_mask.npy", clean)
    np.save(out / "pier_deck.npy", deck[tuple(near)].astype(np.float16))
    print(f"{len(parts)} jetties, {whole.area:.0f} m2 (cells: {mask.sum() * GRID_RES ** 2:.0f} m2)")


if __name__ == "__main__":
    build()
