#!/usr/bin/env node
/**
 * Rowing crews in the morning and people on paddle boards, without a browser: they keep to the rules of the lake, stay clear of each other, of moored boats
 * and of the ship, move without a leap, and are out only when real ones would be.
 *
 *   node tests/tier2_v27_rowing.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs'), load = (f) => import(path.join(DOCS, 'js', f)), json = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const R = await load(`sim/rowing.js${VER}`), { lane } = await load(`sim/ship_timetable.js${VER}`), { createRowingPlugin } = await load(`living/plugins/rowing.js${VER}`), { HARBOUR_BOATS } = await load(`sim/harbour_boats.js${VER}`), D = await load(`sim/seebad_day.js${VER}`);
const { createLand, LAKE_Z } = await load(`nature/land.js${VER}`), { unproject } = await load(`town/net.js${VER}`), { KINDS } = await load(`sound/kinds.js${VER}`);
let failed = 0;
const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const W = 27971 * 0.11, H = 12293 * 0.22, land = createLand(json('kilchberg_nature.json')), day = (month, dayOfMonth, dayOfWeek, sec = 0) => ({ clockMode: 'live', month, dayOfMonth, dayOfWeek, zurichSecOfDay: sec, speedMultiplier: 1 });
const wet = (x, y) => { const o = unproject(x / W, y / H, LAKE_Z, {}); return land.isWater(o.x, o.y); }, boats = HARBOUR_BOATS.map((b) => [b[0] * W, b[1] * H]), clear = (x, y) => Math.min(...boats.map((b) => Math.hypot(b[0] - x, b[1] - y)));
/** Metres to the shore: only the shore of Kilchberg counts, not the edge of the picture. */
const ashore = (x, y) => { if (x > 2840 || x < 1000) return 99; for (let r = 4; r < 260; r += 4) for (let a = 3.3; a < 6.2; a += 0.16) if (!wet(x + Math.cos(a) * r, y + Math.sin(a) * r)) return r; return 260; };
const inside = (q) => q.x > 0 && q.x < W && q.y < H;

