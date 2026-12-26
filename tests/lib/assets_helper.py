"""Cached static asset, pixel-quality, and geometric helpers (stdlib + numpy + Pillow + ffprobe)."""

from __future__ import annotations

import functools
import json
import math
import struct
import subprocess
import os
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
DOCS_DIR = Path(os.environ.get("KILCHBERG_SITE_DIR") or REPO_ROOT / "docs")  # another folder: a draft before it is published
ASSETS_DIR = DOCS_DIR / "assets"
DATA_DIR = DOCS_DIR / "data"
AUDIO_DIR = ASSETS_DIR / "sound"
TILES_DIR = ASSETS_DIR / "tiles"
RENDERS_CROPS_DIR = REPO_ROOT / "renders" / "crops"

PRESETS = ("day", "sunset", "night")
MAX_DOCS_BYTES = 600 * 1024 * 1024  # GitHub Pages allows 1 GB per site

OBSOLETE_DETAIL_PLATES = (
    "01_lindt_home_of_chocolate.webp",
    "02_reformierte_kirche_dorf.webp",
    "03_bendlikon_harbor_pier.webp",
    "04_bahnhof_kilchberg_weinberg.webp",
    "05_schooren_seebad.webp",
    "06_sanatorium_ridge.webp",
    "07_st_elisabeth_church.webp",
    "08_cf_meyer_haus.webp",
    "09_gemeindehaus_alte_landstrasse.webp",
    "10_stockengut_ridge_farm.webp",
    "10_stockengut_farm.webp",
)
OBSOLETE_DETAIL_PLATE_STEMS = tuple(Path(p).stem for p in OBSOLETE_DETAIL_PLATES)

AUDIO_INDEX = json.loads((AUDIO_DIR / "index.json").read_text(encoding="utf-8"))
AUDIO_INDEX = AUDIO_INDEX.get("sounds", AUDIO_INDEX)
AUDIO_FILES = tuple(f"{name}.mp3" for name in sorted(AUDIO_INDEX))

REQUIRED_LANDMARK_IDS = (
    "lindt_hoc",
    "reformierte_kirche",
    "bendlikon_pier",
    "bahnhof_stockengut",
    "schooren_seebad",
    "sanatorium_ridge",
    "st_elisabeth",
    "cf_meyer_haus",
    "moenchhof_horn",
    "sulzergut_park",
)

NEW_LANDMARK_IDS_V9 = (
    "gemeindehaus_alte_landstr",
    "stockengut_farm",
    "hallenbad_hochweid",
    "broelberggut_estate",
    "villa_spinnergut_tc",
    "morfanlage_promenade",
)
ALL_LANDMARK_IDS_V9 = REQUIRED_LANDMARK_IDS + NEW_LANDMARK_IDS_V9
REQUIRED_VIGNETTE_KEYS_V9 = (
    "sanatorium_ridge",
    "moenchhof_horn",
    "sulzergut_park",
) + NEW_LANDMARK_IDS_V9

REQUIRED_ROAD_IDS = (
    "seestrasse_sb",
    "seestrasse_nb",
    "dorfstrasse_viaduct_up",
    "dorfstrasse_viaduct_dn",
    "a3_motorway_0",
    "a3_motorway_1",
    "alte_landstrasse_eb",
    "alte_landstrasse_wb",
)

# Reference 0.25 m/px baseline dimensions (retained for backward-compatible imports)
REF_CANVAS_W = 12331
REF_CANVAS_H = 5444
CANVAS_W = REF_CANVAS_W
CANVAS_H = REF_CANVAS_H
OVERVIEW_W = 6165
OVERVIEW_H = 2722

BADWEG_LV95 = (2684061.0, 1242076.0)
BADWEG_UV = (0.58400, 0.57963)
BAHNHOF_PLATFORM_UV = (0.5617, 0.5006)
LINDT_HOC_ID = 1443
BADWEG_PIER_ID = 4
CF_MEYER_HAUS_LV95 = (2683714.0, 1241442.0)  # Swiss KGS-Nr. 7525 Alte Landstrasse 170


@functools.lru_cache(maxsize=4)
def load_interactive_json() -> Dict[str, Any]:
    path = DATA_DIR / "kilchberg_interactive.json"
    return json.loads(path.read_text(encoding="utf-8"))


