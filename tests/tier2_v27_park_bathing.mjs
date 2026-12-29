#!/usr/bin/env node
/**
 * Bathing at the Sulzergut and the Navillepark, without a browser: people come only when the Seebad is full, towels lie on land, swimmers stay in the water,
 * nobody leaps, and some residents and guests really go there.
 *
 *   node tests/tier2_v27_park_bathing.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs'), load = (f) => import(path.join(DOCS, 'js', f)), json = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f)));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const P = await load(`sim/park_bathing.js${VER}`), D = await load(`sim/seebad_day.js${VER}`), { createParkBathingPlugin } = await load(`living/plugins/park_bathing.js${VER}`), { createLand } = await load(`nature/land.js${VER}`);
const { HARBOUR_BOATS } = await load(`sim/harbour_boats.js${VER}`), { BAYS, boardAt } = await load(`sim/rowing.js${VER}`), { xOf, yOf } = await load(`sim/lake_events.js${VER}`);
let failed = 0;
const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const land = createLand(json('kilchberg_nature.json')), gap = (a, b) => Math.hypot(a.e - b.e, a.n - b.n);
const clock = (month, dayOfMonth, dayOfWeek, h) => ({ clockMode: 'live', year: 2027, month, dayOfMonth, dayOfWeek, zurichSecOfDay: h * 3600 }), hot = { condition: 'sunny', temperatureC: 27, precipitation: 0, windKmh: 6 };
const p = createParkBathingPlugin(), count = (c, w = hot, mode = 'day') => { p.update(0.1, { clock: c, weather: w, mode, tSec: 5 }); return p.getLivingCounts().parkBathers; };

console.log('when');
{
  const sat = count(clock(7, 17, 6, 15)), noon = count(clock(7, 17, 6, 12)), morning = count(clock(7, 17, 6, 10)), tue = count(clock(7, 13, 2, 15)), evening = count(clock(7, 17, 6, 19.5));
  check('many on a hot Saturday afternoon, fewer on a Tuesday', sat >= 25 && sat <= 50 && tue > 0 && tue < sat, `${sat}, ${tue}`); check('they come little by little', noon > 0 && noon < sat / 2, noon);
  check('nobody while the Seebad is still or again empty', morning === 0 && evening === 0, `${morning}, ${evening}`);
  check('nobody on a cool day, in the rain, in winter or at night', count(clock(7, 17, 6, 15), { ...hot, temperatureC: 19 }) + count(clock(7, 17, 6, 15), { condition: 'rain', temperatureC: 24, precipitation: 4 }) + count(clock(1, 10, 0, 14), { condition: 'sunny', temperatureC: 3 }) + count(clock(7, 17, 6, 23), hot, 'night') === 0);
  check('never more people than the Seebad is full', [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].every((h) => !count(clock(7, 17, 6, h)) || D.busy(clock(7, 17, 6, h), hot, 2) > P.FROM));
}

console.log('where');
for (const s of P.PLACES) {
  check(`${s.id}: towels lie on land and apart`, s.rest.every((r, i) => !land.isWater(r.e + 220, r.n - 890) && s.rest.every((q, j) => j <= i || gap(r, q) > 2.6)), s.rest.length);
  let dry = 0, leap = 0, boats = 99, boards = 99, stages = new Set();
  for (const r of s.rest) if (r.trip) {
    let was = null;
    for (let t = 0; t < r.trip.all * 1.02; t += 0.25) { const o = P.goerAt(r, s.gate, s.water, t); if (was) leap = Math.max(leap, Math.hypot(o.e - was.e, o.n - was.n, o.z - was.z)); was = o; stages.add(o.stage); if (o.stage === 'swims' && !land.isWater(o.e + 220, o.n - 890) && (land.kindAt(o.e + 220, o.n - 890) > 4 || Math.hypot(o.e - s.water[0], o.n - s.water[1]) > 7.5)) dry++; }
    for (const [e, n] of r.trip.lake) { const q = D.at(e, n), x = xOf(q.u), y = yOf(q.v); for (const b of HARBOUR_BOATS) boats = Math.min(boats, Math.hypot(xOf(b[0]) - x, (yOf(b[1]) - y))); for (const b of BAYS) for (let t = 0; t < b.laps * b.lap; t += 4) { const c = boardAt(b, t, b.laps * b.lap, 0, {}); boards = Math.min(boards, Math.hypot(c.x - x, c.y - y)); } }
  }
  check(`${s.id}: swimmers stay in the water`, dry === 0, dry); check(`${s.id}: nobody leaps`, leap < 0.75, leap.toFixed(2)); check(`${s.id}: they rest, go, swim and return`, stages.size === 6, [...stages].join(' '));
  check(`${s.id}: clear of boats and paddle boards`, boats > 5 && boards > 3, `${boats.toFixed(1)}, ${boards.toFixed(1)}`);
}
check('they do not all swim at once', [...Array(60)].every((_, i) => P.PLACES.some((s) => s.rest.some((r) => r.trip && P.goerAt(r, s.gate, s.water, i * 37).stage === 'rests'))) && [...Array(60)].filter((_, i) => P.PLACES.some((s) => s.rest.some((r) => r.trip && P.goerAt(r, s.gate, s.water, i * 37).stage === 'swims'))).length > 50, 'somebody rests, and nearly always somebody swims');
console.log(failed ? `${failed} FAILED` : 'all ok'); process.exit(failed ? 1 : 0);
