"""The rally by the lake, ten beats: a serve, looked at ('ten'), and what comes of it, through the eyes of the one who returns ('tep').
F counts the frames of both takes together: struck at 40, over the net past the camera and into its lens at 50 (the cut), up from the clay at 53.5, returned
at 60, volleyed high at 80, smashed at 100 - which is the cut to the diorama, where the camera flies after the ball. All blows fall on a beat."""
from common import *
import geo_tennis as GT
from geo_tennis import AT, AX, AY, SHL, NECK, HIP, WAIST, RKG, WR, LU, LF, LT_, LS

RC = np.stack([np.r_[AX, 0], np.r_[AY, 0], [0, 0, 1.]], 1); BASE = np.r_[AT, float(np.load(f'{GEO}/tennis.npz')['z']) if os.path.exists(f'{GEO}/tennis.npz') else 7.4]
world = lambda p: BASE + np.asarray(p, float) @ RC.T
F = np.arange(101.); N_ = len(F); V = lambda *p: np.array(p, float); tile = lambda v: np.tile(np.asarray(v, float), (N_, 1)); dot = lambda a, b: (a * b).sum(-1, keepdims=True); mv = lambda M, p: np.einsum('nij,...j->ni', M, np.asarray(p, float)) if np.ndim(p) == 1 else np.einsum('nij,nj->ni', M, p)
SERVE = V(12.1, 1.1, 0); TURN = V(-1, -1, 1)                                  # where the server stands; the server's own axes look back along the court
near = lambda p: SERVE + np.asarray(p, float) * TURN                          # server's axes -> court


# ---------------------------------------------------------------- the ball
HIT1, BOUNCE, HIT2, HIT3, HIT4 = near((.62, -.02, 2.55)), V(-5.6, -2.3, .046), V(-11.78, -3.25, .98), V(5.6, 2.1, 1.35), V(-11.06, -2.70, 2.62); T1, TB, T2, T3, T4 = 40, 53.5, 60, 80, 100
def arc(a, b, f0, f1, g=9.81):
    t, d = (F - f0) / FPS, (f1 - f0) / FPS; v = (b - a) / d + V(0, 0, g * d / 2); return a + v * t[:, None] - V(0, 0, g / 2) * t[:, None] ** 2
def flight(hand):
    """The ball in the axes of the court; until 20 it lies in the hand."""
    L = [(20, 41, arc(hand[20], HIT1, 20, 40)), (40, 54, arc(HIT1, BOUNCE, T1, TB)), (54, 61, arc(BOUNCE, HIT2, TB, T2)), (60, 81, arc(HIT2, HIT3, T2, T3)), (80, 101, arc(HIT3, HIT4, T3, T4, 16.))]; p = hand.copy()
    for a, b, q in L: p[a:b] = q[a:b]
    return p


# ---------------------------------------------------------------- how bodies move
class Stage:
    def __init__(s, **k): s.__dict__.update(k)
    def key(s, *k): f = np.array([q[0] for q in k], float); v = np.array([np.atleast_1d(q[1]) for q in k], float); return np.stack([s.keyed(F, np.c_[f, v[:, j]]) for j in range(v.shape[1])], 1)
    def one(s, *k): return s.keyed(F, k)
    def put(s, name, P, M, takes=('ten', 'tep')):
        if name[:3] == 'tb_': P, M = near(P), np.diag(TURN) @ M
        for tk, a in (('ten', 0), ('tep', 50)):
            if tk in takes: s.rig(name, tk, world(P[a:a + 50]), RC @ M[a:a + 50])
def axes(z, x):
    """Column axes with z as given and x as near to its hint as can be."""
    z = unit(z); x = unit(x - z * dot(x, z)); return np.stack([x, np.cross(z, x), z], -1)
