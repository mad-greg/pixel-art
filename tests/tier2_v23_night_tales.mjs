#!/usr/bin/env node
/**
 * The three quiet scenes of the night, without a browser: the lamp of the poet and the pages that become birds, the count in the light of the
 * full moon, and the coloured light of the windows at the Reformed church.
 *
 *   node tests/tier2_v23_night_tales.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), DOCS = path.join(ROOT, 'docs');
const load = (f) => import(path.join(DOCS, 'js', f));
const read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const { project } = await load(`town/net.js${VER}`), { createLand, KIND } = await load(`nature/land.js${VER}`), { dayNumber } = await load(`town/buses.js${VER}`);
const { fromFull, moonAt } = await load(`living/moon.js${VER}`), { KINDS } = await load(`sound/kinds.js${VER}`), { render } = await load(`sound/make.js${VER}`);
const { GHOST, LAMP, PLAY, createNightTalesPlugin, flightAt, ghostAt, isGhostNight, layFlight, pagesOf, visitorAt, windowHours } = await load(`living/plugins/night_tales.js${VER}`);

// the scenes prepare small pictures; here nobody looks at them
const pen = new Proxy({}, { get: (_, k) => (k === 'canvas' ? null : () => ({ addColorStop() {}, width: 1 })), set: () => true });
globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => pen }) };
let failed = 0;
const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const land = createLand(read('kilchberg_nature.json')), H = 3600, W = 27971, HH = 12293;

/** Runs the plugin at a date and an hour, as the engine would; the camera looks at everything. */
function at(y, m, d, hour, more = {}, plugin = createNightTalesPlugin(), tSec = 100) {
  const ctx = { tSec, mode: 'night', s: 1, wScale: 1, worldW: W, worldH: HH, canvasW: 800, canvasH: 600, depthMgr: null, weather: { condition: 'sunny', snowCover: 0 }, toX: (u) => u * W, toY: (v) => v * HH, inView: () => true, boxInView: () => true, ...more, clock: { clockMode: 'manual', year: y, month: m, dayOfMonth: d, zurichSecOfDay: hour * H, tzLabel: m > 3 && m < 11 ? 'CEST' : 'CET', speedMultiplier: 1, ...more.clock } };
  plugin.update(0.016, ctx); const list = plugin.getDrawables({ scale: 1, dpr: 1, width: 800, height: 600 }, ctx); return { list, cards: plugin.getInspectables(), counts: plugin.getLivingCounts(), plugin, ctx };
}
const eggs = (r) => [...new Set(r.cards.map((c) => c.egg))].sort().join();

console.log('the lamp');
{
  const on = [[2026, 6, 10, 22.9], [2026, 10, 14, 23.5], [2026, 1, 15, 0.5], [2026, 7, 3, 1.2]], off = [[2026, 6, 10, 22.4], [2026, 10, 14, 1.3], [2026, 10, 14, 4], [2026, 10, 14, 14], [2026, 10, 14, 21]];
  check('burns every night from a quarter to eleven to a quarter past one', on.every((q) => at(...q).cards.some((c) => c.id === 'egg:meyer_lamp')) && off.every((q) => !at(...q).cards.length));
  const night = dayNumber(2026, 10, 14); let pages = 0, flocks = 0, slots = 0, low = 1e9, wall = 0, jump = 0, end = 0, worst = 0;
  for (let i = 0; i < 200; i++) {
    const l = pagesOf(night, i); if (i < 180) { slots++; pages += l.length; if (l.length >= 3) flocks++; } end = Math.max(end, ...l, 0); if (i > 40) continue;
    l.forEach((s, j) => { const f = layFlight(night, i, j, s); let p = null; for (let t = 0; t < f.last; t += 0.2) { const o = flightAt(f, t, {}); low = Math.min(low, o.z - land.zAt(o.x, o.y)); if (o.x < -52.8 && o.y > -454.6 && t > 0.3 && o.z < 101) wall++; if (p) { jump = Math.max(jump, Math.hypot(o.x - p[0], o.y - p[1], o.z - p[2])); worst = Math.max(worst, Math.abs(o.fold - p[3])); } p = [o.x, o.y, o.z, o.fold]; } if (flightAt(f, f.last, {}).alpha > 0.02) wall++; });
  }
  check('mostly single pages, now and then a flock', flocks > 3 && flocks < slots / 4 && end < LAMP.last && pagesOf(night, 200).length === 0, `${pages} pages, ${flocks} flocks`);
  check('no page touches the ground or goes through the house', low > 0.8 && wall === 0, `lowest ${low.toFixed(1)} m, ${wall} in the wall`);
  check('nothing jumps, and the folding is slow enough to be read', jump < 2 && worst < 0.09, `${jump.toFixed(2)} m in 0.2 s`);
  const a = layFlight(night, 3, 0, 1), b = layFlight(night, 3, 0, 1); check('the same page flies the same way twice', JSON.stringify(flightAt(a, 17.3, {})) === JSON.stringify(flightAt(b, 17.3, {})));
  const start = pagesOf(night, 2)[0], r = at(2026, 10, 14, (start + 15) / H), again = at(2026, 10, 14, (start + 15) / H), bird = r.cards.find((c) => c.moves), same = again.cards.find((c) => c.moves);
  check('the bird can be tapped and followed', bird && bird.egg === 'meyer_lamp' && same.id === bird.id && same.wx === bird.wx && r.counts.paperBirds >= 1, bird && bird.id);
}

