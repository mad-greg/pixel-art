#!/usr/bin/env node
/**
 * Lives through half hours of different days without a browser and fails if the clock and the people do not agree:
 *   - who has to be somewhere at a certain time comes late, or far too early,
 *   - the card of somebody on the way names an hour that is already over,
 *   - the lines of a day are not in order,
 *   - somebody wants to take a train that does not stop in Kilchberg,
 *   - a card names a person.
 *
 *   node tests/audit_times.mjs        all moments
 *   node tests/audit_times.mjs 1/4    a quarter of them (to run the parts side by side)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const load = (f) => import(path.join(DOCS, 'js', f)), read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const { createTown } = await load(`town/town.js${VER}`), { ZVV_KILCHBERG_ROUTES } = await load(`specs/zvv_kilchberg.js${VER}`), { computeRailPlatformStates } = await load(`living/plugins/trains.js${VER}`);
const { computeDiurnalActivity } = await load(`living/clock.js${VER}`), { openResidents } = await load(`town/residents.js${VER}`), { TRAINS } = await load(`town/folk.js${VER}`);
const rail = Object.values(await load(`specs/sbb_kilchberg.js${VER}`)).find(Array.isArray);

const MOMENTS = [['2026-06-23', '07:25'], ['2026-06-23', '11:45'], ['2026-06-23', '17:30'], ['2026-06-27', '09:25']], MINUTES = 24;
const [k, of] = (process.argv[2] || '1/1').split('/').map(Number), failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); }, hm = (s) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;
check([...TRAINS.se, ...TRAINS.nw].every((t) => /^S/.test(t.line)), 'a train that only passes is offered');

for (const [i, [date, from]] of MOMENTS.entries()) {
  if (i % of !== k - 1) continue;
  const town = createTown(read('kilchberg_town.json')), [year, month, day] = date.split('-').map(Number), [h, m] = from.split(':').map(Number), dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay(), states = { se: {}, nw: {} };
  town.citizenSim.setCitizens(openResidents(read('kilchberg_citizens.json'))); town.trafficSim.setBusRouteSpecs(ZVV_KILCHBERG_ROUTES);
  let sec = h * 3600 + m * 60, T = 10; const start = sec, folk = town.life.folk;
  const info = () => {
    const clock = { clockMode: 'manual', zurichSecOfDay: sec, dayOfWeek, year, month, dayOfMonth: day, dayOfYear: Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 0)) / 864e5), jumpNonce: 1, season: 'summer', isTimelapse: false, diurnalActivity: computeDiurnalActivity(sec, dayOfWeek) };
    return { patient: true, mode: 'day', clock, weather: { condition: 'sunny', season: 'summer', temperatureC: 26, precipitationMm: 0 }, rails: computeRailPlatformStates(rail, clock, states) };
  };
  town.update(T, info());
  /** Nobody has a name on the page. Three of them stand in names of streets and places too. */
  const names = new RegExp(`(?<![\\p{L}-])(${[...new Set(town.life.people.flatMap((me) => (me.c.visitor ? [] : me.c.name.split(' '))))].filter((w) => /^\p{Lu}/u.test(w) && !['Meyer', 'Fritz', 'Elisabeth'].includes(w)).join('|')})(?![\\p{L}-])`, 'u');
  const named = () => { for (const me of town.life.people) { const d = town.story.person(me.c.id), text = [d.title, d.sub, d.now, ...d.plan.flatMap((r) => [r.what, r.where, r.how, r.company])].join(' · '); if (names.test(text)) return `${me.c.name}: ${text}`; } return ''; };
  let looked = 0, over = 0, order = 0, example = '';
  const look = () => {
    for (const me of folk.residents) {
      const rows = town.story.plan(me); if (rows.some((r, j) => j && r.s < rows[j - 1].s)) order++;
      const leg = me.legs[me.leg], w = me.walker; if (!leg || !w || w.gone || w.state !== 'walk' || me.place === leg.to || !/^On the way (home|to )/.test(town.story.now(me).text)) continue;
      const row = rows.find((r) => r.state === 'now'); looked++; if (row && row.s < sec - 1) { over++; example = `${hm(sec)} ${town.story.now(me).text}, but ${row.at} ${row.what}`; }
    }
  };
  look();
  for (let n = 1; n <= MINUTES * 600; n++) { T += 0.1; sec += 0.1; town.update(T, info()); if (n % 2400 === 0) look(); }
  const late = [], guess = [], seen = new Set();
  for (const me of folk.all) for (const l of me.legs) {
    if (l.there === undefined || l.left === undefined || l.left < start) continue;
    if (l.begin && l.set == null && l.by === 'walk' && !l.hop && !l.from.startsWith('off:') && l.left < l.at + 5 && !seen.has(l.group || l)) { seen.add(l.group || l); late.push((l.there - l.begin) / 60); }      // a family is one party
    if (l.by === 'walk' && !l.hop && l.set == null && !l.from.startsWith('off:') && l.from[0] !== '+') guess.push(Math.abs(l.there - l.left - l.way) / 60);
  }
  late.sort((a, b) => a - b); guess.sort((a, b) => a - b);
  const q = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
  console.log(`${date} ${from}  ${late.length} on foot to something that begins: middle ${q(late, 0.5).toFixed(1)} min, nine of ten by ${q(late, 0.9).toFixed(1)} min; ${guess.length} ways guessed, nine of ten within ${q(guess, 0.9).toFixed(1)} min; ${looked} cards of people on the way, ${over} with an hour that is over ${example}`);
  check(late.length > 5 && q(late, 0.5) < 0.5 && q(late, 0.5) > -4, `${date} ${from}: people are not on time (${q(late, 0.5).toFixed(1)} min in the middle)`);
  const many = late.filter((x) => x > 5).length; check(many <= Math.max(1, late.length * 0.1), `${date} ${from}: ${many} of ${late.length} parties come more than five minutes late`);
  check(looked > 40 && over === 0, `${date} ${from}: ${over} of ${looked} cards name an hour that is over: ${example}`);
  const who = named(); check(!who, `${date} ${from}: a card tells who somebody is, ${who.slice(0, 400)}`);
  check(order === 0, `${date} ${from}: ${order} days are not in order`);
}
for (const f of failures) console.log(`FAIL ${f}`);
console.log(failures.length ? 'FAILED' : 'PASSED');
process.exit(failures.length ? 1 : 0);
