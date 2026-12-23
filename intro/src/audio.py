"""The sound of the ride, synthesised from the same baked track as the picture (no recordings).
Things in the world are point sources with a path: the travel time to each ear gives Doppler shift, direction and distance by itself.
Things on the bicycle (freewheel, chain, tyres, wind, brakes) are read straight from the wheel angle, the crank and the speed."""
import wave
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.ndimage import gaussian_filter1d
from common import *

SR = 48000; TR = dict(np.load(f'{BUILD}/track.npz')); START = TR['start']; NF = START[-1]; N = int(NF / FPS * SR); r = np.load(f'{GEO}/rasters.npz'); RC, RS, RZ = r['r_C'], r['r_S'], r['r_Z']; PAD = SR // 5
rng = np.random.default_rng(7)


def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, hi], 'band', fs=SR, output='sos'), x)
def lp(x, f, o=2): return sosfilt(butter(o, f, 'low', fs=SR, output='sos'), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x)
def nz(n): return rng.normal(size=n)
def norm(x): return x / (np.sqrt(np.mean(x * x)) + 1e-12)
def slow(n, hz, lo=0., hi=1.):
    """Slow random movement between lo and hi."""
    k = max(4, int(n / SR * hz * 4) + 4); x = gaussian_filter1d(rng.normal(size=k + 40), 1.6)[20:20 + k]; x = (x - x.min()) / (np.ptp(x) + 1e-9); return lo + (hi - lo) * np.interp(np.arange(n), np.linspace(0, n, k), x)
def road(s, t=0.):
    s = np.asarray(s, float); f = lambda q: np.stack([np.interp(q, RS, RC[:, 0]), np.interp(q, RS, RC[:, 1])], -1); d = unit(f(s + 1) - f(s - 1)); p = f(s); return np.stack([p[..., 0] + t * d[..., 1], p[..., 1] - t * d[..., 0], np.interp(s, RS, RZ)], -1)
def put(buf, x, at, g=1.):
    a = int(at); b0 = max(a, 0); b1 = min(a + len(x), len(buf))
    if b1 > b0: buf[b0:b1] += x[b0 - a:b1 - a] * g


class Shot:
    """One passage with a little handle on both sides; ears and head follow the track."""
    def __init__(s, i):
        s.i = i; a, b = START[i], START[i + 1]; s.dur = (b - a) / FPS; s.n = int(s.dur * SR) + 2 * PAD; s.t = (np.arange(s.n) - PAD) / SR; f = np.arange(b - a) / FPS; s.at = lambda k, j=1: np.stack([np.interp(s.t, f, q) for q in TR[k][a:b, j].reshape(b - a, -1).T], -1).squeeze(); s.v = s.at('v'); s.s = s.at('s'); s.wheel = s.at('wheel') + np.minimum(s.t, 0) * s.v[0] / .3405; s.crank = s.at('crank'); s.eye = s.at('eye'); s.right = TR['R'][a:b, 1][:, :, 0]; s.right = np.stack([np.interp(s.t, f, q) for q in s.right.T], -1); s.bz = s.at('bike')[:, 2]; s.out = np.zeros((s.n, 2)); s.wet = np.zeros((s.n, 2))

    def place(s, x, pos, gain=1., ref=1., wet=.15, soft=1.5):
        """Mono sound x made at pos (one point or a path per sample), heard by two moving ears."""
        P = np.broadcast_to(np.asarray(pos, float), (s.n, 3)); k = np.arange(s.n)
        for e, sg in ((0, -1), (1, 1)):
            q = P - (s.eye + s.right * .09 * sg); d = np.linalg.norm(q, axis=1); y = np.interp(k - d / 343. * SR, k, x, left=0, right=0); side = np.einsum('ij,ij->i', q, s.right) / d * sg; dull = lp(y, 1400, 1); m = .5 + .5 * side; y = (dull * (1 - m) * .8 + y * (.25 + .75 * m)) * gain * ref / np.sqrt(d * d + soft * soft)
            far = np.clip((d - 25) / 260, 0, .85); y = y * (1 - far) + lp(y, 1900, 1) * far; s.out[:, e] += y; s.wet[:, e] += y * wet

    def add(s, x, g=1., pan=0.):
        x = np.asarray(x); x = x[:, None] if x.ndim == 1 else x; s.out += x * np.asarray(g).reshape(-1, 1) * [np.cos((pan + 1) * np.pi / 4) * 1.41, np.sin((pan + 1) * np.pi / 4) * 1.41]


