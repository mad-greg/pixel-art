#!/usr/bin/env node
/**
 * The Seeüberquerung without a browser: when it takes place, that the swimmers keep apart and do not jump, that no boat or ship comes near them, cards and sounds.
 *
 *   node tests/tier2_v23_lake_crossing.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs'), load = (f) => import(path.join(DOCS, 'js', f)), read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const L = await load(`sim/lake_crossing.js${VER}`), E = await load(`sim/lake_events.js${VER}`), { createLakeCrossingPlugin } = await load(`living/plugins/lake_crossing.js${VER}`), { unproject } = await load(`town/net.js${VER}`), { createLand, KIND, LAKE_Z } = await load(`nature/land.js${VER}`);
const { createVesselSim } = await load(`sim/vessel_sim.js${VER}`), { createDefaultKilchbergRegistry } = await load(`specs/registry.js${VER}`), { KINDS } = await load(`sound/kinds.js${VER}`);

let failed = 0;
const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const W = 27971, H = 12293, cam = { scale: 0.5, dpr: 1, offsetX: 0, offsetY: 0, width: 1200, height: 800 }, hm = (t) => new Date(t * 1000).toISOString().slice(11, 19);
const at = (month, dayOfMonth, dayOfWeek, h, more = {}, weather = {}, tSec = 0) => ({ clock: { clockMode: 'manual', month, dayOfMonth, dayOfWeek, zurichSecOfDay: h * 3600, speedMultiplier: 1, ...more }, weather: { windSpeedKmh: 5, wmoCode: 0, ...weather }, shared: {}, tSec, mode: 'day', worldW: W, worldH: H, wScale: 0.25 / 0.11, toX: (u) => u * W * cam.scale, toY: (v) => v * H * cam.scale, inView: () => true });
const seen = (ctx, p = createLakeCrossingPlugin()) => { p.init(ctx); p.update(0, ctx); const list = p.getDrawables(cam, ctx); return { p, list, cards: p.getInspectables(), sounds: p.getAudioSignals() }; };

console.log('when');
{
  const on = (...a) => seen(at(...a)).cards.length > 0;
  check('on the second Sunday of August, 07:30 to 09:50', on(8, 9, 0, 9.3) && on(8, 14, 0, 7.6) && on(8, 8, 0, 9.3) && !on(8, 9, 0, 7.1) && !on(8, 9, 0, 10.9));
  check('on no other day', ![[8, 2, 0], [8, 16, 0], [8, 9, 6], [8, 10, 1], [7, 12, 0], [9, 13, 0]].some((d) => on(...d, 9.3)));
  check('not in a storm', !on(8, 9, 0, 9.3, {}, { windSpeedKmh: 70 }) && !on(8, 9, 0, 9.3, {}, { wmoCode: 95 }));
  check('never in the fixed test picture', !on(8, 9, 0, 9.3, { clockMode: 'deterministic' }));
  const off = seen(at(8, 10, 1, 9.3)); check('nothing to draw or hear on other days', !off.list.length && !off.sounds.length);
}

console.log('the swimmers');
{
  const land = createLand(read('kilchberg_nature.json')), wet = (x, y) => { const u = E.uOf(x), v = E.vOf(y); if (u > 0.995 || v > 0.995) return true; const o = unproject(u, v, LAKE_Z, {}), k = land.kindAt(o.x, o.y); return [KIND.LAKE, KIND.BAY, KIND.DEEP].includes(k) || (k === KIND.NONE && v > 0.7); };
  let near = 1e9, fast = 0, dry = 0, most = 0, boat = 1e9, jump = 0; const was = {}, wasB = {}, B = [{}, {}, {}, {}];
  for (let t = L.START; t < L.LAST + 5; t += 1) {
    const now = [];
    for (const p of L.SWIMMERS) { const q = L.swimmerAt(p, t, {}); if (!q) { delete was[p.i]; continue; } if (was[p.i]) fast = Math.max(fast, Math.hypot(q.x - was[p.i][0], q.y - was[p.i][1])); was[p.i] = [q.x, q.y]; now.push(q); if (q.left > 20 && !wet(q.x, q.y)) dry++; }
    most = Math.max(most, now.length);
    for (let i = 0; i < now.length; i++) for (let j = 0; j < i; j++) if (now[i].left > 40 && now[j].left > 40) near = Math.min(near, Math.hypot(now[i].x - now[j].x, now[i].y - now[j].y));
    for (let i = 0; i < 4; i++) { const b = L.boatAt(i, t, B[i]); if (b) for (const q of now) boat = Math.min(boat, Math.hypot(b.x - q.x, b.y - q.y)); }
  }
  for (let t = L.OPEN; t < L.SHUT; t += 0.5) for (let i = 0; i < 4; i++) { const b = L.boatAt(i, t, B[i]); if (!b) { delete wasB[i]; continue; } if (wasB[i]) jump = Math.max(jump, Math.hypot(b.x - wasB[i][0], b.y - wasB[i][1])); wasB[i] = [b.x, b.y]; }
  check('they swim in the lake', dry === 0, `${dry} on land`); check('they keep apart', near > 1.6, `${near.toFixed(1)} m`); check('nobody jumps', fast < 2.2 && jump < 8, `swimmers ${fast.toFixed(2)} m in a second, boats ${jump.toFixed(1)} m in half a second`);
  check('many can be seen', most >= 20, `${most} at once`); check('the boats of the club keep away from them', boat > 5, `${boat.toFixed(1)} m`);
  { const mid = L.SWIMMERS.slice(4, -5).map((p) => L.swimmerAt(p, L.START + 2100, {})), ends = Math.hypot(mid[0].x - mid[mid.length - 1].x, mid[0].y - mid[mid.length - 1].y); check('they swim in one big group', mid.every(Boolean) && ends < 130, `${mid.length} of them within ${ends.toFixed(0)} m`); }
  const all = L.SWIMMERS.every((p) => p.boards < p.trip.off && p.end > L.START + 20 * 60 && L.landAt(p, L.OPEN + 3500, {}) !== undefined && !L.landAt(p, L.SHUT - 5, {})); check('everybody goes with a boat, swims back and leaves', all, `${hm(L.SWIMMERS[0].end)} to ${hm(L.LAST)}`);
  const same = JSON.stringify(L.swimmerAt(L.SWIMMERS[7], 34000.5, {})) === JSON.stringify(L.swimmerAt(L.SWIMMERS[7], 34000.5, {})); check('the same second gives the same place', same);
}

console.log('other boats');
{
  const reg = createDefaultKilchbergRegistry(), sim = createVesselSim(read('kilchberg_animations.json'), reg), ctx = at(8, 9, 0, 9); ctx.shared.vesselSim = sim;
  const p = createLakeCrossingPlugin(); p.init(ctx); p.update(0, ctx); let low = 1e9, who = '', held = 0; const guests = L.guestsAt();
  for (let t = L.OPEN + 1500; t < L.SHUT; t += 0.5) {
    sim.updateToTime(t, 'day', null, { clockMode: 'manual', zurichSecOfDay: t, season: 'summer', hours: t / 3600, speedMultiplier: 1 }, reg, { season: 'summer', condition: 'sunny', temperatureC: 24 });
    const G = guests(t); for (const v of sim.getVessels()) { if (!v.visible) continue; if (v.held) held++; for (const g of G) { const d = Math.hypot(g.xM - v.xM, g.yM - v.yM) - (v.kind === 'zsg_steamer' ? 22 : v.hullLengthM / 2) - (/boat|escort/.test(g.id) ? 3.5 : 1); if (d < low) { low = d; who = `${g.id} and ${v.id} at ${hm(t)}`; } } }
  }
  check('no boat and no ship comes near them', low > 1.5, `${low.toFixed(1)} m, ${who}`); check('the ship waits at the pier', held > 0, `${Math.round(held / 120)} minutes`);
  ctx.clock.dayOfMonth = 10; ctx.clock.dayOfWeek = 1; p.update(0, ctx); let after = 0; for (let t = L.START; t < L.LAST; t += 30) { sim.updateToTime(t, 'day', null, { clockMode: 'manual', zurichSecOfDay: t, season: 'summer', hours: t / 3600, speedMultiplier: 1 }, reg, { season: 'summer', condition: 'sunny', temperatureC: 24 }); after += sim.getVessels().filter((v) => v.held).length; } check('and sails again on the next day', after === 0);
}

console.log('cards and sounds');
{
  const names = new Set(); let whole = true, ids = new Set(); const p = createLakeCrossingPlugin(); p.init(at(8, 9, 0, 7.2));
  for (const [h0, h1] of [[7.2, 7.9], [9.1, 9.8]]) for (let t = h0 * 3600; t < h1 * 3600; t += 1) { const c = at(8, 9, 0, t / 3600, {}, {}, t); p.update(0, c); for (const s of p.getAudioSignals()) { names.add(s.sound || s.what); if (s.sound && !KINDS[s.sound]) whole = false; } if (t % 60 < 1) { p.getDrawables(cam, c); const cards = p.getInspectables(), one = cards.map((q) => q.id); one.forEach((i) => ids.add(i.split(':')[1])); whole = whole && new Set(one).size === one.length && cards.every((q) => q.title && q.sub && q.specs.length && q.egg === 'lake_crossing' && Number.isFinite(q.wx) && Number.isFinite(q.wy) && !/undefined|NaN/.test(JSON.stringify(q))); } }
  check('every card is complete and its id unique', whole, [...ids].join()); check('cards for swimmers, boats and spectators', ['swimmer', 'boat', 'land', 'watcher'].every((i) => ids.has(i)));
  check('motors, strokes, clapping and people are heard', ['boat_motor', 'splash', 'clap', 'gathering'].every((n) => names.has(n)), [...names].join());
  const album = fs.readFileSync(path.join(DOCS, 'js/ui/album.js'), 'utf8'); check('it is in the album, with a picture', /id: 'lake_crossing', name: 'Seeüberquerung'/.test(album) && /\n {2}lake_crossing: \(\) =>/.test(album));
}
console.log(failed ? `\n${failed} failed` : '\nall passed'); process.exit(failed ? 1 : 0);
