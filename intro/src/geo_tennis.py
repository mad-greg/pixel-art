"""The clay court by the lake for the intro -> build/geo/tennis.npz: the court with net, chair, bench and those who watch, the player who serves, taken apart at the
joints so that every limb can move, the racket in a fist, and the arms of the player through whose eyes we look.
Court axes: x along the court from the one who returns to the one who serves (towards the Alps), y left (the lake), z up, origin under the middle of the net.
The film's court stands on the lawn by the water a little north of the real one, where nothing hides the lake and the Alps; the diorama shows the real one."""
import people as PE
from people import Fig, lin, mix
from geo_props import blob, chain
from common import *

O = {}; WHITE, NAVY, CLAY = (246, 248, 250), (34, 62, 128), (196, 88, 58); OPTIC = (214, 236, 62); A_ = np.array
AT, BEAR = A_([420., 249.]), 139.                                    # middle of the net, bearing of the x axis
AX = A_([np.sin(np.radians(BEAR)), np.cos(np.radians(BEAR))]); AY = A_([-AX[1], AX[0]]); HX, HY = 17.2, 8.6          # half the clay, along and across
def level():
    """The terrace lies just above the highest bit of lawn under it."""
    d = Raster(np.load(f'{GEO}/rasters.npz')['dtm']); u, v = np.meshgrid(np.linspace(-HX, HX, 40), np.linspace(-HY, HY, 24)); p = AT + u[..., None] * AX + v[..., None] * AY; return float(d(p[..., 0], p[..., 1]).max()) + .06
def bx(m, lo, hi, col, o=(0, 0, 0)): m.add(box(A_(o, float), *np.eye(3), lo, hi), BOX_F, col=np.tile(lin(*col), (8, 1)))
def tb(m, P, r, col, n=8, cap=False): v, f = tube(A_(P, float), r, n, cap)[:2]; m.add(v, f, col=np.tile(lin(*col), (len(v), 1)))
def turned(m, o, M, p): m.turned(o, M, A_(p, float))