# ---------------------------------------------------------------- the bicycle
def bicycle(S):
    n, v = S.n, S.v; rate = np.gradient(S.crank) * SR; coast = lp(((rate < .3) & (v > .25)).astype(float), 9, 1).clip(0, 1)
    # wind in both ears, louder and brighter with the square of the speed
    for e in (0, 1):
        w = nz(n); g = slow(n, 1.7, .65, 1.25); q = (v / 10.) ** 2 * g; S.out[:, e] += norm(bp(w, 70, 260, 1)) * q * .017 + norm(bp(w, 260, 900, 1)) * q * v / 10 * .021 + norm(bp(w, 900, 3800, 1)) * q * (v / 10) ** 1.5 * slow(n, 3, .4, 1.) * .012
    # tyres on asphalt: hiss, body, and small knocks from the same roughness that moves the picture
    h = norm(bp(nz(n), 420, 2600, 1)) * .016 + norm(bp(nz(n), 90, 300, 1)) * .009; shake = np.abs(gaussian_filter1d(np.gradient(gaussian_filter1d(S.bz, SR * .012)), SR * .01)); shake = np.clip(shake / (np.median(shake) + 1e-12) - 1, 0, 3); S.add(h * (v / 9) ** 1.2 * (1 + .25 * lp(shake, 20, 1)))
    knock = lambda f, d: np.sin(2 * np.pi * f * np.arange(int(d * SR * 5)) / SR * (1 + .3 * np.exp(-np.arange(int(d * SR * 5)) / SR / d))) * np.exp(-np.arange(int(d * SR * 5)) / SR / d); k = np.zeros(n); rattle = np.zeros(n); q = 0.
    while q < S.dur:
        q += rng.exponential(.42); a = int(q * SR) + PAD
        if a < n and v[a] > 2: g = rng.uniform(.15, .8) * (v[a] / 10); [put(k, knock(rng.uniform(62, 95), .022), a + o * SR * 1.0 / v[a], g * c) for o, c in ((0, 1), (1, .7))]; put(rattle, bp(nz(2400), 1500, 5200) * np.exp(-np.arange(2400) / 420.), a + 100, g)
    for j in ((1090., 1129., 1168., 1207.) if S.i == 3 else ()):       # joints of the viaduct
        a = np.searchsorted(S.s, j); [put(k, knock(74, .035), a + o * SR / max(v[min(a, n - 1)], 1), 2.6 * c) for o, c in ((0, 1), (1, .8))] if 0 < a < n else None
    S.add(k * .055 + rattle * .035)
    # freewheel: one click for each tooth the hub passes; chain: one tick for each link on the sprocket
    def ticks(ph, teeth, body, jit):
        u = np.floor(ph * teeth / (2 * np.pi)); at = np.nonzero(np.diff(u) > 0)[0]; y = np.zeros(n + len(body)); [put(y, body, a, 1 + jit * rng.normal()) for a in at]; return y[:n]
    m = np.arange(420) / SR; click = sum(a * np.sin(2 * np.pi * f * m + p) for f, a, p in ((2650, 1., 0), (4120, .8, 1.), (6350, .5, 2.))) * np.exp(-m / .0011); link = (np.sin(2 * np.pi * 1450 * m) + .6 * np.sin(2 * np.pi * 3100 * m)) * np.exp(-m / .0016)
    S.add(ticks(S.wheel, 30, click, .18) * coast * np.clip(v / 3, .35, 1), .085); S.add(ticks(S.crank, 50, link, .4) * (1 - coast), .028); S.add(norm(bp(nz(n), 700, 2400, 1)) * (1 - coast) * (rate > .3) * (.6 + .4 * np.cos(2 * S.crank)), .0035)
    # brakes: pads on the disc as fast as the speed falls, quicker than the wind alone would take it
    dec = np.clip(-gaussian_filter1d(np.gradient(gaussian_filter1d(v, SR * .05)) * SR, SR * .06) - .25, 0, 4); dec *= v > .05; S.add(norm(bp(nz(n), 1100, 5200, 1)) * (1 + .35 * np.sin(6 * S.wheel)) * np.minimum(dec, 2.5), .0065); ph = np.cumsum(2 * np.pi * (610 + 14 * v)) / SR; S.add((np.sin(ph) + .4 * np.sin(2.01 * ph)) * np.clip(dec - 1.6, 0, 1.2) * np.clip(1.6 - abs(v - 2.6), 0, 1), .007)
    # the rider: breath while pedalling, calmer when the bicycle rolls
    b = np.zeros(n); q = .5
    while q < S.dur:
        for d, lo, hi, g in ((.62, 900, 3800, .6), (.85, 420, 1900, 1.)): m_ = int(d * SR); a = int(q * SR) + PAD; put(b, norm(bp(nz(m_), lo, hi, 1)) * np.sin(np.pi * np.linspace(0, 1, m_)) ** 1.5, a, g); q += d + .12
        q += .7
    S.add(b, .0065)


