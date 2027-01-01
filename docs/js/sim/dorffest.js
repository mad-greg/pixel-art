/**
 * The Dorffest Kilchberg on the school grounds by the Alte Landstrasse: where everything stands, what happens when, how many people are there and what they do.
 * Everything follows from the time since the first evening; nothing here draws.
 *
 * The real one is held in odd years on the last days of the summer holidays, next from Thursday, 19 to Saturday, 21 August 2027; here it is every year. What stands
 * where follows the map of the guide of 2022, with fewer stands, because the town is a model of 2,000 people.
 *
 * Places are metres from the middle of the grounds: p to the right in the picture, q towards the viewer.
 */
import { hashCoords, mulberry32 } from './rng.js?v=33.10';
import { dayNumber } from '../town/buses.js?v=33.10';
import { weekStart } from '../town/calendar.js?v=33.10';

export const TAU = 6.283185307, PI = Math.PI, HOUR = 3600, DAY = 86400;
export const part = (a, b, c = 0) => hashCoords(a, b, c) / 4294967296;      // 0..1, always the same for the same numbers
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const ease = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };

// ---- the place ---------------------------------------------------------------------------------------------------------------------------------------------
export const MIDDLE = { x: -146.2151, y: 159.4852, z: 82.7254 };         // metres east and north; metres above 400 m
export const toTown = (p, q) => [MIDDLE.x + 0.2079 * p + 0.9781 * q, MIDDLE.y + 0.9781 * p - 0.2079 * q];
// height of the ground over its middle in tenths of a metre, every ten metres, p from -90 and q from -60
const HIGH = [
  [67, 65, 56, 50, 48, 53, 39, 32, 30, 31, 21, 13, 10, 15, -9], [60, 40, 44, 30, 15, 21, 13, 14, 5, 6, 16, 13, 6, -4, -12], [37, 14, 14, 14, 13, 12, 13, 12, 16, 6, 16, 2, -16, -16, -17],
  [34, 14, 13, 12, 11, 10, 11, 10, 6, 5, 2, 1, -7, -22, -22], [25, 12, 12, 11, 10, 10, 10, 10, 5, 2, 0, 0, -10, -21, -30], [17, 11, 10, 9, 9, 4, 1, 0, 2, 3, 1, 1, 1, -21, -49], [9, 7, 2, 1, -1, -4, -2, 0, 1, 0, 0, 0, -9, -33, -56],
  [-2, -2, 2, -2, -16, -15, -15, -4, 0, -4, -13, -34, -33, -59, -73], [6, -9, -19, -20, -22, -23, -24, -25, -27, -27, -31, -33, -34, -72, -75], [15, -17, -23, -24, -25, -26, -27, -29, -30, -31, -61, -68, -70, -72, -100],
  [13, 11, -28, -27, -27, -29, -32, -38, -59, -62, -65, -73, -88, -101, -108], [-27, -31, -36, -41, -46, -49, -53, -56, -65, -66, -75, -104, -109, -139, -151],
];
export function groundAt(p, q) {
  const a = Math.max(0, Math.min(13.999, (p + 90) / 10)), b = Math.max(0, Math.min(10.999, (q + 60) / 10)), i = Math.floor(a), j = Math.floor(b), f = a - i, h = b - j;
  return MIDDLE.z + 0.1 * ((HIGH[j][i] * (1 - f) + HIGH[j][i + 1] * f) * (1 - h) + (HIGH[j + 1][i] * (1 - f) + HIGH[j + 1][i + 1] * f) * h);
}

// ---- what stands there: `up` when it is built and `down` when it is taken away, both in minutes after the helpers begin ---------------------------------------
/**
 * The school, its yard, the court and the football field all lie at the same angle in the picture, and so does the whole festival. `on(l, w)` turns places along the front
 * of the school (l to the right, w away from it, towards the viewer) into p and q; the front stands at w = 9.5, from l = -46 to -21, the court goes from -39.5 to -15.5 and 14.9 to 27.8.
 */
