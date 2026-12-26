"""The parts of Kilchberg residents belong to, and where on the street people come and go there: python -m pipeline.quarters

No resident has a house. A resident belongs to one of nine parts of the commune and appears, somewhere else every day, on the public way in front of the
houses of that part, more often where there are more flats. This writes `homes` in data/kilchberg_town.json: for every part the points of the walking net,
each as often as there are flats behind it. It has to run after town_network.py and before generate_citizens.py."""

from __future__ import annotations

import collections
import json
from pathlib import Path

from .config import DOCS_DIR

HERE = Path(__file__).resolve().parent / "data"
TOWN = DOCS_DIR / "data" / "kilchberg_town.json"
DOOR = 8                                                                # the kind of way that leads from a front door to the net
PARTS = ("Schwelle", "Mönchhof", "Stocken", "Im Breitloo", "Böndler", "Schooren", "Lebern", "Bendlikon", "Horn")


def houses():
    """{address: building} for every front door of the picture; `part` is the part of the commune, small ones belong to the part next to them."""
    B = json.loads((DOCS_DIR / "data" / "kilchberg_interactive.json").read_text(encoding="utf-8"))["buildings"]
    big = [b for b in B if b["nb"] in PARTS]
    joins = {}
    for nb in sorted({b["nb"] for b in B} - set(PARTS)):
        votes = collections.Counter()
        for b in (q for q in B if q["nb"] == nb):
            for q in sorted(big, key=lambda q: (q["e"] - b["e"]) ** 2 + (q["n"] - b["n"]) ** 2)[:5]:
                votes[q["nb"]] += 1
        joins[nb] = votes.most_common(1)[0][0]
    doors = {}
    for b in B:
        b["part"] = joins.get(b["nb"], b["nb"])
        for a in [b["addr"], *b.get("also", [])]:
            if a and (a not in doors or b["h"] > doors[a]["h"]):
                doors[a] = b
    return doors


def main():
    text = TOWN.read_text(encoding="utf-8")
    town, H = json.loads(text), houses()
    flats = json.loads((HERE / "dwellings_kilchberg.json").read_text(encoding="utf-8"))["flats"]
    links = collections.defaultdict(list)
    public = set()
    for a, b, kind, *_ in town["ways"]:
        links[a].append((b, kind))
        links[b].append((a, kind))
        if kind != DOOR:
            public.update((a, b))

    def street(node):
        """The first point of the net that is not only somebody's front path."""
        seen, todo = {node}, collections.deque([node])
        while todo:
            n = todo.popleft()
            if n in public:
                return n
            for m, _ in links[n]:
                if m not in seen:
                    seen.add(m)
                    todo.append(m)
        return None

    homes = {p: collections.Counter() for p in PARTS}
    for node, name in town["doors"]:
        n = street(node) if name in H and flats.get(name) else None
        if n is not None:
            homes[H[name]["part"]][n] += len(flats[name])
    town["homes"] = {p: [[n, k] for n, k in sorted(c.items())] for p, c in homes.items()}
    TOWN.write_text(json.dumps(town, ensure_ascii=False, separators=(",", ":")) + ("\n" if text.endswith("\n") else ""), encoding="utf-8")
    print(", ".join(f"{p}: {len(c)} places, {sum(c.values())} flats" for p, c in homes.items()))


if __name__ == "__main__":
    main()
