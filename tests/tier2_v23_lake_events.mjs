#!/usr/bin/env node
/**
 * The two scenes on the lake, without a browser: the Minerva with her rowing boats on 20 June, and the research boat on Tuesday and Thursday mornings.
 *
 *   node tests/tier2_v23_lake_events.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs'), load = (f) => import(path.join(DOCS, 'js', f)), read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const L = await load(`sim/lake_events.js${VER}`), { createLakeEventsPlugin } = await load(`living/plugins/lake_events.js${VER}`), { unproject } = await load(`town/net.js${VER}`), { createLand, KIND, LAKE_Z } = await load(`nature/land.js${VER}`);
const { createVesselSim } = await load(`sim/vessel_sim.js${VER}`), { createDefaultKilchbergRegistry } = await load(`specs/registry.js${VER}`), { clampUvToKilchberg } = await load(`camera.js${VER}`), { KINDS } = await load(`sound/kinds.js${VER}`), { canMake, render } = await load(`sound/make.js${VER}`);

let failed = 0;
const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const W = 27971, H = 12293, cam = { scale: 0.5, dpr: 1, offsetX: 0, offsetY: 0, width: 1200, height: 800 };
const at = (month, dayOfMonth, dayOfWeek, h, more = {}, weather = {}, tSec = 0) => ({ clock: { clockMode: 'manual', month, dayOfMonth, dayOfWeek, zurichSecOfDay: h * 3600, speedMultiplier: 1, ...more }, weather: { windSpeedKmh: 5, wmoCode: 0, ...weather }, shared: {}, tSec, mode: 'day', worldW: W, worldH: H, wScale: 0.25 / 0.11, toX: (u) => u * W * cam.scale, toY: (v) => v * H * cam.scale, inView: () => true });
const seen = (ctx, p = createLakeEventsPlugin()) => { p.init(ctx); p.update(0, ctx); const list = p.getDrawables(cam, ctx), cards = p.getInspectables(), eggs = [...new Set(cards.map((c) => c.egg))].sort().join(); return { p, list, cards, eggs, sounds: p.getAudioSignals() }; };

console.log('when');
{
  const on = (...a) => seen(at(...a)).eggs;
  check('the Minerva on 20 June and 19 July, 09:00 to 18:30', on(6, 20, 6, 9.01) === 'minerva' && on(7, 19, 0, 9.01) === 'minerva' && !on(7, 20, 1, 10) && !on(7, 18, 6, 10) && !on(6, 19, 5, 10) && on(6, 20, 6, 18.4) === 'minerva' && !on(6, 20, 6, 8.9) && !on(6, 20, 6, 18.6) && !on(6, 21, 0, 10) && !on(5, 20, 3, 10));
  check('the research boat on Tuesday and Thursday mornings', [2, 4].every((d) => on(3, 5, d, 9) === 'research_boat' && on(12, 5, d, 8.6) === 'research_boat') && [0, 1, 3, 5, 6].every((d) => !on(3, 5, d, 9)) && !on(3, 5, 2, 8.1) && !on(3, 5, 2, 12));
  check('not in a storm', !on(3, 5, 2, 9, {}, { windSpeedKmh: 70 }) && !on(3, 5, 2, 9, {}, { wmoCode: 95 }) && on(3, 5, 2, 9, {}, { windSpeedKmh: 30 }) === 'research_boat');
  check('never in the fixed test picture', !on(6, 20, 2, 9.4, { clockMode: 'deterministic' }));
  const off = seen(at(6, 19, 5, 10)), a = off.p.getDrawables(cam, at(6, 19, 5, 10)); check('nothing to draw, tap or hear on other days', !off.list.length && !off.cards.length && !off.sounds.length && !a.length);
}

console.log('where');
{
  const land = createLand(read('kilchberg_nature.json')), wet = (x, y) => { const u = L.uOf(x), v = L.vOf(y); if (u > 0.995 || v > 0.995 || u < 0.005) return true; const o = unproject(u, v, LAKE_Z, {}), k = land.kindAt(o.x, o.y); return [KIND.LAKE, KIND.BAY, KIND.DEEP].includes(k) || (k === KIND.NONE && v > 0.7); };
  let dry = 0, where = '', jump = 0, same = true; const was = {}, step = 1;
  const look = (id, q, t, half) => {
    if (!q) { delete was[id]; return; }
    for (const l of [-half, 0, half]) if (q.alpha > 0.5 && !wet(q.x + q.dx * l, q.y + q.dy * l) && id !== 'tub' && Math.hypot(q.x - 1655, q.y - 1720) > 14) { dry++; where = `${id} ${t}`; }
    // beside the wall of the boathouse the map of the water is too coarse
    if (id === 'tub' && q.kind !== 'quay' && Math.hypot(q.x - 1444.6, q.y - 1782.6) > 45 && !wet(q.x, q.y)) { dry++; where = `${id} ${t}`; }
    const p = was[id]; if (p) jump = Math.max(jump, Math.hypot(q.x - p[0], q.y - p[1])); was[id] = [q.x, q.y];
  };
  for (let t = L.READY; t < L.SHUT; t += step) { if (t > L.OPEN) { const s = L.shipAt(t); if (s && Math.abs(s.s) < 900) look(`ship${s.c.n}`, s, t, 14); for (let i = 0; i < 3; i++) look(`w${i}`, L.weidlingAt(i, t), t, 3.5); } look('tub', L.researchAt(t), t, 3); }
  check('all boats stay on the water', dry === 0, `${dry} ${where}`); check('no boat jumps', jump < 6, `${jump.toFixed(1)} m in a second`);
  for (const t of [33700.4, 34000.5, 50000.25]) same = same && JSON.stringify([L.shipAt(t), L.weidlingAt(1, t), L.researchAt(t)]) === JSON.stringify([L.shipAt(t), L.weidlingAt(1, t), L.researchAt(t)]); check('the same second gives the same place', same);
  const mid = [L.STOP, ...L.POINTS].every(([x, y]) => { const c = clampUvToKilchberg(L.uOf(x), L.vOf(y)); return Math.hypot((c.u - L.uOf(x)) * W, (c.v - L.vOf(y)) * H) < 2; }); check('the stop and the measuring points can be brought to the middle of the screen', mid);
  const people = L.TRAVELLERS.every((q) => { const p = L.planOf(q.c, q.i); return q.aboard ? q.board + 7 < p.leave && q.climb + 7 < p.off : q.climb + 7 < p.off; }); check('everybody is seated before a boat rows off', people, `${L.TRAVELLERS.length} passengers`);
}

console.log('other boats');
for (const [name, minerva, research, from, to] of [['Minerva', true, false, 9 * 3600 + 500, 9 * 3600 + 2100], ['Minerva in the afternoon', true, false, 13 * 3600 + 420, 13 * 3600 + 2140], ['Minerva later', true, false, 14 * 3600 + 1740, 14 * 3600 + 3460], ['research boat', false, true, 8 * 3600 + 1700, 8 * 3600 + 2400]]) {
  const sim = createVesselSim(read('kilchberg_animations.json'), createDefaultKilchbergRegistry()), guests = L.guestsAt(minerva, research); sim.setGuests(guests); let low = 1e9, who = '';
  for (let t = from; t < to; t += 0.25) {
    sim.updateToTime(t, 'day', null, { clockMode: 'manual', zurichSecOfDay: t, season: 'summer', hours: t / 3600, speedMultiplier: 1 }, createDefaultKilchbergRegistry.cached || (createDefaultKilchbergRegistry.cached = createDefaultKilchbergRegistry()), { season: 'summer', condition: 'sunny', temperatureC: 24 });
    for (const g of guests(t)) for (const v of sim.getVessels()) { if (!v.visible) continue; const d = Math.hypot(g.xM - v.xM, g.yM - v.yM) - (g.id === 'minerva' ? 16 : 4.6) - (v.kind === 'zsg_steamer' ? 22 : v.hullLengthM / 2); if (d < low) { low = d; who = `${g.id} and ${v.id}`; } }
  }
  check(`${name}: no collision`, low > 3, `${low.toFixed(0)} m, ${who}`);
}

console.log('cards and sounds');
{
  const a = seen(at(6, 20, 6, 9 + 22 / 60)), b = seen(at(3, 5, 2, 9)), all = [...a.cards, ...b.cards], ids = all.map((c) => c.id);
  check('cards for ship, rowing boats, passengers and research boat', ['event:minerva', 'weidling:0', 'weidling:1', 'weidling:2', 'event:research_boat'].every((id) => ids.includes(id)) && ids.some((i) => i.startsWith('minerva:guest:')));
  check('every card is complete and its id unique', new Set(ids).size === ids.length && all.every((c) => c.title && c.sub && c.specs.length && Number.isFinite(c.wx) && Number.isFinite(c.wy) && c.egg && !/undefined|NaN/.test(JSON.stringify(c))));
  const p = createLakeEventsPlugin(), names = new Set(); for (const [d, h0, h1] of [[6, 9.28, 9.5], [2, 8.49, 8.62]]) for (let t = h0 * 3600; t < h1 * 3600; t += 0.5) { const c = at(d === 6 ? 6 : 3, d === 6 ? 20 : 5, d, t / 3600, {}, {}, t); p.update(0, c); for (const s of p.getAudioSignals()) names.add(s.sound); }
  check('wheels, steam, bell, oars and motor are heard', ['paddle_beat', 'ship_steam', 'ship_bell', 'oar', 'boat_motor', 'plop'].every((n) => names.has(n)), [...names].join());
  check('the new sounds are made here and have a loudness', ['paddle_beat', 'ship_steam', 'ship_bell', 'oar'].every((n) => KINDS[n] && canMake(n) && render(n).db.every((d) => d > -45 && d < 0)));
}
console.log(failed ? `\n${failed} failed` : '\nall passed'); process.exit(failed ? 1 : 0);