# ---------------------------------------------------------------- voices of the place
def bell(f, dur=7.):
    """A cast bell: hum, prime, minor third, fifth, nominal and the partials above, each beating slightly and dying at its own pace."""
    t = np.arange(int(dur * SR)) / SR; y = sum(a * np.exp(-t / d) * (np.sin(2 * np.pi * f * q * t + p) + .5 * np.sin(2 * np.pi * f * q * 1.0016 * t)) for q, a, d, p in ((.5, .45, 4.6, 0), (1., .55, 2.6, 1), (1.19, .75, 2.2, 2), (1.5, .28, 1.5, 3), (2., 1., 1.5, 4), (2.52, .35, .8, 5), (3.01, .45, .7, 1), (4.1, .32, .45, 2), (5.35, .20, .28, 3), (6.7, .12, .18, 4))); return y * np.minimum(1, t / .002) + bp(nz(len(t)), 900, 3500) * np.exp(-t / .012) * .5


def chirp(kind):
    if kind == 0:                                          # sparrow
        d = rng.uniform(.05, .09); t = np.arange(int(d * SR)) / SR; f = rng.uniform(3300, 4300) + 1500 * np.sin(np.pi * t / d) - 900 * t / d; e = np.sin(np.pi * t / d) ** .8; p = np.cumsum(f) * 2 * np.pi / SR; return (np.sin(p) + .25 * np.sin(2 * p)) * e
    if kind == 1:                                          # great tit: two alternating notes
        L = []; a, b = rng.uniform(4300, 4700), rng.uniform(3300, 3600)
        for j in range(int(rng.integers(3, 5))):
            for f, d in ((a, .10), (b, .13)): t = np.arange(int(d * SR)) / SR; L += [np.sin(2 * np.pi * f * t) * np.sin(np.pi * t / d) ** .5, np.zeros(int(.03 * SR))]
        return np.concatenate(L)
    L = []; f0 = rng.uniform(2400, 3000)                     # robin: a thin, falling, silvery phrase, the bird that sings in October
    for j in range(int(rng.integers(6, 12))): d = rng.uniform(.04, .16); t = np.arange(int(d * SR)) / SR; f = f0 * rng.uniform(1., 1.9) + rng.uniform(-900, 900) * t / d + rng.uniform(0, 220) * np.sin(2 * np.pi * 34 * t); L += [np.sin(np.cumsum(f) * 2 * np.pi / SR) * np.sin(np.pi * t / d) * rng.uniform(.4, 1), np.zeros(int(rng.uniform(.01, .05) * SR))]
    return np.concatenate(L)


