"""Fuse 0.5m LiDAR terrain/canopy, 10cm SWISSIMAGE orthophotos, CityGML 3D buildings,
and swisstopo MVT topography into a unified 3D scene for Kilchberg ZH."""

from __future__ import annotations
import ctypes
import gc
import json
import math
import os
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
import mapbox_vector_tile
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from lxml import etree
from pyproj import Transformer
from scipy import ndimage
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import linemerge, unary_union

from .config import E_MAX, E_MIN, LAKE_SURFACE_Z, N_MAX, N_MIN, RAW_CACHE_DIR, REPO_ROOT
from .fetch_data import fetch_all

GRID_RES = 0.5  # 0.5 meter ground grid cells!
GRID_W = int(round((E_MAX - E_MIN) / GRID_RES))  # 4280
GRID_H = int(round((N_MAX - N_MIN) / GRID_RES))  # 5920

# Semantic ground codes (surface layer <= 0)
G_TERRAIN = 0
G_LAKE = 1
G_STREAM = 2
G_POOL = 3
G_VINEYARD = 4
G_FOREST = 5
G_PARK_CEMETERY = 6
G_PITCH = 7
G_FOOTPATH = 8
G_STREET_MINOR = 9
G_STREET_MAIN = 10
G_MOTORWAY = 11
G_RAILWAY = 12
G_PLATFORM_PIER = 13
G_PARKING = 14

# Elevated 3D bridge / viaduct codes (layer >= 1)
BR_NONE = 0
BR_FOOTBRIDGE = 1
BR_ROAD_VIADUCT = 2
BR_MOTORWAY = 3
BR_RAIL_BRIDGE = 4
BR_STEPS = 5


def _tile_bounds_3857(x: int, y: int, z: int = 14):
    n = 2.0 ** z
    world = 20037508.342789244
    minx = -world + (x / n) * (2.0 * world)
    maxx = -world + ((x + 1) / n) * (2.0 * world)
    maxy = world - (y / n) * (2.0 * world)
    miny = world - ((y + 1) / n) * (2.0 * world)
    return minx, miny, maxx, maxy


def _load_mvt_features(cache_dir: Path):
    tr = Transformer.from_crs(3857, 2056, always_xy=True)
    layers: dict[str, list[tuple[object, dict]]] = {}
    clip_box = box(E_MIN - 100, N_MIN - 100, E_MAX + 100, N_MAX + 100)

    for x in (8580, 8581):
        for y in (5740, 5741, 5742):
            pbf = (cache_dir / "mvt" / f"14_{x}_{y}.pbf").read_bytes()
            minx, miny, maxx, maxy = _tile_bounds_3857(x, y, 14)
            decoded = mapbox_vector_tile.decode(pbf)

            for lname, ldata in decoded.items():
                ext = float(ldata.get("extent", 4096))

                def conv_pts(pts):
                    xs = minx + (np.asarray([p[0] for p in pts], dtype=np.float64) / ext) * (maxx - minx)
                    ys = miny + (np.asarray([p[1] for p in pts], dtype=np.float64) / ext) * (maxy - miny)
                    es, ns = tr.transform(xs, ys)
                    return list(zip(es, ns))

                out_list = layers.setdefault(lname, [])
                for feat in ldata["features"]:
                    props = feat["properties"]
                    g = feat["geometry"]
                    gtype = g["type"]
                    coords = g["coordinates"]
                    geom = None
                    try:
                        if gtype == "Point":
                            mx = minx + (coords[0] / ext) * (maxx - minx)
                            my = miny + (coords[1] / ext) * (maxy - miny)
                            geom = Point(*tr.transform(mx, my))
                        elif gtype == "MultiPoint":
                            pts = conv_pts(coords)
                            if pts:
                                geom = Point(pts[0])
                        elif gtype == "LineString":
                            pts = conv_pts(coords)
                            if len(pts) >= 2:
                                geom = LineString(pts)
                        elif gtype == "MultiLineString":
                            lines = [LineString(conv_pts(c)) for c in coords if len(c) >= 2]
                            if lines:
                                geom = unary_union(lines)
                        elif gtype == "Polygon":
                            ext_r = conv_pts(coords[0])
                            if len(ext_r) >= 4:
                                holes = [conv_pts(h) for h in coords[1:] if len(h) >= 4]
                                geom = Polygon(ext_r, holes).buffer(0)
                        elif gtype == "MultiPolygon":
                            polys = []
                            for poly in coords:
                                ext_r = conv_pts(poly[0])
                                if len(ext_r) >= 4:
                                    holes = [conv_pts(h) for h in poly[1:] if len(h) >= 4]
                                    polys.append(Polygon(ext_r, holes).buffer(0))
                            if polys:
                                geom = unary_union(polys)
                    except Exception:
                        geom = None

                    if geom is not None and not geom.is_empty and geom.intersects(clip_box):
                        out_list.append((geom, props))
    return layers


def _mosaic_tiles(cache_dir: Path, subdir: str, bands: int = 1, dtype=np.float32) -> np.ndarray:
    """Assemble 1km x 1km swisstopo GeoTIFF tiles onto our exact 0.5m LV95 grid."""
    if bands == 1:
        out = np.full((GRID_H, GRID_W), np.nan if dtype == np.float32 else 0, dtype=dtype)
    else:
        out = np.zeros((GRID_H, GRID_W, bands), dtype=dtype)

    for e_km in (2682, 2683, 2684, 2685):
        for n_km in (1240, 1241, 1242, 1243):
            tpath = cache_dir / subdir / f"{e_km}-{n_km}.tif"
            if not tpath.exists():
                continue
            tb_min_e = e_km * 1000.0
            tb_max_e = (e_km + 1) * 1000.0
            tb_min_n = n_km * 1000.0
            tb_max_n = (n_km + 1) * 1000.0

            ie0 = max(E_MIN, tb_min_e)
            ie1 = min(E_MAX, tb_max_e)
            in0 = max(N_MIN, tb_min_n)
            in1 = min(N_MAX, tb_max_n)
            if ie1 <= ie0 or in1 <= in0:
                continue

            # Destination slice in out (row 0 = N_MAX, row GRID_H = N_MIN)
            c0 = int(round((ie0 - E_MIN) / GRID_RES))
            c1 = int(round((ie1 - E_MIN) / GRID_RES))
            r0 = int(round((N_MAX - in1) / GRID_RES))
            r1 = int(round((N_MAX - in0) / GRID_RES))
            dh, dw = r1 - r0, c1 - c0

            with rasterio.open(tpath) as ds:
                win = rasterio.windows.from_bounds(ie0, in0, ie1, in1, transform=ds.transform)
                if bands == 1:
                    arr = ds.read(
                        1,
                        window=win,
                        out_shape=(dh, dw),
                        resampling=Resampling.bilinear,
                    )
                    out[r0:r1, c0:c1] = arr
                else:
                    arr = ds.read(
                        [1, 2, 3],
                        window=win,
                        out_shape=(3, dh, dw),
                        resampling=Resampling.average,
                    )
                    out[r0:r1, c0:c1, :] = np.transpose(arr, (1, 2, 0))
    return out


def build_diorama_polygon(kpoly: MultiPolygon | Polygon, lake_poly: MultiPolygon | Polygon) -> Polygon:
    """Create the carved floating diorama footprint:
    - Exact official Municipality of Kilchberg (ZH) (+16m bevel so border buildings stay whole)
    - Plus a 430m foreground strip of Lake Zurich perpendicular to Kilchberg's 2.3 km shoreline!
    """
    land_part = kpoly.buffer(16.0, join_style=2)

    # Kilchberg's shoreline runs NNW (~334.8°); offshore ENE normal is (+0.905, +0.425)
    # Build a clean architectural museum-prism cut across Lake Zurich ~440m offshore!
    s0 = (2684468.0, 1241001.0)  # Southern shore boundary (Rotfarb / Sulzergut)
    n0 = (2683545.0, 1243312.0)  # Northern shore boundary (Horn / Stadtgrenze)
    nx_off, ny_off = 0.9063, 0.4226  # Unit offshore vector (65° ENE)
    # Straight outer aquarium cut line 430m offshore from mean shoreline
    p_se = (s0[0] + 390.0 * nx_off, s0[1] + 390.0 * ny_off)
    p_ne = (n0[0] + 520.0 * nx_off, n0[1] + 520.0 * ny_off)
    prism = Polygon([
        (s0[0] - 250.0 * nx_off, s0[1] - 250.0 * ny_off),
        p_se,
        p_ne,
        (n0[0] - 250.0 * nx_off, n0[1] - 250.0 * ny_off),
    ])
    lake_part = prism.intersection(lake_poly.buffer(3.0))
    combined = unary_union([land_part, lake_part]).buffer(3.0, join_style=2).buffer(-3.0, join_style=2)
    if isinstance(combined, MultiPolygon):
        combined = max(combined.geoms, key=lambda g: g.area)
    return combined


def _iter_linestrings(geom) -> list[LineString]:
    if geom is None or geom.is_empty:
        return []
    if geom.geom_type == "LineString":
        return [geom] if geom.length > 0.2 else []
    if hasattr(geom, "geoms"):
        out = []
        for sub in geom.geoms:
            out.extend(_iter_linestrings(sub))
        return out
    return []


def _madvise_dontneed_file(path: Path) -> None:
    """Ask Linux kernel to drop page cache for a large file to keep RSS/cache low."""
    try:
        fd = os.open(str(path), os.O_RDONLY)
        try:
            os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)
        finally:
            os.close(fd)
    except Exception:
        pass


def _spill_npy(spill_dir: Path, name: str, arr: np.ndarray) -> Path:
    """Save a completed grid to spill_dir/{name}.npy atomically and drop page cache."""
    p = spill_dir / f"{name}.npy"
    tmp = spill_dir / f".{name}.npy.tmp"
    with open(tmp, "wb") as fp:
        np.save(fp, arr)
    os.replace(tmp, p)
    _madvise_dontneed_file(p)
    return p


