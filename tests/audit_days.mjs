#!/usr/bin/env node
/**
 * Reads the plans of all 2,000 residents, of everybody who comes in to work and of the visitors for many days of a year, without a browser, and fails if
 *   - a plan is not a day: legs out of order, places that do not exist, somebody who is nowhere,
 *   - a shop, the post office or the pool is visited when it is shut, or lessons are held on a day without school,
 *   - a small child is at home, out or on the way alone,
 *   - as a whole the town does not live as the statistics say: how many leave the house, how many work, where, how they get there, how many are away,
 *   - unrelated people go for a walk at the same time to the same place, or all in the same hour,
 *   - the same date does not give the same day twice, or two Tuesdays are the same.
 *
 *   node tests/audit_days.mjs          all days
 *   node tests/audit_days.mjs 1/3      a third of them
 *   node tests/audit_days.mjs 1/4 2027  a quarter of all days of a year
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const load = (f) => import(path.join(DOCS, 'js', f));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const { createNet } = await load(`town/net.js${VER}`);
const { openResidents, isHere } = await load(`town/residents.js${VER}`);
const { createDays, OPEN } = await load(`town/days.js${VER}`);
const { dayInfo } = await load(`town/calendar.js${VER}`);
const { dayNumber } = await load(`town/buses.js${VER}`);
const REAL = JSON.parse(fs.readFileSync(path.join(DOCS, '..', 'pipeline', 'data', 'population_kilchberg.json'), 'utf8'));

const net = createNet(JSON.parse(fs.readFileSync(path.join(DOCS, 'data', 'kilchberg_town.json'))));
const file = fs.readFileSync(path.join(DOCS, 'data', 'kilchberg_citizens.json'));
const pop = openResidents(JSON.parse(file));
const spot = (n) => ({ x: net.points.x[n], y: net.points.y[n] });
const where = (p) => {
  if (p.startsWith('@')) { const d = net.doorByName.get(p.slice(1)); return d ? spot(d.node) : null; }
  if (p[0] === '~') { const n = net.homeNode(p); return n < 0 ? null : spot(n); }
  if (p[0] === '+') return spot(Number(p.split('/').pop()));
  const q = net.places[p];
  return !q ? null : spot(q.doors ? net.doors[q.doors[0]].node : net.spots[q.spots[0]].node);
};
const days = createDays(pop, where, net.strolls());

const DATES = ['2027-01-13', '2027-01-16', '2027-01-17', '2027-02-24', '2027-03-26', '2027-04-20', '2027-05-05', '2027-05-08', '2027-05-17', '2027-06-15', '2027-06-19', '2027-06-20', '2027-07-28', '2027-08-01', '2027-08-24', '2026-10-14', '2026-11-05', '2026-12-05', '2026-12-24', '2026-12-25', '2026-12-26', '2027-09-13', '2028-02-29', '2027-12-31'];
const [, , part = '1/1', year] = process.argv, [k, of] = part.split('/').map(Number);
if (year) { DATES.length = 0; for (let n = dayNumber(Number(year), 1, 1); n < dayNumber(Number(year) + 1, 1, 1); n++) DATES.push(new Date(n * 864e5).toISOString().slice(0, 10)); }
const failures = new Map();
const fail = (what, who) => { const f = failures.get(what) || []; f.push(who); failures.set(what, f); };
const hm = (sec) => `${String(Math.floor(sec / 3600)).padStart(2, '0')}:${String(Math.floor(sec / 60) % 60).padStart(2, '0')}`;
const share = (label, x, lo, hi) => { if (!(x >= lo && x <= hi)) fail(`${label}: ${(x * 100).toFixed(1)} %, expected ${lo * 100} to ${hi * 100} %`, ''); return `${label} ${(x * 100).toFixed(0)} %`; };
/** Where somebody is at a second of the day; on the way counts as where one is going. */
const placeAt = (p, sec) => { let q = p.from; for (const l of p.legs) if (l.t <= sec) q = l.to; else break; return q; };
const sign = (P) => { let h = 7; for (const [id, p] of P) for (const l of p.legs) for (const ch of `${id}${l.t}${l.to}${l.by}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h; };

for (const [i, date] of DATES.entries()) {
  if (i % of !== k - 1) continue;
  const n = dayNumber(...date.split('-').map(Number)), D = dayInfo(n), P = days.plan(n), say = [];
  const known = (q) => q === 'home' || /^off:./.test(q) || where(q) !== null;

  for (const [id, p] of P) {
    const c = p.c, name = `${date} ${c.name || id}, ${c.age}`;
    if (!known(p.from)) fail('starts the day at a place that does not exist', `${name}: ${p.from}`);
    let last = -1, cur = p.from;
    for (const l of p.legs) {
      if (!(l.t > last && l.t < 86400)) fail('legs out of order', `${name} at ${hm(l.t)}`);
      if (!known(l.to)) fail('goes to a place that does not exist', `${name}: ${l.to}`);
      if (l.from !== cur && l.act !== 'run') fail('does not set out from where they are', `${name} at ${hm(l.t)}: ${l.from} instead of ${cur}`);
      if (l.to === cur) fail('goes to where they are', `${name} at ${hm(l.t)}: ${l.to}`);
      const o = OPEN[l.to], staff = /work|commute|round/.test(l.act) || (/walk$/.test(l.act) || l.open) && l.to === 'poi_stockengut';      // the farm shop shuts, the fields around it do not
      if (o && !staff) {
        if (D.dow > o[2] || (D.holiday && o[2] === 6)) fail('goes there on a day when it is shut', `${name} at ${hm(l.t)}: ${l.to} (${l.act})`);
        else if (l.end / 60 > o[1] + 12 || l.t / 60 < o[0] - 45) fail('goes there at an hour when it is shut', `${name} ${hm(l.t)} to ${hm(l.end)}: ${l.to} (${l.act})`);
      }
      if (l.act === 'school' && !D.lessons && c.age < 16) fail('goes to school on a day without lessons', name);
      if (l.by === 'car' && c.age < 18 && !l.group && !l.lift) fail('drives without a licence', `${name} at ${hm(l.t)}`);
      if (c.age < 5 && !l.group) fail('a very small child on the way alone', `${name} ${hm(l.t)} ${l.from} to ${l.to}`);
      last = l.t; cur = l.to;
    }
  }

  // small children are never on their own: at home until seven, elsewhere until five (the nursery, the kindergarten and lessons look after them)
  for (const h of pop.households) {
    const kids = h.people.filter((c) => c.age < 7), big = h.people.filter((c) => c.age >= 13);
    for (const c of kids) {
      const p = P.get(c.id);
      let alone = 0, from = 0;
      for (let m = 0; m < 1440; m += 5) {
        const q = placeAt(p, m * 60), leg = p.legs.filter((l) => l.t <= m * 60).pop();
        const cared = (leg && /^(nursery|school|holiday_club|after_school)$/.test(leg.act)) || (q !== 'home' && c.age >= 5);
        const with_ = big.some((g) => placeAt(P.get(g.id), m * 60) === q || (g.job && P.get(g.id).legs.some((l) => Math.abs(l.t - m * 60) < 1500)));
        if (cared || with_) { alone = 0; continue; }
        if (!alone) from = m;
        alone += 5;
        if (alone === (c.age < 5 ? 35 : 45)) fail('a small child alone', `${date} ${c.name}, ${c.age}, ${q} from ${hm(from * 60)}; ${big.map((g) => `${g.name} ${placeAt(P.get(g.id), m * 60)}`).join(', ')}`);
      }
    }
  }

  // the town as a whole
  const R = pop.citizens.map((c) => P.get(c.id)), holiday = R.filter((p) => p.from === 'off:holidays' || placeAt(p, 86399) === 'off:holidays').length, home = R.filter((p) => p.note !== 'on holiday');
  const leave = home.filter((p) => p.legs.length || p.from !== 'home').length / home.length, L = REAL.leavingHome, want = D.off ? L.sunday : D.dow === 6 ? L.saturday : L.weekday;
  say.push(share('leave the house', leave, (D.m === 12 && D.d === 25) || (D.m === 1 && D.d === 1) ? 0.5 : want - 0.09, want + 0.09));
  const work = pop.citizens.filter((c) => c.job), atWork = work.filter((c) => P.get(c.id).legs.some((l) => /commute|^work/.test(l.act)) || /^off/.test(P.get(c.id).from) && P.get(c.id).note !== 'on holiday');
  if (!D.weekend && !D.schoolHoliday) say.push(share('of the employed go out to work', atWork.length / work.length, 0.5, 0.82));
  if (!D.off && !D.schoolHoliday) {                                      // by car, as driver or passenger, as often as people of the canton
    const rides = home.reduce((n, p) => n + p.legs.filter((l) => l.by === 'car').length, 0) / home.length, real = REAL.stages.perDay * REAL.stages.byCar;
    if (rides < real * 0.75 || rides > real * 1.35) fail(`rides by car for each resident: ${rides.toFixed(2)}, expected about ${real.toFixed(2)}`, date);
    say.push(`${rides.toFixed(2)} rides by car each`);
  }
  if (D.off) say.push(share('of the employed go out to work', atWork.length / work.length, 0.0, 0.2));
  const at11 = R.filter((p) => /^off/.test(placeAt(p, 11 * 3600))).length / R.length;
  if (!D.weekend && !D.schoolHoliday) say.push(share('out of town at eleven', at11, 0.27, 0.45));
  const atHome = R.filter((p) => p.from !== 'off:holidays'), night = atHome.filter((p) => p.from === 'home').length / atHome.length;
  say.push(share('at home at three in the morning', night, 0.93, 1));
  if (!D.schoolHoliday && !D.weekend && holiday > 240) fail('too many away outside the school holidays', `${date}: ${holiday}`);
  if (D.schoolHoliday && (holiday < 60 || holiday > 1000)) fail('hardly anybody or nearly everybody away in the school holidays', `${date}: ${holiday}`);
  const inside = [...P.values()].filter((p) => p.outside && p.legs.length).length;
  if (D.off ? inside > 260 : D.dow === 6 ? inside > 420 : inside < (D.schoolHoliday ? 230 : 330)) fail('too many or too few come in to work', `${date}: ${inside}`);

  // outdoors everybody has their own hour and their own way: a party is whoever goes together, the scouts come as a troop
  const setOut = new Map();
  for (const p of [...P.values(), ...days.visitors(n)]) for (const l of p.legs) if (l.open && !/^off:/.test(l.to) && !/^(scouts|bathing)$/.test(l.act)) setOut.set(l.group || `${p.c.id}|${l.slot}`, l);
  const outings = [...setOut.values()], begun = outings.filter((l) => l.set === null || l.set === l.slot), goals = new Map(), hours = new Map();
  for (const l of outings) goals.set(l.to, (goals.get(l.to) || []).concat(l.t));
  for (const l of begun) hours.set(Math.floor(l.t / 3600), (hours.get(Math.floor(l.t / 3600)) || 0) + 1);
  let crowd = 0, spot_ = '';
  for (const [to, list] of goals) for (const t of list) { const c = list.filter((x) => x >= t && x < t + 900).length; if (c > crowd) { crowd = c; spot_ = `${to} at ${hm(t)}`; } }
  if (crowd > 9) fail('many who do not know each other set out for one place within a quarter of an hour', `${date}: ${crowd} parties to ${spot_}`);
  if (goals.size < 150) fail('they all go to the same few places', `${date}: ${goals.size} places`);
  say.push(share('of the outings to the most visited place', Math.max(...[...goals.values()].map((l) => l.length)) / outings.length, 0, 0.08), share('in the busiest hour', Math.max(...hours.values()) / begun.length, 0, 0.17));

  const again = createDays(pop, where, net.strolls()).plan(n);
  if (sign(again) !== sign(P)) fail('the same date gives another day', date);
  const week = createDays(pop, where, net.strolls()).plan(n + 7);
  if (sign(week) === sign(P)) fail('two weeks are the same', date);
  console.log(`${date} ${D.label}: ${say.join(', ')}; ${holiday} on holiday, ${inside} come in`);
}

const workHere = pop.citizens.filter((c) => c.job && isHere(c.job.at)).length / pop.citizens.filter((c) => c.job).length, real = REAL.commuters.workIn.Kilchberg / REAL.commuters.employedResidents;
console.log(share('of the employed work in Kilchberg', workHere, real - 0.02, real + 0.02));
for (const [what, who] of failures) console.log(`FAIL ${what}: ${who.length}×\n   ${who.slice(0, 6).join('\n   ')}`);
console.log(failures.size ? 'FAILED' : 'PASSED');
process.exit(failures.size ? 1 : 0);
