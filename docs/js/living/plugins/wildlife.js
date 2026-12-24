/**
 * Swiss & Lake Zurich Wildlife & Micro-Nature Plugin (Kilchberg v16.0).
 *
 * Layers:
 *   - 'water'    (isWaterUV-strict):
 *       * Mute Swans (Höckerschwan) + seasonal cygnets + foraging head-dip + V-ripples
 *       * Mallard duck pairs (Stockente) + spring trailing golden ducklings + tip-up dabbling
 *       * Great Crested Grebes (Haubentaucher) with full dive -> submerged -> resurface splash cycle
 *       * Eurasian Coots (Blässhuhn) with bobbing head & white frontal shield (larger winter rafts)
 *       * Great Cormorants (Kormoran) perched on Lake Zurich buoys & pilings with wing-drying spread
 *       * Wading Grey Herons (Graureiher) stalking Morfanlage, Sulzergut & Horn reed shallows
 *       * Fish Jumps (Egli / Felchen) arcing out of Lake Zurich with splash droplets & ripples
 *   - 'ground_y' (depthMasked: true, extraVertPx: 2.0):
 *       * Stockengut horned Rhätisches Grauvieh cattle with tail flick & grazing head-bob
 *   - 'air':
 *       * Gliding Lake Gulls (Lachmöwe) + dynamic boat-following gulls wheeling behind vessel wakes
 *       * Darting Barn Swallows (Rauchschwalbe) skimming meadows & shoreline (spring–autumn)
 *       * Screaming Common Swifts (Mauersegler) scythe-winged parties over village roofs (spring–summer)
 *       * Soaring Red Kites (Rotmilan) & Common Buzzards (Mäusebussard) over Kilchberg ridge
 *       * Autumn Starling Murmurations (Starenschwarm) billowing over lakeside reeds & vineyards
 *       * Bell-triggered flocking church pigeons (Stadttauben) circling Reformierte Kirche belfry
 *       * Dawn & dusk V-formation bird flocks (suppressed in heavy rain/snow)
 *       * Seasonal drifting autumn leaves, spring blossoms, and warm summer/June night fireflies
 *
 * 100% deterministic (seeded PRNG only, zero Math.random), pre-allocated typed pools, viewport-culled.
 * Emits spatial audio signals for `sound` worker: birds, waterfowl (with species), swifts, cattle.
 */

import { drawPixelRectWorld, shadeHex } from '../../render/vehicles.js?v=20.0';
import { createRng } from '../../sim/rng.js?v=20.0';
import { metersToUv, uvToMeters } from '../../sim/spatial.js?v=20.0';
import { drawWaterRipples } from '../draw.js?v=20.0';

// Calibrated realistic mute swan cruising speed (0.65–0.85 m/s) — 3–4 trailing cygnets in May–Jul
const SWAN_LOOPS = [
  { id: 'swan:bendlikon_1', cu: 0.5960, cv: 0.5915, ru: 0.0042, rv: 0.0036, spd: 0.058, ph: 0.0, cygnets: 4 },
  { id: 'swan:bendlikon_2', cu: 0.6005, cv: 0.5955, ru: 0.0038, rv: 0.0033, spd: 0.060, ph: 0.35, cygnets: 0 },
  { id: 'swan:seebad_1', cu: 0.4400, cv: 0.7285, ru: 0.0036, rv: 0.0032, spd: 0.062, ph: 1.4, cygnets: 3 },
  { id: 'swan:seebad_2', cu: 0.4440, cv: 0.7315, ru: 0.0034, rv: 0.0030, spd: 0.064, ph: 1.85, cygnets: 0 },
  { id: 'swan:sulzergut', cu: 0.6960, cv: 0.5370, ru: 0.0040, rv: 0.0034, spd: 0.054, ph: 3.1, cygnets: 3 },
];

// Winter Lake Zurich Tufted Duck rafts (Reiherente — black-and-white plumage huddled near piers & reeds)
const TUFTED_DUCK_RAFTS = [
  { id: 'tufted:bendlikon', cu: 0.5910, cv: 0.5860, ru: 0.0020, rv: 0.0016, spd: 0.044, ph: 0.4, count: 4, loc: 'Bendlikon Pier' },
  { id: 'tufted:seebad', cu: 0.4290, cv: 0.7320, ru: 0.0022, rv: 0.0017, spd: 0.040, ph: 2.1, count: 4, loc: 'Seebad Cove' },
  { id: 'tufted:morfanlage', cu: 0.6840, cv: 0.5170, ru: 0.0020, rv: 0.0016, spd: 0.046, ph: 4.0, count: 3, loc: 'Morfanlage Reeds' },
];

// Winter Crows (Rabenkrähen) gliding over snowy Stockengut & western ridge pastures
const WINTER_CROWS = [
  { id: 'crow:stockengut_1', cu: 0.515, cv: 0.185, ru: 0.022, rv: 0.013, spd: 0.17, ph: 0.5 },
  { id: 'crow:stockengut_2', cu: 0.535, cv: 0.205, ru: 0.019, rv: 0.011, spd: 0.18, ph: 1.8 },
  { id: 'crow:ridge_west', cu: 0.205, cv: 0.405, ru: 0.024, rv: 0.014, spd: 0.15, ph: 3.7 },
  { id: 'crow:sanatorium', cu: 0.655, cv: 0.275, ru: 0.018, rv: 0.011, spd: 0.16, ph: 5.1 },
];

// Mallard duck pairs (Stockente) — spring brings trailing golden ducklings
const DUCK_PAIRS = [
  { id: 'duck:schooren', cu: 0.5160, cv: 0.6540, ru: 0.0028, rv: 0.0024, spd: 0.072, ph: 0.4, ducklings: 4 },
  { id: 'duck:bendlikon', cu: 0.6380, cv: 0.5650, ru: 0.0026, rv: 0.0022, spd: 0.068, ph: 2.2, ducklings: 3 },
  { id: 'duck:morfanlage', cu: 0.7700, cv: 0.4700, ru: 0.0030, rv: 0.0025, spd: 0.064, ph: 4.1, ducklings: 4 },
  { id: 'duck:sulzergut', cu: 0.3460, cv: 0.8020, ru: 0.0024, rv: 0.0020, spd: 0.066, ph: 1.1, ducklings: 3 },
  { id: 'duck:horn', cu: 0.8610, cv: 0.3580, ru: 0.0025, rv: 0.0021, spd: 0.070, ph: 5.0, ducklings: 0 },
];

// Great Crested Grebes (Haubentaucher) — iconic Lake Zurich diving waterbirds
const GREBE_LOOPS = [
  { id: 'grebe:bendlikon', cu: 0.6180, cv: 0.5920, ru: 0.0045, rv: 0.0035, spd: 0.062, ph: 0.2, divePeriod: 19.0, diveOff: 0.0 },
  { id: 'grebe:seebad', cu: 0.4560, cv: 0.7280, ru: 0.0042, rv: 0.0032, spd: 0.058, ph: 2.1, divePeriod: 22.0, diveOff: 6.5 },
  { id: 'grebe:horn', cu: 0.8650, cv: 0.3650, ru: 0.0040, rv: 0.0030, spd: 0.064, ph: 4.3, divePeriod: 20.5, diveOff: 12.0 },
  { id: 'grebe:sulzergut', cu: 0.3520, cv: 0.8050, ru: 0.0038, rv: 0.0030, spd: 0.060, ph: 1.3, divePeriod: 24.0, diveOff: 3.5 },
];

// Eurasian Coots (Blässhuhn) — year-round, larger rafts in winter on Lake Zurich
const COOT_SPOTS = [
  { id: 'coot:schooren_1', cu: 0.5020, cv: 0.6580, ru: 0.0024, rv: 0.0020, spd: 0.076, ph: 0.5, winterOnly: false },
  { id: 'coot:morfanlage_1', cu: 0.6820, cv: 0.5150, ru: 0.0026, rv: 0.0022, spd: 0.072, ph: 1.9, winterOnly: false },
  { id: 'coot:sulzergut_1', cu: 0.3400, cv: 0.7980, ru: 0.0022, rv: 0.0019, spd: 0.078, ph: 3.2, winterOnly: false },
  { id: 'coot:seebad_1', cu: 0.4320, cv: 0.7350, ru: 0.0025, rv: 0.0021, spd: 0.074, ph: 4.7, winterOnly: false },
  { id: 'coot:bendlikon_1', cu: 0.6060, cv: 0.5880, ru: 0.0023, rv: 0.0019, spd: 0.080, ph: 2.5, winterOnly: false },
  // Extra winter coot visitors (Lake Zurich winter raft)
  { id: 'coot:winter_1', cu: 0.5050, cv: 0.6610, ru: 0.0028, rv: 0.0022, spd: 0.070, ph: 0.9, winterOnly: true },
  { id: 'coot:winter_2', cu: 0.6860, cv: 0.5180, ru: 0.0025, rv: 0.0021, spd: 0.075, ph: 2.8, winterOnly: true },
  { id: 'coot:winter_3', cu: 0.4360, cv: 0.7390, ru: 0.0026, rv: 0.0022, spd: 0.068, ph: 5.1, winterOnly: true },
];

// Great Cormorants (Kormoran) perched on Lake Zurich navigation buoys / wooden pilings
const CORMORANT_BUOYS = [
  { id: 'cormorant:bendlikon', u: 0.6080, v: 0.5850, kind: 'buoy', ph: 0.3, label: 'Bendlikon Buoy' },
  { id: 'cormorant:seebad', u: 0.4350, v: 0.7260, kind: 'piling', ph: 1.9, label: 'Seebad Piling' },
  { id: 'cormorant:horn', u: 0.8620, v: 0.3550, kind: 'buoy', ph: 3.4, label: 'Horn / Mönchhof Buoy' },
  { id: 'cormorant:sulzergut', u: 0.3450, v: 0.7950, kind: 'piling', ph: 4.8, label: 'Sulzergut Piling' },
];

// Wading Grey Herons (Graureiher) stalking Lake Zurich reed edges
const HERON_SPOTS = [
  { id: 'heron:morfanlage', u: 0.6905, v: 0.5210, ph: 0.0, loc: 'Morfanlage / Sulzergut' },
  { id: 'heron:sulzergut', u: 0.3340, v: 0.7950, ph: 2.1, loc: 'Sulzergut Reed Shallows' },
  { id: 'heron:horn', u: 0.8540, v: 0.3480, ph: 4.3, loc: 'Mönchhof / Horn Shore' },
];

