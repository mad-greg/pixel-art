/**
 * The Schnällschte Chilchberger: on the first Friday of June the children of Kilchberg race over 60 metres at the Schulhaus Brunnenmoos.
 *
 * sim/sprint_day.js says who runs when and what stands where, render/sprint.js draws. As many people watch as residents and visitors have gone there according to
 * town/days.js. They are painted in groups, and a group is painted anew only when somebody in it moves.
 */
import * as F from '../../sim/sprint_day.js?v=33.14';
import * as R from '../../render/sprint.js?v=33.14';
import * as S from '../../render/schwinget.js?v=33.14';
import { drawStall, layGroup, paintGroup } from '../../render/dorffest.js?v=33.14';
import { project } from '../../town/net.js?v=33.14';
import { townOf } from '../../town/town.js?v=33.14';
import { drawSmokePuffs } from '../draw.js?v=33.14';

const { part, clamp01, ease } = F, hm = (T) => `${String(Math.floor(T / 3600)).padStart(2, '0')}:${String(Math.floor(T / 60) % 60).padStart(2, '0')}`;
const spot = (l, w, z, o) => { const [x, y] = F.toTown(l, w); return project(x, y, z, o); };
const fixed = (l, w, z = F.groundAt(l, w)) => { const [x, y] = F.toTown(l, w), o = {}; project(x, y, z, o); return { l, w, x, y, z, u: o.u, v: o.v, d16: o.d16 }; };
const STORY = 'Every year the children of Kilchberg find out who is the fastest. The three fastest of each age get a medal, and the fastest may run in the final of the canton. The gymnastics club organises the race. More than 270 children took part in 2023.';
let PLACES = null;
function places() {
  if (PLACES) return PLACES; const at = (o) => fixed(o.l, o.w); F.CROWD.forEach((g) => Object.assign(g, { at: fixed(g.l, g.w), codes: new Int8Array(g.all.length).fill(-2), alphas: new Float32Array(g.all.length), done: -99 }));
  return (PLACES = { middle: fixed(42, 8), track: at({ l: 44, w: 0 }), yard: at({ l: 27, w: 100 }), gate: at(F.GATE), near: fixed(F.GATE.l, 2.95), far: fixed(F.GATE.l, -2.95), timing: at(F.TIMING), clock: at(F.CLOCK), speaker: at(F.SPEAKER), podium: at(F.PODIUM), desk: at(F.DESK), tent: at(F.TENT), stands: F.STANDS.map(at), tables: F.TABLES.map(at), lorry: at(F.LORRY), starter: at({ l: 6.4, w: 3.3 }), crew: [at({ l: 67.4, w: 3.7 }), at({ l: 68.5, w: 3.5 }), at({ l: 58.6, w: -3.8 })], smoke: {} });
}

