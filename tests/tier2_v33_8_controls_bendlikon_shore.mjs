#!/usr/bin/env node
// v33.8 + v33.9 verification: Bendlikon fireworks on shore (not water/raft), single-row
// .top-hud-bar (Riddles | Time Picker / Date / Present | Cinema), no speed buttons/slider/24h timelapse,
// left weather icon dock, right season icon dock, always-bright light UI theme (no dark mode),
// and auto-fade away on idle or scrolling/interacting (both desktop & mobile).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const FONTS_DIR = path.join(DOCS_DIR, 'assets', 'fonts');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

const { LAUNCH_SITES } = await import(path.join(DOCS_DIR, 'js/living/fireworks.js'));
const { createLand, KIND } = await import(path.join(DOCS_DIR, 'js/nature/land.js'));
const nature = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'data/kilchberg_nature.json'), 'utf8'));
const land = createLand(nature);
const html = fs.readFileSync(path.join(DOCS_DIR, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(DOCS_DIR, 'styles.css'), 'utf8');
const appJs = fs.readFileSync(path.join(DOCS_DIR, 'app.js'), 'utf8');
const clockJs = fs.readFileSync(path.join(DOCS_DIR, 'js/living/clock.js'), 'utf8');
const vesselJs = fs.readFileSync(path.join(DOCS_DIR, 'js/sim/vessel_sim.js'), 'utf8');

await test('Bendlikon firework launch site is on dry shore lawn with full ±21m mortar spread off water and lake reflections enabled', () => {
  const bend = LAUNCH_SITES.find((s) => s.id === 'bendlikon');
  assert.ok(bend, 'Missing bendlikon launch site');
  assert.ok(!bend.raft, 'bendlikon should not use a water raft');
  assert.equal(bend.lake, true, 'bendlikon should preserve lake reflections');
  assert.ok(![KIND.LAKE, KIND.BAY].includes(land.kindAt(bend.x, bend.y)), `bendlikon kind=${land.kindAt(bend.x, bend.y)} is on water`);
  assert.ok(Math.abs(land.zAt(bend.x, bend.y) - bend.z) < 2.0, `bendlikon z mismatch: ${land.zAt(bend.x, bend.y)} vs ${bend.z}`);
  for (let aside = -21; aside <= 21; aside += 3) {
    const mx = bend.x + aside * 0.2079;
    const my = bend.y + aside * 0.9781;
    assert.ok(![KIND.LAKE, KIND.BAY].includes(land.kindAt(mx, my)), `mortar offset ${aside}m lands on water at (${mx.toFixed(1)}, ${my.toFixed(1)})`);
  }
  const fwSrc = fs.readFileSync(path.join(DOCS_DIR, 'js/living/fireworks.js'), 'utf8');
  assert.equal(/\braft\b/i.test(fwSrc), false, 'fireworks.js should have no remaining raft references');
});

await test('Single-row .top-hud-bar wraps Riddles, Time/Date/Present bar, and Cinema (no speed buttons or slider)', () => {
  assert.match(html, /<div class="top-hud-bar">[\s\S]*?id="btn-album"[\s\S]*?id="kilchberg-clock"[\s\S]*?id="btn-cinema"[\s\S]*?<\/div>/, 'Expected single-row .top-hud-bar wrapping all 3 top controls');
  const m = /<div id="kilchberg-clock"[^>]*>([\s\S]*?)<\/div>\s*<div class="cinema-top-row">/.exec(html);
  assert.ok(m, 'Missing #kilchberg-clock before .cinema-top-row');
  const block = m[1];
  for (const needle of [
    'id="btn-time-prev"',
    'id="btn-time-picker"',
    'id="clock-time"',
    'id="btn-time-next"',
    'id="clock-date"',
    'id="btn-clock-live"',
    'id="clock-time-popover"',
    'id="clock-time-input"',
    'data-time-step="-60"',
    'data-time-step="60"',
  ]) {
    assert.ok(block.includes(needle), `Missing ${needle} inside #kilchberg-clock`);
  }
  assert.equal((block.match(/data-time-hour="/g) || []).length, 24, 'Expected 24 hour buttons (00..23)');
  assert.equal((block.match(/data-time-min="/g) || []).length, 4, 'Expected 4 minute buttons (:00/:15/:30/:45)');

  for (const forbidden of [
    'id="clock-scrub"',
    'data-clock-speed=',
    'id="clock-speed-badge"',
    'id="clock-pill-toggle"',
    'id="clock-scrub-panel"',
    'id="btn-timelapse"',
    'id="timelapse-hud"',
    'id="timelapse-prep-overlay"',
  ]) {
    assert.equal(html.includes(forbidden), false, `Removed control still present in index.html: ${forbidden}`);
  }
});

await test('24-hour timelapse is completely removed from modules, app.js, clock.js, vessel_sim.js, and styles.css', () => {
  assert.equal(fs.existsSync(path.join(DOCS_DIR, 'js/ui/timelapse_director.js')), false, 'timelapse_director.js should be deleted');
  assert.equal(fs.existsSync(path.join(DOCS_DIR, 'js/ui/timelapse_postcard.js')), false, 'timelapse_postcard.js should be deleted');
  for (const [label, src] of [
    ['app.js', appJs],
    ['clock.js', clockJs],
    ['vessel_sim.js', vesselJs],
    ['styles.css', css],
  ]) {
    assert.equal(/timelapse/i.test(src), false, `Unexpected timelapse reference in ${label}`);
    assert.equal(/clock-scrub/.test(src), false, `Unexpected clock-scrub reference in ${label}`);
  }
});

await test('Left #weather-dock has 6 SVG icon buttons and right #season-dock has 5 SVG icon buttons', () => {
  const wm = /<div id="weather-dock"[^>]*>([\s\S]*?)<\/div>\s*<div id="season-dock"/.exec(html);
  assert.ok(wm, 'Missing #weather-dock');
  for (const k of ['live', 'sunny', 'cloudy', 'rain', 'snow', 'fog']) {
    assert.ok(wm[1].includes(`data-weather-override="${k}"`), `Missing weather icon "${k}"`);
  }
  assert.equal((wm[1].match(/<svg /g) || []).length, 6, 'Expected 6 weather SVG icons');

  const sm = /<div id="season-dock"[^>]*>([\s\S]*?)<\/div>\s*<div class="data-attribution/.exec(html);
  assert.ok(sm, 'Missing #season-dock');
  for (const k of ['auto', 'spring', 'summer', 'autumn', 'winter']) {
    assert.ok(sm[1].includes(`data-season-override="${k}"`), `Missing season icon "${k}"`);
  }
  assert.equal((sm[1].match(/<svg /g) || []).length, 5, 'Expected 5 season SVG icons');
});

await test('Always-bright light theme across HTML/CSS and self-hosted 300/400 WOFF2 fonts', () => {
  for (const fname of [
    'ibm-plex-mono-300-latin.woff2',
    'ibm-plex-mono-300-latin-ext.woff2',
    'space-grotesk-300-latin.woff2',
    'space-grotesk-300-latin-ext.woff2',
    'space-grotesk-400-latin.woff2',
    'space-grotesk-400-latin-ext.woff2',
  ]) {
    const buf = fs.readFileSync(path.join(FONTS_DIR, fname));
    assert.equal(buf.readUInt32BE(0), 0x774f4632, `${fname} invalid wOF2 magic`);
  }
  assert.match(html, /<meta name="color-scheme" content="light"\s*\/>/);
  assert.equal(/color-scheme:\s*dark/i.test(html), false, 'index.html should not declare dark color-scheme');
  assert.equal(/color-scheme:\s*dark/i.test(css), false, 'styles.css should not declare dark color-scheme');
  assert.match(css, /:root\s*\{[\s\S]*?color-scheme:\s*light;/);
  assert.match(css, /--text-primary:\s*#06101f;/);
  assert.match(css, /--hud-glass:\s*linear-gradient\(/);
  assert.match(css, /--hud-blur:\s*blur\(5\.5px\)\s+saturate\(155%\)\s+contrast\(1\.10\)\s+brightness\(1\.08\);/);
  assert.match(css, /\.kilchberg-clock\s*\{[\s\S]*?font-weight:\s*300;/);
  assert.match(css, /\.data-attribution\s*\{[\s\S]*?font-weight:\s*300;/);
  assert.match(css, /\.data-attribution a\s*\{[\s\S]*?color:\s*#0f172a;/);
});

await test('Controls fade progressively (1.0 -> 0.88 -> 0.50 idle, >= 0.28 scrolling, never 0) and use borderless optical glass', () => {
  assert.match(css, /body\.chrome-idle:not\(\.popover-open\):not\(\.card-open\):not\(\.attr-open\)\s*\.chrome-auto\s*\{\s*opacity:\s*var\(--chrome-opacity,\s*0\.5\);/);
  assert.equal(/chrome-interacting[^{]*\{\s*opacity:\s*0;/.test(css), false, 'Controls must never fade to opacity 0 while interacting');
  assert.equal(/coarsePointerQuery/.test(appJs), false, 'Mobile/touch devices should also fade controls when idle');
  assert.match(appJs, /function noteMapInteraction\(amount = 0\.08\)/);
  assert.match(appJs, /CHROME_IDLE_OPACITY = 0\.5/);
  assert.match(appJs, /CHROME_MIN_OPACITY = 0\.28/);
  assert.match(css, /\.kilchberg-clock\s*\{[\s\S]*?border:\s*0;/);
  assert.match(css, /\.side-icon-dock\s*\{[\s\S]*?border:\s*0;/);
  assert.match(css, /\.zoom-dock\s*\{[\s\S]*?border:\s*0;/);
});

console.log(`\nALL ${passed}/${passed} v33.8/v33.9 checks PASSED`);
