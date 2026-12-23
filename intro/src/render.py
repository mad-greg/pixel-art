"""python render.py OUTDIR SPP [WIDTH HEIGHT] [FIRST LAST STEP]
Linear half-float EXR: beauty and mist (distance / 1000 m). Finished frames are skipped and a frame being drawn is claimed by a lock file, so
several copies can work side by side and the job can be stopped and started again. Every 4th frame comes first, then the ones between."""
import glob, sys, time
from scene import *

if __name__ == '__main__':
    a = sys.argv[1:]; out, spp = a[0], int(a[1]); w, h = (int(a[2]), int(a[3])) if len(a) > 3 else (1280, 720); lo, hi, st = map(int, a[4:7]) if len(a) > 6 else (0, NF - 1, 0); os.makedirs(out, exist_ok=True)
    F = Film(spp, w, h); sc = F.sc; f = sc.render.image_settings; f.media_type = 'MULTI_LAYER_IMAGE'; f.file_format = 'OPEN_EXR_MULTILAYER'; f.color_depth = '16'; f.exr_codec = 'DWAA'; sc.render.use_file_extension = False
    seq = [i for q in ((0,), (2,), (1, 3)) for i in range(lo, hi + 1) if (i - lo) % 4 in q] if st == 0 else range(lo, hi + 1, st); t0, n = time.time(), 0
    for i in seq:
        p, lock = f'{out}/f{i:04d}.exr', f'{out}/f{i:04d}.lock'
        if os.path.exists(p) or TR['lid'][i] > .995: continue
        try: os.close(os.open(lock, os.O_CREAT | os.O_EXCL))
        except FileExistsError: continue
        t = time.time(); F.set(i); sc.render.filepath = p + '.part'; bpy.ops.render.render(write_still=True); os.replace(p + '.part', p); os.remove(lock); n += 1; print(f'@@ {i} {time.time() - t:.1f}s mean {(time.time() - t0) / n:.1f}s done {len(glob.glob(out + "/*.exr"))}', flush=True)
