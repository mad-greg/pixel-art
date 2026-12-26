"""People, 1.75 m tall, built part by part from smooth bodies: heads with faces and hair, hands with fingers and nails, clothes with collars, cuffs and soles.
x ahead, y left, z up, origin between the feet. Colours are given as they look (0..255); 'sk' marks bare skin, which the painter shades in its own tones."""
from geo_props import blob, chain
from common import *
import numba as nb

lin = lambda *c: (np.array(c, float) / 255) ** 2.2
TONES = [(240, 192, 158), (224, 170, 132), (190, 132, 96), (132, 88, 64)]; HAIRS = dict(brown=(84, 54, 38), dark=(42, 34, 36), blond=(224, 180, 100), red=(164, 78, 42), grey=(188, 190, 196), black=(28, 26, 34))
INK, WHITE = (34, 36, 50), (246, 248, 250)
class Fig(Mesh):
    """A mesh that knows which of its points are skin."""
    def add(s, v, f, uv=None, sk=0., **a): super().add(v, f, uv, sk=np.broadcast_to(np.asarray(sk, np.float32), (len(v),)).copy(), **a)
    def body(s, caps, h, k, col, sk=0., paint=None):
        v, f = blob(caps, h, k); c = np.tile(np.array(col, float), (len(v), 1)); c = paint(v, c) if paint else c; s.add(v, f, sk=sk, col=(np.clip(c, 0, 255) / 255) ** 2.2)
    def turned(s, o, M, p):
        """The mesh o set down here: axes M, origin p."""
        n = 0
        for v, f, c, k in zip(o.v, o.f, o.a['col'], o.a['sk']): s.add(v @ np.asarray(M).T + p, f - n, sk=k, col=c); n += len(v)
mix = lambda a, b, w: np.asarray(a, float) * (1 - w) + np.asarray(b, float) * w


