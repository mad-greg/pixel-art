/**
 * A bout of Schwingen, worked out from the time since it began: the two wrestlers walk in, shake hands, take their grip at the jute shorts, push and pull, one
 * lifts the other and throws him; the winner brushes the sawdust off the loser's back. No two bouts are alike: throws, attempts, turns and lengths are drawn by lot.
 *
 * Metres: p to the right in the picture, q towards the viewer, z up. A posture is a row of numbers in the wrestler's own frame: f towards the opponent
 * from the middle between the two, s to his right, z up. `joints` makes a body of it, with bent knees and elbows.
 */
import { mulberry32 } from './rng.js?v=33.11';

const TAU = 6.283185307;
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const ease = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
/** Up and down again: 0 at both ends, 1 between a and b. */
const hill = (x, a, b) => ease(x / a) * ease((1 - x) / (1 - b));

// ---- postures ----------------------------------------------------------------------------------------------------------------------------------------------
// hips f s z | which way the body faces, lean forward, turn about the spine, nod | right hand | left hand | right ankle | left ankle
export const SIZE = 20;
const pose = (hips, body, rh, lh, ra, la) => Float32Array.from([...hips, ...body, ...rh, ...lh, ...ra, ...la]);
const PI = Math.PI;
export const POSE = {
  stand: pose([-0.55, 0, 0.665], [0, 0.05, 0, 0], [-0.5, 0.3, 0.68], [-0.5, -0.3, 0.68], [-0.56, 0.12, 0.06], [-0.54, -0.12, 0.06]),
  shake: pose([-0.47, 0, 0.665], [0, 0.12, 0, 0], [0, 0.02, 0.98], [-0.42, -0.31, 0.7], [-0.42, 0.13, 0.06], [-0.6, -0.12, 0.06]),
  grip: pose([-0.52, -0.17, 0.585], [0, 1.02, 0, -0.25], [0.44, 0.1, 0.8], [0.26, -0.1, 0.55], [-0.98, -0.02, 0.06], [-0.56, -0.36, 0.06]),
  drive: pose([-0.6, -0.17, 0.53], [0, 1.22, 0, -0.35], [0.42, 0.1, 0.76], [0.24, -0.1, 0.52], [-1.16, 0, 0.06], [-0.74, -0.38, 0.06]),
  yield: pose([-0.42, -0.17, 0.6], [0, 0.78, 0, -0.2], [0.4, 0.1, 0.84], [0.28, -0.1, 0.58], [-0.72, 0.04, 0.06], [-0.44, -0.38, 0.06]),
  load: pose([-0.36, -0.15, 0.46], [0, 0.85, 0, -0.2], [0.34, 0.12, 0.78], [0.22, -0.16, 0.6], [-0.56, 0.12, 0.06], [-0.3, -0.4, 0.06]),
  lift: pose([-0.2, -0.13, 0.65], [0, -0.24, 0, 0], [0.18, 0.14, 1.03], [0.17, -0.2, 0.98], [-0.3, 0.14, 0.06], [-0.2, -0.38, 0.06]),
  hung: pose([-0.17, -0.14, 1.02], [0, 0.9, 0, -0.2], [0.34, 0.12, 1.2], [0.3, -0.3, 1.15], [-0.7, 0.14, 0.52], [-0.78, -0.3, 0.42]),
  flung: pose([-0.24, -0.14, 1.1], [0, 1.38, 0, -0.3], [0.34, 0.12, 1.22], [0.3, -0.3, 1.18], [-0.88, 0.2, 1.0], [-0.92, -0.36, 0.82]),
  back: pose([-0.3, 0, 0.18], [0, -1.5, 0, 0.35], [-0.72, 0.56, 0.1], [-0.6, -0.54, 0.14], [0.16, 0.25, 0.06], [0.24, -0.18, 0.06]),
  top: pose([0.12, 0.05, 0.37], [0, 1.4, 0, -0.3], [0.72, 0.34, 0.12], [0.62, -0.36, 0.2], [-0.5, 0.28, 0.08], [-0.42, -0.24, 0.08]),
  belly: pose([-0.32, 0, 0.27], [PI, 1.42, 0, 0.3], [-0.98, -0.3, 0.07], [-0.92, 0.3, 0.07], [0.3, -0.22, 0.08], [0.24, 0.24, 0.08]),
  over: pose([-0.02, 0.06, 0.5], [0, 1.2, 0, -0.2], [0.46, 0.3, 0.34], [0.4, -0.28, 0.3], [-0.6, 0.26, 0.08], [-0.3, -0.36, 0.08]),
  hipin: pose([-0.08, -0.1, 0.47], [PI * 0.92, 0.55, 0, 0], [0.1, -0.26, 0.9], [0.06, 0.24, 0.86], [-0.2, -0.24, 0.06], [-0.04, 0.26, 0.06]),
  pulled: pose([-0.36, -0.06, 0.62], [0, 1.1, 0, -0.2], [0.3, 0.12, 0.92], [0.2, -0.22, 0.8], [-0.7, 0.1, 0.06], [-0.56, -0.24, 0.06]),
  tumble: pose([0.02, -0.04, 1.12], [0, 2.5, 0, 0], [0.42, 0.2, 0.7], [0.36, -0.3, 0.66], [-0.4, 0.2, 1.42], [-0.52, -0.2, 1.24]),
  beyond: pose([0.92, 0, 0.18], [0, 4.783, 0, 0.35], [0.62, 0.55, 0.1], [0.7, -0.52, 0.14], [1.38, 0.25, 0.06], [1.46, -0.18, 0.06]),
  ontop: pose([0.02, 0.04, 0.37], [PI, 1.4, 0, -0.3], [-0.6, -0.34, 0.12], [-0.5, 0.36, 0.2], [0.64, -0.28, 0.08], [0.56, 0.24, 0.08]),
  hook: pose([-0.3, -0.12, 0.6], [0, 0.72, 0, -0.1], [0.36, 0.1, 0.92], [0.24, -0.16, 0.74], [0.34, 0.06, 0.3], [-0.52, -0.3, 0.06]),
  hooked: pose([-0.4, -0.12, 0.6], [0, 0.2, 0, 0.1], [0.24, 0.12, 0.98], [0.2, -0.2, 0.9], [-0.06, 0.02, 0.36], [-0.5, -0.3, 0.06]),
  sit: pose([-0.4, 0, 0.2], [0, -0.1, 0, 0], [-0.62, 0.34, 0.08], [-0.6, -0.34, 0.08], [0.02, 0.18, 0.06], [0.08, -0.16, 0.06]),
  crouch: pose([-0.5, 0, 0.42], [0, 0.62, 0, 0], [-0.18, 0.24, 0.42], [-0.2, -0.24, 0.42], [-0.44, 0.16, 0.06], [-0.72, -0.14, 0.08]),
  offer: pose([-0.5, 0, 0.62], [0, 0.42, 0, 0], [-0.06, 0.04, 0.72], [-0.36, -0.3, 0.62], [-0.44, 0.16, 0.06], [-0.7, -0.14, 0.06]),
  brush: pose([-0.4, 0.05, 0.665], [0, 0.16, 0, -0.1], [0.12, 0.06, 1.1], [0.06, -0.24, 1.1], [-0.34, 0.16, 0.06], [-0.52, -0.12, 0.06]),
  brushed: pose([-0.27, -0.02, 0.66], [PI, 0.2, 0, -0.3], [-0.36, -0.3, 0.68], [-0.36, 0.3, 0.68], [-0.27, -0.13, 0.06], [-0.27, 0.13, 0.06]),
};
const mix = (out, a, b, w) => { for (let i = 0; i < SIZE; i++) out[i] = a[i] + (b[i] - a[i]) * w; return out; };

