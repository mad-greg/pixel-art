"""The camera's way over the diorama in the intro -> build/pov_path.json: the fall into the town at the start, the whips from one pair of
eyes to the next, the long way up at the end (the start comes last in the file). With it goes where the cyclist, the train, the boat, the kite and the jumper are, so that they can be painted into the diorama."""
import json
import px_iso as I
from pov import *

SCENE = os.environ.get('RIDE_SCENE', 'tennis')                               # what lies between the train and the boat: tennis by the lake, or 'choc'
BIG = 3.2; END = np.array([13900., 6200.]); CUT = [('w2', 2), ('w3', 2), ('w4', 2), ('outro', 16), ('intro', 8), ('w5', 2)]
world_ball = lambda F: pov_tennis.world(BALL[F])
def flat(p): x, y, _ = I.proj(np.asarray(p, float)); return np.stack([x, y], -1)
def pose(name, take, end, dt):
    """A rig carried on in a straight line before the first or after the last frame of its take."""
    a, b = START[IX[take]], START[IX[take] + 1]; P, M = (BK['bike'], BK['Rb']) if name == 'bike' else RIG[name][:2]; k, d = (a, P[a + 1] - P[a]) if end == 0 else (b - 1, P[b - 1] - P[b - 2]); return P[k] + d * FPS * dt, M[k]
VESSEL = ('yacht_a', 'yacht_b') if YACHT else ('solo_a', 'solo_b') if SOLO else ('skiff_a', 'skiff_b') if SAIL else ('boat', 'boat')
def actors(kind, take, end, dt):
    """[(mesh, place, axes)] and the point to look at."""
    if kind == 's8':
        e, _ = pose('cab', take, end, dt); q = qe[np.argmin(np.linalg.norm(we[:, :2] - e[:2], axis=1))] + 1.5; o = []
        for c in range(6): m = q - 12.5 - 25.2 * c; a, b = EAST(m + 8.5), EAST(m - 8.5); M = frame(a - b); o.append(('coach' if 0 < c < 5 else 'cabcar', (a + b) / 2, M * [-1, -1, 1] if c == 5 else M))
        return o, EAST(q - 6) + [0, 0, 2]
    if kind == 'kite': P, M = pose('kite', take, end, dt); return [('kite', P, M)], P
    if kind == 'boat': P, M = pose('boat', take, end, dt); return [(VESSEL[end if take == 'boat' else 0], P, M)], P + [0, 0, .8]
    if kind == 'choc': return [], NOWHERE
    if kind == 'ten': k = 0 if end == 0 else 99; return [(f'srv{k}', *player('tb_pel', k)), (f'ret{k}', *player('sa_pel', max(k, 50)))], (player('tb_pel', 0)[0] * .55 + REAL * .45 if k == 0 else player('sa_pel', k)[0]) + [0, 0, 1.]
    if kind == 'bike': P, M = pose('bike', take, end, dt); return [('cyc', P, M)], P + [0, 0, 1]
    P, M = pose('guy_run', take, end, dt); return [('guy_run', P, M)], P + [0, 0, 1]
# the court as it lies in the diorama (data/kilchberg_animations.json, network.extra_sports), by the shore south of where the film has built its own; the players stand on it as they do there
def village_court():
    f = next(q for q in json.load(open(I.DIO + 'data/kilchberg_animations.json'))['network']['extra_sports'] if q['kind'] == 'tennis'); y, dp = f['v'] * 12293, f['d16'] / 65535 * 4800 - 2400; d = (-(y - I.SHY) * I.MPP + I.CP * dp / I.SP) / (I.SP + I.CP ** 2 / I.SP); z = (I.CP * d - dp) / I.SP; e = I.ER * (f['u'] * 27971 - I.SHX) * I.MPP + I.ED * d
    a = np.array([np.cos(f['angle']), np.sin(f['angle'])]); return np.array([e[0] + 2683780. - ORG[0], e[1] + 1241890. - ORG[1], z / 1.16 + 348 - ORG[2]]), np.array([[a[0], -a[1], 0], [a[1], a[0], 0], [0, 0, 1.]]), np.array([.42 * f['h_m'] / 11.885, .40 * f['w_m'] / 5.485, 1.])
REAL, REAL_M, REAL_S = village_court()
def oncourt(p): return REAL + (((p - pov_tennis.BASE) @ pov_tennis.RC) * REAL_S) @ REAL_M.T
def player(name, k):
    """Where a player stands at F = k. Trees hide the southern half of that court, so the one we look at stands in the northern one: before the first take the two have changed ends."""
    p = oncourt(RIG[name][0][START[IX['ten']] + k] * [1, 1, 0] + [0, 0, pov_tennis.BASE[2]]); return (REAL * 2 - p, REAL_M * [-1, -1, 1]) if k <= 50 else (p, REAL_M)
