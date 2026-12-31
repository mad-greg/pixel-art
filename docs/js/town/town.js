/**
 * The living town in one piece: streets and ways (net), vehicles (roads), people (walkers) and what drives them (life), kept in
 * step with the app's clock and weather. It decides ten times a second; what is drawn lies smoothly in between.
 */
import { patience } from '../render/solid.js?v=33.5';
import { whoIs } from './residents.js?v=33.5';
import { createNet, project, heading, unproject, groundOf } from './net.js?v=33.5';
import { createRoads, SIZES } from './roads.js?v=33.5';
import { createWalkers } from './walkers.js?v=33.5';
import { createLife, hash, ACT, UMBRELLAS, SCARVES, placeName } from './life.js?v=33.5';
import { createStory } from './story.js?v=33.5';
import { dayNumber, weekdayOf, kindOfDay } from './buses.js?v=33.5';
import { computeRailPlatformStates } from '../living/plugins/trains.js?v=33.5';

const DT = 0.1;
const STRETCH = 12;                    // seconds of a frozen moment that belong together
const WARM = 20;                       // seconds the town runs before it is shown

const seeded = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const PRESET = { day: [14.36 * 3600, 0.85, 0.95, 0.9, 0], sunset: [20.2 * 3600, 0.6, 0.62, 0.45, 0.55], night: [23.0 * 3600, 0.24, 0.2, 0, 1] };

const hhmm = (s) => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;

