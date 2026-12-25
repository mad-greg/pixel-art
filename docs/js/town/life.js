/**
 * What moves the town: the plans of the thousand residents, neighbours and visitors, the bus timetable, the trains, the post and
 * the traffic that only passes through. Everything here decides who goes where and when; roads.js and walkers.js carry it out.
 */
import { WAY } from './net.js?v=20.1';
import { SIZES } from './roads.js?v=20.1';

export const COATS = ['#c53030', '#2b6cb0', '#2f855a', '#d69e2e', '#6b46c1', '#dd6b20', '#334155', '#2c7a7b', '#b83280', '#4a5568', '#1e40af', '#0f766e'];
const TOPS = ['#ef4444', '#06b6d4', '#eab308', '#10b981', '#f97316', '#38bdf8'];
const BAGS = ['#ef4444', '#3b82f6', '#eab308', '#10b981', '#ec4899', '#8b5cf6'];
const HAIRS = ['#2d241c', '#5c4028', '#8a6842', '#3a3430', '#b89458', '#cbd5e1'];
const DOGS = ['#9c6b3b', '#4a3728', '#d4b483', '#2d2d2d', '#b87a4b'];
const PANTS = ['#1e293b', '#263040', '#334155', '#1f2937', '#2b3a4a'];
export const UMBRELLAS = ['#1e293b', '#dc2626', '#0284c7', '#059669', '#d97706', '#7c3aed', '#334155', '#be123c'];
export const SCARVES = ['#dc2626', '#f59e0b', '#e2e8f0', '#0284c7', '#10b981', '#be185d'];

const DAY = 86400;
const NAMES = {
  poi_coop_kilchberg: 'Coop', poi_post_kilchberg: 'Post office', poi_hallenbad_hochweid: 'Hallenbad Hochweid', poi_tc_kilchberg: 'Tennis club', poi_sportplatz_hochweid: 'Sportplatz Hochweid',
  poi_stockengut: 'Stockengut', poi_bakery_dorf: 'Village bakery', poi_cafe_chez_fritz: 'Chez Fritz', poi_cf_meyer_haus: 'C.F. Meyer-Haus', poi_bahnhof: 'Kilchberg station', poi_lindt_plaza: 'Lindt Home of Chocolate',
  poi_seebad: 'Seebad', poi_sanatorium: 'Sanatorium', poi_kirche: 'Reformed church', poi_st_elisabeth: 'St. Elisabeth', poi_gemeindehaus: 'Gemeindehaus', poi_schulhaus_dorf: 'Schulhaus Dorf',
  poi_schulhaus_brunnenmoos: 'Schulhaus Brunnenmoos', poi_schulhaus_alte_landstr: 'Schulhaus Alte Landstrasse', poi_campus_kilchberg: 'Campus Kilchberg', poi_morfanlage: 'Morfanlage',
  poi_navillepark: 'Navillepark', poi_sulzergut: 'Sulzergut', poi_bendlikon_pier: 'Bendlikon pier', poi_fountain_kirche: 'Church square', poi_fountain_cf_meyer: 'Village fountain', poi_fountain_bahnhof: 'Station square',
};
export const placeName = (poi) => NAMES[poi] || (poi && poi.startsWith('poi_res_') ? poi.slice(8).replace(/(^|_)(\w)/g, (m, a, b) => (a ? ' ' : '') + b.toUpperCase()) : 'Kilchberg');

export function hash(a, b = 0) {
  let h = 2166136261 ^ b;
  if (typeof a === 'string') for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a.charCodeAt(i), 16777619); else h = Math.imul(h ^ a, 16777619);
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return h >>> 0;
}
const part = (h) => (h % 100003) / 100003;

