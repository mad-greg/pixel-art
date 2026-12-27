"""Bridges as real 3-D structures: the street simply continues across them with the same kerbs, sidewalks and lines.

Deck heights come from the laser-scanned surface model. Low ramp ends stand on masonry walls, high spans on slim
round columns that keep clear of roads and tracks below.
"""

from __future__ import annotations

import math

import numpy as np
from numba import njit
from scipy import ndimage

from .config import E_MIN, N_MAX, RAW_CACHE_DIR
from .smooth_ground import road_snow, _hash, street_rgb, vnoise

(B_DECK, B_RAIL_DECK, B_PATH_DECK, B_COPING, B_FASCIA, B_WALL, B_COLUMN, B_RAILING, B_GUARD) = range(9)
NA = 9        # attributes per vertex: s, lat, hw, sw, height above ground, e, n, z below deck, mark flag


def _sample(a, e, n, res=0.5):
    return ndimage.map_coordinates(a, [(N_MAX - n) / res - 0.5, (e - E_MIN) / res - 0.5], order=1, mode="nearest")


def _robust_profile(z: np.ndarray, step: float) -> np.ndarray:
    base = ndimage.median_filter(z, int(12.0 / step) | 1, mode="nearest")
    for _ in range(8):
        w = 1.0 / (1.0 + ((z - base) / 0.25) ** 2) ** 2 + 1e-3
        base = ndimage.gaussian_filter1d(z * w, 7.0 / step, mode="nearest") / ndimage.gaussian_filter1d(w, 7.0 / step, mode="nearest")
    return base


class _Mesh:
    def __init__(self):
        self.v, self.a, self.m, self.n, self.o = [], [], [], [], []

    def quads(self, P0, P1, A0, A1, mat, obj, flip=False):
        """Strip between two polylines (k,3) with attributes (k,NA)."""
        a, b, c, d = P0[:-1], P0[1:], P1[1:], P1[:-1]
        aa, ab, ac, ad = A0[:-1], A0[1:], A1[1:], A1[:-1]
        nrm = np.cross(b - a, d - a)
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
        if flip:
            nrm = -nrm
        for (p, q, r), (ap, aq, ar) in (((a, b, c), (aa, ab, ac)), ((a, c, d), (aa, ac, ad))):
            self.v.append(np.stack([p, q, r], 1)); self.a.append(np.stack([ap, aq, ar], 1))
            self.n.append(nrm); self.m.append(np.full(len(a), mat)); self.o.append(np.full(len(a), obj))

    def arrays(self):
        if not self.v:
            return None
        return (np.concatenate(self.v).astype(np.float64), np.concatenate(self.a).astype(np.float64),
                np.concatenate(self.m).astype(np.int32), np.concatenate(self.n).astype(np.float64),
                np.concatenate(self.o).astype(np.int32))


def _column(mesh, e, n, z0, z1, r, obj):
    th = np.linspace(0, 2 * math.pi, 17)
    ring = np.stack([np.cos(th), np.sin(th)], 1)
    levels = [(z0, r), (z1 - 1.0, r), (z1 - 0.35, r * 1.35), (z1, r * 1.9)]
    for (za, ra), (zb, rb) in zip(levels[:-1], levels[1:]):
        P = []
        for z, rr in ((za, ra), (zb, rb)):
            P.append(np.column_stack([e + rr * ring[:, 0], n + rr * ring[:, 1], np.full(17, z)]))
        A = np.zeros((17, NA)); A[:, 5] = P[0][:, 0]; A[:, 6] = P[0][:, 1]; A[:, 0] = th * r
        A0, A1 = A.copy(), A.copy()
        A0[:, 4] = za - z0; A1[:, 4] = zb - z0
        mesh.quads(P[0], P[1], A0, A1, B_COLUMN, obj)


