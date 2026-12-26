/**
 * The buses: from the timetable of a line to vehicles that keep it. All times are absolute seconds (days since 1970 times 86400, local time), so a
 * bus that leaves at 23:50 and one that belongs to "24:24 of yesterday" need no special care.
 *
 * A line with real times (`legs`) sends out journeys: there, wait at the end, and back, or lap after lap for a line that goes round in the town.
 * A bus never leaves a stop before its time; when it is early it drives gently, when it is late it hurries and makes up at the end of the line.
 */
const DAY = 86400;
const DRIVE = 7.4;                     // metres per second between two stops, all in all
const APART = 26 * 60;                 // the longest wait at an end after which it is still the same bus

/** Easter Sunday as [month, day]. */
export function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return [Math.floor(n / 31), (n % 31) + 1];
}
export const dayNumber = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / 864e5);
const dateOf = (n) => { const d = new Date(n * 864e5); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]; };
/** The holidays on which the Zürich transport network runs its Sunday timetable. */
export function isHoliday(n) {
  const [y, m, d] = dateOf(n), at = m * 100 + d;
  if (at === 101 || at === 102 || at === 501 || at === 801 || at === 1225 || at === 1226) return true;
  const e = dayNumber(y, ...easter(y)), k = n - e;
  return k === -2 || k === 1 || k === 39 || k === 50;                   // Good Friday, Easter Monday, Ascension, Whit Monday
}
export const weekdayOf = (n) => (((n + 4) % 7) + 7) % 7;                // 0 Sunday
export const kindOfDay = (n) => (weekdayOf(n) === 0 || isHoliday(n) ? 'su' : weekdayOf(n) === 6 ? 'sa' : 'wd');

/** The trips of a line on one kind of day: per leg a list of lists of seconds of the service day, one per stop. */
export function tripsOf(spec, kind, night) {
  return (spec.legs || []).map((leg) => {
    const out = [];
    for (const k of night ? [kind, 'night'] : [kind]) for (const [plan, starts] of (leg.trips && leg.trips[k]) || []) {
      const steps = plan.split(' ').map(Number);
      for (const t of starts.split(' ')) { const t0 = +t.slice(0, -2) * 60 + +t.slice(-2); out.push(steps.map((m) => (t0 + m) * 60)); }
    }
    return out.sort((a, b) => a[0] - b[0]);
  });
}

/** Which trips one bus drives after another: [[leg, times], ...]. */
export function journeysOf(spec, trips, ring) {
  const out = [];
  if (trips.length < 2) return (trips[0] || []).map((t) => [[0, t]]);
  const used = trips.map((l) => l.map(() => false)), all = [];
  trips.forEach((l, q) => l.forEach((t, i) => all.push([t[0], q, i])));
  all.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [, q0, i0] of all) {
    if (used[q0][i0]) continue;
    const one = [];
    let q = q0, i = i0;
    while (i >= 0) {
      used[q][i] = true; one.push([q, trips[q][i]]);
      if (!ring && q === trips.length - 1) break;
      const end = trips[q][i][trips[q][i].length - 1], n = (q + 1) % trips.length;
      i = trips[n].findIndex((t, k) => !used[n][k] && t[0] >= end && t[0] - end <= APART); q = n;
    }
    out.push(one);
  }
  return out;
}

