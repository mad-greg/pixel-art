/**
 * Swiss & Lake Zurich Wildlife & Micro-Nature Plugin (Kilchberg v15.0).
 *
 * Layers:
 *   - 'water'    (isWaterUV-strict):
 *       * Mute Swans (Höckerschwan) + 1–2 trailing fluffy cygnets + foraging head-dip + V-ripples
 *       * Mallard duck pairs (Stockente) with periodic tip-up diving ripples + V-ripples
 *       * Wading Grey Heron (Graureiher) stalking the Morfanlage / Sulzergut reed edge
 *   - 'ground_y' (depthMasked: true, extraVertPx: 2.0):
 *       * Stockengut horned Rhätisches Grauvieh cattle with tail flick & grazing head-bob
 *   - 'air':
 *       * Gliding Lake Gulls (Lachmöwe)
 *       * Darting Barn Swallows (Rauchschwalben) skimming meadows & shoreline
 *       * Soaring Red Kites (Rotmilan) with forked rufous tail & ground shadow
 *       * Bell-triggered flocking church pigeons (Stadttauben) circling Reformierte Kirche belfry
 *       * Dawn & dusk occasional V-formation bird flocks (suppressed in heavy rain/snow)
 *       * Seasonal drifting autumn leaves (Oct–Nov / autumn), spring blossoms (April / spring),
 *         and warm summer night fireflies near Kilchberg woods & lakeside reeds
 *
 * 100% deterministic (seeded PRNG only, zero non-deterministic RNG), pre-allocated typed pools, viewport-culled.
 * All major wildlife is inspectable via getInspectables().
 */

import { drawPixelRectWorld, shadeHex } from '../../render/vehicles.js?v=16.0';
import { createRng } from '../../sim/rng.js?v=16.0';
import { metersToUv, uvToMeters } from '../../sim/spatial.js?v=16.0';
import { drawWaterRipples } from '../draw.js?v=16.0';

// Calibrated realistic mute swan cruising speed (0.65–0.85 m/s)
const SWAN_LOOPS = [
  { id: 'swan:bendlikon_1', cu: 0.5960, cv: 0.5915, ru: 0.0042, rv: 0.0036, spd: 0.058, ph: 0.0, cygnets: 2 },
  { id: 'swan:bendlikon_2', cu: 0.6005, cv: 0.5955, ru: 0.0038, rv: 0.0033, spd: 0.060, ph: 0.35, cygnets: 0 },
  { id: 'swan:seebad_1', cu: 0.4400, cv: 0.7285, ru: 0.0036, rv: 0.0032, spd: 0.062, ph: 1.4, cygnets: 1 },
  { id: 'swan:seebad_2', cu: 0.4440, cv: 0.7315, ru: 0.0034, rv: 0.0030, spd: 0.064, ph: 1.85, cygnets: 0 },
  { id: 'swan:sulzergut', cu: 0.6960, cv: 0.5370, ru: 0.0040, rv: 0.0034, spd: 0.054, ph: 3.1, cygnets: 1 },
];

// Calibrated realistic mallard duck cruising speed (0.55–0.75 m/s)
const DUCK_PAIRS = [
  { id: 'duck:schooren', cu: 0.5160, cv: 0.6540, ru: 0.0028, rv: 0.0024, spd: 0.072, ph: 0.4 },
  { id: 'duck:bendlikon', cu: 0.6380, cv: 0.5650, ru: 0.0026, rv: 0.0022, spd: 0.068, ph: 2.2 },
  { id: 'duck:morfanlage', cu: 0.7700, cv: 0.4700, ru: 0.0030, rv: 0.0025, spd: 0.064, ph: 4.1 },
];

const HERON_SPOT = {
  id: 'heron:morfanlage',
  u: 0.6905,
  v: 0.5210,
};

const COW_OFFSETS = [
  [0.0094, -0.0233],
  [0.0119, -0.0273],
  [0.0154, -0.0238],
  [0.0189, -0.0263],
  [0.0219, -0.0218],
];

const COW_COATS = [
  ['#9b948a', '#6e6860'], // silvery-grey Rhätisches Grauvieh
  ['#7d7063', '#544a41'], // warm taupe-brown Grauvieh
  ['#dad6ce', '#a8a298'], // pale silver-white calf
  ['#969086', '#69635b'], // classic silver-grey cow
  ['#4a423d', '#2e2926'], // dark charcoal-brown cow
];

const RED_KITES = [
  { id: 'kite:ridge_east', cu: 0.655, cv: 0.285, ru: 0.024, rv: 0.014, spd: 0.16, ph: 0.2 },
  { id: 'kite:ridge_west', cu: 0.315, cv: 0.305, ru: 0.022, rv: 0.013, spd: 0.14, ph: 3.6 },
];

