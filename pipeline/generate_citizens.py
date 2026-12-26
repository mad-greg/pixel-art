#!/usr/bin/env python3
"""
Deterministic 1,000-Citizen Life-Spec Generator for Kilchberg ZH (v15).

Reads:
  - docs/data/kilchberg_interactive.json
  - docs/data/kilchberg_animations.json
  - docs/data/kilchberg_places.json

Writes:
  - docs/data/kilchberg_citizens.json (compact, 100% deterministic, byte-identical across runs)

Zero non-deterministic calls (fixed seed 88022026, no datetime.now()).
"""

import json
import math
import random
import re
import unicodedata
from pathlib import Path

SEED = 88022026
CITIZEN_COUNT = 1000

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "docs" / "data"
INTERACTIVE_PATH = DATA_DIR / "kilchberg_interactive.json"
ANIMATIONS_PATH = DATA_DIR / "kilchberg_animations.json"
PLACES_PATH = DATA_DIR / "kilchberg_places.json"
OUT_PATH = DATA_DIR / "kilchberg_citizens.json"

EXCLUDED_BUILDING_IDS = {23, 953, 1567, 856, 1660, 1448, 1601, 1033, 807, 1876}
SUNDAY_CLOSED_POIS = {"poi_coop_kilchberg", "poi_post_kilchberg", "poi_stockengut"}

FIRST_NAMES_F = [
    "Anna", "Bettina", "Céline", "Daniela", "Elena", "Fabienne", "Gabriela", "Hanna",
    "Irene", "Jasmin", "Karin", "Laura", "Manuela", "Nadia", "Olivia", "Patricia",
    "Rahel", "Sabine", "Tanja", "Ursula", "Valerie", "Yvonne", "Zoe", "Flavia",
    "Gisela", "Heidi", "Jolanda", "Kathrin", "Lea", "Martina", "Nicole", "Petra",
    "Regula", "Sandra", "Silvia", "Susanne", "Verena", "Andrea", "Brigitte", "Claudia",
    "Doris", "Erika", "Franziska", "Katrin", "Lina", "Mia", "Nina", "Noemi",
    "Selina", "Sina", "Sofia", "Alina", "Chiara", "Elina", "Livia", "Maja",
]

FIRST_NAMES_M = [
    "Adrian", "Beat", "Christian", "Daniel", "Erich", "Fabian", "Georg", "Hans",
    "Ivan", "Jan", "Kaspar", "Lukas", "Marco", "Nicolas", "Oliver", "Patrick",
    "Reto", "Stefan", "Thomas", "Urs", "Valentin", "Werner", "Yves", "Andrin",
    "Bruno", "Christoph", "Dominik", "Florian", "Gabriel", "Heinrich", "Jakob", "Jonas",
    "Kilian", "Leon", "Marcel", "Martin", "Matthias", "Michael", "Nico", "Noah",
    "Pascal", "Peter", "Philipp", "Remo", "Roland", "Roman", "Samuel", "Sandro",
    "Severin", "Simon", "Tobias", "Walter", "Tim", "Luca", "Matteo", "Julian",
]

LAST_NAMES = [
    "Meier", "Müller", "Schmid", "Keller", "Weber", "Huber", "Schneider", "Meyer",
    "Steiner", "Fischer", "Gerber", "Brunner", "Baumann", "Frei", "Zimmermann", "Moser",
    "Widmer", "Wyss", "Graf", "Roth", "Suter", "Bühler", "Bucher", "Bachmann",
    "Studer", "Lüthi", "Kaufmann", "Hofer", "Lehmann", "Marti", "Kunz", "Berger",
    "Egger", "Fuchs", "Wirth", "Kuhn", "Vogel", "Gisler", "Ziegler", "Stucki",
    "Ammann", "Schärer", "Rüegg", "Hunziker", "Pfister", "Bieri", "Tanner", "Zürcher",
    "Locher", "Furrer", "Wehrli", "Gasser", "Hürlimann", "Bolliger", "Senn", "Walser",
]

COAT_COLORS = [
    "#1e40af", "#334155", "#0f766e", "#7c2d12", "#4c1d95", "#3f6212", "#9f1239",
    "#1e293b", "#0369a1", "#475569", "#713f12", "#166534", "#831843", "#1d4ed8",
    "#374151", "#57534e", "#6d28d9", "#b45309", "#155e75", "#4338ca",
]
KIDS_COAT_COLORS = [
    "#dc2626", "#2563eb", "#16a34a", "#d97706", "#9333ea", "#0891b2", "#db2777", "#ea580c",
]
PANTS_COLORS = ["#1e293b", "#334155", "#0f172a", "#374151", "#44403c", "#1e3a5f", "#292524"]
HAIR_COLORS = ["#3b2716", "#5c4028", "#1c1917", "#78350f", "#a16207", "#92400e", "#d6d3d1", "#9ca3af"]
SENIOR_HAIR_COLORS = ["#d6d3d1", "#e5e7eb", "#9ca3af", "#a8a29e", "#cbd5e1"]
BAG_COLORS = ["#78350f", "#1e293b", "#334155", "#92400e", "#44403c", "#0f766e"]
CAR_COLORS = ["#334155", "#1e293b", "#475569", "#94a3b8", "#7f1d1d", "#1e3a8a", "#14532d", "#d4d4d8"]
DOG_COLORS = ["#a16207", "#78350f", "#d6d3d1", "#44403c", "#b45309"]

RAIL_COMMUTER_ROLES = [
    "Architect · Zürich HB Commuter",
    "Software Engineer · Zürich HB Commuter",
    "Financial Analyst · Paradeplatz Commuter",
    "Attorney · Zürich Enge Commuter",
    "ETH Researcher · Zürich Commuter",
    "Management Consultant · Zürich Commuter",
    "Product Manager · Zürich Hardbrücke Commuter",
    "University Lecturer · Zürich Commuter",
    "Private Banker · Bahnhofstrasse Commuter",
    "Actuary · Zürich Enge Commuter",
]

BUS_COMMUTER_ROLES = [
    "Graphic Designer · Bürkliplatz Commuter",
    "Hospital Nurse · Zürich Triemli Commuter",
    "Marketing Specialist · Wollishofen Commuter",
    "Accountant · Zürich Enge Commuter",
    "Journalist · Zürich Seefeld Commuter",
    "Interior Designer · Bürkliplatz Commuter",
]

CAR_COMMUTER_ROLES = [
    "Sales Director · Zürich Region Commuter",
    "Civil Engineer · Thalwil / A3 Commuter",
    "Medical Specialist · Zürich Commuter",
    "Entrepreneur · Zug / A3 Commuter",
    "Construction Manager · Zimmerberg Commuter",
    "Real Estate Advisor · Zürichsee Commuter",
]

REMOTE_ROLES = [
    "Software Architect · Home Office",
    "UX Designer · Remote",
    "Data Scientist · Home Office",
    "Translator & Editor · Freelance",
    "Financial Advisor · Hybrid Remote",
    "Startup Founder · Home Office",
]

OPEN_SUNDAY_LEISURE = [
    "poi_morfanlage",
    "poi_seebad",
    "poi_navillepark",
    "poi_sulzergut",
    "poi_bakery_dorf",
    "poi_cf_meyer_haus",
    "poi_cafe_chez_fritz",
    "poi_lindt_plaza",
]

SPORTS_POIS = [
    "poi_tc_kilchberg",
    "poi_sportplatz_hochweid",
    "poi_hallenbad_hochweid",
    "poi_seebad",
]

EVENING_SPORTS_POIS = [
    "poi_tc_kilchberg",
    "poi_sportplatz_hochweid",
    "poi_hallenbad_hochweid",
]

LAKESIDE_STROLL_POIS = [
    "poi_morfanlage",
    "poi_seebad",
    "poi_bendlikon_pier",
    "poi_navillepark",
    "poi_sulzergut",
]

DINING_POIS = [
    "poi_cafe_chez_fritz",
    "poi_res_moenchhof",
]

PRIMAR_SCHOOLS = [
    "poi_schulhaus_dorf",
    "poi_schulhaus_brunnenmoos",
    "poi_schulhaus_alte_landstr",
]

