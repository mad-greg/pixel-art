/**
 * When the ships of the ZSG are off Kilchberg: the published timetable of 2026 for spring to autumn, and the winter times of the Swiss timetable at the station
 * "Kilchberg ZH (See)". Times are the departure at the pier. The ships of the long lake cruise and the paddle steamers do not call here; they go by further out, at a
 * time worked out from their stops before and after. Every ship goes `south` (Rüschlikon, Thalwil) or `north` (Zürich).
 */
import { dayNumber, isHoliday, weekdayOf } from '../town/buses.js?v=27.0';
import { toEdge, xOf, yOf } from './lake_events.js?v=27.0';
import { metersToUv, uvToMeters } from './spatial.js?v=27.0';

const at = (...list) => list.map((s) => { const [h, m] = s.split(':'); return h * 3600 + m * 60; });
const hourly = (from, to, minute) => Array.from({ length: to - from + 1 }, (_, i) => (from + i) * 3600 + minute * 60);
const NONE = [];

/** 'main' while the ships come every hour, 'winter' for the rest of the year. */
export const periodOf = (m, d) => (m > 4 && m < 10) || (m === 4 && d >= 3) || (m === 10 && d <= 18) ? 'main' : 'winter';

/** The calls and passages of a day for each ship: seconds of the day. */
export function shipsOn(y, m, d) {
  const n = dayNumber(y, m, d), dow = weekdayOf(n), sunday = dow === 0 || isHoliday(n), weekend = sunday || dow === 6;
  if (periodOf(m, d) === 'winter') {
    const xmas = m === 12 && d >= 19;                                  // the days around Christmas have a timetable of their own
    return {
      south: xmas ? NONE : weekend ? at('11:57', '12:57', '13:57') : at('12:57'),
      north: xmas ? at('11:02', '12:02', '13:02', '15:02', '16:02', '17:02') : weekend ? at('12:02', '15:02', '16:02', '17:02') : at('12:02', '15:02'),
      long: { south: NONE, north: NONE }, stadt_zuerich: { south: NONE, north: NONE }, stadt_rapperswil: { south: NONE, north: NONE },
    };
  }
  const summer = m > 4 && m < 10, high = m > 5 && m < 9, dayTrip = high && sunday, steam = summer || weekend;
  const long = { south: summer ? at('10:43', '11:43', '15:43', '17:43') : at('11:43'), north: summer ? at('14:28', '15:28', '19:28') : at('15:28') };
  if (dayTrip) { long.south = at('10:43', '15:43'); long.north = at('14:28', '19:28'); }
  return {
    south: hourly(10, 19, 57), north: hourly(11, 20, 2), long,
    stadt_zuerich: !steam ? { south: NONE, north: NONE } : dayTrip ? { south: at('11:43'), north: at('15:28') } : { south: at('12:50'), north: at('16:18') },
    stadt_rapperswil: { south: dayTrip ? at('17:43') : NONE, north: NONE },
  };
}

let seen = '', plan = null;
/** The plan of the day of a clock; a clock without a date counts as a working day in summer or winter. */
export function planOf(c) {
  const y = c.year || 2026, m = c.month || (c.season === 'winter' ? 1 : 7), d = c.dayOfMonth || 15, key = `${y}-${m}-${d}`;
  if (key !== seen) { seen = key; plan = shipsOn(y, m, d); }
  return plan;
}

/** A line without its small bends: each point is the middle of its neighbours up to `r` on both sides. */
const calm = (M, r) => M.map((_, i) => { const k = Math.min(r, i, M.length - 1 - i); let x = 0, y = 0; for (let j = i - k; j <= i + k; j++) { x += M[j].xM; y += M[j].yM; } return { xM: x / (2 * k + 1), yM: y / (2 * k + 1) }; });
const BEYOND = 260, EASE = 380;
/**
 * A way beside the painted one, `out` metres further from the shore, from one cut edge of the model to the other. `back`: towards Zürich.
 * With `stop` (a share of the painted way) it comes in to the pier; without, it is a calm line.
 */
export function lane(ship, stop, out = 0, back = false) {
  const P = ship.pts, n = P.length, step = ship.length_m / (n - 1), painted = P.map((p) => uvToMeters(p[0], p[1])), M = stop === null ? calm(calm(painted, 90), 90) : painted, more = Math.round(BEYOND / step), pts = []; let before = 0;
  const slope = (P[n - 1][3] - P[0][3]) / (P[n - 1][1] - P[0][1]), k0 = stop === null ? 0 : stop * (n - 1), first = Math.max(0, Math.min(n - 1, Math.round(k0)));
  const end = (i, j) => { const x = M[i].xM - M[j].xM, y = M[i].yM - M[j].yM, l = Math.hypot(x, y) || 1; return [x / l, y / l]; }, a = end(0, 24), b = end(n - 1, n - 25);
  for (let i = -more; i < n + more; i++) {
    const c = Math.max(0, Math.min(n - 1, i)), over = (i - c) * step, e = i < 0 ? a : b, x = M[c].xM + e[0] * Math.abs(over), y = M[c].yM + e[1] * Math.abs(over);
    const [dx, dy] = i < 0 ? [-a[0], -a[1]] : i >= n ? b : end(Math.min(n - 1, c + 10), Math.max(0, c - 10));
    let w = 1; if (stop !== null) { const s = Math.max(0, Math.min(1, (Math.abs(i - first) * step - 45) / EASE)); w = s * s * (3 - 2 * s); }
    const q = metersToUv(x - dy * out * w, y + dx * out * w);
    if (toEdge(xOf(q.u), yOf(q.v)) <= 0) { if (i < k0) before++; continue; }
    pts.push([q.u, q.v, 0, Math.round(P[0][3] + slope * (q.v - P[0][1]))]);
  }
  const m = pts.length - 1, f = ((stop === null ? 0.5327 : stop) * (n - 1) + more - before) / m;
  if (back) pts.reverse();
  return { ...ship, pts, length_m: m * step, closed: false, frac: back ? 1 - f : f };
}
