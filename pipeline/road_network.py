"""Vector street network of Kilchberg: continuous, smooth streets with one cross-section on the ground and on bridges.

The source map stores streets as short, slightly jagged polylines that stop at every junction and at both ends of
every bridge. This module joins them into long strokes (Seestrasse, Dorfstrasse incl. its viaduct, ...), smooths each
stroke as a whole, gives it a realistic width that only ever changes gradually, and hands the result to

  * the ground painter  -> quarter-metre signed-distance fields (`build_street_fields`)
  * the bridge builder  -> centre line, width and deck height along every elevated stretch (`Stroke.elev`)
  * the traffic paths   -> the same centre lines the asphalt is painted from
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from numba import njit, prange
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point
from shapely.ops import linemerge, unary_union

from .config import E_MAX, E_MIN, N_MAX, N_MIN, RAW_CACHE_DIR
from .extract_scene import _iter_linestrings, _load_mvt_features

STEP = 0.5                       # metres between centre-line samples
FIELD_RES = 0.25                 # metres per cell of the exported distance fields
FIELD_W = int(round((E_MAX - E_MIN) / FIELD_RES))
FIELD_H = int(round((N_MAX - N_MIN) / FIELD_RES))

# kind -> (rank, half carriageway width, sidewalk width per side)
KINDS: dict[str, tuple[int, float, float]] = {
    "motorway": (9, 5.60, 0.0),
    "ramp": (8, 2.90, 0.0),
    "main": (6, 3.90, 1.80),       # Seestrasse and other cantonal roads
    "collector": (5, 2.95, 1.40),  # Dorfstrasse, Alte Landstrasse, Bahnhofstrasse ...
    "street": (3, 2.35, 0.0),      # residential streets
    "access": (2, 1.70, 0.0),      # driveways and service lanes
}
PATH_KINDS: dict[str, tuple[int, float, float]] = {
    "track": (2, 1.35, 0.0),       # gravel farm track
    "foot": (1, 0.95, 0.0),        # paved footway
    "trail": (0, 0.75, 0.0),       # natural path
}
RAIL_KINDS: dict[str, tuple[int, float, float]] = {"rail": (1, 1.55, 0.0)}
KIND_TABLES = {"street": KINDS, "path": PATH_KINDS, "rail": RAIL_KINDS}
KIND_ID = {k: i for i, k in enumerate(KINDS)}


@dataclass
class Stroke:
    """One continuous street from end to end."""
    e: np.ndarray
    n: np.ndarray
    s: np.ndarray
    hw: np.ndarray            # half carriageway width
    sw: np.ndarray            # sidewalk width per side
    kind: np.ndarray          # KIND_ID per sample
    elev: np.ndarray          # True where the street runs on a bridge
    rank: int
    marks: bool = False       # carries a centre line
    joints: list = field(default_factory=list)   # (s, other stroke id, rank of the other)

    @property
    def length(self) -> float:
        return float(self.s[-1])


def _kind_of(props: dict, group: str = "street") -> str | None:
    cls = props.get("class")
    if group == "rail":
        return "rail" if cls == "rail" else None
    if group == "path":
        if props.get("subclass") == "steps":
            return None
        if cls == "track":
            return "track"
        if cls in ("footway", "path"):
            return "trail" if props.get("surface") == "unpaved" else "foot"
        return None
    if cls == "motorway":
        return "ramp" if props.get("ramp") else "motorway"
    if cls in ("primary", "secondary", "tertiary"):
        return "main"
    if cls == "minor":
        return "collector" if props.get("is_route") == 11 else "street"
    if cls == "service":
        return "access"
    return None


def _smooth_open(v: np.ndarray, sigma: float) -> np.ndarray:
    """Gaussian smoothing of an open curve with fixed end points and without the usual shrinking of bends."""
    if len(v) < 5:
        return v.copy()
    pad = min(len(v) - 1, int(4 * sigma) + 2)

    def g(a):
        lo = 2.0 * a[0] - a[1 : pad + 1][::-1]
        hi = 2.0 * a[-1] - a[-pad - 1 : -1][::-1]
        return ndimage.gaussian_filter1d(np.concatenate([lo, a, hi]), sigma, mode="nearest")[pad:-pad]

    a = g(v)
    out = 2.0 * a - g(a)
    out[0], out[-1] = v[0], v[-1]
    return out


def _resample(pts: np.ndarray, step: float) -> tuple[np.ndarray, np.ndarray]:
    seg = np.hypot(np.diff(pts[:, 0]), np.diff(pts[:, 1]))
    s = np.concatenate([[0.0], np.cumsum(seg)])
    n = max(2, int(round(s[-1] / step)) + 1)
    t = np.linspace(0.0, s[-1], n)
    return np.stack([np.interp(t, s, pts[:, 0]), np.interp(t, s, pts[:, 1])], 1), t


def _source_edges(cache_dir: Path, group: str = "street"):
    """Nodes the ground streets among themselves; bridges stay separate so they never connect to what they cross."""
    mvt = _load_mvt_features(cache_dir)
    ground, bridges = [], []
    for g, p in mvt.get("transportation", []):
        kind = _kind_of(p, group)
        if kind is None or p.get("subclass") == "steps":
            continue
        layer = int(p.get("layer") or 0)
        if p.get("brunnel") == "tunnel" or layer < 0:
            continue
        for ls in _iter_linestrings(g):
            if ls.length < 0.3:
                continue
            (bridges if p.get("brunnel") == "bridge" else ground).append((ls, kind))

    edges: list[tuple[np.ndarray, str, bool]] = []
    noded = unary_union([ls for ls, _ in ground])
    tree_pts, tree_kind = [], []
    for ls, kind in ground:
        q, _ = _resample(np.asarray(ls.coords)[:, :2], 1.0)
        tree_pts.append(q)
        tree_kind += [kind] * len(q)
    tree = cKDTree(np.concatenate(tree_pts))
    by_kind: dict[str, list[LineString]] = {}
    for piece in _iter_linestrings(noded):
        q, _ = _resample(np.asarray(piece.coords)[:, :2], 1.0)
        mid = q[len(q) // 4 : max(len(q) // 4 + 1, 3 * len(q) // 4 + 1)]
        ks = [tree_kind[i] for i in tree.query(mid)[1]]
        by_kind.setdefault(max(set(ks), key=ks.count), []).append(piece)
    for kind, lines in by_kind.items():
        for ls in lines:
            edges.append((np.asarray(ls.coords)[:, :2], kind, False))
    by_b: dict[str, list[LineString]] = {}
    for ls, kind in bridges:
        by_b.setdefault(kind, []).append(ls)
    for kind, lines in by_b.items():
        u = unary_union(lines)
        for ls in _iter_linestrings(u if u.geom_type == "LineString" else linemerge(u)):
            edges.append((np.asarray(ls.coords)[:, :2], kind, True))
    return edges


def _join_edges(edges, kinds):
    """Pair edges that continue straight through a node, so a street stays one stroke across junctions and bridges."""
    ends = np.array([e[0][0] for e in edges] + [e[0][-1] for e in edges])
    m = len(edges)
    tree = cKDTree(ends)
    node = -np.ones(2 * m, dtype=int)
    k = 0
    for i in range(2 * m):
        if node[i] >= 0:
            continue
        stack = [i]
        node[i] = k
        while stack:
            for j in tree.query_ball_point(ends[stack.pop()], 0.9):
                if node[j] < 0:
                    node[j] = k
                    stack.append(j)
        k += 1

    def heading(edge_end):
        pts = edges[edge_end % m][0]
        pts = pts if edge_end < m else pts[::-1]
        seg = np.hypot(np.diff(pts[:, 0]), np.diff(pts[:, 1]))
        s = np.concatenate([[0.0], np.cumsum(seg)])
        t = min(7.0, s[-1])
        return math.atan2(np.interp(t, s, pts[:, 1]) - pts[0, 1], np.interp(t, s, pts[:, 0]) - pts[0, 0])

    at_node: dict[int, list[int]] = {}
    for i in range(2 * m):
        at_node.setdefault(node[i], []).append(i)
    mate = {}
    for members in at_node.values():
        cand = []
        for a_i in range(len(members)):
            for b_i in range(a_i + 1, len(members)):
                a, b = members[a_i], members[b_i]
                if a % m == b % m:
                    continue
                turn = abs((heading(a) - heading(b) + math.pi + math.pi) % (2 * math.pi) - math.pi)
                turn = math.degrees(turn)
                ka, kb = edges[a % m][1], edges[b % m][1]
                limit = 115.0 if len(members) == 2 else (48.0 if ka == kb else 32.0)
                if turn <= limit:
                    cand.append((turn + 14.0 * abs(kinds[ka][0] - kinds[kb][0]), a, b))
        for _, a, b in sorted(cand):
            if a not in mate and b not in mate:
                mate[a], mate[b] = b, a

    used = [False] * m
    chains = []
    order = sorted(range(2 * m), key=lambda i: i in mate)      # start at true ends first, loops last
    for start in order:
        if used[start % m]:
            continue
        chain, cur = [], start
        while not used[cur % m]:
            used[cur % m] = True
            chain.append((cur % m, cur < m))
            nxt = mate.get(cur + m if cur < m else cur - m)
            if nxt is None:
                break
            cur = nxt
        chains.append(chain)
    return chains


def build_strokes(cache_dir: Path = RAW_CACHE_DIR, bldg_union=None, group: str = "street") -> list[Stroke]:
    kinds_tab = KIND_TABLES[group]
    kid = {k: i for i, k in enumerate(kinds_tab)}
    sigma = {"street": 7.0, "path": 5.0, "rail": 18.0}[group]
    edges = _source_edges(cache_dir, group)
    raw = []
    for chain in _join_edges(edges, kinds_tab):
        pts, kinds, elev = [], [], []
        for idx, fwd in chain:
            p, kind, is_b = edges[idx]
            p = p if fwd else p[::-1]
            q, _ = _resample(p, STEP)
            q = q if not pts else q[1:]
            pts.append(q)
            kinds += [kid[kind]] * len(q)
            elev += [is_b] * len(q)
        xy = np.concatenate(pts)
        length = float(np.hypot(*np.diff(xy, axis=0).T).sum())
        rank = int(np.median([list(kinds_tab.values())[k][0] for k in kinds]))
        raw.append((rank, length, xy, np.array(kinds), np.array(elev)))
    raw.sort(key=lambda r: (-r[0], -r[1]))

    kind_tab = list(kinds_tab.values())
    strokes: list[Stroke] = []
    done_pts, done_ref = [], []
    tree = None
    for rank, length, xy, kinds, elev in raw:
        if length < 4.0:
            continue
        e = _smooth_open(xy[:, 0], sigma)
        n = _smooth_open(xy[:, 1], sigma)
        # Keep within a kerb's width of the surveyed line even in tight bends.
        d = np.hypot(e - xy[:, 0], n - xy[:, 1])
        f = np.minimum(1.0, 0.9 / np.maximum(d, 1e-6))
        f = ndimage.gaussian_filter1d(f, 4.0, mode="nearest")
        e = xy[:, 0] + (e - xy[:, 0]) * f
        n = xy[:, 1] + (n - xy[:, 1]) * f
        # A side street ends exactly on the (already smoothed) street it joins.
        joints = []
        s_tmp = np.concatenate([[0.0], np.cumsum(np.hypot(np.diff(e), np.diff(n)))])
        if tree is not None and group == "street":
            for at_start in (True, False):
                i0 = 0 if at_start else -1
                dist, j = tree.query([e[i0], n[i0]])
                if dist < 2.6:
                    tgt = all_pts[j]
                    ds = s_tmp if at_start else s_tmp[-1] - s_tmp
                    w = np.clip(1.0 - ds / 14.0, 0.0, 1.0)
                    w = w * w * (3.0 - 2.0 * w)
                    de, dn = tgt[0] - e[i0], tgt[1] - n[i0]
                    e, n = e + w * de, n + w * dn
                    joints.append((0.0 if at_start else float(s_tmp[-1]), int(all_ref[j][0]), int(all_ref[j][1])))
        q, s = _resample(np.stack([e, n], 1), STEP)
        t_old = np.linspace(0.0, s[-1], len(kinds))
        ki = kinds[np.clip(np.searchsorted(t_old, s), 0, len(kinds) - 1)]
        el = elev[np.clip(np.searchsorted(t_old, s), 0, len(elev) - 1)]
        # Widths follow the street class, but a short stretch never gets its own width: transitions take ~25 m.
        hw0 = np.array([kind_tab[k][1] for k in ki])
        sw0 = np.array([kind_tab[k][2] for k in ki])
        hw = ndimage.gaussian_filter1d(hw0, 10.0 / STEP, mode="nearest")
        sw = ndimage.gaussian_filter1d(sw0, 6.0 / STEP, mode="nearest")
        if el.any():                                   # one constant cross-section over the whole bridge
            wb = ndimage.gaussian_filter1d(el.astype(float), 12.0 / STEP, mode="nearest")
            wb = np.clip(wb / 0.5, 0.0, 1.0)
            hw = hw * (1 - wb) + wb * float(np.median(hw0[el]))
            sw = sw * (1 - wb) + wb * float(np.median(sw0[el]))
        st = Stroke(q[:, 0], q[:, 1], s, hw, sw, ki, el, rank, joints=joints)
        sid = len(strokes)
        strokes.append(st)
        done_pts.append(q)
        done_ref.append(np.stack([np.full(len(q), sid), np.arange(len(q))], 1))
        all_pts = np.concatenate(done_pts)
        all_ref = np.concatenate(done_ref)
        tree = cKDTree(all_pts)

    # Narrow a street gently where houses stand close to it.
    if bldg_union is not None:
        for st in strokes:
            clear = np.array([bldg_union.distance(Point(a, b)) for a, b in zip(st.e[::4], st.n[::4])])
            clear = np.interp(st.s, st.s[::4], clear)
            clear = ndimage.gaussian_filter1d(ndimage.minimum_filter1d(clear, 9), 5.0, mode="nearest")
            st.sw = np.clip(np.minimum(st.sw, clear - st.hw - 0.35), 0.0, None)
            st.sw = ndimage.gaussian_filter1d(np.where(st.sw < 0.55, 0.0, st.sw), 4.0, mode="nearest")
            st.hw = np.maximum(1.25, np.minimum(st.hw, np.maximum(1.25, clear - 0.35)))
            st.hw = ndimage.gaussian_filter1d(st.hw, 5.0, mode="nearest")

    # Register the joints on the street being joined as well.
    for sid, st in enumerate(strokes):
        for s_here, other, idx in list(st.joints):
            if other != sid:
                strokes[other].joints.append((float(strokes[other].s[min(idx, len(strokes[other].s) - 1)]), sid, -1))
    for st in strokes:
        km = np.array([kind_tab[k][0] for k in st.kind])
        st.marks = bool(st.length > 140.0 and np.mean(km >= 5) > 0.6)
    return strokes


# ---------------------------------------------------------------------------------------------------------------------
# Quarter-metre fields
# ---------------------------------------------------------------------------------------------------------------------
@njit(cache=True)
def _stamp(x, y, hw, sw, sid, base, off, reach, fw, fh, res, d1, w1, i1, g1, d2, w2, i2):
    """For every cell keep the two nearest *different* strokes and the index of the nearest centre-line segment."""
    for k in range(len(off) - 1):
        a, b = off[k], off[k + 1]
        idk = sid[k]
        for i in range(a, b - 1):
            x0, y0, x1, y1 = x[i], y[i], x[i + 1], y[i + 1]
            dx, dy = x1 - x0, y1 - y0
            l2 = dx * dx + dy * dy
            if l2 < 1e-12:
                continue
            r = reach + max(hw[i], hw[i + 1])
            c0 = max(0, int((min(x0, x1) - r) / res))
            c1 = min(fw, int((max(x0, x1) + r) / res) + 2)
            r0 = max(0, int((min(y0, y1) - r) / res))
            r1 = min(fh, int((max(y0, y1) + r) / res) + 2)
            for rr in range(r0, r1):
                uy = (rr + 0.5) * res - y0
                for cc in range(c0, c1):
                    ux = (cc + 0.5) * res - x0
                    t = (ux * dx + uy * dy) / l2
                    tc = 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)
                    ex, ey = ux - tc * dx, uy - tc * dy
                    c = math.sqrt(ex * ex + ey * ey) - (hw[i] + tc * (hw[i + 1] - hw[i]))
                    if c > reach:
                        continue
                    w = c - (sw[i] + tc * (sw[i + 1] - sw[i]))
                    if i1[rr, cc] == idk:
                        if c < d1[rr, cc]:
                            d1[rr, cc] = c; w1[rr, cc] = w; g1[rr, cc] = base[k] + (i - a)
                    elif c < d1[rr, cc]:
                        d2[rr, cc] = d1[rr, cc]; w2[rr, cc] = w1[rr, cc]; i2[rr, cc] = i1[rr, cc]
                        d1[rr, cc] = c; w1[rr, cc] = w; i1[rr, cc] = idk; g1[rr, cc] = base[k] + (i - a)
                    elif i2[rr, cc] == idk:
                        if c < d2[rr, cc]:
                            d2[rr, cc] = c; w2[rr, cc] = w
                    elif c < d2[rr, cc]:
                        d2[rr, cc] = c; w2[rr, cc] = w; i2[rr, cc] = idk


@njit(cache=True, parallel=True)
def _round_union(d1, d2, i1, i2, jx, jy, ja, jb, jr, cell_start, cell_items, gw, gcell, res, out):
    """Union of the two nearest streets with a circular kerb return, only where the two really meet."""
    fh, fw = d1.shape
    for rr in prange(fh):
        for cc in range(fw):
            a, b = d1[rr, cc], d2[rr, cc]
            o = min(a, b)
            if i2[rr, cc] >= 0 and o < 9.0:
                px, py = (cc + 0.5) * res, (rr + 0.5) * res
                g = int(py / gcell) * gw + int(px / gcell)
                r = 0.0
                ia, ib = i1[rr, cc], i2[rr, cc]
                for q in range(cell_start[g], cell_start[g + 1]):
                    j = cell_items[q]
                    if (ja[j] == ia and jb[j] == ib) or (ja[j] == ib and jb[j] == ia):
                        dd = math.hypot(px - jx[j], py - jy[j])
                        t = min(1.0, max(0.0, (24.0 - dd) / 9.0))
                        r = max(r, jr[j] * t * t * (3.0 - 2.0 * t))
                if r > 0.05:
                    u, v = max(0.0, r - a), max(0.0, r - b)
                    o = max(r, min(a, b)) - math.sqrt(u * u + v * v)
                    o = min(o, a, b)
            out[rr, cc] = o


def _nearest_two(strokes: list[Stroke], reach: float, overlap: float = 4.0):
    """Stamp all ground-level stretches (bridges are left out except for a short overlap below their ends)."""
    xs, ys, hs, ws, off, sid, base = [], [], [], [], [0], [], []
    first = np.concatenate([[0], np.cumsum([len(st.e) for st in strokes])])
    for k, st in enumerate(strokes):
        g = ~st.elev
        if st.elev.any():
            g = ~ndimage.binary_erosion(st.elev, iterations=int(round(overlap / STEP)), border_value=1)
        lab, cnt = ndimage.label(g)
        for q in range(1, cnt + 1):
            ii = np.nonzero(lab == q)[0]
            if len(ii) < 3:
                continue
            xs.append(st.e[ii] - E_MIN); ys.append(st.n[ii] - N_MIN)
            hs.append(st.hw[ii]); ws.append(st.sw[ii])
            off.append(off[-1] + len(ii)); sid.append(k); base.append(int(first[k] + ii[0]))
    x, y, h, w = (np.concatenate(a).astype(np.float64) for a in (xs, ys, hs, ws))
    shape = (FIELD_H, FIELD_W)
    big = 50.0
    d1, w1, d2, w2 = (np.full(shape, big, np.float32) for _ in range(4))
    i1 = np.full(shape, -1, np.int16); i2 = np.full(shape, -1, np.int16)
    g1 = np.full(shape, -1, np.int32)
    _stamp(x, y, h, w, np.array(sid), np.array(base), np.array(off), reach, FIELD_W, FIELD_H, FIELD_RES,
           d1, w1, i1, g1, d2, w2, i2)
    return d1, w1, i1, g1, d2, w2, i2


def _store(out_dir: Path, name: str, arr: np.ndarray) -> None:
    """North-up like every other grid; distances are stored in whole millimetres."""
    if arr.dtype != np.int32:
        arr = np.round(arr * 1000.0).astype(np.int16)
    np.save(out_dir / f"{name}.npy", np.ascontiguousarray(arr[::-1]))


def build_simple_fields(strokes: list[Stroke], out_dir: Path, name: str, blend: float) -> None:
    """Paths and tracks: union of all strokes with softly blended crossings, plus the nearest segment index."""
    d1, _, _, g1, d2, _, i2 = _nearest_two(strokes, 6.0)
    h = np.clip(blend - np.abs(d1 - d2), 0.0, None) / blend
    d1 -= np.where(i2 >= 0, h * h * blend * 0.25, 0.0)
    out_dir.mkdir(parents=True, exist_ok=True)
    _store(out_dir, f"{name}_sdf", np.clip(d1, -8, 10))
    _store(out_dir, f"{name}_seg", g1)


def build_street_fields(strokes: list[Stroke], out_dir: Path) -> dict[str, np.ndarray]:
    """Write carriageway / sidewalk signed distances and the nearest centre-line segment of every quarter metre."""
    d1, w1, i1, g1, d2, w2, i2 = _nearest_two(strokes, 10.0)
    shape = d1.shape
    jx, jy, ja, jb, jr = [], [], [], [], []
    for k, st in enumerate(strokes):
        for s_here, other, idx in st.joints:
            if idx < 0 or other == k:
                continue
            i = 0 if s_here < 1.0 else -1
            jx.append(st.e[i] - E_MIN); jy.append(st.n[i] - N_MIN); ja.append(k); jb.append(other)
            jr.append(min(5.5, 0.9 * (st.hw[i] + float(np.median(strokes[other].hw)))))
    # streets that cross each other
    kd = [cKDTree(np.stack([st.e, st.n], 1)) for st in strokes]
    boxes = [(st.e.min(), st.n.min(), st.e.max(), st.n.max()) for st in strokes]
    for a in range(len(strokes)):
        for b in range(a + 1, len(strokes)):
            A, B = boxes[a], boxes[b]
            if A[0] > B[2] or B[0] > A[2] or A[1] > B[3] or B[1] > A[3]:
                continue
            dd, ii = kd[a].query(np.stack([strokes[b].e, strokes[b].n], 1), distance_upper_bound=0.8)
            hit = np.isfinite(dd)
            if not hit.any():
                continue
            lab, cnt = ndimage.label(hit)
            for q in range(1, cnt + 1):
                m = np.nonzero(lab == q)[0]
                i = m[np.argmin(dd[m])]
                if strokes[b].elev[i] or strokes[a].elev[ii[i]]:
                    continue
                p = (strokes[b].e[i] - E_MIN, strokes[b].n[i] - N_MIN)
                if any(ja[t] in (a, b) and jb[t] in (a, b) and math.hypot(jx[t] - p[0], jy[t] - p[1]) < 6.0 for t in range(len(jx))):
                    continue
                jx.append(p[0]); jy.append(p[1]); ja.append(a); jb.append(b)
                jr.append(min(5.0, 0.8 * (strokes[a].hw[ii[i]] + strokes[b].hw[i])))
    jx, jy, jr = (np.array(v, dtype=np.float64) for v in (jx, jy, jr))
    ja, jb = np.array(ja), np.array(jb)
    gcell = 32.0
    gw, gh = int((E_MAX - E_MIN) / gcell) + 2, int((N_MAX - N_MIN) / gcell) + 2
    items: list[list[int]] = [[] for _ in range(gw * gh)]
    for j in range(len(jx)):
        cx, cy = int(jx[j] / gcell), int(jy[j] / gcell)
        for gy in range(max(0, cy - 1), min(gh, cy + 2)):
            for gx in range(max(0, cx - 1), min(gw, cx + 2)):
                items[gy * gw + gx].append(j)
    start = np.concatenate([[0], np.cumsum([len(i) for i in items])]).astype(np.int64)
    flat = np.array([j for i in items for j in i], dtype=np.int64)
    carr = np.empty(shape, np.float32); walk = np.empty(shape, np.float32)
    _round_union(d1, d2, i1, i2, jx, jy, ja, jb, jr, start, flat, gw, gcell, FIELD_RES, carr)
    _round_union(w1, w2, i1, i2, jx, jy, ja, jb, jr, start, flat, gw, gcell, FIELD_RES, walk)
    walk = np.minimum(walk, carr)
    out_dir.mkdir(parents=True, exist_ok=True)
    _store(out_dir, "street_carr", np.clip(carr, -8, 10))
    _store(out_dir, "street_walk", np.clip(walk, -10, 10))
    _store(out_dir, "street_seg", g1)
    return {"joints": np.stack([jx, jy, jr], 1), "ja": ja, "jb": jb}


def save_strokes(strokes: list[Stroke], path: Path) -> None:
    off = np.concatenate([[0], np.cumsum([len(s.e) for s in strokes])])
    np.savez_compressed(
        path, off=off, e=np.concatenate([s.e for s in strokes]), n=np.concatenate([s.n for s in strokes]),
        s=np.concatenate([s.s for s in strokes]), hw=np.concatenate([s.hw for s in strokes]),
        sw=np.concatenate([s.sw for s in strokes]), kind=np.concatenate([s.kind for s in strokes]),
        elev=np.concatenate([s.elev for s in strokes]), rank=np.array([s.rank for s in strokes]),
        marks=np.array([s.marks for s in strokes]),
        joints=json.dumps([[list(map(float, j)) for j in s.joints] for s in strokes]),
    )


def load_strokes(path: Path) -> list[Stroke]:
    z = np.load(path, allow_pickle=False)
    off = z["off"]
    joints = json.loads(str(z["joints"]))
    arr = {k: z[k] for k in ("e", "n", "s", "hw", "sw", "kind", "elev")}
    out = []
    for i in range(len(off) - 1):
        a, b = off[i], off[i + 1]
        out.append(Stroke(*(arr[k][a:b] for k in ("e", "n", "s", "hw", "sw", "kind", "elev")),
                          rank=int(z["rank"][i]), marks=bool(z["marks"][i]),
                          joints=[(j[0], int(j[1]), int(j[2])) for j in joints[i]]))
    return out
