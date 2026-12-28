#!/usr/bin/env node
/**
 * The sledding on the hill beside the Tannenweg: only in snow and by day, nobody jumps, nobody goes faster than children do, nobody rides into another one.
 *
 *   node tests/tier2_v23_sledding.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'js');
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'living/plugins/index.js'), 'utf8'))[0];
const { CHILDREN, childAt, onHill, createSleddingPlugin } = await import(path.join(DOCS, `living/plugins/sledding.js${VER}`));
let bad = 0; const check = (ok, what) => { console.log(`${ok ? '[PASS]' : '[FAIL]'} ${what}`); if (!ok) bad++; };

const top = onHill(0, 0.4), end = onHill(1, 0.4), drop = top.z - end.z, long = Math.hypot(end.x - top.x, end.y - top.y);
check(drop > 14 && drop < 20 && long > 75 && long < 90, `the hill: ${long.toFixed(0)} m long, ${drop.toFixed(1)} m down`);
// the Tannenweg, metres east and north, from the data of the town
const T = JSON.parse(fs.readFileSync(path.join(DOCS, '../data/kilchberg_town.json'), 'utf8')), no = T.streets.indexOf('Tannenweg'), road = [];
for (const r of T.roads) if (r[6] === no) { let x = 0, y = 0; for (let i = 0; i < r[7].length; i += 3) { x += r[7][i]; y += r[7][i + 1]; road.push([x * T.unit, y * T.unit]); } }
const toRoad = (p) => { let d = 1e9; for (let i = 1; i < road.length; i++) { const [a, b] = [road[i - 1], road[i]], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / (dx * dx + dy * dy || 1))); d = Math.min(d, Math.hypot(p.x - a[0] - dx * t, p.y - a[1] - dy * t)); } return d; };

let fastest = 0, walk = 0, closest = 1e9, street = 1e9, far = 0, jump = 0; const riding = new Set();
let old = null;
for (let t = 0; t < 220; t += 0.1) {
  const all = CHILDREN.map((c) => { const o = childAt(c, t, {}); return { ...o, ...onHill(o.f, o.w) }; });
  all.forEach((a, i) => {
    const d = toRoad(a); street = Math.min(street, d); far = Math.max(far, d);
    if (old) { const v = Math.hypot(a.x - old[i].x, a.y - old[i].y) / 0.1; jump = Math.max(jump, v); if (a.does === 'ride' && old[i].does === 'ride') { fastest = Math.max(fastest, v); riding.add(i); } if (a.does === 'climb' && old[i].does === 'climb') walk = Math.max(walk, v); }
    if (a.does === 'ride' && a.v > 1) for (let j = 0; j < all.length; j++) if (j !== i) closest = Math.min(closest, Math.hypot(a.x - all[j].x, a.y - all[j].y));
  });
  old = all;
}
check(riding.size === CHILDREN.length, `all ${riding.size} children ride`);
check(fastest > 5 && fastest < 9, `fastest sledge ${(fastest * 3.6).toFixed(0)} km/h`);
check(walk < 2, `on foot at most ${walk.toFixed(2)} m/s`);
check(jump < 9, `nobody jumps (${jump.toFixed(1)} m/s at most)`);
check(closest > 1.2, `a riding sledge comes no closer to anybody than ${closest.toFixed(1)} m`);
check(street > 5 && far < 50, `beside the Tannenweg: ${street.toFixed(0)} to ${far.toFixed(0)} m from it`);

const plugin = createSleddingPlugin(), ctx = (condition, snowCover, hour) => ({ tSec: 10, weather: { condition, snowCover }, clock: { zurichSecOfDay: hour * 3600 } });
const runs = (...a) => { plugin.update(0, ctx(...a)); return plugin.getLivingCounts().sledges; };
check(runs('snow', 1, 13) === 15 && runs('sunny', 0.6, 13) === 15, 'they come when it snows or snow lies');
check(runs('sunny', 0, 13) === 0 && runs('snow', 1, 8) === 0 && runs('snow', 1, 17.5) === 0, 'not without snow, not early, not after 17:00');
let least = 9, most = 0; for (let t = 0; t < 200; t += 0.1) { plugin.update(0.1, { ...ctx('snow', 1, 13), tSec: t, clock: { zurichSecOfDay: 13 * 3600 + t } }); const s = plugin.getAudioSignals(); if (t < 5) continue; if (s.length !== 1 || s[0].sound !== 'children' || !Number.isFinite(s[0].u + s[0].z)) { most = 99; break; } least = Math.min(least, s[0].level); most = Math.max(most, s[0].level); }
check(least >= 0.35 && most > 0.6 && most <= 1, `the children are heard all together, louder while many ride (${least.toFixed(2)} to ${most.toFixed(2)})`);
runs('sunny', 0, 13); check(plugin.getAudioSignals().length === 0, 'and silent when nobody is there');
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
