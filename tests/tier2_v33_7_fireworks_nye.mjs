#!/usr/bin/env node
// v33.7 regression test: New Year & 1. August fireworks, snowmen, snowball fights, Thomas Mann
// across overview (useDetail=false) and detail (useDetail=true) zooms with zero LivingEngine errors.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');

const makeCtx = () => new Proxy({ canvas: { width: 1280, height: 720 } }, {
  get(t, p) {
    if (p in t) return t[p];
    if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => ({ addColorStop() {} });
    if (p === 'createImageData' || p === 'getImageData') return () => ({ data: new Uint8ClampedArray(16) });
    if (p === 'measureText') return () => ({ width: 20 });
    return () => {};
  },
  set(t, p, v) { t[p] = v; return true; },
});
globalThis.document = { createElement: () => ({ width: 64, height: 64, getContext: makeCtx }) };

const { evalEasterEggsState } = await import(path.join(DOCS_DIR, 'js/living/plugins/easter_eggs_big.js'));
const { createKilchbergLivingRuntime } = await import(path.join(DOCS_DIR, 'js/living/index.js'));

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

await test('evalEasterEggsState activates NYE fireworks strictly inside Dec 31 23:55 .. Jan 1 00:15', () => {
  const weather = { condition: 'sunny', season: 'winter', snowCover: 0 };
  const s1 = evalEasterEggsState({ clockMode: 'manual', year: 2027, month: 1, dayOfMonth: 1, hours: 0, minutes: 0, seconds: 0, zurichSecOfDay: 0, effectivePreset: 'night' }, weather);
  assert.equal(s1.fireworks.nyeActive, true);
  assert.equal(s1.fireworks.watchers, true);
  assert.ok(s1.activeList.includes('nyeFireworks'));

  const s2 = evalEasterEggsState({ clockMode: 'manual', year: 2027, month: 1, dayOfMonth: 1, hours: 0, minutes: 14, seconds: 0, zurichSecOfDay: 14 * 60, effectivePreset: 'night' }, weather);
  assert.equal(s2.fireworks.nyeActive, true);
  assert.equal(s2.fireworks.watchers, true);

  const s3 = evalEasterEggsState({ clockMode: 'manual', year: 2026, month: 12, dayOfMonth: 31, hours: 23, minutes: 56, seconds: 0, zurichSecOfDay: 23 * 3600 + 56 * 60, effectivePreset: 'night' }, weather);
  assert.equal(s3.fireworks.nyeActive, true);
  assert.equal(s3.fireworks.watchers, true);

  const s4 = evalEasterEggsState({ clockMode: 'manual', year: 2027, month: 1, dayOfMonth: 1, hours: 12, minutes: 0, seconds: 0, zurichSecOfDay: 12 * 3600, effectivePreset: 'day' }, weather);
  assert.equal(s4.fireworks.nyeActive, false);
  assert.equal(s4.fireworks.watchers, false);
});

const anim = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'data/kilchberg_animations.json'), 'utf8'));
const meta = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'data/kilchberg_interactive.json'), 'utf8'));
const worldW = anim.canvas_width || 27971;
const worldH = anim.canvas_height || 12293;

