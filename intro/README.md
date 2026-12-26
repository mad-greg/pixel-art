# Down the Dorfstrasse

A bicycle ride through Kilchberg ZH, seen through the rider's eyes: from the Reformed Church on the hill, over the railway viaduct, to the
harbour at Bendlikon. It is the same village, built from the same swisstopo open data, as the live diorama at kilchberg.glowaty.pl, here ridden as a film. There are two, and an intro in five cuts:

- **`kilchberg_ride_pixel.mp4`** (64 s) - in the world of the diorama: pixel art in its own colours, with motion blur, and flights over the living diorama itself.
- **`kilchberg_ride.mp4`** (46 s) - the same ride, path-traced as if it were real.
- **`kilchberg_intro.mp4`** (52 s) - the pixel world in six pairs of eyes: cyclist, train driver, chocolate maker, boat driver, a red kite round the church tower, and somebody taking a run-up at the Seebad.
- **`kilchberg_intro_sail.mp4`** (52 s) - the same, with a racing skiff in place of the motorboat: one on the wire, a red gennaker, and a gybe in front of the Alps.
- **`kilchberg_intro_solo.mp4`** (52 s) - the same skiff with nobody to be seen on it.
- **`kilchberg_intro_yacht.mp4`** (52 s) - a classic little sloop with a white hull, a varnished deck and two cream sails. The chocolate maker's arm is whole here.
- **`kilchberg_intro_tennis.mp4`** (52 s) - the cut to use: the same with a tennis rally by the lake in place of the chocolate maker, the flights over the diorama filmed in its newest state, and a song.

All 1920 x 1080, 24 fps, stereo; `make.sh` writes them here. Only the finished intro is kept in the repository, in a size for the web: `kilchberg_intro_tennis_web.mp4`. Times below are those of `kilchberg_ride.mp4`.

| | Passage | What happens |
|---|---|---|
| 0:00 | **Kirche** | Eyes open beside the church, bells ringing. A few pedal strokes past the stone wall, a look up at the tower, then the hill takes over. |
| 0:10 | **Kurve** | Freewheeling into the first bend, the lake appears between the roofs. An oncoming car. |
| 0:19 | **Schulhaus** | The steep left-right past the house with the zigzag roof, leaning in. |
| 0:27 | **Viadukt** | Over the tracks at 40 km/h with the sun ahead, an S8 passing underneath and a red roadster coming up the hill. |
| 0:37 | **Bendlikon** | The street runs out at the quay. Brakes, a foot on the ground, gulls, and the steamer sounds its horn. |

Every cut is a blink.

## How it is made

There are no downloaded models, photographs of the place, motion capture or sound recordings. The one photographic input is the aerial image, which tints the ground.

1. **Place** (`fetch.py`, `rasters.py`, `geo_*.py`) - 0.5 m terrain, the LiDAR surface model, 3D building shells, road and rail lines. The shells are
   dressed with modelled windows, shutters, doors and eaves; trees and hedges stand where the LiDAR saw them, grown by a small branching model; the
   hills across the lake and the Alps are real terrain, lowered by the curvature of the Earth.
2. **Performance** (`ride.py`) - the ride is baked before anything is drawn: speed, line on the road, lean from v²/r, steering, crank, road roughness, gaze and
   blinks, at three shutter moments per frame. Picture and sound both read this one track.
3. **Light** (`scene.py`, `mats.py`, `render.py`) - Blender Cycles, 4 samples per pixel, equisolid fisheye, an October morning at 10:10 with a
   physical sky. Haze is part of the materials, so the air costs nothing extra.
4. **Post** (`post.py`) - since the path of the eye is known exactly, each frame looks up its six neighbours through it. That cleans the few samples *and*
   builds the 1080p picture from 720p renders. Then dust in the sun, glare, eyelids, AgX, lens fringe and grain.
5. **Sound** (`audio.py`) - synthesised. Bells, cars, train, gulls and steamer are sources in the same world as the picture; the travel time to each ear
   gives Doppler shift and direction. Freewheel clicks come from the wheel angle, chain noise from the crank, the brakes from the deceleration.

What is real: the course and slope of the road, terrain, position and shape of buildings, tree positions, railway, viaduct, skyline. What is invented:
facade colours, window layouts, signs, parked cars, boats, the weather, and the rider.

## The pixel version

The ride, its speed, gaze and blinks are the same. The picture is made differently:

1. **Facts, not light** (`px_gbuf.py`) - Blender only reports distance, direction, sun or shade, and what each point is made of.
2. **Painting** (`px_shade.py`) - 640 x 360 pixels. Roof tiles, shutters, leaves, cobbles and waves are drawn as texels fixed to the world, in flat tones with dark
   outlines, dithered into the 256 daytime colours of the diorama. Every house has the wall and roof colour it has there (`px_geo.py` reads them off its tiles).
