/**
 * The Seeüberquerung on the second Sunday of August, without drawing anything: early in the morning boats take the swimmers from the Seebad across the lake to
 * Küsnacht, and at 08:45 all of them start and swim the 1.8 km back to Kilchberg.
 *
 * Places are metres in the plane of the lake as the picture shows it, as in lake_events.js. The far shore lies outside the picture: boats and swimmers fade
 * out and in where the picture ends. Where everybody is follows from the time alone: the same second, the same picture.
 */
import { mulberry32 } from './rng.js?v=26.0';
import { project } from '../town/net.js?v=26.0';
import { guestOf, layWay, pull, smooth } from './lake_events.js?v=26.0';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), at_ = (h, m, s = 0) => h * 3600 + m * 60 + s;
/** A place at the Seebad: metres east of 2684000 and north of 1241000 (LV95), height above 400 m, as in seebad_day.js. */
const at = (e, n, z = 5.95) => { const o = project(e + 220, n - 890, z, {}); return [o.u * 27971 * 0.11, o.v * 12293 * 0.22]; };

export const OPEN = at_(7, 10), START = at_(8, 45), SHUT = at_(10, 50);
export const isCrossingDay = (c) => !!c && c.month === 8 && c.dayOfWeek === 0 && c.dayOfMonth >= 8 && c.dayOfMonth <= 14;
export const COUNT = 52;                                                 // 250 places, at the scale of the diorama
const EDGE = 2690;                                                       // where the picture ends towards Küsnacht
export const seenAt = (y) => smooth((EDGE - y) / 26);

// ---------------------------------------------------------------------------------------------------------------- the way across

export const FINISH = at(317.4, 456.4);                                     // the stone steps that lead into the water
const TOP = at(312.8, 454.9, 7.35), FAR = [1790, 2790], BACK = [0.5436, 0.8393];   // the top of the steps; the way to Küsnacht
const far = (m) => [FAR[0] + BACK[0] * m, FAR[1] + BACK[1] * m];
export const COURSE = layWay([far(840), far(801), far(300), FAR, at(376, 484), at(347, 473.5), at(336, 465.5), FINISH, TOP]);
/** Two large buoys in front of the finish; everybody swims between them. */
export const GATE = [-4.6, 4.6].map((w) => { const q = COURSE.at(COURSE.len - 27, {}); return [q.x - q.dy * w, q.y + q.dx * w]; });

/**
 * The swimmers, the fastest first: one big group, a few in front of it and a few behind. `T`: seconds in the water; `w`: metres to the side of the middle of
 * the group. They start together, so the group is closer at the beginning and longer at the end.
 */
export const SWIMMERS = (() => {
  const rnd = mulberry32(0x0814), list = [], FRONT = 4, TAIL = 5, first = 43.4 * 60, pace = COURSE.len / first, main = COUNT - FRONT - TAIL;
  for (let i = 0; i < COUNT; i++) {
    const k = i - FRONT, u = (k + 0.5) / main, group = k >= 0 && k < main, gap = k < 0 ? [0, 9, 21, 30][i] : group ? 46 + 104 * u + (rnd() - 0.5) * 3.2 : 158 + (k - main) * 9.5;      // metres behind the first at the finish
    const T = first + gap / pace, wide = group ? 7 + 12 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)) : 6;                     // the group is widest in the middle
    list.push({ i, T, end: START + T, v: COURSE.len / T, w: (((i * 0.618 + 0.3) % 1) * 2 - 1) * wide + (rnd() - 0.5) * 3, ph: rnd() * 6.283, stay: 420 + rnd() * 420, load: (i * 5) % 6, lane: (((i * 0.618 + 0.3) % 1) * 2 - 1) * 2.6 + (rnd() - 0.5) * 0.7, beat: 0.8 + rnd() * 0.24 + (k < 0 ? 0.08 : 0) });
  }
  return list;
})();
export const LAST = SWIMMERS[COUNT - 1].end;

/** A swimmer in the water at second `t`, or null; `left`: metres to go. */
export function swimmerAt(p, t, o = {}) {
  if (t < START || t >= p.end) return null;
  const s = (t - START) * p.v, left = COURSE.len - s; COURSE.at(s, o);
  const wide = smooth((left - 30) / 190), w = p.w * wide + p.lane * (1 - wide) + 0.7 * Math.sin(s / 34 + p.ph) * wide, x = o.x, y = o.y;
  o.x = x - o.dy * w; o.y = y + o.dx * w; o.left = left; o.alpha = seenAt(o.y); return o.alpha > 0 ? o : null;
}

