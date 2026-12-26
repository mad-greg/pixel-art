"""The intro's soundtrack: a small chip tune at 144 beats a minute, ten frames a beat, so that every cut has its note; and under it the place itself - tyres,
rails with their joints, the boat slapping down, the kite's call and the bell, bare feet on planks, the splash. Everything is synthesised here."""
import sys
import audio as A
from audio import *

TRACK = 'pov' + os.environ.get('RIDE_BOAT', ''); SAIL = TRACK != 'pov'; T = dict(np.load(f'{BUILD}/{TRACK}.npz')); ST = dict(zip([str(q) for q in T['names']], T['start'])); BEAT = 10; SPB = BEAT / FPS; LEAD = 8; BEATS = 118 + LEAD; N = int(BEATS * SPB * SR); L = N + 3 * PAD; rng = np.random.default_rng(144)
music, fx, wet, wetm = (np.zeros((L, 2)) for _ in range(4)); CHOC = os.environ.get('RIDE_SCENE', 'tennis') == 'choc'; NEW = 1000                                                                     # NEW + b: beat b of the film as it is now, counted from the first look at the lake
def now(b):
    """The tune was written for a shorter film; its beats move apart where scenes were put in: 8 beats of lake and Alps, 12 of chocolate, 8 of flight."""
    return b - NEW if b > 500 else b if b < 0 else b + 8 if b < 32 else b + 20 if b < 52 else b + 28
at = lambda b: PAD + (now(b) + LEAD) * SPB * SR
def midi(m): return 440. * 2 ** ((m - 69) / 12)
def add(buf, x, b, g=1., pan=0., w=0.):
    """Mono x at beat b; the fall into the town takes the eight beats before beat 0."""
    for e, k in ((0, np.cos((pan + 1) * np.pi / 4) * 1.41), (1, np.sin((pan + 1) * np.pi / 4) * 1.41)): put(buf[:, e], x, at(b), g * k); w and put((wet if buf is fx else wetm)[:, e], x, at(b), g * k * w)
def env(n, a, d, s, r): t = np.arange(n) / SR; T_ = n / SR; e = np.minimum(t / a, 1) * (s + (1 - s) * np.exp(-np.maximum(t - a, 0) / d)); return e * np.clip((T_ - t) / r, 0, 1)
def pulse(f, sec, duty=.25, vib=0., bright=9000.):
    n = int(sec * SR); t = np.arange(n) / SR; ph = 2 * np.pi * f * (t + vib * .0009 * np.sin(2 * np.pi * 5.6 * t) * np.clip(t / .15 - .6, 0, 1)); o = np.zeros(n)
    for k in range(1, max(2, int(min(bright, 15000) / f)) + 1): o += np.sin(np.pi * k * duty) / k * np.cos(k * ph) * np.exp(-(k * f / bright) ** 2)
    return o * .9
def tri(f, sec): n = int(sec * SR); ph = 2 * np.pi * f * np.arange(n) / SR; return sum((-1) ** i * np.sin((2 * i + 1) * ph) / (2 * i + 1) ** 2 for i in range(6))
def kick(): n = int(.26 * SR); t = np.arange(n) / SR; return np.sin(2 * np.pi * (46 * t + 150 * .035 * (1 - np.exp(-t / .035)))) * np.exp(-t / .10) + hp(nz(n), 3000) * np.exp(-t / .004) * .25
def snare(): n = int(.20 * SR); t = np.arange(n) / SR; return norm(bp(nz(n), 900, 7500, 1)) * np.exp(-t / .055) * .34 + np.sin(2 * np.pi * 190 * t) * np.exp(-t / .05) * .5
def hat(d=.022): n = int(d * 7 * SR); return norm(hp(nz(n), 7500)) * np.exp(-np.arange(n) / SR / d) * .14
def boom(): n = int(1.3 * SR); t = np.arange(n) / SR; return np.sin(2 * np.pi * (36 * t + 90 * .09 * (1 - np.exp(-t / .09)))) * np.exp(-t / .38) + lp(nz(n), 500) * np.exp(-t / .16) * 2.4
def crash(sec=1.4): n = int(sec * SR); return norm(hp(nz(n), 3200, 1)) * np.exp(-np.arange(n) / SR / (sec * .28)) * .16
def swoosh(sec, lo=300, hi=5200, peak=.6):
    """Air rushing past: noise through a band that climbs and falls."""
    n = int(sec * SR); u = np.linspace(0, 1, n); e = np.where(u < peak, u / peak, (1 - u) / (1 - peak)); x = nz(n); o = np.zeros(n); c = np.geomspace(lo, hi, 6)
    for k, f in enumerate(c): o += norm(bp(x, f * .7, min(f * 1.4, 20000), 1)) * np.exp(-((e * 5.4 - k) / 1.1) ** 2)
    return o * e ** 1.4


