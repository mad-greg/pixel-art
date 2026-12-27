/**
 * The smallest animals: frogs on their lily pads, butterflies and bees over the meadows, bats on summer nights. Larger animals live in nature.js.
 */

import { drawButterfly } from '../../render/animals.js?v=22.6';
import { drawBird } from '../../render/birds.js?v=22.6';
import { createRng } from '../../sim/rng.js?v=22.6';
import { drawWaterRipples } from '../draw.js?v=22.6';
import { drawFrogs, planted } from '../../render/reeds.js?v=22.6';

// Green Pond Frogs (Wasserfrosch) among the reeds
const FROG_PONDS = [
  { id: 'frog:morfanlage', u: 0.6685, v: 0.5087, count: 3, loc: 'Morfanlage Reed Shallows' },
  { id: 'frog:sulzergut', u: 0.3380, v: 0.7983, count: 3, loc: 'Sulzergut Reed Shallows' },
];

// Summer & spring butterfly/bee meadow zones (Zitronenfalter yellow, Admiral orange-white-black, Bläuling)
const MEADOW_ZONES = [
  [0.5450, 0.1750], // Stockengut meadow
  [0.4417, 0.4425], // Schlimberg vineyard edge
  [0.3135, 0.8000], // Sulzergut Park
  [0.3500, 0.4530], // C.F. Meyer-Haus garden
  [0.4468, 0.6422], // Navillepark
];
const BUTTERFLIES = [                                                 // fore wing, hind wing: brimstone, (red admiral), common blue
  [[250, 224, 84], [240, 206, 70]], null, [[250, 246, 226], [244, 236, 206]], null, [[106, 156, 238], [140, 180, 244]],
];
const ADMIRAL = [[226, 92, 34], [52, 38, 34]];
const BUTTERFLY_COUNT = 25;
const BEE_COUNT = 20;

// Pipistrelle Bat (Zwergfledermaus) dusk/night hunting zones
const BAT_ZONES = [
  [0.6680, 0.4980], // Morfanlage reeds
  [0.3200, 0.7950], // Sulzergut Park
  [0.2980, 0.3300], // Kirchhügel
  [0.6580, 0.2960], // Sanatorium woods
  [0.3540, 0.4460], // C.F. Meyer-Haus
  [0.4500, 0.6500], // Navillepark
];
const BAT_COUNT = 12;

// Pre-allocated deterministic pools (zero per-frame heap allocation)
const LAND_POOLS = (() => {
  const rng = createRng('kilchberg:wildlife-land:v16');

  const bfU = new Float32Array(BUTTERFLY_COUNT);
  const bfV = new Float32Array(BUTTERFLY_COUNT);
  const bfRu = new Float32Array(BUTTERFLY_COUNT);
  const bfRv = new Float32Array(BUTTERFLY_COUNT);
  const bfSpd = new Float32Array(BUTTERFLY_COUNT);
  const bfPh = new Float32Array(BUTTERFLY_COUNT);
  const bfCol = new Uint8Array(BUTTERFLY_COUNT);
  for (let i = 0; i < BUTTERFLY_COUNT; i++) {
    const z = MEADOW_ZONES[i % MEADOW_ZONES.length];
    bfU[i] = z[0] + rng.range(-0.008, 0.008);
    bfV[i] = z[1] + rng.range(-0.006, 0.006);
    bfRu[i] = rng.range(0.0018, 0.0044);
    bfRv[i] = rng.range(0.0014, 0.0034);
    bfSpd[i] = rng.range(0.45, 0.95);
    bfPh[i] = rng.range(0, Math.PI * 2);
    bfCol[i] = i % BUTTERFLIES.length;
  }

  const beeU = new Float32Array(BEE_COUNT);
  const beeV = new Float32Array(BEE_COUNT);
  const beeRu = new Float32Array(BEE_COUNT);
  const beeRv = new Float32Array(BEE_COUNT);
  const beeSpd = new Float32Array(BEE_COUNT);
  const beePh = new Float32Array(BEE_COUNT);
  for (let i = 0; i < BEE_COUNT; i++) {
    const z = MEADOW_ZONES[i % MEADOW_ZONES.length];
    beeU[i] = z[0] + rng.range(-0.006, 0.006);
    beeV[i] = z[1] + rng.range(-0.005, 0.005);
    beeRu[i] = rng.range(0.0009, 0.0022);
    beeRv[i] = rng.range(0.0007, 0.0018);
    beeSpd[i] = rng.range(1.2, 2.2);
    beePh[i] = rng.range(0, Math.PI * 2);
  }

  const batU = new Float32Array(BAT_COUNT);
  const batV = new Float32Array(BAT_COUNT);
  const batRu = new Float32Array(BAT_COUNT);
  const batRv = new Float32Array(BAT_COUNT);
  const batSpd = new Float32Array(BAT_COUNT);
  const batPh = new Float32Array(BAT_COUNT);
  for (let i = 0; i < BAT_COUNT; i++) {
    const z = BAT_ZONES[i % BAT_ZONES.length];
    batU[i] = z[0] + rng.range(-0.007, 0.007);
    batV[i] = z[1] + rng.range(-0.005, 0.005);
    batRu[i] = rng.range(0.005, 0.011);
    batRv[i] = rng.range(0.0035, 0.0075);
    batSpd[i] = rng.range(0.55, 0.95);
    batPh[i] = rng.range(0, Math.PI * 2);
  }

  return {
    bfU, bfV, bfRu, bfRv, bfSpd, bfPh, bfCol,
    beeU, beeV, beeRu, beeRv, beeSpd, beePh,
    batU, batV, batRu, batRv, batSpd, batPh,
  };
})();

