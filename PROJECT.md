# Project: Kilchberg Pixel-Art Diorama v20 — Everything Redrawn as Clean Shapes

The whole model was redrawn: streets and bridges are smooth vector shapes, every house follows its real counterpart in
colour and structure, trees are small sculptures, seasons are painted instead of tinted, and weather lives in the model.
The camera, the canvas (`27,971 × 12,294 px` at `0.11 m/px`) and all coordinates are those of v16–v19, so data, landmarks
and paths stay valid.

**The one rule of style:** photographs and surveys only decide *what* is there and in *which colour*. What is drawn is
always a clean geometric shape. No photo pixels are copied into the picture.

## Pipeline

```
fetch_data ─► extract_scene ─► facade_survey ─► facade_profiles ─► roof_survey ─► tree_survey ─► shoreline ─► build_streets fields ─► land_survey ─► build_streets terrain ─► piers
                                                                                                                                                 │
                       docs/ ◄─ render_tiles publish ◄─ surroundings ◄─ render_tiles finish ◄─ render_tiles paint ◄──────────────────────────────┘
```

| Module | What it does |
|---|---|
| `road_network.py`, `smooth_ground.py`, `build_streets.py` | Street network from centre lines, its distance fields, kerbs, markings, zebra crossings; terrain levelled under it |
| `bridges.py`, `cutaway.py` | Bridges and viaducts as swept shapes with parapets, piers and arches; the cut edge of the model |
| `land_survey.py` | Yards, car parks, garden walls, stairs and pools from the official cadastral survey; also pavements, squares and street mouths beyond the drawn streets |
| `shoreline.py` | The shore as the surveyors drew it: straight quays, sharp harbour corners, reed belts |
| `piers.py` | Jetties and landing stages with straight edges |
| `solids.py`, `town_objects.py` | Small things as solid shapes: parked cars, benches, fences, lamps, gravestones; carports, bus shelters, fountains and noise barriers of the survey |
| `harbour_boats.py` | Where boats lie in the harbours and at the buoys, from the aerial photographs (`docs/js/sim/harbour_boats.js`) |
| `facade_survey.py` | Straightens the leaning walls of eight aerial surveys into front views and measures their colour |
| `facade_profiles.py`, `facades.py` | One record per house (colour, storeys, kind, balconies, chimneys, dormers), and the painter that draws it |
| `roof_survey.py` | Covering and colour of every roof slope, solar panels, roof windows, terraces, planted roofs |
| `tree_survey.py`, `trees.py` | Conifer, copper beech or ordinary tree; crowns as bunches of leafy spheres, bare branch skeletons for winter |
| `sunlight.py`, `snow.py` | One sun-shadow map for everything; snow that lies where it would lie |
| `pixel_shader.py` | Puts it all together: rasteriser, materials, light, outlines |
| `bus_timetable.py` | Lines, stops and departures of the buses for the browser (`docs/js/specs/zvv_kilchberg.js`) |
| `town_ground.py`, `town_network.py` | What lies where, every half metre; from it the ways of people and the lanes of vehicles (`docs/data/kilchberg_town.json`) |
| `quarters.py` | Nine parts of Kilchberg, and the places on the street there where residents come and go (`homes` in the same file) |
| `surroundings.py` | The neighbouring towns as plain shapes, the outline of the model, the colour of the lake |
| `render_tiles.py` | `paint` (several processes side by side, resumable), `finish` (overviews, depth, manifests), `publish` (into `docs/`) |

Things a photograph cannot settle are kept as short hand-checked lists in the code (`BY_HAND`, `PIPES`, `SOLAR_SEEN`,
`SOLAR_TILES` in `roof_survey.py`, `RUNNING_TRACKS` and the landmark colours in `pixel_shader.py`).

## The land around the model

Rüschlikon, Adliswil and Wollishofen stand around the model as plain blocks on their real terrain, like the grey surroundings
in an architect's model. `pipeline/surroundings.py` projects streets, rails, woods, trees, houses and the lake from swisstopo's
vector map with the camera of the model (`docs/data/kilchberg_surroundings.json`) and puts terrain light, lake depth and the
fade into the distance into one small picture (`docs/assets/surroundings_relief.webp`). It also traces the outline of the
model from the class tiles and measures the colour of the painted lake over its depth, so that the water runs on without a
seam. `docs/js/render/towns.js` paints the shapes in pieces of 512 px for the current zoom, light and look in a worker, and cuts
the model's outline out; `surroundings.js` keeps the pieces and lays them over the picture.

## Everything that moves

Moving things are small solid models in metres, lit by the sun of the pictures and seen by the same camera
(`docs/js/render/solid.js`). They are painted once per heading, light and variant, and kept; lamps, wakes, smoke, flags and
open doors are drawn live.

| Module in `docs/js/render/` | What it draws |
|---|---|
| `boats.js` | Paddle steamer, motor ship, sailing boats, the mahogany runabout, rowing boat, paddle boards |
| `berths.js` | About 200 boats at their real berths and buoys; those that stay all year lie there in winter too |
| `wheels.js`, `rail.js` | Cars in six shapes (`glassFor`: windows that stand out from every paint), vans, lorries, buses, bicycles; S-Bahn double-deckers and Intercity trains |
| `animals.js`, `birds.js`, `bathers.js` | Cows, donkeys, deer, foxes, cats, hedgehogs, waterfowl and herons; birds in flight; swimmers, divers and parasols |
| `reeds.js`, `christmas.js` | Reed stands and water lilies; the firs with lights and the Chlausmarkt in the farmyard of the Stockengut in December |

Boats and jetties share the scale of the picture, so a ship lies alongside the landing stage. Far away, small boats are drawn
up to 2.2 times larger.

What stands on the ground asks `evalWalkerD16()` in `depth.js` for its depth. The height of the bare ground at each place comes
from `docs/assets/kilchberg_ground.png`, so people and animals walk on the street and not on the roofs or trees before it.

## The living town

People and vehicles share one simulation in `docs/js/town/`. It works in metres on the streets, pavements and paths that are
drawn, decides ten times a second and is drawn smoothly in between.