console.log('the crews');
{
  let near = 1e9, leap = 0, turn = 0, moored = 1e9, coachMoored = 1e9, side = 1e9, dry = 0, most = 0, up = [1e9, 0], down = 1e9, most5 = 0;
  for (const [m, d, w] of [[6, 13, 0], [7, 23, 5], [4, 10, 6], [9, 27, 0]]) {
    const list = R.crewsOf(day(m, d, w)), was = new Map(); most = Math.max(most, list.length);
    for (let t = R.OPEN; t < R.SHUT; t += 3) {
      const now = []; let out = 0;
      for (const p of list) {
        const q = R.crewAt(p, t, {}); if (!q) { was.delete(p.id); continue; } now.push([p.id, q]); out++;
        const o = was.get(p.id); if (o && inside(q)) { leap = Math.max(leap, Math.hypot(q.x - o.x, q.y - o.y) / 3); turn = Math.max(turn, Math.acos(Math.min(1, q.dx * o.dx + q.dy * o.dy))); } was.set(p.id, q);
        if (inside(q)) moored = Math.min(moored, clear(q.x, q.y));
        const c = R.coachAt(p, t, {}); if (c) { now.push([`${p.id}:boat`, c]); if (inside(c)) { coachMoored = Math.min(coachMoored, clear(c.x, c.y)); if (!wet(c.x, c.y) && c.x < 2900) dry++; } if (inside(q) && Math.abs(p.out.s(t - p.t0) - p.out.turn) > 170) { side = Math.min(side, q.dx < 0 ? (q.x - c.x) * -q.dy + (q.y - c.y) * q.dx < 0 ? 1 : -1 : (q.x - c.x) * -q.dy + (q.y - c.y) * q.dx > 0 ? 1 : -1); } }
        if (p.id === 'eight:0' && t % 15 === 0) { const s = ashore(q.x, q.y); if (s < 99 || s > 99) { if (q.stage === 'up' || q.stage === 'glides') up = [Math.min(up[0], s), Math.max(up[1], s)]; if (q.stage === 'down' && p.out.s(t - p.t0) > p.out.turn + 160) down = Math.min(down, s); } }
      }
      most5 = Math.max(most5, out);
      for (let i = 0; i < now.length; i++) for (let j = 0; j < i; j++) if (now[i][0].slice(0, 7) !== now[j][0].slice(0, 7) || !now[i][0].startsWith('eight')) near = Math.min(near, Math.hypot(now[i][1].x - now[j][1].x, now[i][1].y - now[j][1].y));
    }
  }
  check('crews never come close to each other', near > 9.5, `${near.toFixed(1)} m`); check('a boat moves without a leap', leap < 6.2 && turn < 0.42, `${leap.toFixed(1)} m/s, ${turn.toFixed(2)} rad in 3 s`);
  check('outside the moored boats', moored > 20 && coachMoored > 11, `${moored.toFixed(0)} m, motorboat ${coachMoored.toFixed(0)} m`); check('the motorboat stays on the water, on the side of the shore', dry === 0 && side === 1, `${dry}, ${side}`);
  check('along the shore on the way up, far out on the way back', up[0] >= 28 && down >= 150, `from ${up[0]} m; from ${down} m`); check('some boats, not a regatta', most5 >= 2 && most5 <= 9, `${most} in a morning, ${most5} at once`);
}
{
  const p = R.crewsOf(day(6, 13, 6)).find((q) => q.id === 'eight:0'), T = p.t0 + p.out.T, stages = new Set(), rates = []; let calls = 0, on = false, quiet = 0, aims = 1;
  for (let t = p.t0; t < T; t += 0.5) { const q = R.crewAt(p, t, {}), c = R.coachAt(p, t, {}); stages.add(q.stage); if (q.stage !== 'rests' && q.stage !== 'glides') rates.push(q.rate); if (c.calls && !on) calls++; on = c.calls; if (!c.calls) quiet++; aims = Math.min(aims, Math.hypot(...c.aim)); }
  check('steady work, hard strokes, gliding, a break', stages.size === 4 && Math.max(...rates) > 27 && Math.max(...rates) < 32, Math.max(...rates).toFixed(1)); check('the trainer calls now and then, never without a pause', calls > 60 && calls < 130 && quiet > 700, calls); check('the eight is back within half an hour', p.out.T < 1500, Math.round(p.out.T));
  check('the same second, the same picture', JSON.stringify(R.crewAt(p, p.t0 + 321.5, {})) === JSON.stringify(R.crewAt(p, p.t0 + 321.5, {})));
}
const has = (m, d, w) => R.crewsOf(day(m, d, w)).some((p) => p.coach);
check('the eight trains from April to September', has(4, 1, 4) && has(6, 13, 0) && has(9, 30, 4) && !has(3, 20, 6) && !has(10, 5, 2) && R.crewsOf(day(1, 10, 0)).length === 0); check('nobody trains on the day of the Seeüberquerung', R.crewsOf(day(8, 9, 0)).length === 0 && has(8, 8, 6));
check('nobody rows before it is light, except the eight with its motorboat', [[4, 10], [6, 13], [9, 27]].every(([m, d]) => R.crewsOf(day(m, d, 6)).every((p) => p.coach || p.t0 >= { 4: 6.8, 6: 5.75, 9: 7.05 }[m] * 3600)));
check('not in a storm, in fog or in heavy rain', R.isRough({ windSpeedKmh: 50 }) && R.isRough({ condition: 'foggy' }) && R.isRough({ precipitationMm: 6 }) && !R.isRough({ condition: 'sunny', temperatureC: 14, windSpeedKmh: 8, precipitationMm: 0 }));

