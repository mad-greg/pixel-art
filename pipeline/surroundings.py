"""The neighbouring towns around the model: 3D LOD2 buildings, LiDAR trees, matched ground/roads,
gentle progressive blur, fade-to-black relief sheet, and depth-classified Kilchberg municipal border.

    python -m pipeline.surroundings        # writes docs/data/kilchberg_surroundings.json
                                           # and docs/assets/surroundings_relief.webp

Sources:
  - swisstopo Base Map vector tiles (roads, rails, woods, parks, lake, bathymetry)
  - swisstopo swissBUILDINGS3D 3.0 CityGML zips (true 3D LOD2 RoofSurface + WallSurface geometry)
  - swisstopo swissALTI3D 2 m + 0.5 m & swissSURFACE3D LiDAR canopy height model
  - swisstopo SWISSIMAGE 10 cm orthophotos (roof & tree species colour sampling)
  - swisstopo swissBOUNDARIES3D (official Kilchberg ZH land municipal border)
Everything is projected with the exact camera of the model and at its true height, so streets, rails,
buildings and the shore arrive at the border of Kilchberg exactly where the model takes them over.
"""

from __future__ import annotations

import gc
import json
import math
import os
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import mapbox_vector_tile
import numpy as np
os.environ.setdefault("GDAL_CACHEMAX", "32")
import rasterio
import rasterio.features
import requests
import shapely
from lxml import etree
from PIL import Image
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.windows import Window
from scipy import ndimage as ndi
from shapely.geometry import LineString, MultiPoint, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import linemerge, unary_union

from .config import DOCS_DIR, E_MAX, E_MIN, LAKE_SURFACE_Z, N_MAX, N_MIN, PLINTH_BASE_Z, RAW_CACHE_DIR, IsometricCamera

DATA = Path(os.environ.get("KILCHBERG_DATA_DIR", DOCS_DIR / "data"))
ASSETS = Path(os.environ.get("KILCHBERG_ASSETS_DIR", DOCS_DIR / "assets"))
TILES = Path(os.environ.get("KILCHBERG_TILES_DIR", ASSETS / "tiles"))
WORK = RAW_CACHE_DIR / "tile_work"
CACHE = RAW_CACHE_DIR / "around"

AREA = (2680600, 1238700, 2687000, 1245100)                           # LV95 box that can come into view
W, H = 27971, 12293
VIEW = (-0.40 * W, -0.50 * H, 1.40 * W, 1.50 * H)                     # the same in pixels of the picture
LAKE_Z = LAKE_SURFACE_Z
GRID_RES = 0.5
RELIEF = 32                                                           # picture pixels per pixel of the relief (3.52 m)
CELL = 1024                                                           # the outline of the model comes in squares of this size
DEEP = 40.0                                                           # metres; the water keeps its colour below
FADE_M = 980.0                                                        # distance outside Kilchberg where surroundings fade to black
AGENT = {"User-Agent": "pixel-diorama/1.0"}
WIDTH = {"motorway": 10.5, "primary": 8.0, "secondary": 7.0, "tertiary": 6.0, "minor": 4.8, "service": 4.0, "track": 2.4}
CURB_CLASSES = ("primary", "secondary", "tertiary", "minor")
MARK_CLASSES = ("motorway", "primary", "secondary", "tertiary")
PATH_CLASSES = ("track", "footway", "path")

# Inlined from pixel_shader.py so pipeline.surroundings runs without numba
LIGHT_PATH = {"mid": [0.56, 0.62], "lean": 0.45, "width": 0.24, "sheen": {"sunset": [28.0, 14.0, 4.0], "night": [9.0, 12.0, 20.0]}}


def light_path(x, y):
    (mx, my), lean, width = LIGHT_PATH["mid"], LIGHT_PATH["lean"], LIGHT_PATH["width"]
    return np.exp(-((((x - mx) + (y - my) * lean) / width) ** 2))


def build_diorama_polygon(kpoly: MultiPolygon | Polygon, lake_poly: MultiPolygon | Polygon) -> Polygon:
    """Exact diorama footprint matching extract_scene.py:187-212."""
    land_part = kpoly.buffer(16.0, join_style=2)
    s0 = (2684468.0, 1241001.0)
    n0 = (2683545.0, 1243312.0)
    nx_off, ny_off = 0.9063, 0.4226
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


def fetch() -> None:
    (CACHE / "mvt").mkdir(parents=True, exist_ok=True)
    (CACHE / "dem").mkdir(parents=True, exist_ok=True)
    tr = Transformer.from_crs(2056, 4326, always_xy=True)
    e0, n0, e1, n1 = AREA

    def tile(e, n):
        lo, la = tr.transform(e, n)
        return int((lo + 180) / 360 * 2**14), int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * 2**14)

    c = [tile(e, n) for e in (e0, e1) for n in (n0, n1)]
    jobs = []
    for x in range(min(a for a, _ in c), max(a for a, _ in c) + 1):
        for y in range(min(b for _, b in c), max(b for _, b in c) + 1):
            jobs.append((CACHE / "mvt" / f"14_{x}_{y}.pbf",
                         f"https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.base.vt/v1.0.0/14/{x}/{y}.pbf"))
    (lo0, la0), (lo1, la1) = tr.transform(e0, n0), tr.transform(e1, n1)
    url = f"https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissalti3d/items?bbox={lo0},{la0},{lo1},{la1}&limit=100"
    newest = {}
    while url and len(list((CACHE / "dem").glob("*.tif"))) < 64:
        page = requests.get(url, headers=AGENT, timeout=30).json()
        for f in page["features"]:
            _, year, name = f["id"].split("_")
            if name not in newest or year > newest[name][0]:
                newest[name] = (year, next(a["href"] for k, a in f["assets"].items() if "_2_" in k and k.endswith(".tif")))
        url = next((q["href"] for q in page.get("links", []) if q.get("rel") == "next"), None)
    jobs += [(CACHE / "dem" / f"{k}.tif", href) for k, (_, href) in newest.items()]

    def get(job):
        path, href = job
        if not path.exists():
            r = requests.get(href, headers=AGENT, timeout=60)
            r.raise_for_status()
            path.write_bytes(r.content)

    with ThreadPoolExecutor(6) as pool:
        list(pool.map(get, jobs))


