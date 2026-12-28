#!/usr/bin/env node
/**
 * Samichlaus on the evening of 6 December, without a browser: when he is there, his way through the town, the stops, the cards and the traffic.
 *
 *   node tests/tier2_v23_samichlaus.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs'), load = (f) => import(path.join(DOCS, 'js', f)), read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const { createTown } = await load(`town/town.js${VER}`), { project, WAY } = await load(`town/net.js${VER}`), { createLand, KIND } = await load(`nature/land.js${VER}`);
const { COLUMN, ENDS, STARTS, columnAt, createSamichlausPlugin, isChlausDay, planEvening, wayLayer } = await load(`living/plugins/samichlaus.js${VER}`);
const { computeDiurnalActivity } = await load(`living/clock.js${VER}`), { openResidents } = await load(`town/residents.js${VER}`), { KINDS } = await load(`sound/kinds.js${VER}`), { canMake, render } = await load(`sound/make.js${VER}`);
let failed = 0;
const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const raw = read('kilchberg_town.json'), land = createLand(read('kilchberg_nature.json')), town = createTown(raw), W = 27971, H = 12293;
const ctxAt = (sec, more = {}, tSec = sec) => ({ tSec, shared: { town }, townData: town.raw, worldW: W, worldH: H, wScale: 1, s: 1, mode: 'night', weather: {}, toX: () => -1e6, toY: () => -1e6, inView: () => false, clock: { clockMode: 'manual', month: 12, dayOfMonth: 6, dayOfWeek: 0, zurichSecOfDay: Math.floor(sec), speedMultiplier: 1, ...more } });
const cam = { x: 0, y: 0, scale: 1, width: 800, height: 600 };

console.log('when');
{
  const there = (sec, more) => { const p = createSamichlausPlugin(); for (let i = 0; i < 200; i++) p.update(0.02, ctxAt(sec, more)); const n = p.getDrawables(cam, ctxAt(sec, more)); return p.getInspectables().length > 0 || n.length > 0; };
  check('on 6 December from 16:45 until midnight', there(STARTS + 60) && there(68000) && there(86390) && STARTS === 60300 && ENDS === 86400);
  check('on no other day and not before', !there(68000, { dayOfMonth: 5 }) && !there(68000, { dayOfMonth: 7 }) && !there(100, { dayOfMonth: 7 }) && !there(68000, { month: 11 }) && !there(60000) && !there(68000, { clockMode: 'deterministic' }) && isChlausDay({ month: 12, dayOfMonth: 6 }));
  const p = createSamichlausPlugin(), c = ctxAt(68000, { dayOfMonth: 8 }), t = performance.now(); for (let i = 0; i < 20000; i++) { p.update(0.02, c); p.getDrawables(cam, c); p.getAudioSignals(c); } check('costs nothing on other days', performance.now() - t < 200, `${((performance.now() - t) / 20).toFixed(2)} us a picture`);
}

const lay = wayLayer(town); let way = null; while (!(way = lay(1e9))); const plan = planEvening(way), five = () => COLUMN.map(() => ({}));
console.log('the way');
{
  const pts = [], o = {}; for (const w of town.net.ways) if (w.kind !== WAY.DOOR) for (let s = 0; s <= w.len; s += 1) { w.line.at(s, 0, o); pts.push(o.x, o.y); }
  let far = 0, off = 0, n = 0; const free = (s) => s < 110 || s > way.len - 110 || Math.abs(s - 2872) < 32;      // the edge of the wood and the school yard have no path
  for (let s = 0; s < way.len; s += 8) { if (free(s)) continue; way.line.at(s, 0, o); let d = 1e9; for (let i = 0; i < pts.length; i += 2) { const q = (pts[i] - o.x) ** 2 + (pts[i + 1] - o.y) ** 2; if (q < d) d = q; } n++; d = Math.sqrt(d); if (d > 1.6) off++; far = Math.max(far, d); }
  check('on the pavements and paths of the town', off === 0, `${n} places, at most ${far.toFixed(2)} m beside`);
  const u = [], v = [], P = {}; for (const p of plan.stops) { project(p.x, p.y, p.z, P); u.push(P.u); v.push(P.v); }
  check('through the whole town, with many stops', way.len > 9000 && plan.stops.length >= 50 && Math.max(...u) - Math.min(...u) > 0.55 && Math.max(...v) - Math.min(...v) > 0.55, `${(way.len / 1000).toFixed(1)} km, ${plan.stops.length} stops`);
  check('each stop lasts one to four minutes', plan.stops.every((p) => p.t1 - p.t0 >= 60 && p.t1 - p.t0 <= 241));
  const a = five(); let jump = 0, wet = 0, last = null; for (let t = STARTS; t < ENDS; t += 0.5) { columnAt(plan, t, a); if (last) a.forEach((q, i) => { jump = Math.max(jump, Math.hypot(q.x - last[i][0], q.y - last[i][1])); }); last = a.map((q) => [q.x, q.y]); if ([KIND.LAKE, KIND.BAY, KIND.DEEP].includes(land.kindAt(a[1].x, a[1].y)) && town.net.nearPoint(a[1].x, a[1].y, 12) < 0) wet++; }
  check('nobody jumps', jump < 1.2, `${jump.toFixed(2)} m in half a second`); check('never in the water', wet === 0);
  let dry = 0; for (const p of plan.stops) for (const c of p.cast) if ([KIND.LAKE, KIND.BAY, KIND.DEEP].includes(land.kindAt(c.spot[0], c.spot[1])) || Math.hypot(c.spot[0] - p.x, c.spot[1] - p.y) > 6) dry++; check('the people stand close round him, on dry ground', dry === 0);
  const b = five(), plan2 = planEvening(way); let same = true; for (const t of [61000.25, 70000.5, 81234.75]) { columnAt(plan, t, a); columnAt(plan2, t, b); if (JSON.stringify(a) !== JSON.stringify(b)) same = false; } check('the same moment looks the same twice', same);
  columnAt(plan, STARTS, a); columnAt(plan, ENDS - 1, b); check('back at the wood where he came from', Math.hypot(a[1].x - b[1].x, a[1].y - b[1].y) < 25, `${Math.hypot(a[1].x - b[1].x, a[1].y - b[1].y).toFixed(0)} m apart`);
}

console.log('cards and sounds');
{
  const p = createSamichlausPlugin(), c = ctxAt(70300), kinds = new Set(), voices = []; for (let i = 0; i < 9000; i++) { const x = ctxAt(70300 + i * 0.1); p.update(0.1, x); if (i % 2 === 0) for (const s of p.getAudioSignals(x)) { kinds.add(s.sound); if (s.sound === 'children') voices.push(s.level); } }
  p.getDrawables(cam, c); const cards = p.getInspectables(), main = cards.find((q) => q.id === 'samichlaus:samichlaus'), ids = cards.map((q) => q.id);
  check('his card is there wherever the camera is', !!main && main.moves && main.egg === 'samichlaus' && main.wx > 0 && main.wx < W && main.wy > 0 && main.wy < H, main && main.sub);
  check('the others have their own', ['schmutzli', 'donkey', 'lamp', 'torch'].every((q) => ids.includes(`samichlaus:${q}`)) && new Set(ids).size === ids.length && cards.every((q) => q.egg === 'samichlaus' && q.title && q.sub));
  check('sounds are known; the children are heard together, louder and softer', [...kinds].every((k) => KINDS[k]) && kinds.has('hoofs') && kinds.has('cowbell') && voices.length > 100 && Math.max(...voices) > 0.35 && Math.max(...voices) < 0.55 && voices.every((q, i) => !i || Math.abs(q - voices[i - 1]) < 0.4), `${[...kinds].join()}, level up to ${Math.max(...voices).toFixed(2)}`);
  const h = render('hoofs'); check('the hooves can be computed', canMake('hoofs') && h.parts.every((y) => y.every((q) => Math.abs(q) < 1)) && Number.isFinite(h.db[0]), `${h.db[0].toFixed(0)} dB`);
  p.update(0.1, ctxAt(100, { dayOfMonth: 7 }));
}

console.log('traffic');
{
  town.citizenSim.setCitizens(openResidents(read('kilchberg_citizens.json')));
  const p = createSamichlausPlugin(), info = (sec) => ({ patient: true, mode: 'night', weather: { condition: 'cloudy', season: 'winter', temperatureC: 2, precipitationMm: 0 }, clock: { clockMode: 'manual', zurichSecOfDay: sec, dayOfWeek: 0, dayOfMonth: 6, month: 12, dayOfYear: 340, jumpNonce: 1, season: 'winter', isTimelapse: false, diurnalActivity: computeDiurnalActivity(sec, 0) } });
  const q = five(); let hits = 0, stuck = 0, where = '', near = 0;
  for (let sec = 69900; sec < 70900; sec += 0.1) {
    p.update(0.1, ctxAt(sec)); town.update(sec, info(sec)); if (Math.round(sec * 10) % 5) continue;
    columnAt(plan, sec, q);
    for (const v of town.roads.all) {
      if (v.state !== 'drive') continue; town.roads.body(v);
      for (const o of q) for (const c of v.box2 || [v.box]) { const dx = o.x - c.x, dy = o.y - c.y, al = Math.abs(dx * c.tx + dy * c.ty) - c.l, ac = Math.abs(dx * c.ty - dy * c.tx) - c.w; if (al < 6 && ac < 4) near++; if (al < -0.15 && ac < -0.15 && v.v > 0.1) { hits++; where = `${v.kind} at ${sec.toFixed(0)}: ${o.id}`; } }
      if (v.still > 300) stuck++;
    }
  }
  check('no vehicle touches them, none is stuck', hits === 0 && stuck === 0, `${near} close by, ${hits} ${where}, ${stuck}`);
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed'); process.exit(failed ? 1 : 0);