POSTAL_SPECS = [
    ("post_letter_lakeside", "post_scooter", "Swiss Post Letter Carrier · Lakeside & Bendlikon"),
    ("post_letter_village", "post_scooter", "Swiss Post Letter Carrier · Village & Schwelle"),
    ("post_letter_hilltop", "post_scooter", "Swiss Post Letter Carrier · Hilltop & Stocken"),
    ("post_parcel_commercial", "post_van", "Swiss Post Parcel Driver · Commercial & Village"),
    ("post_parcel_residential", "post_van", "Swiss Post Parcel Driver · Hillside Residential"),
]


def slugify(text: str) -> str:
    norm = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", "_", norm.lower()).strip("_")


def dist2_uv(u1: float, v1: float, u2: float, v2: float) -> float:
    du = u1 - u2
    dv = v1 - v2
    return du * du + dv * dv


def make_leg(
    start_min: int,
    end_min: int,
    activity: str,
    target_poi: str,
    transport: str = "walk",
    **extra,
) -> dict:
    leg = {
        "startMin": int(start_min),
        "endMin": int(end_min),
        "activity": activity,
        "targetPoi": target_poi,
        "transport": transport,
    }
    for k, v in extra.items():
        if v is not None:
            leg[k] = v
    return leg


def normalize_routine(legs: list) -> list:
    """Ensure routine strictly partitions [0, 1440) with startMin < endMin and no gaps."""
    out = []
    for leg in legs:
        s = max(0, min(1440, int(leg["startMin"])))
        e = max(0, min(1440, int(leg["endMin"])))
        if e <= s:
            continue
        item = dict(leg)
        item["startMin"] = s
        item["endMin"] = e
        out.append(item)
    assert out, "Routine cannot be empty"
    assert out[0]["startMin"] == 0, f"Routine must start at 0, got {out[0]['startMin']}"
    assert out[-1]["endMin"] == 1440, f"Routine must end at 1440, got {out[-1]['endMin']}"
    for i in range(len(out) - 1):
        assert out[i]["endMin"] == out[i + 1]["startMin"], (
            f"Routine discontinuity between leg {i} ({out[i]['endMin']}) and {i+1} ({out[i+1]['startMin']})"
        )
    return out


def allocate_neighborhood_counts(by_nb: dict, total: int) -> dict:
    """Largest-remainder proportional allocation ensuring every neighborhood gets >= 1 citizen."""
    nbs = sorted(by_nb.keys())
    total_bldgs = sum(len(by_nb[nb]) for nb in nbs)
    counts = {nb: 1 for nb in nbs}
    remaining = total - len(nbs)
    if remaining <= 0:
        return counts

    exact = {nb: (len(by_nb[nb]) / total_bldgs) * remaining for nb in nbs}
    floors = {nb: int(math.floor(exact[nb])) for nb in nbs}
    for nb in nbs:
        counts[nb] += floors[nb]
    leftover = remaining - sum(floors.values())
    remainders = sorted(nbs, key=lambda nb: (-(exact[nb] - floors[nb]), nb))
    for i in range(leftover):
        counts[remainders[i]] += 1
    assert sum(counts.values()) == total
    return counts


