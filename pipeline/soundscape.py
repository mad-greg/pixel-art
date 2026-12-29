"""Makes the sounds of the town from real recordings.

    python -m pipeline.soundscape [names]    # writes docs/assets/sound/*.mp3, index.json and CREDITS.md

Nearly every source is a clip of FSD50K (Fonseca et al. 2020, https://zenodo.org/records/4060432): recordings from Freesound, listened to and labelled by
people, each with its own licence. The bells of the cows come from the Internet Archive (ARCHIVE). Only CC0 and CC BY are used. The clips stay outside the repository (KILCHBERG_CACHE_DIR/sound); what is
cut from them lies in docs/assets/sound.

  loop  a stretch that goes round without a seam. `flat` takes the rise and fall out of a vehicle that passes, because in the town the way to the
        ear does that. Before and after the loop the file goes on for a tenth of a second: MP3 decoders put a different pause in front, and with a
        periodic sound it does not matter where they start.
  crowd many voices at once. One recording of a crowd still has somebody in it who stands out and is recognised when it comes round again, so
        several are laid over one another, some near, some farther off, evened out, and joined into a ring. There are several of each kind;
        the mixer plays two at a time and keeps changing them.
  shot  single calls and noises, one after the other in one file, with their places in index.json.

Low noises need few bits and few samples, birds and bells some more. With the optional BirdNET model (KILCHBERG_BIRDNET=<dir>) every bird call is kept
only if the model hears the species in it.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
from scipy import signal

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "assets" / "sound"
CACHE = Path(os.environ.get("KILCHBERG_CACHE_DIR", str(Path.home() / ".cache" / "kilchberg"))) / "sound"
CLIPS = "https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/main/clips/{}/{}.wav"
META = "https://zenodo.org/records/4060432/files/FSD50K.metadata.zip?download=1"
ARCHIVE = {
    f"cows{i}": dict(url=f"https://archive.org/download/SwitzerlandCows/VachesCloches{n}.wav", page="https://archive.org/details/SwitzerlandCows",
                     title=f"Switzerland Cows, VachesCloches{n}.wav", uploader="Hicham Chahidi", license="http://creativecommons.org/publicdomain/zero/1.0/")
    for i, n in enumerate(["", "1", "2", "3"])}
SR = 44100
PAD, GAP = 0.1, 0.12

# name: sources, then: seconds of the loop / number of shots, band in Hz, sample rate and kbit/s of the file
LOOPS = {
    # rails
    "train_roll": dict(src=[336332], sec=7, flat=1, band=(60, 9000), sr=32000, kb=40),
    "s_bahn": dict(src=[380681], sec=9, flat=1, band=(170, 7000), sr=22050, kb=40),
    "train_brake": dict(src=[23641], sec=4.5, flat=1, band=(250, 9000), sr=32000, kb=40),
    # road
    "car_tyre": dict(src=[425381, 425527], sec=6, flat=1, band=(90, 7000), sr=22050, kb=32),
    "car_wet": dict(src=[425529, 425505], sec=6, flat=1, band=(150, 9000), sr=32000, kb=40),
    "car_engine": dict(src=[387679], sec=4, band=(45, 2500), sr=22050, kb=24),
    "bus_engine": dict(src=[165281], sec=6, band=(40, 3000), sr=22050, kb=24),
    "moto": dict(src=[412431], sec=3.5, flat=1, band=(60, 5000), sr=22050, kb=32),
    "motorway": dict(src=[160684, 184609], sec=8, flat=1, band=(60, 2600), sr=22050, kb=24),
    "bike_wheel": dict(src=[433861], sec=3, flat=1, band=(900, 10000), sr=32000, kb=40),
    "mower": dict(src=[216378], sec=6, band=(60, 5000), sr=22050, kb=32),
    # water
    "shore": dict(src=[388970], sec=16, band=(120, 7000), sr=22050, kb=40),
    "boat_motor": dict(src=[394287], sec=4, band=(50, 3500), sr=22050, kb=24),
    "ship_engine": dict(src=[55025], sec=3, band=(35, 1600), sr=22050, kb=24),
    "rigging": dict(src=[179906], sec=8, band=(250, 9000), sr=32000, kb=40),
    "fountain": dict(src=[13774], sec=8, band=(250, 9000), sr=32000, kb=40),
    # weather
    "rain": dict(src=[420469], sec=10, flat=1, band=(200, 10000), sr=32000, kb=40),
    "rain_drip": dict(src=[394792], sec=10, band=(300, 10000), sr=32000, kb=40),
    # living beings; a herd in Switzerland, three recordings of which the mixer plays two at a time
    **{f"cowbells{i}": dict(src=[f"cows{i}"], sec=14, band=(350, 10500), sr=22050, kb=40, knock=14) for i in range(3)},
    "crickets": dict(src=[77719], sec=9, band=(2000, 12000), sr=32000, kb=40, clean=1),
    "crickets_far": dict(src=[195617], sec=7, band=(2500, 13000), sr=32000, kb=40),
    "bumblebee": dict(src=[401194], sec=8, band=(120, 5000), sr=22050, kb=32, clean=1),
}
# name: the recordings in each of its crowds, then: seconds, how often each is laid in, band, sample rate and kbit/s
CROWDS = {
    # a few dozen people who stand and talk; hundreds; children who play
    "people": dict(src=[[244947, 372608], [266191, 372608, 24373], [244947, 266192], [372608, 424866, 266192], [96938, 244947, 266191]], sec=15, times=1, band=(180, 6000), sr=22050, kb=24),
    "crowd": dict(src=[[60688, 338964, 360702, 266191], [96937, 174229, 201734, 266192], [60689, 266191, 360702, 274349]], sec=15, times=2, band=(150, 5500), sr=22050, kb=24),
    "children": dict(src=[[269584, 190894, 244331, 237022], [250853, 22619, 330847, 340962], [237022, 238223, 361400, 22619], [340962, 244331, 60162, 190894],
                          [269584, 330847, 238223, 340962]], sec=15, times=1, band=(260, 8000), sr=22050, kb=32),
}
SHOTS = {
    "cowbell": dict(src=["cows0", "cows1", "cows2"], n=5, strokes=1, sec=(0.9, 0.9), ends=0.55, band=(350, 10500), sr=22050, kb=40),
    "train_air": dict(src=[388568, 140036], n=2, sec=(1.2, 3.2), band=(200, 14000), sr=32000, kb=48),
    "train_door": dict(src=[341328, 232442], n=2, ends=0.4, sec=(1, 5), band=(120, 9000), sr=32000, kb=48),
    "station_chime": dict(src=[381178], n=1, whole=1, sec=(1, 4), band=(80, 12000), sr=32000, kb=56),
    "bus_door": dict(src=[379372, 237155], n=2, sec=(0.6, 3.5), band=(120, 9000), sr=32000, kb=48),
    "bus_air": dict(src=[87316, 263116], n=3, sec=(0.4, 3), band=(300, 14000), sr=32000, kb=48),
    "car_door": dict(src=[387983, 387981], n=3, sec=(0.25, 1.2), band=(60, 7000), sr=22050, kb=40),
    "car_start": dict(src=[425860, 387674], n=1, sec=(1.5, 3.5), band=(60, 6000), sr=22050, kb=40),
    "bike_bell": dict(src=[434818, 404100], n=2, sec=(0.4, 2.2), band=(1200, 14000), sr=32000, kb=48),
    "ship_horn": dict(src=[325542], n=1, ends=0.9, sec=(2, 6), band=(80, 5000), sr=22050, kb=40),
    "splash": dict(src=[407060, 425873, 233419], n=4, sec=(0.4, 2.2), band=(200, 11000), sr=32000, kb=48),
    "wave": dict(src=[395032, 397398, 396321, 393584], n=6, sec=(1.4, 4), band=(150, 9000), sr=32000, kb=40),
    "bell": dict(src=[219047], n=1, whole=1, sec=(3, 3.8), band=(90, 9000), sr=32000, kb=64),
    "thunder": dict(src=[394070, 240791, 432846], n=3, whole=1, ends=1.6, sec=(3, 9), band=(30, 5000), sr=22050, kb=32),
    "cheer": dict(src=[267247, 101319, 264377, 99634, 99633], n=5, ends=1.6, sec=(2.5, 6), band=(150, 8000), sr=22050, kb=32),
    "clap": dict(src=[432329, 177083, 243800, 371602], n=4, ends=1.5, sec=(3, 6), band=(200, 9000), sr=22050, kb=32),
    "hammer": dict(src=[419186], n=4, sec=(0.2, 1.6), band=(150, 9000), sr=32000, kb=40),
    # a trainer calls to a crew: shouts of a coach at the edge of a field, sent through a horn loudspeaker; the words cannot be made out
    "megaphone": dict(src=[368276, 379969], n=6, sec=(0.4, 2), band=(300, 5000), sr=22050, kb=32,
                      horn={368276: [(0, 1.38, 1), (0.6, 1.38, 0.94)], 379969: [(2.05, 3.1, 1), (3.55, 5.05, 0.95), (3.95, 5.05, 1.05), (6.75, 7.5, 1)]}),
    "cat": dict(src=[334434, 432759, 200336], n=4, sec=(0.25, 1.4), band=(250, 9000), sr=32000, kb=48),
    "dog_big": dict(src=[390805, 410555, 155309], n=5, sec=(0.15, 1.6), band=(150, 8000), sr=22050, kb=40),
    "dog_small": dict(src=[418154, 170015, 420448], n=5, sec=(0.12, 1.6), band=(250, 9000), sr=32000, kb=48),
    "cow": dict(src=[403233, 57791], n=3, sec=(0.8, 3.4), band=(80, 4000), sr=22050, kb=40),
    "sheep": dict(src=[119161], n=4, sec=(0.4, 2), band=(200, 7000), sr=22050, kb=40),
    "frog": dict(src=[274224, 91543], n=5, sec=(0.3, 2.4), band=(200, 6000), sr=22050, kb=40),
    "wings": dict(src=[7156, 414671], n=3, sec=(0.4, 2), band=(300, 9000), sr=32000, kb=40),
}
BIRDS = {
    "blackbird": ([189551, 189541, 189532, 189540, 189536, 189528], "Turdus merula", 7, (1300, 12000), (1, 4.5)),
    "blackbird_alarm": ([391336], "Turdus merula", 2, (1300, 12000), (0.6, 3.5)),
    "robin": ([416529, 49985], "Erithacus rubecula", 5, (1800, 14000), (0.8, 4)),
    "great_tit": ([53702, 429156], "Parus major", 4, (2200, 12000), (0.7, 3)),
    "blue_tit": ([51094, 34196], "Cyanistes caeruleus", 4, (2800, 14000), (0.4, 2.6)),
    "chaffinch": ([44526, 186024], "Fringilla coelebs", 4, (1800, 12000), (1, 3.2)),
    "goldfinch": ([49984, 341880], "Carduelis carduelis", 4, (2200, 13000), (0.5, 3)),
    "sparrow": ([51095, 30338], "Passer domesticus", 6, (1900, 12000), (0.3, 2.4)),
    "wren": ([31909], "Troglodytes troglodytes", 3, (2500, 14000), (1.5, 5)),
    "redstart": ([56302], "Phoenicurus ochruros", 4, (1800, 14000), (0.8, 3.5)),
    "swift": ([395629], "Apus apus", 4, (2800, 14000), (0.5, 2.5)),
    "swallow": ([74317, 31581], "Hirundo rustica", 5, (1900, 12000), (0.3, 3)),
    "crow": ([96950], "Corvus corone", 4, (500, 7000), (0.5, 2.6)),
    "magpie": ([108771], "Pica pica", 4, (900, 9000), (0.4, 2)),
    "jackdaw": ([361385, 361384], "Corvus monedula", 4, (700, 8000), (0.2, 1.2)),
    "wood_pigeon": ([108776], "Columba palumbus", 2, (350, 900), (1.2, 5)),
    "collared_dove": ([342254], "Streptopelia decaocto", 2, (350, 2000), (1, 3.5)),
    "pigeon": ([18049], "Columba livia", 3, (150, 1500), (0.8, 3)),
    "green_woodpecker": ([64063], "Picus viridis", 1, (900, 9000), (1, 2.9)),
    "woodpecker": ([423749], "Dendrocopos major", 3, (700, 9000), (0.3, 2.5)),
    "gull": ([32330], "Chroicocephalus ridibundus", 5, (900, 9000), (0.3, 1.8)),
    "gull_big": ([174885, 174886, 174899], "Larus", 4, (500, 7000), (0.5, 2.6)),
    "duck": ([419063, 332423, 389495], "Anas platyrhynchos", 6, (500, 7000), (0.3, 2.2)),
    "coot": ([7916, 208843], "Fulica atra", 5, (700, 9000), (0.15, 0.9)),
    "heron": ([15025, 65264], "Ardea cinerea", 3, (500, 8000), (0.3, 1.2)),
    "owl": ([429150, 203520, 59517], "Strix aluco", 4, (350, 4000), (0.8, 4)),
    "buzzard": ([69504, 69357], "Buteo buteo", 3, (1200, 9000), (0.6, 2)),
    "fieldfare": ([431748, 431746], "Turdus pilaris", 5, (1500, 11000), (0.4, 2.4)),
}
for _k, (_s, _sp, _n, _b, _t) in BIRDS.items():
    _low = _b[1] <= 4000
    SHOTS[_k] = dict(src=_s, n=_n, sec=_t, band=_b, sr=22050 if _low else 32000, kb=40 if _low else 48, clean=1, species=_sp)


def fetch(cid) -> np.ndarray:
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / f"{cid}.flac"
    if not f.exists():
        for part in ("dev", "eval") if cid not in ARCHIVE else (None,):
            try:
                raw = urllib.request.urlopen(ARCHIVE[cid]["url"] if cid in ARCHIVE else CLIPS.format(part, cid), timeout=60).read()
                break
            except OSError:
                raw = None
        if raw is None:
            raise SystemExit(f"clip {cid} cannot be loaded")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "-", "-c:a", "flac", str(f)], input=raw, check=True)
    b = subprocess.run(["ffmpeg", "-v", "error", "-i", str(f), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(b, np.float32).astype(np.float64)


def band(x, lo, hi):
    return signal.sosfiltfilt(signal.butter(3, [lo, min(hi, SR * 0.49)], "band", fs=SR, output="sos"), x)


def level(x, win=0.05):
    n = int(win * SR)
    return np.sqrt(np.maximum(signal.fftconvolve(x * x, np.ones(n) / n, "same"), 1e-14))


def denoise(x, most=24.0):
    """Takes the steady noise behind a call down: what every frequency always has is not the animal."""
    f, t, Z = signal.stft(x, SR, nperseg=1024, noverlap=768)
    P = np.abs(Z)
    floor = np.percentile(P, 25, axis=1, keepdims=True) * 2.3
    g = np.clip((P - floor) / np.maximum(P, 1e-12), 10 ** (-most / 20), 1)
    g = signal.convolve2d(g, np.ones((3, 5)) / 15, "same", "symm")
    return signal.istft(Z * g, SR, nperseg=1024, noverlap=768)[1][: len(x)]


def fades(x, a=0.008, b=0.04):
    x = x.copy()
    n, m = int(a * SR), min(int(b * SR), len(x) // 2)
    x[:n] *= np.sin(np.linspace(0, np.pi / 2, n)) ** 2
    x[-m:] *= np.cos(np.linspace(0, np.pi / 2, m)) ** 2
    return x


def one_loop(cid, o):
    x = band(fetch(cid), *o["band"])
    if o.get("clean"):
        x = denoise(x)
    e = level(x, 0.35)
    if o.get("flat"):
        x = x / np.maximum(e, np.percentile(e, 97) * 0.06)
    x /= np.sqrt(np.mean(x * x))
    n, c = int(o["sec"] * SR), int(min(0.9, o["sec"] * 0.2) * SR)
    n = min(n, len(x) - c - 2)
    q = level(x, 0.2)
    # the calmest window near the loudest place (a passing vehicle is itself only there), else simply the calmest
    best, at = 1e9, 0
    for a in range(0, len(x) - n - c, SR // 5):
        w = q[a:a + n + c]
        cost = np.std(np.log(w + 1e-3)) + 0.6 * abs(np.log(np.mean(w[:c]) / np.mean(w[-c:])))
        if o.get("flat"):
            cost += 0.8 * np.mean(np.log(np.max(e) / np.maximum(e[a:a + n + c], 1e-9)))
        if cost < best:
            best, at = cost, a
    y = x[at:at + n + c].copy()
    e = level(y, 0.006)                                             # a single knock must not stick out of a loop that is heard again and again
    y /= np.maximum(1, e / (o.get("knock", 4) * np.median(e)))
    k = np.linspace(0, np.pi / 2, c)
    y[:c] = y[:c] * np.sin(k) + y[n:n + c] * np.cos(k)
    return y[:n]


def crowd(ids, o, seed):
    """Many voices at once, in a ring of `sec` seconds: stretches of the recordings, each evened out, one over the other."""
    rng, n = np.random.default_rng(seed), int(o["sec"] * SR)
    ring = np.zeros(n)
    for cid in ids:
        x = band(fetch(cid), *o["band"])
        q = 20 * np.log10(level(x, 0.1) + 1e-9)
        if np.percentile(q, 90) - np.percentile(q, 10) > 9:            # single voices with pauses: without the hiss between them
            x = denoise(x, 18)
        e = level(x, 1.2)
        x = x / np.maximum(e, np.percentile(e, 80) * 0.45)             # who is quiet comes nearer, who shouts steps back; real pauses stay
        for k in range(o["times"]):
            y = signal.sosfiltfilt(signal.butter(1, 1900, "low", fs=SR, output="sos"), x) * 0.8 if (k + ids.index(cid)) % 2 else x      # farther off
            y, at, left = y * rng.uniform(0.75, 1.1), int(rng.integers(n)), n
            while left > 0:                                          # round the ring once, each piece fading into the next
                m = min(len(y), int(rng.uniform(5, 9) * SR), left + SR)
                a, c = int(rng.integers(len(y) - m + 1)), min(SR // 2, m // 3)
                q = y[a:a + m].copy()
                q[:c] *= np.sin(np.linspace(0, np.pi / 2, c))
                q[-c:] *= np.cos(np.linspace(0, np.pi / 2, c))
                np.add.at(ring, (at + np.arange(m)) % n, q)
                at, left = at + m - c, left - (m - c)
    def even(y, win, to, most=0.0):
        p = int(win * SR) * 2
        e = level(np.r_[y[-p:], y, y[:p]], win)[p:p + n]
        r = e / np.median(e)
        return y / np.maximum(r, most) ** to
    ring = even(even(ring, 0.9, 0.75), 0.05, 0.5, 1.35)
    return ring / np.sqrt(np.mean(ring * ring))


def voiced(y):
    """How much of a noise is a voice: the share of its moments with a clear pitch of a child between 200 and 800 Hz."""
    z, n, got = signal.resample_poly(y, 160, 441), 800, []             # 16 kHz, 50 ms
    top = np.sqrt(np.mean(z * z))
    for a in range(0, len(z) - n, 400):
        w = z[a:a + n] * np.hanning(n)
        if np.sqrt(np.mean(z[a:a + n] ** 2)) < top * 0.4:
            continue
        r = np.fft.irfft(np.abs(np.fft.rfft(w, 2048)) ** 2)
        got.append(r[20:80].max() / max(r[0], 1e-12))
    return float(np.mean(np.array(got) > 0.55)) if got else 0.0


def horn(x, pitch):
    """What a hand-held megaphone makes of a voice: no low and no high tones, two resonances of the horn, and an amplifier that is too small."""
    x = signal.resample(x, int(len(x) / pitch))
    x = band(x / (np.max(np.abs(x)) + 1e-9), 480, 3600)
    x = np.tanh(5.5 * x / (np.sqrt(np.percentile(level(x) ** 2, 95)) * 3))
    y = 0.45 * x
    for f, q in ((950, 3.2), (2100, 4.0)):
        b, a = signal.iirpeak(f, q, fs=SR)
        y += signal.lfilter(b, a, x)
    y = band(y, 420, 4200)
    late = np.zeros(len(y) + int(0.2 * SR))                          # the hull and the water throw a little of it back
    late[:len(y)] = y
    for s, g in ((0.031, 0.22), (0.074, 0.12), (0.13, 0.06)):
        late[int(s * SR):int(s * SR) + len(y)] += g * y
    return late


def calls(cid, o):
    if "horn" in o:
        x = fetch(cid)
        for a, b, pitch in o["horn"][cid]:
            y = horn(x[int(a * SR):int(b * SR)], pitch)
            yield 99.0 - a, fades(y / np.sqrt(np.percentile(level(y) ** 2, 90)), 0.012, 0.12)
        return
    x = band(fetch(cid), *o["band"])
    if o.get("clean"):
        x = denoise(x)
    if o.get("strokes"):                                            # one bell of a herd: a stroke that stands out clearly from what rings on around it
        e, n, w = 20 * np.log10(level(x, 0.012)), int(o["sec"][1] * SR), SR // 100
        got = []
        for a in range(SR // 2, len(x) - n - w, w):
            up = e[a:a + 3 * w].max() - np.median(e[a - 30 * w:a - 2 * w])
            if up > 9:
                later = e[a + 12 * w:a + n].max() - e[a:a + 3 * w].max()        # no second stroke as loud right after it
                got.append((up - max(0, later + 6) * 1.5, a))
        taken = []
        for q, a in sorted(got, reverse=True):
            if all(abs(a - b) > 2 * SR for b in taken):
                taken.append(a)
                at = a + int(np.argmax(e[a:a + 3 * w]))
                y = x[max(0, at - int(0.012 * SR)):][:n]
                yield float(q), fades(y / np.max(np.abs(y)) * 6.3, 0.004, o["ends"])      # as loud as the file allows
            if len(taken) == 6:
                return
        return
    if o.get("whole"):
        e = level(x, 0.02)
        a = max(0, int(np.argmax(e > e.max() * 0.08)) - int(0.01 * SR))
        y = x[a:a + int(o["sec"][1] * SR)]
        yield 99.0, fades(y / np.sqrt(np.percentile(e ** 2, 90)), 0.003, o.get("ends", 0.5))
        return
    e = 20 * np.log10(level(x, 0.03))
    lo, hi = np.percentile(e, 15), np.percentile(e, 98)
    on = e > max(lo + 5, hi - 20, lo + (hi - lo) * 0.42)
    short, long = o["sec"]
    edge = np.flatnonzero(np.diff(np.r_[0, on.astype(np.int8), 0]))
    seg = [[a, b] for a, b in zip(edge[::2], edge[1::2])]
    out = []
    for s in seg:                                                   # syllables of one call belong together
        if out and s[0] - out[-1][1] < min(0.35, short * 0.6) * SR and s[1] - out[-1][0] < long * SR:
            out[-1][1] = s[1]
        else:
            out.append(s)
    for a, b in out:
        a, b = max(0, a - int(0.03 * SR)), min(len(x), b + int(0.12 * SR))
        if b - a > long * SR:
            b = a + int(long * SR)
        if b - a < short * SR:
            continue
        y = x[a:b]
        yield float(np.percentile(e[a:b], 90) - lo), fades(y / max(1e-9, np.sqrt(np.percentile(level(y) ** 2, 90))), 0.02 if "ends" in o else 0.008, o.get("ends", 0.08))


_net = None


def heard(y, species):
    """Does BirdNET hear this species in the call? None without the model."""
    global _net
    d = os.environ.get("KILCHBERG_BIRDNET")
    if not d:
        return None
    if _net is None:
        import onnxruntime as ort
        _net = (ort.InferenceSession(str(next(Path(d).glob("*.onnx")))), [l.strip() for l in open(Path(d) / "labels.txt", encoding="utf8")])
    m, names = _net
    z = signal.resample_poly(y / np.max(np.abs(y)) * 0.5, 160, 147)
    w = np.zeros(144000, np.float32)
    z = z[:144000]
    w[(144000 - len(z)) // 2:][:len(z)] = z
    p = 1 / (1 + np.exp(-m.run(None, {m.get_inputs()[0].name: w[None]})[0][0]))
    return float(max(p[i] for i, l in enumerate(names) if l.startswith(species)))


def write(name, y, o):
    peak = np.max(np.abs(y))
    y = y * min(0.1 / np.sqrt(np.mean(y[np.abs(y) > peak * 0.01] ** 2)) if "n" not in o else 0.14, 0.89 / peak)
    f = OUT / f"{name}.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-ar", str(o["sr"]), "-map_metadata", "-1",
                    "-c:a", "libmp3lame", "-b:a", f"{o['kb']}k", "-compression_level", "0", "-write_xing", "0", "-id3v2_version", "0", str(f)],
                   input=y.astype(np.float32).tobytes(), check=True)
    return f.stat().st_size


def loudness(name, m):
    """The A-weighted level of every part in dB below full scale; calls by their loudest fifth of a second. The mixer evens the recordings out with it."""
    f1, f2, f3, f4 = 20.598997, 107.65265, 737.86223, 12194.217
    p = 2 * np.pi
    den = np.polymul(np.polymul([1, 2 * p * f4, (p * f4) ** 2], [1, 2 * p * f1, (p * f1) ** 2]), np.polymul([1, p * f3], [1, p * f2]))
    b, a = signal.bilinear([(p * f4) ** 2 * 10 ** (1.9997 / 20), 0, 0, 0, 0], den, SR)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(OUT / f"{name}.mp3"), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x, w, out = signal.lfilter(b, a, np.frombuffer(raw, np.float32).astype(np.float64)), SR // 20, []
    for s, n in m["at"]:
        q = x[int(s * SR):int((s + n) * SR)]
        e = np.array([np.mean(q[i:i + w] ** 2) for i in range(0, max(1, len(q) - w), w)])
        out.append(round(float(10 * np.log10((e if m.get("loop") else np.sort(e)[-4:]).mean() + 1e-12)), 1))
    return out


def main(only=()):
    OUT.mkdir(parents=True, exist_ok=True)
    f, u = OUT / "index.json", CACHE / "used.json"
    index = json.loads(f.read_text()) if only else {}
    used = json.loads(u.read_text()) if only else {}
    for name, o in LOOPS.items():
        if only and name not in only:
            continue
        ys = [one_loop(c, o) for c in o["src"]]
        parts, marks, t = [], [], 0.0
        for y in ys:
            p = int(PAD * SR)
            parts += [y[-p:], y, y[:p], np.zeros(int(GAP * SR))]
            marks.append([round(t + PAD / 2, 4), round(len(y) / SR, 4)])
            t += (len(y) + 2 * p) / SR + GAP
        size = write(name, np.concatenate(parts), o)
        index[name] = dict(loop=1, at=marks)
        used[name] = o["src"]
        print(f"{name:17s} loop  {sum(m[1] for m in marks):5.1f} s {size / 1024:5.0f} KB")
    for kind, o in CROWDS.items():
        if only and kind not in only:
            continue
        for i, ids in enumerate(o["src"]):
            name, y, p = f"{kind}{i}", crowd(ids, o, 100 * len(kind) + i), int(PAD * SR)
            size = write(name, np.concatenate([y[-p:], y, y[:p]]), o)
            index[name] = dict(loop=1, at=[[PAD / 2, round(len(y) / SR, 4)]])
            used[name] = ids
            print(f"{name:17s} crowd {len(y) / SR:5.1f} s {size / 1024:5.0f} KB")
    for name, o in SHOTS.items():
        if only and name not in only:
            continue
        found = []
        for c in o["src"]:
            k = sorted(calls(c, o), key=lambda q: -q[0])
            for rank, (q, y) in enumerate(k[: o["n"] * 3]):
                h = heard(y, o["species"]) if "species" in o else None
                if h is not None and h < 0.12:
                    continue
                if voiced(y) < o.get("voice", 0):
                    continue
                found.append((rank - (h or 0) * 2, c, y, h))
        found.sort(key=lambda q: q[0])
        found = found[: o["n"]]
        if not found:
            print(f"{name:17s} NOTHING FOUND")
            continue
        parts, marks, t = [np.zeros(int(GAP * SR))], [], GAP
        for _, c, y, _h in found:
            marks.append([round(t, 4), round(len(y) / SR, 4)])
            parts += [y, np.zeros(int(GAP * SR))]
            t += len(y) / SR + GAP
        size = write(name, np.concatenate(parts), o)
        index[name] = dict(at=marks)
        used[name] = sorted({c for _, c, _, _ in found}, key=str)
        sure = [h for *_, h in found if h is not None]
        print(f"{name:17s} {len(found)} of {o['n']} {sum(m[1] for m in marks):5.1f} s {size / 1024:5.0f} KB" + (f"  BirdNET {min(sure):.2f}–{max(sure):.2f}" if sure else ""))
    known = {*LOOPS, *SHOTS, *(f"{k}{i}" for k, o in CROWDS.items() for i in range(len(o["src"])))}
    for name in [n for n in index if n not in known]:                 # what is not made any more
        del index[name]
        (OUT / f"{name}.mp3").unlink(missing_ok=True)
    for name in index:
        index[name]["db"] = loudness(name, index[name])
    u.write_text(json.dumps(used))
    f.write_text(json.dumps(index, separators=(",", ":")) + "\n")
    credits({k: v for k, v in used.items() if k in index})


def credits(used):
    z = CACHE / "FSD50K.metadata.zip"
    if not z.exists():
        z.write_bytes(urllib.request.urlopen(META, timeout=120).read())
    info = {}
    with zipfile.ZipFile(z) as q:
        for n in q.namelist():
            if n.endswith("clips_info_FSD50K.json"):
                info.update(json.loads(q.read(n)))
    rows = ["# Where the sounds come from", "",
            "The cowbells were recorded in Switzerland by Hicham Chahidi and come from the [Internet Archive](https://archive.org/details/SwitzerlandCows). All other recordings come from [Freesound](https://freesound.org) by way of the research collection "
            "[FSD50K](https://zenodo.org/records/4060432) (Fonseca, Favory, Pons, Font, Serra 2020). They were cut, filtered, made into loops and "
            "compressed (`pipeline/soundscape.py`). Thank you to everybody who went out with a microphone.", "",
            "| Sound | Recording | By | Licence |", "|---|---|---|---|"]
    for name, ids in used.items():
        for c in ids:
            i = ARCHIVE.get(c) or info[str(c)]
            free = "zero" in i["license"] or "publicdomain" in i["license"]
            if not free and "/by/" not in i["license"]:
                raise SystemExit(f"{c}: licence {i['license']} is not allowed here")
            title = re.sub(r"[|\[\]<>]", " ", i["title"]).strip()
            rows.append(f"| {name} | [{title}]({i.get('page') or f'https://freesound.org/s/{c}/'}) | {i['uploader']} | [{'CC0' if free else 'CC BY'}]({i['license']}) |")
    (OUT / "CREDITS.md").write_text("\n".join(rows) + "\n", encoding="utf8")


if __name__ == "__main__":
    import sys
    main(sys.argv[1:])
