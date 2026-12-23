"""The other boat of the intro (RIDE_BOAT=sail) -> build/geo/sail.npz: a racing skiff with a crew on the wire under a red gennaker. x ahead, y left, z up,
origin on the waterline amidships. What changes sides in a gybe exists twice: _r for the wind from the right, _l for the wind from the left."""
from scipy.spatial.transform import Rotation
from geo_props import blob
from pov_props import put, bx, limb, hand, lin, SKIN, DARK, WHITE, RED, YEL
from common import *

O = {}; MAST, NECK, HEAD = .75, np.array([.75, 0, 1.28]), 8.3; TACK, TOP, CLEW = np.array([4.25, 0, .62]), np.array([.95, 0, 7.4]), np.array([.95, 2.35, 1.55]); LUFF = unit(TOP - TACK); RAIL, EDGE = 1.25, .66; CARBON, SUIT, ALU = (44, 50, 62), (40, 50, 72), (206, 212, 220)
FONT = dict(S='01111 10000 10000 01110 00001 00001 11110', U='10001 10001 10001 10001 10001 10001 01110', I='01110 00100 00100 00100 00100 00100 01110'); FONT.update({'8': '01110 10001 10001 01110 10001 10001 01110', '0': '01110 10001 10011 10101 11001 10001 01110', '2': '01110 10001 00001 00110 01000 10000 11111'})
def cloth(m, X, C):
    """A grid of points (n, k, 3) with one colour per cell (n - 1, k - 1, 3)."""
    V = np.stack([X[:-1, :-1], X[1:, :-1], X[1:, 1:], X[:-1, 1:]], 2).reshape(-1, 3); m.add(V, np.arange(len(V)).reshape(-1, 4), col=np.repeat(lin_(C.reshape(-1, 3)), 4, 0))
lin_ = lambda c: (np.asarray(c, float) / 255) ** 2.2


def hull():
    m = Mesh(); n = 34; x = np.linspace(-2.35, 2.75, n); u = (x + 2.35) / 5.1; w = .80 * np.clip(1 - np.clip((u - .30) / .70, 0, 1) ** 2.1, .0, 1) ** .8 * (.92 + .08 * ss(0, .3, u)); zd = .46 + .16 * u ** 2; e = np.linspace(-1, 1, 9); D = np.stack([np.repeat(x[:, None], 9, 1), w[:, None] * e, zd[:, None] + .05 * (1 - e ** 2) - .16 * ((np.abs(e) < .7) & (x[:, None] < .35))], -1); cl = np.full((n - 1, 8, 3), (226., 231., 238.)); cl[:, 1:7][x[:-1] < .35] = (150, 162, 180); cl[(np.arange(n - 1) > 20) & (np.arange(n - 1) < 24)] = (214, 44, 40); cloth(m, D, cl)
    for s in (1, -1):
        g = np.stack([np.stack([x, s * w * a, zd * (1 - b) - .12 * b + (.10 * u ** 3) * b], 1) for a, b in ((1, 0), (.99, .22), (.95, .34), (.70, 1.))], 1); c = np.full((n - 1, 3, 3), (246., 248., 250.)); c[:, 1] = (28, 78, 190); cloth(m, g, c)
        T = lambda P, r, col: put(m, tube(np.array(P, float), r, 8), col); T([[-1.95, s * .55, .46], [-1.95, s * RAIL, EDGE], [1.15, s * RAIL, EDGE], [1.15, s * .55, .54]], .026, CARBON); T([[-.45, s * .60, .46], [-.45, s * RAIL, EDGE]], .022, CARBON)
        V = np.array([[-1.93, s * .72, .50], [1.13, s * .70, .54], [1.13, s * 1.22, EDGE], [-1.93, s * 1.22, EDGE]]); m.add(V, [[0, 1, 2, 3]], col=np.tile(lin(78, 90, 112), (4, 1))); [T([[a, s * .72, .515], [a, s * 1.22, EDGE + .006]], .006, (132, 146, 170)) for a in np.arange(-1.7, 1.1, .22)]
        T([[.45, s * RAIL, EDGE], [MAST - .10, 0, 6.0]], .006, (170, 178, 190)); T([[MAST - .04, 0, 3.6], [MAST - .06, s * .50, 3.62], [MAST - .09, 0, 6.0]], .009, CARBON)
    T([[MAST, 0, .50], [MAST - .10, 0, 4.4], [MAST - .28, 0, HEAD + .1]], .040, CARBON); T([[2.2, 0, .60], [4.35, 0, .60]], .030, CARBON); T([[-2.3, 0, .56], [-1.45, 0, .60]], .020, CARBON); bx(m, (-.03, -.02, -.5), (.03, .02, .28), CARBON, (-2.42, 0, .30)); T([[2.6, 0, .62], [MAST - .08, 0, 5.9]], .006, (170, 178, 190)); put(m, blob([([-.55, 0, .33], [-.55, 0, .37], .05, .04)], .008, .01), DARK); O.update(m.out('hull'))