console.log('Count Plater');
{
  const full = [[2025, 2, 12], [2026, 1, 3], [2026, 8, 28], [2026, 12, 24]]; check('the full moon is right', full.every(([y, m, d]) => Math.abs(fromFull(dayNumber(y, m, d))) < 1.3) && Math.abs(fromFull(dayNumber(2026, 12, 9))) > 10);
  let nights = 0; for (let n = dayNumber(2026, 1, 1), i = 0; i < 365; i++) if (isGhostNight(n + i)) nights++;
  check('four or five nights around every full moon', nights > 44 && nights < 64, `${nights} nights in 2026`);
  const yes = at(2026, 12, 23, 23.6), past = at(2026, 12, 24, 1), no = [at(2026, 12, 23, 23.1), at(2026, 12, 24, 1.6), at(2026, 12, 9, 23.6), at(2026, 12, 23, 23.6, { weather: { condition: 'rain' } }), at(2026, 12, 23, 23.6, { weather: { condition: 'snow' } })];
  check('he comes in clear nights only, also after midnight', eggs(yes).includes('plater') && eggs(past).includes('plater') && no.every((r) => !eggs(r).includes('plater')));
  check('the moon stands in the sky', moonAt(dayNumber(2026, 12, 23) + 22.5 / 24).alt > 40);
  let jump = 0, off = 0, house = 0, road = 0, fast = 0, turn = 0, p = null; const seen = new Set();
  for (let t = 0; t < PLAY.period * 2; t += 0.1) {
    const o = ghostAt(t, {}); seen.add(o.what); off = Math.max(off, Math.abs(land.zAt(o.x, o.y) - o.z)); if (o.x > -13.2 && o.x < 3 && o.y > -654.4 && o.y < -636.9) house++; if (o.x > 3.2) road++;
    if (p) { jump = Math.max(jump, Math.hypot(o.x - p.x, o.y - p.y)); let d = Math.abs(o.yaw - p.yaw) % 6.2832; d = Math.min(d, 6.2832 - d); turn = Math.max(turn, d); fast = Math.max(fast, Math.hypot(o.x - p.x, o.y - p.y) / 0.1); } p = { ...o };
  }
  check('he walks, looks over the lake, raises the flag and honours the dead', ['walk', 'look', 'raise', 'honour'].every((q) => seen.has(q)) && seen.size === 4, `a round takes ${PLAY.period.toFixed(0)} s`);
  check('never through the house, never on the road, feet on the ground', house === 0 && road === 0 && off < 1.6, `${off.toFixed(2)} m off at most`);
  check('no jumps, no sudden turns, never in a hurry', jump < 0.3 && turn < 0.35 && fast < 1, `${jump.toFixed(2)} m, ${turn.toFixed(2)} in 0.1 s`);
  const c = yes.cards.find((q) => q.egg === 'plater'), d = at(2026, 12, 23, 23.6).cards.find((q) => q.egg === 'plater'); check('he can be followed and is at the same place again', c.moves && c.id === d.id && c.wx === d.wx && c.wy === d.wy && !!c.live().now, c.live().now);
  check('he is told about with respect: his flag, no crown and no king', /Poland/.test(c.story) && /flag/.test(JSON.stringify(c.specs)) && !/crown|king\b/i.test(JSON.stringify(c)));
}

