/**
 * The day of the Kilchberger Schwinget on the meadow "Uf Stocken": where everything stands, what happens when, who wrestles in which ring, who comes, goes and
 * sits where. Everything follows from the second of the day; nothing here draws.
 *
 * Places are metres from the middle of the arena: p to the right in the picture, q towards the viewer.
 */
import { hashCoords, mulberry32 } from './rng.js?v=33.10';
import { Line, project } from '../town/net.js?v=33.10';
import { ease, clamp01, makeBout } from './schwingen.js?v=33.10';

const TAU = 6.283185307, PI = Math.PI, hm = (h, m, s = 0) => h * 3600 + m * 60 + s;
export const part = (a, b, c = 0) => hashCoords(a, b, c) / 4294967296;      // 0..1, always the same for the same numbers

// ---- the place ---------------------------------------------------------------------------------------------------------------------------------------------
export const MIDDLE = { x: -572.5, y: 23.4, z: 106.7 };                  // metres east and north; metres above 400 m
export const toTown = (p, q) => [MIDDLE.x + 0.2079 * p + 0.9781 * q, MIDDLE.y + 0.9781 * p - 0.2079 * q];
export const toArena = (x, y) => { const a = x - MIDDLE.x, b = y - MIDDLE.y; return [0.2079 * a + 0.9781 * b, 0.9781 * a - 0.2079 * b]; };
// height of the meadow over its middle in tenths of a metre, every ten metres, p from -60 and q from -50
const HIGH = [
  [-7, -10, -13, -13, -13, -10, -9, -9, -11, -12, -13, -14, -16, -16, -15], [-8, -8, -8, -8, -7, -6, -7, -7, -8, -10, -11, -13, -14, -15, -15], [-6, -5, -4, -3, -3, -4, -5, -4, -5, -8, -10, -13, -15, -16, -15],
  [-3, -1, 0, 0, -1, -1, -2, -2, -3, -6, -9, -12, -11, -9, -4], [1, 2, 2, 1, 0, 0, 1, 0, -2, -3, -4, -3, 0, 3, 6], [7, 6, 4, 3, 2, 2, 1, 0, -2, -2, -1, 2, 5, 9, 11], [13, 10, 7, 6, 5, 4, 2, 0, 0, 0, 0, 4, 9, 13, 13],
  [17, 14, 10, 9, 8, 5, 2, 1, 0, 1, 3, 8, 13, 15, 14], [17, 15, 12, 11, 11, 6, 3, 1, 0, 1, 5, 9, 13, 12, 8], [18, 18, 16, 13, 11, 7, 2, 1, -1, -1, 3, 7, 9, 6, 0], [19, 21, 19, 16, 12, 8, 2, -1, -2, -3, -2, -1, -1, -4, -10],
  [32, 29, 24, 18, 13, 7, 1, -2, -4, -5, -7, -9, -10, -12, -15], [43, 34, 25, 18, 12, 6, 0, -2, -4, -6, -7, -10, -13, -16, -19], [43, 36, 27, 19, 12, 6, 2, -1, -3, -5, -7, -9, -13, -20, -22],
];
export function groundAt(p, q) {
  const a = Math.max(0, Math.min(13.999, (p + 60) / 10)), b = Math.max(0, Math.min(12.999, (q + 50) / 10)), i = Math.floor(a), j = Math.floor(b), f = a - i, h = b - j;
  return MIDDLE.z + 0.1 * ((HIGH[j][i] * (1 - f) + HIGH[j][i + 1] * f) * (1 - h) + (HIGH[j + 1][i] * (1 - f) + HIGH[j + 1][i + 1] * f) * h);
}
/** Rings: the one in the middle and four round it; `door`: where the benches of the waiting ones are. */
export const RINGS = [{ p: 0, q: 0, door: -0.33 }, { p: -15.5, q: -14.5, door: PI }, { p: 15.5, q: -14.5, door: 0 }, { p: -15.5, q: 14.5, door: PI }, { p: 15.5, q: 14.5, door: 0 }];
export const TABLES = RINGS.map((r) => ({ p: r.p, q: r.q - 8.4 })), BENCHES = RINGS.map((r) => ({ p: r.p + Math.cos(r.door) * 8.6, q: r.q + Math.sin(r.door) * 8.6, a: r.door + PI }));
const deg = PI / 180;
/** Stands: middle of the first row, where they look, length, rows, step from row to row. The ones towards the viewer are low, so that one looks over them. */
export const STANDS = [
  { p: 0, q: -25.2, a: 90, w: 15, rows: 6, rise: 0.36 }, { p: -15.9, q: -23.9, a: 80, w: 14.6, rows: 6, rise: 0.36 }, { p: 15.9, q: -23.9, a: 100, w: 14.6, rows: 6, rise: 0.36 },
  { p: -27.6, q: -14.6, a: 40, w: 12.6, rows: 5, rise: 0.3 }, { p: 27.6, q: -14.6, a: 140, w: 12.6, rows: 5, rise: 0.3 }, { p: -30.2, q: 0.8, a: 0, w: 14.6, rows: 4, rise: 0.24 }, { p: 30.2, q: 0.8, a: 180, w: 14.6, rows: 4, rise: 0.24 },
  { p: -26.6, q: 15.6, a: -38, w: 12, rows: 3, rise: 0.14 }, { p: 26.6, q: 15.6, a: 218, w: 12, rows: 3, rise: 0.14 }, { p: -12.4, q: 23.4, a: -86, w: 15, rows: 3, rise: 0.1 }, { p: 12.4, q: 23.4, a: 266, w: 15, rows: 3, rise: 0.1 },
].map((s) => ({ ...s, a: s.a * deg }));
export const TENT_AT = { p: 51, q: 21 }, GRILL_AT = { p: 38, q: 47 }, PRIZES_AT = { p: -21, q: 36 }, TROUGH_AT = { p: -17, q: 0.5 }, BIKES_AT = { p: -20, q: 52 }, POST_AT = { p: -13.5, q: 38.5 }, STACK_AT = { p: 9, q: 40 };
export const POLES = [{ p: -13, q: -33, kind: 'zurich' }, { p: 0, q: -34, kind: 'swiss' }, { p: 13, q: -33, kind: 'kilchberg' }];
export const TABLES_OUT = Array.from({ length: 9 }, (_, i) => ({ p: 45 + (i % 3) * 5.6 + (Math.floor(i / 3) % 2) * 0.9, q: 29.5 + Math.floor(i / 3) * 5.4 }));
export const HORNS = [{ p: -3.6, q: 8.9, a: 1.95 }, { p: -0.6, q: 8.4, a: 1.8 }, { p: 2.4, q: 8.9, a: 1.65 }], THROWER_AT = { p: 0.4, q: 0.6 };

