/**
 * Everybody in the town: 2,000 residents, those who come in to work and the visitors of the day. days.js says what they have in mind; here they do it. They
 * walk to the train that really leaves and get off the one that really arrives, sit in the bus until their stop, take the car of the family out of the
 * driveway or the garage and look for a place to park. Parents and children go together, the smallest in a pram. When something comes in between - a full
 * street, a missed bus, bad weather - they carry on with their day from where they are.
 */
import { createDays, townOfName } from './days.js?v=33.10';
import { hash, homeOf, openResidents, whoIs } from './residents.js?v=33.10';
import { SBB_KILCHBERG_SERVICES } from '../specs/sbb_kilchberg.js?v=33.10';

const DAY = 86400;
const part = (h) => (h % 100003) / 100003;
const isOff = (p) => p.startsWith('off:');
const LEISURE = new Set(['promenade_walk', 'evening_walk', 'short_walk', 'play', 'friends', 'run', 'tennis', 'football', 'scouts', 'bathing', 'sailing', 'cafe', 'farm_shop']);
const TOPS = ['#ef4444', '#06b6d4', '#eab308', '#10b981', '#f97316', '#38bdf8'];

/** The S-Bahn at Kilchberg: seconds of the day at which a train stands at a platform ('se' towards Thalwil, 'nw' towards Zürich). */
export const TRAINS = (() => {
  const out = { se: [], nw: [] };
  for (const s of SBB_KILCHBERG_SERVICES) {
    const t = s.timetable;
    if (!t || !t.minutesPastHour || !(s.stops && s.stops.length)) continue;      // the IC only passes
    for (let h = t.firstHour; h < t.lastHour; h++) for (const m of t.minutesPastHour) out[s.direction === 'southbound' ? 'se' : 'nw'].push({ at: (h * 60 + m) * 60, line: s.line, to: s.destination });
  }
  for (const l of [out.se, out.nw]) l.sort((a, b) => a.at - b.at);
  return out;
})();

