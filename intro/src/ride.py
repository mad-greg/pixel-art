"""The performance: five passages of one descent, baked for every frame and three shutter moments - speed, line, lean, steering, gaze, blinks.
Picture and sound both read BUILD/track.npz, so every freewheel click and every bump belongs to a frame."""
import json
import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter1d
from common import *

r = np.load(f'{GEO}/rasters.npz'); C, S, Z, HW = r['r_C'], r['r_S'], r['r_Z'], r['r_half']; i0 = S >= -60; C, S, Z, HW = C[i0], S[i0], Z[i0], HW[i0]
# name, length s, start on the route m, speed keys (t, m/s), line keys (t, m right of the middle), gaze keys (t, yaw deg left +, pitch deg, seconds taken)
SHOTS = [
    ('Kirche', 10.5, 6., [(0, 4.2), (3, 6.2), (7, 9.4), (10.5, 11.2)], [(0, 1.3), (5, 1.5), (10.5, 1.6)], [(0, 0, 0, .1), (.9, -21, 8, 1.3), (3.7, 0, 0, 1.2), (6.4, -14, 2, 1.0), (8.6, 0, 0, 1.0)]),
    ('Kurve', 8.5, 437., [(0, 9.), (3.2, 7.8), (5.5, 8.8), (8.5, 10.8)], [(0, 1.6), (3, 2.1), (4.6, 1.0), (8.5, 1.6)], [(0, 0, 0, .1), (5.0, -13, 2, 1.0), (7.0, 0, 0, 1.0)]),
    ('Schulhaus', 8.5, 838., [(0, 10.4), (2.6, 8.), (4.6, 7.6), (8.5, 10.4)], [(0, .9), (3.6, 1.9), (5.2, 1.7), (8.5, 1.2)], [(0, 0, 0, .1), (6.0, 10, 2, 1.0), (7.6, 0, 0, .8)]),
    ('Viadukt', 9.5, 1080., [(0, 10.4), (3, 11.6), (6, 11.2), (9.5, 11.8)], [(0, 1.5), (4, .9), (9.5, 1.3)], [(0, 0, 0, .1), (1.3, -20, -3, 1.1), (4.3, 0, 0, 1.1), (6.6, 9, 1, 1.0), (8.2, 0, 0, 1.0)]),
    ('Bendlikon', 9.5, 1394., [(0, 10.6), (3, 11.0), (5.6, 8.0), (7.6, 1.0), (8.2, 0), (9.5, 0)], [(0, 1.2), (3, .4), (9, 0.)], [(0, 0, 0, .1), (5.6, 13, 1, 1.6)]),
]
NF = [int(round(q[1] * FPS)) for q in SHOTS]; START = np.r_[0, np.cumsum(NF)]; DT = 1 / 240; SH = np.array([-.18, 0, .18]) / FPS
EYE = np.array([-.02, 0, 1.425]); g = np.random.default_rng(12); K = {}


def mj(x): x = np.clip(x, 0, 1); return x ** 3 * (10 - 15 * x + 6 * x * x)
def keyed(t, k): k = np.array(k, float); return PchipInterpolator(k[:, 0], k[:, 1])(np.clip(t, k[0, 0], k[-1, 0]))
def noise(n, hz, seed):
    x = np.random.default_rng(seed).normal(size=n + 800); return (lambda y: (y / y.std())[400:400 + n])(gaussian_filter1d(x, .19 / hz / DT))
def rot(ax, a):
    c, s = np.cos(a), np.sin(a); o, i = np.zeros_like(c), np.ones_like(c)
    M = dict(x=[[i, o, o], [o, c, -s], [o, s, c]], y=[[c, o, s], [o, i, o], [-s, o, c]], z=[[c, -s, o], [s, c, o], [o, o, i]])[ax]; return np.moveaxis(np.array([np.array(q) for q in M]), -1, 0)