// ---- the hours ---------------------------------------------------------------------------------------------------------------------------------------------
export const OPENS = hm(5, 40), UP = hm(5, 45), READY = hm(6, 56), MARCH = hm(8, 0), LUNCH = [hm(11, 50), hm(13, 12)], FINAL = hm(16, 30), LEAVES = hm(17, 8), CLOSES = hm(19, 50);
/** The rounds, called Gänge: from when to when a new pair still begins. */
export const ROUNDS = [[hm(8, 10), hm(9, 14)], [hm(9, 32), hm(10, 34)], [hm(10, 52), LUNCH[0] - 60], [hm(13, 15), hm(14, 14)], [hm(14, 32), hm(15, 38)]];
/** Alphorns and the flag thrower: always in the breaks, off and on. */
export const MUSIC = [[hm(7, 30), hm(7, 52)], [hm(9, 18), hm(9, 30)], [hm(10, 38), hm(10, 50)], [hm(11, 56), hm(12, 20)], [hm(12, 38), hm(13, 6)], [hm(14, 18), hm(14, 30)], [hm(15, 44), hm(16, 22)]];
export const isSchwingetDay = (c) => !!c && c.month === 9 && c.dayOfWeek === 6 && c.dayOfMonth <= 7;
export const inside = (t, [a, b], m = 0) => t >= a - m && t < b + m;
export const roundAt = (t) => ROUNDS.findIndex((r) => t >= r[0] - 20 && t < r[1] + 110);
export const musicAt = (t) => MUSIC.findIndex((r) => inside(t, r));

