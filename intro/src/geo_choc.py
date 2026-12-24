"""The chocolate maker's shop for the intro -> build/geo/choc.npz: a room with a window over the lake, marble counter, pralines, copper, two fountains of
chocolate, shelves of boxes, two customers, the chocolatier, and the chocolatier's hands as they see them themselves. x: from the door to the window, y left, z up,
origin on the floor under the middle of the counter; the chocolatier stands at x = .86 and looks towards the door."""
import people as PE
from people import Fig, lin, mix
from geo_props import blob, chain
from common import *

O = {}; CREAM, SAND, WOOD, DARKW, GOLD, COPPER, WHITE, MARBLE = (226, 206, 172), (206, 176, 136), (176, 116, 70), (92, 54, 36), (240, 196, 92), (222, 128, 78), (246, 248, 250), (206, 202, 206); DK, MK, WT, PINK = (74, 40, 28), (140, 84, 50), (244, 226, 190), (232, 130, 140); TOP = .94; EYE_C = np.array([.80, 0, 1.655])
def bx(m, lo, hi, col, o=(0, 0, 0), **a): m.add(box(np.asarray(o, float), *np.eye(3), lo, hi), BOX_F, col=np.tile(lin(*col), (8, 1)), **a)
def tb(m, P, r, col, n=10, cap=False, **a): v, f = tube(np.array(P, float), r, n, cap)[:2]; m.add(v, f, col=np.tile(lin(*col), (len(v), 1)), **a)
def turnd(m, prof, o, col, n=40, flow=0., paint=None):
    """A turned body: profile (radius, height) about the vertical through o. flow 1: chocolate that runs down it."""
    p = np.array(prof, float); a = np.linspace(0, 2 * np.pi, n + 1); k = len(p); V = np.stack([np.outer(p[:, 0], np.cos(a)), np.outer(p[:, 0], np.sin(a)), np.repeat(p[:, 1:2], n + 1, 1)], -1) + o; i, j = np.mgrid[0:k - 1, 0:n]; q = i * (n + 1) + j; s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; uv = np.stack([np.repeat((a * max(p[:, 0].max(), .05))[None], k, 0), np.repeat(s[:, None], n + 1, 1)], -1).reshape(-1, 2) * 10
    m.add(V.reshape(-1, 3), np.stack([q, q + 1, q + n + 2, q + n + 1], -1).reshape(-1, 4), uv, col=np.tile(lin(*col), (k * (n + 1), 1)), flow=np.full(k * (n + 1), float(flow)))
class Choc(Fig):
    def add(s, v, f, uv=None, flow=0., **a): super().add(v, f, uv, flow=np.broadcast_to(np.asarray(flow, np.float32), (len(v),)).copy(), **a)


# ---------------------------------------------------------------- the things that are made here
def praline(c, p, kind, s=1.):
    """One sweet standing at p; c: a Choc."""
    p = np.asarray(p, float); k = kind % 7; b = lambda caps, col, h=.0030, kk=.004: c.body([(p + np.array(a) * s, p + np.array(e) * s, r * s, q * s) for a, e, r, q in caps], h * s, kk, col)
    if k == 0: b([([0, 0, .010], [0, 0, .013], .0190, .0165)], DK); [b([([-.013 + .0085 * i, -.011, .0290], [-.009 + .0085 * i, .011, .0290], .0018, .0018)], WT, .0015, .001) for i in range(3)]
    elif k == 1: b([([0, 0, .010], [0, 0, .0135], .0195, .0165)], MK); b([([0, 0, .029], [0, 0, .031], .0060, .0048)], (214, 150, 90), .002)
    elif k == 2: b([([0, 0, .015], [0, 0, .0155], .0170, .0170)], (104, 60, 38)); [b([(np.array([.0155 * np.cos(a) * np.cos(e), .0155 * np.sin(a) * np.cos(e), .0150 + .0155 * np.sin(e)]),) * 2 + (.0030, .0030)], (170, 112, 66), .0016, .001) for a, e in ((0, .4), (1.1, .9), (2.2, .3), (3.1, .8), (4.2, .35), (5.2, .8), (.5, 1.3), (3.8, 1.35))]
    elif k == 3: b([([-.006, .006, .010], [.010, 0, .008], .0110, .0050), ([-.006, -.006, .010], [.010, 0, .008], .0110, .0050)], (190, 40, 50)); b([([-.007, .006, .019], [-.004, .006, .0195], .0030, .0030)], (250, 190, 190), .0014)
    elif k == 4: b([([0, 0, .010], [0, 0, .013], .0185, .0160)], WT); [b([([-.012, y, .0285], [.012, y, .0285], .0016, .0016)], DK, .0014, .001) for y in (-.008, 0, .008)]
    elif k == 5: b([([0, 0, .010], [0, 0, .0135], .0190, .0165)], (232, 150, 158)); [b([([-.012, y, .0290], [.012, y, .0290], .0016, .0016)], WHITE, .0014, .001) for y in (-.007, .007)]
    else: b([([0, 0, .010], [0, 0, .0135], .0195, .0165)], DK); b([([-.006, .004, .0295], [.007, -.004, .0300], .0042, .0022)], (110, 170, 80), .0018)
