"""Kilchberg on an October morning, assembled and set in motion from build/track.npz."""
import json, os, pickle
import cv2
from scipy.spatial import cKDTree
from bl import *
import mats as MT

TR = dict(np.load(f'{BUILD}/{os.environ.get("TRACK", "track")}.npz')); NF = len(TR['s']); START = TR['start']; F3 = (np.arange(NF)[:, None] + np.array([-.18, 0, .18])).ravel()
RS = np.load(f'{GEO}/rasters.npz'); C, S, Z, N, HW = (RS['r_' + k] for k in ('C', 'S', 'Z', 'N', 'half')); DT_, GR = Raster(RS['dtm']), Raster(RS['grass']); SUN = sun_vec(); LENS_K = 1980.          # equisolid: r = K sin(theta / 2), in pixels at 1920
P3 = lambda s, t, h=0.: np.array([np.interp(s, S, C[:, 0]) + t * np.interp(s, S, N[:, 0]), np.interp(s, S, C[:, 1]) + t * np.interp(s, S, N[:, 1]), np.interp(s, S, Z) + h])
def head(s): a = P3(s + 1, 0) - P3(s - 1, 0); return math.atan2(a[1], a[0])
SPAN = [(TR['s'][START[i]:START[i + 1]].min(), TR['s'][START[i]:START[i + 1]].max()) for i in range(len(START) - 1)]


def device(spp, w, h):
    sc = bpy.context.scene; r = sc.render; r.engine = 'CYCLES'; c = sc.cycles; c.device = 'CPU'; c.samples = spp; c.use_adaptive_sampling = False; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'FAST'
    c.max_bounces = 4; c.diffuse_bounces = 2; c.glossy_bounces = 2; c.transmission_bounces = 3; c.transparent_max_bounces = 4; c.volume_bounces = 0; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 4; c.sample_clamp_direct = 9; c.blur_glossy = 1.; c.use_light_tree = False; c.debug_use_spatial_splits = True; c.denoising_quality = 'BALANCED'; c.use_fast_gi = False
    r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100; r.use_persistent_data = True; r.fps = FPS; r.use_motion_blur = True; r.motion_blur_shutter = .36; r.motion_blur_position = 'CENTER'; r.threads_mode = 'AUTO'; return sc


def light(sc):
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 5.6; l.angle = .0095; l.color = (1., .86, .68); o = obj(l, 'sun'); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector(SUN).to_track_quat('Z', 'Y')
    w = bpy.data.worlds.new('sky'); sc.world = w; w.use_nodes = True; t = NT(w.node_tree); d = t.n('ShaderNodeTexCoord').outputs['Generated']; x, y, z = t.sep(d)
    sky = t.n('ShaderNodeTexSky', sky_type='MULTIPLE_SCATTERING', sun_disc=False, sun_elevation=math.radians(SUN_EL), sun_rotation=math.radians(SUN_AZ), altitude=450., air_density=1., aerosol_density=1.4).outputs[0]
    k = t.m('DIVIDE', 1., t.m('ADD', t.m('MAXIMUM', z, 0.), .10)); p = t.comb(t.m('MULTIPLY', x, k), t.m('MULTIPLY', y, k), .3); a = t.noise(t.scl(p, (.8, 2.1, 1)), .9, 6, .62, .7); b = t.noise(p, .35, 3); cl = t.m('MULTIPLY', t.rng(a, .47, .78, 0, .85, True), t.rng(b, .38, .62, .1, 1)); cl = t.m('MULTIPLY', cl, t.rng(z, .02, .16))
    c = t.mix(cl, t.scl(sky, (.125,) * 3), (1.5, 1.42, 1.32)); c = t.mix(t.rng(z, .10, -.01, 0, .55, True), c, (.98, .95, .90)); s1 = t.m('MAXIMUM', t.n('ShaderNodeVectorMath', {0: d, 1: tuple(SUN)}, operation='DOT_PRODUCT').outputs['Value'], 0.)
    c = t.n('ShaderNodeVectorMath', {0: c, 1: t.scl(t.comb(1., .80, .52), t.comb(*[t.m('ADD', t.m('MULTIPLY', t.m('POWER', s1, 8.), .35), t.m('MULTIPLY', t.m('POWER', s1, 160.), 2.2))] * 3))}, operation='ADD').outputs[0]
    return w, t, d, c


