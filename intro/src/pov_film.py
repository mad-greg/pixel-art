"""python pov_film.py GBUFDIR ISODIR OUTDIR [step] [processes]
Cuts the intro together, 1260 frames on the beat: the fall into the town, the lake and the Alps drawn back to the rider, the train coming in, the chocolate maker, all with whips across the diorama between them, a quick-fire round, the leap, the lake from
below, and the title over the whole town."""
import functools, json, os, sys
import numba as nb
from people import raster
import px_iso as I
import px_pov as V
from px_pov import *
from px_film import pan
from pov_props import lin
from pov_tennis import DUST, world as at_court, BASE as COURT_AT, RC as COURT_M
from geo_tennis import limb

PATH = json.load(open(f'{BUILD}/{X.TRACK}_path.json')); BEAT = 10; IX = {n: i for i, n in enumerate(NAMES)}; UNDER = 4 * BEAT; HIT = int(TR['hit']); IW_, IH_ = 960, 560
RIDE = 8 * BEAT                                                               # so much of the ride is used
def timeline():
    o = []; iso = lambda c: [('iso', j) for j, q in enumerate(PATH) if q['cut'] == c]; take = lambda n: [('take', j) for j in range(START[IX[n]], START[IX[n] + 1])]
    o += iso('intro') + take('pano') + take('bike')[:RIDE] + take('trn') + take('cab') + iso('w5') + (take('cho') + take('chp') if os.environ.get('RIDE_SCENE') == 'choc' else take('ten') + take('tep'))
    for a, b in (('w2', 'boat'), ('w3', 'bird'), ('w4', 'run')): o += iso(a) + take(b)
    for b in ('bikex', 'cabx', 'boatx', 'birdx', 'leap'): o += take(b)
    return o + [('under', j) for j in range(UNDER)] + iso('outro')
big = lambda a: cv2.resize(a, None, fx=3, fy=3, interpolation=cv2.INTER_NEAREST).astype(np.float32)
def bloom(o): q = cv2.resize(np.maximum(o - .62, 0), (480, 270), interpolation=cv2.INTER_AREA); return o + cv2.resize(.20 * cv2.GaussianBlur(q, (0, 0), 5) + .15 * cv2.GaussianBlur(q, (0, 0), 24), (OW, OH))
def out8(o): return np.clip(o, 0, 1) ** (1 / 2.2) * 255
FOAM = np.array([[252, 254, 253], [214, 236, 236], [160, 206, 208], [232, 160, 122], [208, 112, 76], [246, 196, 164]], np.float32)          # foam, and the dust of the clay court


# ---------------------------------------------------------------- people and vehicles in the diorama: the same models, seen the way the diorama is drawn
@functools.lru_cache(16)
def model(kind):
    """Vertices, triangles, display colour per triangle."""
    A, B = (np.load(f'{GEO}/{n}.npz') for n in ('pov', 'props')); L = []; tri = lambda f: np.concatenate([f[:, [0, 1, 2]], f[f[:, 3] != f[:, 2]][:, [0, 2, 3]]])
    def put(d, k, c=None, mv=(0, 0, 0), flip=1): v = d[k + '_v'] * [1, flip, 1] + mv; f = tri(d[k + '_f']); q = d[k + '_a_col'][f].mean(1) ** (1 / 2.2) * 255 if c is None else np.tile(np.array(c, float), (len(f), 1)) if not callable(c) else c(d[k + '_uv'][f].mean(1)); L.append((v, f, q))
    if kind == 'boat': put(A, 'deck', (176, 88, 42)); [put(A, k) for k in ('hull', 'fit', 'jack', 'skipper')]
    elif kind[:-2] in ('skiff', 'solo'): put(np.load(f'{GEO}/sail.npz'), dict(skiff='mini_', solo='solo_')[kind[:-2]] + 'rl'[kind[-1] == 'b'])
    elif kind[:-2] == 'yacht': put(np.load(f'{GEO}/yacht.npz'), 'yacht_' + 'rl'[kind[-1] == 'b'])
    elif kind[:3] in ('srv', 'ret'):                       # a tennis player in the attitude of one moment, about the place they stand on
        i = int(START[IX['ten']]) + max(int(kind[3:]), 50 if kind[0] == 'r' else 0); at_ = RP[RIGS.index('tb_pel' if kind[0] == 's' else 'sa_pel'), i] * [1, 1, 0] + [0, 0, COURT_AT[2]]; Q = np.load(f'{GEO}/tennis.npz')
        for r in RIGS:
            if r[:3] in (('tb_',) if kind[0] == 's' else ('sa_', 'ta_')): put(Q, limb(r)); v, f, c = L[-1]; L[-1] = ((v @ RM[RIGS.index(r), i].T + RP[RIGS.index(r), i] - at_) @ COURT_M, f, c)
    elif kind == 'kite': [put(A, k, (150, 80, 48)) for k in ('torso',)]; put(A, 'head', (206, 200, 190)); wing = lambda u: np.where(u[:, 1:] > 2, (52, 44, 46), np.where(u[:, 1:] > 1, (206, 190, 170), (150, 82, 50))).astype(float); [(put(A, 'wing_in', wing, (0, s * .035, .05), s), put(A, 'wing_out', wing, (0, s * .44, .10), s)) for s in (1, -1)]
    elif kind in ('coach', 'cabcar'):
        k = 'coach' if kind == 'coach' else 'cab'; q = lambda u: (u[:, 1:] - .5) / 4.1; put(B, k + '_body', lambda u: np.where(q(u) < .12, (52, 62, 78), np.where((q(u) > .40) & (q(u) < .5), (28, 78, 168), np.where(q(u) > .86, (150, 158, 170), (244, 247, 250)))).astype(float)); put(B, k + '_glass', (30, 44, 70))
    else: put(np.load(f'{GEO}/alte.npz') if kind == 'cyc' else A, kind)
    n = np.cumsum([0] + [len(v) for v, _, _ in L]); return np.concatenate([v for v, _, _ in L]), np.concatenate([f + a for (_, f, _), a in zip(L, n)]), np.concatenate([c for _, _, c in L])
