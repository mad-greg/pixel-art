"""Tier 1 (Python, stdlib-only): the 2,000 residents against the official figures of Kilchberg, places and determinism (T1.V15.01–T1.V15.12).

What they do on a certain day is planned in docs/js/town/days.js and checked by tests/audit_days.mjs."""

from __future__ import annotations

import ast
import collections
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
FIGURES_PATH = PIPELINE_DIR / "data" / "population_kilchberg.json"
TOWN_PATH = DATA_DIR / "kilchberg_town.json"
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


def _strip_js_comments(source: str) -> str:
    no_block = _JS_BLOCK_COMMENT_RE.sub("", source)
    return _JS_LINE_COMMENT_RE.sub("", no_block)


class TestV15CitizensData(unittest.TestCase):
    """2,000 invented residents who are together like the 9,528 real ones."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.data = _load_json(CITIZENS_PATH)
        cls.people = _extract_citizens(cls.data)
        cls.households = cls.data["households"]
        cls.workers = cls.data["workers"]
        cls.real = _load_json(FIGURES_PATH)
        cls.scale = cls.real["residents"]["total"] / len(cls.people)

    def near(self, label: str, got: float, want: float, tolerance: float) -> None:
        self.assertLessEqual(abs(got - want), tolerance, f"{label}: {got:.3f}, the official figure is {want:.3f} (may differ by {tolerance})")

    @test_meta("T1.V15.01", "2,000 residents, every one with an age and a household and nobody with a name; the file says that they are invented")
    def test_01_residents_and_households(self) -> None:
        self.assertEqual(len(self.people), 2000)
        self.assertIn("invented", self.data["note"])
        self.assertAlmostEqual(self.data["scale"]["oneFor"], self.scale, places=2)
        everybody = self.people + self.workers
        ids = [c["id"] for c in everybody]
        self.assertEqual(len(ids), len(set(ids)), "an id is used twice")
        for c in everybody:
            self.assertRegex(c["id"], r"^(cit|wrk)_\d{4}$", "an id is a number and nothing else")
            self.assertFalse({"name", "first", "family", "firstName", "lastName"} & set(c), c["id"])
            self.assertIn(c["sex"], ("f", "m"), c["id"])
            self.assertTrue(0 <= c["age"] <= 105, c["id"])
        seen = collections.Counter(i for h in self.households for i in h["members"])
        self.assertEqual(sorted(seen), list(range(len(self.people))), "somebody has no household")
        self.assertEqual(max(seen.values()), 1, "somebody lives in two households")
        for n, h in enumerate(self.households):
            for i in h["members"]:
                self.assertEqual(self.people[i]["household"], n)
            if any(self.people[i]["age"] < 16 for i in h["members"]):
                self.assertTrue(any(self.people[i]["age"] >= 18 for i in h["members"]), f"children alone in {h['id']}")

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

    @test_meta("T1.V15.03", "Nobody has an address: a household only belongs to a part of Kilchberg, and comes and goes on the street there")
    def test_03_nobody_has_an_address(self) -> None:
        buildings = _load_json(INTERACTIVE_PATH)["buildings"]
        self.assertGreater(len(buildings), 1000, "kilchberg_interactive.json buildings table unexpectedly small")
        for h in self.households:
            self.assertEqual(set(h), {"id", "kind", "neighborhood", "cars", "bikes", "dog", "members"}, h["id"])
        told = set("id name sex age does job school grade pass church likes household town".split())
        for c in self.people + self.workers:
            self.assertLessEqual(set(c), told, c["id"])
        # the only addresses in the file are places of work and learning that are open to the public or known to everybody
        public = {"Seestrasse 204", "Stockenstrasse 124", "Brunnenmoosstrasse 15", "Böndlerstrasse 29", "Stockenstrasse 75", "Alte Landstrasse 166.1", "Alte Landstrasse 98", "Alte Landstrasse 140", "Seestrasse 30", "Bahnhofstrasse 15"}
        text = json.dumps([self.households, self.people, self.workers], ensure_ascii=False)
        words = set(re.findall(r'"@?([^"]+? \d+[a-z]?(?:\.\d+)?)"', text))
        self.assertLessEqual(words, public, "an address in the file of the residents")
        streets = {a for b in buildings for a in [b["addr"], *b.get("also", [])] if a} - public
        self.assertEqual([a for a in streets if f'"{a}"' in text or f"@{a}\"" in text], [])

        town = _load_json(TOWN_PATH)
        parts = {p: sum(k for _, k in spots) for p, spots in town["homes"].items()}
        lived = collections.Counter(h["neighborhood"] for h in self.households)
        self.assertEqual(set(lived), set(parts))
        for part, flats in parts.items():
            self.assertGreaterEqual(lived[part], 40, f"{part} is so small that one could guess who is meant")
            self.near(f"share of {part}", lived[part] / len(self.households), flats / sum(parts.values()), 0.02)
        front = {n for n, _ in town["doors"]}
        public_ways = {n for a, b, kind, *_ in town["ways"] if kind != 8 for n in (a, b)}
        spots = [n for spots in town["homes"].values() for n, _ in spots]
        self.assertGreater(len(set(spots)), 1000, "people come and go at too few places")
        self.assertEqual([n for n in spots if n not in public_ways], [], "somebody comes out of a private front path")
        self.assertLess(len([n for n in spots if n in front]), 20, "people come out of front doors")

    @test_meta("T1.V15.04", "Ages and sexes as in the official population statistics")
    def test_04_ages_and_sexes(self) -> None:
        by = self.real["residents"]["bySexNationalityAge"]
        total = self.real["residents"]["total"]
        for sex in ("f", "m"):
            want = sum(sum(v) for k, v in by.items() if k.startswith(sex)) / total
            self.near(f"share of {sex}", sum(1 for c in self.people if c["sex"] == sex) / 2000, want, 0.015)
        for a, z in ((0, 6), (7, 15), (16, 24), (25, 39), (40, 54), (55, 64), (65, 79), (80, 105)):
            want = sum(sum(v[a : z + 1]) for v in by.values()) / total
            self.near(f"share aged {a} to {z}", sum(1 for c in self.people if a <= c["age"] <= z) / 2000, want, 0.012)

    @test_meta("T1.V15.05", "Households of one, two, three and more as in the statistics; the care home as large as it is")
    def test_05_household_sizes(self) -> None:
        private = [h for h in self.households if h["kind"] != "care"]
        sizes = collections.Counter(min(5, len(h["members"])) for h in private)
        for k, want in self.real["households"]["sizeShares"].items():
            self.near(f"households of {k}", sizes[int(k)] / len(private), want, 0.075)
        self.near("mean size", sum(len(h["members"]) for h in private) / len(private), self.real["households"]["meanSize"], 0.1)
        self.near("people in the care home", sum(len(h["members"]) for h in self.households if h["kind"] == "care"), self.real["careHome"]["places"] / self.scale, 2)

    @test_meta("T1.V15.06", "As many work as in reality, and in the same towns: most of them outside Kilchberg")
    def test_06_where_residents_work(self) -> None:
        real = self.real["commuters"]
        jobs = [c["job"] for c in self.people if c.get("job")]
        self.near("employed residents", len(jobs), real["employedResidents"] / self.scale, 5)
        here = re.compile(r"^(@|~|poi_|rounds|home)")
        towns = collections.Counter("Kilchberg" if here.match(j["at"]) else j["at"] for j in jobs)
        for town, n in real["workIn"].items():
            if n > 40:
                self.near(f"work in {town}", towns[town], n / self.scale, 3)
        self.assertGreater(1 - towns["Kilchberg"] / len(jobs), 0.8, "most residents work outside Kilchberg")

    @test_meta("T1.V15.07", "As many come in to work as in reality, from the same towns")
    def test_07_who_comes_in(self) -> None:
        real = self.real["commuters"]["comeFrom"]
        self.near("people who come in to work", len(self.workers), sum(real.values()) / self.scale, 5)
        towns = collections.Counter(c["town"] for c in self.workers)
        for town, n in real.items():
            if n > 60 and town != "elsewhere":
                self.near(f"come from {town}", towns[town], n / self.scale, 3)

    @test_meta("T1.V15.08", "Swiss Post: the rounds in Kilchberg exist and nobody delivers on Sundays")
    def test_08_swiss_post_coverage(self) -> None:
        self.assertTrue(POSTAL_SPEC_PATH.is_file(), f"Missing Swiss Post spec file: {POSTAL_SPEC_PATH}")
        postal_js = POSTAL_SPEC_PATH.read_text(encoding="utf-8")
        self.assertIn("8802", postal_js)
        for days in re.findall(r"activeDays:\s*\[([^\]]*)\]", postal_js):
            self.assertNotIn("0", [d.strip() for d in days.split(",")], "a round on Sunday")
        crew = [c for c in self.people + self.workers if c.get("job") and re.search("post|mail|parcel", (c["job"]["title"] + c["job"]["at"]).lower())]
        self.assertGreater(len(crew), 0, "nobody works for the post")

    @test_meta("T1.V15.09", "Kindergarten and school classes as large as they are, every pupil at a school for their age")
    def test_09_pupils(self) -> None:
        does = collections.Counter(c["does"] for c in self.people)
        self.near("kindergarten", does["kindergarten"], self.real["pupils"]["kindergarten"] / self.scale, 6)
        abroad = [c for c in self.people if c["does"] == "primary" and c["school"].get("kind") == "international"]
        self.near("primary school in Kilchberg", does["primary"] - len(abroad), self.real["pupils"]["primary"] / self.scale, 25)
        for c in self.people:
            if c["does"] in ("kindergarten", "primary", "secondary"):
                self.assertTrue(c.get("school") and c["school"].get("at"), f"{c['id']} has no school")
                a, z = {"kindergarten": (4, 6), "primary": (6, 13), "secondary": (11, 20)}[c["does"]]
                self.assertTrue(a <= c["age"] <= z, f"{c['id']}, {c['age']}, {c['does']}")
            if c["age"] < 13:
                self.assertNotIn("job", c, c["id"])

    @test_meta("T1.V15.10", "Cars, bicycles and the ways to work as in the statistics")
    def test_10_cars_and_ways_to_work(self) -> None:
        private = [h for h in self.households if h["kind"] != "care"]
        self.near("cars", sum(h["cars"] for h in self.households), self.real["cars"]["passengerCars2018"] / self.scale, 5)
        self.near("households with a car", sum(1 for h in private if h["cars"]) / len(private), self.real["cars"]["householdsWithCar"], 0.03)
        self.near("households with a bicycle", sum(1 for h in private if h["bikes"]) / len(private), self.real["bikes"]["householdsWithBike"], 0.05)
        ways = collections.Counter(c["job"]["by"] for c in self.people if c.get("job") and c["job"]["by"] != "none")
        modes = self.real["commuteModes"]
        for way in ("walk", "bike", "car", "bus", "train"):
            self.near(f"go to work by {way}", ways[way] / sum(ways.values()), modes[way], 0.09)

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
        for sub in ("sim", "living", "specs", "render", "town", "ui"):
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
