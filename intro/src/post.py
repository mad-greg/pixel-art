"""python post.py EXRDIR OUTDIR [first last step] [processes]
Linear 1280 x 720 frames -> finished 1920 x 1080 pictures. The neighbours of a frame are looked up through the known path of the eye, which both
cleans the few samples and builds the larger picture; then sunlit dust, glare, eyelids, AgX tone curve, warmth, vignette, fringe and grain."""
import os, sys
import cv2, numba as nb, numpy as np, OpenEXR
from common import *

W, H, w, h = 1920, 1080, 1280, 720; K = 1980.; TR = dict(np.load(f'{BUILD}/track.npz')); EYE, ROT, BP, RB, LID, SHOT = TR['eye'], TR['R'], TR['bike'], TR['Rb'], TR['lid'], TR['shot']; NF = len(LID); SUN = sun_vec()


def rays(w, h):
    k = W / w; y, x = np.mgrid[0:h, 0:w].astype(np.float32); X, Y = (x + .5) * k - W / 2, H / 2 - (y + .5) * k; r = np.hypot(X, Y) + 1e-6; s = r / K; c = np.sqrt(1 - s * s); return np.stack([2 * s * c * X / r, 2 * s * c * Y / r, 2 * s * s - 1], -1).astype(np.float32)


CAM = rays(W, H); STORE = {}
def load(d, i):
    if i not in STORE:
        p = f'{d}/f{i:04d}.exr'; q = None
        if os.path.exists(p):
            for part in OpenEXR.File(p).parts:
                a = np.asarray(next(iter(part.channels.values())).pixels, np.float32)
                if 'Combined' in part.name(): c = np.nan_to_num(a[..., :3]).clip(0, 800)
                elif 'Mist' in part.name(): m = a * 1000.
            q = c, m
        STORE[i] = q
        for k in [k for k in STORE if abs(k - i) > 4]: del STORE[k]
    return STORE[i]


@nb.njit(fastmath=True)
def warp(cam, z, M, o, Mb, ob, mx, my, dd, sx):
    """Where does what this pixel sees stand in the other frame? Near things ride along with the bicycle, all else stands still."""
    for y in range(z.shape[0]):
        for x in range(z.shape[1]):
            a, b, c = cam[y, x]; t = z[y, x]; R, q = (Mb, ob) if t < 1.22 else (M, o); X = (R[0, 0] * a + R[0, 1] * b + R[0, 2] * c) * t + q[0]; Y = (R[1, 0] * a + R[1, 1] * b + R[1, 2] * c) * t + q[1]; Z = (R[2, 0] * a + R[2, 1] * b + R[2, 2] * c) * t + q[2]
            d = np.sqrt(X * X + Y * Y + Z * Z) + 1e-9; k = 1980. * np.sqrt(max(0., .5 * (1 + Z / d))) / (np.sqrt(X * X + Y * Y) + 1e-9); mx[y, x] = (960 + k * X) * sx - .5; my[y, x] = (540 - k * Y) * sx - .5; dd[y, x] = d