def sky_bake(path):
    """The sky is looked up at every ray that leaves the scene: draw it once."""
    sc = bpy.context.scene; w, t, d, c = light(sc); t.n('ShaderNodeOutputWorld', {0: t.n('ShaderNodeBackground', {0: c})}); k = bpy.data.cameras.new('sky'); k.type = 'PANO'; k.panorama_type = 'EQUIRECTANGULAR'; o = obj(k, 'skycam', (0, 0, 0), (math.pi / 2, 0, -math.pi / 2)); sc.camera = o; r = sc.render; r.engine = 'CYCLES'; r.resolution_x, r.resolution_y = 4096, 2048; sc.cycles.samples = 1; sc.cycles.use_denoising = False; r.image_settings.file_format = 'OPEN_EXR'; r.filepath = path; bpy.ops.render.render(write_still=True)
    for q in list(bpy.data.objects): bpy.data.objects.remove(q, do_unlink=True)


def sky(sc):
    if not os.path.exists(f'{GEO}/sky.exr'): raise SystemExit('run bake_sky.py first')
    w, t, d, _ = light(sc); w.node_tree.nodes.clear(); d = t.n('ShaderNodeTexCoord').outputs['Generated']; im = bpy.data.images.load(f'{GEO}/sky.exr'); im.colorspace_settings.name = 'Linear Rec.709'; c = t.n('ShaderNodeTexEnvironment', {0: d}, image=im).outputs[0]; lp = t.n('ShaderNodeLightPath').outputs; cam = lp['Is Camera Ray']; dd = t.n('ShaderNodeVectorMath', {0: d, 1: tuple(SUN)}, operation='DISTANCE').outputs['Value']; disc = t.m('MULTIPLY', t.rng(dd, .0062, .0050, 0, 700., True), cam)
    t.n('ShaderNodeOutputWorld', {0: t.n('ShaderNodeAddShader', {0: t.n('ShaderNodeBackground', {0: c, 1: t.rng(cam, 0, 1, 1.35, 1.)}), 1: t.n('ShaderNodeBackground', {0: (1., .90, .74, 1), 1: disc})})}); w.cycles.sampling_method = 'MANUAL'; w.cycles.sample_map_resolution = 512


def haze(beta=1 / 30000.):
    """Aerial perspective built into every material: exact under motion blur and free of volume noise."""
    g = bpy.data.node_groups.new('haze', 'ShaderNodeTree'); g.interface.new_socket('Shader', in_out='INPUT', socket_type='NodeSocketShader'); g.interface.new_socket('Shader', in_out='OUTPUT', socket_type='NodeSocketShader'); t = NT(g, False); gi, go = t.n('NodeGroupInput'), t.n('NodeGroupOutput'); lp = t.n('ShaderNodeLightPath').outputs; L = lp['Ray Length']
    f = t.m('MULTIPLY', lp['Is Camera Ray'], t.m('SUBTRACT', 1., t.m('EXPONENT', t.m('ADD', t.m('MULTIPLY', L, -beta), t.m('MULTIPLY', t.m('MINIMUM', L, 3500.), -1 / 9000.))))); inc = t.n('ShaderNodeNewGeometry').outputs['Incoming']; c = t.m('MAXIMUM', t.n('ShaderNodeVectorMath', {0: inc, 1: tuple(-SUN)}, operation='DOT_PRODUCT').outputs['Value'], 0.)
    w = t.m('ADD', t.m('MULTIPLY', t.m('POWER', c, 5.), .55), t.m('MULTIPLY', t.m('POWER', c, 40.), .7)); e = t.n('ShaderNodeAddShader', {0: t.n('ShaderNodeEmission', {0: (.50, .62, .80, 1), 1: .98}), 1: t.n('ShaderNodeEmission', {0: (1., .80, .55, 1), 1: w})}); t.put(go.inputs[0], t.n('ShaderNodeMixShader', {0: f, 1: gi.outputs[0], 2: e}))
    for m in bpy.data.materials:
        if m.name in ('glove', 'sleeve', 'screen') or m.name.startswith('bike') or not m.node_tree: continue
        for o in [n for n in m.node_tree.nodes if n.bl_idname == 'ShaderNodeOutputMaterial']:
            if o.inputs[0].links: s = o.inputs[0].links[0].from_socket; q = m.node_tree.nodes.new('ShaderNodeGroup'); q.node_tree = g; m.node_tree.links.new(s, q.inputs[0]); m.node_tree.links.new(q.outputs[0], o.inputs[0])
        m.cycles.emission_sampling = 'NONE'


