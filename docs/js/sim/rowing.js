/**
 * Two things on the lake, without drawing anything:
 *   - rowing crews from the clubs at the Mythenquai, beside Wollishofen, who train early in the morning. An eight is trained by somebody who stands in a small
 *     motorboat with a megaphone. The crews keep to the rules of the lower lake: up the lake along the shore, outside the moored boats, and back far out. The
 *     megaphone may only be used towards the open lake, so the motorboat always drives between the crew and the shore;
 *   - people on paddle boards on warm days. They start at the shore, go round their bay a few times with a rest now and then, and come back.
 *
 * Places are metres in the plane of the lake as the picture shows it, as in lake_events.js. Everything follows from the time alone: the same second, the same picture.
 */
import { hashCoords, mulberry32 } from './rng.js?v=33.10';
import { guestOf, layWay, smooth } from './lake_events.js?v=33.10';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), at_ = (h, m) => h * 3600 + m * 60, part = (a, b, c) => hashCoords(a, b, c) / 4294967296;

// ---------------------------------------------------------------------------------------------------------------- the ways of the crews

/** Up the lake: 30 to 50 metres from the shore, farther out where boats lie at their buoys. */
const UP = [[3059, 996], [3003, 935], [2922, 909], [2842, 885], [2765, 919], [2705, 979], [2644, 1038], [2578, 1092], [2509, 1143], [2448, 1201], [2390, 1264], [2327, 1321], [2259, 1372], [2190, 1421], [2121, 1471], [2051, 1520], [1980, 1567], [1897, 1581], [1819, 1610], [1757, 1668], [1695, 1727], [1625, 1775], [1560, 1830], [1497, 1887], [1429, 1938], [1351, 1972], [1286, 2026], [1216, 2075]];
/** Down the lake: about 200 metres from the shore. */
const DOWN = [[1216, 2263], [1288, 2220], [1355, 2168], [1420, 2115], [1482, 2058], [1543, 1999], [1611, 1950], [1691, 1926], [1769, 1894], [1834, 1840], [1893, 1779], [1953, 1720], [2017, 1665], [2083, 1612], [2152, 1565], [2224, 1521], [2299, 1481], [2377, 1449], [2453, 1414], [2523, 1367], [2584, 1309], [2650, 1256], [2718, 1207], [2782, 1151], [2853, 1106], [2936, 1098], [3018, 1108], [3100, 1122]];
const ALONG = layWay([[3240, 1160], ...UP, [1150, 2130]]), BACK = layWay([[1130, 2290], ...DOWN, [3190, 1140]]);
const nearest = (way, x) => { let lo = 0, hi = way.len; const up = way.at(0).x < way.at(way.len).x; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (way.at(m).x < x === up) lo = m; else hi = m; } return lo; };
/** Points beside a way, `w` metres to the right of who follows it, every `step` metres. */
const beside = (way, w, from, to, step = 60) => { const n = Math.max(2, Math.round((to - from) / step)); return Array.from({ length: n + 1 }, (_, i) => { const q = way.at(from + ((to - from) * i) / n); return [q.x - q.dy * w, q.y + q.dx * w]; }); };
/** A lane: up the lake `a` metres farther out than the middle, across at `x`, and down the lake `b` metres nearer to the shore. */
function lane(a, b, x) {
  const s0 = nearest(ALONG, x), s1 = nearest(BACK, x) + 62, up = beside(ALONG, -a, 0, s0), down = beside(BACK, -b, s1, BACK.len), p = up[up.length - 1], q = down[0], mid = (f, l = 0) => { const e = ALONG.at(s0); return [p[0] + (q[0] - p[0]) * f + e.dx * l, p[1] + (q[1] - p[1]) * f + e.dy * l]; };
  const way = layWay([[up[0][0] + 80, up[0][1] + 60], ...up, mid(0.25, 30), mid(0.5, 36), mid(0.74, 24), ...down, [down[down.length - 1][0] + 80, down[down.length - 1][1] + 16]]);
  let turn = 0, best = 1e9; const m = mid(0.5, 36); for (let s = 0; s < way.len; s += 2) { const e = way.at(s), d = Math.hypot(e.x - m[0], e.y - m[1]); if (d < best) { best = d; turn = s; } }
  return { way, turn };
}