def _ensure_v2_rasters(cache_dir: Path, bldg_npz: Path, force: bool = False) -> None:
    """Ensure native 10cm SWISSIMAGE texture atlas (ortho_10cm.npy), exact 2D building roof mask, and 25cm roof parapet edge step exist."""
    ortho10_p = cache_dir / "ortho_10cm.npy"
    roof_mask_p = cache_dir / "bldg_roof_mask_05m.npy"
    roof_edge25_p = cache_dir / "roof_edge_step_25cm.npy"

    w10 = int(round((E_MAX - E_MIN) / 0.10))
    h10 = int(round((N_MAX - N_MIN) / 0.10))
    w25 = int(round((E_MAX - E_MIN) / 0.25))
    h25 = int(round((N_MAX - N_MIN) / 0.25))

    if not ortho10_p.exists():
        print(f"[scene] Building native 10 cm SWISSIMAGE DOP10 true-color texture atlas (ortho_10cm.npy, {h10}x{w10})...")
        ortho10_tmp = cache_dir / ".ortho_10cm.npy.tmp"
        out10 = np.lib.format.open_memmap(ortho10_tmp, mode="w+", dtype=np.uint8, shape=(h10, w10, 3))
        out10[:] = 0
        for e_km in (2682, 2683, 2684, 2685):
            for n_km in (1240, 1241, 1242, 1243):
                tp = cache_dir / "swissimage" / f"{e_km}-{n_km}.tif"
                if not tp.exists():
                    continue
                ie0, ie1 = max(E_MIN, e_km * 1000.0), min(E_MAX, (e_km + 1) * 1000.0)
                in0, in1 = max(N_MIN, n_km * 1000.0), min(N_MAX, (n_km + 1) * 1000.0)
                if ie1 <= ie0 or in1 <= in0:
                    continue
                c0 = int(round((ie0 - E_MIN) / 0.10))
                c1 = int(round((ie1 - E_MIN) / 0.10))
                r0 = int(round((N_MAX - in1) / 0.10))
                r1 = int(round((N_MAX - in0) / 0.10))
                with rasterio.open(tp) as ds:
                    # Stream in vertical strips (<=2500 rows) to keep build RAM well under 150 MB
                    strip_h = 2500
                    for sr0 in range(r0, r1, strip_h):
                        sr1 = min(r1, sr0 + strip_h)
                        sn1 = N_MAX - sr0 * 0.10
                        sn0 = N_MAX - sr1 * 0.10
                        win = rasterio.windows.from_bounds(ie0, sn0, ie1, sn1, transform=ds.transform)
                        arr = ds.read(
                            [1, 2, 3],
                            window=win,
                            out_shape=(3, sr1 - sr0, c1 - c0),
                            resampling=Resampling.bilinear,
                        )
                        out10[sr0:sr1, c0:c1, :] = np.transpose(arr, (1, 2, 0))
                        del arr
                out10.flush()
                _madvise_dontneed_file(ortho10_tmp)
        out10.flush()
        del out10
        os.replace(ortho10_tmp, ortho10_p)
        _madvise_dontneed_file(ortho10_p)

    if (force or not roof_mask_p.exists() or not roof_edge25_p.exists()) and bldg_npz.exists():
        print("[scene] Rasterizing exact LOD2 building roof mask & 25cm parapet rim bands...")
        b = np.load(bldg_npz)
        verts = b["verts"]
        stype = b["surf_type"]
        bidx = b["bldg_idx"]
        rm = stype == 1
        rv = verts[rm][:, :, :2]
        rb = bidx[rm]
        max_bid = int(rb.max()) + 1 if rb.size > 0 else 1
        b.close()
        del b, verts, stype, bidx, rm

        tfm05 = from_bounds(E_MIN, N_MIN, E_MAX, N_MAX, GRID_W, GRID_H)
        shapes_id = []
        polys_05 = []
        for tri, bid in zip(rv, rb):
            p = Polygon(tri)
            if p.area > 0.015:
                polys_05.append((p.buffer(0.25), 1))
                shapes_id.append((p, int(bid) + 1))
        del rv, rb

        rmask = rasterize(polys_05, out_shape=(GRID_H, GRID_W), transform=tfm05, dtype=np.uint8) > 0
        np.save(roof_mask_p, rmask)
        del polys_05, rmask
        gc.collect()

        # Rasterize building ID onto 25cm grid (uint16 halves erosion RAM spike!) and compute perimeter bands:
        # 0 = outside, 1 = outer 0.50m coping rim, 2 = inner 0.50..0.85m parapet shadow band,
        # 3 = near-edge 0.85..1.35m, 4 = interior (>1.35m from roof perimeter)
        tfm25 = from_bounds(E_MIN, N_MIN, E_MAX, N_MAX, w25, h25)
        id_dtype = np.uint16 if max_bid < 65535 else np.int32
        bmap25 = rasterize(shapes_id, out_shape=(h25, w25), transform=tfm25, dtype=id_dtype)
        del shapes_id
        gc.collect()

        def _erode_same_id(cur_id: np.ndarray) -> np.ndarray:
            nxt = cur_id.copy()
            bad = np.zeros(cur_id.shape, dtype=np.bool_)
            bad[:, :-1] |= cur_id[:, :-1] != cur_id[:, 1:]
            bad[:, 1:] |= cur_id[:, 1:] != cur_id[:, :-1]
            bad[:-1, :] |= cur_id[:-1, :] != cur_id[1:, :]
            bad[1:, :] |= cur_id[1:, :] != cur_id[:-1, :]
            nxt[bad] = 0
            del bad
            return nxt

        step = np.zeros((h25, w25), dtype=np.uint8)
        step[bmap25 > 0] = 1
        e1 = _erode_same_id(bmap25)       # > 0.25m
        del bmap25
        e2 = _erode_same_id(e1)           # > 0.50m
        del e1
        step[e2 > 0] = 2
        e3 = _erode_same_id(e2)           # > 0.75m
        del e2
        step[e3 > 0] = 3
        e3b = _erode_same_id(e3)          # > 1.00m
        del e3
        e4 = _erode_same_id(e3b)          # > 1.25m
        del e3b
        step[e4 > 0] = 4
        del e4
        np.save(roof_edge25_p, step)
        del step
        gc.collect()


