/**
 * Bathing at the two parks by the lake, the Sulzergut and the Navillepark, without drawing anything. When the Seebad fills up, some people spread their towels
 * on the lawns there. Part of them get up now and then, walk to the water, swim a round and come back.
 * Places are metres as in seebad_day.js, read from the picture and its depth. How many come follows from how full the Seebad is, nothing else.
 */
import { WATER, angle, at } from './seebad_day.js?v=33.13';

/** The first ones come when the Seebad is this full, everybody is there at the second value. */
export const FROM = 0.42, ALL = 0.88;

const WALK = 1.05, SWIM = 0.55, CLIMB = 3;                               // metres a second; seconds to climb in or out
/** `gate`: where one climbs in. `rest`: towels, in the order in which people come. `goers`: which of them swim, and the points between the towel and the gate. */
const SHORES = [
  { id: 'sulzergut', name: 'Sulzergut', gate: [475.5, 183, 6.5], water: [479.3, 185.1], swim: [[487.6, 188.4], [484.8, 194.6], [478.8, 201.9], [474, 209.6], [475.6, 215.4], [482, 209.7], [486.3, 200.4], [492.1, 192.9]],
    rest: [[468.1, 187.5, 6.99], [458.5, 202.1, 7.78], [462.6, 184.5, 7.68], [453.6, 209.4, 7.28], [466.4, 193.1, 7.21], [446.4, 200.5, 8.19], [462.4, 197.6, 7.7], [451.3, 175.5, 9.05], [449.2, 214.4, 7.28], [448.6, 207.1, 7.76], [441.2, 205.8, 8.18], [445.3, 173.2, 9.25]],
    goers: { 0: [], 2: [], 4: [[470, 188.6, 6.95]], 6: [[469.4, 188.4, 6.97]] }, wade: [[477.9, 188.3], [476.1, 191.6]] },
  { id: 'naville', name: 'Navillepark', gate: [223.4, 624.5, 6.7], water: [227.6, 625.8], swim: [[234.1, 630.4], [229.8, 638.5], [226.7, 646.3], [228.4, 654.3], [237.8, 653.2], [243.8, 644.2], [243, 634.7], [238, 626.6]],
    rest: [[210.6, 613.3, 7.13], [195.2, 653, 7.21], [214.2, 607.1, 7.2], [209.5, 605.1, 7.45], [189.7, 658.9, 7.38], [206, 610.6, 7.53], [216.1, 600.7, 7.63], [200.3, 649.8, 7.2], [211.4, 598.7, 7.62], [188.8, 669.9, 6.99]],
    goers: { 0: [[215.5, 621.2, 6.84]], 2: [[217.9, 613.5, 6.8], [216.6, 621, 6.84]], 5: [[214.8, 620.4, 6.86]] }, wade: [[228.8, 631.5], [226.8, 635.7]] },
  { id: 'naville_north', name: 'Navillepark', gate: [167.8, 719.5, 6.75], water: [170.8, 721.5], swim: [[175.4, 725.4], [172.4, 732.2], [169.6, 738.6], [174.7, 738.6], [180.5, 731.4], [181.5, 724.8]],
    rest: [[149.2, 729.9, 7.16], [142.2, 737.4, 7.15], [155.8, 726.5, 7.25], [135.9, 735.5, 7.31], [142.9, 741.6, 7.06], [140.9, 732.1, 7.23]],
    goers: { 0: [[163.4, 723.1, 6.85]], 2: [[163.4, 723.1, 6.85]] }, wade: [[167.9, 724.5]] },
];
const part = (i, n) => { const s = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return s - Math.floor(s); };

/** A round line through the points, every 25 cm or so: [e, n, metres so far]. */
function round(points) {
  const n = points.length, line = []; let far = 0;
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < 40; j++) {
    const f = j / 40, p = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(n - 1, i + 2)]], q = [0, 1].map((c) => 0.5 * (2 * p[1][c] + (p[2][c] - p[0][c]) * f + (2 * p[0][c] - 5 * p[1][c] + 4 * p[2][c] - p[3][c]) * f * f + (3 * p[1][c] - p[0][c] - 3 * p[2][c] + p[3][c]) * f * f * f));
    if (line.length) { const l = line[line.length - 1]; far += Math.hypot(q[0] - l[0], q[1] - l[1]); } line.push([q[0], q[1], far]);
  }
  const l = line[line.length - 1], q = points[n - 1]; line.push([q[0], q[1], far + Math.hypot(q[0] - l[0], q[1] - l[1])]); return line;
}
/** On foot: straight from point to point, with the height. */
function path(points) { let far = 0; return points.map((p, i) => { if (i) far += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]); return [p[0], p[1], far, p[2]]; }); }
function along(line, d, o) {
  let a = 0, b = line.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (line[m][2] <= d) a = m; else b = m; }
  const p = line[a], q = line[b], f = Math.max(0, Math.min(1, (d - p[2]) / (q[2] - p[2] || 1))); o.e = p[0] + (q[0] - p[0]) * f; o.n = p[1] + (q[1] - p[1]) * f; o.z = p.length > 3 ? p[3] + (q[3] - p[3]) * f : WATER; o.de = q[0] - p[0]; o.dn = q[1] - p[1]; return o;
}

