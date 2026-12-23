"""All shaders. The only pictures used are swisstopo's aerial image under the grass and the rider's own computer screen."""
from bl import *


def asphalt(zebra):
    m, t = material('asphalt')
    if not t: return m
    uv = t.uv(); x, y, _ = t.sep(uv); P = t.pos(); big, mid, grit = t.noise(P, .35, 2), t.noise(P, 2.6, 2, .6), t.noise(P, 210, 1, .7); ax = t.m('ABSOLUTE', x)
    a = t.mix(t.rng(big, .3, .7), (.062, .061, .062), (.098, .095, .091)); a = t.mix(t.rng(mid, .45, .75, 0, .5), a, (.122, .116, .107))
    w = t.m('ABSOLUTE', t.m('SUBTRACT', ax, 1.55)); a = t.mix(t.rng(t.m('ABSOLUTE', t.m('SUBTRACT', w, .72)), 0, .35, .30, 0, True), a, (.054, .053, .055)); a = t.mix(t.rng(grit, .35, .68), t.hsv(a, v=.5), t.hsv(a, v=1.6))      # polished wheel tracks, aggregate
    pt = t.n('ShaderNodeTexWhiteNoise', {0: t.comb(t.m('FLOOR', t.m('DIVIDE', x, 1.7)), t.m('FLOOR', t.m('DIVIDE', y, 11.)))}, noise_dimensions='2D').outputs[0]; a = t.mix(t.m('MULTIPLY', t.m('GREATER_THAN', pt, .84), .5), a, (.040, .039, .041))      # trench repairs
    cr = t.n('ShaderNodeTexVoronoi', {'Vector': t.n('ShaderNodeVectorMath', {0: uv, 1: t.scl(t.n('ShaderNodeTexNoise', {'Vector': uv, 'Scale': 1.1, 'Detail': 2}).outputs[1], (1.4, 1.4, 0))}, operation='ADD').outputs[0], 'Scale': .34}, feature='DISTANCE_TO_EDGE').outputs[0]; ck = t.m('MULTIPLY', t.rng(cr, .004, .012, 1, 0), t.rng(big, .46, .60)); a = t.mix(t.m('MULTIPLY', ck, .75), a, (.018, .018, .020))
    a = t.mix(t.m('MULTIPLY', t.rng(ax, 2.35, 3.2, 0, .5, True), t.rng(mid, .35, .6)), a, (.12, .10, .075)); wear = t.rng(t.noise(P, 26, 2, .7), .34, .48)
    main = t.m('MULTIPLY', t.m('GREATER_THAN', y, 380), t.m('LESS_THAN', y, 1384)); dash = t.m('MULTIPLY', t.m('LESS_THAN', ax, .065), t.m('LESS_THAN', t.m('FLOORED_MODULO', y, 6.), 3.0)); a = t.mix(t.m('MULTIPLY', t.m('MULTIPLY', dash, main), t.m('MULTIPLY', wear, .9)), a, (.62, .62, .60))
    for q in zebra: b = t.m('MULTIPLY', t.m('LESS_THAN', t.m('ABSOLUTE', t.m('SUBTRACT', y, float(q))), 2.0), t.m('LESS_THAN', t.m('FLOORED_MODULO', t.m('ADD', x, .25), 1.0), .5)); a = t.mix(t.m('MULTIPLY', b, t.m('MULTIPLY', wear, .92)), a, (.70, .44, .022))
    t.end(t.pbr(a, t.rng(grit, .3, .7, .60, .86), t.bump(grit, .004, .6), .4)); return m


