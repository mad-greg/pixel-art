#!/usr/bin/env node
/**
 * The Seebad Kilchberg, without a browser: everything lies where the aerial photos show it, nobody walks through the tower, and it is full on a hot
 * Saturday and empty in winter.
 *
 *   node tests/tier2_v26_seebad.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs'), load = (f) => import(path.join(DOCS, 'js', f));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const D = await load(`sim/seebad_day.js${VER}`), { createSeebadPlugin } = await load(`living/plugins/seebad.js${VER}`), { HARBOUR_BOATS } = await load(`sim/harbour_boats.js${VER}`);
const { SWIMMERS, GATE, swimmerAt } = await load(`sim/lake_crossing.js${VER}`), { unproject } = await load(`town/net.js${VER}`);
let failed = 0;
const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const gap = (a, b) => Math.hypot(a.e - b.e, a.n - b.n), TOWER = { e: 353.6, n: 465.6 };
const clock = (month, dayOfMonth, dayOfWeek, h) => ({ clockMode: 'live', year: 2027, month, dayOfMonth, dayOfWeek, zurichSecOfDay: h * 3600 }), hot = { condition: 'sunny', temperatureC: 27, precipitation: 0, windKmh: 6 };

console.log('places');
check('two rafts and the octopus lie apart from each other and from the tower', gap(...D.RAFTS) > 30 && gap(D.OCTOPUS, D.RAFTS[1]) > 9 && [...D.RAFTS, D.OCTOPUS].every((q) => gap(q, TOWER) > 12));
check('no harbour boat lies on a raft or on the octopus', [...D.RAFTS, D.OCTOPUS].every((q) => { const p = D.at(q.e, q.n); return HARBOUR_BOATS.every((b) => Math.hypot((b[0] - p.u) * 27971 * 0.11, (b[1] - p.v) * 12293 * 0.22) > 7); }));
check('people on towels keep apart', D.RESTING.every((a, i) => D.RESTING.every((b, j) => j <= i || gap(a, b) > 1.9)), D.RESTING.length);

console.log('jumps');
{
  let far = 0, wet = true, a = D.diverAt(0, 0), entries = 0, was = null;
  for (let t = 0; t < 46; t += 0.05) {
    const b = D.diverAt(0, t + 0.05), c = D.diverAt(1, t); if (b.stage !== 'jumps' && a.stage !== 'jumps') far = Math.max(far, Math.hypot(b.e - a.e, b.n - a.n, b.z - a.z)); if ((a.stage === 'under' || a.stage === 'swims') && Math.abs(a.z - D.WATER) > 1e-6) wet = false; a = b;
    if (was === 'jumps' && c.stage === 'under') entries++; was = c.stage;
  }
  check('a diver moves without a leap', far < 0.35, far.toFixed(2)); check('swims at the level of the lake', wet); check('jumps once in 23 seconds', entries === 2, entries);
  const dive = (t) => D.diverAt(0, t).stage === 'under' && D.diverAt(0, t - 0.1).stage === 'jumps'; let at = -1; for (let t = 0; t < 23; t += 0.02) if (dive(t)) { at = (t / 11.5) % 1; break; } check('the splash is heard when it is seen', Math.abs(at - 0.56) < 0.012, at.toFixed(3));
  let hop = 0, o = D.hopperAt(0); for (let t = 0; t < 23; t += 0.05) { const q = D.hopperAt(t + 0.05); if (q.stage === o.stage && q.stage !== 'jumps') hop = Math.max(hop, Math.hypot(q.e - o.e, q.n - o.n)); o = q; } check('the third one takes the low board without a leap', hop < 0.35, hop.toFixed(2));
  let slide = 0; o = D.sliderAt(2); for (let t = 2; t < 5; t += 0.05) { const q = D.sliderAt(t + 0.05); slide = Math.max(slide, q.z - o.z); o = q; } check('the slide only goes down', slide <= 0);
}

console.log('the day');
check('full on a hot Saturday afternoon', D.busy(clock(7, 17, 6, 15), hot, 2) > 0.85, D.busy(clock(7, 17, 6, 15), hot, 2).toFixed(2));
check('fewer on a Tuesday, fewer in the morning', D.busy(clock(7, 13, 2, 15), hot, 2) < D.busy(clock(7, 17, 6, 15), hot, 2) && D.busy(clock(7, 17, 6, 10), hot, 2) < 0.3);
check('shut at night and in winter', !D.isOpen(clock(7, 17, 6, 22)) && !D.isOpen(clock(7, 17, 6, 8)) && !D.isSeason(clock(1, 10, 0, 14)) && !D.isSeason(clock(9, 30, 4, 14)));
{
  const p = createSeebadPlugin(), ctx = (c, w = hot) => ({ clock: c, weather: w, mode: 'day', tSec: 5 }); p.update(0.1, ctx(clock(7, 17, 6, 15))); const sat = p.getLivingCounts(); p.update(0.1, ctx(clock(1, 10, 0, 14), { condition: 'sunny', temperatureC: 2 })); const jan = p.getLivingCounts();
  check('swimmers in July, none in January', sat.seebadSwimmers > 8 && sat.seebadDivers === 1 && jan.seebadSwimmers === 0 && jan.seebadDivers === 0, JSON.stringify([sat, jan]));
}

console.log('the Seeüberquerung');
{
  const place = (x, y) => { const o = {}; unproject(x / (27971 * 0.11), y / (12293 * 0.22), D.WATER, o); return { e: o.x - 220, n: o.y + 890 }; }; let near = 99;
  for (const p of SWIMMERS) for (let s = p.end - 200; s < p.end - 5; s++) { const q = swimmerAt(p, s); if (q) near = Math.min(near, gap(place(q.x, q.y), TOWER)); }
  check('everybody swims past the tower', near > 5.5, near.toFixed(1)); check('the two buoys stand clear of the tower', GATE.every((g) => gap(place(...g), TOWER) > 7));
}
console.log(failed ? `${failed} FAILED` : 'all ok'); process.exit(failed ? 1 : 0);
