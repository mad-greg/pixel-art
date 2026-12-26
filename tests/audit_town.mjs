#!/usr/bin/env node
/**
 * Lives through parts of several days in the town (docs/js/town/) without a browser and fails if
 *   - a person is touched by a vehicle, or two vehicles touch each other,
 *   - people stand in each other's place,
 *   - somebody jumps, or a vehicle stands still for minutes without a reason,
 *   - somebody walks where no way, no door, no bench and no stop is, or steps onto a street that is not a crossing of theirs,
 *   - a car parks or drives off the streets and driveways,
 *   - the same moment does not look the same twice.
 *
 *   node tests/audit_town.mjs            all moments
 *   node tests/audit_town.mjs 1/3        the first third of them (to run the parts side by side)
 *   node tests/audit_town.mjs all 300    300 seconds of each
 *   node tests/audit_town.mjs all 300 7  the same, seven minutes later: other people, other cars
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const load = (f) => import(path.join(DOCS, 'js', f));
const read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];

const { createTown } = await load(`town/town.js${VER}`);
const { WAY } = await load(`town/net.js${VER}`);
const { ZVV_KILCHBERG_ROUTES } = await load(`specs/zvv_kilchberg.js${VER}`);
const { SWISS_POST_KILCHBERG_ROUTES } = await load(`specs/postal_kilchberg.js${VER}`);
const { computeRailPlatformStates } = await load(`living/plugins/trains.js${VER}`);
const { computeDiurnalActivity } = await load(`living/clock.js${VER}`);
const rail = Object.values(await load(`specs/sbb_kilchberg.js${VER}`)).find(Array.isArray);
const raw = read('kilchberg_town.json');
const citizens = read('kilchberg_citizens.json').citizens;

const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };

// ---- the plans of the day --------------------------------------------------------------------------------------------------
{
  let overlaps = 0; let gaps = 0; let wrong = 0; let kidsAtNight = 0;
  for (const c of citizens) {
    for (const plan of [c.routine, c.weekendRoutine]) {
      if (!Array.isArray(plan) || !plan.length) { wrong++; continue; }
      plan.forEach((s, i) => {
        if (!(s.endMin > s.startMin)) wrong++;
        if (i && s.startMin < plan[i - 1].endMin) overlaps++;
        if (i && s.startMin > plan[i - 1].endMin) gaps++;
        if (c.ageGroup === 'child' && (s.startMin >= 1320 || s.endMin <= 360) && !['home', 'sleep'].includes(s.activity)) kidsAtNight++;
      });
    }
  }
  console.log(`plans of ${citizens.length} residents: overlaps ${overlaps}, gaps ${gaps}, wrong times ${wrong}, children out at night ${kidsAtNight}`);
  check(overlaps + wrong + kidsAtNight === 0, 'the plans of the residents contradict themselves');
}

// ---- moments -----------------------------------------------------------------------------------------------------------------
const MOMENTS = [
  ['mon', '06:50', 'cloudy', 'autumn', 9], ['tue', '07:45', 'sunny', 'spring', 14], ['wed', '08:05', 'rain', 'autumn', 8],
  ['wed', '12:10', 'sunny', 'summer', 26], ['fri', '15:30', 'cloudy', 'summer', 20], ['wed', '17:30', 'rain', 'summer', 17],
  ['thu', '18:20', 'snow', 'winter', -2], ['sat', '11:00', 'sunny', 'summer', 24], ['sun', '14:00', 'sunny', 'spring', 19],
  ['sat', '20:00', 'cloudy', 'summer', 21], ['wed', '22:40', 'cloudy', 'summer', 18], ['fri', '03:15', 'cloudy', 'winter', 1],
];
const [, , part = 'all', length = '60', later = '0'] = process.argv;
const [k, n] = part === 'all' ? [1, 1] : part.split('/').map(Number);
const moments = MOMENTS.filter((_, i) => i % n === k - 1);
const DOW = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const clockAt = (sec, dayOfWeek, season, jumpNonce) => ({ clockMode: 'manual', zurichSecOfDay: sec, dayOfWeek, dayOfYear: 1 + (Number(later) * 37) % 365, jumpNonce, season, isTimelapse: false, diurnalActivity: computeDiurnalActivity(sec, dayOfWeek) });

function newTown() {
  const town = createTown(raw);
  town.citizenSim.setCitizens(citizens);
  town.trafficSim.setBusRouteSpecs(ZVV_KILCHBERG_ROUTES);
  town.trafficSim.setPostalSpecs(SWISS_POST_KILCHBERG_ROUTES);
  town.life.setDuties([
    { id: 'lorry', kind: 'truck', look: { label: 'Refuse' }, streets: ['Alte Landstrasse', 'Dorfstrasse'], every: 90, dwell: 13 },
    { id: 'coach', kind: 'bus', look: { label: 'Coach' }, streets: ['Seestrasse'], stopAt: 'poi_bus_lindt', dwell: 42, guests: 7 },
  ]);
  return town;
}

/** How deep two boxes lie in each other, in metres (0 = apart). */
function overlap(a, b) {
  const dx = b.x - a.x; const dy = b.y - a.y;
  let least = Infinity;
  for (const [ux, uy] of [[a.tx, a.ty], [-a.ty, a.tx], [b.tx, b.ty], [-b.ty, b.tx]]) {
    const reach = (q) => q.l * Math.abs(q.tx * ux + q.ty * uy) + q.w * Math.abs(q.tx * uy - q.ty * ux);
    least = Math.min(least, reach(a) + reach(b) - Math.abs(dx * ux + dy * uy));
    if (least <= 0) return 0;
  }
  return least;
}
const GRAZE = 0.15;                    // metres that a person may be inside the outline of a vehicle: a pixel and a half
const SCRAPE = 0.3;                    // and two vehicles, whose corners are round
const boxes = (v) => v.box2 || [v.box];
/** The zebra on whose stripes a vehicle is, if any. A few seconds may happen, when the one in front stops all of a sudden. */
const STRIPES = 1.75;                  // half of the painted depth
function onZebra(v) {
  for (let i = v.k; i >= 0 && v.path[i].b > v.S - v.L - 4; i--) {
    const p = v.path[i];
    for (const h of p.obj.cross || []) if (h.cross.kind === WAY.ZEBRA && v.S > p.o + h.s - STRIPES && v.S - v.L < p.o + h.s + STRIPES) return h.cross;
  }
  return null;
}
const CLOSE = 1.6;                     // metres between a moving vehicle and somebody on the same zebra
let second = 0;
let onZebras = 0;                      // seconds that vehicles stood on stripes, all together
const wayOf = (p) => { const l = p.route && p.route[p.i]; return l ? Object.keys(WAY)[l.way.kind] : p.pose; };
const stateOf = (v) => { const p = v.path[v.k]; return `${v.kind} ${v.state} ${v.v.toFixed(1)} m/s on ${p ? p.type : '-'}${p && p.obj.road ? ` ${p.obj.road.name || ''} hw ${p.obj.road.hw}` : ''} aside ${v.lat.toFixed(1)}${v.halt ? ' at a halt' : ''}${v.lead ? ` behind ${v.lead.id || ''}` : ''}${v.passing ? ' passing' : ''} because of ${v.why || '-'}${v.why === 'junction' ? `/${v.asks}` : ''}${v.of && ['junction', 'body', 'wide one', 'touch'].includes(v.why) ? ` ${v.of.id}` : ''}${v.of && String(v.why).startsWith('person') ? ` ${v.of.id} (${v.of.state} on ${wayOf(v.of)}, waits ${v.of.wait.toFixed(0)} s)` : ''} for ${v.still.toFixed(0)} s`; };
/** Keeps the worst moment of an event. */
function note(map, key, deep, text, at) {
  const o = map.get(key);
  if (!o) map.set(key, { deep, n: 1, t: second.toFixed(1), text: text(), at: `${at.x.toFixed(0)},${at.y.toFixed(0)}` });
  else { o.n++; if (deep > o.deep) { o.deep = deep; o.text = text(); } }
}

