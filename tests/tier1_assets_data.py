"""Tier 1 (Python): Static Visual Assets, Geospatial Schemas, Guardrails & Audio Media Integrity."""

from __future__ import annotations

import concurrent.futures
import json
import math
import re
import sys
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tests.lib.assets_helper import (
    ALL_LANDMARK_IDS_V9,
    ASSETS_DIR,
    AUDIO_DIR,
    AUDIO_FILES,
    AUDIO_INDEX,
    BADWEG_LV95,
    BADWEG_PIER_ID,
    BADWEG_UV,
    BAHNHOF_PLATFORM_UV,
    CANVAS_H,
    CANVAS_W,
    CF_MEYER_HAUS_LV95,
    DATA_DIR,
    DOCS_DIR,
    LINDT_HOC_ID,
    NEW_LANDMARK_IDS_V9,
    OBSOLETE_DETAIL_PLATES,
    OBSOLETE_DETAIL_PLATE_STEMS,
    OVERVIEW_H,
    OVERVIEW_W,
    PRESETS,
    RENDERS_CROPS_DIR,
    REQUIRED_LANDMARK_IDS,
    REQUIRED_ROAD_IDS,
    REQUIRED_VIGNETTE_KEYS_V9,
    TILES_DIR,
    count_depth_roof_small_hits,
    count_unique_rgb_colors,
    crop_landmark_meter_box,
    distance_to_exterior_sky_m,
    extract_vignette_uv_anchors,
    ffprobe_audio,
    get_landmark_uv,
    get_overview_dims,
    load_animations_json,
    load_depth_rgb,
    load_interactive_json,
    load_manifest,
    load_overview_rgb,
    load_tile_rgb,
    uv_pixel_distance,
    tile_audit,
)
from tests.lib.report import parse_cli_args_for_module, run_unittest_module, test_meta


