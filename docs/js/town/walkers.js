/**
 * Everybody on foot. People walk along the drawn pavements, paths, stairs and crossings from one real place to another. Before a
 * crossing they look: they step onto the street only when everything that comes can still stop, and then the street is theirs.
 */
import { WAY, roomAt } from './net.js?v=33.14';
import { Patch, REACH } from './roads.js?v=33.14';

const FACTOR = [1, 1.25, 1, 1.15, 1.5, 1, 1, 1, 1.5, 1.3, 1.2];
const PACE = [1, 1, 1, 0.55, 0.95, 1.08, 1.05, 1.15, 0.8, 0.9, 1];
const ROOM = [0.34, 0, 0.36, 0.25, 0.5, 0.75, 0.3, 0.2, 0, 0.1, 0];           // how far from the middle of the way one may walk

export function createWalkers(net, roads, rnd) {
  const { ways, links, points } = net;
  const all = [];
  const near = [], bodies = [];
  const before = new Patch(5);         // where everybody was a step ago
  let seq = 0, count = 0;
  let now = 0, tick = 0.1;

  // ---- finding the way ----------------------------------------------------------------------------------------------------
  const price = ways.map((w) => w.len * (w.kind === WAY.EDGE && w.rank >= 5 ? 2.4 : FACTOR[w.kind]) + (w.kind === WAY.ZEBRA ? 4 : w.kind === WAY.MOUTH ? 2 : w.kind === WAY.CROSS ? 14 + (w.cross && w.cross.rank >= 5 ? 45 : 0) : 0));
  const N = points.n;
  const cost = new Float64Array(N), came = new Int32Array(N), seen = new Int32Array(N);
  let round = 0;
  let hk = new Float64Array(1024), hv = new Int32Array(1024), hn = 0;
  const push = (k, v) => {
    if (hn === hk.length) { const a = new Float64Array(hn * 2), b = new Int32Array(hn * 2); a.set(hk); b.set(hv); hk = a; hv = b; }
    let i = hn++;
    while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; }
    hk[i] = k; hv[i] = v;
  };
  const pop = () => {
    const top = hv[0], k = hk[--hn], v = hv[hn];
    let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= hn) break; if (c + 1 < hn && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; }
    hk[i] = k; hv[i] = v;
    return top;
  };

  /** Search from b; with a >= 0 it stops there. came[n] is the way that leads from n towards b. */
  function search(b, a) {
    round++; hn = 0;
    cost[b] = 0; came[b] = -1; seen[b] = round;
    push(0, b);
    const ax = a >= 0 ? points.x[a] : 0, ay = a >= 0 ? points.y[a] : 0;
    const guess = (n) => (a >= 0 ? Math.hypot(points.x[n] - ax, points.y[n] - ay) : 0);
    const done = search.done || (search.done = new Int32Array(N));
    while (hn) {
      const n = pop();
      if (done[n] === round) continue;
      done[n] = round;
      if (n === a) return true;
      const L = links[n];
      for (let i = 0; i < L.length; i++) {
        const w = ways[L[i]], m = w.a === n ? w.b : w.a, c = cost[n] + price[w.id];
        if (seen[m] !== round || c < cost[m]) { seen[m] = round; cost[m] = c; came[m] = w.id; push(c + guess(m), m); }
      }
    }
    return a < 0 || seen[a] === round;
  }

  const trees = new Map();
  function tree(b) {
    let t = trees.get(b);
    if (!t) {
      search(b, -1);
      t = new Int32Array(N);
      for (let i = 0; i < N; i++) t[i] = seen[i] === round ? came[i] : -2;
      if (trees.size > 180) trees.delete(trees.keys().next().value);
      trees.set(b, t);
    }
    return t;
  }

  /** Ways from a to b as [way, against its direction] pairs; `often` keeps the answers for busy places. */
  function route(a, b, often = false) {
    if (a === b) return [];
    let next = came;
    if (!often && !trees.has(b) && trees.has(a)) {                       // the way back from a busy place
      const back = route(b, a, true);
      return back ? back.reverse().map((p) => ({ way: p.way, rev: !p.rev })) : null;
    }
    if (often || trees.has(b)) { next = tree(b); if (next[a] === -2) return null; } else if (!search(b, a)) return null;
    const out = [];
    for (let n = a, k = 0; n !== b && k < 4000; k++) { const w = ways[next[n]]; const rev = w.a !== n; out.push({ way: w, rev }); n = rev ? w.a : w.b; }
    return out;
  }

  /** Metres on foot from a to the busy place b. */
  function far(a, b) {
    if (a === b) return 0;
    const t = tree(b), m = t.far || (t.far = new Float32Array(N).fill(-1)), list = [];
    let n = a;
    m[b] = 0;
    while (m[n] < 0 && list.length < 4000) { if (t[n] < 0) return 1e9; list.push(n); const w = ways[t[n]]; n = w.a !== n ? w.a : w.b; }
    let l = m[n];
    for (let i = list.length - 1; i >= 0; i--) m[list[i]] = l += ways[t[list[i]]].len;
    return l;
  }

  const lengthOf = (r) => { let l = 0; for (const p of r) l += p.way.len; return l; };

  // ---- people -----------------------------------------------------------------------------------------------------------------
  /** look: colours and role for drawing; plan: what to do at the end (called with the person). */
  function add(look, o = {}) {
    const w = {
      id: o.id || `walk:${++seq}`, nr: ++count, look, route: null, i: 0, q: 0, v: 0, pace: o.pace || 1.22 + 0.3 * rnd(), side: o.side === undefined ? 0.35 + 0.65 * rnd() : o.side, lat: 0,
      x: 0, y: 0, z: 0, x0: 0, y0: 0, z0: 0, tx: 1, ty: 0, tx0: 1, ty0: 0, state: 'walk', on: null, dir: 1, qs: 0, car: -9, tight: -9, aside: -9, fled: -9, flee: 0, wait: 0, blocked: 0, pinned: 0, forced: -9, came: -9, atHalt: -9, letGo: -9, hitAt: -9, kept: 0, keptAt: -9, shy: null, shyAt: -9, onRoad: false, gone: false, hidden: false,
      walked: 0, end: null, until: 0, pose: 'stand', fresh: true, alpha: 1, alpha0: 1, goal: 1, trip: null, legs: 0,
    };
    all.push(w);
    return w;
  }

  /** `at`: that many metres of the path are behind them; `short`: the last way only as far as that. */
  function walk(w, path, end, at = 0, short = Infinity) {
    leave(w);
    w.short = short; w.route = path; w.i = 0; w.q = 0; w.left = lengthOf(path) - at - (path.length ? Math.max(0, path[path.length - 1].way.len - short) : 0); w.end = end || null; w.state = 'walk'; w.wait = 0; w.blocked = 0; w.goal = 1;
    while (at > 0 && w.i < path.length) { const l = path[w.i].way.len; if (at < l) { w.q = at; at = 0; } else { at -= l; w.i++; } }
    if (w.i >= path.length) { w.i = Math.max(0, path.length - 1); w.q = path.length ? path[w.i].way.len : 0; }
    // nobody appears in the middle of a street: go on to its other side
    while (w.fresh && w.i < path.length - 1 && path[w.i].way.cross) { w.i++; w.q = 0; }
    if (w.fresh && path.length) {
      const p = path[w.i];
      if (w.q === 0 && p.way.kind !== WAY.EDGE && p.way.kind !== WAY.PAVE) for (const id of links[p.rev ? p.way.b : p.way.a]) {      // the house is right at a street: out of its door, not onto the street
        const e = ways[id];
        if (e.kind === WAY.EDGE) w.q = Math.max(w.q, Math.min(p.way.len * 0.6, roomAt(e, e.a === (p.rev ? p.way.b : p.way.a) ? 0 : e.len) + 0.4));
      }
      if (p.way.kind === WAY.EDGE) w.lat = roomAt(p.way, p.rev ? p.way.len - w.q : w.q) * (p.rev ? -1 : 1);      // out of a door beside a street: at the wall, not at the wheels
      place(w, 1); settle(w);
    }
    return w;
  }

  /** Stand, sit or lie at a place until a time. */
  /** Nobody stands in somebody else: if the place is taken, the next free one along the ways around it. */
  function apart(w) {
    const x = w.gx, y = w.gy;
    let n = 0;
    for (const o of all) if (o !== w && o.state === 'stay' && !o.gone && Math.abs(o.gx - x) < 7 && Math.abs(o.gy - y) < 7 && Math.abs(o.gz - w.gz) < 2) near[n++] = o;
    near.length = n;
    const held = (px, py) => { for (let i = 0; i < n; i++) if (Math.hypot(near[i].gx - px, near[i].gy - py) < 0.52) return true; return false; };
    if (!n || !held(x, y)) return;
    const others = near.slice(0, n);
    let bd = 6.5, bx = x, by = y;
    const looked = new Set();
    for (const id of links[w.node] || []) for (const id2 of [id, ...links[ways[id].a], ...links[ways[id].b]]) {
      const W = ways[id2];
      if (looked.has(id2) || W.cross || W.kind === WAY.STEPS || W.kind === WAY.TUNNEL) continue;
      looked.add(id2);
      const beside = W.kind === WAY.EDGE || W.kind === WAY.PAVE;
      for (let s = 0.4; s < Math.min(W.len, 40); s += 0.6) {
        const most = beside ? roomAt(W, s) : ROOM[W.kind];
        for (const l of beside ? [Math.min(most, 1.1), Math.min(most, 0.5)] : [-most, most]) {
          W.line.at(s, l, P);
          const d = Math.hypot(P.x - x, P.y - y);
          if (d >= bd || others.some((o) => Math.hypot(o.gx - P.x, o.gy - P.y) < 0.52) || insideOf(P.x, P.y, w.gz, 0.3)) continue;
          bd = d; bx = P.x; by = P.y;
        }
      }
    }
    w.gx = bx; w.gy = by;
  }

  /** Stands or sits at a place; `close`: exactly there, as at the door of a bus. */
  function stay(w, x, y, z, look, pose, until, end, close = false) {
    leave(w);
    w.state = 'stay'; w.pose = pose; w.until = until; w.end = end || null; w.v = 0; w.route = null; w.onRoad = false; w.hidden = false; w.goal = 1;
    w.gx = x; w.gy = y; w.gz = z; w.rush = 0;
    if (pose === 'stand' && !close && until - now > 4) apart(w);
    w.gtx = look === null ? w.tx : Math.cos(look); w.gty = look === null ? w.ty : Math.sin(look);
    if (w.fresh) { w.x = x; w.y = y; w.z = z; w.tx = w.gtx; w.ty = w.gty; settle(w); }
    return w;
  }

  function settle(w) { w.x0 = w.x; w.y0 = w.y; w.z0 = w.z; w.tx0 = w.tx; w.ty0 = w.ty; w.fresh = false; }

  function leave(w) {
    if (w.on) { const i = w.on.on.indexOf(w); if (i >= 0) w.on.on.splice(i, 1); w.on = null; }
    if (w.next) { const i = w.next.on.indexOf(w); if (i >= 0) w.next.on.splice(i, 1); w.next = null; }
    w.onRoad = false;
  }

  function remove(w) {
    leave(w); w.gone = true;
    const i = all.indexOf(w);
    if (i >= 0) all.splice(i, 1);
  }

  const O = {}, P = {};
  /** Straight to a place close by. */
  function step1(w, p, off, dt) {
    const m = Math.min(off, w.pace * dt), fx = (p.x - w.x) / off, fy = (p.y - w.y) / off, c = insideOf(w.x + fx * 0.5, w.y + fy * 0.5, w.z, 0.14);
    if (c && c.v !== w.friend && !insideOf(w.x, w.y, w.z, 0) && (w.blocked += dt) < 40) { w.v = 0; if (now - w.tight < 1.2) w.aside = now; return; }
    w.v = w.pace; w.walked += m;
    w.x += (p.x - w.x) / off * m; w.y += (p.y - w.y) / off * m; w.z += (p.z - w.z) * m / off;
    w.tx += ((p.x - w.x) / off - w.tx) * 0.3; w.ty += ((p.y - w.y) / off - w.ty) * 0.3;
    const l = Math.hypot(w.tx, w.ty) || 1; w.tx /= l; w.ty /= l;
  }
  /** Where the way of w is at this moment. */
  function aim(out, w) { const p = w.route[w.i]; p.way.line.at(p.rev ? p.way.len - w.q : w.q, p.rev ? -w.lat : w.lat, out); return out; }
  /** In the middle of a street, and a queue stands in the way for good: back to the kerb rather than through a car. */
  function turnBack(w) {
    if (!w.on) return false;
    w.retreat = now + 8; w.blocked = 0; w.kept = 0;
    return true;
  }
  /** Where the feet should be now; k = 1 jumps there, less than 1 goes there softly. */
  function place(w, k) {
    const p = w.route[w.i], W = p.way, s = p.rev ? W.len - w.q : w.q;
    W.line.at(s, p.rev ? -w.lat : w.lat, O);
    if (p.rev !== (w.back === true)) { O.tx = -O.tx; O.ty = -O.ty; }
    const far = Math.hypot(O.x - w.x, O.y - w.y) * k, most = (w.v * 1.5 + 1.6) * tick;
    if (k < 1 && far > most) k *= most / far;                           // nobody jumps
    let m = k;
    if (k < 1 && now - w.letGo < 0.05) m = 0;
    else if (k < 1 && !w.friend) {                                           // never into a vehicle that is there, wherever the way leads
      const c = into(w, w.x + (O.x - w.x) * k, w.y + (O.y - w.y) * k, now - w.tight < 2 ? 0.06 : 0);
      if (c) { if (c.v.halt) w.atHalt = now; if ((w.kept += tick) < (now - w.atHalt < 6 || c.v.still > 5 ? 90 : 20) || c.v.v > 0.05 || turnBack(w)) { m = 0; if (far > 0.45) w.keptAt = now; } } else w.kept = 0;
    }
    w.x += (O.x - w.x) * m; w.y += (O.y - w.y) * m; w.z += (O.z - w.z) * m;
    const h = k === 1 ? 1 : 0.3;
    w.tx += (O.tx - w.tx) * h; w.ty += (O.ty - w.ty) * h;
    const l = Math.hypot(w.tx, w.ty) || 1; w.tx /= l; w.ty /= l;
    w.hidden = W.kind === WAY.TUNNEL && w.q > 1.5 && W.len - w.q > 1.5;
  }

  /** Is a large vehicle there (2), or about to be (1)? `l` metres aside of the way, `dq` metres along the route. */
  function taken(w, dq, aside, m) {
    let i = w.i, q = w.q + dq;
    while (q < 0) { if (i === 0 || w.route[i - 1].way.cross) return -1; q += w.route[--i].way.len; }
    while (q > w.route[i].way.len) { q -= w.route[i].way.len; if (++i >= w.route.length || w.route[i].way.cross) return -1; }
    const p = w.route[i], W = p.way, s = p.rev ? W.len - q : q;
    W.line.at(s, aside ? (W.kind === WAY.EDGE || W.kind === WAY.PAVE ? roomAt(W, s) : 0) : p.rev ? -w.lat : w.lat, P);
    for (const grid of [roads.hull, roads.wide]) {
      grid.near(P.x, P.y, REACH, bodies);
      for (let j = 0; j < bodies.length; j++) {
        const b = bodies[j], dx = P.x - b.x, dy = P.y - b.y;
        if (b.v === w.friend || Math.abs(P.z - b.z) > 2.5 || (grid === roads.hull && b.v.L < 8 && !(b.v.nudge > now))) continue;
        if (Math.abs(dx * b.tx + dy * b.ty) < b.l + m && Math.abs(dx * b.ty - dy * b.tx) < b.w + m) return grid === roads.hull ? 2 : 1;
      }
    }
    return 0;
  }
  /** What to do about a large vehicle: 0 nothing, 1 step aside and go on, 2 stand aside, 3 hurry on to a wider place, 4 back to a wider place. */
  function giveRoom(w) {
    if (!roads.wide.near(w.x, w.y, 2.3 + REACH, bodies).length && !roads.hull.near(w.x, w.y, 2.3 + REACH, bodies).length) return 0;
    let any = false;
    for (let d = 0; d < 3 && !any; d += 0.75) any = taken(w, d, false, 0.3) > 0;
    if (!any && now - w.aside > 0.35) return 0;
    if (taken(w, 0, true, 0.08) <= 0 && !(w.blocked > 3 && any)) {
      for (let d = 0.6; d < 2; d += 0.6) if (taken(w, d, true, 0.08) > 0) return 2;
      return any ? 1 : 0;
    }
    const kept = now - w.fled < 4 ? w.flee : 0;                         // once decided, stay with it
    const to = (d) => { w.flee = d; w.fled = now; return d; };
    let free = w.blocked < 1.5, back = w.forced > now ? 9 : 0;                                         // nobody walks through a bus that stands there
    for (let d = 0.7; d < 20; d += 0.7) {
      if (back !== 1 && kept !== 3) { const b = taken(w, -d, true, 0.12); if (b === 0) return to(4); if (back === 0 && b === 2 && taken(w, -d, true, -0.12) === 2) back = 1; }
      const f = free ? taken(w, d, true, 0.12) : 9;
      if (f === 0 && kept !== 4) return to(3);
      if (f === 2 || f < 0) free = false;
    }
    return 2;
  }

  /** How far aside one has to go to get past a car that stands across the way: behind it, or undefined. */
  function wayRound(w, v) {
    const p = w.route[w.i], sign = p.rev ? -1 : 1, street = p.way.kind === WAY.EDGE || p.way.kind === WAY.PAVE;      // positive: away from the street
    const most = street ? roomAt(p.way, p.rev ? p.way.len - w.q : w.q) : 5.5;
    for (let k = 0; k < 20; k++) {
      const l = 0.3 * k <= most ? 0.3 * k : street && v.halt && v.L < 8 ? -0.3 * (k - Math.floor(most / 0.3)) : 9;      // on the street side only past something that is delivering
      if (l > 6 || l < -3.6) break;
      let ok = true;
      for (let f = 0; f < 3 && ok; f += 0.5) {
        const s = p.rev ? p.way.len - w.q - f : w.q + f;
        p.way.line.at(Math.max(0, Math.min(p.way.len, s)), l, P);
        if (insideOf(P.x, P.y, P.z, 0.2)) ok = false;
      }
      if (ok) return l * sign;
    }
    return undefined;
  }

  /** Where there is no way to go: a step to the side, out of the way of what comes. */
  function pushed(w, x0, y0, dt) {
    for (const grid of [roads.wide, roads.hull]) for (let j = 0, l = grid.near(w.x, w.y, REACH, bodies).length; j < l; j++) {
      const b = bodies[j], dx = w.x - b.x, dy = w.y - b.y, a = dx * b.ty - dy * b.tx;
      if (b.d > 10 || Math.abs(w.z - b.z) > 2.5 || Math.abs(dx * b.tx + dy * b.ty) > b.l + 0.15 || Math.abs(a) > b.w + 0.15) continue;
      const x = w.x + Math.sign(a) * b.ty * 0.8 * dt, y = w.y - Math.sign(a) * b.tx * 0.8 * dt;
      w.aside = now;
      if (Math.hypot(x - x0, y - y0) < (b.v.still > 30 ? 2.6 : 0.95)) { w.x = x; w.y = y; }
      return true;
    }
    return now - w.aside < 1;
  }

  /** May one step onto the street? Everything that comes must be able to stop, or be far enough away. */
  function canGo(c, w, rev, dt) {
    const right = c.kind !== WAY.CROSS || w.wait > 14;
    if (right) c.wants = now;
    for (let i = 0; i < c.near.length; i++) {
      const n = c.near[i], v = n.v, d = n.d - v.v * dt;
      if (v.state === 'gone') continue;
      if (d <= -0.4) return false;
      if (v.v < 0.3 && (d > 0.2 || (v.v < 0.05 && d > -0.35 && v.still > 1) || (v.of === w && v.still > 2))) continue;      // it stands, or it stands because of us
      const need = v.v * v.v / 4.0 + 0.45 * v.v + 1.2;
      if (d < need) return false;
      if (right) continue;
      const mine = ((rev ? c.way.len - n.h.sw : n.h.sw) + 1.6) / 1.4 + 1.2;
      if (d / Math.max(v.v, 2.5) < mine) return false;
    }
    if (w.wait < 12) for (let s = 0.4; s < c.way.len; s += 1.2) {        // nor where a long vehicle is about to swing
      c.way.line.at(s, 0, P2);
      roads.wide.near(P2.x, P2.y, REACH, near);
      for (const g of near) if (g.v.v > 0.2 && g.v !== w.friend && within(g, P2, 0.35)) return false;
    }
    roads.hull.near(c.way.line.x[0], c.way.line.y[0], c.way.len + 4, near);
    for (const q of near) if (q.v.state === 'back' && q.v.v > 0.1 && Math.hypot(q.x - w.x, q.y - w.y) < c.way.len + 3) return false;
    return true;
  }

  const P2 = {};
  const within = (q, p, m) => Math.abs((p.x - q.x) * q.tx + (p.y - q.y) * q.ty) < q.l + m && Math.abs((p.x - q.x) * q.ty - (p.y - q.y) * q.tx) < q.w + m && Math.abs(p.z - q.z) < 2.5;

  function insideOf(x, y, z, m) {
    roads.hull.near(x, y, REACH, near);
    for (let i = 0; i < near.length; i++) {
      const q = near[i], dx = x - q.x, dy = y - q.y;
      if (Math.abs(dx * q.tx + dy * q.ty) < q.l + m && Math.abs(dx * q.ty - dy * q.tx) < q.w + m && Math.abs(z - q.z) < 2.5) return q;
    }
    return null;
  }

  /** Into a vehicle, or, for somebody whom one touches already, deeper into it? Then it is returned. */
  function into(w, x, y, m) {
    const c = insideOf(x, y, w.z, m);
    if (!c) return null;
    const deep = (px, py) => Math.min(c.l - Math.abs((px - c.x) * c.tx + (py - c.y) * c.ty), c.w - Math.abs((px - c.x) * c.ty - (py - c.y) * c.tx));
    const is = deep(w.x, w.y);
    return is < 0.02 || deep(w.x + (x - w.x) * 0.3, w.y + (y - w.y) * 0.3) > is + 0.004 ? c : null;
  }

  function step(dt, t) {
    now = t; tick = dt;
    const soft = 1 - Math.exp(-dt * 6.5);
    for (let i = all.length - 1; i >= 0; i--) {
      const w = all[i];
      w.x0 = w.x; w.y0 = w.y; w.z0 = w.z; w.tx0 = w.tx; w.ty0 = w.ty; w.alpha0 = w.alpha;
      if (w.goal !== w.alpha) w.alpha = w.goal > w.alpha ? Math.min(w.goal, w.alpha + dt / 0.7) : Math.max(w.goal, w.alpha - dt / 0.5);
      if (w.state === 'fade') { if (w.alpha <= 0.02) { remove(w); if (w.end) w.end(w); } continue; }
      if (w.state === 'stay') {
        if (now - w.tight < 1.2 && !w.friend && pushed(w, w.gx, w.gy, dt)) { w.v = 0; continue; }
        const dx = w.gx - w.x, dy = w.gy - w.y, d = Math.hypot(dx, dy), u = w.rush || 0.9, m = Math.min(1, (u * dt) / Math.max(d, 1e-6));
        if (d > 0.02) { w.x += dx * m; w.y += dy * m; w.z += (w.gz - w.z) * m; w.walked += d * m; w.v = u * 0.67; } else w.v = 0;
        const gx = d > 0.35 ? dx / d : w.gtx, gy = d > 0.35 ? dy / d : w.gty;
        w.tx += (gx - w.tx) * 0.25; w.ty += (gy - w.ty) * 0.25; const l = Math.hypot(w.tx, w.ty) || 1; w.tx /= l; w.ty /= l;
        if (now >= w.until || (w.till && w.till(w))) { const e = w.end; w.end = null; w.till = null; if (e) e(w); else fade(w); }
        continue;
      }
      if (!w.route || !w.route.length) { const e = w.end; w.end = null; if (e) e(w); else fade(w); if (w.state === 'walk' && (!w.route || !w.route.length)) fade(w); continue; }
      const p = w.route[w.i], W = p.way, rest = W.len - w.q, nx = w.route[w.i + 1];
      // the way begins with a street to cross: to the kerb, and look
      if (W.cross && !w.on) {
        aim(P, w); const off = Math.hypot(P.x - w.x, P.y - w.y);
        if (off > 0.75) { step1(w, P, off, dt); continue; }
        if (!canGo(W.cross, w, p.rev, dt)) { w.v = 0; w.wait += dt; if (now - w.tight < 1.2) { pushed(w, P.x, P.y, dt); w.aside = now; } continue; }
        W.cross.on.push(w); w.on = W.cross; w.next = null; w.onRoad = true; w.wait = 0;
      }
      if (now - w.shyAt < 0.4 && !w.on && w.shy.box) {                 // a car manoeuvres right here and waits for us: a step away from it
        const b = w.shy.box, a = Math.sign((w.x - b.x) * b.ty - (w.y - b.y) * b.tx) || 1, x = w.x + a * b.ty * 0.8 * dt, y = w.y - a * b.tx * 0.8 * dt, c = insideOf(x, y, w.z, 0.1);
        aim(P, w); w.v = 0; w.aside = now;
        if (Math.hypot(x - P.x, y - P.y) < 1.8 && (!c || c.v === w.shy)) { w.x = x; w.y = y; w.walked += 0.8 * dt; }
        continue;
      }
      let go = w.pace * PACE[W.kind];
      if (w.mate) {                                                    // together: nobody runs ahead, and the first one waits for the last
        const L = w.mate;
        if (L.gone || L.state !== 'walk' || !L.route) w.mate = null;
        else { const d = w.left - L.left; if (d > 4) L.lag = now; if (Math.abs(d) < 60) go *= d > 1 ? Math.min(1.45, 1 + d * 0.12) : d < -2.5 ? 0.35 : d < 0.4 ? 0.8 : 1; }
      }
      if (w.lag && now - w.lag < 0.3 && !w.on) go *= 0.5;
      if (w.on && rest > 0.3) go = Math.max(go, 1.35);
      // before a street: look
      if (nx && nx.way.cross && !nx.way.cross.on.includes(w) && rest < 1.6) {
        if (canGo(nx.way.cross, w, nx.rev, dt)) {
          if (rest < 0.55) { nx.way.cross.on.push(w); w.next = nx.way.cross; w.dir = nx.rev ? -1 : 1; w.qs = nx.rev ? nx.way.len : 0; w.wait = 0; } else go = Math.min(go, 1.0);
        } else { go = rest < 0.45 ? 0 : Math.min(go, Math.max(0.25, rest - 0.3)); w.wait += dt; }
      }
      // others on the pavement
      let want = ROOM[W.kind] * w.side;
      before.near(w.x, w.y, 1.7, near);
      for (let j = 0; j < near.length; j++) {
        const o = near[j];
        if (o === w || o.gone || o.hidden !== w.hidden) continue;
        const dx = o.x0 - w.x, dy = o.y0 - w.y, f = dx * w.tx + dy * w.ty, a = dx * w.ty - dy * w.tx;
        const same = o.tx * w.tx + o.ty * w.ty;
        if (Math.abs(f) < 0.4 && Math.abs(a) < 0.3 && o.state === 'walk' && same > 0.3 && o.v > 0.3 && (f > 0.05 || (f > -0.05 && o.nr < w.nr))) go = Math.min(go, o.v * 0.7);      // in step in the same place: one falls behind
        if (f < 0.05 || f > 1.7 || Math.abs(a) > 0.62) continue;
        if (o.state === 'walk' && same > 0.3 && o.v > 0.3 && w.pace > o.pace + 0.7 && W.kind !== WAY.STEPS) { want += (a > 0 ? -0.6 : 0.6) * (p.rev ? -1 : 1); if (f < 0.7 && Math.abs(a) < 0.4) go = Math.max(o.v, go * 0.6); } else if (o.state === 'walk' && same > 0.3 && o.v > 0.3) { if (o.v < go && f < 1.1) go = Math.max(o.v * 0.96, 0.4); } else { want += a > 0 ? -0.45 : 0.45; if (f < 0.6 && !w.on) go *= 0.6; }
      }
      // on streets without a pavement: along the very edge, and aside when something comes
      const beside = W.kind === WAY.EDGE || W.kind === WAY.PAVE, most = beside ? roomAt(W, p.rev ? W.len - w.q : w.q) : 0;
      let back = false;
      if (W.kind === WAY.EDGE) {
        const out = Math.min(most, now - w.tight < 1.5 ? 1.2 : now - w.car < 1.2 ? 0.75 : 0.3);
        want = p.rev ? -out : out;
      } else if (W.kind === WAY.PAVE && now - w.tight < 1) want = Math.min(most, 0.7) * (p.rev ? -1 : 1);
      else want = Math.max(-ROOM[W.kind] - 0.12, Math.min(ROOM[W.kind] + 0.12, want));
      if (W.kind === WAY.PAVE && (p.rev ? -want : want) > most) want = p.rev ? -most : most;      // walls and hedges beside narrow pavements
      // a bus or a lorry that needs the edge of the street: step aside, wait where there is room, or go back to such a place
      if (!w.on && W.kind !== WAY.TUNNEL) {
        const d = w.give = giveRoom(w);
        if (d === 2) { if ((w.pinned += dt) > 12) { w.pinned = 0; w.forced = now + 10; } } else if (!d) w.pinned = 0;
        if (d === 2 && taken(w, 0, false, 0.03) > 0) { aim(P, w); pushed(w, P.x, P.y, dt); w.v = 0; w.tight = w.aside = now; continue; }
        if (d) { w.tight = now; want = p.rev ? -most : most; if (w.next && d !== 1) { const c = w.next.on, j = c.indexOf(w); if (j >= 0) c.splice(j, 1); w.next = null; }
          if (d === 2) { go = 0; w.aside = now; } else if (d === 3) go = Math.max(go, 1.9); else if (d === 4) { back = true; go = 1.5; } else w.aside = now; }
      }
      if (w.on && w.retreat > now) { back = true; go = 1.2; w.tight = now; }      // it waits for us and we for it: back to the kerb
      if (back && w.round !== undefined) { w.round = undefined; w.blocked = 0; }      // whoever goes back does so at the side, not out in the lane
      if (w.round !== undefined) { if (w.blocked > 0) want = w.round; else if (Math.abs(w.lat) < 0.8) w.round = undefined; }
      if (w.v < 0.3 && now - w.atHalt < 9 && !back && !w.on) {            // what stood here pulls away: let it go first
        roads.hull.near(w.x, w.y, REACH, near);
        for (const q of near) if (q.v.v > 0.05 && q.v !== w.friend && within(q, w, 0.9)) { go = 0; want = w.lat; w.letGo = now; break; }
      }
      const dl = want - w.lat, ml = (now - w.tight < 1.5 ? 1.1 : 0.7) * dt;
      if (Math.abs(dl) > 0.01) {                                       // aside, but not into a vehicle
        const m = Math.max(-ml, Math.min(ml, dl)), a = Math.sign(m) * 0.2;
        const c = insideOf(w.x + w.ty * a, w.y - w.tx * a, w.z, 0.12);
        if (!c || c.v === w.friend || insideOf(w.x, w.y, w.z, 0.02)) w.lat += m;
      }
      // never into a vehicle
      if (go > 0 && !back) {
        let hit = into(w, w.x + w.tx * 0.62, w.y + w.ty * 0.62, 0.16);
        if (!hit && w.v > 1.7) hit = into(w, w.x + w.tx * w.v * 0.65, w.y + w.ty * w.v * 0.65, 0.16);
        if (hit && hit.v !== w.friend) { w.blocked += dt; w.hitAt = now; if (hit.v.halt) w.atHalt = now; if (w.blocked < (now - w.atHalt < 6 || hit.v.still > 5 ? 90 : 25) || hit.v.v > 0.05 || turnBack(w)) go = 0; hit.v.held = now; if (w.on && w.blocked > 1.2 && hit.v.of === w && hit.v.still > 0.8) { w.retreat = now + 5; w.blocked = 0; } if (w.blocked > 2.5 && (w.round === undefined || w.blocked > w.looked + 5)) { w.round = wayRound(w, hit.v); w.looked = w.blocked; } } else if (w.blocked > 0) w.blocked = now - w.hitAt > 7 ? 0 : Math.max(0, w.blocked - dt);      // past it: back to the side
      }
      if (now - w.keptAt < 0.15) go = 0;
      // from the side to the edge of a street: not while something drives along there
      if (go > 0 && nx && nx.way.kind === WAY.EDGE && W.kind !== WAY.EDGE && W.kind !== WAY.PAVE && !w.on && rest < 1.3 && (w.peeks || 0) < 12) {
        nx.way.line.at(nx.rev ? nx.way.len : 0, 0, P2); P2.z = w.z;
        roads.hull.near(P2.x, P2.y, REACH, near);
        for (const q of near) if (q.v.v > 0.3 && q.v !== w.friend && within(q, P2, 0.5)) { go = 0; w.peeks = (w.peeks || 0) + dt; break; }
      } else if (w.peeks && rest > 1.3) w.peeks = 0;
      // from a bench or a platform first to the way itself
      if (w.q < 0.6 && w.i === 0 && !w.on) { aim(P, w); const off = Math.hypot(P.x - w.x, P.y - w.y); if (off > 0.75) { step1(w, P, off, dt); continue; } }
      w.v = go < w.v ? Math.max(go, w.v - 4 * dt) : Math.min(go, w.v + 1.8 * dt);
      if (go === 0 && w.v < 0.3) w.v = 0;
      const m = w.v * dt;
      w.walked += m;
      w.left -= back ? -m : m;
      if (back) {
        w.q -= m;
        if (w.q < 0) { if (w.i > 0 && !w.route[w.i - 1].way.cross) { w.i--; w.q += w.route[w.i].way.len; if (w.on) { leave(w); w.retreat = 0; } } else w.q = 0; }
        place(w, soft); w.back = true;
        continue;
      }
      w.back = false;
      w.q += m;
      while (w.q >= w.route[w.i].way.len) {
        const at = w.route[w.i];
        if (w.i + 1 >= w.route.length) { w.q = at.way.len; break; }
        const n = w.route[w.i + 1];
        if (n.way.cross && n.way.cross !== w.next && !n.way.cross.on.includes(w)) { w.q = at.way.len - 0.01; w.v = 0; break; }   // no leave to go: stay on this side
        w.q -= at.way.len; w.i++;
        if (w.on && w.on !== n.way.cross) { const keep = w.next; w.next = null; leave(w); w.next = keep; }
        if (n.way.cross) { w.on = n.way.cross; w.next = null; w.onRoad = true; }
        if (n.rev !== at.rev || n.way.kind !== at.way.kind) { w.lat = Math.max(-0.5, Math.min(0.5, w.lat)); if (w.round !== undefined) { w.round = undefined; w.came = now; } }
      }
      if (w.on) { const c = w.route[w.i]; w.dir = c.rev ? -1 : 1; w.qs = c.rev ? c.way.len - w.q : w.q; }
      place(w, soft);
      if (w.i === w.route.length - 1 && w.q >= Math.min(w.short, w.route[w.i].way.len) - 0.02) {
        const e = w.end; w.end = null; w.route = null; leave(w);
        if (e) e(w); else fade(w);
        if (!w.gone && w.state === 'walk' && !w.route) fade(w);
      }
    }
    before.clear(); roads.people.clear();
    for (const w of all) { before.put(w, w.x, w.y); if (!w.hidden) roads.people.put(w, w.x, w.y); }
  }

  /** In at a door, into a bus or a train. */
  function fade(w, end) { leave(w); w.state = 'fade'; w.goal = 0; w.end = end || null; w.v = 0; }

  return { all, add, walk, stay, fade, remove, route, tree, far, lengthOf, step, insideOf, get now() { return now; } };
}
