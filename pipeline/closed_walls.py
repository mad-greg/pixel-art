"""Walls the federal building model leaves out.

    python -m pipeline.closed_walls                                    # writes facades/closed_walls.npz into the cache
    python -m pipeline.closed_walls check                              # lists what is still open

The roofs of the model are drawn from the air, its walls stand on the outline of the ground floor. Where an upper storey
reaches out over the ground floor, or a whole corner of the house is missing in that outline, the roof hangs in the air.

The rule: a part of a roof that lies outside the ground floor by more than eaves or a small balcony would is a part of the
house. It gets walls under its edge, set back as far as the eaves of this house are deep. One storey above the ground this
holds for whole rooms only, garages and annexes: a small roof there is a porch and stays open, and so does what spans a
street or the railway, and every canopy (the model has a kind of its own for them). The walls come after all others and
carry their own numbers, so no other wall changes.
"""

from __future__ import annotations

import collections
import math
import sys

import numpy as np
import shapely
from shapely.geometry import LineString, MultiPolygon, Point, Polygon

from .config import RAW_CACHE_DIR
from .facade_profiles import NB
from .facade_survey import ground_at, ground_heights, load_buildings

OUT = RAW_CACHE_DIR / "facades" / "closed_walls.npz"
SOURCE = RAW_CACHE_DIR / "facades" / "ground_floors.npz"                # floor outlines of the federal model
WIDE = 1.6                                                              # metres beyond the eaves; less is a balcony
LEAST = 5.0                                                             # square metres
STOREY = 4.4                                                            # metres of air below the roof; less is one storey, and there only
ROOM, DEEP = 16.0, 2.9                                                  # parts of this size and width are closed
GRID = 0.001
OPEN = ("Flugdach", "Offenes Gebaeude", "Mauer gross", "Hochkamin", "Lagertank", "Treibhaus", "Sakraler Turm", "Sakrales Gebaeude")


def _flat(g) -> MultiPolygon:
    return MultiPolygon([p for p in shapely.get_parts(shapely.get_parts(g)) if p.geom_type == "Polygon" and p.area > 1e-4])


def _join(tris: np.ndarray):
    """One outline round triangles seen from above."""
    p = [Polygon(np.round(t[:, :2], 3)).buffer(0.02, join_style="mitre") for t in tris if Polygon(t[:, :2]).area > 1e-3]
    if not p:
        return MultiPolygon()
    return _flat(shapely.union_all(np.array(p), grid_size=GRID).buffer(-0.02, join_style="mitre").simplify(0.01).buffer(0))


def _minus(a, b):
    return _flat(shapely.difference(a, b, grid_size=GRID))


def _both(a, b):
    return _flat(shapely.intersection(a, b, grid_size=GRID))


def _open(p, w: float):
    """What is left of a shape without its parts narrower than w; corners stay sharp."""
    return _both(_flat(p.buffer(-w / 2, join_style="mitre")).buffer(w / 2 + 0.01, join_style="mitre", mitre_limit=3.0), p)


def _levels(R: np.ndarray) -> list[np.ndarray]:
    """Roof triangles that hang together, edge to edge."""
    of = collections.defaultdict(list)
    key = np.round(R * 20).astype(np.int64)
    for i, t in enumerate(key):
        for a in range(3):
            of[frozenset((tuple(t[a]), tuple(t[(a + 1) % 3])))].append(i)
    up = list(range(len(R)))

    def root(i):
        while up[i] != i:
            up[i] = up[up[i]]
            i = up[i]
        return i

    for q in of.values():
        for j in q[1:]:
            up[root(j)] = root(q[0])
    r = np.array([root(i) for i in range(len(R))])
    return [np.nonzero(r == k)[0] for k in np.unique(r)]


