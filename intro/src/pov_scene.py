"""python pov_scene.py OUTDIR [FIRST LAST STEP]
The town for the intro: the same place as for the ride, plus the Seebad, the platforms and the tower, and every rig of build/pov.npz.
Writes the fact pictures g%04d.npz like px_gbuf.py. What belongs to a rig is painted with materials called name~rig."""
import os
os.environ['TRACK'] = 'pov' + os.environ.get('RIDE_BOAT', '')
import px_gbuf as G
import scene as SC
from scene import *
from geo_alte import CARS, BAYS, LAMPS
from geo_tennis import limb

RIG = {str(k): i for i, k in enumerate(TR['rig'])}; SHOT = TR['shot']; NAMES = [str(q) for q in TR['names']]


def mat(name, c=(.5, .5, .5)):
    m, t = material(name)
    if t: t.end(t.pbr(c))
    return m


def part(rig, file, key, kind, c=(.5, .5, .5), flip=1, smooth=True): o = obj(G.load(file, key, mat(f'{kind}~{rig}', c), smooth), f'{rig}_{key}'); o.scale = (1, flip, 1); return o


def wake(rig, x0, x1, w0, w1, z=.02, s=None):
    """Two ragged strips of foam trailing from the hull, in the boat's own axes."""
    m = Mesh(); n = 40; u = np.linspace(0, 1, n); x = x0 + (x1 - x0) * u
    for sg in ([1, -1] if s is None else [s]): y = w0 + (w1 - w0) * u ** .8; wd = .55 + (w1 - w0) * .34 * u; V = np.stack([np.stack([x, sg * (y - wd), 0 * x + z], 1), np.stack([x, sg * (y + wd * .6), 0 * x + z + .02], 1)], 1).reshape(-1, 3); r = np.arange(n - 1) * 2; m.add(V, np.stack([r, r + 1, r + 3, r + 2], -1)[:, ::sg], np.repeat(np.stack([u, u], 1), 2, 0), a=np.repeat(.95 * (1 - u) ** .7, 2))
    o = m.out('f'); return obj(mesh(f'{rig}_foam', o['f_v'], o['f_f'], o['f_uv'], {'a': o['f_a_a']}, mat(f'foam~{rig}')), f'{rig}_foam')