let last = null;
/** The bout that decides everything: long, in the middle ring, and it does end with a throw. */
export function finalBout() { if (!last) { for (let no = 9001; !last; no++) { const b = makeBout(no, { long: 230, door: -PI / 2, sure: true }); if (b.lands > 200 && b.lands < 300 && b.kind !== 'hook') last = b; } last.t0 = FINAL; last.big = true; } return last; }
export const wonAt = () => FINAL + finalBout().won;
export const CARRY = 14, PRIZE = hm(16, 50), HOME = hm(17, 7);              // seconds after the win until he is lifted; prize giving; the bull goes home

const cards = new Map();
/** All bouts of a ring in a round, one after the other; the next pair comes in while the last one leaves. */
export function boutsOf(round, ring) {
  const id = round * 5 + ring; let l = cards.get(id); if (l) return l;
  l = []; let t = ROUNDS[round][0] + part(ring, round, 11) * 14, n = 0;
  while (t < ROUNDS[round][1]) { const b = makeBout(id * 100 + n++, { long: 16 + 26 * part(id, n, 12), door: RINGS[ring].door }); b.t0 = t; b.ring = ring; l.push(b); t += b.len - 5; }
  cards.set(id, l); return l;
}
/** The bouts that can be seen in a ring at `t`: at most two, one leaving and one coming. */
export function boutsAt(t, ring, out) {
  out.length = 0;
  if (ring === 0 && t >= FINAL) { const b = finalBout(); if (t < wonAt() + CARRY + 2.4) out.push(b); return out; }
  const r = roundAt(t); if (r < 0) return out;
  const l = boutsOf(r, ring); let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; if (l[m].t0 <= t) a = m + 1; else b = m; }
  for (let i = Math.max(0, a - 2); i < a; i++) if (t < l[i].t0 + l[i].len) out.push(l[i]);
  return out;
}

/**
 * What the crowd reacts to, newest first: { t, p, q, big: 0..1, no, long: seconds }. Throws, wins, what the flag thrower catches, the march in, the winner on the shoulders.
 */
const list2 = [];
export function eventsAt(t, out = list2, back = 14) {
  out.length = 0; const add = (at, p, q, big, no, long) => { if (t >= at && t < at + long + 2) out.push({ t: at, p, q, big, no, long }); };
  const r = roundAt(t);
  if (r >= 0 || (t >= FINAL && t < wonAt() + 60)) for (let ring = 0; ring < 5; ring++) {
    if (t >= FINAL && ring) break; const l = t >= FINAL ? [finalBout()] : boutsOf(r, ring), R = RINGS[ring];
    for (const b of l) { if (b.t0 > t) break; if (b.t0 + b.len < t - back && !b.big) continue; if (b.win < 0) { add(b.t0 + b.won + 0.8, R.p, R.q, 0.3, b.no, 4); continue; } add(b.t0 + b.lands, R.p, R.q, b.big ? 1 : 0.62 + 0.38 * part(b.no, 5, 13), b.no, b.big ? 40 : 4.5 + 4 * part(b.no, 6, 13)); for (const s of b.list) if (s.what === 'try') add(b.t0 + s.t + s.len * 0.5, R.p, R.q, b.big ? 0.5 : 0.26, b.no * 40 + Math.round(s.t), 1.6); }
  }
  const m = musicAt(t); if (m >= 0) { const n = Math.floor((t - MUSIC[m][0] - 5.2) / 7.2); for (let i = Math.max(0, n - 1); i <= n; i++) if (i % 3 === 1) add(MUSIC[m][0] + 5.4 + i * 7.2, 0, 0, 0.4, 500 + i + m * 300, 3); if (t > MUSIC[m][1] - 14) add(MUSIC[m][1] - 14, 0, 0, 0.75, 900 + m, 10); }
  if (t > MARCH + 40 && t < MARCH + 170) add(MARCH + 45, 0, 0, 0.8, 950, 110);
  const w = wonAt(); if (t > w + 30 && t < w + 430) add(w + 41, 0, 0, 0.95, 960, 360);
  if (t > PRIZE + 60 && t < PRIZE + 700) for (const [i, s] of [150, 330, 560].entries()) add(PRIZE + s, 0, 0, 0.9, 970 + i, 22);
  return out;
}

