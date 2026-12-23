"""The panoramic stretch of Alte Landstrasse south of the church, for the start of the intro -> build/geo/alte.npz: carriageway, the marked parking bays on
the side of the lake, pavement, kerbs, the wall uphill and its little pavilion; the Alps over the lake once more in finer steps; and the cyclist seen from
outside, in pieces, so that the legs can turn. P, Z, N, S: the middle of the road, metres from the fork at the chapel; N points uphill (right, riding south)."""
import glob, json
import rasterio
from rasterio.enums import Resampling
from scipy.ndimage import gaussian_filter1d as gf
from geo_props import blob, chain
from geo_town import ribbon
from geo_sail import FONT
from pov_props import put, bx, limb, SKIN, DARK, WHITE, RED, BLUE, YEL
import people as PE
from people import Fig
from common import *

O = {}; r = np.load(f'{GEO}/rasters.npz'); DT = Raster(r['dtm']); W2 = 2.75; BAY = (102., 180.); BAYS = np.arange(BAY[0], BAY[1] + .1, 6.); OUTER = 5.05
CARS = [(2, 'hatch', 'c_white'), (5, 'mx5', 'c_blue'), (6, 'hatch', 'c_grey'), (8, 'hatch', 'c_silver'), (11, 'hatch', 'soulred')]; LAMPS = (98., 150., 214., 262., 306.)


def middle():
    A = [np.array(x['geometry']['coordinates'][0])[:, :2] - ORG[:2] for x in json.load(open(f'{DATA}/roads.json')) if x['properties'].get('strassenname') == 'Alte Landstrasse']; k = lambda p: tuple(np.round(p, 1)); at = min((k(q[i]) for q in A for i in (0, -1)), key=lambda e: np.hypot(e[0] - 35, e[1] + 12)); way = []
    while at[1] > -480: q = next(q for q in [*A, *[q[::-1] for q in A]] if k(q[0]) == at and q[-1][1] < q[0][1]); way += list(q); at = k(q[-1])
    P, s = resample(np.array(way), .5); P = np.stack([gf(P[:, j], 9, mode='nearest') for j in (0, 1)], 1); P, s = resample(P, .5); t = unit(gf(np.gradient(P, axis=0), 4, axis=0, mode='nearest')); return P, s, np.stack([t[:, 1], -t[:, 0]], 1), gf(DT(P[:, 0], P[:, 1]) + .13, 10, mode='nearest')
P, S, N, Z = middle()
at = lambda s, right=0., up=0.: np.array([np.interp(s, S, P[:, 0]) + right * np.interp(s, S, N[:, 0]), np.interp(s, S, P[:, 1]) + right * np.interp(s, S, N[:, 1]), np.interp(s, S, Z) + up])