def reach(a, b, l1, l2, pole):
    """The joint between two bones from a towards b, bent the way pole points, and where the end comes to lie."""
    d = b - a; L = np.linalg.norm(d, axis=1, keepdims=True); u = d / L; L = np.clip(L, abs(l1 - l2) + .02, (l1 + l2) * .9985); x = (l1 * l1 - l2 * l2 + L * L) / (2 * L); y = np.sqrt(np.maximum(l1 * l1 - x * x, 0)); w = unit(pole - u * dot(pole, u)); return a + u * x + w * y, a + u * L
def track(steps):
    """Ankle, foot axes and the way the knee points. steps: (from, to, x, y, degrees[, lift of the step before]): the foot stands; between two it swings."""
    P, yaw, pit = np.zeros((N_, 3)), np.zeros(N_), np.zeros(N_)
    for i, q in enumerate(steps):
        a, b, x, y, w = q[:5]; k = (F >= a) & (F <= b); P[k] = [x, y, .088]; yaw[k] = w
        if i:
            a0, b0, x0, y0, w0 = steps[i - 1][:5]; h = q[5] if len(q) > 5 else .17; k = (F > b0) & (F < a); u = (F[k] - b0) / (a - b0); e = u * u * (3 - 2 * u); P[k] = np.stack([x0 + (x - x0) * e, y0 + (y - y0) * e, .088 + h * np.sin(np.pi * u ** .8)], 1); yaw[k] = w0 + (w - w0) * e; pit[k] = 62 * np.sin(np.pi * np.clip(u * 1.35, 0, 1)) * min(1., h / .15) - 16 * np.exp(-((u - .93) / .10) ** 2)
    return P, yaw, pit
def body(s, no, pel, hip, tor, head, eye_at, L, R, takes=('ten', 'tep')):
    """Pelvis at pel with axes hip, trunk axes tor, head axes head; L, R: tracks of the feet. Returns shoulders, left and right."""
    s.put(no + 'pel', pel, hip, takes); w = pel + mv(hip, WAIST); s.put(no + 'tor', w, tor, takes); n = w + mv(tor, NECK); s.put(no + 'head', n + mv(head, V(.010, 0, .100)), head, takes)
    for k, sd, (P, yaw, pit) in (('l', 1, L), ('r', -1, R)):
        a = pel + mv(hip, HIP * V(1, sd, 1)); M = s.rotm('z', np.radians(yaw)) @ s.rotm('y', np.radians(pit)); fwd = s.rotm('z', np.radians(yaw))[..., 0]; kn, an = reach(a, P, LT_, LS, unit(fwd * .8 + hip[..., 0] * .5) + V(0, 0, .15)); s.put(no + 'th_' + k, a, axes(a - kn, fwd), takes); s.put(no + 'sh_' + k, kn, axes(kn - an, fwd), takes); s.put(no + 'ft_' + k, an, M, takes)
    return w + mv(tor, SHL), w + mv(tor, SHL * V(1, -1, 1)), n
def armed(s, no, sh, G, dir_, hits, pole, l1, l2, names, takes=('ten', 'tep')):
    """The arm with the racket: grip at G, its tip towards dir_, strings facing hits. Moves the racket along when the arm is too short."""
    x = unit(dir_); z = unit(hits - x * dot(hits, x)); M = np.stack([x, np.cross(z, x), z], -1); w = G + mv(M, WR); el, w2 = reach(sh, w, l1, l2, pole); G = G + w2 - w; ua, fa, rk = names; s.put(ua, sh, axes(sh - el, pole), takes); s.put(fa, el, axes(el - w2, z), takes); [s.put(r, G, M, takes) for r in rk]; return G, M
def free(s, sh, W, palm, pole, l1, l2, names, takes=('ten', 'tep')): el, w = reach(sh, W, l1, l2, pole); s.put(names[0], sh, axes(sh - el, pole), takes); M = axes(el - w, palm); s.put(names[1], el, M, takes); return w - M[..., 2] * .085 + M[..., 0] * .040


