"""The ways of the town for its people and vehicles, taken from the streets, pavements, paths and steps as they are drawn.

    python3 -m pipeline.town_network           # writes docs/data/kilchberg_town.json (needs pipeline.town_ground first)

Streets become segments between junctions with one lane per direction and a curve for every turn; pavements follow the
drawn kerb, streets without one are walked along their edge. Zebras, street mouths and quiet streets carry crossings,
and every front door hangs on the net by a way around walls, hedges and houses.
"""

from __future__ import annotations

import collections
import heapq
import json
import math
from pathlib import Path

import numpy as np
from numba import njit
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.geometry import LineString
from shapely.strtree import STRtree

from . import road_network as rn
from . import town_ground as tg
from .config import CENTER_E, CENTER_N, E_MIN, N_MAX, RAW_CACHE_DIR, DOCS_DIR

STREETS = RAW_CACHE_DIR / "scene_streets"
EDGE = 0.45                          # metres from the edge of a street without pavement that people keep
FAST = (rn.KIND_ID["motorway"], rn.KIND_ID["ramp"])


def pick(a, e, n, res=0.5):
    r = np.clip(((N_MAX - np.asarray(n)) / res).astype(int), 0, a.shape[0] - 1)
    c = np.clip(((np.asarray(e) - E_MIN) / res).astype(int), 0, a.shape[1] - 1)
    return np.asarray(a[r, c])


def smooth_pick(a, e, n, res=0.5):
    return ndimage.map_coordinates(a, [(N_MAX - np.asarray(n)) / res - 0.5, (np.asarray(e) - E_MIN) / res - 0.5], order=1, mode="nearest")


def length(p) -> float:
    return float(np.hypot(*np.diff(p[:, :2], axis=0).T).sum()) if len(p) > 1 else 0.0


def along(p) -> np.ndarray:
    return np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(p[:, :2], axis=0).T))])


def cut(p, a, b):
    """Part of a polyline between two distances."""
    s = along(p)
    a, b = max(0.0, a), min(s[-1], b)
    keep = (s > a + 1e-6) & (s < b - 1e-6)
    at = lambda q: np.array([np.interp(q, s, p[:, k]) for k in range(p.shape[1])])
    return np.vstack([at(a), p[keep], at(b)])


def resample(p, step):
    s = along(p)
    if s[-1] < 1e-6:
        return p[:1]
    t = np.linspace(0, s[-1], max(2, int(round(s[-1] / step)) + 1))
    return np.stack([np.interp(t, s, p[:, k]) for k in range(p.shape[1])], 1)


def thin(p, tol=0.06):
    """Fewer points for the same line (east, north and height)."""
    keep = np.zeros(len(p), bool)
    keep[[0, -1]] = True
    todo = [(0, len(p) - 1)]
    while todo:
        a, b = todo.pop()
        if b - a < 2:
            continue
        d = p[b] - p[a]
        q = p[a + 1:b] - p[a]
        w = np.array([1.0, 1.0, 0.6])[: p.shape[1]]
        t = np.clip((q[:, :2] @ d[:2]) / max(d[:2] @ d[:2], 1e-9), 0, 1)
        off = np.linalg.norm((q - t[:, None] * d) * w, axis=1)
        i = int(off.argmax())
        if off[i] > tol:
            keep[a + 1 + i] = True
            todo += [(a, a + 1 + i), (a + 1 + i, b)]
    return p[keep]


class Town:
    def __init__(self):
        mm = lambda p: np.load(p, mmap_mode="r")
        self.kind = np.load(STREETS / "ground_kind.npy")
        self.carr = tg.half(mm(STREETS / "street_carr.npy"), np.mean).astype(np.float32) / 1000
        self.walk = tg.half(mm(STREETS / "street_walk.npy"), np.mean).astype(np.float32) / 1000
        self.dem = np.load(STREETS / "dem_streets_05m.npy").astype(np.float32)
        self.model = ndimage.binary_erosion(np.asarray(mm(RAW_CACHE_DIR / "scene_05m" / "diorama_mask.npy")) > 0, iterations=3)
        from types import SimpleNamespace

        from .bridges import build_bridges
        from .smooth_ground import StreetData
        sd = StreetData()
        self.strokes, self.paths = sd.strokes, sd.path_strokes
        self.deck = {}
        for q in build_bridges(SimpleNamespace(streets=sd, dem=self.dem, diorama_mask=mm(RAW_CACHE_DIR / "scene_05m" / "diorama_mask.npy")))["info"]:
            if q["group"] in ("street", "path"):
                L = (self.strokes if q["group"] == "street" else self.paths)[q["stroke"]]
                z = self.deck.setdefault((q["group"], q["stroke"]), np.full(len(L.e), np.nan))
                z[q["i0"]:q["i1"] + 1] = q["z"]
        self.below = tg.below_lanes(self.strokes, self.dem, self.carr, self.walk)
        self.crossings = [(int(a), float(b)) for a, b in np.load(STREETS / "crossings.npy")]

    def line(self, group, k):
        """Centre line with heights: the bridge deck where there is one, the ground elsewhere."""
        st = (self.strokes if group == "street" else self.paths)[k]
        z = smooth_pick(self.dem, st.e, st.n).astype(float)
        d = self.deck.get((group, k))
        if d is not None:
            z = np.where(np.isfinite(d), d, z)
        return np.stack([st.e, st.n, z], 1)


# ---------------------------------------------------------------------------------------------------------- streets

class Find:
    def __init__(self):
        self.p = {}

    def __call__(self, a):
        self.p.setdefault(a, a)
        while self.p[a] != a:
            self.p[a] = self.p[self.p[a]]
            a = self.p[a]
        return a

    def join(self, a, b):
        self.p[self(a)] = self(b)


def drive_net(t: Town):
    """Segments between junctions, junctions with their arms, lanes and the curves of all turns."""
    F, at, cuts = Find(), {}, collections.defaultdict(dict)

    def mark(k, s):
        s = round(min(max(s, 0.0), t.strokes[k].length), 1)
        for q in cuts[k]:
            if abs(q - s) < 1.5:
                return (k, q)
        cuts[k][s] = 1
        return (k, s)

    for k, st in enumerate(t.strokes):
        if st.kind[0] in FAST:
            continue
        mark(k, 0.0), mark(k, st.length)
        for s, o, i in st.joints:
            if i >= 0 and o != k and t.strokes[o].kind[0] not in FAST:
                so = float(t.strokes[o].s[min(i, len(t.strokes[o].s) - 1)])
                F.join(mark(k, s), mark(o, so))
    ids = [k for k, st in enumerate(t.strokes) if st.kind[0] not in FAST]      # streets that cross without a joint
    trees = {k: cKDTree(np.stack([t.strokes[k].e, t.strokes[k].n], 1)) for k in ids}
    for a in ids:
        for b in ids:
            if b <= a:
                continue
            A, B = t.strokes[a], t.strokes[b]
            if A.e.min() > B.e.max() or B.e.min() > A.e.max() or A.n.min() > B.n.max() or B.n.min() > A.n.max():
                continue
            d, i = trees[a].query(np.stack([B.e, B.n], 1), distance_upper_bound=0.6)
            hit, cnt = ndimage.label(np.isfinite(d))
            for q in range(1, cnt + 1):
                m = np.nonzero(hit == q)[0]
                m = m[np.argmin(d[m])]
                if not (A.elev[i[m]] or B.elev[m]) and len(np.nonzero(hit == q)[0]) < 12:
                    F.join(mark(a, float(A.s[i[m]])), mark(b, float(B.s[m])))
    segs = []
    for k in ids:
        st, L = t.strokes[k], t.line("street", k)
        c = sorted(cuts[k])
        ins = pick(t.model, st.e, st.n)
        for a, b in zip(c[:-1], c[1:]):
            ia, ib = int(round(a / st.length * (len(st.s) - 1))), int(round(b / st.length * (len(st.s) - 1)))
            if ib - ia < 2:
                F.join((k, a), (k, b))
                continue
            lab, cnt = ndimage.label(ins[ia:ib + 1])
            for q in range(1, cnt + 1):
                m = np.nonzero(lab == q)[0] + ia
                if len(m) < 12 and not (m[0] == ia and m[-1] == ib):
                    continue
                na = (k, a) if m[0] == ia else ("edge", k, int(m[0]))
                nb = (k, b) if m[-1] == ib else ("edge", k, int(m[-1]))
                w = slice(m[0], m[-1] + 1)
                segs.append(dict(stroke=k, a=na, b=nb, s0=float(st.s[m[0]]), pts=L[w].copy(), hw=float(np.median(st.hw[w])), sw=float(np.median(st.sw[w])),
                                 kind=int(np.median(st.kind[w])), rank=int(st.rank)))
    while True:                                                        # junctions so close that no lane fits between them are one
        deg = collections.Counter(F(s[x]) for s in segs for x in "ab")
        short = [s for s in segs if F(s["a"]) != F(s["b"]) and deg[F(s["a"])] > 2 and deg[F(s["b"])] > 2 and length(s["pts"]) < 2.2 * s["hw"] + 7.0]
        if not short:
            break
        s = min(short, key=lambda s: length(s["pts"]))
        F.join(s["a"], s["b"])
        s["inner"] = True
        segs.remove(s)
    segs = [s for s in segs if not (F(s["a"]) == F(s["b"]) and length(s["pts"]) < 40)]
    names = {}
    for s in segs:
        for x in "ab":
            r = F(s[x])
            s[x] = names.setdefault(r, len(names))
    nodes = [dict(arms=[], edge=False) for _ in names]
    for r, i in names.items():
        nodes[i]["edge"] = isinstance(r, tuple) and r[0] == "edge"
    for i, s in enumerate(segs):
        nodes[s["a"]]["arms"].append((i, 0))
        nodes[s["b"]]["arms"].append((i, 1))
    for nd in nodes:
        P = [segs[i]["pts"][0 if x == 0 else -1] for i, x in nd["arms"]]
        nd["p"] = np.mean(P, 0)
    return segs, nodes


def arm_dir(seg, end, d0=0.0, reach=6.0):
    p = seg["pts"] if end == 0 else seg["pts"][::-1]
    q = cut(p, d0, min(d0 + reach, length(p)))
    v = q[-1, :2] - q[0, :2]
    return v / max(np.linalg.norm(v), 1e-9)


