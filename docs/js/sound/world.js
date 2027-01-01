/**
 * What can be heard in Kilchberg at this moment: turns the state of the scenes into sources for the mixer.
 *
 * The scenes say what is there (a train with its speed, a goal, a boat at the pier), here it becomes sound: tyres that rise with the speed, brakes
 * before the platform, doors when it stands. Nothing is played by chance that is not in the picture as well.
 */
import { HARBOUR_BOATS } from '../sim/harbour_boats.js?v=33.13';
import { hashString } from '../sim/rng.js?v=33.13';
import { KIND } from '../nature/land.js?v=33.13';
import { dayNumber } from '../town/buses.js?v=33.13';
import { dayInfo } from '../town/calendar.js?v=33.13';
import { project } from '../town/net.js?v=33.13';
import { H_M, W_M } from './ear.js?v=33.13';

const part = (s) => hashString(String(s)) / 4294967296;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CHURCHES = [                                                     // belfry, and how high the bells are tuned
  { id: 'reformierte', u: 0.28999, v: 0.31105, bells: [0.62, 0.74, 0.83, 1] },
  { id: 'elisabeth', u: 0.4116, v: 0.3330, bells: [0.78, 0.93, 1.17], late: 7 },
  { id: 'ghei', u: 0.1754, v: 0.4976, bells: [1.05, 1.26], byHand: true },      // rings only when somebody taps the tower
];
const PULL_SEC = 26, PLACE = 56;                                       // metres between the places where talking people are counted
const SWING = [2.75, 2.4, 2.18, 1.92];                                 // a small bell swings faster than a big one
const SCHOOLS = [[0.537, 0.3755], [0.476, 0.507], [0.376, 0.392]]; // Alte Landstrasse, Dorfstrasse, Brunnenmoos

/** The boats at their moorings, a few together, for the halyards that tap at the masts. */
const HARBOURS = (() => {
  const list = [];
  for (const [u, v, , len, , , allYear] of HARBOUR_BOATS) { if (len < 6.5) continue; const c = list.find((q) => Math.hypot((q.u - u) * W_M, (q.v - v) * H_M) < 70); if (c) { c.n++; if (allYear) c.allYear++; } else list.push({ u, v, n: 1, allYear: allYear ? 1 : 0 }); }
  return list.filter((c) => c.n > 3).map((c, i) => ({ ...c, id: `harbour:${i}` }));
})();