# ---------------------------------------------------------------- the place
def weld(keep=()):
    """All that stands still becomes one mesh: fifteen town-sized meshes lying inside one another make every ray walk fifteen trees."""
    ob = [o for o in bpy.context.scene.objects if o.type == 'MESH' and not o.modifiers and not o.animation_data and o.parent is None and o.name not in keep]
    for o in ob:
        if o.data.users > 1: o.data = o.data.copy()
    bpy.context.view_layer.update(); bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in ob]; bpy.context.view_layer.objects.active = ob[0]; bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = 'world'; print('@@ welded', len(ob), 'meshes', len(o.data.polygons), 'faces'); return o


def town():
    d = npz('town'); obj(load('town', 'asphalt', MT.asphalt(d['zebra']), True)); [obj(load('town', k, MT.stone())) for k in ('paving', 'viaduct', 'edge')]; steel = MT.plain('steel', (.20, .21, .21), .45, .7); obj(load('town', 'rail', steel, True)); obj(load('town', 'edgerail', steel, True))
    for k in ('ground_near', 'ground_mid'): obj(load('town', k, MT.ground(), True))
    obj(load('town', 'wall', MT.wall())); obj(load('town', 'roof', MT.roof())); obj(load('town', 'trim', MT.paint('trim'))); obj(load('town', 'glass', MT.glass())); obj(load('town', 'shut', MT.paint('shut', .5, True)))
    obj(load('far', 'basin', MT.basin(), True)); obj(load('far', 'alps', MT.alps(), True)); a = 9000.; obj(mesh('lake', [[-a, -a, LAKE], [a, -a, LAKE], [a, a, LAKE], [-a, a, LAKE]], [[0, 1, 2, 3]], None, None, MT.water()))
    obj(load('rail', 'ballast', MT.plain('ballast', (.17, .145, .125), .95, 0, .2, 0, .06, 9.))); obj(load('rail', 'rails', MT.plain('railsteel', (.36, .33, .31), .30, .9))); obj(load('rail', 'sleeper', MT.plain('sleeper', (.21, .20, .185), .9)))


def plants():
    g = np.random.default_rng(5); pl = lambda k, leaf: join(load('plants', k + '_w', MT.bark(), True), load('plants', k + '_l', leaf), k); kinds = [pl(f'b{i}', MT.broad()) for i in range(5)] + [pl(f'c{i}', MT.needle()) for i in range(3)]; T = RS['trees']; dist, i = cKDTree(C).query(T[:, :2]); off = abs(((T[:, :2] - C[i]) * N[i]).sum(1))
    onb = (S[i] > RS['r_bridge'][0] - 4) & (S[i] < RS['r_bridge'][1] - 20); T = T[(dist > HW[i] + np.where(onb, 5.5, 2.6)) & (dist < 700)]; n = len(T); ever = (T[:, 5] > .10) & (g.random(n) < .62); idx = np.where(ever, 5 + np.minimum(g.integers(0, 4, n), 2), g.integers(0, 5, n)); idx = np.where(ever & (T[:, 4] / T[:, 3] < .22) & (T[:, 3] < 9), 7, idx); h = T[:, 3] * 1.04; w = h * np.clip(g.normal(1., .10, n), .8, 1.25) * np.where(ever, 1, np.clip(1.45 - T[:, 3] / 40, .95, 1.35))
    scatter('trees', kinds, T[:, :3], np.c_[g.normal(0, .03, (n, 2)), g.uniform(0, 6.28, n)], np.c_[w, w, h], idx)
    Q = RS['shrubs']; dist, i = cKDTree(C).query(Q[:, :2]); Q = Q[dist > HW[i] + 2.3]; n = len(Q); r = np.where(Q[:, 3] < 1.2, .75, .95) * g.uniform(.85, 1.2, n); cl = np.sin(Q[:, 0] * .11) + np.sin(Q[:, 1] * .13); hd = (Q[:, 4] > .12) & (Q[:, 3] < 2.6) & (cl > -.4); scatter('shrubs', [pl(f's{i}', MT.hedge()) for i in range(3)], Q[:, :3] - [0, 0, .05], np.c_[g.normal(0, .04, (n, 2)), g.uniform(0, 6.28, n)], np.c_[r, r, Q[:, 3] * 1.05], np.where(hd, 2, g.integers(0, 2, n)))
    A, B = [], []                                           # turf and fallen leaves only where the camera passes
    for a, b in SPAN:
        n = int((b - a + 34) * 28 * 6); s, t = g.uniform(a - 4, b + 30, n), g.uniform(-14, 14, n) * g.random(n) ** .25; p = np.stack([np.interp(s, S, C[:, j]) + t * np.interp(s, S, N[:, j]) for j in (0, 1)], 1); k = (GR(p[:, 0], p[:, 1]) > .45) & (abs(t) > np.interp(s, S, HW) + 2.3); p = p[k]; A.append(np.c_[p, DT_(p[:, 0], p[:, 1])])
        n = int((b - a + 30) * 26); s = g.uniform(a - 3, b + 27, n); sd = np.where(g.random(n) < .5, 1, -1); hw = np.interp(s, S, HW); t = sd * (hw - np.abs(g.normal(0, .35, n)) - .05); q = g.random(n); t = np.where(q < .28, g.uniform(-1, 1, n) * hw, np.where(q > .72, sd * (hw + g.uniform(.2, 1.9, n)), t)); dense = np.sin(s * .21) + np.sin(s * .057 + 1) > -.5; s, t, hw = s[dense], t[dense], hw[dense]; hh = np.where(abs(t) > hw, .125, .05 * (1 - abs(t) / hw)) + .004; B.append(np.c_[np.stack([np.interp(s, S, C[:, j]) + t * np.interp(s, S, N[:, j]) for j in (0, 1)], 1), np.interp(s, S, Z) + hh])
    A, B = np.concatenate(A), np.concatenate(B); n = len(A); scatter('turf', [load('plants', f't{i}', MT.blade()) for i in range(3)], A, np.c_[0 * A[:, :2], g.uniform(0, 6.28, n)], g.uniform(.8, 1.35, n), g.integers(0, 3, n)); n = len(B); scatter('fallen', [load('plants', f'f{i}', MT.fallen(), True) for i in range(3)], B, np.c_[g.normal(0, .25, (n, 2)), g.uniform(0, 6.28, n)], g.uniform(.055, .11, n), g.integers(0, 3, n)); print('@@ plants', len(T), len(Q), len(A), len(B))


