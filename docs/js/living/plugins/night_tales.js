/**
 * Three quiet scenes of the night, told with light:
 *   1. Meyer's lamp: every night one window of the Conrad Ferdinand Meyer-Haus stays lit from a quarter to eleven to a quarter past one. Now and then a
 *      written page floats out of it, folds itself into a white bird and flies off to the lake.
 *   2. The king who never was: in clear nights around the full moon Count Plater walks in the park of the Broelberg, under a crown of paper.
 *   3. Giacometti's windows: on winter evenings the light inside the Reformed church throws the colours of its windows on the lawn.
 *
 * Everything follows from the clock: the same second of the same night always looks the same. Drawing: ../../render/night_tales.js, the moon: ../moon.js.
 */
import { hashCoords, mulberry32 } from '../../sim/rng.js?v=23.4';
import { dayNumber } from '../../town/buses.js?v=23.4';
import { dayInfo } from '../../town/calendar.js?v=23.4';
import { Line, project } from '../../town/net.js?v=23.4';
import { drawPaperBird, drawRollingCrown, layLight, lightThrough, paintKing, placeKing, placeKingShadow, placeLight, smooth } from '../../render/night_tales.js?v=23.4';
import { shadeHex } from '../../render/vehicles.js?v=23.4';
import { blitGlow, drawMiniPersonV2 } from '../draw.js?v=23.4';
import { fromFull, moonAt } from '../moon.js?v=23.4';

const FULL_W = 27971, FULL_H = 12293, HOUR = 3600, DAY = 86400;         // points of the full picture; a night runs on past 86400
const mix = (a, b, t) => a + (b - a) * t, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const hhmm = (s) => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;

/* ------------------------------------------------------------ 1. Meyer's lamp */

export const LAMP = { on: 22.75 * HOUR, off: 25.25 * HOUR, first: 23.02 * HOUR, last: 25.12 * HOUR };
const STUDY = { x: 10050.1, y: 5470.5, at: [-52.6, -450.74, 94.3] };    // the window on the picture; and in metres east, north, above 400 m
/** The other panes of the house as they are painted: x, y of the upper left corner, width, height, and how far the right side stands lower. */
const FRONT = [[10075, 5413.4, 5.4, 6.8, -0.7], [10083.4, 5412.2, 5.6, 7, -0.7], [10054.7, 5437, 7.2, 12.2, -1], [10075, 5433.2, 14, 13, -1.8], [10102, 5431.4, 7, 11.2, -1], [10077.4, 5458.6, 9.6, 17, -1.2], [10108.9, 5455.2, 10, 14.6, -1.4],
  [10045, 5488.4, 10.2, 12.6, -1.4], [10077.2, 5486.8, 9.8, 4.4, -0.8], [10108.6, 5479.2, 10.2, 13.8, -1.4]];
const SIDE = [[9972.7, 5386.6, 3.8, 9.4, 5.4], [9979.8, 5399.8, 4.4, 9.2, 5], [9987.8, 5413.8, 4, 8.6, 4.6], [9995.6, 5426.6, 4.2, 8.6, 5], [10002.6, 5439.6, 4.6, 8.2, 4.8], [10010.3, 5452.6, 4.4, 8.6, 5], [10017.6, 5461, 3.8, 11, 4.4],
  [9981.2, 5433.8, 3.6, 1.6, 1.6], [9987.8, 5435.4, 4, 9.8, 5], [9995.2, 5449, 4.6, 9.8, 4.8], [10002.3, 5460.8, 4.9, 10, 5], [10010.6, 5474.2, 4.2, 8.8, 5], [10017.6, 5484.6, 3.8, 10, 4.4]];
const PANES = [...FRONT, ...SIDE].map((p, i) => ({ p, out: 21.85 * HOUR + ((hashCoords(i, 7, 0x3e7e) % 1000) / 1000) * 0.82 * HOUR }));
const SLOT = 46, STEP = 0.1;

/** The flight of one page, second by second: out of the window, turning in the air, folding, a round over the garden, off to the lake. */
export function layFlight(night, slot, j, start) {
  const r = mulberry32(hashCoords(night, slot * 8 + j, 0x9a9e)), t1 = 6 + r() * 1.4, V = 5.4 + r() * 1.3, R = 9 + r() * 3.6, rounds = j ? 1 : (r() < 0.3 ? 2 : 1), lean = 0.32 - r() * 0.6, p1 = r() * 6.28, p2 = r() * 6.28;
  const circle = (rounds * 6.2832 - lean) / (V / R), from = t1 + 2.6, last = from + circle + 25, n = Math.ceil(last / STEP), F = new Float32Array(n * 9);
  let [x, y, z] = STUDY.at, head = 0, beat = p1; y += (r() - 0.5) * 0.3;
  for (let i = 0; i < n; i++) {
    const t = i * STEP, fly = smooth((t - t1 - 0.5) / 3), fold = clamp((t - t1) / 3.4), turn = -(V / R) * smooth((t - from) / 1.4) * (1 - smooth((t - from - circle) / 1.4)) * fly, v = V * fly;
    head += turn * STEP;
    const climb = 1.7 * smooth((t - from + 0.6) / 3) * (1 - 0.88 * smooth((t - from - 7) / 5)) - 0.35 * smooth((t - from - circle - 3) / 6), drift = 1 - fly;
    const vx = v * Math.cos(head) + drift * (1.5 * Math.exp(-t / 1.1) + 0.78), vy = v * Math.sin(head) + drift * 0.55 * Math.sin(t * 1.3 + p1) * Math.min(1, t), vz = climb + drift * (-0.52 * Math.min(1, t / 1.5) + 0.34 * smooth((t - t1 + 0.5) / 2) + 0.3 * Math.sin(t * 2.6 + p1) * Math.min(1, t));
    x += vx * STEP; y += vy * STEP; z += vz * STEP;
    const away = t - from - circle, glide = t < from + 3 ? 1 : 0.16 + 0.84 * smooth(0.5 + 1.9 * Math.sin(t * 0.78 + p2)), power = away > 0 ? Math.max(glide, 0.45) : glide; beat += (11.5 + 2.5 * power) * STEP * smooth((t - t1 - 1.2) / 1.4);
    const s = smooth((t - t1 + 0.4) / 3), spin = Math.PI * (1 - smooth((t - 2.4) / (t1 + 0.2)));      // first one can read it, then it turns round
    F.set([x, y, z, head + spin + 0.4 * (1 - s) * Math.sin(t * 0.9 + p2) * Math.min(1, t / 2), mix(0.92 + 0.42 * Math.sin(t * 1.75 + p2) * Math.min(1, t / 2), 0.1 + climb * 0.16, s), mix(0.5 * Math.sin(t * 1.45 + p1) * Math.min(1, t / 2), clamp(-turn * 1.05, -0.8, 0.8), s), fold, beat, power], i * 9);
  }
  return { id: `${slot}.${j}`, start, t1, n, last: last - STEP * 2, F };
}
/** Which pages leave in a slot: mostly one, sometimes none, once in a while a small flock. */
export function pagesOf(night, slot) {
  const at = LAMP.first + slot * SLOT; if (slot < 0 || at + 12 > LAMP.last) return [];
  const r = mulberry32(hashCoords(night, slot, 0x1a3b)), k = r(), off = 1 + r() * 8, many = slot && k < 0.08 ? 0 : k > 0.87 ? 3 + Math.floor(r() * 3) : 1, list = []; let t = at + off;
  for (let j = 0; j < many; j++) { list.push(t); t += 1.3 + r() * 0.8; }
  return list;
}
const O9 = new Float64Array(9);
/** Where a page is, `t` seconds after it has left the window. */
export function flightAt(f, t, o = {}) {
  const x = clamp(t / STEP, 0, f.n - 1.001), i = Math.floor(x), w = x - i, F = f.F; for (let k = 0; k < 9; k++) O9[k] = F[i * 9 + k] * (1 - w) + F[i * 9 + 9 + k] * w;
  [o.x, o.y, o.z, o.yaw, o.pitch, o.roll, o.fold, o.beat, o.power] = O9;
  o.size = 1.02 * (0.5 + 0.5 * smooth(t / 3)); o.alpha = smooth(t / 0.5) * (1 - smooth((t - f.last + 10) / 10));
  o.warm = Math.exp(-Math.hypot(o.x - STUDY.at[0], o.y - STUDY.at[1], o.z - STUDY.at[2]) / 3.4);
  return o;
}