3. **Speed** - the pixels are enlarged three times and then smeared along their true motion. What the eye rests on stays a crisp pixel; what rushes past streaks.
4. **The diorama itself** (`px_path.py`, `px_dio.js`, `px_film.py`) - opening, ending, and the stretches of road between the passages. Its own app draws them, with its
   trains, cars and boats, at a clock set from outside; the rider is its own cyclist, hidden by houses and trees through its depth map.

## The intro

`./make.sh intro` cuts 52 seconds to a tune at 144 beats a minute. That is exactly ten frames a beat, so every take, whip and cut lasts whole beats.
It falls out of the sky over the whole diorama on to a rider on Alte Landstrasse, as it will rise over it again at the end. The takes open on Alte Landstrasse, on the stretch with the parking bays south of the church: the lake and the Alps through a long lens, drawn back twice on the beat until the rider is in the picture. The S8 is seen coming into the station before the film goes through its windscreen into the cab.

- `pov_props.py` models what the others need: the cab of the S8, a varnished motorboat, the kite, arms and legs, and places the ride never came close to: the Seebad with its jetties, raft and diving tower, the station platforms, the church tower with its clocks, children waving from the viaduct.
- `geo_alte.py` builds that stretch (carriageway, bays, wall and pavilion), the Alps behind the lake in finer steps, and the cyclist seen from outside, with legs that turn. The highest peaks stand a third taller than in nature.
- `people.py` makes everybody in the film, from the crowd on the platform to the hands on the handlebar: faces with eyes, brows, nose, lips and ears, five-fingered hands, hair, clothes and hats. Skin and chocolate get tones of their own beside the 256 colours of the diorama.
- `geo_choc.py` builds the chocolate maker's shop, with fountains, pralines, two customers and a window. The shop is invented and stands nowhere: we get there and away through nothing but blur, and the view is only a hint of a lake. First we look at the chocolatier, then through their eyes.
- `geo_tennis.py` builds a clay court with two players and `pov_tennis.py` plays the rally on the beat: she serves past the lens on one, we return, she volleys, and our smash flies off with the camera behind it. The real court by the lake is hidden among trees, so the film's own lies a little further north on open shore; the whip pans before and after show the real one, with the same two players on it. `RIDE_SCENE=choc` brings the chocolate maker back.
- `geo_sail.py` builds the skiff. `./make.sh sail` puts it in place of the motorboat and renders only the pictures with a boat in them; `./make.sh solo` does so without crew and hands. `geo_yacht.py` builds the sloop; `./make.sh yacht` sails with it.
- `pov.py` is the performance. Everything that moves by itself is a *rig* with a pose per frame; the takes also meet each other: the boat passes the steamer, and the jumper sees the boat and the kite.
- `pov_scene.py` draws the fact pictures, `px_pov.py` paints them with the brushes of the pixel version; each rig smears along its own motion.
- `pov_path.py` and `px_dio.js` film the diorama for the whips and the way up; `pov_film.py` paints the same models into it in its own projection, adds spray, splash, the lake from below and the title, and cuts it all together.
- `pov_song.py` lays a song on the film instead of the chip tune (`SONG=song.mp3 ./make.sh song`): it measures the beat, lets the song run a touch slower or faster, like a record, until it is exactly 144, puts its first beat on 0:00 and so on the cuts, and keeps the sounds of the place under it. The song itself is not in the repository.
- `pov_audio.py` writes the chip tune and the sounds of the place. No recordings.

## Build it again

Needs Python 3.13, `ffmpeg`, about 15 GB of disk, and patience: roughly three hours on four CPU cores, nearly all of it in the render.

```sh
python3.13 -m venv .venv && .venv/bin/pip install -r requirements.txt
PY=.venv/bin/python ./make.sh                 # data world film post sound mux
PY=.venv/bin/python ./make.sh sound mux       # only some steps
PY=.venv/bin/python ./make.sh pixel           # the pixel version, once data and world are there
```

The pixel version also needs Node with Playwright, another 20 GB while it works, and about an hour and a half.

The render can be stopped and started again; finished frames are kept. For a single test frame: `cd src && python render.py ../build/try 16 1280 720 816 816 1`.

## Credits

Geodata © swisstopo (swissALTI3D, swissSURFACE3D, SWISSIMAGE, swissBUILDINGS3D 3.0, swissTLM3D, DHM25).
Diorama artwork, palette and app: [pixel-art](https://github.com/mad-greg/pixel-art), kilchberg.glowaty.pl.
The approach - a baked performance feeding both picture and sound, blinks as cuts, haze in the materials, neighbour frames reprojected through the known camera
path - follows [Squirrel View](https://github.com/Zambrini/squirrel-view-opus-5-6) by Zambrini (MIT). The code here was written anew for this film.
