/**
 * Everything on wheels. Each vehicle follows a chain of lanes, turns and driveways and picks, ten times a second, the highest
 * speed that every rule allows: keep a gap from which one can still stop, stop before crossings that somebody uses, enter a
 * junction only with the right of way and with room behind it, pass people and cyclists with a distance or not at all.
 */
import { across, bend, lineOf, WAY } from './net.js?v=33.10';
import { createRescue } from './rescue.js?v=33.10';

export const SIZES = Object.freeze({
  car: [4.3, 1.78], van: [5.4, 2.0], truck: [8.6, 2.4], bus: [11.6, 2.5], bus_artic: [17.6, 2.5], bike: [1.8, 0.6], moped: [2.1, 0.9],
});
const HARD = 6.5;                      // metres per second squared, only in need
const SOFT = 1.9;
const HORIZON = 64;

/** Things with a place on the ground, found by neighbourhood (512 x 512 cells, repeating beyond). */
export class Patch {
  constructor(size = 6) { this.size = size; this.map = new Array(512 * 512); this.used = []; }
  clear() { for (const c of this.used) c.length = 0; this.used.length = 0; }
  put(o, x, y) {
    const k = ((Math.floor(x / this.size) & 511) << 9) | (Math.floor(y / this.size) & 511);
    let c = this.map[k];
    if (!c) c = this.map[k] = [];
    if (c.length === 0) this.used.push(c);
    c.push(o);
  }
  near(x, y, r, out) {
    out.length = 0;
    const z = this.size, a0 = Math.floor((x - r) / z), a1 = Math.floor((x + r) / z), b0 = Math.floor((y - r) / z), b1 = Math.floor((y + r) / z);
    for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) {
      const c = this.map[((a & 511) << 9) | (b & 511)];
      if (c) for (let i = 0; i < c.length; i++) out.push(c[i]);
    }
    return out;
  }
}

/** No point of a body is further than this from the places where it is entered in a Patch: whoever looks for bodies has to look this much further. */
export const REACH = 4.3;
const P0 = {}, P1 = {}, P2 = {};

