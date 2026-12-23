"""Thin Blender layer: arrays -> mesh, a node helper, instancing, keyed objects."""
import bpy, math
import numpy as np
from mathutils import Matrix, Vector
from common import *

_z = {}
def npz(n):
    if n not in _z: _z[n] = np.load(f'{GEO}/{n}.npz')
    return _z[n]


def mesh(name, v, f, uv=None, attrs=None, mat=None, smooth=False):
    v = np.asarray(v, np.float32); f = np.asarray(f, np.int32); me = bpy.data.meshes.new(name); tri = f[:, 3] == f[:, 0]; tri |= f[:, 3] == f[:, 2]; n = np.where(tri, 3, 4); loops = f[np.arange(4)[None] < n[:, None]]; st = np.r_[0, np.cumsum(n)[:-1]]
    me.vertices.add(len(v)); me.vertices.foreach_set('co', v.ravel()); me.loops.add(len(loops)); me.loops.foreach_set('vertex_index', loops); me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', st.astype(np.int32))
    if uv is not None: l = me.uv_layers.new(name='UVMap'); l.uv.foreach_set('vector', np.asarray(uv, np.float32)[loops].ravel())
    for k, a in (attrs or {}).items(): a = np.asarray(a, np.float32); at = me.attributes.new(k, 'FLOAT' if a.ndim == 1 else 'FLOAT_VECTOR', 'POINT'); at.data.foreach_set('value' if a.ndim == 1 else 'vector', a.ravel())
    me.polygons.foreach_set('use_smooth', np.full(len(f), smooth, bool)); me.update()
    if mat: me.materials.append(mat)
    return me


def load(file, key, mat, smooth=False):
    d = npz(file); return mesh(key, d[key + '_v'], d[key + '_f'], d[key + '_uv'], {k.split('_a_')[1]: d[k] for k in d.files if k.startswith(key + '_a_')}, mat, smooth)


def obj(me, name=None, loc=None, rot=None, coll=None):
    o = bpy.data.objects.new(name or me.name, me); (coll or bpy.context.scene.collection).objects.link(o)
    if loc is not None: o.location = loc
    if rot is not None: o.rotation_euler = rot
    return o


class NT:
    def __init__(s, nt, clear=True):
        s.nt = nt
        if clear: nt.nodes.clear()
    def n(s, t, i=None, **p):
        d = s.nt.nodes.new(t)
        for k, v in p.items(): setattr(d, k, v)
        for k, v in (i or {}).items(): s.put(d.inputs[k], v)
        return d
    def put(s, sock, v):
        if isinstance(v, bpy.types.Node): v = v.outputs[0]
        if isinstance(v, bpy.types.NodeSocket): s.nt.links.new(v, sock)
        else:
            if hasattr(v, '__len__') and not isinstance(v, str) and hasattr(sock.default_value, '__len__') and len(sock.default_value) == 4 and len(v) == 3: v = (*v, 1)
            sock.default_value = v
    def m(s, op, a, b=0., c=0., clamp=False): return s.n('ShaderNodeMath', {0: a, 1: b, 2: c}, operation=op, use_clamp=clamp).outputs[0]
    def mix(s, f, a, b, t='MIX'): d = s.n('ShaderNodeMix', data_type='RGBA', blend_type=t); s.put(d.inputs[0], f); s.put(d.inputs[6], a); s.put(d.inputs[7], b); return d.outputs[2]
    def ramp(s, v, stops, interp='LINEAR'):
        d = s.n('ShaderNodeValToRGB', {0: v}); e = d.color_ramp; e.interpolation = interp
        while len(e.elements) < len(stops): e.elements.new(.5)
        for q, (p, c) in zip(e.elements, stops): q.position = p; q.color = (*c, 1)
        return d.outputs[0]
    def rng(s, v, a, b, c=0., d=1., smooth=False): return s.n('ShaderNodeMapRange', {0: v, 1: a, 2: b, 3: c, 4: d}, interpolation_type='SMOOTHSTEP' if smooth else 'LINEAR').outputs[0]
    def attr(s, k, vec=False): return s.n('ShaderNodeAttribute', attribute_name=k).outputs['Vector' if vec else 'Fac']
    def img(s, path, uv, cs='sRGB', ext='EXTEND', interp='Linear'): im = bpy.data.images.load(path, check_existing=True); im.colorspace_settings.name = cs; return s.n('ShaderNodeTexImage', {0: uv}, image=im, extension=ext, interpolation=interp).outputs[0]
    def noise(s, v, scale, detail=2., rough=.55, dist=0.): return s.n('ShaderNodeTexNoise', {'Vector': v, 'Scale': scale, 'Detail': detail, 'Roughness': rough, 'Distortion': dist}).outputs[0]
    def pos(s): return s.n('ShaderNodeNewGeometry').outputs['Position']
    def uv(s): return s.n('ShaderNodeUVMap').outputs[0]
    def sep(s, v): return s.n('ShaderNodeSeparateXYZ', {0: v}).outputs
    def comb(s, x=0., y=0., z=0.): return s.n('ShaderNodeCombineXYZ', {0: x, 1: y, 2: z}).outputs[0]
    def scl(s, v, k): return s.n('ShaderNodeVectorMath', {0: v, 1: k}, operation='MULTIPLY').outputs[0]
    def hsv(s, c, h=.5, sa=1., v=1.): return s.n('ShaderNodeHueSaturation', {'Hue': h, 'Saturation': sa, 'Value': v, 'Color': c}).outputs[0]
    def bump(s, h, dist, k=1., normal=None): i = {'Height': h, 'Distance': dist, 'Strength': k}; i.update({'Normal': normal} if normal else {}); return s.n('ShaderNodeBump', i).outputs[0]
    def rand(s): return s.n('ShaderNodeObjectInfo').outputs['Random']
    def pbr(s, col, rough=.8, normal=None, spec=.3, metal=0., **k):
        i = {'Base Color': col, 'Roughness': rough, 'Specular IOR Level': spec, 'Metallic': metal}; i.update({'Normal': normal} if normal else {}); i.update(k); return s.n('ShaderNodeBsdfPrincipled', i)
    def end(s, sh): s.n('ShaderNodeOutputMaterial', {0: sh})


