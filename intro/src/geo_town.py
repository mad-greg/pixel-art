"""Terrain, road ribbons, the viaduct and the houses: swisstopo shells, dressed with modelled windows, shutters, doors and balconies."""
import pickle, sys
import numpy as np
from collections import defaultdict
from scipy.ndimage import binary_closing, binary_opening, gaussian_filter1d, label
from scipy.spatial import cKDTree
from shapely.geometry import Point, Polygon, box as rect
from shapely.ops import unary_union
from common import *

d = np.load(f'{GEO}/rasters.npz'); dtm, foot, lake = d['dtm'], d['foot'], d['lake']; T = Raster(dtm); GR = Raster(d['grass'])
C, S, Z, N, HW = (d['r_' + k] for k in ('C', 'S', 'Z', 'N', 'half')); s0, s1 = d['r_bridge']; KT = cKDTree(C)
side = pickle.load(open(f'{GEO}/side.pkl', 'rb')); bld = pickle.load(open(f'{DATA}/bld.pkl', 'rb')); OUT = {}
Zup = np.array([0, 0, 1.])


# ---------------------------------------------------------------- terrain
def terrain():
    H, W = dtm.shape; k = 4; xs = X0 + (np.arange(W) + .5) * RES; ys = Y1 - (np.arange(H) + .5) * RES
    bx, by = xs[k // 2::k], ys[k // 2::k]; gx, gy = np.meshgrid(bx, by); dist = KT.query(np.stack([gx, gy], -1).reshape(-1, 2))[0].reshape(gx.shape)
    X, Y = np.meshgrid(xs[::k], ys[::k]); zz = dtm[::k, ::k] - .30 * (1 - ss(38, 46, KT.query(np.stack([X, Y], -1).reshape(-1, 2))[0].reshape(X.shape)))
    zz = np.where(lake[::k, ::k], zz - 2, zz); h, w = X.shape; i, j = np.mgrid[0:h - 1, 0:w - 1]; q = i * w + j; f = np.stack([q, q + w, q + w + 1, q + 1], -1)
    keep = dist[:h - 1, :w - 1] > 36; f = f[keep]; v = np.stack([X, Y, zz], -1).reshape(-1, 3); emit('ground_mid', v, f)
    near = np.repeat(np.repeat(dist < 42, k, 0), k, 1)[:H, :W]; near[:, -1] = near[-1] = False; r, c = np.nonzero(near); id = np.arange(H * W).reshape(H, W); f = np.stack([id[r, c], id[r + 1, c], id[r + 1, c + 1], id[r, c + 1]], -1)
    X, Y = np.meshgrid(xs, ys); v = np.stack([X, Y, np.where(lake, dtm - 2, dtm)], -1).reshape(-1, 3); q, i = KT.query(v[:, :2]); t = ((v[:, :2] - C[i]) * N[i]).sum(1)
    v[:, 2] = np.where((q < 12) & (t > -HW[i] - 1.1) & (t < HW[i] + 1.95), np.minimum(v[:, 2], Z[i] - .12), v[:, 2]); emit('ground_near', v, f)          # nothing grows through the road where the bridge begins


def emit(name, v, f, **a):
    u = np.unique(f); r = np.zeros(len(v), np.int64); r[u] = np.arange(len(u)); v = v[u]; m = Mesh()
    m.add(v, r[f], np.stack([(v[:, 0] - X0) / (X1 - X0), (v[:, 1] - Y0) / (Y1 - Y0)], 1), g=GR(v[:, 0], v[:, 1])); OUT.update(m.out(name)); print(name, len(f))


# ---------------------------------------------------------------- roads
def ribbon(m, P, z, nrm, s, cols, part, scale=None):
    """cols: list of (offset [n], height [n]); part: surface kind of every strip between two columns."""
    n = len(P); k = len(cols); V = np.stack([np.concatenate([P + nrm * o[:, None], (z + h)[:, None]], 1) for o, h in cols], 1); uv = np.stack([np.stack([o, s], 1) for o, h in cols], 1)
    for a in range(k - 1):
        v = V[:, a:a + 2].reshape(-1, 3); i = np.arange(n - 1) * 2; m.add(v, np.stack([i, i + 1, i + 3, i + 2], -1), uv[:, a:a + 2].reshape(-1, 2), part=np.full(len(v), float(part[a])))


def roads():
    m = Mesh(); n = len(S); one = np.ones(n); R, L = one.copy(), one.copy()
    for p, zz, hw, k in side:                             # the kerb drops where another road joins
        if k == 15: continue
        dd, i = KT.query(p); t = ((p - C[i]) * N[i]).sum(1)
        for sgn, a in ((1, R), (-1, L)):
            hit = i[(dd < HW[i] + 2.5) & (dd > HW[i] - .5) & (t * sgn > 0)]
            for q in S[hit]: a[:] = np.minimum(a, ss(hw + 1.2, hw + 3.2, abs(S - q)))
    for q in ZEBRA: R[:] = np.minimum(R, ss(2, 3.2, abs(S - q))); L[:] = np.minimum(L, ss(2, 3.2, abs(S - q)))
    quay = ss(1412, 1418, S); R = np.minimum(R, 1 - quay); L = np.minimum(L, 1 - quay)
    hR, hL = .025 + .095 * R, .025 + .095 * L; w = HW; z = Z
    cols = [(-w - 1.15, -.5 * one), (-w - 1.1, hL + .01), (-w - .16, hL), (-w - .02, hL), (-w, 0 * one), (-w * .5, .035 * one), (0 * one, .05 * one), (w * .5, .035 * one), (w, 0 * one), (w + .02, hR), (w + .16, hR), (w + 1.95, hR + .03), (w + 2.0, -.5 * one)]
    ribbon(m, C, z, N, S, cols, [2, 2, 1, 1, 0, 0, 0, 0, 1, 1, 2, 2]); np.savez(f'{GEO}/kerb.npz', hR=hR, hL=hL)
    for p, zz, hw, k in side:
        dd, i = KT.query(p); keep = ~((dd < 16) & (S[i] > 1408)); lo, hi = (np.nonzero(keep)[0][[0, -1]] if keep.any() else (0, 0)); p, zz = p[lo:hi + 1], zz[lo:hi + 1]                  # the quay is one open square
        if len(p) < 4 or (~keep[lo:hi + 1]).any(): continue
        g = np.gradient(p, axis=0); nn = unit(np.stack([g[:, 1], -g[:, 0]], 1)); dd, i = KT.query(p); s = np.arange(len(p)) * 1.; o = np.ones(len(p)); inb = (S[i] > s0 - 2) & (S[i] < s1 + 2)
        lip = HW[i] + np.where(((p - C[i]) * N[i]).sum(1) > 0, 1.9, 1.05); zz = np.where(inb, zz, np.where(dd < lip + 3, zz + (Z[i] + .03 - zz) * (1 - ss(lip, lip + 3, dd)), zz) - .16 * (1 - ss(lip - .5, lip, dd))) - .004; w = hw * o; pt = 3 if k == 15 else 0
        ribbon(m, p, zz, nn, s + 1000 * (hash(k) % 7 + 2), [(-w - .35, -.45 * o), (-w - .3, .02 * o), (-w, .0 * o), (0 * o, .03 * o), (w, 0 * o), (w + .3, .02 * o), (w + .35, -.45 * o)], [pt] * 6)
    o = m.out('road'); f = o['road_f']; k = o['road_a_part'][f[:, 0]] < .5
    for nme, q in (('asphalt', k), ('paving', ~k)): OUT.update({f'{nme}_v': o['road_v'], f'{nme}_f': f[q], f'{nme}_uv': o['road_uv'], f'{nme}_a_part': o['road_a_part']})
    print('road', m.n)


def edges():
    """Beside the pavement: a rubble wall where the hillside stands above the road, a steel rail where it falls away."""
    m, rail = Mesh(), Mesh()
    for sg, e in ((1, HW + 2.12), (-1, HW + 1.28)):
        p = C + N * (sg * e)[:, None]; far = np.max([T(*(C + N * (sg * (e + o))[:, None]).T) for o in (1.6, 2.4, 3.2)], 0) - Z; out_ = np.min([T(*(C + N * (sg * (e + o))[:, None]).T) for o in (1.8, 2.6, 3.4)], 0) - Z; free = ((S < s0 - 1) | (S > s1 + 1)) & (S < 1410)
        for q, zz, hw, k in side:                         # leave the mouths of side roads open
            if k == 15: continue
            dd, i = KT.query(q); t = ((q - C[i]) * N[i]).sum(1) * sg; hit = i[(dd < HW[i] + 5) & (dd > HW[i] - .5) & (t > 0)]
            for x in np.unique(np.round(S[hit])): free &= abs(S - x) > hw + 1.0
        fb = np.array([foot_at(x, y) for x, y in C + N * (sg * (e + .7))[:, None]]); free &= ~fb
        for kind, on, h in (('wall', (far > .75) & free, np.clip(far + .35, .9, 3.2)), ('rail', (out_ < -1.0) & free, None)):
            on = binary_closing(on, iterations=6) & free; on = binary_opening(on, iterations=8); lab, n = label(on)
            for a in range(1, n + 1):
                k = np.nonzero(lab == a)[0]; P, z, nn, s = p[k], Z[k], N[k] * sg, S[k]
                if kind == 'wall':
                    hh = gaussian_filter1d(h[k], 5, mode='nearest'); o = np.ones(len(k)); cols = [(0 * o, -.4 * o), (.05 * o, hh), (-.04 * o, hh), (-.04 * o, hh + .09), (.36 * o, hh + .09), (.36 * o, -.4 * o)]; cols = cols if sg > 0 else cols; ribbon(m, P, z, nn, s, cols, [5, 4, 4, 4, 5])
                    for b in (0, -1): v = np.array([[*(P[b] + nn[b] * x), z[b] + y] for x, y in ((0, -.4), (.05, hh[b] + .09), (.36, hh[b] + .09), (.36, -.4))]); m.add(v, [[0, 1, 2, 3]], v[:, :2], part=np.full(4, 5.))
                else:
                    for y, r in ((1.12, .026), (.65, .018)): rail.add(*tube(np.c_[P, z + y][::2], r, 6))
                    for b in range(0, len(k), 4): rail.add(*tube(np.array([[*P[b], z[b] - .1], [*P[b], z[b] + 1.12]]), .022, 5))
    OUT.update(m.out('edge')); OUT.update(rail.out('edgerail')); print('edge walls', m.n, 'rails', rail.n)


def underside(F, n):
    """A roof is a thin solid: a facet with another one lying 5 to 80 cm above it is its lower skin."""
    c = F.mean(1); a, b, d_ = F[:, 0, :2], F[:, 1, :2], F[:, 2, :2]; cr = lambda u, v: u[..., 0] * v[..., 1] - u[..., 1] * v[..., 0]; p = c[:, None, :2]
    s1_, s2_, s3_ = cr(b - a, p - a), cr(d_ - b, p - b), cr(a - d_, p - d_); inside = ((s1_ >= 0) & (s2_ >= 0) & (s3_ >= 0)) | ((s1_ <= 0) & (s2_ <= 0) & (s3_ <= 0)); nz = np.where(n[:, 2] > .15, n[:, 2], 1e9)
    h = F[None, :, 0, 2] - ((p - a) * n[None, :, :2]).sum(-1) / nz - c[:, None, 2]; return (inside & (h > .05) & (h < .8) & (nz < 2)[None]).any(1)


def foot_at(x, y): r, c = int((Y1 - y) / RES), int((x - X0) / RES); return bool(foot[r, c]) if 0 <= r < foot.shape[0] and 0 <= c < foot.shape[1] else False


def bridge():
    m, rail = Mesh(), Mesh(); k = (S > s0 - 1) & (S < s1 + 1); P, z, n, s, w = C[k], Z[k], N[k], S[k], HW[k]; o = np.ones(len(P)); deck = np.minimum(z - T(P[:, 0], P[:, 1]) - .1, 1.05).clip(.3)
    R, L = w + 2.0, w + 1.15
    for sg, e in ((1, R), (-1, L)):                       # low concrete parapet carrying a steel rail
        cols = [(sg * (e - .02), -.1 * o), (sg * (e - .02), .52 * o), (sg * (e + .26), .52 * o), (sg * (e + .30), -deck * .55), (sg * (e - .7), -deck)]
        if sg < 0: cols = cols[::-1]
        ribbon(m, P, z, n, s, cols, [4] * 4); q = P + n * (sg * (e + .12))[:, None]
        for h, r in ((1.08, .028), (.82, .014), (.67, .014)):
            v, f, uv = tube(np.c_[q, z + h][::2], r, 6); rail.add(v, f, uv)
        for i in range(0, len(P), 5):
            v, f, uv = tube(np.array([[*q[i], z[i] + .5], [*q[i], z[i] + 1.08]]), .02, 5); rail.add(v, f, uv)
    ribbon(m, P, z, n, s, [(-L + .7, -deck), (R - .7, -deck)][::-1], [4])
    for a in np.arange(s0 + 8, s1 - 6, 13.):
        i = np.argmin(abs(s - a)); g = T(*P[i])
        if z[i] - g < 2 or 1128 < a < 1168 and False: continue
        for t in (-2., 2.4):
            q = P[i] + n[i] * t; v, f, uv = tube(np.array([[*q, g - .5], [*q, z[i] - deck[i] + .1]]), .38, 14); m.add(v, f, uv, part=np.full(len(v), 4.))
    OUT.update(m.out('viaduct')); OUT.update(rail.out('rail')); print('viaduct', m.n)


# ---------------------------------------------------------------- houses
WALLS = np.array([[.78, .75, .68], [.80, .79, .76], [.76, .66, .48], [.74, .70, .60], [.62, .60, .57], [.80, .72, .55], [.72, .55, .42], [.70, .72, .70], [.82, .80, .72], [.66, .58, .47]])
SHUT = np.array([[.035, .085, .05], [.16, .03, .025], [.10, .13, .15], [.10, .055, .03], [.03, .06, .10], [.25, .24, .22]])


def houses():
    wall, roof, trim, glass, shut = Mesh(), Mesh(), Mesh(), Mesh(), Mesh(); ortho = __import__('cv2').imread(f'{GEO}/ground.png')[..., ::-1]; O = Raster(ortho.astype(np.float32), .2); nw = nb = 0; info = []
    for bi, b in enumerate(bld.values()):
        if b['art'] == 'Unterirdisches Gebaeude' or 'Wall' not in b: continue
        W = np.array([f[0][:3] for f in b['Wall']]); Rf = np.array([f[0][:3] for f in b.get('Roof_solid', b.get('Roof', [])) if len(f[0]) >= 3]); c = W.reshape(-1, 3).mean(0); rng = np.random.default_rng(int(abs(c[0] * 31 + c[1] * 17)) % 99991)
        dist, ir = KT.query(c[:2]); church = b['art'].startswith('Sakral'); size = np.ptp(W.reshape(-1, 3), 0); base = T(c[0], c[1]); top = Rf[..., 2].max() if len(Rf) else size[2]
        col = WALLS[rng.integers(len(WALLS))] * rng.uniform(.9, 1.04); col = np.array([.83, .81, .75]) if church else col
        if b['art'] == 'Hochkamin': col = np.array([.38, .15, .09])
        # walls, grouped into planes
        n = np.cross(W[:, 1] - W[:, 0], W[:, 2] - W[:, 0]); ar = np.linalg.norm(n, axis=1); ok = ar > 1e-3; W, n, ar = W[ok], n[ok] / ar[ok, None], ar[ok]; vert = abs(n[:, 2]) < .2
        fp = unary_union([Polygon(q[0][:, :2]).buffer(.02) for q in b.get('Floor', []) if Polygon(q[0][:, :2]).area > 1e-3]); mid = W.mean(1)[:, :2]; hn = unit(n[:, :2]); inward = np.array([fp.contains(Point(p + h * .3)) for p, h in zip(mid, hn)]) & vert; n[inward] *= -1; W[inward] = W[inward][:, ::-1]      # the shells are not wound consistently
        n2 = n.copy(); n2[:, 2] = 0; n2 = unit(n2); u = np.stack([-n2[:, 1], n2[:, 0], 0 * n2[:, 0]], 1); uv = np.stack([np.einsum('nij,nj->ni', W, u), W[..., 2] - base], -1); fl = np.arange(len(W) * 3).reshape(-1, 3); far = float(dist > 95)
        wall.add(W.reshape(-1, 3), np.c_[fl, fl[:, 0]], uv.reshape(-1, 2), col=np.tile(col, (len(W) * 3, 1)), far=np.full(len(W) * 3, far), seed=np.full(len(W) * 3, rng.random()))
        # roof
        flat = True
        if len(Rf):
            rn = np.cross(Rf[:, 1] - Rf[:, 0], Rf[:, 2] - Rf[:, 0]); ra = np.linalg.norm(rn, axis=1); ok = ra > 1e-4; Rf, rn, ra = Rf[ok], rn[ok] / ra[ok, None], ra[ok]; rn = np.where(rn[:, 2:] < 0, -rn, rn); up = (rn[:, 2] > .15) & ~underside(Rf, rn); flat = bool((ra * up * (rn[:, 2] > .97)).sum() > .5 * (ra * up).sum()); q = Rf.mean(1)[up]
            ct = np.average(O(q[:, 0], q[:, 1]), axis=0, weights=ra[up]) / 255 if up.any() else np.array([.4, .3, .25]); ct = np.asarray(ct) ** 2.2; l = ct.mean(); ct = l + (ct - l) * (1.0 if flat else 2.6); ct = np.clip(ct * (.8 if flat else .75), .015, .6)
            if not flat: ct = ct * .4 + np.array([[.25, .095, .048], [.19, .085, .05], [.31, .115, .05], [.12, .070, .05]])[rng.integers(4)] * .6
            h = rn.copy(); h[:, 2] = 0; hl = np.linalg.norm(h, axis=1); h = np.where(hl[:, None] > .03, h / (hl[:, None] + 1e-9), [1., 0, 0]); a = np.stack([-h[:, 1], h[:, 0], 0 * h[:, 0]], 1); dn = np.cross(a, rn)
            ruv = np.stack([np.einsum('nij,nj->ni', Rf, a), np.einsum('nij,nj->ni', Rf, dn)], -1); kind = np.where(up, np.where(rn[:, 2] > .97, 1., 0.), 2.); fl = np.arange(len(Rf) * 3).reshape(-1, 3)
            roof.add(Rf.reshape(-1, 3), np.c_[fl, fl[:, 0]], ruv.reshape(-1, 2), col=np.tile(ct, (len(Rf) * 3, 1)), kind=np.repeat(kind, 3), pat=np.full(len(Rf) * 3, float(np.hypot(c[0] - 123, c[1] - 336) < 9 and not flat)))
        if dist > 95 or not vert.any() or b['art'] in ('Lagertank', 'Hochkamin', 'Flugdach', 'Offenes Gebaeude', 'Mauer gross') or size[:2].max() < 5 or top - base < 3.2: continue
        nb += 1; modern = flat or rng.random() < .25; sh = SHUT[rng.integers(len(SHUT))]; has_sh = not modern and rng.random() < .85; fr = np.array([.75, .74, .71]) if not modern else np.array([[.10, .10, .11], [.6, .6, .6], [.22, .15, .10]])[rng.integers(3)]
        grp = defaultdict(list)
        pl = []
        for i in np.nonzero(vert)[0][np.argsort(-ar[vert])]:
            o = W[i].mean(0) @ n2[i]; k = next((k for k, (m, q) in enumerate(pl) if m @ n2[i] > .996 and abs(o - q) < .22), None)
            if k is None: k = len(pl); pl.append((n2[i], o))
            grp[k].append(i)
        big = max((sum(ar[i] for i in g), k) for k, g in grp.items())[1]; pitch = rng.uniform(2.5, 3.3) if not modern else rng.uniform(3., 4.2); ww = rng.uniform(.95, 1.2) if not modern else rng.uniform(1.4, 2.4); wh = 1.35 if not modern else rng.choice([1.5, 2.1]); door = None
        for k, g in grp.items():
            nn, uu = n2[g[0]], u[g[0]]; polys = []
            for i in g:
                p = Polygon(np.stack([W[i] @ uu, W[i][:, 2]], 1))
                if p.area > 1e-4: polys.append(p.buffer(.01))
            if not polys: continue
            geo = unary_union(polys)
            for pg in getattr(geo, 'geoms', [geo]):
                a0, z0, a1, z1 = pg.bounds
                if a1 - a0 < 2.2 or z1 - z0 < 2.2: continue
                off = W[g[0], 0] @ nn; q = np.linspace(a0, a1, 6); gp = uu[None] * q[:, None] + nn * (off + .6); gz = T(gp[:, 0], gp[:, 1]); g0 = max(gz.max() - .4, gz.mean())
                if z1 - g0 < 2.3: continue
                at = lambda x, y, o=0.: uu * x + Zup * y + nn * (off + o); cnt = max(1, int((a1 - a0 - .8) / pitch)); step = (a1 - a0) / cnt; safe = pg.buffer(-.18)
                if church:
                    for x in np.arange(a0 + 2.2, a1 - 1.5, 4.2):
                        h = min(4.2, (z1 - g0) * .5); y = g0 + 1.9
                        if safe.contains(rect(x - .6, y, x + .6, y + h)): arch(trim, glass, at, uu, nn, x, y, 1.1, h); nw += 1
                    continue
                front = (nn[:2] @ (C[ir] - c[:2])) > .5 * np.linalg.norm(C[ir] - c[:2]); levels = int((z1 - g0) // 2.75) + 1
                for lv in range(levels):
                    y = g0 + .95 + 2.75 * lv - (0 if wh < 2 else .6); bal = modern and lv > 0 and k == big and rng.random() < .8 and size[2] > 7; bl = []
                    for j in range(cnt):
                        x = a0 + step * (j + .5); w = min(ww, step - .5)
                        if rng.random() < .10 or w < .5: continue
                        if lv == 0 and front and door is None and cnt > 1 and j == cnt // 2:
                            if safe.buffer(.18).contains(rect(x - .55, y - .5, x + .55, y + 1.1)): door = 1; slab(trim, at(x, g0, .0), uu, Zup, nn, (-.62, -.2, .0), (.62, 2.2, .07), np.array([.55, .53, .5])); slab(shut, at(x, g0, .0), uu, Zup, nn, (-.5, -.2, .05), (.5, 2.08, .10), sh * .8 + .01, 1); slab(trim, at(x, g0, 0), uu, Zup, nn, (-1.0, 2.4, 0), (1.0, 2.5, 1.0), np.array([.25, .24, .23])); continue
                        y2 = y; h = wh
                        if lv == 0: h = min(wh, 1.4); y2 = g0 + 1.0
                        r = rect(x - w / 2, y2, x + w / 2, y2 + h)
                        if not safe.contains(r):
                            if lv > 0 and safe.contains(rect(x - .4, y2 + .1, x + .4, y2 + .95)): w, h, y2 = .8, .85, y2 + .1
                            else: continue
                        window(trim, glass, shut, at, uu, nn, x, y2, w, h, fr, sh, has_sh and h > 1 and step - w > w * .9, modern, rng); nw += 1; bl.append(x)
                    if bal and len(bl) >= 2:
                        lo, hi = max(a0 + .3, bl[0] - ww), min(a1 - .3, bl[-1] + ww); slab(trim, at(0, y2 - .35, 0), uu, Zup, nn, (lo, 0, 0), (hi, .2, 1.5), np.array([.55, .54, .52]))
                        kind = rng.random()
                        if kind < .5: slab(shut, at(0, y2 - .15, 1.42), uu, Zup, nn, (lo, 0, 0), (hi, .95, .04), np.array([.45, .46, .47]) if kind < .3 else sh, 1)
                        else:
                            slab(trim, at(0, y2 + .82, 1.42), uu, Zup, nn, (lo, 0, 0), (hi, .05, .05), np.array([.2, .2, .2]))
                            for xx in np.arange(lo, hi, .14): slab(trim, at(xx, y2 - .15, 1.43), uu, Zup, nn, (0, 0, 0), (.015, .98, .015), np.array([.2, .2, .2]))
        if b['art'] == 'Sakraler Turm' and dist < 60: info.append(np.r_[c, top])
    # clock faces on the church tower
    for nme, m in (('wall', wall), ('roof', roof), ('trim', trim), ('glass', glass), ('shut', shut)): OUT.update(m.out(nme)); print(nme, m.n)
    print('dressed houses', nb, 'windows', nw, 'towers', np.round(info, 1).tolist())


def slab(m, o, ax, ay, az, lo, hi, col, lv=0): m.add(box(o, ax, ay, az, lo, hi), BOX_F, np.array([[0, 0], [1, 0], [1, 1], [0, 1]] * 2) * [hi[0] - lo[0], hi[1] - lo[1]], col=np.tile(col, (8, 1)), lv=np.full(8, float(lv)))


def window(trim, glass, shut, at, uu, nn, x, y, w, h, fr, sh, has_sh, modern, rng):
    o = at(x, y); f = .055; W = w / 2; st = np.array([.62, .60, .56])
    v = box(o, uu, Zup, nn, (-W, 0, -.05), (W, h, .012)); glass.add(v[4:], [[0, 1, 2, 3]], [[0, 0], [w, 0], [w, h], [0, h]], r=np.full(4, rng.random()))
    for lo, hi in (((-W - f, -f, 0), (-W + .03, h + f, .06)), ((W - .03, -f, 0), (W + f, h + f, .06)), ((-W, h - .03, 0), (W, h + f, .06)), ((-W, -f, 0), (W, .04, .06))): slab(trim, o, uu, Zup, nn, lo, hi, st if not modern else fr)
    for q in ((0,) if w < 1.5 else (-W / 3, W / 3)): slab(trim, o, uu, Zup, nn, (q - .035, 0, 0), (q + .035, h, .03), fr)
    if not modern and h > 1: slab(trim, o, uu, Zup, nn, (-W, h * .62 - .015, 0), (W, h * .62 + .015, .025), fr)
    slab(trim, o, uu, Zup, nn, (-W - .1, -.12, 0), (W + .1, -.05, .13), st)
    if has_sh:
        for q in (-W - .06 - W, W + .06): slab(shut, o, uu, Zup, nn, (q, -.03, .01), (q + W, h + .03, .05), sh, 1)
        if rng.random() < .35: slab(shut, o, uu, Zup, nn, (-W, -.17 + .1, .10), (W, .12, .28), np.array([.24, .10, .05]), 0)


def arch(trim, glass, at, uu, nn, x, y, w, h):
    a = np.linspace(0, np.pi, 13); W = w / 2; pts = np.r_[[[-W, 0]], np.c_[-np.cos(a) * W, h - W + np.sin(a) * W], [[W, 0]]]; o = at(x, y); v = o + pts[:, :1] * uu + pts[:, 1:] * Zup + nn * .015
    n = len(v); c = v.mean(0); vv = np.r_[v, [c]]; i = np.arange(n); glass.add(vv, np.stack([np.full(n, n), (i + 1) % n, i, np.full(n, n)], -1)[:, [0, 2, 1, 3]], np.r_[pts, [pts.mean(0)]], r=np.full(n + 1, .3))
    t, f, uv = tube(np.r_[v, v[:1]] + nn * .02, .07, 6); trim.add(t, f, uv, col=np.tile([.55, .52, .46], (len(t), 1)), lv=np.zeros(len(t)))


ZEBRA = [31., 478., 861., 893., 1391., 1397.]
if __name__ == '__main__':
    terrain(); roads(); edges(); bridge(); houses(); np.savez(f'{GEO}/town.npz', zebra=np.array(ZEBRA), **OUT)
