/**
 * Where the boats of two lake scenes are at any second of the day, without drawing anything:
 *   - the Minerva, the first steamship on the lake, every 20 June. There were no landing stages for her: she stops far out, and three flat rowing
 *     boats (Weidlinge) bring the passengers out from the harbour of Bendlikon and fetch those who arrive;
 *   - the work boat of the lake station, on Tuesday and Thursday mornings, which takes water samples at three places.
 *
 * Places are metres in the plane of the lake as the picture shows it: x to the right, y towards the viewer (half as high on the screen).
 * Everything is worked out from the time alone: the same second, the same picture.
 */
import { mulberry32 } from './rng.js?v=33.12';
import { uvToMeters } from './spatial.js?v=33.12';

const W = 27971 * 0.11, H = 12293 * 0.22;                                // metres that the picture shows across and into the distance
export const uOf = (x) => x / W, vOf = (y) => y / H, xOf = (u) => u * W, yOf = (v) => v * H;
const TURN = Math.PI / 32;                                               // one of the 64 painted headings
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const smooth = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

/** How far a place on the lake is from the two cut edges of the model that cross the ways of the boats, to the north and to the south; below zero it is outside. */
export const toEdge = (x, y) => Math.min((y < 1230 ? 2938 + (y - 703) * 0.1935 : 3040 - (y - 1230) * 0.0455) - x, x - 831 - (y - 2123) * 0.4535);
/** A boat comes out of the edge and goes into it softly: 0 at the edge, 1 a little further in. */
export const atEdge = (x, y, over = 24) => smooth(toEdge(x, y) / over);

/** A smooth way through points, measured in metres. The first and the last point only give the direction at the ends. */
export function layWay(points) {
  const X = [], Y = [], S = []; let len = 0;
  for (let i = 1; i + 2 < points.length; i++) {
    const [p0, p1, p2, p3] = [points[i - 1], points[i], points[i + 1], points[i + 2]], d = (a, b) => Math.sqrt(Math.max(0.01, Math.hypot(b[0] - a[0], b[1] - a[1])));
    const a = d(p0, p1), b = d(p1, p2), c = d(p2, p3), n = Math.max(3, Math.ceil(b * b));
    const m1 = [0, 1].map((k) => p2[k] - p1[k] + b * ((p1[k] - p0[k]) / a - (p2[k] - p0[k]) / (a + b))), m2 = [0, 1].map((k) => p2[k] - p1[k] + b * ((p3[k] - p2[k]) / c - (p3[k] - p1[k]) / (b + c)));
    for (let j = i === 1 ? 0 : 1; j <= n; j++) {
      const t = j / n, tt = t * t, ttt = tt * t, h = [2 * ttt - 3 * tt + 1, ttt - 2 * tt + t, -2 * ttt + 3 * tt, ttt - tt];
      const q = [0, 1].map((k) => h[0] * p1[k] + h[1] * m1[k] + h[2] * p2[k] + h[3] * m2[k]);
      if (X.length) len += Math.hypot(q[0] - X[X.length - 1], q[1] - Y[Y.length - 1]);
      X.push(q[0]); Y.push(q[1]); S.push(len);
    }
  }
  const find = (s) => { let lo = 0, hi = S.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S[m] <= s) lo = m; else hi = m - 1; } return lo; };
  const spot = (s, k) => { const q = clamp(s, 0, len), i = find(q), f = (q - S[i]) / (S[i + 1] - S[i] || 1), l = k ? Y : X; return l[i] + (l[i + 1] - l[i]) * f; };
  return {
    len,
    /** Place and direction `s` metres along the way; the direction is that of the metres before and behind. */
    at(s, o = {}) {
      o.x = spot(s, 0); o.y = spot(s, 1);
      const a = Math.max(0, s - 1.6), b = Math.min(len, s + 1.6), dx = spot(b, 0) - spot(a, 0), dy = spot(b, 1) - spot(a, 1), l = Math.hypot(dx, dy) || 1;
      o.dx = dx / l; o.dy = dy / l; return o;
    },
  };
}