// ---- the crowd ---------------------------------------------------------------------------------------------------------------------------------------------
/** Rows of seats: each with its middle, and for everybody the times they come and go. */
export const ROWS = (() => {
  const out = [], r = mulberry32(0x5c4b); let no = 0;
  STANDS.forEach((s, block) => {
    for (let i = 0; i < s.rows; i++) {
      const w = s.w, n = Math.floor((w - 0.5) / 0.6), p = s.p - Math.cos(s.a) * i * 0.8, q = s.q - Math.sin(s.a) * i * 0.8;
      out.push({ no: no++, block, p, q, a: s.a, w, i, rows: s.rows, all: s.rows, rise: s.rise, way: 0, pic: null, seats: Array.from({ length: n }, (_, j) => (j - (n - 1) / 2) * 0.6),
        who: Array.from({ length: n }, () => { const c = r(), noon = r() < 0.5; return { look: r(), hue: r(), come: hm(7, 0) + 4000 * Math.pow(c, 0.8), go: LEAVES + 60 + 1500 * r(), out: noon ? LUNCH[0] + 60 + 500 * r() : 0, back: noon ? LUNCH[1] - 1500 * r() : 0, ph: r() * 60, seat: r() }; }) });
    }
  });
  return out;
})();
export const SEATS = ROWS.reduce((n, r) => n + r.seats.length, 0);
/** Is somebody on this seat? In every round a few are away for a beer. */
export function sits(who, t) { return t > who.come && t < who.go && !(who.out && t > who.out && t < who.back) && !(who.seat < 0.3 && t > MARCH && part(Math.floor((t + who.ph * 30) / 1100), Math.floor(who.seat * 1e6), 14) < 0.13); }
/** What somebody on a bench does at `t`: one of the postures of render/schwinget.js (SIT). `e`: eventsAt(t); `row`, `j`: which seat; `ring`: where most look. */
export function mood(row, j, t, e, S) {
  const who = row.who[j]; if (!sits(who, t)) return -1;
  const id = row.no * 64 + j;
  if (t < who.come + 4 || t > who.go - 5) return S.stand;
  for (const v of e) {
    const d = Math.hypot(row.p - v.p, row.q - v.q), like = v.big >= 0.95 ? 0.97 : v.big * 1.25 - d / 62, h = part(id, v.no, 1); if (h > like) continue;
    const from = v.t + 0.12 + 0.75 * part(id, v.no, 2), x = t - from, long = v.long * (0.45 + 0.55 * part(id, v.no, 3)); if (x < 0 || x > long) continue;
    const kind = part(id, v.no, 4) * (1.35 - 0.6 * v.big), beat = Math.floor(x * 6.5 + who.ph) & 1;
    if (v.big > 0.5 && kind < 0.2) return x < 0.16 || x > long - 0.2 ? S.half : Math.floor(x * 3 + who.ph) & 1 ? S.stoodA : S.stoodB;
    if (v.big > 0.4 && kind < 0.36) return x < 0.16 || x > long - 0.2 ? S.half : Math.floor(x * 3.4 + who.ph) % 3 ? S.up : S.half;
    if (who.look > 0.86 && v.big > 0.4) return Math.floor(x * 4 + who.ph) & 1 ? S.flagA : S.flagB;
    return beat ? S.clapA : S.clapB;
  }
  const long = 5 + 7 * who.look, n = Math.floor((t + who.ph) / long), c = part(id, n, 5), x = t + who.ph - n * long;
  if (c < 0.1) return S.chat; if (c < 0.17 && x > 0.6 && x < 2.4) return S.drink;
  // most look where something is going on, some at the ring next to them
  const near = c < 0.75, f = near ? row.look : row.other, b = Math.cos(row.a) * f[1] - Math.sin(row.a) * f[0]; void b;
  const to = Math.atan2(f[1] - row.q - Math.cos(row.a) * -row.seats[j], f[0] - row.p - Math.sin(row.a) * row.seats[j]); let o = to - row.a; o -= Math.round(o / TAU) * TAU;
  return o > 0.42 ? S.right : o < -0.42 ? S.left : S.ahead;
}

