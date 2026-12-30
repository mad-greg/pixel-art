"""Paint the whole model tile by tile at twice the final resolution and write the picture pyramid of the web app.

    python -m pipeline.build_streets                                   # smooth streets, terrain (once)
    python -m pipeline.render_tiles paint --presets day sunset night   # start several of these side by side
    python -m pipeline.render_tiles finish                             # overviews, depth maps, manifests
    python -m pipeline.render_tiles publish                            # the same tiles at half the size, into docs/

KILCHBERG_TILES_DIR and KILCHBERG_ASSETS_DIR say where the masters go. Picture sets:
    day, sunset, night                  trees in leaf
    {preset}_bare, {preset}_snow        bare trees; the same under fresh snow
    class, class_bare                   what every pixel shows (surface code, tree number), for exact season colours
Every painter claims free tiles by itself, so an interrupted run simply continues.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import subprocess
import time
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

from .config import DOCS_DIR, E_MIN, N_MAX, RAW_CACHE_DIR, IsometricCamera

MPP = 0.11
SS = 2
TILE = 1024
GUARD = 64
QUALITY = "90"                                                       # masters
WEB_QUALITY = "60"                                                   # as published: hardly a visible difference, two fifths of the bytes
NIGHT_OVERVIEW_QUALITY = "85"                                        # there a street lamp is one pixel: at 60 it loses its warm colour
DEPTH_DS = 4
DEPTH_MIN, DEPTH_MAX = -2400.0, 2400.0
ASSETS = Path(os.environ.get("KILCHBERG_ASSETS_DIR", DOCS_DIR / "assets"))
TILES = Path(os.environ.get("KILCHBERG_TILES_DIR", ASSETS / "tiles"))
WORK = RAW_CACHE_DIR / "tile_work"


def save_webp(a: np.ndarray, path: Path, lossless: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if lossless:
        tmp = path.with_suffix(".tmp")
        Image.fromarray(a).save(tmp, "WEBP", lossless=True, quality=80, method=4, exact=True)
        tmp.rename(path)
        return
    ppm = WORK / f"_{os.getpid()}.ppm"
    Image.fromarray(a).save(ppm)
    tmp = path.with_suffix(".tmp")
    subprocess.run(["cwebp", "-quiet", "-q", QUALITY, "-sharp_yuv", "-m", "5", str(ppm), "-o", str(tmp)], check=True)
    tmp.rename(path)
    ppm.unlink()


def shrink(a: np.ndarray, k: int) -> np.ndarray:
    h, w = a.shape[0] // k * k, a.shape[1] // k * k
    return a[:h, :w].reshape(h // k, k, w // k, k, -1).astype(np.float32).mean((1, 3))


def to_u8(a: np.ndarray) -> np.ndarray:
    return np.clip(a + 0.5, 0, 255).astype(np.uint8)


def class_picture(surf: np.ndarray, obj: np.ndarray, mat: np.ndarray) -> np.ndarray:
    """R: surface code (9 lake, 14 brook), G: a number per tree so that every tree can turn at its own time."""
    s = np.where(surf >= 64, 5, surf).astype(np.uint8)
    s[(s == 9) & (mat != 4)] = 14
    s[mat == 4] = 9
    out = np.zeros(s.shape + (3,), np.uint8)
    out[:, :, 0] = s
    tid = obj.astype(np.int64) - 100000
    crown = (s >= 20) & (s < 40)
    h = (tid * 2654435761) & 0xFFFFFFFF
    out[:, :, 1] = np.where(crown, 1 + ((h >> 13) % 255), 0).astype(np.uint8)
    return out


def depth_blocks(z: np.ndarray, mat: np.ndarray, obj: np.ndarray, k: int) -> np.ndarray:
    """Nearest solid thing per 0.44 m block, 16 bit in R and G; B says whether there is one."""
    from . import pixel_shader as ps

    h, w = z.shape[0] // k, z.shape[1] // k
    thin = ((obj >= 310000) & (obj < 310200)) | ((obj >= 238000) & (obj < 245000))
    solid = np.isin(mat, [ps.M_WALL, ps.M_ROOF, ps.M_WINDOW_DAY, ps.M_WINDOW_LIT, ps.M_TREE, ps.M_TRUNK, ps.M_BRIDGE, ps.M_HARBOR_OBJ])
    solid = (solid | ((obj >= 300000) & (obj < 310000))) & ~thin     # all of a bridge, also the track bed and the rails on it
    blk = lambda a: a[: h * k, : w * k].reshape(h, k, w, k)
    has = blk(solid).sum((1, 3)) >= k * k // 2
    near = np.where(blk(solid), blk(z), 1e9).min((1, 3))
    v = np.clip(np.round((near - DEPTH_MIN) / (DEPTH_MAX - DEPTH_MIN) * 65535.0), 0, 65535).astype(np.uint16)
    out = np.zeros((h, w, 3), np.uint8)
    out[:, :, 0] = np.where(has, v >> 8, 255); out[:, :, 1] = np.where(has, v & 255, 255); out[:, :, 2] = np.where(has, 255, 0)
    return out


def frame_layer(scene, cam, preset_key: str, W: int, H: int) -> tuple[np.ndarray, np.ndarray]:
    """Museum frame, title and scale bar: drawn once on a plain backdrop, returned as (picture, changed) memmaps."""
    from .pixel_shader import PRESETS, _draw_museum_cartouche_memmap

    p = WORK / f"frame_{preset_key}.npy"
    pm = WORK / f"frame_{preset_key}_mask.npy"
    if not pm.exists() and not claim(f"frame_{preset_key}"):
        while not pm.exists():                                        # another painter is drawing it
            time.sleep(1.0)
    if not pm.exists():
        preset = PRESETS[preset_key]
        gy = (np.arange(H, dtype=np.float32) / (H - 1))[:, None]
        bg = to_u8((1 - gy) * np.array(preset.sky_top_rgb, np.float32) + gy * np.array(preset.sky_bot_rgb, np.float32))
        full = np.broadcast_to(bg[:, None, :], (H, W, 3)).copy()
        _draw_museum_cartouche_memmap(full, preset, cam, len(scene.buildings), len(scene.tree_e))
        changed = np.zeros((H, W), bool)
        for y in range(0, H, 512):
            changed[y : y + 512] = (full[y : y + 512] != bg[y : y + 512, None, :]).any(2)
        tag = f".{os.getpid()}.npy"
        np.save(str(p) + tag, full); os.replace(str(p) + tag, p)
        np.save(str(pm) + tag, changed); os.replace(str(pm) + tag, pm)
    return np.load(p, mmap_mode="r"), np.load(pm, mmap_mode="r")


def claim(name: str) -> bool:
    try:
        os.close(os.open(WORK / "claims" / name, os.O_CREAT | os.O_EXCL))
        return True
    except FileExistsError:
        return False


def find_windows(mat: np.ndarray, obj: np.ndarray) -> np.ndarray:
    """Panes of the houses of a night tile, for the lights that go on and off, one row each in tile pixels:
    x, y of the upper left corner, width, height, house, how much lower the right side lies, lit (1) or dark (0)."""
    from . import pixel_shader as ps

    house = (obj > 0) & (obj < 100000)
    rows = []
    for lit, code in ((1, ps.M_WINDOW_LIT), (0, ps.M_WINDOW_DAY)):
        lab, _ = ndi.label(house & (mat == code))
        for i, (sy, sx) in enumerate(ndi.find_objects(lab), 1):
            q = lab[sy, sx] == i
            h, w = q.shape
            if w < 3 or h < 5 or w > 30 * SS or h > 45 * SS or q.sum() < 20:
                continue
            top, bottom, x = q.argmax(0).astype(float), h - q[::-1].argmax(0).astype(float), np.arange(w) + 0.5
            ends = range(max(1, w // 3))
            a, b = (float(np.median([(e[-1 - k] - e[k]) / (w - 1 - 2 * k) for k in ends])) if w > 3 else 0.0 for e in (top, bottom))
            slope = b if abs(a) < 0.02 else a if abs(b) < 0.02 or abs(a - b) < 0.15 else (a + b) / 2      # one edge can lie behind a tree or a sill
            t0, b0 = np.median(top - slope * x), np.median(bottom - slope * x)
            yy = np.arange(h)[:, None] + 0.5
            p = (yy >= t0 + slope * x) & (yy < b0 + slope * x)
            if (p & q).sum() < 0.75 * max(1, (p | q).sum()):                                            # not the shape of a pane
                continue
            rows.append((sx.start / SS, (sy.start + t0) / SS, w / SS, (b0 - t0) / SS, np.bincount(obj[sy, sx][q]).argmax() - 1, slope * w / SS, lit))
    return np.array(rows, np.float32).reshape(-1, 7)


CHURCHES = ((8179, 3897), (11370, 4200))                             # clock faces and stained glass are not somebody's room


def window_list() -> list[list[float]]:
    """All panes of the town in pixels of the picture; the last number: 0 dark, 1 lit at night, 2 lit in the evening picture as well."""
    wins = []
    for f in sorted((WORK / "windows").glob("*.npy")):
        c, r = map(int, f.stem.split("_"))
        evening = np.asarray(Image.open(TILES / "sunset" / f"{c}_{r}.webp").convert("RGB")).astype(int)
        for x, y, w, h, b, skew, lit in np.load(f):
            if any(abs(x + c * TILE - cx) < 330 and -420 < y + r * TILE - cy < 330 for cx, cy in CHURCHES):
                continue
            if lit:
                q = evening[int(max(0, y + skew / 2 + h * 0.25)) : int(y + skew / 2 + h * 0.75) + 1, int(x + w * 0.25) : int(x + w * 0.75) + 1].reshape(-1, 3)
                if len(q) and np.median(q[:, 0] - q[:, 2]) > 60:
                    lit = 2
            wins.append([int(v) if v == int(v) else v for v in (round(float(x + c * TILE), 1), round(float(y + r * TILE), 1), round(float(w), 1), round(float(h), 1), int(b), round(float(skew), 1), int(lit))])
    return wins


def town_lights(scene, cam, W: int, H: int) -> None:
    """docs/data/kilchberg_lights.json: lamp heads and windows as they stand in the night picture."""
    kind = np.asarray(scene.lamp_kind)
    pole = np.where(kind <= 1, 4.8, np.where(kind == 2, 4.2, 3.6))
    e, n, z = (np.asarray(a, np.float64) for a in (scene.lamp_e, scene.lamp_n, scene.lamp_z))
    from .pixel_shader import compute_full_canvas_geometry

    sx, sy = compute_full_canvas_geometry(scene, IsometricCamera(mpp=MPP), None, True)[5:7]
    x, y, d = cam.project(e, n, z + pole)
    _, fy, fd = cam.project(e, n, z)                                 # head: x, y, depth; kind; foot: y, depth
    lamps = [[round(float(a + sx), 1), round(float(b + sy), 1), round(float(c), 1), int(k), round(float(f + sy), 1), round(float(g), 1)]
             for a, b, c, k, f, g in zip(x, y, d, kind, fy, fd)]
    wins = window_list()
    out = Path(os.environ.get("KILCHBERG_DATA_DIR", DOCS_DIR / "data")) / "kilchberg_lights.json"
    out.write_text(json.dumps({"width": W, "height": H, "lamps": lamps, "windows": wins}, separators=(",", ":")))
    print(f"[tiles] {len(lamps)} lamps, {len(wins)} windows")


def paint(presets: list[str], seasons: list[str], only: list[str] | None) -> None:
    from .pixel_shader import SceneData, compute_full_canvas_geometry, render_diorama

    (WORK / "claims").mkdir(parents=True, exist_ok=True)
    scene = SceneData()
    cam1, *_, = compute_full_canvas_geometry(scene, IsometricCamera(mpp=MPP), None, True)
    W, H = compute_full_canvas_geometry(scene, IsometricCamera(mpp=MPP), None, True)[3:5]
    cam = IsometricCamera(mpp=MPP / SS, ss=SS)
    no_shadow = np.zeros(scene.dem.shape, bool)                       # shade comes from the shadow map
    cols, rows = math.ceil(W / TILE), math.ceil(H / TILE)
    todo = [(c, r) for r in range(rows) for c in range(cols)]
    if only:
        todo = [tuple(map(int, o.split("_"))) for o in only]
    for preset in presets:
        frame, changed = frame_layer(scene, cam1, preset, W, H)
        for season in seasons:
            leaf = season == "leaf"
            for c, r in todo:
                if not claim(f"{preset}_{season}_{c}_{r}"):
                    continue
                t0 = time.time()
                x0, y0 = c * TILE, r * TILE
                x1, y1 = min(W, x0 + TILE), min(H, y0 + TILE)
                gx0, gy0 = max(0, x0 - GUARD), max(0, y0 - GUARD)
                gx1, gy1 = min(W, x1 + GUARD), min(H, y1 + GUARD)
                buf = {"raw": True, "snow": not leaf}
                render_diorama(scene, cam, preset_key=preset, viewport_win=(gx0 * SS, gy0 * SS, gx1 * SS, gy1 * SS),
                               sun_shadow_override=no_shadow, out_depth_buf=buf, leaf_on=leaf)
                cut = np.s_[(y0 - gy0) * SS : (y1 - gy0) * SS, (x0 - gx0) * SS : (x1 - gx0) * SS]
                fr = np.asarray(frame[y0:y1, x0:x1]); fm = np.asarray(changed[y0:y1, x0:x1])
                for key, name in (("rgb", preset if leaf else f"{preset}_bare"), ("rgb_snow", f"{preset}_snow")):
                    if key not in buf:
                        continue
                    a = shrink(buf[key][cut], SS)
                    a[fm] = fr[fm]
                    save_webp(to_u8(a), TILES / name / f"{c}_{r}.webp")
                    piece = WORK / "half" / name / f"{c}_{r}.npy"
                    piece.parent.mkdir(parents=True, exist_ok=True)
                    np.save(piece, to_u8(shrink(a, 2)))
                if preset == "day":
                    cls = class_picture(*(buf[k][cut][::SS, ::SS] for k in ("surf", "obj_buf", "mat_buf")))
                    cls[fm] = 0
                    name = "class" if leaf else "class_bare"
                    save_webp(cls, TILES / name / f"{c}_{r}.webp", lossless=True)
                    d = depth_blocks(buf["zbuf"][cut], buf["mat_buf"][cut], buf["obj_buf"][cut], DEPTH_DS * SS)
                    for nm, arr in ((name, cls[::2, ::2]), (f"depth_{season}", d)):
                        piece = WORK / "half" / nm / f"{c}_{r}.npy"
                        piece.parent.mkdir(parents=True, exist_ok=True)
                        np.save(piece, arr)
                if preset == "night" and leaf:
                    (WORK / "windows").mkdir(parents=True, exist_ok=True)
                    np.save(WORK / "windows" / f"{c}_{r}.npy", find_windows(buf["mat_buf"][cut], buf["obj_buf"][cut]))
                del buf
                scene.evict_mmaps()
                print(f"{preset} {season} {c}_{r} {time.time() - t0:.1f}s", flush=True)


def finish(draft: bool = False) -> None:
    from .pixel_shader import SceneData, compute_full_canvas_geometry

    scene = SceneData()
    W, H = compute_full_canvas_geometry(scene, IsometricCamera(mpp=MPP), None, True)[3:5]
    cols, rows = math.ceil(W / TILE), math.ceil(H / TILE)
    W2, H2 = W // 2, H // 2
    geo = compute_full_canvas_geometry(scene, IsometricCamera(mpp=MPP), None, True)
    town_lights(scene, geo[0], W, H)
    ground_heights(scene, geo, W, H)
    for folder in sorted((WORK / "half").iterdir()):
        name = folder.name
        depth = name.startswith("depth_")
        hw, hh, step = (W // DEPTH_DS, H // DEPTH_DS, TILE // DEPTH_DS) if depth else (W2, H2, TILE // 2)
        full = np.zeros((hh, hw, 3), np.uint8)
        missing = [f"{c}_{r}" for r in range(rows) for c in range(cols) if not (folder / f"{c}_{r}.npy").exists()]
        if missing and not draft:
            print(f"[tiles] {name}: {len(missing)} tiles missing, skipped")
            continue
        for r in range(rows):
            for c in range(cols):
                if not (folder / f"{c}_{r}.npy").exists():
                    continue
                a = np.load(folder / f"{c}_{r}.npy")
                a = a[: hh - r * step, : hw - c * step]
                full[r * step : r * step + a.shape[0], c * step : c * step + a.shape[1]] = a
        if depth:
            out = ASSETS / ("kilchberg_depth.png" if name == "depth_leaf" else "kilchberg_depth_bare.png")
            Image.fromarray(full).save(out, optimize=True)
            print("[tiles]", out.name)
            continue
        cls = name.startswith("class")
        z1c, z1r = math.ceil(W2 / TILE), math.ceil(H2 / TILE)
        for r in range(z1r):
            for c in range(z1c):
                save_webp(full[r * TILE : (r + 1) * TILE, c * TILE : (c + 1) * TILE], TILES / name / "z1" / f"{c}_{r}.webp", lossless=cls)
        if cls:
            if name == "class":                                      # surface codes alone, 0.88 m per pixel, for the app
                Image.fromarray(full[: H2 // 4 * 4 : 4, : W2 // 4 * 4 : 4, 0]).save(ASSETS / "kilchberg_surface.png", optimize=True)
            save_webp(full[: H2 // 2 * 2 : 2, : W2 // 2 * 2 : 2], ASSETS / f"diorama_{name}.webp", lossless=True)
            print("[tiles]", name)
            continue
        save_webp(to_u8(shrink(full, 2)), ASSETS / f"diorama_{name}.webp")
        manifest = {
            "width": W, "height": H, "tileSize": TILE, "cols": cols, "rows": rows, "mpp": MPP, "preset": name,
            "depthMin": DEPTH_MIN, "depthMax": DEPTH_MAX, "macroCols": cols, "macroRows": rows,
            "z1": {"width": W2, "height": H2, "mpp": MPP * 2, "tileSize": TILE, "cols": z1c, "rows": z1r, "path": "z1"},
        }
        (TILES / name / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")))
        print("[tiles]", name)


def _publish_one(job: tuple[Path, Path]) -> int:
    src, dst = job
    dst.parent.mkdir(parents=True, exist_ok=True)
    folder = src.relative_to(TILES).parts[0] if src.is_relative_to(TILES) else src.name
    if src.suffix != ".webp" or "class" in folder:
        shutil.copyfile(src, dst)
        return dst.stat().st_size
    ppm = WORK / f"_{os.getpid()}.ppm"
    Image.open(src).convert("RGB").save(ppm)
    quality = NIGHT_OVERVIEW_QUALITY if src.name.startswith("diorama_night") else WEB_QUALITY
    subprocess.run(["cwebp", "-quiet", "-q", quality, "-sharp_yuv", "-m", "6", str(ppm), "-o", str(dst)], check=True)
    ppm.unlink()
    return dst.stat().st_size


def publish() -> None:
    """Masters to docs/assets/tiles, colour pictures re-encoded smaller; tiles of picture sets that no longer exist go."""
    from multiprocessing import Pool

    target = DOCS_DIR / "assets" / "tiles"
    assert TILES.resolve() != target.resolve(), "the masters must lie outside docs/ (KILCHBERG_TILES_DIR)"
    jobs = [(f, target / f.relative_to(TILES)) for f in sorted(TILES.rglob("*")) if f.is_file()]
    want = {d for _, d in jobs}
    for f in sorted(target.rglob("*")):
        if f.is_file() and f not in want:
            f.unlink()
    with Pool(os.cpu_count()) as pool:
        size = sum(pool.imap_unordered(_publish_one, jobs, chunksize=8))
    data = Path(os.environ.get("KILCHBERG_DATA_DIR", DOCS_DIR / "data"))
    if ASSETS.resolve() != (DOCS_DIR / "assets").resolve():
        for f in sorted(ASSETS.glob("diorama_*.webp")):
            _publish_one((f, DOCS_DIR / "assets" / f.name))
        for f in [*ASSETS.glob("kilchberg_*.png"), ASSETS / "surroundings_relief.webp"]:
            shutil.copyfile(f, DOCS_DIR / "assets" / f.name)
    if data.resolve() != (DOCS_DIR / "data").resolve():
        for name in ("kilchberg_lights.json", "kilchberg_surroundings.json"):
            shutil.copyfile(data / name, DOCS_DIR / "data" / name)
    print(f"[tiles] published {len(jobs)} files, {size / 1e6:.0f} MB")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["paint", "finish", "publish"])
    ap.add_argument("--presets", nargs="+", default=["day", "sunset", "night"])
    ap.add_argument("--seasons", nargs="+", default=["leaf", "bare"], choices=["leaf", "bare"])
    ap.add_argument("--draft", action="store_true", help="finish: also with tiles missing")
    ap.add_argument("--only", nargs="+", help="tiles as column_row")
    a = ap.parse_args()
    if a.what == "paint":
        paint(a.presets, a.seasons, a.only)
    elif a.what == "finish":
        finish(a.draft)
    else:
        publish()


if __name__ == "__main__":
    main()
