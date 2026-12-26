"""The intro: six pairs of eyes, one town. 144 beats a minute are ten frames a beat, so every take, whip and cut lasts whole beats.
Bakes the takes frame by frame -> build/pov.npz: the eye, and the pose of everything that moves by itself (a "rig"). Picture and sound both read it."""
from scipy.interpolate import PchipInterpolator, CubicSpline
from scipy.ndimage import gaussian_filter1d as gf
from scipy.spatial.transform import Rotation, Slerp
from common import *
from pov_props import JA, JB, JU, JZ, RAFT, TC
from geo_alte import CARS, BAYS, HIP, BB, CR, knee, bone

BEAT = 10; CUT_ = os.environ.get('RIDE_BOAT', ''); SAIL = CUT_ in ('sail', 'solo', 'yacht'); YACHT = CUT_ == 'yacht'; SOLO = CUT_ in ('solo', 'yacht'); TRACK = 'pov' + CUT_          # the other cuts: a skiff under sail in place of the motorboat, with its crew or with nobody to be seen on it, or a classic sloop with cream sails
# take, beats; 'ten' and 'tep' are the tennis by the lake, 'cho' and 'chp' the chocolate maker (one or the other is in the film), each first looked at, then looked through; the four 'x' takes of one beat each are the quick-fire round while the jumper is already running; 'pano' opens the film, 'trn' shows the train before we get in
TAKES = [('bike', 10), ('cab', 10), ('boat', 10), ('bird', 18), ('run', 4), ('bikex', 1), ('cabx', 1), ('boatx', 1), ('birdx', 1), ('leap', 6), ('pano', 16), ('trn', 4), ('cho', 5), ('chp', 5), ('ten', 5), ('tep', 5)]
NF = [b * BEAT for _, b in TAKES]; START = np.r_[0, np.cumsum(NF)]; N = START[-1]; IX = {n: i for i, (n, _) in enumerate(TAKES)}; UP = np.array([0, 0, 1.])
r = np.load(f'{GEO}/rasters.npz'); C, S, Z, NN = (r['r_' + k] for k in 'CSZN'); D = np.load(f'{GEO}/rail.npz')
road = lambda s, t=0.: np.stack([np.interp(s, S, C[:, j]) + t * np.interp(s, S, NN[:, j]) for j in (0, 1)] + [np.interp(s, S, Z)], -1)
def keyed(t, k): k = np.array(k, float); return PchipInterpolator(k[:, 0], k[:, 1])(np.clip(t, k[0, 0], k[-1, 0]))
def wob(n, hz, seed): x = gf(np.random.default_rng(seed).normal(size=n + 400), .19 * FPS / hz)[200:200 + n]; return x / x.std() if n > 20 else x / .3
def frame(f, up=UP, roll=0.):
    """Body axes from the way it points: x ahead, y left, z up; roll > 0 leans to the right."""
    f = unit(f); l = unit(np.cross(np.broadcast_to(up, f.shape), f)); u = np.cross(f, l); c, s = np.cos(roll)[..., None], np.sin(roll)[..., None]; return np.stack([f, l * c + u * s, u * c - l * s], -1)
def cam(M): return np.stack([-M[..., 1], M[..., 2], -M[..., 0]], -1)
def aim(yaw, pitch, roll=0.): yaw, pitch, roll = np.broadcast_arrays(*[np.asarray(q, float) for q in (yaw, pitch, roll)]); return frame(np.stack([np.cos(pitch) * np.cos(yaw), np.cos(pitch) * np.sin(yaw), np.sin(pitch)], -1), roll=roll)
def rotm(ax, a): return Rotation.from_euler(ax, np.asarray(a, float).reshape(-1, 1)).as_matrix()
EYE, ROT, SR, VV, FOC, SUNS = np.zeros((N, 3)), np.zeros((N, 3, 3)), np.zeros(N), np.zeros(N), np.ones(N), np.tile(np.array(PX_SUN, float), (N, 1)); RIG = {}; BK = {k: np.zeros((N, *v)) for k, v in dict(bike=(3,), Rb=(3, 3), steer=(), wheel=(), grade=(), v=()).items()}; BK['Rb'][:] = np.eye(3); BK['bike'][:] = [0, 0, -50]
def rig(name, take, P, M, on=True):
    """Where a rig is during a take; P (n, 3), M (n, 3, 3) with the thing's own axes as columns."""
    a, b = START[IX[take]], START[IX[take] + 1]; p, m, o = RIG.setdefault(name, (np.zeros((N, 3)), np.tile(np.eye(3), (N, 1, 1)), np.zeros(N, bool))); p[a:b], m[a:b], o[a:b] = P, M, on
def see(take, e, M, s=0., v=0.): a, b = START[IX[take]], START[IX[take] + 1]; EYE[a:b], ROT[a:b], SR[a:b], VV[a:b] = e, cam(M), s, v
def way(v, t): return np.r_[0, np.cumsum((v[1:] + v[:-1]) / 2 * np.diff(t))]
T = lambda take: np.arange(NF[IX[take]]) / FPS


