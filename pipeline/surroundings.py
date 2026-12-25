"""The neighbouring towns around the model: plain blocks on real terrain, as in an architect's model.

    python -m pipeline.surroundings        # after render_tiles finish; writes docs/data/kilchberg_surroundings.json
                                           # and docs/assets/surroundings_relief.webp

Source: swisstopo vector tiles (buildings with heights, streets, railway, water, forest, contours) and swissALTI3D at 2 m.
Everything is projected with the camera of the model and at its true height, so streets, rails and the shore arrive at the
border of Kilchberg exactly where the model takes them over. The app draws the shapes around the model (js/render/
surroundings.js) and cuts the model's own outline out of them.
"""

from __future__ import annotations

import json
import math
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import mapbox_vector_tile
import numpy as np
import rasterio
import rasterio.features
import requests
import shapely
from PIL import Image
from pyproj import Transformer
from scipy import ndimage as ndi
from scipy.interpolate import LinearNDInterpolator
from shapely.geometry import box, shape
from shapely.ops import linemerge, unary_union

from .config import DOCS_DIR, RAW_CACHE_DIR, IsometricCamera
from .pixel_shader import LIGHT_PATH, light_path
from .render_tiles import WORK

DATA = Path(os.environ.get("KILCHBERG_DATA_DIR", DOCS_DIR / "data"))
ASSETS = Path(os.environ.get("KILCHBERG_ASSETS_DIR", DOCS_DIR / "assets"))
CACHE = RAW_CACHE_DIR / "around"
AREA = (2680600, 1238700, 2687000, 1245100)                           # LV95 box that can come into view
W, H = 27971, 12293
VIEW = (-0.40 * W, -0.50 * H, 1.40 * W, 1.50 * H)                     # the same in pixels of the picture
LAKE_Z = 405.95
RELIEF = 32                                                           # picture pixels per pixel of the relief
CELL = 1024                                                           # the outline of the model comes in squares of this size
DEEP = 40.0                                                           # metres; the water keeps its colour below
AGENT = {"User-Agent": "pixel-diorama/1.0"}
WIDTH = {"motorway": 10.5, "primary": 8.0, "secondary": 7.0, "tertiary": 6.0, "minor": 4.8, "service": 4.0, "track": 2.6}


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
    """Terrain at 2 m and the camera of the model."""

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
        self.z = np.maximum(z, LAKE_Z)
        self.cam = IsometricCamera(mpp=0.11)
        cfg = json.loads((DOCS_DIR / "data" / "kilchberg_interactive.json").read_text())
        assert (cfg["canvas_width"], cfg["canvas_height"]) == (W, H)
        from .pixel_shader import SceneData, compute_full_canvas_geometry

        g = compute_full_canvas_geometry(SceneData(), self.cam, None, True)
        self.sx, self.sy = float(g[5]), float(g[6])

    def height(self, e, n):
        e0, _, _, n1 = AREA
        return ndi.map_coordinates(self.z, [(n1 - np.asarray(n)) / 2 - 0.5, (np.asarray(e) - e0) / 2 - 0.5], order=1, mode="nearest")

    def project(self, e, n, z=None):
        e, n = np.asarray(e, float), np.asarray(n, float)
        x, y, _ = self.cam.project(e, n, self.height(e, n) if z is None else np.full(e.shape, z))
        return np.column_stack([x + self.sx, y + self.sy])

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
            if name not in ("building", "transportation", "water", "bathymetry", "landcover", "landcover_pt", "contour_line"):
                continue
            for q in layer["features"]:
                g = shape(q["geometry"])
                if name == "building":                                # whole, from the tile that holds its middle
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