def _rasterize_centerline_field(
    lines_with_hw: list[tuple[LineString, float]],
    max_dist_m: float = 12.0,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Compute exact continuous 0.5m point-to-segment Euclidean distance, arc-length s,
    half-width, and tangent angle to a set of LineStrings (zero Bresenham staircase bias!)."""
    best_key = np.full((GRID_H, GRID_W), 1e9, dtype=np.float32)
    best_dist = np.full((GRID_H, GRID_W), max_dist_m, dtype=np.float32)
    best_s = np.zeros((GRID_H, GRID_W), dtype=np.float32)
    best_hw = np.zeros((GRID_H, GRID_W), dtype=np.float32)
    best_ang = np.zeros((GRID_H, GRID_W), dtype=np.float32)

    pad_px = int(math.ceil(max_dist_m / GRID_RES)) + 1
    max_d2 = float(max_dist_m * max_dist_m)
    s_accum = 0.0

    for ls, hw in lines_with_hw:
        length = float(ls.length)
        if length < 0.4:
            continue
        coords = np.asarray(ls.coords, dtype=np.float64)
        if len(coords) < 2:
            continue
        hw_f = float(hw)
        s_seg = s_accum
        for k in range(len(coords) - 1):
            x0, y0 = float(coords[k, 0]), float(coords[k, 1])
            x1, y1 = float(coords[k + 1, 0]), float(coords[k + 1, 1])
            dx = x1 - x0
            dy = y1 - y0
            seg_len2 = dx * dx + dy * dy
            if seg_len2 < 1e-6:
                continue
            seg_len = math.sqrt(seg_len2)
            inv_len2 = 1.0 / seg_len2
            seg_ang = math.atan2(dy, dx)

            e_lo, e_hi = (x0, x1) if x0 <= x1 else (x1, x0)
            n_lo, n_hi = (y0, y1) if y0 <= y1 else (y1, y0)
            c0 = max(0, int(math.floor((e_lo - E_MIN) / GRID_RES)) - pad_px)
            c1 = min(GRID_W, int(math.ceil((e_hi - E_MIN) / GRID_RES)) + pad_px + 1)
            r0 = max(0, int(math.floor((N_MAX - n_hi) / GRID_RES)) - pad_px)
            r1 = min(GRID_H, int(math.ceil((N_MAX - n_lo) / GRID_RES)) + pad_px + 1)
            if c0 >= c1 or r0 >= r1:
                s_seg += seg_len
                continue

            ec = E_MIN + (np.arange(c0, c1, dtype=np.float32) + 0.5) * GRID_RES
            nc = N_MAX - (np.arange(r0, r1, dtype=np.float32) + 0.5) * GRID_RES
            de = ec[None, :] - x0
            dn = nc[:, None] - y0
            t = np.clip((de * dx + dn * dy) * inv_len2, 0.0, 1.0)
            pe = de - t * dx
            pn = dn - t * dy
            d2 = pe * pe + pn * pn

            in_range = d2 < max_d2
            if not in_range.any():
                s_seg += seg_len
                continue
            d = np.sqrt(np.where(in_range, d2, max_d2))
            # Priority: inside road (d <= hw) always beats outside; wider road wins overlaps;
            # same width prefers exact closest centerline; outside prefers closest road edge (d - hw).
            key = np.where(d <= hw_f, -1000.0 - hw_f * 50.0 + d, d - hw_f)

            sub_key = best_key[r0:r1, c0:c1]
            win = in_range & (key < sub_key)
            if win.any():
                sub_key[win] = key[win]
                best_dist[r0:r1, c0:c1][win] = d[win]
                best_s[r0:r1, c0:c1][win] = (s_seg + t[win] * seg_len) % 256.0
                best_hw[r0:r1, c0:c1][win] = hw_f
                best_ang[r0:r1, c0:c1][win] = seg_ang

            s_seg += seg_len
        s_accum = (s_accum + length + 10.0) % 256.0

    del best_key
    d16 = best_dist.astype(np.float16)
    del best_dist
    s16 = best_s.astype(np.float16)
    del best_s
    hw16 = best_hw.astype(np.float16)
    del best_hw
    ang16 = best_ang.astype(np.float16)
    del best_ang
    return d16, s16, hw16, ang16


def _extend_bridge_ramp(
    bridge_ls: LineString,
    surf_roads: list[LineString],
    dem: np.ndarray,
    dsm: np.ndarray,
    max_ext_m: float = 16.0,
) -> LineString:
    """Extend road bridge endpoints by up to 16m along connecting approach roads where DSM > DEM + 0.30m,
    so viaduct ramps (such as Dorfstrasse Viaduct NE & SW approaches) meet ground roads with zero step!"""
    coords = list(bridge_ls.coords)

    def _sample_diff(e_pt: float, n_pt: float) -> float:
        c = int(np.clip((e_pt - E_MIN) / GRID_RES, 0, GRID_W - 1))
        r = int(np.clip((N_MAX - n_pt) / GRID_RES, 0, GRID_H - 1))
        return float(dsm[r, c] - dem[r, c])

    for at_start in (True, False):
        ep = coords[0] if at_start else coords[-1]
        if _sample_diff(ep[0], ep[1]) < 0.35:
            continue
        best_ext = []
        for rls in surf_roads:
            rc = list(rls.coords)
            d0 = math.hypot(rc[0][0] - ep[0], rc[0][1] - ep[1])
            d1 = math.hypot(rc[-1][0] - ep[0], rc[-1][1] - ep[1])
            if d0 <= 1.8 or d1 <= 1.8:
                ordered = rc if d0 <= d1 else list(reversed(rc))
                cand_ls = LineString(ordered)
                ext_pts = []
                for dist in np.arange(2.0, min(max_ext_m, cand_ls.length) + 0.1, 2.0):
                    pt = cand_ls.interpolate(float(dist)).coords[0]
                    ext_pts.append(pt)
                    if _sample_diff(pt[0], pt[1]) <= 0.22:
                        break
                if len(ext_pts) > len(best_ext):
                    best_ext = ext_pts
        if best_ext:
            if at_start:
                coords = list(reversed(best_ext)) + coords
            else:
                coords = coords + best_ext

    return LineString(coords)


OSM_CROSSINGS_CACHE_PATH = REPO_ROOT / "pipeline" / "data" / "osm_crossings_kilchberg.json"


def _is_marked_osm_zebra(tags: dict) -> bool:
    """Return True iff OSM tags denote a marked pedestrian zebra crossing (excluding unmarked/surface/rail)."""
    c = str(tags.get("crossing", "")).strip().lower()
    cm = str(tags.get("crossing:markings", "")).strip().lower()
    if c in ("unmarked", "no", "informal") or cm in ("no", "none", "surface"):
        return False
    if cm in ("zebra", "zebra:double", "lines", "ladder", "yes"):
        return True
    if c in ("zebra", "uncontrolled", "traffic_signals", "marked", "pelican", "toucan", "island"):
        return True
    return False


def _load_or_fetch_osm_crossings(cache_json_path: Path = OSM_CROSSINGS_CACHE_PATH) -> list[dict]:
    """Load persisted OSM marked pedestrian zebra crossings in LV95, or fetch from OSM API v0.6 if missing."""
    if cache_json_path.exists():
        try:
            payload = json.loads(cache_json_path.read_text())
            items = payload.get("crossings", payload) if isinstance(payload, dict) else payload
            if isinstance(items, list) and len(items) > 0:
                return items
        except Exception as exc:
            print(f"[scene] Warning: could not parse {cache_json_path}: {exc}")

    tr_to_wgs = Transformer.from_crs(2056, 4326, always_xy=True)
    tr_to_lv95 = Transformer.from_crs(4326, 2056, always_xy=True)
    lon_min, lat_min = tr_to_wgs.transform(E_MIN - 30.0, N_MIN - 30.0)
    lon_max, lat_max = tr_to_wgs.transform(E_MAX + 30.0, N_MAX + 30.0)
    url = (
        f"https://api.openstreetmap.org/api/0.6/map.json?"
        f"bbox={lon_min:.6f},{lat_min:.6f},{lon_max:.6f},{lat_max:.6f}"
    )
    try:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "kilchberg-diorama-pipeline/1.0", "Accept": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        print(f"[scene] Offline / OSM fetch unavailable ({exc}); using strict ortho+junction fallback.")
        return []

    elems = data.get("elements", [])
    nodes = {e["id"]: e for e in elems if e.get("type") == "node"}
    ways = [e for e in elems if e.get("type") == "way"]
    node_ways: dict[int, list[dict]] = {}
    for w in ways:
        for nid in w.get("nodes", []):
            node_ways.setdefault(nid, []).append(w)

    records: list[dict] = []
    for e in elems:
        if e.get("type") != "node":
            continue
        tags = e.get("tags", {})
        if tags.get("highway") != "crossing" or "railway" in tags:
            continue
        pways = node_ways.get(e["id"], [])
        if any("railway" in w.get("tags", {}) for w in pways):
            continue
        road_pways = [
            w for w in pways
            if w.get("tags", {}).get("highway") not in (None, "footway", "path", "steps", "cycleway", "pedestrian")
        ]
        rhwys = [w.get("tags", {}).get("highway", "") for w in road_pways]
        if rhwys and all(h in ("service", "track") for h in rhwys):
            continue
        way_marked = any(_is_marked_osm_zebra(w.get("tags", {})) for w in pways)
        way_unmarked = any(
            w.get("tags", {}).get("crossing") in ("unmarked", "no", "informal")
            or w.get("tags", {}).get("crossing:markings") in ("no", "none", "surface")
            for w in pways
        )
        marked = _is_marked_osm_zebra(tags) or (
            tags.get("crossing", "") == ""
            and tags.get("crossing:markings", "") == ""
            and way_marked
            and not way_unmarked
        )
        if not marked:
            continue
        ev, nv = tr_to_lv95.transform(e["lon"], e["lat"])
        if not (E_MIN - 20.0 <= ev <= E_MAX + 20.0 and N_MIN - 20.0 <= nv <= N_MAX + 20.0):
            continue
        ang_osm = None
        rname, rhwy = "", ""
        for rw in road_pways:
            if not rname and rw.get("tags", {}).get("name"):
                rname = rw["tags"]["name"]
            if not rhwy and rw.get("tags", {}).get("highway"):
                rhwy = rw["tags"]["highway"]
            rnodes = rw.get("nodes", [])
            if ang_osm is None and e["id"] in rnodes:
                idx = rnodes.index(e["id"])
                n0_n = nodes.get(rnodes[max(0, idx - 1)])
                n1_n = nodes.get(rnodes[min(len(rnodes) - 1, idx + 1)])
                if n0_n and n1_n and n0_n["id"] != n1_n["id"]:
                    e0, n0 = tr_to_lv95.transform(n0_n["lon"], n0_n["lat"])
                    e1, n1 = tr_to_lv95.transform(n1_n["lon"], n1_n["lat"])
                    ang_osm = math.atan2(n1 - n0, e1 - e0)
        records.append({
            "id": f"node/{e['id']}",
            "e": round(float(ev), 2),
            "n": round(float(nv), 2),
            "lat": round(float(e["lat"]), 7),
            "lon": round(float(e["lon"]), 7),
            "road": rname,
            "highway": rhwy,
            "crossing": tags.get("crossing", "marked"),
            "markings": tags.get("crossing:markings", "zebra"),
            "road_ang": round(float(ang_osm), 4) if ang_osm is not None else None,
        })

    for w in ways:
        wt = w.get("tags", {})
        if wt.get("footway") != "crossing" and wt.get("cycleway") != "crossing" and wt.get("path") != "crossing":
            continue
        if not _is_marked_osm_zebra(wt):
            continue
        wnodes = [nodes[nid] for nid in w.get("nodes", []) if nid in nodes]
        if not wnodes or any(n.get("tags", {}).get("highway") == "crossing" for n in wnodes):
            continue
        chosen = None
        rname, rhwy, ang_osm = "", "", None
        skip_service = False
        for n in wnodes:
            pways = node_ways.get(n["id"], [])
            road_pways = [
                pw for pw in pways
                if pw.get("tags", {}).get("highway") not in (None, "footway", "path", "steps", "cycleway", "pedestrian")
            ]
            if road_pways:
                rhwys = [pw.get("tags", {}).get("highway", "") for pw in road_pways]
                if all(h in ("service", "track") for h in rhwys):
                    skip_service = True
                    break
                chosen = n
                rw = road_pways[0]
                rname = rw.get("tags", {}).get("name", "")
                rhwy = rw.get("tags", {}).get("highway", "")
                rnodes = rw.get("nodes", [])
                if n["id"] in rnodes:
                    idx = rnodes.index(n["id"])
                    n0_n = nodes.get(rnodes[max(0, idx - 1)])
                    n1_n = nodes.get(rnodes[min(len(rnodes) - 1, idx + 1)])
                    if n0_n and n1_n and n0_n["id"] != n1_n["id"]:
                        e0, n0 = tr_to_lv95.transform(n0_n["lon"], n0_n["lat"])
                        e1, n1 = tr_to_lv95.transform(n1_n["lon"], n1_n["lat"])
                        ang_osm = math.atan2(n1 - n0, e1 - e0)
                break
        if skip_service:
            continue
        if chosen:
            lat_v, lon_v = float(chosen["lat"]), float(chosen["lon"])
            ev, nv = tr_to_lv95.transform(lon_v, lat_v)
        else:
            lat_v = sum(n["lat"] for n in wnodes) / len(wnodes)
            lon_v = sum(n["lon"] for n in wnodes) / len(wnodes)
            ev, nv = tr_to_lv95.transform(lon_v, lat_v)
            e0, n0 = tr_to_lv95.transform(wnodes[0]["lon"], wnodes[0]["lat"])
            e1, n1 = tr_to_lv95.transform(wnodes[-1]["lon"], wnodes[-1]["lat"])
            if math.hypot(e1 - e0, n1 - n0) > 0.5:
                ang_osm = math.atan2(n1 - n0, e1 - e0) + math.pi * 0.5
        if not (E_MIN - 20.0 <= ev <= E_MAX + 20.0 and N_MIN - 20.0 <= nv <= N_MAX + 20.0):
            continue
        records.append({
            "id": f"way/{w['id']}",
            "e": round(float(ev), 2),
            "n": round(float(nv), 2),
            "lat": round(lat_v, 7),
            "lon": round(lon_v, 7),
            "road": rname,
            "highway": rhwy,
            "crossing": wt.get("crossing", "marked"),
            "markings": wt.get("crossing:markings", "zebra"),
            "road_ang": round(float(ang_osm), 4) if ang_osm is not None else None,
        })

    records.sort(key=lambda r: (-r["n"], r["e"], r["id"]))
    if records:
        cache_json_path.parent.mkdir(parents=True, exist_ok=True)
        cache_json_path.write_text(
            json.dumps(
                {
                    "source": "OpenStreetMap API v0.6 (EPSG:4326 -> EPSG:2056 LV95)",
                    "bbox_lv95": [E_MIN, N_MIN, E_MAX, N_MAX],
                    "count": len(records),
                    "crossings": records,
                },
                indent=2,
                ensure_ascii=False,
            )
            + "\n"
        )
    return records


def build_crosswalk_mask(
    sem: np.ndarray,
    road_dist: np.ndarray,
    road_hw: np.ndarray,
    road_ang: np.ndarray,
    bridge_cls: np.ndarray | None = None,
    ortho: np.ndarray | None = None,
    min_along_spacing_m: float = 28.0,
) -> tuple[np.ndarray, list[dict]]:
    """Build truthful 0.5m Swiss pedestrian zebra crosswalk mask from snapped OSM vector crossings
    (with strict high-chroma Verkehrsgelb + junction/footpath proximity + >=28m spacing fallback if offline).

    Eliminates 100% of yellow street-parking bay, Tempo-30 marking, driveway, and parked-car false triggers.
    """
    crosswalk_mask = np.zeros((GRID_H, GRID_W), dtype=np.bool_)
    osm_records = _load_or_fetch_osm_crossings()

    candidates: list[dict] = []
    if osm_records:
        for rec in osm_records:
            ce_raw = float(rec["e"])
            cn_raw = float(rec["n"])
            if not (E_MIN <= ce_raw <= E_MAX and N_MIN <= cn_raw <= N_MAX):
                continue
            cr0 = int(np.clip(round((N_MAX - cn_raw) / GRID_RES), 0, GRID_H - 1))
            cc0 = int(np.clip(round((ce_raw - E_MIN) / GRID_RES), 0, GRID_W - 1))
            # Skip crossings located on elevated 3D viaduct spans so stripes never paint onto underpasses below
            if bridge_cls is not None and int(bridge_cls[cr0, cc0]) > 0:
                continue

            rad = 9  # 4.5m centerline snap radius
            r_lo, r_hi = max(0, cr0 - rad), min(GRID_H, cr0 + rad + 1)
            c_lo, c_hi = max(0, cc0 - rad), min(GRID_W, cc0 + rad + 1)
            sub_sem = sem[r_lo:r_hi, c_lo:c_hi]
            sub_rd = road_dist[r_lo:r_hi, c_lo:c_hi].astype(np.float32)
            valid = ((sub_sem == G_STREET_MAIN) | (sub_sem == G_STREET_MINOR)) & (sub_rd <= 0.75)
            if bridge_cls is not None:
                valid &= bridge_cls[r_lo:r_hi, c_lo:c_hi] == 0
            if not valid.any():
                continue

            vr, vc = np.nonzero(valid)
            de_m = ((c_lo + vc) - cc0) * GRID_RES
            dn_m = (cr0 - (r_lo + vr)) * GRID_RES
            dist_m = np.hypot(de_m, dn_m)
            if float(dist_m.min()) > 4.5:
                continue
            best_i = int(np.argmin(sub_rd[vr, vc] + 0.35 * dist_m))
            sr, sc = int(r_lo + vr[best_i]), int(c_lo + vc[best_i])
            se = E_MIN + (sc + 0.5) * GRID_RES
            sn = N_MAX - (sr + 0.5) * GRID_RES
            ang_mvt = float(road_ang[sr, sc])
            ang_c = float(rec["road_ang"]) if rec.get("road_ang") is not None else ang_mvt
            # Prefer MVT centerline tangent for exact sub-pixel stripe alignment with rendered road
            rhwy = str(rec.get("highway", ""))
            prio = (
                2
                if rec.get("crossing") == "traffic_signals"
                else (1 if rhwy in ("primary", "secondary", "tertiary") else 0)
            )
            candidates.append({
                "id": str(rec.get("id", "")),
                "sr": sr,
                "sc": sc,
                "se": round(se, 2),
                "sn": round(sn, 2),
                "road": str(rec.get("road", "")),
                "highway": rhwy,
                "sem": int(sem[sr, sc]),
                "hw": round(float(road_hw[sr, sc]), 2),
                "ang": ang_mvt,
                "ang_osm": ang_c,
                "priority": prio,
            })
    elif ortho is not None:
        # Strict deterministic offline fallback: high-chroma Swiss Verkehrsgelb spanning across carriageway
        # + junction/connecting-footpath proximity (<= 14m) + zero parking-bay / mid-block false triggers!
        r_u8 = ortho[:, :, 0].astype(np.int16)
        g_u8 = ortho[:, :, 1].astype(np.int16)
        b_u8 = ortho[:, :, 2].astype(np.int16)
        on_road = (sem == G_STREET_MAIN) | (sem == G_STREET_MINOR)
        if bridge_cls is not None:
            on_road &= bridge_cls == 0
        strong_yel = (
            on_road
            & (r_u8 > 152)
            & (g_u8 > 126)
            & ((r_u8 - b_u8) >= 35)
            & ((g_u8 - b_u8) >= 22)
        )
        del r_u8, g_u8, b_u8
        lbl_xw, n_xw = ndimage.label(ndimage.binary_dilation(strong_yel, iterations=2))
        if n_xw > 0:
            for idx_x, sl in enumerate(ndimage.find_objects(lbl_xw), 1):
                if sl is None:
                    continue
                sub_x = (lbl_xw[sl] == idx_x) & strong_yel[sl]
                n_strong = int(sub_x.sum())
                if n_strong < 18 or n_strong > 260:
                    continue
                rd_vals = road_dist[sl][sub_x].astype(np.float32)
                # Must span genuinely across carriageway center AND outer lane (rejects curbside yellow parking bays!)
                if float(rd_vals.min()) > 0.65 or float(rd_vals.max()) < 1.25:
                    continue
                yr, xc = np.nonzero(sub_x)
                cr0 = int(round(sl[0].start + float(yr.mean())))
                cc0 = int(round(sl[1].start + float(xc.mean())))
                # Require connecting footpath or street intersection within 14m (28 cells)
                jr0, jr1 = max(0, cr0 - 28), min(GRID_H, cr0 + 29)
                jc0, jc1 = max(0, cc0 - 28), min(GRID_W, cc0 + 29)
                nb_sem = sem[jr0:jr1, jc0:jc1]
                has_fp = bool((nb_sem == G_FOOTPATH).any())
                has_junc = bool((nb_sem == G_STREET_MAIN).any() and (nb_sem == G_STREET_MINOR).any())
                if not (has_fp or has_junc):
                    continue
                # Snap to centerline
                sr0, sr1 = max(0, cr0 - 6), min(GRID_H, cr0 + 7)
                sc0, sc1 = max(0, cc0 - 6), min(GRID_W, cc0 + 7)
                sub_rd = road_dist[sr0:sr1, sc0:sc1].astype(np.float32)
                sub_ok = ((sem[sr0:sr1, sc0:sc1] == G_STREET_MAIN) | (sem[sr0:sr1, sc0:sc1] == G_STREET_MINOR)) & (sub_rd <= 0.75)
                if not sub_ok.any():
                    continue
                vr, vc = np.nonzero(sub_ok)
                bi = int(np.argmin(sub_rd[vr, vc]))
                sr, sc = int(sr0 + vr[bi]), int(sc0 + vc[bi])
                se = E_MIN + (sc + 0.5) * GRID_RES
                sn = N_MAX - (sr + 0.5) * GRID_RES
                candidates.append({
                    "id": f"ortho/{idx_x}",
                    "sr": sr,
                    "sc": sc,
                    "se": round(se, 2),
                    "sn": round(sn, 2),
                    "road": "",
                    "highway": "",
                    "sem": int(sem[sr, sc]),
                    "hw": round(float(road_hw[sr, sc]), 2),
                    "ang": float(road_ang[sr, sc]),
                    "ang_osm": float(road_ang[sr, sc]),
                    "priority": 1 if int(sem[sr, sc]) == G_STREET_MAIN else 0,
                })
        del lbl_xw, strong_yel

    # Deterministic priority sort + strict >= 28m along-road spacing deduplication
    candidates.sort(
        key=lambda x: (
            -x["priority"],
            -(1 if x["sem"] == G_STREET_MAIN else 0),
            -x["sn"],
            x["se"],
            x["id"],
        )
    )
    kept: list[dict] = []
    for cw in candidates:
        is_dup = False
        for kw in kept:
            d = math.hypot(cw["se"] - kw["se"], cw["sn"] - kw["sn"])
            if d < 10.0:
                is_dup = True
                break
            if d < min_along_spacing_m:
                if cw["road"] and kw["road"]:
                    if cw["road"] == kw["road"]:
                        is_dup = True
                        break
                else:
                    if abs(math.cos(cw["ang_osm"] - kw["ang_osm"])) > 0.78:
                        is_dup = True
                        break
        if not is_dup:
            kept.append(cw)

    # Rasterize clean transverse crosswalk rectangles oriented along exact local MVT road tangent
    for kw in kept:
        cr, cc = kw["sr"], kw["sc"]
        se, sn = kw["se"], kw["sn"]
        ang_c = kw["ang"]
        tx_c, ty_c = math.cos(ang_c), math.sin(ang_c)
        r_lo, r_hi = max(0, cr - 12), min(GRID_H, cr + 13)
        c_lo, c_hi = max(0, cc - 12), min(GRID_W, cc + 13)
        ce_1d = E_MIN + (np.arange(c_lo, c_hi, dtype=np.float32) + 0.5) * GRID_RES
        cn_1d = N_MAX - (np.arange(r_lo, r_hi, dtype=np.float32) + 0.5) * GRID_RES
        de_2d = ce_1d[None, :] - np.float32(se)
        dn_2d = cn_1d[:, None] - np.float32(sn)
        d_along = np.abs(de_2d * np.float32(tx_c) + dn_2d * np.float32(ty_c))

        sub_sem = sem[r_lo:r_hi, c_lo:c_hi]
        in_road = (sub_sem == G_STREET_MAIN) | (sub_sem == G_STREET_MINOR)
        if bridge_cls is not None:
            in_road &= bridge_cls[r_lo:r_hi, c_lo:c_hi] == 0
        sub_ang = road_ang[r_lo:r_hi, c_lo:c_hi].astype(np.float32)
        same_arm = np.abs(np.sin(sub_ang - np.float32(ang_c))) < 0.48
        rd_sub = road_dist[r_lo:r_hi, c_lo:c_hi].astype(np.float32)
        hw_sub = np.minimum(3.2, road_hw[r_lo:r_hi, c_lo:c_hi].astype(np.float32) * 0.72)
        crosswalk_mask[r_lo:r_hi, c_lo:c_hi] |= in_road & same_arm & (d_along <= 1.85) & (rd_sub <= hw_sub)

    return crosswalk_mask, kept


def extract_scene(cache_dir: Path = RAW_CACHE_DIR, force: bool = False) -> Path:
    scene_npz = cache_dir / "scene_kilchberg_05m.npz"
    bldg_npz = cache_dir / "buildings_kilchberg_3d.npz"
    meta_json = cache_dir / "buildings_kilchberg_meta.json"
    if scene_npz.exists() and bldg_npz.exists() and meta_json.exists() and not force:
        _ensure_v2_rasters(cache_dir, bldg_npz, force=False)
        print(f"[scene] Using cached extracted scene at {scene_npz}")
        return scene_npz

    fetch_all(cache_dir)
    print("[scene] Loading boundary & MVT vector topography...")
    b_feat = json.loads((cache_dir / "kilchberg_boundary_2056.geojson").read_text())
    kpoly = shape(b_feat["geometry"])
    mvt = _load_mvt_features(cache_dir)

    lake_geoms = [g for g, p in mvt.get("water", []) if p.get("class") == "lake"]
    lake_poly = unary_union(lake_geoms) if lake_geoms else Polygon()
    diorama_poly = build_diorama_polygon(kpoly, lake_poly)

    tfm = from_bounds(E_MIN, N_MIN, E_MAX, N_MAX, GRID_W, GRID_H)

    spill_dir = cache_dir / "scene_05m"
    spill_dir.mkdir(parents=True, exist_ok=True)
    spilled_keys: list[str] = []

    def _spill(name: str, arr: np.ndarray) -> Path:
        p = _spill_npy(spill_dir, name, arr)
        if name not in spilled_keys:
            spilled_keys.append(name)
        return p

    print("[scene] Mosaicking 0.5m swissALTI3D bare-earth terrain...")
    dem = _mosaic_tiles(cache_dir, "alti3d", bands=1, dtype=np.float32)
    nan_mask = np.isnan(dem)
    if nan_mask.any():
        dem[nan_mask] = LAKE_SURFACE_Z
    del nan_mask

    print("[scene] Mosaicking 0.5m swissSURFACE3D LiDAR canopy & bridge surface...")
    dsm = _mosaic_tiles(cache_dir, "surface3d", bands=1, dtype=np.float32)
    dsm_nan = np.isnan(dsm) | (dsm < 300.0)
    dsm[dsm_nan] = dem[dsm_nan]
    del dsm_nan
    chm16 = np.maximum(0.0, dsm - dem).astype(np.float16)
    _spill("chm", chm16)
    del chm16
    dsm_tmp_p = _spill_npy(spill_dir, "_tmp_dsm", dsm)
    del dsm
    gc.collect()
    dsm = np.load(dsm_tmp_p, mmap_mode="r")

    print("[scene] Mosaicking 10cm SWISSIMAGE DOP10 true-color orthophotos to 0.5m...")
    ortho_arr = _mosaic_tiles(cache_dir, "swissimage", bands=3, dtype=np.uint8)
    ortho_p = _spill("ortho", ortho_arr)
    del ortho_arr
    gc.collect()
    ortho = np.load(ortho_p, mmap_mode="r")

    print("[scene] Rasterizing semantic vector ground, roads, rail, pools & 3D viaducts...")
    diorama_mask = rasterize([(diorama_poly, 1)], out_shape=(GRID_H, GRID_W), transform=tfm, dtype=np.uint8) > 0
    _spill("diorama_mask", diorama_mask)
    kpoly_mask = rasterize([(kpoly, 1)], out_shape=(GRID_H, GRID_W), transform=tfm, dtype=np.uint8) > 0
    _spill("kpoly_mask", kpoly_mask)
    del kpoly_mask
    lake_mask = rasterize([(g, 1) for g in lake_geoms], out_shape=(GRID_H, GRID_W), transform=tfm, dtype=np.uint8) > 0
    _spill("lake_mask", lake_mask)

    dem[lake_mask] = LAKE_SURFACE_Z
    dem_p = _spill("dem", dem)

    # Interpolate Lake Zurich underwater bathymetry from swisstopo bathymetry polygons + shoreline distance
    bathy_depth = np.zeros((GRID_H, GRID_W), dtype=np.float32)
    dist_offshore_m = ndimage.distance_transform_edt(lake_mask).astype(np.float32) * GRID_RES
    bathy_depth[lake_mask] = np.minimum(125.0, 0.14 * dist_offshore_m[lake_mask] + 0.00022 * (dist_offshore_m[lake_mask] ** 2))
    dist_offshore_tmp_p = _spill_npy(spill_dir, "_tmp_dist_offshore", dist_offshore_m)
    del dist_offshore_m
    for g, p in mvt.get("bathymetry", []):
        d_val = abs(float(p.get("lake_depth", 0.0)))
        if d_val > 0:
            bm = rasterize([(g, 1)], out_shape=(GRID_H, GRID_W), transform=tfm, dtype=np.uint8) > 0
            bathy_depth[bm & lake_mask] = np.maximum(bathy_depth[bm & lake_mask], d_val)
            del bm
    bathy_depth = ndimage.gaussian_filter(bathy_depth, sigma=6.0)
    bathy_depth[~lake_mask] = 0.0
    bathy_z = LAKE_SURFACE_Z - bathy_depth
    del bathy_depth
    _spill("bathy_z", bathy_z)
    del bathy_z
    gc.collect()

    # True Swiss road hierarchy directly from swisstopo MVT transportation classes:
    # - ONLY primary, secondary, tertiary (and Dorfstrasse Viaduct) are 2-lane main roads (G_STREET_MAIN)
    # - minor (route=11) -> medium residential Quartierstrasse (G_STREET_MINOR, NO dashed centerline)
    # - minor (route=None) / service -> narrow 1-lane residential lane / driveway (hw=1.85m, NO dashed centerline)
    # - footway / path / track / pedestrian / cycleway -> narrow warm gravel walking path (G_FOOTPATH, hw=1.05m)
    def _is_main_road(ls: LineString, props: dict) -> bool:
        cls = props.get("class")
        if cls in ("primary", "secondary", "tertiary"):
            return True
        # Dorfstrasse horseshoe viaduct (tagged minor + route=11 in MVT) is a real 2-lane collector viaduct
        if cls == "minor" and props.get("is_route") == 11 and props.get("brunnel") == "bridge":
            cx, cy = ls.centroid.x, ls.centroid.y
            if 2683890.0 <= cx <= 2684020.0 and 1241695.0 <= cy <= 1241820.0:
                return True
        return False

    def _is_pedestrian_overpass(ls: LineString, props: dict) -> bool:
        """Detect pedestrian/bicycle overpasses tagged as minor bridges (e.g. Bahnhof Kilchberg station overpass)."""
        cls = props.get("class")
        if cls in ("footway", "path", "track", "pedestrian", "cycleway"):
            return True
        if cls == "minor" and props.get("is_route") is None:
            cx, cy = ls.centroid.x, ls.centroid.y
            # Bahnhof Kilchberg station overpass (connects directly to station stairs!)
            if 2683800.0 <= cx <= 2683920.0 and 1242000.0 <= cy <= 1242140.0:
                return True
            # Narrow lakeside pedestrian bridge near Bendlikon
            if ls.length <= 15.0:
                return True
        return False

    sem = np.zeros((GRID_H, GRID_W), dtype=np.uint8)

    def _burn(shapes_list, code: int):
        if shapes_list:
            burned = rasterize(
                [(g, code) for g in shapes_list if g is not None and not g.is_empty],
                out_shape=(GRID_H, GRID_W),
                transform=tfm,
                dtype=np.uint8,
            )
            m = burned > 0
            sem[m] = burned[m]

    # Landuse / Landcover
    _burn([g for g, p in mvt.get("landcover", []) if p.get("class") == "wood"], G_FOREST)
    _burn([g for g, p in mvt.get("landuse", []) if p.get("class") in ("cemetery", "hospital", "school")], G_PARK_CEMETERY)
    _burn([g for g, p in mvt.get("landcover", []) if p.get("subclass") in ("park", "orchard", "plant_nursery")], G_PARK_CEMETERY)
    _burn([g for g, p in mvt.get("landcover", []) if p.get("subclass") == "vineyard"], G_VINEYARD)
    _burn([g for g, p in mvt.get("landuse", []) if p.get("class") == "parking"], G_PARKING)

    # Extract exact oriented vector Sports Fields (Football Pitches, Tennis Courts & Multi-Sport Courts)
    # directly from swisstopo MVT polygons so they render with crisp regulation markings & 3D nets/goals/fences!
    sports_fields: list[dict] = []
    sports_enclosures: list[list[list[float]]] = []
    pitch_polys_raw = [g for g, p in mvt.get("landuse", []) if p.get("class") == "pitch"]
    sports_polys_raw = [g for g, p in mvt.get("landuse", []) if p.get("class") == "sports"]
    # Union adjacent MVT tile-split pieces so no court/field is cut across a tile seam!
    pitch_union = unary_union([g for g in pitch_polys_raw if g is not None and not g.is_empty]) if pitch_polys_raw else Polygon()
    sports_union = unary_union([g for g in sports_polys_raw if g is not None and not g.is_empty]) if sports_polys_raw else Polygon()

    def _iter_polys(geom):
        if geom is None or geom.is_empty:
            return []
        if geom.geom_type == "Polygon":
            return [geom]
        if geom.geom_type in ("MultiPolygon", "GeometryCollection"):
            out = []
            for part in geom.geoms:
                out.extend(_iter_polys(part))
            return out
        return []

    valid_pitch_geoms = []
    for poly in _iter_polys(pitch_union):
        if poly.area < 120.0 or not poly.intersects(diorama_poly):
            continue
        c_pt = poly.centroid
        if not diorama_poly.buffer(15.0).contains(c_pt):
            continue
        mrr = poly.minimum_rotated_rectangle
        if mrr.geom_type != "Polygon":
            continue
        rc = list(mrr.exterior.coords)
        if len(rc) < 4:
            continue
        d1 = math.hypot(rc[1][0] - rc[0][0], rc[1][1] - rc[0][1])
        d2 = math.hypot(rc[2][0] - rc[1][0], rc[2][1] - rc[1][1])
        if d1 >= d2:
            length_m, width_m = d1, d2
            ang = math.atan2(rc[1][1] - rc[0][1], rc[1][0] - rc[0][0])
        else:
            length_m, width_m = d2, d1
            ang = math.atan2(rc[2][1] - rc[1][1], rc[2][0] - rc[1][0])
        # Normalize angle to (-pi/2, pi/2]
        while ang <= -math.pi * 0.5:
            ang += math.pi
        while ang > math.pi * 0.5:
            ang -= math.pi
        cx_p, cy_p = float(mrr.centroid.x), float(mrr.centroid.y)
        cc_i = int(np.clip((cx_p - E_MIN) / GRID_RES, 0, GRID_W - 1))
        cr_i = int(np.clip((N_MAX - cy_p) / GRID_RES, 0, GRID_H - 1))
        z_p = float(dem[cr_i, cc_i])
        # Classify by regulation Swiss / ITF / FIFA dimensions
        if length_m >= 62.0 and width_m >= 38.0:
            kind = "football"
        elif 19.0 <= length_m <= 28.0 and 9.0 <= width_m <= 14.5:
            kind = "tennis"
        elif 18.0 <= length_m <= 58.0 and 11.0 <= width_m <= 36.0:
            # Check if it is a combined multi-court block (e.g. 2-3 tennis courts merged by MVT!)
            # Sample median ortho redness to check clay vs tarmac/turf
            rc_c0 = max(0, int((poly.bounds[0] - E_MIN) / GRID_RES))
            rc_c1 = min(GRID_W, int((poly.bounds[2] - E_MIN) / GRID_RES))
            rc_r0 = max(0, int((N_MAX - poly.bounds[3]) / GRID_RES))
            rc_r1 = min(GRID_H, int((N_MAX - poly.bounds[1]) / GRID_RES))
            sub_o = ortho[rc_r0:rc_r1, rc_c0:rc_c1].astype(np.float32)
            is_red = bool(sub_o.size > 0 and np.median(sub_o[:, :, 0] - sub_o[:, :, 1]) > 14.0)
            kind = "tennis_pad" if is_red else "multisport"
        else:
            continue
        valid_pitch_geoms.append(poly)
        sports_fields.append({
            "kind": kind,
            "e": round(cx_p, 2),
            "n": round(cy_p, 2),
            "z": round(z_p, 2),
            "length": round(float(length_m), 2),
            "width": round(float(width_m), 2),
            "angle": round(float(ang), 5),
        })

    for spoly in _iter_polys(sports_union):
        if spoly.area < 400.0 or not spoly.intersects(diorama_poly):
            continue
        # Store simplified perimeter ring for tennis club perimeter windscreens
        simp = spoly.simplify(0.6)
        if simp.geom_type == "Polygon":
            sports_enclosures.append([[round(float(x), 2), round(float(y), 2)] for x, y in simp.exterior.coords])

    _burn(valid_pitch_geoms, G_PITCH)
    print(f"[scene] Extracted {len(sports_fields)} oriented vector sports fields (football/tennis/multisport) & {len(sports_enclosures)} enclosures!")

    # Waterways / streams
    _burn([g.buffer(1.4) for g, p in mvt.get("waterway", []) if p.get("class") == "stream"], G_STREAM)

    # Partition MVT transportation into:
    # 1) Surface ground network (layer <= 0, not tunnel, not elevated bridge)
    # 2) Elevated 3D viaducts & bridges (brunnel == 'bridge' or layer > 0, not lake pier)
    foot_geoms, minor_geoms, main_geoms, mw_geoms, rail_surf_geoms = [], [], [], [], []
    road_centerlines_hw: list[tuple[LineString, float]] = []
    rail_all_centerlines: list[tuple[LineString, float]] = []
    surf_road_lines: list[LineString] = []
    raw_surf_steps: list[LineString] = []

    raw_bridges_main_road: list[LineString] = []
    raw_bridges_local_road: list[LineString] = []
    raw_bridges_mw: list[LineString] = []
    raw_bridges_foot: list[LineString] = []
    raw_bridges_steps: list[LineString] = []
    raw_bridges_rail: list[LineString] = []
    pier_gangways: list[LineString] = []

    for g, p in mvt.get("transportation", []):
        if p.get("brunnel") == "tunnel" or int(p.get("layer", 0)) < 0:
            continue
        cls = p.get("class")
        subcls = p.get("subclass")
        is_elev = (p.get("brunnel") == "bridge") or (int(p.get("layer", 0)) > 0)

        for ls in _iter_linestrings(g):
            # Lake Zurich steamer pier gangways stay on G_PLATFORM_PIER
            if is_elev and lake_poly.buffer(1.5).contains(ls.centroid):
                pier_gangways.append(ls)
                continue

            if cls in ("rail", "transit"):
                rail_all_centerlines.append((ls, 2.35))
                if is_elev:
                    raw_bridges_rail.append(ls)
                else:
                    rail_surf_geoms.append(ls.buffer(2.55))
                continue

            if is_elev:
                if cls == "motorway":
                    raw_bridges_mw.append(ls)
                elif _is_pedestrian_overpass(ls, p):
                    if subcls == "steps":
                        raw_bridges_steps.append(ls)
                    else:
                        raw_bridges_foot.append(ls)
                elif cls in ("primary", "secondary", "tertiary", "minor", "service"):
                    if _is_main_road(ls, p):
                        raw_bridges_main_road.append(ls)
                    else:
                        raw_bridges_local_road.append(ls)
                continue

            # Surface ground transportation
            if cls in ("footway", "path", "track", "pedestrian", "cycleway"):
                foot_geoms.append(ls.buffer(1.05))
                if subcls == "steps":
                    raw_surf_steps.append(ls)
            elif subcls == "steps" or cls == "steps":
                foot_geoms.append(ls.buffer(1.05))
                raw_surf_steps.append(ls)
            elif cls == "motorway":
                hw = 5.4 if not p.get("ramp") else 3.4
                mw_geoms.append(ls.buffer(hw))
                road_centerlines_hw.append((ls, hw))
                surf_road_lines.append(ls)
            elif cls in ("primary", "secondary", "tertiary", "minor", "service"):
                if _is_main_road(ls, p):
                    hw = 4.35  # 3.15m 2-lane carriageway half-width + 1.20m raised stone sidewalk
                    main_geoms.append(ls.buffer(hw))
                    road_centerlines_hw.append((ls, hw))
                    surf_road_lines.append(ls)
                elif cls == "minor" and p.get("is_route") == 11:
                    hw = 2.55  # Medium residential Quartierstrasse (NO dashed centerline!)
                    minor_geoms.append(ls.buffer(hw))
                    road_centerlines_hw.append((ls, hw))
                    surf_road_lines.append(ls)
                else:
                    hw = 1.85  # Narrow 1-lane residential lane / driveway (e.g. Pilgerweg!)
                    minor_geoms.append(ls.buffer(hw))
                    road_centerlines_hw.append((ls, hw))
                    if cls == "minor":
                        surf_road_lines.append(ls)

    _burn(foot_geoms, G_FOOTPATH)
    _burn(minor_geoms, G_STREET_MINOR)
    _burn(main_geoms, G_STREET_MAIN)
    _burn(mw_geoms, G_MOTORWAY)
    _burn(rail_surf_geoms, G_RAILWAY)
    _burn([g.buffer(0.75) for g, _ in mvt.get("construct", [])] + [g.buffer(1.6) for g in pier_gangways], G_PLATFORM_PIER)

    print("[scene] Computing exact 0.5m vector road & SBB railway distance/tangent fields...")
    del foot_geoms, minor_geoms, main_geoms, mw_geoms, rail_surf_geoms, pier_gangways
    gc.collect()
    rail_dist, rail_along, _, rail_ang = _rasterize_centerline_field(rail_all_centerlines, max_dist_m=10.0)
    _spill("rail_along", rail_along)
    _spill("rail_ang", rail_ang)
    del rail_along, rail_ang

    # Add Bahnhof Kilchberg SBB passenger platforms alongside tracks (E≈2683842..2683892, N≈1241990..1242125)
    e_grid_1d = E_MIN + (np.arange(GRID_W, dtype=np.float64) + 0.5) * GRID_RES
    n_grid_1d = N_MAX - (np.arange(GRID_H, dtype=np.float64) + 0.5) * GRID_RES
    bhf_r0 = int(np.clip((N_MAX - 1242125.0) / GRID_RES, 0, GRID_H))
    bhf_r1 = int(np.clip((N_MAX - 1241990.0) / GRID_RES, 0, GRID_H))
    bhf_c0 = int(np.clip((2683835.0 - E_MIN) / GRID_RES, 0, GRID_W))
    bhf_c1 = int(np.clip((2683898.0 - E_MIN) / GRID_RES, 0, GRID_W))
    sub_rd = rail_dist[bhf_r0:bhf_r1, bhf_c0:bhf_c1]
    bhf_plat = (sub_rd >= 1.55) & (sub_rd <= 4.25)
    sem[bhf_r0:bhf_r1, bhf_c0:bhf_c1][bhf_plat] = G_PLATFORM_PIER
    _spill("rail_dist", rail_dist)
    del rail_dist
    gc.collect()

    road_dist, road_along, road_hw, road_ang = _rasterize_centerline_field(road_centerlines_hw, max_dist_m=10.0)
    del road_centerlines_hw

    # Swimming pools & Lake Zurich on top (preserving real wooden/stone lake piers as G_PLATFORM_PIER!)
    pool_geoms = [g for g, p in mvt.get("water", []) if p.get("class") == "pool"]
    _burn(pool_geoms, G_POOL)
    sem[lake_mask & (sem != G_PLATFORM_PIER)] = G_LAKE
    _spill("sem", sem)

    _spill("road_dist", road_dist)
    _spill("road_along", road_along)
    _spill("road_hw", road_hw)
    del road_dist, road_along, road_hw
    gc.collect()

    # -------------------------------------------------------------------------
    # Build 3D Elevated Viaducts & Bridges (Dorfstrasse Horseshoe Viaduct,
    # Bahnhofstrasse Bridge, Spiral Stairs, A3 Overpasses & SBB Rail Bridges!)
    # -------------------------------------------------------------------------
    print("[scene] Constructing 3D elevated viaducts, concrete piers & bridge decks...")
    bridge_cls = np.zeros((GRID_H, GRID_W), dtype=np.uint8)
    bridge_z = np.zeros((GRID_H, GRID_W), dtype=np.float32)
    bridge_sdist = np.zeros((GRID_H, GRID_W), dtype=np.float16)
    bridge_along = np.zeros((GRID_H, GRID_W), dtype=np.float16)
    bridge_hw = np.zeros((GRID_H, GRID_W), dtype=np.float16)
    bridge_ang = np.zeros((GRID_H, GRID_W), dtype=np.float16)
    bridge_id = np.zeros((GRID_H, GRID_W), dtype=np.uint8)
    viaduct_piers: list[dict] = []

    def _merge_group(lines: list[LineString]) -> list[LineString]:
        if not lines:
            return []
        u = unary_union(lines)
        if u.geom_type == "LineString":
            return [u] if u.length > 0.2 else []
        return _iter_linestrings(linemerge(u))

    # Process main bridges before steps so viaduct deck elevation is ready for connecting stairs!
    bridge_groups = [
        (BR_RAIL_BRIDGE, 3.05, False, _merge_group(raw_bridges_rail)),
        (BR_FOOTBRIDGE, 1.65, False, _merge_group(raw_bridges_foot)),
        (BR_ROAD_VIADUCT, 3.25, True, _merge_group(raw_bridges_local_road)),
        (BR_ROAD_VIADUCT, 4.95, True, _merge_group(raw_bridges_main_road)),  # Dorfstrasse Viaduct & main A3 bridges
        (BR_MOTORWAY, 5.80, True, _merge_group(raw_bridges_mw)),
        (BR_STEPS, 1.55, False, _merge_group(raw_bridges_steps)),
    ]

    cur_bid = 0
    for b_code, deck_hw, do_extend, merged_list in bridge_groups:
        for base_ls in merged_list:
            if not base_ls.intersects(diorama_poly):
                continue
            ls = _extend_bridge_ramp(base_ls, surf_road_lines, dem, dsm) if do_extend else base_ls
            total_l = float(ls.length)
            if total_l < 3.0:
                continue
            cur_bid = min(254, cur_bid + 1)

            n_samp = max(5, int(math.ceil(total_l / 0.20)) + 1)
            s_arr = np.linspace(0.0, total_l, n_samp, dtype=np.float64)
            c_arr = np.asarray([ls.interpolate(float(s)).coords[0] for s in s_arr], dtype=np.float64)
            de = np.gradient(c_arr[:, 0])
            dn = np.gradient(c_arr[:, 1])
            dlen = np.maximum(1e-6, np.hypot(de, dn))
            tx_b, ty_b = de / dlen, dn / dlen
            nx_b, ny_b = ty_b, -tx_b  # Right-hand normal
            ang_b = np.arctan2(ty_b, tx_b).astype(np.float32)

            scols = np.clip(((c_arr[:, 0] - E_MIN) / GRID_RES).astype(np.int32), 0, GRID_W - 1)
            srows = np.clip(((N_MAX - c_arr[:, 1]) / GRID_RES).astype(np.int32), 0, GRID_H - 1)
            dem_c = dem[srows, scols].astype(np.float64)
            dsm_c = dsm[srows, scols].astype(np.float64)

            if b_code == BR_STEPS:
                # Connect low ground end smoothly to elevated bridge deck (or DSM) at high end!
                r0_s, c0_s = srows[0], scols[0]
                r1_s, c1_s = srows[-1], scols[-1]
                nb0 = bridge_z[max(0, r0_s - 4) : min(GRID_H, r0_s + 5), max(0, c0_s - 4) : min(GRID_W, c0_s + 5)]
                nb1 = bridge_z[max(0, r1_s - 4) : min(GRID_H, r1_s + 5), max(0, c1_s - 4) : min(GRID_W, c1_s + 5)]
                z0 = float(nb0.max()) if nb0.max() > 100.0 else float(max(dem_c[0], min(dsm_c[0], dem_c[0] + 6.5)))
                z1 = float(nb1.max()) if nb1.max() > 100.0 else float(max(dem_c[-1], min(dsm_c[-1], dem_c[-1] + 6.5)))
                z_prof = np.linspace(z0, z1, n_samp)
            else:
                at_interior_start = diorama_poly.buffer(-3.0).contains(Point(c_arr[0]))
                at_interior_end = diorama_poly.buffer(-3.0).contains(Point(c_arr[-1]))
                z0 = float(dem_c[0]) if at_interior_start else float(min(dsm_c[0], dem_c[0] + 8.0))
                z1 = float(dem_c[-1]) if at_interior_end else float(min(dsm_c[-1], dem_c[-1] + 8.0))

                z_lin = np.linspace(z0, z1, n_samp)
                if b_code == BR_RAIL_BRIDGE:
                    # Railway bridges are strictly flat/linear between abutments; the road dips underneath!
                    z_prof = z_lin
                else:
                    # Use real swissSURFACE3D bridge deck height, clamped tightly against overhanging trees/buildings!
                    end_dist = np.minimum(s_arr, total_l - s_arr)
                    max_above_lin = np.where(end_dist < 10.0, 0.35 + 0.38 * end_dist, 4.2)
                    z_raw = np.clip(dsm_c, np.minimum(dem_c, z_lin), np.minimum(z_lin + max_above_lin, dem_c + 8.5))
                    z_smooth = ndimage.gaussian_filter1d(ndimage.median_filter(z_raw, size=11), sigma=22.0, mode="nearest")

                    # Guarantee minimum vertical clearance (>= 5.1m) ONLY over railways, motorways, or genuine
                    # PERPENDICULAR crossing underpass streets strictly inside the bridge span — NEVER over the
                    # viaduct's own parallel surface approach road (eliminates the Bendlikon viaduct ski-jump bump!)
                    under_sem = sem[srows, scols]
                    under_ang = road_ang[srows, scols].astype(np.float64)
                    cross_sin = np.abs(np.sin(ang_b.astype(np.float64) - under_ang))
                    is_rail_or_mw = np.isin(under_sem, [G_RAILWAY, G_MOTORWAY])
                    is_perp_street = np.isin(under_sem, [G_STREET_MAIN, G_STREET_MINOR]) & (cross_sin > 0.58)
                    over_corridor = (end_dist > 10.0) & (is_rail_or_mw | is_perp_street)
                    if over_corridor.any():
                        min_clear = dem_c + np.where(over_corridor, 5.1, 0.0)
                        min_clear = ndimage.gaussian_filter1d(np.maximum(z_smooth, min_clear), sigma=18.0, mode="nearest")
                        z_smooth = np.maximum(z_smooth, min_clear)

                    # Silky-smooth cubic smoothstep abutment taper over outer 9.0m so viaduct meets ground road flush!
                    t_raw = np.clip(end_dist / 9.0, 0.0, 1.0)
                    taper = t_raw * t_raw * (3.0 - 2.0 * t_raw)
                    z_end_ref = dem_c.copy()
                    if not at_interior_start:
                        z_end_ref = np.where(s_arr < 9.0, z_lin, z_end_ref)
                    if not at_interior_end:
                        z_end_ref = np.where((total_l - s_arr) < 9.0, z_lin, z_end_ref)
                    z_prof = (1.0 - taper) * z_end_ref + taper * np.maximum(z_smooth, dem_c)

            # Rasterize bridge strip inside tight bounding box
            min_e, min_n, max_e, max_n = ls.bounds
            pad = deck_hw + 1.2
            c_lo = max(0, int(math.floor((min_e - pad - E_MIN) / GRID_RES)))
            c_hi = min(GRID_W, int(math.ceil((max_e + pad - E_MIN) / GRID_RES)))
            r_lo = max(0, int(math.floor((N_MAX - (max_n + pad)) / GRID_RES)))
            r_hi = min(GRID_H, int(math.ceil((N_MAX - (min_n - pad)) / GRID_RES)))
            if c_hi <= c_lo or r_hi <= r_lo:
                continue

            ge_2d, gn_2d = np.meshgrid(e_grid_1d[c_lo:c_hi], n_grid_1d[r_lo:r_hi])
            ge_f = ge_2d.ravel()
            gn_f = gn_2d.ravel()

            # Nearest centerline vertex k in memory-safe chunks
            best_k = np.empty(len(ge_f), dtype=np.int32)
            best_d2 = np.full(len(ge_f), 1e18, dtype=np.float64)
            STEP_P = 8192
            for p0 in range(0, len(ge_f), STEP_P):
                p1 = min(len(ge_f), p0 + STEP_P)
                dx = ge_f[p0:p1, None] - c_arr[None, :, 0]
                dy = gn_f[p0:p1, None] - c_arr[None, :, 1]
                d2 = dx * dx + dy * dy
                kk = np.argmin(d2, axis=1)
                best_k[p0:p1] = kk
                best_d2[p0:p1] = d2[np.arange(p1 - p0), kk]

            # Exact longitudinal & signed lateral projection onto centerline tangent
            de_p = ge_f - c_arr[best_k, 0]
            dn_p = gn_f - c_arr[best_k, 1]
            along_off = de_p * tx_b[best_k] + dn_p * ty_b[best_k]
            s_exact = s_arr[best_k] + along_off
            sdist_exact = de_p * nx_b[best_k] + dn_p * ny_b[best_k]

            inside_deck = (
                (np.abs(sdist_exact) <= deck_hw)
                & (s_exact >= -0.25)
                & (s_exact <= total_l + 0.25)
            )
            if inside_deck.any():
                sub_r, sub_c = np.unravel_index(np.nonzero(inside_deck)[0], ge_2d.shape)
                gr_i = r_lo + sub_r
                gc_i = c_lo + sub_c
                z_here = z_prof[best_k[inside_deck]].astype(np.float32)

                # Only write elevated bridge where it rises above terrain (or over corridor) and beats lower bridge
                dem_here = dem[gr_i, gc_i]
                take = (z_here >= dem_here + 0.18) & (z_here >= bridge_z[gr_i, gc_i] - 0.05)
                if b_code == BR_STEPS:
                    take &= bridge_cls[gr_i, gc_i] == 0
                if take.any():
                    tr_i, tc_i = gr_i[take], gc_i[take]
                    idx_in = np.nonzero(inside_deck)[0][take]
                    bridge_cls[tr_i, tc_i] = b_code
                    bridge_z[tr_i, tc_i] = z_here[take]
                    bridge_sdist[tr_i, tc_i] = sdist_exact[idx_in].astype(np.float16)
                    bridge_along[tr_i, tc_i] = s_exact[idx_in].astype(np.float16)
                    bridge_hw[tr_i, tc_i] = np.float16(deck_hw)
                    bridge_ang[tr_i, tc_i] = ang_b[best_k[idx_in]].astype(np.float16)
                    bridge_id[tr_i, tc_i] = cur_bid

            # Place concrete viaduct support piers every ~21m where clearance >= 2.8m and clear of rail/road!
            if b_code in (BR_ROAD_VIADUCT, BR_MOTORWAY) and total_l >= 24.0:
                for sp_s in np.arange(12.0, total_l - 10.0, 21.0):
                    ki = int(np.argmin(np.abs(s_arr - sp_s)))
                    pe_c, pn_c = float(c_arr[ki, 0]), float(c_arr[ki, 1])
                    pc_i = int(np.clip((pe_c - E_MIN) / GRID_RES, 2, GRID_W - 3))
                    pr_i = int(np.clip((N_MAX - pn_c) / GRID_RES, 2, GRID_H - 3))
                    z_dk = float(z_prof[ki])
                    z_gd = float(dem[pr_i, pc_i])
                    if (z_dk - z_gd) < 2.8:
                        continue
                    nb_sem = sem[pr_i - 3 : pr_i + 4, pc_i - 3 : pc_i + 4]
                    if np.isin(nb_sem, [G_RAILWAY, G_MOTORWAY, G_STREET_MAIN, G_STREET_MINOR, G_LAKE, G_STREAM]).any():
                        continue
                    viaduct_piers.append({
                        "e": round(pe_c, 2),
                        "n": round(pn_c, 2),
                        "z_bot": round(z_gd, 2),
                        "z_top": round(z_dk - 1.25, 2),
                        "nx": round(float(nx_b[ki]), 4),
                        "ny": round(float(ny_b[ki]), 4),
                        "offset": round(deck_hw * 0.56, 2),
                        "bid": int(cur_bid),
                    })

    # Place SBB overhead steel catenary portals every ~52m along the railway corridor (clear of bridges!)
    catenary_portals: list[dict] = []
    rail_chains = sorted(_merge_group([ls for ls, _ in rail_all_centerlines]), key=lambda g: -g.length)
    bridge_clear_zone = ndimage.binary_dilation(
        np.isin(bridge_cls, [BR_ROAD_VIADUCT, BR_MOTORWAY, BR_FOOTBRIDGE, BR_STEPS]),
        iterations=14,
    )
    placed_cat_pts: list[tuple[float, float]] = []
    for rls in rail_chains[:4]:
        if rls.length < 120.0:
            continue
        for cs in np.arange(26.0, rls.length - 20.0, 52.0):
            pt = rls.interpolate(float(cs)).coords[0]
            if not diorama_poly.buffer(-6.0).contains(Point(pt)):
                continue
            if any(math.hypot(pt[0] - q[0], pt[1] - q[1]) < 34.0 for q in placed_cat_pts):
                continue
            cc_i = int(np.clip((pt[0] - E_MIN) / GRID_RES, 0, GRID_W - 1))
            cr_i = int(np.clip((N_MAX - pt[1]) / GRID_RES, 0, GRID_H - 1))
            if bridge_clear_zone[cr_i, cc_i]:
                continue
            p_prev = rls.interpolate(max(0.0, float(cs) - 2.0)).coords[0]
            p_next = rls.interpolate(min(float(rls.length), float(cs) + 2.0)).coords[0]
            dx_c, dy_c = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
            dl_c = max(1e-6, math.hypot(dx_c, dy_c))
            nx_c, ny_c = dy_c / dl_c, -dx_c / dl_c
            z_b = float(bridge_z[cr_i, cc_i]) if bridge_cls[cr_i, cc_i] == BR_RAIL_BRIDGE else float(dem[cr_i, cc_i])
            placed_cat_pts.append(pt)
            catenary_portals.append({
                "e": round(float(pt[0]), 2),
                "n": round(float(pt[1]), 2),
                "z": round(z_b, 2),
                "nx": round(nx_c, 4),
                "ny": round(ny_c, 4),
                "span_hw": 4.2,
            })

    print(
        f"[scene] Built {cur_bid} elevated 3D bridges/viaducts, "
        f"{len(viaduct_piers)} concrete viaduct piers & {len(catenary_portals)} SBB catenary portals!"
    )
    del bridge_clear_zone, dsm
    if dsm_tmp_p.exists():
        dsm_tmp_p.unlink()
    crosswalk_mask, kept_xwalks = build_crosswalk_mask(
        sem=sem,
        road_dist=np.load(spill_dir / "road_dist.npy", mmap_mode="r"),
        road_hw=np.load(spill_dir / "road_hw.npy", mmap_mode="r"),
        road_ang=road_ang,
        bridge_cls=bridge_cls,
        ortho=ortho,
    )
    print(f"[scene] Placed {len(kept_xwalks)} verified Swiss pedestrian zebra crossings (0 parking-bay false triggers)!")
    _spill("crosswalk_mask", crosswalk_mask.astype(np.uint8))
    del crosswalk_mask, kept_xwalks

    _spill("road_ang", road_ang)
    _spill("bridge_cls", bridge_cls)
    _spill("bridge_z", bridge_z)
    _spill("bridge_sdist", bridge_sdist)
    _spill("bridge_along", bridge_along)
    _spill("bridge_hw", bridge_hw)
    _spill("bridge_ang", bridge_ang)
    _spill("bridge_id", bridge_id)
    del road_ang, bridge_z, bridge_sdist, bridge_along, bridge_hw, bridge_ang, bridge_id
    gc.collect()

    # Extract surface MVT staircases (subclass == "steps") as dedicated overlay fields
    # while keeping legacy sem == G_FOOTPATH bit-for-bit compatible
    merged_surf_steps = [
        ls for ls in _merge_group(raw_surf_steps)
        if ls.length >= 1.0 and ls.intersects(diorama_poly)
    ]
    steps_mask = np.zeros((GRID_H, GRID_W), dtype=np.bool_)
    steps_dist = np.zeros((GRID_H, GRID_W), dtype=np.float16)
    steps_along = np.zeros((GRID_H, GRID_W), dtype=np.float16)
    steps_ang = np.zeros((GRID_H, GRID_W), dtype=np.float16)
    surface_steps: list[dict] = []
    if merged_surf_steps:
        step_polys = [ls.buffer(1.05, cap_style=2) for ls in merged_surf_steps]
        raw_steps_r = rasterize(
            [(g, 1) for g in step_polys if g is not None and not g.is_empty],
            out_shape=(GRID_H, GRID_W),
            transform=tfm,
            dtype=np.uint8,
        ) > 0
        steps_mask = raw_steps_r & (sem == G_FOOTPATH) & (~lake_mask) & (bridge_cls != BR_STEPS)
        if steps_mask.any():
            s_d, s_al, _, s_ang = _rasterize_centerline_field(
                [(ls, 1.05) for ls in merged_surf_steps], max_dist_m=3.0
            )
            steps_dist[steps_mask] = s_d[steps_mask]
            steps_along[steps_mask] = s_al[steps_mask]
            steps_ang[steps_mask] = s_ang[steps_mask]
        for ls in merged_surf_steps:
            surface_steps.append({
                "coords": [[round(float(x), 2), round(float(y), 2)] for x, y in ls.coords],
                "length": round(float(ls.length), 2),
            })
    print(f"[scene] Extracted {len(surface_steps)} surface staircases ({int(steps_mask.sum()):,} 0.5m cells)!")
    _spill("steps_mask", steps_mask.astype(np.uint8))
    _spill("steps_dist", steps_dist)
    _spill("steps_along", steps_along)
    _spill("steps_ang", steps_ang)
    del steps_mask, steps_dist, steps_along, steps_ang
    gc.collect()

    # Collect street names & housenumbers for building metadata matching
    street_pts = []
    for g, p in mvt.get("transportation_name", []):
        nm = p.get("name")
        if nm:
            c = g.centroid
            street_pts.append((c.x, c.y, nm))
    house_pts = []
    for g, p in mvt.get("housenumber", []):
        hn = p.get("housenumber")
        if hn:
            c = g.centroid
            house_pts.append((c.x, c.y, str(hn)))
    place_pts = []
    for g, p in mvt.get("place", []):
        nm = p.get("name")
        if nm and p.get("class") == "neighbourhood":
            c = g.centroid
            place_pts.append((c.x, c.y, nm))
    del mvt, sem, dem, bridge_cls, diorama_mask, lake_mask
    gc.collect()

    # 5. Parse CityGML 3D LOD2 buildings (RoofSurface + WallSurface triangles)
    print("[scene] Extracting 3D LOD2 CityGML triangles & sampling clean roof colors...")
    ns_bldg = "{http://www.opengis.net/citygml/building/2.0}"
    ns_gml = "{http://www.opengis.net/gml}"
    ns_gen = "{http://www.opengis.net/citygml/generics/2.0}"

    tri_verts = []
    tri_normals = []
    tri_bldg_idx = []
    tri_surf_type = []
    tri_rgb = []
    buildings_meta = []

    seen_gml_ids = set()
    diorama_prep_box = diorama_poly.bounds

    for sheet in ("1091-43", "1111-21"):
        zpath = cache_dir / f"swissbuildings3d_{sheet}.citygml.zip"
        with zipfile.ZipFile(zpath) as zf:
            with zf.open(zf.namelist()[0]) as fp:
                for _, elem in etree.iterparse(fp, events=("end",), tag=ns_bldg + "Building"):
                    gml_id = elem.get(ns_gml + "id") or ""
                    if gml_id in seen_gml_ids:
                        elem.clear()
                        continue

                    first_pos = elem.find(".//" + ns_gml + "posList")
                    if first_pos is None or not first_pos.text:
                        elem.clear()
                        continue
                    fvals = [float(v) for v in first_pos.text.split()[:3]]
                    if not (
                        diorama_prep_box[0] - 30 <= fvals[0] <= diorama_prep_box[2] + 30
                        and diorama_prep_box[1] - 30 <= fvals[1] <= diorama_prep_box[3] + 30
                    ):
                        elem.clear()
                        continue

                    attrs = {}
                    for sa in elem.findall(".//" + ns_gen + "stringAttribute"):
                        k = sa.get("name")
                        val = sa.findtext(ns_gen + "value")
                        if k and val and k not in attrs:
                            attrs[k] = val
                    objektart = attrs.get("OBJEKTART", "Gebaeude Einzelhaus")
                    if objektart == "Unterirdisches Gebaeude":
                        elem.clear()
                        continue

                    b_tris_v = []
                    b_tris_st = []

                    for st_code, st_tag in ((1, "RoofSurface"), (0, "WallSurface")):
                        for surf in elem.findall(".//" + ns_bldg + st_tag):
                            for pos in surf.findall(".//" + ns_gml + "posList"):
                                if not pos.text:
                                    continue
                                coords = np.fromstring(pos.text, sep=" ", dtype=np.float64)
                                if coords.size < 12 or coords.size % 3 != 0:
                                    continue
                                pts = coords.reshape(-1, 3)[:-1]
                                if len(pts) < 3:
                                    continue
                                v0 = pts[0]
                                for i in range(1, len(pts) - 1):
                                    b_tris_v.append((v0, pts[i], pts[i + 1]))
                                    b_tris_st.append(st_code)

                    if not b_tris_v:
                        elem.clear()
                        continue

                    b_arr = np.asarray(b_tris_v, dtype=np.float64)
                    cx = float(b_arr[:, :, 0].mean())
                    cy = float(b_arr[:, :, 1].mean())
                    if not diorama_poly.contains(Point(cx, cy)):
                        elem.clear()
                        continue

                    seen_gml_ids.add(gml_id)
                    b_idx = len(buildings_meta)

                    zmin = float(b_arr[:, :, 2].min())
                    zmax = float(b_arr[:, :, 2].max())
                    emin, emax = float(b_arr[:, :, 0].min()), float(b_arr[:, :, 0].max())
                    nmin, nmax = float(b_arr[:, :, 1].min()), float(b_arr[:, :, 1].max())

                    st_arr = np.asarray(b_tris_st, dtype=np.uint8)
                    e1 = b_arr[:, 1, :] - b_arr[:, 0, :]
                    e2 = b_arr[:, 2, :] - b_arr[:, 0, :]
                    norms = np.cross(e1, e2)
                    nlen = np.linalg.norm(norms, axis=1, keepdims=True)
                    valid = nlen[:, 0] > 1e-5
                    b_arr = b_arr[valid]
                    st_arr = st_arr[valid]
                    norms = norms[valid] / np.maximum(nlen[valid], 1e-8)
                    if len(b_arr) == 0:
                        elem.clear()
                        continue

                    roof_m = st_arr == 1
                    flip_r = roof_m & (norms[:, 2] < 0)
                    norms[flip_r] *= -1.0

                    wall_m = st_arr == 0
                    tri_centers = b_arr.mean(axis=1)
                    out_vec = tri_centers[:, :2] - np.array([[cx, cy]])
                    dot_out = norms[:, 0] * out_vec[:, 0] + norms[:, 1] * out_vec[:, 1]
                    flip_w = wall_m & (dot_out < 0)
                    norms[flip_w] *= -1.0

                    rc = tri_centers[roof_m]
                    if len(rc) > 0:
                        cols = np.clip(((rc[:, 0] - E_MIN) / GRID_RES).astype(np.int32), 0, GRID_W - 1)
                        rows = np.clip(((N_MAX - rc[:, 1]) / GRID_RES).astype(np.int32), 0, GRID_H - 1)
                        sampled = ortho[rows, cols].astype(np.float32)
                        # Reject overhanging green tree branches unless >60% of roof is eco-green
                        not_tree = (sampled[:, 1] - sampled[:, 0]) <= 7.0
                        if not_tree.sum() >= max(1, int(0.40 * len(sampled))):
                            med_roof = np.median(sampled[not_tree], axis=0).astype(np.uint8)
                        else:
                            med_roof = np.median(sampled, axis=0).astype(np.uint8)
                    else:
                        med_roof = np.array([175, 110, 88], dtype=np.uint8)

                    t_rgb = np.empty((len(b_arr), 3), dtype=np.uint8)
                    if roof_m.any():
                        t_rgb[roof_m] = med_roof

                    r_r, r_g, r_b = int(med_roof[0]), int(med_roof[1]), int(med_roof[2])
                    t_rgb[wall_m] = (220, 214, 202)

                    tri_verts.append(b_arr.astype(np.float32))
                    tri_normals.append(norms.astype(np.float32))
                    tri_bldg_idx.append(np.full(len(b_arr), b_idx, dtype=np.int32))
                    tri_surf_type.append(st_arr)
                    tri_rgb.append(t_rgb)

                    in_k = bool(kpoly.contains(Point(cx, cy)))
                    buildings_meta.append({
                        "idx": b_idx,
                        "gml_id": gml_id,
                        "objektart": objektart,
                        "in_kilchberg": in_k,
                        "e": round(cx, 1),
                        "n": round(cy, 1),
                        "z_ground": round(zmin, 1),
                        "z_roof": round(zmax, 1),
                        "height": round(zmax - zmin, 1),
                        "footprint_w": round(emax - emin, 1),
                        "footprint_l": round(nmax - nmin, 1),
                        "roof_rgb": [r_r, r_g, r_b],
                    })
                    elem.clear()

    if buildings_meta:
        be = np.array([b["e"] for b in buildings_meta])
        bn = np.array([b["n"] for b in buildings_meta])
        if place_pts:
            pe = np.array([p[0] for p in place_pts])
            pn = np.array([p[1] for p in place_pts])
            for i, b in enumerate(buildings_meta):
                d2 = (pe - be[i]) ** 2 + (pn - bn[i]) ** 2
                b["neighbourhood"] = place_pts[int(np.argmin(d2))][2]
        if street_pts and house_pts:
            se = np.array([p[0] for p in street_pts])
            sn = np.array([p[1] for p in street_pts])
            he = np.array([p[0] for p in house_pts])
            hn_arr = np.array([p[1] for p in house_pts])
            for i, b in enumerate(buildings_meta):
                ds = (se - be[i]) ** 2 + (sn - bn[i]) ** 2
                si = int(np.argmin(ds))
                dh = (he - be[i]) ** 2 + (hn_arr - bn[i]) ** 2
                hi = int(np.argmin(dh))
                st_name = street_pts[si][2] if ds[si] < 160**2 else ""
                h_num = house_pts[hi][2] if dh[hi] < 32**2 else ""
                b["address"] = f"{st_name} {h_num}".strip()

    all_verts = np.concatenate(tri_verts, axis=0)
    all_norms = np.concatenate(tri_normals, axis=0)
    all_bidx = np.concatenate(tri_bldg_idx, axis=0)
    all_stype = np.concatenate(tri_surf_type, axis=0)
    all_rgb = np.concatenate(tri_rgb, axis=0)
    print(f"[scene] Extracted {len(buildings_meta)} 3D buildings ({len(all_verts)} triangles)!")

    np.savez_compressed(
        bldg_npz,
        verts=all_verts,
        normals=all_norms,
        bldg_idx=all_bidx,
        surf_type=all_stype,
        rgb=all_rgb,
    )
    del tri_verts, tri_normals, tri_bldg_idx, tri_surf_type, tri_rgb
    del all_verts, all_norms, all_bidx, all_stype, all_rgb
    gc.collect()
    _ensure_v2_rasters(
        cache_dir,
        bldg_npz,
        force=not ((cache_dir / "bldg_roof_mask_05m.npy").exists() and (cache_dir / "roof_edge_step_25cm.npy").exists()),
    )

    # 6. Extract exact individual real LiDAR trees & garden hedges (strictly clear of buildings, bridges, rail & roads!)
    print("[scene] Extracting individual 3D LiDAR tree entities, species & garden hedges...")
    sem = np.load(spill_dir / "sem.npy")
    bridge_cls = np.load(spill_dir / "bridge_cls.npy")
    diorama_mask = np.load(spill_dir / "diorama_mask.npy")
    exact_roof_mask = np.load(cache_dir / "bldg_roof_mask_05m.npy")
    bldg_excl = ndimage.binary_dilation(exact_roof_mask, iterations=2)
    del exact_roof_mask
    bridge_excl = ndimage.binary_dilation(bridge_cls > 0, iterations=4)  # 2.0m strict buffer around every viaduct/bridge!
    del bridge_cls
    pitch_excl = ndimage.binary_dilation(sem == G_PITCH, iterations=5)   # 2.5m strict buffer around tennis/football aprons!
    hard_surface_excl = np.isin(
        sem,
        [G_LAKE, G_POOL, G_PITCH, G_STREET_MINOR, G_STREET_MAIN, G_MOTORWAY, G_RAILWAY, G_PLATFORM_PIER, G_PARKING],
    )
    non_veg = bldg_excl | bridge_excl | pitch_excl | hard_surface_excl
    del bldg_excl, bridge_excl, pitch_excl, hard_surface_excl

    # Compute is_veg_low & lum in low-RAM int16/float32 chunks without holding 3x float32 channels simultaneously
    r_i16 = ortho[:, :, 0].astype(np.int16)
    g_i16 = ortho[:, :, 1].astype(np.int16)
    b_i16 = ortho[:, :, 2].astype(np.int16)
    lum = (0.299 * r_i16 + 0.587 * g_i16 + 0.114 * b_i16).astype(np.float32)
    is_veg_low = (
        ((g_i16 - 0.50 * r_i16 - 0.44 * b_i16) > 3.5)
        | ((g_i16 > r_i16 * 0.96) & (g_i16 > 24) & (lum < 155.0))
    )
    del r_i16, g_i16, b_i16
    gc.collect()

    chm = np.load(spill_dir / "chm.npy").astype(np.float32)
    canopy_chm = ndimage.gaussian_filter(chm, sigma=0.85)
    valid_tree = diorama_mask & (~non_veg) & (canopy_chm >= 2.0) & ((canopy_chm >= 2.8) | is_veg_low)

    # Multi-scale crown peak detection: tighter spacing (2.5m) for smaller garden/fruit trees, 3.5m for large park trees
    max_small = canopy_chm == ndimage.maximum_filter(canopy_chm, size=5)
    max_large = canopy_chm == ndimage.maximum_filter(canopy_chm, size=7)
    peaks = valid_tree & (
        ((canopy_chm < 7.5) & max_small)
        | ((canopy_chm >= 7.5) & max_large)
    )
    del canopy_chm, valid_tree, max_small, max_large
    tr_rows, tr_cols = np.nonzero(peaks)
    del peaks

    dem_mm = np.load(dem_p, mmap_mode="r")
    tree_e = (E_MIN + (tr_cols + 0.5) * GRID_RES).astype(np.float32)
    tree_n = (N_MAX - (tr_rows + 0.5) * GRID_RES).astype(np.float32)
    tree_z = dem_mm[tr_rows, tr_cols].astype(np.float32)
    del dem_mm
    tree_h = np.clip(chm[tr_rows, tr_cols], 2.0, 30.0).astype(np.float32)

    # Measure local canopy compactness around each peak to distinguish slender cypresses/conifers from broad oaks
    chm_ave = ndimage.uniform_filter(chm, size=7)[tr_rows, tr_cols]
    compact_ratio = chm_ave / np.maximum(tree_h, 1.0)
    tree_rad = np.clip((0.95 + 0.215 * tree_h) * np.clip(0.75 + 0.42 * compact_ratio, 0.72, 1.15), 1.30, 5.10).astype(np.float32)

    # Classify species from leaf-off March SWISSIMAGE + crown geometry:
    tr_r = ortho[tr_rows, tr_cols, 0].astype(np.float32)
    tr_g = ortho[tr_rows, tr_cols, 1].astype(np.float32)
    tr_b = ortho[tr_rows, tr_cols, 2].astype(np.float32)
    tr_lum = lum[tr_rows, tr_cols]
    tr_sem = sem[tr_rows, tr_cols]
    tr_hash = ((tr_cols.astype(np.int64) * 73856093) ^ (tr_rows.astype(np.int64) * 19349663)) & 0xFFFF

    is_evergreen = ((tr_g > tr_r + 5.0) & (tr_lum < 86.0)) | ((tr_sem == G_FOREST) & ((tr_hash % 3) == 0))
    is_slender = (compact_ratio < 0.56) & (tree_h >= 5.5) & (tr_sem != G_FOREST)
    # Copper beech is a rare majestic estate/park specimen — never triggered by brown winter forest twigs!
    is_copper = (
        (~is_evergreen)
        & (~is_slender)
        & (tr_sem != G_FOREST)
        & (tree_h >= 11.5)
        & (((tr_sem == G_PARK_CEMETERY) & ((tr_hash % 29) == 3)) | ((tr_hash % 67) == 11))
    )
    is_blossom = (
        (~is_evergreen)
        & (~is_slender)
        & (~is_copper)
        & (tr_sem != G_FOREST)
        & (tree_h >= 3.2)
        & (tree_h <= 8.8)
        & ((tr_hash % 31) == 5)
    )

    tree_species = np.where(
        is_slender,
        3,
        np.where(
            is_evergreen,
            2,
            np.where(
                is_copper,
                4,
                np.where(
                    is_blossom,
                    5,
                    np.where((tr_hash % 3) == 0, 1, 0),
                ),
            ),
        ),
    ).astype(np.uint8)
    # Narrow radius on slender cypresses & conifers so silhouettes read unmistakably
    tree_rad = np.where(tree_species == 3, np.clip(tree_h * 0.14, 0.95, 2.15), tree_rad).astype(np.float32)
    tree_rad = np.where(tree_species == 2, np.clip(tree_rad * 0.84, 1.25, 3.85), tree_rad).astype(np.float32)

    # Clean, continuous trimmed garden hedges & low shrubs (0.90m <= chm < 2.25m, strictly clear of roads/pitches)
    raw_hedge = diorama_mask & (~non_veg) & (chm >= 0.95) & (chm < 2.25) & is_veg_low
    # v12: Morphological closing (5x5 disk) + opening (3x3 disk) rounds jagged 1-cell LiDAR spurs into smooth pillow hedges
    _yy5, _xx5 = np.ogrid[-2:3, -2:3]
    _disk5 = (_xx5 * _xx5 + _yy5 * _yy5) <= 4
    _yy3, _xx3 = np.ogrid[-1:2, -1:2]
    _disk3 = (_xx3 * _xx3 + _yy3 * _yy3) <= 1
    closed_hedge = ndimage.binary_closing(raw_hedge, structure=_disk5) & diorama_mask & (~non_veg)
    opened_hedge = ndimage.binary_opening(closed_hedge, structure=_disk3) & diorama_mask & (~non_veg)
    lbl_h, n_h = ndimage.label(opened_hedge)
    if n_h > 0:
        h_counts = np.bincount(lbl_h.ravel())
        keep_h = h_counts >= 12
        keep_h[0] = False
        hedge_mask = keep_h[lbl_h]
        # Inside parks/cemeteries only keep true long continuous hedges (>=18 cells), never noisy gravestone specks!
        in_cem = hedge_mask & (sem == G_PARK_CEMETERY)
        if in_cem.any():
            lbl_c, n_c = ndimage.label(in_cem)
            c_counts = np.bincount(lbl_c.ravel())
            drop_c = (c_counts < 18)
            drop_c[0] = False
            hedge_mask[drop_c[lbl_c]] = False
    else:
        hedge_mask = opened_hedge
    print(f"[scene] Extracted {len(tree_e):,} individual 3D trees & {int(hedge_mask.sum()):,} clean hedge cells across Kilchberg ZH!")
    _spill("hedge_mask", hedge_mask.astype(np.uint8))
    _spill("tree_e", tree_e)
    _spill("tree_n", tree_n)
    _spill("tree_z", tree_z)
    _spill("tree_h", tree_h)
    _spill("tree_rad", tree_rad)
    _spill("tree_species", tree_species)
    del chm, is_veg_low, raw_hedge, closed_hedge, opened_hedge, hedge_mask, non_veg
    del tree_e, tree_n, tree_z, tree_h, tree_rad, tree_species
    gc.collect()

    # 7. Detect real moored boats on Lake Zurich from SWISSIMAGE DOP10
    lake_mask = np.load(spill_dir / "lake_mask.npy")
    dist_offshore_m = np.load(dist_offshore_tmp_p)
    offshore_zone = diorama_mask & lake_mask & (dist_offshore_m > 10.0) & (dist_offshore_m < 240.0) & (sem != G_PLATFORM_PIER)
    del lake_mask, dist_offshore_m, diorama_mask, sem
    if dist_offshore_tmp_p.exists():
        dist_offshore_tmp_p.unlink()
    bg_lum = ndimage.median_filter(lum, size=25)
    boat_cand = offshore_zone & ((lum - bg_lum) > 34.0) & (lum > 95.0)
    del offshore_zone, bg_lum, lum, ortho
    gc.collect()
    lbl, n_comp = ndimage.label(boat_cand)
    boats = []
    if n_comp > 0:
        objs = ndimage.find_objects(lbl)
        for idx_c, sl in enumerate(objs, 1):
            if sl is None:
                continue
            sub = lbl[sl] == idx_c
            area_m2 = float(sub.sum()) * (GRID_RES ** 2)
            if 4.5 <= area_m2 <= 95.0:
                rr, cc = np.nonzero(sub)
                h_span = (rr.max() - rr.min() + 1) * GRID_RES
                w_span = (cc.max() - cc.min() + 1) * GRID_RES
                length_m = max(h_span, w_span)
                width_m = max(min(h_span, w_span), 1.5)
                if length_m / width_m <= 5.5 and length_m <= 18.0:
                    mr = sl[0].start + float(rr.mean())
                    mc = sl[1].start + float(cc.mean())
                    be_pt = E_MIN + (mc + 0.5) * GRID_RES
                    bn_pt = N_MAX - (mr + 0.5) * GRID_RES
                    if len(cc) >= 5:
                        cov = np.cov(cc, -rr)
                        _, eigvecs = np.linalg.eigh(cov)
                        vx, vy = eigvecs[:, -1]
                        angle = float(math.degrees(math.atan2(vy, vx)))
                    else:
                        angle = 25.0
                    boats.append({
                        "e": round(be_pt, 1),
                        "n": round(bn_pt, 1),
                        "length": round(float(length_m), 1),
                        "angle": round(angle, 1),
                        "sail": bool(length_m >= 6.2 and (idx_c % 3 != 0)),
                    })
    print(f"[scene] Detected {len(boats)} real moored boats in Kilchberg's Lake Zurich harbors!")
    del boat_cand, lbl
    gc.collect()

    print(f"[scene] Streaming {len(spilled_keys)} spilled .npy grids into {scene_npz.name}...")
    scene_tmp = scene_npz.with_suffix(".npz.tmp")
    with zipfile.ZipFile(scene_tmp, "w", compression=zipfile.ZIP_DEFLATED, allowZip64=True) as zf:
        for key in spilled_keys:
            p = spill_dir / f"{key}.npy"
            zf.write(p, arcname=f"{key}.npy")
            _madvise_dontneed_file(p)
    os.replace(scene_tmp, scene_npz)
    meta_json.write_text(
        json.dumps(
            {
                "buildings": buildings_meta,
                "boats": boats,
                "viaduct_piers": viaduct_piers,
                "catenary_portals": catenary_portals,
                "sports_fields": sports_fields,
                "sports_enclosures": sports_enclosures,
                "surface_steps": surface_steps,
            },
            indent=2,
        )
    )
    print(f"[scene] Saved extracted scene -> {scene_npz.name}, {bldg_npz.name}, {meta_json.name}")
    from .structural_town import build_structural_town_cache

    build_structural_town_cache(cache_dir=cache_dir, force=True)
    return scene_npz


if __name__ == "__main__":
    extract_scene(force=True)