def road():
    m = Mesh(); off = 500.                                 # the painter dashes the middle where the running metre is between 380 and 1384
    def strip(a, b, cols, part): k = (S >= a) & (S <= b); o = np.ones(k.sum()); ribbon(m, P[k], Z[k], N[k], S[k] + off, [(x * o, h * o) for x, h in cols], part)
    right = [(0, .05), (W2, .0), (W2 + .02, .11), (W2 + .18, .11), (W2 + .24, -.5)]; rp = [0, 1, 1, 1]
    strip(40, BAY[0], [(-OUTER - .1, -.5), (-OUTER, .13), (-W2 - .18, .11), (-W2 - .02, .11), (-W2, 0), *right], [2, 2, 1, 1, 0, *rp]); strip(BAY[0], BAY[1], [(-OUTER - .24, -.5), (-OUTER - .18, .11), (-OUTER - .02, .11), (-OUTER, .0), (-W2, .02), *right], [1, 1, 1, 0, 0, *rp]); strip(BAY[1], 400, [(-W2 - .24, -.5), (-W2 - .18, .11), (-W2 - .02, .11), (-W2, 0), *right], [1, 1, 1, 0, *rp])
    o = m.out('road'); f = o['road_f']; k = o['road_a_part'][f[:, 0]] < .5
    for nm, q in (('asphalt', k), ('paving', ~k)): O.update({f'{nm}_v': o['road_v'], f'{nm}_f': f[q], f'{nm}_uv': o['road_uv'], f'{nm}_a_part': o['road_a_part']})
    m = Mesh(); f = np.array([[0, 1, 2, 3]])               # white lines of the bays
    def line(a, ra, b, rb, w=.06):
        p, q = at(a, ra, .045 - .02 * min(abs(ra) / W2, 1)), at(b, rb, .045 - .02 * min(abs(rb) / W2, 1)); d = unit(q - p); n = unit(np.cross([0, 0, 1.], d)) * w; V = np.array([p - n, q - n, q + n, p + n]) + [0, 0, .012]; m.add(V, f, col=np.tile(lin_(250, 251, 252), (4, 1)))
    for s in BAYS: line(s, -W2 + .05, s, -OUTER + .1); [line(s + a, -W2, s + b, -W2) for a, b in ((-.6, .6),) if BAY[0] < s < BAY[1]]
    for s in np.arange(BAY[0], BAY[1] - 1, 3.): line(s + .75, -W2, s + 2.25, -W2, .05)
    O.update(m.out('mark')); m = Mesh(); k = (S >= 99) & (S <= 186); o = np.ones(k.sum()); h = .95 + .25 * ss(120, 150, S[k]); ribbon(m, P[k], Z[k], N[k], S[k], [((W2 + .62) * o, -.4 * o), ((W2 + .66) * o, h), ((W2 + .60) * o, h), ((W2 + .60) * o, h + .09), ((W2 + 1.0) * o, h + .09), ((W2 + 1.0) * o, -.4 * o)], [5, 4, 4, 4, 5]); O.update(m.out('wall'))
    m = Mesh(); c = at(121.5, 6.6); a = np.array([*N[np.argmin(abs(S - 121.5))], 0]); b = np.array([-a[1], a[0], 0]); bx(m, (-1.7, -1.7, -.6), (1.7, 1.7, 2.7), (240, 230, 206), c, a, b); bx(m, (-1.74, -.55, 1.0), (-1.70, .55, 2.0), (52, 70, 104), c, a, b); bx(m, (-1.76, -.66, .94), (-1.72, .66, 1.0), WHITE, c, a, b); [bx(m, (-1.78, y - .22, .98), (-1.72, y + .22, 2.02), (52, 96, 70), c, a, b) for y in (-.80, .80)]          # the pavilion on the wall
    e = [c + a * x * 2.15 + b * y * 2.15 + [0, 0, 2.62] for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; top = c + [0, 0, 4.6]
    for j in range(4):
        V = np.array([e[j], e[(j + 1) % 4], top, top]); n = np.cross(V[1] - V[0], V[2] - V[0]); m.add(V, [[0, 1, 2, 2]] if n[2] > 0 else [[1, 0, 2, 2]], col=np.tile(lin_(150, 84, 58), (4, 1)))
    put(m, blob([(top, top + [0, 0, .25], .10, .05)], .02, .02), (90, 96, 106)); O.update(m.out('house'))
def lin_(*c): return (np.array(c, float) / 255) ** 2.2


# ---------------------------------------------------------------- the cyclist seen by others; x ahead, y left, origin on the ground between the wheels
HIP, BB, CR, L1, L2 = np.array([-.13, .085, .985]), np.array([.01, .10, .275]), .17, .435, .445
def knee(ph, side):
    """Hip, knee and ankle of one leg for the crank angle ph; the other leg is half a turn away."""
    ph = np.asarray(ph, float) + (0 if side > 0 else np.pi); s = np.array([1, side, 1]); h = np.broadcast_to(HIP * s, (*ph.shape, 3)); a = np.stack([BB[0] + CR * np.sin(ph) - .055, np.full(ph.shape, side * BB[1]), BB[2] + CR * np.cos(ph) + .085], -1); d = a - h; D = np.linalg.norm(d, axis=-1); c = (L1 ** 2 + D ** 2 - L2 ** 2) / (2 * D); q = np.sqrt(np.maximum(L1 ** 2 - c ** 2, 0)); e = d / D[..., None]; f = np.cross(e, np.array([0, 1., 0])); return h, h + e * c[..., None] + f * q[..., None], a
def cyclist():
    b = Fig(); J, sk = (34, 92, 214), PE.TONES[0]; ax = unit([.20, 0, .24])
    def jersey(v, c):
        t = (v - [-.08, 0, 1.12]) @ ax; q = v[:, 2] - v[:, 0] * .8; c = np.where(((t > .145) & (t < .215))[:, None], np.array([246., 248, 250]), c); c = np.where(((t > .228) & (t < .243))[:, None], np.array([250., 204, 40]), c); return np.where(((np.abs(v[:, 1]) > .118) & (t < .135) & (q < 1.17))[:, None], np.array([24., 58, 140]), c)
    b.body([([-.16, .03, 1.0], [-.09, .04, 1.12], .100, .104), ([-.16, -.03, 1.0], [-.09, -.04, 1.12], .100, .104), ([-.09, .04, 1.12], [.10, .058, 1.345], .104, .100), ([-.09, -.04, 1.12], [.10, -.058, 1.345], .104, .100), ([.11, .115, 1.355], [.11, -.115, 1.355], .074, .074)], .0085, .030, J, 0., jersey)
    b.body([([.135, .022, 1.425], [.135, -.022, 1.425], .050, .050)], .006, .008, (246, 248, 250)); b.body([([-.17, .062, .975], [-.10, .062, 1.03], .112, .112), ([-.17, -.062, .975], [-.10, -.062, 1.03], .112, .112)], .009, .02, DARK)
    for s in (1, -1):
        b.body(chain([[.115, .160 * s, 1.36], [.235, .238 * s, 1.185]], [.066, .055]), .006, .01, J); b.body([([.228, .234 * s, 1.196], [.236, .239 * s, 1.184], .0580, .0575)], .004, .003, (250, 204, 40)); b.body(chain([[.225, .232 * s, 1.20], [.262, .240 * s, 1.150], [.385, .232 * s, 1.074]], [.046, .043, .030]), .005, .01, sk, 1.); b.body([([.372, .233 * s, 1.080], [.384, .232 * s, 1.074], .0345, .0340)], .004, .004, (34, 92, 214))
        PE.hand(b, [.385, .232 * s, 1.074], [.90, -.05 * s, -.42], [.38, .1 * s, .92], s, (46, 48, 30), ((.7, .7, -.25), (.9, .3, -.3), (.9, 0, -.4)), .4, (44, 50, 62), 1.10, .0032, False)
    b.body([([.125, 0, 1.42], [.185, 0, 1.52], .050, .046)], .006, .01, sk, 1.); tilt = np.array([[.985, 0, .174], [0, 1, 0], [-.174, 0, .985]]); PE.head(b, [.205, 0, 1.565], sk, 'brown', 'cap', .0065, M=tilt, glasses=(28, 32, 44)); sh = lambda *p: tilt @ np.array(p, float) + [.205, 0, 1.565]
    W_, D_ = (246, 248, 250), (44, 54, 74)
    def shell(v, c):
        p = (v - [.205, 0, 1.565]) @ tilt; y = np.abs(p[:, 1]); vent = (p[:, 2] > .078 + .10 * y) & (p[:, 0] > -.135 + y * .5) & (p[:, 0] < .085) & (np.abs(((p[:, 1] + .0165) % .033) - .0165) < .0078 - .02 * np.clip(np.abs(p[:, 0] + .02) - .06, 0, 1)) & (y < .085); return np.where(vent[:, None], np.array(D_, float), np.where(((p[:, 2] < .066) & (p[:, 0] < -.03))[:, None], np.array([34., 92, 214]), c))
    b.body([(sh(-.045, .030, .066), sh(.045, .024, .078), .093, .084), (sh(-.045, -.030, .066), sh(.045, -.024, .078), .093, .084), (sh(-.115, 0, .066), sh(-.060, 0, .072), .062, .090)], .0055, .02, W_, 0., shell); b.body([(sh(.105, .035, .078), sh(.105, -.035, .078), .016, .016)], .005, .008, D_)
    for s in (1, -1): put(b, tube([sh(.02, .098 * s, .055), sh(.028, .092 * s, -.03), sh(.045, .045 * s, -.105)], .0045, 5), D_)
    for y in (-.078, 0, .078): bx(b, (-.018, -.034, -.055), (.018, .034, .050), (28, 76, 184), (-.188 + .012, y, 1.128 - abs(y) * .3), unit([.86, 0, -.5]), [0, 1, 0], unit([.5, 0, .86])); bx(b, (-.0195, -.034, .040), (.019, .034, .052), W_, (-.188 + .012, y, 1.128 - abs(y) * .3), unit([.86, 0, -.5]), [0, 1, 0], unit([.5, 0, .86]))
    red = lambda p, q, rr: put(b, tube([p, q], rr, 8), RED); T_ = [BB * [1, 0, 1], [-.155, 0, .80], [.43, 0, .83], [.455, 0, .70]]
    red(T_[0], T_[1], .017); red(T_[1], T_[2], .016); red(T_[0], T_[3], .021); red(T_[2], T_[3], .021)
    for s in (1, -1): put(b, tube([[BB[0], .03 * s, BB[2]], [-.40, .062 * s, .3405]], .010, 6), RED); put(b, tube([[-.15, .02 * s, .78], [-.40, .062 * s, .3405]], .008, 6), RED); put(b, tube([[.465, .045 * s, .68], [.60, .055 * s, .3405]], .012, 6), DARK); put(b, tube([[.40, 0, .955], [.41, .19 * s, .96], [.44, .215 * s, .985], [.46, .22 * s, 1.03]], .014, 6), DARK); put(b, tube([[.44, .215 * s, .985], [.50, .22 * s, .93], [.47, .225 * s, .84], [.40, .228 * s, .82]], .013, 6), DARK)
    put(b, tube([[.43, 0, .83], [.40, 0, .955]], .017, 6), DARK); put(b, tube([[-.155, 0, .80], [-.175, 0, .905]], .013, 6), DARK); put(b, blob([([-.28, 0, .925], [-.02, 0, .925], .055, .022)], .007, .01), (30, 34, 42)); bx(b, (-.012, -.018, -.03), (.012, .018, .03), (255, 60, 50), (-.215, 0, .80))
    for x in (.60, -.40):
        a = np.linspace(0, 2 * np.pi, 41); put(b, tube(np.stack([x + .325 * np.cos(a), 0 * a, .3405 + .325 * np.sin(a)], 1), .0155, 6), (30, 34, 42)); put(b, tube(np.stack([x + .295 * np.cos(a), 0 * a, .3405 + .295 * np.sin(a)], 1), .013, 5), (70, 78, 92)); put(b, blob([([x, -.045, .3405], [x, .045, .3405], .022, .022)], .006, .004), (150, 156, 166))
        for g in np.linspace(0, np.pi, 8)[:-1]: put(b, tube([[x - .29 * np.cos(g), 0, .3405 - .29 * np.sin(g)], [x + .29 * np.cos(g), 0, .3405 + .29 * np.sin(g)]], .0022, 4), (170, 178, 188))
    a = np.linspace(0, 2 * np.pi, 25); put(b, tube(np.stack([BB[0] + .09 * np.cos(a), 0 * a - .045, BB[2] + .09 * np.sin(a)], 1), .006, 5), (120, 128, 140)); O.update(b.out('cyb'))
    m = Fig(); m.body(chain([[0, 0, 0], [.006, 0, -L1 * .5], [0, 0, -L1 * .60]], [.090, .078, .073]), .007, .01, DARK, 0., lambda v, c: np.where((np.abs(v[:, 2] + L1 * .60) < .022)[:, None], np.array([34., 92, 214]), c)); m.body(chain([[0, 0, -L1 * .55], [.004, 0, -L1 * .85], [.004, 0, -L1]], [.067, .054, .053]), .006, .012, sk, 1.); O.update(m.out('cyt'))       # thigh, shank and shoe: hang down from their joint
    m = Fig(); m.body([([.006, 0, 0], [-.004, 0, -.05], .053, .048), ([-.004, 0, -.05], [-.030, .010, -.13], .046, .050), ([-.004, 0, -.05], [-.030, -.010, -.13], .046, .048), ([-.026, 0, -.13], [-.004, 0, -L2 * .74], .050, .034)], .006, .014, sk, 1.); m.body([([-.004, 0, -L2 * .72], [0, 0, -L2 + .02], .0375, .0365)], .005, .006, WHITE, 0., lambda v, c: np.where((np.abs(v[:, 2] + L2 * .76) < .008)[:, None], np.array([34., 92, 214]), c)); m.body(chain([[-.045, 0, -L2 - .030], [.05, 0, -L2 - .046], [.15, 0, -L2 - .058]], [.036, .040, .030]), .006, .008, (240, 242, 246), 0., lambda v, c: np.where((v[:, 2] < -L2 - .074)[:, None], np.array([44., 50, 62]), np.where(((np.abs(((v[:, 0] * 30) % 1) - .5) < .16) & (v[:, 0] > .0) & (v[:, 0] < .10) & (v[:, 2] > -L2 - .035))[:, None], np.array([34., 92, 214]), c))); O.update(m.out('cys'))
    m = Fig(); [put(m, tube([[0, .055 * s, 0], [0, .06 * s, CR * s]], .011, 6), DARK) for s in (1, -1)]; [bx(m, (-.045, .06, -.012), (.045, .145, .008), DARK, (0, 0, CR)) if s > 0 else bx(m, (-.045, -.145, -.008), (.045, -.06, .012), DARK, (0, 0, -CR)) for s in (1, -1)]; O.update(m.out('cyc_'))
    # the same in one piece, for the diorama and for the driver of the train
    m = Fig(); h = lambda k, M, p: m.add(O[k + '_v'] @ M.T + p, O[k + '_f'], sk=O[k + '_a_sk'], col=O[k + '_a_col']); h('cyb', np.eye(3), 0)
    for s in (1, -1): a, k, e = knee(.9, s); h('cyt', bone(a, k), a); h('cys', bone(k, e), k)
    O.update(m.out('cyc'))
def bone(a, b): z = unit(a - b); y = np.broadcast_to([0, 1., 0], z.shape); x = unit(np.cross(y, z)); return np.stack([x, np.cross(z, x), z], -1)


def front():
    """The face of the S8, drawn cell by cell on the nose of its first car: windscreen with the driver behind it, lamps, the sign with the number of the line."""
    m = Mesh(); d = .0175; W, H = 132, 124; q = np.array([[12.42, 1.62], [12.42, 3.06], [11.93, 3.74], [11.70, 3.98]]); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]; h = np.arange(H + 1) * d; X, Z_ = np.interp(h, L, q[:, 0]), np.interp(h, L, q[:, 1]); y, s = np.meshgrid((np.arange(W) + .5) * d - W * d / 2, (np.arange(H) + .5) * d); c = np.zeros((H, W, 3)); put_ = lambda k, col: c.__setitem__(k, col); el = lambda y0, s0, a, b: ((y - y0) / a) ** 2 + ((s - s0) / b) ** 2 < 1
    c[:] = np.array([24, 36, 60]) + (s[..., None] / 2.1) ** 1.5 * np.array([34, 62, 92]); put_(((y * .8 + s) % 1.7 > 1.18) & ((y * .8 + s) % 1.7 < 1.42) & (s > .3), (92, 128, 168)); p = Fig(); PE.person(p, 0, 'brown', 'short', WHITE, None, (38, 56, 112), arms=([.10, .30, 1.13], [.38, .25, 1.06]) and (([.10, .30, 1.13], [.38, .26, 1.08]), ([.10, .30, 1.13], [.38, .26, 1.08])), sleeve='long', coat=(38, 58, 118), tie=(204, 40, 44), hat='driver', h=.008); G = PE.portrait(p, 0., [0, 0, 1.42], W * d / 1.42, W, H); G = G[::-1][:, ::1]; o_ = int(round(.76 / d)) - H // 2; j = np.arange(H) - o_ ; ok = (j >= 0) & (j < H); on = np.zeros((H, W), bool); on[ok] = G[j[ok], :, 3] > 0; c[ok] = np.where(on[ok][..., None], G[j[ok], :, :3], c[ok]); glare = ((y * .8 + s) % 1.7 > 1.18) & ((y * .8 + s) % 1.7 < 1.42) & on & (s < .62); c[glare] = c[glare] * .72 + np.array([60, 84, 108]) * .5
    put_(s < .16 + .04 * np.cos(y * 2), (30, 34, 44)); k = np.abs((s - .16) - (y + .85) * .62) < .024; put_(k & (y > -.85) & (y < .25), (12, 14, 20)); put_(s > 1.72, (16, 18, 24))
    for a, g in enumerate(('S', '8')):
        G = FONT[g].split()
        for r in range(7):
            for i in range(5):
                if G[r][i] == '1':
                    D2 = .035; put_((np.abs(y - (a * 6 + i - 5) * D2) < D2 / 2) & (np.abs(s - (1.76 + (6 - r) * D2 + D2 / 2)) < D2 / 2), (255, 176, 40))
    rim = (np.abs(y) > W * d / 2 - .06) | (s < .05) | (s > H * d - .05) | ((np.abs(y) - (W * d / 2 - .16)) + (s - (H * d - .16)) > .09); put_(rim, (18, 22, 32)); drop = (np.abs(y) - (W * d / 2 - .16)) + (s - (H * d - .16)) > .16
    for j in range(H):
        for i in range(W):
            if not drop[j, i]: a, b = i * d - W * d / 2, (i + 1) * d - W * d / 2; m.add([[X[j], a, Z_[j]], [X[j], b, Z_[j]], [X[j + 1], b, Z_[j + 1]], [X[j + 1], a, Z_[j + 1]]], [[0, 1, 2, 3]], col=np.tile(lin_(*c[j, i]), (4, 1)))
    for y0 in (-.92, .92): bx(m, (0, -.24, -.12), (.02, .24, .12), (30, 34, 44), (12.42, y0, 1.28)); bx(m, (.02, -.19, -.075), (.04, .02, .075), (255, 252, 232), (12.42, y0, 1.28)); bx(m, (.02, .06, -.075), (.04, .19, .075), (214, 40, 40), (12.42, y0, 1.28))
    bx(m, (0, -1.22, -.17), (.03, 1.22, .17), (214, 40, 40), (12.40, 0, .86)); bx(m, (0, -.16, -.055), (.03, .16, .055), (255, 252, 232), (11.60, 0, 4.13)); bx(m, (0, -.18, -.18), (.22, .18, .10), (40, 46, 56), (12.36, 0, .62)); O.update(m.out('front'))


