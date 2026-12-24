#!/usr/bin/env bash
# From open data to finished film. Every step can be stopped and started again; the render skips frames that are already there.
#   PY=.venv/bin/python ./make.sh            all of it
#   PY=.venv/bin/python ./make.sh film       only one step: data world film post sound mux
#   PY=.venv/bin/python ./make.sh pixel      the pixel version (after data and world; needs node with playwright, and DIORAMA_REPO to be readable)
#                                            its own steps: diorama flight gbuf paint pxsound pxmux
#   PY=.venv/bin/python ./make.sh intro      the intro through six pairs of eyes (after the pixel version's diorama step)
#                                            its own steps: eyes whips povbuf povpaint povsound povmux
#   PY=.venv/bin/python ./make.sh sail       the intro again with a sailing skiff in place of the motorboat (after intro)
#   PY=.venv/bin/python ./make.sh solo       and once more with nobody to be seen on the skiff (after intro)
#   PY=.venv/bin/python ./make.sh yacht      the cut to use: a classic sloop with two cream sails instead of the skiff (after intro)
set -euo pipefail
cd "$(dirname "$0")/src"
PY=${PY:-python3}; case "$PY" in /*) ;; */*) PY="$OLDPWD/$PY" ;; esac
export RIDE_BUILD="${RIDE_BUILD:-$(cd .. && pwd)/build}"; B=$RIDE_BUILD; SPP=${SPP:-4}; mkdir -p "$B/geo" "$B/data"

data()  { $PY fetch.py; }
world() { $PY rasters.py; for g in town plants far props rail; do $PY geo_$g.py; done; $PY ride.py; $PY bake_sky.py; $PY lut.py; }
film()  { rm -f "$B"/exr/*.lock "$B"/exr/*.part; $PY render.py "$B/exr" "$SPP" 1280 720; }
post()  { $PY post.py "$B/exr" "$B/png"; }
sound() { $PY audio.py; }
encode() { ffmpeg -v error -y -framerate 24 -i "$1" -i "$2" -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -preset slow -crf "$4" -profile:v high \
           -color_primaries bt709 -color_trc bt709 -colorspace bt709 -c:a aac -b:a 256k -movflags +faststart "$3"; }
mux()   { encode "$B/png/p%04d.png" "$B/audio.wav" ../kilchberg_ride.mp4 "${CRF:-18}"; }

diorama() { [ -e ../../docs/app.js ] && [ ! -e "$B/diorama" ] && ln -s "$(cd ../.. && pwd)" "$B/diorama"          # inside pixel-art the diorama is right here
            [ -e "$B/diorama" ] || git clone --depth 1 "${DIORAMA_REPO:-https://github.com/mad-greg/pixel-art}" "$B/diorama"; $PY px_geo.py; }
flight()  { $PY px_path.py; node px_dio.js; }
gbuf()    { $PY px_gbuf.py "$B/gbuf"; }
paint()   { $PY px_film.py "$B/gbuf" "$B/iso" "$B/pxpng"; }
pxsound() { $PY px_audio.py; }
pxmux()   { encode "$B/pxpng/x%04d.png" "$B/px_audio.wav" ../kilchberg_ride_pixel.mp4 "${PXCRF:-22}"; }
pixel()   { diorama; flight; gbuf; paint; pxsound; pxmux; }

eyes()     { $PY pov_props.py; $PY geo_alte.py; $PY geo_sail.py; $PY geo_choc.py; $PY pov.py; }
whips()    { $PY pov_path.py; RIDE_PATH=pov_path.json RIDE_ISO=ipov node px_dio.js; }
povbuf()   { $PY pov_scene.py "$B/gpov"; }
povpaint() { $PY pov_film.py "$B/gpov" "$B/ipov" "$B/povpng"; }
povsound() { $PY pov_audio.py; }
povmux()   { encode "$B/povpng/v%04d.png" "$B/pov_audio.wav" ../kilchberg_intro.mp4 "${POVCRF:-20}"; }
intro()    { eyes; whips; povbuf; povpaint; povsound; povmux; }
# the same film with a skiff under sail in place of the motorboat: only the pictures with a boat in them are made anew
other() ( k=$1; export RIDE_BOAT=$k; iso="$B/i$k"; g="$B/gpov_$k"; out="$B/pov${k}png"; mkdir -p "$iso" "$out"; $PY pov.py; $PY pov_path.py; cp "$B"/ipov/w*.png "$iso/"; RIDE_PATH=pov${k}_path.json RIDE_ISO=i$k node px_dio.js 0 39
         for r in "200 299" "540 549" "560 619"; do $PY pov_scene.py "$g" $r 1; done
         for i in $(seq 0 579) $(seq 720 979) $(seq 990 999) $(seq 1060 1099); do f=$(printf 'v%04d.png' "$i"); [ -e "$out/$f" ] || cp "$B/povpng/$f" "$out/$f"; done
         $PY pov_film.py "$g" "$iso" "$out"; $PY pov_audio.py; encode "$out/v%04d.png" "$B/pov${k}_audio.wav" ../kilchberg_intro_$k.mp4 "${POVCRF:-20}" )
sail()     { other sail; }
solo()     { other solo; }
yacht()    { $PY geo_yacht.py; other yacht; }

for s in ${@:-data world film post sound mux}; do echo "== $s"; $s; done
