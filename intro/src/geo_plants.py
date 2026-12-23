"""Trees, shrubs, turf and fallen leaves grown by a small recursive branching model. Everything is unit-sized and instanced later."""
import sys
import numpy as np
from common import *


def grow(p, d, L, r0, r1, n, wander, lift, g):
    P = [np.array(p, float)]; d = unit(d)
    for _ in range(n):
        d = unit(d + g.normal(0, wander, 3) + [0, 0, lift / n]); P.append(P[-1] + d * L / n)
    return np.array(P), r0 + (r1 - r0) * np.linspace(0, 1, n + 1) ** .8


def off(d, ang, az):
    d = unit(d); a = unit(np.cross(d, [.31, .2, .93])); b = np.cross(d, a)
    return unit(d * np.cos(ang) + (a * np.cos(az) + b * np.sin(az)) * np.sin(ang))


def blades(m, pos, ax, nr, L, w, c, fold=.25):
    """Leaves as two folded facets along the midrib: base, tip and two shoulders."""
    ax = unit(ax); s = unit(np.cross(nr, ax)); n = np.cross(ax, s); L = L[:, None]; k = len(pos)
    v = np.stack([pos, pos + ax * L * .48 + s * L * w * .5 + n * L * fold * w, pos + ax * L + n * L * -.06, pos + ax * L * .48 - s * L * w * .5 + n * L * fold * w], 1)
    i = np.arange(k)[:, None] * 4; m.add(v.reshape(-1, 3), i + [0, 1, 2, 3], np.tile([[.5, 0], [1, .5], [.5, 1], [0, .5]], (k, 1)), c=np.repeat(c, 4))


def broadleaf(seed, crown=.22, spread=.33, prim=24, nl=95, leaf=.0125, droop=0., up=.5):
    """A tree of height 1."""
    g = np.random.default_rng(seed); W, V = Mesh(), Mesh(); P, R = grow([0, 0, -.03], [g.normal(0, .04), g.normal(0, .04), 1], 1., .017, .003, 12, .035, .15, g); R = R * (1 + .7 * np.exp(-np.clip(P[:, 2], 0, 9) / .02)); a, f, uv = tube(P, R, 10); W.add(a, f, uv); az = g.uniform(0, 6)
    pos, ax = [], []
    for z in np.linspace(crown ** .7, .95, prim) ** (1 / .7):
        q = (z - crown) / (1 - crown); i = np.interp(z, P[:, 2], np.arange(len(P))); b = np.array([np.interp(i, np.arange(len(P)), P[:, k]) for k in range(3)]); az += 2.4 + g.normal(0, .3)
        L = spread * g.uniform(.8, 1.15) * (np.sin(np.pi * np.clip(.18 + .80 * q, 0, 1)) ** .7 + .08); p1, r1 = grow(b, off([0, 0, 1], np.radians(g.uniform(55, 80) - 32 * q), az), L, .0062 * (1 - .6 * q) + .001, .0012, 7, .13, up * .35 - droop, g); a, f, uv = tube(p1, r1, 6); W.add(a, f, uv)
        for t in np.linspace(.25, 1, max(4, int(30 * L))):
            j = min(6, max(1, int(t * 7))); d2 = off(p1[j] - p1[j - 1], g.uniform(.5, 1.2), g.uniform(0, 6.28)) * [1, 1, .7]; p2, r2 = grow(p1[j], d2, L * g.uniform(.22, .42), .0017, .0006, 4, .2, .1 - droop, g); a, f, uv = tube(p2, r2, 4); W.add(a, f, uv)
            u = g.uniform(.15, 1.08, nl) * 4; k = np.clip(u.astype(int), 0, 3); x = p2[k] + (p2[k + 1] - p2[k]) * (u - k)[:, None]; pos.append(x + g.normal(0, .012, (nl, 3))); ax.append(unit(d2) * .5 + g.normal(0, .6, (nl, 3)) + [0, 0, -.3 - droop])
    pos, ax = np.concatenate(pos), np.concatenate(ax); n = len(pos); blades(V, pos, ax, np.array([0, 0, 1.]) + g.normal(0, .5, (n, 3)), leaf * g.uniform(.7, 1.25, n), .72, g.random(n)); return W, V


def conifer(seed, spread=.17, layers=34, narrow=False):
    g = np.random.default_rng(seed); W, V = Mesh(), Mesh(); a, f, uv = tube(np.array([[0, 0, -.03], [0, 0, .5], [0, 0, 1.]]), [.013, .008, .001], 8); W.add(a, f, uv); pos, ax, sz = [], [], []
    for z in np.linspace(.04 if narrow else .09, .985, layers):
        L = spread * (1 - z) ** (.75 if not narrow else .45) * g.uniform(.85, 1.1) + .008
        for az in np.arange(0, 6.28, 6.28 / g.integers(7, 11)) + g.uniform(0, 6):
            d = np.array([np.cos(az), np.sin(az), (.9 if narrow else -.12) + .5 * z]); p, r = grow([0, 0, z], d, L, .0025, .0006, 5, .05, .10, g)
            if not narrow: a, f, uv = tube(p, r, 4); W.add(a, f, uv)
            n = int(26 + 240 * L); u = g.uniform(.1, 1.05, n) * 5; k = np.clip(u.astype(int), 0, 4); x = p[k] + (p[k + 1] - p[k]) * (u - k)[:, None]; sd = np.cross(unit(d), [0, 0, 1]) * g.choice([-1, 1], n)[:, None]
            pos.append(x + g.normal(0, .003, (n, 3))); ax.append(unit(d) * .8 + sd * g.uniform(.3, 1.2, n)[:, None] + [0, 0, -.25] + g.normal(0, .2, (n, 3))); sz.append(g.uniform(.015, .030, n))
    pos, ax, sz = map(np.concatenate, (pos, ax, sz)); blades(V, pos, ax, np.array([0, 0, 1.]) + g.normal(0, .4, (len(pos), 3)), sz, .30, g.random(len(pos)), .1); return W, V


