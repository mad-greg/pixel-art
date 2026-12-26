"""What the five pairs of eyes need -> build/geo/pov.npz: a red kite, the cab of the S8, a varnished motorboat, a jumper's arms and legs, the Seebad with its
jetties and diving tower, the platforms, the stone tower with its clocks, and people. Colours are given as they look (0..255) and stored linear."""
from geo_props import blob, chain
import people as PE
from people import Fig
from common import *

O = {}; X, Y, Z = np.eye(3); lin = lambda *c: (np.array(c, float) / 255) ** 2.2
SKIN, DARK, WHITE, RED, BLUE, YEL, WOOD = (232, 184, 146), (44, 50, 62), (246, 248, 250), (214, 44, 40), (37, 99, 235), (250, 204, 60), (186, 134, 84)
def put(m, vf, col=None, uv=None, **a):
    v, f = vf[:2]; uv = vf[2] if len(vf) > 2 and uv is None else uv; n = len(v)
    if col is not None: a['col'] = np.tile(lin(*col), (n, 1))
    m.add(v, f, uv, **a)
def bx(m, lo, hi, col=None, o=(0, 0, 0), ax=X, ay=Y, az=Z, **a): put(m, (box(np.asarray(o, float), ax, ay, az, lo, hi), BOX_F), col, **a)
def hand(at, d, up, s=1.):
    """A closed hand at 'at', knuckles along d, back of the hand along up."""
    d, up = unit(d), unit(up); side = np.cross(up, d); at = np.asarray(at, float); q = lambda a, b, c: at + s * (d * a + side * b + up * c); c = [(q(-.05, 0, 0), q(.02, -.022, .01), .030 * s, .024 * s), (q(-.05, 0, 0), q(.02, .022, .01), .030 * s, .024 * s)]
    for i, b in enumerate((-.032, -.011, .011, .032)): c += [(q(.018, b, .012), q(.052, b, .004), .0115 * s, .0110 * s), (q(.052, b, .004), q(.050, b, -.030), .0110 * s, .0095 * s)]
    return c + [(q(-.035, .026, -.004), q(.016, .045, -.022), .0135 * s, .0110 * s)]
def limb(m, P, R, col, h=.006): put(m, blob(chain(P, R), h, .008), col)


# ---------------------------------------------------------------- the red kite; body: x ahead, y left, z up
def bird():
    for nm, y0, y1, c0, c1, fing in (('wing_in', 0., .40, .27, .25, 0), ('wing_out', -.08, .46, .262, .20, 6)):
        m = Mesh(); n, k = 17, 13; t = np.linspace(0, 1, n); u = np.linspace(0, 1, k); y = y0 + (y1 - y0) * t; ch = c0 + (c1 - c0) * t; lead = .03 * np.sin(np.pi * t) * (1 if nm == 'wing_in' else 0) - (0 if nm == 'wing_in' else .10 * t ** 1.6)
        P = np.stack([lead[:, None] + .05 - ch[:, None] * u[None], np.repeat(y[:, None], k, 1), .030 * np.sin(np.pi * u ** .6)[None] * np.ones((n, 1)) - (.02 * t ** 2)[:, None]], -1); i, j = np.mgrid[0:n - 1, 0:k - 1]; q = i * k + j; f = np.stack([q, q + 1, q + k + 1, q + k], -1).reshape(-1, 4); uv = np.stack(np.broadcast_arrays(u[None], t[:, None] + (1 if fing else 0)), -1).reshape(-1, 2)
        if fing: f = f[(i.ravel() < 10)]
        m.add(P.reshape(-1, 3), f, uv)
        for a in range(fing):                              # spread primaries
            g = a / (fing - 1); b = np.array([lead[10] + .045 - .15 * g - .02, y[10] - .01, .016 - .004 * a]); e = np.radians(68 - 62 * g); d = np.array([np.cos(e) * .9 - .25, np.sin(np.radians(90 - 8 * g)), .10]); d = unit([.22 - .52 * g, 1, .10 - .05 * g]); w = np.array([1, -d[0], 0]); L = .27 - .05 * abs(g - .3); s = np.linspace(0, 1, 6); wd = np.interp(s, [0, .3, .85, 1], [.026, .028, .017, .004]); Q = np.concatenate([b + d * (s * L)[:, None] + w * wd[:, None], b + d * (s * L)[:, None] - w * wd[:, None]]); r = np.arange(5)
            m.add(Q, np.stack([r, r + 1, r + 7, r + 6], -1), np.concatenate([np.stack([0 * s + .1, 2 + s], 1), np.stack([0 * s + .9, 2 + s], 1)]))
        O.update(m.out(nm))
    m = Mesh(); v, f = blob([([-.26, 0, -.02], [.02, 0, -.02], .055, .075), ([.02, 0, -.02], [.12, 0, .0], .07, .045)], .008, .02); m.add(v, f, np.stack([(v[:, 0] % .1) * 5, .5 + np.arctan2(v[:, 1], v[:, 2] + .02) / 6.3 * .98], 1)); O.update(m.out('torso'))
    m = Mesh(); v, f = blob([([-.02, 0, -.01], [.06, 0, .022], .047, .050), ([.06, 0, .022], [.10, 0, .018], .050, .036)], .004, .01); m.add(v, f, np.stack([v[:, 0] * 0 + .5, np.full(len(v), 3.5)], 1)); O.update(m.out('head'))
    m = Mesh(); put(m, blob(chain([[.122, 0, .004], [.150, 0, .000], [.166, 0, -.012], [.168, 0, -.026]], [.017, .013, .008, .003]), .002, .003), YEL)
    for s in (1, -1): put(m, blob([([.086, .031 * s, .024], [.090, .032 * s, .024], .0095, .0095)], .002, .002), YEL); put(m, blob([([.0885, .0365 * s, .0245], [.0905, .037 * s, .0245], .0058, .0058)], .0015, .002), (20, 20, 24))
    O.update(m.out('beak'))