# ---------------------------------------------------------------- the one who serves
def server(s):
    k, o = s.key, s.one; rz, ry, rx = (lambda a, q=q: s.rotm(q, np.radians(a)) for q in 'zyx')
    L = track([(-1, 37, -.02, .04, -48), (45.5, 51.5, .50, .02, -6, .16), (57, 62, 2.15, .02, 0, .30), (67, 72, 4.10, -.15, 0, .30), (79, 101, 6.32, -.30, -12, .20)]); R = track([(-1, 38, -.50, -.12, -92), (51.5, 57, 1.25, -.30, 0, .62), (62, 67, 3.15, -.42, 0, .30), (73, 101, 5.35, -.66, -42, .22)])
    px = o((0, -.27), (10, -.29), (22, -.27), (30, -.16), (38, .06), (45, .42), (51.5, 1.0), (57, 1.75), (62, 2.65), (67, 3.62), (72, 4.62), (79, 5.72), (84, 5.84), (100, 5.78)); py = o((0, -.04), (38, -.02), (52, -.12), (62, -.18), (72, -.32), (80, -.44), (100, -.46)); run = ss(50, 55, F) * (1 - ss(70, 76, F))
    pz = o((0, .905), (9, .90), (18, .895), (28, .80), (34, .87), (38, .99), (41, 1.05), (45.5, .90), (49, .84), (54, .87), (72, .87), (79, .77), (84, .80), (90, .86), (100, .84)) + run * .030 * np.cos((F - 54.) / 5 * 2 * np.pi) + (1 - run) * .003 * np.sin(F / 6.); pel = np.stack([px, py, pz], 1)
    yaw = o((0, -70), (12, -72), (28, -84), (34, -66), (40, -18), (45, 4), (52, 0), (70, 0), (75, -26), (80, -6), (90, 0), (100, 0)); pit = o((0, 3), (20, 0), (30, -7), (38, 4), (45, 24), (52, 20), (62, 10), (72, 10), (80, 14), (90, 8), (100, 6)); rol = o((0, 0), (30, 6), (40, -8), (47, 0), (100, 0)); hip = rz(yaw) @ ry(pit) @ rx(rol)
    tor = hip @ rz(o((0, 4), (12, 0), (28, -24), (34, -20), (40, 16), (46, 34), (55, 4), (62, 0), (74, -34), (80, 10), (86, 18), (100, 0)) + run * 11 * np.sin((F - 54.) / 10 * 2 * np.pi)) @ ry(o((0, 4), (16, 5), (28, -13), (34, -14), (40, 7), (46, 26), (54, 10), (80, 8), (100, 6))) @ rx(o((0, 0), (22, 4), (29, 13), (35, 2), (40, -23), (46, -8), (56, 0), (80, -6), (100, 0)))
    # the ball leaves the left hand at 20; everything about the hands is given from the middle of the hips, height from the ground
    rel = lambda q: np.stack([q[:, 0] + px, q[:, 1] + py, q[:, 2]], 1)
    neck = pel + mv(hip, WAIST) + mv(tor, NECK); wl = rel(k((0, (.40, -.10, 1.09)), (8, (.38, -.08, 1.03)), (13, (.30, .02, .82)), (20, (.46, .08, 1.80)), (28, (.36, .10, 1.92)), (34, (.30, .10, 1.72)), (38, (.20, .12, 1.26)), (43, (.10, .20, 1.12)), (50, (.14, .30, 1.02)), (56, (.28, .22, 1.06)), (61, (-.05, .32, 1.0)), (67, (.30, .20, 1.08)), (74, (.46, .16, 1.24)), (80, (.06, .56, 1.22)), (88, (.36, .16, 1.06)), (100, (.38, .10, 1.08))))
    ex = mv(tor, V(1, 0, 0)); sl, sr = (pel + mv(hip, WAIST) + mv(tor, SHL * V(1, q, 1)) for q in (1, -1)); palm = k((0, (0, -.2, 1)), (13, (.3, 0, 1)), (20, (.15, 0, 1)), (28, (.4, -.2, 1)), (40, (.2, -1, .2)), (100, (.2, -1, .2)))
    hand = free(s, sl, wl, palm, k((0, (-.2, .5, -1)), (20, (.1, 1, -.5)), (30, (.2, 1, -.4)), (45, (-.4, .8, -.6)), (100, (-.4, .6, -1))), LU, LF, ('tb_ua_l', 'tb_fa_l')); hand[:, 2] += .018
    G = rel(k((0, (.38, -.20, 1.12)), (8, (.36, -.22, 1.07)), (15, (.0, -.42, .82)), (21, (-.46, -.42, 1.02)), (28, (-.40, -.34, 1.50)), (33, (-.28, -.28, 1.66)), (37, (-.02, -.24, 1.90)), (40, (.513, -.047, 2.085)), (43, (.62, .10, 1.50)), (47, (.32, .36, .96)), (55, (.32, .08, 1.00)), (61, (.40, -.02, 1.06)), (67, (.30, .06, 1.00)), (74, (.02, -.54, 1.20)), (80, (.545, -.225, 1.075)), (84, (.64, -.02, 1.18)), (92, (.40, -.02, 1.06)), (100, (.40, -.04, 1.10))))
    d = k((0, (.80, -.15, .52)), (8, (.82, -.15, .46)), (12, (.45, -.35, -.40)), (15, (-.25, -.45, -.85)), (21, (-.92, -.2, -.1)), (25, (-.55, -.1, .75)), (28, (.02, .12, 1)), (30, (-.70, .02, .62)), (31.5, (-.90, -.10, -.15)), (33, (-.28, -.15, -.95)), (35, (-.45, -.25, -.85)), (37, (-.85, -.30, -.15)), (38.5, (-.70, -.10, .72)), (40, (.10, .10, .99)), (41.5, (.72, .22, .55)), (43, (.80, .32, -.50)), (47, (-.15, .55, -.80)), (51, (.45, .60, -.35)), (55, (.70, .40, .50)), (67, (.72, .35, .55)), (71, (.35, -.40, .80)), (74, (-.25, -.60, .72)), (77, (-.05, -.95, .30)), (80, (.22, -.80, .55)), (84, (.55, -.25, .78)), (92, (.72, .25, .62)), (100, (.60, .20, .75)))
    n = k((0, (-.1, -1, 0)), (12, (-.2, -1, .2)), (21, (.1, -.9, .4)), (28, (1, -.1, 0)), (30, (.62, 0, .78)), (31.5, (-.1, 0, 1)), (33, (-.95, 0, .28)), (37, (-.15, 0, 1)), (38.5, (.72, 0, .70)), (40, (1, 0, -.10)), (41.5, (.60, 0, -.80)), (43, (-.50, 0, -.85)), (47, (-.95, -.2, .1)), (55, (0, -.8, .6)), (67, (0, -.8, .6)), (74, (.85, -.45, 0)), (80, (1, .1, .30)), (84, (.8, .5, -.2)), (100, (.1, -.9, .3)))
    pole = k((0, (-.3, -.6, -.7)), (15, (-.5, -.6, 0)), (21, (-.2, -.7, -.6)), (28, (-.6, -.7, -.2)), (34, (.1, -.6, .8)), (37, (.4, -.8, .5)), (40, (-.1, -1, .1)), (45, (.2, -1, .3)), (55, (-.4, -.6, -.7)), (74, (-.5, -.6, -.5)), (80, (-.4, -.7, -.6)), (100, (-.4, -.5, -.8)))
    G, M = armed(s, 'tb', sr, G, d, n, pole, LU, LF, ('tb_ua_r', 'tb_fa_r', ('tb_rk', 'tb_rks'))); c = G + M[..., 0] * RKG          # the ball goes where the racket really is
    global HIT1, HIT3; HIT1, HIT3 = near(c[40]), near(c[80]); ball = flight(near(hand)); b = (ball - SERVE) * TURN; look = unit(b - neck - V(0, 0, .12)); face = tile(unit(V(1., -.12, -.03))); far = tile(unit(V(1, .15, -.02))); w = lambda *q: o(*q)[:, None]; g = face * (1 - w((0, 0), (13, 0), (20, 1), (100, 1))) + look * w((0, 0), (13, 0), (20, 1), (100, 1)); g = unit(g * (1 - w((0, 0), (42, 0), (46, 1), (62, 1), (66, 0), (100, 0))) + far * w((0, 0), (42, 0), (46, 1), (62, 1), (66, 0), (100, 0)))
    g = s.gf(g, 1.2, axis=0); hy, hp = np.arctan2(g[:, 1], g[:, 0]), np.arcsin(np.clip(unit(g)[:, 2], -1, 1)); hp = np.minimum(hp, np.radians(52)); head = rz(np.degrees(hy)) @ ry(-np.degrees(hp)) @ rx(o((0, 5), (12, 3), (24, -4), (40, -12), (48, 0), (100, 0)))
    body(s, 'tb_', pel, hip, tor, head, None, L, R)
    q = neck + mv(head, V(.010 - .128, 0, .100 + .072)); a = np.gradient(np.gradient(s.gf(q, 1.5, axis=0), axis=0), axis=0) * FPS ** 2; sw = s.gf(np.einsum('nij,ni->nj', head, -a - V(0, 0, 9.81)), 1.5, axis=0); s.put('tb_pony', q, head @ axes(-unit(sw + V(-1.5, 0, 0)), tile(V(1, 0, 0))))          # her hair hangs where weight and swing take it
    return ball


