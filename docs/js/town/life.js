/**
 * What moves the town: the bus timetable, the trains, the post, vehicles with a task and the traffic that only passes through; and the ways in and out of
 * driveways, buses and trains that everybody uses. What the people themselves have in mind is in folk.js; roads.js and walkers.js carry it all out.
 *
 * Everything is at one scale: 2,000 of 9,528 residents, so also one of 4.76 of those who come from outside and of the cars that pass. Timetables are the real ones.
 */
import { WAY } from './net.js?v=33.11';
import { SIZES } from './roads.js?v=33.11';
import { createBuses } from './buses.js?v=33.11';
import { createFolk } from './folk.js?v=33.11';
import { hash } from './residents.js?v=33.11';
import { dayInfo } from './calendar.js?v=33.11';

export const COATS = ['#c53030', '#2b6cb0', '#2f855a', '#d69e2e', '#6b46c1', '#dd6b20', '#334155', '#2c7a7b', '#b83280', '#4a5568', '#1e40af', '#0f766e'];
const TOPS = ['#ef4444', '#06b6d4', '#eab308', '#10b981', '#f97316', '#38bdf8'];
const BAGS = ['#ef4444', '#3b82f6', '#eab308', '#10b981', '#ec4899', '#8b5cf6'];
const HAIRS = ['#2d241c', '#5c4028', '#8a6842', '#3a3430', '#b89458', '#cbd5e1'];
const DOGS = ['#9c6b3b', '#4a3728', '#d4b483', '#2d2d2d', '#b87a4b'];
const PANTS = ['#1e293b', '#263040', '#334155', '#1f2937', '#2b3a4a'];
export const UMBRELLAS = ['#1d4ed8', '#dc2626', '#0284c7', '#059669', '#eab308', '#7c3aed', '#ea580c', '#be123c'];
export const SCARVES = ['#dc2626', '#f59e0b', '#e2e8f0', '#0284c7', '#10b981', '#be185d'];

const DAY = 86400;
const NAMES = {
  poi_coop_kilchberg: 'Coop', poi_post_kilchberg: 'Post office', poi_hallenbad_hochweid: 'Hallenbad Hochweid', poi_tc_kilchberg: 'Tennis club', poi_sportplatz_hochweid: 'Sportplatz Hochweid',
  poi_stockengut: 'Stockengut', poi_bakery_dorf: 'Village bakery', poi_cafe_chez_fritz: 'Chez Fritz', poi_cf_meyer_haus: 'C.F. Meyer-Haus', poi_bahnhof: 'Kilchberg station', poi_lindt_plaza: 'Lindt Home of Chocolate',
  poi_seebad: 'Seebad', poi_sanatorium: 'Sanatorium', poi_kirche: 'Reformed church', poi_st_elisabeth: 'St. Elisabeth', poi_gemeindehaus: 'Gemeindehaus', poi_schulhaus_dorf: 'Schulhaus Dorf',
  poi_schulhaus_brunnenmoos: 'Schulhaus Brunnenmoos', poi_schulhaus_alte_landstr: 'Schulhaus Alte Landstrasse', poi_campus_kilchberg: 'Campus Kilchberg', poi_morfanlage: 'Morfanlage',
  poi_navillepark: 'Navillepark', poi_sulzergut: 'Sulzergut', poi_bendlikon_pier: 'Bendlikon pier', poi_fountain_kirche: 'Church square', poi_fountain_cf_meyer: 'Village fountain', poi_fountain_bahnhof: 'Station square',
  '@Seestrasse 204': 'Chocolate factory', '@Stockenstrasse 124': 'Old people\'s home', '@Stockenstrasse 122a': 'Garden of the old people\'s home', '@Brunnenmoosstrasse 15': 'Kindergarten Brunnenmoos', '@Böndlerstrasse 29': 'Nursery in Böndler',
  '@Stockenstrasse 75': 'Nursery in Stocken', '@Alte Landstrasse 166.1': 'Works yard', '@Alte Landstrasse 98': 'Village restaurant', '@Alte Landstrasse 140': 'Pizzeria', '@Seestrasse 30': 'Lakeside restaurant',
  '@Bahnhofstrasse 15': 'Station restaurant', '@Hochweidstrasse 13': 'Sports hall Hochweid',
};
/** A place in words. '+Rebweg/12' is a corner of that street; '~Horn/7' is only "Horn": where in that part of Kilchberg is nobody's business. */
export const placeName = (poi) => NAMES[poi] || (poi && /^[~+]/.test(poi) ? poi.slice(1).split('/')[0] : '') || (poi && poi.startsWith('poi_res_') ? poi.slice(8).replace(/(^|_)(\w)/g, (m, a, b) => (a ? ' ' : '') + b.toUpperCase()) : 'Kilchberg');