export const TILT = -0.24, TC = Math.cos(TILT), TS = Math.sin(TILT);
export const from = (o, l, w) => ({ p: o.p + TC * l - TS * w, q: o.q + TS * l + TC * w }), on = (l, w) => from({ p: 0, q: 0 }, l, w);
export const STAGE = { ...on(-66, 2.2), up: 60, down: 250 }, TENT = { ...on(-51.6, 21.35), up: 10, down: 300 }, CARS = { ...on(-27.5, 21.35), up: 30, down: 200 };
export const HORSES = { p: -8.2, q: -18.8, up: 150, down: 120 }, JET = { p: 14.5, q: -18.5, up: 90, down: 160 };
export const CHURCH = { ...on(-57.6, -42.8), up: 300, down: 20 }, BUNGEE = { ...on(-46, -42.8), up: 270, down: 40 }, GOAL = { ...on(-54.3, -32.4), up: 320, down: 15 }, TANK = { p: 24.8, q: -11, up: 240, down: 60 }, ENGINE = { p: 0.8, q: -13.8, up: 1960, down: 5 };
/** Stands: `kind` tells render/dorffest.js what is sold. */
export const STANDS = [
  { ...on(-56.8, 2.6), kind: 'grill', name: 'Sausages from the grill', by: 'A sports club from the village', up: 200, down: 90 }, { ...on(-52, 2.6), kind: 'beer', name: 'Drinks', by: 'A sports club from the village', up: 210, down: 85 },
  { ...on(-11.6, 24.4), kind: 'crepes', name: 'Crêpes and pizza', by: 'The gymnastics club', up: 220, down: 80 }, { ...on(-7.2, 24.4), kind: 'candy', name: 'Candy floss and glitter tattoos', by: 'The parents\' association', up: 230, down: 70 },
  { ...on(22.4, -28.6), kind: 'ice', name: 'Ice cream', by: 'The women\'s association', up: 250, down: 60 }, { ...on(27, -28.6), kind: 'crafts', name: 'Market stall', by: 'Made by people from the village', up: 260, down: 50 }, { p: 3.6, q: -31.2, kind: 'bar', name: 'Beach bar', by: 'The women\'s association', up: 255, down: 55 },
];
export const TABLES = Array.from({ length: 9 }, (_, i) => ({ ...on(-74 + (i % 3) * 4, 18 + Math.floor(i / 3) * 4), no: i, up: 280 + i * 6, down: 30 + i * 6 }));
export const INSIDE = Array.from({ length: 10 }, (_, i) => ({ l: -7.4 + (i % 5) * 3.7, w: i < 5 ? 0.3 : 3.1, no: 20 + i }));      // tables under the front half of the tent, from its middle
export const SAND = from(STANDS[6], 0, 4), CHAIRS = [[-4.2, 4.9], [-2, 5.2], [0.2, 4.9], [2.4, 5.3], [4.4, 4.6]].map(([l, w], no) => ({ ...from(STANDS[6], l, w), no }));
export const POLES = [[-75.6, 12.2], [-76.8, 28], [-60.8, 12.2], [-62.4, 28.2], [-40.6, 12.4], [-40.5, 27.4], [-13.6, 12.4], [-3.6, 28]].map(([l, w]) => on(l, w));
/** Chains of coloured bulbs from pole to pole. */
export const CHAINS = [[0, 2], [0, 1], [2, 3], [1, 3], [2, 4], [4, 5], [4, 6], [6, 7]];
export const STACK = on(-53.6, 12.4), LORRY = on(-45.6, 12.4);
/** Where one comes in: from the Schulstrasse, from the Alte Landstrasse, from the Kreuzstrasse. */
export const GATES = [{ p: -78, q: 22 }, { p: 33, q: 21 }, { p: -13, q: -55 }];

/** The same for the residents: places on the pavement by the three gates, as town/days.js writes them. */
export const DOORS = ['+Dorffest/2988', '+Dorffest/2349', '+Dorffest/2332'];