// ---- who walks about -----------------------------------------------------------------------------------------------------------------------------------------
const LANES = {                                                        // over the meadow, from the pavement or between the stands
  right: [[20, 79.5], [22, 70], [29, 56], [32.6, 36], [36.4, 18], [36.6, 0], [34, -18], [25, -29.5], [17, -32]],
  left: [[20, 79.5], [12, 70], [-6, 52], [-26, 40], [-35.6, 20], [-37, 2], [-35.4, -14], [-27, -27], [-17, -31.8]],
  gate: [[20, 79.5], [15, 68], [5, 48], [0.4, 34], [0, 25.5], [-3.6, 21.8]],
  tent: [[20, 79.5], [27, 68], [38, 55], [43.5, 40], [46.5, 27.5]],
  west: [[-31.8, 58], [-24, 50], [-8, 42], [-0.6, 33], [0, 25.5], [3.6, 21.8]],
  westleft: [[-31.8, 58], [-31, 44], [-35.6, 20], [-37, 2], [-35.4, -14], [-27, -27], [-17, -31.8]],
};
const STROLLS = [                                                      // from the stands to the tent, the grill, the prizes, and back
  [[0, 24], [1, 32], [16, 38], [34, 41], [44, 33.4], [47.5, 27.4]], [[17, -32], [25, -29.5], [34, -18], [36.6, 0], [36.4, 18], [38, 30], [46, 27.4]], [[0, 24], [2, 34], [18, 44], [34, 50]], [[0, 24], [-3, 33], [-14, 40.5], [-20, 39.5], [-27, 41]], [[46, 27.4], [41, 38], [38, 49.4], [44, 47]], [[-17, -31.8], [-27, -27], [-35.4, -14], [-37, 2], [-35.6, 20], [-28, 36], [-20, 39.5]],
  [[-27, 41], [-6, 46], [16, 47], [34, 50]],
];
/** A smooth line in metres of the town through places of the meadow. */
function path(pts, before = []) {
  let q = pts.map(([a, b]) => { const [x, y] = toTown(a, b); return [x, y, groundAt(a, b)]; });
  const fine = []; q.forEach((p, i) => { if (!i) { fine.push(p); return; } const o = q[i - 1], n = Math.max(1, Math.round(Math.hypot(p[0] - o[0], p[1] - o[1]) / 1.6)); for (let j = 1; j <= n; j++) fine.push(o.map((v, k) => v + ((p[k] - v) * j) / n)); });
  q = [...before, ...fine]; for (let n = 0; n < 5; n++) q = q.map((p, i) => (i && i < q.length - 1 ? p.map((v, k) => (q[i - 1][k] + 2 * v + q[i + 1][k]) / 4) : p));
  return new Line(...[0, 1, 2].map((k) => Float32Array.from(q, (p) => p[k])));
}
const P1 = {}, P2 = {};
const along = (town, a, b, z = 106) => { const [x0, y0] = toTown(...a), [x1, y1] = toTown(...b); project(x0, y0, z, P1); project(x1, y1, z, P2); return town.trail(P1.u, P1.v, P2.u, P2.v).pts.map((p) => [p[4], p[5], p[6]]); };

/** All ways of the day, laid once on the net of the town: from the farm road and along the street to the meadow. */
export function layWays(town) {
  const farm = along(town, [99, -43], [20, 80], 105.5), west = along(town, [-42, 9], [-32, 56], 107.6), yard = along(town, [109, 12], [20, 80], 106.4);
  if (farm.length < 40 || west.length < 10 || yard.length < 30) return null;
  const barn = [[121, -17], [121.5, -8], [118, 0], [113, 8]].map(([p, q]) => { const [x, y] = toTown(p, q); return [x, y, 107.2]; });
  const ways = { come: [], stroll: STROLLS.map((s) => path(s)) };
  for (const n of ['right', 'left', 'gate', 'tent']) ways.come.push(path(LANES[n], farm)); for (const n of ['west', 'westleft']) ways.come.push(path(LANES[n], west));
  ways.bull = path([[20, 79.5], [12, 66], [-2, 50], [-9, 41], [POST_AT.p + 1.9, POST_AT.q]], [...barn, ...yard]);
  ways.ring = path([[POST_AT.p + 1.9, POST_AT.q], [-6, 38], [-1, 33], [0, 27], [0, 18], [0.4, 10], [0.4, 4.5], [1.4, 1.8]]);
  ways.home = path([[1.4, 1.8], [2.4, 6], [0.4, 14], [0, 27], [4, 44], [14, 66], [20, 79.5]], []);
  { const y = [...yard].reverse(), b = [...barn].reverse(), q = [[...toTown(20, 79.5), groundAt(20, 79.5)], ...y, ...b]; ways.back = new Line(...[0, 1, 2].map((k) => Float32Array.from(q, (p) => p[k]))); }
  const turn = (r, from, to, n) => Array.from({ length: n }, (_, i) => { const a = from + ((to - from) * i) / (n - 1); return [Math.cos(a) * r, Math.sin(a) * r]; });
  ways.march = path([[13, 62], [4, 46], [0, 34], [0, 22], [0, 14], ...turn(11.2, PI / 2 + 0.3, PI / 2 + TAU * 1.95, 46)]);
  ways.carry = path([[0.4, 0.6], [0, 6], ...turn(11, PI / 2 + 0.25, PI / 2 + TAU * 1.98, 46), [0, 7], [-1.4, 1.6]]);
  return ways;
}