| Module | What it does |
|---|---|
| `net.js` | Reads the ways and lanes, turns metres into places on the picture |
| `roads.js` | Everything on wheels: gaps, right of way, zebra crossings, room for turning lorries, parking, passing cyclists |
| `walkers.js` | Everybody on foot: the way from place to place, looking before crossing, stepping around each other and around vehicles |
| `buses.js` | Every bus of the public timetable on its real course: weekday, Saturday, Sunday and public holiday, night; waiting at the end of the line, making up for delays |
| `residents.js` | Opens `docs/data/kilchberg_citizens.json`: 2,000 residents in 922 households, and 647 people who come in to work |
| `calendar.js` | What kind of day it is: public holidays, school holidays and lessons in Kilchberg, dawn and dusk |
| `days.js` | The day of every household on any date: work, school, nursery, shopping, sport, visits, holidays; who takes the car, who minds the children |
| `folk.js` | Carries the plans out: people walk, drive, wait for their bus or train, are away, come back |
| `life.js` | What a town needs besides: post, refuse, coaches, through traffic, passengers |
| `story.js` | Puts it into words for the cards in `docs/js/ui/card.js`: a person, a bus, the whole town |
| `town.js` | Keeps all of it in step with the clock and the weather, and hands it to the painters |

### One scale

Kilchberg has 9,528 residents (2025), the diorama 2,000. Everything that counts people is smaller by the same factor of 4.764: who lives in
which kind of household, who works where, who comes in, cars, pupils, visitors of the museum. Timetables, distances and speeds are the real ones.

The traffic that only passes is not made smaller. Its drivers are not people of Kilchberg, and the streets are as long as in reality, so they are not
divided by 4.764. `flow()` in `life.js` takes the daily curve and the number of the counting station on the Seestrasse (14,487 a day) and spreads four fifths of it
over all streets that lead in and out. The Seestrasse alone therefore carries only a quarter to a third of its real traffic: with all of it the junctions jam. Residents drive about as often as the travel survey of the canton of Zürich
says, once per person and working day (`DRIVES` and the part on the car in `days.js`); `tests/audit_days.mjs` checks it.

The figures and their sources stand in `pipeline/data/population_kilchberg.json` (made by `python -m pipeline.population_figures`),
the flats of the building register in `dwellings_kilchberg.json`. `python -m pipeline.generate_citizens` makes the residents from them.

**All residents are invented, and none of them has an address.** Jobs and lives are drawn by lot from the statistics. A real house must never
look as if one knew who lives in it, so these rules hold, and `T1.V15.03` and `T2.V15.09` check them:

- `kilchberg_citizens.json` gives only the part of Kilchberg a household belongs to, one of nine with at least 40 households each.
- Residents appear and disappear on the public way, never at a front door, and every day at another place of their part (`homeOf()` in `residents.js`,
  `homes` in `kilchberg_town.json`). Cars spend every night in another driveway or garage. Offices are only `~Horn/7`: somewhere in Horn.
- Nobody has a name, an age, a job or a family on the page: a card says "Kilchberg citizen", "Worker from Horgen" or "Visitor from Zug" (`whoIs()` in
  `residents.js`), where they are and what their day is like. The file has no names either, only numbers (`cit_0001`, `wrk_0001`).
- Houses have no card. Only what moves, and the scenes of the diorama, can be tapped.
- Whoever is at home is not shown on the map. A parked car says nothing about its owner. There is no search for people.

| | in reality | here |
|---|---|---|
| Residents | 9,528 | 2,000 |
| Employed residents | 4,582 | 962 |
| of them in Zürich / in Kilchberg | 2,588 / 673 | 543 / 141 |
| People who come in to work | 3,082 | 647 |
| Cars | 4,478 | 940 |

With `?t=` the town is computed afresh for stretches of 12 seconds after a run-up of 20, so the same `t` shows the same town.

`node tests/audit_town.mjs` runs the town without a browser at twelve moments of the week. It fails when a vehicle touches a
person or another vehicle, when somebody leaves the ways, jumps, or stands for more than 90 seconds without a reason.
`node tests/audit_town.mjs 2/4 300 20` runs a quarter of the moments for 300 seconds, 20 minutes later than usual.

Walks are rounds (`round` in `days.js`): from home past two or three corners of the town (`net.strolls()`, about a hundred metres apart, on footpaths before
pavements), sometimes with a rest on a bench, and home by another way. Everybody has their usual hours and favourite places, and where others go at that hour
(`meet`) one goes less often. `node tests/audit_walks.mjs` fails when more than eight parties that do not belong together walk in one line.
Who has to be somewhere sets out in time for it: `fit` in `folk.js` takes the length of the real path to places where many go and a good guess elsewhere (`leg.way`, seconds from door to door). The card names the hour at which
somebody is there, and beside it when they leave. `node tests/audit_times.mjs` fails when people come late or a card names an hour that is over.

`node tests/audit_days.mjs` reads the plans of everybody on 24 dates (`1/4 2027`: a quarter of all days of a year). It fails when a small child
is alone, a shop is visited while it is shut, a place does not exist, or the town as a whole does not live as the statistics say.

`node tests/audit_buses.mjs` compares every departure in nine stretches of different days with the timetable (`2/6`: the second of
six parts). Courses, stops and times stand in `pipeline/data/bus_lines_kilchberg.json`; for a new timetable, put the new minutes there,
run `python -m pipeline.bus_timetable`, and `python -m pipeline.town_network` if a course or a stop has moved.

## Picture sets

Everything is painted at twice the final resolution and averaged down.

| Set in `docs/assets/tiles/` | Content | Encoding |
|---|---|---|
| `day`, `sunset`, `night` | trees in leaf | WebP, quality 60, sharp YUV (night overviews 85: a lamp is one pixel there) |
| `{light}_bare`, `{light}_snow` | bare trees; the same under fresh snow | the same |
| `class`, `class_bare` | what each pixel shows: surface code in red, a number per tree in green | lossless |

Each set has `{column}_{row}.webp` (28 × 13 tiles of 1024 px), the half-size level `z1/` and, for pictures, `manifest.json`.
Next to them: `diorama_{set}.webp` (overviews), `kilchberg_depth.png` and `kilchberg_depth_bare.png` (occlusion for moving
things), `kilchberg_ground.png` (height of the bare ground), `kilchberg_surface.png` (surface codes at 0.88 m), `docs/data/kilchberg_lights.json` (lamps and all windows, lit or dark in the picture; `plugins/night_lights.js` switches them on and off).

