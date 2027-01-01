/**
 * A day at the Seebad Kilchberg, without drawing anything: how many people are there, where they lie, sit and swim, who jumps from the tower and when.
 * Places are metres east of 2684000 and north of 1241000 (LV95) and above 400 m, as in pipeline/seebad.py. The rafts are where the aerial photo of 2022 shows
 * them, the octopus where a photo of the municipality from 2021 shows it.
 */
import { project } from '../town/net.js?v=33.12';

export const WATER = 5.95;                                               // the level of the lake
/** A place in the picture: { u, v, d16 }. */
export const at = (e, n, z = WATER, o = {}) => project(e + 220, n - 890, z, o);
/** The direction (de, dn) on the ground as an angle in the picture: 0 to the right, a quarter turn towards the viewer. */
export const angle = (de, dn) => Math.atan2(de * 0.9781 - dn * 0.2079, de * 0.2079 + dn * 0.9781);

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x), mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);

/** Rafts of light planks: middle and the way their long side points. */
export const RAFTS = [{ e: 341.9, n: 477.35, a: angle(0.595, -0.804) }, { e: 369.55, n: 438.55, a: angle(0.595, -0.804) }];
export const OCTOPUS = { e: 357.6, n: 439.6 };
/** Yellow buoys: up to here one swims. */
export const BUOYS = [[355.1, 486.6], [368.6, 470], [379.1, 458], [383.7, 438.6], [380.9, 417.4]];
export const JETTY = [[311, 464.2, 6.9], [331.4, 475, 6.9]];
/** The volleyball court on the upper lawn: its middle, half its length and half its width in metres. */
export const COURT = { mid: [269, 465.5, 7.8], long: [-0.542 * 7.2, 0.84 * 7.2], wide: [0.84 * 3.9, 0.542 * 3.9] };

/** The rafts, the octopus and the buoys are out from May to September. Without a real date it is always summer. */
export function isSeason(clock) { if (!clock || clock.clockMode === 'deterministic' || !Number.isInteger(clock.month)) return true; return clock.month >= 5 && clock.month <= 9 && !(clock.month === 9 && clock.dayOfMonth > 20); }
/** 09:00 to 21:00 in June, July and August, otherwise until 19:00. */
export function isOpen(clock) { if (!clock || clock.clockMode === 'deterministic' || !Number.isFinite(clock.zurichSecOfDay)) return true; const h = clock.zurichSecOfDay / 3600; return h >= 9 && h < (clock.month >= 6 && clock.month <= 8 ? 21 : 19); }

const BUSY = [[9, 0.06], [10, 0.18], [11, 0.36], [12, 0.55], [13, 0.78], [14.5, 1], [16, 0.96], [17.5, 0.7], [19, 0.3], [20.5, 0.05], [21, 0]];
/** How full it is, 0..1: by the hour, the warmth and the day of the week. */
export function busy(clock, weather, level) {
  if (level < 2) return 0;
  const live = clock && clock.clockMode !== 'deterministic' && Number.isFinite(clock.zurichSecOfDay), h = live ? clock.zurichSecOfDay / 3600 : 15;
  let f = 0; for (let i = 1; i < BUSY.length; i++) if (h >= BUSY[i - 1][0] && h <= BUSY[i][0]) f = BUSY[i - 1][1] + (BUSY[i][1] - BUSY[i - 1][1]) * ((h - BUSY[i - 1][0]) / (BUSY[i][0] - BUSY[i - 1][0]));
  const warm = weather && Number.isFinite(weather.temperatureC) ? clamp01((weather.temperatureC - 15) / 11) : 0.85, cloud = weather && weather.condition === 'cloudy' ? 0.55 : 1, week = !live || clock.dayOfWeek === 0 || clock.dayOfWeek === 6 ? 1 : 0.72;
  return f * warm * cloud * week;
}