def shrub(seed, n=2600, box=False, leaf=.075):
    """Fills a unit footprint and unit height; leaves sit in a shell with a dark twiggy heart."""
    g = np.random.default_rng(seed); W, V = Mesh(), Mesh()
    for _ in range(9): p, r = grow([g.normal(0, .05), g.normal(0, .05), -.05], [g.normal(0, .5), g.normal(0, .5), 1], .85, .02, .004, 5, .15, .1, g); a, f, uv = tube(p, r, 4); W.add(a, f, uv)
    if box: q = g.uniform(-1, 1, (n, 3)); k = np.argmax(abs(q), 1); e = g.random(n) < .75; q[np.arange(n)[e], k[e]] = np.sign(q[np.arange(n)[e], k[e]]) * g.uniform(.86, 1.04, e.sum()); o = q; x = q * [.56, .56, .5] + [0, 0, .5]
    else:
        q = unit(g.normal(0, 1, (n, 3))); lump = 1 + .16 * np.sin(q[:, 0] * 5 + seed) * np.sin(q[:, 1] * 4.3 + 1) + .1 * np.sin(q[:, 2] * 7 + 2); o = q; x = q * (g.uniform(.55, 1, n) ** .4 * lump)[:, None] * [.66, .66, .5] + [0, 0, .5]
    blades(V, x, o * .5 + g.normal(0, .7, (n, 3)) + [0, 0, .2], o + g.normal(0, .5, (n, 3)), leaf * g.uniform(.7, 1.3, n), .62, g.random(n)); return W, V


def turf(seed, n=420, r=.42):
    g = np.random.default_rng(seed); m = Mesh(); a, q = g.uniform(0, 6.28, n), r * np.sqrt(g.random(n)); p = np.stack([np.cos(a) * q, np.sin(a) * q, 0 * q - .01], 1); h = g.uniform(.035, .10, n) * (1 + .4 * g.random(n) ** 4); az = g.uniform(0, 6.28, n); s = np.stack([np.cos(az), np.sin(az), 0 * az], 1); l = np.stack([-s[:, 1], s[:, 0], 0 * az], 1) * (h * g.uniform(.1, .7, n))[:, None]; w = .0028
    z = h[:, None] * [0, 0, 1.]; v = np.stack([p - s * w, p + s * w, p + s * w * .7 + z * .6 + l * .35, p - s * w * .7 + z * .6 + l * .35, p + z + l, p + z + l], 1); i = np.arange(n)[:, None] * 6; f = np.concatenate([i + [0, 1, 2, 3], i + [3, 2, 4, 5]]); m.add(v.reshape(-1, 3), f, np.tile([[0, 0], [1, 0], [1, .6], [0, .6], [.5, 1], [.5, 1]], (n, 1)), c=np.repeat(g.random(n), 6)); return m


def litter(seed):
    """One fallen leaf, curled."""
    g = np.random.default_rng(seed); x, y = np.meshgrid(np.linspace(0, 1, 6), np.linspace(-1, 1, 5)); w = .36 * np.sin(np.pi * np.clip(x, .02, .99) ** .8) * (1 + .15 * np.sin(x * 19)); v = np.stack([x - .5, y * w, .18 * (y * w * 3) ** 2 * g.uniform(.3, 1.2) + .25 * (x - .5) ** 2 * g.uniform(-.2, 1) + .02], -1).reshape(-1, 3); m = Mesh(); q = np.arange(30).reshape(5, 6); m.add(v, np.stack([q[:-1, :-1], q[:-1, 1:], q[1:, 1:], q[1:, :-1]], -1).reshape(-1, 4), np.stack([x, (y + 1) / 2], -1).reshape(-1, 2), c=np.full(30, .5)); return m


if __name__ == '__main__':
    O = {}
    for k, (w, l) in dict(b0=broadleaf(1), b1=broadleaf(2, .16, .38, 26), b2=broadleaf(3, .28, .28, 22, droop=.1), b3=broadleaf(4, .12, .24, 26, up=1.), b4=broadleaf(5, .20, .42, 24, droop=.35, leaf=.011), c0=conifer(7), c1=conifer(8, .22, 30), c2=conifer(9, .10, 30, True), s0=shrub(10), s1=shrub(11, 2200, leaf=.09), s2=shrub(12, 3400, True, .06)).items(): O.update(w.out(k + '_w')); O.update(l.out(k + '_l')); print(k, l.n // 4, 'leaves', end=' | ')
    for i in range(3): O.update(turf(20 + i).out(f't{i}')); O.update(litter(30 + i).out(f'f{i}'))
    np.savez(f'{GEO}/plants.npz', **O)