def vista():
    x0, x1, y0, y1, d = 2000., 42000., -62000., -5000., 50.; p = glob.glob(f'{DATA}/dhm/*/dhm25_grid_raster.asc')[0]
    with rasterio.open(p) as f: w = rasterio.windows.from_bounds(x0 + 683700, y0 + 241550, x1 + 683700, y1 + 241550, f.transform); a = f.read(1, window=w, out_shape=(int((y1 - y0) / d), int((x1 - x0) / d)), resampling=Resampling.average)
    h, w = a.shape; x, y = x0 + (np.arange(w) + .5) * d, y1 - (np.arange(h) + .5) * d; a = np.where(a < 100, 400, a).astype(float); z = a - 400 - (x[None] ** 2 + y[:, None] ** 2) / (2 * 7.4e6) - 6; X, Y = np.meshgrid(x, y); i, j = np.mgrid[0:h - 1, 0:w - 1]; q = (i * w + j).ravel(); az = np.degrees(np.arctan2(X, -Y)).ravel()[q]; q = q[(az > 14) & (az < 60)]; f = np.stack([q, q + w, q + w + 1, q + 1], -1); u = np.unique(f); r_ = np.zeros(h * w, int); r_[u] = np.arange(len(u)); m = Mesh(); m.add(np.stack([X, Y, z], -1).reshape(-1, 3)[u], r_[f], np.zeros((len(u), 2)), alt=a.reshape(-1)[u].astype(np.float32)); O.update(m.out('vista')); print('vista', len(f)); O['vista_box'] = np.array([x0 + 200, x1 - 200, y0 + 200, y1 - 200])


if __name__ == '__main__': road(); cyclist(); front(); vista(); np.savez(f'{GEO}/alte.npz', P=P, S=S, N=N, Z=Z, **O); print({k[:-2]: len(v) for k, v in O.items() if k.endswith('_v')}, 'road', S[-1])