// ---------------------------------------------------------------------------------------------------------------- how a crew rows

/**
 * The whole outing of a crew, second by second: metres along the way, strokes so far, how hard they pull. `plan`: [seconds, metres per second, strokes per
 * minute] over and over; before the turn they slow down, there they rest for `rest` seconds, and then they go home.
 */
function outing({ way, turn }, plan, rest) {
  const S = [0], P = [0], E = [1]; let s = 0, v = plan[0][1], phase = 0, eff = 1, i = 0, left = plan[0][0], lies = 0, back = false;
  while (s < way.len && S.length < 4000) {
    let [, want, rate] = plan[i]; if (--left <= 0) { i = (i + 1) % plan.length; left = plan[i][0]; }
    const togo = turn - s;
    if (!back && togo < 150) { want = Math.min(want, Math.max(0.12, Math.sqrt(Math.max(0, togo) * 0.085))); rate = togo > 14 ? Math.min(rate, 17) : 0; if (togo < 1) { want = 0; v *= 0.5; if (++lies > rest) { back = true; i = 0; left = plan[0][0]; } } } else if (back && s - turn < 96) { want = Math.min(want, 1.5); rate = Math.min(rate, 17); }
    v += clamp(want - v, rate ? -0.12 : -0.045, 0.14); s += Math.max(0, v); eff += clamp((rate ? 1 : 0) - eff, -0.5, 0.34);
    // the blades stop only with the arms stretched away from the body: just after a stroke
    if (rate) phase += rate / 60; else if ((phase % 1) < 0.55 || (phase % 1) > 0.62) phase += Math.min(0.2, ((0.58 - (phase % 1)) + 1) % 1);
    S.push(s); P.push(phase); E.push(clamp(eff, 0, 1));
  }
  const T = S.length - 1, get = (l, t) => { const q = clamp(t, 0, T - 1e-6), k = Math.floor(q); return l[k] + (l[k + 1] - l[k]) * (q - k); };
  return { way, turn, T, s: (t) => get(S, t), phase: (t) => get(P, t), effort: (t) => get(E, t) };
}
/** Steady work, then hard strokes, then nobody rows and they listen. */
const EIGHT = outing(lane(0, 0, 1216), [[70, 4.3, 20], [45, 5.2, 28], [22, 3.0, 0], [60, 4.3, 20], [30, 5.3, 30], [60, 4.0, 18]], 58);
const FAST = outing(lane(17, 30, 1330), [[80, 3.9, 21], [50, 4.5, 26], [16, 2.8, 0]], 34), SLOW = outing(lane(30, 42, 1640), [[90, 3.4, 21], [40, 3.9, 25], [18, 2.4, 0]], 40);

export const HULLS = {
  eight: { crew: 8, cox: true, L: 17.6, B: 0.58, seats: Array.from({ length: 8 }, (_, i) => -4.5 + i * 1.38), oars: 1, name: 'Eight' },
  four: { crew: 4, L: 13.2, B: 0.52, seats: [-2.6, -1.2, 0.2, 1.6], oars: 1, name: 'Four' },
  double: { crew: 2, L: 10.2, B: 0.42, seats: [-1.2, 0.35], oars: 2, name: 'Double scull' },
  single: { crew: 1, L: 8.2, B: 0.34, seats: [-0.5], oars: 2, name: 'Single scull' },
};

// ---------------------------------------------------------------------------------------------------------------- who is out on which day

