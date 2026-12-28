#!/usr/bin/env node
/**
 * Lives through some minutes of afternoons at which many are out, without a browser, and fails if people who do not know each other walk in a procession:
 * parties (whoever lives or came together is one) that go the same way with less than fifteen metres between them. The scouts may, they are a troop.
 *
 *   node tests/audit_walks.mjs        all moments
 *   node tests/audit_walks.mjs 1/3    a third of them
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const load = (f) => import(path.join(DOCS, 'js', f)), read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const { createTown } = await load(`town/town.js${VER}`), { ZVV_KILCHBERG_ROUTES } = await load(`specs/zvv_kilchberg.js${VER}`), { computeRailPlatformStates } = await load(`living/plugins/trains.js${VER}`);
const { computeDiurnalActivity } = await load(`living/clock.js${VER}`), { openResidents } = await load(`town/residents.js${VER}`);
const rail = Object.values(await load(`specs/sbb_kilchberg.js${VER}`)).find(Array.isArray);

const MOST = 8;                        // parties in one line
const MOMENTS = [['2026-12-28', '14:45', 'winter', 8], ['2027-06-20', '14:55', 'summer', 26], ['2027-01-16', '14:20', 'winter', 8], ['2026-12-28', '12:00', 'winter', 8], ['2027-05-08', '10:30', 'spring', 19], ['2027-08-25', '17:30', 'summer', 25]];
const [k, of] = (process.argv[2] || '1/1').split('/').map(Number), failures = [];
const town = createTown(read('kilchberg_town.json'));
town.citizenSim.setCitizens(openResidents(read('kilchberg_citizens.json')));
town.trafficSim.setBusRouteSpecs(ZVV_KILCHBERG_ROUTES);
const partyOf = (me) => (me.house ? me.house.id : me.c.visitor ? me.c.id.replace(/_\d+$/, '') : me.c.id);

let T = 0;
for (const [i, [date, hm, season, temperatureC]] of MOMENTS.entries()) {
  if (i % of !== k - 1) continue;
  const [year, month, day] = date.split('-').map(Number), [h, m] = hm.split(':').map(Number), dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay(), states = { se: {}, nw: {} };
  let sec = h * 3600 + m * 60;
  const info = () => {
    const clock = { clockMode: 'manual', zurichSecOfDay: sec, dayOfWeek, year, month, dayOfMonth: day, dayOfYear: Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 0)) / 864e5), jumpNonce: i + 1, season, isTimelapse: false, diurnalActivity: computeDiurnalActivity(sec, dayOfWeek) };
    return { patient: true, mode: 'day', clock, weather: { condition: 'cloudy', season, temperatureC, precipitationMm: 0 }, rails: computeRailPlatformStates(rail, clock, states) };
  };
  T += 10; town.update(T, info()); T += 0.1; town.update(T, info());
  let worst = 0, where = '', people = 0, looks = 0;
  for (let step = 0; step < 4000; step++) {
    T += 0.1; sec += 0.1; town.update(T, info());
    if (step % 80) continue;
    const P = town.walkers.all.filter((p) => p.state === 'walk' && !p.hidden && p.me && !/^scouts$/.test((p.me.legs[p.me.leg] || {}).act));
    const V = P.map((p) => { const x = p.x - (p.x0 ?? p.x), y = p.y - (p.y0 ?? p.y), l = Math.hypot(x, y); return l > 1e-3 ? [x / l, y / l] : null; });
    const root = P.map((_, a) => a), top = (a) => { while (root[a] !== a) a = root[a]; return a; };
    for (let a = 0; a < P.length; a++) for (let b = a + 1; b < P.length; b++) if (V[a] && V[b] && Math.hypot(P[a].x - P[b].x, P[a].y - P[b].y) < 15 && V[a][0] * V[b][0] + V[a][1] * V[b][1] > 0.7) root[top(a)] = top(b);
    const lines = new Map();
    P.forEach((p, a) => { const r = top(a); if (!lines.has(r)) lines.set(r, [new Set(), []]); lines.get(r)[0].add(partyOf(p.me)); lines.get(r)[1].push(p); });
    for (const [parties, list] of lines.values()) if (parties.size > worst) { worst = parties.size; where = `at second ${step / 10} near ${list[0].x.toFixed(0)},${list[0].y.toFixed(0)}: ${[...new Set(list.map((p) => `${(p.me.legs[p.me.leg] || {}).act} to ${p.to}`))].slice(0, 4).join(', ')}`; }
    people += town.walkers.all.length; looks++;
  }
  console.log(`${date} ${hm}  people ${(people / looks).toFixed(0)}, longest line ${worst} parties ${where}`);
  if (worst > MOST) failures.push(`${date} ${hm}: ${worst} parties in a line ${where}`);
  if (people / looks < 60) failures.push(`${date} ${hm}: hardly anybody is out (${(people / looks).toFixed(0)})`);
}
for (const f of failures) console.log(`FAIL ${f}`);
console.log(failures.length ? 'FAILED' : 'PASSED');
process.exit(failures.length ? 1 : 0);
