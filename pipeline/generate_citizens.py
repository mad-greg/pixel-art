"""The people of the diorama: 2,000 residents of Kilchberg, and those who come in to work: python -m pipeline.generate_citizens

Kilchberg has 9,528 residents. The diorama has 2,000 of them, so everything about them is divided by the same 4.764: how many people there are of every
age, how many work in Zürich, in Zug or here, how many come in from Horgen or Adliswil, how many cars there are, how many children go to school.
The figures are official (data/population_kilchberg.json); the people are not: every name, family, job and habit is invented. They live in households of the
real sizes. To keep the parts of the commune as big as they are, every household draws a flat of the building register, but only the part is kept
(quarters.py): nobody has an address, and the file has none.

What somebody does on a certain day is not written here. It follows from who they are, in docs/js/town/days.js.
"""

from __future__ import annotations

import collections
import json
import random
import re
from pathlib import Path

from .config import DOCS_DIR
from .quarters import houses
from .resident_names import Names

HERE = Path(__file__).resolve().parent / "data"
OUT = DOCS_DIR / "data" / "kilchberg_citizens.json"
SEED = 88022000
YEAR = 2026
TOTAL = 2000
CARE_HOME = "Stockenstrasse 124"
SENIOR_FLATS = ("Stockenstrasse 130", "Dorfstrasse 80", "Dorfstrasse 82")           # flats for the elderly
OWN_SCENE = (2684137, 1241135)                                                       # the house at this place has its own scene, with its own people
WELL_KNOWN = {"Martin Suter", "Urs Fischer", "Gottfried Keller", "Urs Meier", "Daniel Koch", "Roger Schmid", "Thomas Meyer", "Peter Weber", "Max Huber"}


class One(dict):
    """A person or a household: two of them are never the same, however alike they are."""

    __eq__ = object.__eq__
    __hash__ = object.__hash__


def shares(counts, total):
    """Whole numbers in the proportion of `counts` that add up to `total` (largest remainder)."""
    s = sum(counts.values())
    exact = {k: v * total / s for k, v in counts.items()}
    out = {k: int(v) for k, v in exact.items()}
    for k in sorted(exact, key=lambda k: (out[k] - exact[k], str(k)))[: total - sum(out.values())]:
        out[k] += 1
    return out


# ---- work -----------------------------------------------------------------------------------------------------------------------------------
# field: (share among the residents who work elsewhere, home office share, way of working, titles)
FIELDS = {
    "finance": (20, 0.73, "office", "Client adviser at a bank|Risk analyst|Asset manager|Insurance underwriter|Accountant|Actuary|Compliance officer|Fund controller|Reinsurance broker"),
    "consulting": (12, 0.60, "office", "Management consultant|Lawyer|Tax adviser|Notary clerk|Paralegal|Auditor|Patent attorney"),
    "it": (11, 0.82, "office", "Software engineer|Data scientist|IT project manager|System administrator|UX designer|Security engineer|Product manager"),
    "health": (10, 0.05, "shift", "Nurse|Doctor|Physiotherapist|Medical assistant|Pharmacist|Midwife|Radiographer|Dentist"),
    "education": (9, 0.35, "teach", "Secondary school teacher|University lecturer|Researcher|Kindergarten teacher|Special needs teacher|Librarian"),
    "trade": (10, 0.25, "shop", "Shop manager|Sales assistant|Buyer|Bookseller|Optician|Pharmacy assistant"),
    "industry": (9, 0.35, "office", "Mechanical engineer|Chemist|Quality manager|Laboratory technician|Production planner|Food technologist"),
    "office": (8, 0.45, "office", "Office manager|HR specialist|Personal assistant|Logistics planner|Marketing manager|Event manager"),
    "public": (4, 0.45, "office", "Town planner|Social worker|Civil servant|Court clerk"),
    "media": (5, 0.55, "office", "Journalist|Graphic designer|Architect|Film editor|Musician|Museum curator|Interior designer"),
    "hospitality": (3, 0.0, "host", "Cook|Waiter|Hotel receptionist|Bar manager"),
    "building": (5, 0.0, "early", "Electrician|Carpenter|Painter|Site manager|Gardener|Plumber"),
    "transport": (4, 0.05, "shift", "Train driver|Flight attendant|Pilot|Ground staff|Tram driver"),
}
LEANS = {"Kloten": "transport", "Opfikon": "it", "Zug": "finance", "Baar": "industry", "Rüschlikon": "finance", "Schlieren": "industry", "Freienbach": "finance", "Wollerau": "finance",
         "Dübendorf": "industry", "Risch": "industry", "Adliswil": "office", "Wallisellen": "trade", "Dietikon": "trade", "Spreitenbach": "trade"}
APPRENTICE = "Commercial apprentice|IT apprentice|Apprentice cook|Apprentice electrician|Apprentice nurse|Apprentice carpenter|Apprentice draughtsman|Apprentice in retail"