def lanes(t: Town, segs, nodes):
    """How far each lane stops before its junction, and the curves across."""
    for s in segs:
        s["trim"] = [0.0, 0.0]
    for nd in nodes:
        arms = nd["arms"]
        for i, x in arms:
            s = segs[i]
            if len(arms) == 1:
                s["trim"][x] = 0.0 if nd["edge"] else 2.0
                continue
            u = arm_dir(s, x)
            need = 0.0
            end = s["pts"][0 if x == 0 else -1]
            for j, y in arms:
                if (j, y) == (i, x):
                    continue
                o = segs[j]
                v = arm_dir(o, y)
                c = float(u @ v)
                sn = max(abs(float(u[0] * v[1] - u[1] * v[0])), 0.25)
                apart = float((o["pts"][0 if y == 0 else -1][:2] - end[:2]) @ u)     # merged junctions: the other arm starts further along
                if c > -0.9:
                    need = max(need, (o["hw"] + s["hw"] * c) / sn + max(0.0, apart) + 1.6)
                else:
                    need = max(need, 0.6 + max(0.0, apart))
            s["trim"][x] = float(min(max(need, 1.0), 16.0))
    for s in segs:
        L = length(s["pts"])
        tot = sum(s["trim"])
        if tot > L - 4.0:
            f = max(0.0, L - 4.0) / tot
            s["trim"] = [v * f for v in s["trim"]]
        s["core"] = resample(cut(s["pts"], s["trim"][0], L - s["trim"][1]), 1.0)
        s["off"] = float(min(s["hw"] / 2, 1.75)) if s["hw"] > 2.6 else float(max(s["hw"] - 1.3, 0.6))


def side_line(p, off):
    """The line shifted to its right."""
    d = np.gradient(p[:, :2], axis=0)
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    q = p.copy()
    q[:, 0] += d[:, 1] * off
    q[:, 1] -= d[:, 0] * off
    return q


def lane_line(s, way):
    """way 0: from a to b, way 1: back; both keep to the right."""
    return side_line(s["core"] if way == 0 else s["core"][::-1], s["off"])


def curve(p0, d0, p1, d1):
    gap = float(np.linalg.norm(p1[:2] - p0[:2]))
    turn = float(d0 @ d1)
    k = gap * (0.36 if turn > 0.9 else 0.55 if turn > -0.2 else 0.75)
    w = np.linspace(0, 1, max(3, int(gap / 0.8) + 2))[:, None]
    a, b, c, d = p0[:2], p0[:2] + d0 * k, p1[:2] - d1 * k, p1[:2]
    q = (1 - w) ** 3 * a + 3 * (1 - w) ** 2 * w * b + 3 * (1 - w) * w ** 2 * c + w ** 3 * d
    return np.column_stack([q, p0[2] + (p1[2] - p0[2]) * w[:, 0]])


def turns(t: Town, segs, nodes):
    out = []
    for ni, nd in enumerate(nodes):
        here = []
        if len(nd["arms"]) < 2:
            continue
        for i, x in nd["arms"]:
            src = lane_line(segs[i], 0 if x == 1 else 1)
            d0 = src[-1, :2] - src[-2, :2]
            d0 /= np.linalg.norm(d0)
            for j, y in nd["arms"]:
                if (j, y) == (i, x):
                    continue
                dst = lane_line(segs[j], 0 if y == 0 else 1)
                d1 = dst[1, :2] - dst[0, :2]
                d1 /= np.linalg.norm(d1)
                if float(d0 @ d1) < -0.93 and len(nd["arms"]) > 2:
                    continue
                here.append(dict(node=ni, src=(i, 0 if x == 1 else 1), dst=(j, 0 if y == 0 else 1), pts=curve(src[-1], d0, dst[0], d1),
                                 turn=float(math.atan2(d0[0] * d1[1] - d0[1] * d1[0], d0 @ d1))))
        out += here
    return out


# --------------------------------------------------------------------------------------------------------- footways

PAVE, EDGEWAY, PATHWAY, STEPS, STATION, ZEBRA, MOUTH, CROSS, DOORWAY, LINK, TUNNEL = range(11)
WAY_NAMES = ("pavement", "edge", "path", "steps", "station", "zebra", "mouth", "cross", "door", "link", "tunnel")
ON_ROAD = (ZEBRA, MOUTH, CROSS)


def walk_cost(t: Town) -> np.ndarray:
    """Effort of every half metre for somebody on foot; 0 cannot be entered."""
    k = t.kind
    c = np.zeros(k.shape, np.float32)
    for kinds, v in (((tg.PAVEMENT, tg.PATH, tg.PLATFORM), 1.0), ((tg.YARD,), 1.2), ((tg.PARKING, tg.PARK), 1.5), ((tg.LAND,), 2.6), ((tg.PITCH,), 6.0)):
        c[np.isin(k, kinds)] = v
    solid = k >= tg.SOLID
    c[ndimage.binary_dilation(solid) & (c > 0)] *= 4.0
    road = k == tg.ROAD
    c[road & (t.carr > -(EDGE + 0.55))] = 1.5                          # the outermost strip of a street
    return c


@njit(cache=True)
def _flood(cost, sr, sc, sv, reach, best, back):
    """Cheapest way from any source to every cell (metres times effort); back holds the step towards the source."""
    h, w = cost.shape
    heap = [(0.0, 0)]
    heap.pop()
    for i in range(len(sr)):
        if sv[i] < best[sr[i], sc[i]]:
            best[sr[i], sc[i]] = sv[i]
            heapq.heappush(heap, (np.float64(sv[i]), sr[i] * w + sc[i]))
    dr = (-1, 1, 0, 0, -1, -1, 1, 1)
    dc = (0, 0, -1, 1, -1, 1, -1, 1)
    while heap:
        d, q = heapq.heappop(heap)
        r, c = q // w, q % w
        if d > best[r, c] + 1e-6:
            continue
        for j in range(8):
            a, b = r + dr[j], c + dc[j]
            if a < 0 or b < 0 or a >= h or b >= w or cost[a, b] <= 0:
                continue
            if j > 3 and (cost[r, b] <= 0 or cost[a, c] <= 0):
                continue
            nd = d + (0.5 if j < 4 else 0.70711) * 0.5 * (cost[a, b] + max(cost[r, c], 1.0))
            if nd < best[a, b] and nd < reach:
                best[a, b] = nd
                back[a, b] = j
                heapq.heappush(heap, (np.float64(nd), a * w + b))


@njit(cache=True)
def _clear(cost, r0, c0, r1, c1, top):
    """Whether the straight line between two cells stays on ground no harder than top."""
    n = int(max(abs(r1 - r0), abs(c1 - c0)) * 2) + 1
    for i in range(n + 1):
        r = int(r0 + 0.5 + (r1 - r0) * i / n)
        c = int(c0 + 0.5 + (c1 - c0) * i / n)
        if cost[r, c] <= 0 or cost[r, c] > top:
            return False
    return True


@njit(cache=True)
def _pull(cost, back, taken, r, c, most):
    """Steps back towards the source (or to ground already taken), pulled tight like a string."""
    dr = (-1, 1, 0, 0, -1, -1, 1, 1)
    dc = (0, 0, -1, 1, -1, 1, -1, 1)
    q = np.empty((most, 2), np.int64)
    q[0, 0], q[0, 1] = r, c
    m = 1
    while back[r, c] >= 0 and taken[r, c] == 0 and m < most:
        j = back[r, c]
        r, c = r - dr[j], c - dc[j]
        q[m, 0], q[m, 1] = r, c
        m += 1
    keep = [0]
    i = 0
    while i < m - 1:
        last = i + 1
        top = max(cost[q[i, 0], q[i, 1]], cost[q[i + 1, 0], q[i + 1, 1]])
        for j in range(i + 2, min(m, i + 50)):
            top = max(top, cost[q[j, 0], q[j, 1]])
            if _clear(cost, q[i, 0], q[i, 1], q[j, 0], q[j, 1], top):
                last = j
        keep.append(last)
        i = last
    return q[np.array(keep)]


def cell(e, n):
    return int((N_MAX - n) * 2), int((e - E_MIN) * 2)


def world(r, c):
    return E_MIN + (c + 0.5) / 2, N_MAX - (r + 0.5) / 2


def kerb_lines(t: Town):
    """Where people walk along streets: the middle of the drawn pavement, or the edge of a street without one."""
    from skimage import measure

    wide = np.clip(t.carr - t.walk, 0, 2.2)
    wide[(t.carr > 3) | (t.carr < -1.5)] = 0
    has = ndimage.maximum_filter(np.where(np.abs(t.carr) < 0.8, wide, 0), 5) > 0.8
    want = np.where(has, 0.72, -EDGE).astype(np.float32)
    want = ndimage.gaussian_filter(want, 2.0)
    fast = ndimage.binary_dilation(t.kind == tg.MOTORWAY, iterations=8) & ~t.below
    clear = (ndimage.distance_transform_edt(t.kind < tg.SOLID) * 0.5).astype(np.float32)
    out = []
    for c in measure.find_contours(np.maximum(t.carr - want, 0.6 - clear), 0.0):
        if len(c) < 16:
            continue
        e, n = E_MIN + (c[:, 1] + 0.5) / 2, N_MAX - (c[:, 0] + 0.5) / 2
        p = np.stack([e, n], 1)
        ring = np.allclose(p[0], p[-1])
        q = np.stack([ndimage.gaussian_filter1d(p[:-1, k] if ring else p[:, k], 1.6, mode="wrap" if ring else "nearest") for k in (0, 1)], 1)
        p = np.vstack([q, q[:1]]) if ring else q
        p = resample(p, 1.0)
        k = pick(t.kind, p[:, 0], p[:, 1])
        ok = pick(t.model, p[:, 0], p[:, 1]) & ~pick(fast, p[:, 0], p[:, 1]) & ((k < tg.SOLID) | (smooth_pick(t.carr, p[:, 0], p[:, 1]) < 0.1)) & (k != tg.RAIL)
        pave = pick(has, p[:, 0], p[:, 1])
        lab, cnt = ndimage.label(ok)
        for i in range(1, cnt + 1):
            m = np.nonzero(lab == i)[0]
            if len(m) < 5:
                continue
            g = pave[m]
            for a, b in _runs(g):
                w = m[a:min(b + 1, len(m))]
                if len(w) > 1:
                    out.append((p[w], PAVE if g[a] else EDGEWAY))
    return out


def _runs(g):
    i = np.flatnonzero(np.diff(g.astype(np.int8))) + 1
    e = np.concatenate([[0], i, [len(g)]])
    return list(zip(e[:-1], e[1:]))