// ---- a body ------------------------------------------------------------------------------------------------------------------------------------------------
// places in a body, three numbers each: hips, chest, head, right shoulder elbow hand, left ones, right hip knee ankle, left ones, toes; then two directions: face, spine
export const J = { HIPS: 0, CHEST: 3, HEAD: 6, RS: 9, RE: 12, RH: 15, LS: 18, LE: 21, LH: 24, RP: 27, RK: 30, RA: 33, LP: 36, LK: 39, LA: 42, RT: 45, LT: 48, FACE: 51, SPINE: 54 };
export const newBody = () => new Float32Array(57);
const T = new Float32Array(3);

/** The joint between two bones of length a and b from S to the target T, bent towards (hx, hy, hz); an end out of reach is drawn in. */
function bend(o, S, M, E, a, b, hx, hy, hz) {
  let dx = T[0] - o[S], dy = T[1] - o[S + 1], dz = T[2] - o[S + 2], d = Math.hypot(dx, dy, dz) || 1e-4; const most = (a + b) * 0.995;
  dx /= d; dy /= d; dz /= d; if (d > most) d = most; else if (d < 0.14) d = 0.14;
  const along = (a * a - b * b + d * d) / (2 * d), side = Math.sqrt(Math.max(0, a * a - along * along)), k = hx * dx + hy * dy + hz * dz;
  hx -= k * dx; hy -= k * dy; hz -= k * dz; const l = Math.hypot(hx, hy, hz) || 1;
  o[M] = o[S] + dx * along + (hx / l) * side; o[M + 1] = o[S + 1] + dy * along + (hy / l) * side; o[M + 2] = Math.max(0.09, o[S + 2] + dz * along + (hz / l) * side);
  o[E] = o[S] + dx * d; o[E + 1] = o[S + 1] + dy * d; o[E + 2] = Math.max(0.05, o[S + 2] + dz * d);
}
/** Joints of posture `P` around (x, y) on the ground, looking along `a`; `m` how large somebody is. */
export function joints(P, x, y, a, m, o) {
  const cf = Math.cos(a), sf = Math.sin(a), X = (f, s) => (cf * f - sf * s) * m, Y = (f, s) => (sf * f + cf * s) * m;
  const h = a + P[3], bx = Math.cos(h), by = Math.sin(h), rx = -by, ry = bx, cl = Math.cos(P[4]), sl = Math.sin(P[4]), ct = Math.cos(P[5]), st = Math.sin(P[5]);
  const tx = bx * sl, ty = by * sl, tz = cl, nx = bx * cl, ny = by * cl, nz = -sl;                        // spine; and where the chest looks
  const ax = rx * ct + nx * st, ay = ry * ct + ny * st, az = nz * st, fx = nx * ct - rx * st, fy = ny * ct - ry * st, fz = nz * ct;
  const put = (i, u, v, w) => { o[i] = u; o[i + 1] = v; o[i + 2] = w; };
  const hx = x + X(P[0], P[1]), hy = y + Y(P[0], P[1]), hz = P[2] * m, cx = hx + tx * 0.5 * m, cy = hy + ty * 0.5 * m, cz = hz + tz * 0.5 * m, nd = P[6], cn = Math.cos(nd) * 0.27 * m, sn = Math.sin(nd) * 0.27 * m;
  put(0, hx, hy, hz); put(3, cx, cy, cz); put(6, cx + tx * cn + fx * sn, cy + ty * cn + fy * sn, cz + tz * cn + fz * sn);
  for (const e of [1, -1]) {
    const S = e > 0 ? 9 : 18, H = e > 0 ? 27 : 36, w = 0.215 * m * e, v = 0.1 * m * e, i = e > 0 ? 7 : 10, j = e > 0 ? 13 : 16;
    put(S, cx + ax * w - tx * 0.05 * m, cy + ay * w - ty * 0.05 * m, cz + az * w - tz * 0.05 * m); put(H, hx + ax * v, hy + ay * v, hz + az * v);
    T[0] = x + X(P[i], P[i + 1]); T[1] = y + Y(P[i], P[i + 1]); T[2] = P[i + 2] * m; bend(o, S, S + 3, S + 6, 0.29 * m, 0.29 * m, ax * e * 0.8 - fx * 0.5, ay * e * 0.8 - fy * 0.5, az * e * 0.8 - 0.6);
    T[0] = x + X(P[j], P[j + 1]); T[1] = y + Y(P[j], P[j + 1]); T[2] = P[j + 2] * m; bend(o, H, H + 3, H + 6, 0.345 * m, 0.345 * m, fx + bx * 0.4 + ax * e * 0.25, fy + by * 0.4 + ay * e * 0.25, Math.max(-0.4, fz) + 0.25);
    const A = H + 6, K = H + 3, Q = e > 0 ? 45 : 48, flat = o[A + 2] < 0.13 * m && o[K + 2] > 0.2 * m;                // a foot on the ground lies flat, in the air it hangs
    if (flat) put(Q, o[A] + bx * 0.17 * m, o[A + 1] + by * 0.17 * m, 0.04 * m); else { const dx = o[A] - o[K], dy = o[A + 1] - o[K + 1], dz = o[A + 2] - o[K + 2], l = Math.hypot(dx, dy, dz) || 1; put(Q, o[A] + ((dx / l) * 0.5 + fx * 0.7) * 0.15 * m, o[A + 1] + ((dy / l) * 0.5 + fy * 0.7) * 0.15 * m, Math.max(0.03, o[A + 2] + ((dz / l) * 0.5 + fz * 0.7) * 0.15 * m)); }
  }
  put(51, fx, fy, fz); put(54, tx, ty, tz);
  return o;
}