def _height(T: np.ndarray, x, y):
    """Height of the roof made of these triangles at points; the nearest plane where a point lies just beside them."""
    x, y = np.atleast_1d(x), np.atleast_1d(y)
    a, b, c = T[:, 0], T[:, 1], T[:, 2]
    d = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
    ok = np.abs(d) > 1e-3
    a, b, c, d = a[ok], b[ok], c[ok], d[ok]
    u = ((b[:, 1] - c[:, 1]) * (x[:, None] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (y[:, None] - c[:, 1])) / d
    v = ((c[:, 1] - a[:, 1]) * (x[:, None] - c[:, 0]) + (a[:, 0] - c[:, 0]) * (y[:, None] - c[:, 1])) / d
    w = 1 - u - v
    out = np.minimum(np.minimum(u, v), w)
    k = np.argmax(out, 1)
    i = np.arange(len(x))
    return u[i, k] * a[k, 2] + v[i, k] * b[k, 2] + w[i, k] * c[k, 2]


def _eaves(F, R, tiled: bool) -> float:
    """How far the roof of this house usually stands out over its walls."""
    d = []
    for p in F.geoms:
        for s in np.arange(0.25, p.exterior.length, 0.5):
            q = p.exterior.interpolate(s)
            if R.contains(q):
                d.append(R.boundary.distance(q))
    d = np.array(d)
    d = d[d < 1.4]
    e = float(np.clip(np.median(d), 0.0, 0.9)) if len(d) > 6 else 0.0
    return max(e, 0.5) if tiled else e


def open_parts(b: int, V, st, F, dem, busy, whole: bool = False) -> list:
    """Parts of the house that have a roof but no walls: (outline, triangles of the roof over it, height above ground)."""
    roof = V[st == 1]
    if not len(roof) or F.is_empty:
        return []
    levels = _levels(roof)
    outlines = [_join(roof[q]) for q in levels]
    R = _flat(shapely.union_all(np.array(outlines), grid_size=GRID))
    n = np.cross(roof[:, 1] - roof[:, 0], roof[:, 2] - roof[:, 0])
    e = _eaves(F, R, np.hypot(n[:, 0], n[:, 1]).sum() > 0.30 * np.abs(n[:, 2]).sum())
    room = R if e < 0.12 else _flat(R.buffer(-e, join_style="mitre"))
    near = F.buffer(0.03, join_style="mitre")
    out = []
    for q, U in zip(levels, outlines):
        P = _minus(_both(U, room), near)
        P = _open(P, 0.5)
        for p in P.geoms:
            core = _flat(p.buffer(-WIDE / 2, join_style="mitre"))
            if core.is_empty:
                continue
            p = _both(p, _flat(core.buffer(WIDE / 2 + 0.75, join_style="mitre", mitre_limit=3.0)))      # without the thin strips that hang on it
            for s in p.geoms:
                s = s.simplify(0.10)
                if s.area < LEAST or not s.is_valid or s.buffer(-WIDE / 2 + 0.05).is_empty:
                    continue
                x, y = np.array(s.exterior.segmentize(1.0).coords).T
                clear = float(np.median(_height(roof[q], x, y) - ground_at(dem, x, y)))
                cx, cy = _inside(s)
                out.append((s, roof[q], clear, float(np.mean(busy(cx, cy)))))
    room = lambda p: p.area >= ROOM and not p.buffer(-DEEP / 2).is_empty
    return out if whole else [o for o in out if (o[2] >= STOREY or room(o[0])) and o[3] < 0.12]


def _inside(p):
    x0, y0, x1, y1 = p.bounds
    X, Y = np.meshgrid(np.arange(x0 + 0.25, x1, 0.5), np.arange(y0 + 0.25, y1, 0.5))
    ok = shapely.contains_xy(p, X, Y)
    return (X[ok], Y[ok]) if ok.any() else (np.array([p.centroid.x]), np.array([p.centroid.y]))


def _roof_beside(roof: np.ndarray, x, y):
    """Highest roof of the house straight above points, nothing (nan) where there is none."""
    a, b, c = roof[:, 0], roof[:, 1], roof[:, 2]
    d = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
    d = np.where(np.abs(d) < 1e-3, np.nan, d)
    u = ((b[:, 1] - c[:, 1]) * (x[:, None] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (y[:, None] - c[:, 1])) / d
    v = ((c[:, 1] - a[:, 1]) * (x[:, None] - c[:, 0]) + (a[:, 0] - c[:, 0]) * (y[:, None] - c[:, 1])) / d
    w = 1 - u - v
    z = np.where((u > -1e-3) & (v > -1e-3) & (w > -1e-3), u * a[:, 2] + v * b[:, 2] + w * c[:, 2], -np.inf).max(1)
    return np.where(np.isfinite(z), z, np.nan)


def _walls(b: int, p: Polygon, T: np.ndarray, F, low: float, roof: np.ndarray) -> list:
    """Upright faces under the edge of one part, except where it touches the walls that are there. Where it touches a lower
    part of the house, the wall between the two roofs is there as well."""
    p = shapely.geometry.polygon.orient(p)
    out = []
    near = F.buffer(0.10)
    for ring in (p.exterior, *p.interiors):
        c = np.array(ring.coords)
        for a, d in zip(c[:-1], c[1:]):
            whole = LineString([a, d])
            pieces = list(shapely.get_parts(shapely.difference(whole, near)))
            for g in shapely.get_parts(shapely.intersection(whole, near)):
                if g.geom_type != "LineString" or g.length < 0.3:
                    continue
                q = np.array(g.coords)
                n = np.array([d[1] - a[1], a[0] - d[0]]) / np.linalg.norm(d - a)
                m = q[0] + (q[-1] - q[0]) * ((np.arange(12) + 0.5) / 12)[:, None]
                if np.nanmean(np.append(_height(T, *m.T) - _roof_beside(roof, *(m + n * 0.35).T), 0.0)) > 0.3:
                    pieces.append(g)
            for g in pieces:
                if g.geom_type != "LineString" or g.length < 0.12:
                    continue
                q = np.array(g.coords)
                if (q[-1] - q[0]) @ (d - a) < 0:
                    q = q[::-1]
                # back to the wall it runs into
                L = np.linalg.norm(q[-1] - q[0])
                t = (q[-1] - q[0]) / L
                s0 = 0.11 if np.linalg.norm(q[0] - a) > 1e-6 else 0.0
                s1 = 0.11 if np.linalg.norm(q[-1] - d) > 1e-6 else 0.0
                q0, L = q[0] - t * s0, L + s0 + s1
                n = np.array([t[1], -t[0]])                                    # outwards, the outline runs anticlockwise
                s = np.unique(np.concatenate([[0.0, L], _breaks(T, q0, t, L)]))
                pts = q0 + s[:, None] * t
                z = _height(T, *(pts - n * 0.004).T)
                out.append((b, n, float(q0 @ n), t, q0, s, z, low))
    return out


def _breaks(T, o, t, L) -> list:
    """Where a line crosses the edges between the triangles of the roof."""
    out = []
    for tri in T:
        for i in range(3):
            a, b = tri[i, :2] - o, tri[(i + 1) % 3, :2] - o
            ca, cb = a[0] * t[1] - a[1] * t[0], b[0] * t[1] - b[1] * t[0]
            if ca * cb < 0:
                s = float((a + (b - a) * ca / (ca - cb)) @ t)
                if 0.02 < s < L - 0.02:
                    out.append(round(s, 3))
    return out


def ground_floors(V, meta) -> dict:
    """Outline of the ground floor of every house, from the federal model."""
    import zipfile

    from lxml import etree

    if SOURCE.exists():
        with np.load(SOURCE) as z:
            tri, o = z["tri"], np.searchsorted(z["b"], np.arange(len(meta) + 1))
        return {b: tri[o[b] : o[b + 1]] for b in range(len(meta))}
    B, G = "{http://www.opengis.net/citygml/building/2.0}", "{http://www.opengis.net/gml}"
    want, found = {m["gml_id"]: m["idx"] for m in meta}, {}
    for sheet in ("1091-43", "1111-21"):
        with zipfile.ZipFile(RAW_CACHE_DIR / f"swissbuildings3d_{sheet}.citygml.zip") as z, z.open(z.namelist()[0]) as f:
            for _, el in etree.iterparse(f, events=("end",), tag=B + "Building"):
                b = want.get(el.get(G + "id"))
                if b is not None and b not in found:
                    found[b] = [np.array(p.text.split(), float).reshape(-1, 3)[:3] for g in el.iter(B + "GroundSurface") for p in g.iter(G + "posList")]
                el.clear()
    rows = [(b, t) for b in sorted(found) for t in found[b]]
    np.savez_compressed(SOURCE, b=np.array([r[0] for r in rows]), tri=np.array([r[1] for r in rows]))
    return found


def _ways():
    """Streets and tracks, on the half-metre grid."""
    d = RAW_CACHE_DIR
    street, rail = np.load(d / "scene_05m_derived" / "carr_sdf_05m.npy", mmap_mode="r"), np.load(d / "scene_streets" / "rail_sdf.npy", mmap_mode="r")
    return lambda x, y: (ground_at(street, x, y) < -0.3) | (ground_at(rail, x, y) < 0.5)


def skipped(meta) -> set[int]:
    """Houses with walls drawn by hand."""
    from .pixel_shader import MEASURED_LANDMARKS, _resolve_landmark_ids

    ids = _resolve_landmark_ids(meta)
    return {i for k, i in ids.items() if i >= 0 and k not in MEASURED_LANDMARKS} | {m["idx"] for m in meta if m["objektart"] in OPEN}


def build() -> None:
    V, _, bi, st, meta = load_buildings()
    dem, busy, leave = ground_heights(), _ways(), skipped(meta)
    floors = ground_floors(V, meta)
    order = np.argsort(bi, kind="stable")
    cut = np.searchsorted(bi[order], np.arange(len(meta) + 1))
    top_of = _roof_grid(V[st == 1], dem)
    faces, parts, inside = [], [], []
    old = np.load(RAW_CACHE_DIR / "facades" / "profiles.npz")["walls"]
    for b in range(len(meta)):
        q = order[cut[b] : cut[b + 1]]
        if b in leave or not len(q) or not len(floors.get(b, ())):
            continue
        F = _join(floors[b])
        low = float(V[q][:, :, 2].min())
        for p, T, clear, _ in open_parts(b, V[q], st[q], F, dem, busy):
            parts.append((b, p.area, clear, p.centroid.x, p.centroid.y))
            faces += _walls(b, p, T, F, low, V[q][st[q] == 1])
            for k in np.nonzero(old[:, 0] == b)[0]:                             # walls that are indoors from now on
                _, nx, ny, off, u0, u1, *_ = old[k]
                u = np.linspace(u0, u1, 9)[1:-1]
                if shapely.contains_xy(p, -ny * u + nx * (off + 0.6), nx * u + ny * (off + 0.6)).mean() > 0.5:
                    inside.append(k)
    P, N, who, wall, W, top, foot = [], [], [], [], [], [], []
    for b, n, off, t, o, s, z, low in faces:
        nx, ny = n
        u = lambda e, m: -ny * e + nx * m
        a0, a1 = u(*o), u(*(o + t * s[-1]))
        flip = a1 < a0
        x = (np.arange(NB) + 0.5) / NB * s[-1]
        line = np.interp(x, s, z)
        at = o + x[:, None] * t + n * 0.45
        g = ground_at(dem, *at.T)
        r = ground_at(top_of, *(o + x[:, None] * t + n * 0.6).T)                # a lower roof in front of it
        g = np.where((r > g + 1.0) & (r < line - 0.6), r, g)
        if flip:
            line, g = line[::-1], g[::-1]
        for s0, s1, z0, z1 in zip(s[:-1], s[1:], z[:-1], z[1:]):
            c = [np.array([*(o + t * k), h]) for k, h in ((s0, low), (s1, low), (s1, z1), (s0, z0))]
            for i in ((0, 1, 2), (0, 2, 3)):
                P.append([c[j] for j in i]); N.append((nx, ny, 0.0)); who.append(b); wall.append(len(W))
        W.append((b, nx, ny, off, min(a0, a1), max(a0, a1), low, z.max()))
        top.append(line); foot.append(np.maximum(g, low))
    np.savez_compressed(OUT, verts=np.array(P, np.float32), normals=np.array(N, np.float32), bldg_idx=np.array(who, np.int32), wall=np.array(wall, np.int32),
                        walls=np.array(W), top=np.array(top), foot=np.array(foot), inside=np.unique(inside).astype(int), parts=np.array(parts))
    print(f"[walls] {len(parts)} parts of {len({p[0] for p in parts})} houses closed: {len(W)} walls, {sum(p[1] for p in parts):.0f} m2 of floor")


def _roof_grid(R: np.ndarray, dem) -> np.ndarray:
    """Height of the roofs on the half-metre grid, 0 beside them."""
    from .config import E_MIN, N_MAX

    out = np.zeros(dem.shape, np.float32)
    for t in R:
        x, y = (t[:, 0] - E_MIN) * 2 - 0.5, (N_MAX - t[:, 1]) * 2 - 0.5
        x0, x1, y0, y1 = math.ceil(x.min()), math.floor(x.max()), math.ceil(y.min()), math.floor(y.max())
        d = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2])
        if x1 < x0 or y1 < y0 or abs(d) < 1e-6 or x0 < 0 or y0 < 0 or x1 >= out.shape[1] or y1 >= out.shape[0]:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        u = ((y[1] - y[2]) * (X - x[2]) + (x[2] - x[1]) * (Y - y[2])) / d
        v = ((y[2] - y[0]) * (X - x[2]) + (x[0] - x[2]) * (Y - y[2])) / d
        ok = (u >= 0) & (v >= 0) & (u + v <= 1)
        c = out[y0 : y1 + 1, x0 : x1 + 1]
        c[ok] = np.maximum(c[ok], (u * t[0, 2] + v * t[1, 2] + (1 - u - v) * t[2, 2])[ok])
    return out