# ---------------------------------------------------------------- on the bicycle: Alte Landstrasse, past the parked cars, lake and Alps on the left
AL = np.load(f'{GEO}/alte.npz'); alte = lambda s, right=0., up=0.: np.stack([np.interp(s, AL['S'], AL['P'][:, j]) + right * np.interp(s, AL['S'], AL['N'][:, j]) for j in (0, 1)] + [np.interp(s, AL['S'], AL['Z']) + up + 0. * s], -1)
AT = np.gradient(AL['P'], AL['S'], axis=0); AK = gf(np.gradient(np.unwrap(np.arctan2(AT[:, 1], AT[:, 0])), AL['S']), 14)
def bike(take, s, v, right, gaze=None, hz=1.):
    """The bicycle on the road and the head of the rider: eye and pose of every frame. s, right: metres along the road and to the right of its middle."""
    n = len(s); t = np.arange(n) / FPS; d = alte(s + .5, right) - alte(s - .5, right); d[:, :2] += np.gradient(right)[:, None] / np.maximum(np.gradient(s), .05)[:, None] * np.stack([np.interp(s, AL['S'], AL['N'][:, j]) for j in (0, 1)], 1); yaw = gf(np.unwrap(np.arctan2(d[:, 1], d[:, 0])), 1.5); pit = gf(np.arctan2(d[:, 2], np.linalg.norm(d[:, :2], axis=1)), 2); k = np.interp(s, AL['S'], AK); sway = .5 + .5 * hz; ph = CAD(s)
    lean = np.arctan(v * v * k / 9.81) + np.radians(1.5) * np.sin(ph) * sway; P = alte(s, right, .02) + UP * (.0025 * wob(n, 7, 31))[:, None]; M = Rotation.from_euler('ZYX', np.stack([yaw, -pit, -lean], 1)).as_matrix(); a = START[IX[take]]; b = a + n; look = np.radians(gaze(t)) if gaze else np.zeros((2, n))
    q = alte(s + 5 + 1.05 * v, 1.) - P; gy = yaw + (np.unwrap(np.arctan2(q[:, 1], q[:, 0])) - yaw + np.pi) % (2 * np.pi) - np.pi; H = Rotation.from_euler('ZYX', np.stack([gy + look[0] + np.radians(.7) * wob(n, .6, 33), -(pit - np.radians(9.) + look[1] + np.radians(.25) * wob(n, 4, 34)), -lean * .42 + np.radians(.6) * wob(n, 1., 35)], 1)).as_matrix(); e = P + np.einsum('nij,j->ni', Rotation.from_euler('ZYX', np.stack([yaw, -pit, -lean * .82], 1)).as_matrix(), [-.02, 0, 1.425])
    see(take, e, H, 500. + s, v); BK['bike'][a:b], BK['Rb'][a:b], BK['steer'][a:b], BK['wheel'][a:b], BK['grade'][a:b], BK['v'][a:b] = P, M, np.arctan(k) * 1.2 + np.radians(.8) * wob(n, .8, 36), s / .3405, np.interp(s, AL['S'], np.gradient(AL['Z'], AL['S'])), v; return P, M, e, H
CAD = lambda s: s / 5.6 * 2 * np.pi                                           # one turn of the cranks every 5.6 metres
def cyclist(take, P, M, ph):
    """The rider seen from outside, legs turning."""
    rig('cyb', take, P, M); rig('cyc_', take, P + np.einsum('nij,j->ni', M, BB * [1, 0, 1]), M @ rotm('y', ph))
    for sd, k in ((1, 'l'), (-1, 'r')): h, q, a = knee(ph, sd); w = lambda x: P + np.einsum('nij,nj->ni', M, x); rig('cyt_' + k, take, w(h), M @ bone(h, q)); rig('cys_' + k, take, w(q), M @ bone(q, a))
def passing(name, take, s, right, back=True): a = alte(s + 1.3) - alte(s - 1.3); rig(name, take, alte(s, right, .03), frame(-a if back else a))
tp, tb, tx = T('pano'), T('bike'), T('bikex'); PRE = 80; vp = keyed(tp - PRE / FPS, [(-3.34, 3.5), (-1.5, 7.), (0, 11.2), (2, 11.6), (3.4, 12.6)]); S0 = 72. - way(vp, tp)[PRE]; vb = keyed(tb, [(0, 12.8), (1.2, 14.4), (2.4, 16.5), (4.2, 18.)]); sp_ = S0 + way(vp, tp); sb = sp_[-1] + vp[-1] / FPS + way(vb, tb); print('ride: metres', sp_[[0, -1]].round(1), sb[[0, -1]].round(1))
bike('bike', sb, vb, keyed(tb, [(0, .88), (1.4, .6), (2.6, 1.), (4.2, 1.2)]), lambda t: (keyed(t, [(0, 6), (.35, 8), (1.15, 25), (1.9, 25), (2.8, 3), (4.2, 0)]), keyed(t, [(0, 0), (1.15, 5), (1.9, 5), (2.8, 0), (4.2, 0)])))
passing('mx5', 'bike', sb[62] + 1.5 - 15. * (tb - tb[62]), -1.45); bike('bikex', 256. + 21. * tx, 21. + 0 * tx, .9 + 0 * tx, lambda t: (9. + 0 * t, 2. + 0 * t)); passing('hatch', 'bikex', 271. - 14. * tx, -1.35)
# before that the lake and the Alps through a long lens, first a long look along the peaks with a kite sailing past, then pulled back on the beat, the second time all the way to the rider; then down into the helmet
P, M, e, H = bike('pano', sp_, vp, keyed(tp - PRE / FPS, [(0, 1.15), (3.4, .9)])); cyclist('pano', P, M, CAD(sp_)); f = np.arange(len(tp)) - PRE; jerk = lambda a, b: (lambda x: x ** 3 * (10 - 15 * x + 6 * x * x))(np.clip((f - a) / (b - a), 0, 1))
back, side, high = keyed(f, [(-80, -5.), (-40, .8), (0, 6.6), (40, 5.6), (60, 4.7), (80, 4.3)]), keyed(f, [(0, 2.75), (50, 2.35), (66, 2.0), (80, 1.6)]), keyed(f, [(0, 3.5), (45, 3.1), (62, 2.7), (80, 2.5)]); dive = jerk(66, 84)[:, None]; c = alte(sp_ - back, side, high) * (1 - dive) + (e - H[..., 0] * .55 + [0, 0, .12]) * dive
FOC[START[IX['pano']]:START[IX['pano']] + len(f)] = np.exp(np.log(9.) + .16 * ss(0, 80, -f) - .0045 * np.maximum(f, 0) * (1 - jerk(20, 30)) - np.log(9. / 3.4) * jerk(19, 28) - np.log(3.4) * jerk(39, 51)); wide = jerk(38, 52); q = P + UP * 1.3 - c; ya, yr = np.radians(90 - 144.5 + .035 * (f - 20) - 1.7 * ss(0, 1, np.clip(-f / 92, 0, 1))), np.unwrap(np.arctan2(q[:, 1], q[:, 0])); ea = np.radians(.45); hy, hp = np.unwrap(np.arctan2(H[:, 1, 0], H[:, 0, 0])), np.arcsin(H[:, 2, 0]); yw = ya * (1 - wide) + (yr + np.radians(2)) * wide; pw = ea * (1 - wide) + np.radians(-9.5) * wide; d = dive[:, 0]
see('pano', c, aim(yw * (1 - d) + hy * d + np.radians(.10) * wob(len(f), .8, 41) / FOC[START[IX['pano']]:START[IX['pano']] + len(f)] ** .5, pw * (1 - d) + hp * d, 0 * f), 500. + sp_, vp)
def glide(f=f, c=c, ya=ya, ea=ea):
    """A red kite in front of the peaks: it hangs in the wind, comes in from the right and shows its back as it leans, out on the left."""
    g = f + PRE; o = lambda *k: keyed(g, k); az, el, far = np.radians(o((0, -10.), (14, -5.0), (32, -2.0), (54, -.2), (74, 1.8), (96, 6.8), (112, 16))), np.radians(o((0, -2.0), (14, -1.1), (36, .2), (56, .7), (74, 1.1), (112, 1.8))), o((0, 12), (24, 15), (60, 19), (90, 27), (112, 36)); q = ya + az; P = c + far[:, None] * np.stack([np.cos(q) * np.cos(ea + el), np.sin(q) * np.cos(ea + el), np.sin(ea + el)], -1); h = q + np.radians(o((0, 48), (30, 62), (60, 84), (85, 74), (112, 60))); d = np.stack([np.cos(h), np.sin(h), .06 + .03 * np.sin(tp * 2.1)], -1)
    wings('pano', P, frame(d, roll=np.radians(o((0, -16), (22, -30), (48, -44), (70, -34), (90, -46), (112, -30)) + 3 * np.sin(tp * 5.3))), beats(tp, (.75, 1.35), (2.7, 3.2)), g < 112)
