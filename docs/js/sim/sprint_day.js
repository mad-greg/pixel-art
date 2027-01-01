/**
 * The Schnällschte Chilchberger, the race for the fastest children of Kilchberg, on the running track at the Schulhaus Brunnenmoos: who runs when and in which lane,
 * how fast, who gets a medal, and where everything stands. Everything follows from the time of day; nothing here draws.
 *
 * The real one is on a Friday of May, June or July (24 May 2024, 9 May 2025, 5 June 2026), from half past four to half past eight: 60 metres, heats from five
 * o'clock, finals from half past six every five minutes, medals for the three fastest of each age. Some 270 children take part; the town is a model of 2,000
 * people, so here it is 57, in ten groups. The times are made up.
 *
 * Places: l metres along the track in the direction they run, w metres across it towards the football field. The school and its yard lie along the same lines.
 */
import { hashCoords, mulberry32 } from './rng.js?v=33.13';

export const TAU = 6.283185307, PI = Math.PI;
export const part = (a, b, c = 0) => hashCoords(a, b, c) / 4294967296;      // 0..1, always the same for the same numbers
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const ease = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const mix = (a, b, f) => a + (b - a) * f;

// ---- the place ---------------------------------------------------------------------------------------------------------------------------------------------
const O = { x: -299.45, y: -344.4 }, DX = 0.5242, DY = -0.8516;
export const toTown = (l, w) => [O.x + DX * l - DY * w, O.y + DY * l + DX * w];
export const toRace = (x, y) => [(x - O.x) * DX + (y - O.y) * DY, -(x - O.x) * DY + (y - O.y) * DX];
/** The same directions in the picture: p to the right, q towards the viewer. */
const LP = 0.2079 * DX + 0.9781 * DY, LQ = 0.9781 * DX - 0.2079 * DY, WP = -0.2079 * DY + 0.9781 * DX, WQ = -0.9781 * DY - 0.2079 * DX;
export const inPicture = (dl, dw) => [LP * dl + WP * dw, LQ * dl + WQ * dw];
/** Which way somebody looks in the picture who looks along (dl, dw). */
export const look = (dl, dw) => { const [p, q] = inPicture(dl, dw); return Math.atan2(q, p); };
/** For the pencil of render/schwinget.js: turned so that its w is the w here, and its l runs against the runners. */
export const TILT = look(-1, 0), RUN = look(1, 0);

// height over 486 m in tenths of a metre: the track, which is level, the slope down to the football field; and the school yard
const LEVEL = Array(12).fill(33.8), HIGH = [
  [51, 54, 51, 46, 41, 44, 47, 49, 53, 60, 68, 76], [48, 51, 46, 43, 38, 41, 43, 44, 47, 54, 62, 70], [45, 46, 42, 39, 36, 38, 39, 38, 42, 49, 56, 64], LEVEL,
  LEVEL, LEVEL, [27, 24, 21, 22, 21, 28, 24, 17, 19, 28, 35, 39], [22, 18, 17, 18, 17, 23, 20, 12, 16, 24, 30, 36],
  [17, 13, 14, 14, 12, 18, 16, 8, 13, 21, 25, 35], [13, 11, 12, 11, 8, 15, 12, 6, 10, 17, 22, 33], [9, 10, 10, 8, 7, 12, 8, 6, 8, 14, 20, 31], [5, 5, 5, 5, 5, 5, 5, 5, 5, 6, 10, 16],
], YARD = [[9, 5, 7, 10, 10, 9, 8], [8, 3, 7, 10, 10, 10, 10], [5, 5, 9, 10, 10, 11, 12], [4, 7, 11, 12, 10, 11, 14], [4, 9, 13, 15, 12, 11, 13]];
export function groundAt(l, w) {
  const yard = w > 70, H = yard ? YARD : HIGH, a = Math.max(0, Math.min(H[0].length - 1.001, (l + (yard ? 0 : 20)) / 10)), b = Math.max(0, Math.min(H.length - 1.001, yard ? (w - 80) / 10 : (w + 10) / 2.5)), i = Math.floor(a), j = Math.floor(b), f = a - i;
  return 86 + 0.1 * mix(mix(H[j][i], H[j][i + 1], f), mix(H[j + 1][i], H[j + 1][i + 1], f), b - j);
}