// Fish Jumps (Egli / Felchen) in Lake Zurich open water
const FISH_JUMP_ZONES = [
  { id: 'fish:bendlikon', u: 0.6250, v: 0.6050, period: 13.5, off: 1.2 },
  { id: 'fish:seebad', u: 0.4650, v: 0.7420, period: 16.0, off: 5.8 },
  { id: 'fish:morfanlage', u: 0.7150, v: 0.5050, period: 14.5, off: 9.4 },
  { id: 'fish:sulzergut', u: 0.3560, v: 0.8090, period: 17.5, off: 3.1 },
];

const COW_OFFSETS = [
  [0.0094, -0.0233],
  [0.0119, -0.0273],
  [0.0154, -0.0238],
  [0.0189, -0.0263],
  [0.0219, -0.0218],
];

const COW_COATS = [
  ['#8c6d53', '#5c4636'], // classic Swiss Braunvieh warm cocoa-brown
  ['#9b8e7e', '#695f54'], // silvery-taupe Braunvieh / Grauvieh
  ['#785e49', '#4c3b2d'], // rich chestnut Braunvieh
  ['#a89c8e', '#756c61'], // pale alpine Braunvieh
  ['#6a5648', '#42362d'], // dark chocolate-brown Braunvieh
];

const RED_KITES = [
  { id: 'kite:ridge_east', cu: 0.655, cv: 0.285, ru: 0.024, rv: 0.014, spd: 0.16, ph: 0.2 },
  { id: 'kite:ridge_west', cu: 0.315, cv: 0.305, ru: 0.022, rv: 0.013, spd: 0.14, ph: 3.6 },
];

// Common Buzzards (Mäusebussard) soaring on ridge thermals
const BUZZARDS = [
  { id: 'buzzard:stockengut', cu: 0.525, cv: 0.205, ru: 0.020, rv: 0.012, spd: 0.125, ph: 1.4 },
  { id: 'buzzard:nidelbad', cu: 0.210, cv: 0.330, ru: 0.019, rv: 0.011, spd: 0.135, ph: 4.5 },
];

// Calibrated realistic foraging barn swallow speed (~11 m/s)
const SWALLOW_LOOPS = [
  { id: 'swallow:meadow_1', cu: 0.528, cv: 0.215, ru: 0.014, rv: 0.009, spd: 0.24, ph: 0.4 },
  { id: 'swallow:meadow_2', cu: 0.534, cv: 0.222, ru: 0.012, rv: 0.008, spd: 0.26, ph: 2.3 },
  { id: 'swallow:shore_1', cu: 0.585, cv: 0.562, ru: 0.015, rv: 0.008, spd: 0.24, ph: 1.1 },
  { id: 'swallow:shore_2', cu: 0.452, cv: 0.695, ru: 0.013, rv: 0.009, spd: 0.22, ph: 4.0 },
];

// Common Swifts (Mauersegler) — fast crescent-winged summer roof-level screaming parties
const SWIFT_PARTIES = [
  { id: 'swift:kirche', cu: 0.295, cv: 0.320, ru: 0.016, rv: 0.010, spd: 0.42, ph: 0.0, count: 4 },
  { id: 'swift:bahnhof', cu: 0.558, cv: 0.498, ru: 0.018, rv: 0.011, spd: 0.45, ph: 1.7, count: 4 },
  { id: 'swift:gemeindehaus', cu: 0.560, cv: 0.372, ru: 0.015, rv: 0.009, spd: 0.40, ph: 3.3, count: 3 },
];