def build_weekend_routine(
    rng: random.Random,
    home_poi: str,
    has_car: bool,
    has_bike: bool,
    age_group: str,
    archetype: str,
    has_dog: bool,
    postal_route_id: str | None = None,
    postal_vehicle: str | None = None,
) -> list:
    # Postal workers work Saturday morning (days: [6]) and rest/walk on Sunday (fallbackPoi)
    if archetype == "postal_worker" and postal_route_id and postal_vehicle:
        is_van = postal_vehicle == "post_van"
        start_m = 510
        end_m = 750 if is_van else 720
        leisure = rng.choice(LAKESIDE_STROLL_POIS)
        aft_start = rng.randint(840, 960)
        aft_end = aft_start + rng.randint(90, 120)
        legs = [
            make_leg(0, start_m - 15, "home", home_poi, "walk", indoor=True),
            make_leg(
                start_m - 15, start_m, "commute_local", "poi_post_kilchberg", "walk",
                days=[6], fallbackPoi=home_poi,
            ),
            make_leg(
                start_m, end_m, "postal_round", "poi_post_kilchberg", postal_vehicle,
                postalRouteId=postal_route_id, days=[6], fallbackPoi="poi_morfanlage",
            ),
            make_leg(end_m, aft_start, "home", home_poi, "walk", indoor=True),
            make_leg(aft_start, aft_end, "promenade_walk", leisure, "walk"),
        ]
        if rng.random() < 0.35:
            eve_start = rng.randint(1140, 1215)
            eve_end = eve_start + rng.randint(45, 65)
            legs.append(make_leg(aft_end, eve_start, "home", home_poi, "walk", indoor=True))
            legs.append(make_leg(eve_start, eve_end, "promenade_walk", rng.choice(LAKESIDE_STROLL_POIS), "walk"))
            legs.append(make_leg(eve_end, 1440, "home", home_poi, "walk", indoor=True))
        else:
            legs.append(make_leg(aft_end, 1440, "home", home_poi, "walk", indoor=True))
        return normalize_routine(legs)

    if age_group == "senior":
        wake = rng.randint(450, 525)
        church = rng.choice(["poi_kirche", "poi_st_elisabeth"])
        park = rng.choice(["poi_morfanlage", "poi_sulzergut", "poi_navillepark", "poi_cf_meyer_haus", "poi_bendlikon_pier"])
        cafe = rng.choice(["poi_bakery_dorf", "poi_cafe_chez_fritz"])
        shop_mode = "car" if (has_car and rng.random() < 0.35) else "walk"
        shop_start = rng.randint(555, 660)
        shop_end = shop_start + rng.randint(50, 75)
        stroll_start = rng.randint(720, 960)  # staggered 12:00..16:00
        if stroll_start < shop_end + 15:
            stroll_start = shop_end + 15
        stroll_end = stroll_start + rng.randint(75, 110)
        legs = [
            make_leg(0, wake, "home", home_poi, "walk", indoor=True),
            make_leg(
                wake, shop_start,
                "dog_walk" if has_dog else "bakery",
                park if has_dog else "poi_bakery_dorf",
                "walk",
            ),
            make_leg(
                shop_start, shop_end, "shop_coop", "poi_coop_kilchberg", shop_mode,
                indoor=True, days=[6], fallbackPoi=church,
            ),
            make_leg(shop_end, stroll_start, "home", home_poi, "walk", indoor=True),
            make_leg(stroll_start, stroll_end, "promenade_walk", park, "walk"),
        ]
        t_cur = stroll_end
        if t_cur <= 1020 and rng.random() < 0.50:
            legs.append(make_leg(t_cur, t_cur + 65, "cafe", cafe, "walk", indoor=True))
            t_cur += 65
        if rng.random() < 0.25:
            eve_start = max(t_cur + 30, rng.randint(1140, 1215))
            eve_end = eve_start + rng.randint(45, 65)
            legs.append(make_leg(t_cur, eve_start, "home", home_poi, "walk", indoor=True))
            legs.append(make_leg(eve_start, eve_end, "dog_walk" if has_dog else "promenade_walk", rng.choice(LAKESIDE_STROLL_POIS), "walk"))
            legs.append(make_leg(eve_end, 1440, "home", home_poi, "walk", indoor=True))
        else:
            legs.append(make_leg(t_cur, 1440, "home", home_poi, "walk", indoor=True))
        return normalize_routine(legs)

    if age_group in ("child", "teen"):
        sport_start = rng.randint(525, 735)  # staggered 08:45..12:15 -> enriches 10:00-14:00
        sport_end = sport_start + rng.randint(85, 120)
        sport_poi = rng.choice(SPORTS_POIS)
        park_poi = rng.choice(LAKESIDE_STROLL_POIS)
        mode_sport = "bike" if (has_bike and rng.random() < 0.55) else "walk"
        aft_start = max(sport_end + 45, rng.randint(840, 1005))  # staggered 14:00..16:45
        aft_end = aft_start + rng.randint(80, 120)
        legs = [
            make_leg(0, sport_start, "home", home_poi, "walk", indoor=True),
            make_leg(sport_start, sport_end, "sports", sport_poi, mode_sport),
            make_leg(sport_end, aft_start, "home", home_poi, "walk", indoor=True),
            make_leg(aft_start, aft_end, "promenade_walk", park_poi, mode_sport),
        ]
        if age_group == "teen" and rng.random() < 0.28:
            eve_start = max(aft_end + 30, rng.randint(1140, 1215))
            eve_end = eve_start + rng.randint(50, 75)
            legs.append(make_leg(aft_end, eve_start, "home", home_poi, "walk", indoor=True))
            legs.append(make_leg(eve_start, eve_end, "sports", rng.choice(EVENING_SPORTS_POIS), mode_sport))
            legs.append(make_leg(eve_end, 1440, "home", home_poi, "walk", indoor=True))
        else:
            legs.append(make_leg(aft_end, 1440, "home", home_poi, "walk", indoor=True))
        return normalize_routine(legs)

    # Adult weekend: staggered Sat Coop/Post/Stockengut (with Sunday fallback), mid-day brunch/lakeside strolls,
    # staggered afternoon outings, and evening dining/sports/joggers/promenade (19:00-22:30).
    wake = rng.randint(480, 615)
    shop_poi = rng.choice(["poi_coop_kilchberg", "poi_coop_kilchberg", "poi_post_kilchberg", "poi_stockengut"])
    shop_transport = "car" if (has_car and rng.random() < 0.55) else ("bike" if (has_bike and rng.random() < 0.25) else "walk")
    sunday_fb = rng.choice(["poi_bakery_dorf", "poi_morfanlage", "poi_kirche", "poi_cf_meyer_haus", "poi_seebad"])
    afternoon_poi = rng.choice(SPORTS_POIS + ["poi_morfanlage", "poi_navillepark", "poi_lindt_plaza", "poi_cf_meyer_haus", "poi_bendlikon_pier"])
    afternoon_act = "sports" if afternoon_poi in SPORTS_POIS else ("dog_walk" if has_dog else "promenade_walk")
    afternoon_mode = "bike" if (has_bike and rng.random() < 0.35) else "walk"

    legs = [
        make_leg(0, wake, "home", home_poi, "walk", indoor=True),
    ]
    t_cur = wake
    if rng.random() < 0.58:
        legs.append(make_leg(
            t_cur, t_cur + 70, "shop_coop" if shop_poi == "poi_coop_kilchberg" else "errand_village",
            shop_poi, shop_transport, indoor=True, days=[6], fallbackPoi=sunday_fb,
        ))
        t_cur += 70
        # 50% pair morning errand with a mid-day outdoor lakeside/bakery stroll (enriches 10:00-14:00)
        if rng.random() < 0.50:
            brunch_start = max(t_cur + 15, rng.randint(660, 765))
            brunch_end = brunch_start + rng.randint(50, 75)
            legs.append(make_leg(t_cur, brunch_start, "home", home_poi, "walk", indoor=True))
            legs.append(make_leg(brunch_start, brunch_end, "dog_walk" if has_dog else "promenade_walk", rng.choice(LAKESIDE_STROLL_POIS + ["poi_bakery_dorf"]), "walk"))
            t_cur = brunch_end
    else:
        # Weekend mid-day outdoor brunch/lakeside/park stroll (10:30-13:45)
        brunch_start = rng.randint(630, 765)
        brunch_end = brunch_start + rng.randint(60, 95)
        legs.append(make_leg(t_cur, brunch_start, "home", home_poi, "walk", indoor=True))
        legs.append(make_leg(brunch_start, brunch_end, "dog_walk" if has_dog else "promenade_walk", rng.choice(LAKESIDE_STROLL_POIS + ["poi_bakery_dorf"]), afternoon_mode))
        t_cur = brunch_end

    # Staggered afternoon outing for ~68% of adults (avoids 100% simultaneous peak at 15:00)
    if rng.random() < 0.68:
        aft_start = max(t_cur + 25, rng.randint(810, 990))
        aft_end = aft_start + rng.randint(75, 115)
        legs.append(make_leg(t_cur, aft_start, "home", home_poi, "walk", indoor=True))
        legs.append(make_leg(aft_start, aft_end, afternoon_act, afternoon_poi, afternoon_mode))
        t_cur = aft_end

    # Evening activity (19:00-22:30): dining with outdoor travel legs, or evening sports/jog/dog walk/lakeside stroll
    eve_roll = rng.random()
    if eve_roll < 0.24:
        dine_poi = rng.choice(DINING_POIS)
        dine_mode = "car" if (has_car and rng.random() < 0.40) else "walk"
        dep_dine = max(t_cur + 20, rng.randint(1125, 1245))  # 18:45..20:45 (returns up to ~22:30)
        dine_dur = rng.randint(70, 95)
        legs.append(make_leg(t_cur, dep_dine, "home", home_poi, "walk", indoor=True))
        legs.append(make_leg(dep_dine, dep_dine + 15, "evening_walk" if dine_mode == "walk" else "evening_drive", dine_poi, dine_mode))
        legs.append(make_leg(dep_dine + 15, dep_dine + 15 + dine_dur, "dining", dine_poi, dine_mode, indoor=True))
        legs.append(make_leg(dep_dine + 15 + dine_dur, dep_dine + 30 + dine_dur, "evening_walk" if dine_mode == "walk" else "evening_drive", home_poi, dine_mode))
        legs.append(make_leg(dep_dine + 30 + dine_dur, 1440, "home", home_poi, "walk", indoor=True))
    elif eve_roll < 0.48:
        eve_start = max(t_cur + 20, rng.randint(1140, 1295))  # 19:00..21:35
        eve_end = min(1360, eve_start + rng.randint(45, 70))
        if rng.random() < 0.40:
            eve_poi = rng.choice(EVENING_SPORTS_POIS)
            eve_act = "sports"
            eve_mode = "bike" if (has_bike and rng.random() < 0.35) else "walk"
        else:
            eve_poi = rng.choice(LAKESIDE_STROLL_POIS)
            eve_act = "dog_walk" if has_dog else "promenade_walk"
            eve_mode = "walk"
        legs.append(make_leg(t_cur, eve_start, "home", home_poi, "walk", indoor=True))
        legs.append(make_leg(eve_start, eve_end, eve_act, eve_poi, eve_mode))
        legs.append(make_leg(eve_end, 1440, "home", home_poi, "walk", indoor=True))
    else:
        legs.append(make_leg(t_cur, 1440, "home", home_poi, "walk", indoor=True))
    return normalize_routine(legs)