// ---------------------------------------------------------------------------------------------------------------- the boats

const PIER = [0.638, 0.77], SLOT = at(329.8, 471.1), ASTERN = 19, TURNS = 15, V = 5.4;
const pierOut = [SLOT[0] + PIER[0] * ASTERN, SLOT[1] + PIER[1] * ASTERN];
const IN = layWay([[1830, 2860], [1800, 2800], [1330, 2070], [SLOT[0] + 25.1, SLOT[1] + 51.6], [SLOT[0] + 10.1, SLOT[1] + 18.6], SLOT, [SLOT[0] - PIER[0] * 9, SLOT[1] - PIER[1] * 9]]), IN_ = pull(IN.len, V, 26);
const OUT = layWay([[pierOut[0] - 3, pierOut[1] - 8], pierOut, [SLOT[0] + 14.1, SLOT[1] + 35.6], [SLOT[0] + 42.1, SLOT[1] + 85.6], [1800, 2800], [1830, 2860]]), OUT_ = pull(OUT.len, V, 24);
const REV = pull(ASTERN, 1.3, 5);
/** Six times a boat takes swimmers away: three boats, each of them twice. */
export const TRIPS = [0, 6, 12, 19.5, 25.5, 31.5].map((m, n) => ({ n, boat: n % 3, here: at_(7, 45) + m * 60 - 125, off: at_(7, 45) + m * 60 }));
export const SEATS = [[-2.75, 0.72], [-2.75, -0.72], [-1.85, 0.74], [-1.85, -0.74], [-0.95, 0.76], [-0.95, -0.76], [-0.05, 0.76], [-0.05, -0.76], [0.8, 0.74]];
const turned = (o, dx, dy, u) => { const a = Math.atan2(dy, dx) + Math.PI * smooth(u); o.dx = Math.cos(a); o.dy = Math.sin(a); return o; };

function onTrip(p, t, o) {
  if (t < p.here) { const u = t - (p.here - IN_.T); if (u < 0) return null; IN.at(IN_.s(u), o); o.r = IN_.r(u); o.stage = 'comes'; } else if (t < p.off) { IN.at(IN.len, o); o.r = 0; o.stage = 'lies'; } else {
    let u = t - p.off;
    if (u < REV.T) { const s = REV.s(u); o.x = SLOT[0] + PIER[0] * s; o.y = SLOT[1] + PIER[1] * s; o.dx = -PIER[0]; o.dy = -PIER[1]; o.r = 0.2 * REV.r(u); o.stage = 'leaves'; o.astern = true; } else if ((u -= REV.T) < TURNS) { o.x = pierOut[0]; o.y = pierOut[1]; turned(o, -PIER[0], -PIER[1], u / TURNS); o.r = 0.12; o.stage = 'leaves'; } else {
      u -= TURNS; if (u > OUT_.T) return null; OUT.at(OUT_.s(u), o); const a = smooth(u / 6), dx = PIER[0] + (o.dx - PIER[0]) * a, dy = PIER[1] + (o.dy - PIER[1]) * a, l = Math.hypot(dx, dy); o.dx = dx / l; o.dy = dy / l; o.r = OUT_.r(u); o.stage = 'crosses';
    }
  }
  o.trip = p; return o;
}

/** Those who watch over the swimmers: one beside the first, the lake rescue beside the group, one behind the last. `w`: metres to the side; `stop`: metres before the finish. */
export const ESCORTS = [{ boat: 0, by: 0, w: -38, stop: 105, behind: -6 }, { boat: 3, by: 26, w: 40, stop: 150, behind: 0 }, { boat: 1, by: COUNT - 1, w: -5, stop: 62, behind: 17 }].map((e) => {
  const side = (m) => { const q = COURSE.at(COURSE.len - m); return [q.x - q.dy * e.w, q.y + q.dx * e.w]; }, way = layWay([side(1010), side(990), side(700), side(500), side(400), side(300), side(e.stop + 60), side(e.stop), side(Math.max(2, e.stop - 20))]);
  return { ...e, way, off: LAST + 150 + e.boat * 14 };
});
/** Goes on evenly for `x` metres and comes to rest over the last `d` before `L`. */
const brake = (x, L, d) => { if (x <= L - d) return x; const u = (x - L + d) / (2 * d); return u >= 1 ? L : L - d + 2 * d * (u - (u * u) / 2); };

