"""Build the smooth street network, its distance fields, zebra crossings and the street-levelled terrain.

    python3 -m pipeline.build_streets            # everything (about a minute)
    python3 -m pipeline.build_streets fields     # vector strokes and fields only
    python3 -m pipeline.build_streets terrain    # levelled terrain only
"""

from __future__ import annotations

import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import shapely
from scipy import ndimage
from scipy.spatial import cKDTree

from . import land_survey
from . import road_network as rn
from .config import E_MIN, N_MAX, RAW_CACHE_DIR
from .extract_scene import G_PITCH, G_POOL, G_STREAM, _mosaic_tiles

OUT = RAW_CACHE_DIR / "scene_streets"
MARKER = OUT / ".complete_v1"


def _group(group: str) -> str:
    bldg = None
    if group == "street":
        with np.load(RAW_CACHE_DIR / "buildings_kilchberg_3d.npz") as b:
            tri = b["verts"][b["surf_type"] == 1][:, :, :2]
        poly = shapely.polygons(tri)
        bldg = shapely.unary_union(poly[shapely.area(poly) > 0.015])
        shapely.prepare(bldg)
    strokes = rn.build_strokes(bldg_union=bldg, group=group)
    rn.save_strokes(strokes, OUT / f"{group}_strokes.npz")
    if group == "street":
        rn.build_street_fields(strokes, OUT)
        _crossings(strokes)
    else:
        rn.build_simple_fields(strokes, OUT, group, {"path": 1.6, "rail": 3.0}[group])
    return f"{group}: {len(strokes)} strokes, {sum(s.length for s in strokes) / 1000:.1f} km"


def _crossings(strokes) -> None:
    """Snap every mapped zebra crossing to an exact position along the street it crosses."""
    mask = np.load(RAW_CACHE_DIR / "scene_05m" / "crosswalk_mask.npy") > 0
    lab, cnt = ndimage.label(mask, np.ones((3, 3)))
    cen = np.array(ndimage.center_of_mass(mask, lab, range(1, cnt + 1)))
    ce, cn = E_MIN + (cen[:, 1] + 0.5) * 0.5, N_MAX - (cen[:, 0] + 0.5) * 0.5
    pts = np.concatenate([np.stack([s.e, s.n], 1) for s in strokes])
    ref = np.concatenate([np.stack([np.full(len(s.e), k), np.arange(len(s.e))], 1) for k, s in enumerate(strokes)])
    ok = np.concatenate([(s.hw > 2.0) & (~s.elev) & (s.rank < 8) for s in strokes])
    tree = cKDTree(pts[ok])
    ref = ref[ok]
    d, j = tree.query(np.stack([ce, cn], 1))
    kept: list[tuple[int, float]] = []
    for dist, q in zip(d, j):
        if dist > 4.5:
            continue
        k, i = ref[q]
        s0 = float(strokes[k].s[i])
        if s0 < 4.0 or s0 > strokes[k].length - 4.0 or any(a == k and abs(b - s0) < 9.0 for a, b in kept):
            continue
        kept.append((int(k), s0))
    np.save(OUT / "crossings.npy", np.array(kept, dtype=np.float64))
    print(f"[streets] {len(kept)} zebra crossings")


# houses dug deep into the hill, by a point on their roofs: the ground behind stands metres above the roof
DUG_IN = ((2683747.0, 1242200.0), (2683325.0, 1242951.0))


def _close_hill(dem: np.ndarray) -> tuple[np.ndarray, list]:
    """The hill as if the dug-in houses were not there, so that levelling does not wash it into their footprints.

    Also returns each footprint with the height below its roof, to be cut out again with an upright edge.
    """
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import spsolve

    out, cuts = dem.copy(), []
    for e, n in DUG_IN:
        r0, c0 = int((N_MAX - n) * 2) - 80, int((e - E_MIN) * 2) - 80
        z = dem[r0:r0 + 161, c0:c0 + 161]
        lab, _ = ndimage.label(np.abs(z - z[80, 80]) < 0.12)
        floor = ndimage.binary_opening(lab == lab[80, 80], iterations=2)
        cuts.append((r0, c0, floor, float(z[80, 80])))
        m = ndimage.binary_dilation(floor, iterations=6)
        m[0] = m[-1] = m[:, 0] = m[:, -1] = False
        ids = np.full(z.shape, -1)
        ids[m] = np.arange(m.sum())
        r, c = np.nonzero(m)
        rows, cols, rhs = [], [], np.zeros(len(r))
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            j = ids[r + dr, c + dc]
            rows.append(np.nonzero(j >= 0)[0])
            cols.append(j[j >= 0])
            rhs += np.where(j < 0, z[r + dr, c + dc], 0.0)
        a = coo_matrix((-np.ones(sum(map(len, rows))), (np.concatenate(rows), np.concatenate(cols))), shape=(len(r),) * 2)
        a.setdiag(4.0)
        part = out[r0:r0 + 161, c0:c0 + 161]
        part[m] = spsolve(a.tocsc(), rhs)
        print(f"[streets] house dug {(part - z).max():.1f} m into the hill, {floor.sum() / 4:.0f} m2", flush=True)
    return out, cuts