# ---------------------------------------------------------------- the cab; origin at the driver's eye
def cab():
    m = Mesh(); G, D, L = (74, 82, 94), (46, 52, 62), (112, 122, 136)
    for s in (1, -1):
        bx(m, (-.05, -.07, -1.2), (.05, .07, 1.), G, (.92, 1.05 * s, 0), unit([.6, -.8 * s, 0]), unit([.8 * s, .6, 0]))      # corner post
        bx(m, (-1.2, -.02, -1.4), (.0, .02, -.38), G, (.80, 1.16 * s, 0)); bx(m, (-1.2, -.03, .50), (0, .03, 1.), G, (.80, 1.16 * s, 0)); bx(m, (-.70, -.03, -.4), (-.60, .03, .52), G, (.8, 1.16 * s, 0))
    bx(m, (.80, -1.1, .47), (1.0, 1.1, .9), G); bx(m, (.70, -1.1, .455), (.82, 1.1, .50), D)                                       # header with sun blind
    V = np.array([[.52, -1.1, -.50], [.52, 1.1, -.50], [.98, 1.1, -.355], [.98, -1.1, -.355]]); m.add(np.r_[V, V - [0, 0, .4]], BOX_F[:, ::-1], col=np.tile(lin(*D), (8, 1))); bx(m, (.95, -1.1, -.40), (1.02, 1.1, -.33), L)
    sl = unit([.46, 0, .145]); nn = unit([-.145, 0, .46])
    for y, w, c in ((.20, .13, (20, 26, 36)), (-.14, .13, (20, 26, 36)), (-.44, .10, (24, 30, 40))): bx(m, (-.075, -w - .012, 0), (.095, w + .012, .012), L, (.80, y, -.408), sl, Y, nn); bx(m, (-.063, -w, .012), (.083, w, .014), c, (.80, y, -.408), sl, Y, nn)
    g = np.random.default_rng(4)
    for i in range(26): y, x = -.62 - .035 * (i % 9), .62 + .055 * (i // 9); bx(m, (-.010, -.010, 0), (.010, .010, .012), [(214, 44, 40), (250, 204, 60), (90, 200, 120), (230, 234, 240), (60, 120, 230)][g.integers(0, 5)], (x, y, -.468 + (x - .52) * .315), sl, Y, nn)
    a = np.linspace(-.5, np.pi + .5, 26); c0 = np.array([.80, .20, -.392])                                                        # speed dial on the left screen, bar on the right one
    for i, t in enumerate(a): p = c0 + Y * np.cos(t) * .060 + sl * (np.sin(t) * .050 - .012) + nn * .010; bx(m, (-.005, -.004, 0), (.005, .004, .002), (90, 220, 130) if i > 8 else (70, 84, 104), p, sl, Y, nn)
    t = 1.15; bx(m, (0, -.003, 0), (.045, .003, .002), WHITE, c0 + nn * .012 - sl * .012, unit(sl * np.sin(t) + Y * np.cos(t)), unit(np.cross(nn, unit(sl * np.sin(t) + Y * np.cos(t)))), nn)
    for i in range(7): bx(m, (-.045 + i * .017, -.09, .014), (-.035 + i * .017, -.09 + [.17, .12, .15, .08, .16, .10, .13][i], .016), [(120, 200, 255), WHITE, (250, 204, 60)][i % 3], (.80, -.14, -.408), sl, Y, nn)
    v = tube([[.98, .05, -.34], [1.0, -.34, -.16], [1.0, -.62, .13]], .008, 6); put(m, v, (24, 28, 36)); v = tube([[1.0, -.36, -.25], [1.0, -.80, .40]], .009, 6); put(m, v, (24, 28, 36))                  # wiper
    for y, h in ((.52, .115), (-.02, .06)): bx(m, (-.02, -.05, 0), (.02, .05, .02), L, (.66, y, -.462), sl, Y, nn); put(m, tube([[.66, y, -.45], [.67, y, -.45 + h]], .012, 8, True), (30, 34, 42)); put(m, blob([([.67, y - .02, -.45 + h], [.67, y + .02, -.45 + h], .021, .021)], .004, .004), RED if h > .1 else (30, 34, 42))
    O.update(m.out('cab')); m, s = Fig(), Fig(); NAVY = (34, 58, 112); w1, w2 = np.array([.575, .530, -.292]), np.array([.545, -.375, -.402])
    PE.hand(m, w1, [.85, -.08, -.10], [.12, 0, 1], 1, [(34, 58, 34), (30, 60, 36), (28, 62, 38), (30, 62, 40)], ((.75, .62, -.35), (.92, .25, -.45), (.80, -.1, -.6)), .5); PE.hand(m, w2, [1, .16, .02], [-.05, 0, 1], -1, [(8, 26, 14), (24, 34, 20), (30, 38, 22), (34, 42, 24)], ((.7, .75, -.3), (.9, .45, -.35), (.95, .2, -.3)), .8)
    for w, q in ((w1, [.16, .62, -.64]), (w2, [.12, -.54, -.70])):
        q = np.array(q); d = unit(q - w); PE.forearm(m, w, w + d * .30, PE.TONES[0], 1.04); s.body(chain([w + d * .070, w + d * .20, q], [.043, .055, .070]), .005, .01, NAVY, 0., lambda v, c: c * (1 - .16 * (np.sin(((v - w) @ d) * 62 + v[:, 2] * 40) > .82))[:, None]); s.body([(w + d * .040, w + d * .072, .0385, .0400)], .003, .003, WHITE); [s.body([(w + d * z, w + d * (z + .006), .0452 + .05 * (z - .09), .0455 + .05 * (z - .09))], .003, .001, (236, 190, 84)) for z in (.095, .112)]; o = unit(np.cross(d, [0, 0, 1.])) * (1 if q[1] > 0 else -1); s.body([(w + d * .056 + np.cross(o, d) * .037, w + d * .056 + np.cross(o, d) * .038, .006, .006)], .002, .001, (214, 222, 232))
    O.update(m.out('cabhand')); O.update(s.out('cabarm'))


# ---------------------------------------------------------------- the boat; origin at the waterline under the driver's eyes
def boat():
    d, h, t = Mesh(), Mesh(), Mesh(); n, k = 26, 15; x = np.linspace(.95, 4.7, n); w = .98 * np.clip(1 - ((x - .95) / 3.78) ** 2.3, 0, 1) ** .72; e = np.linspace(-1, 1, k); zc = .80 + .16 * ((x - .95) / 3.75) ** 1.4
    P = np.stack([np.repeat(x[:, None], k, 1), w[:, None] * e[None], zc[:, None] + .07 * (1 - e[None] ** 2) * (w[:, None] / .98)], -1); i, j = np.mgrid[0:n - 1, 0:k - 1]; q = i * k + j; f = np.stack([q, q + k, q + k + 1, q + 1], -1).reshape(-1, 4); d.add(P.reshape(-1, 3), f, np.stack([P[..., 1].ravel() + 5, P[..., 0].ravel()], 1), a=np.zeros(n * k))
    for s in (1, -1):
        E = np.stack([x, s * w, zc], 1); put(t, tube(np.r_[E[:-1], [[4.72, 0, zc[-1]]]] + [0, 0, .012], .017, 8), (206, 212, 220)); low = E * [1, .82, 0] + [-.10, 0, .02]; mid = E * .62 + low * .38; r = np.arange(n - 1) * 2
        for a, b, c in ((E, mid, (178, 88, 44)), (mid, low, (244, 242, 236))): H = np.stack([a, b], 1).reshape(-1, 3); h.add(H, np.stack([r, r + 1, r + 3, r + 2], -1)[:, ::s], np.zeros((len(H), 2)), col=np.tile(lin(*c), (len(H), 1)))
        S = np.array([[.95, s * .98, .80], [-.6, s * 1.04, .78]]); bx(h, (-1.75, -.05, -.42), (0, .05, .02), (178, 88, 44), S[0]); bx(h, (-1.75, -.04, -.8), (0, .04, -.42), (244, 242, 236), S[0]); put(t, tube(S + [0, 0, .03], .016, 8), (206, 212, 220))
        put(t, tube([[.98, s * .0, 1.18], [.93, s * .55, 1.165], [.72, s * .90, 1.12], [.45, s * .97, 1.03], [.25, s * 1.0, .82]], .013, 8), (214, 220, 228)); put(t, tube([[1.12, s * .56, .86], [.93, s * .55, 1.165]], .010, 6), (214, 220, 228))
    put(t, tube([[1.18, 0, .87], [.98, 0, 1.18]], .012, 8), (214, 220, 228)); bx(t, (-.10, -.92, 0), (.02, .92, .05), (52, 58, 70), (.95, 0, .81)); bx(d, (-.06, -.94, -.30), (0, .94, .0), None, (.86, 0, .83), a=0.)
    for y in (-.38, -.18, .46): a = np.linspace(0, 2 * np.pi, 21); put(t, tube(np.stack([0 * a + .795, y + .052 * np.cos(a), .745 + .052 * np.sin(a)], 1), .008, 6), (214, 220, 228)); bx(t, (0, -.045, -.045), (.004, .045, .045), WHITE, (.788, y, .745)); bx(t, (-.004, -.003, 0), (0, .003, .04), RED, (.786, y, .745))
    a = np.linspace(0, 2 * np.pi, 41); up = unit([-.52, 0, .85]); c = np.array([.60, .10, .83]); W = lambda u, r=.20: c + r * (np.cos(u)[..., None] * Y + np.sin(u)[..., None] * up); wh = Mesh(); put(wh, tube(W(a) - c, .0155, 10), (240, 236, 224)); [put(wh, tube(np.stack([0 * c, W(np.array(u)) - c]), .009, 6), (214, 220, 228)) for u in (np.pi / 2, np.pi * 7 / 6, -np.pi / 6)]; put(wh, blob([([0, 0, 0], [.012, 0, .008], .034, .03)], .005, .005), (206, 212, 220)); O.update(wh.out('wheel')); O['wheel_c'], O['wheel_ax'] = c, unit(np.cross(Y, up))
    fw = unit([.8, 0, .4])
    H, A = Mesh(), Mesh()
    for u, s in ((2.45, -1), (.69, 1)):
        p = W(np.array(u)); q = np.array([.02, .10 + s * .46, .92]); put(H, blob(hand(p + np.array([-.015, 0, .012]), fw, [-.4, 0, .9]), .003, .005), SKIN); b = p + np.array([-.075, s * .012, .012]); limb(A, [b, b + (q - b) * .5, q], [.029, .040, .050], SKIN); limb(A, [q + (b - q) * .28, q], [.062, .072], WHITE)
    bx(h, (-1.6, -.98, -.05), (.86, .98, 0), (150, 112, 78), (0, 0, .16)); [bx(h, (-1.6, y - .012, 0), (.84, y + .012, .004), (96, 66, 44), (0, 0, .16)) for y in np.arange(-.9, .91, .15)]; bx(h, (-.03, -.94, -.7), (0, .94, 0), (112, 54, 30), (.86, 0, .80))
    O.update(H.out('boathand')); O.update(A.out('boatarm')); O.update(d.out('deck')); O.update(h.out('hull')); O.update(t.out('fit')); m = Mesh()                       # Swiss jack on the bow
    put(m, tube([[4.55, 0, .96], [4.50, 0, 1.42]], .009, 6), (214, 220, 228)); g = np.linspace(0, 1, 9); F = np.stack([np.stack([4.50 - .26 * g, .05 * np.sin(g * 7) * g + .42 * g, 0 * g + z], 1) for z in (1.10, 1.41)], 1).reshape(-1, 3); r = np.arange(8) * 2; m.add(F, np.stack([r, r + 1, r + 3, r + 2], -1), col=np.tile(lin(*RED), (18, 1)))
    for (a0, a1), (z0, z1) in (((.40, .60), (.18, .82)), ((.20, .80), (.40, .60))): g = np.array([a0, a1]); F = np.array([[4.50 - .26 * u - .006 * s, .05 * np.sin(u * 7) * u + .42 * u, 1.10 + .31 * z] for s in (1, -1) for u in g for z in (z0, z1)]); m.add(F, [[0, 1, 3, 2], [4, 5, 7, 6]], col=np.tile(lin(*WHITE), (8, 1)))
    O.update(m.out('jack'))


# ---------------------------------------------------------------- the jumper: forearm with hand from the elbow along x, leg from the hip
def jumper():
    sk = PE.TONES[0]
    # three hands that follow each other when the feet leave the jetty: loose as in running, half open, spread. The back of the hand is up (z), the thumb on the inside (y); the last one bends back a little
    for nm, curl, thumb, spread, bend, web in (('', [(24, 34, 20), (30, 42, 26), (34, 46, 28), (36, 48, 30)], ((.80, .46, -.38), (.90, .20, -.40), (.95, -.02, -.32)), .5, 4, ((.045, .036, -.016), (.072, .026, -.006))),
                                               ('half', [(12, 20, 12), (16, 24, 15), (20, 28, 17), (20, 28, 18)], ((.73, .62, -.28), (.84, .46, -.28), (.92, .26, -.22)), 1.2, 10, ((.044, .042, -.012), (.072, .030, -.004))),
                                               ('open', [(2, 9, 6), (4, 11, 8), (8, 14, 9), (6, 13, 10)], ((.68, .70, -.20), (.78, .60, -.17), (.88, .46, -.11)), 1.9, 17, ((.043, .046, -.010), (.072, .032, -.002)))):
        m = Fig(); m.body(chain([[-.02, 0, 0], [.06, .006, 0], [.13, .004, 0], [.21, 0, 0], [.262, 0, 0]], [.044, .0465, .0410, .0300, .0265]), .004, .012, sk, 1., lambda v, c: np.where((np.linalg.norm(v - [-.02, 0, -.045], axis=1) < .020)[:, None], PE.mix(sk, (214, 110, 90), .25), c))
        b = np.radians(bend); PE.hand(m, [.258, 0, 0], [np.cos(b), 0, np.sin(b)], [-np.sin(b), 0, np.cos(b)], -1, curl, thumb, spread, web=[web]); O.update(m.out('armr' + nm))
        # the watch is on the left wrist only
        m.body([([.207, 0, 0], [.226, 0, 0], .0372, .0362)], .003, .001, (34, 60, 120)); a = np.linspace(0, 2 * np.pi, 19)[:-1]; ring = lambda R, z, r: [([.2165 + R * np.cos(q), R * np.sin(q), z], [.2165 + R * np.cos(q + .36), R * np.sin(q + .36), z], r, r) for q in a]
        m.body(ring(.0165, .0385, .0046), .0014, .001, (206, 214, 224)); m.body(ring(.0125, .0395, .0034) + ring(.0080, .0395, .0034) + ring(.0035, .0395, .0034), .0014, .002, WHITE); m.body([([.2165, 0, .0430], [.2165 + x, y, .0430], .0013, .0010) for x, y in ((.0085, .003), (-.002, -.0065))], .0006, .0005, (30, 34, 46)); O.update(m.out('arm' + nm))
    m = Fig(); m.body(chain([[.0, 0, 0], [.14, 0, .010], [.30, 0, .004], [.44, 0, 0], [.66, 0, 0]], [.046, .055, .060, .070, .070]), .006, .02, sk, 1.); O.update(m.out('uparm'))
    kneecap = lambda v, c: np.where((np.linalg.norm(v - [.475, 0, .045], axis=1) < .030)[:, None], PE.mix(sk, (222, 116, 96), .24), np.where((np.abs(np.linalg.norm(v - [.468, 0, .040], axis=1) - .046) < .0025)[:, None] & (v[:, 2:] > -.02), PE.mix(sk, (170, 90, 70), .18), c))
    m = Fig(); m.body(chain([[.02, 0, 0], [.22, 0, -.012], [.40, 0, 0]], [.088, .080, .056]) + [([.43, 0, .004], [.455, 0, -.02], .053, .052), ([.455, 0, -.02], [.462, 0, -.14], .050, .053), ([.440, 0, -.13], [.462, 0, -.24], .048, .042), ([.462, 0, -.24], [.492, 0, -.40], .042, .032)], .005, .014, sk, 1., kneecap)
    m.body([([.485, 0, -.405], [.50, 0, -.44], .036, .034), ([.50, .006, -.445], [.60, .012, -.470], .036, .030), ([.50, -.006, -.445], [.60, -.014, -.472], .034, .028), ([.60, .010, -.470], [.655, .010, -.484], .034, .022)], .004, .012, sk, 1.)
    for i, (y, l, r_) in enumerate(((.030, .052, .0150), (.0095, .054, .0110), (-.0065, .048, .0104), (-.0210, .040, .0100), (-.0345, .030, .0096))): m.body([([.655 - i * .006, y, -.484], [.655 + l * .55 - i * .006, y * 1.06, -.484], r_, r_ * .96), ([.655 + l * .55 - i * .006, y * 1.06, -.484], [.655 + l - i * .006, y * 1.10, -.490], r_ * .98, r_ * .88)], .0028, .003, sk, 1.); m.body([([.655 + l - i * .006, y * 1.1 - r_ * .3, -.490 + r_ * .55], [.655 + l - i * .006, y * 1.1 + r_ * .3, -.490 + r_ * .55], r_ * .46, r_ * .46)], .0018, .001, PE.mix(sk, (255, 226, 218), .75), 1.)
    def trunks(v, c): a = np.degrees(np.arctan2(v[:, 1], v[:, 2])); w = (np.abs(np.abs(a) - 62) < 9) | (v[:, 0] > .300); g = (np.abs(np.abs(a) - 62) < 3.5) & (v[:, 0] < .300); return np.where(g[:, None], np.array([214., 44, 44]), np.where(w[:, None], np.array([248., 248, 250]), c * (1 - .16 * (np.sin(v[:, 0] * 46 + a * .06) > .90))[:, None]))
    m.body([([-.05, 0, 0], [.10, 0, 0], .108, .108), ([.10, 0, 0], [.285, 0, -.006], .108, .097)], .006, .012, (214, 44, 44), 0., trunks); O.update(m.out('leg'))


# ---------------------------------------------------------------- people, 1.75 m
CROWD, WAVERS, HAND = Fig(), [], np.random.default_rng(77)
GAIT = dict(run=[([.34, .11, .66], [.12, .11, .34]), ([-.10, -.10, .52], [-.46, -.10, .42])], leap=[([.40, .13, .86], [.34, .13, .44]), ([.28, -.13, .70], [-.06, -.13, .42])])
def folk(m, p, yaw, kind='stand', shirt=None, pants=(60, 72, 96), hair=None, h=1., fine=.013, moving=False, eyes=None):
    """Someone standing at p. Without a shirt: a bather. Everybody gets a face, hair and things of their own; moving: the waving forearm becomes a rig."""
    if eyes is not None: d_ = (np.arctan2(eyes[1] - p[1], eyes[0] - p[0]) - yaw + np.pi) % (2 * np.pi) - np.pi; yaw = yaw + .8 * d_          # whoever is looked at looks back
    g = HAND; c, s = np.cos(yaw), np.sin(yaw); M = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1.]]); fem = g.random() < .5; styles = ('long', 'bob', 'bun', 'pony') if fem else ('short', 'short', 'curly'); st = styles[g.integers(len(styles))]; hr = hair or list(PE.HAIRS)[g.choice(6, p=[.3, .22, .18, .1, .08, .12])]; q = Fig(); child = h < .97 and shirt is not None and fine < .013
    arms = dict(stand=[('stand', 'stand'), ('hips', 'stand'), ('phone', 'stand'), ('stand', 'hips')][g.integers(4)], wave=('wave', ('stand', 'hips')[g.integers(2)]), cheer=('cheer', 'cheer'), run=('run', 'run2'), leap=('leap', 'leap'))[kind]; a = dict(skin=g.choice(4, p=[.5, .28, .14, .08]), hair=hr, style=st, arms=arms, h=fine, gait=GAIT.get(kind), bold=1.5, turn=g.uniform(-.35, .35) if eyes is None else float(np.clip((np.arctan2(eyes[1] - p[1], eyes[0] - p[0]) - yaw + np.pi) % (2 * np.pi) - np.pi, -1.15, 1.15)), build=.90 if fem else 1.04, skip=('l',) if moving else ())
    if shirt is None: a.update(bare=not fem, top=pants, legs=pants, kind='trunks', shoes=None, hat='sun' if fem and g.random() < .3 else None)
    else:
        kd = ('dress', 'skirt', 'trousers', 'shorts')[g.integers(4)] if fem else ('trousers', 'trousers', 'shorts')[g.integers(3)]; a.update(top=shirt, legs=pants, kind=kd, sleeve='long' if g.random() < .3 else 'short', top2=(WHITE if max(shirt) - min(shirt) > 40 else (40, 80, 160)) if g.random() < .28 else None, pack=[(214, 60, 52), (40, 120, 110), (60, 66, 84)][g.integers(3)] if g.random() < .3 else None, shoes=[(240, 242, 246), (60, 50, 50), (214, 60, 52)][g.integers(3)], glasses=(30, 34, 46) if g.random() < .2 else None, beard=not fem and g.random() < .25, hat='cap' if not fem and g.random() < .18 else None)
    J = PE.person(q, **a)
    if moving: E, W = J['l']; w = Fig(); full = a.get('sleeve') == 'long'; PE.lower(w, E * 0, W - E, 1, PE.TONES[a['skin']], a['top'] if full else None, fine, 'wave'); w.v = [v * h for v in w.v]; O.update(w.out(f'wv{len(WAVERS)}')); WAVERS.append([*(M @ E * h + p), yaw])
    q.v = [v * h for v in q.v]; (m if isinstance(m, Fig) else CROWD).turned(q, M, np.asarray(p, float))