// ---- the hours ---------------------------------------------------------------------------------------------------------------------------------------------
const at = (day, h, m = 0) => day * DAY + h * HOUR + m * 60;
export const UP = at(-1, 7), READY = at(0, 17, 20), DOWN = at(3, 8), GONE = at(3, 14, 30);
/** Open: Thursday, Friday, Saturday, each into the night. */
export const OPEN = [[at(0, 18), at(1, 0)], [at(1, 17), at(2, 2)], [at(2, 13), at(3, 2)]];
/** Who plays when. `kind`: which music and which people on the stage. */
export const SHOWS = [
  [at(0, 18, 30), at(0, 19, 30), 'brass', 'Village music'], [at(0, 20, 15), at(0, 23, 15), 'band', 'Dance music'],
  [at(1, 18, 30), at(1, 20), 'brass', 'Village music'], [at(1, 21), at(1, 24, 30), 'band', 'Dance music'],
  [at(2, 17), at(2, 18, 15), 'brass', 'Village music'], [at(2, 19), at(2, 20, 15), 'brass', 'Village music'], [at(2, 21), at(2, 25), 'band', 'Dance music'],
].map(([from, to, kind, name]) => ({ from, to, kind, name }));

/** Seconds since the Thursday of the festival began, from the clock of the app; null when it is another week. */
export function festTime(c) {
  if (!c || c.month !== 8 || !c.year || !c.dayOfMonth || !Number.isFinite(c.zurichSecOfDay)) return null;
  const T = (dayNumber(c.year, 8, c.dayOfMonth) - weekStart(c.year, 33) - 3) * DAY + c.zurichSecOfDay; return T >= UP && T < GONE ? T : null;
}
export const openAt = (T) => OPEN.findIndex(([a, b]) => T >= a && T < b);
export const showAt = (T) => { for (const s of SHOWS) if (T >= s.from && T < s.to) { const x = (T - s.from) % 1500; return x > 1320 && T < s.to - 200 ? { ...s, rest: true } : s; } return null; };
export const nextShow = (T) => SHOWS.find((s) => s.from > T && s.from - T < 8 * HOUR) || null;
/** 0..1 how far something is built: it takes `long` seconds, in the morning and at the end. */
export const built = (o, T, long = 420) => (T < READY ? clamp01((T - UP - o.up * 60) / long) : T > DOWN ? clamp01((DOWN + o.down * 60 + long - T) / long) : 1);

/** How many of a hundred are there: used until the town knows its own people, and after midnight, when its day is over. */
const FULL = [[at(0, 17, 50), 0], [at(0, 19), 40], [at(0, 20, 30), 66], [at(0, 22), 52], [at(0, 23, 20), 18], [at(1, 0, 4), 0], [at(1, 16, 50), 0], [at(1, 18, 30), 45], [at(1, 20, 30), 82], [at(1, 22, 30), 74], [at(1, 24), 40], [at(2, 1), 20], [at(2, 2, 4), 0],
  [at(2, 12, 50), 0], [at(2, 14, 30), 46], [at(2, 16, 30), 58], [at(2, 19), 84], [at(2, 21, 30), 100], [at(2, 23, 30), 64], [at(3, 0, 30), 36], [at(3, 1, 30), 14], [at(3, 2, 4), 0]];
export function curve(T) { for (let i = 1; i < FULL.length; i++) if (T < FULL[i][0]) { const [a, x] = FULL[i - 1], [b, y] = FULL[i]; return T < a ? 0 : (x + ((y - x) * (T - a)) / (b - a)) / 100; } return 0; }

// ---- who is where ------------------------------------------------------------------------------------------------------------------------------------------
/**
 * The guests. Everybody has a number; the lower it is, the earlier one comes and the later one goes. `g`: the group they are in, painted together; what they do there is
 * `does`: sit, queue, dance, watch, drink (at a high table), rest (in a deck chair), stroll, ride.
 */
