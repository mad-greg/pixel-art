"""Tier 1 (Python, stdlib-only): Kilchberg v15.0 Citizen Life Specs, Places & Determinism Suite (T1.V15.01–T1.V15.12)."""

from __future__ import annotations

import ast
import json
import math
import re
import sys
import unittest
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tests.lib.report import parse_cli_args_for_module, run_unittest_module, test_meta

DOCS_DIR = REPO_ROOT / "docs"
DATA_DIR = DOCS_DIR / "data"
JS_DIR = DOCS_DIR / "js"
PIPELINE_DIR = REPO_ROOT / "pipeline"

CITIZENS_PATH = DATA_DIR / "kilchberg_citizens.json"
PLACES_PATH = DATA_DIR / "kilchberg_places.json"
INTERACTIVE_PATH = DATA_DIR / "kilchberg_interactive.json"
ANIMATIONS_PATH = DATA_DIR / "kilchberg_animations.json"
GENERATOR_PATH = PIPELINE_DIR / "generate_citizens.py"
POSTAL_SPEC_PATH = JS_DIR / "specs" / "postal_kilchberg.js"

MAX_DOCS_BYTES = 600 * 1024 * 1024  # GitHub Pages allows 1 GB
MAX_CITIZENS_JSON_BYTES = 15 * 1024 * 1024

_JS_BLOCK_COMMENT_RE = re.compile(r"/\*.*?\*/", re.DOTALL)
_JS_LINE_COMMENT_RE = re.compile(r"//[^\n]*")


