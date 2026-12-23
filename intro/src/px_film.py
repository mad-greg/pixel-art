"""python px_film.py GBUFDIR ISODIR OUTDIR [step] [processes]
Puts the pixel version together: flight over the living diorama, blink, first-person passage, whip along the skipped road, blink ... The diorama's own
frames get the same treatment as the ride: whole pixels enlarged three times, then smeared along the camera's motion while the rider stays sharp."""
import json, os, sys
import cv2, numba as nb, numpy as np
import px_iso as I
import px_shade as X
from common import *

P = json.load(open(f'{BUILD}/iso_path.json')); IW_, IH_ = 960, 560; MX, MY = (IW_ - 640) // 2, (IH_ - 360) // 2; ORDER = [('intro', None), (None, 0), ('w1', None), (None, 1), ('w2', None), (None, 2), ('w3', None), (None, 3), ('w4', None), (None, 4), ('outro', None)]
def timeline():
    """List of ('iso', index) and ('ride', frame) in film order."""
    o = []
    for c, k in ORDER: o += [('iso', j) for j, q in enumerate(P) if q['cut'] == c] if c else [('ride', j) for j in range(X.START[k], X.START[k + 1])]
    return o


@nb.njit(fastmath=True, cache=True)
def pan(img, ux, uy, zr, S, out, most=56.):
    """img: 1080p picture with a margin. Every point moves by (ux, uy) plus a zoom about the middle during one frame."""
    H, W, _ = out.shape; OY, OX = (img.shape[0] - H) // 2, (img.shape[1] - W) // 2
    for y in range(H):
        for x in range(W):
            vx, vy = (ux + zr * (x - W / 2)) * S, (uy + zr * (y - H / 2)) * S; n = int(min(max(np.sqrt(vx * vx + vy * vy) / 3., 1.), most)); a = b = c = 0.
            for i in range(n):
                t = (i + .5) / n - .5; p, q = min(max(int(x + OX + vx * t), 0), img.shape[1] - 1), min(max(int(y + OY + vy * t), 0), img.shape[0] - 1); a += img[q, p, 0]; b += img[q, p, 1]; c += img[q, p, 2]
            out[y, x, 0] = a / n; out[y, x, 1] = b / n; out[y, x, 2] = c / n


def rider(d, j):
    """The rider's sprite as (colour, cover), hidden where the painted world stands in front."""
    f = P[j]; c = cv2.imread(f'{d}/c{j:04d}.png', -1).astype(np.float32); a = c[..., 3:] / 255
    if f['d'] is not None and a.any():
        y, x = np.nonzero(a[..., 0] > 0); wx, wy = (x - IW_ / 2) / f['sc'] + f['cx'], (y - IH_ / 2) / f['sc'] + f['cy']; D = I.depth(); a[y, x, 0] *= D[np.clip(wy / 4, 0, D.shape[0] - 1).astype(int), np.clip(wx / 4, 0, D.shape[1] - 1).astype(int)] > f['d'] - 1.6
    return c[..., 2::-1], a


def iso(d, j):
    f = P[j]; g = P[j + 1] if j + 1 < len(P) and P[j + 1]['cut'] == f['cut'] else P[j - 1]; sg = 1. if g is not P[j - 1] else -1.; w = cv2.imread(f'{d}/w{j:04d}.png')[..., ::-1]; big = lambda a: cv2.resize(a, None, fx=3, fy=3, interpolation=cv2.INTER_NEAREST).astype(np.float32); W = (big(w) / 255) ** 2.2; ux, uy = -(g['cx'] - f['cx']) * f['sc'] * 3 * sg, -(g['cy'] - f['cy']) * f['sc'] * 3 * sg; zr = np.log(g['sc'] / f['sc']) * sg; o = np.empty((1080, 1920, 3), np.float32); pan(W * (1 + .6 * (W.min(-1, keepdims=True) > .72)), ux, uy, zr, .62, o)
    c, a = rider(d, j); rx, ry = -(f['x'] - (g['x'] if 1 else 0)) * f['sc'] * 3 * sg, (g['y'] - f['y']) * f['sc'] * 3 * sg; crop = lambda q: q[MY * 3:MY * 3 + 1080, MX * 3:MX * 3 + 1920]; C, A = (big(c) / 255) ** 2.2, big(a)[..., None] if big(a).ndim == 2 else big(a); fast = min(1., max(0., f['v'] - 14) / 90)
    if fast > 0:                                           # afterimages strung out behind the rider
        for k in range(9, 0, -1): M = np.float32([[1, 0, -rx * k * .085], [0, 1, -ry * k * .085]]); sh = lambda q: cv2.warpAffine(q, M, (q.shape[1], q.shape[0]), flags=cv2.INTER_NEAREST); aa = crop(sh(A)); aa = (aa if aa.ndim == 3 else aa[..., None]) * .42 * fast * (1 - k / 10); o = o * (1 - aa) + crop(sh(C)) * aa
    A = crop(A); o = o * (1 - A) + crop(C) * A; q = cv2.resize(np.maximum(o - .62, 0), (480, 270), interpolation=cv2.INTER_AREA); o = (o + cv2.resize(.20 * cv2.GaussianBlur(q, (0, 0), 5) + .15 * cv2.GaussianBlur(q, (0, 0), 24), (1920, 1080))) * X.VIG; n = len([1 for p in P if p['cut'] == f['cut']]); i = j - next(k for k, p in enumerate(P) if p['cut'] == f['cut'])
    if f['cut'] == 'intro': o *= ss(0, 14, i + 1) * (1 - ss(n - 5, n, i + 1))
    elif f['cut'] == 'outro': o *= ss(-2, 5, i) * (1 - ss(n - 26, n - 2, i))
    else: o *= ss(-2, 4, i) * (1 - .9 * ss(n - 4, n, i + 1))
    return np.clip(o, 0, 1) ** (1 / 2.2) * 255


def job(a):
    g, d, out, n, (k, i) = a; cv2.setNumThreads(1); p = f'{out}/x{n:04d}.png'
    if os.path.exists(p): return n, 1
    if (k == 'ride' and X.LID[i] <= .995 and not os.path.exists(f'{g}/g{i:04d}.npz')) or (k == 'iso' and not os.path.exists(f'{d}/c{i:04d}.png')): return n, None
    x = X.finish(g, i) if k == 'ride' else iso(d, i); cv2.imwrite(p + '.part.png', np.clip(x + .5, 0, 255).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 2]); os.replace(p + '.part.png', p); return n, 1


if __name__ == '__main__':
    from multiprocessing import get_context
    a = sys.argv[1:]; st, pr = int(a[3]) if len(a) > 3 else 1, int(a[4]) if len(a) > 4 else 4; os.makedirs(a[2], exist_ok=True); L = list(enumerate(timeline())); L = [q for q in L if q[0] % st == 0]; miss = []; k = {}
    for q in L: k.setdefault(q[1][0], q)
    [job((*a[:3], *q)) for q in k.values()]
    with get_context('spawn').Pool(pr) as Q:
        for n, (i, q) in enumerate(Q.imap_unordered(job, [(*a[:3], *q) for q in L])):
            if q is None: miss.append(i)
            if n % 100 == 99: print(n + 1, '/', len(L), flush=True)
    print('done', len(L) - len(miss), 'missing', len(miss), miss[:20])
