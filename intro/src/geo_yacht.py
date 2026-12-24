"""The boat of the intro in its last cut (RIDE_BOAT=yacht) -> build/geo/yacht.npz: a classic little sloop, white hull, varnished deck, two plain cream sails. x ahead, y left, z up,
origin on the waterline amidships. What changes sides in a gybe exists twice: _r for the wind from the right, _l for the left."""
from geo_props import blob
from geo_sail import cloth, lin_
from pov_props import put, bx, lin
from common import *

O = {}; LEN = 3.4; MAST = .6; NECK = np.array([MAST, 0, 1.78]); TACK, TOP, CLEW = np.array([3.32, 0, 1.12]), np.array([.72, 0, 8.3]), np.array([.30, 1.45, 1.50]); LUFF = unit(TOP - TACK); BOOM, HEAD = 3.15, 9.5
CREAM, HULL, WOOD, DARKW, ROPE, STEEL, RED = (253, 250, 240), (249, 246, 238), (212, 154, 96), (146, 94, 58), (232, 216, 176), (188, 194, 202), (214, 40, 38)
CREW = MATE = 0.; RAIL, EDGE = 1.1, .82                                       # nobody is on board; kept for pov.py
half = lambda a: 1.15 * (1 - np.clip(a, 0, 1) ** 2.2) * (1 - .25 * np.clip(-a, 0, 1) ** 2); sheer = lambda a: .80 + .25 * np.maximum(a, 0) ** 2 + .05 * np.maximum(-a, 0) ** 2


