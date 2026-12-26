"""python px_shade.py GBUFDIR OUTDIR [first last step] [processes]
Paints the ride in the manner of the Kilchberg diorama: 640 x 360 pixels, its 256-colour day palette, 4 x 4 Bayer dither, dark selective outlines and flat
tones with one hard sun. All texture sits on a grid of world cells, so it stays on the road and the walls when the camera moves. The finished pixels are
enlarged three times, and only then smeared along their true path through the open shutter: crisp ahead, streaming at the edges."""
import json, os, sys
import cv2, numba as nb, numpy as np
from common import *

SW, SH, W, H, OW, OH = 1280, 720, 640, 360, 1920, 1080; K = 1980.; TRACK = os.environ.get('TRACK', 'track'); TR = dict(np.load(f'{BUILD}/{TRACK}.npz')); EYE, ROT, BP, RB, LID, SHOT = (TR[k] for k in ('eye', 'R', 'bike', 'Rb', 'lid', 'shot')); NF = len(LID); SUN = np.array(PX_SUN); SUNS = TR.get('sun', np.tile(SUN, (NF, 1))); START = TR['start']; TOWN = np.load(f'{GEO}/town.npz'); ZEB = TOWN['zebra'].astype(np.float64); RS = np.load(f'{GEO}/rasters.npz')
PAL = np.array(json.load(open(f'{HERE}/px_palette.json')), np.float32); SHUTTER = float(os.environ.get('SHUTTER', 1.05))          # in frames
_g = np.linspace(0, 255, 64, dtype=np.float32); _p = np.stack(np.meshgrid(_g, _g, _g, indexing='ij'), -1).reshape(-1, 3); table = lambda pal: np.concatenate([np.argmin(((q[:, None] - pal[None]) ** 2 * [2.2, 3.8, 2.5]).sum(-1), 1) for q in np.array_split(_p, 64)]).astype(np.uint16).reshape(64, 64, 64); LUT = table(PAL)
# faces and chocolate get tones of their own beside those of the diorama
WARM = np.array([np.array(c) * k for c, K_ in (((255, 208, 172), (1., .95, .87, .78, .68, .58)), ((226, 168, 126), (1., .93, .84, .74, .64, .54)), ((170, 112, 78), (1.06, 1., .90, .78, .66, .54)), ((112, 72, 52), (1.12, 1., .88, .75, .62)), ((206, 140, 118), (1., .86)), ((74, 40, 28), (1.5, 1.2, 1., .8, .62)), ((140, 84, 50), (1.55, 1.3, 1.12, 1., .84, .70)), ((244, 226, 190), (1.03, .93, .82, .70)), ((222, 128, 78), (1.12, 1., .84, .68, .54)), ((252, 240, 214), (1., .92, .80, .68, .58)), ((240, 196, 92), (1.04, .86, .70)), ((222, 242, 66), (1.05, .90, .74, .56))) for k in K_], np.float32); PAL2 = np.r_[PAL, np.minimum(WARM, 255)]; LUT2 = table(PAL2)
BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], np.float32) / 16 - .46875
# what each material is painted as
KIND = {k: i + 1 for i, k in enumerate('asphalt stone ground wall roof trim shut glass broad needle hedge bark water basin alps glove sleeve screen train toon feather plank sea foam sail cloth inside choco'.split())}; PLAIN, CAR = 30, 31; KIND.update(clay=32, string=33, felt=34)
def srgb(c): c = np.clip(np.asarray(c, float), 0, 1); return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055) * 255
FIX = dict(carglass=(44, 68, 112), trainglass=(30, 44, 70), shipglass=(44, 86, 126), cardark=(40, 46, 56), carchrome=(204, 210, 218), soulred=(208, 40, 38), ballast=(122, 112, 100), railsteel=(150, 156, 166), sleeper=(96, 84, 72), steel=(128, 138, 150), lamp=(92, 102, 114), shipwhite=(246, 248, 250), bike_blk=(34, 40, 50), bike_tape=(30, 36, 46), bike_rub=(26, 30, 38), bike_steel=(186, 194, 204), bike_red=(208, 40, 38), hull=(246, 248, 250), sg_blue=(28, 78, 168), sg_yel=(250, 200, 60), c_blue=(37, 99, 215), c_white=(246, 248, 250), c_grey=(108, 118, 130), c_silver=(190, 198, 210))
_m = json.load(open(f'{BUILD}/{"px" if TRACK == "track" else TRACK}_mats.json')); CAT = np.zeros(256, np.int64); COL = np.zeros((256, 3)); BIKE = np.zeros(256, bool); FINE = np.zeros(256, bool)          # FINE: gets thin inner outlines as well
RIGS = [str(q) for q in TR.get('rig', [])]; RIGOF = np.zeros(256, int)           # rigs: things with a motion of their own, named after the ~ of a material
for q, (i, c, tint) in _m.items(): k, _, o = q.partition('~'); RIGOF[i] = RIGS.index(o) + 1 if o in RIGS else 0; CAT[i] = KIND.get(k, CAR if tint or k in ('hull', 'cardark', 'carchrome') else PLAIN); COL[i] = FIX.get(k, srgb(c)); BIKE[i] = k.startswith('bike') or k in ('glove', 'sleeve', 'screen')
FINE |= BIKE; CALM = np.zeros(256, bool)                      # people we pass keep their faces: they smear much less than they would
for q, (i, _, _) in _m.items(): CALM[i] = q.partition('~')[2] in ('folk', 'tball') or q.partition('~')[2][:2] == 'wv'
CARM = np.array([i for k, (i, c, t) in _m.items() if t or k in ('cardark', 'carglass', 'carchrome')])


def rays(w, h): k = 1920 / w; y, x = np.mgrid[0:h, 0:w].astype(np.float64); X, Y = (x + .5) * k - 960, 540 - (y + .5) * k; r = np.hypot(X, Y) + 1e-6; s = r / K; c = np.sqrt(1 - s * s); return np.stack([2 * s * c * X / r, 2 * s * c * Y / r, 2 * s * s - 1], -1)
CAM = rays(SW, SH); FOC = TR.get('foc', np.ones(NF))          # how many times longer than usual the lens is
def lens_rays(f):
    global K
    if f == 1: return CAM
    k0 = K; K = k0 * f; c = rays(SW, SH); K = k0; return c

J = nb.njit(fastmath=True, cache=True)
@J
def h3(a, b, c, s):
    n = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791) ^ (s * 2654435761); n = (n ^ (n >> 13)) * 1274126177; n = n & 0xffffffff; return ((n ^ (n >> 16)) & 0xffff) / 65535.
@J
def vn(x, y, z, s):
    a, b, c = np.floor(x), np.floor(y), np.floor(z); u, v, w = x - a, y - b, z - c; u, v, w = u * u * (3 - 2 * u), v * v * (3 - 2 * v), w * w * (3 - 2 * w); a, b, c = int(a), int(b), int(c); r = 0.
    for i in range(2):
        for j in range(2):
            for k in range(2): r += h3(a + i, b + j, c + k, s) * (u if i else 1 - u) * (v if j else 1 - v) * (w if k else 1 - w)
    return r