def stone():
    """Kerb (1), pavement (2), gravel (3), concrete (4), rubble wall (5)."""
    m, t = material('stone')
    if not t: return m
    x, y, _ = t.sep(t.uv()); P = t.pos(); part = t.attr('part'); mid, grit = t.noise(P, 2.6, 2, .6), t.noise(P, 190, 1, .7); g = t.mix(t.m('LESS_THAN', t.m('FLOORED_MODULO', y, 1.), .012), t.mix(grit, (.19, .183, .17), (.36, .35, .33)), (.05, .05, .05)); pv = t.mix(t.rng(mid, .3, .7), (.105, .100, .096), (.160, .154, .145)); pv = t.mix(t.rng(grit, .3, .7), t.hsv(pv, v=.6), t.hsv(pv, v=1.4)); dirt = t.mix(t.rng(grit, .3, .7), (.13, .115, .09), (.30, .27, .225))
    st = t.noise(t.scl(P, (3, 3, .35)), 1.4, 2, .65); cn = t.mix(t.rng(mid, .3, .7), (.25, .243, .225), (.39, .38, .355)); cn = t.mix(t.m('MULTIPLY', t.rng(st, .5, .72), .55), cn, (.11, .106, .096))
    V = t.scl(P, (1, 1, 1.9)); vo = t.n('ShaderNodeTexVoronoi', {'Vector': V, 'Scale': 2.7}); ed = t.n('ShaderNodeTexVoronoi', {'Vector': V, 'Scale': 2.7}, feature='DISTANCE_TO_EDGE').outputs[0]; rb = t.mix(t.sep(vo.outputs[1])[0], (.17, .155, .13), (.37, .345, .30)); rb = t.mix(t.rng(mid, .45, .75, 0, .6), rb, (.075, .085, .045)); rb = t.mix(t.rng(ed, .015, .05), (.055, .052, .045), rb); c = pv
    for k, q in ((1., g), (3., dirt), (4., cn), (5., rb)): c = t.mix(t.m('COMPARE', part, k, .5), c, q)
    h = t.mix(t.m('COMPARE', part, 5., .5), t.m('MULTIPLY', grit, .06), t.rng(ed, 0, .12)); t.end(t.pbr(c, .82, t.bump(h, .05, .8), .35)); return m


def ground():
    m, t = material('ground')
    if not t: return m
    P = t.pos(); g = t.attr('g'); n1, n2 = t.noise(P, .9, 2, .6), t.noise(P, 34, 2, .7); im = t.img(f'{GEO}/ground.png', t.uv()); nz = t.sep(t.n('ShaderNodeNewGeometry').outputs['Normal'])[2]
    gr = t.mix(t.rng(n1, .3, .7), (.052, .088, .017), (.092, .118, .030)); gr = t.mix(t.rng(n2, .35, .7), t.hsv(gr, v=.5), t.hsv(gr, .49, 1.05, 1.5)); gr = t.mix(.35, gr, im); so = t.mix(t.rng(n2, .3, .7), (.085, .068, .045), (.17, .14, .10)); so = t.mix(.62, so, im)
    c = t.mix(t.rng(t.m('ADD', g, t.m('MULTIPLY', t.m('SUBTRACT', n2, .5), .6)), .35, .65), so, gr); br = t.n('ShaderNodeTexVoronoi', {'Vector': t.scl(P, (1, 1, 1.7)), 'Scale': 2.3}, feature='DISTANCE_TO_EDGE').outputs[0]; st = t.mix(t.rng(br, .0, .05), (.05, .055, .04), t.mix(n2, (.17, .16, .14), (.34, .32, .28))); c = t.mix(t.rng(nz, .80, .72), c, st)
    t.end(t.pbr(c, .92, t.bump(n2, .03, .7), .15)); return m


def wall():
    m, t = material('wall')
    if not t: return m
    P = t.pos(); u, v, _ = t.sep(t.uv()); c = t.attr('col', True); n = t.noise(P, .5, 2); f = t.noise(P, 55, 1, .6); s = t.noise(t.comb(t.m('MULTIPLY', u, 2.2), t.m('MULTIPLY', v, .22), t.attr('seed')), 1.5, 2, .65); c = t.hsv(c, .5, 1, t.rng(n, .3, .7, .84, 1.04)); c = t.mix(t.m('MULTIPLY', t.rng(s, .55, .78), .20), c, t.hsv(c, .5, .8, .42)); c = t.mix(t.rng(v, .55, .15, 0, .55), c, (.24, .23, .21))
    sd = t.attr('seed'); pu = t.m('ADD', 2.4, t.m('MULTIPLY', sd, 1.2)); fu, fv = t.m('ABSOLUTE', t.m('SUBTRACT', t.m('FRACT', t.m('DIVIDE', u, pu)), .5)), t.m('ABSOLUTE', t.m('SUBTRACT', t.m('FRACT', t.m('DIVIDE', t.m('SUBTRACT', v, .3), 2.75)), .5)); win = t.m('MULTIPLY', t.m('MULTIPLY', t.m('LESS_THAN', fu, .20), t.m('LESS_THAN', fv, .25)), t.m('MULTIPLY', t.attr('far'), t.m('GREATER_THAN', v, .5)))
    t.end(t.pbr(t.mix(win, c, (.035, .042, .050)), t.rng(win, 0, 1, .9, .12), t.bump(f, .004, .5), .3)); return m