export const START = 7.5, FINISH = 67.5, FAR = FINISH - START, LANES = 4;      // the real track is 120 m long and has four lanes; here it is free of trees, with room to slow down
export const laneW = (i) => -1.8 + i * 1.2;
/** What is put up: `up` minutes after the helpers begin, `down` minutes after they start to clear away. */
export const GATE = { l: FINISH, w: 0, up: 45, down: 26 }, TIMING = { l: 70.2, w: 6.6, up: 62, down: 8 }, CLOCK = { l: 65.4, w: 3.6, up: 70, down: 4 }, SPEAKER = { l: 60.5, w: -3.6, up: 55, down: 14 };
export const PODIUM = { l: 45, w: 15.2, up: 82, down: 6 }, DESK = { l: 0, w: 15.5, up: 28, down: 18 }, TENT = { l: 31, w: 88.6, up: 8, down: 34 };
export const STANDS = [
  { l: 21, w: 98.4, kind: 'grill', name: 'Steak and halloumi', by: 'In bread, from the grill', up: 40, down: 22 }, { l: 27, w: 98.4, kind: 'cake', name: 'Cakes and drinks', by: 'Baked by the parents', up: 50, down: 16 },
  { l: 33, w: 98.4, kind: 'snakes', name: 'Gummy snakes', by: 'What the children like best', up: 58, down: 12 },
];
export const TABLES = Array.from({ length: 6 }, (_, no) => ({ l: 20 + (no % 3) * 5.4, w: 107 + Math.floor(no / 3) * 4.2, no, up: 74 + no * 4, down: 2 + no * 3 }));
export const LORRY = { l: 15, w: 85 };
export const THINGS = [GATE, TIMING, CLOCK, SPEAKER, PODIUM, DESK, TENT, ...STANDS, ...TABLES];

/** Where the residents go: the path beside the track, and the school yard; as town/days.js writes places. */
export const DOORS = ['+Sprint/3594', '+Sprint/6094'];

// ---- the hours ---------------------------------------------------------------------------------------------------------------------------------------------
const hm = (h, m = 0) => h * 3600 + m * 60;
export const UP = hm(9, 40), READY = hm(11, 40), BREAK = [hm(10), hm(10, 20)], OPENS = hm(16, 30), HEATS = hm(17), FINALS = hm(18, 30), PRIZE = hm(19, 24), CLOSES = hm(20, 30), DOWN = hm(20, 34), GONE = hm(21, 30);
export const EACH = 240, EACH_FINAL = 300, EACH_PRIZE = 150;
/** The first Friday of June. */
export const isSprintDay = (c) => !!c && c.month === 6 && c.dayOfWeek === 5 && c.dayOfMonth <= 7;
export const sprintTime = (c) => (isSprintDay(c) && Number.isFinite(c.zurichSecOfDay) && c.zurichSecOfDay >= UP && c.zurichSecOfDay < GONE ? c.zurichSecOfDay : null);
/** 0..1 how far something is put up: it takes `long` seconds, in the morning and at the end. */
export const built = (o, T, long = 420) => (T < READY ? clamp01((T - UP - o.up * 60) / long) : T > DOWN ? clamp01((DOWN + o.down * 60 + long - T) / long) : 1);