/** Everybody who can be met walking: { t, way, back, side, v, look }, sorted by time. */
export const TRIPS = (() => {
  const r = mulberry32(0x7217), out = [], add = (t, set, way, back, v) => out.push({ no: out.length, t, set, way, back, v, side: (r() - 0.5) * 1.5, look: r(), ph: r() * 6 });
  const which = () => { const c = r(); return c < 0.24 ? 0 : c < 0.42 ? 1 : c < 0.6 ? 2 : c < 0.7 ? 3 : c < 0.85 ? 4 : 5; };
  for (let i = 0; i < 230; i++) { const t = hm(6, 52) + 4500 * Math.pow(r(), 0.75), w = which(), v = 1.05 + 0.35 * r(); add(t, 'come', w, false, v); if (r() < 0.6) { add(t + 0.7, 'come', w, false, v); out[out.length - 1].side = out[out.length - 2].side + 0.75; } }
  for (let i = 0; i < 240; i++) { const t = LEAVES + 50 + 2100 * Math.pow(r(), 1.2), w = which(), v = 1.05 + 0.3 * r(); add(t, 'come', w, true, v); if (r() < 0.6) { add(t + 0.7, 'come', w, true, v); out[out.length - 1].side = out[out.length - 2].side + 0.75; } }
  for (let t = hm(7, 20); t < hm(17, 25);) { const busy = roundAt(t) >= 0 || (t > FINAL - 300 && t < wonAt() + 400) ? 0.055 : inside(t, LUNCH) ? 0.26 : 0.16; t += -Math.log(1 - r()) / busy; add(t, 'stroll', Math.floor(r() * STROLLS.length), r() < 0.5, 0.85 + 0.4 * r()); }
  return out.sort((a, b) => a.t - b.t);
})();
const LONGEST = 330;                                                   // seconds nobody walks longer than
/** Calls `f(trip, place)` for everybody on the way at `t`. */
export function tripsAt(t, ways, f) {
  let a = 0, b = TRIPS.length; while (a < b) { const m = (a + b) >> 1; if (TRIPS[m].t < t - LONGEST) a = m + 1; else b = m; }
  for (; a < TRIPS.length && TRIPS[a].t <= t; a++) {
    const q = TRIPS[a], line = ways[q.set][q.way], s = (t - q.t) * q.v; if (s >= line.len) continue;
    const o = q.at || (q.at = {}); line.at(q.back ? line.len - s : s, q.back ? -q.side : q.side, o); if (q.back) { o.tx = -o.tx; o.ty = -o.ty; } o.v = q.v; o.way = s; o.alpha = ease(s / 1.6) * ease((line.len - s) / 1.6); f(q, o);
  }
}

/** How full the tables at the tent are. */
export const hungry = (t) => (t < hm(7, 10) || t > hm(17, 50) ? 0 : inside(t, LUNCH, -200) ? 0.95 : t < MARCH ? 0.4 : roundAt(t) >= 0 ? 0.32 : t > FINAL - 60 && t < wonAt() + 60 ? 0.08 : t > LEAVES ? 0.6 : 0.62);
export function atTable(no, t) { const long = 700 + 500 * part(no, 1, 21), ph = 1200 * part(no, 2, 21), n = Math.floor((t + ph) / long); return part(no, n, 22) < hungry(t) ? Math.min(1, (t + ph - n * long) / 2, ((n + 1) * long - t - ph) / 2) : 0; }