def roof():
    m, t = material('roof')
    if not t: return m
    u, v, _ = t.sep(t.uv()); k = t.attr('kind'); c = t.attr('col', True); row = t.m('FRACT', t.m('MULTIPLY', v, 3.0)); r0 = t.m('FLOOR', t.m('MULTIPLY', v, 3.0)); col = t.m('MULTIPLY', u, 4.6); cid = t.m('FLOOR', col); wave = t.m('ABSOLUTE', t.m('SINE', t.m('MULTIPLY', col, math.pi))); rn = t.n('ShaderNodeTexWhiteNoise', {0: t.comb(cid, r0)}, noise_dimensions='2D').outputs[0]
    P = t.pos(); a = t.hsv(c, t.rng(rn, 0, 1, .488, .512), 1, t.rng(rn, 0, 1, .68, 1.28)); a = t.mix(t.rng(row, .84, 1., 0, .75), a, t.hsv(a, v=.25)); a = t.mix(t.m('MULTIPLY', t.rng(t.noise(P, 1.1, 4, .65), .50, .70), .55), a, (.075, .080, .045)); zz = t.m('FRACT', t.m('ADD', t.m('MULTIPLY', r0, .125), t.m('MULTIPLY', t.m('ABSOLUTE', t.m('SUBTRACT', t.m('FRACT', t.m('MULTIPLY', cid, .0625)), .5)), 2.))); gl = t.ramp(zz, [(0, (.20, .030, .018)), (.50, (.62, .33, .035)), (.64, (.020, .016, .014)), (.76, (.62, .33, .035)), (.88, (.20, .030, .018))], 'CONSTANT'); gl = t.hsv(gl, .5, 1, t.rng(rn, 0, 1, .7, 1.25)); a = t.mix(t.attr('pat'), a, gl)      # the glazed zigzag roof by the school bend
    fl = t.mix(t.noise(P, 40, 2), (.16, .155, .145), (.36, .345, .32)); fl = t.mix(.4, fl, c); fa = (.17, .13, .10, 1)
    c = t.mix(t.m('COMPARE', k, 1., .5), a, fl); c = t.mix(t.m('COMPARE', k, 2., .5), c, fa); h = t.m('MULTIPLY', t.m('ADD', t.m('MULTIPLY', wave, .6), row), t.m('COMPARE', k, 0., .5)); t.end(t.pbr(c, .78, t.bump(h, .035, .8), .35)); return m


def paint(name, rough=.55, louvre=False, attr='col', spec=.4):
    m, t = material(name)
    if not t: return m
    P = t.pos(); c = t.attr(attr, True); c = t.hsv(c, .5, 1, t.rng(t.noise(P, 3., 3), .3, .7, .82, 1.1)); b = None
    if louvre: v = t.sep(t.uv())[1]; f = t.m('FRACT', t.m('MULTIPLY', v, 17.)); k = t.attr('lv'); c = t.mix(t.m('MULTIPLY', t.rng(f, .75, 1., 0, .8), k), c, (.005, .005, .005)); b = t.bump(t.m('MULTIPLY', f, k), .02, .8)
    t.end(t.pbr(c, rough, b, spec)); return m


def glass():
    m, t = material('glass')
    if not t: return m
    r = t.attr('r'); u, v, _ = t.sep(t.uv()); cur = t.m('MULTIPLY', t.m('GREATER_THAN', r, .45), t.rng(t.m('SINE', t.m('MULTIPLY', u, 48.)), -1, 1, .35, 1)); c = t.mix(cur, (.012, .014, .016), (.34, .32, .28)); P = t.pos(); t.end(t.pbr(c, .03, t.bump(t.noise(P, .9, 1), .02, .25), .9)); return m