def build_weekday_routine(
    rng: random.Random,
    archetype: str,
    home_poi: str,
    nearest_bus_poi: str,
    has_car: bool,
    has_bike: bool,
    has_dog: bool,
    idx_in_group: int,
) -> tuple[list, dict | None, str]:
    """Returns (routine, workplace_dict, role_str)."""

    # Helper for optional evening outdoor activity (19:00-22:30)
    def append_evening_activity(legs: list, t_cur: int, prob_active: float = 0.28) -> None:
        roll = rng.random()
        if t_cur < 1210 and roll < prob_active * 0.35:
            # Evening dining at Chez Fritz / Mönchhof with outdoor travel legs
            dine_poi = rng.choice(DINING_POIS)
            dine_mode = "car" if (has_car and rng.random() < 0.35) else "walk"
            dep = max(t_cur + 15, rng.randint(1140, 1245))
            dur = rng.randint(65, 90)
            legs.append(make_leg(t_cur, dep, "home", home_poi, "walk", indoor=True))
            legs.append(make_leg(dep, dep + 15, "evening_walk" if dine_mode == "walk" else "evening_drive", dine_poi, dine_mode))
            legs.append(make_leg(dep + 15, dep + 15 + dur, "dining", dine_poi, dine_mode, indoor=True))
            legs.append(make_leg(dep + 15 + dur, dep + 30 + dur, "evening_walk" if dine_mode == "walk" else "evening_drive", home_poi, dine_mode))
            legs.append(make_leg(dep + 30 + dur, 1440, "home", home_poi, "walk", indoor=True))
        elif t_cur < 1260 and roll < prob_active:
            # Evening jog, dog walk, sports, or lakeside promenade
            eve_start = max(t_cur + 15, rng.randint(1140, 1295))
            eve_end = min(1360, eve_start + rng.randint(40, 70))
            if rng.random() < 0.42:
                eve_poi = rng.choice(EVENING_SPORTS_POIS)
                eve_act = "sports"
                eve_mode = "bike" if (has_bike and rng.random() < 0.35) else "walk"
            else:
                eve_poi = rng.choice(LAKESIDE_STROLL_POIS)
                eve_act = "dog_walk" if has_dog else "promenade_walk"
                eve_mode = "walk"
            legs.append(make_leg(t_cur, eve_start, "home", home_poi, "walk", indoor=True))
            legs.append(make_leg(eve_start, eve_end, eve_act, eve_poi, eve_mode))
            legs.append(make_leg(eve_end, 1440, "home", home_poi, "walk", indoor=True))
        else:
            legs.append(make_leg(t_cur, 1440, "home", home_poi, "walk", indoor=True))

    # 1. External SBB Rail Commuters (190)
    if archetype == "rail_commuter":
        line = "sbb_s8" if idx_in_group % 2 == 0 else "sbb_s24"
        board_line = f"{line}_north"
        alight_line = f"{line}_south"
        offmap_poi = f"zurich_hb_via_{line}"
        dep_min = rng.randint(405, 515)  # 06:45 .. 08:35
        walk_to_st = rng.randint(10, 18)
        if rng.random() < 0.24:
            # Late commuter returning between 19:00 and 22:15
            ret_min = rng.randint(1140, 1335)
        else:
            ret_min = min(dep_min + rng.randint(560, 630), 1165)
        access_mode = "bike" if (has_bike and rng.random() < 0.25) else "walk"
        legs = [
            make_leg(0, dep_min - walk_to_st, "home", home_poi, "walk", indoor=True),
            make_leg(dep_min - walk_to_st, dep_min, "commute_rail", "poi_bahnhof", access_mode, boardLine=board_line),
            make_leg(dep_min, ret_min, "work", offmap_poi, line, offmap=True),
            make_leg(ret_min, ret_min + walk_to_st, "commute_rail", "poi_bahnhof", line, alightLine=alight_line),
        ]
        t_cur = ret_min + walk_to_st
        # After-work Coop errand or dog walk for earlier returnees
        if t_cur < 1155 and rng.random() < 0.35:
            legs.append(make_leg(t_cur, t_cur + 30, "shop_coop", "poi_coop_kilchberg", "walk", indoor=True))
            t_cur += 30
        elif t_cur < 1140 and has_dog:
            legs.append(make_leg(t_cur, t_cur + 35, "dog_walk", rng.choice(["poi_morfanlage", "poi_navillepark"]), "walk"))
            t_cur += 35
        append_evening_activity(legs, t_cur, prob_active=0.26)
        wp = {"poiId": offmap_poi, "label": f"Zürich HB (via SBB {line.upper().replace('SBB_', '')})", "offmap": True}
        return normalize_routine(legs), wp, rng.choice(RAIL_COMMUTER_ROLES)

    # 2. External ZVV Bus Commuters (90)
    if archetype == "bus_commuter":
        # to Bürkliplatz: the 165 along the lake, the 161 along the Alte Landstrasse
        if nearest_bus_poi == "poi_bus_schulhaus_dorf":
            nearest_bus_poi = "poi_bus_schwelle"
        line = "bus_165" if nearest_bus_poi in ("poi_bus_paradies", "poi_bus_bendlikon", "poi_bus_lindt", "poi_bus_schooren") else "bus_161"
        offmap_poi = f"zurich_buerkliplatz_via_{line.split('_')[1]}"
        dep_min = rng.randint(415, 520)
        walk_m = rng.randint(8, 15)
        if rng.random() < 0.20:
            ret_min = rng.randint(1140, 1305)
        else:
            ret_min = min(dep_min + rng.randint(550, 620), 1165)
        legs = [
            make_leg(0, dep_min - walk_m, "home", home_poi, "walk", indoor=True),
            make_leg(dep_min - walk_m, dep_min, "commute_bus", nearest_bus_poi, "walk", boardLine=line),
            make_leg(dep_min, ret_min, "work", offmap_poi, line, offmap=True),
            make_leg(ret_min, ret_min + walk_m, "commute_bus", nearest_bus_poi, line, alightLine=line),
        ]
        t_cur = ret_min + walk_m
        if t_cur < 1150 and rng.random() < 0.35:
            legs.append(make_leg(t_cur, t_cur + 30, "shop_coop", "poi_coop_kilchberg", "walk", indoor=True))
            t_cur += 30
        append_evening_activity(legs, t_cur, prob_active=0.26)
        wp = {"poiId": offmap_poi, "label": f"Zürich Bürkliplatz (via ZVV {line.split('_')[1]})", "offmap": True}
        return normalize_routine(legs), wp, rng.choice(BUS_COMMUTER_ROLES)

    # 3. External Car Commuters (90)
    if archetype == "car_commuter":
        dep_min = rng.randint(410, 525)
        drive_out = rng.randint(10, 18)
        if rng.random() < 0.20:
            ret_min = rng.randint(1140, 1310)
        else:
            ret_min = min(dep_min + rng.randint(555, 630), 1170)
        exit_poi = rng.choice(["poi_bus_paradies", "poi_bus_schooren", "poi_bus_hornhalden"])
        legs = [
            make_leg(0, dep_min - drive_out, "home", home_poi, "walk", indoor=True),
            make_leg(dep_min - drive_out, dep_min, "commute_car", exit_poi, "car"),
            make_leg(dep_min, ret_min, "work", "zurich_via_car", "car", offmap=True),
            make_leg(ret_min, ret_min + drive_out, "commute_car", exit_poi, "car"),
        ]
        t_cur = ret_min + drive_out
        if t_cur < 1155 and rng.random() < 0.40:
            legs.append(make_leg(t_cur, t_cur + 35, "shop_coop", "poi_coop_kilchberg", "car", indoor=True))
            t_cur += 35
        append_evening_activity(legs, t_cur, prob_active=0.26)
        wp = {"poiId": "zurich_via_car", "label": "Zürich / A3 Corridor (Car)", "offmap": True}
        return normalize_routine(legs), wp, rng.choice(CAR_COMMUTER_ROLES)

    # 4. Local Lindt Workers (60)
    if archetype == "local_worker_lindt":
        shift_type = idx_in_group % 3
        if shift_type == 0:
            s_work, e_work, role = 360, 870, "Chocolatier · Lindt & Sprüngli Production"
        elif shift_type == 1:
            s_work, e_work, role = 480, 1050, "Food Engineer · Lindt & Sprüngli HQ"
        else:
            s_work, e_work, role = 570, 1140, "Museum Host · Lindt Home of Chocolate"
        mode = "car" if (has_car and rng.random() < 0.35) else ("bike" if (has_bike and rng.random() < 0.35) else "walk")
        legs = [
            make_leg(0, s_work - 18, "home", home_poi, "walk", indoor=True),
            make_leg(s_work - 18, s_work, "commute_local", "poi_lindt_plaza", mode),
        ]
        # Outdoor lakeside lunch stroll for ~55% of Lindt workers (enriches 11:30-13:45)
        if rng.random() < 0.55:
            lunch_s = rng.randint(690, 765)
            lunch_e = lunch_s + rng.randint(35, 50)
            legs.append(make_leg(s_work, lunch_s, "work", "poi_lindt_plaza", mode, indoor=True))
            legs.append(make_leg(lunch_s, lunch_e, "promenade_walk", rng.choice(["poi_seebad", "poi_bendlikon_pier", "poi_morfanlage"]), "walk"))
            legs.append(make_leg(lunch_e, e_work, "work", "poi_lindt_plaza", mode, indoor=True))
        else:
            legs.append(make_leg(s_work, e_work, "work", "poi_lindt_plaza", mode, indoor=True))
        legs.append(make_leg(e_work, e_work + 18, "commute_local", home_poi, mode))
        t_cur = e_work + 18
        if t_cur < 1140 and rng.random() < 0.35:
            legs.append(make_leg(t_cur, t_cur + 35, "shop_coop", "poi_coop_kilchberg", "car" if has_car and rng.random() < 0.4 else "walk", indoor=True))
            t_cur += 35
        append_evening_activity(legs, t_cur, prob_active=0.28)
        wp = {"poiId": "poi_lindt_plaza", "label": "Lindt & Sprüngli · Schokoladenplatz 1", "offmap": False}
        return normalize_routine(legs), wp, role

    # 5. Local Sanatorium Shifts (50)
    if archetype == "local_worker_sanatorium":
        shift_type = idx_in_group % 3
        mode = "car" if (has_car and rng.random() < 0.4) else ("bike" if (has_bike and rng.random() < 0.25) else "walk")
        wp = {"poiId": "poi_sanatorium", "label": "Sanatorium Kilchberg", "offmap": False}
        if shift_type == 0:
            # Early shift 07:00 - 15:30
            legs = [
                make_leg(0, 402, "home", home_poi, "walk", indoor=True),
                make_leg(402, 420, "commute_local", "poi_sanatorium", mode),
                make_leg(420, 930, "work", "poi_sanatorium", mode, indoor=True),
                make_leg(930, 948, "commute_local", home_poi, mode),
                make_leg(948, 1000, "shop_coop", "poi_coop_kilchberg", "walk", indoor=True),
            ]
            append_evening_activity(legs, 1000, prob_active=0.35)
            return normalize_routine(legs), wp, "Psychiatric Nurse · Sanatorium Early Shift"
        if shift_type == 1:
            # Late shift 14:30 - 22:30 with staggered mid-day walk (10:00 - 13:30)
            walk_s = rng.randint(600, 750)
            walk_e = walk_s + rng.randint(50, 75)
            legs = [
                make_leg(0, walk_s, "home", home_poi, "walk", indoor=True),
                make_leg(walk_s, walk_e, "dog_walk" if has_dog else "promenade_walk", rng.choice(LAKESIDE_STROLL_POIS + ["poi_bakery_dorf"]), "walk"),
                make_leg(walk_e, 852, "home", home_poi, "walk", indoor=True),
                make_leg(852, 870, "commute_local", "poi_sanatorium", mode),
                make_leg(870, 1350, "work", "poi_sanatorium", mode, indoor=True),
                make_leg(1350, 1368, "commute_local", home_poi, mode),
                make_leg(1368, 1440, "home", home_poi, "walk", indoor=True),
            ]
            return normalize_routine(legs), wp, "Therapist · Sanatorium Late Shift"
        # Night shift 22:00 - 07:00 (split cleanly across 00:00)
        legs = [
            make_leg(0, 420, "work", "poi_sanatorium", mode, indoor=True),
            make_leg(420, 438, "commute_local", home_poi, mode),
            make_leg(438, 1020, "home", home_poi, "walk", indoor=True),
            make_leg(1020, 1080, "shop_coop", "poi_coop_kilchberg", "walk", indoor=True),
        ]
        if rng.random() < 0.45:
            eve_s = rng.randint(1140, 1210)
            eve_e = eve_s + 50
            legs.append(make_leg(1080, eve_s, "home", home_poi, "walk", indoor=True))
            legs.append(make_leg(eve_s, eve_e, "promenade_walk", rng.choice(LAKESIDE_STROLL_POIS), "walk"))
            legs.append(make_leg(eve_e, 1302, "home", home_poi, "walk", indoor=True))
        else:
            legs.append(make_leg(1080, 1302, "home", home_poi, "walk", indoor=True))
        legs.extend([
            make_leg(1302, 1320, "commute_local", "poi_sanatorium", mode),
            make_leg(1320, 1440, "work", "poi_sanatorium", mode, indoor=True),
        ])
        return normalize_routine(legs), wp, "Night Physician · Sanatorium Night Shift"

    # 6. Local Teachers (30)
    if archetype == "local_worker_teacher":
        school_poi = (PRIMAR_SCHOOLS + ["poi_campus_kilchberg"])[idx_in_group % 4]
        mode = "bike" if (has_bike and rng.random() < 0.45) else "walk"
        outdoor_lunch = rng.random() < 0.65
        lunch_poi = rng.choice(["poi_morfanlage", "poi_navillepark", "poi_sulzergut", "poi_bakery_dorf"]) if outdoor_lunch else "poi_bakery_dorf"
        legs = [
            make_leg(0, 445, "home", home_poi, "walk", indoor=True),
            make_leg(445, 465, "commute_local", school_poi, mode),
            make_leg(465, 725, "work", school_poi, mode, indoor=True),
            make_leg(725, 795, "promenade_walk" if outdoor_lunch else "bakery", lunch_poi, "walk", indoor=(not outdoor_lunch)),
            make_leg(795, 990, "work", school_poi, mode, indoor=True),
            make_leg(990, 1010, "commute_local", home_poi, mode),
        ]
        append_evening_activity(legs, 1010, prob_active=0.35)
        wp = {"poiId": school_poi, "label": f"Schule Kilchberg ({school_poi.replace('poi_', '')})", "offmap": False}
        return normalize_routine(legs), wp, "Teacher · Schule Kilchberg"

    # 7. Gemeindehaus Municipal Staff (20)
    if archetype == "local_worker_municipal":
        mode = "bike" if (has_bike and rng.random() < 0.35) else ("car" if has_car and rng.random() < 0.25 else "walk")
        outdoor_lunch = rng.random() < 0.65
        lunch_poi = rng.choice(["poi_morfanlage", "poi_sulzergut", "poi_fountain_kirche", "poi_bakery_dorf"]) if outdoor_lunch else "poi_bakery_dorf"
        legs = [
            make_leg(0, 462, "home", home_poi, "walk", indoor=True),
            make_leg(462, 480, "commute_local", "poi_gemeindehaus", mode),
            make_leg(480, 720, "work", "poi_gemeindehaus", mode, indoor=True),
            make_leg(720, 780, "promenade_walk" if outdoor_lunch else "cafe", lunch_poi, "walk", indoor=(not outdoor_lunch)),
            make_leg(780, 1020, "work", "poi_gemeindehaus", mode, indoor=True),
            make_leg(1020, 1038, "commute_local", home_poi, mode),
        ]
        append_evening_activity(legs, 1038, prob_active=0.35)
        wp = {"poiId": "poi_gemeindehaus", "label": "Gemeindehaus Kilchberg", "offmap": False}
        return normalize_routine(legs), wp, "Municipal Clerk · Gemeindehaus Kilchberg"

    # 8. Local Retail / Hospitality / Farm / Pier (40)
    if archetype == "local_worker_retail":
        venues = [
            ("poi_coop_kilchberg", "Coop Supermarkt Kilchberg", "Retail Associate · Coop Bahnhofstrasse 11", 420, 960),
            ("poi_coop_kilchberg", "Coop Supermarkt Kilchberg", "Store Manager · Coop Bahnhofstrasse 11", 570, 1170),
            ("poi_post_kilchberg", "Post Filiale 8802 & VOI", "Counter Specialist · Post 8802 / VOI", 450, 1020),
            ("poi_bakery_dorf", "Bäckerei & Kafi Dorfplatz", "Baker & Barista · Bäckerei Dorfplatz", 375, 870),
            ("poi_cafe_chez_fritz", "Restaurant Chez Fritz", "Chef & Service · Chez Fritz", 660, 1260),
            ("poi_stockengut", "Stockengut Hofladen", "Organic Farmer · Stockengut", 450, 1050),
            ("poi_bendlikon_pier", "Bendlikon Pier", "Harbor Master · Bendlikon Pier", 510, 1080),
        ]
        v_poi, v_label, v_role, s_w, e_w = venues[idx_in_group % len(venues)]
        mode = "bike" if (has_bike and rng.random() < 0.35) else ("car" if has_car and rng.random() < 0.25 else "walk")
        legs = [
            make_leg(0, s_w - 15, "home", home_poi, "walk", indoor=True),
            make_leg(s_w - 15, s_w, "commute_local", v_poi, mode),
        ]
        # Mid-day outdoor break for daytime retail staff (enriches 11:30-13:45)
        if s_w <= 570 and rng.random() < 0.55:
            brk_s = rng.randint(690, 765)
            brk_e = brk_s + 45
            legs.append(make_leg(s_w, brk_s, "work", v_poi, mode, indoor=True))
            legs.append(make_leg(brk_s, brk_e, "promenade_walk", rng.choice(LAKESIDE_STROLL_POIS), "walk"))
            legs.append(make_leg(brk_e, e_w, "work", v_poi, mode, indoor=True))
        else:
            legs.append(make_leg(s_w, e_w, "work", v_poi, mode, indoor=True))
        legs.append(make_leg(e_w, e_w + 15, "commute_local", home_poi, mode))
        append_evening_activity(legs, e_w + 15, prob_active=0.25)
        wp = {"poiId": v_poi, "label": v_label, "offmap": False}
        return normalize_routine(legs), wp, v_role

    # 9. Swiss Post Postmen & Parcel Drivers (10 -> 2 per POSTAL_SPECS route)
    if archetype == "postal_worker":
        route_id, vehicle_type, role_str = POSTAL_SPECS[idx_in_group % len(POSTAL_SPECS)]
        wp = {"poiId": "poi_post_kilchberg", "label": "Post Filiale 8802 Kilchberg ZH", "offmap": False}
        if vehicle_type == "post_scooter":
            legs = [
                make_leg(0, 420, "home", home_poi, "walk", indoor=True),
                make_leg(420, 435, "commute_local", "poi_post_kilchberg", "walk"),
                make_leg(435, 450, "work", "poi_post_kilchberg", "walk", indoor=True),
                make_leg(
                    450, 720, "postal_round", "poi_post_kilchberg", "post_scooter",
                    postalRouteId=route_id, days=[1, 2, 3, 4, 5, 6], fallbackPoi="poi_morfanlage",
                ),
                make_leg(720, 780, "work", "poi_post_kilchberg", "walk", indoor=True),
                make_leg(780, 795, "commute_local", home_poi, "walk"),
            ]
            append_evening_activity(legs, 795, prob_active=0.30)
        else:
            legs = [
                make_leg(0, 465, "home", home_poi, "walk", indoor=True),
                make_leg(465, 480, "commute_local", "poi_post_kilchberg", "walk"),
                make_leg(480, 510, "work", "poi_post_kilchberg", "walk", indoor=True),
                make_leg(
                    510, 780, "postal_round", "poi_post_kilchberg", "post_van",
                    postalRouteId=route_id, days=[1, 2, 3, 4, 5, 6], fallbackPoi="poi_morfanlage",
                ),
                make_leg(780, 930, "work", "poi_post_kilchberg", "walk", indoor=True),
                make_leg(
                    930, 1020, "postal_round", "poi_post_kilchberg", "post_van",
                    postalRouteId=route_id, days=[1, 2, 3, 4, 5, 6], fallbackPoi="poi_morfanlage",
                ),
                make_leg(1020, 1035, "commute_local", home_poi, "walk"),
                make_leg(1035, 1440, "home", home_poi, "walk", indoor=True),
            ]
        return normalize_routine(legs), wp, role_str

    # 10. Remote / Home-Office Workers (100): staggered mid-day outdoor walks/errands (10:15-14:00) & evening sports/jogs
    if archetype == "remote_worker":
        mid_start = rng.randint(615, 780)  # staggered 10:15..13:00
        mid_end = mid_start + rng.randint(45, 70)
        midday_poi = rng.choice([
            "poi_morfanlage", "poi_seebad", "poi_navillepark", "poi_sulzergut",
            "poi_bendlikon_pier", "poi_bakery_dorf", "poi_coop_kilchberg", "poi_tc_kilchberg",
        ])
        midday_is_indoor = midday_poi == "poi_coop_kilchberg"
        midday_act = (
            "shop_coop" if midday_poi == "poi_coop_kilchberg"
            else ("sports" if midday_poi in SPORTS_POIS else ("dog_walk" if has_dog else "promenade_walk"))
        )
        midday_mode = "car" if (midday_poi == "poi_coop_kilchberg" and has_car and rng.random() < 0.45) else ("bike" if has_bike and rng.random() < 0.35 else "walk")
        legs = [
            make_leg(0, 510, "home", home_poi, "walk", indoor=True),
            make_leg(510, mid_start, "work", home_poi, "walk", indoor=True),
        ]
        if midday_is_indoor:
            legs.append(make_leg(mid_start, mid_start + 12, "errand_walk" if midday_mode != "car" else "errand_drive", midday_poi, midday_mode))
            legs.append(make_leg(mid_start + 12, mid_end - 12, midday_act, midday_poi, midday_mode, indoor=True))
            legs.append(make_leg(mid_end - 12, mid_end, "errand_walk" if midday_mode != "car" else "errand_drive", home_poi, midday_mode))
        else:
            legs.append(make_leg(mid_start, mid_end, midday_act, midday_poi, midday_mode))
        legs.append(make_leg(mid_end, 1050, "work", home_poi, "walk", indoor=True))

        # Stagger evening activity: ~50% early evening (17:30-19:00), ~50% late evening (19:00-21:50)
        if rng.random() < 0.50:
            eve_poi = rng.choice(SPORTS_POIS + ["poi_morfanlage", "poi_sulzergut"])
            eve_act = "sports" if eve_poi in SPORTS_POIS else ("dog_walk" if has_dog else "promenade_walk")
            legs.append(make_leg(1050, 1140, eve_act, eve_poi, "bike" if has_bike and rng.random() < 0.4 else "walk"))
            legs.append(make_leg(1140, 1440, "home", home_poi, "walk", indoor=True))
        else:
            append_evening_activity(legs, 1050, prob_active=0.80)
        wp = {"poiId": home_poi, "label": "Home Office · Kilchberg", "offmap": False}
        return normalize_routine(legs), wp, rng.choice(REMOTE_ROLES)

    # 11. Kindergarten (30): 08:15–11:50 (495..710)
    if archetype == "kindergarten":
        school_poi = PRIMAR_SCHOOLS[idx_in_group % len(PRIMAR_SCHOOLS)]
        park_poi = rng.choice(["poi_navillepark", "poi_morfanlage", "poi_sulzergut"])
        legs = [
            make_leg(0, 480, "home", home_poi, "walk", indoor=True),
            make_leg(480, 495, "commute_school", school_poi, "walk"),
            make_leg(495, 710, "school", school_poi, "walk", indoor=True),
            make_leg(710, 725, "commute_school", home_poi, "walk"),
            make_leg(725, 900, "home", home_poi, "walk", indoor=True),
            make_leg(900, 990, "promenade_walk", park_poi, "walk"),
            make_leg(990, 1440, "home", home_poi, "walk", indoor=True),
        ]
        wp = {"poiId": school_poi, "label": "Kindergarten Kilchberg", "offmap": False}
        return normalize_routine(legs), wp, "Kindergarten Pupil · Schule Kilchberg"

    # 12. Primarschule (90): 08:15–11:50, lunch 11:50–13:30, afternoon 13:30–15:15 on days [1,2,4,5], Wed free -> fallbackPoi!
    if archetype == "primarschule":
        school_poi = PRIMAR_SCHOOLS[idx_in_group % len(PRIMAR_SCHOOLS)]
        wed_fb = rng.choice(["poi_sportplatz_hochweid", "poi_seebad", "poi_hallenbad_hochweid", "poi_morfanlage", "poi_navillepark"])
        mode = "bike" if (has_bike and rng.random() < 0.35) else "walk"
        legs = [
            make_leg(0, 480, "home", home_poi, "walk", indoor=True),
            make_leg(480, 495, "commute_school", school_poi, mode),
            make_leg(495, 710, "school", school_poi, mode, indoor=True),
            make_leg(710, 725, "commute_school", home_poi, mode),
            make_leg(725, 795, "home", home_poi, "walk", indoor=True),
            make_leg(795, 810, "commute_school", school_poi, mode, days=[1, 2, 4, 5], fallbackPoi=wed_fb),
            make_leg(810, 915, "school", school_poi, mode, indoor=True, days=[1, 2, 4, 5], fallbackPoi=wed_fb),
            make_leg(915, 930, "commute_school", home_poi, mode),
            make_leg(930, 1020, "sports", rng.choice(["poi_sportplatz_hochweid", "poi_seebad", "poi_tc_kilchberg"]), mode),
            make_leg(1020, 1440, "home", home_poi, "walk", indoor=True),
        ]
        wp = {"poiId": school_poi, "label": "Primarschule Kilchberg", "offmap": False}
        return normalize_routine(legs), wp, "Primary Pupil · Schule Kilchberg"

    # 13. Sekundarschule (60): Campus Kilchberg 07:45–12:00 (465..720) & 13:30–16:00 (810..960)
    if archetype == "sekundarschule":
        mode = "bike" if (has_bike and rng.random() < 0.55) else "walk"
        eve_sport = rng.choice(["poi_sportplatz_hochweid", "poi_tc_kilchberg", "poi_hallenbad_hochweid", "poi_seebad"])
        legs = [
            make_leg(0, 445, "home", home_poi, "walk", indoor=True),
            make_leg(445, 465, "commute_school", "poi_campus_kilchberg", mode),
            make_leg(465, 720, "school", "poi_campus_kilchberg", mode, indoor=True),
            make_leg(720, 790, "home", home_poi, mode, indoor=True),
            make_leg(790, 810, "commute_school", "poi_campus_kilchberg", mode),
            make_leg(810, 960, "school", "poi_campus_kilchberg", mode, indoor=True),
            make_leg(960, 980, "commute_school", home_poi, mode),
            make_leg(980, 1080, "sports", eve_sport, mode),
        ]
        if rng.random() < 0.25:
            tr_start = rng.randint(1140, 1185)
            tr_end = tr_start + 60
            legs.append(make_leg(1080, tr_start, "home", home_poi, "walk", indoor=True))
            legs.append(make_leg(tr_start, tr_end, "sports", rng.choice(EVENING_SPORTS_POIS), mode))
            legs.append(make_leg(tr_end, 1440, "home", home_poi, "walk", indoor=True))
        else:
            legs.append(make_leg(1080, 1440, "home", home_poi, "walk", indoor=True))
        wp = {"poiId": "poi_campus_kilchberg", "label": "Campus Kilchberg (Sekundarschule)", "offmap": False}
        return normalize_routine(legs), wp, "Secondary Student · Campus Kilchberg"

    # 14. Retirees / Seniors (140): staggered mid-day walks & Coop/bakery errands (10:00-14:00) + evening strolls
    wake = rng.randint(450, 540)
    shop_mode = "car" if (has_car and rng.random() < 0.30) else "walk"
    morning_park = rng.choice(LAKESIDE_STROLL_POIS + ["poi_cf_meyer_haus"])
    afternoon_poi = rng.choice(["poi_cf_meyer_haus", "poi_bakery_dorf", "poi_morfanlage", "poi_sulzergut", "poi_cafe_chez_fritz"])

    if idx_in_group % 2 == 0:
        # Staggered mid-day outdoor park/lakeside walk (10:00-13:30) + earlier Coop
        shop_start = rng.randint(540, 615)
        shop_end = shop_start + rng.randint(40, 60)
        walk_start = max(shop_end + 15, rng.randint(615, 765))
        walk_end = walk_start + rng.randint(55, 85)
        aft_start = max(walk_end + 30, rng.randint(855, 960))
        aft_end = aft_start + rng.randint(65, 95)
        legs = [
            make_leg(0, shop_start, "home", home_poi, "walk", indoor=True),
            make_leg(shop_start, shop_end, "shop_coop", "poi_coop_kilchberg", shop_mode, indoor=True),
            make_leg(shop_end, walk_start, "home", home_poi, "walk", indoor=True),
            make_leg(walk_start, walk_end, "dog_walk" if has_dog else "promenade_walk", morning_park, "walk"),
            make_leg(walk_end, aft_start, "home", home_poi, "walk", indoor=True),
            make_leg(aft_start, aft_end, "cafe" if afternoon_poi in ("poi_bakery_dorf", "poi_cafe_chez_fritz") else "promenade_walk", afternoon_poi, "walk"),
        ]
    else:
        # Morning walk + staggered mid-day Coop/bakery + mid-day park stroll
        walk_end = rng.randint(600, 690)
        shop_start = walk_end
        shop_end = shop_start + rng.randint(40, 60)
        aft_start = rng.randint(765, 915)  # 12:45..15:15
        if aft_start < shop_end + 20:
            aft_start = shop_end + 20
        aft_end = aft_start + rng.randint(75, 110)
        legs = [
            make_leg(0, wake, "home", home_poi, "walk", indoor=True),
            make_leg(wake, walk_end, "dog_walk" if has_dog else "promenade_walk", morning_park, "walk"),
            make_leg(shop_start, shop_end, "shop_coop", "poi_coop_kilchberg", shop_mode, indoor=True),
            make_leg(shop_end, aft_start, "home", home_poi, "walk", indoor=True),
            make_leg(aft_start, aft_end, "cafe" if afternoon_poi in ("poi_bakery_dorf", "poi_cafe_chez_fritz") else "promenade_walk", afternoon_poi, "walk"),
        ]
    if rng.random() < 0.22:
        eve_start = max(aft_end + 30, rng.randint(1140, 1215))
        eve_end = eve_start + rng.randint(45, 65)
        legs.append(make_leg(aft_end, eve_start, "home", home_poi, "walk", indoor=True))
        legs.append(make_leg(eve_start, eve_end, "dog_walk" if has_dog else "promenade_walk", rng.choice(LAKESIDE_STROLL_POIS), "walk"))
        legs.append(make_leg(eve_end, 1440, "home", home_poi, "walk", indoor=True))
    else:
        legs.append(make_leg(aft_end, 1440, "home", home_poi, "walk", indoor=True))
    return normalize_routine(legs), None, "Retiree · Kilchberg Resident"


