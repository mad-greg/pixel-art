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

await test('Top corners hold only Riddles and Cinema while #bottom-dock holds time, date, Present, weather, season, zoom & sound', () => {
  const topM = /<div class="top-hud-bar">([\s\S]*?)<\/div>\s*<div class="bottom-chrome-stack">/.exec(html);
  assert.ok(topM, 'Missing .top-hud-bar before .bottom-chrome-stack');
  assert.ok(topM[1].includes('id="btn-album"'), 'Missing #btn-album in .top-hud-bar');
  assert.ok(topM[1].includes('id="btn-cinema"'), 'Missing #btn-cinema in .top-hud-bar');
  assert.equal(topM[1].includes('id="kilchberg-clock"'), false, '#kilchberg-clock should live inside #bottom-dock, not .top-hud-bar');

  const dockM = /<div id="bottom-dock"[^>]*>([\s\S]*?)<\/div>\s*<button id="bottom-dock-handle"/.exec(html);
  assert.ok(dockM, 'Missing #bottom-dock before #bottom-dock-handle');
  const dockBlock = dockM[1];
  assert.equal(dockBlock.includes('id="btn-album"'), false, '#btn-album must be outside #bottom-dock');
  assert.equal(dockBlock.includes('id="btn-cinema"'), false, '#btn-cinema must be outside #bottom-dock');

  for (const needle of [
    'id="kilchberg-clock"',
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
    'id="btn-dock-collapse"',
    'id="weather-dock"',
    'id="season-dock"',
    'class="zoom-dock"',
    'id="btn-toggle-sound"',
  ]) {
    assert.ok(dockBlock.includes(needle), `Missing ${needle} inside #bottom-dock`);
  }
  assert.equal((dockBlock.match(/data-time-hour="/g) || []).length, 24, 'Expected 24 hour buttons (00..23)');
  assert.equal((dockBlock.match(/data-time-min="/g) || []).length, 4, 'Expected 4 minute buttons (:00/:15/:30/:45)');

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

await test('#weather-dock has 6 SVG icon buttons and #season-dock has 5 SVG icon buttons inside #bottom-dock', () => {
  const wm = /<div id="weather-dock"[^>]*>([\s\S]*?)<\/div>\s*<div id="season-dock"/.exec(html);
  assert.ok(wm, 'Missing #weather-dock');
  for (const k of ['live', 'sunny', 'cloudy', 'rain', 'snow', 'fog']) {
    assert.ok(wm[1].includes(`data-weather-override="${k}"`), `Missing weather icon "${k}"`);
  }
  assert.equal((wm[1].match(/<svg /g) || []).length, 6, 'Expected 6 weather SVG icons');

  const sm = /<div id="season-dock"[^>]*>([\s\S]*?)<\/div>\s*<\/div>\s*<div class="dock-row dock-row-zoom">/.exec(html);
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
  assert.match(css, /--text-primary:\s*#071426;/);
  assert.match(css, /--hud-glass:\s*linear-gradient\(/);
  assert.match(css, /--hud-blur:\s*blur\(22px\)\s+saturate\(190%\)\s+brightness\(1\.07\);/);
  assert.match(css, /\.bottom-dock\s*\{[\s\S]*?border:\s*0;/);
  assert.match(css, /\.data-attribution a\s*\{[\s\S]*?color:\s*var\(--text-primary\);/);
});

await test('On-demand collapsible controls stay at opacity 1 (no auto-fade on idle or scroll) and remain borderless', () => {
  assert.equal(/chrome-interacting[^{]*\{\s*opacity:\s*0;/.test(css), false, 'Controls must never fade to opacity 0 while interacting');
  assert.equal(/CHROME_IDLE_OPACITY/.test(appJs), false, 'Idle opacity auto-fade should be replaced by on-demand collapse');
  assert.match(appJs, /setProperty\('--chrome-opacity',\s*'1'\)/);
  assert.match(appJs, /function setDockCollapsed\(collapsed\)/);
  assert.match(css, /\.kilchberg-clock\s*\{[\s\S]*?border:\s*0;/);
  assert.match(css, /\.bottom-dock\s*\{[\s\S]*?border:\s*0;/);
  assert.match(css, /\.bottom-dock-handle\s*\{[\s\S]*?border:\s*0;/);
  assert.match(css, /\.zoom-dock\s*\{[\s\S]*?border:\s*0;/);
});

console.log(`\nALL ${passed}/${passed} v33.8/v33.9 checks PASSED`);
