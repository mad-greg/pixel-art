"""The official figures behind the residents of the diorama: python -m pipeline.population_figures <folder with the downloads>

Reads the open data of the canton and of the Federal Statistical Office and writes two small files that `generate_citizens.py` works from:
data/population_kilchberg.json (who lives, works and learns in Kilchberg) and data/dwellings_kilchberg.json (every flat of the building register at an
address of the diorama: rooms, square metres, floor). No personal data is in any of these sources: they count people, they do not name them.

Downloads expected in the folder:
  pop.csv      https://daten.statistik.zh.ch/ogd/daten/ressourcen/KTZH_00000254_00001282.csv        residents by age, sex and nationality
  pendler.csv  https://dam-api.bfs.admin.ch/hub/api/dam/assets/27885394/master                       commuters from commune to commune
  geb.tsv, ein.tsv, whg.tsv   https://public.madd.bfs.admin.ch/zh.zip, commune 135                   building and dwelling register
"""

from __future__ import annotations

import collections
import csv
import json
import sys
from pathlib import Path

from .config import DOCS_DIR

HERE = Path(__file__).resolve().parent / "data"
BFS = "135"
OTHER = {"1711": "Zug", "1701": "Baar", "1702": "Cham", "1703": "Hünenberg", "1707": "Risch", "1708": "Steinhausen", "1321": "Feusisberg", "1322": "Freienbach", "1323": "Wollerau",
         "1301": "Einsiedeln", "1341": "Altendorf", "1344": "Lachen", "1345": "Reichenburg", "1346": "Schübelbach", "1349": "Wangen SZ", "1061": "Luzern", "2701": "Basel", "351": "Bern",
         "2939": "Schaffhausen", "3203": "St. Gallen", "3339": "Uznach", "3340": "Rapperswil-Jona", "1630": "Glarus Nord", "4001": "Aarau", "4021": "Baden", "4034": "Neuenhof",
         "4040": "Spreitenbach", "4045": "Wettingen", "4062": "Berikon", "4063": "Bremgarten", "4082": "Wohlen"}

# Figures that were read from publications, not computed here. `estimate` marks those that are not known for Kilchberg itself.
READ = {
    "households": {"privateHouseholds2017": 4044, "meanSize": 2.186, "source": "BFS Regionalporträts 2019",
                   "sizeShares": {"1": 0.36, "2": 0.32, "3": 0.13, "4": 0.14, "5": 0.05}, "estimate": "shares by size: canton of Zürich, fitted to the mean size of Kilchberg"},
    "careHome": {"places": 58, "address": "Stockenstrasse 124", "source": "Alterszentrum Hochweid (48 + 10 places)"},
    "cars": {"passengerCars2018": 4478, "householdsWithCar": 0.70, "source": "Strassenverkehrsamt Kanton Zürich; share of households: canton, Mikrozensus Mobilität 2021"},
    "tickets16plus": {"ga": 0.10, "regional": 0.17, "halfFare": 0.42, "source": "Mikrozensus Mobilität und Verkehr 2021, canton of Zürich"},
    "bikes": {"householdsWithBike": 0.66, "householdsWithEbike": 0.18, "source": "Mikrozensus Mobilität und Verkehr 2021, canton of Zürich"},
    "leavingHome": {"weekday": 0.84, "saturday": 0.86, "sunday": 0.75, "source": "Mikrozensus Mobilität und Verkehr 2021, canton of Zürich"},
    "stages": {"perDay": 4.2, "byCar": 0.26, "source": "Statistisches Amt Kanton Zürich, statistik.info 2023/05 (Mikrozensus 2021): a little more than four stages a day, a good quarter of them by car"},
    "commuteModes": {"walk": 0.08, "bike": 0.09, "car": 0.40, "bus": 0.17, "train": 0.24, "source": "BFS Pendlermobilität 2022, urban communes and canton of Zürich, rounded",
                     "estimate": "not published for Kilchberg alone"},
    "homeOffice": {"atLeastSometimes": 0.385, "it": 0.816, "finance": 0.727, "education": 0.629, "source": "BFS Heimarbeit 2024"},
    "jobs": {"employed": 4078, "fullTimeEquivalents": 3086, "industry": 1227, "services": 2839, "farming": 12, "workplaces": 653, "source": "BFS STATENT 2024"},
    "employers": {"poi_sanatorium": 400, "source": "Sanatorium Kilchberg, about 400 employees; Lindt & Sprüngli is the largest employer of the commune"},
    "pupils": {"kindergarten": 173, "primary": 593, "schoolYear": "2025/26", "secondary": "Campus Moos, Rüschlikon (joint district)", "source": "Schule Kilchberg, Schulraumplanung"},
    "lindtVisitorsPerYear": {"visitors": 850000, "year": 2025, "source": "Lindt Home of Chocolate"},
    "traffic": {"seestrassePerDay": 14487, "dayPerHour": 826, "nightPerHour": 158, "year": 2025, "source": "Tiefbauamt Kanton Zürich, counting station 109"},
    "schoolYear2026": {
        "source": "Schule Kilchberg, Ferienplan und Schuleinstellungen 2026/2027", "firstDay": "2026-08-17",
        "holidays": [["2026-10-03", "2026-10-18"], ["2026-12-19", "2027-01-03"], ["2027-02-13", "2027-02-28"], ["2027-04-24", "2027-05-09"], ["2027-07-17", "2027-08-22"]],
        "singleDays": ["2026-09-14", "2026-10-19", "2027-03-24", "2027-03-25", "2027-04-19", "2027-05-18"],
        "rule": "every year: weeks 7-8, 17-18 (16-17 when Easter Monday is in week 16), 29-33, 41-42 and the Christmas holidays",
        "lessons": "08:00-12:00 every day, 13:30-15:00 (from year 5: 16:45 with homework time) Monday, Tuesday, Thursday; before and after school care 06:45-18:00",
    },
}