export const OPEN = at_(5, 40), SHUT = at_(8, 50);
/** The eight sets out at these times. */
export const STARTS = [at_(6, 20), at_(6, 46)];
const LIGHT = [0, 0, 0, at_(6, 45), at_(6, 50), at_(6, 0), at_(5, 45), at_(5, 50), at_(6, 25), at_(7, 5), at_(7, 45)];      // from when on it is light enough for those without a motorboat beside them
const isCrossing = (c) => c.month === 8 && c.dayOfWeek === 0 && c.dayOfMonth >= 8 && c.dayOfMonth <= 14;
/** The eight trains every morning from April to September, but not on the day of the Seeüberquerung. */
export const isTrainingDay = (c) => !!c && c.month >= 4 && c.month <= 9 && !isCrossing(c);
/** Nobody rows in fog, in heavy rain, in a storm, or when it is freezing. */
export const isRough = (w) => !!w && (w.windSpeedKmh > 30 || w.wmoCode >= 95 || ((w.precipitationMm ?? w.precipMm) || 0) > 2 || w.condition === 'foggy' || w.condition === 'fog' || w.condition === 'snowy' || w.condition === 'snow' || w.temperatureC < 1);

let kept = { key: '', list: [] };
/** All crews of a morning: { id, kind, t0, out, look }. */
export function crewsOf(c) {
  if (!c || !(c.month >= 3 && c.month <= 10) || isCrossing(c)) return [];
  const key = `${c.month}|${c.dayOfMonth}|${c.dayOfWeek}`; if (kept.key === key) return kept.list;
  const list = [], day = c.month * 40 + c.dayOfMonth, rnd = mulberry32(hashCoords(day, 71, 3)), often = c.month < 4 || c.month > 9 ? 0.25 : c.dayOfWeek === 0 || c.dayOfWeek === 6 ? 0.8 : 0.55;
  if (isTrainingDay(c)) STARTS.forEach((t0, i) => list.push({ id: `eight:${i}`, kind: 'eight', t0, out: EIGHT, look: 0, coach: true }));
  for (let t = Math.max(LIGHT[c.month], at_(5, 50)), i = 0; t < at_(8, 0); t += 480, i++) {
    const a = rnd(), b = rnd(), e = rnd(), d = rnd();
    if (a < often * 0.7) list.push({ id: `fast:${i}`, kind: b < 0.45 ? 'four' : 'double', t0: t + e * 120, out: FAST, look: 1 + Math.floor(d * 3) });
    if (d < often) list.push({ id: `slow:${i}`, kind: 'single', t0: t + 130 + b * 120, out: SLOW, look: 1 + Math.floor(a * 3) });
  }
  kept = { key, list }; return list;
}

const F = {}, G = {};
/** A crew at second `t`: place, direction, `v`, `phase` (whole numbers: the blades go in), `effort` 0..1, `stage`; null when it is not here. */
export function crewAt(p, t, o = {}) {
  const u = t - p.t0; if (u < 0 || u > p.out.T) return null;
  const { way } = p.out, s = p.out.s(u), ph = p.out.phase(u), eff = p.out.effort(u), surge = 0.1 * eff * Math.sin((ph - 0.2) * 6.2832);
  const half = HULLS[p.kind].L * 0.42, bow = way.at(Math.min(way.len, s + surge + half), F), stern = way.at(Math.max(0, s + surge - half), G), cx = bow.x - stern.x, cy = bow.y - stern.y, cl = Math.hypot(cx, cy) || 1;      // a long boat lies across the bend, not along it
  way.at(s + surge, o); o.dx = cx / cl; o.dy = cy / cl; o.s = s; o.v = p.out.s(u + 0.5) - p.out.s(u - 0.5); if (u < 0.5) o.v *= 2; o.phase = ph; o.effort = eff; o.rate = (p.out.phase(u + 2) - p.out.phase(u - 2)) * 15;
  o.stage = Math.abs(s - p.out.turn) < 1.5 ? 'rests' : eff < 0.3 ? 'glides' : s < p.out.turn ? 'up' : 'down'; o.crew = p; return o;
}