# the railway, north to south on the left-hand track, and the other track
def line(*ids): w = np.concatenate([D[f'l{i}'][:, :3] for i in ids]); w, q = resample(w, .5); w = gf(w, 12, axis=0, mode='nearest'); w, q = resample(w, .5); return (lambda x: np.stack([np.interp(x, q, w[:, j]) for j in range(3)], -1)), q, w
EAST, qe, we = line(13, 9); WEST, qw, ww = line(0); CROSS = qe[np.argmin(np.linalg.norm(we[:, :2] - road(1146)[:2], axis=1))]
def train(name, take, at, lead, n=6, back=False):
    for c in range(n):
        m = lead - 12.5 - 25.2 * c; a, b = at(m + 8.5), at(m - 8.5); M = frame(a - b); M = M * [-1, -1, 1] if (c == n - 1) != back else M; rig(f'{name}{c}', take, (a + b) / 2, M)
def onroad(name, take, s, t, back, h=.03): a = road(s + 1.3) - road(s - 1.3); rig(name, take, road(s, t) + [0, 0, h], frame(-a if back else a))



# ---------------------------------------------------------------- in the cab of the S8: along the platform, a jump in speed, under the viaduct
def cab(take, q, v):
    n = len(q); a, b = EAST(q + 4.5), EAST(q - 4.5); P = (a + b) / 2; M = frame(a - b, roll=np.radians(.5) * wob(n, 1.3, 3)); P = P + M[..., 1] * (.018 * wob(n, 2.2, 5))[:, None] + [0, 0, 2.78] + UP * (.006 * wob(n, 6, 4))[:, None]; g = EAST(q + 38.) - P; yaw = np.arctan2(g[:, 1], g[:, 0]); see(take, P + UP * (.006 * wob(n, 3, 6))[:, None], aim(yaw + np.radians(.8) * wob(n, .7, 7), np.radians(-4.5) + np.radians(.3) * wob(n, 4, 8), np.radians(.6) * wob(n, .9, 9)), 1146., v); rig('cab', take, P, M)
t = T('cab'); v = keyed(t, [(0, 27), (1.35, 31), (1.72, 186), (2.40, 192), (2.85, 34), (4.2, 29)]); q = way(v, t); q += CROSS - np.interp(3.9, t, q); cab('cab', q, v); print('cab starts at', EAST(q[0]).round(0), 'ends', EAST(q[-1]).round(0)); onroad('cyc', 'cab', 1143 + 6.5 * (t - 3.35), -np.interp(1146, S, r['r_half']) - .5, False, .12)
# before that, beside the track: the S8 comes at the viewer, and goes in through its windscreen
def board(q1, v1):
    t = T('trn'); n = len(t); f = np.arange(n); q = q1 - v1 * (n - f) / FPS; k = lambda *p: keyed(f, p); a, b = EAST(q + 4.5), EAST(q - 4.5); M = frame(a - b); P = (a + b) / 2 + UP * 2.78
    e = P + np.einsum('nij,nj->ni', M, np.stack([k((0, 37), (12, 25), (22, 16), (30, 10.5), (36, 5.6), (40, 1.75)), k((0, 6.9), (14, 5.9), (24, 4.3), (32, 1.9), (37, .4), (40, 0)), k((0, -1.35), (20, -1.0), (32, .25), (40, .05))], 1)); d = P + np.einsum('nij,j->ni', M, [.8, 0, -.05]) - e
    h = np.arctan2(d[:, 1], d[:, 0]); pt = np.arctan2(d[:, 2], np.hypot(d[:, 0], d[:, 1])); see('trn', e, aim(h - np.radians(75) * np.exp(-f / 1.7) + np.radians(k((0, 5), (24, 4), (33, 0), (40, 0))) + np.radians(.25) * wob(n, 2, 61), pt + np.radians(.2) * wob(n, 3, 62), np.radians(k((0, 2), (16, 5), (28, 9), (37, 0), (40, 0)))), 1146., v1); FOC[START[IX['trn']]:START[IX['trn']] + n] = k((0, 1.75), (14, 1.65), (30, 1.12), (36, 1.), (40, 1.)); train('s8', 'trn', EAST, q + 1.9); print('train comes from', EAST(q[0]).round(0))
board(q[0], v[0])
stand = qw[np.argmin(abs(ww[:, 1] - 399))]; [train('s8', k, WEST, np.full(len(T(k)), stand)) for k in ('cab', 'cabx')]; t = T('cabx'); cab('cabx', qe[np.argmin(abs(we[:, 1] - 520))] + 52 * t, 52 + 0 * t)


