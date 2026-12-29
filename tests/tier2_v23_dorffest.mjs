#!/usr/bin/env node
/**
 * The Dorffest, without a browser: on the right days of every year, built and taken down piece by piece, nobody walks through a tent or a ride, the guests are people
 * of the town, the same moment looks the same, what can be tapped, what is heard, and that nothing of it is there on other days.
 *
 *   node tests/tier2_v23_dorffest.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs'), read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0], load = (f) => import(path.join(DOCS, 'js', f + VER));
// a canvas that takes everything and draws nothing
const pencil = () => new Proxy({ globalAlpha: 1, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
let sheets = 0; globalThis.document = { createElement: () => { sheets++; const g = pencil(), c = { width: 0, height: 0, getContext: () => g }; g.canvas = c; return c; } };

const F = await load('sim/dorffest.js'), { createDorffestPlugin } = await load('living/plugins/dorffest.js'), { BAR, WALTZ, band, brass, waltz, tuneAt } = await load('sound/fest.js'), { KINDS } = await load('sound/kinds.js');
const { createTown } = await load('town/town.js'), { createNet } = await load('town/net.js'), { openResidents } = await load('town/residents.js'), { createDays } = await load('town/days.js'), { dayInfo } = await load('town/calendar.js'), { dayNumber } = await load('town/buses.js');
let failed = 0; const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const raw = read('kilchberg_town.json'), town = createTown(raw), at = (day, h, m = 0) => day * F.DAY + h * 3600 + m * 60;

console.log('days');
{
  const on = (y) => { const l = []; for (let i = 0; i < 365; i++) { const q = new Date(Date.UTC(y, 0, 1 + i)), T = F.festTime({ year: y, month: q.getUTCMonth() + 1, dayOfMonth: q.getUTCDate(), zurichSecOfDay: 20 * 3600 }); if (T !== null && F.openAt(T) >= 0) l.push(q.toISOString().slice(5, 10)); } return l.join(); };
  check('the three days of the real one', on(2025) === '08-14,08-15,08-16' && on(2027) === '08-19,08-20,08-21', `${on(2025)} ${on(2026)} ${on(2027)}`);
  const n = dayNumber(2027, 8, 19); check('the calendar of the town says the same', [-1, 0, 1, 2, 3].every((d) => dayInfo(n + d).fest === d) && dayInfo(n + 40).fest === -1);
}

console.log('building');
{
  const all = [F.STAGE, F.TENT, F.CARS, F.HORSES, F.JET, F.CHURCH, F.BUNGEE, F.GOAL, F.TANK, F.ENGINE, ...F.STANDS, ...F.TABLES, ...F.HIGH_TABLES]; let wrong = 0;
  for (const o of all) { let was = 0; for (let T = F.UP; T < F.READY; T += 300) { const b = F.built(o, T, 4800); if (b < was) wrong++; was = b; } was = 1; for (let T = F.DOWN; T < F.GONE; T += 300) { const b = F.built(o, T, 4800); if (b > was) wrong++; was = b; } }
  check('nothing there at the start, everything before it opens, nothing left at the end', all.every((o) => F.built(o, F.UP, 4800) === 0 && F.built(o, F.READY - 60, 4800) === 1 && F.built(o, F.GONE - 60, 4800) === 0)); check('it only grows before and only shrinks after', wrong === 0);
}

console.log('people');
{
  const box = (o, l, w) => ({ o, l, w }), inBox = (b, p, q) => { const x = p - b.o.p, y = q - b.o.q; return Math.abs(F.TC * x + F.TS * y) < b.l && Math.abs(F.TC * y - F.TS * x) < b.w; }, round = (o, r) => (p, q) => Math.hypot(p - o.p, q - o.q) < r;
  const solid = [['stage', (p, q) => inBox(box(F.STAGE, 5.2, 3), p, q)], ['tent', (p, q) => inBox(box(F.TENT, 9.4, 4.9), p, q)], ['dodgems', (p, q) => inBox(box(F.CARS, 9, 5), p, q)], ['carousel', round(F.HORSES, 5)], ['jets', round(F.JET, 7.2)], ['tank', round(F.TANK, 1.5)], ['engine', (p, q) => inBox(box(F.ENGINE, 4, 1.1), p, q)], ['church', (p, q) => inBox(box(F.CHURCH, 3, 2.4), p, q)], ['trampoline', (p, q) => inBox(box(F.BUNGEE, 3.8, 1.1), p, q)], ...F.STANDS.map((s) => [s.kind, (p, q) => inBox(box(s, 1.6, 1), p, q)])];
  // the court with its white lines, as it is drawn on the ground: the dodgems stand in the middle of it and along its sides
  const court = [[-34.8, 23.9], [-11.5, 18.2], [-8.5, 30.7], [-31.8, 36.7]], mid = [0, 1].map((i) => court.reduce((n, c) => n + c[i] / 4, 0)); check('the dodgems stand along the court, in its middle', Math.hypot(F.CARS.p - mid[0], F.CARS.q - mid[1]) < 0.4 && Math.abs(Math.atan2(court[1][1] - court[0][1], court[1][0] - court[0][0]) - F.TILT) < 0.03);
  const through = new Set(), o = {}, a = {}; let jump = 0;
  for (const s of F.STROLLERS) for (let T = at(2, 14); T < at(2, 14) + 900; T += 0.5) { F.strollerAt(s, T, o); if (o.alpha > 0.3) for (const [n, hit] of solid) if (hit(o.p, o.q)) through.add(`${n} ${o.p.toFixed(0)},${o.q.toFixed(0)}`); if (o.alpha > 0.1) { const { p, q } = o; F.strollerAt(s, T + 0.1, a); if (a.alpha > 0.1) jump = Math.max(jump, Math.hypot(a.p - p, a.q - q)); } }
  check('nobody walks through a tent, a stand or a ride', through.size === 0, [...through].slice(0, 8).join(' | ')); check('and nobody jumps', jump < 0.3, `${jump.toFixed(2)} m in 1/10 s`);
  const bad = F.GROUPS.filter((g) => g.kind !== 'inside').flatMap((g) => g.all.filter((w) => solid.some(([, hit]) => hit(g.p + w.p, g.q + w.q))).map(() => g.kind)); check('nobody stands inside one either', bad.length === 0, bad.join());
  let out = 0, hits = 0; for (let T = at(2, 21); T < at(2, 21) + 720; T += 0.25) { const g = F.carsAt(T); for (const c of g.cars) if (Math.abs(c.x) > F.BUMPER.L || Math.abs(c.y) > F.BUMPER.W) out++; hits = Math.max(hits, g.bumps.length); } check('the dodgems stay on their floor and bump into each other', out === 0 && hits > 15 && hits < 320, `${hits} bumps in a ride`);
  { let driven = 0, all = 0, hop = 0, change = 0; const o = {}, s = {}, last = [], sat = [], { run, rest } = F.BUMPER; for (let T = at(2, 21); T < at(2, 21) + 4 * (run + rest); T += 0.1) { const g = F.carsAt(T); for (const c of g.cars) { F.parked(c, g.x, o); F.driver(c, g.x, g.n, s); if (last[c.i]) hop = Math.max(hop, Math.hypot(o.x - last[c.i][0], o.y - last[c.i][1])); last[c.i] = [o.x, o.y]; if (sat[c.i] !== undefined && sat[c.i] !== s.sits && g.x < run) change++; sat[c.i] = s.sits; if (g.x < run) { all++; if (s.sits) driven++; } } }
    check('hardly any dodgem is empty, no car jumps, and nobody appears or vanishes during a ride', driven / all > 0.7 && hop < 0.5 && change === 0, `${Math.round((100 * driven) / all)}% driven, ${hop.toFixed(2)} m in 1/10 s, ${change}`); }
  const net = createNet(raw), pop = openResidents(read('kilchberg_citizens.json')), spot = (n) => ({ x: net.points.x[n], y: net.points.y[n] }), where = (p) => { if (p.startsWith('@')) { const d = net.doorByName.get(p.slice(1)); return d ? spot(d.node) : null; } if (p[0] === '+') return spot(Number(p.split('/').pop())); if (p[0] === '~') { const n = net.homeNode(p); return n < 0 ? null : spot(n); } const d = net.places[p]; return d && d.doors ? spot(net.doorByName.get(d.doors[0])?.node ?? 0) : null; };
  check('the three ways in are real places of the town', F.DOORS.every((d) => { const n = Number(d.split('/').pop()); return net.links[n] && net.links[n].length > 0; }));
  const days = createDays(pop, where, net.strolls()), count = (n) => { const h = Array(24).fill(0); let all = 0; for (const p of [...days.plan(n).values(), ...days.visitors(n)]) { const i = p.legs.findIndex((l) => l.to.startsWith('+Dorffest')); if (i < 0) continue; all++; const e = p.legs[i + 1] ? p.legs[i + 1].t : 86400; for (let q = 0; q < 24; q++) if (q * 3600 >= p.legs[i].t + 600 && q * 3600 < e) h[q]++; } return { all, h, most: Math.max(...h) }; };
  const n = dayNumber(2027, 8, 19), [thu, fri, sat, week] = [0, 1, 2, 7].map((d) => count(n + d)); check('the town goes there: most on Saturday evening, some on every day, nobody a week later', sat.all > fri.all && fri.all > thu.all && thu.all > 60 && sat.most > 180 && sat.most < 340 && week.all === 0, `${thu.all}, ${fri.all}, ${sat.all}; at most ${thu.most}, ${fri.most}, ${sat.most} at once`);
  check('nobody before it opens', thu.h.slice(0, 18).every((v) => !v) && fri.h.slice(0, 17).every((v) => !v) && sat.h.slice(0, 13).every((v) => !v)); check('there is room for all of them', F.GUESTS >= sat.most, `${F.GUESTS} places`);
}

console.log('plugin');
{
  const make = () => { const p = createDorffestPlugin(); p.init(); return p; }, W = 27971, H = 12293, cam = { scale: 1, dpr: 1 }, crowd = Array.from({ length: 240 }, () => ({ state: 'indoor', place: F.DOORS[0] })), fake = (n) => Object.create(town, { life: { value: { people: crowd.slice(0, n), guests: [] } } });
  const towns = new Map(), ctxAt = (T, n = 200, { mode = 'manual', shift = 0, condition = 'sunny' } = {}) => { const day = Math.floor(T / F.DAY), s = T - day * F.DAY, h = s / 3600; if (!towns.has(n)) towns.set(n, fake(n)); return { clock: { clockMode: mode, year: 2027, month: 8, dayOfMonth: 19 + day + shift, zurichSecOfDay: s, speedMultiplier: 1 }, weather: { condition }, shared: { town: towns.get(n) }, townData: raw, tSec: T, mode: h > 21 || h < 6 ? 'night' : 'day', worldW: W, worldH: H, wScale: 9.09 / 4, toX: (u) => u * W, toY: (v) => v * H, inView: () => true, wind: { wx: 1, wy: 0, strength: 1 }, depthMgr: null }; };
  const run = (p, ctx) => { p.update(0.1, ctx); const l = p.getDrawables(cam, ctx); for (const d of l) d.draw(pencil()); return l; };
  { const p = make(), was = sheets; let k = 0; for (const c of [ctxAt(at(2, 21), 200, { shift: -9 }), ctxAt(at(2, 21), 200, { shift: 7 }), ctxAt(F.UP - 600), ctxAt(F.GONE + 60), ctxAt(at(2, 21), 200, { mode: 'deterministic' })]) k += run(p, c).length + p.getInspectables().length + p.getAudioSignals().length; check('nothing on other days', k === 0 && sheets === was); }
  const facts = (l) => JSON.stringify(l.filter((d) => d.wx).map((d) => [Math.round(d.wx * 10), Math.round(d.wy * 10)])), cards = new Map(), broken = []; let same = true;
  for (const T of [F.UP + 60, at(-1, 9), at(-1, 12), at(-1, 22), at(0, 10), F.READY + 60, at(0, 19), at(1, 0, 30), at(1, 12), at(1, 23), at(2, 1), at(2, 15), at(2, 17, 10), at(2, 21, 40), at(3, 1), at(3, 7), F.DOWN + 3000, F.GONE - 300]) {
    const p = make(), q = make(), one = run(p, ctxAt(T)), two = run(q, ctxAt(T)); same = same && facts(one) === facts(two) && one.length > 1; for (const d of one) if (!Number.isFinite(d.sortY)) broken.push(`sortY ${T}`);
    for (const c of p.getInspectables()) { cards.set(c.id, c); if (!c.title || !c.sub || !c.story || c.egg !== 'dorffest' || !Number.isFinite(c.wx + c.wy) || c.specs.some((s) => !s[1]) || /NaN|undefined/.test(JSON.stringify(c))) broken.push(c.id); }
  }
  check('the same moment looks the same twice', same); check('all cards, each with its texts', broken.length === 0 && ['main', 'stage', 'cars', 'carousel', 'jets', 'church', 'fire', 'tank', 'stand-grill', 'stand-bar'].every((v) => cards.has(`dorffest:${v}`)), `${cards.size} ${broken.join()}`);
  const guests = (T, n) => { const p = make(); run(p, ctxAt(T, n)); return p.getLivingCounts().dorffestGuests; }; check('as many guests as the town sends', guests(at(2, 20), 200) === 200 && guests(at(2, 15), 90) === 90 && guests(at(1, 12), 200) === 0 && guests(at(3, 5), 200) === 0, `after midnight ${guests(at(3, 0, 20), 0)}, at 01:30 ${guests(at(3, 1, 30), 0)}`);
  const night = guests(at(3, 0, 20), 0); check('after midnight the last ones stay a while', night > 20 && night < 90 && guests(at(3, 1, 30), 0) < night);
  const heard = {}, p = make(), hear = (a, b) => { for (let T = a; T < b; T += 0.05) { p.update(0.05, ctxAt(T)); for (const s of p.getAudioSignals()) if (s.sound && !s.soon) heard[s.sound] = (heard[s.sound] || 0) + (s.shot ? 1 : 0); } }; hear(at(2, 21, 1), at(2, 21, 5)); const songs = heard.fest_band; hear(at(2, 17, 1), at(2, 17, 2));
  check('one phrase of the band follows the other', songs >= 26 && songs <= 31, `${songs} in four minutes`); check('band, village music, carousel, dodgems, crowd', heard.fest_brass >= 6 && heard.fest_waltz > 8 && heard.fest_bump > 10 && heard.fest_horn >= 1 && 'crowd' in heard && Object.keys(heard).every((k) => KINDS[k]), JSON.stringify(heard));
  { const q = make(), c = ctxAt(at(1, 4)); q.update(0.1, c); check('and silence at night', q.getAudioSignals().length === 0); } { const q = make(), c = ctxAt(at(2, 20)); q.update(0.1, c); const taken = c.shared.schoolTaken; const d = ctxAt(at(2, 20), 200, { shift: 8 }); d.shared = c.shared; q.update(0.1, d); check('nobody plays ball where the festival stands, and again afterwards', taken === true && !c.shared.schoolTaken); }
  const wetOne = make(); check('it also works in the rain', run(wetOne, ctxAt(at(2, 21), 200, { condition: 'rain' })).length > 20);
}

console.log('music');
{
  const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, R = 8000, loud = (l, sec) => l.every((y) => { let m = 0; for (const v of y) { if (!Number.isFinite(v)) return false; m = Math.max(m, Math.abs(v)); } return m > 0.25 && m < 0.75 && Math.abs(y.length / R - sec - 0.3) < 0.01; });
  check('band, brass and organ sound and are none too loud', loud(band(R, seeded), BAR) && loud(brass(R, seeded), BAR) && loud(waltz(R, seeded), WALTZ)); const l = Array.from({ length: 60 }, (_, i) => tuneAt(i * BAR)); check('songs with an end and applause between them', l.filter((v) => v < 0).length >= 3 && l.every((v, i) => v !== 5 || l[i + 1] < 0));
}
{ const album = fs.readFileSync(path.join(DOCS, 'js/ui/album.js'), 'utf8'); check('it is in the album, with a picture', /id: 'dorffest', name: 'Dorffest'/.test(album) && /\n {2}dorffest: \(\) =>/.test(album)); }
console.log(failed ? `${failed} failed` : 'all ok'); process.exit(failed ? 1 : 0);