SIZE = dict(cyc=1.7, guy_run=1.7, kite=3., boat=1.25, skiff_a=1.25, skiff_b=1.25, solo_a=1.25, solo_b=1.25, yacht_a=1.35, yacht_b=1.35, srv0=1.5, srv99=1.5, ret0=1.5, ret99=1.5); LT = unit(-.55 * np.r_[I.ER, 0] - .30 * np.r_[I.ED, 0] + [0, 0, .8])
def paintin(w, f):
    """Paint the actors of path entry f into the world picture w (560, 960, 3), behind what stands in front of them."""
    img = np.zeros((IH_, IW_, 4)); zb = np.full((IH_, IW_), 1e9); sc = f['sc']; to = lambda p: (lambda X, Y, Z: np.stack([(X - f['cx']) * sc + IW_ / 2, (Y - f['cy']) * sc + IH_ / 2, Z], 1))(*I.proj(p))
    for kind, P, M in f['act']:
        c = to(np.array([P], float))[0]
        if not (-300 < c[0] < IW_ + 300 and -300 < c[1] < IH_ + 300): continue
        v, t, col = model(kind); M = np.array(M); p = v * SIZE.get(kind, 1.) @ M.T + P; q = to(p); n = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12; see = n @ (-np.r_[I.ED * I.CP, 0] + [0, 0, I.SP]); n = n * np.where(see < 0, -1, 1)[:, None]; l = n @ LT
        if kind in ('boat', 'skiff_a', 'skiff_b', 'solo_a', 'solo_b', 'yacht_a', 'yacht_b') and sc > .2:                     # a wake on the water
            g = np.random.default_rng(int(f['t'] * 12)); u = g.random(900); s = np.where(g.random(900) < .5, 1, -1); b = np.stack([2.2 - 24 * u, s * (.9 + 6 * u ** .8) + g.normal(0, .25 + .8 * u), 0 * u], 1)[g.random(900) > u * .8]; yaw = np.arctan2(M[1, 0], M[0, 0]); b = b @ np.array([[np.cos(yaw), np.sin(yaw), 0], [-np.sin(yaw), np.cos(yaw), 0], [0, 0, 1]]) + [*P[:2], LAKE + .1]; X = to(b).astype(int); k = (X[:, 0] >= 0) & (X[:, 0] < IW_ - 1) & (X[:, 1] >= 0) & (X[:, 1] < IH_ - 1); X = X[k]; w[X[:, 1], X[:, 0]] = FOAM[0]
            if sc > 1.2: w[X[:, 1], X[:, 0] + 1] = FOAM[1]
        raster(q, t.astype(np.int64), np.clip(col * np.where(l > .55, 1.06, np.where(l > .2, .92, .72))[:, None], 0, 255), img, zb)
    y, x = np.nonzero(img[..., 3])
    if len(y):
        D = I.depth(); wx, wy = (x - IW_ / 2) / sc + f['cx'], (y - IH_ / 2) / sc + f['cy']; hid = D[np.clip(wy / 4, 0, D.shape[0] - 1).astype(int), np.clip(wx / 4, 0, D.shape[1] - 1).astype(int)] < zb[y, x] - 2.5; img[y[hid], x[hid], 3] = 0; a = img[..., 3] > 0
        k = .65 * np.clip(np.log(sc / .30) / np.log(1.6 / .30), 0, 1) ** 1.3     # the outline grows with the picture: switched on at one size, it turned the small rider black from one picture to the next
        if k > 0: e = cv2.dilate(a.astype(np.uint8), np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], np.uint8)) > 0; w[e & ~a] = w[e & ~a] * (1 - k) + np.array([16, 22, 34]) * k
        w[a] = img[a, :3]
    if 'splash' in f:
        x0, y0, z0, t, big_ = *f['splash'], *([1.] if len(f['splash']) < 5 else []); g = np.random.default_rng(3); n = 700; a = g.random(n) * 6.283; r = g.random(n); vz = (9 * (1 - r) ** .7 + 2) * big_; vr = (1 + 5 * r) * big_; tt = t * 1.1; p = np.stack([x0 + np.cos(a) * (.4 + vr * tt), y0 + np.sin(a) * (.4 + vr * tt), z0 + vz * tt - 4.9 * tt * tt], 1); p = p[p[:, 2] > z0 - .1]; X = to(p).astype(int); s = 2 if sc > 1.2 else 1
        for (x, y, _), c in zip(X, g.integers(0, 2, len(X))):
            if 0 <= x < IW_ - 2 and 0 <= y < IH_ - 2: w[y:y + s, x:x + s] = FOAM[c]
        for q in (.0, .35, .7):                            # rings running out over the lake
            R = (2 + 7 * (t - q)) * big_
            if t > q and t < 3.2: a = np.linspace(0, 6.283, 500); X = to(np.stack([x0 + R * np.cos(a), y0 + R * np.sin(a), 0 * a + LAKE], 1)).astype(int); k = (X[:, 0] >= 0) & (X[:, 0] < IW_) & (X[:, 1] >= 0) & (X[:, 1] < IH_) & (np.arange(500) % 7 < 7 * (1 - t / 3.2)); w[X[k, 1], X[k, 0]] = FOAM[1]
    return w