/* ------------------------------------------------------------ 2. the king who never was */

export const KING = { from: 23.25 * HOUR, to: 25.5 * HOUR, days: 2.2 };
/** Is it one of his nights? `night`: the day on which it begins. */
export const isKingsNight = (night) => Math.abs(fromFull(night)) <= KING.days;
// paths of the garden, in metres east, north, above 400 m
const G = { a: [-9.4, -662.9, 87.3], b: [-12.9, -660.6, 87.2], c: [-13.4, -657.9, 87.2], d: [-9.0, -658.7, 87.2], e: [-6.2, -658.1, 87.2], e2: [-3.9, -657.7, 87.16], f: [-0.4, -657.0, 87.0], g: [2.1, -656.0, 86.0], h: [-5.1, -659.7, 87.25], i: [-4.3, -662.4, 87.3], j: [-3.0, -666.0, 87.3], k: [-15.9, -662.9, 87.3], l: [-15.0, -666.4, 87.3], m: [-14.1, -671.2, 87.3], n: [-11.4, -671.0, 87.3], o: [-8.1, -669.7, 87.3], q: [-7.1, -666.4, 87.3] };
const SEEN = -0.21;                                                    // direction towards the one who looks at the picture
// what he does, one after the other: [walk, speed, points] or [what, seconds, direction he looks to when he is done]
const ROLE = [
  ['walk', 0.72, 'a', 'b', 'c'], ['wave', 9, SEEN - 0.7], ['walk', 0.72, 'c', 'd', 'e'], ['slip', 8.2, 0.25], ['walk', 1.75, 'e', 'e2', 'f', 'g'], ['pick', 9.5, 0.1], ['wave', 7, -0.5],
  ['walk', 0.66, 'g', 'f', 'e2', 'h', 'i', 'j'], ['bow', 8.5, SEEN - 0.5], ['walk', 0.7, 'j', 'i', 'h', 'd', 'a', 'k', 'l'], ['fix', 6, SEEN - 0.4], ['walk', 0.7, 'l', 'm', 'n'], ['wave', 8, SEEN], ['walk', 0.7, 'n', 'o', 'q', 'a'],
];
export const PLAY = (() => {
  const list = []; let t = 0, yaw = 1.8, at = G.a;
  for (const [what, x, ...rest] of ROLE) {
    if (what === 'walk') {
      let q = rest.map((n) => G[n]); for (let k = 0; k < 3; k++) q = q.flatMap((p, i) => (i < q.length - 1 ? [...(i ? [] : [p]), p.map((v, c) => v * 0.75 + q[i + 1][c] * 0.25), p.map((v, c) => v * 0.25 + q[i + 1][c] * 0.75), ...(i === q.length - 2 ? [q[i + 1]] : [])] : []));      // corners rounded
      const line = new Line(...[0, 1, 2].map((c) => Float32Array.from(q, (p) => p[c]))), T = line.len / x + 1.5, o = {}; line.at(0.3, 0, o);
      list.push({ what, from: t, to: t + T, line, speed: x, yaw0: yaw }); t += T; at = q[q.length - 1]; line.at(line.len - 0.2, 0, o); yaw = Math.atan2(o.ty, o.tx);
    } else { list.push({ what, from: t, to: t + x, at, yaw0: yaw, yaw1: rest[0] }); t += x; yaw = rest[0]; }
  }
  list[0].yaw0 = yaw;                                                  // the round closes
  return { list, period: t };
})();
const turnTo = (a, b, t) => { let d = (b - a) % 6.2832; if (d > Math.PI) d -= 6.2832; if (d < -Math.PI) d += 6.2832; return a + d * t; };
const SLIP = PLAY.list.findIndex((e) => e.what === 'slip'), FELL = PLAY.list[SLIP].from + 3.1, ROLLS = 5.2, UP = PLAY.list[SLIP + 2].from + 2.0;      // the crown slips off, how long it rolls, when he has it again
/** Where he is and what he does, `t` seconds after he has come. */
export function kingAt(t, o = {}) {
  const s = ((t % PLAY.period) + PLAY.period) % PLAY.period, e = PLAY.list.find((q) => s < q.to) || PLAY.list[0], d = s - e.from, T = e.to - e.from;
  o.what = e.what; o.bow = o.wave = o.fix = o.reach = o.slip = 0; o.crown = !(s >= FELL && s < UP); o.roll = null;
  if (e.what === 'walk') {                                             // he sets off and stops gently; his steps follow the ground he covers
    const v = e.line.len / (T - 1.5), at = d < 1.5 ? (v * d * d) / 3 : d > T - 1.5 ? e.line.len - (v * (T - d) ** 2) / 3 : v * (d - 0.75); e.line.at(at, 0, o); o.gait = Math.min(1, d / 1.5, (T - d) / 1.5) * (v > 1.2 ? 1.7 : 1); o.step = at * (v > 1.2 ? 3.3 : 4.3);
    const q = {}; e.line.at(Math.min(e.line.len, at + 0.6), 0, q); const w = {}; e.line.at(Math.max(0, at - 0.6), 0, w); o.yaw = turnTo(e.yaw0, Math.atan2(q.y - w.y, q.x - w.x), smooth(d / 2));
  } else {
    [o.x, o.y, o.z] = e.at; o.gait = 0; o.step = 0; o.yaw = turnTo(e.yaw0, e.yaw1, smooth(d / 1.9)); o.gait = 0.35 * Math.sin(Math.PI * clamp(d / 1.9)); o.step = d * 4;
    const hold = (a, b, c = 1) => smooth((d - a) / c) * (1 - smooth((d - b) / c));
    if (e.what === 'wave') { o.wave = hold(1.2, T - 1.5, 0.9); o.bow = 0.16 * hold(T - 3, T - 1.4, 0.7); }
    if (e.what === 'bow') { o.bow = hold(1.4, 5.2, 1.3); o.fix = hold(6.2, 7.3, 0.6); }
    if (e.what === 'fix') o.fix = hold(1.2, 4.2, 0.9);
    if (e.what === 'slip') { o.bow = hold(1.3, 4.0, 1.2); o.slip = smooth((s - FELL + 0.7) / 0.7); o.fix = 0.8 * hold(5.4, 6.8, 0.5); }      // both hands feel for what is no longer there
    if (e.what === 'pick') { o.reach = hold(0.5, 2.0, 0.9); o.fix = hold(2.7, 5.4, 0.8); o.bow = 0.2 * hold(7, 8.2, 0.7); }
  }
  if (!o.crown) {                                                      // down the gravel path, ahead of him
    const w = s - FELL, run = PLAY.list[SLIP + 1], from = PLAY.list[SLIP].at, f = 1 - (1 - clamp((w - 0.35) / ROLLS)) ** 2, q = {}; run.line.at(0.8 + f * (run.line.len - 0.35), 0, q);
    const fall = clamp(w / 0.42), n = smooth(w / 0.5); o.roll = { x: mix(from[0] + 0.7, q.x, n) + (s > UP - 0.6 ? 0 : 0), y: mix(from[1] + 0.25, q.y, n), z: mix(from[2], q.z, n), up: 1.55 * (1 - fall * fall) + 0.24 * Math.abs(Math.sin(clamp((w - 0.42) / 0.5) * Math.PI)) * (w < 0.92 ? 1 : 0), turn: f * run.line.len / 0.19 * 0.55, lies: smooth((w - ROLLS + 0.5) / 1.1) };
  }
  o.says = { walk: o.gait > 1.2 ? 'Running after his crown' : 'Walking in the park', wave: 'Waving', bow: 'Bowing', fix: 'Putting his crown straight', slip: o.crown ? 'Bowing' : 'His crown has fallen off', pick: 'Picking up his crown' }[e.what];
  return o;
}
/** Can the moon be seen? */
const clear = (w) => !w || w.condition === 'sunny' || (w.condition === 'cloudy' && Number(w.cloudCoverPct) < 60);