def generate():
    rng = random.Random(SEED)

    interactive = json.loads(INTERACTIVE_PATH.read_text(encoding="utf-8"))
    animations = json.loads(ANIMATIONS_PATH.read_text(encoding="utf-8"))
    places = json.loads(PLACES_PATH.read_text(encoding="utf-8"))

    anim_pois = animations["network"]["pois"]
    place_list = places["places"]

    valid_pois = {p["id"] for p in anim_pois} | {p["id"] for p in place_list}
    res_pois = [p for p in anim_pois if p["id"].startswith("poi_res_")]
    bus_pois = [p for p in anim_pois if p["kind"] == "bus_stop"]

    # Group residential buildings by neighborhood
    by_nb: dict[str, list[dict]] = {}
    for b in interactive["buildings"]:
        if b.get("type") != "Gebaeude Einzelhaus":
            continue
        if b.get("id") in EXCLUDED_BUILDING_IDS:
            continue
        nb = b.get("nb") or "Schwelle"
        by_nb.setdefault(nb, []).append(b)

    for nb in by_nb:
        by_nb[nb].sort(key=lambda x: x["id"])

    nb_counts = allocate_neighborhood_counts(by_nb, CITIZEN_COUNT)

    # Pre-assign 1,000 residential home slots across all 14 neighborhoods
    home_slots = []
    for nb in sorted(nb_counts.keys()):
        bldgs = by_nb[nb]
        cnt = nb_counts[nb]
        # Deterministic sampling across available residential buildings in neighborhood
        shuffled = list(bldgs)
        rng.shuffle(shuffled)
        for i in range(cnt):
            b = shuffled[i % len(shuffled)]
            nearest_res = min(res_pois, key=lambda p: dist2_uv(b["u"], b["v"], p["u"], p["v"]))
            nearest_bus = min(bus_pois, key=lambda p: dist2_uv(b["u"], b["v"], p["u"], p["v"]))
            home_slots.append({
                "buildingId": b["id"],
                "addr": b.get("addr") or f"{nb} {b['id']}",
                "neighborhood": nb,
                "poiId": nearest_res["id"],
                "uv": [round(float(b["u"]), 5), round(float(b["v"]), 5)],
                "_nearestBusPoi": nearest_bus["id"],
            })

    rng.shuffle(home_slots)

    # Exact demographic blueprint summing to 1,000
    blueprint = (
        [("rail_commuter", "adult")] * 190
        + [("bus_commuter", "adult")] * 90
        + [("car_commuter", "adult")] * 90
        + [("local_worker_lindt", "adult")] * 60
        + [("local_worker_sanatorium", "adult")] * 50
        + [("local_worker_teacher", "adult")] * 30
        + [("local_worker_municipal", "adult")] * 20
        + [("local_worker_retail", "adult")] * 40
        + [("postal_worker", "adult")] * 10
        + [("remote_worker", "adult")] * 100
        + [("kindergarten", "child")] * 30
        + [("primarschule", "child")] * 90
        + [("sekundarschule", "teen")] * 60
        + [("retiree", "senior")] * 140
    )
    assert len(blueprint) == CITIZEN_COUNT

    group_counters: dict[str, int] = {}
    used_ids: set[str] = set()
    building_hh: dict[int, str] = {}
    hh_seq = 1
    citizens = []

    for idx, (archetype, age_group) in enumerate(blueprint):
        slot = home_slots[idx]
        g_idx = group_counters.get(archetype, 0)
        group_counters[archetype] = g_idx + 1

        is_female = (idx % 2 == 0)
        first = rng.choice(FIRST_NAMES_F if is_female else FIRST_NAMES_M)
        last = rng.choice(LAST_NAMES)
        full_name = f"{first} {last}"

        cid = f"cit_{idx + 1:04d}_{slugify(first)}_{slugify(last)}"
        while cid in used_ids:
            cid = f"{cid}_{idx + 1}"
        used_ids.add(cid)

        bid = slot["buildingId"]
        if bid not in building_hh:
            building_hh[bid] = f"hh_{hh_seq:04d}"
            hh_seq += 1
        household_id = building_hh[bid]

        if archetype == "kindergarten":
            age = rng.randint(4, 6)
        elif archetype == "primarschule":
            age = rng.randint(7, 12)
        elif archetype == "sekundarschule":
            age = rng.randint(13, 16)
        elif age_group == "senior":
            age = rng.randint(66, 86)
        else:
            age = rng.randint(24, 64)

        # Mobility
        if age_group in ("child", "teen"):
            has_car = False
            car_color = None
            has_bike = age >= 7 and rng.random() < 0.72
            transit_pass = "ZVV_Junior" if age >= 12 else "None"
        elif archetype == "car_commuter":
            has_car = True
            car_color = rng.choice(CAR_COLORS)
            has_bike = rng.random() < 0.55
            transit_pass = "Halbtax"
        elif age_group == "senior":
            has_car = rng.random() < 0.45
            car_color = rng.choice(CAR_COLORS) if has_car else None
            has_bike = rng.random() < 0.30
            transit_pass = rng.choice(["ZVV_GA", "Halbtax", "ZVV_Abo"])
        else:
            has_car = rng.random() < 0.62
            car_color = rng.choice(CAR_COLORS) if has_car else None
            has_bike = rng.random() < 0.65
            transit_pass = "ZVV_GA" if archetype == "rail_commuter" else rng.choice(["ZVV_Abo", "Halbtax", "ZVV_GA"])

        has_dog = (age_group in ("adult", "senior") and archetype != "postal_worker" and rng.random() < 0.16)

        # Appearance
        if archetype == "postal_worker":
            coat = "#ffcc00"
            pants = "#1e293b"
            uniform = "swiss_post"
            hat = "#1e293b"
            bag = "#facc15"
        elif archetype == "local_worker_sanatorium":
            coat = "#f8fafc"
            pants = "#334155"
            uniform = "medical"
            hat = None
            bag = rng.choice(BAG_COLORS)
        elif age_group in ("child", "teen"):
            coat = rng.choice(KIDS_COAT_COLORS)
            pants = rng.choice(PANTS_COLORS)
            uniform = None
            hat = rng.choice(["#dc2626", "#2563eb", None, None])
            bag = rng.choice(KIDS_COAT_COLORS)
        else:
            coat = rng.choice(COAT_COLORS)
            pants = rng.choice(PANTS_COLORS)
            uniform = None
            hat = rng.choice(["#334155", "#78350f", None, None, None])
            bag = rng.choice(BAG_COLORS) if rng.random() < 0.70 else None

        hair = rng.choice(SENIOR_HAIR_COLORS if age_group == "senior" else HAIR_COLORS)
        dog_color = rng.choice(DOG_COLORS) if has_dog else None

        routine, workplace, role_str = build_weekday_routine(
            rng=rng,
            archetype=archetype,
            home_poi=slot["poiId"],
            nearest_bus_poi=slot["_nearestBusPoi"],
            has_car=has_car,
            has_bike=has_bike,
            has_dog=has_dog,
            idx_in_group=g_idx,
        )

        postal_route_id = None
        postal_vehicle = None
        if archetype == "postal_worker":
            postal_route_id, postal_vehicle, _ = POSTAL_SPECS[g_idx % len(POSTAL_SPECS)]

        weekend_routine = build_weekend_routine(
            rng=rng,
            home_poi=slot["poiId"],
            has_car=has_car,
            has_bike=has_bike,
            age_group=age_group,
            archetype=archetype,
            has_dog=has_dog,
            postal_route_id=postal_route_id,
            postal_vehicle=postal_vehicle,
        )

        citizen = {
            "id": cid,
            "name": full_name,
            "age": age,
            "ageGroup": age_group,
            "householdId": household_id,
            "archetype": archetype,
            "role": role_str,
            "home": {
                "buildingId": slot["buildingId"],
                "addr": slot["addr"],
                "neighborhood": slot["neighborhood"],
                "poiId": slot["poiId"],
                "uv": slot["uv"],
            },
            "workplace": workplace,
            "mobility": {
                "hasCar": has_car,
                "carColor": car_color,
                "hasBike": has_bike,
                "transitPass": transit_pass,
            },
            "appearance": {
                "coat": coat,
                "pants": pants,
                "hair": hair,
                "bag": bag,
                "hat": hat,
                "dog": dog_color,
                "uniform": uniform,
            },
            "routine": routine,
            "weekendRoutine": weekend_routine,
        }
        citizens.append(citizen)

    # Self-validation before writing
    assert len(citizens) == CITIZEN_COUNT
    assert len({c["id"] for c in citizens}) == CITIZEN_COUNT
    nbs_seen = {c["home"]["neighborhood"] for c in citizens}
    assert len(nbs_seen) == 14, f"Expected 14 neighborhoods, got {len(nbs_seen)}"

    for c in citizens:
        assert c["home"]["buildingId"] not in EXCLUDED_BUILDING_IDS
        assert c["home"]["poiId"] in valid_pois
        for rname in ("routine", "weekendRoutine"):
            legs = c[rname]
            assert legs[0]["startMin"] == 0 and legs[-1]["endMin"] == 1440
            for i, leg in enumerate(legs):
                assert leg["startMin"] < leg["endMin"]
                if i > 0:
                    assert legs[i - 1]["endMin"] == leg["startMin"]
                if not leg.get("offmap"):
                    assert leg["targetPoi"] in valid_pois, f"Unknown targetPoi {leg['targetPoi']}"
                if "fallbackPoi" in leg:
                    assert leg["fallbackPoi"] in valid_pois, f"Unknown fallbackPoi {leg['fallbackPoi']}"
                if rname == "weekendRoutine" and leg["targetPoi"] in SUNDAY_CLOSED_POIS:
                    assert leg.get("days") == [6], f"Sunday-closed POI {leg['targetPoi']} missing days:[6]"
                    assert leg.get("fallbackPoi") not in SUNDAY_CLOSED_POIS

    payload = {
        "schemaVersion": "1.0.0",
        "municipality": "Kilchberg ZH",
        "timezone": "Europe/Zurich",
        "seed": SEED,
        "citizenCount": len(citizens),
        "citizens": citizens,
    }

    OUT_PATH.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    size_kb = OUT_PATH.stat().st_size / 1024.0
    print(f"Generated {len(citizens)} Kilchberg citizens -> {OUT_PATH} ({size_kb:.1f} KB, 14 neighborhoods)")


if __name__ == "__main__":
    generate()