def flyball(o, f):
    """The ball the camera flies after: sharp, in big pixels, with a tail, while the world streams by."""
    x, y, _ = I.proj(np.array(f['ball'], float)); sc = f['sc']; x, y = (x - f['cx']) * sc * 3 + OW / 2, (y - f['cy']) * sc * 3 + OH / 2; r0 = np.interp(np.log(sc), np.log([.36, 3.2]), [13., 26.]); yy, xx = np.mgrid[0:OH // 3, 0:OW // 3] * 3 + 1.5
    A = np.zeros(xx.shape); q = np.arange(0, len(x) - 1, .08)
    for t, X, Y in zip(q, np.interp(q, np.arange(len(x)), x), np.interp(q, np.arange(len(y)), y)): A = np.maximum(A, (np.hypot(xx - X, yy - Y) < r0 * (1 - .82 * t / (len(x) - 1))) * np.floor((1 - t / (len(x) - 1)) * 6 + .5) / 6 * .62)
    A = np.kron(A, np.ones((3, 3)))[..., None]; o = o * (1 - A) + A * np.array([.86, .95, .40]); d = np.hypot(xx - x[0], yy - y[0]); m, e = d < r0, (d >= r0) & (d < r0 + 3.2); e = np.kron(e, np.ones((3, 3), bool)); o[e] = o[e] * .25 + .02
    l = ((xx - x[0]) * -.5 + (yy - y[0]) * -.8) / r0; c = np.where((l > .35)[..., None], (.92, 1., .42), np.where((l > -.35)[..., None], (.68, .84, .10), (.38, .52, .05))); c = np.where((np.abs(np.hypot(xx - x[0] - r0 * .95, yy - y[0] + r0 * .35) - r0 * .95) < 2.6)[..., None], (1., 1., .95), c); M = np.kron(m, np.ones((3, 3), bool)); o[M] = np.kron(c, np.ones((3, 3, 1)))[M]
    return o


def iso(d, j):
    f = PATH[j]; same = lambda k: 0 <= k < len(PATH) and PATH[k]['cut'] == f['cut']; g, sg = (PATH[j + 1], 1.) if same(j + 1) else (PATH[j - 1], -1.); w = paintin(cv2.imread(f'{d}/w{j:04d}.png')[..., ::-1].astype(np.float32), f); W = (big(w) / 255) ** 2.2; ux, uy = -(g['cx'] - f['cx']) * f['sc'] * 3 * sg, -(g['cy'] - f['cy']) * f['sc'] * 3 * sg; zr = np.log(g['sc'] / f['sc']) * sg + (.30 * .55 ** next(k for k in range(len(PATH)) if not same(j + 1 + k)) if f['cut'] == 'intro' else 0.); o = np.empty((OH, OW, 3), np.float32); pan(W * (1 + .6 * (W.min(-1, keepdims=True) > .72)), ux, uy, zr, .70, o, 170.); o = flyball(o, f).astype(np.float32) if 'ball' in f else o; o = bloom(o) * VIG; i = j - next(k for k, p in enumerate(PATH) if p['cut'] == f['cut'])
    if f['cut'] == 'outro': o = title(o + .9 * np.exp(-i / 2.2), i); o *= 1 - ss(150, 159, i)
    elif f['cut'] == 'intro': o = o * ss(-1, 9, i)
    else: o = o * (1 + .35 * np.exp(-i / 2.))
    return o


# ---------------------------------------------------------------- water in the air
def dots(p, z, i, P, r, c):
    """Square drops at world points P with radius r (m) and colour index c, hidden by nearer things."""
    q = (P - EYE[i, 1]) @ ROT[i, 1]; d = np.linalg.norm(q, axis=1) + 1e-6; zoom = float(TR['foc'][i]) if 'foc' in TR else 1.; k = zoom * K * np.sqrt(np.maximum(0, .5 * (1 + q[:, 2] / d))) / (np.hypot(q[:, 0], q[:, 1]) + 1e-9) / 3; x, y = W / 2 + k * q[:, 0], H / 2 - k * q[:, 1]; s = np.clip(zoom * 330 * 2 * r / d, 1, 7).round().astype(int); ok = (q[:, 2] < .3 * d) & (d > .25) & (x > -8) & (y > -8) & (x < W + 8) & (y < H + 8)
    for j in np.nonzero(ok)[0][np.argsort(-d[ok])]:
        a, b = max(int(x[j] - s[j] / 2), 0), max(int(y[j] - s[j] / 2), 0); m = z[b:b + s[j], a:a + s[j]] > d[j]; p[b:b + s[j], a:a + s[j]][m] = FOAM[c[j]]; z[b:b + s[j], a:a + s[j]][m] = d[j]
def spray(p, z, i):
    k = SHOT[i]; name = NAMES[k]; a = START[k]; n = i - a
    if name in ('boat', 'boatx') and 'main_a' in RIGS:     # the skiff: a sheet of water off the bow all the time, much of it over the crew
        bw, wb = (3.25, .34) if os.environ.get('RIDE_BOAT') == 'yacht' else (2.55, .18); q = RIGS.index('boat'); land = (9, 10, 11, 28, 29, 30, 31, 79, 80, 81, 82) if name == 'boat' else (0, 1, 2); turn = range(60, 68) if name == 'boat' else (); PP, RR, CC = [], [], []; tau = np.r_[0, np.cumsum(np.maximum(TR['v'][a:START[k + 1], 1] / 21., 1))] / FPS
        for j in range(-8, n + 1):
            T = tau[n] - (tau[j] if j >= 0 else j / FPS); g = np.random.default_rng(2000 + j)
            if T > 1.: continue
            f = a + max(j, 0); M, P = RM[q, f], RP[q, f] + (RP[q, a + 1] - RP[q, a]) * min(j, 0); hard = j in land; m = 700 if hard else 330 if j in turn else 170; u = g.random((m, 6)); s = np.where(g.random(m) < .5, 1, -1); yaw = np.arctan2(M[1, 0], M[0, 0]); L = np.array([[np.cos(yaw), -np.sin(yaw), 0], [np.sin(yaw), np.cos(yaw), 0], [0, 0, 1]]); vb = min(TR['v'][f, 1], 26) * .55; w = np.stack([vb * (.75 + .4 * u[:, 0]), s * (.8 + 4.2 * u[:, 1] ** 1.3), (1.6 + 3.4 * u[:, 2]) * (1.5 if hard else 1)], 1) @ L.T
            o = P + np.stack([bw - 2.6 * u[:, 3], s * (wb + .55 * u[:, 3]), 0 * s], 1) @ L.T; o[:, 2] = LAKE + .06; X = o + w * T; X[:, 2] -= 4.905 * T * T; keep = X[:, 2] > LAKE; PP.append(X[keep]); RR.append((.014 + .042 * u[:, 4] ** 2.2)[keep]); CC.append((u[:, 5] * 2.4).astype(int)[keep])
            m = 620 if hard else 130; u = g.random((m, 6)); up = np.sign(M[2, 1]) or 1.; w = np.stack([vb * (.25 + .5 * u[:, 0]), up * (.8 + 4.2 * u[:, 1]), (2.6 + 3.6 * u[:, 2]) * (1.3 if hard else 1)], 1) @ L.T; o = P + np.stack([bw - .05 - 1.7 * u[:, 3], up * (wb + .12 + .5 * u[:, 3]), 0 * up + .1 * u[:, 5]], 1) @ L.T          # up on the side of the crew
            X = o + w * T; X[:, 2] -= 4.905 * T * T; keep = X[:, 2] > LAKE; PP.append(X[keep]); RR.append((.012 + .040 * u[:, 4] ** 2.2)[keep]); CC.append((u[:, 5] * 2.2).astype(int)[keep])
        dots(p, z, i, np.concatenate(PP), np.concatenate(RR), np.concatenate(CC))
        for t0, c in (((12, 8), (31, 14), (62, 7), (82, 14)) if name == 'boat' else ((2, 8),)): lens(p, n - t0, 11 + t0, c)
    elif name in ('boat', 'boatx'):
        q = RIGS.index('boat'); land = (28, 29, 30, 79, 80, 81) if name == 'boat' else (); PP, RR, CC = [], [], []; tau = np.r_[0, np.cumsum(np.maximum(TR['v'][a:START[k + 1], 1] / 21., 1))] / FPS          # in a jump of speed the drops live faster too
        for j in range(-6, n + 1):
            T = tau[n] - (tau[j] if j >= 0 else j / FPS); g = np.random.default_rng(1000 + j)
            if T > .95: continue
            f = a + max(j, 0); M, P = RM[q, f], RP[q, f] + (RP[q, a + 1] - RP[q, a]) * min(j, 0); hard = j in land; m = 420 if hard else 64; s = np.where(g.random(m) < .5, 1, -1); u = g.random((m, 5)); vb = min(TR['v'][f, 1], 26) * .62; w = np.stack([vb * (.9 + .3 * u[:, 0]), s * (1.6 + 3.4 * u[:, 1]) * (1.4 if hard else 1), 0 * s], 1) @ M.T; w[:, 2] = (1.8 + 3.0 * u[:, 2]) * (1.55 if hard else 1); o = P + np.stack([2.3 + (2.4 if hard else 1.5) * u[:, 3], s * (.92 - (.8 if hard else .35) * u[:, 3] ** 2), 0 * s + .10], 1) @ M.T; X = o + w * T; X[:, 2] -= 4.905 * T * T; keep = X[:, 2] > LAKE; PP.append(X[keep]); RR.append((.018 + .045 * u[:, 4] ** 2)[keep]); CC.append((g.random(m) * 2.4).astype(int)[keep])
        dots(p, z, i, np.concatenate(PP), np.concatenate(RR), np.concatenate(CC))
        for t0 in ((31, 81) if name == 'boat' else ()): lens(p, n - t0, 11, 5)
    elif name in ('ten', 'tep'):                           # clay in the air where the ball comes up and where a shoe slides
        for j, (f0, at, much) in enumerate(DUST):
            T = (n + 50 * (name == 'tep') - f0) / FPS
            if not 0 < T < .75: continue
            g = np.random.default_rng(700 + j); m = int(230 * much); u = g.random((m, 6)); an = u[:, 0] * 6.283; r = (.25 + 1.5 * u[:, 1]) * (1 - np.exp(-T * 4)) / 1.6 * (.6 + .4 * much); h = (.10 + 1.1 * u[:, 2] ** 1.6) * much * (1 - np.exp(-T * 4.5)) / 1.5 - .45 * T * T; k = (h > 0) & (u[:, 3] > T / .75); X = at_court(np.stack([at[0] + np.cos(an) * r + (.5 if j == 3 else -.35) * T * -1, at[1] + np.sin(an) * r, h + .01], 1)); dots(p, z, i, X[k], (.012 + .030 * u[:, 4] ** 2)[k], 3 + (u[:, 5] * 2.99).astype(int)[k])
    elif name == 'leap' and n >= HIT - 8:                  # the feet go in first: a crown rises around the eye, then white takes the picture
        T = (n - HIT + 8) / FPS * 1.25; g = np.random.default_rng(5); m = 1500; u = g.random((m, 5)); an = u[:, 0] * 6.283; c = np.array([*EYE[a + HIT, 1, :2], LAKE]); T = np.maximum(T - .12 * u[:, 4], 0); R = .35 + (1.2 + 3.2 * u[:, 1]) * T; X = c + np.stack([np.cos(an) * R, np.sin(an) * R, (2.5 + 5.5 * u[:, 2]) * T - 4.905 * T * T], 1); keep = (T > 0) & (X[:, 2] > LAKE - .05); dots(p, z, i, X[keep], (.02 + .06 * u[:, 3] ** 2)[keep], (u[:, 4] * 2.6).astype(int)[keep]); wall(p, ss(HIT - 5, HIT + 3.5, n), 7)
def wall(p, e, seed):
    """Foam closing in from the rim, as large flat pixels."""
    if e <= 0: return
    y, x = np.mgrid[0:H, 0:W]; g = np.random.default_rng(seed); q = cv2.resize(g.random((23, 40)).astype(np.float32), (W // 4, H // 4), interpolation=cv2.INTER_CUBIC); q = .7 * q + .3 * g.random(q.shape); q = cv2.resize(q, (W, H), interpolation=cv2.INTER_NEAREST); r = np.hypot((x - W / 2) / W, (y - H / 2) / H * .8) * 1.7; f = q * .55 + r * .75 - 1.35 + 1.75 * e; p[f > .25] = FOAM[1]; p[f > .36] = FOAM[0]
def lens(p, age, seed, n):
    """Drops on the glass that run down and dry."""
    if not 0 <= age < 16: return
    g = np.random.default_rng(seed)
    for _ in range(n):
        x, y, r = g.uniform(20, W - 20), g.uniform(20, H * .7), g.uniform(3, 8) * (1 - age / 18); y += age * age * g.uniform(.05, .35); yy, xx = np.mgrid[0:H, 0:W]; d = np.hypot(xx - x, (yy - y) / 1.25); m = d < r; p[m] = p[m] * .55 + np.array([214, 238, 244]) * .45; p[(d > r - 1.2) & m] *= .72; b, a = int(y - r * .4), int(x - r * .4)
        if 0 < b < H - 3 and 0 < a < W - 3: p[b:b + 2, a:a + 2] = 255


# ---------------------------------------------------------------- under water
CAMS = CAM[::2, ::2]
@nb.njit(fastmath=True, cache=True)
def lake(cam, R, depth, tm, out):
    """The surface from below, broken light on it and shafts under it, stones on the ground."""
    for y in range(cam.shape[0]):
        for x in range(cam.shape[1]):
            a, b, c = cam[y, x]; dx, dy, dz = R[0, 0] * a + R[0, 1] * b + R[0, 2] * c, R[1, 0] * a + R[1, 1] * b + R[1, 2] * c, R[2, 0] * a + R[2, 1] * b + R[2, 2] * c; q = min(max(.5 + .62 * dz, 0.), .999); q = np.floor(q * 9) / 9; C0, C1, C2 = 14 + 60 * q ** 1.6, 74 + 128 * q, 96 + 116 * q
            if dz > .05:
                t = depth / dz; X, Y = np.floor(dx * t * 7) / 7, np.floor(dy * t * 7) / 7; w = abs(X_vn(X * 1.5 + tm * .5, Y * 1.5, tm * .8) - .5) + .6 * abs(X_vn(X * 3.4, Y * 3.4 - tm * .7, tm * 1.1 + 5) - .5); f = np.exp(-t / 9.) * sst(.05, .35, dz); cs = np.exp(-((dx * t - .8) ** 2 + (dy * t + .6) ** 2) / 5.)
                if w < .085: C0 += (232 - C0) * f; C1 += (252 - C1) * f; C2 += (246 - C2) * f
                elif w < .16: C0 += (128 - C0) * f; C1 += (222 - C1) * f; C2 += (222 - C2) * f
                C0 += 170 * cs * f; C1 += 90 * cs * f; C2 += 60 * cs * f
            elif dz < -.12:
                t = 3.4 / -dz; X, Y = dx * t, dy * t; f = np.exp(-t / 6.5); h = h3(int(np.floor(X / .35)), int(np.floor(Y / .35)), 1, 92); C0 += (96 + 50 * h - C0) * f; C1 += (128 + 40 * h - C1) * f; C2 += (112 + 26 * h - C2) * f
                if abs(X_vn(X * 1.6 + tm * .4, Y * 1.6, tm * .8) - .5) < .05: C0 += 60 * f; C1 += 60 * f; C2 += 44 * f
            an = np.floor((np.arctan2(dx - .2, dz + .9) * 1. + .15 * dy) * 46) / 46; s = X_vn(an * 9., 3.3, tm * .45); s = max(0., s - .56) * 2.4 * sst(-.7, .8, dz)          # shafts of sun
            out[y, x, 0] = min(255., C0 + 90 * s); out[y, x, 1] = min(255., C1 + 80 * s); out[y, x, 2] = min(255., C2 + 60 * s)
@nb.njit(fastmath=True, cache=True)
def X_vn(x, y, z): return vn(x, y, z, 90)
FISH = np.array([[0, 0, 1, 1, 1, 1, 0, 0, 0, 1], [0, 1, 1, 2, 1, 2, 1, 1, 1, 1], [1, 3, 1, 1, 1, 1, 1, 1, 1, 0], [0, 1, 4, 4, 4, 4, 1, 0, 1, 1], [0, 0, 1, 5, 0, 5, 0, 0, 0, 1]]); FCOL = np.array([[0, 0, 0], [96, 136, 88], [54, 84, 62], [20, 24, 30], [214, 220, 178], [222, 96, 50]], np.float32)
def under(j):
    n = UNDER; t = j / FPS; dive = ss(0, 16, j) * (1 - ss(17, n - 1, j)); up = ss(13, 34, j); depth = .25 + 2.1 * dive; pt = np.radians(-38 + 103 * up); yw = .47 + .35 * np.sin(t * 1.7); f = np.array([np.cos(pt) * np.cos(yw), np.cos(pt) * np.sin(yw), np.sin(pt)]); ro = .16 * np.sin(t * 2.6); r = unit(np.cross(f, [0, 0, 1.])); u = np.cross(r, f); R = np.stack([r * np.cos(ro) + u * np.sin(ro), u * np.cos(ro) - r * np.sin(ro), -f], 1); c = np.empty((H, W, 3)); lake(CAMS * 1., R, depth, t + 3, c); k = np.zeros((H, W), int); p = quant(c, k).astype(np.float32); g = np.random.default_rng(12)
    def at(P): q = P @ R; d = np.linalg.norm(q, axis=-1); e = K * np.sqrt(np.maximum(0, .5 * (1 + q[..., 2] / d))) / (np.hypot(q[..., 0], q[..., 1]) + 1e-9) / 3; return W / 2 + e * q[..., 0], H / 2 - e * q[..., 1], d, q[..., 2] < .2 * d
    for a in range(9):                                     # a shoal of perch, startled
        o = np.array([2.6 + .5 * g.normal(), 1.5 + .7 * g.normal(), -.9 + .5 * g.normal() + .9 * t]); x, y, d, ok = at(o + np.array([.55, -1.5, .35]) * (t - .7) * 1.4)
        if ok and d > .6:
            s = max(1, int(round(16 / d))); q = FISH if g.random() < 2 else FISH[:, ::-1]; q = np.kron(q, np.ones((s, s), int)); q = np.stack([np.roll(q[:, i], int(round(np.sin(i / s * .9 - t * 22 + a) * s * .35 * (i / q.shape[1])))) for i in range(q.shape[1])], 1); x, y = int(x), int(y); y0, x0, y1, x1 = max(y, 0), max(x, 0), min(y + q.shape[0], H), min(x + q.shape[1], W)
            if y1 > y0 and x1 > x0: m = q[y0 - y:y1 - y, x0 - x:x1 - x]; p[y0:y1, x0:x1][m > 0] = FCOL[m[m > 0]] * .8 + np.array([40, 120, 130]) * .2
    m = 420; b = g.random((m, 6)); born = b[:, 0] ** 2 * 1.1 - .15; age = t - born; an = b[:, 1] * 6.283; rad = .25 + 1.5 * b[:, 2]; B = np.stack([np.cos(an) * rad + .9 * np.cos(yw), np.sin(an) * rad + .9 * np.sin(yw), -1.6 * b[:, 3] + (1.2 + 1.3 * b[:, 4]) * age + .1], 1); B[:, :2] += .05 * np.sin(age[:, None] * 9 + b[:, 5:] * 6); x, y, d, ok = at(B); ok &= (age > 0) & (B[:, 2] < depth) & (d > .22)          # bubbles
    for i in np.nonzero(ok)[0][np.argsort(-d[ok])]:
        s = int(np.clip((2 + 9 * b[i, 4] ** 3) / d[i], 1, 13)); X_, Y_ = int(x[i]), int(y[i])
        if s < 3: p[max(Y_, 0):max(Y_ + s, 0), max(X_, 0):max(X_ + s, 0)] = FOAM[0]
        else: cv2.circle(p, (X_, Y_), s, (120, 206, 210), -1); cv2.circle(p, (X_, Y_), s, (236, 252, 250), 1); p[max(Y_ - s // 2, 0):max(Y_ - s // 2 + 2, 0), max(X_ - s // 2, 0):max(X_ - s // 2 + 2, 0)] = 255
    wall(p, 1 - ss(-1, 9, j), 7); wall(p, ss(n - 5, n, j + 1), 9); o = (big(p) / 255) ** 2.2; o *= 1 + .6 * (o.min(-1, keepdims=True) > .72); q = np.empty_like(o); pan(o, 0., 0., .10 * (1 - ss(0, 10, j)) + .22 * ss(n - 9, n, j), .8, q, 80.); return bloom(q) * VIG


# ---------------------------------------------------------------- the title
GL = dict(K='X...X X..X. X.X.. XX... X.X.. X..X. X...X', I='XXX .X. .X. .X. .X. .X. XXX', L='X.... X.... X.... X.... X.... X.... XXXXX', C='.XXX. X...X X.... X.... X.... X...X .XXX.', H='X...X X...X X...X XXXXX X...X X...X X...X', B='XXXX. X...X X...X XXXX. X...X X...X XXXX.', E='XXXXX X.... X.... XXXX. X.... X.... XXXXX', R='XXXX. X...X X...X XXXX. X.X.. X..X. X...X', G='.XXX. X...X X.... X.XXX X...X X...X .XXX.',
          k='X... X... X..X X.X. XX.. X.X. X..X .... ....', i='X . X X X X X . .', l='X X X X X X X . .', c='.... .... .XXX X... X... X... .XXX .... ....', h='X... X... XXX. X..X X..X X..X X..X .... ....', b='X... X... XXX. X..X X..X X..X XXX. .... ....', e='.... .... .XX. X..X XXXX X... .XXX .... ....', r='... ... X.X XX. X.. X.. X.. ... ...', g='.... .... .XXX X..X X..X X..X .XXX ...X .XX.', o='.... .... .XX. X..X X..X X..X .XX. .... ....', w='..... ..... X...X X...X X.X.X X.X.X .X.X. ..... .....', a='.... .... .XXX X..X X..X X.XX .X.X .... ....', t='... .X. XXX .X. .X. .X. .XX ... ...', y='.... .... X..X X..X X..X X..X .XXX ...X .XX.', p='.... .... XXX. X..X X..X X..X XXX. X... X...')
GL['.'] = '. . . . . . X . .'; glyph = lambda c: np.array([[q == 'X' for q in r] for r in GL[c].split()], np.uint8)
TILE = np.array([[255, 252, 236], [255, 240, 190], [255, 222, 130], [252, 190, 84], [246, 152, 62], [234, 116, 48], [212, 84, 40]], np.float32)
def stamp(p, m, x, y, col, s):
    """A letter mask m, s pixels a cell, with highlight, dark edge and thickness."""
    q = np.kron(np.pad(m, 1), np.ones((s, s), np.uint8)); e = cv2.dilate(q, np.ones((3, 3) if s < 4 else (5, 5), np.uint8)); h, w = q.shape; dp = 1 if s < 4 else 4; x -= s; y -= s
    def cover(mask, dx, dy, c, a=1.):
        X_, Y_ = x + dx, y + dy; y0, x0, y1, x1 = max(Y_, 0), max(X_, 0), min(Y_ + h, H), min(X_ + w, W)
        if y1 > y0 and x1 > x0: k = mask[y0 - Y_:y1 - Y_, x0 - X_:x1 - X_] > 0; r = p[y0:y1, x0:x1]; r[k] = r[k] * (1 - a) + (c[y0 - Y_:y1 - Y_, x0 - X_:x1 - X_][k] if np.ndim(c) == 3 else np.array(c, np.float32)) * a
    cover(e, dp + 5 if s > 3 else 2, dp + 6 if s > 3 else 2, (10, 26, 44), .38); [cover(e, 0, d, (22, 30, 52)) for d in range(dp, -1, -1)]; row = np.clip((np.arange(h) - s) // s, 0, 6); c = np.repeat(np.array(col, np.float32)[row][:, None], w, 1) if np.ndim(col) == 2 else np.tile(np.array(col, np.float32), (h, w, 1)); cover(q, 0, 0, c)
    if s > 3: hi = q & ~np.roll(q, 1, 0) & 1; cover(hi, 0, 0, (255, 255, 255)); lo = q & ~np.roll(q, -1, 0) & 1; cover(lo, 0, 0, (168, 58, 34))
def title(o, i):
    """Nine letters fall in, two to a beat, then the address is written underneath."""
    s = 8; word = 'KILCHBERG'; ws = [glyph(c).shape[1] for c in word]; x = (W - (sum(ws) + len(word) - 1) * s) // 2; y0 = 118; p = np.zeros((H, W, 3), np.float32) - 1.; t0 = 40
    if i < t0 - 4: return o
    for j, (c, w) in enumerate(zip(word, ws)):
        k = i - t0 - j * 5 + 4
        if k >= 0: a = k / 4; y = y0 - int((1 - a) ** 2 * 190) if k < 4 else y0 + int(round(7 * np.exp(-(k - 4) / 3.2) * np.cos((k - 4) * .95))); stamp(p, glyph(c), x, y, TILE, s)
        x += (w + 1) * s
    url = 'kilchberg.glowaty.pl'; s = 3; ws = [glyph(c).shape[1] for c in url]; x = (W - (sum(ws) + len(url) - 1) * s) // 2; m = i - 92
    for j, (c, w) in enumerate(zip(url, ws)):
        if j < m * 1.1: stamp(p, glyph(c), x, y0 + 82, (255, 255, 255) if not 0 <= m * 1.1 - j < 1.2 else (255, 222, 130), s)
        x += (w + 1) * s
    k = big((p[..., 0] >= 0).astype(np.uint8))[..., None] > 0; q = big(np.maximum(p, 0)); shine = ss(0, 1, 1 - abs((np.arange(OW)[None, :] + np.arange(OH)[:, None] * .5 - (i - 100) * 95) / 90.))[..., None] * (i > 96); T = (q / 255) ** 2.2 * (1 + .9 * shine) + .10 * shine
    a = np.where(k, 1., 0.); sh = p[..., 0:1]; return o * (1 - a) + T * a


# ---------------------------------------------------------------- cutting
def kick(i):
    """How much the picture rushes at the viewer around a cut: zoom per frame."""
    k = SHOT[i]; name = NAMES[k]; a, b = i - START[k], (START[k] + RIDE if name == 'bike' else START[k + 1]) - 1 - i; short = name.endswith('x'); return (0. if name == 'trn' else .13 if short else .24) * .5 ** a + (.0 if name == 'leap' else .16 if short or name == 'run' else .40 if name == 'trn' else .30) * .52 ** b
def take(d, i):
    o = (V.X.finish(d, i, False, V.motion, spray) / 255) ** 2.2; z = kick(i)
    if z > .012: m = 1 + z * .55; o = cv2.warpAffine(o.astype(np.float32), np.float32([[m, 0, OW / 2 * (1 - m)], [0, m, OH / 2 * (1 - m)]]), (OW, OH), flags=cv2.INTER_NEAREST); q = np.empty_like(o); pan(o, 0., 0., z, .85, q, 110.); o = q
    a = i - START[SHOT[i]]; return o * (1 + .45 * np.exp(-a / 1.6))
def job(a):
    g, d, out, n, (k, i) = a; cv2.setNumThreads(1); p = f'{out}/v{n:04d}.png'
    if os.path.exists(p): return n, 1
    if (k == 'take' and not os.path.exists(f'{g}/g{i:04d}.npz')) or (k == 'iso' and not os.path.exists(f'{d}/w{i:04d}.png')): return n, None
    x = out8(dict(take=lambda: take(g, i), iso=lambda: iso(d, i), under=lambda: under(i))[k]()); cv2.imwrite(p + '.part.png', np.clip(x + .5, 0, 255).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 2]); os.replace(p + '.part.png', p); return n, 1


if __name__ == '__main__':
    from multiprocessing import get_context
    a = sys.argv[1:]; st, pr = int(a[3]) if len(a) > 3 else 1, int(a[4]) if len(a) > 4 else 4; os.makedirs(a[2], exist_ok=True); L = [q for q in enumerate(timeline()) if q[0] % st == 0]; miss = []; k = {}
    for q in L: k.setdefault(q[1][0], q)
    [job((*a[:3], *q)) for q in k.values()]
    with get_context('spawn').Pool(pr) as Q:
        for n, (i, q) in enumerate(Q.imap_unordered(job, [(*a[:3], *q) for q in L])):
            if q is None: miss.append(i)
            if n % 100 == 99: print(n + 1, '/', len(L), flush=True)
    print('done', len(L) - len(miss), 'missing', len(miss), miss[:20])