# ---------------------------------------------------------------- the one who returns, from inside
def returner(s, ball):
    k, o = s.key, s.one; only = ('tep',); rz, ry, rx = (lambda a, q=q: s.rotm(q, np.radians(a)) for q in 'zyx')
    E = k((0, (-12.9, -2.2, 1.60)), (50, (-12.80, -2.24, 1.55)), (55, (-12.55, -2.38, 1.50)), (60, (-12.30, -2.53, 1.53)), (66, (-12.05, -2.42, 1.60)), (77, (-11.95, -2.35, 1.56)), (82, (-12.05, -2.42, 1.62)), (90, (-12.10, -2.48, 1.60)), (95, (-11.85, -2.50, 1.60)), (100, (-11.58, -2.52, 1.71))); E[:, 2] += .012 * np.sin(F * .9) * ss(60, 66, F) * (1 - ss(78, 84, F))
    sh = k((50, (-.02, -.24, -.26)), (56, (-.07, -.24, -.27)), (60, (-.03, -.23, -.29)), (66, (.10, -.04, -.27)), (77, (-.03, -.19, -.25)), (87, (-.12, -.16, -.24)), (95, (-.03, -.18, -.16)), (100, (.02, -.18, -.13))); sl = k((50, (.02, .18, -.25)), (60, (-.06, .18, -.25)), (66, (-.12, .12, -.25)), (77, (-.03, .19, -.25)), (87, (.08, .16, -.20)), (95, (.04, .18, -.24)), (100, (-.06, .18, -.28)))
    G = k((50, (-.18, -.62, -.30)), (54, (-.16, -.68, -.50)), (57, (.12, -.60, -.64)), (60, (.485, -.262, -.462)), (62, (.60, -.06, -.36)), (64, (.56, .14, -.20)), (68, (.34, .30, -.02)), (71, (.40, .12, -.40)), (77, (.46, -.10, -.56)), (83, (.36, -.30, -.40)), (89, (.08, -.36, .02)), (93, (-.04, -.34, .14)), (97, (.18, -.30, .34)), (100, (.42, -.205, .458)))
    d = k((50, (-.75, -.45, .45)), (54, (-.80, -.58, -.10)), (57, (-.45, -.88, -.25)), (60, (.10, -.97, -.21)), (62, (.72, -.45, .30)), (64, (.60, .25, .75)), (68, (-.30, .60, .72)), (71, (.40, .60, .35)), (77, (.80, .42, .22)), (83, (.62, -.10, .70)), (89, (-.10, -.18, .98)), (93, (-.72, -.20, -.55)), (95.5, (-.90, -.15, .10)), (98, (-.55, -.08, .82)), (100, (.18, .05, .98)))
    n = k((50, (.6, -.7, .1)), (57, (.85, -.45, .15)), (60, (1, .10, .20)), (62, (.6, .75, -.2)), (64, (-.1, .95, -.25)), (68, (-.6, .4, -.6)), (72, (-.2, -.8, .5)), (77, (.2, -.95, .25)), (84, (.6, -.8, 0)), (89, (1, -.2, 0)), (93, (-.4, 0, .9)), (95.5, (.1, 0, 1)), (98, (.8, 0, .6)), (100, (1, 0, -.16)))
    pole = k((50, (-.4, -.5, -.8)), (60, (-.5, -.5, -.8)), (64, (0, -.8, -.6)), (77, (-.3, -.7, -.8)), (89, (-.3, -1, -.2)), (95, (.1, -1, .3)), (100, (0, -1, .1)))
    H, M = armed(s, 'ta', E + sh, E + G, d, n, pole, .34, .265, ('ta_ua_r', 'ta_fa_r', ('ta_rk', 'ta_rks')), only); c = H + M[..., 0] * RKG; print('returner: racket misses the ball by', np.round([np.linalg.norm(c[60] - HIT2), np.linalg.norm(c[100] - HIT4)], 3))
    w = k((50, (.40, .44, -.40)), (60, (.24, .52, -.34)), (66, (.20, .46, -.40)), (73, (.42, .20, -.40)), (77, (.46, .10, -.36)), (84, (.44, .24, -.20)), (91, (.47, .17, .20)), (95, (.42, .18, .16)), (100, (.24, .30, -.22))); free(s, E + sl, E + w, k((50, (.2, -.8, -.5)), (77, (.1, -1, .1)), (84, (1, -.4, .3)), (92, (1, -.2, .4)), (100, (.3, -.9, 0))), k((50, (-.2, .6, -.8)), (84, (-.1, .7, -.8)), (100, (-.2, .8, -.6))), .30, .265, ('ta_ua_l', 'ta_fa_l'), only)
    # the rest of the body is there for its shadow
    yaw = o((50, -38), (60, 22), (66, 40), (77, 0), (88, -44), (100, 16)); hip = rz(yaw * .6) @ ry(6 + 0 * F); tor = rz(yaw) @ ry(12 + 0 * F); pel = E + mv(rz(yaw * .5), V(-.20, 0, 0)); pel[:, 2] -= .735; body(s, 'sa_', pel, hip, tor, rz(yaw * .4), None, track([(-1, 53, -12.55, -1.95, 0), (58, 70, -12.15, -2.25, 0), (76, 84, -11.95, -2.10, 0), (90, 101, -11.75, -2.35, -30)]), track([(-1, 55, -12.95, -2.65, -40), (63, 72, -12.35, -2.80, -10), (78, 86, -12.0, -2.65, 0), (89, 101, -12.45, -2.70, -70)]), only)
    # the eyes follow the ball, the head a little later
    g = unit(ball - E); gy, gp = np.unwrap(np.arctan2(g[:, 1], g[:, 0])), np.arcsin(g[:, 2]); q = V(5.9, 1.55, 1.2) - E; by, bp = np.arctan2(q[:, 1], q[:, 0]), np.arctan2(q[:, 2], np.hypot(q[:, 0], q[:, 1])); u = np.radians
    yw = o((50, 7.), (54, 0.), (57, -13), (60, -27), (62, -24), (66, 2), (70, 8.5), (80, 9.), (88, 7.5), (95, 4), (100, 2)) + .5 * s.wob(N_, .8, 81); pt = o((50, -3), (54, -7), (58, -15), (60, -17), (63, -10), (68, 1.5), (74, 2.5), (80, 3.0), (86, 7), (92, 15), (97, 25), (100, 30)) + .35 * s.wob(N_, 2.5, 82); rl = o((50, 0), (58, 5), (62, -3), (70, 0), (90, 2), (97, -4), (100, -6))
    foc = o((50, 1.42), (56, 1.18), (60, 1.06), (63, 1.12), (71, 2.35), (75, 2.90), (81, 2.90), (88, 1.55), (94, 1.12), (100, 1.0)); return E, s.aim(u(yw), u(pt), u(rl)), foc