def head(m, at, skin, hair, style='short', h=.006, look=0., smile=1., M=np.eye(3), brow=None, beard=False, glasses=None, bold=1.):
    """at: the point between the ears. The face looks along the first column of M. bold: how much larger than life eyes, brows and mouth are, for people seen from afar."""
    q = Fig(); T = lambda *p: np.array(p, float); H = HAIRS.get(hair, hair); blush = mix(skin, (232, 96, 84), .34)
    def face(v, c):
        for s in (1, -1): w = np.exp(-(((v - T(.085, .052 * s, -.034)) / [.05, .021, .016]) ** 2).sum(1)); c = c * (1 - .75 * w[:, None]) + blush * .75 * w[:, None]
        w = np.exp(-(((v - T(.072, 0, -.088)) / [.05, .030, .009]) ** 2).sum(1))[:, None]; return c * (1 - .16 * w)
    q.body([(T(-.022, 0, .030), T(.020, 0, .036), .094, .090), (T(.018, .018, -.022), T(.018, -.018, -.022), .074, .074), (T(.040, .010, -.066), T(.040, -.010, -.066), .046, .046), (T(.05, .040, -.03), T(.05, -.04, -.03), .040, .040)], h, .022, skin, 1., face)
    V = q.v[0]; V = V[V[:, 0] > 0]; on = lambda y, z, o=0.: T(V[np.argsort((V[:, 1] - y) ** 2 + (V[:, 2] - z) ** 2)[:3], 0].mean() + o, y, z)          # the face at this height, o in front of it
    q.body([(on(0, .006, -.004), on(0, -.018, .008), .0080, .0125), (on(.009, -.022, -.001), on(-.009, -.022, -.001), .0085, .0085)], h * .6, .006, mix(skin, (226, 120, 96), .20), 1.)
    for s in (1, -1):
        q.body([(T(-.004, .098 * s, -.012), T(-.012, .104 * s, .016), .013, .018)], h * .7, .004, mix(skin, (226, 110, 90), .14), 1.); y = (.0370 + .008 * (bold - 1)) * s; g = look * .005; b_ = bold
        q.body([(on(y, .005, -.0095), on(y, .021, -.0095 + .006 * (b_ - 1)), .0158 * b_, .0155 * b_)], h * .5, .002, WHITE); q.body([(on(y + g, .008, .0010), on(y + g, .017, .0010 + .010 * (b_ - 1)), .0096 * b_ ** 1.2, .0096 * b_ ** 1.2)], h * .4, .002, INK); q.body([(on(y + g + .0032, .0185, .0088), on(y + g + .0033, .0190, .0088 + .016 * (b_ - 1)), .0030 * b_, .0030 * b_)], h * .3, .001, WHITE)
        q.body(chain([on(y - .016 * s, .0475 + .014 * (b_ - 1), .001), on(y, .0525 + .014 * (b_ - 1), .001), on(y + .018 * s, .0445 + .014 * (b_ - 1), .0)], [.0036 * b_, .0044 * b_, .0030 * b_]), h * .45, .003, brow or mix(H, (40, 30, 30), .35))
        if glasses: a = np.linspace(0, 2 * np.pi, 19); add = lambda P, r: (lambda vf: q.add(vf[0], vf[1], col=np.tile(lin(*glasses), (len(vf[0]), 1))))(tube(np.array(P), r, 5)); add([on(y + .0235 * np.cos(u), .013 + .021 * np.sin(u), .010) for u in a], .0026); add([on(y + .0235 * s, .016, .010), [.0, .105 * s, .018]], .0024); s > 0 and add([on(.0135, .018, .011), on(-.0135, .018, .011)], .0024)
    e = np.linspace(-1, 1, 9); w = .026 + .008 * smile; L = np.array([on(w * u, -.052 + .012 * smile * u * u, .0008) for u in e]); q.body(chain(L, (.0034 + .0026 * (1 - e ** 2)) * bold), h * .4, .002, mix(skin, (176, 56, 56), .72)); smile > .6 and bold < 1.2 and q.body(chain(L[1:8] + [.0026, 0, .0022], [.0018, .0030, .0036, .0038, .0036, .0030, .0018]), h * .35, .001, WHITE)
    if beard: q.body([(on(.012 * u, -.034, .002), on(.012 * u + .024 * u, -.045, .001), .0085, .0045) for u in (1, -1)], h * .6, .006, H); q.body([(on(.012, -.082, -.004), on(-.012, -.082, -.004), .016, .016), (on(0, -.085, .0), T(.075, 0, -.120), .016, .010)], h * .8, .008, H)
    lock = lambda v, c: c * (1 + .09 * np.sign(np.sin(np.arctan2(v[:, 1], v[:, 2] + .06) * 26 + v[:, 0] * 14) - .35))[:, None]
    top = [(T(-.036, 0, .050), T(.012, 0, .066), .096, .088), (T(-.050, 0, .010), T(-.052, 0, .040), .078, .090)]; fringe = [(T(.066, .040, .083), T(.052, -.052, .088), .024, .028)]; side = [(T(-.018, .086 * s, .030), T(-.012, .088 * s, .000), .026, .016) for s in (1, -1)]
    st = dict(short=top + fringe + side, cap=[(T(-.050, 0, .005), T(-.052, 0, .030), .080, .092)] + side, bob=top + fringe + [(T(-.020, .086 * s, .03), T(-.005, .092 * s, -.075), .036, .030) for s in (1, -1)] + [(T(-.060, .05, -.06), T(-.060, -.05, -.06), .046, .046)], long=top + fringe + [(T(-.025, .084 * s, .03), T(-.03, .085 * s, -.16), .036, .030) for s in (1, -1)] + [(T(-.070, .03, 0), T(-.085, .03, -.20), .060, .034), (T(-.070, -.03, 0), T(-.085, -.03, -.20), .060, .034)],
              bun=top + fringe + side + [(T(-.120, 0, .100), T(-.125, 0, .110), .046, .046)], pony=top + fringe + side + [(T(-.130, 0, .070), T(-.165, 0, .0), .032, .036), (T(-.165, 0, .0), T(-.150, 0, -.11), .036, .014)], curly=top + [(T(*p), T(*p) + .004, r, r) for p, r in (((.055, .045, .092), .036), ((.06, -.03, .098), .036), ((.0, .075, .085), .040), ((.0, -.078, .085), .040), ((-.05, .08, .05), .040), ((-.05, -.08, .05), .040), ((-.09, .03, .10), .042), ((-.09, -.035, .09), .042), ((-.03, 0, .140), .042), ((.03, .01, .130), .040), ((-.1, 0, .02), .044))])
    if style in st: q.body(st[style], h, .012, H, 0., lock)
    m.turned(q, M, at)