# ---------------------------------------------------------------- the tune: chords last a bar; D major
D, A7, BM, G, EM = (50, 54, 57), (49, 52, 57), (47, 50, 54), (43, 47, 50), (40, 43, 47); CH = [(0, D), (4, D), (8, D), (12, G), (16, A7), (20, BM), (24, G), (28, A7), (32, D), (36, A7), (40, BM), (44, G), (48, D), (52, A7), (56, EM), (60, BM), (61, G), (62, A7), (63, A7)]; END_ = [(74, D), (78, G), (82, A7), (84, G), (86, D)]
MEL = [(8, 1.5, 74), (9.5, .5, 73), (10, 1, 74), (11, 1, 78), (12, 1.5, 79), (13.5, .5, 78), (14, 1, 76), (15, 1, 74), (16, 1.5, 76), (17.5, .5, 73), (18, .5, 69), (18.5, .5, 71), (19, .5, 73), (19.5, .5, 76),
       (20, 1.5, 78), (21.5, .5, 76), (22, 1, 74), (23, 1, 78), (24, 1.5, 79), (25.5, .5, 81), (26, 1, 83), (27, 1, 79), (28, 1.5, 81), (29.5, .5, 79), (30, .5, 78), (30.5, .5, 76), (31, .5, 73), (31.5, .5, 76),
       (32, 1, 78), (33, .5, 74), (33.5, 1.5, 81), (35, 1, 78), (36, 1, 76), (37, .5, 73), (37.5, 1.5, 81), (39, 1, 76), (40, 1.5, 78), (41.5, .5, 79), (42, .5, 78), (42.5, .5, 81), (43, .5, 83), (43.5, .5, 85),
       (44, 2, 86), (46, 1, 83), (47, 1, 79), (48, 2, 81), (50, 1, 78), (51, 1, 74), (52, 1.5, 76), (53.5, .5, 78), (54, .5, 79), (54.5, .5, 81), (55, .5, 83), (55.5, .5, 85)]
def bar(b, c, n=4, full=1.):
    for k in range(n * 2):                                 # bass in eighths, octave jumps; arpeggio in sixteenths
        f = c[0] - 12 * (c[0] > 45) + 12 * (k % 2); x = tri(midi(f), SPB * .46); add(music, x * env(len(x), .003, .12, .55, .02), b + k * .5, .34 * full)
        for q in range(2): m = c[(k * 2 + q) % 3] + 24 + 12 * ((k * 2 + q) % 6 > 2); x = pulse(midi(m), SPB * .23, .5, 0, 6000); add(music, x * env(len(x), .002, .05, .25, .02), b + k * .5 + q * .25, .070 * full, .5 * (-1) ** q, .25)
def drums(b, n, fill=False):
    for k in range(n):
        add(music, kick(), b + k, .62)
        if k % 2: add(music, snare(), b + k, .52, 0, .15)
        for q in (.25, .5, .75): add(music, hat(.05 if q == .5 else .02), b + k + q, .8 if q == .5 else .45, .3)
    if fill: [add(music, snare(), b + n - 1 + q, .22 + .3 * q) for q in (.0, .25, .5, .75)]
for b, c in CH:
    if b < 8:                                              # over the roofs: only the arpeggio, growing
        for k in range(16): m = c[k % 3] + 24 + 12 * (k % 6 > 2); x = pulse(midi(m), SPB * .23, .5, 0, 900 + 5200 * ((b * 4 + k) / 32) ** 1.5); add(music, x * env(len(x), .002, .06, .3, .02), b + k * .25, .05 + .06 * (b * 4 + k) / 32, .5 * (-1) ** k, .5)
    elif b < 60: bar(b, c); drums(b, 4, b in (16, 28, 40, 52, 56))
    else: bar(b, c, 1); add(music, kick(), b, .8); add(music, snare(), b, .55, 0, .3); add(music, crash(.6), b, .8); [add(music, pulse(midi(m + 24), SPB * .8, .25) * env(int(SPB * .8 * SR), .002, .14, .3, .05), b, .15, p, .3) for m, p in zip(c, (-.5, 0, .5))]