@J
def sst(a, b, x): t = min(max((x - a) / (b - a), 0.), 1.); return t * t * (3 - 2 * t)
@J
def pick(R, v): n = len(R); return R[min(max(int(v * n), 0), n - 1)]


R_LEAF = np.array([[20, 50, 26], [36, 84, 34], [56, 114, 42], [84, 142, 50], [122, 174, 66]], float); R_BIRCH = np.array([[26, 58, 30], [62, 110, 44], [96, 146, 56], [130, 176, 70], [160, 196, 88]], float); R_RED = np.array([[48, 20, 28], [84, 34, 40], [120, 48, 48], [152, 66, 58], [176, 92, 72]], float); R_FIR = np.array([[14, 38, 32], [22, 58, 44], [34, 80, 56], [54, 104, 68], [84, 134, 78]], float); R_HEDGE = np.array([[22, 52, 26], [40, 88, 36], [62, 119, 44], [86, 143, 54], [116, 168, 64]], float)
R_GRASS = np.array([[53, 108, 40], [62, 119, 44], [74, 131, 49], [86, 143, 54], [104, 158, 60]], float); R_FOREST = np.array([[34, 74, 44], [46, 92, 50], [64, 112, 56], [92, 140, 66], [124, 166, 82]], float); R_STONE = np.array([[116, 116, 121], [136, 134, 130], [154, 146, 132], [131, 123, 110], [168, 160, 146]], float); R_ZIG = np.array([[172, 52, 40], [232, 176, 62], [50, 44, 44], [232, 176, 62], [172, 52, 40]], float); R_KITE = np.array([[112, 58, 38], [142, 76, 46], [168, 92, 54], [190, 112, 66]], float); FLOWER = np.array([[252, 249, 240], [250, 220, 100], [232, 160, 180], [120, 160, 230]], float)
@J
def paint(z, n, sun, uv, a, m, r, b, c, cam, R, e, su, CAT, COL, zeb, s0, tm, t_, out, cat, foot0, air=0.):
    """Colour every sample. out: display values 0..255."""
    zoom = max(1., 1 / (660. * foot0)); zq = 2. ** np.round(np.log2(zoom)); far_ = max(air, sst(1., 2.2, zoom))
    for y in range(z.shape[0]):
        for x in range(z.shape[1]):
            d = z[y, x]; X = cam[y, x]; dx = R[0, 0] * X[0] + R[0, 1] * X[1] + R[0, 2] * X[2]; dy = R[1, 0] * X[0] + R[1, 1] * X[1] + R[1, 2] * X[2]; dz = R[2, 0] * X[0] + R[2, 1] * X[1] + R[2, 2] * X[2]
            if d > 5e5:                                    # sky: stepped blue, square-edged cumulus drifting along, one low bank over the hills
                el = np.arcsin(dz); q = sst(-.02, .62, el); C0, C1, C2 = 214 - 116 * q ** .62, 234 - 74 * q ** .75, 246 - 26 * q ** 1.2
                if far_ > 0: q = far_ * sst(-.01, .10, el); C0 += (104 - C0) * q; C1 += (172 - C1) * q; C2 += (232 - C2) * q          # the long lens looks at clear air over the peaks
                k = 1 / (max(dz, 0.) + .16); px, py = dx * k + tm * .0035, dy * k + tm * .002; gx, gy = np.floor(px * 34 * zq) / (34 * zq), np.floor(py * 34 * zq) / (34 * zq); f = .55 * vn(gx * .9, gy * .9, 0., 3) + .28 * vn(gx * 2.3, gy * 2.3, 0., 4) + .17 * vn(gx * 5.5, gy * 5.5, 0., 5); th = .56
                if f > th and el > .015:
                    f2 = .55 * vn((gx + su[0] * .10) * .9, (gy + su[1] * .10) * .9, 0., 3) + .28 * vn((gx + su[0] * .10) * 2.3, (gy + su[1] * .10) * 2.3, 0., 4) + .17 * vn((gx + su[0] * .1) * 5.5, (gy + su[1] * .1) * 5.5, 0., 5); l = (f - f2) * 5 + .55; w = min(1., (f - th) * 22) * sst(.015, .07, el) * (1 - far_ * (1 - sst(.085, .15, el)))
                    if l > .62: q0, q1, q2 = 252., 252., 250.
                    elif l > .40: q0, q1, q2 = 230., 238., 246.
                    else: q0, q1, q2 = 196., 212., 232.
                    C0 += (q0 - C0) * w; C1 += (q1 - C1) * w; C2 += (q2 - C2) * w
                cs = dx * su[0] + dy * su[1] + dz * su[2]; 
                if cs > .9: w = max(0., (cs - .9) / .1); w = np.floor(w ** 3 * 9) / 9 * .8; C0 += (255 - C0) * w; C1 += (246 - C1) * w; C2 += (214 - C2) * w
                if cs > .9990: C0, C1, C2 = 255., 252., 226.
                out[y, x, 0] = C0; out[y, x, 1] = C1; out[y, x, 2] = C2; cat[y, x] = 0; continue
            k = CAT[m[y, x]]; cat[y, x] = k; X0, X1, X2 = e[0] + dx * d, e[1] + dy * d, e[2] + dz * d; n0, n1, n2 = n[y, x, 0] / 127., n[y, x, 1] / 127., n[y, x, 2] / 127.; nl = sun[y, x] / 255.; lit = nl > .03; foot = max(d * foot0, .012); lod = .0275 * 2. ** np.ceil(np.log2(max(foot * 1.4, .0275) / .0275)); u = np.int16(uv[y, x, 0]) * .01; v = np.int16(uv[y, x, 1]) * .01
            g0, g1, g2 = (np.floor(X0 / lod + .5) * lod, np.floor(X1 / lod + .5) * lod, np.floor(X2 / lod + .5) * lod); i0, i1, i2 = int(np.floor(X0 / lod + .5)), int(np.floor(X1 / lod + .5)), int(np.floor(X2 / lod + .5)); gr = h3(i0, i1, i2, 9); s_r, s_g, s_b = .50, .56, .70; tone = 1.
            if k == 1:                                     # asphalt
                s = uv[y, x, 1] * .01; s += 655.36 * np.round((s0 - s) / 655.36); gu, gs = np.floor(u / lod + .5) * lod, np.floor(s / lod + .5) * lod; q = vn(gu * .45, gs * .16, 0., 11); C0, C1, C2 = (91., 100., 111.) if q > .46 else (86., 96., 108.)
                if gr > .93 and foot < .05: C0, C1, C2 = 101., 110., 122.
                if gr < .05 and foot < .05: C0, C1, C2 = 76., 86., 98.
                if h3(int(np.floor(u / 1.6)), int(np.floor(s / 9.)), 0, 12) > .88: C0 *= .90; C1 *= .90; C2 *= .91
                w = abs(vn(gu * 1.3, gs * .8, 0., 13) - .5)
                if w < .008 and vn(gu * .3, gs * .12, 0., 14) > .64 and foot < .05: C0, C1, C2 = 70., 78., 90.
                if 380 < s < 1384 and abs(gu) < max(.08, foot * .6) and (gs % 6.) < 3.: C0, C1, C2 = 218., 222., 226.
                for j in range(len(zeb)):
                    if abs(gs - zeb[j]) < 2. and ((gu + .25) % 1.) < .5: C0, C1, C2 = (240., 184., 64.) if gr > .12 else (206., 154., 58.)
            elif k == 2:                                   # kerb, pavement, gravel, concrete, rubble
                p = a[y, x]; s = np.floor(uv[y, x, 1] * .01 / lod + .5) * lod
                if p < 1.5: C0, C1, C2 = 204., 210., 218.; q = 1. if (s % 1.) < max(.03, lod * .9) and foot < .06 else 0.; C0 -= 60 * q; C1 -= 58 * q; C2 -= 54 * q
                elif p < 2.5:
                    C0, C1, C2 = (170., 177., 186.) if gr > .06 else (152., 160., 170.); q = np.floor(u / lod + .5) * lod
                    if foot < .05 and ((s % 1.) < lod * .9 or (q % .6) < lod * .9): C0, C1, C2 = 146., 154., 165.
                elif p < 3.5: C0, C1, C2 = (192., 176., 152.) if gr > .3 else (168., 152., 128.)
                elif p < 4.5:
                    q = vn(g0 * .8, g1 * .8, g2 * .25, 21); C0, C1, C2 = (170., 177., 186.) if q > .42 else (158., 166., 176.)
                    if gr > .96: C0 -= 16; C1 -= 16; C2 -= 14
                else:
                    row = np.floor(X2 / .34); sh = h3(int(row), 5, 0, 22); al = uv[y, x, 1] * .01 + sh * .9 + .10 * (vn(row, uv[y, x, 1] * .021, 0., 23)); wd = .62; bl = np.floor(al / wd); fx, fz = al - bl * wd, X2 - row * .34; q = h3(int(bl), int(row), 1, 24); C = pick(R_STONE, q); C0, C1, C2 = C[0], C[1], C[2]; e_ = max(.028, foot * .75)
                    if foot < .20 and (fx < e_ or fz < e_): C0 *= .50; C1 *= .50; C2 *= .54
                    elif foot < .10 and (fz > .34 - e_ or fx < 2 * e_): C0 = min(255, C0 * 1.16); C1 = min(255, C1 * 1.16); C2 = min(255, C2 * 1.14)
                    if gr > .95: C0 *= .88; C1 *= .90; C2 *= .86
            elif k == 3:                                   # meadow, garden, retaining bank
                if n2 < .74:
                    row = np.floor(X2 / .4); al = X0 * n1 - X1 * n0 + h3(int(row), 1, 0, 25); C = pick(R_STONE, h3(int(np.floor(al / .7)), int(row), 2, 26)); C0, C1, C2 = C[0], C[1], C[2]
                    if foot < .15 and ((al % .7) < .05 or (X2 % .4) < .05): C0 *= .55; C1 *= .55; C2 *= .58
                elif a[y, x] + (gr - .5) * .25 > .5:
                    q = .62 * vn(g0 * .11, g1 * .11, 0., 27) + .38 * vn(g0 * .5, g1 * .5, 0., 28); q = q * 1.5 - .25 + (gr - .5) * .10; C = pick(R_GRASS, q); C0, C1, C2 = C[0], C[1], C[2]; s_r, s_g, s_b = .47, .54, .86
                    if foot < .09 and gr > .90: C0 *= .80; C1 *= .84; C2 *= .82
                    elif foot < .09 and gr < .045: C0 = min(255, C0 * 1.25); C1 *= 1.13; C2 *= 1.15
                    if foot < .10:
                        ci, cj = int(np.floor(X0 / .22)), int(np.floor(X1 / .22)); q = h3(ci, cj, 0, 29)
                        if q > .985 and vn(X0 * .22, X1 * .22, 0., 30) > .56 and abs(X0 / .22 - ci - .5) < .3 and abs(X1 / .22 - cj - .5) < .3: C = FLOWER[int(h3(ci, cj, 1, 31) * 3.99)]; C0, C1, C2 = C[0], C[1], C[2]
                else:
                    C0, C1, C2 = 166., 170., 176.
                    if foot < .10 and ((g0 % .8) < lod or (g1 % .8) < lod): C0, C1, C2 = 142., 148., 157.
            elif k == 4:                                   # plaster walls
                C0, C1, C2 = c[y, x, 0] * 1., c[y, x, 1] * 1., c[y, x, 2] * 1.; vv = np.floor(v / lod + .5) * lod; uu = np.floor(u / lod + .5) * lod; fl = vv % 2.75
                if vv < .55: C0, C1, C2 = C0 * .45 + 62, C1 * .45 + 64, C2 * .45 + 70
                elif fl < max(.06, lod * .9) and foot < .25: C0 *= .84; C1 *= .83; C2 *= .82
                elif gr > .965 and foot < .06: C0 *= .94; C1 *= .93; C2 *= .92
                if b[y, x] > .5 and v > .5:
                    pu = 2.4 + a[y, x] * 1.2; fu, fv = abs((u / pu) % 1. - .5) * pu, abs(((v - .3) / 2.75) % 1. - .5) * 2.75
                    if fu < .52 and fv < .70:
                        if fu > .40 or fv > .58 or (fu < .05 and foot < .3): C0, C1, C2 = 246., 248., 250.
                        else: C0, C1, C2 = 44., 68., 112.
                if lit: tone = 1.05 if nl > .62 else 1. if nl > .30 else .90
                s_r, s_g, s_b = .58, .60, .72
            elif k == 5:                                   # roofs
                C0, C1, C2 = c[y, x, 0] * 1., c[y, x, 1] * 1., c[y, x, 2] * 1.; kd = a[y, x]
                if kd < .5:
                    st = .34 if foot < .13 else .68 if foot < .26 else 1.36; rw = np.floor(v / st); fr = v - rw * st; ci = np.floor(u / .30 + .5 * (int(rw) & 1)); q = h3(int(ci), int(rw), 0, 41)
                    if b[y, x] > .5: zz = ((rw * .16) + abs(((ci * .0833) % 1.) - .5) * 2) % 1.; C = pick(R_ZIG, zz); C0, C1, C2 = C[0], C[1], C[2]
                    if foot < .16: w = .88 if q < .16 else 1.10 if q > .84 else 1.; C0 = min(255, C0 * w); C1 *= w; C2 *= w
                    if foot < .55 and fr > st - max(.075, foot * .8): C0 *= .68; C1 *= .62; C2 *= .66
                    elif foot < .13 and fr < .07: C0 = min(255, C0 * 1.10); C1 = min(255, C1 * 1.14); C2 = min(255, C2 * 1.14)
                    if lit: tone = 1.08 if nl > .75 else 1. if nl > .4 else .88
                elif kd < 1.5: w = .96 if vn(g0 * .5, g1 * .5, 0., 42) > .5 else 1.; C0 = (C0 * .5 + 62) * w; C1 = (C1 * .5 + 66) * w; C2 = (C2 * .5 + 74) * w
                else: C0, C1, C2 = C0 * .30 + 58, C1 * .30 + 42, C2 * .30 + 34
            elif k == 6 or k == 7:                         # window frames, sills, shutters: their linear colours, clearer
                C0, C1, C2 = 255 * (c[y, x, 0] / 255.) ** .4545, 255 * (c[y, x, 1] / 255.) ** .4545, 255 * (c[y, x, 2] / 255.) ** .4545; l = (C0 + 2 * C1 + C2) / 4; C0, C1, C2 = l + (C0 - l) * 1.35, l + (C1 - l) * 1.35, l + (C2 - l) * 1.35
                if k == 7 and foot < .07 and (v % .12) < .045: C0 *= .72; C1 *= .72; C2 *= .74
            elif k == 8:                                   # window glass
                q = (u + v * .8 + r[y, x] / 40.) % 1.1; C0, C1, C2 = (44., 68., 112.) if q > .30 else (98., 138., 192.) if q > .12 else (54., 86., 126.); s_r = s_g = s_b = .8
                if a[y, x] > .70 and abs(u % 1.0 - .5) > .28: C0, C1, C2 = 214., 206., 190.
            elif 9 <= k <= 11:                             # leaves in five flat tones, brushed on in small dabs
                f = .55 if foot < .10 else .8; cx = np.floor(X0 / lod / 3 + X2 / lod / 5); q = .5 * vn(X0 * 3.1, X1 * 3.1, X2 * 4.4, 51) + .5 * vn(g0 * 7.5, g1 * 7.5, g2 * 10., 52); w = .16 + (.50 * min(1., nl * 1.25) if lit else 0.) + .20 * (n2 * .5 + .5) + (q - .5) * .62 + (a[y, x] - .5) * .10; rr = r[y, x] / 255.
                C = pick(R_FIR if k == 10 else R_HEDGE if k == 11 else R_RED if rr < .045 else R_BIRCH if rr > .80 else R_LEAF, min(max(w, 0.), .999)); C0, C1, C2 = C[0], C[1], C[2]; lit = True
                if k == 11 and rr > .86 and foot < .12:
                    q = h3(int(np.floor(X0 / .16)), int(np.floor(X1 / .16)), int(np.floor(X2 / .16)), 53)
                    if q > .87: C = FLOWER[int(rr * 997) % 4]; C0, C1, C2 = C[0], C[1], C[2]
            elif k == 12: C0, C1, C2 = (112., 74., 50.) if gr > .35 else (85., 57., 39.); s_r, s_g, s_b = .58, .58, .72
            elif k == 13:                                  # the lake: jade near the shore, navy-teal far out, short bright dashes that wander
                q = sst(25, 420, d) + (vn(X0 * .012, X1 * .012, 0., 61) - .5) * .5 + (h3(i0, i1, 0, 62) - .5) * .05; q = np.floor(min(max(q, 0.), .999) * 6) / 5; C0, C1, C2 = 66 - 36 * q, 142 - 48 * q, 138 - 22 * q; sc = max(1., d / 55.); ax, ay = X0 * dy - X1 * dx, X0 * dx + X1 * dy; wx, wy = np.floor(ax / (1.5 * sc) + np.floor(ay / (.34 * sc)) * .37), np.floor(ay / (.34 * sc)); ph = h3(int(wx), int(wy), 0, 63); q = np.sin(tm * 1.9 + ph * 6.283); w = h3(int(wx), int(wy), 1, 64)
                if w > .80 and q > .1: C0, C1, C2 = C0 + 26, C1 + 30, C2 + 26
                hx, hy, hz = su[0] - dx, su[1] - dy, su[2] - dz; hl = hz / np.sqrt(hx * hx + hy * hy + hz * hz)
                if w > .975 - .30 * sst(.93, .995, hl) and q > .45: C0, C1, C2 = 236., 246., 240.
                lit = True
            elif k == 14 or k == 15:                       # hills across the lake; the Alps
                if k == 14:
                    q = .55 * vn(X0 * .006, X1 * .006, 0., 71) + .45 * vn(X0 * .03, X1 * .03, 0., 72); C = pick(R_FOREST, min(max(q * 1.7 - .35 + (n2 - .93) * 1.5, 0.), .999)); C0, C1, C2 = C[0], C[1], C[2]; w = h3(int(np.floor(X0 / 22)), int(np.floor(X1 / 22)), 0, 73)
                    if X2 < 110 + 60 * vn(X0 * .002, X1 * .002, 0., 74) and w > .80: C0, C1, C2 = (238., 226., 206.) if w > .90 else (214., 120., 78.)
                else:
                    q = a[y, x] + (vn(X0 * .0011, X1 * .0011, X2 * .002, 75) - .5) * 900; C0, C1, C2 = (244., 248., 252.) if q > 2050 and n2 > .55 else (128., 138., 156.) if q > 1650 else (78., 112., 92.)
                    if far_ > .5:                      # through the long lens: snow in the light and in the shade, rock, forest
                        q = a[y, x] + (vn(X0 * .004, X1 * .004, X2 * .006, 75) - .5) * 700; e_ = .37 * n0 + .69 * n1 + .6 * n2; C0, C1, C2 = ((252., 252., 252.) if e_ > .62 else (206., 220., 244.) if e_ > .42 else (146., 170., 214.)) if q > 1750 and n2 > .50 else ((132., 142., 164.) if e_ > .5 else (92., 106., 138.)) if q > 1450 else ((96., 134., 104.) if e_ > .6 else (66., 104., 96.))
                if not lit: C0 *= .74; C1 *= .78; C2 *= .88
                lit = True
            elif k == 16:                                  # gloves
                o = b[y, x]
                if a[y, x] > .5: C0, C1, C2 = (236., 194., 156.)
                elif o < .434 or .465 < o < .497: C0, C1, C2 = 37., 99., 235.
                else: C0, C1, C2 = 42., 49., 62.
                if lit: tone = 1.18 if nl > .72 else 1. if nl > .35 else .86
                s_r, s_g, s_b = .58, .60, .70
            elif k == 17:
                C0, C1, C2 = 37., 99., 235.
                if .071 < u < .097: C0, C1, C2 = 246., 248., 250.
                if .079 < u < .089: C0, C1, C2 = 250., 204., 21.
                if lit: tone = 1.15 if nl > .72 else 1. if nl > .35 else .84
                s_r, s_g, s_b = .56, .58, .70
            elif k == 18: C0, C1, C2 = 255 * (c[y, x, 0] / 255.) ** .4545, 255 * (c[y, x, 1] / 255.) ** .4545, 255 * (c[y, x, 2] / 255.) ** .4545; lit = True
            elif k == 19:                                  # the S8
                q = (v - .5) / 4.1; C0, C1, C2 = (52., 62., 78.) if q < .12 else (244., 247., 250.) if q < .40 else (28., 78., 168.) if q < .50 else (244., 247., 250.) if q < .86 else (150., 158., 170.)
                if abs(abs(u) - 8.6) < .75 and v < 2.7: C0, C1, C2 = 208., 40., 38.
            elif k == 20 or k == 26 or k == 27:                                  # skin, cloth, paintwork: their own colour in three hard tones
                C0, C1, C2 = 255 * (c[y, x, 0] / 255.) ** .4545, 255 * (c[y, x, 1] / 255.) ** .4545, 255 * (c[y, x, 2] / 255.) ** .4545
                if lit: tone = 1.10 if nl > .70 else 1. if nl > .32 else .87
                s_r, s_g, s_b = .60, .60, .72
                if k == 27: s_r, s_g, s_b = .76, .66, .62                          # indoors the shade is warm
                if k != 26 and a[y, x] > .5:           # skin: the light side warm, the shade red rather than grey
                    cat[y, x] = 29; s_r, s_g, s_b = (.76, .64, .62) if k == 20 else (.86, .75, .70)
                    if lit:
                        tone = 1.
                        if nl > .66: C0 *= 1.05; C1 *= 1.05; C2 *= 1.04
                        elif nl < .24: C0 *= .88; C1 *= .78; C2 *= .74
                if k == 26 and not lit: lit = True; C0 *= .93; C1 *= .90; C2 *= .92          # sailcloth: the sun shines through
            elif k == 28:                                  # chocolate: glossy; where it runs (a = 1) the streaks run with it
                C0, C1, C2 = 255 * (c[y, x, 0] / 255.) ** .4545, 255 * (c[y, x, 1] / 255.) ** .4545, 255 * (c[y, x, 2] / 255.) ** .4545; s_r, s_g, s_b = .74, .66, .64
                if lit: tone = 1.10 if nl > .70 else 1. if nl > .32 else .86
                hx, hy, hz = su[0] - dx, su[1] - dy, su[2] - dz; hl = (n0 * hx + n1 * hy + n2 * hz) / np.sqrt(hx * hx + hy * hy + hz * hz)
                if a[y, x] > .5:
                    q = vn(u * 5.5, v * 1.1 - tm * 5.5, 0., 95); hl += (q - .5) * .10
                    if q > .62: C0 *= 1.30; C1 *= 1.30; C2 *= 1.28
                    elif q < .34: C0 *= .76; C1 *= .74; C2 *= .74
                if lit and hl > .985: C0, C1, C2 = 250., 226., 196.
                elif lit and hl > .955: C0, C1, C2 = min(255., C0 * 1.5 + 20), min(255., C1 * 1.5 + 16), min(255., C2 * 1.5 + 14)
            elif k == 21:                                  # the kite: russet coverts, a pale window and black fingers, barred quills
                if v > 3.: C0, C1, C2 = (214., 208., 196.) if gr > .35 else (178., 170., 160.)
                elif v >= 2.: q = v - 2; C0, C1, C2 = (46., 40., 42.) if (q > .30 or u < .3) else (150., 128., 112.)
                else:
                    row = np.floor(u * 9.); q = h3(int(np.floor(v * 16. + .5 * (int(row) & 1))), int(row), 7, 81)
                    if u < .52: C = pick(R_KITE, min(.999, q * .7 + .3 * (1 - u))); C0, C1, C2 = C[0], C[1], C[2]
                    elif v > 1.: C0, C1, C2 = (92., 70., 62.) if (v * 16. % 1.) < .22 else (206., 190., 170.) if q > .4 else (178., 158., 138.)
                    else: C0, C1, C2 = (60., 46., 44.) if (v * 11. % 1.) < .18 or u > .94 else (118., 84., 66.) if q > .5 else (100., 72., 58.)
                    if (u * 9.) % 1. > .84 and u < .55: C0 *= .66; C1 *= .62; C2 *= .64
                if lit: tone = 1.12 if nl > .75 else 1. if nl > .4 else .88
                s_r, s_g, s_b = .62, .58, .68
            elif k == 22:                                  # planks: grey jetty boards (a = 1), varnished mahogany with pale caulking (a = 0)
                if a[y, x] > .5:
                    row = np.floor(u / .16); q = h3(int(row), 3, 0, 82); C0, C1, C2 = 174 + 26 * (q - .5), 146 + 24 * (q - .5), 112 + 20 * (q - .5)
                    if vn(u * 9., v * 1.2, 0., 83) > .62 and foot < .06: C0 *= .90; C1 *= .89; C2 *= .88
                    if u - row * .16 < max(.020, foot * .8) and foot < .14: C0 *= .52; C1 *= .50; C2 *= .52
                    if foot < .05 and abs(abs(v - 5.) - .95) < .03 and abs(u - row * .16 - .09) < .03: C0, C1, C2 = 92., 84., 80.
                else:
                    row = np.floor(u / .115); q = .6 * h3(int(row), 5, 0, 84) + .4 * vn(u * 14., v * 1.5, 0., 85); C0, C1, C2 = (188., 96., 44.) if q > .58 else (168., 80., 38.) if q > .36 else (146., 66., 34.)
                    if u - row * .115 < max(.014, foot * .8): C0, C1, C2 = 236., 206., 158.
                    hx, hy, hz = su[0] - dx, su[1] - dy, su[2] - dz; hl = (n0 * hx + n1 * hy + n2 * hz) / np.sqrt(hx * hx + hy * hy + hz * hz) + .03 * (vn(u * 9., v * 1.1, 0., 86) - .5)
                    if lit and hl > .988: C0, C1, C2 = 252., 226., 190.
                    elif lit and hl > .965: C0, C1, C2 = C0 * 1.22, C1 * 1.35, C2 * 1.5
            elif k == 23:                                  # the lake seen from a moving boat: the same dashes, but fixed to the water
                q = sst(25, 420, d) + (vn(X0 * .012, X1 * .012, 0., 61) - .5) * .5 + (h3(i0, i1, 0, 62) - .5) * .05; q = np.floor(min(max(q, 0.), .999) * 6) / 5; C0, C1, C2 = 66 - 36 * q, 142 - 48 * q, 138 - 22 * q; sc = 2. ** np.floor(np.log2(max(1., d / (11. * zoom)))); ax, ay = X0 * .57 + X1 * .82, X1 * .57 - X0 * .82
                for j in range(2):                         # two sizes at a time, so that the change of scale does not jump
                    wy = np.floor(ay / (.30 * sc)); wx = np.floor(ax / (1.3 * sc) + wy * .37 + tm * .22); ph = h3(int(wx), int(wy), 5 + j, 63); w = h3(int(wx), int(wy), 7 + j, 64); q = np.sin(tm * 2.6 + ph * 6.283)
                    if w > .80 and q > .0: C0 += 20; C1 += 24; C2 += 22
                    elif w < .10 and q > .0: C0 -= 12; C1 -= 14; C2 -= 10
                    hx, hy, hz = su[0] - dx, su[1] - dy, su[2] - dz; hl = hz / np.sqrt(hx * hx + hy * hy + hz * hz)
                    if w > .982 - .28 * sst(.93, .995, hl) and q > .45: C0, C1, C2 = 236., 246., 240.
                    sc *= 2.
                lit = True
            elif k == 32:                                  # the clay court, u along it and v across: swept in long curves, damp in places, marks of slides and bounces
                gu, gv = np.floor(u / lod + .5) * lod, np.floor(v / lod + .5) * lod; q = .6 * vn(gu * .28, gv * .28, 0., 101) + .4 * vn(gu * 1.1, gv * 1.1, 0., 102); C0, C1, C2 = (204., 96., 62.) if q > .60 else (194., 86., 54.) if q > .40 else (182., 78., 50.); w = np.sin(np.hypot(gu * .55 - 14 * np.sign(gu), gv) * 21.)
                if w > .72 and foot < .06 and q > .33: C0 *= 1.07; C1 *= 1.09; C2 *= 1.08
                e_ = abs(abs(gu) - 11.6)
                if e_ < 2.4 and abs(gv) < 4.6 and vn(gu * 1.3, gv * 13., 0., 103) > .66 + .12 * e_ / 2.4: C0, C1, C2 = 214., 114., 78.
                if foot < .05 and gr > .93: C0 *= .84; C1 *= .80; C2 *= .80
                elif foot < .05 and gr < .06: C0 *= 1.12; C1 *= 1.18; C2 *= 1.2
                q = h3(int(np.floor(u / .7)), int(np.floor(v / .7)), 3, 104)
                if q > .955 and foot < .06 and np.hypot((u / .7) % 1. - .5, ((v / .7) % 1. - .5) * 1.7) < .09: C0, C1, C2 = 226., 140., 102.
                s_r, s_g, s_b = .60, .52, .64
            elif k == 34:                                  # a tennis ball: bright enough to follow
                C0, C1, C2 = 255 * (c[y, x, 0] / 255.) ** .4545, 255 * (c[y, x, 1] / 255.) ** .4545, 255 * (c[y, x, 2] / 255.) ** .4545; s_r, s_g, s_b = .66, .72, .60
                if lit or d > 3.: lit = True; tone = 1.06 if (nl > .5 or d > 3.) else .90
            elif k == 33: C0, C1, C2 = 255 * (c[y, x, 0] / 255.) ** .4545, 255 * (c[y, x, 1] / 255.) ** .4545, 255 * (c[y, x, 2] / 255.) ** .4545; lit = True          # strings and the cords of the net: too thin for light and shade
            elif k == 25: C0, C1, C2 = (250., 250., 246.) if abs(dz * 9 + n2) < 2. and h3(int(np.floor(X2 / 1.1)), 3, 1, 89) > .22 else (222., 228., 234.); lit = True
            elif k == 24:                                  # foam: u along the wake, v 0 at its edge .. 1; it thins out behind
                q = .55 * vn(X0 * 2.6, X1 * 2.6, tm * 3., 87) + .45 * h3(int(np.floor(X0 * 5)), int(np.floor(X1 * 5)), int(tm * 12), 88)
                if q < a[y, x]: C0, C1, C2 = (250., 253., 252.) if q < a[y, x] * .72 else (206., 232., 230.)
                else: C0, C1, C2 = 74., 150., 146.
                lit = True
            else:
                C = COL[m[y, x]]; C0, C1, C2 = C[0], C[1], C[2]
                if k == 31:
                    q0, q1, q2 = c[y, x, 0] / 255., c[y, x, 1] / 255., c[y, x, 2] / 255.; q = max(q0, max(q1, q2))
                    if q > .02 and q < .999: C0 *= q0 ** .4545; C1 *= q1 ** .4545; C2 *= q2 ** .4545
                    hx, hy, hz = su[0] - dx, su[1] - dy, su[2] - dz; hl = (n0 * hx + n1 * hy + n2 * hz) / np.sqrt(hx * hx + hy * hy + hz * hz)
                    if hl > .985 and lit: C0, C1, C2 = 255., 250., 240.
                if lit: tone = 1.12 if nl > .75 else 1. if nl > .35 else .86
            if lit: C0 *= tone; C1 *= tone; C2 *= tone
            else: w = .92 + .16 * (n2 * .5 + .5); C0 *= s_r * w; C1 *= s_g * w; C2 *= s_b * w
            w = 1 - np.exp(-max(d - 60., 0.) / (5200. if k != 15 else 30000.)); w = min(w, .74) if k != 15 else (.62 * (1 - far_) + far_ * .58 * (1 - np.exp(-d / 14000.))) * (1 - .45 * air); C0 += (178 - C0) * w; C1 += (210 - C1) * w; C2 += (234 - C2) * w; out[y, x, 0] = min(C0, 255.); out[y, x, 1] = min(C1, 255.); out[y, x, 2] = min(C2, 255.)