// ---- the bull ------------------------------------------------------------------------------------------------------------------------------------------------
const BULL = [[hm(7, 12), 'bull'], [PRIZE - 95, 'ring'], [HOME, 'home']];
/** Where the bull is: { p.., x, y, z, tx, ty, v, way, stage }. It waits by the prizes, comes into the ring for the winner and goes home with him. */
export function bullAt(t, ways, o) {
  if (t < BULL[0][0] || !ways) return null;
  let i = 0; while (i < 2 && t >= BULL[i + 1][0]) i++;
  const v = i === 2 ? 0.95 : 0.85, line = ways[BULL[i][1]], s = (t - BULL[i][0]) * v; o.v = v; o.way = s + i * 100; o.alpha = 1;
  if (s < line.len) { line.at(s, 0, o); o.stage = ['coming', 'entering', 'leaving'][i]; if (i === 0) o.alpha = ease(s / 3); if (i === 2 || i === 1) turnIn(o, s, i ? line : null, i); return o; }
  if (i === 2) { const b = ways.back, u = s - line.len; if (u > b.len) return null; b.at(u, 0, o); o.stage = 'home'; o.alpha = ease((b.len - u) / 3); return o; }
  line.at(line.len, 0, o); o.v = 0; o.way = line.len + i * 100; o.stage = i ? 'prize' : 'waiting'; o.since = (s - line.len) / v; settle(o, o.since, i ? 2.75 : 2.6); return o;
}
/** Standing still it turns until one sees it from the side. */
function settle(o, since, to) { const [dx, dy] = heading(to), a = Math.atan2(o.ty, o.tx), b = Math.atan2(dy, dx); let d = b - a; d -= Math.round(d / TAU) * TAU; const h = a + d * ease(since / 5); o.tx = Math.cos(h); o.ty = Math.sin(h); }
function turnIn(o, s, line, i) { const from = heading(i === 1 ? 2.6 : 2.75), a = Math.atan2(from[1], from[0]), b = Math.atan2(o.ty, o.tx); let d = b - a; d -= Math.round(d / TAU) * TAU; const h = a + d * ease(s / 2.4); o.tx = Math.cos(h); o.ty = Math.sin(h); }
/** A direction in the picture (0: to the right, a quarter turn: towards the viewer) as one of the town, and back. */
export function heading(a) { const c = Math.cos(a), s = Math.sin(a); return [0.2079 * c + 0.9781 * s, 0.9781 * c - 0.2079 * s]; }
export const seen = (tx, ty) => Math.atan2(0.9781 * tx - 0.2079 * ty, 0.2079 * tx + 0.9781 * ty);

// ---- the march in, the winner --------------------------------------------------------------------------------------------------------------------------------
export const MARCHERS = 27;
/** Number `i` of the march: three with flags, then the wrestlers two by two. When they have gone round the middle ring everybody goes to his bench. */
export function marcherAt(i, t, ways, o) {
  const flag = i < 3, row = flag ? 0 : 1 + ((i - 3) >> 1), side = flag ? (i - 1) * 1.5 : (i & 1 ? 0.6 : -0.6), v = 1.12, s = (t - MARCH) * v - (flag ? (i === 1 ? 0 : 1.1) : 2.6 + (row - 1) * 1.55), line = ways.march;
  if (s < 0) return null;
  o.v = v; o.way = s + i * 0.3; o.alpha = ease(s / 2);
  const home = flag ? { p: (i - 1) * 9 + 4, q: 26 } : BENCHES[(i * 2 + row) % 5], quit = line.len - (flag ? 14 : 30) * (0.35 + 0.65 * part(i, 3, 31)) - 1;
  if (s < quit) { line.at(s, side, o); return o; }
  line.at(quit, side, o); const [hx, hy] = toTown(home.p + (flag ? -4 : 0), home.q + (flag ? 0 : 1.5 * (part(i, 4, 31) - 0.5))), d = Math.hypot(hx - o.x, hy - o.y), f = (s - quit) / d; if (f >= 1) return null;
  const dx = (hx - o.x) / d, dy = (hy - o.y) / d, k = ease((s - quit) / 0.8); o.x += (hx - o.x) * f; o.y += (hy - o.y) * f; o.tx += (dx - o.tx) * k; o.ty += (dy - o.ty) * k; o.alpha = ease(((1 - f) * d) / 0.8); return o;
}
/** The winner of the final on the shoulders of two others: once round the middle ring and back. */
export function carryAt(t, ways, o) { const s = (t - wonAt() - CARRY - 4) * 0.9, line = ways.carry; if (t < wonAt() + CARRY || s > line.len) return null; line.at(Math.max(0, s), 0, o); o.v = s > 0 ? 0.9 : 0; o.way = Math.max(0, s); o.up = ease((t - wonAt() - CARRY) / 2.6) * ease(((line.len - s) / 0.9) / 2.4); return o; }
export const carried = (ways) => wonAt() + CARRY + 4 + ways.carry.len / 0.9;