const W = new Float32Array(SIZE);
/** Somebody walking: `way` metres walked so far (their steps), `v` metres a second. `arm`: how high the right arm is held up, 0..1; `load`: both hands hold something in front. */
export function walker(x, y, a, way, v, m, o, { arm = 0, bow = 0, load = 0 } = {}) {
  const q = clamp01(v / 1.1), t = (way / (0.62 + 0.3 * q)) * PI, c = Math.sin(t), r = 0.25 * q * c, up = 0.09 * q;
  W[0] = 0; W[1] = 0; W[2] = 0.655 + 0.014 * q * Math.cos(2 * t); W[3] = 0; W[4] = 0.06 + 0.05 * q + bow * 0.25; W[5] = 0.12 * q * c; W[6] = -0.4 * bow;
  W[7] = (0.04 - 0.26 * q * c) * (1 - load) + 0.36 * load; W[8] = 0.29 - 0.1 * load; W[9] = 0.7 + 0.05 * q * Math.abs(c) + 0.18 * load; W[10] = (0.04 + 0.26 * q * c) * (1 - load) + 0.36 * load; W[11] = -0.29 + 0.1 * load; W[12] = W[9];
  if (arm > 0) { W[7] += (0.1 - W[7]) * arm; W[8] += (0.26 - W[8]) * arm; W[9] += (1.68 - W[9]) * arm; }
  W[13] = r; W[14] = 0.1; W[15] = 0.06 + up * Math.max(0, Math.cos(t)); W[16] = -r; W[17] = -0.1; W[18] = 0.06 + up * Math.max(0, -Math.cos(t));
  return joints(W, x, y, a, m, o);
}
/** Somebody in one of the postures by themselves, their hips over (x, y). */
export function posed(P, x, y, a, m, o) { return joints(P, x - (Math.cos(a) * P[0] - Math.sin(a) * P[1]) * m, y - (Math.sin(a) * P[0] + Math.cos(a) * P[1]) * m, a, m, o); }

