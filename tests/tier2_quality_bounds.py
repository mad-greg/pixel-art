"""Tier 2 (Python): Pixel-Quality, Palette, Floating-Artifact, Water, Lighting & Geometric Bounds."""

from __future__ import annotations

import json
import math
import sys
import unittest
from pathlib import Path

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline.verify_quality import border_steps
from tests.lib.assets_helper import (
    ASSETS_DIR,
    CANVAS_H,
    CANVAS_W,
    DATA_DIR,
    DOCS_DIR,
    LINDT_HOC_ID,
    MAX_DOCS_BYTES,
    OVERVIEW_H,
    OVERVIEW_W,
    PRESETS,
    REQUIRED_ROAD_IDS,
    TILES_DIR,
    compute_sky_reference,
    crop_landmark_meter_box,
    crop_master_rgb,
    distance_to_exterior_sky_m,
    entropy_32b,
    extract_vignette_uv_anchors,
    filter_dilated_components,
    find_interior_components,
    get_canvas_dims,
    get_day_island_and_exterior_masks,
    get_lake_zurich_mask_2x,
    get_landmark_uv,
    get_overview_dims,
    load_animations_json,
    load_depth_rgb,
    load_interactive_json,
    load_manifest,
    load_overview_rgb,
    load_tile_rgb,
    max_channel_abs_diff_u8,
    pixel_turn_angles_deg,
    pool2x_max,
    rec709_luma,
    signed_hsv_hue_deg,
)
from tests.lib.report import parse_cli_args_for_module, run_unittest_module, test_meta