def swirl(m, p, col=MK, s=1.):
    a = np.linspace(0, 5.2 * np.pi, 34); r = np.interp(a, [0, 15], [.0120, .0010]) * s; m.body(chain(np.stack([p[0] + r * np.cos(a), p[1] + r * np.sin(a), p[2] + np.interp(a, [0, 16.3], [0, .021]) * s], 1), np.interp(a, [0, 14, 16.3], [.0052, .0042, .0010]) * s), .0019, .001, col)
def fountain(g, c, o, s, tiers):
    """Gold bowls on a stem, chocolate falling from edge to edge."""
    o = np.array(o, float); turnd(g, [(.30 * s, 0), (.30 * s, .03 * s), (.12 * s, .06 * s), (.035 * s, .10 * s), (.035 * s, tiers[-1][1] * s)], o, GOLD, 28); r0, z0 = tiers[0]; turnd(g, [(.05 * s, z0 * s - .05 * s), (r0 * .8 * s, z0 * s - .03 * s), (r0 * s, z0 * s + .035 * s), (r0 * .97 * s, z0 * s + .037 * s)], o, GOLD); turnd(c, [(0, z0 * s + .020 * s), (r0 * .97 * s, z0 * s + .020 * s)], o, MK, flow=.0)
    for (r, z), (rb, zb) in zip(tiers[1:], tiers[:-1]): turnd(g, [(.04 * s, (z - .045) * s), (r * .95 * s, (z - .010) * s)], o, GOLD); turnd(c, [(.03 * s, (z + .030) * s), (r * .7 * s, (z + .022) * s), (r * 1.0 * s, (z + .004) * s), (r * 1.05 * s, (z - .03) * s), (r * 1.055 * s, (z + zb) / 2 * s), (r * 1.07 * s, (zb + .018) * s)], o, MK, 48, 1.)
    r, z = tiers[-1]; turnd(c, [(.0, (z + .13) * s), (.028 * s, (z + .115) * s), (.042 * s, (z + .07) * s), (.05 * s, (z + .02) * s)], o, MK, 24, 1.)