console.log('paddle boards');
{
  const painted = json('kilchberg_animations.json').ships.find((s) => s.id === 'zsg_ms_helvetia'), ways = [[0, false], [70, true]].map(([o, b]) => lane(painted, 0.5327, o, b).pts.filter((_, i) => i % 4 === 0).map((p) => [p[0] * W, p[1] * H])), toShip = (x, y) => { let m = 1e9; for (const ship of ways) for (let i = 1; i < ship.length; i++) { const [a, b] = [ship[i - 1], ship[i]], l = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, u = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / l)); m = Math.min(m, Math.hypot(x - a[0] - u * (b[0] - a[0]), y - a[1] - u * (b[1] - a[1]))); } return m; };
  const buoys = D.BUOYS.map(([e, n]) => { const q = D.at(e, n); return [q.u * W, q.v * H]; }); let fast = 0, ferry = 1e9, swim = 1e9, moored = 1e9, dry = 0;
  for (const b of R.BAYS) { const T = b.laps * b.lap; let o = null; for (let u = b.from ? -16 : 0; u < T + (b.from ? 16 : 0); u += 1) for (const s of [1.7]) { const q = R.boardAt(b, u, T, s, {}); if (o) fast = Math.max(fast, Math.hypot(q.x - o.x, q.y - o.y)); o = q; if (!inside(q)) continue; ferry = Math.min(ferry, toShip(q.x, q.y)); swim = Math.min(swim, ...buoys.map((p) => Math.hypot(p[0] - q.x, p[1] - q.y))); moored = Math.min(moored, clear(q.x, q.y)); if (u > 5 && u < T - 5 && q.x < 2900 && !wet(q.x, q.y)) dry++; } }
  check('a board moves no faster than somebody can paddle', fast < 2.3, `${fast.toFixed(2)} m/s`); check('clear of the way of the ship, of the Seebad and of moored boats', ferry > 25 && swim > 30 && moored > 8, [ferry, swim, moored].map((v) => v.toFixed(0)).join(', ')); check('always on the water', dry === 0, dry);
}
const hot = { condition: 'sunny', temperatureC: 27, precipitationMm: 0, windSpeedKmh: 6, wmoCode: 0, season: 'summer' }, ctx = (c, w, t = 5, mode = 'day') => ({ clock: c, weather: w, mode, tSec: t, shared: {} });
const count = (c, w, mode) => { const p = createRowingPlugin(); p.init(); p.update(0, ctx(c, w, 5, mode)); return p.getLivingCounts(); };
const mean = (m, h, w, wd) => { let n = 0; for (let d = 1; d <= 28; d++) n += count(day(m, d, wd ?? d % 7, h * 3600 + d * 30), w).paddlers; return n / 28; };
{
  const a = mean(7, 15, hot, 6), b = mean(7, 15, hot, 2), c = mean(7, 9, hot, 6), e = mean(5, 15, { ...hot, temperatureC: 19 }, 6);
  check('many on a hot Saturday, fewer on a Tuesday, in the morning and in May', a > 8 && a <= 18 && b < a && c < a * 0.5 && e < a * 0.5, [a, b, c, e].map((v) => v.toFixed(1)).join(', '));
  check('nobody at night, in rain, in the cold or in winter', count(day(7, 17, 6, 23 * 3600), hot, 'night').paddlers === 0 && mean(7, 15, { ...hot, condition: 'rainy', precipitationMm: 1 }) === 0 && mean(7, 15, { ...hot, temperatureC: 12 }) === 0 && mean(1, 14, { ...hot, temperatureC: 4, season: 'winter' }) === 0);
  check('nobody in the way of the Seeüberquerung', count(day(8, 9, 0, 9.5 * 3600), hot).paddlers === 0 && [12, 13, 14, 15].some((h) => count(day(8, 9, 0, h * 3600), hot).paddlers > 0));
}

console.log('in the app');
{
  const p = createRowingPlugin(), list = []; let voices = 0, oars = 0, guests = null; p.init(); const shared = { vesselSim: { setGuests: (at, scene) => { if (scene === 'rowing') guests = at; } } };
  for (let i = 0; i <= 3000; i++) { const t = 6.4 * 3600 + i / 10; p.update(0.1, { ...ctx(day(6, 13, 6, t), hot, 100 + i / 10), shared }); for (const s of p.getAudioSignals()) { list.push(s.sound); if (s.sound === 'megaphone') voices++; if (s.id.startsWith('rowing:eight') && s.sound === 'oar') oars++; } }
  check('one hears oars, the motor and now and then the megaphone', voices > 12 && voices < 40 && oars > 60 && list.includes('boat_motor'), `${voices} calls, ${oars} strokes in five minutes`); check('every sound is known', [...new Set(list)].every((s) => KINDS[s])); check('other boats keep clear', guests && guests(6.45 * 3600).some((g) => g.id === 'crew:eight:0') && guests(6.45 * 3600).some((g) => g.id === 'coach:eight:0'));
  const index = JSON.parse(fs.readFileSync(path.join(DOCS, 'assets/sound/index.json'), 'utf8')); check('there are several calls', index.megaphone && index.megaphone.at.length >= 5); p.update(0.1, ctx({ clockMode: 'deterministic' }, hot, 40)); check('a fixed picture has paddlers and no crews', p.getLivingCounts().rowingBoats === 0 && p.getLivingCounts().paddlers > 3, p.getLivingCounts().paddlers);
  const album = fs.readFileSync(path.join(DOCS, 'js/ui/album.js'), 'utf8'); check('it is in the album, with a picture', /id: 'rowing', name: 'The rowing eight'/.test(album) && /\n  rowing: \(\) =>/.test(album));
}
console.log(failed ? `${failed} FAILED` : 'all ok'); process.exit(failed ? 1 : 0);