export { hash };
const part = (h) => (h % 100003) / 100003;

export function createLife(net, roads, walkers, rnd) {
  const { lanes, points, drives, spots, places, doors } = net;
  const pickOf = (a) => a[Math.floor(rnd() * a.length) % a.length];
  const lane = (id) => lanes[id];
  let now = 0;                         // running seconds of the simulation
  let sec = 0;                         // second of the day
  let day = 1;
  const T = { get now() { return now; }, get sec() { return sec; }, get env() { return env; }, get day() { return day; } };
  const soon = [], later = (s, fn) => soon.push([now + s, fn]);
  let env = { rush: 1, people: 1, leisure: 1, night: 0, wet: 0, cold: false, snow: false, season: 'summer', temp: 18, quick: false, rails: null };

  // ---- places ------------------------------------------------------------------------------------------------------------
  const at = (n) => ({ x: points.x[n], y: points.y[n], z: points.z[n] });
  // where a bus waits at the end of its line nobody gets into a driveway beside it: no car is sent there
  for (const b of Object.values(net.buses)) {
    const ends = b.rest ? [b.rest] : [];
    b.stops.forEach(([, i, m, , , leg], k) => { const p = b.stops[k - 1], n = b.stops[k + 1]; if (!p || !n || p[5] !== leg || n[5] !== leg) ends.push([i, m + 3.2]); });
    for (const [i, front] of ends) {
      const L = lanes[b.way[i]];
      for (const d of drives) if (L && d.road === L.road.id) { const q = roads.laneOfDrive(d, L.id); if (q.s > front - 19 && q.s < front + 5) d.shut = true; }
    }
  }
  const bays = drives.filter((d) => d.bay && !d.shut);
  for (const d of drives) {
    const e = d.line.at(d.line.len, 0, {});
    d.x = e.x; d.y = e.y; d.z = e.z; d.tx = e.tx; d.ty = e.ty;
    d.name = d.door ? d.door.name : ''; d.coming = []; d.ghost = null;
  }
  const drivesOf = new Map();
  for (const d of drives) if (d.name) { if (!drivesOf.has(d.name)) drivesOf.set(d.name, []); drivesOf.get(d.name).push(d); }
  const footOf = (d) => (d.foot === undefined ? (d.foot = net.nearPoint(d.x, d.y, 30)) : d.foot);
  const benches = spots.filter((s) => s.tag === 'bench' || s.tag === 'table');
  const inLanes = lanes.filter((L) => !L.fast && net.gates.has(L.from)), outLanes = lanes.filter((L) => !L.fast && net.gates.has(L.to));
  const weight = (L) => (L.road.rank >= 6 ? 12 : L.road.rank >= 5 ? 2.2 : 0.25);
  const pickLane = (list, r, only = 0) => { let s = 0; for (const L of list) if (L.road.rank >= only) s += weight(L); s *= r; for (const L of list) if (L.road.rank >= only) { s -= weight(L); if (s < 0) return L; } return list[0]; };

  const doorOf = (poi, h) => { const p = places[poi]; if (p && p.doors && p.doors.length) return doors[p.doors[h % Math.min(2, p.doors.length)]]; return null; };
  const freeSpot = (list, x, y, far) => { let best = null, bd = far; for (const s of list) { if (s.taken) continue; const d = Math.hypot(s.x - x, s.y - y) * (0.6 + 0.8 * rnd()); if (d < bd) { bd = d; best = s; } } return best; };

  // ---- on foot -------------------------------------------------------------------------------------------------------------
  const release = (w) => { if (w.spot) { w.spot.taken = null; w.spot = null; } };
  function go(w, node, end, share = 0, often = false) {
    release(w);
    const on = w.onWay, best = on ? alongside(on, node, often, true) : null, path = on ? best && best.path : walkers.route(w.node, node, often);
    w.onWay = null;
    if (!path) { walkers.fade(w, w.lost || null); return 0; }
    w.begin = best ? best.at : 0;
    const len = walkers.lengthOf(path) - w.begin;
    w.node = node;
    if (!path.length) { end(w); return 0; }
    walkers.walk(w, path, end, w.begin + share * len);
    return len;
  }
  /** The path between a place p in the middle of a way { way, s } and a node, by whichever end of that way is the shorter. */
  function alongside(p, node, often, from) {
    const W = p.way;
    let best = null;
    for (const [e, m] of [[W.a, p.s], [W.b, W.len - p.s]]) {
      const r = from ? walkers.route(e, node, often) : walkers.route(node, e, true), l = r ? walkers.lengthOf(r) + m : 1e9;
      if (r && (!best || l < best.l)) best = from ? { l, e, at: W.len - m, path: [{ way: W, rev: e === W.a }, ...r] } : { l, e, short: m, path: [...r, { way: W, rev: e === W.b }] };
    }
    return best;
  }
  /** On foot to a place in the middle of a way, along the way itself. */
  function goAlong(w, p, end) {
    release(w);
    const best = w.onWay && w.onWay.way === p.way ? { l: Math.abs(p.s - w.onWay.s), short: p.s > w.onWay.s ? p.s : p.way.len - p.s, at: p.s > w.onWay.s ? w.onWay.s : p.way.len - w.onWay.s, path: [{ way: p.way, rev: p.s <= w.onWay.s }] } : alongside(p, w.node, true, false);
    if (!best) { walkers.fade(w, w.lost || null); return 0; }
    w.node = p.node; w.begin = best.at || 0;
    walkers.walk(w, best.path, (q) => { q.onWay = p; end(q); }, w.begin, best.short);
    return best.l;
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
  let folk = null;
  const waiting = [];                  // vehicles that want to come in as soon as there is room
  const paint = (h) => { let c = h % 997; while (c % 29 === 17 || c % 11 === 4 || c % 13 === 7) c++; return c; };      // no fire engines, no post, no gold
  function arrive(make, L, s, v = 9, lost = null) { waiting.push({ make, L, s, v, since: now, lost }); }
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
  /** The end of a way by car: it stands in a driveway or a bay, or drives on down into the garage (`hide`). */
  const parkIn = (d, look, done, hide = false) => ({ type: 'drive', park(v) { if (hide) { d.ghost = { look, from: now, dir: -1 }; if (v) v.parked = true; } else { d.taken = false; d.car = look; } if (done) done(d); } });

  /** From outside the town into a driveway. */
  function driveHome(gate, d, look, done, share = 0, hide = false, got = null, lost = null) {
    const ids = toDrive(gate.id, d);
    if (!ids) return null;
    const path = roads.chainInto(ids, 0, d, SIZES.car[0]);
    if (!path) return null;
    if (!hide) d.taken = true;
    const make = () => { const v = roads.make('car', look); v.v = 8; if (hide) d.coming.push(v); if (got) got(v); return roads.enter(v, path, 0.5, parkIn(d, look, done, hide)); };
    return startAt(path, make, gate, share, lost);
  }

  /** Puts a vehicle that is already under way somewhere along its path, or lets it come in at the start. */
  const SPOT = {};
  function startAt(path, make, L, share, lost = null) {
    if (share <= 0) { arrive(make, L, 0.5, 9, lost); return true; }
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
    arrive(make, L, 0.5, 9, lost);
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
  /** [{ id, kind, look, streets: [names], every, dwell, stopAt, guests, pause }] as long as they should be under way. */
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
      if (share > 0 && d.pause) { const r = part(hash(d.id, Math.floor(sec / 300), 3)); if (r > 0.16) { q.rest = now + (r - 0.16) * d.pause; continue; } }      // between two coaches there is a while without one
      const w = dutyWay(d, q.n++);
      if (!w) { q.rest = now + 60; continue; }
      const len = w.path[w.path.length - 1].b, halts = [];
      if (d.stopAt) {                                                   // a coach stops where the buses do
        for (const st of stops.values()) if (st.poi === d.stopAt) { const p = w.path.find((x) => x.type === 'lane' && x.obj === st.L); if (p && !halts.length) halts.push({ S: p.o + st.m + 3.2, dwell: d.dwell, st, name: st.name, coach: d.guests || 0 }); }
      } else if (d.every) {
        for (let S = 45 + 20 * part(hash(d.id)); S < len - 40; S += d.every) { const p = w.path.find((x) => x.a <= S && x.b > S); if (p && p.type === 'lane' && p.obj.road.rank < 6 && S - p.a > 14 && p.b - S > 16) halts.push({ S, dwell: d.dwell, name: p.obj.road.name || 'Kilchberg', pass: true }); }
      }
      const make = () => { const v = roads.make(d.kind, { group: 'duty', id: d.id, duty: d, label: d.look.label }); v.v = 5; if (d.push) v.push = d.push; v.halts = halts.map((h) => ({ ...h })); q.v = v; q.coming = false; v.left = () => { q.rest = now + (d.pause || 40); }; return roads.enter(v, w.path, 0.5, { type: 'gate' }); };
      q.coming = true;
      startAt(w.path, make, w.first, share > 0 ? 0.04 + 0.86 * part(hash(d.id, Math.floor(sec / 300))) : 0);
      const wait = waiting[waiting.length - 1];
      if (q.coming && wait && wait.make === make) wait.lost = () => { q.coming = false; };
    }
  }

  // ---- vehicles that follow somebody's own plan --------------------------------------------------------------------------------------
  /** The driveway at a place (metres), kept free for a car of its own. */
  function ownDrive(x, y) { const d = drives.reduce((a, b) => (Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a)); if (d) { d.own = true; if (folk) folk.moveOut(d); d.owner = null; d.garage = false; d.car = null; } return d || null; }
  /** A free place to park near a point, for a car that stays a while. */
  function parkNear(x, y, far = 260) {
    let best = null, bd = far;
    for (const b of drives) if (!b.owner && !b.garage && !b.taken && !b.own && !b.car && !b.shut) { const e = Math.hypot(b.x - x, b.y - y) * (b.bay ? 0.55 : 1); if (e < bd) { bd = e; best = b; } }
    return best;
  }
  /** A car goes from one place to another; done() when it stands there. */
  function carTrip(look, from, to, done, share = 0) {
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
    const inside = (q, s) => s > 8 && s < q.len - 8;
    // a street from which one gets everywhere, or else one that has at least a way out and a way in
    const r = net.nearRoad(home.x, home.y, 90, (q, s) => inside(q, s) && lane(q.id * 2).main && lane(q.id * 2 + 1).main) || net.nearRoad(home.x, home.y, 90, inside);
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
    const make = () => { const v = roads.make('bike', look); v.v = 3; v.fadeIn = 3; o.v = v; if (look.me) look.me.vehicle = v; v.left = done; return roads.enter(v, path, 0.6, out ? { type: 'gate' } : { type: 'stop', done }); };
    if (share > 0) startAt(path, make, lane(best.ids[0]), share, done); else waiting.push({ make, L: lane(best.ids[0]), s: (out ? best.s : 0) + 0.6, v: 3, since: now, lost: done });
    return o;
  }
  /** One of several streets, the big one rather than the small ones. */
  function gateBy(list, h) { return list.length ? pickLane(list, part(hash(h, 5))) : null; }
  /** The street that leaves the town nearest to a point. */
  function gateNear(x, y, out) { let best = null, bd = 1e9; for (const L of out ? outLanes : inLanes) if (L.road.rank >= 5 && L.road.hw > 2.6) { const n = out ? L.to : L.from, d = Math.hypot(points.x[n] - x, points.y[n] - y); if (d < bd) { bd = d; best = L; } } return best; }

  // ---- traffic that passes through ---------------------------------------------------------------------------------------------
  let nextThrough = 0, nextFast = 0;
  // Counting station 109 on the Seestrasse, 2025: 14,487 vehicles a day, 826 an hour by day, 158 by night. A good part of them are people of the town
  // and those who work or visit there; the others only pass, and the small streets carry a little too. Those who pass are not people of Kilchberg: the town
  // has fewer residents here than in reality, but the streets are as long as they are, so they are not made fewer. The number is spread over all the streets that lead in and out: on the
  // Seestrasse alone a quarter to a third of the counted vehicles pass. With all of them there (and twice as many in stress_town) the junctions jam.
  const COUNTED = 14487, PASSING = 0.8;
  const WEEKDAY = [0.7, 0.4, 0.3, 0.3, 0.6, 1.9, 4.8, 7.3, 6.9, 5.5, 5.2, 5.6, 5.9, 5.8, 5.8, 6.2, 7.3, 8.2, 6.6, 4.6, 3.2, 2.6, 2.3, 1.5], WEEKEND = [1.8, 1.3, 1, 0.8, 0.7, 0.9, 1.6, 2.4, 3.7, 5.2, 6.6, 7.4, 7.3, 7.3, 7.6, 7.7, 7.7, 7.4, 6.5, 5.1, 3.8, 2.9, 2.2, 1.6];
  /** Vehicles an hour that pass through at this time of the day. */
  function flow() {
    const list = day === 0 || day === 6 ? WEEKEND : WEEKDAY, f = (sec / 3600 + 23.5) % 24, i = Math.floor(f), a = list[i], b = list[(i + 1) % 24], share = a + (b - a) * (f - i);
    return COUNTED * share / 100 * PASSING * (day === 0 ? 0.78 : day === 6 ? 0.96 : 1.06) * (env.snow ? 0.8 : 1) * env.rush;
  }
  function through(share = 0) {
    const r = rnd(), kind = r < 0.8 ? 'car' : r < 0.88 ? 'van' : r < 0.93 ? 'truck' : 'bike';
    const big = kind === 'truck', a = pickLane(inLanes, rnd(), big ? 6 : kind === 'bike' ? 0 : 0), b = pickLane(outLanes, rnd(), big ? 6 : 0);
    if (b.road === a.road) return;
    const ids = roads.route(a.id, b.id, big);
    if (!ids) return;
    const path = roads.chain(ids, 0, -1), h = hash(Math.floor(rnd() * 1e9));
    const make = () => { const v = roads.make(kind, { group: kind === 'bike' ? 'cyclists' : 'cars', colorIdx: paint(h), passing: true, label: `Through traffic · ${a.road.name || 'Kilchberg'} → ${b.road.name || 'Zürich'}` }); v.v = kind === 'bike' ? 4.5 : 8; return roads.enter(v, path, 0.5, { type: 'gate' }); };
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
  const buses = createBuses({ net, roads, at, spots, placeName, arrive }), { stops, lines } = buses;
  const ZURICH = /^Zürich/;
  /** People get off and on while a bus stands at its stop. */
  function busStops() {
    for (const v of roads.all) {
      if (!v.halt || !v.halt.st) continue;
      const h = v.halt, st = h.st;
      if (v.look.group === 'duty') {
        if (h.served) continue;
        h.served = true;
        for (let i = 0; i < h.coach; i++) {
          const q = roads.spot(v, v.S - (i % 2 ? 8.4 : 1.6), v.W / 2 + 0.6, {}), d = doorOf('poi_lindt_plaza', i), w = walkers.add(lookOf(hash(Math.floor(rnd() * 1e9)), 'lindt_visitor'), {});
          w.node = st.node; w.alpha = w.alpha0 = 0; w.from = 'Tourist coach'; w.to = 'Lindt Home of Chocolate';
          walkers.stay(w, q.x, q.y, st.z, null, 'stand', now + 2 + i * 2.2, (p) => { if (d) go(p, d.node, (r) => walkers.fade(r)); else walkers.fade(p); });
        }
        continue;
      }
      const door = (k) => { const q = roads.spot(v, v.S - [2.0, 5.2, 8.6, 12.6][k % (v.kind === 'bus_artic' ? 4 : 3)], v.W / 2 + 0.5, {}); return q; };
      const line = v.look.line;
      if (!h.served) {
        h.served = true; st.since = now; st.boarding = 0;
        folk.alight(v, h).forEach((out, i) => out(door(i)));
      }
      if (!h.on || !st.wait.length) continue;                          // it ends here
      let n = 0;
      st.wait.forEach((w, i) => {                                       // also those who come while it waits for its time
        if (w.gone || w.state !== 'stay' || (w.lines && !w.lines.includes(line.spec.line)) || (w.bound && !w.bound.test(h.to))) return;
        const q = door(i + 1);
        st.boarding++; n++;
        w.lines = null; w.stop = null;
        walkers.stay(w, q.x, q.y, w.z, Math.atan2(q.tx, -q.ty), 'stand', now + 1.5 + Math.hypot(q.x - w.x, q.y - w.y) / 0.9, (p) => { st.boarding--; const e = p.aboard; walkers.fade(p, () => { if (e) e(v); }); }, true);
      });
      if (n) st.since = now;
      st.wait = st.wait.filter((w) => !w.gone && w.lines !== null);
    }
  }
  /** Somebody gets off a bus at the kerb, looks about and goes on. */
  function getOff(w, st, q, bus, then) {
    w.node = st.node; w.alpha = w.alpha0 = 0;
    const back = st.near ? 1.2 : 0;
    walkers.stay(w, q.x, q.y, st.z, null, 'stand', 0, () => {});
    walkers.stay(w, q.x + q.ty * back, q.y - q.tx * back, st.z, null, 'stand', now + (!st.tight || !bus ? 2 + rnd() * 3 : 60), then);
    if (st.tight && bus) { const S = bus.S; w.till = () => bus.state === 'gone' || bus.S - S > bus.L + 3; }      // no pavement here: the bus leaves first
    return w;
  }
  /** `bound`: where the bus has to go, for a stop from which buses leave for both ends of the line. */
  function waitForBus(w, st, wanted, aboard, bound = null, tired = null) {
    const q = st.places.find((c) => !c.taken || c.taken.gone || c.taken.stop !== st) || pickOf(st.places) || st;
    if (q !== st) q.taken = w;
    w.lines = wanted; w.aboard = aboard; w.stop = st; w.bound = bound;
    st.wait.push(w);
    walkers.stay(w, q.x, q.y, st.z, st.look + (rnd() - 0.5) * 1.2, 'stand', now + 1900, (p) => { p.lines = null; p.stop = null; p.aboard = null; if (tired) tired(p); else walkers.fade(p, () => aboard(null)); });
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
      plat[east ? 'se' : 'nw'].push({ x: o.x + 0.974 * side * 0.5, y: o.y + 0.225 * side * 0.5, z: o.z, side, along, node: s < w.len / 2 ? w.a : w.b, way: w, s, taken: null, look: Math.atan2(0.225 * side, 0.974 * side) });
    }
  }
  const dwell = { se: false, nw: false };
  /** At the place p of a platform, or at the next free one beside it. */
  function waitForTrain(w, name, p, aboard) {
    let d = 1e9;
    if (p.taken) { const at = p; for (const o of plat[name]) { const m = Math.hypot(o.x - at.x, o.y - at.y); if (!o.taken && m < d) { d = m; p = o; } } }
    if (p.taken) { walkers.fade(w, aboard); return; }
    goAlong(w, p, (q) => {
      if (p.taken) { waitForTrain(q, name, p, aboard); return; }
      p.taken = q; q.spot = p; q.train = name; q.aboard = aboard;
      walkers.stay(q, p.x, p.y, p.z, p.look, 'stand', now + 2400, (r) => { release(r); r.train = null; walkers.fade(r, aboard); });
    });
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
        folk.trainIn(name);
      }
      dwell[name] = here;
    }
  }
  function stepDown(w, p, then) {
    w.node = p.node; w.onWay = p; w.alpha = w.alpha0 = 0;
    walkers.stay(w, p.x + 0.974 * p.side * 1.5, p.y + 0.225 * p.side * 1.5, p.z, p.look + Math.PI, 'stand', 0, () => {});
    walkers.stay(w, p.x, p.y, p.z, p.look + Math.PI, 'stand', now + 2 + rnd() * 5, then);
    return w;
  }

  // ---- the people -----------------------------------------------------------------------------------------------------------------------
  folk = createFolk({
    net, roads, walkers, rnd, T, at, go, sit, release, freeSpot, footOf, paint, buses, stops, lines, plat, later, placeName, ACT, bays, benches, inLanes, outLanes, waiting,
    startAt, toDrive, driveOff, driveHome, parkIn, costOf, bikeTrip, gateBy, waitForBus, waitForTrain, goAlong, getOff, stepDown,
  });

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
  /** How many vehicles pass through at once, by the hour; on the motorway only a part of the real ones, it is not what one looks at. */
  const aims = () => { const f = flow(); return { flow: f, cars: Math.round(f * 0.062), fast: Math.round(5 + f * 0.027) }; };
  const count = (g, c) => { let n = 0; for (const v of roads.all) if (v.look.group === g && (!c || v.look.corridor === c)) n++; return n; };

  /** Fill the town as it is at this moment of the day; stops now and then, so a live picture can go on meanwhile. */
  function* placing(time, secOfDay, dow, e) {
    now = time; sec = secOfDay; env = e;
    for (const v of roads.all.slice()) roads.drop(v);
    for (const l of [...net.lanes, ...net.turns]) l.cars.length = 0;     // nobody from before is in the way of those who are put there now
    for (const w of walkers.all.slice()) walkers.remove(w);
    for (const c of net.crossings) { c.on.length = 0; c.wants = -1; }
    for (const s of spots) s.taken = null;
    for (const s of stops.values()) { s.wait.length = 0; s.boarding = 0; }
    for (const p of [...plat.se, ...plat.nw]) p.taken = null;
    waiting.length = 0; soon.length = 0;
    for (const t of tours) { t.v = null; t.coming = false; t.rest = 0; }
    duties.clear();
    day = dow;
    yield* folk.placing(env.day);
    const a = aims();
    yield;
    buses.begin(now, env.day * DAY + sec);
    yield;
    for (let i = 0; i < a.fast; i++) fast(0.02 + 0.95 * rnd());
    for (let i = 0; i < a.cars; i++) { if (i % 8 === 7) yield; through(0.03 + 0.9 * rnd()); }
    yield;
    onDutyNow(1);
    yield;
    post(1);
    yield;
    runners = []; runOut(0.1 + 0.75 * rnd());
    nextThrough = nextFast = now;
  }

  function reset(...a) { const g = placing(...a); while (!g.next().done); }

  let slow = 0;
  /** Everything that is decided once a second. */
  function tick(time, secOfDay, dow, e) {
    const was = sec;
    now = time; env = e;
    day = dow;
    buses.tick(now, env.day * DAY + secOfDay, env.quick);
    sec = secOfDay;
    folk.tick(env.day);
    for (let i = soon.length - 1; i >= 0; i--) if (soon[i][0] <= now) { const [, fn] = soon[i]; soon.splice(i, 1); fn(); }
    for (const d of drives) if (d.ghost && now - d.ghost.from > 1.6) d.ghost = null;
    trains(); busStops(); letIn();
    const a = aims();
    if (now >= nextThrough) { if (count('cars') - count('cars', 'a3_motorway') < 6 + a.cars * 2) through(); nextThrough = now + Math.max(1, Math.min(600, -Math.log(1 - 0.98 * rnd()) * 3600 / Math.max(3, a.flow))); }
    if (now >= nextFast) { if (count('cars', 'a3_motorway') < a.fast + 6) fast(); nextFast = now + (0.6 + 0.8 * rnd()) * 34 / Math.max(4, a.fast); }
    if ((slow = (slow + 1) % 4) === 0) {
      post(); onDutyNow(); runOut();
    }
  }
  return {
    folk, setPeople: (what) => folk.setPeople(what), setBuses(specs) { buses.set(specs); folk.forget(); }, buses, setPost, setDuties, duties, ownDrive, parkNear, carTrip, bikeTrip, gateNear, setRunners, aims, flow,
    get wants() { return `${dutyKey}|${runWanted ? runWanted.length : 0}`; }, get runners() { return runners; }, reset, placing, tick,
    get people() { return folk.residents; }, get guests() { return folk.visitors; }, get byId() { return folk.byId; }, stops, lines, get tours() { return tours; }, plat, bays, get sec() { return sec; },
  };
}