class TestTier1FA1Assets(unittest.TestCase):
    """FA1: Static Visual Assets, Tile Pyramid, Depth Map & Detail Plates."""

    @test_meta("T1.FA1.01", "Overviews diorama_{day,sunset,night}.webp match consistent RGB dims >=6165x2722")
    def test_01_overviews(self) -> None:
        ow, oh = get_overview_dims()
        self.assertGreaterEqual(ow, OVERVIEW_W, f"Day overview width {ow} < {OVERVIEW_W}")
        self.assertGreaterEqual(oh, OVERVIEW_H, f"Day overview height {oh} < {OVERVIEW_H}")
        for preset in PRESETS:
            p = ASSETS_DIR / f"diorama_{preset}.webp"
            self.assertTrue(p.is_file(), f"Missing overview file: {p}")
            size_bytes = p.stat().st_size
            self.assertGreater(size_bytes, 500_000, f"{p.name} too small ({size_bytes} bytes)")
            with Image.open(p) as im:
                self.assertEqual(
                    im.size,
                    (ow, oh),
                    f"{p.name} size {im.size} != ({ow}, {oh})",
                )
                self.assertEqual(im.mode, "RGB", f"{p.name} mode {im.mode} != RGB")

    @test_meta("T1.FA1.02", "Tile manifests >=27500x12000, <=0.115mpp (0.11 m/px), 1024px tiles & consistent z1 pyramid")
    def test_02_tile_manifests(self) -> None:
        ref_sig = None
        for preset in PRESETS:
            m = load_manifest(preset)
            w = int(m.get("width", 0))
            h = int(m.get("height", 0))
            ts = int(m.get("tileSize", 0))
            cols = int(m.get("cols", 0))
            rows = int(m.get("rows", 0))
            mpp = float(m.get("mpp", 999.0))

            self.assertGreaterEqual(w, 27500, f"{preset} manifest width {w} < 27500 (0.11 m/px)")
            self.assertGreaterEqual(h, 12000, f"{preset} manifest height {h} < 12000 (0.11 m/px)")
            self.assertLessEqual(mpp, 0.115, f"{preset} manifest mpp {mpp} > 0.115 (0.11 m/px)")
            self.assertGreater(mpp, 0.0, f"{preset} manifest mpp {mpp} <= 0")
            self.assertEqual(ts, 1024, f"{preset} manifest tileSize {ts} != 1024")
            self.assertEqual(cols, math.ceil(w / ts), f"{preset} manifest cols {cols} != ceil({w}/{ts})")
            self.assertEqual(rows, math.ceil(h / ts), f"{preset} manifest rows {rows} != ceil({h}/{ts})")
            self.assertAlmostEqual(float(m.get("depthMin", 0)), -2400.0, places=2)
            self.assertAlmostEqual(float(m.get("depthMax", 0)), 2400.0, places=2)
            self.assertEqual(m.get("preset"), preset, f"{preset} manifest preset field mismatch")

            sig = (w, h, ts, cols, rows, round(mpp, 6))
            if ref_sig is None:
                ref_sig = sig
            else:
                self.assertEqual(sig, ref_sig, f"{preset} manifest dims/mpp {sig} != day {ref_sig}")

            z1 = m.get("z1")
            self.assertIsInstance(z1, dict, f"{preset} manifest missing 'z1' mid-res pyramid metadata")
            z1_w = int(z1.get("width", 0))
            z1_h = int(z1.get("height", 0))
            z1_ts = int(z1.get("tileSize", 0))
            z1_cols = int(z1.get("cols", 0))
            z1_rows = int(z1.get("rows", 0))
            z1_mpp = float(z1.get("mpp", 0.0))
            self.assertEqual(z1_w, w // 2, f"{preset} z1.width {z1_w} != {w // 2}")
            self.assertEqual(z1_h, h // 2, f"{preset} z1.height {z1_h} != {h // 2}")
            self.assertAlmostEqual(
                z1_mpp,
                mpp * 2.0,
                places=3,
                msg=f"{preset} z1.mpp {z1_mpp} != {mpp * 2.0:.3f} (2x master mpp)",
            )
            self.assertEqual(z1_ts, 1024, f"{preset} z1.tileSize {z1_ts} != 1024")
            self.assertEqual(z1_cols, math.ceil(z1_w / z1_ts), f"{preset} z1.cols {z1_cols} != ceil({z1_w}/{z1_ts})")
            self.assertEqual(z1_rows, math.ceil(z1_h / z1_ts), f"{preset} z1.rows {z1_rows} != ceil({z1_h}/{z1_ts})")
            self.assertEqual(z1.get("path"), "z1", f"{preset} z1.path {z1.get('path')!r} != 'z1'")

    @test_meta("T1.FA1.03", "Every tile of all 9 picture sets (lossy) and both class sets (lossless) is there with exact dims, <500 KB")
    def test_03_all_tiles(self) -> None:
        bad, count, _ = tile_audit()
        self.assertEqual(bad, [], f"{len(bad)} faulty tiles: {'; '.join(bad[:6])}")
        m = load_manifest("day")
        per_set = int(m["cols"]) * int(m["rows"]) + int(m["z1"]["cols"]) * int(m["z1"]["rows"])
        self.assertEqual(count, per_set * 11)

    @test_meta("T1.FA1.04", "Depth PNG matches day overview dims & exact (B==255)<=>(d16<65535) invariant")
    def test_04_depth_map(self) -> None:
        p = ASSETS_DIR / "kilchberg_depth.png"
        self.assertTrue(p.is_file(), "Missing docs/assets/kilchberg_depth.png")
        arr = load_depth_rgb()
        exp_shape = load_overview_rgb("day").shape
        self.assertEqual(arr.shape, exp_shape, f"Unexpected depth shape {arr.shape} != day overview {exp_shape}")

        b_vals = set(np.unique(arr[..., 2]).tolist())
        self.assertTrue(b_vals.issubset({0, 255}), f"Depth B channel has non-binary values: {b_vals}")

        d16 = (arr[..., 0].astype(np.uint16) << 8) | arr[..., 1].astype(np.uint16)
        b_occ = arr[..., 2] == 255
        d_occ = d16 < 65535
        mismatches = int(np.sum(b_occ != d_occ))
        self.assertEqual(mismatches, 0, f"Depth invariant (B==255)<=>(d16<65535) failed on {mismatches} pixels")

        occ_frac = float(np.mean(b_occ))
        self.assertGreaterEqual(occ_frac, 0.12, f"Occluder fraction {occ_frac:.4f} < 0.12")
        self.assertLessEqual(occ_frac, 0.35, f"Occluder fraction {occ_frac:.4f} > 0.35")

        valid_d16 = d16[b_occ]
        self.assertGreater(int(valid_d16.min()), 0, "Found d16==0 inside occluder mask")
        self.assertGreaterEqual(int(valid_d16.min()), 10000, f"Valid d16 min {valid_d16.min()} suspiciously low")
        self.assertLessEqual(int(valid_d16.max()), 55000, f"Valid d16 max {valid_d16.max()} suspiciously high")

    @test_meta("T1.FA1.05", "Zero obsolete separate detail plates remain in docs/assets/ or renders/crops/")
    def test_05_detail_plates(self) -> None:
        leftover_docs = sorted(
            {
                p.name
                for p in list(ASSETS_DIR.glob("0[1-9]_*.webp")) + list(ASSETS_DIR.glob("10_*.webp"))
                if p.is_file()
            }
            | {fname for fname in OBSOLETE_DETAIL_PLATES if (ASSETS_DIR / fname).is_file()}
        )
        self.assertEqual(
            leftover_docs,
            [],
            f"Obsolete separate detail plates still exist in docs/assets/: {', '.join(leftover_docs)}",
        )

        leftover_crops: list[str] = []
        if RENDERS_CROPS_DIR.is_dir():
            leftover_crops = sorted(
                {
                    p.name
                    for p in list(RENDERS_CROPS_DIR.glob("0[1-9]_*.png")) + list(RENDERS_CROPS_DIR.glob("10_*.png"))
                    if p.is_file()
                }
                | {f"{stem}.png" for stem in OBSOLETE_DETAIL_PLATE_STEMS if (RENDERS_CROPS_DIR / f"{stem}.png").is_file()}
            )
        self.assertEqual(
            leftover_crops,
            [],
            f"Obsolete detail plate PNGs still exist in renders/crops/: {', '.join(leftover_crops)}",
        )

    @test_meta("T1.FA1.06", "Class pictures name only known surfaces and lie exactly on the painted picture")
    def test_06_class_pictures(self) -> None:
        known = {0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 19, *range(20, 44)}
        m = load_manifest("day")
        cols, rows = int(m["cols"]), int(m["rows"])
        px = {k: [] for k in ("lawn", "lake", "crown")}
        for c, r in ((cols // 2, rows // 2), (cols // 3, rows // 3), (cols // 2, rows * 2 // 3), (cols * 2 // 3, rows // 3)):
            day = load_tile_rgb("day", c, r).astype(np.int16)
            for name in ("class", "class_bare"):
                cls = load_tile_rgb(name, c, r)
                self.assertEqual(cls.shape, day.shape)
                odd = set(np.unique(cls[..., 0]).tolist()) - known
                self.assertFalse(odd, f"{name}/{c}_{r}.webp holds unknown surface codes {sorted(odd)}")
                crown = (cls[..., 0] >= 20) & (cls[..., 0] < 40)
                self.assertTrue(np.array_equal(cls[..., 1] > 0, crown), f"{name}/{c}_{r}.webp: tree numbers off the crowns")
            s = load_tile_rgb("class", c, r)[..., 0]
            px["lawn"].append(day[s == 1]); px["lake"].append(day[s == 9]); px["crown"].append(day[(s >= 20) & (s < 28) & (s != 26)])
        lawn, lake, crown = (np.concatenate(px[k]) for k in ("lawn", "lake", "crown"))
        for name, p in (("lawn", lawn), ("lake", lake), ("crown", crown)):
            self.assertGreater(len(p), 20_000, f"too few {name} pixels sampled")
        green = lambda p: float(((p[:, 1] > p[:, 0]) & (p[:, 1] > p[:, 2])).mean())
        self.assertGreater(green(lawn), 0.95, "lawn in the class picture is not green in the day picture")
        self.assertGreater(green(crown), 0.90, "leafy crowns in the class picture are not green in the day picture")
        self.assertGreater(float((lake[:, 2] > lake[:, 0] + 15).mean()), 0.95, "lake in the class picture is not blue in the day picture")

    @test_meta("T1.FA1.07", "index.html asset versions synced, zero CDN scripts")
    def test_07_index_html_contract(self) -> None:
        html = (DOCS_DIR / "index.html").read_text(encoding="utf-8")

        # No external CDN <script> tags required for core functionality
        ext_scripts = re.findall(r'<script[^>]+src=["\'](https?:)?//[^"\']+["\']', html, flags=re.IGNORECASE)
        self.assertEqual(ext_scripts, [], f"External CDN scripts found in index.html: {ext_scripts}")

        css_m = re.search(r'styles\.css\?v=([0-9A-Za-z._-]+)', html)
        js_m = re.search(r'app\.js\?v=([0-9A-Za-z._-]+)', html)
        self.assertIsNotNone(css_m, "styles.css missing ?v= version query parameter")
        self.assertIsNotNone(js_m, "app.js missing ?v= version query parameter")
        self.assertEqual(
            css_m.group(1),
            js_m.group(1),
            f"Asset version mismatch in docs/index.html: styles.css?v={css_m.group(1)} vs app.js?v={js_m.group(1)}",
        )

    @test_meta("T1.FA1.08", "Depth map open-air roof small hits <2% trains and main roads")
    def test_08_depth_open_air_roof_hits(self) -> None:
        arr = load_depth_rgb()
        b_occ = arr[..., 2] == 255
        d16_map = (arr[..., 0].astype(np.uint16) << 8) | arr[..., 1].astype(np.uint16)

        occ_frac = float(np.mean(b_occ))
        self.assertGreaterEqual(occ_frac, 0.12, f"Occluder fraction {occ_frac:.4f} < 0.12")
        self.assertLessEqual(occ_frac, 0.35, f"Occluder fraction {occ_frac:.4f} > 0.35")
        self.assertGreater(int(np.sum(b_occ)), 100_000, "Depth occluder pixel count <= 100,000")

        anim = load_animations_json()
        trains_by_id = {t["id"]: t for t in anim.get("trains", [])}
        roads_by_id = {r["id"]: r for r in anim.get("roads", [])}

        violations = []
        for tid in ("sbb_s8_south", "sbb_ic_north"):
            self.assertIn(tid, trains_by_id, f"Missing train corridor '{tid}' in kilchberg_animations.json")
            hits, total = count_depth_roof_small_hits(
                trains_by_id[tid].get("pts", []), b_occ, d16_map, dy_lo=4, dy_hi=8, max_delta=45
            )
            self.assertGreater(total, 0, f"Train '{tid}' has 0 open-air samples")
            frac = hits / total
            if frac >= 0.02:
                violations.append(f"train/{tid}: {hits}/{total} ({frac * 100:.2f}% >= 2.0%)")

        main_roads = (
            "seestrasse_sb",
            "seestrasse_nb",
            "dorfstrasse_viaduct_up",
            "dorfstrasse_viaduct_dn",
            "alte_landstrasse_eb",
            "alte_landstrasse_wb",
        )
        for rid in main_roads:
            self.assertIn(rid, roads_by_id, f"Missing main road '{rid}' in kilchberg_animations.json")
            hits, total = count_depth_roof_small_hits(
                roads_by_id[rid].get("pts", []), b_occ, d16_map, dy_lo=3, dy_hi=7, max_delta=45
            )
            self.assertGreater(total, 0, f"Road '{rid}' has 0 open-air samples")
            frac = hits / total
            if frac >= 0.02:                                       # roadside crowns and house corners may touch a roof
                violations.append(f"road/{rid}: {hits}/{total} ({frac * 100:.2f}% >= 2.0%)")

        self.assertEqual(
            violations,
            [],
            f"Open-air roof small occluder hits exceed v8.0 Contract #1 limits: {'; '.join(violations)}",
        )

    @test_meta("T1.FA1.09", "index.html ES module app.js, synced ?v=, zero CDN scripts")
    def test_09_es_module_contract(self) -> None:
        html = (DOCS_DIR / "index.html").read_text(encoding="utf-8")

        ext_scripts = re.findall(r'<script[^>]+src=["\'](https?:)?//[^"\']+["\']', html, flags=re.IGNORECASE)
        self.assertEqual(ext_scripts, [], f"External CDN scripts found in index.html: {ext_scripts}")

        mod_m = re.search(
            r'<script\b(?=[^>]*\btype=["\']module["\'])(?=[^>]*\bsrc=["\']app\.js\?v=([0-9A-Za-z._-]+)["\'])[^>]*>',
            html,
            flags=re.IGNORECASE,
        )
        self.assertIsNotNone(
            mod_m,
            'docs/index.html missing <script type="module" src="app.js?v=..."> (v8.0 Contract #3)',
        )

        css_m = re.search(r'styles\.css\?v=([0-9A-Za-z._-]+)', html)
        self.assertIsNotNone(css_m, "styles.css missing ?v= version query parameter")
        self.assertEqual(
            css_m.group(1),
            mod_m.group(1),
            f"ES module version mismatch: styles.css?v={css_m.group(1)} vs app.js?v={mod_m.group(1)}",
        )

        js_dir = DOCS_DIR / "js"
        self.assertTrue(js_dir.is_dir(), "Missing docs/js/ ES module directory (v8.0 Contract #3)")
        js_modules = list(js_dir.rglob("*.js"))
        self.assertGreaterEqual(
            len(js_modules),
            3,
            f"Expected >=3 ES modules under docs/js/, found {len(js_modules)}",
        )

    @test_meta("T1.FA1.10", "All 16 landmark regions cropped directly from 0.11 m/px day master tiles valid")
    def test_10_all_10_detail_plates_v9(self) -> None:
        m_day = load_manifest("day")
        mpp = float(m_day.get("mpp", 999.0))
        expected_min_px = max(100, int(round(36.0 / max(mpp, 0.05))))
        for lid in ALL_LANDMARK_IDS_V9:
            crop = crop_landmark_meter_box("day", lid, -20.0, -20.0, 20.0, 20.0)
            self.assertEqual(crop.ndim, 3, f"Landmark '{lid}' crop must be HxWx3 RGB")
            self.assertEqual(crop.shape[2], 3, f"Landmark '{lid}' crop must have 3 channels")
            self.assertGreaterEqual(
                crop.shape[0],
                expected_min_px,
                f"Landmark '{lid}' crop height {crop.shape[0]} < {expected_min_px}",
            )
            self.assertGreaterEqual(
                crop.shape[1],
                expected_min_px,
                f"Landmark '{lid}' crop width {crop.shape[1]} < {expected_min_px}",
            )
            n_colors = count_unique_rgb_colors(crop)
            self.assertGreater(n_colors, 4, f"Landmark '{lid}' master tile region appears blank ({n_colors} colors)")

    @test_meta("T1.FA1.11", "0.11 m/px resolution contract (<=0.115mpp, >=27500x12000, JSON/manifest/z1 parity & shift_y)")
    def test_11_v10_resolution_contract(self) -> None:
        m_day = load_manifest("day")
        day_w = int(m_day.get("width", 0))
        day_h = int(m_day.get("height", 0))
        day_mpp = float(m_day.get("mpp", 999.0))
        self.assertLessEqual(day_mpp, 0.115, f"day manifest mpp {day_mpp} > 0.115 (0.11 m/px)")
        self.assertGreaterEqual(day_w, 27500, f"day manifest width {day_w} < 27500 (0.11 m/px)")
        self.assertGreaterEqual(day_h, 12000, f"day manifest height {day_h} < 12000 (0.11 m/px)")

        for preset in PRESETS:
            m = load_manifest(preset)
            self.assertEqual(int(m.get("width", 0)), day_w, f"{preset} manifest width != day {day_w}")
            self.assertEqual(int(m.get("height", 0)), day_h, f"{preset} manifest height != day {day_h}")
            self.assertAlmostEqual(float(m.get("mpp", 0.0)), day_mpp, places=5, msg=f"{preset} mpp != day {day_mpp}")
            z1 = m.get("z1")
            self.assertIsInstance(z1, dict, f"{preset} manifest missing 'z1' pyramid")
            self.assertAlmostEqual(
                float(z1.get("mpp", 0.0)),
                day_mpp * 2.0,
                places=3,
                msg=f"{preset} z1.mpp != {day_mpp * 2.0:.3f} (0.22 m/px)",
            )
            self.assertEqual(int(z1.get("width", 0)), day_w // 2, f"{preset} z1.width != {day_w // 2}")
            self.assertEqual(int(z1.get("height", 0)), day_h // 2, f"{preset} z1.height != {day_h // 2}")

        inter = load_interactive_json()
        self.assertEqual(int(inter.get("canvas_width", 0)), day_w, "kilchberg_interactive.json canvas_width != manifest")
        self.assertEqual(int(inter.get("canvas_height", 0)), day_h, "kilchberg_interactive.json canvas_height != manifest")
        self.assertAlmostEqual(
            float(inter.get("camera", {}).get("mpp", 0.0)),
            day_mpp,
            places=5,
            msg="kilchberg_interactive.json camera.mpp != manifest",
        )

        anim = load_animations_json()
        self.assertEqual(int(anim.get("canvas_width", 0)), day_w, "kilchberg_animations.json canvas_width != manifest")
        self.assertEqual(int(anim.get("canvas_height", 0)), day_h, "kilchberg_animations.json canvas_height != manifest")
        self.assertAlmostEqual(
            float(anim.get("mpp", 0.0)),
            day_mpp,
            places=5,
            msg="kilchberg_animations.json mpp != manifest",
        )
        shift_y = anim.get("shift_y")
        self.assertIsInstance(shift_y, (int, float), "kilchberg_animations.json missing numeric 'shift_y' (Contract #2)")
        self.assertFalse(isinstance(shift_y, bool), "kilchberg_animations.json shift_y must not be bool")
        self.assertTrue(
            math.isfinite(float(shift_y)) and float(shift_y) > 0.0,
            f"kilchberg_animations.json shift_y={shift_y!r} must be finite and > 0",
        )


class TestTier1FA2GeospatialData(unittest.TestCase):
    """FA2: Geospatial Metadata, Landmarks, Living-World Routes & Guardrails."""

    @test_meta("T1.FA2.01", "kilchberg_interactive.json schema, >=27500x12000, <=0.115mpp & >=10 landmarks (0..9 preserved)")
    def test_01_interactive_schema(self) -> None:
        data = load_interactive_json()
        w = int(data.get("canvas_width", 0))
        h = int(data.get("canvas_height", 0))
        self.assertGreaterEqual(w, 27500, f"interactive canvas_width {w} < 27500 (0.11 m/px)")
        self.assertGreaterEqual(h, 12000, f"interactive canvas_height {h} < 12000 (0.11 m/px)")

        cam = data.get("camera", {})
        self.assertAlmostEqual(float(cam.get("azimuth_from_deg", 0)), 102.0, places=2)
        self.assertAlmostEqual(float(cam.get("pitch_deg", 0)), 30.0, places=2)
        self.assertLessEqual(float(cam.get("mpp", 999.0)), 0.115, f"interactive camera.mpp {cam.get('mpp')} > 0.115")
        self.assertGreater(float(cam.get("mpp", 0.0)), 0.0, "interactive camera.mpp <= 0")
        self.assertAlmostEqual(float(cam.get("z_exag", 0)), 1.16, places=3)

        lms = data.get("landmarks", [])
        self.assertGreaterEqual(len(lms), 10, f"Expected >=10 landmarks, got {len(lms)}")
        self.assertEqual(
            [lm.get("id") for lm in lms[:10]],
            list(REQUIRED_LANDMARK_IDS),
            "Original 10 REQUIRED_LANDMARK_IDS must be preserved at indices 0..9",
        )
        by_id = {lm["id"]: lm for lm in lms}
        for lid in REQUIRED_LANDMARK_IDS:
            self.assertIn(lid, by_id, f"Missing required landmark ID: {lid}")
            lm = by_id[lid]
            u, v = get_landmark_uv(lm)
            self.assertTrue(0.05 <= u <= 0.95 and 0.05 <= v <= 0.95, f"Landmark {lid} UV out of range: {(u, v)}")
            if "px" in lm:
                px, py = float(lm["px"][0]), float(lm["px"][1])
                self.assertAlmostEqual(px, u * w, delta=2.5, msg=f"Landmark {lid} px[0] inconsistent with u")
                self.assertAlmostEqual(py, v * h, delta=2.5, msg=f"Landmark {lid} px[1] inconsistent with v")

    @test_meta("T1.FA2.02", "bendlikon_pier landmark aligned to real ZSG Badweg 1.1")
    def test_02_bendlikon_pier_alignment(self) -> None:
        data = load_interactive_json()
        pier = next((lm for lm in data.get("landmarks", []) if lm.get("id") == "bendlikon_pier"), None)
        self.assertIsNotNone(pier, "bendlikon_pier landmark missing")
        de = abs(float(pier["e"]) - BADWEG_LV95[0])
        dn = abs(float(pier["n"]) - BADWEG_LV95[1])
        self.assertLessEqual(
            de,
            15.0,
            f"bendlikon_pier E={pier['e']} off by {de:.1f}m from Badweg 1.1 ({BADWEG_LV95[0]})",
        )
        self.assertLessEqual(
            dn,
            15.0,
            f"bendlikon_pier N={pier['n']} off by {dn:.1f}m from Badweg 1.1 ({BADWEG_LV95[1]})",
        )
        u, v = get_landmark_uv(pier)
        self.assertLessEqual(abs(u - BADWEG_UV[0]), 0.015, f"bendlikon_pier u={u:.5f} off from Badweg 1.1")
        self.assertLessEqual(abs(v - BADWEG_UV[1]), 0.015, f"bendlikon_pier v={v:.5f} off from Badweg 1.1")

    @test_meta("T1.FA2.03", ">=1850 buildings with their address of the register (tanks, walls and sheds have none) + Lindt #1443 & Badweg #4")
    def test_03_buildings_catalog(self) -> None:
        data = load_interactive_json()
        bldgs = data.get("buildings", [])
        self.assertGreaterEqual(len(bldgs), 1850, f"Expected >=1850 buildings, got {len(bldgs)}")

        empty_addr = [b.get("id") for b in bldgs if not str(b.get("addr", "")).strip()]
        self.assertLessEqual(len(empty_addr), 25, f"{len(empty_addr)} buildings have empty addr")
        doors = {d[1] for d in json.loads((REPO_ROOT / "docs" / "data" / "kilchberg_town.json").read_text(encoding="utf-8"))["doors"]}
        numbered = [b for b in bldgs if re.search(r" \d", b.get("addr") or "")]
        known = [b for b in numbered if b["addr"] in doors]
        self.assertGreater(len(known) / len(numbered), 0.97, "addresses that are not in the building register")

        by_id = {b["id"]: b for b in bldgs}
        self.assertIn(LINDT_HOC_ID, by_id, f"Lindt HoC building id={LINDT_HOC_ID} missing")
        lindt = by_id[LINDT_HOC_ID]
        self.assertIn("Schokoladenplatz 1", lindt["addr"], f"Unexpected Lindt addr: {lindt['addr']}")

        self.assertIn(BADWEG_PIER_ID, by_id, f"Bendlikon Pier building id={BADWEG_PIER_ID} missing")
        badweg = by_id[BADWEG_PIER_ID]
        self.assertIn("Badweg 1.1", badweg["addr"], f"Unexpected Badweg pier addr: {badweg['addr']}")

    @test_meta("T1.FA2.04", "SBB trains sbb_s8_south (sbb_dpz) & sbb_ic_north + Bahnhof stop")
    def test_04_sbb_trains(self) -> None:
        anim = load_animations_json()
        trains = {t["id"]: t for t in anim.get("trains", [])}
        self.assertIn("sbb_s8_south", trains, "Missing sbb_s8_south train")
        self.assertIn("sbb_ic_north", trains, "Missing sbb_ic_north train")
        self.assertEqual(trains["sbb_s8_south"].get("kind"), "sbb_dpz")
        self.assertEqual(trains["sbb_ic_north"].get("kind"), "sbb_ic")

        for tid in ("sbb_s8_south", "sbb_ic_north"):
            tr = trains[tid]
            pts = tr.get("pts", [])
            self.assertGreaterEqual(len(pts), 200, f"{tid} has too few points ({len(pts)})")
            self.assertEqual(len(pts[0]), 4, f"{tid} pts must be 4-tuples [u, v, occ, d16]")
            occ_cnt = sum(1 for p in pts if p[2])
            self.assertGreater(occ_cnt, 0, f"{tid} has 0 occluded points")
            sf = float(tr.get("stop_frac", -1))
            self.assertTrue(0.2 < sf < 0.8, f"{tid} stop_frac {sf} out of (0.2, 0.8)")
            idx = min(len(pts) - 1, max(0, int(round(sf * (len(pts) - 1)))))
            dist_px = uv_pixel_distance((pts[idx][0], pts[idx][1]), BAHNHOF_PLATFORM_UV)
            self.assertLessEqual(
                dist_px,
                120.0,
                f"{tid} stop point is {dist_px:.1f} px from Bahnhof Kilchberg platform (max 120 px)",
            )

    @test_meta("T1.FA2.05", "All 8 edge-to-edge roads valid lengths & bus routes have stops")
    def test_05_roads_and_bus_stops(self) -> None:
        anim = load_animations_json()
        roads = {r["id"]: r for r in anim.get("roads", [])}
        min_lengths = {
            "seestrasse_sb": 2200.0,
            "seestrasse_nb": 2200.0,
            "dorfstrasse_viaduct_up": 2400.0,
            "dorfstrasse_viaduct_dn": 2400.0,
            "alte_landstrasse_eb": 2200.0,
            "alte_landstrasse_wb": 2200.0,
            "a3_motorway_0": 850.0,
            "a3_motorway_1": 850.0,
        }
        bus_routes_checked = 0
        for rid in REQUIRED_ROAD_IDS:
            self.assertIn(rid, roads, f"Missing required road route: {rid}")
            rd = roads[rid]
            pts = rd.get("pts", [])
            self.assertGreaterEqual(len(pts), 200, f"{rid} has only {len(pts)} pts (< 200)")
            length_m = float(rd.get("length_m", 0))
            self.assertGreaterEqual(
                length_m,
                min_lengths[rid],
                f"{rid} length {length_m:.1f}m < {min_lengths[rid]}m",
            )
            has_bus = bool(rd.get("has_bus")) or int(rd.get("bus_count", 0)) > 0
            if has_bus:
                bus_routes_checked += 1
                stops = rd.get("stops")
                self.assertIsInstance(stops, list, f"Bus route {rid} missing 'stops' array (F17)")
                self.assertGreater(len(stops), 0, f"Bus route {rid} has empty 'stops' array (F17)")
                for sf in stops:
                    self.assertTrue(0.05 < float(sf) < 0.95, f"Bus route {rid} stop {sf} outside (0.05, 0.95)")
        self.assertGreater(bus_routes_checked, 0, "No bus routes found in kilchberg_animations.json")

    @test_meta("T1.FA2.06", "ZSG steamer docks near Badweg 1.1, edge-to-edge path & fleet")
    def test_06_zsg_steamer_and_lake_fleet(self) -> None:
        anim = load_animations_json()
        ships = {s["id"]: s for s in anim.get("ships", [])}
        self.assertIn("zsg_ms_helvetia", ships, "Missing zsg_ms_helvetia")
        steamer = ships["zsg_ms_helvetia"]
        self.assertEqual(steamer.get("kind"), "zsg_steamer")
        self.assertFalse(bool(steamer.get("closed", False)), "zsg_ms_helvetia must be an open edge-to-edge path")
        self.assertGreaterEqual(float(steamer.get("dwell_sec", 0)), 3.0, "Steamer dwell_sec < 3.0s")

        pts = steamer.get("pts", [])
        self.assertGreaterEqual(len(pts), 200)
        sf = float(steamer.get("stop_frac", -1))
        self.assertTrue(0.1 < sf < 0.9, f"Steamer stop_frac {sf} out of range")
        idx = min(len(pts) - 1, max(0, int(round(sf * (len(pts) - 1)))))
        dock_dist_px = uv_pixel_distance((pts[idx][0], pts[idx][1]), BADWEG_UV)
        self.assertLessEqual(
            dock_dist_px,
            250.0,
            f"zsg_ms_helvetia docks {dock_dist_px:.1f} px from Badweg 1.1 (max 250 px; F17)",
        )

        start_edge_m = distance_to_exterior_sky_m(pts[0][0], pts[0][1])
        end_edge_m = distance_to_exterior_sky_m(pts[-1][0], pts[-1][1])
        self.assertLess(
            start_edge_m,
            100.0,
            f"zsg_ms_helvetia start is {start_edge_m:.1f}m inland from lake cut-edge (max 100m; F17)",
        )
        self.assertLess(
            end_edge_m,
            100.0,
            f"zsg_ms_helvetia end is {end_edge_m:.1f}m inland from lake cut-edge (max 100m; F17)",
        )

        for sid in ("sailboat_1", "sailboat_2", "sailboat_3", "boesch_runabout"):
            self.assertIn(sid, ships, f"Missing lake vessel {sid}")
            self.assertTrue(bool(ships[sid].get("closed")), f"{sid} must be a closed loop")

    @test_meta("T1.FA2.07", "Ambient steam, 4 flags (Bendlikon aligned), gulls, shore, chimneys")
    def test_07_ambient_elements(self) -> None:
        anim = load_animations_json()
        amb = anim.get("ambient", {})

        steam = amb.get("chimney_steam", {})
        self.assertIn("uv", steam, "ambient.chimney_steam missing uv")
        self.assertEqual(len(steam["uv"]), 2)

        flags = amb.get("swiss_flags", [])
        self.assertEqual(len(flags), 4, f"Expected 4 swiss_flags, got {len(flags)}")
        bend_flag = next((f for f in flags if "bendlikon" in str(f.get("name", "")).lower()), None)
        self.assertIsNotNone(bend_flag, "Bendlikon Pier swiss_flag missing")
        flag_dist = uv_pixel_distance((bend_flag["uv"][0], bend_flag["uv"][1]), BADWEG_UV)
        self.assertLessEqual(
            flag_dist,
            150.0,
            f"Bendlikon Pier flag is {flag_dist:.1f} px from Badweg 1.1 (max 150 px; F17)",
        )

        gulls = amb.get("gulls", [])
        self.assertGreaterEqual(len(gulls), 3, f"Expected >=3 gulls, got {len(gulls)}")
        for g in gulls:
            self.assertIn("uv", g, "Gull entry missing uv")
            self.assertGreater(float(g.get("rx", 0)), 0)
            self.assertGreater(float(g.get("ry", 0)), 0)

        shore = amb.get("shoreline", [])
        self.assertGreaterEqual(len(shore), 80, f"Expected >=80 shoreline pts, got {len(shore)}")

        vchim = amb.get("village_chimneys")
        self.assertIsInstance(vchim, list, "ambient.village_chimneys missing (F15/F20)")
        self.assertGreaterEqual(len(vchim), 6, f"Expected >=6 village_chimneys, got {len(vchim)}")

        fountains = amb.get("fountains")
        self.assertIsInstance(fountains, list, "ambient.fountains missing (F15/F20)")
        self.assertGreaterEqual(len(fountains), 2, f"Expected >=2 fountains, got {len(fountains)}")

    @test_meta("T1.FA2.08", "Guardrail #1: Zero paraglider/balloon/glider terms across docs/")
    def test_08_zero_prohibited_terms(self) -> None:
        pattern = re.compile(r"paraglider|hot-air|balloon|glider", re.IGNORECASE)
        hits = []
        for ext in ("*.html", "*.js", "*.css", "*.json"):
            for fp in DOCS_DIR.rglob(ext):
                txt = fp.read_text(encoding="utf-8", errors="ignore")
                m = pattern.search(txt)
                if m:
                    hits.append(f"{fp.relative_to(DOCS_DIR)}: '{m.group(0)}'")
        self.assertEqual(hits, [], f"Prohibited aerial terms found in docs/: {hits}")

    @test_meta("T1.FA2.09", "kilchberg_animations.json network schema & compact size <650KB")
    def test_09_multimodal_network_schema(self) -> None:
        anim_path = DATA_DIR / "kilchberg_animations.json"
        self.assertTrue(anim_path.is_file(), f"Missing {anim_path}")
        size_bytes = anim_path.stat().st_size
        self.assertLess(
            size_bytes,
            650 * 1024,
            f"kilchberg_animations.json size {size_bytes} bytes >= 650 KB limit (Contract #2)",
        )

        anim = load_animations_json()
        net = anim.get("network")
        self.assertIsInstance(
            net,
            dict,
            "kilchberg_animations.json missing 'network' object (v8.0 Contract #2)",
        )

        # 1. crosswalks
        crosswalks = net.get("crosswalks")
        self.assertIsInstance(crosswalks, list, "network.crosswalks must be a list")
        self.assertGreaterEqual(len(crosswalks), 6, f"Expected >=6 crosswalks, got {len(crosswalks)}")
        for cw in crosswalks:
            for k in ("id", "name", "road_id", "frac", "u", "v", "d16", "nx", "ny"):
                self.assertIn(k, cw, f"crosswalk {cw.get('id')} missing key '{k}'")
            self.assertIn(cw["road_id"], REQUIRED_ROAD_IDS, f"crosswalk {cw['id']} unknown road_id '{cw['road_id']}'")
            frac = float(cw["frac"])
            self.assertTrue(0.0 < frac < 1.0, f"crosswalk {cw['id']} frac={frac} not in (0, 1)")

        # 2. junctions
        junctions = net.get("junctions")
        self.assertIsInstance(junctions, list, "network.junctions must be a list")
        self.assertGreaterEqual(len(junctions), 4, f"Expected >=4 junctions, got {len(junctions)}")
        for jc in junctions:
            for k in ("id", "name", "u", "v", "d16", "links"):
                self.assertIn(k, jc, f"junction {jc.get('id')} missing key '{k}'")
            links = jc["links"]
            self.assertIsInstance(links, list, f"junction {jc['id']} links must be a list")
            self.assertGreaterEqual(len(links), 1, f"junction {jc['id']} has empty links")
            for lnk in links:
                self.assertIn("road_id", lnk, f"junction {jc['id']} link missing road_id")
                self.assertIn("frac", lnk, f"junction {jc['id']} link missing frac")

        # 3. feeders
        feeders = net.get("feeders")
        self.assertIsInstance(feeders, list, "network.feeders must be a list")
        self.assertGreaterEqual(len(feeders), 4, f"Expected >=4 feeders, got {len(feeders)}")
        for fd in feeders:
            for k in ("id", "name", "kind", "length_m", "pts", "connects_road", "connects_frac"):
                self.assertIn(k, fd, f"feeder {fd.get('id')} missing key '{k}'")
            self.assertGreater(float(fd["length_m"]), 0.0, f"feeder {fd['id']} length_m <= 0")
            self.assertIn(fd["connects_road"], REQUIRED_ROAD_IDS, f"feeder {fd['id']} unknown connects_road '{fd['connects_road']}'")
            pts = fd["pts"]
            self.assertIsInstance(pts, list, f"feeder {fd['id']} pts must be a list")
            self.assertGreaterEqual(len(pts), 5, f"feeder {fd['id']} has <5 pts")
            self.assertGreaterEqual(len(pts[0]), 4, f"feeder {fd['id']} pt missing [u,v,occ,d16]")

        # 4. footpaths
        footpaths = net.get("footpaths")
        self.assertIsInstance(footpaths, list, "network.footpaths must be a list")
        self.assertGreaterEqual(len(footpaths), 4, f"Expected >=4 footpaths, got {len(footpaths)}")
        for fp in footpaths:
            for k in ("id", "name", "kind", "length_m", "pts", "from_poi", "to_poi"):
                self.assertIn(k, fp, f"footpath {fp.get('id')} missing key '{k}'")
            self.assertGreater(float(fp["length_m"]), 0.0, f"footpath {fp['id']} length_m <= 0")
            pts = fp["pts"]
            self.assertIsInstance(pts, list, f"footpath {fp['id']} pts must be a list")
            self.assertGreaterEqual(len(pts), 5, f"footpath {fp['id']} has <5 pts")
            self.assertGreaterEqual(len(pts[0]), 4, f"footpath {fp['id']} pt missing [u,v,occ,d16]")

        # 5. pois
        pois = net.get("pois")
        self.assertIsInstance(pois, list, "network.pois must be a list")
        self.assertGreaterEqual(len(pois), 8, f"Expected >=8 POIs, got {len(pois)}")
        for poi in pois:
            for k in ("id", "name", "kind", "u", "v", "d16"):
                self.assertIn(k, poi, f"poi {poi.get('id')} missing key '{k}'")

        # 6. extra_sports
        extra_sports = net.get("extra_sports")
        self.assertIsInstance(extra_sports, list, "network.extra_sports must be a list")
        self.assertGreaterEqual(len(extra_sports), 1, f"Expected >=1 extra_sports, got {len(extra_sports)}")
        for sp in extra_sports:
            for k in ("id", "kind", "u", "v", "d16", "w_m", "h_m", "angle"):
                self.assertIn(k, sp, f"extra_sports {sp.get('id')} missing key '{k}'")
            self.assertGreater(float(sp["w_m"]), 0.0, f"extra_sports {sp['id']} w_m <= 0")
            self.assertGreater(float(sp["h_m"]), 0.0, f"extra_sports {sp['id']} h_m <= 0")

    @test_meta("T1.FA2.10", "v9.0 >=16 landmarks, 0..9 preserved, 6 new IDs & cf_meyer_haus <=35m LV95")
    def test_10_v9_16_landmarks_and_cf_meyer_haus(self) -> None:
        data = load_interactive_json()
        w = int(data.get("canvas_width", CANVAS_W))
        h = int(data.get("canvas_height", CANVAS_H))
        lms = data.get("landmarks", [])
        self.assertGreaterEqual(len(lms), 16, f"Expected >=16 landmarks, got {len(lms)}")
        self.assertEqual(
            [lm.get("id") for lm in lms[:10]],
            list(REQUIRED_LANDMARK_IDS),
            "Original 10 REQUIRED_LANDMARK_IDS must be preserved at indices 0..9",
        )
        by_id = {lm["id"]: lm for lm in lms if "id" in lm}
        for lid in NEW_LANDMARK_IDS_V9:
            self.assertIn(lid, by_id, f"Missing v9.0 landmark ID: {lid}")
            lm = by_id[lid]
            u, v = get_landmark_uv(lm)
            self.assertTrue(
                0.05 <= u <= 0.95 and 0.05 <= v <= 0.95,
                f"v9.0 landmark {lid} UV out of [0.05, 0.95]: {(u, v)}",
            )
            if "px" in lm:
                px, py = float(lm["px"][0]), float(lm["px"][1])
                self.assertAlmostEqual(px, u * w, delta=2.5, msg=f"Landmark {lid} px[0] inconsistent with u")
                self.assertAlmostEqual(py, v * h, delta=2.5, msg=f"Landmark {lid} px[1] inconsistent with v")

        cf = by_id.get("cf_meyer_haus")
        self.assertIsNotNone(cf, "cf_meyer_haus landmark missing")
        self.assertIn("e", cf, "cf_meyer_haus missing LV95 easting 'e'")
        self.assertIn("n", cf, "cf_meyer_haus missing LV95 northing 'n'")
        dist_m = math.hypot(float(cf["e"]) - CF_MEYER_HAUS_LV95[0], float(cf["n"]) - CF_MEYER_HAUS_LV95[1])
        self.assertLessEqual(
            dist_m,
            35.0,
            f"cf_meyer_haus LV95 ({cf['e']}, {cf['n']}) is {dist_m:.1f} m from Alte Landstrasse 170 {CF_MEYER_HAUS_LV95} (>35m)",
        )

    @test_meta("T1.FA2.11", "v9.0 ambient.vignettes covers all 9 new/un-vignetted landmarks in [0,1] UV & <650KB")
    def test_11_v9_vignette_anchors_and_size(self) -> None:
        anim_path = DATA_DIR / "kilchberg_animations.json"
        self.assertTrue(anim_path.is_file(), "Missing docs/data/kilchberg_animations.json")
        sz = anim_path.stat().st_size
        self.assertLess(sz, 650 * 1024, f"kilchberg_animations.json size {sz} >= 650 KB")

        vigs = load_animations_json().get("ambient", {}).get("vignettes")
        self.assertIsInstance(vigs, dict, "ambient.vignettes must be a dict")
        for key in REQUIRED_VIGNETTE_KEYS_V9:
            self.assertIn(key, vigs, f"Missing ambient.vignettes['{key}']")
            anchors = extract_vignette_uv_anchors(vigs[key], prefix=key)
            self.assertGreater(len(anchors), 0, f"ambient.vignettes['{key}'] has no valid UV anchors")
            for label, u, v in anchors:
                self.assertTrue(
                    0.0 <= u <= 1.0 and 0.0 <= v <= 1.0,
                    f"Vignette anchor {label} UV ({u}, {v}) out of [0, 1]",
                )


class TestTier1FA4AudioStatic(unittest.TestCase):
    """FA4 (Static): Audio MP3 Files Existence & ffprobe Stream Integrity."""

    @test_meta("T1.FA4.01", "Every recording of the sound index exists, is small, and is credited")
    def test_01_audio_files_exist(self) -> None:
        self.assertGreaterEqual(len(AUDIO_FILES), 60, "sound index lists too few recordings")
        self.assertEqual(sorted(p.name for p in AUDIO_DIR.glob("*.mp3")), sorted(AUDIO_FILES), "files and index differ")
        credits = (AUDIO_DIR / "CREDITS.md").read_text(encoding="utf-8")
        for fname in AUDIO_FILES:
            sz = (AUDIO_DIR / fname).stat().st_size
            self.assertGreater(sz, 1_500, f"Audio file {fname} unexpectedly small ({sz} bytes)")
            self.assertLess(sz, 200_000, f"Audio file {fname} is too heavy ({sz} bytes)")
            self.assertIn(f"| {fname[:-4]} |", credits, f"{fname} has no credit")
        total = sum((AUDIO_DIR / f).stat().st_size for f in AUDIO_FILES)
        self.assertLess(total, 3_400_000, f"All recordings together weigh {total} bytes")

    @test_meta("T1.FA4.02", "ffprobe validates every MP3 (codec, rate, mono) and all marks lie inside the files")
    def test_02_ffprobe_all_audio(self) -> None:
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            probed = list(zip(AUDIO_FILES, pool.map(ffprobe_audio, AUDIO_FILES)))

        for fname, info in probed:
            streams = info.get("streams", [])
            self.assertGreater(len(streams), 0, f"No streams found in {fname}")
            st = streams[0]
            fmt = info.get("format", {})
            self.assertEqual(st.get("codec_name"), "mp3", f"{fname} codec {st.get('codec_name')} != mp3")
            self.assertGreaterEqual(int(st.get("sample_rate", 0)), 22050, f"{fname} sample_rate too low")
            self.assertEqual(int(st.get("channels", 0)), 1, f"{fname} must be mono: its place comes from the scene")
            dur = float(fmt.get("duration") or st.get("duration") or 0.0)
            marks = AUDIO_INDEX[fname[:-4]]["at"]
            self.assertGreater(len(marks), 0, f"{fname} has no marks")
            for start, length in marks:
                self.assertGreater(length, 0.1, f"{fname} mark too short")
                self.assertLessEqual(start + length, dur + 0.1, f"{fname} mark ends after the file ({dur:.2f}s)")


if __name__ == "__main__":
    result_json, verbose = parse_cli_args_for_module(sys.argv[1:])
    sys.exit(
        run_unittest_module(
            sys.modules[__name__],
            tier=1,
            suite_name="tier1_assets_data",
            result_json_path=result_json,
            verbose=verbose,
        )
    )
