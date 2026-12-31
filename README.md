# Kilchberg ZH — a Living Pixel-Art Diorama

**[kilchberg.glowaty.pl](https://kilchberg.glowaty.pl)**

The whole municipality of Kilchberg on Lake Zurich as an isometric pixel-art model: every house, street, bridge, garden
and tree, at 11 cm per pixel. It shows the real date, time and weather of the place, with trains, buses, ships and people
moving through it.

![Kilchberg by day](renders/kilchberg_diorama_day.png)

## How it is made

Official surveys say where things stand; aerial photographs say what colour they have. Everything is then drawn as clean
shapes. No photograph is copied into the picture.

- **Streets and bridges** are smooth curves with kerbs, markings and parapets, built from centre lines.
- **1,890 houses** follow their real counterparts: wall colour, storeys, balconies, dormers, chimneys, the covering of
  every roof slope, solar panels and roof windows.
- **Trees** are small sculptures: conifers, copper beeches, birches, willows; in winter with bare branches.
- **Day, sunset and night**, each painted in leaf, with bare trees and under snow. The days in between are put together
  in the browser, tree by tree.
- **Boats** lie at the berths and buoys where the aerial photographs show them.
- **2,000 residents** lead lives of their own, one for every 4.8 real ones. Ages, families, jobs and ways to work follow
  the official statistics: most of them work outside Kilchberg, in Zürich above all, and take the real S-Bahn and buses. School holidays,
  Sundays and seasons change what they do. Tap somebody or a bus to see what their day is like. All of them are invented, and none of them has an address.
- **Animals** of forty kinds live where they would: great tits in the gardens, swans and coots along the shore, swallows over the
  cows, owls and foxes at night. They feed, sing, rest, follow their mothers and take off when somebody comes too close.
- **Sound** comes from the things themselves: a train rolls in, brakes and opens its doors, each bird sings from its own tree. What
  is in view is heard clearly, what is outside grows fainter with every metre. The [recordings](docs/assets/sound/CREDITS.md) are
  by people who share them freely.
- **Special days** have their own scenes: fireworks from three places on 1 August and at New Year, the Räbeliechtli procession on the first Thursday
  of November, an Advent market.
- **Rain, snow, fog and clouds** belong to the model: each drop falls onto its own spot on the ground.

| | |
|:---:|:---:|
| ![Sunset](renders/kilchberg_diorama_sunset.png) | ![Night](renders/kilchberg_diorama_night.png) |

| Detail | |
| :--- | :--- |
| **Dorfstrasse viaduct**, the horseshoe above the railway | ![Viaduct](renders/crops/viaduct.png) |
| **Lindt Home of Chocolate** and the factory | ![Lindt](renders/crops/lindt.png) |
| **Reformed church** and the old village | ![Church](renders/crops/church.png) |
| **Bendlikon** harbour and pier | ![Bendlikon](renders/crops/bendlikon.png) |
| **Station** and town hall | ![Station](renders/crops/station.png) |
| **Seebad** and Schooren | ![Seebad](renders/crops/seebad.png) |
| **Sanatorium** in the snow | ![Sanatorium](renders/crops/sanatorium_snow.png) |

## Data

| What | Source |
| :--- | :--- |
| Terrain, surface, buildings, streets, lake bed, municipal border | swisstopo: swissALTI3D, swissSURFACE3D, swissBUILDINGS3D 3.0, swissTLM3D, [Base Map Vector Tiles / swissNAMES3D](https://www.swisstopo.admin.ch/en/web-maps-base-map), swissBATHY3D, swissBOUNDARIES3D |
| Aerial photographs | swisstopo SWISSIMAGE (10 cm); [canton of Zurich orthophotos](https://geolion.zh.ch/geodatensatz/5011) (5 cm) |
| Yards, garden walls, stairs, pools | Amtliche Vermessung, canton of Zurich ([maps.zh.ch](https://maps.zh.ch/wfs/OGDZHWFS)) |
| Storeys, year of construction, use | [Federal Register of Buildings and Dwellings](https://www.housing-stat.ch/), Federal Statistical Office |
| Houses with solar panels | Register of electricity production plants, Swiss Federal Office of Energy |
| Courses and stops of the bus lines | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL |
| Public timetables & DIDOK stops (ZVV buses, SBB trains, ZSG ships) | [opentransportdata.swiss](https://opentransportdata.swiss/en/) & [transport.opendata.ch](https://transport.opendata.ch/) |
| Residents by age, households, cars | [Statistical office of the canton of Zurich](https://www.zh.ch/de/politik-staat/statistik-daten.html) |
| Commuters, jobs, ways to work, number of flats | Federal Statistical Office: commuter matrix 2020, STATENT 2024, Mikrozensus Mobilität 2021, building register |
| How often people drive; vehicles a day on the Seestrasse | Canton of Zurich: [statistik.info 2023/05](https://www.web.statistik.zh.ch/ogd/daten/ressourcen/KTZH_00002342_00004583.pdf), counting station 109 of the Tiefbauamt |
| Weather and snow depth | [Open-Meteo](https://open-meteo.com/) |
| Sound recordings (CC BY 3.0 & CC0 1.0) | [Freesound](https://freesound.org/) (via [FSD50K](https://zenodo.org/records/4060432)) & [Internet Archive](https://archive.org/details/SwitzerlandCows) — see [CREDITS.md](docs/assets/sound/CREDITS.md) |

## Painting it yourself

Python 3.11 or newer and the `cwebp` tool. Painting takes a good two hours with three painters on four cores.

```bash
pip install -r requirements.txt

python -m pipeline.fetch_data                       # surveys and photographs
python -m pipeline.extract_scene                    # terrain, buildings, trees
python -m pipeline.facade_survey photos             # then: lean, walls (see the module)
python -m pipeline.facade_profiles                  # one record per house
python -m pipeline.roof_survey                      # roofs
python -m pipeline.tree_survey                      # kinds of trees
python -m pipeline.shoreline                        # quays and harbours
python -m pipeline.build_streets fields             # streets, paths, rails
python -m pipeline.land_survey                      # yards, pavements, walls, pools
python -m pipeline.build_streets terrain            # levels streets into the terrain
python -m pipeline.closed_walls                     # walls the building model leaves out
python -m pipeline.piers                            # jetties
python -m pipeline.harbour_boats                    # boats at their berths

python -m pipeline.town_ground                      # what lies where
python -m pipeline.town_network                     # ways of people and vehicles
python -m pipeline.house_numbers                    # addresses of the building register
python -m pipeline.quarters                         # the parts of the town residents belong to
python -m pipeline.generate_citizens                # the 2,000 residents

export KILCHBERG_TILES_DIR=/path/to/masters
python -m pipeline.render_tiles paint               # start it several times side by side
python -m pipeline.render_tiles finish              # overviews, depth maps
python -m pipeline.surroundings                     # the neighbouring towns
python -m pipeline.render_tiles publish             # into docs/

python -m pipeline.verify_quality                   # checks the result
python tests/run_e2e.py --tier all                  # tests of the web app
```

The site is plain HTML and JavaScript in `docs/`, without a build step. [PROJECT.md](PROJECT.md) describes the parts.