/** Everybody at a shore: `need`: how far the shore must have filled (0..1) before this one comes; `trip`: null for those who only lie in the sun. */
export const PLACES = SHORES.map((s, k) => ({
  ...s, mid: at(s.rest[0][0], s.rest[0][1], s.rest[0][2]), sea: at(s.swim[3][0], s.swim[3][1]),
  wade: s.wade.map(([e, n], i) => ({ i, e, n, need: 0.45 + 0.35 * i + 0.05 * k, small: i % 2 === 0, ...at(e, n) })),
  rest: s.rest.map(([e, n, z], i) => {
    const id = 60 + k * 20 + i, via = s.goers[i], one = { i: id, e, n, z, hard: false, a: angle(e - s.water[0] + 14 * (part(id, 1) - 0.5), n - s.water[1] + 14 * (part(id, 2) - 0.5)), kind: Math.floor(part(id, 3) * 3), shade: !via && part(id, 4) < 0.45, pair: !via && part(id, 5) < 0.45, need: (i + 0.5) / s.rest.length, trip: null, ...at(e, n, z) };
    if (via) {
      // two swim the long way round, the others turn earlier, everybody at a pace of their own
      const short = Object.keys(s.goers).indexOf(String(i)) % 2 === 1, m = s.swim.length, turn = short ? [0, 1, 2, m - 2, m - 1] : s.swim.map((_, j) => j), foot = path([[e, n, z], ...via, s.gate]), lake = round([s.water, ...(i % 4 ? turn.reverse() : turn).map((j) => s.swim[j]), s.water]);
      const walk = foot[foot.length - 1][2] / WALK, swim = lake[lake.length - 1][2] / (SWIM * (0.88 + 0.24 * part(id, 6))), lie = 110 + 130 * part(id, 7), all = lie + 2 * walk + 2 * CLIMB + swim;
      one.trip = { foot, lake, lie, walk, swim, all, late: all * ((0.618 * id + 0.37 * k) % 1) };
    }
    return one;
  }),
}));

/** 0..1: how far the parks have filled when the Seebad is `full`. */
export const filled = (full) => Math.max(0, Math.min(1, (full - FROM) / (ALL - FROM)));

/**
 * Where a swimmer of the parks is: { stage, e, n, z, de, dn, f }. stage: 'rests' on the towel, 'goes' to the water, 'in' and 'out' over the edge, 'swims', 'returns'.
 */
export function goerAt(one, gate, water, t, o = {}) {
  const w = one.trip; let s = (((t + w.late) % w.all) + w.all) % w.all; o.f = 0;
  if (s < w.lie) { o.stage = 'rests'; o.e = one.e; o.n = one.n; o.z = one.z; o.de = o.dn = 0; o.f = s / w.lie; return o; }
  s -= w.lie; const end = w.foot[w.foot.length - 1][2], step = (f, a, b) => { o.f = f; o.e = a[0] + (b[0] - a[0]) * f; o.n = a[1] + (b[1] - a[1]) * f; o.z = a[2] + (b[2] - a[2]) * f; o.de = b[0] - a[0]; o.dn = b[1] - a[1]; return o; }, wet = [water[0], water[1], WATER];
  if (s < w.walk) { o.stage = 'goes'; o.f = s / w.walk; return along(w.foot, end * o.f, o); } s -= w.walk;
  if (s < CLIMB) { o.stage = 'in'; return step(s / CLIMB, gate, wet); } s -= CLIMB;
  if (s < w.swim) { o.stage = 'swims'; o.f = s / w.swim; return along(w.lake, w.lake[w.lake.length - 1][2] * o.f, o); } s -= w.swim;
  if (s < CLIMB) { o.stage = 'out'; return step(s / CLIMB, wet, gate); } s -= CLIMB;
  o.stage = 'returns'; o.f = s / w.walk; along(w.foot, end * (1 - o.f), o); o.de = -o.de; o.dn = -o.dn; return o;
}