# ---------------------------------------------------------------- the room
def room():
    w, g, c, r = Choc(), Choc(), Choc(), np.random.default_rng(31); X0, X1, Y1, H_ = -4.6, 3.1, 3.6, 3.15
    for i in range(int((X1 - X0) / .35)):
        for j in range(int(2 * Y1 / .35) + 1): x, y = X0 + i * .35, -Y1 + j * .35; w.add([[x, y, 0], [x + .35, y, 0], [x + .35, y + .35, 0], [x, y + .35, 0]], [[0, 1, 2, 3]], col=np.tile(lin(*((244, 226, 196) if (i + j) % 2 else (196, 112, 80))), (4, 1)))
    ya, yb, za, zb = -2.15, 2.15, 1.06, 2.80                                      # window wall
    for lo, hi in (((0, -Y1, 0), (.12, Y1, za)), ((0, -Y1, zb), (.12, Y1, H_)), ((0, -Y1, za), (.12, ya, zb)), ((0, yb, za), (.12, Y1, zb))): bx(w, lo, hi, CREAM, (X1, 0, 0))
    bx(w, (-.16, ya - .08, za - .05), (.02, yb + .08, za), WHITE, (X1, 0, 0)); [bx(w, (-.04, y - .035, za), (.05, y + .035, zb), WHITE, (X1, 0, 0)) for y in (ya, -.72, .72, yb)]; [bx(w, (-.03, ya, z - .025), (.04, yb, z + .025), WHITE, (X1, 0, 0)) for z in (za, 2.32, zb)]
    for i in range(26):                                                           # half a curtain with stripes above
        y = ya - .1 + i * (yb - ya + .2) / 26; bx(w, (-.10 - .02 * (i % 2), y, zb - .24 - .05 * (i % 2)), (-.07 - .02 * (i % 2), y + (yb - ya + .2) / 26, zb + .12), (206, 60, 60) if i % 2 else WHITE, (X1, 0, 0))
    for s in (1, -1): bx(w, (X0, s * Y1 - .06, 0), (X1, s * Y1 + .06, H_), SAND); bx(w, (X0, s * (Y1 - .08) - .02, 0), (X1, s * (Y1 - .08) + .02, 1.0), WOOD); bx(w, (X0, s * (Y1 - .10) - .03, 1.0), (X1, s * (Y1 - .10) + .03, 1.05), DARKW)
    bx(w, (X0 - .1, -Y1, 0), (X0, Y1, H_), SAND); bx(w, (X0, -Y1, H_), (X1, Y1, H_ + .1), (250, 244, 230)); [bx(w, (x, -Y1, H_ - .16), (x + .14, Y1, H_), WOOD) for x in np.arange(X0 + .4, X1, 1.25)]
    bx(w, (X0 - .02, .55, 0), (X0 + .05, 1.65, 2.25), (62, 120, 112)); bx(w, (X0 + .03, .70, .95), (X0 + .07, 1.50, 2.10), (150, 206, 226)); bx(w, (X0 + .05, .62, 1.02), (X0 + .12, .68, 1.10), GOLD)          # the door
    COLS = [(206, 52, 56), (240, 196, 92), (44, 92, 170), (62, 140, 128), (244, 236, 220), (120, 66, 120), (232, 130, 140), (98, 58, 40)]
    def boxes(at, ax, n, z, deep=.24):
        """A shelf of gift boxes with ribbons, stacks of bars and jars."""
        p = 0.
        while p < n:
            wd = r.uniform(.12, .26); k = r.integers(0, 3); col = COLS[r.integers(0, 8)]; rib = GOLD if col != GOLD else (206, 52, 56); hgt = r.uniform(.07, .22)
            def b(lo, hi, cc): lo, hi = np.array(lo, float), np.array(hi, float); e = lambda q: np.array([q[1], q[0], q[2]]) if ax else q; A, B = e(lo), e(hi); bx(g, np.minimum(A, B), np.maximum(A, B), cc, at)
            sd = -1 if (at[1] > 0 if not ax else at[0] > 0) else 1
            if k < 2: b((p, 0, z), (p + wd - .02, deep * sd, z + hgt), col); b((p + wd * .45 - .018, -.004, z), (p + wd * .45 + .018, (deep + .004) * sd, z + hgt + .004), rib); hgt < .15 and b((p + .015, .02 * sd, z + hgt), (p + wd - .05, (deep - .03) * sd, z + hgt + .05), COLS[r.integers(0, 8)])
            else:
                for q in range(3): b((p + q * wd / 3, .03 * sd, z), (p + (q + .78) * wd / 3, .20 * sd, z + .10 + .02 * q), COLS[r.integers(0, 8)])
            p += wd + .015
    for s in (1, -1):
        for z in (1.12, 1.50, 1.88, 2.26): bx(g, (-3.9, s * (Y1 - .36) - .0, z - .03), (1.9, s * (Y1 - .36) + s * .30 if s > 0 else -(Y1 - .36), z), WOOD) if s > 0 else bx(g, (-3.9, -(Y1 - .06), z - .03), (1.9, -(Y1 - .36), z), WOOD); boxes((-3.85, s * (Y1 - .07), 0), 0, 5.6, z)
    for z in (1.12, 1.50, 1.88, 2.26): bx(g, (X0, -3.3, z - .03), (X0 + .30, .30, z), WOOD); boxes((X0 + .04, -3.25, 0), 1, 3.4, z); bx(g, (X0, 1.95, z - .03), (X0 + .30, 3.3, z), WOOD); boxes((X0 + .04, 2.0, 0), 1, 1.2, z)
    # counter
    bx(g, (-.46, -2.4, 0), (.36, 2.4, TOP - .05), DARKW); [bx(g, (-.475, y, .12), (-.455, y + .52, TOP - .14), (124, 74, 48)) for y in np.arange(-2.34, 2.0, .60)]; bx(g, (-.480, -2.4, TOP - .10), (-.455, 2.4, TOP - .07), GOLD); bx(g, (-.54, -2.46, TOP - .05), (.42, 2.46, TOP), MARBLE)
    for q in range(26): a, b = r.uniform(-.5, .3), r.uniform(-2.3, 2.2); d = r.uniform(.08, .30); n = np.array([[a, b], [a + d * .3, b + d * .55], [a + d * .7, b + d]]); [g.add(np.array([[*p0, TOP + .0012], [*p1, TOP + .0012], [p1[0] + .006, p1[1] - .003, TOP + .0012], [p0[0] + .006, p0[1] - .003, TOP + .0012]]), [[3, 2, 1, 0]], col=np.tile(lin(170, 166, 178), (4, 1))) for p0, p1 in zip(n[:-1], n[1:])]
    for y0, base in ((-1.02, 0), (.42, 3), (1.02, 1)):                            # silver trays of pralines along the customers' side
        bx(g, (-.50, y0 - .02, TOP), (-.20, y0 + .52, TOP + .012), (206, 212, 220)); [praline(c, (-.468 + i * .049, y0 + .015 + j * .054, TOP + .013), (i * 2 + j + base) if (i + j) % 3 else j + base, 1.12) for i in range(6) for j in range(10)]
    for (y, n, kd) in ((-1.42, 4, 2), (1.72, 4, 5)):                              # pyramids on cake stands
        turnd(g, [(.10, TOP), (.10, TOP + .012), (.02, TOP + .03), (.02, TOP + .13), (.17, TOP + .145), (.17, TOP + .160)], (-.18, y, 0), WHITE, 32); turnd(g, [(0, TOP + .160), (.17, TOP + .160)], (-.18, y, 0), WHITE, 32); [praline(c, (-.18 + (i - (n - l - 1) / 2) * .058, y + (j - (n - l - 1) / 2) * .058, TOP + .160 + l * .036), kd, 1.5) for l in range(n) for i in range(n - l) for j in range(n - l)]
    fountain(g, c, (.02, -1.86, TOP), .92, [(.23, .13), (.150, .36), (.100, .55), (.060, .70)]); fountain(g, c, (-3.0, -1.75, 0), 2.6, [(.26, .14), (.200, .38), (.150, .56), (.105, .71), (.065, .83)])
    turnd(g, [(.10, TOP), (.155, TOP + .03), (.195, TOP + .11), (.200, TOP + .165), (.208, TOP + .170), (.190, TOP + .168), (.186, TOP + .11)], (.22, .22, 0), COPPER, 40); turnd(c, [(0, TOP + .120), (.186, TOP + .120)], (.22, .22, 0), MK); [tb(g, [(.22, .22 + s * .20, TOP + .13), (.22, .22 + s * .25, TOP + .15), (.22, .22 + s * .25, TOP + .11), (.22, .22 + s * .19, TOP + .09)], .008, GOLD) for s in (1, -1)]
    for i, (x, y) in enumerate(((.26, 1.06), (.26, 1.24))): bx(c, (x - .09, y - .07, TOP), (x + .09, y + .07, TOP + .012), DK); [bx(c, (x - .083 + a * .042, y - .062 + b * .042, TOP + .012), (x - .047 + a * .042, y - .026 + b * .042, TOP + .020), (92, 52, 36)) for a in range(4) for b in range(3)]
    for x, y in ((-1.2, -1.15), (-1.2, 1.15), (.0, 0.0)): tb(g, [(x, y, H_), (x, y, 2.50)], .008, DARKW, 6); turnd(g, [(.02, 2.52), (.05, 2.50), (.15, 2.38), (.19, 2.30)], (x, y, 0), COPPER, 28); g.body([(np.array([x, y, 2.34]), np.array([x, y, 2.345]), .05, .05)], .008, .002, (255, 246, 214))
    for i, y in enumerate((-2.9, -2.6, -2.3, 2.45, 2.75, 3.05)): rr = .10 + .02 * (i % 3); turnd(g, [(rr * .7, 1.50), (rr, 1.53), (rr, 1.50 + rr * 1.5), (rr * 1.04, 1.50 + rr * 1.52)], (2.95, y, 0), COPPER, 28); tb(g, [(2.95, y, 1.5 + rr * 1.5), (2.95, y, 1.95)], .007, DARKW, 6)
    bx(g, (2.80, -3.4, 1.93), (3.0, -2.25, 1.97), WOOD); bx(g, (2.80, 2.25, 1.93), (3.0, 3.4, 1.97), WOOD); O.update(w.out('shell')); O.update(g.out('furn')); O.update(c.out('sweets'))


