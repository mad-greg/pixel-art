#!/usr/bin/env node
/**
 * Do the buses keep their streets, their stops and their timetable? Lives through parts of different days in the town (docs/js/town/)
 * without a browser, writes down when each bus stands at which stop, and compares that with every departure of the real timetable.
 *
 *   node tests/audit_buses.mjs           all stretches
 *   node tests/audit_buses.mjs 2/6       the second of six parts, to run them side by side
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const load = (f) => import(path.join(DOCS, 'js', f));
const read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const { createTown } = await load(`town/town.js${VER}`);
const { dayNumber, weekdayOf, kindOfDay, isHoliday, tripsOf } = await load(`town/buses.js${VER}`);
const { ZVV_KILCHBERG_ROUTES: ROUTES } = await load(`specs/zvv_kilchberg.js${VER}`);
const { SWISS_POST_KILCHBERG_ROUTES } = await load(`specs/postal_kilchberg.js${VER}`);
const { createKilchbergClock } = await load(`living/clock.js${VER}`);
const raw = read('kilchberg_town.json');
const { openResidents } = await load(`town/residents.js${VER}`);
const citizens = openResidents(read('kilchberg_citizens.json'));
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };
const DAY = 86400;
const hhmm = (s) => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;

// ---- the calendar ------------------------------------------------------------------------------------------------------------
for (const [y, m, d] of [[2026, 1, 1], [2026, 1, 2], [2026, 4, 3], [2026, 4, 6], [2026, 5, 1], [2026, 5, 14], [2026, 5, 25], [2026, 8, 1], [2026, 12, 25], [2026, 12, 26], [2027, 3, 26], [2027, 3, 29], [2027, 5, 6], [2027, 5, 17]]) check(isHoliday(dayNumber(y, m, d)), `${d}.${m}.${y} is a public holiday`);
for (const [y, m, d] of [[2026, 12, 24], [2026, 12, 31], [2026, 4, 2], [2027, 1, 3], [2027, 1, 13]]) check(!isHoliday(dayNumber(y, m, d)), `${d}.${m}.${y} is no public holiday`);
check(kindOfDay(dayNumber(2026, 12, 26)) === 'su' && kindOfDay(dayNumber(2027, 1, 16)) === 'sa' && kindOfDay(dayNumber(2027, 1, 13)) === 'wd' && weekdayOf(dayNumber(2027, 1, 17)) === 0, 'the kinds of days');

// ---- the map knows every course ----------------------------------------------------------------------------------------------
for (const r of ROUTES) {
  const b = raw.buses[r.corridorSegments[0].roadId];
  check(!!b, `no course for ${r.id}`);
  if (!b) continue;
  r.legs.forEach((leg, q) => check(leg.stops.join() === b.stops.filter((s) => s[5] === q).map((s) => s[0]).join(), `${r.id} to ${leg.to}: the stops of the map and of the timetable differ`));
  const aside = (s) => raw.roads[b.way[s[1]] >> 1][8];                  // where a bus lets people off and waits, beside the street
  check(b.stops.every((s) => s[3] < (aside(s) ? 60 : 16)), `${r.id}: a stop lies far from its real place`);
}

// ---- wherever the clock is set: every bus that is on its way then is there from the first moment -------------------------------------
const [k, n] = (process.argv[2] || '1/1').split('/').map(Number);
const real = createKilchbergClock({ mode: 'live' });                   // the clock of the app; all days here are in winter, one hour ahead of UTC
const clock = (abs) => ({ ...real.sample((abs - 3600) * 1000, 0), clockMode: 'manual', season: 'winter', jumpNonce: 1 });
{ const c = clock(dayNumber(2026, 12, 26) * DAY + 8 * 3600 + 600); check(c.year === 2026 && c.month === 12 && c.dayOfMonth === 26 && c.dayOfYear === 360 && c.formattedHHMM === '08:10', `the clock tells the date (${c.year}-${c.month}-${c.dayOfMonth}, day ${c.dayOfYear}, ${c.formattedHHMM})`); }
function newTown() {
  const town = createTown(raw);
  town.citizenSim.setCitizens(citizens);
  town.trafficSim.setBusRouteSpecs(ROUTES);
  town.trafficSim.setPostalSpecs(SWISS_POST_KILCHBERG_ROUTES);
  return town;
}
{
  let lost = 0, there = 0, times = 0;
  const town = newTown();
  for (let i = k - 1; i < 72; i += n) {
    const abs = dayNumber(2027, 1, 13 + (i % 3 ? i % 3 + 2 : 0)) * DAY + 5.5 * 3600 + i * 1000 + (i * 37) % 300;
    town.update(i, { mode: 'day', clock: { ...clock(abs), jumpNonce: i }, weather: { condition: 'cloudy', season: 'winter', temperatureC: 3 }, patient: true });
    times++; there += town.roads.all.filter((v) => v.bus).length; lost += town.life.buses.lost;
    if (town.life.buses.lost) console.log(`  ${hhmm(abs % DAY)}: no room for ${town.life.buses.lost}`);
  }
  console.log(`${times} moments of a weekday, a Saturday and a Sunday: ${there} buses on their way, no room for ${lost}`);
  check(!lost, `${lost} buses missing at the start`);
}

// ---- stretches of days ---------------------------------------------------------------------------------------------------------
const STRETCHES = [
  ['holiday, Saturday 26 December', [2026, 12, 26], '08:02', 32], ['Wednesday morning', [2027, 1, 13], '07:20', 32], ['Wednesday evening', [2027, 1, 13], '17:05', 32],
  ['Saturday noon', [2027, 1, 16], '11:40', 32], ['Sunday afternoon', [2027, 1, 17], '14:25', 32], ['Friday to Saturday, midnight', [2027, 1, 15], '23:45', 32],
  ['Wednesday, the first buses', [2027, 1, 13], '05:22', 40], ['night of Saturday', [2027, 1, 16], '01:20', 32], ['Wednesday at night', [2027, 1, 13], '02:20', 6],
];
const all = [];
for (const [name, date, from, minutes] of STRETCHES.filter((_, i) => i % n === k - 1)) {
  const n0 = dayNumber(...date), start = n0 * DAY + (+from.slice(0, 2) * 60 + +from.slice(3)) * 60;
  const town = newTown(), { life, roads } = town;
  const stands = new Map(), seen = [], off = new Set(); let most = 0; let worst = 0;
  for (let s = 0, i = 0; s < minutes * 60; s += 0.1, i++) {
    town.update(s, { mode: 'day', clock: clock(start + s), weather: { condition: 'cloudy', season: 'winter', temperatureC: 3 }, patient: true });
    if (i % 10) continue;
    let count = 0;
    for (const v of roads.all) {
      if (!v.bus) continue;
      count++;
      const p = v.path[v.k], line = v.bus.J.line, h = v.halt;
      if (town.life.buses.inService(v) && p.type === 'lane' && !line.ids.includes(p.obj.id)) off.add(`${v.id} on ${p.obj.road.name}`);
      const was = stands.get(v);
      if (h && h.st && (!was || was.h !== h)) stands.set(v, { h, line, from: start + s, first: s < 5 });
      else if (!h && was) { stands.delete(v); seen.push({ ...was, to: start + s }); }
      if (!v.halt && v.still > worst) worst = v.still;
    }
    most = Math.max(most, count);
  }
  // every departure of the timetable in this stretch, and the bus that left then
  let missed = 0; let early = 0; const late = [], per = new Map();
  for (const line of life.buses.lines) for (const q of [n0 - 1, n0, n0 + 1]) line.spec.legs.forEach((leg, li) => {
    const dow = weekdayOf(q), trips = tripsOf(line.spec, kindOfDay(q), dow === 5 || dow === 6)[li];
    for (const t of trips) line.legs[li].forEach((h, i) => {
      if (i === leg.stops.length - 1) return;
      const due = q * DAY + t[i];
      if (due < start + 30 || due > start + minutes * 60 - 200) return;
      per.set(line.spec.line, (per.get(line.spec.line) || 0) + 1);
      const got = seen.filter((e) => e.line === line && e.h.st === h.st && Math.abs(e.h.leave - due) < 1)[0];
      if (!got) { const now = [...stands.values()].find((e) => e.line === line && e.h.st === h.st && Math.abs(e.h.leave - due) < 1); missed++; if (missed < 9) failures.push(`${name}: line ${line.spec.line} to ${leg.to} did not leave ${h.st.name} at ${hhmm(due % DAY)}${now ? ' (still there)' : ''}`); return; }
      const d = got.to - due; late.push(d);
      if (d < -1) { early++; failures.push(`${name}: line ${line.spec.line} left ${h.st.name} ${-d.toFixed(0)} s early`); }
      if (d > 240) failures.push(`${name}: line ${line.spec.line} left ${h.st.name} at ${hhmm(got.to % DAY)}, ${(d / 60).toFixed(1)} min late`);
    });
  });
  late.sort((a, b) => a - b); all.push(...late);
  const at = (f) => (late.length ? Math.round(late[Math.min(late.length - 1, Math.floor(f * late.length))]) : 0);
  console.log(`${name}, ${from} to ${hhmm((start + minutes * 60) % DAY)}: ${late.length + missed} departures (${[...per].map(([l, c]) => `${l}: ${c}`).join(', ') || 'none'}), missed ${missed}, early ${early}, behind: half ${at(0.5)} s, nine of ten ${at(0.9)} s, most ${at(1)} s; up to ${most} buses, longest stop on the road ${worst.toFixed(0)} s`);
  check(!off.size, `${name}: buses off their course: ${[...off].slice(0, 5).join('; ')}`);
  check(at(0.9) < 150, `${name}: buses run late`);
  if (from === '02:20') check(most === 0, `${name}: no bus runs then, but ${most} did`);
}
if (failures.length) { console.log(`\nFAILED\n${failures.map((f) => `  ${f}`).join('\n')}`); process.exit(1); }
console.log('buses: all as in the timetable');