def birds(S, rate, kinds=(.5, .2, .3), g=.05):
    q = -.2
    while q < S.dur:
        q += rng.exponential(1 / rate); k = rng.choice(3, p=kinds); x = np.zeros(S.n); a = int((q + .0) * SR) + PAD
        for j in range(int(rng.integers(2, 7)) if k == 0 else 1): put(x, chirp(k), a + j * rng.uniform(.13, .22) * SR)
        c = S.eye[np.clip(a, 0, S.n - 1)]; w = rng.uniform(0, 2 * np.pi); d = rng.uniform(9, 45); S.place(x, c + [d * np.cos(w), d * np.sin(w), rng.uniform(2, 9)], g * rng.uniform(.5, 1), 10., .45)


def air(S, g, leaves=.4):
    """The town far away, and wind in dry leaves."""
    for e in (0, 1): S.out[:, e] += norm(bp(nz(S.n), 60, 190, 1)) * g * .7 * slow(S.n, .3, .7, 1.) + norm(bp(nz(S.n), 2200, 7500, 1)) * g * leaves * slow(S.n, .5, 0, 1.) ** 1.5


def car(S, sfun, t, g, rpm=1500, sporty=0.):
    n = S.n; p = road(sfun(S.t), t) + [0, 0, .4]; x = norm(bp(nz(n), 500, 1900, 1)) * .8 + norm(bp(nz(n), 110, 420, 1)) * .55; w = np.cumsum(rpm / 60 * (1 + .012 * (slow(n, 2) - .5)) * np.ones(n)) * 2 * np.pi / SR
    e = sum(a * np.sin(k * w + k * k) for k, a in ((1, .25), (2, 1.), (4, .6 + .5 * sporty), (6, .3 + .5 * sporty), (8, .15 + .4 * sporty), (3, .3 * sporty), (5, .3 * sporty), (10, .3 * sporty), (12, .2 * sporty))); e = np.tanh(e * (1 + sporty)) * (.5 + .9 * sporty); S.place(x * (1 - .35 * sporty) + e, p, g, 3., .25)


def train(S):
    d = np.load(f'{GEO}/rail.npz'); L = [d[f'l{i}'] for i in range(int(d['n']))]; near = lambda p, q: np.linalg.norm(p[:2] - q) < 9; W = np.concatenate([next(p for p in L if near(p[0], [80, 843]) and near(p[-1], [236, 205])), next(p for p in L if near(p[0], [236, 203])), next(p for p in L if near(p[0], [298, -28]) and len(p) > 400)]); q = np.r_[0, np.cumsum(np.linalg.norm(np.diff(W, axis=0), axis=1))]; cross = q[np.argmin(np.linalg.norm(W[:, :2] - road(1146.)[:2], axis=1))]; lead = cross + 14.5 * (S.t - .4)
    mot = np.cumsum(560 + 95 * np.clip(S.t, 0, 9) / 9) * 2 * np.pi / SR
    for c in range(6):
        m = lead - 12.5 - 25.2 * c; P = np.stack([np.interp(m, q, W[:, k]) for k in range(3)], -1) + [0, 0, .8]; x = norm(bp(nz(S.n), 70, 380, 1)) * 1. + norm(bp(nz(S.n), 600, 2600, 1)) * .55 * slow(S.n, 6, .6, 1.)
        for o in (-9.7, -7.2, 7.2, 9.7):                   # wheels over a weld every 36 m
            u = np.floor((m + o) / 36.); [put(x, bp(nz(5200), 130, 1300) * np.exp(-np.arange(5200) / 900.), a, 6.) for a in np.nonzero(np.diff(u) > 0)[0]]
        if c in (0, 5): x += (np.sin(mot) + .5 * np.sin(2 * mot) + .35 * np.sin(3 * mot)) * .30
        S.place(x, P, .16, 6., .35, 4.)