def hand(m, w, D, N, side, curl=(20, 25, 15), thumb=((.6, .75, -.2), (.85, .45, -.25), (.95, .2, -.2)), spread=1., skin=TONES[0], s=1., h=.0024, nails=True, web=None):
    """w: the wrist, D: along the back of the hand, N: out of the back of the hand, side 1 = left hand. curl: bend of the three joints in degrees, one triple or one for each finger."""
    D, N = unit(np.asarray(D, float)), np.asarray(N, float); N = unit(N - D * (N @ D)); B = np.cross(D, N) * side; w = np.asarray(w, float); q = lambda a, b, c: w + s * (D * a + B * b + N * c); curl = [curl] * 4 if np.ndim(curl) == 1 else curl; dark = mix(skin, (150, 70, 56), .42); nail = mix(skin, (255, 226, 218), .75)
    K = [(.088, .030, .002), (.092, .0095, .004), (.088, -.0105, .003), (.079, -.0290, -.001)]; Ln = [(.042, .026, .021), (.046, .030, .022), (.043, .028, .021), (.033, .021, .019)]
    m.body([(q(0, .013, 0), q(.074, .024, .0), .0175 * s, .0150 * s), (q(0, 0, 0), q(.078, .004, .002), .0185 * s, .0150 * s), (q(0, -.012, 0), q(.070, -.018, .0), .0170 * s, .0140 * s), (q(.02, .022, -.008), q(.05, .030, -.008), .016 * s, .013 * s)] + ([(q(*a), q(*b), .0125 * s, .0095 * s) for a, b in web] if web else []), h, .008 * s, skin, 1.)
    def finger(P, r, Nn, root=0.):
        ax = unit(P[1] - P[0]); lat = np.cross(Nn, ax)
        def shade(v, c):
            t = np.clip(((v - P[0]) @ ax) / np.linalg.norm(P[1] - P[0]), 0, 1); o = np.abs((v - P[0] - ((v - P[0]) @ ax)[:, None] * ax) @ lat); k = (o > r[0] * .74) & (((v - P[0]) @ ax) > root) | (np.minimum(*[np.linalg.norm(v - p, axis=1) for p in P[1:3]]) < r[1] * 1.10) & (((v - P[1]) @ Nn) > r[1] * .5) & (np.minimum(*[np.abs((v - p) @ ax) for p in P[1:3]]) < .0016 * s); return np.where(k[:, None], dark, c)
        m.body(chain(P, r), h * .85, .003 * s, skin, 1., shade)
        if nails: d = unit(P[-1] - P[-2]); n = unit(Nn - d * (Nn @ d)); lt = np.cross(n, d); m.body([(P[-1] - d * .006 * s + n * r[-1] * .66 + lt * b, P[-1] + d * .004 * s + n * r[-1] * .58 + lt * b, .0040 * s, .0038 * s) for b in (-.0022 * s, .0022 * s)], h * .6, .002 * s, nail, 1.)
    for i in range(4):
        P = [q(K[i][0] - .012, K[i][1], K[i][2]), q(*K[i])]; a = 0.; sp = np.radians(5.5 * (1.4 - i) * spread)
        for l, c in zip(Ln[i], curl[i]): a += np.radians(c); d = (D * np.cos(sp) + B * np.sin(sp)) * np.cos(a) - N * np.sin(a); P.append(P[-1] + d * l * s)
        nn = N * np.cos(a) + D * np.sin(a); finger([P[1], *P[2:]], np.array([.0112, .0100, .0092, .0080]) * s * (.90 if i == 3 else 1), nn)
    P = [q(.020, .022, -.004)]
    for d, l in zip(thumb, (.044, .034, .028)): P.append(P[-1] + (D * d[0] + B * d[1] + N * d[2]) / np.linalg.norm(d) * l * s)
    d = unit(P[-1] - P[-2]); finger(P, np.array([.0165, .0135, .0118, .0092]) * s, unit(N - d * (N @ d) + B * .3), .09 if web else 0.); return m