def crowds():
    """The people of the railway and those of the bath apart: no take sees both."""
    d = CROWD.out('q'); v, f = d['q_v'], d['q_f']; rail = v[f[:, 0], 1] > 60
    for k, on in (('folk_rail', rail), ('folk_bath', ~rail)):
        u, i = np.unique(f[on], return_inverse=True); O.update({f'{k}_v': v[u], f'{k}_f': i.reshape(-1, 4).astype(f.dtype), **{q.replace('q_', k + '_', 1): d[q][u] for q in d if q.startswith('q_a_')}})


def tail():
    """The forked tail of a kite, for those that are looked at: two fans of feathers, longest on the outside."""
    m = Mesh()
    for s in (1, -1):
        for i in range(6):
            u = i / 5; a0, a1 = np.radians(2 + 22 * u - 3.2), np.radians(2 + 22 * u + 3.2); L = .27 + .17 * u ** 1.5; r = [.0, .35, .62, .80, .93, 1.]; z = .006 * i
            for j in range(5):
                c = (212, 122, 66) if j % 2 == 0 else (176, 92, 52); c = (74, 50, 46) if j == 4 else c; P = [[-.20 - L * q * np.cos(b), s * (.012 + L * q * np.sin(b)), z] for q, b in ((r[j], a0), (r[j], a1), (r[j + 1], a1), (r[j + 1], a0))]; m.add(np.array(P), [[0, 1, 2, 3]], col=np.tile(lin(*c), (4, 1)))
    return m.out('tail')