# ---------------------------------------------------------------- the camera that watches the serve, and gives way to the ball
def watch(s, ball):
    k, o = s.key, s.one; b = (ball - SERVE) * TURN; c = k((0, (1.55, -2.7, 1.52)), (4, (1.50, -1.62, 1.50)), (8, (1.36, -.86, 1.47)), (13, (1.42, -.76, 1.42)), (19, (1.95, -.72, 1.25)), (26, (2.75, -.62, .95)), (34, (3.30, -.40, .86)), (38, (3.55, -.10, 1.0)), (40, (3.95, .10, 1.22)), (42, (5.35, .50, 1.52)), (44, (7.30, .98, 1.70)), (46, (9.60, 1.52, 1.70)), (47, (10.72, 1.76, 1.62)), (48, (11.72, 2.00, 1.47)), (49, (12.66, 2.28, 1.27)), (50, (13.70, 2.52, 1.06))); q = k((0, (.2, -3.2, 1.35)), (4, (-.10, -1.0, 1.42)), (8, (-.12, -.10, 1.50)), (19, (-.05, -.06, 1.62)), (27, (.05, .02, 1.74)), (36, (.15, .02, 1.82)), (40, (.35, .02, 1.74)), (100, (.35, .02, 1.74))); w = ss(42, 47, F)[:, None]; aimed = q * (1 - w) + (b + V(-.3, 0, -.05)) * w; d = aimed - c
    foc = o((0, 1.35), (8, 1.70), (13, 1.72), (20, 1.46), (28, 1.14), (38, 1.12), (44, 1.18), (50, 1.10)); return near(c), np.stack([d[:, 0], d[:, 1], d[:, 2]], 1) * TURN, foc


