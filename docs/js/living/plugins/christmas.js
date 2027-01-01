/**
 * December in Kilchberg: lit firs on four squares, the Chlausmarkt in the farmyard of the Stockengut on the
 * weekends of Advent, and stars on the street lamps of the main streets.
 *
 * The calendar (days, hours, strength of the lights) is evalActiveEvents() of municipal_events.js.
 */

import { hashCoords } from '../../sim/rng.js?v=33.10';
import { shadeHex } from '../../render/vehicles.js?v=33.10';
import { drawFir, drawStall, drawString, drawTable, star } from '../../render/christmas.js?v=33.10';
import { RISE } from '../../render/solid.js?v=33.10';
import { blitGlow, drawMiniPersonV2, drawSmokePuffs } from '../draw.js?v=33.10';
import { townLights } from '../town_lights.js?v=33.10';
import { evalActiveEvents } from './municipal_events.js?v=33.10';

const U = 1 / (0.11 * 27971);                                          // one metre across, in parts of the picture
const V = 0.5 / (0.11 * 12293);                                        // one metre towards the viewer on level ground
const MARKET = { u: 0.51833, v: 0.20927, z: 508.7 };                    // middle of the farmyard in front of the big barn

/** Firs: place, height of the ground, size. */
const FIRS = [
  { u: 0.51935, v: 0.20880, z: 508.6, size: 0.92 },                    // Stockengut, middle of the market
  { u: 0.29852, v: 0.31772, z: 511.1, size: 0.78 },                    // by the Reformed church
  { u: 0.55504, v: 0.38002, z: 479.6, size: 0.82 },                    // in front of the Gemeindehaus
  { u: 0.37861, v: 0.65316, z: 413.8, size: 0.95 },                    // chocolate museum
];

/** Stalls and tables of the market in metres from its middle, as one sees them: across, towards the viewer; the stalls with their heading in degrees. */
const STALLS = [
  [-18.2, 1.6, -52], [-14.4, -5.6, -9], [-9.6, -6.8, -9], [-4.8, -7.4, -9], [6.4, -6.2, -9], [11.2, -6.8, -9], [16.0, -6.0, 4], [19.6, 0.4, 50],
].map(([gx, gy, heading], i) => ({ gx, gy, heading, kind: i }));
const TABLES = [[-11.8, 2.6], [-15.0, 8.2], [-6.6, 4.4], [-1.6, 2.2], [7.6, 1.6], [12.2, -0.4]];
const STREETS = /seestrasse|dorfstrasse|alte_landstrasse|bahnhofstrasse|kirchenweg/;

const COATS = ['#b8433f', '#35588f', '#3f7a5c', '#6a4a86', '#b57a3a', '#3d4654', '#9a4766', '#7c8a96'];
const PANTS = ['#2a3444', '#3a4252', '#41414a', '#4a3f38'];
const HAIR = ['#2d241c', '#5c4028', '#8a6842', '#3a3430', '#b89458'];
const WOOL = ['#c23b3b', '#e8dfc6', '#3f6f9e', '#d8a23e', '#4d7f5a'];
const pick = (list, h) => list[h % list.length];

/** Guests: around the tables, and in front of the stalls. */
const GUESTS = [];
TABLES.forEach(([x, y], t) => { const n = 3 + (t % 2); for (let i = 0; i < n; i++) { const a = (i / n) * 6.28 + t * 0.9 + 0.4; GUESTS.push({ gx: x + Math.cos(a) * 0.95, gy: y + Math.sin(a) * 0.95, face: Math.cos(a) > 0 ? -1 : 1, does: t % 2 ? 'Eating chestnuts' : 'Drinking mulled wine' }); } });
STALLS.forEach((s, t) => {
  const a = (s.heading * Math.PI) / 180;
  for (let i = 0; i < 2 + (t % 2); i++) { const l = -0.9 + i * 0.95; const w = 2.5 + (i % 2) * 0.5; GUESTS.push({ gx: s.gx + Math.cos(a) * l - Math.sin(a) * w, gy: s.gy + Math.sin(a) * l + Math.cos(a) * w, face: i % 2 ? -1 : 1, does: 'Looking at a stall' }); }
});
for (let i = 0; i < 9; i++) { const gx = -11 + i * 3.3; GUESTS.push({ gx, gy: 7.2 - gx * 0.3 - (i % 3) * 1.6, face: i % 2 ? 1 : -1, walk: 1.8 + (i % 3) * 0.8 }); }      // along the lower edge of the yard
GUESTS.forEach((p, i) => { const h = hashCoords(i, 77, 0xad7e); Object.assign(p, { coat: pick(COATS, h), pants: pick(PANTS, h >>> 4), hair: pick(HAIR, h >>> 7), hat: (h >>> 11) % 3 ? pick(WOOL, h >>> 13) : null, scarf: (h >>> 17) % 2 ? pick(WOOL, h >>> 19) : null, ph: (h % 628) / 100 }); });