def forearm(m, w, e, skin, s=1., h=.005):
    """Bare arm from the wrist to the elbow, thickest a third of the way down."""
    w, e = np.asarray(w, float), np.asarray(e, float); m.body(chain([w, w + (e - w) * .25, w + (e - w) * .68, e], np.array([.0265, .0300, .0430, .0400]) * s), h, .01, skin, 1.)
def cuff(m, p, q, r, col, h=.004): m.body([(np.asarray(p, float), np.asarray(q, float), r, r)], h, .002, col)


ARMS = dict(stand=([.01, .235, 1.13], [.09, .235, .90]), hips=([-.07, .33, 1.16], [.05, .17, 1.02]), wave=([.03, .33, 1.52], [.06, .27, 1.75]), cheer=([.02, .34, 1.58], [.05, .36, 1.83]), phone=([.05, .235, 1.13], [.25, .10, 1.24]), leap=([.05, .43, 1.48], [.10, .66, 1.62]), run=([-.17, .24, 1.17], [.06, .20, 1.06]), run2=([.13, .25, 1.18], [.32, .16, 1.33]), strap=([.04, .26, 1.16], [.13, .13, 1.30]))
def person(m, skin=0, hair='brown', style='short', top=(60, 120, 200), top2=None, legs=(60, 72, 96), shoes=(240, 242, 246), arms=('stand', 'stand'), kind='trousers', sleeve='short', stride=0., build=1., pack=None, bare=False, h=.012, turn=0., skip=(), tie=None, coat=None, glasses=None, beard=False, hat=None, apron=None, gait=None, faceless=False, bold=1.):
    """Adds one person. skip: forearms left out because they move by themselves; returns the elbow, the wrist and the way of the hand of both arms."""
    sk = TONES[skin]; Q = lambda *p: np.array(p, float); f = lambda p, s: np.array(p, float) * [1, s, 1]; J = {}
    stripe = (lambda v, c: np.where(((v[:, 2] * 16.) % 1. < .42)[:, None], np.array(top2, float), c)) if top2 else None; chest = [(Q(0, .100 * build, 1.335), Q(0, -.100 * build, 1.335), .092, .092), (Q(-.005, .055, 1.20), Q(-.005, -.055, 1.20), .100, .100), (Q(0, .045 * build, 1.03), Q(0, -.045 * build, 1.03), .100, .100)]
    def skinny(v, c): w = np.exp(-(((v - [.09, 0, 1.30]) / [.03, .008, .07]) ** 2).sum(1))[:, None]; return c * (1 - .18 * w)
    m.body(chest, h, .05, sk if bare else top, float(bare), skinny if bare else stripe); m.body([(Q(-.010, 0, 1.40), Q(-.002, 0, 1.53), .050, .044)], h * .8, .01, sk, 1.)
    if not bare: m.body([(Q(.0, .036, 1.432), Q(.0, -.036, 1.432), .046, .046)], h * .7, .01, mix(top, WHITE, .35) if coat is None else WHITE)
    if coat: m.body([(a + [-.004, 0, 0], b + [-.004, 0, 0], r + .008, q + .008) for a, b, r, q in chest] + [(Q(0, .05, .98), Q(0, -.05, .98), .118, .122)], h, .05, coat, 0., lambda v, c: np.where(((v[:, 0] > .05) & (np.abs(v[:, 1]) < .016 + .085 * np.clip((v[:, 2] - 1.12) / .26, 0, 1)))[:, None], np.array(WHITE, float), c)); [m.body([(Q(.112, .030, z), Q(.114, .030, z + .001), .009, .009)], .004, .001, (240, 200, 90)) for z in (1.02, 1.09)]
    if tie: m.body(chain([[.088, 0, 1.415], [.100, 0, 1.39], [.112, 0, 1.24], [.112, 0, 1.12]], [.015, .013, .020, .010]), h * .5, .004, tie)
    if kind == 'dress': m.body([(Q(0, .05, 1.02), Q(0, -.05, 1.02), .105, .105)] + [(Q(0, .06 * s, 1.0), Q(.01, .10 * s, .56), .105, .150) for s in (1, -1)], h, .06, top, 0., stripe)
    elif kind == 'skirt': m.body([(Q(0, .06, 1.0), Q(0, -.06, 1.0), .104, .104)] + [(Q(0, .06 * s, .98), Q(.01, .09 * s, .62), .108, .140) for s in (1, -1)], h, .06, legs)
    else: m.body([(Q(-.005, .060, .955), Q(-.005, -.060, .955), .104, .104)], h, .04, legs); m.body([(Q(0, .058, 1.012), Q(0, -.058, 1.012), .104, .104)], h, .01, mix(legs, (30, 26, 30), .6)) if not bare else None
    G = gait or [([.035 + stride * .5, .098, .52], [.0 + stride, .105, .075]), ([.035 - stride * .4, -.098, .52], [-.03 - stride, -.105, .075 + abs(stride) * .2])]
    for (kn, an), s in zip(G, (1, -1)):
        hp, kn, an = Q(0, .085 * s, .93), Q(*kn), Q(*an); short = kind in ('shorts', 'dress', 'skirt', 'trunks'); cut = {'shorts': .82, 'trunks': .62}.get(kind, .2)
        if short: m.body(chain([hp + (kn - hp) * .3, kn, kn + (an - kn) * .30, an], [.080, .052, .057, .036]), h * .9, .012, sk, 1., lambda v, c: np.where((np.linalg.norm(v - kn - [.045, 0, 0], axis=1) < .028)[:, None], mix(sk, (214, 110, 90), .22), c))
        if kind in ('shorts', 'trunks'): m.body(chain([hp, hp + (kn - hp) * cut], [.100, .092]), h, .02, legs)
        if kind == 'trousers': m.body(chain([hp, kn, kn + (an - kn) * .5, an + [0, 0, .015]], [.098, .068, .064, .055]), h, .015, legs)
        if shoes: m.body([(an + [-.045, 0, -.030], an + [.12, .008 * s, -.040], .040, .034), (an + [-.01, 0, .02], an + [.0, 0, -.02], .042, .044)], h * .7, .012, shoes); m.body([(an + [-.05, 0, -.064], an + [.128, .008 * s, -.064], .036, .034)], h * .7, .004, mix(shoes, (60, 60, 70), .75), 0.)
        else: m.body([(an + [-.02, 0, -.035], an + [.10, .006 * s, -.050], .036, .028), (an, an + [0, 0, -.04], .036, .036)], h * .7, .012, sk, 1.)
    for s, a, k in ((1, arms[0], 'l'), (-1, arms[1], 'r')):
        S_, (E, W) = Q(0, .182 * s * build, 1.375), (f(p, s) for p in (ARMS[a] if isinstance(a, str) else a)); U = S_ + (E - S_) * .55; J[k] = (E, W); full = sleeve == 'long' or coat; cl = coat or top
        if bare or not full: m.body(chain([S_ if bare else U - (E - S_) * .1, E], [.054 if bare else .046, .041]), h * .8, .01, sk, 1.)
        if not bare: m.body(chain([S_, E if full else U], [.064, .055 if full else .062]), h, .012, cl, 0., stripe if not coat else None)
        if k in skip: continue
        lower(m, E, W, s, sk, cl if full else None, h, a)
    if pack: m.body([(Q(-.165, .07, 1.33), Q(-.165, -.07, 1.33), .075, .075), (Q(-.175, .075, 1.10), Q(-.175, -.075, 1.10), .085, .085)], h, .03, pack); [m.body(chain([[-.10, .10 * s, 1.40], [.0, .115 * s, 1.445], [.088, .105 * s, 1.36], [.095, .115 * s, 1.20]], [.018] * 4), h * .7, .006, mix(pack, (20, 20, 30), .4)) for s in (1, -1)]
    if faceless: return J
    c, d = np.cos(turn), np.sin(turn); M = np.array([[c, -d, 0], [d, c, 0], [0, 0, 1.]]); at = Q(.018, 0, 1.628); head(m, at, sk, hair, 'cap' if hat else style, h * .6, M=M * (1 + .30 * (bold - 1)), glasses=glasses, beard=beard, bold=bold); q = Fig(); M = M * (1 + .30 * (bold - 1))
    if hat == 'driver': q.body([(Q(-.014, .012, .086), Q(-.014, -.012, .086), .098, .098)], .006, .01, (30, 46, 98)); q.body([(Q(-.012, .0, .108), Q(.012, 0, .118), .112, .104)], .006, .02, (34, 52, 108)); a = np.linspace(0, 2 * np.pi, 33); v, t = tube(np.stack([-.012 + .107 * np.cos(a), .113 * np.sin(a), .080 + .010 * np.cos(a)], 1), .014, 7)[:2]; q.add(v, t, col=np.tile(lin(208, 42, 44), (len(v), 1))); q.body([(Q(.090, .044, .078), Q(.090, -.044, .078), .012, .012), (Q(.120, .024, .070), Q(.120, -.024, .070), .009, .009)], .005, .012, (24, 28, 40)); q.body([(Q(.094, 0, .116), Q(.095, 0, .122), .013, .013)], .003, .002, (250, 210, 90))
    if hat == 'toque':
        a = np.linspace(0, 2 * np.pi, 15)[:-1]; q.body([(Q(-.014, .010, .092), Q(-.014, -.010, .135), .096, .099)], .006, .01, WHITE); q.body([(Q(-.016 + .070 * np.cos(u), .072 * np.sin(u), .190), Q(-.018 + .072 * np.cos(u), .076 * np.sin(u), .232), .040, .050) for u in a] + [(Q(-.016, 0, .15), Q(-.016, 0, .25), .080, .085)], .006, .006, WHITE, 0., lambda v, c: c * (1 - .10 * (np.cos(np.arctan2(v[:, 1], v[:, 0] + .016) * 14) < -.55))[:, None])
    if hat == 'sun': a = np.linspace(0, 2 * np.pi, 33); q.body([(Q(-.012, 0, .075), Q(-.012, 0, .105), .102, .085)], .007, .01, (244, 220, 160)); [(lambda vf: q.add(vf[0], vf[1], col=np.tile(lin(*((214, 60, 52) if r < .11 else (244, 220, 160))), (len(vf[0]), 1))))(tube(np.stack([-.012 + r * np.cos(a), r * np.sin(a), z + 0 * a], 1), .013, 5)) for r, z in ((.104, .088), (.115, .070), (.135, .066), (.155, .062), (.172, .058))]
    if hat == 'cap': q.body([(Q(-.014, 0, .066), Q(.0, 0, .078), .100, .096)], .006, .01, top2 or (214, 60, 52)); q.body([(Q(.085, .035, .070), Q(.085, -.035, .070), .016, .016), (Q(.145, .018, .060), Q(.145, -.018, .060), .011, .011)], .005, .012, top2 or (214, 60, 52))
    q.v and m.turned(q, M, at); return J


