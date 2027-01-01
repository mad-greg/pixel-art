#!/usr/bin/env node
// v33.10 verification: world-space cloud/weather beyond-map envelope (veil.js + weather.js),
// progressive control fading (1.0 -> 0.88 -> 0.50 idle, >= 0.28 scrolling, never 0),
// borderless translucent optical glass UI, and standing guardrails.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

const { mapEnvelopeAt } = await import(path.join(DOCS_DIR, 'js/render/veil.js?v=33.12'));
const css = fs.readFileSync(path.join(DOCS_DIR, 'styles.css'), 'utf8');
const html = fs.readFileSync(path.join(DOCS_DIR, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(DOCS_DIR, 'app.js'), 'utf8');
const weatherJs = fs.readFileSync(path.join(DOCS_DIR, 'js/living/plugins/weather.js'), 'utf8');

function walkJs(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkJs(full));
    else if (ent.name.endsWith('.js') || ent.name.endsWith('.mjs')) out.push(full);
  }
  return out;
}

await test('mapEnvelopeAt is 1.0 across Kilchberg interior landmarks', () => {
  const landmarks = [
    ['Bahnhof', 0.51963, 0.50775],
    ['Church', 0.29235, 0.31521],
    ['Lindt', 0.37868, 0.65443],
    ['Bendlikon', 0.58429, 0.57931],
    ['Sanatorium', 0.66085, 0.29281],
  ];
  for (const [name, u, v] of landmarks) {
    const val = mapEnvelopeAt(u, v);
    assert.ok(val >= 0.99, `${name} (${u}, ${v}) expected >= 0.99, got ${val}`);
  }
});

await test('mapEnvelopeAt decreases smoothly across the fade-to-black collar and hits 0 beyond the map', () => {
  const samplesN = [0.05, -0.02, -0.10, -0.18, -0.35].map((v) => mapEnvelopeAt(0.50, v));
  assert.ok(samplesN[0] >= 0.95, `North inner edge expected >=0.95, got ${samplesN[0]}`);
  for (let i = 1; i < samplesN.length; i++) {
    assert.ok(samplesN[i] <= samplesN[i - 1] + 1e-6, `North collar not monotonic: ${samplesN}`);
  }
  assert.ok(samplesN[2] < samplesN[0] && samplesN[2] > 0.05, `Mid north collar should taper smoothly: ${samplesN}`);
  assert.equal(samplesN[4], 0, `Far north void v=-0.35 expected 0, got ${samplesN[4]}`);

  for (const [label, u, v] of [
    ['far north', 0.5, -0.35],
    ['far south', 0.5, 1.30],
    ['far west', -0.30, 0.5],
    ['far east', 1.32, 0.5],
    ['NW corner', 0.0, 0.0],
    ['SE corner', 1.0, 1.0],
    ['outside LUT', 0.5, -1.5],
  ]) {
    const val = mapEnvelopeAt(u, v);
    assert.equal(val, 0, `${label} (${u}, ${v}) expected 0, got ${val}`);
  }
});

