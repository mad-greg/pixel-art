"""Blender's own AgX (medium high contrast), read out as a lattice through a one-pixel-per-node render, so that the grade happens outside Blender."""
import bpy, numpy as np, sys, os
from common import BUILD
N, LO, HI = 33, -11., 6.; g = 2. ** np.linspace(LO, HI, N); R, G, B = np.meshgrid(g, g, g, indexing='ij'); a = np.stack([R, G, B, np.ones_like(R)], -1).reshape(-1, 4).astype(np.float32); w = N * N; im = bpy.data.images.new('l', w, N, float_buffer=True); im.colorspace_settings.name = 'Linear Rec.709'; im.pixels.foreach_set(a.ravel()); im.update()
sc = bpy.context.scene; v = sc.view_settings; v.view_transform = 'AgX'; v.look = 'AgX - Medium High Contrast'; v.exposure = 0.; f = sc.render.image_settings; f.file_format = 'PNG'; f.color_depth = '16'; f.color_mode = 'RGB'; p = f'{BUILD}/lut.png'; im.save_render(p, scene=sc)
import cv2; q = cv2.imread(p, -1)[::-1, :, ::-1].astype(np.float32) / 65535; L = q.reshape(-1, 3).reshape(N, N, N, 3); np.savez(f'{BUILD}/agx.npz', lut=L, lo=LO, hi=HI); print(L[::8, ::8, ::8][range(5), range(5), range(5)].round(3))
