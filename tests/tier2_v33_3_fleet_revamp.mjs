#!/usr/bin/env node
/**
 * Kilchberg v33.3 fleet, rail, marine (except ZSG ship) & wildlife (brown cows) verification.
 *
 *   node tests/tier2_v33_3_fleet_revamp.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];

// Lightweight canvas mock so solid.js renders cleanly under Node
const makeCtx = () => new Proxy({
  globalAlpha: 1, lineWidth: 1, fillStyle: '#000', strokeStyle: '#000',
  lineJoin: 'round', lineCap: 'round', imageSmoothingEnabled: true,
}, {
  get(target, prop) {
    if (prop in target) return target[prop];
    if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop() {} });
    if (prop === 'measureText') return () => ({ width: 10 });
    if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(16) });
    return (...args) => {
      for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`Non-finite canvas arg in ${String(prop)}: ${a}`);
    };
  },
  set(target, prop, val) { target[prop] = val; return true; },
});
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => makeCtx() }),
};
globalThis.performance = globalThis.performance || { now: () => Date.now() };

const { carOf, glassContrast, vehicle } = await import(path.join(DOCS, 'js/render/wheels.js' + VER));
const { carriage } = await import(path.join(DOCS, 'js/render/rail.js' + VER));
const { arrowCar } = await import(path.join(DOCS, 'js/render/red_arrow.js' + VER));
const { boat } = await import(path.join(DOCS, 'js/render/boats.js' + VER));
const { cow, deer, sheep, fox, cat, donkey, sledge, squirrel, hedgehog } = await import(path.join(DOCS, 'js/render/animals.js' + VER));

let failed = 0;
const check = (name, ok, more = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`);
  if (!ok) failed++;
};

// 1. Car variety & contrast
const ALL_SHAPES = ['city', 'hatch', 'sedan', 'estate', 'suv', 'mpv', 'coupe', 'cabrio', 'ev', 'offroad', 'classic', 'pickup', 'taxi', 'polizei'];
const count = {};
for (let i = 0; i < 6000; i++) {
  const [kind, v] = carOf(i);
  const k = kind === 'car' ? v[0] : kind;
  count[k] = (count[k] || 0) + 1;
}
check('all 14 car shapes appear in carOf(0..5999)', ALL_SHAPES.every((k) => count[k] > 0), JSON.stringify(count));
check('all 7 legacy keys > 150', ['city', 'hatch', 'sedan', 'estate', 'suv', 'mpv', 'van'].every((k) => count[k] > 150));
for (const mode of ['day', 'sunset', 'night']) {
  const all = glassContrast(mode);
  check(`glass contrast > 55 in ${mode}`, all.length >= 24 && Math.min(...all) > 55, `n=${all.length}, min=${Math.min(...all).toFixed(1)}`);
}

// 2. Render every vehicle kind & car shape across all 3 lighting modes
for (const mode of ['day', 'sunset', 'night']) {
  let ok = true;
  for (const sh of ALL_SHAPES) {
    const s = vehicle('car', [sh, 0, ''], 16, mode, true, true);
    if (!s || !(s.canvas.width > 0) || !Number.isFinite(s.half)) ok = false;
  }
  for (const [k, v] of [['van', 'post'], ['van', 'camper'], ['lorry', 0], ['bus', 0], ['busFront', 0], ['busRear', 0], ['coach', 0], ['refuse', 0], ['plough', 0], ['sweeper', 0], ['roadster', 'driven'], ['roadster', 'closed'], ['scooter', 0]]) {
    const s = vehicle(k, v, 16, mode, true, true);
    if (!s || !(s.canvas.width > 0) || !Number.isFinite(s.half)) ok = false;
  }
  check(`all road vehicles render cleanly in ${mode}`, ok);
}

// 3. Rail carriages & Churchill Red Arrow
for (const mode of ['day', 'sunset', 'night']) {
  let ok = true;
  for (const [kind, cab] of [['re450', 1], ['re450', -1], ['dpz', 0], ['dpz', -1], ['kiss', 1], ['kiss', 0], ['kiss', -1], ['loco', 1], ['coach', 0], ['coach', -1]]) {
    const s = carriage(kind, cab, 32, mode);
    if (!s || !(s.canvas.width > 0) || !Array.isArray(s.doors) || !Number.isFinite(s.roof)) ok = false;
  }
  const a1 = arrowCar(1, 32, mode);
  const a2 = arrowCar(-1, 32, mode);
  if (!a1 || !(a1.canvas.width > 100) || !a2 || !(a2.canvas.width > 100)) ok = false;
  check(`all rail stock & Churchill render cleanly in ${mode}`, ok);
}

// 4. Marine contracts (ZSG ships preserved!)
const ship = boat('ship', 16, 'day');
const paddle = boat('paddle', 16, 'day');
const yacht = boat('yacht', 16, 'day', 0, 1);
const runabout = boat('runabout', 16, 'day');
const skiff = boat('skiff', 16, 'day');
const board = boat('board', 16, 'day', 0);
check('ZSG motor ship preserves 35×6.8 m contract', ship.half === 17.5 && ship.beam === 6.8, `${ship.half}×${ship.beam}`);
check('ZSG paddle steamer preserves 39×6.2 m contract', paddle.half === 19.5 && paddle.beam === 6.2, `${paddle.half}×${paddle.beam}`);
check('yacht/runabout/skiff/board contracts intact', !!yacht.pennant && !!runabout.flag && skiff.half === 2.5 && board.half === 1.65);

// 5. Kilchberg cows MUST be brown (Swiss Braunvieh, no white Simmental coat)
const cowParts = cow({ coat: [142, 116, 90] }).filter(Boolean);
const hasBrownBody = cowParts.some(([col]) => col[0] === 142 && col[1] === 116 && col[2] === 90);
const hasSimmentalWhite = cowParts.some(([col]) => col[0] === 244 && col[1] === 236 && col[2] === 220);
check('Kilchberg cow is Brown Swiss (Braunvieh), not spotted Simmental', hasBrownBody && !hasSimmentalWhite);
const buckParts = deer({ buck: true }).filter(Boolean);
const doeParts = deer({ buck: false }).filter(Boolean);
check('deer buck has antlers while doe stays antlerless', buckParts.length > doeParts.length, `buck=${buckParts.length}, doe=${doeParts.length}`);
check('other upgraded animals build non-empty parts', [donkey({ sacks: true }), sheep({ dark: true }), fox({}), cat({}), sledge({ coat: [200, 40, 40], trousers: [40, 60, 100], scarf: [240, 200, 40], hat: [40, 60, 100] }), squirrel({}), hedgehog()].every((p) => p.filter(Boolean).length >= 4));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