/** Speeding up, going evenly, slowing down: seconds for `len` metres, and how far one has got after `t`. */
export function pull(len, v, ramp) {
  const top = Math.min(v, len / ramp), T = len / top + ramp;
  return {
    T,
    s: (t) => (t <= 0 ? 0 : t >= T ? len : t < ramp ? (top * t * t) / (2 * ramp) : t > T - ramp ? len - (top * (T - t) ** 2) / (2 * ramp) : top * (t - ramp / 2)),
    r: (t) => clamp(Math.min(t, T - t) / ramp, 0, 1),
  };
}

// ---------------------------------------------------------------------------------------------------------------- the Minerva

export const OPEN = 9 * 3600, SHUT = 18.5 * 3600;
export const STAY = 480;                                                 // seconds she lies off Bendlikon
export const CALLS = [[9, 20, 1], [13, 20, -1], [14, 42, 1], [17, 20, -1]].map(([h, m, way], n) => ({ n, way, at: h * 3600 + m * 60, name: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` }));      // way 1: on to Rapperswil; -1: back to Zurich
/** The ghost of the Minerva sails on the day she was launched (20 June 1835) and on the day of her first trip (19 July 1835). */
export const isMinervaDay = (c) => !!c && ((c.month === 6 && c.dayOfMonth === 20) || (c.month === 7 && c.dayOfMonth === 19));

const V = 3.1, SLOW = 85, PICK = 100;                                    // metres per second; seconds to stop and to get going
const COMES = 1750, GOES = 2050;                                         // metres before and behind the stop where she fades in and out
export const STOP = [1747.5, 2113.5], ALONG = [Math.cos(26 * TURN), Math.sin(26 * TURN)], LAKE = [Math.abs(ALONG[1]), Math.abs(ALONG[0])];      // where she stops, her course (towards Rapperswil), the side of the open lake
export const SHIP = { L: 30, B: 5 };

const before = (way) => (way > 0 ? COMES : GOES), behind = (way) => (way > 0 ? GOES : COMES);
export const comes = (c) => c.at - SLOW - (before(c.way) - (V * SLOW) / 2) / V, goes = (c) => c.at + STAY + PICK + (behind(c.way) - (V * PICK) / 2) / V;

/** Metres along her course from the stop (negative: before it) at second `t`. */
export function run(c, t) {
  const a = c.at, b = c.at + STAY;
  if (t < a - SLOW) return (-V * SLOW) / 2 - V * (a - SLOW - t);
  if (t < a) return (-V * (a - t) ** 2) / (2 * SLOW);
  if (t < b) return 0;
  if (t < b + PICK) return (V * (t - b) ** 2) / (2 * PICK);
  return (V * PICK) / 2 + V * (t - b - PICK);
}
/** The second at which she was `s` metres along her course. */
export function whenAt(c, s) {
  const a = c.at, b = c.at + STAY, S0 = (V * SLOW) / 2, S1 = (V * PICK) / 2;
  if (s < -S0) return a - SLOW - (-S0 - s) / V;
  if (s < 0) return a - Math.sqrt((-s * 2 * SLOW) / V);
  if (s < S1) return b + Math.sqrt((s * 2 * PICK) / V);
  return b + PICK + (s - S1) / V;
}
export const callAt = (t) => CALLS.find((c) => t > comes(c) && t < goes(c)) || null;
export const nextCall = (t) => CALLS.find((c) => t < c.at + STAY) || null;

/** The ship at second `t`, or null. `r`: her speed, 0..1; `s`: metres from the stop. */
export function shipAt(t, o = {}) {
  const c = callAt(t);
  if (!c) return null;
  const s = run(c, t), a = c.at, b = a + STAY;
  o.c = c; o.s = s; o.dx = ALONG[0] * c.way; o.dy = ALONG[1] * c.way; o.x = STOP[0] + o.dx * s; o.y = STOP[1] + o.dy * s;
  o.r = t < a - SLOW ? 1 : t < a ? (a - t) / SLOW : t < b ? 0 : Math.min(1, (t - b) / PICK); o.v = V * o.r;
  o.alpha = Math.min(smooth((s + before(c.way)) / 160), smooth((behind(c.way) - s) / 160), atEdge(o.x, o.y, 60)); o.near = -c.way;      // the side towards the viewer: +1 starboard
  o.stage = t < a - 200 ? 'comes' : t < a ? 'slows' : t < b ? 'lies' : 'goes';
  return o;
}
/** Metres to starboard and ahead of the ship as a place on the lake. */
export const onShip = (q, l, w, o = []) => { o[0] = q.x + q.dx * l - q.dy * w; o[1] = q.y + q.dy * l + q.dx * w; return o; };

/** Strokes of her bell: seconds of the day. */
export const BELLS = CALLS.flatMap((c) => [...[-150, -147.6, -145.2].map((d) => c.at + d), ...[-36, -34.6, -30, -28.6].map((d) => c.at + STAY + d)]);

// ---------------------------------------------------------------------------------------------------------------- the Weidlinge

const HOME = [1654.2, 1718], QUAY = [0.805, -0.593], OUT = [0.593, 0.805];      // where they lie at the landing stage, along it, away from it
const ROW = 1.35, HAUL = 9, BEAM = 1.95;
const ROLES = [{ here: 40, off: 200, l: -8 }, { here: 70, off: 300, l: 8 }, { here: 245, off: 405, l: -8 }];      // seconds after the ship has stopped; place at her side
const go = (p, ...m) => m.reduce((q, [d, k]) => [q[0] + d[0] * k, q[1] + d[1] * k], p);

const WAYS = new Map();
function waysOf(way, role) {
  const key = `${way}${role}`; if (WAYS.has(key)) return WAYS.get(key);
  const d = [ALONG[0] * way, ALONG[1] * way], n = LAKE, r = ROLES[role], slot = go(STOP, [d, r.l], [n, 3.55]);
  const from = go(HOME, [OUT, BEAM * (2 - role)]), to = go(HOME, [OUT, BEAM * role]);
  const out = layWay([go(from, [QUAY, -5]), from, go(from, [QUAY, 11], [OUT, 1.2]), go(from, [QUAY, 24], [OUT, 14]), go(from, [QUAY, way > 0 ? 34 : 24], [OUT, 48]), go(STOP, [d, -48], [n, -60]), go(STOP, [d, -44], [n, -12]), go(STOP, [d, -35], [n, 7]), ...(r.l > 0 ? [go(STOP, [d, -22], [n, 8.6]), go(STOP, [d, -8], [n, 9.2])] : []), go(slot, [d, r.l > 0 ? -7 : -13], [n, r.l > 0 ? 3.2 : 2.6]), slot, go(slot, [d, 5])]);
  const wide = r.l < 0 ? 5.5 : 3;
  const back = layWay([go(slot, [d, -5]), slot, go(slot, [d, 5], [n, 1.6]), go(slot, [d, 13], [n, wide]), go(STOP, [d, 31], [n, 9]), go(STOP, [d, 42], [n, -8]), go(STOP, [d, 40], [n, -40]), go(to, [QUAY, -34], [OUT, 58]), go(to, [QUAY, -25], [OUT, 14]), go(to, [QUAY, -11], [OUT, 1.6]), to, go(to, [QUAY, 5])]);
  const w = { slot, from, to, out, back, there: pull(out.len, ROW, HAUL), home: pull(back.len, ROW, HAUL) };
  WAYS.set(key, w); return w;
}
/** Everything about boat `i` at call `c` in seconds of the day: off from the harbour, at the ship's side, off from there, home again. */
const PLANS = new Map();
export function planOf(c, i) {
  const key = c.n * 3 + i; let p = PLANS.get(key); if (p) return p;
  const role = c.n % 2 ? 2 - i : i, r = ROLES[role], w = waysOf(c.way, role), here = c.at + r.here, off = c.at + r.off;
  p = { role, w, leave: here - w.there.T, here, off, home: off + w.home.T, l: r.l }; PLANS.set(key, p); return p;
}

export const BEAT = 2.7;                                                 // seconds for one stroke
/** Weidling `i` (0..2) at second `t`: place, heading, speed, what it does; `stroke` runs on while it is rowed. */
export function weidlingAt(i, t, o = {}) {
  if (t < OPEN || t > SHUT) return null;
  let c = CALLS[0]; for (const q of CALLS) if (t > planOf(q, i).leave - 1200) c = q;
  const p = planOf(c, i); o.c = c; o.p = p; o.i = i; o.r = 0; o.stage = 'harbour'; o.stroke = 0;
  o.alpha = Math.min(smooth((t - OPEN) / 8), smooth((SHUT - t) / 8));
  const lie = (at, d) => { o.x = at[0]; o.y = at[1]; o.dx = d[0]; o.dy = d[1]; return o; };
  if (t <= p.leave) return lie(p.w.from, QUAY);
  if (t >= p.home) return lie(p.w.to, QUAY);
  if (t >= p.here && t <= p.off) { o.stage = 'ship'; return lie(p.w.slot, [ALONG[0] * c.way, ALONG[1] * c.way]); }
  const out = t < p.here, since = t - (out ? p.leave : p.off), q = out ? p.w.there : p.w.home, way = out ? p.w.out : p.w.back;
  o.r = q.r(since); o.stroke = (since / BEAT) * 6.2832; o.stage = out ? 'out' : 'back';
  return way.at(q.s(since) + 0.11 * o.r * Math.sin(o.stroke - 0.9), o);
}

// ---- who comes along

const SEATS = [[2.7, 0.05], [1.75, -0.28], [1.7, 0.3], [0.45, 0.02], [-0.6, -0.26]];      // ahead and to starboard in a Weidling
const EVERY = 11, STEP = 7;                                              // seconds between two who change, and how long one takes
/** Places on the landing stage where people wait, and where they come from: points of the picture. */
const at = (u, v) => [xOf(u), yOf(v)];
const px = (x, y) => at(0.5385 + (x - 600) / 27971, 0.632 + (y - 400) / 12293);
const WAIT = [[561, 422], [571, 417], [553, 416], [565, 410], [574, 412], [557, 407], [573, 406], [549, 409], [566, 402], [561, 415], [545, 402], [557, 398], [536, 402], [548, 394], [539, 396]].map((q) => px(...q)), GATE_AT = px(531, 391), ROAD = px(515, 372);
export const GATE = GATE_AT;                                             // here the landing stage begins; nothing on it hides anybody
/** Everybody who travels: [call, boat, `aboard`: from the shore to the ship, seat]. `look` is a number that the painter turns into a figure. */
export const TRAVELLERS = (() => {
  const rnd = mulberry32(0x1835), list = [];
  for (const c of CALLS) for (let i = 0; i < 3; i++) {
    const p = planOf(c, i);
    for (const aboard of [true, false]) {
      const n = aboard ? 4 + (rnd() < 0.4 ? 1 : 0) : 3 + Math.floor(rnd() * 3);
      for (let j = 0; j < n; j++) list.push({ c, i, p, aboard, j, seat: SEATS[j], look: Math.floor(rnd() * 1000), id: list.length, back: rnd(), n });
    }
  }
  const aboard = new Map(); for (const q of list) if (q.aboard) aboard.set(q.p, Math.max(aboard.get(q.p) || 0, q.j + 1));
  for (const q of list) {
    const { p } = q, first = aboard.get(p); q.spot = WAIT[(p.role * 5 + q.j) % WAIT.length];
    if (q.aboard) { q.comes = p.leave - 700 + 420 * q.back; q.board = p.leave - 74 + 12 * q.j; q.climb = p.here + 10 + EVERY * q.j; } else { q.climb = p.here + 14 + EVERY * (first + q.j); q.land = p.home + 6 + 9 * q.j; }
  }
  return list;
})();
/** Place on deck for a traveller: near the entry of the boat that brings or fetches them, on the side of the open lake. */
export const deckOf = (q, near) => { const l = q.p.l + [-0.9, 0.7, -1.9, 1.6, 0.1][q.j] + (q.p.role === 2 ? -2.6 : 0), w = [0.95, 1.15, 0.4, 0.55, 0.1][q.j]; return [l, near * w]; };

const Q = {}, A = [];
/**
 * Where traveller `q` is at `t`, or null when they are not seen: `where` is 'shore' (in metres on the lake plane, `z` above the water), 'boat' (metres in the
 * Weidling), 'deck' (metres on the ship) or 'over' (between the two). `walk`: how fast they go.
 */
export function travellerAt(q, t, o = {}) {
  const { p } = q; o.alpha = 1; o.walk = 0; o.dx = 0; o.sit = false; o.lift = 0;
  const line = (from, to, f) => { o.where = 'shore'; o.x = from[0] + (to[0] - from[0]) * f; o.y = from[1] + (to[1] - from[1]) * f; o.dx = to[0] - from[0]; o.walk = f > 0 && f < 1 ? 1 : 0; return o; };
  const path = (pts, s) => { for (let i = 0; i + 1 < pts.length; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); if (s <= l || i + 2 === pts.length) return line(pts[i], pts[i + 1], clamp(s / l, 0, 1)); s -= l; } return o; };
  const seatAt = (when) => { const b = weidlingAt(q.i, when, Q); return onShip(b, q.seat[0], q.seat[1], A); };
  if (q.aboard) {
    if (t < q.comes || t > goes(q.c)) return null;
    if (t < q.board) { o.alpha = smooth((t - q.comes) / 5); return path([ROAD, GATE_AT, q.spot], (t - q.comes) * 1.0); }
    if (t < q.board + STEP) { const s = seatAt(p.leave - 1), f = (t - q.board) / STEP; line(q.spot, s, f); o.lift = f > 0.6 ? -0.75 * smooth((f - 0.6) / 0.4) : 0; return o; }
    if (t < q.climb) { o.where = 'boat'; o.l = q.seat[0]; o.w = q.seat[1]; o.sit = true; return o; }
    if (t < q.climb + STEP) { o.where = 'over'; o.f = (t - q.climb) / STEP; o.walk = 1; return o; }
    o.where = 'deck'; return o;
  }
  if (t < comes(q.c) || (q.land && t > q.land + 60)) return null;
  if (t < q.climb) { o.where = 'deck'; return o; }
  if (t < q.climb + STEP) { o.where = 'over'; o.f = 1 - (t - q.climb) / STEP; o.walk = 1; return o; }
  if (t < q.land) { o.where = 'boat'; o.l = q.seat[0]; o.w = q.seat[1]; o.sit = true; return o; }
  const s = [...seatAt(p.home + 1)], u = t - q.land;
  if (u < STEP) { const f = u / STEP; line(s, q.spot, f); o.lift = f < 0.4 ? -0.75 * (1 - smooth(f / 0.4)) : 0; return o; }
  path([q.spot, GATE_AT, ROAD], (u - STEP) * 1.0); o.alpha = smooth((58 - u) / 6) * (o.walk ? 1 : smooth((44 - u) / 6)); return o.alpha > 0 ? o : null;
}

/** People of today who come to the shore to watch: the edge of the lake beside the landing stage. */
export const WATCHERS = (() => {
  const rnd = mulberry32(0x2006), spots = [[497, 410], [507, 420], [518, 430], [488, 402], [402, 367], [384, 370], [352, 375], [343, 376], [302, 384], [262, 391], [238, 396]].map((q) => px(...q)), list = [];
  for (const c of CALLS) spots.forEach(([x, y], i) => { if (rnd() < 0.18) return; list.push({ id: list.length, n: i, x, y, from: c.at - 620 + rnd() * 420, to: c.at + STAY + 300 + rnd() * 460, look: Math.floor(rnd() * 1000), film: rnd() < 0.3, wave: rnd() < 0.55, ph: rnd() * 6.283 }); });
  return list;
})();

// ---------------------------------------------------------------------------------------------------------------- the lake station

export const isResearchDay = (c) => !!c && (c.dayOfWeek === 2 || c.dayOfWeek === 4);
export const isStorm = (w) => !!w && (w.windSpeedKmh > 45 || w.wmoCode >= 95 || w.precipitationMm > 8);
export const READY = 8 * 3600 + 900, SAILS = 8.5 * 3600, LEAVES = 11 * 3600 + 2100;      // 08:15 at the quay, 08:30 off, back ten past eleven, 11:35 the boat is put away
const BERTH = [1444.6, 1782.6], WALL = [0.878, -0.479], HOLD = [Math.cos(-5 * TURN), Math.sin(-5 * TURN)];      // HOLD: how the boat lies at a measuring point
export const POINTS = [[1480, 2160], [1660, 2045], [1890, 1885]];
const FAST = 5.2, RAMP = 9;
const LEGS = [
  layWay([go(BERTH, [WALL, -4]), BERTH, [1463, 1780], [1485, 1786], [1505, 1803], [1518, 1840], [1512, 1920], [1463, 2108], [1461, 2150], [1469, 2164], POINTS[0], go(POINTS[0], [HOLD, 5])]),
  layWay([go(POINTS[0], [HOLD, -5]), POINTS[0], go(POINTS[0], [HOLD, 15]), go(POINTS[1], [HOLD, -15]), POINTS[1], go(POINTS[1], [HOLD, 5])]),
  layWay([go(POINTS[1], [HOLD, -5]), POINTS[1], go(POINTS[1], [HOLD, 15]), go(POINTS[2], [HOLD, -15]), POINTS[2], go(POINTS[2], [HOLD, 5])]),
  layWay([go(POINTS[2], [HOLD, -5]), POINTS[2], go(POINTS[2], [HOLD, 14]), [1923, 1861], [1917, 1841], [1884, 1835], [1600, 1890], [1545, 1882], [1518, 1840], [1504, 1803], [1486, 1790], [1466, 1780], BERTH, go(BERTH, [WALL, -4])]),
].map((way) => ({ way, go: pull(way.len, FAST, RAMP) }));

export const DEPTHS = [1, 2, 3].map(() => [0, 2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 25, 30, 40, 50, 60, 80]);
const LINE = 0.6, SECCHI = 5.6;                                         // metres of line in a second; how deep one still sees the white disc
/** The work at one place as a list of steps: [what, seconds, depth]. */
const castOf = (d) => [['fetch', 9], ['carry', 5], ['hook', 8], ['lower', 5 + d / LINE, d], ['wait', 18, d], ['haul', 6 + d / LINE, d], ['take', 7], ['back', 5], ['fill', 40, d], ['note', 12]];
const work = (place) => { const list = [['drop', 24], ['disc', 6], ['down', 30], ['look', 9], ['up', 7], ['down2', 6], ['look', 8], ['raise', 26], ['note', 16]]; for (const d of DEPTHS[place]) list.push(...castOf(d)); return list; };
export const TIMES = (() => {
  const list = [{ kind: 'quay', from: READY, to: SAILS }]; let t = SAILS;
  LEGS.forEach((g, i) => {
    list.push({ kind: 'way', leg: i, from: t, to: t += g.go.T });
    if (i > 2) return;
    let from = t; const steps = work(i).map(([what, sec, depth]) => { const s = { what, from: t, to: t += sec, depth }; return s; });
    list.push({ kind: 'point', i, from, to: t, steps });
  });
  list.push({ kind: 'quay', from: t, to: Math.max(LEAVES, t + 420), home: true }); return list;
})();
export const DONE = TIMES[TIMES.length - 1].to;

/** The work boat at second `t`, or null: place, heading, speed `r`; at a measuring point `step` says what is being done, `f` how far. */
export function researchAt(t, o = {}) {
  if (t < READY || t >= DONE) return null;
  const q = TIMES.find((s) => t < s.to); o.q = q; o.r = 0; o.step = null; o.f = 0; o.kind = q.kind;
  o.alpha = Math.min(smooth((t - READY) / 6), smooth((DONE - t) / 6));
  if (q.kind === 'way') { const g = LEGS[q.leg], u = t - q.from; o.r = g.go.r(u); o.v = FAST * o.r; return g.way.at(g.go.s(u), o); }
  o.v = 0;
  if (q.kind === 'quay') { const k = q.home ? -1 : 1; o.x = BERTH[0]; o.y = BERTH[1]; o.dx = WALL[0] * k; o.dy = WALL[1] * k; return o; }
  [o.x, o.y] = POINTS[q.i]; o.dx = HOLD[0]; o.dy = HOLD[1];
  o.step = q.steps.find((s) => t < s.to) || q.steps[q.steps.length - 1]; o.f = clamp((t - o.step.from) / (o.step.to - o.step.from), 0, 1);
  return o;
}
/** How deep bottle or disc hang: negative is above the water. */
export function depthOf(o) {
  const s = o.step, f = o.f; if (!s) return null;
  const run2 = (from, to, k) => from + (to - from) * k;
  switch (s.what) {
    case 'disc': return run2(-0.9, 0, smooth(f)); case 'down': return run2(0, SECCHI, f); case 'look': return SECCHI + 0.05 * Math.sin(f * 20); case 'up': return run2(SECCHI, SECCHI - 0.9, smooth(f)); case 'down2': return run2(SECCHI - 0.9, SECCHI, smooth(f)); case 'raise': return run2(SECCHI, -0.9, f);
    case 'hook': return -1.25; case 'lower': return f * (s.to - s.from) < 4 ? run2(-1.25, 0.6, smooth((f * (s.to - s.from)) / 4)) : 0.6 + (Math.max(0.6, s.depth) - 0.6) * ((f * (s.to - s.from) - 4) / (s.to - s.from - 4)); case 'wait': return Math.max(0.6, s.depth);
    case 'haul': { const T = s.to - s.from, u = T * (1 - f); return u < 4 ? run2(-1.25, 0.6, smooth(u / 4)) : 0.6 + (Math.max(0.6, s.depth) - 0.6) * ((u - 4) / (T - 4)); }
    case 'take': return -1.25; default: return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------- for the other boats

/** What the other boats have to keep clear of at second `t`, in the metres of the vessel simulation. */
const M_ = {}, N_ = {};
/** A boat of ours as the simulation of the other boats knows them: speed in metres per second, half its length and some room. */
export const guestOf = (id, q, v, radius) => { const u = uOf(q.x), w = vOf(q.y); uvToMeters(u, w, M_); uvToMeters(uOf(q.x + q.dx), vOf(q.y + q.dy), N_); const dx = N_.xM - M_.xM, dy = N_.yM - M_.yM, l = Math.hypot(dx, dy) || 1; return { id, kind: 'guest', visible: true, priorityClass: 0, u, v: w, xM: M_.xM, yM: M_.yM, dirX: dx / l, dirY: dy / l, vxM: (dx / l) * v, vyM: (dy / l) * v, speedMps: v, hullRadiusM: radius }; };
export function guestsAt(minerva, research) {
  const S = {}, R = {}, B = [{}, {}, {}], guest = guestOf;
  return (t) => {
    const list = [];
    if (minerva) {
      const s = shipAt(t, S); if (s) list.push(guest('minerva', s, s.v, 16));
      for (let i = 0; i < 3; i++) { const b = weidlingAt(i, t, B[i]); if (b && b.stage !== 'harbour') list.push(guest(`weidling:${i}`, b, ROW * b.r, 5)); }
    }
    if (research) { const b = researchAt(t, R); if (b && b.kind !== 'quay') list.push(guest('research_boat', b, b.v, 5)); }
    return list;
  };
}