O.update(tail())


# ---------------------------------------------------------------- places
JA, JB = np.array([608.6, -62.6]), np.array([645.2, -44.]); JU = unit(JB - JA); JZ = 6.82; SA, SB = np.array([612.7, -85.4]), np.array([631.2, -75.9]); RAFT = np.array([657.3, -66.2])
TW = np.array([[-291.6, -264.9], [-289.9, -257.6], [-282.3, -259.3], [-284., -266.6]]); TC = TW.mean(0); CLK = 131.9
def jetty(w, t, a, b, z, hw=1.15):
    u = unit(b - a); n = np.array([-u[1], u[0]]); L = np.linalg.norm(b - a); P = lambda s, o, h: np.r_[a + u * s + n * o, z + h]; w.add(np.array([P(0, -hw, 0), P(L, -hw, 0), P(L, hw, 0), P(0, hw, 0), P(0, -hw, -.16), P(L, -hw, -.16), P(L, hw, -.16), P(0, hw, -.16)]), [[0, 1, 2, 3], [4, 5, 1, 0], [5, 6, 2, 1], [7, 4, 0, 3], [6, 7, 3, 2]], np.array([[0, -hw + 5], [L, -hw + 5], [L, hw + 5], [0, hw + 5]] * 2)[:, ::1], a=1.)
    for s in np.arange(1.2, L, 4.2):
        for o in (-hw + .1, hw - .1): put(t, tube([P(s, o, -2.6), P(s, o, .32)], .10, 9, True), (118, 88, 58))
    return P, L