# ---------------------------------------------------------------- those who are in it
JACKET, SKN = WHITE, 0
def chef():
    """The chocolatier, looking along +x here: body, head and the forearm with the ladle, which moves about its elbow. Both arms are given for the left side; the right one is mirrored."""
    m = Fig(); ARM = (([.16, .27, 1.13], [.38, .16, 1.115]), ([.20, .30, 1.20], [.40, .33, 1.33])); PE.person(m, SKN, 'dark', 'bun', JACKET, None, (60, 66, 84), (50, 40, 40), ARM, sleeve='long', build=.98, h=.008, skip=('r',), faceless=True)
    for y in (.045, -.045): [m.body([([.100, y, z], [.103, y, z], .0088, .0088)], .003, .001, (196, 156, 84)) for z in (1.16, 1.235, 1.31)]
    m.body([([.074, .040, 1.418], [.080, -.040, 1.418], .022, .022), ([.090, .0, 1.405], [.104, .028, 1.345], .017, .010), ([.090, 0, 1.405], [.104, -.024, 1.350], .017, .010)], .005, .008, (206, 48, 54)); m.body([([.010, .072, 1.05], [.010, -.072, 1.05], .098, .098), ([.030, .085, .95], [.030, -.085, .95], .110, .110), ([.030, .095, .55], [.030, -.095, .55], .110, .110)], .009, .03, (118, 70, 46)); m.body([([.0, .062, 1.075], [.0, -.062, 1.075], .108, .108)], .006, .008, (92, 52, 36))
    O.update(m.out('chb')); m = Fig(); PE.head(m, [0, 0, 0], PE.TONES[SKN], 'dark', 'bun', .0055, smile=1.); a = np.linspace(0, 2 * np.pi, 15)[:-1]; V = np.array
    m.body([(V([-.014, .010, .092]), V([-.014, -.010, .140]), .096, .100)], .005, .01, WHITE); m.body([(V([-.018 + .072 * np.cos(u), .074 * np.sin(u), .205]), V([-.022 + .076 * np.cos(u), .080 * np.sin(u), .250]), .040, .050) for u in a] + [(V([-.018, 0, .16]), V([-.020, 0, .272]), .080, .086)], .006, .006, WHITE, 0., lambda v, c: c * (1 - .11 * (np.cos(np.arctan2(v[:, 1], v[:, 0] + .018) * 14) < -.55))[:, None]); O.update(m.out('chh'))
    E, W = (np.array(q) * [1, -1, 1] for q in ARM[1]); m = Fig(); w = W - E; d = unit(w); PE.hand(m, w, d, [0, -.2, 1.], -1, [(40, 60, 34), (52, 66, 38), (56, 68, 40), (58, 68, 40)], ((.8, .6, -.4), (.85, 0, -.6), (.7, -.4, -.6)), .4, PE.TONES[SKN], 1.05, .0032); m.body(chain([[0, 0, 0], w - d * .03], [.054, .042]), .007, .01, JACKET); m.body([(w - d * .050, w - d * .018, .0425, .0425)], .004, .003, (232, 236, 244)); O.update(m.out('cha'))
    m = Fig(); at = w + d * .075 + [0, 0, -.022]; tb(m, [at + [-.02, -.02, .11], at, at + [.03, .16, -.20]], .0065, (206, 212, 220)); O['ladle'] = E + at + [.03, .16, -.20]; m.body([(at + [.03, .16, -.215], at + [.03, .16, -.216], .040, .040)], .005, .002, (206, 212, 220), 0., lambda v, c: np.where((v[:, 2] < (at + [0, 0, -.203])[2])[:, None], np.array([104., 60, 38]), c)); O.update(m.out('chd'))
    m = Choc(); t = np.linspace(0, 1, 14); m.body(chain(np.stack([0 * t, .004 * np.sin(t * 7), -t], 1), .012 - .006 * t), .006, .002, MK); m.a['flow'] = [np.ones_like(x) for x in m.a['flow']]; m.uv = [(np.stack([np.arctan2(v[:, 1], v[:, 0]) * .02, -v[:, 2]], 1) * 10).astype(np.float32) for v in m.v]; O.update(m.out('stream')); O['elbow'] = E