FOL = {}
def leaves(name, stops, trans=.42, rough=.5, val=1.):
    m, t = material(name)
    if not t: return m
    r, c = t.rand(), t.attr('c'); a = t.ramp(t.m('ADD', r, t.m('MULTIPLY', t.m('SUBTRACT', c, .5), .22)), stops); a = t.hsv(a, t.rng(c, 0, 1, .485, .515), 1.05, t.rng(t.m('FRACT', t.m('MULTIPLY', c, 7.7)), 0, 1, .62 * val, 1.32 * val)); p = t.pbr(a, rough, None, .35); tl = t.n('ShaderNodeBsdfTranslucent', {0: t.hsv(a, .492, 1.12, 1.7)}); t.end(t.n('ShaderNodeMixShader', {0: trans, 1: p, 2: tl})); return m


GREEN = (.055, .100, .016); OLIVE = (.120, .135, .020); GOLD = (.40, .225, .020); AMBER = (.42, .13, .012); RUST = (.23, .055, .012); DEEP = (.018, .042, .014)
def broad(): return leaves('broad', [(0, GREEN), (.30, OLIVE), (.52, (.24, .20, .022)), (.68, GOLD), (.86, AMBER), (1, RUST)])
def needle(): return leaves('needle', [(0, DEEP), (.6, (.026, .055, .018)), (1, (.040, .070, .020))], .12, .55)
def hedge(): return leaves('hedge', [(0, (.022, .050, .012)), (.55, GREEN), (.80, OLIVE), (.92, (.26, .10, .015)), (1, (.30, .04, .012))], .30, .42)
def blade(): return leaves('blade', [(0, (.050, .092, .016)), (.7, (.082, .120, .024)), (1, (.17, .16, .05))], .45, .45)
def fallen(): return leaves('fallen', [(0, GOLD), (.4, AMBER), (.7, RUST), (1, (.12, .06, .025))], .18, .6)


def plain(name, col, rough=.5, metal=0., spec=.4, coat=0., bumpy=0., scale=300.):
    m, t = material(name)
    if not t: return m
    b = t.bump(t.noise(t.n('ShaderNodeTexCoord').outputs['Object'], scale, 2), bumpy, .8) if bumpy else None; t.end(t.pbr(col, rough, b, spec, metal, **({'Coat Weight': coat, 'Coat Roughness': .04} if coat else {}))); return m


def carpaint(name, col):
    m, t = material(name)
    if not t: return m
    t.end(t.pbr(t.hsv(t.mix(1., t.attr('col', True), col, 'MULTIPLY')), .34, None, .5, .15, **{'Coat Weight': 1., 'Coat Roughness': .03})); return m


def bark():
    m, t = material('bark')
    if not t: return m
    P = t.n('ShaderNodeTexCoord').outputs['Object']; n = t.noise(t.scl(P, (60, 60, 9)), 2., 4, .65); t.end(t.pbr(t.mix(t.rng(n, .3, .7), (.035, .028, .021), (.155, .130, .100)), .95, t.bump(n, .004, 1.), .15)); return m


def glove():
    m, t = material('glove')
    if not t: return m
    o = t.n('ShaderNodeTexCoord').outputs['Object']; sk = t.attr('skin'); x, y, z = t.sep(o); f = t.noise(o, 900, 2); pores = t.noise(o, 420, 3, .6); cl = t.mix(t.rng(f, .35, .65), (.010, .012, .016), (.028, .032, .040)); band = t.m('MULTIPLY', t.rng(x, .462, .468), t.rng(x, .500, .494)); cl = t.mix(band, cl, (.045, .19, .55)); cf = t.rng(x, .436, .432); cl = t.mix(cf, cl, (.045, .19, .55))
    s = t.mix(t.rng(t.noise(o, 70, 3), .3, .7), (.46, .235, .150), (.58, .330, .225)); p = t.pbr(t.mix(sk, cl, s), t.rng(sk, 0, 1, .85, .48), t.bump(t.mix(sk, f, pores), .0006, .6), .35, 0., **{'Subsurface Weight': t.m('MULTIPLY', sk, .15), 'Subsurface Scale': .004}); t.end(p); return m