def load() -> dict | None:
    if not OUT.exists():
        return None
    with np.load(OUT) as z:
        return {k: z[k] for k in z.files}


def looks_out(tris: np.ndarray, x: float, y: float, z: float, rays: int = 24) -> int:
    """From a point in a room, in how many directions there is no wall in front of the open air."""
    a, b, h = tris[:, (0, 1, 2)], tris[:, (1, 2, 0)], z
    dz = b[..., 2] - a[..., 2]
    t = np.where(np.abs(dz) < 1e-6, -1.0, (h - a[..., 2]) / np.where(np.abs(dz) < 1e-6, 1.0, dz))
    hit = (t >= 0) & (t <= 1)
    tris_cut = np.nonzero(hit.sum(1) >= 2)[0]                                   # where each wall is cut at this height
    p = a[..., :2] + t[..., None] * (b[..., :2] - a[..., :2])
    seg = np.array([p[i][hit[i]][[0, -1]] for i in tris_cut]).reshape(-1, 2, 2) - (x, y)
    open_ = 0
    for k in range(rays):
        d = 2 * math.pi * (k + 0.37) / rays
        c = -math.sin(d) * seg[..., 0] + math.cos(d) * seg[..., 1]              # side of the ray
        f = math.cos(d) * seg[..., 0] + math.sin(d) * seg[..., 1]               # how far along it
        cross = c[:, 0] * c[:, 1] <= 0
        w = np.abs(c[:, 0]) / np.maximum(np.abs(c[:, 0]) + np.abs(c[:, 1]), 1e-9)
        open_ += not (cross & (f[:, 0] * (1 - w) + f[:, 1] * w > 0)).any()
    return open_