// ---- bouts -------------------------------------------------------------------------------------------------------------------------------------------------
export const THROWS = ['swing', 'spin', 'hip', 'hook'];
const IN = 7.5, SHAKE = 2.4, TAKE = 2.2, REACH = 7.6;
const LAND = { swing: 0.74, spin: 0.8, hip: 0.72, hook: 0.66 }, LONG = { swing: 2.5, spin: 3.2, hip: 1.9, hook: 1.7 };      // when in a throw the back hits the sawdust; how long it takes

/**
 * One bout: `no` its number, `long` how many seconds of wrestling at least, `door`: direction in which they leave the ring; `sure`: it ends with a throw. Gives a list of
 * stretches, each with where the pair stands and turns at its beginning and end.
 */
export function makeBout(no, { long = 24, door = 0, sure = false } = {}) {
  const r = mulberry32(0x5c1 + no * 7919), list = [], b = { no, list, door, win: -1, kind: '', brush: 0 };
  let t = 0, x = (r() - 0.5) * 1.2, y = (r() - 0.5) * 1.2, a = r() * TAU;
  const add = (what, len, o = {}) => { const s = { what, t, len, x, y, a, x1: x, y1: y, a1: a, who: 0, n: r(), ...o }; x = s.x1; y = s.y1; a = s.a1; list.push(s); t += len; return s; };
  const inside = (nx, ny) => { const d = Math.hypot(nx, ny); return d > 3.1 ? 3.1 / d : 1; };
  add('in', IN); add('shake', SHAKE); add('take', TAKE);
  const until = t + long * (0.55 + 0.9 * r()); let last = '';
  while (t < until) {
    const c = r(), what = c < 0.42 ? 'push' : c < 0.66 ? 'circle' : c < 0.84 || last === 'try' ? 'wait' : 'try'; last = what;
    if (what === 'push') {                                             // one drives the other across the ring; whoever has his back to the middle gives way less
      const out = x * Math.cos(a) + y * Math.sin(a), who = r() < 0.5 + 0.14 * out ? 1 : 0, d = (0.5 + 1.5 * r()) * (who ? -1 : 1), a1 = a + (r() - 0.5) * 0.9;
      let nx = x + Math.cos(a1) * d, ny = y + Math.sin(a1) * d; const k = inside(nx, ny); add('push', 2 + 2.6 * r(), { who, x1: nx * k, y1: ny * k, a1 });
    } else if (what === 'circle') add('circle', 2.2 + 2.4 * r(), { a1: a + (r() < 0.5 ? -1 : 1) * (0.7 + 1.3 * r()) });
    else if (what === 'wait') add('wait', 1.2 + 2 * r(), { a1: a + (r() - 0.5) * 0.3 }); else add('try', 2.6 + 0.8 * r(), { who: r() < 0.5 ? 1 : 0, a1: a + (r() - 0.5) * 1.6 });
  }
  const drawn = !sure && r() < 0.16;
  if (!drawn) {
    b.win = r() < 0.5 ? 1 : 0; b.kind = THROWS[Math.floor(r() * 4)]; const turn = (r() < 0.5 ? -1 : 1) * (b.kind === 'swing' ? 1.6 + 1.7 * r() : b.kind === 'spin' ? 4.6 + 3 * r() : 0.4 + 0.5 * r());
    const s = add('throw', LONG[b.kind] * (0.92 + 0.2 * r()), { who: b.win, a1: a + turn }); b.lands = s.t + s.len * LAND[b.kind];
    if (b.kind !== 'hip' && r() < 0.4) add('ground', 4 + 5 * r(), { who: b.win, a1: a + (r() - 0.5) * 1.8 });
    b.won = t + 0.4; add('hold', 1.8 + 1.2 * r(), { who: b.win }); add('up', 3.8, { who: b.win, a1: Math.round(a / PI) * PI + (r() - 0.5) * 0.7 });      // side by side to the viewer, so that one sees what comes now
    b.brush = t; add('brush', 5.2 + 1.2 * r(), { who: b.win }); add('thanks', 2.2);
  } else { b.won = t; add('stop', 1.8); add('thanks', 2.6); }
  b.fights = [IN + SHAKE, b.won]; add('out', IN + 1);
  b.len = t; return b;
}