def rigs():
    P = {}
    P['cab'] = [part('cab', 'pov', k, 'toon', smooth=k != 'cab') for k in ('cab', 'cabhand', 'cabarm')]
    P['boat'] = [part('boat', 'pov', 'deck', 'plank')] + [part('boat', 'pov', k, 'toon', smooth=k not in ('jack', 'hull')) for k in ('hull', 'fit', 'jack', 'boathand', 'boatarm')]; P['wake'] = [wake('wake', 2.6, -26, .8, 7.5, .02)]; P['skip'] = [part('skip', 'pov', 'skipper', 'toon')]; P['wheel'] = [part('wheel', 'pov', 'wheel', 'toon')]
    if 'main_a' in RIG:
        S_ = 'yacht' if os.environ.get('RIDE_BOAT') == 'yacht' else 'sail'
        P['boat'] = [part('boat', S_, 'hull', 'toon', smooth=False)]; P.update({f'rope_{k}': [part(f'rope_{k}', S_, f'rope_{q}', 'toon')] for k, q in ('ar', 'bl')}); P['wake'] = [wake('wake', 2.6 if S_ == 'yacht' else 1.9, -26, .55 if S_ == 'yacht' else .30, 5.2, .02)]
        for k in 'ab': P.update({f'{q}_{k}': [part(f'{q}_{k}', S_, f'{q}_{dict(a="r", b="l")[k]}', 'cloth' if q in ('main', 'gen') else 'toon', smooth=q in ('crew', 'mate', 'helm'))] for q in ('main', 'gen', 'crew', 'mate', 'helm') if S_ == 'sail' or q in ('main', 'gen')})
    P['kite'] = [part('kite', 'pov', k, 'feather') for k in ('torso', 'head')] + [part('kite', 'pov', 'beak', 'toon')]
    for k in 'lr': P['wi_' + k] = [part('wi_' + k, 'pov', 'wing_in', 'feather')]; P['wo_' + k] = [part('wo_' + k, 'pov', 'wing_out', 'feather')]; P['arm_' + k] = [part('arm_' + k, 'pov', 'arm' if k == 'l' else 'armr', 'toon')]; P['leg_' + k] = [part('leg_' + k, 'pov', 'leg', 'toon')]; P['up_' + k] = [part('up_' + k, 'pov', 'uparm', 'toon')]
    for k in ('run', 'leap'): P['guy_' + k] = [part('guy_' + k, 'pov', 'guy_' + k, 'toon')]; P['guy_' + k][0].visible_camera = False       # only its shadow shows
    for k in RIG:
        if k[:2] == 'wv': P[k] = [part(k, 'pov', k, 'toon')]
    P['kite2'] = [part('kite2', 'pov', k, 'feather') for k in ('torso', 'head')] + [part('kite2', 'pov', 'beak', 'toon'), part('kite2', 'pov', 'tail', 'toon', smooth=False)]; P['tail'] = [part('tail', 'pov', 'tail', 'toon', smooth=False)]; P.update({f'w{a}2_{k}': [part(f'w{a}2_{k}', 'pov', f'wing_{b}', 'feather')] for k in 'lr' for a, b in (('i', 'in'), ('o', 'out'))})
    P['shop'] = [part('shop', 'choc', 'shell', 'inside', smooth=False), part('shop', 'choc', 'furn', 'inside', smooth=False), part('shop', 'choc', 'sweets', 'choco')]; P['shop'][0].visible_shadow = False
    P['cha'] = [part('cha', 'choc', k, 'inside') for k in ('cha', 'chd')]; P['pour'] = [part('pour', 'choc', 'stream', 'choco')]; P['pvr'] = [part('pvr', 'choc', k, 'inside') for k in ('pvr', 'bag')]; P['pvl'] = [part('pvl', 'choc', 'pvl', 'inside'), part('pvl', 'choc', 'gift', 'choco')]; P['tray'] = [part('tray', 'choc', 'tray', 'inside', smooth=False), part('tray', 'choc', 'traysweets', 'choco')]
    P.update({k: [part(k, 'choc', k, 'inside')] for k in ('chb', 'chh', 'kid', 'dad')}); P.update({k: [part(k, 'choc', 'swirl', 'choco')] for k in RIG if k[:2] == 'sw'})
    P['court'] = [part('court', 'tennis', 'clay', 'clay', smooth=False), part('court', 'tennis', 'court', 'toon', smooth=False), part('court', 'tennis', 'watch', 'toon'), part('court', 'tennis', 'net', 'string', smooth=False)]; P['tball'] = [part('tball', 'tennis', 'ball', 'felt')]          # tennis: the court, the server (tb), the arms of the one who returns (ta) and the shadow of the rest of them (sa)
    P.update({k: [part(k, 'tennis', limb(k), 'toon')] for k in RIG if k[:3] == 'tb_'}); P.update({k: [part(k, 'tennis', limb(k), 'toon')] for k in RIG if k[:3] == 'ta_'}); P.update({k: [part(k, 'tennis', limb(k), 'string', smooth=False)] for k in ('tb_rks', 'ta_rks')}); P.update({k: [part(k, 'tennis', limb(k), 'toon')] for k in RIG if k[:3] == 'sa_'})
    for k in P:
        if k[:3] == 'sa_': P[k][0].visible_camera = False
    P['cyc'] = [part('cyc', 'alte', 'cyc', 'toon')]; P['cyb'], P['cyc_'] = [part('cyb', 'alte', 'cyb', 'toon')], [part('cyc_', 'alte', 'cyc_', 'toon')]
    for k in 'lr': P['cyt_' + k], P['cys_' + k] = [part('cyt_' + k, 'alte', 'cyt', 'toon')], [part('cys_' + k, 'alte', 'cys', 'toon')]
    for i in range(6): k = 'cab' if i in (0, 5) else 'coach'; P[f's8{i}'] = [part(f's8{i}', 'props', k + '_body', 'train'), part(f's8{i}', 'props', k + '_glass', 'trainglass', smooth=False)] + ([part(f's8{i}', 'alte', 'front', 'toon', smooth=False)] if k == 'cab' else [])
    for rig, kind, body in (('mx5', 'mx5', 'soulred'), ('hatch', 'hatch', 'c_silver')): P[rig] = [part(rig, 'props', f'{kind}_{a}', b, (.38, .39, .40) if b == 'c_silver' else (.5, .5, .5)) for a, b in (('body', body), ('dark', 'cardark'), ('glass', 'carglass'), ('chrome', 'carchrome'))]
    P['ship'] = [part('ship', 'props', 'ship_' + a, 'ship' + a, c, smooth=False) for a, c in (('white', (.8, .8, .78)), ('glass', (.02, .03, .03)), ('red', (.55, .02, .015)))] + [wake('ship', 20., 85, 3.5, 16.)]
    P.update({f'z{q}_{k}': [part(f'z{q}_{k}', 'pov', ('arm' if k == 'l' else 'armr') + q, 'toon')] for k in 'lr' for q in ('half', 'open')})       # the jumper's hands as they open
    for k in [k for k in P if k not in RIG]: [bpy.data.objects.remove(o, do_unlink=True) for o in P.pop(k)]
    f = np.arange(NF)
    for k, i in RIG.items():
        e = obj(None, 'rig_' + k); M = TR['rig_M'][i]; det = np.sign(np.linalg.det(M[TR['rig_on'][i]][0])); M = np.where(TR['rig_on'][i][:, None, None], M, np.eye(3)); drive(e, f, TR['rig_P'][i], M * [1, det, 1])
        for o in P[k]: o.parent = e; o.scale = (o.scale[0], o.scale[1] * det, o.scale[2])
    return P


