/**
 * The Seebad Kilchberg on a summer's day: swimmers in the pool and in the lake, people on their towels, children on the slide and on the octopus, two rafts,
 * and jumps from the tower that stands on its platform in the lake. The buildings, the tower and the slide belong to the picture (pipeline/seebad.py).
 *
 * Where everybody is follows from the time alone (../../sim/seebad_day.js), the shapes are in ../../render/seebad.js. Counts are reported under livingCounts
 * (seebadDivers, seebadSwimmers), never as pedestrians.
 */
import * as D from '../../sim/seebad_day.js?v=33.12';
import * as R from '../../render/seebad.js?v=33.12';
import { startPicture } from '../../render/schwinget.js?v=33.12';
import { computeLakeLeisureProfile } from '../../sim/vessel_sim.js?v=33.12';
import { OPEN, SHUT, isCrossingDay } from '../../sim/lake_crossing.js?v=33.12';
import { RISE } from '../../render/solid.js?v=33.12';
import { blitGlow } from '../draw.js?v=33.12';
import { drawDiver, drawSplash, drawSwimmer } from '../../render/bathers.js?v=33.12';
import { drawWading } from '../../render/lake_crossing.js?v=33.12';
import { bather, drawFigure, swimColours } from '../../render/lake_figures.js?v=33.12';

const SUITED = Array.from({ length: 40 }, (_, i) => { const b = bather(i, 'suit'); return i % 3 ? { ...b, id: `sb${i}`, hat: 'none' } : { ...b, id: `sb${i}` }; });
const CHILDREN = SUITED.map((b, i) => ({ ...b, id: `sk${i}`, tall: 0.7 + (i % 3) * 0.05 }));
const COLOURS = Array.from({ length: 24 }, (_, i) => swimColours(i));
const PLACE = ['Place', 'Seebad Kilchberg'];
const still = (list) => list.map(([e, n, z], i) => ({ i, e, n, z, ...D.at(e, n, z) }));
const STANDING = still([[331, 474.4, 6.9], [352.6, 464.6, 6.57], [326.6, 472, 6.9], [358, 428.8, 6.9], [321.6, 442.4, 7.2], [356.0, 467.0, 6.57]]);
const POOL = D.at(290.5, 475, 7.5), RAFT = D.RAFTS.map((r) => D.at(r.e, r.n)), OCTOPUS = D.at(D.OCTOPUS.e, D.OCTOPUS.n), BUOYS = D.BUOYS.map(([e, n]) => D.at(e, n));
const LENGTHS = D.LENGTHS.map(([a, b, c, d]) => [D.at(a, b, 7.45), D.at(c, d, 7.45)]), PADDLING = D.PADDLING.map((p) => ({ ...p, ...D.at(p.e, p.n, 7.45) })), WADING = D.WADING.map((p) => ({ ...p, ...D.at(p.e, p.n) }));
const SITTING = [[-1.6, 1.0], [-0.2, 1.0], [1.7, 0.2]];                   // on a raft: metres along and across