# ---------------------------------------------------------------- at the wheel of the motorboat: past the steamer, over its wake, round the raft
K = np.array([(826, 62), (800, 50), (768, 34), (730, 8), (700, -20), (677, -49), (670, -80), (680, -116), (708, -140)], float); u = np.r_[0, np.cumsum(np.linalg.norm(np.diff(K, axis=0), axis=1))]; sp = CubicSpline(u, K); w = np.linspace(0, u[-1], 4000); wp = sp(w); wl = np.r_[0, np.cumsum(np.linalg.norm(np.diff(wp, axis=0), axis=1))]; BOAT = lambda x: np.stack([np.interp(x, wl, wp[:, j]) for j in (0, 1)], -1)
def lev(take, xy, yaw): rig('wake', take, np.c_[xy, np.full(len(xy), LAKE + .05)], aim(yaw, 0 * yaw))
def boat(take, x, v, jump, look):
    n = len(x); t = np.arange(n) / FPS; d = BOAT(x + 1.5) - BOAT(x - 1.5); yaw = np.unwrap(np.arctan2(d[:, 1], d[:, 0])); kap = np.gradient(np.unwrap(np.arctan2(*(BOAT(x + 1) - BOAT(x - 1)).T[::-1]))) / np.maximum(np.gradient(x), 1e-6); bank = gf(np.clip(kap * 330, -24, 24), 3) * np.pi / 180; vc = np.minimum(v, 26); lat = bank * 1.; h = .05 * wob(n, 2.6, 21) + .22; pit = np.radians(4.2 + 1.5 * wob(n, 2.2, 22))
    for a, amp in jump: k = t - a; h += amp * np.where((k > 0) & (k < .75), np.sin(np.pi * np.clip(k / .75, 0, 1)), 0); pit += np.radians(amp * 11) * np.exp(-((k - .12) / .16) ** 2) - np.radians(amp * 8) * np.exp(-((k - .62) / .15) ** 2)
    h, pit = gf(h, .8), gf(pit, .8); P = np.c_[BOAT(x), LAKE + h]; M = aim(yaw, pit, -lat); e = P + np.einsum('nij,j->ni', M, [-.24, 0, 1.50]); f = M[..., 0]; g = np.arctan2(f[:, 1], f[:, 0]) + np.radians(look(t)); see(take, e, aim(g, pit * .45 - np.radians(11), -lat * .55), 1146., v); rig('boat', take, P, M); lev(take, P[:, :2], yaw); wh = np.clip(np.degrees(bank) * 1.1, -26, 26); rig('wheel', take, P + np.einsum('nij,j->ni', M, PP['wheel_c']), M @ Rotation.from_rotvec(np.radians(wh)[:, None] * PP['wheel_ax']).as_matrix()); return P, M

def crewed(take, P, M, beta, phi, foot, mate=None, curl=None):
    """Everything on the skiff that changes sides. beta: boom out to the left, phi: crew leaning out to the right (both degrees), foot: where the crew stands, 1 = right rail."""
    at = lambda q: P + np.einsum('nij,...j->ni', M, np.asarray(q, float)) if np.ndim(q) == 1 else P + np.einsum('nij,nj->ni', M, q); n = len(P); o = 0 * foot; curl = 0 * o if curl is None else curl
    for k, on in (('a', beta >= 0), ('b', beta < 0)): rig('main_' + k, take, at(NECK), M @ rotm('z', -np.radians(beta)), on); rig('gen_' + k, take, at(TACK), M @ Rotation.from_rotvec(np.radians(curl)[:, None] * LUFF).as_matrix(), on)
    if SOLO: [rig('rope_' + k, take, P, M, on) for k, on in (('a', beta >= 0), ('b', beta < 0))]; return
    for nm, x in (('crew', CREW), ('mate', MATE)):
        if nm == 'mate' and mate is None: continue
        for k, on in (('a', foot >= 0), ('b', foot < 0)): rig(f'{nm}_{k}', take, at(np.stack([o + x, -RAIL * foot, o + .42 + (EDGE - .42) * np.abs(foot)], 1)), M @ rotm('x', np.radians(phi)), on)
def skiff(take, x, v, jump, look, tg=None):
    """Hard on a reach, heeled over, helm and crew hanging out over the water; at the time tg the boat gybes: the sails slam across and everybody changes sides."""
    n = len(x); t = np.arange(n) / FPS; d = COURSE(x + 1.5) - COURSE(x - 1.5); yaw = gf(np.unwrap(np.arctan2(d[:, 1], d[:, 0])), 2); h = .06 * wob(n, 2.6, 21) + .10; pit = np.radians(4.5 + 1.8 * wob(n, 2.2, 22)); g = 9. if tg is None else tg; k_ = lambda *q: keyed(t, [(g + a, b) for a, b in q])
    for a, amp in jump: k = t - a; h += amp * np.where((k > 0) & (k < .75), np.sin(np.pi * np.clip(k / .75, 0, 1)), 0); pit += np.radians(amp * 14) * np.exp(-((k - .12) / .16) ** 2) - np.radians(amp * 11) * np.exp(-((k - .62) / .15) ** 2)
    heel = k_((-9, 17), (-2.5, 13), (-2.05, 31), (-1.62, 12), (-1.12, 34), (-.72, 24), (-.45, 27), (0, -1), (.32, -34), (.72, -13), (1.12, -31), (1.7, -20)) + 1.8 * wob(n, 1.6, 23); h, pit = gf(h, .8), gf(pit, .8); P = np.c_[COURSE(x), LAKE + h]; M = aim(yaw, pit, -np.radians(heel)); shake = wob(n, 5, 24)
    beta = k_((-9, 50), (-.5, 47), (-.16, 34), (0, 0), (.10, -46), (.19, -63), (.40, -48), (1.7, -51)) + 1.2 * shake; curl = k_((-9, 0), (-.45, 0), (0, 40), (.01, -40), (.40, 0), (1.7, 0)) + 2.2 * wob(n, 3.5, 25); phi = k_((-9, 62), (-2.5, 50), (-2.05, 72), (-1.62, 48), (-1.12, 74), (-.60, 62), (-.22, 18), (0, 0), (.24, -16), (.55, -70), (.80, -50), (1.12, -73), (1.7, -60)) + 1.5 * wob(n, 1.8, 26); foot = k_((-9, 1), (-.32, 1), (0, 0), (.30, -1), (1.7, -1)); crewed(take, P, M, beta, phi, foot, curl=curl)
    ey, ez = k_((-9, -1.92), (-2.05, -2.02), (-1.62, -1.72), (-1.12, -2.05), (-.55, -1.92), (0, 0), (.48, 1.98), (.76, 1.72), (1.12, 2.05), (1.7, 1.92)), k_((-9, 1.60), (-.55, 1.58), (-.06, .82), (.08, .84), (.50, 1.60), (1.7, 1.62)); ey, ez, ex, dn = (ey * .60, 1.34 + (ez - .82) * .92, -2.72, 4.) if YACHT else (ey, ez, -1.12, 7.)          # on the sloop: from the helm, over cockpit, cabin and both sails
    e = P + np.einsum('nij,nj->ni', M, np.stack([0 * t + ex, ey, ez], 1)); f = M[..., 0]; see(take, e, aim(np.arctan2(f[:, 1], f[:, 0]) + np.radians(look(t)), pit * .45 - np.radians(dn), -np.radians(heel) * .42), 1146., v)
    for k, on in (('a', ey <= 0), ('b', ey > 0)): SOLO or rig('helm_' + k, take, e, M, on)
    rig('boat', take, P, M); lev(take, P[:, :2], yaw)