/** Where people spread their towels: east, north, height, and 1 where it is not grass. Clear of trees, tables and boulders. In this order they fill up. */
const SPOTS = [
  [345.7, 405.2, 6.69, 1], [333.9, 398.4, 7.26, 0], [317.8, 411.0, 7.64, 0], [314.6, 423.3, 7.52, 0], [305.5, 406.1, 7.81, 0], [332.2, 420.7, 6.76, 1], [332.6, 432.5, 6.45, 1],
  [306.8, 439.0, 7.58, 0], [332.9, 405.5, 7.25, 0], [296.2, 459.1, 7.5, 1], [345.4, 394.6, 6.74, 1], [342.7, 412.5, 6.67, 1], [326.9, 430.1, 6.91, 1], [298.5, 460.5, 7.5, 1],
  [324.0, 392.9, 7.47, 0], [310.7, 418.6, 7.63, 0], [325.8, 402.4, 7.57, 0], [329.6, 401.2, 7.42, 0], [293.7, 460.3, 7.5, 1], [335.1, 427.3, 6.6, 1], [304.3, 408.7, 7.81, 0],
  [336.1, 425.0, 6.61, 1], [324.6, 397.3, 7.46, 0], [299.2, 463.5, 7.5, 1], [330.9, 434.2, 6.62, 1], [338.5, 423.7, 6.47, 1], [308.9, 406.5, 7.79, 0], [334.0, 418.1, 6.75, 1],
  [315.3, 426.3, 7.48, 0], [337.0, 401.5, 7.06, 0], [347.2, 396.6, 6.71, 1], [330.6, 412.7, 7.11, 0], [300.3, 418.6, 7.74, 0], [344.9, 400.7, 6.75, 1], [333.7, 402.1, 7.23, 0],
  [324.1, 423.8, 7.15, 0], [314.1, 405.3, 7.74, 0], [334.3, 430.8, 6.43, 1], [322.0, 404.5, 7.64, 0], [340.2, 417.7, 6.65, 1], [330.2, 424.1, 6.78, 1], [305.9, 431.4, 7.66, 0],
  [310.0, 427.3, 7.61, 0], [301.5, 427.3, 7.7, 0], [343.5, 410.0, 6.68, 1], [329.2, 438.7, 6.45, 1], [327.3, 412.3, 7.29, 0], [325.3, 409.0, 7.5, 0], [302.4, 411.7, 7.8, 0],
  [299.0, 423.4, 7.74, 0], [309.1, 423.6, 7.62, 0], [328.1, 428.3, 6.85, 1], [303.1, 436.0, 7.68, 0],
];
const part = (i, n) => { const s = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return s - Math.floor(s); };
/** Everybody on a towel: `kind` 0 on the back, 1 on the belly, 2 sitting; every third on the grass has a parasol. */
export const RESTING = SPOTS.map(([e, n, z, hard], i) => ({ i, e, n, z, hard: !!hard, a: angle(e - 330 + 26 * (part(i, 1) - 0.5), n - 455 + 26 * (part(i, 2) - 0.5)), kind: Math.floor(part(i, 3) * 3), shade: !hard && part(i, 4) < 0.42, pair: part(i, 5) < 0.4, came: part(i, 6), ...at(e, n, z) }));

/** In the pool: two swim lengths, the others stand in the water and play. */
export const LENGTHS = [[294.2, 483.6, 301.4, 471.2], [290.6, 481.6, 297.9, 469.2]];
export const PADDLING = [[279.6, 475.4], [282.4, 472.6], [284.6, 477.2], [281.8, 477.6], [288.6, 474.6], [294.4, 466.8], [292.4, 470.4], [297.6, 467.8]].map(([e, n], i) => ({ i, e, n, a: part(i, 7) * 6.28, small: i % 3 === 0 }));
/** In the shallow water between the jetties. */
export const WADING = [[321.4, 461.2], [324.2, 463], [327.8, 455.2], [333.4, 441], [337.4, 433.6]].map(([e, n], i) => ({ i, e, n, a: part(i, 8) * 6.28, small: i % 2 === 1 }));
/** Round trips in the lake: middle, two radii, seconds for one round. */
export const ROUNDS = [[360, 458, 9, 6.5, 74], [372, 452, 6, 10, 82], [346, 446, 7, 5, 60]];

// ---- the tower
const FOOT = [354.54, 465.41], TIP = [353.53, 470.46], IN = [353.13, 472.47], LADDER = [351.55, 468.1], EDGE = [351.95, 467.4], DECK = 6.57, BOARD = 9.08;
const WAYS = [
  [6.44, 8, 'under', 'In the water', [...IN, WATER], [...IN, WATER]], [8, 15.4, 'swims', 'Swimming back to the ladder', [...IN, WATER], [...LADDER, WATER]],
  [15.4, 17.2, 'climbs', 'Climbing onto the platform', [...LADDER, WATER], [...EDGE, DECK]], [17.2, 18.9, 'walks', 'On the platform', [...EDGE, DECK], [352.5, 465.1, DECK]], [18.9, 20.3, 'walks', 'On the platform', [352.5, 465.1, DECK], [353.9, 463.8, DECK]], [20.3, 21.2, 'walks', 'On the platform', [353.9, 463.8, DECK], [354.73, 464.48, DECK]],
  [21.2, 24.7, 'climbs', 'Climbing up the tower', [354.73, 464.48, DECK], [...FOOT, 8.96]], [24.7, 26.9, 'walks', 'Walking onto the board', [...FOOT, 8.96], [...TIP, BOARD]], [26.9, 28.6, 'bounces', 'About to jump', [...TIP, BOARD], [...TIP, BOARD]], [28.6, 29.44, 'jumps', 'Jumping', [...TIP, BOARD], [...IN, WATER]],
];
export const ROUND = 23;                                                 // seconds from one jump to the next of the same person
/** Diver 0 or 1: { stage, sub, e, n, z, f (0..1 of this stage), de, dn }. One of the two reaches the water every 11.5 seconds. */
export function diverAt(i, t, o = {}) {
  let s = ((((t + i * 11.5) % ROUND) + ROUND) % ROUND); if (s < 6.44) s += ROUND;
  const w = WAYS.find((q) => s < q[1]) || WAYS[WAYS.length - 1], f = clamp01((s - w[0]) / (w[1] - w[0])), p = mix(w[4], w[5], f);
  o.stage = w[2]; o.sub = w[3]; o.f = f; o.e = p[0]; o.n = p[1]; o.z = w[2] === 'jumps' ? BOARD + 0.55 * 4 * f * (1 - f) + (WATER - BOARD) * f * f : p[2]; o.de = w[5][0] - w[4][0]; o.dn = w[5][1] - w[4][1]; return o;
}