const A = new Float32Array(SIZE), B = new Float32Array(SIZE);
/** Moves the feet of posture `P` in small steps while the pair goes or turns. */
function steps(P, t, much) { if (much < 0.02) return; const c = t * 7.5, d = 0.13 * much, h = 0.085 * much; P[13] += d * Math.sin(c); P[15] += h * Math.max(0, Math.cos(c)); P[16] -= d * Math.sin(c); P[18] += h * Math.max(0, -Math.cos(c)); }
/** How the thrown one flies: from posture to posture, `x` 0..1. */
function through(out, x, list) { let i = 1; while (i < list.length - 1 && x > list[i][0]) i++; const [a, P] = list[i - 1], [b, Q, sharp] = list[i], w = clamp01((x - a) / (b - a)); return mix(out, P, Q, sharp ? w * w : ease(w)); }
const FLY = {
  swing: { win: [[0, POSE.grip], [0.22, POSE.load], [0.46, POSE.lift], [0.6, POSE.lift], [0.8, POSE.top], [1, POSE.top]], lose: [[0, POSE.grip], [0.22, POSE.yield], [0.46, POSE.hung], [0.58, POSE.flung], [0.74, POSE.back, 1], [1, POSE.back]] },
  spin: { win: [[0, POSE.grip], [0.16, POSE.load], [0.32, POSE.lift], [0.68, POSE.lift], [0.85, POSE.top], [1, POSE.top]], lose: [[0, POSE.grip], [0.16, POSE.yield], [0.32, POSE.hung], [0.44, POSE.flung], [0.66, POSE.flung], [0.8, POSE.back, 1], [1, POSE.back]] },
  hip: { win: [[0, POSE.grip], [0.3, POSE.hipin], [0.56, POSE.hipin], [0.82, POSE.ontop], [1, POSE.ontop]], lose: [[0, POSE.grip], [0.3, POSE.pulled], [0.54, POSE.tumble], [0.72, POSE.beyond, 1], [1, POSE.beyond]] },
  hook: { win: [[0, POSE.grip], [0.3, POSE.hook], [0.42, POSE.hook], [0.7, POSE.top], [1, POSE.top]], lose: [[0, POSE.grip], [0.3, POSE.hooked], [0.42, POSE.hooked], [0.66, POSE.back, 1], [1, POSE.back]] },
};
const BEYOND = POSE.beyond.slice(); BEYOND[4] -= TAU;                    // lying is lying, however one came to it
const ROLLED = POSE.back.slice(); ROLLED[3] = PI; ROLLED[4] = 1.5; ROLLED[5] = PI;

