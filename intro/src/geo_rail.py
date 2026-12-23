"""The left-bank line under the viaduct: ballast, sleepers, rails, masts, and the path the S8 takes."""
import json
import numpy as np
from scipy.ndimage import gaussian_filter1d
from common import *
T = Raster(np.load(f'{GEO}/rasters.npz')['dtm']); bal, rl, sl, L = Mesh(), Mesh(), Mesh(), []
A = [np.array(c)[:, :2] - ORG[:2] for x in json.load(open(f'{DATA}/ch.swisstopo.swisstlm3d-eisenbahnnetz.json')) for c in x['geometry']['coordinates']]; masts = []
for p in A:
    p, s = resample(p, 1.); k = (p[:, 0] > X0 + 5) & (p[:, 0] < X1 - 5) & (p[:, 1] > Y0 + 5) & (p[:, 1] < Y1 - 5)
    if k.sum() < 12 or p[k][0, 0] < -500: continue                # skip the base tunnel
    p, s = p[k], s[k]; p = np.stack([gaussian_filter1d(p[:, i], 3, mode='nearest') for i in (0, 1)], 1); z = gaussian_filter1d(T(p[:, 0], p[:, 1]), 14, mode='nearest') + .25; g = unit(np.gradient(p, axis=0)); n = np.stack([g[:, 1], -g[:, 0]], 1); L.append(np.c_[p, z + .17])
    V = np.stack([np.c_[p + n * o, z + h] for o, h in ((-2.5, -.6), (-1.7, 0), (1.7, 0), (2.5, -.6))], 1); i = np.arange(len(p) - 1)[:, None] * 4; f = np.concatenate([i + [a, a + 1, a + 5, a + 4] for a in range(3)]); bal.add(V.reshape(-1, 3), f, V.reshape(-1, 3)[:, :2])
    for o in (-.75, .75):
        q = p + n * o; W = np.stack([np.c_[q + n * a, z + h] for a, h in ((-.035, 0), (-.035, .17), (.035, .17), (.035, 0))], 1); rl.add(W.reshape(-1, 3), f)
    for j in range(0, len(p), 1): sl.add(box([*p[j], z[j]], np.r_[n[j], 0], np.r_[g[j], 0], [0, 0, 1], (-1.3, -.13, -.05), (1.3, .13, .03)), BOX_F)
    print(len(p), np.r_[p[0], p[-1]].round(0), z[[0, -1]].round(1))
P = max(L, key=len); np.savez(f'{GEO}/rail.npz', n=len(L), **{f'l{i}': q for i, q in enumerate(L)}, **bal.out('ballast'), **rl.out('rails'), **sl.out('sleeper'))
