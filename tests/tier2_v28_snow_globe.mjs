#!/usr/bin/env node
/**
 * The snow globe, without a browser: only real shaking starts it, all flakes come down again, and afterwards nothing is left of it.
 *
 *   node tests/tier2_v28_snow_globe.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0], load = (f) => import(path.join(DOCS, 'js', f + VER));
const { createShake, createSnowGlobe } = await load('ui/snow_globe.js'), { FINDS, stampSvg } = await load('ui/album.js');
let failed = 0; const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };

/** Moves the phone: `f(seconds)` gives m/s²; returns how often it counted as shaking. */
function phone(f, sec = 2, raw = false) { let n = 0; const s = createShake(() => { n++; }); for (let ms = 0; ms < sec * 1000; ms += 16) s.motion(...f(ms / 1000), ms, raw); return n; }
check('shaking to and fro starts it', phone((t) => [22 * Math.sin(t * 6.28 * 4), 3, 1]) >= 1);
check('in any direction', phone((t) => [4, 15 * Math.sin(t * 6.28 * 3.5), 15 * Math.sin(t * 6.28 * 3.5)]) >= 1);
check('also when gravity is still in the numbers', phone((t) => [22 * Math.sin(t * 6.28 * 4), 0, 9.81], 2, true) >= 1);
check('not when the phone lies there', phone(() => [0, 0, 9.81], 5, true) === 0);
check('not when one walks', phone((t) => [2 * Math.sin(t * 12), 6 * Math.sin(t * 12), 3], 10) === 0);
check('not from one bump', phone((t) => [t > 1 && t < 1.06 ? 40 : t >= 1.06 && t < 1.1 ? -30 : 0, 0, 0], 4) === 0);
check('nothing breaks without numbers', phone(() => [null, undefined, NaN]) === 0);
/** Drags the map: list of [x, ms]. */
function drag(list) { let n = 0; const s = createShake(() => { n++; }); s.press(list[0][0]); for (const [x, ms] of list) s.drag(x, ms); s.release(); s.drag(999, 9999); return n; }
const zigzag = (wide, ms, times) => { const l = []; for (let i = 0; i < times; i++) for (let k = 0; k < 10; k++) l.push([200 + (i % 2 ? 1 - k / 10 : k / 10) * wide, i * ms + (k * ms) / 10]); return l; };
check('dragging the map quickly left and right starts it', drag(zigzag(160, 150, 8)) >= 1);
check('not a slow look around', drag(zigzag(200, 700, 8)) === 0); check('not a trembling finger', drag(zigzag(12, 80, 20)) === 0); check('not one long drag', drag(zigzag(600, 300, 1)) === 0);

const view = { ox: 0, oy: 0, k: 1, w: 412, h: 800 }, globe = createSnowGlobe(), pen = { canvas: { width: 824, height: 1600 }, bad: 0, n: 0, save() {}, restore() {}, drawImage() {}, fillRect(...a) { this.n++; if (!a.every(Number.isFinite)) this.bad++; } };
check('without shaking it does nothing', (globe.step(1, view), globe.draw(pen, 2, 'day'), !globe.running() && globe.cover() === 0 && globe.wobble() === '' && pen.n === 0));
const run = (sec, seen = () => {}) => { for (let i = 0; i < sec * 60; i++) { globe.step(1 / 60, view, (x) => x < 100); if (i % 30 === 0) globe.draw(pen, 2, 'night'); seen(); } };
globe.shake(0.7, view); let most = 0, white = 0, bent = 0; run(6, () => { const s = globe.stats(); most = Math.max(most, s.flying); white = Math.max(white, globe.cover()); if (globe.wobble()) bent++; });
check('thousands of flakes whirl', most > 2000 && globe.stats().power < 0.8, `${most}`); check('the village turns white', white >= 0.6); check('the picture shakes for a moment only', bent > 20 && bent < 200 && globe.wobble() === '', `${bent} pictures`);
run(14); check('they sink', globe.stats().lying + (globe.stats().count - globe.stats().flying) > globe.stats().count * 0.6, JSON.stringify(globe.stats()));
globe.shake(1, view); run(1); check('one can shake again before it is over', globe.stats().flying > 2000 && globe.cover() > 0);
{ let was = globe.cover(), drops = 0; for (let i = 0; i < 6; i++) { globe.shake(1, view); run(0.6); if (globe.cover() < was) drops++; was = globe.cover(); } check('the snow stays while one goes on', drops === 0); }
Object.assign(view, { ox: -300, oy: 90, k: 1.6 }); run(1); run(75); check('in the end nothing is left', !globe.running() && globe.cover() === 0 && globe.stats().flying === 0 && globe.stats().lying === 0); check('every flake can be painted', pen.bad === 0 && pen.n > 10000);
{ const t0 = performance.now(); globe.shake(1, { ...view, w: 2560, h: 1440 }); for (let i = 0; i < 300; i++) { globe.step(1 / 60, { ...view, w: 2560, h: 1440 }); globe.draw(pen, 1, 'day'); } const ms = (performance.now() - t0) / 300; check('it costs little', ms < 4 && globe.stats().count <= 3200, `${ms.toFixed(2)} ms a picture`); }
check('no whirl of the picture for people who want calm', (() => { const c = createSnowGlobe({ calm: true }); c.shake(1, view); c.step(0.1, view); return c.running() && c.wobble() === ''; })());
{ const f = FINDS.find((q) => q.id === 'snow_globe'); check('it is in the album, with a riddle and a picture', !!f && f.hint.length === 2 && !/shake|snow/i.test(f.riddle) && stampSvg('snow_globe').length > 400 && new Set(FINDS.map((q) => q.id)).size === FINDS.length); }
console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
