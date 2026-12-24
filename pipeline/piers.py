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

SEEBAD_BOX = box(2684270.0, 1241455.0, 2684360.0, 1241568.0)
SEEBAD = [
    (1.25, [(2684272.0, 1241537.5), (2684318.5, 1241561.0)]),
    (1.30, [(2684283.5, 1241509.5), (2684330.0, 1241534.5), (2684336.8, 1241522.0)]),
    (1.30, [(2684306.5, 1241486.5), (2684344.2, 1241506.5), (2684341.0, 1241512.5)]),
    (1.30, [(2684308.5, 1241462.5), (2684330.8, 1241474.2)]),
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