def _terrain() -> str:
    from .smooth_ground import StreetData, flatten_streets_in_dem, level_pools

    der = RAW_CACHE_DIR / "scene_05m_derived"
    dem, cuts = _close_hill(np.load(der / "dem.npy").astype(np.float32))
    lake = np.load(RAW_CACHE_DIR / "scene_05m" / "lake_mask.npy") > 0
    if not (OUT / "yard_sdf.npy").exists():
        land_survey.main()
    paved = (np.load(OUT / "parking_sdf.npy") <= 0) | (np.load(OUT / "yard_sdf.npy") <= 0)
    paved |= np.load(der / "platform_sdf_05m.npy") <= 0
    out = flatten_streets_in_dem(dem, StreetData(), lake, paved & (~lake))
    sem = np.load(der / "sem.npy")
    for name, code in (("pool", G_POOL), ("stream", G_STREAM), ("pitch", G_PITCH)):
        m = sem == code
        if name == "pool":                                           # surveyed basins; others only where the survey has none
            real = np.load(OUT / "soft_pool_survey.npy")
            lab, _ = ndimage.label(m)
            m &= ~np.isin(lab, np.unique(lab[ndimage.binary_dilation(real >= 100, iterations=4)]))
        soft = ndimage.gaussian_filter(m.astype(np.float32), 1.25)
        if name == "pool":
            soft = np.maximum(soft, real / 200.0)
        np.save(OUT / f"soft_{name}.npy", np.round(soft * 200).astype(np.uint8))
    roof = (np.load(der / "bldg_roof_mask.npy") > 0).astype(np.float32)
    grass = np.isin(sem, (0, 5, 6))                                   # meadow, woodland floor, park: borders as curves
    share = np.maximum(ndimage.gaussian_filter(grass.astype(np.float32), 3.0), 1e-3)
    for name, code in (("wood", 5), ("park", 6)):
        soft = ndimage.gaussian_filter((sem == code).astype(np.float32), 3.0) / share
        np.save(OUT / f"soft_{name}.npy", np.round(np.clip(soft, 0, 1) * 200).astype(np.uint8))
    np.save(OUT / "soft_house.npy", np.round(ndimage.gaussian_filter(roof, 1.0) * 200).astype(np.uint8))
    out = level_pools(out, np.load(OUT / "soft_pool.npy"), lake)
    walls = np.load(OUT / "soft_wall.npy")
    for r0, c0, floor, z in cuts:                                    # an upright cut, with a retaining wall all along it
        part = out[r0:r0 + 161, c0:c0 + 161]
        edge = ndimage.gaussian_filter(floor.astype(np.float32), 1.2)
        above = ndimage.gaussian_filter(np.clip(part - z, 0.0, 3.0), 2.0)
        a = np.clip((edge - 0.15) / 0.3, 0.0, 1.0)
        part[:] = part * (1 - a) + np.minimum(part, z) * a
        fine = [ndimage.zoom(v, 2, order=1, grid_mode=True, mode="nearest") for v in (edge, above)]
        band = np.clip(0.42 + np.minimum(np.minimum((fine[0] - 0.05) * 2.0, (0.75 - fine[0]) * 2.0), (fine[1] - 0.6) * 0.8), 0.0, 1.0)
        there = walls[r0 * 2:r0 * 2 + 322, c0 * 2:c0 * 2 + 322]
        there[:] = np.maximum(there, np.round(band * (band > 0.2) * 200).astype(np.uint8))
    np.save(OUT / "soft_wall.tmp.npy", walls)
    os.replace(OUT / "soft_wall.tmp.npy", OUT / "soft_wall.npy")
    np.save(OUT / "dem_streets_05m.npy", out)
    gy, gx = np.gradient(ndimage.gaussian_filter(out, 1.4), 0.5)
    inv = 1.0 / np.sqrt(gx * gx + gy * gy + 1.0)
    np.save(OUT / "terrain_nx.npy", (-gx * inv).astype(np.float16))
    np.save(OUT / "terrain_ny.npy", (gy * inv).astype(np.float16))
    np.save(OUT / "terrain_nz.npy", inv.astype(np.float16))
    return "terrain levelled"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    if not (OUT / "dsm_05m.npy").exists():                           # surface with houses and bridges, for decks and façades
        np.save(OUT / "dsm_05m.npy", _mosaic_tiles(RAW_CACHE_DIR, "surface3d", bands=1, dtype=np.float32))
    if what in ("all", "fields"):
        with ProcessPoolExecutor(3) as ex:
            for msg in ex.map(_group, ("street", "path", "rail")):
                print("[streets]", msg)
    if what in ("all", "terrain"):
        print("[streets]", _terrain())
        MARKER.write_text("ok\n")


if __name__ == "__main__":
    main()
