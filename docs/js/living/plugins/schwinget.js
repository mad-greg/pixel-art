/**
 * The Kilchberger Schwinget on the meadow "Uf Stocken" by the Stockengut. The real one is held every six years; here it is every first Saturday of September.
 *
 * What happens when and where is worked out from the clock in sim/schwinget_day.js, the bouts in sim/schwingen.js; render/schwinget.js draws. This file puts the
 * three together: it places everything in the picture, lets the crowd look and cheer, and says what can be tapped, followed and heard.
 */
import * as D from '../../sim/schwinget_day.js?v=23.0';
import { bodiesAt, newState } from '../../sim/schwingen.js?v=23.0';
import { mulberry32 } from '../../sim/rng.js?v=23.0';
import * as R from '../../render/schwinget.js?v=23.0';
import { LASTS, LEAD } from '../../sound/alphorn.js?v=23.0';
import { project } from '../../town/net.js?v=23.0';
import { townOf } from '../../town/town.js?v=23.0';
import { drawSmokePuffs } from '../draw.js?v=23.0';

const PI = Math.PI, TAU = PI * 2, { part, ease, inside } = D, P = {}, NAMES = ['Middle ring', 'Back ring, left', 'Back ring, right', 'Front ring, left', 'Front ring, right'];
const hm = (h, n = 0) => h * 3600 + n * 60, clock = (t) => `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}`;

/** What the alphorns play and when: two or three phrases, then a pause. { t, v: which phrase, end }. */
export const BLOWN = (() => {
  const r = mulberry32(0xa1b), out = []; let last = -1, before = -1;
  for (const [a, b] of D.MUSIC) { let t = a + 1; while (t < b - 13) { for (let n = 2 + Math.floor(r() * 2); n > 0 && t < b - 13; n--) { let v; do v = Math.floor(r() * LASTS.length); while (v === last || v === before); before = last; last = v; out.push({ t: t - LEAD, v, end: t + LASTS[v] - LEAD }); t += LASTS[v] + 1.2 + 1.5 * r(); } t += 9 + 9 * r(); } }
  return out;
})();
const blownAt = (t) => { let a = 0, b = BLOWN.length; while (a < b) { const m = (a + b) >> 1; if (BLOWN[m].t <= t) a = m + 1; else b = m; } return a - 1; };
export const blowing = (t) => { const i = blownAt(t); return i >= 0 && t > BLOWN[i].t + 0.1 && t < BLOWN[i].end; };

/** Things that stand still, each at its place in the picture: worked out once. */
const fixed = (p, q, z = D.groundAt(p, q)) => { const [x, y] = D.toTown(p, q), o = {}; project(x, y, z, o); return { p, q, x, y, z, u: o.u, v: o.v, d16: o.d16 }; };
let PLACES = null; const KEYS = Array.from({ length: 6 }, () => ({}));
function places() {
  if (PLACES) return PLACES;
  const level = D.STANDS.map((s) => D.groundAt(s.p, s.q)), rings = D.RINGS.map((r) => fixed(r.p, r.q));
  for (const r of D.ROWS) { Object.assign(r, { at: fixed(r.p, r.q, level[r.block]), way: R.wayOf(r.a), look: [0, 0], other: [0, 0], codes: new Int8Array(r.seats.length).fill(-2), done: -99, sec: -1, seen: -999 }); r.near = D.RINGS.map((q, i) => [Math.hypot(q.p - r.p, q.q - r.q), i]).sort((a, b) => a[0] - b[0]).map((v) => v[1]); }
  const at = (o) => fixed(o.p, o.q), by = (o, list) => list.map(([a, b]) => fixed(o.p + a, o.q + b));
  return (PLACES = {
    rings, rows: D.ROWS, trodden: fixed(0, 10), tables: D.TABLES.map((t, i) => fixed(t.p, t.q, rings[i].z)), benches: D.BENCHES.map((t, i) => fixed(t.p, t.q, rings[i].z)), tent: at(D.TENT_AT), grill: at(D.GRILL_AT), prizes: at(D.PRIZES_AT), trough: at(D.TROUGH_AT), bikes: at(D.BIKES_AT), stack: at(D.STACK_AT),
    poles: D.POLES.map(at), out: D.TABLES_OUT.map(at), horns: D.HORNS.map((o) => fixed(o.p, o.q, rings[0].z)), thrower: fixed(D.THROWER_AT.p, D.THROWER_AT.q, rings[0].z), cooks: by(D.GRILL_AT, [[-1.9, -0.95], [-0.5, -1], [2, -0.9]]), queue: by(D.GRILL_AT, [[-1.6, 1.3], [-0.7, 1.7], [0.4, 1.35], [1.7, 1.2], [2.3, 1.9], [-2.4, 2.2]]), bar: by(D.TENT_AT, Array.from({ length: 9 }, (_, i) => [-4.2 + i * 1.05, 4.6 + (i % 3) * 0.45])),
    middle: fixed(0, 0), line: Array.from({ length: 9 }, (_, i) => fixed((i - 4) * 1.3, -8.2 + Math.abs(i - 4) * 0.25)), stands: D.STANDS.map((_, block) => { const all = D.ROWS.filter((r) => r.block === block); return { block, all, rows: all, n: all.length, pic: null, seen: -999, fresh: false }; }),
  });
}
const TREAD = [[[0, 60], [0, 24]], [[20, 74], [29, 56], [32.6, 36], [36.4, 18], [36.6, 0], [34, -18], [25, -29.5]], [[20, 74], [12, 68], [-6, 52], [-26, 40], [-35.6, 20], [-37, 2], [-35.4, -14], [-27, -27]], [[27, 68], [38, 55], [44, 40], [48, 27]], [[-26, 41], [0, 43], [34, 50], [52, 40]]].map((l) => l.map(([p, q]) => [p, q - 10]));
const TAKE_DOWN = [9, 10, 7, 8, 5, 6, 3, 4, 1, 2, 0];                    // in this order the stands are taken down
const SAYS = { in: 'Two wrestlers come in', shake: 'They shake hands', take: 'They take their grip', push: 'They are wrestling', circle: 'They are wrestling', wait: 'They are wrestling', try: 'One of them tries a throw', throw: 'A throw!', ground: 'They go on wrestling on the ground', hold: 'He is on his back, the bout is over', up: 'The winner helps the other one up', brush: 'The winner brushes the sawdust off the other one', thanks: 'They shake hands', stop: 'The bout ends in a draw', out: 'They go back to the bench' };