def lower(m, E, W, s, sk, cloth, h, pose='stand'):
    """Forearm, cuff and hand from the elbow E to the wrist W."""
    d = unit(W - E); up = pose in ('wave', 'cheer', 'leap'); N = np.array([-1., 0, .1]) if up else np.array([.15, s, .25]) if pose != 'phone' else np.array([.2, s * .7, -.6])
    if cloth is not None: m.body(chain([E, W - d * .02], [.052, .040]), h, .01, cloth); cuff(m, W - d * .028, W - d * .012, .040, mix(cloth, WHITE, .5) if cloth != WHITE else (214, 220, 230), h * .6)
    else: forearm(m, W, E, sk, 1., h * .8)
    fine = h < .010; hand(m, W, d, N, s, (6, 8, 6) if up else (28, 34, 20), spread=2.2 if up else .5, skin=sk, s=1.06, h=.0032 if fine else .006, nails=fine)


# ---------------------------------------------------------------- a picture of somebody, for where the film shows one behind glass
@nb.njit(cache=True)
def raster(P, F, C, img, zb):
    """Triangles with one colour each into img (h, w, 4) with depth."""
    h, w = zb.shape
    for k in range(len(F)):
        a, b, c = P[F[k, 0]], P[F[k, 1]], P[F[k, 2]]; A = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(A) < 1e-9: continue
        for y in range(max(int(min(a[1], b[1], c[1])), 0), min(int(max(a[1], b[1], c[1])) + 2, h)):
            for x in range(max(int(min(a[0], b[0], c[0])), 0), min(int(max(a[0], b[0], c[0])) + 2, w)):
                p, q = x + .5, y + .5; u = ((p - a[0]) * (c[1] - a[1]) - (q - a[1]) * (c[0] - a[0])) / A; v = ((b[0] - a[0]) * (q - a[1]) - (b[1] - a[1]) * (p - a[0])) / A
                if u < -1e-6 or v < -1e-6 or u + v > 1 + 1e-6: continue
                z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2])
                if z < zb[y, x]: zb[y, x] = z; img[y, x, 0] = C[k, 0]; img[y, x, 1] = C[k, 1]; img[y, x, 2] = C[k, 2]; img[y, x, 3] = 1.
