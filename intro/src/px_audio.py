"""The soundtrack of the pixel version: the five passages keep their sound, the flights over the diorama get air, rushing speed and the harbour."""
import json
import audio as A
from audio import *

P = json.load(open(f'{BUILD}/iso_path.json')); ORDER = ['intro', 0, 'w1', 1, 'w2', 2, 'w3', 3, 'w4', 4, 'outro']


def flight(name):
    """Stereo sound of one map section, with the same handles as a passage."""
    A.rng = np.random.default_rng(sum(map(ord, name))); q = [p for p in P if p['cut'] == name]; T = len(q) / FPS; n = int(T * SR) + 2 * PAD; t = (np.arange(n) - PAD) / SR; f = np.arange(len(q)) / FPS; v = np.interp(t, f, [p['v'] for p in q]); near = np.interp(t, f, [p['sc'] for p in q]); o = np.zeros((n, 2)); wet = np.zeros((n, 2))
    if name[0] == 'w':                                     # a gust that climbs with the speed and swings from ear to ear
        e = np.clip(v / 260, 0, 1.2); x = nz(n)
        for lo, hi, g, w in ((140, 420, .075, .0), (420, 1300, .085, .35), (1300, 5200, .060, .75)):
            y = norm(bp(x, lo, hi, 1)) * g * np.interp(e, [0, w * .6, w * .6 + .4, 1.3], [0, .06, .8, 1.]); s = np.sin(np.pi * t / T) * .5; o += np.stack([y * (1 - s * np.cos(np.pi * t / T)), y * (1 + s * np.cos(np.pi * t / T))], 1)
        ph = np.cumsum(90 + 240 * e ** 1.3) * 2 * np.pi / SR; o += ((np.sin(ph) + .5 * np.sin(2 * ph) + .3 * np.sin(3 * ph)) * .030 * e)[:, None]; u = np.cumsum(v / .3405) / SR * 30 / (2 * np.pi); u = np.minimum(u, 1e9); k = np.nonzero(np.diff(np.floor(u / np.maximum(1, v / 14))) > 0)[0]; m = np.arange(300) / SR; c = np.zeros(n); [put(c, np.sin(2 * np.pi * 2900 * m) * np.exp(-m / .001), a, .05) for a in k]; o += c[:, None]
    else:
        for e in (0, 1): o[:, e] += norm(bp(nz(n), 180, 900, 1)) * .010 * slow(n, .5, .5, 1) + norm(bp(nz(n), 60, 200, 1)) * .008
        for _ in range(int(T * 2.2)):
            x = chirp(int(A.rng.integers(0, 3))); g = A.rng.uniform(.006, .020); p = A.rng.uniform(.2, .8); a = A.rng.uniform(.3, T - .4) * SR + PAD
            for e in (0, 1): b = np.zeros(n); put(b, x, a, g * (p if e else 1 - p) * 1.6); b *= np.clip(near + .15, 0, 1); o[:, e] += b; wet[:, e] += b * .6
    if name == 'intro':                                    # the bells grow as the eye comes down to the church
        for f0, T_, o_ in ((293.7, 1.62, -1.9), (370., 1.38, -.9), (440., 1.22, -.2)):
            c = o_
            while c < T: b = np.zeros(n + 6 * SR); put(b, bell(f0), (c + 6) * SR + PAD, .024); b = b[6 * SR:]; far = lp(b, 1300, 1); g = ss(.2, 1.6, near); y = (far * (1 - g) * .55 + b * g); o += np.stack([y * .9, y * 1.1], 1); wet += y[:, None] * .7; c += T_
        d = np.clip(np.gradient(near) * SR / 1.2, 0, 1); o += (norm(bp(nz(n), 200, 1400, 1)) * d * .035)[:, None]
    if name == 'outro':
        for j in range(12):
            m = int(rng.uniform(.4, .9) * SR); w = norm(bp(nz(m), 280, 1500, 1)) * np.sin(np.pi * np.linspace(0, 1, m) ** .6) ** 2 * .014; p = rng.uniform(.25, .75); a = A.rng.uniform(0, 3.4) * SR + PAD; b = np.zeros(n); put(b, w, a); b *= np.clip(near / 1.5, .1, 1); o += np.stack([b * (1 - p) * 2, b * p * 2], 1)
        for a in (.5, 1.7, 2.6, 3.9): b = np.zeros(n); put(b, gull(), a * SR + PAD, .013); o += b[:, None]; wet += b[:, None]
        for f0, T_, o_ in ((293.7, 1.62, .4), (370., 1.38, 1.1), (440., 1.22, 1.6)):                # and from far up the hill, the bells again
            c = o_
            while c < T: b = np.zeros(n); put(b, lp(bell(f0), 1500, 1), c * SR + PAD, .016); b *= ss(0, 2.5, t); o += b[:, None]; wet += b[:, None] * .9; c += T_
    return o, wet


def piece(k):
    if isinstance(k, str): return flight(k)
    S = scene(k); return S.out, S.wet


if __name__ == '__main__':
    from multiprocessing import get_context
    with get_context('spawn').Pool(3) as Q: R = Q.map(piece, ORDER, chunksize=1)
    tot = sum(len(o) - 2 * PAD for o, _ in R); mix, wet = np.zeros((tot + 3 * PAD, 2)), np.zeros((tot + 3 * PAD, 2)); a = 0
    for i, (o, w) in enumerate(R):
        n = len(o); T = (n - 2 * PAD) / SR; t = (np.arange(n) - PAD) / SR; g = (np.sqrt(ss(-.07, .09, t)) if i else 1) * (np.sqrt(1 - ss(T - .07, T + .09, t)) if i < len(R) - 1 else 1) * np.ones(n); mix[a:a + n] += o * g[:, None]; wet[a:a + n] += w * g[:, None]; print(f'{ORDER[i]!s:6s} at {a / SR:5.2f}  rms {20 * np.log10(np.sqrt(np.mean(o ** 2)) + 1e-9):.1f} dB'); a += n - 2 * PAD
    A.rng = np.random.default_rng(7); master(mix, wet, tot, f'{BUILD}/px_audio.wav')