def _strip_between(strokes, sid: int, e, n, lx, ly, hw) -> tuple:
    """Width at every point of the strip to the other carriageway of the motorway, right and left; infinite where there is none."""
    out = [np.full(len(e), np.inf), np.full(len(e), np.inf)]
    for k, st in enumerate(strokes):
        if k == sid or st.rank < 9:
            continue
        d = np.hypot(st.e[None, :] - e[:, None], st.n[None, :] - n[:, None])
        i = d.argmin(1)
        side = (st.e[i] - e) * lx + (st.n[i] - n) * ly
        if np.abs(side).min() > 0.9 * d.min(1).max():
            k = int(np.median(side) > 0)
            out[k] = np.minimum(out[k], np.abs(side) - hw - st.hw[i] + 0.05)
    return out[0], out[1]


def build_bridges(scene) -> dict | None:
    sd = scene.streets
    dem = np.asarray(scene.dem, np.float32)
    raw_dem = np.load(RAW_CACHE_DIR / "scene_05m" / "dem.npy", mmap_mode="r")
    dsm = np.load(RAW_CACHE_DIR / "scene_streets" / "dsm_05m.npy", mmap_mode="r")
    mesh = _Mesh()
    info = []
    obj = last = 300000
    for group, strokes in (("street", sd.strokes), ("path", sd.path_strokes), ("rail", sd.rail_strokes)):
        for sid, st in enumerate(strokes):
            lab, cnt = ndimage.label(st.elev)
            for q in range(1, cnt + 1):
                ii = np.nonzero(lab == q)[0]
                if len(ii) < 8:
                    continue
                step = float(np.median(np.diff(st.s)))
                ext = int(45.0 / step)
                a, b = max(0, ii[0] - ext), min(len(st.e) - 1, ii[-1] + ext)
                j = np.arange(a, b + 1)
                te, tn = np.gradient(st.e)[j], np.gradient(st.n)[j]
                te, tn = ndimage.gaussian_filter1d(te, 2.0, mode="nearest"), ndimage.gaussian_filter1d(tn, 2.0, mode="nearest")
                ln = np.hypot(te, tn)
                lx, ly = -tn / ln, te / ln                                         # left of travel direction
                e, n, s = st.e[j], st.n[j], st.s[j]
                lat = np.array([-0.55, -0.3, 0.0, 0.3, 0.55])
                zs = np.stack([_sample(dsm, e + o * st.hw[j] * lx, n + o * st.hw[j] * ly) for o in lat])
                gnd = _sample(dem, e, n)
                on = (j >= ii[0]) & (j <= ii[-1])
                z = np.median(zs, 0)
                z = np.where(~on & (z - gnd > 2.6), gnd, z)
                z = _robust_profile(z, step)
                if group != "street":
                    z = np.where(on, z, np.minimum(z, gnd + 6.0))
                gap = z - gnd
                # the structure ends where the deck has come down to the terrain
                mid0, mid1 = int(np.argmax(on)), len(on) - 1 - int(np.argmax(on[::-1]))
                i0 = mid0
                while i0 > 0 and gap[i0] > 0.10:
                    i0 -= 1
                i1 = mid1
                while i1 < len(j) - 1 and gap[i1] > 0.10:
                    i1 += 1
                lanes = group == "street" and float(np.median(st.kind[ii])) < 1.5            # motorway: level with the ground on both sides
                if lanes and float(np.max(gap[i0:i1 + 1])) >= 1.3:
                    i0, i1 = max(0, i0 - int(5.0 / step)), min(len(j) - 1, i1 + int(5.0 / step))
                if i1 - i0 < 10 or float(np.max(gap[i0:i1 + 1])) < 1.3:
                    continue
                k = slice(i0, i1 + 1)
                e, n, s, lx, ly, z, gnd = e[k], n[k], s[k], lx[k], ly[k], z[k], gnd[k]
                hw = st.hw[j][k].copy(); sw = st.sw[j][k].copy()
                m = len(e)
                ds = np.minimum(np.arange(m), np.arange(m)[::-1]) * step
                w = np.clip(ds / 7.0, 0, 1); w = w * w * (3 - 2 * w)
                z = (gnd + 0.03) * (1 - w) + np.maximum(z, gnd + 0.03) * w
                z = ndimage.gaussian_filter1d(z, 2.0 / step, mode="nearest")
                if (group == "rail" or lanes) and m * step < 60.0:                  # tracks and lanes run dead straight from one abutment to the other
                    z = np.linspace(gnd[0], gnd[-1], m) + 0.03
                z = np.maximum(z, gnd + 0.03)
                clear = z - gnd
                rise = np.clip((clear - 0.12) / 0.5, 0, 1)                          # parapet and beam fade in
                tstrip = sw < 0.45
                edge = np.where(tstrip, 0.35, sw)
                twin = [q["obj"] for q in info if lanes and q["lanes"] and np.hypot(q["e"] - e[m // 2], q["n"] - n[m // 2]) < 20.0]
                last, obj = max(obj, last), twin[0] if twin else max(obj, last) + 1                       # both carriageways are one bridge
                E = np.column_stack

                def line(o, dz):
                    return E([e + o * lx, n + o * ly, z + dz])

                def attr(o, below=0.0, h=0.0):
                    A = np.zeros((m, NA))
                    A[:, 0] = s; A[:, 1] = o; A[:, 2] = hw; A[:, 3] = sw
                    A[:, 4] = clear + h; A[:, 5] = e + o * lx; A[:, 6] = n + o * ly; A[:, 7] = below
                    A[:, 8] = float(st.marks)
                    return A

                deck = {"street": B_DECK, "path": B_PATH_DECK, "rail": B_RAIL_DECK}[group]
                kind = float(np.median(st.kind[j][k]))
                if group == "rail":
                    hw = np.full(m, 2.15); edge = np.full(m, 0.5); sw = np.zeros(m)
                strip = _strip_between(sd.strokes, sid, e, n, lx, ly, hw) if lanes else None
                nlat = 7
                lats = [(-1 + 2 * t / (nlat - 1)) * hw for t in range(nlat)]
                for o0, o1 in zip(lats[:-1], lats[1:]):
                    mesh.quads(line(o0, 0.0), line(o1, 0.0), attr(o0), attr(o1), deck, obj)
                kz = 0.13
                for sgn in (-1.0, 1.0):
                    f = sgn < 0
                    if strip is not None and strip[0 if f else 1].max() < 3.0:       # the other carriageway beside it: only the strip between them runs on
                        o1 = hw + strip[0 if f else 1]
                        mesh.quads(line(sgn * hw, 0.02), line(sgn * o1, 0.02), attr(sgn * hw), attr(sgn * o1), B_COPING, obj)
                        continue
                    mesh.quads(line(sgn * hw, 0.0), line(sgn * hw, kz), attr(sgn * hw), attr(sgn * hw), B_COPING, obj, f)
                    o1 = hw + edge
                    if group == "street":
                        mesh.quads(line(sgn * hw, kz), line(sgn * o1, kz), attr(sgn * hw), attr(sgn * o1),
                                   B_DECK if not tstrip.all() else B_COPING, obj, not f if sgn > 0 else f)
                    else:
                        mesh.quads(line(sgn * hw, kz), line(sgn * o1, kz), attr(sgn * hw), attr(sgn * o1), B_COPING, obj)
                    # edge beam
                    top = kz + 0.10 * rise
                    o2 = o1 + 0.34 * rise
                    mesh.quads(line(sgn * o1, top), line(sgn * o2, top), attr(sgn * o1), attr(sgn * o2), B_COPING, obj)
                    drop = np.minimum(0.62, np.maximum(clear, 0.05))
                    mesh.quads(line(sgn * o2, top), line(sgn * o2, -drop), attr(sgn * o2, 0.0), attr(sgn * o2, 1.0), B_FASCIA, obj, f)
                    # ground walls on the low ramp, slim girder on the open span
                    ge, gn_ = e + sgn * o2 * lx, n + sgn * o2 * ly
                    gz = _sample(dem, ge, gn_)
                    solid = clear < 2.4
                    solid = ndimage.binary_opening(solid, iterations=3) | (ds < 3.0)
                    o3 = np.where(solid, o1 + 0.22 * rise, 0.60 * o1)
                    bot = np.where(solid, np.minimum(gz - z, -drop) - 0.3, -1.25)
                    P0, P1 = line(sgn * o3, -drop), line(sgn * o3, bot)
                    A0, A1 = attr(sgn * o3), attr(sgn * o3)
                    A0[:, 4] = z - drop; A1[:, 4] = z + bot
                    for flag, mat in ((True, B_WALL), (False, B_FASCIA)):
                        lb, c2 = ndimage.label(solid == flag)
                        for r in range(1, c2 + 1):
                            u = np.nonzero(lb == r)[0]
                            u = np.arange(u[0], min(m, u[-1] + 2))
                            if len(u) > 1:
                                mesh.quads(P0[u], P1[u], A0[u], A1[u], mat, obj, f)
                    # railing
                    motorway = group == "street" and kind < 1.5
                    hr = (0.80 if motorway else 1.05) * np.clip((clear - 0.45) / 0.5, 0, 1)
                    if group == "rail":
                        hr = hr * 1.0
                    or_ = o1 + 0.17 * rise
                    A0, A1 = attr(sgn * or_), attr(sgn * or_)
                    A0[:, 4] = 0.0; A1[:, 4] = np.maximum(hr, 1e-3)
                    A0[:, 7] = A1[:, 7] = np.maximum(hr, 1e-3)
                    ok = hr > 0.30
                    lb, c2 = ndimage.label(ok)
                    for r in range(1, c2 + 1):
                        u = np.nonzero(lb == r)[0]
                        if len(u) > 3:
                            mesh.quads(line(sgn * or_, top)[u], line(sgn * or_, top + hr)[u], A0[u], A1[u],
                                       B_GUARD if motorway else B_RAILING, obj, f)
                # end walls below the open span
                solid = ndimage.binary_opening(clear < 2.4, iterations=3) | (ds < 3.0)
                for t in np.nonzero(np.diff(solid.astype(int)))[0]:
                    o = float(hw[t] + edge[t])
                    P0 = np.array([[e[t] + q2 * lx[t], n[t] + q2 * ly[t], z[t] - 0.5] for q2 in (-o, o)])
                    P1 = P0.copy(); P1[:, 2] = gnd[t] - 0.6
                    A0 = np.zeros((2, NA)); A0[:, 0] = [-o, o]; A0[:, 4] = P0[:, 2]
                    A1 = A0.copy(); A1[:, 4] = P1[:, 2]
                    mesh.quads(P0, P1, A0, A1, B_WALL, obj)
                # columns
                opens = np.nonzero(~solid)[0]
                span = (opens[-1] - opens[0]) * step if len(opens) else 0.0
                cols = 0
                if span > 27.0:
                    num = int(round(span / 21.0)) - 1
                    for c in range(1, num + 1):
                        t0 = opens[0] + (opens[-1] - opens[0]) * c / (num + 1)
                        for off in (0, 2, -2, 4, -4, 6, -6, 8, -8):
                            t = int(round(t0 + off / step))
                            if not (opens[0] + 6 < t < opens[-1] - 6) or clear[t] < 2.6:
                                continue
                            pe, pn = e[t], n[t]
                            fr, fc = int((N_MAX - pn) * 4), int((pe - E_MIN) * 4)
                            if sd.carr[fr, fc] < 1100 or sd.rail_sdf[fr, fc] < 1700:
                                continue
                            rad = 0.42 if hw[t] < 2.6 else 0.55
                            spots = (0.0,) if hw[t] < 4.6 else (-0.5 * hw[t], 0.5 * hw[t])
                            for o in spots:
                                _column(mesh, pe + o * lx[t], pn + o * ly[t], gnd[t] - 0.4, z[t] - 1.0, rad, obj)
                            cols += 1
                            break
                info.append(dict(lanes=lanes, group=group, stroke=sid, obj=obj, i0=int(a + i0), i1=int(a + i1), length=round(m * step, 1),
                                 clear=round(float(clear.max()), 1), columns=cols, e=float(e[m // 2]), n=float(n[m // 2]),
                                 kind=kind, z=z, pts=np.column_stack([e, n]), half=float(np.max(hw + edge) + 0.4)))
    arr = mesh.arrays()
    if arr is None:
        return None
    v, a, mat, nrm, ob = arr
    ground = np.asarray(scene.diorama_mask, np.float32)                                # bridges of the neighbours stay out
    info = [i for i in info if _sample(ground, *i["pts"].T).max() > 0.5]
    keep = np.isin(ob, [i["obj"] for i in info])
    v, a, mat, nrm, ob = v[keep], a[keep], mat[keep], nrm[keep], ob[keep]
    kinds = {i["obj"]: i["kind"] for i in info}
    kd = np.array([kinds[o] for o in ob])
    return dict(v=v, a=a, m=mat, n=nrm, o=ob, k=kd, info=info)


@njit(cache=True)
def _raster(px, py, pd, attr, mat, nrm, obj, kind, vdir0, vdir1, zbuf, rgb, matb, objb, surf, norm):
    H, W = zbuf.shape
    out = np.empty(3)
    at = np.empty(9)
    for t in range(len(mat)):
        x0, x1, x2 = px[t, 0], px[t, 1], px[t, 2]
        y0, y1, y2 = py[t, 0], py[t, 1], py[t, 2]
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9:
            continue
        xa = max(0, int(math.ceil(min(x0, x1, x2)))); xb = min(W - 1, int(math.floor(max(x0, x1, x2))))
        ya = max(0, int(math.ceil(min(y0, y1, y2)))); yb = min(H - 1, int(math.floor(max(y0, y1, y2))))
        if xb < xa or yb < ya:
            continue
        inv = 1.0 / den
        m = mat[t]
        nx, ny, nz = nrm[t, 0], nrm[t, 1], nrm[t, 2]
        if nx * vdir0 + ny * vdir1 + nz * 0.577 < 0:                 # always face the viewer
            nx, ny, nz = -nx, -ny, -nz
        for y in range(ya, yb + 1):
            for x in range(xa, xb + 1):
                a = ((y1 - y2) * (x - x2) + (x2 - x1) * (y - y2)) * inv
                b = ((y2 - y0) * (x - x2) + (x0 - x2) * (y - y2)) * inv
                c = 1.0 - a - b
                if a < -1e-6 or b < -1e-6 or c < -1e-6:
                    continue
                d = a * pd[t, 0] + b * pd[t, 1] + c * pd[t, 2]
                if d >= zbuf[y, x] - (0.12 if m <= 3 else 0.0) * 0.0:
                    continue
                for k in range(9):
                    at[k] = a * attr[t, 0, k] + b * attr[t, 1, k] + c * attr[t, 2, k]
                s, lat, hw, sw = at[0], at[1], at[2], at[3]
                e, n = at[5], at[6]
                sf = 6
                nn = 13
                if m == 0:
                    q = street_rgb(abs(lat) - hw, abs(lat) - hw - sw, abs(lat), lat, s, hw, sw, kind[t], at[8], 99.0, 99.0, e, n, out)
                    if q == 0:
                        out[0] = 176.0; out[1] = 174.0; out[2] = 167.0
                    sf = 64 + road_snow(lat, hw, kind[t], e, n) if q == 1 else 6
                elif m == 1:
                    v = 14.0 * (_hash(int(e * 7.0), int(n * 7.0)) - 0.5)
                    out[0] = 126.0 + v; out[1] = 120.0 + v; out[2] = 111.0 + v
                    al = abs(lat)
                    if al < 1.28 and (s % 0.64) < 0.27:
                        out[0] = 150.0; out[1] = 146.0; out[2] = 138.0
                    q2 = abs(al - 0.7175)
                    if q2 < 0.062:
                        out[0] = 202.0; out[1] = 207.0; out[2] = 214.0
                    elif q2 < 0.14:
                        out[0] = 96.0; out[1] = 78.0; out[2] = 66.0
                    sf = 8; nn = 14
                elif m == 2:
                    v = 7.0 * (vnoise(e * 0.6, n * 0.6) - 0.5)
                    out[0] = 172.0 + v; out[1] = 168.0 + v; out[2] = 158.0 + v
                elif m == 3:
                    v = -12.0 if (s % 2.0) < 0.06 else 0.0
                    out[0] = 194.0 + v; out[1] = 192.0 + v; out[2] = 184.0 + v
                elif m == 4:
                    v = 5.0 * (vnoise(s * 0.4, 3.0) - 0.5) - (13.0 if (s % 4.0) < 0.07 else 0.0) - 16.0 * at[7]
                    out[0] = 190.0 + v; out[1] = 187.0 + v; out[2] = 179.0 + v
                elif m == 5:                                         # dressed stone wall
                    zz = at[4]
                    c2 = math.floor(zz / 0.36)
                    jx = (s + (c2 % 2) * 0.42) / 0.86
                    v = 13.0 * (_hash(int(math.floor(jx)), int(c2)) - 0.5)
                    if (jx % 1.0) < 0.07 or (zz / 0.36 % 1.0) < 0.13:
                        v -= 18.0
                    out[0] = 166.0 + v; out[1] = 160.0 + v; out[2] = 147.0 + v
                elif m == 6:
                    v = 4.0 * (vnoise(at[4] * 0.7, e) - 0.5)
                    out[0] = 180.0 + v; out[1] = 178.0 + v; out[2] = 171.0 + v
                elif m == 7:                                         # steel railing
                    h = at[4]; top = at[7]
                    if h > top - 0.075:
                        out[0] = 196.0; out[1] = 202.0; out[2] = 208.0
                    elif (s % 2.0) < 0.075 or h < 0.10 and h > 0.05:
                        out[0] = 128.0; out[1] = 138.0; out[2] = 148.0
                    elif (s % 0.22) < 0.045:
                        out[0] = 118.0; out[1] = 128.0; out[2] = 138.0
                    else:
                        continue
                else:                                                # guard rail
                    h = at[4]; top = at[7]
                    if h > top - 0.34:
                        q2 = abs(h - (top - 0.17))
                        v = 0.0 if q2 > 0.05 else -30.0
                        out[0] = 190.0 + v; out[1] = 196.0 + v; out[2] = 202.0 + v
                    elif (s % 2.0) < 0.10:
                        out[0] = 120.0; out[1] = 126.0; out[2] = 134.0
                    else:
                        continue
                zbuf[y, x] = d
                rgb[y, x, 0] = out[0]; rgb[y, x, 1] = out[1]; rgb[y, x, 2] = out[2]
                matb[y, x] = nn; objb[y, x] = obj[t]; surf[y, x] = sf
                norm[y, x, 0] = nx; norm[y, x, 1] = ny; norm[y, x, 2] = nz


def render_bridges(scene, camera, shift_x, shift_y, W, H, zbuf, rgb_buf, mat_buf, obj_buf, norm_buf, surf_buf) -> None:
    br = scene.bridge_mesh
    if br is None:
        return
    v = br["v"]
    px, py, pd = camera.project(v[:, :, 0], v[:, :, 1], v[:, :, 2])
    px = px + shift_x; py = py + shift_y
    ok = (px.max(1) > -1) & (px.min(1) < W + 1) & (py.max(1) > -1) & (py.min(1) < H + 1)
    if not ok.any():
        return
    _, ed, _, _ = camera.basis
    _raster(px[ok], py[ok], pd[ok], br["a"][ok], br["m"][ok], br["n"][ok], br["o"][ok], br["k"][ok], -ed[0], -ed[1],
            zbuf, rgb_buf, mat_buf, obj_buf, surf_buf, norm_buf)