export function createSchwingetPlugin() {
  let town = null, ways = null, on = false, told = false, sec = 0, sec0 = 0, t0 = 0, pace = 1, pace0 = 1, cards = [], wet = false, next = 0, heard = 0, blown = 0, frame = 0, lastBull = null, crowd = 0, paced = -1;
  const state = newState(), pair = [R.newBody(), R.newBody()], judge = R.newBody(), man = R.newBody(), bouts = [], events = [], O = {}, C = {}, M = {}, B = {}, walkers = [], rnd = mulberry32(0x5c77), BIG = [1.12, 1.12];
  const lookOf = (h) => (wet && part(h, 1, 63) < 0.85 ? R.DRY + Math.floor(part(h, 2, 63) * 5) : Math.floor(part(h, 3, 63) * R.DRY));
  const winnerLook = (add = 0) => { const b = D.finalBout(); return R.LOOKS[R.WRESTLER + ((b.win ? b.no * 5 + 3 : b.no * 3) + add) % 8]; };

  function update(_dt, ctx) {
    const c = ctx.clock || {};
    on = c.clockMode !== 'deterministic' && D.isSchwingetDay(c) && c.zurichSecOfDay >= D.OPENS && c.zurichSecOfDay < D.CLOSES;
    if (!on) { if (told) { town.setExtras([]); told = false; } if (ways) { ways = null; walkers.length = 0; lastBull = null; R.forget(); for (const r of D.ROWS) r.pic = null; for (const st of places().stands) st.pic = null; } return; }
    const now = townOf(ctx); if (now !== town) { town = now; ways = null; } if (town && !ways) ways = D.layWays(town); if (!ways) return;
    pace = Number.isFinite(c.speedMultiplier) ? c.speedMultiplier : 1;
    if (pace !== pace0 || Math.abs(c.zurichSecOfDay - sec0 - (ctx.tSec - t0) * pace) > 1.2 * Math.max(1, Math.abs(pace))) { pace0 = pace; sec0 = c.zurichSecOfDay; t0 = ctx.tSec; }      // between two seconds of the clock everything goes on
    sec = sec0 + (ctx.tSec - t0) * pace; const w = ctx.weather || {}; wet = w.condition === 'rain' || w.condition === 'storm' || w.condition === 'snow';
    // whoever comes along the street is seen by the drivers
    const out = []; let n = 0;
    D.tripsAt(sec, ways, (q, o) => { const e = walkers[n] || (walkers[n] = {}); n++; Object.assign(e, o); e.q = q; e.on = false; e.gone = false; e.car = e.tight = e.aside = -9; if (q.set === 'come') { const b = D.toArena(o.x, o.y)[1]; if (b > 66 && b < 88) out.push(e); } });
    walkers.length = n;
    lastBull = D.bullAt(sec, ways, O); if (lastBull) { const [p, q] = D.toArena(O.x, O.y); if (p > 60 || q > 66) out.push(Object.assign(B, { x: O.x, y: O.y, z: O.z, tx: O.tx, ty: O.ty, v: O.v, on: Math.abs(p - 114) < 5 && Math.abs(q - 35) < 5, gone: false, car: -9, tight: -9, aside: -9 })); }
    if (out.length || told) { town.setExtras(out); told = out.length > 0; }
  }

  /** Where a row looks: at the ring next to it in which something happens, or at whoever moves in the middle. */
  function gaze(rows, busy, goal) {
    let one = null; const w = D.wonAt();
    if (sec >= D.FINAL - 60 && sec < w + D.CARRY) one = goal[0]; else if (sec >= D.MARCH && sec < D.MARCH + 170) { const m = D.marcherAt(1, sec, ways, M) || D.marcherAt(20, sec, ways, M); one = m ? D.toArena(m.x, m.y) : [0, 0]; } else if (D.carryAt(sec, ways, C)) one = D.toArena(C.x, C.y); else if (D.musicAt(sec) >= 0 || (sec > D.PRIZE - 60 && sec < D.HOME)) one = [0, 3];
    for (const r of rows) {
      if (one) { r.look = one; r.other = [one[0] * 0.5, 0]; continue; }
      const l = r.near.filter((i) => busy[i]); r.look = goal[l[0] ?? 0]; r.other = goal[l[1] ?? l[0] ?? 0];
    }
  }
  /** Where the pair of a bout is, `t` seconds after its beginning. */
  const pairAt = (b, t) => { const l = b.list; let i = 0; while (i < l.length - 1 && t >= l[i + 1].t) i++; const s = l[i], f = ease((t - s.t) / s.len); return [s.x + (s.x1 - s.x) * f, s.y + (s.y1 - s.y) * f]; };

  /** What lies flat on the meadow, painted into the kept ground of the app: the ways, the shadows of the stands, the rings. `key` tells when it looks different. */
  function getGround(ctx) {
    if (!on || !ways) return null;
    const { mode, worldW, worldH, wScale } = ctx, L = places(), gone = sec > D.DOWN, swept = Math.round((gone ? Math.max(0, Math.min(1, 1 - (sec - D.DOWN - 4900) / 700)) : 1) * 20) / 20, up = L.stands.filter((st) => !gone || D.rowsLeft(st.block, sec) > 0);
    return {
      key: `schwinget${swept}/${up.length}`,
      paint(g, scale, ox, oy, rect = null) {
        const at = (o) => [ox + o.u * worldW * scale, oy + o.v * worldH * scale], k = 4 * wScale * scale, [mx, my] = at(L.trodden), was = g.globalAlpha;
        if (rect && (mx + 75 * k < rect.x0 || mx - 75 * k > rect.x1 || my + 45 * k < rect.y0 || my - 45 * k > rect.y1)) return;
        R.takeTime(99); R.drawTrodden(g, mx, my, k, mode, TREAD);
        for (const st of up) R.drawStandShade(g, ...at(st.all[0].at), k, mode, st.all[0]);
        g.globalAlpha = was * swept; if (swept > 0) L.rings.forEach((o, i) => R.drawRing(g, ...at(o), k, mode, i)); g.globalAlpha = was;
      },
    };
  }

  function getDrawables(cam, ctx) {
    cards = [];
    if (!on || !ways) return [];
    const { depthMgr, worldW, worldH, wScale, mode, tSec } = ctx, k = 4 * wScale * cam.scale, m = 4 * wScale, list = [], L = places(), W = D.wonAt(), wind = ctx.wind && Number.isFinite(ctx.wind.strength) ? Math.min(1.3, 0.45 + 0.5 * ctx.wind.strength) : 0.8;
    frame++; R.startPicture(frame < 4 ? 60 : 9);
    const X = (o) => ctx.toX(o.u), Y = (o) => ctx.toY(o.v);
    /** Something at place `o`, reaching `r` metres to the sides and `up` metres high. `free`: it stands still, so one look tells whether anything can cover it. */
    const put = (o, r, up, draw, { nudge = 0, free = null } = {}) => {
      const sx = X(o), sy = Y(o); if (!ctx.inView(sx, sy, (r + up) * k)) return false;
      const wx = o.u * worldW, wy = o.v * worldH, bounds = { ex: r * m, eyUp: (up + r * 0.5) * m, eyDn: r * 0.5 * m };
      list.push({ layer: 'ground_y', sortY: wy + nudge * m, depthMasked: !!depthMgr && !(free && depthMgr.neverCovered(free, wx, wy, bounds, o.d16, worldW, worldH)), wx, wy, bounds, d16: o.d16, extraVertPx: 2, draw: (g) => draw(g, sx, sy) }); return true;
    };
    const veiled = (a, f) => (g, x, y) => { if (a >= 0.995) { f(g, x, y); return; } if (a <= 0.01) return; const was = g.globalAlpha; g.globalAlpha = was * a; f(g, x, y); g.globalAlpha = was; };
    const spot = (x, y, z) => { project(x, y, z, P); return { u: P.u, v: P.v, d16: P.d16 }; };
    const card = (o, id, title, sub, specs, story, r = 24, moves = false) => { const c = { kind: 'municipal_event', id: `schwinget:${id}`, wx: o.u * worldW, wy: o.v * worldH, radiusCss: r, title, sub, specs, story, egg: 'schwinget' }; if (moves) c.moves = true; cards.push(c); };
    const people = k > 3.6, clear = sec >= D.DOWN, packing = (from) => (clear ? Math.max(0, Math.min(1, (D.DOWN + from - sec) / 40)) : 1);

    // the ground: trodden grass, the rings
    if (!ctx.groundKept) { const f = getGround(ctx); list.push({ layer: 'ground_y', sortY: -9e8, draw: (g) => f.paint(g, cam.scale, ctx.toX(0), ctx.toY(0)) }); }

    // the bouts
    D.eventsAt(sec, events); const busy = [false, false, false, false, false], goal = D.RINGS.map((r) => [r.p, r.q]), round = D.roundAt(sec) >= 0, late = clear || sec > W + 240;
    D.RINGS.forEach((ring, i) => {
      const o = L.rings[i], fin = i === 0 && sec >= D.FINAL - 240 && sec < W + D.CARRY + 60; D.boutsAt(sec, i, bouts); busy[i] = bouts.length > 0;
      if (!late) {
        put(L.tables[i], 1.4, 1.9, (g, x, y) => R.drawJudges(g, x, y, k, mode), { free: L.tables[i] });
        const n = !people || sec < D.MARCH + 130 || inside(sec, D.LUNCH) ? 0 : fin || round ? 5 : 2 + (i % 3); if (n) put(L.benches[i], 2.2, 1.6, (g, x, y) => R.drawWaiting(g, x, y, k, mode, D.BENCHES[i].a, n, i), { free: L.benches[i] });
      }
      if (!people || !ctx.inView(X(o), Y(o), 12 * k)) return;
      const drawn = bouts.map((b) => {
        const t = sec - b.t0; bodiesAt(b, t, 0, 0, BIG, state, pair);
        const s = { what: state.what, x: state.x, y: state.y, dust: state.dust, free: state.free, F: state.free ? [state.F[0].y, state.F[1].y] : null, B: [pair[0].slice(), pair[1].slice()], b, t, look: [R.LOOKS[R.WRESTLER + (b.no * 3) % 8], R.LOOKS[R.WRESTLER + (b.no * 5 + 3) % 8]] };
        if (!s.free) goal[i] = [ring.p + s.x, ring.q + s.y]; return s;
      });
      // the judge goes round the pair, bends down when it is on the ground, and shows with the arm that it is over
      let judged = null; const main = drawn.find((s) => s.what !== 'out') || drawn[0];
      if (main) {
        const stand = (t) => { const [x, y] = pairAt(main.b, Math.max(0, t)), g = part(main.b.no, 1, 41) * TAU + (t + main.b.t0) * 0.045 + 0.5 * Math.sin((t + main.b.t0) * 0.11 + i); return [x * 0.9 + Math.cos(g) * 3, y * 0.9 + Math.sin(g) * 3]; };
        const [jx, jy] = stand(main.t), [ex, ey] = stand(main.t - 0.5), v = Math.hypot(jx - ex, jy - ey) / 0.5, low = main.what === 'ground' || main.what === 'hold' ? 1 : main.what === 'throw' ? 0.5 : 0.12;
        judged = jy; R.walker(jx, jy, Math.atan2(main.y - jy, main.x - jx), sec * 0.7, Math.min(1, v * 0.9), 1.05, judge, { arm: main.what === 'up' || main.what === 'stop' ? 1 : 0, bow: low * 1.8 });
      }
      if (drawn.length) put(o, 8.6, 2.2, (g, x, y) => {
        const all = []; for (const s of drawn) { if (s.free) for (const n of [0, 1]) all.push([s.F[n], () => R.drawPerson(g, s.B[n], x, y, k, s.look[n], mode, 1.12)]); else all.push([s.y, () => drawPair(g, x, y, k, mode, s)]); }
        if (judged !== null) all.push([judged, () => R.drawPerson(g, judge, x, y, k, R.FOLK.judge, mode, 1.05)]);
        all.sort((a, b) => a[0] - b[0]); for (const q of all) q[1]();
      }, { nudge: 0.4, free: KEYS[i] });
      // in the breaks somebody rakes the outer rings
      if (i && !round && !drawn.length && !clear && sec > D.MARCH + 200 && !(sec > D.FINAL - 60)) { const r = 1.2 + 4.3 * (0.5 - 0.5 * Math.cos(sec * 0.012 + i * 2)), a = (sec * 0.55) / 3.4 + i * 1.3; put(fixed(ring.p + Math.cos(a) * r, ring.q + Math.sin(a) * r, o.z), 2.4, 2, (g, x, y) => R.drawRaker(g, x, y, k, mode, a + PI / 2, sec * 0.55, 0.55, sec)); }
    });

    // stands and crowd
    gaze(L.rows, busy, goal); const seen = [];
    for (const st of L.stands) {
      const n = clear ? D.rowsLeft(st.block, sec) : st.all.length, r = st.all[0]; if (st.n !== n) { st.n = n; st.rows = st.all.slice(0, n); for (const q of st.all.slice(n)) { q.pic = null; q.codes.fill(-2); } st.fresh = true; } if (!n) continue;
      const c = Math.abs(Math.sin(r.a)) * r.w * 0.5 + 5, s = Math.abs(Math.cos(r.a)) * r.w * 0.25 + 3, sx = X(r.at), sy = Y(r.at); if (!ctx.inView(sx, sy, Math.max(c, s) * k)) { if (st.pic && frame - st.seen > 400) { st.pic = null; for (const q of st.all) q.pic = null; } continue; }
      st.seen = frame; seen.push(st);
      const wx = r.at.u * worldW, wy = r.at.v * worldH, bounds = { ex: c * m, eyUp: (s + 5) * m, eyDn: s * m };
      list.push({ layer: 'ground_y', sortY: wy, depthMasked: !!depthMgr && !depthMgr.neverCovered(st, wx, wy, bounds, r.at.d16, worldW, worldH), wx, wy, bounds, d16: r.at.d16, extraVertPx: 2, draw: (g) => R.drawStand(g, st, sx, sy, k) });
    }
    paintCrowd(seen, k, mode, tSec);

    // tent, tables, grill, prizes, water, flags
    const tentAt = packing(3900), outAt = packing(2600), hunger = D.hungry(sec);
    const guest = (o, i, a) => { const long = 80 + 60 * part(i, 1, 54), ph = 100 * part(i, 2, 54), n = Math.floor((sec + ph) / long), x = sec + ph - n * long; if (part(i, n, 55) > hunger) return; const f = Math.min(1, x / 1.5, (long - x) / 1.5), c = Math.floor(sec / 3.1 + i * 0.7), turn = (part(i, c, 56) - 0.5) * 1.3; put(o, 0.8, 2, veiled(f, (g, sx, sy) => R.drawGuest(g, sx, sy, k, mode, lookOf(i * 31 + n), part(i, c, 57) < 0.3 ? R.SIT.talk : R.SIT.stand, a + turn)), { free: o }); };
    if (tentAt > 0) put(L.tent, 9.5, 5.4, veiled(tentAt, (g, x, y) => R.drawTent(g, x, y, k, mode)), { nudge: 2, free: L.tent });
    if (outAt > 0) {
      L.out.forEach((o, i) => put(o, 1.9, 1.7, veiled(outAt, (g, x, y) => {
        const sit = (back) => { if (people) for (let j = back ? 0 : 3; j < (back ? 3 : 6); j++) { const h = i * 6 + j, a = D.atTable(h, sec); if (a <= 0) continue; const n = part(h, Math.floor(sec / 2.6 + part(h, 3, 51) * 9), 52); veiled(a, () => R.drawGuest(g, x + (j % 3 - 1) * 0.68 * k, y + (back ? -0.34 : 0.32) * k, k, mode, lookOf(h * 7 + 3), n < 0.22 ? R.SIT.drink : n < 0.42 ? R.SIT.chat : n < 0.55 ? R.SIT.left : n < 0.7 ? R.SIT.right : R.SIT.ahead, back ? PI / 2 : -PI / 2))(g, x, y); } };
        sit(true); R.drawTable(g, x, y, k, mode, i); sit(false);
      }), { free: o }));
      if (people && !clear) L.cooks.forEach((o, i) => put(o, 0.8, 2.1, (g, x, y) => { R.walker(0, 0, PI / 2, 0, 0, 1, man, { load: part(Math.floor(sec / 1.7 + i * 0.6), i, 53) < 0.7 ? 1 : 0.5, bow: 0.3 + 0.3 * Math.sin(sec * 2.1 + i) }); R.drawPerson(g, man, x, y, k, R.FOLK.cook, mode); }, { free: o }));
      put(L.grill, 3, 1.4, veiled(outAt, (g, x, y) => R.drawGrill(g, x, y, k, mode, tSec)), { free: L.grill });
      if (sec > hm(7) && sec < hm(17, 40)) put(L.grill, 5, 7, (g, x, y) => drawSmokePuffs(g, x - 1.1 * k, y - k, k * 0.25, tSec, ctx.wind, { count: 7, rate: 0.16, drift: 16, rise: 20, baseSz: 1.6, growSz: 5.5, alpha: mode === 'night' ? 0.25 : 0.42, isNight: mode === 'night', isSunset: mode === 'sunset' }), { nudge: 0.3, free: KEYS[5] });
      if (people && hunger > 0) { L.queue.forEach((o, i) => guest(o, i, -PI / 2)); L.bar.forEach((o, i) => guest(o, 20 + i, -PI / 2)); }
    }
    if (!clear) put(L.prizes, 4, 3.2, (g, x, y) => R.drawPrizes(g, x, y, k, mode), { free: L.prizes });
    if (packing(4300) > 0) put(L.trough, 2.1, 1.7, veiled(packing(4300), (g, x, y) => R.drawTrough(g, x, y, k, mode, tSec)), { free: L.trough });
    { const n = Math.round(14 * Math.min(1, Math.max(0, (sec - hm(7)) / 3200)) * (sec > D.LEAVES ? Math.max(0, 1 - (sec - D.LEAVES) / 2300) : 1)); if (n > 0) put(L.bikes, 7, 1.4, (g, x, y) => R.drawBikes(g, x, y, k, mode, n), { free: L.bikes }); }
    if (clear) put(L.stack, 3.6, 2, (g, x, y) => R.drawStack(g, x, y, k, mode, (D.takenDown(sec) / L.rows.length) * Math.min(1, Math.max(0, (D.CLOSES - 120 - sec) / 780))), { free: L.stack });
    if (packing(4600) > 0) L.poles.forEach((o, i) => put(o, 3, 9.6, veiled(packing(4600), (g, x, y) => R.drawFlagpole(g, x, y, k, D.POLES[i].kind, mode, tSec + i * 1.7, wind)), { nudge: -1, free: o }));

    // music, flag thrower
    const music = D.musicAt(sec);
    if (music >= 0 && k > 3) {
      const [a, b] = D.MUSIC[music], f = Math.min(ease((sec - a) / 3), ease((b - sec) / 3)), plays = blowing(sec);
      L.horns.forEach((o, i) => put(o, 3.9, 2.2, veiled(f, (g, x, y) => R.drawAlphorn(g, x, y, k, mode, D.HORNS[i].a, sec, plays, i)), { free: o }));
      put(L.thrower, 3, 7.4, veiled(f, (g, x, y) => R.drawThrower(g, x, y, k, mode, 1.35, sec - a)), { free: L.thrower });
      card(L.horns[1], 'alphorn', 'Alphorn players', plays ? 'They are playing' : 'Short pause', [['When', 'In the breaks']], 'Three alphorn players. They play in the breaks between the rounds.', 20);
      card(L.thrower, 'flag-thrower', 'Flag thrower', 'Throwing the Swiss flag', [['When', 'In the breaks']], 'He throws the flag up and catches it again.', 18, true);
    }

    // everybody who walks
    if (people) for (const e of walkers) { const a = D.seen(e.tx, e.ty), q = e.q, way = e.way + q.ph; put(spot(e.x, e.y, e.z), 0.9, 2, veiled(e.alpha, (g, x, y) => R.drawGoing(g, x, y, k, mode, lookOf(q.no), a, way))); }
    if (people && sec > D.MARCH && sec < D.MARCH + 240) for (let i = 0; i < D.MARCHERS; i++) {
      if (!D.marcherAt(i, sec, ways, M)) continue; const o = spot(M.x, M.y, M.z), a = D.seen(M.tx, M.ty), { way, v, alpha } = M;
      if (i < 3) put(o, 1.8, 3.4, veiled(alpha, (g, x, y) => R.drawBearer(g, x, y, k, mode, a, way, v, ['zurich', 'swiss', 'kilchberg'][i], tSec + i))); else put(o, 0.9, 2.1, veiled(alpha, (g, x, y) => { R.walker(0, 0, a, way, v, 1.12, man); R.drawPerson(g, man, x, y, k, R.LOOKS[R.WRESTLER + (i * 5) % 8], mode, 1.12); }));
      if (i === 1) card(o, 'entry', 'The wrestlers come in', 'They walk behind the flags', [['Invited', 'The 60 best wrestlers of Switzerland'], ['White shirt', 'Gymnast'], ['Blue shirt', 'Sennenschwinger']], 'After this the first round begins.', 26, true);
    }
    if (D.carryAt(sec, ways, C)) {
      const o = spot(C.x, C.y, C.z), a = D.seen(C.tx, C.ty), looks = [winnerLook(), winnerLook(3), winnerLook(6)], { way, v, up } = C;
      put(o, 1.6, 3.4, (g, x, y) => R.drawCarried(g, x, y, k, mode, a, way, v, up, sec, looks)); card(o, 'winner', 'The winner', 'Two others carry him on their shoulders', [['Won at', clock(W)], ['Prize', 'The bull']], 'He won the last bout of the day.', 26, true);
    }
    if (lastBull && k > 2.4) {
      const { x: ex, y: ey, z, tx, ty, v, way, alpha, stage, since } = lastBull, a = D.seen(tx, ty), side = (d, w) => spot(ex + tx * d + ty * w, ey + ty * d - tx * w, z), b = side(0, 0), h = side(1.75, v ? 0.75 : 0.9);
      put(b, 1.9, 2.1, veiled(alpha, (g, x, y) => R.drawBull(g, x, y, k, mode, a, way, v, sec)));
      if (people) {
        put(h, 1, 2.1, veiled(alpha, (g, x, y) => {      // its handler, with the rope to the ring in its nose
          R.walker(0, 0, v ? a : a + PI * 0.86, way, v, 1.06, man, { load: v ? 0 : 0.6 }); const nx = X(b) - X(h) + Math.cos(a) * 1.7 * k, ny = Y(b) - Y(h) + (Math.sin(a) * 0.85 - 0.88) * k, hx = man[24] * k, hy = (man[25] * 0.5 - man[26] * R.RISE) * k;
          g.strokeStyle = mode === 'night' ? '#5a5244' : '#cdbb94'; g.lineWidth = Math.max(0.6, 0.035 * k); g.beginPath(); g.moveTo(x + nx, y + ny); g.quadraticCurveTo(x + (nx + hx) / 2, y + Math.max(ny, hy) + 0.25 * k, x + hx, y + hy); g.stroke(); R.drawPerson(g, man, x, y, k, R.FOLK.handler, mode, 1.06);
        }));
        if (stage === 'prize') { const cheer = events.some((e) => e.no >= 970); put(side(1.75, -0.8), 1, 2.3, veiled(ease((since - 2) / 1.5), (g, x, y) => { R.walker(0, 0, 1.5, 0, 0, 1.12, man, { arm: cheer ? 0.8 + 0.2 * Math.sin(sec * 5) : 0 }); R.drawPerson(g, man, x, y, k, winnerLook(), mode, 1.12); }), { nudge: 0.2 }); L.line.forEach((q, i) => put(q, 0.9, 2.1, veiled(ease((since - i * 0.4) / 1.5), (g, x, y) => R.drawGuest(g, x, y, k * 1.1, mode, R.WRESTLER + (i * 3 + 1) % 8, cheer && i % 3 ? (Math.floor(sec * 5 + i) & 1 ? R.SIT.clapA : R.SIT.clapB) : R.SIT.stand, PI / 2)), { free: q })); }
      }
      card(b, 'bull', 'The bull', { coming: 'On the way from the Stockengut', waiting: 'Standing next to the prizes', entering: 'Walking to the middle ring', prize: 'With the winner', leaving: 'Going home', home: 'Going home' }[stage], [['Prize for', 'The winner of the day']], 'The winner gets a bull with a wreath of flowers.', 24, true);
    }

    // the last helpers carry the planks away
    if (clear && people && sec < D.CLOSES - 60) for (let i = 0; i < 7; i++) {
      const long = 74, x = (sec + i * 21.3) / long, n = Math.floor(x), f = x - n, s = D.STANDS[TAKE_DOWN[Math.min(10, Math.floor((sec - D.DOWN) / 440))]], ca = Math.cos(s.a), sa = Math.sin(s.a), l = (part(i, n, 61) - 0.5) * s.w * 0.7, load = f < 0.52;
      const pts = [[s.p + ca * 1.6 - sa * l, s.q + sa * 1.6 + ca * l], s.q < 18 ? [i % 3 - 1, 20] : [i % 3 - 1, 24], [D.STACK_AT.p + (part(i, n, 62) - 0.5) * 3, D.STACK_AT.q - 1.8]], [A, H, E] = pts, l1 = Math.hypot(H[0] - A[0], H[1] - A[1]), l2 = Math.hypot(E[0] - H[0], E[1] - H[1]);
      const go = load ? Math.min(1, f / 0.48) : 1 - Math.min(1, (f - 0.54) / 0.44), d = go * (l1 + l2), j = d < l1 ? 0 : 1, w = j ? (d - l1) / l2 : d / l1, S = pts[j], T = pts[j + 1], a = Math.atan2(T[1] - S[1], T[0] - S[0]) + (load ? 0 : PI), v = go > 0 && go < 1 ? 1.1 : 0;
      put(fixed(S[0] + (T[0] - S[0]) * w, S[1] + (T[1] - S[1]) * w), 2.4, 2.1, (g, x2, y2) => R.drawPlank(g, x2, y2, k, mode, a, d * (load ? 1 : -1) + 100, v, load));
    }

    // what one can tap
    card(L.middle, 'main', 'Kilchberger Schwinget', stageOf(sec, W), [['First held', '1927, founded by Dr. Emil Huber'], ['Here since', '1932'], ['Wrestlers', 'The 60 best of Switzerland, by invitation'], ['Tickets', 'Go to the wrestling clubs'], ['Real one', 'Every six years']], 'Swiss wrestling at the Stockengut. In this model it takes place every year on the first Saturday of September.', 34);
    if (k > 3.6) L.rings.forEach((o, i) => { if (!busy[i]) return; D.boutsAt(sec, i, bouts); const b = bouts[0], what = bodiesAt(b, sec - b.t0, 0, 0, BIG, state, pair).what, last = i === 0 && sec >= D.FINAL; card(o, `ring${i}`, last ? 'Schlussgang, the last bout' : NAMES[i], bouts[1] ? SAYS.in : SAYS[what], [['Ring', 'Sawdust, 14 m across'], ['Judges', 'One in the ring, two at the table']], 'Whoever lands on his back in the sawdust loses. The winner then brushes the sawdust off the other one.', 30); });
    return list;
  }

  function stageOf(t, W) {
    if (t < hm(7)) return 'Everything is set up'; if (t < D.MARCH) return 'People are arriving'; if (t < D.MARCH + 170) return 'The wrestlers come in'; const r = D.roundAt(t); if (r >= 0) return `Round ${r + 1}`;
    if (inside(t, D.LUNCH)) return 'Lunch break'; if (t >= D.FINAL && t < W + 10) return 'The last bout, called Schlussgang'; if (t > W && t < D.PRIZE - 100) return 'The winner is carried round the ring'; if (t >= D.PRIZE - 100 && t < D.HOME) return 'Prize giving';
    return t >= D.DOWN ? 'The helpers are clearing up' : t >= D.HOME ? 'People are going home' : t > hm(15, 38) ? 'Break before the last bout' : 'Break';
  }

  /** Two in the grip: whoever is nearer to the viewer covers the other; sawdust flies when they land and when it is brushed off. */
  function drawPair(g, x, y, k, mode, s) {
    const deep = (o) => (o[1] + o[4]) * 0.866 + (o[2] + o[5]) * 0.5, first = deep(s.B[0]) < deep(s.B[1]) ? 0 : 1, dust = mode === 'night' ? '#8d8672' : '#f0dca4', { b, t } = s;
    R.paintShade(g, [{ o: s.B[0], x, y }, { o: s.B[1], x, y }], k, mode, 1.12);
    for (const n of [first, 1 - first]) {
      const o = s.B[n]; R.paintBody(g, o, x, y, k, s.look[n], mode, 1.12);
      if (b.win >= 0 && n !== b.win && t > b.lands && k > 10 && o[52] < 0.35 && s.what !== 'throw' && s.what !== 'hold') {      // sawdust on his back, less with every stroke
        const left = t < b.brush ? 1 : Math.max(0, 1 - (t - b.brush - 0.8) / 4.2), dots = Math.ceil(9 * left); g.fillStyle = dust;
        for (let i = 0; i < dots; i++) { const f = 0.1 + 0.85 * part(i, b.no, 71), w = (part(i, b.no, 72) - 0.5) * 0.3, at = (j) => o[j] + (o[3 + j] - o[j]) * f + (o[9 + j] - o[18 + j]) * w; g.beginPath(); g.ellipse(x + at(0) * k, y + (at(1) * 0.5 - at(2) * R.RISE) * k, 0.05 * k, 0.035 * k, 0, 0, TAU); g.fill(); }
      }
    }
    if (b.win < 0) return; const l = t - b.lands, lose = s.B[1 - b.win];
    if (l > 0 && l < 1.3) R.drawDust(g, x + lose[3] * k, y + lose[4] * 0.5 * k, k, l / 1.3, mode, b.no, 1.3);
    if (s.dust > 0) { const f = s.dust, was = g.globalAlpha, z = Math.max(1, 0.045 * k); g.fillStyle = dust; g.globalAlpha = was * (1 - f * f); for (let i = 0; i < 7; i++) { const d = (part(i, Math.floor(t * 1.35), 73) - 0.5) * 0.5; g.fillRect(x + (lose[3] + d * (1 + f)) * k, y + (lose[4] * 0.5 - (1.15 - 0.25 * part(i, 1, 74)) * (1 - f * f) * R.RISE) * k, z, z); } g.globalAlpha = was; }
  }

  /** Paints the rows anew in which somebody has moved: a few in every picture, in turn, and puts their stands together again. */
  function paintCrowd(stands, k, mode, tSec) {
    const kk = R.sizeOf(k), rows = []; for (const st of stands) for (const r of st.rows) rows.push([r, st]);
    const n = rows.length, end = performance.now() + 2; const first = rows.some(([r]) => !r.pic || r.pic.kk !== kk || r.pic.mode !== mode); let left = first ? 5 : 1, tries = 0;
    if (!first && tSec >= paced && tSec < paced + 0.12) return; paced = tSec;
    while (left > 0 && tries++ < n) {
      const [r, st] = rows[next++ % n], stale = !r.pic || r.pic.kk !== kk || r.pic.mode !== mode || r.wet !== wet; if (!stale && (r.sec === sec || (tSec >= r.done && tSec - r.done < (r.lively ? 0.18 : 0.8)))) continue;
      let moved = stale; r.lively = events.some((v) => sec - v.t < v.long + 1.2 && Math.hypot(v.p - r.p, v.q - r.q) < v.big * 78);
      for (let j = 0; j < r.codes.length; j++) { const c = D.mood(r, j, sec, events, R.SIT); if (c !== r.codes[j]) { r.codes[j] = c; moved = true; } }
      r.done = tSec; r.sec = sec; r.wet = wet; if (!moved) continue;
      R.paintRow(r, k, mode, (i) => r.codes[i], (i) => { const w = r.who[i]; return wet && w.look < 0.85 ? R.DRY + Math.floor(w.hue * 5) : Math.floor(w.hue * R.DRY); }); st.fresh = true; left--; if (performance.now() > end) break;
    }
    for (const st of stands) if (st.fresh) { st.fresh = false; R.joinRows(st, st.rows); }
    crowd = 0; for (const st of stands) for (const r of st.rows) for (const c of r.codes) if (c >= 0) crowd++;
  }

  function getAudioSignals() {
    if (!on || !ways) return [];
    const L = places(), out = [], step = sec - heard, jump = step < -3 || step > 3, from = jump ? sec : heard; heard = sec;
    const put = (o, s) => out.push({ u: o.u, v: o.v, x: o.x, y: o.y, z: o.z + 1, ...s }), row = (block) => L.rows.find((r) => r.block === block).at;
    const full = sec < hm(7) ? 0 : sec < D.MARCH ? 0.3 + 0.7 * ((sec - hm(7)) / 3600) : sec < D.LEAVES ? 1 : Math.max(0, 1 - (sec - D.LEAVES) / 2200);
    if (full > 0.03) { put(row(0), { id: 'schwinget:crowd0', sound: 'people', level: 0.9 * full, rate: 1, loud: 78 }); put(inside(sec, D.LUNCH) ? L.tent : row(6), { id: 'schwinget:crowd1', sound: 'people', level: 0.8 * full, rate: 0.94, loud: 76 }); put(row(5), { id: 'schwinget:crowd2', sound: 'people', level: 0.7 * full, rate: 1.05, loud: 75 }); }
    if (D.MUSIC.some(([a, b]) => sec > a - 60 && sec < b)) put(L.horns[1], { id: 'schwinget:horn', sound: 'alphorn', soon: true });
    if (pace <= 0 || pace > 12 || step <= 0 || jump) { blown = blownAt(sec) + 1; return out; }
    if (pace < 1.6) for (; blown < BLOWN.length && BLOWN[blown].t <= sec + 0.7; blown++) put(L.horns[1], { id: 'schwinget:horn', sound: 'alphorn', shot: true, always: true, exact: true, wait: Math.max(0, BLOWN[blown].t - sec), variant: BLOWN[blown].v, rate: 1, level: 1 });
    for (const v of D.eventsAt(sec, events)) if (v.t + 0.35 > from && v.t + 0.35 <= sec && v.big > 0.35) {
      const o = fixed(v.p, v.q - 8); if (v.big > 0.5) put(o, { id: `schwinget:cheer${v.no % 3}`, sound: 'cheer', shot: true, exact: true, level: v.big, rate: 0.92 + 0.16 * part(v.no, 1, 81), loud: 90 });
      put(o, { id: `schwinget:clap${v.no % 3}`, sound: 'clap', shot: true, exact: true, wait: v.big > 0.5 ? 1.1 : 0.1, level: 0.6 + 0.4 * v.big, rate: 0.95 + 0.1 * part(v.no, 2, 81), loud: 84 });
      if (v.big > 0.7) for (let i = 0; i < 3; i++) put(L.rows[Math.floor(part(v.no, i, 82) * L.rows.length)].at, { id: `schwinget:bell${i}`, sound: 'cowbell', shot: true, wait: 0.5 + i * 0.37, level: 0.7 });
    }
    if (lastBull && lastBull.v && rnd() < step * 0.9) { project(lastBull.x, lastBull.y, lastBull.z, P); put({ u: P.u, v: P.v, x: lastBull.x, y: lastBull.y, z: lastBull.z }, { id: 'schwinget:bullbell', sound: 'cowbell', shot: true, level: 0.6 + 0.4 * rnd(), rate: 0.72 }); }
    if (sec > D.DOWN && sec < D.DOWN + 4850 && rnd() < step * 0.5) put(row(TAKE_DOWN[Math.min(10, Math.floor((sec - D.DOWN) / 440))]), { id: 'schwinget:hammer', sound: 'hammer', shot: true, level: 0.5 + 0.4 * rnd(), rate: 0.9 + 0.2 * rnd() });
    return out;
  }

  return {
    id: 'schwinget', name: 'Kilchberger Schwinget', category: 'events', layers: ['ground_y', 'overlay'], priority: 38, enabledByDefault: true,
    init() { town = null; ways = null; cards = []; }, update, getDrawables, getGround, getInspectables: () => cards, getAudioSignals,
    getLivingCounts: () => ({ schwingetCrowd: on && ways ? crowd : 0 }),
    getFollowTarget: (kind) => { if (kind !== 'schwinget' || !on) return null; const o = places().middle; return { wx: o.u * 27971, wy: o.v * 12293 }; },
  };
}