if YACHT: from geo_yacht import NECK, TACK, LUFF, RAIL, EDGE, CREW, MATE
elif SAIL: from geo_sail import NECK, TACK, LUFF, RAIL, EDGE, CREW, MATE
LINER = np.array([33., -85.]) + 2350 * np.array([np.sin(np.radians(145.6)), np.cos(np.radians(145.6))]); PP = np.load(f'{GEO}/pov.npz'); t = T('boat'); v = keyed(t, [(0, 19), (1.35, 21), (1.68, 66), (2.10, 68), (2.5, 21), (4.2, 18)]); x = way(v, t); x += 190 - np.interp(3.3, t, x); print('boat starts at', BOAT(x[0]).round(0), 'ends', BOAT(x[-1]).round(0))
if SAIL:                                                                       # downwind of the same steamer, the gybe where the course turns through the wind, then towards the Alps
    K = np.array([(826, 62), (800, 50), (768, 34), (730, 8), (702, -19), (689, -34), (684.5, -47), (690, -61), (706, -83), (730, -113), (752, -142)], float); u = np.r_[0, np.cumsum(np.linalg.norm(np.diff(K, axis=0), axis=1))]; ws = CubicSpline(u, K)(np.linspace(0, u[-1], 4000)); sl = np.r_[0, np.cumsum(np.linalg.norm(np.diff(ws, axis=0), axis=1))]; COURSE = lambda x: np.stack([np.interp(x, sl, ws[:, j]) for j in (0, 1)], -1); hd = np.unwrap(np.arctan2(*np.gradient(ws, axis=0).T[::-1])) % (2 * np.pi); x += sl[np.argmax((hd > np.radians(280)) & (sl > 60))] - np.interp(2.5, t, x); print('skiff starts at', COURSE(x[0]).round(0), 'gybes at', COURSE(np.interp(2.5, t, x)).round(0), 'ends', COURSE(x[-1]).round(0)); skiff('boat', x, v, [(-.33, .5), (.46, .85), (2.55, .75)], lambda t: keyed(t, [(0, -9), (1., -5), (1.5, 0), (2.4, 0), (3.1, 5), (4.2, 8)]), 2.5)
else: boat('boat', x, v, [(.46, .62), (2.55, .36)], lambda t: keyed(t, [(0, 10), (.7, 4), (1.4, 0), (2.4, 0), (3.1, -30), (4.2, -44)]))
def ship(take, P0, yaw, v, t): rig('ship', take, np.array([*P0, LAKE]) + np.outer(t, [np.cos(yaw) * v, np.sin(yaw) * v, 0]), frame(np.tile([np.cos(yaw), np.sin(yaw), 0], (len(t), 1))) * [-1, -1, 1])
ship('boat', (700, 20), .86, 6., t); [ship(k_, LINER, 2.45, 7., T(k_) + a_) for k_, a_ in (('pano', (80 - NF[IX['pano']]) / FPS), ('bike', 80 / FPS))]; t = T('boatx'); (skiff if SAIL else boat)('boatx', (62 if SAIL else 118) + 30 * t, 30 + 0 * t, [(-.05, .6)], lambda t: 0 * t); ship('boatx', (712, 34), .86, 6., t)


# ---------------------------------------------------------------- the red kite: straight at the tower, once round it past the clocks, and off over the roofs towards the lake, bending round until the Alps stand ahead
a0 = np.arctan2(-262 - -340, -190 - -287)
def ring(deg, R, z): a = np.radians(deg); return (TC[0] + R * np.cos(a), TC[1] + R * np.sin(a), z)
K = np.array([ring(-38, 78, 163), ring(-34, 52, 155), ring(-24, 27, 146), ring(6, 13.5, 140), ring(62, 11.5, 136.5), ring(125, 12., 134), ring(188, 12.5, 133.5), ring(250, 13, 135.5), ring(306, 15, 139), ring(346, 26, 141), ring(366, 48, 139), ring(373, 80, 131), *[(TC[0] + a, TC[1] + b, z) for a, b, z in ((106, 20, 126), (132, 14, 121.5), (154, -4, 118.5), (170, -28, 117.5), (184, -57, 117.5), (199, -92, 117), (214, -130, 116), (232, -176, 114))]]); u = np.r_[0, np.cumsum(np.linalg.norm(np.diff(K, axis=0), axis=1))]; sp = CubicSpline(u, K); w = np.linspace(0, u[-1], 6000); wq = sp(w); ql = np.r_[0, np.cumsum(np.linalg.norm(np.diff(wq, axis=0), axis=1))]; KITE = lambda x: np.stack([np.interp(x, ql, wq[:, j]) for j in range(3)], -1)
def wings(take, P, M, flap, on=True, no=''):
    """Body, head and four wing pieces of a kite whose shoulders are at P; flap = angle of the inner wing, the hand follows a little later."""
    lag = np.interp(np.arange(len(flap)) - 2., np.arange(len(flap)), flap); at = lambda p: P + np.einsum('nij,j->ni', M, np.array(p, float)); rig('kite' + no, take, P, M, on); no or take[0] == 'b' or rig('tail', take, P, M, on)
    for s, k in ((1, 'l'), (-1, 'r')):
        A = M @ rotm('x', s * flap); q = P + np.einsum('nij,j->ni', M, [0, s * .035, .02]); A2 = A @ rotm('x', s * (lag * .75 - .10)) @ rotm('z', -s * .10); rig(f'wi{no}_' + k, take, q, A * [1, s, 1], on); rig(f'wo{no}_' + k, take, q + s * .40 * A[..., 1], A2 * [1, s, 1], on)