export const GROUPS = [];
const r = mulberry32(0xd0f2);
const group = (o) => { GROUPS.push({ id: GROUPS.length, all: [], pic: null, ...o }); return GROUPS[GROUPS.length - 1]; };
const seat = (g, p, q, a, does) => g.all.push({ p, q, a, does, no: 0, look: r(), ph: r() * 60, hue: r(), small: r() });
/** A place in a group that lies along the festival: turned with it. */
const sit = (g, l, w, a, does) => seat(g, TC * l - TS * w, TS * l + TC * w, a + TILT, does);
for (const t of TABLES) { const g = group({ p: t.p, q: t.q, kind: 'table', table: t }); for (let j = 0; j < 6; j++) sit(g, (j % 3 - 1) * 0.68, j < 3 ? -0.62 : 0.6, j < 3 ? PI / 2 : -PI / 2, 'sit'); }
for (const t of INSIDE) { const g = group({ ...from(TENT, t.l, t.w), l: t.l, w: t.w, kind: 'inside', table: t }); for (let j = 0; j < 6; j++) sit(g, (j % 3 - 1) * 0.68, j < 3 ? -0.62 : 0.6, j < 3 ? PI / 2 : -PI / 2, 'sit'); }
STANDS.forEach((s, i) => { const g = group({ ...from(s, 0, 2.6), kind: 'queue', stand: i }); for (let j = 0; j < 6; j++) sit(g, (j < 3 ? -0.8 : 0.7) + (r() - 0.5) * 0.5, -0.3 + (j % 3) * 0.85 + r() * 0.3, j % 3 && r() < 0.3 ? r() * TAU : -PI / 2 + (r() - 0.5) * 0.6, 'queue'); });
for (let i = 0; i < 6; i++) { const g = group({ ...from(STAGE, -5 + (i % 3) * 5, 7.7 + Math.floor(i / 3) * 3.1), kind: 'dance' }); for (let j = 0; j < 8; j++) sit(g, -1.9 + (j % 4) * 1.25 + (r() - 0.5) * 0.7, (j < 4 ? -0.8 : 0.6) + (r() - 0.5) * 0.8, -PI / 2 + (r() - 0.5) * 0.8, 'dance'); }
const around = (o, R, n, a0, a1, kind = 'watch') => { for (let k = 0; k < n; k++) { const m = a0 + ((a1 - a0) * (k + 0.5)) / n, g = group({ p: o.p + Math.cos(m) * R, q: o.q + Math.sin(m) * R, kind }); for (let j = 0; j < 4; j++) seat(g, (r() - 0.5) * 2.2, (r() - 0.5) * 1.3, m + PI + (r() - 0.5) * 0.7, 'watch'); } };
around(HORSES, 6.8, 4, 0.2, PI - 0.1); around(JET, 10.4, 5, -0.2, 2.5); around(CHURCH, 6.6, 2, 0.2, 1.7); around(BUNGEE, 5.6, 2, 0.6, 2.2); around(TANK, 3.4, 1, 1.9, 2.9);
for (let i = 0; i < 5; i++) { const g = group({ ...from(CARS, -8 + i * 4, 6.9), kind: 'watch' }); for (let j = 0; j < 4; j++) sit(g, (j - 1.5) * 0.9 + (r() - 0.5) * 0.3, (r() - 0.5) * 0.9, -PI / 2 + (r() - 0.5) * 0.8, 'watch'); }
{ const g = group({ ...from(ENGINE, -1, 3), kind: 'watch' }); for (let j = 0; j < 5; j++) sit(g, -2 + j * 0.9, (r() - 0.5) * 0.9, -PI / 2 + (r() - 0.5), 'watch'); }
{ const g = group({ ...SAND, kind: 'chairs' }); CHAIRS.forEach((c) => seat(g, c.p - SAND.p, c.q - SAND.q, PI / 2 + TILT + (r() - 0.5) * 0.3, 'rest')); }
/** High tables to stand at. */
export const HIGH_TABLES = [on(-58.6, 8.2), on(-54.4, 8), on(-4.4, 25.4), { p: 10.2, q: -29 }, on(24.7, -24.6)].map((o, no) => ({ ...o, no, up: 290 + no * 5, down: 25 + no * 5 }));
for (const t of HIGH_TABLES) { const g = group({ p: t.p, q: t.q, kind: 'high', table: t }); for (let j = 0; j < 4; j++) { const a = 0.5 + j * 1.6 + r() * 0.4; seat(g, Math.cos(a) * 0.72, Math.sin(a) * 0.72, a + PI, 'drink'); } }
export const STROLLERS = [];
/** Ways over the grounds, from place to place. */
const y = (l, w) => { const o = on(l, w); return [o.p, o.q]; };
const LANES = [
  [[-78, 22], y(-75, 7.4), y(-60.4, 7.4), y(-57, 12.4), y(-39, 12.4), y(-13.6, 13.4), y(-12.6, 20.9), y(-2, 21.2), [20, 21], [33, 21]],
  [[-78, 22], y(-75.4, 9), y(-75, 15.8), y(-63.2, 15.8), y(-62.9, 28), y(-39.2, 28), y(-39.2, 12.6), y(-13.6, 13.4), y(-12.6, 20.9), y(-2, 21.2), [20, 21], [33, 21]],
  [[33, 21], y(-2, 21.2), y(-12.6, 20.9), y(-13.8, 13), [-13, 10], [-15.6, 4], [-15.4, -8], [-4.4, -9.2], [6, -10], [6.1, -22], [10, -31], [16, -28.6], [22, -28], [25.6, -16.6]],
  [[-13, -55], [-15, -44], [-16.6, -34], [-17.2, -24], [-15.5, -10.4], [-4.4, -9], [6, -10], [6.1, -22], [10, -31], [16, -28.6], [22, -28]],
  [[-13, -55], [-16, -36], [-17, -20], [-15.5, -2], [-14, 10], y(-14, 12.6), y(-39, 12.6), y(-57, 12.6), y(-60.4, 7.6), y(-73, 7.4)],
  [[-78, 22], [-77, 8], [-73.6, -4], [-72.6, -13.4], [-62, -23.4], [-57, -25.4], [-52, -24], [-52.4, -14]],
].map((pts) => { const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return { pts, s, len: s[s.length - 1] }; });
for (let i = 0; i < 44; i++) STROLLERS.push({ lane: LANES[i % LANES.length], ph: r() * 9999, v: 0.75 + 0.4 * r(), side: (r() - 0.5) * 1.5, look: r(), no: 0, mate: i % 3 === 0 ? 0.7 : 0, pause: r() });
/** Everybody in one row, mixed, so that all places fill up together; the first who come go to the stands, the last to the dance floor. */
export const GUESTS = (() => {
  const all = [...GROUPS.flatMap((g) => g.all.map((w) => ({ w, n: r() * (g.kind === 'inside' ? 1.25 : g.kind === 'queue' ? 0.8 : 1) }))), ...STROLLERS.map((w) => ({ w, n: r() * 0.7 }))].sort((a, b) => a.n - b.n);
  all.forEach(({ w }, i) => { w.no = i; }); return all.length;
})();
/** 0..1: is number `no` there, when `n` guests are? Comes and goes softly. */
export const here = (no, n) => clamp01((n - no) / 2);

