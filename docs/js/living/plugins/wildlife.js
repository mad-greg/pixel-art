/**
 * Small life around the lake that keeps to its place: cormorants on their buoys, herons in the shallows, fish that jump, birds of passage high
 * up in a V, and what the season carries through the air: leaves, blossoms, fireflies. The animals that live their own life are in nature.js.
 *
 * All of it follows from the time alone, so a frozen moment always looks the same.
 */

import { createRng } from '../../sim/rng.js?v=22.5';
import { cormorant, drawFish, drawParts, heron } from '../../render/animals.js?v=22.5';
import { drawSplash } from '../../render/bathers.js?v=22.5';
import { drawBird } from '../../render/birds.js?v=22.5';
import { drawWaterRipples } from '../draw.js?v=22.5';

// Great Cormorants (Kormoran) perched on Lake Zurich navigation buoys / wooden pilings
const CORMORANT_BUOYS = [
  { id: 'cormorant:bendlikon', u: 0.6080, v: 0.5850, kind: 'buoy', ph: 0.3, label: 'Bendlikon Buoy' },
  { id: 'cormorant:seebad', u: 0.4350, v: 0.7260, kind: 'piling', ph: 1.9, label: 'Seebad Piling' },
  { id: 'cormorant:horn', u: 0.8620, v: 0.3550, kind: 'buoy', ph: 3.4, label: 'Horn / Mönchhof Buoy' },
  { id: 'cormorant:sulzergut', u: 0.3450, v: 0.7950, kind: 'piling', ph: 4.8, label: 'Sulzergut Piling' },
];

// Wading Grey Herons (Graureiher) stalking Lake Zurich reed edges
const HERON_SPOTS = [
  { id: 'heron:morfanlage', u: 0.6906, v: 0.4895, ph: 0.0, loc: 'Morfanlage / Sulzergut' },
  { id: 'heron:sulzergut', u: 0.3349, v: 0.7970, ph: 2.1, loc: 'Sulzergut Reed Shallows' },
  { id: 'heron:horn', u: 0.8512, v: 0.3490, ph: 4.3, loc: 'Mönchhof / Horn Shore' },
];

// Fish Jumps (Egli / Felchen) in Lake Zurich open water
const FISH_JUMP_ZONES = [
  { id: 'fish:bendlikon', u: 0.6250, v: 0.6050, period: 13.5, off: 1.2 },
  { id: 'fish:seebad', u: 0.4650, v: 0.7420, period: 16.0, off: 5.8 },
  { id: 'fish:morfanlage', u: 0.7150, v: 0.5050, period: 14.5, off: 9.4 },
  { id: 'fish:sulzergut', u: 0.3560, v: 0.8090, period: 17.5, off: 3.1 },
];

// Authentic Kilchberg park & tree canopy zones for drifting autumn leaves
const AUTUMN_LEAF_ZONES = [
  [0.316, 0.793], // Sulzergut Park
  [0.449, 0.653], // Navillepark
  [0.662, 0.487], // Morfanlage
  [0.656, 0.292], // Sanatorium Park/Woods
  [0.514, 0.200], // Stockengut Ridge
  [0.297, 0.324], // Reformierte Kirche
  [0.359, 0.442], // C.F. Meyer-Haus
  [0.301, 0.480], // Brölberggut
  [0.155, 0.385], // Villa Spinnergut
];
const AUTUMN_LEAF_COLORS = ['#d9822b', '#c4521c', '#e6b33d', '#9e3b18', '#d46a28'];
const LEAF_COUNT = 72;

// Authentic Kilchberg orchards & park zones for spring cherry/orchard blossoms
const SPRING_BLOSSOM_ZONES = [
  [0.514, 0.200], // Stockengut Orchards
  [0.316, 0.793], // Sulzergut Park
  [0.359, 0.442], // C.F. Meyer-Haus
  [0.449, 0.653], // Navillepark
  [0.662, 0.487], // Morfanlage
  [0.297, 0.324], // Kirchhügel
  [0.301, 0.480], // Brölberggut
];
const SPRING_BLOSSOM_COLORS = ['#ffd6e5', '#fff2f7', '#f8b4cc', '#ffffff'];
const BLOSSOM_COUNT = 63;