def grid(m, X, c): cloth(m, X, np.broadcast_to(np.asarray(c, float), (X.shape[0] - 1, X.shape[1] - 1, 3)).copy())
def hull():
    m = Mesh(); n = 45; a = np.linspace(-1, 1, n); x = LEN * a; q = np.linspace(0, 1, 9); band = np.array([HULL] * 8, float); band[0] = band[1] = (150, 62, 48); band[2] = (252, 250, 246); band[7] = DARKW
    for s in (1, -1): X = np.stack([np.repeat(x[:, None], 9, 1), s * half(a)[:, None] * (.35 + .65 * q ** .6), -.35 + (sheer(a)[:, None] + .35) * q], -1); grid(m, X if s < 0 else X[:, ::-1], np.repeat((band if s < 0 else band[::-1])[None], n - 1, 0))
    e = np.linspace(-1, 1, 9); T = np.stack([0 * q[:, None] - LEN + 0 * e, half(-1.) * e * (.35 + .65 * q[:, None] ** .6), -.35 + (sheer(-1.) + .35) * q[:, None] + 0 * e], -1); grid(m, T, HULL)
    N = 23; e = np.linspace(-1, 1, N); wd = half(a) * .995; Y = wd[:, None] * e; Z = sheer(a)[:, None] + .035 * (1 - e ** 2); c = np.zeros((n - 1, N - 1, 3)); c[:, ::2] = WOOD; c[:, 1::2] = (196, 138, 84); c[:, [0, -1]] = DARKW; am = (a[1:] + a[:-1]) / 2 * LEN; well = (am > -2.55) & (am < -.45)
    X = np.stack([np.repeat(x[:, None], N, 1), Y, Z], -1); yc = np.abs(X[:-1, :-1, 1] + X[1:, 1:, 1]) / 2; hole = well[:, None] & (yc < .60); V = np.stack([X[:-1, :-1], X[1:, :-1], X[1:, 1:], X[:-1, 1:]], 2)[~hole].reshape(-1, 3); m.add(V, np.arange(len(V)).reshape(-1, 4), col=np.repeat(lin_(c[~hole]), 4, 0))
    x0, x1, w = -2.62, -.40, .62; T = lambda P, r, col: put(m, tube(np.array(P, float), r, 7), col)
    for y in np.arange(-.60, .60, .1): bx(m, (x0, y + .006, .28), (x1, y + .094, .32), WOOD if int(round(y * 10)) % 2 else (206, 150, 98))       # the floor of the cockpit, its benches and the coaming round it
    bx(m, (x0, -.61, .24), (x1, .61, .285), DARKW)
    for s in (1, -1): bx(m, (x0, min(s * .36, s * w), .54), (x1, max(s * .36, s * w), .58), (206, 150, 98)); bx(m, (x0, min(s * .35, s * .37), .30), (x1, max(s * .35, s * .37), .55), HULL); bx(m, (x0 - .03, min(s * w, s * (w + .045)), .30), (x1 + .03, max(s * w, s * (w + .045)), .99), DARKW)
    bx(m, (x0 - .04, -w, .30), (x0, w, .97), DARKW); bx(m, (x1, -w, .30), (x1 + .04, w, .99), DARKW)
    k = 13; u = np.linspace(-.30, 2.05, k); cw = .60 - .30 * ((u + .30) / 2.35) ** 1.6; ch = .36 - .16 * ((u + .30) / 2.35); zb = sheer(u / LEN); e = np.linspace(-1, 1, 9)       # a low white cabin with a varnished lid and two portholes a side
    for s in (1, -1): X = np.stack([np.stack([u, s * cw * 1.04, zb], 1), np.stack([u, s * cw, zb + ch], 1)], 1); grid(m, X if s < 0 else X[:, ::-1], HULL); [put(m, blob([([p, s * (np.interp(p, u, cw) * 1.02 + .004), np.interp(p, u, zb + ch * .52)], [p + .001, s * (np.interp(p, u, cw) * 1.02 + .004), np.interp(p, u, zb + ch * .52)], .075, .075)], .012, .004), (58, 84, 112)) for p in (.25, .95)]
    grid(m, np.stack([np.repeat(u[:, None], 9, 1), cw[:, None] * e * 1.05, (zb + ch)[:, None] + .05 * (1 - e ** 2)], -1), (252, 250, 244)); [grid(m, np.stack([np.full((2, 9), p), np.array([[1.03], [1.]]) * w_ * e, np.array([[z_], [z_ + h_]]) + .05 * (1 - e ** 2) * np.array([[0], [1]])], -1), HULL) for p, w_, z_, h_ in ((u[0], cw[0], zb[0], ch[0]), (u[-1], cw[-1], zb[-1], ch[-1]))]; bx(m, (-.32, -.26, .86), (-.29, .26, 1.18), DARKW); bx(m, (-.28, -.27, 1.19), (.26, .27, 1.235), WOOD)
    T([[MAST, 0, .8], [MAST, 0, 5.2], [MAST - .02, 0, HEAD + .15]], .058, (172, 116, 72)); put(m, blob([([MAST - .02, 0, HEAD + .19], [MAST - .02, 0, HEAD + .2], .07, .07)], .012, .01), (240, 196, 70)); T([[3.36, 0, 1.06], [MAST + .02, 0, 8.45]], .010, STEEL); T([[-3.36, 0, .88], [MAST - .06, 0, HEAD]], .007, STEEL)
    for s in (1, -1): T([[.42, s * 1.10, .82], [MAST - .03, s * .52, 5.6], [MAST, 0, 7.9]], .009, STEEL); T([[MAST, 0, 5.6], [MAST - .03, s * .52, 5.6]], .016, (172, 116, 72)); T([[.70, s * 1.09, .83], [MAST, 0, 5.4]], .007, STEEL); put(m, blob([([-.95, s * .76, .86], [-.95, s * .76, .98], .062, .05)], .012, .01), STEEL)
    T([[-3.30, 0, .98], [-2.95, 0, 1.06], [-2.05, 0, 1.12]], .026, WOOD); put(m, blob([([-2.10, 0, 1.12], [-1.98, 0, 1.13], .034, .03)], .008, .01), DARKW); T([[2.9, 0, 1.02], [3.42, 0, 1.12]], .035, DARKW)
    T([[-3.36, .42, .85], [-3.62, .42, 2.0]], .016, (240, 236, 226)); g = np.linspace(0, .60, 11); X = np.stack([np.stack([-3.44 - .13 * t - g * .96, .42 + .07 * np.sin(g * 9 + t), np.full(11, 1.30 + t * .62) - g * .22], 1) for t in np.linspace(0, 1, 11)]); i, j = np.mgrid[0:10, 0:10]; c = np.full((10, 10, 3), RED, float); c[((np.abs(i - 4.5) < 1.1) & (np.abs(j - 4.5) < 3.1)) | ((np.abs(i - 4.5) < 3.1) & (np.abs(j - 4.5) < 1.1))] = (252, 252, 252); cloth(m, X, c); O.update(m.out('hull'))