def main(s):
    """Mainsail and boom, pointing straight aft, belly to leeward (y > 0 for s = 1); origin at the gooseneck."""
    m = Mesh(); n, k = 57, 33; u, v = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, k), indexing='ij'); ch = 2.62 - .75 * u - .72 * u ** 2.2 + .10 * np.sin(np.pi * u); a = np.radians(13) * u; z = .10 + (HEAD - NECK[2] - .15) * u + .05 * v; b = .13 * ch * np.sin(np.pi * v ** .75) * (.35 + .65 * np.sin(np.pi * np.clip(u * .85 + .12, 0, 1))); X = np.stack([-.18 * u ** 2 - ch * v * np.cos(a) + b * np.sin(a), s * (ch * v * np.sin(a) + b * np.cos(a)), z], -1)
    c = np.full((n - 1, k - 1, 3), (246., 248., 250.)); c[::9] = (120, 134, 160); c[:, -1] = (196, 206, 220); c[:, 0] = (120, 134, 160); c[46:54, :] = np.where(c[46:54, :] > 240, (30, 84, 200), c[46:54, :]); cloth(m, X, c)
    N = unit(np.cross(X[1:, :-1] - X[:-1, :-1], X[:-1, 1:] - X[:-1, :-1])); N = N * -s * np.sign(N[..., 1:2]); at = lambda q, h: (lambda i, j: X[i, j] * 1. + N[min(i, n - 2), min(j, k - 2)] * .025)(int(np.clip(round(q * (n - 1)), 0, n - 1)), int(np.clip(round(h * (k - 1)), 0, k - 1)))
    for txt, u0 in (('SUI', .46), ('8802', .30)):       # letters on the side of the crew, readable from there
        px = .072; W = (6 * len(txt) - 1) * px; mid = 1.12
        for a_, ch_ in enumerate(txt):
            for r, row in enumerate(FONT[ch_].split()):
                for q, on in enumerate(row):
                    if on == '1':
                        f = lambda i, j: (lambda d, h: (lambda uu, vv: (lambda I, J, fu, fv: (X[I, J] * (1 - fu) * (1 - fv) + X[I + 1, J] * fu * (1 - fv) + X[I, J + 1] * (1 - fu) * fv + X[I + 1, J + 1] * fu * fv) + N[I, J] * .02)(int(uu), int(vv), uu % 1, vv % 1))(np.clip(h, 0, .999) * (n - 1), np.clip(d / 2.25, 0, .999) * (k - 1)))(mid - s * ((a_ * 6 + q + i) * px - W / 2), u0 + (6 - r + j) * px * 1.25 / 6.9)
                        m.add(np.array([f(0, 0), f(1, 0), f(1, 1), f(0, 1)]), [[0, 1, 2, 3]], col=np.tile(lin(24, 34, 58), (4, 1)))
    put(m, tube([[.02, 0, 0], [-2.72, 0, .05]], .040, 8), CARBON); put(m, tube([[-.75, 0, 0], [-.05, 0, -.55]], .022, 6), CARBON); put(m, tube([[-1.75, 0, 0], [-1.62, -s * .62, -.90]], .010, 5), (236, 214, 90)); O.update(m.out('main_' + 'rl'[s < 0]))
def gennaker(s):
    """Red with the white cross; origin at its tack."""
    n = 65; u, v = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, n), indexing='ij'); up = u[..., None]; A = TACK * (1 - up) + TOP * up + np.sin(np.pi * u)[..., None] * [.55, .30, 0]; B = CLEW * (1 - up) + TOP * up + np.sin(np.pi * u ** .8)[..., None] * [-.10, 1.05, 0]; X = A * (1 - v[..., None]) + B * v[..., None] + (np.sin(np.pi * v ** .9) * np.sin(np.pi * np.clip(.16 + .84 * u, 0, 1)) ** .7)[..., None] * [1.25, .75, .12] - TACK; X[..., 1] *= s
    c = np.full((n - 1, n - 1, 3), (222., 38., 38.)); i, j = np.mgrid[0:n - 1, 0:n - 1]; c[(i % 10 == 0) | (j == 0) | (j == n - 2)] = (176, 24, 32); a, b = (i - 27) / 64 * 6.8, (j - 31.5) / 64 * 4.0 * (1 - .55 * i / 64); c[((np.abs(a) < 1.15) & (np.abs(b) < .36)) | ((np.abs(a) < .36) & (np.abs(b) < 1.15))] = (252, 252, 252); m = Mesh(); cloth(m, X, c); O.update(m.out('gen_' + 'rl'[s < 0]))