// ---- who runs ----------------------------------------------------------------------------------------------------------------------------------------------
export const AGES = ['5 to 7 years', '8 and 9 years', '10 and 11 years', '12 and 13 years', '14 and 15 years'];
const TIMES = [12.4, 11.1, 10.2, 9.45, 8.75], TALL = [0.68, 0.76, 0.83, 0.9, 0.96];
export const GROUPS = Array.from({ length: 10 }, (_, i) => ({ no: i, age: i >> 1, girls: i % 2 === 0, name: `${i % 2 ? 'Boys' : 'Girls'}, ${AGES[i >> 1]}`, kids: [] }));
export const KIDS = [];
{
  const r = mulberry32(0x60a1);
  for (const g of GROUPS) for (let n = 0; n < (g.no < 7 ? 6 : 5); n++) { const k = { no: KIDS.length, group: g.no, girl: g.girls, tall: TALL[g.age] + (r() - 0.5) * 0.07, time: TIMES[g.age] - (g.girls ? 0 : 0.18 + 0.08 * g.age) + (r() - 0.45) * 1.9 * (1 - g.age * 0.08), shirt: Math.floor(r() * 10), pants: Math.floor(r() * 5), hair: Math.floor(r() * 6), skin: Math.floor(r() * 4), mood: r(), ph: r() * TAU }; g.kids.push(k); KIDS.push(k); }
}
/** How somebody gets away and goes on: metres from the start `t` seconds after the clap. They come to a stop behind the finish. */
function runner(kid, lane, T, no) {
  const react = 0.18 + 0.22 * part(kid.no, no, 3) + (kid.group < 2 ? 0.25 * part(kid.no, no, 4) : 0), soft = 0.7 + 0.3 * part(kid.no, no, 5), t = T - react; return { kid, lane, T, react, soft, V: FAR / (t - soft * (1 - Math.exp(-t / soft))), place: 0, stop: 0.95 + 0.2 * part(kid.no, no, 6) };
}
export function metres(r, t) {
  const x = Math.min(t, r.T) - r.react; if (x <= 0) return 0; const s = r.V * (x - r.soft * (1 - Math.exp(-x / r.soft))); if (t <= r.T) return s;
  const v = r.V * (1 - Math.exp(-x / r.soft)); return s + v * r.stop * (1 - Math.exp(-(t - r.T) / r.stop));
}
export const speed = (r, t) => { const x = Math.min(t, r.T) - r.react; return x <= 0 ? 0 : r.V * (1 - Math.exp(-x / r.soft)) * (t > r.T ? Math.exp(-(t - r.T) / r.stop) : 1); };

/** All races of the day, one after the other: { no, final, group, heat, gun (time of day), run: [runner …], first, last: seconds }. */
export const RACES = (() => {
  const all = [], add = (g, final, heat, gun, list) => {
    const no = all.length, run = list.map((k, i) => runner(k, i + (list.length < 4 && no % 2 ? 1 : 0), Math.round((k.time + (part(k.no, no, 1) - 0.5) * 0.5 - (final ? 0.12 : 0)) * 100) / 100, no));
    [...run].sort((a, b) => a.T - b.T).forEach((r, i) => { r.place = i + 1; }); const q = { no, final, group: g.no, heat, gun, run, first: Math.min(...run.map((r) => r.T)), last: Math.max(...run.map((r) => r.T)) }; all.push(q); return q;
  };
  const heats = GROUPS.map((g) => [0, 1].map((h) => add(g, false, h, HEATS + (g.no * 2 + h) * EACH, g.kids.filter((_, i) => i % 2 === h))));
  GROUPS.forEach((g, i) => { const best = heats[i].flatMap((q) => q.run).sort((a, b) => a.T - b.T).slice(0, LANES).map((r) => r.kid); g.final = add(g, true, 0, FINALS + i * EACH_FINAL, [best[2], best[0], best[1], best[3]]); g.medals = [1, 2, 3].map((n) => g.final.run.find((r) => r.place === n)); });
  return all;
})();
/** The fastest girl and the fastest boy of the finals: they get the cup. */
export const FASTEST = [true, false].map((girls) => GROUPS.filter((g) => g.girls === girls).map((g) => g.medals[0]).sort((a, b) => a.T - b.T)[0]);