console.log('the windows');
{
  const w = windowHours(2026, 1, 15), none = [windowHours(2026, 3, 1), windowHours(2026, 11, 30), windowHours(2026, 7, 1)], first = windowHours(2026, 12, 1), last = windowHours(2027, 2, 28);
  check('from dark to half past nine, December to February', none.every((q) => q === null) && first && last && w.from > 16.5 * H && w.from < 18.5 * H && w.to === 21.5 * H, `15 January from ${(w.from / H).toFixed(2)} h`);
  const day = dayNumber(2026, 1, 15); let calls = 0, wet = 0, jump = 0, off = 0, church = 0;
  for (let i = 230; i < 300; i++) { let p = null, any = false; for (let t = 0; t < 260; t += 0.5) { const o = visitorAt(day, i, t, {}); if (!o) { if (p && p.alpha > 0.1) jump = 99; p = null; continue; } any = true; if ([KIND.LAKE, KIND.BAY].includes(land.kindAt(o.x, o.y))) wet++; off = Math.max(off, Math.abs(land.zAt(o.x, o.y) - o.z)); if (o.x > -398.5 && o.x < -366 && o.y > -610.6 - 0.224 * (o.x + 398)) church++; if (p) jump = Math.max(jump, Math.hypot(o.x - p.x, o.y - p.y)); p = { ...o }; } if (any) calls++; if (p) jump = 99; }
  check('now and then somebody stops in the colours', calls > 35 && calls < 65, `${calls} visitors in 70 stretches`);
  check('the visitor walks round the church and does not jump', wet === 0 && church === 0 && jump < 0.8 && off < 1.6, `${jump.toFixed(2)} m in half a second, ${off.toFixed(2)} m off the ground`);
}

console.log('other days, sound and cards');
{
  const r = [at(2026, 6, 10, 14), at(2026, 6, 10, 21), at(2026, 1, 15, 12), at(2026, 10, 14, 23.5, { clock: { clockMode: 'deterministic' } })]; check('nothing is drawn and nothing can be tapped', r.every((q) => q.list.length === 0 && q.cards.length === 0 && q.plugin.getAudioSignals(q.ctx).length === 0));
  const p = createNightTalesPlugin(); let t = performance.now(); for (let i = 0; i < 20000; i++) at(2026, 6, 10, 14, {}, p, i * 0.016); t = performance.now() - t; check('costs next to nothing by day', t < 600, `${(t / 20).toFixed(1)} µs a frame, the test itself included`);
  const q = createNightTalesPlugin(), start = pagesOf(dayNumber(2026, 10, 14), 2)[0], heard = {}; for (let i = 0; i < 400; i++) { const s = start - 2 + i * 0.1; const o = at(2026, 10, 14, s / H, {}, q, 50 + i * 0.1); for (const a of q.getAudioSignals(o.ctx)) heard[a.sound] = (heard[a.sound] || 0) + 1; }
  check('a page rustles, a bird beats its wings, both hardly to be heard', heard.paper >= 2 && heard.wings >= 2 && heard.paper + heard.wings < 26 && KINDS.paper[1] < 50, JSON.stringify(heard));
  const made = render('paper'); check('the rustle is made', !!made && [...(made.pcm || made.parts || Object.values(made)[0] || [])].length > 0);
  const cards = [at(2026, 10, 14, (start + 15) / H), at(2026, 12, 23, 23.6)].flatMap((x) => x.cards); check('every card tells its story and has its own id', cards.length >= 4 && new Set(cards.map((c) => c.id)).size >= cards.length - 1 && cards.every((c) => c.kind && c.title && c.sub && c.story && c.specs.length && c.egg && c.wx > 0 && c.wy > 0) && !/\d{4} Kilchberg|strasse \d/.test(JSON.stringify(cards)));
}

console.log(failed ? `\n${failed} FAILED` : '\nall fine');
process.exit(failed ? 1 : 0);