def portrait(m, yaw, c, w, W, H, el=0., L=(.6, .45, .7)):
    """Fig m seen from azimuth yaw without perspective, in three tones: H x W x 4, 0..255, the last channel 1 where somebody is. w: metres across, c: the middle."""
    d = m.out('q'); v, f = d['q_v'].astype(float) - c, d['q_f']; t = np.concatenate([f[:, [0, 1, 2]], f[f[:, 3] != f[:, 2]][:, [0, 2, 3]], f[f[:, 3] != f[:, 0]][:0, :3]]); col, sk = d['q_a_col'][t].mean(1) ** (1 / 2.2) * 255, d['q_a_sk'][t].mean(1); b = np.array([np.cos(yaw) * np.cos(el), np.sin(yaw) * np.cos(el), np.sin(el)]); r = unit(np.cross([0, 0, 1.], b)); u = np.cross(b, r); s = W / w; q = np.stack([v @ r * s + W / 2, H / 2 - v @ u * s, -(v @ b)], 1)
    n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); vn = np.zeros_like(v); [np.add.at(vn, t[:, j], n) for j in range(3)]; vn /= np.linalg.norm(vn, axis=1, keepdims=True) + 1e-12; k = vn[t].mean(1); k = k * np.where(k @ b < 0, -1, 1)[:, None]; l = k @ unit(L[0] * b + L[1] * r + L[2] * u); three = lambda lim, A: np.where((l > lim[0])[:, None], A[0], np.where((l > lim[1])[:, None], A[1], A[2])); tn = np.where(sk[:, None] > .5, three((.66, .22), ([1.05, 1.05, 1.04], [1., 1, 1], [.86, .76, .72])), three((.72, .25), ([1.08] * 3, [1.] * 3, [.80, .80, .86])))
    img, zb = np.zeros((H, W, 4)), np.full((H, W), 1e9); raster(q, t.astype(np.int64), np.clip(col * tn, 0, 255), img, zb); return img