def gull():
    L = []; f0 = rng.uniform(820, 1050)
    for j in range(int(rng.integers(2, 6))): d = rng.uniform(.22, .42) * (1 if j else 1.4); t = np.arange(int(d * SR)) / SR / d; f = f0 * (1 + .55 * np.sin(np.pi * t ** .6) - .25 * t); p = np.cumsum(f) * 2 * np.pi / SR; L += [sum(a * np.sin(k * p) for k, a in ((1, .6), (2, 1.), (3, .8), (4, .4), (5, .2))) * np.sin(np.pi * t) ** .6 * (1 + .3 * nz(len(t)) * t), np.zeros(int(rng.uniform(.05, .14) * SR))]
    return np.concatenate(L)


def harbour(S):
    n = S.n; e = road(1461.7); f = unit(road(1461.7) - road(1459.)); h = np.arctan2(f[1], f[0]); l = np.array([-f[1], f[0], 0]); come = ss(-2., 7., S.t)
    for j in range(46):                                     # small waves on the stones of the quay
        a = int(rng.uniform(-.2, S.dur) * SR) + PAD; d = rng.uniform(.25, .7); m = int(d * SR); x = np.zeros(n); w = norm(bp(nz(m), rng.uniform(260, 420), rng.uniform(900, 1900), 1)) * np.sin(np.pi * np.linspace(0, 1, m) ** .6) ** 2; b = np.arange(int(.05 * SR)) / SR; [put(w, np.sin(2 * np.pi * (rng.uniform(480, 900) * b + 3200 * b * b)) * np.exp(-b / .012), rng.uniform(.1, .8) * m, 1.6) for _ in range(3)]; put(x, w, a); S.place(x * come, e + f * rng.uniform(5, 9) + l * rng.uniform(-14, 14) + [0, 0, -.8], .060 * rng.uniform(.5, 1), 5., .1)
    for j in range(9): x = np.zeros(n); put(x, gull(), rng.uniform(.4, S.dur - .3) * SR + PAD); S.place(x, e + f * rng.uniform(20, 80) + l * rng.uniform(-45, 45) + [0, 0, 9], .055, 22., .5)
    t = np.arange(int(.5 * SR)) / SR                         # halyards tapping on the masts
    for j in range(3):
        x = np.zeros(n); q = rng.uniform(0, 1); fq = rng.uniform(1500, 2500)
        while q < S.dur: put(x, (np.sin(2 * np.pi * fq * t) + .5 * np.sin(2 * np.pi * fq * 2.76 * t)) * np.exp(-t / .09), q * SR + PAD, rng.uniform(.3, 1)); q += rng.choice([.32, .41, .9, 1.6])
        S.place(x * come, e + f * rng.uniform(12, 30) + l * rng.uniform(-22, 22) + [0, 0, 4], .020, 10., .3)
    c = np.array([np.cos(h + .30 + .30 + 1.9 - .30), np.sin(h + .30 + 1.9), 0]); p = e + np.array([np.cos(h + .30), np.sin(h + .30), 0]) * 235 - c * 4.6 * (S.t[:, None] - 5.5) + [0, 0, 8]
    d = 1.75; t = np.arange(int((d + .5) * SR)) / SR; env = ss(0, .14, t) * (1 - ss(d, d + .4, t)); bend = 1 - .05 * np.exp(-t / .07); y = sum(a * np.sin(np.cumsum(2 * np.pi * f0 * k * bend) / SR + k) for f0 in (174.6, 220., 261.6) for k, a in ((1, .8), (2, 1.), (3, .7), (4, .45), (5, .3), (6, .2), (8, .1))) * env + norm(bp(nz(len(t)), 700, 4000, 1)) * env * .5
    x = np.zeros(n); put(x, y, 6.05 * SR + PAD); S.place(x, p, .030, 200., 1.1)                    # the steamer greets the harbour
    a = np.arange(3600) / SR; clip = np.zeros(n); put(clip, (np.sin(2 * np.pi * 1900 * a) + np.sin(2 * np.pi * 740 * a)) * np.exp(-a / .006) + bp(nz(3600), 800, 6000) * np.exp(-a / .004), 7.75 * SR + PAD); put(clip, bp(nz(3600), 120, 900) * np.exp(-a / .02), 8.2 * SR + PAD, .9); S.add(clip, .11, .25)     # shoe out of the pedal, foot on the ground


