/**
 * Bathers at the Sulzergut and at the Navillepark on days when the Seebad is full: towels on the lawn, somebody standing in the water by the shore, and swimmers
 * who get up, climb in, swim a round and lie down again. Where everybody is follows from the time (../../sim/park_bathing.js). The count is reported as
 * parkBathers, never as pedestrians.
 */
import * as D from '../../sim/seebad_day.js?v=33.12';
import * as P from '../../sim/park_bathing.js?v=33.12';
import * as R from '../../render/seebad.js?v=33.12';
import { startPicture } from '../../render/schwinget.js?v=33.12';
import { computeLakeLeisureProfile } from '../../sim/vessel_sim.js?v=33.12';
import { drawSwimmer } from '../../render/bathers.js?v=33.12';
import { drawWading } from '../../render/lake_crossing.js?v=33.12';
import { bather, drawFigure, swimColours } from '../../render/lake_figures.js?v=33.12';

const SUITED = Array.from({ length: 12 }, (_, i) => ({ ...bather(i * 3 + 2, 'suit'), id: `pb${i}`, hat: 'none' }));
const CHILDREN = Array.from({ length: 4 }, (_, i) => ({ ...SUITED[i * 2 + 1], id: `pk${i}`, tall: 0.72 + (i % 3) * 0.05 }));
const COLOURS = Array.from({ length: 12 }, (_, i) => swimColours(i * 2 + 1));
const DOES = { goes: 'On the way to the water', in: 'Getting into the water', swims: 'Swimming a round', out: 'Coming out of the water', returns: 'Going back to the towel' };
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x), come = (fill, need) => clamp01((fill - need) / 0.004);

export function createParkBathingPlugin() {
  let cards = [], fill = 0, bathers = 0;
  const near = P.PLACES.map(() => 0), O = {};

  function look(ctx) {
    const c = ctx.clock, w = ctx.weather, open = D.isSeason(c) && D.isOpen(c) && ctx.mode !== 'night'; fill = open ? P.filled(D.busy(c, w, computeLakeLeisureProfile(c, w, ctx.mode).level)) : 0; bathers = 0;
    P.PLACES.forEach((s, i) => { near[i] = 0; if (!fill) return; for (const r of s.rest) if (fill > r.need) { near[i]++; if (r.pair && !r.shade) near[i]++; } for (const r of s.wade) if (fill > r.need) near[i]++; bathers += near[i]; });
  }

  function getDrawables(cam, ctx) {
    cards = []; look(ctx); if (!fill) return [];
    const { worldW, worldH, wScale, mode, tSec, depthMgr } = ctx, t = Number.isFinite(tSec) ? tSec : 0, list = [], m = 4 * wScale, k = m * cam.scale, masks = !!(depthMgr && depthMgr.isWaterMaskReady);
    const X = (q) => ctx.toX(q.u), Y = (q) => ctx.toY(q.v), sees = (q, r) => ctx.inView(X(q), Y(q), r * k + 8), soft = (a, draw) => (a >= 1 ? draw : (g) => { const was = g.globalAlpha; g.globalAlpha = was * a; draw(g); g.globalAlpha = was; });
    /** Behind trees and houses; `cover`: a thing of its own for whatever never moves. */
    const ground = (q, reach, draw, cover = null) => list.push({ layer: 'ground_y', sortY: q.v * worldH, depthMasked: masks, cover, wx: q.u * worldW, wy: q.v * worldH, d16: q.d16, extraVertPx: 3, bounds: { ex: reach * m, eyUp: 2.4 * m, eyDn: 0.6 * m }, draw });
    const water = (q, draw) => list.push({ layer: 'water', sortY: q.v * worldH, draw });
    P.PLACES.forEach((s, no) => {
      if (!near[no] || !(sees(s.mid, 60) || sees(s.sea, 60))) return;
      startPicture(6);
      const specs = [['Place', s.name]];
      cards.push({ kind: 'vignette', id: `park_bathing:${s.id}`, wx: s.mid.u * worldW, wy: s.mid.v * worldH, radiusCss: 16, title: `Bathing at the ${s.name}`, sub: 'The Seebad is full today, so some people come here', specs: [...specs, ['People', `${near[no]}`]] });
      for (const r of s.rest) {
        const a = come(fill, r.need); if (!a) continue;
        const o = r.trip ? P.goerAt(r, s.gate, s.water, t, O) : null, away = o && o.stage !== 'rests';
        if (sees(r, 4)) { const lying = away ? { ...r, kind: 3 } : r; ground(r, 2.6, soft(a, (g) => R.drawResting(g, X(r), Y(r), k, mode, lying)), r); }
        if (!away) continue;
        const { stage, e, n, z, de, dn, f } = o, q = D.at(e, n, z), who = r.i % 12, x = X(q), y = Y(q), dx = de * 0.2079 + dn * 0.9781, dy = (de * 0.9781 - dn * 0.2079) * 0.5, face = dx < 0 ? -1 : 1;
        cards.push({ kind: 'vignette', id: `park_bathing:${s.id}_${r.i}`, wx: q.u * worldW, wy: q.v * worldH, radiusCss: 10, title: `Bather at the ${s.name}`, sub: DOES[stage], specs, moves: true });
        if (!sees(q, 4)) continue;
        if (stage === 'swims') water(q, soft(a, (g) => drawSwimmer(g, x, y, dx, dy, k, t + r.i, { ...COLOURS[who], cap: SUITED[who].hair || COLOURS[who].cap, mode })));
        else if (stage === 'in' || stage === 'out') { const deep = stage === 'in' ? f : 1 - f; ground(q, 1.2, soft(a, (g) => { if (deep > 0.45) { R.drawRings(g, x, y, k, mode, t, r.i * 0.3); drawWading(g, x, y, k, SUITED[who], { face, walk: t * 4 }, 1 - (deep - 0.45) * 1.1, mode); } else drawFigure(g, x, y, k, SUITED[who], { face, walk: t * 4, lean: 0.1 }, mode); })); }
        else ground(q, 0.9, soft(a, (g) => drawFigure(g, x, y, k, SUITED[who], { face, walk: t * 5.4 + r.i }, mode)));
      }
      for (const p of s.wade) {
        const a = come(fill, p.need); if (!a || !sees(p, 3)) continue;
        water(p, soft(a, (g) => { const w = t * 0.14 + p.i * 2.4 + no, x = X(p) + 0.7 * Math.sin(w) * k; R.drawRings(g, x, Y(p), k, mode, t, p.i * 0.37); drawWading(g, x, Y(p), k, (p.small ? CHILDREN : SUITED)[p.i + no], { face: Math.cos(w) > 0 ? 1 : -1, walk: t * 1.8, hands: Math.sin(t * 0.5 + p.i) > 0.6 ? [[0.4, 0.8], [0.34, 0.75]] : undefined }, 0.5, mode); }));
      }
    });
    return list;
  }

  return {
    id: 'park_bathing', name: 'Bathing at the Sulzergut and the Navillepark', category: 'water', layers: ['water', 'ground_y'], priority: 29, enabledByDefault: true,
    init() { cards = []; fill = 0; bathers = 0; near.fill(0); },
    update(_dt, ctx) { if (ctx) look(ctx); },
    getDrawables, getInspectables: () => cards,
    getAudioSignals(ctx) { if (!ctx || !ctx.animData) return []; look(ctx); return P.PLACES.map((s, i) => ({ what: 'bath', id: s.id, u: s.sea.u, v: s.sea.v, swimmers: near[i] * 0.4 })).filter((f) => f.swimmers > 0); },
    getLivingCounts: () => ({ parkBathers: bathers }),
  };
}