// Autumn Starling Murmuration (Starenschwarm) over lakeside reeds & vineyards
const MURMURATION_CENTERS = [
  { id: 'murmuration:morfanlage', cu: 0.675, cv: 0.485, ru: 0.022, rv: 0.013, ph: 0.0 },
  { id: 'murmuration:schlimberg', cu: 0.445, cv: 0.430, ru: 0.020, rv: 0.012, ph: 2.6 },
];
const MURMURATION_BIRDS = 40;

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

  // Pre-allocated starling murmuration per-bird offsets (2 flocks x 40 birds)
  const totalMurm = MURMURATION_CENTERS.length * MURMURATION_BIRDS;
  const murmPhase = new Float32Array(totalMurm);
  const murmSpreadU = new Float32Array(totalMurm);
  const murmSpreadV = new Float32Array(totalMurm);
  const murmLag = new Float32Array(totalMurm);
  for (let i = 0; i < totalMurm; i++) {
    murmPhase[i] = rng.range(0, Math.PI * 2);
    murmSpreadU[i] = rng.range(-0.0075, 0.0075);
    murmSpreadV[i] = rng.range(-0.0048, 0.0048);
    murmLag[i] = rng.range(0.0, 0.85);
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
    murmPhase, murmSpreadU, murmSpreadV, murmLag,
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

function drawWaterfowlWake(ctx, sx, sy, vx, vy, px, isNight, scaleMul = 1.0, snap = false) {
  const vm = Math.hypot(vx, vy);
  const inv = vm > 1e-4 ? (1 / vm) : 1;
  const tx = vm > 1e-4 ? vx * inv : 1;
  const ty = vm > 1e-4 ? vy * inv : 0;
  const nx = -ty;
  const ny = tx;
  const spdAlpha = Math.max(0.45, Math.min(1.0, vm / 110));
  const baseAlpha = (isNight ? 0.28 : 0.50) * spdAlpha;
  const rgb = isNight ? '130, 174, 218' : '232, 248, 255';
  const pxAt = (anchor, off) => (snap ? Math.round(anchor + off) : (anchor + Math.round(off)));

  ctx.fillStyle = `rgba(${rgb}, ${(baseAlpha * 0.85).toFixed(3)})`;
  const tailSz = Math.max(1, Math.round(1.1 * px * scaleMul));
  ctx.fillRect(
    pxAt(sx, -tx * 1.9 * px * scaleMul),
    pxAt(sy, -ty * 1.9 * px * scaleMul),
    tailSz,
    Math.max(1, Math.round(0.75 * px * scaleMul)),
  );

  for (let k = 1; k <= 3; k++) {
    const fade = 1.0 - (k - 1) * 0.28;
    ctx.fillStyle = `rgba(${rgb}, ${(baseAlpha * fade).toFixed(3)})`;
    const back = (2.0 + k * 1.65) * px * scaleMul;
    const spread = (0.65 + k * 1.05) * px * scaleMul;
    const szW = Math.max(1, Math.round((1.45 - k * 0.22) * px * scaleMul));
    const szH = Math.max(1, Math.round(0.8 * px * scaleMul));
    ctx.fillRect(pxAt(sx, -tx * back + nx * spread), pxAt(sy, -ty * back + ny * spread), szW, szH);
    ctx.fillRect(pxAt(sx, -tx * back - nx * spread), pxAt(sy, -ty * back - ny * spread), szW, szH);
  }
}

export function createWildlifePlugin() {
  let counts = {
    swans: 0,
    ducks: 0,
    ducklings: 0,
    tuftedDucks: 0,
    grebes: 0,
    coots: 0,
    cormorants: 0,
    fishJumps: 0,
    gulls: 0,
    boatGulls: 0,
    redKites: 0,
    buzzards: 0,
    winterCrows: 0,
    herons: 0,
    swallows: 0,
    swifts: 0,
    murmuration: 0,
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
    ducklings: 0,
    tuftedDucks: 0,
    grebes: 0,
    coots: 0,
    cormorants: 0,
    fishJumps: 0,
    boatGulls: 0,
    buzzards: 0,
    winterCrows: 0,
    swifts: 0,
    murmuration: 0,
    birdFlocks: 0,
    autumnLeaves: 0,
    springBlossoms: 0,
    fireflies: 0,
    season: 'summer',
  };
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
  let lastBoatGullPos = null;
  let cachedInspectables = [];

  return {
    id: 'wildlife',
    name: 'Swiss & Lake Zurich Wildlife',
    category: 'nature',
    layers: ['water', 'ground_y', 'air'],
    priority: 25,
    enabledByDefault: true,

    init() {
      for (const k of Object.keys(counts)) counts[k] = 0;
      for (const k of Object.keys(natureTelemetry)) {
        natureTelemetry[k] = (k === 'season') ? 'summer' : 0;
      }
      lastBoatGullPos = null;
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
      const heavyWeather = isHeavyWeather(condition, weather);
      const isDry = condition !== 'rain' && condition !== 'snow';
      const wind = ctx.wind || { dx: 0.72, dy: -0.28 };
      const windSpeedKmh = (weather && Number.isFinite(weather.windSpeedKmh)) ? weather.windSpeedKmh : 8;
      const isJunePeak = (clock && clock.month === 6) || (season === 'summer');

      const drawables = [];
      const inspectables = [];
      for (const k of Object.keys(counts)) counts[k] = 0;
      lastBoatGullPos = null;

      const activeVessels = (ctx.shared && ctx.shared.vesselSim && typeof ctx.shared.vesselSim.getVessels === 'function')
        ? ctx.shared.vesselSim.getVessels()
        : [];

      // 1. WATER: Mute Swans (Höckerschwan) + May–Jul trailing cygnet families + curved S-neck & water reflection
      const isCygnetSeason = !isNight && (
        season === 'spring'
        || season === 'summer'
        || (clock && Number.isFinite(clock.month) && clock.month >= 5 && clock.month <= 7)
      );
      const showCygnets = isCygnetSeason && season !== 'winter';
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

        const dipCycle = wrapPos(tSec * 0.12 + i * 0.37, 1);
        const isDipping = !isNight && dipCycle < 0.14;
        const activeCygnets = showCygnets ? sw.cygnets : 0;

        inspectables.push({
          kind: 'wildlife',
          id: sw.id,
          wx,
          wy,
          radiusCss: 10,
          title: activeCygnets > 0 ? 'Höckerschwan Family · Lake Zurich' : 'Höckerschwan (Mute Swan)',
          sub: isDipping ? 'Foraging along Lake Zurich shallows' : (activeCygnets > 0 ? `Gliding with ${activeCygnets} fluffy cygnet${activeCygnets > 1 ? 's' : ''}` : 'Gliding gracefully on Lake Zurich'),
          specs: [
            ['Species', 'Cygnus olor (Höckerschwan)'],
            ['Behavior', isDipping ? 'Foraging Head-Dip' : 'Cruising'],
            ['Brood', activeCygnets > 0 ? `${activeCygnets} Cygnet${activeCygnets > 1 ? 's' : ''}` : 'Adult'],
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

            const snap = !!(clock && clock.clockMode === 'deterministic');
            drawWaterfowlWake(targetCtx, sx, sy, vx, vy, px, isNight, 1.0, snap);
            if (isDipping) {
              drawWaterRipples(targetCtx, sx + dir * 1.8 * px, sy + 0.4 * px, px * 0.55, dipCycle / 0.14, {
                count: 2, speed: 1.0, minR: 1.0, maxR: 3.8, isNight, isSunset, alpha: 0.52,
              });
            }

            // Soft water reflection underneath swan
            const pxAt = (anchor, off) => (snap ? Math.round(anchor + off) : (anchor + Math.round(off)));
            targetCtx.fillStyle = isNight ? 'rgba(130, 168, 212, 0.18)' : (isSunset ? 'rgba(255, 224, 192, 0.22)' : 'rgba(235, 248, 255, 0.24)');
            targetCtx.fillRect(pxAt(sx, -1.5 * px), pxAt(sy, 0.9 * px), Math.max(2, Math.round(3.0 * px)), Math.max(1, Math.round(0.95 * px)));

            // Swan body, graceful curved S-neck & orange bill with black knob
            const swanCol = isNight ? '#b8c8dc' : (isSunset ? '#fff0de' : '#ffffff');
            targetCtx.fillStyle = swanCol;
            targetCtx.fillRect(pxAt(sx, -1.6 * px), pxAt(sy, -0.6 * px), Math.max(2, Math.round(3.2 * px)), Math.max(1.5, Math.round(1.55 * px)));
            // Raised wing-feather arch on back
            targetCtx.fillStyle = isNight ? '#d0dceb' : '#f8fafc';
            targetCtx.fillRect(pxAt(sx, -1.1 * px), pxAt(sy, -1.15 * px), Math.max(2, Math.round(2.1 * px)), Math.max(1, Math.round(0.75 * px)));
            if (isDipping) {
              targetCtx.fillStyle = swanCol;
              targetCtx.fillRect(pxAt(sx, dir * 1.3 * px), pxAt(sy, -0.5 * px), Math.max(1, Math.round(1.0 * px)), Math.max(1, Math.round(1.3 * px)));
            } else {
              // Stepped S-curve neck (lower base -> curved mid-neck -> arched crown)
              targetCtx.fillStyle = swanCol;
              targetCtx.fillRect(pxAt(sx, dir * 1.15 * px), pxAt(sy, -1.35 * px), Math.max(1, Math.round(0.95 * px)), Math.max(1, Math.round(1.0 * px)));
              targetCtx.fillRect(pxAt(sx, dir * 0.85 * px), pxAt(sy, -2.15 * px), Math.max(1, Math.round(0.95 * px)), Math.max(1, Math.round(0.95 * px)));
              targetCtx.fillRect(pxAt(sx, dir * 1.35 * px), pxAt(sy, -2.55 * px), Math.max(1, Math.round(1.05 * px)), Math.max(1, Math.round(0.85 * px)));
              // Black lore knob + vivid orange bill
              targetCtx.fillStyle = '#1e293b';
              targetCtx.fillRect(pxAt(sx, dir * 2.05 * px), pxAt(sy, -2.35 * px), Math.max(1, Math.round(0.55 * px)), Math.max(1, Math.round(0.55 * px)));
              targetCtx.fillStyle = '#f97316';
              targetCtx.fillRect(pxAt(sx, dir * 2.35 * px), pxAt(sy, -2.2 * px), Math.max(1, Math.round(0.85 * px)), Math.max(1, Math.round(0.65 * px)));
            }

            if (activeCygnets > 0) {
              const cygScale = season === 'summer' ? 1.05 : 0.92;
              for (let c = 1; c <= activeCygnets; c++) {
                const cAng = ang - c * 0.175;
                const cu = sw.cu + Math.cos(cAng) * sw.ru;
                const cv = sw.cv + Math.sin(cAng) * sw.rv;
                if (!isWater(cu, cv)) continue;
                const cx = ctx.toX(cu);
                const cy = ctx.toY(cv);
                if (!ctx.inView(cx, cy, 18)) continue;
                // Tiny cygnet wake glint
                targetCtx.fillStyle = 'rgba(232, 248, 255, 0.36)';
                targetCtx.fillRect(pxAt(cx, -dir * 1.0 * px), pxAt(cy, 0.35 * px), Math.max(1, Math.round(0.9 * px)), 1);
                // Fuzzy grey cygnet body & head
                targetCtx.fillStyle = isSunset ? '#dfd4c4' : '#d6d3cd';
                targetCtx.fillRect(pxAt(cx, -0.85 * px * cygScale), pxAt(cy, -0.45 * px * cygScale), Math.max(1, Math.round(1.7 * px * cygScale)), Math.max(1, Math.round(1.05 * px * cygScale)));
                targetCtx.fillStyle = '#9ca3af';
                targetCtx.fillRect(pxAt(cx, dir * 0.5 * px * cygScale), pxAt(cy, -1.05 * px * cygScale), Math.max(1, Math.round(0.7 * px)), Math.max(1, Math.round(0.75 * px)));
              }
            }
          },
        });
      }

      // 2. WATER: Mallard Duck Pairs (Stockente) + Spring Golden Ducklings + Tip-up Dabbling
      const showDucklings = !isNight && (season === 'spring' || (season === 'summer' && clock && clock.month === 6));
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
            const hasBrood = mate === 1 && showDucklings && dp.ducklings > 0;
            if (hasBrood) counts.ducklings += dp.ducklings;

            const wx = du * worldW;
            const wy = dv * worldH;
            const vx = -Math.sin(ang) * dp.ru * worldW;
            const vy = Math.cos(ang) * dp.rv * worldH;
            const diveCycle = wrapPos(tSec * 0.15 + di * 0.31 + mate * 0.52, 1);
            const isTipUp = !hasBrood && diveCycle < 0.15;

            if (mate === 0) {
              inspectables.push({
                kind: 'wildlife',
                id: dp.id,
                wx,
                wy,
                radiusCss: 9,
                title: (showDucklings && dp.ducklings > 0) ? 'Stockente Family (Mallards & Ducklings)' : 'Stockente Pair (Mallard Ducks)',
                sub: (showDucklings && dp.ducklings > 0)
                  ? `Hen leading ${dp.ducklings} downy spring ducklings on Lake Zurich`
                  : (isTipUp ? 'Dabbling & tipping up in shallow water' : 'Swimming together along Kilchberg shore'),
                specs: [
                  ['Species', 'Anas platyrhynchos (Stockente)'],
                  ['Group', (showDucklings && dp.ducklings > 0) ? `Pair + ${dp.ducklings} Ducklings` : 'Bonded Pair'],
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
                if (!ctx.inView(dx, dy, 22)) return;
                const dir = vx >= 0 ? 1 : -1;
                const px = Math.max(0.9, 1.0 * s);
                const snap = !!(clock && clock.clockMode === 'deterministic');
                const pxAt = (anchor, off) => (snap ? Math.round(anchor + off) : (anchor + Math.round(off)));

                if (isTipUp) {
                  drawWaterRipples(targetCtx, dx, dy, px * 0.5, diveCycle / 0.15, {
                    count: 2, speed: 1.0, minR: 0.9, maxR: 3.4, isNight: false, isSunset, alpha: 0.56,
                  });
                  targetCtx.fillStyle = mate === 0 ? '#e7e5e4' : '#8c6a4a';
                  targetCtx.fillRect(pxAt(dx, -0.8 * px), pxAt(dy, -1.3 * px), Math.max(1, Math.round(1.6 * px)), Math.max(1, Math.round(1.4 * px)));
                  return;
                }

                drawWaterfowlWake(targetCtx, dx, dy, vx, vy, px, false, 0.78, snap);
                if (mate === 0) {
                  targetCtx.fillStyle = shadeHex('#78716c', 1.0, mode);
                  targetCtx.fillRect(pxAt(dx, -1.2 * px), pxAt(dy, -0.5 * px), Math.max(2, Math.round(2.5 * px)), Math.max(1.2, Math.round(1.3 * px)));
                  targetCtx.fillStyle = '#f8fafc';
                  targetCtx.fillRect(pxAt(dx, dir * 0.8 * px), pxAt(dy, -1.0 * px), Math.max(1, Math.round(0.9 * px)), Math.max(1, Math.round(0.6 * px)));
                  targetCtx.fillStyle = '#15803d';
                  targetCtx.fillRect(pxAt(dx, dir * 0.9 * px), pxAt(dy, -1.8 * px), Math.max(1, Math.round(1.0 * px)), Math.max(1, Math.round(1.0 * px)));
                } else {
                  targetCtx.fillStyle = shadeHex('#8c6a4a', 1.0, mode);
                  targetCtx.fillRect(pxAt(dx, -1.1 * px), pxAt(dy, -0.5 * px), Math.max(2, Math.round(2.3 * px)), Math.max(1.2, Math.round(1.2 * px)));
                  targetCtx.fillStyle = shadeHex('#6f5238', 1.0, mode);
                  targetCtx.fillRect(pxAt(dx, dir * 0.8 * px), pxAt(dy, -1.5 * px), Math.max(1, Math.round(0.9 * px)), Math.max(1, Math.round(0.9 * px)));
                }

                // Trailing spring ducklings in single-file behind hen
                if (hasBrood) {
                  for (let k = 1; k <= dp.ducklings; k++) {
                    const kAng = ang - k * 0.145;
                    const ku = dp.cu + Math.cos(kAng) * dp.ru;
                    const kv = dp.cv + Math.sin(kAng) * dp.rv;
                    if (!isWater(ku, kv)) continue;
                    const kx = ctx.toX(ku);
                    const ky = ctx.toY(kv);
                    if (!ctx.inView(kx, ky, 14)) continue;
                    const bob = Math.sin(tSec * 5.0 + k * 1.4) * 0.35 * px;
                    // Tiny pale wake pixel
                    targetCtx.fillStyle = 'rgba(232, 248, 255, 0.42)';
                    targetCtx.fillRect(pxAt(kx, -dir * 1.0 * px), pxAt(ky, 0.3 * px), Math.max(1, Math.round(0.9 * px)), 1);
                    // Golden downy body + dark olive crown
                    targetCtx.fillStyle = isSunset ? '#f5c249' : '#facc15';
                    targetCtx.fillRect(pxAt(kx, -0.6 * px), pxAt(ky, -0.5 * px + bob), Math.max(1, Math.round(1.25 * px)), Math.max(1, Math.round(0.9 * px)));
                    targetCtx.fillStyle = '#713f12';
                    targetCtx.fillRect(pxAt(kx, dir * 0.2 * px), pxAt(ky, -0.9 * px + bob), Math.max(1, Math.round(0.65 * px)), Math.max(1, Math.round(0.55 * px)));
                  }
                }
              },
            });
          }
        }
      }

      // 3. WATER: Great Crested Grebes (Haubentaucher) — spring–autumn diving, underwater transit & resurfacing splash
      if (!isNight && season !== 'winter') {
        const isBreedingPlumage = season === 'spring' || season === 'summer';
        for (let gi = 0; gi < GREBE_LOOPS.length; gi++) {
          const gr = GREBE_LOOPS[gi];
          const ang = tSec * gr.spd + gr.ph;
          const rawGu = gr.cu + Math.cos(ang) * gr.ru;
          const rawGv = gr.cv + Math.sin(ang) * gr.rv;
          const adjG = avoidVesselsUV(rawGu, rawGv, activeVessels, isWater);
          let gu = adjG.u;
          let gv = adjG.v;
          if (!isWater(gu, gv)) {
            if (isWater(gr.cu, gr.cv)) {
              gu = gr.cu;
              gv = gr.cv;
            } else {
              continue;
            }
          }

          const cycleT = wrapPos(tSec + gr.diveOff, gr.divePeriod);
          const diveFrac = cycleT / gr.divePeriod;
          // 0.00–0.62 cruising, 0.62–0.68 diving splash, 0.68–0.94 submerged underwater, 0.94–1.00 resurfacing splash
          const isDiving = diveFrac >= 0.62 && diveFrac < 0.68;
          const isSubmerged = diveFrac >= 0.68 && diveFrac < 0.94;
          const isSurfacing = diveFrac >= 0.94;

          counts.grebes++;
          const wx = gu * worldW;
          const wy = gv * worldH;
          const vx = -Math.sin(ang) * gr.ru * worldW;
          const vy = Math.cos(ang) * gr.rv * worldH;

          inspectables.push({
            kind: 'wildlife',
            id: gr.id,
            wx,
            wy,
            radiusCss: 10,
            title: 'Haubentaucher (Great Crested Grebe)',
            sub: isSubmerged
              ? 'Diving underwater for Lake Zurich perch'
              : (isDiving || isSurfacing ? 'Diving splash on Lake Zurich' : 'Cruising with slender neck & dark crest'),
            specs: [
              ['Species', 'Podiceps cristatus (Haubentaucher)'],
              ['Behavior', isSubmerged ? 'Underwater Dive' : (isDiving ? 'Plunge Dive' : 'Surface Patrol')],
              ['Plumage', isBreedingPlumage ? 'Breeding Rufous Ruff' : 'Winter Silvery-White'],
              ['Habitat', 'Lake Zurich Open Water'],
            ],
          });

          drawables.push({
            layer: 'water',
            sortY: wy,
            draw(targetCtx) {
              const gx = ctx.toX(gu);
              const gy = ctx.toY(gv);
              if (!ctx.inView(gx, gy, 24)) return;
              const dir = vx >= 0 ? 1 : -1;
              const px = Math.max(0.95, 1.08 * s);
              const snap = !!(clock && clock.clockMode === 'deterministic');
              const pxAt = (anchor, off) => (snap ? Math.round(anchor + off) : (anchor + Math.round(off)));

              if (isSubmerged) {
                // Faint underwater shadow bubble trail
                const subP = (diveFrac - 0.68) / 0.26;
                targetCtx.fillStyle = 'rgba(200, 238, 255, 0.26)';
                targetCtx.fillRect(pxAt(gx, -dir * 1.5 * px), pxAt(gy, 0), Math.max(1, Math.round(1.1 * px)), 1);
                if (subP < 0.2) {
                  drawWaterRipples(targetCtx, gx - dir * 2.5 * px, gy, px * 0.55, subP / 0.2, {
                    count: 2, speed: 1.0, minR: 1.2, maxR: 4.5, isNight: false, isSunset, alpha: 0.45,
                  });
                }
                return;
              }

              if (isDiving || isSurfacing) {
                const splashP = isDiving ? (diveFrac - 0.62) / 0.06 : (diveFrac - 0.94) / 0.06;
                drawWaterRipples(targetCtx, gx, gy, px * 0.6, splashP, {
                  count: 3, speed: 1.0, minR: 0.9, maxR: 4.6, isNight: false, isSunset, alpha: 0.68,
                });
                // White splash droplets
                targetCtx.fillStyle = '#e0f2fe';
                targetCtx.fillRect(pxAt(gx, -1.2 * px), pxAt(gy, -1.8 * px * (1 - splashP)), Math.max(1, Math.round(0.9 * px)), Math.max(1, Math.round(0.9 * px)));
                targetCtx.fillRect(pxAt(gx, 0.8 * px), pxAt(gy, -1.4 * px * (1 - splashP)), Math.max(1, Math.round(0.8 * px)), Math.max(1, Math.round(0.8 * px)));
                if (isDiving) return;
              }

              drawWaterfowlWake(targetCtx, gx, gy, vx, vy, px, false, 0.85, snap);
              // Low sleek grey-brown back & silvery flanks
              targetCtx.fillStyle = shadeHex('#57534e', 1.0, mode);
              targetCtx.fillRect(pxAt(gx, -1.5 * px), pxAt(gy, -0.55 * px), Math.max(2, Math.round(3.0 * px)), Math.max(1, Math.round(1.1 * px)));
              targetCtx.fillStyle = '#f1f5f9';
              targetCtx.fillRect(pxAt(gx, -0.8 * px), pxAt(gy, 0.1 * px), Math.max(1, Math.round(2.0 * px)), Math.max(1, Math.round(0.55 * px)));
              // Long slender white neck
              targetCtx.fillStyle = '#f8fafc';
              targetCtx.fillRect(pxAt(gx, dir * 1.0 * px), pxAt(gy, -2.3 * px), Math.max(1, Math.round(0.75 * px)), Math.max(2, Math.round(2.0 * px)));
              // Breeding rufous cheek ruff + dark ear tufts
              if (isBreedingPlumage) {
                targetCtx.fillStyle = '#b45309';
                targetCtx.fillRect(pxAt(gx, dir * 0.8 * px), pxAt(gy, -2.4 * px), Math.max(1, Math.round(1.0 * px)), Math.max(1, Math.round(0.8 * px)));
              }
              targetCtx.fillStyle = '#1c1917';
              targetCtx.fillRect(pxAt(gx, dir * 0.9 * px), pxAt(gy, -2.9 * px), Math.max(1, Math.round(0.95 * px)), Math.max(1, Math.round(0.65 * px)));
              // Dagger bill
              targetCtx.fillStyle = '#fca5a5';
              targetCtx.fillRect(pxAt(gx, dir * 1.8 * px), pxAt(gy, -2.3 * px), Math.max(1, Math.round(1.1 * px)), Math.max(1, Math.round(0.45 * px)));
            },
          });
        }
      }

      // 3b. WATER (WINTER): Lake Zurich Tufted Ducks (Reiherenten — crisp black-and-white plumage huddled near piers & reeds)
      if (!isNight && season === 'winter') {
        for (let ti = 0; ti < TUFTED_DUCK_RAFTS.length; ti++) {
          const raft = TUFTED_DUCK_RAFTS[ti];
          for (let b = 0; b < raft.count; b++) {
            const ang = tSec * raft.spd + raft.ph + b * 1.45;
            const spreadR = 0.45 + (b % 3) * 0.28;
            const rawTu = raft.cu + Math.cos(ang) * raft.ru * spreadR;
            const rawTv = raft.cv + Math.sin(ang) * raft.rv * spreadR;
            const adjT = avoidVesselsUV(rawTu, rawTv, activeVessels, isWater);
            let tu = adjT.u;
            let tv = adjT.v;
            if (!isWater(tu, tv)) {
              if (isWater(raft.cu, raft.cv)) {
                tu = raft.cu;
                tv = raft.cv;
              } else {
                continue;
              }
            }
            counts.tuftedDucks++;
            const wx = tu * worldW;
            const wy = tv * worldH;
            const vx = -Math.sin(ang) * raft.ru * worldW;
            const vy = Math.cos(ang) * raft.rv * worldH;
            const isDrake = (b % 3) !== 2;

            if (b === 0) {
              inspectables.push({
                kind: 'wildlife',
                id: raft.id,
                wx,
                wy,
                radiusCss: 10,
                title: `Reiherenten (Tufted Ducks) · ${raft.loc}`,
                sub: `Wintering raft of ${raft.count} black-and-white diving ducks sheltered near Kilchberg shore`,
                specs: [
                  ['Species', 'Aythya fuligula (Reiherente)'],
                  ['Season', 'Lake Zurich Winter Visitor'],
                  ['Plumage', 'Jet-Black Back & Bright White Flanks'],
                  ['Location', raft.loc],
                ],
              });
            }

            drawables.push({
              layer: 'water',
              sortY: wy,
              draw(targetCtx) {
                const tx = ctx.toX(tu);
                const ty = ctx.toY(tv);
                if (!ctx.inView(tx, ty, 18)) return;
                const dir = vx >= 0 ? 1 : -1;
                const px = Math.max(0.9, 1.0 * s);

                drawWaterfowlWake(targetCtx, tx, ty, vx, vy, px, false, 0.66);
                // Glossy black back & head (drake) or rich dark-chocolate (hen)
                targetCtx.fillStyle = isDrake ? '#111827' : '#3f2e24';
                targetCtx.fillRect(Math.round(tx - 1.2 * px), Math.round(ty - 0.6 * px), Math.max(2, Math.round(2.4 * px)), Math.max(1, Math.round(1.25 * px)));
                // Unmistakable bright white flank patch on drake (pale buff on hen)
                targetCtx.fillStyle = isDrake ? '#f8fafc' : '#cbd5e1';
                targetCtx.fillRect(Math.round(tx - 0.65 * px), Math.round(ty - 0.1 * px), Math.max(1, Math.round(1.5 * px)), Math.max(1, Math.round(0.7 * px)));
                // Rounded head + trailing tuft + golden eye glint
                targetCtx.fillStyle = isDrake ? '#0f172a' : '#3f2e24';
                targetCtx.fillRect(Math.round(tx + dir * 0.75 * px), Math.round(ty - 1.45 * px), Math.max(1, Math.round(0.95 * px)), Math.max(1, Math.round(0.95 * px)));
                if (isDrake && s >= 0.75) {
                  targetCtx.fillStyle = '#facc15';
                  targetCtx.fillRect(Math.round(tx + dir * 1.15 * px), Math.round(ty - 1.2 * px), 1, 1);
                }
              },
            });
          }
        }
      }

      // 4. WATER: Eurasian Coots (Blässhuhn) — charcoal body + crisp white frontal shield
      if (!isNight) {
        for (let ci = 0; ci < COOT_SPOTS.length; ci++) {
          const co = COOT_SPOTS[ci];
          if (co.winterOnly && season !== 'winter') continue;
          const ang = tSec * co.spd + co.ph;
          const rawCu = co.cu + Math.cos(ang) * co.ru;
          const rawCv = co.cv + Math.sin(ang) * co.rv;
          const adjC = avoidVesselsUV(rawCu, rawCv, activeVessels, isWater);
          let cu = adjC.u;
          let cv = adjC.v;
          if (!isWater(cu, cv)) {
            if (isWater(co.cu, co.cv)) {
              cu = co.cu;
              cv = co.cv;
            } else {
              continue;
            }
          }
          counts.coots++;
          const wx = cu * worldW;
          const wy = cv * worldH;
          const vx = -Math.sin(ang) * co.ru * worldW;
          const vy = Math.cos(ang) * co.rv * worldH;

          inspectables.push({
            kind: 'wildlife',
            id: co.id,
            wx,
            wy,
            radiusCss: 9,
            title: 'Blässhuhn (Eurasian Coot)',
            sub: season === 'winter' ? 'Wintering coot raft along Lake Zurich shore' : 'Bobbing head while foraging near Kilchberg reeds',
            specs: [
              ['Species', 'Fulica atra (Blässhuhn)'],
              ['Field Mark', 'Crisp White Frontal Shield'],
              ['Behavior', 'Rhythmic Head-Bobbing Swim'],
              ['Habitat', 'Lake Zurich Shallows'],
            ],
          });

          drawables.push({
            layer: 'water',
            sortY: wy,
            draw(targetCtx) {
              const cx = ctx.toX(cu);
              const cy = ctx.toY(cv);
              if (!ctx.inView(cx, cy, 18)) return;
              const dir = vx >= 0 ? 1 : -1;
              const px = Math.max(0.9, 1.0 * s);
              const headBob = Math.sin(tSec * 6.5 + ci * 1.7) * 0.45 * px;
              const snap = !!(clock && clock.clockMode === 'deterministic');
              const pxAt = (anchor, off) => (snap ? Math.round(anchor + off) : (anchor + Math.round(off)));

              drawWaterfowlWake(targetCtx, cx, cy, vx, vy, px, false, 0.72, snap);
              // Plump charcoal-black body
              targetCtx.fillStyle = '#1e293b';
              targetCtx.fillRect(pxAt(cx, -1.15 * px), pxAt(cy, -0.65 * px), Math.max(2, Math.round(2.3 * px)), Math.max(1, Math.round(1.3 * px)));
              // Head bobbing forward
              targetCtx.fillStyle = '#0f172a';
              targetCtx.fillRect(pxAt(cx, dir * 0.75 * px + headBob * dir), pxAt(cy, -1.35 * px), Math.max(1, Math.round(0.95 * px)), Math.max(1, Math.round(0.95 * px)));
              // Unmistakable bright white frontal shield & bill
              targetCtx.fillStyle = '#ffffff';
              targetCtx.fillRect(pxAt(cx, dir * 1.45 * px + headBob * dir), pxAt(cy, -1.25 * px), Math.max(1, Math.round(0.8 * px)), Math.max(1, Math.round(0.75 * px)));
            },
          });
        }
      }

      // 5. WATER: Great Cormorants (Kormoran) on Lake Zurich Navigation Buoys & Pilings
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
            const px = Math.max(0.9, 1.05 * s);
            const bob = cb.kind === 'buoy' ? Math.sin(tSec * 1.8 + cb.ph) * 0.45 * px : 0;

            // Gentle ripple around buoy/piling
            drawWaterRipples(targetCtx, bx, by + 0.5 * px, px * 0.45, tSec * 0.45 + cb.ph, {
              count: 1, speed: 0.4, minR: 1.0, maxR: 3.0, isNight, isSunset, alpha: 0.34,
            });

            if (cb.kind === 'buoy') {
              // Swiss Lake Zurich yellow navigation buoy
              targetCtx.fillStyle = shadeHex('#eab308', 1.0, mode);
              targetCtx.fillRect(Math.round(bx - 1.1 * px), Math.round(by - 1.4 * px + bob), Math.max(2, Math.round(2.2 * px)), Math.max(2, Math.round(2.1 * px)));
              targetCtx.fillStyle = '#1e293b';
              targetCtx.fillRect(Math.round(bx - 1.1 * px), Math.round(by + 0.2 * px + bob), Math.max(2, Math.round(2.2 * px)), Math.max(1, Math.round(0.6 * px)));
            } else {
              // Weathered wooden lake piling
              targetCtx.fillStyle = shadeHex('#6b4f3a', 1.0, mode);
              targetCtx.fillRect(Math.round(bx - 0.75 * px), Math.round(by - 2.6 * px), Math.max(1, Math.round(1.5 * px)), Math.max(2, Math.round(3.3 * px)));
              targetCtx.fillStyle = shadeHex('#8c6d54', 1.0, mode);
              targetCtx.fillRect(Math.round(bx - 0.75 * px), Math.round(by - 2.8 * px), Math.max(1, Math.round(1.5 * px)), Math.max(1, Math.round(0.6 * px)));
            }

            if (perched) {
              const topY = by + (cb.kind === 'buoy' ? -1.5 * px + bob : -2.8 * px);
              // Upright dark bronze-black cormorant body
              targetCtx.fillStyle = '#18181b';
              targetCtx.fillRect(Math.round(bx - 0.85 * px), Math.round(topY - 2.5 * px), Math.max(1, Math.round(1.7 * px)), Math.max(2, Math.round(2.6 * px)));
              // Hooked neck & pale chin
              targetCtx.fillRect(Math.round(bx - 0.4 * px), Math.round(topY - 3.7 * px), Math.max(1, Math.round(0.85 * px)), Math.max(1, Math.round(1.3 * px)));
              targetCtx.fillStyle = '#e7e5e4';
              targetCtx.fillRect(Math.round(bx + 0.15 * px), Math.round(topY - 3.5 * px), Math.max(1, Math.round(0.55 * px)), Math.max(1, Math.round(0.5 * px)));
              targetCtx.fillStyle = '#d97706';
              targetCtx.fillRect(Math.round(bx + 0.55 * px), Math.round(topY - 3.5 * px), Math.max(1, Math.round(0.95 * px)), Math.max(1, Math.round(0.45 * px)));

              // Iconic wide-open wing-drying posture
              if (wingSpread) {
                const flutter = Math.sin(tSec * 2.4 + cb.ph) * 0.25 * px;
                targetCtx.fillStyle = '#27272a';
                targetCtx.fillRect(Math.round(bx - 3.4 * px), Math.round(topY - 2.3 * px + flutter), Math.max(2, Math.round(2.6 * px)), Math.max(1, Math.round(1.5 * px)));
                targetCtx.fillRect(Math.round(bx + 0.8 * px), Math.round(topY - 2.3 * px - flutter), Math.max(2, Math.round(2.6 * px)), Math.max(1, Math.round(1.5 * px)));
              }
            }
          },
        });
      }

      // 6. WATER: Wading Grey Herons (Graureiher) at Morfanlage, Sulzergut & Horn reed edges
      if (!isNight) {
        for (let hi = 0; hi < HERON_SPOTS.length; hi++) {
          const hs = HERON_SPOTS[hi];
          const stalkU = hs.u + Math.sin(tSec * 0.09 + hs.ph) * 0.0012;
          const stalkV = hs.v + Math.cos(tSec * 0.07 + hs.ph) * 0.0008;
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
              const px = Math.max(0.9, 1.05 * s);
              const snap = !!(clock && clock.clockMode === 'deterministic');
              const pxAt = (anchor, off) => (snap ? Math.round(anchor + off) : (anchor + Math.round(off)));

              drawWaterRipples(targetCtx, hx, hy + 0.5 * px, px * 0.5, tSec + hs.ph, {
                count: 1, speed: 0.35, minR: 1.0, maxR: 3.0, isNight: false, isSunset, alpha: 0.40,
              });
              // Soft heron water reflection
              targetCtx.fillStyle = isSunset ? 'rgba(204, 186, 178, 0.20)' : 'rgba(148, 163, 184, 0.22)';
              targetCtx.fillRect(pxAt(hx, -0.9 * px), pxAt(hy, 0.6 * px), Math.max(2, Math.round(2.0 * px)), Math.max(1, Math.round(1.4 * px)));

              targetCtx.fillStyle = '#475569';
              targetCtx.fillRect(pxAt(hx, -0.4 * px), pxAt(hy, -2.0 * px), Math.max(1, Math.round(0.5 * px)), Math.max(2, Math.round(2.3 * px)));
              targetCtx.fillRect(pxAt(hx, 0.4 * px), pxAt(hy, -2.0 * px), Math.max(1, Math.round(0.5 * px)), Math.max(2, Math.round(2.3 * px)));
              targetCtx.fillStyle = shadeHex('#94a3b8', 1.0, mode);
              targetCtx.fillRect(pxAt(hx, -1.4 * px), pxAt(hy, -3.6 * px), Math.max(2, Math.round(2.8 * px)), Math.max(1.5, Math.round(1.8 * px)));
              const neckFwd = striking ? 1.5 * px : 0.6 * px;
              const neckTop = striking ? -3.4 * px : -5.4 * px;
              targetCtx.fillStyle = shadeHex('#e2e8f0', 1.0, mode);
              targetCtx.fillRect(pxAt(hx, neckFwd), pxAt(hy, neckTop), Math.max(1, Math.round(0.9 * px)), Math.max(2, Math.round(2.4 * px)));
              targetCtx.fillStyle = '#1e293b';
              targetCtx.fillRect(pxAt(hx, neckFwd - 0.4 * px), pxAt(hy, neckTop - 0.4 * px), Math.max(1, Math.round(1.0 * px)), Math.max(1, Math.round(0.6 * px)));
              targetCtx.fillStyle = '#eab308';
              targetCtx.fillRect(pxAt(hx, neckFwd + 0.8 * px), pxAt(hy, neckTop + 0.2 * px), Math.max(1, Math.round(1.4 * px)), Math.max(1, Math.round(0.5 * px)));
            },
          });
        }
      }

      // 7. WATER: Fish Jumps (Egli / Felchen) — spring–autumn, dry/cloudy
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
              const px = Math.max(0.9, 1.0 * s);

              if (cyc < 0.85) {
                const p = cyc / 0.85;
                const arcX = fx + (p - 0.5) * 4.4 * px;
                const arcY = fy - Math.sin(p * Math.PI) * 3.8 * px;
                // Entry splash ripple
                drawWaterRipples(targetCtx, fx - 2.0 * px, fy, px * 0.5, p, {
                  count: 2, speed: 1.0, minR: 0.7, maxR: 3.2, isNight: false, isSunset, alpha: 0.52,
                });
                // Silver glinting perch/whitefish body
                targetCtx.fillStyle = isSunset ? '#fde68a' : '#e2e8f0';
                targetCtx.fillRect(Math.round(arcX - 1.1 * px), Math.round(arcY - 0.4 * px), Math.max(2, Math.round(2.2 * px)), Math.max(1, Math.round(0.9 * px)));
                targetCtx.fillStyle = '#94a3b8';
                targetCtx.fillRect(Math.round(arcX - 1.7 * px), Math.round(arcY - 0.5 * px), Math.max(1, Math.round(0.8 * px)), Math.max(1, Math.round(1.0 * px)));
              } else {
                const sp = (cyc - 0.85) / 1.75;
                drawWaterRipples(targetCtx, fx + 2.2 * px, fy, px * 0.6, sp, {
                  count: 3, speed: 1.0, minR: 0.9, maxR: 5.2, isNight: false, isSunset, alpha: 0.62 * (1 - sp * 0.5),
                });
              }
            },
          });
        }
      }

      // 8. GROUND_Y: Stockengut Swiss Brown Cows (Braunvieh) — May–Oct ONLY, strictly indoors in Winter/Snow!
      const snowCov = (weather && Number.isFinite(weather.snowCover)) ? weather.snowCover : 0;
      const seasonMode = (weather && typeof weather.seasonMode === 'string') ? weather.seasonMode : 'auto';
      const autoMonth = (seasonMode === 'auto' && clock && Number.isFinite(clock.month)) ? clock.month : null;
      const inPastureSeason = season !== 'winter'
        && condition !== 'snow'
        && snowCov < 0.15
        && (autoMonth === null || (autoMonth >= 5 && autoMonth <= 10));
      const hasOccFn = !!(depthMgr && typeof depthMgr.isOccUV === 'function');
      if (!isNight && inPastureSeason) {
        const sfVig = vig.stockengut_farm || {};
        const sfBarn = sfVig.barn || [0.51413, 0.20132];
        for (let ci = 0; ci < COW_OFFSETS.length; ci++) {
          const cu = sfBarn[0] + COW_OFFSETS[ci][0];
          const cv = sfBarn[1] + COW_OFFSETS[ci][1];
          if (hasOccFn && depthMgr.isOccUV(cu, cv)) continue;
          const wx = cu * worldW;
          const wy = cv * worldH;
          counts.cattle++;

          inspectables.push({
            kind: 'wildlife',
            id: `cattle:stockengut_${ci}`,
            wx,
            wy,
            radiusCss: 9,
            title: 'Schweizer Braunvieh · Stockengut',
            sub: 'Swiss brown cattle grazing peacefully on Stockengut open pasture (May–Oct)',
            specs: [
              ['Breed', 'Schweizer Braunvieh / Grauvieh'],
              ['Farm', 'Stockengut Kilchberg'],
              ['Season', 'May–October Outdoor Pasture'],
              ['Behavior', 'Peaceful Grazing'],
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

                // 2-tier grounded contact shadow (soft outer penumbra + crisp inner hoof core)
                targetCtx.fillStyle = 'rgba(18, 24, 32, 0.16)';
                targetCtx.fillRect(Math.round(cx - bw * 0.56), Math.round(cy + bh * 0.36), Math.max(3, Math.round(bw * 1.18)), Math.max(1, Math.round(1.05 * s)));
                targetCtx.fillStyle = 'rgba(12, 18, 24, 0.30)';
                targetCtx.fillRect(Math.round(cx - bw * 0.42), Math.round(cy + bh * 0.46), Math.max(2, Math.round(bw * 0.88)), Math.max(1, Math.round(0.65 * s)));

                targetCtx.fillStyle = shadeHex(COW_COATS[ci][1], 1.0, mode);
                targetCtx.fillRect(Math.round(cx - bw * 0.4), Math.round(cy + bh * 0.25), Math.max(1, Math.round(bw * 0.8)), Math.max(1, Math.round(bh * 0.55)));
                targetCtx.fillRect(Math.round(cx - bw * 0.62), Math.round(cy - bh * 0.15 + tailFlick), Math.max(1, Math.round(0.7 * s)), Math.max(1, Math.round(1.2 * s)));
                targetCtx.fillStyle = shadeHex(COW_COATS[ci][0], 1.0, mode);
                targetCtx.fillRect(Math.round(cx - bw * 0.5), Math.round(cy - bh * 0.5), bw, bh);
                // Braunvieh head + pale mealy muzzle + short curved horns
                targetCtx.fillStyle = '#3c342e';
                targetCtx.fillRect(Math.round(cx + bw * 0.45), Math.round(cy - bh * 0.22 + bob), Math.max(1.5, Math.round(1.25 * s)), Math.max(1.5, Math.round(1.25 * s)));
                targetCtx.fillStyle = '#dfd4c4';
                targetCtx.fillRect(Math.round(cx + bw * 0.62), Math.round(cy + bh * 0.12 + bob), Math.max(1, Math.round(0.75 * s)), Math.max(1, Math.round(0.55 * s)));
                targetCtx.fillStyle = '#e8e2d4';
                targetCtx.fillRect(Math.round(cx + bw * 0.5), Math.round(cy - bh * 0.62 + bob), Math.max(1.5, Math.round(1.15 * s)), Math.max(1, Math.round(0.6 * s)));
              },
            });
          }
        }
      }

      // 9. AIR: Gliding Lake Gulls (Lachmöwe) + Dynamic Boat-Following Gulls
      if (!isNight && condition !== 'snow') {
        const gullCol = isSunset ? '#ffe6cf' : '#f4f6fa';
        const tipCol = isSunset ? '#b49284' : '#8a94a6';

        if (animData && animData.ambient && animData.ambient.gulls) {
          const gulls = animData.ambient.gulls;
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

        // Boat-following gulls wheeling behind ZSG steamer & motorboats
        if (activeVessels.length > 0) {
          let bgIdx = 0;
          for (let vi = 0; vi < activeVessels.length && bgIdx < 6; vi++) {
            const ves = activeVessels[vi];
            if (!ves || !ves.visible || !Number.isFinite(ves.u) || !Number.isFinite(ves.v)) continue;
            const followers = (ves.kind === 'zsg_steamer' || ves.id === 'zsg_ms_helvetia') ? 3 : 1;
            const dirX = Number.isFinite(ves.tx) ? ves.tx : 0.7;
            const dirY = Number.isFinite(ves.ty) ? ves.ty : -0.7;
            for (let f = 0; f < followers && bgIdx < 6; f++) {
              const id = bgIdx++;
              const orbitAng = tSec * (0.95 + f * 0.22) + id * 2.1;
              // Trail behind stern and weave laterally across the wake
              const trailDist = 0.005 + f * 0.0032 + Math.sin(orbitAng * 0.7) * 0.002;
              const sideDist = Math.sin(orbitAng) * (0.0045 + f * 0.0018);
              const gu = ves.u - dirX * trailDist - dirY * sideDist;
              const gv = ves.v - dirY * trailDist + dirX * sideDist - 0.0025;
              const gx = gu * worldW;
              const gy = gv * worldH;
              counts.gulls++;
              counts.boatGulls++;
              if (!lastBoatGullPos) lastBoatGullPos = { u: gu, v: gv };

              if (f === 0) {
                inspectables.push({
                  kind: 'wildlife',
                  id: `gull:boat_${vi}`,
                  wx: gx,
                  wy: gy,
                  radiusCss: 11,
                  title: 'Lachmöwen · Following Lake Vessel',
                  sub: 'Wheeling in the stern wake for stirred-up fish & crumbs',
                  specs: [
                    ['Species', 'Chroicocephalus ridibundus'],
                    ['Behavior', 'Wake-Following Flock'],
                    ['Vessel', ves.name || ves.id || 'Lake Zurich Boat'],
                  ],
                });
              }

              drawables.push({
                layer: 'air',
                sortY: gy,
                draw(targetCtx, drawCam) {
                  const sx = ctx.toX(gu);
                  const sy = ctx.toY(gv);
                  if (!ctx.inView(sx, sy, 22)) return;
                  const flap = Math.sin(tSec * 9.0 + id * 2.3);
                  const wyOff = (flap > 0.2 ? -1.3 : (flap < -0.2 ? 1.1 : 0)) * wScale;
                  drawPixelRectWorld(targetCtx, drawCam, gx - 2.8 * wScale, gy + wyOff, 1.4, 1.1, tipCol, wScale);
                  drawPixelRectWorld(targetCtx, drawCam, gx - 1.5 * wScale, gy + wyOff * 0.4, 1.6, 1.1, gullCol, wScale);
                  drawPixelRectWorld(targetCtx, drawCam, gx, gy, 1.5, 1.3, gullCol, wScale);
                  drawPixelRectWorld(targetCtx, drawCam, gx + 1.5 * wScale, gy + wyOff * 0.4, 1.6, 1.1, gullCol, wScale);
                  drawPixelRectWorld(targetCtx, drawCam, gx + 2.8 * wScale, gy + wyOff, 1.4, 1.1, tipCol, wScale);
                },
              });
            }
          }
        }
      }

      // 10. AIR: Darting Barn Swallows (Rauchschwalbe) — spring–autumn, dry/light-cloud
      if (!isNight && season !== 'winter' && !heavyWeather) {
        for (let si = 0; si < SWALLOW_LOOPS.length; si++) {
          const sl = SWALLOW_LOOPS[si];
          const tA = tSec * sl.spd + sl.ph;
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
              ['Season', 'Spring–Autumn Resident'],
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

      // 11. AIR: Common Swifts (Mauersegler) — summer & late spring screaming parties over roofs
      if (!isNight && (season === 'summer' || season === 'spring') && isDry) {
        for (let pi = 0; pi < SWIFT_PARTIES.length; pi++) {
          const sp = SWIFT_PARTIES[pi];
          counts.swifts += sp.count;
          const leadT = tSec * sp.spd + sp.ph;
          const leadU = sp.cu + Math.cos(leadT) * sp.ru;
          const leadV = sp.cv + Math.sin(leadT * 1.5) * sp.rv;

          inspectables.push({
            kind: 'wildlife',
            id: sp.id,
            wx: leadU * worldW,
            wy: leadV * worldH,
            radiusCss: 12,
            title: 'Mauersegler (Common Swifts)',
            sub: 'Scythe-winged screaming party wheeling over Kilchberg roofs',
            specs: [
              ['Species', 'Apus apus (Mauersegler)'],
              ['Flock', `${sp.count} Swifts`],
              ['Flight', 'High-Speed Crescent Glide'],
              ['Season', 'May–August Summer Visitor'],
            ],
          });

          drawables.push({
            layer: 'air',
            sortY: leadV * worldH,
            draw(targetCtx) {
              const p = Math.max(0.75, s * 0.85);
              for (let k = 0; k < sp.count; k++) {
                const tk = tSec * sp.spd + sp.ph - k * 0.24;
                const ku = sp.cu + Math.cos(tk) * sp.ru + Math.sin(tk * 2.3 + k) * 0.0022;
                const kv = sp.cv + Math.sin(tk * 1.5) * sp.rv + Math.cos(tk * 1.9 + k) * 0.0016;
                const sx = ctx.toX(ku);
                const sy = ctx.toY(kv);
                if (!ctx.inView(sx, sy, 18)) continue;
                const dx = -Math.sin(tk) * sp.ru * worldW;
                const dy = Math.cos(tk * 1.5) * 1.5 * sp.rv * worldH;
                const ang = Math.atan2(dy, dx);
                const flick = Math.sin(tSec * 22.0 + k * 2.1 + pi) * 0.7;

                targetCtx.save();
                targetCtx.translate(sx, sy);
                targetCtx.rotate(ang);
                // Sooty-brown crescent scythe wings
                targetCtx.fillStyle = isSunset ? '#2e2228' : '#272422';
                targetCtx.beginPath();
                targetCtx.moveTo(2.3 * p, 0);
                targetCtx.lineTo(0.2 * p, -(4.0 + flick) * p);
                targetCtx.lineTo(-1.3 * p, -(3.2 + flick * 0.6) * p);
                targetCtx.lineTo(-0.8 * p, -0.5 * p);
                targetCtx.lineTo(-2.5 * p, 0);
                targetCtx.lineTo(-0.8 * p, 0.5 * p);
                targetCtx.lineTo(-1.3 * p, (3.2 + flick * 0.6) * p);
                targetCtx.lineTo(0.2 * p, (4.0 + flick) * p);
                targetCtx.closePath();
                targetCtx.fill();
                targetCtx.restore();
              }
            },
          });
        }
      }

      // 12. AIR: Soaring Red Kites (Rotmilan) & Common Buzzards (Mäusebussard) over Kilchberg Ridge
      if (!isNight && !heavyWeather) {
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

        // Common Buzzards (Mäusebussard) — broad rounded wings & fanned tail
        for (let bi = 0; bi < BUZZARDS.length; bi++) {
          const bz = BUZZARDS[bi];
          const ang = tSec * bz.spd + bz.ph;
          const bu = bz.cu + Math.cos(ang) * bz.ru;
          const bv = bz.cv + Math.sin(ang) * bz.rv;
          const wx = bu * worldW;
          const wy = bv * worldH;
          counts.buzzards++;

          inspectables.push({
            kind: 'wildlife',
            id: bz.id,
            wx,
            wy,
            radiusCss: 12,
            title: 'Mäusebussard (Common Buzzard)',
            sub: 'Circling lazily on ridge updrafts above Kilchberg meadows',
            specs: [
              ['Species', 'Buteo buteo (Mäusebussard)'],
              ['Wingspan', '1.25 m · Broad Rounded Wings'],
              ['Flight', 'Thermal Soaring'],
              ['Habitat', 'Stockengut & Zimmerberg Ridge'],
            ],
          });

          drawables.push({
            layer: 'air',
            sortY: wy,
            draw(targetCtx) {
              const sx = ctx.toX(bu);
              const sy = ctx.toY(bv);
              if (!ctx.inView(sx, sy, 34)) return;
              const dx = -Math.sin(ang) * bz.ru * worldW;
              const dy = Math.cos(ang) * bz.rv * worldH;
              const flightAng = Math.atan2(dy, dx);
              const p = Math.max(0.8, s * 0.92);

              // Subtle ground shadow
              targetCtx.save();
              targetCtx.translate(sx + 7 * p, sy + 12 * p);
              targetCtx.rotate(flightAng);
              targetCtx.fillStyle = 'rgba(18, 26, 22, 0.12)';
              targetCtx.beginPath();
              targetCtx.moveTo(3.4 * p, 0);
              targetCtx.lineTo(-0.4 * p, -5.6 * p);
              targetCtx.lineTo(-2.4 * p, -4.2 * p);
              targetCtx.lineTo(-4.4 * p, -1.6 * p);
              targetCtx.lineTo(-4.4 * p, 1.6 * p);
              targetCtx.lineTo(-2.4 * p, 4.2 * p);
              targetCtx.lineTo(-0.4 * p, 5.6 * p);
              targetCtx.closePath();
              targetCtx.fill();
              targetCtx.restore();

              targetCtx.save();
              targetCtx.translate(sx, sy);
              targetCtx.rotate(flightAng);
              // Warm mottled brown broad wings + rounded fanned tail
              targetCtx.fillStyle = isSunset ? '#7c4a2d' : '#5c4033';
              targetCtx.beginPath();
              targetCtx.moveTo(3.5 * p, 0);
              targetCtx.lineTo(0.4 * p, -5.8 * p);
              targetCtx.lineTo(-2.1 * p, -5.2 * p);
              targetCtx.lineTo(-2.4 * p, -1.4 * p);
              targetCtx.lineTo(-4.8 * p, -1.8 * p);
              targetCtx.lineTo(-5.2 * p, 0);
              targetCtx.lineTo(-4.8 * p, 1.8 * p);
              targetCtx.lineTo(-2.4 * p, 1.4 * p);
              targetCtx.lineTo(-2.1 * p, 5.2 * p);
              targetCtx.lineTo(0.4 * p, 5.8 * p);
              targetCtx.closePath();
              targetCtx.fill();
              // Pale cream underwing mottling
              targetCtx.fillStyle = '#d6c3a5';
              targetCtx.fillRect(Math.round(-1.2 * p), Math.round(-3.6 * p), Math.max(1, Math.round(1.4 * p)), Math.max(1, Math.round(1.4 * p)));
              targetCtx.fillRect(Math.round(-1.2 * p), Math.round(2.2 * p), Math.max(1, Math.round(1.4 * p)), Math.max(1, Math.round(1.4 * p)));
              targetCtx.restore();
            },
          });
        }
      }

      // 12b. AIR (WINTER): Gliding Carrion Crows (Rabenkrähen) over snowy Kilchberg pastures
      if (season === 'winter' && !isNight && !heavyWeather) {
        for (let ci = 0; ci < WINTER_CROWS.length; ci++) {
          const cr = WINTER_CROWS[ci];
          const ang = tSec * cr.spd + cr.ph;
          const cu = cr.cu + Math.cos(ang) * cr.ru;
          const cv = cr.cv + Math.sin(ang) * cr.rv;
          const wx = cu * worldW;
          const wy = cv * worldH;
          counts.winterCrows++;

          inspectables.push({
            kind: 'wildlife',
            id: cr.id,
            wx,
            wy,
            radiusCss: 11,
            title: 'Rabenkrähe (Winter Crow)',
            sub: 'Gliding slowly over frosty Kilchberg winter pastures',
            specs: [
              ['Species', 'Corvus corone (Rabenkrähe)'],
              ['Season', 'Winter Pasture Patrol'],
              ['Airspace', 'Stockengut & Ridge'],
            ],
          });

          drawables.push({
            layer: 'air',
            sortY: wy,
            draw(targetCtx) {
              const sx = ctx.toX(cu);
              const sy = ctx.toY(cv);
              if (!ctx.inView(sx, sy, 24)) return;
              const flap = Math.sin(tSec * 6.2 + ci * 2.1);
              const wyOff = (flap > 0.22 ? -1.3 : (flap < -0.22 ? 1.1 : 0)) * Math.max(0.85, s * 0.9);
              const p = Math.max(0.85, s * 0.9);
              // Soft snow-contrast wing shadow
              targetCtx.fillStyle = 'rgba(20, 28, 42, 0.14)';
              targetCtx.fillRect(Math.round(sx + 5 * p), Math.round(sy + 10 * p), Math.max(2, Math.round(3.6 * p)), Math.max(1, Math.round(1.4 * p)));
              // Matte charcoal-black crow silhouette
              targetCtx.fillStyle = '#18181b';
              targetCtx.fillRect(Math.round(sx - 2.6 * p), Math.round(sy + wyOff), Math.max(2, Math.round(2.0 * p)), Math.max(1, Math.round(1.0 * p)));
              targetCtx.fillRect(Math.round(sx - 0.7 * p), Math.round(sy - 0.3 * p), Math.max(1, Math.round(1.5 * p)), Math.max(1, Math.round(1.2 * p)));
              targetCtx.fillRect(Math.round(sx + 0.8 * p), Math.round(sy + wyOff), Math.max(2, Math.round(2.0 * p)), Math.max(1, Math.round(1.0 * p)));
            },
          });
        }
      }

      // 13. AIR: Autumn Starling Murmurations (Starenschwarm) — 1 batched drawable
      const showMurmuration = (season === 'autumn') && !isNight && !heavyWeather;
      if (showMurmuration) {
        counts.murmuration = MURMURATION_CENTERS.length * MURMURATION_BIRDS;
        for (let mi = 0; mi < MURMURATION_CENTERS.length; mi++) {
          const mc = MURMURATION_CENTERS[mi];
          const ct = tSec * 0.24 + mc.ph;
          const cu = mc.cu + Math.sin(ct) * mc.ru;
          const cv = mc.cv + Math.sin(ct * 1.7 + 0.6) * mc.rv;
          inspectables.push({
            kind: 'wildlife',
            id: mc.id,
            wx: cu * worldW,
            wy: cv * worldH,
            radiusCss: 16,
            title: 'Starenschwarm (Starling Murmuration)',
            sub: `${MURMURATION_BIRDS} starlings swirling in autumn waves over Kilchberg`,
            specs: [
              ['Species', 'Sturnus vulgaris (Star)'],
              ['Flock Size', `${MURMURATION_BIRDS} Birds`],
              ['Season', 'Autumn Pre-Roost Murmuration'],
            ],
          });
        }

        drawables.push({
          layer: 'air',
          sortY: 0.46 * worldH,
          draw(targetCtx) {
            const { murmPhase, murmSpreadU, murmSpreadV, murmLag } = SEASONAL_POOLS;
            const p = Math.max(0.75, s * 0.85);
            const colMain = isSunset ? '#2a1f36' : '#1e2430';
            const colSheen = isSunset ? '#8f5d78' : '#4b5563';

            targetCtx.save();
            for (let mi = 0; mi < MURMURATION_CENTERS.length; mi++) {
              const mc = MURMURATION_CENTERS[mi];
              const baseIdx = mi * MURMURATION_BIRDS;
              // Quick coarse cull around murmuration center
              const centerSx = ctx.toX(mc.cu);
              const centerSy = ctx.toY(mc.cv);
              if (!ctx.inView(centerSx, centerSy, 280)) continue;

              for (let b = 0; b < MURMURATION_BIRDS; b++) {
                const idx = baseIdx + b;
                const bt = (tSec - murmLag[idx] * 1.4) * 0.24 + mc.ph;
                // Organic breathing wave expansion/compression
                const breathe = 0.65 + 0.45 * Math.sin(tSec * 0.9 + murmPhase[idx] * 0.5 + mi);
                const swirl = tSec * 1.6 + murmPhase[idx];
                const bu = mc.cu + Math.sin(bt) * mc.ru + murmSpreadU[idx] * breathe + Math.cos(swirl) * 0.0022;
                const bv = mc.cv + Math.sin(bt * 1.7 + 0.6) * mc.rv + murmSpreadV[idx] * breathe + Math.sin(swirl * 1.3) * 0.0016;
                const sx = ctx.toX(bu);
                const sy = ctx.toY(bv);
                if (!ctx.inView(sx, sy, 14)) continue;

                const flap = Math.sin(tSec * 14.0 + b * 1.7 + mi);
                targetCtx.globalAlpha = 0.84 + 0.14 * Math.sin(swirl);
                targetCtx.fillStyle = (b % 5 === 0) ? colSheen : colMain;
                const bw = Math.max(2, Math.round((flap > 0 ? 2.4 : 1.5) * p));
                const bh = Math.max(1, Math.round((flap > 0 ? 1.1 : 1.7) * p));
                targetCtx.fillRect(Math.round(sx), Math.round(sy), bw, bh);
              }
            }
            targetCtx.restore();
          },
        });
      }

      // 14. AIR: Bell-Triggered Flocking Church Pigeons (Stadttauben) circling Reformierte Kirche belfry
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

      // 15. AIR: Dawn & Dusk V-Formation Bird Flocks + Autumn (Oct–Nov) Daytime Migrating Geese V-Formations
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

                targetCtx.fillStyle = wingCol;
                targetCtx.fillRect(Math.round(sx - 2.1 * p), Math.round(sy + wyOff), wWing, hWing);
                targetCtx.fillRect(Math.round(sx - 0.6 * p), Math.round(sy - 0.2 * p), Math.max(1, Math.round(1.2 * p)), Math.max(1, Math.round(0.9 * p)));
                targetCtx.fillRect(Math.round(sx + 0.7 * p), Math.round(sy + wyOff), wWing, hWing);
                targetCtx.fillStyle = edgeCol;
                targetCtx.fillRect(Math.round(sx - 0.3 * p), Math.round(sy - 0.6 * p), Math.max(1, Math.round(0.7 * p)), Math.max(1, Math.round(0.5 * p)));
              }
            }
            targetCtx.restore();
          },
        });
      }

      // 16. AIR: Seasonal Autumn Leaves (Oct–Nov / autumn) — 1 batched drawable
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

      // 17. AIR: Seasonal Spring Blossoms (April / spring) — 1 batched drawable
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

      // 18. AIR: Warm June / Summer Night Fireflies (Glühwürmchen) — 1 batched drawable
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
            const haloOff = Math.round(haloSz * 0.5);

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
              targetCtx.globalAlpha = glow * 0.28;
              targetCtx.fillRect(Math.round(sx) - haloOff, Math.round(sy) - haloOff, haloSz, haloSz);
              targetCtx.globalAlpha = Math.min(0.95, glow * 0.94);
              targetCtx.fillRect(Math.round(sx), Math.round(sy), coreSz, coreSz);
            }
            targetCtx.restore();
          },
        });
      }

      // Populate pre-allocated natureTelemetry on ctx.shared
      natureTelemetry.swans = counts.swans;
      natureTelemetry.ducks = counts.ducks;
      natureTelemetry.ducklings = counts.ducklings;
      natureTelemetry.tuftedDucks = counts.tuftedDucks;
      natureTelemetry.grebes = counts.grebes;
      natureTelemetry.coots = counts.coots;
      natureTelemetry.cormorants = counts.cormorants;
      natureTelemetry.fishJumps = counts.fishJumps;
      natureTelemetry.boatGulls = counts.boatGulls;
      natureTelemetry.buzzards = counts.buzzards;
      natureTelemetry.winterCrows = counts.winterCrows;
      natureTelemetry.swifts = counts.swifts;
      natureTelemetry.murmuration = counts.murmuration;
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
      const weather = ctx.weather || null;
      const clock = ctx.clock || null;
      const season = resolveSeason(weather, clock);
      const condition = (weather && weather.condition) ? weather.condition : 'sunny';
      const heavy = isHeavyWeather(condition, weather);
      const sigs = [];

      if (ctx.isNight) {
        return sigs;
      }

      const dayWeight = ctx.isSunset ? 0.58 : (heavy ? 0.35 : 0.85);

      // Songbirds / dawn chorus / woodland & park birds
      const birdSeasonMul = season === 'spring' ? 1.0 : (season === 'summer' ? 0.85 : (season === 'autumn' ? 0.65 : 0.35));
      sigs.push(
        { channel: 'birds', u: 0.56, v: 0.58, weight: dayWeight * birdSeasonMul, brightnessMul: 0.9, offscreenRange: 0.35, sumMode: 'max' },
        { channel: 'birds', u: 0.32, v: 0.31, weight: dayWeight * birdSeasonMul * 0.85, brightnessMul: 0.85, offscreenRange: 0.35, sumMode: 'max' },
        { channel: 'birds', u: 0.65, v: 0.29, weight: dayWeight * birdSeasonMul * 0.85, brightnessMul: 0.85, offscreenRange: 0.35, sumMode: 'max' },
      );

      // Waterfowl signals with species metadata (coordinated with sound worker)
      if (!heavy) {
        sigs.push(
          { channel: 'waterfowl', species: 'swan', u: 0.598, v: 0.593, weight: 0.65, offscreenRange: 0.22, sumMode: 'max' },
          { channel: 'waterfowl', species: 'duck', u: 0.516, v: 0.654, weight: season === 'spring' ? 0.78 : 0.60, offscreenRange: 0.22, sumMode: 'max' },
          { channel: 'waterfowl', species: 'coot', u: 0.682, v: 0.515, weight: season === 'winter' ? 0.72 : 0.52, offscreenRange: 0.20, sumMode: 'max' },
          { channel: 'waterfowl', species: 'grebe', u: 0.456, v: 0.728, weight: 0.55, offscreenRange: 0.20, sumMode: 'max' },
          { channel: 'waterfowl', species: 'gull', u: lastBoatGullPos ? lastBoatGullPos.u : 0.607, v: lastBoatGullPos ? lastBoatGullPos.v : 0.604, weight: 0.72, offscreenRange: 0.28, sumMode: 'max' },
        );
      }

      // Summer/late-spring screaming swifts over village roofs
      if ((season === 'summer' || season === 'spring') && condition !== 'rain' && condition !== 'snow') {
        const swiftW = ctx.isSunset ? 0.85 : 0.62;
        sigs.push(
          { channel: 'swifts', u: 0.295, v: 0.320, weight: swiftW, offscreenRange: 0.26, sumMode: 'max' },
          { channel: 'swifts', u: 0.558, v: 0.498, weight: swiftW * 0.9, offscreenRange: 0.26, sumMode: 'max' },
        );
      }

      // Stockengut farm Swiss Braunvieh cowbells (May–Oct outdoor pasture ONLY; silent in Winter/Snow!)
      const snowCovAud = (weather && Number.isFinite(weather.snowCover)) ? weather.snowCover : 0;
      if (season !== 'winter' && condition !== 'snow' && snowCovAud < 0.15) {
        sigs.push(
          { channel: 'cattle', u: 0.525, v: 0.178, weight: ctx.isSunset ? 0.55 : 0.75, offscreenRange: 0.24, sumMode: 'max' },
        );
      }

      return sigs;
    },

    getLivingCounts() {
      return { ...counts };
    },
  };
}
