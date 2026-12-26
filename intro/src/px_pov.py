"""python px_pov.py GBUFDIR OUTDIR [first last step] [processes]
Paints the takes of the intro with the brushes of px_shade.py. New here: any number of things that move by themselves, drops of water, and the lake from below."""
import os
os.environ['TRACK'] = 'pov' + os.environ.get('RIDE_BOAT', '')
import sys
import px_shade as X
from px_shade import *

RP, RM, ON = TR['rig_P'], TR['rig_M'], TR['rig_on']; NAMES = [str(q) for q in TR['names']]; HELD = np.isin(RIGOF, [RIGS.index(q) + 1 for q in ('main_a', 'main_b', 'gen_a', 'gen_b', 'crew_a', 'crew_b', 'mate_a', 'mate_b', 'helm_a', 'helm_b', 'rope_a', 'rope_b', 'cab', 'boat', 'wheel', 'kite', 'wi_l', 'wi_r', 'wo_l', 'wo_r', 'arm_l', 'arm_r', 'zhalf_l', 'zhalf_r', 'zopen_l', 'zopen_r', 'up_l', 'up_r', 'leg_l', 'leg_r', 'pvr', 'pvl', 'ta_ua_l', 'ta_ua_r', 'ta_fa_l', 'ta_fa_r', 'ta_rk', 'ta_rks') if q in RIGS]); X.BIKE |= HELD; X.FINE |= X.BIKE | np.isin(RIGOF, [RIGS.index(q) + 1 for q in ('chb', 'chh', 'cha', 'kid', 'dad', 'tball', *[k for k in RIGS if k[:3] == 'tb_']) if q in RIGS])


@nb.njit(fastmath=True, cache=True)
def flow(cam, z, idx, A, b, out, fi, fj):
    """Pixels travelled in one frame. A[k], b[k] carry a point seen now (in the eye's axes) to where thing k has taken it in the eye's next axes."""
    for y in range(z.shape[0]):
        for x in range(z.shape[1]):
            a, q, c = cam[y, x]; t = min(z[y, x], 1e5); k = idx[y, x]; R = A[k]; X_ = (R[0, 0] * a + R[0, 1] * q + R[0, 2] * c) * t + b[k, 0]; Y_ = (R[1, 0] * a + R[1, 1] * q + R[1, 2] * c) * t + b[k, 1]; Z_ = (R[2, 0] * a + R[2, 1] * q + R[2, 2] * c) * t + b[k, 2]
            d = np.sqrt(X_ * X_ + Y_ * Y_ + Z_ * Z_) + 1e-9; k1 = 1980. * fj * np.sqrt(max(0., .5 * (1 + Z_ / d))) / (np.sqrt(X_ * X_ + Y_ * Y_) + 1e-9); k0 = 1980. * fi * np.sqrt(max(0., .5 * (1 + c))) / (np.sqrt(a * a + q * q) + 1e-9); out[y, x, 0] = k1 * X_ - k0 * a; out[y, x, 1] = -(k1 * Y_ - k0 * q)


def motion(m, k, z, i, j):
    """Screen motion from frame i to frame j; sg makes it point forward in time when j is the frame before."""
    Rj, ej, Ri, ei = ROT[j, 1], EYE[j, 1], ROT[i, 1], EYE[i, 1]; A, b = [Rj.T @ Ri], [Rj.T @ (ei - ej)]
    for q in range(len(RIGS)): T = RM[q, j] @ np.linalg.inv(RM[q, i]); A.append(Rj.T @ T @ Ri); b.append(Rj.T @ (T @ (ei - RP[q, i]) + RP[q, j] - ej))
    T = RB[j, 1] @ RB[i, 1].T; A.append(Rj.T @ T @ Ri); b.append(Rj.T @ (T @ (ei - BP[i, 1]) + BP[j, 1] - ej)); idx = RIGOF[m]; idx = np.where(BIKE[m] & (RIGOF[m] == 0), len(A) - 1, idx) * (k > 0); v = np.empty((H, W, 2), np.float32); flow(lens_rays(float(FOC[i]))[::2, ::2] * 1., z, idx, np.array(A), np.array(b), v, float(FOC[i]), float(FOC[j])); return v, (Rj.T @ Ri) @ np.array([0, 0, -1.])


def finish(d, i, raw=False): return X.finish(d, i, raw, motion)


def job(a):
    d, out, i = a; cv2.setNumThreads(1)
    if not os.path.exists(f'{d}/g{i:04d}.npz'): return i, None
    x = finish(d, i); cv2.imwrite(f'{out}/p{i:04d}.png', np.clip(x + .5, 0, 255).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 2]); return i, 1


if __name__ == '__main__': X.main(job)