def places():
    for k, kind in (('wood', 'plank'), ('trim', 'toon'), ('tower', 'stone')): obj(G.load('pov', k, MT.stone() if kind == 'stone' else mat(kind), False))
    [obj(G.load('pov', k, mat('toon~folk'), True), k) for k in ('folk_rail', 'folk_bath')]
    g = np.random.default_rng(8); lk = Raster(RS['lake'].astype(np.float32)); n = 0; hull = G.load('props', 'boat_hull', mat('hull'), True); mst = G.load('props', 'mast_boat', mat('steel')); m = Mesh()      # yachts under sail
    for x, y in ((735, -150), (790, -95), (850, -20), (700, 95), (640, 150), (880, 130), (560, 210), (600, 330), (520, 420), (930, -140), (720, 260), (455, 520), (820, 240)):
        if lk(x, y) < .99: continue
        a = g.uniform(-.5, .5) + 1.2; k = g.uniform(1., 1.25); c, s = math.cos(a), math.sin(a); R = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
        for me in (hull, mst): o = obj(me, 'yacht', (x, y, LAKE + .02), (.10, 0, a)); o.scale = (k,) * 3
        for q in ([[.15, 0, 1.4], [-2.6, .35, 1.5], [.1, .1, 8.2]], [[.35, 0, 1.0], [2.9, .25, .9], [.25, .05, 7.0]]): v = np.array(q) @ R.T * k + [x, y, LAKE]; m.add(np.r_[v, v[:1]], [[0, 1, 2, 0]], col=np.tile((np.array([250, 250, 246]) / 255) ** 2.2, (4, 1)))
        n += 1
    o = m.out('s'); obj(mesh('sails', o['s_v'], o['s_f'], None, None, mat('sail'))); print('@@ yachts', n)


