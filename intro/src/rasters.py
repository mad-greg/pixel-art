"""Ground truth on one grid: terrain, surface, building footprints, roads; the route; trees and shrubs read out of the LiDAR canopy."""
import glob, json, pickle
import cv2, networkx as nx, numpy as np, rasterio
from rasterio.merge import merge
from scipy.ndimage import distance_transform_edt, gaussian_filter, gaussian_filter1d, maximum_filter, median_filter
from scipy.spatial import cKDTree
from common import *

B = (X0 + ORG[0], Y0 + ORG[1], X1 + ORG[0], Y1 + ORG[1])


def grid(pattern, res, fill=None):
    src = [rasterio.open(f) for f in sorted(glob.glob(f'{DATA}/{pattern}'))]
    a, _ = merge(src, bounds=B, res=res, resampling=rasterio.enums.Resampling.average if res > src[0].res[0] else rasterio.enums.Resampling.nearest)
    return a


def px(P, res=RES):
    P = np.asarray(P); return np.stack([(P[..., 0] - X0) / res, (Y1 - P[..., 1]) / res], -1)


# ---------------------------------------------------------------- rasters
dtm = grid('swissalti3d_2026*_0.5_*.tif', RES)[0].astype(np.float32) - 400
dsm = grid('swisssurface3d-raster_2024*.tif', RES)[0].astype(np.float32) - 400
lake = (dtm < LAKE + .12); lake = cv2.morphologyEx(lake.astype(np.uint8), cv2.MORPH_OPEN, np.ones((9, 9))) > 0
dtm[dtm < -100] = LAKE - 3; dsm = np.where(dsm < -100, dtm, dsm)
H, W = dtm.shape
bld = pickle.load(open(f'{DATA}/bld.pkl', 'rb'))
foot = np.zeros((H, W), np.uint8)
for b in bld.values():
    for f in b.get('Roof', []) :
        cv2.fillPoly(foot, [np.round(px(f[0][:, :2]) * 16).astype(np.int32)], 1, shift=4)
print('grid', dtm.shape, 'lake', lake.mean().round(3), 'built', foot.mean().round(3))

# ---------------------------------------------------------------- roads
WID = {8: 9.5, 20: 8., 9: 6.8, 10: 6.2, 11: 3.6, 15: 2.2, 16: 1.4, 4: 5., 2: 5., 3: 5., 12: 4., 17: 1.5}
A = json.load(open(f'{DATA}/roads.json'))
segs = [(np.array(x['geometry']['coordinates'][0])[:, :2] - ORG[:2], x['properties']['objektart'], x['properties'].get('strassenname')) for x in A]
G = nx.Graph(); key = lambda p: (round(p[0], 1), round(p[1], 1))
for q, k, n in segs:
    if k in (4, 8, 9, 10, 11, 12, 20): G.add_edge(key(q[0]), key(q[-1]), w=np.linalg.norm(np.diff(q, axis=0), axis=1).sum(), q=q)


def way(pts):
    o = []; near = lambda a: min(G, key=lambda k: np.hypot(k[0] - a[0], k[1] - a[1]))
    for a, b in zip(pts[:-1], pts[1:]):
        n = nx.shortest_path(G, near(a), near(b), 'w')
        for u, v in zip(n[:-1], n[1:]):
            q = G[u][v]['q']; q = q if key(q[0]) == u else q[::-1]; o += list(q if not o else q[1:])
    return np.array(o)


