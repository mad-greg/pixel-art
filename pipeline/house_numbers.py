"""The right address for every building of the picture: from the front doors of the building register, not from the nearest street sign.

A building carries the address of the door that lies in it or closest to it ("addr"), blocks with several doors also name the others ("also"). Sheds and
garages without a door of their own have no address, but say which house is next to them ("by").

    python -m pipeline.house_numbers          # writes the addresses into docs/data/kilchberg_interactive.json
"""

from __future__ import annotations

import collections
import json
import math

import numpy as np

from .config import DOCS_DIR, RAW_CACHE_DIR
from .town_network import entrances


def _gap(px, py, T):
    """Distance of a point from a set of triangles on the plan (0 inside)."""
    a, b, c = T[:, 0], T[:, 1], T[:, 2]
    best = 1e9
    side = []
    for p, q in ((a, b), (b, c), (c, a)):
        dx, dy = q[:, 0] - p[:, 0], q[:, 1] - p[:, 1]
        side.append(dx * (py - p[:, 1]) - dy * (px - p[:, 0]))
        t = np.clip(((px - p[:, 0]) * dx + (py - p[:, 1]) * dy) / np.maximum(dx * dx + dy * dy, 1e-9), 0, 1)
        best = min(best, float(np.min(np.hypot(px - p[:, 0] - t * dx, py - p[:, 1] - t * dy))))
    s = np.stack(side)
    return 0.0 if bool(np.any((s >= 0).all(0) | (s <= 0).all(0))) else best


def assign(buildings):
    """{id: (addr, [other addresses], by)} for the buildings of the picture (id, e, n, h)."""
    z = np.load(RAW_CACHE_DIR / "buildings_kilchberg_3d.npz")
    idx, V = z["bldg_idx"], z["verts"][:, :, :2].astype(np.float64)
    order = np.argsort(idx, kind="stable")
    idx, V = idx[order], V[order]
    lo = np.searchsorted(idx, np.arange(idx.max() + 2))
    shape = {}
    for b in buildings:
        T = V[lo[b["id"]] : lo[b["id"] + 1]]
        if len(T):
            flat = np.abs((T[:, 1, 0] - T[:, 0, 0]) * (T[:, 2, 1] - T[:, 0, 1]) - (T[:, 2, 0] - T[:, 0, 0]) * (T[:, 1, 1] - T[:, 0, 1])) > 0.05
            shape[b["id"]] = (T[flat] if flat.any() else T, T[:, :, 0].min(), T[:, :, 0].max(), T[:, :, 1].min(), T[:, :, 1].max())
    doors = entrances()
    mine = collections.defaultdict(list)
    for name, e, n in doors:
        best, bd = None, 9.0
        for b in buildings:
            s = shape.get(b["id"])
            if s is None or not (s[1] - 9 < e < s[2] + 9 and s[3] - 9 < n < s[4] + 9):
                continue
            d = _gap(e, n, s[0]) + (1.5 if b["h"] < 4 and "." not in name else 0)      # a house number rather belongs to the house than to its garage
            if d < bd:
                best, bd = b["id"], d
        if best is not None:
            mine[best].append((("." in name.split(" ")[-1]), round(bd, 1), name))
    out = {}
    for b in buildings:
        own = [n for *_, n in sorted(mine.get(b["id"], []))]
        by = None
        if not own:
            near = min(((math.hypot(e - b["e"], n - b["n"]), a) for a, e, n in doors if "." not in a.split(" ")[-1]), default=(1e9, None))
            by = near[1] if near[0] < 45 else None
        out[b["id"]] = (own[0] if own else "", own[1:], by)
    return out


def main():
    path = DOCS_DIR / "data" / "kilchberg_interactive.json"
    meta = json.loads(path.read_text(encoding="utf-8"))
    number(meta)
    path.write_text(json.dumps(meta, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    B = meta["buildings"]
    print(f"{len(B)} buildings: {sum(1 for b in B if b['addr'])} with a door of their own, {sum(1 for b in B if b.get('by'))} beside a house, {sum(len(b.get('also', [])) for b in B)} further doors")


def number(meta):
    """Writes the addresses into the list of the picture."""
    A = assign(meta["buildings"])
    for b in meta["buildings"]:
        addr, also, by = A[b["id"]]
        b["addr"] = addr
        for k in ("also", "by"):
            b.pop(k, None)
        if also:
            b["also"] = also
        if by:
            b["by"] = by


if __name__ == "__main__":
    main()