const town = newTown();
const T0 = performance.now();
let T = 0; let nonce = 0;
for (const [day, hm, condition, season, temperatureC] of moments) {
  const [h, m] = hm.split(':').map(Number);
  let sec = h * 3600 + m * 60 + later * 60;
  nonce++;
  const weather = { condition, season, temperatureC, precipitationMm: condition === 'rain' ? 2 : 0 };
  const states = { se: {}, nw: {} };
  const info = () => { const clock = clockAt(sec, DOW[day], season, nonce); return { patient: true, mode: 'day', clock, weather, rails: computeRailPlatformStates(rail, clock, states) }; };
  T += 10; town.update(T, info()); T += 0.1; town.update(T, info());

  const hit = new Map(); const touched = new Map(); const jumps = []; const stuck = new Map(); const lost = new Map(); const onStreet = new Map(); const onStripes = new Map(); const stands = new Map(); const close = new Map();
  let people = 0; let vehicles = 0; let steps = 0; let cost = 0; let samples = 0; let inOne = 0; let looks = 0;
  const last = new Map(); const O = {};
  for (let i = 0; i < Number(length) * 10; i++) {
    T += 0.1; sec += 0.1; second = i / 10;
    const c0 = performance.now();
    town.update(T, info());
    cost += performance.now() - c0; steps++;
    const V = town.roads.all; const P = town.walkers.all;
    people += P.length; vehicles += V.length;
    for (const v of V) { town.roads.body(v); if (v.state === 'drive' && v.still > 90 && !v.halt) note(stuck, v.id, v.still, () => stateOf(v), v.box); }
    for (const v of V) {
      if (v.state !== 'drive' || v.v > 0.15 || !onZebra(v)) { stands.delete(v); continue; }
      if (v.S < v.S0 - 0.01) continue;                                                       // backs up across it: does not stand while it moves
      const n = (stands.get(v) || 0) + 0.1; stands.set(v, n); onZebras += 0.1;
      if (n > 12) note(onStripes, v.id, n, () => stateOf(v), v.box);
    }
    for (const p of P) {
      const was = last.get(p);
      if (was && !p.hidden && Math.hypot(p.x - was[0], p.y - was[1]) > 0.9) jumps.push(`${p.id} ${p.look.role} ${p.state} on ${wayOf(p)} ${was[0].toFixed(1)},${was[1].toFixed(1)} -> ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
      last.set(p, [p.x, p.y]);
      if (p.hidden || p.alpha < 0.3) continue;
      for (const v of V) {
        for (const q of boxes(v)) {
          if (Math.abs(p.z - q.z) > 2.5) continue;
          const dx = p.x - q.x; const dy = p.y - q.y;
          const a = q.l - Math.abs(dx * q.tx + dy * q.ty); const b = q.w - Math.abs(dx * q.ty - dy * q.tx);
          if (v.v > 1 && v.kind !== 'bike' && p.on && p.on.kind === WAY.ZEBRA && v.state === 'drive' && onZebra(v) === p.on) {      // somebody still on the zebra, and it drives by
            const gap = Math.hypot(Math.max(0, -a), Math.max(0, -b));
            if (gap < CLOSE) note(close, `${p.id} by ${v.id}`, CLOSE - gap, () => `${gap.toFixed(2)} m, ${p.look.role}, ${stateOf(v)}`, p);
          }
          if (a > GRAZE && b > GRAZE && p.friend !== v) note(hit, `${p.id} by ${v.id}`, Math.min(a, b), () => `${p.look.role}, ${p.state} on ${wayOf(p)}, by ${stateOf(v)}`, p);
        }
      }
      if (i % 5) continue;
      samples++;
      const leg = p.state === 'walk' && p.route && p.route[p.i];
      if (leg && p.i > 0) {
        leg.way.line.at(leg.rev ? leg.way.len - p.q : p.q, 0, O);
        const off = Math.hypot(p.x - O.x, p.y - O.y);
        if (off > 1.9 && p.round === undefined && T - p.came > 2.5) note(lost, p.id, off, () => wayOf(p), p);
        if (leg.way.cross && !leg.way.cross.on.includes(p)) note(onStreet, p.id, 1, () => wayOf(p), p);
      }
    }
    if (i % 20 === 0) {                                                    // people who stay somewhere do not stand in each other
      const S = P.filter((p) => p.state === 'stay' && p.v < 0.05 && p.alpha > 0.5);
      looks++;
      for (let a = 0; a < S.length; a++) for (let b = a + 1; b < S.length; b++) if (Math.abs(S[a].x - S[b].x) < 0.15 && Math.abs(S[a].y - S[b].y) < 0.15 && Math.abs(S[a].z - S[b].z) < 1) inOne++;
    }
    if (i % 3 === 0) {
      for (let a = 0; a < V.length; a++) {
        for (let b = a + 1; b < V.length; b++) {
          const A = V[a].box; const B = V[b].box;
          if (Math.abs(A.x - B.x) > 20 || Math.abs(A.y - B.y) > 20 || Math.abs(A.z - B.z) > 2.5) continue;
          let deep = 0;
          for (const p of boxes(V[a])) for (const q of boxes(V[b])) deep = Math.max(deep, overlap(p, q));
          if (deep > SCRAPE) note(touched, `${V[a].id} and ${V[b].id}`, deep, () => `${stateOf(V[a])}; ${stateOf(V[b])}`, A);
        }
      }
    }
  }
  const name = `${day} ${hm} ${condition}`;
  console.log(`${name.padEnd(18)} vehicles ${(vehicles / steps).toFixed(0).padStart(3)}  people ${(people / steps).toFixed(0).padStart(3)}  step ${(cost / steps).toFixed(2)} ms  hit ${hit.size}  touching ${touched.size}  jumps ${jumps.length}  stuck ${stuck.size}  off the ways ${lost.size}  in each other ${(inOne / looks).toFixed(2)}`);
  check(inOne / looks < 1.5, `${name}: people stand in each other (${(inOne / looks).toFixed(1)} pairs at a time)`);
  for (const [what, map] of [['a person was touched by a vehicle', hit], ['two vehicles touched', touched], ['a vehicle is stuck', stuck], ['somebody left the ways', lost], ['somebody crosses without having looked', onStreet], ['a vehicle stands on a zebra', onStripes], ['a vehicle drives close by somebody on a zebra', close]]) {
    for (const [key, o] of [...map].slice(0, 8)) console.log(`     ${what}: ${key} (${o.deep.toFixed(2)}, ${o.n}x from second ${o.t} at ${o.at}) ${o.text}`);
    check(!map.size, `${name}: ${what} (${map.size})`);
  }
  if (jumps.length) console.log(`     somebody jumped: ${jumps.slice(0, 3).join(' / ')}`);
  check(!jumps.length, `${name}: somebody jumped (${jumps[0]})`);
  const hour = (sec / 3600) % 24;
  check(people / steps >= (hour < 5 ? 0 : hour < 6 ? 2 : hour >= 22 ? 5 : 20) && people / steps <= 330, `${name}: ${(people / steps).toFixed(0)} people`);
  const asked = computeDiurnalActivity(sec, DOW[day]); const got = town.env();
  check(Math.abs(got.through - asked.trafficFactor) < 0.01 && Math.abs(got.people - asked.pedestrianFactor) < 0.01, `${name}: the town does not live by the hour (traffic ${got.through}, people ${got.people})`);
  check(vehicles / steps >= (hour < 5 ? 3 : hour >= 22 ? 8 : 15) && vehicles / steps <= 160, `${name}: ${(vehicles / steps).toFixed(0)} vehicles`);
}

// ---- a light picked by hand at another hour ------------------------------------------------------------------------------------
if (k === 1) {
  const t = newTown(); const noon = 13.5 * 3600; const count = {};
  for (const [n, light] of ['day', 'night'].entries()) {
    const clock = { ...clockAt(noon, 3, 'summer', n), clockMode: 'live', autoPreset: 'day', effectivePreset: light };
    for (const at of [0, 0.1, 0.2]) t.update(1000 * (n + 1) + at, { patient: true, mode: light, clock, weather: { condition: 'sunny', season: 'summer', temperatureC: 22 }, rails: null });
    count[light] = [t.walkers.all.length, t.roads.all.length];
  }
  console.log(`light picked by hand at 13:30: day ${count.day[0]} people, ${count.day[1]} vehicles; night ${count.night[0]} people, ${count.night[1]} vehicles`);
  check(count.night[0] < count.day[0] * 0.5 && count.night[1] < count.day[1], 'picking the night does not bring the life of the night');
}

// ---- the same moment twice ---------------------------------------------------------------------------------------------------
if (k === 1) {
  const frozen = () => {
    const t = newTown();
    const clock = { clockMode: 'deterministic', zurichSecOfDay: 51730, dayOfWeek: 3, season: 'summer', jumpNonce: 0, diurnalActivity: computeDiurnalActivity(51730, 3) };
    t.update(10, { mode: 'day', clock, weather: { condition: 'cloudy', season: 'summer', temperatureC: 20 }, rails: computeRailPlatformStates(rail, clock, { se: {}, nw: {} }) });
    return JSON.stringify([t.roads.all.map((v) => [v.id, v.S, v.kind]), t.walkers.all.map((p) => [p.id, p.x, p.y])]);
  };
  const same = frozen() === frozen();
  console.log(`the same moment twice: ${same ? 'identical' : 'DIFFERENT'}`);
  check(same, 'the same moment looks different the second time');
}

console.log(`vehicles stood on zebras for ${onZebras.toFixed(0)} s, all together`);
console.log(`${((performance.now() - T0) / 1000).toFixed(0)} s`);
if (failures.length) { console.log(`\n${failures.length} FAILED`); for (const f of failures) console.log(`  - ${f}`); process.exitCode = 1; } else console.log('\nALL PASSED');
