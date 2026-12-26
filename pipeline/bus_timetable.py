"""The bus timetable of the app, written from data/bus_lines_kilchberg.json: python -m pipeline.bus_timetable

The courses and stops of the same file go into the street map (town_network.py). Times are minutes of the service day, so a bus at 00:24 still
belongs to the evening before and is written 2424."""

from __future__ import annotations

import collections
import json
from pathlib import Path

from .config import DOCS_DIR

LINES = Path(__file__).resolve().parent / "data" / "bus_lines_kilchberg.json"
OUT = DOCS_DIR / "js" / "specs" / "zvv_kilchberg.js"
NAMES = {"zvv_161": "Zürich, Bürkliplatz – Kilchberg, Neuweid", "zvv_162": "Kilchberg, Bahnhof – Asp", "zvv_163": "Kilchberg, Bahnhof – Schlimbergstrasse",
         "zvv_165_sb": "Zürich, Bürkliplatz – Rüschlikon, Park im Grüene", "zvv_165_nb": "Rüschlikon, Park im Grüene – Zürich, Bürkliplatz",
         "zvv_165_lindt": "Zürich, Bürkliplatz – Kilchberg, Lindt & Sprüngli", "zvv_66": "Zürich – Kilchberg, Kirche", "zvv_n16_sb": "Zürich – Thalwil, night bus",
         "zvv_n16_nb": "Thalwil – Zürich, night bus"}
BUSY = {"Bahnhof": 9, "Schwelle": 8, "Lindt & Sprüngli": 8, "Bendlikon": 7}                 # seconds a bus stands there at least
HEAD = '''/**
 * The ZVV bus lines of Kilchberg (ZH) with their real stops and times. Written by pipeline/bus_timetable.py; do not edit by hand.
 *
 * Times: Swiss public timetable valid from 13 December 2026, read through transport.opendata.ch. Courses: OpenStreetMap contributors (ODbL).
 * `trips`: per kind of day (wd Monday to Friday, sa Saturday, su Sunday and public holidays, night the nights after Friday and Saturday) a list of
 * [minutes from the first stop to every stop, departures at the first stop as hhmm]. 2424 is 00:24 of the same service day.
 * The course on the streets and the places of the stops are `buses[roadId]` in data/kilchberg_town.json.
 */

'''


def main():
    out = []
    for run in json.loads(LINES.read_text(encoding="utf-8"))["runs"]:
        stops = collections.OrderedDict()
        legs = []
        for leg in run["legs"]:
            for poi, name, *_ in leg["stops"]:
                stops.setdefault(poi, dict(poiId=poi, name=name, dwellSec=BUSY.get(name, 5)))
            trips = {}
            for day, rows in leg["times"].items():
                groups = collections.OrderedDict()
                for row in rows:
                    groups.setdefault(" ".join(str(v - row[0]) for v in row), []).append(f"{row[0] // 60:02d}{row[0] % 60:02d}")
                if groups:
                    trips[day] = [[k, " ".join(v)] for k, v in groups.items()]
            legs.append(dict(to=leg["to"], stops=[s[0] for s in leg["stops"]], trips=trips))
        out.append(dict(id=run["id"], line=run["line"], operator="ZVV", name=NAMES[run["id"]], vehicleType=run["vehicle"], corridorSegments=[dict(roadId=run["id"], fromFrac=0, toFrac=1)],
                        stops=list(stops.values()), legs=legs))
    text = HEAD + "const freeze = (o) => { for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v); return Object.freeze(o); };\n\n"
    text += "export const ZVV_KILCHBERG_ROUTES = freeze([\n"
    q = lambda v: json.dumps(v, ensure_ascii=False)
    for r in out:
        text += "  {\n    " + ", ".join(f"{k}: {q(r[k])}" for k in ("id", "line", "operator", "name", "vehicleType")) + ",\n"
        text += f"    corridorSegments: {q(r['corridorSegments'])},\n    stops: [\n" + "".join(f"      {q(s)},\n" for s in r["stops"]) + "    ],\n    legs: [\n"
        for leg in r["legs"]:
            text += f"      {{\n        to: {q(leg['to'])},\n        stops: {q(leg['stops'])},\n        trips: {{\n"
            for day, rows in leg["trips"].items():
                text += f"          {day}: [\n" + "".join(f"            {q(row)},\n" for row in rows) + "          ],\n"
            text += "        },\n      },\n"
        text += "    ],\n  },\n"
    text += "]);\n"
    OUT.write_text(text, encoding="utf-8")
    print(f"{OUT.name}: {len(out)} lines, {sum(len(t.split()) for r in out for leg in r['legs'] for rows in leg['trips'].values() for _, t in rows)} departures, {len(text) / 1000:.0f} kB")


if __name__ == "__main__":
    main()