def check(more: dict | None) -> list:
    """Houses with a high part one can look into from outside, below its roof and without a wall: (house, x, y, directions)."""
    V, _, bi, st, meta = load_buildings()
    dem, busy, leave, floors = ground_heights(), _ways(), skipped(meta), ground_floors(V, meta)
    bad = []
    for b in range(len(meta)):
        q = bi == b
        if b in leave or not q.any() or not len(floors.get(b, ())):
            continue
        W = V[q & (st == 0)]
        if more is not None:
            W = np.concatenate([W, more["verts"][more["bldg_idx"] == b]])
        for p, T, _, _ in open_parts(b, V[q], st[q], _join(floors[b]), dem, busy):
            c = shapely.maximum_inscribed_circle(p).coords[0]
            z = float(_height(T, *np.array(p.exterior.segmentize(0.5).coords).T).min()) - 0.35          # just below the lowest eave
            n = looks_out(W.astype(float), *c, z)
            if n > 1:                                                # one of 24 may slip through the seam of a corner
                bad.append((b, round(c[0], 1), round(c[1], 1), n))
    return bad


if __name__ == "__main__":
    if sys.argv[1:] == ["check"]:
        found = check(load())
        print(f"[walls] {len(found)} parts of houses without walls", found[:20])
        sys.exit(bool(found))
    build()
