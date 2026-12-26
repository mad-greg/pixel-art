"""Where the animals of Kilchberg can live: tree tops, roof ridges, lawns, meadows, woodland and the water by its depth of shore.

    python3 -m pipeline.habitats            # a few seconds, writes docs/data/kilchberg_nature.json

Everything is read from the measured scene (trees and houses from the laser survey, the ground from the official map).
Lengths are metres east, north and up from the origin of the town (config.CENTER_E, CENTER_N, 400 m).
"""

from __future__ import annotations

import json

import numpy as np

from .config import CENTER_E, CENTER_N, E_MIN, N_MIN, DOCS_DIR, RAW_CACHE_DIR
from .extract_scene import G_FOREST, G_PARK_CEMETERY, G_TERRAIN

CELL = 8.0                                                            # metres of a cell of the map
OUT = DOCS_DIR / "data" / "kilchberg_nature.json"
NONE, SHORE, BAY, LAKE, DEEP, LAWN, MEADOW, WOOD = range(8)


def runs(a: np.ndarray) -> list[int]:
    """Value, length, value, length ..."""
    a = a.ravel()
    cut = np.flatnonzero(np.diff(a)) + 1
    start = np.r_[0, cut]
    return np.stack([a[start], np.diff(np.r_[start, len(a)])], 1).ravel().astype(int).tolist()


def main() -> None:
    from scipy import ndimage

    raw = RAW_CACHE_DIR / "scene_05m"
    sem, dem, lake, chm, inside = (np.load(raw / f"{k}.npy")[::-1] for k in ("sem", "dem", "lake_mask", "chm", "diorama_mask"))
    k = int(CELL / 0.5)                                                # the maps come with the north on top; here row 0 is the south
    rows, cols = sem.shape[0] // k, sem.shape[1] // k

    def share(m):
        return m[: rows * k, : cols * k].reshape(rows, k, cols, k).mean((1, 3))

    wet = ndimage.binary_erosion(lake, iterations=3) & inside
    out_from_shore = ndimage.distance_transform_edt(lake)[: rows * k, : cols * k].reshape(rows, k, cols, k).mean((1, 3)) * 0.5
    tall = chm.astype(np.float32) > 3.0
    soft = np.isin(sem, [G_TERRAIN, G_PARK_CEMETERY, G_FOREST]) & ~lake & inside
    green = share(soft & ~tall)
    wood = share((tall | (sem == G_FOREST)) & soft)
    open_wide = ndimage.uniform_filter(green, 7)                       # wide open land, not a garden
    kind = np.zeros((rows, cols), np.uint8)
    kind[green > 0.72] = LAWN
    kind[(green > 0.9) & (open_wide > 0.8)] = MEADOW
    kind[(wood > 0.6) & (ndimage.uniform_filter(wood, 5) > 0.5)] = WOOD
    w = share(wet) > 0.98
    kind[w] = np.select([out_from_shore[w] < 14, out_from_shore[w] < 45, out_from_shore[w] < 160], [SHORE, BAY, LAKE], DEEP)

    def ground(e, n):
        return ndimage.map_coordinates(dem, [(np.asarray(n) - N_MIN) / 0.5, (np.asarray(e) - E_MIN) / 0.5], order=1, mode="nearest")

    e, n, h, z = (np.load(raw / f"tree_{q}.npy").astype(np.float64) for q in ("e", "n", "h", "z"))
    assert np.median(np.abs(ground(e, n) - z)) < 1.0, "the rows of the maps run the other way"
    # the highest crown of every 20 metres: that is where a bird sits to sing
    cell = ((n - N_MIN) // 20).astype(int) * 1000 + ((e - E_MIN) // 20).astype(int)
    order = np.lexsort((-h, cell))
    first = order[np.r_[True, np.diff(cell[order]) != 0]]
    pick = first[h[first] >= 5.0]
    species = np.load(raw / "tree_species.npy")[pick]
    trees = np.stack([(e[pick] - CENTER_E) * 10, (n[pick] - CENTER_N) * 10, (z[pick] - 400) * 10, h[pick] * 10, species], 1).round().astype(int)

    houses = [b for b in json.loads((RAW_CACHE_DIR / "buildings_kilchberg_meta.json").read_text())["buildings"]
              if b["in_kilchberg"] and b["height"] > 5 and b["objektart"] not in ("Flugdach", "Unterirdisches Gebaeude")]
    roofs = [[round((b["e"] - CENTER_E) * 10), round((b["n"] - CENTER_N) * 10), round((b["z_ground"] - 400) * 10), round(b["height"] * 10)] for b in houses]

    step = 2                                                          # heights every 16 metres, quarter metres, as differences
    yy, xx = np.mgrid[0 : rows + step : step, 0 : cols + step : step]
    height = np.round((ground(E_MIN + xx * CELL, N_MIN + yy * CELL) - 400) * 4).astype(int)
    diff = np.diff(np.c_[np.r_[0, height[:-1, 0]], height], axis=1)
    data = dict(version=1, cell=CELL, west=E_MIN - CENTER_E, south=N_MIN - CENTER_N, cols=cols, rows=rows, kinds=runs(kind),
                step=step, heights=[int(v) for v in diff.ravel()], hcols=int(height.shape[1]), trees=trees.ravel().tolist(), roofs=sum(roofs, []))
    text = json.dumps(data, separators=(",", ":"))
    OUT.write_text(text, encoding="utf-8")
    import gzip
    names = "none shore bay lake deep lawn meadow wood".split()
    print(f"[habitats] {len(text) / 1e3:.0f} KB, {len(gzip.compress(text.encode())) / 1e3:.0f} KB packed; trees {len(trees)}, roofs {len(roofs)};",
          ", ".join(f"{q} {int((kind == i).sum())}" for i, q in enumerate(names)))
    if __debug__ and RAW_CACHE_DIR.joinpath("look").exists():
        from PIL import Image
        pal = np.array([[60, 60, 60], [140, 220, 255], [90, 180, 240], [50, 120, 220], [20, 60, 160], [170, 220, 120], [240, 230, 100], [20, 110, 40]], np.uint8)
        Image.fromarray(pal[kind[::-1]]).resize((cols * 3, rows * 3), 0).save(RAW_CACHE_DIR / "look" / "habitats.png")


if __name__ == "__main__":
    main()
