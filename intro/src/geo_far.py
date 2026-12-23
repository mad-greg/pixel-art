"""What lies beyond the village: the whole basin of the lake from swissALTI3D at 10 m, and the Alps from DHM25, bent down by the curvature of the Earth."""
import glob, os
import cv2, numpy as np, rasterio
from rasterio.merge import merge
from rasterio.enums import Resampling
from common import *

O = {}
def sheet(name, x, y, z, hole=None, **a):
    h, w = z.shape; X, Y = np.meshgrid(x, y); i, j = np.mgrid[0:h - 1, 0:w - 1]; q = i * w + j; f = np.stack([q, q + w, q + w + 1, q + 1], -1); k = np.ones((h - 1, w - 1), bool) if hole is None else ~hole(X, Y)[:-1, :-1]; f = f[k]; v = np.stack([X, Y, z], -1).reshape(-1, 3); u = np.unique(f); r = np.zeros(len(v), int); r[u] = np.arange(len(u)); m = Mesh(); uv = np.stack([(X - x[0]) / (x[-1] - x[0]), (Y - y[-1]) / (y[0] - y[-1])], -1).reshape(-1, 2)
    m.add(v[u], r[f], uv[u], **{k: q.reshape(-1)[u] for k, q in a.items()}); O.update(m.out(name)); print(name, len(f))


# lake basin
b = (2682000, 1238000, 2688000, 1244000); R = 10
src = [rasterio.open(f) for f in glob.glob(f'{DATA}/swissalti3d_*_2_2056_5728.tif')]; z = merge(src, bounds=b, res=R, resampling=Resampling.average, nodata=-9999)[0][0]; z = np.where(z < 300, 402, z) - 400
im = [rasterio.open(f) for f in glob.glob(f'{DATA}/swissimage-dop10_*_2_2056.tif')]; c = merge(im, bounds=b, res=4, resampling=Resampling.average)[0][:3].transpose(1, 2, 0).astype(np.float32); l = c.mean(-1, keepdims=True); sat = (c - l); c = np.clip((l - 70) * .8 + 78 + sat * 1.5 + np.array([5, 4, -6]), 4, 255); cv2.imwrite(f'{GEO}/basin.png', c[..., ::-1].astype(np.uint8))
x = np.arange(b[0], b[2], R) + R / 2 - ORG[0]; y = b[3] - np.arange(0, b[3] - b[1], R) - R / 2 - ORG[1]; z = np.where(z < LAKE + .3, LAKE - 4, z); z = z - (x[None] ** 2 + y[:, None] ** 2) / (2 * 7.4e6)
sheet('basin', x, y, z, lambda X, Y: (X > X0 + 15) & (X < X1 - 15) & (Y > Y0 + 15) & (Y < Y1 - 15))
# mountains
p = glob.glob(f'{DATA}/dhm/*/dhm25_grid_raster.asc')[0]; k = 6
with rasterio.open(p) as f:
    t = f.transform; c0, c1 = 640000, 780000; r0, r1 = 165000, 262000; win = rasterio.windows.from_bounds(c0, r0, c1, r1, t); a = f.read(1, window=win, out_shape=(int((r1 - r0) / 25 / k), int((c1 - c0) / 25 / k)), resampling=Resampling.average)
h, w = a.shape; x = c0 + (np.arange(w) + .5) * (c1 - c0) / w + 2e6 - ORG[0]; y = r1 - (np.arange(h) + .5) * (r1 - r0) / h + 1e6 - ORG[1]; a = np.where(a < 100, 400, a); z = a - 400 - (x[None] ** 2 + y[:, None] ** 2) / (2 * 7.4e6)
sheet('alps', x, y, z - 6, lambda X, Y: (X > x_lo) & (X < x_hi) & (Y > y_lo) & (Y < y_hi) if False else (X > -1500) & (X < 4100) & (Y > -3400) & (Y < 2300), alt=a.astype(np.float32))
np.savez(f'{GEO}/far.npz', **O)