const SIDE = 11.5;
/** How far the motorboat keeps to the side of the eight: always towards the shore. At the turn it falls back and changes over behind the crew. */
const besideAt = (s) => { const d = s - EIGHT.turn; return [SIDE * (1 - 2 * smooth((d - 8) / 60)), -2.5 - 17 * smooth((d + 10) / 24) * (1 - smooth((d - 62) / 60))]; };
const spot = (p, t, o) => { const u = clamp(t - p.t0, 0, EIGHT.T), s = EIGHT.s(u), [w, l] = besideAt(s), q = EIGHT.way.at(clamp(s + l, 0, EIGHT.way.len), o); const x = q.x - q.dy * w, y = q.y + q.dx * w; o.x = x; o.y = y; return o; }, A = {}, B = {};
/** The motorboat with the trainer beside the eight, or null. `aim`: where the crew is, seen from the boat (along it, to its right side); `calls`: speaks now. */
export function coachAt(p, t, o = {}) {
  const u = t - p.t0; if (!p.coach || u < 0 || u > EIGHT.T) return null;
  spot(p, t, o); spot(p, t - 1.2, A); spot(p, t + 1.2, B); const mx = B.x - A.x, my = B.y - A.y, v = Math.hypot(mx, my) / 2.4, f = smooth((v - 0.25) / 0.6), dx = o.dx * (1 - f) + (mx / (v * 2.4 || 1)) * f, dy = o.dy * (1 - f) + (my / (v * 2.4 || 1)) * f, l = Math.hypot(dx, dy) || 1;
  o.dx = dx / l; o.dy = dy / l; o.v = v; o.r = clamp(v / 5.4, 0, 1); const q = EIGHT.way.at(EIGHT.s(u), A), ex = q.x + q.dx * 1.2 - o.x, ey = q.y + q.dy * 1.2 - o.y, d = Math.hypot(ex, ey) || 1;
  o.aim = [(ex * o.dx + ey * o.dy) / d, (-ex * o.dy + ey * o.dx) / d]; o.call = callAt(p, u); o.calls = !!o.call; o.crew = p; return o;
}
/** What the trainer calls: more in the hard pieces and in the breaks. { n, at } while the megaphone is up, else null. */
function callAt(p, u) { const n = Math.floor(u / 6.5), r = part(n, Math.floor(p.t0 / 60), 5), lies = Math.abs(EIGHT.s(u) - EIGHT.turn) < 1.5, fast = EIGHT.phase(u + 1) - EIGHT.phase(u - 1) > 0.8; if (r > (lies ? 0.62 : fast ? 0.7 : 0.42)) return null; const at = u - n * 6.5 - 0.6 - r * 1.5; return at > -0.6 && at < 2.6 ? { n, at } : null; }

// ---------------------------------------------------------------------------------------------------------------- the people on paddle boards