export function createBuses({ net, roads, at, spots, placeName, arrive }) {
  const { lanes } = net;
  const lines = [], stops = new Map();                                  // "poi|lane" -> the kerb where people wait
  let abs = 0, now = 0, lost = 0;      // lost: buses for which there was no room when the town was set up

  function set(specs) {
    lines.length = 0; stops.clear();
    for (const spec of specs || []) {
      const id = spec.corridorSegments && spec.corridorSegments[0] && spec.corridorSegments[0].roadId, b = net.buses[id];
      if (!b) continue;
      const ids = b.way.map((q, i) => (i % 2 ? -1 - q : q)), path = roads.chain(ids, 0, -1), list = [];
      for (const [poi, i, m, , room, leg] of b.stops) {
        if (spec.legs && leg >= spec.legs.length) continue;                // the end of a round is its beginning
        const L = lanes[b.way[i]], key = `${poi}|${L.id}`;
        let st = stops.get(key);
        if (!st) {
          const o = {}; L.line.at(m, L.road.hw - L.road.off + 0.9, o);
          const places = [];                                            // where there is room to wait, the best places first
          for (let k = 0; k < room.length; k += 2) places.push({ x: room[k], y: room[k + 1], taken: null });
          const x = places.length ? places[0].x : o.x, y = places.length ? places[0].y : o.y, tied = spots.find((q) => q.tag === `stop:${poi}:${L.id}`), n = tied ? tied.node : net.nearPoint(x, y, 40);
          if (n < 0) continue;
          st = { key, poi, name: '', node: n, m, L, x, y, z: at(n).z, tx: o.tx, ty: o.ty, look: Math.atan2(o.tx, -o.ty), wait: [], places, near: places.length > 2, tight: places.length <= 2 || L.road.hw < 2.6, calls: [] };
          stops.set(key, st);
        }
        const own = (spec.stops || []).find((s) => s.poiId === poi);
        st.name = own ? own.name : placeName(poi);
        list.push({ st, i, leg, S: path[i].o + st.m + 3.2, dwell: Math.max(7, (own ? own.dwellSec : 5) * 1.6), to: spec.legs && spec.legs[leg] ? spec.legs[leg].to : '' });
      }
      const line = { spec, id, ids, path, list, len: path[path.length - 1].b, first: lanes[b.way[0]], ring: !!b.ring, wait: !!b.wait, gate: b.gate, artic: spec.vehicleType === 'bus_artic', kind: spec.vehicleType === 'bus_artic' ? 'bus_artic' : 'bus', days: new Map() };
      if (b.rest) line.rest = { i: b.rest[0], S: path[b.rest[0]].o + b.rest[1] };
      line.legs = spec.legs && spec.legs.length ? spec.legs.map((leg, q) => list.filter((h) => h.leg === q)) : null;
      if (line.legs && line.legs.some((l, q) => l.length !== spec.legs[q].stops.length)) line.legs = null;      // the map does not know this course
      if (line.ring) { const end = b.stops[b.stops.length - 1]; line.close = { i: end[1], S: path[end[1]].o + end[2] + 3.2 }; }      // where the next round begins
      list.forEach((h, k) => h.st.calls.push({ line, h, k: line.legs ? line.legs[h.leg] && line.legs[h.leg].indexOf(h) : -1 }));
      lines.push(line);
    }
  }

  // ---- the timetable --------------------------------------------------------------------------------------------------------------
  /** The journeys of one service day; a line of a plug-in with minutes past the hour only starts at the edge of the town at these minutes. */
  function dayOf(line, n) {
    let d = line.days.get(n);
    if (d) return d;
    if (line.days.size > 4) line.days.clear();
    d = { n, trips: [], journeys: [] };
    const kind = kindOfDay(n), dow = weekdayOf(n);
    if (line.legs) {
      d.trips = tripsOf(line.spec, kind, dow === 5 || dow === 6);
      for (const trips of journeysOf(line.spec, d.trips, line.ring)) d.journeys.push(planned(line, n, trips));
    } else {
      const tt = line.spec.timetable || {}, base = tt.minutesPastHour || [];
      for (let h = Math.floor(tt.firstHour === undefined ? 6 : tt.firstHour); h < (tt.lastHour || 24); h++) {
        const list = kind === 'su' ? base.filter((_, i) => i % 2 === 0) : base.slice();
        if (kind === 'wd' && ((h >= 6 && h < 9) || (h >= 16 && h < 19))) list.push(...(tt.peakExtraMinutes || []));
        for (const m of list) if (h + m / 60 < (tt.lastHour || 24)) d.journeys.push(planned(line, n, null, (h * 60 + m) * 60));
      }
    }
    d.journeys.sort((a, b) => a.t0 - b.t0);
    line.days.set(n, d);
    return d;
  }

  /** Its passengers get off here, off the street; so it waits here and drives up to the stop at S half a minute before it leaves there at `due`. */
  function waits(h, S, due, to) { h.leave = Math.max(h.due, due - (S - h.S) / 5 - 32); h.start = due; h.to = to; }

  /** The whole way of a journey as lanes and halts: { t0, t1, parts: [{ ids, halts, S0 }] }; a line that goes round gets one part per leg. */
  function planned(line, n, trips, start = 0) {
    const J = { line, n, trips, parts: [], key: trips ? trips[0][1][0] : start }, zero = n * DAY;
    if (!trips) {
      J.parts.push({ ids: line.ids, halts: line.list.map((h) => ({ ...h, due: 0, on: true })), len: line.len });
    } else if (!line.ring) {
      const halts = [];
      for (const [q, times] of trips) line.legs[q].forEach((h, k) => {
        const last = halts[halts.length - 1], due = zero + times[k];
        if (last && last.i === h.i) { last.leave = due; last.to = h.to; last.on = true; return; }                 // it turns round here
        if (last && line.wait && k === 0) waits(last, h.S, due, h.to);
        else if (last && line.rest && k === 0) halts.push({ rest: true, i: line.rest.i, S: line.rest.S, dwell: 5, due: due - (h.S - line.rest.S) / 6 - 14, to: h.to, name: last.st.name });
        halts.push({ ...h, due, on: k < times.length - 1 });
      });
      J.parts.push({ ids: line.ids, halts, len: line.len });
    } else {
      const [gin, gout] = line.gate, stopAt = (q, k) => line.legs[q][k];
      let done = 0;
      const add = (ids, halts) => { const path = roads.chain(ids, 0, -1); J.parts.push({ ids, halts, len: path[path.length - 1].b }); };
      trips.forEach(([q, times], t) => {
        const a = stopAt(q, 0).i, legs = line.legs[q], b = line.wait && q === line.legs.length - 1 ? line.close.i : legs[legs.length - 1].i, own = line.ids.slice(a, b + 1), from = line.path[a].a;
        let ids = own, off = 0;
        if (t === 0) { const way = roads.route(gin, own[0], true) || [own[0]]; ids = [...way, ...own.slice(1)]; const p = roads.chain(way, 0, -1); off = p[p.length - 1].a; }
        const halts = legs.map((h, k) => ({ ...h, S: h.S - from + off, due: zero + times[k], on: k < times.length - 1 }));
        if (t > 0) {
          const last = J.parts[done - 1].halts, h = last[last.length - 1], first = halts.shift();
          if (line.wait && q === 0) { const S = line.close.S - J.parts[done - 1].from; waits(h, S, first.due, first.to); last.push({ ...first, S }); }
          else { h.leave = first.due; h.to = first.to; h.on = true; }
        }
        add(ids, halts); J.parts[done].from = from - off; done++;
      });
      const L = J.parts[done - 1].ids, out = roads.route(L[L.length - 1], gout, true);
      if (out && out.length > 1) add(out, []);
    }
    // when it has to start, and where it should be at any time
    J.plan = [];
    let S = 0.5, base = 0, t = null;
    J.parts.forEach((p, k) => {
      p.base = base;
      for (const h of p.halts) {
        const s = base + h.S, leave = h.leave || h.due;
        if (t === null) { t = trips ? h.due - (s - S) / DRIVE - (line.ring || trips[0][0] ? 50 : 8) : zero + start; J.t0 = t; }
        const come = t + (s - S) / DRIVE, go = Math.max(trips ? leave : 0, come + h.dwell + 3);
        J.plan.push({ S: s, come: Math.min(come, go), go, part: k }); t = go; S = s;
      }
      base += p.len - (k + 1 < J.parts.length && J.parts.length > 1 ? lengthOf(p.ids[p.ids.length - 1]) : 0);      // the next part begins with the lane on which this one ends
    });
    if (t === null) { t = zero + start; J.t0 = t; }
    J.len = base;
    J.t1 = t + (J.len - S) / DRIVE;
    return J;
  }
  const lengthOf = (id) => (id < 0 ? net.turns[-1 - id].len : lanes[id].len);

  // ---- vehicles -------------------------------------------------------------------------------------------------------------------
  const haltOf = (J, h, off) => {
    const o = { S: h.S + off, dwell: h.dwell, st: h.st || null, rest: !!h.rest, pass: !!h.rest, name: h.st ? h.st.name : h.name, due: h.due || 0, get leave() { return h.leave || h.due || 0; }, get start() { return h.start || h.leave || h.due || 0; }, get to() { return h.to; }, get on() { return h.on; } };
    o.hold = () => (o.leave && abs < o.leave) || (o.st && o.st.boarding > 0 && now - o.st.since < 16);
    return o;
  };
  function make(J, k0 = 0, seen = false) {
    const { line } = J, v = roads.make(line.kind, { group: 'buses', id: `bus:${line.spec.id}:${J.n}:${J.key}`, line, colorIdx: 0 });
    v.v = 8; v.push = 1;
    v.bus = { J, part: k0, seen };
    v.halts = J.parts[k0].halts.map((h) => haltOf(J, h, 0));
    return v;
  }
  function send(J) {
    const { line } = J, path = roads.chain(J.parts[0].ids, 0, -1);
    arrive(() => roads.enter(make(J), path, 0.5, { type: 'gate' }), lanes[J.parts[0].ids[0]], 0.5);
  }
  /** The next part of its way for a bus that goes round, before it gets to the end of the present one. */
  function onward(v) {
    const { J } = v.bus, next = J.parts[v.bus.part + 1];
    if (!next || v.halts.length > 2 || v.reverse) return;
    const last = v.path[v.path.length - 1], more = roads.chain(next.ids, 0, -1), off = last.a;
    for (const p of more.slice(1)) v.path.push({ ...p, a: p.a + off, b: p.b + off, o: p.o + off });
    v.bus.part++;
    v.halts.push(...next.halts.map((h) => haltOf(J, h, off)));
    let j = 0; while (j < v.k - 6 && v.path[j].b < v.S - v.L - 40) j++;
    if (j) { v.path = v.path.slice(j); v.k -= j; }
    v.len = v.path[v.path.length - 1].b;
  }

  /** Where a bus should be now: puts it there, standing at a stop or on its way. */
  function place(J) {
    const { plan } = J;
    let i = 0; while (i < plan.length && plan[i].go <= abs) i++;
    const before = i ? plan[i - 1] : { S: 0.5, go: J.t0, part: 0 }, next = plan[i], share = next ? (abs - before.go) / Math.max(1, next.come - before.go) : 0;
    const stands = next && abs >= next.come;
    let S = stands ? next.S : next ? before.S + (next.S - before.S) * Math.max(0, Math.min(1, share)) : before.S + (abs - before.go) * DRIVE;
    if (S > J.len - 30) return false;
    let part = next ? next.part : J.parts.length - 1;                    // at an end it still belongs to the leg that brought it
    const P = J.parts[part], path = roads.chain(P.ids, 0, -1), SPOT = {};
    S -= P.base;
    const stop = next ? next.S - P.base : 1e9, tries = [Math.min(S, stop)];                  // never beyond the stop it is driving to
    for (let d = 4; d < 130; d += 4) { if (S + d < stop) tries.push(S + d); else if (S + d - 4 < stop) tries.push(stop); tries.push(S - d); }
    for (const s of tries) {
      const p = path.find((q) => q.a <= s && q.b > s), here = s === stop;
      if (!p || p.type !== 'lane' || (!here && (s - p.a < 14 || p.b - s < 6)) || !roads.free(p.obj, s - p.o, 13, 4)) continue;
      p.line.at(s - p.o, 0, SPOT);
      if (roads.all.some((c) => c.L > 8 && c.at && Math.hypot(c.at.x - SPOT.x, c.at.y - SPOT.y) < 22)) continue;
      const v = make(J, part, i > 0);
      roads.enter(v, path, s, { type: 'gate' });
      v.v = here ? 0 : Math.min(p.obj.limit * 0.8, Math.sqrt(3 * Math.max(0.5, p.b - s - 2)));
      while (v.halts.length && v.halts[0].S < s - 0.1) v.halts.shift();
      if (here && stands && v.halts[0]) v.halts[0].out = abs - next.come > 12;                       // they have got off long ago
      roads.occupy(v); v.at = { x: SPOT.x, y: SPOT.y };
      return true;
    }
    return false;
  }

  const each = (fn) => { const n = Math.floor(abs / DAY); for (const line of lines) for (const q of [n - 1, n]) for (const J of dayOf(line, q).journeys) fn(J); };
  /** All buses that are on their way at this moment. */
  function begin(time, clock) {
    now = time; abs = clock;
    lost = 0;
    each((J) => { if (J.t0 <= abs && J.t1 > abs && !place(J)) { if (abs - J.t0 < 60) send(J); else if (J.t1 - abs > 20) lost++; } });
  }
  /** Once a second: buses set out, drive at the pace that brings them to the next stop in time, and get the next lap. */
  function tick(time, clock, quick) {
    const was = abs;
    now = time; abs = clock;
    if (abs > was && abs - was < 7200) each((J) => { if (J.t0 > was && J.t0 <= abs && (!quick || !roads.all.some((v) => v.bus && v.bus.J.line === J.line))) send(J); });
    for (const v of roads.all) {
      if (!v.bus || v.state !== 'drive') continue;
      onward(v);
      if (v.halt && v.halt.st) v.bus.seen = true;
      const h = v.halts[0], p = v.path[v.k];
      if (!h || !h.due || v.halt) { v.push = 1; continue; }
      const left = h.due - abs - 4, way = h.S - v.S;
      v.push = left <= 0 ? 1.08 : Math.max(0.62, Math.min(1.08, 1.35 * (way / left) / Math.max(4, p.obj.limit * 0.88)));
    }
  }

  /** The next departures at a stop from now on: [{ line, to, at }], the first first. */
  function departures(st, most = 4, within = 7200) {
    const out = [], n = Math.floor(abs / DAY);
    for (const c of st.calls) {
      if (c.k < 0 || c.k >= c.line.legs[c.h.leg].length - 1) continue;      // it ends here
      for (const q of [n - 1, n]) for (const t of dayOf(c.line, q).trips[c.h.leg] || []) {
        const at = q * DAY + t[c.k];
        if (at >= abs && at < abs + within) out.push({ line: c.line.spec.line, to: c.h.to, at });
      }
    }
    return out.sort((a, b) => a.at - b.at).slice(0, most);
  }
  /** Seconds behind the timetable: at a stop or on the way to the next one. Null where there is no timetable. */
  function late(v) {
    const h = v.halts[0];
    if (!h || !h.due) return null;
    if (v.halt) return Math.max(0, Math.round(abs - h.leave));
    return Math.max(0, Math.round(abs + (h.S - v.S) / 9 - h.due));
  }
  /** Coming from the depot to its first stop, or going back there after its last one, it takes nobody along. */
  function inService(v) {
    const { J, part, seen } = v.bus, { trips, line } = J;
    if (!trips) return true;
    if (!seen && (line.ring || trips[0][0] > 0)) return false;
    return v.halts.length > 0 || part + 1 < J.parts.length || (!line.ring && trips[trips.length - 1][0] === line.legs.length - 1);
  }

  return { set, lines, stops, begin, tick, departures, dayOf, late, inService, get lost() { return lost; }, get abs() { return abs; } };
}