def material(name):
    m = bpy.data.materials.get(name)
    if m: return m, None
    m = bpy.data.materials.new(name); m.use_nodes = True; return m, NT(m.node_tree)


_gn = None
def scatter(name, meshes, pos, eul, scl, idx):
    """Instance meshes[idx] on points; meshes may be (wood, leaves) pairs."""
    global _gn
    if not _gn:
        _gn = bpy.data.node_groups.new('scatter', 'GeometryNodeTree'); I = _gn.interface; I.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); I.new_socket('Set', in_out='INPUT', socket_type='NodeSocketCollection'); I.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry'); t = NT(_gn, False); gi, go = t.n('NodeGroupInput'), t.n('NodeGroupOutput')
        ci = t.n('GeometryNodeCollectionInfo', {'Collection': gi.outputs[1]}); ci.inputs['Separate Children'].default_value = True; ci.inputs['Reset Children'].default_value = True; na = lambda k, ty: t.n('GeometryNodeInputNamedAttribute', {'Name': k}, data_type=ty).outputs[0]
        ip = t.n('GeometryNodeInstanceOnPoints', {'Points': gi.outputs[0], 'Instance': ci.outputs[0], 'Pick Instance': True, 'Instance Index': na('idx', 'INT'), 'Rotation': t.n('FunctionNodeEulerToRotation', {0: na('rot', 'FLOAT_VECTOR')}).outputs[0], 'Scale': na('scl', 'FLOAT_VECTOR')}); t.put(go.inputs[0], ip.outputs[0])
    co = bpy.data.collections.new(name + '_set')
    for i, me in enumerate(meshes): co.objects.link(bpy.data.objects.new(f'{name}_{i:03d}', me))
    pos = np.asarray(pos, np.float32); n = len(pos); scl = np.asarray(scl, np.float32); scl = np.repeat(scl[:, None], 3, 1) if scl.ndim == 1 else scl; me = bpy.data.meshes.new(name + '_pts'); me.vertices.add(n); me.vertices.foreach_set('co', pos.ravel())
    for k, ty, a in (('rot', 'FLOAT_VECTOR', eul), ('scl', 'FLOAT_VECTOR', scl)): me.attributes.new(k, ty, 'POINT').data.foreach_set('vector', np.asarray(a, np.float32).ravel())
    me.attributes.new('idx', 'INT', 'POINT').data.foreach_set('value', np.asarray(idx, np.int32)); me.update(); o = obj(me, name); m = o.modifiers.new('s', 'NODES'); m.node_group = _gn; m[[s for s in _gn.interface.items_tree if s.name == 'Set'][0].identifier] = co; return o


def join(a, b, name):
    """Two meshes into one with two material slots (wood + leaves), so that a tree is a single instance."""
    na, nb = len(a.vertices), len(b.vertices); bm = bpy.data.objects.new('ja', a), bpy.data.objects.new('jb', b)
    for o in bm: bpy.context.scene.collection.objects.link(o)
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in bm]; bpy.context.view_layer.objects.active = bm[0]; bpy.ops.object.join(); me = bm[0].data; bpy.data.objects.remove(bm[0]); me.name = name; return me


def animate(o, path, frames, vals):
    vals = np.asarray(vals, float).reshape(len(frames), -1); o.keyframe_insert(path, frame=0); act = o.animation_data.action; fcs = act.layers[0].strips[0].channelbag(o.animation_data.action_slot).fcurves
    for k in range(vals.shape[1]):
        fc = fcs.find(path, index=k); fc.keyframe_points.clear(); fc.keyframe_points.add(len(frames)); fc.keyframe_points.foreach_set('co', np.stack([frames, vals[:, k]], 1).ravel()); fc.keyframe_points.foreach_set('interpolation', np.full(len(frames), 1, np.int32)); fc.update()


def quats(M):
    q = np.array([list(Matrix(m.tolist()).to_quaternion()) for m in M]); s = np.sign((q[1:] * q[:-1]).sum(1)); s[s == 0] = 1; q[1:] *= np.cumprod(s)[:, None]; return q


def drive(o, frames, loc=None, M=None):
    if loc is not None: animate(o, 'location', frames, loc)
    if M is not None: o.rotation_mode = 'QUATERNION'; animate(o, 'rotation_quaternion', frames, quats(M))