function onGuard(e, t, o) {
  const v = SWIMMERS[e.by].v, x = v * (t - START) - e.behind - (COURSE.len - 990), s = brake(x, e.way.len, 26);
  if (x < 0) return null;
  if (t < e.off) { e.way.at(s, o); o.r = (v / V) * (x > e.way.len - 26 ? clamp((e.way.len - s) / 26, 0, 1) : 1) + 0.02; o.stage = 'guards'; o.left = e.stop + e.way.len - s; o.bob = s >= e.way.len; } else {
    const u = t - e.off; e.way.at(e.way.len, o);
    if (u < TURNS) { turned(o, o.dx, o.dy, u / TURNS); o.r = 0.12; } else { const run = pull(e.way.len, V, 24), w = u - TURNS; if (w > run.T) return null; e.way.at(e.way.len - run.s(w), o); o.dx = -o.dx; o.dy = -o.dy; o.r = run.r(w); }
    o.stage = 'home';
  }
  o.guard = e; return o;
}

/** Boat 0, 1 or 2 (they carry the swimmers) or 3 (the lake rescue) at second `t`, or null. `r`: its speed, 0..1. */
export function boatAt(i, t, o = {}) {
  o.trip = null; o.guard = null; o.astern = false; o.bob = false; let q = null;
  if (t < START) { for (const p of TRIPS) if (p.boat === i && (q = onTrip(p, t, o))) break; } else { const e = ESCORTS.find((g) => g.boat === i); q = e ? onGuard(e, t, o) : null; }
  if (!q) return null;
  o.i = i; o.alpha = seenAt(o.y); return o.alpha > 0 ? o : null;
}

// ---------------------------------------------------------------------------------------------------------------- on land

const DOOR = at(284.8, 431.4, 7.6), JETTY = at(311.8, 464.6, 7), BOARD = at(328, 473.1, 6.9), PATH = at(299.4, 444.8, 7.6), BY = at(311.4, 462.6, 7.4);    // the way in, the beginning of the jetty, where one steps into the boat, the path across the lawn, beside the sun sail
const YARD = [[299.6, 455], [296, 448.4], [299, 444.6], [306, 446], [310, 447], [314.5, 447.8], [318, 451], [313, 458.6], [311.6, 463.2], [306.4, 461.2], [300.2, 457.4]].map(([e, n]) => at(e, n, 7.5));
const TAKEN = [[307.4, 455.8, 4.3], [312.4, 455.4, 1.7], [304.2, 461.8, 1.6]].map(([e, n, r]) => [...at(e, n, 7.4), r]);
const inside = (x, y) => { let odd = false; for (let i = 0, j = YARD.length - 1; i < YARD.length; j = i++) { const [a, b] = YARD[i], [c, d] = YARD[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) odd = !odd; } return odd; };
/** Places on the paved yard, one for everybody. */
const SPOTS = (() => {
  const rnd = mulberry32(0x5eb), list = [], [x0, x1] = [Math.min(...YARD.map((q) => q[0])), Math.max(...YARD.map((q) => q[0]))], [y0, y1] = [Math.min(...YARD.map((q) => q[1])), Math.max(...YARD.map((q) => q[1]))];
  let room = 1.9;
  for (let k = 0; list.length < COUNT + 9; k++) {
    if (k % 3000 === 2999) room *= 0.93;
    const x = x0 + rnd() * (x1 - x0), y = y0 + rnd() * (y1 - y0);
    if (inside(x, y) && TAKEN.every(([a, b, r]) => Math.hypot(x - a, y - b) > r) && list.every((q) => Math.hypot(x - q[0], y - q[1]) > room)) list.push([x, y]);
  }
  return list;
})();