class Ground:
    """Terrain at 2 m (blended with 0.5 m Kilchberg LiDAR where present) and exact camera projection."""

    def __init__(self) -> None:
        e0, n0, e1, n1 = AREA
        z = np.full(((n1 - n0) // 2, (e1 - e0) // 2), np.nan, np.float32)
        for f in (CACHE / "dem").glob("*.tif"):
            with rasterio.open(f) as src:
                a, b = src.read(1), src.bounds
            r, c = int((n1 - b.top) / 2), int((b.left - e0) / 2)
            r0, c0 = max(r, 0), max(c, 0)
            r1, c1 = min(r + a.shape[0], z.shape[0]), min(c + a.shape[1], z.shape[1])
            if r1 > r0 and c1 > c0:
                z[r0:r1, c0:c1] = a[r0 - r : r1 - r, c0 - c : c1 - c]
        z[~(z > 300)] = LAKE_Z

        self.cam = IsometricCamera(mpp=0.11)
        cfg = json.loads((DOCS_DIR / "data" / "kilchberg_interactive.json").read_text())
        assert (cfg["canvas_width"], cfg["canvas_height"]) == (W, H)

        dem05_path = RAW_CACHE_DIR / "scene_05m" / "dem.npy"
        mask_path = RAW_CACHE_DIR / "scene_05m" / "diorama_mask.npy"
        self.dem05 = None
        if dem05_path.exists() and mask_path.exists():
            dem05 = np.load(dem05_path, mmap_mode="r")
            active_mask = np.load(mask_path, mmap_mode="r")
            ar, ac = np.nonzero(active_mask)
            ae = E_MIN + (ac[::8] + 0.5) * GRID_RES
            an = N_MAX - (ar[::8] + 0.5) * GRID_RES
            az = dem05[ar[::8], ac[::8]]
            px1, py1, _ = self.cam.project(ae, an, az + 48.0)
            px2, py2, _ = self.cam.project(ae, an, np.full(len(ae), PLINTH_BASE_Z - 6.0))
            pad_x, pad_top, pad_bot = 192, 264, 312
            min_x, max_x = float(min(px1.min(), px2.min())), float(max(px1.max(), px2.max()))
            min_y, max_y = float(min(py1.min(), py2.min())), float(max(py1.max(), py2.max()))
            W_full = int(math.ceil(max_x - min_x)) + 2 * pad_x
            H_full = int(math.ceil(max_y - min_y)) + pad_top + pad_bot
            assert abs(W_full - W) <= 2 and abs(H_full - H) <= 2, f"Canvas mismatch: {(W_full, H_full)} != {(W, H)}"
            self.sx = -min_x + pad_x
            self.sy = -min_y + pad_top

            # Align to published canvas shifts exactly when present (sub-pixel match to tiles & animations.json)
            anim_path = DOCS_DIR / "data" / "kilchberg_animations.json"
            if anim_path.exists():
                anim_cfg = json.loads(anim_path.read_text())
                if "shift_y" in anim_cfg:
                    self.sy = float(anim_cfg["shift_y"])
            sxs = []
            for lm in cfg.get("landmarks", [])[:6]:
                x0, _, _ = self.cam.project(np.array([lm["e"]]), np.array([lm["n"]]), np.array([lm["z"]]))
                sxs.append(float(lm["px"][0] - x0[0]))
            if sxs:
                self.sx = float(np.median(sxs))

            # Blend 0.5 m Kilchberg LiDAR terrain (4x downsampled to 2 m) for seamless border heights
            h4, w4 = dem05.shape[0] // 4, dem05.shape[1] // 4
            d2 = np.asarray(dem05[: h4 * 4 : 4, : w4 * 4 : 4], dtype=np.float32)
            r0 = int(round((n1 - N_MAX) / 2))
            c0 = int(round((E_MIN - e0) / 2))
            rr0, cc0 = max(0, r0), max(0, c0)
            rr1, cc1 = min(z.shape[0], r0 + h4), min(z.shape[1], c0 + w4)
            sub = d2[rr0 - r0 : rr1 - r0, cc0 - c0 : cc1 - c0]
            ok = sub > 300.0
            z[rr0:rr1, cc0:cc1][ok] = sub[ok]
            self.dem05 = dem05
            del active_mask, ar, ac
        else:
            lm = cfg["landmarks"][0]
            x0, y0, _ = self.cam.project(np.array([lm["e"]]), np.array([lm["n"]]), np.array([lm["z"]]))
            self.sx = float(lm["px"][0] - x0[0])
            self.sy = float(lm["px"][1] - y0[0])

        self.z = np.maximum(z, LAKE_Z)
        print(f"[surround] Ground ready: shift=({self.sx:.2f}, {self.sy:.2f}), z=[{self.z.min():.1f}, {self.z.max():.1f}]")

    def height(self, e, n, fine: bool = False):
        e0, _, _, n1 = AREA
        ea = np.asarray(e, dtype=np.float64)
        na = np.asarray(n, dtype=np.float64)
        h = ndi.map_coordinates(self.z, [(n1 - na) / 2 - 0.5, (ea - e0) / 2 - 0.5], order=1, mode="nearest")
        if fine and self.dem05 is not None:
            inside = (ea >= E_MIN) & (ea < E_MAX - 0.5) & (na > N_MIN + 0.5) & (na <= N_MAX)
            if np.any(inside):
                rr = np.clip(((N_MAX - na[inside]) / GRID_RES).astype(np.int32), 0, self.dem05.shape[0] - 1)
                cc = np.clip(((ea[inside] - E_MIN) / GRID_RES).astype(np.int32), 0, self.dem05.shape[1] - 1)
                zf = np.asarray(self.dem05[rr, cc], dtype=np.float32)
                h = np.asarray(h, dtype=np.float32).copy()
                h[inside] = np.where(zf > 300.0, zf, h[inside])
        return h

    def project(self, e, n, z=None, fine: bool = False):
        e, n = np.asarray(e, float), np.asarray(n, float)
        hz = self.height(e, n, fine=fine) if z is None else np.full(e.shape, z)
        x, y, _ = self.cam.project(e, n, hz)
        return np.column_stack([x + self.sx, y + self.sy])

    def project_3d(self, e, n, z):
        x, y, d = self.cam.project(np.asarray(e, float), np.asarray(n, float), np.asarray(z, float))
        return np.column_stack([x + self.sx, y + self.sy]), d

    def depth(self, e, n, z) -> float:
        return float(self.cam.project(np.array([e]), np.array([n]), np.array([z]))[2][0])

    def unproject(self, x, y, z):
        """East and north of a picture point on the level z."""
        right, away, sp, cp = self.cam.basis
        u = (x - self.sx) * self.cam.mpp
        d = (-(y - self.sy) * self.cam.mpp - cp * (z - self.cam.base_z) * self.cam.z_exag) / sp
        return self.cam.center_e + u * right[0] + d * away[0], self.cam.center_n + u * right[1] + d * away[1]


def read_layers() -> dict[str, list]:
    tr = Transformer.from_crs(4326, 2056, always_xy=True)
    out: dict[str, list] = {}
    area = box(*AREA)
    for f in sorted((CACHE / "mvt").glob("*.pbf")):
        _, x, y = map(int, f.stem.split("_"))
        k = 2**14

        def to_lv95(p, x=x, y=y):
            px, py = x + p[:, 0] / 4096, y + 1 - p[:, 1] / 4096
            lo = px / k * 360 - 180
            la = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * py / k))))
            return np.column_stack(tr.transform(lo, la))

        own = box(0, 0, 4096, 4096)
        for name, layer in mapbox_vector_tile.decode(f.read_bytes()).items():
            if name not in ("building", "transportation", "water", "bathymetry", "landcover", "landcover_pt", "landuse"):
                continue
            for q in layer["features"]:
                g = shape(q["geometry"])
                if name == "building":
                    if not own.contains(g.centroid):
                        continue
                elif name != "water" or not g.is_empty:
                    g = shapely.make_valid(g).intersection(own)
                if g.is_empty:
                    continue
                g = shapely.transform(g, to_lv95)
                if g.intersects(area):
                    out.setdefault(name, []).append((g, q["properties"]))
    return out


def polygons(g) -> list:
    if g.geom_type == "Polygon":
        return [g] if g.area > 0 else []
    return [p for q in getattr(g, "geoms", []) for p in polygons(q)]