# who works in Kilchberg itself: place, how many of every 788, way of working, titles. The two large ones and the schools are known, the rest is estimated.
HERE_JOBS = [
    ("@Seestrasse 204", 118, "shift2", "Chocolatier|Machine operator|Packer|Production planner|Food technologist|Mechanic|Laboratory technician|Warehouse worker"),
    ("@Seestrasse 204", 72, "office", "Brand manager|Accountant|Buyer|HR specialist|Product developer|Sales manager|Logistics planner"),
    ("poi_lindt_plaza", 32, "shop7", "Museum guide|Chocolatier in the workshop|Shop assistant|Barista|Visitor service"),
    ("poi_sanatorium", 60, "shift", "Psychiatric nurse|Doctor|Care assistant|Occupational therapist"),
    ("poi_sanatorium", 24, "office", "Psychologist|Medical secretary|Clinic cook|Administrator|Art therapist"),
    ("@Stockenstrasse 124", 23, "shift", "Nurse|Care assistant|Kitchen assistant|Activity therapist|Head of care"),
    ("poi_schulhaus_dorf", 11, "teach", "Primary school teacher|Teaching assistant|Speech therapist"),
    ("poi_schulhaus_alte_landstr", 9, "teach", "Primary school teacher|Music teacher|Head teacher"),
    ("@Brunnenmoosstrasse 15", 10, "teach", "Kindergarten teacher|After-school carer|Special needs teacher"),
    ("poi_gemeindehaus", 13, "office", "Clerk at the residents' office|Building inspector|Finance clerk|Social worker|Commune secretary"),
    ("@Alte Landstrasse 166.1", 6, "early", "Road maintenance worker|Commune gardener|Caretaker"),
    ("poi_coop_kilchberg", 9, "shop", "Cashier|Fresh food assistant|Shop manager|Shelf stacker"),
    ("poi_post_kilchberg", 5, "shop", "Post office clerk|Shop assistant"),
    ("poi_bakery_dorf", 4, "bake", "Baker|Pastry cook|Bakery assistant"),
    ("poi_cafe_chez_fritz", 4, "host", "Waiter|Cook"),
    ("@Alte Landstrasse 98", 4, "host", "Cook|Waiter|Innkeeper"),
    ("@Alte Landstrasse 140", 3, "host", "Pizza baker|Waiter"),
    ("@Seestrasse 30", 3, "host", "Cook|Waiter"),
    ("@Bahnhofstrasse 15", 3, "host", "Cook|Waiter"),
    ("poi_hallenbad_hochweid", 4, "shop7", "Pool attendant|Swimming teacher|Cashier"),
    ("poi_stockengut", 3, "early", "Farmer|Farm hand"),
    ("poi_kirche", 2, "office", "Pastor|Sexton"),
    ("@Böndlerstrasse 29", 5, "nursery", "Nursery teacher|Nursery assistant"),
    ("@Stockenstrasse 75", 4, "nursery", "Nursery teacher|Nursery assistant"),
    ("trades", 158, "office", "Fiduciary|Architect|Estate agent|Medical assistant|Dentist|Physiotherapist|Hairdresser|Optician|Insurance adviser|Garage mechanic|Goldsmith|Lawyer|Vet|Pharmacist"),
    ("rounds", 118, "rounds", "Cleaner|Gardener|Community nurse|Electrician|Painter|Plumber|Parquet layer|Chimney sweep|Window cleaner|Private carer"),
    ("site", 48, "early", "Bricklayer|Scaffolder|Crane operator|Site manager|Roofer|Excavator driver"),
    ("home", 33, "home", "Translator|Freelance designer|Coach|Independent consultant|Potter|Piano teacher|Freelance journalist|Osteopath|Childminder"),
]
HERE_AT = ("poi_", "@", "~", "rounds")                                  # what begins like this is in Kilchberg
SITES = ["Dorfstrasse 143", "Seestrasse 148", "Böndlerstrasse 46", "Grütstrasse 55", "Stockenstrasse 153", "Schützenmattstrasse 14"]


def days_of(rng, load, way):
    """The working days of a week as digits, Monday 1 to Sunday 7."""
    n = {100: 5, 90: 5, 80: 4, 60: 3, 50: 3, 40: 2, 20: 1}[load]
    if way in ("shift", "host", "shop7"):
        return n                                                        # another roster every week
    if way == "shop":
        off = rng.choice([1, 2, 3, 4]) if n == 5 else None
        return "".join(str(d) for d in (1, 2, 3, 4, 5, 6) if d != off)[:6] if n == 5 else "".join(str(d) for d in sorted(rng.sample([1, 2, 3, 4, 5, 6], n)))
    if n >= 5:
        return "12345"
    if n == 4:
        return "12345".replace(rng.choices("12345", [2, 1, 4, 1, 5])[0], "")
    return "".join(sorted(rng.sample("12345", n)))


def hours_of(rng, way, load, title):
    """Beginning and end of an ordinary working day in minutes; for those who take turns the days module knows the turns."""
    if way in ("office", "home"):
        s = rng.choices([450, 480, 495, 510, 525, 540, 555], [10, 22, 16, 20, 12, 14, 6])[0]
        return s, s + rng.choice([495, 510, 525, 540, 555, 570, 600] if load == 100 else [450, 480, 495, 510])
    if way == "teach":
        return rng.choice([455, 460, 465]), rng.choice([960, 975, 990, 1010])
    if way in ("early", "rounds"):
        return rng.choice([405, 420, 420, 435, 450]), rng.choice([960, 975, 990, 1005])
    if way == "bake":
        return 255, 750
    return 0, 0