Surface codes: 0 outside, 1 lawn, 3 forest floor, 4 vines, 5 road and parking, 6 pavement, walls, steps, 7 path, 8 rail,
9 lake, 10 turf, 11 hard court, 12 pool, 13 harbour, 14 brook, 19 trunk, 20–27 leafy crown by species, 30–37 bare branches,
40 hedge, 41 roof, 42 wall and window, 43 other objects.

## Seasons: a look is a day with a snow depth

`docs/js/render/seasons.js` turns a date, a snow cover and a wetness into a *look*. Most looks are exactly one painted set
and are shown as they are. The others are put together per pixel in web workers from the painted sets and the class tile:
every tree flushes and sheds at its own time, leaf colour is multiplied onto the baked light, snow melts from streets first
and from roofs last, wet streets hold puddles. A look is a pure function of date, snow and world position, so tiles meet
without seams. The live site uses the real date and the measured snow depth (Open-Meteo).

## Weather belongs to the model

`docs/js/living/plugins/weather.js`: every raindrop and snowflake has its own spot on the ground, comes down to it along one
fixed slant and ends there. Panning and zooming move the weather together with the houses, and nothing sways. Fog lies
on the lake and in the low ground. Clouds are a thin see-through veil (`docs/js/render/veil.js`): one sheet of mist that repeats
without a seam, made of three fields sliding over each other, denser with more cloud cover and changing over the minutes; it is
painted eight rows at a time and casts its own soft shadow. From close by only the shadow is seen. The
loading bar waits for the clouds, and up to five seconds for the people: behind it the picture is drawn once a second only and
the time goes into these preparations (`setLoading` in `docs/js/render/solid.js`). Test: `tests/tier2_v32_veil.mjs`.

Small boats (`docs/js/sim/vessel_sim.js`): how far beside its way a boat passes moored boats follows from its place on the way alone (`aroundStill`), so it
goes round them in one bow; at the end of its way it slows down and turns within a few seconds (`bowX`, `bowY`: where the bow points). The two paddle boarders of
this file are only there with `?t=`; in the real time of the day those of `rowing.js` go out, on warm dry days. Test: `tests/tier2_v33_boats.mjs`.

Activity seasons, school calendar & weather (32.9): clay tennis runs April–October in dry weather (`>= 6 °C`), natural grass football takes Swiss Winterpause Dec–Feb (`<= 0 °C` or heavy rain `>= 0.55`, playing on in ordinary rain), cyclists keep riding in non-freezing rain (staying home for snow/slush, freezing rain `<= 0 °C`, or `<= -6 °C`), schoolyard recess/PE follows `dayInfo().lessons` (morning-only Wednesdays), court/pitch floodlights run only in evening session hours, sweepers/fountains shut off in frost/snow, and Lindt/Seebad/ducklings/vineyard/fireflies/moths follow realistic seasons & holidays. Test: `tests/tier2_v33_activity_times.mjs`.

Church clock, 3D pedestrians, one-handed umbrellas, cyclists & clean overlays (33.0–33.2): Reformierte Kirche Kilchberg's tower (`7_3.webp`, `z1/3_1.webp`, overviews across all 9 day/sunset/night × leaf/bare/snow sets, plus `pipeline/pixel_shader.py` & `export_animations.py`) drops the baked small solid disc and frozen `10:10` hands in favor of restored Romanesque masonry, slimmed cornice, and a Gothic pointed-arch *Schallöffnung* with iron tie bar, overlaid by a world-UV-locked open-center dark slate chapter ring (`drawReformierteClock`) with watchmaker's `IIII` Roman numerals, 12 gilded half-hour diamonds, and ornate baroque gilded hands on live Zurich time. `drawMiniPersonV2` / `paintPerson` (`docs/js/living/draw.js`, `people.js`) render 16-heading 3D isometric figures with bent knees/elbows, shoes, tapered coats, angle-aware hair/hats, and one-handed umbrella grip (free other arm swinging, J-handle, ribbed dome; fallback shafts in `easter_eggs_big.js`). `33.1` closes the DPR/zoom dead zone between `pedestrians.js` (`cssZoom >= 0.18`) and `easter_eggs_big.js` (DPR-scaled overview umbrella caps below `0.18×`), treats UI rain (`precipMm = 3.4`) as ordinary rain (`wet = 1`, `> 4.5` for heavy downpours) with realistic walker retention (`0.58`), gives umbrellas to school-age kids, walking companions, and Lindt plaza visitors, swaps dark slate-grey umbrella colours for visible hues, and slightly enlarges the canopy (`rx=2.80, ry=1.66`). `33.2` drops the synthetic `0.34` snow fallback when `temperatureC <= 0.5°C` without measured snowpack (`weather.js:computeSnowCover`), preserves `snowDepthM` in `localStorage` cache reads, and locks `FINE = 0.25` in `seasons.js:composePixels` across overview (`step = 8`), `z1` (`step = 2`), and `l2` (`step = 1`) so partial snow, puddles, and leaf litter stay aligned across zoom levels. `drawBicycle` (`docs/js/render/wheels.js`, `traffic.js`) splits everyday upright `'town'` commuters (trousers, jacket, fenders, rack/pannier, hair or urban helmet) from aero `'sport'` road cyclists (drop bars, jersey, bib shorts, vented helmet). Removed cartoonish church bell wave rings (`landmarks.js`, keeping audio tap-to-ring `bellPulls`) and Samichlaus speech bubbles (`samichlaus.js`), leaving ball trails and musical notes intact. Test: `tests/tier2_v33_visuals.mjs`.

## Sound