def outline_of_model(name: str, cellars: list[np.ndarray]) -> dict | None:
    """What the pictures show, as shapes: squares that lie wholly inside, and pieces with the silhouette as their edge.

    cellars: strips of the picture below the ground line of houses on the border; their walls go down to the cut earth there.
    """
    folder, half = WORK / "half" / name, 2
    files = [(c, r, folder / f"{c}_{r}.npy") for r in range(math.ceil(H / 1024)) for c in range(math.ceil(W / 1024))]
    if not all(f.exists() for _, _, f in files):
        return None
    mask = np.zeros((H // half + 1, W // half + 1), np.uint8)
    below = rasterio.features.rasterize([(shapely.Polygon(q / half), 1) for q in cellars], out_shape=mask.shape, dtype=np.uint8)
    for c, r, f in files:
        a = np.load(f, mmap_mode="r")[..., 0]
        b = below[r * 512 : (r + 1) * 512, c * 512 : (c + 1) * 512]
        a = a[: b.shape[0], : b.shape[1]]
        a = (a > 0) & ~((b[: a.shape[0], : a.shape[1]] > 0) & (a == 42))
        a = a[: mask.shape[0] - r * 512, : mask.shape[1] - c * 512]
        mask[r * 512 : r * 512 + a.shape[0], c * 512 : c * 512 + a.shape[1]] = a
    mask = (ndi.uniform_filter(mask.astype(np.float32), 3) > 0.5).astype(np.uint8)
    model = [shape(g) for g, v in rasterio.features.shapes(mask, mask > 0) if v]
    model = max(model, key=lambda g: g.area)
    model = shapely.Polygon(model.exterior)                           # the model has no holes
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


def flat(p: np.ndarray) -> list[int]:
    """x, y, then steps; whole pixels."""
    p = np.round(p).astype(int)
    keep = np.r_[True, (np.diff(p, axis=0) != 0).any(1)]
    p = p[keep]
    return np.vstack([p[:1], np.diff(p, axis=0)]).ravel().tolist()


def relief(gr: Ground, layers: dict, lake, cover: np.ndarray) -> np.ndarray:
    """Three grey pictures in one, below each other: light on the terrain, depth of the lake, nearness to the model."""
    z = ndi.gaussian_filter(gr.z, 5)
    dy, dx = np.gradient(z, 2.0)
    normal = np.dstack([-dx * 2.0, dy * 2.0, np.ones_like(z)])
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    sun = np.array([0.35, 0.55, 0.76]); sun /= np.linalg.norm(sun)
    light = (normal @ sun)[::8, ::8]
    rr, cc = np.mgrid[0 : gr.z.shape[0] : 8, 0 : gr.z.shape[1] : 8]
    p = gr.project(AREA[0] + cc.ravel() * 2 + 1, AREA[3] - rr.ravel() * 2 - 1)
    gx, gy = np.meshgrid(np.arange(VIEW[0] + RELIEF / 2, VIEW[2], RELIEF), np.arange(VIEW[1] + RELIEF / 2, VIEW[3], RELIEF))
    lit = LinearNDInterpolator(p, light.ravel(), fill_value=float(sun[2]))(gx, gy)
    lit = np.clip(128 + (ndi.gaussian_filter(lit, 1.5) - sun[2]) * 300, 0, 255)

    res = 4                                                           # the depth, by the same rule as in extract_scene
    e0, n0, e1, n1 = AREA
    size2 = ((n1 - n0) // res, (e1 - e0) // res)
    tfm = rasterio.transform.from_origin(e0, n1, res, res)
    burn = lambda g: rasterio.features.rasterize([(g, 1)], out_shape=size2, transform=tfm, dtype=np.uint8) > 0
    wet = burn(lake)
    off = ndi.distance_transform_edt(wet) * res
    deep = np.where(wet, np.minimum(125.0, 0.14 * off + 0.00022 * off**2), 0)
    for g, p in layers["bathymetry"]:
        d = abs(float(p.get("lake_depth", 0)))
        if d > 0:
            m = burn(g) & wet
            deep[m] = np.maximum(deep[m], d)
    deep = ndi.gaussian_filter(deep, 1.0)
    e, n = gr.unproject(gx, gy, LAKE_Z)
    deep = ndi.map_coordinates(deep, [(n1 - n) / res - 0.5, (e - e0) / res - 0.5], order=1, mode="nearest")
    deep = np.sqrt(np.clip(deep / DEEP, 0, 1)) * 255

    c, r = np.clip(gx / 8, 0, cover.shape[1] - 1).astype(int), np.clip(gy / 8, 0, cover.shape[0] - 1).astype(int)
    on = cover[r, c] & (gx > 0) & (gx < W) & (gy > 0) & (gy < H)
    far = ndi.distance_transform_edt(~on, sampling=(2 * RELIEF * 0.11, RELIEF * 0.11))
    edge = np.minimum.reduce([(gx - VIEW[0] - 90) / 5600, (VIEW[2] - gx - 90) / 5600, (gy - VIEW[1] - 90) / 3600, (VIEW[3] - gy - 90) / 3600])
    ease = lambda t: (lambda q: q * q * (3 - 2 * q))(np.clip(t, 0, 1))
    near = ease(1 - (far - 60) / 1700) * ease(edge)
    sheet = np.vstack([lit, deep, near * 255]).round().astype(np.uint8)
    Image.fromarray(np.dstack([sheet] * 3)).save(ASSETS / "surroundings_relief.webp", quality=88, method=6)
    print("relief", sheet.shape, (ASSETS / "surroundings_relief.webp").stat().st_size // 1000, "KB")
    return sheet


def lake_colours(sheet: np.ndarray, cover: np.ndarray, preset: str) -> list | None:
    """Colour of the painted lake at 17 depths, so that the water outside the model has the same."""
    path = ASSETS / f"diorama_{preset}.webp"
    if not path.exists():
        return None
    h = sheet.shape[0] // 3
    pic = np.asarray(Image.open(path).convert("RGB"))[::2, ::2].astype(np.float32)
    s = W / pic.shape[1]
    y, x = np.mgrid[0 : pic.shape[0], 0 : pic.shape[1]] * s
    if preset in LIGHT_PATH["sheen"]:                                 # the path of light is laid on it separately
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
    first = np.flatnonzero(ok)[:3]                                    # towards the shore the ramp goes on as it is
    slope = (known[first[0]] - known[first[-1]]) / (first[-1] - first[0])
    for i in range(first[0]):
        known[i] = known[first[0]] + slope * (first[0] - i) * 0.8
    for k in range(3):
        known[:, k] = np.interp(stops, stops[~np.isnan(known[:, k])], known[~np.isnan(known[:, k]), k])
    return np.clip(known, 0, 255).round().astype(int).tolist()


def main() -> None:
    fetch()
    gr = Ground()
    layers = read_layers()
    town = shapely.make_valid(shape(json.loads((RAW_CACHE_DIR / "kilchberg_boundary_2056.geojson").read_text())["geometry"]))
    hidden = town.buffer(-30)                                         # what surely lies under the model
    cover = np.asarray(Image.open(ASSETS / "kilchberg_surface.png")) > 0

    def covered(p) -> np.ndarray:
        c, r = (p[:, 0] / 8).astype(int), (p[:, 1] / 8).astype(int)
        ok = (c >= 0) & (r >= 0) & (c < cover.shape[1]) & (r < cover.shape[0])
        out = np.zeros(len(p), bool)
        out[ok] = cover[r[ok], c[ok]]
        return out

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

    cellars = []
    inner = town.buffer(-3)
    outside = lambda e, n: ~shapely.contains_xy(inner, e, n)
    for g, _ in layers["building"]:
        if not g.intersects(town) or inner.contains(g):
            continue
        for q in polygons(g):
            e, n = np.asarray(shapely.segmentize(shapely.geometry.polygon.orient(q), 1.0).exterior.coords).T
            p = gr.project(e, n)
            out_ = outside(e, n)
            for i in range(len(p) - 1):
                if out_[i] and out_[i + 1] and p[i + 1, 0] - p[i, 0] > 0:   # towards the camera
                    cellars.append(np.array([p[i] + [-1, 0], p[i + 1] + [1, 0], p[i + 1] + [1, 110], p[i] + [-1, 110]]))
    print(len(cellars), "strips of cellar wall")

    out: dict = {"view": [round(v) for v in VIEW]}
    for name, key in (("class", "leaf"), ("class_bare", "bare")):
        shapes = outline_of_model(name, cellars)
        if shapes:
            out.setdefault("outline", {})[key] = shapes
            print(name, "outline:", len(shapes["full"]), "squares,", sum(map(len, shapes["parts"])) // 2, "points")
    lake = unary_union([g for g, p in layers["water"] if p.get("class") == "lake"]).buffer(0.3).intersection(box(*AREA))
    out["lake"] = areas(shapely.simplify(lake, 0.5), LAKE_Z)
    shore = shapely.simplify(lake.boundary.difference(box(*AREA).boundary.buffer(1)).difference(hidden), 0.6)
    lines = lambda g: [q for q in getattr(g, "geoms", [g]) if q.geom_type == "LineString"]
    out["shore"] = [flat(p) for p in (gr.project(*np.asarray(q.coords).T, LAKE_Z) for q in lines(linemerge(lines(shore)))) if seen(p)]

    wood = unary_union([g for g, p in layers["landcover"] if p.get("class") == "wood" and g.area > 300])
    out["wood"] = areas(shapely.simplify(wood.buffer(3).buffer(-3), 1.5).difference(hidden).difference(lake))

    near = town.buffer(1300)
    roads, rails = [], []
    for g, p in layers["transportation"]:
        if p.get("brunnel") == "tunnel":
            continue
        kind = p.get("class")
        if kind == "rail":
            rails.append(g.buffer(1.9, cap_style="flat"))
        elif kind in WIDTH and (kind in ("motorway", "primary", "secondary", "tertiary") or g.intersects(near)):
            roads.append(g.buffer(WIDTH[kind] / 2))
    road = shapely.simplify(unary_union(roads), 0.35).difference(hidden)
    out["road"] = areas(road)
    out["rail"] = areas(shapely.simplify(unary_union(rails), 0.2).difference(hidden))

    for name, pick in (("contour", lambda e: e % 50 != 0), ("contour50", lambda e: e % 50 == 0)):
        g = [q for g, p in layers["contour_line"] if p.get("class") == "land" and p.get("ele") and pick(int(p["ele"])) for q in lines(g)]
        merged = shapely.simplify(linemerge(unary_union(g)), 1.5).difference(hidden)
        out[name] = [flat(p) for p in (gr.project(*np.asarray(shapely.segmentize(q, 25).coords).T) for q in lines(merged) if q.length > 60) if seen(p)]

    lift = gr.cam.z_exag * math.sqrt(3) / 2 / gr.cam.mpp                # picture pixels per metre of height
    blocks = []
    ring_near = town.buffer(1000)
    shapely.prepare(ring_near)
    built = []
    for g, p in layers["building"]:
        if p.get("class") in ("underground", "chimney") or p.get("render_min_height", 0) > 0:
            continue
        for q in polygons(g):
            c = q.representative_point()
            if q.area < 45 or not ring_near.contains(c) or town.contains(c):
                continue
            q = shapely.geometry.polygon.orient(shapely.simplify(q, 0.7))
            built.append(q)
            e, n = np.asarray(q.exterior.coords)[:-1].T
            z = float(np.median(gr.height(e, n)))
            tall, rise = float(np.clip(p.get("render_height") or 7, 3, 45)), 0.0
            r = q.minimum_rotated_rectangle
            if q.area < 430 and tall < 15 and q.area > 0.80 * r.area:     # a house: gable roof along its longer side
                k = np.asarray(shapely.geometry.polygon.orient(r).exterior.coords)[:-1]
                if np.hypot(*(k[1] - k[0])) < np.hypot(*(k[2] - k[1])):
                    k = np.roll(k, -1, 0)
                rise = min(0.40 * float(np.hypot(*(k[2] - k[1]))), 0.5 * tall)
                tall -= rise * 0.6
                e, n = k.T
            up = tall * lift
            foot = gr.project(e, n, z)
            if len(foot) < 3 or not seen(foot):
                continue
            if covered(foot - [0, up]).any() and not covered(foot).all():  # it would stand in front of the model
                continue
            blocks.append((gr.depth(c.x, c.y, z), [round(up), round(rise * lift), *flat(foot)]))
    blocks.sort(key=lambda t: -t[0])
    out["blocks"] = [[round(d), *b] for d, b in blocks]

    # trees: the single ones where they stand, the woods filled evenly
    rng = np.random.default_rng(135)
    spots = [(q.x, q.y, 1.0) for g, _ in layers["landcover_pt"] for q in getattr(g, "geoms", [g])]
    e0, n0, e1, n1 = ring_near.bounds
    ge, gn = np.meshgrid(np.arange(e0, e1, 8.5), np.arange(n0, n1, 7.4))
    ge[1::2] += 4.25
    ge += rng.uniform(-2.2, 2.2, ge.shape); gn += rng.uniform(-2.2, 2.2, gn.shape)
    shapely.prepare(wood)
    inside = shapely.contains_xy(wood, ge.ravel(), gn.ravel())
    spots += [(e, n, 1.25) for e, n in zip(ge.ravel()[inside], gn.ravel()[inside])]
    spots = np.array(spots)
    blocked = unary_union([road.buffer(1.5), town.buffer(-0.5), lake, unary_union(built).buffer(1.0)])
    shapely.prepare(blocked)
    ok = shapely.contains_xy(ring_near, spots[:, 0], spots[:, 1]) & ~shapely.contains_xy(blocked, spots[:, 0], spots[:, 1])
    spots = spots[ok]
    size = spots[:, 2] * rng.uniform(2.1, 3.5, len(spots))                # radius of the crown in metres
    z = gr.height(spots[:, 0], spots[:, 1])
    foot = gr.project(spots[:, 0], spots[:, 1])
    top = foot - np.column_stack([np.zeros(len(foot)), size * 2.9 * lift])
    ok = (foot[:, 0] > VIEW[0]) & (foot[:, 0] < VIEW[2]) & (foot[:, 1] > VIEW[1]) & (top[:, 1] < VIEW[3])
    ok &= ~(covered(top) & ~covered(foot))
    _, _, away = gr.cam.project(spots[:, 0], spots[:, 1], z)
    order = np.argsort(-away)
    order = order[ok[order]]
    rows = np.column_stack([foot, size / gr.cam.mpp, away])[order].round().astype(int)
    out["trees"] = np.column_stack([np.diff(rows[:, 0], prepend=0), np.diff(rows[:, 1], prepend=0), rows[:, 2], np.diff(rows[:, 3], prepend=0)]).ravel().tolist()

    # lamps along the streets, for the night
    lamps = []
    for g, p in layers["transportation"]:
        if p.get("class") in ("primary", "secondary", "tertiary", "minor") and p.get("brunnel") != "tunnel":
            for q in lines(g):
                lamps += [q.interpolate(d) for d in np.arange(18, q.length, 42)]
    lamps = np.array([(p.x, p.y) for p in lamps])
    keep = shapely.contains_xy(ring_near, *lamps.T) & ~shapely.contains_xy(town.buffer(6), *lamps.T)
    q = gr.project(*lamps[keep].T).round().astype(int)
    q = q[(q[:, 0] > VIEW[0]) & (q[:, 0] < VIEW[2]) & (q[:, 1] > VIEW[1]) & (q[:, 1] < VIEW[3])]
    q = q[np.lexsort(q.T)]
    out["lamps"] = np.diff(q, axis=0, prepend=[[0, 0]]).ravel().tolist()

    names = [("RÜSCHLIKON", 2684560, 1240010), ("ADLISWIL", 2682080, 1240760), ("WOLLISHOFEN", 2682620, 1243930), ("ZÜRICHSEE", 2685350, 1241750)]
    out["names"] = [[t, *np.round(gr.project([e], [n])[0]).astype(int).tolist()] for t, e, n in names]
    sheet = relief(gr, layers, lake, cover)
    out["light_path"] = {**LIGHT_PATH, "size": [W, H]}
    out["lake_colours"] = {k: v for k in ("day", "sunset", "night") if (v := lake_colours(sheet, cover, k))}
    DATA.mkdir(parents=True, exist_ok=True)
    path = DATA / "kilchberg_surroundings.json"
    path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    print({k: len(v) for k, v in out.items()}, f"{path.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
