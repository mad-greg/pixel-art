/**
 * Unified Native 1:1 Pixel-Level Continuous Phenology & Snow Tile Renderer (v17.0).
 *
 * Builds a compact day-reference surface classification map (3496x1536 Uint8Array)
 * once at boot from `diorama_day.webp` + `depthMgr.getMasks()` (`occMask`,
 * `waterMask`, `depthU16` vertical slope `dz`), then recolors tiles at native 1:1
 * pixel resolution via `getSeasonalTile()` across the full continuous day-of-year
 * cycle (late-winter bare branches, spring fresh green + cherry/apple/magnolia
 * blossoms, summer lushness + mown meadows, vineyard budding/harvest/gold cycle,
 * early autumn yellowing, peak per-species autumn foliage, leaf-fall, bare
 * November, winter snow with organic melting patches, seasonal lake color/ice
 * shimmer, and weather-consistent surface wetness) in Day, Alpenglow (Sunset),
 * and Night lighting modes.
 *
 * - Legacy 4-season strings ('spring', 'summer', 'autumn', 'winter') remain 100%
 *   supported alongside continuous phase keys ('p<doy>w<wet>').
 * - Legacy 'summer' with `snowCover <= 0.02` is a 0.0 ms no-op fast path (`return srcImg`).
 * - Overview transforms (`ov:...`) use a bounded canvas (`1024x450`) in a
 *   dedicated `overviewCache` separate from the 128-slot tile LRU.
 * - Fully deterministic (zero `Math.random()`), bit-identical across main thread
 *   and `season_worker.js`.
 */

const VALID_SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);
const PHASE_KEY_RE = /^p(\d{1,3})w([0-3])$/;

// Representative day-of-year for legacy 4-season overrides
const SEASON_DEFAULT_DOY = {
  winter: 20,  // Jan 20 — bare winter branches, conifers, dormant fields
  spring: 115, // Apr 25 — peak cherry/apple/magnolia blossom & fresh green
  summer: 196, // Jul 15 — lush summer & mown meadows
  autumn: 290, // Oct 17 — peak per-species autumn blaze & golden vineyards
};

// Canonical master world dimensions (L2 tile pyramid)
const WORLD_W = 27971;
const WORLD_H = 12294;

// High-resolution overview canvas dimensions (matches 3496x1536 surfaceClass / sharedHalfDay
// so Fit, 0.1x, and HiDPI mobile low-zoom stay crisp with zero 5x upscaling blur)
const OVERVIEW_MAX_W = 3496;
const OVERVIEW_MAX_H = 1536;

// Surface classes stored in the day-reference surfaceClass Uint8Array
const SURF_OTHER      = 0; // vertical facades, cast shadows, crosswalks, vehicles, walls
const SURF_WATER      = 1; // Lake Zurich open water + 1px eroded shoreline rim
const SURF_GRASS      = 2; // residential lawns, parks, roadside verges
const SURF_ROAD       = 3; // asphalt roads, sidewalks, paths, plazas (non-crosswalk)
const SURF_ROOF_TERRA = 4; // pitched warm terracotta / clay-tile roofs
const SURF_ROOF_FLAT  = 5; // flat / grey / slate / gravel roofs (dz >= 2)
const SURF_CANOPY     = 6; // 3D tree canopies (isOcc && green)
const SURF_BLOSSOM    = 7; // baked pink cherry/apple blossoms (isOcc && pink)
const SURF_VINEYARD   = 8; // Kilchberg vineyards (Schlimberg, Weinberg, Schwelle)
const SURF_MEADOW     = 9; // open agricultural meadows & pastures (Stockengut, west ridge, Sanatorium)

// Exact UV polygons for Kilchberg's real vineyards (checked once at initFromDayImage)
const VINEYARD_POLYS = [
  // Schlimberg / Stockengut main hillside vineyard
  [[0.503, 0.305], [0.544, 0.280], [0.557, 0.297], [0.516, 0.323]],
  // Weinbergstrasse / Schulhaus strip vineyard
  [[0.569, 0.382], [0.593, 0.370], [0.597, 0.381], [0.573, 0.392]],
  // Lower Schwelle / C.F. Meyer vineyard
  [[0.421, 0.540], [0.453, 0.524], [0.458, 0.549], [0.425, 0.559]],
  // Gmeindsrebberg hillside vineyard
  [[0.6048, 0.3633], [0.6069, 0.3786], [0.6254, 0.3742], [0.6232, 0.3589]],
  // Böndler southern slope vineyard
  [[0.0822, 0.5288], [0.0957, 0.6126], [0.1542, 0.5985], [0.1407, 0.5146]],
];

// Exact UV polygons for elevated road bridges / viaduct decks (occMask === 1 in depth map,
// classified as SURF_ROAD so wet-asphalt & plowed-winter-road shading flow seamlessly across ramps)
const ELEVATED_ROAD_POLYS = [
  // Dorfstrasse curved horseshoe viaduct over SBB Seebahn (including north & SE approach ramps)
  [
    [0.4832, 0.5005], [0.4748, 0.5110], [0.4694, 0.5180], [0.4648, 0.5270], [0.4614, 0.5366],
    [0.4592, 0.5468], [0.4594, 0.5566], [0.4622, 0.5656], [0.4676, 0.5712],
    [0.4746, 0.5732], [0.4820, 0.5716], [0.4852, 0.5698], [0.4856, 0.5666],
    [0.5038, 0.5632], [0.5036, 0.5584], [0.4852, 0.5624],
    [0.4804, 0.5652], [0.4742, 0.5662], [0.4694, 0.5636], [0.4660, 0.5580],
    [0.4654, 0.5496], [0.4668, 0.5402], [0.4698, 0.5302], [0.4742, 0.5198],
    [0.4796, 0.5122], [0.4910, 0.5028],
  ],
  // Bahnhofstrasse / Weinbergstrasse railway overpass north of Bahnhof Kilchberg
  [
    [0.5626, 0.4808], [0.5654, 0.4800], [0.5706, 0.4998], [0.5674, 0.5010],
  ],
];

function isInElevatedRoadDeck(u, v) {
  if (v < 0.479 || v > 0.574) return false;
  if (u >= 0.459 && u <= 0.504 && v >= 0.500) {
    return pointInPoly(u, v, ELEVATED_ROAD_POLYS[0]);
  }
  if (u >= 0.562 && u <= 0.571 && v <= 0.502) {
    return pointInPoly(u, v, ELEVATED_ROAD_POLYS[1]);
  }
  return false;
}
const MEADOW_POLYS = [
  // Stockengut hilltop pastures (east of Hochweid sports pitches)
  [[0.370, 0.140], [0.580, 0.060], [0.615, 0.145], [0.555, 0.215], [0.420, 0.235], [0.370, 0.185]],
  // Western ridge pastures (Broelberg / Spinnergut meadows)
  [[0.055, 0.355], [0.295, 0.355], [0.315, 0.455], [0.180, 0.495], [0.060, 0.425]],
  // Sanatorium ridge open meadow
  [[0.620, 0.250], [0.690, 0.230], [0.700, 0.280], [0.630, 0.300]],
];

