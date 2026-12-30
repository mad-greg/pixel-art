#!/usr/bin/env node
/**
 * The Schnällschte Chilchberger, without a browser: on one Friday a year, put up and taken away piece by piece, fair races in which nobody jumps, leaves the lane or
 * runs faster than a child can, medals for the right ones, everything on open ground, spectators who are people of the town, and nothing on other days.
 *
 *   node tests/tier2_v28_sprint.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs'), read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0], load = (f) => import(path.join(DOCS, 'js', f + VER));
// a canvas that takes everything and draws nothing
const pencil = () => new Proxy({ globalAlpha: 1, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`${String(k)} is ${v}`); o[k] = v; return true; } });
let sheets = 0; globalThis.document = { createElement: () => { sheets++; const g = pencil(), c = { width: 0, height: 0, getContext: () => g }; g.canvas = c; return c; } };

const F = await load('sim/sprint_day.js'), { createSprintPlugin } = await load('living/plugins/sprint.js'), { KINDS } = await load('sound/kinds.js'), { createLand } = await load('nature/land.js');
const { createTown } = await load('town/town.js'), { createNet } = await load('town/net.js'), { openResidents } = await load('town/residents.js'), { createDays } = await load('town/days.js'), { dayInfo } = await load('town/calendar.js'), { dayNumber } = await load('town/buses.js');
let failed = 0; const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const raw = read('kilchberg_town.json'), town = createTown(raw), hm = (h, m = 0, s = 0) => h * 3600 + m * 60 + s;

console.log('day');
{
  const on = (y) => { const l = []; for (let i = 0; i < 365; i++) { const q = new Date(Date.UTC(y, 0, 1 + i)), c = { month: q.getUTCMonth() + 1, dayOfMonth: q.getUTCDate(), dayOfWeek: q.getUTCDay() }; if (F.isSprintDay(c)) { l.push(q.toISOString().slice(5, 10)); if (!dayInfo(dayNumber(y, c.month, c.dayOfMonth)).race) l.push('town says no'); } else if (dayInfo(dayNumber(y, c.month, c.dayOfMonth)).race) l.push('town says yes'); } return l.join(); };
  check('one Friday a year, in 2026 the real one, and the town knows it', on(2026) === '06-05' && on(2027) === '06-04' && on(2028) === '06-02', `${on(2026)} ${on(2027)} ${on(2028)}`);
  let wrong = 0; for (const o of F.THINGS) { let was = 0; for (let T = F.UP; T < F.READY; T += 60) { const b = F.built(o, T, 900); if (b < was) wrong++; was = b; } was = 1; for (let T = F.DOWN; T < F.GONE; T += 60) { const b = F.built(o, T, 900); if (b > was) wrong++; was = b; } }
  check('nothing at the start, all of it at noon, nothing left at the end', wrong === 0 && F.THINGS.every((o) => F.built(o, F.UP, 900) === 0 && F.built(o, F.READY - 1, 900) === 1 && F.built(o, F.GONE - 60, 900) === 0));
}

console.log('races');
{
  check('57 children, 30 races, two or three in each heat, four in each final', F.KIDS.length === 57 && F.RACES.length === 30 && F.RACES.every((q) => (q.final ? q.run.length === 4 : q.run.length === 3 || q.run.length === 2)), F.RACES.map((q) => q.run.length).join(''));
  check('heats from 17:00, finals from 18:30 every five minutes, medals after the last one', F.RACES[0].gun === hm(17) && F.RACES[20].gun === hm(18, 30) && F.RACES[29].gun === hm(19, 15) && F.PRIZE > F.RACES[29].gun + 200 && F.PRIZE_ENDS < F.CLOSES && F.RACES.every((q, i) => !i || q.gun - F.RACES[i - 1].gun >= 240));
  let jump = 0, lane = 0, late = 0, fast = 0, far = 0, early = 0, tooSoon = 0; const o = {}, last = {};
  for (const q of F.RACES) {
    if (new Set(q.run.map((r) => r.lane)).size !== q.run.length || q.run.some((r) => r.lane < 0 || r.lane >= F.LANES)) lane++;
    for (const r of q.run) { late = Math.max(late, Math.abs(F.metres(r, r.T) - F.FAR)); far = Math.max(far, F.START + F.metres(r, 60)); for (let t = 0; t < 14; t += 0.1) fast = Math.max(fast, F.speed(r, t)); if (F.metres(r, 0.15) > 0) early++; }
    q.run.forEach((r, i) => { last.l = undefined; for (let t = -165; t < q.last + 62; t += 0.1) { const p = F.runnerAt(q, i, q.gun + t, o); if (!p) { last.l = undefined; continue; } if (last.l !== undefined && p.alpha > 0.05) jump = Math.max(jump, Math.hypot(p.l - last.l, p.w - last.w)); last.l = p.l; last.w = p.w; if (t > 0 && t < r.T && Math.abs(p.w - F.laneW(r.lane)) > 0.01) lane++; if (t < 0 && t > -9 && p.does !== 'ready') tooSoon++; } });
  }
  check('everybody reaches the finish exactly at their time, in their own lane', late < 0.01 && lane === 0, `${late.toExponential(1)} m`); check('nobody starts early, and all stand ready before the clap', early === 0 && tooSoon === 0);
  check('no child is faster than a child', fast < 9.4 && F.RACES.every((q) => q.first > 7.6 && q.last < 15.5), `${fast.toFixed(1)} m/s`); check('they come to a stop before the path', far < 78.5, `${far.toFixed(1)} m`); check('nobody jumps', jump < 0.95, `${jump.toFixed(2)} m in 1/10 s`);
  const mean = (g) => g.kids.reduce((s, k) => s + k.time, 0) / g.kids.length; check('the older, the faster', F.GROUPS.every((g, i) => i < 2 || mean(g) < mean(F.GROUPS[i - 2])));
  check('the finals are for the fastest of the heats', F.GROUPS.every((g) => { const times = F.RACES.filter((q) => !q.final && q.group === g.no).flatMap((q) => q.run).sort((a, b) => a.T - b.T).slice(0, 4).map((r) => r.kid.no).sort().join(); return g.final.run.map((r) => r.kid.no).sort().join() === times; }));
  check('medals for the first three, the cup for the fastest girl and boy', F.GROUPS.every((g) => g.medals.length === 3 && g.medals[0].T <= g.medals[1].T && g.medals[1].T <= g.medals[2].T && g.medals[2].T <= Math.max(...g.final.run.map((r) => r.T))) && F.FASTEST[0].kid.girl && !F.FASTEST[1].kid.girl && F.FASTEST.every((f) => F.GROUPS.filter((g) => g.girls === f.kid.girl).every((g) => g.medals[0].T >= f.T)), F.FASTEST.map((f) => f.T).join(' '));
}

console.log('podium, warming up, helpers');
{
  let jump = 0, n = 0; const step = (f, a, b, d = 0.1) => { let was = null; for (let T = a; T < b; T += d) { const p = f(T); if (p && was && p.alpha > 0.05 && was.alpha > 0.05) jump = Math.max(jump, Math.hypot(p.l - was.l, p.w - was.w)); was = p && { ...p }; if (p) n++; } };
  for (let i = 0; i < 3; i++) step((T) => { const c = F.prizeAt(T); return c && c.on[i] ? F.winnerAt(c, i, {}) : null; }, F.PRIZE, F.PRIZE_ENDS); check('nobody jumps on the way to the podium', jump < 0.4 && n > 1000, `${jump.toFixed(2)} m`);
  const c = F.prizeAt(F.PRIZE + 60); check('three with a medal, the first one highest', [0, 1, 2].every((i) => F.winnerAt(c, i, {}).medal) && F.winnerAt(c, 0, {}).z > F.winnerAt(c, 1, {}).z && F.winnerAt(c, 1, {}).z > F.winnerAt(c, 2, {}).z);
  jump = 0; for (let i = 0; i < F.WARMING; i++) step((T) => F.warmingAt(i, T, {}), hm(17), hm(17, 10)); check('nor those who warm up', jump < 0.6, `${jump.toFixed(2)} m`);
  let out = 0; jump = 0; for (let i = 0; i < F.HELPERS; i++) for (const [a, b] of [[F.UP, F.READY], [F.DOWN + 1, F.GONE]]) for (let T = a; T < b; T += 5) { const p = F.helperAt(i, T, {}); if (p && !Number.isFinite(p.l + p.w + p.a)) out++; } check('helpers are always somewhere', out === 0);
}

console.log('places');
{
  const land = createLand(read('kilchberg_nature.json')); let off = 0, worst = ''; for (const o of [...F.THINGS, ...F.CROWD]) { const [x, y] = F.toTown(o.l, o.w), d = Math.abs(land.zAt(x, y) - F.groundAt(o.l, o.w)); if (d > off && Math.abs(o.w) > 3) { off = d; worst = `${o.l},${o.w}`; } } check('everything stands on the ground', off < 1.4, `${off.toFixed(2)} m at ${worst}`);
  const [l, w] = F.toRace(...F.toTown(12, 34)); check('there and back', Math.abs(l - 12) < 0.01 && Math.abs(w - 34) < 0.01);
  const boxes = [['tent', F.TENT, 6, 3.2], ['desk', F.DESK, 1.7, 1.15], ['timing', F.TIMING, 1.35, 1.1], ['podium', F.PODIUM, 1.6, 0.45], ...F.STANDS.map((s) => [s.kind, s, 1.7, 1.15])], hit = []; for (const g of F.CROWD) for (const m of g.all) for (const [n, o, L, W] of boxes) if (Math.abs(g.l + m.l - o.l) < L && Math.abs(g.w + m.w - o.w) < W) hit.push(n);
  check('nobody stands in the tent wall, a stall or on the track', hit.length === 0 && F.CROWD.every((g) => g.all.every((m) => Math.abs(g.w + m.w) > 2.9)), hit.join()); check('stalls, tent and tables do not touch', F.STANDS.every((s) => s.w - 1.45 > F.TENT.w + 3.6) && F.TABLES.every((t) => t.w > F.STANDS[0].w + 5));
}

console.log('people');
{
  const net = createNet(raw), pop = openResidents(read('kilchberg_citizens.json')), spot = (n) => ({ x: net.points.x[n], y: net.points.y[n] }), where = (p) => { if (p.startsWith('@')) { const d = net.doorByName.get(p.slice(1)); return d ? spot(d.node) : null; } if (p[0] === '+') return spot(Number(p.split('/').pop())); if (p[0] === '~') { const n = net.homeNode(p); return n < 0 ? null : spot(n); } const d = net.places[p]; return d && d.doors && d.doors.length ? spot(net.doors[d.doors[0]].node) : d && d.spots && d.spots.length ? spot(net.spots[d.spots[0]].node) : null; };
  check('both ways in are real places close by', F.DOORS.every((d) => { const n = Number(d.split('/').pop()), [l, w] = F.toRace(net.points.x[n], net.points.y[n]); return net.links[n] && net.links[n].length > 0 && l > -10 && l < 90 && w > -15 && w < 130; }));
  const days = createDays(pop, where, net.strolls()), count = (n) => { const h = Array(1440).fill(0); let all = 0, kids = 0; const starts = new Map(); for (const p of [...days.plan(n).values(), ...days.visitors(n)]) { const i = p.legs.findIndex((l) => l.to.startsWith('+Sprint')); if (i < 0) continue; all++; if (p.c.age > 4 && p.c.age < 16) kids++; const e = p.legs[i + 1] ? p.legs[i + 1].t / 60 : 1440, s = Math.floor(p.legs[i].t / 60); starts.set(s, (starts.get(s) || 0) + 1); for (let q = s + 5; q < e; q++) h[q]++; } return { h, all, kids, most: Math.max(...h), same: Math.max(0, ...starts.values()) }; };
  const n = dayNumber(2027, 6, 4), a = count(n), b = count(dayNumber(2026, 6, 5)), c = count(n + 7); check('families go there on that day only', a.all > 110 && a.all < 220 && a.kids > 50 && a.kids < 90 && b.kids > 40 && c.all === 0, `${a.all} people, ${a.kids} children, at most ${a.most} at once; in 2026 ${b.all}`);
  check('there by the first heat, still there for the finals, home in the evening', a.h[1035] > 30 && a.h[1110] > 80 && a.h[1290] < 12 && a.h[960] === 0, `${a.h[1035]} at 17:15, ${a.h[1110]} at 18:30, ${a.h[1290]} at 21:30`); check('not all set off in the same minute', a.same < a.all * 0.16, `${a.same} at most`);
  const s = F.spread(hm(18, 40), 130); check('room for all, most of them beside the track', s.track > 80 && s.track + s.yard > 125 && F.ZONES.track >= s.track, JSON.stringify(F.ZONES));
}

console.log('plugin');
{
  const make = () => { const p = createSprintPlugin(); p.init(); return p; }, W = 27971, H = 12293, cam = { scale: 1, dpr: 1 }, crowd = Array.from({ length: 150 }, () => ({ state: 'indoor', place: F.DOORS[0] })), full = Object.create(town, { life: { value: { people: crowd, guests: [] } } });
  const ctxAt = (T, { day = 4, dow = 5, mode = 'manual', condition = 'sunny' } = {}) => ({ clock: { clockMode: mode, year: 2027, month: 6, dayOfMonth: day, dayOfWeek: dow, zurichSecOfDay: T, speedMultiplier: 1 }, weather: { condition }, shared: { town: full }, townData: raw, tSec: T, mode: T > hm(21, 20) ? 'sunset' : 'day', worldW: W, worldH: H, wScale: 2.2728, toX: (u) => u * W, toY: (v) => v * H, inView: () => true, wind: { x: 1, y: 0 } });
  const run = (p, ctx) => { p.update(0.1, ctx); const l = p.getDrawables(cam, ctx); for (const d of l) d.draw(pencil()); return l; };
  { const p = make(), was = sheets; let k = 0; for (const c of [ctxAt(hm(18, 30), { day: 5, dow: 6 }), ctxAt(hm(18, 30), { day: 11 }), ctxAt(F.UP - 60), ctxAt(F.GONE + 60), ctxAt(hm(18, 30), { mode: 'deterministic' })]) k += run(p, c).length + p.getInspectables().length + p.getAudioSignals().length; check('nothing on other days', k === 0 && sheets === was); }
  const facts = (l) => JSON.stringify(l.filter((d) => d.wx).map((d) => [Math.round(d.wx * 10), Math.round(d.wy * 10)])), cards = new Map(), broken = []; let same = true;
  for (const T of [F.UP + 60, hm(10, 10), hm(11), hm(13), hm(16, 45), hm(17) - 20, hm(17, 0, 3), hm(17, 0, 20), hm(18, 30, 5), hm(18, 45, 9), hm(19, 26), hm(19, 50, 40), hm(20, 10), F.DOWN + 900, F.GONE - 60]) {
    const one = make(), two = make(), a = run(one, ctxAt(T)), b = run(two, ctxAt(T)); same = same && facts(a) === facts(b) && a.length > 1; for (const d of a) if (!Number.isFinite(d.sortY)) broken.push(`sortY ${T}`);
    for (const c of one.getInspectables()) { cards.set(c.id, c); if (!c.title || !c.sub || !c.story || c.egg !== 'sprint' || !Number.isFinite(c.wx + c.wy) || c.specs.some((s) => !s[1]) || /NaN|undefined/.test(JSON.stringify(c))) broken.push(c.id); }
  }
  check('the same moment looks the same twice', same); check('all cards, each with its texts', broken.length === 0 && ['main', 'yard', 'desk', 'podium', 'stand-grill', 'stand-cake', 'stand-snakes'].every((v) => cards.has(`sprint:${v}`)) && [...cards.keys()].some((k) => /runner/.test(k)), `${cards.size} ${broken.join()}`);
  { const p = make(); run(p, ctxAt(hm(18, 30, 2))); const a = p.getInspectables().find((c) => /runner/.test(c.id)); run(p, ctxAt(hm(18, 30, 5))); const b = p.getInspectables().find((c) => c.id === a.id); check('one can follow a runner', a.moves && b && Math.hypot(a.wx - b.wx, a.wy - b.wy) > 60); }
  { const p = make(), c = ctxAt(hm(18)); run(p, c); const held = c.shared.trackTaken, d = ctxAt(hm(18), { day: 5, dow: 6 }); d.shared = c.shared; run(p, d); check('nobody plays football beside the race, and again afterwards', held === true && !c.shared.trackTaken); }
  const heard = {}, p = make(); for (const [a, b] of [[hm(18, 29, 50), hm(18, 30, 25)], [F.PRIZE + 20, F.PRIZE + 100]]) for (let T = a; T < b; T += 0.05) { p.update(0.05, ctxAt(T)); for (const s of p.getAudioSignals()) if (s.sound) heard[s.sound] = (heard[s.sound] || 0) + (s.shot ? 1 : 0); }
  check('one clap at the start, one cheer at the finish, hands for the medals', heard.hammer === 1 && heard.cheer === 1 && heard.clap === 3 && 'crowd' in heard && Object.keys(heard).every((k) => KINDS[k]), JSON.stringify(heard));
  check('it also works in the rain', run(make(), ctxAt(hm(18, 30, 5), { condition: 'rain' })).length > 20);
}
{ const album = fs.readFileSync(path.join(DOCS, 'js/ui/album.js'), 'utf8'); check('it is in the album, with a picture', /id: 'sprint', name: 'Schnällschte Chilchberger'/.test(album) && /\n {2}sprint: \(\) =>/.test(album)); }
console.log(failed ? `${failed} failed` : 'all ok'); process.exit(failed ? 1 : 0);