`docs/js/sound/`: `engine.js` (on and off, ten beats a second), `world.js` (what can be heard now: trains, vehicles, boats, bells,
weather), `ear.js` (the observer's place in space, distance to them in metres, 6 dB less with every doubling of it, direction, echo and high notes), `mixer.js` (voices for the best heard), `bank.js`
(fetches recordings when something near the view needs them, forgets old ones), `kinds.js` (real loudness in dB(A) at two metres; recordings are corrected by their measured `db`),
`make.js` (the town's hum, the motors of the S-Bahn, wind, the humming children of `hum.js` and others that are computed, in the worker `maker.js`). Scenes report facts through `getAudioSignals`: `{ what: 'train', … }`
or a finished source `{ id, sound, u, v, level, shot? }`. Recordings: `docs/assets/sound/`, made by `pipeline/soundscape.py`, only CC0
and CC BY, all named in `CREDITS.md`. Nothing is fetched before the visitor's first click.

People are always heard as a crowd, never as single voices: `CROWDS` in `kinds.js` names 13 mixed recordings (`people`, `crowd`, `children`). The mixer plays
two at a time and replaces one of them every few seconds. A scene says who stands there with `{ what: 'gathering', id, u, v, n, young }`; `world.js` counts
them together with the residents who are there.

## Animals

`docs/js/nature/`: `species.js` (numbers by season, homes, calls, shyness), `land.js` (habitats from `pipeline/habitats.py`), `wild.js`
(what each animal does: feed, rest, preen, sing, flee, follow). `docs/js/living/plugins/nature.js` draws them and passes on their calls.

## Occasions

| When | What | Where |
|---|---|---|
| 1 August 21:15-23:15, New Year's Eve 23:55-00:15 | Fireworks from three places at once: the Sulzergut, a raft off the harbour of Bendlikon, the Breitloo. Nine kinds of shells of up to about 100 m in radius; they light the ground and are mirrored in the lake | `living/fireworks.js`, used by `plugins/easter_eggs_big.js` |
| First Thursday of November, 18:00-20:05 | Räbeliechtli procession of 88 children with lanterns cut from turnips, from the Stockengut to the Schulhaus Brunnenmoos (812 m on the pavements), then singing and stalls. They hum the traditional song on the way (`HUMMED`: one to three verses, pauses of 4 to 11 s, mostly together, sometimes class by class; notes rise over those who hum) and call or giggle in between (`kids.mp3`, a shuffled deck of 26) | `plugins/raebeliechtli.js`, `render/lantern_walkers.js` (one sheet with all looks and steps; `bounds.part` lets `drawDepthMasked` ask for the visible strips only, without reading pixels back), `sound/hum.js` |
| Dry mornings except in winter, 05:45-07:30 | Two families of ducks, off the Navillepark and off the Sulzergut | `plugins/micro_magic.js` |

| Every night, 22:45-01:15 | A lamp in Conrad Ferdinand Meyer's window; written pages fly out and turn into paper birds | `plugins/night_tales.js`, `render/night_tales.js` |
| Clear nights within two days of full moon, 23:15-01:30 | The ghost of Count Plater, in the dress of a Polish nobleman, walks in the park of the Broelberg with the flag of Poland. Calm and dignified: no jokes about him | `plugins/night_tales.js`, `living/moon.js` |
| December to February, 18 minutes after dusk until 21:30 | The windows of the Reformed church colour the ground | `plugins/night_tales.js` |
| Snow, 09:00-17:00 | Fifteen children with sledges on the meadow beside the Tannenweg (84 m long, 17 m down) | `plugins/sledding.js` |
| 6 December, 16:45 to midnight | Samichlaus, Schmutzli, their donkey and two helpers walk 11.3 km through the village and stop at 60 places | `plugins/samichlaus.js`, `render/samichlaus.js` |
| 20 June and 19 July, 09:00-18:30 | The ghost of the Minerva, first steamship on Lake Zurich (launched 20 June 1835, first trip 19 July 1835), stops off Bendlikon at 09:20, 13:20, 14:42 and 17:20; rowing boats bring the passengers | `plugins/lake_events.js`, `sim/lake_events.js` |
| Tuesday and Thursday, 08:15-11:35, not in a storm | Research boat of the Limnological Station takes water samples at three places | `plugins/lake_events.js` |
| May to 20 September, from 09:00 (June to August until 21:00, else 19:00) | Seebad Kilchberg: two rafts, octopus, buoys, people on towels, slide, and jumps from the tower on its platform. The site itself (roofs, pool, jetties, tower, slide) is painted by `pipeline/seebad.py`, measured from the 2022 aerial photo | `plugins/seebad.js`, `sim/seebad_day.js`, `render/seebad.js` |
| The same days, when the Seebad is more than about 40 % full (a hot Saturday from about 11:30 to 18:30) | Up to about 40 people bathe at the Sulzergut and at the Navillepark: towels on the lawn, some get up, climb in, swim a round and come back. At the weekend about a quarter of the residents and guests who go bathing walk to one of the parks | `plugins/park_bathing.js`, `sim/park_bathing.js`, `bathingPlace` in `town/days.js` |
| 3 April to 18 October, every hour | Ships of the ZSG at the pier in Bendlikon, by the published timetable of 2026: to Rüschlikon and Thalwil at 10:57 to 19:57, to Zürich at 11:02 to 20:02. In winter three to seven calls a day, as in the Swiss timetable at "Kilchberg ZH (See)". The long lake cruise and the paddle steamers go by further out without stopping. Near the stage the ships go parallel to it (`alongside`). New timetable: change `sim/ship_timetable.js` | `sim/ship_timetable.js`, `sim/vessel_sim.js`, `plugins/vessels.js` |
| April to September, every morning 06:20-07:05; small boats March to October until about 08:20; not in fog, a storm, heavy rain, or on the day of the Seeüberquerung | Rowing crews from the clubs at the Mythenquai: an eight with its trainer in a motorboat, and by the date some fours, doubles and singles. Up the lake along the shore outside the moored boats, back 200 m out; the motorboat stays on the side of the shore, because the megaphone may only be used towards the lake (rules of the lower lake) | `plugins/rowing.js`, `sim/rowing.js`, `render/rowing.js` |
| May to September, 09:00-20:00, by warmth, hour and weekday | People on paddle boards, up to 20 or so on a hot Saturday: alone, in twos, with a dog, with a child; they start at the shore and go round their bay | the same files |
| Second Sunday of August, 07:30-09:50, not in a storm | Seeüberquerung: boats take the swimmers to Küsnacht (07:45 to 08:16), they start together at 08:45, swim in one big group and arrive at the Seebad between 09:28 and 09:33; the first passenger ship comes at 10:57 | `plugins/lake_crossing.js`, `sim/lake_crossing.js`, `render/lake_crossing.js` |
| First Friday of June, 09:40-21:30 | Schnällschte Chilchberger, the 60 metre race of the children, on the running track at the Schulhaus Brunnenmoos: put up 09:40-11:40, 57 children in ten groups, heats every four minutes from 17:00, finals every five from 18:30, medals from 19:24, food on the school yard until 20:30. The spectators are residents and visitors (`race` in `town/days.js`); the times are made up | `plugins/sprint.js`, `sim/sprint_day.js`, `render/sprint.js` |
| Thursday to Saturday of ISO week 33 (the last days of the summer holidays), in the model every year | Dorffest on the school grounds by the Alte Landstrasse: built from Wednesday 07:00, open Thursday 18-24, Friday 17-02, Saturday 13-02, taken down on Sunday 08:00-14:30. The guests are residents and visitors who go there by `town/days.js` (`D.fest`); as many are drawn as the town has sent. Next real one: 19-21 August 2027 | `plugins/dorffest.js`, `sim/dorffest.js`, `render/dorffest.js`, `sound/fest.js` |
| First Saturday of September, 05:40-19:50 | Kilchberger Schwinget on the meadow at the Stockengut: helpers build it 05:45-06:56 and take it down from 17:52; wrestling 08:10-15:40, last bout 16:30, prize giving 16:50 | `plugins/schwinget.js`, `sim/schwinget_day.js`, `sim/schwingen.js` |
| 19 September, passing the station at 12:12, 14:16, 19:12 and 21:16 | The Churchill Red Arrow (RAe 4/8 1021), on the day of Churchill's speech in Zürich in 1946, without a stop. The real train makes round trips with a meal along the lake on other days; the minutes are made up | `plugins/trains.js`, `sim/red_arrow.js`, `render/red_arrow.js` |
| At any time, when the phone is shaken or the map is dragged quickly left and right | Snow globe (not listed in the album): snow whirls, sinks, lies on the ground and the roofs for about 20 seconds and thaws. Off with `?t=`. While it runs, tiles that already have a picture get the new look one after the other, so that it stays smooth | `ui/snow_globe.js`, `tiles.js` (`unhurried`) |

Things that stand behind trees or houses may set `cover` (an object that stands for them, or null if they move) next to `depthMasked`: they are then clipped along an
outline that is worked out once (`drawCovered` in `render/depth.js`), without copying points out of a canvas. That is much cheaper for large things.

People of such scenes are told to the town with `town.setExtras(list)`: vehicles stop for them like for anybody else. The roadster and the cyclist start
at a place on the map; no address belongs to them. All of this is checked by `tests/tier2_v22_occasions.mjs` and the `tests/tier2_v23_*.mjs`.

## Cinema mode

Button Cinema, key H, or `?cinema=1` for a screen in the background. The map films itself for as long as nobody stops it (H, Esc, Exit Cinema or leaving full screen).

- `docs/js/ui/cinema.js` decides and moves the camera. `createDirector` picks the next shot: something that moves (train, ship, boat, bus, car, person, bird, animal), a scene
  that goes on now (`scenesNow`: football, bathing, rowers, and the special things of the day), a flight along a road or the shore, a place, or the whole village. It remembers the last 80 shots.
- It shows the present and nothing else: it never changes the time or the weather. What goes on at that moment is shown, but nothing gets a stamp while it runs.
- A scene is found by its sound signals (`getAudioSignals`), which tell where it is even when nobody looks. Animals come from `getAnimals()` of the plugin `nature`.
- `docs/js/render/lens.js` paints what lies between two shots (a whip, or a flight up over the village and down again) from the overview picture, plus the soft upper and lower edges.
  What is soft within a shot lies on a small canvas of its own over the picture (`layer`), so the picture is only read, never painted over. The soft edges are left out when the pictures come too slowly.
- To the rest of the app a film counts as a moving view (`moving` in `getCamState`): nothing is prepared for tapping, finished pictures of standing things are used again while zooming, and `pace.js` may paint less finely,
  which it changes only while the old picture flies away. In that moment the scene below is not drawn at all (`filmCovers`).
- Smoothness: a shot that follows nobody moves in a straight line by whole pixels of the screen with every sixtieth of a second (`line`), and its zoom moves quickly and then rests (`zoomAt`).
  Do not let the zoom creep during a pan: the ground would be painted anew all the time and lose and regain its sharpness.
- Long takes: `director.go` hands the camera on to something else that moves in the picture (`world.near()`), up to four times without a cut. `soon` knows what is about to happen
  (a train comes in, a ship comes alongside, the hour strikes) and the camera leaves the present shot for it. Birds and animals are followed only where something goes on around them (`lively`).
- The whole picture is tilted back and leans into turns with a CSS transform on the canvas (`leanFilm`), enlarged by just so much that no corner is empty. It goes back to flat as soon as somebody touches the map.
- While something is followed, the surroundings are soft and it stays sharp. High flights go through clouds, which are painted once (`paint` in `lens.js`).
- The view never leaves the map (`hold`). Flights between shots use `filmMap()` in `app.js`: the overview with the towns around it painted in, because the overview alone is empty there.
- Dragging, zooming or tapping takes over. It goes on after 8 seconds without a touch, or 25 when somebody is followed. N shows the next shot. With reduced motion there are only fades. With `?t=` the camera stays still.
- Test: `tests/tier2_v29_cinema.mjs`.

## Tapping, following, the album

- `hitTest()` in `living/engine.js` finds what was tapped. A thing with `moves: true`, or of a kind in `MOVES` (`app.js`), is followed at once; the
  camera keeps it in view until the visitor drags the map or it is gone (things 2.5 s, residents 20 s, for example at home). Pinching only changes the zoom.
- While a finger is down that may still be a tap (`cam.tapping`), plugins must keep their lists of what can be tapped, even though the camera counts as
  moving. What was under the finger when it came down is what was meant. A finger may slip 12 points.
- An arrow stands above whoever is followed; buildings and trees hide them like everybody else. `citizenSim.whereIs(id)` gives the place between two steps
  of the simulation, as people are drawn, and null when nobody can see them. Tests must tap with time between down and up, not in one moment.
- The closest zoom is 2x (`MAX_ZOOM` in `camera.js`). Above 1.25x the tiles are enlarged smoothly.
- A tap on the tower of a church (`plugins/landmarks.js`) rings the bells of that church for 26 s (`shared.bellPulls`, played in `sound/world.js`).
- `docs/js/ui/album.js` is the Kilchberg album. Each entry says what earns the stamp (`is`, `seen` or an inspectable with `egg`) and how to get back there
  (`date`, `time`, `weather`, `at`, `meet`). It is a hunt: before something is found the album shows only `riddle`, and
  one after the other the two texts of `hint` when asked (who it is, how to get there); afterwards the name, the `story` and the exact `when` and `where`. A riddle may tell
  the exact hour or the exact place, never both: at least one of them has to be worked out. The roadster and the cyclist are not listed on purpose. Stories must be true; what is only so in the diorama says so. What a visitor found is kept only in their own browser (`kilchberg.album` in the local storage).
- **All texts for visitors are short, plain and factual.** No poetry, and riddles only in the album.

## Guardrails

1. **Determinism**: `?t=<seconds>` gives the same picture every time, with no network calls and no `Math.random()`. `?t=` without
   other parameters is a day in summer, sunny. `date=YYYY-MM-DD` and `time=HH:MM` choose another moment.
2. **Opaque train and bus roofs** through the depth map (`depthSlopeVert`, `extraVertPx`).
3. **Station boards and clocks** are drawn before passing trains.
4. No paragliders; slow SUPs, none at night; the four-petal municipal flag; no clock on St. Elisabeth or the Gemeindehaus.
5. **60 fps**: one animation loop, no radial gradients per frame, heavy work in workers.
6. **Sound comes from what is there** (`docs/js/sound/`, below): each thing has its real loudness
   at two metres and loses 6 dB with every doubling of its distance in space to an observer who hovers over the
   middle of the view, higher the more one sees, in the picture or outside; beside the picture it is
   heard on its own side only; from high above all of it melts into the hum of the town. Footsteps are not heard.
7. `window.__dioramaDebug` and the exports of `docs/js/sim/` are used by the tests.
8. **Sizes**: every tile under 500 KB, `docs/` under 600 MB (GitHub Pages allows 1 GB).
9. No `localhost` addresses in anything a visitor reads; never commit `.agents/`.

GitHub Pages serves `docs/` from `main`: a push to `main` is live within minutes.

---

# Project Extension: v17 Performance Optimization (Zero Quality Degradation)

## Feature Inventory (v17)
Every Survey feature from `explorer_survey_1`, `explorer_survey_2`, and `explorer_survey_3` is assigned a milestone (0 unassigned).

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| F11 | Loading & Startup Pipeline Optimization | Staged 3-phase progressive live boot (preserving synchronous `/?t=` E2E parity), Web Worker `loadDepthMap()` (`createImageBitmap` + `OffscreenCanvas` + transferable buffers), single shared `3496×1536` `diorama_day.webp` readback across `buildWaterMask`/`initSurfaceMask`/`initFromDayImage`, lazy `buildTileableNoiseLUT` & lazy live-summer `initFromDayImage`, `<link rel="modulepreload">` / `<link rel="preload">` / non-blocking Google Fonts in `docs/index.html`, `createImageBitmap` overview decode + idle-gated other-mode preloading | M_PERF_1 | survey_1, survey_3 |
| F12 | Time-Budgeted Seasonal Tile Shading & Tile Streamer | Pool scratch canvas & X-LUT typed arrays in `seasons.js`; raise `TILE_CACHE_MAX` from 56 to 128; cap interactive (`fixedAnimTime === null`) `getSeasonalTile()` misses to 1 tile/frame with Z1/overview fallback + `scheduleDraw()` (keeping `?t=` 100% synchronous); add `tileMgr.isViewportCovered()` to skip redundant overview/backdrop overdraw; optimize `drainQueue()` | M_PERF_1 | survey_1, survey_2, survey_3 |
| F13 | Surroundings Synthesis, LRU Caching & Motion Gating | Add bounded LRU caches (6–9 slots) for `fitCollarCanvas` and `farCanvas` in `surroundings.js`; reuse scratch `Float32Array` buffers; skip `synthContinuationPixel()` in `ensureFitCollar()` for `dM < -24` or `dM > 96`; preserve geometric `emptyChunkKeys` across mode/season/weather switches; motion-gate `buildCollarChunk()` during active interactive pan/zoom (`syncBuild` for `?t=`); pool evicted chunk canvases; add lightweight `isMaskReady()`/`getPendingCollarChunks()` getters | M_PERF_1 | survey_2, survey_3 |
| F14 | Weather Fog/Snow & Glow Canvas State Optimization | Bake unit-alpha Bayer patterns in `docs/js/living/plugins/weather.js` (`getBayerPattern`) and apply `globalAlpha = bA` in `fillBayerBand()` (zero gradients, zero `Math.random()`); batch Snow Plane 1 & Plane 2 `fillStyle` switches (580 -> 4); fast-path `blitGlow()` in `docs/js/living/draw.js` when `rotRad === 0` | M_PERF_1 | survey_2, survey_3 |
| F15 | Time-of-Day, Clock/Weather, Input & LivingEngine Steady-State Optimization | Cache Zurich TZ offset in `clock.js` (1000ms); single `clockSnap`/`weatherSnap` per frame; coalesce `#clock-scrub` `input` events; cache `viewportRect`/`minimapRect` in `resizeViewport()`; dirty-check `updatePins()`; lazy `p95FrameMs`; X-LUT + `Uint32Array` in `depth.js:drawDepthMasked()` (preserving all M1 depth invariants); lazy `_refreshLivingCounts()`, shared `getDrawableVehicles()`, guard duplicate `vesselSim.updateToTime()` / `street_lighting.refreshState()`, remove no-op `groundShadowDrawable` push | M_PERF_1 | survey_2, survey_3 |
| F16 | Before/After Perf Benchmark, 12-State Visual Parity & Live Deployment | Create `tests/perf_benchmark.mjs` measuring cold load (TTFF/TTI), pan/scroll FPS & p95, zoom FPS & p95, time-of-day switch latency, season/weather switch latency, and 12-state deterministic PNG pixel parity (`/?t=10` `maxAbsDiff === 0`, others `<= 1`); capture unmodified `cd2412d` baseline; verify after-optimization speedup + 100% E2E pass (17 suites / 184 tests) + `verify_quality.py`; push to `origin/main` & confirm live HTTP 200 | M_PERF_0, M_PERF_1 | survey_1, survey_2, survey_3 |

## Milestones (v17)

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M_PERF_0 | Baseline Performance Benchmark & Visual Parity Harness | F16 (harness + unmodified `cd2412d` baseline capture) | none | DONE (`tests/perf_benchmark.mjs`, baseline in `/tmp/kilchberg_perf_baseline`) |
| M_PERF_1 | Full Performance Optimization Pass & Verification Wave | F11, F12, F13, F14, F15, F16 (after benchmark, parity, full E2E, 5-agent verification wave, push & live HTTP 200) | M_PERF_0 | DONE (5/5 unanimous Iter 2 Gate PASS; 12/12 maxAbs=0 parity; 184/184 E2E; deploying to origin/main) |

## Code Layout (v17)
- **M_PERF_0**: `tests/perf_benchmark.mjs` (new; baseline JSON + PNGs written strictly outside git to `/tmp/kilchberg_perf_baseline`)
- **M_PERF_1**: `docs/index.html`, `docs/app.js`, `docs/js/tiles.js`, `docs/js/render/{depth,seasons,surroundings}.js`, `docs/js/living/{clock,weather,context,engine,draw,index}.js`, `docs/js/living/plugins/{weather,traffic,street_lighting,vessels,pedestrians,atmosphere}.js`

---

# Project Extension: v18 Directed 24h Timelapse & World Loading Progress Bars

## Brainstorm & Architecture Synthesis
Based on 3 parallel codebase surveys (`explorer_survey_v18_1`, `explorer_survey_v18_2`, `explorer_survey_v18_3`):

### Root Causes Diagnosed
1. **Old 24h timelapse dragged** because (a) `liveAnimSec` stayed at 1× while the clock jumped 2,880×, (b) `clock.setManualMinutes()` fired `jumpNonce++` every rAF frame causing `VesselSim` 70-step resets and `TrafficSim` `forceSync` 60×/sec, (c) flat linear 30s sweep with zero camera choreography or slow-downs, (d) blocking `switchLightingMode()` dimmed the canvas, cancelled camera motion, and popped uncached tiles/surroundings at dawn/dusk, and (e) `loop: true, returnToPresentOnStop: true` snapped back instead of continuing after 24h.
2. **Initial world load had zero visual progress feedback** across ~9–11 MB of overview WebP, 16-bit depth PNG, masks, surroundings, living world, and viewport tiles.

### Chosen Architecture (Hybrid Precomputed Director + Bounded Path Pre-Warm + Dual-Mode Twilight Render)
1. **Initial World Loading Progress Bar (`#boot-loader`)**:
   - Embedded directly in `docs/index.html` with critical inline `<head>` CSS (zero blank flash).
   - Synchronous `<head>` script adds `html.deterministic-boot` whenever `?t=` is present (`display: none !important`), guaranteeing **0-diff `/?t=10` PNG parity**.
   - Driven by 6 real weighted boot milestones (`core` 10%, `overview` 25%, `depth` 20%, `masks` 15%, `living` 15%, `tiles` 15%, with 12s fail-safe ceiling), monotonically advancing 0% → 100%, fading out smoothly after the first complete living frame.
2. **Directed 24h Timelapse (`timelapse_director.js` + `timelapse_postcard.js`)**:
   - **Precompute Phase (`#timelapse-prep-overlay`, 0% → 100% real progress bar + Cancel)**:
     1. `0–15%`: Deterministically compile a ~32s (configurable via `durationSec`), 1,920-sample storyboard spanning **exact `1440.0` virtual minutes (`t0` → `t0 + 24h`)**, anchored to Kilchberg's real solar elevation curve (`computeSolarElevationDeg`) and SBB/ZSG timetables (`:04/:12/...` S-Bahn, `:15/:45` ZSG lake steamer). Includes opening pull-out, 6 dynamically ordered chapters with dramatic speed-ups (`140×–360×`) and scenic slow-downs (`6×–14×`) + smooth Catmull-Rom `(u, v, logZoom)` camera zooms/pans across iconic landmarks (Bendlikon Bay, Bahnhof Kilchberg, Lindt/Schooren/Pier, Kirche/Gemeindehaus/Sanatorium Ridge, Morfanlage/Village Core Golden Hour, Starry Night Panorama), and closing deceleration to `t0 + 24h`.
     2. `15–45%`: Preload & decode all 3 lighting overviews (`day`, `sunset`, `night`) and tile manifests.
     3. `45–70%`: Pre-build `surroundingsRenderer.buildForMode()` for all 3 modes + seasonal/snow overview shading if non-summer/snow active.
     4. `70–95%`: Pre-warm bounded camera-path close-up tiles via `tileMgr.prewarmTiles()` (`<= 48` decoded tiles + optional blob cache, strictly respecting `MAX_CACHED_TILES = 128`).
     5. `95–100%`: Clean initial simulation sync at `t0` → fade out compute bar → launch buttery smooth 60fps playback!
   - **Smooth 60fps Playback & Dual-Mode Twilight Render**:
     - `clock.advanceTimelapseMinutes(deltaMin, meta)` advances `manualMinutes` + day rollover **without** incrementing `jumpNonce++`.
     - `vessel_sim.js`, `traffic.js`, `pedestrians.js` scale entity motion smoothly (`motionRate` `1.8×–14×` via bounded substeps) without 60Hz full resets.
     - `app.js` renders continuous dual-mode twilight crossfades (`primaryMode` + `secondaryMode` + `blendAlpha`) without calling blocking `switchLightingMode()` or dimming `.mode-switching`.
     - `camera.js` `setDirectorPose(u, v, scale, vx, vy)` drives silky clamped camera motion.
     - YouTube-videoclip HUD (`#timelapse-hud`, non-overlapping with `#hud-coords` and `.nav-overlay`) shows chapter title, live Zurich clock + Day `+1`, speed badge (`240×` / `Slow-Mo 8×`), timeline progress bar with chapter/solar ticks, Play/Pause, Skip Chapter, and Exit/Stop.
   - **Seamless Continuation After 24h**:
     - Default `loop: false, returnToPresentOnStop: false`. On natural completion at `t0 + 24h`, clock continues forward at `1×` (`speedMultiplier = 1`, `presetOverride = 'auto'`), camera smoothly releases back to interactive control, and `#timelapse-hud` hides.

## Feature Inventory (v18)
Every Survey feature from `explorer_survey_v18_1`, `explorer_survey_v18_2`, and `explorer_survey_v18_3` is assigned a milestone (0 unassigned).

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| F17 | Initial World Loading Progress Bar | `#boot-loader` + `#boot-progress-bar` in `docs/index.html`/`docs/styles.css`/`docs/app.js` driven by 6 real weighted boot milestones (0→100%), crisp 90s SVGA Swiss styling, zero-flash inline `<head>` CSS, `.deterministic-boot` suppression for `/?t=10` 0-diff parity, `window.__dioramaDebug.loading` telemetry | M_V18_1 | survey_1, survey_2, survey_3 |
| F18 | Deterministic 24h Director Storyboard & Precompute Engine | New `docs/js/ui/timelapse_director.js` + `tileMgr.prewarmTiles()` (`<= 48` decoded tiles, strict `<= 128` cache cap) + `#timelapse-prep-overlay` real 0–100% progress bar + Cancel/Escape abort | M_V18_1 | survey_1, survey_2 |
| F19 | Smooth 60fps Timelapse Playback & Dual-Mode Twilight Engine | `clock.advanceTimelapseMinutes()` (no `jumpNonce++` spam), smooth scaled entity motion in `vessel_sim.js`/`traffic.js`/`pedestrians.js`, `camera.setDirectorPose()`, dual-mode twilight crossfade in `app.js`/`tiles.js`, audio ducking on high-speed sweeps | M_V18_1 | survey_1 |
| F20 | YouTube-Videoclip HUD & Seamless Post-24h Continuation | `#timelapse-hud` (chapter title, clock + Day `+1`, speed badge, timeline scrubber, pause/skip/exit; never overlaps `#hud-coords`/`.nav-overlay`; never uses `#modal-overlay`/`#plate-modal`), seamless `+24h` 1× continuation on natural finish, backwards-compatible `timelapse.start({ startMinutes, durationSec, skipPrep })` for `perf_benchmark.mjs` | M_V18_1 | survey_1, survey_2, survey_3 |
| F21 | v18 E2E Suite, Visual Verification & Live Deployment | New `tests/tier2_v18_timelapse_loading.mjs` (`T2.V18.01`–`T2.V18.08`) registered in `tests/run_e2e.py`, 5-beat visual screenshot verification, full 18-suite E2E pass + `verify_quality.py` + `perf_benchmark.mjs`, push to `origin/main` & confirm live `https://mad-greg.github.io/pixel-art/` | M_V18_1 | survey_3 |

## Milestones (v18)

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M_V18_1 | Directed 24h Timelapse, Initial Loading Progress Bar, E2E Suite & Deployment | F17, F18, F19, F20, F21 | none | DONE (5/5 unanimous Iter 2 Gate PASS; deploying to origin/main) |

## Interface Contracts (v18)
1. **Initial Loading Progress Bar**:
   - DOM: `#boot-loader` (NEVER `#modal-overlay` or `#plate-modal`) with `#boot-progress-bar` (`role="progressbar"`, `aria-valuemin="0"`, `aria-valuemax="100"`, `aria-valuenow`), `#boot-progress-label`.
   - `window.__dioramaDebug.loading`: `{ done, visible, percent (0..100), progress (0..1), stage, label, milestones, elapsedMs }`.
   - Under `/?t=`: `html.deterministic-boot` hides `#boot-loader` before first paint; `/?t=10` PNG parity `maxAbsDiff === 0`.
2. **Directed 24h Timelapse**:
   - Preserve `#btn-timelapse`, `#btn-postcard`, all postcard exports, and existing `window.__dioramaDebug.timelapse` keys (`running`, `paused`, `progress`, `elapsedSec`, `durationSec`, `loop`, `startMinutes`, `currentMinutes`, `start(opts)`, `stop(opts)`, `toggle(opts)`).
   - DOM: `#timelapse-prep-overlay` + `#timelapse-progress-bar` (`role="progressbar"`, `aria-valuenow`) + `#timelapse-cancel-btn`; `#timelapse-hud` (playback bar, chapter title, speed badge, controls) — never overlapping `#hud-coords` or `.nav-overlay`.
   - Additive `window.__dioramaDebug.timelapse` keys: `phase: 'idle'|'computing'|'playing'|'paused'`, `computeProgress: 0..1`, `prepProgress: 0..100`, `prepStage: string`, `virtualMinutesElapsed: 0..1440`, `currentTimeScale: number`, `motionRate: number`, `currentBeat: { id, label, mode, kind } | null`, `script: { totalDurationSec, totalVirtualMinutes, beats: [...] } | null`, `cancelPrep()`.
   - Natural completion at +24h leaves clock at `t0 + 24h` (+1 day) advancing at `1×` (`speedMultiplier === 1`), `phase === 'idle'`, camera unlocked.

## Code Layout (v18)
- **M_V18_1**:
  - `docs/js/ui/timelapse_director.js` (new)
  - `docs/js/ui/timelapse_postcard.js`
  - `docs/js/living/clock.js`
  - `docs/js/sim/vessel_sim.js` (people and traffic: `docs/js/town/` since then)
  - `docs/js/tiles.js`, `docs/js/camera.js`
  - `docs/index.html`, `docs/styles.css`, `docs/app.js`
  - `tests/tier2_v18_timelapse_loading.mjs` (new), `tests/run_e2e.py`


