"""python px_gbuf.py OUTDIR [FIRST LAST STEP]
The same ride, drawn as facts rather than light: for every sample the distance, the normal, whether the sun reaches it, what it is made of and where on
that thing it lies. px_shade.py paints the picture from these. Blender does no shading here beyond one hard sun on white."""
import sys, time
import OpenEXR
import bl
from scene import *

W_, H_ = 1280, 720
_load = bl.load
def load(file, key, mat, smooth=False):
    d = npz(file); a = {k.split('_a_')[1]: d[k] for k in d.files if k.startswith(key + '_a_')}; v, f, uv = d[key + '_v'], d[key + '_f'], d[key + '_uv'] if key + '_uv' in d.files else None; X = npz('px')
    if file == 'town' and key in ('wall', 'roof'): a['col'] = X[key + '_col']
    if file == 'plants' and key + '_v' in X.files: v, f = X[key + '_v'], X[key + '_f']; uv = np.zeros((len(v), 2), np.float32); a = {'c': X[key + '_a_c']} if key + '_a_c' in X.files else {}
    return mesh(key, v, f, uv, a, mat, smooth)


THIRD = dict(asphalt='part', stone='part', ground='g', wall='seed', roof='kind', trim='lv', shut='lv', glass='r', plank='a', foam='a', glove='skin', toon='sk', felt='sk', inside='sk', choco='flow', broad='c', needle='c', hedge='c', alps='alt'); FOURTH = dict(roof='pat', wall='far')
def facts():
    """Every material becomes white under the sun and writes what it is into three extra layers. Returns name -> (number, plain colour)."""
    T_ = {}; vl = bpy.context.scene.view_layers[0]
    for k in 'ABC': a = vl.aovs.add(); a.name = k; a.type = 'COLOR'
    for i, m in enumerate(sorted(bpy.data.materials, key=lambda m: m.name)):
        if not m.node_tree: continue
        n = m.name.split('~')[0]; p = next((q for q in m.node_tree.nodes if q.bl_idname == 'ShaderNodeBsdfPrincipled'), None); c = list(p.inputs['Base Color'].default_value)[:3] if p and not p.inputs['Base Color'].links else [.5, .5, .5]; tint = 0
        if n.startswith('c_') or n == 'soulred': q = next((q for q in m.node_tree.nodes if q.bl_idname == 'ShaderNodeMix'), None); c = list(q.inputs[7].default_value)[:3] if q else c; tint = 1
        scr = next((q.image for q in m.node_tree.nodes if q.bl_idname == 'ShaderNodeTexImage'), None) if n == 'screen' else None
        t = NT(m.node_tree); u, v, _ = t.sep(t.uv()); t.n('ShaderNodeOutputAOV', {0: t.comb(u, v, t.attr(THIRD[n]) if n in THIRD else 0.)}, aov_name='A'); o = t.sep(t.n('ShaderNodeTexCoord').outputs['Object']); t.n('ShaderNodeOutputAOV', {0: t.comb(float(i), t.rand(), t.attr(FOURTH[n]) if n in FOURTH else o[0] if n in ('glove', 'sleeve') else 0.)}, aov_name='B')
        if scr: im = t.n('ShaderNodeTexImage', {0: t.uv()}, image=scr, interpolation='Closest'); t.n('ShaderNodeOutputAOV', {0: im.outputs[0]}, aov_name='C')
        else: t.n('ShaderNodeOutputAOV', {0: t.attr('col', True)}, aov_name='C')
        t.end(t.n('ShaderNodeBsdfDiffuse', {0: (1, 1, 1, 1)})); T_[m.name] = (i, [float(x) for x in c], tint)
    return T_


def run(make, out, seq, table):
    """Draw the frames seq of the film that make() builds."""
    import scene
    scene.load = load; scene.haze = lambda *a: None; plants0 = scene.scatter
    scene.scatter = lambda name, *a: plants0(name, *a) if name in ('trees', 'shrubs') else None          # no turf, no fallen leaves: grass is painted
    os.makedirs(out, exist_ok=True); F = make(); sc = F.sc; tab = facts(); json.dump(tab, open(f'{BUILD}/{table}', 'w')); F.bike.node = [n for n in bpy.data.materials['screen'].node_tree.nodes if n.bl_idname == 'ShaderNodeTexImage'][0]
    c = sc.cycles; c.use_denoising = False; c.max_bounces = 0; c.diffuse_bounces = c.glossy_bounces = c.transmission_bounces = 0; c.pixel_filter_type = 'BOX'; c.filter_width = .01; c.sample_clamp_direct = 0; sc.render.use_motion_blur = False; r = sc.render; sun = bpy.data.lights['sun']; sun.angle = 0; sun.energy = math.pi; sun.color = (1, 1, 1); SU = np.array(PX_SUN); bpy.data.objects['sun'].rotation_quaternion = Vector(SU).to_track_quat('Z', 'Y')
    w = NT(sc.world.node_tree); w.n('ShaderNodeOutputWorld', {0: w.n('ShaderNodeBackground', {0: (0, 0, 0, 1)})}); vl = sc.view_layers[0]; vl.use_pass_mist = False; vl.use_pass_z = True; vl.use_pass_normal = True; f = r.image_settings; f.media_type = 'MULTI_LAYER_IMAGE'; f.file_format = 'OPEN_EXR_MULTILAYER'; f.color_depth = '32'; f.exr_codec = 'NONE'; r.use_file_extension = False; tmp = f'/dev/shm/px{os.getpid()}.exr'; r.filepath = tmp
    for i in seq:
        p = f'{out}/g{i:04d}.npz'
        if os.path.exists(p) or TR['lid'][i] > .995: continue
        t = time.time(); F.set(i); bpy.ops.render.render(write_still=True); t1 = time.time(); L = {}
        for part in OpenEXR.File(tmp).parts:
            for k, ch in part.channels.items(): L[(part.name() or '') + '|' + k] = np.asarray(ch.pixels)
        get = lambda s: next(v for k, v in L.items() if s in k or k.split('|')[0].endswith(s)); z = get('Depth'); z = z if z.ndim == 2 else z[..., 0]; n = next((v for k, v in L.items() if 'Normal' in k and v.ndim == 3), None); n = np.stack([next(v for k, v in L.items() if 'Normal' in k and k.endswith(c)) for c in 'XYZ'], -1) if n is None else n; A, B, C_, sh = (get(k)[..., :3] for k in ('.A|', '.B|', '.C|', 'Combined'))
        np.savez(p + '.part.npz', z=z.astype(np.float32), n=(n * 127).round().astype(np.int8), sun=(np.clip(sh[..., 0], 0, 1) * 255).astype(np.uint8), uv=np.round(np.nan_to_num(A[..., :2]) * 100).astype(np.int64).astype(np.uint16), a=A[..., 2].astype(np.float16), m=B[..., 0].round().astype(np.uint8), r=(B[..., 1] * 255).astype(np.uint8), b=B[..., 2].astype(np.float16), c=(np.clip(C_, 0, 1) * 255).round().astype(np.uint8)); os.replace(p + '.part.npz', p); print(f'@@ {i} {t1 - t:.1f}+{time.time() - t1:.1f}s', flush=True)


def order(lo, hi, st): return [i for q in ((0,), (2,), (1, 3)) for i in range(lo, hi + 1) if (i - lo) % 4 in q] if st == 0 else range(lo, hi + 1, st)


if __name__ == '__main__': run(lambda: Film(1, W_, H_), sys.argv[1], order(*map(int, sys.argv[2:5])) if len(sys.argv) > 4 else order(0, NF - 1, 0), 'px_mats.json')