const WALK = 1.25;
/** On foot through points from second `t0`; gives the place at `t` and the second of arrival as `to`. */
function onFoot(points, t0) {
  const S = [0]; for (let i = 1; i < points.length; i++) S.push(S[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const len = S[S.length - 1];
  return { t0, to: t0 + len / WALK, at(t, o) { const s = clamp((t - t0) * WALK, 0, len); let i = 1; while (i < S.length - 1 && S[i] < s) i++; const [a, b] = [points[i - 1], points[i]], f = (s - S[i - 1]) / (S[i] - S[i - 1] || 1); o.x = a[0] + (b[0] - a[0]) * f; o.y = a[1] + (b[1] - a[1]) * f; o.dx = Math.sign(b[0] - a[0]) || 1; o.walk = s > 0 && s < len; return o; } };
}
{
  const nth = [0, 0, 0, 0, 0, 0];
  for (const p of SWIMMERS) {
    const trip = TRIPS[p.load], n = nth[p.load]++, spot = SPOTS[p.i]; p.trip = trip; p.seatNo = n; p.spot = spot;
    const come = onFoot([DOOR, PATH, spot], 0), go = onFoot([spot, BY, JETTY, BOARD], 0);
    p.boards = trip.here + 9 + n * 9.5;
    p.come = onFoot([DOOR, PATH, spot], Math.max(OPEN + 10, Math.min(trip.here - 260, at_(7, 38)) - come.to - ((p.i * 7) % 11) * 62)); p.go = onFoot([spot, BY, JETTY, BOARD], p.boards - go.to);
    const q = swimmerAt(p, p.end - 0.01); p.up = onFoot([[q.x, q.y], TOP, spot], p.end + 3); p.home = onFoot([spot, PATH, DOOR], p.up.to + p.stay);
  }
}
/** A swimmer on land or in a boat: { where: 'land' | 'steps' | 'over' | 'boat', x, y, walk, dx, f }, or null. */
export function landAt(p, t, o = {}) {
  o.walk = false; o.f = 1; o.after = t >= p.end; o.alpha = 1;
  if (t < p.come.t0 || t > p.home.to) return null;
  if (t < p.boards) { (t < p.go.t0 ? p.come : p.go).at(t, o); o.where = 'land'; o.alpha = smooth((t - p.come.t0) / 3); return o; }
  if (t < p.boards + 3) { o.x = BOARD[0]; o.y = BOARD[1]; o.f = (t - p.boards) / 3; o.where = 'over'; return o; }
  if (t < p.end) { if (t > START) return null; o.where = 'boat'; return o; }
  if (t < p.up.t0) { p.up.at(p.up.t0, o); o.where = 'steps'; o.f = (t - p.end) / 3; return o; }
  (t < p.home.t0 ? p.up : p.home).at(t, o); o.where = 'land'; o.alpha = smooth((p.home.to - t) / 3); return o;
}

/** Who helps and who looks on: at the steps, on the jetty, in the yard. */
export const WATCHERS = [[316.4, 451.2, 7.3, 1], [312.2, 460.6, 7.35, 1], [312.4, 462.4, 7.3], [309.6, 463.2, 7.4], [315.4, 466.5, 6.9, 0, 1], [317.7, 467.7, 6.9, 0, 1], [320.5, 469.2, 6.9, 0, 1], [323, 470.5, 6.9, 0, 1], [331, 474.7, 6.9, 0, 1], [308.6, 448.2, 7.5], ...Array.from({ length: 7 }, () => null)].map((q, i) => {
  const rnd = mulberry32(0x77 + i), spot = q ? at(q[0], q[1], q[2]) : SPOTS[COUNT + i - 10], way = q && q[4] ? [DOOR, PATH, BY, JETTY, spot] : [DOOR, PATH, spot], walk = onFoot(way, 0).to;
  const come = onFoot(way, (q && q[3] ? at_(8, 48) : at_(8, 52) + rnd() * 1100) - walk * 0.2), go = onFoot([...way].reverse(), LAST + 40 + rnd() * 260);
  return { i, helps: !!(q && q[3]), come, go, look: Math.floor(rnd() * 1000), ph: rnd() * 6.283, film: rnd() < 0.25 };
});
export function watcherAt(p, t, o = {}) {
  if (t < p.come.t0 || t > p.go.to) return null;
  (t < p.go.t0 ? p.come : p.go).at(t, o); o.alpha = Math.min(smooth((t - p.come.t0) / 3), smooth((p.go.to - t) / 3)); return o;
}
/** Seconds since somebody reached the finish, at most 99. */
export function sinceFinish(t) { let d = 99; for (const p of SWIMMERS) if (t >= p.end && t - p.end < d) d = t - p.end; return d; }

/** Swimmers and boats as the other boats see them, which keep clear of them. */
export function guestsAt() {
  const S = SWIMMERS.map(() => ({})), B = [{}, {}, {}, {}];
  return (t) => {
    const list = [];
    for (let i = 0; i < 4; i++) { const b = boatAt(i, t, B[i]); if (b && b.stage !== 'lies') list.push(guestOf(`crossing:boat:${i}`, b, V * b.r, 5)); }
    for (const p of SWIMMERS) { const q = swimmerAt(p, t, S[p.i]); if (q) list.push(guestOf(`crossing:swimmer:${p.i}`, q, p.v, 3)); }
    return list;
  };
}
/** The buoys are taken away. */
export const BACK_AT = LAST + 700;
/** The ships of the timetable wait at the pier in Bendlikon from the first swimmer until the last boat is gone. */
export const HOLD = [START + 800, LAST + 430];