const COMES = 170, LINES = 46;                                           // seconds before the clap: they gather beside the start; they go to their lanes
/** The race one can see now: from when its runners gather until they have gone. */
export const raceAt = (T) => RACES.find((q) => T >= q.gun - COMES && T < q.gun + q.last + 62) || null;
export const nextRace = (T) => RACES.find((q) => q.gun > T) || null;
/** 0..1: how much there is to shout about. */
export const thrill = (T) => { const q = raceAt(T); if (!q) return 0; const t = T - q.gun; return t < 0 ? 0 : t < q.last ? 0.55 + 0.45 * ease(t / q.first) : 1 - ease((t - q.last) / 6); };

/** Runner i of a race at time of day T: { l, w, a (the way they look), v, way (metres so far, for their steps), does, alpha, t (since the clap) }; null while not there. */
export function runnerAt(q, i, T, o) {
  const r = q.run[i], t = T - q.gun, W = laneW(r.lane), wait = { l: 9.6 + i * 1.15, w: 5.1 + 0.5 * (i % 2) }; if (t < -COMES || t > q.last + 62) return null;
  o.t = t; o.alpha = 1; o.v = 0; o.way = 0; o.does = 'wait';
  if (t < -LINES + i * 0.7) { o.l = wait.l; o.w = wait.w; o.a = look(-0.3, -1) + 0.5 * Math.sin(T * 0.25 + r.kid.ph); o.alpha = clamp01((t + COMES - i) / 1.5); return o; }
  if (t < 0 || metres(r, t) <= 0) {
    // round behind the line, then into the lane
    const s = (t + LINES - i * 0.7) * 1.15, pts = [[wait.l, wait.w], [START - 1.7, 3.4], [START - 1.5, W], [START - 0.28, W]]; let gone = s;
    for (let j = 1; j < pts.length; j++) { const [al, aw] = pts[j - 1], [bl, bw] = pts[j], d = Math.hypot(bl - al, bw - aw); if (gone < d) { o.l = mix(al, bl, gone / d); o.w = mix(aw, bw, gone / d); o.a = look(bl - al, bw - aw); o.v = 1.15; o.way = s; o.does = 'walk'; return o; } gone -= d; }
    o.l = START - 0.28; o.w = W; o.a = RUN; o.does = t > -9 ? 'ready' : 'stand'; return o;
  }
  const s = metres(r, t), v = speed(r, t), end = r.T + 5.2 + 2 * part(r.kid.no, q.no, 8);
  o.l = START - 0.28 * clamp01(1 - s) + s; o.w = W; o.a = RUN; o.v = v; o.way = s;
  if (t < end) { o.does = t < r.T || v > 1.1 ? 'run' : r.place === 1 ? 'cheer' : r.kid.mood < 0.6 ? 'puff' : 'stand'; return o; }
  // off the track and along the slope to the others
  const l0 = START + metres(r, end), go = (t - end) * 1.25, side = 4.1 + 0.4 * r.lane, d1 = side - W; o.v = 1.25; o.way = go; o.does = 'walk';
  if (go < d1) { o.l = l0; o.w = W + go; o.a = look(0, 1); } else { const x = go - d1; o.l = l0 - x; o.w = side; o.a = look(-1, 0); o.alpha = clamp01((16 + r.lane * 1.5 - x) / 2); }
  return o.alpha > 0 ? o : null;
}