@J
def outline(col, z, m, r, n, cat, bike):
    """Selective outline: the nearer of two things carries the dark line, fading with distance; ridges and corners of houses get a finer one."""
    o = col.copy(); h, w = z.shape
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            k = cat[y, x]; d = z[y, x]
            if k == 0 or k == 13 or k == 14 or k == 15 or k == 23 or k == 24 or k == 33 or (k == 34 and d > 3.): continue
            f = 0.
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                e = z[y + dy, x + dx]; q = cat[y + dy, x + dx]
                if e > d * 1.07 + .10 and not (k <= 3 and q <= 3 and q > 0 and e < d * 1.6 + 1): f = max(f, .62 if k != 9 and k != 10 and k != 11 else .50)
                elif abs(e - d) < d * .07 + .10 and (m[y, x] != m[y + dy, x + dx]) and ((k == 4 and q == 5) or (k == 8 and q == 6) or (k == 4 and q in (3, 2, 1))): f = max(f, .42)
                elif k in (4, 5) and q == k and e >= d and (n[y, x] * 1. * n[y + dy, x + dx]).sum() < 16129 * .80: f = max(f, .34)
                elif k in (16, 17, 20, 21, 27, 28, 29, 34) and bike[m[y, x]] and e > d + .012: f = max(f, .55)
            if f > 0: f *= 1. if bike[m[y, x]] else np.exp(-d / 170.); o[y, x, 0] = col[y, x, 0] * (1 - f) + 16 * f; o[y, x, 1] = col[y, x, 1] * (1 - f) + 22 * f; o[y, x, 2] = col[y, x, 2] * (1 - f) + 34 * f
    return o