/** Both postures `t` seconds into the bout, in `o.P` [first, second]; where they are (x, y, a); `o.free`: each goes by himself. */
export function boutAt(b, t, o) {
  const list = b.list; let i = 0; while (i < list.length - 1 && t >= list[i + 1].t) i++;
  const s = list[i], x = clamp01((t - s.t) / s.len), e = ease(x), g = s.what, [P, Q] = o.P;
  o.what = g; o.x01 = x; o.i = i; o.n = s.n; o.who = s.who; o.free = false; o.dust = null;
  o.x = s.x + (s.x1 - s.x) * e; o.y = s.y + (s.y1 - s.y) * e; o.a = s.a + (s.a1 - s.a) * e;
  const winner = s.who ? Q : P, loser = s.who ? P : Q, tug = 0.05 * Math.sin(t * 2.3 + s.n * 9) + 0.03 * Math.sin(t * 5.1 + s.n * 4);
  if (g === 'in' || g === 'out') {
    const out = g === 'out', f = out ? x * s.len : (1 - x) * s.len, go = REACH / (s.len - 1.2), way = Math.min(REACH, Math.max(0, f - (out ? 0.7 : 0.5)) * go);
    o.free = true; const dx = Math.cos(b.door) * REACH, dy = Math.sin(b.door) * REACH, k = way / REACH;
    for (const n of [0, 1]) {
      const F = o.F[n], e2 = n ? -1 : 1, hx = o.x - Math.cos(o.a) * 0.55 * e2, hy = o.y - Math.sin(o.a) * 0.55 * e2, gx = dx - Math.sin(b.door) * 0.5 * e2, gy = dy + Math.cos(b.door) * 0.5 * e2, to = Math.atan2(out ? gy - hy : hy - gy, out ? gx - hx : hx - gx), own = o.a + (n ? PI : 0);
      F.x = hx + (gx - hx) * k; F.y = hy + (gy - hy) * k; F.v = way > 0 && way < REACH ? go : 0; F.way = way * (out ? 1 : -1) + n * 0.4;
      let d = own - to; d -= Math.round(d / TAU) * TAU; F.a = to + d * (1 - ease(f / 0.8)); F.arm = out && n === b.win ? hill(clamp01((f - 0.8) / 4), 0.2, 0.6) : 0; F.bow = out && b.win >= 0 && n !== b.win ? 0.7 : 0;
    }
    return o;
  }
  if (g === 'shake' || g === 'thanks') {
    const w = hill(x, 0.3, 0.72), up = 0.035 * Math.sin(t * 11) * hill(x, 0.4, 0.62); mix(P, POSE.stand, POSE.shake, w); mix(Q, POSE.stand, POSE.shake, w); P[9] += up; Q[9] += up;
  } else if (g === 'take') { mix(P, POSE.stand, POSE.grip, ease((x - 0.05) / 0.8)); mix(Q, POSE.stand, POSE.grip, ease((x - 0.15) / 0.85)); } else if (g === 'stop') { mix(P, POSE.grip, POSE.stand, ease(x * 1.2)); mix(Q, POSE.grip, POSE.stand, ease(x * 1.1)); } else if (g === 'push' || g === 'circle' || g === 'wait' || g === 'try') {
    P.set(POSE.grip); Q.set(POSE.grip);
    if (g === 'push') { const w = hill(x, 0.25, 0.75) * (0.8 + 0.2 * Math.sin(t * 3.7)); mix(winner, POSE.grip, POSE.drive, w); mix(loser, POSE.grip, POSE.yield, w); }
    if (g === 'try') { mix(winner, POSE.grip, POSE.load, hill(x, 0.3, 0.36)); const w = hill(x, 0.55, 0.58) ** 2; if (x > 0.3) { mix(A, winner, POSE.lift, w); winner.set(A); mix(loser, POSE.grip, POSE.hung, w * 0.72); } }
    const much = g === 'wait' ? 0 : g === 'try' ? hill(x, 0.5, 0.5) * 0.5 : hill(x, 0.2, 0.8); steps(P, t, much); steps(Q, t + 0.2, g === 'try' ? 0 : much);
    P[4] += tug; Q[4] -= tug * 0.8; P[0] += tug * 0.6; Q[0] -= tug * 0.6; P[2] -= Math.abs(tug) * 0.3; P[7] += tug * 0.4; Q[10] += tug * 0.5;
  } else if (g === 'throw') {
    const F = FLY[b.kind]; through(winner, x, F.win); through(loser, x, F.lose);
    const k = b.kind === 'spin' ? clamp01((x - 0.24) / 0.5) : b.kind === 'swing' ? clamp01((x - 0.28) / 0.46) : e; o.a = s.a + (s.a1 - s.a) * (b.kind === 'spin' || b.kind === 'swing' ? k * k * (3 - 2 * k) : k); steps(winner, t, b.kind === 'spin' || b.kind === 'swing' ? hill(k, 0.3, 0.8) * 1.3 : 0);
    const l = t - b.lands; if (l > 0) { const j = Math.exp(-l * 7) * Math.sin(l * 22) * 0.07; loser[2] += Math.abs(j); winner[2] += Math.abs(j) * 0.7; }
  } else if (g === 'ground') {                                           // the thrown one gets on his belly again, and is turned over
    const near = Math.min(x * s.len, 1.1) / 1.1, end = clamp01((x * s.len - (s.len - 1.4)) / 1.4), rock = Math.sin(t * 2.9 + s.n * 7) * hill(x, 0.25, 0.75);
    if (end <= 0) mix(loser, ROLLED, POSE.belly, ease(near)); else mix(loser, POSE.belly, ROLLED, ease(end));
    mix(winner, POSE.top, POSE.over, end <= 0 ? ease(near) : 1 - ease(end)); winner[4] += rock * 0.12; winner[1] += rock * 0.1; loser[1] += rock * 0.05; loser[2] += Math.max(0, rock) * 0.05; loser[5] += rock * 0.22; winner[7] += rock * 0.08; winner[13] += rock * 0.1;
  } else if (g === 'hold' || g === 'up') {
    const hip = b.kind === 'hip', top = hip ? POSE.ontop : POSE.top, low = hip ? BEYOND : POSE.back;
    if (g === 'hold') { winner.set(top); loser.set(low); const j = Math.sin(t * 6.1) * 0.02 * (1 - x); winner[2] += j; loser[4] += j; loser[9] += Math.max(0, Math.sin(t * 4)) * 0.12 * (1 - x); } else {
      if (x < 0.42) mix(winner, top, POSE.crouch, ease(x / 0.42)); else if (x < 0.7) mix(winner, POSE.crouch, POSE.offer, ease((x - 0.42) / 0.28)); else mix(winner, POSE.offer, POSE.stand, ease((x - 0.7) / 0.3));
      if (x < 0.4) mix(loser, low, POSE.sit, ease((x - 0.08) / 0.32)); else if (x < 0.72) mix(loser, POSE.sit, POSE.crouch, ease((x - 0.4) / 0.32)); else mix(loser, POSE.crouch, POSE.stand, ease((x - 0.72) / 0.28));
      if (x > 0.42 && x < 0.95) { const w = hill((x - 0.42) / 0.53, 0.4, 0.75); loser[7] += (0.06 - loser[7]) * w; loser[8] += (0.04 - loser[8]) * w; loser[9] += (0.72 - loser[9]) * w; }      // he is given a hand
    }
  } else if (g === 'brush') {                                            // the winner brushes the sawdust off the loser's back
    const w = hill(x, 0.2, 0.86); mix(winner, POSE.stand, POSE.brush, w); mix(loser, POSE.stand, POSE.brushed, w);
    const n = x * s.len * 1.35, c = n % 1, down = c < 0.55 ? ease(c / 0.55) : 1 - ease((c - 0.55) / 0.45), off = c < 0.55 ? 0 : Math.sin(((c - 0.55) / 0.45) * PI);
    winner[7] += w * (0.05 - 0.15 * off); winner[8] += w * 0.09 * Math.sin(Math.floor(n) * 2.4); winner[9] += w * (0.12 - 0.5 * down); winner[4] += w * 0.12 * down; loser[4] += w * 0.03 * down;
    if (w > 0.8 && c < 0.75) o.dust = c / 0.75;
  }
  return o;
}
export const newState = () => ({ P: [new Float32Array(SIZE), new Float32Array(SIZE)], F: [{}, {}], x: 0, y: 0, a: 0 });

/** The bodies of both wrestlers `t` seconds into bout `b` in a ring whose middle is (x, y); `m` their size. */
export function bodiesAt(b, t, x, y, m, o, bodies) {
  boutAt(b, t, o);
  if (o.free) for (const n of [0, 1]) { const F = o.F[n]; walker(x + F.x, y + F.y, F.a, F.way, F.v, m[n], bodies[n], { arm: F.arm, bow: F.bow }); } else { joints(o.P[0], x + o.x, y + o.y, o.a, m[0], bodies[0]); joints(o.P[1], x + o.x, y + o.y, o.a + PI, m[1], bodies[1]); }
  return o;
}
