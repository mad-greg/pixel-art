#!/usr/bin/env node
/**
 * Makes trouble in the town on purpose and looks whether it gets out of it by itself: far too much traffic, and every
 * half minute a car breaks down in the middle of the street and stays there for one to three minutes.
 *
 * Fails if a vehicle that has not broken down waits longer than four minutes, if people are touched, or if vehicles drive
 * through each other.
 *
 *   node tests/stress_town.mjs            all moments, fifteen minutes each
 *   node tests/stress_town.mjs 1/3 600    the first third of them, ten minutes each
 *   node tests/stress_town.mjs all 900 2  the same moments with other breakdowns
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
const { openResidents } = await load(`town/residents.js${VER}`);
const citizens = openResidents(read('kilchberg_citizens.json'));

const DOW = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const clockAt = (sec, dayOfWeek, season, jumpNonce) => ({ clockMode: 'manual', zurichSecOfDay: sec, dayOfWeek, jumpNonce, season, isTimelapse: false, diurnalActivity: computeDiurnalActivity(sec, dayOfWeek) });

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

const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const boxes = (v) => v.box2 || [v.box];
const MOMENTS = [['tue', '07:45', 'sunny', 'spring', 14, 2.4], ['wed', '12:10', 'sunny', 'summer', 26, 2.4], ['wed', '17:30', 'rain', 'autumn', 9, 2.4], ['fri', '15:30', 'cloudy', 'summer', 20, 3], ['sat', '11:00', 'sunny', 'summer', 24, 2.4], ['thu', '18:20', 'snow', 'winter', -2, 1.8],
  ['mon', '08:10', 'sunny', 'autumn', 12, 2.4], ['fri', '17:05', 'sunny', 'summer', 25, 3], ['sun', '14:30', 'sunny', 'summer', 27, 2.4], ['thu', '09:40', 'rain', 'spring', 8, 2.4], ['tue', '16:20', 'cloudy', 'winter', 3, 2.4], ['sat', '16:45', 'sunny', 'spring', 17, 3]];
const LONGEST = 240;                   // seconds that somebody may have to wait behind all that
const [, , part = 'all', length = '900', luck = '0'] = process.argv;
const [k, n] = part === 'all' ? [1, 1] : part.split('/').map(Number);
const failures = [];
for (const [day, hm, condition, season, temperatureC, factor] of MOMENTS.filter((_, i) => i % n === k - 1)) {
  const town = newTown(); const [h, m] = hm.split(':').map(Number); const rnd = seeded(h * 60 + m + 10000 * Number(luck));
  let sec = h * 3600 + m * 60; let T = 10;
  const weather = { condition, season, temperatureC, precipitationMm: condition === 'rain' ? 2 : 0 }; const states = { se: {}, nw: {} };
  const info = () => { const clock = clockAt(sec, DOW[day], season, 1); clock.diurnalActivity = { ...clock.diurnalActivity, trafficFactor: factor }; return { patient: true, mode: 'day', clock, weather, rails: computeRailPlatformStates(rail, clock, states) }; };
  town.update(T, info()); T += 0.1; town.update(T, info());
  const waits = new Map(); const broken = new Map(); const touched = new Map(); const hit = new Map(); const seen = new Set();
  let longest = 0; let who = ''; let sum = 0; let breakdowns = 0; let vehicles = 0; let over = 0; let most = 0; let cost = 0;
  const steps = Number(length) * 10;
  for (let i = 0; i < steps; i++) {
    T += 0.1; sec += 0.1;
    const t0 = performance.now(); town.update(T, info()); cost += performance.now() - t0;
    const V = town.roads.all.filter((v) => v.box); vehicles += V.length;
    for (const [v, until] of broken) if (until <= T || v.state !== 'drive') { if (v.halt && v.halt.trouble) v.halt.done = -1; else v.halts = v.halts.filter((x) => !x.trouble); broken.delete(v); }
    if (i % 300 === 150) {                                               // one breaks down, on an open stretch of street
      const list = V.filter((v) => v.state === 'drive' && v.L < 7 && v.kind !== 'bike' && v.kind !== 'moped' && !v.halt && !v.halts.length && v.path[v.k].type === 'lane' && !v.path[v.k].obj.fast && v.S - v.path[v.k].a > 8 && v.path[v.k].b - v.S > 3 && !(v.path[v.k].obj.cross || []).some((x) => Math.abs(v.path[v.k].o + x.s - v.S + 2) < 7));
      if (list.length) { const v = list[Math.floor(rnd() * list.length)]; v.halts.unshift({ S: Math.min(v.path[v.k].b - 1, v.S + 0.8 + v.v * v.v / 4.5), dwell: 1e12, pass: true, trouble: true });      // it rolls to a stop, at once but not out of nothing
        broken.set(v, T + 60 + 120 * rnd()); breakdowns++; }
    }
    for (const v of V) {
      seen.add(v.id);
      if (v.state !== 'drive' || v.halt || v.v > 0.3) { waits.delete(v); continue; }
      const w = (waits.get(v) || 0) + 0.1; waits.set(v, w); sum += 0.1;
      if (w > longest) { longest = w; who = `${v.id} ${v.kind} at ${v.box.x.toFixed(0)},${v.box.y.toFixed(0)} second ${(i / 10).toFixed(0)} because of ${v.why} ${v.asks || ''} ${v.of ? v.of.id : ''}`; }
    }
    if (i % 10 === 0) { let c = 0; for (const w of waits.values()) if (w > 60) c++; over += c; most = Math.max(most, c); }
    if (i % 3) continue;
    for (let a = 0; a < V.length; a++) for (let b = a + 1; b < V.length; b++) {
      const A = V[a].box; const B = V[b].box;
      if (Math.abs(A.x - B.x) > 20 || Math.abs(A.y - B.y) > 20 || Math.abs(A.z - B.z) > 2.5) continue;
      let deep = 0; for (const p of boxes(V[a])) for (const q of boxes(V[b])) deep = Math.max(deep, overlap(p, q));
      if (deep > 0.45) { const key = `${V[a].id} and ${V[b].id}`; const o = touched.get(key) || { deep: 0, t: i / 10, at: `${A.x.toFixed(0)},${A.y.toFixed(0)}` }; o.deep = Math.max(o.deep, deep); touched.set(key, o); }
    }
    for (const p of town.walkers.all) if (!p.hidden && p.alpha > 0.3) for (const v of V) if (p.friend !== v) for (const q of boxes(v)) {
      const dx = p.x - q.x; const dy = p.y - q.y; const a = q.l - Math.abs(dx * q.tx + dy * q.ty); const b = q.w - Math.abs(dx * q.ty - dy * q.tx);
      if (a > 0.2 && b > 0.2 && Math.abs(p.z - q.z) < 2.5) { const key = `${p.id} by ${v.id}`, o = hit.get(key) || { deep: 0, how: `at ${p.x.toFixed(0)},${p.y.toFixed(0)} from second ${i / 10}: ${p.state} ${p.v.toFixed(1)} m/s${p.on ? ' crossing' : ''}, ${v.state}${v.reverse ? ' reversing' : v.home ? ' going home' : ''} ${v.v.toFixed(1)} m/s` }; o.deep = Math.max(o.deep, Math.min(a, b)); hit.set(key, o); }
    }
  }
  const name = `${day} ${hm} ${condition}`; const stats = town.roads.rescue ? JSON.stringify(town.roads.rescue.counts) : '';
  console.log(`${name.padEnd(17)} vehicles ${(vehicles / steps).toFixed(0)}, ${seen.size} different ones, ${breakdowns} breakdowns; longest wait ${longest.toFixed(0)} s, waited ${(sum / 60 / (steps / 600)).toFixed(1)} min per minute, over a minute: ${(over / (steps / 10)).toFixed(1)} at a time, at most ${most}; through each other ${touched.size}, people touched ${hit.size}, step ${(cost / steps).toFixed(2)} ms ${stats}`);
  console.log(`     longest: ${who}`);
  for (const [key, o] of [...touched].slice(0, 6)) console.log(`     ${key} ${o.deep.toFixed(2)} m at ${o.at} from second ${o.t}`);
  for (const [key, d] of [...hit].slice(0, 6)) console.log(`     ${key} ${d.deep.toFixed(2)} m ${d.how}`);
  if (longest > LONGEST) failures.push(`${name}: somebody waits ${longest.toFixed(0)} s`);
  if (touched.size) failures.push(`${name}: ${touched.size} pairs of vehicles drive through each other`);
  if (hit.size) failures.push(`${name}: ${hit.size} people touched`);
}
if (failures.length) { console.log(`\n${failures.length} FAILED`); for (const f of failures) console.log(`  - ${f}`); process.exitCode = 1; } else console.log('\nALL PASSED');