def without_cut_wall(comps: list[dict], island_2x: np.ndarray) -> list[dict]:
    """The pieces of an overview less those inside the cut wall of the model: the model lies both above and below them.

    In the section through the lake the deep water fades to nearly the dark blue of the backdrop."""

    def inside(c: dict) -> bool:
        x0, y0, x1, y1 = c["bbox"]
        column = island_2x[:, (x0 + x1) // 2]
        return bool(column[:y0].any() and column[y1:].any())

    return [c for i, c in enumerate(comps) if i == 0 or not inside(c)]


class TestTier2FA1PixelQuality(unittest.TestCase):
    """FA1 Boundary & Corner Cases: Luminance, CLUTs, Seams, Artifacts, Water, Lighting, Roofs."""

    @test_meta("T2.FA1.01", "Strict diurnal luminance ordering night < sunset < day (gap > 6, on land > 12)")
    def test_01_diurnal_luminance_ordering(self) -> None:
        masks = get_day_island_and_exterior_masks()
        island = masks["island_full"]

        full_means = {}
        island_means = {}
        weights = np.array([0.2126, 0.7152, 0.0722], dtype=np.float64)
        for preset in PRESETS:
            arr = load_overview_rgb(preset)
            # Exact linearity of expectation avoids allocating 200MB float32 luma buffer
            full_means[preset] = float(np.dot(arr.mean(axis=(0, 1)), weights))
            island_means[preset] = float(np.dot(arr[island].mean(axis=0), weights))

        self.assertGreater(
            full_means["day"],
            full_means["sunset"] + 6.0,                               # the evening sky lies light on the lake
            f"Full overview luma day ({full_means['day']:.2f}) not > sunset ({full_means['sunset']:.2f}) + 6",
        )
        self.assertGreater(
            full_means["sunset"],
            full_means["night"] + 8.0,
            f"Full overview luma sunset ({full_means['sunset']:.2f}) not > night ({full_means['night']:.2f}) + 8",
        )
        self.assertGreater(
            island_means["day"],
            island_means["sunset"] + 12.0,
            f"Island luma day ({island_means['day']:.2f}) not > sunset ({island_means['sunset']:.2f}) + 12",
        )
        self.assertGreater(
            island_means["sunset"],
            island_means["night"] + 8.0,
            f"Island luma sunset ({island_means['sunset']:.2f}) not > night ({island_means['night']:.2f}) + 8",
        )
        self.assertTrue(
            75.0 <= island_means["day"] <= 145.0,
            f"Day island luma {island_means['day']:.2f} outside [75, 145]",
        )
        self.assertTrue(
            20.0 <= island_means["night"] <= 65.0,
            f"Night island luma {island_means['night']:.2f} outside [20, 65]",
        )

    @test_meta("T2.FA1.02", "Season pictures differ where they should and nowhere else (snow white on lawn, bare crowns, same walls)")
    def test_02_season_pictures(self) -> None:
        m = load_manifest("day")
        cols, rows = int(m["cols"]), int(m["rows"])
        for preset in PRESETS:
            lawn, crown, wall, walls_seen = [], [], [], 0
            for c, r in ((cols // 2, rows // 2), (cols // 3, rows // 3), (cols * 2 // 3, rows // 3)):
                leaf, bare, snow = (rec709_luma(load_tile_rgb(f"{preset}{s}", c, r)) for s in ("", "_bare", "_snow"))
                a, b = load_tile_rgb("class", c, r)[..., 0], load_tile_rgb("class_bare", c, r)[..., 0]
                both = (a == 1) & (b == 1)
                lawn.append(np.stack([bare[both], snow[both]], 1))
                gone = (a >= 20) & (a < 28) & (a != 21) & (b < 20)
                crown.append(np.abs(leaf[gone] - bare[gone]))
                same = (a == 42) & (b == 42)
                wall.append(np.abs(leaf[same] - bare[same])); walls_seen += int(same.sum())
            lawn, crown, wall = np.concatenate(lawn), np.concatenate(crown), np.concatenate(wall)
            self.assertGreater(min(len(lawn), len(crown), walls_seen), 10_000, f"{preset}: too few pixels to compare")
            gain = float(np.median(lawn[:, 1] - lawn[:, 0]))
            self.assertGreater(gain, 20.0 if preset == "night" else 60.0, f"{preset}: snow does not whiten lawns ({gain:.0f})")
            self.assertGreater(float(crown.mean()), 5.0, f"{preset}: leafless crowns look like leafy ones")
            self.assertLess(float(np.median(wall)), 6.0, f"{preset}: walls change with the leaves")

    @test_meta("T2.FA1.03", "No visible seam at any tile border of the winter pictures (step < 1.2 levels)")
    def test_03_tile_seam_continuity(self) -> None:
        for name in ("day_bare", "sunset_snow", "night_snow"):
            for kind, at, step, beside in border_steps(TILES_DIR / name, load_manifest(name)):
                self.assertLess(step - beside, 1.2, f"Seam in {name} at {kind} {at}: step {step:.2f}, beside it {beside:.2f}")

    @test_meta("T2.FA1.04", "Zero floating sky parked cars in day/sunset/night overviews & depth")
    def test_04_zero_floating_sky_cars(self) -> None:
        masks = get_day_island_and_exterior_masks()

        # Reuse cached day component scan from get_day_island_and_exterior_masks()
        day_comps = without_cut_wall(masks["day_components"], masks["island_2x"])
        self.assertEqual(
            len(day_comps),
            1,
            f"diorama_day.webp has {len(day_comps) - 1} floating sky clusters outside main island (F4)",
        )

        sunset = load_overview_rgb("sunset")
        sunset_comps = find_interior_components(
            sunset,
            tol=18,
            margin_top=90,
            margin_bot=60,
            margin_lr=24,
            min_raw_2x=5,
            min_dilated_2x=45,
        )
        sunset_comps = without_cut_wall(sunset_comps, masks["island_2x"])
        self.assertEqual(
            len(sunset_comps),
            1,
            f"diorama_sunset.webp has {len(sunset_comps) - 1} floating sky clusters outside main island (F4)",
        )

        ext_sky = masks["ext_sky_eroded_full"]

        depth = load_depth_rgb()
        floating_depth_px = int(np.sum((depth[..., 2] == 255) & ext_sky))
        self.assertEqual(
            floating_depth_px,
            0,
            f"kilchberg_depth.png has {floating_depth_px} floating occluder pixels in exterior sky (F4)",
        )

        night = load_overview_rgb("night")
        n_ref = compute_sky_reference(night)
        n_diff = max_channel_abs_diff_u8(night, n_ref)
        n_floating = (n_diff > 28) & ext_sky
        n_big = filter_dilated_components(
            pool2x_max(n_floating),
            dilate_size=5,
            min_raw_2x=5,
            min_dilated_2x=45,
        )
        self.assertEqual(
            len(n_big),
            0,
            f"diorama_night.webp has {len(n_big)} floating bright clusters in exterior sky (F4)",
        )

    @test_meta("T2.FA1.05", "Zero floating exterior-sky artifact clusters on 0.11 m/px master exterior-sky tiles")
    def test_05_zero_floating_plate_props(self) -> None:
        masks = get_day_island_and_exterior_masks()
        ext_sky = masks["ext_sky_eroded_full"]
        oh, ow = ext_sky.shape
        m_day = load_manifest("day")
        W, H = int(m_day["width"]), int(m_day["height"])
        ts = int(m_day.get("tileSize", 1024))
        cols, rows = int(m_day["cols"]), int(m_day["rows"])

        # Identify master L2 tiles whose entire footprint lies strictly inside eroded exterior sky
        sky_tiles: list[tuple[int, int]] = []
        for r in range(rows):
            ty0, ty1 = r * ts, min(H, (r + 1) * ts)
            oy0 = max(0, int(math.floor(ty0 * oh / H)))
            oy1 = min(oh, int(math.ceil(ty1 * oh / H)))
            for c in range(cols):
                tx0, tx1 = c * ts, min(W, (c + 1) * ts)
                ox0 = max(0, int(math.floor(tx0 * ow / W)))
                ox1 = min(ow, int(math.ceil(tx1 * ow / W)))
                if oy1 > oy0 and ox1 > ox0 and bool(np.all(ext_sky[oy0:oy1, ox0:ox1])):
                    sky_tiles.append((c, r))

        self.assertGreaterEqual(
            len(sky_tiles),
            4,
            f"Expected >=4 exterior-sky master tiles to audit, found {len(sky_tiles)}",
        )
        # Audit a deterministic spread of up to 12 exterior-sky tiles across day & sunset
        step = max(1, len(sky_tiles) // 12)
        audit_tiles = sky_tiles[::step][:12]

        bad: list[str] = []
        for preset in ("day", "sunset"):
            tol = 18 if preset == "day" else 28
            for c, r in audit_tiles:
                tile = load_tile_rgb(preset, c, r)
                row_ref = np.rint(np.median(tile, axis=1)).astype(np.uint8)
                diff = max_channel_abs_diff_u8(tile, row_ref)
                comps = filter_dilated_components(
                    pool2x_max(diff > tol),
                    dilate_size=5,
                    min_raw_2x=4,
                    min_dilated_2x=45,
                )
                if comps:
                    bad.append(f"{preset}/{c}_{r}.webp ({len(comps)} floating sky clusters)")
        self.assertEqual(
            bad,
            [],
            f"Floating exterior-sky artifact clusters found on master tiles (F4): {', '.join(bad)}",
        )

    @test_meta("T2.FA1.06", "Spotless Lake Zurich open water & near-shore (zero reed blotches)")
    def test_06_spotless_lake_water(self) -> None:
        day = load_overview_rgb("day")
        anim = load_animations_json()

        def is_tan(rgb: np.ndarray) -> np.ndarray:
            r = rgb[..., 0].astype(np.int16)
            g = rgb[..., 1].astype(np.int16)
            b = rgb[..., 2].astype(np.int16)
            return (r - b > 15) & (r >= g - 5) & (g - b > 8) & (r > 75) & (r < 210)

        def is_blue_water(rgb: np.ndarray) -> np.ndarray:
            r = rgb[..., 0].astype(np.int16)
            g = rgb[..., 1].astype(np.int16)
            b = rgb[..., 2].astype(np.int16)
            return (b > r + 15) & (g > r + 10)

        # Open water patches along ship paths
        oh, ow = day.shape[:2]
        water_pixels = []
        for ship in anim.get("ships", []):
            pts = ship.get("pts", [])
            step = max(1, len(pts) // 80)
            for p in pts[::step]:
                cx = int(round(p[0] * (ow - 1)))
                cy = int(round(p[1] * (oh - 1)))
                if 3 <= cx < ow - 3 and 3 <= cy < oh - 3:
                    water_pixels.append(day[cy - 2 : cy + 3, cx - 2 : cx + 3, :].reshape(-1, 3))
        open_rgb = np.concatenate(water_pixels, axis=0)
        open_tan = float(np.mean(is_tan(open_rgb)))
        open_blue = float(np.mean(is_blue_water(open_rgb)))
        self.assertLess(open_tan, 0.01, f"Open water tan_frac {open_tan:.4f} >= 0.01")
        self.assertGreater(open_blue, 0.85, f"Open water blue_water_frac {open_blue:.4f} <= 0.85")

        # Near-shore water (+6..+18 overview px lakeside of shoreline toward lake center)
        shore = anim.get("ambient", {}).get("shoreline", [])
        self.assertGreaterEqual(len(shore), 40)
        lake_center_x = 0.65 * ow
        lake_center_y = 0.72 * oh
        near_pixels = []
        for i in range(len(shore)):
            sx = shore[i][0] * (ow - 1)
            sy = shore[i][1] * (oh - 1)
            if 0 < i < len(shore) - 1:
                tx = (shore[i + 1][0] - shore[i - 1][0]) * ow
                ty = (shore[i + 1][1] - shore[i - 1][1]) * oh
            elif i == 0:
                tx = (shore[1][0] - shore[0][0]) * ow
                ty = (shore[1][1] - shore[0][1]) * oh
            else:
                tx = (shore[-1][0] - shore[-2][0]) * ow
                ty = (shore[-1][1] - shore[-2][1]) * oh
            nlen = math.hypot(tx, ty)
            if nlen < 1e-6:
                continue
            # Perpendicular normal oriented toward Lake Zurich center
            nx, ny = -ty / nlen, tx / nlen
            if nx * (lake_center_x - sx) + ny * (lake_center_y - sy) < 0:
                nx, ny = -nx, -ny
            for dist in (8, 12, 16):
                px = int(round(sx + nx * dist))
                py = int(round(sy + ny * dist))
                if 2 <= px < ow - 2 and 2 <= py < oh - 2:
                    near_pixels.append(day[py - 1 : py + 2, px - 1 : px + 2, :].reshape(-1, 3))

        near_rgb = np.concatenate(near_pixels, axis=0)
        near_tan = float(np.mean(is_tan(near_rgb)))
        self.assertLess(near_tan, 0.03, f"Near-shore water tan/reed blotch fraction {near_tan:.4f} >= 0.03 (Guardrail #5)")

    @test_meta("T2.FA1.07", "Sunset golden honey-apricot white plaster (no pink cast)")
    def test_07_sunset_golden_plaster(self) -> None:
        day = load_overview_rgb("day")
        sunset = load_overview_rgb("sunset")
        bldgs = load_interactive_json().get("buildings", [])

        oh, ow = day.shape[:2]
        day_samples = []
        sun_samples = []
        for b in bldgs[::2]:
            cx = int(round(float(b["u"]) * (ow - 1)))
            cy = int(round(float(b["v"]) * (oh - 1)))
            if 6 <= cx < ow - 6 and 2 <= cy < oh - 14:
                day_samples.append(day[cy : cy + 12, cx - 5 : cx + 5, :].reshape(-1, 3))
                sun_samples.append(sunset[cy : cy + 12, cx - 5 : cx + 5, :].reshape(-1, 3))

        d_rgb = np.concatenate(day_samples, axis=0)
        s_rgb = np.concatenate(sun_samples, axis=0)
        d_luma = rec709_luma(d_rgb)
        d_sat = d_rgb.max(axis=1).astype(np.int16) - d_rgb.min(axis=1).astype(np.int16)
        plaster_mask = (d_luma > 140.0) & (d_sat < 35)
        self.assertGreater(int(np.sum(plaster_mask)), 1000, "Insufficient white plaster pixels sampled")

        sp_all = s_rgb[plaster_mask]
        s_luma = rec709_luma(sp_all)
        # Filter to sunlit sunset plaster (s_luma > 120) so F6 cool violet cast shadows are never penalized
        sp = sp_all[s_luma > 120.0].astype(np.float64)
        self.assertGreater(len(sp), 500, f"Insufficient sunlit sunset plaster pixels sampled ({len(sp)})")

        mean_r, mean_g, mean_b = float(sp[:, 0].mean()), float(sp[:, 1].mean()), float(sp[:, 2].mean())
        mean_gb = mean_g - mean_b
        # Bubblegum-pink requires R >= B (never matching F6 cool violet shadows where B > R > G)
        pink_frac = float(
            np.mean((sp[:, 0] > sp[:, 1] + 5.0) & (sp[:, 2] >= sp[:, 1] - 5.0) & (sp[:, 0] >= sp[:, 2]))
        )
        hues = signed_hsv_hue_deg(sp[:, 0], sp[:, 1], sp[:, 2])
        med_hue = float(np.median(hues))

        self.assertTrue(
            mean_r > mean_g > mean_b,
            f"Sunset plaster not warm ordered R>G>B: ({mean_r:.1f}, {mean_g:.1f}, {mean_b:.1f})",
        )
        self.assertGreaterEqual(
            mean_gb,
            16.0,
            f"Sunset plaster G-B={mean_gb:.1f} < 16.0 (pinkish cast; F6)",
        )
        self.assertLess(
            pink_frac,
            0.06,
            f"Sunset plaster pink_frac={pink_frac:.3f} >= 0.06 (bubblegum-pink cast; F6)",
        )
        self.assertTrue(
            19.0 <= med_hue <= 45.0,
            f"Sunset plaster median hue={med_hue:.1f} deg outside golden [19, 45] deg (F6)",
        )

    @test_meta("T2.FA1.08", "Night cozy streetlamp & window warm amber pools along streets")
    def test_08_night_warm_streetlamp_pools(self) -> None:
        night = load_overview_rgb("night")
        island = get_day_island_and_exterior_masks()["island_full"]

        r = night[..., 0].astype(np.int16)
        g = night[..., 1].astype(np.int16)
        b = night[..., 2].astype(np.int16)
        warm = (r > 120) & (r > g + 10) & (g > b + 20)

        island_warm_frac = float(np.mean(warm[island]))
        self.assertGreaterEqual(
            island_warm_frac,
            0.0025,
            f"Night island warm amber pixel fraction {island_warm_frac * 100:.3f}% < 0.25% (F7)",
        )

        oh, ow = night.shape[:2]
        roads = {rd["id"]: rd for rd in load_animations_json().get("roads", [])}
        for rid in ("seestrasse_sb", "dorfstrasse_viaduct_up", "alte_landstrasse_eb"):
            rd = roads[rid]
            band_mask = np.zeros((oh, ow), dtype=bool)
            for p in rd["pts"][::2]:
                cx = int(round(p[0] * (ow - 1)))
                cy = int(round(p[1] * (oh - 1)))
                y0, y1 = max(0, cy - 6), min(oh, cy + 7)
                x0, x1 = max(0, cx - 6), min(ow, cx + 7)
                band_mask[y0:y1, x0:x1] = True
            street_warm = float(np.mean(warm[band_mask]))
            self.assertGreaterEqual(street_warm, 0.0025, f"Only {street_warm * 100:.3f}% of the picture along {rid} is lit warmly at night")

        # The ground at the foot of a lamp is lit: warmer and brighter than the night around it. (Some feet are hidden by trees.)
        lights = json.loads((DOCS_DIR / "data" / "kilchberg_lights.json").read_text())
        kx, ky = ow / lights["width"], oh / lights["height"]
        warmer, brighter = [], []
        for lamp in lights["lamps"]:
            x, y = int(lamp[0] * kx), int(lamp[4] * ky)
            foot = night[max(0, y - 4) : y + 5, max(0, x - 6) : x + 7].reshape(-1, 3).mean(0)
            around = night[max(0, y - 22) : y + 23, max(0, x - 40) : x + 41].reshape(-1, 3).mean(0)
            warmer.append((foot[0] - foot[2]) - (around[0] - around[2]))
            brighter.append(foot.mean() - around.mean())
        self.assertGreater(len(warmer), 1000)
        self.assertGreater(float(np.median(warmer)), 15.0, "the light under the street lamps is not warm")
        self.assertGreater(float(np.median(brighter)), 15.0, "the light under the street lamps is too weak")
        self.assertGreater(float(np.mean(np.array(warmer) > 4.0)), 0.7, "too many street lamps give no light")

    @test_meta("T2.FA1.09", "Guardrail #4: Lindt HoC id=1443 DOP10 roof texture variance/entropy on master tiles")
    def test_09_lindt_25cm_roof_texture(self) -> None:
        # Dynamically crop Lindt HoC (id=1443) across enclosing master tiles (no single-tile clamping)
        inter = load_interactive_json()
        lindt = next((b for b in inter.get("buildings", []) if b.get("id") == LINDT_HOC_ID), None)
        self.assertIsNotNone(lindt, f"Lindt HoC building id={LINDT_HOC_ID} missing from kilchberg_interactive.json")
        manifest = load_manifest("day")
        cw = int(manifest["width"])
        ch = int(manifest["height"])
        mpp = float(manifest.get("mpp", 0.11))
        rad = max(16, int(round(32 * (0.25 / mpp))))
        px = float(lindt["u"]) * cw
        py = float(lindt["v"]) * ch

        patch = crop_master_rgb("day", px - rad, py - rad, px + rad, py + rad)
        luma = rec709_luma(patch)
        std_l = float(np.std(luma))
        ent = entropy_32b(luma)
        packed = (
            (patch[..., 0].astype(np.uint32) << 16)
            | (patch[..., 1].astype(np.uint32) << 8)
            | patch[..., 2].astype(np.uint32)
        )
        uniq = int(np.unique(packed).size)
        self.assertGreaterEqual(std_l, 18.0, f"Lindt HoC master roof std_luma={std_l:.2f} < 18.0")
        self.assertGreaterEqual(ent, 1.8, f"Lindt HoC master roof entropy={ent:.2f} < 1.8")
        self.assertGreaterEqual(uniq, 12, f"Lindt HoC master roof uniq_colors={uniq} < 12")

        # Wider +-16 m footprint patch centered on Lindt HoC directly on master tiles
        rad_wide = max(32, int(round(16.0 / mpp)))
        wide_patch = crop_master_rgb("day", px - rad_wide, py - rad_wide, px + rad_wide, py + rad_wide)
        w_luma = rec709_luma(wide_patch)
        self.assertGreaterEqual(
            float(np.std(w_luma)),
            22.0,
            f"Lindt HoC wide master patch std_luma={float(np.std(w_luma)):.2f} < 22.0",
        )
        self.assertGreaterEqual(
            entropy_32b(w_luma),
            2.5,
            f"Lindt HoC wide master patch entropy={entropy_32b(w_luma):.2f} < 2.5",
        )

    @test_meta("T2.FA1.10", "Heritage landmarks visual richness directly on 0.11 m/px day master tiles (std>=20, ent>=2.5)")
    def test_10_new_plates_no_floating_and_richness(self) -> None:
        landmark_ids = (
            "st_elisabeth",
            "cf_meyer_haus",
            "gemeindehaus_alte_landstr",
            "stockengut_farm",
        )
        for lid in landmark_ids:
            region = crop_landmark_meter_box("day", lid, -80.0, -80.0, 80.0, 80.0)
            luma = rec709_luma(region)
            std_l = float(np.std(luma))
            ent = entropy_32b(luma)
            self.assertGreaterEqual(std_l, 20.0, f"Landmark '{lid}' master region std_luma={std_l:.2f} < 20.0")
            self.assertGreaterEqual(ent, 2.5, f"Landmark '{lid}' master region entropy={ent:.2f} < 2.5")

    @test_meta("T2.FA1.11", "0.11 m/px high-frequency sharpness & genuine native detail (anti-NN-upscale check)")
    def test_11_v10_sharpness_and_anti_upscale(self) -> None:
        m_day = load_manifest("day")
        mpp = float(m_day.get("mpp", 1.0))
        self.assertLessEqual(mpp, 0.115, f"day manifest mpp={mpp} > 0.115 (0.11 m/px required)")

        cols_n, rows_n = int(m_day["cols"]), int(m_day["rows"])
        cx, cy = cols_n // 2, rows_n // 2
        sample_tiles = (
            (max(0, cx - 1), cy),
            (cx, max(0, cy - 1)),
            (min(cols_n - 1, cx + 1), cy),
            (cx, cy),
        )

        grads = []
        nn_ratios = []
        for c, r in sample_tiles:
            tile = load_tile_rgb("day", c, r)
            luma = rec709_luma(tile)
            mg = 0.5 * (
                float(np.abs(luma[:, 1:] - luma[:, :-1]).mean())
                + float(np.abs(luma[1:, :] - luma[:-1, :]).mean())
            )
            grads.append(mg)

            # Anti-2x-nearest-neighbor-upscale check on aligned 2x2 blocks over textured regions
            h2 = (tile.shape[0] // 2) * 2
            w2 = (tile.shape[1] // 2) * 2
            b00 = tile[0:h2:2, 0:w2:2]
            b01 = tile[0:h2:2, 1:w2:2]
            b10 = tile[1:h2:2, 0:w2:2]
            b11 = tile[1:h2:2, 1:w2:2]
            uniform = (
                np.all(b00 == b01, axis=-1)
                & np.all(b00 == b10, axis=-1)
                & np.all(b00 == b11, axis=-1)
            )
            diff_r = np.zeros_like(uniform)
            diff_r[:, :-1] = np.any(b00[:, :-1] != b00[:, 1:], axis=-1)
            diff_d = np.zeros_like(uniform)
            diff_d[:-1, :] = np.any(b00[:-1, :] != b00[1:, :], axis=-1)
            textured = diff_r | diff_d
            nn_ratio = float(uniform[textured].mean()) if textured.any() else 1.0
            nn_ratios.append(nn_ratio)

        mean_grad = float(np.mean(grads))
        max_grad = float(np.max(grads))
        mean_nn = float(np.mean(nn_ratios))
        max_nn = float(np.max(nn_ratios))

        self.assertGreaterEqual(
            mean_grad,
            4.5,
            f"Central 0.11 m/px tiles mean 1px gradient energy {mean_grad:.2f} < 4.5 (blurred/flat)",
        )
        self.assertGreaterEqual(
            max_grad,
            7.0,
            f"Central 0.11 m/px village tile peak 1px gradient energy {max_grad:.2f} < 7.0",
        )
        self.assertLess(
            max_nn,
            0.70,
            f"Central tile 2x2 block duplication ratio {max_nn:.3f} >= 0.70 (suspected 2x NN upscale)",
        )
        self.assertLess(
            mean_nn,
            0.55,
            f"Central tiles mean 2x2 block duplication ratio {mean_nn:.3f} >= 0.55 (suspected 2x NN upscale)",
        )

    @test_meta("T2.FA1.12", "v10 GitHub Pages & asset footprint budget (<600MB docs, <500KB tiles, <650KB anim, <10MB depth, zero >90MB)")
    def test_12_v10_asset_footprint_budget(self) -> None:
        total_docs_bytes = 0
        oversized_files = []
        for fp in DOCS_DIR.rglob("*"):
            if fp.is_file():
                sz = fp.stat().st_size
                total_docs_bytes += sz
                if sz > 90 * 1024 * 1024:
                    oversized_files.append(f"{fp.relative_to(DOCS_DIR)} ({sz / (1024 * 1024):.1f} MB)")

        self.assertEqual(
            oversized_files,
            [],
            f"Files in docs/ exceed 90 MB GitHub limit guard: {', '.join(oversized_files)}",
        )
        self.assertLess(
            total_docs_bytes,
            MAX_DOCS_BYTES,
            f"Total docs/ size {total_docs_bytes / (1024 * 1024):.1f} MB >= 600 MB budget",
        )

        oversized_tiles = []
        tile_count = 0
        for tp in TILES_DIR.rglob("*.webp"):
            if tp.is_file():
                tile_count += 1
                sz = tp.stat().st_size
                if sz >= 500 * 1024:
                    oversized_tiles.append(f"{tp.relative_to(TILES_DIR)} ({sz / 1024:.1f} KB)")
        self.assertGreater(tile_count, 0, "No WebP tiles found under docs/assets/tiles/")
        self.assertEqual(
            oversized_tiles,
            [],
            f"Individual tiles >= 500 KB ({len(oversized_tiles)}): {', '.join(oversized_tiles[:5])}",
        )

        anim_path = DATA_DIR / "kilchberg_animations.json"
        self.assertTrue(anim_path.is_file(), "Missing docs/data/kilchberg_animations.json")
        anim_sz = anim_path.stat().st_size
        self.assertLess(
            anim_sz,
            650 * 1024,
            f"kilchberg_animations.json size {anim_sz / 1024:.1f} KB >= 650 KB budget",
        )

        depth_path = ASSETS_DIR / "kilchberg_depth.png"
        self.assertTrue(depth_path.is_file(), "Missing docs/assets/kilchberg_depth.png")
        depth_sz = depth_path.stat().st_size
        self.assertLess(
            depth_sz,
            10 * 1024 * 1024,
            f"kilchberg_depth.png size {depth_sz / (1024 * 1024):.2f} MB >= 10 MB budget",
        )


class TestTier2FA2GeospatialBounds(unittest.TestCase):
    """FA2 Boundary & Corner Cases: Road Kinks, Occlusion, Edge-to-Edge, Geometry Bounds."""

    @test_meta("T2.FA2.01", "Zero road kinks > 45 deg in pixel space across all 8 roads")
    def test_01_zero_road_kinks(self) -> None:
        cw, ch = get_canvas_dims()
        roads = {rd["id"]: rd for rd in load_animations_json().get("roads", [])}
        violations = []
        for rid in REQUIRED_ROAD_IDS:
            max_ang, gt45, gt90 = pixel_turn_angles_deg(roads[rid]["pts"], cw, ch)
            if gt45 > 0 or max_ang > 45.0:
                violations.append(f"{rid} (max={max_ang:.1f} deg, >45={gt45}, >90={gt90})")
        self.assertEqual(
            violations,
            [],
            f"Road kinks > 45 deg detected in pixel space (F16): {'; '.join(violations)}",
        )

    @test_meta("T2.FA2.02", "Full occlusion computed on all 8 roads (incl. Alte Landstrasse)")
    def test_02_all_roads_have_occlusion(self) -> None:
        roads = {rd["id"]: rd for rd in load_animations_json().get("roads", [])}
        zero_occ = []
        for rid in REQUIRED_ROAD_IDS:
            occ_cnt = sum(1 for p in roads[rid]["pts"] if len(p) >= 3 and p[2])
            if occ_cnt == 0:
                zero_occ.append(rid)
        self.assertEqual(
            zero_occ,
            [],
            f"Roads missing depth occlusion computation (occ==0; F15): {', '.join(zero_occ)}",
        )

    @test_meta("T2.FA2.03", "Edge-to-edge road endpoints within cutaway/back-edge distance bounds")
    def test_03_edge_to_edge_endpoints(self) -> None:
        roads = {rd["id"]: rd for rd in load_animations_json().get("roads", [])}
        bad = []
        for rid in REQUIRED_ROAD_IDS:
            pts = roads[rid]["pts"]
            d_start = distance_to_exterior_sky_m(pts[0][0], pts[0][1])
            d_end = distance_to_exterior_sky_m(pts[-1][0], pts[-1][1])
            if d_start > 150.0 or d_end > 150.0:
                bad.append(f"{rid} (start={d_start:.1f}m, end={d_end:.1f}m > 150m)")
            if min(d_start, d_end) > 35.0:
                bad.append(f"{rid} (min_edge={min(d_start, d_end):.1f}m > 35m back-edge)")
        self.assertEqual(bad, [], f"Roads not truly edge-to-edge (Guardrail #3): {'; '.join(bad)}")

    @test_meta("T2.FA2.04", "All buildings satisfy valid elevation, UV & Kilchberg LV95 bounds")
    def test_04_building_geometry_bounds(self) -> None:
        bldgs = load_interactive_json().get("buildings", [])
        self.assertGreaterEqual(len(bldgs), 1850)
        bad = []
        for b in bldgs:
            zg = float(b["zg"])
            zr = float(b["zr"])
            h = float(b["h"])
            u = float(b["u"])
            v = float(b["v"])
            e = float(b["e"])
            n = float(b["n"])
            if not (zg <= zr + 0.1 and h >= 0.0):
                bad.append(f"id={b['id']} bad elev zg={zg}, zr={zr}, h={h}")
            elif not (0.02 <= u <= 0.98 and 0.02 <= v <= 0.95):
                bad.append(f"id={b['id']} bad UV ({u:.4f},{v:.4f})")
            elif not (2682000.0 <= e <= 2686000.0 and 1240000.0 <= n <= 1244500.0):
                bad.append(f"id={b['id']} bad LV95 ({e},{n})")
            if len(bad) >= 5:
                break
        self.assertEqual(bad, [], f"Invalid building geometry bounds: {'; '.join(bad)}")

    @test_meta("T2.FA2.05", "All train, road & ship paths stay in [0,1] UV with valid non-spiking d16")
    def test_05_ship_train_uv_and_depth_bounds(self) -> None:
        anim = load_animations_json()
        for group_name in ("trains", "roads", "ships"):
            items = anim.get(group_name, [])
            self.assertGreater(len(items), 0, f"Animation group '{group_name}' is empty")
            for item in items:
                pts = item.get("pts", [])
                self.assertGreater(len(pts), 20, f"{group_name}/{item['id']} too short")
                prev_d16 = None
                for i, p in enumerate(pts):
                    self.assertGreaterEqual(
                        len(p),
                        4,
                        f"{group_name}/{item['id']}[{i}] missing [u, v, occ, d16] 4-tuple (len={len(p)})",
                    )
                    u, v = float(p[0]), float(p[1])
                    self.assertTrue(0.0 <= u <= 1.0 and 0.0 <= v <= 1.0, f"{item['id']}[{i}] UV out of [0,1]")
                    d16 = float(p[3])
                    self.assertTrue(
                        math.isfinite(d16) and 1.0 <= d16 <= 65534.0,
                        f"{group_name}/{item['id']}[{i}] bad d16={d16}",
                    )
                    if prev_d16 is not None and not item.get("closed"):
                        self.assertLess(
                            abs(d16 - prev_d16),
                            8000.0,
                            f"{group_name}/{item['id']}[{i}] abrupt d16 spike {prev_d16}->{d16} (Guardrail #6)",
                        )
                    prev_d16 = d16

    @test_meta("T2.FA2.06", "Landmarks inside diorama island & realistic vessel speed bounds")
    def test_06_landmarks_inside_island_and_boat_speeds(self) -> None:
        island_2x = get_day_island_and_exterior_masks()["island_2x"]
        h2, w2 = island_2x.shape
        for lm in load_interactive_json().get("landmarks", []):
            u, v = get_landmark_uv(lm)
            x2 = int(round(u * (w2 - 1)))
            y2 = int(round(v * (h2 - 1)))
            self.assertTrue(
                bool(island_2x[y2, x2]),
                f"Landmark {lm['id']} UV ({u:.4f}, {v:.4f}) falls outside diorama island mask",
            )

        for ship in load_animations_json().get("ships", []):
            spd = float(ship.get("speed_mps", 0))
            kind = str(ship.get("kind", ""))
            if "sail" in kind or "sail" in ship.get("id", ""):
                self.assertTrue(1.0 <= spd <= 5.0, f"{ship['id']} sailboat speed {spd} m/s unrealistic")
            elif kind == "zsg_steamer":
                self.assertTrue(4.0 <= spd <= 10.0, f"{ship['id']} steamer speed {spd} m/s unrealistic")
            elif any(k in kind.lower() or k in str(ship.get("id", "")).lower() for k in ("sup", "paddle", "rowboat", "skiff")):
                self.assertTrue(0.5 <= spd <= 2.5, f"{ship['id']} slow watercraft speed {spd} m/s unrealistic (Guardrail #2)")
            else:
                self.assertTrue(1.0 <= spd <= 12.0, f"{ship['id']} speed {spd} m/s unrealistic")

    @test_meta("T2.FA2.07", "Network graph UV [0,1], non-spiking d16, island & zero water intrusion")
    def test_07_network_dem_and_zero_water_intrusion(self) -> None:
        anim = load_animations_json()
        net = anim.get("network")
        self.assertIsInstance(
            net,
            dict,
            "kilchberg_animations.json missing 'network' object (v8.0 Contract #2)",
        )

        island_2x = get_day_island_and_exterior_masks()["island_2x"]
        lake_eroded_2x = get_lake_zurich_mask_2x()["lake_eroded_2x"]
        h2, w2 = island_2x.shape

        violations: list[str] = []

        def _check_pt(label: str, u: float, v: float, d16: float) -> None:
            if len(violations) >= 10:
                return
            if not (0.0 <= u <= 1.0 and 0.0 <= v <= 1.0):
                violations.append(f"{label}: UV ({u:.4f}, {v:.4f}) out of [0,1]")
                return
            if not (math.isfinite(d16) and 1.0 <= d16 <= 65534.0):
                violations.append(f"{label}: invalid d16={d16}")
                return
            x2 = int(round(u * (w2 - 1)))
            y2 = int(round(v * (h2 - 1)))
            if not bool(island_2x[y2, x2]):
                violations.append(f"{label}: UV ({u:.4f}, {v:.4f}) falls outside diorama island mask")
                return
            if bool(lake_eroded_2x[y2, x2]):
                violations.append(f"{label}: UV ({u:.4f}, {v:.4f}) intrudes into Lake Zurich water mask")

        for col in ("crosswalks", "junctions", "pois", "extra_sports"):
            for item in net.get(col, []):
                if len(violations) >= 10:
                    break
                _check_pt(
                    f"{col}/{item.get('id', '?')}",
                    float(item["u"]),
                    float(item["v"]),
                    float(item["d16"]),
                )

        for col in ("feeders", "footpaths"):
            for item in net.get(col, []):
                if len(violations) >= 10:
                    break
                pts = item.get("pts", [])
                self.assertGreaterEqual(len(pts), 2, f"{col}/{item.get('id', '?')} has <2 vertices")
                prev_d16 = None
                for i, p in enumerate(pts):
                    if len(violations) >= 10:
                        break
                    u, v, d16 = float(p[0]), float(p[1]), float(p[3])
                    _check_pt(f"{col}/{item.get('id', '?')}[{i}]", u, v, d16)
                    if prev_d16 is not None and abs(d16 - prev_d16) >= 8000.0:
                        violations.append(
                            f"{col}/{item.get('id', '?')}[{i}]: abrupt d16 spike {prev_d16}->{d16}"
                        )
                    prev_d16 = d16

        self.assertEqual(
            violations,
            [],
            f"Network graph DEM/water/UV violations: {'; '.join(violations)}",
        )

    @test_meta("T2.FA2.08", "All 16 landmarks in island_2x, min separation duv>=0.045 & cf_meyer_haus anchor <=0.02 UV")
    def test_08_v9_16_landmarks_separation_and_cf_meyer_alignment(self) -> None:
        lms = load_interactive_json().get("landmarks", [])
        self.assertGreaterEqual(len(lms), 16, f"Expected >=16 landmarks, got {len(lms)}")

        island_2x = get_day_island_and_exterior_masks()["island_2x"]
        h2, w2 = island_2x.shape
        uvs = []
        for lm in lms:
            lid = str(lm.get("id", "?"))
            u, v = get_landmark_uv(lm)
            self.assertTrue(0.0 <= u <= 1.0 and 0.0 <= v <= 1.0, f"Landmark {lid} UV out of [0,1]: {(u, v)}")
            x2 = min(w2 - 1, max(0, int(round(u * (w2 - 1)))))
            y2 = min(h2 - 1, max(0, int(round(v * (h2 - 1)))))
            self.assertTrue(
                bool(island_2x[y2, x2]),
                f"Landmark {lid} UV ({u:.5f}, {v:.5f}) falls outside island_2x mask",
            )
            uvs.append((lid, u, v))

        sep_violations = []
        for i in range(len(uvs)):
            id1, u1, v1 = uvs[i]
            for j in range(i + 1, len(uvs)):
                id2, u2, v2 = uvs[j]
                duv = math.hypot(u1 - u2, v1 - v2)
                if duv < 0.045:
                    sep_violations.append(f"{id1}<->{id2}: duv={duv:.5f} < 0.045")
        self.assertEqual(
            sep_violations,
            [],
            f"Landmark pairwise UV separation violations: {'; '.join(sep_violations)}",
        )

        cf = next((lm for lm in lms if lm.get("id") == "cf_meyer_haus"), None)
        self.assertIsNotNone(cf, "cf_meyer_haus landmark missing")
        cf_u, cf_v = get_landmark_uv(cf)

        anim = load_animations_json()
        vigs = anim.get("ambient", {}).get("vignettes")
        self.assertIsInstance(vigs, dict, "ambient.vignettes must be a dict")
        cf_vig = vigs.get("cf_meyer_haus")
        self.assertIsNotNone(cf_vig, "ambient.vignettes['cf_meyer_haus'] missing")
        cf_anchors = extract_vignette_uv_anchors(cf_vig, prefix="cf_meyer_haus")
        self.assertGreater(len(cf_anchors), 0, "ambient.vignettes['cf_meyer_haus'] has no UV anchor")
        min_vig_duv = min(math.hypot(au - cf_u, av - cf_v) for _, au, av in cf_anchors)
        self.assertLessEqual(
            min_vig_duv,
            0.02,
            f"cf_meyer_haus vignette anchor is {min_vig_duv:.5f} UV from landmark (>0.02)",
        )

        fountains = anim.get("ambient", {}).get("fountains", [])
        cf_fnt = next((f for f in fountains if "meyer" in str(f.get("name", "")).lower()), None)
        self.assertIsNotNone(cf_fnt, "C.F. Meyer-Haus fountain entry missing from ambient.fountains")
        if "uv" in cf_fnt and isinstance(cf_fnt["uv"], (list, tuple)) and len(cf_fnt["uv"]) >= 2:
            fu, fv = cf_fnt["uv"][0], cf_fnt["uv"][1]
        else:
            fu, fv = cf_fnt.get("u"), cf_fnt.get("v")
        self.assertIsNotNone(fu, "C.F. Meyer-Haus fountain missing u coordinate")
        self.assertIsNotNone(fv, "C.F. Meyer-Haus fountain missing v coordinate")
        fnt_duv = math.hypot(float(fu) - cf_u, float(fv) - cf_v)
        self.assertLessEqual(
            fnt_duv,
            0.02,
            f"C.F. Meyer-Haus fountain ({fu}, {fv}) is {fnt_duv:.5f} UV from landmark (>0.02)",
        )


if __name__ == "__main__":
    result_json, verbose = parse_cli_args_for_module(sys.argv[1:])
    sys.exit(
        run_unittest_module(
            sys.modules[__name__],
            tier=2,
            suite_name="tier2_quality_bounds",
            result_json_path=result_json,
            verbose=verbose,
        )
    )