def panorama():
    """Alte Landstrasse where the film begins: its own road surface, cars in the bays, lamps, the Alps in finer steps, sails far out on the lake."""
    A = npz('alte'); steel = bpy.data.materials['steel']; M_ = lambda k, c=(.5, .5, .5): mat(k + '~', c); road = MT.asphalt(npz('town')['zebra']); obj(G.load('alte', 'asphalt', road, True)); obj(G.load('alte', 'paving', MT.stone())); obj(G.load('alte', 'wall', MT.stone())); obj(G.load('alte', 'mark', mat('toon'), False)); obj(G.load('alte', 'house', mat('toon'), False)); al = bpy.data.objects['alps'].data; v, b = al.vertices, A['vista_box']
    import bmesh
    m = bmesh.new(); m.from_mesh(al); bmesh.ops.delete(m, geom=[f for f in m.faces if (lambda c: b[0] < c.x < b[1] and b[2] < c.y < b[3] and 16 < math.degrees(math.atan2(c.x, -c.y)) < 58)(f.calc_center_median())], context='FACES'); m.to_mesh(al); m.free(); obj(G.load('alte', 'vista', bpy.data.materials['alps'], True))
    for n in ('alps', 'vista'):                                          # the big peaks stand a third taller than in nature, as one remembers them
        me = next(o for o in bpy.data.objects if o.name.startswith(n)).data; co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); co[:, 2] *= 1 + .35 * ss(18000, 30000, np.hypot(co[:, 0], co[:, 1])); me.vertices.foreach_set('co', co.ravel()); me.update()
    P, S_, N_, Z_ = (A[k] for k in 'PSNZ'); T = cKDTree(P); at = lambda s, r=0., u=0.: np.array([np.interp(s, S_, P[:, 0]) + r * np.interp(s, S_, N_[:, 0]), np.interp(s, S_, P[:, 1]) + r * np.interp(s, S_, N_[:, 1]), np.interp(s, S_, Z_) + u]); hd = lambda s: math.atan2(*(at(s + 1) - at(s - 1))[[1, 0]])
    for n in ('ground_near', 'ground_mid', 'asphalt', 'paving'):          # the old surface steps down out of the way
        me = bpy.data.objects[n].data; co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); d, i = T.query(co[:, :2]); r = ((co[:, :2] - P[i]) * N_[i]).sum(1); old = n in ('asphalt', 'paving'); k = (d < 9) & (r > (-9 if old else -5.7)) & (r < (4.6 if old else 3.6)) & (S_[i] > 42) & (S_[i] < 398); co[k, 2] = np.minimum(co[k, 2], Z_[i[k]] - (.8 if old else .16)); g = next((a for a in me.attributes if a.name in ('g', 'a')), None)
        if n == 'ground_near': print('grass attribute', g and g.name); q = np.empty(len(co), np.float32); g.data.foreach_get('value', q); q[(S_[i] > 42) & (S_[i] < 398) & (d < 14) & ((r < -2.9) | ((r > 2.9) & (r < 4.6)))] = 1; g.data.foreach_set('value', q)
        me.vertices.foreach_set('co', co.ravel()); me.update()
    for b_, kind, c in CARS:
        s = BAYS[b_] + 3.; o = at(s, -3.95, .03); a = hd(s) + math.pi * (b_ % 3 != 0)
        for q, mt in (('body', c), ('dark', 'cardark'), ('glass', 'carglass'), ('chrome', 'carchrome')): obj(G.load('props', f'{kind}_{q}', M_(mt, PAINT.get(c, (.5, .5, .5))), True), f'parked{b_}', o, (0, 0, a))
    lm = G.load('props', 'lamp', bpy.data.materials['lamp']); [obj(lm, f'lampA{s:.0f}', at(s, 3.15, .05), (0, 0, hd(s) + math.pi / 2)) for s in LAMPS]
    g = np.random.default_rng(21); hull = G.load('props', 'boat_hull', mat('hull'), True); mst = G.load('props', 'mast_boat', mat('steel')); sl = Mesh()
    for az, d in ((137.3, 2100), (138.9, 1500), (140.2, 2900), (141.6, 1850), (143.1, 3300), (147.9, 2150), (149.3, 1700), (150.6, 2700)):
        a = math.radians(az); x, y = 33 + d * math.sin(a), -85 + d * math.cos(a); a = g.uniform(-.6, .6) + .7; k = 1.35; R = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])
        for me in (hull, mst): obj(me, 'yacht', (x, y, LAKE + .02), (.10, 0, a)).scale = (k,) * 3
        for q in ([[.15, 0, 1.4], [-2.6, .35, 1.5], [.1, .1, 8.2]], [[.35, 0, 1.0], [2.9, .25, .9], [.25, .05, 7.0]]): v_ = np.array(q) @ R.T * k + [x, y, LAKE]; sl.add(np.r_[v_, v_[:1]], [[0, 1, 2, 0]], col=np.tile((np.array([250, 250, 246]) / 255) ** 2.2, (4, 1)))
    o = sl.out('s'); obj(mesh('sails2', o['s_v'], o['s_f'], None, None, mat('sail')))