BY_DAY = {"Dentist", "Physiotherapist", "Medical assistant", "Pharmacist", "Occupational therapist", "Activity therapist", "Head of care", "Production planner", "Food technologist"}


DEGREE = re.compile(r"Vet$|Lawyer|Doctor|Dentist|Psychologist|Pharmacist|Architect|Physiotherapist|Patent|Auditor|Actuary|Tax adviser|lecturer|Researcher|curator|scientist|teacher$|Teacher|Pastor|consultant|Consultant|therapist|Osteopath|Speech|Town planner|Chemist|Head |engineer|Translator|Coach|Journalist|journalist|Commune secretary|Building inspector")
GROWN = re.compile(r"manager|Manager|adviser|Fiduciary|Estate agent|specialist|controller|planner|underwriter|broker|analyst|Notary|officer|Goldsmith|Innkeeper|Crane operator|Pilot|Train driver|Tram driver|Midwife|Nurse$|nurse$|technologist|developer|Product|Librarian|Caretaker|Optician|Accountant|Radiographer|Social worker|Civil servant|designer|editor|administrator|Paralegal")


def of_age(p):
    """Nobody is a vet at eighteen: whoever is too young for a profession does what the young ones do at the same place."""
    j = p.get("job")
    if not j:
        return
    t, way = j["title"], j["way"]
    if p["does"] == "apprentice":
        if "pprentice" not in t:
            j["title"] = {"shift2": "Apprentice mechanic", "shift": "Apprentice nurse", "early": "Apprentice bricklayer", "rounds": "Apprentice electrician", "shop": "Apprentice in retail", "host": "Apprentice cook"}.get(way, "Commercial apprentice")
            if way in ("shift", "shift2", "host", "shop"):
                j["way"], j["days"], j["start"], j["end"] = "early", "12345", 435, 990          # no late turns at sixteen
    elif (p["age"] < 26 and DEGREE.search(t)) or (p["age"] < 24 and GROWN.search(t)):
        j["title"] = ("Veterinary assistant" if t == "Vet" else "Practice assistant" if t in ("Dentist", "Physiotherapist", "Optician") and way == "office" else
                      {"shift": "Care assistant" if j["at"] != "Zürich" else "Trainee nurse", "shift2": "Machine operator", "early": "Bricklayer" if t in ("Site manager", "Crane operator") else "Handyman", "shop": "Sales assistant",
                       "teach": "Classroom assistant", "home": "Illustrator", "host": "Waiter", "rounds": "Private carer", "nursery": "Nursery assistant"}.get(way, "Office junior"))


def by_day(p):
    """Not everybody in a hospital or a factory takes turns: a dentist or a planner works in the daytime, Monday to Friday."""
    j = p.get("job")
    if j and j["title"] in BY_DAY and j["way"] in ("shift", "shift2"):
        r = random.Random(f'{p["first"]} {p["family"]} {p["age"]}')
        j["way"], j["days"] = "office", days_of(r, j["load"], "office")
        j["start"], j["end"] = hours_of(r, "office", j["load"], j["title"])


