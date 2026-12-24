"""What kind of tree stands where: evergreen, copper beech or ordinary, read from four aerial photographs.

    python3 -m pipeline.tree_survey            # about two minutes, writes <cache>/facades/trees.npz

One photograph was taken before the leaves came out: a crown that is green there keeps its needles. The three summer
ones show the dark red crowns. Tall things lean outwards in aerial photographs, so every crown is looked up where the
nearest house says it leans to. The picture itself is never copied: it only decides which of the drawn species is used.
"""

from __future__ import annotations

import numpy as np

from .config import RAW_CACHE_DIR
from .facade_survey import OUT, Photo, load_buildings

BARE, LEAFY = "f2025", ("f2022", "z2024", "z2026")


def main() -> None:
    from scipy.spatial import cKDTree

    raw = RAW_CACHE_DIR / "scene_05m"
    e, n, h, r = (np.load(raw / f"tree_{k}.npy").astype(np.float64) for k in ("e", "n", "h", "rad"))
    meta = load_buildings()[4]
    near = cKDTree([(b["e"], b["n"]) for b in meta]).query(np.stack([e, n], 1), 6)[1]
    order = np.lexsort((e // 200, n // 200))                         # tile by tile
    colour = np.zeros((len(e), 4, 3), np.float32)
    share = np.zeros((len(e), 2), np.float32)                        # of the crown: green without leaves, red in summer
    for k, name in enumerate((BARE, *LEAFY)):
        photo, lean = Photo(name), np.load(OUT / f"lean_{name}.npy")[:, :2]
        shift = np.median(lean[near], 1) * (h * 0.8)[:, None]
        for i in order:
            x, y, d = e[i] + shift[i, 0], n[i] + shift[i, 1], max(0.7, 0.62 * r[i])
            p = photo.window(x - d, y - d, x + d, y + d)[0]
            if p.shape[0] < 4 or p.shape[1] < 4:
                continue
            p = p[:: 1 + (photo.res > 10), :: 1 + (photo.res > 10), :3].astype(np.float32)
            yy, xx = np.mgrid[-1 : 1 : p.shape[0] * 1j, -1 : 1 : p.shape[1] * 1j]
            p = p[xx**2 + yy**2 < 1]
            lum = p @ np.array([0.30, 0.59, 0.11], np.float32)
            colour[i, k] = np.median(p, 0)
            ok = lum > 14
            if ok.sum() < 6:
                continue
            q, l = p[ok], lum[ok]
            if k == 0:
                share[i, 0] = ((q[:, 1] - q[:, 0]) / l > 0.05).mean()         # needles; a spring lawn behind twigs is olive
            else:
                share[i, 1] += ((2 * q[:, 1] - q[:, 0] - q[:, 2]) / l < 0.03).mean() / len(LEAFY)
        print(f"[trees] {name} read", flush=True)
    np.savez(OUT / "trees.npz", colour=colour, share=share)


if __name__ == "__main__":
    main()