def plain(n, k, seams):
    """Cream cloth: a hem all round and hardly visible seams."""
    c = np.full((n - 1, k - 1, 3), CREAM, float); c[seams::seams] = (240, 235, 220); c[0] = c[:, -1] = (226, 219, 200); c[:, 0] = (214, 204, 182); return c
def main(s):
    """Mainsail and boom, pointing straight aft, belly to leeward (y > 0 for s = 1); origin at the gooseneck."""
    m = Mesh(); n, k = 61, 33; u, v = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, k), indexing='ij'); ch = (BOOM - .12) * (1 - u * .985) + .16 * np.sin(np.pi * u); tw = np.radians(12) * u; b = .24 * ch * np.sin(np.pi * v ** .8) * (.25 + .75 * np.sin(np.pi * np.clip(u * .8 + .1, 0, 1))); X = np.stack([-.07 - ch * v * np.cos(tw) + b * np.sin(tw), s * (ch * v * np.sin(tw) + b * np.cos(tw)), .09 + (HEAD - NECK[2] - .15) * u + .10 * v * (1 - u)], -1); cloth(m, X, plain(n, k, 10))
    put(m, tube([[.0, 0, 0], [-BOOM, 0, .10]], .045, 8), WOOD); put(m, blob([([-BOOM - .02, 0, .10], [-BOOM, 0, .10], .055, .055)], .01, .01), DARKW); an = np.radians(48 * s); R = np.array([[np.cos(an), -np.sin(an), 0], [np.sin(an), np.cos(an), 0], [0, 0, 1]]); put(m, tube([[-BOOM + .15, 0, .04], R @ (np.array([-2.35, 0, .62]) - NECK)], .012, 5), ROPE); put(m, tube([[-BOOM + .30, 0, .04], R @ (np.array([-2.30, .06 * s, .62]) - NECK)], .012, 5), ROPE); O.update(m.out('main_' + 'rl'[s < 0]))
def jib(s):
    """Origin at its tack."""
    n = 49; k = 29; u, v = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, k), indexing='ij'); up = u[..., None]; A = TACK * (1 - up) + TOP * up; B = CLEW * (1 - up) + (TOP - [.05, 0, 0]) * up; X = A * (1 - v[..., None]) + B * v[..., None] + (np.sin(np.pi * v ** .85) * np.sin(np.pi * np.clip(.14 + .80 * u, 0, 1)))[..., None] * [.22, .52, 0] - TACK; X[..., 1] *= s; m = Mesh(); cloth(m, X, plain(n, k, 9)); O.update(m.out('gen_' + 'rl'[s < 0]))
def ropes(s): m = Mesh(); f = lambda *p: np.array([p[0], p[1] * s, p[2]], float); put(m, tube([CLEW * [1, s, 1], f(-.55, .98, .92), f(-.93, .80, .93)], .013, 6), ROPE); put(m, tube([f(-.93, .74, .95), f(-1.3, .60, 1.0), f(-1.5, .45, .62)], .011, 6), ROPE); put(m, blob([(f(-.55, .98, .84), f(-.55, .98, .92), .05, .045)], .01, .01), DARKW); O.update(m.out('rope_' + 'rl'[s < 0]))
def mini(s):
    k = 'rl'[s < 0]; m = Mesh(); a = np.radians(-48 * s); R = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]]); h = lambda n, R, p: m.add(O[n + '_v'] @ R.T + p, O[n + '_f'], col=O[n + '_a_col']); h('hull', np.eye(3), 0); h('main_' + k, R, NECK); h('gen_' + k, np.eye(3), TACK); O.update(m.out('yacht_' + k))
if __name__ == '__main__':
    hull()
    for s in (1, -1): main(s); jib(s); ropes(s); mini(s)
    np.savez(f'{GEO}/yacht.npz', **O); print({k[:-2]: len(v) for k, v in O.items() if k.endswith('_v')})
