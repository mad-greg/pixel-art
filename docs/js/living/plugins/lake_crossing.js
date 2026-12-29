/**
 * The Seeüberquerung on the second Sunday of August: people gather at the Seebad, boats take them across the lake, and from about nine o'clock they come back
 * swimming, watched over by three boats and expected at the steps. Where everybody is follows from the time alone (../../sim/lake_crossing.js).
 */
import { BACK_AT, COUNT, GATE, HOLD, OPEN, SEATS, SHUT, START, SWIMMERS, WATCHERS, boatAt, guestsAt, isCrossingDay, landAt, sinceFinish, swimmerAt, watcherAt } from '../../sim/lake_crossing.js?v=27.0';
import { isStorm, smooth, uOf, vOf } from '../../sim/lake_events.js?v=27.0';
import { drawBuoy, drawCrossingBoat, drawFar, drawWading } from '../../render/lake_crossing.js?v=27.0';
import { drawSwimmer } from '../../render/bathers.js?v=27.0';
import { CLUB, RESCUERS, bather, drawFigure, onlooker, swimColours } from '../../render/lake_figures.js?v=27.0';
import { RISE, frameOf, indexOf } from '../../render/solid.js?v=27.0';

const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), clockName = (t) => `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
const DRY = SWIMMERS.map((p) => bather(p.i, 'robe')), WET = SWIMMERS.map((p) => bather(p.i, 'suit')), COLOUR = SWIMMERS.map((p) => swimColours(p.i)), CAP = COLOUR.map((c) => rgbOf(c.cap));
const LOOKS = WATCHERS.map((p) => (p.helps ? CLUB[2 + (p.i % 2)] : onlooker(p.look, false)));
const ABOUT = [['From', 'Küsnacht'], ['To', 'Seebad Kilchberg'], ['Distance', '1.8 km']];
const STORY = 'Every August the diving club Glaukos organises a swim across the lake. Boats take the swimmers to Küsnacht early in the morning, and then they swim 1.8 kilometres back to Kilchberg.';

export function createLakeCrossingPlugin() {
  let on = false, sec = 0, sec0 = 0, t0 = 0, pace = 1, pace0 = 1, cards = [], sim = null, calm = 1, seen = -1, heard = 0;
  const S = SWIMMERS.map(() => ({})), G = SWIMMERS.map(() => ({})), B = [{}, {}, {}, {}], W = WATCHERS.map(() => ({})), boats = [null, null, null, null];

  function tell(ctx) {                                                   // the other boats keep clear, and the ships wait at the pier
    const s = ctx.shared && ctx.shared.vesselSim, want = on ? s : null; if (want === sim) return;
    if (sim && sim.setGuests) { sim.setGuests(null, 'crossing'); if (sim.setHold) sim.setHold(null); }
    if (want && want.setGuests) { want.setGuests(guestsAt(), 'crossing'); if (want.setHold) want.setHold(HOLD); }
    sim = want || null;
  }
  function update(_dt, ctx) {
    const c = ctx.clock || {}, t = c.zurichSecOfDay, day = c.clockMode !== 'deterministic' && isCrossingDay(c) && t >= OPEN && t < SHUT, rough = day && isStorm(ctx.weather);
    if (!day) { on = false; seen = -1; } else {                          // when a storm comes up everybody is gone within some seconds
      if (seen < 0) calm = rough ? 0 : 1; else calm = Math.max(0, Math.min(1, calm + (rough ? -0.25 : 0.25) * Math.max(0, Math.min(1, ctx.tSec - seen))));
      seen = ctx.tSec; on = calm > 0;
    }
    tell(ctx);
    if (!on) { boats.fill(null); return; }
    pace = Number.isFinite(c.speedMultiplier) ? c.speedMultiplier : 1;
    if (pace !== pace0 || Math.abs(t - sec0 - (ctx.tSec - t0) * pace) > 1.2 * Math.max(1, Math.abs(pace))) { pace0 = pace; sec0 = t; t0 = ctx.tSec; }
    sec = sec0 + (ctx.tSec - t0) * pace;
    for (let i = 0; i < 4; i++) boats[i] = boatAt(i, sec, B[i]);
  }

  const faded = (g, a, draw) => { a *= calm; if (a >= 0.999) { draw(); return; } const was = g.globalAlpha; g.globalAlpha = was * a; draw(); g.globalAlpha = was; };
  const claps = (t, ph) => { const d = 0.07 + 0.06 * Math.abs(Math.sin(t * 6.4 + ph)); return [[0.34 + d, 1.05], [0.34 - d * 0.3, 1.05]]; };

  function getDrawables(cam, ctx) {
    cards = []; if (!on) return [];
    const { depthMgr, worldW, worldH, wScale, mode, tSec } = ctx, m = 4 * wScale, k = m * cam.scale, dpr = cam.dpr > 0 ? cam.dpr : 1, list = [], grow = Math.max(1, Math.min(2, 0.13 / Math.max(1e-4, cam.scale / dpr)));
    const X = (x) => ctx.toX(uOf(x)), Y = (y) => ctx.toY(vOf(y)), masks = !!(depthMgr && depthMgr.evalWalkerD16);
    const card = (id, title, sub, x, y, more = {}) => cards.push({ kind: 'boat', id: `crossing:${id}`, egg: 'lake_crossing', radiusCss: 9, title, sub, specs: ABOUT, ...more, wx: uOf(x) * worldW, wy: vOf(y) * worldH });
    const ashore = (x, y, draw) => { const wx = uOf(x) * worldW, wy = vOf(y) * worldH; list.push({ layer: 'ground_y', sortY: wy, depthMasked: masks, wx, wy, d16: masks ? depthMgr.evalWalkerD16(wx, wy, 407.6, worldW, worldH, false) : 0, extraVertPx: 3, bounds: { ex: 0.9 * m, eyUp: 2.3 * m, eyDn: 0.5 * m }, draw }); };
    const since = sinceFinish(sec), cheer = since < 9, next = SWIMMERS.find((p) => p.end > sec), left = SWIMMERS.filter((p) => p.end > sec).length;

    // ---- the swimmers in the water
    if (sec >= START) for (const p of SWIMMERS) {
      const q = swimmerAt(p, sec, S[p.i]); if (!q) continue;
      const x = X(q.x), y = Y(q.y), c = COLOUR[p.i];
      card(`swimmer:${p.i}`, 'Swimmer', `${Math.max(10, Math.round(q.left / 10) * 10)} m to go to the Seebad`, q.x, q.y, { moves: true, radiusCss: Math.max(9, Math.min(16, k / dpr)), specs: [...ABOUT, ['Started', clockName(START)]], story: STORY });
      if (!ctx.inView(x, y, 5 * k + 12)) continue;
      const a = q.alpha, far = k < 3.2 * Math.min(1.5, dpr);
      list.push({ layer: 'water', sortY: vOf(q.y) * worldH, draw: (g) => faded(g, a, () => (far ? drawFar(g, x, y, q.dx, q.dy, Math.max(k, 1.3 * dpr), (tSec + p.ph) * p.beat, CAP[p.i], mode) : drawSwimmer(g, x, y, q.dx, q.dy * 0.5, k, (tSec + p.ph) * p.beat, { cap: c.cap, suit: c.suit, mode }))) });
    }

    // ---- the boats and who sits in them
    const riders = [[], [], [], []];
    if (sec < START) for (const p of SWIMMERS) { const o = landAt(p, sec, G[p.i]); if (o && o.where === 'boat' && boats[p.trip.boat] && boats[p.trip.boat].trip === p.trip) riders[p.trip.boat].push(p); }
    for (let i = 0; i < 4; i++) {
      const q = boats[i]; if (!q) continue;
      const idx = indexOf(q.dx, q.dy), wx = uOf(q.x) * worldW, wy = vOf(q.y) * worldH, f = frameOf(cam, wx, wy, idx, wScale, grow), forward = f.c > 0 ? 1 : -1, rescue = i === 3, crew = rescue ? [[RESCUERS[0], -0.6, 0.35], [RESCUERS[1], -1.9, -0.4]] : q.guard ? [[CLUB[0], 1.05, 0], [CLUB[1], -1.6, 0]] : [[CLUB[i % 2], 1.05, 0]];
      if (ctx.inView(f.ox, f.oy, 26 * f.k)) list.push({ layer: 'water', sortY: wy, draw: (g) => faded(g, q.alpha, () => drawCrossingBoat(g, f, q, idx, tSec, mode, false, (c, bob) => {
        if (f.k < 2.4) return;
        const who = [...riders[i].map((p) => [WET[p.i], SEATS[p.seatNo][0], SEATS[p.seatNo][1], true]), ...crew.map(([look, l, w]) => [look, l, w, false])].map((r) => [f.s * r[1] + f.c * r[2], ...r]).sort((a, b) => a[0] - b[0]);
        for (const [, look, l, w, sit] of who) { const at = f.at(l, w, sit ? 0.72 : 0.42), looks = q.guard && !sit && l < 0; drawFigure(c, at[0], at[1] + bob, f.k, look, { face: looks ? (Math.sin(tSec * 0.21 + i) > 0 ? 1 : -1) : sit && w * f.c > 0 ? -forward : forward, sit, bare: true, hands: !sit && l > 0 && !rescue ? [[0.42, 0.95], [0.4, 0.9]] : undefined }, mode); }
      })) });
      const n = riders[i].length, r = Math.max(12, Math.min(34, (3.8 * k) / dpr));
      if (rescue) card('boat:3', 'Lake rescue boat', q.stage === 'guards' ? 'Watching over the swimmers' : 'On the way back', q.x, q.y, { moves: true, radiusCss: r });
      else card(`boat:${i}`, 'Boat for the swimmers', { comes: 'On the way to the Seebad', lies: `Taking swimmers on board${n ? `, ${n} are in` : ''}`, leaves: `Leaving for Küsnacht with ${n} swimmers`, crosses: `On the way to Küsnacht with ${n} swimmers`, guards: 'Watching over the swimmers', home: 'On the way back' }[q.stage], q.x, q.y, { moves: true, radiusCss: r, story: STORY });
    }

    // ---- the two buoys at the finish
    if (sec > START - 2400 && sec < BACK_AT) GATE.forEach(([gx, gy], n) => {
      const x = X(gx), y = Y(gy), a = Math.min(smooth((sec - START + 2400) / 4), smooth((BACK_AT - sec) / 4)); if (!ctx.inView(x, y, 3 * k + 6)) return;
      list.push({ layer: 'water', sortY: vOf(gy) * worldH, draw: (g) => faded(g, a, () => drawBuoy(g, x, y, Math.max(k, 1.2 * dpr), tSec, mode, n)) });
    });

    // ---- on land: before and after the swim
    if (sec < START || sec > SWIMMERS[0].end) for (const p of SWIMMERS) {
      const o = landAt(p, sec, G[p.i]); if (!o || o.where === 'boat') continue;
      const trip = p.trip; let x = o.x, y = o.y, lift = 0;
      if (o.where === 'over') { const b = boats[trip.boat]; if (!b) continue; const [l, w] = SEATS[p.seatNo], u = smooth(o.f); x += (b.x + b.dx * l - b.dy * w - x) * u; y += (b.y + b.dy * l + b.dx * w - y) * u; lift = 0.45 * Math.sin(Math.PI * u); }
      const sub = o.where === 'steps' ? 'Arrived! Climbing out of the lake' : o.after ? (sec < p.up.to ? 'Arrived! Going to get the towel' : sec < p.home.t0 ? `Swam 1.8 km in ${Math.round(p.T / 60)} minutes` : 'On the way home') : sec > p.go.t0 ? 'Going to the boat' : `Waiting for the boat to Küsnacht at ${clockName(trip.off)}`;
      card(`land:${p.i}`, 'Swimmer', sub, x, y, { moves: true, story: STORY });
      const sx = X(x), sy = Y(y) - lift * RISE * k; if (k < 2 || !ctx.inView(sx, sy, 3 * k)) continue;
      if (o.where === 'steps') { const f = o.f; list.push({ layer: 'water', sortY: vOf(y) * worldH + 1, draw: (g) => faded(g, 1, () => drawWading(g, sx, sy, k, WET[p.i], { face: -1, walk: sec * 5, lean: 0.12, hands: p.i % 3 === 0 ? [[0.3, 1.7], [0.25, 1.65]] : undefined }, f, mode)) }); continue; }
      const wet = o.after ? sec < p.up.to + 6 : sec > p.boards - 25, look = wet ? WET[p.i] : DRY[p.i], turn = Math.sin(tSec * 0.09 + p.ph) > 0 ? 1 : -1, drinks = !o.walk && o.after && Math.sin(tSec * 0.31 + p.ph) > 0.4, swings = !o.walk && !o.after && p.i % 4 === 1, a = o.alpha;
      const hands = drinks ? [[0.2, 1.36], null] : swings ? [[0.5 * Math.cos(tSec * 3 + p.ph), 1.15 + 0.5 * Math.sin(tSec * 3 + p.ph)], [0.5 * Math.cos(tSec * 3 + p.ph + 3.1), 1.15 + 0.5 * Math.sin(tSec * 3 + p.ph + 3.1)]] : undefined;
      ashore(x, y, (g) => faded(g, a, () => drawFigure(g, sx, sy, k, look, { face: o.walk ? o.dx : turn, walk: o.walk ? tSec * 6.4 + p.ph : undefined, hands }, mode)));
    }

    // ---- who helps and who looks on
    if (sec > START) WATCHERS.forEach((p, i) => {
      const o = watcherAt(p, sec, W[i]); if (!o) return;
      card(`watcher:${i}`, p.helps ? 'Helper of the diving club' : 'Spectator', o.walk ? (sec < START + 3000 ? 'Going to the finish' : 'On the way home') : next ? (cheer ? 'Clapping, somebody has just arrived' : `Waiting for ${left} more ${left === 1 ? 'swimmer' : 'swimmers'}`) : 'Everybody has arrived', o.x, o.y);
      const sx = X(o.x), sy = Y(o.y); if (k < 2 || !ctx.inView(sx, sy, 3 * k)) return;
      const films = p.film && !o.walk && next, hands = o.walk ? undefined : cheer && since > (i % 5) * 0.35 ? claps(tSec, p.ph) : films ? [[0.36, 1.32], [0.3, 1.28]] : undefined, a = o.alpha;
      ashore(o.x, o.y, (g) => faded(g, a, () => { drawFigure(g, sx, sy, k, LOOKS[i], { face: o.walk ? o.dx : 1, walk: o.walk ? tSec * 6.2 + i : undefined, hands }, mode); if (films && !cheer && k > 5) { g.fillStyle = '#23262e'; g.fillRect(sx + 0.27 * k, sy - 1.42 * k, 0.18 * k, 0.11 * k); } }));
    });
    return list;
  }

  function getAudioSignals() {
    if (!on || calm < 0.5) return [];
    const out = [], put = (id, sound, x, y, o) => out.push({ id, sound, u: uOf(x), v: vOf(y), moves: true, ...o }), step = sec - heard, quick = step <= 0 || step > 3 || pace > 2.5, from = heard; heard = sec;
    for (let i = 0; i < 4; i++) { const q = boats[i]; if (q && !(q.bob && i !== 3) && q.stage !== 'lies') put(`crossing:motor:${i}`, 'boat_motor', q.x, q.y, { level: q.alpha * (0.07 + 0.42 * q.r), rate: 0.72 + 0.4 * q.r }); }
    const wet = [], yard = { n: 0, x: 0, y: 0 };
    for (const p of SWIMMERS) {
      const q = sec >= START ? swimmerAt(p, sec, S[p.i]) : null; if (q) { wet.push(q); continue; }
      const o = landAt(p, sec, G[p.i]); if (o && o.where === 'land') { yard.n++; yard.x += o.x; yard.y += o.y; }
    }
    if (sec > START) WATCHERS.forEach((p, i) => { const o = watcherAt(p, sec, W[i]); if (o) { yard.n++; yard.x += o.x; yard.y += o.y; } });
    if (yard.n) out.push({ what: 'gathering', id: 'crossing', stays: true, u: uOf(yard.x / yard.n), v: vOf(yard.y / yard.n), n: yard.n, young: 0 });
    if (!quick && wet.length) {                                          // now one swimmer is heard, now another
      const n = Math.floor(sec / 0.4); if (n !== Math.floor(from / 0.4)) { const q = wet[(Math.imul(n, 2654435761) >>> 9) % wet.length]; put(`crossing:stroke:${n % 4}`, 'splash', q.x, q.y, { shot: true, level: 0.16 + 0.05 * (n % 4), rate: 1.1 + 0.07 * (n % 5) }); }
    }
    const since = sinceFinish(sec); if (since < 8.5) { const f = SWIMMERS[0]; put('crossing:clap', 'clap', f.up.at(f.up.t0, {}).x, f.up.at(f.up.t0, {}).y - 6, { level: 0.75 * smooth(since / 0.8) * smooth((8.5 - since) / 2.5), rate: 1 }); }
    return out;
  }

  return {
    id: 'lake_crossing', name: 'Seeüberquerung', category: 'events', layers: ['water', 'ground_y'], priority: 38, enabledByDefault: true,
    init() { sim = null; cards = []; seen = -1; on = false; }, update, getDrawables, getInspectables: () => cards, getAudioSignals,
    getLivingCounts: () => ({ lakeCrossing: on ? COUNT : 0 }),
  };
}