lv = lambda e, n: (e - ORG[0], n - ORG[1])
P = way([lv(2683100, 1241240), lv(2683354.3, 1241304.2), lv(2683729.8, 1241644.3), lv(2683862.8, 1241777.3), lv(2684040.8, 1241872.5)])
P = np.concatenate([P, [lv(2684052, 1241874.8), lv(2684070, 1241878.3), lv(2684088, 1241882.4), lv(2684104, 1241888), lv(2684121, 1241896.5), lv(2684138, 1241905)]])
C, S = resample(P, .5)
C = np.stack([gaussian_filter1d(C[:, k], 7, mode='nearest') for k in (0, 1)], 1)     # the survey polyline has kinks at junctions
C, S = resample(C, .5)
i0 = int(np.argmin(np.hypot(*(C - np.array(lv(2683354.3, 1241304.2))).T)))          # s = 0 by the church
S = S - S[i0]
T, D = Raster(dtm), Raster(dsm)
nrm = unit(np.gradient(C, axis=0)); nrm = np.stack([nrm[:, 1], -nrm[:, 0]], 1)        # to the right
prof = np.median([D(*(C + nrm * o).T) for o in (-1.5, -.7, 0, .7, 1.5)], 0); ground = np.median([T(*(C + nrm * o).T) for o in (-1.5, 0, 1.5)], 0)
br = (prof - ground > 1.2) & (S > 1088) & (S < 1290)
s0, s1 = S[br].min() - 4, S[br].max() + 4; print('bridge', s0, s1, 'max clearance', (prof - ground)[br].max())
z = np.where((S > s0) & (S < s1), prof, ground); z = median_filter(z, 21)
Z = gaussian_filter1d(z, 12, mode='nearest')
half = np.interp(S, [-250, 0, 420, 470, 1060, 1320, 1390, 1410, 1480], [3.0, 3.1, 3.1, 3.4, 3.5, 3.6, 4.2, 3.6, 3.4])
print('route', S[0], S[-1], 'z', Z[0], Z[i0], Z[-1])
route = dict(C=C, S=S, Z=Z, N=nrm, half=half, bridge=np.array([s0, s1]))

# other carriageways near the route, as ribbons of their own
tree = cKDTree(C); side = []
for q, k, n in segs:
    if k in (15, 16, 17, 12, 4, 2, 3) and k != 15: continue
    if n == 'Dorfstrasse' and tree.query(q)[0].max() < 3: continue
    p, d = resample(q, 1.); dist = tree.query(p)[0]
    if dist.min() > 130 or (dist < 2.).mean() > .8: continue
    zz = gaussian_filter1d(T(p[:, 0], p[:, 1]), 4, mode='nearest')
    side.append((p, zz, WID[k] / 2, k))
print('side roads', len(side))

# burn the road beds into the terrain
yy, xx = np.mgrid[0:H, 0:W]; cx = X0 + (xx + .5) * RES; cy = Y1 - (yy + .5) * RES
def burn(p, zz, hw, blend, mask=None):
    m = np.zeros((H, W), np.uint8); cv2.polylines(m, [np.round(px(p) * 16).astype(np.int32)], 0, 1, max(1, int((hw.max() + blend) * 2 / RES) + 2), shift=4); r, c = np.nonzero(m)
    d, i = cKDTree(p).query(np.stack([cx[r, c], cy[r, c]], 1)); w = 1 - ss(hw[i], hw[i] + blend, d)
    if mask is not None: w = w * mask[i]
    dtm[r, c] = dtm[r, c] * (1 - w) + (zz[i] - .07) * w; return r, c, d, i
road = np.zeros((H, W), np.float32)
for p, zz, hw, k in side:
    r, c, d, i = burn(p, zz, np.full(len(p), hw + .5), 1.5); road[r, c] = np.maximum(road[r, c], (d < hw + .4))
on = ((S < s0 - 1) | (S > s1 + 1)).astype(float)
r, c, d, i = burn(C, Z, half + 2.2, 2.0, on); road[r, c] = np.maximum(road[r, c], (d < half[i] + 2.2) * on[i])
clear = distance_transform_edt(road < .5) * RES

# ---------------------------------------------------------------- colour of the ground
rgb = grid('swissimage-dop10_2025*_0.1_*.tif', .2)[:3].transpose(1, 2, 0)
lo = cv2.resize(rgb, (W, H), interpolation=cv2.INTER_AREA).astype(np.float32); exg = 2 * lo[..., 1] - lo[..., 0] - lo[..., 2]
lum = lo.mean(-1) + 6; sat = (lo.max(-1) - lo.min(-1)) / lum; paved = (sat < .13) & (lum > 72) & (exg / lum < .05); valid = ((road < .5) & (foot == 0)).astype(np.float32)
grass = gaussian_filter((~paved).astype(np.float32) * valid, 1.8) / (gaussian_filter(valid, 1.8) + 1e-3)      # everything that is not plainly paved is green; roofs and roads have no vote
grass = ss(.35, .6, grass).astype(np.float32); grass[lake] = 0
# the picture was taken in March with long noon shadows: flatten its light, keep its pattern
f = rgb.astype(np.float32) + 4; L = f.mean(-1); m = cv2.GaussianBlur(L, (0, 0), 22); g2 = cv2.resize(grass, (f.shape[1], f.shape[0]), interpolation=cv2.INTER_LINEAR)
flat = f * (np.clip(112 / m, .55, 3.2) ** .85)[..., None]; det = flat.mean(-1, keepdims=True) / 112
tone = g2[..., None] * np.array([92, 112, 48], np.float32) + (1 - g2[..., None]) * np.array([128, 122, 112], np.float32)
out = (.45 * flat + .55 * tone * np.clip(det, .5, 1.6)).clip(0, 255).astype(np.uint8)
os.makedirs(GEO, exist_ok=True); cv2.imwrite(f'{GEO}/ground.png', out[..., ::-1]); print('ground texture', out.shape)