def text(s, size, mat, loc, rot, ex=.001):
    c = bpy.data.curves.new(s, 'FONT'); c.body = s; c.size = size; c.align_x, c.align_y = 'CENTER', 'CENTER'; c.extrude = ex; c.materials.append(mat); return obj(c, 'txt_' + s, loc, rot)


def plate(name, w, h, mat, loc, rot, d=.012): return obj(mesh(name, box([0, 0, 0], *np.eye(3), (-w / 2, -h / 2, -d), (w / 2, h / 2, -.002)), BOX_F, None, None, mat), name, loc, rot)


def furniture():
    steel = bpy.data.materials['steel']; lm, po = load('props', 'lamp', MT.plain('lamp', (.24, .25, .25), .45, .5)), load('props', 'post', steel); blue, white, yel, blk, red = (MT.plain('sg_' + n, c, .35, 0, .5) for n, c in (('blue', (.012, .07, .36)), ('white', (.80, .80, .78)), ('yel', (.80, .47, .01)), ('blk', (.012, .012, .012)), ('red', (.62, .012, .012))))
    for s in np.arange(-20, 1400, 31.): e = np.interp(s, S, HW) + 1.72; p = P3(s, e, .1); obj(lm, f'lamp{s:.0f}', p, (0, 0, head(s) + math.pi / 2))
    def sign(s, t, lines, w=.95, h=.26, ph=2.35, mat=blue, ink=white, turn=0., size=.15):
        p = P3(s, t, .1); a = head(s) + turn; r = (math.pi / 2, 0, a - math.pi / 2); f = np.array([-math.cos(a), -math.sin(a), 0]); obj(po, 'post', p)
        for i, l in enumerate(lines): q = p + [0, 0, ph - i * (h + .04)] + f * .035; plate('plate', w, h, mat, q, r); text(l, size, ink, q + f * .004, r)
    def disc(s, t, txt, ph=2.35, R=.30):
        p = P3(s, t, .1); a = head(s); f = np.array([-math.cos(a), -math.sin(a), 0]); r = (math.pi / 2, 0, a - math.pi / 2); obj(po, 'post', p); b = np.linspace(0, 2 * np.pi, 41)[:-1]
        for R_, m, o in ((R, red, .030), (R * .80, white, .034)): v = np.r_[np.stack([np.cos(b) * R_, np.sin(b) * R_, 0 * b], 1), [[0, 0, 0]]]; i = np.arange(40); obj(mesh('disc', v, np.stack([i, (i + 1) % 40, np.full(40, 40), i], -1), None, None, m), 'disc', p + [0, 0, ph] + f * o, r)
        text(txt, .30, blk, p + [0, 0, ph] + f * .037, r)
    sign(27, 5.2, ['Dorfstrasse']); sign(74, 5.2, ['Bendlikon  20 min', 'Zürichsee  25 min'], 1.15, .22, 2.5, yel, blk, size=.115); disc(58, 5.15, '30'); sign(486, 5.5, ['Dorfstrasse']); sign(886, 5.6, ['Dorfstrasse'], turn=-.5); sign(1384, 5.3, ['Bendlikon'], turn=-.3); disc(1098, 5.2, '30')
    # clock on the tower of the Reformed Church
    b = max((q for q in pickle.load(open(f'{DATA}/bld.pkl', 'rb')).values() if q['art'] == 'Sakraler Turm' and np.hypot(*(np.array(q['Wall'][0][0][0][:2]) - [-285, -255])) < 60), key=lambda q: max(f[0][:, 2].max() for f in q['Wall']), default=None)
    if b:
        W = np.concatenate([f[0] for f in b['Wall']]); r, (w, h), a = cv2.minAreaRect(W[:, :2].astype(np.float32)); a = math.radians(a); top = np.percentile(W[:, 2], 60) - 2.6; gold = MT.plain('gold', (.85, .55, .12), .3, .8); th = 10 / 60 * 6.2832
        for k in range(4):
            u = a + k * math.pi / 2; e = (w if k % 2 == 0 else h) / 2 + .06; f = np.array([math.cos(u), math.sin(u), 0]); q = np.array([*r, top]) + f * e; ro = (math.pi / 2, 0, u + math.pi / 2); R_ = min(w, h) * .33; c = np.linspace(0, 2 * np.pi, 49)[:-1]; i = np.arange(48); obj(mesh('dial', np.r_[np.stack([np.cos(c) * R_, np.sin(c) * R_, 0 * c], 1), [[0, 0, 0]]], np.stack([i, (i + 1) % 48, np.full(48, 48), i], -1), None, None, blk), 'dial', q, ro); m = Mesh(); v, fa, uv = tube(np.stack([np.cos(c) * R_, np.sin(c) * R_, 0 * c], 1)[np.r_[0:48, 0]], .05, 6); m.add(v, fa)
            for j in range(12): t = j / 12 * 6.2832; d_ = np.array([math.sin(t), math.cos(t), 0]); m.add(box([0, 0, .02], d_, np.cross([0, 0, 1], d_), [0, 0, 1], (R_ * .78, -.035, 0), (R_ * .93, .035, .02)), BOX_F)
            for t, l, wd in ((th, .80, .05), ((10 + 1 / 6) / 12 * 6.2832, .52, .07)): d_ = np.array([math.sin(t), math.cos(t), 0]); m.add(box([0, 0, .04], d_, np.cross([0, 0, 1], d_), [0, 0, 1], (-.12, -wd, 0), (R_ * l, wd, .02)), BOX_F)
            o = m.out('m'); obj(mesh('hands', o['m_v'], o['m_f'], None, None, gold), 'hands', q, ro)
        print('@@ tower', r, w, h, top)


