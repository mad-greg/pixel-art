/**
 * Getting out of trouble. The rules in roads.js look at what is right ahead; this looks at the whole town once a second:
 * who waits for whom, and since when.
 *   - a ring of vehicles that wait for each other: whoever has room behind goes back a few metres and lets the others go first;
 *     if there is no room, the queue behind makes some, last one first,
 *   - a street that does not move: cars on their way there take another one,
 *   - somebody who has waited long behind something that stands in the way: those who come towards it let them pass.
 */
const LONG = 8;                        // metres: buses and lorries
const REVERSE = 0.9;                   // metres per second

export function createRescue({ all, lanes, turns, people, hull, REACH, JOINT, where, stiff, depth, route, chain, block, bodyBeside }) {
  const counts = { rings: 0, word: 0, back: 0, detours: 0, letPast: 0 };
  const jam = new Float32Array(lanes.length);      // seconds that a lane costs more than usual at the moment
  const found = [], G = {};
  let now = 0, looked = -1, turnOf = 0;

  // ---- going back ---------------------------------------------------------------------------------------------------------------
  /** How many metres are free behind a vehicle, up to `want`; and who is in the way there. */
  function roomBehind(v, want) {
    let room = 0;
    for (let d = 0.6; d <= want + 0.01; d += 0.6) {
      const S = v.S - d, end = S - v.L;
      if (end < v.path[0].a + 0.5) return [room, null, 'start'];
      for (let i = v.k; i >= 0 && v.path[i].b > end - 0.5; i--) {
        const p = v.path[i], T = p.obj;
        if (p.type === 'drive') return [room, null, 'drive'];
        if (p.type === 'turn' && !v.grants.includes(T)) {                                                   // back into a junction only when nobody uses it
          if (T.held.length) return [room, T.held[0], 'junction'];
          for (const f of T.foes) if (f.turn.held.length) return [room, f.turn.held[0], 'junction'];
        }
        for (const h of T.cross || []) if (h.cross.on.length && p.o + h.s > end - h.stop - 1 && p.o + h.s < v.S - v.L + 1) return [room, null, 'zebra'];
      }
      for (let i = 0; i < (v.box2 ? 2 : 1); i++) {
        const a = i * JOINT, b = v.box2 && !i ? JOINT : v.L;
        stiff(v, S, v.lat, a, b, G);
        hull.near(G.x, G.y, (b - a) / 2 + REACH, found);
        const me = v.box2 ? v.box2[i] : v.box;
        for (const q of found) {                                                                                 // nobody comes closer than a hand's breadth, or closer than now
          if (q.v === v || Math.abs(q.z - G.z) > 2.5) continue;
          const e = depth(G.x - G.tx * 0.35, G.y - G.ty * 0.35, G.tx, G.ty, (b - a) / 2 + 0.35, v.W / 2, q);
          if (e > -0.12 && e > depth(me.x, me.y, me.tx, me.ty, me.l, me.w, q) + 0.02) return [room, q.v, 'body'];
        }
        people.near(G.x, G.y, (b - a) / 2 + 2.5, found);
        for (const w of found) { const dx = w.x - G.x, dy = w.y - G.y, f = dx * G.tx + dy * G.ty; if (f < 0 && f > -(b - a) / 2 - 2 && Math.abs(dx * G.ty - dy * G.tx) < v.W / 2 + 1.1 && Math.abs(w.z - G.z) < 2.5) return [room, null, 'person']; }
      }
      room = d;
    }
    return [room, null, ''];
  }

  /** Is it behind us on the same way? */
  function follows(q, v) {
    const at = q.path[q.k].obj;
    for (let i = v.k; i >= 0 && i > v.k - 4; i--) if (v.path[i].obj === at) return true;
    return false;
  }

  /** Go back, or have the ones behind go back first. */
  function makeRoom(v, want, deep = 0, out = 0, keen = false, behind = null) {
    if (v.reverse) return true;
    if (v.halt) return false;
    if (deep) v.yields = Math.max(v.yields || 0, now + 4);             // asked by those in front: do not roll forward again before they are out
    else if (v.yields > now || v.rescued > now - 12) return false;
    if (!out) out = Math.max(outOfJunction(v), outOfPassing(v));
    want = Math.ceil((out ? Math.max(out, deep ? want : 0) : want) / 0.6 - 1e-6) * 0.6;      // looked at in steps of 0.6 m
    want = offZebra(v, want, out);
    const [room, who, why] = roomBehind(v, want);
    v.noRoom = why && `${why} ${who ? who.id : ''} ${room.toFixed(1)} of ${want.toFixed(1)}`;
    if (room >= (out ? out - 0.05 : Math.min(want, 1.8))) {             // out of a junction: all the way or not at all
      v.reverse = { behind: behind || (out && v.lat < -0.8 ? v.passing : null), to: v.S - room, until: now + 5 + want * 1.3 + (out ? 20 : 0), far: out > 0, keen }; v.rescued = now; counts.back++;
      giveUp(v);
      if (room < want - 0.3) askBehind(v, who, want - room + 0.8, deep);
      return true;
    }
    return askBehind(v, who, want - room + 0.8, deep);
  }
  function askBehind(v, who, want, deep) {
    return !!who && deep < 10 && who.state === 'drive' && who !== v && !who.halt && who.still > 2 && follows(who, v) && makeRoom(who, want, deep + 1);
  }

  /** Swung out to pass c, but somebody came and waits: back behind it and into line. If there is no room behind, the other one makes some, and we finish. */
  function backIn(v) {
    const p = v.path[v.k], L = p.obj, other = v.facing, s = v.S - p.o, slip = 0.8 - v.lat / 0.55;
    if (p.type !== 'lane' || v.reverse) return false;
    const row = L.cars.filter((c) => c !== v && c.lat > -1.2 && c.v < 1.5).map((c) => ({ c, f: c.S - where(c, L) })).sort((a, b) => b.f - a.f);
    for (let i = -1; i < row.length; i++) {                             // the first gap behind that is long enough to slip into
      const a = row[i], b = row[i + 1];
      if (a && a.f < s - 18) break;
      const to = Math.min(s, a ? a.f - a.c.L - 0.6 : s) - slip;          // where our front is when we are in
      if (b && to - v.L < b.f + 0.5) continue;
      if (s - to < 18 && makeRoom(v, 0, 0, s - to, false, a ? a.c : {})) return true;
      break;
    }
    if (v.still < 8 || other.state !== 'drive' || other.reverse) return false;
    let end = s;                                                       // or on to the next gap in front, if the other one makes room for that
    for (let i = row.length - 1; i >= 0; i--) if (row[i].f > end - v.L - 0.5 && row[i].f - row[i].c.L < end + 0.6) end = row[i].f + v.L + 0.6;
    const more = end - s + 5.5 - v.faceAt;
    if (!(more > 0 && more < 16) || !makeRoom(other, more)) return false;
    if (other.reverse) other.reverse.wait = 12;
    return true;
  }

  /** Nobody backs up to a standstill on the stripes: a little further, or not quite as far. */
  function offZebra(v, want, out) {
    const on = (d) => {
      const S = v.S - d;
      for (let i = v.k; i >= 0 && v.path[i].b > S - v.L - 1; i--) for (const h of v.path[i].obj.cross || []) { const s = v.path[i].o + h.s; if (h.zebra && s > S - v.L - 1.75 && s < S + 1.75) return true; }
      return false;
    };
    if (!on(want)) return want;
    for (let d = want + 0.6; d < want + v.L + 3.6; d += 0.6) if (!on(d)) { if (roomBehind(v, d)[0] > d - 0.3) return d; break; }
    if (!out) for (let d = want - 0.6; d > 1.7; d -= 0.6) if (!on(d)) return d;
    return want;
  }

  /** The leave to go through junctions that are still ahead. */
  function giveUp(v) {
    for (let j = v.grants.length - 1; j >= 0; j--) {
      const T = v.grants[j], o = where(v, T);
      if (o === o && o < v.S - 0.05) continue;
      T.held.splice(T.held.indexOf(v), 1); v.grants.splice(j, 1);
    }
  }

  /** One step backwards, slowly and with an eye on what is behind. */
  function goBack(v, dt) {
    const r = v.reverse, m = Math.min(REVERSE * dt, v.S - r.to);
    v.S0 = v.S; v.lat0 = v.lat; v.v = 0; v.a = 0; v.still += dt; v.wait = 0; v.blinker = 'none';      // it goes on waiting, really
    if (m < 0.004 || now > r.until) { v.reverse = null; v.yields = now + (r.wait || (r.keen ? 0.5 : 6)); return; }      // keen: only wanted room to steer
    const [room, who] = roomBehind(v, 0.6);
    if (room < 0.5) {                                                  // somebody is there: wait, and ask for room
      if (!r.far) { v.reverse = null; v.yields = now + 6; } else if (who && who.state === 'drive' && follows(who, v)) makeRoom(who, v.S - r.to + 0.8, 1);
      return;
    }
    v.S -= m;
    if (r.behind && v.path[v.k].type === 'lane' && !(r.behind.S !== undefined && v.S - v.path[v.k].o > r.behind.S - where(r.behind, v.path[v.k].obj) - r.behind.L - 0.4)) { v.passing = null; v.latWish = 0; v.latHold = undefined; if (!bodyBeside(v, 0.25)) v.lat += Math.min(0.55 * m, -v.lat); }      // and into line
    while (v.k > 0 && v.S < v.path[v.k].a) v.k--;
    for (let i = v.k; i >= 0 && v.path[i].b > v.S - v.L; i--) { const p = v.path[i]; if (p.type === 'turn' && !v.grants.includes(p.obj)) { v.grants.push(p.obj); p.obj.held.push(v); } }
    giveUp(v);
  }

  /** How far back until a vehicle that stands in a junction, or whose tail does, is out of it again; 0 if it is in none. */
  function outOfJunction(v) {
    for (let i = v.k; i >= 0 && v.path[i].b > v.S - v.L - 0.1; i--) if (v.path[i].type === 'turn') return v.S - v.path[i].a + 0.6;
    return 0;
  }

  /** And how far for one that is passing somebody and gets no further: until it stands behind them again. */
  function outOfPassing(v) {
    const c = v.passing, p = v.path[v.k];
    if (!c || c.S === undefined || v.lat > -0.8 || p.type !== 'lane' || c.state !== 'drive') return 0;
    const o = where(c, p.obj), back = v.S - p.o - (c.S - o - c.L);
    return o === o && back > -4 && back < 22 ? back + 4.5 : 0;
  }

  // ---- who waits for whom -------------------------------------------------------------------------------------------------------
  const FOR = { junction: 1, body: 1, touch: 1, 'wide one': 1, 'long one first': 1, passer: 1, 'room to turn in': 1, 'kept free': 1 };
  /** The vehicle that keeps this one waiting. */
  function waitsFor(v) {
    const q = v.why === 'gap' ? v.lead : FOR[v.why] ? v.of : null;
    return q && q.path && q !== v && q.state === 'drive' ? q : null;
  }
  /** Waits only because the rules say so, there would be room. */
  const RULE = { right: 1, first: 1, swing: 1, mouth: 1, zebra: 1, narrow: 1, 'long one turns': 1 };
  const polite = (v) => v.why === 'long one first' || v.why === 'room to turn in' || (v.why === 'junction' && RULE[v.asks]);
  const waits = (v) => v.state === 'drive' && v.still > 7 && !v.halt && !v.reverse && !(v.yields > now) && v.path[v.k].type !== 'drive';

  /** A tail in a junction, and the queue in front does not move: those in front close up. */
  function closeUp() {
    for (const v of all) {
      if (v.state !== 'drive' || v.still < 4 || v.path[v.k].type !== 'lane') continue;
      const L = v.path[v.k].obj, over = v.L - (v.S - where(v, L));
      if (over < -0.3 || over > 7) continue;
      v.closeUp = now + 4;
      for (const c of L.cars) if (c.S - where(c, L) > v.S - where(v, L)) c.closeUp = now + 4;
    }
  }

  function rings() {
    for (const v of all) v.ring = 0;
    let mark = 0;
    for (const v of all) {
      if (v.ring || !waits(v)) continue;
      mark++;
      let q = v;
      while (q && !q.ring && waits(q)) { q.ring = mark; q = waitsFor(q); }
      if (!q || q.ring !== mark) continue;
      const ring = [q];                                                                               // q waits for ... for q
      for (let c = waitsFor(q); c && c !== q && ring.length < 30; c = waitsFor(c)) ring.push(c);
      counts.rings++;
      const one = ring.filter((c) => polite(c) && !(c.leave > now - 40)).sort((a, b) => b.still - a.still)[0];
      if (one) {                                                                                      // after you: one of them gets the word
        one.leave = now + 14; counts.word++;
        for (const c of ring) if (c !== one && polite(c)) c.yields = now + 9;
        continue;
      }
      const out = new Map(ring.map((c) => [c, Math.max(outOfJunction(c), outOfPassing(c))]));
      const cost = (c) => (out.get(c) > 0 ? out.get(c) * 0.4 : 5) * (c.L > LONG ? 4 : 1) + (c.rescued > now - 30 ? 40 : 0);      // a car out of a junction first, a bus last; then somebody else
      ring.sort((a, b) => cost(a) - cost(b) || b.still - a.still);
      for (const c of ring) if (makeRoom(c, c.L > LONG ? 6 : 4.2, 0, out.get(c))) break;
    }
  }

  // ---- another way ----------------------------------------------------------------------------------------------------------------
  function jams() {
    for (let i = 0; i < jam.length; i++) if (jam[i] > 0) jam[i] = Math.max(0, jam[i] - 5);
    for (const v of all) {
      if (v.state !== 'drive' || v.path[v.k].type !== 'lane' || v.still < (v.halt ? 50 : 14)) continue;
      const L = v.path[v.k].obj;
      jam[L.id] = Math.max(jam[L.id], Math.min(150, v.still + 10));
    }
  }

  function detour(v) {
    if (v.L > LONG || v.kind === 'bike' || v.kind === 'moped' || v.halt || v.halts.length || v.reverse || v.detoured > now - 20) return;
    const path = v.path, here = path[v.k];
    if (here.type !== 'lane' || here.obj.fast) return;
    let end = path.length - 1; while (end > v.k && path[end].type !== 'lane') end--;
    if (end < v.k + 2 || v.grants.some((T) => { const o = where(v, T); return o === o && o > v.S - 1 && v.v > 1; })) return;
    let much = 0, was = 0;
    for (let i = v.k + 2; i <= end; i += 2) { const L = path[i].obj; if (jam[L.id] > much && path[i].a - v.S < 400) much = jam[L.id]; was += L.len / L.limit + jam[L.id]; }
    if (much < 25) return;
    const ids = route(here.obj.id, path[end].obj.id, false, jam);
    if (!ids || ids.length < 3 || turns[-1 - ids[1]] === undefined) return;
    let will = 0; for (let i = 2; i < ids.length; i += 2) will += lanes[ids[i]].len / lanes[ids[i]].limit + jam[ids[i]];
    if (will > was - 15) return;
    const mid = chain(ids.slice(1), 0, -1), last = mid.pop(), out = path.slice(0, v.k + 1);
    for (const p of mid) out.push({ ...p, a: p.a + here.b, b: p.b + here.b, o: p.o + here.b });
    const by = here.b + last.a - path[end].a;
    for (let i = end; i < path.length; i++) out.push({ ...path[i], a: path[i].a + by, b: path[i].b + by, o: path[i].o + by });
    giveUp(v);
    v.path = out; v.len = out[out.length - 1].b; v.detoured = now; counts.detours++;
  }

  // ---- letting somebody past ------------------------------------------------------------------------------------------------------
  /**
   * Called by somebody who wants to pass something that stands and cannot, because others keep coming: the other lane is kept
   * free for a while, for all who wait behind them too. After that it is the turn of the others.
   */
  function askToPass(v, L, O, s0, s1) {
    if (v.still < 12 || v.rescued > now - 5 || L.turnOver > now) return;
    for (const b of O.blocks) if (b.s0 < s1 + 4 && b.s1 > s0 - 4) return;
    for (const c of O.cars) if (c.passing) { const f = c.S - where(c, O); if (f > s0 - 30 && f - c.L < s1 + 4) return; }      // somebody there is passing already
    const b = block(O, Math.max(0, s0), s1, v);
    b.lane = L; b.until = now + 24; counts.letPast++;
  }
  /** The stretch of the other lane that is kept free for those on L, if any. */
  function keptFor(L, O) { for (const b of O.blocks) if (b.lane === L) return b; return null; }
  function asked() {
    for (const O of lanes) for (let i = O.blocks.length - 1; i >= 0; i--) {
      const b = O.blocks[i], L = b.lane;
      if (!L) continue;
      const used = b.until < now + 16 ? L.cars.some((c) => c.passing || (c.still > 1 && !c.halt)) : true;      // everybody through?
      if (b.until > now && used) continue;
      if (b.until > now - 8 && L.cars.some((c) => c.passing && c.lat < -0.6)) continue;                         // the last one finishes
      O.blocks.splice(i, 1); L.turnOver = now + 20;
    }
  }

  function look(t) {
    now = t;
    if (t < looked) looked = t - 1;
    if (t - looked < 1) return;
    looked = t; turnOf++;
    jams(); closeUp(); rings(); asked();
    for (let i = turnOf % 4; i < all.length; i += 4) if (all[i].state === 'drive') detour(all[i]);
  }

  return { look, goBack, makeRoom, backIn, askToPass, keptFor, jam, counts };
}
