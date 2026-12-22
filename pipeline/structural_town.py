"""Architectural Town-Coherence & Structural Geometry Builder (v19.0e).

Eliminates Voronoi road-bisector collisions, orphan service stubs, blobby ortho puddles,
crumpled 0.5m bridge parapets, chewed LiDAR piers, overhanging pool cliffs, and terrace
DEM poke-throughs by computing unified vector-regularized 0.5m structural fields directly
in /home/greg/kilchberg-cache/scene_05m_derived (keeping raw scene_05m 100% untouched
and peak RSS < 1.15 GB on the 2.4 GiB VM).
"""

from __future__ import annotations

import ctypes
import gc
import json
import math
import os
import resource
import time
from pathlib import Path

import numpy as np
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from scipy import ndimage
from shapely.geometry import LineString, MultiPoint, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import linemerge, unary_union

from .config import E_MAX, E_MIN, LAKE_SURFACE_Z, N_MAX, N_MIN, RAW_CACHE_DIR
from .extract_scene import (
    BR_FOOTBRIDGE,
    BR_MOTORWAY,
    BR_RAIL_BRIDGE,
    BR_ROAD_VIADUCT,
    BR_STEPS,
    G_FOOTPATH,
    G_FOREST,
    G_LAKE,
    G_MOTORWAY,
    G_PARK_CEMETERY,
    G_PARKING,
    G_PITCH,
    G_PLATFORM_PIER,
    G_POOL,
    G_RAILWAY,
    G_STREAM,
    G_STREET_MAIN,
    G_STREET_MINOR,
    G_TERRAIN,
    G_VINEYARD,
    GRID_H,
    GRID_RES,
    GRID_W,
    _iter_linestrings,
    _load_mvt_features,
    _rasterize_centerline_field,
    build_diorama_polygon,
)

STRUCTURAL_MARKER = ".complete_v19_2"


def _compute_exact_poly_sdf(
    geom_or_polys,
    tfm05,
    max_dist_m: float = 6.0,
    simplify_tol: float = 0.05,
) -> np.ndarray:
    """Compute exact analytical 0.5m cell-center signed distance (meters; <0 inside, >0 outside)
    directly from Shapely Polygon boundary segments (ZERO 0.5m staircase / EDT discretization!)."""
    if isinstance(geom_or_polys, list):
        raw_polys: list[Polygon] = []
        for g in geom_or_polys:
            raw_polys.extend(_iter_polys(g))
    else:
        raw_polys = _iter_polys(geom_or_polys)

    polys: list[Polygon] = []
    e_pad_lo = E_MIN - max_dist_m - 2.0
    e_pad_hi = E_MAX + max_dist_m + 2.0
    n_pad_lo = N_MIN - max_dist_m - 2.0
    n_pad_hi = N_MAX + max_dist_m + 2.0
    for p in raw_polys:
        if p.is_empty or p.area < 1e-4:
            continue
        bx0, by0, bx1, by1 = p.bounds
        if bx1 < e_pad_lo or bx0 > e_pad_hi or by1 < n_pad_lo or by0 > n_pad_hi:
            continue
        ps = p.simplify(simplify_tol, preserve_topology=True) if simplify_tol > 0.0 else p
        for sub_p in _iter_polys(ps):
            if not sub_p.is_empty and sub_p.area >= 1e-4:
                polys.append(sub_p)

    if not polys:
        return np.full((GRID_H, GRID_W), float(max_dist_m), dtype=np.float32)

    inside = (
        rasterize([(g, 1) for g in polys], out_shape=(GRID_H, GRID_W), transform=tfm05, dtype=np.uint8)
        > 0
    )
    max_d2 = float(max_dist_m * max_dist_m)
    min_d2 = np.full((GRID_H, GRID_W), max_d2, dtype=np.float32)
    pad_px = int(math.ceil(max_dist_m / GRID_RES)) + 1

    for p in polys:
        rings = [p.exterior] + list(p.interiors)
        for ring in rings:
            coords = np.asarray(ring.coords, dtype=np.float64)
            n_c = len(coords)
            if n_c < 2:
                continue
            for k in range(n_c - 1):
                x0, y0 = float(coords[k, 0]), float(coords[k, 1])
                x1, y1 = float(coords[k + 1, 0]), float(coords[k + 1, 1])
                dx = x1 - x0
                dy = y1 - y0
                seg_len2 = dx * dx + dy * dy
                if seg_len2 < 1e-8:
                    continue
                inv_len2 = 1.0 / seg_len2

                e_lo, e_hi = (x0, x1) if x0 <= x1 else (x1, x0)
                n_lo, n_hi = (y0, y1) if y0 <= y1 else (y1, y0)
                c0 = max(0, int(math.floor((e_lo - E_MIN) / GRID_RES)) - pad_px)
                c1 = min(GRID_W, int(math.ceil((e_hi - E_MIN) / GRID_RES)) + pad_px + 1)
                r0 = max(0, int(math.floor((N_MAX - n_hi) / GRID_RES)) - pad_px)
                r1 = min(GRID_H, int(math.ceil((N_MAX - n_lo) / GRID_RES)) + pad_px + 1)
                if c0 >= c1 or r0 >= r1:
                    continue

                ec = E_MIN + (np.arange(c0, c1, dtype=np.float32) + 0.5) * GRID_RES
                nc = N_MAX - (np.arange(r0, r1, dtype=np.float32) + 0.5) * GRID_RES
                de = ec[None, :] - np.float32(x0)
                dn = nc[:, None] - np.float32(y0)
                t = np.clip((de * np.float32(dx) + dn * np.float32(dy)) * np.float32(inv_len2), 0.0, 1.0)
                pe = de - t * np.float32(dx)
                pn = dn - t * np.float32(dy)
                d2 = pe * pe + pn * pn
                sub = min_d2[r0:r1, c0:c1]
                np.minimum(sub, d2, out=sub)

    dist = np.sqrt(min_d2)
    del min_d2
    sdf = np.where(inside, -dist, dist).astype(np.float32)
    del inside, dist
    return sdf


def _rss_mb() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0


def _store_npy(derived_dir: Path, name: str, arr: np.ndarray) -> np.ndarray:
    derived_dir.mkdir(parents=True, exist_ok=True)
    p = derived_dir / f"{name}.npy"
    tmp = derived_dir / f".{name}.npy.tmp"
    with open(tmp, "wb") as fp:
        np.save(fp, arr)
    os.replace(tmp, p)
    del arr
    try:
        fd = os.open(str(p), os.O_RDONLY)
        try:
            os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)
        finally:
            os.close(fd)
    except Exception:
        pass
    try:
        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except Exception:
        pass
    return np.load(p, mmap_mode="r")


def _iter_polys(geom) -> list[Polygon]:
    if geom is None or geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    if hasattr(geom, "geoms"):
        out: list[Polygon] = []
        for g in geom.geoms:
            out.extend(_iter_polys(g))
        return out
    return []


def _merge_lines(lines: list[LineString]) -> list[LineString]:
    if not lines:
        return []
    u = unary_union(lines)
    if u.geom_type == "LineString":
        return [u] if u.length > 0.2 else []
    return _iter_linestrings(linemerge(u))


def _is_main_road(ls: LineString, props: dict) -> bool:
    cls = props.get("class")
    if cls in ("primary", "secondary", "tertiary"):
        return True
    if cls == "minor" and props.get("is_route") == 11 and props.get("brunnel") == "bridge":
        cx, cy = ls.centroid.x, ls.centroid.y
        if 2683890.0 <= cx <= 2684020.0 and 1241695.0 <= cy <= 1241820.0:
            return True
    return False


def _is_pedestrian_overpass(ls: LineString, props: dict) -> bool:
    cls = props.get("class")
    if cls in ("footway", "path", "track", "pedestrian", "cycleway"):
        return True
    if cls == "minor" and props.get("is_route") is None:
        cx, cy = ls.centroid.x, ls.centroid.y
        if 2683800.0 <= cx <= 2683920.0 and 1242000.0 <= cy <= 1242140.0:
            return True
        if ls.length <= 15.0:
            return True
    return False