# ---------------------------------------------------------------- the open shutter
@nb.njit(fastmath=True, cache=True)
def flow(cam, z, M, o, Mb, ob, bk, mv, dm, out):
    """Pixels travelled in one frame by what each pixel shows; the bicycle rides along with the eye, a car brings its own motion."""
    for y in range(z.shape[0]):
        for x in range(z.shape[1]):
            a, b, c = cam[y, x]; t = min(z[y, x], 1e5); R, q = (Mb, ob) if bk[y, x] else (M, o); X = (R[0, 0] * a + R[0, 1] * b + R[0, 2] * c) * t + q[0]; Y = (R[1, 0] * a + R[1, 1] * b + R[1, 2] * c) * t + q[1]; Z = (R[2, 0] * a + R[2, 1] * b + R[2, 2] * c) * t + q[2]
            if mv[y, x]: X += dm[0]; Y += dm[1]; Z += dm[2]
            d = np.sqrt(X * X + Y * Y + Z * Z) + 1e-9; k = 1980. * np.sqrt(max(0., .5 * (1 + Z / d))) / (np.sqrt(X * X + Y * Y) + 1e-9); k0 = 1980. * np.sqrt(max(0., .5 * (1 + c))) / (np.sqrt(a * a + b * b) + 1e-9); out[y, x, 0] = k * X - k0 * a; out[y, x, 1] = -(k * Y - k0 * b)