/** Children who warm up on the football field: short sprints and a walk back. */
export const WARMING = 5;
export function warmingAt(i, T, o) {
  if (T < OPENS + 600 || T > FINALS + 1500) return null; const v = 3.6 + 0.8 * part(i, 1, 51), D = 20 + 8 * part(i, 2, 51), c = D / v + 3 + D / 1.2 + 9, x = (T + i * 17.3) % c, l0 = 14 + 5 * part(i, 3, 51); o.w = 21 + i * 1.7; o.alpha = clamp01((T - OPENS - 600) / 3) * clamp01((FINALS + 1500 - T) / 3); o.t = 9; o.does = 'walk';
  const out = D / v, back = D / 1.2; if (x < out) { o.l = l0 + D * (x / out); o.v = v * Math.min(1, ease(x / 1.2) + 0.25); o.way = x * v; o.a = RUN; o.does = 'run'; } else if (x < out + 3) { o.l = l0 + D; o.a = RUN; o.v = 0; o.does = 'stand'; o.way = 0; } else if (x < out + 3 + back) { const y = x - out - 3; o.l = l0 + D - y * 1.2; o.a = look(-1, 0); o.v = 1.2; o.way = y * 1.2; } else { o.l = l0; o.a = look(0.2, -1); o.v = 0; o.does = 'stand'; o.way = 0; }
  return o;
}

/** Who gives the start: { up: 0..1 how high the clapper is held }. */
export function starterAt(T) { const q = raceAt(T); if (!q) return { up: 0 }; const t = T - q.gun; return { up: t < 0 ? ease((t + 7) / 1.2) : 1 - ease((t - 0.9) / 0.8), shut: t >= 0 && t < 1.6 }; }

// ---- medals ------------------------------------------------------------------------------------------------------------------------------------------------
/** What happens on the podium: { n: which group (10: the two fastest of all), x: seconds, on: [who on step 1, 2, 3], cup }. */
export function prizeAt(T) {
  const n = Math.floor((T - PRIZE) / EACH_PRIZE), x = (T - PRIZE) % EACH_PRIZE; if (T < PRIZE || n > GROUPS.length) return null; const cup = n === GROUPS.length; return { n, x, cup, on: cup ? [FASTEST[0], FASTEST[1]] : GROUPS[n].medals, name: cup ? 'The fastest girl and the fastest boy' : GROUPS[n].name };
}
export const PRIZE_ENDS = PRIZE + (GROUPS.length + 1) * EACH_PRIZE;
export const STEPS = [{ l: 0, z: 0.6 }, { l: 1.05, z: 0.4 }, { l: -1.05, z: 0.25 }];
/** The one for step i: walks up from the side, gets the medal, waves, walks off on the other side. */
export function winnerAt(c, i, o) {
  const s = c.cup ? { l: i ? -0.27 : 0.27, z: STEPS[0].z } : STEPS[i], from = 5.5 + i * 0.9, t = c.x - 2 - (c.on.length - 1 - i) * 3, v = 1.1, on = from / v, off = EACH_PRIZE - 12 - i * 1.2; o.alpha = clamp01(t / 1.5) * clamp01((EACH_PRIZE - 1.5 - c.x) / 1.5); if (o.alpha <= 0) return null;
  o.l = PODIUM.l + s.l; o.w = PODIUM.w; o.z = 0; o.v = 0; o.way = 0; o.medal = t > on + 14 + (c.on.length - i) * 6; o.does = 'stand'; o.a = look(0, 1);
  if (t < on) { o.l += from - t * v; o.v = v; o.way = t * v; o.a = look(-1, 0); o.does = 'walk'; o.z = s.z * ease((t - on + 0.9) / 0.8); } else if (c.x > off) { const y = (c.x - off) * v; o.l -= y; o.v = v; o.way = y; o.a = look(-1, 0); o.does = 'walk'; o.z = s.z * (1 - ease(y / 0.8)); } else { o.z = s.z; if (o.medal && ((c.x > 52 && c.x < 68) || (c.x > 90 && c.x < 101))) o.does = 'cheer'; }
  return o;
}