export function createWorld() {
  const was = new Map(), pulled = new Map(), later = [], church = { at: null, next: [] };
  let lastT = null, lastSec = null, clockWas = null, wall = 0, first = true, road = null, roadOf = null, mown = null, mownDay = '';

  /** One pass of the clock: `now` runs evenly in seconds, `view` is what one sees, `facts` comes from the scenes. Returns { sources, still }. */
  function listen(ctx, facts, view, now) {
    const out = [], shared = ctx.shared || {}, clock = ctx.clock || {}, w = ctx.weather || {}, tSec = ctx.tSec, dt = clamp(now - wall, 0, 0.5); wall = now;
    const step = lastT === null ? 0 : tSec - lastT; lastT = tSec;
    const pace = Math.abs(Number.isFinite(clock.speedMultiplier) ? clock.speedMultiplier : 1), rush = pace > 8;
    const still = Math.abs(step) < 1e-6, calls = !still && !first && step > 0 && step < 1.2 && !rush;      // single sounds only when time runs as it should
    first = false;
    const invW = 1 / Math.max(1, ctx.worldW), invH = 1 / Math.max(1, ctx.worldH), all = rush ? 0.4 : 1;
    const cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2, wide = (view[2] - view[0]) * W_M;
    const shot = (id, sound, u, v, level = 1, more) => { if (calls) out.push({ id, sound, shot: true, u, v, level, ...more }); };
    const loop = (id, sound, u, v, level, rate = 1, moves = false, more) => { if (level > 0.01) out.push({ id, sound, u, v, level: level * all, rate, moves, ...more }); };
    const after = (sec, id, sound, u, v, level, more) => { if (calls) later.push({ at: now + sec, s: { id, sound, shot: true, u, v, level, ...more } }); };
    /** Something that happens now and then to somebody, `every` seconds on average. */
    const nowAndThen = (id, every, f) => { const k = `~${id}`, t = was.get(k); if (t === undefined) was.set(k, { seen: now, next: now + every * part(id), n: 0 }); else { t.seen = now; if (now >= t.next) { t.n++; t.next = now + every * (0.4 + 1.2 * part(`${id}|${t.n}`)); f(); } } };
    const before = (id, state) => { const p = was.get(id); state.seen = now; was.set(id, state); return p; };
    const far = (u, v) => Math.hypot((u - cx) * W_M, (v - cy) * H_M);

    const wet = w.condition === 'rain', snowing = w.condition === 'snow', snow = w.snowCover || 0, wind = Number.isFinite(w.windSpeedKmh) ? w.windSpeedKmh : 8;
    const sec = Number.isFinite(clock.zurichSecOfDay) ? clock.zurichSecOfDay : ctx.isNight ? 82800 : ctx.isSunset ? 70000 : 43200, hour = sec / 3600;
    const jumped = lastSec !== null && !rush && Math.abs(sec - lastSec) > 300; lastSec = sec;      // another hour was chosen: what is still singing belongs to the old one
    if (jumped) later.length = 0;
    const dow = Number.isFinite(clock.dayOfWeek) ? clock.dayOfWeek : 3, season = w.season || clock.season || 'summer', dry = !wet && !snowing && snow < 0.1;

    const stand = [];                                                 // who stands together in the scenes: { u, v, n, young }
    for (const f of facts) {
      if (f.what === 'gathering') { stand.push(f); continue; }
      if (f.sound) { if (!f.shot || !rush || f.always) out.push(f); continue; }
      const p = f.what === 'shore' ? null : before(`${f.what}:${f.id}`, { ...f });

      if (f.what === 'train') {
        const id = `train:${f.id}`, r = f.ratio, muffled = f.hidden ? 0.3 : 1, gone = p && Math.abs(p.mid - f.mid) > 0.2;
        if (f.express) loop(id, 'train_roll', f.u, f.v, muffled * Math.pow(r, 1.3), 0.74 + 0.28 * r, true);
        else {                                                         // an S-Bahn: a soft rush, and its motors, which one hears when it pulls away or slows down
          loop(id, 's_bahn', f.u, f.v, muffled * Math.pow(r, 1.4), 0.78 + 0.22 * r, true);
          loop(`${id}:motor`, 'emu', f.u, f.v, r > 0.02 ? muffled * Math.min(1, r * 6) * (0.5 + 0.5 * Math.min(1, r)) : 0, 0.3 + 0.8 * r, true);
        }
        if (!p || gone) continue;
        const coming = f.mid < f.stop && r > 0;
        if (coming && r < 0.4) loop(id, 'train_brake', f.u, f.v, muffled * (1 - r / 0.4) * Math.min(1, r * 14), 0.9 + 0.2 * r, true);      // the last metres
        if (f.stops && coming && p.toGo > 330 && f.toGo <= 330) shot('station', 'station_chime', f.su, f.sv, 1, { exact: true });
        if (f.dwelling && !p.dwelling) { shot(id, 'train_air', f.u, f.v, 0.9); after(1.1, id, 'train_door', f.u, f.v, 0.9); }
        if (f.dwelling && p.dwell < 0.78 && f.dwell >= 0.78) shot(id, 'door_beep', f.u, f.v, 1, { exact: true });
        if (f.dwelling && p.dwell < 0.88 && f.dwell >= 0.88) shot(id, 'train_door', f.u, f.v, 1);
        if (!f.express && !f.dwelling && p.dwelling) shot(id, 'depart', f.u, f.v, 1, { exact: true, variant: 0, follow: id });
        if (!f.express && coming && f.stops && p.ratio > 0.985 && r <= 0.985) shot(id, 'depart', f.u, f.v, 0.8, { exact: true, variant: 1, follow: id });
      } else if (f.what === 'boat') {
        const id = `boat:${f.id}`, r = f.ratio;
        if (f.kind === 'zsg_steamer') {
          loop(id, 'ship_engine', f.u, f.v, f.docked ? 0.35 : 0.45 + 0.55 * r, 0.8 + 0.25 * r, true);
          loop(`${id}:bow`, 'shore', f.u, f.v, 0.7 * r, 1.25, true);
          if (p && ((!f.docked && p.docked) || (f.approaching && !p.approaching))) shot(id, 'ship_horn', f.u, f.v, 1, { exact: true, follow: id });
        } else if (f.kind === 'motorboat') loop(id, 'boat_motor', f.u, f.v, 0.25 + 0.75 * r, 0.72 + 0.42 * r, true);
        else if (f.kind === 'sailboat') loop(id, 'rigging', f.u, f.v, 0.35 * clamp(wind / 20, 0.2, 1), 1, true);
      } else if (f.what === 'shore') {
        const s = `shore:${f.id}`, lively = clamp(0.5 + wind / 45, 0.5, 1.15);
        loop(s, 'shore', f.u, f.v, lively * (0.85 + 0.15 * Math.sin(now * 0.23 + f.seed * 40)), 0.94 + 0.12 * f.seed);
        if (far(f.u, f.v) < 60 + wide * 0.6) nowAndThen(s, 9 - 4 * lively, () => out.push({ id: s, sound: 'wave', shot: true, u: f.u, v: f.v, level: (0.5 + 0.5 * f.seed) * lively }));
      } else if (f.what === 'pitch') {
        if (!p) continue;
        if (f.kicks > p.kicks) shot(f.id, 'ball', f.u, f.v, 0.6 + 0.6 * (f.power || 0.5));
        if (f.whistles > p.whistles) shot(f.id, 'whistle', f.u, f.v, 1);
        if (f.goals > p.goals) { shot(f.id, 'cheer', f.u, f.v, 1); after(2.5, f.id, 'clap', f.u, f.v, 0.7); }
        loop(f.id, 'children', f.u, f.v, 0.22);
      } else if (f.what === 'court') {
        if (p && f.swing > p.swing + 0.05) shot(f.id, 'racket', f.u, f.v, 0.8 + 0.3 * part(f.swing + now));
      } else if (f.what === 'bath') {
        const b = f.id === 'seebad' ? 'bath' : `bath:${f.id}`;
        loop(b, 'children', f.u, f.v, clamp(f.swimmers / 14, 0, 0.9)); loop(`${b}:talk`, 'people', f.u - 0.006, f.v - 0.008, clamp(f.swimmers / 18, 0, 0.8));
        if (f.swimmers > 0) nowAndThen(`${b}:splash`, 60 / f.swimmers, () => shot(b, 'splash', f.u + 0.004 * part(now), f.v + 0.003, 0.45));
        if (f.diver && p && p.dive < 0.56 && f.dive >= 0.56 && f.dive < 0.7) shot('diver', 'splash', f.du, f.dv, 1);
      } else if (f.what === 'shell') {                                 // fireworks: the light first, then the bang
        const lag = far(f.u, f.v) / 343 / 3;
        const at = { x: f.x, y: f.y, z: f.z };
        if (!f.burst && !(p && p.n === f.n)) shot(f.id, 'whoosh', f.u, f.v, 0.7, at);
        if (f.burst && p && p.n === f.n && !p.burst) after(lag, f.id, 'bang', f.u, f.v, Math.min(1.1, 0.7 + 0.35 * f.big), { ...at, rate: 1.12 - 0.22 * f.big });
      } else if (f.what === 'fountain') loop(`fountain:${f.id}`, 'fountain', f.u, f.v, 1, 0.92 + 0.16 * part(f.id));
    }

    // ---- streets
    const sim = shared.trafficSim, veh = sim && sim.getDrawableVehicles ? sim.getDrawableVehicles(ctx.worldW, ctx.worldH, ctx.wScale) : null, tyre = wet || w.wetness > 0.4 ? 'car_wet' : 'car_tyre';
    const drive = (item, bus) => {
      const v = item.of; if (!v || !item.pos) return;
      const u = item.pos.wx * invW, q = item.pos.wy * invH, fast = v.v || 0, r = fast / 13.9, id = `road:${v.id}`, a = item.alpha === undefined ? 1 : item.alpha, h = part(v.id);
      const p = before(id, { v: fast, halt: !!v.halt, u, q, own: !!(v.look && v.look.me), kind: v.kind, a }), push = p && dt > 0 && step > 0 ? clamp((fast - p.v) / Math.max(0.05, step), -3, 3) : 0;
      if (v.kind === 'bike') { loop(id, 'bike_wheel', u, q, clamp(r * 1.6, 0, 1) * a, 0.7 + r * 0.7, true); if (p && push < -1.2 && fast > 1.5) nowAndThen(`${id}:bell`, 40, () => shot(id, 'bike_bell', u, q, 0.9)); return; }
      const heavy = v.kind === 'truck' ? 1.35 : v.kind === 'van' ? 1.1 : 1, highway = item.corridor === 'a3_motorway';
      if (v.kind === 'moped') { loop(id, 'car_tyre', u, q, 0.2 * r * a, 1.2, true); if (!item.sector) loop(id, 'moto', u, q, (0.35 + 0.5 * r) * a, 0.72 + 0.5 * r, true); return; }
      loop(id, tyre, u, q, (highway ? 0.11 : 1) * heavy * Math.pow(r, 1.5) * a, clamp(0.72 + 0.3 * r, 0.7, 1.35) / Math.sqrt(heavy), true, highway ? { group: 'traffic' } : null);
      if (bus) {
        loop(id, 'bus_engine', u, q, (0.42 + 0.3 * r + 0.45 * Math.max(0, push)) * a, 0.78 + 0.3 * r + 0.1 * Math.max(0, push), true);
        if (p && v.halt && !p.halt) { shot(id, 'bus_air', u, q, 0.9); after(0.9, id, 'bus_door', u, q, 1); } else if (p && !v.halt && p.halt) { shot(id, 'bus_door', u, q, 0.9); after(1.0, id, 'bus_air', u, q, 0.5); }
      } else if (!highway && (h > 0.28 || heavy > 1)) loop(id, 'car_engine', u, q, heavy * (0.3 + 0.55 * Math.max(0, push) + 0.12 * (1 - Math.min(1, r))) * a, (0.8 + 0.5 * r + 0.12 * Math.max(0, push)) / heavy, true);
      if (!p && fast < 1.5 && v.look && v.look.me && a < 0.95) { shot(id, 'car_door', u, q, 0.9); if (h > 0.28) after(1.0, id, 'car_start', u, q, 0.8); }
    };
    if (veh) {
      for (const b of veh.buses) drive(b, true);
      for (const k of ['cars', 'citizenCars', 'postalVans', 'postalScooters', 'duty', 'own', 'cyclists', 'citizenBikes']) for (const c of veh[k] || []) drive(c, false);
      const lanes = shared.town && shared.town.net && shared.town.net.motorway;
      if (lanes && lanes.length && roadOf !== shared.town) { roadOf = shared.town; road = []; const o = {}; for (const L of lanes) for (let s = 60; s < L.len; s += 160) { L.line.at(s, 0, o); project(o.x, o.y, o.z, o); road.push({ u: o.u, v: o.v }); } }
      if (road) { const day = hour > 6 && hour < 20 ? 1 : hour > 5 && hour < 23 ? 0.6 : 0.25; [...road].sort((a, b) => far(a.u, a.v) - far(b.u, b.v)).slice(0, 3).forEach((q) => loop(`a3:${road.indexOf(q)}`, 'motorway', q.u, q.v, day * (wet ? 1.1 : 0.9), 1)); }
    }
    // ---- people: talk where several stand together, children, dogs
    // everybody counts for the places around them, the more the nearer: so a crowd that walks on is handed over without a jump, and a market is one crowd
    const town = shared.town, groups = new Map(), P = {};
    const join = (u, v, n, young, stays = false) => {                  // who does not walk on counts for one place only
      const at = (q) => (stays ? Math.round(q) : q), x = at((u * W_M) / PLACE), y = at((v * H_M) / PLACE), i = Math.floor(x), j = Math.floor(y);
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
        const s = (a ? x - i : 1 - x + i) * (b ? y - j : 1 - y + j), k = `${i + a},${j + b}`; if (!(s > 0)) continue; let g = groups.get(k); if (!g) groups.set(k, g = { id: k, n: 0, young: 0, u: 0, v: 0 });
        g.n += s * n; g.young += s * young; g.u += s * (n + young) * u; g.v += s * (n + young) * v;
      }
    };
    if (town && town.walkers) for (const m of town.walkers.all) {
      if (m.gone || m.hidden || m.alpha < 0.3) continue;
      project(m.x, m.y, m.z, P);
      const u = P.u, v = P.v, look = m.look || {}, d = far(u, v);
      if (d > wide + 350) continue;
      const child = look.role === 'schoolkid' || look.child || look.age < 13; join(u, v, child ? 0 : look.hasDog ? 0.5 : 1, child ? 1 : 0);
      if (look.hasDog) nowAndThen(`dog:${m.id}`, 38, () => { const big = part(m.id) > 0.45; shot(`dog:${m.id}`, big ? 'dog_big' : 'dog_small', u, v, 0.9, { rate: 0.9 + 0.2 * part(`${m.id}v`) }); if (part(`${m.id}${now}`) > 0.5) after(0.9, `dog:${m.id}`, big ? 'dog_big' : 'dog_small', u, v, 0.8); });
    }
    for (const f of stand) if (far(f.u, f.v) < wide + 350) join(f.u, f.v, f.n || 0, f.young || 0, !!f.stays);
    for (const g of groups.values()) {                                 // twice as many people are 3 dB louder; a handful who walk past each other do not talk
      const c = g.n + g.young, u = g.u / c, v = g.v / c, big = clamp((g.n - 35) / 50, 0, 1);
      loop(`crowd:${g.id}`, 'people', u, v, clamp((g.n - 4) / 4, 0, 1) * Math.sqrt((g.n / 12) * (1 - big))); loop(`many:${g.id}`, 'crowd', u, v, Math.sqrt((g.n / 200) * big));
      loop(`young:${g.id}`, 'children', u, v, clamp((g.young - 1.5) / 2, 0, 1) * Math.sqrt(Math.min(g.young, 30) / 8));
    }
    const hasDate = Number.isInteger(clock.year) && Number.isInteger(clock.month) && Number.isInteger(clock.dayOfMonth);
    const lessons = hasDate
      ? dayInfo(dayNumber(clock.year, clock.month, clock.dayOfMonth)).lessons
      : (dow > 0 && dow < 6 && season !== 'none' && !(clock.month === 7 || (clock.month === 8 && clock.day < 18) || (clock.month === 12 && clock.day > 22)));
    if (lessons && !wet && !ctx.isNight && ((hour > 9.92 && hour < 10.25) || (dow !== 3 && hour > 15.0 && hour < 15.25))) SCHOOLS.forEach(([u, v], i) => loop(`school:${i}`, 'children', u, v, 1.6));

    // ---- gardens, workshop, harbour
    if (dry && season !== 'winter' && dow > 0 && ((hour > 8.5 && hour < 12) || (hour > 13.5 && hour < (dow === 6 ? 17 : 19))) && shared.land && town) {
      const day = `${clock.year || ''}-${clock.month || ''}-${clock.day || dow}`;
      if (mownDay !== day) {
        mownDay = day; mown = []; const lawns = shared.land.cells[KIND.LAWN];
        for (let i = 0; i < (dow === 6 ? 5 : 2) && lawns.length; i++) { const k = 2 * Math.floor((part(`${day}:${i}`) * lawns.length) / 2), x = lawns[k], y = lawns[k + 1]; project(x, y, shared.land.zAt(x, y), P); mown.push({ u: P.u, v: P.v, h: 8.5 + part(`${day}h${i}`) * 9 }); }
      }
      (mown || []).forEach((m, i) => { if (hour > m.h && hour < m.h + 0.7) loop(`mower:${i}`, 'mower', m.u + 0.0012 * Math.sin(now * 0.12), m.v + 0.001 * Math.sin(now * 0.31), 0.8, 1); });
    }
    const gusts = 0.65 + 0.35 * Math.sin(now * 0.31) * Math.sin(now * 0.117 + 1);
    for (const h of HARBOURS) { const boatsHere = season === 'winter' ? h.allYear : h.n; if (boatsHere > 0) loop(h.id, 'rigging', h.u, h.v, clamp((wind / 22) * gusts, 0.12, 1.1) * clamp(boatsHere / 12, 0.2, 1)); }
    if (dry && dow > 0 && dow < 6 && (season === 'spring' || season === 'autumn') && ((hour > 7.5 && hour < 11.8) || (hour > 13 && hour < 17)) && HARBOURS.length) nowAndThen('yard', 7, () => { for (let i = 0; i < 4; i++) after(i * 0.62, 'yard', 'hammer', HARBOURS[0].u, HARBOURS[0].v, 0.7); });

    // ---- weather: all around
    const rain = wet ? clamp(0.35 + (w.precipMm || w.precipitationMm || 2) / 7, 0.4, 1) : 0, up = clamp(wide / 2200, 0, 1), aloft = view[4] || 0, all2 = { wide: true, u: cx, v: cy };
    loop('sky:rain', 'rain', cx, cy, rain * (1 - 0.45 * up), 1, false, all2);
    loop('sky:drip', 'rain_drip', cx, cy, rain * (1 - up) * 0.8, 1, false, all2);
    loop('sky:wind', 'wind', cx, cy, Math.pow(wind / 48, 1.25) * gusts * (0.8 + 0.5 * up) + 0.05 + 0.1 * up, 0.85 + wind / 160, false, all2);
    // high above, the single sounds melt into the hum of the town: streets first, below them voices and water, by the hour of the day
    const busy = hour >= 6.5 && hour < 20 ? (dow === 0 ? 0.7 : 1) : hour >= 5.5 && hour < 23 ? 0.6 : 0.32, hush = snow > 0.35 ? 0.65 : 1;
    if (aloft > 0) {
      loop('sky:hum', 'hum', cx, cy, aloft * busy * hush, 1, false, all2);
      loop('sky:roads', 'motorway', cx, cy, aloft * busy * hush, 0.82, false, { ...all2, loud: 39, cut: 750, group: 'hum' });
      loop('sky:lake', 'shore', cx, cy, aloft, 0.8, false, { ...all2, loud: 34, cut: 1100, group: 'hum' });
      if (hour > 7 && hour < 21.5 && !wet) loop('sky:voices', 'people', cx, cy, aloft * busy, 0.9, false, { ...all2, loud: season === 'winter' ? 36 : 39, cut: 1300, group: 'hum' });
    }
    if (w.wmoCode >= 95 || (wet && season === 'summer' && (w.precipMm || 0) > 6)) nowAndThen('sky:thunder', 26, () => out.push({ id: 'sky', sound: 'thunder', shot: true, level: 0.5 + 0.5 * part(now), ...all2, pan: part(now * 3) * 1.2 - 0.6 }));

    // ---- bells that somebody rings by tapping the tower: one after another, then they swing out
    for (const c of CHURCHES) {
      const p = shared.bellPulls && shared.bellPulls[c.id], r = pulled.get(c.id);
      if (p && (!r || r.no !== p.no) && Math.abs(tSec - p.at) < 6) pulled.set(c.id, { no: p.no, from: r && now - r.from < PULL_SEC ? r.from : now, end: now + PULL_SEC, next: r && now < r.end ? r.next : c.bells.map((_, i) => now + 0.05 + (c.bells.length - 1 - i) * 1.3) });
      const q = pulled.get(c.id); if (!q) continue;
      if (now > q.end) { pulled.delete(c.id); continue; }
      out.push({ id: c.id, sound: 'bell', shot: true, told: true, u: c.u, v: c.v, level: 1 });
      c.bells.forEach((rate, i) => {
        if (now < q.next[i] || now > q.end - 3 - i) return;
        const T = SWING[i + 4 - c.bells.length], left = clamp((q.end - now) / 9, 0.25, 1);
        out.push({ id: `${c.id}:${i}`, sound: 'bell', shot: true, exact: true, always: true, u: c.u, v: c.v, level: 0.62 * left * (0.86 + 0.14 * part(`${c.id}${i}${q.next[i]}`)), rate });
        q.next[i] = Math.max(now, q.next[i] + T * (0.99 + 0.02 * part(`${q.next[i]}${i}`)));
      });
    }
    // ---- bells: strokes of the clock, and ringing
    if (ctx.bell && ctx.bell.ringing) {
      const live = clock.clockMode === 'live' || clock.clockMode === 'manual', in60 = sec % 3600, minuteOf = ((sec / 60) % 15) * 60;
      const strikes = live && !(dow === 0 && hour >= 9.75 && hour < 10) && !(Math.floor(hour) === 11 && in60 < 200) && !(Math.floor(hour) === (season === 'winter' ? 17 : 18) && in60 < 200);
      const quarter = Math.floor(in60 / 900), from = clockWas;
      for (const c of CHURCHES) {
        if (c.byHand || pulled.has(c.id)) continue;
        out.push({ id: c.id, sound: 'bell', shot: true, told: true, u: c.u, v: c.v, level: ctx.bell.envelope });
        if (strikes) {                                                 // one, two, three double strokes for the quarters; the hour is counted on the big bell
          const n = quarter ? quarter * 2 : ((Math.floor(hour) + 11) % 12) + 1;
          for (let i = 0; i < n; i++) { const at = 0.6 + (quarter ? Math.floor(i / 2) * 2.6 + (i % 2) * 0.9 : i * 2.2) + (c.late || 0) * 0.35; if (from !== null && !rush && from < at && minuteOf >= at && minuteOf - from < 3) out.push({ id: c.id, sound: 'bell', shot: true, exact: true, u: c.u, v: c.v, level: 0.8, rate: quarter ? c.bells[i % 2 ? 1 : 2] : c.bells[0] }); }
        } else c.bells.forEach((rate, i) => {                          // the bells come in one after another, the smallest first, each in its own swing
          const k = `${c.id}:${i}`, T = SWING[i + 4 - c.bells.length]; let r = was.get(`ring:${k}`);
          if (!r) r = { next: now + (c.bells.length - 1 - i) * 2.6 * (live ? 1 : 0.35) + (live ? c.late || 0 : 0) + 0.05 };
          r.seen = now; was.set(`ring:${k}`, r);
          if (now >= r.next && !rush) { out.push({ id: k, sound: 'bell', shot: true, exact: true, u: c.u, v: c.v, level: 0.62 * Math.max(0.25, ctx.bell.envelope) * (0.86 + 0.14 * part(`${k}${r.next}`)), rate }); r.next += T * (0.99 + 0.02 * part(`${r.next}${k}`)); if (r.next < now) r.next = now + T; }
        });
      }
      clockWas = minuteOf;
    } else clockWas = 0;

    // who parks shuts the door
    for (const [id, p] of was) {
      if (p.seen === now) continue;
      if (id.startsWith('road:') && now - p.seen < 0.5 && p.own && p.v < 1.5 && p.kind === 'car') shot(id, 'car_door', p.u, p.q, 1);
      if (id.startsWith('~') ? now - p.seen > 60 : true) was.delete(id);
    }

    for (let i = later.length - 1; i >= 0; i--) if (later[i].at <= now) { if (now - later[i].at < 1) out.push(later[i].s); later.splice(i, 1); }
    return { sources: out, still, jumped };
  }
  return { listen, reset() { was.clear(); later.length = 0; lastT = null; first = true; } };
}