export function createRoads(net, rnd) {
  const { lanes, turns, roads } = net;
  const all = [];                      // moving vehicles
  const people = new Patch(6);         // filled by the walkers
  const hull = new Patch(8);           // vehicle bodies, for the walkers
  const sweeps = new Patch(8);         // room that long vehicles are about to take in bends
  const wide = new Patch(8);           // all the room that long vehicles are about to take, for the walkers
  const found = [];
  let now = 0;
  let seq = 0;
  let grip = 1;
  const parked = [];

  // ---- who gives way to whom ------------------------------------------------------------------------------------
  const dirAt = (L, s) => { L.line.at(s, 0, P0); return [P0.tx, P0.ty]; };
  for (const T of turns) {
    const A = lanes[T.src], a = dirAt(A, A.len);
    for (const f of T.foes) {
      const B = lanes[f.turn.src], b = dirAt(B, B.len);
      const ra = A.road.rank, rb = B.road.rank, side = a[0] * b[1] - a[1] * b[0], face = a[0] * b[0] + a[1] * b[1];
      if (ra !== rb) f.wait = ra < rb && ra <= 5;
      else if (face < -0.6) f.wait = T.angle > 0.5 && f.turn.angle < 0.5;      // turning left waits for those coming towards
      else f.wait = side > 0.25;                                               // from the right
    }
    T.held = [];
    T.stop = 0;
    T.zebras = T.cross.filter((h) => h.cross.kind === WAY.ZEBRA);
  }
  // a crossing right before the junction is kept free: one waits before it
  for (const L of lanes) {
    L.hold = L.len;
    for (let i = L.cross.length - 1; i >= 0; i--) if (L.hold - L.cross[i].s < 5.6 && L.cross[i].s > 5) L.hold = L.cross[i].s - L.cross[i].stop;
    L.blocks = [];
    L.zebras = L.cross.filter((h) => h.cross.kind === WAY.ZEBRA);
    L.other = L.fast ? null : lanes[L.id ^ 1];
  }

  // ---- ways through the town --------------------------------------------------------------------------------------
  const cost = lanes.map((L) => L.len / L.limit * (L.road.rank >= 6 ? 1 : L.road.rank >= 5 ? 1.12 : 1.5) + (L.road.narrow ? 6 : 0));
  const broad = lanes.map((L, i) => (L.road.hw < 2.6 && L.road.rank < 6 ? cost[i] * 5 + 8 : cost[i]));            // for coaches and lorries
  const dist = new Float64Array(lanes.length), from = new Int32Array(lanes.length), mark = new Int32Array(lanes.length);
  let stamp = 0;

  /** Cheapest chain of [lane, turn, lane ...] ids from one lane to another; turns are given as -1 - id. `jam`: what the lanes cost more at the moment. */
  function route(a, b, long = false, jam = null) {
    const price = long ? broad : cost;
    if (a === b) return [a];
    stamp++;
    const heap = [[0, a]];
    dist[a] = 0; mark[a] = stamp; from[a] = -1;
    const up = (i) => { while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => {
      const t = heap[0], l = heap.pop();
      if (heap.length) {
        heap[0] = l;
        for (let i = 0; ;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; }
      }
      return t;
    };
    while (heap.length) {
      const [d, l] = pop();
      if (l === b) {
        const out = [b];
        for (let q = b; from[q] >= 0;) { const T = turns[from[q]]; out.push(-1 - T.id, T.src); q = T.src; }
        return out.reverse();
      }
      if (d > dist[l] + 1e-9) continue;
      for (const ti of lanes[l].turns) {
        const T = turns[ti], m = T.dst, nd = d + price[m] + (jam ? jam[m] : 0) + T.len / 6 + (T.angle > 0.6 ? 3 : T.angle < -0.6 ? 1.5 : 0);
        if (mark[m] !== stamp || nd < dist[m]) { mark[m] = stamp; dist[m] = nd; from[m] = ti; heap.push([nd, m]); up(heap.length - 1); }
      }
    }
    return null;
  }

  // ---- the chain of pieces a vehicle drives along -------------------------------------------------------------------
  const piece = (obj, type, s0, s1, a) => ({ obj, type, line: obj.line, a, b: a + s1 - s0, o: a - s0 });

  function chain(ids, s0, s1) {
    const out = [];
    let a = 0;
    for (let i = 0; i < ids.length; i++) {
      const turn = ids[i] < 0, obj = turn ? turns[-1 - ids[i]] : lanes[ids[i]];
      const p = piece(obj, turn ? 'turn' : 'lane', i === 0 ? s0 : 0, i === ids.length - 1 && s1 >= 0 ? s1 : obj.len, a);
      out.push(p); a = p.b;
    }
    return out;
  }

  /** Lanes from `ids` and then into a driveway or parking place. */
  function chainInto(ids, s0, d, long) {
    const into = driveIn(d, ids[ids.length - 1], long);
    if (ids.length === 1 && into.s0 < s0 + 6) return null;
    const path = chain(ids, s0, into.s0), a = path[path.length - 1].b;
    path.push({ obj: { line: into.line, vmax: null, limit: 2.4 }, type: 'drive', line: into.line, a, b: a + into.line.len, o: a, right: into.right });
    return path;
  }

  /** The curve from the lane into a driveway, and the driveway itself up to where the front of the car stops. */
  function driveIn(d, lane, long = SIZES.car[0]) {
    const near = laneOfDrive(d, lane);
    const sl = near.s;
    const s0 = Math.max(0.2, sl - (near.right ? 4.2 : 5.4));
    const a = lanes[lane].line.at(s0, 0, {}), b = d.line.at(Math.min(1.2, d.line.len * 0.3), 0, {});
    const c = bend(a, b, 0.52), pts = [];
    for (let i = 0; i < c.n; i++) pts.push([c.x[i], c.y[i], c.z[i]]);
    for (let i = 0; i < d.line.n; i++) if (d.line.s[i] > Math.min(1.2, d.line.len * 0.3) + 0.2) pts.push([d.line.x[i], d.line.y[i], d.line.z[i]]);
    const e = d.line.at(d.line.len, 0, {});
    pts.push([e.x + e.tx * long / 2, e.y + e.ty * long / 2, e.z]);
    const line = lineOf(pts);
    return { s0, line, right: near.right };
  }

  function laneOfDrive(d, lane) {
    const L = lanes[lane];
    const s = L.way ? L.len - d.s * (L.len / Math.max(1, L.road.len)) : d.s * (L.len / Math.max(1, L.road.len));
    L.line.at(Math.max(0, Math.min(L.len, s)), 0, P0);
    d.line.at(0, 0, P1);
    const side = (P1.x - P0.x) * P0.ty - (P1.y - P0.y) * P0.tx;
    return { s: Math.max(0, Math.min(L.len, s)), right: side > 0 };
  }

  // ---- making and unmaking ----------------------------------------------------------------------------------------------
  function make(kind, look = {}) {
    const [L, W] = SIZES[kind];
    return {
      id: look.id || `veh:${++seq}`, kind, L, W, look, S: 0, S0: 0, v: 0, a: 0, k: 0, path: [], lat: 0, lat0: 0, push: 0.9 + 0.2 * rnd(), mood: 0,
      state: 'drive', end: null, halts: [], halt: null, grants: [], since: 0, wait: 0, fadeIn: 0, fadeOut: 0, blinker: 'none', passing: null, born: now, blocks: null, alpha: 1, shift: null, still: 0, facing: null, faced: -9, faceAt: 0,
    };
  }

  function enter(v, path, S, end) {
    v.path = path; v.S = v.S0 = S; v.k = 0; v.end = end || null;
    while (v.k < path.length - 1 && path[v.k].b <= S) v.k++;
    v.len = path[path.length - 1].b;
    if (path[v.k].type === 'lane' && path[v.k + 1]) v.v = Math.min(v.v, stopSpeed(path[v.k].b - S - 1, 1.6));
    v.state = 'drive';
    all.push(v);
    return v;
  }

  /** How far behind a vehicle a piece still counts as used: the back of a car that turns into a driveway hangs over the lane for a while. */
  const tail = (v, i) => (i + 1 < v.path.length && v.path[i + 1].type === 'drive' ? 3.6 : 0.5);

  /** Puts a vehicle that was placed in mid-traffic on the lists of its lanes. */
  function occupy(v) {
    for (let i = v.k; i >= 0 && v.path[i].b > v.S - v.L - tail(v, i); i--) { const c = v.path[i].obj.cars; if (c && !c.includes(v)) c.push(v); }
    for (const p of v.path) if (p.type === 'turn' && p.a < v.S && p.b > v.S - v.L) { v.grants.push(p.obj); p.obj.held.push(v); }
  }

  function side(v, L) {                // cyclists keep to the edge
    return v.kind === 'bike' || v.kind === 'moped' ? Math.max(0, L.road.hw - L.road.off - 0.55) : 0;
  }

  /** Room for a vehicle whose front is at s on a lane, with everybody around able to react. */
  function free(L, s, long, v = 0) {
    for (const c of L.cars) {
      const o = where(c, L);
      if (o !== o) continue;
      const f = c.S - o, r = f - c.L;
      if (r > s) { if (r - s < 3 + v * 1.2) return false; } else if (f < s - long) { if (s - long - f < 4 + c.v * 1.6 + c.v * c.v / 4) return false; } else return false;
    }
    for (const b of L.blocks) if (s > b.s0 - 3 && s - long < b.s1 + 3) return false;
    return true;
  }

  /** Offset of the piece on which a vehicle uses this lane or turn. */
  function where(c, obj) {
    for (let i = Math.min(c.k + 1, c.path.length - 1); i >= 0 && i >= c.k - 6; i--) if (c.path[i].obj === obj) return c.path[i].o;
    return NaN;
  }

  // ---- rules --------------------------------------------------------------------------------------------------------------
  const stopSpeed = (d, b = SOFT) => (d <= 0 ? 0 : Math.sqrt(2 * b * d));
  let cap = 40, need = 0;              // of the vehicle being looked at: highest speed, and how hard it has to brake
  // Nobody stands on a zebra: the ones ahead of the vehicle being looked at, where it waits before each of them, and how far
  // its front has to get so that its tail is off the stripes.
  const zStop = new Float64Array(8), zNeed = new Float64Array(8); let zn = 0, zS = 0;
  const line = [];                     // those ahead on the same way
  const STRIPES = 1.75;                // half of their depth
  const OVER = 1.2;                    // so far a tail may reach back into the mouth of a junction while its front waits before a zebra
  /** Whoever would come to stand at X with a part on the stripes waits before them. */
  function back(v, X) {
    for (let j = zn - 1; j >= 0; j--) if (X > zStop[j] + 0.05 && X < zNeed[j] && v.v * v.v < 9 * Math.max(0.2, zStop[j] - zS)) X = zStop[j];
    return X;
  }
  function zebrasAhead(v, reach) {
    zn = 0; zS = v.S;
    if (v.still > 80) v.over = now + 8;  // rather on the stripes than for ever in the way
    if (v.over > now) return;
    for (let i = v.k; i < v.path.length && zn < 8; i++) {
      const p = v.path[i], Z = p.obj.zebras;
      if (p.a - zS > reach) break;
      if (Z) for (const h of Z) {
        const z = p.o + h.s, x = z - h.stop;
        if (z > p.b + 0.5 || z < p.a - 0.5 || x - zS <= -0.7 || zn >= 8) continue;
        if (x - v.L < p.o - OVER && i > 0 && v.path[i - 1].type === 'turn') continue;      // it would stand in the junction: that one is only entered with room behind the stripes
        zStop[zn] = x; zNeed[zn++] = z + STRIPES + 0.35 + v.L;
      }
    }
  }
  /** A place to halt that leaves the zebras free: a little further on, or before them; who is going to be overtaken there keeps the distance that the law asks for. */
  function besideZebras(v, X, far) {
    for (let i = v.k; i < v.path.length && v.path[i].a < X + 4; i++) {
      const p = v.path[i], Z = p.obj.zebras;
      if (Z) for (const h of Z) {
        const z = p.o + h.s, on = z + STRIPES + 0.35 + v.L + (far ? 9 : 0), off = z - h.stop - (far ? 5 : 0.5);
        if (z > p.b + 0.5 || z < p.a - 0.5 || X <= off || X >= on) continue;
        return on - X < X - off || off < v.S + 12 ? on : off;
      }
    }
    return X;
  }
  /** Be no faster than u in d metres. */
  function ease(v, u, d, b = SOFT, why = '') {
    if (zn && u === 0 && d > 0) d = back(v, zS + d) - zS;
    const c = d <= 0 ? u : Math.sqrt(u * u + 2 * b * d);
    if (c < cap) { cap = c; v.why = why; }
    if (v.v > u) { const n = (v.v * v.v - u * u) / (2 * Math.max(d, 0.25)); if (n > need) need = n; }
  }
  const followSpeed = (gap, vl) => (gap <= 0 ? 0 : -1.7 + Math.sqrt(2.9 + vl * vl * 0.95 + 4.2 * gap));

  /** Where the front of a vehicle will be if it stops soon, or at its next halt. */
  function restsAt(c) {
    const S = c.S + c.v * 0.3 + c.v * c.v / 6;
    return c.halt ? c.S : c.halts.length ? Math.max(c.S, Math.min(S, c.halts[0].S)) : S;
  }
  /** Has to wait at the end of this lane, for all it knows. */
  function staysIn(c, L) {
    for (let i = c.k; i < c.path.length - 1 && i < c.k + 4; i++) if (c.path[i].obj === L) return c.path[i + 1].type === 'turn' && !c.grants.includes(c.path[i + 1].obj);
    return false;
  }
  /** The first place of a lane, measured to the front, where a vehicle that comes out of a junction stands neither in it nor on a zebra. */
  function firstPlace(v, L) {
    let need = v.L;
    for (const h of L.zebras) if (h.s - h.stop < need - OVER && h.s + STRIPES + v.L > need) need = h.s + STRIPES + 0.35 + v.L;
    return need;
  }

  const cant = (v, why) => { v.cant = why; return false; };                // why it does not pass
  const no = (v, why, who) => { v.asks = why; v.of = who; return false; };
  /** The ways through a junction that the body of a long vehicle sweeps over when it turns there. */
  const atNode = new Map();
  for (const t of turns) { if (!atNode.has(t.node)) atNode.set(t.node, []); atNode.get(t.node).push(t); }
  function sweptBy(v, T) {
    if (!T.swept) T.swept = {};
    if (T.swept[v.kind]) return T.swept[v.kind];
    const p = v.path.find((q) => q.obj === T);
    if (!p) return [];
    const got = [], bodies = v.kind === 'bus_artic' ? 2 : 1;
    for (const U of atNode.get(T.node)) {
      if (U === T || U.src === T.src) continue;
      let hit = false;
      for (let S = p.a + 1; S < p.b + v.L && !hit; S += 1.2) for (let i = 0; i < bodies && !hit; i++) {
        const a = i * JOINT, b = bodies === 2 && !i ? JOINT : v.L;
        stiff(v, S, 0, a, b, G);
        for (let s = 0; s <= U.len && !hit; s += 1) { U.line.at(s, 0, P2); hit = touch(P2.x, P2.y, P2.tx, P2.ty, 0.6, 1.0, { x: G.x, y: G.y, tx: G.tx, ty: G.ty, l: (b - a) / 2, w: v.W / 2 }, 0.05); }
      }
      if (hit) got.push(U);
    }
    return (T.swept[v.kind] = got);
  }
  /** Is it still in the way there, or has its tail gone by? */
  const stillIn = (h, U) => { const o = where(h, U); return o !== o || h.S - h.L - o < U.len; };

  function clearTurn(v, T, d) {
    const room = lanes[T.dst], place = firstPlace(v, room) + 1.8;
    for (const f of T.foes) {
      const F = f.turn;
      for (const h of F.held) {
        if (h === v || h.meet === v) continue;                             // one that stands back for us, where we can pass (rescue.js)
        const o = where(h, F);
        if (o !== o || h.S - h.L - o < f.foe1) return no(v, 'cut', h);
      }
    }
    for (const c of room.cars) {       // never stop inside the junction
      const o = where(c, room), r = c.S - c.L - o;
      if (c !== v && r < v.L + 1.8 && c.v < 1.4) return no(v, 'full', c);
    }
    if (v.patience < 60) {             // a queue stands there: only with room for all who are on their way to its end
      let end = 1e9, last = null, sum = 0;
      for (const c of room.cars) if (c !== v && c.v < 0.4 && c.still > 1) { const r = c.S - c.L - where(c, room); if (r < end) { end = r; last = c; } }
      if (last) {
        for (const c of room.cars) if (c !== v && c !== last && c.S - c.L - where(c, room) < end) sum += c.L + 1.7;
        for (const t of room.back) for (const h of turns[t].held) if (h !== v && !room.cars.includes(h)) sum += h.L + 1.7;
        if (end - sum < v.L + 1.8) return no(v, 'full', last);
      }
    }
    for (const b of room.blocks) if (b.by !== v && b.s0 < v.L + 1.8) return no(v, 'kept free', b.by);      // somebody turns in right behind the junction
    if (place > v.L + 2 && v.patience < 45) {      // a zebra right behind the junction: only with room behind it, for all who are on their way there
      let end = 1e9, who = null, sum = 0;
      for (const c of room.cars) if (c !== v) { const e = Math.min(restsAt(c) - where(c, room), staysIn(c, room) ? room.len - 0.4 : 1e9) - c.L; if (e < end) { end = e; who = c; } }
      for (const b of room.back) for (const h of turns[b].held) if (h !== v && !room.cars.includes(h)) { sum += h.L + 1.8; if (staysIn(h, room)) end = Math.min(end, room.len + 1.4); if (h.halts.length) for (let i = h.k; i < h.path.length && i < h.k + 5; i++) if (h.path[i].obj === room) { end = Math.min(end, h.halts[0].S - h.path[i].o + 1.8); break; } }
      if (end - sum < place) return no(v, 'zebra', who);
    }
    for (const c of T.cars) if (c !== v && c.v < 0.8 && c.S - c.L - where(c, T) > 0) return no(v, 'same', c);
    if (room.road.narrow && !(lanes[T.src].road === room.road)) {
      for (const c of room.other.cars) if (c !== v) return no(v, 'narrow', c);
      for (const b of room.other.back) for (const h of turns[b].held) if (h !== v) return no(v, 'narrow', h);
    }
    if (v.L > 8 && v.patience < 25 && room.other && room.road.hw < 3.3 && Math.abs(T.angle) > 0.35) {      // it needs the whole mouth: whoever has leave to come out of there goes first
      for (const t of room.other.turns) for (const h of turns[t].held) if (h !== v && h.kind !== 'bike' && h.path[h.k].obj === room.other) return no(v, 'mouth', h);
    }
    if (v.L > 8 && v.patience < 25 && Math.abs(T.angle) > 0.35) for (const U of sweptBy(v, T)) for (const h of U.held) if (h !== v && h.kind !== 'bike' && stillIn(h, U)) return no(v, 'swing', h);
    if (v.patience < 14) for (const U of atNode.get(T.node)) if (U !== T && U.held.length && Math.abs(U.angle) > 0.35) for (const h of U.held) if (h !== v && h.L > 8 && h.still < 8 && stillIn(h, U) && sweptBy(h, U).includes(T)) return no(v, 'swing', h);
    if (v.L > 8 && v.patience < 90 && Math.abs(T.angle) > 0.35 && v.path[v.k + 1] && v.path[v.k + 1].obj === T) {        // nobody stands where the long body will swing
      const S1 = v.path[v.k + 1].b + (v.kind === 'bus_artic' ? 6 : v.L * 0.7);
      for (let S = v.S + 2; S < S1; S += 2.5) {
        for (let i = 0; i < (v.kind === 'bus_artic' ? 2 : 1); i++) {
          const a = i * JOINT, b = v.kind === 'bus_artic' && !i ? JOINT : v.L;
          stiff(v, S, v.lat, a, b, G);
          hull.near(G.x, G.y, (b - a) / 2 + REACH, found);
          for (let j = 0; j < found.length; j++) {
            const q = found[j];
            if (q.v === v || q.v.kind === 'bike' || Math.abs(q.z - G.z) > 2.5 || q.v.grants.includes(T) || q.tx * G.tx + q.ty * G.ty > 0.7 || (q.v.v > 2.5 && !(q.v.L > 8))) continue;
            if (touch(G.x, G.y, G.tx, G.ty, (b - a) / 2, v.W / 2, q, 0.05)) { v.lets = now; return no(v, 'mouth', q.v); }
          }
        }
      }
    }
    if (v.L > 8 && v.patience < 25 && room.other && room.road.hw < 2.6) {
      for (const c of room.other.cars) { const o = where(c, room.other); if (c !== v && o === o && c.kind !== 'bike' && room.other.len - (c.S - o) < 15 && c.S - c.L - o < room.other.len) { v.lets = now; return no(v, 'mouth', c); } }
    }
    if (v.L < 8 && v.patience < 14) {      // a long one is turning here: it gets the whole junction
      const q = bigAt.get(lanes[T.src].to);
      if (q && q !== v && q.bigTurn && q.still < 5 && q.grants.length && !q.grants.includes(T) && (q.bigStart - q.S) / Math.max(q.v, 3) < (d + T.len + v.L) / Math.max(3, Math.min(v.v, 6))) return no(v, 'long one turns', q);
    }
    const patience = v.patience > 14 ? 0.3 : 1.2;
    for (const f of T.foes) {
      if (!f.wait && !(v.v < 0.5)) continue;
      const F = lanes[f.turn.src];
      for (const c of F.cars) {
        if (c === v || c.grants.includes(f.turn) || c.state !== 'drive' || c.halt || c.reverse || c.yields > now) continue;
        const p = c.path[c.k + 1];
        if (!p || p.obj !== f.turn || c.path[c.k].obj !== F) continue;
        const dc = F.len - (c.S - c.path[c.k].o);
        if (c.v < 0.6 && dc < 14) {    // both stand: the one that came first
          if (dc < 9 && c.wait && !(c.lets > now - 0.5) && (c.wait < v.wait || !v.wait)) return no(v, 'first', c);
          continue;
        }
        if (!f.wait) continue;
        const way = d + f.own1 + v.L, pull = v.L > 8 ? 1.0 : 1.6, top = Math.min(6.5, T.limit);
        const mine = (v.v > 4 ? way / Math.min(v.v, top) : (-v.v + Math.sqrt(v.v * v.v + 2 * pull * way)) / pull) + patience;
        if (dc / Math.max(c.v, 2) < mine) return no(v, 'right', c);
      }
    }
    return true;
  }

  /** Nobody waits between us and the end of the lane. */
  function first(v, L, o) {
    for (const c of L.cars) if (c !== v && !c.grants.length && c.path[c.k].obj === L && c.S - c.path[c.k].o > v.S - o) return false;
    return true;
  }

  /** The junction ahead, and the ones right behind it when the street between is too short to wait there. */
  function clearAll(v, i, d) {
    const got = [];
    for (;;) {
      const T = v.path[i].obj, on = v.path[i + 1];
      if (!v.grants.includes(T)) { if (!clearTurn(v, T, d)) return false; got.push(T); }
      if (!on || on.type !== 'lane' || on.b - on.a > firstPlace(v, on.obj) + (on.obj.zebras.length ? 0.4 : 2.6) && on.b - on.a > v.L + 2.6 || !v.path[i + 2] || v.path[i + 2].type !== 'turn') break;
      d += T.len + on.b - on.a; i += 2;
    }
    for (const T of got) { v.grants.push(T); T.held.push(v); }
    return true;
  }

  /** The road beside for passing something: nobody comes for as long as it takes. */
  function otherSideFree(v, L, s, need, on = false) {
    const O = L.other;
    if (!O) return false;
    const time = on ? (Math.sqrt(v.v * v.v + 2.8 * need) - v.v) / 1.4 : need / Math.max(3, v.v), spare = on ? 5 : 16;      // to begin takes a lot of room; who is out already only needs time to finish
    if (s + need > L.len - 2) return false;
    const kept = rescue.keptFor(L, O);
    const a = across(L, O, s);         // our place, seen from the other direction
    for (const c of O.cars) {
      const o = where(c, O), f = c.S - o;
      if (kept && c.v < 2.5 && f < kept.s0 + 0.6) continue;                           // it lets us pass
      if (c.kind === 'bike') { if (Math.abs(f - a) < need + 8) return false; continue; }
      if (f - c.L < a + (L.road && L.road.hw < 2.6 ? 3.2 : 1) && a - f < need + (c === v.facing && now - v.faced < 9 && c.v < 0.3 ? 0 : c.v * time + spare)) return false;      // one that stands and waits for us stays there
    }
    for (const b of O.blocks) if (b !== kept && b.s0 < a + 2 && b.s1 > a - need) return false;
    if (!kept) for (const t of O.back) for (const h of turns[t].held) if (a < need + spare + 10) return false;
    return true;
  }

  function limitFor(v) {
    const path = v.path;
    let k = v.k; line.length = 0;
    cap = 40; need = 0; v.was = v.why;
    v.patience = v.leave > now ? 70 : v.still;                 // somebody gave it the word: like one who has waited for very long
    const S = v.S, reach = Math.min(HORIZON, 10 + v.v * 1.2 + v.v * v.v / 3.0);
    zebrasAhead(v, reach);
    let latGoal = null, near = Infinity;
    v.lead = null;
    const here = path[k];
    const lim = here.obj.limit || 2.6;
    cap = Math.min(cap, (v.kind === 'bike' ? 5.4 * v.push : v.kind === 'moped' ? 6.5 : lim * v.push * (v.kind === 'truck' || v.kind.startsWith('bus') ? 0.88 : 1)) * grip);
    for (let i = k; i < path.length; i++) {
      const p = path[i], obj = p.obj;
      if (p.a - S > reach) break;
      // bends
      const vm = obj.vmax;
      if (vm) {
        let j = Math.max(0, obj.line.find(Math.max(0, S - p.o)));
        for (; j < vm.length; j++) {
          const d = p.o + obj.line.s[j] - S;
          if (d > reach || obj.line.s[j] + p.o > p.b) break;
          if (vm[j] < cap) ease(v, vm[j] * Math.sqrt(grip), d, 1.5);
        }
      } else ease(v, 2.4, p.a - S, 1.5);
      // others ahead on the same way
      const seeCars = (list, o2, tail) => {
        for (const c of list) {
          if (c === v || (i > k + 4 && false)) continue;
          const o = o2 === undefined ? where(c, obj) : o2(c);
          if (o !== o) continue;
          const f = p.o + c.S - o, r = f - c.L;
          if (tail !== undefined && c.S - c.L - o > tail) continue;
          if (f < S || (f === S && c.id > v.id)) continue;
          const gap = r - S;
          if (c.kind === 'bike' || c.kind === 'moped' || (c.halt && c.halt.pass)) {
            if (v.kind === 'bike' && c.L < 3 ? false : squeeze(c, gap, f - S + v.L, c.lat, c.W, c.v, v.kind === 'bike' ? 0.5 : c.halt && c.halt.rest ? 0.6 : 0.75, p, true)) { if (zn && c.halt && v.passing !== c) line.push({ f, L: c.L + 2.9, rest: f }); continue; }
          }
          if (zn) line.push({ f, L: c.L, rest: f + (staysIn(c, obj) ? Math.min(restsAt(c) - c.S, Math.max(0, p.o + obj.len - 0.4 - f)) : restsAt(c) - c.S) });
          const s0 = v.lat < -0.4 && now - v.faced < 2 ? 0.9 : v.kind !== 'bike' && (c.halt ? c.halt.pass : c.halts.length && c.halts[0].pass && c.halts[0].S < c.S + 30) ? 4.4 : v.closeUp > now ? 0.6 : c.v < 0.5 ? 1.5 : 1.2;
          const q = followSpeed(gap - s0, c.v);
          if (q < cap) { cap = q; v.why = 'gap'; }
          if (v.v > c.v) need = Math.max(need, (v.v * v.v - c.v * c.v) / (2 * Math.max(0.3, gap - 0.7)));
          if (gap < near) { near = gap; v.lead = c; }
        }
      };
      if (obj.cars) seeCars(obj.cars);
      if (p.type === 'turn') for (const t of obj.twins) if (t.turn.cars.length) seeCars(t.turn.cars, (c) => where(c, t.turn), t.until);
      if (obj.blocks) for (const b of obj.blocks) if (b.by !== v && p.o + b.s0 > S - 0.5) { ease(v, 0, p.o + b.s0 - 1.2 - S, 2.2, 'kept free'); if (v.why === 'kept free') v.of = b.by; }
      if (obj.other && p.type === 'lane') for (const c of obj.other.cars) {
        const o = where(c, obj.other), f = p.o + across(obj.other, obj, c.S - o);         // their front, on our way
        if (o !== o) continue;
        if ((c.L > 6 || v.L > 6) && v.kind !== 'bike' && f + c.L > S - v.L - 1 && f - S < 34 && v.latWish >= 0) v.latWish = Math.max(v.latWish, Math.min(0.42, obj.road.hw - obj.road.off - v.W / 2 + (c.L > 8 && v.L > 8 ? 0.35 : -0.1)));
        if (c.lat > -0.5 || c.kind === 'bike') continue;
        if (f + c.L > S - v.L && f - S < 12) v.beware = now;                              // it stands or drives half on our side: measure exactly
        if (obj.road.off + c.lat - c.W / 2 < v.W / 2 - obj.road.off + 0.25 && f > S) { ease(v, 0, f - 5 - S, 2.2, 'passer'); if (v.why === 'passer') { v.of = c; if (v.v < 0.3 && f - S < 14) { c.facing = v; c.faced = now; c.faceAt = f - S; } } }
      }
      // crossings
      if (obj.cross) for (const h of obj.cross) {
        const d = p.o + h.s - h.stop - S;
        if (p.o + h.s > p.b + 0.5 || p.o + h.s < p.a - 0.5 || d > reach) continue;
        const c = h.cross;
        if (d <= -0.7) continue;
        c.near.push({ v, d, h });
        let stop = false, who = null;
        const clear = h.stop > 2 ? v.W / 2 + 1.7 : 1.5;                   // on a zebra one waits until they are well out of the lane
        for (const w of c.on) if (w.dir > 0 ? w.qs < h.sw + clear : w.qs > h.sw - clear) { stop = true; who = w; break; }
        if (!stop && c.wants > now - 0.35 && d > v.v * 0.3 + v.v * v.v / (2 * 2.3)) stop = true;
        if (stop) { ease(v, 0, d, SOFT, 'crossing'); v.gives = now; if (who && v.why === 'crossing') v.of = who; }
      }
      // junction ahead
      const n = path[i + 1];
      if (v.L > 8 && i === k && n && n.type === 'turn' && p.type === 'lane') {      // two long ones do not meet in a bend: the later one waits well before it
        let q = bigAt.get(obj.to);
        const dEnd = n.a - S;
        if (q && q !== v && q.path[q.k].obj === obj && q.S - q.path[q.k].o < S - p.o) q = null;      // whoever is in front comes first
        if (q && q !== v && (Math.abs(n.obj.angle) > 0.35 || q.bigTurn) && !v.grants.includes(n.obj)) { if (v.patience < 60) ease(v, 0, dEnd - 17, SOFT, 'long one first'); v.of = q; } else if (dEnd < 48 && !q && (v.still < 40 || v.leave > now)) { bigAt.set(obj.to, v); v.bigNode = obj.to; v.bigStart = n.a; v.bigTurn = Math.abs(n.obj.angle) > 0.35; v.bigEnd = n.b + v.L; }
      }
      if (n && n.type === 'turn' && p.type === 'lane' && !v.grants.includes(n.obj) && n.a > S - 0.3) {
        const d = p.o + Math.max(obj.hold, S - p.o > obj.hold ? S - p.o : 0) - 0.4 - S, dEnd = n.a - S;
        const T = n.obj, room = Math.max(7, n.a - back(v, p.o + obj.hold - 0.4) + 2.1);
        if (i === k && first(v, obj, p.o) && dEnd < room + v.v * 1.0 + v.v * v.v / (2 * 1.7) && clearAll(v, i + 1, dEnd)) {
          // granted
        } else ease(v, 0, S - p.o > obj.hold ? dEnd - 0.4 : d, SOFT, 'junction');
        if (i === k && obj.other && obj.road.hw < 3.3 && dEnd - 4.6 > v.v * v.v / 7) for (const t of obj.other.back) for (const h of turns[t].held) {
          if (h === v || h.kind === 'bike' || v.patience > 30 || h.S - h.L - where(h, obj.other) > -3 || (obj.road.hw >= 2.6 && (h.L < 8 || Math.abs(turns[t].angle) < 0.35))) continue;
          ease(v, 0, Math.max(v.v * v.v / 7, dEnd - (h.L > 8 ? 7.5 : 4.6)), SOFT, 'room to turn in'); if (v.why === 'room to turn in') v.of = h;      // a little past that place already: stop there and creep no further
        }      // a narrow street: whoever turns in needs its mouth
        if (v.v < 0.6 && dEnd < room + 3) { if (!v.wait) v.wait = now; } else if (v.v > 1.5) v.wait = 0;
      }
      if (n && n.type === 'drive' && p.type === 'lane') {
        const d = n.a - S;
        ease(v, 2.2, d, 1.6);
        if (!v.blocks && d < 12) {
          if (n.right || acrossFree(v, obj, S - p.o + d)) {
            if (d < 1.5) { v.blocks = n.right ? [] : [block(obj.other, across(obj, obj.other, n.a - p.o) - 6.5, across(obj, obj.other, n.a - p.o) + 1.5, v)]; }
          } else ease(v, 0, d - 0.4, SOFT, 'driveway');
        }
      }
    }
    if (zn && line.length) {              // when all those ahead have closed up, is there room behind the stripes?
      line.sort((p, q) => q.f - p.f);
      let end = 1e9;
      for (const c of line) end = Math.max(c.f, Math.min(c.rest, end)) - c.L - 1.5;
      ease(v, 0, Math.max(0.01, end - S), SOFT, 'zebra');
    }
    // a long one keeps to the edge until the other long one is past
    if (v.L > 8 && v.latWish >= 0 && !v.halt && !(v.halts.length && v.halts[0].S - S < 12)) for (let i = k; i >= 0 && path[i].b > S - v.L - 3; i--) {
      const p = path[i], L = p.obj;
      if (p.type !== 'lane' || !L.other) continue;
      for (const c of L.other.cars) {
        if (c.L < 8) continue;
        const o = where(c, L.other), f = p.o + across(L.other, L, c.S - o);
        if (o === o && f < S + 34 && f + c.L > S - v.L - 1) v.latWish = Math.max(v.latWish, Math.min(0.42, L.road.hw - L.road.off - v.W / 2 + 0.35));
      }
    }
    // halts of buses and the post
    if (v.halt === null && v.halts.length) {
      const h = v.halts[0];
      if (!h.set) { h.S = besideZebras(v, h.S, h.pass); h.set = true; }
      ease(v, 0, h.S - S, 1.25, 'halt');
      if (h.S - S < 0.35 && v.v < 0.4) { v.halt = h; h.t = now; h.done = now + h.dwell; }
    }
    if (v.halt) { cap = 0; v.why = 'halt'; if (now >= v.halt.done && !(v.passedAt > now - 0.5) && !(v.halt.hold && v.halt.hold())) { v.halts.shift(); v.halt = null; v.still = 0; } }
    if (v.end && v.end.type !== 'gate') { const n = zn; zn = 0; ease(v, 0, v.len - S, 1.2); zn = n; }
    // people on the road or beside it
    lookAround(v, reach);
    guard(v);
    if (v.yields > now) ease(v, 0, 0, SOFT, 'lets others go');
    if (v.lat < -0.4 && v.still > 2 && now - v.faced < 1 && !v.halt) rescue.backIn(v);      // half out, and somebody stands there and waits for us: in again
    v.need = need;
    if (latGoal === null) latGoal = v.latWish;
    return cap;

    /** Whether something slow beside our way can be passed now; sets how far to swing out. */
    function squeeze(c, gap, clear, lat, w, vo, room, p, bike) {
      if (gap > 5 + v.v * 2.2) return true;                          // still far: nothing to decide yet
      const L = p.obj, off = L.road ? L.road.off : 0;
      const want = Math.min(0, lat - (v.W / 2 + w / 2 + room));
      const swung = () => {                                            // is there room to steer out? The slower, the sharper; too close: back a little first
        const far = Math.abs(v.lat - want) - 0.4;
        if (far < 0.05) return true;
        const steep = far / Math.max(0.05, gap - 0.4);
        if (v.v >= 2 ? gap - 0.8 > (far + 0.4) * v.v / Math.min(1.3, 0.25 + v.v * 0.35) : steep < 0.62) { if (steep > 0.4) ease(v, 0.22 / (steep - 0.35), 0, SOFT, 'steers out'); return true; }
        if (v.still > 2.5) rescue.makeRoom(v, far / 0.56 + 0.4 - gap, 0, 0, true);
        return cant(v, 'too close');
      };
      if (p.type === 'lane' && v.passing !== c) {                     // no room to get in again in front of it: all of them, or none
        for (let more = true, F = S - p.o + clear - v.L; more;) {
          more = false;
          for (const q of L.cars) {
            if (q === v || q === c || q.v > 1.5) continue;
            const f = q.S - where(q, L);
            if (f > F + 0.1 && f - q.L < F + v.L + 4) { clear += f - F; F = f; more = true; }
          }
        }
      }
      const quick = Math.max(3.5, Math.min(v.v + 1, L.limit || 5)), need = (clear + (v.still > 8 || v.passing === c ? 4.5 : 8) + 2.2 * Math.max(0, -want - 2.8)) * quick / Math.max(1.2, quick - vo);      // the further out, the longer the way back in
      if (p.type !== 'lane' || (!L.fast && S - p.o + need > L.len - 1 && !(v.passing === c && gap < 0.5))) { if (v.passing === c) v.passing = null; return cant(v, 'kind'); }
      if (L.road && v.passing !== c && v.W / 2 - off - want > L.road.hw + 0.35) return cant(v, 'too far out');      // that far out there is no street any more
      if (off + want - v.W / 2 > -0.1) { v.latWish = Math.min(v.latWish, want); return swung(); }
      if (v.passing === c && v.still < 4 && gap < (v.lat < -0.4 ? 3 + v.v * 1.8 : 1)) c.passedAt = now;      // it does not drive off now
      if (gap < 0.5 && gap > -v.L - w - 6 && v.lat < want + 0.9) v.passing = c;                        // beside it already
      if (v.passing === c && (gap < 0.5 || (v.lat < want + 0.6 && gap < v.v * v.v / 6))) { v.latWish = Math.min(v.latWish, want); return swung(); }      // beside it, or too late to stay behind: finish
      if (v.v - vo < -1 || L.fast || (v.L > 8 && v.passing !== c && !(v.still > 12 && c.still > 20))) { if (v.passing === c) v.passing = null; return cant(v, 'kind'); }
      if (otherSideFree(v, L, S - p.o, need, v.passing === c && v.lat < -0.3)) { v.latWish = Math.min(v.latWish, want); v.passing = c; return swung(); }
      if (L.other && gap < 9 && c.still > 10) rescue.askToPass(v, L, L.other, across(L, L.other, Math.min(L.len, S - p.o + need)), across(L, L.other, S - p.o) + 2);
      if (v.passing === c) v.passing = null;
      return cant(v, 'oncoming');
    }
  }

  function block(L, s0, s1, by) { const b = { s0, s1, by }; L.blocks.push(b); b.L = L; return b; }
  /** Turning in across the other lane: is the tail out of it? */
  function offLane(v) {
    const b = v.blocks[0], q = v.box;
    if (!b || !q) return true;
    const x = q.x - q.tx * (v.L / 2 + 0.3), y = q.y - q.ty * (v.L / 2 + 0.3);
    for (let s = Math.max(0, b.s0 - 6); s <= Math.min(b.L.len, b.s1 + 14); s += 2) { b.L.line.at(s, 0, P2); if (Math.hypot(P2.x - x, P2.y - y) < v.W / 2 + 1.35) return false; }
    return true;
  }
  function unblock(v) {
    if (v.blocks) for (const b of v.blocks) { const i = b.L.blocks.indexOf(b); if (i >= 0) b.L.blocks.splice(i, 1); }
    v.blocks = null;
  }

  function acrossFree(v, L, s) {
    const O = L.other, a = across(L, O, s);
    for (const c of O.cars) { const f = c.S - where(c, O); if (f < a + 3 && f > a - 3 - 5 * Math.max(c.v, 1.5) - 4) return false; if (f >= a + 3 && f - c.L < a + 2) return false; }
    for (const t of O.back) {            // and those who come through the junction before it
      const T = turns[t];
      if (a < 24) for (const h of T.held) if (h.v > 0.5) return false;
      if (a < 60) for (const c of lanes[T.src].cars) { const f = lanes[T.src].len - (c.S - where(c, lanes[T.src])) + T.len + a, n = c.path[c.k + 1]; if (c.v > 1.5 && f < 7 + 5 * c.v && n && n.obj === T) return false; }
    }
    for (const b of O.blocks) if (b.by !== v && b.s1 > a - 7 && b.s0 < a + 2) return false;
    return true;
  }

  /** People near the way ahead: pass with room to spare, slowly when it is tight, not at all when they are in the way. */
  function lookAround(v, reach) {
    const far = Math.min(reach, 30), S = v.S, long = v.L > 8;
    if (!long && v.still > 1.5 && v.was === 'person') { v.nudge = now + 8; if (!v.ghosts) v.ghosts = []; }      // both wait: show people the room this needs
    const exact = long || v.nudge > now;
    if (v.still > (long ? 20 : 8) && (v.was === 'person' || v.was === 'person beside') && v.of && !v.of.path && !v.of.on && v.of.v < 0.1) rescue.makeRoom(v, 2.4, 0, 0, true);      // it waits for us and we for it: back a little, then round it
    if (v.still > 12 && v.was === 'wide one') v.past = now + 9;           // waited long enough: go, long enough to get through
    let k = v.k;
    v.seenPeople = 0;
    for (let d = 0; d <= far; d += 3) {
      while (k < v.path.length - 1 && v.path[k].b < S + d) k++;
      const p = v.path[k];
      if (S + d > p.b) break;
      p.line.at(S + d - p.o, 0, P1);
      const half = v.W / 2 + (long ? Math.max(sag(v, S + d + v.L * 0.45), sag(v, S + d + v.L * 0.8)) : 0);
      people.near(P1.x, P1.y, 3.4, found);
      for (let i = 0; i < found.length; i++) {
        const w = found[i];
        if (w.gone) continue;
        const dx = w.x - P1.x, dy = w.y - P1.y, along = dx * P1.tx + dy * P1.ty;
        if (along < -1.5 || along >= 1.5) continue;
        const lat = dx * P1.ty - dy * P1.tx, gap = d + along - 0.3;
        if (gap < -0.2) {                                                // beside the front or behind it; right at the bumper it counts
          if (gap > -0.75 && v.v < 1.5 && !w.friend && Math.abs(lat - v.lat) < v.W / 2 + 0.05) { ease(v, 0, 0, SOFT, 'person'); v.of = w; w.tight = now; }
          continue;
        }
        w.car = now;                                                   // somebody comes: step aside
        const aside = now - w.aside < 0.35, clear = Math.abs(lat - v.lat) - half - (aside ? 0 : 0.25);
        if (clear > 0.35 && !w.on && gap > 0.5 && w.v > 0.5) {           // walks towards our way and will be there when we are
          const side = (w.tx * P1.ty - w.ty * P1.tx) * w.v, t = gap / Math.max(v.v, 2);
          if (side * lat < -0.4 && t < 2.5 && clear - Math.abs(side) * t < 0.3) { ease(v, 1.5, gap - 1.8, SOFT, 'person'); if (v.why === 'person') v.of = w; }
        }
        if (clear > 1.0) continue;
        if (w.on && gap < 4 && clear < 0.8) { ease(v, 0, gap - 1.2, SOFT, 'person'); if (v.why === 'person') v.of = w; w.tight = now; continue; }      // on the way across, right before the bumper
        if ((aside || w.v < 0.1) && exact) { w.tight = now; ease(v, 1.8, gap - 2.2); continue; }        // stands aside: the real outline decides, below
        v.seenPeople++;
        const away = lat > 0 ? lat - (half + 0.25 + 0.6) : 0;
        if (away < 0 && p.type === 'lane' && !w.onRoad) {
          const L = p.obj, off = L.road.off;
          if (off + away - half > -0.1 || (v.passing === w && gap < 0.5) || (L.other && !L.fast && !aside && (!long || v.still > 1.5 || v.passing === w) && otherSideFree(v, L, S - p.o, gap + (long ? 4 + v.L : 9)))) {
            v.latWish = Math.min(v.latWish, away); v.passing = w;
          }
        }
        if (clear > 0.35) ease(v, 5.2, gap - 2);
        else if (clear > 0.06) { ease(v, 1.8, gap - 2.2); w.tight = now; } else { ease(v, v.passing === w && gap > 1.2 && clear > -1.2 ? 0.7 : 0, gap - 1.5, SOFT, 'person'); w.tight = now; v.of = w; }
      }
      if (sweeps.used.length) {                              // a bus or lorry needs the whole bend: wait before it
        sweeps.near(P1.x, P1.y, 1.8 + REACH, found);
        for (let i = 0; i < found.length; i++) {
          const g = found[i];
          if (g.v !== v) v.beware = now;                                 // whoever goes on all the same keeps an eye on it
          if (g.v === v || g.tx * P1.tx + g.ty * P1.ty > 0.5 || (long && !(g.v.born < v.born || (g.v.born === v.born && g.v.id < v.id)))) continue;
          if (v.past > now || v.force > now || g.v.still > 8 || !touch(P1.x + P1.ty * v.lat, P1.y - P1.tx * v.lat, P1.tx, P1.ty, 1.5, v.W / 2, g, 0.04)) continue;
          const to = p.b - p.o;                                            // where exactly it begins
          let f = Math.max(0, d - 1.5);
          for (; f < d + 1.5; f += 0.3) { p.line.at(Math.min(to, S + f - p.o), 0, P2); if (touch(P2.x + P2.ty * v.lat, P2.y - P2.tx * v.lat, P2.tx, P2.ty, 0.1, v.W / 2, g, 0.04)) break; }
          if (f > 0) { ease(v, 0, f - 0.7, SOFT, 'wide one'); v.of = g.v; }      // whoever is in it already goes on
        }
      }
    }
    if (long && v.still > 9) v.force = now + 7;                          // both cannot wait for ever: squeeze through
    if (exact) {
      if (long && v.sweep.length && !v.halt && !(v.halts.length && v.halts[0].S - S < 25)) {      // people on a narrow pavement in a bend: swing out a little
        for (const g of v.sweep) {
          if (g.d > 15) break;
          people.near(g.x, g.y, g.l + 1.6, found);
          let near = false;
          for (let i = 0; i < found.length && !near; i++) {
            const w = found[i], dx = w.x - g.x, dy = w.y - g.y, a = dx * g.ty - dy * g.tx;
            near = !w.gone && a > 0 && a < g.w + 0.65 && Math.abs(dx * g.tx + dy * g.ty) < g.l + 0.8 && Math.abs(w.z - g.z) < 2.5;
          }
          if (near) { v.latWish = Math.min(v.latWish, -swing(v)); break; }
        }
      }
      for (const g of v.sweep || []) {
        if (g.d <= 6) {                                                    // people beside the body, where it is going to swing
          people.near(g.x, g.y, g.l + 1, found);
          for (let i = 0; i < found.length; i++) {
            const w = found[i], dx = w.x - g.x, dy = w.y - g.y, m = now - w.aside < 0.35 ? 0.04 : w.v < 0.1 ? 0.1 : 0.3;
            if (w.gone || Math.abs(w.z - g.z) > 2.5 || Math.abs(dx * g.tx + dy * g.ty) > g.l + m || Math.abs(dx * g.ty - dy * g.tx) > g.w + m) continue;
            w.tight = now; ease(v, 0, g.d - 3.1, SOFT, 'person beside'); v.of = w;
          }
        }
      }
      if (long && !(v.force > now)) for (const g of v.ghosts) {
        hull.near(g.x, g.y, g.l + REACH, found);
        for (let i = 0; i < found.length; i++) {
          const q = found[i];
          if (q.v === v || q.tx * g.tx + q.ty * g.ty > 0.5 || q.v.kind === 'bike') continue;
          const ox = q.x, oy = q.y, m = Math.min(q.v.v * 0.9, 7);
          let hit = Math.abs(g.z - q.z) < 2.5 && touch(g.x, g.y, g.tx, g.ty, g.l, g.w, q, -0.04);
          if (!hit && m > 1 && Math.abs(g.z - q.z) < 2.5) { q.x += q.tx * m; q.y += q.ty * m; hit = touch(g.x, g.y, g.tx, g.ty, g.l, g.w, q, -0.04); q.x = ox; q.y = oy; }
          if (hit) { ease(v, 0, g.d - 3.4, SOFT, 'body'); v.of = q.v; break; }
        }
      }
    }
  }

  /** How far a long vehicle may lean over the middle of the street without troubling anybody who comes towards it. */
  function swing(v) {
    const p = v.path[v.k], L = p.obj;
    if (p.type !== 'lane') return Math.max(0, -v.lat);
    if (!L.other || L.fast) return 0;
    let most = 0.45;
    for (const c of L.other.cars) {
      const o = where(c, L.other), f = p.o + across(L.other, L, c.S - o);
      if (o !== o || f + c.L < v.S - v.L - 2 || f > v.S + 45) continue;
      if (c.L > 6) return 0;
      most = Math.min(most, 2 * L.road.off - v.W / 2 - c.W / 2 - 0.3 + Math.max(0, c.lat));
    }
    for (const t of L.other.back) for (const h of turns[t].held) if (h.L > 6) return 0;
    return Math.max(0, most);
  }

  /** The last word: never drive into a body that is there, whatever the rules say; go round it when a little is enough. */
  function guard(v) {
    if (v.path[v.k].type === 'drive' && v.box) for (const d of [0.5, 1.2]) {      // into a bay in a curve: not over somebody beside it
      stiff(v, v.S + d, v.lat, 0, v.L, G);
      const w = brushes(v, G.x, G.y, G.z, G.tx, G.ty, 0.2);
      if (w) { if (v.still > 1) { w.shy = v; w.shyAt = now; } ease(v, 0, Math.max(0, d - 0.5), 4, 'person'); break; }
    }
    if (cap < 0.1 && v.still < 10) return;
    if (v.still > 150 && v.was === 'touch') v.free = now + 8; else if (v.still > 10) v.slim = now + 8;
    if (v.still > 16 && v.was === 'touch') rescue.makeRoom(v, 3.6);                          // stuck beside something: back a little and look again
    if (v.still > 9 && v.was === 'touch' && v.of && v.of.state === 'back' && !v.of.blocks) v.of.home = v.of.inside = true;      // we turn in where somebody waits to come out: in again, until we are there
    const most = v.free > now ? 0.36 : v.slim > now ? 0.24 : v.force > now ? 0.1 : -0.05;        // whoever has waited long may squeeze by, mirrors folded in
    if ((v.turnOf = !v.turnOf)) { if (v.guarded < cap) { cap = v.guarded; v.why = 'touch'; } if (v.round !== undefined) v.latWish = v.round; return; }      // every other step
    v.guarded = 40; v.round = undefined;
    const far = 1.4 + v.v * 0.7 + v.v * v.v / 5, piece = v.path[v.k], R = piece.obj.road;
    if (piece.type === 'lane' && v.beware !== now && v.L < 8 && v.S + far < piece.b && v.S - v.L > piece.a && Math.abs(v.lat) < 0.15 && v.latWish > -0.15 && R.hw > 2.6) return;      // simply along a street
    const n = v.kind === 'bus_artic' ? 2 : 1, B = v.box, r = v.L / 2 + far + 1;
    hull.near(B.x, B.y, r + REACH, found);
    others.length = 0;
    for (let i = 0; i < found.length; i++) {
      const q = found[i], c = q.tx * B.tx + q.ty * B.ty, dx = q.x - B.x, dy = q.y - B.y;
      if (q.v === v || Math.abs(q.z - B.z) > 4 || Math.hypot(dx, dy) > r + q.l || (q.v.kind === 'bike' && c > 0.5 && v.L > 3) || others.includes(q)) continue;
      if (dx * B.tx + dy * B.ty < -v.L / 2 - q.l) continue;                                                   // behind
      others.push(q);
    }
    if (!others.length) return;
    const at = (d, lat) => {
      let hit = null;
      for (let i = 0; i < n && !hit; i++) {
        const a = n === 1 ? 0 : i * JOINT, b = n === 1 ? v.L : i ? v.L : JOINT, me = n === 1 ? v.box : v.box2[i];
        stiff(v, v.S + d, lat, a, b, G);
        for (let j = 0; j < others.length; j++) {
          const q = others[j];
          if (Math.abs(q.z - G.z) > 2.5) continue;
          const e = depth(G.x, G.y, G.tx, G.ty, (b - a) / 2, v.W / 2, q);
          if (e > most && e > depth(me.x, me.y, me.tx, me.ty, me.l, me.w, q) + 0.02) { hit = q; break; }
        }
      }
      return hit;
    };
    const d0 = v.closeUp > now ? 0.6 : 1.2;                             // the first step that is looked at
    const open = (l) => { for (let d = 0.6; d <= far + 0.01; d += d < 1.2 ? 0.6 : 1.3) if (at(d, sideways(v.lat, l, d))) return false; return true; };
    for (let d = d0; d <= far + 0.01; d += 1.3) {
      const q = at(d, v.lat);
      if (!q) continue;
      if (v.L < 7) for (const l of ROUND) if (open(l)) { v.latWish = v.round = l; if (v.still > 1 || Math.abs(l - v.lat) > 0.4) { ease(v, 1.2, 0, SOFT, 'round'); v.guarded = 1.2; } return; }
      const gap = d > d0 && at(d - 0.65, v.lat) ? d - 0.65 : d;         // the steps are long: it may be closer than this one
      ease(v, 0, gap - d0 - 0.05, 3, 'touch'); v.of = q.v; v.guarded = d <= d0 ? 0 : cap;
      if (v.still > (v.L > 8 ? 9 : 5)) v.force = now + 6;
      return;
    }
  }
  /** Where a vehicle that steers from one place in its lane to another is after d metres: it cannot simply slide across. */
  const sideways = (from, to, d) => from + Math.max(-d * 0.55, Math.min(d * 0.55, to - from));
  const others = [], G = {}, ROUND = [0.35, -0.35, 0.7, -0.7];

  /** How deep two bodies lie in each other; negative when they are apart. */
  function depth(x, y, tx, ty, l, w, b) {
    const dx = b.x - x, dy = b.y - y, c = Math.abs(tx * b.tx + ty * b.ty), n = Math.abs(tx * b.ty - ty * b.tx);
    return Math.min(l + b.l * c + b.w * n - Math.abs(dx * tx + dy * ty), w + b.l * n + b.w * c - Math.abs(dx * ty - dy * tx), b.l + l * c + w * n - Math.abs(dx * b.tx + dy * b.ty), b.w + l * n + w * c - Math.abs(dx * b.ty - dy * b.tx));
  }

  /** Do two bodies come closer than m to each other? */
  function touch(x, y, tx, ty, l, w, b, m) {
    const dx = b.x - x, dy = b.y - y;
    const c = Math.abs(tx * b.tx + ty * b.ty), n = Math.abs(tx * b.ty - ty * b.tx);
    if (Math.abs(dx * tx + dy * ty) > l + b.l * c + b.w * n + m) return false;
    if (Math.abs(dx * ty - dy * tx) > w + b.l * n + b.w * c + m) return false;
    if (Math.abs(dx * b.tx + dy * b.ty) > b.l + l * c + w * n + m) return false;
    return Math.abs(dx * b.ty - dy * b.tx) <= b.w + l * n + w * c + m;
  }

  /** How far the long straight body leaves the lane in a bend, with its front at S. */
  function sag(v, S) {
    const L = v.kind === 'bus_artic' ? JOINT : v.L;
    spot(v, S, 0, P2); const ax = P2.x, ay = P2.y;
    spot(v, S - L, 0, P2); const bx = P2.x, by = P2.y;
    spot(v, S - L / 2, 0, P2);
    return Math.hypot((ax + bx) / 2 - P2.x, (ay + by) / 2 - P2.y) * 0.5;
  }

  /** The room a long vehicle will need in the bends just ahead. */
  function plan(v) {
    const list = v.ghosts || (v.ghosts = []), way = v.sweep || (v.sweep = []);
    list.length = 0; way.length = 0;
    if (v.L < 8 && !(v.nudge > now)) return;
    const far = Math.min(24, 6 + v.v * 1.4 + v.v * v.v / 3.8), parts = v.kind === 'bus_artic' ? [[0, JOINT], [JOINT, v.L]] : [[0, v.L]];
    for (let d = 0.5; d <= far && v.S + d < v.len; d += d < 1.5 ? 0.5 : 1.5) {
      const bent = sag(v, v.S + d) >= 0.1;
      if (d % (v.L < 3.2 ? 1.5 : 3) && !(bent && d < 9)) continue;         // in a bend, and close by, the tail needs a closer look; no gaps for a short one
      for (const [a, b] of parts) {
        const g = stiff(v, v.S + d, v.lat, a, b, { v, d });
        g.l = (b - a) / 2; g.w = v.W / 2;
        way.push(g);
        if (!v.halt || v.halt.done - now < 3) { wide.put(g, g.x + g.tx * 2.6, g.y + g.ty * 2.6); wide.put(g, g.x - g.tx * 2.6, g.y - g.ty * 2.6); }
        if (!bent) continue;
        list.push(g);
        sweeps.put(g, g.x + g.tx * 2.6, g.y + g.ty * 2.6); sweeps.put(g, g.x - g.tx * 2.6, g.y - g.ty * 2.6);
      }
    }
  }

  // ---- leaving a driveway: backwards onto the lane ------------------------------------------------------------------------
  function wayOut(d, lane, long) {
    const L = lanes[lane], near = laneOfDrive(d, lane);
    const sb = near.s - (near.right ? 4.6 : 5.6);
    if (sb < 1.4 || near.s > L.len - 0.5) return null;
    const pts = [], e = d.line.at(d.line.len, 0, {});
    pts.push([e.x + e.tx * long / 2, e.y + e.ty * long / 2, e.z]);
    for (let i = d.line.n - 1; i >= 0; i--) if (d.line.s[i] < d.line.len - 0.1 && d.line.s[i] > 0.6) pts.push([d.line.x[i], d.line.y[i], d.line.z[i]]);
    const q = d.line.at(Math.min(0.6, d.line.len / 2), 0, {}), t = L.line.at(sb, 0, {}), u = L.line.at(Math.max(0, sb - 1.3), 0, {});
    const c = bend({ x: q.x, y: q.y, z: q.z, tx: -q.tx, ty: -q.ty }, { x: t.x, y: t.y, z: t.z, tx: -t.tx, ty: -t.ty }, 0.55);
    for (let i = 0; i < c.n; i++) pts.push([c.x[i], c.y[i], c.z[i]]);
    pts.push([u.x, u.y, u.z]);
    return { line: lineOf(pts), rear: Math.max(0, sb - 1.3), s: near.s, right: near.right, lane: L };
  }

  function backOut(v, d, ids, end, onto, into) {
    const out = wayOut(d, ids[0], v.L);
    if (!out) return false;
    v.state = 'back'; v.out = out; v.r = v.r0 = v.L; v.v = 0; v.next = { ids, end, onto, into }; v.path = []; v.S = v.S0 = 0; v.k = 0; v.drive = d;
    all.push(v);
    return true;
  }

  /** Would the sides of a vehicle that turns in or out sweep over somebody who stands beside it, when its middle comes to x, y? */
  function brushes(v, x, y, z, tx, ty, m = 0.25) {
    const me = v.box;
    let hit = null;
    if (!me || Math.abs(tx * me.ty - ty * me.tx) < 0.02) return hit;
    const inside = (w, bx, by, ux, uy) => Math.min(v.L / 2 + m - Math.abs((w.x - bx) * ux + (w.y - by) * uy), v.W / 2 + m - Math.abs((w.x - bx) * uy - (w.y - by) * ux));
    people.near(x, y, v.L / 2 + 1, found);
    for (const w of found) if (!w.gone && Math.abs(w.z - z) < 2.5) { const deep = inside(w, x, y, tx, ty); if (deep > 0 && deep > inside(w, me.x, me.y, me.tx, me.ty)) { w.car = now; hit = w; } }
    return hit;
  }
  /** Where the body is when the rear of a vehicle that backs out is at r on its line. */
  function backAt(v, r) {
    const l = v.out.line;
    l.at(r, 0, P1); l.at(Math.max(0, r - v.L), 0, P2);
    const n = Math.hypot(P2.x - P1.x, P2.y - P1.y) || 1;
    return { x: (P1.x + P2.x) / 2, y: (P1.y + P2.y) / 2, z: P1.z, tx: (P2.x - P1.x) / n, ty: (P2.y - P1.y) / n };
  }

  function stepBack(v, dt) {
    const o = v.out, L = o.lane;
    let cap = 1.7;
    const door = Math.max(v.L, v.drive.line.len + v.L / 2 - 1.6);       // so far it is not yet on the street
    if (v.home) {                      // it did not work: back to the house, later again
      const B = v.box;
      people.near(B.x, B.y, v.L / 2 + 2.5, found);
      let near = found.find((w) => { const dx = w.x - B.x, dy = w.y - B.y, f = dx * B.tx + dy * B.ty; if (w.gone || f < -v.L / 2 - 0.3 || f > v.L / 2 + 1.6 || Math.abs(dx * B.ty - dy * B.tx) > v.W / 2 + (f > v.L / 2 - 0.3 ? 0.6 : 0.02)) return false; w.car = now; return true; });
      for (const d of [0.5, 1.1]) if (!near && v.r - d > door - 0.3) { const q = backAt(v, Math.max(door, v.r - d)); near = brushes(v, q.x, q.y, q.z, q.tx, q.ty); }
      v.lull = near ? (v.lull || 0) + dt : 0;
      if (v.lull > 1.5) { near.shy = v; near.shyAt = now; }            // both wait for each other: a step away from the car
      const to = v.inside ? v.L : door, m = near ? 0 : Math.max(0, Math.min(1.1 * dt, v.r - to));
      v.r0 = v.r; v.r -= m; v.v = m / dt; v.still = 0; v.blinker = 'hazard';
      if (v.r <= to + 0.01) { v.home = v.inside = false; v.v = 0; v.later = now + 15; unblock(v); }
      return;
    }
    if (!v.blocks && !(v.later > now)) {                   // wait beside the house until the street is free
      const s0 = o.rear - 1.0, s1 = o.s + 3, f = L.other;
      let ok = true;
      const quiet = (Q, a, b) => {
        for (const c of Q.cars) { const g = c.S - where(c, Q); if (g > a - 4 - c.v * 7.5 && g - c.L < b + 2) ok = false; }
        for (const b2 of Q.blocks) if (b2.s1 > a - 2 && b2.s0 < b + 2) ok = false;
        if (a < 34) for (const t of Q.back) if (turns[t].held.length) ok = false;
      };
      quiet(L, s0, s1);
      if (f) quiet(f, across(L, f, s1) - 1, across(L, f, s0) + 1);
      for (const h of L.cross) if (h.s > s0 - 0.5 && h.s < s1 + 0.5 && h.cross.on.length) ok = false;
      if (ok) { v.blocks = [block(L, Math.max(0, s0), s1, v)]; if (f) v.blocks.push(block(f, Math.max(0, across(L, f, s1) - 1), across(L, f, s0) + 1, v)); }
    }
    const stopAt = v.blocks ? 1e9 : v.later > now ? Math.min(v.r, door) : door;
    cap = Math.min(cap, stopSpeed(stopAt - v.r, 1.0), Math.sqrt(0.25 + 2 * 0.9 * Math.max(0, o.line.len - v.r)));
    for (let d = 0.4; d < 3.4; d += 1) {
      if (v.r + d > o.line.len + 1) break;
      o.line.at(Math.min(o.line.len, v.r + d), 0, P1);
      people.near(P1.x, P1.y, 1.5, found);
      for (const w of found) if (!w.gone && Math.hypot(w.x - P1.x, w.y - P1.y) < 1.45) { cap = 0; w.car = now; }
    }
    let who = null;
    for (let d = 0.6; d < 2; d += 0.6) {                               // nor into a car that is there
      const { x, y, z, tx, ty } = backAt(v, Math.min(o.line.len, v.r + d)), me = v.box;
      hull.near(x, y, v.L / 2 + REACH, found);
      for (const q of found) if (q.v !== v && Math.abs(q.z - z) < 2.5 && touch(x, y, tx, ty, v.L / 2, v.W / 2, q, 0.1) && !(me && depth(x, y, tx, ty, v.L / 2, v.W / 2, q) < depth(me.x, me.y, me.tx, me.ty, me.l, me.w, q) + 0.01)) { cap = 0; who = q.v; }
      const w = brushes(v, x, y, z, tx, ty);
      if (w) { cap = 0; if (v.still > 1.5) { w.shy = v; w.shyAt = now; } if (v.still > 9) v.home = true; }
    }
    if (v.still > 8 && who && who.state === 'drive') rescue.makeRoom(who, 4.2);
    if (v.still > 25) v.home = true;
    v.still = v.v < 0.1 && v.blocks ? v.still + dt : 0;
    v.v = cap < v.v ? Math.max(cap, v.v - 4 * dt) : Math.min(cap, v.v + 0.8 * dt);
    if (cap === 0) v.v = 0;
    v.r0 = v.r; v.r = Math.min(o.line.len, v.r + v.v * dt);
    v.blinker = 'hazard';
    if (v.r >= o.line.len - 0.02) {
      const path = v.next.into ? chainInto(v.next.ids, 0, v.next.into, v.L) : chain(v.next.ids, 0, v.next.onto === undefined ? -1 : v.next.onto);
      const A = {}, B = {};
      pose(v, 1, A);
      all.splice(all.indexOf(v), 1);
      if (v.drive) { v.drive.car = null; v.drive.taken = false; v.drive = null; }
      unblock(v);
      enter(v, path, o.rear + v.L, v.next.end);
      v.v = 0; v.out = null; v.blinker = 'none';
      pose(v, 1, B);
      v.shift = { x: A.x - B.x, y: A.y - B.y, h: angle(A.tx, A.ty, B.tx, B.ty), at: v.S };
    }
  }
  const angle = (ax, ay, bx, by) => Math.atan2(bx * ay - by * ax, ax * bx + ay * by);

  // ---- one step -------------------------------------------------------------------------------------------------------------
  function register() {
    for (const L of lanes) if (L.cars.length) L.cars.length = 0;
    for (const T of turns) if (T.cars.length) T.cars.length = 0;
    hull.clear();
    for (const v of all) {
      if (v.state === 'drive') {
        for (let i = v.k; i >= 0 && v.path[i].b > v.S - v.L - tail(v, i); i--) { const p = v.path[i], c = p.obj.cars;
          if (c) c.push(v);
          if (p.obj.cross) for (const h of p.obj.cross) { const d = p.o + h.s - h.stop - v.S; if (d <= -0.7 && d > -v.L - h.stop - 1.1) h.cross.near.push({ v, d, h }); }
        }
      }
      body(v);
    }
  }

  const bigAt = new Map();             // junction -> the long vehicle that comes first there
  const JOINT = 10.4;                  // where the long bus bends, metres behind its front

  function body(v) {
    const q = v.box || (v.box = { v });
    pose(v, 1, q);
    q.l = v.L / 2; q.w = v.W / 2;
    if (v.kind === 'bus_artic') {
      const a = v.box2 || (v.box2 = [{ v }, { v }]);
      part(v, 1, 0, JOINT, a[0]); part(v, 1, JOINT, v.L, a[1]);
      a[0].l = JOINT / 2; a[1].l = (v.L - JOINT) / 2; a[0].w = a[1].w = v.W / 2;
      for (const p of a) { hull.put(p, p.x + p.tx * 2.6, p.y + p.ty * 2.6); hull.put(p, p.x - p.tx * 2.6, p.y - p.ty * 2.6); }
    } else if (v.L > 8) { hull.put(q, q.x + q.tx * v.L * 0.3, q.y + q.ty * v.L * 0.3); hull.put(q, q.x - q.tx * v.L * 0.3, q.y - q.ty * v.L * 0.3); } else hull.put(q, q.x, q.y);
  }

  const rescue = createRescue({ all, lanes, turns, people, hull, REACH, JOINT, where, stiff, depth, route, chain, block, bodyBeside });

  function step(dt, t) {
    now = t;
    for (const c of net.crossings) c.near.length = 0;
    register();
    rescue.look(now);
    sweeps.clear(); wide.clear();
    for (const [n, v] of bigAt) if (v.state !== 'drive' || v.bigNode !== n || v.S > v.bigEnd || v.still > 40) bigAt.delete(n);
    for (const v of all) if (v.state === 'drive' && (v.L > 8 || v.ghosts)) plan(v);
    for (let i = 0; i < all.length; i++) {
      const v = all[i];
      if (v.state !== 'drive') continue;
      v.latWish = side(v, v.path[v.k].type === 'lane' ? v.path[v.k].obj : { road: { hw: 0, off: 0 } });
      const before = v.passing;
      if (before && !beside(v, before)) v.passing = null;
      if (v.passing && v.latHold !== undefined && alongside(v, v.passing)) v.latWish = Math.min(v.latWish, v.latHold);
      v.cap = limitFor(v);
      v.latHold = v.passing ? v.latWish : undefined;
    }
    for (let i = all.length - 1; i >= 0; i--) {
      const v = all[i];
      if (v.state === 'back') { stepBack(v, dt); continue; }
      if (v.reverse) { rescue.goBack(v, dt); continue; }
      const up = v.kind.startsWith('bus') || v.kind === 'truck' ? 1.0 : v.kind === 'bike' ? 0.7 : 1.7, was = v.v;
      if (v.cap < v.v) v.v = Math.max(v.cap, v.v - Math.min(HARD, Math.max(2.1, v.need * 1.1)) * dt); else v.v = Math.min(v.cap, v.v + up * dt);
      if (v.v < 0.05 && v.cap < 0.12) v.v = 0;
      v.a = (v.v - was) / dt;
      v.S0 = v.S; v.S += v.v * dt;
      v.lat0 = v.lat;
      const dl = v.latWish - v.lat, most = dt * Math.min(1.3, 0.25 + v.v * 0.35);
      if (v.v > 0.2 && Math.abs(dl) > 0.004) { const m = Math.max(-most, Math.min(most, dl)); if (Math.abs(dl) < 0.03 || !(somebodyBeside(v, Math.sign(dl)) || bodyBeside(v, Math.sign(dl) * 0.18))) v.lat += m; }
      v.still = v.v < 0.3 ? v.still + dt : 0;
      while (v.k < v.path.length - 1 && v.S >= v.path[v.k].b) { v.k++; }
      release(v);
      if (v.still > 8 && v.grants.length && v.path[v.k].type === 'lane') for (let j = v.grants.length - 1; j >= 0; j--) {      // it cannot go: let others
        const T = v.grants[j]; if (where(v, T) === where(v, T) && where(v, T) < v.S - v.L) continue;
        T.held.splice(T.held.indexOf(v), 1); v.grants.splice(j, 1);
      }
      const ahead = v.path[v.k + 1], cur = v.path[v.k];
      const T = cur.type === 'turn' ? cur.obj : ahead && ahead.type === 'turn' && ahead.a - v.S < 28 ? ahead.obj : null;
      v.blinker = v.halt ? 'right' : T ? (T.angle > 0.45 ? 'left' : T.angle < -0.45 ? 'right' : 'none') : ahead && ahead.type === 'drive' && ahead.a - v.S < 25 ? (ahead.right ? 'right' : 'left') : v.lat < -0.8 ? 'left' : 'none';
      v.alpha = v.end && v.end.type === 'gate' ? Math.max(0, Math.min(1, (v.len - v.S + v.L * 0.5) / 7)) : 1;
      if (v.fadeIn > 0) { v.alpha = Math.min(v.alpha, Math.max(0, Math.min(1, (v.S - v.fadeIn + 7) / 7))); if (v.S > v.fadeIn) v.fadeIn = 0; }
      if (v.end && v.end.type === 'gate' && v.S >= v.len + v.L * 0.5 - 0.1) { drop(v, i); if (v.left) v.left(); }
      else if (v.end && v.end.type === 'drive' && v.S >= v.len - 0.25 && v.v < 0.3) { drop(v, i); if (v.end.park) v.end.park(v); }
      else if (v.end && v.end.type === 'stop' && v.S >= v.len - 0.3) { drop(v, i); if (v.end.done) v.end.done(v); }
    }
  }

  /** Is there a person beside the vehicle, within an arm's length, on this side (1 right, -1 left)? */
  function somebodyBeside(v, side) {
    for (const q of v.box2 || [v.box]) {
      people.near(q.x, q.y, q.l + 0.6, found);
      for (let i = 0; i < found.length; i++) {
        const dx = found[i].x - q.x, dy = found[i].y - q.y, a = (dx * q.ty - dy * q.tx) * side;
        if (Math.abs(dx * q.tx + dy * q.ty) < q.l + 0.6 && a > 0 && a < q.w + 0.55 && Math.abs(found[i].z - q.z) < 2.5) return true;
      }
    }
    return false;
  }

  /** Would a small step to the side touch another body? */
  function bodyBeside(v, m) {
    for (const q of v.box2 || [v.box]) {
      const x = q.x + q.ty * m, y = q.y - q.tx * m;
      hull.near(x, y, q.l + REACH, found);
      for (let i = 0; i < found.length; i++) {
        const b = found[i];
        if (b.v !== v && Math.abs(b.z - q.z) < 2.5 && touch(x, y, q.tx, q.ty, q.l, q.w, b, 0.1) && !touch(q.x, q.y, q.tx, q.ty, q.l, q.w, b, -0.25)) return true;
      }
    }
    return false;
  }

  function beside(v, w) {
    const x = w.box ? w.box.x : w.x, y = w.box ? w.box.y : w.y, q = v.box;
    if (w.gone || !q) return false;
    const dx = x - q.x, dy = y - q.y, f = dx * q.tx + dy * q.ty;
    return f > -v.L / 2 - (w.L || 0) / 2 - 0.8 && f < 40 && Math.abs(dx * q.ty - dy * q.tx) < 8;
  }

  function alongside(v, w) {
    const x = w.box ? w.box.x : w.x, y = w.box ? w.box.y : w.y, q = v.box, f = (x - q.x) * q.tx + (y - q.y) * q.ty;
    return f < v.L / 2 + (w.L || 0) / 2 + 0.6 && f > -v.L / 2 - (w.L || 0) / 2 - 0.8;
  }

  function release(v) {
    for (let i = v.grants.length - 1; i >= 0; i--) {
      const T = v.grants[i], o = where(v, T);
      if (o === o ? v.S - v.L - o > T.len : !v.path.some((p, j) => j >= v.k && p.obj === T)) { const j = T.held.indexOf(v); if (j >= 0) T.held.splice(j, 1); v.grants.splice(i, 1); }
    }
    if (v.blocks && v.path[v.k].type === 'drive' && v.S - v.path[v.k].a > v.path[v.k].line.len * 0.5 + 1 && offLane(v)) unblock(v);
  }

  function drop(v, i = all.indexOf(v)) {
    if (i >= 0) all.splice(i, 1);
    for (const T of v.grants) { const j = T.held.indexOf(v); if (j >= 0) T.held.splice(j, 1); }
    v.grants.length = 0; v.state = 'gone';
    unblock(v);
  }

  /** Middle and direction of a vehicle, `w` of the way from the last step to this one. */
  function pose(v, w, out) {
    if (v.state === 'back') {
      const r = v.r0 + (v.r - v.r0) * w, l = v.out.line;
      l.at(r, 0, P1); l.at(Math.max(0, r - v.L), 0, P2);               // P1 rear, P2 front
      const tx = P2.x - P1.x, ty = P2.y - P1.y, n = Math.hypot(tx, ty) || 1;
      out.x = (P1.x + P2.x) / 2; out.y = (P1.y + P2.y) / 2; out.z = (P1.z + P2.z) / 2; out.tx = tx / n; out.ty = ty / n; out.tz = (P2.z - P1.z) / n;
    } else part(v, w, 0, v.L, out);
    if (v.shift && v.state === 'drive') {
      const f = 1 - (v.S - v.shift.at) / 5;
      if (f <= 0) v.shift = null; else {
        const e = f * f * (3 - 2 * f), h = v.shift.h * e, c = Math.cos(h), s = Math.sin(h);
        const { tx, ty } = out;
        out.x += v.shift.x * e; out.y += v.shift.y * e; out.tx = tx * c - ty * s; out.ty = tx * s + ty * c;
      }
    }
    return out;
  }

  /** One stiff body on the chain, from `a` to `b` metres behind a front at S. Half of what it would cut off a bend is made up by driving further out. */
  function stiff(v, S, lat, a, b, out) {
    spot(v, S - a, lat, P2); const fx = P2.x, fy = P2.y, fz = P2.z;
    spot(v, S - b, lat, P2);
    let tx = fx - P2.x, ty = fy - P2.y; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    out.x = (fx + P2.x) / 2; out.y = (fy + P2.y) / 2; out.z = (fz + P2.z) / 2; out.tx = tx; out.ty = ty; out.tz = (fz - P2.z) / l;
    if (b - a > 5) {
      spot(v, S - (a + b) / 2, lat, P2);
      const off = ((P2.x - out.x) * ty - (P2.y - out.y) * tx) * 0.5;
      out.x += ty * off; out.y -= tx * off;
    }
    return out;
  }

  /** One of the stiff parts of a vehicle, `w` of the way from the last step to this one. */
  const part = (v, w, a, b, out) => stiff(v, v.S0 + (v.S - v.S0) * w, v.lat0 + (v.lat - v.lat0) * w, a, b, out);

  /** A place on the chain; before its start and after its end it goes on straight. */
  function spot(v, S, lat, out) {
    let k = v.k;
    const path = v.path;
    while (k > 0 && S < path[k].a) k--;
    while (k < path.length - 1 && S > path[k].b) k++;
    const p = path[k], s = S - p.o;
    const l = p.type === 'drive' ? lat * Math.max(0, 1 - (S - p.a) / 3) : lat;
    p.line.at(s, l, out);
    const over = s < 0 ? s : s > p.line.len ? s - p.line.len : 0;
    if (over) { out.x += out.tx * over; out.y += out.ty * over; }
    return out;
  }

  return {
    all, rescue, parked, people, hull, wide, make, enter, chain, chainInto, route, free, where, drop, occupy, step, pose, part, JOINT, spot, driveIn, laneOfDrive, backOut, register, body,
    touch, setGrip(g) { grip = g; }, get now() { return now; },
  };
}