// ---- those who watch, eat and wait -------------------------------------------------------------------------------------------------------------------------
/** Groups of people, painted together. `zone`: track, podium, desk or yard. Places in a group are metres in the picture from its middle. */
export const CROWD = [], ZONES = { track: 0, podium: 0, desk: 0, yard: 0 };
{
  const r = mulberry32(0x51c4), group = (zone, kind, l, w, more = {}) => { const g = { id: CROWD.length, zone, kind, l, w, all: [], pic: null, ...more }; CROWD.push(g); return g; };
  const at = (g, l, w, a, does) => { const [p, q] = inPicture(l, w); g.all.push({ p, q, l, w, a, does, no: 0, look: r(), ph: r() * 60, hue: r(), small: r() }); };
  for (let i = 0; i < 11; i++) { const g = group('track', 'watch', 15.5 + i * 4.6, 5.9); for (let j = 0; j < 4; j++) at(g, -1.5 + j + (r() - 0.5) * 0.4, (r() - 0.5) * 0.8, look((r() - 0.7) * 0.9, -1), 'watch'); }
  for (let i = 0; i < 8; i++) { const g = group('track', 'watch', 19 + i * 5.4, 7.9); for (let j = 0; j < 3; j++) at(g, -1.2 + j * 1.2 + (r() - 0.5) * 0.4, (r() - 0.5) * 0.7, look((r() - 0.7) * 0.9, -1), 'watch'); }
  for (let i = 0; i < 8; i++) { const g = group('track', 'watch', 18 + i * 5.2, -3.9); for (let j = 0; j < 3; j++) at(g, -1.1 + j * 1.1 + (r() - 0.5) * 0.4, (r() - 0.5) * 0.5, look((r() - 0.7) * 0.9, 1), 'watch'); }
  for (let i = 0; i < 10; i++) { const m = 0.35 + (i % 5) * 0.6, R = i < 5 ? 5.4 : 7.6, g = group('podium', 'watch', PODIUM.l + Math.cos(m) * R, PODIUM.w + Math.sin(m) * R); for (let j = 0; j < 4; j++) at(g, (r() - 0.5) * 2.2, (r() - 0.5) * 1.3, look(-Math.cos(m) + (r() - 0.5) * 0.4, -Math.sin(m)), 'watch'); }
  for (let i = 0; i < 2; i++) { const g = group('desk', 'queue', DESK.l + 0.4 + i * 0.4, DESK.w + 2.2 + i * 2.6); for (let j = 0; j < 5; j++) at(g, (j % 2 ? 0.7 : -0.6) + (r() - 0.5) * 0.5, -0.9 + j * 0.45, look((r() - 0.5) * 0.4, -1), 'queue'); }
  for (const t of TABLES) { const g = group('yard', 'table', t.l, t.w, { table: t }); for (let j = 0; j < 6; j++) at(g, (j % 3 - 1) * 0.68, j < 3 ? -0.6 : 0.6, look(0, j < 3 ? 1 : -1), 'sit'); }
  STANDS.forEach((s, stand) => { const g = group('yard', 'queue', s.l, s.w + 2.7, { stand }); for (let j = 0; j < 5; j++) at(g, (j % 2 ? 0.7 : -0.7) + (r() - 0.5) * 0.4, -0.7 + (j >> 1) * 0.9 + r() * 0.2, look((r() - 0.5) * 0.5, -1), 'queue'); });
  for (let i = 0; i < 4; i++) { const g = group('yard', 'watch', 38 - (i % 2) * 1.5 + i, 95 + i * 4.8); for (let j = 0; j < 4; j++) { const m = j * 1.57 + r() * 0.6; at(g, Math.cos(m) * 0.75, Math.sin(m) * 0.75, look(-Math.cos(m), -Math.sin(m)), 'watch'); } }
  for (const zone of Object.keys(ZONES)) { const all = CROWD.filter((g) => g.zone === zone).flatMap((g) => g.all.map((m) => ({ m, n: r() * (g.w > 7 && zone === 'track' ? 1.4 : 1) }))).sort((a, b) => a.n - b.n); all.forEach(({ m }, i) => { m.no = i; }); ZONES[zone] = all.length; }
}
/** 0..1: is number `no` there, when `n` people are? */
export const here = (no, n) => clamp01((n - no) / 2);

