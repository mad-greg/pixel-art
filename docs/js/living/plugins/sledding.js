/**
 * Sledding on the meadow beside the Tannenweg: 82 m long, 17 m down. Fifteen children with wooden sledges ride down, wait a moment at the bottom and
 * pull the sledge up again along the side, on days with snow from 9 to 17 o'clock. Everybody's place is worked out from the time alone.
 */
import { drawParts, rgbOf, sledge } from '../../render/animals.js?v=23.1';
import { shadeHex } from '../../render/vehicles.js?v=23.1';
import { mulberry32 } from '../../sim/rng.js?v=23.1';
import { project } from '../../town/net.js?v=23.1';
import { drawMiniPersonV2, drawSpot } from '../draw.js?v=23.1';

export const OPEN = 9 * 3600, CLOSE = 17 * 3600;
// the two edges of the hill from the top to the bottom, in metres east, north and above 400 m: beside the street, where they walk up, and the far one
const NEAR = [[83.6, -716, 70.5], [91.6, -713.2, 68.7], [99.4, -710.4, 66.8], [107, -707.5, 64.9], [114.7, -704.6, 62.9], [122.1, -701.7, 60.8], [129.7, -698.8, 58.9], [138.1, -696.1, 57.3], [146.9, -693.5, 55.9], [155.9, -690.9, 54.6], [165.1, -688.3, 53.5]];
const FAR = [[81.8, -693.6, 70.2], [90, -691.7, 68.4], [97, -689.6, 66.2], [103.4, -687.3, 63.8], [110.2, -685.2, 61.6], [118.2, -683.2, 59.7], [126, -681.2, 58], [135.1, -679.6, 56.7], [144.1, -677.9, 55.5], [152.8, -676.1, 54.2], [161.6, -674.4, 53]];
const LONG = 84, LANES = [0.24, 0.44, 0.64], SIDE = -0.14, ROUND = 100, STOP = 14, KICK = 4;
const COATS = ['#dc2626', '#2563eb', '#16a34a', '#f59e0b', '#db2777', '#0891b2', '#7c3aed', '#ea580c'], HATS = ['#fef08a', '#fb7185', '#f8fafc', '#38bdf8', '#f97316', '#a3e635'], SCARFS = ['#f8fafc', '#fde047', '#ef4444', '#38bdf8'], TROUSERS = ['#1e293b', '#334155', '#1f2937', '#3b2f4a'];

/** The children: which lane, how fast, and when in the round each one starts. */
export const CHILDREN = (() => {
  const rnd = mulberry32(0x51ed), pick = (l) => l[Math.floor(rnd() * l.length)];
  return Array.from({ length: 15 }, (_, i) => {
    const fast = 6.2 + 1.8 * rnd(), free = KICK * Math.acosh(Math.exp((LONG - STOP) / (fast * KICK))), v = fast * Math.tanh(free / KICK), brake = (2 * STOP) / v, down = free + brake;
    const look = { coat: COATS[(i * 3) % COATS.length], hat: pick(HATS), scarf: pick(SCARFS), pants: pick(TROUSERS) };
    return { i, look, lane: LANES[i % 3], sway: rnd() * 6.283, fast, free, v, brake, down, cheer: 3.5 + 2 * rnd(), wait: 6 + 2 * rnd(), start: (i / 15) * ROUND + (rnd() - 0.5) * 2, tall: 0.62 + 0.12 * rnd(), colours: { coat: rgbOf(look.coat), trousers: rgbOf(look.pants), scarf: rgbOf(look.scarf), hat: rgbOf(look.hat) } };
  });
})();
const PARENTS = [{ f: -0.035, w: 0.05, coat: '#3a4557', hat: '#8a3b3b', face: 1 }, { f: -0.03, w: 0.12, coat: '#6a3b41', hat: '#e8e2d2', face: -1 }, { f: 1.07, w: 0.02, coat: '#33524a', hat: '#d9a63c', face: -1, wave: true }];

const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
/** A place on the hill: `f` from the top (0) to the bottom (1), `w` across, from the edge at the street (0) to the far edge (1). */
export function onHill(f, w, o = {}) {
  const p = f * 10, i = Math.max(0, Math.min(9, Math.floor(p))), t = p - i;
  const a = (e, n) => e[i][n] + (e[i + 1][n] - e[i][n]) * t;
  o.x = a(NEAR, 0) + (a(FAR, 0) - a(NEAR, 0)) * w; o.y = a(NEAR, 1) + (a(FAR, 1) - a(NEAR, 1)) * w; o.z = a(NEAR, 2) + (a(FAR, 2) - a(NEAR, 2)) * w;
  return o;
}
const bend = (c, f) => c.lane + 0.03 * Math.sin(f * 5 + c.sway) * Math.sin(Math.PI * Math.max(0, Math.min(1, f)));