def build_structural_town_cache(cache_dir: Path = RAW_CACHE_DIR, force: bool = False) -> None:
    """Build or verify all v19.0e structural 0.5m grids in cache_dir / 'scene_05m_derived'."""
    t0 = time.time()
    raw_dir = cache_dir / "scene_05m"
    derived_dir = cache_dir / "scene_05m_derived"
    derived_dir.mkdir(parents=True, exist_ok=True)
    marker_p = derived_dir / STRUCTURAL_MARKER

    required = (
        "chm", "rail_along", "road_dist", "road_hw", "road_along", "bridge_along", "crosswalk_mask", "steps_mask", "steps_sdf_05m",
        "steps_ang_05m", "bridge_cls", "bridge_id", "bridge_near_flags_05m", "bridge_sdf_05m",
        "bridge_sdist_ext_05m", "bridge_along_ext_05m", "bridge_hw_ext_05m", "bridge_z_ext_05m", "bridge_ang_ext_05m",
        "dist_shore_05m", "dist_lake_05m", "lake_sdf_05m", "bldg_roof_mask", "bldg_near9m_05m",
        "sem", "dem", "terr_nx", "terr_ny", "terr_nz", "dem_smooth_05m", "steep_cliff_05m",
        "ortho_roof_smooth_05m", "meadow_noise_05m", "yard_pave_mask_05m", "yard_pave_sdf_05m",
        "park_gravel_sdf_05m", "crosswalk_sdf_05m", "footpath_sdf_05m", "parking_sdf_05m", "platform_sdf_05m",
        "pool_rim_05m", "garden_pond_sdf_05m", "pv_clean_05m", "pier_only_mask_05m", "pier_sdf_05m",
        "pier_deck_h_05m", "hedge_mask", "hedge_edt_05m", "foam_ring1_05m", "foam_ring2_05m",
        "road_junction_05m", "carr_sdf_05m", "sw_width_05m", "main_dist_05m", "main_along_05m",
        "parcel_tone_05m", "rail_surf_dist_05m",
    )
    if (not force) and marker_p.exists() and all((derived_dir / f"{nm}.npy").exists() for nm in required):
        return

    print(f"[structural] Building v19.0e architectural town grids in {derived_dir}...", flush=True)

    def _mm_raw(nm: str) -> np.ndarray:
        return np.load(raw_dir / f"{nm}.npy", mmap_mode="r")

    tfm05 = from_bounds(E_MIN, N_MIN, E_MAX, N_MAX, GRID_W, GRID_H)
    w25 = GRID_W * 2
    h25 = GRID_H * 2
    tfm25 = from_bounds(E_MIN, N_MIN, E_MAX, N_MAX, w25, h25)

    # -------------------------------------------------------------------------
    # 0. Ensure unchanging base derived fields exist so we never redo heavy ortho blurs unnecessarily
    # -------------------------------------------------------------------------
    if not (derived_dir / "chm.npy").exists():
        _store_npy(derived_dir, "chm", np.asarray(_mm_raw("chm"), dtype=np.float32))
    if not (derived_dir / "rail_along.npy").exists():
        _store_npy(derived_dir, "rail_along", np.asarray(_mm_raw("rail_along"), dtype=np.float32))
    if not (derived_dir / "bridge_along.npy").exists():
        _store_npy(derived_dir, "bridge_along", np.asarray(_mm_raw("bridge_along"), dtype=np.float32))
    if not (derived_dir / "crosswalk_mask.npy").exists():
        _store_npy(derived_dir, "crosswalk_mask", np.asarray(_mm_raw("crosswalk_mask")) > 0)
    if not (derived_dir / "ortho_roof_smooth_05m.npy").exists():
        ortho_05m = _mm_raw("ortho")
        _ors = np.empty((GRID_H, GRID_W, 3), dtype=np.uint8)
        for _ch in range(3):
            _sm_c = ndimage.gaussian_filter(ortho_05m[:, :, _ch].astype(np.float32), sigma=1.6)
            _ors[:, :, _ch] = np.clip(np.round(_sm_c), 0.0, 255.0).astype(np.uint8)
            del _sm_c
        _store_npy(derived_dir, "ortho_roof_smooth_05m", _ors)
        del _ors
    if not (derived_dir / "meadow_noise_05m.npy").exists():
        rng_m = np.random.default_rng(1350135)
        raw_n = rng_m.standard_normal((GRID_H // 4 + 2, GRID_W // 4 + 2)).astype(np.float32)
        comb_n = 0.65 * ndimage.gaussian_filter(raw_n, sigma=6.5) + 0.35 * ndimage.gaussian_filter(raw_n, sigma=2.0)
        comb_n = (comb_n - comb_n.mean()) / max(1e-5, comb_n.std())
        _store_npy(derived_dir, "meadow_noise_05m", ndimage.zoom(comb_n, 4.0, order=1)[:GRID_H, :GRID_W].astype(np.float16))
        del raw_n, comb_n
    gc.collect()

    # -------------------------------------------------------------------------
    # 1. Load MVT Vector Topography & Exact 2D LOD2 Building Footprints
    # -------------------------------------------------------------------------
    b_feat = json.loads((cache_dir / "kilchberg_boundary_2056.geojson").read_text())
    kpoly = shape(b_feat["geometry"])
    mvt = _load_mvt_features(cache_dir)
    lake_geoms = [g for g, p in mvt.get("water", []) if p.get("class") == "lake"]
    lake_poly = unary_union(lake_geoms) if lake_geoms else Polygon()
    diorama_poly = build_diorama_polygon(kpoly, lake_poly)
    lake_mask = np.asarray(_mm_raw("lake_mask"), dtype=bool)
    diorama_mask = np.asarray(_mm_raw("diorama_mask"), dtype=bool)

    meta = json.loads((cache_dir / "buildings_kilchberg_meta.json").read_text())
    buildings = meta["buildings"]
    nb = len(buildings)

    b3d = np.load(cache_dir / "buildings_kilchberg_3d.npz")
    verts = b3d["verts"]
    bidx = b3d["bldg_idx"]
    stype = b3d["surf_type"]
    b3d.close()
    del b3d

    # Exact per-building 2D roof polygons + minimum roof elevation grid (prevents lakeside terrace DEM poke-through!)
    rm_tri = stype == 1
    rv2 = verts[rm_tri][:, :, :2].copy()
    rz_min_tri = verts[rm_tri][:, :, 2].min(axis=1).copy()
    rb_tri = bidx[rm_tri].copy()
    del verts, bidx, stype, rm_tri
    gc.collect()
    bldg_polys: list[Polygon | None] = [None] * nb
    by_b_tris: list[list[Polygon]] = [[] for _ in range(nb)]
    roof_z_shapes: list[tuple[Polygon, float]] = []
    exact_bldg_shapes: list[tuple[Polygon, int]] = []
    for tri2, zt_min, bi_v in zip(rv2, rz_min_tri, rb_tri):
        p = Polygon(tri2)
        if p.area > 0.015:
            by_b_tris[int(bi_v)].append(p)
            roof_z_shapes.append((p, float(zt_min)))
            exact_bldg_shapes.append((p, int(bi_v) + 1))
    del rv2, rz_min_tri, rb_tri

    apron_polys: list[Polygon] = []
    bldg_block_polys: list[Polygon] = []
    for bi_i in range(nb):
        b_info = buildings[bi_i]
        obj_art = b_info.get("objektart", "")
        tris_p = by_b_tris[bi_i]
        if not tris_p:
            continue
        u_p = unary_union(tris_p).buffer(0.05, join_style=2).buffer(-0.05, join_style=2)
        if u_p.is_empty:
            continue
        bldg_polys[bi_i] = u_p
        if obj_art not in ("Flugdach", "Offenes Gebaeude"):
            # Subtract +0.42m plinth buffer from surface roads so roads NEVER crash into or climb building walls!
            bldg_block_polys.append(u_p.buffer(0.42, join_style=2))
        # Building-aligned rectilinear stone/paver base apron around real buildings (>= 36 m2, dry land)
        if (
            u_p.area >= 36.0
            and b_info["height"] >= 4.0
            and obj_art not in ("Lagertank", "Treibhaus", "Flugdach", "Offenes Gebaeude", "Mauer gross", "Hochkamin")
            and not lake_poly.buffer(0.8).intersects(u_p)
        ):
            ap_w = 1.15 if u_p.area >= 140.0 else 0.85
            apron_polys.append(u_p.buffer(ap_w, join_style=2).simplify(0.20, preserve_topology=True))
    del by_b_tris
    bldg_block_union = unary_union(bldg_block_polys) if bldg_block_polys else Polygon()
    del bldg_block_polys

    raw_rmask = np.load(cache_dir / "bldg_roof_mask_05m.npy")
    exact_rmask_id = rasterize(exact_bldg_shapes, out_shape=(GRID_H, GRID_W), transform=tfm05, dtype=np.int32)
    exact_rmask = exact_rmask_id > 0
    # Rasterize min roof z on 0.5m cells so excavated lakeside terrace roofs never have bare-earth DEM poke above them!
    roof_z_shapes.sort(key=lambda x: -x[1])  # higher first so lower roof wins last write
    min_roof_z_05m = rasterize(
        roof_z_shapes,
        out_shape=(GRID_H, GRID_W),
        transform=tfm05,
        fill=9999.0,
        dtype=np.float32,
    )
    del roof_z_shapes, exact_bldg_shapes

    _brm = ndimage.binary_dilation(raw_rmask, iterations=2)
    _store_npy(derived_dir, "bldg_roof_mask", _brm)
    _store_npy(derived_dir, "bldg_near9m_05m", ndimage.binary_dilation(_brm, iterations=16))
    del _brm
    gc.collect()
    print(f"[structural] Built exact LOD2 building footprints ({time.time()-t0:.1f}s, RSS={_rss_mb():.1f} MB)", flush=True)

    # -------------------------------------------------------------------------
    # 2. System 1: Prune Orphan Road Stubs, Build Unified Filleted Carriageway & Exterior Sidewalk SDF
    # -------------------------------------------------------------------------
    mw_lines: list[tuple[LineString, float]] = []
    main_lines: list[LineString] = []
    collector_lines: list[LineString] = []
    lane_lines: list[tuple[LineString, str]] = []  # (ls, cls)
    foot_lines: list[LineString] = []
    steps_lines: list[LineString] = []
    tunnel_endpoints: list[tuple[float, float]] = []
    bridge_endpoints: list[tuple[float, float]] = []
    rail_surf_geoms: list[Polygon] = []
    rail_surf_lines: list[LineString] = []
    pier_gangways: list[LineString] = []

    for g, p in mvt.get("transportation", []):
        cls = p.get("class")
        subcls = p.get("subclass")
        is_tun = (p.get("brunnel") == "tunnel") or (int(p.get("layer", 0)) < 0)
        is_elev = (p.get("brunnel") == "bridge") or (int(p.get("layer", 0)) > 0)
        for ls in _iter_linestrings(g):
            if is_tun:
                c0_t, c1_t = ls.coords[0], ls.coords[-1]
                tunnel_endpoints.append((float(c0_t[0]), float(c0_t[1])))
                tunnel_endpoints.append((float(c1_t[0]), float(c1_t[1])))
                continue
            if is_elev and lake_poly.buffer(1.5).contains(ls.centroid):
                pier_gangways.append(ls)
                continue
            if cls in ("rail", "transit"):
                if not is_elev:
                    rail_surf_geoms.append(ls.buffer(2.55))
                    rail_surf_lines.append(ls)
                continue
            if is_elev:
                c0_b, c1_b = ls.coords[0], ls.coords[-1]
                bridge_endpoints.append((float(c0_b[0]), float(c0_b[1])))
                bridge_endpoints.append((float(c1_b[0]), float(c1_b[1])))
                continue

            if cls in ("footway", "path", "track", "pedestrian", "cycleway"):
                foot_lines.append(ls.simplify(0.55, preserve_topology=True))
                if subcls == "steps":
                    steps_lines.append(ls)
            elif subcls == "steps" or cls == "steps":
                foot_lines.append(ls.simplify(0.55, preserve_topology=True))
                steps_lines.append(ls)
            elif cls == "motorway":
                hw_mw = 5.4 if not p.get("ramp") else 3.4
                mw_lines.append((ls, hw_mw))
            elif cls in ("primary", "secondary", "tertiary", "minor", "service"):
                if _is_main_road(ls, p):
                    main_lines.append(ls)
                elif cls == "minor" and p.get("is_route") == 11:
                    collector_lines.append(ls)
                else:
                    lane_lines.append((ls, str(cls)))

    # Build endpoint connectivity graph for minor/service lanes to prune orphan/tunnel-severed stubs!
    parking_polys = [g for g, p in mvt.get("landuse", []) if p.get("class") == "parking"]
    parking_union = unary_union(parking_polys) if parking_polys else Polygon()
    anchor_road_union = unary_union(
        [ls for ls, _ in mw_lines] + main_lines + collector_lines + [Point(pt).buffer(2.2) for pt in bridge_endpoints]
    )

    # Group lane_lines into connected components (snapping endpoints within 1.2m)
    n_lanes = len(lane_lines)
    lane_adj: list[list[int]] = [[] for _ in range(n_lanes)]
    lane_eps = [(ls.coords[0], ls.coords[-1]) for ls, _ in lane_lines]
    for i in range(n_lanes):
        a0, a1 = lane_eps[i]
        for j in range(i + 1, n_lanes):
            b0, b1 = lane_eps[j]
            if (
                math.hypot(a0[0] - b0[0], a0[1] - b0[1]) <= 1.2
                or math.hypot(a0[0] - b1[0], a0[1] - b1[1]) <= 1.2
                or math.hypot(a1[0] - b0[0], a1[1] - b0[1]) <= 1.2
                or math.hypot(a1[0] - b1[0], a1[1] - b1[1]) <= 1.2
            ):
                lane_adj[i].append(j)
                lane_adj[j].append(i)

    # Identify disconnected minor/service islands (< 95m total & not connected to main/collector/bridge network)
    visited_l = [False] * n_lanes
    drop_lane = [False] * n_lanes
    demote_to_foot = [False] * n_lanes
    for i in range(n_lanes):
        if visited_l[i]:
            continue
        comp_l = []
        stk = [i]
        visited_l[i] = True
        while stk:
            cur = stk.pop()
            comp_l.append(cur)
            for nb_l in lane_adj[cur]:
                if not visited_l[nb_l]:
                    visited_l[nb_l] = True
                    stk.append(nb_l)
        comp_geom = unary_union([lane_lines[k][0] for k in comp_l])
        tot_len = sum(float(lane_lines[k][0].length) for k in comp_l)
        touches_anchor = (not anchor_road_union.is_empty) and comp_geom.distance(anchor_road_union) <= 1.8
        touches_boundary = not diorama_poly.buffer(-6.0).contains(comp_geom)
        if (not touches_anchor) and (not touches_boundary) and tot_len < 110.0:
            # Disconnected severed tunnel/park stub (like Patch 4 Seestrasse underpass ramp!):
            # if it connects to footpaths/steps, demote to narrow footpath; otherwise drop completely!
            foot_u = unary_union(foot_lines) if foot_lines else Polygon()
            if (not foot_u.is_empty) and comp_geom.distance(foot_u) <= 2.5:
                for k in comp_l:
                    demote_to_foot[k] = True
            else:
                for k in comp_l:
                    drop_lane[k] = True

    # Prune short blind degree-1 dead-end service / unrouted minor stubs ending in empty grass (>7.5m from any building/parking)
    dest_union = unary_union([bldg_block_union, parking_union])
    all_kept_lines_tmp = [ls for ls, _ in mw_lines] + main_lines + collector_lines + [
        lane_lines[k][0] for k in range(n_lanes) if not drop_lane[k] and not demote_to_foot[k]
    ]
    for k in range(n_lanes):
        if drop_lane[k] or demote_to_foot[k]:
            continue
        ls_k, cls_k = lane_lines[k]
        if ls_k.length > 36.0:
            continue
        p0, p1 = Point(ls_k.coords[0]), Point(ls_k.coords[-1])
        # Count neighbors at p0 and p1
        deg0 = sum(1 for m_idx, other in enumerate(all_kept_lines_tmp) if other is not ls_k and other.distance(p0) <= 1.2)
        deg1 = sum(1 for m_idx, other in enumerate(all_kept_lines_tmp) if other is not ls_k and other.distance(p1) <= 1.2)
        for deg_ep, pt_ep in ((deg0, p0), (deg1, p1)):
            if deg_ep == 0 and diorama_poly.buffer(-6.0).contains(pt_ep):
                near_tun = any(math.hypot(pt_ep.x - tx, pt_ep.y - ty) <= 2.5 for tx, ty in tunnel_endpoints)
                far_from_dest = dest_union.is_empty or (pt_ep.distance(dest_union) > 7.5)
                if near_tun or (far_from_dest and (cls_k == "service" or ls_k.length < 26.0)):
                    drop_lane[k] = True
                    break

    kept_lanes: list[LineString] = []
    culdesac_heads: list[Polygon] = []
    for k in range(n_lanes):
        if demote_to_foot[k]:
            foot_lines.append(lane_lines[k][0].simplify(0.55, preserve_topology=True))
        elif not drop_lane[k]:
            kept_lanes.append(lane_lines[k][0])

    # Identify clean residential cul-de-sac dead-ends (degree-1 tips inside town near houses)
    final_surf_lines = main_lines + collector_lines + kept_lanes
    for ls_k in kept_lanes:
        if ls_k.length < 10.0:
            continue
        for ep_xy in (ls_k.coords[0], ls_k.coords[-1]):
            pt_ep = Point(ep_xy)
            if not diorama_poly.buffer(-10.0).contains(pt_ep):
                continue
            has_nb = any((other is not ls_k) and (other.distance(pt_ep) <= 1.2) for other in final_surf_lines)
            if (not has_nb) and (not dest_union.is_empty) and (2.2 <= pt_ep.distance(bldg_block_union) <= 9.0):
                culdesac_heads.append(pt_ep.buffer(2.35, resolution=12))

    n_pruned = sum(drop_lane) + sum(demote_to_foot)
    print(f"[structural] Pruned/demoted {n_pruned} orphan/tunnel road stubs; {len(culdesac_heads)} clean cul-de-sacs.", flush=True)

    # Merged continuous centerlines by hierarchy
    merged_main = _merge_lines(main_lines)
    merged_coll = _merge_lines(collector_lines)
    merged_lanes = _merge_lines(kept_lanes)

    # Unified Filleted Asphalt Carriageway Polygon (separating carriageway from exterior sidewalks!)
    main_carr_raw = unary_union([ls.buffer(3.05, cap_style=1, join_style=1, resolution=12) for ls in merged_main]) if merged_main else Polygon()
    coll_carr_raw = unary_union([ls.buffer(2.15, cap_style=1, join_style=1, resolution=12) for ls in merged_coll]) if merged_coll else Polygon()
    lane_carr_raw = unary_union(
        [ls.buffer(1.65, cap_style=1, join_style=1, resolution=10) for ls in merged_lanes] + culdesac_heads
    ) if (merged_lanes or culdesac_heads) else Polygon()

    all_carr_raw = unary_union([g for g in (main_carr_raw, coll_carr_raw, lane_carr_raw) if not g.is_empty])
    # +1.85m / -1.85m round-join vector fillet creates smooth curved intersection radii across ALL T/Y/4-way junctions!
    filleted_carr = all_carr_raw.buffer(1.85, join_style=1, resolution=16).buffer(-1.85, join_style=1, resolution=16)
    if not bldg_block_union.is_empty:
        filleted_carr = filleted_carr.difference(bldg_block_union)
    if not lake_poly.is_empty:
        filleted_carr = filleted_carr.difference(lake_poly)

    # Sidewalk envelope around main (1.30m Trottoir) & collector (0.85m Trottoir) roads, strictly outside filleted_carr
    main_tot_poly = main_carr_raw.buffer(1.42, join_style=1, resolution=12).difference(bldg_block_union).difference(lake_poly) if not main_carr_raw.is_empty else Polygon()
    coll_tot_poly = coll_carr_raw.buffer(0.92, join_style=1, resolution=12).difference(bldg_block_union).difference(lake_poly) if not coll_carr_raw.is_empty else Polygon()

    # v19.2: Exact analytical vector signed distance to unified filleted carriageway polygon (ZERO 0.5m staircase!)
    sdf05 = _compute_exact_poly_sdf(filleted_carr, tfm05, max_dist_m=8.0, simplify_tol=0.04)
    _store_npy(derived_dir, "carr_sdf_05m", np.clip(sdf05, -8.0, 8.0).astype(np.float16))
    gc.collect()

    # Local exterior sidewalk width field sw_width_05m (1.30m main, 0.85m collector, 0.0m narrow lane)
    sw_w = np.zeros((GRID_H, GRID_W), dtype=np.float32)
    if not coll_tot_poly.is_empty:
        m_coll_sw = rasterize([(g, 1) for g in _iter_polys(coll_tot_poly.buffer(0.6))], out_shape=(GRID_H, GRID_W), transform=tfm05, dtype=np.uint8) > 0
        sw_w[m_coll_sw] = 0.85
        del m_coll_sw
    if not main_tot_poly.is_empty:
        m_main_sw = rasterize([(g, 1) for g in _iter_polys(main_tot_poly.buffer(0.8))], out_shape=(GRID_H, GRID_W), transform=tfm05, dtype=np.uint8) > 0
        sw_w[m_main_sw] = 1.30
        del m_main_sw
    sw_w = ndimage.gaussian_filter(sw_w, sigma=1.1)
    _store_npy(derived_dir, "sw_width_05m", sw_w.astype(np.float16))

    # Main-road-ONLY centerline distance & arc-length (uninterrupted Seestrasse / Dorfstrasse / Alte Landstrasse markings!)
    main_d16, main_s16, _, _ = _rasterize_centerline_field([(ls, 4.35) for ls in merged_main], max_dist_m=12.0)
    _store_npy(derived_dir, "main_dist_05m", main_d16)
    _store_npy(derived_dir, "main_along_05m", main_s16)
    del main_d16, main_s16

    # Also update road_along (for clean minor/motorway drainage grate & sidewalk joint spacing along pruned network)
    all_cl_hw = (
        [(ls, hw) for ls, hw in mw_lines]
        + [(ls, 4.35) for ls in merged_main]
        + [(ls, 3.00) for ls in merged_coll]
        + [(ls, 1.85) for ls in merged_lanes]
    )
    rd_d16, rd_s16, rd_hw16, _ = _rasterize_centerline_field(all_cl_hw, max_dist_m=10.0)
    _store_npy(derived_dir, "road_dist", rd_d16)
    _store_npy(derived_dir, "road_hw", rd_hw16)
    _store_npy(derived_dir, "road_along", rd_s16.astype(np.float32))
    del all_cl_hw, rd_d16, rd_s16, rd_hw16
    gc.collect()
    print(f"[structural] Built unified filleted carriageway & exterior sidewalk SDF ({time.time()-t0:.1f}s, RSS={_rss_mb():.1f} MB)", flush=True)

    # -------------------------------------------------------------------------
    # 3. Clean Semantic Grid (sem), Regularized Swimming Pools, Garden Ponds, Straightened Stairs & SBB Platforms
    # -------------------------------------------------------------------------
    sem = np.zeros((GRID_H, GRID_W), dtype=np.uint8)

    def _burn(shapes_list, code: int) -> None:
        valid_s = [(g, code) for g in shapes_list if g is not None and not g.is_empty]
        if valid_s:
            b_arr = rasterize(valid_s, out_shape=(GRID_H, GRID_W), transform=tfm05, dtype=np.uint8)
            m = b_arr > 0
            sem[m] = b_arr[m]

    _burn([g for g, p in mvt.get("landcover", []) if p.get("class") == "wood"], G_FOREST)
    _burn([g for g, p in mvt.get("landuse", []) if p.get("class") in ("cemetery", "hospital", "school")], G_PARK_CEMETERY)
    _burn([g for g, p in mvt.get("landcover", []) if p.get("subclass") in ("park", "orchard", "plant_nursery")], G_PARK_CEMETERY)
    _burn([g for g, p in mvt.get("landcover", []) if p.get("subclass") == "vineyard"], G_VINEYARD)
    _burn([g.difference(bldg_block_union) for g in parking_polys], G_PARKING)

    # Preserve exact G_PITCH from raw sem
    raw_sem = np.asarray(_mm_raw("sem"))
    sem[raw_sem == G_PITCH] = G_PITCH
    _burn([g.buffer(1.4) for g, p in mvt.get("waterway", []) if p.get("class") == "stream"], G_STREAM)

    # Straightened footpaths & architectural straight staircases (v19.2: exact continuous vector SDFs!)
    foot_polys = [ls.buffer(0.95, cap_style=1, join_style=1, resolution=8).difference(bldg_block_union) for ls in foot_lines]
    _burn(foot_polys, G_FOOTPATH)

    merged_steps = [
        ls.simplify(0.95, preserve_topology=True)
        for ls in _merge_lines(steps_lines)
        if ls.length >= 1.5 and ls.intersects(diorama_poly)
    ]
    raw_bcls = np.asarray(_mm_raw("bridge_cls"))
    steps_mask = np.zeros((GRID_H, GRID_W), dtype=bool)
    steps_ang_05m = np.zeros((GRID_H, GRID_W), dtype=np.float16)
    step_polys: list[Polygon] = []
    if merged_steps:
        step_polys = [ls.buffer(1.10, cap_style=2, join_style=2).difference(bldg_block_union) for ls in merged_steps]
        _burn(step_polys, G_FOOTPATH)
        raw_st = rasterize([(g, 1) for g in step_polys if not g.is_empty], out_shape=(GRID_H, GRID_W), transform=tfm05, dtype=np.uint8) > 0
        steps_mask = raw_st & (~lake_mask) & (raw_bcls != BR_STEPS)
        _, _, _, s_ang = _rasterize_centerline_field([(ls, 1.15) for ls in merged_steps], max_dist_m=3.5)
        steps_ang_05m = s_ang
        del raw_st, s_ang
    _store_npy(derived_dir, "steps_mask", steps_mask)
    _store_npy(derived_dir, "steps_ang_05m", steps_ang_05m)
    if step_polys:
        _steps_u = unary_union([g for g in step_polys if not g.is_empty]).difference(lake_poly)
        _st_sdf = _compute_exact_poly_sdf(_steps_u, tfm05, max_dist_m=4.0, simplify_tol=0.04)
        del _steps_u
    else:
        _st_sdf = np.full((GRID_H, GRID_W), 4.0, dtype=np.float32)
    _store_npy(derived_dir, "steps_sdf_05m", np.clip(_st_sdf, -4.0, 4.0).astype(np.float16))
    del steps_ang_05m, _st_sdf

    _foot_all_u = unary_union([g for g in (foot_polys + step_polys) if g is not None and not g.is_empty])
    if not lake_poly.is_empty:
        _foot_all_u = _foot_all_u.difference(lake_poly)
    _fp_sdf = _compute_exact_poly_sdf(_foot_all_u, tfm05, max_dist_m=5.0, simplify_tol=0.05)
    _store_npy(derived_dir, "footpath_sdf_05m", np.clip(_fp_sdf, -5.0, 5.0).astype(np.float16))
    del foot_polys, step_polys, _foot_all_u, _fp_sdf
    gc.collect()

    # Exact continuous surface-only SBB railway centerline distance (ZERO 0.5m G_RAILWAY ballast staircase!)
    rl_surf_d16, _, _, _ = _rasterize_centerline_field([(ls, 2.35) for ls in rail_surf_lines], max_dist_m=10.0)
    _store_npy(derived_dir, "rail_surf_dist_05m", rl_surf_d16)
    del rl_surf_d16

    # Burn pruned & building-cleared roads into sem
    _burn(_iter_polys(filleted_carr) + _iter_polys(coll_tot_poly), G_STREET_MINOR)
    _burn(_iter_polys(main_tot_poly), G_STREET_MAIN)
    mw_polys = [ls.buffer(hw).difference(bldg_block_union) for ls, hw in mw_lines]
    _burn(mw_polys, G_MOTORWAY)
    mw_union = unary_union([g for g in mw_polys if not g.is_empty]) if mw_polys else Polygon()
    del mw_polys
    _burn(rail_surf_geoms, G_RAILWAY)
    rail_surf_union = unary_union([g for g in rail_surf_geoms if not g.is_empty]) if rail_surf_geoms else Polygon()

    # Clean parallel Bahnhof Kilchberg SBB station platforms (v19.4: full 305m corridor, zero width-step pinches!)
    _burn([g.buffer(0.75) for g, _ in mvt.get("construct", [])] + [g.buffer(1.6) for g in pier_gangways], G_PLATFORM_PIER)
    bhf_clip_box = box(2683804.0, 1241905.0, 2683914.0, 1242240.0)
    bhf_plat_box = box(2683808.0, 1241925.0, 2683910.0, 1242232.0)
    bend_gang_poly = box(2684034.0, 1242064.0, 2684056.5, 1242076.0)
    bhf_rail_segs = [ls.intersection(bhf_plat_box) for ls in rail_surf_lines if ls.intersects(bhf_plat_box)]
    bhf_rail_u = unary_union(bhf_rail_segs) if bhf_rail_segs else Polygon()
    bhf_plat_poly = (
        bhf_rail_u.buffer(4.55, cap_style=2, join_style=2)
        .difference(bhf_rail_u.buffer(1.52, cap_style=2, join_style=2))
        .difference(lake_poly)
        if not bhf_rail_u.is_empty
        else Polygon()
    )
    other_land_plat = [
        g.buffer(0.75, join_style=2).difference(bhf_clip_box).difference(bend_gang_poly).difference(lake_poly).difference(bldg_block_union)
        for g, _ in mvt.get("construct", [])
    ]
    all_plat_poly = unary_union([g for g in ([bhf_plat_poly] + other_land_plat) if g is not None and not g.is_empty])
    _pl_sdf = _compute_exact_poly_sdf(all_plat_poly, tfm05, max_dist_m=6.0, simplify_tol=0.04)
    _store_npy(derived_dir, "platform_sdf_05m", np.clip(_pl_sdf, -6.0, 6.0).astype(np.float16))
    del _pl_sdf, bhf_rail_segs, bhf_rail_u, other_land_plat

    bhf_r0 = int(np.clip((N_MAX - 1242240.0) / GRID_RES, 0, GRID_H))
    bhf_r1 = int(np.clip((N_MAX - 1241905.0) / GRID_RES, 0, GRID_H))
    bhf_c0 = int(np.clip((2683804.0 - E_MIN) / GRID_RES, 0, GRID_W))
    bhf_c1 = int(np.clip((2683914.0 - E_MIN) / GRID_RES, 0, GRID_W))
    sub_sem_bhf = sem[bhf_r0:bhf_r1, bhf_c0:bhf_c1]
    sub_sem_bhf[sub_sem_bhf == G_PLATFORM_PIER] = G_TERRAIN
    _burn(_iter_polys(bhf_plat_poly), G_PLATFORM_PIER)
    del bhf_plat_poly, all_plat_poly, rail_surf_lines

    # Bendlikon Pier shore abutment -> G_FOOTPATH
    _e05_row = E_MIN + (np.arange(GRID_W, dtype=np.float32) + 0.5) * GRID_RES
    _n05_col = N_MAX - (np.arange(GRID_H, dtype=np.float32) + 0.5) * GRID_RES
    _bend_gang_box = np.outer((_n05_col >= 1242064.0) & (_n05_col <= 1242076.0), (_e05_row >= 2684034.0) & (_e05_row <= 2684056.5))
    sem[_bend_gang_box & (~lake_mask) & (sem == G_PLATFORM_PIER)] = G_FOOTPATH

    # Filter & Regularize Swimming Pools (G_POOL) vs Natural Dark Garden Ponds (garden_pond_sdf_05m)
    ortho_05m = _mm_raw("ortho")
    valid_pool_polys: list[Polygon] = []
    natural_pond_polys: list[Polygon] = []
    for g_pl, p_pl in mvt.get("water", []):
        if p_pl.get("class") != "pool":
            continue
        for poly_p in _iter_polys(g_pl):
            if poly_p.area < 22.0 or not poly_p.intersects(diorama_poly):
                continue  # Purge <22 m2 lawn fountains/basins!
            mrr_p = poly_p.minimum_rotated_rectangle
            comp_p = poly_p.area / max(1e-3, mrr_p.area)
            cx_p, cy_p = poly_p.centroid.x, poly_p.centroid.y
            is_seebad_p = (2684235.0 <= cx_p <= 2684315.0) and (1241435.0 <= cy_p <= 1241525.0)
            pc0 = max(0, int((poly_p.bounds[0] - E_MIN) / GRID_RES))
            pc1 = min(GRID_W, int((poly_p.bounds[2] - E_MIN) / GRID_RES) + 1)
            pr0 = max(0, int((N_MAX - poly_p.bounds[3]) / GRID_RES))
            pr1 = min(GRID_H, int((N_MAX - poly_p.bounds[1]) / GRID_RES) + 1)
            sub_op = ortho_05m[pr0:pr1, pc0:pc1].reshape(-1, 3).astype(np.float32)
            med_rgb = np.median(sub_op, axis=0) if len(sub_op) > 0 else np.array([100.0, 100.0, 100.0])
            # Real chlorinated swimming pool: Seebad OR rectilinear & blue-cyan / bright water in ortho
            is_blue_pool = (med_rgb[2] >= med_rgb[0] + 10.0) and (med_rgb[1] >= med_rgb[0] + 6.0)
            if is_seebad_p:
                # Regularize Seebad pool to its clean 4-sided rotated rectangle (un-corrupted by overhanging tree LiDAR!)
                valid_pool_polys.append(mrr_p.buffer(-0.35, join_style=2))
            elif comp_p >= 0.78 and (is_blue_pool or (poly_p.area >= 32.0 and med_rgb[2] > med_rgb[0] + 4.0 and med_rgb.mean() > 95.0)):
                valid_pool_polys.append(mrr_p if comp_p >= 0.86 else poly_p)
            elif poly_p.area >= 26.0:
                natural_pond_polys.append(poly_p)

    _burn(valid_pool_polys, G_POOL)
    sem[lake_mask & (sem != G_PLATFORM_PIER)] = G_LAKE
    _store_npy(derived_dir, "sem", sem)

    is_pool_m = sem == G_POOL
    _prim = ndimage.binary_dilation(is_pool_m, iterations=2) & (~is_pool_m) & (~lake_mask) & (~exact_rmask)
    _store_npy(derived_dir, "pool_rim_05m", _prim)
    del _prim

    if natural_pond_polys:
        pond_m = rasterize([(g, 1) for g in natural_pond_polys], out_shape=(GRID_H, GRID_W), transform=tfm05, dtype=np.uint8) > 0
        pond_m &= (~lake_mask) & (~exact_rmask) & (sem != G_POOL)
        _store_npy(derived_dir, "garden_pond_sdf_05m", ndimage.gaussian_filter(pond_m.astype(np.float32), sigma=0.75).astype(np.float16))
        del pond_m
    else:
        _store_npy(derived_dir, "garden_pond_sdf_05m", np.zeros((GRID_H, GRID_W), dtype=np.float16))
    print(f"[structural] Kept {len(valid_pool_polys)} verified rectangular pools & {len(natural_pond_polys)} natural garden ponds.", flush=True)

    # -------------------------------------------------------------------------
    # 4. Bridge Filtering & Continuous Outward Extrapolation (kills 0.5m crumpled accordion parapets!)
    # -------------------------------------------------------------------------
    _bcls = np.array(raw_bcls, copy=True)
    _bid = np.array(_mm_raw("bridge_id"), copy=True)
    _br_lbl, _br_n = ndimage.label(_bcls > 0, structure=np.ones((3, 3), dtype=np.int32))
    if _br_n > 0:
        _br_cnts = np.bincount(_br_lbl.ravel())
        _sm_ids = np.nonzero(_br_cnts < 20)[0]
        _sm_ids = _sm_ids[_sm_ids > 0]
        if len(_sm_ids) > 0:
            _drop_b = np.isin(_br_lbl, _sm_ids)
            _bcls[_drop_b] = 0
            _bid[_drop_b] = 0
            del _drop_b
    del _br_lbl, raw_bcls
    _store_npy(derived_dir, "bridge_cls", _bcls)
    _store_npy(derived_dir, "bridge_id", _bid)

    _br_any = _bcls > 0
    _br_mw = _bcls == BR_MOTORWAY
    _br_flags = np.zeros((GRID_H, GRID_W), dtype=np.uint8)
    if _br_any.any():
        _n3 = ndimage.binary_dilation(_br_any, iterations=6)
        _n4 = ndimage.binary_dilation(_n3, iterations=2)
        _br_flags[_n3] |= np.uint8(1)
        _br_flags[_n4] |= np.uint8(2)
        del _n3, _n4
    if _br_mw.any():
        _br_flags[ndimage.binary_dilation(_br_mw, iterations=14)] |= np.uint8(4)
    _store_npy(derived_dir, "bridge_near_flags_05m", _br_flags)

    # Smooth bridge deck SDF + nearest-neighbor extrapolated bridge attributes so bilinear sampling at deck edges never drops to 0!
    _store_npy(derived_dir, "bridge_sdf_05m", ndimage.gaussian_filter(_br_any.astype(np.float32), sigma=0.68).astype(np.float16))
    _, (_ir_b, _ic_b) = ndimage.distance_transform_edt(~_br_any, return_indices=True)
    for src_nm, dst_nm, dt in (
        ("bridge_sdist", "bridge_sdist_ext_05m", np.float16),
        ("bridge_along", "bridge_along_ext_05m", np.float16),
        ("bridge_hw", "bridge_hw_ext_05m", np.float16),
        ("bridge_z", "bridge_z_ext_05m", np.float32),
        ("bridge_ang", "bridge_ang_ext_05m", np.float16),
    ):
        raw_ba = np.asarray(_mm_raw(src_nm))
        ext_ba = raw_ba[_ir_b, _ic_b].astype(dt)
        if src_nm == "bridge_z":
            # Smooth small 0.5m elevation ripples along bridge decks
            ext_ba = np.where(_br_any, ndimage.gaussian_filter(ext_ba, sigma=0.8), ext_ba).astype(np.float32)
        _store_npy(derived_dir, dst_nm, ext_ba)
        del raw_ba, ext_ba
    del _ir_b, _ic_b, _bid
    gc.collect()

    # -------------------------------------------------------------------------
    # 5. Shoreline SDFs, DEM Clamping Under Terraces, Pool Terrace Flattening & Stair Flight Smoothing
    # -------------------------------------------------------------------------
    _dist_lake = ndimage.distance_transform_edt(~lake_mask).astype(np.float32) * GRID_RES
    _store_npy(derived_dir, "dist_lake_05m", _dist_lake)
    del _dist_lake
    _store_npy(derived_dir, "dist_shore_05m", (ndimage.distance_transform_edt(lake_mask).astype(np.float32) * GRID_RES).astype(np.float16))
    _store_npy(derived_dir, "lake_sdf_05m", ndimage.gaussian_filter(lake_mask.astype(np.float32), sigma=0.95).astype(np.float16))

    _prot_dem = (
        np.isin(sem, [G_STREET_MAIN, G_STREET_MINOR, G_MOTORWAY, G_FOOTPATH, G_PARKING, G_RAILWAY, G_PLATFORM_PIER, G_STREAM, G_POOL, G_PITCH, G_VINEYARD])
        | (sdf05 <= (sw_w + 0.35))
        | _br_any
        | steps_mask
        | ndimage.binary_dilation(lake_mask, iterations=5)
    )
    _dist_prot = ndimage.distance_transform_edt(~_prot_dem).astype(np.float32) * GRID_RES
    del _prot_dem
    _w_sm = np.clip((_dist_prot - 0.5) / 3.5, 0.0, 1.0)
    del _dist_prot
    _w_sm *= _w_sm * (3.0 - 2.0 * _w_sm)
    _dem = np.array(_mm_raw("dem"), dtype=np.float32, copy=True)
    _dem_g = ndimage.gaussian_filter(_dem, sigma=3.5)
    _dem += _w_sm * np.clip(_dem_g - _dem, -1.5, 1.5)
    del _w_sm, _dem_g

    # Flatten every valid swimming pool + its 1.5m coping terrace (with 2.5m C1 blend into surrounding bank)
    # Eliminates 100% of overhanging hillside cliff spikes chewing into Seebad's pool (11_8.webp)!
    for poly_p in valid_pool_polys:
        p_core = rasterize([(poly_p.buffer(1.2), 1)], out_shape=(GRID_H, GRID_W), transform=tfm05, dtype=np.uint8) > 0
        p_core &= ~lake_mask
        if not p_core.any():
            continue
        cx_p, cy_p = poly_p.centroid.x, poly_p.centroid.y
        is_sb = (2684235.0 <= cx_p <= 2684315.0) and (1241435.0 <= cy_p <= 1241525.0)
        z_flat = 406.55 if is_sb else float(np.percentile(_dem[p_core], 60))
        pr0 = max(0, int((N_MAX - poly_p.bounds[3]) / GRID_RES) - 10)
        pr1 = min(GRID_H, int((N_MAX - poly_p.bounds[1]) / GRID_RES) + 11)
        pc0 = max(0, int((poly_p.bounds[0] - E_MIN) / GRID_RES) - 10)
        pc1 = min(GRID_W, int((poly_p.bounds[2] - E_MIN) / GRID_RES) + 11)
        sub_core = p_core[pr0:pr1, pc0:pc1]
        d_out = ndimage.distance_transform_edt(~sub_core).astype(np.float32) * GRID_RES
        t_bl = np.clip(d_out / 2.8, 0.0, 1.0)
        t_bl = t_bl * t_bl * (3.0 - 2.0 * t_bl)
        sub_d = _dem[pr0:pr1, pc0:pc1]
        sub_l = lake_mask[pr0:pr1, pc0:pc1]
        blended = (1.0 - t_bl) * z_flat + t_bl * sub_d
        _dem[pr0:pr1, pc0:pc1] = np.where(sub_l, sub_d, blended)
        del p_core

    # Smooth DEM along straightened surface staircases so steps descend evenly instead of lumpy caterpillars
    if steps_mask.any():
        dem_st_sm = ndimage.gaussian_filter(_dem, sigma=2.4)
        _dem[steps_mask] = dem_st_sm[steps_mask]
        del dem_st_sm

    # Clamp DEM strictly <= min_roof_z_05m - 0.45m inside building footprints (kills 17_6.webp terrace waffle poke-through!)
    under_roof_poke = exact_rmask & (min_roof_z_05m < 9000.0) & (_dem > (min_roof_z_05m - 0.45))
    if under_roof_poke.any():
        _dem[under_roof_poke] = np.maximum(LAKE_SURFACE_Z + 0.05, min_roof_z_05m[under_roof_poke] - 0.45)
    del min_roof_z_05m, under_roof_poke
    _dem[lake_mask] = LAKE_SURFACE_Z
    _store_npy(derived_dir, "dem", _dem)

    dem_sm = ndimage.gaussian_filter(_dem, sigma=2.2)
    dz_drow, dz_dcol = np.gradient(dem_sm, GRID_RES)
    del dem_sm
    nlen = np.sqrt(dz_dcol * dz_dcol + dz_drow * dz_drow + 1.0)
    _store_npy(derived_dir, "terr_nx", (-dz_dcol / nlen).astype(np.float16))
    _store_npy(derived_dir, "terr_ny", (dz_drow / nlen).astype(np.float16))
    _tnz = (1.0 / nlen).astype(np.float32)
    _store_npy(derived_dir, "terr_nz", _tnz.astype(np.float16))
    del dz_drow, dz_dcol, nlen

    _dem_sm16 = ndimage.gaussian_filter(_dem, sigma=1.6).astype(np.float32)
    # Keep pool cores & building footprints clamped in dem_smooth_05m too
    _dem_sm16[sem == G_POOL] = _dem[sem == G_POOL]
    _dem_sm16[exact_rmask] = np.minimum(_dem_sm16[exact_rmask], _dem[exact_rmask])
    _store_npy(derived_dir, "dem_smooth_05m", _dem_sm16)
    del _dem_sm16

    _dem_drop5 = (ndimage.maximum_filter(_dem, size=5) - ndimage.minimum_filter(_dem, size=5)).astype(np.float32)
    raw_cliff = (_tnz < 0.64) & (~lake_mask) & (sem != G_POOL)
    _cliff = ndimage.binary_opening(raw_cliff, structure=np.ones((3, 3), dtype=bool))
    del raw_cliff
    _near_street_cut = (
        (sdf05 > (sw_w + 0.25))
        & (sdf05 <= (sw_w + 2.4))
        & (_tnz < 0.72)
        & (_dem_drop5 >= 1.75)
        & (~lake_mask)
        & (~exact_rmask)
        & (_br_flags == 0)
        & (~np.isin(sem, [G_STREET_MAIN, G_STREET_MINOR, G_MOTORWAY, G_RAILWAY, G_POOL, G_PITCH]))
    )
    del _dem_drop5
    _st_rw = ndimage.binary_opening(_near_street_cut, structure=np.ones((2, 2), dtype=bool))
    del _near_street_cut
    _rw_lbl, _rw_n = ndimage.label(_st_rw)
    if _rw_n > 0:
        _rw_cnt = np.bincount(_rw_lbl.ravel())
        _rw_keep = _rw_cnt >= 36
        _rw_keep[0] = False
        _cliff |= _rw_keep[_rw_lbl]
    del _st_rw, _rw_lbl, _br_flags, _br_any
    _store_npy(derived_dir, "steep_cliff_05m", _cliff)
    del _cliff
    gc.collect()
    print(f"[structural] Built pool-flattened & terrace-clamped DEM + bridge extrapolations ({time.time()-t0:.1f}s, RSS={_rss_mb():.1f} MB)", flush=True)

    # -------------------------------------------------------------------------
    # 6. System 3: Vector Building Aprons, Orthogonal Entry Walkways, Civic Schoolyards & Parcel Zones
    #    (ZERO ortho-thresholded amoeba yard_pave puddles!)
    # -------------------------------------------------------------------------
    o_r = ortho_05m[:, :, 0].astype(np.int16)
    o_g = ortho_05m[:, :, 1].astype(np.int16)
    o_b = ortho_05m[:, :, 2].astype(np.int16)
    lum05 = (0.299 * o_r + 0.587 * o_g + 0.114 * o_b).astype(np.float32)
    chroma05 = (np.maximum(np.maximum(o_r, o_g), o_b) - np.minimum(np.minimum(o_r, o_g), o_b)).astype(np.int16)
    green_excess05 = (o_g - 0.5 * (o_r + o_b)).astype(np.float32)

    _pitch_setback = ndimage.binary_dilation(sem == G_PITCH, iterations=4)
    _hedge_raw = np.asarray(_mm_raw("hedge_mask")) > 0
    _hedge_setback = ndimage.binary_dilation(_hedge_raw, iterations=2)
    _road_setback = ndimage.binary_dilation(np.isin(sem, [G_STREET_MAIN, G_STREET_MINOR, G_FOOTPATH]), iterations=2)
    _cem_box = np.outer((_n05_col >= 1241048.0) & (_n05_col <= 1241320.0), (_e05_row >= 2683370.0) & (_e05_row <= 2683505.0))
    del _e05_row, _n05_col

    # 6a. Verified Flat Orthogonal Civic & Schoolyard Plazas (Schulhaus Alte Landstrasse SW Vorplatz + Pausenhof, Dorfstrasse, St. Elisabeth)
    _chm_arr = np.asarray(np.load(derived_dir / "chm.npy", mmap_mode="r"))
    _near_bldg_27m = ndimage.binary_dilation(raw_rmask, iterations=54)
    _raw_civic = (
        (sem == G_PARK_CEMETERY)
        & (~_cem_box)
        & _near_bldg_27m
        & (~_pitch_setback)
        & (~_hedge_setback)
        & (~_road_setback)
        & (~lake_mask)
        & (_chm_arr < 1.5)
        & (_tnz >= 0.975)
        & (lum05 > 129.0)
        & ((o_g - o_b) < 8)
        & (chroma05 < 18)
    )
    del _near_bldg_27m
    _pg_cand = ndimage.binary_opening(
        ndimage.binary_closing(ndimage.binary_opening(_raw_civic, structure=np.ones((2, 2), dtype=bool)), structure=np.ones((7, 7), dtype=bool)),
        structure=np.ones((5, 5), dtype=bool),
    )
    del _raw_civic
    _pgl, _pgn = ndimage.label(_pg_cand)
    del _pg_cand
    _civic_plaza = np.zeros((GRID_H, GRID_W), dtype=bool)
    civic_plaza_polys: list[Polygon] = []
    if _pgn > 0:
        _pg_cnts = np.bincount(_pgl.ravel())
        _pg_slices = ndimage.find_objects(_pgl)
        for _pcid in range(1, _pgn + 1):
            if int(_pg_cnts[_pcid]) < 240:
                continue
            _psl = _pg_slices[_pcid - 1]
            _r0_p, _r1_p = max(0, _psl[0].start - 20), min(GRID_H, _psl[0].stop + 20)
            _c0_p, _c1_p = max(0, _psl[1].start - 20), min(GRID_W, _psl[1].stop + 20)
            _pcomp = _pgl[_r0_p:_r1_p, _c0_p:_c1_p] == _pcid
            _rm_bool = np.asarray(raw_rmask[_r0_p:_r1_p, _c0_p:_c1_p], dtype=bool)
            if not (ndimage.binary_dilation(_rm_bool, iterations=16) & _pcomp).any():
                continue
            _dem_p = _dem[_r0_p:_r1_p, _c0_p:_c1_p][_pcomp]
            if float(ndimage.distance_transform_edt(_pcomp).max()) < 5.0 or float(_dem_p.max() - _dem_p.min()) > 2.4:
                continue
            _src_p = _rm_bool.astype(np.float32) if _rm_bool.sum() >= 20 else _pcomp.astype(np.float32)
            _gy_p, _gx_p = ndimage.sobel(_src_p, axis=0), ndimage.sobel(_src_p, axis=1)
            _mag_p = np.hypot(_gx_p, _gy_p)
            _val_p = _mag_p > 0.25
            if _val_p.any():
                _ang_p = np.arctan2(_gy_p[_val_p], _gx_p[_val_p])
                _deg_p = math.degrees(
                    0.25 * math.atan2(float(np.sum(np.sin(4.0 * _ang_p) * _mag_p[_val_p])), float(np.sum(np.cos(4.0 * _ang_p) * _mag_p[_val_p])))
                )
            else:
                _deg_p = 0.0
            _ph_y, _pw_y = _pcomp.shape
            _psq = (int(math.ceil(math.hypot(_ph_y, _pw_y))) + 12) | 1
            _ppad = np.zeros((_psq, _psq), dtype=np.float32)
            _poy, _pox = (_psq - _ph_y) // 2, (_psq - _pw_y) // 2
            _ppad[_poy : _poy + _ph_y, _pox : _pox + _pw_y] = _pcomp.astype(np.float32)
            _prot = ndimage.binary_closing(ndimage.rotate(_ppad, _deg_p, reshape=False, order=1) >= 0.48, structure=np.ones((11, 11), dtype=bool))
            _rl_p, _rn_p = ndimage.label(_prot)
            _rect_rot = np.zeros_like(_prot)
            for _rk in range(1, _rn_p + 1):
                _rmk = _rl_p == _rk
                if int(_rmk.sum()) < 160:
                    continue
                _ry_i, _rx_i = np.nonzero(_rmk)
                _r_span = max(1, int(_ry_i.max() - _ry_i.min() + 1))
                _c_span = max(1, int(_rx_i.max() - _rx_i.min() + 1))
                _rocc = np.where(_rmk.sum(axis=1) >= max(6, int(0.36 * _c_span)))[0]
                _cocc = np.where(_rmk.sum(axis=0) >= max(6, int(0.36 * _r_span)))[0]
                if len(_rocc) >= 8 and len(_cocc) >= 8:
                    _rect_rot[int(_rocc[0]) : int(_rocc[-1]) + 1, int(_cocc[0]) : int(_cocc[-1]) + 1] = True
            _pback = ndimage.rotate(_rect_rot.astype(np.float32), -_deg_p, reshape=False, order=1) >= 0.48
            _sub_pb = _pback[_poy : _poy + _ph_y, _pox : _pox + _pw_y]
            _civic_plaza[_r0_p:_r1_p, _c0_p:_c1_p] |= _sub_pb
            _pbr, _pbc = np.nonzero(_sub_pb)
            if len(_pbr) >= 40:
                _mrr_cp = MultiPoint(
                    [(E_MIN + (_c0_p + int(c) + 0.5) * GRID_RES, N_MAX - (_r0_p + int(r) + 0.5) * GRID_RES) for r, c in zip(_pbr[::2], _pbc[::2])]
                ).minimum_rotated_rectangle
                if _mrr_cp.geom_type == "Polygon" and _mrr_cp.area >= 20.0:
                    civic_plaza_polys.append(_mrr_cp)
    del _pgl
    _civic_plaza &= (~_pitch_setback) & (~_hedge_setback) & (~_road_setback)

    # Also ensure Schulhaus Brunnenmoos (u=0.3688, v=0.3865 -> E≈2683246..2683276, N≈1241595..1241625) & civic buildings have clean rectilinear aprons
    # 6b. Synthesize Straight Orthogonal Entry Walkways & Driveway Connectors from Buildings to Adjacent Streets!
    street_target_mask = (sdf05 <= np.maximum(0.15, sw_w)) | (sem == G_FOOTPATH) | (sem == G_PARKING) | _civic_plaza
    _, (st_ir, st_ic) = ndimage.distance_transform_edt(~street_target_mask, return_indices=True)

    connector_polys: list[Polygon] = []
    for bi_i in range(nb):
        u_p = bldg_polys[bi_i]
        if u_p is None or u_p.area < 28.0:
            continue
        b_info = buildings[bi_i]
        if b_info["height"] < 3.6 or b_info.get("objektart") in ("Lagertank", "Treibhaus", "Flugdach", "Offenes Gebaeude", "Mauer gross", "Hochkamin"):
            continue
        if lake_poly.buffer(1.0).intersects(u_p):
            continue
        mrr_b = u_p.minimum_rotated_rectangle
        if mrr_b.geom_type != "Polygon":
            continue
        coords_b = list(mrr_b.exterior.coords)
        if len(coords_b) < 5:
            continue
        # Check the 4 orthogonal facade midpoints of the building's minimum rotated rectangle;
        # connect the closest street-facing side (within 1.0..15.5m of street_target_mask, gentle slope)!
        best_conn: tuple[float, LineString, float] | None = None
        for k_e in range(4):
            ax, ay = coords_b[k_e]
            bx, by = coords_b[k_e + 1]
            elen = math.hypot(bx - ax, by - ay)
            if elen < 3.4:
                continue
            mx, my = 0.5 * (ax + bx), 0.5 * (ay + by)
            # Outward orthogonal unit normal
            nx_e, ny_e = (by - ay) / elen, -(bx - ax) / elen
            if Point(mx + 0.5 * nx_e, my + 0.5 * ny_e).within(mrr_b):
                nx_e, ny_e = -nx_e, -ny_e
            # Shoot orthogonal ray from facade midpoint (0.4m..15.5m) to hit street/sidewalk/footpath!
            hit_d = None
            for d_step in np.arange(0.5, 15.6, 0.5):
                pe_s = mx + float(d_step) * nx_e
                pn_s = my + float(d_step) * ny_e
                rc_s = int(round((N_MAX - pn_s) / GRID_RES))
                cc_s = int(round((pe_s - E_MIN) / GRID_RES))
                if not (0 <= rc_s < GRID_H and 0 <= cc_s < GRID_W):
                    break
                if lake_mask[rc_s, cc_s] or sem[rc_s, cc_s] in (G_RAILWAY, G_POOL, G_PITCH, G_STREAM, G_MOTORWAY):
                    break
                b_hit = int(exact_rmask_id[rc_s, cc_s])
                if b_hit > 0 and b_hit != (bi_i + 1):
                    break
                if float(_tnz[rc_s, cc_s]) < 0.86:
                    break
                if street_target_mask[rc_s, cc_s]:
                    hit_d = float(d_step)
                    break
            if hit_d is not None and hit_d >= 0.8:
                w_conn = 1.35 if (u_p.area >= 180.0 or elen >= 12.0) else 0.85
                seg = LineString([(mx - 0.35 * nx_e, my - 0.35 * ny_e), (mx + (hit_d + 0.45) * nx_e, my + (hit_d + 0.45) * ny_e)])
                score = hit_d - 0.08 * min(elen, 18.0)
                if best_conn is None or score < best_conn[0]:
                    best_conn = (score, seg, w_conn)
        # Fallback: if no pure orthogonal ray hit within 15.5m, check nearest street point within <= 11m if cleanly aligned
        if best_conn is None:
            ce_b, cn_b = float(u_p.centroid.x), float(u_p.centroid.y)
            rc_c = int(np.clip((N_MAX - cn_b) / GRID_RES, 0, GRID_H - 1))
            cc_c = int(np.clip((ce_b - E_MIN) / GRID_RES, 0, GRID_W - 1))
            tr_c, tc_c = int(st_ir[rc_c, cc_c]), int(st_ic[rc_c, cc_c])
            te_c = E_MIN + (tc_c + 0.5) * GRID_RES
            tn_c = N_MAX - (tr_c + 0.5) * GRID_RES
            pt_st = Point(te_c, tn_c)
            d_st = u_p.distance(pt_st)
            if 0.8 <= d_st <= 10.5 and float(_tnz[tr_c, tc_c]) >= 0.88:
                # Snap to orthogonal L-segment or straight short segment from boundary
                p_near = u_p.exterior.interpolate(u_p.exterior.project(pt_st))
                seg_f = LineString([(p_near.x, p_near.y), (te_c, tn_c)])
                mid_r = int(np.clip((N_MAX - 0.5 * (p_near.y + tn_c)) / GRID_RES, 0, GRID_H - 1))
                mid_c = int(np.clip((0.5 * (p_near.x + te_c) - E_MIN) / GRID_RES, 0, GRID_W - 1))
                if (
                    not lake_mask[mid_r, mid_c]
                    and float(_tnz[mid_r, mid_c]) >= 0.88
                    and int(exact_rmask_id[mid_r, mid_c]) in (0, bi_i + 1)
                    and sem[mid_r, mid_c] not in (G_RAILWAY, G_POOL, G_PITCH, G_STREAM)
                ):
                    best_conn = (d_st, seg_f, 0.85)
        if best_conn is not None:
            _, seg_c, hw_c = best_conn
            connector_polys.append(seg_c.buffer(hw_c, cap_style=2, join_style=2))
    del st_ir, st_ic, street_target_mask

    arch_pave_2d = rasterize(
        [(g, 1) for g in (apron_polys + connector_polys) if g is not None and not g.is_empty],
        out_shape=(GRID_H, GRID_W),
        transform=tfm05,
        dtype=np.uint8,
    ) > 0
    _ypm = (arch_pave_2d | _civic_plaza) & (~_pitch_setback) & (~lake_mask) & (
        ~np.isin(sem, [G_POOL, G_PITCH, G_STREAM, G_RAILWAY, G_FOREST, G_VINEYARD, G_MOTORWAY])
    )
    del arch_pave_2d
    _store_npy(derived_dir, "yard_pave_mask_05m", _ypm)

    # v19.2: Exact continuous vector SDF for rectilinear building aprons, orthogonal walkways & civic plazas!
    _yard_vec_u = unary_union([g for g in (apron_polys + connector_polys + civic_plaza_polys) if g is not None and not g.is_empty])
    del apron_polys, connector_polys, civic_plaza_polys
    _yard_excl = unary_union([g for g in ([lake_poly, rail_surf_union, mw_union] + valid_pool_polys) if g is not None and not g.is_empty])
    if not _yard_excl.is_empty and not _yard_vec_u.is_empty:
        _yard_vec_u = _yard_vec_u.difference(_yard_excl)
    del _yard_excl, rail_surf_union, mw_union
    _yp_sdf = _compute_exact_poly_sdf(_yard_vec_u, tfm05, max_dist_m=5.0, simplify_tol=0.05)
    # Exclude pitches, forests, vineyards, streams from yard_pave_sdf cleanly
    _yp_block = _pitch_setback | np.isin(sem, [G_PITCH, G_STREAM, G_FOREST, G_VINEYARD])
    _yp_sdf = np.where(_yp_block, np.maximum(_yp_sdf, 0.5), _yp_sdf)
    del _yard_vec_u, _yp_block
    _store_npy(derived_dir, "yard_pave_sdf_05m", np.clip(_yp_sdf, -5.0, 5.0).astype(np.float16))
    del _yp_sdf
    gc.collect()
    print(f"[structural] Synthesized rectilinear building aprons & street walkways ({time.time()-t0:.1f}s, RSS={_rss_mb():.1f} MB)", flush=True)

    # Park gravel walkways: preserve cemetery gravel paths; outside cemetery keep only narrow true gravel walks (never dry-grass meadow blobs!)
    raw_pg_cem = _cem_box & (sem == G_PARK_CEMETERY) & (~lake_mask) & (lum05 > 128.0) & ((o_g - o_b) < 9) & (chroma05 < 20)
    raw_pg_park = (~_cem_box) & (sem == G_PARK_CEMETERY) & (~lake_mask) & (~_pitch_setback) & (lum05 > 146.0) & (green_excess05 < 0.6) & (chroma05 < 14)
    del _cem_box, _pitch_setback, _hedge_setback, _road_setback, green_excess05
    _pg_pk_clean = ndimage.binary_closing(
        ndimage.binary_opening(raw_pg_park & (~_ypm) & (~ndimage.binary_dilation(_civic_plaza, iterations=4)), structure=np.ones((2, 2), dtype=bool)),
        structure=np.ones((3, 3), dtype=bool),
    )
    del raw_pg_park, _civic_plaza
    _pk_l, _pk_n = ndimage.label(_pg_pk_clean)
    if _pk_n > 0:
        _pk_sl = ndimage.find_objects(_pk_l)
        for _ki in range(1, _pk_n + 1):
            _ksub = _pk_l[_pk_sl[_ki - 1]] == _ki
            if int(_ksub.sum()) < 16 or float(ndimage.distance_transform_edt(_ksub).max()) > 3.8:
                _pg_pk_clean[_pk_sl[_ki - 1]][_ksub] = False
    del _pk_l
    clean_pg = _pg_pk_clean | ndimage.binary_closing(
        ndimage.binary_opening(raw_pg_cem, structure=np.ones((2, 2), dtype=bool)),
        structure=np.ones((3, 3), dtype=bool),
    )
    del raw_pg_cem, _pg_pk_clean
    _store_npy(derived_dir, "park_gravel_sdf_05m", ndimage.gaussian_filter(clean_pg.astype(np.float32), sigma=0.95).astype(np.float16))
    del clean_pg

    # 6c. Road-Bounded Residential Voronoi Parcel Structure (subtle ±4 natural garden plot tone variation + parcel boundary line!)
    bldg_dist_05m, (b_ir, b_ic) = ndimage.distance_transform_edt(~exact_rmask, return_indices=True)
    bldg_dist_m = bldg_dist_05m.astype(np.float32) * GRID_RES
    del bldg_dist_05m
    parcel_bldg_id = exact_rmask_id[b_ir, b_ic]
    del b_ir, b_ic
    in_res_parcel = (
        diorama_mask
        & (~lake_mask)
        & (~exact_rmask)
        & (bldg_dist_m <= 19.0)
        & (sdf05 > (sw_w + 0.30))
        & ((sem == G_TERRAIN) | (sem == G_PARK_CEMETERY))
    )
    del bldg_dist_m
    p_hash_b = ((parcel_bldg_id.astype(np.int64) * 2654435761) ^ 0x5A3C) & 0xFF
    # Values in {-4, -2, 0, +2, +4}; special value -9 marks subtle 1-cell mowed garden division border between neighboring residential plots!
    tone_lut = np.array([-4, -2, 0, 2, 4], dtype=np.int8)
    parcel_tone = np.zeros((GRID_H, GRID_W), dtype=np.int8)
    parcel_tone[in_res_parcel] = tone_lut[(p_hash_b[in_res_parcel] % 5).astype(np.int32)]
    p_seam = np.zeros((GRID_H, GRID_W), dtype=bool)
    p_seam[:, :-1] |= in_res_parcel[:, :-1] & in_res_parcel[:, 1:] & (parcel_bldg_id[:, :-1] != parcel_bldg_id[:, 1:])
    p_seam[:-1, :] |= in_res_parcel[:-1, :] & in_res_parcel[1:, :] & (parcel_bldg_id[:-1, :] != parcel_bldg_id[1:, :])
    p_seam &= (_tnz >= 0.91) & (~_ypm)
    parcel_tone[p_seam] = np.int8(-7)
    del parcel_bldg_id, in_res_parcel, p_hash_b, p_seam, _tnz
    _store_npy(derived_dir, "parcel_tone_05m", parcel_tone)
    del parcel_tone
    gc.collect()

    # -------------------------------------------------------------------------
    # 7. World-Space SDFs, Solar PV Mask & Rectilinearized Wooden Piers / Seebad U-Jetty (11_8.webp!)
    # -------------------------------------------------------------------------
    _store_npy(derived_dir, "crosswalk_sdf_05m", ndimage.gaussian_filter(np.asarray(_mm_raw("crosswalk_mask") > 0, dtype=np.float32), sigma=0.85).astype(np.float16))
    _pk_clean_u = parking_union.difference(bldg_block_union).difference(lake_poly) if not parking_union.is_empty else Polygon()
    _pk_sdf = _compute_exact_poly_sdf(_pk_clean_u, tfm05, max_dist_m=5.0, simplify_tol=0.05)
    _store_npy(derived_dir, "parking_sdf_05m", np.clip(_pk_sdf, -5.0, 5.0).astype(np.float16))
    del _pk_clean_u, _pk_sdf

    raw_pv05 = raw_rmask & (o_b > (o_r + 19)) & (o_b > (o_g + 8)) & (lum05 >= 38.0) & (lum05 <= 108.0)
    opened_pv = ndimage.binary_opening(raw_pv05, structure=np.ones((3, 3), dtype=bool))
    del raw_pv05
    lbl_pv, n_pv = ndimage.label(opened_pv)
    del opened_pv
    if n_pv > 0:
        pv_counts = np.bincount(lbl_pv.ravel())
        keep_pv = pv_counts >= 14
        keep_pv[0] = False
        _pvc = ndimage.binary_closing(keep_pv[lbl_pv], structure=np.ones((2, 2), dtype=bool))
    else:
        _pvc = np.zeros((GRID_H, GRID_W), dtype=bool)
    del lbl_pv
    _store_npy(derived_dir, "pv_clean_05m", _pvc)
    del _pvc

    # Regularized Wooden Piers & Seebad Kilchberg Rectilinear U-Jetty!
    near_shore = ndimage.binary_dilation(~lake_mask, iterations=190)
    open_water = ndimage.binary_erosion(lake_mask, iterations=1, border_value=0)
    is_stone_pier = (sem == G_PLATFORM_PIER) & lake_mask
    bathy_z = np.asarray(_mm_raw("bathy_z"))
    is_lidar_pier = (
        open_water
        & near_shore
        & (~raw_rmask)
        & (bathy_z <= (LAKE_SURFACE_Z - 0.50))
        & (_chm_arr >= 0.45)
        & (_chm_arr <= 1.38)
        & (lum05 > 112.0)
        & (chroma05 < 16)
        & ((o_r - o_b) <= 10)
        & ((o_g - o_r) < 6)
    )
    del bathy_z, near_shore, open_water, o_r, o_g, o_b, lum05, chroma05

    # Seebad box (E=2684270..2684360, N=1241455..1241568): replace noisy Swiss-cheese LiDAR cells with exact straight timber jetty arms!
    seebad_pier_arms = [
        # North bathing basin outer pier
        LineString([(2684272.0, 1241537.5), (2684318.5, 1241561.0)]).buffer(1.25, cap_style=2, join_style=2),
        # Center-north U-enclosure arm + lakeward L-head
        LineString([(2684283.5, 1241509.5), (2684330.0, 1241534.5), (2684336.8, 1241522.0)]).buffer(1.30, cap_style=2, join_style=2),
        # Center-south U-enclosure arm + lakeward L-head
        LineString([(2684306.5, 1241486.5), (2684344.2, 1241506.5), (2684341.0, 1241512.5)]).buffer(1.30, cap_style=2, join_style=2),
        # South Sprungturm diving jetty
        LineString([(2684308.5, 1241462.5), (2684330.8, 1241474.2)]).buffer(1.30, cap_style=2, join_style=2),
    ]
    seebad_pier_mask = (
        rasterize([(g, 1) for g in seebad_pier_arms], out_shape=(GRID_H, GRID_W), transform=tfm05, dtype=np.uint8) > 0
    ) & lake_mask & (~exact_rmask)

    sb_r0 = int(np.clip((N_MAX - 1241568.0) / GRID_RES, 0, GRID_H))
    sb_r1 = int(np.clip((N_MAX - 1241455.0) / GRID_RES, 0, GRID_H))
    sb_c0 = int(np.clip((2684270.0 - E_MIN) / GRID_RES, 0, GRID_W))
    sb_c1 = int(np.clip((2684360.0 - E_MIN) / GRID_RES, 0, GRID_W))
    other_lidar = is_lidar_pier & (~is_stone_pier)
    other_lidar[sb_r0:sb_r1, sb_c0:sb_c1] = False

    # Regularize all remaining private wooden piers into straight rotated rectangular decks
    reg_other_polys: list[Polygon] = []
    lbl_p, n_p = ndimage.label(other_lidar)
    del is_lidar_pier, other_lidar
    if n_p > 0:
        cnt_p = np.bincount(lbl_p.ravel())
        sl_p = ndimage.find_objects(lbl_p)
        for kp in range(1, n_p + 1):
            if not (24 <= int(cnt_p[kp]) <= 1200):
                continue
            psl = sl_p[kp - 1]
            sub_pm = lbl_p[psl] == kp
            rr_p, cc_p = np.nonzero(sub_pm)
            pts_p = [(E_MIN + (psl[1].start + int(c) + 0.5) * GRID_RES, N_MAX - (psl[0].start + int(r) + 0.5) * GRID_RES) for r, c in zip(rr_p, cc_p)]
            hull_p = unary_union([Point(x, y).buffer(0.45, cap_style=3, join_style=2) for x, y in pts_p])
            mrr_pier = hull_p.minimum_rotated_rectangle
            if mrr_pier.geom_type == "Polygon" and (hull_p.area / max(1e-3, mrr_pier.area)) >= 0.56:
                reg_other_polys.append(mrr_pier)
            else:
                reg_other_polys.append(hull_p.buffer(0.45, join_style=2).buffer(-0.45, join_style=2).simplify(0.35, preserve_topology=True))
    del lbl_p

    clean_other_pier = (
        rasterize([(g, 1) for g in reg_other_polys if not g.is_empty], out_shape=(GRID_H, GRID_W), transform=tfm05, dtype=np.uint8) > 0
        if reg_other_polys
        else np.zeros((GRID_H, GRID_W), dtype=bool)
    )
    _pom = (is_stone_pier | seebad_pier_mask | (clean_other_pier & lake_mask & (~exact_rmask))) & (~_bend_gang_box)
    del is_stone_pier, seebad_pier_mask, clean_other_pier, _bend_gang_box
    _store_npy(derived_dir, "pier_only_mask_05m", _pom)
    _psdf = ndimage.gaussian_filter(_pom.astype(np.float32), sigma=0.60).astype(np.float16)
    _store_npy(derived_dir, "pier_sdf_05m", _psdf)

    pier_h = np.full((GRID_H, GRID_W), 0.86, dtype=np.float32)
    lbl_ph, n_ph = ndimage.label(_pom)
    if n_ph > 0:
        for k_ph in range(1, n_ph + 1):
            mk_ph = lbl_ph == k_ph
            chm_vals = _chm_arr[mk_ph]
            valid_chm = chm_vals[(chm_vals >= 0.45) & (chm_vals <= 1.35)]
            med_h = float(np.clip(np.median(valid_chm), 0.78, 1.05)) if len(valid_chm) > 0 else 0.86
            pier_h[mk_ph] = med_h
    del lbl_ph, _chm_arr
    pier_h_dil = ndimage.maximum_filter(np.where(_pom, pier_h, 0.0), size=3)
    fringe_ph = (~_pom) & (_psdf >= 0.30) & (pier_h_dil > 0.1)
    pier_h[fringe_ph] = pier_h_dil[fringe_ph]
    del _psdf, pier_h_dil, fringe_ph
    _store_npy(derived_dir, "pier_deck_h_05m", pier_h.astype(np.float16))
    del pier_h

    # -------------------------------------------------------------------------
    # 8. Hedges (strictly subtracting bldg_roof_mask, roads, sidewalks, courtyards & vineyards!) + Foam + Junction Flags
    # -------------------------------------------------------------------------
    _brm_dil = ndimage.binary_dilation(raw_rmask, iterations=2)
    _paved_clear = (
        np.isin(sem, [G_FOOTPATH, G_STREET_MINOR, G_STREET_MAIN, G_MOTORWAY, G_PARKING, G_PLATFORM_PIER, G_RAILWAY, G_POOL, G_PITCH])
        | (sdf05 <= (sw_w + 0.45))
        | lake_mask
        | _pom
        | _brm_dil
    )
    del raw_rmask, _brm_dil, sdf05, sw_w
    _paved_buf = ndimage.binary_dilation(_paved_clear, iterations=1)
    del _paved_clear
    _path_buf = ndimage.binary_dilation(np.isin(sem, [G_FOOTPATH, G_PLATFORM_PIER]) | _pom, iterations=2)
    _pier_buf = ndimage.binary_dilation((sem == G_PLATFORM_PIER) | _pom, iterations=3)
    _hm = _hedge_raw & (~_paved_buf) & (~_path_buf) & (~_pier_buf) & (~_ypm)
    del _hedge_raw, _paved_buf, _path_buf, _pier_buf

    _e05_v = E_MIN + (np.arange(GRID_W, dtype=np.float32) + 0.5) * GRID_RES
    _n05_v = N_MAX - (np.arange(GRID_H, dtype=np.float32) + 0.5) * GRID_RES
    _vin_05 = sem == G_VINEYARD
    _vin_05 |= (sem == G_PARK_CEMETERY) & np.outer((_n05_v >= 1241951.0) & (_n05_v <= 1242118.0), (_e05_v >= 2683417.0) & (_e05_v <= 2683508.0))
    _vin_05 |= (sem == G_PARK_CEMETERY) & np.outer((_n05_v >= 1240562.0) & (_n05_v <= 1240746.0), (_e05_v >= 2683753.0) & (_e05_v <= 2683954.0))
    _vin_05 |= (sem == G_TERRAIN) & np.outer((_n05_v >= 1242232.0) & (_n05_v <= 1242290.0), (_e05_v >= 2683630.0) & (_e05_v <= 2683662.0))
    _hm &= ~_vin_05
    del _vin_05, _e05_v, _n05_v
    _lbl_h, _n_h = ndimage.label(_hm)
    if _n_h > 0:
        _cnt_h = np.bincount(_lbl_h.ravel())
        _keep_h = _cnt_h >= 6
        _keep_h[0] = False
        _hm = _keep_h[_lbl_h]
    del _lbl_h
    _store_npy(derived_dir, "hedge_mask", _hm)
    _store_npy(derived_dir, "hedge_edt_05m", (ndimage.distance_transform_edt(_hm).astype(np.float32) * GRID_RES).astype(np.float16))
    del _hm

    foam_base = (~lake_mask) | _pom
    _fr1 = lake_mask & (~_pom) & ndimage.binary_dilation(foam_base, iterations=1)
    _fr2 = lake_mask & (~_pom) & (~_fr1) & ndimage.binary_dilation(foam_base, iterations=3)
    del foam_base, _pom
    _store_npy(derived_dir, "foam_ring1_05m", _fr1)
    _store_npy(derived_dir, "foam_ring2_05m", _fr2)
    del _fr1, _fr2

    # Driveway crossover mask (bit 2 = entry walk/driveway crosses sidewalk)
    _is_main_05 = sem == G_STREET_MAIN
    _is_min_05 = sem == G_STREET_MINOR
    _t_junc = ndimage.binary_dilation(_is_min_05, iterations=3) & ndimage.binary_dilation(_is_main_05, iterations=2)
    _drv_apr = ndimage.binary_dilation(_ypm, iterations=2) & (_is_main_05 | _is_min_05)
    _rj = np.zeros((GRID_H, GRID_W), dtype=np.uint8)
    _rj[_t_junc] |= np.uint8(1)
    _rj[_drv_apr] |= np.uint8(2)
    del _ypm, _is_main_05, _is_min_05, _t_junc, _drv_apr
    _store_npy(derived_dir, "road_junction_05m", _rj)
    del _rj

    # Remove stale precomputed_entities.json so streetlamps & parked cars resnap to pruned roads/DEM cleanly
    ent_p = derived_dir / "precomputed_entities.json"
    if ent_p.exists():
        ent_p.unlink()

    marker_p.write_text("v19.2\n")
    gc.collect()
    print(f"[structural] ALL v19.2 exact sub-pixel SDF town grids built in {time.time()-t0:.1f}s! PeakRSS={_rss_mb():.1f} MB", flush=True)


if __name__ == "__main__":
    build_structural_town_cache(force=True)
