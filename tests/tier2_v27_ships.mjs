/**
 * The ships of the ZSG without a browser: every call of the timetable is kept to the second, the ship lies at the pier before it leaves, the ships keep clear of the stage, of
 * one another and stay on the lake, and the paddle steamers go by without stopping. The times are those of the published timetable.
 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../docs'), V = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8'))[0], load = (f) => import(pathToFileURL(path.join(DOCS, 'js', f)).href + V);
const [{ createVesselSim }, { createDefaultKilchbergRegistry }, T, L, { createVesselsPlugin }] = await Promise.all(['sim/vessel_sim.js', 'specs/registry.js', 'sim/ship_timetable.js', 'sim/lake_events.js', 'living/plugins/vessels.js'].map(load));
let failed = 0; const check = (what, ok, more = '') => { if (!ok) failed++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${more === '' ? '' : `  (${more})`}`); };
const hm = (t) => `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`, list = (a) => a.map(hm).join(' ');

console.log('the timetable');
const every = (a, b, m) => Array.from({ length: b - a + 1 }, (_, i) => `${a + i}:${m}`).join(' ');
for (const [name, y, m, d, south, north] of [
  ['a Wednesday in July', 2027, 7, 14, every(10, 19, '57'), every(11, 20, '02')], ['the first day of the season', 2026, 4, 3, every(10, 19, '57'), every(11, 20, '02')], ['the last day of the season', 2026, 10, 18, every(10, 19, '57'), every(11, 20, '02')],
  ['a Wednesday in January', 2027, 1, 6, '12:57', '12:02 15:02'], ['a Sunday in January', 2027, 1, 3, '11:57 12:57 13:57', '12:02 15:02 16:02 17:02'], ['a day between the years', 2026, 12, 29, '', '11:02 12:02 13:02 15:02 16:02 17:02'],
]) { const p = T.shipsOn(y, m, d); check(name, list(p.south) === south && list(p.north) === north, `${p.south.length + p.north.length} calls`); }

console.log('on the lake');
const reg = createDefaultKilchbergRegistry(), sim = createVesselSim(JSON.parse(fs.readFileSync(path.join(DOCS, 'data/kilchberg_animations.json'))), reg);
const run = (y, m, d, dow, season) => {
  const left = { south: [], north: [] }, was = {}; let apart = 1e9, air = 0, leap = 0, turned = 0, stops = 0, near = 0, sails = 1e9;
  for (let t = 8 * 3600; t < 21 * 3600; t += 1) {
    if (t % 3600 > 1500 && t % 3600 < 2100) { for (const k in was) delete was[k]; continue; }
    const weather = { season, condition: 'sunny', temperatureC: season === 'winter' ? 3 : 24 }; sim.updateToTime(t, 'day', null, { clockMode: 'live', year: y, month: m, dayOfMonth: d, dayOfWeek: dow, zurichSecOfDay: t, hours: t / 3600, speedMultiplier: 1, season }, reg, weather);
    const ships = sim.getVessels().filter((v) => v.kind === 'zsg_steamer' && v.visible);
    for (const v of ships) {
      const x = L.xOf(v.u), yy = L.yOf(v.v), o = was[v.id]; if (L.toEdge(x, yy) < -1) air++; if (v.isDocked && !v.stops) stops++;
      if (o && o.t === t - 1) { leap = Math.max(leap, Math.hypot(v.xM - o.x, v.yM - o.y)); turned = Math.max(turned, Math.abs(Math.atan2(o.dx * v.dirY - o.dy * v.dirX, o.dx * v.dirX + o.dy * v.dirY))); if (o.docked && !v.isDocked) left[v.to].push(t); }
      if (v.isDocked) near = Math.max(near, Math.hypot(v.u - 0.5856, (v.v - 0.5862) / 2) * 3000);
      was[v.id] = { t, x: v.xM, y: v.yM, dx: v.dirX, dy: v.dirY, docked: v.isDocked };
      for (const w of sim.getVessels()) if (w !== v && w.visible) { const D = Math.hypot(w.xM - v.xM, w.yM - v.yM); if (w.kind === 'zsg_steamer') apart = Math.min(apart, D); else { const ax = w.xM - v.xM, ay = w.yM - v.yM, l = Math.max(0, Math.abs(ax * v.dirX + ay * v.dirY) - 25), q = Math.max(0, Math.abs(ax * v.dirY - ay * v.dirX) - 6); sails = Math.min(sails, Math.hypot(l, q)); } }
    }
  }
  return { left, apart, air, leap, turned, stops, near, sails };
};
for (const [name, ...day] of [['weekday in July', 2027, 7, 14, 3, 'summer'], ['Sunday in July', 2027, 7, 18, 0, 'summer'], ['Sunday in January', 2027, 1, 3, 0, 'winter']]) {
  const p = T.shipsOn(day[0], day[1], day[2]), r = run(...day), kept = ['south', 'north'].every((k) => r.left[k].length === p[k].length && r.left[k].every((t, i) => Math.abs(t - p[k][i]) <= 1));
  check(`${name}: every ship leaves on time`, kept, `${r.left.south.length} to Thalwil, ${r.left.north.length} to Zurich`); check('at the landing stage', r.near < 12, r.near.toFixed(1)); check('two ships never come close', r.apart > 60, `${r.apart.toFixed(0)} m`);
  check('other boats give way', r.sails > 4, `${r.sails.toFixed(1)} m`); check('nobody sails beyond the edge of the model', r.air === 0, r.air); check('smoothly', r.leap < 9 && r.turned < 0.09, `${r.leap.toFixed(1)} m and ${r.turned.toFixed(3)} rad in a second`); check('the long cruise and the paddle steamers do not stop', r.stops === 0);
}

console.log('beside the pier');
{
  // the outline of the hull as painted, 35 x 6.8 m, turned to the nearest painted heading, against the row of posts of the landing stage
  const [a, b] = T.POSTS, l = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l, turn = Math.PI / 128;
  const gap = (v) => { let g = 1e9; const at = Math.atan2(v.dirY, v.dirX); for (const e of [-turn, 0, turn]) { const c = Math.cos(at + e), s = Math.sin(at + e); for (let h = -17.5; h <= 17.5; h += 1.25) for (const w of [-1, 1]) {
    const half = 3.4 * w * Math.min(1, ((17.5 - h) / 10.5) ** 0.62), x = v.xM + c * h - s * half - a[0], y = v.yM + s * h + c * half - a[1], along = x * dx + y * dy; if (along > -4 && along < 28) g = Math.min(g, x * dy - y * dx - 0.26);
  } } return g; };
  const clear = { north: 1e9, south: 1e9 }, lies = {}, none = { g: 1e9 };
  for (const [to, h, m] of [['south', 14, 57], ['north', 15, 2]]) for (let t = h * 3600 + m * 60 - 150; t < h * 3600 + m * 60 + 60; t += 0.25) {
    sim.updateToTime(t, 'day', null, { clockMode: 'live', year: 2027, month: 7, dayOfMonth: 12, dayOfWeek: 1, zurichSecOfDay: t, hours: t / 3600, speedMultiplier: 1, season: 'summer' }, reg, { season: 'summer', condition: 'sunny', temperatureC: 24 });
    for (const v of sim.getVessels()) if (v.kind === 'zsg_steamer' && v.visible && v.to === to && v.stops) { clear[to] = Math.min(clear[to], gap(v)); if (v.isDocked) lies[to] = gap(v); }
  }
  for (let t = 0; t < 1200; t += 0.5) { sim.updateToTime(t, 'day', null, { clockMode: 'deterministic' }, reg, { season: 'summer', condition: 'sunny', temperatureC: 24 }); for (const v of sim.getVessels()) if (v.kind === 'zsg_steamer' && v.visible) none.g = Math.min(none.g, gap(v)); }
  for (const to of ['south', 'north']) check(`the hull never touches the stage, coming and leaving ${to}`, clear[to] > 0 && clear[to] < 5, `${clear[to].toFixed(2)} m`);
  const { HARBOUR_BOATS } = await load('sim/harbour_boats.js'), { uvToMeters } = await load('sim/spatial.js'), ship = JSON.parse(fs.readFileSync(path.join(DOCS, 'data/kilchberg_animations.json'))).ships[0], moored = HARBOUR_BOATS.map((h) => uvToMeters(h[0], h[1])); let room = 1e9;
  for (const l of [T.lane(ship, 0.5327, 0, false), T.lane(ship, 0.5327, 70, true), T.berthed(ship, 0.5327)]) for (const q of l.pts) { const p = uvToMeters(q[0], q[1]); for (const m of moored) room = Math.min(room, Math.hypot(m.xM - p.xM, m.yM - p.yM)); }
  check('the way keeps clear of the moored boats', room > 13, room.toFixed(1));
  check('it lies close enough to step across', Object.values(lies).length === 2 && Object.values(lies).every((g) => g < 0.9), Object.values(lies).map((g) => g.toFixed(2)).join(', ')); check('nor without a clock', none.g > 0 && none.g < 5, none.g.toFixed(2));
}

console.log('cards and album');
{
  const at = (h, d = 12, dow = 1) => ({ worldW: 27971, worldH: 12293, wScale: 1, tSec: 5, mode: 'day', animData: JSON.parse(fs.readFileSync(path.join(DOCS, 'data/kilchberg_animations.json'))), specs: reg, shared: {}, weather: { condition: 'sunny', temperatureC: 24, season: 'summer' }, clock: { clockMode: 'live', year: 2027, month: 7, dayOfMonth: d, dayOfWeek: dow, zurichSecOfDay: h * 3600, hours: h, speedMultiplier: 1, season: 'summer' }, toX: (u) => u, toY: (v) => v, inView: () => false });
  const cards = (h) => { const p = createVesselsPlugin(), c = at(h); p.init(c); p.update(0, c); p.getDrawables({ scale: 1, dpr: 1, width: 1, height: 1, offsetX: 0, offsetY: 0 }, c); return p.getInspectables(c).filter((q) => /^zsg/.test(q.id)); };
  const pier = cards(14.945)[0], steam = cards(12 + 50 / 60).find((q) => q.id === 'zsg_ds_stadt_zuerich');
  check('the card tells when the ship leaves', pier && pier.specs.some((s) => s[0] === 'Leaves at' && s[1] === '14:57') && /pier/.test(pier.sub), pier && pier.sub);
  check('the paddle steamer of the riddle comes at 12:50', !!steam && /paddle/i.test(steam.sub) && Math.hypot(steam.wx / 27971 - 0.612, steam.wy / 12293 - 0.661) < 0.01, steam && `${(steam.wx / 27971).toFixed(3)}, ${(steam.wy / 12293).toFixed(3)}`);
}
console.log(failed ? `\n${failed} FAILED` : '\nall ok'); process.exit(failed ? 1 : 0);