/* ------------------------------------------------------------ 3. Giacometti's windows */

const hours = new Map();
/** From when to when the windows shine on a day: from dark to half past nine, from December to February. */
export function windowHours(year, month, day) {
  if (month !== 12 && month > 2) return null;
  const n = dayNumber(year, month, day); let h = hours.get(n); if (!h) { if (hours.size > 40) hours.clear(); hours.set(n, h = { from: (dayInfo(n).dusk + 18) * 60, to: 21.5 * HOUR }); } return h;
}
const BLUE = [0.1, 0.2, 1], DEEP = [0.16, 0.1, 0.92], VIOLET = [0.56, 0.16, 0.95], RUBY = [1, 0.08, 0.22], GOLD = [1, 0.66, 0.16], SKY = [0.2, 0.55, 1];
/** Glass of a night: much blue, some violet, a little ruby, points of gold; pieces of uneven size, `cols` side by side and `rows` one above the other. */
const glass = (seed, cols, rows, light = 0) => {
  const r = mulberry32(seed), cells = Array.from({ length: cols * rows }, (_, i) => { const row = Math.floor(i / cols), k = (i * 0.618 + r() * 0.35 + (seed % 7) / 7) % 1, c = k < 0.3 ? BLUE : k < 0.44 ? DEEP : k < 0.66 ? VIOLET : k < 0.83 ? RUBY : k < 0.95 ? GOLD : SKY; return [((i % cols) + 0.5) / cols * 2 - 1 + ((r() - 0.5) * 0.7) / cols, (row + 0.5 + (r() - 0.5) * 0.6) / rows, c.map((x) => mix(x, 1, light))]; });
  return (u, v) => { let best = cells[0], d = 9; for (const c of cells) { const e = (c[0] - u) ** 2 * 0.22 + (c[1] - v) ** 2; if (e < d) { d = e; best = c; } } return best[2]; };
};
const west = [-0.9781, 0.2079], CHOIR = 113.5;
/** The three windows in the west wall of the vestibule, each in the light of two lamps, so that every one throws two fields; and the windows of the choir on the side towards us. */
const WEST = [0.2, 0.5, 0.8].flatMap((f, i) => [[1.3, 1.15, 1, 0x62], [0.95, 2.2, 1.5, 0x4d]].map(([deep, north, power, seed]) => { const c = [-398 + 2.8 * f, -609.6 + 12.5 * f]; return { c, n: west, wide: 1.8, z0: 114.6, z1: 118, arch: 0.34, lamp: [c[0] + deep * 0.9781 + north * 0.2079, c[1] - deep * 0.2079 + north * 0.9781, 118.3], soft: 0.3, near: 9, power, glass: glass(seed + i * 5, 3, 4) }; }));
const EAST = [[[-362.05, -614.44], -56, 0x31], [[-359.68, -610.27], -16, 0x36], [[-360.5, -607.8], 32, 0x33]].map(([c, a, seed]) => { const n = [Math.cos(a * 0.017453), Math.sin(a * 0.017453)]; return { c, n, wide: 1.4, z0: CHOIR + 0.7, z1: CHOIR + 5.8, arch: 0.24, lamp: [c[0] - n[0] * 1.9, c[1] - n[1] * 1.9, CHOIR + 4.6], soft: 0.34, near: 4.5, power: 0.62, glass: glass(seed, 2, 6, 0.04), pane: glass(seed, 2, 9, 0.22) }; });
const FIELD = [7620, 3740, 8230, 4260];
/** The windows of the choir as they are painted: x, y of the middle of the foot, width, height, how far the right side stands lower, glass. */
const PAINTED = [[8010, 4075.6, 9.4, 54, 4.6, 0], [8051.6, 4084.8, 13.4, 56, 0, 1], [8072.6, 4075, 1.9, 48, -0.6, 2]];
// somebody comes up beside the nave, stops in the colours and goes on: metres east, north, above 400 m
const STOPS = [[-363.7, -623.4, 113.94], [-368.5, -619.8, 114.3], [-374, -616.6, 114.4], [-386.2, -614.6, 114.34], [-394.5, -613.9, 114.0], [-401.8, -612.0, 113.35], [-402.6, -615.2, 113.3], [-400.6, -619.6, 113.5], [-398.0, -623.4, 113.78], [-396.8, -627.3, 113.86], [-395.7, -632, 113.92]];
const VISIT = new Line(...[0, 1, 2].map((c) => Float32Array.from(STOPS, (p) => p[c])));
const HALT = STOPS.slice(1, 6).reduce((l, p, i) => l + Math.hypot(p[0] - STOPS[i][0], p[1] - STOPS[i][1]), 0), CALL = 260, COATS = ['#4d5a78', '#7a4350', '#4a6156', '#6d5a45', '#5b4a72'], CAPS = [null, '#b7443f', '#d9cfb8', '#3f6f93'];
/** Who stands in the light in the `i`th stretch of the evening, and where at second `t` of it; null when nobody is there. */
export function visitorAt(day, i, t, o = {}) {
  const r = mulberry32(hashCoords(day, i, 0x71c5)); if (r() < 0.3) return null;
  const from = 10 + r() * 40, v = 0.95 + r() * 0.2, stays = 55 + r() * 45, s = t - from, there = HALT / v; o.coat = COATS[Math.floor(r() * COATS.length)]; o.cap = CAPS[Math.floor(r() * CAPS.length)]; o.ph = r() * 6.28;
  const at = s < there ? s * v : s < there + stays ? HALT : HALT + (s - there - stays) * v; if (s < 0 || at > VISIT.len) return null;
  VISIT.at(at, 0, o); o.walks = at !== HALT; o.s = at; o.alpha = Math.min(smooth(at / 4), smooth((VISIT.len - at) / 5)); return o;
}