/** Ways round a bay, first the place nearest to the shore; `from`: where the board goes into the water. The last one comes from the next bay outside the picture. */
const ROUNDS = [
  { from: [1014, 2182], pts: [[1023, 2200], [1040, 2184], [1057, 2167], [1074, 2150], [1091, 2133], [1108, 2116], [1125, 2099], [1142, 2082], [1160, 2066], [1179, 2054], [1191, 2039], [1190, 2045], [1190, 2068], [1180, 2085], [1163, 2101], [1146, 2118], [1129, 2135], [1112, 2152], [1095, 2167], [1077, 2183], [1060, 2200], [1043, 2217], [1026, 2234], [1008, 2248], [991, 2257], [986, 2242], [989, 2228], [1005, 2213]] },
  { from: [1430, 1798], pts: [[1443, 1809], [1461, 1795], [1481, 1783], [1498, 1766], [1511, 1757], [1506, 1769], [1493, 1786], [1475, 1800], [1456, 1812], [1439, 1829], [1428, 1845], [1427, 1836], [1429, 1827]] },
  { from: [2082, 1350], pts: [[2093, 1359], [2107, 1349], [2109, 1366], [2097, 1382], [2078, 1395], [2059, 1406], [2040, 1418], [2020, 1428], [2002, 1442], [1984, 1456], [1965, 1471], [1948, 1486], [1931, 1499], [1927, 1488], [1929, 1479], [1944, 1463], [1961, 1447], [1980, 1434], [1998, 1419], [2017, 1407], [2036, 1396], [2056, 1385], [2075, 1374]] },
  { from: [2170, 1290], pts: [[2170, 1309], [2189, 1296], [2208, 1284], [2228, 1279], [2232, 1291], [2218, 1304], [2200, 1319], [2181, 1332], [2162, 1343], [2151, 1350], [2150, 1332], [2153, 1321]] },
  { from: [2462, 1122], pts: [[2477, 1131], [2494, 1114], [2511, 1099], [2532, 1092], [2548, 1088], [2550, 1108], [2546, 1130], [2529, 1143], [2512, 1160], [2495, 1177], [2478, 1194], [2461, 1211], [2444, 1228], [2427, 1245], [2415, 1249], [2414, 1228], [2414, 1204], [2414, 1180], [2416, 1157], [2417, 1156], [2435, 1146], [2457, 1142]] },
  { from: [2618, 998], pts: [[2627, 1016], [2646, 1003], [2664, 988], [2681, 971], [2693, 952], [2699, 931], [2709, 918], [2710, 933], [2710, 957], [2710, 981], [2708, 1004], [2694, 1022], [2676, 1036], [2658, 1051], [2641, 1067], [2624, 1084], [2606, 1101], [2592, 1103], [2590, 1082], [2590, 1058], [2593, 1044], [2609, 1029]] },
  { pts: [[3064, 1060], [3031, 1010], [2976, 988], [2916, 979], [2857, 968], [2800, 985], [2755, 1024], [2711, 1065], [2666, 1106], [2619, 1143], [2568, 1176], [2516, 1205], [2456, 1214], [2456, 1274], [2513, 1267], [2562, 1234], [2610, 1201], [2658, 1168], [2703, 1130], [2746, 1091], [2790, 1053], [2841, 1025], [2899, 1022], [2958, 1026], [3015, 1038], [3055, 1079], [3066, 1136]] },
];
const PACE = 0.92, SPUR = 16;                                            // metres per second on average; seconds from the shore to the way
export const BAYS = ROUNDS.map(({ from, pts }, i) => {
  if (!from) { const way = layWay([[3170, 1100], [3110, 1090], ...pts, [3110, 1190], [3170, 1240]]); return { i, way, lap: way.len / PACE, laps: 1, gap: 260 }; }
  const n = pts.length, way = layWay([pts[n - 1], ...pts, pts[0], pts[1]]), lap = way.len / PACE; return { i, from, way, lap, laps: Math.max(2, Math.round(1900 / lap)), gap: 2 * SPUR + 90, start: pts[0] };
});
const SLOT = BAYS.map((b) => b.laps * b.lap + b.gap);

/** How many want to go out, 0..1: by the month, the day of the week, the hour and the warmth. */
export function wish(c, w, h) {
  const live = c && c.clockMode !== 'deterministic', month = live ? c.month : 7, free = !live || c.dayOfWeek === 0 || c.dayOfWeek === 6, warm = w && Number.isFinite(w.temperatureC) ? clamp((w.temperatureC - 15) / 10, 0, 1) : 0.8;
  if (w && (isRough(w) || (w.windSpeedKmh || 0) > 25 || ((w.precipitationMm ?? w.precipMm) || 0) > 0.2 || w.condition === 'rain' || w.condition === 'rainy' || w.condition === 'snow' || w.condition === 'fog' || w.season === 'winter')) return 0;
  const day = clamp((h - 8.4) / 3, 0, 1) * clamp((20.3 - h) / 3, 0, 1); return [0, 0, 0, 0, 0, 0.5, 0.85, 1, 1, 0.6, 0, 0, 0][month] * (free ? 1 : 0.75) * warm * day * (w && w.condition === 'cloudy' ? 0.7 : 1) * 0.8;
}
const crossingNow = (c, t) => !!c && c.clockMode !== 'deterministic' && isCrossing(c) && t < at_(11, 20);