def rows(path, delimiter=","):
    with open(path, encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f, delimiter=delimiter)


def main(folder):
    folder = Path(folder)
    people, names, latest = collections.Counter(), {}, 0
    for r in rows(folder / "pop.csv"):
        names[r["gemeinde_bfs_nr"]] = r["gemeinde"].split(" (")[0]
        if r["gemeinde_bfs_nr"] == BFS and int(r["jahr"]) >= latest:
            if int(r["jahr"]) > latest:
                latest, people = int(r["jahr"]), collections.Counter()
            people[("m" if r["geschlecht"] == "Mann" else "f", "ch" if r["heimat"] == "Schweiz" else "other", min(100, int(r["einjahresaltersklasse"])))] += int(r["anzahl"])
    ages = {f"{sex}_{nat}": [people[(sex, nat, a)] for a in range(101)] for sex in "fm" for nat in ("ch", "other")}

    out, into = collections.Counter(), collections.Counter()
    for r in rows(folder / "pendler.csv"):
        if r["REF_YEAR"] != "2020":
            continue
        n, home, work = int(float(r["VALUE"] or 0)), r["GEO_COMM_RESID"], r["GEO_COMM_WORK"]
        name = lambda c: names.get(c) or OTHER.get(c) or "elsewhere"
        if r["PERSPECTIVE"] == "R" and home == BFS:
            out[name(work)] += n
        if r["PERSPECTIVE"] == "W" and work == BFS and home != BFS:
            into[name(home)] += n

    figures = {
        "commune": {"bfs": int(BFS), "name": "Kilchberg ZH"},
        "residents": {"year": latest, "total": sum(people.values()), "bySexNationalityAge": ages, "source": "Statistisches Amt Kanton Zürich, Bevölkerung nach Gemeinde, Heimat, Geschlecht und Alter"},
        "commuters": {"year": 2020, "employedResidents": sum(out.values()), "workIn": dict(out.most_common()), "comeFrom": dict(into.most_common()), "source": "BFS Pendlermobilität, Gemeindematrix 2020"},
        **READ,
    }
    (HERE / "population_kilchberg.json").write_text(json.dumps(figures, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    doors = {d[1] for d in json.loads((DOCS_DIR / "data" / "kilchberg_town.json").read_text(encoding="utf-8"))["doors"]}
    at = {(e["EGID"], e["EDID"]): f'{e["STRNAME"]} {e["DEINR"]}'.strip() for e in rows(folder / "ein.tsv", "\t")}
    use = {g["EGID"]: g for g in rows(folder / "geb.tsv", "\t") if g["GSTAT"] == "1004"}
    flats, skipped = {}, 0
    for w in rows(folder / "whg.tsv", "\t"):
        if w["WSTAT"] != "3004":
            continue
        a = at.get((w["EGID"], w["EDID"]))
        if a not in doors:
            skipped += 1
            continue
        floor = int(w["WSTWK"] or 3100)
        flats.setdefault(a, []).append([int(w["WAZIM"] or 0), int(w["WAREA"] or 0), floor - 3100 if floor < 3400 else 3400 - floor])
    trades = {}                                                         # where people work: buildings with an office, a shop, a workshop, a surgery
    for (egid, _), a in at.items():
        g = use.get(egid)
        if g and a in doors and (g["GKLAS"] in ("1220", "1230", "1251", "1264") or g["GKAT"] in ("1030", "1040")):
            trades[a] = {"1220": "office", "1230": "shop", "1251": "works", "1264": "health"}.get(g["GKLAS"], "mixed")
    data = {"source": "BFS, Eidgenössisches Gebäude- und Wohnungsregister (housing-stat.ch), 26 December 2026",
            "flats": dict(sorted(flats.items())), "trades": dict(sorted(trades.items()))}
    (HERE / "dwellings_kilchberg.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace('],"', '],\n"') + "\n", encoding="utf-8")
    print(f"{figures['residents']['total']} residents ({latest}), {sum(out.values())} employed, {sum(into.values())} come in to work, "
          f"{sum(map(len, flats.values()))} flats at {len(flats)} doors ({skipped} elsewhere), {len(trades)} buildings with work")


if __name__ == "__main__":
    main(sys.argv[1])