await test('weather.js respects no-gradient / no-Math.random guardrails and uses mapEnvelopeAt + applyMapEnvelope', () => {
  assert.equal(/create(Radial|Linear)Gradient/.test(weatherJs), false, 'weather.js must not call createRadialGradient/createLinearGradient');
  assert.ok(weatherJs.includes('applyMapEnvelope('), 'weather.js should mask haze/tints with applyMapEnvelope');
  assert.ok(weatherJs.includes('mapEnvelopeAt('), 'weather.js should taper rain/snow with mapEnvelopeAt');

  const hits = [];
  for (const fp of walkJs(DOCS_DIR)) {
    const raw = fs.readFileSync(fp, 'utf8');
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    if (/\bMath\.random\s*\(/.test(code)) hits.push(path.relative(DOCS_DIR, fp));
  }
  assert.deepEqual(hits, [], `Math.random() found in: ${hits.join(', ')}`);
});

await test('CSS defines semi-transparent thick ice/glass, line-art egg icon, light album typography, and swapped bottom panes', () => {
  assert.match(css, /:root\s*\{[\s\S]*?color-scheme:\s*light;/);
  assert.match(html, /<meta name="color-scheme" content="light"\s*\/>/);
  assert.match(css, /--hud-blur:\s*blur\(5\.5px\)\s+saturate\(155%\)\s+contrast\(1\.10\)\s+brightness\(1\.08\);/);
  assert.match(css, /html\.has-svg-backdrop\s*\{[\s\S]*?url\(#ice-glass-pill\)[\s\S]*?url\(#ice-glass-sheet\)/);
  assert.equal(/blur\(2[0-9]px\)|contrast\(0\.86\)/.test(css), false, 'Muddy high blur or low contrast should be removed');
  assert.match(html, /id="ice-glass-pill"[\s\S]*?<feDisplacementMap/);
  assert.match(html, /id="ice-glass-sheet"[\s\S]*?<feDisplacementMap/);
  assert.equal(/rgba\(246,\s*244,\s*238,\s*0\.84\)/.test(html), false, 'Opaque beige boot curtain should be removed');
  const glassLine = /--hud-glass:\s*linear-gradient\(([^;]+)\);/.exec(css);
  const sheetLine = /--hud-glass-sheet:\s*linear-gradient\(([^;]+)\);/.exec(css);
  assert.ok(glassLine && sheetLine, 'Missing --hud-glass or --hud-glass-sheet');
  const glassAlphas = [...glassLine[1].matchAll(/rgba\([^)]+,\s*([0-9.]+)\)/g)].map((m) => Number(m[1]));
  assert.ok(glassAlphas.some((a) => a <= 0.12) && glassAlphas.every((a) => a <= 0.40), `--hud-glass should be clear ice (<=0.12 core, <=0.40 rim), got ${glassAlphas}`);
  const sheetAlphas = [...sheetLine[1].matchAll(/rgba\([^)]+,\s*([0-9.]+)\)/g)].map((m) => Number(m[1]));
  assert.ok(sheetAlphas.some((a) => a <= 0.16) && sheetAlphas.every((a) => a <= 0.48), `--hud-glass-sheet should be clear ice, got ${sheetAlphas}`);
  for (const sel of [
    '.brand-badge',
    '.kilchberg-clock',
    '.clock-step-btn',
    '.clock-time-btn',
    '.clock-date-wrap',
    '.clock-live-btn',
    '.clock-time-popover',
    '.time-step-pill',
    '.clock-time-direct',
    '.time-min-btn',
    '.time-hour-btn',
    '.cinema-pill-btn',
    '.side-icon-dock',
    '.side-icon-btn',
    '.data-attribution',
    '.zoom-dock',
    '.dock-btn',
    '.exit-cinema-btn',
    '.toast',
    '.life-card',
    '.lc-btn',
    '.lc-act',
  ]) {
    const re = new RegExp(`\\${sel}\\s*\\{[^}]*border:\\s*0;`);
    assert.match(css, re, `${sel} should have border: 0`);
  }
  assert.match(html, /\.boot-card\s*\{[^}]*border:\s*0;/);
  assert.match(html, /class="album-icon" viewBox="0 0 20 20"[^>]*fill="none" stroke="currentColor"/);
  assert.match(css, /\.zoom-dock\s*\{[^}]*left:\s*14px;[^}]*right:\s*auto;/);
  assert.match(css, /\.data-attribution\s*\{[^}]*right:\s*14px;[^}]*left:\s*auto;/);
  assert.match(css, /\.lc-name h2\s*\{[^}]*font-weight:\s*400;/);
  assert.match(css, /\.lc-riddle\s*\{[^}]*font-weight:\s*400;/);
  assert.match(css, /\.brand-count\s*\{[^}]*IBM Plex Mono[^}]*font-weight:\s*400;/);
  assert.match(appJs, /CHROME_SOFT_OPACITY = 0\.88/);
  assert.match(appJs, /CHROME_IDLE_OPACITY = 0\.5/);
  assert.match(appJs, /CHROME_MIN_OPACITY = 0\.28/);
  assert.equal(/pointerdown.*swallow/s.test(appJs), false, 'Touch click-swallowing capture handler should be removed');
});

await test('boats.js paintShip is untouched (only ?v= import bumps allowed)', () => {
  const diff = execSync('git diff -U0 docs/js/render/boats.js', { cwd: REPO_ROOT, encoding: 'utf8' });
  const nonMeta = diff
    .split('\n')
    .filter((l) => (l.startsWith('+') || l.startsWith('-')) && !l.startsWith('+++') && !l.startsWith('---'));
  for (const line of nonMeta) {
    assert.match(line, /\?v=33\.\d+'/, `Unexpected boats.js modification: ${line}`);
  }
});

console.log(`\nALL ${passed}/${passed} v33.10 checks PASSED`);