def group(name, parts, coll=None):
    e = obj(None, name)
    for p in parts: p.parent = e
    return e


def carset(name, kind, paint): return group(name, [obj(load('props', f'{kind}_body', paint, True)), obj(load('props', f'{kind}_dark', MT.paint('cardark', .5, spec=.4), True)), obj(load('props', f'{kind}_glass', MT.plain('carglass', (.012, .014, .016), .03, 0, .9))), obj(load('props', f'{kind}_chrome', MT.paint('carchrome', .18, spec=.8), True))])


def put(o, s, t, turn=0., h=.0): o.location = P3(s, t, h); a = P3(s + 1.3, 0) - P3(s - 1.3, 0); o.rotation_euler = (0, -math.atan2(a[2], 2.6) * math.cos(turn), math.atan2(a[1], a[0]) + turn)


def route_drive(o, i, s, t, back):
    """Key a car along the road over passage i: s(frame) with offset t; back = coming the other way."""
    f = np.arange(START[i] - 1, START[i + 1] + 1); tt = (f - START[i]) / FPS; s = s(tt); L, M = [], []
    for q in s:
        a = P3(q + 1.3, 0) - P3(q - 1.3, 0); a = -a if back else a; x = unit(a); y = unit(np.cross([0, 0, 1], x)); L.append(P3(q, t, .03)); M.append(np.stack([x, y, np.cross(x, y)], 1))
    drive(o, f, np.array(L), np.array(M))


