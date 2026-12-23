"""The camera's way over the diorama between the passages -> build/iso_path.json. The road we skip in first person is flown at full tilt, following the rider."""
import json
from scipy.ndimage import gaussian_filter1d
import px_iso as I
from common import *

TR = dict(np.load(f'{BUILD}/track.npz')); ST = TR['start']; r = np.load(f'{GEO}/rasters.npz'); C, S, Z, N = r['r_C'], r['r_S'], r['r_Z'], r['r_N']; k = S <= 1436; C, S, Z, N = C[k], S[k], Z[k], N[k]
# from here the painted road runs on to the steamer pier; its bend, read off the picture
Q = np.array([[14650, 7490], [14694, 7564], [14790, 7641], [14860, 7707], [14905, 7749]], float); x, y, z = I.proj(np.c_[C + N * 1.2, Z]); X, Y = np.r_[x, Q[:, 0]], np.r_[y, Q[:, 1]]; SS = np.r_[S, 1436 + np.cumsum(np.r_[12., 13., 13., 11., 7.])]; dep = np.r_[z, np.full(5, np.nan)]
at = lambda s: np.stack([np.interp(s, SS, gaussian_filter1d(X, 1.2)), np.interp(s, SS, gaussian_filter1d(Y, 1.2))], -1)
CUT = [('intro', 4.5, None), ('w1', 2.2, 0), ('w2', 2.1, 1), ('w3', 1.5, 2), ('w4', 1.6, 3), ('outro', 5.5, None)]; out = []; t0 = 200.
def travel(a, b, va, vb, T, n):
    """Distance over time from speed va to vb that covers b - a: the needed surplus goes into one smooth hump."""
    t = np.linspace(0, T, n); h = 30 * (t / T) ** 2 * (1 - t / T) ** 2; v = va + (vb - va) * t / T; g = (b - a - (va + vb) / 2 * T) / T; c = np.r_[0, np.cumsum((v + g * h)[1:] + (v + g * h)[:-1]) / 2 * T / (n - 1)]; return a + c * (b - a) / c[-1]
for name, T, i in CUT:
    n = int(round(T * FPS)); u = np.linspace(0, 1, n)
    if name == 'intro': s = np.interp(np.arange(n) / FPS, [0, 1.6, T], [-22, -20, 6.]); s = gaussian_filter1d(s, 7, mode='nearest'); e = ss(0, .80, u) ** .9; sc = np.exp(np.log(.115) + (np.log(2.) - np.log(.115)) * e); wide = np.array([13300., 5900.]); cam = wide + (at(s) - wide) * (ss(0, .72, u))[:, None]
    elif name == 'outro': s = travel(1446, 1484, 6., .0, 2.0, 48); s = np.r_[s, np.full(n - 48, 1484.)]; e = ss(.26, 1., u); sc = np.exp(np.log(2.) + (np.log(.115) - np.log(2.)) * e); wide = np.array([13900., 6200.]); cam = at(s) + (wide - at(s)) * (e ** 1.6)[:, None]
    else: a, b = TR['s'][ST[i + 1] - 1, 1], TR['s'][ST[i + 1], 1]; s = travel(a, b, TR['v'][ST[i + 1] - 1, 1], TR['v'][ST[i + 1], 1], T, n); sc = 2 - 1.05 * np.sin(np.pi * u) ** 1.5; p = at(s); cam = np.stack([gaussian_filter1d(p[:, j], 3.2, mode='nearest') for j in (0, 1)], 1); cam = p + np.clip(cam - p, -110, 110)
    p, q = at(s), at(s + 1.2) - at(s - 1.2); q /= np.linalg.norm(q, axis=1, keepdims=True); d = np.interp(s, SS[:len(z)], z); spd = np.gradient(s) * FPS
    for j in range(n): out.append(dict(cut=name, t=round(t0, 4), cx=float(cam[j, 0]), cy=float(cam[j, 1]), sc=float(sc[j]), x=float(p[j, 0]), y=float(p[j, 1]), tx=float(q[j, 0]), ty=float(q[j, 1]), d=float(d[j]) if s[j] < 1434 else None, v=float(spd[j]), s=float(s[j]))); t0 += 1 / FPS
json.dump(out, open(f'{BUILD}/iso_path.json', 'w')); print(len(out), 'frames', {c[0]: sum(o['cut'] == c[0] for o in out) for c in CUT}, 'top speed', max(o['v'] for o in out))