tan = unit(gaussian_filter1d(np.gradient(C, axis=0), 6, axis=0, mode='nearest')); yaw_c = np.unwrap(np.arctan2(tan[:, 1], tan[:, 0])); kap = gaussian_filter1d(np.gradient(yaw_c, S), 14, mode='nearest'); out = {k: [] for k in 'eye R bike Rb steer wheel v s grade lean crank'.split()}; bumps = []
for si, (name, dur, st, vk, lk, gk) in enumerate(SHOTS):
    t = np.arange(-120, int(dur / DT) + 240) * DT; v = np.maximum(gaussian_filter1d(keyed(t, vk), .25 / DT, mode='nearest'), 0); v = np.where(t > (8.2 if si == 4 else 99), 0, v); s = st + np.cumsum(v) * DT; s -= np.interp(0, t, s) - st; lat = gaussian_filter1d(keyed(t, lk), .3 / DT, mode='nearest')
    P = lambda s, l: np.stack([np.interp(s, S, C[:, 0]) + l * np.interp(s, S, tan[:, 1]), np.interp(s, S, C[:, 1]) - l * np.interp(s, S, tan[:, 0])], 1); hw = np.interp(s, S, HW); p = P(s, lat); z = np.interp(s, S, Z) + .05 * (1 - np.clip(abs(lat) / hw, 0, 1)); d = np.stack([P(s + .5, np.interp(t + .5 / np.maximum(v, 1), t, lat)) - P(s - .5, np.interp(t - .5 / np.maximum(v, 1), t, lat))], 0)[0]; yaw = np.unwrap(np.arctan2(d[:, 1], d[:, 0])); yaw = gaussian_filter1d(yaw, .10 / DT, mode='nearest'); grade = np.interp(s, S, gaussian_filter1d(np.gradient(Z, S), 6)); pitch = np.arctan(gaussian_filter1d(grade, .08 / DT, mode='nearest'))
    k = np.interp(s, S, kap); lean = gaussian_filter1d(np.arctan(v * v * k / 9.81), .16 / DT, mode='nearest'); lean += np.radians(.7) * noise(len(t), .5, 40 + si) * np.clip(v / 4, 0, 1); rough = np.clip(v / 9, 0, 1.2)
    b1, b2 = noise(len(t), 7, 50 + si) * .0016 * rough, noise(len(t), 13, 60 + si) * .0009 * rough; bz = b1 + b2; pr = np.radians(.16) * noise(len(t), 5, 70 + si) * rough; dead = np.radians(.9) * noise(len(t), .45, 80 + si); rx = noise(len(t), 1.1, 90 + si) * np.radians(.5)
    # the bicycle: heading, nose down with the hill, leaning into the bend about the line of the tyres
    Rb = rot('z', yaw) @ rot('y', -pitch - pr) @ rot('x', -lean); B = np.c_[p, z + bz]; steer = np.arctan(1.0 * k) * 1.2 + np.radians(.8) * noise(len(t), .8, 95 + si) * np.clip(1.5 - v / 9, .4, 1)
    # the head: stays more upright than the bike, looks where it will be in a second or so
    look = P(s + 5 + 1.05 * v, 1.2 + 0 * s); e0 = B + np.einsum('nij,j->ni', rot('z', yaw) @ rot('y', -pitch) @ rot('x', -lean * .82), EYE); q = look - e0[:, :2]; gy = np.unwrap(np.arctan2(q[:, 1], q[:, 0])); gy += 2 * np.pi * np.round((yaw - gy) / (2 * np.pi)); gy = yaw + (gy - yaw) * .92; zl = np.interp(s + 5 + 1.05 * v, S, Z) + 1.45; gp = np.arctan2(zl - e0[:, 2], np.linalg.norm(q, axis=1)) * .85 - np.radians(11.5)
    ay, ap = np.zeros(len(t)), np.zeros(len(t)); y0 = p0 = 0.
    for a, yy, pp, w in gk: e = mj((t - a) / w); ay += e * (yy - y0); ap += e * (pp - p0); y0, p0 = yy, pp
    sm = lambda x, w: gaussian_filter1d(x, w / DT, mode='nearest'); HY = sm(gy, .14) + np.radians(ay) + dead; HP = sm(gp, .12) + np.radians(ap) + dead[::-1] * .5 + pr * .35; HR = -lean * .42 + rx * .8 + np.radians(ay) * -.05
    eye = e0 + np.c_[0 * s, 0 * s, sm(bz, .02) * .7]; H = rot('z', HY) @ rot('y', -HP) @ rot('x', HR); Rc = np.stack([-H[:, :, 1], H[:, :, 2], -H[:, :, 0]], 2)      # camera axes: right, up, back
    pedal = np.clip(ss(.4, .9, t) * (1 - ss(5.2, 5.6, t)), 0, 1) if si == 0 else ss(5.6, 6.0, t) * (si in (1, 2)); crank = np.cumsum(pedal * 2 * np.pi * np.clip(v / 6.2, .6, 1.6)) * DT; wh = (s - st) / .3405
    f = (np.arange(NF[si])[:, None] / FPS + SH[None]).ravel(); I = lambda x: np.stack([np.interp(f, t, x.reshape(len(t), -1)[:, j]) for j in range(x.reshape(len(t), -1).shape[1])], 1).reshape(len(f), *x.shape[1:]).reshape(NF[si], 3, *x.shape[1:])
    def orth(M): u, _, w = np.linalg.svd(M); return u @ w
    for n, x in (('eye', eye), ('R', Rc), ('bike', B), ('Rb', Rb), ('steer', steer), ('wheel', wh), ('v', v), ('s', s), ('grade', grade), ('lean', lean), ('crank', crank)): x = I(x); out[n].append(orth(x) if n in ('R', 'Rb') else x)
    print(f'{name:10s} {NF[si]:4d} frames  s {st:.0f} -> {np.interp(dur, t, s):.0f} m   lean {np.degrees(lean).min():.0f}..{np.degrees(lean).max():.0f}   drop {np.interp(st, S, Z) - np.interp(np.interp(dur, t, s), S, Z):.1f} m')
TR = {k: np.concatenate(v).astype(np.float64) for k, v in out.items()}; n = START[-1]; f = np.arange(n) / FPS
lid = np.zeros(n)                                         # blinks cover the cuts; 0 open, 1 shut
for c in START[1:-1]: lid = np.maximum(lid, np.interp(np.arange(n), [c - 4, c - .6, c + .4, c + 5], [0, 1, 1, 0]))
lid = np.maximum(lid, np.interp(f, [0, .12, .75], [1, 1, 0])); lid = np.maximum(lid, np.interp(f, [n / FPS - .75, n / FPS - .10], [0, 1]))
np.savez(f'{BUILD}/track.npz', start=START, lid=lid, shot=np.repeat(np.arange(len(SHOTS)), NF), names=np.array([q[0] for q in SHOTS]), **TR); print('frames', n, 'seconds', n / FPS)