# ---------------------------------------------------------------- vegetation out of the canopy height
wall = cv2.dilate(foot, np.ones((5, 5), np.uint8)) > 0
nd = dsm - np.minimum(dtm, dsm); nd[wall | lake] = 0; near = distance_transform_edt(np.ones_like(foot)) if 0 else None
onb = np.zeros((H, W), np.uint8); q = px(C[(S > s0 - 3) & (S < s1 + 3)]); cv2.polylines(onb, [np.round(q * 16).astype(np.int32)], 0, 1, int(12 / RES), shift=4); nd[onb > 0] = 0
sm = gaussian_filter(nd, 1.6); T0 = []
pk = (sm == maximum_filter(sm, 7)) & (sm > 2.8); r, c = np.nonzero(pk); o = np.argsort(-sm[r, c]); taken = []
kept = np.zeros((0, 3)); cell = {}
for a in o:
    x, y, h = cx[r[a], c[a]], cy[r[a], c[a]], float(maximum_filter(nd[max(0, r[a] - 2):r[a] + 3, max(0, c[a] - 2):c[a] + 3], 5).max()); R = .17 * h + .9; ok = True; g = (int(x // 6), int(y // 6))
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for (u, v, w) in cell.get((g[0] + i, g[1] + j), ()):
                if np.hypot(u - x, v - y) < max(R, w) * .95: ok = False
    if ok and h < 38 and clear[r[a], c[a]] > .3: cell.setdefault(g, []).append((x, y, R)); green = exg[max(0, r[a] - 3):r[a] + 4, max(0, c[a] - 3):c[a] + 4].mean() / lum[max(0, r[a] - 3):r[a] + 4, max(0, c[a] - 3):c[a] + 4].mean(); T0.append((x, y, float(T.__class__(dtm)(x, y)), h, R, green))
trees = np.array(T0); print('trees', len(trees), 'evergreen', (trees[:, 5] > .10).mean().round(2), 'h', np.percentile(trees[:, 3], (5, 50, 95)).round(1))
rng = np.random.default_rng(4); n = 260000; x, y = rng.uniform(X0, X1, n * 4), rng.uniform(Y0, Y1, n * 4); h = Raster(nd)(x, y); ok = (h > .55) & (h < 3.2) & (Raster(clear.astype(np.float32))(x, y) > .55); q = np.stack([x, y], 1)[ok]; h = h[ok]
dr = tree.query(q)[0]; keep = dr < 160; q, h, dr = q[keep], h[keep], dr[keep]; cells = {}; idx = []
for i in range(len(q)):                                  # one plant per 0.8 m cell
    k = (int(q[i, 0] // .8), int(q[i, 1] // .8))
    if k not in cells: cells[k] = 1; idx.append(i)
q, h = q[idx], h[idx]; e = Raster((exg / lum).astype(np.float32))(q[:, 0], q[:, 1]); shrubs = np.c_[q, Raster(dtm)(q[:, 0], q[:, 1]), h, e]; print('shrubs', len(shrubs))
np.savez_compressed(f'{GEO}/rasters.npz', dtm=dtm, dsm=dsm, foot=foot, lake=lake, road=road, clear=clear.astype(np.float32), grass=grass, **{'r_' + k: v for k, v in route.items()}, trees=trees, shrubs=shrubs)
pickle.dump(side, open(f'{GEO}/side.pkl', 'wb'))