def squash(c): return cv2.GaussianBlur(c / (c + .3), (0, 0), 1.5)
def temporal(d, i, reach=3):
    c0, m0 = load(d, i); c = np.maximum(cv2.resize(c0, (W, H), interpolation=cv2.INTER_CUBIC), 0); z = cv2.resize(m0, (W, H), interpolation=cv2.INTER_NEAREST); acc = c * 1.; wt = np.ones((H, W), np.float32); ref = squash(c); mx, my, dd = (np.empty((H, W), np.float32) for _ in range(3)); Ri, ei = ROT[i, 1], EYE[i, 1]; n = 0
    lo = cv2.resize(cv2.erode(c0, np.ones((3, 3))), (W, H), interpolation=cv2.INTER_LINEAR) * .8 - .01; hi = cv2.resize(cv2.dilate(c0, np.ones((3, 3))), (W, H), interpolation=cv2.INTER_LINEAR) * 1.2 + .01
    for j in sorted((j for j in range(i - reach, i + reach + 1) if j != i and 0 <= j < NF and SHOT[j] == SHOT[i]), key=lambda j: abs(j - i)):
        q = load(d, j)
        if q is None: continue
        Rj, ej = ROT[j, 1], EYE[j, 1]; T = RB[j, 1] @ RB[i, 1].T; M, o = Rj.T @ Ri, Rj.T @ (ei - ej); Mb, ob = Rj.T @ T @ Ri, Rj.T @ (T @ (ei - BP[i, 1]) + BP[j, 1] - ej); warp(CAM, z, M.astype(np.float32), o.astype(np.float32), Mb.astype(np.float32), ob.astype(np.float32), mx, my, dd, np.float32(w / W)); s = cv2.remap(q[0], mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT, borderValue=(-9, -9, -9)); zz = cv2.remap(q[1], mx, my, cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT, borderValue=-9)
        bad = (s.min(-1) < -.3) | (zz < 0) | (mx < 1) | (my < 1) | (mx > w - 2) | (my > h - 2); s = np.clip(s, lo, hi); far = np.minimum(dd, 990.); g = np.exp(-((zz - far) / (.06 * far + .03)) ** 2 - (np.abs(squash(s) - ref).max(-1) / .045) ** 2) * (.95 - .12 * abs(i - j)); g[bad] = 0; acc += s * g[..., None]; wt += g; n += 1
    return acc / wt[..., None], z, float(wt.mean())


# ---------------------------------------------------------------- air and optics
g_ = np.random.default_rng(6); NP = 5200; AT = np.sort(g_.integers(0, NF, NP)); _f = -ROT[AT, 1][:, :, 2]; _r = g_.uniform(.1, 1, NP) ** .8 * 8; MOTE = EYE[AT, 1] + _f * (_r + 1.2)[:, None] + g_.normal(size=(NP, 3)) * (.42 * _r + .2)[:, None]; MI = 10 ** g_.normal(0, .4, NP)
def motes(c, z, i):
    """Pollen, spider silk and small flies, bright only against the sun, drawn out along their way through the open shutter."""
    k = np.nonzero(abs(AT - i) < 40)[0]; P = MOTE[k] + [.15, .05, -.02] * ((i - AT[k]) / FPS)[:, None]; q = []
    for s in range(3): v = (P - EYE[i, s]) @ ROT[i, s]; d = np.linalg.norm(v, axis=1); e = K * np.sqrt(np.clip((1 + v[:, 2] / d) / 2, 0, 1)) / (np.hypot(v[:, 0], v[:, 1]) + 1e-9); q.append(np.stack([W / 2 + e * v[:, 0], H / 2 - e * v[:, 1], d], 1))
    lay = np.zeros((H, W), np.float32); cs = np.clip(((P - EYE[i, 1]) / q[1][:, 2:]) @ SUN, 0, 1); I = MI[k] * (.05 + 1.6 * cs ** 7) / (q[1][:, 2] + .4) ** 1.6
    for a, b, p, L in zip(q[0], q[2], q[1], I):
        x, y, d = p
        if not (4 < x < W - 4 and 4 < y < H - 4) or d < .5 or z[int(y), int(x)] < d or L < .004: continue
        ln = np.hypot(*(b - a)[:2]); t = np.zeros((1, 1)); A, B = (tuple(int(round(u * 16)) for u in q_[:2]) for q_ in (a, b)); m = np.float32(L * 5 / (1 + ln * .35)); x0, y0 = int(min(a[0], b[0])) - 3, int(min(a[1], b[1])) - 3; x1, y1 = int(max(a[0], b[0])) + 4, int(max(a[1], b[1])) + 4
        if x0 < 0 or y0 < 0 or x1 >= W or y1 >= H or ln > 160: continue
        s = np.zeros((y1 - y0, x1 - x0), np.uint8); cv2.line(s, (A[0] - x0 * 16, A[1] - y0 * 16), (B[0] - x0 * 16, B[1] - y0 * 16), 255, 1 if d > 1.6 else 2, cv2.LINE_AA, 4); lay[y0:y1, x0:x1] += s.astype(np.float32) / 255 * m
    lay = cv2.GaussianBlur(lay, (0, 0), .7); return c + (lay / (1 + lay / 2.))[..., None] * np.array([1., .86, .62], np.float32)