/** The way back: round the end of the lanes to the side, up there, and round the start to the lane again; `q` is the share of its length. */
const ways = new Map();
function wayUp(lane, q) {
  let L = ways.get(lane);
  if (!L) {
    L = []; const add = (f, w) => { const p = onHill(f, w), l = L[L.length - 1]; L.push({ f, w, p, s: l ? l.s + Math.hypot(p.x - l.p.x, p.y - l.p.y) : 0 }); };
    for (let i = 0; i < 16; i++) add(1 + 0.045 * Math.sin((Math.PI * i) / 16), lane + (SIDE - lane) * smooth(i / 16));
    for (let i = 0; i < 20; i++) add(1 - i / 20, SIDE);
    for (let i = 0; i <= 16; i++) add(-0.045 * Math.sin((Math.PI * i) / 16), SIDE + (lane - SIDE) * smooth(i / 16));
    ways.set(lane, L);
  }
  const s = q * L[L.length - 1].s; let i = 1; while (i < L.length - 1 && L[i].s < s) i++;
  const a = L[i - 1], b = L[i], t = (s - a.s) / (b.s - a.s || 1); return [a.f + (b.f - a.f) * t, a.w + (b.w - a.w) * t];
}

/** What a child does at a moment: { does: 'wait' | 'ride' | 'cheer' | 'climb', f, w, v } */
export function childAt(c, sec, o = {}) {
  let t = ((((sec - c.start) % ROUND) + ROUND) % ROUND);
  if (t < c.down) {
    const s = t < c.free ? c.fast * KICK * Math.log(Math.cosh(t / KICK)) : LONG - STOP + c.v * (t - c.free) - (c.v / c.brake) * 0.5 * (t - c.free) ** 2;
    o.does = 'ride'; o.f = s / LONG; o.w = bend(c, o.f); o.v = t < c.free ? c.fast * Math.tanh(t / KICK) : c.v * (1 - (t - c.free) / c.brake); o.brakes = t > c.free; return o;
  }
  t -= c.down;
  if (t < c.cheer) { o.does = 'cheer'; o.f = 1; o.w = c.lane; o.v = 0; return o; }
  t -= c.cheer;
  const up = ROUND - c.down - c.cheer - c.wait;
  if (t < up) { const [f, w] = wayUp(c.lane, t / up); o.does = 'climb'; o.v = 1.3; o.f = f; o.w = w + 0.02 * Math.sin(f * 9 + c.sway) * Math.sin(Math.PI * Math.max(0, Math.min(1, f))); return o; }
  o.does = 'wait'; o.f = 0; o.w = c.lane; o.v = 0; return o;
}