export function createSeebadPlugin() {
  let counts = { seebadDivers: 0, seebadSwimmers: 0 }, cards = [], frame = 0;
  const now = { full: 0, leisure: null, open: false, out: false, aside: false }, O = {}, P = {};

  function look(ctx) {
    const c = ctx.clock, w = ctx.weather, l = computeLakeLeisureProfile(c, w, ctx.mode), open = D.isSeason(c) && D.isOpen(c), sec = c && c.clockMode !== 'deterministic' ? c.zurichSecOfDay : -1;
    now.leisure = l; now.open = open; now.full = open ? D.busy(c, w, l.level) : 0; now.out = l.season !== 'winter' && D.isSeason(c) && !((w && w.snowCover) > 0.05);
    now.aside = !!c && c.clockMode !== 'deterministic' && isCrossingDay(c) && sec >= OPEN - 1800 && sec < SHUT + 1200;      // the raft makes room for the boats of the Seeüberquerung
    now.divers = open && l.seebadDiver && now.full > 0.1 && !now.aside; now.lengths = open ? Math.min(2, l.seebadPoolSwimmers) : 0; now.pool = Math.round(D.PADDLING.length * now.full); now.lake = open ? Math.min(3, l.seebadLakeSwimmers + (now.full > 0.5 ? 1 : 0)) : 0; now.wading = Math.round(D.WADING.length * now.full);
    counts = { seebadDivers: now.divers ? 1 : 0, seebadSwimmers: now.lengths + now.pool + now.lake + now.wading };
  }

  function getDrawables(cam, ctx) {
    cards = []; look(ctx);
    if (!ctx.boxInView(0.394, 0.686, 0.426, 0.758)) return [];
    const { worldW, worldH, wScale, mode, tSec, depthMgr } = ctx, t = Number.isFinite(tSec) ? tSec : 0, list = [], m = 4 * wScale, k = m * cam.scale, dpr = cam.dpr > 0 ? cam.dpr : 1, masks = !!(depthMgr && depthMgr.isWaterMaskReady);
    frame++; startPicture(frame < 4 ? 60 : 6);
    const X = (q) => ctx.toX(q.u), Y = (q) => ctx.toY(q.v), sees = (q, r) => ctx.inView(X(q), Y(q), r * k + 8);
    const card = (id, title, sub, q, more = {}) => cards.push({ kind: 'vignette', id, wx: q.u * worldW, wy: q.v * worldH, radiusCss: 12, title, sub, specs: [PLACE], ...more });
    const water = (q, draw, after = 0) => list.push({ layer: 'water', sortY: q.v * worldH + after, draw });
    /** In the lake, hidden by the platform of the tower, the jetties and the slide. */
    const lake = (e, n, draw) => { const q = D.at(e, n, D.WATER, {}); list.push({ layer: 'water', sortY: q.v * worldH, depthMasked: masks, cover: null, wx: q.u * worldW, wy: q.v * worldH, d16: q.d16, extraVertPx: 2, bounds: { ex: 1.8 * m, eyUp: 0.8 * m, eyDn: 0.8 * m }, draw }); };
    /** Behind trees and houses; `cover`: a thing of its own for whatever never moves. */
    const ground = (q, reach, draw, cover = null, layer = 'ground_y') => list.push({ layer, sortY: q.v * worldH, depthMasked: masks, cover, wx: q.u * worldW, wy: q.v * worldH, d16: q.d16, extraVertPx: 3, bounds: { ex: reach * m, eyUp: 2.4 * m, eyDn: 0.6 * m }, draw });

    if (mode === 'night') { if (now.out && sees(POOL, 12)) list.push({ layer: 'landmark', sortY: POOL.v * worldH, draw: (g) => blitGlow(g, X(POOL), Y(POOL), 5.5 * k, '64,228,240', 0.3, 3.5 * k, -0.35) }); }

    // ---- what floats off the shore from May to September
    if (now.out) {
      BUOYS.forEach((q, i) => { if (sees(q, 1)) water(q, (g) => R.drawYellowBuoy(g, X(q), Y(q), k, mode, t, i * 1.7)); });
      D.RAFTS.forEach((r, i) => {
        if (i === 0 && now.aside) return; const q = RAFT[i], n = Math.round(now.full * 3);
        if (sees(q, 4)) water(q, (g) => {
          const x = X(q), y = Y(q), c = Math.cos(r.a), s = Math.sin(r.a), up = R.raftLift(t, i * 2.1) * RISE * k; R.drawRaft(g, x, y, k, mode, r.a, t, i * 2.1); if (k < 2.2) return;
          const who = SITTING.slice(0, n).map(([l, w], j) => [x + (c * l - s * w) * k, y + (s * l + c * w) * 0.5 * k - up, j]).sort((a, b) => a[1] - b[1]);
          for (const [px, py, j] of who) drawFigure(g, px, py, k, SUITED[11 + i * 5 + j], { face: (i + j) % 2 ? 1 : -1, sit: true, bare: true, lean: j === 1 ? 0.12 : 0, hands: Math.sin(t * 0.4 + j * 2 + i) > 0.6 ? [[0.36, 0.82], null] : undefined }, mode);
        });
        card(`seebad:raft_${i}`, i ? 'Raft off the south jetty' : 'Raft off the north jetty', n ? 'People are sitting in the sun' : 'Nobody is on it', q, { radiusCss: 14 });
      });
      if (sees(OCTOPUS, 5)) water(OCTOPUS, (g) => {
        const x = X(OCTOPUS), y = Y(OCTOPUS); R.drawOctopus(g, x, y, k, mode, t); if (k < 2.2) return;
        const n = now.aside ? 0 : Math.round(now.full * R.SEATS.length), up = 0.035 * Math.sin(t * 1.15 + 1.3);
        R.SEATS.slice(0, n).map((p, j) => [p, j]).sort((a, b) => a[0][1] - b[0][1]).forEach(([p, j]) => drawFigure(g, x + p[0] * k, y + (p[1] * 0.5 - (p[2] + up + 0.03 * Math.max(0, Math.sin(t * 2.6 + j * 1.9))) * RISE) * k, k, CHILDREN[j * 3 + 1], { face: p[0] > 0 ? 1 : -1, sit: true, bare: true, hands: Math.sin(t * 0.7 + j * 2.3) > 0.55 ? [[0.3, 1.25], [0.2, 1.3]] : undefined }, mode));
      });
      card('seebad:octopus', 'The octopus', now.full > 0.12 && !now.aside ? 'Children are sitting on it' : 'It floats off the south jetty', OCTOPUS, { radiusCss: 16, specs: [PLACE, ['Size', '6.5 m across']] });
    }

    // ---- in the pool
    if (now.lengths + now.pool > 0) {
      card('seebad:pool_swimmers', 'Swimmers in the pool', 'The water is warm: it is heated with waste heat from the chocolate factory', POOL, { radiusCss: 14, specs: [PLACE, ['Swimmers', `${now.lengths + now.pool}`]] });
      if (sees(POOL, 14)) {
        const pool = (q, draw) => ground(q, 1.6, draw, q, 'landmark');
        for (let i = 0; i < now.lengths; i++) { const [a, b] = LENGTHS[i], lap = (t * (0.036 + i * 0.005) + i * 0.37) % 1, f = lap < 0.5 ? lap * 2 : 2 - lap * 2, w = lap < 0.5 ? 1 : -1, q = { u: a.u + (b.u - a.u) * f, v: a.v + (b.v - a.v) * f }; list.push({ layer: 'landmark', sortY: q.v * worldH, draw: (g) => drawSwimmer(g, X(q), Y(q), w * (b.u - a.u) * worldW, w * (b.v - a.v) * worldH, k, t + i * 1.7, { ...COLOURS[i + 3], mode }) }); }
        for (const p of PADDLING.slice(0, now.pool)) pool(p, (g) => { const hop = Math.max(0, Math.sin(t * (1.3 + 0.13 * p.i) + p.i * 2)), x = X(p) + 0.5 * Math.sin(t * 0.21 + p.i * 1.7) * k; R.drawRings(g, x, Y(p), k, mode, t, p.i * 0.37); drawWading(g, x, Y(p), k, (p.small ? CHILDREN : SUITED)[p.i + 20], { face: Math.sin(t * 0.17 + p.i) > 0 ? 1 : -1, hands: hop > 0.7 ? [[0.3, 1.4], [0.25, 1.35]] : undefined }, 0.12 + 0.16 * hop, mode); });
        if (now.pool > 5) { const a = PADDLING[0], b = PADDLING[3], f = (t / 1.7) % 2, h = f < 1 ? f : 2 - f, q = { u: a.u + (b.u - a.u) * h, v: a.v + (b.v - a.v) * h }; list.push({ layer: 'landmark', sortY: q.v * worldH + 2, draw: (g) => R.drawBall(g, X(q), Y(q) - (1 + 5 * (f % 1) * (1 - (f % 1))) * k, k, mode) }); }
      }
    }

    // ---- on towels, on the lawn and by the water
    const lying = Math.round(D.RESTING.length * now.full);
    for (let i = 0; i < lying; i++) { const p = D.RESTING[i]; if (sees(p, 4)) ground(p, 2.6, (g) => R.drawResting(g, X(p), Y(p), k, mode, p), p); }
    if (lying) card('seebad:lawn', 'On the lawn', `${lying + D.RESTING.slice(0, lying).filter((p) => p.pair && !p.shade).length} people are lying in the sun`, D.at(316, 424, 7.55), { radiusCss: 18 });
    STANDING.slice(0, Math.round(now.full * STANDING.length)).forEach((p) => { if (k > 2 && sees(p, 3)) ground(p, 0.9, (g) => drawFigure(g, X(p), Y(p), k, p.i === 4 ? CHILDREN[7] : SUITED[p.i + 6], { face: Math.sin(t * 0.13 + p.i * 2) > 0 ? 1 : -1, hands: Math.sin(t * 0.3 + p.i) > 0.7 ? [[0.3, 1.3], null] : undefined }, mode), p); });

    // ---- in the shallow water and in the lake
    for (const p of WADING.slice(0, now.wading)) if (sees(p, 3)) water(p, (g) => { const x = X(p) + 0.8 * Math.sin(t * 0.16 + p.i * 2) * k; R.drawRings(g, x, Y(p), k, mode, t, p.i * 0.31); drawWading(g, x, Y(p), k, (p.small ? CHILDREN : SUITED)[p.i + 31], { face: Math.cos(t * 0.16 + p.i * 2) > 0 ? 1 : -1, walk: t * 2.2 + p.i, hands: Math.sin(t * 0.9 + p.i * 3) > 0.7 ? [[0.4, 1.1], [0.38, 1]] : undefined }, 0.3 + 0.1 * (p.i % 3), mode); });
    if (!now.aside) for (let i = 0; i < now.lake; i++) {
      const [e, n, a, b, T] = D.ROUNDS[i], w = (t / T) * 6.2832 + i * 2.2, q = D.at(e + a * Math.cos(w), n + b * Math.sin(w)), r = D.at(e + a * Math.cos(w + 0.02), n + b * Math.sin(w + 0.02));
      if (i === 0) card('seebad:open_lake_swimmer', 'Swimmer in the lake', 'Swimming round the diving tower', q, { moves: true, radiusCss: 10 });
      if (sees(q, 4)) lake(e + a * Math.cos(w), n + b * Math.sin(w), (g) => drawSwimmer(g, X(q), Y(q), (r.u - q.u) * worldW, (r.v - q.v) * worldH, k, t + i, { ...COLOURS[i + 9], mode }));
    }

    // ---- the slide
    if (now.full > 0.25) {
      const o = D.sliderAt(t, O), q = D.at(o.e, o.n, o.z), i = o.nth % 9, x = X(q), y = Y(q), dir = Math.cos(D.angle(o.de, o.dn)) >= 0 ? 1 : -1;
      card('seebad:slide', 'On the slide', { waits: 'Ready to go', slides: 'Going down', splash: 'In the water', wades: 'Going back to the steps' }[o.stage], q, { moves: true, radiusCss: 9 });
      if (sees(q, 4)) {
        if (o.stage === 'splash') { const f = o.f; water(q, (g) => drawSplash(g, x, y, k, Math.max(0.01, f), { mode })); } else if (o.stage === 'wades') water(q, (g) => { R.drawRings(g, x, y, k, mode, t, 0); drawWading(g, x, y, k, CHILDREN[i], { face: -1, walk: t * 4 }, 0.25, mode); });
        else ground(q, 0.9, (g) => drawFigure(g, x, y, k, CHILDREN[i], { face: dir, sit: true, bare: true, lean: 0.1, hands: Math.sin(o.nth * 5) > 0 ? [[0.25, 1.3], [0.2, 1.3]] : undefined }, mode), null, 'landmark');
      }
    }

    // ---- the tower
    if (now.divers) {
      const show = (o, i, id) => {
        const q = D.at(o.e, o.n, o.z), x = X(q), y = Y(q), look_ = SUITED[i], c = COLOURS[i], stage = o.stage, f = o.f, dx = (o.de * 0.2079 + o.dn * 0.9781), dy = (o.de * 0.9781 - o.dn * 0.2079) * 0.5;
        if (id !== null) card(id, 'Jumping from the diving tower', o.sub, q, { moves: true, radiusCss: 13, specs: [PLACE, ['Tower', 'About 3 m high, on a platform in the lake']] });
        if (!sees(q, 5)) return;
        if (stage === 'under') water(q, (g) => drawSplash(g, x, y, k, Math.max(0.01, f), { mode }), 2); else if (stage === 'swims') lake(o.e, o.n, (g) => drawSwimmer(g, x, y, dx, dy, k, t + i, { cap: look_.hat === 'none' ? '#6a4a30' : c.cap, suit: c.suit, mode }));
        else if (stage === 'jumps') list.push({ layer: 'landmark', sortY: q.v * worldH + 40, draw: (g) => { const s = D.at(o.e, o.n); g.fillStyle = 'rgba(8,30,44,0.26)'; g.beginPath(); g.ellipse(X(s), Y(s), 0.45 * k, 0.2 * k, 0, 0, 6.2832); g.fill(); const turn = i % 2 ? (dx < 0 ? -1 : 1) * (0.1 + 2.7 * f) : 0.12 * Math.sin(f * 6); drawDiver(g, x, y - 0.95 * k, k, turn, i % 2 ? Math.sin(f * Math.PI) ** 2 * 0.5 : Math.sin(f * Math.PI) * 0.8, { cap: look_.hat === 'none' ? null : c.cap, suit: c.suit, mode }); } });
        else { const up = stage === 'bounces' ? Math.abs(Math.sin(f * Math.PI * 2)) * 0.28 * k : 0; ground(q, 0.9, (g) => drawFigure(g, x, y - up, k, look_, { face: dx < 0 ? -1 : 1, bare: stage !== 'walks', walk: stage === 'walks' || stage === 'climbs' ? t * 5 : undefined, hands: stage === 'climbs' ? [[0.3, 1.25], [0.28, 0.95]] : stage === 'bounces' && f > 0.6 ? [[0.3, 1.6], [0.25, 1.6]] : undefined }, mode), null, o.z > 8 ? 'landmark' : 'ground_y'); }
      };
      show(D.diverAt(0, t, O), 4, 'seebad:sprungturm_diver'); show(D.diverAt(1, t, P), 7, 'seebad:sprungturm_second'); if (now.full > 0.5) show(D.hopperAt(t, {}), 14, null);
    }
    return list;
  }

  return {
    id: 'seebad', name: 'Seebad Kilchberg', category: 'water', layers: ['water', 'ground_y', 'landmark'], priority: 28, enabledByDefault: true,
    init() { counts = { seebadDivers: 0, seebadSwimmers: 0 }; cards = []; },
    update(_dt, ctx) { if (ctx) look(ctx); },
    getDrawables, getInspectables: () => cards,
    getAudioSignals(ctx) {
      if (!ctx || !ctx.animData) return []; look(ctx); const t = Number.isFinite(ctx.tSec) ? ctx.tSec : 0;
      return [{ what: 'bath', id: 'seebad', u: 0.4095, v: 0.722, swimmers: counts.seebadSwimmers, diver: now.divers, dive: (((t / 11.5) % 1) + 1) % 1, du: 0.41217, dv: 0.73451 }];
    },
    getLivingCounts: () => ({ ...counts }),
  };
}
