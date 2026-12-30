#!/usr/bin/env node
/**
 * The windows at night: the list fits the picture, lights go on and off all evening, few are lit in the small hours, nothing jumps at midnight.
 *
 *   node tests/tier2_v30_windows.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0], load = (f) => import(path.join(DOCS, 'js', f + VER));
let failed = 0; const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(DOCS, 'data/kilchberg_lights.json'), 'utf8')) });
const { roomLight, shareLit } = await load('living/plugins/night_lights.js'), { townLights } = await load('living/town_lights.js');
townLights(); await new Promise((r) => setTimeout(r, 300)); const L = townLights(), N = L.rooms.length;

const lit = L.windows.filter((w) => w[6] > 0).length, evening = L.windows.filter((w) => w[6] === 2).length;
check('the list has both lit and dark windows', lit > 5000 && L.windows.length - lit > 5000, `${lit} lit, ${L.windows.length - lit} dark`);
check('fewer are lit in the evening picture', evening > 0.25 * lit && evening < 0.65 * lit, evening);
check('every pane belongs to a room', L.room.every((r) => r >= 0) && L.rooms.length < L.windows.length, `${N} rooms`);

/** Share of the rooms that is lit, and how many change in a minute out of a hundred. */
function look(from, sec, asleep) { let was = null, sum = 0, n = 0, changes = 0; for (let s = from; s < from + sec; s++) { const now = L.rooms.map((q, i) => roomLight(q, i, s, asleep) > 0.5); now.forEach((v, i) => { sum += v; if (was && v !== was[i]) changes++; }); was = now; n++; } return { share: sum / n / N, rate: ((changes / N) * 100 * 60) / sec }; }
const up = look(75600, 300, false), down = look(7200, 300, true);
check('about half of the rooms are lit while people are up', up.share > 0.42 && up.share < 0.62, up.share.toFixed(2));
check('of a hundred rooms, 5 to 20 change in a minute', up.rate > 5 && up.rate < 20, up.rate.toFixed(1));
check('at night somebody gets up now and then', down.share > 0.005 && down.share < 0.06 && down.rate > 1, `${(down.share * 100).toFixed(1)} %, ${down.rate.toFixed(1)}`);
let jumps = 0; L.rooms.forEach((q, i) => { for (const a of [false, true]) if (Math.abs(roomLight(q, i, 86399.99, a) - roomLight(q, i, 0, a)) > 0.1) jumps++; });
check('nothing jumps at midnight', jumps === 0, jumps);
check('late at night most people sleep', shareLit(3) < 0.1 && shareLit(21) > 0.9, `${shareLit(3).toFixed(2)}, ${shareLit(21).toFixed(2)}`);
check('people stay up longer on Friday and Saturday', shareLit(23.5, 5) > shareLit(23.5, 2) + 0.15);
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED'); process.exit(failed ? 1 : 0);