def _load_json(path: Path) -> Any:
    if not path.is_file():
        raise AssertionError(f"Required JSON file does not exist: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def _extract_citizens(raw: Any) -> list[dict[str, Any]]:
    if isinstance(raw, list):
        return raw
    if isinstance(raw, dict):
        for key in ("citizens", "inhabitants", "people", "items"):
            val = raw.get(key)
            if isinstance(val, list):
                return val
    raise AssertionError(
        "kilchberg_citizens.json must be a JSON list or an object containing a 'citizens' list"
    )


def _extract_places(raw: Any) -> list[dict[str, Any]]:
    if isinstance(raw, list):
        return raw
    if isinstance(raw, dict):
        for key in ("places", "pois", "locations", "items"):
            val = raw.get(key)
            if isinstance(val, list):
                return val
    raise AssertionError(
        "kilchberg_places.json must be a JSON list or an object containing a 'places' or 'pois' list"
    )


def _get_home_building_id(citizen: dict[str, Any]) -> Any:
    for key in ("buildingId", "homeBuildingId", "home_building_id", "building_id"):
        if key in citizen and citizen[key] is not None:
            return citizen[key]
    home = citizen.get("home")
    if isinstance(home, dict):
        for key in ("buildingId", "building_id", "id"):
            if key in home and home[key] is not None:
                return home[key]
    return None


def _get_schedule(citizen: dict[str, Any], kind: str) -> list[dict[str, Any]] | None:
    for container_key in ("schedules", "routines", "schedule"):
        container = citizen.get(container_key)
        if isinstance(container, dict) and isinstance(container.get(kind), list):
            return container[kind]
    if isinstance(citizen.get(kind), list):
        return citizen[kind]
    if kind == "weekday" and isinstance(citizen.get("routine"), list):
        return citizen["routine"]
    if kind == "weekend":
        for alt in ("weekendRoutine", "weekend_routine"):
            if isinstance(citizen.get(alt), list):
                return citizen[alt]
    return None


def _seg_bounds(seg: dict[str, Any]) -> tuple[float, float]:
    start = None
    end = None
    for k in ("startMin", "start_min", "start", "fromMin", "from_min"):
        if k in seg and seg[k] is not None:
            start = seg[k]
            break
    for k in ("endMin", "end_min", "end", "toMin", "to_min"):
        if k in seg and seg[k] is not None:
            end = seg[k]
            break
    if not isinstance(start, (int, float)) or not isinstance(end, (int, float)):
        raise AssertionError(f"Schedule segment missing numeric start/end bounds: {seg}")
    return float(start), float(end)


def _seg_activity(seg: dict[str, Any]) -> str:
    for k in ("activity", "type", "kind", "state", "label", "action"):
        val = seg.get(k)
        if isinstance(val, str) and val.strip():
            return val.strip().lower()
    return ""


def _seg_mode(seg: dict[str, Any]) -> str:
    for k in ("mode", "transport", "travelMode", "travel_mode", "vehicle"):
        val = seg.get(k)
        if isinstance(val, str) and val.strip():
            return val.strip().lower()
    return ""


def _seg_anchors(seg: dict[str, Any]) -> list[Any]:
    anchors: list[Any] = []
    for k in (
        "to",
        "from",
        "dest",
        "destination",
        "anchor",
        "poi",
        "poiId",
        "poi_id",
        "placeId",
        "place_id",
        "target",
        "targetPoi",
        "target_poi",
        "fallbackPoi",
        "fallback_poi",
        "location",
        "origin",
    ):
        val = seg.get(k)
        if val is None or val == "":
            continue
        if isinstance(val, dict):
            sub = val.get("id") or val.get("poiId") or val.get("buildingId")
            if sub is not None and sub != "":
                anchors.append(sub)
        else:
            anchors.append(val)
    return anchors


def _citizen_role_text(citizen: dict[str, Any]) -> str:
    parts: list[str] = []
    for k in ("role", "occupation", "archetype", "category", "profile", "job", "ageGroup", "age_group"):
        val = citizen.get(k)
        if isinstance(val, str) and val.strip():
            parts.append(val.strip().lower())
    tags = citizen.get("tags")
    if isinstance(tags, list):
        for t in tags:
            if isinstance(t, str) and t.strip():
                parts.append(t.strip().lower())
    return " ".join(parts)


def _strip_js_comments(source: str) -> str:
    no_block = _JS_BLOCK_COMMENT_RE.sub("", source)
    return _JS_LINE_COMMENT_RE.sub("", no_block)


class TestV15CitizensData(unittest.TestCase):
    """Tier 1 static data, schema, behavioral coverage & determinism checks for v15.0."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.interactive = _load_json(INTERACTIVE_PATH)
        cls.animations = _load_json(ANIMATIONS_PATH)
        cls.buildings_by_id = {b["id"]: b for b in cls.interactive.get("buildings", [])}
        cls.landmark_ids = {lm["id"] for lm in cls.interactive.get("landmarks", []) if "id" in lm}
        network = cls.animations.get("network", {})
        cls.anim_poi_ids = {p["id"] for p in network.get("pois", []) if "id" in p}
        cls.extra_sport_ids = {s["id"] for s in network.get("extra_sports", []) if "id" in s}

    @test_meta("T1.V15.01", "kilchberg_citizens.json exists, valid JSON, >=1000 citizens, unique IDs & identity fields")
    def test_01_citizens_json_schema_and_count(self) -> None:
        raw = _load_json(CITIZENS_PATH)
        citizens = _extract_citizens(raw)
        self.assertGreaterEqual(
            len(citizens),
            1000,
            f"Expected at least 1000 citizens in {CITIZENS_PATH}, found {len(citizens)}",
        )

        seen_ids: set[str] = set()
        for idx, c in enumerate(citizens):
            self.assertIsInstance(c, dict, f"Citizen at index {idx} is not a JSON object")
            cid = c.get("id")
            self.assertTrue(
                isinstance(cid, str) and len(cid.strip()) > 0,
                f"Citizen at index {idx} has missing/empty string id: {cid!r}",
            )
            self.assertNotIn(cid, seen_ids, f"Duplicate citizen id detected: {cid!r}")
            seen_ids.add(cid)

            name = c.get("name") or c.get("fullName") or c.get("full_name")
            self.assertTrue(
                isinstance(name, str) and len(name.strip()) >= 2,
                f"Citizen {cid} missing valid name: {name!r}",
            )

            has_identity = bool(_citizen_role_text(c)) or isinstance(c.get("age"), (int, float))
            self.assertTrue(
                has_identity,
                f"Citizen {cid} missing demographic identity fields (role/occupation/archetype/age)",
            )

    @test_meta("T1.V15.02", "kilchberg_places.json exists, valid JSON, essential Kilchberg places with valid (u, v)")
    def test_02_places_json_schema_and_essential_pois(self) -> None:
        raw = _load_json(PLACES_PATH)
        places = _extract_places(raw)
        self.assertGreaterEqual(
            len(places),
            6,
            f"Expected at least 6 semantic Kilchberg places in {PLACES_PATH}, found {len(places)}",
        )

        seen_ids: set[str] = set()
        searchable_texts: list[str] = []
        for idx, p in enumerate(places):
            self.assertIsInstance(p, dict, f"Place at index {idx} is not a JSON object")
            pid = p.get("id")
            self.assertTrue(
                isinstance(pid, str) and len(pid.strip()) > 0,
                f"Place at index {idx} missing non-empty string id",
            )
            self.assertNotIn(pid, seen_ids, f"Duplicate place id: {pid!r}")
            seen_ids.add(pid)

            u = p.get("u")
            v = p.get("v")
            if (u is None or v is None) and isinstance(p.get("uv"), list) and len(p["uv"]) == 2:
                u, v = p["uv"][0], p["uv"][1]
            self.assertIsInstance(u, (int, float), f"Place {pid} missing numeric u")
            self.assertIsInstance(v, (int, float), f"Place {pid} missing numeric v")
            self.assertTrue(
                math.isfinite(float(u)) and 0.0 <= float(u) <= 1.0,
                f"Place {pid} u out of [0, 1]: {u}",
            )
            self.assertTrue(
                math.isfinite(float(v)) and 0.0 <= float(v) <= 1.0,
                f"Place {pid} v out of [0, 1]: {v}",
            )

            blob = " ".join(
                str(p.get(k, "")) for k in ("id", "name", "addr", "address", "kind", "category", "subtitle")
            ).lower()
            searchable_texts.append(blob)

        all_places_blob = "\n".join(searchable_texts)
        essential_checks = [
            ("Coop (Bahnhofstrasse 11)", ("coop", "bahnhofstrasse 11")),
            ("Post Filiale 8802 (Bahnhofstrasse 3)", ("post", "8802", "bahnhofstrasse 3")),
            ("Hallenbad Hochweid", ("hallenbad", "hochweid")),
            ("TC Kilchberg", ("tc_kilchberg", "tc kilchberg", "tennis")),
            ("Sportplatz Hochweid", ("sportplatz", "hochweid")),
            ("Stockengut", ("stockengut",)),
        ]
        for label, keywords in essential_checks:
            self.assertTrue(
                any(kw in all_places_blob for kw in keywords),
                f"Essential Kilchberg place '{label}' not found in {PLACES_PATH}",
            )

    @test_meta("T1.V15.03", "Every citizen home buildingId resolves to a real building in kilchberg_interactive.json")
    def test_03_citizen_home_building_ids_valid(self) -> None:
        self.assertGreater(len(self.buildings_by_id), 1000, "kilchberg_interactive.json buildings table unexpectedly small")
        citizens = _extract_citizens(_load_json(CITIZENS_PATH))
        missing: list[tuple[str, Any]] = []
        for c in citizens:
            bid = _get_home_building_id(c)
            if isinstance(bid, str) and bid.isdigit():
                bid_lookup: Any = int(bid)
            else:
                bid_lookup = bid
            if bid_lookup not in self.buildings_by_id:
                missing.append((str(c.get("id")), bid))

        self.assertEqual(
            len(missing),
            0,
            f"{len(missing)} citizens reference unknown building IDs (first 10: {missing[:10]})",
        )

    @test_meta("T1.V15.04", "Every citizen weekday & weekend schedule forms contiguous [0, 1440) partition")
    def test_04_schedules_contiguous_1440(self) -> None:
        citizens = _extract_citizens(_load_json(CITIZENS_PATH))
        for c in citizens:
            cid = str(c.get("id"))
            for sched_kind in ("weekday", "weekend"):
                segs = _get_schedule(c, sched_kind)
                self.assertIsNotNone(segs, f"Citizen {cid} missing '{sched_kind}' schedule")
                assert segs is not None
                self.assertGreater(len(segs), 0, f"Citizen {cid} has empty '{sched_kind}' schedule")

                prev_end: float | None = None
                for idx, seg in enumerate(segs):
                    self.assertIsInstance(seg, dict, f"Citizen {cid} {sched_kind}[{idx}] is not an object")
                    start, end = _seg_bounds(seg)
                    self.assertGreater(
                        end,
                        start,
                        f"Citizen {cid} {sched_kind}[{idx}] non-positive duration: [{start}, {end})",
                    )
                    if idx == 0:
                        self.assertAlmostEqual(
                            start,
                            0.0,
                            places=4,
                            msg=f"Citizen {cid} {sched_kind} must start at minute 0, got {start}",
                        )
                    else:
                        assert prev_end is not None
                        self.assertAlmostEqual(
                            start,
                            prev_end,
                            places=4,
                            msg=f"Citizen {cid} {sched_kind}[{idx}] gap/overlap: prev_end={prev_end}, start={start}",
                        )
                    prev_end = end

                    act = _seg_activity(seg)
                    mode = _seg_mode(seg)
                    self.assertTrue(
                        bool(act or mode),
                        f"Citizen {cid} {sched_kind}[{idx}] missing activity/mode field: {seg}",
                    )

                assert prev_end is not None
                self.assertAlmostEqual(
                    prev_end,
                    1440.0,
                    places=4,
                    msg=f"Citizen {cid} {sched_kind} must end at minute 1440, got {prev_end}",
                )

    @test_meta("T1.V15.05", "Demographic diversity (roles/archetypes) & all core transport modes present")
    def test_05_demographic_and_multimodal_diversity(self) -> None:
        citizens = _extract_citizens(_load_json(CITIZENS_PATH))

        role_buckets = {
            "student": 0,
            "commuter": 0,
            "local_worker": 0,
            "retiree": 0,
            "postal": 0,
        }
        distinct_roles: set[str] = set()
        mode_counts = {"walk": 0, "bike": 0, "car": 0, "bus": 0, "train": 0}

        for c in citizens:
            rtext = _citizen_role_text(c)
            if rtext:
                distinct_roles.add(rtext)
            if any(k in rtext for k in ("student", "pupil", "school", "primar", "sekundar", "child", "teen")):
                role_buckets["student"] += 1
            if any(k in rtext for k in ("commut", "zurich", "zürich", "hb")):
                role_buckets["commuter"] += 1
            if any(k in rtext for k in ("local", "worker", "lindt", "sanatorium", "teacher", "shop", "retail", "staff", "remote", "employee", "office", "medic", "nurse")):
                role_buckets["local_worker"] += 1
            if any(k in rtext for k in ("retir", "senior", "pension")):
                role_buckets["retiree"] += 1
            if any(k in rtext for k in ("post", "mail", "parcel", "courier")):
                role_buckets["postal"] += 1

            for sched_kind in ("weekday", "weekend", "sunday", "wednesday"):
                segs = _get_schedule(c, sched_kind)
                if not segs:
                    continue
                for seg in segs:
                    m = _seg_mode(seg)
                    a = _seg_activity(seg)
                    combined = f"{m} {a}"
                    if "walk" in m or m in ("foot", "pedestrian") or "walk" in a:
                        mode_counts["walk"] += 1
                    if "bike" in m or "cycl" in m or "bicycle" in m or "bike" in a or "cycl" in a:
                        mode_counts["bike"] += 1
                    if "car" in m or "drive" in m or "auto" in m or "drive" in a:
                        mode_counts["car"] += 1
                    if "bus" in m or "zvv" in combined or "bus" in a:
                        mode_counts["bus"] += 1
                    if "train" in m or "rail" in m or "sbb" in combined or "train" in a:
                        mode_counts["train"] += 1

        self.assertGreaterEqual(
            len(distinct_roles),
            4,
            f"Expected at least 4 distinct demographic roles/archetypes, found {len(distinct_roles)}: {sorted(distinct_roles)[:10]}",
        )
        for bucket, count in role_buckets.items():
            self.assertGreater(
                count,
                0,
                f"Expected >0 citizens in demographic bucket '{bucket}', got counts={role_buckets}",
            )
        for mode, count in mode_counts.items():
            self.assertGreater(
                count,
                0,
                f"Expected >0 citizen schedule legs using transport mode '{mode}', got mode_counts={mode_counts}",
            )

    @test_meta("T1.V15.06", "All destination/anchor references in citizen legs resolve to known POIs/places/buildings")
    def test_06_all_anchors_resolve(self) -> None:
        citizens = _extract_citizens(_load_json(CITIZENS_PATH))
        places = _extract_places(_load_json(PLACES_PATH))
        place_ids = {str(p["id"]) for p in places if "id" in p}

        known_str_anchors: set[str] = set()
        known_str_anchors.update(self.anim_poi_ids)
        known_str_anchors.update(self.extra_sport_ids)
        known_str_anchors.update(self.landmark_ids)
        known_str_anchors.update(place_ids)
        for r in self.animations.get("roads", []):
            if "id" in r:
                known_str_anchors.add(str(r["id"]))
        for t in self.animations.get("trains", []):
            if "id" in t:
                known_str_anchors.add(str(t["id"]))
        for s in self.animations.get("ships", []):
            if "id" in s:
                known_str_anchors.add(str(s["id"]))

        special_tokens = {
            "home",
            "offmap",
            "offmap_zurich",
            "offmap_zurich_hb",
            "offmap_thalwil",
            "offmap_adliswil",
            "offmap_north",
            "offmap_south",
            "offmap_west",
            "offmap_east",
            "zurich",
            "zurich_hb",
            "zuerich",
            "zuerich_hb",
            "postal_route",
            "neighborhood",
            "local",
            "lake",
        }
        known_str_anchors.update(special_tokens)

        unresolved: list[tuple[str, Any]] = []
        for c in citizens:
            cid = str(c.get("id"))
            for sched_kind in ("weekday", "weekend", "sunday", "wednesday"):
                segs = _get_schedule(c, sched_kind)
                if not segs:
                    continue
                for seg in segs:
                    is_offmap = seg.get("offmap") is True
                    offmap_target = seg.get("targetPoi") or seg.get("target_poi")
                    for anc in _seg_anchors(seg):
                        if is_offmap and anc == offmap_target:
                            continue
                        if isinstance(anc, int):
                            if anc not in self.buildings_by_id:
                                unresolved.append((cid, anc))
                            continue
                        if isinstance(anc, str):
                            s = anc.strip()
                            sl = s.lower()
                            if s in known_str_anchors or sl in known_str_anchors:
                                continue
                            if sl.startswith(("offmap_", "offmap:", "postal_", "postal:", "route_", "sector_", "zurich_", "zuerich_")):
                                continue
                            if s.isdigit() and int(s) in self.buildings_by_id:
                                continue
                            m = re.match(r"^(?:bldg|building)[_:](\d+)$", sl)
                            if m and int(m.group(1)) in self.buildings_by_id:
                                continue
                            unresolved.append((cid, anc))

        self.assertEqual(
            len(unresolved),
            0,
            f"{len(unresolved)} unresolved anchor references in citizen schedules (first 15: {unresolved[:15]})",
        )

    @test_meta("T1.V15.07", "Behavioral coverage: Coop (incl. by car), schools, work, sports/recreation, transit")
    def test_07_behavioral_coverage(self) -> None:
        citizens = _extract_citizens(_load_json(CITIZENS_PATH))

        coop_legs = 0
        coop_car_legs = 0
        school_legs = 0
        work_legs = 0
        sports_recreation_legs = 0
        transit_legs = 0

        for c in citizens:
            for sched_kind in ("weekday", "weekend", "sunday", "wednesday"):
                segs = _get_schedule(c, sched_kind)
                if not segs:
                    continue
                for seg in segs:
                    act = _seg_activity(seg)
                    mode = _seg_mode(seg)
                    anc_text = " ".join(str(a).lower() for a in _seg_anchors(seg))
                    blob = f"{act} {mode} {anc_text}"

                    if "coop" in blob or "grocery" in blob or "shop" in blob:
                        coop_legs += 1
                        if "car" in mode or "drive" in mode or "car" in act or "drive" in act:
                            coop_car_legs += 1
                    if any(k in blob for k in ("school", "schulhaus", "campus_kilchberg")):
                        school_legs += 1
                    if any(k in blob for k in ("work", "office", "commut", "lindt", "sanatorium", "gemeindehaus", "shift")):
                        work_legs += 1
                    if any(
                        k in blob
                        for k in (
                            "tennis",
                            "tc_kilchberg",
                            "football",
                            "soccer",
                            "sportplatz",
                            "sport",
                            "seebad",
                            "hallenbad",
                            "swim",
                            "jog",
                            "dog",
                            "park",
                            "morfanlage",
                            "sulzergut",
                            "naville",
                        )
                    ):
                        sports_recreation_legs += 1
                    if any(k in blob for k in ("bahnhof", "bus", "train", "sbb", "zvv", "pier", "station")):
                        transit_legs += 1

        self.assertGreater(coop_legs, 0, "No Coop/shopping legs found across citizens")
        self.assertGreater(coop_car_legs, 0, "Expected at least some citizens driving by car to Coop")
        self.assertGreater(school_legs, 0, "No school attendance/commute legs found across citizens")
        self.assertGreater(work_legs, 0, "No workplace/commute legs found across citizens")
        self.assertGreater(sports_recreation_legs, 0, "No sports/recreation/park/dog-walk legs found across citizens")
        self.assertGreater(transit_legs, 0, "No transit station/bus/train legs found across citizens")

    @test_meta("T1.V15.08", "Swiss Post (Die Post) coverage: postal workers, Post Filiale 8802 rounds, Sunday off")
    def test_08_swiss_post_coverage(self) -> None:
        citizens = _extract_citizens(_load_json(CITIZENS_PATH))
        postal_citizens = [
            c
            for c in citizens
            if any(k in _citizen_role_text(c) for k in ("post", "mail", "parcel", "courier"))
        ]
        self.assertGreater(
            len(postal_citizens),
            0,
            "Expected at least 1 Swiss Post postal worker in kilchberg_citizens.json",
        )

        # Verify postal spec module exists and encodes Mon-Sat / Sunday off
        self.assertTrue(POSTAL_SPEC_PATH.is_file(), f"Missing Swiss Post spec file: {POSTAL_SPEC_PATH}")
        postal_js = POSTAL_SPEC_PATH.read_text(encoding="utf-8").lower()
        self.assertTrue(
            any(k in postal_js for k in ("post", "8802", "bahnhofstrasse", "parcel", "letter", "scooter")),
            f"{POSTAL_SPEC_PATH} does not appear to define Swiss Post Kilchberg rounds",
        )

        # Verify postal workers have active weekday postal rounds and Sunday off
        weekday_postal_legs = 0
        sunday_postal_legs = 0
        for c in postal_citizens:
            wd = _get_schedule(c, "weekday") or []
            for seg in wd:
                blob = f"{_seg_activity(seg)} {_seg_mode(seg)} {' '.join(str(a).lower() for a in _seg_anchors(seg))}"
                if any(k in blob for k in ("post", "mail", "parcel", "deliver", "round")):
                    weekday_postal_legs += 1

            sun = _get_schedule(c, "sunday")
            if sun is not None:
                for seg in sun:
                    blob = f"{_seg_activity(seg)} {_seg_mode(seg)}"
                    if any(k in blob for k in ("postal_round", "mail_deliver", "parcel_deliver", "post_round")):
                        sunday_postal_legs += 1

            we = _get_schedule(c, "weekend") or []
            for seg in we:
                blob = f"{_seg_activity(seg)} {_seg_mode(seg)}"
                if any(k in blob for k in ("postal_round", "mail_deliver", "parcel_deliver", "post_round")):
                    days = seg.get("days")
                    fb = str(seg.get("fallbackPoi") or seg.get("fallback_poi") or "").lower()
                    if not isinstance(days, list) or 0 in days or not fb or "post" in fb:
                        sunday_postal_legs += 1

        self.assertGreater(
            weekday_postal_legs,
            0,
            "Postal workers have zero weekday postal delivery / Post Filiale 8802 legs",
        )
        self.assertEqual(
            sunday_postal_legs,
            0,
            f"Swiss Post workers must have Sunday off, found {sunday_postal_legs} Sunday delivery legs",
        )

    @test_meta("T1.V15.09", "Kilchberg school schedule rules: Zurich daytime hours, zero weekend school, Wed afternoon rule")
    def test_09_kilchberg_school_schedule_rules(self) -> None:
        citizens = _extract_citizens(_load_json(CITIZENS_PATH))
        students = [
            c
            for c in citizens
            if any(k in _citizen_role_text(c) for k in ("student", "pupil", "school", "primar", "sekundar"))
        ]
        self.assertGreaterEqual(
            len(students),
            10,
            f"Expected at least 10 school-age citizens, found {len(students)}",
        )

        weekday_school_segs = 0
        out_of_hours: list[tuple[str, float, float]] = []
        weekend_school_segs = 0
        wed_afternoon_violations: list[tuple[str, float, float]] = []

        def _is_school_attendance(seg: dict[str, Any]) -> bool:
            act = _seg_activity(seg)
            if "commut" in act:
                return False
            return act == "school" or "class" in act or "lesson" in act

        for c in students:
            cid = str(c.get("id"))
            is_primar = any(k in _citizen_role_text(c) for k in ("primar", "primary", "elementary"))
            wd = _get_schedule(c, "weekday") or []
            for seg in wd:
                if _is_school_attendance(seg):
                    weekday_school_segs += 1
                    start, end = _seg_bounds(seg)
                    # Zurich school hours fall within [07:00, 17:30] = [420, 1050]
                    if start < 420 or end > 1050:
                        out_of_hours.append((cid, start, end))
                    # Primarschule Wednesday afternoon free rule on routine legs with start >= 12:30
                    if is_primar and start >= 12.5 * 60:
                        days = seg.get("days")
                        fb = seg.get("fallbackPoi") or seg.get("fallback_poi")
                        if not isinstance(days, list) or 3 in days or not fb:
                            wed_afternoon_violations.append((cid, start, end))

            for wk_key in ("weekend", "sunday"):
                wk = _get_schedule(c, wk_key) or []
                for seg in wk:
                    if _is_school_attendance(seg):
                        weekend_school_segs += 1

            # Check Wednesday afternoon free rule if explicit wednesday schedule exists for Primarschule
            wed = _get_schedule(c, "wednesday")
            if wed is not None and is_primar:
                for seg in wed:
                    if _is_school_attendance(seg):
                        start, end = _seg_bounds(seg)
                        if start >= 12.5 * 60:
                            wed_afternoon_violations.append((cid, start, end))

        self.assertGreater(weekday_school_segs, 0, "Students have zero weekday school attendance segments")
        self.assertEqual(
            len(out_of_hours),
            0,
            f"School attendance segments outside sensible Zurich daytime hours [07:00, 17:30]: {out_of_hours[:10]}",
        )
        self.assertEqual(
            weekend_school_segs,
            0,
            f"Expected zero school attendance on weekends, found {weekend_school_segs} segments",
        )
        self.assertEqual(
            len(wed_afternoon_violations),
            0,
            f"Primarschule Wednesday afternoon free rule violated: {wed_afternoon_violations[:10]}",
        )

    @test_meta("T1.V15.10", "Weekday vs weekend & Sunday retail distinction across the population")
    def test_10_weekday_vs_weekend_and_sunday_retail(self) -> None:
        citizens = _extract_citizens(_load_json(CITIZENS_PATH))
        diff_count = 0
        wd_work_school_min = 0.0
        we_work_school_min = 0.0
        sunday_coop_legs = 0

        for c in citizens:
            wd = _get_schedule(c, "weekday") or []
            we = _get_schedule(c, "weekend") or []
            if wd != we:
                diff_count += 1

            for seg in wd:
                act = _seg_activity(seg)
                start, end = _seg_bounds(seg)
                if any(k in act for k in ("work", "school", "commut", "office")):
                    wd_work_school_min += end - start

            for seg in we:
                act = _seg_activity(seg)
                start, end = _seg_bounds(seg)
                if any(k in act for k in ("work", "school", "commut", "office")):
                    we_work_school_min += end - start
                target_str = str(seg.get("targetPoi") or seg.get("target_poi") or "").lower()
                if "coop" in act or "coop" in target_str:
                    days = seg.get("days")
                    fb = str(seg.get("fallbackPoi") or seg.get("fallback_poi") or "").lower()
                    if not isinstance(days, list) or 0 in days or not fb or "coop" in fb:
                        sunday_coop_legs += 1

            sun = _get_schedule(c, "sunday")
            if sun is not None:
                for seg in sun:
                    blob = f"{_seg_activity(seg)} {' '.join(str(a).lower() for a in _seg_anchors(seg))}"
                    if "coop" in blob:
                        sunday_coop_legs += 1

        # Verify off-peak outdoor presence during mid-day (10:00-14:00) and evening (19:00-22:30)
        def _count_outdoor(sched_key: str, dow: int, minute: int) -> int:
            cnt = 0
            for c in citizens:
                home_poi = (c.get("home") or {}).get("poiId")
                for seg in _get_schedule(c, sched_key) or []:
                    s, e = _seg_bounds(seg)
                    if s <= minute < e:
                        if seg.get("offmap"):
                            break
                        days = seg.get("days")
                        if isinstance(days, list) and dow not in days:
                            fb = seg.get("fallbackPoi") or seg.get("fallback_poi")
                            if fb and fb != home_poi:
                                cnt += 1
                        elif not seg.get("indoor"):
                            cnt += 1
                        break
            return cnt

        self.assertGreaterEqual(
            diff_count,
            int(len(citizens) * 0.5),
            f"Expected at least 50% of citizens to have distinct weekend vs weekday routines, got {diff_count}/{len(citizens)}",
        )
        self.assertGreater(wd_work_school_min, 0.0, "Total weekday work/school minutes is 0")
        self.assertLess(
            we_work_school_min,
            wd_work_school_min * 0.5,
            f"Weekend work/school minutes ({we_work_school_min:.0f}) should be <50% of weekday ({wd_work_school_min:.0f})",
        )
        self.assertEqual(
            sunday_coop_legs,
            0,
            f"Coop is closed on Sunday, found {sunday_coop_legs} Sunday Coop legs",
        )
        self.assertGreater(_count_outdoor("weekday", 2, 11 * 60 + 15), 20, "Weekday mid-day (11:15) should have >20 outdoor citizens")
        self.assertGreater(_count_outdoor("weekday", 2, 20 * 60 + 15), 20, "Weekday evening (20:15) should have >20 outdoor citizens")
        self.assertGreater(_count_outdoor("weekend", 6, 12 * 60 + 15), 20, "Weekend mid-day (12:15) should have >20 outdoor citizens")
        self.assertGreater(_count_outdoor("weekend", 0, 20 * 60 + 15), 20, "Weekend evening (20:15) should have >20 outdoor citizens")

    @test_meta("T1.V15.11", "Determinism & zero Math.random() static audit across generator and v15 simulation JS")
    def test_11_determinism_and_zero_math_random(self) -> None:
        self.assertTrue(GENERATOR_PATH.is_file(), f"Missing citizen generator script: {GENERATOR_PATH}")
        gen_src = GENERATOR_PATH.read_text(encoding="utf-8")
        # Ensure generator parses as valid Python AST
        ast.parse(gen_src, filename=str(GENERATOR_PATH))
        # Ensure deterministic seeded RNG is used
        uses_seeded_rng = bool(
            re.search(r"\brandom\.Random\s*\(", gen_src)
            or re.search(r"\brandom\.seed\s*\(", gen_src)
            or re.search(r"\bSEED\b", gen_src)
        )
        self.assertTrue(
            uses_seeded_rng,
            f"{GENERATOR_PATH} must use a deterministic seeded RNG (e.g. random.Random(SEED) or random.seed(...))",
        )

        # Static audit: zero Math.random() calls in simulation/living/specs/render JS
        violations: list[str] = []
        for sub in ("sim", "living", "specs", "render"):
            subdir = JS_DIR / sub
            if not subdir.is_dir():
                continue
            for js_file in sorted(subdir.rglob("*.js")):
                stripped = _strip_js_comments(js_file.read_text(encoding="utf-8"))
                if re.search(r"\bMath\s*\.\s*random\s*\(", stripped):
                    violations.append(str(js_file.relative_to(REPO_ROOT)))

        self.assertEqual(
            len(violations),
            0,
            f"Forbidden Math.random() calls found in simulation/render JS modules: {violations}",
        )

    @test_meta("T1.V15.12", "docs/ total size < 600 MB and kilchberg_citizens.json < 15 MB")
    def test_12_size_guardrails(self) -> None:
        self.assertTrue(CITIZENS_PATH.is_file(), f"Missing {CITIZENS_PATH}")
        citizens_bytes = CITIZENS_PATH.stat().st_size
        self.assertGreater(citizens_bytes, 1024, f"{CITIZENS_PATH} is unexpectedly tiny ({citizens_bytes} bytes)")
        self.assertLess(
            citizens_bytes,
            MAX_CITIZENS_JSON_BYTES,
            f"{CITIZENS_PATH} exceeds 15 MB guardrail: {citizens_bytes / (1024 * 1024):.2f} MB",
        )

        total_bytes = 0
        for p in DOCS_DIR.rglob("*"):
            if p.is_file() and not p.is_symlink():
                total_bytes += p.stat().st_size
        self.assertLess(
            total_bytes,
            MAX_DOCS_BYTES,
            f"docs/ total size exceeds 600 MB guardrail: {total_bytes / (1024 * 1024):.2f} MB",
        )


if __name__ == "__main__":
    result_json, verbose = parse_cli_args_for_module(sys.argv[1:])
    sys.exit(
        run_unittest_module(
            sys.modules[__name__],
            tier=1,
            suite_name="test_v15_citizens_data",
            result_json_path=result_json,
            verbose=verbose,
        )
    )