@nb.njit(fastmath=True, cache=True)
def smear(img, v, z, vm, S, out):
    """Gather along the strongest motion of the neighbourhood; fast near things spread over what lies behind them, still things in front stay sharp."""
    H, W, _ = img.shape; T = 24
    for y in range(H):
        for x in range(W):
            u0, u1 = vm[y // T, x // T, 0] * S, vm[y // T, x // T, 1] * S; L = np.sqrt(u0 * u0 + u1 * u1)
            if L < 1.2: out[y, x] = img[y, x]; continue
            n = int(min(max(L / 2.6, 6.), 34.)); yl, xl = y // 3, x // 3; zp = z[yl, xl]; lp = np.sqrt(v[yl, xl, 0] ** 2 + v[yl, xl, 1] ** 2) * S; w = 1.2 / max(lp, 1.2) * 1.; a, b, c = img[y, x, 0] * w, img[y, x, 1] * w, img[y, x, 2] * w; ws = w
            for i in range(n):
                t = (i + .5) / n - .5; X, Y = int(x + .5 + u0 * t), int(y + .5 + u1 * t)
                if X < 0 or Y < 0 or X >= W or Y >= H: continue
                yq, xq = Y // 3, X // 3; zq = z[yq, xq]; lq = np.sqrt(v[yq, xq, 0] ** 2 + v[yq, xq, 1] ** 2) * S; ds = abs(t) * L; soft = .04 * min(zp, zq) + .03; fg = min(max(1 - (zq - zp) / soft, 0.), 1.); bg = min(max(1 - (zp - zq) / soft, 0.), 1.); w = fg * max(0., 1 - ds / max(lq, .6) * .98) + bg * max(0., 1 - ds / max(lp, .6) * .98); w = (fg * (1. if ds < lq * .5 + .5 else 0.) + bg * (1. if ds < lp * .5 + .5 else 0.) + w * .2) / max(lq if fg > bg else lp, 1.) ; a += img[Y, X, 0] * w; b += img[Y, X, 1] * w; c += img[Y, X, 2] * w; ws += w
            out[y, x, 0] = a / ws; out[y, x, 1] = b / ws; out[y, x, 2] = c / ws


def dominant(v):
    """Largest motion in each 24-pixel tile and its neighbours."""
    a = v[:, :].reshape(45, 8, 80, 8, 2).transpose(0, 2, 1, 3, 4).reshape(45, 80, 64, 2); k = (a ** 2).sum(-1).argmax(-1); a = np.take_along_axis(a, k[..., None, None], 2)[:, :, 0]; p = np.pad(a, ((1, 1), (1, 1), (0, 0)), mode='edge'); n = np.stack([p[1 + i:46 + i, 1 + j:81 + j] for i in (-1, 0, 1) for j in (-1, 0, 1)], 2); k = (n ** 2).sum(-1).argmax(-1); return np.take_along_axis(n, k[..., None, None], 2)[:, :, 0].astype(np.float32)


YY, XX = np.mgrid[0:H, 0:W].astype(np.float32)
def lidmask(k):
    x = (XX - W / 2) / (W / 2); s = 26.; o = (1 - k) ** .85; mid = H * (.5 + .16 * k); q = -s + o * (H * .82 + s); a = 1 - .3 * x ** 2 * o; return (ss(mid - q * a * 1.06 - s, mid - q * a * 1.06 + s, YY) * (1 - ss(mid + q * a * .86 - s, mid + q * a * .86 + s, YY)))[..., None]
def lids(c, k):
    if k <= 0: return c
    M = lidmask(k); return c * M + (1 - M) * np.array([14, 22, 36])


def sunat(i):
    """Where the sun stands in frame i (1080p pixels), or None when it is far outside."""
    s = SUNS[i] @ ROT[i, 1]
    if s[2] >= -.2: return None
    e = K * FOC[i] * np.sqrt((1 + s[2]) / 2) / np.hypot(s[0], s[1]); x, y = 960 + e * s[0], 540 - e * s[1]; return (x, y) if -260 < x < OW + 260 and -260 < y < OH + 260 else None


def sunlight(d, i):
    """How much of the sun gets past leaves and roofs, averaged over a quarter of a second so that a single twig does not switch the light off."""
    a = w = 0.
    for j in range(max(i - 4, 0), min(i + 5, NF)):
        p = f'{d}/g{j:04d}.npz'; q = sunat(j)
        if SHOT[j] != SHOT[i] or LID[j] > .995 or not os.path.exists(p): continue
        g = np.exp(-((j - i) / 2.2) ** 2 / 2); w += g
        if q is None: continue
        z = np.load(p)['z']; X, Y = int(np.clip(q[0] / 1.5, 8, SW - 9)), int(np.clip(q[1] / 1.5, 8, SH - 9)); out = np.hypot(max(-q[0], q[0] - OW, 0), max(-q[1], q[1] - OH, 0)); a += g * float((np.nan_to_num(z[Y - 8:Y + 9, X - 8:X + 9], nan=1e9, posinf=1e9) > 9e8).mean()) * (1 - ss(60, 255, out))
    return a / max(w, 1e-9)


def carmove(i):
    """World metres per frame of the oncoming car in passages 2, 3 and 4."""
    k = int(SHOT[i]); q = {1: (553, -9.2), 2: (948, -8.), 3: (1222, -9.4)}.get(k)
    if not q: return np.zeros(3)
    s = q[0] + q[1] * (i - START[k]) / FPS; f = lambda s: np.array([np.interp(s, RS['r_S'], RS['r_C'][:, 0]), np.interp(s, RS['r_S'], RS['r_C'][:, 1]), np.interp(s, RS['r_S'], RS['r_Z'])]); return (f(s + .5) - f(s - .5)) * q[1] / FPS


def pixels(G, i):
    """The pixel picture itself, 640 x 360, palette indices applied."""
    n = np.empty((SH, SW, 3), np.float32); cat = np.zeros((SH, SW), np.int64); paint(G['z'].astype(np.float64), G['n'], G['sun'], G['uv'], G['a'].astype(np.float32), G['m'], G['r'], G['b'].astype(np.float32), G['c'], lens_rays(float(FOC[i])), ROT[i, 1], EYE[i, 1], SUNS[i], CAT, COL, ZEB, float(TR['s'][i, 1]), i / FPS, 0, n, cat, 1 / (660. * float(FOC[i])), .85 if NAMES_ and NAMES_[SHOT[i]] in ('ten', 'tep') else 0.)          # by the lake the air is clear up to the peaks
    c = n.reshape(H, 2, W, 2, 3).mean((1, 3)); z4 = G['z'].reshape(H, 2, W, 2).transpose(0, 2, 1, 3).reshape(H, W, 4); q = z4.argmin(-1); pick_ = lambda a: np.take_along_axis(a.reshape(H, 2, W, 2, *a.shape[2:]).swapaxes(1, 2).reshape(H, W, 4, *a.shape[2:]), q.reshape(H, W, 1, *([1] * (a.ndim - 2))), 2)[:, :, 0]; z, m, k = pick_(G['z']).astype(np.float64), pick_(G['m']), pick_(cat); c = outline(c.astype(np.float64), z, m, pick_(G['r']), pick_(G['n']).astype(np.float64), k, FINE); return c, z, m, k


def quant(c, k):
    s = np.where(np.isin(k, (0, 14, 15)), 13., np.where((k == 13) | (k == 23), 8., 5.))[..., None]; b = np.tile(BAYER, (H // 4 + 1, W // 4 + 1))[:H, :W, None]; q = np.clip(np.round(np.clip(c + b * s, 0, 255) * (63 / 255)), 0, 63).astype(int); p = PAL[LUT[q[..., 0], q[..., 1], q[..., 2]]]; w = np.isin(k, (27, 28, 29, 34)); p[w] = PAL2[LUT2[q[w][:, 0], q[w][:, 1], q[w][:, 2]]]; return p


NAMES_ = [str(q) for q in TR.get('names', [])]
INDOORS = [q for q, n in enumerate(TR.get('names', [])) if str(n) in ('cho', 'chp')]
def window(c, z, i):
    """In the chocolate maker's shop only the room is sharp; what lies outside the window is a hint of lake and mountains."""
    if int(SHOT[i]) not in INDOORS: return c
    w = (z > 12).astype(np.float64); b = lambda a: cv2.GaussianBlur(a, (0, 0), 7); q = b(c * w[..., None]) / (b(w) + 1e-6)[..., None]; return np.where(w[..., None] > 0, q, c)


_y, _x = np.mgrid[0:OH, 0:OW].astype(np.float32); VIG = (1 - .22 * ss(.55, 1.15, np.hypot(_x - 960, _y - 540) / np.hypot(960, 540)))[..., None].astype(np.float32)
def finish(d, i, raw=False, motion=None, extra=None):
    if LID[i] > .995: return np.full((OH, OW, 3), (14, 22, 36), np.float32)
    G = dict(np.load(f'{d}/g{i:04d}.npz')); G['z'] = np.minimum(np.nan_to_num(G['z'], posinf=1e9), 1e9); c, z, m, k = pixels(G, i); c = window(c, z, i); p = quant(lids(c, float(LID[i])), k).astype(np.float32)
    if extra: extra(p, z, i)
    if raw: return p
    j = i + 1 if i + 1 < NF and SHOT[i + 1] == SHOT[i] else i - 1; sg = 1. if j > i else -1.; bk = BIKE[m] & (k > 0)
    if motion: v, f = motion(m, k, z, i, j)
    else: Rj, ej, Ri, ei = ROT[j, 1], EYE[j, 1], ROT[i, 1], EYE[i, 1]; T = RB[j, 1] @ RB[i, 1].T; v = np.empty((H, W, 2), np.float32); mv = np.isin(m, CARM) & (k > 0) & (z < 90); mv &= SHOT[i] > 0; flow(CAM[::2, ::2] * 1., z, Rj.T @ Ri, Rj.T @ (ei - ej), Rj.T @ T @ Ri, Rj.T @ (T @ (ei - BP[i, 1]) + BP[j, 1] - ej), bk, mv, Rj.T @ carmove(i) * sg, v); f = (Rj.T @ Ri) @ np.array([0, 0, -1.])
    # The gaze holds on to what it looks at, so most of a turn of the head does not smear; and what crawls by less than two of the big pixels stays a crisp
    # pixel. Streaks belong to what really rushes past.
    v[~bk] -= .75 * np.array([990 * f[0], -990 * f[1]], np.float32) * float(FOC[i]); L = np.hypot(v[..., 0], v[..., 1]); v *= ss(6, 30, L)[..., None].astype(np.float32); v[CALM[m] & (k > 0)] *= .22
    big = cv2.resize(p / 255, (OW, OH), interpolation=cv2.INTER_NEAREST) ** 2.2; big *= 1 + .9 * ss(.80, 1., big.min(-1, keepdims=True)); o = np.empty_like(big, dtype=np.float32); smear(big.astype(np.float32), v, z.astype(np.float32), dominant(v), SHUTTER, o)
    q = cv2.resize(np.maximum(o - .62, 0), (OW // 4, OH // 4), interpolation=cv2.INTER_AREA); o = o + cv2.resize(.20 * cv2.GaussianBlur(q, (0, 0), 5) + .22 * cv2.GaussianBlur(q, (0, 0), 24), (OW, OH)); at = sunat(i)          # light spilling over bright edges, and a fan of rays when the sun is in the picture
    if at:
        x, y = at; vis = sunlight(d, i)
        if vis > .004:
            if LID[i] > 0: vis = vis * float(1 - LID[i]) * cv2.resize(lidmask(float(LID[i]))[..., 0], (OW, OH))
            dx, dy = np.floor(_x / 3) * 3 - x, np.floor(_y / 3) * 3 - y; r = np.hypot(dx, dy) + 1; a = np.arctan2(dy, dx); ray = (np.cos(8 * a + .4) + np.cos(14 * a + 1.9) + .6 * np.cos(23 * a + .7)) / 2.6; o = o + (vis * (.55 * np.exp(-r / 60) + .34 * np.exp(-r / 330) * np.exp(1.2 * ray)))[..., None].astype(np.float32) * np.array([1., .90, .66], np.float32)
    o = o * VIG; o = np.where(o > .8, .8 + .2 * np.tanh((o - .8) / .2), o); return np.clip(o, 0, 1) ** (1 / 2.2) * 255


def job(a):
    d, out, i = a; cv2.setNumThreads(1)
    if LID[i] <= .995 and not os.path.exists(f'{d}/g{i:04d}.npz'): return i, None
    x = finish(d, i); cv2.imwrite(f'{out}/p{i:04d}.png', np.clip(x + .5, 0, 255).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 2]); return i, 1


def main(job):
    from multiprocessing import get_context
    a = sys.argv[1:]; lo, hi, st = map(int, a[2:5]) if len(a) > 4 else (0, NF - 1, 1); pr = int(a[5]) if len(a) > 5 else 4; os.makedirs(a[1], exist_ok=True); ids = list(range(lo, hi + 1, st)); miss = []; job((a[0], a[1], ids[0]))          # compile once, then share
    with get_context('spawn').Pool(pr) as P:
        for n, (i, q) in enumerate(P.imap_unordered(job, [(a[0], a[1], i) for i in ids])):
            if q is None: miss.append(i)
            if n % 100 == 99: print(n + 1, '/', len(ids), flush=True)
    print('done', len(ids) - len(miss), 'missing', len(miss), miss[:20])


if __name__ == '__main__': main(job)