/** Somebody strolling: { p, q, a, way, alpha }: walks a lane, stops now and then to look, and comes back another time. */
export function strollerAt(s, T, o) {
  const L = s.lane, id = Math.floor(s.look * 1e6), wait = 16 + 40 * s.pause, long = L.len / s.v + wait, x = T + s.ph * 7, n = Math.floor(x / long), t = x - n * long, back = (id + n) % 2 === 0;
  const stop = L.len * (0.2 + 0.6 * part(id, n, 3)), way = t * s.v < stop ? t * s.v : Math.max(stop, (t - wait) * s.v); o.stands = way === stop;
  const m = back ? L.len - way : way; let i = 1; while (i < L.s.length - 1 && L.s[i] < m) i++;
  const [ap, aq] = L.pts[i - 1], [bp, bq] = L.pts[i], h = (m - L.s[i - 1]) / (L.s[i] - L.s[i - 1] || 1), l = L.s[i] - L.s[i - 1] || 1, e = back ? -1 : 1; let tp = (bp - ap) / l, tq = (bq - aq) / l;
  // round the corners in a bend
  const nx = L.pts[i + 1], pr = L.pts[i - 2], soft = 1.8, left = L.s[i] - m, gone = m - L.s[i - 1];
  const p0 = ap + (bp - ap) * h, q0 = aq + (bq - aq) * h; o.p = p0; o.q = q0;
  const turn = (c, near) => { const l2 = Math.hypot(c[0], c[1]) || 1, w = 0.5 * (1 - near / soft); tp = tp * (1 - w) + (c[0] / l2) * w; tq = tq * (1 - w) + (c[1] / l2) * w; };
  if (nx && left < soft) turn([nx[0] - bp, nx[1] - bq], left); else if (pr && gone < soft) turn([ap - pr[0], aq - pr[1]], gone);
  const tl = Math.hypot(tp, tq) || 1; tp /= tl; tq /= tl;
  o.p += -tq * s.side; o.q += tp * s.side; o.a = Math.atan2(tq * e, tp * e); if (o.stands) o.a += part(id, n, 4) < 0.5 ? 1.5 : -1.5; o.way = way; o.alpha = ease(Math.min(t, long - t) / 3); return o;
}

