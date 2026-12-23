"""What the pixel world needs on top of the houses and roads: each building's painted colours, read off the diorama, and its round, clumpy trees."""
import pickle
import cv2
from scipy.ndimage import distance_transform_edt
from skimage.morphology import disk
import px_iso as I
from common import *

g = np.random.default_rng(4); OUT = {}; T = dict(np.load(f'{GEO}/town.npz')); bld = list(pickle.load(open(f'{DATA}/bld.pkl', 'rb')).values()); lab = np.zeros((int((Y1 - Y0) / RES), int((X1 - X0) / RES)), np.int32)
for i, b in enumerate(bld):
    for f in b.get('Floor', []) or b.get('Roof', []): q = np.stack([(f[0][:, 0] - X0) / RES, (Y1 - f[0][:, 1]) / RES], 1); cv2.fillPoly(lab, [np.int32(np.round(q))], i + 1)
lab = lab[tuple(distance_transform_edt(lab == 0, return_distances=False, return_indices=True))]; bid = lambda p: lab[np.clip(((Y1 - p[:, 1]) / RES).astype(int), 0, lab.shape[0] - 1), np.clip(((p[:, 0] - X0) / RES).astype(int), 0, lab.shape[1] - 1)]


def painted(kind, keep, default):
    v, f = T[kind + '_v'], T[kind + '_f']; a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]; n = np.cross(b - a, c - a); ar = np.linalg.norm(n, axis=1) + 1e-9; n /= ar[:, None]; k = np.nonzero(keep(n, f) & (ar > .05))[0]; m = np.clip((ar[k] * 1.5).astype(int), 1, 40); k = np.repeat(k, m); u = g.random((len(k), 2)); u = np.where(u.sum(1, keepdims=True) > 1, 1 - u, u); p = a[k] + (b[k] - a[k]) * u[:, :1] + (c[k] - a[k]) * u[:, 1:]
    col, ok = I.sample(p); r, gr, bl = col.T.astype(int); ok &= ~((gr > r + 6) & (gr > bl + 6)) & (col.max(1) > 62); id_ = bid(p); out = np.tile(np.array(default, float), (len(bld) + 1, 1)); seen = 0
    for i in np.unique(id_[ok]):
        q = col[ok & (id_ == i)]
        if len(q) >= 12: l = q @ [.3, .59, .11]; q = q[(l >= np.percentile(l, 45)) & (l <= np.percentile(l, 90))]; out[i] = np.median(q, 0); seen += 1
    print(kind, 'colours read for', seen, 'of', len(np.unique(id_)), 'buildings'); return (out[bid(v)] / 255).astype(np.float32)


see = np.array([math_ for math_ in (-I.ED[0], -I.ED[1])]); OUT['wall_col'] = painted('wall', lambda n, f: n[:, :2] @ see > .30, (240, 226, 194)); OUT['roof_col'] = painted('roof', lambda n, f: (abs(n[:, 2]) > .3) & (T['roof_a_kind'][f[:, 0]] < 1.5), (204, 104, 60))


# ---------------------------------------------------------------- trees: a trunk and a cloud of leafy lumps, one unit high
def ico(n):
    t = (1 + 5 ** .5) / 2; v = unit(np.array([[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]])); f = np.array([[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]])
    for _ in range(n): e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1); u, k = np.unique(e, axis=0, return_inverse=True); k = k.ravel(); m = len(v) + k; a, b, c = np.split(m, 3); v = np.concatenate([v, unit(v[u].mean(1))]); f = np.concatenate([np.stack([f[:, 0], a, c], 1), np.stack([f[:, 1], b, a], 1), np.stack([f[:, 2], c, b], 1), np.stack([a, b, c], 1)])
    return v, f


V0, F0 = ico(3)
def lump(c, r, rag=.13):
    w = V0 * 4.1 + g.uniform(0, 50, 3); n = sum(np.sin(w @ unit(g.normal(size=3)) * k + g.uniform(0, 6)) / k ** .5 for k in (1, 1.7, 2.9, 4.3)); return c + V0 * (r * (1 + rag * n[:, None] / 2 + rag * .5 * g.normal(size=(len(V0), 1))))
def trunk(h, r, bend=.02):
    a = np.linspace(0, 2 * np.pi, 8)[:-1]; z = np.linspace(0, h, 5); c = np.c_[np.sin(z * 3) * bend, np.cos(z * 4) * bend, z]; R = r * (1.35 - .6 * z / h); v = (c[:, None] + np.stack([np.cos(a), np.sin(a), 0 * a], -1)[None] * R[:, None, None]).reshape(-1, 3); i = np.arange(4)[:, None] * 7 + np.arange(7); j = np.arange(4)[:, None] * 7 + (np.arange(7) + 1) % 7; return v, np.stack([i, j, j + 7, i + 7], -1).reshape(-1, 4)
def save(k, tr, lumps):
    OUT[k + '_w_v'], OUT[k + '_w_f'] = tr; n = len(V0); OUT[k + '_l_v'] = np.concatenate(lumps).astype(np.float32); f = np.concatenate([F0 + i * n for i in range(len(lumps))]); OUT[k + '_l_f'] = np.c_[f, f[:, 0]].astype(np.int32); OUT[k + '_l_a_c'] = np.repeat(g.random(len(lumps)), n).astype(np.float32)


for i in range(5):                                         # broad crowns
    L = [lump(np.array([0, 0, .66]), .19)]; m = 11 + i % 3; q = np.arange(m)
    for j in q: a, z = j * 2.39996, 1 - 2 * (j + .5) / m; s = np.sqrt(1 - z * z); L.append(lump(np.array([np.cos(a) * s * .245, np.sin(a) * s * .245, .665 + z * .20]) + g.normal(0, .012, 3), g.uniform(.115, .155)))
    save(f'b{i}', trunk(.56, .021), L)
def climb(z, top, r):
    """Heights at which each lump still overlaps the one below, up to the tip."""
    o = []
    while z < top: o.append(z); z += max(.012, min(.10, r(z) * .95))
    return np.array(o + [top])


for i in range(3):                                         # spruce, spruce, cypress
    L = []
    if i < 2:
        for j, z in enumerate(climb(.17, .985, lambda z: (.20 * (1 - z) ** .85 + .016) * .62 + .012)): r = .20 * (1 - z) ** .85 + .016; m = max(1, int(7 * (1 - z) + 1)); L += [lump(np.array([np.cos(a) * r * .55, np.sin(a) * r * .55, z]), r * .62 + .012, .16) * [1, 1, 1] for a in np.arange(m) * 2 * np.pi / m + j * .7]
    else: L = [lump(np.array([0, 0, z]), .085 * np.sin(np.pi * min(z * 1.02, .97)) ** .6 + .012, .10) for z in climb(.10, .97, lambda z: .085 * np.sin(np.pi * min(z * 1.02, .97)) ** .6 + .012)]
    save(f'c{i}', trunk(.3, .018), L)
for i in range(3): save(f's{i}', trunk(.2, .03), [lump(np.array([*g.normal(0, .26 if i < 2 else .30, 2), g.uniform(.34, .60)]), g.uniform(.30, .42), .12) for _ in range(6)])
np.savez(f'{GEO}/px.npz', **OUT); print({k: v.shape for k, v in OUT.items() if k.endswith('l_v')})
