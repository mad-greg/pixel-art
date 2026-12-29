#!/usr/bin/env node
/**
 * The Kilchberger Schwinget, without a browser: on the right day and hours only, the same moment looks the same, nobody walks into the water or through a house or a
 * stand, what can be tapped, what is heard, and that the scene does nothing on other days.
 *
 *   node tests/tier2_v23_schwinget.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs'), read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0], load = (f) => import(path.join(DOCS, 'js', f + VER));
// a canvas that takes everything and draws nothing
const pencil = () => new Proxy({ globalAlpha: 1, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
let sheets = 0; globalThis.document = { createElement: () => { sheets++; const g = pencil(), c = { width: 0, height: 0, getContext: () => g }; g.canvas = c; return c; } };

const D = await load('sim/schwinget_day.js'), S = await load('sim/schwingen.js'), { createSchwingetPlugin, BLOWN } = await load('living/plugins/schwinget.js'), { alphorns, LASTS } = await load('sound/alphorn.js');
const { createLand, KIND } = await load('nature/land.js'), { createTown } = await load('town/town.js'), { KINDS } = await load('sound/kinds.js');
let failed = 0; const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const raw = read('kilchberg_town.json'), town = createTown(raw), land = createLand(read('kilchberg_nature.json')), ways = D.layWays(town), hm = (h, m = 0) => h * 3600 + m * 60;
const grass = (p, q) => { const [x, y] = D.toTown(p, q); return q > -50 && [KIND.LAWN, KIND.MEADOW].includes(land.kindAt(x, y)); };      // the brook runs at q = -56

console.log('day');
{
  const days = []; for (let i = 0; i < 365; i++) { const q = new Date(Date.UTC(2026, 0, 1 + i)); if (D.isSchwingetDay({ month: q.getUTCMonth() + 1, dayOfMonth: q.getUTCDate(), dayOfWeek: q.getUTCDay() })) days.push(q.toISOString().slice(5, 10)); }
  check('one day a year, the first Saturday of September', days.join() === '09-05', days.join());
  check('the last bout begins at 16:30 and is won before the winner is carried', D.FINAL === hm(16, 30) && D.wonAt() > D.FINAL + 120 && D.carried(ways) < D.PRIZE - 60);
}

console.log('bouts');
{
  let n = 0, draws = 0, short = 1e9, long = 0, kinds = new Set(), jump = 0, brushed = 0, out = 0; const o = S.newState(), a = [S.newBody(), S.newBody()], b = [S.newBody(), S.newBody()];
  for (let r = 0; r < D.ROUNDS.length; r++) for (let ring = 0; ring < 5; ring++) for (const q of D.boutsOf(r, ring)) {
    n++; short = Math.min(short, q.len); long = Math.max(long, q.len); if (q.win < 0) draws++; else { kinds.add(q.kind); if (q.brush > q.lands) brushed++; }
    if (n % 9 === 0) for (let t = 0.05; t < q.len; t += 0.05) { S.bodiesAt(q, t - 0.05, 0, 0, [1, 1], o, a); S.bodiesAt(q, t, 0, 0, [1, 1], o, b); for (const i of [0, 1]) { jump = Math.max(jump, Math.hypot(b[i][0] - a[i][0], b[i][1] - a[i][1], b[i][2] - a[i][2])); if (!o.free && Math.hypot(b[i][0], b[i][1]) > 6) out++; } }
  }
  check('many bouts, each with its own length', n > 200 && long - short > 15, `${n}, ${short.toFixed(0)} to ${long.toFixed(0)} s, ${draws} draws`);
  check('all kinds of throws, and the sawdust is brushed off after each', kinds.size === S.THROWS.length && brushed === n - draws);
  check('no jump in any movement, and they stay in the ring', jump < 0.45 && out === 0, `${jump.toFixed(2)} m in 1/20 s`);
}

console.log('places');
{
  const at = (p, q) => { const [x, y] = D.toTown(p, q); return { z: land.zAt(x, y) }; }, bad = []; let worst = 0;
  for (const [p, q] of [...D.RINGS, ...D.STANDS, ...D.TABLES_OUT, D.TENT_AT, D.GRILL_AT, D.PRIZES_AT, D.BIKES_AT, D.STACK_AT, ...D.POLES].map((o) => [o.p, o.q])) { const o = at(p, q); if (!grass(p, q)) bad.push([p, q]); worst = Math.max(worst, Math.abs(o.z - D.groundAt(p, q))); }
  check('everything stands on the meadow, at the right height', bad.length === 0 && worst < 0.7, `${worst.toFixed(2)} m, ${JSON.stringify(bad)}`);
  const stand = D.STANDS.map((s) => ({ ...s, c: Math.cos(s.a), s: Math.sin(s.a) })), inStand = (p, q) => stand.some((s) => { const dp = p - s.p, dq = q - s.q, d = -(dp * s.c + dq * s.s), l = Math.abs(-dp * s.s + dq * s.c); return d > -0.1 && d < s.rows * 0.8 - 0.6 && l < s.w / 2 - 0.2; });
  const wet = new Set(), through = new Set(); let steps = 0;
  const walk = (name, line) => { const o = {}; for (let s = 0; s < line.len; s += 1) { line.at(s, 0, o); steps++; const [p, q] = D.toArena(o.x, o.y); if (q < 64 && p < 80 && p > (q > 15 ? -30 : -38) && !grass(p, q)) wet.add(`${name} ${p.toFixed(0)},${q.toFixed(0)}`); if (inStand(p, q)) through.add(`${name} ${p.toFixed(0)},${q.toFixed(0)}`); } };
  ways.come.forEach((l, i) => walk(`come${i}`, l)); ways.stroll.forEach((l, i) => walk(`stroll${i}`, l)); for (const n of ['bull', 'ring', 'home', 'back', 'march', 'carry']) walk(n, ways[n]);
  check('all ways lead over grass and round the stands', wet.size === 0 && through.size === 0, `${steps} steps; ${[...wet, ...through].slice(0, 6).join(' | ')}`);
  let hop = 0; const a = {}, b = {}; for (let t = hm(7, 13); t < hm(17, 13); t += 0.5) { const p = D.bullAt(t, ways, a), q = D.bullAt(t + 0.5, ways, b); if (p && q) hop = Math.max(hop, Math.hypot(a.x - b.x, a.y - b.y)); } check('the bull never jumps', hop < 1.2, `${hop.toFixed(2)} m`);
}

console.log('building and taking down');
{
  const all = D.STANDS.map((_, b) => b), rows = (t) => all.map((b) => D.rowsLeft(b, t)), full = D.STANDS.map((s) => s.rows); let back = 0, still = 0; const o = {}, q = {}; let hop = 0;
  for (let t = D.OPENS; t < D.READY + 60; t += 5) rows(t + 5).forEach((n, b) => { if (n < rows(t)[b]) back++; }); for (let t = D.DOWN; t < D.CLOSES; t += 5) rows(t + 5).forEach((n, b) => { if (n > rows(t)[b]) still++; });
  check('nothing stands at the start, everything before the first people come', rows(D.UP).every((n) => !n) && rows(D.READY - 60).join() === full.join() && D.READY < hm(7) && D.RINGS.every((_, i) => D.sawdust(i, D.UP) === 0 && D.sawdust(i, D.READY - 60) === 1));
  check('the stands only grow in the morning and only shrink in the evening', !back && !still && rows(D.CLOSES - 60).every((n) => !n));
  for (const [a, b] of [[D.UP, D.READY], [D.DOWN, D.CLOSES - 60]]) for (let i = 0; i < D.HELPERS; i++) for (let t = a; t < b - 0.5; t += 0.5) { D.helperAt(i, t, o); D.helperAt(i, t + 0.5, q); hop = Math.max(hop, Math.hypot(o.p - q.p, o.q - q.q)); }
  check('no helper ever jumps', hop < 1.6, `${hop.toFixed(2)} m in half a second`);
}

console.log('plugin');
{
  const make = () => { const p = createSchwingetPlugin(); p.init(); return p; }, W = 27971, H = 12293, cam = { scale: 1, dpr: 1 };
  const ctxAt = (sec, day = 5, mode = 'manual') => ({ clock: { clockMode: mode, month: 9, dayOfMonth: day, dayOfWeek: day === 5 ? 6 : 0, zurichSecOfDay: sec, speedMultiplier: 1 }, weather: { condition: 'sunny' }, shared: { town }, townData: raw, tSec: sec - 20000, mode: 'day', worldW: W, worldH: H, wScale: 9.09 / 4, toX: (u) => u * W, toY: (v) => v * H, inView: () => true, wind: { wx: 1, wy: 0, strength: 1 }, depthMgr: null });
  const run = (p, ctx) => { p.update(0.1, ctx); const l = p.getDrawables(cam, ctx); for (const d of l) d.draw(pencil()); return l; };
  { const p = make(), was = sheets; let n = 0; for (const c of [ctxAt(hm(11), 6), ctxAt(hm(5)), ctxAt(hm(21)), ctxAt(hm(11), 5, 'deterministic')]) { n += run(p, c).length + p.getInspectables().length + p.getAudioSignals().length; } check('nothing on other days and at other hours', n === 0 && sheets === was); }
  const facts = (l) => JSON.stringify(l.filter((d) => d.wx).map((d) => [Math.round(d.wx * 10), Math.round(d.wy * 10)])); let same = true; const cards = new Map(), broken = [];
  for (const t of [D.UP + 30, hm(6, 5), hm(6, 30), D.READY + 30, hm(7, 40), hm(8, 1), hm(9), hm(9, 21), hm(12, 10), hm(16, 32), D.wonAt() + 60, D.PRIZE + 160, hm(17, 12), hm(18, 20), hm(19, 20)]) {
    const p = make(), q = make(), one = run(p, ctxAt(t)), two = run(q, ctxAt(t)); same = same && facts(one) === facts(two) && one.length > 3;
    for (const c of p.getInspectables()) { cards.set(c.id, c); if (!c.title || !c.sub || !c.story || c.egg !== 'schwinget' || !Number.isFinite(c.wx + c.wy) || c.specs.some((s) => !s[1])) broken.push(c.id); }
    for (const d of one) if (!Number.isFinite(d.sortY)) broken.push('sortY');
  }
  check('the same moment looks the same twice', same);
  const want = ['main', 'ring0', 'ring4', 'bull', 'entry', 'alphorn', 'flag-thrower', 'winner'].map((v) => `schwinget:${v}`); check('all cards, each with its texts', broken.length === 0 && want.every((v) => cards.has(v)), `${[...cards.keys()].length} ${broken.join()}`);
  check('the ones that walk can be followed', ['bull', 'entry', 'winner', 'flag-thrower'].every((v) => cards.get(`schwinget:${v}`).moves));
  const p = make(), heard = {}; for (let t = hm(9, 17); t < hm(9, 36); t += 0.25) { p.update(0.25, ctxAt(t)); for (const s of p.getAudioSignals()) if (!s.soon) heard[s.sound] = (heard[s.sound] || 0) + (s.shot ? 1 : 0); }
  check('alphorns in the break, cheers after the throws', heard.alphorn >= 20 && heard.cheer > 5 && heard.clap > 5 && 'crowd' in heard && Object.keys(heard).every((k) => KINDS[k]), JSON.stringify(heard));
  run(p, ctxAt(hm(12), 6)); check('and nothing of it the next day', p.getAudioSignals().length === 0);
}

console.log('alphorn');
{
  const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, l = alphorns(8000, seeded);
  check('seven phrases, all sound and none too loud', l.length === 7 && l.every((y, i) => { let m = 0; for (const v of y) { if (!Number.isFinite(v)) return false; m = Math.max(m, Math.abs(v)); } return m > 0.3 && m <= 0.71 && LASTS[i] > 5 && LASTS[i] < 13; }));
  check('no phrase twice in a row', BLOWN.every((b, i) => !i || b.v !== BLOWN[i - 1].v) && BLOWN.length > 60, `${BLOWN.length} in a day`);
}
console.log(failed ? `${failed} failed` : 'all ok'); process.exit(failed ? 1 : 0);