await test('Zero console.error across overview (0.08) and detail (0.55) for NYE, Aug 1, snow recess, and Thomas Mann sunset', () => {
  const rt = createKilchbergLivingRuntime();
  rt.engine.init(anim, meta, null);

  const errors = [];
  const origErr = console.error;
  console.error = (...args) => { errors.push(args.map(String).join(' ')); };
  try {
    const scenarios = [
      ['NYE 2027-01-01 00:00', { clockMode: 'manual', year: 2027, month: 1, dayOfMonth: 1, dayOfWeek: 5, hours: 0, minutes: 0, seconds: 0, zurichSecOfDay: 0, effectivePreset: 'night' }, { condition: 'sunny', season: 'winter', snowCover: 0 }, 'night'],
      ['Aug1 2026-08-01 22:00', { clockMode: 'manual', year: 2026, month: 8, dayOfMonth: 1, dayOfWeek: 6, hours: 22, minutes: 0, seconds: 0, zurichSecOfDay: 22 * 3600, effectivePreset: 'night' }, { condition: 'sunny', season: 'summer', snowCover: 0 }, 'night'],
      ['Snow recess 2027-01-14 10:00', { clockMode: 'manual', year: 2027, month: 1, dayOfMonth: 14, dayOfWeek: 4, hours: 10, minutes: 0, seconds: 0, zurichSecOfDay: 10 * 3600, effectivePreset: 'day' }, { condition: 'snow', season: 'winter', snowCover: 0.8 }, 'day'],
      ['Sunset Mann 2027-01-01 16:45', { clockMode: 'manual', year: 2027, month: 1, dayOfMonth: 1, dayOfWeek: 5, dayOfYear: 1, hours: 16, minutes: 45, seconds: 0, zurichSecOfDay: 16 * 3600 + 45 * 60, solarElevationDeg: -0.2, effectivePreset: 'sunset' }, { condition: 'sunny', season: 'winter', snowCover: 0 }, 'sunset'],
    ];
    for (const sc of [0.08, 0.55]) {
      const cam = {
        scale: sc,
        offsetX: 1280 * 0.5 - 0.5 * worldW * sc,
        offsetY: 720 * 0.5 - 0.5 * worldH * sc,
        width: 1280,
        height: 720,
        dpr: 1,
      };
      for (const [label, snap, wSnap, mode] of scenarios) {
        const before = errors.length;
        rt.engine.update(12, 0.016, mode, snap, wSnap);
        rt.engine.draw(makeCtx(), cam, worldW, worldH, 12, mode, null, snap, wSnap);
        assert.equal(errors.length, before, `Errors in ${label} @ scale=${sc}: ${errors.slice(before).join('; ')}`);
      }
    }
  } finally {
    console.error = origErr;
  }
  assert.deepEqual(errors, []);
});

await test('At 2027-01-01 00:00 (tSec=12), easter_eggs_big emits air shells, water_fx reflections, and 35 watchers', () => {
  const waterDepthMock = {
    isWaterMaskReady: () => true,
    isWaterUV: () => true,
    evalWalkerD16: () => 0,
    guardGroundWalkerD16: (_u, _v, d) => d,
    isOccUV: () => false,
    drawDepthMasked: (g, _c, _x, _y, _b, _d, _ww, _wh, fn) => fn(g),
  };
  const rt = createKilchbergLivingRuntime();
  rt.engine.init(anim, meta, waterDepthMock);
  const snap = { clockMode: 'manual', year: 2027, month: 1, dayOfMonth: 1, dayOfWeek: 5, hours: 0, minutes: 0, seconds: 0, zurichSecOfDay: 0, effectivePreset: 'night' };
  const wSnap = { condition: 'sunny', season: 'winter', snowCover: 0 };
  const sc = 0.045;
  const cam = {
    scale: sc,
    offsetX: 1280 * 0.5 - 0.5 * worldW * sc,
    offsetY: 720 * 0.5 - 0.5 * worldH * sc,
    width: 1280,
    height: 720,
    dpr: 1,
  };
  rt.engine.update(12, 0.016, 'night', snap, wSnap);
  rt.engine.draw(makeCtx(), cam, worldW, worldH, 12, 'night', null, snap, wSnap);

  const tel = rt.engine._ctx.shared.easterEggsTelemetry;
  assert.ok(tel && tel.counts.fireworkShells >= 12, `Expected >= 12 firework shells, got ${tel?.counts?.fireworkShells}`);
  assert.equal(tel.counts.fireworkWatchers, 35, `Expected 35 waterfront watchers, got ${tel.counts.fireworkWatchers}`);

  const plugin = rt.engine._pluginMap.get('easter_eggs_big');
  const drawables = plugin.getDrawables(cam, rt.engine._ctx);
  const layers = new Set(drawables.map((d) => d.layer));
  assert.ok(layers.has('air'), 'Missing air layer (exploding firework shells)');
  assert.ok(layers.has('water_fx'), 'Missing water_fx layer (Lake Zurich firework reflections)');
  assert.ok(layers.has('ground_y'), 'Missing ground_y layer (firework watchers)');
  const watcherDrawables = drawables.filter((d) => d.layer === 'ground_y');
  assert.equal(watcherDrawables.length, 35, `Expected 35 visible watchers, got ${watcherDrawables.length}`);
  console.log(`  info: shells=${tel.counts.fireworkShells}, watchers=${watcherDrawables.length}, layers=${[...layers].join(',')}`);
});

console.log(`\nALL ${passed}/${passed} v33.7 checks PASSED`);