function pointInPoly(u, v, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = ((yi > v) !== (yj > v)) && (u < ((xj - xi) * (v - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function isInAnyPoly(u, v, polys) {
  for (let i = 0; i < polys.length; i++) {
    if (pointInPoly(u, v, polys[i])) return true;
  }
  return false;
}

function clamp01(x) {
  return x <= 0 ? 0 : (x >= 1 ? 1 : x);
}

function smoothstep(e0, e1, x) {
  if (e1 === e0) return x >= e1 ? 1 : 0;
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/**
 * Normalize a season or continuous phenology key ('spring'|'summer'|'autumn'|'winter'|'p<doy>w<wet>').
 */
export function normalizeSeasonSpec(season) {
  if (typeof season !== 'string') return 'summer';
  if (VALID_SEASONS.has(season)) return season;
  const m = PHASE_KEY_RE.exec(season);
  if (m) {
    const doy = Math.max(1, Math.min(366, parseInt(m[1], 10)));
    const wet = Math.max(0, Math.min(3, parseInt(m[2], 10)));
    return `p${doy}w${wet}`;
  }
  return 'summer';
}

/**
 * Parse a normalized season/phase string into { doy, wetness, isLegacySummer, legacySeason }.
 */
export function parseSeasonSpec(season) {
  const norm = normalizeSeasonSpec(season);
  const m = PHASE_KEY_RE.exec(norm);
  if (m) {
    const doy = Math.max(1, Math.min(366, parseInt(m[1], 10)));
    const wetBucket = Math.max(0, Math.min(3, parseInt(m[2], 10)));
    return {
      key: norm,
      doy,
      wetness: wetBucket / 3,
      wetBucket,
      isLegacySummer: false,
      legacySeason: doy < 60 || doy >= 335 ? 'winter' : (doy < 152 ? 'spring' : (doy < 244 ? 'summer' : 'autumn')),
    };
  }
  return {
    key: norm,
    doy: SEASON_DEFAULT_DOY[norm] || 196,
    wetness: 0,
    wetBucket: 0,
    isLegacySummer: norm === 'summer',
    legacySeason: norm,
  };
}

/**
 * Resolve a continuous phenology + wetness cache key from weatherSnap & clockSnap.
 * Preserves the exact 'summer' 0.0 ms no-op fast path for deterministic dry summer mode.
 */
export function resolveSeasonKey(weatherSnap, clockSnap) {
  const w = weatherSnap && typeof weatherSnap === 'object' ? weatherSnap : null;
  const c = clockSnap && typeof clockSnap === 'object' ? clockSnap : null;
  const seasonMode = (w && typeof w.seasonMode === 'string') ? w.seasonMode : 'auto';
  const rawWet = (w && Number.isFinite(w.wetness)) ? clamp01(w.wetness) : 0;
  const wetBucket = rawWet > 0.08 ? Math.max(1, Math.min(3, Math.round(rawWet * 3))) : 0;

  // Preserve 0.0 ms no-op fast path for deterministic dry summer (?t= E2E parity)
  const isDet = !!(w && w.source === 'deterministic');
  if (isDet && seasonMode === 'auto' && wetBucket === 0) {
    const s = (w && w.season) || (c && c.season) || 'summer';
    if (s === 'summer') return 'summer';
  }

  // Explicit 4-season override button or ?season= URL param
  if (seasonMode !== 'auto' && VALID_SEASONS.has(seasonMode)) {
    if (seasonMode === 'summer' && wetBucket === 0) return 'summer';
    const doy = SEASON_DEFAULT_DOY[seasonMode] || 196;
    return `p${doy}w${wetBucket}`;
  }

  // Continuous day-of-year driven by clockSnap.dayOfYear (quantized to 5-day buckets for cache stability)
  let doy = null;
  if (c && Number.isFinite(c.dayOfYear)) {
    doy = c.dayOfYear;
  } else if (w && Number.isFinite(w.dayOfYear)) {
    doy = w.dayOfYear;
  } else {
    const fallbackSeason = (w && w.season) || (c && c.season) || 'summer';
    if (fallbackSeason === 'summer' && wetBucket === 0) return 'summer';
    doy = SEASON_DEFAULT_DOY[fallbackSeason] || 196;
  }

  const clampedDoy = Math.max(1, Math.min(366, Math.round(doy)));
  const doyBucket = clampedDoy <= 2 ? 1 : Math.min(365, Math.round(clampedDoy / 5) * 5);
  return `p${doyBucket}w${wetBucket}`;
}

/**
 * Pure continuous annual phenology curve for Kilchberg ZH (47.32°N, 430m).
 * Maps day-of-year (1..366), wetness (0..1), and snowCover (0..1) into smooth weights.
 */
export function computePhenology(doy, wetness = 0, snowCover = 0) {
  const d = Math.max(1, Math.min(366, Number.isFinite(doy) ? doy : 196));

  // 1. Deciduous dormancy / bare branches (late Nov through early Mar)
  const bareWinter = d < 180
    ? (1 - smoothstep(66, 102, d))
    : smoothstep(304, 334, d);

  // 2. Spring fresh light-green flush (mid Mar -> late May, maturing in June)
  const springGreen = smoothstep(74, 110, d) * (1 - smoothstep(138, 170, d));

  // 3. Staggered spring blossom waves in gardens & orchards (+ golden forsythia & meadow Löwenzahn)
  const magnoliaAmt  = smoothstep(76, 92, d) * (1 - smoothstep(106, 118, d));
  const forsythiaAmt = smoothstep(74, 88, d) * (1 - smoothstep(108, 124, d));
  const cherryAmt    = smoothstep(94, 108, d) * (1 - smoothstep(122, 136, d));
  const appleAmt     = smoothstep(108, 120, d) * (1 - smoothstep(132, 145, d));
  const blossomAmt   = Math.max(magnoliaAmt, cherryAmt, appleAmt);
  const dandelionAmt = smoothstep(94, 112, d) * (1 - smoothstep(134, 152, d));

  // 4. Summer lushness & hay-mowing cycles on open meadows (Jun-Aug)
  const summerLush = smoothstep(132, 162, d) * (1 - smoothstep(236, 266, d));
  const mowWave1 = smoothstep(152, 160, d) * (1 - smoothstep(174, 184, d));
  const mowWave2 = smoothstep(188, 196, d) * (1 - smoothstep(210, 220, d));
  const mowWave3 = smoothstep(222, 229, d) * (1 - smoothstep(238, 246, d));
  const mowAmt = Math.max(mowWave1, mowWave2, mowWave3);
  const mowCycle = d < 186 ? 0 : (d < 221 ? 1 : 2);

  // 5. Autumn progression: early yellowing -> peak blaze -> leaf-fall -> bare Nov
  const autumnEarly = smoothstep(238, 266, d) * (1 - smoothstep(276, 294, d));
  const autumnPeak  = smoothstep(266, 286, d) * (1 - smoothstep(304, 326, d));
  const leafFall    = smoothstep(296, 314, d) * (1 - smoothstep(326, 344, d));
  const autumnTotal = clamp01(autumnEarly * 0.7 + autumnPeak + leafFall * 0.45);

  // 6. Grass / meadow dormancy (winter straw-olive)
  const grassDormant = d < 180
    ? (1 - smoothstep(58, 96, d))
    : smoothstep(310, 342, d);

  // 7. Vineyard annual cycle (budding -> lush -> veraison/harvest -> autumn gold -> bare)
  const vineBud     = smoothstep(82, 104, d) * (1 - smoothstep(120, 140, d));
  const vineHarvest = smoothstep(246, 260, d) * (1 - smoothstep(278, 290, d));
  const vineGold    = smoothstep(272, 290, d) * (1 - smoothstep(312, 328, d));
  const vineBare    = d < 180
    ? (1 - smoothstep(78, 104, d))
    : smoothstep(312, 332, d);

  // 8. Late-winter / spring snow-melt patchiness bias
  const thawBias = smoothstep(42, 78, d) * (1 - smoothstep(105, 130, d));
  const coldWinter = d < 180 ? (1 - smoothstep(48, 76, d)) : smoothstep(336, 358, d);

  // 9. Seasonal Lake Zurich water tint (R, G, B) & blend strength
  // Interpolate smoothly around the year: Winter slate -> Spring glacier teal -> Summer azure -> Autumn petrol
  let waterR; let waterG; let waterB; let waterMix;
  if (d < 65) {
    // Deep winter steel-slate
    waterR = 56; waterG = 84; waterB = 116; waterMix = 0.28;
  } else if (d < 145) {
    const t = smoothstep(65, 125, d);
    waterR = 56 + (48 - 56) * t;
    waterG = 84 + (126 - 84) * t;
    waterB = 116 + (148 - 116) * t;
    waterMix = 0.28 + (0.20 - 0.28) * t;
  } else if (d < 245) {
    const t = smoothstep(145, 185, d);
    waterR = 48 + (42 - 48) * t;
    waterG = 126 + (112 - 126) * t;
    waterB = 148 + (146 - 148) * t;
    waterMix = 0.20 + (0.10 - 0.20) * t;
  } else if (d < 335) {
    const t = smoothstep(245, 305, d);
    waterR = 42 + (50 - 42) * t;
    waterG = 112 + (84 - 112) * t;
    waterB = 146 + (114 - 146) * t;
    waterMix = 0.10 + (0.24 - 0.10) * t;
  } else {
    const t = smoothstep(335, 360, d);
    waterR = 50 + (56 - 50) * t;
    waterG = 84;
    waterB = 114 + (116 - 114) * t;
    waterMix = 0.24 + (0.28 - 0.24) * t;
  }

  // Ice shimmer strength on Lake Zurich during cold winter / snow
  const iceShimmer = clamp01(coldWinter * 0.65 + (snowCover > 0.20 ? snowCover * 0.75 : 0));

  return {
    doy: d,
    wetness: clamp01(wetness),
    bareWinter,
    springGreen,
    magnoliaAmt,
    forsythiaAmt,
    cherryAmt,
    appleAmt,
    blossomAmt,
    dandelionAmt,
    summerLush,
    mowAmt,
    mowCycle,
    autumnEarly,
    autumnPeak,
    leafFall,
    autumnTotal,
    grassDormant,
    vineBud,
    vineHarvest,
    vineGold,
    vineBare,
    thawBias,
    coldWinter,
    waterR,
    waterG,
    waterB,
    waterMix,
    iceShimmer,
  };
}

// Bayer 2x2 ordered dithering thresholds in (0, 1)
const BAYER_2X2 = [
  0.125, 0.625,
  0.875, 0.375,
];

// Autumn 3D tree crown palette: gold, amber, copper/rust, crimson/russet
const AUTUMN_CANOPY_PALETTE = [
  [234, 179, 8],   // #eab308 golden birch
  [217, 119, 6],   // #d97706 amber
  [180, 83, 9],    // #b45309 burnt copper / rust
  [185, 28, 28],   // #b91c1c russet / crimson maple
];

const AUTUMN_EVERGREEN_RGB = [47, 107, 62]; // #2f6b3e deep alpine evergreen

/**
 * Deterministic 2D integer hash returning an unsigned 32-bit integer.
 */
export function hash2i(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Deterministic Bayer 2x2 threshold in (0, 1) for pixel coordinates (x, y).
 */
export function bayer2x2(x, y) {
  return BAYER_2X2[((y & 1) << 1) | (x & 1)];
}

/**
 * Build a periodic, tileable 2D smooth value-noise LUT (size must be power of 2).
 * Computed once at module init for O(1) bitwise-indexed lookups with 1px smooth gradients.
 */
function buildTileableNoiseLUT(size, lattice, seed) {
  const lut = new Float32Array(size * size);
  const grid = new Float32Array(lattice * lattice);
  for (let gy = 0; gy < lattice; gy++) {
    for (let gx = 0; gx < lattice; gx++) {
      grid[gy * lattice + gx] = (hash2i(gx, gy, seed) & 0xffff) / 65535;
    }
  }
  const scale = lattice / size;
  for (let y = 0; y < size; y++) {
    const sy = y * scale;
    const y0 = Math.floor(sy);
    const y1 = (y0 + 1) % lattice;
    const fy = sy - y0;
    const uy = fy * fy * (3 - 2 * fy);
    const row0 = y0 * lattice;
    const row1 = y1 * lattice;
    const outRow = y * size;
    for (let x = 0; x < size; x++) {
      const sx = x * scale;
      const x0 = Math.floor(sx);
      const x1 = (x0 + 1) % lattice;
      const fx = sx - x0;
      const ux = fx * fx * (3 - 2 * fx);
      const n00 = grid[row0 + x0];
      const n10 = grid[row0 + x1];
      const n01 = grid[row1 + x0];
      const n11 = grid[row1 + x1];
      const nx0 = n00 + (n10 - n00) * ux;
      const nx1 = n01 + (n11 - n01) * ux;
      lut[outRow + x] = nx0 + (nx1 - nx0) * uy;
    }
  }
  return lut;
}

// Lazily computed tileable smooth noise LUTs (0 ms at ES module import / Summer boot)
let NOISE_MACRO = null;
let NOISE_MESO = null;
let NOISE_CROWN = null;
let NOISE_FINE = null;

function ensureNoiseLuts() {
  if (NOISE_MACRO) return;
  NOISE_MACRO = buildTileableNoiseLUT(512, 4, 0x31a5);   // ~128px organic drifts / groves
  NOISE_MESO  = buildTileableNoiseLUT(512, 16, 0x73c1);  // ~32px organic lobes / foliage hues
  NOISE_CROWN = buildTileableNoiseLUT(512, 10, 0x51a7);  // ~51px tree-crown / blossom clusters
  NOISE_FINE  = buildTileableNoiseLUT(256, 20, 0x417a);  // ~13px fine organic petal/drift edge detail
}

/**
 * Fallback blue-water RGB heuristic matching docs/js/render/depth.js.
 */
function isFallbackWaterRgb(r, g, b) {
  return b > r + 10 && g > r + 6 && b > 66 && r < 126;
}

/**
 * Classify a daytime overview pixel into vegetation, 3D canopy, and snow weights (0..255).
 * Preserved as a public export for backwards compatibility.
 */
export function classifyDayPixel(r, g, b, isWater, isOcc) {
  if (isWater) {
    return { veg: 0, canopy: 0, snow: 0 };
  }

  const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
  const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
  const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

  let veg = 0;
  if (!(r > g + 8) && sat >= 0.08) {
    const rbMax = r > b ? r : b;
    const raw = (g - rbMax - 4) * 6.5;
    if (raw > 0) {
      veg = raw >= 255 ? 255 : Math.round(raw);
    }
  }

  const canopy = isOcc ? veg : 0;
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;

  let snow = 0;
  if (canopy > 0) {
    snow = luma < 92 ? 0 : Math.min(205, Math.round((luma - 82) * 2.4));
  } else if (veg > 0) {
    snow = luma < 72 ? 35 : 210;
  } else if (isOcc) {
    snow = luma < 116 ? 0 : Math.min(185, Math.round((luma - 104) * 2.0));
  } else if (luma < 132) {
    snow = 0;
  } else {
    snow = 82;
  }

  return { veg, canopy, snow };
}

/**
 * Compute target RGBA (0..255) for a seasonal vegetation pixel.
 * Preserved as a public export for backwards compatibility.
 */
export function computeSeasonTargetRgb(season, x, y, veg, canopy) {
  if (season === 'summer' || veg <= 0) return null;

  if (season === 'spring') {
    if (canopy > 0) {
      return {
        r: 112,
        g: 200,
        b: 68,
        a: Math.min(255, Math.round(veg * 0.74)),
      };
    }
    return {
      r: 134,
      g: 212,
      b: 74,
      a: Math.min(255, Math.round(veg * 0.72)),
    };
  }

  if (season === 'autumn') {
    if (canopy > 0) {
      const cx = x >> 3;
      const cy = y >> 3;
      const cellHash = hash2i(cx, cy, 0x417a);
      const cellFrac = (cellHash & 0xffff) / 65536;

      if (cellFrac < 0.15) {
        return {
          r: AUTUMN_EVERGREEN_RGB[0],
          g: AUTUMN_EVERGREEN_RGB[1],
          b: AUTUMN_EVERGREEN_RGB[2],
          a: Math.min(255, Math.round(veg * 0.48)),
        };
      }

      const idx0 = (cellHash >>> 16) & 3;
      const idx1 = (hash2i(cx + 1, cy - 1, 0x73c1) >>> 16) & 3;
      const fine = (hash2i(x >> 1, y >> 1, 0x2b9e) & 0xff) / 255;
      const mix = 0.25 + fine * 0.5;
      const c0 = AUTUMN_CANOPY_PALETTE[idx0];
      const c1 = AUTUMN_CANOPY_PALETTE[idx1];
      return {
        r: Math.round(c0[0] + (c1[0] - c0[0]) * mix),
        g: Math.round(c0[1] + (c1[1] - c0[1]) * mix),
        b: Math.round(c0[2] + (c1[2] - c0[2]) * mix),
        a: Math.min(255, Math.round(veg * 0.84)),
      };
    }
    return {
      r: 178,
      g: 152,
      b: 66,
      a: Math.min(255, Math.round(veg * 0.78)),
    };
  }

  if (season === 'winter') {
    if (canopy > 0) {
      return {
        r: 112,
        g: 108,
        b: 100,
        a: Math.min(255, Math.round(veg * 0.86)),
      };
    }
    return {
      r: 118,
      g: 124,
      b: 112,
      a: Math.min(255, Math.round(veg * 0.86)),
    };
  }

  return null;
}

function defaultCreateCanvas(w, h) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  throw new Error('seasons.js: no document.createElement available; provide createCanvas option');
}

export function resolveMaskAccessors(masks) {
  if (!masks || typeof masks !== 'object') {
    return {
      hasWaterMask: false,
      hasOccMask: false,
      hasDepth: false,
      hasDirectMasks: false,
      waterMask: null,
      waterW: 0,
      waterH: 0,
      occMask: null,
      depthU16: null,
      depthW: 0,
      depthH: 0,
      sampleWater: null,
      sampleOcc: null,
    };
  }

  const raw = typeof masks.getMasks === 'function' ? masks.getMasks() : masks;

  let hasWaterMask = false;
  let waterMask = null;
  let waterW = 0;
  let waterH = 0;
  let sampleWater = null;
  if (raw && raw.waterMask && raw.waterW > 0 && raw.waterH > 0) {
    waterMask = raw.waterMask;
    waterW = raw.waterW;
    waterH = raw.waterH;
    hasWaterMask = true;
    sampleWater = (u, v) => {
      const mx = Math.min(waterW - 1, Math.max(0, Math.floor(u * waterW)));
      const my = Math.min(waterH - 1, Math.max(0, Math.floor(v * waterH)));
      return waterMask[my * waterW + mx] === 1;
    };
  } else if (typeof masks.isWaterUV === 'function') {
    const ready = typeof masks.isWaterMaskReady === 'function' ? masks.isWaterMaskReady() : true;
    if (ready) {
      hasWaterMask = true;
      sampleWater = (u, v) => !!masks.isWaterUV(u, v);
    }
  }

  let hasOccMask = false;
  let occMask = null;
  let depthU16 = null;
  let depthW = 0;
  let depthH = 0;
  let sampleOcc = null;
  if (raw && raw.occMask && raw.depthW > 0 && raw.depthH > 0) {
    occMask = raw.occMask;
    depthW = raw.depthW;
    depthH = raw.depthH;
    if (raw.depthU16 && raw.depthU16.length >= depthW * depthH) {
      depthU16 = raw.depthU16;
    }
    hasOccMask = true;
    sampleOcc = (u, v) => {
      const mx = Math.min(depthW - 1, Math.max(0, Math.floor(u * depthW)));
      const my = Math.min(depthH - 1, Math.max(0, Math.floor(v * depthH)));
      return occMask[my * depthW + mx] === 1;
    };
  } else if (typeof masks.isOccludedUV === 'function') {
    hasOccMask = true;
    sampleOcc = (u, v) => !!masks.isOccludedUV(u, v);
  } else if (typeof masks.isOccludedAt === 'function') {
    const ready = typeof masks.hasDepthMap === 'function' ? masks.hasDepthMap() : true;
    if (ready) {
      hasOccMask = true;
      sampleOcc = (u, v) => !!masks.isOccludedAt(u, v, 1e9, 1, 1);
    }
  }

  const hasDepth = !!(occMask && depthU16 && depthW > 0 && depthH > 0);
  const hasDirectMasks = !!(waterMask || occMask);

  return {
    hasWaterMask,
    hasOccMask,
    hasDepth,
    hasDirectMasks,
    waterMask,
    waterW,
    waterH,
    occMask,
    depthU16,
    depthW,
    depthH,
    sampleWater,
    sampleOcc,
  };
}

const _xLutScratch = {
  cap: 0,
  uArr: null,
  wxWorldArr: null,
  bxBitArr: null,
  surfXArr: null,
  occXArr: null,
  waterXArr: null,
  prevRowNonRoad: null,
  curRowNonRoad: null,
};

function ensureXLutScratch(w) {
  if (_xLutScratch.cap < w) {
    const cap = Math.max(w, 1024);
    _xLutScratch.cap = cap;
    _xLutScratch.uArr = new Float64Array(cap);
    _xLutScratch.wxWorldArr = new Int32Array(cap);
    _xLutScratch.bxBitArr = new Uint8Array(cap);
    _xLutScratch.surfXArr = new Int32Array(cap);
    _xLutScratch.occXArr = new Int32Array(cap);
    _xLutScratch.waterXArr = new Int32Array(cap);
    _xLutScratch.prevRowNonRoad = new Uint8Array(cap);
    _xLutScratch.curRowNonRoad = new Uint8Array(cap);
  }
  return _xLutScratch;
}

/**
 * Pure, DOM-free 1:1 continuous phenology / snow / wetness pixel shader
 * (shared verbatim by the main thread and `season_worker.js`, guaranteeing
 * bit-identical output). Mutates `data` (RGBA Uint8ClampedArray, w x h) in place.
 */
export function shadeSeasonalPixels(data, w, h, normSeason, cov, mode, u0, v0, u1, v1, m, surfMap, surfW, surfH) {
  ensureNoiseLuts();
  const spec = parseSeasonSpec(normSeason);
  const ph = computePhenology(spec.doy, spec.wetness, cov);

  const wm = m.waterMask;
  const ww = m.waterW;
  const wh = m.waterH;
  const om = m.occMask;
  const d16 = m.depthU16;
  const dw = m.depthW;
  const dh = m.depthH;
  const hasDepth = m.hasDepth;

  const du = u1 - u0;
  const dv = v1 - v0;
  const invW = 1 / w;
  const invH = 1 / h;

  // World-space pixel stride for Z1/Overview-safe seamless Bayer 2x2 dithering
  const pxStepX = Math.max(1, Math.round((du * WORLD_W) / w));
  const pxStepY = Math.max(1, Math.round((dv * WORLD_H) / h));
  const invStepX = 1 / pxStepX;
  const invStepY = 1 / pxStepY;
  // Crisp 2x2 Bayer dithering at native L2/Z1 tile scale; smooth anti-aliased blending at overview scale
  // so low-zoom views (Fit / 0.1x / mobile dpr=2) never show coarse halftone dots.
  const fineDither = pxStepX <= 2;

  // Mode-calibrated luminance normalization & color tint multipliers
  const isDay = mode === 'day';
  const isSunset = mode === 'sunset';
  const isNight = mode === 'night';

  const invLumaScale = isNight ? (1 / 62) : (isSunset ? (1 / 120) : (1 / 145));
  const modeMulR = isNight ? 0.56 : (isSunset ? 0.98 : 1.0);
  const modeMulG = isNight ? 0.66 : (isSunset ? 0.86 : 1.0);
  const modeMulB = isNight ? 0.82 : (isSunset ? 0.88 : 1.0);

  // Foliage mix factors calibrated per lighting mode
  const seasonModeAtten = isNight ? 0.68 : (isSunset ? 0.86 : 1.0);
  const waterModeAtten = isNight ? 0.55 : (isSunset ? 0.72 : 1.0);

  const hasSnow = cov > 0.02;
  const hasWet = ph.wetness > 0.05;
  const isLegacySummer = spec.isLegacySummer;

  // Pre-unpack phenology scalars outside inner pixel loop
  const bareWinter = ph.bareWinter;
  const springGreen = ph.springGreen;
  const magnoliaAmt = ph.magnoliaAmt;
  const forsythiaAmt = ph.forsythiaAmt;
  const cherryAmt = ph.cherryAmt;
  const appleAmt = ph.appleAmt;
  const blossomAmt = ph.blossomAmt;
  const dandelionAmt = ph.dandelionAmt;
  const summerLush = ph.summerLush;
  const mowAmt = ph.mowAmt;
  const mowCycle = ph.mowCycle;
  const autumnEarly = ph.autumnEarly;
  const autumnPeak = ph.autumnPeak;
  const leafFall = ph.leafFall;
  const autumnTotal = ph.autumnTotal;
  const grassDormant = ph.grassDormant;
  const vineBud = ph.vineBud;
  const vineHarvest = ph.vineHarvest;
  const vineGold = ph.vineGold;
  const vineBare = ph.vineBare;
  const thawBias = ph.thawBias;
  const waterR = ph.waterR;
  const waterG = ph.waterG;
  const waterB = ph.waterB;
  const waterMixBase = ph.waterMix * waterModeAtten;
  const iceShimmer = ph.iceShimmer;
  const wetness = ph.wetness;

  // Snow melt threshold: lower cov or spring thaw exposes organic melt pockets
  const snowCoverageEff = hasSnow ? clamp01(cov * 1.12 - thawBias * 0.24) : 0;
  const meltPatchStrength = hasSnow
    ? clamp01((1 - Math.abs(cov - 0.45) * 1.6) * 0.75 + thawBias * 0.65)
    : 0;

  // Reuse pre-allocated X-axis coordinate lookup tables (zero typed-array allocation per tile)
  const xlut = ensureXLutScratch(w);
  const mayHaveElevatedRoad = u1 >= 0.459 && u0 <= 0.571 && v1 >= 0.479 && v0 <= 0.574;
  const needUArr = mayHaveElevatedRoad || (!om && m.hasOccMask) || (!wm && m.hasWaterMask);
  const uArr = needUArr ? xlut.uArr : null;
  const wxWorldArr = xlut.wxWorldArr;
  const bxBitArr = xlut.bxBitArr;
  const surfXArr = surfMap ? xlut.surfXArr : null;
  const occXArr = om ? xlut.occXArr : null;
  const waterXArr = wm ? xlut.waterXArr : null;
  let prevRowNonRoad = xlut.prevRowNonRoad;
  let curRowNonRoad = xlut.curRowNonRoad;
  for (let x = 0; x < w; x++) {
    const u = u0 + ((x + 0.5) * invW) * du;
    if (uArr) uArr[x] = u;
    const wxW = Math.floor(u * WORLD_W + 1e-6);
    wxWorldArr[x] = wxW;
    bxBitArr[x] = Math.floor(wxW * invStepX) & 1;
    if (surfXArr) surfXArr[x] = Math.min(surfW - 1, Math.max(0, Math.floor(u * surfW)));
    if (occXArr) occXArr[x] = Math.min(dw - 1, Math.max(0, Math.floor(u * dw)));
    if (waterXArr) waterXArr[x] = Math.min(ww - 1, Math.max(0, Math.floor(u * ww)));
    prevRowNonRoad[x] = 0;
    curRowNonRoad[x] = 0;
  }

  for (let y = 0; y < h; y++) {
    if (y > 0) {
      const tmpRow = prevRowNonRoad;
      prevRowNonRoad = curRowNonRoad;
      curRowNonRoad = tmpRow;
    }
    const v = v0 + ((y + 0.5) * invH) * dv;
    const rowOff = y * w;
    const wyWorld = Math.floor(v * WORLD_H + 1e-6);
    const byBit = (Math.floor(wyWorld * invStepY) & 1) << 1;
    const nRow512 = (wyWorld & 511) << 9;
    const nRow256 = (wyWorld & 255) << 8;

    const sy = surfMap ? Math.min(surfH - 1, Math.max(0, Math.floor(v * surfH))) : 0;
    const sRow = sy * surfW;
    const wRow = wm ? Math.min(wh - 1, Math.max(0, Math.floor(v * wh))) * ww : 0;
    const dy = om ? Math.min(dh - 1, Math.max(0, Math.floor(v * dh))) : 0;
    const oRow = om ? dy * dw : 0;

    for (let x = 0; x < w; x++) {
      const idx = (rowOff + x) << 2;
      if (data[idx + 3] === 0) {
        curRowNonRoad[x] = 0;
        continue;
      }

      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      let isOcc = false;
      let dx = 0;
      if (om) {
        dx = occXArr[x];
        isOcc = om[oRow + dx] === 1;
      } else if (m.hasOccMask) {
        isOcc = m.sampleOcc(uArr[x], v);
      }

      const surf = surfMap ? surfMap[sRow + surfXArr[x]] : SURF_OTHER;

      let isWater = surf === SURF_WATER;
      if (!isWater) {
        if (wm) {
          isWater = wm[wRow + waterXArr[x]] === 1;
        } else if (m.hasWaterMask) {
          isWater = m.sampleWater(uArr[x], v);
        } else if (isDay && !isOcc && isFallbackWaterRgb(r, g, b)) {
          isWater = true;
        }
      }

      const wxWorld = wxWorldArr[x];
      const bayer = BAYER_2X2[byBit | bxBitArr[x]];
      const nIdx512 = nRow512 | (wxWorld & 511);
      const nIdx256 = nRow256 | (wxWorld & 255);

      // ------------------------------------------------------------------
      // WATER: Seasonal Lake Zurich color & winter ice-crystal shimmer
      // ------------------------------------------------------------------
      if (isWater) {
        curRowNonRoad[x] = 1;
        if (isLegacySummer && !hasWet && !hasSnow) continue;
        const lumaW = 0.299 * r + 0.587 * g + 0.114 * b;
        const lumaRefW = Math.max(0.28, Math.min(1.40, lumaW * invLumaScale));
        let wr = waterR;
        let wg = waterG;
        let wb = waterB;
        let wMix = waterMixBase;

        // Wet / rainy overcast shifts lake water toward cooler muted slate
        if (hasWet) {
          const wt = wetness * 0.45;
          wr = wr + (72 - wr) * wt;
          wg = wg + (88 - wg) * wt;
          wb = wb + (108 - wb) * wt;
          wMix = Math.min(0.45, wMix + wetness * 0.14 * waterModeAtten);
        }

        let outWR = r + (wr * lumaRefW * modeMulR - r) * wMix;
        let outWG = g + (wg * lumaRefW * modeMulG - g) * wMix;
        let outWB = b + (wb * lumaRefW * modeMulB - b) * wMix;
        // Sunset alpenglow warm reflection cast across Lake Zurich deep water (#18)
        if (isSunset && !hasWet) {
          outWR = Math.min(255, outWR * 1.10 + 9);
          outWG = Math.min(255, outWG * 0.99 + 3);
          outWB = outWB * 0.89;
        }

        // Subtle winter ice-crystal sheen concentrated along cold sunlit/shallow water bands
        if (iceShimmer > 0.30 && !isNight) {
          const shimmerField = NOISE_MACRO[nIdx512] * 0.45 + NOISE_MESO[nIdx512] * 0.35 + NOISE_FINE[nIdx256] * 0.20;
          const isShallow = lumaRefW > 0.68;
          const glintThresh = (isShallow ? 0.72 : 0.84) - iceShimmer * 0.05;
          if (shimmerField > glintThresh) {
            const glintRamp = (shimmerField - glintThresh) * 10.0;
            const glintAlpha = fineDither ? (glintRamp > bayer ? 1 : 0) : clamp01(glintRamp);
            if (glintAlpha > 0) {
              const gMix = (isShallow ? 0.22 : 0.12) * iceShimmer * waterModeAtten * glintAlpha;
              outWR = outWR + (206 * modeMulR - outWR) * gMix;
              outWG = outWG + (226 * modeMulG - outWG) * gMix;
              outWB = outWB + (242 * modeMulB - outWB) * gMix;
            }
          }
        }

        data[idx] = outWR <= 0 ? 0 : (outWR >= 255 ? 255 : Math.round(outWR));
        data[idx + 1] = outWG <= 0 ? 0 : (outWG >= 255 ? 255 : Math.round(outWG));
        data[idx + 2] = outWB <= 0 ? 0 : (outWB >= 255 ? 255 : Math.round(outWB));
        continue;
      }

      // Winter Seebad outdoor pool cover (#9): Nov–Mar (bareWinter > 0.35 or snow), replace baked bright cyan pool water
      // inside Seebad Schooren UV [0.4050..0.4125, 0.7060..0.7162] with a weathered winter tarp / snow cover.
      if (!isLegacySummer && (bareWinter > 0.35 || hasSnow) && v >= 0.7060 && v <= 0.7162) {
        if (wxWorld >= 2831 && wxWorld <= 2885 && b > r + 18 && g > r + 10) {
          const rib = ((wxWorld + wyWorld) & 3) === 0 ? -9 : 5;
          let cr = (88 + rib) * modeMulR;
          let cg = (102 + rib) * modeMulG;
          let cb = (116 + rib) * modeMulB;
          if (hasSnow) {
            const pSnow = Math.min(0.88, cov * 0.96);
            cr += (216 * modeMulR - cr) * pSnow;
            cg += (224 * modeMulG - cg) * pSnow;
            cb += (234 * modeMulB - cb) * pSnow;
          }
          const cMix = hasSnow ? 1.0 : clamp01((bareWinter - 0.30) * 2.2);
          curRowNonRoad[x] = 1;
          data[idx] = Math.max(0, Math.min(255, Math.round(r + (cr - r) * cMix)));
          data[idx + 1] = Math.max(0, Math.min(255, Math.round(g + (cg - g) * cMix)));
          data[idx + 2] = Math.max(0, Math.min(255, Math.round(b + (cb - b) * cMix)));
          continue;
        }
      }

      // Night warm light protection: keep glowing building windows 100% untouched
      const isWarmLight = isNight && (r > b + 12) && (r >= 110);
      if (isWarmLight && isOcc) {
        curRowNonRoad[x] = 1;
        continue;
      }

      const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
      const chroma = maxC - minC;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      // Hybrid 1:1 active-tile surface classification
      const onElevRoad = isOcc && mayHaveElevatedRoad && isInElevatedRoadDeck(uArr[x], v);
      let cls = SURF_OTHER;
      if (isDay) {
        if (!isOcc) {
          if (g >= r + 3 && g >= b + 2 && luma >= 22) {
            cls = (surf === SURF_VINEYARD || surf === SURF_MEADOW) ? surf : SURF_GRASS;
          } else if (
            surf === SURF_BLOSSOM ||
            (r >= g + 8 && b >= g + 2 && r >= 135 && r >= b - 6 && (r - b) <= 64) ||
            (r >= 224 && g >= 204 && b >= 208 && r > g + 2 && b >= g)
          ) {
            cls = SURF_BLOSSOM;
          } else if (r > 145 && g > 125 && b < 95 && chroma > 42) {
            cls = SURF_OTHER; // preserve yellow crosswalks
          } else if (chroma <= 46 && luma >= 30 && luma <= 224) {
            cls = SURF_ROAD;
          }
        } else {
          if (g >= r + 3 && g >= b + 2 && luma >= 22) {
            cls = SURF_CANOPY;
          } else if (
            surf === SURF_BLOSSOM ||
            (r >= g + 8 && b >= g + 2 && r >= 135 && r >= b - 6 && (r - b) <= 64) ||
            (r >= 224 && g >= 204 && b >= 208 && r > g + 2 && b >= g)
          ) {
            cls = SURF_BLOSSOM;
          } else if (onElevRoad && chroma <= 46 && luma >= 30 && luma <= 224 && !(r > b + 12 && r > g + 4)) {
            let isDeckSurf = luma <= 136;
            if (!isDeckSurf && hasDepth) {
              const dIdx = oRow + dx;
              const dzDown = (dy + 1 < dh && om[dIdx + dw] === 1) ? (d16[dIdx] - d16[dIdx + dw]) : -999;
              const dzUp = (dy > 0 && om[dIdx - dw] === 1) ? (d16[dIdx - dw] - d16[dIdx]) : -999;
              isDeckSurf = (dzDown >= -16 && dzDown <= 28) || (dzUp >= -16 && dzUp <= 28);
            } else if (!hasDepth) {
              isDeckSurf = true;
            }
            if (isDeckSurf) cls = SURF_ROAD;
          } else if (hasDepth) {
            if (luma >= 34 && luma <= 244) {
              const dIdx = oRow + dx;
              const dzDown = (dy + 1 < dh && om[dIdx + dw] === 1) ? (d16[dIdx] - d16[dIdx + dw]) : -999;
              const dzUp = (dy > 0 && om[dIdx - dw] === 1) ? (d16[dIdx - dw] - d16[dIdx]) : -999;
              const isFrontSlope = (dzDown >= 1 && dzDown <= 26) || (dzUp >= 1 && dzUp <= 26);
              const isStrongTerra = (r > b + 20 && r > g + 6 && r >= 86);
              const isHorizTerra = dzDown === 0 && dzUp === 0 && r > b + 28 && r > g + 10 && r >= 86;
              const isBackTerra = (isStrongTerra && ((dzDown >= -18 && dzDown <= -1) || (dzUp >= -18 && dzUp <= -1)))
                || isHorizTerra;
              if (isFrontSlope) {
                if (r > b + 6 && r >= g) cls = SURF_ROOF_TERRA;
                else if (chroma <= 52) cls = SURF_ROOF_FLAT;
              } else if (isBackTerra) {
                cls = SURF_ROOF_TERRA;
              }
            }
          } else if (r >= 120 && r > b + 20 && r > g + 5 && g > b + 5 && luma >= 92 && luma <= 218) {
            cls = SURF_ROOF_TERRA;
          }
        }
      } else if (isSunset) {
        if (!isOcc) {
          if (r > 140 && g > 110 && b < 85 && chroma > 40) {
            cls = SURF_OTHER; // preserve yellow crosswalks
          } else if (surf === SURF_BLOSSOM) {
            cls = SURF_BLOSSOM;
          } else if (surf === SURF_VINEYARD || surf === SURF_MEADOW) {
            cls = surf;
          } else if ((g >= r + 2 && g >= b + 6 && luma >= 20) || surf === SURF_GRASS) {
            cls = SURF_GRASS;
          } else if (surf === SURF_ROAD && luma >= 22) {
            cls = SURF_ROAD;
          }
        } else {
          if (surf === SURF_BLOSSOM) {
            cls = SURF_BLOSSOM;
          } else if (surf === SURF_CANOPY || (g >= r + 2 && g >= b + 6 && luma >= 20)) {
            cls = SURF_CANOPY;
          } else if (onElevRoad && surf === SURF_ROAD && luma >= 22) {
            cls = SURF_ROAD;
          } else if (surf === SURF_ROOF_TERRA || (surf === SURF_ROOF_FLAT && chroma <= 54 && luma >= 28)) {
            if (hasDepth) {
              const dIdx = oRow + dx;
              const dzDown = (dy + 1 < dh && om[dIdx + dw] === 1) ? (d16[dIdx] - d16[dIdx + dw]) : -999;
              const dzUp = (dy > 0 && om[dIdx - dw] === 1) ? (d16[dIdx - dw] - d16[dIdx]) : -999;
              const maxSlope = surf === SURF_ROOF_TERRA ? 26 : 22;
              const minSlope = surf === SURF_ROOF_TERRA ? -18 : 1;
              if ((dzDown >= minSlope && dzDown <= maxSlope && dzDown !== 0)
                || (dzUp >= minSlope && dzUp <= maxSlope && dzUp !== 0)
                || (surf === SURF_ROOF_TERRA && dzDown === 0 && dzUp === 0)) {
                cls = surf;
              }
            } else {
              cls = surf;
            }
          }
        }
      } else {
        // Night mode: authoritative day-reference surfaceClass gated by 6992x3073 isOcc + 1:1 depth roof slope
        if (!isOcc) {
          if (surf === SURF_GRASS || surf === SURF_VINEYARD || surf === SURF_MEADOW) cls = surf;
          else if (surf === SURF_ROAD) cls = SURF_ROAD;
          else if (surf === SURF_BLOSSOM) cls = SURF_BLOSSOM;
        } else {
          if (surf === SURF_CANOPY) cls = SURF_CANOPY;
          else if (surf === SURF_BLOSSOM) cls = SURF_BLOSSOM;
          else if (onElevRoad && surf === SURF_ROAD) cls = SURF_ROAD;
          else if (surf === SURF_ROOF_TERRA || surf === SURF_ROOF_FLAT) {
            if (hasDepth) {
              const dIdx = oRow + dx;
              const dzDown = (dy + 1 < dh && om[dIdx + dw] === 1) ? (d16[dIdx] - d16[dIdx + dw]) : -999;
              const dzUp = (dy > 0 && om[dIdx - dw] === 1) ? (d16[dIdx - dw] - d16[dIdx]) : -999;
              const maxSlope = surf === SURF_ROOF_TERRA ? 26 : 22;
              const minSlope = surf === SURF_ROOF_TERRA ? -18 : 1;
              if ((dzDown >= minSlope && dzDown <= maxSlope && dzDown !== 0)
                || (dzUp >= minSlope && dzUp <= maxSlope && dzUp !== 0)
                || (surf === SURF_ROOF_TERRA && dzDown === 0 && dzUp === 0)) {
                cls = surf;
              }
            } else {
              cls = surf;
            }
          }
        }
      }

      // Record 1:1 pixel-exact non-road flag for razor-sharp 1-2px curbside winter snowdrifts (zero 8x8 surfMap blocks!)
      curRowNonRoad[x] = cls === SURF_ROAD ? 0 : 1;

      if (cls === SURF_OTHER) continue;

      const lumaRef = Math.max(0.24, Math.min(1.45, luma * invLumaScale));
      const nMacro = NOISE_MACRO[nIdx512];
      const nMeso = NOISE_MESO[nIdx512];
      const nCrown = NOISE_CROWN[nIdx512];
      const nFine = NOISE_FINE[nIdx256];

      let outR = r;
      let outG = g;
      let outB = b;
      let modified = false;

      // ------------------------------------------------------------------
      // STAGE 1: Continuous Day-of-Year Phenology (Vegetation, Vineyards, Meadows)
      // Skipped only for legacy 'summer' no-op snow-only calls.
      // ------------------------------------------------------------------
      if (!isLegacySummer) {
        if (cls === SURF_VINEYARD) {
          // Kilchberg vineyards (Schlimberg, Weinberg, Schwelle):
          // Distinguish dark vine rows (lower luma) from inter-row turf strips (higher luma)
          const isVineRow = lumaRef < 0.66;
          if (vineBare > 0.04) {
            // Bare pruned winter trellises + dormant earth/straw inter-rows
            const tr = (isVineRow ? (94 + nFine * 18) : (126 + nMeso * 16)) * lumaRef * modeMulR;
            const tg = (isVineRow ? (80 + nFine * 14) : (112 + nMeso * 12)) * lumaRef * modeMulG;
            const tb = (isVineRow ? (68 + nFine * 10) : (84 + nMeso * 10)) * lumaRef * modeMulB;
            const mix = vineBare * (isVineRow ? 0.88 : 0.82) * seasonModeAtten;
            outR += (tr - outR) * mix;
            outG += (tg - outG) * mix;
            outB += (tb - outB) * mix;
            modified = true;
          }
          if (vineBud > 0.04) {
            // Spring tender pale lime-yellow vine shoots emerging along dark rows
            const tr = (isVineRow ? 144 : 128) * lumaRef * modeMulR;
            const tg = (isVineRow ? 218 : 212) * lumaRef * modeMulG;
            const tb = (isVineRow ? 66 : 70) * lumaRef * modeMulB;
            const mix = vineBud * (isVineRow ? 0.66 : 0.46) * seasonModeAtten;
            outR += (tr - outR) * mix;
            outG += (tg - outG) * mix;
            outB += (tb - outB) * mix;
            modified = true;
          }
          if (summerLush > 0.08) {
            // Summer lush dark-green vineyard rows contrasted against sunlit inter-row turf
            const tr = (isVineRow ? 46 : 92) * lumaRef * modeMulR;
            const tg = (isVineRow ? 116 : 156) * lumaRef * modeMulG;
            const tb = (isVineRow ? 38 : 54) * lumaRef * modeMulB;
            const mix = summerLush * (isVineRow ? 0.34 : 0.16) * seasonModeAtten;
            outR += (tr - outR) * mix;
            outG += (tg - outG) * mix;
            outB += (tb - outB) * mix;
            modified = true;
          }
          if (vineHarvest > 0.04) {
            // September veraison & harvest: warm chartreuse rows + burgundy Pinot Noir grape accents
            const hasGrape = isVineRow && nFine > 0.68 && (fineDither ? ((nFine - 0.68) * 3.8 > bayer) : nFine > 0.78);
            const tr = (hasGrape ? 124 : (isVineRow ? 176 : 164)) * lumaRef * modeMulR;
            const tg = (hasGrape ? 44 : (isVineRow ? 182 : 168)) * lumaRef * modeMulG;
            const tb = (hasGrape ? 92 : (isVineRow ? 54 : 68)) * lumaRef * modeMulB;
            const mix = vineHarvest * (hasGrape ? 0.82 : 0.56) * seasonModeAtten;
            outR += (tr - outR) * mix;
            outG += (tg - outG) * mix;
            outB += (tb - outB) * mix;
            modified = true;
          }
          if (vineGold > 0.04) {
            // Peak October Lake Zurich vineyard blaze: glowing golden-ochre, copper-amber & Pinot Noir burgundy rows
            const goldShift = nMeso * 0.68 + nFine * 0.32;
            const isBurgundy = isVineRow && nMacro > 0.56 && goldShift > 0.68 && (fineDither ? ((goldShift - 0.68) * 3.8 > bayer) : goldShift > 0.76);
            const isCopper = !isBurgundy && goldShift > 0.58 && (fineDither ? ((goldShift - 0.58) * 3.2 > bayer) : goldShift > 0.68);
            const tr = (isVineRow ? (isBurgundy ? 158 : (isCopper ? 206 : 238)) : 180) * lumaRef * modeMulR;
            const tg = (isVineRow ? (isBurgundy ? 44 : (isCopper ? 112 : 188)) : 148) * lumaRef * modeMulG;
            const tb = (isVineRow ? (isBurgundy ? 66 : (isCopper ? 24 : 26)) : 58) * lumaRef * modeMulB;
            const mix = vineGold * (isVineRow ? 0.86 : 0.58) * seasonModeAtten;
            outR += (tr - outR) * mix;
            outG += (tg - outG) * mix;
            outB += (tb - outB) * mix;
            modified = true;
          }
        } else if (cls === SURF_GRASS || cls === SURF_MEADOW) {
          // 1. Winter/late-Nov dormant straw-olive turf
          if (grassDormant > 0.04) {
            const tr = (118 + nMeso * 18) * lumaRef * modeMulR;
            const tg = (106 + nMeso * 14) * lumaRef * modeMulG;
            const tb = (80 + nMeso * 10) * lumaRef * modeMulB;
            const mix = grassDormant * 0.84 * seasonModeAtten;
            outR += (tr - outR) * mix;
            outG += (tg - outG) * mix;
            outB += (tb - outB) * mix;
            modified = true;
          }
          // 2. Spring luminous fresh light green + Löwenzahn (dandelion/cowslip) meadow wildflower clusters
          if (springGreen > 0.04) {
            const tr = (122 + nMeso * 10) * lumaRef * modeMulR;
            const tg = (216 + nMeso * 8) * lumaRef * modeMulG;
            const tb = (64 + nMeso * 8) * lumaRef * modeMulB;
            const mix = springGreen * 0.48 * seasonModeAtten;
            outR += (tr - outR) * mix;
            outG += (tg - outG) * mix;
            outB += (tb - outB) * mix;
            modified = true;
          }
          // Spring Löwenzahn (dandelion/cowslip) wildflower speckles strictly on SURF_MEADOW open pastures (never on snow!)
          if (cls === SURF_MEADOW && dandelionAmt > 0.06 && (!hasSnow || cov < 0.12) && lumaRef > 0.50) {
            const meadowPatch = nMacro * 0.48 + nMeso * 0.52;
            if (meadowPatch > 0.50) {
              const patchStrength = Math.min(1, (meadowPatch - 0.50) * 5.0);
              // Crisp 1-2px world-coordinate speckled flower hash so green grass shows cleanly between blossoms
              const cellH = hash2i(wxWorld >> 1, wyWorld >> 1, 0x6b2f);
              const subH = hash2i(wxWorld, wyWorld, 0x91d3) & 0xff;
              const isCluster = (cellH & 0xff) > 206;
              const isSpeck = isCluster && (fineDither ? (subH > 118) : true);
              if (isSpeck) {
                const isBright = (cellH & 0x300) === 0;
                const dScale = Math.min(1.05, 0.80 + lumaRef * 0.22);
                const dr = (isBright ? 250 : 234) * dScale * modeMulR;
                const dg = (isBright ? 220 : 194) * dScale * modeMulG;
                const db = (isBright ? 58 : 40) * dScale * modeMulB;
                const ovScale = fineDither ? 1.0 : 0.45;
                const dMix = dandelionAmt * patchStrength * ovScale * (isNight ? 0.22 : (isSunset ? 0.42 : 0.52));
                outR += (dr - outR) * dMix;
                outG += (dg - outG) * dMix;
                outB += (db - outB) * dMix;
                modified = true;
              }
            }
          }
          // 3. Summer mown meadows & subtle clover/wildflower tints (Stockengut / western ridge / Sanatorium open pastures)
          if (cls === SURF_MEADOW && (mowAmt > 0.06 || summerLush > 0.08)) {
            let parcelAlpha = 0;
            if (mowAmt > 0.06) {
              // Smooth non-wrapping parcel mask shifted by mowing cycle (zero % 1 wrap seam!)
              const mShiftX = (wxWorld + mowCycle * 173) & 511;
              const mShiftY = ((wyWorld + mowCycle * 97) & 511) << 9;
              const parcelField = NOISE_MACRO[mShiftY | mShiftX] * 0.74 + nMeso * 0.26;
              const parcelEdge = (parcelField - 0.44) * 7.5;
              parcelAlpha = fineDither ? (parcelEdge > bayer ? 1 : 0) : clamp01(parcelEdge);
              if (parcelAlpha > 0) {
                // Crisp 1.8m-wide isometric hay-mowing swaths & subtle golden windrows
                const diag = wxWorld + wyWorld * 2;
                const isLightSwath = ((diag >> 4) & 1) === 0;
                const isHayWindrow = (diag & 31) <= 1 && nFine > 0.32;
                const tr = (isHayWindrow ? 218 : (isLightSwath ? 186 : 148)) * lumaRef * modeMulR;
                const tg = (isHayWindrow ? 188 : (isLightSwath ? 198 : 172)) * lumaRef * modeMulG;
                const tb = (isHayWindrow ? 88 : (isLightSwath ? 82 : 68)) * lumaRef * modeMulB;
                const mix = mowAmt * (isHayWindrow ? 0.56 : 0.42) * seasonModeAtten * parcelAlpha;
                outR += (tr - outR) * mix;
                outG += (tg - outG) * mix;
                outB += (tb - outB) * mix;
                modified = true;
              }
            }
            // Subtle summer meadow white-clover & wildflower tints on unmown pasture margins
            if (summerLush > 0.08 && parcelAlpha < 0.5 && lumaRef > 0.52 && nMeso > 0.54 && nFine > 0.76) {
              const clRamp = (nFine - 0.76) * 5.5;
              const clAlpha = fineDither ? (clRamp > bayer ? 1 : 0) : clamp01(clRamp * 0.65);
              if (clAlpha > 0) {
                const isLilac = nCrown > 0.66;
                const cr = (isLilac ? 226 : 246) * modeMulR;
                const cg = (isLilac ? 204 : 244) * modeMulG;
                const cb = (isLilac ? 236 : 212) * modeMulB;
                const cMix = summerLush * 0.46 * seasonModeAtten * clAlpha;
                outR += (cr - outR) * cMix;
                outG += (cg - outG) * cMix;
                outB += (cb - outB) * cMix;
                modified = true;
              }
            }
          }
          // 4. Autumn grass warming (early olive-gold -> peak ochre -> damp Nov)
          if (autumnTotal > 0.04) {
            const warmT = clamp01(autumnEarly * 0.55 + autumnPeak * 0.95 + leafFall * 0.55);
            const tr = (176 + nMeso * 18) * lumaRef * modeMulR;
            const tg = (154 - autumnPeak * 10 + nMeso * 12) * lumaRef * modeMulG;
            const tb = (66 - autumnPeak * 6 + nMeso * 8) * lumaRef * modeMulB;
            const mix = warmT * 0.56 * seasonModeAtten;
            outR += (tr - outR) * mix;
            outG += (tg - outG) * mix;
            outB += (tb - outB) * mix;
            modified = true;
          }
          // 5. Subtle fallen golden/amber leaf carpets on SURF_GRASS near deciduous groves (peak autumn & leaf-fall)
          const fallenCarpetAmt = clamp01(autumnPeak * 0.68 + leafFall);
          if (fallenCarpetAmt > 0.12 && cls === SURF_GRASS && nMacro >= 0.22) {
            const nearCanopy = !!(om && (
              (dx > 0 && om[oRow + dx - 1] === 1)
              || (dx + 1 < dw && om[oRow + dx + 1] === 1)
              || (dy > 0 && om[oRow - dw + dx] === 1)
              || (dy + 1 < dh && om[oRow + dw + dx] === 1)
            ));
            const litterField = nCrown * 0.52 + nFine * 0.48 + (nearCanopy ? 0.10 : 0);
            const litterThresh = 0.62;
            if (litterField > litterThresh) {
              const litterRamp = (litterField - litterThresh) * 5.2;
              const litterAlpha = fineDither ? (litterRamp > bayer ? 1 : 0) : clamp01(litterRamp * 0.72);
              if (litterAlpha > 0) {
                const lMix = fallenCarpetAmt * (nearCanopy ? 0.56 : 0.44) * seasonModeAtten * litterAlpha;
                const isRust = nMeso > 0.56;
                const isGold = nMeso < 0.34;
                const lr = (isGold ? 232 : (isRust ? 186 : 216)) * lumaRef * modeMulR;
                const lg = (isGold ? 178 : (isRust ? 96 : 148)) * lumaRef * modeMulG;
                const lb = (isGold ? 34 : (isRust ? 32 : 36)) * lumaRef * modeMulB;
                outR += (lr - outR) * lMix;
                outG += (lg - outG) * lMix;
                outB += (lb - outB) * lMix;
                modified = true;
              }
            }
          }
        } else if (cls === SURF_CANOPY || cls === SURF_BLOSSOM) {
          // Determine per-tree-crown species using grove-coherent macro noise + cool blue-green midtones (never dark shadows!)
          const isConifer = cls === SURF_CANOPY && (nMacro < 0.24 || (b > r + 8 && luma >= 44 && luma < 110));

          if (isConifer) {
            // Evergreens stay deep alpine spruce/pine year-round, with crisp frosted silver-teal tips in winter
            if (bareWinter > 0.08 || autumnTotal > 0.08) {
              const coldT = bareWinter;
              const frostTip = (coldT > 0.25 && lumaRef > 0.62 && nFine > 0.54) ? clamp01((lumaRef - 0.62) * 2.4) * coldT : 0;
              const tr = (47 - coldT * 4 + frostTip * 52) * lumaRef * modeMulR;
              const tg = (104 - coldT * 22 + frostTip * 54) * lumaRef * modeMulG;
              const tb = (62 + coldT * 10 + frostTip * 58) * lumaRef * modeMulB;
              const mix = Math.max(bareWinter * 0.72, autumnTotal * 0.48) * seasonModeAtten;
              outR += (tr - outR) * mix;
              outG += (tg - outG) * mix;
              outB += (tb - outB) * mix;
              modified = true;
            }
          } else {
            // Deciduous tree crown!
            // Assign coherent species index (0: Birch/Linden, 1: Beech, 2: Oak/Chestnut, 3: Maple/Cherry)
            const speciesVal = clamp01(nMacro * 0.48 + nCrown * 0.52);
            const isBirch = speciesVal < 0.32;
            const isOak = speciesVal >= 0.56 && speciesVal < 0.78;

            // Baked pink blossoms outside spring blossom window become normal foliage/twigs
            if (cls === SURF_BLOSSOM && blossomAmt < 0.55) {
              const greenBack = (1 - blossomAmt / 0.55) * (1 - bareWinter) * (1 - autumnPeak * 0.7);
              if (greenBack > 0.05) {
                const tr = 88 * lumaRef * modeMulR;
                const tg = 152 * lumaRef * modeMulG;
                const tb = 62 * lumaRef * modeMulB;
                const mix = greenBack * 0.88 * seasonModeAtten;
                outR += (tr - outR) * mix;
                outG += (tg - outG) * mix;
                outB += (tb - outB) * mix;
                modified = true;
              }
            }

            // A. Spring fresh lime-emerald flush & staggered garden blossoms (Magnolia -> Cherry -> Apple + Forsythia)
            if (springGreen > 0.04 && cls === SURF_CANOPY) {
              const tr = (100 + nMeso * 14) * lumaRef * modeMulR;
              const tg = (202 + nMeso * 12) * lumaRef * modeMulG;
              const tb = (60 + nMeso * 8) * lumaRef * modeMulB;
              const mix = springGreen * 0.45 * seasonModeAtten;
              outR += (tr - outR) * mix;
              outG += (tg - outG) * mix;
              outB += (tb - outB) * mix;
              modified = true;
            }

            // A2. Summer sunlit canopy crown depth (lush sunlit emerald top vs deeper cool shade)
            if (summerLush > 0.08 && cls === SURF_CANOPY) {
              const crownLit = lumaRef > 0.76 ? 1 : (lumaRef < 0.48 ? -1 : 0);
              if (crownLit !== 0) {
                const tr = (crownLit > 0 ? 112 : 42) * lumaRef * modeMulR;
                const tg = (crownLit > 0 ? 186 : 96) * lumaRef * modeMulG;
                const tb = (crownLit > 0 ? 58 : 48) * lumaRef * modeMulB;
                const mix = summerLush * 0.20 * seasonModeAtten;
                outR += (tr - outR) * mix;
                outG += (tg - outG) * mix;
                outB += (tb - outB) * mix;
                modified = true;
              }
            }

            if ((blossomAmt > 0.08 || forsythiaAmt > 0.08) && cls === SURF_CANOPY && lumaRef > 0.38) {
              // Staggered garden orchard blossoms: magnolia, cherry/sakura, apple/pear + golden forsythia garden shrubs
              const blossomField = nCrown * 0.72 + nFine * 0.28;
              let waveStrength = 0;
              let bType = 0; // 0: cherry pink, 1: magnolia creamy-rose, 2: apple white-blush, 3: golden forsythia
              if (nMacro < 0.36 && magnoliaAmt > 0.08) {
                waveStrength = magnoliaAmt;
                bType = 1;
              } else if (nMacro > 0.66 && appleAmt > 0.08) {
                waveStrength = appleAmt;
                bType = 2;
              } else if (forsythiaAmt > 0.08 && nMacro >= 0.49 && nMacro <= 0.55 && nCrown < 0.20 && lumaRef > 0.62) {
                // Subtle speckled golden Swiss forsythia accents on sunlit garden-shrub edges (never blotching tall crowns)
                const isShrubEdge = !!(om && (
                  (dx > 0 && om[oRow + dx - 1] === 0)
                  || (dx + 1 < dw && om[oRow + dx + 1] === 0)
                  || (dy + 1 < dh && om[oRow + dw + dx] === 0)
                ));
                const fHash = hash2i(wxWorld >> 1, wyWorld >> 1, 0x3a91) & 0xff;
                if (isShrubEdge && fHash > 168) {
                  waveStrength = forsythiaAmt * 0.58;
                  bType = 3;
                }
              } else if (cherryAmt > 0.08) {
                waveStrength = cherryAmt;
                bType = 0;
              }
              const thresh = bType === 3 ? 0.0 : (0.68 - waveStrength * 0.09);
              if (waveStrength > 0.08 && (bType === 3 || blossomField > thresh)) {
                const rimRamp = bType === 3 ? 1.0 : ((blossomField - thresh) * 14.0);
                const rimAlpha = fineDither ? (rimRamp > bayer ? 1 : 0) : clamp01(rimRamp);
                if (rimAlpha > 0) {
                  const petalVal = lumaRef + (nFine - 0.5) * 0.26;
                  let pr; let pg; let pb;
                  if (bType === 3) {
                    // Golden Forsythia: vivid Swiss spring yellow-gold garden shrub blossoms
                    if (petalVal > 0.84) { pr = 254; pg = 228; pb = 62; }
                    else if (petalVal > 0.62) { pr = 246; pg = 202; pb = 32; }
                    else { pr = 218; pg = 166; pb = 22; }
                  } else if (bType === 1) {
                    // Magnolia: creamy porcelain white + soft rose-magenta base
                    if (petalVal > 0.88) { pr = 255; pg = 248; pb = 250; }
                    else if (petalVal > 0.62) { pr = 248; pg = 216; pb = 234; }
                    else { pr = 224; pg = 152; pb = 188; }
                  } else if (bType === 2) {
                    // Apple/pear blossom: crisp orchard white with delicate blush shadow
                    if (petalVal > 0.86) { pr = 255; pg = 252; pb = 250; }
                    else if (petalVal > 0.60) { pr = 252; pg = 236; pb = 240; }
                    else { pr = 234; pg = 194; pb = 204; }
                  } else {
                    // Cherry/sakura: sunlit pale-pink -> mid sakura -> shaded rose
                    if (petalVal > 0.90) { pr = 255; pg = 238; pb = 245; }
                    else if (petalVal > 0.64) { pr = 251; pg = 207; pb = 232; }
                    else { pr = 244; pg = 143; pb = 182; }
                  }
                  const bScale = Math.min(1.06, 0.78 + lumaRef * 0.24);
                  const bMix = waveStrength * rimAlpha * (isNight ? 0.58 : (isSunset ? 0.80 : 0.92));
                  outR += (pr * bScale * modeMulR - outR) * bMix;
                  outG += (pg * bScale * modeMulG - outG) * bMix;
                  outB += (pb * bScale * modeMulB - outB) * bMix;
                  modified = true;
                }
              }
            }

            // B. Early autumn yellowing (birch/linden turn first; oaks stay olive-green)
            if (autumnEarly > 0.04) {
              const turnFactor = isBirch ? 1.0 : (isOak ? 0.22 : 0.55);
              const eMix = autumnEarly * turnFactor * (cls === SURF_BLOSSOM ? 0.85 : 0.62) * seasonModeAtten;
              if (eMix > 0.03) {
                const tr = (isBirch ? 228 : 172) * lumaRef * modeMulR;
                const tg = (isBirch ? 192 : 170) * lumaRef * modeMulG;
                const tb = (isBirch ? 34 : 46) * lumaRef * modeMulB;
                outR += (tr - outR) * eMix;
                outG += (tg - outG) * eMix;
                outB += (tb - outB) * eMix;
                modified = true;
              }
            }

            // C. Peak autumn: coherent per-tree-species palette (zero split-colored trees!)
            if (autumnPeak > 0.04) {
              const hueField = clamp01(speciesVal * 0.90 + nMeso * 0.06 + nFine * 0.04);
              const hPos = Math.max(0, Math.min(2.999, ((hueField - 0.14) / 0.72) * 3.0));
              const idx0 = Math.floor(hPos);
              const idx1 = idx0 < 3 ? idx0 + 1 : 3;
              const frac = hPos - idx0;
              let pr0; let pg0; let pb0;
              if (fineDither) {
                const pal = frac > bayer ? AUTUMN_CANOPY_PALETTE[idx1] : AUTUMN_CANOPY_PALETTE[idx0];
                pr0 = pal[0]; pg0 = pal[1]; pb0 = pal[2];
              } else {
                const p0 = AUTUMN_CANOPY_PALETTE[idx0];
                const p1 = AUTUMN_CANOPY_PALETTE[idx1];
                pr0 = p0[0] + (p1[0] - p0[0]) * frac;
                pg0 = p0[1] + (p1[1] - p0[1]) * frac;
                pb0 = p0[2] + (p1[2] - p0[2]) * frac;
              }
              const tr = pr0 * lumaRef * modeMulR;
              const tg = pg0 * lumaRef * modeMulG;
              const tb = pb0 * lumaRef * modeMulB;
              const pMix = autumnPeak * (cls === SURF_BLOSSOM ? 0.92 : 0.80) * seasonModeAtten;
              outR += (tr - outR) * pMix;
              outG += (tg - outG) * pMix;
              outB += (tb - outB) * pMix;
              modified = true;
            }

            // D. Leaf-fall & bare branches (late Oct -> Nov -> Jan-Feb -> early Mar)
            // Birch/maple shed early; oaks hold russet marcescent leaves slightly longer
            const speciesBare = clamp01(
              bareWinter * (isOak ? 0.92 : 1.0)
              + leafFall * (isBirch ? 0.65 : (isOak ? 0.18 : 0.42))
            );
            if (speciesBare > 0.04) {
              // Subtle twig-lattice contrast via fine noise + Bayer dither so bare crowns read as branches
              const twigPattern = nMeso * 0.65 + nFine * 0.35;
              const isDarkBranch = twigPattern < 0.42 && (fineDither ? ((0.42 - twigPattern) * 3.0 > bayer) : twigPattern < 0.30);
              const twigShade = (lumaRef < 0.55 ? 0.84 : 1.0) * (isDarkBranch ? 0.80 : 1.04);
              // Hold a hint of dry russet-umber on late-autumn oaks
              const russetHint = (isOak && leafFall > 0.2) ? leafFall * 22 : 0;
              const tr = (102 + twigPattern * 22 + russetHint) * lumaRef * twigShade * modeMulR;
              const tg = (90 + twigPattern * 12 + russetHint * 0.45) * lumaRef * twigShade * modeMulG;
              const tb = (84 + (1 - twigPattern) * 14) * lumaRef * twigShade * modeMulB;
              const bMix = speciesBare * (cls === SURF_BLOSSOM ? 0.96 : 0.88) * seasonModeAtten;
              outR += (tr - outR) * bMix;
              outG += (tg - outG) * bMix;
              outB += (tb - outB) * bMix;
              modified = true;
            }
          }
        }
      }

      // ------------------------------------------------------------------
      // STAGE 2: Weather-Consistent Surface Wetness (Rain / Wet Overcast / Melt)
      // Darkens & cools asphalt roads with subtle specular sky-glint pixels,
      // deepens wet clay/slate roofs, and slightly dampens grass/vineyards.
      // ------------------------------------------------------------------
      if (hasWet) {
        if (cls === SURF_ROAD) {
          // Realistic dark damp Swiss asphalt + subtle overcast specular micro-glints
          // (preserves crisp white lane markings & shaded contrast without milky pale-blue wash)
          const markKeep = isDay ? smoothstep(155, 200, luma) : (isSunset ? smoothstep(130, 175, luma) : smoothstep(75, 110, luma));
          const wetAmt = wetness * (1 - markKeep * 0.78);
          const damp = 1 - wetAmt * (isNight ? 0.10 : 0.14);
          outR = outR * damp;
          outG = outG * (damp + wetAmt * 0.014);
          outB = outB * (damp + wetAmt * 0.042);
          if (lumaRef > 0.52 && nFine > 0.72) {
            const glintRamp = (nFine - 0.72) * 4.2;
            const glintAlpha = fineDither ? (glintRamp > bayer ? 1 : 0) : clamp01(glintRamp * 0.65);
            if (glintAlpha > 0) {
              const glintMix = wetAmt * glintAlpha * (isNight ? 0.09 : 0.12);
              outR += (150 * modeMulR - outR) * glintMix;
              outG += (166 * modeMulG - outG) * glintMix;
              outB += (188 * modeMulB - outB) * glintMix;
            }
          }
          modified = true;
        } else if (cls === SURF_ROOF_TERRA || cls === SURF_ROOF_FLAT) {
          const damp = 1 - wetness * 0.15;
          outR = outR * damp;
          outG = outG * damp;
          outB = outB * (damp + wetness * 0.04);
          modified = true;
        } else if (cls === SURF_GRASS || cls === SURF_MEADOW || cls === SURF_VINEYARD) {
          const damp = 1 - wetness * 0.09;
          outR = outR * damp;
          outG = outG * (damp + wetness * 0.02);
          outB = outB * (damp + wetness * 0.03);
          modified = true;
        }
      }

      // ------------------------------------------------------------------
      // STAGE 3: Continuous Snow Cover & Organic Melting Patches (cov > 0.02)
      // Smoothly scales from delicate frost rime through patchy melting drifts
      // (revealing damp ground/tiles with crisp Bayer borders) to full alpine snow.
      // ------------------------------------------------------------------
      if (hasSnow) {
        const tL = Math.max(0, Math.min(1, (lumaRef - 0.22) / 1.08));
        const meltField = nMacro * 0.62 + nMeso * 0.38;
        // Local effective snow cover modulated by organic melt pockets
        const localPatchDelta = (meltField - 0.50) * meltPatchStrength * 0.85;
        const localCov = clamp01(snowCoverageEff + localPatchDelta);

        let sr = -1;
        let sg = -1;
        let sb = -1;
        let sMix = 0;

        if (localCov <= 0.14 && meltPatchStrength > 0.22 && cov > 0.20) {
          // Melted patch: damp dark thaw-melt edge on exposed grass/roof/road
          if (cls === SURF_GRASS || cls === SURF_MEADOW || cls === SURF_VINEYARD || cls === SURF_ROAD) {
            outR *= 0.86;
            outG *= 0.87;
            outB *= 0.90;
            modified = true;
          }
        } else if (cov <= 0.45) {
          // Light frost rime & early/melting snow patches — smooth organic transitions
          // (no binary 50% checkerboard polka dots across meadows/roofs!)
          const frostAmt = Math.min(1, localCov / 0.45);
          if (cls === SURF_GRASS || cls === SURF_MEADOW || cls === SURF_VINEYARD) {
            const patchMask = smoothstep(0.06, 0.28, localCov);
            if (patchMask > 0.02) {
              const ditherEdge = fineDither ? (0.88 + (patchMask > bayer ? 0.12 : -0.06)) : 1.0;
              sr = (190 + tL * 48) * modeMulR;
              sg = (202 + tL * 40) * modeMulG;
              sb = (216 + tL * 28) * modeMulB;
              sMix = (0.10 + frostAmt * 0.36) * (0.62 + tL * 0.42) * patchMask * ditherEdge;
            }
          } else if (cls === SURF_ROOF_TERRA || cls === SURF_ROOF_FLAT) {
            const patchMask = smoothstep(0.08, 0.30, localCov);
            if (patchMask > 0.02) {
              const ditherEdge = fineDither ? (0.90 + (patchMask > bayer ? 0.10 : -0.05)) : 1.0;
              sr = (212 + tL * 32) * modeMulR;
              sg = (214 + tL * 30) * modeMulG;
              sb = (220 + tL * 26) * modeMulB;
              sMix = (0.08 + frostAmt * 0.28) * (0.58 + tL * 0.48) * patchMask * ditherEdge;
            }
          } else if (cls === SURF_ROAD) {
            sr = (156 + tL * 38) * modeMulR;
            sg = (164 + tL * 38) * modeMulG;
            sb = (176 + tL * 36) * modeMulB;
            sMix = (0.02 + frostAmt * 0.08) * (0.60 + tL * 0.40);
          } else if (cls === SURF_CANOPY || cls === SURF_BLOSSOM) {
            if (lumaRef > 0.66) {
              const crownT = Math.min(1, (lumaRef - 0.66) * 2.8);
              sr = (192 + tL * 44) * modeMulR;
              sg = (204 + tL * 38) * modeMulG;
              sb = (216 + tL * 30) * modeMulB;
              sMix = (0.08 + frostAmt * 0.20) * crownT;
            }
          }
          if (sMix > 0.56) sMix = 0.56;
        } else {
          // Deep alpine winter snow with organic melting pockets where localCov dips
          const snowRamp = (localCov - 0.16) * 2.8;
          const patchAlpha = localCov > 0.52
            ? 1.0
            : (fineDither ? (snowRamp > bayer ? 1.0 : 0.0) : clamp01(snowRamp));
          if (patchAlpha > 0.02) {
            if (cls === SURF_GRASS || cls === SURF_MEADOW || cls === SURF_VINEYARD) {
              const nearWallOrHedge = !!(om && (
                (dx > 0 && om[oRow + dx - 1] === 1)
                || (dy > 0 && om[oRow - dw + dx] === 1)
              ));
              if (nearWallOrHedge) {
                const driftCov = Math.min(1.0, localCov + 0.20);
                sr = (222 + tL * 28) * modeMulR;
                sg = (228 + tL * 22) * modeMulG;
                sb = (238 + tL * 16) * modeMulB;
                sMix = Math.min(0.90, driftCov * 1.08) * (0.76 + tL * 0.28) * patchAlpha;
              } else {
                sr = (192 + tL * 46) * modeMulR;
                sg = (204 + tL * 38) * modeMulG;
                sb = (218 + tL * 26) * modeMulB;
                sMix = Math.min(0.82, localCov * 1.06) * (0.70 + tL * 0.36) * patchAlpha;
              }
            } else if (cls === SURF_ROAD) {
              // Plowed Swiss winter street at true 1:1 pixel resolution (zero coarse surfMap blocks!):
              // - 1-2px windward snowdrift/slush border where road/sidewalk pixels touch grass, walls, or hedges
              // - Light frosty snow dusting on brighter granite curbs & Trottoir sidewalks (lumaRef >= 0.88)
              // - Crisp dark wet salted asphalt on plowed carriageways with subtle tire-track contrast
              const isWindwardDriftPx = (x > 0 && curRowNonRoad[x - 1] === 1)
                || (x > 1 && curRowNonRoad[x - 2] === 1)
                || (y > 0 && prevRowNonRoad[x] === 1)
                || (y > 0 && x > 0 && prevRowNonRoad[x - 1] === 1);
              if (isWindwardDriftPx) {
                sr = (202 + tL * 38) * modeMulR;
                sg = (212 + tL * 34) * modeMulG;
                sb = (226 + tL * 24) * modeMulB;
                const edgeDith = fineDither ? (0.86 + (bayer < 0.5 ? 0.14 : -0.10)) : 1.0;
                sMix = Math.min(0.76, localCov * 0.88) * edgeDith * patchAlpha;
              } else {
                const sidewalkT = clamp01((lumaRef - 0.88) * 2.8);
                sr = (158 + sidewalkT * 28 + tL * 40) * modeMulR;
                sg = (166 + sidewalkT * 28 + tL * 38) * modeMulG;
                sb = (180 + sidewalkT * 26 + tL * 34) * modeMulB;
                const trackContrast = Math.max(0.24, 0.36 + tL * 0.48 + (nFine - 0.5) * 0.14);
                const baseRoadMix = Math.min(0.18, localCov * 0.22) * trackContrast;
                const walkMix = Math.min(0.46, localCov * 0.54) * (0.72 + tL * 0.28);
                sMix = (baseRoadMix + (walkMix - baseRoadMix) * sidewalkT) * patchAlpha;
              }
            } else if (cls === SURF_ROOF_TERRA) {
              // Pitched terracotta roofs accumulate bright alpine snow with wind-packed eave/ridge cornice highlights
              let eaveKeep = 1.0;
              let isCornice = false;
              if (hasDepth) {
                const dIdxE = oRow + dx;
                const dzEave = (dy + 1 < dh && om[dIdxE + dw] === 1) ? (d16[dIdxE] - d16[dIdxE + dw]) : 999;
                if (dzEave > 26 || dzEave < -26) {
                  // Bottom eave pixel where roof drops onto facade: Bayer-dither a thin terracotta eave drip line
                  eaveKeep = (fineDither ? (bayer < 0.5 ? 0.38 : 0.90) : 0.64);
                } else if (
                  (dy + 2 < dh && Math.abs(d16[dIdxE + dw] - d16[dIdxE + 2 * dw]) > 26)
                  || (dy > 0 && om[dIdxE - dw] === 1 && (d16[dIdxE - dw] - d16[dIdxE]) < -2)
                ) {
                  isCornice = true;
                }
              }
              const cBoost = isCornice ? 6 : 0;
              sr = Math.min(254, 224 + cBoost + tL * 26) * modeMulR;
              sg = Math.min(254, 228 + cBoost + tL * 24) * modeMulG;
              sb = Math.min(255, 236 + (cBoost >> 1) + tL * 18) * modeMulB;
              const rawRoofMix = Math.min(0.92, localCov * 1.12) * (0.82 + tL * 0.20) * patchAlpha * eaveKeep;
              sMix = isCornice ? Math.min(0.95, rawRoofMix * 1.08) : rawRoofMix;
            } else if (cls === SURF_ROOF_FLAT) {
              let flatBoost = 1.0;
              if (hasDepth && dy + 2 < dh) {
                const dIdxF = oRow + dx;
                if (Math.abs(d16[dIdxF + dw] - d16[dIdxF + 2 * dw]) > 26) flatBoost = 1.08;
              }
              sr = (218 + tL * 28) * modeMulR;
              sg = (220 + tL * 26) * modeMulG;
              sb = (226 + tL * 24) * modeMulB;
              sMix = Math.min(0.90, Math.min(0.84, localCov * 0.98) * (0.68 + tL * 0.36) * patchAlpha * flatBoost);
            } else if (cls === SURF_CANOPY || cls === SURF_BLOSSOM) {
              const isTopCrown = !!(om && dy > 0 && om[oRow - dw + dx] === 0);
              const crownThresh = isTopCrown ? 0.40 : 0.54;
              const crownCap = (lumaRef - crownThresh) / 0.25;
              const crownAlpha = fineDither ? (crownCap > bayer ? 1.0 : 0.0) : clamp01(crownCap);
              if (crownAlpha > 0.02) {
                sr = (196 + (isTopCrown ? 10 : 0) + tL * 44) * modeMulR;
                sg = (208 + (isTopCrown ? 8 : 0) + tL * 36) * modeMulG;
                sb = (220 + (isTopCrown ? 6 : 0) + tL * 26) * modeMulB;
                const maxCrownMix = isTopCrown ? Math.min(0.76, localCov * 0.92) : Math.min(0.58, localCov * 0.74);
                sMix = maxCrownMix * patchAlpha * crownAlpha;
              }
            }
          }
        }

        if (sMix > 0 && sr >= 0) {
          if (isNight) sMix *= 0.80;
          if (isWarmLight) {
            sMix *= 0.45;
            sr = Math.min(255, sr * 1.12);
            sg = Math.min(255, sg * 1.04);
          }
          outR += (sr - outR) * sMix;
          outG += (sg - outG) * sMix;
          outB += (sb - outB) * sMix;
          modified = true;
        }
      }

      if (modified) {
        data[idx] = outR <= 0 ? 0 : (outR >= 255 ? 255 : Math.round(outR));
        data[idx + 1] = outG <= 0 ? 0 : (outG >= 255 ? 255 : Math.round(outG));
        data[idx + 2] = outB <= 0 ? 0 : (outB >= 255 ? 255 : Math.round(outB));
      }
    }
  }
}

/**
 * Create the unified 1:1 pixel-level 4-season & snow tile renderer.
 */
export function createSeasonOverlay({ maxWidth = 3496, maxHeight = 1536, createCanvas } = {}) {
  const makeCanvas = typeof createCanvas === 'function' ? createCanvas : defaultCreateCanvas;

  let ready = false;
  let width = 0;
  let height = 0;
  let surfaceClass = null;
  let vegPixelCount = 0;
  let canopyPixelCount = 0;
  let roofPixelCount = 0;
  let hasDirectMasks = false;

  let lastSeason = 'summer';
  let lastSnowBucket = 0;
  let lastMode = 'day';
  let phenologyOverride = null; // optional debug override: 'p<doy>w<wet>' or null

  function setPhenologyOverride(doy, wetness = 0) {
    if (doy === null || doy === undefined) {
      phenologyOverride = null;
      return null;
    }
    if (typeof doy === 'string') {
      phenologyOverride = normalizeSeasonSpec(doy);
      return phenologyOverride;
    }
    const d = Math.max(1, Math.min(366, Math.round(Number(doy) || 196)));
    const w = Math.max(0, Math.min(3, Math.round(clamp01(Number(wetness) || 0) * 3)));
    phenologyOverride = `p${d}w${w}`;
    return phenologyOverride;
  }

  // Separate bounded LRU caches for tiles (128 slots matching tileMgr), overview (16 slots),
  // fast coarse overview previews (4 slots while worker shades full 3496x1536), and pre-downscaled overview base (4 slots)
  const TILE_CACHE_MAX = 128;
  const tileCache = new Map();
  const tileCanvasPool = [];
  const OVERVIEW_CACHE_MAX = 16;
  const overviewCache = new Map();
  const OVERVIEW_PREVIEW_MAX = 4;
  const OVERVIEW_PREVIEW_W = 874;
  const OVERVIEW_PREVIEW_H = 384;
  const overviewPreviewCache = new Map();
  const OV_BASE_CACHE_MAX = 4;
  const ovBaseCache = new Map();

  let _pendingDayImg = null;
  let _pendingMasks = null;
  let _pendingSharedHalfDay = null;

  let _cachedMaskRef = null;
  let _cachedMaskResult = null;
  function acquireTileCanvas(w, h) {
    for (let i = tileCanvasPool.length - 1; i >= 0; i--) {
      const c = tileCanvasPool[i];
      if (c.width === w && c.height === h) {
        tileCanvasPool.splice(i, 1);
        return c;
      }
    }
    if (tileCanvasPool.length > 0) {
      const c = tileCanvasPool.pop();
      c.width = w;
      c.height = h;
      return c;
    }
    const c = makeCanvas(w, h);
    c.width = w;
    c.height = h;
    return c;
  }

  function releaseTileCanvas(c) {
    if (!c) return;
    if (typeof ImageBitmap !== 'undefined' && c instanceof ImageBitmap) {
      try { c.close(); } catch (_) { /* ignore */ }
      return;
    }
    if (tileCanvasPool.length < 16) {
      tileCanvasPool.push(c);
    }
  }

  function insertTileResult(cacheKey, img) {
    const prev = tileCache.get(cacheKey);
    if (prev) {
      tileCache.delete(cacheKey);
      if (prev !== img) releaseTileCanvas(prev);
    } else if (tileCache.size >= TILE_CACHE_MAX) {
      const oldest = tileCache.keys().next().value;
      if (oldest !== undefined) {
        const evicted = tileCache.get(oldest);
        tileCache.delete(oldest);
        releaseTileCanvas(evicted);
      }
    }
    tileCache.set(cacheKey, img);
  }

  function insertOverviewResult(cacheKey, img) {
    const prev = overviewCache.get(cacheKey);
    if (prev) {
      overviewCache.delete(cacheKey);
      if (prev !== img && typeof ImageBitmap !== 'undefined' && prev instanceof ImageBitmap) {
        try { prev.close(); } catch (_) { /* ignore */ }
      }
    } else if (overviewCache.size >= OVERVIEW_CACHE_MAX) {
      const oldest = overviewCache.keys().next().value;
      if (oldest !== undefined) {
        const evicted = overviewCache.get(oldest);
        overviewCache.delete(oldest);
        if (evicted && typeof ImageBitmap !== 'undefined' && evicted instanceof ImageBitmap) {
          try { evicted.close(); } catch (_) { /* ignore */ }
        }
      }
    }
    overviewCache.set(cacheKey, img);
  }

  function resolveMasksCached(masks) {
    if (!masks) return resolveMaskAccessors(null);
    if (_cachedMaskRef === masks && _cachedMaskResult) {
      const raw = typeof masks.getMasks === 'function' ? masks.getMasks() : masks;
      if (raw && raw.waterMask === _cachedMaskResult.waterMask
        && raw.occMask === _cachedMaskResult.occMask
        && raw.depthU16 === _cachedMaskResult.depthU16) {
        return _cachedMaskResult;
      }
    }
    _cachedMaskRef = masks;
    _cachedMaskResult = resolveMaskAccessors(masks);
    return _cachedMaskResult;
  }

  // --------------------------------------------------------------------------
  // Off-main-thread shading pool (interactive mode only; `?t=` stays synchronous)
  // Same pure kernel => bit-identical tiles, but 0 ms of pixel work on the main
  // thread, so pans never hitch on a tile miss and whole rings can be pre-shaded.
  // --------------------------------------------------------------------------
  const asyncState = {
    enabled: false,
    workers: [],          // { w, busy: number }
    maxPerWorker: 2,
    queue: new Map(),     // cacheKey -> job
    running: new Map(),   // id -> job
    nextId: 1,
    envVersion: 0,
    envSurf: null,
    envWater: null,
    envOcc: null,
    envDepth: null,
    onReady: null,
    done: 0,
    overviewAsyncDone: 0,
    droppedOffView: 0,
    failed: 0,
    lastResultMs: 0,
    activeStateKey: '',
    viewBounds: { u0: 0, v0: 0, u1: 1, v1: 1, stampMs: 0, active: false },
  };

  function updateViewBounds(u0, v0, u1, v1, nowMs) {
    const vb = asyncState.viewBounds;
    if (!vb.active || (nowMs - vb.stampMs) > 32) {
      vb.u0 = u0; vb.v0 = v0; vb.u1 = u1; vb.v1 = v1;
      vb.active = true;
    } else {
      if (u0 < vb.u0) vb.u0 = u0;
      if (v0 < vb.v0) vb.v0 = v0;
      if (u1 > vb.u1) vb.u1 = u1;
      if (v1 > vb.v1) vb.v1 = v1;
    }
    vb.stampMs = nowMs;
  }

  function isJobWanted(job, nowMs) {
    if (nowMs - job.stampMs > job.ttlMs) return false;
    if (asyncState.activeStateKey && job.stateKey && job.stateKey !== asyncState.activeStateKey) {
      return false;
    }
    if (job.isOverview) return true;
    const vb = asyncState.viewBounds;
    if (vb.active && (nowMs - vb.stampMs) < 250) {
      const margin = job.priority <= 0 ? 0.02 : 0.10;
      if (job.u1 < vb.u0 - margin || job.u0 > vb.u1 + margin
        || job.v1 < vb.v0 - margin || job.v0 > vb.v1 + margin) {
        return false;
      }
    }
    return true;
  }

  function pruneQueue(u0, v0, u1, v1) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
    if (Number.isFinite(u0) && Number.isFinite(v0) && Number.isFinite(u1) && Number.isFinite(v1)) {
      asyncState.viewBounds.u0 = u0;
      asyncState.viewBounds.v0 = v0;
      asyncState.viewBounds.u1 = u1;
      asyncState.viewBounds.v1 = v1;
      asyncState.viewBounds.stampMs = nowMs;
      asyncState.viewBounds.active = true;
    }
    let dropped = 0;
    for (const [k, job] of asyncState.queue) {
      if (!isJobWanted(job, nowMs)) {
        asyncState.queue.delete(k);
        asyncState.droppedOffView++;
        dropped++;
      }
    }
    return dropped;
  }

  function enableAsync(opts = {}) {
    if (asyncState.enabled) return true;
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap !== 'function') {
      return false;
    }
    const url = opts.workerUrl || new URL('./season_worker.js?v=19.4', import.meta.url);
    const n = Math.max(1, Math.min(4, opts.workers || 2));
    try {
      for (let i = 0; i < n; i++) {
        const w = new Worker(url, { type: 'module' });
        const slot = { w, busy: 0, envVersion: -1 };
        w.onmessage = (ev) => onWorkerMessage(slot, ev.data);
        w.onerror = () => disableAsync();
        asyncState.workers.push(slot);
      }
    } catch (_) {
      disableAsync();
      return false;
    }
    asyncState.onReady = typeof opts.onReady === 'function' ? opts.onReady : null;
    asyncState.enabled = true;
    return true;
  }

  function disableAsync() {
    for (const slot of asyncState.workers) {
      try { slot.w.terminate(); } catch (_) { /* ignore */ }
    }
    asyncState.workers.length = 0;
    asyncState.queue.clear();
    asyncState.running.clear();
    asyncState.enabled = false;
  }

  function ensureEnv(m) {
    // Re-broadcast the shared classification + masks whenever any underlying array changes identity
    if (asyncState.envSurf !== surfaceClass || asyncState.envWater !== m.waterMask
      || asyncState.envOcc !== m.occMask || asyncState.envDepth !== m.depthU16) {
      asyncState.envSurf = surfaceClass;
      asyncState.envWater = m.waterMask;
      asyncState.envOcc = m.occMask;
      asyncState.envDepth = m.depthU16;
      asyncState.envVersion++;
      // Jobs queued against an old env would be inconsistent: drop them (they are re-requested next frame)
      asyncState.queue.clear();
    }
    return asyncState.envVersion;
  }

  function sendEnv(slot, m) {
    if (slot.envVersion === asyncState.envVersion) return;
    slot.envVersion = asyncState.envVersion;
    slot.w.postMessage({
      type: 'env',
      version: asyncState.envVersion,
      surf: surfaceClass,
      surfW: width,
      surfH: height,
      masks: {
        waterMask: m.waterMask, waterW: m.waterW, waterH: m.waterH,
        occMask: m.occMask, depthU16: m.depthU16, depthW: m.depthW, depthH: m.depthH,
      },
    });
  }

  function onWorkerMessage(slot, msg) {
    if (!msg) return;
    const job = asyncState.running.get(msg.id);
    asyncState.running.delete(msg.id);
    slot.busy = Math.max(0, slot.busy - 1);
    if (msg.type === 'done' && msg.bmp) {
      const staleState = !!(job && asyncState.activeStateKey && job.stateKey && job.stateKey !== asyncState.activeStateKey);
      if (job && msg.version === asyncState.envVersion && !staleState) {
        if (job.isOverview) {
          insertOverviewResult(job.cacheKey, msg.bmp);
          asyncState.overviewAsyncDone++;
        } else {
          insertTileResult(job.cacheKey, msg.bmp);
        }
        asyncState.done++;
        asyncState.lastResultMs = typeof performance !== 'undefined' ? performance.now() : 0;
        if (asyncState.onReady) asyncState.onReady(job.cacheKey);
      } else {
        try { msg.bmp.close(); } catch (_) { /* ignore */ }
      }
    } else {
      asyncState.failed++;
    }
    pumpAsync();
  }

  function pumpAsync() {
    if (!asyncState.enabled || asyncState.queue.size === 0) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
    const m = _cachedMaskResult;
    if (!m) return;
    for (const slot of asyncState.workers) {
      while (slot.busy < asyncState.maxPerWorker && asyncState.queue.size > 0) {
        // Pick the most urgent, still-wanted job (immediately drop stale / off-viewport requests)
        let best = null;
        for (const [k, job] of asyncState.queue) {
          if (!isJobWanted(job, nowMs)) {
            asyncState.queue.delete(k);
            asyncState.droppedOffView++;
            continue;
          }
          if (!best || job.priority < best.priority || (job.priority === best.priority && job.stampMs > best.stampMs)) {
            best = job;
          }
        }
        if (!best) return;
        asyncState.queue.delete(best.cacheKey);
        const ovBase = best.isOverview && best.ovKey ? ovBaseCache.get(best.ovKey) : null;
        if (ovBase && ovBase.w === best.w && ovBase.h === best.h) {
          sendEnv(slot, m);
          const id = asyncState.nextId++;
          best.id = id;
          asyncState.running.set(id, best);
          slot.busy++;
          const version = asyncState.envVersion;
          const copyBuf = new Uint8ClampedArray(ovBase.data);
          slot.w.postMessage({
            type: 'job', id, version, rgba: copyBuf.buffer, w: best.w, h: best.h,
            season: best.season, cov: best.cov, mode: best.mode,
            u0: best.u0, v0: best.v0, u1: best.u1, v1: best.v1,
          }, [copyBuf.buffer]);
          best.src = null;
          continue;
        }
        let copyPromise;
        try {
          if (best.isOverview && ((best.src.naturalWidth || best.src.width) !== best.w || (best.src.naturalHeight || best.src.height) !== best.h)) {
            copyPromise = createImageBitmap(best.src, {
              resizeWidth: best.w,
              resizeHeight: best.h,
              resizeQuality: 'medium',
            });
          } else {
            copyPromise = createImageBitmap(best.src);
          }
        } catch (_) {
          continue; // source bitmap was closed/evicted; the tile will be re-requested if still visible
        }
        sendEnv(slot, m);
        const id = asyncState.nextId++;
        best.id = id;
        asyncState.running.set(id, best);
        slot.busy++;
        const version = asyncState.envVersion;
        copyPromise.then((copy) => {
          slot.w.postMessage({
            type: 'job', id, version, bmp: copy, w: best.w, h: best.h,
            season: best.season, cov: best.cov, mode: best.mode,
            u0: best.u0, v0: best.v0, u1: best.u1, v1: best.v1,
          }, [copy]);
        }).catch(() => {
          asyncState.running.delete(id);
          slot.busy = Math.max(0, slot.busy - 1);
          pumpAsync();
        });
        best.src = null;
      }
    }
  }

  function enqueueAsync(cacheKey, srcImg, w, h, normSeason, cov, mode, u0, v0, u1, v1, m, priority, ttlMs, isOverview = false, stateKey = '', ovKey = '') {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
    ensureEnv(m);
    const existing = asyncState.queue.get(cacheKey);
    if (existing) {
      existing.stampMs = nowMs;
      existing.src = srcImg;
      if (priority < existing.priority) existing.priority = priority;
      if (ttlMs > existing.ttlMs) existing.ttlMs = ttlMs;
      return;
    }
    for (const job of asyncState.running.values()) {
      if (job.cacheKey === cacheKey) return;
    }
    asyncState.queue.set(cacheKey, {
      cacheKey, src: srcImg, w, h, season: normSeason, cov, mode, u0, v0, u1, v1,
      priority, stampMs: nowMs, ttlMs, isOverview, stateKey, ovKey,
    });
    // Prune off-viewport / stale jobs and bound queue growth to 24 active requests
    if (asyncState.queue.size > 24) {
      for (const [k, job] of asyncState.queue) {
        if (!isJobWanted(job, nowMs)) {
          asyncState.queue.delete(k);
          asyncState.droppedOffView++;
        }
      }
      while (asyncState.queue.size > 24) {
        let worst = null;
        for (const job of asyncState.queue.values()) {
          if (job.isOverview) continue;
          if (!worst || job.priority > worst.priority || (job.priority === worst.priority && job.stampMs < worst.stampMs)) {
            worst = job;
          }
        }
        if (!worst) break;
        asyncState.queue.delete(worst.cacheKey);
        asyncState.droppedOffView++;
      }
    }
    pumpAsync();
  }

  async function prewarmOverview(key, srcImg) {
    if (!key || !srcImg) return false;
    if (ovBaseCache.has(key)) return true;
    const srcW = srcImg.naturalWidth || srcImg.width || 0;
    const srcH = srcImg.naturalHeight || srcImg.height || 0;
    if (srcW <= 0 || srcH <= 0) return false;

    let w = srcW;
    let h = srcH;
    if (srcW > OVERVIEW_MAX_W || srcH > OVERVIEW_MAX_H) {
      const ovScale = Math.min(OVERVIEW_MAX_W / srcW, OVERVIEW_MAX_H / srcH);
      w = Math.max(1, Math.round(srcW * ovScale));
      h = Math.max(1, Math.round(srcH * ovScale));
    }

    try {
      let drawSrc = srcImg;
      let bitmap = null;
      if (typeof createImageBitmap === 'function' && (w !== srcW || h !== srcH)) {
        bitmap = await createImageBitmap(srcImg, {
          resizeWidth: w,
          resizeHeight: h,
          resizeQuality: 'high',
        });
        drawSrc = bitmap;
      }
      const c = makeCanvas(w, h);
      c.width = w;
      c.height = h;
      const gctx = c.getContext('2d', { willReadFrequently: true });
      if (gctx) {
        gctx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in gctx) gctx.imageSmoothingQuality = 'high';
        gctx.drawImage(drawSrc, 0, 0, w, h);
        const imgData = gctx.getImageData(0, 0, w, h);
        if (ovBaseCache.size >= OV_BASE_CACHE_MAX) {
          const oldest = ovBaseCache.keys().next().value;
          if (oldest !== undefined) ovBaseCache.delete(oldest);
        }
        ovBaseCache.set(key, { w, h, data: new Uint8ClampedArray(imgData.data) });
      }
      if (bitmap && typeof bitmap.close === 'function') bitmap.close();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Bind day overview for lazy live-summer initialization (0 ms at boot; computes surfaceClass on first non-summer/snow use).
   */
  function bindDayImage(dayImg, masks = null, sharedHalfDay = null) {
    if (!dayImg && !sharedHalfDay) return false;
    _pendingDayImg = dayImg || null;
    _pendingMasks = masks || null;
    _pendingSharedHalfDay = sharedHalfDay || null;
    ready = true;
    return true;
  }

  function initFromDayImage(dayImg, masks = null, sharedHalfDay = null) {
    ready = false;
    surfaceClass = null;
    for (const v of tileCache.values()) releaseTileCanvas(v);
    tileCache.clear();
    for (const v of overviewCache.values()) {
      if (v && typeof ImageBitmap !== 'undefined' && v instanceof ImageBitmap) {
        try { v.close(); } catch (_) { /* ignore */ }
      }
    }
    overviewCache.clear();
    overviewPreviewCache.clear();
    _pendingDayImg = null;
    _pendingMasks = null;
    _pendingSharedHalfDay = null;

    let srcW = dayImg ? (dayImg.naturalWidth || dayImg.width || 0) : 0;
    let srcH = dayImg ? (dayImg.naturalHeight || dayImg.height || 0) : 0;
    if (srcW <= 0 && sharedHalfDay && sharedHalfDay.w > 0) srcW = sharedHalfDay.w * 2;
    if (srcH <= 0 && sharedHalfDay && sharedHalfDay.h > 0) srcH = sharedHalfDay.h * 2;
    if (srcW <= 0 || srcH <= 0) return false;

    const scale = Math.min(1, maxWidth / srcW, maxHeight / srcH);
    const w = Math.min(maxWidth, Math.max(1, Math.round(srcW * scale)));
    const h = Math.min(maxHeight, Math.max(1, Math.round(srcH * scale)));

    let rgba = null;
    let sampleCanvas = null;

    if (sharedHalfDay && sharedHalfDay.data && sharedHalfDay.w === w && sharedHalfDay.h === h) {
      rgba = sharedHalfDay.data;
      sampleCanvas = sharedHalfDay.canvas || dayImg;
    } else {
      const drawSrc = (sharedHalfDay && sharedHalfDay.canvas && sharedHalfDay.w >= w && sharedHalfDay.h >= h)
        ? sharedHalfDay.canvas
        : dayImg;
      if (!drawSrc) return false;
      sampleCanvas = makeCanvas(w, h);
      sampleCanvas.width = w;
      sampleCanvas.height = h;
      const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
      if (!sampleCtx) return false;

      sampleCtx.drawImage(drawSrc, 0, 0, w, h);
      const imgData = sampleCtx.getImageData(0, 0, w, h);
      rgba = imgData.data;
    }

    const surf = new Uint8Array(w * h);
    const m = resolveMaskAccessors(masks);
    hasDirectMasks = m.hasDirectMasks;

    const wm = m.waterMask;
    const ww = m.waterW;
    const wh = m.waterH;
    const om = m.occMask;
    const d16 = m.depthU16;
    const dw = m.depthW;
    const dh = m.depthH;
    const hasDepth = m.hasDepth;

    let vCount = 0;
    let cCount = 0;
    let rCount = 0;

    const invW = 1 / w;
    const invH = 1 / h;

    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) * invH;
      const rowOff = y * w;
      const wyRow = wm ? Math.min(wh - 1, Math.max(0, Math.floor(v * wh))) * ww : 0;
      const dy = om ? Math.min(dh - 1, Math.max(0, Math.floor(v * dh))) : 0;
      const dRow = om ? dy * dw : 0;

      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) * invW;
        const idx = rowOff + x;
        const p = idx << 2;
        const r = rgba[p];
        const g = rgba[p + 1];
        const b = rgba[p + 2];

        let isOcc = false;
        let dx = 0;
        if (om) {
          dx = Math.min(dw - 1, Math.max(0, Math.floor(u * dw)));
          isOcc = om[dRow + dx] === 1;
        } else if (m.hasOccMask) {
          isOcc = m.sampleOcc(u, v);
        }

        let isWater = false;
        if (wm) {
          const wxM = Math.min(ww - 1, Math.max(0, Math.floor(u * ww)));
          isWater = wm[wyRow + wxM] === 1;
          // Only check fallback water RGB within 1px of waterMask to catch the eroded shoreline rim
          // without ever misclassifying inland blue-grey asphalt roads as water.
          if (!isWater && !isOcc && isFallbackWaterRgb(r, g, b)) {
            const wIdx = wyRow + wxM;
            const nearWater =
              (wxM > 0 && wm[wIdx - 1] === 1) ||
              (wxM + 1 < ww && wm[wIdx + 1] === 1) ||
              (wyRow >= ww && wm[wIdx - ww] === 1) ||
              (wyRow + ww < ww * wh && wm[wIdx + ww] === 1);
            if (nearWater) isWater = true;
          }
        } else if (m.hasWaterMask) {
          isWater = m.sampleWater(u, v);
        } else if (!isOcc && isFallbackWaterRgb(r, g, b)) {
          isWater = true;
        }

        if (isWater) {
          surf[idx] = SURF_WATER;
          continue;
        }

        const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
        const chroma = maxC - minC;
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;

        if (!isOcc) {
          if (g >= r + 3 && g >= b + 2 && luma >= 22) {
            if (isInAnyPoly(u, v, VINEYARD_POLYS)) {
              surf[idx] = SURF_VINEYARD;
            } else if (isInAnyPoly(u, v, MEADOW_POLYS)) {
              surf[idx] = SURF_MEADOW;
            } else {
              surf[idx] = SURF_GRASS;
            }
            vCount++;
          } else if (
            (r >= g + 8 && b >= g + 2 && r >= 135 && r >= b - 6 && (r - b) <= 64) ||
            (r >= 224 && g >= 204 && b >= 208 && r > g + 2 && b >= g)
          ) {
            surf[idx] = SURF_BLOSSOM;
            cCount++;
          } else if (r > 145 && g > 125 && b < 95 && chroma > 42) {
            // Yellow crosswalk markings stay crisp and untouched
            surf[idx] = SURF_OTHER;
          } else if (chroma <= 46 && luma >= 30 && luma <= 224) {
            surf[idx] = SURF_ROAD;
          } else {
            surf[idx] = SURF_OTHER;
          }
        } else {
          if (g >= r + 3 && g >= b + 2 && luma >= 22) {
            surf[idx] = SURF_CANOPY;
            vCount++;
            cCount++;
          } else if (
            (r >= g + 8 && b >= g + 2 && r >= 135 && r >= b - 6 && (r - b) <= 64) ||
            (r >= 224 && g >= 204 && b >= 208 && r > g + 2 && b >= g)
          ) {
            surf[idx] = SURF_BLOSSOM;
            cCount++;
          } else if (isInElevatedRoadDeck(u, v) && chroma <= 46 && luma >= 30 && luma <= 224 && !(r > b + 12 && r > g + 4)) {
            let isDeckSurf = luma <= 136;
            if (!isDeckSurf && hasDepth) {
              const dIdx = dRow + dx;
              const dzDown = (dy + 1 < dh && om[dIdx + dw] === 1) ? (d16[dIdx] - d16[dIdx + dw]) : -999;
              const dzUp = (dy > 0 && om[dIdx - dw] === 1) ? (d16[dIdx - dw] - d16[dIdx]) : -999;
              isDeckSurf = (dzDown >= -16 && dzDown <= 28) || (dzUp >= -16 && dzUp <= 28);
            } else if (!hasDepth) {
              isDeckSurf = true;
            }
            surf[idx] = isDeckSurf ? SURF_ROAD : SURF_OTHER;
          } else {
            // Use 16-bit vertical depth gradient dz to separate roofs from vertical facades
            let isRoofGeom = true;
            let isBackTerraGeom = false;
            if (hasDepth) {
              const dIdx = dRow + dx;
              const dzDown = (dy + 1 < dh && om[dIdx + dw] === 1) ? (d16[dIdx] - d16[dIdx + dw]) : -999;
              const dzUp = (dy > 0 && om[dIdx - dw] === 1) ? (d16[dIdx - dw] - d16[dIdx]) : -999;
              isRoofGeom = (dzDown >= 1 && dzDown <= 26) || (dzUp >= 1 && dzUp <= 26);
              const isHorizTerraGeom = dzDown === 0 && dzUp === 0 && r > b + 28 && r > g + 10 && r >= 86;
              isBackTerraGeom = ((r > b + 20 && r > g + 6 && r >= 86)
                && ((dzDown >= -18 && dzDown <= -1) || (dzUp >= -18 && dzUp <= -1)))
                || isHorizTerraGeom;
            }

            if (hasDepth) {
              if ((isRoofGeom || isBackTerraGeom) && luma >= 34 && luma <= 244) {
                if (r > b + 6 && r >= g) {
                  surf[idx] = SURF_ROOF_TERRA;
                  rCount++;
                } else if (isRoofGeom && chroma <= 52) {
                  surf[idx] = SURF_ROOF_FLAT;
                  rCount++;
                } else {
                  surf[idx] = SURF_OTHER;
                }
              } else {
                surf[idx] = SURF_OTHER;
              }
            } else if (r >= 120 && r > b + 20 && r > g + 5 && g > b + 5 && luma >= 92 && luma <= 218) {
              surf[idx] = SURF_ROOF_TERRA;
              rCount++;
            } else {
              surf[idx] = SURF_OTHER;
            }
          }
        }
      }
    }

    width = w;
    height = h;
    surfaceClass = surf;
    vegPixelCount = vCount;
    canopyPixelCount = cCount;
    roofPixelCount = rCount;
    ready = true;

    // Cache downscaled ov:day base directly from sampleCanvas (avoids re-decoding 21.5M px dayImg)
    if (!ovBaseCache.has('ov:day')) {
      let ovW = srcW;
      let ovH = srcH;
      if (srcW > OVERVIEW_MAX_W || srcH > OVERVIEW_MAX_H) {
        const ovScale = Math.min(OVERVIEW_MAX_W / srcW, OVERVIEW_MAX_H / srcH);
        ovW = Math.max(1, Math.round(srcW * ovScale));
        ovH = Math.max(1, Math.round(srcH * ovScale));
      }
      if (ovW === w && ovH === h && rgba && rgba.length >= w * h * 4) {
        ovBaseCache.set('ov:day', { w: ovW, h: ovH, data: new Uint8ClampedArray(rgba) });
      } else {
        const ovC = makeCanvas(ovW, ovH);
        ovC.width = ovW;
        ovC.height = ovH;
        const ovCtx = ovC.getContext('2d', { willReadFrequently: true });
        if (ovCtx) {
          ovCtx.imageSmoothingEnabled = true;
          if ('imageSmoothingQuality' in ovCtx) ovCtx.imageSmoothingQuality = 'high';
          ovCtx.drawImage(sampleCanvas, 0, 0, ovW, ovH);
          const ovData = ovCtx.getImageData(0, 0, ovW, ovH);
          ovBaseCache.set('ov:day', { w: ovW, h: ovH, data: new Uint8ClampedArray(ovData.data) });
        }
      }
    }
    return true;
  }

  /**
   * 0.0 ms no-op retained for API compatibility.
   * All 4 seasons and snow are rendered at native 1:1 pixel resolution via `getSeasonalTile`.
   */
  function draw() {}

  /**
   * Unified native 1:1 pixel-level 4-season & snow tile shader.
   */
  function getSeasonalTile(
    srcImg,
    key,
    season = 'summer',
    snowCover = 0,
    lightingMode = 'day',
    u0 = 0,
    v0 = 0,
    u1 = 1,
    v1 = 1,
    masks = null,
    opts = null,
  ) {
    if (!srcImg) return srcImg;
    const normSeason = phenologyOverride || normalizeSeasonSpec(season);
    const covRaw = (typeof snowCover === 'number' && Number.isFinite(snowCover))
      ? Math.max(0, Math.min(1, snowCover))
      : 0;
    const mode = (lightingMode === 'sunset' || lightingMode === 'night') ? lightingMode : 'day';

    // 0.0 ms no-op fast path for legacy dry Summer with no snow
    if (normSeason === 'summer' && covRaw <= 0.02) {
      lastSeason = 'summer';
      lastSnowBucket = 0;
      lastMode = mode;
      return srcImg;
    }

    // Lazily build noise LUTs & day surfaceClass on first non-summer/snow use
    ensureNoiseLuts();
    if (!surfaceClass && (_pendingDayImg || _pendingSharedHalfDay)) {
      initFromDayImage(_pendingDayImg, _pendingMasks || masks, _pendingSharedHalfDay);
    }

    const srcW = srcImg.naturalWidth || srcImg.width || 0;
    const srcH = srcImg.naturalHeight || srcImg.height || 0;
    if (srcW <= 0 || srcH <= 0) return srcImg;

    const snowBucket = covRaw > 0.02 ? Math.max(1, Math.round(covRaw * 20)) : 0;
    const cov = snowBucket / 20;

    lastSeason = normSeason;
    lastSnowBucket = snowBucket;
    lastMode = mode;
    const stateKey = `${normSeason}|${snowBucket}|${mode}`;
    if (asyncState.activeStateKey !== stateKey) {
      asyncState.activeStateKey = stateKey;
      // Immediately drop queued jobs belonging to the previous season/weather/mode
      if (asyncState.queue.size > 0) {
        for (const [k, job] of asyncState.queue) {
          if (job.stateKey && job.stateKey !== stateKey) {
            asyncState.queue.delete(k);
            asyncState.droppedOffView++;
          }
        }
      }
    }

    const isOverview = (typeof key === 'string' && key.startsWith('ov:')) || (srcW * srcH > 4000000);
    const cache = isOverview ? overviewCache : tileCache;
    const cacheMax = isOverview ? OVERVIEW_CACHE_MAX : TILE_CACHE_MAX;
    const cacheKey = `${key}|${stateKey}`;

    if (!isOverview && !(opts && opts.prefetchOnly) && asyncState.enabled) {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
      updateViewBounds(u0, v0, u1, v1, nowMs);
    }

    const cached = cache.get(cacheKey);
    if (cached) {
      cache.delete(cacheKey);
      cache.set(cacheKey, cached);
      return cached;
    }

    // Off-main-thread full-res overview shading (interactive mode only; `?t=` stays synchronous):
    // Enqueues full 3496x1536 overview on `season_worker.js` at top priority and returns a
    // fast coarse 874x384 seasonal preview (<3ms once) so boot/season-switch never blocks main thread.
    if (isOverview && asyncState.enabled && surfaceClass && !(opts && opts.sync)) {
      const am = resolveMasksCached(masks);
      const transferable = (!am.hasWaterMask || !!am.waterMask) && (!am.hasOccMask || !!am.occMask);
      if (transferable) {
        if (am.hasDirectMasks) hasDirectMasks = true;
        let fullW = srcW;
        let fullH = srcH;
        if (srcW > OVERVIEW_MAX_W || srcH > OVERVIEW_MAX_H) {
          const ovScale = Math.min(OVERVIEW_MAX_W / srcW, OVERVIEW_MAX_H / srcH);
          fullW = Math.max(1, Math.round(srcW * ovScale));
          fullH = Math.max(1, Math.round(srcH * ovScale));
        }
        enqueueAsync(
          cacheKey, srcImg, fullW, fullH, normSeason, cov, mode, u0, v0, u1, v1, am,
          -100, 10000, true, stateKey, typeof key === 'string' ? key : '',
        );
        const prevHit = overviewPreviewCache.get(cacheKey);
        if (prevHit) return prevHit;

        // Build fast 874x384 coarse seasonal preview (~0.33M px, <3ms) while worker shades full-res
        const pw = Math.min(srcW, OVERVIEW_PREVIEW_W);
        const ph = Math.min(srcH, OVERVIEW_PREVIEW_H);
        const pc = makeCanvas(pw, ph);
        pc.width = pw;
        pc.height = ph;
        const pctx = pc.getContext('2d', { willReadFrequently: true });
        if (pctx) {
          pctx.imageSmoothingEnabled = true;
          if ('imageSmoothingQuality' in pctx) pctx.imageSmoothingQuality = 'medium';
          pctx.drawImage(srcImg, 0, 0, pw, ph);
          const pData = pctx.getImageData(0, 0, pw, ph);
          shadeSeasonalPixels(pData.data, pw, ph, normSeason, cov, mode, u0, v0, u1, v1, am, surfaceClass, width, height);
          pctx.putImageData(pData, 0, 0);
          if (overviewPreviewCache.size >= OVERVIEW_PREVIEW_MAX) {
            const oldestP = overviewPreviewCache.keys().next().value;
            if (oldestP !== undefined) overviewPreviewCache.delete(oldestP);
          }
          overviewPreviewCache.set(cacheKey, pc);
          return pc;
        }
        return srcImg;
      }
    }

    // Off-main-thread tile path (interactive only): enqueue for the worker pool and defer this frame
    if (!isOverview && opts && opts.async && asyncState.enabled && surfaceClass) {
      const am = resolveMasksCached(masks);
      const transferable = (!am.hasWaterMask || !!am.waterMask) && (!am.hasOccMask || !!am.occMask);
      if (transferable) {
        if (am.hasDirectMasks) hasDirectMasks = true;
        const isPrefetch = !!(opts && opts.prefetchOnly);
        const defaultTtl = isPrefetch ? 1000 : 450;
        const reqTtl = Number.isFinite(opts.ttlMs) ? Math.min(opts.ttlMs, isPrefetch ? 1200 : 600) : defaultTtl;
        enqueueAsync(
          cacheKey, srcImg, srcW, srcH, normSeason, cov, mode, u0, v0, u1, v1, am,
          Number.isFinite(opts.priority) ? opts.priority : 0,
          reqTtl, false, stateKey,
        );
        if (opts.budget) opts.budget.deferred = true;
        return false;
      }
    }
    if (opts && opts.prefetchOnly) return false;

    // Interactive per-frame miss budget: defer additional tile misses to next rAF
    if (!isOverview && opts && opts.budget) {
      const b = opts.budget;
      if (b.misses >= b.maxMisses || (b.misses > 0 && b.spentMs >= b.maxMs)) {
        b.deferred = true;
        return false;
      }
    }

    const missT0 = (!isOverview && opts && opts.budget && typeof performance !== 'undefined')
      ? performance.now()
      : 0;

    // Overview scales down to bounded dimensions (~1024x450); z1/l2 tiles stay native 1:1
    let w = srcW;
    let h = srcH;
    if (isOverview && (srcW > OVERVIEW_MAX_W || srcH > OVERVIEW_MAX_H)) {
      const ovScale = Math.min(OVERVIEW_MAX_W / srcW, OVERVIEW_MAX_H / srcH);
      w = Math.max(1, Math.round(srcW * ovScale));
      h = Math.max(1, Math.round(srcH * ovScale));
    }

    const c = isOverview ? makeCanvas(w, h) : acquireTileCanvas(w, h);
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const gctx = c.getContext('2d', { willReadFrequently: true });
    if (!gctx) return srcImg;

    let imgData;
    const ovBase = isOverview ? ovBaseCache.get(key) : null;
    if (ovBase && ovBase.w === w && ovBase.h === h) {
      imgData = gctx.createImageData(w, h);
      imgData.data.set(ovBase.data);
    } else {
      if (w !== srcW || h !== srcH) {
        gctx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in gctx) gctx.imageSmoothingQuality = 'high';
      }
      gctx.drawImage(srcImg, 0, 0, w, h);
      imgData = gctx.getImageData(0, 0, w, h);
      if (isOverview && typeof key === 'string') {
        if (ovBaseCache.size >= OV_BASE_CACHE_MAX) {
          const oldest = ovBaseCache.keys().next().value;
          if (oldest !== undefined) ovBaseCache.delete(oldest);
        }
        ovBaseCache.set(key, { w, h, data: new Uint8ClampedArray(imgData.data) });
      }
    }
    const data = imgData.data;

    const m = resolveMasksCached(masks);
    if (m.hasDirectMasks) hasDirectMasks = true;

    shadeSeasonalPixels(data, w, h, normSeason, cov, mode, u0, v0, u1, v1, m, surfaceClass, width, height);

    gctx.putImageData(imgData, 0, 0);

    if (cache.size >= cacheMax) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) {
        const evicted = cache.get(oldest);
        cache.delete(oldest);
        if (!isOverview && evicted) releaseTileCanvas(evicted);
      }
    }
    cache.set(cacheKey, c);

    if (!isOverview && opts && opts.budget) {
      opts.budget.misses++;
      if (missT0 > 0 && typeof performance !== 'undefined') {
        opts.budget.spentMs += (performance.now() - missT0);
      }
    }

    return c;
  }

  function isTileCached(key, season = 'summer', snowCover = 0, lightingMode = 'day') {
    const normSeason = phenologyOverride || normalizeSeasonSpec(season);
    const covRaw = (typeof snowCover === 'number' && Number.isFinite(snowCover))
      ? Math.max(0, Math.min(1, snowCover))
      : 0;
    if (normSeason === 'summer' && covRaw <= 0.02) return true;
    const mode = (lightingMode === 'sunset' || lightingMode === 'night') ? lightingMode : 'day';
    const snowBucket = covRaw > 0.02 ? Math.max(1, Math.round(covRaw * 20)) : 0;
    return tileCache.has(`${key}|${normSeason}|${snowBucket}|${mode}`);
  }

  /**
   * Backwards-compatible alias delegating to `getSeasonalTile`.
   */
  function getSnowTile(srcImg, key, snowCover, lightingMode = 'day', u0 = 0, v0 = 0, u1 = 1, v1 = 1, masks = null) {
    return getSeasonalTile(srcImg, key, 'summer', snowCover, lightingMode, u0, v0, u1, v1, masks);
  }

  function getDebugState() {
    return {
      ready,
      tileTransformActive: ready,
      width,
      height,
      vegPixelCount,
      canopyPixelCount,
      roofPixelCount,
      lastSeason,
      lastSnowBucket,
      lastMode,
      phenologyOverride,
      setPhenologyOverride,
      cacheSize: tileCache.size,
      snowTileCacheSize: tileCache.size,
      overviewCacheSize: overviewCache.size,
      hasDirectMasks,
      async: {
        enabled: asyncState.enabled,
        workers: asyncState.workers.length,
        queued: asyncState.queue.size,
        running: asyncState.running.size,
        done: asyncState.done,
        overviewAsyncDone: asyncState.overviewAsyncDone,
        droppedOffView: asyncState.droppedOffView,
        failed: asyncState.failed,
        envVersion: asyncState.envVersion,
      },
    };
  }

  function isAsyncEnabled() {
    return asyncState.enabled;
  }

  return {
    initFromDayImage,
    bindDayImage,
    buildMasks: initFromDayImage,
    prewarmOverview,
    draw,
    getSeasonalTile,
    getSnowTile,
    isTileCached,
    resolveSeasonKey,
    computePhenology,
    parseSeasonSpec,
    setPhenologyOverride,
    getDebugState,
    enableAsync,
    disableAsync,
    isAsyncEnabled,
    pruneQueue,
  };
}