export function createTown(raw) {
  const net = createNet(raw);
  let source = seeded(1);
  const rnd = () => source();
  const roads = createRoads(net, rnd), walkers = createWalkers(net, roads, rnd), life = createLife(net, roads, walkers, rnd);
  let time = 1000, acc = 0, steps = 0, lastT = null, w = 1;
  let clockSec = 0, clockDay = 3, dayNo = 0, lastKey = '', nonce = null, ready = false, settleAt = 0, rushed = false;
  let weather = null, rails = null, clock = null, mode = 'day', frame = 0;
  let extras = [];                     // people of other scenes that vehicles must see

  let byHand = null;                   // somebody picked a light that does not belong to this hour: { light, from }

  let rush = 1;

  const det = () => !clock || (clock.clockMode !== 'live' && clock.clockMode !== 'manual');

  function env() {
    const c = weather && weather.condition, d = det(), preset = PRESET[!d && byHand ? byHand.light : mode] || PRESET.day;
    const f = d || byHand ? { pedestrianFactor: preset[2], leisureFactor: preset[3], nightFactor: preset[4] } : clock.diurnalActivity || {};
    const season = (weather && weather.season) || (clock && clock.season) || 'summer';
    const t = weather && Number.isFinite(weather.temperatureC) ? weather.temperatureC : season === 'winter' ? 1 : 18;
    return {
      rush, through: life.flow(), people: f.pedestrianFactor ?? 0.8, leisure: f.leisureFactor ?? 0.7, night: f.nightFactor ?? 0,
      wet: c === 'rain' || c === 'snow' ? (weather.precipitationMm > 4.5 ? 2 : 1) : 0, cold: t < 7, temp: t, snow: c === 'snow', season, quick: rushed, rails: d ? null : rails, date: d ? 0 : (clock && clock.dayOfYear) || 0, day: dayNo,
    };
  }
  /** The calendar day of the clock; a weekday picked by hand is an ordinary one of that name. On public holidays the town keeps Sunday. */
  function calendar(c) {
    const dow = c && Number.isFinite(c.dayOfWeek) ? c.dayOfWeek : 3, n = c && c.year && c.dayOfMonth ? dayNumber(c.year, c.month, c.dayOfMonth) : NaN;
    dayNo = weekdayOf(n) === dow ? n : dayNumber(2026, 6, 7 + dow);
    return kindOfDay(dayNo) === 'su' ? 0 : dow;
  }

  function one(e, second, dt = DT) {
    time += dt; steps++;
    roads.step(dt, time);
    walkers.step(dt, time);
    if (extras.length) for (const x of extras) roads.people.put(x, x.x, x.y);      // after the walkers, who begin the list anew
    if (steps % (dt > DT ? 5 : 10) === 0) life.tick(time, second, clockDay, e);
  }

  /** Everybody at their place for this moment, and a while of life so nobody starts from a standstill. In slices. */
  function* prepare(seed, start) {
    const e = { ...env(), rails: null }, slip = weather && (weather.condition === 'snow' ? 0.72 : weather.condition === 'rain' ? 0.9 : 1);
    roads.setGrip(slip || 1);
    source = seeded(hash(seed, hash(mode)));
    steps = 0; acc = 0; w = 1;
    epoch++;
    yield* life.placing(time, Math.max(0, start), clockDay, e);
    for (let t = 2 * DT; t <= WARM; t += 2 * DT) { one(e, Math.max(0, start + t), 2 * DT); yield; }
    steps = 0;
    ready = true;
    born = lastT; frame++;
  }
  let seenClock = null, job = null, born = -9, epoch = 0, veil = 1;
  /** A frozen moment (?t=): the same second always looks the same, and the seconds of one stretch follow from each other. */
  function still(tSec) {
    const from = Math.floor(tSec / STRETCH) * STRETCH;
    for (const _ of prepare(`${mode}:${from}`, clockSec - (tSec - from) - WARM)) void _;
    born = -9; veil = 1;
    const dt = tSec - from;
    if (dt > 0) run(dt, clockSec - dt);
  }

  /** The app calls this for every picture. */
  function update(tSec, info = {}) {
    if (info.mode) mode = info.mode;
    if ('clock' in info) clock = info.clock;
    if ('weather' in info) weather = info.weather;
    if ('rails' in info) rails = info.rails;
    if (info.rush) rush = info.rush;                                  // tests: many times the usual traffic
    const c = weather && weather.condition;
    if (det()) {
      const p = PRESET[mode] || PRESET.day, key = `${mode}|${c}|${(weather && weather.season) || ''}|${life.people.length}|${life.lines.length}|${life.tours.length}|${life.wants}`;
      if (ready && key === lastKey && lastT !== null && tSec === lastT) return;
      clockSec = clock && clock.zurichSecOfDay > 0 ? clock.zurichSecOfDay : p[0] + tSec;
      clockDay = calendar(clock);
      const was = lastT;
      lastT = tSec; job = null;
      if (!ready || key !== lastKey || tSec < was || tSec - was > 2.5) still(tSec); else run(tSec - was, clockSec - (tSec - was));
      lastKey = key;
      return;
    }
    // the live clock with a light picked by hand: the town lives the hour of that light, night life at night
    if (clock.clockMode === 'live' && clock.autoPreset && clock.effectivePreset && clock.effectivePreset !== clock.autoPreset) {
      if (!byHand || byHand.light !== clock.effectivePreset) byHand = { light: clock.effectivePreset, from: clock.zurichSecOfDay };
    } else byHand = null;
    const sec = byHand ? (PRESET[byHand.light][0] + clock.zurichSecOfDay - byHand.from + 86400) % 86400 : clock.zurichSecOfDay, dow = calendar(clock), dt = lastT === null ? 0 : tSec - lastT, wall = info.patient ? 1e12 : performance.now();
    if (lastKey === 'live' && dt === 0 && clock === seenClock && !info.patient) return;
    seenClock = clock;
    rushed = !!clock.isTimelapse;
    const moved = Math.abs(((sec - clockSec + 129600) % 86400) - 43200), jumped = !rushed && (moved > 100 || (clock.jumpNonce !== nonce && (moved > 45 || dow !== clockDay)));
    clockSec = sec; clockDay = dow; nonce = clock.jumpNonce; lastT = tSec;
    if (jumped || (dt < -1 && ready)) settleAt = info.patient ? wall : wall + 350;    // somebody turns the clock: wait until it rests
    if (!job && (!ready || lastKey !== 'live' || (settleAt && wall >= settleAt))) {
      lastKey = 'live'; settleAt = 0; ready = false;
      job = prepare(`${clock.dayOfYear || 0}:${Math.floor(clockSec / 60)}`, clockSec - WARM);      // every day has its own traffic
    }
    if (job) {                                                         // a few milliseconds per picture until the town is there
      const most = info.patient ? 1e15 : patience(9);
      let q;
      do q = job.next(); while (!q.done && performance.now() - wall < most);
      if (q.done) { job = null; born = tSec; }
      veil = 0;
      return;
    }
    if (dt > 0 && !settleAt) run(Math.min(dt, 0.35), clockSec);
    veil = settleAt ? Math.max(0, veil - dt * 4) : Math.min(1, Math.max(0, (tSec - born) / 0.8));
  }

  function run(dt, second) {
    acc += dt;
    const e = env();
    let n = 0;
    while (acc >= DT - 1e-9 && n < 400) { acc = Math.max(0, acc - DT); n++; one(e, det() ? second + n * DT : second); }
    w = acc / DT;
    frame++;
  }

  // ---- for drawing --------------------------------------------------------------------------------------------------------------
  const P = {}, Q = {}, H = {};
  function spotAt(x, y, z, tx, ty, tz, W, h, out) {
    project(x, y, z, P); heading(tx, ty, H, tz);
    out.wx = P.u * W; out.wy = P.v * h; out.tx = H.tx; out.ty = H.ty; out.d16 = P.d16; out.occ = false; out.u = P.u; out.v = P.v;
    return out;
  }
  const kmh = (v) => v.v * 3.6;
  /** What the passengers of a bus are told. */
  function busInfo(v) {
    const { spec } = v.look.line, h = v.halts[0], open = life.buses.inService(v), late = life.buses.late(v), at = (t) => hhmm(((t % 86400) + 86400) % 86400), clock = life.buses.abs;
    const to = (h && h.to) || (v.bus.last || {}).to || spec.name;
    if (h && h.to) v.bus.last = { to: h.to };
    const where = !h || !h.name ? '' : v.halt ? (h.on === false && h.start - clock < 45 ? `terminus ${h.name}` : h.start - clock > 45 ? `waits at ${h.name}, leaves ${at(h.start)}` : `at ${h.name}`) : `next stop ${h.name}${h.due ? ` ${at(h.due)}` : ''}`;
    return {
      inService: open, destination: open ? to : '', lateSec: open ? late : null, nextStop: h && !v.halt ? h.name : (v.halts[1] && v.halts[1].name) || '', currentStop: v.halt && h ? h.name : null,
      tripLabel: open ? `ZVV Bus ${spec.line} to ${to}${where ? ` · ${where}` : ''}` : `ZVV Bus ${spec.line} · not in service`,
    };
  }
  const signals = (v) => ({ speedKmh: kmh(v), speedRatio: Math.min(1, v.v / 13.4), braking: v.a < -0.7 || (v.v < 0.3 && v.state === 'drive'), blinker: v.blinker === 'hazard' ? 'hazard' : v.blinker, reversing: v.state === 'back' || !!v.reverse, isDeliveryStop: !!(v.halt && v.halt.pass), overtaking: v.lat < -0.9, isDwelling: false });
  let drawn = null, drawnKey = '';

  function getDrawableVehicles(W, h) {
    const key = `${frame}|${w.toFixed(3)}|${W}`;
    if (drawn && drawnKey === key) return drawn;
    drawnKey = key;
    const out = drawn = { buses: [], cars: [], cyclists: [], postalVans: [], postalScooters: [], citizenCars: [], citizenBikes: [], duty: [], own: [], parked: null };
    for (const v of roads.all) {
      const shown = v.alpha * veil;
      if (shown <= 0.03) continue;
      roads.pose(v, w, Q);
      const L = v.look, pos = spotAt(Q.x, Q.y, Q.z, Q.tx, Q.ty, Q.tz, W, h, {});
      const item = { id: v.id, of: v, pos, on: [Q.x, Q.y, Q.z, Q.tx, Q.ty, Q.tz, v.L, v.W], colorIdx: L.colorIdx || 0, alpha: shown, signals: signals(v), tripLabel: L.label || null };
      if (L.group === 'buses') {
        const line = L.line, next = v.halts[0];
        item.type = v.kind; item.routeNum = line.spec.line; item.roadId = line.id; item.isDwelling = !!v.halt; item.speedRatio = item.signals.speedRatio;
item.info = () => busInfo(v);
        if (v.kind === 'bus_artic') {
          const e = (q, m) => spotAt(q.x + q.tx * m, q.y + q.ty * m, q.z + q.tz * m, q.tx, q.ty, q.tz, W, h, {});
          const J = roads.JOINT;
          roads.part(v, w, 0, J, Q); item.on = [Q.x, Q.y, Q.z, Q.tx, Q.ty, Q.tz, J, v.W]; item.pFront = e(Q, J / 2); item.pMidFront = e(Q, -J / 2);
          roads.part(v, w, J, v.L, Q); item.on.push(Q.x, Q.y, Q.z, Q.tx, Q.ty, Q.tz, v.L - J, v.W); item.pMidRear = e(Q, (v.L - J) / 2); item.pRear = e(Q, -(v.L - J) / 2);
        }
        out.buses.push(item);
      } else if (L.group === 'postalVans' || L.group === 'postalScooters') {
        const t = L.tour, next = v.halts[v.halt ? 1 : 0];
        item.sector = t.spec.sector; item.currentStop = v.halt ? v.halt.name : ''; item.nextStop = next ? next.name : 'Post Kilchberg'; item.isDwelling = !!v.halt; item.signals.isDwelling = !!v.halt;
        item.tripLabel = `Die Post · ${t.spec.sector}`;
        if (v.halt) item.signals.blinker = 'hazard';
        out[L.group].push(item);
      } else if (L.group === 'citizenCars' || L.group === 'citizenBikes') {
        item.citizenId = L.me.c.id; item.name = whoIs(L.me.c);
        out[L.group].push(item);
      } else if (L.group === 'duty') { item.duty = L.duty; item.dwelling = !!v.halt; out.duty.push(item); } else if (L.group === 'own') { item.look = L; item.v = v.v; out.own.push(item); } else if (L.group === 'cyclists') out.cyclists.push(item);
      else {
        item.vehicleClass = v.kind === 'truck' ? 'truck' : v.kind === 'van' ? 'van' : 'car';
        if (v.kind === 'van') item.colorIdx = item.colorIdx * 13 + 7;
        item.corridor = L.corridor || (v.path[v.k] && v.path[v.k].obj.road && v.path[v.k].obj.road.rank >= 6 ? 'seestrasse' : 'local');
        item.roadId = L.corridor || (v.path[v.k] && v.path[v.k].obj.road ? v.path[v.k].obj.road.name : '');
        item.isRegionalTransit = true;
        out.cars.push(item);
      }
    }
    out.parked = parkedCars(W, h);
    return out;
  }

  const TALL = { car: 1.5, van: 2.3, truck: 3.3, bus: 3.1, bus_artic: 3.1, bike: 1.7, moped: 1.7 };
  /** The ground a vehicle covers and how high it is, for the masks: what stands in front of it hides it, what stands behind does not. */
  function bodyOf(item, W, h) {
    if (item.body) return item.body;
    const v = item.of, n = item.on.length / 8;
    let b = v.body;
    if (!b || b.parts.length !== n) b = v.body = { high: (TALL[v.kind] || 1.5) * 9.13, parts: Array.from({ length: n }, () => ({ q: new Float64Array(12) })) };
    for (let i = 0; i < n; i++) { const o = item.on; let k = i * 8; groundOf(o[k++], o[k++], o[k++], o[k++], o[k++], o[k++], o[k++], o[k++], W, h, b.parts[i].q); }
    if (item.bay !== undefined) item.body = b;                         // parked: stays as it is
    return b;
  }

  /** Where a vehicle is in the picture at this moment. */
  function where(v, W, h) { roads.pose(v, w, Q); const on = [Q.x, Q.y, Q.z, Q.tx, Q.ty, Q.tz, v.L, v.W]; return spotAt(Q.x, Q.y, Q.z, Q.tx, Q.ty, Q.tz, W, h, { alpha: v.alpha * veil, of: v, on }); }
  /** Where a car stands that is parked at d. */
  const standing = (d, W, h) => spotAt(d.x, d.y, d.z, d.tx, d.ty, 0, W, h, { alpha: veil, of: d, on: [d.x, d.y, d.z, d.tx, d.ty, 0, ...SIZES.car] });

  /** The nearest point of the paths to a place in the picture. */
  function nodeAt(u, v) {
    let z = 60, n = -1;
    for (let i = 0; i < 6; i++) { unproject(u, v, z, Q); const k = net.nearPoint(Q.x, Q.y, 160); if (k < 0) return n; n = k; z = net.points.z[k]; }
    return n;
  }
  /** A real way on foot between two places of the picture, as [u, v, 0, depth, east, north, height, way] every few metres. */
  function trail(u0, v0, u1, v1) {
    const a = nodeAt(u0, v0), b = nodeAt(u1, v1), path = a >= 0 && b >= 0 ? walkers.route(a, b) : null, out = [], o = {};
    for (const p of path || []) for (let s = 0; s < p.way.len; s += 2) { p.way.line.at(p.rev ? p.way.len - s : s, 0, o); project(o.x, o.y, o.z, P); out.push([P.u, P.v, 0, P.d16, o.x, o.y, o.z, p.way]); }
    return { pts: out, len: path ? walkers.lengthOf(path) : 0 };
  }

  const stand = [];
  /** Cars at their driveways and in the parking places; they change only when somebody comes or goes. */
  function parkedCars(W, h) {
    stand.length = 0;
    for (const d of net.drives) {
      const c = d.car || (d.ghost && d.ghost.look), a = d.car ? 1 : c ? Math.max(0.02, Math.min(1, d.ghost.dir > 0 ? (time - d.ghost.from) / 1.4 : 1 - (time - d.ghost.from) / 1.4)) : 0;      // in or out of the garage
      if (!c) continue;
      let q = d.item;
      if (!q || q.of !== c || q.W !== W) {
        q = d.item = { of: c, W, on: [d.x, d.y, d.z, d.tx, d.ty, 0, ...SIZES.car], id: `parked:${d.id}`, colorIdx: c.colorIdx || 0, own: c.group === 'own' ? c : null, bay: d.bay, pos: spotAt(d.x, d.y, d.z, d.tx, d.ty, 0, W, h, {}), signals: { parked: true, isDwelling: true, speedRatio: 0, blinker: 'none', braking: false } };
        if (d.turned === undefined) d.turned = false;
      }
      if (a < 1) { stand.push({ ...q, id: `garage:${d.id}`, alpha: a }); continue; }
      stand.push(q);
    }
    return stand;
  }

  function personItem(p, W, h, isRain, isSnow, isCold, wScale) {
    const f = w, x = p.x0 + (p.x - p.x0) * f, y = p.y0 + (p.y - p.y0) * f, z = p.z0 + (p.z - p.z0) * f, L = p.look, me = L.me, c = me && me.c;
    const tx = p.tx0 + (p.tx - p.tx0) * f, ty = p.ty0 + (p.ty - p.ty0) * f;
    const pos = spotAt(x, y, z, tx, ty, 0, W, h, {});
    const kid = c ? c.ageGroup === 'child' : L.role === 'schoolkid', tall = c && c.age < 16 ? (c.age < 4 ? 0.52 : c.age < 7 ? 0.64 : c.age < 10 ? 0.74 : c.age < 13 ? 0.82 : 0.9) : 0, leg = me && me.legs[me.leg], still = p.state === 'stay' && p.v < 0.05;
    const sitting = still && p.pose === 'sit', act = leg ? (me.place === leg.to && leg.there) || leg.act : null;
    const role = c ? (kid ? 'schoolkid' : 'village_walker') : L.role;
    const item = {
      type: c ? 'citizen' : 'pedestrian', id: p.id, pos, role, tall, state: sitting ? 'sitting' : still ? (p.wait > 0 ? 'curb_wait' : p.train ? 'platform_wait' : p.lines !== undefined && p.lines !== null || p.aboard !== undefined && p.state === 'stay' ? 'queue_bus' : 'standing') : p.on ? 'crossing' : p.v < 0.05 ? 'curb_wait' : 'walking',
      tripLabel: c ? whoIs(c) : null, originName: p.from || 'Kilchberg', destName: p.to || 'Kilchberg', activity: act || L.role, activityLabel: p.label || (act ? ACT[act] : null) || 'Out and about',
      bounds: { ex: (L.hasDog || L.hasStroller || L.partnerCoat ? 7.5 : 4.5) * wScale, eyUp: 11.2 * wScale, eyDn: 3.5 * wScale },
      coatCol: L.coatCol, pantsCol: L.pantsCol, hairCol: L.hairCol, bagCol: L.bagCol, hatCol: L.hatCol || (isCold && L.h % 3 === 0 && L.role !== 'jogger' ? ['#334155', '#7f1d1d', '#1e3a5f', '#e2e8f0'][(L.h >>> 6) % 4] : null), bandCol: L.bandCol || null, vestCol: kid && act === 'commute_school' ? (L.h & 1 ? '#facc15' : '#fb923c') : null,
      hasDog: L.hasDog && !sitting, dogCol: L.dogCol, hasStroller: L.hasStroller, partnerCoat: L.partnerCoat, partnerHair: L.partnerHair, stridePhase: (p.walked - (1 - f) * p.v * DT) * (kid ? 5.6 : L.role === 'jogger' ? 2.9 : 4.6),
      umbrellaCol: (isRain || (isSnow && L.h % 3 === 0)) && L.role !== 'jogger' && !(c && c.age < 5) && L.h % 12 !== 0 ? UMBRELLAS[(L.h >>> 5) % 8] : null, scarfCol: isCold && L.h % 2 ? SCARVES[(L.h >>> 8) % 6] : null, alpha: (p.alpha0 + (p.alpha - p.alpha0) * f) * veil, sitting,
    };
    if (c) { item.citizenId = item.inhabitantId = c.id; item.inhabitantName = whoIs(c); }
    return item;
  }

  function drawablePeople(W, h, wScale, cam, depthMgr, residents) {
    if (!cam || cam.scale * wScale < 0.35 || veil <= 0.03) return [];
    const isRain = !!(weather && weather.condition === 'rain'), isSnow = !!(weather && weather.condition === 'snow'), isCold = isSnow || env().cold;
    const pad = 60, u0 = (-cam.offsetX - pad) / (W * cam.scale), u1 = (cam.width - cam.offsetX + pad) / (W * cam.scale), v0 = (-cam.offsetY - pad) / (h * cam.scale), v1 = (cam.height - cam.offsetY + pad) / (h * cam.scale), out = [];
    for (const p of walkers.all) {
      if (p.hidden || !!p.look.me !== residents) continue;
      project(p.x, p.y, p.z, Q);
      if (Q.u < u0 || Q.u > u1 || Q.v < v0 || Q.v > v1) continue;
      const item = personItem(p, W, h, isRain, isSnow, isCold, wScale);
      if (depthMgr && typeof depthMgr.guardGroundWalkerD16 === 'function') item.pos.d16 = depthMgr.guardGroundWalkerD16(item.pos.u, item.pos.v, item.pos.d16, false);
      out.push(item);
    }
    return out;
  }

  const positions = (residents) => {
    const out = [];
    for (const p of walkers.all) if (!p.hidden && (residents === null || !!p.look.me === residents)) { project(p.x, p.y, p.z, Q); out.push({ id: p.id, u: Q.u, v: Q.v, d16: Q.d16, role: p.look.role, state: p.on ? 'crossing' : p.state === 'stay' ? 'standing' : p.v < 0.05 ? 'curb_wait' : 'walking', speedMps: p.v, onElevatedDeck: false }); }
    return out;
  };

  // ---- numbers -------------------------------------------------------------------------------------------------------------------------
  function vehicleStats() {
    const n = { vehicles: 0, cars: 0, buses: 0, cyclists: 0, trucks: 0, vans: 0, postal: 0, brakingCount: 0, yieldingCount: 0, dwelling: 0, minBusGapM: 999, overlapCount: 0, clippingCount: 0, pedVehicleOverlapCount: 0, cyclistVehicleOverlapCount: 0, a3Count: 0, seestrasseCount: 0 };
    for (const v of roads.all) {
      const g = v.look.group;
      if (g === 'cyclists' || g === 'citizenBikes') n.cyclists++; else n.vehicles++;
      if (g === 'buses') n.buses++; else if (g === 'cars' || g === 'citizenCars') n.cars++; else if (g !== 'cyclists' && g !== 'citizenBikes') n.postal++;
      if (v.kind === 'truck') n.trucks++; if (v.kind === 'van') n.vans++;
      if (v.look.corridor) n.a3Count++; else if (v.state === 'drive' && v.path[v.k].obj.road && v.path[v.k].obj.road.rank >= 6) n.seestrasseCount++;
      if (v.a < -0.5) n.brakingCount++; if (time - (v.gives || -9) < 0.6) n.yieldingCount++; if (v.halt) n.dwelling++;
      for (const q of v.box2 || (v.box ? [v.box] : [])) {
        roads.people.near(q.x, q.y, v.L / 2 + 1, near);
        for (const p of near) if (!p.gone && Math.abs(p.z - q.z) < 2.5 && Math.abs((p.x - q.x) * q.tx + (p.y - q.y) * q.ty) < q.l && Math.abs((p.x - q.x) * q.ty - (p.y - q.y) * q.tx) < q.w) { if (g === 'cyclists' || g === 'citizenBikes') n.cyclistVehicleOverlapCount++; else n.pedVehicleOverlapCount++; }
      }
    }
    for (const v of roads.all) if (v.box) {
      roads.hull.near(v.box.x, v.box.y, 12, near);
      for (const q of near) if (q.v !== v && q.v.id > v.id && Math.abs(q.z - v.box.z) < 2.5 && roads.touch(v.box.x, v.box.y, v.box.tx, v.box.ty, v.L / 2, v.W / 2, q, -0.35)) n.overlapCount++;
    }
    n.clippingCount = n.overlapCount;
    const buses = roads.all.filter((v) => v.look.group === 'buses' && v.box);
    for (const a of buses) for (const b of buses) if (a.id < b.id) n.minBusGapM = Math.min(n.minBusGapM, Math.hypot(a.box.x - b.box.x, a.box.y - b.box.y));
    return n;
  }
  const near = [];
  function peopleStats() {
    const n = { total: 0, pedestrians: 0, visiblePedestrians: 0, walking: 0, waiting: 0, crossing: 0, sitting: 0, boardingCount: 0, platformWaiting: 0, activeTrips: 0, citizens: 0, dogs: 0, onStairs: 0, underground: 0 };
    for (const p of walkers.all) {
      n.total++; if (p.hidden) { n.underground++; continue; }
      n.pedestrians++; if (p.look.me) n.citizens++; if (p.look.hasDog) n.dogs++;
      if (p.route || p.end) n.activeTrips++;
      if (p.on) n.crossing++; if (p.train) n.platformWaiting++; if (p.lines !== undefined && p.state === 'stay') n.boardingCount++;
      if (p.state === 'stay') { if (p.pose === 'sit') n.sitting++; else n.waiting++; } else n.walking++;
    }
    n.visiblePedestrians = n.pedestrians;
    return n;
  }

  // ---- residents ------------------------------------------------------------------------------------------------------------------------
  let chosen = null;
  /** Where somebody is in the picture; those who sit in a vehicle or go with somebody are where that is. `off`: nowhere to be seen. Whoever is at home, or in
   *  another private house, is only somewhere in that part of Kilchberg; no house of the picture is theirs. */
  function uvOf(me) {
    if (me.with) return uvOf(me.with);
    const p = me.walker && !me.walker.gone ? me.walker : null, v = me.ride && me.ride.box ? me.ride : me.vehicle && me.vehicle.box ? me.vehicle : null;
    if (p) { project(p.x0 + (p.x - p.x0) * w, p.y0 + (p.y - p.y0) * w, p.z0 + (p.z - p.z0) * w, Q); return { u: Q.u, v: Q.v }; }      // between two steps, as they are drawn
    if (v) { roads.pose(v, w, Q); project(Q.x, Q.y, Q.z, Q); return { u: Q.u, v: Q.v }; }
    if (me.state === 'indoor' && /^[@p]/.test(me.place)) { project(me.x, me.y, me.z, Q); return { u: Q.u, v: Q.v }; }
    const n = me.c.home && me.c.home.poiId ? life.folk.nodeAt(me.c.home.poiId) : -1;
    if (n < 0) return { u: 0.5, v: 0.5, off: true };
    project(net.points.x[n], net.points.y[n], net.points.z[n], Q);
    return { u: Q.u, v: Q.v, off: true };
  }
  const story = createStory({ folk: life.folk, life, net, clock: () => ({ sec: clockSec, n: dayNo }), placeName, ACT, uvOf });
  function describe(me) {
    if (!me) return null;
    const c = me.c, leg = me.legs[me.leg] || me.now, n = story.now(me), at = uvOf(me), v = me.vehicle && me.vehicle.box ? me.vehicle : null, out = n.part === 'off' ? 'offmap' : n.state === 'home' || n.state === 'inside' ? 'indoor' : 'outdoor';
    return {
      id: c.id, name: whoIs(c), age: c.age, ageGroup: c.ageGroup, archetype: c.archetype, role: c.role, householdId: c.householdId, home: c.home, workplace: c.workplace || null, mobility: c.mobility || null,
      status: out, state: n.state, activity: leg ? leg.act : 'home', activityLabel: n.text, transport: v ? (v.kind === 'bike' ? 'bike' : 'car') : me.ride ? 'bus' : leg ? leg.by : 'walk', destination: me.walker && !me.walker.gone ? me.walker.to : null, u: at.u, v: at.v, seen: !at.off, schedule: story.plan(me),
    };
  }
  const active = () => life.people.filter((me) => (me.walker && !me.walker.gone && !me.walker.hidden) || (me.vehicle && me.vehicle.box && me.vehicle.state !== 'gone') || !!me.ride);
  const sample = (id) => { if (id != null) return describe(life.byId.get(String(id))); const a = active(); return describe(a[0] || life.people[0]); };
  const select = (id) => { chosen = id == null || !life.byId.has(String(id)) ? null : String(id); return chosen ? sample(chosen) : null; };

  function citizenTelemetry() {
    const by = { walk: 0, bike: 0, car: 0, bus: 0, train: 0, postal: 0, sports: 0 };
    let outdoor = 0, offmap = 0;
    for (const me of life.people) {
      const p = me.walker && !me.walker.gone ? me.walker : null, v = me.vehicle && me.vehicle.state !== 'gone' ? me.vehicle : null;
      if (v) { outdoor++; by[v.kind === 'bike' ? 'bike' : 'car']++; } else if (p) { outdoor++; if (p.train) by.train++; else if (p.lines) by.bus++; else by.walk++; } else if (me.ride) { outdoor++; by.bus++; } else if (me.state === 'with') outdoor++; else if (me.state === 'offmap' || me.waits) offmap++;
    }
    const total = life.people.length, folk = life.folk;
    return { total, activeOutdoor: outdoor, indoor: total - outdoor - offmap, offmap, idleSkipped: total - outdoor, evaluatedPerFrame: outdoor, byMode: by, commutersIn: folk.staff.filter((me) => me.state !== 'offmap').length, visitors: folk.visitors.filter((me) => me.state !== 'offmap').length, sample, select };
  }

  // ---- what the rest of the app knows as its three simulations ------------------------------------------------------------------------------
  const pos = (v) => { roads.pose(v, w, Q); project(Q.x, Q.y, Q.z, P); return P; };
  let statsAt = -1, vStats = null;
  const stats = () => { if (statsAt !== frame || !vStats) { statsAt = frame; vStats = vehicleStats(); } return vStats; };

  let followed = null;
  const trafficSim = {
    updateToTime(t, m, _occupied, _live, c) { update(t, { mode: m, ...(c !== undefined ? { clock: c } : {}) }); return trafficSim.getTransitSnapshot(); },
    getTransitSnapshot: () => ({ tSec: lastT, mode, get stats() { return stats(); }, get buses() { return trafficSim.getBusTelemetry(); } }),
    getDrawableVehicles, bodyOf, getStats: () => ({ ...stats() }),
    getBusTelemetry: () => roads.all.filter((v) => v.look.group === 'buses').map((v) => {
      const p = pos(v), l = v.look.line, i = busInfo(v);
      return { id: v.id, specId: l.spec.id, lineId: l.spec.line, line: l.spec.line, direction: i.destination, roadId: l.id, vehicleType: l.artic ? 'bus_artic' : 'bus_rigid', scheduledDepartureHHMM: hhmm(v.bus.J.key % 86400), inService: i.inService, lateSec: i.lateSec,
        nextStop: i.nextStop || i.destination, currentStop: i.currentStop, frac: +(Math.min(1, v.S / v.len)).toFixed(4), u: +p.u.toFixed(5), v: +p.v.toFixed(5), dwell: v.halt ? Math.max(0, +(v.halt.done - time).toFixed(1)) : 0, isDwelling: !!v.halt, speedKmh: Math.round(kmh(v)), active: true };
    }),
    getDepartures: (poi, most = 6) => { const out = []; for (const st of life.stops.values()) if (st.poi === poi) out.push(...life.buses.departures(st, most)); return out.sort((a, b) => a.at - b.at).slice(0, most).map((q) => ({ line: q.line, to: q.to, time: hhmm(q.at % 86400) })); },
    getPostalTelemetry: () => roads.all.filter((v) => v.look.tour).map((v) => { const p = pos(v), s = v.look.tour.spec, next = v.halts[v.halt ? 1 : 0]; return { id: v.id, sector: s.sector, vehicleType: s.vehicleType, kind: s.vehicleType, roadId: v.path[v.k].obj.road ? v.path[v.k].obj.road.name : '', currentStop: v.halt ? v.halt.name : '', nextStop: next ? next.name : 'Post Kilchberg', frac: +(v.S / v.len).toFixed(4), u: +p.u.toFixed(5), v: +p.v.toFixed(5), dwell: v.halt ? Math.max(0, +(v.halt.done - time).toFixed(1)) : 0, isDwelling: !!v.halt, active: true }; }),
    getTransitTrafficTelemetry() { const s = stats(), by = { car: 0, van: 0, truck: 0 }; for (const v of roads.all) if (by[v.kind] !== undefined && v.look.group === 'cars') by[v.kind]++; const f = env().through; return { a3Count: s.a3Count, seestrasseCount: s.seestrasseCount, totalTransit: s.a3Count + s.seestrasseCount, byClass: by, volumeFactor: f, a3VolumeFactor: f, seestrasseVolumeFactor: f }; },
    getFollowTarget(kind, W, h) {
      if (kind.startsWith('ent:')) { const id = kind.slice(4), v = roads.all.find((q) => q.id === id), p = v && v.alpha > 0.3 ? pos(v) : null; return p ? { wx: p.u * W, wy: p.v * h, id } : null; }
      const list = roads.all.filter((q) => (kind === 'postal' ? q.look.tour : q.look.group === 'buses') && q.alpha > 0.5);
      const v = kind === 'postal' ? list[0] : list.find((q) => q.id === followed) || list.find((q) => life.buses.inService(q) && !q.halt) || list[0];      // the same bus until it has left the town
      if (!v) return null;
      if (kind !== 'postal') followed = v.id;
      const p = pos(v);
      return { wx: p.u * W, wy: p.v * h, id: v.id, bus: kind === 'postal' ? null : { ...busInfo(v), line: v.look.line.spec.line } };
    },
    followBus(id) { followed = id; }, getBusInfo(id) { const v = roads.all.find((q) => q.id === id && q.look.group === 'buses'); return v ? { ...busInfo(v), line: v.look.line.spec.line } : null; },
    getActiveVehiclePositions: () => roads.all.filter((v) => !v.look.corridor).map((v) => { const p = pos(v); return { id: v.id, u: p.u, v: p.v, kind: v.kind, speedMps: v.v }; }),
    setBusRouteSpecs(s) { life.setBuses(s); ready = false; }, setPostalSpecs(s) { life.setPost(s); ready = false; },
    setWeatherCondition() {}, setExternalVehicles() {}, setExternalPedestrians() {}, setExternalPedestrianStats() {}, setCrosswalkOverrideMode() {}, syncCitizenVehicles() {}, getSpatialGrid: () => null,
  };
  const pedSim = {
    getActivePedestrianPositions: () => positions(null), placeOf(id) { const p = walkers.all.find((q) => q.id === id); if (!p || p.hidden) return null; project(p.x, p.y, p.z, Q); return { u: Q.u, v: Q.v, d16: Q.d16 }; }, getStats: peopleStats, getOccupiedCrosswalks: () => null, updateToTime() {},
    getDrawablePedestrians: (W, h, wScale, cam, depthMgr) => drawablePeople(W, h, wScale, cam, depthMgr, false),
    setWeatherSnapshot(s) { weather = s; }, setClockSnapshot(c) { clock = c; }, setRailPlatformStates(r) { rails = r; }, setInhabitantSpecs() {}, setExtraPedestrianPositions() {}, setSpatialGrid() {}, setBusRouteSpecs() {},
  };
  const citizenSim = {
    setCitizens(what) { life.setPeople(what); ready = false; }, update() {}, getTelemetry: citizenTelemetry, getDrawableCitizens: (W, h, wScale, cam, depthMgr) => drawablePeople(W, h, wScale, cam, depthMgr, true),
    getActiveVehicleTrips: () => ({ carTrips: [], bikeTrips: [] }), getActiveWalkerPositions: () => positions(true), getSelectedCitizen: () => (chosen ? sample(chosen) : null), getCitizenById: (id) => (id != null ? sample(id) : null),
    /** Where somebody is right now, or null while nobody can see them: at home, in a private house, out of town. */
    whereIs(id) { const me = life.byId.get(String(id)), at = me ? uvOf(me) : null; return at && !at.off ? at : null; }, select, sample, getRouter: () => null,
    hitTest(u, v, r = 0.012) { let best = null, bd = r * r; for (const me of active()) { const d = describe(me), e = (d.u - u) ** 2 + (d.v - v) ** 2; if (e <= bd) { bd = e; best = d; } } return best; },
  };
  /** Whoever asks for numbers while the town is still being laid out gets the finished town. */
  function finish() { if (lastT !== null && clock && !det() && (job || settleAt || !ready)) { update(lastT, { patient: true }); } }

  return { raw, net, roads, walkers, life, story, update, finish, trafficSim, pedSim, citizenSim, env, setExtras(list) { extras = list || []; }, get time() { return time; }, get share() { return w; }, get ready() { return ready; }, get veil() { return veil; }, get epoch() { return epoch; }, where, stand: standing, trail, asked: {}, spot: (p, W, h) => spotAt(p.x, p.y, p.z, p.tx, p.ty, 0, W, h, {}), stats, peopleStats };
}

/** The one town of a page, shared by everything that draws or asks. */
export function townOf(ctx) {
  const shared = ctx && ctx.shared;
  if (!shared || !ctx.townData) return null;
  if (!shared.town || shared.town.raw !== ctx.townData) shared.town = createTown(ctx.townData);
  return shared.town;
}

const rail = { se: {}, nw: {} };
/** Brings the town to the moment of the picture; whoever asks first in a frame does it. */
export function stepTown(town, ctx) {
  const specs = ctx.specs && typeof ctx.specs.getRailServices === 'function' ? ctx.specs.getRailServices() : null;
  if (ctx.shared.warming) return;                                      // on the way to a frozen moment
  for (const ask of Object.values(town.asked)) ask(ctx);               // the scenes say who should be out now
  town.update(ctx.tSec, { mode: ctx.mode, clock: ctx.clock || null, weather: ctx.weather || null, rails: computeRailPlatformStates(specs, ctx.clock || null, rail) });
}