def fly(x):
    """Where a kite is after x metres of the way, and how it lies in the bend."""
    d = KITE(x + 1.2) - KITE(x - 1.2); yaw = np.unwrap(np.arctan2(d[:, 1], d[:, 0])); pit = np.arctan2(d[:, 2], np.linalg.norm(d[:, :2], axis=1)); d2 = KITE(x + 3) - KITE(x - 3); y2 = np.unwrap(np.arctan2(d2[:, 1], d2[:, 0])); kap = np.gradient(y2) / np.maximum(np.gradient(x), 1e-6); bank = gf(np.arctan(kap * 26 ** 2 / 9.81 * .42), 2.5); M = aim(yaw, pit + np.radians(2), -bank); return KITE(x), M, bank
def bird(take, x, v, flap, look):
    n = len(x); t = np.arange(n) / FPS; P, M, bank = fly(x); ly, lp = look(t); g = np.stack([np.cos(ly) * np.cos(lp), np.sin(ly) * np.cos(lp), np.sin(lp)], -1); e = P + np.einsum('nij,j->ni', M, [-.36, 0, .225]) + UP * (.018 * (flap - gf(flap, 6)) / .3)[:, None]
    H = np.einsum('nij,njk->nik', M, frame(g, roll=bank * .38)); see(take, e, H, 12., v); wings(take, P, M, flap)
def beats(t, *on): q = np.radians(7) + 0 * t; [np.add(q, np.radians(34) * np.sin(2 * np.pi * (t - a) * 3.4) * ss(a, a + .12, t) * (1 - ss(b - .15, b, t)), out=q) for a, b in on]; return q
t = T('bird'); v = keyed(t, [(0, 42), (.7, 50), (1.4, 35), (2.6, 37), (3.1, 52), (3.9, 48), (5.2, 42), (6.4, 46), (7.0, 60), (7.5, 86)]); x = way(v, t); x += 14.; print('bird ends', KITE(x[-1]).round(0), 'of', ql[-1].round(0), x[-1].round(0)); bird('bird', x, v, beats(t, (.05, .75), (2.95, 3.7), (4.9, 5.6), (6.65, 7.4)), lambda t: (np.radians(keyed(t, [(0, 0), (.75, 2), (1.25, 27), (2.7, 27), (3.15, 4), (3.7, -10), (4.5, -17), (5.6, -9), (6.7, 0), (7.5, 0)])), np.radians(keyed(t, [(0, -5), (1.2, -10), (2.7, -9), (3.3, -14), (4.2, -9), (5.6, -6), (7.5, -8)]))))
# a second kite joins on the way, sails in front for a while and falls away again
f2 = np.arange(len(t)); k_ = lambda *q: keyed(f2, q); q, A, bk = fly(x + 3.3 + k_((96, 5.), (125, 0), (180, 3.))); q = q + np.einsum('nij,nj->ni', A, np.stack([0 * t, k_((92, -17), (110, -6.), (124, -2.3), (150, -2.0), (166, -3.4), (180, -9.)), k_((92, 4.5), (110, 1.6), (126, .55), (155, .70), (180, 2.4))], 1)); wings('bird', q, A @ rotm('x', np.radians(k_((92, -30), (116, -24), (128, -27), (150, -33), (165, 8), (180, 36)))), beats(t, (4.3, 4.75), (6.2, 6.9)), f2 >= 92, '2')
t = T('birdx'); bird('birdx', 60 + 40 * t, 40 + 0 * t, beats(t), lambda t: (np.radians(8) + 0 * t, np.radians(-6) + 0 * t))


# ---------------------------------------------------------------- the jumper: down the long jetty, off the end, into the lake
LJ = np.linalg.norm(JB - JA); YJ = np.arctan2(JU[1], JU[0]); RUN = 8.6; TIP = LJ - .25; STEP = 2.88                    # strides a second: 1.2 beats
def body(take, e, M, arms, legs, kind, foot, grip=0):
    """grip: which of the hands of pov_props.py is seen, 0 loose, 1 half open, 2 spread."""
    for s, k, a, l in ((1, 'l', arms[0], legs[0]), (-1, 'r', arms[1], legs[1])):
        p, d, up = a; x = unit(d); y = unit(np.cross(up, x)); A = np.stack([x, y, np.cross(x, y)], -1); [rig(q + k, take, e + np.einsum('nij,nj->ni', M, p), M @ A * [1, -s, 1], np.broadcast_to(grip == j, len(e))) for j, q in enumerate(('arm_', 'zhalf_', 'zopen_'))]; sh = np.array([-.10, s * .21, -.24]); rig('up_' + k, take, e + np.einsum('nij,nj->ni', M, p), M @ frame(sh - p))
        rig('leg_' + k, take, e + np.einsum('nij,j->ni', M, [-.06, s * .10, -.70]), M @ rotm('y', -l))
    rig('guy_' + kind, take, foot, aim(np.full(len(e), YJ), 0.)); 
def runner(ph):
    """Arms and legs of a running body, by the phase of its stride."""
    A, L = [], []
    for s, o in ((1, 0.), (-1, np.pi)): w = np.sin(ph + o); p = np.stack([.11 + .20 * w, s * (.27 - .05 * w), -.40 + .07 * w], -1); d = np.stack([.86 - .10 * w, -s * (.16 + .16 * np.maximum(w, 0)), .26 + .36 * w], -1); A.append((p, d, np.tile([-.10, s * .80, .60], (len(ph), 1)))); L.append(np.radians(-8 - 42 * w))       # the back of the hand out, the thumb on top
    return A, L
def run(take, s, t, ph):
    n = len(s); P = np.c_[JA + JU * s[:, None] + np.array([-JU[1], JU[0]]) * .12, np.full(n, JZ)]; bob = .045 * np.abs(np.sin(ph)); e = P + [0, 0, 1.60] + UP * bob[:, None]; M = aim(YJ, np.radians(-3) + 0 * s, np.radians(1.4) * np.sin(ph)); return P, e, M