// ---- rides -------------------------------------------------------------------------------------------------------------------------------------------------
/** A ride that goes round: `run` seconds of it, then `rest` to get on and off. { a: angle, v: 0..1, n: which ride, x: seconds into it, on: is it going } */
export function rideAt(T, run, rest, top, o = {}) {
  const c = run + rest, n = Math.floor(T / c), x = T - n * c, up = 9; o.n = n; o.x = x; o.on = x < run; o.v = x < run ? Math.min(ease(x / up), ease((run - x) / up)) : 0;
  const path = (t) => { t = Math.min(t, run); const f = (y) => { const z = clamp01(y / up); return up * (z ** 3 - z ** 4 / 2); }; return t < up ? f(t) : t < run - up ? up / 2 + t - up : up / 2 + (run - 2 * up) + (up / 2 - f(run - t)); };      // the area below ease()
  o.a = (n * path(run) + path(x)) * top; return o;
}
export const CAROUSEL = { run: 95, rest: 45, seats: 14, R: [3.9, 2.7] }, JETS = { run: 110, rest: 55, seats: 12, R: 6.2 }, BUMPER = { run: 150, rest: 26, cars: 7, L: 8.6, W: 4.5 };
export const taken = (ride, n, i, full) => part(ride * 1000 + i, n, 21) < full;

/**
 * The dodgems: every ride is worked out from its beginning, a twentieth of a second at a time: everybody steers somewhere, most of them into somebody else.
 * bumps: [seconds into the ride, p, q, how hard].
 */
