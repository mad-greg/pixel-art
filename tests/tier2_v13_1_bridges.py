"""Tier 2 (Python): v13.1 Bridge/Road Junction Continuity, Parapet Seam & Depth-Occlusion Guards (T2.V13_1.B01–B05)."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline.config import IsometricCamera
from pipeline.verify_quality import (
    MAX_BRIDGE_SEAM_CC,
    MAX_BRIDGE_SEAM_PX,
    measure_parapet_white_seam,
    measure_road_centerline_barriers,
)
from tests.lib.assets_helper import (
    DATA_DIR,
    DOCS_DIR,
    TILES_DIR,
    load_manifest,
    load_tile_rgb,
    rec709_luma,
)
from tests.lib.report import parse_cli_args_for_module, run_unittest_module, test_meta

BRIDGE_L2_TILES = (
    (12, 6),  # Dorfstrasse viaduct upper SW T-junction
    (13, 6),  # Dorfstrasse viaduct lower ramp
    (10, 1),  # Gruetstrasse viaduct
    (6, 2),   # Foehrenweg A3 overpass
    (1, 4),   # A3 motorway south / Gheistrasse underpass
    (1, 5),   # A3 motorway south
    (15, 5),  # Bahnhof footbridge & stairs
    (11, 7),  # Dammweg SBB rail bridge
    (19, 4),  # Paradiesstrasse SBB rail bridge
    (24, 2),  # Grenzsteig SBB rail bridge
    (24, 3),  # Grenzsteig SBB rail bridge
)


def _load_animations_json() -> dict:
    p = DATA_DIR / "kilchberg_animations.json"
    if not p.is_file():
        raise FileNotFoundError(f"Missing animations JSON: {p}")
    return json.loads(p.read_text(encoding="utf-8"))


class TestTier2V131Bridges(unittest.TestCase):
    """v13.1 systemic road/bridge/parapet/cliff regression guards (zero scene-cache dependency)."""

    @test_meta("T2.V13_1.B01", "Bridge/viaduct roadway continuity & zero transverse blocking walls")
    def test_01_bridge_roadway_continuity_no_blocking_walls(self) -> None:
        mf = load_manifest("day")
        W, H, ts = int(mf["width"]), int(mf["height"]), int(mf["tileSize"])
        anim = _load_animations_json()
        roads_by_id = {r["id"]: r["pts"] for r in anim.get("roads", [])}

        # Confirm all bridge L2 tiles exist and are non-empty
        for tx, ty in BRIDGE_L2_TILES:
            tp = TILES_DIR / "day" / f"{tx}_{ty}.webp"
            self.assertTrue(tp.is_file(), f"Missing bridge L2 tile day/{tx}_{ty}.webp")
            self.assertGreater(tp.stat().st_size, 1024, f"Bridge L2 tile day/{tx}_{ty}.webp unexpectedly tiny")

        # Check Dorfstrasse viaduct upper SW T-junction (tile 12_6) for transverse blocking walls/cliffs
        t12_6 = load_tile_rgb("day", 12, 6)
        barriers = measure_road_centerline_barriers(
            t12_6,
            tx=12,
            ty=6,
            tile_size=ts,
            master_w=W,
            master_h=H,
            road_paths=roads_by_id,
            path_names=("dorfstrasse_viaduct_up", "dorfstrasse_viaduct_dn"),
            idx_window={"dorfstrasse_viaduct_dn": (785, 805), "dorfstrasse_viaduct_up": (575, 595)},
        )
        self.assertEqual(
            len(barriers),
            0,
            f"Transverse blocking wall/cliff detected across Dorfstrasse viaduct T-junction (day/12_6.webp): {barriers}",
        )

    @test_meta("T2.V13_1.B02", "Zero jagged white inner-parapet seam streaks & diurnal consistency on bridge tiles")
    def test_02_zero_parapet_white_seam_streaks(self) -> None:
        t12_6_day = load_tile_rgb("day", 12, 6)
        roi_day = t12_6_day[390:470, 690:790]
        seam_px, max_cc, total_nw = measure_parapet_white_seam(roi_day)
        self.assertLess(
            seam_px,
            MAX_BRIDGE_SEAM_PX,
            f"Jagged white inner-parapet seam on day/12_6.webp T-junction ROI: seam_px={seam_px} (>= {MAX_BRIDGE_SEAM_PX}, nw={total_nw})",
        )
        self.assertLess(
            max_cc,
            MAX_BRIDGE_SEAM_CC,
            f"Long continuous white inner-parapet ribbon on day/12_6.webp: max_cc={max_cc} (>= {MAX_BRIDGE_SEAM_CC})",
        )

        # Diurnal tonal sanity on sunset & night 12_6.webp
        t12_6_sun = load_tile_rgb("sunset", 12, 6)[390:470, 690:790].astype(np.float32)
        self.assertGreater(
            float(t12_6_sun[:, :, 0].mean()),
            float(t12_6_sun[:, :, 2].mean()) - 8.0,
            "Sunset bridge junction tile 12_6 unexpectedly cold/blue",
        )
        t12_6_ngt = load_tile_rgb("night", 12, 6)[390:470, 690:790]
        ngt_luma = float(rec709_luma(t12_6_ngt).mean())
        self.assertLess(
            ngt_luma,
            95.0,
            f"Night bridge junction tile 12_6 too bright: mean_luma={ngt_luma:.1f}",
        )

    @test_meta("T2.V13_1.B03", "Live vehicle depth-occlusion sanity on Dorfstrasse viaduct T-junction & deck")
    def test_03_bridge_depth_occlusion_sanity(self) -> None:
        depth_p = DOCS_DIR / "assets" / "kilchberg_depth.png"
        self.assertTrue(depth_p.is_file(), f"Missing depth map {depth_p}")
        d_arr = np.asarray(Image.open(depth_p))
        dh, dw = d_arr.shape[:2]
        anim = _load_animations_json()
        roads_by_id = {r["id"]: r["pts"] for r in anim.get("roads", [])}

        # Check Dorfstrasse viaduct T-junction & upper deck samples (occ == 0) have no blocking occluder in front
        unexpected_occ: list[tuple[str, int, int, int]] = []
        windows = (
            ("dorfstrasse_viaduct_dn", 785, 805),
            ("dorfstrasse_viaduct_up", 575, 595),
        )
        for pname, lo, hi in windows:
            pts = roads_by_id.get(pname, [])
            for i in range(max(0, lo), min(len(pts), hi)):
                u, v, occ, d16 = float(pts[i][0]), float(pts[i][1]), int(pts[i][2]), int(pts[i][3])
                if occ:
                    continue
                dx = int(np.clip(round(u * dw), 0, dw - 1))
                dy = int(np.clip(round(v * dh), 0, dh - 1))
                r_ch, g_ch, b_ch = int(d_arr[dy, dx, 0]), int(d_arr[dy, dx, 1]), int(d_arr[dy, dx, 2])
                if b_ch == 255:
                    scene_d16 = (r_ch << 8) | g_ch
                    # Vehicle d16 > scene_d16 + 20 means an occluder sits significantly in front of the car
                    if d16 > scene_d16 + 20:
                        unexpected_occ.append((pname, i, d16, scene_d16))

        self.assertEqual(
            len(unexpected_occ),
            0,
            f"Unexpected blocking depth occluders along Dorfstrasse viaduct T-junction: {unexpected_occ}",
        )

    @test_meta("T2.V13_1.B04", "Track beds on railway bridges hide what passes underneath")
    def test_04_track_beds_on_bridges_hide(self) -> None:
        trains = [t for t in _load_animations_json()["trains"] if t.get("pts")]
        for name in ("kilchberg_depth.png", "kilchberg_depth_bare.png"):
            occ = np.asarray(Image.open(DOCS_DIR / "assets" / name))[:, :, 2] > 128
            h, w = occ.shape
            for street, at in (("Schoorenstrasse", 0.4068), ("below the station", 0.7308), ("Hornhaldenstrasse", 0.8887)):
                for t in trains:
                    pts = sorted((q[0], q[1]) for q in t["pts"])
                    v = float(np.interp(at, [q[0] for q in pts], [q[1] for q in pts]))
                    y, x = int(v * h), int(at * w)
                    share = occ[y - 1 : y + 2, x - 3 : x + 4].mean()
                    self.assertGreater(share, 0.9, f"{name}: something under the bridge at {street} shines through the track of {t['id']}")


    @test_meta("T2.V13_1.B05", "Streets pass under or over the motorway, never across its lanes")
    def test_05_streets_never_cross_the_lanes_of_the_motorway(self) -> None:
        town = json.loads((DATA_DIR / "kilchberg_town.json").read_text(encoding="utf-8"))

        def line(v: list[int]) -> np.ndarray:
            return np.array(v, float).reshape(-1, 3).cumsum(0) * town["unit"] + town["origin"]

        lanes = [line(m) for m in town["motorway"]]
        roads = [line(r[7]) for r in town["roads"]]
        ways = [line(w[3]) for w in town["ways"]]
        met = []
        for what, lines in (("road", roads), ("footway", ways)):
            for i, b in enumerate(lines):
                for a in lanes:
                    for x, y, za, zb in _crossings(a, b):
                        met.append((what, i, round(x), round(y), round(za - zb, 1)))
        level = [m for m in met if abs(m[4]) < 4.0]
        self.assertEqual(level, [], "these lie on the lanes of the A3 (metres the A3 is higher)")
        under = [m for m in met if m[0] == "road" and m[4] > 0 and np.hypot(m[2] - 2683473, m[3] - 1240540) < 40]
        self.assertEqual(len(under), 2, "the street in the south passes under both carriageways")

        # the deck is one solid thing in the depth pictures, so that cars in the underpass are hidden by it
        sx, sy, w, h, mpp = town["picture"]
        cam = IsometricCamera(mpp=mpp)
        for name in ("kilchberg_depth.png", "kilchberg_depth_bare.png"):
            px = np.asarray(Image.open(DOCS_DIR / "assets" / name)).astype(int)
            for a in lanes:
                near = a[np.hypot(a[:, 0] - 2683473, a[:, 1] - 1240540) < 60]
                k = np.hypot(near[:, 0] - 2683473, near[:, 1] - 1240540).argmin()
                p = near[k]
                x, y, d = cam.project(p[0], p[1], p[2])
                c, r = int((x + sx) / 4), int((y + sy) / 4)
                q = px[r - 1 : r + 2, c - 1 : c + 2]
                self.assertTrue((q[:, :, 2] > 128).all(), f"{name}: no deck at {p.round()}")
                deep = (q[:, :, 0] * 256 + q[:, :, 1]) / 65535 * 4800 - 2400
                self.assertLess(float(np.abs(deep - d).max()), 2.0, f"{name}: the deck at {p.round()} is not at its height")


def _crossings(a: np.ndarray, b: np.ndarray) -> list[tuple[float, float, float, float]]:
    """Where two lines cross on the map: east, north, height of the first, height of the second."""
    if (a[:, :2].max(0) < b[:, :2].min(0)).any() or (b[:, :2].max(0) < a[:, :2].min(0)).any():
        return []
    p, r = a[:-1, None], (a[1:] - a[:-1])[:, None]
    q, s = b[None, :-1], (b[1:] - b[:-1])[None]
    cross = r[..., 0] * s[..., 1] - r[..., 1] * s[..., 0]
    with np.errstate(divide="ignore", invalid="ignore"):
        t = ((q - p)[..., 0] * s[..., 1] - (q - p)[..., 1] * s[..., 0]) / cross
        u = ((q - p)[..., 0] * r[..., 1] - (q - p)[..., 1] * r[..., 0]) / cross
    out = []
    for i, j in zip(*np.nonzero((t >= 0) & (t < 1) & (u >= 0) & (u < 1))):
        x = a[i] + (a[i + 1] - a[i]) * t[i, j]
        out.append((float(x[0]), float(x[1]), float(x[2]), float(b[j, 2] + (b[j + 1, 2] - b[j, 2]) * u[i, j])))
    return out


if __name__ == "__main__":
    result_json, verbose = parse_cli_args_for_module(sys.argv[1:])
    sys.exit(
        run_unittest_module(
            sys.modules[__name__],
            tier=2,
            suite_name="tier2_v13_1_bridges",
            result_json_path=result_json,
            verbose=verbose,
        )
    )