t = T('run'); s = TIP - 4.4 - 13.8 + RUN * t; ph = np.pi * STEP * t; P, e, M = run('run', s, t, ph); see('run', e, aim(YJ + np.radians(1.5) * np.sin(ph) + np.radians(keyed(t, [(0, -3), (.7, -9), (1.67, 0)])), np.radians(-9) + np.radians(1.2) * np.sin(2 * ph), np.radians(1.6) * np.sin(ph)), 1146., RUN); body('run', e, M, *runner(ph), 'run', P)
f = np.arange(NF[IX['leap']]); rate = keyed(f, [(0, 1), (13, 1), (19, .34), (38, .36), (47, .95), (60, 1.35)]); t = np.r_[0, np.cumsum((rate[1:] + rate[:-1]) / 2)] / FPS; t0 = 4.4 / RUN; tj = np.maximum(t - t0, 0); on = t < t0; ph = np.pi * STEP * np.minimum(t, t0) + np.pi * STEP * 40 / FPS; s = TIP - 4.4 + RUN * np.minimum(t, t0) + 6.6 * tj; P, e, M = run('leap', s, t, ph); V0 = 3.9; air = V0 * tj - 4.905 * tj ** 2; fl = ss(0, .16, tj); e = e + UP * (air - .045 * np.abs(np.sin(ph)) * fl)[:, None]; hit = np.argmax(e[:, 2] < LAKE + .12) if (e[:, 2] < LAKE + .12).any() else -1; print('eye meets the water in frame', hit, 'of', len(f), 'at', e[hit].round(1), 'apex frame', e[:, 2].argmax()); sg = keyed(tj, [(0, -9), (.28, -4), (.55, -26), (.85, -58), (1.3, -74)]); yw = keyed(tj, [(0, 0), (.3, -10), (.7, -6), (1.3, 0)])
see('leap', e, aim(YJ + np.radians(yw) + np.radians(1.5) * np.sin(ph) * ~on * 0, np.radians(sg), np.radians(keyed(tj, [(0, 0), (.4, 7), (1.2, -5)]))), 1146., RUN * rate); (A, L) = runner(ph); A2, L2 = [], []
for (p, d, up), l, sd, w in zip(A, L, (1, -1), (0., 1.4)):       # in the air the palms turn down and the hands spread for balance; before the water they press down
    tk = ss(.55, 1.0, tj)[:, None]; mix = lambda a, b, q: a * (1 - q) + b * q; m, k = ss(.02, .34, tj)[:, None], ss(0, .30, tj)[:, None]
    pj = np.stack([.17 + .03 * np.sin(tj * 9 + w), sd * (.37 + .02 * np.sin(tj * 7 + w)), -.30 + .04 * np.sin(tj * 8 + w)], -1); dj = np.stack([.82 + 0 * tj, sd * (.10 + .09 * np.sin(tj * 9 + w)), .50 + .14 * np.sin(tj * 8 + w)], -1); uj = np.stack([-.50 + 0 * tj, sd * (.18 + .12 * np.sin(tj * 8 + w)), 1. + 0 * tj], -1)
    pj, dj, uj = mix(pj, np.array([.26, sd * .32, -.42]), tk), mix(dj, np.array([.66, -sd * .20, -.46]), tk), mix(uj, np.array([.45, sd * .20, 1.]), tk); A2.append((mix(p, pj, k), unit(mix(unit(d), unit(dj), k)), mix(unit(up), unit(uj), m)))
    L2.append(l * (1 - fl) + fl * (np.radians(12) + np.radians(24) * np.sin(tj * 8.5 + w * 1.6) * (1 - tk[:, 0]) + np.radians(34) * tk[:, 0]))
body('leap', e, M, A2, L2, 'leap', P + UP * np.maximum(air, -.8)[:, None], (tj > .07).astype(int) + (tj > .17))
# the others are there to see it: the motorboat rushes past, the kite sails overhead
n = len(f); a = np.array([672., -17.]); d = unit(np.array([-.25, -1.])); x = a + d * (15. * (t - .55))[:, None]; lev('leap', x, np.full(n, np.arctan2(d[1], d[0]))); q = np.c_[x, LAKE + .18 + .04 * np.sin(t * 9)], aim(np.full(n, np.arctan2(d[1], d[0])), np.radians(5) + 0 * t, np.radians(-20 if SAIL else -7) + 0 * t); rig('boat', 'leap', *q); (crewed('leap', *q, 50 + 0 * t, 60 + 3 * np.sin(t * 4), 1 + 0 * t, True) if SAIL else rig('skip', 'leap', *q)); p = np.array([671., -27.5, 16.]) + np.outer(t - .9, [-6., -7., -.6]); wings('leap', p, aim(np.full(n, np.arctan2(-7., -6.)), 0 * t, np.radians(-16) + 0 * t), np.radians(9) + np.radians(5) * np.sin(t * 5)); ship('leap', (770, 60), -1.9, 4., t)


glide()