def sleeve():
    m, t = material('sleeve')
    if not t: return m
    d = t.sep(t.uv())[0]; o = t.n('ShaderNodeTexCoord').outputs['Object']; k = t.noise(o, 1100, 1); fold = t.noise(t.scl(o, (34, 12, 12)), 1., 3, .5, 1.2); c = t.mix(t.m('MULTIPLY', t.rng(d, .070, .072), t.rng(d, .098, .096)), (.020, .125, .46), (.75, .76, .78)); c = t.mix(t.m('MULTIPLY', t.rng(d, .078, .080), t.rng(d, .090, .088)), c, (.80, .53, .03)); t.end(t.pbr(c, .75, t.bump(k, .0008, .5, t.bump(fold, .010, .9)), .25, 0., **{'Sheen Weight': .3})); return m


def screen():
    m, t = material('screen')
    if not t: return m, None
    im = bpy.data.images.new('screen', 188, 320); n = t.n('ShaderNodeTexImage', {0: t.uv()}, image=im); t.end(t.n('ShaderNodeAddShader', {0: t.n('ShaderNodeEmission', {0: n.outputs[0], 1: .55}), 1: t.pbr(t.hsv(n.outputs[0], v=.5), .12, None, .4)})); return m, im


def water():
    m, t = material('water')
    if not t: return m
    P = t.pos(); d = t.n('ShaderNodeCameraData').outputs['View Distance']; a = t.noise(t.scl(P, (1, .55, 1)), .55, 3, .6); b = t.noise(P, 3.2, 3, .6); c = t.noise(P, .06, 2); k = t.rng(d, 10, 450, 1., .05); h = t.bump(a, .30, t.m('MULTIPLY', k, .55)); h = t.bump(b, .055, t.m('MULTIPLY', k, .6), h)
    t.end(t.pbr(t.mix(t.rng(c, .35, .65), (.012, .052, .060), (.018, .075, .078)), t.rng(d, 5, 500, .07, .34), h, .5, 0., **{'IOR': 1.33})); return m


def basin():
    m, t = material('basin')
    if not t: return m
    P = t.pos(); im = t.img(f'{GEO}/basin.png', t.uv()); w = t.m('GREATER_THAN', t.noise(P, .045, 3, .8), .63); t.end(t.pbr(t.hsv(im, .495, 1.05, .85), .95, None, .1)); return m


def alps():
    m, t = material('alps')
    if not t: return m
    P = t.pos(); a = t.m('ADD', t.attr('alt'), t.rng(t.noise(P, .0012, 6, .65), 0, 1, -420, 420)); nz = t.sep(t.n('ShaderNodeNewGeometry').outputs['Normal'])[2]; c = t.ramp(t.rng(a, 400, 3000), [(0, (.07, .10, .035)), (.35, (.030, .050, .022)), (.55, (.085, .095, .040)), (.66, (.20, .19, .175)), (.74, (.80, .83, .88))]); c = t.mix(t.rng(nz, .74, .60), c, (.17, .165, .16)); t.end(t.pbr(c, .95, None, .1)); return m


def train():
    m, t = material('train')
    if not t: return m
    u, z, _ = t.sep(t.uv()); c = t.ramp(t.rng(z, .5, 4.6), [(0, (.025, .030, .040)), (.12, (.72, .73, .74)), (.40, (.015, .060, .30)), (.50, (.72, .73, .74)), (.86, (.16, .17, .18))], 'CONSTANT'); dr = t.m('LESS_THAN', t.m('ABSOLUTE', t.m('SUBTRACT', t.m('ABSOLUTE', u), 8.6)), .75); c = t.mix(t.m('MULTIPLY', dr, t.m('LESS_THAN', z, 2.7)), c, (.55, .015, .012)); t.end(t.pbr(c, .3, None, .5, 0., **{'Coat Weight': .6})); return m