// ---- the low board on the other side of the platform
const LOW = [[...LADDER, WATER], [...EDGE, DECK], [352.2, 465.6, DECK], [352.55, 465.2, DECK + 0.35], [354.6, 461.6, DECK + 0.42], [355.4, 460.2, WATER]];
const LOWS = [[0, 1.6, 'climbs', 0, 1], [1.6, 3, 'walks', 1, 2], [3, 3.6, 'walks', 2, 3], [3.6, 6.8, 'walks', 3, 4], [6.8, 8.2, 'bounces', 4, 4], [8.2, 8.75, 'jumps', 4, 5], [8.75, 10.2, 'under', 5, 5], [10.2, 23, 'swims', 5, 0]];
export function hopperAt(t, o = {}) {
  const s = (((t + 4) % ROUND) + ROUND) % ROUND, w = LOWS.find((q) => s < q[1]), f = (s - w[0]) / (w[1] - w[0]), a = LOW[w[3]], b = LOW[w[4]], p = mix(a, b, f);
  o.stage = w[2]; o.f = f; o.e = p[0]; o.n = p[1]; o.z = p[2]; if (o.stage === 'jumps') o.z = a[2] + 0.45 * 4 * f * (1 - f) + (b[2] - a[2]) * f * f;
  if (o.stage === 'swims') { const out = Math.sin(Math.PI * f) * 4.6; o.e -= out * 0.86; o.n -= out * 0.51; }      // round the corner of the platform
  o.de = b[0] - a[0]; o.dn = b[1] - a[1]; return o;
}

// ---- the slide
const CHUTE = [[322.1, 443.75], [322.7, 445.8], [323.75, 447.3], [325.4, 447.95], [328.3, 448], [330, 448.75], [330.95, 450.4], [331, 452.1], [330.2, 453.5], [329.3, 455]], RUN = [0];
for (let i = 1; i < CHUTE.length; i++) RUN.push(RUN[i - 1] + Math.hypot(CHUTE[i][0] - CHUTE[i - 1][0], CHUTE[i][1] - CHUTE[i - 1][1]));
export const SPLASH = [328.6, 456.1];
/** A child on the slide every 13 seconds: { stage: 'slides' | 'splash' | 'wades' | 'waits', … }. */
export function sliderAt(t, o = {}) {
  const s = ((t % 13) + 13) % 13; o.nth = Math.floor(t / 13);
  if (s < 1.6) { o.stage = 'waits'; o.f = s / 1.6; o.e = 321.7; o.n = 443.2; o.z = 9.46; o.de = 0.3; o.dn = 1; return o; }
  if (s < 5.4) {
    const f = (s - 1.6) / 3.8, d = RUN[RUN.length - 1] * (0.35 * f + 0.65 * f * f); let i = 1; while (i < RUN.length - 1 && RUN[i] < d) i++;
    const g = (d - RUN[i - 1]) / (RUN[i] - RUN[i - 1]), a = CHUTE[i - 1], b = CHUTE[i]; o.stage = 'slides'; o.f = f; o.e = a[0] + (b[0] - a[0]) * g; o.n = a[1] + (b[1] - a[1]) * g; o.z = Math.max(6.2, 9.46 - (3.3 * d) / RUN[RUN.length - 1]); o.de = b[0] - a[0]; o.dn = b[1] - a[1]; return o;
  }
  const f = (s - 5.4) / 7.6; o.stage = f < 0.2 ? 'splash' : 'wades'; o.f = f < 0.2 ? f / 0.2 : (f - 0.2) / 0.8; const w = f < 0.2 ? 0 : o.f; o.e = SPLASH[0] - 9.4 * w; o.n = SPLASH[1] + 0.6 * w; o.z = WATER; o.de = -1; o.dn = 0.05; return o;
}