/** Rows of a stand that are there: early in the morning the helpers build them from the front, one stand after the other, in the evening they take them down from the back. */
export const DOWN = hm(17, 52);
const ORDER = [9, 10, 7, 8, 5, 6, 3, 4, 1, 2, 0], EACH = 440, EACH_UP = 375;      // the order in which they are taken down; they are built the other way round
export function rowsLeft(block, t) {
  const all = STANDS[block].rows, n = ORDER.indexOf(block); if (t >= READY && t < DOWN) return all;
  const x = t < READY ? Math.floor((t - UP - (10 - n) * EACH_UP) / 72) : all - Math.floor((t - DOWN - n * EACH) / 85); return Math.max(0, Math.min(all, x));
}
/** The stand the helpers work at. */
export function workAt(t) { const n = Math.max(0, Math.min(10, Math.floor(t < READY ? (t - UP) / EACH_UP : (t - DOWN) / EACH))); return ORDER[t < READY ? 10 - n : n]; }
/** How much sawdust lies in a ring, 0..1: strewn in the morning in one ring after the other, swept up at the end. */
export const sawdust = (i, t) => (t < READY ? clamp01((t - UP - i * 420) / 380) : t > DOWN ? clamp01(1 - (t - DOWN - 4900) / 700) : 1);
/**
 * Where helper `i` of the seven is: { p, q, a: which way he looks, way, v, load, alpha }. In the evening he carries a plank from the stand to the stack and comes back
 * for the next one, in the morning from the stack to the stand. Null when nobody works.
 */
export const HELPERS = 7;
export function helperAt(i, t, o) {
  const early = t < READY, from = early ? UP : DOWN, to = early ? READY : CLOSES - 60; if (t < from || t >= to) return null;
  const long = 74, x = (t + i * 21.3) / long, n = Math.floor(x), f = x - n, load = f < 0.52, away = early ? !load : load, nA = !early && !load ? n + 1 : n, nE = early && !load ? n + 1 : n;
  const s = STANDS[workAt(Math.max(from, nA * long - i * 21.3))], ca = Math.cos(s.a), sa = Math.sin(s.a), l = (part(i, nA, 61) - 0.5) * s.w * 0.7;
  const A = [s.p + ca * 1.6 - sa * l, s.q + sa * 1.6 + ca * l], H = [(i % 3) - 1, s.q < 18 ? 20 : 24], E = [STACK_AT.p + (part(i, nE, 62) - 0.5) * 3, STACK_AT.q - 1.8], l1 = Math.hypot(H[0] - A[0], H[1] - A[1]), l2 = Math.hypot(E[0] - H[0], E[1] - H[1]);
  const done = clamp01(load ? f / 0.48 : (f - 0.54) / 0.44), d = (away ? done : 1 - done) * (l1 + l2), S = d < l1 ? A : H, T = d < l1 ? H : E, w = d < l1 ? d / l1 : (d - l1) / l2;
  o.p = S[0] + (T[0] - S[0]) * w; o.q = S[1] + (T[1] - S[1]) * w; o.a = Math.atan2(T[1] - S[1], T[0] - S[0]) + (away ? 0 : PI); o.way = d * (away ? 1 : -1) + 100; o.v = done > 0 && done < 1 ? 1.1 : 0; o.load = load; o.alpha = ease((t - from) / 2) * ease((to - t) / 2); return o;
}
export const takenDown = (t) => (t >= READY && t < DOWN ? 0 : ROWS.filter((r) => r.i >= rowsLeft(r.block, t)).length);
export { clamp01, ease };