def sailor(name, s, vest, wire, x0):
    """Upright, feet at the origin, looking inboard (y > 0 for s = 1); the pose tips him outwards."""
    m = Mesh(); f = lambda *p: np.array([p[0], p[1] * s, p[2]], float)
    for q in (1, -1): limb(m, [f(q * .20, 0, .05), f(q * .17, .10, .47), f(q * .09, -.03, .90)], [.052, .066, .088], SUIT); limb(m, [f(q * .20, -.05, .03), f(q * .22, .14, .02)], [.045, .036], DARK)
    put(m, blob([(f(0, -.03, .92), f(0, .0, 1.08), .135, .13), (f(0, .0, 1.08), f(0, .02, 1.36), .13, .145), (f(.13, .02, 1.40), f(-.13, .02, 1.40), .075, .075)], .014, .04), SUIT); put(m, blob([(f(0, .0, 1.10), f(0, .02, 1.34), .155, .165)], .014, .04), vest); put(m, blob([(f(0, .05, .93), f(0, .05, .95), .125, .125)], .014, .02), (232, 92, 44))
    limb(m, [f(.17, .02, 1.40), f(.32, .22, 1.20), f(.30, .48, 1.16)], [.058, .046, .036], SUIT); limb(m, [f(-.17, .02, 1.40), f(-.40, -.02, 1.56), f(-.62, .02, 1.74)], [.058, .046, .036], SUIT); [put(m, blob([(p, p + [0, 0, .04], .042, .038)], .010, .01), SKIN) for p in (f(.30, .53, 1.15), f(-.66, .02, 1.77))]
    put(m, blob([(f(0, .03, 1.46), f(0, .05, 1.54), .05, .05), (f(0, .07, 1.61), f(0, .08, 1.66), .088, .088)], .008, .02), SKIN); put(m, blob([(f(0, .04, 1.67), f(0, .05, 1.71), .108, .104)], .008, .02), (250, 250, 250) if wire else (222, 48, 44)); put(m, blob([(f(-.055, .155, 1.655), f(.055, .155, 1.655), .026, .026)], .006, .005), DARK)
    if wire: p = np.array([MAST - .10, 0, 6.0]) - [x0, -RAIL * s, EDGE]; R = Rotation.from_euler('x', s * 62, degrees=True).as_matrix(); put(m, tube([f(0, .14, .97), p @ R], .007, 5), (176, 184, 196)); put(m, tube([f(.30, .53, 1.17), (np.array([1.6, .3 * s, .9]) - [x0, -RAIL * s, EDGE]) @ R], .008, 5), (90, 200, 110))
    O.update(m.out(name + '_' + 'rl'[s < 0]))
def helm(s):
    """Hands of the one who steers; origin at the eyes, axes of the boat, sitting on the right for s = 1."""
    m = Mesh(); f = lambda *p: np.array([p[0], p[1] * s, p[2]], float); a, b = f(.60, .06, -.40), f(.46, .47, -.43)
    for h, d, q in ((a, f(.6, .5, .15), f(.02, -.16, -.36)), (b, f(.85, .2, .2), f(.02, .22, -.36))): put(m, blob(hand(h, unit(d), unit(f(-.3, -.3, 1)), 1.05), .0045, .005), DARK); w = h - .075 * unit(d); limb(m, [w, w * .5 + q * .5 + f(0, -.05 if h is a else .05, -.05), q], [.032, .044, .056], (222, 48, 44)); limb(m, [w, w + .035 * unit(q - w)], [.036, .038], WHITE)
    put(m, tube([a + f(-.05, -.12, -.30), a, f(1.0, 1.95, -1.18)], .009, 6), (236, 214, 90)); put(m, tube([b + f(.16, -.18, .055), b, f(-.55, 2.0, -.92)], .013, 6), CARBON); O.update(m.out('helm_' + 'rl'[s < 0]))
def ropes(s):
    """For the cut with nobody on board: the gennaker's sheet to a block on the lee rail and home to the mast, the tiller's extension laid on the weather rail."""
    m = Mesh(); f = lambda *p: np.array([p[0], p[1] * s, p[2]], float); b = f(-1.35, 1.20, .74); put(m, tube([CLEW * [1, s, 1], b, f(-.60, .55, .60), f(.55, .10, .62)], .012, 6), (90, 200, 110)); put(m, blob([(b - [0, 0, .06], b + [0, 0, .01], .045, .04)], .008, .01), DARK); put(m, tube([[-1.47, 0, .60], f(-1.10, -.55, .72), f(-.72, -1.22, .74)], .013, 6), CARBON); O.update(m.out('rope_' + 'rl'[s < 0]))
def mini(s, crew=True):
    k = 'rl'[s < 0]; m = Mesh(); h = lambda n, R, p: m.add(O[n + '_v'] @ R.T + p, O[n + '_f'], col=O[n + '_a_col']); r = lambda ax, d: Rotation.from_euler(ax, d, degrees=True).as_matrix(); h('hull', np.eye(3), 0); h('main_' + k, r('z', -50 * s), NECK); h('gen_' + k, np.eye(3), TACK); [h(q + k, r('x', a * s), [x, -RAIL * s, EDGE]) for q, a, x in (('crew_', 62, CREW), ('mate_', 56, MATE)) if crew]; O.update(m.out(('mini_' if crew else 'solo_') + k))
CREW, MATE = .80, -1.05
if __name__ == '__main__':
    hull()
    for s in (1, -1): main(s); gennaker(s); sailor('crew', s, (250, 204, 40), True, CREW); sailor('mate', s, (90, 200, 110), False, MATE); helm(s); ropes(s); mini(s); mini(s, False)
    np.savez(f'{GEO}/sail.npz', **O); print({k[:-2]: len(v) for k, v in O.items() if k.endswith('_v')})