# ---------------------------------------------------------------- the chocolate maker: a room high above the bay, its window towards the Alps. Room axes: x to the window, y left, z up
SHOP = np.array([420., -260., 50.]); RS_ = rotm('z', np.radians(90 - 144.5))[0]; CK = np.load(f'{GEO}/choc.npz'); TOP = .94; shop = lambda p: SHOP + np.asarray(p, float) @ RS_.T; TURN = np.diag([-1., -1, 1])
def lookat(take, e, q, roll=0., foc=1., v=0.): d = shop(q) - shop(e); a = START[IX[take]]; FOC[a:a + len(e)] = foc; see(take, shop(e), aim(np.arctan2(d[:, 1], d[:, 0]), np.arctan2(d[:, 2], np.hypot(d[:, 0], d[:, 1])), roll), 1146., v)
def light(take, d): a = START[IX[take]]; SUNS[a:a + NF[IX[take]]] = RS_ @ unit(np.array(d, float))
t = T('cho'); f = np.arange(len(t)); k_ = lambda *q: keyed(f, q); n = len(t); still = np.tile(RS_, (n, 1, 1)); CP = np.array([.84, .10, 0.])
for take in ('cho', 'chp'): rig('shop', take, np.tile(SHOP, (n, 1)), still)
light('cho', (-.50, .46, .74)); light('chp', (.50, .34, .80)); B = still @ TURN @ rotm('z', np.radians(4 * np.sin(t * 2.6))) @ rotm('x', np.radians(1.5 * np.sin(t * 5.2))); at = lambda q: shop(CP) + np.einsum('nij,j->ni', B, np.array(q, float))
rig('chb', 'cho', at([0, 0, 0]), B); H = B @ rotm('z', np.radians(k_((0, -26), (14, -24), (22, 1), (50, 3)))) @ rotm('y', np.radians(k_((0, 24), (14, 22), (22, -3), (30, 1), (35, 6), (40, -2), (50, 0)))) @ rotm('x', np.radians(k_((20, 0), (30, 5), (50, 6)))); rig('chh', 'cho', at([.018, 0, 1.628]), H)
A = B @ rotm('y', np.radians(k_((0, 4), (12, -24), (26, -10), (40, -30), (50, -18)))) @ rotm('z', np.radians(5 * np.sin(t * 3.4))); el = at(CK['elbow']); rig('cha', 'cho', el, A); ld = el + np.einsum('nij,j->ni', A, CK['ladle'] - CK['elbow']); rig('pour', 'cho', ld + [0, 0, .012], np.tile(np.eye(3), (n, 1, 1))); print('ladle over the counter', ((ld - SHOP) @ RS_)[[0, 12, 40]].round(2))
pts = lambda *q: np.stack([keyed(f, [(a, p[j]) for a, p in q]) for j in range(3)], 1); lookat('cho', pts((0, (-1.30, -1.98, 1.62)), (10, (-1.34, -1.42, 1.60)), (22, (-1.02, -.42, 1.56)), (50, (-.52, .02, 1.55))), pts((0, (.02, -1.86, 1.36)), (9, (.04, -1.50, 1.36)), (22, (.62, .10, 1.44)), (50, (.80, .12, 1.50))), np.radians(k_((0, 6), (20, -3), (50, 0))), k_((0, 1.55), (22, 1.65), (50, 1.95)), 1.2)
# through their own eyes: rosettes of cream on the half beat, then one of them is for the child
TR_ = np.array([.13, -.24, TOP]); sp_o = np.argsort(CK['spots'][:, 1] - 5 * CK['spots'][:, 0]); spot = CK['spots'][sp_o] + TR_; ROW = 7; rig('tray', 'chp', np.tile(shop(TR_), (n, 1)), still)
for j, p in enumerate(spot): rig(f'sw{j}', 'chp', np.tile(shop(p), (n, 1)), still, (f >= 5 * j + 3) if j < ROW else j > ROW)
tip = np.zeros((n, 3))
for i in range(n): j = min(i // 5, ROW - 1); g = min(i / 5 - j, 1.6); a, b = spot[j], spot[min(j + 1, ROW - 1)]; m = ss(.62, 1.0, g) if j < ROW - 1 else 0.; q = 2 * np.pi * g * 2.2; tip[i] = a * (1 - m) + b * m + [.007 * np.cos(q) * (1 - m), .007 * np.sin(q) * (1 - m), .006 + .020 * ss(0, .6, g) + .030 * np.sin(np.pi * m)]
away = ss(34, 46, f)[:, None]; tip = tip + away * np.array([.34, .46, .02]); W_ = still @ TURN; rig('pvr', 'chp', shop(tip), W_ @ rotm('x', np.radians(5 * np.sin(f / 5 * 2 * np.pi)) * (1 - away[:, 0])) @ rotm('y', np.radians(-10) * away[:, 0]))
gift = pts((0, (.30, -.60, TOP + .13)), (28, (.29, -.58, TOP + .14)), (40, (.06, -.54, TOP + .19)), (45, (-.18, -.47, TOP + .33)), (50, (-.20, -.46, TOP + .33))); rig('pvl', 'chp', shop(gift + .004 * np.stack([wob(n, 1.2, 71), wob(n, 1.2, 72), wob(n, 1.2, 73)], 1)), W_ @ rotm('y', np.radians(k_((0, 0), (28, 0), (46, -8)))))
hop = .016 * np.abs(np.sin(np.pi * f / 5)) * ss(30, 38, f); rig('kid', 'chp', shop(np.stack([0 * t - .90, 0 * t - .34, hop], 1)), still); rig('dad', 'chp', shop(np.tile([-1.35, .42, 0.], (n, 1))), still @ rotm('z', np.radians(-14 + 2 * np.sin(t * 2))))
hd = pts((0, (.70, -.10, 1.60)), (30, (.68, -.08, 1.60)), (50, (.60, -.12, 1.58))) + .004 * np.stack([wob(n, 1.5, 75), wob(n, 1.5, 76), wob(n, 2.2, 77)], 1); lookat('chp', hd, pts((0, (.10, -.36, .98)), (28, (.08, -.20, .98)), (38, (-.74, -.20, 1.17)), (44, (-.90, -.14, 1.22)), (50, (-.90, -.14, 1.23))), np.radians(k_((0, -3), (30, 2), (50, 0))), k_((0, 1.75), (28, 1.6), (40, 1.42), (50, 1.46)), .5)


# ---------------------------------------------------------------- tennis by the lake: a serve and what comes of it
import pov_tennis; BALL = pov_tennis.play(see, FOC, SUNS, START, IX, aim, rig=rig, keyed=keyed, wob=wob, rotm=rotm, gf=gf)


# ---------------------------------------------------------------- those who wave at us
for i, (x, y, z, a) in enumerate(PP['wavers']):
    for take in (('cab', 'cabx', 'trn') if y > 60 else ('boat', 'boatx', 'run', 'leap')):
        n = NF[IX[take]]; t = np.arange(n) / FPS; w = np.radians(6 + 25 * np.sin(2 * np.pi * (1.75 + .13 * (i % 4)) * t + i * 1.7)); rig(f'wv{i}', take, np.tile([x, y, z], (n, 1)), aim(a, 0) @ rotm('x', w))

names = sorted(k for k in RIG if RIG[k][2].any()); three = lambda a: np.repeat(np.asarray(a)[:, None], 3, 1)
if __name__ == '__main__':
    np.savez(f'{BUILD}/{TRACK}.npz', start=START, lid=np.zeros(N), shot=np.repeat(np.arange(len(TAKES)), NF), names=np.array([a for a, _ in TAKES]), foc=FOC, sun=SUNS, eye=three(EYE), R=three(ROT), s=three(SR), v=three(VV), bike=three(BK['bike']), Rb=three(BK['Rb']), steer=three(BK['steer']), wheel=three(BK['wheel']), grade=three(BK['grade']), rig=np.array(names), rig_P=np.stack([RIG[k][0] for k in names]), rig_M=np.stack([RIG[k][1] for k in names]), rig_on=np.stack([RIG[k][2] for k in names]), hit=hit)
    print('frames', N, dict(zip([a for a, _ in TAKES], START)), 'rigs', len(names)); ds = Raster(r['dsm']); k = START[IX['bird']] + np.arange(NF[IX['bird']]); c = EYE[k, 2] - ds(EYE[k, 0], EYE[k, 1]); print('kite above what is below it: min', c.min().round(1), 'in frame', c.argmin(), ' distance to the tower axis', np.linalg.norm(EYE[k, :2] - TC, axis=1).min().round(1))