def traffic():
    red = MT.carpaint('soulred', (.42, .008, .012, 1)); cols = [MT.carpaint(n, (*c, 1)) for n, c in (('c_white', (.72, .72, .70)), ('c_grey', (.10, .105, .115)), ('c_blue', (.018, .055, .17)), ('c_silver', (.38, .39, .40)))]; s_ = SPAN
    mx = carset('mx5', 'mx5', red); route_drive(mx, 3, lambda t: 1222 - 9.4 * t, -1.75, True)
    for j, (s, t, tu, c) in enumerate([(47, -2.35, math.pi, 0), (57.5, -2.4, math.pi, 2), (73, -2.35, math.pi, 1), (1424, -10.5, 1.35, 3), (1428, -11.5, 1.35, 1), (1430.8, -12.3, 1.35, 0)]): put(carset(f'parked{j}', 'hatch', cols[c]), s, t, tu); 
    for q in [o for o in bpy.data.objects if o.name.startswith('parked') and o.location.x > 350]: q.location.z = DT_(q.location.x, q.location.y) + .03
    put(carset('mx5b', 'mx5', cols[3]), 884, -9.4, 1.9) if False else None; o = carset('oncoming', 'hatch', cols[3]); route_drive(o, 1, lambda t: 553 - 9.2 * t, -1.75, True); o = carset('oncoming2', 'hatch', cols[2]); route_drive(o, 2, lambda t: 948 - 8.0 * t, -1.8, True)


def rails():
    """Masts and contact wire. Returns the line as a function of the way along it, its length marks, and where the road crosses."""
    d = npz('rail'); L = [d[f'l{i}'] for i in range(int(d['n']))]; near = lambda p, q: np.linalg.norm(p[:2] - q) < 9; north = next(p for p in L if near(p[0], [80, 843]) and near(p[-1], [236, 205])); mid = next(p for p in L if near(p[0], [236, 203])); south = next(p for p in L if near(p[0], [298, -28]) and len(p) > 400); W = np.concatenate([north, mid, south]); W, q = resample(W, .5); s = np.gaussian = None
    from scipy.ndimage import gaussian_filter1d as gf
    W = gf(W, 12, axis=0, mode='nearest'); W, q = resample(W, .5); at = lambda x: np.stack([np.interp(x, q, W[:, k]) for k in range(3)], -1); cross = q[np.argmin(np.linalg.norm(W[:, :2] - P3(1146, 0)[:2], axis=1))]
    ms = load('props', 'mast', MT.plain('mast', (.25, .28, .26), .6, .4))
    for x in np.arange(20, q[-1] - 20, 48.):
        if abs(x - cross) < 14: continue
        p, a = at(x), at(x + 1) - at(x); n = unit([a[1], -a[0], 0]); obj(ms, 'mast', p + n * 3.1, (0, 0, math.atan2(-n[1], -n[0])))
    m = Mesh()
    for h in (5.55, 6.9): v, fa, uv = tube(W[::16] + [0, 0, h], .010, 4); m.add(v, fa, uv)
    o = m.out('w'); obj(mesh('wire', o['w_v'], o['w_f'], None, None, MT.plain('wire', (.05, .045, .04), .5, .5))); return at, q, cross


def railway():
    at, q, cross = rails(); body, gl = MT.train(), MT.plain('trainglass', (.010, .012, .015), .05, 0, .8); f = np.arange(START[3] - 1, START[4] + 1); t = (f - START[3]) / FPS
    lead = cross + 14.5 * (t - .4)                      # the S8 rolls out of the station and under the viaduct as the rider crosses it
    for c in range(6):
        k = 'cab' if c in (0, 5) else 'coach'; o = group(f'coach{c}', [obj(load('props', k + '_body', body, True)), obj(load('props', k + '_glass', gl))]); m = lead - 12.5 - 25.2 * c; a, b = at(m + 8.5), at(m - 8.5); x = unit(a - b); y = unit(np.cross([0, 0, 1], x)); M = np.stack([x, y, np.cross(x, y)], 2)
        if c == 5: M = M * [-1, -1, 1]
        drive(o, f, (a + b) / 2, M)