function resolveSeason(weather, clock) {
  if (weather && typeof weather.season === 'string' && weather.season) return weather.season;
  if (clock && typeof clock.season === 'string' && clock.season) return clock.season;
  const month = (clock && Number.isFinite(clock.month)) ? clock.month : null;
  if (month === 9 || month === 10 || month === 11) return 'autumn';
  if (month === 3 || month === 4 || month === 5) return 'spring';
  if (month === 12 || month === 1 || month === 2) return 'winter';
  return 'summer';
}

export function createWildlifeLandPlugin() {
  const counts = { butterflies: 0, bees: 0, frogs: 0, bats: 0 };
  const croak = new Map();                                             // when each pond calls next
  let cachedInspectables = [];

  return {
    id: 'wildlife_land',
    name: 'Frogs, Butterflies, Bees & Bats',
    category: 'nature',
    layers: ['water', 'air'],
    priority: 26,
    enabledByDefault: true,

    init() {
      for (const k of Object.keys(counts)) counts[k] = 0;
      cachedInspectables = [];
    },

    getDrawables(cam, ctx) {
      const { mode, isNight, isSunset } = ctx;
      const worldW = (Number.isFinite(ctx.worldW) && ctx.worldW > 0) ? ctx.worldW : 1;
      const worldH = (Number.isFinite(ctx.worldH) && ctx.worldH > 0) ? ctx.worldH : 1;
      const wScale = (Number.isFinite(ctx.wScale) && ctx.wScale > 0) ? ctx.wScale : 1;
      const tSec = Number.isFinite(ctx.tSec) ? ctx.tSec : 0;
      const s = (Number.isFinite(ctx.s) && ctx.s > 0) ? ctx.s : 1;
      const weather = ctx.weather || null;
      const clock = ctx.clock || null;
      const season = resolveSeason(weather, clock);
      const condition = (weather && weather.condition) ? weather.condition : 'sunny';
      const isDry = condition !== 'rain' && condition !== 'snow';

      const drawables = [];
      const inspectables = [];
      for (const k of Object.keys(counts)) counts[k] = 0;

      // WATER / GROUND_Y: Green Pond Frogs (Wasserfrosch) — spring & summer (love light rain too!)
      if ((season === 'spring' || season === 'summer') && condition !== 'snow') {
        for (let pi = 0; pi < FROG_PONDS.length; pi++) {
          const pond = FROG_PONDS[pi];
          let stand = null;                                            // the nearest reeds with lily pads
          for (const r of planted) if (r.pads.length > 2 && (!stand || Math.hypot(r.u - pond.u, r.v - pond.v) < Math.hypot(stand.u - pond.u, stand.v - pond.v))) stand = r;
          if (!stand || Math.hypot(stand.u - pond.u, stand.v - pond.v) > 0.06) continue;
          counts.frogs += pond.count;
          const seat = stand.pads.find((q) => !q.bloom) || stand.pads[0];
          const wx = (stand.u + seat.x / (0.11 * 27971)) * worldW;
          const wy = (stand.v + seat.y / (0.11 * 12293)) * worldH;

          inspectables.push({
            kind: 'wildlife',
            id: pond.id,
            wx,
            wy,
            radiusCss: 9,
            title: `Wasserfrosch (Green Pond Frogs) · ${pond.loc}`,
            sub: (isNight || isSunset) ? 'Chorusing from floating lily pads at dusk' : 'Basking on lily pads & hopping into reed shallows',
            specs: [
              ['Species', 'Pelophylax esculentus (Wasserfrosch)'],
              ['Count', `${pond.count} Frogs`],
              ['Season', 'Spring & Summer'],
              ['Habitat', pond.loc],
            ],
          });

          drawables.push({
            layer: 'water',
            sortY: wy,
            depthMasked: false,
            wx,
            wy,
            bounds: { ex: 24 * wScale, eyUp: 14 * wScale, eyDn: 14 * wScale },
            d16: 0,
            extraVertPx: 1.5,
            draw(targetCtx) {
              drawFrogs(targetCtx, stand, pond.count, { toX: ctx.toX, toY: ctx.toY, k: 4 * s, tSec, mode: isNight ? 'night' : (isSunset ? 'sunset' : 'day') }, (x, y, hp) => {
                drawWaterRipples(targetCtx, x, y, s * 0.6, hp, { count: 2, speed: 1.0, minR: 0.7, maxR: 2.8, isNight, isSunset, alpha: 0.55 });
              });
            },
          });
        }
      }

      // AIR: Summer & Spring Butterflies + Honeybees in Meadows (1 batched drawable)
      if (!isNight && (season === 'summer' || season === 'spring') && isDry) {
        counts.butterflies = BUTTERFLY_COUNT;
        counts.bees = BEE_COUNT;

        drawables.push({
          layer: 'air',
          sortY: 0.52 * worldH,
          draw(targetCtx) {
            const { bfU, bfV, bfRu, bfRv, bfSpd, bfPh, bfCol, beeU, beeV, beeRu, beeRv, beeSpd, beePh } = LAND_POOLS;
            const p = Math.max(0.75, s * 0.85);

            // Fluttering pixel butterflies (Zitronenfalter yellow & Admiral orange-white-black)
            for (let i = 0; i < BUTTERFLY_COUNT; i++) {
              const ang = tSec * bfSpd[i] + bfPh[i];
              const u = bfU[i] + Math.sin(ang) * bfRu[i];
              const v = bfV[i] + Math.sin(ang * 1.7 + bfPh[i]) * bfRv[i];
              const sx = ctx.toX(u);
              const sy = ctx.toY(v);
              if (!ctx.inView(sx, sy, 12)) continue;

              const open = 0.55 + 0.45 * Math.sin(tSec * 13.0 + i * 2.3);
              const colIdx = bfCol[i];
              drawButterfly(targetCtx, sx, sy - 2 * s, 4 * s, ang * 1.3 + i, open, colIdx === 1 || colIdx === 3 ? ADMIRAL : BUTTERFLIES[colIdx], mode);
            }

            // Hovering golden honeybees (only visible when zoomed in enough to read)
            if (s >= 0.45) {
              for (let i = 0; i < BEE_COUNT; i++) {
                const ang = tSec * beeSpd[i] + beePh[i];
                const u = beeU[i] + Math.cos(ang) * beeRu[i];
                const v = beeV[i] + Math.sin(ang * 2.0) * beeRv[i];
                const sx = ctx.toX(u);
                const sy = ctx.toY(v);
                if (!ctx.inView(sx, sy, 10)) continue;

                targetCtx.fillStyle = 'rgba(255, 255, 255, 0.55)';
                targetCtx.beginPath();
                targetCtx.ellipse(sx, sy - 0.4 * p, 0.5 * p, 0.28 * p, 0, 0, 6.2832);
                targetCtx.fill();
                targetCtx.fillStyle = '#e8ac24';
                targetCtx.beginPath();
                targetCtx.ellipse(sx, sy, 0.5 * p, 0.32 * p, 0, 0, 6.2832);
                targetCtx.fill();
                targetCtx.fillStyle = '#2a2018';
                targetCtx.beginPath();
                targetCtx.arc(sx + 0.4 * p, sy, 0.2 * p, 0, 6.2832);
                targetCtx.fill();
              }
            }
          },
        });
      }

      // AIR: Pipistrelle Bats (Zwergfledermaus) at dusk & night — spring–autumn, dry
      if ((isSunset || isNight) && season !== 'winter' && isDry) {
        counts.bats = BAT_COUNT;

        drawables.push({
          layer: 'air',
          sortY: 0.44 * worldH,
          draw(targetCtx) {
            const { batU, batV, batRu, batRv, batSpd, batPh } = LAND_POOLS;
            for (let i = 0; i < BAT_COUNT; i++) {
              const ang = tSec * batSpd[i] + batPh[i];
              // Erratic zigzag insect-hawking flight path
              const u = batU[i] + Math.sin(ang) * batRu[i] + Math.sin(ang * 3.1 + i) * 0.0016;
              const v = batV[i] + Math.cos(ang * 1.4) * batRv[i] + Math.cos(ang * 2.7 + i) * 0.0012;
              const sx = ctx.toX(u);
              const sy = ctx.toY(v);
              if (!ctx.inView(sx, sy, 16)) continue;

              const dx = Math.cos(ang) * batRu[i] * worldW;
              const dy = -Math.sin(ang * 1.4) * 1.4 * batRv[i] * worldH;
              drawBird(targetCtx, 'bat', sx, sy, dx, dy, s, tSec, i * 2.9, isNight ? 'night' : 'sunset');
            }
          },
        });
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    /** Frogs call on spring and summer evenings, more in the rain. */
    getAudioSignals(ctx) {
      const season = resolveSeason(ctx.weather, ctx.clock), rain = ctx.weather && ctx.weather.condition === 'rain', out = [];
      if ((season !== 'spring' && season !== 'summer') || !(ctx.isNight || ctx.isSunset || rain)) return out;
      for (const pond of FROG_PONDS) {
        const at = croak.get(pond.id), beat = Math.abs(Math.sin(ctx.tSec * 1.37 + pond.u * 90));
        if (at !== undefined && ctx.tSec < at && at - ctx.tSec < 20) continue;
        croak.set(pond.id, ctx.tSec + 1.2 + beat * 5);
        if (at !== undefined) out.push({ id: pond.id, sound: 'frog', shot: true, u: pond.u, v: pond.v, level: 0.6 + 0.4 * beat });
      }
      return out;
    },

    getLivingCounts() {
      return { ...counts };
    },
  };
}