DUST = [(38, near((-.02, .04, 0)), .35), (45.5, near((.50, .02, 0)), .5), (51.5, near((1.25, -.3, 0)), .3), (53.5, BOUNCE, 1.), (57, near((2.15, .02, 0)), .25), (62, near((3.15, -.42, 0)), .25), (67, near((4.10, -.15, 0)), .25), (73, near((5.35, -.66, 0)), .4), (79, near((6.32, -.30, 0)), .6)]          # clay in the air: when, where, how much
def play(see, FOC, SUNS, START, IX, aim, **k):
    s = Stage(aim=aim, **k); ball = server(s); E, M, foc = returner(s, ball); a, b = START[IX['ten']], START[IX['tep']]; I_ = np.tile(np.eye(3), (N_, 1, 1)); sp = s.rotm('y', np.cumsum(np.where(F < 20, 0, np.where(F < 40, .12, .9)))) @ s.rotm('x', .5 + 0 * F)
    s.put('tball', ball, sp); s.put('court', 0 * ball, I_); n = 50; look = lambda M: RC @ M
    c, d, fo = watch(s, ball); h, p = np.arctan2(d[:, 1], d[:, 0]), np.arctan2(d[:, 2], np.hypot(d[:, 0], d[:, 1])); Q = aim(np.unwrap(h) + np.radians(.25) * s.wob(N_, 1.5, 83), p + np.radians(.2) * s.wob(N_, 2., 84), np.radians(s.one((0, 7), (9, 2), (24, -4), (40, 3), (46, -5), (50, 0))))
    see('ten', world(c[:n]), look(Q[:n]), 1146., 1.); FOC[a:a + n] = fo[:n]; see('tep', world(E[50:100]), look(M[50:100]), 1146., 2.); FOC[b:b + n] = foc[50:100]; SUNS[a:a + n] = SUNS[b:b + n] = RC @ unit(V(-.50, -.58, .60)); print('ball crosses the net at', np.round(ball[(F > 40) & (F < 54)][np.argmin(np.abs(ball[(F > 40) & (F < 54), 0]))], 2), 'camera and ball at the cut', np.round(np.linalg.norm(c[49] - ball[49]), 2)); return ball