@functools.lru_cache(maxsize=4)
def load_animations_json() -> Dict[str, Any]:
    path = DATA_DIR / "kilchberg_animations.json"
    return json.loads(path.read_text(encoding="utf-8"))


@functools.lru_cache(maxsize=8)
def load_manifest(preset: str) -> Dict[str, Any]:
    path = TILES_DIR / preset / "manifest.json"
    return json.loads(path.read_text(encoding="utf-8"))


@functools.lru_cache(maxsize=4)
def load_overview_rgb(preset: str) -> np.ndarray:
    path = ASSETS_DIR / f"diorama_{preset}.webp"
    with Image.open(path) as im:
        im.load()
        return np.asarray(im.convert("RGB"), dtype=np.uint8)


@functools.lru_cache(maxsize=2)
def load_depth_rgb() -> np.ndarray:
    path = ASSETS_DIR / "kilchberg_depth.png"
    with Image.open(path) as im:
        im.load()
        return np.asarray(im.convert("RGB"), dtype=np.uint8)


@functools.lru_cache(maxsize=64)
def load_tile_rgb(preset: str, col: int, row: int) -> np.ndarray:
    path = TILES_DIR / preset / f"{col}_{row}.webp"
    with Image.open(path) as im:
        im.load()
        return np.asarray(im.convert("RGB"), dtype=np.uint8)


def crop_class(name: str, x0: int, y0: int, x1: int, y1: int) -> np.ndarray:
    """Surface codes (class picture, red channel) of a pixel box."""
    return crop_master_rgb_from(name, load_manifest("day"), x0, y0, x1, y1)[..., 0]


@functools.lru_cache(maxsize=1)
def tile_audit() -> Tuple[list, int, float]:
    """All tiles of all picture sets, checked once per run by the pipeline's own quality gate."""
    from pipeline.verify_quality import audit_picture_sets

    return audit_picture_sets(TILES_DIR)


def crop_master_rgb(preset: str, x0: float, y0: float, x1: float, y1: float) -> np.ndarray:
    """Stitch an exact pixel box [y0:y1, x0:x1] across enclosing 1024px master tiles."""
    return crop_master_rgb_from(preset, load_manifest(preset), x0, y0, x1, y1)