export function createFolk(K) {
  const { net, roads, walkers, rnd, T, at, go, sit, release, freeSpot, footOf, paint, buses, stops, lines, plat, later, placeName, ACT } = K;
  const { places, spots, doors, drives, points } = net, lane = (id) => net.lanes[id];
  let pop = { citizens: [], workers: [], households: [] }, days = null;
  let residents = [], staff = [], visitors = [], folk = [];
  const byId = new Map();
  let due = [], cursor = 0, today = NaN, ahead = null;
  const riding = [], comers = [], plans = new Map();

  // ---- where something is -----------------------------------------------------------------------------------------------------------------------
  function doorAt(place, h = 0) {
    if (place[0] === '@') return net.doorByName.get(place.slice(1)) || null;
    if (place[0] === '~' || place[0] === '+') return null;
    const p = places[place];
    return p && p.doors && p.doors.length ? doors[p.doors[h % Math.min(2, p.doors.length)]] : null;
  }
  function nodeAt(place, h = 0) {
    if (place[0] === '~') return net.homeNode(place);
    if (place[0] === '+') return Number(place.slice(place.indexOf('/') + 1));
    const d = doorAt(place, h);
    if (d) return d.node;
    const p = places[place];
    return p && p.spots && p.spots.length ? spots[p.spots[0]].node : -1;
  }
  /** Where somebody comes out on the street and goes in again today; -1 for those who live in another town. */
  const homeAt = (me, n = today) => (me.house ? net.homeNode(homeOf(me.house, n || 0)) : -1);
  const where = (place) => { const n = nodeAt(place); return n < 0 ? null : { x: points.x[n], y: points.y[n] }; };
  const nameOf = (me, place) => (place === 'home' ? me.c.home.neighborhood || 'Kilchberg' : isOff(place) ? (place === 'off:holidays' ? 'their holidays' : place === 'off:mountains' ? 'the mountains' : place === 'off:elsewhere' ? 'another town' : place.slice(4)) : placeName(place));

  // ---- the streets and paths out of the town -----------------------------------------------------------------------------------------------------
  const GATES = { in: { n: [], s: [], w: [] }, out: { n: [], s: [], w: [] } }, edges = { n: [], s: [], w: [] };
  for (const [key, list] of [['in', K.inLanes], ['out', K.outLanes]]) for (const L of list) {
    if (L.road.rank < 5 || L.road.hw < 2.6) continue;
    const p = L.line.at(key === 'out' ? L.len : 0, 0, {}), side = p.y > 1000 ? 'n' : p.x > 150 && p.y < -600 ? 's' : p.x < -600 ? 'w' : null;
    if (!side) continue;
    GATES[key][side].push(L);
    if (key === 'out') { const n = net.nearPoint(p.x, p.y, 60); if (n >= 0) edges[side].push(n); }
  }
  /** The way out towards a town, or in from it: by the big road or past the church, whichever is shorter from here. */
  function gateFor(town, out, d, h) {
    const list = GATES[out ? 'out' : 'in'][townOfName(town)[3]];
    let best = null, bl = 1e9;
    list.forEach((L, i) => {
      const ids = out ? roads.route(d.road * 2, L.id) || roads.route(d.road * 2 + 1, L.id) : K.toDrive(L.id, d);
      if (!ids) return;
      const c = K.costOf(ids) * (0.75 + 0.5 * part(hash(h, i))) * (L.road.rank >= 6 ? 0.75 : 1);
      if (c < bl) { bl = c; best = L; }
    });
    return best;
  }

  // ---- cars -------------------------------------------------------------------------------------------------------------------------------------------
  const cars = [], fleets = new Map(); // the cars of a household
  const free = (d) => !d.car && !d.taken && !d.owner && !d.own && !d.garage && !d.shut;
  const nearest = (list, x, y, far, ok) => { let b = null, bd = far; for (const d of list) { const e = Math.hypot(d.x - x, d.y - y); if (e < bd && ok(d)) { bd = e; b = d; } } return b; };
  const newCar = (id, me) => { const car = { id, at: null, hide: false, gone: false, by: null, home: null, look: { group: 'citizenCars', id: `citizen-car-${id}`, me, colorIdx: paint(hash(id) >>> 3), label: '' } }; car.look.carOf = car; cars.push(car); return car; };

  const lots = new Map();
  /** Every car gets its place: a driveway in its part of Kilchberg, or a garage there. */
  function assignParking() {
    cars.length = 0;
    for (const d of drives) { d.owner = null; d.garage = false; d.ghost = null; d.coming = []; if (!d.own) { d.car = null; d.taken = false; } }
    const real = drives.filter((d) => !d.bay && !d.own && !d.shut);
    const drivers = new Map(), pin = (x, y, far) => { const d = nearest(real, x, y, far, (q) => !q.owner && !q.garage); if (d) d.garage = true; return d; };
    for (const c of [...pop.workers, ...pop.citizens]) if (c.job && c.job.by === 'car' && /^(@|~|poi_)/.test(c.job.at)) drivers.set(c.job.at, (drivers.get(c.job.at) || 0) + 1);
    for (const p of ['poi_lindt_plaza', 'poi_bahnhof', 'poi_coop_kilchberg', 'poi_kirche', 'poi_seebad', 'poi_hallenbad_hochweid']) drivers.set(p, (drivers.get(p) || 0) + 9);
    for (const [place, n] of drivers) { const q = n >= 3 && where(place); if (q && !nearest(real, q.x, q.y, 90, (d) => d.garage)) pin(q.x, q.y, 220); }
    // the cars of a part of Kilchberg share the driveways and garages there
    const near = new Map(), crowd = {}, parts = [...net.homes.keys()];
    for (const part of parts) { const seen = new Map(); for (const n of net.homes.get(part)) seen.set(n, (seen.get(n) || 0) + 1); for (const [n, k] of seen) near.set(n, [part, k]); }
    lots.clear();
    for (const part of parts) lots.set(part, { open: [], ramps: [], fleet: [] });
    for (const d of real) { let b = null, bd = 1e9; for (const [n, q] of near) { const e = Math.hypot(points.x[n] - d.x, points.y[n] - d.y); if (e < bd) { bd = e; b = q; } } if (b) { crowd[d.id] = b[1]; lots.get(b[0]).open.push(d); } }
    fleets.clear();
    for (const h of pop.households) {
      const grown = h.people.filter((c) => c.age > 17), list = [];
      for (let k = 0; k < h.cars; k++) { const car = newCar(`${h.id}_${k}`, byId.get((grown[k % Math.max(1, grown.length)] || h.people[0]).id)); car.part = lots.has(h.neighborhood) ? h.neighborhood : 'Schwelle'; list.push(car); lots.get(car.part).fleet.push(car); }
      fleets.set(h.id, list);
    }
    for (const q of lots.values()) {                                   // where many live in a few houses, most cars stand below: some ramps for them
      q.open.sort((a, b) => crowd[b.id] - crowd[a.id] || a.id - b.id);
      for (const d of q.open.slice(0, Math.ceil(q.fleet.length / 25))) d.garage = true;
      q.ramps = q.open.filter((d) => d.garage); q.open = q.open.filter((d) => !d.garage);
      q.fleet.sort((a, b) => hash(a.id, 9) - hash(b.id, 9)).forEach((car, k) => { car.out = k < q.open.length * 0.9; });
      for (const car of q.fleet) car.home = homeLot(car);
    }
  }
  /** A car has no fixed place either: for every night it gets another driveway of its part of Kilchberg, or a garage there. */
  function homeLot(car) {
    const q = lots.get(car.part), k = hash(car.id, today || 0);
    if (car.out) for (let i = 0; i < q.open.length; i++) { const d = q.open[(k + i) % q.open.length]; if (!d.owner && !d.own && !d.garage && !d.car && !d.taken) { d.owner = car; return { d, hide: false }; } }
    const ramps = q.ramps.filter((d) => d.garage);
    return { d: ramps[k % ramps.length] || nearest(drives, q.open[0].x, q.open[0].y, 1e9, (d) => d.garage), hide: true };
  }
  /** It leaves home: the driveway is for anybody again, and another one is kept for its return. */
  function gone(car, d) { const old = car.home; if (!old || old.d !== d) return; car.home = homeLot(car); if (old.d.owner === car) old.d.owner = null; }
  /** Somebody else needs this driveway: its car stands somewhere else from now on. */
  function moveOut(d) { const car = d.owner; if (!car || !car.home) return; const here = car.at === d; if (here) { take(car); put(car, car.home); } else gone(car, d); }
  /** A car stands at a place, or is somewhere below in the garage. */
  function put(car, lot) { if (car.at && car.at !== lot.d) take(car); car.at = lot.d; car.hide = lot.hide; car.gone = false; if (!lot.hide) { lot.d.car = car.look; lot.d.taken = false; } }
  function take(car) { const d = car.at; if (d && !car.hide && d.car === car.look) { d.car = null; d.taken = false; } car.at = null; if (d) gone(car, d); }
  /** Where to leave the car near a place in the town. */
  function lotNear(x, y, long = false) {
    const g = nearest(drives, x, y, 420, (d) => d.garage);
    if (long && g && Math.hypot(g.x - x, g.y - y) < 130) return { d: g, hide: true };
    const b = nearest(K.bays, x, y, long ? 120 : 210, free) || nearest(drives, x, y, 110, free);
    return b ? { d: b, hide: false } : g ? { d: g, hide: true } : null;
  }

  // ---- who there is ----------------------------------------------------------------------------------------------------------------------------------------
  const NEW = { state: 'indoor', place: 'home', leg: -1, late: false, walker: null, vehicle: null, ride: null, with: null, car: null, x: 0, y: 0, z: 0 };
  function human(c, i) {
    const h = hash(c.id), house = c.outside || c.visitor ? null : c.family || { id: c.id, neighborhood: c.home && c.home.neighborhood }, a = c.appearance || {};
    const me = { ...NEW, c, i, h, house, legs: [], flock: [], node: -1, pace: (1.2 + 0.3 * part(h >>> 2)) * (c.age > 78 ? 0.68 : c.age > 68 ? 0.85 : c.age < 6 ? 0.74 : c.age < 10 ? 0.88 : 1) };
    me.look = { role: 'citizen', h, coatCol: a.coat, pantsCol: a.pants, hairCol: a.hair, bagCol: a.bag || null, hatCol: a.hat || null, hasDog: false, dogCol: a.dog || '#9c6b3b', hasStroller: false, partnerCoat: null, partnerHair: null, me, age: c.age };
    me.wears = { coat: a.coat, bag: a.bag || null };
    me.node = homeAt(me);
    return me;
  }
  /** What residents.js opened, or just a list of people. */
  function setPeople(what) {
    for (const me of folk) drop(me);
    pop = Array.isArray(what) ? openResidents(what) : what || openResidents([]);
    byId.clear();
    residents = pop.citizens.map((c, i) => human(c, i));
    staff = pop.workers.map((c, i) => human(c, residents.length + i));
    visitors = []; folk = [...residents, ...staff];
    for (const me of folk) byId.set(me.c.id, me);
    assignParking();
    for (const me of staff) if (me.c.job.by === 'car') { me.own = newCar(me.c.id, me); me.own.gone = true; }
    days = createDays(pop, where, net.strolls());
    today = NaN; ahead = null; due = []; cursor = 0; known = -1; plans.clear();
    return residents;
  }
  /** People who were added by hand have a list of hours instead of a life: to where they say, and home. */
  function byHours(c, dow) {
    const list = (dow === 0 || dow === 6 ? c.weekendRoutine : c.routine) || [], legs = [];
    let cur = 'home';
    list.forEach((s, i) => {
      const to = s.activity === 'home' || !places[s.targetPoi] ? 'home' : s.targetPoi;
      if (to === cur) return;
      legs.push({ t: s.startMin * 60 + (hash(c.id, i) % 300), to, from: cur, act: s.activity, by: s.transport === 'bike' ? 'bike' : 'walk', end: s.endMin * 60, indoor: s.indoor !== false, open: s.indoor === false, slot: i, car: null });
      cur = to;
    });
    return legs;
  }

  function drop(me) {
    if (me.walker && !me.walker.gone) { release(me.walker); walkers.remove(me.walker); }
    if (me.vehicle && me.vehicle.kind && me.vehicle.state !== 'gone') roads.drop(me.vehicle);
    me.walker = null; me.vehicle = null; me.ride = null;
  }

  // ---- connections -------------------------------------------------------------------------------------------------------------------------------------------
  const calls = { out: { n: [], s: [] }, in: { n: [], s: [] }, all: [] };
  let known = -1;
  /** From which stops one gets where, once the bus lines are there. */
  function learnLines() {
    if (known === lines.length) return;
    known = lines.length;
    for (const l of [calls.out.n, calls.out.s, calls.in.n, calls.in.s, calls.all]) l.length = 0;
    for (const line of lines) (line.legs || []).forEach((list, q) => {
      const to = line.spec.legs[q].to, north = /^Zürich/.test(to), south = /^(Rüschlikon|Thalwil)/.test(to), local = /^16[23]$/.test(line.spec.line);
      list.forEach((h, k) => {
        const c = { line, q, k, st: h.st, to, last: k === list.length - 1 };
        calls.all.push(c);
        if (north && !c.last) calls.out.n.push(c); if (south && !c.last) calls.out.s.push(c);
        if (!north && !local) calls.in.n.push(c); if (north && /^(165|N16)$/.test(line.spec.line) && line.legs.length === 1) calls.in.s.push(c);
      });
    });
  }
  const timesOf = (c, n) => { const d = buses.dayOf(c.line, n); d.at = d.at || new Map(); const key = c.q * 100 + c.k; let l = d.at.get(key); if (!l) d.at.set(key, l = (d.trips[c.q] || []).map((t) => t[c.k]).sort((a, b) => a - b)); return l; };
  /** The last departure up to `t` (or the first one after it), in seconds of the day. */
  function clockOf(list, t, after = false) {
    let lo = 0, hi = list.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] <= t) lo = m + 1; else hi = m; }
    return after ? (lo && list[lo - 1] === t ? t : list[lo]) : lo ? list[lo - 1] : list[0];
  }
  const secs = { se: TRAINS.se.map((q) => q.at), nw: TRAINS.nw.map((q) => q.at) };
  const platform = (town) => (townOfName(town)[3] === 's' && town !== 'Rüschlikon' || town === 'mountains' && true ? 'se' : 'nw');
  const mid = (name) => plat[name][Math.floor(plat[name].length / 2)].node;
  /** By a bus of the town: from one place to another, if that saves some minutes on foot. */
  function hop(a, b, before, n, walk, pace) {
    let best = null, bc = walk - 240;
    const near = new Map(), far = (st, node) => { const key = `${st.key}|${node}`; let v = near.get(key); if (v === undefined) near.set(key, v = Math.hypot(st.x - points.x[node], st.y - points.y[node]) > 420 ? 1e9 : walkers.far(node, st.node) / pace); return v; };
    for (const line of lines) (line.legs || []).forEach((list, q) => {
      for (let i = 0; i < list.length - 1; i++) {
        const w1 = far(list[i].st, a);
        if (w1 > 420) continue;
        for (let j = i + 1; j < list.length; j++) {
          const w2 = far(list[j].st, b);
          if (w1 + w2 > bc) continue;
          const T1 = timesOf({ line, q, k: i }, n), T2 = timesOf({ line, q, k: j }, n), k = T2.length ? T2.findLastIndex((t) => t + w2 + 60 <= before) : -1;
          if (k < 0 || T2[k] - T1[k] < 0 || before - (T2[k] + w2) > 720) continue;
          const c = w1 + w2 + (T2[k] - T1[k]) + (before - T2[k] - w2) * 0.4 + 60;
          if (c < bc) { bc = c; best = { line: line.spec.line, a: list[i].st, b: list[j].st, at: T1[k], arr: T2[k], w: w1, w2, to: line.spec.legs[q].to }; }
        }
      }
    });
    return best;
  }

  /** Metres on foot between two places: along the real paths to where many go (counted when the day is made), a good guess otherwise. */
  const busyAt = new Set(), known_ = (p) => busyAt.has(p);
  function pathOf(leg, from, to) {
    const m = known_(leg.to) ? walkers.far(from, to) : known_(leg.from) ? walkers.far(to, from) : 1e9;
    return m < 1e8 ? m : Math.hypot(points.x[from] - points.x[to], points.y[from] - points.y[to]) * GUESS;
  }
  const GUESS = 1.45;
  /** How many seconds a way takes from the door until one is there. */
  function wayOf(leg, from, to, pace) {
    const T_ = isOff(leg.to) ? townOfName(leg.to.slice(4)) : null, r = leg.ride;
    if (T_) return leg.to === 'off:holidays' ? 7200 : r ? r.at - leg.at + Math.max(360, (T_[0] - 14) * 60) : 60 * (leg.by === 'car' ? T_[1] : leg.by === 'bike' ? T_[2] || T_[1] : leg.by === 'walk' || leg.by === 'run' ? (T_[2] || 20) * 2.2 : T_[0]);
    if (to < 0) return 600;
    if (isOff(leg.from)) return r ? r.at - leg.at + 60 + (r.kind === 'bus' ? Math.min(3000, walkers.far(to, r.st.node)) : Math.min(3000, (known_(leg.to) ? walkers.far(mid(r.name), to) : walkers.far(to, mid(r.name))))) / pace : leg.by === 'car' ? 330 : leg.by === 'bike' ? 280 : 900;
    if (from < 0) return 600;
    if (leg.hop) return leg.hop.arr - leg.at + 30 + leg.hop.w2;
    const m = pathOf(leg, from, to);
    return leg.by === 'car' ? 150 + m / 6 : leg.by === 'bike' ? 60 + m / 4.5 : 10 + m / pace;
  }

  /** The exact minute somebody sets out: so that they are there when it begins, and catch the train or the bus that brings them there in time. `free`: before that they are busy elsewhere. */
  function fit(me, leg, n, pace, free = 0) {
    leg.at = leg.t; leg.ride = null; leg.hop = null; leg.pace = pace;
    const from = leg.from === 'home' ? homeAt(me, n) : isOff(leg.from) ? -1 : nodeAt(leg.from, hash(me.h, leg.slot - 1)), to = isOff(leg.to) ? -1 : leg.to === 'home' ? homeAt(me, n) : nodeAt(leg.to, hash(me.h, leg.slot));
    const slack = 60 + 330 * part(hash(leg.group || me.c.id, leg.slot + n)) ** 1.4;      // some are there five minutes early, some just make it
    if (from >= 0 && to < 0 && (leg.by === 'train' || leg.by === 'bus')) {
      const town = leg.to.slice(4), side = townOfName(town)[3] === 's' ? 's' : 'n';
      if (leg.by === 'bus' && calls.out[side].length) {
        let best = null, bw = 1e9;
        for (const c of calls.out[side]) { const d = Math.hypot(c.st.x - points.x[from], c.st.y - points.y[from]); if (d < bw) { const w = walkers.far(from, c.st.node); if (w < bw && timesOf(c, n).length) { bw = w; best = c; } } }
        if (best) { const w = bw / pace, t = clockOf(timesOf(best, n), leg.t + w + 240); leg.ride = { kind: 'bus', line: best.line.spec.line, st: best.st, at: t, to: best.to }; leg.at = t - w - slack; }
      } else {
        const name = platform(town), goal = mid(name), w = walkers.far(from, goal) / pace, t = clockOf(secs[name], leg.t + Math.min(w, 900) + 200), train = TRAINS[name][secs[name].indexOf(t)];
        leg.ride = { kind: 'train', line: train.line, name, at: t, to: train.to }; leg.at = t - w - slack - 20;
        if (w > 640) { const h = hop(from, goal, t - 60, n, w, pace); if (h) { leg.hop = h; leg.at = h.at - h.w - slack; } }
      }
    } else if (from < 0 && to >= 0 && (leg.by === 'train' || leg.by === 'bus')) {
      const town = (leg.town || leg.from.slice(4)), side = townOfName(town)[3] === 's' ? 's' : 'n', early = !!me.c.outside || !!me.c.visitor;
      if (leg.by === 'bus' && calls.in[side].length) {
        let best = null, bw = 1e9;
        for (const c of calls.in[side]) { const d = Math.hypot(c.st.x - points.x[to], c.st.y - points.y[to]); if (d < bw && c.k >= 0 && timesOf(c, n).length) { bw = d; best = c; } }
        if (best) { const t = early ? clockOf(timesOf(best, n), leg.t + 200) : clockOf(timesOf(best, n), leg.t - 240, true); if (t !== undefined && Math.abs(t - leg.t) < 5400) { leg.ride = { kind: 'bus', line: best.line.spec.line, st: best.st, at: t, to: best.to }; leg.at = t - 20; } else leg.by = 'train'; } else leg.by = 'train';
      }
      if (leg.by === 'train') {
        const later_ = leg.end - leg.t > 5400 ? 1100 * part(hash(leg.group || me.c.id, 31 + n)) ** 2 : 0;      // who has time does not run for the first train
        const name = platform(town) === 'se' ? 'nw' : 'se', t = early ? clockOf(secs[name], leg.t + 200) : clockOf(secs[name], leg.t - 240 + later_, true) || secs[name][secs[name].length - 1], train = TRAINS[name][Math.max(0, secs[name].indexOf(t))];
        leg.ride = { kind: 'train', line: train.line, name, at: t, to: train.to }; leg.at = t - 20;
      }
    } else if (from >= 0 && to >= 0 && leg.by === 'walk' && !leg.open && leg.act !== 'home' && (me.c.age > 66 || part(hash(me.h, n + leg.slot)) < 0.3)) {
      const w = Math.hypot(points.x[from] - points.x[to], points.y[from] - points.y[to]) * 1.4 / pace > 900 ? walkers.lengthOf(walkers.route(from, to) || []) / pace : 0;
      if (w > 900) { const h = hop(from, to, leg.t + w + 60, n, w, pace); if (h) { leg.hop = h; leg.at = h.at - h.w - slack; } }
    }
    if (leg.begin !== null && leg.begin !== undefined && !leg.hop && !leg.ride && to >= 0 && !(leg.roam && leg.set != null)) {
      const early = 20 + 100 * part(hash(leg.group || me.c.id, leg.slot + n));
      leg.at = Math.max(free, leg.begin - wayOf(leg, from, to, pace) - early);
    }
    leg.at = Math.max(20, Math.min(DAY - 20, Math.round(leg.at)));
    leg.way = Math.round(wayOf(leg, from, to, pace));
  }

  /** The list of all departures of a day, made in slices. */
  function* draft(n) {
    const dow = (((n + 4) % 7) + 7) % 7, out = { n, list: [], legs: new Map(), visitors: [] };
    learnLines();
    const plans = pop.households.length ? yield* days.build(n) : null;
    let k = 0;
    const one = (me, legs) => {
      let last = 0;
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i], q = legs[i - 1], free = !q ? 0 : q.to === 'home' ? q.at + (q.way || 0) : q.set != null ? l.t : Math.min(l.t, q.end);
        if (l.at === undefined) {
          const g = l.group ? groups.get(l.group) : null;
          fit(me, l, n, g ? g.pace : l.by === 'run' ? 2.65 + 0.5 * part(me.h) : me.pace, free);
          if (g) { if (g.at === undefined) Object.assign(g, { at: l.at, way: l.way, ride: l.ride, hop: l.hop, by: l.by }); else { l.at = g.at; l.way = g.way; l.ride = g.ride; l.hop = g.hop; l.by = g.by; } }
          l.at = Math.max(l.at, last + 1);
        }
        last = l.at;
        out.list.push([l.at, me, i, l.group && l.lead !== me.c.id ? 1 : 0]);
      }
      out.legs.set(me, legs);
    };
    const groups = new Map(), all = [];
    for (const me of [...residents, ...staff]) { const p = plans && plans.get(me.c.id), legs = p ? p.legs : byHours(me.c, dow); all.push([me, legs]); for (const l of legs) if (l.group) { const g = groups.get(l.group); if (g) g.pace = Math.min(g.pace, me.pace); else groups.set(l.group, { pace: me.pace }); } }
    if (plans) for (const p of days.visitors(n)) { const me = human(p.c, 1e6 + out.visitors.length); me.guest = true; me.start = me.place = p.from; me.state = 'offmap'; if (p.car) { me.own = newCar(p.c.id, me); me.own.gone = true; cars.pop(); } out.visitors.push(me); all.push([me, p.legs]); for (const l of p.legs) if (l.group) { const g = groups.get(l.group); if (g) g.pace = Math.min(g.pace, me.pace); else groups.set(l.group, { pace: me.pace }); } }
    yield;
    const many = new Map(); for (const [, legs] of all) for (const l of legs) if (l.by === 'walk' && l.set == null) for (const p of [l.to, l.from]) if (p[0] === '@' || p.startsWith('poi_')) many.set(p, (many.get(p) || 0) + 1);
    busyAt.clear(); for (const [p, k] of many) if (k > 11) busyAt.add(p);
    for (const [me, legs] of all) { one(me, legs); if (++k % 40 === 0) yield; }
    out.from = plans;
    out.list.sort((a, b) => a[0] - b[0] || a[3] - b[3] || a[1].i - b[1].i);
    return out;
  }
  function begin(d, fresh) {
    for (const me of visitors) if (fresh || me.state === 'offmap') byId.delete(me.c.id); else drop(me);
    for (let i = cars.length - 1; i >= 0; i--) if (cars[i].look.me && cars[i].look.me.guest && !d.visitors.includes(cars[i].look.me)) { take(cars[i]); cars.splice(i, 1); }
    visitors = d.visitors;
    for (const me of visitors) { byId.set(me.c.id, me); if (me.own && !cars.includes(me.own)) cars.push(me.own); }
    folk = [...residents, ...staff, ...visitors];
    due = d.list; cursor = 0; today = d.n; ahead = null;
    for (const me of folk) {
      me.legs = d.legs.get(me) || []; for (const l of me.legs) l.there = l.left = undefined; me.leg = -1; me.next = -1; me.late = false; me.now = me.now && !fresh ? me.now : null;
      const p = d.from && d.from.get(me.c.id), start = p ? p.from : me.guest ? me.start : 'home';
      me.note = p ? p.note : null; me.start = start; me.desk = p && p.atDesk ? p.B.filter((b) => b.act === 'home_office').map((b) => [b.s, b.e]) : null;
      if (fresh || (!busy(me) && me.state !== 'outdoor' && me.place !== start)) settle(me, start);
      else if (me.place === 'home' && me.state === 'indoor' && me.house) stand(me, homeAt(me));
    }
    if (fresh) {                                                       // everybody and every car starts at home
      const all = [...fleets.values()].flat();
      for (const car of all) { if (car.at && !car.hide && car.at.car === car.look) { car.at.car = null; car.at.taken = false; } car.at = null; car.by = null; if (car.home.d.owner === car) car.home.d.owner = null; }
      for (const car of all) { car.home = homeLot(car); put(car, car.home); }
    }
    if (fresh) {
      for (const car of cars) if (!car.home) { car.gone = true; car.at = null; car.by = null; }
      for (const me of residents) if (isOff(me.start) && me.legs[0] && me.legs[0].by === 'car') { const car = carOf(me, me.legs[0]); if (car) { take(car); car.gone = true; car.by = me; me.car = car; } }
      for (const h of pop.households) { const car = fleets.get(h.id)[0], j = car && days.journey(h, d.n); if (j && j.by === 'car' && j.from !== d.n && !car.gone) { take(car); car.gone = true; } }
    }
  }
  const settle = (me, place) => {
    me.place = place; me.walker = null; me.vehicle = null; me.ride = null; me.with = null; me.flock.length = 0; me.state = isOff(place) ? 'offmap' : 'indoor';
    if (!isOff(place)) { const n = place === 'home' ? homeAt(me) : nodeAt(place, me.h); if (n >= 0) stand(me, n); }
  };
  const stand = (me, n) => { me.node = n; me.x = points.x[n]; me.y = points.y[n]; me.z = points.z[n]; };

  // ---- on the way --------------------------------------------------------------------------------------------------------------------------------------------------
  const live = (w) => !!w && !w.gone;
  const busy = (me) => !!me.vehicle || !!me.ride || !!me.with || !!me.waits || (live(me.walker) && (me.walker.state === 'walk' || !!me.walker.busy));
  /** Bad weather keeps people at home when nothing calls them; a family decides together. */
  const staysIn = (me, leg) => {
    const e = T.env;
    if (leg.warm && (e.wet || e.temp < 21)) return true;
    if (!leg.open || !LEISURE.has(leg.act)) return false;
    return part(leg.set != null ? hash(leg.say, 90 + today) : hash(leg.group || me.h, 90 + leg.slot * 7 + today)) > (e.wet > 1 ? 0.22 : e.wet ? 0.58 : e.cold ? (leg.act === 'play' ? 0.5 : 0.75) : 1);
  };
  const HEAD = { home: 'On the way home', festival: 'On the way to the Dorffest', race: 'On the way to the race', commute_home: 'On the way home', work: 'On the way to work', visit_work: 'On the way to a customer', school: 'On the way to school', nursery: 'On the way to the nursery', bring: 'Taking the children there', fetch: 'Fetching the children', holidays: 'Leaving for the holidays', study: 'On the way to university', visit: 'Visiting', bathing: 'Going for a swim' };
  const headed = (me, leg) => HEAD[leg.act] || ACT[leg.act] || 'Out and about';

  function dress(me, leg) {
    const L = me.look, run = leg.by === 'run';
    L.role = run ? 'jogger' : 'citizen'; L.coatCol = run ? TOPS[me.h % 6] : me.wears.coat;
    L.hasDog = leg.act === 'dog_walk' || !!leg.dog; L.hasStroller = me.flock.some((q) => q.c.age < 3);
    L.bagCol = run ? null : leg.bag === 'shopping' || (leg.act === 'home' && me.bought) ? '#e5b94c' : /^(school|work|study|commute_home)$/.test(leg.act) || (leg.act === 'home' && me.wears.bag && me.c.does !== 'retired') ? me.wears.bag : leg.bag === 'rucksack' ? '#0f766e' : null;
    me.bought = leg.bag === 'shopping';
  }
  function person(me, node, from, leg) {
    const w = walkers.add(me.look, { id: `cit:${me.c.id}`, pace: (leg && leg.pace) || me.pace });
    w.node = node; w.me = me; w.from = from; w.lost = () => arrived(me);
    me.walker = w; me.state = 'outdoor';
    if (leg) { dress(me, leg); mate(me, w, leg); }
    return w;
  }
  /** Whoever goes with somebody keeps to their pace. */
  function mate(me, w, leg) { const L = leg.group && leg.lead !== me.c.id ? byId.get(leg.lead) : null; w.mate = L && live(L.walker) && L.legs[L.leg] && L.legs[L.leg].group === leg.group ? L.walker : null; }

  /** Those in the pram or in the car are where the one is who takes them along. */
  function letGo(me, fn) { const list = me.flock.splice(0); for (const q of list) { q.with = null; fn(q); } }
  function joined(me, leg) {
    if (!leg.group || leg.lead === me.c.id) return false;
    const L = byId.get(leg.lead), l = L && L.legs[L.leg];
    if (!l || l.group !== leg.group || !(L.vehicle || L.ride || L.waits || live(L.walker)) || L === me) return false;
    if (me.c.age >= 3 && leg.by !== 'car') return false;
    if (live(me.walker)) { release(me.walker); walkers.remove(me.walker); }
    me.walker = null; me.with = L; me.state = 'with'; L.flock.push(me);
    if (L.look && me.c.age < 3 && live(L.walker)) L.look.hasStroller = true;
    return true;
  }

  /** The person got to where the way leads. */
  function arrived(me) {
    const leg = me.legs[me.leg] || me.now;
    me.walker = null; me.vehicle = null; me.ride = null; me.waits = null;
    settleAt(me, leg ? leg.to : 'home'); note(me);
    letGo(me, (q) => { const l = q.legs[q.leg] || leg; settleAt(q, l ? l.to : 'home'); note(q); carryOn(q); });
    carryOn(me);
  }
  /** When somebody really got there; not known of what was over before the page was opened. */
  let replay = false;
  function note(me) { const l = me.legs[me.leg]; if (l && !replay && l.there === undefined && l.to === me.place && !isOff(l.to)) l.there = T.sec; }
  function settleAt(me, place) {
    me.place = place; me.state = isOff(place) ? 'offmap' : 'indoor';
    if (place === 'home' && me.house) stand(me, homeAt(me)); else if (!isOff(place)) { const n = nodeAt(place, hash(me.h, me.leg)); stand(me, n >= 0 ? n : me.node); }
  }
  /** What should have begun meanwhile begins now; what is over by now is left out. */
  function carryOn(me) {
    me.late = false;
    if (me.next <= me.leg) return;
    let j = me.leg + 1;
    while (j < me.next && me.legs[j].end <= T.sec) j++;
    depart(me, j, 0);
  }

  /** Way i of the day begins; `ago` seconds of it are already over. */
  function depart(me, i, ago) {
    const leg = me.legs[i];
    me.next = Math.max(me.next, i);
    if (!leg) return;
    if (busy(me)) { me.late = true; return; }
    me.leg = i; me.now = leg; me.late = false;
    if (leg.to === me.place || staysIn(me, leg)) { if (me.next > i) carryOn(me); return; }
    if (!replay) leg.left = T.sec;
    if (joined(me, leg)) return;
    if (isOff(me.place)) { if (isOff(leg.to)) settleAt(me, leg.to); else comeBack(me, leg, ago); return; }
    let w = live(me.walker) ? me.walker : null;
    if (!w && leg.by !== 'car' && !(ago > 0) && carThere(me.node)) { later(2.5, () => { if (me.now === leg && !busy(me) && !isOff(me.place)) depart(me, i, 0); }); return; }
    if (w) { w.end = null; release(w); w.state = 'walk'; w.pace = leg.pace || me.pace; w.from = nameOf(me, me.place); dress(me, leg); mate(me, w, leg); }
    if (leg.by === 'car' && drive(me, leg, w, ago)) return;
    if (leg.hop && me.hopped !== leg && ago > 0 && !w && T.sec > leg.hop.at + 20 && !(isOff(leg.to) && leg.ride && T.sec > leg.ride.at + 25)) {      // that bus is gone, with them in it: they get off, or are on foot from there
      stand(me, leg.hop.b.node); me.hopped = leg; w = person(me, me.node, `Bus stop ${leg.hop.b.name}`, leg);
      if (isOff(leg.to)) toPlatform(me, leg, w, Math.max(0, T.sec - leg.hop.arr)); else footTo(me, leg, w, Math.max(0, T.sec - leg.hop.arr));
      return;
    }
    if (isOff(leg.to)) { leave(me, leg, w, ago); return; }
    if (leg.by === 'bike' && !w && bikeTo(me, leg, ago)) return;
    w = w || person(me, me.node, nameOf(me, me.place), leg);
    if (leg.hop && me.hopped !== leg && !(ago > 0 && T.sec > leg.hop.arr)) { byBus(me, leg, w, ago); return; }
    footTo(me, leg, w, ago);
  }

  const passing = [];
  /** A vehicle is right there: one waits a moment before one steps out. */
  function carThere(n) {
    if (n < 0) return false;
    const x = points.x[n], y = points.y[n], z = points.z[n];
    roads.hull.near(x, y, 9, passing);
    return passing.some((q) => { const dx = x - q.x, dy = y - q.y; return Math.abs(q.z - z) < 2.5 && Math.abs(dx * q.tx + dy * q.ty) < q.l + 1.6 && Math.abs(dx * q.ty - dy * q.tx) < q.w + 0.7; });
  }

  /** Moves somebody who set out some time ago further along the way. */
  function skip(w, ago, len) {
    if (!w.route) return;
    const m = ago * w.pace, path = w.route, end = w.end;
    w.fresh = true;
    walkers.walk(w, path, end, (w.begin || 0) + Math.min(m, Math.max(0, len - 1)), w.short);
  }

  function goalOf(me, leg) {
    if (leg.to === 'home') return { node: me.house ? homeAt(me) : me.node, indoor: true, name: nameOf(me, 'home') };
    const h = hash(me.h, leg.slot), p = places[leg.to], name = nameOf(me, leg.to);
    if (leg.open && p && p.spots && p.spots.length) { const s = freeSpot(p.spots.map((k) => spots[k]), me.x, me.y, 1e9); if (s) return { node: s.node, spot: s, name }; }
    const n = nodeAt(leg.to, h);
    if (leg.open && n >= 0 && p && p.spots) {                            // no room outside: indoors, or to a seat close by
      if (!leg.roam && p.doors && p.doors.length) return { node: n, indoor: true, name };
      const s = freeSpot(spots, points.x[n], points.y[n], 300); if (s) return { node: s.node, spot: s, name };
    }
    return { node: n >= 0 ? n : me.node, indoor: !leg.open, name };
  }

  function footTo(me, leg, w, ago) {
    const g = goalOf(me, leg);
    w.to = g.name; w.label = headed(me, leg);
    const len = go(w, g.node, (q) => { me.node = q.node; if (g.indoor) walkers.fade(q, () => arrived(me)); else there(me, q, leg, g.spot); }, 0, leg.to !== 'home' && leg.to[0] !== '+');
    const took = len / w.pace;
    if (ago > 0 && w.route) {
      if (ago < took) skip(w, ago, len);
      else { me.node = g.node; w.route = null; if (g.indoor) { walkers.remove(w); arrived(me); } else { w.fresh = true; there(me, w, leg, g.spot); } }
    }
  }
  function there(me, w, leg, spot) {
    me.place = leg.to; note(me);
    letGo(me, (q) => { const l = q.legs[q.leg] || leg; if (q.c.age < 3) { q.with = me; me.flock.push(q); q.place = l.to; } else { settleAt(q, l.to); note(q); carryOn(q); } });
    linger(me, w, leg, spot);
  }

  const footway = (n) => net.links[n].some((k) => net.ways[k].kind <= 2);      // pavement, edge of a street, footpath
  /** Outdoors with time to spare: sit on a bench, look at the lake, play, stroll on. */
  function linger(me, w, leg, spot) {
    const until = Math.min(leg.end - T.sec, 9000), wet = T.env.wet > 0;
    w.label = ACT[leg.act] || 'Out and about'; w.mate = null;
    if (me.late || me.next > me.leg) { me.state = 'outdoor'; me.walker = w; w.state = 'stay'; carryOn(me); return; }
    if (until < -900 && me.leg + 1 >= me.legs.length) { go(w, me.house ? homeAt(me) : w.node, (q) => walkers.fade(q, () => { settleAt(me, 'home'); me.walker = null; carryOn(me); })); return; }
    const p = at(w.node), s = spot && !spot.taken ? spot : null, chase = leg.act === 'play' && s && s.near.length && me.c.age > 2 && me.c.age < 13 && !wet;      // children run from place to place
    if (chase) w.label = 'Playing with friends';
    const seat = s && (s.tag === 'bench' || s.tag === 'table');
    const hold = chase ? 1 + 6 * rnd() * rnd() : leg.act === 'dog_walk' ? 12 + 25 * rnd() : wet ? 20 : seat ? 180 + 420 * rnd() : 45 + 160 * rnd();
    const after = (q) => {
      if (chase) { const g = freeSpot(s.near, q.x, q.y, 99); if (g && !g.taken) { linger(me, q, leg, g); q.rush = 2.1 + 0.9 * rnd(); return; } }
      if (!leg.roam && s) { linger(me, q, leg, s); return; }
      const g = freeSpot(leg.set != null || rnd() < 0.55 ? K.benches : spots, q.x, q.y, leg.set != null ? 90 : leg.roam ? 420 : 120);      // on a round one only looks for a seat close by
      if (g) { go(q, g.node, (r) => linger(me, r, leg, g)); return; }
      const a = 6.283 * rnd(), d = 9 + 24 * rnd(), n = net.nearPoint(q.x + d * Math.cos(a), q.y + d * Math.sin(a), 16, footway);      // nowhere to sit: a few steps on
      if (n >= 0 && n !== q.node) go(q, n, (r) => linger(me, r, leg, null)); else linger(me, q, leg, null);
    };
    if (s) sit(w, s, hold, after); else walkers.stay(w, p.x, p.y, p.z, null, 'stand', T.now + Math.min(hold, 30), after);
  }

  // ---- by train and by bus ----------------------------------------------------------------------------------------------------------------------------------------------
  /** Out of the town. */
  function leave(me, leg, w, ago) {
    const town = leg.to.slice(4), by = leg.by;
    if (by === 'bike' || by === 'walk' || by === 'run') {
      const side = townOfName(town)[3], h = me.h;
      if (by === 'bike' && !w && ago < 240) {
        const gate = K.gateBy(GATES.out[side], h);
        const trip = gate && K.bikeTrip(bikeLook(me, leg), { x: me.x, y: me.y }, gate, true, () => arrived(me), ago > 0 ? ago / 300 : 0);
        if (trip) { me.state = 'driving'; me.vehicle = trip.v || { state: 'waiting' }; return; }
      }
      const n = edges[side][h % Math.max(1, edges[side].length)];
      if (by === 'bike' || n === undefined || ago > 1500) { if (w) walkers.remove(w); arrived(me); return; }
      w = w || person(me, me.node, nameOf(me, me.place), leg); w.to = nameOf(me, leg.to); w.label = headed(me, leg);
      const len = go(w, n, (q) => walkers.fade(q, () => arrived(me)), 0, true);
      if (ago > 0) skip(w, ago, len);
      return;
    }
    if (ago > 0 && leg.ride && T.sec > leg.ride.at + 25) { if (w) walkers.remove(w); arrived(me); return; }
    w = w || person(me, me.node, nameOf(me, me.place), leg);
    if (leg.hop && me.hopped !== leg && !(ago > 0 && T.sec > leg.hop.arr)) { byBus(me, leg, w, ago); return; }
    if (leg.ride && leg.ride.kind === 'bus' && leg.ride.st) {
      const { st, line, to } = leg.ride;
      w.to = `Bus stop ${st.name}`; w.label = `To bus ${line} for ${to.split(',')[0]}`;
      const len = go(w, st.node, (q) => K.waitForBus(q, st, [line], (v) => aboard(me, v, null), new RegExp(`^${to.split(',')[0]}`)), 0, true);
      if (ago > 0) skip(w, ago, len);
      return;
    }
    toPlatform(me, leg, w, ago);
  }
  function toPlatform(me, leg, w, ago) {
    const name = leg.ride && leg.ride.name ? leg.ride.name : platform(leg.to.slice(4)), list = plat[name], goal = list[Math.floor(rnd() * list.length)];
    w.to = 'Kilchberg station'; w.label = leg.ride ? `To the ${leg.ride.line} for ${nameOf(me, leg.to)}` : 'To the station';
    const len = K.goAlong(w, goal, (q) => { if (T.env.quick) walkers.fade(q, () => arrived(me)); else { q.label = leg.ride ? `Waiting for the ${leg.ride.line} to ${leg.ride.to}` : 'Waiting for the train'; K.waitForTrain(q, name, goal, () => arrived(me)); } });
    if (ago > 0) skip(w, ago, len);
  }
  function aboard(me, v, stop) {
    me.walker = null;
    if (!v || v.state === 'gone') { arrived(me); return; }
    me.ride = v; me.off = stop; me.state = 'riding'; me.since = T.now;
    riding.push(me);
  }
  /** A few stops with the bus of the town: to the station, or because it is far for old legs. */
  function byBus(me, leg, w, ago) {
    const { a, b, line, to } = leg.hop;
    w.to = `Bus stop ${a.name}`; w.label = `To bus ${line}`;
    const len = go(w, a.node, (q) => K.waitForBus(q, a, [line], (v) => aboard(me, v, b), new RegExp(`^${to.replace(/[^\p{L}\p{N} ,]/gu, '.')}$`, 'u'), () => { me.leg >= 0 && walkOn(me, leg, q); }), 0, true);
    if (ago > 0) skip(w, ago, len);
  }
  const walkOn = (me, leg, w) => { me.hopped = leg; if (isOff(leg.to)) toPlatform(me, leg, w, 0); else footTo(me, leg, w, 0); };
  /** Who gets off when a bus has stopped, one after another. */
  function alight(v, h) {
    const out = [];
    for (let i = riding.length - 1; i >= 0; i--) { const me = riding[i]; if (me.ride === v && me.off && (me.off === h.st || me.off.poi === h.st.poi)) { riding.splice(i, 1); out.push([me, 'hop']); } }
    for (let i = comers.length - 1; i >= 0; i--) { const q = comers[i]; if (q.st === h.st && v.look.line.spec.line === q.line && Math.abs((h.due || buses.abs) % DAY - q.at) < 400) { comers.splice(i, 1); out.push([q.me, 'in']); } }
    return out.map(([me, how]) => (q) => {
      const leg = me.legs[me.leg] || me.now, st = h.st;
      me.ride = null; me.waits = null; stand(me, st.node);
      const w = person(me, st.node, how === 'in' ? `Bus ${v.look.line.spec.line}` : `Bus stop ${st.name}`, leg);
      K.getOff(w, st, q, v, (p) => { if (how === 'hop') walkOn(me, leg, p); else footTo(me, leg, p, 0); });
      withOthers(me, leg);
    });
  }
  function withOthers(me) { me.look.hasStroller = me.flock.some((q) => q.c.age < 3); }
  /** Who gets out of a train that has stopped. */
  function trainIn(name) {
    const out = [];
    for (let i = comers.length - 1; i >= 0; i--) if (comers[i].name === name) { out.push(comers[i].me); comers.splice(i, 1); }
    for (const me of out.reverse()) offTrain(me, name, 0);
  }
  function offTrain(me, name, ago) {
    const leg = me.legs[me.leg] || me.now, lead = leg.group && leg.lead !== me.c.id ? byId.get(leg.lead) : null, p = lead && lead.door0 ? lead.door0 : plat[name][Math.floor(rnd() * plat[name].length)];
    me.waits = null; me.door0 = p; stand(me, p.node);
    const from = nameOf(me, `off:${leg.town || me.place.slice(4)}`), w = person(me, p.node, from, leg);
    w.onWay = p;
    if (ago > 0) { footTo(me, leg, w, ago); return; }
    K.stepDown(w, p, (q) => { mate(me, q, leg); footTo(me, leg, q, 0); });
  }

  /** Back into the town, or into it for the first time today. */
  function comeBack(me, leg, ago) {
    const town = leg.town || me.place.slice(4), side = townOfName(town)[3];
    if (leg.by === 'car' && carIn(me, leg, town, ago)) return;
    if (leg.by === 'bike' || leg.by === 'walk') {
      const g = goalOf(me, leg), q = at(g.node);
      if (leg.by === 'bike' && ago < 400) {
        const gate = K.gateBy(GATES.in[side], me.h), trip = gate && K.bikeTrip(bikeLook(me, leg), q, gate, false, () => arrived(me), ago > 0 ? ago / 300 : 0);
        if (trip) { me.state = 'driving'; me.vehicle = trip.v || { state: 'waiting' }; return; }
      }
      const n = edges[side][me.h % Math.max(1, edges[side].length)];
      if (leg.by === 'bike' || n === undefined) { arrived(me); return; }
      stand(me, n); footTo(me, leg, person(me, n, nameOf(me, `off:${town}`), leg), ago);
      return;
    }
    const r = leg.ride;
    if (r && r.kind === 'bus') {
      if (ago > 0 && T.sec > r.at + 15) { stand(me, r.st.node); footTo(me, leg, person(me, r.st.node, `Bus stop ${r.st.name}`, leg), T.sec - r.at); return; }
      me.waits = { me, st: r.st, line: r.line, at: r.at, since: T.now }; comers.push(me.waits); me.state = 'riding';
      return;
    }
    const name = r && r.name ? r.name : 'se';
    if (ago > 40 || !T.env.rails) { offTrain(me, name, Math.max(1, r ? T.sec - r.at : ago)); return; }
    me.waits = { me, name, at: r ? r.at : T.sec, since: T.now }; comers.push(me.waits); me.state = 'riding';
  }

  // ---- by car ------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  function carOf(me, leg) {
    if (me.car) return me.car;
    if (me.own) return me.own;
    const fleet = (me.c.family && fleets.get(me.c.family.id)) || [], first = leg.car !== null && leg.car !== undefined ? fleet[leg.car] : null, ok = (c) => c && !c.by && !c.gone && c.at === (c.home && c.home.d);
    return ok(first) ? first : fleet.find(ok) || null;
  }
  const nameCar = (car, me, leg) => { car.look.me = me; car.look.label = `${whoIs(me.c)} · ${leg.to === 'home' ? 'home' : `${isOff(leg.to) ? 'to ' : ''}${nameOf(me, leg.to)}`}`; };
  /** Into the town by car, to a place near where one wants to go. */
  function carIn(me, leg, town, ago) {
    const car = me.car || (me.own && me.own.gone ? me.own : null);
    if (!car || !car.gone) return false;
    const g = leg.to === 'home' ? null : goalOf(me, leg), lot = leg.to === 'home' && car.home ? car.home : lotNear(points.x[g.node], points.y[g.node], leg.act === 'work');
    if (!lot) return false;
    me.car = car; car.by = me; nameCar(car, me, leg);
    if (ago > 210) { put(car, lot); outOfCar(me, car, leg, lot, ago - 210); return true; }
    const gate = gateFor(town, false, lot.d, me.h);
    if (!gate || !K.driveHome(gate, lot.d, car.look, () => { put(car, lot); outOfCar(me, car, leg, lot, 0); }, ago > 0 ? ago / 210 : 0, lot.hide, (v) => { me.vehicle = v; }, () => { put(car, lot); outOfCar(me, car, leg, lot, 0); })) { put(car, lot); outOfCar(me, car, leg, lot, 0); return true; }
    car.gone = false; car.goal = lot; me.state = 'driving'; me.vehicle = me.vehicle || { state: 'waiting' };
    return true;
  }
  /** Out of the car: the rest of the way on foot, everybody who came along too. */
  function outOfCar(me, car, leg, lot, ago) {
    me.vehicle = null;
    const node = footOf(lot.d), all = [me, ...me.flock.splice(0)];
    if (leg.to === 'home') { me.car = null; car.by = null; }
    for (const q of all) q.with = null;
    const atHome = leg.to === 'home' && lot === car.home;
    for (const q of all) {
      const l = q === me ? leg : q.legs[q.leg] || leg;
      if (atHome || node < 0) { settleAt(q, l.to); q.walker = null; carryOn(q); continue; }
      if (q !== me && q.c.age < 3) { q.with = me; q.state = 'with'; me.flock.push(q); continue; }
      stand(q, node);
      const w = person(q, node, 'Car park', l); if (q !== me && live(me.walker)) w.mate = me.walker;
      footTo(q, l, w, ago);
    }
  }
  /** By car from where it stands: to a place in the town, or out of it. */
  function drive(me, leg, w, ago) {
    const car = carOf(me, leg), off = isOff(leg.to);
    if (!car || !car.at) return false;
    if (car.home && car.at === car.home.d && me.place !== 'home') return false;      // it stands at home, and one is not there
    const g = off || leg.to === 'home' ? null : goalOf(me, leg), lot = off ? null : leg.to === 'home' && car.home ? car.home : lotNear(points.x[g.node], points.y[g.node], leg.act === 'work');
    if (!off && (!lot || lot.d === car.at)) return false;
    me.car = car; car.by = me; nameCar(car, me, leg);
    if (ago > 170) { if (w) walkers.remove(w); me.walker = null; take(car); if (off) { car.gone = true; me.vehicle = null; arrived(me); } else { put(car, lot); outOfCar(me, car, leg, lot, ago - 170); } return true; }
    const foot = footOf(car.at), set = (p) => { if (p) walkers.remove(p); me.walker = null; me.vehicle = { state: 'waiting' }; me.state = 'driving'; pull(me, car, leg, lot, 0); };
    if (foot >= 0 && me.place !== 'home' && Math.hypot(points.x[foot] - me.x, points.y[foot] - me.y) > 12 && walkers.far(me.node, foot) < 700) {      // first to where it stands
      const p = w || person(me, me.node, nameOf(me, me.place), leg);
      p.label = 'Walking to the car'; p.to = 'Car'; p.busy = true;
      go(p, foot, (r) => walkers.fade(r, () => set(null)));
      return true;
    }
    set(w);
    return true;
  }
  const clear = (d) => { d.coming = d.coming.filter((v) => v.state !== 'gone' && !v.parked); return d.coming.every((v) => v.len - v.S > 110 || v.state === 'back'); };
  const backing = (d) => roads.all.some((v) => v.drive === d && v.state === 'back');      // one car after the other out of a garage
  /** Away from the driveway, as soon as nothing is in the way; after some minutes of waiting they are simply gone. */
  function pull(me, car, leg, lot, n) {
    const d = car.at;
    if (!d || me.car !== car) { me.vehicle = null; arrived(me); return; }
    const give = () => { take(car); me.vehicle = null; if (lot) { put(car, lot); outOfCar(me, car, leg, lot, 0); } else { car.gone = true; arrived(me); } };
    if (n > 14) { give(); return; }
    const again = () => later(9, () => pull(me, car, leg, lot, n + 1));
    if (d.taken || backing(d) || (lot && !lot.hide && (lot.d.taken || lot.d.car)) || (car.hide && !clear(d))) {
      if (lot && !lot.hide && lot.d.car && lot.d.car !== car.look && lot !== car.home) { const o = lotNear(lot.d.x, lot.d.y); if (o) lot = o; }
      again(); return;
    }
    car.goal = lot;
    const out = lot ? null : gateFor(leg.to.slice(4), true, d, me.h), end = lot ? K.parkIn(lot.d, car.look, () => { put(car, lot); outOfCar(me, car, leg, lot, 0); }, lot.hide) : { type: 'gate' };
    if (!lot && !out) { give(); return; }
    const start = () => {
      const v = K.driveOff(d, car.look, lot ? null : out.id, lot ? lot.d : null, end);
      if (!v) { d.taken = false; if (n > 3) give(); else again(); return; }
      if (lot && lot.hide) { lot.d.taken = backing(lot.d); lot.d.coming.push(v); }
      car.at = null; me.vehicle = v; gone(car, d);
      if (!lot) v.left = () => { car.gone = true; me.vehicle = null; arrived(me); };
    };
    if (car.hide) { d.taken = true; d.ghost = { look: car.look, from: T.now, dir: 1 }; later(1.5, () => { d.ghost = null; d.taken = false; if (backing(d)) again(); else start(); }); } else start();
  }

  // ---- by bicycle -------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  const bikeLook = (me, leg) => ({ group: 'citizenBikes', id: `citizen-bike-${me.c.id}`, me, colorIdx: me.h % 40, label: `${whoIs(me.c)} · by bike to ${leg.to === 'home' ? 'home' : nameOf(me, leg.to)}` });
  function bikeTo(me, leg, ago) {
    const g = goalOf(me, leg), a = at(me.node), b = at(g.node);
    if (Math.hypot(a.x - b.x, a.y - b.y) < 160) return false;
    const quiet = (r, s) => s > 10 && s < r.len - 10, ra = net.nearRoad(a.x, a.y, 70, quiet), rb = net.nearRoad(b.x, b.y, 70, quiet);
    if (!ra || !rb || ra.road === rb.road) return false;
    let best = null, bl = 1e9;
    for (const i of [0, 1]) for (const j of [0, 1]) {
      const ids = roads.route(ra.road.id * 2 + i, rb.road.id * 2 + j);
      if (!ids) continue;
      const La = lane(ra.road.id * 2 + i), Lb = lane(rb.road.id * 2 + j), s0 = i ? La.len - ra.s : ra.s, s1 = j ? Lb.len - rb.s : rb.s, c = K.costOf(ids) - s0 + s1 - Lb.len;
      if (c < bl) { bl = c; best = { ids, s0, s1, L: La }; }
    }
    if (!best) return false;
    const path = roads.chain(best.ids, best.s0, best.s1);
    const off = () => { me.vehicle = null; const o = {}; path[path.length - 1].line.at(best.s1, 1, o); const n = net.nearPoint(o.x, o.y, 40), k = n >= 0 ? n : g.node; stand(me, k); footTo(me, leg, person(me, k, 'Bike', leg), 0); };
    if (ago > bl / 5) { off(); return true; }
    const make = () => { const v = roads.make('bike', bikeLook(me, leg)); v.v = 1.5; v.fadeIn = 3; me.vehicle = v; return roads.enter(v, path, 0.6, { type: 'stop', done: off }); };
    me.state = 'driving'; me.vehicle = { state: 'waiting' };
    if (ago > 0) K.startAt(path, make, best.L, Math.min(0.95, (ago * 5) / Math.max(1, bl))); else K.waiting.push({ make, L: best.L, s: best.s0 + 0.6, v: 3, since: T.now, lost: off });
    return true;
  }

  // ---- running ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  /** Everybody where they are at this moment of the day, some of them on their way. In slices. */
  function* placing(n) {
    for (const me of folk) { me.walker = me.vehicle = me.ride = me.with = me.waits = me.car = me.door0 = null; me.flock.length = 0; me.now = null; me.off = null; me.bought = false; me.hopped = null; me.odd = 0; }
    for (const d of drives) { d.ghost = null; d.coming = []; if (!d.own) { d.car = null; d.taken = false; } }
    riding.length = 0; comers.length = 0;
    const d = plans.get(n) || (yield* draft(n));
    keep(d);
    begin(d, true);
    yield;
    let k = 0;
    const sec = T.sec, first = [];
    for (const me of folk) {
      let i = -1;
      while (i + 1 < me.legs.length && me.legs[i + 1].at <= sec) i++;
      if (i >= 0) first.push([me, i]);
    }
    first.sort((a, b) => { const p = a[0].legs[a[1]], q = b[0].legs[b[1]]; return (p.group && p.lead !== a[0].c.id ? 1 : 0) - (q.group && q.lead !== b[0].c.id ? 1 : 0) || a[0].i - b[0].i; });
    for (const [me, i] of first) {                                     // where they were before, and what became of the car
      let place = me.start, car = null;
      for (let j = 0; j < i; j++) { const l = me.legs[j]; if (staysIn(me, l)) continue; if (l.by === 'car' && l.lead === undefined | l.lead === me.c.id && place !== l.to) car = l; else if (l.to === 'home') car = null; place = l.to; }
      settle(me, place); me.leg = i - 1; me.next = i - 1;
      if (car || (me.own && !isOff(place))) carsAsThey(me, place, car);
      if (++k % 60 === 0) yield;
    }
    for (const [me, i] of first) {
      const leg = me.legs[i], ago = sec - leg.at;
      if (++k % 30 === 0) yield;
      if (ago > 2700 && !leg.open) { if (staysIn(me, leg)) { me.leg = me.next = i; continue; } jump(me, i); } else { replay = true; depart(me, i, Math.max(1, ago)); replay = false; }
    }
    cursor = 0; while (cursor < due.length && due[cursor][0] <= sec) cursor++;
  }
  /** After some ways of the day the car is where it was last taken to. */
  function carsAsThey(me, place, leg) {
    const car = me.car || me.own || (leg && carOf(me, leg));
    if (!car || (leg && leg.by !== 'car')) return;
    if (place === 'home') { me.car = null; car.by = null; if (car.home) put(car, car.home); return; }
    take(car); me.car = car; car.by = me;
    if (isOff(place)) { car.gone = true; return; }
    const n = nodeAt(place, me.h), lot = n >= 0 && lotNear(points.x[n], points.y[n], true);
    if (lot) put(car, lot); else car.gone = true;
  }
  const keep = (d) => { if (plans.has(d.n)) return; if (plans.size > 1) plans.delete(plans.keys().next().value); plans.set(d.n, d); };

  /** In a time-lapse, and for everything that is long over, people are simply where they should be. */
  function jump(me, i) {
    if (busy(me)) { me.next = Math.max(me.next, i); me.late = true; return; }
    const leg = me.legs[i];
    me.leg = i; me.next = Math.max(me.next, i); me.now = leg;
    if (staysIn(me, leg) || leg.to === me.place) return;
    if (live(me.walker)) { release(me.walker); walkers.remove(me.walker); me.walker = null; }
    const mine = !leg.group || leg.lead === me.c.id, car = mine && leg.by === 'car' ? carOf(me, leg) || (me.own && me.own.gone ? me.own : null) : me.car;
    if (car && mine && leg.by === 'car') carsAsThey({ ...me, car, own: car, set car(v) { me.car = v; } }, leg.to, leg);
    settleAt(me, leg.to);
    if (car) { if (leg.to === 'home') { me.car = null; car.by = null; } else { me.car = car; car.by = me; } }
  }

  let slow = 0;
  function tick(n) {
    if (n !== today) {                                                 // midnight, or another day was picked
      if (!ahead || ahead.n !== n) { const g = draft(n); let q; do q = g.next(); while (!q.done); ahead = { n, done: q.value }; }
      while (!ahead.done) { const q = ahead.job.next(); if (q.done) ahead.done = q.value; }
      begin(ahead.done, false);
    } else if (T.sec > 84000 && !(ahead && ahead.done)) {              // what tomorrow brings is thought of before midnight, a little every second
      if (!ahead) ahead = { n: n + 1, job: draft(n + 1), done: null };
      const q = ahead.job.next(); if (q.done) ahead.done = q.value;
    }
    while (cursor < due.length && due[cursor][0] <= T.sec) {
      const [, me, i] = due[cursor++];
      if (T.env.quick && (walkers.all.length > 170 || rnd() < 0.4)) jump(me, i); else if (walkers.all.length > 460) jump(me, i); else depart(me, i, 0);
    }
    for (let i = riding.length - 1; i >= 0; i--) { const me = riding[i]; if (!me.ride || me.ride.state === 'gone' || T.now - me.since > 2700) { riding.splice(i, 1); if (me.ride) { me.ride = null; if (me.off) { stand(me, me.off.node); const leg = me.legs[me.leg] || me.now; walkOn(me, leg, person(me, me.off.node, 'Bus', leg)); } else arrived(me); } } }
    if ((slow = (slow + 1) % 15) === 0) heal();
  }
  /** Whoever got lost on the way - a vehicle that had to be taken off the street, a train that did not come - finds back into the day. */
  function heal() {
    for (let i = comers.length - 1; i >= 0; i--) { const q = comers[i]; if (T.now - q.since < (q.st ? 900 : 1200)) continue; comers.splice(i, 1); if (q.st) { q.me.waits = null; stand(q.me, q.st.node); footTo(q.me, q.me.legs[q.me.leg] || q.me.now, person(q.me, q.st.node, 'Bus', q.me.legs[q.me.leg]), 0); } else offTrain(q.me, q.name, 1); }
    for (const me of folk) {
      const bad = (me.state === 'outdoor' && !live(me.walker)) || (me.state === 'driving' && me.vehicle && me.vehicle.kind && me.vehicle.state === 'gone') || (me.state === 'driving' && !me.vehicle) || (me.state === 'with' && (!me.with || !me.with.flock.includes(me)));
      if (!bad) { me.odd = 0; continue; }
      if (++me.odd < 3) continue;
      me.odd = 0; me.with = null;
      const car = me.car, leg = me.legs[me.leg] || me.now;
      if (car && !car.at && leg) { if (isOff(leg.to)) car.gone = true; else { const lot = car.goal || (leg.to === 'home' && car.home ? car.home : lotNear(me.x, me.y)); if (lot) put(car, lot); else car.gone = true; if (leg.to === 'home') { me.car = null; car.by = null; } } }
      arrived(me);
      lost++;
    }
  }
  let lost = 0;

  return {
    setPeople, placing, tick, alight, moveOut, forget() { known = -1; today = NaN; ahead = null; plans.clear(); if (days) days.forget(); }, trainIn, byId, nameOf, TRAINS, headed, staysIn, nodeAt, edges, GATES,
    get residents() { return residents; }, get staff() { return staff; }, get visitors() { return visitors; }, get all() { return folk; }, get pop() { return pop; }, get days() { return days; }, get cars() { return cars; }, get riding() { return riding; }, get comers() { return comers; }, get lost() { return lost; }, get today() { return today; }, get due() { return due; }, get cursor() { return cursor; },
  };
}