def shore():
    """Quay, moored boats, gulls and the steamer for the last passage."""
    e = P3(1433, 0); h = head(1433); f = np.array([math.cos(h), math.sin(h), 0]); l = np.array([-f[1], f[0], 0]); hull, cov, mst = load('props', 'boat_hull', MT.paint('hull', .25, spec=.5), True), None, load('props', 'mast_boat', bpy.data.materials['steel']); g = np.random.default_rng(3); lk = Raster(RS['lake'].astype(np.float32)); cols = [(.03, .08, .25), (.55, .55, .52), (.05, .20, .16), (.30, .03, .03)]; k = 0
    for a in np.arange(38, 150, 7.5):
        for b in np.arange(-70, 80, 5.6):
            p = e + f * a + l * b; 
            if k < 26 and lk(p[0], p[1]) > .99 and abs(b) > 9 and g.random() < .26:
                sail = g.random() < .55; pr = [obj(hull), obj(load('props', 'boat_cover', MT.plain(f'cover{k % 4}', cols[k % 4], .7), True))] + ([obj(mst)] if sail else []); q = group(f'boat{k}', pr); q.location = (p[0], p[1], LAKE + .02); q.rotation_euler = (g.normal(0, .02), g.normal(0, .02), h + .5 + g.normal(0, .12)); q.scale = (g.uniform(.85, 1.15),) * 3; k += 1
    ship = group('ship', [obj(load('props', 'ship_white', MT.plain('shipwhite', (.80, .80, .78), .35, 0, .5, .3))), obj(load('props', 'ship_glass', MT.plain('shipglass', (.015, .02, .025), .05, 0, .8))), obj(load('props', 'ship_red', MT.plain('shipred', (.55, .02, .015), .4)))]); fr = np.arange(START[4] - 1, START[5] + 1); t = (fr - START[4]) / FPS; a = h + .30; c = np.array([math.cos(a + 1.9), math.sin(a + 1.9), 0]); loc = np.array([*(e + 235 * np.array([math.cos(h + .30), math.sin(h + .30), 0]))[:2], LAKE]) - c * 4.6 * (t[:, None] - 5.5); y = math.atan2(-c[1], -c[0]); M = np.array(Matrix.Rotation(y, 3, 'Z')); drive(ship, fr, loc, np.repeat(M[None], len(fr), 0)); gl = load('props', 'gull', MT.plain('gull', (.75, .75, .74), .7), True)
    for j in range(9): p = e + f * g.uniform(25, 90) + l * g.uniform(-40, 40) + [0, 0, g.uniform(4, 16)]; o = obj(gl, f'gull{j}'); an = g.uniform(0, 6.28); d = np.array([math.cos(an), math.sin(an), 0]); ff = fr; drive(o, ff, p + d * 7 * (t[:, None] - 6), np.repeat(np.array(Matrix.Rotation(an, 3, 'Z') @ Matrix.Rotation(g.normal(0, .4), 3, 'X'))[None], len(ff), 0)); o.scale = (1.25,) * 3
    print('@@ boats', k)


# ---------------------------------------------------------------- the bicycle
class Bike:
    def __init__(s):
        n = NF * 3; s.root = obj(None, 'bike'); drive(s.root, F3, TR['bike'].reshape(-1, 3), TR['Rb'].reshape(-1, 3, 3)); ax0 = np.array([.408, 0, .945]); ax = unit(np.array([.470, 0, .74]) - ax0) * -1; s.bar = obj(None, 'bar'); s.bar.parent = s.root; st = TR['steer'].ravel(); M = np.array([np.array(Matrix.Rotation(a, 3, Vector(ax))) for a in st]); drive(s.bar, F3, ax0 - np.einsum('nij,j->ni', M, ax0), M)
        red, blk, stl, tape = MT.plain('bike_red', (.50, .010, .012), .30, .1, .5, 1.), MT.plain('bike_blk', (.013, .013, .014), .42, 0, .4, 0, .0004, 900.), MT.plain('bike_steel', (.55, .55, .56), .25, .95), MT.plain('bike_tape', (.018, .018, .020), .75, 0, .3, 0, .0018, 260.); rub = MT.plain('bike_rub', (.016, .016, .016), .75, 0, .25); mt, s.im = MT.screen(); s.node = [n for n in mt.node_tree.nodes if n.bl_idname == 'ShaderNodeTexImage'][0]
        P = [obj(load('props', 'bike_red', red, True)), obj(load('props', 'bike_blk', blk, True)), obj(load('props', 'bike_steel', stl, True)), obj(load('props', 'bike_tape', tape, True)), obj(load('props', 'screen', mt))]; hd, sl = load('props', 'hand', MT.glove(), True), load('props', 'sleeve', MT.sleeve(), True)
        for sg in (1, -1):
            for me in (hd, sl): o = obj(me, f'{me.name}{sg}'); o.scale = (1, sg, 1); P.append(o)
        s.wheel = obj(None, 'wheel'); s.wheel.parent = s.bar; s.wheel.location = (.60, 0, .3405); W = [obj(load('props', 'wheel_tyre', rub, True)), obj(load('props', 'wheel_rim', blk, True)), obj(load('props', 'wheel_spoke', stl, True))]
        for o in P: o.parent = s.bar
        for o in W: o.parent = s.wheel
        s.wheel.rotation_mode = 'XYZ'; w = TR['wheel'].ravel(); animate(s.wheel, 'rotation_euler', F3, np.c_[0 * w, w, 0 * w]); r = obj(load('props', 'rider', MT.plain('bike_rider', (.05, .09, .2), .8), True)); r.parent = s.root; r.visible_camera = False
        s.frame_red = P[0]
        lo = C.min(0), C.max(0); k = (S > -20) & (S < 1440); q = C[k]; c0, sp = (q.min(0) + q.max(0)) / 2, np.ptp(q, 0).max(); s.map = np.stack([94 + (q[:, 0] - c0[0]) / sp * 160, 94 - (q[:, 1] - c0[1]) / sp * 160], 1); s.ms = S[k]
    def show(s, i):
        """Draw the head unit: speed, gradient, clock and the route so far."""
        a = np.full((320, 188, 3), (12, 14, 16), np.uint8); v = TR['v'][i, 1] * 3.6; gr = TR['grade'][i, 1] * 100; sec = 10 * 3600 + 7 * 60 + TR['s'][i, 1] / 8.5; q = np.round((s.map + [0, 118]) * 8).astype(np.int32); cv2.polylines(a, [q], 0, (110, 115, 120), 3, cv2.LINE_AA, 3); k = s.ms <= TR['s'][i, 1]; cv2.polylines(a, [q[k]], 0, (60, 150, 255), 5, cv2.LINE_AA, 3)
        if k.any(): cv2.circle(a, tuple(int(x) for x in s.map[k][-1] + [0, 118]), 6, (255, 255, 255), -1, cv2.LINE_AA)
        T_ = lambda x, p, z, c, w: cv2.putText(a, x, p, cv2.FONT_HERSHEY_SIMPLEX, z, c, w, cv2.LINE_AA); T_(f'{v:.0f}', (12, 78), 2.7, (255, 255, 255), 7); T_('km/h', (118, 76), .62, (150, 160, 170), 2); T_(f'{gr:+.0f}%', (12, 122), 1.0, (90, 210, 130), 2); T_(f'{int(sec // 3600)}:{int(sec // 60 % 60):02d}', (104, 120), .75, (170, 180, 190), 2)
        px = np.ones((320, 188, 4), np.float32); px[..., :3] = a[::-1] / 255.; old = s.im; s.im = bpy.data.images.new(f'screen{i}', 188, 320); s.im.pixels.foreach_set(px.ravel()); s.im.update(); s.node.image = s.im; bpy.data.images.remove(old)      # a fresh image: cached ones are not looked at again