export const ACT = {
  home: 'At home', asleep: 'Asleep', ill: 'Ill in bed', home_office: 'Working from home', work: 'At work', visit_work: 'With a customer', commute_home: 'Off duty', school: 'At school', nursery: 'At the nursery', after_school: 'At the after-school club', holiday_club: 'At the holiday club', study: 'At university',
  school_run: 'Taking the children to school', school_fetch: 'Fetching the children from school', bring: 'Taking the children there', fetch: 'Fetching the children', shop_coop: 'Shopping at Coop', shop_out: 'Out for the big shop', bakery: 'Buying bread', cafe: 'At the café', lunch: 'At lunch', dining: 'Out for a meal', post: 'At the post office',
  appointment: 'At an appointment', office_visit: 'At the town hall', farm_shop: 'At the farm shop', promenade_walk: 'Out for a walk', evening_walk: 'Evening stroll', short_walk: 'A short walk', dog_walk: 'Walking the dog', run: 'Running', play: 'Out to play', friends: 'With friends',
  festival: 'At the Dorffest', race: 'At the race', tennis: 'Playing tennis', football: 'Playing football', swim: 'Swimming', gym: 'At the gym', yoga: 'Yoga class', dance: 'Dance class', music: 'Music lesson', scouts: 'With the scouts', choir: 'Choir practice', cards: 'Playing cards', church: 'At church', bathing: 'Bathing in the lake', sailing: 'Sailing',
  bike_tour: 'On a bike tour', hike: 'Hiking', ski: 'Skiing', relatives: 'With relatives', city: 'In the city', museum: 'At the museum', theatre: 'At the theatre', city_evening: 'An evening in the city', holidays: 'On holiday', visit: 'Visiting', lindt: 'At the Lindt Home of Chocolate',
  sports: 'Doing sports', errand_village: 'Errands in the village', evening_drive: 'Evening drive', postal_round: 'On the post round',
};