export function createLife(net, roads, walkers, rnd) {
  const { lanes, points, drives, spots, places, doors } = net;
  const pickOf = (a) => a[Math.floor(rnd() * a.length) % a.length];
  const lane = (id) => lanes[id];
  let now = 0;                         // running seconds of the simulation
  let sec = 0;                         // second of the day
  let day = 1;
  let env = { through: 1, people: 1, leisure: 1, night: 0, wet: 0, cold: false, snow: false, season: 'summer', quick: false, rails: null };

  // ---- places ------------------------------------------------------------------------------------------------------------
  const at = (n) => ({ x: points.x[n], y: points.y[n], z: points.z[n] });
  const bays = drives.filter((d) => d.bay);
  for (const d of drives) {
    const e = d.line.at(d.line.len, 0, {});
    d.x = e.x; d.y = e.y; d.z = e.z; d.tx = e.tx; d.ty = e.ty;
    d.name = d.door ? d.door.name : '';
  }
  const drivesOf = new Map();
  for (const d of drives) if (d.name) { if (!drivesOf.has(d.name)) drivesOf.set(d.name, []); drivesOf.get(d.name).push(d); }
  const footOf = (d) => (d.foot === undefined ? (d.foot = net.nearPoint(d.x, d.y, 30)) : d.foot);
  const benches = spots.filter((s) => s.tag === 'bench' || s.tag === 'table');
  const inLanes = lanes.filter((L) => !L.fast && net.gates.has(L.from)), outLanes = lanes.filter((L) => !L.fast && net.gates.has(L.to));
  const weight = (L) => (L.road.rank >= 6 ? 12 : L.road.rank >= 5 ? 2.2 : 0.25);
  const pickLane = (list, r, only = 0) => { let s = 0; for (const L of list) if (L.road.rank >= only) s += weight(L); s *= r; for (const L of list) if (L.road.rank >= only) { s -= weight(L); if (s < 0) return L; } return list[0]; };

  const doorOf = (poi, h) => { const p = places[poi]; if (p && p.doors && p.doors.length) return doors[p.doors[h % Math.min(2, p.doors.length)]]; return null; };
  const quarter = new Map();           // doors around a place, for people who live or work near it
  function doorNear(poi, h) {
    let list = quarter.get(poi);
    if (!list) {
      const p = places[poi], c = p && p.doors ? at(doors[p.doors[0]].node) : { x: 0, y: 0 };
      list = doors.filter((d) => Math.hypot(points.x[d.node] - c.x, points.y[d.node] - c.y) < 170);
      if (!list.length) list = doors;
      quarter.set(poi, list);
    }
    return list[h % list.length];
  }
  const freeSpot = (list, x, y, far) => { let best = null, bd = far; for (const s of list) { if (s.taken) continue; const d = Math.hypot(s.x - x, s.y - y) * (0.6 + 0.8 * rnd()); if (d < bd) { bd = d; best = s; } } return best; };

  // ---- on foot -------------------------------------------------------------------------------------------------------------
  const release = (w) => { if (w.spot) { w.spot.taken = null; w.spot = null; } };
  function go(w, node, end, share = 0, often = false) {
    release(w);
    const path = walkers.route(w.node, node, often);
    if (!path) { walkers.fade(w, w.lost || null); return 0; }
    const len = walkers.lengthOf(path);
    w.node = node;
    if (!path.length) { end(w); return 0; }
    walkers.walk(w, path, end, share * len);
    return len;
  }
  function sit(w, s, seconds, end) {
    const p = at(s.node), seat = s.tag === 'bench' || s.tag === 'table';
    s.taken = w; w.spot = s; w.node = s.node;
    walkers.stay(w, s.x, s.y, p.z, s.look, seat ? 'sit' : 'stand', now + seconds, (q) => { release(q); end(q); });
  }
  const lookOf = (h, role) => ({
    role, h, coatCol: role === 'jogger' ? TOPS[h % 6] : COATS[h % 12], pantsCol: PANTS[(h >>> 4) % 5], hairCol: HAIRS[(h >>> 7) % (role === 'schoolkid' ? 5 : 6)], bagCol: role === 'schoolkid' ? BAGS[(h >>> 9) % 6] : null,
    hatCol: null, hasDog: role === 'dog_walker', dogCol: DOGS[(h >>> 11) % 5], hasStroller: role === 'stroller_parent',
    partnerCoat: role === 'couple' || (role === 'schoolkid' && (h & 1024)) ? COATS[(h >>> 13) % 12] : null, partnerHair: HAIRS[(h >>> 15) % 5],
  });

  // ---- vehicles --------------------------------------------------------------------------------------------------------------
  const waiting = [];                  // vehicles that want to come in as soon as there is room
  const paint = (h) => { let c = h % 997; while (c % 29 === 17 || c % 11 === 4 || c % 13 === 7) c++; return c; };      // no fire engines, no post, no gold
  function arrive(make, L, s, v = 9) { waiting.push({ make, L, s, v, since: now }); }
  function letIn() {
    for (let i = waiting.length - 1; i >= 0; i--) {
      const q = waiting[i];
      if (now - q.since > 150) { waiting.splice(i, 1); if (q.lost) q.lost(); continue; }
      if (q.L.taken === now || !roads.free(q.L, q.s, 5, q.v)) continue;
      q.L.taken = now;
      waiting.splice(i, 1);
      const v = q.make();
      if (v) roads.occupy(v);
    }
  }
  function toDrive(from, d) {
    let best = null, bl = 1e9;
    for (const l of [d.road * 2, d.road * 2 + 1]) {
      const ids = roads.route(from, l);
      if (!ids) continue;
      let c = 0; for (const k of ids) c += k < 0 ? net.turns[-1 - k].len : lane(k).len;
      if (c < bl) { bl = c; best = ids; }
    }
    return best;
  }
  function fromDrive(d, to, into) {
    let best = null, bl = 1e9;
    for (const l of [d.road * 2, d.road * 2 + 1]) {
      const near = roads.laneOfDrive(d, l), back = near.s - (near.right ? 4.6 : 5.6);
      if (back < 1.4 || near.s > lane(l).len - 0.5 || lane(l).fast) continue;
      const ids = into ? toDrive(l, into) : roads.route(l, to);
      if (!ids || (into && ids.length === 1)) continue;
      let c = near.right ? 0 : 60; for (const k of ids) c += k < 0 ? net.turns[-1 - k].len : lane(k).len;
      if (c < bl) { bl = c; best = ids; }
    }
    return best;
  }
  /** Out of a driveway backwards and away; false when there is no way. */
  function driveOff(d, look, to, into, end) {
    const ids = fromDrive(d, to, into);
    if (!ids) return null;
    if (into && !roads.chainInto(ids, 0, into, SIZES.car[0])) return null;
    const v = roads.make('car', look);
    if (into) into.taken = true;
    if (!roads.backOut(v, d, ids, end, undefined, into)) { if (into) into.taken = false; return null; }
    d.car = null; d.taken = true;
    return v;
  }
  const parkIn = (d, look, done) => ({ type: 'drive', park() { d.taken = false; d.car = look; if (done) done(d); } });

  /** From outside the town into a driveway. */
  function driveHome(gate, d, look, done, share = 0) {
    const ids = toDrive(gate.id, d);
    if (!ids) return null;
    const path = roads.chainInto(ids, 0, d, SIZES.car[0]);
    if (!path) return null;
    d.taken = true;
    const make = () => { const v = roads.make('car', look); v.v = 8; return roads.enter(v, path, 0.5, parkIn(d, look, done)); };
    return startAt(path, make, gate, share);
  }

  /** Puts a vehicle that is already under way somewhere along its path, or lets it come in at the start. */
  const SPOT = {};
  function startAt(path, make, L, share) {
    if (share <= 0) { arrive(make, L, 0.5); return true; }
    let S = share * path[path.length - 1].b;
    for (let tries = 0; tries < 8; tries++, S += 17) {
      const p = path.find((q) => q.a <= S && q.b > S);
      if (!p) break;
      if (p.type !== 'lane' || S - p.a < 14 || p.b - S < 12 || !roads.free(p.obj, S - p.o, 6, 7)) continue;
      p.line.at(S - p.o, 0, SPOT);
      if (roads.all.some((c) => c.L > 8 && c.at && Math.hypot(c.at.x - SPOT.x, c.at.y - SPOT.y) < 32)) continue;      // room around buses and lorries
      const v = make();
      v.S = v.S0 = S; v.k = path.indexOf(p); v.v = Math.min(p.obj.limit * 0.8, Math.sqrt(2 * 1.5 * Math.max(0.5, p.b - S - 2)));
      while (v.halts.length && v.halts[0].S < S + 14) v.halts.shift();
      roads.occupy(v); v.at = { x: SPOT.x, y: SPOT.y };
      return true;
    }
    arrive(make, L, 0.5);
    return true;
  }

  const costOf = (ids) => { let c = 0; for (const k of ids) c += k < 0 ? net.turns[-1 - k].len : lane(k).len; return c; };
  const dearOf = (ids) => { let c = 0; for (const k of ids) c += k < 0 ? net.turns[-1 - k].len : lane(k).len * (lane(k).road.hw < 2.6 && lane(k).road.rank < 6 ? 5 : 1); return c; };
  /** One way through several places in turn ({ road, s }), and out by the lane `last`: the pieces, and where on them each place lies. */
  function wayVia(cur, marks, last = null, long = false) {
    const ids = [cur], where = [];
    for (const m of last ? [...marks, { last }] : marks) {
      let best = null, bl = 1e9;
      for (const l of m.last ? [m.last.id] : [m.road.id * 2, m.road.id * 2 + 1]) {
        if (!m.last && !lane(l).main) continue;
        for (const ti of lane(cur).turns) {
          const rest = roads.route(net.turns[ti].dst, l, long);
          if (!rest) continue;
          const c = net.turns[ti].len + (long ? dearOf(rest) : costOf(rest));
          if (c < bl) { bl = c; best = [-1 - ti, ...rest]; }
        }
      }
      if (!best) return null;
      ids.push(...best); cur = best[best.length - 1];
      if (!m.last) where.push([ids.length - 1, cur % 2 ? lane(cur).len * (1 - m.s / m.road.len) : m.s]);
    }
    return { ids, where };
  }

  // ---- vehicles with a task: refuse lorries, sweepers, ploughs, coaches -----------------------------------------------------------
  const duties = new Map();
  let wantedDuties = [], dutyKey = '';
  /** [{ id, kind, look, streets: [names], every, dwell, stopAt, guests }] as long as they should be under way. */
  function setDuties(list) { wantedDuties = list; dutyKey = list.map((d) => d.id).join(); }
  function dutyWay(d, n) {
    const gates = [], marks = [];
    for (const name of d.streets) {
      const list = net.roads.filter((r) => r.name === name && r.len > 40 && lane(r.id * 2).main && lane(r.id * 2 + 1).main).sort((a, b) => b.len - a.len).slice(0, 2);
      if (n % 2) list.reverse();
      for (const r of list) marks.push({ road: r, s: r.len / 2 });
    }
    if (n % 2) marks.reverse();
    const near = d.streets.length ? inLanes.filter((L) => L.road.name === d.streets[0] && L.road.rank >= 5 && L.road.hw > 2.6) : [];
    const first = near.length ? near[n % near.length] : pickLane(inLanes, part(hash(d.id, n)), 5);
    for (const L of outLanes) if (L.road.rank >= 5 && L.road.hw > 2.6 && L.road !== first.road) gates.push(L);
    let last = null;
    for (const L of gates) if (d.streets.includes(L.road.name) && Math.hypot(points.x[L.to] - points.x[first.from], points.y[L.to] - points.y[first.from]) > 600) last = L;
    if (!last) last = pickOf(gates);
    const w = wayVia(first.id, last.road.name === first.road.name && marks.every((m) => m.road.name === first.road.name) ? [] : marks, last, d.kind !== 'car' && d.kind !== 'van');
    return w ? { path: roads.chain(w.ids, 0, -1), first } : null;
  }
  function onDutyNow(share = 0) {
    for (const d of wantedDuties) {
      let q = duties.get(d.id);
      if (!q) duties.set(d.id, q = { n: hash(d.id, Math.floor(sec / 1800)) % 2, v: null, coming: false, rest: 0 });
      if ((q.v && q.v.state !== 'gone') || q.coming || (share <= 0 && now < q.rest)) continue;
      const w = dutyWay(d, q.n++);
      if (!w) { q.rest = now + 60; continue; }
      const len = w.path[w.path.length - 1].b, halts = [];
      if (d.stopAt) {                                                   // a coach stops where the buses do
        for (const st of stops.values()) if (st.poi === d.stopAt) { const p = w.path.find((x) => x.type === 'lane' && x.obj === st.L); if (p && !halts.length) halts.push({ S: p.o + st.m + 3.2, dwell: d.dwell, st, name: st.name, coach: d.guests || 0 }); }
      } else if (d.every) {
        for (let S = 45 + 20 * part(hash(d.id)); S < len - 40; S += d.every) { const p = w.path.find((x) => x.a <= S && x.b > S); if (p && p.type === 'lane' && p.obj.road.rank < 6 && S - p.a > 14 && p.b - S > 16) halts.push({ S, dwell: d.dwell, name: p.obj.road.name || 'Kilchberg', pass: true }); }
      }
      const make = () => { const v = roads.make(d.kind, { group: 'duty', id: d.id, duty: d, label: d.look.label }); v.v = 5; if (d.push) v.push = d.push; v.halts = halts.map((h) => ({ ...h })); q.v = v; q.coming = false; v.left = () => { q.rest = now + 40; }; return roads.enter(v, w.path, 0.5, { type: 'gate' }); };
      q.coming = true;
      startAt(w.path, make, w.first, share > 0 ? 0.04 + 0.86 * part(hash(d.id, Math.floor(sec / 300))) : 0);
      const wait = waiting[waiting.length - 1];
      if (q.coming && wait && wait.make === make) wait.lost = () => { q.coming = false; };
    }
  }

  // ---- vehicles that follow somebody's own plan --------------------------------------------------------------------------------------
  /** The driveway of a house, kept free for its own car. */
  function ownDrive(name) { const d = (drivesOf.get(name) || [])[0]; if (d) { d.own = true; d.owner = null; d.car = null; } return d || null; }
  /** A free place to park near a point, for a car that stays a while. */
  function parkNear(x, y, far = 260) {
    let best = null, bd = far;
    for (const b of drives) if ((b.bay || !b.owner) && !b.taken && !b.own) { const e = Math.hypot(b.x - x, b.y - y) * (b.bay ? 0.55 : 1) + (b.car ? 60 : 0); if (e < bd) { bd = e; best = b; } }
    return best;
  }
  /** A car goes from one place to another; done() when it stands there. */
  function carTrip(look, from, to, done, share = 0) {
    if (to.car && !to.car.me) to.car = null;
    if (share > 0) {
      let best = null, bl = 1e9;
      for (const l of [from.road * 2, from.road * 2 + 1]) { const ids = toDrive(l, to), c = ids && ids.length > 1 ? costOf(ids) : 1e9; if (c < bl) { bl = c; best = ids; } }
      const path = best && roads.chainInto(best, Math.min(from.s, lane(best[0]).len * 0.6), to, SIZES.car[0]);
      if (path) {
        to.taken = true;
        const o = { v: null };
        startAt(path, () => { const v = roads.make('car', look); v.v = 6; o.v = v; return roads.enter(v, path, 0.5, parkIn(to, look, done)); }, lane(best[0]), share);
        return o;
      }
    }
    const v = driveOff(from, look, null, to, parkIn(to, look, done));
    return v ? { v } : null;
  }
  /** A bicycle from a place out of the town, or home from there. */
  function bikeTrip(look, home, gate, out, done, share = 0) {
    const r = net.nearRoad(home.x, home.y, 90, (q, s) => s > 8 && s < q.len - 8 && lane(q.id * 2).main && lane(q.id * 2 + 1).main);
    if (!r) return null;
    let best = null, bl = 1e9;
    for (const i of [0, 1]) {
      const l = r.road.id * 2 + i, ids = out ? roads.route(l, gate.id) : roads.route(gate.id, l), s = i ? lane(l).len - r.s : r.s;
      if (!ids) continue;
      const c = costOf(ids) - (out ? s : lane(l).len - s);
      if (c < bl) { bl = c; best = { ids, s }; }
    }
    if (!best) return null;
    const path = out ? roads.chain(best.ids, best.s, -1) : roads.chain(best.ids, 0, best.s), o = { v: null };
    const make = () => { const v = roads.make('bike', look); v.v = 3; v.fadeIn = 3; o.v = v; v.left = done; return roads.enter(v, path, 0.6, out ? { type: 'gate' } : { type: 'stop', done }); };
    if (share > 0) startAt(path, make, lane(best.ids[0]), share); else waiting.push({ make, L: lane(best.ids[0]), s: (out ? best.s : 0) + 0.6, v: 3, since: now, lost: done });
    return o;
  }
  /** The street that leaves the town nearest to a point. */
  function gateNear(x, y, out) { let best = null, bd = 1e9; for (const L of out ? outLanes : inLanes) if (L.road.rank >= 5 && L.road.hw > 2.6) { const n = out ? L.to : L.from, d = Math.hypot(points.x[n] - x, points.y[n] - y); if (d < bd) { bd = d; best = L; } } return best; }

  // ---- traffic that passes through ---------------------------------------------------------------------------------------------
  let nextThrough = 0, nextFast = 0;
  function through(share = 0) {
    const r = rnd(), kind = r < 0.8 ? 'car' : r < 0.88 ? 'van' : r < 0.93 ? 'truck' : 'bike';
    const big = kind === 'truck', a = pickLane(inLanes, rnd(), big ? 6 : kind === 'bike' ? 0 : 0), b = pickLane(outLanes, rnd(), big ? 6 : 0);
    if (b.road === a.road) return;
    const ids = roads.route(a.id, b.id, big);
    if (!ids) return;
    const path = roads.chain(ids, 0, -1), h = hash(Math.floor(rnd() * 1e9));
    const make = () => { const v = roads.make(kind, { group: kind === 'bike' ? 'cyclists' : 'cars', colorIdx: paint(h), label: `Through traffic · ${a.road.name || 'Kilchberg'} → ${b.road.name || 'Zürich'}` }); v.v = kind === 'bike' ? 4.5 : 8; return roads.enter(v, path, 0.5, { type: 'gate' }); };
    startAt(path, make, a, share);
  }
  function fast(share = 0) {
    const L = pickOf(net.motorway), right = L.limit < 30, kind = right && rnd() < 0.3 ? 'truck' : rnd() < 0.12 ? 'van' : 'car';
    const path = roads.chain([L.id], 0, -1), h = hash(Math.floor(rnd() * 1e9));
    const make = () => { const v = roads.make(kind, { group: 'cars', corridor: 'a3_motorway', colorIdx: paint(h), label: 'A3 · Zürich – Chur' }); v.v = L.limit * 0.9; v.fadeIn = 7; return roads.enter(v, path, 0.5, { type: 'gate' }); };
    const S = share * L.len;
    if (share > 0) { if (roads.free(L, S, 8, 24)) { const v = make(); v.S = v.S0 = S; v.fadeIn = 0; roads.occupy(v); } } else arrive(make, L, 0.5, 26);
  }

  // ---- buses ----------------------------------------------------------------------------------------------------------------------
  const stops = new Map();             // "poi|roadId" -> where people wait
  const lines = [];
  function setBuses(specs) {
    lines.length = 0; stops.clear();
    for (const spec of specs || []) {
      const id = spec.corridorSegments && spec.corridorSegments[0] && spec.corridorSegments[0].roadId, b = net.buses[id];
      if (!b) continue;
      const ids = b.way.map((q, i) => (i % 2 ? -1 - q : q)), path = roads.chain(ids, 0, -1), list = [];
      for (const [poi, i, m, , room] of b.stops) {
        const L = lane(b.way[i]), key = `${poi}|${id}`;
        let st = stops.get(key);
        if (!st) {
          const o = {}; L.line.at(m, L.road.hw - L.road.off + 0.9, o);
          const places = [];                                            // where there is room to wait, the best places first
          for (let k = 0; k < room.length; k += 2) places.push({ x: room[k], y: room[k + 1], taken: null });
          const x = places.length ? places[0].x : o.x, y = places.length ? places[0].y : o.y, tied = spots.find((q) => q.tag === `stop:${id}:${poi}`), n = tied ? tied.node : net.nearPoint(x, y, 40);
          if (n < 0) continue;
          st = { key, poi, name: '', node: n, m, L, x, y, z: at(n).z, tx: o.tx, ty: o.ty, look: Math.atan2(o.tx, -o.ty), wait: [], places, near: places.length > 2, tight: places.length <= 2 || L.road.hw < 2.6 };
          stops.set(key, st);
        }
        const spec1 = (spec.stops || []).find((s) => s.poiId === poi);
        st.name = spec1 ? spec1.name : placeName(poi);
        list.push({ st, S: path[i].o + st.m + 3.2, dwell: Math.max(7, (spec1 ? spec1.dwellSec : 5) * 1.6) });
      }
      list.sort((p, q) => p.S - q.S);
      lines.push({ spec, id, path, list, len: path[path.length - 1].b, first: lane(b.way[0]), artic: spec.vehicleType === 'bus_artic', kind: spec.vehicleType === 'bus_artic' ? 'bus_artic' : 'bus', done: -1 });
    }
  }
  /** Departures of a line on this day, in seconds of the day. */
  function departures(line) {
    const tt = line.spec.timetable || {}, out = [], key = `${day}`;
    if (line.key === key) return line.times;
    const sunday = day === 0, base = tt.minutesPastHour || [];
    for (let h = Math.floor(tt.firstHour === undefined ? 6 : tt.firstHour); h < (tt.lastHour || 24); h++) {
      const list = sunday ? base.filter((_, i) => i % 2 === 0) : base.slice();
      if (!sunday && day !== 6 && ((h >= 6 && h < 9) || (h >= 16 && h < 19))) list.push(...(tt.peakExtraMinutes || []));
      for (const m of list) if (h + m / 60 < (tt.lastHour || 24)) out.push((h * 60 + m) * 60);
    }
    line.key = key; line.times = out.sort((a, b) => a - b);
    return line.times;
  }
  function sendBus(line, t0, ago = 0) {
    const make = () => {
      const v = roads.make(line.kind, { group: 'buses', id: `bus:${line.spec.id}:${t0}`, line, colorIdx: 0 });
      v.v = 8;
      v.halts = line.list.map((h) => ({ S: h.S, dwell: h.dwell, st: h.st, hold: () => h.st.boarding > 0 && now - h.st.since < 16 }));
      return roads.enter(v, line.path, 0.5, { type: 'gate' });
    };
    if (ago <= 0) { arrive(make, line.first, 0.5); return; }
    let S = 0, left = ago;                                              // where it is by now: driving and waiting
    for (const h of line.list) { const d = (h.S - S) / 7.2; if (left < d) break; left -= d; S = h.S; if (left < h.dwell + 3) { left = 0; break; } left -= h.dwell + 3; }
    S += left * 7.2;
    if (S < line.len - 30) startAt(line.path, make, line.first, Math.max(0.01, S / line.len));
  }
  function runBuses(t1, t2) {
    for (const line of lines) for (const t0 of departures(line)) if (t0 > t1 && t0 <= t2) sendBus(line, t0);
  }
  /** People get off and on while a bus stands at its stop. */
  function busStops() {
    for (const v of roads.all) {
      if (!v.halt || !v.halt.st || v.halt.served) continue;
      const h = v.halt, st = h.st;
      if (v.look.group === 'duty') {
        h.served = true;
        for (let i = 0; i < h.coach; i++) {
          const q = roads.spot(v, v.S - (i % 2 ? 8.4 : 1.6), v.W / 2 + 0.6, {}), d = doorOf('poi_lindt_plaza', i), w = walkers.add(lookOf(hash(Math.floor(rnd() * 1e9)), 'lindt_visitor'), {});
          w.node = st.node; w.alpha = w.alpha0 = 0; w.from = 'Tourist coach'; w.to = 'Lindt Home of Chocolate';
          walkers.stay(w, q.x, q.y, st.z, null, 'stand', now + 2 + i * 2.2, (p) => { if (d) go(p, d.node, (r) => walkers.fade(r)); else walkers.fade(p); });
        }
        continue;
      }
      h.served = true; st.since = now; st.boarding = 0;
      const door = (k) => { const q = roads.spot(v, v.S - [2.0, 5.2, 8.6, 12.6][k % (v.kind === 'bus_artic' ? 4 : 3)], v.W / 2 + 0.5, {}); return q; };
      const line = v.look.line, load = env.people * (day === 0 ? 0.6 : 1);
      const off = st.near ? Math.floor(rnd() * 3.6 * load) : 0;
      for (let i = 0; i < off; i++) if (walkers.all.length < 260) stepOut(st, door(i), v);
      st.wait.forEach((w, i) => {
        if (w.gone || w.state !== 'stay' || (w.lines && !w.lines.includes(line.spec.line))) return;
        const q = door(i + 1);
        st.boarding++;
        w.lines = null; w.stop = null;
        walkers.stay(w, q.x, q.y, w.z, Math.atan2(q.tx, -q.ty), 'stand', now + 1.5 + Math.hypot(q.x - w.x, q.y - w.y) / 0.9, (p) => { st.boarding--; const e = p.aboard; walkers.fade(p, e); }, true);
      });
      st.wait = st.wait.filter((w) => !w.gone && w.lines !== null);
    }
  }
  function stepOut(st, q, bus = null) {
    const w = walkers.add(lookOf(hash(Math.floor(rnd() * 1e9)), 'bus_rider'), {});
    w.node = st.node; w.alpha = w.alpha0 = 0;
    w.from = `Bus stop ${st.name}`;
    const back = st.near ? 1.2 : 0;
    walkers.stay(w, q.x, q.y, st.z, null, 'stand', 0, () => {});
    walkers.stay(w, q.x + q.ty * back, q.y - q.tx * back, st.z, null, 'stand', now + (!st.tight || !bus ? 2 + rnd() * 3 : 60), (p) => homeward(p, st.x, st.y));
    if (st.tight && bus) { const S = bus.S; w.till = () => bus.state === 'gone' || bus.S - S > bus.L + 3; }      // no pavement here: the bus leaves first
    return w;
  }
  function homeward(w, x, y) {
    const d = someDoor(x, y, 520);
    w.to = d.name;
    go(w, d.node, (p) => walkers.fade(p));
  }
  function someDoor(x, y, far) {
    for (let k = 0; k < 40; k++) { const d = pickOf(doors); if (Math.hypot(points.x[d.node] - x, points.y[d.node] - y) < far) return d; }
    return pickOf(doors);
  }
  function waitForBus(w, st, wanted, aboard) {
    const q = st.places.find((c) => !c.taken || c.taken.gone || c.taken.stop !== st) || pickOf(st.places) || st;
    if (q !== st) q.taken = w;
    w.lines = wanted; w.aboard = aboard; w.stop = st;
    st.wait.push(w);
    walkers.stay(w, q.x, q.y, st.z, st.look + (rnd() - 0.5) * 1.2, 'stand', now + 2100, (p) => { p.lines = null; p.stop = null; homeward(p, st.x, st.y); });
  }

  // ---- trains ----------------------------------------------------------------------------------------------------------------------
  const plat = { se: [], nw: [] };     // places to wait, and how one gets to the train from there
  for (const w of net.ways) {
    if (w.kind !== WAY.STATION || w.len < 20) continue;
    const o = {};
    for (let s = 3; s < w.len - 3; s += 1.4) {
      w.line.at(s, 0, o);
      const across = o.x * 0.974 + o.y * 0.225, along = -o.x * 0.225 + o.y * 0.974, east = across > 118;
      if (along < 48 || along > 205 || (east ? across > 123.4 : across > 113.6 && along < 100)) continue;
      const side = east ? -1 : 1;
      plat[east ? 'se' : 'nw'].push({ x: o.x + 0.974 * side * 0.5, y: o.y + 0.225 * side * 0.5, z: o.z, side, along, node: net.nearPoint(o.x, o.y, 60), way: w, s, taken: null, look: Math.atan2(0.225 * side, 0.974 * side) });
    }
  }
  const dwell = { se: false, nw: false };
  function waitForTrain(w, name, aboard) {
    const list = plat[name].filter((p) => !p.taken);
    if (!list.length) { walkers.fade(w, aboard); return; }
    const p = list[Math.floor(Math.pow(rnd(), 1.4) * list.length)];
    go(w, p.node, (q) => {
      p.taken = q; q.spot = p; q.train = name; q.aboard = aboard;
      walkers.stay(q, p.x, p.y, p.z, p.look, 'stand', now + 2400, (r) => { release(r); homeward(r, r.x, r.y); });
    }, 0, true);
  }
  function trains() {
    for (const name of ['se', 'nw']) {
      const here = !!(env.rails && env.rails[name] && env.rails[name].isDwelling);
      if (here && !dwell[name]) {
        for (const w of walkers.all) if (w.train === name && w.state === 'stay') {
          const p = w.spot, wait = rnd() * 6 + 2;
          w.train = null;
          walkers.stay(w, p.x, p.y, p.z, p.look, 'stand', now + wait, (q) => { release(q); walkers.stay(q, q.x + 0.974 * p.side * 1.5, q.y + 0.225 * p.side * 1.5, q.z, p.look, 'stand', now + 1.8, (r) => walkers.fade(r, r.aboard)); });
          w.spot = p; p.taken = w;
        }
        const list = plat[name], n = Math.round((3 + rnd() * 6) * Math.min(1.5, env.people + 0.25));
        for (let i = 0; i < n; i++) stepDown(pickOf(list), (w) => homeward(w, w.x, w.y), lookOf(hash(Math.floor(rnd() * 1e9)), 'rail_commuter'), 'S8 / S24');
        for (const me of comers) if (me.platform === name) { me.platform = null; me.start(); }
        for (let i = comers.length - 1; i >= 0; i--) if (!comers[i].platform) comers.splice(i, 1);
      }
      dwell[name] = here;
    }
  }
  const comers = [];                   // residents sitting in a train that is about to arrive
  function stepDown(p, then, look, from) {
    const w = walkers.add(look, {});
    w.node = p.node; w.from = from; w.alpha = w.alpha0 = 0;
    walkers.stay(w, p.x + 0.974 * p.side * 1.5, p.y + 0.225 * p.side * 1.5, p.z, p.look + Math.PI, 'stand', 0, () => {});
    walkers.stay(w, p.x, p.y, p.z, p.look + Math.PI, 'stand', now + 2 + rnd() * 9, then);
    return w;
  }

  // ---- the residents ------------------------------------------------------------------------------------------------------------------
  let people = [];
  const byId = new Map();
  let due = [];                        // all departures of the day in order
  let cursor = 0;

  function setCitizens(list) {
    for (const me of people) drop(me);
    byId.clear();
    const taken = new Set();
    people = (list || []).map((c, i) => {
      const h = hash(c.id), door = net.doorByName.get(c.home && c.home.addr) || doorNear(c.home && c.home.poiId, h);
      const me = { c, i, h, door, node: door.node, state: 'indoor', place: null, leg: -1, legs: [], walker: null, vehicle: null, drive: null, x: points.x[door.node], y: points.y[door.node], z: points.z[door.node], away: null, late: false, spot: null };
      const a = c.appearance || {};
      me.look = { role: 'citizen', h, coatCol: a.coat || COATS[h % 12], pantsCol: a.pants || PANTS[h % 5], hairCol: a.hair || HAIRS[h % 5], bagCol: a.bag || null, hatCol: a.hat || null, hasDog: false, dogCol: a.dog || DOGS[h % 5], hasStroller: false, partnerCoat: null, partnerHair: null, me };
      if (c.mobility && c.mobility.hasCar) {
        const free = (drivesOf.get(door.name) || []).find((d) => !taken.has(d) && !d.own) || bays.concat(drives).find((d) => !taken.has(d) && !d.own && Math.hypot(d.x - me.x, d.y - me.y) < 60);
        if (free) { taken.add(free); me.drive = free; free.owner = me; }
      }
      me.carLook = { group: 'citizenCars', id: `citizen-car-${c.id}`, me, colorIdx: paint(h >>> 3) };
      byId.set(c.id, me);
      return me;
    });
    return people;
  }

  const LEISURE = new Set(['promenade_walk', 'evening_walk', 'dog_walk', 'sports', 'cafe', 'dining', 'evening_drive', 'errand_village', 'bakery']);

  /** The day of one person as a list of departures. */
  function plan(me, dow) {
    const c = me.c, slots = (dow === 0 || dow === 6) ? c.weekendRoutine : c.routine, home = c.home && c.home.poiId, legs = [];
    let here = 'home', early = null;                                    // early: when they already set out for what comes next
    const list = Array.isArray(slots) ? slots : [];
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      let poi = s.targetPoi, act = s.activity;
      if (Array.isArray(s.days) && !s.days.includes(dow) && !(dow === 0 && s.days.includes(7))) { poi = s.fallbackPoi || home; if (poi === home) act = 'home'; }
      const off = !!s.offmap, commute = act.startsWith('commute_') || act.startsWith('errand_') && /^(sbb|bus)/.test(s.transport || '');
      const nextOff = i + 1 < list.length && list[i + 1].offmap, wasOff = here.startsWith('off');
      if (!off && commute && nextOff) { early = { t: s.startMin * 60, slot: i, mode: s.transport, board: s.boardLine, poi }; continue; }
      if (!off && commute && wasOff && (poi === 'poi_bahnhof' || (poi || '').startsWith('poi_bus_'))) { early = { t: s.startMin * 60, slot: i, mode: null, poi }; continue; }
      const via = off ? (/^sbb/.test(s.transport) ? 'train' : /^bus/.test(s.transport) ? 'bus' : s.transport === 'car' ? 'car' : 'train') : null;
      const at0 = act === 'home' || (commute && poi === home) ? 'home' : off ? `off:${via}` : `poi:${poi}`;
      if (at0 === here && act !== 'evening_walk' && act !== 'dog_walk') {
        const L = legs[legs.length - 1];                               // the way there was a line of its own in the plan: this is what they came for
        if (L && L.to === here && L.act.startsWith('commute_') && !L.there && act !== 'home') { L.there = act; L.end = s.endMin * 60; }
        early = null; continue;
      }
      const t = early ? early.t : s.startMin * 60;
      const jitter = (hash(me.h, i * 7 + dow + (env.date || 0) * 1009) % 420) - 120;
      legs.push({ t: Math.max(30, Math.min(DAY - 60, t + jitter)), to: at0, from: here, via, mode: (early && early.mode) || s.transport, act, poi, line: s.transport, stop: early && early.poi, slot: i, end: s.endMin * 60, indoor: !!s.indoor });
      here = at0; early = null;
    }
    return legs;
  }

  function newDay(dow) {
    day = dow;
    due = [];
    for (const me of people) { me.legs = plan(me, dow); me.leg = -1; me.late = false; for (let i = 0; i < me.legs.length; i++) due.push([me.legs[i].t, me, i]); }
    due.sort((a, b) => a[0] - b[0] || a[1].i - b[1].i);
    cursor = 0;
  }

  const wet = () => env.wet > 0;
  /** Bad weather keeps people at home when nothing calls them. */
  const staysIn = (me, leg) => LEISURE.has(leg.there || leg.act) && leg.to !== 'home' && part(hash(me.h, leg.slot + 90 + (env.date || 0) * 1009)) > (env.wet > 1 ? 0.15 : env.wet ? 0.35 : env.cold ? 0.62 : 0.95);

  function drop(me) {
    if (me.walker && !me.walker.gone) { release(me.walker); walkers.remove(me.walker); }
    if (me.vehicle && me.vehicle.state !== 'gone') roads.drop(me.vehicle);
    me.walker = null; me.vehicle = null;
  }

  const label = (me, leg) => (leg.to === 'home' ? 'On the way home' : leg.to.startsWith('off') ? 'On the way to work' : ACT[leg.act] || 'Out and about');

  function person(me, node, from) {
    const w = walkers.add(me.look, { id: `cit:${me.c.id}`, pace: 1.18 + 0.34 * part(me.h >>> 2) * (me.c.age > 72 ? 0.3 : 1) });
    w.node = node; w.me = me; w.from = from; w.lost = () => arrived(me);
    me.walker = w; me.state = 'outdoor';
    return w;
  }

  /** The person got to where the leg leads. */
  function arrived(me) {
    const leg = me.legs[me.leg];
    me.walker = null; me.vehicle = null;
    if (!leg) { me.state = 'indoor'; return; }
    me.state = leg.to.startsWith('off') ? 'offmap' : 'indoor';
    me.place = leg.to;
    if (leg.to === 'home') { me.node = me.door.node; }
    me.x = points.x[me.node]; me.y = points.y[me.node]; me.z = points.z[me.node];
    next(me);
  }
  function next(me) {
    const i = me.leg + 1;
    if (me.late && i < me.legs.length) { me.late = false; depart(me, i, 0); }
  }

  /** Start with leg i; `ago` seconds of it are already over. */
  function depart(me, i, ago) {
    const leg = me.legs[i];
    const w0 = me.walker;
    if (me.vehicle || (w0 && !w0.gone && w0.state === 'walk') || (w0 && !w0.gone && w0.busy)) { me.late = true; return; }
    if (staysIn(me, leg)) { me.leg = i; leg.skipped = true; if (me.state !== 'outdoor') return; }
    const from = me.place || 'home';
    me.leg = i;
    if (leg.skipped && me.state !== 'outdoor') return;
    // back from outside the town
    if (from.startsWith('off')) { comeBack(me, leg, from.slice(4), ago); return; }
    me.awayBy = null;
    let w = w0 && !w0.gone ? w0 : null;
    if (w) { w.end = null; release(w); w.state = 'walk'; }
    const by = leg.mode === 'car' && me.drive ? 'car' : leg.mode === 'bike' ? 'bike' : 'walk';
    if (leg.to.startsWith('off')) {
      if (leg.via === 'car' && me.drive && me.drive.car && me.drive.car.me === me) { if (w) walkers.remove(w); me.walker = null; me.awayBy = 'car'; carAway(me, ago); return; }
      w = w || person(me, me.node, from === 'home' ? me.c.home.addr : placeName(from.slice(4)));
      if (leg.via === 'bus') { toBus(me, w, leg, ago); return; }
      const south = /south|chur|thalwil|horgen/i.test(`${leg.line || ''}${leg.poi || ''}`), name = south ? 'se' : 'nw';
      if (ago > 1500) { walkers.remove(w); me.walker = null; me.state = 'offmap'; me.place = leg.to; return; }
      const goal = pickOf(plat[name]);
      const len = go(w, goal.node, (q) => { if (env.rails) waitForTrain(q, name, () => arrived(me)); else walkers.fade(q, () => arrived(me)); }, 0, true);
      if (ago > 0) skip(w, ago, len);
      return;
    }
    if (by === 'car' && carTo(me, leg, w, ago)) return;
    if (by === 'bike' && !w && bikeTo(me, leg, ago)) return;
    w = w || person(me, me.node, from === 'home' ? me.c.home.addr : placeName(from.slice(4)));
    footTo(me, leg, w, ago);
  }

  /** Moves a person who set out some time ago further along the way. */
  function skip(w, ago, len) {
    if (!w.route) return;
    const m = ago * w.pace;
    const path = w.route, end = w.end;
    w.fresh = true;
    walkers.walk(w, path, end, Math.min(m, Math.max(0, len - 1)));
  }

  function goalOf(me, leg) {
    if (leg.to === 'home') return { node: me.door.node, indoor: true, name: me.c.home.addr };
    const poi = leg.poi, h = hash(me.h, leg.slot);
    const p = places[poi];
    const summer = env.season === 'summer';
    if (!leg.indoor && p && p.spots && p.spots.length && (poi !== 'poi_seebad' || !env.cold)) { const s = freeSpot(p.spots.map((k) => spots[k]), me.x, me.y, 1e9); if (s) return { node: s.node, spot: s, name: placeName(poi) }; }
    if ((poi || '').startsWith('poi_res_')) return { node: doorNear(poi, h).node, indoor: leg.act !== 'evening_walk' && leg.act !== 'promenade_walk', name: placeName(poi), summer };
    const d = doorOf(poi, h);
    return { node: d ? d.node : me.door.node, indoor: true, name: placeName(poi) };
  }

  function footTo(me, leg, w, ago) {
    const g = goalOf(me, leg);
    w.look = me.look; me.look.hasDog = leg.act === 'dog_walk' || (leg.act === 'evening_walk' && !!me.c.appearance?.dog);
    w.to = g.name; w.label = label(me, leg);
    const len = go(w, g.node, (q) => { me.node = q.node; if (g.indoor) walkers.fade(q, () => arrived(me)); else linger(me, q, leg, g.spot); }, 0, leg.to !== 'home');
    const took = len / w.pace;
    if (ago > 0 && w.route) {
      if (ago < took) skip(w, ago, len);
      else { me.node = g.node; w.route = null; if (g.indoor) { walkers.remove(w); arrived(me); } else { w.fresh = true; linger(me, w, leg, g.spot); } }
    }
  }

  /** Outdoors with time to spare: sit on a bench, look at the lake, stroll on. */
  function linger(me, w, leg, spot) {
    const until = Math.min(leg.end - sec, 5400);
    me.place = leg.to; w.label = ACT[leg.there || leg.act] || 'Out and about';
    if (me.late) { me.state = 'outdoor'; me.walker = w; w.state = 'stay'; next(me); return; }
    const roam = leg.act === 'dog_walk' || leg.act === 'evening_walk' || leg.act === 'promenade_walk';
    const p = at(w.node);
    if (until < 60 && !(me.leg + 1 < me.legs.length)) { homeAgain(me, w); return; }
    const s = spot && !spot.taken ? spot : null;
    const chase = s && s.near.length && me.c.ageGroup === 'child' && !wet();          // children do not stand about: they run from place to place
    if (chase) w.label = 'Playing with friends';
    const hold = chase ? 1 + 6 * rnd() * rnd() : leg.act === 'dog_walk' ? 12 + 25 * rnd() : wet() ? 20 : s && (s.tag === 'bench' || s.tag === 'table') ? 180 + 420 * rnd() : 45 + 160 * rnd();
    const after = (q) => {
      if (chase) { const g = freeSpot(s.near, q.x, q.y, 99); if (g && !g.taken) { linger(me, q, leg, g); q.rush = 2.1 + 0.9 * rnd(); return; } }
      if (!roam && s) { linger(me, q, leg, s); return; }
      const g = freeSpot(rnd() < 0.55 ? benches : spots, q.x, q.y, 420);
      if (g) go(q, g.node, (r) => linger(me, r, leg, g)); else linger(me, q, leg, null);
    };
    if (s) sit(w, s, hold, after); else walkers.stay(w, p.x, p.y, p.z, null, 'stand', now + Math.min(hold, 30), after);
  }
  function homeAgain(me, w) { go(w, me.door.node, (q) => walkers.fade(q, () => { me.node = me.door.node; me.place = 'home'; me.state = 'indoor'; me.walker = null; next(me); }), 0, false); }

  function toBus(me, w, leg, ago) {
    if (ago > 1300) { walkers.remove(w); me.walker = null; me.state = 'offmap'; me.place = leg.to; return; }
    const num = (/(\d{3})/.exec(leg.line || '') || [])[1];
    let best = null, bd = 1e9;
    for (const line of lines) {
      if (num && line.spec.line !== num) continue;
      for (const h of line.list) { const st = h.st, d = Math.hypot(st.x - me.x, st.y - me.y) + (st.poi === leg.stop ? -400 : 0); if (d < bd) { bd = d; best = st; } }
    }
    if (!best) { walkers.fade(w, () => arrived(me)); return; }
    w.to = `Bus stop ${best.name}`; w.label = 'Walking to the bus';
    const len = go(w, best.node, (q) => { if (env.quick) walkers.fade(q, () => arrived(me)); else waitForBus(q, best, num ? [num] : null, () => arrived(me)); }, 0, true);
    if (ago > 0) skip(w, ago, len);
  }

  function carAway(me, ago) {
    const d = me.drive;
    if (ago > 170) { d.car = null; me.state = 'offmap'; me.place = me.legs[me.leg].to; return; }
    const out = pickLane(outLanes, part(hash(me.h, 5)), 5);
    me.carLook.label = `${me.c.name} · to work`;
    const v = driveOff(d, me.carLook, out.id, null, { type: 'gate' });
    if (!v) { d.car = null; me.state = 'offmap'; me.place = me.legs[me.leg].to; return; }
    me.vehicle = v; me.state = 'driving';
    v.left = () => arrived(me);
  }

  function comeBack(me, leg, via, ago) {
    if (me.awayBy === 'car' && me.drive) {
      const d = me.drive;
      if (ago > 200) { d.car = me.carLook; d.taken = false; me.node = footOf(d) >= 0 && leg.to !== 'home' ? footOf(d) : me.door.node; me.place = 'home'; me.awayBy = null; if (leg.to === 'home') { me.state = 'indoor'; return; } depart(me, me.leg, Math.max(0, ago - 200)); return; }
      const gate = pickLane(inLanes, part(hash(me.h, 5)), 5);
      me.carLook.label = `${me.c.name} · home`;
      const ok = driveHome(gate, d, me.carLook, () => { me.awayBy = null; me.vehicle = null; me.node = me.door.node; me.place = 'home'; me.state = 'indoor'; if (leg.to !== 'home') { me.leg--; me.late = true; } next(me); }, ago > 0 ? ago / 200 : 0);
      if (ok) { me.state = 'driving'; return; }
      d.car = me.carLook; me.awayBy = null; me.place = 'home'; me.state = 'indoor';
      return;
    }
    me.awayBy = null;
    if (via === 'train' || via === 'car' || !lines.length) {
      const name = 'se', list = plat[name];
      const start = (gone = 0) => { const p = pickOf(list); me.node = p.node; me.x = p.x; me.y = p.y; if (gone > 0) { const w = person(me, p.node, 'Zürich HB'); footTo(me, leg, w, gone); return; } const w = stepDown(p, (q) => footTo(me, leg, q, 0), me.look, 'Zürich HB'); w.id = `cit:${me.c.id}`; w.me = me; w.lost = () => arrived(me); me.walker = w; me.state = 'outdoor'; };
      if (ago > 0 || !env.rails) { start(Math.max(1, ago)); return; }
      me.platform = name; me.start = start; comers.push(me);
      return;
    }
    const pool = []; for (const line of lines) if ((leg.line || '').includes(line.spec.line) || !/^bus/.test(leg.line || '')) for (const h of line.list) pool.push(h.st);
    let best = pool[0], bd = 1e9;
    const g = goalOf(me, leg), q = at(g.node);
    for (const st of pool) { const d = Math.hypot(st.x - q.x, st.y - q.y); if (d < bd) { bd = d; best = st; } }
    if (!best) { me.place = 'home'; me.state = 'indoor'; return; }
    me.node = best.node; me.x = best.x; me.y = best.y;
    const w = person(me, best.node, `Bus · ${best.name}`);
    walkers.stay(w, best.x, best.y, best.z, null, 'stand', now + 2, (r) => footTo(me, leg, r, 0));
    if (ago > 0) footTo(me, leg, w, ago);
  }

  /** By car within the town: out of the driveway, to a free bay near the goal, the rest on foot, and back. */
  function carTo(me, leg, w, ago) {
    const d = me.parked || me.drive;
    if (!d || !d.car || d.car.me !== me) return false;
    const g = goalOf(me, leg), q = at(g.node);
    let goal = null;
    if (leg.to === 'home') goal = me.drive;
    else {
      let bd = 260;
      for (const b of bays) if (!b.taken && !b.car) { const e = Math.hypot(b.x - q.x, b.y - q.y); if (e < bd) { bd = e; goal = b; } }
      const p = places[leg.poi];
      if (!goal && p && p.doors) for (const k of p.doors) for (const b of drivesOf.get(doors[k].name) || []) if (!b.taken && !b.car && !b.owner && !b.own) goal = b;
    }
    if (!goal || goal === d || goal.taken) return false;
    const inside = () => {
      me.parked = goal === me.drive ? null : goal; me.vehicle = null;
      if (leg.to === 'home') { me.node = me.door.node; me.state = 'indoor'; me.place = 'home'; me.walker = null; next(me); return; }
      const p = person(me, footOf(goal) >= 0 ? footOf(goal) : g.node, 'Car park');
      footTo(me, leg, p, 0);
    };
    if (ago > 150) { if (w) walkers.remove(w); me.walker = null; d.car = null; goal.car = me.carLook; inside(); return true; }
    const start = () => {
      me.carLook.label = `${me.c.name} · ${leg.to === 'home' ? 'home' : placeName(leg.poi)}`;
      const v = driveOff(d, me.carLook, null, goal, parkIn(goal, me.carLook, inside));
      if (!v) return false;
      me.vehicle = v; me.state = 'driving'; me.walker = null;
      return true;
    };
    if (me.parked && footOf(d) >= 0) {                                    // first back to where the car stands
      const p = w || person(me, me.node, placeName(leg.from.slice(4)));
      p.label = 'Walking to the car'; p.busy = true;
      goal.taken = true;
      go(p, footOf(d), (r) => { walkers.fade(r); goal.taken = false; me.walker = null; if (!start()) { me.parked = null; if (d.car && d.car.me === me) d.car = null; if (me.drive) me.drive.car = me.carLook; me.node = footOf(d); footTo(me, leg, person(me, me.node, 'Car park'), 0); } });
      return true;
    }
    if (w) walkers.remove(w);
    return start();
  }

  function bikeTo(me, leg, ago) {
    const g = goalOf(me, leg), a = at(me.node), b = at(g.node);
    if (Math.hypot(a.x - b.x, a.y - b.y) < 160) return false;
    const quiet = (r, s) => s > 10 && s < r.len - 10;
    const ra = net.nearRoad(a.x, a.y, 70, quiet), rb = net.nearRoad(b.x, b.y, 70, quiet);
    if (!ra || !rb || ra.road === rb.road) return false;
    let best = null, bl = 1e9;
    for (const i of [0, 1]) for (const j of [0, 1]) {
      const ids = roads.route(ra.road.id * 2 + i, rb.road.id * 2 + j);
      if (!ids) continue;
      const La = lane(ra.road.id * 2 + i), Lb = lane(rb.road.id * 2 + j), s0 = i ? La.len - ra.s : ra.s, s1 = j ? Lb.len - rb.s : rb.s;
      let c = -s0 + s1 - Lb.len; for (const k of ids) c += k < 0 ? net.turns[-1 - k].len : lane(k).len;
      if (c < bl) { bl = c; best = { ids, s0, s1, L: La }; }
    }
    if (!best) return false;
    const path = roads.chain(best.ids, best.s0, best.s1), h = me.h;
    const off = () => { me.vehicle = null; const p = person(me, net.nearPoint(b.x, b.y, 60), 'Bike'); const s = net.nearRoad(b.x, b.y, 70); void s; const o = {}; path[path.length - 1].line.at(best.s1, 1, o); const n = net.nearPoint(o.x, o.y, 40); if (n >= 0) p.node = n; footTo(me, leg, p, 0); };
    if (ago > bl / 5) { off(); return true; }
    const make = () => { const v = roads.make('bike', { group: 'citizenBikes', id: `citizen-bike-${me.c.id}`, me, colorIdx: h % 40, label: `${me.c.name} · by bike` }); v.v = 1.5; v.fadeIn = 3; me.vehicle = v; return roads.enter(v, path, 0.6, { type: 'stop', done: off }); };
    me.state = 'driving';
    me.vehicle = { state: 'waiting' };
    if (ago > 0) startAt(path, make, best.L, Math.min(0.95, (ago * 5) / Math.max(1, bl))); else waiting.push({ make, L: best.L, s: best.s0 + 0.6, v: 3, since: now, lost: off });
    return true;
  }

  // ---- neighbours, visitors, children ---------------------------------------------------------------------------------------------------
  const guests = new Set();
  function guest(share = 0) {
    const hour = sec / 3600, r = rnd(), kids = day >= 1 && day <= 5 && ((hour > 7.2 && hour < 8.4) || (hour > 11.7 && hour < 13.7) || (hour > 15.2 && hour < 16.6));
    let role = kids && r < 0.45 ? 'schoolkid' : r < 0.5 ? 'village_walker' : r < 0.64 ? 'dog_walker' : r < 0.76 ? 'couple' : r < 0.85 ? 'jogger' : r < 0.92 ? 'stroller_parent' : 'lindt_visitor';
    if (hour < 6 || hour > 21.5) role = r < 0.5 ? 'village_walker' : r < 0.8 ? 'couple' : 'dog_walker';
    if (role === 'lindt_visitor' && (hour < 9.5 || hour > 18.5)) role = 'village_walker';
    const h = hash(Math.floor(rnd() * 1e9)), w = walkers.add(lookOf(h, role), { pace: role === 'jogger' ? 2.6 + 0.5 * rnd() : role === 'stroller_parent' ? 1.05 : undefined });
    guests.add(w);
    const start = role === 'lindt_visitor' ? doors[places.poi_bahnhof.doors[0]] : pickOf(doors);
    w.node = start.node; w.from = role === 'lindt_visitor' ? 'Station' : start.name;
    const p = at(start.node), back = (q) => { q.to = q.from; go(q, start.node, (z) => walkers.fade(z)); };
    const round = (n) => (q) => {                                          // from place to place, at last home
      if (n <= 0) { back(q); return; }
      const s = freeSpot(rnd() < 0.5 ? benches : spots, q.x, q.y, 600);
      if (!s) { back(q); return; }
      q.to = placeName(s.tag.startsWith('poi_') ? s.tag : 'poi_morfanlage');
      go(q, s.node, (z) => { if (role === 'jogger') round(n - 1)(z); else sit(z, s, role === 'dog_walker' ? 8 + 20 * rnd() : wet() ? 10 : 40 + 240 * rnd(), round(n - 1)); });
    };
    let len = 0;
    if (role === 'schoolkid') { const d = doorOf(pickOf(['poi_schulhaus_dorf', 'poi_schulhaus_brunnenmoos', 'poi_schulhaus_alte_landstr', 'poi_campus_kilchberg']), h); const home = someDoor(points.x[d.node], points.y[d.node], 700), there = hour < 8.4 || (hour > 12.9 && hour < 13.7); w.node = there ? home.node : d.node; w.from = there ? home.name : 'Schule'; w.to = there ? 'Schule' : home.name; len = go(w, there ? d.node : home.node, (q) => walkers.fade(q)); }
    else if (role === 'lindt_visitor') { w.to = 'Lindt Home of Chocolate'; const list = places.poi_lindt_plaza.spots.map((k) => spots[k]); const s = freeSpot(list, 0, 0, 1e9) || list[0]; len = go(w, s.node, (q) => { if (s.taken) { back(q); return; } sit(q, s, 60 + 160 * rnd(), (z) => { z.look.bagCol = '#e5b94c'; back(z); }); }); }
    else if (role === 'village_walker' || role === 'stroller_parent') { const poi = pickOf(['poi_coop_kilchberg', 'poi_bakery_dorf', 'poi_post_kilchberg', 'poi_kirche', 'poi_bahnhof', 'poi_cafe_chez_fritz', 'poi_navillepark']); if (rnd() < 0.5) { const d = someDoor(p.x, p.y, 700); w.to = d.name; len = go(w, d.node, (q) => walkers.fade(q)); } else { const d = doorOf(poi, h) || someDoor(p.x, p.y, 700); w.to = placeName(poi); len = go(w, d.node, (q) => walkers.fade(q), 0, true); } }
    else { round(role === 'jogger' ? 3 : 2)(w); len = w.route ? walkers.lengthOf(w.route) : 0; }
    if (share > 0 && w.route && w.state === 'walk') { const path = w.route, end = w.end; w.fresh = true; walkers.walk(w, path, end, share * len); }
  }

  // ---- the running group ------------------------------------------------------------------------------------------------------------
  let runWanted = null, runners = [];
  /** Who runs along the lake at this moment: [{ id, name, coat, pants, hair, band }], or null. */
  function setRunners(list) { runWanted = list && list.length ? list : null; }
  function runOut(share = 0) {
    runners = runners.filter((w) => !w.gone);
    if (!runWanted || runners.length || !places.poi_morfanlage || !places.poi_sulzergut) return;
    const ends = [places.poi_morfanlage, places.poi_sulzergut].map((p) => spots[p.spots[0]].node);
    const from = share && rnd() < 0.5 ? 1 : 0;
    runWanted.forEach((r, i) => {
      const w = walkers.add({ ...lookOf(hash(r.id), 'jogger'), coatCol: r.coat, pantsCol: r.pants, hairCol: r.hair, bandCol: r.band, name: r.name }, { pace: 2.75, side: (i % 2 ? 1 : -1) * 0.55 });
      const lap = (to, at0) => (q) => { q.from = placeName(to ? 'poi_morfanlage' : 'poi_sulzergut'); q.to = placeName(to ? 'poi_sulzergut' : 'poi_morfanlage'); go(q, ends[to], (z) => { if (runWanted) lap(1 - to, 0)(z); else walkers.fade(z); }, at0, true); };
      w.node = ends[from];
      const len = walkers.lengthOf(walkers.route(ends[from], ends[1 - from], true) || []);
      lap(1 - from, Math.max(0, share - (i * 2.9) / Math.max(1, len)))(w);
      if (!share) { const path = w.route, end = w.end; if (path) { const p = at(ends[from]); walkers.stay(w, p.x + (i % 3) * 0.9, p.y + (i >> 1) * 0.8, p.z, null, 'stand', now + 2 + i * 1.1, (z) => walkers.walk(z, path, end)); } }
      runners.push(w);
    });
  }

  // ---- parked cars --------------------------------------------------------------------------------------------------------------------------
  function park(seed) {
    for (const d of drives) {
      d.taken = false; d.car = null;
      if (d.own) continue;
      if (d.owner) { d.car = d.owner.carLook; continue; }
      const h = hash(d.id, seed);
      if (part(h) < (d.bay ? 0.42 : 0.5)) d.car = { group: 'parked', colorIdx: paint(h >>> 5) };
    }
  }

  // ---- the post ---------------------------------------------------------------------------------------------------------------------------------
  let tours = [];
  function setPost(specs) {
    tours = [];
    for (const spec of specs || []) {
      const moped = spec.vehicleType === 'post_scooter', marks = [];
      for (const w of spec.waypoints || []) {
        const d = doorOf(w.poiId, 0) || (places[w.poiId] && places[w.poiId].spots ? { node: spots[places[w.poiId].spots[0]].node } : doorNear(w.poiId, 0));
        const p = at(d.node), r = net.nearRoad(p.x, p.y, 220, (q, s) => s > 12 && s < q.len - 12 && (lane(q.id * 2).main || lane(q.id * 2 + 1).main));
        if (r) marks.push({ r, w });
      }
      if (marks.length < 2) continue;
      // one long way through all of them, in whichever direction fits
      const r0 = marks[0].r, cur = r0.road.id * 2 + (lane(r0.road.id * 2).main ? 0 : 1), s0 = cur % 2 ? r0.road.len - r0.s : r0.s, way = wayVia(cur, marks.slice(1).map((m) => m.r));
      if (!way) continue;
      const { ids } = way, halts = [[0, s0 + 1, marks[0].w], ...way.where.map((q, k) => [q[0], q[1], marks[k + 1].w])];
      const path = roads.chain(ids, Math.max(0.5, s0 - 6), halts[halts.length - 1][1] + 8), list = [];
      for (let i = 0; i < halts.length; i++) list.push({ S: path[halts[i][0]].o + halts[i][1], dwell: Math.max(14, (halts[i][2].dwellSec || 8) * 2.5), poi: halts[i][2].poiId, name: halts[i][2].label || placeName(halts[i][2].poiId), pass: true });
      for (let S = 60; S < path[path.length - 1].b - 40; S += moped ? 75 : 190) {                 // letter boxes in between
        const p = path.find((q) => q.a <= S && q.b > S);
        if (p && p.type === 'lane' && p.obj.road.rank < 6 && S - p.a > 14 && p.b - S > 16 && list.every((h) => Math.abs(h.S - S) > 35)) list.push({ S, dwell: moped ? 9 : 16, name: p.obj.road.name || 'Kilchberg', pass: true, small: true });
      }
      list.sort((a, b) => a.S - b.S);
      const len = path[path.length - 1].b;
      tours.push({ spec, moped, path, list, len, first: lane(ids[0]), time: len / 5.2 + list.reduce((a, h) => a + h.dwell + 4, 0) + 240, v: null, wins: (spec.windows || [{ ...spec.weekdayWindow }]), n: 0 });
    }
  }
  const onDuty = (t) => (t.spec.activeDays || [1, 2, 3, 4, 5, 6]).includes(day) && t.wins.some((w) => sec >= w.startMin * 60 && sec < w.endMin * 60 && (!w.days || w.days.includes(day)));
  function post(share = -1) {
    for (const t of tours) {
      if ((t.v && t.v.state !== 'gone') || t.coming || !onDuty(t) || (share < 0 && now < (t.rest || 0))) continue;
      const make = () => {
        const v = roads.make(t.moped ? 'moped' : 'van', { group: t.moped ? 'postalScooters' : 'postalVans', id: t.spec.id, tour: t, colorIdx: t.moped ? 0 : 4 });
        v.v = 2; v.fadeIn = 4; v.halts = t.list.map((h) => ({ ...h })); t.v = v; t.coming = false; t.n = 0;
        return roads.enter(v, t.path, 0.6, { type: 'stop', done() { t.rest = now + 200; } });
      };
      t.coming = true;
      if (share >= 0) startAt(t.path, make, t.first, 0.02 + 0.9 * part(hash(t.spec.id, Math.floor(sec / 600)))); else waiting.push({ make, L: t.first, s: t.path[0].a - t.path[0].o + 0.6, v: 4, since: now, lost() { t.coming = false; } });
    }
  }

  // ---- running ------------------------------------------------------------------------------------------------------------------------------------
  const aims = () => ({
    cars: Math.round((env.night > 0.5 ? 5 : 0) + 44 * env.through), fast: Math.round(6 + 26 * env.through), guests: Math.round(Math.max(3, Math.min(46, 165 - people.reduce((n, me) => n + (me.walker && !me.walker.gone ? 1 : 0), 0)) * env.people * (env.wet > 1 ? 0.35 : env.wet ? 0.5 : env.cold ? 0.75 : 1) * (0.6 + 0.4 * env.leisure))),
  });
  const count = (g, c) => { let n = 0; for (const v of roads.all) if (v.look.group === g && (!c || v.look.corridor === c)) n++; return n; };

  /** Fill the town as it is at this moment of the day; stops now and then, so a live picture can go on meanwhile. */
  function* placing(time, secOfDay, dow, e) {
    now = time; sec = secOfDay; env = e;
    for (const v of roads.all.slice()) roads.drop(v);
    for (const w of walkers.all.slice()) walkers.remove(w);
    for (const c of net.crossings) { c.on.length = 0; c.wants = -1; }
    for (const s of spots) s.taken = null;
    for (const s of stops.values()) { s.wait.length = 0; s.boarding = 0; }
    for (const p of [...plat.se, ...plat.nw]) p.taken = null;
    waiting.length = 0; comers.length = 0; guests.clear();
    for (const t of tours) { t.v = null; t.coming = false; t.rest = 0; }
    duties.clear();
    park(7);
    newDay(dow);
    for (const me of people) { me.walker = me.vehicle = null; me.state = 'indoor'; me.place = 'home'; me.node = me.door.node; me.x = points.x[me.node]; me.y = points.y[me.node]; me.z = points.z[me.node]; me.awayBy = null; me.parked = null; me.late = false; me.platform = null; for (const l of me.legs) l.skipped = false; }
    yield;
    // where everybody is by now
    let n = 0;
    for (const me of people) {
      if (++n % 24 === 0) yield;
      let i = -1;
      while (i + 1 < me.legs.length && me.legs[i + 1].t <= sec) i++;
      if (i < 0) continue;
      while (i >= 0 && staysIn(me, me.legs[i])) i--;                     // did not go out in this weather
      if (i < 0) continue;
      const leg = me.legs[i], before = i > 0 ? me.legs[i - 1] : null;
      me.leg = i - 1;
      if (before) {
        me.place = before.to;
        me.state = before.to.startsWith('off') ? 'offmap' : 'indoor';
        if (before.to === 'off:car' && me.drive && before.mode === 'car') { me.awayBy = 'car'; me.drive.car = null; }
        const g = before.to.startsWith('off') || before.to === 'home' ? null : goalOf(me, before);
        if (g) { me.node = g.node; me.x = points.x[g.node]; me.y = points.y[g.node]; }
      }
      const ago = sec - leg.t;
      if (ago > 2400 && (leg.indoor || leg.to === 'home' || leg.to.startsWith('off'))) {
        me.leg = i; me.place = leg.to; me.awayBy = null;
        if (me.drive && !me.drive.car) me.drive.car = me.carLook;
        if (leg.to.startsWith('off')) { me.state = 'offmap'; if (leg.to === 'off:car' && me.drive) { me.awayBy = 'car'; me.drive.car = null; } } else { me.state = 'indoor'; me.node = leg.to === 'home' ? me.door.node : goalOf(me, leg).node; me.x = points.x[me.node]; me.y = points.y[me.node]; me.z = points.z[me.node]; }
      } else depart(me, i, Math.max(1, ago));
    }
    cursor = 0; while (cursor < due.length && due[cursor][0] <= sec) cursor++;
    const a = aims();
    yield;
    for (let i = 0; i < a.fast; i++) fast(0.02 + 0.95 * rnd());
    for (let i = 0; i < a.cars; i++) { if (i % 8 === 7) yield; through(0.03 + 0.9 * rnd()); }
    yield;
    onDutyNow(1);
    yield;
    for (const line of lines) for (const t0 of departures(line)) if (t0 <= sec && t0 > sec - 460) sendBus(line, t0, sec - t0);
    post(1);
    yield;
    for (let i = 0; i < a.guests; i++) { if (i % 6 === 5) yield; guest(rnd()); }
    runners = []; runOut(0.1 + 0.75 * rnd());
    // people who already wait for the next bus
    for (const st of stops.values()) { const n = Math.floor(rnd() * 2.6 * env.people); for (let i = 0; i < n; i++) { const w = walkers.add(lookOf(hash(Math.floor(rnd() * 1e9)), 'bus_rider'), {}); w.node = st.node; w.from = st.name; w.to = 'Bus'; w.x = st.x; w.y = st.y; w.z = st.z; waitForBus(w, st, null, null); } }
    for (const name of ['se', 'nw']) { const n = Math.floor((2 + rnd() * 5) * env.people); for (let i = 0; i < n; i++) { const p = pickOf(plat[name]); if (p.taken) continue; const w = walkers.add(lookOf(hash(Math.floor(rnd() * 1e9)), 'rail_commuter'), {}); w.node = p.node; p.taken = w; w.spot = p; w.train = name; w.from = 'Kilchberg'; w.to = name === 'nw' ? 'Zürich HB' : 'Horgen'; walkers.stay(w, p.x, p.y, p.z, p.look, 'stand', now + 1500, (r) => { release(r); homeward(r, r.x, r.y); }); } }
    nextThrough = nextFast = now;
  }

  function reset(...a) { const g = placing(...a); while (!g.next().done); }

  let slow = 0;
  /** Everything that is decided once a second. */
  function tick(time, secOfDay, dow, e) {
    const was = sec;
    now = time; env = e;
    if (dow !== day) { for (const me of people) me.keep = me.leg; newDay(dow); sec = 0; runBuses(-1, secOfDay); } else runBuses(was, secOfDay);
    sec = secOfDay;
    while (cursor < due.length && due[cursor][0] <= sec) {
      const [, me, i] = due[cursor++];
      if (env.quick && (walkers.all.length > 150 || rnd() < 0.5)) { jump(me, i); continue; }
      depart(me, i, 0);
    }
    trains(); busStops(); letIn();
    const a = aims();
    if (now >= nextThrough) { if (count('cars') - count('cars', 'a3_motorway') < a.cars) through(); nextThrough = now + (0.7 + 1.1 * rnd()) * 105 / Math.max(6, a.cars); }
    if (now >= nextFast) { if (count('cars', 'a3_motorway') < a.fast + 6) fast(); nextFast = now + (0.6 + 0.8 * rnd()) * 34 / Math.max(4, a.fast); }
    if ((slow = (slow + 1) % 4) === 0) {
      post(); onDutyNow(); runOut();
      for (const w of guests) if (w.gone) guests.delete(w);
      if (guests.size < a.guests) guest();
      if (rnd() < 0.10 * env.people) { const st = pickOf([...stops.values()]); if (st && st.wait.length < 6) { const d = someDoor(st.x, st.y, 420), w = walkers.add(lookOf(hash(Math.floor(rnd() * 1e9)), 'bus_rider'), {}); w.node = d.node; w.from = d.name; w.to = `Bus stop ${st.name}`; go(w, st.node, (q) => waitForBus(q, st, null, null), 0, true); } }
      if (env.rails && rnd() < 0.16 * env.people) { const name = rnd() < 0.7 ? 'nw' : 'se', d = pickOf(doors), w = walkers.add(lookOf(hash(Math.floor(rnd() * 1e9)), 'rail_commuter'), {}); w.node = d.node; w.from = d.name; w.to = 'Station'; waitForTrain(w, name, null); }
    }
  }
  /** In a time-lapse most people are simply where they should be. */
  function jump(me, i) {
    if (me.walker || me.vehicle) { me.late = true; return; }
    const leg = me.legs[i];
    me.leg = i;
    if (staysIn(me, leg)) return;
    me.place = leg.to; me.state = leg.to.startsWith('off') ? 'offmap' : 'indoor';
    if (leg.to === 'off:car' && me.drive) { me.awayBy = 'car'; me.drive.car = null; } else if (me.awayBy === 'car') { me.awayBy = null; me.drive.car = me.carLook; }
    if (!leg.to.startsWith('off')) { me.node = leg.to === 'home' ? me.door.node : goalOf(me, leg).node; me.x = points.x[me.node]; me.y = points.y[me.node]; me.z = points.z[me.node]; }
  }

  return { setCitizens, setBuses, setPost, setDuties, duties, ownDrive, parkNear, carTrip, bikeTrip, gateNear, setRunners, get wants() { return `${dutyKey}|${runWanted ? runWanted.length : 0}`; }, get runners() { return runners; }, reset, placing, tick, get people() { return people; }, byId, stops, lines, get tours() { return tours; }, plat, guests, bays, get sec() { return sec; } };
}

export const ACT = {
  home: 'At home', promenade_walk: 'Lakeside walk', work: 'At work', sports: 'Doing sports', shop_coop: 'Shopping at Coop', evening_walk: 'Evening stroll', school: 'At school', dog_walk: 'Walking the dog',
  dining: 'Out for a meal', errand_village: 'Errands in the village', bakery: 'At the bakery', cafe: 'At the café', evening_drive: 'Evening drive', postal_round: 'On the post round', commute_school: 'On the way to school',
  commute_local: 'On the way to work', commute_rail: 'To the station', commute_bus: 'To the bus', commute_car: 'Driving to work',
};