class Film:
    def __init__(s, spp=16, w=1280, h=720, light_only=False):
        for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
        s.sc = sc = device(spp, w, h); sky(sc); town(); plants(); furniture(); traffic(); railway(); shore(); weld(); s.bike = Bike(); haze(); c = bpy.data.cameras.new('eye'); c.type = 'PANO'; c.panorama_type = 'FISHEYE_EQUISOLID'; c.sensor_width = 36; c.fisheye_lens = LENS_K / 2 / 1920 * 36; c.fisheye_fov = math.pi; c.clip_start = .03; c.clip_end = 2e5; s.cam = obj(c, 'eye'); sc.camera = s.cam; drive(s.cam, F3, TR['eye'].reshape(-1, 3), TR['R'].reshape(-1, 3, 3))
        for o in bpy.data.objects: o.cycles.use_motion_blur = False          # static instances with motion data cost two thirds of the frame
        for o in (s.cam, *s.bike.root.children_recursive, *[c for q in bpy.data.objects if q.name.startswith(('mx5', 'coach', 'oncoming', 'gull')) for c in (q, *q.children_recursive)]): o.cycles.use_motion_blur = True; o.cycles.use_deform_motion = False
        sc.frame_start, sc.frame_end = 0, NF - 1; vl = sc.view_layers[0]; vl.use_pass_mist = True; vl.cycles.denoising_store_passes = False; m = sc.world.mist_settings; m.start, m.depth, m.falloff = 0., 1000., 'LINEAR'
        s.only = [(o, 3) for o in bpy.data.objects if o.name.startswith(('mx5', 'coach'))] + [(o, 1) for o in bpy.data.objects if o.name == 'oncoming'] + [(o, 2) for o in bpy.data.objects if o.name == 'oncoming2'] + [(o, 4) for o in bpy.data.objects if o.name.startswith(('ship', 'gull', 'boat'))]
    def set(s, i):
        k = int(TR['shot'][i]); s.bike.show(i)
        for o, q in s.only:
            for c in (o, *o.children_recursive):
                if c.hide_render != (q != k): c.hide_render = q != k
        s.sc.frame_set(i); s.sc.cycles.seed = i * 7 + 1