NOWHERE = np.array([-150., -640., 100.])                                     # the chocolate maker's shop is invented and stands nowhere: the camera only races over meadows and trees, and cuts
def sm(x): x = np.clip(x, 0, 1); return x ** 3 * (10 - 15 * x + 6 * x * x)
CLOCK = dict(w2=25., w3=49., w4=73., outro=97., intro=1093., w5=121.)            # when in the life of the diorama: a stretch of 12 s runs on without a break, so every cut stays inside one. 1093: a bus and a car on Alte Landstrasse, and nobody where the rider is
out = []
def add(cut, cam, sc, act, **k): out.append(dict(cut=cut, t=round(CLOCK[cut] + sum(q['cut'] == cut for q in out) / FPS, 4), cx=float(cam[0]), cy=float(cam[1]), sc=float(sc), act=[(m, np.round(p, 3).tolist(), np.round(M, 4).tolist()) for m, p, M in act], **k))
for name, beats in CUT:
    n = beats * BEAT
    if name == 'intro':                                    # from where the film will end: a moment over the town, then down on to Alte Landstrasse and the rider
        for j in range(n):
            act, look = actors('bike', 'pano', 0, (j - n) / FPS); p = flat(look); u = (j + .5) / n; S0, S1 = .1155, BIG * 1.25; z = .05 * u + .55 * sm((u - .06) / .80) + .40 * np.clip((u - .45) / .55, 0, 1) ** 2.2; sc = S0 * (S1 / S0) ** z; w = p * .45 + END * .55 + [-.9 * (n - j), 0]
            far = np.clip((1 / sc - 1 / S1) / (1 / S0 - 1 / S1), 0, 1); add(name, p + (w - p) * far ** 1.55, sc, act)
    elif name[0] == 'w':
        (ka, ta), (kb, tb) = {'w5': (('s8', 'cab'), ('choc', 'cho') if SCENE == 'choc' else ('ten', 'ten')), 'w2': (('choc', 'chp') if SCENE == 'choc' else ('ten', 'tep'), ('boat', 'boat')), 'w3': (('boat', 'boat'), ('kite', 'bird')), 'w4': (('kite', 'bird'), ('guy', 'run'))}[name]
        for j in range(n):
            u = (j + .5) / n; a, pa = actors(ka, ta, 1, (j + 1) / FPS); b, pb = actors(kb, tb, 0, (j - n) / FPS); e = sm((u - .10) / .80); low = .50 if name in ('w2', 'w5') and SCENE == 'choc' else .36; dip = np.interp(u, [0, .5, 1], [0, 1, 0])
            if name == 'w5' and SCENE == 'choc': e, dip = 2 * sm(u / 2), min(1., u / .45)                      # never slows down, never comes near
            if name == 'w2' and SCENE == 'choc': e, dip = 1 - 2 * sm((1 - u) / 2), min(1., (1 - u) / .45)
            sc = np.exp(dip ** 1.3 * np.log(low / BIG)) * BIG; k = {}
            if ka == 'ten':                                # the smash goes out over the lake, and the camera goes with it
                hit_ = oncourt(world_ball(100)); to_ = np.r_[(pb + [3.4, -7.8, 0])[:2], LAKE]; go = lambda j: sm((j + .5 - 1.2) / 14.2); w = np.array([go(j - d) for d in np.arange(0, 3.2, .4)])
                if j < 15: k['ball'] = [(hit_ * (1 - q) + to_ * q + [0, 0, 46 * q * (1 - q)]).tolist() for q in w]
                else: k['splash'] = [*to_.tolist(), (j - 14.6) / FPS, .5]
            add(name, flat(pa) * (1 - e) + flat(pb) * e, sc, a + b, **k)
    else:
        P0 = np.array([*EYE[START[IX['leap']] + hit, :2], LAKE]); lp = START[IX['leap'] + 1] - 1
        for j in range(n):
            u = (j + .5) / n; z = sm((j - 4) / 66) * .5 + (1 - np.exp(-j / 17.)) * .5; z = min(1., z / .998); c = flat(P0); w = END + np.array([(j - 40) * .9, 0]); act = [(VESSEL[0], RIG['boat'][0][lp] + (RIG['boat'][0][lp] - RIG['boat'][0][lp - 1]) * .8 * j, RIG['boat'][1][lp]), ('kite', RIG['kite'][0][lp] + np.array([.12, .30, .04]) * j, frame(np.array([.4, 1., 0])))]
            add(name, c + (w - c) * sm(z) ** 1.15, np.exp(np.log(BIG) + (np.log(.1155) - np.log(BIG)) * z), act, splash=[*P0.tolist(), j / FPS])
json.dump(out, open(f'{BUILD}/{TRACK}_path.json', 'w')); print(len(out), 'frames on the diorama')