// Calibrated realistic foraging barn swallow speed (~11 m/s)
const SWALLOW_LOOPS = [
  { id: 'swallow:meadow_1', cu: 0.528, cv: 0.215, ru: 0.014, rv: 0.009, spd: 0.24, ph: 0.4 },
  { id: 'swallow:meadow_2', cu: 0.534, cv: 0.222, ru: 0.012, rv: 0.008, spd: 0.26, ph: 2.3 },
  { id: 'swallow:shore_1', cu: 0.585, cv: 0.562, ru: 0.015, rv: 0.008, spd: 0.24, ph: 1.1 },
  { id: 'swallow:shore_2', cu: 0.452, cv: 0.695, ru: 0.013, rv: 0.009, spd: 0.22, ph: 4.0 },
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

// Lakeside reeds & woodland edge zones for warm summer night fireflies (distinct from atmosphere.js groves)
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
const FIREFLY_COUNT = 42;

// Dawn (05:30–08:00) & Dusk (18:00–20:30) occasional V-formation bird flock corridors
const DAWN_START_SEC = 5.5 * 3600; // 19800
const DAWN_END_SEC = 8.0 * 3600;   // 28800
const DUSK_START_SEC = 18.0 * 3600; // 64800
const DUSK_END_SEC = 20.5 * 3600;   // 73800

const BIRD_FLOCK_SLOTS = [
  { id: 'flock:lake_shore', u0: 0.22, v0: 0.84, u1: 0.88, v1: 0.28, period: 48, activeDur: 34, phaseOff: 0, birds: 7 },
  { id: 'flock:ridge_glide', u0: 0.14, v0: 0.46, u1: 0.78, v1: 0.18, period: 56, activeDur: 38, phaseOff: 14, birds: 5 },
  { id: 'flock:seebad_cross', u0: 0.32, v0: 0.88, u1: 0.74, v1: 0.36, period: 64, activeDur: 42, phaseOff: 29, birds: 9 },
  { id: 'flock:morfanlage_arc', u0: 0.44, v0: 0.72, u1: 0.92, v1: 0.24, period: 52, activeDur: 36, phaseOff: 41, birds: 6 },
];

// Pre-allocated deterministic particle pools (zero per-frame heap allocation)
const SEASONAL_POOLS = (() => {
  const rng = createRng('kilchberg:wildlife:micro-nature:v15');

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

function avoidVesselsUV(u, v, vessels, isWater) {
  if (!vessels || vessels.length === 0) return { u, v };
  const p = uvToMeters(u, v);
  let pushX = 0;
  let pushY = 0;
  for (let i = 0; i < vessels.length; i++) {
    const ves = vessels[i];
    if (!ves || !ves.visible) continue;
    const vx = ves.xM != null ? ves.xM : uvToMeters(ves.u, ves.v).xM;
    const vy = ves.yM != null ? ves.yM : uvToMeters(ves.u, ves.v).yM;
    const dx = p.xM - vx;
    const dy = p.yM - vy;
    const dist = Math.hypot(dx, dy);
    const safeR = (ves.hullRadiusM || 3.0) + 12.0;
    if (dist > 1e-4 && dist < safeR) {
      const mag = (safeR - dist) * 0.9;
      pushX += (dx / dist) * mag;
      pushY += (dy / dist) * mag;
    }
  }
  if (pushX === 0 && pushY === 0) return { u, v };
  const pushLen = Math.hypot(pushX, pushY);
  if (pushLen > 14.0) {
    pushX = (pushX / pushLen) * 14.0;
    pushY = (pushY / pushLen) * 14.0;
  }
  const cand = metersToUv(p.xM + pushX, p.yM + pushY);
  return isWater(cand.u, cand.v) ? cand : { u, v };
}

function drawWaterfowlWake(ctx, sx, sy, vx, vy, px, isNight, scaleMul = 1.0) {
  const vm = Math.hypot(vx, vy);
  const inv = vm > 1e-4 ? (1 / vm) : 1;
  const tx = vm > 1e-4 ? vx * inv : 1;
  const ty = vm > 1e-4 ? vy * inv : 0;
  const nx = -ty;
  const ny = tx;
  const spdAlpha = Math.max(0.45, Math.min(1.0, vm / 110));
  const baseAlpha = (isNight ? 0.28 : 0.50) * spdAlpha;
  const rgb = isNight ? '130, 174, 218' : '232, 248, 255';

  // Subtle trailing tail foam pixel
  ctx.fillStyle = `rgba(${rgb}, ${(baseAlpha * 0.85).toFixed(3)})`;
  const tailSz = Math.max(1, Math.round(1.1 * px * scaleMul));
  ctx.fillRect(
    Math.round(sx - tx * 1.9 * px * scaleMul),
    Math.round(sy - ty * 1.9 * px * scaleMul),
    tailSz,
    Math.max(1, Math.round(0.75 * px * scaleMul)),
  );

  // Subtle pixel-art V-ripple chevron wake arms trailing behind heading vector
  for (let k = 1; k <= 3; k++) {
    const fade = 1.0 - (k - 1) * 0.28;
    ctx.fillStyle = `rgba(${rgb}, ${(baseAlpha * fade).toFixed(3)})`;
    const back = (2.0 + k * 1.65) * px * scaleMul;
    const spread = (0.65 + k * 1.05) * px * scaleMul;
    const szW = Math.max(1, Math.round((1.45 - k * 0.22) * px * scaleMul));
    const szH = Math.max(1, Math.round(0.8 * px * scaleMul));
    const ax = sx - tx * back + nx * spread;
    const ay = sy - ty * back + ny * spread;
    const bx = sx - tx * back - nx * spread;
    const by = sy - ty * back - ny * spread;
    ctx.fillRect(Math.round(ax), Math.round(ay), szW, szH);
    ctx.fillRect(Math.round(bx), Math.round(by), szW, szH);
  }
}

export function createWildlifePlugin() {
  let counts = {
    swans: 0,
    ducks: 0,
    gulls: 0,
    redKites: 0,
    herons: 0,
    swallows: 0,
    pigeons: 0,
    cattle: 0,
    birdFlocks: 0,
    autumnLeaves: 0,
    springBlossoms: 0,
    summerFireflies: 0,
  };
  const natureTelemetry = {
    swans: 0,
    ducks: 0,
    birdFlocks: 0,
    autumnLeaves: 0,
    springBlossoms: 0,
    fireflies: 0,
    season: 'summer',
  };
  // Pre-allocated active flock state buffer (max BIRD_FLOCK_SLOTS.length)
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
    name: 'Swiss & Lake Zurich Wildlife',
    category: 'nature',
    layers: ['water', 'ground_y', 'air'],
    priority: 25,
    enabledByDefault: true,

    init() {
      counts = {
        swans: 0,
        ducks: 0,
        gulls: 0,
        redKites: 0,
        herons: 0,
        swallows: 0,
        pigeons: 0,
        cattle: 0,
        birdFlocks: 0,
        autumnLeaves: 0,
        springBlossoms: 0,
        summerFireflies: 0,
      };
      natureTelemetry.swans = 0;
      natureTelemetry.ducks = 0;
      natureTelemetry.birdFlocks = 0;
      natureTelemetry.autumnLeaves = 0;
      natureTelemetry.springBlossoms = 0;
      natureTelemetry.fireflies = 0;
      natureTelemetry.season = 'summer';
      cachedInspectables = [];
    },

    getDrawables(cam, ctx) {
      const { mode, isNight, isSunset, bell, depthMgr, animData } = ctx;
      const worldW = (Number.isFinite(ctx.worldW) && ctx.worldW > 0) ? ctx.worldW : 1;
      const worldH = (Number.isFinite(ctx.worldH) && ctx.worldH > 0) ? ctx.worldH : 1;
      const wScale = (Number.isFinite(ctx.wScale) && ctx.wScale > 0) ? ctx.wScale : 1;
      const tSec = Number.isFinite(ctx.tSec) ? ctx.tSec : 0;
      const s = (Number.isFinite(ctx.s) && ctx.s > 0) ? ctx.s : 1;
      const isWater = (u, v) => (!depthMgr || !depthMgr.isWaterUV || depthMgr.isWaterUV(u, v));
      const vig = (animData && animData.ambient && animData.ambient.vignettes) || {};
      const weather = ctx.weather || null;
      const clock = ctx.clock || null;
      const season = resolveSeason(weather, clock);
      const condition = (weather && weather.condition) ? weather.condition : 'sunny';
      const wind = ctx.wind || { dx: 0.72, dy: -0.28 };
      const windSpeedKmh = (weather && Number.isFinite(weather.windSpeedKmh)) ? weather.windSpeedKmh : 8;

      const drawables = [];
      const inspectables = [];
      counts = {
        swans: 0,
        ducks: 0,
        gulls: 0,
        redKites: 0,
        herons: 0,
        swallows: 0,
        pigeons: 0,
        cattle: 0,
        birdFlocks: 0,
        autumnLeaves: 0,
        springBlossoms: 0,
        summerFireflies: 0,
      };

      const activeVessels = (ctx.shared && ctx.shared.vesselSim && typeof ctx.shared.vesselSim.getVessels === 'function')
        ? ctx.shared.vesselSim.getVessels()
        : [];

      // 1. WATER: Mute Swans (Höckerschwan) + trailing fluffy cygnets + foraging head-dip
      for (let i = 0; i < SWAN_LOOPS.length; i++) {
        const sw = SWAN_LOOPS[i];
        const ang = tSec * sw.spd + sw.ph;
        const rawSu = sw.cu + Math.cos(ang) * sw.ru;
        const rawSv = sw.cv + Math.sin(ang) * sw.rv;
        const adj = avoidVesselsUV(rawSu, rawSv, activeVessels, isWater);
        let su = adj.u;
        let sv = adj.v;
        if (!isWater(su, sv)) {
          if (isWater(sw.cu, sw.cv)) {
            su = sw.cu;
            sv = sw.cv;
          } else {
            continue;
          }
        }
        counts.swans++;

        const wx = su * worldW;
        const wy = sv * worldH;
        const vx = -Math.sin(ang) * sw.ru * worldW;
        const vy = Math.cos(ang) * sw.rv * worldH;

        // Periodic deterministic foraging head-dip
        const dipCycle = (((tSec * 0.12 + i * 0.37) % 1) + 1) % 1;
        const isDipping = !isNight && dipCycle < 0.14;

        inspectables.push({
          kind: 'wildlife',
          id: sw.id,
          wx,
          wy,
          radiusCss: 10,
          title: sw.cygnets > 0 ? 'Höckerschwan Family · Lake Zurich' : 'Höckerschwan (Mute Swan)',
          sub: isDipping ? 'Foraging along Lake Zurich shallows' : (sw.cygnets > 0 ? `Gliding with ${sw.cygnets} fluffy cygnet${sw.cygnets > 1 ? 's' : ''}` : 'Gliding gracefully on Lake Zurich'),
          specs: [
            ['Species', 'Cygnus olor (Höckerschwan)'],
            ['Behavior', isDipping ? 'Foraging Head-Dip' : 'Cruising'],
            ['Brood', sw.cygnets > 0 ? `${sw.cygnets} Cygnet${sw.cygnets > 1 ? 's' : ''}` : 'Adult'],
            ['Habitat', 'Lake Zurich'],
          ],
        });

        drawables.push({
          layer: 'water',
          sortY: wy,
          draw(targetCtx) {
            const sx = ctx.toX(su);
            const sy = ctx.toY(sv);
            if (!ctx.inView(sx, sy, 28)) return;
            const dir = vx >= 0 ? 1 : -1;
            const px = Math.max(1.0, 1.15 * s);

            drawWaterfowlWake(targetCtx, sx, sy, vx, vy, px, isNight, 1.0);
            if (isDipping) {
              drawWaterRipples(targetCtx, sx + dir * 1.8 * px, sy + 0.4 * px, px * 0.55, dipCycle / 0.14, {
                count: 2,
                speed: 1.0,
                minR: 1.0,
                maxR: 3.8,
                isNight,
                isSunset,
                alpha: 0.52,
              });
            }

            // Swan body, neck & orange bill
            targetCtx.fillStyle = isNight ? '#b8c8dc' : (isSunset ? '#fff0de' : '#ffffff');
            targetCtx.fillRect(Math.round(sx - 1.6 * px), Math.round(sy - 0.6 * px), Math.max(2, Math.round(3.2 * px)), Math.max(1.5, Math.round(1.6 * px)));
            if (isDipping) {
              // Neck dipped down into water
              targetCtx.fillRect(Math.round(sx + dir * 1.3 * px), Math.round(sy - 0.5 * px), Math.max(1, Math.round(1.0 * px)), Math.max(1, Math.round(1.3 * px)));
            } else {
              targetCtx.fillRect(Math.round(sx + dir * 1.1 * px), Math.round(sy - 2.2 * px), Math.max(1, Math.round(1.1 * px)), Math.max(2, Math.round(2.0 * px)));
              targetCtx.fillStyle = '#f97316';
              targetCtx.fillRect(Math.round(sx + dir * 2.0 * px), Math.round(sy - 1.9 * px), Math.max(1, Math.round(0.9 * px)), Math.max(1, Math.round(0.7 * px)));
            }

            // 1–2 trailing fluffy grey-cream cygnets
            if (sw.cygnets > 0 && !isNight) {
              for (let c = 1; c <= sw.cygnets; c++) {
                const cAng = ang - c * 0.19;
                const cu = sw.cu + Math.cos(cAng) * sw.ru;
                const cv = sw.cv + Math.sin(cAng) * sw.rv;
                if (!isWater(cu, cv)) continue;
                const cx = ctx.toX(cu);
                const cy = ctx.toY(cv);
                if (!ctx.inView(cx, cy, 18)) continue;
                targetCtx.fillStyle = isSunset ? '#dfd4c4' : '#d6d3cd';
                targetCtx.fillRect(Math.round(cx - 0.9 * px), Math.round(cy - 0.5 * px), Math.max(1, Math.round(1.8 * px)), Math.max(1, Math.round(1.1 * px)));
                targetCtx.fillStyle = '#a8a29e';
                targetCtx.fillRect(Math.round(cx + dir * 0.5 * px), Math.round(cy - 1.1 * px), Math.max(1, Math.round(0.7 * px)), Math.max(1, Math.round(0.8 * px)));
              }
            }
          },
        });
      }

      // 2. WATER: Mallard Duck Pairs (Stockente) with periodic tip-up diving ripples (Day & Sunset)
      if (!isNight) {
        for (let di = 0; di < DUCK_PAIRS.length; di++) {
          const dp = DUCK_PAIRS[di];
          for (let mate = 0; mate < 2; mate++) {
            const ang = tSec * dp.spd + dp.ph - mate * 0.28;
            const rawDu = dp.cu + Math.cos(ang) * dp.ru;
            const rawDv = dp.cv + Math.sin(ang) * dp.rv;
            const adjD = avoidVesselsUV(rawDu, rawDv, activeVessels, isWater);
            let du = adjD.u;
            let dv = adjD.v;
            if (!isWater(du, dv)) {
              if (isWater(dp.cu, dp.cv)) {
                du = dp.cu;
                dv = dp.cv;
              } else {
                continue;
              }
            }
            counts.ducks++;

            const wx = du * worldW;
            const wy = dv * worldH;
            const vx = -Math.sin(ang) * dp.ru * worldW;
            const vy = Math.cos(ang) * dp.rv * worldH;
            const diveCycle = (((tSec * 0.15 + di * 0.31 + mate * 0.52) % 1) + 1) % 1;
            const isTipUp = diveCycle < 0.15;

            if (mate === 0) {
              inspectables.push({
                kind: 'wildlife',
                id: dp.id,
                wx,
                wy,
                radiusCss: 9,
                title: 'Stockente Pair (Mallard Ducks)',
                sub: isTipUp ? 'Dabbling & tipping up in shallow water' : 'Swimming together along Kilchberg shore',
                specs: [
                  ['Species', 'Anas platyrhynchos (Stockente)'],
                  ['Group', 'Bonded Pair'],
                  ['Behavior', isTipUp ? 'Tip-Up Dabbling' : 'Foraging Swim'],
                  ['Habitat', 'Lake Zurich'],
                ],
              });
            }

            drawables.push({
              layer: 'water',
              sortY: wy,
              draw(targetCtx) {
                const dx = ctx.toX(du);
                const dy = ctx.toY(dv);
                if (!ctx.inView(dx, dy, 18)) return;
                const dir = vx >= 0 ? 1 : -1;
                const px = Math.max(0.9, 1.0 * s);

                if (isTipUp) {
                  drawWaterRipples(targetCtx, dx, dy, px * 0.5, diveCycle / 0.15, {
                    count: 2,
                    speed: 1.0,
                    minR: 0.9,
                    maxR: 3.4,
                    isNight: false,
                    isSunset,
                    alpha: 0.56,
                  });
                  // Tipped-up tail feathers above surface
                  targetCtx.fillStyle = mate === 0 ? '#e7e5e4' : '#8c6a4a';
                  targetCtx.fillRect(Math.round(dx - 0.8 * px), Math.round(dy - 1.3 * px), Math.max(1, Math.round(1.6 * px)), Math.max(1, Math.round(1.4 * px)));
                  return;
                }

                drawWaterfowlWake(targetCtx, dx, dy, vx, vy, px, false, 0.78);
                if (mate === 0) {
                  targetCtx.fillStyle = shadeHex('#78716c', 1.0, mode);
                  targetCtx.fillRect(Math.round(dx - 1.2 * px), Math.round(dy - 0.5 * px), Math.max(2, Math.round(2.5 * px)), Math.max(1.2, Math.round(1.3 * px)));
                  targetCtx.fillStyle = '#f8fafc';
                  targetCtx.fillRect(Math.round(dx + dir * 0.8 * px), Math.round(dy - 1.0 * px), Math.max(1, Math.round(0.9 * px)), Math.max(1, Math.round(0.6 * px)));
                  targetCtx.fillStyle = '#15803d';
                  targetCtx.fillRect(Math.round(dx + dir * 0.9 * px), Math.round(dy - 1.8 * px), Math.max(1, Math.round(1.0 * px)), Math.max(1, Math.round(1.0 * px)));
                } else {
                  targetCtx.fillStyle = shadeHex('#8c6a4a', 1.0, mode);
                  targetCtx.fillRect(Math.round(dx - 1.1 * px), Math.round(dy - 0.5 * px), Math.max(2, Math.round(2.3 * px)), Math.max(1.2, Math.round(1.2 * px)));
                  targetCtx.fillStyle = shadeHex('#6f5238', 1.0, mode);
                  targetCtx.fillRect(Math.round(dx + dir * 0.8 * px), Math.round(dy - 1.5 * px), Math.max(1, Math.round(0.9 * px)), Math.max(1, Math.round(0.9 * px)));
                }
              },
            });
          }
        }
      }

      // 3. WATER: Wading Grey Heron (Graureiher) at Morfanlage / Sulzergut reed edge (Day & Sunset, isWaterUV-strict)
      if (!isNight) {
        const stalkU = HERON_SPOT.u + Math.sin(tSec * 0.09) * 0.0014;
        const stalkV = HERON_SPOT.v + Math.cos(tSec * 0.07) * 0.0009;
        if (isWater(stalkU, stalkV)) {
          counts.herons = 1;
          const wx = stalkU * worldW;
          const wy = stalkV * worldH;
          const strikeCycle = (((tSec * 0.11 + 0.4) % 1) + 1) % 1;
          const striking = strikeCycle < 0.08;

          inspectables.push({
            kind: 'wildlife',
            id: HERON_SPOT.id,
            wx,
            wy,
            radiusCss: 10,
            title: 'Graureiher (Grey Heron) · Morfanlage',
            sub: striking ? 'Darting beak toward shallow-water minnows' : 'Patiently stalking along the reed shallows',
            specs: [
              ['Species', 'Ardea cinerea (Graureiher)'],
              ['Behavior', striking ? 'Quick Strike' : 'Still Stalking'],
              ['Location', 'Morfanlage / Sulzergut'],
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
              const px = Math.max(0.9, 1.05 * s);

              drawWaterRipples(targetCtx, hx, hy + 0.5 * px, px * 0.5, tSec, {
                count: 1,
                speed: 0.35,
                minR: 1.0,
                maxR: 3.0,
                isNight: false,
                isSunset,
                alpha: 0.40,
              });

              // Stilted legs
              targetCtx.fillStyle = '#475569';
              targetCtx.fillRect(Math.round(hx - 0.4 * px), Math.round(hy - 2.0 * px), Math.max(1, Math.round(0.5 * px)), Math.max(2, Math.round(2.3 * px)));
              targetCtx.fillRect(Math.round(hx + 0.4 * px), Math.round(hy - 2.0 * px), Math.max(1, Math.round(0.5 * px)), Math.max(2, Math.round(2.3 * px)));
              // Slate-grey body & pale S-neck
              targetCtx.fillStyle = shadeHex('#94a3b8', 1.0, mode);
              targetCtx.fillRect(Math.round(hx - 1.4 * px), Math.round(hy - 3.6 * px), Math.max(2, Math.round(2.8 * px)), Math.max(1.5, Math.round(1.8 * px)));
              const neckFwd = striking ? 1.5 * px : 0.6 * px;
              const neckTop = striking ? -3.4 * px : -5.4 * px;
              targetCtx.fillStyle = shadeHex('#e2e8f0', 1.0, mode);
              targetCtx.fillRect(Math.round(hx + neckFwd), Math.round(hy + neckTop), Math.max(1, Math.round(0.9 * px)), Math.max(2, Math.round(2.4 * px)));
              // Dark crown plume & yellow bill
              targetCtx.fillStyle = '#1e293b';
              targetCtx.fillRect(Math.round(hx + neckFwd - 0.4 * px), Math.round(hy + neckTop - 0.4 * px), Math.max(1, Math.round(1.0 * px)), Math.max(1, Math.round(0.6 * px)));
              targetCtx.fillStyle = '#eab308';
              targetCtx.fillRect(Math.round(hx + neckFwd + 0.8 * px), Math.round(hy + neckTop + 0.2 * px), Math.max(1, Math.round(1.4 * px)), Math.max(1, Math.round(0.5 * px)));
            },
          });
        }
      }

      // 4. GROUND_Y: Stockengut Horned Rhätisches Grauvieh Cattle (Day & Sunset, depthMasked)
      if (!isNight) {
        const sfVig = vig.stockengut_farm || {};
        const sfBarn = sfVig.barn || [0.51413, 0.20132];
        for (let ci = 0; ci < COW_OFFSETS.length; ci++) {
          const cu = sfBarn[0] + COW_OFFSETS[ci][0];
          const cv = sfBarn[1] + COW_OFFSETS[ci][1];
          const wx = cu * worldW;
          const wy = cv * worldH;
          counts.cattle++;

          inspectables.push({
            kind: 'wildlife',
            id: `cattle:stockengut_${ci}`,
            wx,
            wy,
            radiusCss: 9,
            title: 'Rhätisches Grauvieh · Stockengut',
            sub: 'Heritage Swiss mountain cattle grazing on Stockengut Ridge',
            specs: [
              ['Breed', 'Rhätisches Grauvieh'],
              ['Farm', 'Stockengut Kilchberg'],
              ['Behavior', 'Pasture Grazing'],
              ['Status', 'ProSpecieRara Heritage'],
            ],
          });

          if (s >= 0.40) {
            const d16 = (depthMgr && depthMgr.evalWalkerD16)
              ? depthMgr.evalWalkerD16(wx, wy, 488.0, worldW, worldH, false)
              : 0;
            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: true,
              wx,
              wy,
              bounds: { ex: 6.5 * wScale, eyUp: 6.0 * wScale, eyDn: 4.5 * wScale },
              d16,
              extraVertPx: 2.0,
              draw(targetCtx) {
                const cx = ctx.toX(cu);
                const cy = ctx.toY(cv);
                if (!ctx.inView(cx, cy, 18)) return;
                const bob = Math.sin(tSec * 0.7 + ci * 1.9) * 0.55 * s;
                const tailFlick = Math.sin(tSec * 3.1 + ci * 2.4) > 0.72 ? Math.sin(tSec * 14.0 + ci) * 0.9 * s : 0;
                const bw = Math.max(3, Math.round(3.8 * s));
                const bh = Math.max(2, Math.round(2.0 * s));

                // Ground contact shadow
                targetCtx.fillStyle = 'rgba(18, 24, 32, 0.24)';
                targetCtx.fillRect(Math.round(cx - bw * 0.45), Math.round(cy + bh * 0.45), Math.max(2, Math.round(bw * 0.95)), Math.max(1, Math.round(0.8 * s)));
                // Legs & underbelly
                targetCtx.fillStyle = shadeHex(COW_COATS[ci][1], 1.0, mode);
                targetCtx.fillRect(Math.round(cx - bw * 0.4), Math.round(cy + bh * 0.25), Math.max(1, Math.round(bw * 0.8)), Math.max(1, Math.round(bh * 0.55)));
                // Tail with deterministic flick
                targetCtx.fillRect(Math.round(cx - bw * 0.62), Math.round(cy - bh * 0.15 + tailFlick), Math.max(1, Math.round(0.7 * s)), Math.max(1, Math.round(1.2 * s)));
                // Coat body
                targetCtx.fillStyle = shadeHex(COW_COATS[ci][0], 1.0, mode);
                targetCtx.fillRect(Math.round(cx - bw * 0.5), Math.round(cy - bh * 0.5), bw, bh);
                // Head & curved pale horns
                targetCtx.fillStyle = '#3c3834';
                targetCtx.fillRect(Math.round(cx + bw * 0.45), Math.round(cy - bh * 0.22 + bob), Math.max(1.5, Math.round(1.25 * s)), Math.max(1.5, Math.round(1.25 * s)));
                targetCtx.fillStyle = '#e8e2d4';
                targetCtx.fillRect(Math.round(cx + bw * 0.5), Math.round(cy - bh * 0.62 + bob), Math.max(1.5, Math.round(1.15 * s)), Math.max(1, Math.round(0.6 * s)));
              },
            });
          }
        }
      }

      // 5. AIR: Gliding Lake Gulls (Lachmöwe, Day & Sunset)
      if (!isNight && animData && animData.ambient && animData.ambient.gulls) {
        const gulls = animData.ambient.gulls;
        const gullCol = isSunset ? '#ffe6cf' : '#f4f6fa';
        const tipCol = isSunset ? '#b49284' : '#8a94a6';
        for (let gIdx = 0; gIdx < gulls.length; gIdx++) {
          const g = gulls[gIdx];
          const spd = g.spd != null ? g.spd : (g.speed != null ? g.speed : 0.4);
          const ph = g.ph != null ? g.ph : (g.phase != null ? g.phase : 0);
          const ang = tSec * spd + ph * Math.PI * 2;
          const baseU = Array.isArray(g.uv) ? g.uv[0] : (g.cx != null ? g.cx : 0.55);
          const baseV = Array.isArray(g.uv) ? g.uv[1] : (g.cy != null ? g.cy : 0.62);
          const rxPx = (g.rx > 1) ? g.rx * wScale : (g.rx || 0.004) * worldW;
          const ryPx = (g.ry > 1) ? g.ry * wScale : (g.ry || 0.004) * worldH;
          const gx = baseU * worldW + Math.cos(ang) * rxPx;
          const gy = baseV * worldH + Math.sin(ang) * ryPx;
          if (!Number.isFinite(gx) || !Number.isFinite(gy)) continue;
          counts.gulls++;

          inspectables.push({
            kind: 'wildlife',
            id: `gull:${gIdx}`,
            wx: gx,
            wy: gy,
            radiusCss: 10,
            title: 'Lachmöwe (Black-Headed Gull)',
            sub: 'Gliding on Lake Zurich lake breeze',
            specs: [
              ['Species', 'Chroicocephalus ridibundus'],
              ['Flight', 'Coastal Thermal Glide'],
              ['Airspace', 'Lake Zurich Shoreline'],
              ['Time', isSunset ? 'Alpenglow' : 'Daytime'],
            ],
          });

          drawables.push({
            layer: 'air',
            sortY: gy,
            draw(targetCtx, drawCam) {
              const flap = Math.sin(tSec * 7.5 + gIdx * 1.9);
              const wyOff = (flap > 0.25 ? -1.4 : (flap < -0.25 ? 1.2 : 0)) * wScale;
              drawPixelRectWorld(targetCtx, drawCam, gx - 3.0 * wScale, gy + wyOff, 1.5, 1.2, tipCol, wScale);
              drawPixelRectWorld(targetCtx, drawCam, gx - 1.6 * wScale, gy + wyOff * 0.4, 1.8, 1.2, gullCol, wScale);
              drawPixelRectWorld(targetCtx, drawCam, gx, gy, 1.6, 1.4, gullCol, wScale);
              drawPixelRectWorld(targetCtx, drawCam, gx + 1.6 * wScale, gy + wyOff * 0.4, 1.8, 1.2, gullCol, wScale);
              drawPixelRectWorld(targetCtx, drawCam, gx + 3.0 * wScale, gy + wyOff, 1.5, 1.2, tipCol, wScale);
            },
          });
        }
      }

      // 6. AIR: Darting Barn Swallows (Rauchschwalben) skimming meadows & shoreline (Day & Sunset)
      if (!isNight) {
        for (let si = 0; si < SWALLOW_LOOPS.length; si++) {
          const sl = SWALLOW_LOOPS[si];
          const tA = tSec * sl.spd + sl.ph;
          // Figure-eight swoop path
          const su = sl.cu + Math.sin(tA) * sl.ru;
          const sv = sl.cv + Math.sin(tA * 2.0) * sl.rv * 0.6;
          const wx = su * worldW;
          const wy = sv * worldH;
          counts.swallows++;

          inspectables.push({
            kind: 'wildlife',
            id: sl.id,
            wx,
            wy,
            radiusCss: 9,
            title: 'Rauchschwalbe (Barn Swallow)',
            sub: 'Darting swiftly over Kilchberg meadows & lakeside',
            specs: [
              ['Species', 'Hirundo rustica (Rauchschwalbe)'],
              ['Flight', 'Agile Figure-Eight Skim'],
              ['Diet', 'Aerial Insects'],
              ['Season', 'Summer Resident'],
            ],
          });

          drawables.push({
            layer: 'air',
            sortY: wy,
            draw(targetCtx) {
              const sx = ctx.toX(su);
              const sy = ctx.toY(sv);
              if (!ctx.inView(sx, sy, 18)) return;
              const dx = Math.cos(tA) * sl.ru * worldW;
              const dy = Math.cos(tA * 2.0) * 2.0 * sl.rv * 0.6 * worldH;
              const fAng = Math.atan2(dy, dx);
              const flap = Math.sin(tSec * 18.0 + si * 2.7) * 1.1;
              const p = Math.max(0.75, s * 0.82);

              targetCtx.save();
              targetCtx.translate(sx, sy);
              targetCtx.rotate(fAng);
              targetCtx.fillStyle = '#1e3a5f';
              targetCtx.beginPath();
              targetCtx.moveTo(2.4 * p, 0);
              targetCtx.lineTo(-0.4 * p, -(3.4 + flap) * p);
              targetCtx.lineTo(-1.2 * p, -0.7 * p);
              targetCtx.lineTo(-3.2 * p, -1.0 * p);
              targetCtx.lineTo(-2.0 * p, 0);
              targetCtx.lineTo(-3.2 * p, 1.0 * p);
              targetCtx.lineTo(-1.2 * p, 0.7 * p);
              targetCtx.lineTo(-0.4 * p, (3.4 + flap) * p);
              targetCtx.closePath();
              targetCtx.fill();
              targetCtx.fillStyle = '#f8fafc';
              targetCtx.fillRect(Math.round(-0.6 * p), Math.round(-0.5 * p), Math.max(1, Math.round(1.6 * p)), Math.max(1, Math.round(1.0 * p)));
              targetCtx.restore();
            },
          });
        }
      }

      // 7. AIR: Soaring Red Kites (Rotmilan) with forked rufous tail (Day & Sunset)
      if (!isNight) {
        for (let ki = 0; ki < RED_KITES.length; ki++) {
          const rk = RED_KITES[ki];
          const ang = tSec * rk.spd + rk.ph;
          const ku = rk.cu + Math.cos(ang) * rk.ru;
          const kv = rk.cv + Math.sin(ang) * rk.rv;
          const wx = ku * worldW;
          const wy = kv * worldH;
          counts.redKites++;

          inspectables.push({
            kind: 'wildlife',
            id: rk.id,
            wx,
            wy,
            radiusCss: 13,
            title: 'Rotmilan (Red Kite)',
            sub: 'Soaring on warm thermals above Kilchberg ridge',
            specs: [
              ['Species', 'Milvus milvus (Rotmilan)'],
              ['Wingspan', '1.75 m · Forked Tail'],
              ['Flight', 'Thermal Soaring'],
              ['Status', 'Swiss Ridge Raptor'],
            ],
          });

          drawables.push({
            layer: 'air',
            sortY: wy,
            draw(targetCtx) {
              const sx = ctx.toX(ku);
              const sy = ctx.toY(kv);
              if (!ctx.inView(sx, sy, 36)) return;
              const dx = -Math.sin(ang) * rk.ru * worldW;
              const dy = Math.cos(ang) * rk.rv * worldH;
              const flightAng = Math.atan2(dy, dx);
              const wingBeat = Math.sin(tSec * 2.2 + ki * 2.5) > 0.82 ? Math.sin(tSec * 12.0 + ki) * 1.2 : 0;
              const p = Math.max(0.85, s);

              // Ground shadow offset below soaring bird
              targetCtx.save();
              targetCtx.translate(sx + 8 * p, sy + 14 * p);
              targetCtx.rotate(flightAng);
              targetCtx.fillStyle = 'rgba(18, 26, 22, 0.14)';
              targetCtx.beginPath();
              targetCtx.moveTo(4.0 * p, 0);
              targetCtx.lineTo(-0.5 * p, -6.5 * p);
              targetCtx.lineTo(-2.5 * p, -1.5 * p);
              targetCtx.lineTo(-5.5 * p, 0);
              targetCtx.lineTo(-2.5 * p, 1.5 * p);
              targetCtx.lineTo(-0.5 * p, 6.5 * p);
              targetCtx.closePath();
              targetCtx.fill();
              targetCtx.restore();

              // Soaring Red Kite silhouette with rufous wings & forked tail
              targetCtx.save();
              targetCtx.translate(sx, sy);
              targetCtx.rotate(flightAng);
              targetCtx.fillStyle = isSunset ? '#b44824' : '#9a3b1e';
              targetCtx.beginPath();
              targetCtx.moveTo(4.4 * p, 0);
              targetCtx.lineTo(0.2 * p, -(6.8 + wingBeat) * p);
              targetCtx.lineTo(-1.8 * p, -(5.4 + wingBeat * 0.7) * p);
              targetCtx.lineTo(-2.2 * p, -1.3 * p);
              targetCtx.lineTo(-6.2 * p, -2.0 * p);
              targetCtx.lineTo(-4.4 * p, 0);
              targetCtx.lineTo(-6.2 * p, 2.0 * p);
              targetCtx.lineTo(-2.2 * p, 1.3 * p);
              targetCtx.lineTo(-1.8 * p, (5.4 + wingBeat * 0.7) * p);
              targetCtx.lineTo(0.2 * p, (6.8 + wingBeat) * p);
              targetCtx.closePath();
              targetCtx.fill();

              // Pale primary wing windows & dark wingtips
              targetCtx.fillStyle = '#f5ebd8';
              targetCtx.fillRect(Math.round(-0.8 * p), Math.round(-4.6 * p), Math.max(1, Math.round(1.6 * p)), Math.max(1, Math.round(1.6 * p)));
              targetCtx.fillRect(Math.round(-0.8 * p), Math.round(3.0 * p), Math.max(1, Math.round(1.6 * p)), Math.max(1, Math.round(1.6 * p)));
              targetCtx.fillStyle = '#1e1b18';
              targetCtx.fillRect(Math.round(-1.2 * p), Math.round(-6.8 * p), Math.max(1, Math.round(1.5 * p)), Math.max(1, Math.round(1.4 * p)));
              targetCtx.fillRect(Math.round(-1.2 * p), Math.round(5.4 * p), Math.max(1, Math.round(1.5 * p)), Math.max(1, Math.round(1.4 * p)));
              targetCtx.restore();
            },
          });
        }
      }

      // 8. AIR: Bell-Triggered Flocking Church Pigeons (Stadttauben) circling Reformierte Kirche belfry
      if (!isNight && bell && bell.ringing && bell.envelope > 0.05) {
        const spire = (vig.reformierte_kirche && vig.reformierte_kirche.clock) || [0.29038, 0.31779];
        const flockCount = 6;
        const spreadFactor = Math.min(1.0, bell.cycle / 4.5);
        const radiusU = (0.0022 + spreadFactor * 0.0115);
        const radiusV = (0.0016 + spreadFactor * 0.0075);

        const flockWx = spire[0] * worldW;
        const flockWy = spire[1] * worldH;
        counts.pigeons = flockCount;

        inspectables.push({
          kind: 'wildlife',
          id: 'pigeons:reformierte_kirche',
          wx: flockWx,
          wy: flockWy,
          radiusCss: 14,
          title: 'Stadttauben Flock · Reformierte Kirche',
          sub: 'Startled by the church bells, circling the historic spire',
          specs: [
            ['Species', 'Columba livia (Church Pigeons)'],
            ['Flock Size', `${flockCount} Birds`],
            ['Trigger', 'Reformierte Kirche Bells Ringing'],
            ['Location', 'Kirchhügel Spire'],
          ],
        });

        drawables.push({
          layer: 'air',
          sortY: flockWy,
          draw(targetCtx) {
            const p = Math.max(0.8, s * 0.85);
            for (let pi = 0; pi < flockCount; pi++) {
              const ang = bell.cycle * (1.25 + (pi % 3) * 0.16) + (pi / flockCount) * Math.PI * 2;
              const rMul = 0.75 + (pi % 3) * 0.18;
              const pu = spire[0] + Math.cos(ang) * radiusU * rMul;
              const pv = spire[1] + Math.sin(ang) * radiusV * rMul - 0.0012 * spreadFactor;
              const sx = ctx.toX(pu);
              const sy = ctx.toY(pv);
              if (!ctx.inView(sx, sy, 16)) continue;

              const flap = Math.sin(tSec * 16.0 + pi * 1.9);
              const wingY = flap > 0 ? -1.1 * p : 0.8 * p;
              targetCtx.fillStyle = (pi % 2 === 0) ? '#e2e8f0' : '#94a3b8';
              targetCtx.fillRect(Math.round(sx - 1.8 * p), Math.round(sy + wingY), Math.max(1, Math.round(1.5 * p)), Math.max(1, Math.round(0.9 * p)));
              targetCtx.fillRect(Math.round(sx - 0.5 * p), Math.round(sy), Math.max(1, Math.round(1.2 * p)), Math.max(1, Math.round(1.0 * p)));
              targetCtx.fillRect(Math.round(sx + 0.5 * p), Math.round(sy + wingY), Math.max(1, Math.round(1.5 * p)), Math.max(1, Math.round(0.9 * p)));
            }
          },
        });
      }

      // 9. AIR: Occasional Dawn & Dusk V-Formation Bird Flocks (suppressed in heavy rain/snow)
      const hasClockSec = !!(clock && Number.isFinite(clock.zurichSecOfDay));
      const secOfDay = hasClockSec ? wrapPos(clock.zurichSecOfDay, 86400) : -1;
      const isDawnWindow = hasClockSec && secOfDay >= DAWN_START_SEC && secOfDay <= DAWN_END_SEC;
      const isDuskWindow = hasClockSec
        ? (secOfDay >= DUSK_START_SEC && secOfDay <= DUSK_END_SEC)
        : !!isSunset;
      const isHeavyRain = condition === 'rain' && (
        !weather ||
        !Number.isFinite(weather.precipIntensity) ||
        weather.precipIntensity >= 0.25 ||
        (Number.isFinite(weather.precipMm) && weather.precipMm >= 0.8)
      );
      const suppressFlocks = condition === 'snow' || isHeavyRain;

      let activeFlockCount = 0;
      if ((isDawnWindow || isDuskWindow) && !suppressFlocks) {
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
          // Dawn flocks head inland/NE; dusk flocks return toward Lake Zurich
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
            title: isDawnWindow ? 'Dawn Bird Flock · Lake Zurich' : 'Dusk Bird Flock · Kilchberg Sky',
            sub: `${slot.birds} birds gliding in loose V-formation`,
            specs: [
              ['Formation', 'V-Formation Echelon'],
              ['Flock Size', `${slot.birds} Birds`],
              ['Window', isDawnWindow ? 'Dawn Flight (05:30–08:00)' : 'Dusk Roost Flight (18:00–20:30)'],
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
            const p = Math.max(0.85, s * 0.9);
            const wingCol = isDawnWindow ? '#433850' : '#3a2d3d';
            const edgeCol = isDawnWindow ? '#e2a88c' : '#d48a6a';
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

                const flap = Math.sin(tSec * 9.5 + bi * 1.65 + fi * 2.1);
                const wyOff = (flap > 0.2 ? -1.15 : (flap < -0.2 ? 0.95 : 0)) * p;
                const wWing = Math.max(1, Math.round(1.5 * p));
                const hWing = Math.max(1, Math.round(0.85 * p));

                // Pixel-art V-silhouette flapping wings
                targetCtx.fillStyle = wingCol;
                targetCtx.fillRect(Math.round(sx - 2.1 * p), Math.round(sy + wyOff), wWing, hWing);
                targetCtx.fillRect(Math.round(sx - 0.6 * p), Math.round(sy - 0.2 * p), Math.max(1, Math.round(1.2 * p)), Math.max(1, Math.round(0.9 * p)));
                targetCtx.fillRect(Math.round(sx + 0.7 * p), Math.round(sy + wyOff), wWing, hWing);
                // Subtle dawn/dusk backlit rim pixel
                targetCtx.fillStyle = edgeCol;
                targetCtx.fillRect(Math.round(sx - 0.3 * p), Math.round(sy - 0.6 * p), Math.max(1, Math.round(0.7 * p)), Math.max(1, Math.round(0.5 * p)));
              }
            }
            targetCtx.restore();
          },
        });
      }

      // 10. AIR: Seasonal Autumn Leaves (Oct–Nov / autumn) — 1 batched drawable
      const showAutumnLeaves = (season === 'autumn');
      if (showAutumnLeaves) {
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

      // 11. AIR: Seasonal Spring Blossoms (April / spring) — 1 batched drawable
      const showSpringBlossoms = (season === 'spring');
      if (showSpringBlossoms) {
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

      // 12. AIR: Warm Summer Night Fireflies near Kilchberg woods & lakeside reeds — 1 batched drawable
      const showSummerFireflies = (season === 'summer') && (mode === 'night' || !!isNight) && condition !== 'rain' && condition !== 'snow';
      if (showSummerFireflies) {
        counts.summerFireflies = FIREFLY_COUNT;
        drawables.push({
          layer: 'air',
          sortY: 0.62 * worldH,
          draw(targetCtx) {
            const { ffBaseU, ffBaseV, ffOrbitU, ffOrbitV, ffPhase, ffDriftFreq, ffPulseFreq, ffPulsePhase, ffColorIdx } = SEASONAL_POOLS;
            const p = Math.max(0.85, s * 0.9);
            const haloSz = Math.max(2, Math.round(2.8 * p));
            const coreSz = Math.max(1, Math.round(1.15 * p));
            const haloOff = Math.round(haloSz * 0.5);

            targetCtx.save();
            for (let i = 0; i < FIREFLY_COUNT; i++) {
              const rawPulse = Math.sin(tSec * ffPulseFreq[i] + ffPulsePhase[i]);
              if (rawPulse <= 0.15) continue;
              const norm = (rawPulse - 0.15) / 0.85;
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
              targetCtx.globalAlpha = glow * 0.26;
              targetCtx.fillRect(Math.round(sx) - haloOff, Math.round(sy) - haloOff, haloSz, haloSz);
              targetCtx.globalAlpha = Math.min(0.95, glow * 0.92);
              targetCtx.fillRect(Math.round(sx), Math.round(sy), coreSz, coreSz);
            }
            targetCtx.restore();
          },
        });
      }

      // Populate pre-allocated natureTelemetry on ctx.shared
      natureTelemetry.swans = counts.swans;
      natureTelemetry.ducks = counts.ducks;
      natureTelemetry.birdFlocks = counts.birdFlocks;
      natureTelemetry.autumnLeaves = counts.autumnLeaves;
      natureTelemetry.springBlossoms = counts.springBlossoms;
      natureTelemetry.fireflies = counts.summerFireflies;
      natureTelemetry.season = season;
      if (ctx.shared) {
        ctx.shared.natureTelemetry = natureTelemetry;
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getAudioSignals(ctx) {
      if (ctx.isNight) return [];
      const weight = ctx.isSunset ? 0.55 : 0.85;
      return [
        { channel: 'birds', u: 0.56, v: 0.58, weight, brightnessMul: 0.9, offscreenRange: 0.35, sumMode: 'max' },
        { channel: 'birds', u: 0.32, v: 0.31, weight: weight * 0.85, brightnessMul: 0.85, offscreenRange: 0.35, sumMode: 'max' },
        { channel: 'birds', u: 0.65, v: 0.29, weight: weight * 0.85, brightnessMul: 0.85, offscreenRange: 0.35, sumMode: 'max' },
      ];
    },

    getLivingCounts() {
      return { ...counts };
    },
  };
}