# ---------------------------------------------------------------- the court
def court():
    c = Fig(); x, y = np.linspace(-HX, HX, 35), np.linspace(-HY, HY, 18); X, Y = np.meshgrid(x, y); V = np.stack([X, Y, 0 * X], -1).reshape(-1, 3); i, j = np.mgrid[0:17, 0:34]; q = i * 35 + j; c.add(V, np.stack([q, q + 1, q + 36, q + 35], -1).reshape(-1, 4), V[:, :2], col=np.tile(lin(*CLAY), (len(V), 1))); O.update(c.out('clay'))
    m = Fig()
    for a, b, lo, hi in ((HX, HY + .14, 1, 0), (HX, -HY - .14, 1, 0)): bx(m, (-a - .14, b - .14, -1.6), (a + .14, b + .14, .05), (196, 200, 206))          # kerb round the terrace
    for s in (1, -1): bx(m, (s * HX - .14 * (s < 0), -HY, -1.6), (s * HX + .14 * (s > 0), HY, .05), (196, 200, 206))
    L = lambda x0, x1, y0, y1: bx(m, (x0, y0, -.01), (x1, y1, .006), (244, 238, 230)); w = .035
    for s in (1, -1): L(s * 11.885 - .06, s * 11.885 + .06, -5.485, 5.485); L(s * 6.40 - w, s * 6.40 + w, -4.115, 4.115); L(-11.885, 11.885, s * 5.485 - w, s * 5.485 + w); L(-11.885, 11.885, s * 4.115 - w, s * 4.115 + w); L(s * 11.885 - .20, s * 11.885 + .20, -w, w)
    L(-6.4, 6.4, -w, w)
    for s in (1, -1): tb(m, [(0, s * 6.05, 0), (0, s * 6.05, 1.10)], .055, (38, 74, 60), 10, True); tb(m, [(0, s * 6.05, 1.08), (0, s * 6.05, 1.13)], .035, (240, 196, 92), 10, True)
    top = lambda y: .93 + .14 * (np.abs(y) / 6.05) ** 1.6; yy = np.linspace(-6.0, 6.0, 41); n = Fig()
    for a, b in zip(yy[:-1], yy[1:]): m.add([[x_, y_, top(y_) + z_] for x_ in (-.018, .018) for y_ in (a, b) for z_ in (-.075, 0)], [[0, 1, 3, 2], [4, 6, 7, 5], [1, 5, 7, 3], [0, 2, 6, 4]], col=np.tile(lin(*WHITE), (8, 1)))
    bx(m, (-.022, -.028, 0), (.022, .028, .93), WHITE)
    r = .0075; mesh_ = (40, 52, 58)
    for y_ in np.arange(-5.95, 5.96, .12): z1 = top(y_) - .07; n.add([[0, y_ - r, .03], [0, y_ + r, .03], [0, y_ + r, z1], [0, y_ - r, z1]], [[0, 1, 2, 3]], col=np.tile(lin(*mesh_), (4, 1)))
    for k in range(8): z = lambda y_: .04 + (top(y_) - .12) * k / 7.; [n.add([[0, a, z(a) - r], [0, b, z(b) - r], [0, b, z(b) + r], [0, a, z(a) + r]], [[0, 1, 2, 3]], col=np.tile(lin(*mesh_), (4, 1))) for a, b in zip(yy[:-1], yy[1:])]
    O.update(n.out('net'))
    G, RAIL_ = (30, 84, 66), (62, 96, 88)                                      # posts and rails all round, a green screen no higher than the hip, so that the lake stays in view
    for s in (1, -1):
        X_ = s * (HX - .25); P = np.linspace(-HY + .25, HY - .25, 7); [tb(m, [(X_, y_, 0), (X_, y_, 3.0)], .032, RAIL_, 7) for y_ in P]; tb(m, [(X_, P[0], 3.0), (X_, P[-1], 3.0)], .028, RAIL_, 7); tb(m, [(X_, P[0], 1.02), (X_, P[-1], 1.02)], .022, RAIL_, 7)
        [bx(m, (X_ - .012, a + .04, .10), (X_ + .012, b - .04, 1.0), G) for a, b in zip(P[:-1], P[1:])]
    Y_ = -HY + .25; P = np.linspace(-HX + .25, HX - .25, 12); [tb(m, [(x_, Y_, 0), (x_, Y_, 3.0 if abs(x_) > 9 else 1.05)], .032, RAIL_, 7) for x_ in P]; tb(m, [(P[0], Y_, 1.02), (P[-1], Y_, 1.02)], .022, RAIL_, 7); [bx(m, (a + .04, Y_ - .012, .10), (b - .04, Y_ + .012, 1.0), G) for a, b in zip(P[:-1], P[1:])]
    # the umpire's chair beside the net, the players' bench, a basket of balls
    wood = (206, 150, 92); c0 = A_([.0, -7.15, 0.]); [tb(m, [c0 + [a * .42, b * .42, 0], c0 + [a * .26, b * .26, 1.62]], .030, (44, 110, 84), 7) for a in (1, -1) for b in (1, -1)]; [tb(m, [c0 + [-.36 + .08 * k * .2, .40 - .03 * k, .28 + .30 * k], c0 + [.36 - .08 * k * .2, .40 - .03 * k, .28 + .30 * k]], .020, (44, 110, 84), 7) for k in range(5)]
    bx(m, (-.30, -.30, 1.60), (.30, .30, 1.66), wood, c0); bx(m, (-.30, -.32, 1.66), (.30, -.27, 2.30), wood, c0); [bx(m, (s * .30 - .025, -.30, 1.86), (s * .30 + .025, .26, 1.90), wood, c0) for s in (1, -1)]
    w = Fig(); um = Fig(); PE.person(um, 0, 'grey', 'short', (250, 250, 248), None, (52, 64, 92), (240, 242, 246), (([.18, .22, 1.10], [.38, .20, 1.04]), ([.18, .22, 1.10], [.38, .20, 1.04])), kind='trousers', h=.011, hat='sun', gait=[([.40, .11, .90], [.42, .11, .47]), ([.40, -.11, .90], [.42, -.11, .47])]); turned(w, um, rotm3(np.pi / 2), c0 + [0, -.08, .84])
    for x0 in (3.4, -3.4):
        o = A_([x0, -7.55, 0.]); [bx(m, (-.85, -.20 + .14 * k, .42), (.85, -.10 + .14 * k, .46), wood, o) for k in range(3)]; [bx(m, (-.85, -.24, .60 + .15 * k), (.85, -.20, .70 + .15 * k), wood, o) for k in range(2)]; [tb(m, [o + [s * .72, .16, 0], o + [s * .72, .16, .42]], .022, (60, 70, 80), 6) for s in (1, -1)]; [tb(m, [o + [s * .72, -.22, 0], o + [s * .72, -.22, .86]], .022, (60, 70, 80), 6) for s in (1, -1)]
        bx(m, (.20, -.15, .46), (.74, .12, .50), (250, 250, 248) if x0 > 0 else (238, 120, 70), o); w.body([(o + [-.45, -.02, .60], o + [.02, .0, .60], .13, .13)], .02, .02, NAVY if x0 > 0 else (206, 60, 56)); tb(m, [o + [.55, .04, .50], o + [.55, .04, .70]], .035, (90, 190, 220), 8, True)
    o = A_([-6.2, -7.4, 0.]); g = np.random.default_rng(4); [tb(m, [o + [a * .15, b * .15, 0], o + [a * .19, b * .19, .62]], .010, (150, 160, 170), 5) for a in (1, -1) for b in (1, -1)]; bx(m, (-.17, -.17, .34), (.17, .17, .36), (150, 160, 170), o); [w.body([(p, p + .001, .034, .034)], .011, .001, OPTIC) for p in (o + [g.uniform(-.13, .13), g.uniform(-.13, .13), .40 + .055 * (k // 9)] for k in range(27))]
    [w.body([(A_([*p, .034]), A_([*p, .035]), .034, .034)], .011, .001, OPTIC) for p in ((16.4, -3.1), (16.6, 2.2), (15.9, 5.1), (-16.3, 4.0), (4.4, -7.9))]
    # those who watch over the fence
    F = [(7.6, 2, 'black', 'short', (62, 140, 128), None, (60, 66, 84), 'trousers', ('strap', 'stand'), None), (8.5, 0, 'red', 'long', (250, 212, 92), None, (44, 92, 170), 'dress', ('hips', 'stand'), None), (9.35, 0, 'brown', 'short', (206, 60, 66), (252, 236, 220), (60, 72, 96), 'shorts', ('cheer', 'cheer'), None), (-2.2, 1, 'dark', 'bob', (232, 130, 140), None, (246, 240, 226), 'skirt', ('stand', 'phone'), 'sun')]
    for x0, sk, hr, st, top_, t2, lg, kd, ar, ht in F: q = Fig(); PE.person(q, sk, hr, st, top_, t2, lg, (240, 242, 246), ar, kind=kd, h=.012, hat=ht); s = .74 if x0 == 9.35 else 1.; turned(w, q, rotm3(np.pi / 2 + .12 * np.sin(x0 * 3)) * s, (x0, -HY - .30, -.12))
    O.update(m.out('court')); O.update(w.out('watch'))
def rotm3(a): return A_([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1.]])


# ---------------------------------------------------------------- a player, part by part. Limbs hang down from their joint; x ahead
LU, LF, LT_, LS = .270, .245, .420, .435                                      # upper arm, forearm, thigh, shank
SHL = A_([0, .168, .335]); NECK = A_([.004, 0, .485]); HIP = A_([0, .085, -.01]); WAIST = A_([0, 0, .10])
RKG = .47                                                                     # from the middle of the grip to the middle of the strings
HD = unit([.60, .80, 0]); HN = A_([0, 0, -1.]); WR = -HD * .086 + HN * .030    # in the axes of the racket (x to its tip, z where it hits): the way of the hand, the back of the hand, the wrist
def limb(rig):
    """The mesh of a player's rig: tb_ the one who serves, ta_ the arms seen from inside, sa_ the body that goes with them."""
    who, k = rig[:3], rig[3:]
    if who == 'ta_': return dict(rk='rka', rks='rkas').get(k, 'uaa' if k[:2] == 'ua' else 'faa_' + k[-1])
    return k if k[:2] == 'fa' else k.partition('_')[0] + ('a' if who == 'sa_' and k[:2] in ('he', 'pe', 'th') else '')
def racket(m, s, frame_, step, r, grip=(30, 34, 46)):
    """Head, throat, grip; the strings go to s."""
    a = np.linspace(0, 2 * np.pi, 41); hx, hy = .172, .130; el = lambda a: np.stack([RKG + hx * np.cos(a), hy * np.sin(a), 0 * a], -1); v, f = tube(el(a), .0115, 8)[:2]; m.add(v * [1, 1, 1.25], f, col=np.where((np.abs(np.sin(np.repeat(a, 8) * 1.)) > .82)[:, None], lin(*WHITE), lin(*frame_)))
    for q in (1, -1): tb(m, [(.118, .006 * q, 0), (.20, .030 * q, 0), (.285, .076 * q, 0), (.345, .098 * q, 0)], .0105, frame_)
    tb(m, [(RKG - hx * .93, -.050, 0), (RKG - hx * 1.02, 0, 0), (RKG - hx * .93, .050, 0)], .009, frame_); tb(m, [(-.075, 0, 0), (.120, 0, 0)], .0155, grip, 8, True); tb(m, [(-.082, 0, 0), (-.070, 0, 0)], .0185, grip, 8, True); tb(m, [(.10, 0, 0), (.125, 0, 0)], .0165, WHITE, 8)
    c = lin(236, 240, 232)
    for x in np.arange(-hx + step * .7, hx, step): y = hy * np.sqrt(max(0, 1 - (x / hx) ** 2)); s.add([[RKG + x - r, -y, .001], [RKG + x + r, -y, .001], [RKG + x + r, y, .001], [RKG + x - r, y, .001]], [[0, 1, 2, 3]], col=np.tile(c, (4, 1)))
    for y in np.arange(-hy + step * .7, hy, step): x = hx * np.sqrt(max(0, 1 - (y / hy) ** 2)); s.add([[RKG - x, y - r, -.001], [RKG + x, y - r, -.001], [RKG + x, y + r, -.001], [RKG - x, y + r, -.001]], [[0, 1, 2, 3]], col=np.tile(c, (4, 1)))
def fist(m, sk, fine):
    """The right hand round the grip, in the axes of the racket."""
    PE.hand(m, WR, HD, HN, -1, [(52, 74, 44), (58, 76, 46), (62, 78, 46), (66, 78, 44)], ((.62, .70, -.52), (.62, .10, -.80), (.52, -.52, -.62)), .35, sk, 1.02, .0028 if fine else .0045, fine)
def player():
    """The one who serves."""
    sk, HAIR = PE.TONES[0], PE.HAIRS['brown']; h = .0075; out = lambda m, k: O.update(m.out(k)); V = lambda *p: A_(p, float)
    m = Fig(); pleat = lambda v, c: np.where((v[:, 2] < -.150)[:, None], A_(NAVY, float), c * np.where(np.sin(np.arctan2(v[:, 1], v[:, 0]) * 22) > .55, .86, 1.)[:, None]); m.body([(V(0, .045, .06), V(0, -.045, .06), .096, .096), (V(0, .055, .0), V(0, -.055, .0), .112, .112), (V(.0, .070, -.09), V(.0, -.070, -.09), .128, .128), (V(.0, .080, -.12), V(.0, -.080, -.12), .134, .134)], h, .04, WHITE, 0., pleat); m.v[-1][:, 2] = np.maximum(m.v[-1][:, 2], -.185 + .012 * np.sin(np.arctan2(m.v[-1][:, 1], m.v[-1][:, 0]) * 22)); m.body([(V(0, .055, .085), V(0, -.055, .085), .098, .098)], h, .006, NAVY); out(m, 'pel')
    m = Fig(); side = lambda v, c: np.where(((np.abs(v[:, 1]) > .118) & (v[:, 2] < .24))[:, None], A_(NAVY, float), c); m.body([(V(0, .088, .305), V(0, -.088, .305), .086, .086), (V(.016, .050, .235), V(.016, -.050, .235), .094, .094), (V(-.004, .046, .15), V(-.004, -.046, .15), .092, .092), (V(0, .040, .0), V(0, -.040, .0), .090, .090)], h, .05, WHITE, 0., side); m.body([(V(-.010, 0, .36), V(-.002, 0, .50), .047, .041)], h * .8, .01, sk, 1.); m.body([(V(.030, .030, .372), V(.030, -.030, .372), .050, .050)], h * .8, .02, sk, 1.); out(m, 'tor')
    m = Fig(); PE.head(m, [0, 0, 0], sk, 'brown', 'short', .0052, smile=.55); a = np.linspace(0, 2 * np.pi, 41); P = np.stack([-.016 + .108 * np.cos(a), .1035 * np.sin(a), .072 + .006 * np.cos(a)], 1); v, f = tube(P, .0085, 8)[:2]; zc = np.repeat(P[:, 2], 8); v[:, 2] = zc + (v[:, 2] - zc) * 1.7; m.add(v, f, col=np.where((np.abs(v[:, 2] - zc) < .004)[:, None], lin(226, 74, 60), lin(*WHITE))); m.body([(V(.086 - .30 * y * y, y, .073), V(.160 - 1.3 * y * y, y * .92, .056), .0060, .0050) for y in np.linspace(-.074, .074, 13)], .0036, .010, WHITE); out(m, 'head')          # a visor with a red line
    lock = lambda v, c: c * (1 + .10 * np.sign(np.sin(np.arctan2(v[:, 1], v[:, 0] + .02) * 9) - .3))[:, None]; m = Fig(); m.body(chain([V(0, 0, 0), V(-.040, 0, -.02), V(-.062, 0, -.10), V(-.050, 0, -.20), V(-.030, 0, -.27)], [.026, .036, .040, .030, .008]), .006, .012, HAIR, 0., lock); m.body([(V(.004, 0, .004), V(-.008, 0, -.002), .028, .028)], .005, .004, (226, 74, 60)); out(m, 'pony')
    m = Fig(); m.body(chain([V(0, 0, 0), V(0, 0, -LU * .5), V(0, 0, -LU)], [.047, .042, .037]), .006, .01, sk, 1.); m.body([(V(0, 0, .004), V(0, 0, -.060), .055, .052)], h, .01, WHITE, 0., lambda v, c: np.where((v[:, 2] < -.092)[:, None], A_(NAVY, float), c)); out(m, 'ua')
    arm = lambda m: (m.body(chain([V(0, 0, 0), V(.0, 0, -LF * .28), V(0, 0, -LF * .72), V(0, 0, -LF)], [.0365, .0385, .0280, .0245]), .005, .01, sk, 1.), m.body([(V(0, 0, -LF * .74), V(0, 0, -LF * .90), .0335, .0325)], .005, .004, (226, 74, 60)))
    m = Fig(); arm(m); out(m, 'fa_r'); m = Fig(); arm(m); PE.hand(m, V(0, 0, -LF), V(0, 0, -1), V(-1, 0, 0), 1, [(22, 26, 16), (26, 30, 18), (28, 32, 20), (30, 34, 20)], spread=1.5, skin=sk, s=.96, h=.0034, nails=True); out(m, 'fa_l')
    m, s = Fig(), Fig(); racket(m, s, (34, 92, 178), .030, .0030); fist(m, sk, False); out(m, 'rk'); out(s, 'rks')
    m = Fig(); m.body(chain([V(0, 0, 0), V(.008, 0, -LT_ * .5), V(0, 0, -LT_)], [.082, .070, .052]), .007, .01, sk, 1.); out(m, 'th')
    m = Fig(); m.body([(V(.006, 0, 0), V(0, 0, -.05), .051, .047), (V(-.004, 0, -.05), V(-.026, .010, -.13), .045, .049), (V(-.004, 0, -.05), V(-.026, -.010, -.13), .045, .047), (V(-.022, 0, -.13), V(-.004, 0, -LS * .76), .049, .034)], .006, .014, sk, 1.); m.body([(V(-.004, 0, -LS * .74), V(0, 0, -LS), .0375, .0375)], .005, .006, WHITE, 0., lambda v, c: np.where((np.abs(v[:, 2] + LS * .78) < .009)[:, None], A_((226, 74, 60), float), c)); out(m, 'sh')
    m = Fig(); dust = lambda v, c: np.where((v[:, 2] < -.078)[:, None], A_((206, 122, 92), float), np.where(((np.abs(((v[:, 0] * 30) % 1) - .5) < .16) & (v[:, 0] > .0) & (v[:, 0] < .10) & (v[:, 2] > -.035))[:, None], A_((226, 74, 60), float), c)); m.body(chain([V(-.045, 0, -.034), V(.05, 0, -.046), V(.145, 0, -.056)], [.040, .042, .032]) + [(V(-.012, 0, .02), V(0, 0, -.02), .040, .042)], .006, .010, WHITE, 0., dust); out(m, 'ft')
def other():
    """The rest of the one who returns: seen as a shadow on the clay, and small in the diorama."""
    sk, V = PE.TONES[1], (lambda *p: A_(p, float)); m = Fig(); PE.head(m, [0, 0, 0], sk, 'dark', 'short', .007, smile=.5); O.update(m.out('heada')); m = Fig(); m.body([(V(0, .055, .06), V(0, -.055, .06), .100, .100), (V(0, .060, -.02), V(0, -.060, -.02), .108, .108)], .008, .03, NAVY); O.update(m.out('pela'))
    m = Fig(); m.body(chain([V(0, 0, 0), V(.008, 0, -LT_ * .5), V(0, 0, -LT_)], [.080, .068, .054]), .008, .01, sk, 1.); m.body([(V(0, 0, 0), V(.008, 0, -LT_ * .55), .100, .090)], .008, .01, NAVY); O.update(m.out('tha'))
def eyes():
    """The arms of the one who returns, as they see them themselves."""
    sk, SH = PE.TONES[1], (246, 248, 250); V = lambda *p: A_(p, float); m, s = Fig(), Fig(); racket(m, s, (226, 74, 60), .0195, .0014, (246, 248, 250)); fist(m, sk, True); O.update(m.out('rka')); O.update(s.out('rkas'))
    for k in ('r', 'l'):
        m = Fig(); w = V(0, 0, -.265); PE.forearm(m, w, V(0, 0, 0), sk, 1.02, .0045); m.body([(w * .74, w * .92, .0375, .0365)], .004, .005, (246, 248, 250), 0., lambda v, c: np.where((np.abs(v[:, 2] + .222) < .006)[:, None], A_(NAVY, float), c * (1 - .07 * (np.sin(v[:, 2] * 900) > .3))[:, None]))
        if k == 'l': PE.hand(m, w, V(0, 0, -1), V(-1, 0, 0), 1, [(6, 8, 5), (12, 16, 9), (18, 22, 12), (22, 28, 14)], ((.55, .85, -.10), (.80, .60, -.12), (.95, .30, -.05)), 2.0, sk, 1.05, .0026, True)
        O.update(m.out('faa_' + k))
    m = Fig(); m.body(chain([V(0, 0, 0), V(0, 0, -.30)], [.056, .044]), .006, .01, sk, 1.); m.body([(V(0, 0, .0), V(0, 0, -.15), .074, .070)], .006, .01, SH, 0., lambda v, c: np.where((v[:, 2] < -.200)[:, None], A_(NAVY, float), c)); O.update(m.out('uaa'))
def ball():
    """Felt with its white seam; a little larger than life, so that it can be followed."""
    t = np.linspace(0, 2 * np.pi, 400); a, b = .75, .25; c = np.stack([a * np.cos(t) + b * np.cos(3 * t), a * np.sin(t) - b * np.sin(3 * t), 2 * np.sqrt(a * b) * np.sin(2 * t)], 1); c /= np.linalg.norm(c, axis=1, keepdims=True); g = np.random.default_rng(2)
    def felt(v, q): d = 1 - (unit(v) @ c.T).max(1); return np.where((d < .0085)[:, None], A_((250, 250, 244), float), q * (1 + .05 * np.sign(g.random(len(v)) - .55))[:, None])
    m = Fig(); m.body([(A_([0, 0, 0.]), A_([0, 0, 1e-4]), .046, .046)], .0022, .001, OPTIC, 0., felt); O.update(m.out('ball'))


if __name__ == '__main__':
    court(); player(); other(); eyes(); ball(); np.savez(f'{GEO}/tennis.npz', z=level(), **O); print('level', level(), {k[:-2]: len(v) for k, v in O.items() if k.endswith('_v')})