def customers():
    m = Fig(); q = Fig(); PE.person(q, 0, 'blond', 'pony', (214, 60, 66), (252, 236, 220), (44, 92, 170), (240, 242, 246), (([.12, .24, 1.20], [.30, .10, 1.32]), ([.12, .24, 1.20], [.30, .10, 1.32])), kind='dress', h=.0085); s = .74; q.v = [v * s for v in q.v]; m.turned(q, np.eye(3), np.zeros(3)); O.update(m.out('kid')); m = Fig()
    q = Fig(); PE.person(q, 2, 'black', 'short', (62, 140, 128), None, (60, 66, 84), (240, 242, 246), ('stand', 'strap'), kind='trousers', h=.0095, beard=True, pack=(206, 120, 60), sleeve='long', turn=.25); m.turned(q, np.eye(3), np.zeros(3)); O.update(m.out('dad'))


# ---------------------------------------------------------------- the same hands seen from above them; x: away from the body, y left. Origins: nozzle and praline
def hands():
    global JACKET
    JACKET = (222, 226, 234); m, a = Fig(), Fig(); sk = PE.TONES[SKN]; tip = np.zeros(3); up = unit([-.42, -.20, .88]); b = tip + up * .035
    a.body(chain([tip, tip + up * .034], [.0045, .0115]), .0022, .002, (214, 220, 228)); bag = chain([b, b + up * .055, b + up * .125, b + up * .185], [.0135, .031, .041, .020]) + chain([b + up * .185, b + up * .215, b + up * .275 + [-.02, .01, 0]], [.017, .015, .034]); a.body(bag, .004, .01, (214, 206, 190), 0., lambda v, c: np.where((((v - b) @ up) < .118 + .008 * np.sin(np.arctan2(v[:, 1], v[:, 0]) * 3))[:, None], np.array([150., 92, 56]), c * (1 - .12 * (np.sin(np.arctan2(*((v - b) @ np.stack([np.cross(up, [0, 1, 0]), np.cross(up, [1, 0, 0])], 1)).T) * 9) > .6))[:, None])); O.update(a.out('bag'))
    w = b + up * .150 + np.array([-.075, -.045, .012]); D = unit([.80, .52, -.10]); PE.hand(m, w, D, [-.35, -.35, .87], -1, [(38, 46, 30), (44, 50, 32), (48, 54, 34), (52, 56, 34)], ((.55, .82, .10), (.75, .62, -.20), (.85, .30, -.40)), .5, sk, 1.05); e = np.array([-.46, -.30, .10]); d = unit(e - w); PE.forearm(m, w, w + d * .24, sk, 1.02); m.body(chain([w + d * .095, w + d * .2, e], [.050, .058, .074]), .005, .01, JACKET, 0., lambda v, c: c * (1 - .12 * (np.sin(((v - w) @ d) * 70 + v[:, 1] * 50) > .8))[:, None]); m.body([(w + d * .080, w + d * .108, .0510, .0520)], .004, .003, (232, 236, 244)); O.update(m.out('pvr'))
    m = Fig(); c = Choc(); praline(c, (0, 0, -.012), 1, 1.25); swirl(c, (0, 0, .012), WT, 1.2); O.update(c.out('gift')); w = np.array([-.120, .058, -.020]); D = unit([.90, -.34, .06]); PE.hand(m, w, D, unit([.05, .35, .93]), 1, [(26, 40, 24), (44, 52, 30), (54, 60, 34), (60, 62, 36)], ((.80, .56, -.34), (.92, .02, -.28), (.95, -.22, -.10)), .5, sk, 1.05); e = np.array([-.52, .20, -.12]); d = unit(e - w); PE.forearm(m, w, w + d * .24, sk, 1.02); m.body(chain([w + d * .095, w + d * .2, e], [.050, .058, .074]), .005, .01, JACKET, 0., lambda v, c: c * (1 - .12 * (np.sin(((v - w) @ d) * 70 + v[:, 2] * 50) > .8))[:, None]); m.body([(w + d * .080, w + d * .108, .0510, .0520)], .004, .003, (232, 236, 244)); O.update(m.out('pvl'))
    m = Choc(); swirl(m, (0, 0, 0), WT, 1.35); O.update(m.out('swirl')); g, c = Choc(), Choc(); bx(g, (-.10, -.25, 0), (.10, .25, .010), (206, 212, 220)); [praline(c, (x, y, .011), 6 if i else 1, 1.45) for i, x in enumerate((-.045, .045)) for j, y in enumerate(np.linspace(-.19, .19, 5))]; O.update(g.out('tray')); O.update(c.out('traysweets')); O['spots'] = np.array([[x, y, .011 + .0325] for x in (.045, -.045) for y in np.linspace(.19, -.19, 5)])


if __name__ == '__main__':
    room(); chef(); customers(); hands(); np.savez(f'{GEO}/choc.npz', **O); print({k[:-2]: len(v) for k, v in O.items() if k.endswith('_v')})
