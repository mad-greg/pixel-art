"""What the houses really look like: facades read from aerial photographs.

    python -m pipeline.facade_survey photos                 download and lay out the photographs
    python -m pipeline.facade_survey lean  --surveys NAME   by how much the houses lean in a survey
    python -m pipeline.facade_survey walls --surveys NAME   straightened pictures of all walls seen in a survey

An orthophoto is only true at ground level: everything that stands up leans away from the point below the aeroplane,
so one or two walls of every house lie open beside its roof as a strip. With the 3-D model the strip can be found and
straightened into a front view. Eight surveys flown on different lines (canton Zurich 5 cm, swisstopo 10 cm) together
show most walls of the town.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import urllib.request
from collections import OrderedDict
from multiprocessing import Pool

import numba as nb
import numpy as np

from .config import RAW_CACHE_DIR

E0, N1 = 2682780.0, 1243360.0
W, H = 21400, 29600                       # 10 cm pixels of the domain
OUT = RAW_CACHE_DIR / "facades"
FEDERAL = {"f2019": 2019, "f2022": 2022, "f2025": 2025}
CANTON = {"z2018": "ortho_s_18", "z2020": "ortho_s_2020", "z2021": "ortho_w_2021", "z2024": "ortho_s_2024", "z2026": "ortho_s_2026"}
SURVEYS = [*CANTON, *FEDERAL]
STAC = "https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissimage-dop10/items?bbox=8.525,47.295,8.565,47.340&limit=100"
WMS = "https://wms.zh.ch/OrthoZHWMS?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS={}&STYLES=&CRS=EPSG:2056&BBOX={},{},{},{}&WIDTH=4000&HEIGHT=4000&FORMAT=image/jpeg"

CELL = 0.10                                # metres per pixel of a straightened wall


# ---------------------------------------------------------------------------------------------------------------------
# Photographs
# ---------------------------------------------------------------------------------------------------------------------

def _federal_path(year: int):
    return RAW_CACHE_DIR / ("ortho_10cm.npy" if year == 2025 else f"ortho_10cm_{year}.npy")


def photos() -> None:
    """Federal surveys on one 10 cm grid, cantonal ones as 200 m JPEG tiles at 5 cm."""
    import rasterio

    items, url = {}, STAC
    while url:
        page = json.load(urllib.request.urlopen(url, timeout=60))
        for f in page["features"]:
            _, year, km = f["id"].split("_")
            for a in f["assets"].values():
                if "_0.1_" in a["href"] and a["href"].endswith(".tif"):
                    items[(int(year), km)] = a["href"]
        url = next((l["href"] for l in page.get("links", []) if l["rel"] == "next"), None)
    for year in FEDERAL.values():
        if _federal_path(year).exists():
            continue
        out = np.lib.format.open_memmap(_federal_path(year), mode="w+", dtype=np.uint8, shape=(H, W, 3))
        for e in range(2682, 2685):
            for n in range(1240, 1244):
                tif = RAW_CACHE_DIR / f"swissimage_{year}" / f"{e}-{n}.tif"
                if not tif.exists():
                    tif.parent.mkdir(exist_ok=True)
                    urllib.request.urlretrieve(items[(year, f"{e}-{n}")], tif)
                a = np.moveaxis(rasterio.open(tif).read((1, 2, 3)), 0, 2)
                x0, y0 = round((e * 1000 - E0) * 10), round((N1 - (n + 1) * 1000) * 10)
                sx0, sy0, sx1, sy1 = max(0, -x0), max(0, -y0), min(10000, W - x0), min(10000, H - y0)
                if sx1 > sx0 and sy1 > sy0:
                    out[y0 + sy0 : y0 + sy1, x0 + sx0 : x0 + sx1] = a[sy0:sy1, sx0:sx1]
        out.flush()
    meta = load_buildings()[4]
    tiles = sorted({(int((b["e"] + de) // 200) * 200, int((b["n"] + dn) // 200) * 200) for b in meta for de in (-25, 25) for dn in (-25, 25)})
    for layer in CANTON.values():
        for e, n in tiles:
            p = RAW_CACHE_DIR / "ortho_zh" / layer / f"{e}_{n}.jpg"
            if not p.exists():
                p.parent.mkdir(parents=True, exist_ok=True)
                subprocess.run(["curl", "-sf", "--retry", "3", "-o", str(p), WMS.format(layer, e, n, e + 200, n + 200)], check=True)


class Photo:
    """One survey, read in windows."""

    def __init__(self, name: str):
        self.name = name
        if name in FEDERAL:
            self.res = 10
            self.a = np.load(_federal_path(FEDERAL[name]), mmap_mode="r")
        else:
            self.res = 20
            self.dir = RAW_CACHE_DIR / "ortho_zh" / CANTON[name]
            self.tiles: OrderedDict = OrderedDict()

    def _tile(self, e: int, n: int):
        from PIL import Image

        k = (e, n)
        if k not in self.tiles:
            p = self.dir / f"{e}_{n}.jpg"
            self.tiles[k] = np.asarray(Image.open(p).convert("RGB")) if p.exists() else None
            if len(self.tiles) > 6:
                self.tiles.popitem(last=False)
        self.tiles.move_to_end(k)
        return self.tiles[k]

    def window(self, e0: float, n0: float, e1: float, n1: float):
        """Pixels between two corners and the exact position (west edge, north edge) of the first one."""
        r = self.res
        if r == 10:
            x0, x1 = max(0, int((e0 - E0) * r)), min(W, int((e1 - E0) * r) + 1)
            y0, y1 = max(0, int((N1 - n1) * r)), min(H, int((N1 - n0) * r) + 1)
            return np.asarray(self.a[y0:y1, x0:x1]), E0 + x0 / r, N1 - y0 / r
        x0, x1 = int(np.floor(e0 * r)), int(np.ceil(e1 * r))
        y0, y1 = int(np.floor(n0 * r)), int(np.ceil(n1 * r))            # rows counted northwards here
        out = np.zeros((y1 - y0, x1 - x0, 3), np.uint8)
        for te in range(x0 // 4000 * 200, x1 // 4000 * 200 + 1, 200):
            for tn in range(y0 // 4000 * 200, y1 // 4000 * 200 + 1, 200):
                t = self._tile(te, tn)
                if t is None:
                    continue
                ax, ay = te * r, tn * r
                xa, xb, ya, yb = max(x0, ax), min(x1, ax + 4000), max(y0, ay), min(y1, ay + 4000)
                if xb > xa and yb > ya:
                    out[y1 - yb : y1 - ya, xa - x0 : xb - x0] = t[ay + 4000 - yb : ay + 4000 - ya, xa - ax : xb - ax]
        return out, x0 / r, y1 / r


# ---------------------------------------------------------------------------------------------------------------------
# Model
# ---------------------------------------------------------------------------------------------------------------------

def load_buildings():
    z = np.load(RAW_CACHE_DIR / "buildings_kilchberg_3d.npz")
    meta = json.load(open(RAW_CACHE_DIR / "buildings_kilchberg_meta.json"))
    return z["verts"].astype(np.float64), z["normals"].astype(np.float64), z["bldg_idx"], z["surf_type"], meta["buildings"]


def ground_heights() -> np.ndarray:
    return np.load(RAW_CACHE_DIR / "scene_05m" / "dem.npy", mmap_mode="r")


def ground_at(dem: np.ndarray, e, n) -> np.ndarray:
    c = np.clip(((np.asarray(e) - E0) * 2).astype(int), 0, dem.shape[1] - 1)
    r = np.clip(((N1 - np.asarray(n)) * 2).astype(int), 0, dem.shape[0] - 1)
    return dem[r, c].astype(np.float64)


def wall_planes(V: np.ndarray, Nrm: np.ndarray, bi: np.ndarray, st: np.ndarray):
    """Join wall triangles of one building that lie in one plane and touch along it into walls.

    Returns the wall number of every triangle (-1 for roofs) and one row per wall:
    building, normal east, normal north, plane offset, u0, u1, z bottom, z top. u runs along (-normal north, normal east).
    """
    wall = np.full(len(bi), -1, np.int32)
    rows = []
    idx = np.nonzero((st == 0) & (np.abs(Nrm[:, 2]) < 0.35))[0]
    h = np.hypot(Nrm[idx, 0], Nrm[idx, 1])
    nx, ny = Nrm[idx, 0] / h, Nrm[idx, 1] / h
    ang = np.degrees(np.arctan2(ny, nx))
    c = V[idx].mean(1)
    off = c[:, 0] * nx + c[:, 1] * ny
    order = np.lexsort((ang, bi[idx]))
    start = 0
    b_sorted = bi[idx][order]
    while start < len(order):
        end = np.searchsorted(b_sorted, b_sorted[start], side="right")
        left = list(order[start:end])
        area = np.linalg.norm(np.cross(V[idx[left], 1] - V[idx[left], 0], V[idx[left], 2] - V[idx[left], 0]), axis=1)
        left = [left[i] for i in np.argsort(-area)]
        while left:
            s = left[0]
            sx, sy = nx[s], ny[s]
            L = np.array(left)
            same = (nx[L] * sx + ny[L] * sy > 0.992) & (np.abs(c[L, 0] * sx + c[L, 1] * sy - (c[s, 0] * sx + c[s, 1] * sy)) < 0.35)
            grp = L[same]
            u = V[idx[grp], :, 0] * -sy + V[idx[grp], :, 1] * sx
            # pieces that touch along the wall belong together
            lo, hi = u.min(1), u.max(1)
            o = np.argsort(lo)
            comp = np.zeros(len(grp), int)
            reach, k = -1e18, -1
            for i in o:
                if lo[i] > reach + 0.6:
                    k += 1
                comp[i] = k
                reach = max(reach, hi[i])
            mine = comp == comp[np.nonzero(grp == s)[0][0]]
            g = grp[mine]
            wall[idx[g]] = len(rows)
            z = V[idx[g], :, 2]
            rows.append((b_sorted[start], sx, sy, c[s, 0] * sx + c[s, 1] * sy, lo[mine].min(), hi[mine].max(), z.min(), z.max()))
            taken = set(g.tolist())
            left = [i for i in left if i not in taken]
        start = end
    return wall, np.array(rows)


# ---------------------------------------------------------------------------------------------------------------------
# Lean
# ---------------------------------------------------------------------------------------------------------------------

def roof_edges(tris: np.ndarray, step: float = 0.2) -> np.ndarray:
    """Points along the outer edges of a roof: e, n, z and the edge normal (sign free)."""
    seen: dict = {}
    for t in tris:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            p, q = tuple(np.round(t[a], 2)), tuple(np.round(t[b], 2))
            k = (p, q) if p < q else (q, p)
            seen[k] = seen.get(k, 0) + 1
    pts = []
    for (p, q), n in seen.items():
        if n != 1:
            continue
        p, q = np.array(p), np.array(q)
        d = q - p
        L = float(np.hypot(d[0], d[1]))
        if L < 0.8:
            continue
        m = max(2, int(L / step))
        s = (np.arange(m) + 0.5) / m
        pts.append(np.column_stack([p + s[:, None] * d, np.tile([-d[1] / L, d[0] / L], (m, 1))]))
    return np.concatenate(pts) if pts else np.zeros((0, 5))


@nb.njit(cache=True, fastmath=True)
def lean_scores(gx, gy, we, no, res, pe, pn, dz, nx, ny, Tn, Te):
    """Mean edge strength along the roof outline for every candidate lean (metres on the ground per metre of height)."""
    out = np.zeros((len(Tn), len(Te)), np.float32)
    h, w = gx.shape
    for a in range(len(Tn)):
        for b in range(len(Te)):
            s, c = 0.0, 0
            for i in range(len(pe)):
                x = int((pe[i] + dz[i] * Te[b] - we) * res)
                y = int((no - pn[i] - dz[i] * Tn[a]) * res)
                if 0 <= x < w and 0 <= y < h:
                    s += abs(gx[y, x] * nx[i] - gy[y, x] * ny[i])
                    c += 1
            out[a, b] = s / max(c, 1)
    return out


def _tile_order(meta) -> list[int]:
    return sorted(range(len(meta)), key=lambda b: (int(meta[b]["n"] // 200), int(meta[b]["e"] // 200), b))


def lean(surveys) -> None:
    """Direction and amount by which each building leans in each survey: east, north, certainty."""
    V, _, bi, st, meta = load_buildings()
    dem = ground_heights()
    T = np.arange(-0.26, 0.261, 0.02)                                # no survey flies wider than this
    order = np.argsort(bi, kind="stable")
    cut = np.searchsorted(bi[order], np.arange(len(meta) + 1))
    edges = [roof_edges(V[k][st[k] == 1]) for k in (order[cut[b] : cut[b + 1]] for b in range(len(meta)))]
    pos = np.array([[m["e"], m["n"]] for m in meta])
    OUT.mkdir(exist_ok=True)

    jobs = _tile_order(meta)
    for name in surveys:
        S = np.zeros((len(meta), len(T), len(T)), np.float32)
        weight = np.zeros(len(meta))
        with Pool(3, _lean_start, (name, edges, dem)) as pool:
            for b, s, w in pool.imap(_lean_coarse, [(b, T) for b in jobs], chunksize=24):
                if s is not None:
                    S[b], weight[b] = s, w
            # a photograph covers a few hundred metres; at its seams neighbours lean differently, so a house trusts itself most
            t = np.zeros((len(meta), 3))
            for b in range(len(meta)):
                d2 = ((pos - pos[b]) ** 2).sum(1)
                w = 0.5 * weight * np.exp(-d2 / (2 * 35.0**2))
                w[b] = max(weight[b], 0.2)
                near = np.nonzero(w > 0.01)[0]
                joint = (S[near] * w[near, None, None]).sum(0)
                a, c = np.unravel_index(np.argmax(joint), joint.shape)
                t[b] = (T[c], T[a], joint.max() / w[near].sum())
            for b, te, tn in pool.imap(_lean_fine, [(b, t[b, 0], t[b, 1]) for b in jobs if weight[b] > 0], chunksize=24):
                t[b, :2] = te, tn
        np.save(OUT / f"lean_{name}.npy", t)
        L = np.hypot(t[:, 0], t[:, 1])
        print(f"[facades] {name}: east {np.percentile(t[:, 0], [5, 50, 95]).round(2)} north {np.percentile(t[:, 1], [5, 50, 95]).round(2)}"
              f" amount {np.percentile(L, [10, 50, 90]).round(2)} certainty {np.percentile(t[:, 2], [10, 50]).round(1)}", flush=True)


_job: dict = {}


def _lean_start(name, edges, dem) -> None:
    nb.set_num_threads(1)
    _job.update(photo=Photo(name), edges=edges, dem=dem)


def _gradients(ed, reach, sigma, step):
    """Edges of the photograph around a house, on every step-th pixel."""
    from scipy import ndimage as ndi

    photo = _job["photo"]
    img, we, no = photo.window(ed[:, 0].min() - reach, ed[:, 1].min() - reach, ed[:, 0].max() + reach, ed[:, 1].max() + reach)
    if min(img.shape[:2]) < 20:
        return None
    res = photo.res // step
    g = img.astype(np.float32).mean(2)
    if step > 1:
        h, w = g.shape[0] // step * step, g.shape[1] // step * step
        g = g[:h, :w].reshape(h // step, step, w // step, step).mean((1, 3))
    g = ndi.gaussian_filter(g, sigma * res)
    gy, gx = np.gradient(g)
    m = np.sqrt(np.hypot(gx, gy) + 0.6)                              # strong edges count, but not without limit
    return (gx / m).astype(np.float32), (gy / m).astype(np.float32), we, no, float(res)


def _edges_of(b):
    ed = _job["edges"][b]
    return ed, ed[:, 2] - ground_at(_job["dem"], ed[:, 0], ed[:, 1])


def _lean_coarse(job):
    b, T = job
    ed, dz = _edges_of(b)
    if len(ed) < 20 or np.median(dz) < 3.0:
        return b, None, 0.0
    w = min(3.0, np.median(dz) / 5.0) * min(2.0, len(ed) / 200.0)
    g = _gradients(ed, 0.3 * dz.max() + 1.0, 0.15, _job["photo"].res // 10)
    if g is None:
        return b, None, 0.0
    k = slice(None, None, max(1, len(ed) // 400))
    s = lean_scores(*g, ed[k, 0], ed[k, 1], dz[k], ed[k, 3], ed[k, 4], T, T)
    return b, (s - s.mean()) / (s.std() + 1e-6), w


def _lean_fine(job):
    from scipy import ndimage as ndi

    b, te, tn = job
    ed, dz = _edges_of(b)
    g = _gradients(ed, 0.35 * dz.max() + 1.0, 0.07, 1)
    f = np.arange(-0.03, 0.0301, 0.005)
    k = slice(None, None, max(1, len(ed) // 1200))
    s = lean_scores(*g, ed[k, 0], ed[k, 1], dz[k], ed[k, 3], ed[k, 4], tn + f, te + f)
    i, j = np.unravel_index(np.argmax(ndi.gaussian_filter(s, 0.7)), s.shape)
    return b, te + f[j], tn + f[i]


# ---------------------------------------------------------------------------------------------------------------------
# Walls
# ---------------------------------------------------------------------------------------------------------------------

@nb.njit(cache=True, fastmath=True)
def _raster(px, py, pz, top, who, tri0):
    """Highest surface at every photo pixel, among triangles given in photo pixels."""
    h, w = top.shape
    for t in range(px.shape[0]):
        x0, x1, x2 = px[t, 0], px[t, 1], px[t, 2]
        y0, y1, y2 = py[t, 0], py[t, 1], py[t, 2]
        d = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(d) < 1e-6:
            continue
        for y in range(max(0, int(min(y0, y1, y2)) - 1), min(h, int(max(y0, y1, y2)) + 2)):
            for x in range(max(0, int(min(x0, x1, x2)) - 1), min(w, int(max(x0, x1, x2)) + 2)):
                a = ((y1 - y2) * (x + 0.5 - x2) + (x2 - x1) * (y + 0.5 - y2)) / d
                b = ((y2 - y0) * (x + 0.5 - x2) + (x0 - x2) * (y + 0.5 - y2)) / d
                c = 1.0 - a - b
                if a < -0.002 or b < -0.002 or c < -0.002:
                    continue
                z = a * pz[t, 0] + b * pz[t, 1] + c * pz[t, 2]
                if z > top[y, x]:
                    top[y, x] = z
                    who[y, x] = tri0 + t


@nb.njit(cache=True, fastmath=True)
def _straighten(img, top, who, tri_id, wall_of, k, u0, z0, ox, oy, tx, ty, lx, ly, gz, we, no, res, out, seen):
    """Front view of wall k: every cell looks up its place in the photograph if nothing stands before it."""
    h, w = top.shape
    for r in range(out.shape[0]):
        z = z0 + (r + 0.5) * CELL
        for c in range(out.shape[1]):
            u = u0 + (c + 0.5) * CELL
            e = ox + tx * u + lx * (z - gz)
            n = oy + ty * u + ly * (z - gz)
            fx, fy = (e - we) * res - 0.5, (no - n) * res - 0.5
            x, y = int(fx), int(fy)
            if x < 1 or y < 1 or x >= w - 2 or y >= h - 2:
                continue
            t = who[int(fy + 0.5), int(fx + 0.5)]
            if t < 0 or wall_of[tri_id[t]] != k:
                continue
            ax, ay = fx - x, fy - y
            for q in range(3):
                out[r, c, q] = (img[y, x, q] * (1 - ax) + img[y, x + 1, q] * ax) * (1 - ay) + (img[y + 1, x, q] * (1 - ax) + img[y + 1, x + 1, q] * ax) * ay
            seen[r, c] = 255


def walls(surveys, only=None) -> None:
    """Straightened front views of all walls visible in a survey, stored end to end with an index."""
    V, Nrm, bi, st, meta = load_buildings()
    dem = ground_heights()
    tri_wall, W_ = wall_planes(V, Nrm, bi, st)
    order = np.argsort(bi, kind="stable")
    cut = np.searchsorted(bi[order], np.arange(len(meta) + 1))
    pos = np.array([[m["e"], m["n"]] for m in meta])
    by_b = [np.nonzero(W_[:, 0] == b)[0] for b in range(len(meta))]
    for name in surveys:
        photo = Photo(name)
        L = np.load(OUT / f"lean_{name}.npy")
        index, parts, at = [], [], 0
        for b in _tile_order(meta) if only is None else only:
            lx, ly = L[b, 0], L[b, 1]
            if np.hypot(lx, ly) < 0.04:
                continue
            ks = [k for k in by_b[b] if -(W_[k, 1] * lx + W_[k, 2] * ly) > 0.035 and W_[k, 5] - W_[k, 4] > 1.2 and W_[k, 7] - W_[k, 6] > 1.8]
            if not ks:
                continue
            near = np.nonzero(((pos - pos[b]) ** 2).sum(1) < 45.0**2)[0]
            tri = np.concatenate([order[cut[j] : cut[j + 1]] for j in near])
            P = V[tri]
            own = V[order[cut[b] : cut[b + 1]]].reshape(-1, 3)
            gz = float(np.median(ground_at(dem, own[:, 0], own[:, 1])))
            dz = own[:, 2] - gz
            e, n = own[:, 0] + dz * lx, own[:, 1] + dz * ly
            img, we, no = photo.window(e.min() - 1, n.min() - 1, e.max() + 1, n.max() + 1)
            if min(img.shape[:2]) < 8:
                continue
            res = photo.res
            Z = P[:, :, 2] - gz
            px, py = (P[:, :, 0] + Z * lx - we) * res, (no - P[:, :, 1] - Z * ly) * res
            inside = (px.max(1) > 0) & (py.max(1) > 0) & (px.min(1) < img.shape[1]) & (py.min(1) < img.shape[0])
            tri = tri[inside]
            top = np.full(img.shape[:2], -1e9)
            who = np.full(img.shape[:2], -1, np.int64)
            _raster(px[inside], py[inside], Z[inside], top, who, 0)
            for k in ks:
                _, nx, ny, off, u0, u1, z0, z1 = W_[k]
                out = np.zeros((int(np.ceil((z1 - z0) / CELL)), int(np.ceil((u1 - u0) / CELL)), 3), np.float32)
                seen = np.zeros(out.shape[:2], np.uint8)
                _straighten(img.astype(np.float32), top, who, tri, tri_wall, k, u0, z0, nx * off, ny * off, -ny, nx, lx, ly, gz, we, no, float(res), out, seen)
                if (seen > 0).sum() < 60:
                    continue
                a = np.dstack([np.clip(out + 0.5, 0, 255).astype(np.uint8), seen])
                parts.append(a.reshape(-1))
                index.append((k, at, a.shape[0], a.shape[1], -(nx * lx + ny * ly), L[b, 2]))
                at += a.size
        sfx = "" if only is None else "_test"
        np.savez(OUT / f"walls_{name}{sfx}.npz", index=np.array(index, dtype=np.float64), data=np.concatenate(parts) if parts else np.zeros(0, np.uint8))
        print(f"[facades] {name}: {len(index)} walls of {len({int(W_[int(i[0]), 0]) for i in index})} buildings", flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["photos", "lean", "walls"])
    ap.add_argument("--surveys", nargs="*", default=SURVEYS)
    ap.add_argument("--only", nargs="*", type=int)
    a = ap.parse_args()
    if a.what == "photos":
        photos()
    elif a.what == "lean":
        lean(a.surveys)
    else:
        walls(a.surveys, a.only)