def in_cells(g, size: float = 260.0, lap: float = 0.6) -> list:
    """Large areas cut into cells that overlap a little, so that no hairline shows between them."""
    out = []
    shapely.prepare(g)
    e0, n0, e1, n1 = g.bounds
    for i in range(int(e0 // size), int(e1 // size) + 1):
        for j in range(int(n0 // size), int(n1 // size) + 1):
            c = box(i * size - lap, j * size - lap, (i + 1) * size + lap, (j + 1) * size + lap)
            if g.intersects(c):
                out += polygons(g.intersection(c))
    return out


def flat(p: np.ndarray) -> list[int]:
    """x, y, then steps; whole pixels."""
    p = np.round(p).astype(int)
    if len(p) == 0:
        return []
    keep = np.r_[True, (np.diff(p, axis=0) != 0).any(1)]
    p = p[keep]
    return np.vstack([p[:1], np.diff(p, axis=0)]).ravel().tolist()


def outline_of_model(name: str, cellars: list[np.ndarray]) -> dict | None:
    """Silhouette of the painted Kilchberg model as full squares + clipped edge parts + rim lines.
    Reads WORK/half/{name} if complete, else falls back seamlessly to published lossless z1 class tiles.
    """
    half = 2
    mask = np.zeros((H // half + 1, W // half + 1), np.uint8)
    below = rasterio.features.rasterize([(shapely.Polygon(q / half), 1) for q in cellars], out_shape=mask.shape, dtype=np.uint8)

    folder = WORK / "half" / name
    npy_files = [(c, r, folder / f"{c}_{r}.npy") for r in range(math.ceil(H / 1024)) for c in range(math.ceil(W / 1024))]
    if all(f.exists() for _, _, f in npy_files):
        for c, r, f in npy_files:
            a = np.load(f, mmap_mode="r")[..., 0]
            b = below[r * 512 : (r + 1) * 512, c * 512 : (c + 1) * 512]
            a = a[: b.shape[0], : b.shape[1]]
            a = (a > 0) & ~((b[: a.shape[0], : a.shape[1]] > 0) & (a == 42))
            a = a[: mask.shape[0] - r * 512, : mask.shape[1] - c * 512]
            mask[r * 512 : r * 512 + a.shape[0], c * 512 : c * 512 + a.shape[1]] = a
        print(f"[surround] outline {name}: loaded from tile_work/half")
    else:
        z1_dir = TILES / name / "z1"
        W2, H2 = W // 2, H // 2
        z1_files = [(c, r, z1_dir / f"{c}_{r}.webp") for r in range(math.ceil(H2 / 1024)) for c in range(math.ceil(W2 / 1024))]
        if not all(f.exists() for _, _, f in z1_files):
            print(f"[surround] outline {name}: missing z1 tiles in {z1_dir}")
            return None
        for c, r, f in z1_files:
            a = np.asarray(Image.open(f))[..., 0]
            y0, x0 = r * 1024, c * 1024
            ah = min(a.shape[0], mask.shape[0] - y0)
            aw = min(a.shape[1], mask.shape[1] - x0)
            a = a[:ah, :aw]
            b = below[y0 : y0 + ah, x0 : x0 + aw]
            mask[y0 : y0 + ah, x0 : x0 + aw] = ((a > 0) & ~((b > 0) & (a == 42))).astype(np.uint8)
        print(f"[surround] outline {name}: loaded from published lossless z1 tiles")

    mask = (ndi.uniform_filter(mask.astype(np.float32), 3) > 0.5).astype(np.uint8)
    model = [shape(g) for g, v in rasterio.features.shapes(mask, mask > 0) if v]
    model = max(model, key=lambda g: g.area)
    model = shapely.Polygon(model.exterior)
    model = shapely.make_valid(shapely.simplify(model, 0.75).buffer(-0.5, join_style="mitre"))
    model = shapely.transform(max(polygons(model), key=lambda g: g.area), lambda p: p * half)
    shapely.prepare(model)
    full, parts = [], []
    for j in range(math.ceil(H / CELL)):
        for i in range(math.ceil(W / CELL)):
            c = box(i * CELL - 4, j * CELL - 4, (i + 1) * CELL + 4, (j + 1) * CELL + 4)
            if model.contains(c):
                full.append([i, j])
            elif model.intersects(c):
                for p in polygons(model.intersection(c)):
                    p = shapely.geometry.polygon.orient(p)
                    parts += [flat(np.asarray(q.coords)[:-1]) for q in (p.exterior, *p.interiors)]
    rim = []
    for q in (model.exterior, *model.interiors):
        p = np.asarray(q.coords)
        rim += [flat(p[k : k + 41]) for k in range(0, len(p) - 1, 40)]
    return {"cell": CELL, "full": full, "parts": parts, "rim": rim}


def relief(gr: Ground, layers: dict, lake, cover: np.ndarray) -> np.ndarray:
    """Three grey bands stacked vertically (RELIEF=32 px): hillshade, lake depth, visibility fade-to-black."""
    z = ndi.gaussian_filter(gr.z, 5).astype(np.float32)
    dy, dx = np.gradient(z, np.float32(2.0))
    nx, ny = -dx * np.float32(2.0), dy * np.float32(2.0)
    inv_n = np.float32(1.0) / np.sqrt(nx * nx + ny * ny + np.float32(1.0))
    sun = np.array([0.35, 0.55, 0.76], dtype=np.float32)
    sun /= np.linalg.norm(sun)
    light_grid = (nx * sun[0] + ny * sun[1] + sun[2]) * inv_n
    del dy, dx, nx, ny, inv_n

    gx, gy = np.meshgrid(
        np.arange(VIEW[0] + RELIEF / 2, VIEW[2] + RELIEF, RELIEF, dtype=np.float32),
        np.arange(VIEW[1] + RELIEF / 2, VIEW[3] + RELIEF, RELIEF, dtype=np.float32),
    )
    e0, n0, e1, n1 = AREA
    z_est = np.full(gx.shape, np.float32(450.0), dtype=np.float32)
    for _ in range(6):
        ee, nn = gr.unproject(gx, gy, z_est)
        coords = [(n1 - nn) / 2.0 - 0.5, (ee - e0) / 2.0 - 0.5]
        z_new = ndi.map_coordinates(z, coords, order=1, mode="nearest")
        z_est = np.float32(0.65) * z_new + np.float32(0.35) * z_est
    ee, nn = gr.unproject(gx, gy, z_est)
    lit = ndi.map_coordinates(light_grid, [(n1 - nn) / 2.0 - 0.5, (ee - e0) / 2.0 - 0.5], order=1, mode="nearest")
    lit = np.clip(128.0 + (ndi.gaussian_filter(lit, 1.2) - float(sun[2])) * 290.0, 0.0, 255.0)
    del z, light_grid, z_est, ee, nn

    res = 4
    size2 = ((n1 - n0) // res, (e1 - e0) // res)
    tfm = rasterio.transform.from_origin(e0, n1, res, res)
    burn = lambda g: rasterio.features.rasterize([(g, 1)], out_shape=size2, transform=tfm, dtype=np.uint8) > 0
    wet = burn(lake)
    off = ndi.distance_transform_edt(wet) * res
    deep = np.where(wet, np.minimum(125.0, 0.14 * off + 0.00022 * off**2), 0)
    for g, pr in layers.get("bathymetry", []):
        d = abs(float(pr.get("lake_depth", 0)))
        if d > 0:
            m = burn(g) & wet
            deep[m] = np.maximum(deep[m], d)
    deep = ndi.gaussian_filter(deep, 1.0)
    e, n = gr.unproject(gx, gy, LAKE_Z)
    deep = ndi.map_coordinates(deep, [(n1 - n) / res - 0.5, (e - e0) / res - 0.5], order=1, mode="nearest")
    deep = np.sqrt(np.clip(deep / DEEP, 0, 1)) * 255

    c = np.clip((gx / 8).astype(int), 0, cover.shape[1] - 1)
    r = np.clip((gy / 8).astype(int), 0, cover.shape[0] - 1)
    on = cover[r, c] & (gx > 0) & (gx < W) & (gy > 0) & (gy < H)
    far = ndi.distance_transform_edt(~on, sampling=(2 * RELIEF * 0.11, RELIEF * 0.11))
    ease = lambda t: (lambda q: q * q * (3 - 2 * q))(np.clip(t, 0, 1))
    edge = np.minimum.reduce([
        (gx - VIEW[0] - 120.0) / 4800.0,
        (VIEW[2] - gx - 120.0) / 4800.0,
        (gy - VIEW[1] - 120.0) / 3200.0,
        (VIEW[3] - gy - 120.0) / 3200.0,
    ])
    t_far = np.clip(far / FADE_M, 0.0, 1.0)
    vis = (1.0 - t_far * t_far * (3.0 - 2.0 * t_far)) ** 1.35
    near = np.where(on, 1.0, 0.96 * vis) * ease(edge)

    sheet = np.vstack([lit, deep, near * 255]).round().astype(np.uint8)
    out_path = ASSETS / "surroundings_relief.webp"
    Image.fromarray(np.dstack([sheet] * 3)).save(out_path, quality=86, method=6)
    print(f"[surround] relief {sheet.shape} {out_path.stat().st_size // 1000} KB")
    return sheet


def lake_colours(sheet: np.ndarray, cover: np.ndarray, preset: str) -> list | None:
    """Colour of the painted lake at 17 depths, so that the water outside the model matches seamlessly."""
    path = ASSETS / f"diorama_{preset}.webp"
    if not path.exists():
        return None
    h = sheet.shape[0] // 3
    pic = np.asarray(Image.open(path).convert("RGB"))[::2, ::2].astype(np.float32)
    s = W / pic.shape[1]
    y, x = np.mgrid[0 : pic.shape[0], 0 : pic.shape[1]] * s
    if preset in LIGHT_PATH["sheen"]:
        pic -= light_path(x / W, y / (pic.shape[0] * s))[..., None] * np.array(LIGHT_PATH["sheen"][preset], np.float32)
    code = np.asarray(Image.open(ASSETS / "kilchberg_surface.png"))
    water = ndi.minimum_filter(code == 9, 5)
    water = water[np.clip((y / 8).astype(int), 0, code.shape[0] - 1), np.clip((x / 8).astype(int), 0, code.shape[1] - 1)]
    d = ndi.map_coordinates(sheet[h : 2 * h].astype(np.float32), [(y - VIEW[1]) / RELIEF - 0.5, (x - VIEW[0]) / RELIEF - 0.5], order=1)
    stops, known = np.linspace(0, 255, 17), []
    for v in stops:
        m = water & (np.abs(d - v) < 7)
        known.append(np.median(pic[m], 0) if m.sum() > 200 else [np.nan] * 3)
    known = np.array(known)
    ok = ~np.isnan(known[:, 0])
    first = np.flatnonzero(ok)[:3]
    slope = (known[first[0]] - known[first[-1]]) / (first[-1] - first[0])
    for i in range(first[0]):
        known[i] = known[first[0]] + slope * (first[0] - i) * 0.8
    for k in range(3):
        known[:, k] = np.interp(stops, stops[~np.isnan(known[:, k])], known[~np.isnan(known[:, k]), k])
    res = np.clip(known, 0, 255).round().astype(int).tolist()
    del pic, y, x, water, d
    gc.collect()
    return res


class OrthoSampler:
    """Lazy windowed sampler over cached 10 cm SWISSIMAGE GeoTIFF tiles."""

    def __init__(self, ortho_dir: Path) -> None:
        self.ortho_dir = ortho_dir
        self._ds: dict[tuple[int, int], rasterio.DatasetReader | None] = {}

    def _get(self, e_km: int, n_km: int):
        key = (e_km, n_km)
        if key not in self._ds:
            p = self.ortho_dir / f"{e_km}-{n_km}.tif"
            self._ds[key] = rasterio.open(p) if p.exists() else None
        return self._ds[key]

    def sample_median(self, e: float, n: float, half_px: int = 4) -> tuple[float, float, float] | None:
        ds = self._get(int(math.floor(e / 1000.0)), int(math.floor(n / 1000.0)))
        if ds is None:
            return None
        try:
            row, col = ds.index(e, n)
            r0 = max(0, row - half_px)
            c0 = max(0, col - half_px)
            w = min(ds.width, col + half_px + 1) - c0
            h = min(ds.height, row + half_px + 1) - r0
            if w <= 0 or h <= 0:
                return None
            arr = ds.read((1, 2, 3), window=Window(c0, r0, w, h))
            med = np.median(arr.reshape(3, -1), axis=1)
            return float(med[0]), float(med[1]), float(med[2])
        except Exception:
            return None

    def close(self) -> None:
        for ds in self._ds.values():
            if ds is not None:
                ds.close()
        self._ds.clear()


def classify_roof_palette(rgb: tuple[float, float, float] | None, is_flat: bool, cx: float, cy: float) -> int:
    """Map sampled SWISSIMAGE roof colour + slope class to 8 curated Zurich pixel-art roof palettes.
      0: warm terracotta, 1: aged brown-red clay, 2: dark russet clay, 3: anthracite slate,
      4: weathered warm-grey tile, 5: light gravel flat roof, 6: dark bitumen/terrace, 7: copper/grey-green slate
    """
    h = (int(cx) * 73856093 ^ int(cy) * 19349663) & 0xFFFFFFFF
    if rgb is None:
        if is_flat:
            return 5 if (h % 3) else 6
        return (0, 0, 1, 1, 2, 3, 4)[h % 7]

    r, g, b = rgb
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    warm = r - b
    red_dom = r - g
    if is_flat:
        if g > r + 4 and g > b + 4:
            return 7  # green roof / copper terrace
        if lum >= 122:
            return 5
        return 6
    if g > r + 5 and g >= b:
        return 7
    if red_dom > 18 and warm > 24:
        if lum >= 122:
            return 0
        if lum >= 92:
            return 1
        return 2
    if red_dom > 10 and warm > 14:
        return 1 if lum >= 95 else 2
    if lum < 92:
        return 3
    if warm > 10:
        return 4
    return 3 if (h % 4 == 0) else 4


def classify_wall_palette(cx: float, cy: float, is_flat: bool) -> int:
    h = ((int(cx) * 83492791) ^ (int(cy) * 2971215073)) & 0xFFFFFFFF
    if is_flat:
        return (0, 2, 2, 4, 1, 5, 0, 4)[h & 7]
    return (0, 0, 1, 2, 3, 4, 5, 6, 1, 7)[h % 10]


def ring_area_2d(xy: np.ndarray) -> float:
    return 0.5 * abs(float(np.dot(xy[:, 0], np.roll(xy[:, 1], -1)) - np.dot(xy[:, 1], np.roll(xy[:, 0], -1))))


def extract_lod2_buildings(
    gr: Ground,
    ring_bldg: Polygon,
    diorama_poly: Polygon,
    covered,
    seen,
    ortho: OrthoSampler,
) -> tuple[list, list[Polygon]]:
    """Stream swissBUILDINGS3D 3.0 LOD2 geometry around Kilchberg from cached CityGML zips."""
    ns_bldg = "{http://www.opengis.net/citygml/building/2.0}"
    ns_gml = "{http://www.opengis.net/gml}"
    ns_gen = "{http://www.opengis.net/citygml/generics/2.0}"

    # Camera look-from vector (azimuth 102°) & sun direction (az=124°, alt=43° matching pixel_shader.py)
    view_e = math.sin(math.radians(102.0))
    view_n = math.cos(math.radians(102.0))
    sun_az = math.radians(124.0)
    sun_alt = math.radians(43.0)
    sun_e = math.sin(sun_az) * math.cos(sun_alt)
    sun_n = math.cos(sun_az) * math.cos(sun_alt)
    sun_z = math.sin(sun_alt)
    lift = gr.cam.z_exag * math.sqrt(3) / 2 / gr.cam.mpp

    shapely.prepare(ring_bldg)
    inner_skip = diorama_poly.buffer(-2.0)
    shapely.prepare(inner_skip)
    rx0, ry0, rx1, ry1 = ring_bldg.bounds

    seen_ids = set()
    buildings = []
    footprints: list[Polygon] = []

    def clear_building_elem(el) -> None:
        parent = el.getparent()
        el.clear()
        if parent is not None:
            gp = parent.getparent()
            if gp is not None:
                while parent.getprevious() is not None:
                    del gp[0]

    for sheet in ("1091-43", "1111-21"):
        zpath = RAW_CACHE_DIR / f"swissbuildings3d_{sheet}.citygml.zip"
        if not zpath.exists():
            continue
        with zipfile.ZipFile(zpath) as zf:
            with zf.open(zf.namelist()[0]) as fp:
                for _, elem in etree.iterparse(fp, events=("end",), tag=ns_bldg + "Building"):
                    gml_id = elem.get(ns_gml + "id") or ""
                    if gml_id in seen_ids:
                        clear_building_elem(elem)
                        continue

                    first_pos = elem.find(".//" + ns_gml + "posList")
                    if first_pos is None or not first_pos.text:
                        clear_building_elem(elem)
                        continue
                    fvals = [float(v) for v in first_pos.text.split()[:3]]
                    if not (rx0 - 40 <= fvals[0] <= rx1 + 40 and ry0 - 40 <= fvals[1] <= ry1 + 40):
                        clear_building_elem(elem)
                        continue

                    objektart = ""
                    for sa in elem.findall(".//" + ns_gen + "stringAttribute"):
                        if sa.get("name") == "OBJEKTART":
                            objektart = sa.findtext(ns_gen + "value") or ""
                            break
                    if objektart == "Unterirdisches Gebaeude":
                        clear_building_elem(elem)
                        continue

                    raw_rings = []
                    all_pts = []
                    for st_code, st_tag in ((0, "WallSurface"), (1, "RoofSurface")):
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
                                raw_rings.append((st_code, pts))
                                all_pts.append(pts)

                    clear_building_elem(elem)
                    if not raw_rings:
                        continue

                    pts_all = np.vstack(all_pts)
                    cx = float(pts_all[:, 0].mean())
                    cy = float(pts_all[:, 1].mean())
                    cpt = Point(cx, cy)
                    if not ring_bldg.contains(cpt) or inner_skip.contains(cpt):
                        continue

                    emin, emax = float(pts_all[:, 0].min()), float(pts_all[:, 0].max())
                    nmin, nmax = float(pts_all[:, 1].min()), float(pts_all[:, 1].max())
                    if (emax - emin) * (nmax - nmin) < 20.0:
                        continue

                    zmin = float(pts_all[:, 2].min())
                    zmax = float(pts_all[:, 2].max())
                    wall_tops = [float(p[:, 2].max()) for st, p in raw_rings if st == 0]
                    z_eave = float(np.median(wall_tops)) if wall_tops else zmax
                    up_px = int(round(max(2.5, z_eave - zmin) * lift))

                    # Ground footprint convex hull (for shadow + tree collision)
                    base_pts = pts_all[pts_all[:, 2] <= zmin + max(2.2, 0.35 * (z_eave - zmin)), :2]
                    if len(base_pts) < 3:
                        base_pts = pts_all[:, :2]
                    hull = MultiPoint(base_pts).convex_hull
                    if hull.geom_type != "Polygon" or hull.area < 14.0:
                        continue
                    hull = shapely.geometry.polygon.orient(shapely.simplify(hull, 0.6))
                    if hull.geom_type != "Polygon":
                        continue

                    seen_ids.add(gml_id)
                    he, hn = np.asarray(hull.exterior.coords)[:-1].T
                    foot_xy, _ = gr.project_3d(he, hn, np.full_like(he, zmin))
                    if len(foot_xy) < 3:
                        continue

                    plane_clusters = []  # [ft, ne, nn, nz, plane_d, [(poly2d, area2d, depth, lit_f), ...]]
                    roof_area_total = 0.0
                    roof_area_flat = 0.0
                    all_xy_list = [foot_xy]
                    roof_xy_list = []

                    for st_code, pts in raw_rings:
                        # Newell's method for robust polygon normal
                        nxt = np.roll(pts, -1, axis=0)
                        ne = float(np.sum((pts[:, 1] - nxt[:, 1]) * (pts[:, 2] + nxt[:, 2])))
                        nn = float(np.sum((pts[:, 2] - nxt[:, 2]) * (pts[:, 0] + nxt[:, 0])))
                        nz = float(np.sum((pts[:, 0] - nxt[:, 0]) * (pts[:, 1] + nxt[:, 1])))
                        nlen = math.sqrt(ne * ne + nn * nn + nz * nz)
                        if nlen < 1e-4:
                            continue
                        ne, nn, nz = ne / nlen, nn / nlen, nz / nlen

                        if st_code == 1:
                            if nz < 0.0:
                                ne, nn, nz = -ne, -nn, -nz
                            area_3d = 0.5 * nlen
                            roof_area_total += area_3d
                            if nz > 0.96:
                                roof_area_flat += area_3d
                            # Cull steep rear-facing roof slopes hidden behind ridge
                            if ne * view_e * 0.866 + nn * view_n * 0.866 + nz * 0.5 / 1.16 < -0.02:
                                continue
                        else:
                            # Orient wall normal outward from building centroid
                            pm = pts.mean(axis=0)
                            if (pm[0] - cx) * ne + (pm[1] - cy) * nn < 0.0:
                                ne, nn, nz = -ne, -nn, -nz
                            # Back-face cull away-facing walls
                            if ne * view_e + nn * view_n < -0.04:
                                continue

                        xy, fd = gr.project_3d(pts[:, 0], pts[:, 1], pts[:, 2])
                        area2d = ring_area_2d(xy)
                        if area2d < 1.5:
                            continue
                        poly2d = Polygon(xy)
                        if not poly2d.is_valid:
                            poly2d = poly2d.buffer(0)
                        if poly2d.is_empty or poly2d.area < 1.5:
                            continue
                        all_xy_list.append(xy)
                        if st_code == 1:
                            roof_xy_list.append(xy)
                        ft = 0 if st_code == 0 else (2 if nz > 0.96 else 1)
                        dot_sun = max(0.0, ne * sun_e + nn * sun_n + nz * sun_z)
                        lit_f = min(1.0, max(0.0, 0.22 + 0.78 * dot_sun)) * 100.0
                        plane_d = ne * (pts[0, 0] - cx) + nn * (pts[0, 1] - cy) + nz * (pts[0, 2] - zmin)
                        d_mean = float(fd.mean())

                        matched = False
                        for cl in plane_clusters:
                            if cl[0] == ft and (cl[1] * ne + cl[2] * nn + cl[3] * nz) > 0.985 and abs(cl[4] - plane_d) < 0.65:
                                cl[5].append((poly2d, area2d, d_mean, lit_f))
                                matched = True
                                break
                        if not matched:
                            plane_clusters.append([ft, ne, nn, nz, plane_d, [(poly2d, area2d, d_mean, lit_f)]])

                    if not plane_clusters:
                        continue
                    all_xy = np.vstack(all_xy_list)
                    if not seen(all_xy):
                        continue
                    if covered(all_xy).all():
                        continue
                    if roof_xy_list:
                        roof_xy = np.vstack(roof_xy_list)
                        if covered(roof_xy).any() and not covered(foot_xy).all():
                            continue
                    elif covered(foot_xy - [0, up_px]).any() and not covered(foot_xy).all():
                        continue

                    faces = []
                    for ft, _, _, _, _, items in plane_clusters:
                        if len(items) == 1:
                            p0, _, d_mean, lit_f = items[0]
                            for mp in polygons(p0):
                                mp = shapely.geometry.polygon.orient(shapely.simplify(mp, 1.1))
                                if mp.geom_type != "Polygon" or mp.area < 18.0:
                                    continue
                                fcoords = flat(np.asarray(mp.exterior.coords)[:-1])
                                if len(fcoords) >= 6:
                                    faces.append((d_mean, ft, [ft, int(round(lit_f)), *fcoords]))
                        else:
                            merged = unary_union([p.buffer(0.35, join_style=2) for p, _, _, _ in items]).buffer(-0.35, join_style=2)
                            for mp in polygons(merged):
                                mp = shapely.geometry.polygon.orient(shapely.simplify(mp, 1.2))
                                if mp.geom_type != "Polygon" or mp.area < 22.0:
                                    continue
                                mbuf = mp.buffer(1.2)
                                wsum = 0.0
                                dsum = 0.0
                                lsum = 0.0
                                for p_item, a_item, d_item, l_item in items:
                                    if mbuf.contains(p_item.representative_point()):
                                        wsum += a_item
                                        dsum += a_item * d_item
                                        lsum += a_item * l_item
                                if wsum <= 0.0:
                                    wsum = sum(it[1] for it in items)
                                    dsum = sum(it[1] * it[2] for it in items)
                                    lsum = sum(it[1] * it[3] for it in items)
                                fcoords = flat(np.asarray(mp.exterior.coords)[:-1])
                                if len(fcoords) >= 6:
                                    faces.append((dsum / wsum, ft, [ft, int(round(lsum / wsum)), *fcoords]))

                    if not faces:
                        continue

                    # Sort faces far-to-near (walls slightly before roofs at same depth)
                    faces.sort(key=lambda t: (-t[0], 0 if t[1] == 0 else 1))
                    is_flat = roof_area_total > 0 and (roof_area_flat > 0.65 * roof_area_total)
                    rgb = ortho.sample_median(cx, cy, half_px=4)
                    rpal = classify_roof_palette(rgb, is_flat, cx, cy)
                    wpal = classify_wall_palette(cx, cy, is_flat)
                    bdepth = gr.depth(cx, cy, zmin)
                    buildings.append((bdepth, [round(bdepth), rpal, wpal, up_px, flat(foot_xy), [f[2] for f in faces]]))
                    footprints.append(hull)

    buildings.sort(key=lambda t: -t[0])
    print(f"[surround] LOD2 buildings: {len(buildings)}, total faces: {sum(len(b[1][5]) for b in buildings)}")
    return [b[1] for b in buildings], footprints


def extract_trees(
    gr: Ground,
    layers: dict,
    ring_bldg: Polygon,
    diorama_poly: Polygon,
    wood,
    lake,
    road_curb,
    built_polys: list[Polygon],
    covered,
    ortho: OrthoSampler,
) -> list[int]:
    """Combine cached 2 m LiDAR canopy peaks (CHM >= 3.2 m) with MVT wood trees outside LiDAR tiles."""
    rng = np.random.default_rng(135)
    lidar_spots = []
    lidar_covered_boxes = []

    for e_km in (2682, 2683, 2684):
        for n_km in (1240, 1241, 1242, 1243):
            p_dem = RAW_CACHE_DIR / "alti3d" / f"{e_km}-{n_km}.tif"
            p_dsm = RAW_CACHE_DIR / "surface3d" / f"{e_km}-{n_km}.tif"
            if not (p_dem.exists() and p_dsm.exists()):
                continue
            with rasterio.open(p_dem) as sd, rasterio.open(p_dsm) as ss:
                dem = sd.read(1, out_shape=(500, 500), resampling=Resampling.bilinear)
                dsm = ss.read(1, out_shape=(500, 500), resampling=Resampling.bilinear)
            valid = (dem > 300.0) & (dsm > 300.0)
            chm = np.where(valid, np.clip(dsm - dem, 0.0, 36.0), 0.0).astype(np.float32)
            chm_s = ndi.gaussian_filter(chm, 0.7)
            peaks = (ndi.maximum_filter(chm_s, size=4) == chm_s) & (chm_s >= 3.2) & valid
            rr, cc = np.nonzero(peaks)
            if len(rr):
                ee = e_km * 1000.0 + (cc + 0.5) * 2.0 + rng.uniform(-0.55, 0.55, len(rr))
                nn = (n_km + 1) * 1000.0 - (rr + 0.5) * 2.0 + rng.uniform(-0.55, 0.55, len(rr))
                rad = np.clip(1.4 + 0.16 * chm_s[rr, cc], 1.9, 5.2)
                lidar_spots.append(np.column_stack([ee, nn, rad]))
            lidar_covered_boxes.append(box(e_km * 1000.0, n_km * 1000.0, (e_km + 1) * 1000.0, (n_km + 1) * 1000.0))

    lidar_union = unary_union(lidar_covered_boxes) if lidar_covered_boxes else Polygon()
    shapely.prepare(lidar_union)

    mvt_spots = []
    for g, _ in layers.get("landcover_pt", []):
        for q in getattr(g, "geoms", [g]):
            if not lidar_union.contains(q):
                mvt_spots.append((q.x, q.y, float(rng.uniform(2.2, 3.8))))

    e0, n0, e1, n1 = ring_bldg.bounds
    ge, gn = np.meshgrid(np.arange(e0, e1, 9.0), np.arange(n0, n1, 7.8))
    ge[1::2] += 4.5
    ge += rng.uniform(-2.2, 2.2, ge.shape)
    gn += rng.uniform(-2.2, 2.2, gn.shape)
    shapely.prepare(wood)
    inside = shapely.contains_xy(wood, ge.ravel(), gn.ravel()) & ~shapely.contains_xy(lidar_union, ge.ravel(), gn.ravel())
    if inside.any():
        ew, nw = ge.ravel()[inside], gn.ravel()[inside]
        rad_w = rng.uniform(2.6, 4.4, len(ew))
        mvt_spots += list(zip(ew.tolist(), nw.tolist(), rad_w.tolist()))

    parts = list(lidar_spots)
    if mvt_spots:
        parts.append(np.asarray(mvt_spots, dtype=np.float64))
    if not parts:
        return []
    spots = np.vstack(parts)

    built_buf = unary_union([b.buffer(1.2) for b in built_polys]) if built_polys else Polygon()
    blocked = unary_union([road_curb.buffer(0.8), diorama_poly.buffer(-0.5), lake, built_buf])
    shapely.prepare(ring_bldg)
    shapely.prepare(blocked)
    ok = shapely.contains_xy(ring_bldg, spots[:, 0], spots[:, 1]) & ~shapely.contains_xy(blocked, spots[:, 0], spots[:, 1])
    spots = spots[ok]

    # Sample species from SWISSIMAGE where available (0..2 deciduous, 3 copper beech, 4 spruce conifer)
    lift = gr.cam.z_exag * math.sqrt(3) / 2 / gr.cam.mpp
    z = gr.height(spots[:, 0], spots[:, 1])
    foot = gr.project(spots[:, 0], spots[:, 1])
    rad_px = np.clip(np.round(spots[:, 2] / gr.cam.mpp), 3, 60).astype(int)
    top = foot - np.column_stack([np.zeros(len(foot)), spots[:, 2] * 2.8 * lift])
    in_view = (foot[:, 0] > VIEW[0]) & (foot[:, 0] < VIEW[2]) & (foot[:, 1] > VIEW[1]) & (top[:, 1] < VIEW[3])
    in_view &= ~(covered(top) & ~covered(foot))

    _, _, away = gr.cam.project(spots[:, 0], spots[:, 1], z)
    order = np.argsort(-away)
    order = order[in_view[order]]

    sp_arr = np.empty(len(order), dtype=np.int32)
    for idx_o, si in enumerate(order):
        ee, nn = float(spots[si, 0]), float(spots[si, 1])
        rgb = ortho.sample_median(ee, nn, half_px=3)
        h = ((int(ee) * 374761393) ^ (int(nn) * 668265263)) & 0xFFFFFFFF
        if rgb is not None:
            r, g, b = rgb
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            if r > g * 1.15 and r > b * 1.15 and lum < 110:
                sp = 3
            elif g > r + 3 and b > r - 6 and lum < 84:
                sp = 4
            else:
                sp = h % 3
        else:
            p = h % 100
            sp = 4 if p < 22 else (3 if p < 26 else (h >> 8) % 3)
        sp_arr[idx_o] = sp

    packed = rad_px[order] * 8 + sp_arr
    rows = np.column_stack([foot[order], packed, away[order]]).round().astype(int)
    print(f"[surround] Trees: {len(rows)} (LiDAR tiles={len(lidar_covered_boxes)}, conifers={int((sp_arr == 4).sum())}, beech={int((sp_arr == 3).sum())})")
    return np.column_stack([
        np.diff(rows[:, 0], prepend=0),
        np.diff(rows[:, 1], prepend=0),
        rows[:, 2],
        np.diff(rows[:, 3], prepend=0),
    ]).ravel().tolist()


def extract_border(gr: Ground, kpoly: Polygon, lake: Polygon) -> dict:
    """Official Kilchberg land municipal border at true terrain elevation, classified against depth maps."""
    lines_fn = lambda g: [q for q in getattr(g, "geoms", [g]) if q.geom_type == "LineString"]
    main_poly = max(kpoly.geoms, key=lambda g: g.area) if hasattr(kpoly, "geoms") else kpoly
    land_geom = main_poly.exterior.difference(lake.buffer(3.5))
    land_lines = [q for q in lines_fn(linemerge(lines_fn(land_geom))) if q.length > 20.0]

    out: dict = {"leaf": {"open": [], "under": []}, "bare": {"open": [], "under": []}, "water": []}
    depth_maps = {}
    for key, fname in (("leaf", "kilchberg_depth.png"), ("bare", "kilchberg_depth_bare.png")):
        p = ASSETS / fname
        if p.exists():
            depth_maps[key] = np.asarray(Image.open(p))

    for ls in land_lines:
        seg = shapely.segmentize(ls, 1.5)
        coords = np.asarray(seg.coords)
        if len(coords) < 3:
            continue
        e, n = coords[:, 0], coords[:, 1]
        z = gr.height(e, n, fine=True)
        x, y, d = gr.cam.project(e, n, z + 0.15)
        xy = np.column_stack([x + gr.sx, y + gr.sy])
        g_d16 = np.round((d - (-2400.0)) / 4800.0 * 65535.0).astype(np.int32)

        for key in ("leaf", "bare"):
            dm = depth_maps.get(key)
            if dm is None:
                out[key]["open"].append(flat(xy))
                continue
            dx = np.clip((xy[:, 0] / 4.0).astype(np.int32), 0, dm.shape[1] - 1)
            dy = np.clip((xy[:, 1] / 4.0).astype(np.int32), 0, dm.shape[0] - 1)
            b_occ = dm[dy, dx, 2] == 255
            d16 = (dm[dy, dx, 0].astype(np.int32) << 8) | dm[dy, dx, 1].astype(np.int32)
            occ = b_occ & (d16 < g_d16 - 38)
            occ = ndi.binary_closing(ndi.binary_opening(occ, np.ones(3)), np.ones(3))
            # Split into contiguous runs with 1-point overlap so strokes join cleanly
            i = 0
            N = len(occ)
            while i < N - 1:
                state = bool(occ[i])
                j = i + 1
                while j < N and bool(occ[j]) == state:
                    j += 1
                end = min(N, j + 1)
                if end - i >= 3:
                    bucket = "under" if state else "open"
                    run = flat(xy[i:end])
                    if len(run) >= 6:
                        out[key][bucket].append(run)
                i = j

    # Two short 65 m offshore endpoint ticks at Horn (north) and Sulzergut (south)
    nx_off, ny_off = 0.9063, 0.4226
    for s_e, s_n in ((2683545.0, 1243312.0), (2684468.0, 1241001.0)):
        ee = np.linspace(s_e, s_e + 65.0 * nx_off, 8)
        nn = np.linspace(s_n, s_n + 65.0 * ny_off, 8)
        xy = gr.project(ee, nn, LAKE_Z)
        out["water"].append(flat(xy))

    print(
        f"[surround] border leaf: open={len(out['leaf']['open'])}, under={len(out['leaf']['under'])}; "
        f"bare: open={len(out['bare']['open'])}, under={len(out['bare']['under'])}; water={len(out['water'])}"
    )
    return out


def main() -> None:
    fetch()
    gr = Ground()
    layers = read_layers()
    town = shapely.make_valid(shape(json.loads((RAW_CACHE_DIR / "kilchberg_boundary_2056.geojson").read_text())["geometry"]))
    lake = unary_union([g for g, p in layers["water"] if p.get("class") == "lake"]).buffer(0.3).intersection(box(*AREA))
    diorama_poly = build_diorama_polygon(town, lake)
    hidden = diorama_poly.buffer(-30)
    cover = np.asarray(Image.open(ASSETS / "kilchberg_surface.png")) > 0

    def covered(p) -> np.ndarray:
        c, r = (p[:, 0] / 8).astype(int), (p[:, 1] / 8).astype(int)
        ok = (c >= 0) & (r >= 0) & (c < cover.shape[1]) & (r < cover.shape[0])
        out_m = np.zeros(len(p), bool)
        out_m[ok] = cover[r[ok], c[ok]]
        return out_m

    def seen(p) -> bool:
        return p[:, 0].max() > VIEW[0] and p[:, 0].min() < VIEW[2] and p[:, 1].max() > VIEW[1] and p[:, 1].min() < VIEW[3]

    def areas(g, z=None, step=12.0) -> list:
        rings = []
        for p in in_cells(g):
            p = shapely.geometry.polygon.orient(shapely.segmentize(p, step))
            for ring in (p.exterior, *p.interiors):
                q = gr.project(*np.asarray(ring.coords)[:-1].T, z)
                if len(q) > 2 and seen(q):
                    rings.append(flat(q))
        return rings

    out: dict = {"view": [round(v) for v in VIEW]}
    sheet = relief(gr, layers, lake, cover)
    out["light_path"] = {**LIGHT_PATH, "size": [W, H]}
    out["lake_colours"] = {k: v for k in ("day", "sunset", "night") if (v := lake_colours(sheet, cover, k))}
    del sheet
    gc.collect()

    cellars = []
    inner = diorama_poly.buffer(-3)
    outside = lambda e, n: ~shapely.contains_xy(inner, e, n)
    for g, _ in layers.get("building", []):
        if not g.intersects(diorama_poly) or inner.contains(g):
            continue
        for q in polygons(g):
            e, n = np.asarray(shapely.segmentize(shapely.geometry.polygon.orient(q), 1.0).exterior.coords).T
            p = gr.project(e, n)
            out_ = outside(e, n)
            for i in range(len(p) - 1):
                if out_[i] and out_[i + 1] and p[i + 1, 0] - p[i, 0] > 0:
                    cellars.append(np.array([p[i] + [-1, 0], p[i + 1] + [1, 0], p[i + 1] + [1, 110], p[i] + [-1, 110]]))
    print(f"[surround] {len(cellars)} strips of cellar wall")

    for name, key in (("class", "leaf"), ("class_bare", "bare")):
        shapes = outline_of_model(name, cellars)
        if shapes:
            out.setdefault("outline", {})[key] = shapes
            print(f"[surround] {name} outline: {len(shapes['full'])} squares, {sum(map(len, shapes['parts'])) // 2} pts")

    out["lake"] = areas(shapely.simplify(lake, 0.5), LAKE_Z)
    lines = lambda g: [q for q in getattr(g, "geoms", [g]) if q.geom_type == "LineString"]
    shore = shapely.simplify(lake.boundary.difference(box(*AREA).boundary.buffer(1)).difference(hidden), 0.6)
    out["shore"] = [flat(p) for p in (gr.project(*np.asarray(q.coords).T, LAKE_Z) for q in lines(linemerge(lines(shore)))) if seen(p)]

    wood = unary_union([g for g, p in layers.get("landcover", []) if p.get("class") == "wood" and g.area > 300])
    out["wood"] = areas(shapely.simplify(wood.buffer(3).buffer(-3), 1.5).difference(hidden).difference(lake))

    park_parts = [
        g for g, p in layers.get("landcover", [])
        if p.get("subclass") in ("park", "orchard", "vineyard", "plant_nursery") and g.area > 120
    ] + [
        g for g, p in layers.get("landuse", [])
        if p.get("class") in ("cemetery", "school", "hospital", "pitch") and g.area > 150
    ]
    if park_parts:
        park_u = shapely.simplify(unary_union(park_parts), 1.5).difference(hidden).difference(lake).difference(wood)
        out["park"] = areas(park_u)
    else:
        out["park"] = []

    ring_bldg = town.buffer(1120)
    near_mark = town.buffer(950)
    near_path = town.buffer(650)
    roads, curbs, marks, paths, rail_beds, rails = [], [], [], [], [], []
    for g, p in layers.get("transportation", []):
        if p.get("brunnel") == "tunnel":
            continue
        kind = p.get("class")
        if kind == "rail":
            rail_beds.append(g.buffer(2.4, cap_style="flat"))
            rails.append(g.buffer(1.1, cap_style="flat"))
        elif kind in WIDTH:
            if kind in MARK_CLASSES or g.intersects(ring_bldg):
                roads.append(g.buffer(WIDTH[kind] / 2))
            if kind in CURB_CLASSES and g.intersects(ring_bldg):
                curbs.append(g.buffer(WIDTH[kind] / 2 + 1.35))
            if kind in MARK_CLASSES and g.intersects(near_mark):
                clipped = g.difference(hidden).intersection(near_mark)
                for q in lines(clipped):
                    if q.length > 16:
                        marks.append(q)
            if kind in PATH_CLASSES and g.intersects(near_path):
                paths.append(g.buffer(1.15))

    road = shapely.simplify(unary_union(roads), 0.35).difference(hidden)
    road_curb = shapely.simplify(unary_union(curbs + roads), 0.45).difference(hidden)
    out["road_curb"] = areas(road_curb)
    out["road"] = areas(road)
    out["road_mark"] = [
        flat(p) for p in (
            gr.project(*np.asarray(shapely.segmentize(q, 8.0).coords).T)
            for q in lines(linemerge(marks)) if q.length > 16
        ) if seen(p)
    ]
    out["path"] = areas(shapely.simplify(unary_union(paths), 0.5).difference(hidden).difference(road)) if paths else []
    out["rail_bed"] = areas(shapely.simplify(unary_union(rail_beds), 0.25).difference(hidden)) if rail_beds else []
    out["rail"] = areas(shapely.simplify(unary_union(rails), 0.2).difference(hidden)) if rails else []

    # Blueprint contours removed for seamless diorama appearance
    out["contour"] = []
    out["contour50"] = []

    ortho = OrthoSampler(RAW_CACHE_DIR / "swissimage")
    try:
        out["buildings"], built_polys = extract_lod2_buildings(gr, ring_bldg, diorama_poly, covered, seen, ortho)
        out["trees"] = extract_trees(gr, layers, ring_bldg, diorama_poly, wood, lake, road_curb, built_polys, covered, ortho)
    finally:
        ortho.close()

    # Streetlamps along roads outside Kilchberg for evening/night glow
    lamps = []
    for g, p in layers.get("transportation", []):
        if p.get("class") in ("primary", "secondary", "tertiary", "minor") and p.get("brunnel") != "tunnel":
            for q in lines(g):
                lamps += [q.interpolate(d) for d in np.arange(18, q.length, 40)]
    lamps_arr = np.array([(pt.x, pt.y) for pt in lamps])
    keep = shapely.contains_xy(ring_bldg, *lamps_arr.T) & ~shapely.contains_xy(diorama_poly.buffer(4), *lamps_arr.T)
    q = gr.project(*lamps_arr[keep].T).round().astype(int)
    q = q[(q[:, 0] > VIEW[0]) & (q[:, 0] < VIEW[2]) & (q[:, 1] > VIEW[1]) & (q[:, 1] < VIEW[3])]
    q = q[np.lexsort(q.T)]
    out["lamps"] = np.diff(q, axis=0, prepend=[[0, 0]]).ravel().tolist()

    # Neighbouring town & lake labels positioned comfortably within the visible pre-blackout zone (~380-580m out)
    names = [
        ("RÜSCHLIKON", 2684160, 1240020),
        ("ADLISWIL", 2682320, 1241260),
        ("WOLLISHOFEN", 2683060, 1243720),
        ("ZÜRICHSEE", 2685240, 1241980),
    ]
    out["names"] = [[t, *np.round(gr.project([e], [n])[0]).astype(int).tolist()] for t, e, n in names]

    del layers, wood, road, road_curb, built_polys
    gc.collect()

    # Municipal border (depth-classified against leaf & bare depth maps + short lake endpoint ticks)
    out["border"] = extract_border(gr, town, lake)

    DATA.mkdir(parents=True, exist_ok=True)
    path = DATA / "kilchberg_surroundings.json"
    path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    gc.collect()
    print({k: (len(v) if isinstance(v, (list, dict)) else v) for k, v in out.items()}, f"{path.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