def glare(c, i, z):
    s = cv2.resize(c, (W // 2, H // 2), interpolation=cv2.INTER_AREA); hot = np.clip(s - 6, 0, 400); q = np.minimum(s, 12); lo = cv2.resize(q, (W // 8, H // 8), interpolation=cv2.INTER_AREA); lh = cv2.resize(hot, (W // 8, H // 8), interpolation=cv2.INTER_AREA); up = lambda a: cv2.resize(a, (W, H), interpolation=cv2.INTER_LINEAR)
    b = up(.016 * cv2.GaussianBlur(q, (0, 0), 2.) + .013 * cv2.GaussianBlur(q, (0, 0), 7)) + up(.016 * cv2.GaussianBlur(lo, (0, 0), 8) + .018 * cv2.GaussianBlur(lo, (0, 0), 28)) + up(.05 * cv2.GaussianBlur(hot, (0, 0), 3)) + up(.30 * cv2.GaussianBlur(lh, (0, 0), 4) + .55 * cv2.GaussianBlur(lh, (0, 0), 16) + .8 * cv2.GaussianBlur(lh, (0, 0), 44)) * np.array([1., .84, .62], np.float32); c = c * .94 + b
    v = SUN @ ROT[i, 1]                                        # a fan of fine rays while the sun stands in the picture and nothing hides it
    if v[2] < -.3:
        e = K * np.sqrt((1 + v[2]) / 2) / np.hypot(v[0], v[1]); x, y = W / 2 + e * v[0], H / 2 - e * v[1]
        if -80 < x < W + 80 and -80 < y < H + 80:
            X, Y = int(np.clip(x, 14, W - 15)), int(np.clip(y, 14, H - 15)); vis = float((z[Y - 12:Y + 13, X - 12:X + 13] > 900).mean())
            if vis > .02: yy, xx = np.mgrid[0:H, 0:W].astype(np.float32); dx, dy = xx - x, yy - y; r = np.hypot(dx, dy) + 1; a = np.arctan2(dy, dx); ray = sum(np.cos(n * a + p) for n, p in ((6, .4), (14, 1.9), (23, .7), (37, 2.8))) / 4; f = vis * (9. * np.exp(-r / 26) + 1.1 * np.exp(-r / 150) * np.exp(1.7 * ray)); c = c + f[..., None] * np.array([1., .86, .62], np.float32)
    return c


YY, XX = np.mgrid[0:H, 0:W].astype(np.float32); XN = (XX - W / 2) / (W / 2); RR = np.hypot(XX - W / 2, YY - H / 2) / np.hypot(W / 2, H / 2); VIG = (1 - .34 * ss(.40, 1.1, RR) ** 1.2)[..., None].astype(np.float32)
def lids(c, k):
    if k <= 0: return c
    s = 110.; o = (1 - k) ** .85; mid = H * (.5 + .16 * k); q = -s + o * (H * .82 + s); a = 1 - .3 * XN ** 2 * o; M = ss(mid - q * a * 1.06 - s, mid - q * a * 1.06 + s, YY) * (1 - ss(mid + q * a * .86 - s, mid + q * a * .86 + s, YY)); M = (M ** 1.5)[..., None].astype(np.float32); return c * M + (1 - M) * np.array([.016, .0045, .002], np.float32)


_l = np.load(f'{BUILD}/agx.npz') if os.path.exists(f'{BUILD}/agx.npz') else None
@nb.njit(fastmath=True)
def agx(c, L, lo, hi, gain):
    n = L.shape[0] - 1; o = np.empty_like(c); f = n / (hi - lo); mn = 2. ** lo; p = np.zeros(3); q = np.zeros(3, np.int64)
    for y in range(c.shape[0]):
        for x in range(c.shape[1]):
            for k in range(3): v = min(max((np.log2(max(c[y, x, k] * gain, mn)) - lo) * f, 0.), n - 1e-3); q[k] = int(v); p[k] = v - q[k]
            i, j, k = q; a, b, d = p
            for e in range(3): o[y, x, e] = (((L[i, j, k, e] * (1 - a) + L[i + 1, j, k, e] * a) * (1 - b) + (L[i, j + 1, k, e] * (1 - a) + L[i + 1, j + 1, k, e] * a) * b) * (1 - d) + ((L[i, j, k + 1, e] * (1 - a) + L[i + 1, j, k + 1, e] * a) * (1 - b) + (L[i, j + 1, k + 1, e] * (1 - a) + L[i + 1, j + 1, k + 1, e] * a) * b) * d)
    return o


GRAIN = [cv2.GaussianBlur(np.random.default_rng(90 + k).normal(size=(H, W)).astype(np.float32), (0, 0), .62) for k in range(4)]; GRAIN = [(a / a.std())[..., None] for a in GRAIN]; WB = np.array([1.065, 1.0, .905], np.float32); EXPO = lambda i: .42 + (.16 if SHOT[i] in (0, 1) else 0.)
def finish(d, i):
    k = float(LID[i])
    if k > .995: return lids(np.zeros((H, W, 3), np.float32), 1.) * 0 + .004, 0
    c, z, n = temporal(d, i); sh = cv2.GaussianBlur(c, (0, 0), 1.1); c = np.maximum(c + .45 * (c - sh), 0); c = motes(c.astype(np.float32), z, i); c = glare(c.astype(np.float32), i, z); c = lids(c, k) * VIG * WB
    for ch, s in ((0, .99945), (2, 1.00055)): c[..., ch] = cv2.warpAffine(c[..., ch], np.float32([[s, 0, (1 - s) * W / 2], [0, s, (1 - s) * H / 2]]), (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
    x = agx(np.ascontiguousarray(c.astype(np.float32)), _l['lut'].astype(np.float32), float(_l['lo']), float(_l['hi']), 2. ** EXPO(i)); l = (x @ np.array([.2126, .7152, .0722], np.float32))[..., None]; x = l + (x - l) * 1.16; x = x + (np.array([.014, .004, -.014], np.float32) * ss(.35, .95, l) + np.array([-.006, .000, .008], np.float32) * (1 - ss(0, .40, l))).astype(np.float32)
    g = np.random.default_rng(i); a = GRAIN[i % 4][::g.choice([1, -1]), ::g.choice([1, -1])]; a = np.roll(a, (int(g.integers(H)), int(g.integers(W))), (0, 1)); return x + a * (.004 + .012 * np.sqrt(np.clip(l, 0, 1)) * (1 - .75 * np.clip(l, 0, 1))), n


def job(a):
    d, out, i = a; cv2.setNumThreads(1)
    if LID[i] <= .995 and not os.path.exists(f'{d}/f{i:04d}.exr'): return i, None
    x, n = finish(d, i); cv2.imwrite(f'{out}/p{i:04d}.png', (np.clip(x, 0, 1) * 255 + .5).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 2]); return i, n


if __name__ == '__main__':
    from multiprocessing import get_context
    a = sys.argv[1:]; lo, hi, st = map(int, a[2:5]) if len(a) > 4 else (0, NF - 1, 1); pr = int(a[5]) if len(a) > 5 else 4; os.makedirs(a[1], exist_ok=True); ids = list(range(lo, hi + 1, st)); miss = []
    with get_context('spawn').Pool(pr) as P:
        for n, (i, q) in enumerate(P.imap(job, [(a[0], a[1], i) for i in ids], chunksize=max(1, min(16, len(ids) // pr)))):
            if q is None: miss.append(i)
            if n % 100 == 99: print(n + 1, '/', len(ids), flush=True)
    print('done', len(ids) - len(miss), 'missing', len(miss), miss[:20])