let game = null;
/** Does somebody drive car i in ride n? All cars are taken, except when hardly anybody is there. */
export const rides = (n, i) => curve((n + 0.5) * (BUMPER.run + BUMPER.rest)) > 0.1 || taken(3, n, i, 0.6);
/** In the break the drivers get out one after the other and the next ones get in: { sits, walks: 0..1 on the way from the car to the edge, or -1, next } */
export function driver(c, x, n, o) {
  const { run, rest } = BUMPER, out = (x - run - 3 - c.i * 0.5) / 3.4, into = (run + rest - 1 - (6 - c.i) * 0.5 - x) / 3.4, late = x > run + rest / 2, will = late ? rides(n + 1, c.i) : c.on;
  const t = late ? into : out; o.next = late; o.sits = will && t <= 0; o.walks = will && t > 0 && t < 1 ? t : -1; return o;
}
/** Where a car stands in the break: it is put back into the row when nobody sits in it. */
export function parked(c, x, o) {
  const f = ease((x - BUMPER.run - 10) / 4), a = -PI / 2, w = c.a - a; o.x = c.x + (-7 + c.i * 2.3 - c.x) * f; o.y = c.y + (3.3 - c.y) * f; o.a = a + (w - Math.round(w / TAU) * TAU) * (1 - f); return o;
}
export function carsAt(T) {
  const c = BUMPER.run + BUMPER.rest, n = Math.floor(T / c), x = T - n * c;
  if (!game || game.n !== n || x < game.t - 0.06) {
    const q = mulberry32(0x3f1 + n); game = { n, t: 0, q, bumps: [], last: {}, cars: Array.from({ length: BUMPER.cars }, (_, i) => ({ i, x: -7 + i * 2.3, y: 3.3, a: -1.57, v: 0, w: 0, go: 0, tx: 0, ty: 0, spin: 0, hue: i, on: rides(n, i) })) };
  }
  const g = game, D = 0.05, { L, W } = BUMPER; let steps = 0;
  const bump = (id, x, y, s) => { if (g.t > (g.last[id] || -9) + 1.4) g.bumps.push([g.t, x, y, s]); g.last[id] = g.t; };      // who leans against the other bumps once
  while (g.t + D <= x && g.t < BUMPER.run + 12 && steps++ < 3000) {
    g.t += D; const end = g.t > BUMPER.run - 9;
    for (const k of g.cars) {
      if (!k.on) continue;
      // round the floor like everybody, or straight into somebody
      if (g.t > k.go) { k.go = g.t + 1.2 + 2.6 * g.q(); const o = g.cars[Math.floor(g.q() * g.cars.length)]; if (g.q() < 0.36 && o !== k) { k.tx = o.x; k.ty = o.y; } else { const m = Math.atan2(k.y / W, k.x / L) + 1 + 0.6 * g.q(), far = 0.62 + 0.26 * g.q(); k.tx = Math.cos(m) * L * far; k.ty = Math.sin(m) * W * far; } }
      if (end) { k.tx = -7 + k.i * 2.3; k.ty = 3.3; }
      const dx = k.tx - k.x, dy = k.ty - k.y, d = Math.hypot(dx, dy); let w = Math.atan2(dy, dx) - k.a; w -= Math.round(w / TAU) * TAU;
      const want = end && d < 0.5 ? 0 : (end ? Math.min(1.6, d) : 2.9) * (Math.abs(w) > 1.6 ? 0.55 : 1); k.v += (want - k.v) * D * 2.2; k.a += (Math.max(-1.9, Math.min(1.9, w * 2.2)) * Math.min(1, k.v) + k.spin) * D; k.spin *= 1 - 2.5 * D;
      k.w *= 1 - 3.4 * D; k.h = (k.h || 0) * (1 - 3.4 * D); k.x += (Math.cos(k.a) * k.v + k.w) * D; k.y += (Math.sin(k.a) * k.v + k.h) * D;
      const hit = (s) => { if (s > 0.8) bump(k.i, k.x, k.y, Math.min(1, s / 3)); };
      if (Math.abs(k.x) > L - 0.8) { const e = Math.sign(k.x); hit(Math.abs(Math.cos(k.a) * k.v)); k.x = e * (L - 0.8); k.w = -e * 0.9; k.v *= 0.35; k.go = Math.min(k.go, g.t + 0.5); }
      if (Math.abs(k.y) > W - 0.8) { const e = Math.sign(k.y); hit(Math.abs(Math.sin(k.a) * k.v)); k.y = e * (W - 0.8); k.h = -e * 0.9; k.v *= 0.35; k.go = Math.min(k.go, g.t + 0.5); }
    }
    for (let i = 0; i < g.cars.length; i++) for (let j = 0; j < i; j++) {
      const a = g.cars[i], b = g.cars[j], dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy) || 0.01; if (d > 1.62) continue;
      const ux = dx / d, uy = dy / d, f = (1.62 - d) / 2, rel = (Math.cos(b.a) * b.v - Math.cos(a.a) * a.v) * ux + (Math.sin(b.a) * b.v - Math.sin(a.a) * a.v) * uy, A = a.on, B = b.on; if (A) { a.x += ux * f * (B ? 1 : 2); a.y += uy * f * (B ? 1 : 2); } if (B) { b.x -= ux * f * (A ? 1 : 2); b.y -= uy * f * (A ? 1 : 2); }
      if (rel > 0.5) { if (rel > 0.9) bump(10 + i * 10 + j, (a.x + b.x) / 2, (a.y + b.y) / 2, Math.min(1, rel / 4)); const s = rel * 0.75; if (A) { a.w = ux * s; a.h = uy * s; a.v *= 0.4; a.spin = (g.q() - 0.5) * 2.4; a.go = Math.min(a.go, g.t + 0.6); } if (B) { b.w = -ux * s; b.h = -uy * s; b.v *= 0.4; b.spin = (g.q() - 0.5) * 2.4; b.go = Math.min(b.go, g.t + 0.6); } }
    }
  }
  g.x = x; return g;
}
/** Children in the bouncy church, on the trampoline and at the goal: how high they are at `T`. */
export const hop = (T, i, every = 1.15) => { const e = every * (0.85 + 0.3 * part(i, 1, 31)), x = (T / e + part(i, 2, 31)) % 1; return 4 * x * (1 - x); };
/** Somebody shoots at the goal with holes every nine seconds. { kick: 0..1 the leg, x: 0..1 the ball on its way or -1, hole, in } */
export function shotAt(T) { const n = Math.floor(T / 9), x = T - n * 9, hole = part(n, 1, 41) < 0.35; return { n, kick: ease((x - 2.4) / 0.35) * (1 - ease((x - 2.9) / 0.5)), run: ease((x - 1) / 1.6), x: x > 2.7 && x < 3.5 ? (x - 2.7) / 0.8 : -1, hole, side: part(n, 2, 41) * 2 - 1, high: part(n, 3, 41) }; }