def foot_lines(t: Town):
    """Paths, public stairs, platforms: (line with heights, kind, may cross the road here)."""
    from .extract_scene import _load_mvt_features

    out, over = [], []
    for k in range(len(t.paths)):
        L = t.line("path", k)
        up = t.deck.get(("path", k))
        up = np.isfinite(up) if up is not None else np.zeros(len(L), bool)
        ins = pick(t.model, L[:, 0], L[:, 1])
        g = pick(t.kind, L[:, 0], L[:, 1])
        for a, b in _runs(ins):
            if ins[a] and b - a > 4:
                out.append([L[a:b], up[a:b], g[a:b], PATHWAY])
    for g, p in _load_mvt_features(RAW_CACHE_DIR)["transportation"]:
        tunnel = p.get("brunnel") == "tunnel" and p.get("class") in ("footway", "path", "minor")
        if p.get("subclass") != "steps" and not tunnel:
            continue
        for ls in getattr(g, "geoms", [g]):
            q = np.asarray(ls.coords, float)[:, :2]
            if len(q) < 2 or length(q) < 1.0:
                continue
            q = resample(q, 0.5)
            if not pick(t.model, q[:, 0], q[:, 1]).all():
                continue
            z = smooth_pick(t.dem, q[:, 0], q[:, 1])
            if tunnel:
                z = np.linspace(z[0], z[-1], len(z))
            L = np.column_stack([q, z])
            out.append([L, np.zeros(len(L), bool), pick(t.kind, q[:, 0], q[:, 1]), TUNNEL if tunnel else STEPS])
    return out


class Ways:
    """A growing net of ways: lines are cut wherever they meet."""

    def __init__(self):
        self.lines, self.kinds, self.extra = [], [], []

    def add(self, pts, kind, **extra):
        pts = np.asarray(pts, float)
        if len(pts) > 1 and length(pts) > 0.05:
            self.lines.append(pts)
            self.kinds.append(kind)
            self.extra.append(extra)
            return len(self.lines) - 1
        return -1


def nudge(t: Town, p):
    """Move the points of a way that touch a wall or hedge onto the free ground beside it."""
    if not hasattr(t, "clear"):
        t.clear = ndimage.distance_transform_edt((t.kind < tg.SOLID) & (t.kind != tg.RAIL)) * 0.5
    r, c = ((N_MAX - p[:, 1]) * 2).astype(int), ((p[:, 0] - E_MIN) * 2).astype(int)
    q, off = p.copy(), 0
    y, x = np.mgrid[-4:5, -4:5]
    for i in np.nonzero(t.clear[r, c] < 0.6)[0]:
        w = t.clear[r[i] - 4:r[i] + 5, c[i] - 4:c[i] + 5]
        v = np.where(w >= 0.7, np.hypot(x, y), 99)
        j = np.unravel_index(int(np.argmin(v)), v.shape)
        if v[j] > 90:
            off += t.clear[r[i], c[i]] < 0.1
        else:
            q[i, 0] += x[j] * 0.5
            q[i, 1] -= y[j] * 0.5
    for k in (0, 1):
        q[:, k] = ndimage.gaussian_filter1d(q[:, k], 1.0, mode="nearest")
    q[:, 2] = smooth_pick(t.dem, q[:, 0], q[:, 1])
    return q, off / max(len(p), 1)