// Lakeside reeds & woodland edge zones for warm summer/June night fireflies
const SUMMER_FIREFLY_ZONES = [
  [0.669, 0.500], // Morfanlage reeds
  [0.322, 0.794], // Sulzergut Park/reeds
  [0.656, 0.292], // Sanatorium woods
  [0.514, 0.200], // Stockengut wood edge
  [0.301, 0.480], // Brölberggut grove
  [0.155, 0.385], // Villa Spinnergut woods
  [0.452, 0.662], // Navillepark shore
];
const SUMMER_FIREFLY_COLORS = ['#d8ff72', '#b8f55a', '#eefc8a'];
const FIREFLY_COUNT = 56;

// Dawn (05:30–08:00) & Dusk (18:00–20:30) occasional V-formation bird flock corridors
const DAWN_START_SEC = 5.5 * 3600;
const DAWN_END_SEC = 8.0 * 3600;
const DUSK_START_SEC = 18.0 * 3600;
const DUSK_END_SEC = 20.5 * 3600;

const BIRD_FLOCK_SLOTS = [
  { id: 'flock:lake_shore', u0: 0.22, v0: 0.84, u1: 0.88, v1: 0.28, period: 48, activeDur: 34, phaseOff: 0, birds: 7 },
  { id: 'flock:ridge_glide', u0: 0.14, v0: 0.46, u1: 0.78, v1: 0.18, period: 56, activeDur: 38, phaseOff: 14, birds: 5 },
  { id: 'flock:seebad_cross', u0: 0.32, v0: 0.88, u1: 0.74, v1: 0.36, period: 64, activeDur: 42, phaseOff: 29, birds: 9 },
  { id: 'flock:morfanlage_arc', u0: 0.44, v0: 0.72, u1: 0.92, v1: 0.24, period: 52, activeDur: 36, phaseOff: 41, birds: 6 },
];

// Pre-allocated deterministic particle & murmuration pools (zero per-frame heap allocation)
const SEASONAL_POOLS = (() => {
  const rng = createRng('kilchberg:wildlife:micro-nature:v16');

  const leafBaseU = new Float32Array(LEAF_COUNT);
  const leafBaseV = new Float32Array(LEAF_COUNT);
  const leafPhase = new Float32Array(LEAF_COUNT);
  const leafSpeed = new Float32Array(LEAF_COUNT);
  const leafDrift = new Float32Array(LEAF_COUNT);
  const leafSize = new Float32Array(LEAF_COUNT);
  const leafColorIdx = new Uint8Array(LEAF_COUNT);
  for (let i = 0; i < LEAF_COUNT; i++) {
    const z = AUTUMN_LEAF_ZONES[i % AUTUMN_LEAF_ZONES.length];
    leafBaseU[i] = z[0] + rng.range(-0.026, 0.026);
    leafBaseV[i] = z[1] + rng.range(-0.022, 0.022);
    leafPhase[i] = rng.next();
    leafSpeed[i] = rng.range(0.045, 0.095);
    leafDrift[i] = rng.range(0.014, 0.030);
    leafSize[i] = rng.range(1.1, 1.8);
    leafColorIdx[i] = i % AUTUMN_LEAF_COLORS.length;
  }

  const blossomBaseU = new Float32Array(BLOSSOM_COUNT);
  const blossomBaseV = new Float32Array(BLOSSOM_COUNT);
  const blossomPhase = new Float32Array(BLOSSOM_COUNT);
  const blossomSpeed = new Float32Array(BLOSSOM_COUNT);
  const blossomDrift = new Float32Array(BLOSSOM_COUNT);
  const blossomSize = new Float32Array(BLOSSOM_COUNT);
  const blossomColorIdx = new Uint8Array(BLOSSOM_COUNT);
  for (let i = 0; i < BLOSSOM_COUNT; i++) {
    const z = SPRING_BLOSSOM_ZONES[i % SPRING_BLOSSOM_ZONES.length];
    blossomBaseU[i] = z[0] + rng.range(-0.024, 0.024);
    blossomBaseV[i] = z[1] + rng.range(-0.020, 0.020);
    blossomPhase[i] = rng.next();
    blossomSpeed[i] = rng.range(0.038, 0.082);
    blossomDrift[i] = rng.range(0.012, 0.026);
    blossomSize[i] = rng.range(1.0, 1.6);
    blossomColorIdx[i] = i % SPRING_BLOSSOM_COLORS.length;
  }

  const ffBaseU = new Float32Array(FIREFLY_COUNT);
  const ffBaseV = new Float32Array(FIREFLY_COUNT);
  const ffOrbitU = new Float32Array(FIREFLY_COUNT);
  const ffOrbitV = new Float32Array(FIREFLY_COUNT);
  const ffPhase = new Float32Array(FIREFLY_COUNT);
  const ffDriftFreq = new Float32Array(FIREFLY_COUNT);
  const ffPulseFreq = new Float32Array(FIREFLY_COUNT);
  const ffPulsePhase = new Float32Array(FIREFLY_COUNT);
  const ffColorIdx = new Uint8Array(FIREFLY_COUNT);
  for (let i = 0; i < FIREFLY_COUNT; i++) {
    const z = SUMMER_FIREFLY_ZONES[i % SUMMER_FIREFLY_ZONES.length];
    ffBaseU[i] = z[0] + rng.range(-0.018, 0.018);
    ffBaseV[i] = z[1] + rng.range(-0.015, 0.015);
    ffOrbitU[i] = rng.range(0.0022, 0.0052);
    ffOrbitV[i] = rng.range(0.0018, 0.0044);
    ffPhase[i] = rng.range(0, Math.PI * 2);
    ffDriftFreq[i] = rng.range(0.28, 0.62);
    ffPulseFreq[i] = rng.range(1.3, 2.6);
    ffPulsePhase[i] = rng.range(0, Math.PI * 2);
    ffColorIdx[i] = i % SUMMER_FIREFLY_COLORS.length;
  }

  // Pre-allocated per-bird formation jitter for max 9 birds x 4 slots
  const flockJitterBack = new Float32Array(BIRD_FLOCK_SLOTS.length * 9);
  const flockJitterSide = new Float32Array(BIRD_FLOCK_SLOTS.length * 9);
  for (let i = 0; i < flockJitterBack.length; i++) {
    flockJitterBack[i] = rng.range(-0.00055, 0.00055);
    flockJitterSide[i] = rng.range(-0.00055, 0.00055);
  }

  return {
    leafBaseU, leafBaseV, leafPhase, leafSpeed, leafDrift, leafSize, leafColorIdx,
    blossomBaseU, blossomBaseV, blossomPhase, blossomSpeed, blossomDrift, blossomSize, blossomColorIdx,
    ffBaseU, ffBaseV, ffOrbitU, ffOrbitV, ffPhase, ffDriftFreq, ffPulseFreq, ffPulsePhase, ffColorIdx,
    flockJitterBack, flockJitterSide,
  };
})();

