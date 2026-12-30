#!/usr/bin/env node
/**
 * The Churchill Red Arrow, without a browser: on one day a year, four times past the station, never into another train, smoothly, with its card and its sound.
 *
 *   node tests/tier2_v28_red_arrow.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0], load = (f) => import(path.join(DOCS, 'js', f + VER));
const pencil = () => new Proxy({ globalAlpha: 1 }, { get: (o, k) => (k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k in o ? o[k] : (...a) => { if (a.some((v) => typeof v === 'number' && !Number.isFinite(v))) throw new Error(`${String(k)}(${a})`); return { addColorStop() {} }; }), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document = { createElement: () => { const g = pencil(), c = { width: 0, height: 0, getContext: () => g }; return c; } };

const { ARROWS, isArrowDay } = await load('sim/red_arrow.js'), { createTrainsPlugin } = await load('living/plugins/trains.js'), { SBB_KILCHBERG_SERVICES } = await load('specs/sbb_kilchberg.js'), { arrowCar } = await load('render/red_arrow.js');
let failed = 0; const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const anim = JSON.parse(fs.readFileSync(path.join(DOCS, 'data/kilchberg_animations.json'), 'utf8')), W = 27971, H = 12293, hm = (h, m = 0, s = 0) => h * 3600 + m * 60 + s;
const ctxAt = (T, { month = 9, day = 19, mode = 'manual', light = 'day' } = {}) => ({ animData: anim, specs: { getRailServices: () => [...SBB_KILCHBERG_SERVICES] }, worldW: W, worldH: H, wScale: 2.2728, tSec: T, s: 1, detailAlpha: 1, mode: light, isNight: light === 'night', isSunset: light === 'sunset', depthMgr: { hasDepthMap: () => true, bodyBetween: () => null, evalWalkerD16: () => 0 }, shared: {}, clock: { clockMode: mode, year: 2027, month, dayOfMonth: day, dayOfWeek: 0, zurichSecOfDay: T }, toX: (u) => u * W, toY: (v) => v * H, inView: () => true });
const plugin = createTrainsPlugin(); plugin.init(ctxAt(0));
const cam = { scale: 1, offsetX: 0, offsetY: 0, width: W, height: H }, look = (c) => { const d = plugin.getDrawables(cam, c), all = plugin.getInspectables(), mine = all.filter((q) => /^red_arrow/.test(q.id)); return { d, all, mine, mid: mine[0] }; };

check('one day a year', [...Array(365)].filter((_, i) => { const q = new Date(Date.UTC(2027, 0, 1 + i)); return isArrowDay({ month: q.getUTCMonth() + 1, dayOfMonth: q.getUTCDate() }); }).length === 1);
{ const seen = []; let was = false; for (let T = 0; T < 86400; T += 10) { const on = look(ctxAt(T)).mine.length > 0; if (on && !was) seen.push(T); was = on; } check('it comes four times', seen.length === 4 && [hm(12, 12), hm(14, 16), hm(19, 12), hm(21, 16)].every((t, i) => t - seen[i] > 20 && t - seen[i] < 90), seen.map((t) => new Date(t * 1000).toISOString().slice(11, 19)).join(' ')); }
{ let n = 0; for (const o of [{ day: 18 }, { day: 20 }, { month: 6 }, { mode: 'deterministic' }]) for (let T = hm(19, 10); T < hm(19, 14); T += 10) n += look(ctxAt(T, o)).mine.length; check('never on other days', n === 0); }
{
  let jump = 0, gap = Infinity, cars = 0, lost = 0, slow = 0; for (const [h, m, south] of [[12, 12, 1], [14, 16, 0], [19, 12, 1], [21, 16, 0]]) {
    let last = null; for (let dt = -45; dt <= 45; dt += 0.25) {
      const { all, mine, mid, d } = look(ctxAt(hm(h, m) + dt)); if (!mid) { lost++; last = null; continue; } cars = Math.max(cars, mine.length - 1); if (last) { const s = Math.hypot(mid.wx - last.wx, (mid.wy - last.wy) * 1); jump = Math.max(jump, s); if (s < 5) slow++; } last = mid;
      if (south ? mid.id !== 'red_arrow_south' : mid.id !== 'red_arrow_north') lost++;
      for (const o of all) if (!/^red_arrow/.test(o.id) && o.specs.some((q) => q[0] === 'Track' && q[1] === (south ? '1' : '2'))) for (const q of mine) gap = Math.min(gap, Math.hypot(o.wx - q.wx, o.wy - q.wy));
      if (!d.every((q) => Number.isFinite(q.sortY))) lost++;
    }
  }
  check('two cars, always there while it passes, on the left track', cars === 2 && lost === 0, `${cars} ${lost}`); check('it glides', jump < 60 && slow === 0, `${jump.toFixed(1)} px in a quarter second`); check('no other train is near on its track', gap > 1500, gap === Infinity ? 'none in sight' : `${gap | 0} px`);
}
{ const { d, mid } = look(ctxAt(hm(19, 12), { light: 'sunset' })); let ok = true; for (const q of d) try { q.draw(pencil(), cam); } catch (e) { ok = false; console.log(String(e)); } check('it can be painted', ok); check('a card with all its texts', mid.egg === 'red_arrow' && mid.moves && mid.title && mid.sub && mid.story.length > 100 && mid.specs.every((q) => q[1]) && !/undefined|NaN/.test(JSON.stringify(mid)), mid.sub); }
{ let ok = true; for (const light of ['day', 'sunset', 'night']) for (let i = 0; i < 256; i += 5) for (const cab of [1, -1]) { const s = arrowCar(cab, i, light); ok = ok && s.canvas.width > 100 && s === arrowCar(cab, i, light); } check('every heading and light, each kept', ok); }
{ const f = plugin.getAudioSignals(ctxAt(hm(19, 12))).filter((q) => /^red_arrow/.test(q.id)); check('one hears it pass, without doors and gongs', f.length === 1 && f[0].express && !f[0].stops && !f[0].dwelling && f[0].ratio === 1); }
{ const spec = [...ARROWS]; check('46 metres long', spec.every((s) => s.bodyM + s.pitchM > 46 && s.bodyM + s.pitchM < 46.5)); const album = fs.readFileSync(path.join(DOCS, 'js/ui/album.js'), 'utf8'); check('it is in the album, with a picture', /id: 'red_arrow', name: 'The Churchill Red Arrow'/.test(album) && /\n {2}red_arrow: \(\) =>/.test(album)); }
console.log(failed ? `${failed} failed` : 'all ok'); process.exit(failed ? 1 : 0);