PAINT = dict(c_white=(.92, .93, .95), c_blue=(.02, .12, .68), c_grey=(.16, .19, .23), c_silver=(.52, .57, .64), soulred=(.6, .02, .02))
def clear():
    """Nothing grows on the tracks, the platforms or the lawn of the bath."""
    d = npz('rail'); rail = cKDTree(np.concatenate([d[f'l{i}'][:, :2] for i in range(int(d['n']))])); SC.RS = dict(RS)
    for k in ('trees', 'shrubs'): a = SC.RS[k]; q = rail.query(a[:, :2])[0]; pl = (a[:, 1] > 368) & (a[:, 1] < 534) & (q < 7.5); SC.RS[k] = a[(q > (3.6 if k == 'trees' else 2.9)) & ~pl & (np.hypot(a[:, 0] - 610, a[:, 1] + 74) > 9)]
    A = npz('alte'); t = cKDTree(A['P'])                    # nor on Alte Landstrasse, and the view stays open
    for k in ('trees', 'shrubs'): a = SC.RS[k]; d, i = t.query(a[:, :2]); r = ((a[:, :2] - A['P'][i]) * A['N'][i]).sum(1); s = A['S'][i]; SC.RS[k] = a[~((s > 42) & (s < 398) & (d < 40) & (((r > (-10.5 if k == 'trees' else -6.5)) & (r < 4.3)) | ((np.abs(s - 121.5) < 3.4) & (np.abs(r - 6.6) < 4.2)) | ((s > 60) & (s < 185) & (r < 0) & (d < 14))))]

    if 'ten' in NAMES:                                      # the lawn round the court, and the view from it over the lake to the Alps
        from geo_tennis import AT, AX, AY, HX, HY
        for k in ('trees', 'shrubs'): a = SC.RS[k]; d = a[:, :2] - AT; u, v = d @ AX, d @ AY; r = a[:, 4] if k == 'trees' else 1.; w = np.degrees(np.arctan2(v + 2.4, u + 12.6)); SC.RS[k] = a[~((np.abs(u) < HX + 1.2 + r) & (np.abs(v) < HY + 1. + r) | (u > 8) & (np.hypot(u, v) < 150) & (w > -20) & (w < 42) | (u > 60) & (np.hypot(u, v) < 420) & (w > -7) & (w < 42))]


def unpier():
    """One pier of the viaduct was set on the track itself; no train could pass."""
    import bmesh
    b = bmesh.new(); me = bpy.data.objects['viaduct'].data; b.from_mesh(me); bmesh.ops.delete(b, geom=[v for v in b.verts if math.hypot(v.co.x - 250., v.co.y - 167.8) < .75 and v.co.z < 31.2], context='VERTS'); b.to_mesh(me); b.free()


class Pov:
    def __init__(s):
        for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
        s.sc = sc = device(1, G.W_, G.H_); sky(sc); clear(); MT.water = lambda: mat('sea'); town(); unpier(); plants(); furniture(); rails(); places(); panorama(); weld(('folk_rail', 'folk_bath')); s.bike = Bike(); s.parts = rigs(); c = bpy.data.cameras.new('eye'); c.type = 'PANO'; c.panorama_type = 'FISHEYE_EQUISOLID'; c.sensor_width = 36; c.fisheye_lens = LENS_K / 2 / 1920 * 36; c.fisheye_fov = math.pi; c.clip_start = .03; c.clip_end = 2e5; s.cam = obj(c, 'eye'); sc.camera = s.cam; drive(s.cam, F3, TR['eye'].reshape(-1, 3), TR['R'].reshape(-1, 3, 3)); sc.frame_start, sc.frame_end = 0, NF - 1
    def set(s, i):
        k = NAMES[SHOT[i]]; on = k.startswith('bike'); s.bike.show(i); s.cam.data.sensor_width = 36 / float(TR['foc'][i]); bpy.data.objects['sun'].rotation_quaternion = Vector(TR['sun'][i]).to_track_quat('Z', 'Y')
        for o in (s.bike.root, *s.bike.root.children_recursive): o.hide_render = not on
        for r, ps in s.parts.items():
            for o in ps: o.hide_render = not TR['rig_on'][RIG[r]][i] or (k == 'leap' and o.name in ('boat_boathand', 'boat_boatarm'))
        for n, w in (('folk_rail', ('cab', 'cabx', 'trn')), ('folk_bath', ('boat', 'boatx', 'run', 'leap'))): bpy.data.objects[n].hide_render = k not in w
        for n in ('alps', 'vista'):                          # by the lake the mountains stand taller still: the lens is a wide one there
            for o in [o for o in bpy.data.objects if o.name.startswith(n)]: o.scale[2] = 2.5 if k in ('ten', 'tep') else 1.
        s.sc.frame_set(i)


if __name__ == '__main__': import sys; a = sys.argv; SC.load = G.load; G.run(Pov, a[1], G.order(*map(int, a[2:5])) if len(a) > 4 else G.order(0, NF - 1, 0), os.environ['TRACK'] + '_mats.json')