/* ------------------------------------------------------------ the plugin */

const STORY = {
  lamp: 'The poet Conrad Ferdinand Meyer lived in this house from 1877, for more than twenty years. It is a museum today, and you can visit his study.',
  bird: 'This page comes from Conrad Ferdinand Meyer’s window. It folds into a paper bird and flies to the lake.',
  king: 'Count Plater was a Polish patriot and owned the Broelberg. He founded the Polish museum in Rapperswil. He hoped to become King of Poland, but he never did.',
  glass: 'The church has three stained glass windows by Augusto Giacometti, given in 1923. They are in the west wall of the vestibule, which you cannot see from here.',
};

export function createNightTalesPlugin() {
  let sec = 0, sec0 = 0, t0 = 0, pace = 1, night = 0, today = 0, lampOn = false, kingOn = false, glassOn = null, housesOn = false, cards = [], flights = new Map(), birds = [], moon = null, moonOf = -1, heard = -1, lamp = null, field = null, panes = null, laid = 0;
  const P = {}, pose = {}, look = {}, someone = {}, c3 = [0, 0, 0], spare = [];

  function update(_dt, ctx) {
    const c = ctx.clock; lampOn = kingOn = housesOn = false; glassOn = null;
    if (!c || c.clockMode === 'deterministic' || !c.year) return;
    const now = c.zurichSecOfDay, late = now < 9 * HOUR, w = windowHours(c.year, c.month, c.dayOfMonth); if (!late && now < 21.8 * HOUR && !(w && now > w.from && now < w.to)) return;
    pace = Number.isFinite(c.speedMultiplier) ? c.speedMultiplier : 1;
    if (Math.abs(now - sec0 - (ctx.tSec - t0) * pace) > 1.2 * Math.max(1, Math.abs(pace))) { sec0 = now; t0 = ctx.tSec; }      // between two seconds of the clock everything goes on moving
    today = dayNumber(c.year, c.month, c.dayOfMonth); night = late ? today - 1 : today; sec = sec0 + (ctx.tSec - t0) * pace; if (late && sec > 0) sec += DAY;
    if (late && sec <= 0) sec += DAY;
    housesOn = ctx.mode === 'night' && (late || now >= 21.8 * HOUR);
    lampOn = housesOn && sec >= LAMP.on - 600 && sec < LAMP.off + 20;
    kingOn = ctx.mode !== 'day' && sec >= KING.from && sec < KING.to && isKingsNight(night) && clear(ctx.weather);
    if (w && now > w.from && now < w.to && ctx.mode !== 'day') glassOn = w;
    birds.length = 0;
    if (lampOn) {
      const slot = Math.floor((sec - LAMP.first) / SLOT);
      for (const i of [slot - 1, slot]) pagesOf(night, i).forEach((start, j) => {
        if (sec < start || sec > start + 75) return; const key = `${night}|${i}.${j}`; let f = flights.get(key); if (!f) { if (flights.size > 14) flights.clear(); flights.set(key, f = layFlight(night, i, j, start)); }
        if (sec - start < f.last) birds.push({ f, t: sec - start });
      });
    }
  }

  /* -------- the house of the poet */
  function pane(g, ctx, kx, ky, [x, y, w, h, d], grow = 0.35) { const X = ctx.toX((x - grow) / FULL_W), Y = ctx.toY((y - grow) / FULL_H), W = (w + 2 * grow) * kx, H = (h + 2 * grow) * ky, D = d * ky; g.moveTo(X, Y); g.lineTo(X + W, Y + D); g.lineTo(X + W, Y + D + H); g.lineTo(X, Y + H); g.closePath(); }
  function drawDark(g, ctx, a) {
    const kx = (ctx.toX(1) - ctx.toX(0)) / FULL_W, ky = (ctx.toY(1) - ctx.toY(0)) / FULL_H, was = g.globalAlpha, all = sec >= LAMP.on;
    const fill = (list, alpha) => { g.globalAlpha = was * alpha * a; g.fillStyle = '#18213a'; g.beginPath(); for (const p of list) pane(g, ctx, kx, ky, p.p); g.fill(); if (kx > 0.45) { g.fillStyle = '#27344f'; g.beginPath(); for (const p of list) { const [x, y, w, h, d] = p.p; pane(g, ctx, kx, ky, [x, y, w, h * 0.32, d], 0.35); } g.fill(); } };
    if (all) fill(PANES, 1); else for (const p of PANES) { const on = smooth((sec - p.out) / 50); if (on > 0) { spare[0] = p; fill(spare, on); } }
    if (kx > 0.5) {                                                    // the balcony stands before its window, bars and frames before the others
      const L = (x0, y0, x1, y1) => { g.moveTo(ctx.toX(x0 / FULL_W), ctx.toY(y0 / FULL_H)); g.lineTo(ctx.toX(x1 / FULL_W), ctx.toY(y1 / FULL_H)); }; const n = all ? 1 : smooth((sec - PANES[5].out) / 50); if (n > 0) { g.globalAlpha = was * a * n; g.strokeStyle = '#0c1220'; g.lineWidth = 0.75 * kx; g.beginPath(); L(10076.4, 5468.4, 10088, 5467); for (let i = 0; i < 4; i++) L(10078.6 + i * 2.6, 5468.2 - i * 0.3, 10078.6 + i * 2.6, 5475.4 - i * 0.3); g.stroke(); }
      if (all) { g.globalAlpha = was * a * 0.8; g.strokeStyle = '#48557a'; g.lineWidth = 0.55 * kx; g.beginPath(); for (const p of FRONT) if (p[2] > 6 && p[3] > 8) { const n2 = p[2] > 12 ? 4 : 2; for (let i = 1; i < n2; i++) L(p[0] + (p[2] * i) / n2, p[1] + (p[4] * i) / n2, p[0] + (p[2] * i) / n2, p[1] + p[3] + (p[4] * i) / n2); } g.stroke(); }
    }
    g.globalAlpha = was;
  }
  /** The lamp at a moment: 0 out, 1 burning; an oil flame is never quite still. */
  const flame = (t) => { const s = sec, up = smooth((s - LAMP.on + 90) / 90), down = 1 - smooth((s - LAMP.off + 4) / 5); return up * down * (0.93 + 0.045 * Math.sin(t * 2.3) + 0.03 * Math.sin(t * 7.1 + Math.sin(t * 1.7) * 2) + 0.02 * Math.sin(t * 13.7)); };
  function warmPane() {
    if (panes) return panes; const c = document.createElement('canvas'); c.width = 40; c.height = 56; const g = c.getContext('2d');
    g.fillStyle = '#e08a34'; g.fillRect(0, 0, 40, 56); for (const [r, col] of [[46, 'rgba(244,164,66,0.8)'], [33, 'rgba(255,192,94,0.75)'], [21, 'rgba(255,220,138,0.8)'], [11, 'rgba(255,240,190,0.85)']]) for (let q = 0; q < 4; q++) { g.fillStyle = col.replace(/[\d.]+\)$/, (a) => `${a.slice(0, -1) / 4})`); g.beginPath(); g.arc(27, 33, r + q * 2.4 - 4, 0, 6.2832); g.fill(); }
    return (panes = c);
  }
  /** The window of the study: the light of the lamp, somebody at the desk who writes, the bars in front. */
  function drawStudy(g, ctx, t, a) {
    const kx = (ctx.toX(1) - ctx.toX(0)) / FULL_W, ky = (ctx.toY(1) - ctx.toY(0)) / FULL_H, f = flame(t), x = ctx.toX(10045 / FULL_W), y = ctx.toY(5464.1 / FULL_H), w = 10.2, h = 13.6, was = g.globalAlpha;
    g.save(); g.transform(kx, -0.14 * kx, 0, ky, x, y); g.globalAlpha = was * a; g.beginPath(); g.rect(-0.3, -0.3, w + 0.6, h + 0.6); g.clip();
    g.fillStyle = '#18213a'; g.fillRect(-1, -1, w + 2, h + 2); g.globalAlpha = was * a * Math.min(1, f * 1.02); g.drawImage(warmPane(), -0.4, -0.4, w + 0.8, h + 0.8);
    if (kx > 0.4) {                                                    // his shadow on the curtain: he bends over the page, dips the pen, leans back and thinks
      const turn = 74, n = Math.floor(sec / turn), d = sec - n * turn, here = smooth((d - 6) / 3) * (1 - smooth((d - 60) / 3)), think = smooth((d - 32) / 1.6) * (1 - smooth((d - 40) / 1.6)), nod = 0.16 * Math.sin(t * 0.8) + (1 - think) * 0.1 * Math.sin(t * 2.1), pen = (1 - think) * (0.5 * Math.sin(t * 3.1) + 0.24 * Math.sin(t * 8.3));
      if (here > 0 && f > 0.05) {
        g.globalAlpha = was * a * here * Math.min(1, f * 1.4) * 0.8; g.fillStyle = g.strokeStyle = '#4a2415'; g.lineCap = 'round'; const hx = 3.0 + (1 - here) * -4 - think * 0.5, hy = 6.3 - think * 0.7 + nod;
        g.beginPath(); g.moveTo(-1, 15); g.lineTo(-1 + (1 - here) * -4, 11.6); g.quadraticCurveTo(hx - 2.4, hy + 2.1, hx - 0.3, hy + 1.6); g.quadraticCurveTo(hx + 1.9, hy + 2.6, hx + 2.2, 15); g.fill();
        g.beginPath(); g.ellipse(hx, hy, 1.45, 1.75, 0.35 - think * 0.4, 0, 6.2832); g.fill(); g.beginPath(); g.moveTo(hx + 0.9, hy + 0.3); g.lineTo(hx + 1.95, hy + 0.75); g.lineTo(hx + 0.8, hy + 1.4); g.fill();
        g.lineWidth = 1.05; g.beginPath(); g.moveTo(hx + 0.4, hy + 3.4); g.quadraticCurveTo(hx + 2.4, 13.2, 6.4 + pen * 0.6, 12.1 - think * 0.8); g.stroke(); g.lineWidth = 0.32; g.beginPath(); g.moveTo(6.5 + pen * 0.6, 12.2 - think * 0.8); g.lineTo(7.9 + pen * 0.7, 9.4 - think * 0.8); g.stroke();
      }
      g.globalAlpha = was * a * f; g.fillStyle = '#fff6d2'; g.beginPath(); g.ellipse(8.0, 7.6, 0.5, 0.95 + 0.12 * Math.sin(t * 9), 0, 0, 6.2832); g.fill();
    }
    g.globalAlpha = was * a * 0.85; g.strokeStyle = '#6f4527'; g.lineWidth = 0.55; g.beginPath(); g.moveTo(w / 2, -1); g.lineTo(w / 2, h + 1); g.moveTo(-1, 4.6); g.lineTo(w + 1, 4.6); g.stroke();
    g.restore();
  }

  function getDrawables(cam, ctx) {
    cards = [];
    if (!housesOn && !kingOn && !glassOn) return [];
    const { depthMgr, worldW, worldH, wScale, tSec, mode } = ctx, k = 4 * wScale * cam.scale, m = 4 * wScale, dpr = Math.max(1, cam.dpr || 1), list = [], css = k / dpr;      // k: canvas points to the metre
    const inBox = (x0, y0, x1, y1) => ctx.boxInView(x0 / FULL_W, y0 / FULL_H, x1 / FULL_W, y1 / FULL_H), place = (o) => { project(o.x, o.y, o.z, P); return { u: P.u, v: P.v, d16: P.d16 }; };
    /** Is anything in front of a body `r` metres wide to each side that reaches from `lo` to `hi`? Only then it has to be cut out. */
    const hides = (o, r, lo, hi) => {
      if (!depthMgr || !depthMgr.isOccludedAt) return false;
      for (let n = 0; n < 4; n++) { project(o.x, o.y, o.z + mix(lo, hi, n / 3), P); const wx = P.u * worldW, wy = P.v * worldH, d = P.d16; for (let i = -1; i <= 1; i++) if (depthMgr.isOccludedAt(wx + i * r * m, wy, d, worldW, worldH)) return true; }
      return false;
    };

    if (housesOn && css > 1.4) {
      const a = smooth((css - 1.4) / 1);
      if (inBox(9960, 5370, 10140, 5520)) list.push({ layer: 'ground_y', sortY: (5480 / FULL_H) * worldH, draw(g) { drawDark(g, ctx, a); } });
      if (lampOn && inBox(9700, 5300, 10500, 5800)) {
        const f = flame(tSec);
        if (depthMgr && (!lamp || lamp.of !== depthMgr.getMasks().depthU16)) lamp = layLight([{ c: [-52.95, -450.74], n: [1, 0], wide: 1.05, z0: 93.5, z1: 95.05, arch: 0, lamp: [-54.0, -450.5, 95.2], soft: 0.24, near: 8.5, power: 1, glass: (u, v) => (Math.abs(u) < 0.07 || Math.abs(v - 0.64) < 0.035 ? [0.2, 0.12, 0.05] : [1, 0.62, 0.26]) }], [9905, 5505, 10260, 5690], 2, depthMgr, FULL_W, FULL_H, 0.8);
        if (lamp) lamp.work(2.5);
        if (lamp) list.push({ layer: 'ground_y', sortY: (5500 / FULL_H) * worldH, draw(g) { placeLight(g, lamp, ctx.toX(lamp.box[0] / FULL_W), ctx.toY(lamp.box[1] / FULL_H), (ctx.toX(1) - ctx.toX(0)) / FULL_W, f * a, 0); } });
        list.push({ layer: 'ground_y', sortY: (5481 / FULL_H) * worldH, draw(g) {
          const x = ctx.toX(STUDY.x / FULL_W), y = ctx.toY(STUDY.y / FULL_H); if (f > 0.02) { blitGlow(g, x, y, 5.2 * k, '255,170,84', 0.3 * f * a, 4.6 * k); blitGlow(g, x, y, 1.9 * k, '255,204,128', 0.42 * f * a); }
          drawStudy(g, ctx, tSec, a);
        } });
        if (f > 0.3) cards.push({ kind: 'easter_egg', id: 'egg:meyer_lamp', wx: (STUDY.x / FULL_W) * worldW, wy: (STUDY.y / FULL_H) * worldH, radiusCss: 22, title: 'Conrad Ferdinand Meyer’s window', sub: 'Conrad Ferdinand Meyer-Haus', egg: 'meyer_lamp', story: STORY.lamp, specs: [['Poet', 'Conrad Ferdinand Meyer (1825–1898)'], ['Light on', `Every night, ${hhmm(LAMP.on)} to ${hhmm(LAMP.off)}`]] });
      }
      for (const b of birds) {
        const o = flightAt(b.f, b.t, (b.o = b.o || {})), q = place(o), x = ctx.toX(q.u), y = ctx.toY(q.v), kk = Math.max(k, (9 * dpr) / 2); if (!ctx.inView(x, y, 40) || o.alpha < 0.02) continue;
        const wx = q.u * worldW, wy = q.v * worldH, r = (1.5 * kk) / k;
        list.push({ layer: 'air', sortY: wy, depthMasked: o.z < 108 && hides(o, r, -r, r), wx, wy, bounds: { ex: r * m, eyUp: r * m, eyDn: r * m }, d16: q.d16, extraVertPx: 4, draw(g) { const was = g.globalAlpha; g.globalAlpha = was * o.alpha * a; blitGlow(g, x, y, 2.3 * kk, o.warm > 0.35 ? '255,214,150' : 'moonlight', 0.17 * o.alpha * a); drawPaperBird(g, x, y, kk, o.size, o); g.globalAlpha = was; } });
        const paper = o.fold < 0.6; if (o.alpha > 0.25) cards.push({ kind: 'easter_egg', id: `egg:meyer_lamp:${night}:${b.f.id}`, wx, wy, radiusCss: 16, moves: true, title: paper ? 'Written page' : 'Paper bird', sub: 'Conrad Ferdinand Meyer-Haus', egg: 'meyer_lamp', story: STORY.bird, specs: [['Flies to', 'Lake Zurich']] });
      }
    }

    if (kingOn) {
      const o = kingAt(sec - KING.from, pose), q = place(o), x = ctx.toX(q.u), y = ctx.toY(q.v), a = smooth((sec - KING.from) / 22) * (1 - smooth((sec - KING.to + 34) / 32)), s = (k / 4) * 1.08, wx = q.u * worldW, wy = q.v * worldH;
      const seen = Math.min(smooth((css - 1) / 1), a); if (a > 0.2) cards.push({ kind: 'easter_egg', id: 'egg:plater', wx, wy: wy - 0.9 * m, radiusCss: 18, moves: true, title: 'Count Ladislas Plater', sub: 'Broelberg', egg: 'plater', story: STORY.king, specs: [['Lived', '1808–1889'], ['When', 'Clear nights around full moon'], ['Crown', 'Made of paper']], live: () => ({ now: pose.says }) });
      if (seen > 0.01 && ctx.inView(x, y, 60)) {
        const slot = Math.floor(sec / 60); if (moonOf !== slot) { moonOf = slot; const c = ctx.clock; moon = moonAt(today + c.zurichSecOfDay / DAY - (c.tzLabel === 'CET' ? 1 : 2) / 24); }
        const tx = Math.cos(o.yaw), ty = Math.sin(o.yaw), side = tx * 0.2079 + ty * 0.9781, to = tx * 0.9781 - ty * 0.2079, mist = Math.max(0.35, 1 - a);
        look.side = Math.abs(side) < 0.3 ? (side < 0 ? -0.3 : 0.3) : side; look.back = to < -0.45 ? 1 : 0; for (const n of ['step', 'gait', 'bow', 'wave', 'fix', 'reach', 'crown', 'slip']) look[n] = o[n]; look.sway = tSec + 0.7;
        const fig = paintKing(Math.min(s, 16), look, tSec), long = clamp(1 / Math.tan(Math.max(6, moon.alt) * 0.017453), 1.05, 3), az = (moon.az + 180) * 0.017453, ex = Math.sin(az), ey = Math.cos(az), scr = (X, Y, l) => [l * (X * 0.2079 + Y * 0.9781), -l * 0.5 * (X * -0.9781 + Y * 0.2079)];      // his shadow lies away from the real moon
        const reach = (long * 2.2 + 1) * m;
        list.push({ layer: 'ground_y', sortY: wy - 1, draw(g) { blitGlow(g, x + 0.8 * k * Math.sin(tSec * 0.13), y - 0.6 * k, 6 * k, '206,220,246', 0.22 * mist * seen + 0.1 * seen, 2.1 * k); } });
        list.push({ layer: 'ground_y', sortY: wy - 0.6, depthMasked: !!depthMgr, wx, wy, groundPlane: true, bounds: { ex: reach, eyUp: reach * 0.55, eyDn: reach * 0.55 }, d16: q.d16, extraVertPx: 0, draw(g) { placeKingShadow(g, fig, x, y, 0.46 * seen, s, scr(ex, ey, long), scr(-ey, ex, 1)); } });
        list.push({ layer: 'ground_y', sortY: wy, depthMasked: hides(o, 0.6, 0.2, 2.2), wx, wy, bounds: { ex: 1.5 * m, eyUp: 2.7 * m, eyDn: 0.4 * m }, d16: q.d16, extraVertPx: 2, draw(g) { placeKing(g, fig, x, y, seen, s); } });
        if (o.roll) { const r = o.roll, w = place(r), X = ctx.toX(w.u), Y = ctx.toY(w.v) - r.up * k; list.push({ layer: 'ground_y', sortY: w.v * worldH + 0.5, depthMasked: hides(r, 0.3, 0.2, 0.6), wx: w.u * worldW, wy: w.v * worldH, bounds: { ex: 0.9 * m, eyUp: 2.4 * m, eyDn: 0.4 * m }, d16: w.d16, extraVertPx: 2, draw(g) { drawRollingCrown(g, X, Y, s, r.turn, r.lies, seen); } }); }
        if (a < 0.97 || mode === 'night') list.push({ layer: 'air', sortY: wy, draw(g) { for (let i = 0; i < 3; i++) blitGlow(g, x + (Math.sin(tSec * 0.11 + i * 2.1) * 1.6 + (i - 1) * 1.5) * k, y + (0.1 + 0.25 * i) * k, (2.6 + i * 0.5) * k, '214,226,246', (0.1 + 0.34 * (1 - a)) * Math.min(1, a * 5), 0.9 * k); } });
      }
    }

    if (glassOn && depthMgr && css > 0.5 && inBox(...FIELD)) {
      const snow = !!(ctx.weather && (Number(ctx.weather.snowCover) > 0.3 || ctx.weather.condition === 'snow')), of = depthMgr.getMasks().depthU16;
      if (of && (!field || field.of !== of || field.snow !== snow)) { field = layLight(snow ? [...WEST.map((w) => ({ ...w, near: 12 })), ...EAST.map((w) => ({ ...w, near: 6 }))] : [...WEST, ...EAST], FIELD, 3, depthMgr, FULL_W, FULL_H, snow ? 1.9 : 1.35); field.snow = snow; laid = 0; }
      if (field && !field.ready) { field.work(3); laid = tSec; }
      const a = smooth((sec - glassOn.from) / 420) * (1 - smooth((sec - glassOn.to + 100) / 95)) * (mode === 'night' ? 1 : 0.6) * smooth((css - 0.5) / 0.5) * clamp((tSec - laid) / 0.6);
      if (field && field.ready && a > 0.01) {
        const kx = (ctx.toX(1) - ctx.toX(0)) / FULL_W;
        list.push({ layer: 'ground_y', sortY: -1e6, draw(g) { placeLight(g, field, ctx.toX(field.box[0] / FULL_W), ctx.toY(field.box[1] / FULL_H), kx, a, tSec); } });
        list.push({ layer: 'ground_y', sortY: (4080 / FULL_H) * worldH, draw(g) { choir(g, ctx, kx, a, tSec); } });
        const i = Math.floor(sec / CALL), o = visitorAt(today, i, sec - i * CALL, someone);
        if (o && css > 1.2) {
          const q = place(o), x = ctx.toX(q.u), y = ctx.toY(q.v), lit = lightHere(o.x, o.y, o.z + 1.2), right = o.tx * 0.2079 + o.ty * 0.9781, wx = q.u * worldW, wy = q.v * worldH;
          if (ctx.inView(x, y, 30)) list.push({ layer: 'ground_y', sortY: wy, depthMasked: hides(o, 0.5, 0.2, 1.6), wx, wy, bounds: { ex: 0.9 * m, eyUp: 2.2 * m, eyDn: 0.5 * m }, d16: q.d16, extraVertPx: 2, draw(g) {
            const was = g.globalAlpha; g.globalAlpha = was * o.alpha; drawMiniPersonV2(g, x, y, ctx.s * 0.96, { coatCol: shadeHex(o.coat, 1, mode), pantsCol: '#2b3040', hairCol: '#4a3a30', hatCol: o.cap, scarfCol: '#c9bfae', facing: o.walks ? (right < 0 ? -1 : 1) : 1, isNight: mode === 'night', overcast: true, phase: o.walks ? (o.s / 1.45) * 6.2832 : 0.12 * Math.sin(tSec * 0.7 + o.ph), canvasW: cam.width, canvasH: cam.height });
            if (lit) { blitGlow(g, x + 0.1 * k, y - 0.8 * k, 0.75 * k, lit, 0.5 * a * o.alpha, 1.15 * k); } g.globalAlpha = was;
          } });
        }
        if (ctx.weather && ctx.weather.condition === 'snow' && field.spots.length && css > 1.6) list.push({ layer: 'air', sortY: 0, draw(g) { flakes(g, ctx, k, dpr, a, tSec); } });
        if (a > 0.25) cards.push({ kind: 'easter_egg', id: 'egg:giacometti', wx: (7925 / FULL_W) * worldW, wy: (3905 / FULL_H) * worldH, radiusCss: 26, title: 'Windows by Augusto Giacometti', sub: 'Reformierte Kirche Kilchberg', egg: 'giacometti', story: STORY.glass, specs: [['Title', '“Night in Gethsemane”'], ['Light on', `Winter evenings until ${hhmm(glassOn.to)}`]] });
      }
    }
    return list;
  }

  /** What colour the light has at a place, as a key for a glow; null in the dark. */
  function lightHere(x, y, z) {
    let r = 0, g = 0, b = 0; for (const w of WEST) if (lightThrough(w, ...w.lamp, x, y, z, c3)) { r += c3[0]; g += c3[1]; b += c3[2]; }
    const top = Math.max(r, g, b); if (top < 0.02) return null; const s = 51 / top, q = (v) => Math.round(v * s) * 5; return `${q(r)},${q(g)},${q(b)}`;
  }
  /** Snow that falls through the light takes its colour for a moment. */
  function flakes(g, ctx, k, dpr, a, t) {
    const S = field.spots, n = Math.min(90, S.length * 2), slant = 0.16 + Math.min(0.5, (ctx.weather.windSpeedKmh || 0) * 0.014), was = g.globalAlpha; g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const h = hashCoords(i, 3, 0x5f1a), T = 4.2 + (h % 100) / 50, f = t / T + (h >>> 8) / 1e6, turn = Math.floor(f), q = S[hashCoords(i, turn, 0x77) % S.length], up = (1 - (f - turn)) * 5.4; let r = 0, gr = 0, b = 0;
      for (const list of [WEST, EAST]) for (const w of list) if (lightThrough(w, ...w.lamp, q[0], q[1], q[2] + up, c3)) { r += c3[0]; gr += c3[1]; b += c3[2]; }
      const top = Math.max(r, gr, b); if (top < 0.03) continue; project(q[0], q[1], q[2] + up, P); const x = ctx.toX(P.u) - slant * up * k + Math.sin(up * 2.1 + i) * 0.12 * k, y = ctx.toY(P.v), d = dpr * (1.3 + 0.12 * (k / dpr)) * (0.7 + ((h >>> 4) % 100) / 150), s = 255 / top;
      g.globalAlpha = was * a * Math.min(1, top * 2.6) * Math.min(1, (5.4 - up) * 2); g.fillStyle = `rgb(${Math.round(60 + 0.76 * r * s)},${Math.round(60 + 0.76 * gr * s)},${Math.round(60 + 0.76 * b * s)})`; g.fillRect(x - d / 2, y - d * 0.28, d, d * 0.56); g.fillRect(x - d * 0.28, y - d / 2, d * 0.56, d);
    }
    g.globalAlpha = was; g.globalCompositeOperation = 'source-over';
  }
  let stained = null;
  /** The windows of the choir on the side towards us glow softly in colour. */
  function choir(g, ctx, kx, a, t) {
    if (!stained) stained = PAINTED.map(([, , w, h, d, n]) => {
      const Z = 4, c = document.createElement('canvas'); c.width = Math.ceil(w * Z); c.height = Math.ceil((h + Math.abs(d)) * Z); const q = c.getContext('2d'), I = q.createImageData(c.width, c.height), W = EAST[n];
      for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) {
        const u = ((i + 0.5) / c.width) * 2 - 1, y = (j + 0.5) / Z - (d < 0 ? -d : 0) - (d * (u + 1)) / 2, v = 1 - y / h; if (v < 0 || v > 1 || Math.abs(u) > (v > 0.84 ? 1 - ((v - 0.84) / 0.16) ** 1.7 : 1)) continue;
        const col = W.pane(u, v), lead = w > 4 && (Math.abs(u) < 0.07 || W.pane(u + 0.09, v) !== col || W.pane(u, v + 0.012) !== col), e = (j * c.width + i) * 4; for (let z = 0; z < 3; z++) I.data[e + z] = lead ? 24 : 255 * col[z]; I.data[e + 3] = lead ? 170 : 226;
      }
      q.putImageData(I, 0, 0); return c;
    });
    const was = g.globalAlpha, breath = 0.94 + 0.06 * Math.sin(t * 0.5);
    PAINTED.forEach(([x, y, w, h, d], i) => { const X = ctx.toX((x - w / 2) / FULL_W), Y = ctx.toY((y - h - Math.max(0, d) / 2) / FULL_H); g.globalAlpha = was * a * breath * 0.9; g.drawImage(stained[i], X, Y, w * kx, (h + Math.abs(d)) * kx); if (w > 4) blitGlow(g, ctx.toX(x / FULL_W), ctx.toY((y - h * 0.45) / FULL_H), 17 * kx, i ? '120,110,255' : '96,120,255', 0.3 * a * breath, 38 * kx); });
    g.globalAlpha = was;
  }

  function getAudioSignals() {
    if (!lampOn || !birds.length || pace <= 0 || pace > 4) { heard = sec; return []; }
    const out = [], step = sec - heard, was = sec - (step > 0 && step < 3 ? step : 0); heard = sec; if (was === sec) return out;
    const O = {};
    for (const b of birds) {
      const s = b.f.start, hit = (t) => was < s + t && sec >= s + t, put = (sound, level, rate) => { flightAt(b.f, sec - s, O); project(O.x, O.y, O.z, P); out.push({ id: `page:${b.f.id}:${sound}`, sound, shot: true, u: P.u, v: P.v, x: O.x, y: O.y, z: O.z, level, rate }); };
      if (hit(0.3)) put('paper', 0.8, 1); if (hit(b.f.t1 + 0.2)) put('paper', 1, 1.12); if (hit(b.f.t1 + 1.5)) put('paper', 0.6, 1.25);
      for (let i = 0; i < 4; i++) if (hit(b.f.t1 + 2.7 + i * 2.4)) put('wings', 0.6 - i * 0.12, 0.86);
    }
    return out;
  }

  return {
    id: 'night_tales', name: 'Tales of the night', category: 'events', layers: ['ground_y', 'air'], priority: 43, enabledByDefault: true,
    init() { cards = []; lamp = field = null; }, update, getDrawables, getInspectables: () => cards, getAudioSignals,
    getLivingCounts: () => ({ paperBirds: birds.length, paperKing: kingOn ? 1 : 0 }),
  };
}