export function createChristmasPlugin() {
  let lamps = null;                                                    // street lamps that carry a star
  let counts = { stars: 0, firs: 0, stalls: 0 };
  let inspectables = [];

  function lampsWithStars(ctx) {
    if (lamps) return lamps;
    const L = townLights();
    const roads = ctx.animData && ctx.animData.roads;
    if (!L || !Array.isArray(roads)) return [];
    const way = [];
    const feeders = (ctx.animData.network && ctx.animData.network.feeders) || [];
    for (const r of [...roads, ...feeders]) if (STREETS.test(r.id || '') && Array.isArray(r.pts)) for (const p of r.pts) way.push([p[0] * L.W, p[1] * L.H]);
    lamps = L.lamps.filter((l) => way.some(([x, y]) => Math.abs(x - l[0]) < 210 && Math.abs(y - (l[4] ?? l[1])) < 95)
      || FIRS.some((f) => Math.hypot(f.u * L.W - l[0], (f.v * L.H - l[1]) * 2) < 620));
    return lamps;
  }

  return {
    id: 'christmas',
    name: 'Advent & Christmas',
    category: 'events',
    layers: ['ground_y', 'overlay'],
    priority: 36,
    enabledByDefault: true,

    init() { lamps = null; inspectables = []; },

    getDrawables(cam, ctx) {
      counts = { stars: 0, firs: 0, stalls: 0 };
      inspectables = [];
      const { depthMgr, worldW, worldH, wScale, tSec, mode, wind } = ctx;
      const c = ctx.clock || {};
      const override = ctx.eventOverride || (ctx.shared && ctx.shared.eventOverride) || null;
      if (c.month !== 12 && override !== 'advent') return [];
      const ev = evalActiveEvents(c, ctx.weather, override);
      const k = 4 * wScale * cam.scale;                                // canvas points per metre
      if (k < 0.9) return [];
      const on = mode === 'day' ? 0 : (mode === 'night' ? 1 : 0.8);
      const snow = !!(ctx.weather && (Number(ctx.weather.snowCover) > 0.35 || ctx.weather.condition === 'snow'));
      const isNight = mode === 'night';
      const list = [];
      const put = (u, v, z, r, up, draw) => {
        if (!ctx.boxInView(u - r * U, v - up * RISE * V * 2, u + r * U, v + r * V)) return;
        const wx = u * worldW; const wy = v * worldH; const m = 4 * wScale;
        list.push({
          layer: 'ground_y', sortY: wy, depthMasked: !!depthMgr, wx, wy, bounds: { ex: r * m, eyUp: up * m, eyDn: r * 0.6 * m },
          d16: depthMgr && depthMgr.evalWalkerD16 ? depthMgr.evalWalkerD16(wx, wy, z + 0.6, worldW, worldH, false) : 0, extraVertPx: 4, draw,
        });
      };

      for (const f of FIRS) {
        put(f.u, f.v, f.z, 6.5, 11, (g) => drawFir(g, ctx.toX(f.u), ctx.toY(f.v), k * f.size, mode, snow, tSec, on));
        counts.firs++;
      }

      const M = MARKET;
      if (ev.chlausmarkt && ctx.boxInView(M.u - 27 * U, M.v - 40 * V, M.u + 27 * U, M.v + 24 * V)) {
        const place = (gx, gy) => [M.u + gx * U, M.v + gy * V];
        const ground = (u, v) => { const z = depthMgr && depthMgr.groundAt ? depthMgr.groundAt(u, v) : NaN; return Math.abs(z - M.z) < 4 ? z : M.z; };
        const card = {
          title: 'Chlausmarkt',
          sub: ev.chlausmarktLateGlow ? 'Open until 21:00' : 'Christmas market with mulled wine, chestnuts and biscuits',
          specs: [['Location', 'Stockengut, in the farmyard'], ['Hours', 'Advent weekends 14:00–20:00 (lights to 21:00)'], ['Stalls', `${STALLS.length} wooden stalls around the fir`]],
        };
        const lit = Math.max(on, 0.0);
        inspectables.push({
          kind: 'municipal_event', id: 'event:chlausmarkt_kilchberg', wx: FIRS[0].u * worldW, wy: FIRS[0].v * worldH, radiusCss: 22, reach: [2.6, 9], ...card,
        });
        STALLS.forEach((s, i) => {
          const [u, v] = place(s.gx, s.gy);
          inspectables.push({ kind: 'municipal_event', id: `event:chlausmarkt_kilchberg:${i}`, still: true, wx: u * worldW, wy: v * worldH, reach: [2, 2.6], ...card });
          put(u, v, ground(u, v), 3.4, 4.6, (g) => {
            const x = ctx.toX(u); const y = ctx.toY(v);
            drawStall(g, x, y, k, s.kind, s.heading, mode, snow, tSec, lit);
            if (i % 2 === 0 && !ev.chlausmarktLateGlow) drawSmokePuffs(g, x + 0.5 * k, y - 1.5 * k, k / 4, tSec, wind, { count: 6, rate: 0.16, phaseOff: i * 0.31, drift: 5, rise: 9, baseSz: 0.9, growSz: 2.6, isNight, isSunset: mode === 'sunset', alpha: 0.42 });
          });
          counts.stalls++;
        });
        TABLES.forEach(([gx, gy]) => { const [u, v] = place(gx, gy); put(u, v, ground(u, v), 1, 1.8, (g) => drawTable(g, ctx.toX(u), ctx.toY(v), k, mode, lit)); });
        const shown = ev.chlausmarktLateGlow ? 6 : GUESTS.length;
        for (let i = 0; i < shown; i++) {
          const p = GUESTS[i];
          const way = p.walk ? Math.sin(tSec * 0.22 + p.ph) * p.walk : 0;
          const [u, v] = place(p.gx + way, p.gy);
          const face = p.walk ? (Math.cos(tSec * 0.22 + p.ph) > 0 ? 1 : -1) : p.face;
          inspectables.push({ kind: 'pedestrian', id: `chlausmarkt:${i}`, moves: true, wx: u * worldW, wy: v * worldH, title: 'Visitor at the Chlausmarkt', sub: p.does || 'Strolling past the stalls', specs: [['Where', 'Stockengut']] });
          put(u, v, p.z || (p.z = depthMgr && depthMgr.hasDepthMap && depthMgr.hasDepthMap() ? ground(u, v) : 0) || M.z, 0.8, 2.2, (g) => drawMiniPersonV2(g, ctx.toX(u), ctx.toY(v), ctx.s * 0.9, {
            coatCol: shadeHex(p.coat, 1, mode), pantsCol: p.pants, hairCol: p.hair, hatCol: p.hat, scarfCol: p.scarf, facing: face, isNight,
            isChatting: !p.walk, phase: p.walk ? tSec * 3.1 + p.ph : tSec * 1.3 + p.ph, canvasW: cam.width, canvasH: cam.height,
          }));
        }
        const tree = FIRS[0];
        list.push({
          layer: 'overlay', sortY: 0,
          draw(g) {
            const x0 = ctx.toX(tree.u); const y0 = ctx.toY(tree.v) - 7.0 * RISE * k;
            STALLS.forEach((s, i) => { const [u, v] = place(s.gx, s.gy); drawString(g, x0, y0, ctx.toX(u), ctx.toY(v) - 3.15 * RISE * k, 0.55 * k, k, tSec, lit, i); });
          },
        });
      }

      if (on > 0 && k > 1.2) {
        const stars = lampsWithStars(ctx);
        const L = townLights();
        list.push({
          layer: 'overlay', sortY: 1,
          draw(g) {
            for (let i = 0; i < stars.length; i++) {
              const l = stars[i];
              const u = l[0] / L.W; const v = l[1] / L.H;
              const x = ctx.toX(u); const y = ctx.toY(v) + 1.25 * k;    // hangs on the pole under the lamp
              if (!ctx.inView(x, y, 30)) continue;
              if (depthMgr && depthMgr.isOccludedAt && depthMgr.isOccludedAt(u * worldW, v * worldH, Math.round(((l[2] + 2400) / 4800) * 65535), worldW, worldH)) continue;
              const a = on * (0.88 + 0.12 * Math.sin(tSec * 1.1 + i * 1.7));
              blitGlow(g, x, y, 2.0 * k, '255,214,130', 0.50 * a);
              star(g, x, y, 0.95 * k, a);
              if (k > 5) star(g, x, y, 0.42 * k, a, '255,250,230');
              counts.stars++;
            }
          },
        });
      }
      return list;
    },

    getInspectables() { return inspectables; },
    /** The guests of the market talk: together with the residents who are there they are one crowd. A drawn guest stands for five (2,000 : 9,528), of whom half talk. */
    getAudioSignals(ctx) {
      const c = ctx.clock || {}, override = ctx.eventOverride || (ctx.shared && ctx.shared.eventOverride) || null;
      if (c.month !== 12 && override !== 'advent') return [];
      const ev = evalActiveEvents(c, ctx.weather, override); if (!ev.chlausmarkt) return [];
      return [{ what: 'gathering', id: 'chlausmarkt', stays: true, u: MARKET.u, v: MARKET.v, n: 2.5 * (ev.chlausmarktLateGlow ? 6 : GUESTS.length), young: 0 }];
    },
    getLivingCounts() { return { christmasFirs: counts.firs, marketStalls: counts.stalls, lampStars: counts.stars }; },
    destroy() { lamps = null; },
  };
}
