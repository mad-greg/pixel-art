/**
 * The Dorffest Kilchberg on the school grounds by the Alte Landstrasse: three days of August, from the first tent peg to the last plank on the lorry.
 *
 * sim/dorffest.js says what is where and when, render/dorffest.js draws. This file puts both together and lets the festival live from the town: as many guests are
 * drawn as residents and visitors have gone there according to town/days.js. Guests are painted in groups, and a group is painted anew only when somebody in it moves.
 */
import * as F from '../../sim/dorffest.js?v=33.13';
import * as R from '../../render/dorffest.js?v=33.13';
import * as S from '../../render/schwinget.js?v=33.13';
import { BAR, WALTZ, tuneAt } from '../../sound/fest.js?v=33.13';
import { project } from '../../town/net.js?v=33.13';
import { townOf } from '../../town/town.js?v=33.13';
import { drawSmokePuffs } from '../draw.js?v=33.13';

const POOLS = ['255,196,110', '255,140,190', '130,180,255', '255,170,220'], { part, clamp01, ease } = F, BPS = 2;
const fixed = (p, q, z = F.groundAt(p, q)) => { const [x, y] = F.toTown(p, q), o = {}; project(x, y, z, o); return { p, q, x, y, z, u: o.u, v: o.v, d16: o.d16 }; };
const hm = (T) => { const s = ((T % F.DAY) + F.DAY) % F.DAY; return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`; };
let PLACES = null;
function places() {
  if (PLACES) return PLACES; const at = (o) => fixed(o.p, o.q), wide = (o, d) => ({ ...at(o), near: fixed(o.p, o.q + d).d16 }), keys = (n) => Array.from({ length: n }, () => ({}));
  F.GROUPS.forEach((g) => Object.assign(g, { at: fixed(g.p, g.q), codes: new Int8Array(g.all.length).fill(-2), alphas: new Float32Array(g.all.length), done: -99, seen: -999 }));
  return (PLACES = {
    middle: fixed(-40, 14), stage: wide(F.STAGE, 3), tent: wide(F.TENT, 5), cars: wide(F.CARS, 5), horses: wide(F.HORSES, 5), jet: at(F.JET), church: at(F.CHURCH), bungee: at(F.BUNGEE), goal: at(F.GOAL), tank: at(F.TANK), engine: at(F.ENGINE), stands: F.STANDS.map(at), high: F.HIGH_TABLES.map(at),
    chairs: F.CHAIRS.map(at), poles: F.POLES.map(at), stack: at(F.STACK), lorry: at(F.LORRY), sand: at(F.SAND), chains: F.CHAINS.map(([a, b]) => { const A = at(F.POLES[a]), B = at(F.POLES[b]); return { ...A, dl: F.POLES[b].p - F.POLES[a].p, dw: F.POLES[b].q - F.POLES[a].q, dz: B.z - A.z, low: Math.max(A.v, B.v), near: (F.POLES[b].q > F.POLES[a].q ? B : A).d16 }; }),
    inside: F.GROUPS.filter((g) => g.kind === 'inside'), outside: F.GROUPS.filter((g) => g.kind !== 'inside' && g.kind !== 'chairs'), beach: F.GROUPS.find((g) => g.kind === 'chairs'), smoke: keys(1)[0],
    all: F.toTown(-25, 0),
  });
}
/** What the roofs hide of the houses behind them, as parts of the picture. */
let covers = null;
const COVERS = () => { if (!covers) { const L = places(), A = L.middle, B = fixed(A.p + 10, A.q, A.z), C = fixed(A.p, A.q + 10, A.z), du = (B.u - A.u) / 10, dv = (C.v - A.v) / 5; covers = [[L.cars, 9.7, -8.7, -3.4], [L.tent, 10, -6.4, -3], [L.stage, 6, -6.6, -3]].flatMap(([o, w, a, b]) => Array.from({ length: 6 }, (_, i) => { const l = -w + ((2 * w) / 6) * i, m = l + (2 * w) / 6, t = (F.TS * (l + m)) / 4; return [o.u + l * du, o.v + (a + t) * dv, o.u + m * du, o.v + (b + t) * dv]; })); } return covers; };

export function createDorffestPlugin() {
  let town = null, T = null, T0 = 0, t0 = 0, pace = 1, pace0 = 1, n = 0, want = 0, wet = false, cards = [], next = 0, frame = 0, counted = -9, heard = 0, shown = 0, begun = 0, played = -1, waltz = -1, bumped = 0, there = 0;
  const HORSE = {}, JETR = {}, W = {}, SEAT = {}, SPOT = {}, lookOf = (w) => (wet && w.look < 0.8 ? S.DRY + Math.floor(w.hue * 5) : Math.floor(w.look * S.DRY));

  /** How many residents and visitors are at the festival now, by the town's own plans; after midnight, when its day begins anew, the late guests of the evening. */
  function countThem() {
    there = 0; if (!town || !town.life) return;
    for (const list of [town.life.people, town.life.guests || []]) for (const me of list) if (me.state === 'indoor' && typeof me.place === 'string' && me.place.startsWith('+Dorffest')) there++;
  }
  function update(dt, ctx) {
    const c = ctx.clock || {}, was = T, now = c.clockMode === 'deterministic' ? null : F.festTime(c);
    if (now === null) { if (T !== null) { ctx.shared.coveredWindows = null; ctx.shared.schoolTaken = false; T = null; n = 0; cards = []; S.forget(); for (const g of F.GROUPS) { g.pic = null; if (g.codes) g.codes.fill(-2); } } return; }
    ctx.shared.coveredWindows = F.built(F.CARS, now, 1500) > 0.5 ? COVERS() : null; ctx.shared.schoolTaken = now > F.UP + 3 * 3600 && now < F.DOWN + 3600; town = townOf(ctx); pace = Number.isFinite(c.speedMultiplier) ? c.speedMultiplier : 1;
    if (T === null || pace !== pace0 || Math.abs(now - T0 - (ctx.tSec - t0) * pace) > 1.2 * Math.max(1, Math.abs(pace))) { pace0 = pace; T0 = now; t0 = ctx.tSec; }
    T = T0 + (ctx.tSec - t0) * pace; const w = ctx.weather || {}; wet = w.condition === 'rain' || w.condition === 'storm' || w.condition === 'snow';
    if (Math.abs(ctx.tSec - counted) > 0.9 || was === null) { counted = ctx.tSec; countThem(); }
    F.rideAt(F.openAt(T) >= 0 ? T : 0, F.CAROUSEL.run, F.CAROUSEL.rest, 0.52, HORSE); const open = F.openAt(T), late = open >= 0 && T >= (open + 1) * F.DAY; want = open < 0 ? 0 : late ? 160 * F.curve(T) : Math.max(there, 14 * F.curve(T));
    if (was === null) begun = ctx.tSec; const jump = was === null || (there && ctx.tSec - begun < 12 && Math.abs(want - n) > 12) || Math.abs(T - was) > 30 + 3 * Math.abs(pace); n = jump ? want : n + Math.max(-1, Math.min(1, want - n)) * Math.min(Math.abs(want - n), Math.max(0.02, Math.abs(T - was)) * 1.6);
  }
  const full = () => clamp01(n / 170);
  const busyAt = (T) => F.openAt(T) >= 0;

  function getGround(ctx) {
    if (T === null) return null; const { mode, worldW, worldH, wScale } = ctx, L = places(), sand = F.built(F.STANDS[6], T, 900) > 0.5;
    return { key: `dorffest${sand ? 1 : 0}`, paint(g, scale, ox, oy, rect = null) { if (!sand) return; const o = L.sand, x = ox + o.u * worldW * scale, y = oy + o.v * worldH * scale, k = 4 * wScale * scale; if (rect && (x + 9 * k < rect.x0 || x - 9 * k > rect.x1 || y + 4 * k < rect.y0 || y - 4 * k > rect.y1)) return; R.drawSand(g, x, y, k, mode); } };
  }

  /** What everybody in a group does and how much they are there; paints the group anew when that has changed. */
  function refresh(o, kk, k, mode, beat, furniture, sec) {
    const stale = !o.pic || o.pic.kk !== kk || o.pic.mode !== mode || o.wet !== wet; let moved = stale; const dance = o.kind === 'dance', b = dance ? Math.floor(beat) : 0, outside = o.kind !== 'inside';
    for (let i = 0; i < o.all.length; i++) {
      const w = o.all[i], dry = !wet || (outside ? part(w.no, 7, 61) < 0.3 : true); let a = dry ? Math.round(F.here(outside || !wet ? w.no : w.no * 0.5, n) * 5) / 5 : 0; if (dance && beat < 0 && w.hue > 0.45) a = 0;
      const c = a > 0 ? R.moodOf(w, T, dance ? beat : -1, part) : -1; if (c !== o.codes[i] || a !== o.alphas[i]) { o.codes[i] = c; o.alphas[i] = a; moved = true; }
    }
    if (dance && b !== o.beat) { o.beat = b; moved = true; }
    o.wet = wet; o.done = sec; if (!moved) return false; R.paintGroup(o, k, kk, mode, o.codes, o.alphas, lookOf, dance ? beat : -1, furniture); return true;
  }
  function paintCrowd(seen, k, mode, sec, beat) {
    const kk = S.sizeOf(k), N = seen.length; if (!N) return; const end = performance.now() + (frame < 4 ? 40 : 2); let first = frame < 4;
    for (let i = 0; i < N; i++) { const o = seen[(next + i) % N], stale = !o.pic || o.pic.kk !== kk || o.pic.mode !== mode; if (!stale && sec >= o.done && sec - o.done < (o.kind === 'dance' && beat >= 0 ? 0.14 : 0.5 + 0.05 * (o.id % 8))) continue; const did = refresh(o, kk, k, mode, beat, o.table && o.kind !== 'high' ? (g, x, y, q) => R.drawBench(g, x, y, q, mode, o.table.no) : o.kind === 'high' ? (g, x, y, q) => R.drawHighTable(g, x, y, q, mode, o.table.no) : null, sec); if (did && !first && performance.now() > end) { next = (next + i + 1) % N; return; } }
    next = (next + 1) % N;
  }

  function getDrawables(cam, ctx) {
    cards = []; if (T === null) return [];
    const { depthMgr, worldW, worldH, wScale, tSec } = ctx, mode = ctx.mode === 'night' && F.openAt(T) >= 0 ? 'lamp' : ctx.mode, k = 4 * wScale * cam.scale, m = 4 * wScale, list = [], L = places(), X = (o) => ctx.toX(o.u), Y = (o) => ctx.toY(o.v);
    if (!ctx.inView(X(L.middle), Y(L.middle), 90 * k)) { frame = 0; return []; }
    frame++; S.startPicture(frame < 4 ? 60 : 8);
    const put = (o, r, up, draw, { nudge = 0, free = o, always = false, down = 0, near = o.d16, high = 0 } = {}) => {
      const sx = X(o), sy = Y(o); if (!ctx.inView(sx, sy, (r + up) * k)) return false; const wx = o.u * worldW, wy = o.v * worldH, bounds = { ex: r * m, eyUp: (up * 0.8 + r * 0.5) * m, eyDn: Math.max(down, r * 0.5) * m };
      list.push({ layer: 'ground_y', sortY: wy + nudge * m, depthMasked: !always && !!depthMgr && !(free && depthMgr.neverCovered(free, wx, wy, bounds, near, worldW, worldH)), wx, wy, bounds, d16: near, extraVertPx: 2 + high * 3.5, cover: free, draw: (g) => draw(g, sx, sy) }); return true;
    };
    const veiled = (a, f) => (g, x, y) => { if (a >= 0.995) { f(g, x, y); return; } if (a <= 0.01) return; const was = g.globalAlpha; g.globalAlpha = was * a; f(g, x, y); g.globalAlpha = was; };
    const card = (o, id, title, sub, specs, story, r = 26) => cards.push({ kind: 'municipal_event', id: `dorffest:${id}`, wx: o.u * worldW, wy: o.v * worldH, radiusCss: r, title, sub, specs, story, egg: 'dorffest' });
    const there = (o, long) => F.built(o, T, long), step = (b, a, z) => clamp01((b - a) / (z - a)), on = busyAt(T), people = k > 2.4, show = on ? F.showAt(T) : null, plays = !!show && !show.rest && tuneAt(T - show.from) >= 0, beat = plays ? (T - show.from) * BPS : -1, crowd = full();
    const day = T < F.READY || T > F.DOWN;

    if (!ctx.groundKept) { const f = getGround(ctx); if (f) list.push({ layer: 'ground_y', sortY: -9e8, draw: (g) => f.paint(g, cam.scale, ctx.toX(0), ctx.toY(0)) }); }

    // at night the lamps shine on the asphalt
    if (mode === 'lamp') for (const [o, r, a, c] of [[L.stage, 11, 0.34, 0], [L.tent, 13, 0.3, 0], [L.cars, 12, 0.3, 1], [L.jet, 11, 0.32, 2], [L.horses, 9, 0.3, 0], [L.sand, 9, 0.26, 0], [L.stands[0], 7, 0.3, 0], [L.stands[1], 7, 0.3, 0], [L.stands[2], 7, 0.3, 0], [L.stands[3], 6, 0.26, 3]]) put(o, r, 1, (g, x, y) => R.drawPool(g, x, y + 2.4 * k, k, r, POOLS[c], a), { nudge: -999, always: true });

    // who sits, queues, dances and watches
    const seen = []; if (people && n > 0.2 || !day) for (const o of L.outside) { if (o.table && there(o.table, 60) < 1) continue; if (ctx.inView(X(o.at), Y(o.at), 5 * k)) seen.push(o); }
    const tentIn = ctx.inView(X(L.tent), Y(L.tent), 16 * k), tent = there(F.TENT, 4200); if (tentIn && tent > 0.9) seen.push(...L.inside); if (!day) seen.push(L.beach);
    paintCrowd(seen, k, mode, tSec, beat);
    for (const o of seen) if (o.kind !== 'inside' && o.kind !== 'chairs' && o.pic) put(o.at, 3, 2.4, (g, x, y) => R.layGroup(g, o, x, y, k), { nudge: o.kind === 'dance' ? 0.6 : 0 });

    // stage, tent
    const stage = there(F.STAGE, 3600); if (stage > 0) put(L.stage, 8, 7, ((g, x, y) => {
      veiled(step(stage, 0, 0.4), () => R.drawDeck(g, x, y, k, mode, on))(g); if (show && people) { if (show.kind === 'band') R.drawBand(g, x, y, k, mode, show.rest || !plays ? 0 : Math.floor(beat * 4) % 8); else R.drawBrass(g, x, y, k, mode, Math.floor(Math.max(0, beat) * 2), plays); }
      if (show) R.drawBeams(g, x, y, k, mode, show.rest ? 0 : Math.max(0, beat), show.kind === 'band' ? 1 : 0.45); veiled(step(stage, 0.6, 1), () => R.drawDeckRoof(g, x, y, k, mode, on))(g);
    }), { nudge: 2.6 * 0.5, near: L.stage.near, high: 5 });
    if (tent > 0) put(L.tent, 13, 7, ((g, x, y) => { veiled(step(tent, 0, 0.35), () => R.drawHallBack(g, x, y, k, mode, on))(g); if (tent > 0.9) for (const o of L.inside) if (o.pic) R.layGroup(g, o, x + (o.p - F.TENT.p) * k, y + (o.q - F.TENT.q) * 0.5 * k, k); veiled(step(tent, 0.55, 0.9), () => R.drawHallRoof(g, x, y, k, mode, on, T))(g); }), { nudge: 2.4, near: L.tent.near, high: 4 });

    // rides
    const cars = there(F.CARS, 4800), cr = there(F.HORSES, 4200), jr = there(F.JET, 3600); let game = null;
    if (cars > 0) { put(L.cars, 11, 7, ((g, x, y) => {
      veiled(step(cars, 0, 0.25), () => R.drawFloor(g, x, y, k, mode, on))(g); if (cars > 0.7) { game = on ? F.carsAt(T) : null; const all = game ? game.cars : F.carsAt(0).cars.map((c, i) => ({ ...c, x: -7 + i * 2.3, y: 3.3, a: -1.57, on: false })); const h = 0.35 * S.RISE * k;
        const X = (l, w) => x + (F.TC * l - F.TS * w) * k, Y = (l, w) => y + (F.TS * l + F.TC * w) * 0.5 * k;
        for (const c of [...all].sort((a, b) => F.TS * (a.x - b.x) + F.TC * (a.y - b.y))) if (cars >= 0.72 + c.i * 0.035) { const o = game ? F.parked(c, game.x, SPOT) : c; R.drawBumper(g, X(o.x, o.y), Y(o.x, o.y) - h, k, mode, o.a + F.TILT, c.i, game && F.driver(c, game.x, game.n, SEAT).sits); }
        if (game && people && game.x > F.BUMPER.run) for (const c of all) {      // out of the car and over the edge, or the other way
          const w = F.driver(c, game.x, game.n, SEAT).walks; if (w < 0) continue; const o = F.parked(c, game.x, SPOT), l = o.x + 0.5 + ((-7 + c.i * 2.3) - o.x) * w, d = o.y + (6.3 - o.y) * w, was = g.globalAlpha;
          g.globalAlpha = was * clamp01((1 - w) * 5); S.drawGoing(g, X(l, d), Y(l, d) - h * clamp01((5.4 - d) * 3), k, mode, (c.i * 5 + 2) % S.DRY, (SEAT.next ? -1.57 : 1.57) + F.TILT, (SEAT.next ? 1 - w : w) * (6.3 - o.y)); g.globalAlpha = was;
        }
        if (game) for (const b of game.bumps) { const f = (game.x - b[0]) / 0.32; if (f >= 0 && f < 1 && b[3] > 0.3) R.drawSpark(g, x + (F.TC * b[1] - F.TS * b[2]) * k, y + (F.TS * b[1] + F.TC * b[2]) * 0.5 * k - h - 0.5 * k, k, f); } }
      veiled(step(cars, 0.35, 0.65), () => R.drawFloorRoof(g, x, y, k, mode, on, T))(g);
    }), { nudge: 2.4, near: L.cars.near, high: 4 }); }
    if (cr > 0) { put(L.horses, 6, 7, ((g, x, y) => R.drawCarousel(g, x, y, k, mode, HORSE.a, F.CAROUSEL.seats, F.CAROUSEL.R, (i) => on && people && F.taken(1, HORSE.n, i, 0.25 + 0.65 * crowd), on, T, cr)), { nudge: 2.4, near: L.horses.near, high: 5 }); }
    if (jr > 0) { F.rideAt(on ? T + 60 : 0, F.JETS.run, F.JETS.rest, 0.62, JETR); put(L.jet, 8, 6, ((g, x, y) => R.drawJets(g, x, y, k, mode, JETR.a, JETR.v, F.JETS.seats, F.JETS.R, (i) => on && people && F.taken(2, JETR.n, i, 0.2 + 0.65 * crowd), on, T, jr)), { nudge: 3 }); }
    // the small ones sleep earlier than the grown-ups
    const kids = on && !wet && T % F.DAY > 8 * 3600 && T % F.DAY < 21.8 * 3600 && n > 8;
    { const a = there(F.CHURCH, 900); if (a > 0) put(L.church, 5, 8, veiled(a, (g, x, y) => R.drawBouncy(g, x, y, k, mode, kids && people ? [0, 1, 2, 3, 4].slice(0, 2 + Math.round(3 * crowd)).map((i) => F.hop(T, i)) : null)), { nudge: 1 }); }
    { const a = there(F.BUNGEE, 900); if (a > 0) put(L.bungee, 5.5, 7, veiled(a, (g, x, y) => R.drawBungee(g, x, y, k, mode, [0, 1, 2].map((i) => { if (!kids || !people) return null; const c = Math.floor(T / 100 + i * 0.37), f = (T / 100 + i * 0.37) - c; if (f < 0.12 || part(i, c, 33) > 0.35 + crowd) return null; const h = F.hop(T, 20 + i, 2.3) * ease((f - 0.12) * 8) * ease((1 - f) * 10); return [h, h > 0.45 && part(i, Math.floor(T / 7), 34) < 0.35 ? 0.5 * Math.sin(T * 2.2 + i) : 0]; }))), { nudge: 0.6 }); }
    { const a = there(F.GOAL, 600); if (a > 0) put(L.goal, 4, 4, veiled(a, (g, x, y) => R.drawGoal(g, x, y, k, mode, F.shotAt(T), kids && people)), { nudge: 1.2 }); }
    { const a = there(F.TANK, 900), dive = on && T % F.DAY > 13 * 3600 && T % F.DAY < 21 * 3600 && (T / 60) % 30 < 20; if (a > 0) put(L.tank, 3, 4.2, veiled(a, (g, x, y) => R.drawTank(g, x, y, k, mode, T, dive && people))); if (a > 0 && dive) card(L.tank, 'tank', 'Diving tank', 'Somebody is trying on the diving gear', [], 'Here you can dive without the lake. The divers of the village help with the bottle and the mask.', 22); }
    { const a = there(F.ENGINE, 60); if (a > 0) put(L.engine, 5.5, 4.4, veiled(a, (g, x, y) => R.drawEngine(g, x, y, k, mode, T, on)), { nudge: 0.5 }); }

    // stands, tables, chairs, the beach
    L.stands.forEach((o, i) => { const s = F.STANDS[i], a = there(s, 700), sells = on && !(s.kind === 'crafts' && T % F.DAY > 20.5 * 3600) && !(s.kind === 'ice' && T % F.DAY < 6 * 3600); if (a <= 0) return; put(o, 3.4, 5, veiled(a, (g, x, y) => R.drawStall(g, x, y, k, mode, s.kind, sells, T)), { nudge: 0.6 }); if (sells && k > 3) card(o, `stand-${s.kind}`, s.name, s.by, [], s.kind === 'bar' ? 'A bar with sand and deck chairs, in the middle of the village.' : 'The clubs of the village sell food and drinks here. That pays for a part of their year.', 20); });
    if (on) put(L.stands[0], 5, 7, (g, x, y) => drawSmokePuffs(g, x - 0.4 * k, y - 0.6 * k, k * 0.25, tSec, ctx.wind, { count: 6, rate: 0.16, drift: 14, rise: 18, baseSz: 1.5, growSz: 5, alpha: ctx.mode === 'night' ? 0.2 : 0.36, isNight: ctx.mode === 'night', isSunset: mode === 'sunset' }), { nudge: 1.4, free: L.smoke });
    const chairs = there(F.STANDS[6], 900); if (chairs > 0) L.chairs.forEach((o, i) => put(o, 1, 1.4, veiled(chairs, (g, x, y) => R.drawChair(g, x, y, k, mode, i)), { nudge: -0.25 }));
    if (chairs > 0 && L.beach.pic) put(L.beach.at, 6, 2, (g, x, y) => R.layGroup(g, L.beach, x, y, k), { nudge: 0.3 });

    // bulbs from pole to pole
    const poles = clamp01(there({ up: 120, down: 180 }, 1200)); if (poles > 0) { L.poles.forEach((o) => put(o, 2, 5, veiled(poles, (g, x, y) => R.drawPole(g, x, y, k, mode)))); if (poles > 0.6) L.chains.forEach((o, i) => { const mid = { u: o.u, v: o.v, d16: o.d16 }; put(o.mid || (o.mid = mid), Math.abs(o.dl) + 1, 6 + Math.abs(o.dw) * 0.5, (g, x, y) => R.drawChain(g, x, y, k, mode, i, o.dl, o.dw, o.dz, on), { nudge: ((o.low - o.v) * worldH) / m + 1.5, down: Math.max(0, o.dw * 0.5) + 1, near: o.near }); }); }

    // everybody who strolls over the grounds
    if (people && n > 0.5 && on) for (const s of F.STROLLERS) {
      const a0 = F.here(s.no, n); if (a0 <= 0 || (wet && part(s.no, 7, 61) > 0.4)) continue; F.strollerAt(s, T, W); const o = fixed(W.p, W.q), a = W.a, way = W.way, stands = W.stands, look = lookOf({ look: s.look, hue: s.pause }), al = a0 * W.alpha, mate = s.mate && !stands;
      put(o, 1, 2, veiled(al, (g, x, y) => { if (stands) S.drawGuest(g, x, y, k, mode, look, part(s.no, Math.floor(T / 5), 8) < 0.5 ? S.SIT.talk : S.SIT.stand, a); else S.drawGoing(g, x, y, k, mode, look, a, way); }), { free: null });
      if (mate) { const c = fixed(W.p - Math.sin(a) * 0.65, W.q + Math.cos(a) * 0.65); put(c, 0.8, 1.6, veiled(al, (g, x, y) => S.drawGoing(g, x, y, k * 0.68, mode, lookOf({ look: (s.look * 7) % 1, hue: 0.4 }), a, way * 1.45, k)), { free: null }); }
    }

    // helpers: from the lorry to whatever is being built, and back
    const works = T < F.READY - 600 ? T > F.UP && ((T + F.DAY) % F.DAY) > 7 * 3600 && ((T + F.DAY) % F.DAY) < 18 * 3600 && (T < F.UP + 11 * 3600 || (T > 15 * 3600 && T < 16.9 * 3600)) : T > F.DOWN;
    if (works) {
      const away = T > F.DOWN; put(L.lorry, 5, 4, veiled(Math.min(ease((T - (away ? F.DOWN : F.UP)) / 60), away ? ease((F.GONE - 60 - T) / 60) : 1), (g, x, y) => R.drawLorry(g, x, y, k, mode)), { nudge: 0.6 }); put(L.stack, 3.6, 2, (g, x, y) => S.drawStack(g, x, y, k, mode, away ? 0.3 + 0.6 * clamp01((T - F.DOWN) / 9000) * clamp01((F.GONE - T) / 5000) : 0.8 * clamp01(1 - (T - F.UP) / 20000), F.TILT));
      if (people) for (let i = 0; i < 10; i++) { const h = helperAt(i, away); if (h) put(fixed(h.p, h.q), 2.4, 2.1, veiled(h.alpha, (g, x, y) => S.drawPlank(g, x, y, k, mode, h.a, h.way, h.v, h.load)), { free: null }); }
    }

    // what one can tap
    const next = F.nextShow(T), i = F.openAt(T);
    card(L.middle, 'main', 'Dorffest Kilchberg', T < F.READY ? (works ? 'The helpers are setting up' : 'Everything is ready for the festival') : T > F.DOWN ? 'The helpers are clearing up' : i < 0 ? 'Closed, it goes on later' : `Open until ${hm(F.OPEN[i][1])}`, [['Where', 'School grounds by the Alte Landstrasse'], ['Real one', '19 to 21 August 2027'], ['How often', 'Every two years, here every year']], 'The village festival on the last days of the summer holidays. The clubs of the village run it together.', 34);
    if (T > F.READY && T < F.DOWN) {
      card(L.stage, 'stage', show ? show.name : 'Stage', show ? (show.rest ? 'Short break' : 'They are playing') : next ? `Next music at ${hm(next.from)}` : 'The music is over', [], 'Early in the evening the village music plays, later a band plays for dancing.', 28);
      card(L.cars, 'cars', 'Dodgems', on ? 'The ride everybody bumps into' : 'Closed', [], 'The dodgems came back to the Dorffest in 2025.', 28);
      card(L.horses, 'carousel', 'Carousel', on ? (HORSE.on ? 'Going round' : 'Children are getting on') : 'Closed', [['Horses', String(F.CAROUSEL.seats)]], 'An old-fashioned carousel with wooden horses.', 26);
      card(L.jet, 'jets', 'Flying jets', on ? (JETR.on ? 'In the air' : 'People are getting on') : 'Closed', [['Jets', String(F.JETS.seats)]], 'A ride with small jets that go up and down.', 28);
      card(L.church, 'church', 'Bouncy church', kids ? 'Children are jumping' : 'Nobody is jumping now', [], 'A bouncy castle that looks like a church. The churches of the village brought it to the Dorffest.', 24);
      card(L.engine, 'fire', 'Fire engine', 'Children may sit inside', [], 'The fire brigade shows its engine.', 22);
    }
    return list;
  }
  const PARTS = [F.STAGE, F.TENT, F.CARS, F.HORSES, F.JET, F.BUNGEE, F.CHURCH, ...F.STANDS];
  function helperAt(i, away) {
    const base = away ? F.DOWN : F.UP, min = (T - base) / 60, on = PARTS.filter((o) => { const s = away ? o.down : o.up; return min > s - 12 && min < s + 34; }); const goal = on.length ? on[i % on.length] : PARTS[(i + Math.floor(min / 30)) % PARTS.length];
    const from = [F.LORRY.p + 1 + (i % 3), F.LORRY.q + 1.6], gx = goal.p + (part(i, goal.up, 91) - 0.5) * 8, gq = goal.q + (goal.q > 0 ? 4 : 5) * (i % 2 ? 1 : -0.6), via = goal.p > -34 && goal.q < 5 ? [F.on(-39, 12.6), F.on(-14, 12.6)].map((o) => [o.p, o.q]).concat([[-15.5, 2], [-15.5, -9]]) : [], pts = [from, ...via, [gx, gq]], s = [0]; for (let j = 1; j < pts.length; j++) s.push(s[j - 1] + Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]));
    const len = s[s.length - 1], v = 1.05, wait = 9, c = 2 * (len / v + wait), x = (T + i * c * 0.31 + 1e6 * c) % c, there = x > len / v && x < len / v + wait, back = x >= len / v + wait, home = x > 2 * len / v + wait, w = there ? len : back ? Math.max(0, len - (x - len / v - wait) * v) : x * v; let j = 1; while (j < s.length - 1 && s[j] < w) j++;
    const f = (w - s[j - 1]) / (s[j] - s[j - 1] || 1), a = pts[j - 1], b = pts[j], e = back ? -1 : 1; return { p: a[0] + (b[0] - a[0]) * f, q: a[1] + (b[1] - a[1]) * f, a: Math.atan2((b[1] - a[1]) * e, (b[0] - a[0]) * e), way: w, v: there || home ? 0 : 1, load: back !== away ? 0 : 1, alpha: 1 };
  }

  function getAudioSignals() {
    if (T === null) return []; const L = places(), out = [], step = T - heard, jump = step < -3 || step > 3 + 3 * Math.abs(pace), put = (o, s) => out.push({ u: o.u, v: o.v, x: o.x, y: o.y, z: o.z + 1.4, ...s }), on = busyAt(T), crowd = full(); heard = T;
    if (!on) { if ((T < F.READY || T > F.DOWN) && pace > 0 && pace < 12 && step > 0 && !jump) { const h = T < F.READY ? (T + F.DAY) % F.DAY : 0; if ((T > F.DOWN || (h > 7 * 3600 && h < 18 * 3600)) && part(Math.floor(T * 1.4), 1, 95) < 0.3 && Math.floor(T * 1.4) !== shown) put(L.stage, { id: 'dorffest:hammer', sound: 'hammer', shot: true, level: 0.5 + 0.4 * part(Math.floor(T), 2, 95), rate: 0.9 + 0.2 * part(Math.floor(T), 3, 95) }); shown = Math.floor(T * 1.4); } return out; }
    // people are heard as a crowd: three places with their own mix
    if (n > 5) { put(L.outside[1].at, { id: 'dorffest:crowd0', sound: 'crowd', level: 0.35 + 0.6 * crowd, rate: 0.97, loud: 66 + 10 * crowd }); put(L.tent, { id: 'dorffest:crowd1', sound: 'crowd', level: 0.3 + 0.6 * crowd, rate: 1.04, loud: 65 + 10 * crowd }); put(L.jet, { id: 'dorffest:crowd2', sound: 'crowd', level: 0.3 + 0.5 * crowd, rate: 1.1, loud: 64 + 9 * crowd }); out.push({ what: 'gathering', id: 'dorffest:kids', stays: true, u: L.horses.u, v: L.horses.v, n: Math.round(6 + 14 * crowd), young: T % F.DAY < 21.5 * 3600 ? 0.7 : 0.2 }); }
    const show = F.showAt(T); for (const v of show ? [show.kind] : []) put(L.stage, { id: 'dorffest:music', sound: `fest_${v}`, soon: true }); put(L.horses, { id: 'dorffest:waltz', sound: 'fest_waltz', soon: true });
    if (pace <= 0 || pace > 1.6 || jump) { played = waltz = -1; bumped = T; return out; }
    if (show) { const t = T - show.from + 0.6, i = Math.floor(t / BAR), v = show.rest || t >= show.to - show.from ? -1 : tuneAt(i * BAR); if (i !== played) { const late = t - 0.6 - i * BAR; if (v >= 0 && late < 0.08) put(L.stage, { id: `dorffest:music${i % 2}`, sound: `fest_${show.kind}`, shot: true, always: true, exact: true, wait: Math.max(0, -late), variant: v, rate: 1, level: 1 }); else if (v < 0 && played >= 0) put(L.outside[20].at, { id: 'dorffest:clap', sound: 'clap', shot: true, exact: true, level: 0.4 + 0.6 * crowd, rate: 1, loud: 82 }); played = i; } } else played = -1;
    if (HORSE.on) { const t = HORSE.x + 0.6, i = Math.floor(t / WALTZ); if (i !== waltz && t < F.CAROUSEL.run - 6) { const late = t - 0.6 - i * WALTZ; if (late < 0.08) put(L.horses, { id: `dorffest:waltz${i % 2}`, sound: 'fest_waltz', shot: true, always: true, exact: true, wait: Math.max(0, -late), variant: (HORSE.n + i) % 3, rate: 1, level: 1 }); waltz = i; } } else waltz = -1;
    const g = F.carsAt(T), c = F.BUMPER.run + F.BUMPER.rest, x0 = bumped - g.n * c; let k = 0; for (const b of g.bumps) if (b[0] > x0 && b[0] <= g.x && b[3] > 0.35 && k < 2) { k++; put(L.cars, { id: `dorffest:bump${k}`, sound: 'fest_bump', shot: true, level: 0.35 + 0.65 * b[3], rate: 0.85 + 0.3 * part(Math.floor(b[0] * 20), g.n, 96) }); }
    if ((x0 < 0.4 && g.x >= 0.4) || (x0 < F.BUMPER.run - 9 && g.x >= F.BUMPER.run - 9)) put(L.cars, { id: 'dorffest:horn', sound: 'fest_horn', shot: true, level: 1 }); bumped = T;
    return out;
  }
  return {
    id: 'dorffest', name: 'Dorffest Kilchberg', category: 'events', layers: ['ground_y', 'overlay'], priority: 38, enabledByDefault: true,
    init() { town = null; T = null; cards = []; }, update, getDrawables, getGround, getInspectables: () => cards, getAudioSignals, getLivingCounts: () => ({ dorffestGuests: T === null ? 0 : Math.round(n) }),
    getFollowTarget: (kind) => { if (kind !== 'dorffest' || T === null) return null; const o = places().middle; return { wx: o.u * 27971, wy: o.v * 12293 }; },
  };
}