/** How many are there in all, until the town knows its own people. */
const FULL = [[OPENS - 600, 0], [OPENS + 900, 60], [HEATS, 110], [hm(18), 135], [hm(19), 140], [PRIZE_ENDS, 120], [hm(20, 15), 60], [CLOSES, 6], [CLOSES + 240, 0]];
export function curve(T) { for (let i = 1; i < FULL.length; i++) if (T < FULL[i][0]) { const [a, x] = FULL[i - 1], [b, y] = FULL[i]; return T < a ? 0 : x + ((y - x) * (T - a)) / (b - a); } return 0; }
/** `n` people who are not running: how many of them are where. */
export function spread(T, n, o = {}) {
  o.desk = T > OPENS - 300 && T < HEATS + 300 ? Math.min(9, n * 0.3) : 0; o.podium = 0; o.track = 0; const rest = n - o.desk;
  if (T < HEATS - 420) o.track = rest * 0.25; else if (T < PRIZE - 200) o.track = rest * 0.72; else if (T < PRIZE_ENDS) o.podium = rest * 0.72;
  for (const z of ['track', 'podium']) o[z] = Math.min(ZONES[z], o[z]); o.yard = Math.min(ZONES.yard, rest - o.track - o.podium); return o;
}
/** In the morning break the pupils come and look at what is being put up. */
export const pupils = (T) => 26 * clamp01((T - BREAK[0]) / 120) * clamp01((BREAK[1] - T) / 120);

/** The helpers: from the lorry to what is being put up, and back. */
export const HELPERS = 6;
export function helperAt(i, T, o) {
  const away = T > DOWN; if (!away && (T < UP || T > READY)) return null; const near = i < 3, min = (T - (away ? DOWN : UP)) / 60, mine = THINGS.filter((t) => near === (t.w < 60)).sort((a, b) => (away ? a.down - b.down : a.up - b.up)), k = Math.max(0, mine.findIndex((t) => (away ? t.down : t.up) + 7 > min)), goal = mine[k] || mine[0];
  const from = near ? { l: 78, w: 5.2 } : { l: LORRY.l + 5, w: LORRY.w + 2.4 }, tl = goal.l + (part(i, goal.up, 91) - 0.5) * 2.4, tw = goal.w + (goal === GATE ? 3.6 : 2.4), via = near ? { l: mix(from.l, tl, 0.25), w: Math.max(5.2, tw) } : { l: goal.l > 34 || goal.l < 20 ? goal.l : 17.4, w: tw };
  const pts = [from, via, { l: tl, w: tw }], d1 = Math.hypot(via.l - from.l, via.w - from.w), d2 = Math.hypot(tl - via.l, tw - via.w), len = d1 + d2, v = 1.1, c = 2 * (len / v + 8), x = (T + i * c * 0.31) % c, back = x >= len / v + 8, stop = (x > len / v && !back) || x > 2 * len / v + 8;
  const s = back ? Math.max(0, len - (x - len / v - 8) * v) : Math.min(len, x * v), a = s < d1 ? pts[0] : pts[1], b = s < d1 ? pts[1] : pts[2], f = s < d1 ? s / (d1 || 1) : (s - d1) / (d2 || 1), e = back ? -1 : 1;
  o.l = mix(a.l, b.l, f); o.w = mix(a.w, b.w, f); o.a = look((b.l - a.l) * e, (b.w - a.w) * e); o.v = stop ? 0 : v; o.way = s; o.load = back === away ? 1 : 0; o.alpha = clamp01((T - (away ? DOWN : UP)) / 3) * clamp01(((away ? GONE : READY) - T) / 3); return o;
}