def scene(i):
    global rng
    rng = np.random.default_rng(70 + i); S = Shot(i); bicycle(S); air(S, (.010, .009, .009, .010, .008)[i], (.45, .5, .5, .25, .15)[i])
    if i == 0:
        birds(S, 1.5); tower = road(3.) + [0, 0, 26] + 24 * np.array([*(lambda d: (d[1], -d[0]))(unit(road(4.) - road(2.))), 0])
        for f, T, o in ((293.7, 1.62, -5.8), (370., 1.38, -5.2), (440., 1.22, -5.5)):
            x = np.zeros(S.n + 8 * SR); q = o
            while q < S.dur: put(x, bell(f), (q + 6) * SR + PAD, rng.uniform(.8, 1)); q += T * rng.uniform(.99, 1.01)
            S.place(x[6 * SR:6 * SR + S.n], tower, .036, 26., .6, 8.)
    if i == 1: birds(S, 1.0); car(S, lambda t: 553 - 9.2 * t, -1.75, .17, 1700)
    if i == 2: birds(S, 1.7, (.7, .15, .15)); car(S, lambda t: 948 - 8. * t, -1.8, .17, 1450)
    if i == 3: birds(S, .4); train(S); car(S, lambda t: 1222 - 9.4 * t, -1.75, .20, 2900, 1.)
    if i == 4: birds(S, .5); harbour(S)
    del S.at; return S


def master(mix, wet, N, path):
    """Room, level and a soft ceiling."""
    t = np.arange(int(2.2 * SR)) / SR; ir = np.stack([lp(rng.normal(size=len(t)), 3800, 1) * np.exp(-t / .38) * ss(0, .02, t) for _ in (0, 1)], 1); ir /= np.sqrt((ir ** 2).sum(0)); mix += np.stack([fftconvolve(wet[:, e], ir[:, e])[:len(mix)] for e in (0, 1)], 1)
    y = mix[PAD:PAD + N]; y = np.stack([hp(y[:, e], 32) for e in (0, 1)], 1); t = np.arange(N) / SR; y *= (ss(0, .9, t) * (1 - ss(N / SR - 1.3, N / SR - .03, t)))[:, None]; env = np.sqrt(gaussian_filter1d((y ** 2).mean(1), .12 * SR)) + 1e-6; q = np.percentile(env, 70); y *= (np.maximum(env / q, .35) ** -.35)[:, None]; y *= .105 / np.sqrt(np.mean(y ** 2)); y = np.tanh(y * 1.05) * .93
    with wave.open(path, 'wb') as f: f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes((np.clip(y, -1, 1) * 32767).astype('<i2').tobytes())
    print('seconds', N / SR, 'peak', np.abs(y).max())


if __name__ == '__main__':
    mix, wet = np.zeros((N + 2 * PAD, 2)), np.zeros((N + 2 * PAD, 2)); X = int(.10 * SR)
    from multiprocessing import get_context
    with get_context('spawn').Pool(3) as P: SC = P.map(scene, range(5), chunksize=1)
    rng = np.random.default_rng(7)
    for i in range(5):                                       # a cut is a blink: the sound changes over in a tenth of a second behind the lids
        S = SC[i]; T = S.t; a = int(START[i] / FPS * SR); g = np.ones(S.n); g *= np.sqrt(ss(-.05, .07, T)) if i else 1; g *= np.sqrt(1 - ss(S.dur - .05, S.dur + .07, T)) if i < 4 else 1; w = g[:, None]; mix[a:a + S.n] += S.out * w; wet[a:a + S.n] += S.wet * w; print(f"{TR['names'][i]:10s} rms {20 * np.log10(np.sqrt(np.mean((S.out * w) ** 2))):.1f} dB  peak {np.abs(S.out).max():.2f}", flush=True)
    master(mix, wet, N, f'{BUILD}/audio.wav')