/** Everybody who may be out at second `t`: { id, bay, u, need, n, way of going }. Those with `need` below the wish of the hour are there. */
export function paddlersAt(c, t, put) {
  const day = c && c.clockMode !== 'deterministic' ? c.month * 40 + c.dayOfMonth : 300; if (crossingNow(c, t)) return;
  for (const b of BAYS) for (let g = 0; g < 2; g++) {                      // two parties go round a bay, half a round apart
    const slot = SLOT[b.i], shift = b.from ? (g * b.lap) / 2 : (g * slot) / 2, at = t - shift - b.i * 137, n = Math.floor(at / slot), u = at - n * slot - (b.from ? SPUR + 20 : 0), T = b.laps * b.lap;
    if (u < (b.from ? -SPUR : 0) || u > T + (b.from ? SPUR : 0)) continue;
    const seed = hashCoords(day * 64 + b.i * 2 + g, n, 91), begins = (t - u) / 3600, a = part(seed & 1023, n, 7);
    put(b, g, u, T, { seed, begins, need: part(seed & 4095, b.i, 11), party: a < 0.4 ? 'two' : a < 0.5 ? 'dog' : a < 0.6 ? 'child' : a < 0.72 ? 'kneels' : a < 0.8 ? 'sits' : 'one' });
  }
}
/** Where the board of a party is: `side` metres beside the way. */
export function boardAt(b, u, T, side, o = {}) {
  const rests = b.from ? Math.max(1, Math.round(b.lap / 170)) : 5, w = (6.2832 * rests) / b.lap, q = clamp(u, 0, T), s = PACE * (q - (0.9 * Math.sin(w * q)) / w);      // a rest now and then, and no one ever catches up with the others
  b.way.at(s - Math.floor(s / b.way.len + 1e-9) * b.way.len * (b.laps > 1 ? 1 : 0), o); o.v = PACE * (1 - 0.9 * Math.cos(w * q)); o.alpha = 1; o.ashore = 0;
  const x = o.x - o.dy * side, y = o.y + o.dx * side; o.x = x; o.y = y;
  if (b.from && (u < 5 || u > T - 5)) {                                  // from the shore onto the way, turning into it, and back
    const out = u < T / 2, d = out ? -u : u - T, f = smooth(d / SPUR), tx = b.from[0] - b.start[0], ty = b.from[1] - b.start[1], l = Math.hypot(tx, ty) || 1, k = Math.max(0, l - 2.6) / l, turn = smooth((d + 5) / 8);
    o.x += tx * k * f; o.y += ty * k * f; const ax = (out ? -tx : tx) / l, ay = (out ? -ty : ty) / l, dx = o.dx + (ax - o.dx) * turn, dy = o.dy + (ay - o.dy) * turn, m = Math.hypot(dx, dy) || 1; o.dx = dx / m; o.dy = dy / m;
    if (d > 0) { o.v = (l / SPUR) * 6 * (d / SPUR) * (1 - d / SPUR); o.alpha = smooth((SPUR - d) / 3); } o.ashore = smooth((d + 3) / 5);
  }
  return o;
}

/** For the other boats, which keep clear: everybody of ours at second `t`. */
export function guestsAt(crews, boards) {
  const O = {}; return (t) => { const list = []; for (const p of crews()) { const q = crewAt(p, t, O); if (q) list.push(guestOf(`crew:${p.id}`, q, q.v, HULLS[p.kind].L / 2)); const m = p.coach && coachAt(p, t, O); if (m) list.push(guestOf(`coach:${p.id}`, m, m.v, 3)); } for (const q of boards()) list.push(guestOf(q.id, q, q.v, 2)); return list; };
}