function wrapPos(val, period) {
  return ((val % period) + period) % period;
}

function resolveSeason(weather, clock) {
  if (weather && typeof weather.season === 'string' && weather.season) {
    return weather.season;
  }
  if (clock && typeof clock.season === 'string' && clock.season) {
    return clock.season;
  }
  const month = (clock && Number.isFinite(clock.month)) ? clock.month : null;
  if (month === 10 || month === 11 || month === 9) return 'autumn';
  if (month === 3 || month === 4 || month === 5) return 'spring';
  if (month === 12 || month === 1 || month === 2) return 'winter';
  return 'summer';
}

function isHeavyWeather(condition, weather) {
  if (condition === 'snow') return true;
  if (condition !== 'rain') return false;
  if (!weather) return true;
  if (Number.isFinite(weather.precipIntensity) && weather.precipIntensity >= 0.25) return true;
  if (Number.isFinite(weather.precipMm) && weather.precipMm >= 0.8) return true;
  return !Number.isFinite(weather.precipIntensity);
}

export function createWildlifePlugin() {
  const counts = { cormorants: 0, herons: 0, fishJumps: 0, birdFlocks: 0, autumnLeaves: 0, springBlossoms: 0, summerFireflies: 0 };
  const activeFlocks = BIRD_FLOCK_SLOTS.map(() => ({
    active: false,
    slotIdx: 0,
    u: 0,
    v: 0,
    du: 0,
    dv: 0,
    birds: 0,
    alpha: 0,
    isDawn: false,
  }));
  let cachedInspectables = [];

  return {
    id: 'wildlife',
    name: 'Life at its Place & Seasons in the Air',
    category: 'nature',
    layers: ['water', 'air'],
    priority: 25,
    enabledByDefault: true,

    init() {
      for (const k of Object.keys(counts)) counts[k] = 0;
      cachedInspectables = [];
    },

    getDrawables(cam, ctx) {
      const { mode, isNight, isSunset, depthMgr } = ctx;
      const worldW = (Number.isFinite(ctx.worldW) && ctx.worldW > 0) ? ctx.worldW : 1;
      const worldH = (Number.isFinite(ctx.worldH) && ctx.worldH > 0) ? ctx.worldH : 1;
      const wScale = (Number.isFinite(ctx.wScale) && ctx.wScale > 0) ? ctx.wScale : 1;
      const tSec = Number.isFinite(ctx.tSec) ? ctx.tSec : 0;
      const s = (Number.isFinite(ctx.s) && ctx.s > 0) ? ctx.s : 1;
      const isWater = (u, v) => (!depthMgr || !depthMgr.isWaterUV || depthMgr.isWaterUV(u, v));
      const weather = ctx.weather || null;
      const clock = ctx.clock || null;
      const season = resolveSeason(weather, clock);
      const condition = (weather && weather.condition) ? weather.condition : 'sunny';
      const heavyWeather = isHeavyWeather(condition, weather);
      const isDry = condition !== 'rain' && condition !== 'snow';
      const wind = ctx.wind || { dx: 0.72, dy: -0.28 };
      const windSpeedKmh = (weather && Number.isFinite(weather.windSpeedKmh)) ? weather.windSpeedKmh : 8;
      const isJunePeak = (clock && clock.month === 6) || (season === 'summer');

      const drawables = [];
      const inspectables = [];
      for (const k of Object.keys(counts)) counts[k] = 0;

      // WATER: Great Cormorants (Kormoran) on Lake Zurich Navigation Buoys & Pilings
      for (let bi = 0; bi < CORMORANT_BUOYS.length; bi++) {
        const cb = CORMORANT_BUOYS[bi];
        if (!isWater(cb.u, cb.v)) continue;
        const perched = !isNight && !heavyWeather;
        if (perched) counts.cormorants++;
        const wx = cb.u * worldW;
        const wy = cb.v * worldH;
        const dryCycle = wrapPos(tSec * 0.08 + cb.ph, 1);
        const wingSpread = perched && isDry && dryCycle < 0.36;

        if (perched) {
          inspectables.push({
            kind: 'wildlife',
            id: cb.id,
            wx,
            wy,
            radiusCss: 10,
            title: `Kormoran (Great Cormorant) · ${cb.label}`,
            sub: wingSpread ? 'Spreading wings wide to dry in the Lake Zurich breeze' : 'Perched watchfully on harbour piling',
            specs: [
              ['Species', 'Phalacrocorax carbo (Kormoran)'],
              ['Behavior', wingSpread ? 'Wing-Drying Posture' : 'Perch Resting'],
              ['Perch', cb.label],
              ['Habitat', 'Lake Zurich'],
            ],
          });
        }

        drawables.push({
          layer: 'water',
          sortY: wy,
          draw(targetCtx) {
            const bx = ctx.toX(cb.u);
            const by = ctx.toY(cb.v);
            if (!ctx.inView(bx, by, 22)) return;
            const k = Math.max(4 * s, 3.4);
            const bob = cb.kind === 'buoy' ? Math.sin(tSec * 1.8 + cb.ph) * 0.06 : 0;
            drawWaterRipples(targetCtx, bx, by, 0.5 * s, tSec * 0.45 + cb.ph, {
              count: 1, speed: 0.4, minR: 1.0, maxR: 3.0, isNight, isSunset, alpha: 0.34,
            });
            const post = cb.kind === 'buoy'
              ? [[[232, 184, 34], [[0, 0, 0.1 + bob, 0.36], [0, 0, 0.42 + bob, 0.27]]], [[44, 48, 58], [[0, 0, 0.72 + bob, 0.07]], 0.1]]
              : [[[118, 92, 70], [[0, 0, 0.0, 0.17], [0, 0, 0.95, 0.16]]], [[164, 138, 110], [[0, 0, 1.03, 0.13]], 0.1]];
            drawParts(targetCtx, post, bx, by, 1, 0, k, mode);
            if (!perched) return;
            const top = cb.kind === 'buoy' ? 0.78 + bob : 1.1;
            drawParts(targetCtx, cormorant(wingSpread, Math.sin(tSec * 2.4 + cb.ph) * 0.03), bx, by - top * 0.866 * k, Math.sin(cb.ph * 5), 0.75, k, mode);
          },
        });
      }

      // WATER: Wading Grey Herons (Graureiher) at Morfanlage, Sulzergut & Horn reed edges
      if (!isNight) {
        for (let hi = 0; hi < HERON_SPOTS.length; hi++) {
          const hs = HERON_SPOTS[hi];
          const stalkU = hs.u + Math.sin(tSec * 0.09 + hs.ph) * 0.0002;
          const stalkV = hs.v + Math.cos(tSec * 0.07 + hs.ph) * 0.0003;
          if (!isWater(stalkU, stalkV)) continue;
          counts.herons++;
          const wx = stalkU * worldW;
          const wy = stalkV * worldH;
          const strikeCycle = wrapPos(tSec * 0.11 + 0.4 + hs.ph * 0.15, 1);
          const striking = strikeCycle < 0.08;

          inspectables.push({
            kind: 'wildlife',
            id: hs.id,
            wx,
            wy,
            radiusCss: 10,
            title: `Graureiher (Grey Heron) · ${hs.loc}`,
            sub: striking ? 'Darting beak toward shallow-water minnows' : 'Patiently stalking along the reed shallows',
            specs: [
              ['Species', 'Ardea cinerea (Graureiher)'],
              ['Behavior', striking ? 'Quick Strike' : 'Still Stalking'],
              ['Location', hs.loc],
              ['Habitat', 'Shoreline Shallows'],
            ],
          });

          drawables.push({
            layer: 'water',
            sortY: wy,
            draw(targetCtx) {
              const hx = ctx.toX(stalkU);
              const hy = ctx.toY(stalkV);
              if (!ctx.inView(hx, hy, 22)) return;
              drawWaterRipples(targetCtx, hx, hy, 0.5 * s, tSec + hs.ph, {
                count: 1, speed: 0.35, minR: 1.0, maxR: 3.0, isNight: false, isSunset, alpha: 0.40,
              });
              targetCtx.fillStyle = 'rgba(16, 34, 48, 0.24)';
              targetCtx.beginPath();
              targetCtx.ellipse(hx, hy + 0.15 * s, 1.5 * s, 0.6 * s, 0, 0, 6.2832);
              targetCtx.fill();
              drawParts(targetCtx, heron(striking), hx, hy, Math.cos(hs.ph * 3) >= 0 ? 1 : -1, 0.3, Math.max(4 * s, 3.4), mode);
            },
          });
        }
      }

      // WATER: Fish Jumps (Egli / Felchen) — spring–autumn, dry/cloudy
      if (season !== 'winter' && isDry && !isNight) {
        for (let fi = 0; fi < FISH_JUMP_ZONES.length; fi++) {
          const fz = FISH_JUMP_ZONES[fi];
          const cyc = wrapPos(tSec + fz.off, fz.period);
          // 0.0–0.85s parabolic jump arc, 0.85–2.6s expanding splash ripples
          if (cyc > 2.6) continue;
          const jumpSeed = Math.floor((tSec + fz.off) / fz.period);
          const fu = fz.u + Math.sin(jumpSeed * 12.7 + fi) * 0.004;
          const fv = fz.v + Math.cos(jumpSeed * 9.3 + fi) * 0.003;
          if (!isWater(fu, fv)) continue;
          counts.fishJumps++;

          drawables.push({
            layer: 'water',
            sortY: fv * worldH,
            draw(targetCtx) {
              const fx = ctx.toX(fu);
              const fy = ctx.toY(fv);
              if (!ctx.inView(fx, fy, 20)) return;
              if (cyc < 0.85) {
                const p = cyc / 0.85;
                drawWaterRipples(targetCtx, fx - 2.0 * s, fy, 0.5 * s, p, {
                  count: 2, speed: 1.0, minR: 0.7, maxR: 3.2, isNight: false, isSunset, alpha: 0.52,
                });
                drawFish(targetCtx, fx + (p - 0.5) * 4.4 * s, fy - Math.sin(p * Math.PI) * 3.8 * s, 4 * s, Math.atan2(-Math.cos(p * Math.PI) * 11.9, 4.4), mode);
              } else {
                const sp = (cyc - 0.85) / 1.75;
                drawSplash(targetCtx, fx + 2.2 * s, fy, 4 * s * 0.45, Math.min(0.99, sp * 1.4), { mode });
              }
            },
          });
        }
      }

      // AIR: Dawn & Dusk V-Formation Bird Flocks + Autumn (Oct–Nov) Daytime Migrating Geese V-Formations
      const hasClockSec = !!(clock && Number.isFinite(clock.zurichSecOfDay));
      const secOfDay = hasClockSec ? wrapPos(clock.zurichSecOfDay, 86400) : -1;
      const isDawnWindow = hasClockSec && secOfDay >= DAWN_START_SEC && secOfDay <= DAWN_END_SEC;
      const isDuskWindow = hasClockSec
        ? (secOfDay >= DUSK_START_SEC && secOfDay <= DUSK_END_SEC)
        : !!isSunset;
      const isAutumnMigration = season === 'autumn' && !isNight && !heavyWeather;

      let activeFlockCount = 0;
      if ((isDawnWindow || isDuskWindow || isAutumnMigration) && !heavyWeather) {
        const flockClock = hasClockSec ? (secOfDay * 0.25 + tSec) : tSec;
        for (let fi = 0; fi < BIRD_FLOCK_SLOTS.length; fi++) {
          const slot = BIRD_FLOCK_SLOTS[fi];
          const af = activeFlocks[fi];
          const cyclePos = wrapPos(flockClock + slot.phaseOff, slot.period);
          if (cyclePos >= slot.activeDur) {
            af.active = false;
            continue;
          }
          const frac = cyclePos / slot.activeDur;
          const uStart = isDawnWindow ? slot.u0 : slot.u1;
          const vStart = isDawnWindow ? slot.v0 : slot.v1;
          const uEnd = isDawnWindow ? slot.u1 : slot.u0;
          const vEnd = isDawnWindow ? slot.v1 : slot.v0;
          const leadU = uStart + (uEnd - uStart) * frac;
          const leadV = vStart + (vEnd - vStart) * frac + Math.sin(frac * Math.PI * 2 + fi) * 0.008;
          const du = uEnd - uStart;
          const dv = vEnd - vStart;
          const fadeIn = Math.min(1.0, frac / 0.12);
          const fadeOut = Math.min(1.0, (1.0 - frac) / 0.12);

          af.active = true;
          af.slotIdx = fi;
          af.u = leadU;
          af.v = leadV;
          af.du = du;
          af.dv = dv;
          af.birds = slot.birds;
          af.alpha = Math.max(0.0, Math.min(1.0, fadeIn * fadeOut));
          af.isDawn = isDawnWindow;
          activeFlockCount++;

          inspectables.push({
            kind: 'wildlife',
            id: slot.id,
            wx: leadU * worldW,
            wy: leadV * worldH,
            radiusCss: 14,
            title: isAutumnMigration
              ? 'Wildgänse · Autumn Migrating V-Formation'
              : (isDawnWindow ? 'Dawn Bird Flock · Lake Zurich' : 'Dusk Bird Flock · Kilchberg Sky'),
            sub: isAutumnMigration
              ? `${slot.birds} migrating geese gliding high across the autumn Lake Zurich sky`
              : `${slot.birds} birds gliding in loose V-formation`,
            specs: [
              ['Formation', 'V-Formation Echelon'],
              ['Flock Size', `${slot.birds} Birds`],
              ['Window', isAutumnMigration ? 'Oct–Nov Autumn Migration' : (isDawnWindow ? 'Dawn Flight (05:30–08:00)' : 'Dusk Roost Flight (18:00–20:30)')],
              ['Airspace', 'Kilchberg / Lake Zurich'],
            ],
          });
        }
      } else {
        for (let fi = 0; fi < activeFlocks.length; fi++) {
          activeFlocks[fi].active = false;
        }
      }
      counts.birdFlocks = activeFlockCount;

      if (activeFlockCount > 0) {
        drawables.push({
          layer: 'air',
          sortY: 0.48 * worldH,
          draw(targetCtx) {
            const wingCol = isDawnWindow ? '#433850' : '#3a2d3d';
            const { flockJitterBack, flockJitterSide } = SEASONAL_POOLS;

            targetCtx.save();
            for (let fi = 0; fi < activeFlocks.length; fi++) {
              const af = activeFlocks[fi];
              if (!af.active || af.alpha <= 0.02) continue;
              const dLen = Math.hypot(af.du, af.dv) || 1;
              const tx = af.du / dLen;
              const ty = af.dv / dLen;
              const nx = -ty;
              const ny = tx;

              targetCtx.globalAlpha = 0.86 * af.alpha;
              for (let bi = 0; bi < af.birds; bi++) {
                const rank = Math.ceil(bi / 2);
                const side = (bi === 0) ? 0 : ((bi % 2 === 1) ? 1 : -1);
                const jIdx = fi * 9 + bi;
                const sway = Math.sin(tSec * 1.4 + bi * 1.3 + fi) * 0.0004;
                const backDist = rank * 0.0024 + flockJitterBack[jIdx];
                const sideDist = side * rank * 0.0020 + flockJitterSide[jIdx] + sway;
                const bu = af.u - tx * backDist + nx * sideDist;
                const bv = af.v - ty * backDist + ny * sideDist;
                const sx = ctx.toX(bu);
                const sy = ctx.toY(bv);
                if (!ctx.inView(sx, sy, 20)) continue;

                drawBird(targetCtx, 'goose', sx, sy, af.du * worldW, af.dv * worldH, s, tSec, bi * 1.65 + fi * 2.1, 'day', { colour: wingCol });
              }
            }
            targetCtx.restore();
          },
        });
      }

      // AIR: Seasonal Autumn Leaves (Oct–Nov / autumn) — 1 batched drawable
      if (season === 'autumn') {
        counts.autumnLeaves = LEAF_COUNT;
        const windLen = Math.hypot(wind.dx || 0, wind.dy || 0) || 1;
        const wDx = (wind.dx != null ? wind.dx : 0.72) / windLen;
        const wDy = (wind.dy != null ? wind.dy : -0.28) / windLen;
        const windMul = 0.6 + Math.min(2.4, Math.max(0, windSpeedKmh) / 14);
        const leafAlphaBase = isNight ? 0.45 : (isSunset ? 0.78 : 0.84);

        drawables.push({
          layer: 'air',
          sortY: 0.56 * worldH,
          draw(targetCtx) {
            const { leafBaseU, leafBaseV, leafPhase, leafSpeed, leafDrift, leafSize, leafColorIdx } = SEASONAL_POOLS;
            targetCtx.save();
            for (let i = 0; i < LEAF_COUNT; i++) {
              const ph = leafPhase[i];
              const life = wrapPos(tSec * leafSpeed[i] * windMul + ph, 1.0);
              const drift = leafDrift[i] * life;
              const flutterU = Math.sin(tSec * 2.3 + ph * 17.0 + i) * 0.0022;
              const flutterV = Math.cos(tSec * 1.9 + ph * 13.0 + i) * 0.0018 + life * 0.0085;
              const lu = leafBaseU[i] + wDx * drift + flutterU;
              const lv = leafBaseV[i] + wDy * drift * 0.6 + flutterV;
              const sx = ctx.toX(lu);
              const sy = ctx.toY(lv);
              if (!ctx.inView(sx, sy, 16)) continue;

              const fade = Math.min(1.0, life / 0.14) * Math.min(1.0, (1.0 - life) / 0.16);
              if (fade <= 0.02) continue;
              const tumble = Math.sin(tSec * 5.2 + ph * 29.0 + i);
              const sz = leafSize[i] * Math.max(0.85, s * 0.95);
              const rw = Math.max(1, Math.round(tumble >= 0 ? sz * 1.35 : sz * 0.8));
              const rh = Math.max(1, Math.round(tumble >= 0 ? sz * 0.8 : sz * 1.35));

              targetCtx.globalAlpha = leafAlphaBase * fade;
              targetCtx.fillStyle = AUTUMN_LEAF_COLORS[leafColorIdx[i]];
              targetCtx.fillRect(Math.round(sx), Math.round(sy), rw, rh);
            }
            targetCtx.restore();
          },
        });
      }

      // AIR: Seasonal Spring Blossoms (April / spring) — 1 batched drawable
      if (season === 'spring') {
        counts.springBlossoms = BLOSSOM_COUNT;
        const windLen = Math.hypot(wind.dx || 0, wind.dy || 0) || 1;
        const wDx = (wind.dx != null ? wind.dx : 0.72) / windLen;
        const wDy = (wind.dy != null ? wind.dy : -0.28) / windLen;
        const windMul = 0.5 + Math.min(2.0, Math.max(0, windSpeedKmh) / 16);
        const blossomAlphaBase = isNight ? 0.38 : (isSunset ? 0.80 : 0.86);

        drawables.push({
          layer: 'air',
          sortY: 0.57 * worldH,
          draw(targetCtx) {
            const { blossomBaseU, blossomBaseV, blossomPhase, blossomSpeed, blossomDrift, blossomSize, blossomColorIdx } = SEASONAL_POOLS;
            targetCtx.save();
            for (let i = 0; i < BLOSSOM_COUNT; i++) {
              const ph = blossomPhase[i];
              const life = wrapPos(tSec * blossomSpeed[i] * windMul + ph, 1.0);
              const drift = blossomDrift[i] * life;
              const swayU = Math.sin(tSec * 1.85 + ph * 19.0 + i) * 0.0024;
              const swayV = Math.cos(tSec * 1.55 + ph * 15.0 + i) * 0.0016 + life * 0.0072;
              const bu = blossomBaseU[i] + wDx * drift + swayU;
              const bv = blossomBaseV[i] + wDy * drift * 0.55 + swayV;
              const sx = ctx.toX(bu);
              const sy = ctx.toY(bv);
              if (!ctx.inView(sx, sy, 14)) continue;

              const fade = Math.min(1.0, life / 0.15) * Math.min(1.0, (1.0 - life) / 0.18);
              if (fade <= 0.02) continue;
              const sz = Math.max(1, Math.round(blossomSize[i] * Math.max(0.8, s * 0.85)));

              targetCtx.globalAlpha = blossomAlphaBase * fade;
              targetCtx.fillStyle = SPRING_BLOSSOM_COLORS[blossomColorIdx[i]];
              targetCtx.fillRect(Math.round(sx), Math.round(sy), sz, Math.max(1, Math.round(sz * 0.85)));
            }
            targetCtx.restore();
          },
        });
      }

      // AIR: Warm June / Summer Night Fireflies (Glühwürmchen) — 1 batched drawable
      const showSummerFireflies = isJunePeak && (mode === 'night' || !!isNight) && isDry;
      if (showSummerFireflies) {
        const activeFireflies = (clock && clock.month === 6) ? FIREFLY_COUNT : Math.round(FIREFLY_COUNT * 0.72);
        counts.summerFireflies = activeFireflies;
        drawables.push({
          layer: 'air',
          sortY: 0.62 * worldH,
          draw(targetCtx) {
            const { ffBaseU, ffBaseV, ffOrbitU, ffOrbitV, ffPhase, ffDriftFreq, ffPulseFreq, ffPulsePhase, ffColorIdx } = SEASONAL_POOLS;
            const p = Math.max(0.85, s * 0.9);
            const haloSz = Math.max(2, Math.round(3.0 * p));
            const coreSz = Math.max(1, Math.round(1.2 * p));

            targetCtx.save();
            for (let i = 0; i < activeFireflies; i++) {
              const rawPulse = Math.sin(tSec * ffPulseFreq[i] + ffPulsePhase[i]);
              if (rawPulse <= 0.12) continue;
              const norm = (rawPulse - 0.12) / 0.88;
              const glow = norm * norm;
              if (glow <= 0.04) continue;

              const ang = tSec * ffDriftFreq[i] + ffPhase[i];
              const fu = ffBaseU[i] + Math.sin(ang) * ffOrbitU[i];
              const fv = ffBaseV[i] + Math.sin(ang * 1.6 + ffPhase[i]) * ffOrbitV[i];
              const sx = ctx.toX(fu);
              const sy = ctx.toY(fv);
              if (!ctx.inView(sx, sy, 14)) continue;

              const col = SUMMER_FIREFLY_COLORS[ffColorIdx[i]];
              targetCtx.fillStyle = col;
              for (const [r, a] of [[haloSz * 0.75, 0.13], [haloSz * 0.42, 0.24], [coreSz * 0.5, 0.94]]) {
                targetCtx.globalAlpha = glow * a;
                targetCtx.beginPath();
                targetCtx.arc(sx, sy, r, 0, 6.2832);
                targetCtx.fill();
              }
            }
            targetCtx.restore();
          },
        });
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getLivingCounts() {
      return { ...counts };
    },
  };
}