def main():
    rng = random.Random(SEED)
    F = json.loads((HERE / "population_kilchberg.json").read_text(encoding="utf-8"))
    W = json.loads((HERE / "dwellings_kilchberg.json").read_text(encoding="utf-8"))
    real = F["residents"]["total"]
    k = TOTAL / real
    names = Names(rng)
    names.used |= WELL_KNOWN

    # ---- everybody, by the ages, sexes and nationalities of the commune ---------------------------------------------------------------------
    cells = {(key, age): n for key, by in F["residents"]["bySexNationalityAge"].items() for age, n in enumerate(by) if n}
    pool = []
    for (key, age), n in shares(cells, TOTAL).items():
        sex, nat = key.split("_")
        pool += [One(sex=sex, age=age, abroad=nat == "other") for _ in range(n)]
    rng.shuffle(pool)

    def take(cond, cost):
        best = min((p for p in pool if cond(p)), key=cost, default=None)
        if best:
            pool.remove(best)
        return best

    households = []

    def household(kind, members, **more):
        households.append(One(kind=kind, members=members, **more))

    # ---- the care home -----------------------------------------------------------------------------------------------------------------------
    old = sorted((p for p in pool if p["age"] >= 80), key=lambda p: -(p["age"] + rng.uniform(0, 14) + (2 if p["sex"] == "f" else 0)))[: round(F["careHome"]["places"] * k)]
    for p in old:
        pool.remove(p)
        household("care", [p])
    private = round((TOTAL - len(old)) / F["households"]["meanSize"])

    # ---- families: brothers and sisters first, then a mother and a father of a fitting age ----------------------------------------------------
    stays = {18: 0.97, 19: 0.95, 20: 0.9, 21: 0.85, 22: 0.75, 23: 0.65, 24: 0.5, 25: 0.36, 26: 0.25, 27: 0.15, 28: 0.08}
    kids = [p for p in pool if p["age"] < 18 or rng.random() < stays.get(p["age"], 0)]
    for p in kids:
        pool.remove(p)
    kids.sort(key=lambda p: (-p["age"], rng.random()))
    while kids:
        first = kids.pop(rng.randrange(min(len(kids), 40)))
        sibs = [first]
        for _ in range(rng.choices([0, 1, 2, 3], [40, 45, 13, 2])[0]):
            want = sibs[-1]["age"] - rng.choices([1, 2, 3, 4, 5], [8, 34, 32, 17, 9])[0]
            q = min(kids, key=lambda p: (abs(p["age"] - want) + (0.7 if p["abroad"] != first["abroad"] else 0), rng.random()), default=None)
            if q is None or abs(q["age"] - want) > 1.5 or q["age"] < 0:
                break
            kids.remove(q)
            sibs.append(q)
        born = max(21, min(43, round(rng.gauss(32.2, 4.0))))
        near = lambda want: lambda p: abs(p["age"] - want) + (2.2 if p["abroad"] != first["abroad"] else 0) + rng.random() * 0.5
        eldest, youngest = first["age"], sibs[-1]["age"]
        alone = rng.random() < 0.15
        who = [("f" if rng.random() < 0.85 else "m")] if alone else ["f", "m"]
        parents, mother = [], None
        for sex in who:
            want = eldest + born if sex == "f" else (mother["age"] if mother else eldest + born) + rng.gauss(2.3, 3.2)
            q = take(lambda p: p["sex"] == sex and p["age"] >= max(22, eldest + 20) and (sex == "m" or p["age"] <= youngest + 45), near(want))
            if q:
                parents.append(q)
                mother = mother or q
        if not parents:
            q = take(lambda p: p["age"] >= eldest + 20, near(eldest + 33))
            parents = [q]
        household("family" if len(parents) == 2 else "single parent", parents + sibs, kids=len(sibs))

    # ---- couples and people on their own, as many as the average household size asks for --------------------------------------------------------
    left = private - (len(households) - len(old))
    alone = 2 * left - len(pool)
    weight = lambda p: (2.0 if p["age"] < 30 else 1.1 if p["age"] < 45 else 0.95 if p["age"] < 65 else (1.5 if p["sex"] == "f" else 0.7) if p["age"] < 80 else (2.6 if p["sex"] == "f" else 0.8))
    order = sorted(pool, key=lambda p: rng.random() ** (1 / weight(p)), reverse=True)
    surplus = sum(p["sex"] == "f" for p in pool) - sum(p["sex"] == "m" for p in pool)
    single_f = min(len(pool), (alone + surplus) // 2)                      # so that women and men are left in equal numbers
    single = [p for p in order if p["sex"] == "f"][:single_f] + [p for p in order if p["sex"] == "m"][: alone - single_f]
    for p in single:
        pool.remove(p)
        household("one", [p])
    pool.sort(key=lambda p: p["age"])
    pairs = []
    for sex in ("f", "f", "f", "f", "m", "m", "m"):                       # some couples are two women or two men
        like = [p for p in pool if p["sex"] == sex and 27 < p["age"] < 70]
        i = rng.randrange(len(like) - 1)
        pairs.append((like[i], like[i + 1]))
        for p in pairs[-1]:
            pool.remove(p)
    women = sorted((p for p in pool if p["sex"] == "f"), key=lambda p: p["age"] + 2 + rng.gauss(0, 1.8))
    men = sorted((p for p in pool if p["sex"] == "m"), key=lambda p: p["age"] + rng.gauss(0, 1.8))
    for lot in (women, men):                                              # one or two may be left over: they live alone
        while len(lot) > min(len(women), len(men)):
            household("one", [lot.pop(rng.randrange(len(lot)))])
    for p, q in pairs + list(zip(women, men)):
        young = p["age"] < 29 and q["age"] < 29 and rng.random() < 0.4
        household("flat share" if young else "couple", [p, q])

    # ---- flats: as many of the register as there are households, where they are, and of the sizes they have --------------------------------------
    doors = houses()
    there = min(doors.values(), key=lambda b: (b["e"] - OWN_SCENE[0]) ** 2 + (b["n"] - OWN_SCENE[1]) ** 2)
    not_here = {a for a, b in doors.items() if b is there}
    everywhere = [(a, *f) for a, fs in sorted(W["flats"].items()) if a != CARE_HOME and a not in not_here and a in doors for f in fs]
    step = len(everywhere) / (len(households) - len(old))
    start = rng.random() * step
    flats = [everywhere[int(start + i * step)] for i in range(len(households) - len(old))]
    senior = [f for f in flats if f[0].startswith(SENIOR_FLATS)]
    flats = [f for f in flats if f not in senior] if len(set(senior)) == len(senior) else [f for f in flats if not f[0].startswith(SENIOR_FLATS)]
    rest = [h for h in households if h["kind"] != "care"]
    for f in senior:
        h = min((h for h in rest if len(h["members"]) <= (2 if f[1] > 2 else 1) and min(p["age"] for p in h["members"]) >= 66), key=lambda h: abs(max(p["age"] for p in h["members"]) - 82) + 4 * rng.random())
        h["flat"] = f
        rest.remove(h)
    want = lambda h: len(h["members"]) + (0.7 if h.get("kids") else 0) + (0.9 if max(p["age"] for p in h["members"]) > 55 else 0) - (0.8 if max(p["age"] for p in h["members"]) < 32 else 0) + rng.gauss(0, 0.9)
    for h, f in zip(sorted(rest, key=want), sorted(flats, key=lambda f: f[1] + f[2] / 60 + rng.gauss(0, 0.25))):
        h["flat"] = f
    for h in households:
        h.setdefault("flat", (CARE_HOME, 1, 28, rng.randrange(1, 4)))
        h["rich"] = h["flat"][2] / 60 + rng.random()

    # ---- only the part of Kilchberg stays: from here on nobody has an address --------------------------------------------------------------------
    station = doors["Bahnhofstrasse 1"] if "Bahnhofstrasse 1" in doors else {"e": 2683990, "n": 1242050}
    for h in households:
        a, h["rooms"], *_ = h.pop("flat")
        b = doors.get(a, station)
        h["part"], h["toStation"] = b.get("part", "Schwelle"), ((b["e"] - station["e"]) ** 2 + (b["n"] - station["n"]) ** 2) ** 0.5
    rng.shuffle(households)

    # ---- names ---------------------------------------------------------------------------------------------------------------------------------
    for h in households:
        m = h["members"]
        for p in m:
            p["home"] = h
            p["from"] = names.origin() if p["abroad"] else None
        if h.get("kids") or h["kind"] == "couple":
            grown = m[: len(m) - h.get("kids", 0)]
            if len(grown) == 2 and all(p["from"] for p in grown) and rng.random() < 0.7:
                grown[1]["from"] = grown[0]["from"]
            for p in grown:
                p["family"] = names.family(p["from"])
            if len(grown) == 2 and rng.random() < (0.62 if grown[0]["age"] < 50 else 0.85):
                head = next((p for p in grown if p["sex"] == "m"), grown[0])
                for p in grown:
                    p["family"] = head["family"]
            for p in m[len(grown):]:
                p["family"], p["from"] = grown[-1]["family"], grown[-1]["from"]
        else:
            for p in m:
                p["family"] = names.family(p["from"])
        taken = []
        for p in m:
            p["first"] = names.first(p["sex"], p["age"], YEAR, p["family"], p["from"], taken)
            taken.append(p["first"])

    people = [p for h in households for p in h["members"]]

    # ---- what they do: school, study, work, retired ------------------------------------------------------------------------------------------------
    small = lambda p: any(q["age"] < 7 for q in p["home"]["members"])
    for p in people:
        a, r = p["age"], rng.random()
        p["does"], p["job"], p["school"] = None, None, None
        private_school = p["home"]["rich"] > 2.2 and p["abroad"] and r < 0.34 or r < 0.05
        if a < 4 or (a == 4 and r < 0.55):
            p["does"] = "small"
            if a >= 1 or r < 0.4:
                n = rng.choices([0, 2, 3, 4, 5], [34, 24, 22, 12, 8])[0]
                if n:
                    at = rng.choices(["@Böndlerstrasse 29", "@Stockenstrasse 75"], [55, 45])[0]
                    p["school"] = dict(at=next((q["school"]["at"] for q in p["home"]["members"] if q is not p and q.get("does") == "small" and q.get("school")), at), days="".join(sorted(rng.sample("12345", n))))      # with a brother or a sister
        elif a < 6 or (a == 6 and r > 0.55):
            p["does"] = "kindergarten"
            p["school"] = dict(kind="international" if private_school else "public", at="Wädenswil" if private_school else "@Brunnenmoosstrasse 15" if rng.random() < 0.72 else "poi_schulhaus_dorf")
        elif a < 12 or (a == 12 and r < 0.5):
            p["does"] = "primary"
            p["grade"] = max(1, min(6, a - 6 + (1 if r > 0.55 and a < 12 else 0)))
            p["school"] = dict(kind="international" if private_school else "public", at="Wädenswil" if private_school else "poi_schulhaus_dorf" if p["grade"] <= 3 else "poi_schulhaus_alte_landstr", care="".join(d for d in "12345" if rng.random() < 0.58))
        elif a < 16:
            gym = r > 0.60
            p["does"] = "secondary"
            p["school"] = dict(at="Adliswil" if private_school else "Zürich" if gym else "Rüschlikon", kind="international" if private_school else "gymnasium" if gym else "secondary")
        elif a < 20 and r < (0.93 if a < 18 else 0.78 if a == 18 else 0.55):
            if r < 0.44:
                p["does"] = "secondary"
                p["school"] = dict(at="Zürich", kind="gymnasium")
            else:
                p["does"] = "apprentice"
                p["job"] = {}
        elif 19 <= a <= 27 and rng.random() < {19: 0.55, 20: 0.55, 21: 0.52, 22: 0.48, 23: 0.42, 24: 0.32, 25: 0.22, 26: 0.13, 27: 0.08}[a]:
            p["does"] = "student"
            p["school"] = dict(at=rng.choices(["Zürich", "Winterthur", "St. Gallen", "Luzern"], [84, 8, 5, 3])[0], kind="university", days="".join(sorted(rng.sample("12345", rng.choice([3, 4, 4, 5])))))
    rate = lambda p: 0 if p["home"]["kind"] == "care" else (
        0.8 if p["age"] < 25 else 0.92 if p["age"] < 30 else (0.95 if p["sex"] == "m" else 0.80) if p["age"] < 40 else (0.94 if p["sex"] == "m" else 0.85) if p["age"] < 55 else
        (0.88 if p["sex"] == "m" else 0.78) if p["age"] < 60 else (0.68 if p["sex"] == "m" else 0.5) if p["age"] < 65 else (0.24 if p["sex"] == "m" else 0.14) if p["age"] < 70 else 0.08 if p["age"] < 76 else 0)
    chance = lambda p: rate(p) * (0.80 if p["sex"] == "f" and small(p) else 1)
    employed = round(F["commuters"]["employedResidents"] * k)
    sure = [p for p in people if p["does"] == "apprentice"]
    could = [p for p in people if p["does"] is None and p["age"] >= 18 and chance(p) > 0]
    could.sort(key=lambda p: rng.random() ** (1 / (chance(p) / max(0.03, 1 - chance(p)))), reverse=True)
    workers = sure + could[: employed - len(sure)]
    for p in workers:
        p["job"] = {}
        p["does"] = p["does"] or "work"
    for p in people:
        if p["does"] is None:
            p["does"] = "retired" if p["age"] >= 63 else "home" if small(p) or rng.random() < 0.87 else "seeking"

    # ---- where they work: the commuter table of the commune -----------------------------------------------------------------------------------------
    towns = [t for t, n in shares(F["commuters"]["workIn"], len(workers)).items() for _ in range(n)]
    rng.shuffle(towns)
    here = [p for p in sorted(workers, key=lambda p: rng.random() * (0.6 if p["sex"] == "f" and small(p) else 1) * (0.7 if p["does"] == "apprentice" or p["age"] > 60 else 1))][: towns.count("Kilchberg")]
    away = [t for t in towns if t != "Kilchberg"]
    for p in workers:
        p["job"]["at"] = "Kilchberg" if p in here else away.pop()

    def load_of(p):
        a, kids_small = p["age"], small(p)
        if p["does"] == "apprentice":
            return 100
        w = [66, 6, 15, 7, 3, 3] if p["sex"] == "m" else ([12, 4, 30, 34, 12, 8] if kids_small else [44, 5, 22, 17, 7, 5])
        if a > 64:
            w = [15, 5, 15, 25, 25, 15]
        return rng.choices([100, 90, 80, 60, 40, 20], w)[0]

    def set_job(p, title, way, at, load, p_home=0.0):
        s, e = hours_of(rng, way, load, title)
        j = p["job"] = dict(title=title, way=way, at=at, load=load, days=days_of(rng, load, way), start=s, end=e)
        if way in ("office", "teach") and rng.random() < p_home and isinstance(j["days"], str) and len(j["days"]) >= 2:
            n = min(len(j["days"]) - 1, rng.choices([1, 2, 3], [42, 43, 15])[0])
            j["homeDays"] = "".join(sorted(rng.sample(j["days"], n))) if way == "office" else rng.choice(j["days"])

    for p in workers:
        town = p["job"]["at"]
        if town == "Kilchberg":
            continue
        load = load_of(p)
        field = LEANS[town] if town in LEANS and rng.random() < 0.45 else rng.choices(list(FIELDS), [f[0] for f in FIELDS.values()])[0]
        _, home, way, titles = FIELDS[field]
        title = rng.choice(titles.split("|"))
        if title in ("Doctor", "Pilot", "Dentist", "University lecturer", "Lawyer", "Actuary", "Researcher") and p["age"] < 27:
            title = {"Pilot": "Ground staff"}.get(title, "Trainee")
        if p["does"] == "apprentice":
            title, way, home = rng.choice(APPRENTICE.split("|")), "office" if rng.random() < 0.6 else "early", 0
        if way == "shift" and title in ("Physiotherapist", "Medical assistant", "Pharmacist", "Dentist", "Ground staff") and rng.random() < 0.7:
            way = "office"
        set_job(p, title, way, town, load, home)
        if p["does"] == "apprentice":
            p["job"]["school"] = rng.choice(["1", "2", "3", "4", "5", "12", "34"])

    # ---- the jobs in Kilchberg: some for residents, the others for those who come in ------------------------------------------------------------------
    come_in = round(sum(F["commuters"]["comeFrom"].values()) * k)
    posts = []
    for i, n in shares({i: j[1] for i, j in enumerate(HERE_JOBS)}, come_in + len(here)).items():
        place, _, way, titles = HERE_JOBS[i]
        posts += [(place, way, t) for t in (titles.split("|") * (n // len(titles.split("|")) + 1))[:n]]
    offices = lambda list_: [f'~{doors[a]["part"]}/{i + 1}' for i, a in enumerate(list_) if a in doors]      # "~Horn/7": somewhere in Horn, those with the same number together
    trades = offices(a for a in W["trades"] if not a.startswith(("Stockenstrasse 124", "Schokoladen", "Seestrasse 204", "Alte Landstrasse 70")))
    sites = offices(SITES[:3])

    def place_of(place):
        return rng.choice(trades) if place == "trades" else rng.choice(sites) if place == "site" else place

    rng.shuffle(posts)
    homely = [q for q in posts if q[0] == "home"]
    others = [q for q in posts if q[0] != "home"]
    for i, p in enumerate(here):
        place, way, title = homely.pop() if homely and p["does"] != "apprentice" else others.pop(0)
        set_job(p, title, way, place_of(place), load_of(p))
        if p["does"] == "apprentice":
            p["job"]["school"] = rng.choice(["1", "2", "3", "4", "5"])
    others += homely

    # ---- how they get there ---------------------------------------------------------------------------------------------------------------------------
    cars = round(F["cars"]["passengerCars2018"] * k)
    for h in households:
        h["cars"] = 0
    grown = lambda h: [p for p in h["members"] if p["age"] >= 18]
    fit = lambda h: 0.0 if h["kind"] == "care" or min(grown(h), key=lambda p: p["age"])["age"] > 88 else (1.5 if h.get("kids") else 1.2 if len(h["members"]) > 1 else 0.5) * (0.7 + 0.35 * h["rich"]) * (0.45 if max(p["age"] for p in h["members"]) < 29 else 1)
    keen = sorted((h for h in households if fit(h) > 0), key=lambda h: rng.random() ** (1 / fit(h)), reverse=True)
    owners = keen[: round(F["cars"]["householdsWithCar"] * private)]
    for h in owners:
        h["cars"] = 1
    more = [h for h in owners if len(grown(h)) > 1]
    more.sort(key=lambda h: rng.random() ** (1 / fit(h)), reverse=True)
    for i in range(cars - len(owners)):
        more[i % len(more)]["cars"] += 1

    SOUTH = {"Thalwil", "Horgen", "Oberrieden", "Wädenswil", "Richterswil", "Freienbach", "Wollerau", "Feusisberg", "Zug", "Baar", "Cham", "Risch", "Steinhausen", "Hünenberg", "Luzern", "Lachen", "Altendorf",
             "Schübelbach", "Reichenburg", "Wangen SZ", "Einsiedeln", "Glarus Nord", "Rapperswil-Jona", "Uznach"}
    by_mode = collections.Counter()
    target = F["commuteModes"]
    for p in sorted(workers, key=lambda p: rng.random()):
        j, h, town = p["job"], p["home"], p["job"]["at"]
        if town == "home":
            j["by"] = "none"
            continue
        near = max(0.25, 1.6 - h["toStation"] / 700)
        if town.startswith(HERE_AT):
            w = dict(walk=70, bike=14, car=10 if j["way"] == "rounds" else 5, bus=4)
        elif town == "Zürich":
            w = dict(train=30 * near, bus=22 * (1.7 - near * 0.5), car=33, bike=13)
        elif town == "Adliswil":
            w = dict(bus=30, car=45, bike=22, walk=6)
        elif town == "Rüschlikon":
            w = dict(bus=30, car=22, bike=30, walk=25)
        elif town in ("Thalwil", "Zollikon", "Küsnacht", "Schlieren", "Oberrieden"):
            w = dict(train=36 * near, car=48, bike=12, bus=6)
        else:
            w = dict(train=34 * near, car=68)
        if not h["cars"] or p["age"] < 18 or p["does"] == "apprentice":
            w["car"] = 0
        if p["age"] > 62:
            w["bike"] = w.get("bike", 0) * 0.3
        w = {m: v * max(0.15, min(2.5, target.get(m, 0.1) * len(workers) / (by_mode[m] + 12) * (sum(by_mode.values()) + 60) / len(workers))) for m, v in w.items() if v}
        j["by"] = rng.choices(list(w), list(w.values()))[0]
        by_mode[j["by"]] += 1
    for h in households:                                                 # not more drivers than cars
        drivers = [p for p in h["members"] if p["job"] and p["job"]["by"] == "car"]
        for p in drivers[h["cars"]:]:
            p["job"]["by"] = "walk" if p["job"]["at"].startswith(HERE_AT) else "bus" if p["job"]["at"] in ("Adliswil", "Rüschlikon") else "train"

    # ---- what they like, what they own -------------------------------------------------------------------------------------------------------------------
    LIKES = dict(run=(0.13, 14, 68), swim=(0.12, 6, 90), tennis=(0.07, 9, 78), football=(0.05, 7, 44), gym=(0.16, 17, 75), choir=(0.03, 30, 88), cards=(0.05, 58, 95), yoga=(0.08, 24, 75), bike=(0.13, 14, 74),
                 garden=(0.16, 35, 90), scouts=(0.10, 7, 20), music=(0.22, 7, 17), dance=(0.12, 6, 40), lake=(0.30, 8, 82), hike=(0.30, 26, 82), museum=(0.16, 28, 90), church=(0.045, 8, 96), theatre=(0.12, 28, 88),
                 friends=(0.45, 14, 90), walk=(0.35, 24, 99), sail=(0.035, 16, 78), ski=(0.28, 6, 70), dining=(0.35, 24, 88))
    for p in people:
        a = p["age"]
        p["likes"] = [x for x, (q, lo, hi) in LIKES.items() if lo <= a <= hi and rng.random() < q * (1.6 if x == "church" and a > 64 else 3.2 if x == "football" and a < 17 and p["sex"] == "m" else 1.5 if x in ("swim", "tennis") and a < 17 else 1)]
        if "church" in p["likes"]:
            p["church"] = rng.choices(["poi_kirche", "poi_st_elisabeth"], [55, 45])[0]
        if a >= 16:
            p["pass"] = rng.choices(["ga", "regional", "half", None], [10 + (12 if (p["job"] or {}).get("by") == "train" else 0), 17 + (25 if (p["job"] or {}).get("by") in ("train", "bus") else 0), 42, 31])[0]
    for h in households:
        a = [p["age"] for p in h["members"]]
        h["bikes"] = 0 if h["kind"] == "care" or min(a) > 84 else int(rng.random() < 0.68) * sum(1 for x in a if 5 <= x <= 82)
        h["dog"] = h["kind"] != "care" and max(a) >= 26 and min(max(a), 90) < 87 and rng.random() < (0.13 if h["rooms"] >= 4 else 0.07)
        for p in h["members"]:
            if p["job"] and p["job"].get("by") == "bike":
                h["bikes"] = max(h["bikes"], 1)

    # ---- those who come in to work ---------------------------------------------------------------------------------------------------------------------------
    comers = []
    home_towns = [t for t, n in shares(F["commuters"]["comeFrom"], come_in).items() for _ in range(n)]
    rng.shuffle(home_towns)
    for (place, way, title), town in zip(others, home_towns):
        sex = "f" if rng.random() < (0.72 if way in ("shift", "teach", "nursery") else 0.12 if way in ("early",) else 0.46) else "m"
        age = max(18, min(66, round(rng.gauss(42, 12))))
        origin = names.origin() if rng.random() < 0.36 else None
        fam = names.family(origin)
        p = One(sex=sex, age=age, family=fam, first=names.first(sex, age, YEAR, fam, origin), does="work", job={})
        load = rng.choices([100, 80, 60, 40], [62, 18, 14, 6])[0]
        set_job(p, title, way, place_of(place), load, 0.4 if way == "office" and place != "poi_gemeindehaus" else 0)
        j = p["job"]
        if town in ("Adliswil",):
            w = dict(bus=34, car=46, bike=16, walk=4)
        elif town == "Rüschlikon":
            w = dict(bus=30, car=22, bike=26, walk=22)
        elif town == "Zürich":
            w = dict(train=34, bus=30, car=26, bike=10)
        elif town in ("Langnau am Albis", "Affoltern am Albis", "Hausen am Albis", "Wettswil am Albis", "Birmensdorf", "Stallikon", "Mettmenstetten", "Obfelden", "Bonstetten", "Hedingen", "Aesch"):
            w = dict(car=74, bus=26)
        else:
            w = dict(train=42, car=56, bike=2)
        if way in ("early", "rounds") or (way.startswith("shift") and rng.random() < 0.3):
            w = dict(car=80, train=12 if "train" in w else 0, bus=8)
        j["by"] = rng.choices(list(w), list(w.values()))[0]
        p["town"] = town
        comers.append(p)
    for p in [q for h in households for q in h["members"]] + comers:
        of_age(p)
        by_day(p)

    # ---- the file --------------------------------------------------------------------------------------------------------------------------------------------------
    slug = lambda s: "".join(c if c.isalnum() else "_" for c in s.lower().translate(str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "é": "e", "è": "e", "ê": "e", "ñ": "n", "ã": "a", "á": "a", "í": "i", "ó": "o", "ć": "c", "č": "c", "ø": "o", "ń": "n"})))

    def person(p, i, prefix):
        out = dict(id=f'{prefix}_{i:04d}_{slug(p["first"])}_{slug(p["family"])}', name=f'{p["first"]} {p["family"]}', sex=p["sex"], age=p["age"], does=p["does"])
        if p.get("job"):
            j = p["job"]
            out["job"] = {x: j[x] for x in ("title", "at", "way", "load", "days", "start", "end", "homeDays", "school", "by") if x in j and j[x] != ""}
        for x in ("school", "grade", "pass", "church", "town"):
            if p.get(x):
                out[x] = p[x]
        if p.get("likes"):
            out["likes"] = p["likes"]
        return out

    citizens, homes = [], []
    for n, h in enumerate(households):
        homes.append(dict(id=f"hh_{n + 1:04d}", kind=h["kind"], neighborhood=h["part"], cars=h["cars"], bikes=h["bikes"], dog=bool(h["dog"]), members=[]))
        for p in h["members"]:
            citizens.append(dict(person(p, len(citizens) + 1, "cit"), household=n))
            homes[-1]["members"].append(len(citizens) - 1)
    data = dict(
        schemaVersion="2.0.0", municipality="Kilchberg ZH", seed=SEED,
        note="All of these people are invented. Their ages, households, places of work and ways to work follow official statistics; their names and lives are made up. Nobody has an address: a household only belongs to a part of the commune.",
        scale=dict(residents=TOTAL, inReality=real, oneFor=round(real / TOTAL, 3)),
        sources=["Statistisches Amt Kanton Zürich: residents by age, sex and nationality 2025", "BFS: commuter matrix 2020, STATENT 2024, Regionalporträts 2019, Mikrozensus Mobilität und Verkehr 2021, building and dwelling register",
                 "Schule Kilchberg: school year 2026/27"],
        households=homes, citizens=citizens, workers=[person(p, i + 1, "wrk") for i, p in enumerate(comers)],
    )
    lines = []
    for key, v in data.items():
        body = "[\n" + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in v) + "\n]" if key in ("households", "citizens", "workers") else json.dumps(v, ensure_ascii=False)
        lines.append(f"{json.dumps(key)}: {body}")
    OUT.write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8")
    print(f"{len(citizens)} residents in {len(homes)} households, {len(workers)} of them at work, {len(comers)} come in to work, {sum(h['cars'] for h in homes)} cars, {OUT.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