def walk_net(t: Town, segs, nodes, turn_list):
    W = Ways()
    z_of = lambda p: smooth_pick(t.dem, p[:, 0], p[:, 1])
    up = [(g, k) for g, k in t.deck if g == "street"]
    mid, half = [], []
    for g, k in t.deck:
        if g == "street" and t.strokes[k].kind[0] not in FAST:
            L, st = t.line(g, k), t.strokes[k]
            mid.append(L)
            half.append(np.broadcast_to(np.asarray(st.hw, float), len(L)))
    mid, half = np.vstack(mid), np.concatenate(half)
    streets = cKDTree(mid[:, :2])
    for p, k in kerb_lines(t):
        z = z_of(p)
        d, i = streets.query(p)
        over = mid[i, 2] - z
        # at the head of a bridge the kerb on the ground runs around below the ramp: nobody walks through there
        ok = ~((d < half[i] - 1.0) & (over < 4.2) & (over > (-1.0 if k == PAVE else 0.5)))
        for a, b in _runs(ok):
            if ok[a] and b - a > 1:
                W.add(np.column_stack([p, z])[a:b], k)
    for g, k in up:                                                    # the pavements of the bridges run on the deck
        st, L, d = t.strokes[k], t.line(g, k), np.isfinite(t.deck[(g, k)])
        if st.kind[0] in FAST:
            continue
        for a, b in _runs(d):
            if not d[a] or b - a < 4:
                continue
            a, b = max(0, a - 6), min(len(L), b + 6)
            for side in (1, -1):
                off = np.where(st.sw[a:b] > 0.6, st.hw[a:b] + 0.72, st.hw[a:b] - EDGE)
                W.add(resample(side_line(L[a:b], side * off[:, None][:, 0]), 1.0), PAVE if np.median(st.sw[a:b]) > 0.6 else EDGEWAY, deck=True)
    for L, high, g, kind in foot_lines(t):
        if kind == TUNNEL:
            W.add(resample(L, 1.0), kind)
            continue
        c = smooth_pick(t.carr, L[:, 0], L[:, 1])
        way = (c > -EDGE - 0.1) | high
        solid = (g >= tg.SOLID) & (g != tg.HEDGE) & ~high
        rail = (g == tg.RAIL) & ~high
        good = way & ~solid & ~rail
        runs = _runs(good)
        for j, (a, b) in enumerate(runs):
            if good[a]:
                if b - a > 1:
                    q = resample(L[a:min(b + 1, len(L))], 1.0)
                    if not high[a:b].any():
                        q, off = nudge(t, q)
                        if off > 0.15 or (kind == STEPS and (pick(t.kind, q[:, 0], q[:, 1]) >= tg.SOLID).mean() > 0.2):
                            continue
                    W.add(q, kind, deck=bool(high[a:b].any()))
            elif 0 < j < len(runs) - 1:
                if rail[a:b].any() and b - a < 80:                     # below the railway
                    q = L[max(a - 1, 0):min(b + 1, len(L))].copy()
                    q[:, 2] = np.linspace(q[0, 2], q[-1, 2], len(q))
                    W.add(q, TUNNEL)
                elif not way[a:b].all() and (b - a) < 36:
                    W.add(L[[max(a - 1, 0), min(b, len(L) - 1)]], CROSS)
    plat = np.load(RAW_CACHE_DIR / "scene_05m_derived" / "platform_sdf_05m.npy", mmap_mode="r")
    from skimage import measure
    for c in measure.find_contours(np.asarray(plat), -0.9):            # around each platform, clear of its edge
        p = np.stack([E_MIN + (c[:, 1] + 0.5) / 2, N_MAX - (c[:, 0] + 0.5) / 2], 1)
        if length(p) > 30:
            p = resample(p, 1.0)
            W.add(nudge(t, np.column_stack([p, z_of(p)]))[0], STATION)
    # crossings: zebras, the mouths of side streets, and quiet streets every now and then
    zebra = collections.defaultdict(list)
    for k, s in t.crossings:
        zebra[k].append(s)
    for i, s in enumerate(segs):
        k, st = s["stroke"], t.strokes[s["stroke"]]
        L = length(s["pts"])
        here = [z - s["s0"] for z in zebra[k] if -1 < z - s["s0"] < L + 1]
        for z in here:
            W.add(across(t, s, z), ZEBRA, seg=i)
        for x, nd in ((0, nodes[s["a"]]), (1, nodes[s["b"]])):
            if len(nd["arms"]) < 3:
                continue
            q = s["trim"][x] + 0.6 if x == 0 else L - s["trim"][x] - 0.6
            others = max(segs[j]["rank"] for j, y in nd["arms"] if (j, y) != (i, x))
            if min([abs(z - q) for z in here] + [99]) < 14 or (s["rank"] >= 5 and others < s["rank"]):
                continue
            if 0 < q < L:
                W.add(across(t, s, q), MOUTH, seg=i)
        if s["rank"] <= 4:
            n = int(L // 38)
            for j in range(n):
                q = L * (j + 0.5) / n
                if s["trim"][0] + 3 < q < L - s["trim"][1] - 3:
                    W.add(across(t, s, q), CROSS, seg=i)
        elif not here and L > 90:
            for q in np.arange(45, L - 40, 90):
                W.add(across(t, s, float(q)), CROSS, seg=i)
    return W


def across(t: Town, s, at):
    """A straight way over the street from walking line to walking line, a little longer at both ends."""
    q = cut(s["pts"], max(at - 0.6, 0), at + 0.6)
    d = q[-1, :2] - q[0, :2]
    d /= max(np.linalg.norm(d), 1e-9)
    m = q.mean(0)
    r = np.array([d[1], -d[0]])
    w = s["hw"] + (0.72 if s["sw"] > 0.6 else -EDGE) + 0.5
    e = [m[:2] - r * w, m[:2] + r * w]
    ends = []
    for p, sg in zip(e, (-1, 1)):                                      # rounded corners: go on until the walking line is passed
        for more in np.arange(0, 6, 0.25):
            c = float(smooth_pick(t.carr, *(np.array([v]) for v in p + r * sg * more))[0])
            if c > (0.8 if s["sw"] > 0.6 else -EDGE + 0.05):
                break
        ends.append(p + r * sg * more)
    return np.column_stack([np.array(ends), [m[2], m[2]]])


def knit(W: Ways, snap=0.35):
    """Cut every line where another one meets it at the same height; returns edges between numbered points."""
    cuts = [set((0.0, round(length(p), 2))) for p in W.lines]
    geo = [LineString(p[:, :2]) for p in W.lines]
    z_at = lambda i, s: float(np.interp(s, along(W.lines[i]), W.lines[i][:, 2]))
    tree = STRtree(geo)
    for i, g in enumerate(geo):
        for j in tree.query(g, predicate="dwithin", distance=snap):
            if j <= i:
                continue
            if W.kinds[i] in ON_ROAD and W.kinds[j] in ON_ROAD:
                continue
            x = g.intersection(geo[j])
            pts = [q for q in getattr(x, "geoms", [x]) if q.geom_type == "Point"] if not x.is_empty else []
            for a, b in ((i, j), (j, i)):                              # ends that nearly touch
                for q in (0, -1):
                    c = W.lines[a][q]
                    P = LineString(W.lines[b][:, :2])
                    from shapely.geometry import Point
                    if P.distance(Point(c[:2])) < snap:
                        pts.append(Point(c[:2]))
            for q in pts:
                si, sj = geo[i].project(q), geo[j].project(q)
                if abs(z_at(i, si) - z_at(j, sj)) < 1.6 or TUNNEL in (W.kinds[i], W.kinds[j]):
                    cuts[i].add(round(si, 2)), cuts[j].add(round(sj, 2))
    P, E = [], []
    for i, p in enumerate(W.lines):
        c = sorted(cuts[i])
        q = [c[0]]
        for s in c[1:]:
            if s - q[-1] > 0.25:
                q.append(s)
            elif s == c[-1] and len(q) > 1:
                q[-1] = s
        for a, b in zip(q[:-1], q[1:]):
            w = cut(p, a, b)
            E.append([len(P), len(P) + 1, w, W.kinds[i], W.extra[i]])
            P += [w[0], w[-1]]
    P = np.array(P)
    F = Find()
    for a, b in cKDTree(P[:, :2]).query_pairs(0.6):
        if abs(P[a, 2] - P[b, 2]) < 1.6:
            F.join(a, b)
    names = {}
    out = []
    for a, b, w, k, x in E:
        a, b = (names.setdefault(F(v), len(names)) for v in (a, b))
        if a != b or length(w) > 6:
            out.append([a, b, w, k, x])
    at = np.zeros((len(names), 3))
    cnt = np.zeros(len(names))
    for i, p in enumerate(P):
        r = F(i)
        if r in names:
            at[names[r]] += p
            cnt[names[r]] += 1
    at /= cnt[:, None]
    for e in out:                                                      # lines end exactly at their points
        w = e[2].copy()
        w[0], w[-1] = at[e[0]], at[e[1]]
        e[2] = w
    return at, out


# ---------------------------------------------------------------------------------------------------- doors and drives

def flood(cost, pts, reach):
    r = ((N_MAX - pts[:, 1]) * 2).astype(np.int64)
    c = ((pts[:, 0] - E_MIN) * 2).astype(np.int64)
    ok = (r >= 0) & (c >= 0) & (r < cost.shape[0]) & (c < cost.shape[1])
    best = np.full(cost.shape, np.inf, np.float64)
    back = np.full(cost.shape, -1, np.int8)
    _flood(cost, r[ok], c[ok], np.zeros(int(ok.sum())), reach, best, back)
    return best, back


class Net:
    """All points of a net of lines, to find the nearest place on it and the heights around."""

    def __init__(self, W: Ways, pick_line=lambda i: True, step=0.5):
        P, I = [], []
        for i, p in enumerate(W.lines):
            if pick_line(i):
                q = resample(p, step)
                P.append(q)
                I.append(np.full(len(q), i))
        self.P, self.I = np.concatenate(P), np.concatenate(I)
        self.tree = cKDTree(self.P[:, :2])

    def near(self, e, n):
        d, i = self.tree.query([e, n])
        return float(d), self.P[i], int(self.I[i])


def way_to(t, cost, back, start, net, taken, kind, W, **extra):
    """A walkable way from a free cell to the net or to a way laid before; None if it is already there."""
    out = _pull(cost, back, taken, start[0], start[1], 2000)
    r, c = out[-1]
    p = np.array([world(*v) for v in out])
    if taken[r, c]:
        g = W.lines[taken[r, c] - 1]
        ls = LineString(g[:, :2])
        from shapely.geometry import Point
        s = ls.project(Point(p[-1]))
        end = np.array([np.interp(s, along(g), g[:, k]) for k in range(3)])
    else:
        end = net.near(*p[-1])[1]
    if len(p) > 1 and np.hypot(*(p[-1] - end[:2])) < 1.2:
        p = p[:-1]
    p = np.vstack([p, end[:2]])
    z = smooth_pick(t.dem, p[:, 0], p[:, 1])
    z[-1] = end[2]
    line = np.column_stack([p, z])
    if length(line) > 3:
        line = resample(line, 1.5)
        line[1:-1, 2] = smooth_pick(t.dem, line[1:-1, 0], line[1:-1, 1])
    i = W.add(line, kind, **extra)
    if i >= 0:
        f = resample(line, 0.35)
        rr, cc = ((N_MAX - f[:, 1]) * 2).astype(int), ((f[:, 0] - E_MIN) * 2).astype(int)
        ok = cost[rr, cc] > 0
        taken[rr[ok], cc[ok]] = i + 1
    return i


def tidy(line, keep):
    """Points only where the line bends; the ends stay."""
    return thin(line, keep)


def entrances():
    """[(address, east, north)] of all front doors on the register."""
    import csv

    out = []
    with open(RAW_CACHE_DIR / "gwr" / "eingang_entree_entrata.csv", encoding="utf-8-sig") as f:
        for r in csv.DictReader(f, delimiter="\t"):
            try:
                e, n = float(r["DKODE"]), float(r["DKODN"])
            except ValueError:
                continue
            if E_MIN + 5 < e < E_MIN + 2135 and N_MAX - 2955 < n < N_MAX - 5:
                out.append((f"{r['STRNAME']} {r['DEINR']}".strip(), e, n))
    return out


def attach(t: Town, W: Ways, names, places=()):
    """Loose pieces are tied to the net, then every front door gets its way."""
    at, E = knit(W)
    F = Find()
    for a, b, *_ in E:
        F.join(a, b)
    size = collections.Counter()
    for a, b, w, *_ in E:
        size[F(a)] += length(w)
    main = size.most_common(1)[0][0]
    keep = [(a, b, w, k, x) for a, b, w, k, x in E if F(a) == main]
    loose = collections.defaultdict(list)
    for e in E:
        if F(e[0]) != main and size[F(e[0])] > 6:
            loose[F(e[0])].append(e)
    N = Ways()
    for a, b, w, k, x in keep:
        N.add(w, k, **x)
    cost = walk_cost(t)
    flat = lambda i: N.kinds[i] not in (*ON_ROAD, TUNNEL) and not N.extra[i].get("deck")
    net = Net(N, flat)
    best, back = flood(cost, net.P, 60.0)
    taken = np.zeros(cost.shape, np.int32)
    tied = lost = 0
    for es in sorted(loose.values(), key=lambda es: -sum(length(e[2]) for e in es)):
        P = np.concatenate([resample(w, 0.5) for a, b, w, k, x in es if k not in (*ON_ROAD, TUNNEL)] or [np.zeros((0, 3))])
        first = len(N.lines)
        if len(P):
            r, c = ((N_MAX - P[:, 1]) * 2).astype(int), ((P[:, 0] - E_MIN) * 2).astype(int)
            v = best[r, c]
            i = int(np.argmin(v))
            if v[i] < 60:
                j = way_to(t, cost, back, (r[i], c[i]), net, taken, LINK, N)
                for a, b, w, k, x in es:
                    q = N.add(w, k, **x)
                if j >= 0:
                    N.lines[j] = np.vstack([P[i], N.lines[j]])
                tied += 1
                continue
        lost += 1
    print(f"[town] footways: {size[main] / 1000:.1f} km in one piece, {tied} loose pieces tied on, {lost} left out")
    net = Net(N, flat)
    best, back = flood(cost, net.P, 160.0)
    doors = []
    todo = []
    for name, e, n in names:
        r, c = cell(e, n)
        if not (12 < r < cost.shape[0] - 12 and 12 < c < cost.shape[1] - 12) or not t.model[r, c]:
            continue
        w = best[r - 12:r + 13, c - 12:c + 13]
        y, x = np.mgrid[-12:13, -12:13] * 0.5
        v = w + 5.0 * np.hypot(x, y)
        i = np.unravel_index(int(np.argmin(v)), v.shape)
        if not np.isfinite(v[i]):
            doors.append(None)
            continue
        todo.append((float(w[i]), r - 12 + i[0], c - 12 + i[1], name, e, n))
    for v, r, c, name, e, n in sorted(todo):
        i = way_to(t, cost, back, (r, c), net, taken, DOORWAY, N, door=name)
        p = N.lines[i][0] if i >= 0 else np.array([*world(r, c), 0.0])
        doors.append(dict(name=name, e=e, n=n, p=p, effort=v))
    spots = []
    for tag, e, n, ang in places:                                      # benches, tables, places on the lawn
        r, c = cell(e, n)
        w = best[r - 3:r + 4, c - 3:c + 4]
        y, x = np.mgrid[-3:4, -3:4] * 0.5
        v = np.where(np.isfinite(w), np.hypot(x, y) * 8 + w * 0.02, np.inf)
        i = np.unravel_index(int(np.argmin(v)), v.shape)
        if np.isfinite(v[i]):
            j = way_to(t, cost, back, (r - 3 + i[0], c - 3 + i[1]), net, taken, LINK, N)
            p = N.lines[j][0] if j >= 0 else np.array([*world(r - 3 + i[0], c - 3 + i[1]), 0.0])
            spots.append(dict(tag=tag, e=e, n=n, ang=ang, p=p))
    print(f"[town] {len(spots)} of {len(places)} places to stay reached")
    shut = sum(d is None for d in doors)
    print(f"[town] {len(doors) - shut} front doors reached, {shut} not")
    return N, [d for d in doors if d], spots, best


# ---------------------------------------------------------------------------------------------- driveways, bays, stops

BENCHES = (
    (2684017.2, 1242062.8), (2684024.8, 1242058.8), (2684040.8, 1242048.2), (2684199.2, 1241656.2), (2684221.8, 1241627.8),
    (2684222.8, 1241589.8), (2684286.2, 1241488.2), (2684304.8, 1241471.2), (2684312.2, 1241454.2), (2684465.2, 1241192.8),
    (2684484.8, 1241167.8), (2684494.8, 1241138.8), (2683610.2, 1243038.8), (2683613.2, 1242993.2), (2683639.2, 1242982.8),
    (2683882.0, 1242396.0), (2683892.0, 1242376.0), (2683904.0, 1242352.0), (2683914.0, 1242332.0), (2683922.0, 1242306.0),
    (2684474.5, 1241172.0), (2684488.5, 1241143.5), (2684447.0, 1241184.5))
TABLES = ((2684130.1, 1241407.4), (2684133.6, 1241407.6), (2684140.8, 1241407.4), (2684138.3, 1241405.3), (2684134.0, 1241404.8),
          (2684266.5, 1241535.7), (2684270.5, 1241538.7), (2684263.5, 1241540.7), (2684274.5, 1241445.7), (2684279.5, 1241449.7),
          (2683598.0, 1243003.5), (2683600.0, 1242999.5), (2683602.0, 1242995.5), (2683596.5, 1243008.0))
CAR_L, CAR_W = 4.3, 1.8


def round_off(p, times=2):
    """Corners cut twice, so a car can follow the line."""
    for _ in range(times):
        if len(p) < 3:
            return p
        a, b = p[:-1], p[1:]
        q = np.empty((2 * len(a), p.shape[1]))
        q[0::2], q[1::2] = 0.75 * a + 0.25 * b, 0.25 * a + 0.75 * b
        p = np.vstack([p[:1], q[1:-1], p[-1:]])
    return p


def car_ground(t: Town):
    k = t.kind
    c = np.zeros(k.shape, np.float32)
    for kinds, v in (((tg.ROAD, tg.PARKING), 1.0), ((tg.YARD,), 1.0), ((tg.PAVEMENT,), 1.3), ((tg.PATH,), 3.0), ((tg.LAND,), 9.0)):
        c[np.isin(k, kinds)] = v
    room = ndimage.distance_transform_edt(c > 0) * 0.5
    tight = c.copy()
    tight[room < 1.15] = 0
    return tight, room


def box_free(room, e, n, a, l=CAR_L, w=CAR_W, need=0.3):
    u = np.array([(x, y) for x in np.linspace(-l / 2, l / 2, 6) for y in (-w / 2, 0, w / 2)])
    c, s = math.cos(a), math.sin(a)
    return bool((pick(room, e + u[:, 0] * c - u[:, 1] * s, n + u[:, 0] * s + u[:, 1] * c) >= need).all())


# metres east and north of the middle of the model
ORIGIN = np.array([2683780.0, 1241890.0])
NO_CARS = [(2684140.0, 1241412.0, 32.0),                                # the visitors' square of the chocolate factory (east, north, metres)
           (2683979.3, 1241786.7, 6.0)]                                 # right below the railing of the viaduct, where only a strip of roof would show
PLACES_BY_HAND = [((350.9, -739.6), (351.4, -743.6))]                  # for the roadster, which has its own scene


def drives(t: Town, segs, names):
    """Ways for cars from the street to a place beside the house, ending where a car can stand."""
    cost, room = car_ground(t)
    P, I, S = [], [], []
    for i, s in enumerate(segs):
        L = length(s["pts"])
        lo, hi = s["trim"][0] + 3.0, L - s["trim"][1] - 3.0
        if hi - lo > 1:
            q = np.arange(lo, hi, 0.5)
            w = along(s["pts"])
            P.append(np.stack([np.interp(q, w, s["pts"][:, k]) for k in range(3)], 1))
            I.append(np.full(len(q), i))
            S.append(q)
    P, I, S = np.concatenate(P), np.concatenate(I), np.concatenate(S)
    cost2 = cost.copy()
    r, c = ((N_MAX - P[:, 1]) * 2).astype(int), ((P[:, 0] - E_MIN) * 2).astype(int)
    cost2[r, c] = np.maximum(cost2[r, c], 1.0)
    best, back = flood(cost2, P, 70.0)
    tree = cKDTree(P[:, :2])
    none = np.zeros(cost.shape, np.int32)
    house = t.kind == tg.HOUSE
    lab, _ = ndimage.label(house)
    dist, (hr, hc) = ndimage.distance_transform_edt(~house, return_indices=True)
    out, used = [], []

    def lay(r, c, a=None):
        q = _pull(cost2, back, none, r, c, 2000)
        p = np.array([world(*v) for v in q])[::-1]
        d, i = tree.query(p[0])
        if len(p) < 2 or d > 1.5:
            return None
        p[0] = P[i, :2]
        line = resample(round_off(p), 0.5)
        if a is not None:
            return line, i
        return line, i

    has_pave = ndimage.maximum_filter(np.where((np.abs(t.carr) < 0.8) & (t.carr - t.walk > 0.8), 1, 0).astype(np.uint8), 17) > 0
    soft = ~np.isin(t.kind, (tg.PATH, tg.PAVEMENT, tg.ROAD))
    grass = t.kind == tg.LAND

    def gentle(line, most):
        d = np.diff(line[:, :2], axis=0)
        a = np.unwrap(np.arctan2(d[:, 1], d[:, 0]))
        return len(a) < 6 or np.abs(a[5:] - a[:-5]).max() < most

    def stands(x, y, a):
        u = np.array([(i, j) for i in np.linspace(-2.3, 2.3, 7) for j in (-1.0, 0, 1.0)])
        c, s = math.cos(a), math.sin(a)
        ex, ny = x + u[:, 0] * c - u[:, 1] * s, y + u[:, 0] * s + u[:, 1] * c
        k = smooth_pick(t.carr, ex, ny)
        return bool(pick(soft, ex, ny).all() and pick(grass, ex, ny).mean() < 0.1 and (k > np.where(pick(has_pave, ex, ny), 1.7, 0.3)).all())

    def off_road(line):
        k = smooth_pick(t.carr, line[:, 0], line[:, 1])
        j = np.nonzero(k > -0.6)[0]
        return line[j[0]:] if len(j) else line[-1:]

    done = set()
    for k, d in enumerate(names):
        r, c = cell(d[1], d[2])
        if not (30 < r < lab.shape[0] - 30 and 30 < c < lab.shape[1] - 30):
            continue
        h = lab[hr[r, c], hc[r, c]]
        if dist[r, c] > 12 or h in done:
            continue
        done.add(h)
        R = 24
        win = (slice(max(r - R, 0), r + R + 1), slice(max(c - R, 0), c + R + 1))
        v = np.where((lab[hr[win], hc[win]] == h) & (dist[win] * 0.5 < 4.2) & (t.carr[win] > 2.4), best[win], np.inf)
        order = np.argsort(v, axis=None)[:240:4]
        for o in order:
            i, j = np.unravel_index(int(o), v.shape)
            if not np.isfinite(v[i, j]):
                break
            rr, cc = win[0].start + i, win[1].start + j
            x, y = world(rr, cc)
            if any(math.hypot(x - a, y - b) < 5.0 for a, b in used[-400:]) or any(math.hypot(x - a, y - b) < q for a, b, q in NO_CARS):
                continue
            got = lay(rr, cc)
            if got is None:
                continue
            line, i0 = got
            if length(line) < 6.5 or length(line) > 45:
                continue
            u = line[-1] - line[max(0, len(line) - 7)]
            a = math.atan2(u[1], u[0])
            if not box_free(room, x, y, a) or not stands(x, y, a) or not gentle(line, 1.5):
                continue
            own = off_road(line)
            if len(own) < 5 or length(own) < 3.2 or pick(grass, own[:, 0], own[:, 1]).mean() > 0.12:
                continue
            out.append(dict(seg=int(I[i0]), s=float(S[i0]), pts=np.column_stack([own, smooth_pick(t.dem, own[:, 0], own[:, 1])]), door=d[0], bay=False))
            used.append((x, y))
            break
    # places given by hand: (a point on the street, where the car stands)
    for foot, stand in PLACES_BY_HAND:
        i = tree.query(np.array(foot) + ORIGIN)[1]
        a, b = P[i, :2], np.array(stand) + ORIGIN
        line = resample(np.vstack([a, b]), 0.5)
        own = off_road(line)
        out.append(dict(seg=int(I[i]), s=float(S[i]), pts=np.column_stack([own, smooth_pick(t.dem, own[:, 0], own[:, 1])]), door="", bay=False))
    homes = len(out)
    # free bays of the car parks
    from types import SimpleNamespace

    from . import solids
    mm = lambda p: np.load(p, mmap_mode="r")
    D5 = RAW_CACHE_DIR / "scene_05m_derived"
    scene = SimpleNamespace(parking_sdf_05m=mm(STREETS / "parking_sdf.npy"), parking_lot=mm(STREETS / "parking_lot.npy"), parking_table=np.load(STREETS / "parking_table.npy"),
                            bldg_roof_mask=mm(D5 / "bldg_roof_mask.npy"), hedge_mask=mm(D5 / "hedge_mask.npy"))
    for e, n, a in free_bays(scene):
        if not t.model[cell(e, n)] or not box_free(room, e, n, a, need=0.1):
            continue
        for turn in (0.0, math.pi):
            b = a + turn
            x, y = e - 5.2 * math.cos(b), n - 5.2 * math.sin(b)          # the place in the aisle in front of the bay
            rr, cc = cell(x, y)
            if cost2[rr, cc] <= 0 or not np.isfinite(best[rr, cc]):
                continue
            got = lay(rr, cc)
            if got is None:
                continue
            line, i0 = got
            line = np.vstack([line, [[e - 2.0 * math.cos(b), n - 2.0 * math.sin(b)], [e, n]]])
            line = resample(round_off(resample(line, 3.0), 3), 0.5)
            line = np.vstack([line, [[e, n]]])
            k = pick(room, line[:, 0], line[:, 1])
            own = off_road(line)
            if (k < 0.55).any() or length(own) < 4.0 or length(own) > 90 or not gentle(line, 1.35) or not stands(e, n, b):
                continue
            out.append(dict(seg=int(I[i0]), s=float(S[i0]), pts=np.column_stack([own, smooth_pick(t.dem, own[:, 0], own[:, 1])]), door=None, bay=True))
            break
    print(f"[town] {homes} driveways, {len(out) - homes} free bays")
    return out


def free_bays(scene):
    """The painted bays that stay empty in the picture (the same rule as solids.parked_cars)."""
    sdf, lot, tab = scene.parking_sdf_05m, scene.parking_lot, scene.parking_table
    out = []
    gh, gw = lot.shape
    for k in range(1, len(tab)):
        c, s, ce, cn, long, width = tab[k]
        lengthwise = width < 3.6 and long > 5.0
        pitch = long / max(round(long / (5.6 if lengthwise else 2.5)), 1)
        module = width / max(round(width / 16.0), 1) if width > 21.0 else max(width, 1.0)
        rows = []
        if lengthwise:
            rows = [(width / 2, 0.0)]
        else:
            for m in range(int(round(width / module))):
                if module < 13.5:
                    rows.append((m * module + min(5.2, module) / 2, -90.0))
                else:
                    rows += [(m * module + 2.5, -90.0), (m * module + module - 2.5, 90.0)]
        for j, (kv, head) in enumerate(rows):
            for i in range(int(round(long / pitch))):
                h = (k * 73856093 ^ i * 19349663 ^ j * 83492791) & 0x7FFFFFFF
                h = (h ^ h >> 13) * 1274126177 & 0x7FFFFFFF
                if h % 100 < 46:
                    continue
                ku, v = (i + 0.5) * pitch - long / 2, kv - width / 2
                e, n = ce + ku * c - v * s, cn + ku * s + v * c
                a = math.atan2(s, c) + math.radians(head)
                ok = True
                for l, w in ((0, 0), (2.3, 0.95), (2.3, -0.95), (-2.3, 0.95), (-2.3, -0.95)):
                    r, q = int((N_MAX - n - l * math.sin(a) - w * math.cos(a)) * 2), int((e + l * math.cos(a) - w * math.sin(a) - E_MIN) * 2)
                    if not (0 <= r < gh and 0 <= q < gw) or sdf[r, q] > -0.05 or lot[r, q] != k or scene.bldg_roof_mask[r, q] or scene.hedge_mask[r, q]:
                        ok = False
                        break
                if ok:
                    out.append((e, n, a))
    return out


BUS_LINES = Path(__file__).resolve().parent / "data" / "bus_lines_kilchberg.json"      # real courses, platforms and times; see there


# Where only buses turn, on open ground beside the street: metres from the middle of the model, from the end of the lane that leads there round to
# the start of the lane back. `stand`: from where to where on it a bus is off every street; there it lets people off and waits, and drives up to the
# stop shortly before it leaves, so that nobody has to stand behind it for ten minutes.
BUS_LOOPS = {"poi_bus_bahnhof": dict(stand=(8.0, 27.0), ring=[(97.0, 235.5), (97.6, 242.5), (96.2, 249.5), (92.0, 254.6), (86.2, 255.6), (81.4, 252.4), (80.6, 246.8), (83.6, 241.6), (88.6, 237.6), (92.4, 233.4)])}


def bus_loops(t: Town, segs, nodes):
    """The turning circles of BUS_LOOPS: a turn from a lane to the place where the bus waits, that place as a street of its own at the end of `segs`,
    and the turn from there into the lane beside the first one."""
    out = []
    for name, loop in BUS_LOOPS.items():
        ring = np.array(loop["ring"]) + [CENTER_E, CENTER_N]
        fit = lambda a, b: math.dist(a[-1, :2], ring[0]) + math.dist(b[0, :2], ring[-1]) + 20 * (1 - float(np.dot(*[(v[1] - v[0]) / np.linalg.norm(v[1] - v[0]) for v in (a[-2:, :2], ring[:2])])))
        best = min((float(fit(lane_line(s, w), lane_line(s, 1 - w))), i, w) for i, s in enumerate(segs) for w in (0, 1))
        _, i, w = best
        a, b = lane_line(segs[i], w), lane_line(segs[i], 1 - w)
        xy = np.vstack([a[-1:, :2], ring, b[:1, :2]])
        u = lambda p: (p[1] - p[0]) / np.linalg.norm(p[1] - p[0])
        m = np.gradient(xy, axis=0)
        m[0], m[-1] = u(a[-2:, :2]) * np.linalg.norm(xy[1] - xy[0]), u(b[:2, :2]) * np.linalg.norm(xy[-1] - xy[-2])
        pts = []
        for k in range(len(xy) - 1):                                    # a smooth curve through all the points
            h = np.linspace(0, 1, 9)[:, None]
            pts.append(((2 * h ** 3 - 3 * h ** 2 + 1) * xy[k] + (h ** 3 - 2 * h ** 2 + h) * m[k] + (3 * h ** 2 - 2 * h ** 3) * xy[k + 1] + (h ** 3 - h ** 2) * m[k + 1])[:-1 if k < len(xy) - 2 else None])
        pts = np.vstack(pts)
        z = ndimage.gaussian_filter1d(smooth_pick(t.dem, pts[:, 0], pts[:, 1]), 3.0, mode="nearest")
        s = along(pts)
        f = np.clip(np.minimum(s, s[-1] - s) / 8.0, 0, 1)
        z = z * f + (a[-1, 2] + (b[0, 2] - a[-1, 2]) * s / s[-1]) * (1 - f)
        seg = segs[i]
        print(f"[town] bus loop {name}: {s[-1]:.0f} m, {best[0]:.0f} m beside its lanes, {z.min():.1f} to {z.max():.1f} m")
        node = seg["b"] if w == 0 else seg["a"]
        whole, (s0, s1), n = np.column_stack([pts, z]), loop["stand"], len(segs)
        core = resample(cut(whole, s0, s1), 1.0)
        segs.append(dict(a=node, b=node, pts=core, core=core, off=0.0, hw=2.1, sw=0.0, rank=2, bus=name))
        out.append(dict(node=node, src=(i, w), dst=(n, 0), pts=np.vstack([cut(whole, 0.0, s0)[:-1], core[:1]]), turn=0.2, bus=True))
        out.append(dict(node=node, src=(n, 0), dst=(i, 1 - w), pts=np.vstack([core[-1:], cut(whole, s1, s[-1])[1:]]), turn=2.9, bus=True))
    return out


def lane_graph(segs, turn_list, wide=0.0):
    nxt = collections.defaultdict(list)
    for i, c in enumerate(turn_list):
        if not c.get("shut"):
            nxt[c["src"]].append((c["dst"], i))
    cost = {(i, w): length(s["core"]) * (1.0 if s["rank"] >= 6 else 1.25 if s["rank"] >= 5 else 2.2) for i, s in enumerate(segs) for w in (0, 1)}
    return nxt, cost


def route(nxt, cost, start, goal, avoid=()):
    best, frm, heap = {start: 0.0}, {}, [(0.0, start)]
    while heap:
        d, a = heapq.heappop(heap)
        if a == goal:
            out = [a]
            while a in frm:
                a, i = frm[a]
                out += [i, a]
            return out[::-1], d
        if d > best[a]:
            continue
        for b, i in nxt[a]:
            nd = d + cost[b] + 6.0
            if nd < best.get(b, 1e18) and b not in avoid:
                best[b] = nd
                frm[b] = (a, i)
                heapq.heappush(heap, (nd, b))
    return None, 1e18


PARKS = {"poi_morfanlage": (2683890, 1242368, 34), "poi_navillepark": (2684190, 1241628, 34), "poi_sulzergut": (2684462, 1241160, 32), "poi_seebad": (2684300, 1241440, 24),
         "poi_bendlikon_pier": (2684030, 1242058, 16), "poi_fountain_kirche": (2683429, 1241314, 9), "poi_fountain_cf_meyer": (2683720, 1241434, 7), "poi_fountain_bahnhof": (2683888, 1242049, 9),
         "poi_lindt_plaza": (2684140, 1241412, 14)}
PLACES = {"poi_coop_kilchberg": (2683944, 1241955), "poi_post_kilchberg": (2683917, 1242030), "poi_hallenbad_hochweid": (2683140, 1241415), "poi_tc_kilchberg": (2683440, 1240875),
          "poi_sportplatz_hochweid": (2683060, 1241490), "poi_stockengut": (2683207, 1242037), "poi_bakery_dorf": (2683667, 1241776), "poi_cafe_chez_fritz": (2684258, 1241534),
          "poi_cf_meyer_haus": (2683714, 1241442), "poi_bahnhof": (2683883, 1242071), "poi_lindt_plaza": (2684143, 1241421), "poi_seebad": (2684261, 1241385), "poi_sanatorium": (2683493, 1242423),
          "poi_kirche": (2683400, 1241314), "poi_st_elisabeth": (2683480, 1241656), "poi_gemeindehaus": (2683635, 1242103), "poi_schulhaus_dorf": (2683819, 1241868),
          "poi_schulhaus_brunnenmoos": (2683595, 1241496), "poi_schulhaus_alte_landstr": (2683617, 1242060), "poi_campus_kilchberg": (2683507, 1240809),
          "poi_res_schwelle": (2683650, 1241786), "poi_res_moenchhof": (2683607, 1242633), "poi_res_stocken": (2683354, 1242050), "poi_res_im_breitloo": (2683179, 1242588),
          "poi_res_boendler": (2684003, 1241134), "poi_res_schooren": (2684125, 1241382), "poi_res_lebern": (2683252, 1241270), "poi_res_bendlikon": (2683976, 1241912), "poi_res_horn": (2683392, 1243078)}


def lake_side(t, e, n):
    """Direction to the open water, as in pixel_shader."""
    r, c = cell(e, n)
    rr, cc = np.nonzero(t.kind[max(r - 60, 0):r + 60, max(c - 60, 0):c + 60] == tg.WATER)
    return math.atan2(60 - rr.mean(), cc.mean() - 60) if len(rr) else math.radians(12)


def places(t: Town):
    """Where one can stay: (what, east, north, direction one looks)."""
    out = []
    for e, n in BENCHES:
        if t.kind[cell(e, n)] < tg.SOLID:
            a = lake_side(t, e, n)
            if t.kind[cell(e + 0.55 * math.cos(a), n + 0.55 * math.sin(a))] >= tg.SOLID:
                continue
            out.append(("bench", e + 0.55 * math.cos(a), n + 0.55 * math.sin(a), a))
    for i, (e, n) in enumerate(TABLES):
        for k in range(3):
            a = 2.1 * k + 0.7 * i
            out.append(("table", e + 0.85 * math.cos(a), n + 0.85 * math.sin(a), a + math.pi))
    rng = np.random.default_rng(8802)
    clear = ndimage.distance_transform_edt(t.kind < tg.SOLID) * 0.5
    lawn = np.isin(t.kind, (tg.LAND, tg.PARK, tg.YARD)) & (clear > 1.0) & (t.carr > 2.5)
    for name, (e, n, R) in PARKS.items():
        have = []
        for _ in range(900):
            a, d = rng.random() * 2 * math.pi, R * math.sqrt(rng.random())
            x, y = e + d * math.cos(a), n + d * math.sin(a)
            if lawn[cell(x, y)] and all(math.hypot(x - u, y - v) > 3.6 for u, v in have):
                have.append((x, y))
            if len(have) >= 14:
                break
        out += [(name, x, y, lake_side(t, x, y)) for x, y in have]
    return out


def main(out_path=DOCS_DIR / "data" / "kilchberg_town.json"):
    import time
    t0 = time.time()
    t = Town()
    segs, nodes = drive_net(t)
    lanes(t, segs, nodes)
    turn_list = turns(t, segs, nodes)
    for c in turn_list:
        p = resample(c["pts"], 0.5)
        c["shut"] = bool((smooth_pick(t.carr, p[:, 0], p[:, 1]) > -0.5).mean() > 0.45)
    turn_list = [c for c in turn_list if not c["shut"]]
    names = entrances()
    ways = drives(t, segs, names)
    W = walk_net(t, segs, nodes, turn_list)
    ground = t.kind.copy()
    boxes = []
    for d in ways:
        p = d["pts"]
        u = p[-1, :2] - p[max(0, len(p) - 5), :2]
        d["ang"] = math.atan2(u[1], u[0])
        c, s = math.cos(d["ang"]), math.sin(d["ang"])
        boxes.append([np.array([(p[-1, 0] + l * c - w * s, p[-1, 1] + l * s + w * c) for l, w in ((2.2, 0.95), (2.2, -0.95), (-2.2, -0.95), (-2.2, 0.95))])])
    t.kind[tg.fill(t.kind.shape, boxes)] = tg.CAR
    turn_list += bus_loops(t, segs, nodes)
    buses = bus_lines(t, segs, nodes, turn_list)
    kerbs = {(h[0], b["way"][h[1]]): h[4] for b in buses.values() for h in b["stops"] if h[4] and not segs[b["way"][h[1]] // 2].get("bus")}
    stops = [(f"stop:{poi}:{k}", q[0] + CENTER_E, q[1] + CENTER_N, 0.0) for (poi, k), q in kerbs.items()]
    N, doors, spots, best = attach(t, W, names, places(t) + stops)
    np.save(STREETS / "ground_with_cars.npy", t.kind)
    print(f"[town] {time.time() - t0:.0f} s")
    export(t, segs, nodes, turn_list, N, doors, spots, ways, buses, out_path)
    print(f"[town] {time.time() - t0:.0f} s")
    return t, segs, nodes, turn_list, N, doors, spots, ways


# ------------------------------------------------------------------------------------------------------------- export

UNIT = 0.05                          # metres per step of the written numbers


def waiting(t: Town, seg, way, m, least=8.0, _maps={}):
    """Where people wait for the bus: the part of the kerb near the stop with the most room, and up to 14 places there (metres from the middle)."""
    line = resample(lane_line(seg, way), 0.5)
    d = np.gradient(line[:, :2], axis=0)
    d /= np.hypot(d[:, 0], d[:, 1])[:, None] + 1e-9
    right = np.column_stack([d[:, 1], -d[:, 0]])
    kerb = seg["hw"] - seg["off"]
    if not _maps:
        _maps.update(good=np.isin(t.kind, (tg.PAVEMENT, tg.PLATFORM, tg.PATH, tg.YARD)), lawn=t.kind == tg.LAND, room=ndimage.distance_transform_edt(t.kind < tg.SOLID) * 0.5)
    good, lawn, room = _maps["good"], _maps["lawn"], _maps["room"]
    L = along(line)
    rows = np.array([0.7, 1.45, 2.2, 2.95])
    at = line[:, None, :2] + right[:, None, :] * (kerb + rows)[None, :, None]
    e, n = at[..., 0], at[..., 1]
    ok = (pick(good, e, n) * 1.0 + pick(lawn, e, n) * 0.3) * (pick(room, e, n) >= 0.75) * (smooth_pick(t.carr, e.ravel(), n.ravel()).reshape(e.shape) > 0.35)
    best = None
    for q in np.arange(max(least, m - 32), min(L[-1] - 3, m + 32) + 0.1, 1.0):
        near = np.abs(L - q) < 5.0
        v = min(ok[near].sum() / 2, 9.0) - abs(q - m) * 0.1
        if best is None or v > best[0]:
            best = (v, q)
    if best is None:
        return m, []
    q = best[1]
    have = []
    cand = [(abs(L[i] - q) + 0.6 * k + (0 if ok[i, k] == 1 else 6), i, k) for i in np.nonzero(np.abs(L - q) < 9)[0] for k in range(len(rows)) if ok[i, k] > 0]
    for c, i, k in sorted(cand):
        x, y = at[i, k]
        if all(math.hypot(x - a, y - b) > 0.85 for a, b in have):
            have.append((x, y))
        if len(have) >= 14:
            break
    return float(q), have


def follow(course, segs, nxt, base):
    """The lanes and turns of a course of the real street map (metres, in driving order), and the metres along the course at which each lane begins.
    A shortest way through (metre of the course, lane): being on a lane costs its distance from the course there, a turn costs how far from the
    course it lies. So loops stay loops, and one odd point of the course does no harm."""
    steps = resample(np.column_stack([course, np.zeros(len(course))]), 5.0)[:, :2]
    ahead = np.gradient(steps, axis=0)
    ahead /= np.maximum(np.hypot(ahead[:, 0], ahead[:, 1]), 1e-9)[:, None]
    keys = list(base)
    p, d, of = [], [], []
    for i, k in enumerate(keys):
        q = resample(lane_line(segs[k[0]], k[1]), 2.0)[:, :2]
        g = np.gradient(q, axis=0)
        p.append(q); d.append(g / np.maximum(np.hypot(g[:, 0], g[:, 1]), 1e-9)[:, None]); of.append(np.full(len(q), i))
    first, last = np.array([q[0] for q in p]), np.array([q[-1] for q in p])
    p, d, of = np.concatenate(p), np.concatenate(d), np.concatenate(of)
    tree = cKDTree(p)
    on = []                                                             # for each step: lane -> metres off, a lane in the wrong direction counts as far off
    for x, h in zip(steps, ahead):
        here = {}
        for j in tree.query_ball_point(x, 45.0):
            c = math.dist(p[j], x) + 14.0 * (1.0 - float(d[j] @ h))
            if c < here.get(of[j], 1e9):
                here[of[j]] = c
        on.append(here)
    parts, part, lost = [], [], 0                                       # a course can leave the model and come back: its longest stretch in it counts
    for i, here in enumerate(on):
        if here and min(here.values()) < 9.0:
            if lost > 18 and part:
                parts.append(part); part = []
            part.append(i); lost = 0
        else:
            lost += 1
    part = max(parts + [part], key=lambda q: q[-1] - q[0])
    i0, i1 = part[0], part[-1]
    number = {k: i for i, k in enumerate(keys)}
    after = {number[k]: [(number[b], i) for b, i in v] for k, v in nxt.items()}
    best, frm, heap = {}, {}, []
    for k, c in on[i0].items():
        best[i0, k] = c
        heap.append((c, i0, k))
    heapq.heapify(heap)
    while heap:
        c, i, k = heapq.heappop(heap)
        if c > best[i, k]:
            continue
        if i == i1:
            break
        if k in on[i + 1]:
            e = c + on[i + 1][k]
            if e < best.get((i + 1, k), 1e18):
                best[i + 1, k] = e
                frm[i + 1, k] = (i, k, None)
                heapq.heappush(heap, (e, i + 1, k))
        off = math.dist(last[k], steps[i])
        for b, turn in after.get(k, ()):
            if b in on[i]:
                e = c + 1.0 + off + math.dist(first[b], steps[i])
                if e < best.get((i, b), 1e18):
                    best[i, b] = e
                    frm[i, b] = (i, k, turn)
                    heapq.heappush(heap, (e, i, b))
    out, at = [keys[k]], [i * 5.0]
    while (i, k) in frm:
        i, k, turn = frm[i, k]
        if turn is not None:
            out += [turn, keys[k]]
            at += [at[-1], i * 5.0]
        at[-1] = i * 5.0
    return out[::-1], at[::-1]


LONG_WAIT = {"poi_bus_neuweid": 29.0}                                   # the long buses of line 161 wait here a quarter of an hour: with room for a car to stop behind them and drive round


def stand(seg):
    """Where people get off at a place of BUS_LOOPS: metres along it, and places on its right."""
    core = seg["core"]
    m = length(core) - 5.5
    side = side_line(core, 1.25 + 0.9)
    e, n = (np.interp(m - np.arange(0, 9), along(core), side[:, k]) for k in (0, 1))
    return m, list(zip(e, n))


def bus_lines(t: Town, segs, nodes, turn_list):
    """Every line as the lanes and turns it takes, there and back in one piece, with its stops: [place, index of the lane, metres along it, metres
    from the real platform, where people wait, which way (0 there, 1 back)]. `rest`: where it waits between the two, if not at a stop. `gate`: where
    a line that goes round in the town comes from in the morning."""
    nxt, base = lane_graph(segs, turn_list)
    round_ = {}                                                        # a turning circle counts as one turn: the real course goes round somewhere near it
    for i, seg in enumerate(segs):
        if seg.get("bus"):
            (a, there), (b, back) = next((k, q) for k, v in nxt.items() for d, q in v if d == (i, 0)), nxt.pop((i, 0))[0]
            nxt[a] = [(b if d == (i, 0) else d, q) for d, q in nxt[a]]
            round_[there] = [there, (i, 0), back]
            del base[i, 0], base[i, 1]
    runs = json.loads(BUS_LINES.read_text(encoding="utf-8"))["runs"]
    kept, out = {}, {}
    for run in runs:
        legs = run["legs"] + ([dict(course=run["legs"][0]["course"][:2], stops=run["legs"][0]["stops"][:1])] if run.get("ring") else [])
        course, marks = [], []
        for li, leg in enumerate(legs):
            s0 = float(length(np.array(course))) if len(course) > 1 else 0.0
            line = np.array(leg["course"], float)
            whole = LineString(line)
            from_ = 0.0
            for poi, name, e, n in leg["stops"]:
                near = [(math.dist(whole.interpolate(s).coords[0], (e, n)), s) for s in np.arange(from_, whole.length + 0.1, 4.0)]
                far = min(near)[0]
                from_ = next(s for d, s in near if d < far + 3.0)
                marks.append((poi, e, n, s0 + from_, li))
            course += [list(v) for v in line]
        r, at = follow(np.array(course), segs, nxt, base)
        at = [v for q, v in zip(r, at) for _ in (round_.get(q, [q]) if isinstance(q, int) else [q])]
        r = [v for q in r for v in (round_.get(q, [q]) if isinstance(q, int) else [q])]
        halts, j0 = [], 0
        for poi, e, n, s, li in marks:
            best = None
            for j in range(j0, len(r), 2):
                q = resample(lane_line(segs[r[j][0]], r[j][1]), 1.0)
                d = np.hypot(q[:, 0] - e, q[:, 1] - n)
                k = int(d.argmin())
                score = float(d[k]) + 0.03 * max(0.0, abs(at[j] - s) - length(q) - 60)
                if best is None or score < best[0] - 0.5:
                    best = (score, float(d[k]), j, float(k), len(q))
            _, d, j, k, n1 = best
            if d > 16:
                print(f"[town] bus {run['id']}: no stop {poi}, {d:.0f} m away"); continue
            j0 = j
            key = (poi, r[j])
            if key not in kept:
                least = min(LONG_WAIT.get(poi, 19.0), n1 - 3.0)
                kept[key] = waiting(t, segs[r[j][0]], r[j][1], min(max(k, least), n1 - 3.0), min(14.0, least) if least <= 19 else least)
            q, places = kept[key]
            halts.append([poi, j, round(q, 1), round(d, 1), [round(float(v), 2) for x, y in places for v in (x - CENTER_E, y - CENTER_N)], li])
        one = dict(way=[v if isinstance(v, int) else v[0] * 2 + v[1] for v in r], stops=halts)
        for x, h in enumerate(halts[:-1]):                              # the end of a leg behind a turning circle: they get off on it, and there it waits
            if halts[x + 1][5] != h[5] and h[1] >= 2 and segs[r[h[1] - 2][0]].get("bus") == h[0]:
                m, places = stand(segs[r[h[1] - 2][0]])
                stop = lane_line(segs[r[h[1]][0]], r[h[1]][1])
                apart = math.hypot(*(np.interp(m, along(segs[r[h[1] - 2][0]]["core"]), segs[r[h[1] - 2][0]]["core"][:, k]) - np.interp(h[2], along(stop), stop[:, k]) for k in (0, 1)))
                halts[x] = [h[0], h[1] - 2, round(m, 1), round(float(apart), 1), [round(float(v), 2) for e, n in places for v in (e - CENTER_E, n - CENTER_N)], h[5]]
                one["wait"] = 1
        if len(run["legs"]) > 1 and not run.get("ring") and "wait" not in one:
            a, b = [h for h in halts if h[5] == 0][-1], [h for h in halts if h[5] == 1][0]
            if a[1] != b[1]:                                            # it goes round the block and waits in the quietest street there
                quiet = min(range(a[1] + 2, b[1], 2), key=lambda j: (segs[r[j][0]]["rank"], -length(segs[r[j][0]]["core"])))
                one["rest"] = [quiet, round(max(20.0, length(lane_line(segs[r[quiet][0]], r[quiet][1])) - 16.0), 1)]      # with room to get in again in front of it
        out[run["id"]] = one
        ends = [segs[r[0][0]]["b" if r[0][1] else "a"], segs[r[-1][0]]["a" if r[-1][1] else "b"]]
        print(f"[town] bus {run['id']}: {sum(length(segs[v[0]]['core']) for v in r[::2]) / 1000:.2f} km of {length(np.array(course)) / 1000:.2f}, from and to the edge {[bool(nodes[k]['edge']) for k in ends]}, "
              f"{len(halts)} of {len(marks)} stops, off by {[h[3] for h in halts]} m, room for {[len(h[4]) // 2 for h in halts]}" + (f", waits in lane {one['way'][one['rest'][0]]}" if "rest" in one else ""))
    for run in runs:
        if run.get("ring"):
            w = out[run["id"]]["way"]
            assert w[0] == w[-1], (run["id"], w[0], w[-1])
            out[run["id"]].update(ring=1, gate=[out[runs[0]["id"]]["way"][i] for i in (0, -1)])
    return out


def packed(p, tol):
    q = np.round((thin(p, tol) - [CENTER_E, CENTER_N, 400.0]) / UNIT).astype(int)
    d = np.diff(q, axis=0)
    return [int(v) for v in np.concatenate([q[0], d.ravel()])]


VERGE_STEP = 3.0                                                       # metres between two numbers for the room beside a way


def verge(ground, dem, p, most=1.4):
    """Free room beside a way along a street, on the side away from it: where one steps when a bus comes."""
    q = resample(p, 1.0) if length(p) > 1.5 else p
    d = np.gradient(q[:, :2], axis=0) if len(q) > 1 else np.zeros((1, 2))
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-6)[:, None]
    if np.any(q[:, 2] - pick(dem, q[:, 0], q[:, 1]) > 1.6):             # on a bridge
        return 0.1
    room = np.full(len(q), most)
    for off in np.arange(most + 0.2, 0.1, -0.2):
        room[pick(ground, q[:, 0] + d[:, 1] * off, q[:, 1] - d[:, 0] * off) >= tg.SOLID] = max(0.0, off - 0.35)
    n = max(1, int(math.ceil(length(p) / VERGE_STEP)))
    at = np.linspace(0, len(q) - 1, n + 1)
    out = [round(float(room[max(0, int(a) - 1):int(a) + 3].min()), 1) for a in at]
    return out[0] if len(set(out)) == 1 else out


def export(t, segs, nodes, turn_list, N, doors, spots, ways, buses, out_path):
    at, E = knit(N)
    hold = np.zeros(len(at), bool)
    tree = cKDTree(at[:, :2])
    for d in doors + spots:
        g, i = tree.query(d["p"][:2])
        d["node"] = int(i) if g < 1.0 else -1
        if g < 1.0:
            hold[i] = True
    while True:                                                        # ends that lead nowhere
        deg = np.bincount(np.array([[e[0], e[1]] for e in E]).ravel(), minlength=len(at))
        drop = [k for k, e in enumerate(E) if any(deg[v] == 1 and not hold[v] for v in e[:2]) and (length(e[2]) < 2.5 or e[3] in ON_ROAD)]
        if not drop:
            break
        gone = set(drop)
        E = [e for k, e in enumerate(E) if k not in gone]
    F = Find()
    for e in E:
        F.join(e[0], e[1])
    size = collections.Counter(F(e[0]) for e in E)
    main = size.most_common(1)[0][0]
    E = [e for e in E if F(e[0]) == main]
    used = sorted({v for e in E for v in e[:2]})
    new = {v: i for i, v in enumerate(used)}
    doors = [d for d in doors if d["node"] in new]
    spots = [d for d in spots if d["node"] in new]
    print(f"[town] on foot: {len(used)} points, {len(E)} ways, {sum(length(e[2]) for e in E) / 1000:.1f} km, {len(doors)} doors")

    # where people cross the lanes
    lines, ref = [], []
    for i, s in enumerate(segs):
        for w in (0, 1):
            lines.append(lane_line(s, w)); ref.append(i * 2 + w)
    for i, c in enumerate(turn_list):
        lines.append(c["pts"]); ref.append(-1 - i)
    geo = [LineString(p[:, :2]) for p in lines]
    trees = STRtree(geo)
    cross = []
    for k, e in enumerate(E):
        if e[3] not in ON_ROAD:
            continue
        g = LineString(e[2][:, :2])
        hits = []
        for j in trees.query(g, predicate="intersects"):
            x = g.intersection(geo[j])
            for q in getattr(x, "geoms", [x]):
                if q.geom_type != "Point":
                    continue
                z = np.interp(geo[j].project(q), along(lines[j]), lines[j][:, 2])
                if abs(z - e[2][:, 2].mean()) < 2.5:
                    hits.append([ref[j], round(geo[j].project(q), 1), round(g.project(q), 1)])
        cross.append([k, hits])

    street = {}
    from .extract_scene import _load_mvt_features
    label = [(g, p["name"]) for g, p in _load_mvt_features(RAW_CACHE_DIR)["transportation_name"] if p.get("name")]
    lt = STRtree([g for g, _ in label])
    for i, s in enumerate(segs):
        m = LineString(s["core"][:, :2]).interpolate(0.5, normalized=True)
        j = lt.query(m, predicate="dwithin", distance=9)
        if len(j):
            street[i] = label[min(j, key=lambda k: label[k][0].distance(m))][1]
    names = sorted(set(street.values()))

    places = {}
    dt = cKDTree([[d["e"], d["n"]] for d in doors])
    for name, (e, n) in PLACES.items():
        g, i = dt.query([e, n], k=4)
        places[name] = dict(doors=[int(v) for d, v in zip(g, i) if d < max(28.0, g[0] + 1)])
    for i, d in enumerate(spots):
        if d["tag"].startswith("poi_"):
            places.setdefault(d["tag"], {}).setdefault("spots", []).append(i)
    # between which places on a lawn one can run in a straight line
    free = np.isin(t.kind, (tg.LAND, tg.PARK, tg.YARD, tg.PATH)) & (ndimage.distance_transform_edt(t.kind < tg.SOLID) * 0.5 > 0.7) & (t.carr > 2.0)
    chase = []
    for i, a in enumerate(spots):
        for j, b in enumerate(spots[:i]):
            d = math.hypot(a["e"] - b["e"], a["n"] - b["n"])
            if a["tag"] == b["tag"] and a["tag"].startswith("poi_") and d < 13:
                k = np.linspace(0, 1, int(d / 0.3) + 2)
                if pick(free, a["e"] + (b["e"] - a["e"]) * k, a["n"] + (b["n"] - a["n"]) * k).all():
                    chase.append([j, i])
    print(f"[town] {len(chase)} straight runs between places on lawns")
    fast = [k for k, st in enumerate(t.strokes) if st.kind[0] in FAST]
    motorway = []
    core = np.vstack([resample(s["core"], 1.0) for s in segs])
    streets = cKDTree(core[:, :2])
    for k in fast:
        L = t.line("street", k)
        ins = pick(t.model, L[:, 0], L[:, 1])
        for a, b in _runs(ins):
            first = last = None
            if ins[a] and b - a > 400:
                # a street that crosses at the same height near the edge of the model: the motorway ends before it
                g, i = streets.query(L[a:b, :2])
                w = along(L[a:b])
                for j in np.nonzero((g < 11) & (np.abs(L[a:b, 2] - core[np.minimum(i, len(core) - 1), 2]) < 3))[0]:
                    if w[j] < 60:
                        a2 = a + int(np.searchsorted(w, w[j] + 8))
                        first = max(first, a2) if first else a2
                    elif w[-1] - w[j] < 60:
                        b2 = a + int(np.searchsorted(w, w[j] - 8))
                        last = min(last, b2) if last else b2
                motorway.append(packed(L[first or a:last or b], 0.05))
                print(f"[town] motorway: {length(L[a:b]):.0f} m, driven {length(L[first or a:last or b]):.0f} m")
    from .config import IsometricCamera
    from .export_animations import _load_anim_scene
    from .pixel_shader import compute_full_canvas_geometry
    cam, _, _, w_px, h_px, shift_x, shift_y, *_ = compute_full_canvas_geometry(_load_anim_scene(RAW_CACHE_DIR), IsometricCamera(mpp=0.11), None, True)
    ground, dem = t.kind, t.dem
    out = dict(
        version=1, picture=[round(float(shift_x), 2), round(float(shift_y), 2), int(w_px), int(h_px), 0.11], unit=UNIT, origin=[CENTER_E, CENTER_N, 400.0],
        streets=names,
        roads=[[s["a"], s["b"], round(s["hw"], 2), round(s["sw"], 2), s["rank"], round(s["off"], 2), names.index(street[i]) if i in street else -1, packed(s["core"], 0.04)] + ([1] if s.get("bus") else [])
               for i, s in enumerate(segs)],
        gates=[i for i, nd in enumerate(nodes) if nd["edge"]],
        turns=[[c["node"], c["src"][0] * 2 + c["src"][1], c["dst"][0] * 2 + c["dst"][1], round(c["turn"], 2), packed(c["pts"], 0.03)] + ([1] if c.get("bus") else []) for c in turn_list],
        motorway=motorway,
        buses=buses,
        points=[int(v) for v in np.round((at[used] - [CENTER_E, CENTER_N, 400.0]) / UNIT).astype(int).ravel()],
        ways=[[new[e[0]], new[e[1]], e[3], packed(e[2], 0.08)] + ([verge(ground, dem, e[2])] if e[3] in (PAVE, EDGEWAY) else []) for e in E],
        cross=cross,
        doors=[[new[d["node"]], d["name"]] for d in doors],
        spots=[[new[d["node"]], d["tag"], round(d["e"] - CENTER_E, 2), round(d["n"] - CENTER_N, 2), round(d["ang"], 2)] for d in spots],
        chase=chase,
        places=places,
        drives=[[d["seg"], round(max(0.0, d["s"] - segs[d["seg"]]["trim"][0]), 1), d["door"] or "", int(d["bay"]), packed(d["pts"], 0.04)] for d in ways],
    )
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    out_path.write_text(text, encoding="utf-8")
    import gzip
    print(f"[town] {out_path.name}: {len(text) / 1e6:.2f} MB, {len(gzip.compress(text.encode())) / 1e6:.2f} MB packed; crossings {len(cross)}, without a lane {sum(not h for _, h in cross)}")


if __name__ == "__main__":
    main()
