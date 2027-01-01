/** What kind of day it is in Kilchberg: weekday, public holiday, lessons or school holidays, season, daylight. Days are counted since 1970. */
import { dayNumber, easter, isHoliday, weekdayOf } from './buses.js?v=33.14';

const dateOf = (n) => { const d = new Date(n * 864e5); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]; };
const monday = (n) => n - ((weekdayOf(n) + 6) % 7);
/** The Monday of a week as they are numbered in Switzerland (ISO). */
export const weekStart = (y, w) => monday(dayNumber(y, 1, 4)) + (w - 1) * 7;

const NAMES = { 101: "New Year's Day", 102: 'Berchtold Day', 501: 'Labour Day', 801: 'Swiss National Day', 1225: 'Christmas Day', 1226: "St Stephen's Day" };
export function holidayName(n) {
  if (!isHoliday(n)) return null;
  const [y, m, d] = dateOf(n), k = n - dayNumber(y, ...easter(y));
  return NAMES[m * 100 + d] || { '-2': 'Good Friday', 1: 'Easter Monday', 39: 'Ascension Day', 50: 'Whit Monday' }[k] || 'Public holiday';
}

/** School holidays by the rule of the school in Kilchberg: weeks 7-8, 17-18 (16-17 when Easter Monday is in week 16), 29-33, 41-42 and Christmas. */
export function schoolHoliday(n) {
  const [y] = dateOf(n), at = (w) => weekStart(y, w) - 2, easterMonday = dayNumber(y, ...easter(y)) + 1, spring = monday(easterMonday) === weekStart(y, 16) ? 16 : 17;
  for (const [name, a, weeks] of [['sports', at(7), 2], ['spring', at(spring), 2], ['summer', at(29), 5], ['autumn', at(41), 2]]) if (n >= a && n < a + weeks * 7 + 2) return { name, id: `${name}${y}`, from: a, to: a + weeks * 7 + 1 };
  for (const q of [y - 1, y]) {                                        // from the last Saturday before the 23rd, sixteen days
    const x = dayNumber(q, 12, 23), a = x - ((weekdayOf(x) + 1) % 7);
    if (n >= a && n < a + 16) return { name: 'christmas', id: `christmas${q}`, from: a, to: a + 15 };
  }
  return null;
}
/** Single days without lessons: Sechseläuten, Knabenschiessen, Maundy Thursday, the Friday after Ascension. */
function freeDay(n) {
  const [y, m, d] = dateOf(n), k = n - dayNumber(y, ...easter(y)), dow = weekdayOf(n);
  return k === -3 || k === 40 || (dow === 1 && ((m === 4 && d >= 15 && d <= 21) || (m === 9 && d >= 10 && d <= 16)));
}

const cache = new Map();
export function dayInfo(n) {
  let D = cache.get(n);
  if (D) return D;
  const [y, m, d] = dateOf(n), dow = weekdayOf(n) || 7, holiday = holidayName(n), free = schoolHoliday(n), yd = n - dayNumber(y, 1, 1);
  const tilt = 23.44 * Math.sin(((yd - 80) / 365.25) * 2 * Math.PI) * Math.PI / 180, half = Math.acos(Math.max(-1, Math.min(1, -Math.tan(47.32 * Math.PI / 180) * Math.tan(tilt)))) * 720 / Math.PI;
  const summerTime = n > monday(dayNumber(y, 3, 31) + 1) - 2 && n < monday(dayNumber(y, 10, 31) + 1) - 1, noon = 746 + (summerTime ? 60 : 0) - 9 * Math.sin((4 * Math.PI * (yd - 81)) / 365);
  D = {
    n, y, m, d, dow, holiday, off: dow === 7 || !!holiday, weekend: dow >= 6 || !!holiday, schoolHoliday: free, lessons: dow < 6 && !holiday && !free && !freeDay(n),
    season: m === 12 || m <= 2 ? 'winter' : m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'autumn', dawn: Math.round(noon - half), dusk: Math.round(noon + half), week: Math.floor((monday(n) - 4) / 7),
    fest: m === 8 ? n - weekStart(y, 33) - 3 : -1,      // Thursday, Friday, Saturday of the Dorffest: 0, 1, 2
    race: m === 6 && dow === 5 && d <= 7,      // the Schnällschte Chilchberger
    label: holiday || (free ? { sports: 'Sports holidays', spring: 'Spring holidays', summer: 'Summer holidays', autumn: 'Autumn holidays', christmas: 'Christmas holidays' }[free.name] : dow === 7 ? 'Sunday' : dow === 6 ? 'Saturday' : 'Working day'),
  };
  if (cache.size > 60) cache.clear();
  cache.set(n, D);
  return D;
}