def crop_master_rgb_from(preset: str, mf: Dict[str, Any], x0: float, y0: float, x1: float, y1: float) -> np.ndarray:
    W, H, ts = int(mf["width"]), int(mf["height"]), int(mf.get("tileSize", 1024))
    if not (math.isfinite(x0) and math.isfinite(y0) and math.isfinite(x1) and math.isfinite(y1)):
        raise ValueError(f"Non-finite crop bounds: ({x0}, {y0}, {x1}, {y1})")
    ix0, ix1 = int(round(x0)), int(round(x1))
    iy0, iy1 = int(round(y0)), int(round(y1))
    if ix1 <= ix0 or iy1 <= iy0:
        raise ValueError(f"Empty crop box: x=[{ix0}, {ix1}), y=[{iy0}, {iy1})")
    if ix0 < 0 or iy0 < 0 or ix1 > W or iy1 > H:
        raise ValueError(
            f"Crop box x=[{ix0}, {ix1}), y=[{iy0}, {iy1}) out of master bounds ({W}x{H}) for preset '{preset}'"
        )
    out = np.zeros((iy1 - iy0, ix1 - ix0, 3), dtype=np.uint8)
    for r in range(iy0 // ts, (iy1 - 1) // ts + 1):
        for c in range(ix0 // ts, (ix1 - 1) // ts + 1):
            tile = load_tile_rgb(preset, c, r)
            tx0, ty0 = c * ts, r * ts
            sx0, sy0 = max(ix0, tx0), max(iy0, ty0)
            sx1, sy1 = min(ix1, tx0 + tile.shape[1]), min(iy1, ty0 + tile.shape[0])
            out[sy0 - iy0 : sy1 - iy0, sx0 - ix0 : sx1 - ix0] = tile[
                sy0 - ty0 : sy1 - ty0, sx0 - tx0 : sx1 - tx0
            ]
    return out


def crop_landmark_meter_box(
    preset: str,
    landmark_id: str,
    dx0_m: float,
    dy0_m: float,
    dx1_m: float,
    dy1_m: float,
) -> np.ndarray:
    """Crop a resolution-independent world-meter box relative to landmark (u*W, v*H)."""
    mf = load_manifest(preset)
    W, H, mpp = int(mf["width"]), int(mf["height"]), float(mf["mpp"])
    lms = load_interactive_json().get("landmarks", [])
    lm = next((l for l in lms if l.get("id") == landmark_id), None)
    if lm is None:
        raise ValueError(f"Unknown landmark_id '{landmark_id}' in kilchberg_interactive.json")
    u, v = get_landmark_uv(lm)
    cx, cy = u * W, v * H
    return crop_master_rgb(
        preset,
        cx + dx0_m / mpp,
        cy + dy0_m / mpp,
        cx + dx1_m / mpp,
        cy + dy1_m / mpp,
    )


def get_canvas_dims() -> Tuple[int, int]:
    """Return master (width, height) dynamically from day tile manifest."""
    m = load_manifest("day")
    return int(m["width"]), int(m["height"])


def get_overview_dims() -> Tuple[int, int]:
    """Return overview (width, height) dynamically from diorama_day.webp."""
    arr = load_overview_rgb("day")
    return int(arr.shape[1]), int(arr.shape[0])


def get_master_mpp() -> float:
    """Return master meters-per-pixel dynamically from day tile manifest."""
    m = load_manifest("day")
    return float(m.get("mpp", 0.11))


def clear_caches() -> None:
    """Clear all lru_cache loaders (useful for synthetic test overrides)."""
    for fn in (
        load_interactive_json,
        load_animations_json,
        load_manifest,
        load_overview_rgb,
        load_depth_rgb,
        load_tile_rgb,
        ffprobe_audio,
        get_day_island_and_exterior_masks,
        get_lake_zurich_mask_2x,
    ):
        fn.cache_clear()


def webp_encoding_type(path: Path) -> str:
    """Return 'VP8L' (lossless), 'VP8 ' (lossy), or 'UNKNOWN' from WebP RIFF container."""
    data = path.read_bytes()
    if len(data) < 16 or data[0:4] != b"RIFF" or data[8:12] != b"WEBP":
        return "UNKNOWN"
    first_tag = data[12:16].decode("ascii", errors="replace")
    if first_tag in ("VP8L", "VP8 "):
        return first_tag
    if first_tag == "VP8X":
        offset = 12
        while offset + 8 <= len(data):
            tag = data[offset : offset + 4].decode("ascii", errors="replace")
            chunk_size = struct.unpack_from("<I", data, offset + 4)[0]
            if tag in ("VP8L", "VP8 "):
                return tag
            offset += 8 + chunk_size + (chunk_size & 1)
    return first_tag


@functools.lru_cache(maxsize=16)
def ffprobe_audio(filename: str) -> Dict[str, Any]:
    path = AUDIO_DIR / filename
    proc = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_format",
            "-show_streams",
            "-of",
            "json",
            str(path),
        ],
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffprobe failed for {filename}: {proc.stderr.strip()}")
    return json.loads(proc.stdout)


def get_landmark_uv(lm: Dict[str, Any]) -> Tuple[float, float]:
    if "uv" in lm and isinstance(lm["uv"], (list, tuple)) and len(lm["uv"]) >= 2:
        return float(lm["uv"][0]), float(lm["uv"][1])
    return float(lm["u"]), float(lm["v"])


def count_unique_rgb_colors(arr: np.ndarray) -> int:
    """Exact count of unique RGB colors in an (H, W, 3) uint8 image."""
    packed = (
        (arr[..., 0].astype(np.uint32) << 16)
        | (arr[..., 1].astype(np.uint32) << 8)
        | arr[..., 2].astype(np.uint32)
    ).ravel()
    if packed.size >= 500_000:
        lut = np.zeros(1 << 24, dtype=np.bool_)
        lut[packed] = True
        return int(lut.sum())
    return int(np.unique(packed).size)


_VIGNETTE_VECTOR_KEYS = frozenset(
    {"half_l", "half_w", "lat", "dx", "dy", "du", "dv", "size", "offset"}
)


def _is_num(x: Any) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def extract_vignette_uv_anchors(
    val: Any,
    prefix: str = "",
) -> List[Tuple[str, float, float]]:
    """Recursively extract [u, v] anchor pairs from an ambient.vignettes entry.

    Skips relative offset/vector fields (half_l, half_w, lat, dx, dy, du, dv, size, offset)
    so signed basis vectors are never misread as UV coordinates.
    """
    out: List[Tuple[str, float, float]] = []
    if isinstance(val, dict):
        if "u" in val and "v" in val and _is_num(val["u"]) and _is_num(val["v"]):
            out.append((prefix or "uv", float(val["u"]), float(val["v"])))
        for k, v in val.items():
            if k in _VIGNETTE_VECTOR_KEYS or k in ("u", "v"):
                continue
            sub_prefix = f"{prefix}.{k}" if prefix else str(k)
            out.extend(extract_vignette_uv_anchors(v, sub_prefix))
    elif isinstance(val, (list, tuple)):
        if len(val) == 2 and _is_num(val[0]) and _is_num(val[1]):
            out.append((prefix or "uv", float(val[0]), float(val[1])))
        else:
            for idx, item in enumerate(val):
                out.extend(extract_vignette_uv_anchors(item, f"{prefix}[{idx}]"))
    return out


def rec709_luma(rgb: np.ndarray) -> np.ndarray:
    arr = rgb.astype(np.float32)
    return 0.2126 * arr[..., 0] + 0.7152 * arr[..., 1] + 0.0722 * arr[..., 2]


def entropy_32b(luma_patch: np.ndarray) -> float:
    hist, _ = np.histogram(luma_patch.ravel(), bins=32, range=(0.0, 256.0))
    total = float(hist.sum())
    if total <= 0:
        return 0.0
    p = hist[hist > 0].astype(np.float64) / total
    return float(-(p * np.log2(p)).sum())


def signed_hsv_hue_deg(r: np.ndarray, g: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Compute signed HSV hue in degrees in [-180, 180] for RGB arrays in [0, 255]."""
    rf = r.astype(np.float64) / 255.0
    gf = g.astype(np.float64) / 255.0
    bf = b.astype(np.float64) / 255.0
    cmax = np.maximum(np.maximum(rf, gf), bf)
    cmin = np.minimum(np.minimum(rf, gf), bf)
    delta = cmax - cmin
    hue = np.zeros_like(cmax)
    nz = delta > 1e-9
    rmask = nz & (cmax == rf)
    gmask = nz & (cmax == gf) & ~rmask
    bmask = nz & ~rmask & ~gmask
    hue[rmask] = 60.0 * (((gf[rmask] - bf[rmask]) / delta[rmask]) % 6.0)
    hue[gmask] = 60.0 * (((bf[gmask] - rf[gmask]) / delta[gmask]) + 2.0)
    hue[bmask] = 60.0 * (((rf[bmask] - gf[bmask]) / delta[bmask]) + 4.0)
    hue = np.where(hue > 180.0, hue - 360.0, hue)
    return hue


def compute_sky_reference(arr: np.ndarray) -> np.ndarray:
    """Per-row median sky RGB (uint8) from left/right margins [24:44] and [W-44:W-24]."""
    w = arr.shape[1]
    strips = np.concatenate([arr[:, 24:44, :], arr[:, w - 44 : w - 24, :]], axis=1)
    return np.rint(np.median(strips, axis=1)).astype(np.uint8)


def max_channel_abs_diff_u8(arr: np.ndarray, row_ref: np.ndarray) -> np.ndarray:
    """Memory-efficient uint8 max-channel absolute diff against per-row RGB reference."""
    ref = row_ref[:, None, :]
    r0, r1 = arr[..., 0], ref[..., 0]
    diff = np.maximum(r0, r1) - np.minimum(r0, r1)
    g0, g1 = arr[..., 1], ref[..., 1]
    np.maximum(diff, np.maximum(g0, g1) - np.minimum(g0, g1), out=diff)
    b0, b1 = arr[..., 2], ref[..., 2]
    np.maximum(diff, np.maximum(b0, b1) - np.minimum(b0, b1), out=diff)
    return diff


def compute_non_sky_mask(
    arr: np.ndarray,
    tol: int = 18,
    margin_top: int = 90,
    margin_bot: int = 60,
    margin_lr: int = 24,
) -> np.ndarray:
    """Boolean mask of interior non-sky pixels with frame/cartouche margins masked out."""
    row_ref = compute_sky_reference(arr)
    diff = max_channel_abs_diff_u8(arr, row_ref)
    mask = diff > int(tol)
    if margin_top > 0:
        mask[:margin_top, :] = False
    if margin_bot > 0:
        mask[-margin_bot:, :] = False
    if margin_lr > 0:
        mask[:, :margin_lr] = False
        mask[:, -margin_lr:] = False
    return mask


def pool2x_max(mask: np.ndarray) -> np.ndarray:
    h, w = mask.shape
    h2 = (h // 2) * 2
    w2 = (w // 2) * 2
    return mask[:h2, :w2].reshape(h2 // 2, 2, w2 // 2, 2).any(axis=(1, 3))


def _separable_box_morph(mask: np.ndarray, size: int, is_erode: bool) -> np.ndarray:
    """Fast separable 1D sliding-window box erosion/dilation matching PIL MinFilter/MaxFilter."""
    if size <= 1:
        return mask.copy()
    r = size // 2
    win = 2 * r + 1
    h, w = mask.shape

    # Horizontal pass (edge-replicated padding matches PIL MinFilter/MaxFilter)
    hp = np.pad(mask, ((0, 0), (r, r)), mode="edge")
    cs_h = np.empty((h, w + win), dtype=np.int32)
    cs_h[:, 0] = 0
    np.cumsum(hp, axis=1, dtype=np.int32, out=cs_h[:, 1:])
    h_sum = cs_h[:, win:] - cs_h[:, :-win]
    h_res = (h_sum == win) if is_erode else (h_sum > 0)

    # Vertical pass
    vp = np.pad(h_res, ((r, r), (0, 0)), mode="edge")
    cs_v = np.empty((h + win, w), dtype=np.int32)
    cs_v[0, :] = 0
    np.cumsum(vp, axis=0, dtype=np.int32, out=cs_v[1:, :])
    v_sum = cs_v[win:, :] - cs_v[:-win, :]
    return (v_sum == win) if is_erode else (v_sum > 0)


def dilate_mask_pil(mask: np.ndarray, size: int = 5) -> np.ndarray:
    return _separable_box_morph(mask, size=size, is_erode=False)


def erode_mask_pil(mask: np.ndarray, size: int = 5) -> np.ndarray:
    return _separable_box_morph(mask, size=size, is_erode=True)


def rle_connected_components_4(mask: np.ndarray) -> Tuple[List[Dict[str, Any]], List[Tuple[int, int, int, int]], List[int]]:
    """Pure-Python/numpy RLE 4-connected components (no scipy).

    Returns (components_sorted_by_area_desc, runs[(y, x0, x1, run_idx)], parent_array).
    """
    h, w = mask.shape
    parent: List[int] = []

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
            else:
                parent[ra] = rb

    row_runs: List[List[Tuple[int, int, int]]] = []
    all_runs: List[Tuple[int, int, int, int]] = []

    # Fast vectorized edge detection per row
    padded = np.zeros((h, w + 2), dtype=np.int8)
    padded[:, 1:-1] = mask.astype(np.int8)
    diffs = np.diff(padded, axis=1)

    for y in range(h):
        starts = np.flatnonzero(diffs[y] == 1)
        if starts.size == 0:
            row_runs.append([])
            continue
        ends = np.flatnonzero(diffs[y] == -1)
        cur: List[Tuple[int, int, int]] = []
        for s_val, e_val in zip(starts.tolist(), ends.tolist()):
            rid = len(parent)
            parent.append(rid)
            cur.append((s_val, e_val, rid))
            all_runs.append((y, s_val, e_val, rid))
        row_runs.append(cur)

        if y > 0:
            prev = row_runs[y - 1]
            if prev:
                i = 0
                j = 0
                lp = len(prev)
                lc = len(cur)
                while i < lp and j < lc:
                    ps, pe, prid = prev[i]
                    cs, ce, crid = cur[j]
                    if pe <= cs:
                        i += 1
                    elif ce <= ps:
                        j += 1
                    else:
                        union(prid, crid)
                        if pe < ce:
                            i += 1
                        else:
                            j += 1

    stats: Dict[int, List[int]] = {}
    for y, s_val, e_val, rid in all_runs:
        root = find(rid)
        length = e_val - s_val
        entry = stats.get(root)
        if entry is None:
            stats[root] = [length, s_val, y, e_val, y + 1]
        else:
            entry[0] += length
            if s_val < entry[1]:
                entry[1] = s_val
            if y < entry[2]:
                entry[2] = y
            if e_val > entry[3]:
                entry[3] = e_val
            if y + 1 > entry[4]:
                entry[4] = y + 1

    # Flatten parents
    for idx in range(len(parent)):
        parent[idx] = find(idx)

    comps = [
        {
            "root": root,
            "area": vals[0],
            "bbox": (vals[1], vals[2], vals[3], vals[4]),
        }
        for root, vals in stats.items()
    ]
    comps.sort(key=lambda c: c["area"], reverse=True)
    return comps, all_runs, parent


def _attach_raw_areas(
    comps: List[Dict[str, Any]],
    runs: List[Tuple[int, int, int, int]],
    parent: List[int],
    pooled: np.ndarray,
) -> List[Dict[str, Any]]:
    """Compute pre-dilation raw pixel count inside each dilated connected component."""
    h, w = pooled.shape
    row_cs = np.empty((h, w + 1), dtype=np.int32)
    row_cs[:, 0] = 0
    np.cumsum(pooled, axis=1, dtype=np.int32, out=row_cs[:, 1:])

    raw_counts: Dict[int, int] = {}
    for y, x0, x1, rid in runs:
        cnt = int(row_cs[y, x1] - row_cs[y, x0])
        if cnt:
            root = parent[rid]
            raw_counts[root] = raw_counts.get(root, 0) + cnt

    for c in comps:
        c["raw_area"] = raw_counts.get(c["root"], 0)
    return comps


def filter_dilated_components(
    pooled: np.ndarray,
    dilate_size: int = 5,
    min_raw_2x: int = 5,
    min_dilated_2x: int = 45,
) -> List[Dict[str, Any]]:
    """Dilate pooled 2x mask, find 4-connected components, and filter by BOTH raw & dilated areas."""
    dilated = dilate_mask_pil(pooled, size=dilate_size)
    comps, runs, parent = rle_connected_components_4(dilated)
    _attach_raw_areas(comps, runs, parent, pooled)
    return [
        c
        for c in comps
        if c["raw_area"] >= min_raw_2x and c["area"] >= min_dilated_2x
    ]


def find_interior_components(
    arr: np.ndarray,
    tol: int = 18,
    margin_top: int = 90,
    margin_bot: int = 60,
    margin_lr: int = 24,
    min_raw_2x: int = 5,
    min_dilated_2x: int = 45,
) -> List[Dict[str, Any]]:
    """Detect non-sky connected components at 2x pooled + 5x5 dilation with pre-dilation raw area guard."""
    non_sky = compute_non_sky_mask(
        arr,
        tol=tol,
        margin_top=margin_top,
        margin_bot=margin_bot,
        margin_lr=margin_lr,
    )
    pooled = pool2x_max(non_sky)
    return filter_dilated_components(
        pooled,
        dilate_size=5,
        min_raw_2x=min_raw_2x,
        min_dilated_2x=min_dilated_2x,
    )


@functools.lru_cache(maxsize=2)
def get_day_island_and_exterior_masks() -> Dict[str, Any]:
    """Derive canonical island, exterior-sky masks & cached day components from diorama_day.webp.

    Returns dict with:
      - 'island_full': (2722, 6165) bool main diorama island mask
      - 'island_2x': (1361, 3082) bool main island at 2x pooled (~1.0 m/px)
      - 'ext_sky_2x': (1361, 3082) bool exterior sky (connected to image border)
      - 'ext_sky_eroded_full': (2722, 6165) bool exterior sky eroded by ~12 overview px outside island
      - 'day_components': filtered connected components (raw_area >= 5, area >= 45) for T2.FA1.04 reuse
    """
    day = load_overview_rgb("day")
    h, w = day.shape[:2]
    non_sky = compute_non_sky_mask(day, tol=18, margin_top=90, margin_bot=60, margin_lr=24)
    pooled = pool2x_max(non_sky)
    dilated = dilate_mask_pil(pooled, size=5)
    comps, runs, parent = rle_connected_components_4(dilated)
    _attach_raw_areas(comps, runs, parent, pooled)
    day_components = [c for c in comps if c["raw_area"] >= 5 and c["area"] >= 45]
    main_root = comps[0]["root"]

    island_2x = np.zeros(pooled.shape, dtype=bool)
    for y, x0, x1, rid in runs:
        if parent[rid] == main_root:
            island_2x[y, x0:x1] = True

    # Exterior sky at 2x: components of (~island_2x) that touch the border
    not_island = ~island_2x
    sky_comps, sky_runs, sky_parent = rle_connected_components_4(not_island)
    h2, w2 = island_2x.shape
    border_roots = set()
    for c in sky_comps:
        x0, y0, x1, y1 = c["bbox"]
        if x0 == 0 or y0 == 0 or x1 >= w2 or y1 >= h2:
            border_roots.add(c["root"])

    ext_sky_2x = np.zeros_like(island_2x)
    for y, x0, x1, rid in sky_runs:
        if sky_parent[rid] in border_roots:
            ext_sky_2x[y, x0:x1] = True

    # Upsample island_2x to full overview size and intersect with non_sky for crisp island pixels
    island_up = np.asarray(
        Image.fromarray(island_2x.astype(np.uint8) * 255, mode="L").resize((w, h), Image.NEAREST),
        dtype=np.uint8,
    ) > 0
    island_full = island_up & non_sky

    # Eroded exterior sky (~12 overview px = 6 px at 2x -> 13x13 box erosion)
    ext_sky_eroded_2x = erode_mask_pil(ext_sky_2x, size=13)
    ext_sky_eroded_full = np.asarray(
        Image.fromarray(ext_sky_eroded_2x.astype(np.uint8) * 255, mode="L").resize((w, h), Image.NEAREST),
        dtype=np.uint8,
    ) > 0
    # Mask frame/cartouche margins on exterior sky check
    ext_sky_eroded_full[:90, :] = False
    ext_sky_eroded_full[-60:, :] = False
    ext_sky_eroded_full[:, :24] = False
    ext_sky_eroded_full[:, -24:] = False

    return {
        "island_full": island_full,
        "island_2x": island_2x,
        "ext_sky_2x": ext_sky_2x,
        "ext_sky_eroded_full": ext_sky_eroded_full,
        "day_components": day_components,
    }


@functools.lru_cache(maxsize=2)
def get_lake_zurich_mask_2x() -> Dict[str, np.ndarray]:
    """Opaque-box Lake Zurich water mask (2x pooled overview) from diorama_day.webp.

    Finds the largest blue 4-connected component inside the diorama island and
    returns both the raw 2x mask and an eroded (~2 m interior buffer, size=5)
    mask so shoreline boardwalks/piers never false-fail while offshore water
    intrusions are caught cleanly.
    """
    day = load_overview_rgb("day")
    island_full = get_day_island_and_exterior_masks()["island_full"]
    r = day[..., 0].astype(np.int16)
    g = day[..., 1].astype(np.int16)
    b = day[..., 2].astype(np.int16)
    blue = (b > r + 15) & (g > r + 10) & island_full

    h, w = blue.shape
    blue_2x = blue[: (h // 2) * 2, : (w // 2) * 2].reshape(h // 2, 2, w // 2, 2).all(axis=(1, 3))
    comps, runs, parent = rle_connected_components_4(blue_2x)

    lake_2x = np.zeros_like(blue_2x, dtype=np.bool_)
    if comps:
        lake_root = comps[0]["root"]
        for y, x0, x1, rid in runs:
            if parent[rid] == lake_root:
                lake_2x[y, x0:x1] = True

    lake_eroded_2x = erode_mask_pil(lake_2x, size=5)
    return {
        "lake_2x": lake_2x,
        "lake_eroded_2x": lake_eroded_2x,
    }


@functools.lru_cache(maxsize=64)
def _class_tile(col: int, row: int) -> np.ndarray:
    """What each point of a tile shows (docs/assets/tiles/class), as code numbers."""
    return np.asarray(Image.open(TILES_DIR / "class" / f"{col}_{row}.webp").convert("RGB"))[..., 0]


def count_depth_roof_small_hits(
    pts: List[List[float]],
    b_occ: np.ndarray,
    d16_map: np.ndarray,
    dy_lo: int,
    dy_hi: int,
    max_delta: int = 45,
) -> Tuple[int, int]:
    """Count open-air (occ==0) roof-band centerline samples with small occluder hits.

    A small positive delta (0 < veh_d16 - scene_d16 <= max_delta) directly above
    an open-air rail/road centerline indicates overhead wire/pole occluder pixels
    punching holes across tall vehicle roofs. A tree whose crown really leans over the
    road does hide a roof and is no such fault (class tiles: 19 trunk, 20-39 crowns).
    """
    mw, mh = get_canvas_dims()

    def in_tree(px: int, py: int) -> bool:
        mx, my = int((px + 0.5) * mw / w), int((py + 0.5) * mh / h)
        tile = _class_tile(mx // 1024, my // 1024)
        near = tile[max(0, my % 1024 - 3) : my % 1024 + 4, max(0, mx % 1024 - 3) : mx % 1024 + 4]
        return bool(np.any((near >= 19) & (near < 40)))

    h, w = b_occ.shape
    small_hits = 0
    total = 0
    for p in pts:
        if len(p) < 4:
            continue
        u, v, occ, vd16 = float(p[0]), float(p[1]), int(p[2]), int(round(float(p[3])))
        if occ:
            continue
        x = int(round(u * (w - 1)))
        y = int(round(v * (h - 1)))
        y0 = max(0, y - dy_hi)
        y1 = max(0, y - dy_lo + 1)
        if 0 <= x < w and y0 < y1:
            total += 1
            col_occ = b_occ[y0:y1, x]
            if np.any(col_occ):
                dd = vd16 - d16_map[y0:y1, x][col_occ].astype(np.int32)
                rows = (np.nonzero(col_occ)[0] + y0)[(dd > 0) & (dd <= max_delta)]
                if any(not in_tree(x, int(r)) for r in rows):
                    small_hits += 1
    return small_hits, total


def distance_to_exterior_sky_m(u: float, v: float) -> float:
    """Euclidean distance in meters from normalized (u, v) to exterior sky."""
    masks = get_day_island_and_exterior_masks()
    ext = masks["ext_sky_2x"]
    h2, w2 = ext.shape
    cx = int(round(u * (w2 - 1)))
    cy = int(round(v * (h2 - 1)))
    cx = max(0, min(w2 - 1, cx))
    cy = max(0, min(h2 - 1, cy))
    if ext[cy, cx]:
        return 0.0

    canvas_w, _ = get_canvas_dims()
    overview_w, _ = get_overview_dims()
    m_per_2x_px = get_master_mpp() * (canvas_w / max(1, overview_w)) * 2.0

    for rad in (60, 180, 400, 1200):
        y0 = max(0, cy - rad)
        y1 = min(h2, cy + rad + 1)
        x0 = max(0, cx - rad)
        x1 = min(w2, cx + rad + 1)
        sub = ext[y0:y1, x0:x1]
        ys, xs = np.nonzero(sub)
        if ys.size > 0:
            dy = (ys + y0) - cy
            dx = (xs + x0) - cx
            return float(np.sqrt(np.min(dx * dx + dy * dy))) * m_per_2x_px
    return float("inf")


def pixel_turn_angles_deg(
    pts: List[List[float]],
    width: int | None = None,
    height: int | None = None,
) -> Tuple[float, int, int]:
    """Compute consecutive segment turn angles in full pixel space (du*W, dv*H).

    Returns (max_angle_deg, count_gt_45, count_gt_90).
    """
    if len(pts) < 3:
        return 0.0, 0, 0

    if width is None or height is None:
        cw, ch = get_canvas_dims()
        width = cw if width is None else width
        height = ch if height is None else height

    coords = np.array([[p[0] * width, p[1] * height] for p in pts], dtype=np.float64)
    vecs = np.diff(coords, axis=0)
    norms = np.hypot(vecs[:, 0], vecs[:, 1])
    # Filter degenerate near-zero segments
    valid = norms > 1e-4
    vecs = vecs[valid]
    norms = norms[valid]
    if len(vecs) < 2:
        return 0.0, 0, 0

    unit = vecs / norms[:, None]
    dots = np.sum(unit[:-1] * unit[1:], axis=1)
    dots = np.clip(dots, -1.0, 1.0)
    angles = np.degrees(np.arccos(dots))
    max_ang = float(np.max(angles))
    gt45 = int(np.sum(angles > 45.0))
    gt90 = int(np.sum(angles > 90.0))
    return max_ang, gt45, gt90


def uv_pixel_distance(uv1: Tuple[float, float], uv2: Tuple[float, float]) -> float:
    """Distance in 0.25 m/px reference pixels (meter-consistent across master resolutions)."""
    cw, ch = get_canvas_dims()
    scale = get_master_mpp() / 0.25
    return math.hypot((uv1[0] - uv2[0]) * cw * scale, (uv1[1] - uv2[1]) * ch * scale)