export function createSleddingPlugin() {
  let on = false, sec = 0, seen = 0, cards = [], kids = [], heard = 0, deck = [], last = -1; const rnd = mulberry32(0x2f1d), P = {}, H = {}, Q = {};

  function update(dt, ctx) {
    const w = ctx.weather || {}, c = ctx.clock || {}, day = c.zurichSecOfDay ?? 0, snow = w.condition === 'snow' || Number(w.snowCover) > 0.25;
    seen = snow ? smooth((day - OPEN) / 60) * smooth((CLOSE - day) / 60) : 0; on = seen > 0; sec = ctx.tSec; if (!on) { cards = []; kids = []; }
  }

  /** The tracks lie in the kept ground of the app: they cost nothing while nothing changes. */
  function getGround(ctx) {
    if (!on) return null;
    const { mode, worldW, worldH, wScale } = ctx, dim = mode === 'night' ? 0.6 : 1;
    return {
      key: `sledding${Math.round(seen * 5)}`,
      paint(g, scale, ox, oy, rect = null) {
        const k = 4 * wScale * scale, at = (f, wide) => { onHill(f, wide, H); project(H.x, H.y, H.z, P); return [ox + P.u * worldW * scale, oy + P.v * worldH * scale]; }, a = at(0, 0), b = at(1, 1);
        if (rect && (b[0] + 9 * k < rect.x0 || a[0] - 9 * k > rect.x1 || b[1] + 9 * k < rect.y0 || a[1] - 9 * k > rect.y1)) return;
        const was = g.globalAlpha, cap = g.lineCap, join = g.lineJoin; g.lineCap = g.lineJoin = 'round';
        const way = (wide, f0, f1, col, thick, side = 0) => { g.strokeStyle = col; g.lineWidth = Math.max(0.6, thick * k); g.beginPath(); for (let i = 0; i <= 24; i++) { const f = f0 + ((f1 - f0) * i) / 24, p = at(f, wide(f)); g[i ? 'lineTo' : 'moveTo'](p[0], p[1] + side * k); } g.stroke(); };
        // pressed snow on the lanes, the trodden way up beside them, round both ends
        for (const l of LANES) { g.globalAlpha = was * seen * dim; way(() => l, -0.01, 0.98, 'rgba(120,146,186,0.10)', 2.6); way(() => l, -0.005, 0.99, 'rgba(120,146,186,0.12)', 1.5); }
        for (const [thick, alpha] of [[1.7, 0.10], [1.1, 0.13], [0.5, 0.12]]) way(() => SIDE, 0, 1, `rgba(96,116,152,${alpha})`, thick);
        for (const e of [0, 1]) { g.strokeStyle = 'rgba(96,116,152,0.13)'; g.lineWidth = Math.max(0.6, 1.2 * k); g.beginPath(); for (let i = 0; i <= 14; i++) { const q = i / 14, p = at((e ? 1 : 0) + (e ? 0.045 : -0.045) * Math.sin(Math.PI * q), SIDE + (LANES[2] - SIDE) * smooth(q)); g[i ? 'lineTo' : 'moveTo'](...p); } g.stroke(); }
        // the lines of the runners: two for every child, a dark one and the light on its edge
        if (k > 1.2) for (const c of CHILDREN) for (const side of [-0.11, 0.11]) { way((f) => bend(c, f), 0, 0.985, 'rgba(92,116,158,0.34)', 0.07, side); if (k > 5) way((f) => bend(c, f), 0, 0.985, 'rgba(255,255,255,0.5)', 0.05, side + 0.06); }
        g.globalAlpha = was; g.lineCap = cap; g.lineJoin = join;
      },
    };
  }

  function getDrawables(cam, ctx) {
    cards = []; kids = []; if (!on) return [];
    if (typeof ctx.boxInView === 'function' && !ctx.boxInView(0.276, 0.515, 0.312, 0.59)) return [];
    const { worldW, worldH, wScale, mode, tSec, depthMgr } = ctx, list = [], night = mode === 'night', s = Math.max(0.85, ctx.s), k = 4 * s, m = 4 * wScale;
    if (!ctx.groundKept) { const f = getGround(ctx); list.push({ layer: 'ground_y', sortY: -9e8, draw: (g) => f.paint(g, cam.scale, ctx.toX(0), ctx.toY(0)) }); }
    const put = (q, draw, wide = 1.8) => { list.push({ layer: 'ground_y', sortY: q.wy, depthMasked: !!depthMgr, wx: q.wx, wy: q.wy, bounds: { ex: wide * m, eyUp: 2.2 * m, eyDn: 1.1 * m }, d16: q.d16, extraVertPx: 2, draw }); };
    const spot = (f, w) => { onHill(f, w, H); project(H.x, H.y, H.z, P); return { x: ctx.toX(P.u), y: ctx.toY(P.v), wx: P.u * worldW, wy: P.v * worldH, d16: P.d16, u: P.u, v: P.v, at: { ...H } }; };
    const person = (g, x, y, o, tall, more) => drawMiniPersonV2(g, x, y, s * tall, { coatCol: shadeHex(o.coat, 1, mode), pantsCol: o.pants || '#2b3040', hatCol: o.hat, scarfCol: o.scarf, isNight: night, canvasW: cam.width, canvasH: cam.height, ...more });
    const card = (id, q, sub, more) => cards.push({ kind: 'municipal_event', id, wx: q.wx, wy: q.wy, radiusCss: 14, title: 'Child with a sledge', sub, specs: [['Place', 'The hill beside the Tannenweg'], ['When', 'Days with snow, 09:00 to 17:00']], ...more });
    card('event:sledding', spot(0.45, 0.24), 'Fifteen children with wooden sledges', { title: 'Sledding', radiusCss: 24, still: true });

    for (const c of CHILDREN) {
      const o = childAt(c, tSec, Q), { does, f, w, v, brakes } = o, q = spot(f, w), n = childAt(c, tSec + 0.2, {}), h = spot(n.does === does ? n.f : f + 0.01, n.does === does ? n.w : w); q.c = c; q.does = does; q.v = v; kids.push(q);
      let dx = h.x - q.x, dy = h.y - q.y; const l = Math.hypot(dx, dy); if (l > 1e-4) { dx /= l; dy /= l; } else { dx = 0.86; dy = 0.5; }
      card(`sledding:child:${c.i}`, q, { ride: 'Riding down', cheer: 'At the bottom', climb: 'Walking up again', wait: 'Waiting at the top' }[does], { moves: true });
      if (does === 'ride') put(q, (g) => {
        const was = g.globalAlpha; g.globalAlpha = was * seen;
        drawParts(g, sledge(c.colours, Math.sin(tSec * 13 + c.sway) * 0.03 * v), q.x, q.y, dx, dy, k, mode, [0.6, 0.5]);
        if (v > 1.5) for (let i = 0; i < (brakes ? 9 : 5); i++) {       // powder behind the runners, a cloud of it when they brake
          const ph = (tSec * (brakes ? 2.2 : 3) + i * 0.23 + c.i * 0.4) % 1, back = (0.6 + ph * 0.16 * v) * k, wide = Math.sin(i * 2.4) * (0.2 + (brakes ? 0.7 : 0.25) * ph) * k;
          drawSpot(g, q.x - dx * back - dy * wide, q.y - dy * back + dx * wide * 0.5 - (0.1 + (brakes ? 0.75 : 0.4) * ph * (1 - ph) * 2.4) * k, (0.1 + 0.2 * ph) * k, `rgba(255,255,255,${((1 - ph) * Math.min(0.85, v * 0.14)).toFixed(2)})`);
        }
        g.globalAlpha = was;
      }, 2.6); else put(q, (g) => {
        const was = g.globalAlpha; g.globalAlpha = was * seen;
        if (does === 'climb') {                                          // the sledge follows on its cord
          const sx = q.x - dx * 1.35 * k, sy = q.y - dy * 1.35 * k, behind = dy > 0; const pull = () => { drawParts(g, sledge(null), sx, sy, dx, dy, k, mode, [0.55, 0.4]); g.strokeStyle = 'rgba(51,65,85,0.75)'; g.lineWidth = Math.max(0.6, 0.04 * k); g.beginPath(); g.moveTo(q.x - dx * 0.12 * k, q.y - 0.5 * k); g.quadraticCurveTo(q.x - dx * 0.5 * k, q.y - dy * 0.5 * k - 0.16 * k, sx + dx * 0.62 * k, sy + dy * 0.62 * k - 0.16 * k); g.stroke(); };
          if (behind) pull(); person(g, q.x, q.y, c.look, c.tall, { facing: dx < 0 ? -1 : 1, phase: tSec * 5.6 + c.sway }); if (!behind) pull();
        } else {
          drawParts(g, sledge(null), q.x + 0.75 * k, q.y + 0.12 * k, 0.86, 0.5, k, mode, [0.55, 0.4]);
          person(g, q.x, q.y, c.look, c.tall, { facing: does === 'cheer' ? -1 : 1, isWaving: does === 'cheer', phase: does === 'cheer' ? tSec * 4.2 + c.sway : 0.15 * Math.sin(tSec * 1.3 + c.sway) });
        }
        g.globalAlpha = was;
      }, 2.6);
    }
    PARENTS.forEach((p, i) => { const q = spot(p.f, p.w), wave = p.wave && Math.sin(tSec * 0.23) > 0.5; put(q, (g) => { const was = g.globalAlpha; g.globalAlpha = was * seen; person(g, q.x, q.y, p, 0.96, { facing: p.face, isWaving: wave, phase: wave ? tSec * 4 : 0.12 * Math.sin(tSec * 0.8 + i * 2) }); g.globalAlpha = was; }); });
    return list;
  }

  /** Children call out while they ride or cheer; never the same voice twice in a row. */
  function getAudioSignals() {
    const gone = sec - heard; heard = sec; if (!on || !kids.length || gone <= 0 || gone > 4) return [];
    const loud = kids.filter((q) => q.does === 'cheer' || (q.does === 'ride' && q.v > 3)); if (!loud.length || rnd() > gone * 0.16) return [];
    if (!deck.length) deck = Array.from({ length: 26 }, (_, i) => [rnd() + (i === last ? 1 : 0), i]).sort((a, b) => b[0] - a[0]).map((e) => e[1]);
    const q = loud[Math.floor(rnd() * loud.length)];
    return [{ u: q.u, v: q.v, x: q.at.x, y: q.at.y, z: q.at.z + 1, id: `sledding:${q.c.i}`, sound: 'kids', shot: true, exact: true, variant: (last = deck.pop()), rate: 0.94 + 0.18 * rnd(), level: 0.25 + 0.45 * rnd() * rnd() }];
  }

  return {
    id: 'sledding', name: 'Sledding', category: 'events', layers: ['ground_y'], priority: 38, enabledByDefault: true,
    init() { cards = []; kids = []; }, update, getDrawables, getGround, getInspectables: () => cards, getAudioSignals,
    getLivingCounts: () => ({ sledges: on ? CHILDREN.length : 0 }),
    getFollowTarget: (kind) => { if (kind !== 'sledding' || !on) return null; onHill(0.45, 0.24, H); project(H.x, H.y, H.z, P); return { wx: P.u * 27971, wy: P.v * 12293 }; },
  };
}
