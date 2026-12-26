"""A song in place of the intro's own chip tune:  pov_song.py song.mp3 film.mp4 out.mp4 [place=0.9] [from=SECONDS] [tempo=keep]
The film is cut to 144 beats a minute, a first beat at 0:00. The song's own beat is measured, brought to exactly 144 if it is a little off, and laid on that grid; the sounds
of the place (RIDE_BOAT=yacht pov_audio.py place) stay underneath. The pictures are not touched."""
import os, re, subprocess, sys
import numpy as np
from common import BUILD
SR, BPM = 48000, 144.; opt = dict(a.split('=') for a in sys.argv[4:]); song, film, out = sys.argv[1:4]
def load(f, af='anull'): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-vn', '-af', af, '-ar', str(SR), '-ac', '2', '-f', 'f32le', '-'], stdout=subprocess.PIPE, check=True).stdout, '<f4').reshape(-1, 2).astype(float)
def loud(x):
    r = subprocess.run(['ffmpeg', '-nostats', '-hide_banner', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af', 'ebur128=peak=true', '-f', 'null', '-'], input=x.astype('<f4').tobytes(), stderr=subprocess.PIPE).stderr.decode()
    return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', r)[-1]), float(re.findall(r'Peak:\s+(-?[\d.]+) dBFS', r)[-1])
def beat(x):
    """The strongest tempo, the one near 144, the time of the first beat, and how clear it is (1 = every hit on the grid). The tempo and the fine position come from beats, halves and quarters
    together, for a busy song often has a hit on every sixteenth; which of the four sixteenths is the beat, the bass drum says."""
    m = x.mean(1); h, n = 240, 1024; i = np.arange(0, len(m) - n, h); L = np.log1p(200 * np.abs(np.fft.rfft(m[i[:, None] + np.arange(n)] * np.hanning(n), axis=1))); o = np.maximum(np.diff(L, axis=0), 0).sum(1); t = (i[1:] + n / 2) / SR; o -= o.mean()
    f = lambda b: abs(np.exp(-2j * np.pi / 60 * np.outer(b, t)) @ o); P = lambda b: f(b) + .5 * f(2 * b) + .5 * f(4 * b)
    B = np.arange(100, 200, .1); best = B[P(B).argmax()]; B = np.arange(BPM - 5, BPM + 5, .1); b = B[P(B).argmax()]; B = np.arange(b - .1, b + .1, .005); b = B[P(B).argmax()]; per = 60 / b
    z = (o * np.exp(2j * np.pi * 4 * t / per)).sum(); fine = np.angle(z) / (2 * np.pi) * per / 4 + .005                                 # .005: the window notices a hit a little before its middle gets there
    F = np.fft.rfft(m); q = np.fft.rfftfreq(len(m), 1 / SR); F[(q < 38) | (q > 105)] = 0; e = np.sqrt(np.convolve(np.fft.irfft(F, len(m)) ** 2, np.ones(480) / 480, 'same')); at = lambda s: e[np.clip((s * SR).astype(int), 0, len(e) - 1)]
    g = fine + np.arange(4, int(len(m) / SR / per) * 4 - 4) * per / 4; rise = np.max([at(g + d) for d in (0, .01, .02, .03, .04, .05)], 0) - np.min([at(g - d) for d in (.01, .02, .03)], 0); k = [rise[j::4].mean() for j in range(4)]; j = int(np.argmax(k))
    print('bass drum on the four sixteenths:', ' '.join(f'{v / max(k):.2f}' for v in k)); return best, b, (fine + j * per / 4) % per, abs(z) / abs(o).sum()
x = load(song); best, bpm, ph, clear = beat(x); print(f'{len(x) / SR:.2f} s, strongest tempo {best:.2f}, near 144: {bpm:.2f}, first beat at {ph:.3f} s, clearness {clear:.2f}')
off = abs(best - BPM) > 5
if off: print('!! this song does not run at 144: its beat will not meet the cuts')
if not off and abs(bpm - BPM) > .03 and opt.get('tempo') != 'keep': x = load(song, f'aresample={SR},asetrate={SR * BPM / bpm:.3f},aresample={SR}:filter_size=64'); _, bpm, ph, _ = beat(x); print(f'brought to {bpm:.2f}, first beat at {ph:.3f} s')          # run faster or slower like a record: the hits stay sharp, and up to 2 % nobody hears the pitch
N = len(np.load(p := f"{BUILD}/pov{os.environ.get('RIDE_BOAT', '')}_place.npy", mmap_mode='r')); per = 60 / BPM; a = float(opt['from']) if 'from' in opt else ph - (per if ph > per / 2 else 0)          # the beat nearest to its start goes to 0:00
k = int(round(a * SR)); x = x[k:] if k >= 0 else np.r_[np.zeros((-k, 2)), x]; end = min(len(x), N); y = np.zeros((N, 2)); y[:end] = x[:end]; q = int(1.3 * SR)
if len(x) >= N: y[-q:] *= np.cos(np.linspace(0, np.pi / 2, q))[:, None] ** 2
y *= 10 ** ((-15.5 - loud(y)[0]) / 20); y += np.load(p) * float(opt.get('place', .9)); i, pk = loud(y); g = 10 ** ((-14.5 - i) / 20); y *= g; y = np.where(abs(y) > .7, np.sign(y) * (.7 + .15 * np.tanh((abs(y) - .7) / .15)), y); print('loudness, peak: %.1f %.1f' % loud(y), '| the song starts %.3f s into itself and lasts to %.2f of %.2f s' % (a, end / SR, N / SR))
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', film, '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', out], input=y.astype('<f4').tobytes(), check=True)