def places():
    w, t = Mesh(), Mesh(); g = np.random.default_rng(9); P, L = jetty(w, t, JA, JB, JZ); Q, M = jetty(w, t, SA, SB, JZ); chrome = (214, 220, 228); jetty(w, t, np.array([585.2, -40.4]), np.array([629.5, -28.]), 6.7)
    for F, s in ((P, L), (Q, M)):                          # ladders at the tips
        for o in (-.28, .28): put(t, tube([F(s - .05, o, .9), F(s + .16, o, .95), F(s + .2, o, .4), F(s + .2, o, -1.8)], .022, 7), chrome)
        for h in (-.3, -.6, -.9): put(t, tube([F(s + .2, -.28, h), F(s + .2, .28, h)], .018, 6), chrome)
    s0 = M - 3.2                                           # the diving tower on the short jetty, boards at 1 and 3 metres
    for o in (-.55, .55):
        for s in (s0 - .5, s0 + .9): put(t, tube([Q(s, o, 0), Q(s, o, 3.0)], .05, 9), WHITE)
        put(t, tube([Q(s0 - .7, o, 3.0), Q(s0 - .7, o, 4.0), Q(s0 + 1.2, o, 4.0), Q(s0 + 1.2, o, 3.0)], .028, 7), WHITE); put(t, tube([Q(s0 - .75, o * .5, 0), Q(s0 - .75, o * .5, 3.7)], .024, 7), chrome)
    for h in np.arange(.3, 3., .3): put(t, tube([Q(s0 - .75, -.28, h), Q(s0 - .75, .28, h)], .018, 6), chrome)
    for lo, hi, h in ((-.7, 3.0, 3.0), (.9, 3.4, 1.05)): u = unit(SB - SA); bx(t, (lo, -.55 if h > 2 else -.25, 0), (hi, .55 if h > 2 else .25, .07), (70, 150, 210), Q(s0, 0, h), np.r_[u, 0], np.r_[-u[1], u[0], 0])
    bx(w, (-1.9, -1.9, 0), (1.9, 1.9, .30), None, (*RAFT, LAKE + .03), a=1.); bu = np.array([[638, -24], [650, -34], [660, -46], [664, -58], [660, -72], [652, -85], [640, -96]], float); B, _ = resample(bu, 2.6)
    for i, p in enumerate(B): put(t, blob([([*p, LAKE + .08], [*p, LAKE + .14], .17, .15)], .05, .02), RED if i % 2 else WHITE)
    sw = [(218, 60, 52), (37, 99, 235), (250, 204, 60), (40, 150, 110), (236, 130, 60)]; yj = np.arctan2(JU[1], JU[0])
    folk(t, Q(s0 + 1.6, 0, 3.07), yj + .3, 'cheer', pants=sw[1]); folk(t, Q(s0 - 4, .4, 0), yj + .6, 'wave', pants=sw[2]); folk(t, Q(s0 - 6.5, -.5, 0), yj + 1.2, 'stand', pants=sw[4], hair='blond'); folk(t, P(L - 19.5, 1.35 - .5, 0), yj - 1.2, 'cheer', pants=sw[3], eyes=P(L - 30., 0, 0)); folk(t, P(L - 9., -.72, 0), yj + 1.4, 'wave', pants=sw[0], hair='brown', fine=.009, moving=True, eyes=P(L - 18., 0, 0)); folk(t, [*(RAFT + [.6, .5]), LAKE + .33], yj + 2.6, 'cheer', pants=sw[1]); folk(t, [*(RAFT - [.8, .4]), LAKE + .33], yj + 2.9, 'wave', pants=sw[2], hair='red', moving=True)
    for i in range(9): p = np.array([595.5, -92]) + g.uniform(-9, 9, 2); folk(t, [*p, 6.75], g.uniform(0, 6.3), 'stand', pants=sw[i % 5])
    pool = np.array([[585.9, -89.9], [577.1, -73.4], [592.5, -64.1], [603.6, -80.7]]); v = np.c_[pool, np.full(4, 6.98)]; t.add(v, [[0, 3, 2, 1]], col=np.tile(lin(64, 176, 214), (4, 1)))
    for a, b in zip(pool, np.roll(pool, -1, 0)): u = unit(b - a); bx(t, (0, -.4, -.4), (np.linalg.norm(b - a), .4, .1), (232, 236, 240), (*a, 6.98), np.r_[u, 0], np.r_[-u[1], u[0], 0])
    rr = np.load(f'{GEO}/rasters.npz'); rp = lambda s, o: np.array([np.interp(s, rr['r_S'], rr['r_C'][:, j]) + o * np.interp(s, rr['r_S'], rr['r_N'][:, j]) for j in (0, 1)] + [np.interp(s, rr['r_S'], rr['r_Z'])])          # children waving at the trains from the viaduct
    for j, (s_, kd, c_) in enumerate(((1139.5, 'cheer', sw[0]), (1141.2, 'wave', sw[2]), (1143.6, 'cheer', sw[1]), (1149., 'wave', sw[3]))): o_ = -(np.interp(s_, rr['r_S'], rr['r_half']) + 1.35); folk(t, rp(s_, o_) + [0, 0, .12], np.pi / 2 + .15 * j, kd, shirt=c_, h=.82, fine=.011, moving=True)
    # the platforms and their people
    d = np.load(f'{GEO}/rail.npz'); A = d['l0'][:, :3]; Bk = d['l13'][:, :3]; cols = [(214, 44, 40), (37, 99, 235), (250, 204, 60), (90, 100, 116), (246, 248, 250), (40, 150, 110)]
    for R, sg in ((A, 1), (Bk, -1)):
        k = (R[:, 1] > 372) & (R[:, 1] < 530); R = R[k][::4]; dr = unit(np.gradient(R[:, :2], axis=0)); n = np.stack([dr[:, 1], -dr[:, 0]], 1) * sg; e = [np.c_[R[:, :2] + n * o, R[:, 2] + h] for o, h in ((1.68, -.6), (1.68, .52), (1.98, .521), (5.4, .55), (5.4, -.8))]; m_ = len(R)
        for a, b, c in ((0, 1, (150, 156, 166)), (1, 2, WHITE), (2, 3, (172, 178, 188)), (3, 4, (150, 156, 166))): V = np.stack([e[a], e[b]], 1).reshape(-1, 3); r = np.arange(m_ - 1) * 2; t.add(V, np.stack([r, r + 1, r + 3, r + 2], -1)[:, ::-sg], col=np.tile(lin(*c), (len(V), 1)))
        for q in range(3, m_ - 3, 3):
            p = e[2][q] + np.r_[n[q] * g.uniform(.5, 2.2), 0] + np.r_[dr[q] * g.uniform(-4, 4), 0]
            who = Fig() if np.hypot(*(p[:2] - [180., 453.])) < 9 else t                   # nobody stands between the viewer and the train coming in
            near = 425 < p[1] < 505; kd = ['stand', 'stand', 'wave'][g.integers(0, 3)] if g.random() < .85 else None
            if kd: folk(who, p, np.arctan2(-n[q][1], -n[q][0]) + g.normal(0, .5), kd, cols[g.integers(0, 6)], [(50, 60, 84), (90, 80, 70), (40, 44, 52)][g.integers(0, 3)], h=g.uniform(.92, 1.06), fine=.012 if near else .022, moving=near and who is t and kd == 'wave', eyes=(180., 446.) if near else None)
        for q in range(4, m_, 9):
            p = e[3][q] - np.r_[n[q] * .7, 0]; u = np.r_[dr[q], 0]; put(t, tube([p, p + [0, 0, 5.2]], .06, 8), (120, 130, 142)); bx(t, (-1.4, -.05, 2.7), (1.4, .05, 3.25), (28, 72, 168), p, u, np.r_[n[q], 0]); [bx(t, (x, -.07, 2.90), (x + .17, .07, 3.08), WHITE, p, u, np.r_[n[q], 0]) for x in np.arange(-1.1, 1., .27)]
        for q in (9, 27): bx(t, (-7, -1.4, 3.1), (7, 1.6, 3.28), (96, 106, 120), e[3][min(q, m_ - 1)] - np.r_[n[min(q, m_ - 1)] * 1.4, 0], np.r_[dr[min(q, m_ - 1)], 0], np.r_[n[min(q, m_ - 1)], 0])
    # the church tower in its rubble stone, a clock on every side, the weathercock
    s = Mesh(); gold = (250, 204, 70)
    for a, b in zip(TW, np.roll(TW, -1, 0)):
        u = unit(b - a); n = np.array([u[1], -u[0]]); n = n if n @ ((a + b) / 2 - TC) > 0 else -n; W_ = np.linalg.norm(b - a); a, b = a - u * .07 + n * .07, b + u * .07 + n * .07; V = np.array([[*a, 108.], [*b, 108.], [*b, 136.2], [*a, 136.2]]); f = [[0, 1, 2, 3]] if np.cross(np.r_[u, 0], Z)[:2] @ n > 0 else [[3, 2, 1, 0]]; s.add(V, f, np.array([[0, 0], [0, W_], [0, W_], [0, 0]]), part=np.full(4, 5.))
        c = np.r_[(a + b) / 2 + n * .05, CLK]; U, N3 = np.r_[u, 0], np.r_[n, 0]; U = U if np.cross(Z, N3) @ U > 0 else -U; an = np.linspace(0, 2 * np.pi, 41)[:-1]; ring = lambda r, h: c + N3 * h + r * (np.cos(an)[:, None] * U + np.sin(an)[:, None] * Z); i = np.arange(40)
        for r, h, col in ((1.75, .02, gold), (1.62, .05, (34, 36, 44))): t.add(np.r_[ring(r, h), [c + N3 * h]], np.stack([i, (i + 1) % 40, np.full(40, 40), i], -1), col=np.tile(lin(*col), (41, 1)))
        for j in range(12): q = j / 12 * 2 * np.pi; d_ = np.cos(q) * Z + np.sin(q) * U; bx(t, (1.18, -.085, 0), (1.50, .085, .05), gold, c + N3 * .06, d_, np.cross(N3, d_), N3)
        for q, l, wd in ((2 * np.pi * .02, 1.35, .07), (2 * np.pi * .168, .92, .10)): d_ = np.cos(q) * Z + np.sin(q) * U; bx(t, (-.2, -wd, 0), (l, wd, .05), gold, c + N3 * .10, d_, np.cross(N3, d_), N3)
        for o in (-1.1, 1.1): bx(t, (-.42, 0, -.9), (.42, .05, .9), (54, 48, 44), c + U * o - Z * 5.2, U, N3, Z)
    q = np.array([[-290.3, -264.1], [-289.1, -258.8], [-283.6, -260.1], [-284.8, -265.4]]); q = TC + (q - TC) * 1.07          # the slate spire above its tiled skirt
    for j in range(4):
        a, b = q[j], q[(j + 1) % 4]; ax = np.array([-287., -262.])
        for h0, h1 in zip(np.linspace(0, .985, 14)[:-1], np.linspace(0, .985, 14)[1:]): z = lambda h: 137.4 + 13.3 * h; V = np.array([[*(a + (ax - a) * h0), z(h0)], [*(b + (ax - b) * h0), z(h0)], [*(b + (ax - b) * h1), z(h1)], [*(a + (ax - a) * h1), z(h1)]]); n_ = np.cross(V[1] - V[0], V[3] - V[0]); f = [[0, 1, 2, 3]] if n_[:2] @ (a - ax) > 0 else [[3, 2, 1, 0]]; t.add(V, f, col=np.tile(lin(*((134, 140, 154) if int(round(h0 * 14)) % 2 else (122, 128, 142))), (4, 1)))
    top = np.array([-287., -262., 150.2]); put(t, tube([top, top + [0, 0, 2.4]], .05, 7), gold); put(t, blob([([*top[:2], top[2] + .5], [*top[:2], top[2] + .5], .20, .20)], .04, .03), gold); bx(t, (-.5, -.03, 2.35), (.45, .03, 2.75), gold, top)
    O.update(w.out('wood')); O.update(t.out('trim')); crowds(); O['wavers'] = np.array(WAVERS); print(len(WAVERS), 'wave'); O.update(s.out('tower')); m = Mesh()
    m = Fig(); folk(m, np.array([-.15, 0, -.30]), 0., 'wave', shirt=(246, 248, 250), pants=(44, 58, 96)); folk(m, np.array([-.55, .5, -.30]), .4, 'cheer', shirt=(250, 204, 60)); O.update(m.out('skipper'))
    for k in ('run', 'leap'): m = Fig(); folk(m, np.zeros(3), 0., k, pants=(222, 60, 52)); O.update(m.out('guy_' + k))
    p = np.load(f'{GEO}/props.npz'); m = Mesh()             # a cyclist seen by others: the bicycle, blue jersey, white helmet
    for k, c in (('rider', None), ('bike_blk', DARK), ('bike_red', RED), ('bike_tape', DARK)):
        v = p[k + '_v']; col = np.tile(lin(*(c or SKIN)), (len(v), 1))
        if k == 'rider': col[(v[:, 2] > .95) & (v[:, 2] < 1.40)] = lin(*BLUE); col[v[:, 2] > 1.47] = lin(*WHITE); col[(v[:, 2] < .95) & (v[:, 2] > .72)] = lin(*DARK)
        m.add(v, p[k + '_f'], col=col)
    for x in (.60, -.40): a = np.linspace(0, 2 * np.pi, 31); put(m, tube(np.stack([x + .33 * np.cos(a), 0 * a, .3405 + .33 * np.sin(a)], 1), .02, 6), DARK)
    O.update(m.out('cyc'))


if __name__ == '__main__': bird(); cab(); boat(); jumper(); places(); np.savez(f'{GEO}/pov.npz', **O); print({k[:-2]: len(v) for k, v in O.items() if k.endswith('_v')})
