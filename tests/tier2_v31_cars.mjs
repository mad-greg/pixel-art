#!/usr/bin/env node
/**
 * Cars: in every colour and every light the windows stand out from the paint, and all shapes are on the road.
 *
 *   node tests/tier2_v31_cars.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const { carOf, glassContrast } = await import(path.join(DOCS, 'js/render/wheels.js' + VER));
let failed = 0; const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
for (const mode of ['day', 'sunset', 'night']) { const all = glassContrast(mode); check(`windows can be seen in every car, ${mode}`, all.length >= 20 && Math.min(...all) > 55, `least ${Math.min(...all).toFixed(0)}`); }
const count = {}; for (let i = 0; i < 6000; i++) { const [kind, v] = carOf(i); const k = kind === 'car' ? v[0] : kind; count[k] = (count[k] || 0) + 1; }
check('six shapes of cars and the vans', ['city', 'hatch', 'sedan', 'estate', 'suv', 'mpv', 'van'].every((k) => count[k] > 150), JSON.stringify(count));
check('the same number is always the same car', JSON.stringify(carOf(1234)) === JSON.stringify(carOf(1234)));
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED'); process.exit(failed ? 1 : 0);