for k in range(8): add(music, snare(), 6 + k * .25, .05 + .06 * k, 0, .1)
for b, d, m in MEL: x = pulse(midi(m), d * SPB * .94, .25, 1.); y = x * env(len(x), .004, .20, .62, .03); add(music, y, b, .21, .06, .35); add(music, np.r_[np.zeros(4), pulse(midi(m) * 1.004, d * SPB * .94, .125, 1.) * env(len(x), .004, .2, .5, .03)], b, .085, -.45, .2)
for k in range(16): m = (74, 76, 78, 81)[k % 4] + 5 * (k // 8) + 2 * (k // 4 % 2); x = pulse(midi(m), SPB * .2, .125); add(music, x * env(len(x), .002, .08, .4, .02), 56 + k * .25, .10 + .008 * k, 0, .3)
# the scenes put in: the peaks (a held breath, a slow tune on bells), the chocolate maker (plucked and light, the bass hops), the flight over the roofs
def bells(b, m, g=.12, p=0., d=.36): x = np.arange(int(1.4 * SR)) / SR; add(music, (np.sin(2 * np.pi * midi(m) * x) + .35 * np.sin(2 * np.pi * midi(m + 12) * x) * np.exp(-x / .10)) * np.exp(-x / d) * np.minimum(x / .002, 1), b, g, p, .7)
def pad(b, c, n, g=.055): m_ = int(n * SPB * SR); t = np.arange(m_) / SR; [add(music, sum(np.sin(2 * np.pi * midi(m) * r * t) for r in (.997, 1., 1.004)) / 3 * ss(0, .5, t) * (1 - ss(m_ / SR - .25, m_ / SR, t)), b, g, p, .7) for m, p in zip((c[0], *[q + 12 for q in c]), (0, -.5, .5, .2))]
def pluck(b, m, g=.16, p=0.): x = pulse(midi(m), SPB * .42, .5, 0, 4200); add(music, x * np.exp(-np.arange(len(x)) / SR / .055), b, g, p, .35)
for b, c in ((0, D), (4, G)): pad(NEW + b, c, 4.2); x = tri(midi(c[0] - 12 * (c[0] > 45)), 3.6 * SPB); add(music, x * env(len(x), .02, .8, .5, .2), NEW + b, .30)
for b, m in ((0, 81), (1.5, 83), (2, 86), (3, 90), (4, 88), (5.5, 86), (6, 83), (7, 81)): bells(NEW + b, m, .13, .3 * np.sin(b * 2)); bells(NEW + b + .75, m, .035, -.5)
for k in range(32): c = (D, G)[k // 16]; m = c[k % 3] + 24 + 12 * (k % 6 > 2); x = pulse(midi(m), SPB * .23, .5, 0, 900); add(music, x * env(len(x), .002, .06, .3, .02), NEW + k * .25, .022 + .028 * k / 32, .5 * (-1) ** k, .5)
for b, c in ((40, G), (44, D), (48, A7)):
    for k in range(4 if b < 48 else 2): f = c[0] - 12 * (c[0] > 45); x = tri(midi(f + (7 if k % 2 else 0)), SPB * .5); add(music, x * env(len(x), .003, .10, .35, .03), NEW + b + k, .36); [pluck(NEW + b + k + .5, m + 12, .10, p) for m, p in zip(c, (-.4, .1, .5))]; add(music, hat(.02), NEW + b + k + .5, .8, .3); add(music, kick(), NEW + b + k, .34)
for b, m in ((40, 83), (40.5, 86), (41, 91), (41.5, 90), (42, 86), (42.75, 88), (43, 86), (43.5, 83), (44, 81), (44.5, 86), (45, 90), (45.5, 88), (46, 86), (46.5, 90), (47, 93), (47.5, 90), (48, 91), (48.5, 88), (49, 85), (49.5, 88)): bells(NEW + b, m, .13, .35 * np.sin(b * 3), .16); pluck(NEW + b, m - 12, .12, -.2)
bar(NEW + 50, A7, 2); drums(NEW + 50, 2, True)
for b, c in ((72, BM), (76, G)): bar(NEW + b, c); drums(NEW + b, 4, b == 76); pad(NEW + b, c, 4.2, .04)
for b, d, m in ((72, 1.5, 78), (73.5, .5, 81), (74, 2, 86), (76, 1.5, 83), (77.5, .5, 86), (78, 1, 90), (79, 1, 88)): x = pulse(midi(m), d * SPB * .94, .25, 1.); add(music, x * env(len(x), .004, .20, .62, .03), NEW + b, .21, .06, .35); add(music, np.r_[np.zeros(4), pulse(midi(m) * 1.004, d * SPB * .94, .125, 1.) * env(len(x), .004, .2, .5, .03)], NEW + b, .085, -.45, .2)
# the leap: feet off the planks at beat 65.2, everything holds its breath until the water at 69.8
for m, p in ((62, -.6), (69, .6), (74, -.2), (78, .3), (81, 0)): n = int(4.7 * SPB * SR); t = np.arange(n) / SR; x = sum(np.sin(2 * np.pi * midi(m) * r * t) for r in (.998, 1., 1.003)) / 3; add(music, x * ss(0, .5, t) * (1 - ss(n / SR - .12, n / SR, t)), 65.2, .055, p, .9)
x = pulse(midi(81), 1.1 * SPB, .25, 1.); add(music, x * env(len(x), .004, .3, .4, .1), 64, .17, 0, .4); add(music, kick(), 64, .7); add(music, kick(), 64.6, .7)
for k, m in enumerate((93, 90, 86, 81, 78, 74)): x = np.sin(2 * np.pi * midi(m) * np.arange(int(.5 * SR)) / SR) * np.exp(-np.arange(int(.5 * SR)) / SR / .16); add(music, x, 66.2 + k * .55, .05, .5 * (-1) ** k, 1.)
# over the town: a music box plays what the letters will play at the end, on a soft chord; wind, and the fall
for j, m in enumerate((74, 78, 81, 83, 81, 83, 86)): x = np.arange(int(1.3 * SR)) / SR; x = (np.sin(2 * np.pi * midi(m + 12) * x) + .35 * np.sin(2 * np.pi * midi(m + 24) * x) * np.exp(-x / .10)) * np.exp(-x / .32); add(music, x, -7.5 + j, .13, -.3 + .1 * j, .9)
for m, p in ((50, 0), (57, -.5), (62, .5), (66, -.2), (69, .3)): n = int(8 * SPB * SR); t = np.arange(n) / SR; x = sum(np.sin(2 * np.pi * midi(m) * r * t) for r in (.997, 1., 1.004)) / 3; add(music, x * ss(0, .8, t) * (1 - ss(n / SR - .10, n / SR, t)), -8, .060, p, .7)
for k in range(8): add(music, snare(), -2 + k * .25, .04 + .05 * k, 0, .1)
add(fx, norm(bp(nz(int(8 * SPB * SR)), 220, 1500, 1)) * ss(0, 1., np.arange(int(8 * SPB * SR)) / SR) * np.linspace(.5, 1, int(8 * SPB * SR)), -8, .022); add(fx, swoosh(3.2 * SPB, 180, 2600, .6), -7.2, .07); add(fx, swoosh(4.4 * SPB, 180, 7500, .95), -4.2, .17, 0, .2); add(fx, gull(), -6.2, .04, .5, .8)
# under water the tune is heard through the lake
u0 = music.copy(); deep = np.zeros(L)
for b, c in ((70, D), (72, G)):
    for k in range(8): m = c[k % 3] + 24; x = pulse(midi(m), SPB * .24, .5, 0, 3000); put(deep, x * env(len(x), .004, .1, .4, .03), at(b + k * .25), .16)
    put(deep, kick(), at(b), .9); put(deep, kick(), at(b + 1), .9)
deep = lp(deep, 420, 2) * .8; music += deep[:, None]; wetm += deep[:, None] * .4
for b, c in END_: bar(b, c, 4 if b < 82 else 2 if b < 86 else 1); b < 86 and drums(b, 4 if b < 82 else 2, b == 84)
for j, m in enumerate((74, 78, 81, 83, 81, 83, 86, 88, 90)): x = pulse(midi(m), SPB * (.48 if j < 8 else 1.9), .25, 1.); add(music, x * env(len(x), .003, .22, .6, .04), 78 + j * .5, .24, .05, .5); y = np.sin(2 * np.pi * midi(m + 12) * np.arange(int(.6 * SR)) / SR) * np.exp(-np.arange(int(.6 * SR)) / SR / .14); add(music, y, 78 + j * .5, .10, -.3 + .075 * j, .8)          # one note for each letter
for b, d, m in ((74, 1.5, 81), (75.5, .5, 83), (76, 1, 86), (77, 1, 81), (84, .5, 83), (84.5, .5, 85), (85, .5, 86), (85.5, .5, 88)): x = pulse(midi(m), d * SPB * .94, .25, 1.); add(music, x * env(len(x), .004, .2, .6, .03), b, .21, .06, .35)
for j in range(20): x = pulse(2100 + 90 * (j % 5), .018, .5); add(fx, x, 83.2 + j / 1.1 / BEAT, .05, -.4 + .04 * j)
for m, p in ((38, 0), (50, 0), (62, -.4), (66, .4), (69, -.2), (74, .2), (78, -.5), (86, .5)): x = pulse(midi(m), 3.6 * SPB, .25, 1., 5000); add(music, x * env(len(x), .004, .7, .22, 1.0), 86, .085, p, .5)
add(music, kick(), 86, .8); add(music, crash(1.6), 86, .9, .2, .3)


# ---------------------------------------------------------------- the place
for b in (30, NEW + 50, 42, 54): x = swoosh(2.15 * SPB, 260, 6500, .55); n = len(x); s = np.linspace(-.85, .85, n) * (1 if b % 24 < 8 else -1); [put(fx[:, e], x * (1 + (2 * e - 1) * s), at(b - .05), .13) for e in (0, 1)]
for b in (NEW, 8, 16, 20, NEW + 40, 32, 44, 56, 74): add(fx, boom(), b, .34, 0, .2); add(fx, crash(), b, .8, .2, .25)
add(fx, swoosh(2.1 * SPB, 200, 7000, .93), 6.1, .14, 0, .2); add(fx, swoosh(1.1 * SPB, 500, 6500, .5), 15.45, .14); add(fx, swoosh(1.9 * SPB, 200, 7500, .94), 18.2, .16, 0, .2); [add(fx, swoosh(d * SPB, 420, 5200, .5), b, g) for b, d, g in ((1.85, 1.1, .08), (3.8, 1.5, .11))]; [add(fx, swoosh(.55 * SPB, 600, 7000, .7), b - .3, .10, p) for b, p in ((60, -.6), (61, .6), (62, -.6), (63, .6), (64, 0))]
def bed(name, make):
    a, b = ST[name], ST[name] + int((np.array(T['shot']) == list(ST).index(name)).sum()); lay = NEW + {'pano': 0, 'bike': 16, 'trn': 24, 'cab': 28, 'cho': 40, 'chp': 45, 'ten': 40, 'tep': 45, 'boat': 52, 'bird': 64, 'run': 84, 'bikex': 88, 'cabx': 89, 'boatx': 90, 'birdx': 91, 'leap': 92}[name]; b = min(b, a + 8 * BEAT) if name == 'bike' else b; n = int((b - a) / FPS * SR) + int(.08 * SR); t = np.arange(n) / SR; v = np.interp(t, np.arange(b - a) / FPS, T['v'][a:b, 1]); o = make(n, t, v); e = ss(0, .05, t) * (1 - ss(n / SR - .09, n / SR, t)); [put(fx[:, k], (o if o.ndim == 1 else o[:, k]) * e, at(lay)) for k in (0, 1)]
wind = lambda n, lo, hi: np.stack([norm(bp(nz(n), lo, hi, 1)) * slow(n, 2.5, .7, 1.2) for _ in (0, 1)], 1)
def bike(n, t, v): o = wind(n, 300, 2600) * .045; u = np.cumsum(v / .3405) / SR * 24 / (2 * np.pi) / 3; m = np.arange(400) / SR; c = np.zeros(n); [put(c, np.sin(2 * np.pi * 3100 * m) * np.exp(-m / .0011), a, .10) for a in np.nonzero(np.diff(np.floor(u)))[0]]; return o + c[:, None]
def rails(n, t, v):
    o = wind(n, 70, 420) * .085 + wind(n, 900, 3800) * (.012 + .0004 * v)[:, None]; q = np.cumsum(v) / SR; m = np.arange(int(.07 * SR)) / SR; c = np.zeros(n)
    for g in (0., 2.5, 17., 19.5): [put(c, (np.sin(2 * np.pi * 105 * m) + norm(bp(nz(len(m)), 500, 2400)) * .35) * np.exp(-m / .014), a, .17) for a in np.nonzero(np.diff(np.floor((q + g) / 25.)))[0]]
    ph = np.cumsum(180 + 7 * v) * 2 * np.pi / SR; return o + (c + (np.sin(ph) + .4 * np.sin(2 * ph)) * .018)[:, None]
def motor(n, t, v): f = 62 + 1.5 * np.minimum(v, 40) + 5 * np.sin(t * 9); ph = np.cumsum(f) * 2 * np.pi / SR; o = lp(np.sign(np.sin(ph)) * .5 + np.sin(ph * .5) + .6 * np.sin(1.5 * ph), 900) * .055 * (1 + .25 * np.sin(ph * .25)); return o[:, None] + wind(n, 500, 4200) * .045
def arrive(n, t, v): u = t / t[-1]; g = .10 + .90 * u ** 2.2; o = rails(n, t, v) * g[:, None] * 1.5 + (lp(nz(n), 130, 2) * 1.6 * g)[:, None] * .12; p = -.35 * (1 - u); return o * np.stack([1 - p, 1 + p], 1)
def sailing(n, t, v):
    """Water torn along the hull, wind in the rig, the leech of the sail humming; ropes creak."""
    o = wind(n, 380, 5200) * (.050 + .0010 * np.minimum(v, 45))[:, None] + wind(n, 180, 900) * .040; hum = lp(np.sign(np.sin(np.cumsum(27 + 9 * np.sin(t * 5.1)) * 2 * np.pi / SR)), 300) * .018; m = np.arange(int(.16 * SR)) / SR; c = np.zeros(n)
    for a in np.arange(.35, t[-1] - .2, .83): put(c, np.sin(2 * np.pi * (210 + 240 * m) * m) * np.sin(np.pi * m / m[-1]) * (np.sin(2 * np.pi * 47 * m) > 0), a * SR, .05)
    return o + (hum + lp(c, 1800))[:, None]
def soar(n, t, v): return wind(n, 260, 1700) * (.03 + .0011 * v)[:, None]
def court(n, t, v):
    """A summer afternoon by the shore: a breeze in the trees, small waves, sparrows."""
    o = wind(n, 420, 3200) * .014 + wind(n, 160, 700) * .012; c = np.zeros(n); m = np.arange(int(.07 * SR)) / SR
    for a in np.sort(rng.uniform(0, t[-1] - .3, int(t[-1] * 4))):
        for k in range(rng.integers(1, 4)): f = rng.uniform(3300, 4600); put(c, np.sin(2 * np.pi * (f * m + 5200 * m * m * rng.choice((-1, 1)))) * np.sin(np.pi * m / m[-1]) ** 2, (a + k * .09) * SR, rng.uniform(.004, .011))
    return o + c[:, None]
def shopfloor(n, t, v):
    """Indoors: a warm hush, chocolate running, somewhere a spoon against copper."""
    o = np.stack([norm(lp(nz(n), 420, 2)) for _ in (0, 1)], 1) * .016; w = norm(bp(nz(n), 260, 1500)) * slow(n, 7, .5, 1.) * .020; m = np.arange(int(.05 * SR)) / SR; c = np.zeros(n)
    for a in np.sort(rng.uniform(0, t[-1] - .1, int(t[-1] * 17))): f = rng.uniform(280, 620); put(c, np.sin(2 * np.pi * (f * m + f * 4 * m * m)) * np.sin(np.pi * m / m[-1]) ** 2, a * SR, rng.uniform(.006, .022))
    return o + (w + c)[:, None]
def feet(n, t, v):
    o = wind(n, 300, 1500) * .012; m = np.arange(int(.12 * SR)) / SR
    for k in range(int(t[-1] * 2.88) + 1):
        if (k + .5) / 2.88 < t[-1] - .05 and v[min(int((k + .5) / 2.88 * SR), n - 1)] > 0: b = np.zeros(n); put(b, (np.sin(2 * np.pi * (150 - 8 * (k % 2)) * m) * np.exp(-m / .022) + norm(bp(nz(len(m)), 250, 1400)) * np.exp(-m / .012) * .5), (k + .5) / 2.88 * SR, .30); o += np.stack([b * (1.15 - .3 * (k % 2)), b * (.85 + .3 * (k % 2))], 1)
    return o
for a, b in (('pano', lambda n, t, v: bike(n, t, v) * ss(4.93, 5.53, t)[:, None] + wind(n, 240, 1500) * .022), ('bike', bike), ('bikex', bike), ('trn', arrive), *((('cho', shopfloor), ('chp', shopfloor)) if CHOC else (('ten', court), ('tep', court))), ('cab', rails), ('cabx', rails), ('boat', sailing if SAIL else motor), ('boatx', sailing if SAIL else motor), ('bird', soar), ('birdx', soar), ('run', feet)): bed(a, b)
def horn(fs, sec): n = int(sec * SR); t = np.arange(n) / SR; return sum(pulse(f, sec, .3, 0, 2600) for f in fs) / len(fs) * env(n, .03, .5, .8, .12)
if SAIL:                                                                       # the gybe: the sails flog, the boom slams over, the gennaker fills again
    for j, b in enumerate(np.arange(37.45, 38.1, .11)): n = int(.10 * SR); add(fx, norm(bp(nz(n), 160, 2600)) * np.exp(-np.arange(n) / SR / .022), b, .10 + .012 * j, .5 - .16 * j)
    n = int(.5 * SR); t = np.arange(n) / SR; add(fx, np.sin(2 * np.pi * 74 * t) * np.exp(-t / .10) + norm(bp(nz(n), 300, 3000)) * np.exp(-t / .03) * .4, 38.1, .62, -.2, .3); add(fx, norm(bp(nz(n), 90, 700)) * np.exp(-t / .12), 38.75, .22, -.4, .3); add(fx, swoosh(1.2 * SPB, 300, 4800, .5), 37.5, .13)
add(fx, horn((311, 392), .5), 16.9, .12, -.35, .6)                             # the S8 comes in
add(fx, horn((370, 466), .42), 26.9, .15, -.1, .6); add(fx, horn((311, 392), .62), 27.75, .15, -.1, .6)                                            # to the children on the viaduct
add(fx, lp(horn((147, 185, 220), 1.1), 1200), 32.3, .26, .6, .8); add(fx, gull(), 38.5, .05, -.5, .6); add(fx, gull(), 40.2, .04, .6, .6)          # the steamer greets
for f, g in ((10, .34), (29, .55), (79, .48)) if SAIL else ((29, .55), (79, .38)): n = int(.8 * SR); t = np.arange(n) / SR; add(fx, norm(bp(nz(n), 250, 5200, 1)) * np.exp(-t / .16) * .32 + np.sin(2 * np.pi * 62 * t) * np.exp(-t / .09) * .8, 32 + f / BEAT, g, 0, .2)          # the hull comes down
for f in (3, 10, 17, 73, 80, 87, 120, 127, 134, 162, 169, 176): x = swoosh(.24, 160, 1300, .4); add(fx, x, NEW + 64 + f / BEAT, .16)                                                    # wing beats
def call(): n = int(.95 * SR); t = np.arange(n) / SR; f = np.interp(t, [0, .10, .42, .5, .58, .66, .74, .95], [1900, 2650, 2150, 2450, 2100, 2420, 2080, 1850]); return np.sin(np.cumsum(f) * 2 * np.pi / SR) * env(n, .03, .5, .6, .15)
add(fx, call(), 44.9, .055, .1, 1.); add(fx, call(), NEW + 71.6, .05, -.2, 1.); add(fx, call(), NEW + 75.3, .045, .6, 1.); add(fx, call(), NEW + 2.4, .05, .5, 1.); [add(fx, swoosh(.26, 160, 1200, .4), NEW + q, .07, .3) for q in (1.8, 2.5, 6.5)]; add(fx, bell(293.7), 46.9, .10, -.5, .8); add(fx, bell(440.), 48.4, .06, -.2, .8)
add(fx, swoosh(4.8 * SPB, 180, 2600, .9), 65.1, .10, 0, .2)
if CHOC:
    def cream(): n = int(.17 * SR); t = np.arange(n) / SR; return norm(bp(nz(n), 700, 3400)) * np.sin(np.pi * np.linspace(0, 1, n)) ** 1.5 * .20 + np.sin(2 * np.pi * (190 * t + 900 * t * t)) * np.sin(np.pi * np.linspace(0, 1, n)) ** 2 * .6
    for j in range(7): add(fx, cream(), NEW + 45.15 + j * .5, .16, -.3 + .1 * j, .2); m = np.arange(int(.25 * SR)) / SR; add(fx, np.sin(2 * np.pi * 740 * 2 ** (j / 12 * 2) * m) * np.exp(-m / .03), NEW + 45.42 + j * .5, .035, -.3 + .1 * j, .5)
    m = np.arange(int(1.1 * SR)) / SR; ding = sum(np.sin(2 * np.pi * f * m) * np.exp(-m / d) * g for f, d, g in ((2093, .30, 1), (4186 * 1.01, .14, .5), (6310, .06, .3))); add(fx, ding, NEW + 40.1, .05, -.5, .7); add(fx, ding, NEW + 49., .05, .2, .7); add(fx, swoosh(2.2 * SPB, 300, 3600, .5), NEW + 40.2, .10, -.2)
else:                                                                          # the rally, on the frames of pov_tennis.py: struck at 40, 60, 80 and 100, on the clay at 53.5
    def struck(f, hard):
        """Strings: a short knock with the ring of the bed over it, and the air the racket moves."""
        n = int(.22 * SR); t = np.arange(n) / SR; return np.sin(2 * np.pi * f * t) * np.exp(-t / .020) + .55 * np.sin(2 * np.pi * f * 2.34 * t) * np.exp(-t / .010) + .7 * np.sin(2 * np.pi * (130 * t + 4 * (1 - np.exp(-t / .012)))) * np.exp(-t / .035) + norm(bp(nz(n), 900, 5200)) * np.exp(-t / .005) * .5 * hard
    def slide(sec): n = int(sec * SR); return norm(bp(nz(n), 1100, 5200)) * np.sin(np.pi * np.linspace(0, 1, n)) ** 1.3 * (1 + .5 * np.sin(2 * np.pi * 31 * np.arange(n) / SR))
    F = lambda f: NEW + 40 + f / BEAT
    for f, q, g, p in ((40, 520, .62, -.05), (60, 470, .80, .30), (80, 505, .30, 0), (100, 540, .92, .25)): add(fx, struck(q, 1.), F(f), g * .55, p, .45); add(fx, swoosh(.20, 500, 4200, .8), F(f) - .4, .05 + .10 * g, p, .1)
    n = int(.20 * SR); t = np.arange(n) / SR; add(fx, np.sin(2 * np.pi * (95 * t + 2.2 * (1 - np.exp(-t / .02)))) * np.exp(-t / .040) + norm(bp(nz(n), 700, 3600)) * np.exp(-t / .028) * .5, F(53.5), .42, .1, .25)
    for f in (1, 9, 15): add(fx, struck(300, .2)[:int(.09 * SR)], F(f), .06, .15, .2)                       # she bounces on her toes, the racket taps her hand
    for f, d, g, p in ((36, .22, .05, 0), (51, .26, .09, -.3), (57, .20, .07, .2), (62, .20, .06, -.2), (67, .20, .06, .2), (73, .20, .07, -.2), (79, .34, .11, 0)): add(fx, slide(d), F(f), g, p, .1)          # soles on clay
    add(fx, swoosh(.9 * SPB, 300, 6800, .82), F(41.6), .22, .1, .2); add(fx, swoosh(1.5 * SPB, 380, 5600, .3), F(60.5), .07, 0, .2); add(fx, swoosh(1.5 * SPB, 420, 6400, .25), F(100), .16, .1, .2)          # the ball past the lens; away again; out over the lake
    n = int(.6 * SR); t = np.arange(n) / SR; add(fx, norm(bp(nz(n), 420, 4200, 1)) * np.exp(-t / .10) * .5 + np.sin(2 * np.pi * (240 * t + 500 * t * t)) * np.exp(-t / .05) * .5, F(114.6), .34, -.35, .4)                       # plop
def splash(sec=1.7): n = int(sec * SR); t = np.arange(n) / SR; return norm(bp(nz(n), 180, 7500, 1)) * (np.exp(-t / .10) + .45 * np.exp(-t / .5)) * .42 + np.sin(2 * np.pi * (48 * t + 6 * (1 - np.exp(-t / .06)))) * np.exp(-t / .22)
x = splash(); k = int(.10 * SR); x = np.r_[x[:k], lp(x[k:], 700, 2) * 1.3]; add(fx, x, 69.7, .62, 0, .2); n = int(4 * SPB * SR); add(fx, norm(lp(nz(n), 240, 2)) * ss(0, .15, np.arange(n) / SR) * (1 - ss(n / SR - .1, n / SR, np.arange(n) / SR)), 70, .045)
for _ in range(46): m = int(rng.uniform(.03, .09) * SR); t = np.arange(m) / SR; f = rng.uniform(320, 1100); add(fx, np.sin(2 * np.pi * (f * t + f * 5 * t * t)) * np.sin(np.pi * np.linspace(0, 1, m)), 70.1 + 3.6 * rng.random() ** 1.3, rng.uniform(.03, .10), rng.uniform(-.7, .7), .2)
add(fx, swoosh(1.3 * SPB, 200, 6000, .95), 72.75, .13); add(fx, splash(1.4), 73.95, .42, 0, .3)


def place(g):
    """The sounds of the place alone, as loud as they are under the chip tune."""
    t = np.arange(int(2.2 * SR)) / SR; ir = np.stack([lp(A.rng.normal(size=len(t)), 3800, 1) * np.exp(-t / .38) * ss(0, .02, t) for _ in (0, 1)], 1); ir /= np.sqrt((ir ** 2).sum(0))
    return g * np.stack([hp((fx[:, e] + fftconvolve(wet[:, e], ir[:, e])[:L])[PAD:PAD + N], 32) for e in (0, 1)], 1)


if __name__ == '__main__':
    for n, x in (('music', music), ('place', fx)): print(n, 'rms', [f'{20 * np.log10(np.sqrt(np.mean(x[int(at(a)):int(at(b))] ** 2)) + 1e-9):.0f}' for a, b in ((-8, 0), *[(NEW + p, NEW + q) for p, q in ((0, 8), (8, 16), (16, 28), (28, 40), (40, 52), (52, 64), (64, 72), (72, 84), (84, 92), (92, 98), (98, 102), (102, 118))])])
    fade = np.ones(L); t = (np.arange(L) - at(88)) / SR; fade = 1 - ss(0, 2 * SPB, t); A.rng = np.random.default_rng(7); mix = (music * .95 + fx) * fade[:, None]
    if 'place' in sys.argv: np.save(f'{BUILD}/{TRACK}_place.npy', place(.105 / np.sqrt(np.mean(mix[PAD:PAD + N] ** 2))).astype(np.float32))          # for pov_song.py
    else: master(mix, (wet + wetm) * fade[:, None], N, f'{BUILD}/{TRACK}_audio.wav')