export function createSprintPlugin() {
  let town = null, T = null, T0 = 0, t0 = 0, pace = 1, pace0 = 1, n = 0, want = 0, wet = false, cards = [], next = 0, frame = 0, counted = -9, there = 0, begun = 0, heard = 0, thrill = 0;
  const N = { track: 0, podium: 0, desk: 0, yard: 0 }, H = {}, lookOf = (w) => (wet && w.look < 0.8 ? S.DRY + Math.floor(w.hue * 5) : Math.floor(w.look * S.DRY));

  function countThem() { there = 0; if (!town || !town.life) return; for (const list of [town.life.people, town.life.guests || []]) for (const me of list) if (me.state === 'indoor' && typeof me.place === 'string' && me.place.startsWith('+Sprint')) there++; }
  function update(dt, ctx) {
    const c = ctx.clock || {}, was = T, now = c.clockMode === 'deterministic' ? null : F.sprintTime(c);
    if (now === null) { if (T !== null) { ctx.shared.trackTaken = false; T = null; n = 0; cards = []; S.forget(); for (const g of F.CROWD) { g.pic = null; if (g.codes) g.codes.fill(-2); } } return; }
    ctx.shared.trackTaken = now < F.READY || now > F.OPENS - 1800; town = townOf(ctx); pace = Number.isFinite(c.speedMultiplier) ? c.speedMultiplier : 1;
    if (T === null || pace !== pace0 || Math.abs(now - T0 - (ctx.tSec - t0) * pace) > 1.2 * Math.max(1, Math.abs(pace))) { pace0 = pace; T0 = now; t0 = ctx.tSec; }
    T = T0 + (ctx.tSec - t0) * pace; const w = ctx.weather || {}; wet = w.condition === 'rain' || w.condition === 'storm' || w.condition === 'snow';
    if (Math.abs(ctx.tSec - counted) > 0.9 || was === null) { counted = ctx.tSec; countThem(); }
    // those who race are drawn one by one, the others in groups
    want = T < F.OPENS - 900 ? 0 : Math.max(there * 0.86, 24 * (F.curve(T) / 140)); if (T > F.CLOSES + 240) want = 0; if (was === null) begun = ctx.tSec;
    const jump = was === null || (there && ctx.tSec - begun < 12 && Math.abs(want - n) > 12) || Math.abs(T - was) > 30 + 3 * Math.abs(pace), d = Math.max(0.02, Math.abs(T - (was ?? T))); n = jump ? want : n + Math.sign(want - n) * Math.min(Math.abs(want - n), d * 1.2);
    const o = F.spread(T, n, H); if (T < F.READY) o.track = F.pupils(T); for (const z of Object.keys(N)) N[z] = jump ? o[z] : N[z] + Math.sign(o[z] - N[z]) * Math.min(Math.abs(o[z] - N[z]), d * 1.6); thrill = F.thrill(T);
  }

  /** What everybody in a group does; paints the group anew when that has changed. */
  function refresh(o, kk, k, mode, sec) {
    const stale = !o.pic || o.pic.kk !== kk || o.pic.mode !== mode || o.wet !== wet; let moved = stale; const hot = o.zone === 'track' ? thrill : o.zone === 'podium' && H.claps ? 0.9 : 0;
    for (let i = 0; i < o.all.length; i++) { const w = o.all[i], a = Math.round(F.here(w.no, N[o.zone]) * 5) / 5, c = a > 0 ? R.moodOf(w, T, hot, part) : -1; if (c !== o.codes[i] || a !== o.alphas[i]) { o.codes[i] = c; o.alphas[i] = a; moved = true; } }
    o.wet = wet; o.done = sec; if (!moved) return false; paintGroup(o, k, kk, mode, o.codes, o.alphas, lookOf, -1, o.table && F.built(o.table, T, 200) > 0.9 ? (g, x, y, q) => S.drawTable(g, x, y, q, mode, o.table.no, F.TILT) : null); return true;
  }
  function paintCrowd(seen, k, mode, sec) {
    const kk = S.sizeOf(k), many = seen.length; if (!many) return; const end = performance.now() + (frame < 4 ? 40 : 2);
    for (let i = 0; i < many; i++) { const o = seen[(next + i) % many], stale = !o.pic || o.pic.kk !== kk || o.pic.mode !== mode; if (!stale && sec >= o.done && sec - o.done < (o.zone === 'track' && thrill > 0 ? 0.16 : 0.5 + 0.05 * (o.id % 8))) continue; refresh(o, kk, k, mode, sec); if (performance.now() > end) { next = (next + i + 1) % many; return; } }
    next = (next + 1) % many;
  }

  /** The lines of start and finish are painted on the track itself. */
  function getGround(ctx) {
    if (T === null) return null; const { mode, worldW, worldH, wScale } = ctx, on = T > F.UP + 1500 && T < F.DOWN + 1500, o = {}; if (!on) return null;
    return { key: 'sprint', paint(g, scale, ox, oy, rect = null) {
      const X = (l, w) => { spot(l, w, F.groundAt(l, w), o); return ox + o.u * worldW * scale; }, Y = (l, w) => { spot(l, w, F.groundAt(l, w), o); return oy + o.v * worldH * scale; }, k = 4 * wScale * scale;
      if (rect && (X(F.FINISH + 2, -3) > rect.x1 || X(F.START - 2, 3) < rect.x0 || Y(F.START - 2, -3) > rect.y1 || Y(F.FINISH + 2, 3) < rect.y0)) return; R.paintLines(g, X, Y, k, mode, F.START, F.FINISH);
    } };
  }

  function getDrawables(cam, ctx) {
    cards = []; if (T === null) return [];
    const { depthMgr, worldW, worldH, wScale, tSec } = ctx, mode = ctx.mode === 'night' ? 'lamp' : ctx.mode, k = 4 * wScale * cam.scale, m = 4 * wScale, dpr = cam.dpr > 0 ? cam.dpr : 1, list = [], L = places(), X = (o) => ctx.toX(o.u), Y = (o) => ctx.toY(o.v);
    const built = (o, long) => F.built(o, T, long), q = F.raceAt(T), prize = F.prizeAt(T), open = T >= F.OPENS && T < F.CLOSES, coming = F.nextRace(T);
    const card = (o, id, title, sub, specs, story, r = 26, more = {}) => cards.push({ kind: 'municipal_event', id: `sprint:${id}`, wx: o.u * worldW, wy: o.v * worldH, radiusCss: r, title, sub, specs, story, egg: 'sprint', ...more });
    const now = T < F.READY ? 'The helpers are putting everything up' : T < F.OPENS ? 'Everything is ready, the children come at 16:30' : T < F.HEATS ? 'The children get their numbers' : T > F.DOWN ? 'The helpers are clearing up' : prize ? `Medals: ${prize.name}` : q ? `${F.GROUPS[q.group].name}, ${q.final ? 'final' : `heat ${q.heat + 1}`}` : coming ? `Next race at ${hm(coming.gun)}` : T < F.PRIZE ? 'The medals come next' : 'The races are over';
    card(L.track, 'main', 'Schnällschte Chilchberger', now, [['Distance', '60 metres'], ['Heats', 'from 17:00'], ['Finals', 'from 18:30'], ['Medals', 'from 19:24']], STORY, 40);
    if (open) card(L.yard, 'yard', 'Festival tent', T > 19.25 * 3600 ? 'The gummy snakes are sold out' : 'Something to eat between the races', [['There is', 'steak and halloumi in bread, cakes, gummy snakes']], 'Families sit on the school yard between the races. In 2023 the gummy snakes were the best-seller and sold out.', 30);
    if (!ctx.inView(X(L.middle), Y(L.middle), 90 * k) && !ctx.inView(X(L.yard), Y(L.yard), 40 * k)) { frame = 0; return []; }
    frame++; S.startPicture(frame < 4 ? 60 : 8);
    const put = (o, r, up, draw, { nudge = 0, free = o, near = o.d16, high = 0 } = {}) => {
      const sx = X(o), sy = Y(o); if (!ctx.inView(sx, sy, (r + up) * k)) return; const wx = o.u * worldW, wy = o.v * worldH, bounds = { ex: r * m, eyUp: (up * 0.8 + r * 0.5) * m, eyDn: r * 0.5 * m };
      list.push({ layer: 'ground_y', sortY: wy + nudge * m, depthMasked: !!depthMgr && !(free && depthMgr.neverCovered(free, wx, wy, bounds, near, worldW, worldH)), wx, wy, bounds, d16: near, extraVertPx: 2 + high * 3.5, cover: free, draw: (g) => draw(g, sx, sy) });
    };
    const veiled = (a, f) => (g, x, y) => { if (a >= 0.995) { f(g, x, y); return; } if (a <= 0.01) return; const was = g.globalAlpha; g.globalAlpha = was * a; f(g, x, y); g.globalAlpha = was; };
    if (!ctx.groundKept) { const f = getGround(ctx); if (f) list.push({ layer: 'ground_y', sortY: -9e8, draw: (g) => f.paint(g, cam.scale, ctx.toX(0), ctx.toY(0)) }); }
    const people = k > 2.4;

    // those who watch, wait for their number, eat and drink
    H.claps = !!prize && ((prize.x > 28 && prize.x < 70) || (prize.x > 88 && prize.x < 102));
    if (people) { const seen = F.CROWD.filter((g) => (N[g.zone] > 0.1 || (g.table && built(g.table, 200) > 0)) && ctx.inView(X(g.at), Y(g.at), 5 * k)); paintCrowd(seen, k, mode, tSec); for (const o of seen) if (o.pic) put(o.at, 3, 2.4, veiled(o.table ? built(o.table, 200) : 1, (g, x, y) => layGroup(g, o, x, y, k))); }

    // what is put up for the day
    { const a = built(F.GATE); if (a > 0) { put(L.gate, 4.4, 4.6, veiled(a, (g, x, y) => R.drawGate(g, x, y, k, mode, false)), { nudge: -1.1 }); put(L.gate, 4.4, 4.6, veiled(a, (g, x, y) => R.drawGate(g, x, y, k, mode, true)), { nudge: 1.05 }); } }
    { const a = built(F.SPEAKER, 120); if (a > 0) put(L.speaker, 1, 2.4, veiled(a, (g, x, y) => R.drawSpeaker(g, x, y, k, mode))); }
    { const a = built(F.TIMING); if (a > 0) put(L.timing, 2.6, 3.4, veiled(a, (g, x, y) => R.drawTiming(g, x, y, k, mode)), { nudge: 0.4 }); }
    { const a = built(F.CLOCK, 120), t = q ? T - q.gun : 0; if (a > 0) put(L.clock, 1.4, 2.2, veiled(a, (g, x, y) => R.drawClock(g, x, y, k, mode, !q || t < 0 ? 0 : Math.min(t, q.first)))); }
    { const a = built(F.DESK); if (a > 0) { put(L.desk, 3, 3.6, veiled(a, (g, x, y) => R.drawDesk(g, x, y, k, mode, T > F.OPENS - 900 && T < F.FINALS)), { nudge: 0.3 }); if (T > F.OPENS - 900 && T < F.HEATS + 600) card(L.desk, 'desk', 'Numbers for the start', 'Every child gets a number', [], 'The number is pinned to the shirt, on the chest.', 24); } }
    { const a = built(F.TENT, 900); if (a > 0) put(L.tent, 8, 6, veiled(a, (g, x, y) => R.drawHall(g, x, y, k, mode, open)), { nudge: 1.2, high: 3 }); }
    L.stands.forEach((o, i) => { const s = F.STANDS[i], a = built(s, 500), sold = s.kind === 'snakes' && T > 19.25 * 3600; if (a <= 0) return; put(o, 3.4, 4.6, veiled(a, (g, x, y) => drawStall(g, x, y, k, mode, s.kind, open && !sold, T, F.TILT)), { nudge: 0.6 }); if (open && k > 3) card(o, `stand-${s.kind}`, s.name, sold ? 'Sold out' : s.by, [], 'The food is sold for the club.', 20); });
    if (open && T > F.OPENS + 900) put(L.stands[0], 4, 6, (g, x, y) => drawSmokePuffs(g, x - 0.3 * k, y - 0.7 * k, k * 0.2, tSec, ctx.wind, { count: 5, rate: 0.16, drift: 12, rise: 16, baseSz: 1.4, growSz: 4.4, alpha: 0.3, isNight: ctx.mode === 'night', isSunset: mode === 'sunset' }), { nudge: 1.4, free: L.smoke });

    // the podium and those who stand on it
    { const a = built(F.PODIUM, 200); if (a > 0) put(L.podium, 7, 3, veiled(a, (g, x, y) => {
      R.drawPodium(g, x, y, k, mode, F.STEPS); if (!prize || !people) return; const all = prize.on.map((r, i) => [r, i, F.winnerAt(prize, i, {})]).filter((e) => e[2]).sort((e, f) => f[2].l - e[2].l);
      for (const [r, i, o] of all) { const [dp, dq] = F.inPicture(o.l - F.PODIUM.l, o.w - F.PODIUM.w), was = g.globalAlpha; g.globalAlpha = was * o.alpha; R.drawKid(g, x + dp * k, y + (dq * 0.5 - o.z * S.RISE) * k, k, mode, r.kid, o, T, { medal: o.medal ? (prize.cup ? 1 : i + 1) : 0, cup: prize.cup && o.medal, bib: false }); g.globalAlpha = was; }
    }), { nudge: 0.35 }); if (prize) card(L.podium, 'podium', prize.cup ? 'The cup' : 'The medals', prize.name, prize.on.map((r, i) => [prize.cup ? (i ? 'Boy' : 'Girl') : ['Gold', 'Silver', 'Bronze'][i], `${r.T.toFixed(2)} seconds`]), 'The three fastest of each age stand on the podium. At the end the fastest girl and the fastest boy get the cup.', 28); }

    if (people) {
      // the children who race, and the ones who warm up
      if (q) q.run.forEach((r, i) => {
        const o = F.runnerAt(q, i, T, {}); if (!o || o.alpha <= 0) return; const s = fixed(o.l, o.w); put(s, 0.9, 1.9, veiled(o.alpha, (g, x, y) => R.drawKid(g, x, y, k, mode, r.kid, o, T)), { free: null });
        card(s, `runner-${q.no}-${r.lane}`, 'Runner', o.t < 0 ? (o.does === 'wait' ? 'Waiting for the race' : 'At the start') : o.t < r.T ? 'Running' : `${['First', 'Second', 'Third', 'Fourth'][r.place - 1]} in ${r.T.toFixed(2)} seconds`, [['Race', `${F.GROUPS[q.group].name}, ${q.final ? 'final' : `heat ${q.heat + 1}`}`], ['Lane', String(r.lane + 1)]], 'Kilchberg citizen', Math.max(12, Math.min(30, (0.9 * k) / dpr)), { moves: true });
      });
      for (let i = 0; i < F.WARMING; i++) { const o = F.warmingAt(i, T, {}); if (o && o.alpha > 0) put(fixed(o.l, o.w), 0.9, 1.9, veiled(o.alpha, (g, x, y) => R.drawKid(g, x, y, k, mode, F.KIDS[(i * 13 + 5) % F.KIDS.length], o, T)), { free: null }); }
      if (T > F.OPENS + 900 && T < F.PRIZE - 200) {
        const s = F.starterAt(T), t = q ? T - q.gun : -99; put(L.starter, 1, 2.6, (g, x, y) => R.drawStarter(g, x, y, k, mode, F.look(0.5, -1), s.up, s.shut)); L.crew.forEach((o, i) => put(o, 0.9, 2, (g, x, y) => R.drawCrew(g, x, y, k, mode, i === 2 ? F.look(0.3, 1) : F.look(-0.4, -1), i, i === 2 ? !q || t < -20 || t > 14 : t > -4 && t < 16)));
      }
      for (let i = 0; i < F.HELPERS; i++) { const o = F.helperAt(i, T, {}); if (o && o.alpha > 0) put(fixed(o.l, o.w), 2.4, 2.1, veiled(o.alpha, (g, x, y) => S.drawPlank(g, x, y, k, mode, o.a, o.way, o.v, o.load)), { free: null }); }
    }
    return list;
  }

  function getAudioSignals() {
    if (T === null) return []; const L = places(), out = [], step = T - heard, from = heard, calm = pace > 0 && pace <= 1.6 && step > 0 && step < 3, put = (o, s) => out.push({ u: o.u, v: o.v, x: o.x, y: o.y, z: o.z + 1.4, ...s }), passed = (t) => calm && from < t && T >= t; heard = T;
    if (T < F.READY || T > F.DOWN) { if (calm && Math.floor(T * 1.3) !== Math.floor(from * 1.3) && part(Math.floor(T * 1.3), 1, 95) < 0.16) put(T % 60 < 30 ? L.gate : L.tent, { id: 'sprint:hammer', sound: 'hammer', shot: true, level: 0.4 + 0.3 * part(Math.floor(T), 2, 95), rate: 0.9 + 0.2 * part(Math.floor(T), 3, 95) }); if (T < F.READY && N.track > 3) out.push({ what: 'gathering', id: 'sprint:pupils', stays: true, u: L.track.u, v: L.track.v, n: Math.round(N.track), young: 1 }); return out; }
    if (N.track + N.podium > 4) { const o = N.podium > N.track ? L.podium : L.track; put(o, { id: 'sprint:crowd', sound: 'crowd', level: 0.24 + 0.3 * clamp01(N.track / 90) + 0.34 * thrill, rate: 1.06, loud: 64 + 9 * thrill }); out.push({ what: 'gathering', id: 'sprint:kids', stays: true, u: o.u, v: o.v, n: Math.round(6 + (N.track + N.podium) * 0.14), young: 0.8 }); }
    if (N.yard > 4) out.push({ what: 'gathering', id: 'sprint:yard', stays: true, u: L.yard.u, v: L.yard.v, n: Math.round(N.yard * 0.6), young: 0.4 });
    const q = F.raceAt(T); if (q) { if (passed(q.gun)) put(L.starter, { id: 'sprint:clap', sound: 'hammer', shot: true, exact: true, level: 0.8, rate: 1.5 }); if (passed(q.gun + q.first - 1.2)) put(L.gate, { id: 'sprint:cheer', sound: 'cheer', shot: true, level: q.final ? 1 : 0.7, rate: 1.04 }); }
    const p = F.prizeAt(T); if (p) for (const [i, x] of [30, 54, 90].entries()) if (passed(F.PRIZE + p.n * F.EACH_PRIZE + x)) put(L.podium, { id: `sprint:hands${i}`, sound: 'clap', shot: true, level: 0.6 + 0.3 * ease(i / 2), rate: 1, loud: 78 });
    return out;
  }
  return {
    id: 'sprint', name: 'Schnällschte Chilchberger', category: 'events', layers: ['ground_y'], priority: 38, enabledByDefault: true,
    init() { town = null; T = null; cards = []; n = 0; heard = 0; }, update, getDrawables, getGround, getInspectables: () => cards, getAudioSignals, getLivingCounts: () => ({ sprintGuests: T === null ? 0 : Math.round(n) }),
    getFollowTarget: (kind) => { if (kind !== 'sprint' || T === null) return null; const o = places().middle; return { wx: o.u * 27971, wy: o.v * 12293 }; },
  };
}
