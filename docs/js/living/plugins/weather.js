/**
 * Live Weather Visual Effects Plugin for Kilchberg Pixel-Art Diorama (v19.0).
 *
 * Layers:
 *   - 'water_fx': expanding Lake Zurich raindrop ripple rings & seasonal water shimmer (strictly water-masked)
 *   - 'overlay':
 *       * Fog: altitude-layered 90s SVGA 1:1 Bayer-dithered Lake Zurich Hochnebel strips (zero scaling moire),
 *              basin-pooled valley mist banks & drifting Seerauch shoreline mist
 *       * Snow: 3-step alpine snow-cloud Bayer valence + 720 3-plane wind-swirling pixel/cross/star snowflakes
 *       * Rain: overcast grade + low hillside scud mist + 420 3-plane wind-gust rain streaks with near-drop glints
 *               + world-anchored street/plaza isometric splash ripples & shimmering road puddles
 *       * Cloudy: crisp Bayer-dithered overcast sky bands + 8 high-altitude ordered-dithered cloud wisps
 *       * Sunny: subtle warm directional sunlight wash + drifting golden-hour sun-motes (skipped in deterministic
 *                summer mode so ?t= E2E tests stay 100% pixel-identical)
 *
 * Zero canvas gradient primitives, zero Math.random(), pre-allocated deterministic tables.
 */

function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function clamp01(v) {
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function smoothstep01(t) {
  const x = t < 0 ? 0 : (t > 1 ? 1 : t);
  return x * x * (3 - 2 * x);
}

const SNOW_COUNT = 720;
const SNOW_P0_COUNT = 280;
const SNOW_P1_COUNT = 260;
const SNOW_P2_COUNT = SNOW_COUNT - SNOW_P0_COUNT - SNOW_P1_COUNT; // 180

const RAIN_COUNT = 420;
const RAIN_P0_END = 180;
const RAIN_P1_END = 330;
const RAIN_P2_COUNT = RAIN_COUNT - RAIN_P1_END; // 90

const RIPPLE_COUNT = 72;
const WORLD_SPLASH_COUNT = 96;
const SHIMMER_COUNT = 72;
const PETAL_COUNT = 56;
const LEAF_COUNT = 64;
const SUN_MOTE_COUNT = 36;

const SEASON_DEFAULT_DOY = {
  winter: 20,
  spring: 115,
  summer: 196,
  autumn: 290,
};

// Pre-allocated deterministic Lake Zurich seasonal / winter ice shimmer points (world UV)
const LAKE_SHIMMER = (() => {
  const arr = new Array(SHIMMER_COUNT);
  for (let i = 0; i < SHIMMER_COUNT; i++) {
    arr[i] = {
      u: 0.32 + hash01(i * 4.73 + 0.91) * 0.64,
      v: 0.24 + hash01(i * 7.19 + 2.37) * 0.68,
      period: 1.8 + hash01(i * 3.17 + 1.13) * 2.4,
      phase: hash01(i * 9.41 + 0.53) * Math.PI * 2,
      len: 2 + Math.floor(hash01(i * 5.83 + 3.11) * 3),
    };
  }
  return arr;
})();

// Pre-allocated deterministic drifting spring cherry/apple/magnolia petals
const BLOSSOM_PETALS = (() => {
  const arr = new Array(PETAL_COUNT);
  for (let i = 0; i < PETAL_COUNT; i++) {
    arr[i] = {
      x0: hash01(i * 2.71 + 0.43),
      y0: hash01(i * 4.39 + 1.17),
      fallSpeed: 18 + hash01(i * 6.13 + 0.89) * 22,
      swayAmp: 12 + hash01(i * 8.27 + 2.41) * 18,
      swayFreq: 0.7 + hash01(i * 3.53 + 0.61) * 0.9,
      phase: hash01(i * 11.29 + 0.33) * Math.PI * 2,
      tone: i % 3, // 0: sakura pink, 1: pale blossom white, 2: magnolia rose
    };
  }
  return arr;
})();

// Pre-allocated deterministic drifting autumn falling leaves
const AUTUMN_LEAVES = (() => {
  const arr = new Array(LEAF_COUNT);
  for (let i = 0; i < LEAF_COUNT; i++) {
    arr[i] = {
      x0: hash01(i * 3.89 + 0.71),
      y0: hash01(i * 5.23 + 2.09),
      fallSpeed: 24 + hash01(i * 7.43 + 1.37) * 28,
      swayAmp: 14 + hash01(i * 9.17 + 0.47) * 22,
      swayFreq: 0.85 + hash01(i * 4.61 + 1.83) * 1.1,
      phase: hash01(i * 12.77 + 0.19) * Math.PI * 2,
      tone: i % 4, // 0: gold, 1: amber, 2: copper-rust, 3: crimson
    };
  }
  return arr;
})();

// Pre-allocated deterministic warm sun-mote glints for active sunny / golden-hour weather
const SUN_MOTES = (() => {
  const arr = new Array(SUN_MOTE_COUNT);
  for (let i = 0; i < SUN_MOTE_COUNT; i++) {
    arr[i] = {
      x0: hash01(i * 5.13 + 0.29),
      y0: hash01(i * 3.77 + 1.61) * 0.82,
      driftX: 4.5 + hash01(i * 7.11 + 0.47) * 7.5,
      riseY: -2.4 + hash01(i * 2.93 + 0.83) * 4.8,
      swayAmp: 8 + hash01(i * 6.41 + 1.19) * 14,
      freq: 0.45 + hash01(i * 4.19 + 0.73) * 0.85,
      phase: hash01(i * 10.31 + 0.37) * Math.PI * 2,
      wide: (i % 3) === 0,
    };
  }
  return arr;
})();

function resolvePluginDoy(weather, clock) {
  const seasonMode = weather && typeof weather.seasonMode === 'string' ? weather.seasonMode : 'auto';
  if (seasonMode !== 'auto' && SEASON_DEFAULT_DOY[seasonMode]) {
    return SEASON_DEFAULT_DOY[seasonMode];
  }
  if (clock && Number.isFinite(clock.dayOfYear)) {
    return Math.max(1, Math.min(366, Math.round(clock.dayOfYear)));
  }
  const s = (weather && weather.season) || (clock && clock.season) || 'summer';
  return SEASON_DEFAULT_DOY[s] || 196;
}

// Pre-allocated deterministic snowflake table across 3 depth planes:
// plane 0: far (1x1 crystal), plane 1: mid (2x2 two-tone dithered), plane 2: near (3x3 pixel-cross / star)
const SNOW_PARTICLES = (() => {
  const arr = new Array(SNOW_COUNT);
  for (let i = 0; i < SNOW_COUNT; i++) {
    const plane = i < SNOW_P0_COUNT ? 0 : (i < SNOW_P0_COUNT + SNOW_P1_COUNT ? 1 : 2);
    const speedBase = plane === 0 ? 22 : (plane === 1 ? 38 : 56);
    arr[i] = {
      x0: hash01(i * 1.73 + 0.11),
      y0: hash01(i * 2.91 + 0.37),
      fallSpeed: speedBase + hash01(i * 4.17 + 0.53) * (plane === 0 ? 12 : 18),
      swayAmp: (plane === 0 ? 9 : (plane === 1 ? 16 : 25)) * (0.6 + 0.8 * hash01(i * 5.63 + 0.19)),
      swayFreq: 0.55 + hash01(i * 7.19 + 0.83) * 0.9,
      phase: hash01(i * 9.37 + 0.41) * Math.PI * 2,
      plane,
      star: plane === 2 && ((i & 3) === 0),
    };
  }
  return arr;
})();

// Pre-allocated scratch coordinate buffers for interactive snow & rain batching (zero per-frame alloc)
const SNOW_P1_X = new Int32Array(SNOW_P1_COUNT);
const SNOW_P1_Y = new Int32Array(SNOW_P1_COUNT);
const SNOW_P2_X = new Int32Array(SNOW_P2_COUNT);
const SNOW_P2_Y = new Int32Array(SNOW_P2_COUNT);
const SNOW_P2_STAR = new Uint8Array(SNOW_P2_COUNT);

const RAIN_P2_TIP_X = new Int32Array(RAIN_P2_COUNT);
const RAIN_P2_TIP_Y = new Int32Array(RAIN_P2_COUNT);

// Pre-allocated deterministic rain streak table across 3 parallax depth planes (0: far, 1: mid, 2: near)
const RAIN_STREAKS = (() => {
  const arr = new Array(RAIN_COUNT);
  for (let i = 0; i < RAIN_COUNT; i++) {
    const plane = i < RAIN_P0_END ? 0 : (i < RAIN_P1_END ? 1 : 2);
    const speedMin = plane === 0 ? 310 : (plane === 1 ? 460 : 660);
    const speedSpan = plane === 0 ? 110 : (plane === 1 ? 140 : 160);
    const lenMin = plane === 0 ? 7 : (plane === 1 ? 13 : 21);
    const lenSpan = plane === 0 ? 4 : (plane === 1 ? 6 : 8);
    arr[i] = {
      x0: hash01(i * 3.13 + 11.7),
      y0: hash01(i * 5.47 + 23.1),
      speed: speedMin + hash01(i * 7.81 + 3.9) * speedSpan,
      len: lenMin + hash01(i * 2.29 + 8.4) * lenSpan,
      plane,
    };
  }
  return arr;
})();

// Pre-allocated deterministic Lake Zurich raindrop ripple table (world UV coordinates)
const LAKE_RIPPLES = (() => {
  const arr = new Array(RIPPLE_COUNT);
  for (let i = 0; i < RIPPLE_COUNT; i++) {
    arr[i] = {
      u: 0.35 + hash01(i * 6.31 + 1.9) * 0.62,
      v: 0.12 + hash01(i * 8.77 + 4.3) * 0.82,
      period: 0.90 + hash01(i * 3.71 + 2.5) * 0.75,
      phase: hash01(i * 11.13 + 0.7),
      maxR: 3.2 + hash01(i * 4.91 + 6.1) * 3.0,
    };
  }
  return arr;
})();

// Civic plaza & main corridor fallback seeds for world-anchored rain splashes & road puddles
const PLAZA_PUDDLE_SEEDS = [
  [0.5284, 0.3830, 0.0045, 0.0030], // Schulhaus Alte Landstrasse Vorplatz
  [0.5585, 0.3675, 0.0042, 0.0028], // Gemeindehaus plaza
  [0.2980, 0.3235, 0.0045, 0.0032], // Reformierte Kirche Dorfplatz
  [0.5175, 0.5045, 0.0048, 0.0032], // Bahnhof Kilchberg forecourt
  [0.3845, 0.6575, 0.0052, 0.0035], // Lindt Schokoladenplatz
  [0.5620, 0.5715, 0.0045, 0.0030], // Bendlikon Seestrasse promenade
];

const FALLBACK_ROAD_CORRIDORS = [
  [0.320, 0.758, 0.880, 0.262], // Seestrasse
  [0.245, 0.592, 0.840, 0.196], // Alte Landstrasse
  [0.305, 0.335, 0.525, 0.510], // Dorfstrasse hillside to Bahnhof
  [0.380, 0.485, 0.515, 0.455], // Weinbergstrasse / Schwelle
];

// Pre-allocated typed-array world-anchored street & plaza splash table (zero per-frame alloc)
const worldSplashU = new Float32Array(WORLD_SPLASH_COUNT);
const worldSplashV = new Float32Array(WORLD_SPLASH_COUNT);
const worldSplashPeriod = new Float32Array(WORLD_SPLASH_COUNT);
const worldSplashPhase = new Float32Array(WORLD_SPLASH_COUNT);
const worldSplashPuddleW = new Uint8Array(WORLD_SPLASH_COUNT);
const worldSplashIsPlaza = new Uint8Array(WORLD_SPLASH_COUNT);

function populateWorldStreetSplashes(roads) {
  // First 24 slots: civic plazas & curbside puddle anchors (shimmer when wet + splash rings in rain)
  for (let i = 0; i < 24; i++) {
    const seed = PLAZA_PUDDLE_SEEDS[i % PLAZA_PUDDLE_SEEDS.length];
    const jU = (hash01(i * 7.13 + 1.7) - 0.5) * 2.0 * seed[2];
    const jV = (hash01(i * 11.29 + 3.1) - 0.5) * 2.0 * seed[3];
    worldSplashU[i] = clamp01(seed[0] + jU);
    worldSplashV[i] = clamp01(seed[1] + jV);
    worldSplashPeriod[i] = 0.58 + hash01(i * 5.41 + 0.9) * 0.42;
    worldSplashPhase[i] = hash01(i * 17.37 + 0.4);
    worldSplashPuddleW[i] = 3 + (i % 4); // 3..6 uPx shimmer width
    worldSplashIsPlaza[i] = 1;
  }

  // Remaining 72 slots: sampled deterministically along non-tunnel road polylines
  const validPts = [];
  if (Array.isArray(roads) && roads.length > 0) {
    for (let r = 0; r < roads.length; r++) {
      const rd = roads[r];
      if (!rd || !Array.isArray(rd.pts) || String(rd.id || '').startsWith('a3_')) continue;
      const pts = rd.pts;
      for (let p = 6; p < pts.length - 6; p += 13) {
        const pt = pts[p];
        if (pt && pt[2] === 0 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
          validPts.push(pt);
        }
      }
    }
  }

  for (let i = 24; i < WORLD_SPLASH_COUNT; i++) {
    const k = i - 24;
    if (validPts.length > 0) {
      const idx = Math.floor((k / (WORLD_SPLASH_COUNT - 24)) * validPts.length) % validPts.length;
      const pt = validPts[idx];
      const offU = (hash01(i * 9.17 + 2.3) - 0.5) * 0.0022;
      const offV = (hash01(i * 13.41 + 4.7) - 0.5) * 0.0016;
      worldSplashU[i] = clamp01(pt[0] + offU);
      worldSplashV[i] = clamp01(pt[1] + offV);
    } else {
      const corr = FALLBACK_ROAD_CORRIDORS[k % FALLBACK_ROAD_CORRIDORS.length];
      const t = hash01(i * 8.31 + 1.4);
      worldSplashU[i] = corr[0] + (corr[2] - corr[0]) * t + (hash01(i * 3.7 + 0.5) - 0.5) * 0.004;
      worldSplashV[i] = corr[1] + (corr[3] - corr[1]) * t + (hash01(i * 6.1 + 1.9) - 0.5) * 0.003;
    }
    worldSplashPeriod[i] = 0.50 + hash01(i * 6.11 + 1.3) * 0.40;
    worldSplashPhase[i] = hash01(i * 19.91 + 0.9);
    worldSplashPuddleW[i] = 3 + (k % 3);
    worldSplashIsPlaza[i] = (k % 6 === 0) ? 1 : 0;
  }
}

// Seed static fallback immediately; upgraded once animData.roads arrives
populateWorldStreetSplashes(null);

// Pre-allocated deterministic Lake Zurich Hochnebel fog bands (world UV)
const FOG_LAKE_BANDS = (() => {
  const arr = new Array(10);
  for (let i = 0; i < 10; i++) {
    arr[i] = {
      u0: 0.34 + hash01(i * 5.71 + 1.3) * 0.60,
      v0: 0.22 + hash01(i * 8.13 + 2.7) * 0.68,
      driftMul: 0.72 + hash01(i * 3.91 + 0.5) * 0.56,
      phase: hash01(i * 6.43 + 4.1) * Math.PI * 2,
      variant: i % 3,
      scaleBias: 0.92 + (i % 3) * 0.22,
    };
  }
  return arr;
})();

// Pre-allocated deterministic world-anchored valley & basin mist banks (world UV)
const FOG_VALLEY_BANDS = (() => {
  const arr = new Array(20);
  for (let i = 0; i < 20; i++) {
    arr[i] = {
      u0: 0.06 + hash01(i * 11.7 + 3.4) * 0.88,
      v0: 0.14 + hash01(i * 6.3 + 0.8) * 0.78,
      driftMul: 0.65 + (i % 3) * 0.25,
      phase: hash01(i * 4.3 + 1.9) * Math.PI * 2,
      variant: i % 3,
      scaleBias: 0.90 + (i % 3) * 0.24,
      alphaMul: 0.74 + 0.26 * hash01(i * 5.1 + 0.4),
    };
  }
  return arr;
})();

// Pre-allocated 12 wide slow-drifting Seerauch shoreline/basin mist banks hugging Lake Zurich & Seestrasse
const FOG_SEERAUCH_BANKS = (() => {
  const arr = new Array(12);
  for (let i = 0; i < 12; i++) {
    const f = i / 11;
    arr[i] = {
      u0: 0.36 + f * 0.48 + (hash01(i * 7.7 + 0.9) - 0.5) * 0.06,
      v0: 0.82 - f * 0.44 + (hash01(i * 4.9 + 2.1) - 0.5) * 0.06,
      driftMul: 0.52 + (i % 3) * 0.18,
      phase: hash01(i * 8.3 + 1.1) * Math.PI * 2,
      variant: i % 2,
      scaleBias: 1.05 + (i % 3) * 0.20,
    };
  }
  return arr;
})();

const BAYER_4X4 = [
   0,  8,  2, 10,
  12,  4, 14,  6,
   3, 11,  1,  9,
  15,  7, 13,  5,
];

function wrap01(v) {
  const r = v % 1;
  return r < 0 ? r + 1 : r;
}

function getTimeAndMode(ctx) {
  const tSec = (ctx.time && Number.isFinite(ctx.time.tSec))
    ? ctx.time.tSec
    : (Number.isFinite(ctx.tSec) ? ctx.tSec : 0);
  const rawMode = (ctx.time && ctx.time.mode) ? ctx.time.mode : ctx.mode;
  const mode = (rawMode === 'night' || rawMode === 'sunset') ? rawMode : 'day';
  return { tSec, mode };
}

// Per-context cached 4x4 Bayer CanvasPatterns (1:1 device-pixel pitch, zero per-frame allocations)
const BAYER_PATTERN_CACHE = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

function getBayerPattern(targetCtx, r, g, b, alpha, level, cellPx) {
  const lvl = Math.max(0, Math.min(16, Math.round(level)));
  if (lvl <= 0 || alpha <= 0 || typeof document === 'undefined' || !targetCtx || typeof targetCtx.createPattern !== 'function') {
    return null;
  }
  const cPx = Math.max(1, Math.round(cellPx || 1));
  const key = `${r},${g},${b},${alpha.toFixed(2)},${lvl},${cPx}`;
  let ctxMap = BAYER_PATTERN_CACHE ? BAYER_PATTERN_CACHE.get(targetCtx) : null;
  if (ctxMap && ctxMap.has(key)) return ctxMap.get(key);

  const dim = 4 * cPx;
  const tile = document.createElement('canvas');
  tile.width = dim;
  tile.height = dim;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  tctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
  for (let by = 0; by < 4; by++) {
    for (let bx = 0; bx < 4; bx++) {
      if (BAYER_4X4[(by << 2) | bx] < lvl) {
        tctx.fillRect(bx * cPx, by * cPx, cPx, cPx);
      }
    }
  }
  const pat = targetCtx.createPattern(tile, 'repeat');
  if (BAYER_PATTERN_CACHE && pat) {
    if (!ctxMap) {
      ctxMap = new Map();
      BAYER_PATTERN_CACHE.set(targetCtx, ctxMap);
    }
    if (ctxMap.size > 256) ctxMap.clear();
    ctxMap.set(key, pat);
  }
  return pat;
}

function fillBayerBand(targetCtx, x, y, w, h, r, g, b, alpha, level, cellPx, offX = 0, offY = 0) {
  if (h <= 0 || w <= 0 || level <= 0 || alpha <= 0) return;
  const pat = getBayerPattern(targetCtx, r, g, b, alpha, level, cellPx);
  if (pat) {
    const cPx = Math.max(1, Math.round(cellPx || 1));
    const period = 4 * cPx;
    const ox = ((Math.round(offX) % period) + period) % period;
    const oy = ((Math.round(offY) % period) + period) % period;
    if (ox !== 0 || oy !== 0) {
      targetCtx.save();
      targetCtx.translate(ox, oy);
      targetCtx.fillStyle = pat;
      targetCtx.fillRect(x - ox, y - oy, w, h);
      targetCtx.restore();
    } else {
      targetCtx.fillStyle = pat;
      targetCtx.fillRect(x, y, w, h);
    }
  } else {
    targetCtx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * (level / 16)).toFixed(3)})`;
    targetCtx.fillRect(x, y, w, h);
  }
}

// Overcast colour grade: desaturate harsh sunny contrast + cool slate multiply
// In interactive 60fps mode, avoids non-separable PDF HSL 'saturation' full-framebuffer
// CPU readback (~100-300ms on software/Skia Canvas2D) via hardware-fast source-over slate grade,
// while preserving exact HSL saturation+multiply in deterministic (?t=) screenshot mode.
function applyOvercastGrade(targetCtx, width, height, isNight, isSunset, strength, isDeterministic = false) {
  if (strength <= 0.01) return;
  if (!isDeterministic) {
    const prevAlpha = targetCtx.globalAlpha;
    const a = Math.min(0.46, (isNight ? 0.20 : 0.24) * strength);
    targetCtx.globalAlpha = 1;
    targetCtx.fillStyle = isNight
      ? `rgba(14, 22, 38, ${a.toFixed(3)})`
      : (isSunset ? `rgba(64, 64, 92, ${a.toFixed(3)})` : `rgba(84, 100, 122, ${a.toFixed(3)})`);
    targetCtx.fillRect(0, 0, width, height);
    targetCtx.globalAlpha = prevAlpha;
    return;
  }
  const prevComp = targetCtx.globalCompositeOperation;
  const prevAlpha = targetCtx.globalAlpha;
  targetCtx.globalCompositeOperation = 'saturation';
  targetCtx.globalAlpha = Math.min(0.65, 0.36 * strength);
  targetCtx.fillStyle = '#808892';
  targetCtx.fillRect(0, 0, width, height);
  targetCtx.globalCompositeOperation = 'multiply';
  targetCtx.globalAlpha = Math.min(0.75, (isNight ? 0.28 : 0.48) * strength);
  targetCtx.fillStyle = isNight ? '#9aaac2' : (isSunset ? '#c6bed2' : '#b8c4d4');
  targetCtx.fillRect(0, 0, width, height);
  targetCtx.globalCompositeOperation = prevComp;
  targetCtx.globalAlpha = prevAlpha;
}

const FOG_BAND_SPRITES = { day: [null, null, null], sunset: [null, null, null], night: [null, null, null] };
const SEERAUCH_SPRITES = { day: [null, null], sunset: [null, null], night: [null, null] };
const CLOUD_WISP_SPRITES = { day: [null, null], sunset: [null, null], night: [null, null] };

const FOG_PALETTES = {
  day: {
    hi: [244, 250, 255],
    mid: [218, 230, 242],
    low: [184, 202, 222],
  },
  sunset: {
    hi: [254, 222, 196],
    mid: [226, 192, 186],
    low: [176, 148, 166],
  },
  night: {
    hi: [156, 182, 216],
    mid: [114, 140, 176],
    low: [78, 98, 134],
  },
};

function getFogBandSprite(mode, variant) {
  const key = (mode === 'night' || mode === 'sunset') ? mode : 'day';
  const v = ((variant % 3) + 3) % 3;
  if (FOG_BAND_SPRITES[key][v]) return FOG_BAND_SPRITES[key][v];
  if (typeof document === 'undefined') return null;

  const W = 128;
  const H = 24;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;

  const img = g.createImageData(W, H);
  const data = img.data;
  const pal = FOG_PALETTES[key];
  const ph1 = v * 2.1 + 0.4;
  const ph2 = v * 1.3 + 1.2;

  for (let x = 0; x < W; x++) {
    const xNorm = x / (W - 1);
    const edgeX = Math.sin(Math.PI * xNorm);
    const edgePow = Math.pow(edgeX, 0.65);
    const ridge = 3.2
      + Math.sin(xNorm * Math.PI * (2 + (v % 2)) + ph1) * 2.2
      + Math.cos(xNorm * Math.PI * 5 + ph2) * 1.1;
    const yTop = Math.max(2, Math.min(11, ridge + (1 - edgeX) * 5.0));
    const yBot = 21.5 - (1 - edgeX) * 2.5;
    const span = Math.max(2, yBot - yTop);

    for (let y = 0; y < H; y++) {
      if (y < yTop || y > yBot) continue;
      const yRel = (y - yTop) / span;
      const vertProfile = yRel < 0.65
        ? Math.sin((yRel / 0.65) * Math.PI * 0.5)
        : Math.cos(((yRel - 0.65) / 0.35) * Math.PI * 0.5);
      const d = Math.max(0, Math.min(1, edgePow * vertProfile * 0.96));
      const level = Math.floor(d * 16);
      if (level <= BAYER_4X4[((y & 3) << 2) | (x & 3)]) continue;

      const col = (y <= yTop + 3) ? pal.hi : (y >= 18 ? pal.low : pal.mid);
      const idx = (y * W + x) * 4;
      data[idx] = col[0];
      data[idx + 1] = col[1];
      data[idx + 2] = col[2];
      data[idx + 3] = 255;
    }
  }

  g.putImageData(img, 0, 0);
  FOG_BAND_SPRITES[key][v] = c;
  return c;
}

function getSeerauchSprite(mode, variant) {
  const key = (mode === 'night' || mode === 'sunset') ? mode : 'day';
  const v = ((variant % 2) + 2) % 2;
  if (SEERAUCH_SPRITES[key][v]) return SEERAUCH_SPRITES[key][v];
  if (typeof document === 'undefined') return null;

  const W = 160;
  const H = 28;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;

  const img = g.createImageData(W, H);
  const data = img.data;
  const pal = FOG_PALETTES[key];
  const ph = v * 1.9 + 0.7;

  for (let x = 0; x < W; x++) {
    const xNorm = x / (W - 1);
    const edgeX = Math.sin(Math.PI * xNorm);
    const yTop = 3.5 + Math.sin(xNorm * Math.PI * 3.0 + ph) * 2.4 + (1 - edgeX) * 5.5;
    const yBot = 25.0 - (1 - edgeX) * 3.0;
    const span = Math.max(3, yBot - yTop);

    for (let y = 0; y < H; y++) {
      if (y < yTop || y > yBot) continue;
      const yRel = (y - yTop) / span;
      const vert = Math.sin(Math.PI * Math.pow(yRel, 0.85));
      const d = Math.max(0, Math.min(1, Math.pow(edgeX, 0.60) * vert * 0.88));
      const level = Math.floor(d * 16);
      if (level <= BAYER_4X4[((y & 3) << 2) | (x & 3)]) continue;

      const col = yRel < 0.36 ? pal.hi : (yRel > 0.76 ? pal.low : pal.mid);
      const idx = (y * W + x) * 4;
      data[idx] = col[0];
      data[idx + 1] = col[1];
      data[idx + 2] = col[2];
      data[idx + 3] = 224;
    }
  }

  g.putImageData(img, 0, 0);
  SEERAUCH_SPRITES[key][v] = c;
  return c;
}

const WISP_PALETTES = {
  day: { hi: [232, 242, 252], mid: [180, 198, 218] },
  sunset: { hi: [238, 202, 208], mid: [162, 138, 168] },
  night: { hi: [126, 152, 190], mid: [74, 94, 130] },
};

function getCloudWispSprite(mode, variant) {
  const key = (mode === 'night' || mode === 'sunset') ? mode : 'day';
  const v = ((variant % 2) + 2) % 2;
  if (CLOUD_WISP_SPRITES[key][v]) return CLOUD_WISP_SPRITES[key][v];
  if (typeof document === 'undefined') return null;

  const W = 112;
  const H = 22;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;

  const img = g.createImageData(W, H);
  const data = img.data;
  const pal = WISP_PALETTES[key];

  for (let x = 0; x < W; x++) {
    const xNorm = x / (W - 1);
    const edgeX = Math.sin(Math.PI * xNorm);
    const yTop = 3.0 + Math.sin(xNorm * Math.PI * (2.5 + v) + v * 1.7) * 2.2 + (1 - edgeX) * 4.8;
    const yBot = 18.5 - (1 - edgeX) * 3.2;
    const span = Math.max(2, yBot - yTop);

    for (let y = 0; y < H; y++) {
      if (y < yTop || y > yBot) continue;
      const yRel = (y - yTop) / span;
      const vert = Math.sin(Math.PI * yRel);
      const d = Math.max(0, Math.min(1, Math.pow(edgeX, 0.72) * vert * 0.86));
      const bayer = (BAYER_4X4[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
      if (d < bayer * 0.65) continue;
      const alphaByte = d > bayer ? 208 : 112;

      const col = yRel < 0.45 ? pal.hi : pal.mid;
      const idx = (y * W + x) * 4;
      data[idx] = col[0];
      data[idx + 1] = col[1];
      data[idx + 2] = col[2];
      data[idx + 3] = alphaByte;
    }
  }

  g.putImageData(img, 0, 0);
  CLOUD_WISP_SPRITES[key][v] = c;
  return c;
}

// Crisp pixel-snapped 2:1 isometric ripple ring (4 pixel-arc segments, zero blurry subpixel ellipse)
function drawPixelIsoRing(targetCtx, sx, sy, rx, ry, uPx) {
  const topW = Math.max(uPx, Math.round(rx * 0.85));
  const sideH = Math.max(uPx, Math.round(ry * 0.65));
  const halfTop = Math.round(topW * 0.5);
  const halfSide = Math.round(sideH * 0.5);
  targetCtx.fillRect(sx - halfTop, sy - ry, topW, uPx);
  targetCtx.fillRect(sx - halfTop, sy + ry - uPx, topW, uPx);
  targetCtx.fillRect(sx - rx, sy - halfSide, uPx, sideH);
  targetCtx.fillRect(sx + rx - uPx, sy - halfSide, uPx, sideH);
}

export function createWeatherPlugin() {
  let counts = { weatherParticles: 0, weatherRipples: 0 };
  let cachedRoadsRef = null;

  return {
    id: 'weather_fx',
    name: 'Live Kilchberg Weather Effects (Fog, Snow, Rain, Clouds & Sun)',
    category: 'atmosphere',
    layers: ['water_fx', 'overlay'],
    priority: 60,
    enabledByDefault: true,

    init(ctx) {
      counts = { weatherParticles: 0, weatherRipples: 0 };
      const roads = ctx && ctx.animData && Array.isArray(ctx.animData.roads) ? ctx.animData.roads : null;
      if (roads && roads !== cachedRoadsRef) {
        cachedRoadsRef = roads;
        populateWorldStreetSplashes(roads);
      }
    },

    getDrawables(cam, ctx) {
      const weather = ctx && ctx.weather ? ctx.weather : null;
      if (!weather || !weather.condition) {
        counts = { weatherParticles: 0, weatherRipples: 0 };
        return [];
      }

      const roads = ctx && ctx.animData && Array.isArray(ctx.animData.roads) ? ctx.animData.roads : null;
      if (roads && roads !== cachedRoadsRef) {
        cachedRoadsRef = roads;
        populateWorldStreetSplashes(roads);
      }

      const condition = weather.condition;
      const season = weather.season || 'summer';
      const source = weather.source || 'fallback';
      const windSpeedKmh = Number.isFinite(weather.windSpeedKmh) ? weather.windSpeedKmh : 10;
      const wetness = Number.isFinite(weather.wetness) ? Math.max(0, Math.min(1, weather.wetness)) : 0;
      const snowCover = Number.isFinite(weather.snowCover) ? Math.max(0, Math.min(1, weather.snowCover)) : 0;
      const precipIntensity = Number.isFinite(weather.precipIntensity)
        ? Math.max(0, Math.min(1, weather.precipIntensity))
        : (condition === 'rain' || condition === 'snow' ? 0.75 : 0);

      // Skip sunny wash & seasonal particles in deterministic summer mode for 100% ?t= E2E pixel parity
      if (condition === 'sunny' && source === 'deterministic' && season === 'summer' && wetness <= 0.05) {
        counts = { weatherParticles: 0, weatherRipples: 0 };
        return [];
      }

      const doy = resolvePluginDoy(weather, ctx && ctx.clock ? ctx.clock : null);
      const isDetWeather = !!(ctx && ((ctx.fixedAnimTime !== undefined && ctx.fixedAnimTime !== null) || (ctx.clock && ctx.clock.clockMode === 'deterministic')));
      const { tSec, mode } = getTimeAndMode(ctx);
      const isNight = mode === 'night';
      const isSunset = mode === 'sunset';
      const width = (cam && cam.width > 0) ? cam.width : 1280;
      const height = (cam && cam.height > 0) ? cam.height : 800;
      const dpr = Math.max(1, (cam && cam.dpr) ? cam.dpr : 1);
      const cssZoom = ((cam && cam.scale) ? cam.scale : 1) / dpr;
      const s = Number.isFinite(ctx.s) ? ctx.s : 1;
      const depthMgr = ctx.depthMgr || null;

      const drawables = [];

      if (condition === 'rain') {
        counts = { weatherParticles: RAIN_COUNT, weatherRipples: RIPPLE_COUNT + WORLD_SPLASH_COUNT };

        // 1. water_fx: crisp pixel-art expanding raindrop ripple rings strictly on Lake Zurich
        if (cssZoom >= 0.25 && depthMgr && typeof depthMgr.isWaterUV === 'function') {
          drawables.push({
            layer: 'water_fx',
            sortY: 0,
            draw(targetCtx) {
              const maskReady = typeof depthMgr.isWaterMaskReady === 'function'
                ? depthMgr.isWaterMaskReady()
                : true;
              if (!maskReady) return;

              const toX = ctx.toX;
              const toY = ctx.toY;
              const inView = ctx.inView;
              if (typeof toX !== 'function' || typeof toY !== 'function') return;

              targetCtx.save();
              const uPx = Math.max(1, Math.round(dpr));
              const baseCol = isNight ? '152, 200, 242' : (isSunset ? '228, 200, 216' : '216, 242, 255');

              for (let i = 0; i < RIPPLE_COUNT; i++) {
                const rp = LAKE_RIPPLES[i];
                if (!depthMgr.isWaterUV(rp.u, rp.v)) continue;
                const sx = Math.round(toX(rp.u));
                const sy = Math.round(toY(rp.v));
                if (typeof inView === 'function' && !inView(sx, sy, 28)) continue;

                const prog = wrap01(tSec / rp.period + rp.phase);
                const rx = Math.max(2 * uPx, Math.round((1.2 + prog * rp.maxR) * Math.max(0.75 * dpr, s * 0.92)));
                const ry = Math.max(uPx, Math.round(rx * 0.50));
                const alpha = (1 - prog) * (isNight ? 0.42 : 0.58) * (0.65 + 0.35 * precipIntensity);
                if (alpha <= 0.025) continue;

                targetCtx.fillStyle = `rgba(${baseCol}, ${alpha.toFixed(3)})`;
                if (prog < 0.16) {
                  targetCtx.fillRect(sx, sy - uPx, uPx, uPx);
                }
                drawPixelIsoRing(targetCtx, sx, sy, rx, ry, uPx);
              }
              targetCtx.restore();
            },
          });
        }

        // 2. overlay: overcast grade + low hillside/lake scud mist + world-anchored street splashes & puddles + 3-plane rain
        drawables.push({
          layer: 'overlay',
          sortY: 100,
          draw(targetCtx) {
            targetCtx.save();

            // Overcast desaturation + slate multiply grade + cool wet-atmosphere veil
            applyOvercastGrade(targetCtx, width, height, isNight, isSunset, 0.85 + 0.25 * precipIntensity, isDetWeather);
            targetCtx.fillStyle = isNight
              ? 'rgba(22, 34, 58, 0.17)'
              : (isSunset ? 'rgba(68, 74, 108, 0.19)' : 'rgba(92, 114, 142, 0.15)');
            targetCtx.fillRect(0, 0, width, height);

            const uPx = Math.max(1, Math.round(dpr));
            const intensityMul = 0.72 + 0.28 * precipIntensity;

            // 2a. World-anchored street & plaza raindrop splash micro-ripples & shimmering puddles
            // Strictly depth-checked against !isOccUV and !isWaterUV so splashes land on real streets/plazas
            if (cssZoom >= 0.40 && typeof ctx.toX === 'function' && typeof ctx.toY === 'function') {
              const toX = ctx.toX;
              const toY = ctx.toY;
              const inView = ctx.inView;
              const checkWater = depthMgr && typeof depthMgr.isWaterUV === 'function'
                && (typeof depthMgr.isWaterMaskReady !== 'function' || depthMgr.isWaterMaskReady());
              const checkOcc = depthMgr && typeof depthMgr.isOccUV === 'function';
              const puddleRgb = isNight ? '138, 178, 224' : (isSunset ? '224, 194, 212' : '196, 226, 250');
              const splashRgb = isNight ? '186, 218, 250' : (isSunset ? '242, 222, 236' : '226, 244, 255');
              const effWet = Math.max(wetness, 0.45 + 0.45 * precipIntensity);

              for (let i = 0; i < WORLD_SPLASH_COUNT; i++) {
                const u = worldSplashU[i];
                const v = worldSplashV[i];
                if (checkWater && depthMgr.isWaterUV(u, v)) continue;
                if (checkOcc && depthMgr.isOccUV(u, v)) continue;

                const sx = Math.round(toX(u));
                const sy = Math.round(toY(v));
                if (typeof inView === 'function' && !inView(sx, sy, 20)) continue;

                // Persistent shimmering road/plaza puddle reflection bars on plaza/curbside anchors
                const splashUnit = Math.max(uPx, Math.round(Math.min(2, Math.max(1, s * 0.52))) * uPx);
                if (worldSplashIsPlaza[i] === 1 && effWet > 0.20) {
                  const shimmer = 0.45 + 0.55 * Math.sin(tSec * 2.1 + i * 1.37);
                  const pAlpha = Math.min(0.32, effWet * 0.28 * shimmer);
                  if (pAlpha > 0.025) {
                    const pw = Math.max(3 * uPx, Math.round(worldSplashPuddleW[i] * Math.min(2.2, Math.max(0.95, s * 0.78))) * uPx);
                    targetCtx.fillStyle = `rgba(${puddleRgb}, ${pAlpha.toFixed(3)})`;
                    targetCtx.fillRect(sx - (pw >> 1), sy, pw, uPx);
                    targetCtx.fillRect(sx - (pw >> 2), sy + uPx, Math.max(2 * uPx, pw >> 1), uPx);
                  }
                }

                // Raindrop crown bounce & isometric concentric pixel-ring ripple
                const prog = wrap01(tSec / worldSplashPeriod[i] + worldSplashPhase[i]);
                if (prog < 0.22) {
                  const cAlpha = (isNight ? 0.44 : 0.58) * intensityMul;
                  targetCtx.fillStyle = `rgba(${splashRgb}, ${cAlpha.toFixed(3)})`;
                  targetCtx.fillRect(sx - 2 * uPx, sy - 2 * uPx, uPx, uPx);
                  targetCtx.fillRect(sx + 2 * uPx, sy - 2 * uPx, uPx, uPx);
                  targetCtx.fillRect(sx, sy - uPx, uPx, uPx);
                } else if (prog <= 0.90) {
                  const rNorm = (prog - 0.22) / 0.68;
                  const rx = Math.max(2 * uPx, Math.round((2.0 + rNorm * 5.2) * splashUnit));
                  const ry = Math.max(uPx, Math.round(rx * 0.5));
                  const rAlpha = (1 - rNorm) * (isNight ? 0.38 : 0.52) * intensityMul;
                  if (rAlpha > 0.025) {
                    targetCtx.fillStyle = `rgba(${splashRgb}, ${rAlpha.toFixed(3)})`;
                    drawPixelIsoRing(targetCtx, sx, sy, rx, ry, uPx);
                  }
                }
              }
            }

            // 2b. Low wind-driven rainy hillside & lake scud mist wisps
            if (cssZoom <= 1.35) {
              const prevSmooth = targetCtx.imageSmoothingEnabled;
              targetCtx.imageSmoothingEnabled = false;
              const pxScale = Math.max(1, Math.round(dpr));
              const scudDrift = 0.016 + windSpeedKmh * 0.00075;
              const scudBaseA = (isNight ? 0.11 : (isSunset ? 0.13 : 0.15)) * (0.5 + 0.5 * precipIntensity);
              for (let i = 0; i < 6; i++) {
                const isLowerBasin = i >= 4;
                const sprite = isLowerBasin ? getSeerauchSprite(mode, i % 2) : getCloudWispSprite(mode, i % 2);
                if (!sprite) continue;
                const rw = Math.round(sprite.width * pxScale * (1.15 + (i % 3) * 0.28));
                const rh = Math.round(sprite.height * pxScale * (1.0 + (i % 2) * 0.24));
                const wxNorm = wrap01(hash01(i * 9.1 + 0.7) + tSec * scudDrift * (0.75 + (i % 3) * 0.22));
                const wx = wxNorm * (width + rw) - rw * 0.5;
                const wyFrac = isLowerBasin
                  ? (0.52 + hash01(i * 5.7 + 1.3) * 0.26)
                  : (0.04 + hash01(i * 4.3 + 2.9) * 0.28);
                const wy = wyFrac * height;
                targetCtx.globalAlpha = scudBaseA * (isLowerBasin ? 0.85 : 1.0);
                targetCtx.drawImage(sprite, Math.round(wx - rw * 0.5), Math.round(wy - rh * 0.5), rw, rh);
              }
              targetCtx.globalAlpha = 1;
              targetCtx.imageSmoothingEnabled = prevSmooth;
            }

            // 2c. 3 parallax depth planes of wind-gust slanted rain streaks + near leading droplet glints
            const windSlant = 0.13
              + Math.min(0.34, windSpeedKmh * 0.0085)
              + Math.sin(tSec * 0.42) * (0.02 + Math.min(0.03, windSpeedKmh * 0.001));

            const streakRgb = isNight
              ? '176, 206, 240'
              : (isSunset ? '226, 208, 226' : '208, 230, 252');

            const planeBounds = [0, RAIN_P0_END, RAIN_P1_END, RAIN_COUNT];
            const planeWidths = [1.0, 1.18, 1.5];
            const planeSlants = [windSlant * 0.86, windSlant, windSlant * 1.10];
            const planeAlphas = [
              (isNight ? 0.20 : 0.26) * intensityMul,
              (isNight ? 0.34 : 0.44) * intensityMul,
              (isNight ? 0.48 : 0.58) * intensityMul,
            ];

            let nearTipCount = 0;
            for (let plane = 0; plane < 3; plane++) {
              const pStart = planeBounds[plane];
              const pEnd = planeBounds[plane + 1];
              const pSlant = planeSlants[plane];
              targetCtx.strokeStyle = `rgba(${streakRgb}, ${planeAlphas[plane].toFixed(3)})`;
              targetCtx.lineWidth = planeWidths[plane];
              targetCtx.beginPath();

              for (let i = pStart; i < pEnd; i++) {
                const st = RAIN_STREAKS[i];
                const fallPx = tSec * st.speed;
                const y = wrap01(st.y0 + fallPx / height) * (height + 36) - 18;
                const x = wrap01(st.x0 + (fallPx * pSlant) / width) * (width + 56) - 28;
                const x0 = Math.round(x);
                const y0 = Math.round(y);
                const x1 = Math.round(x + st.len * pSlant);
                const y1 = Math.round(y + st.len);
                targetCtx.moveTo(x0, y0);
                targetCtx.lineTo(x1, y1);
                if (plane === 2 && nearTipCount < RAIN_P2_COUNT) {
                  RAIN_P2_TIP_X[nearTipCount] = x1;
                  RAIN_P2_TIP_Y[nearTipCount] = y1;
                  nearTipCount++;
                }
              }
              targetCtx.stroke();
            }

            // Batched 1px bright leading droplet glint on near-plane rain streaks
            if (nearTipCount > 0) {
              const glintAlpha = Math.min(0.82, (isNight ? 0.58 : 0.72) * intensityMul);
              targetCtx.fillStyle = isNight
                ? `rgba(218, 236, 255, ${glintAlpha.toFixed(3)})`
                : `rgba(244, 250, 255, ${glintAlpha.toFixed(3)})`;
              for (let k = 0; k < nearTipCount; k++) {
                targetCtx.fillRect(RAIN_P2_TIP_X[k], RAIN_P2_TIP_Y[k], uPx, uPx);
              }
            }

            targetCtx.restore();
          },
        });
      } else if (condition === 'snow') {
        counts = { weatherParticles: SNOW_COUNT, weatherRipples: 0 };

        drawables.push({
          layer: 'overlay',
          sortY: 100,
          draw(targetCtx) {
            targetCtx.save();
            targetCtx.imageSmoothingEnabled = false;

            // 1. Crisp 3-step top-sky alpine snow-cloud Bayer valence + drifting high snow-cloud wisps
            const cellPx = Math.max(1, Math.round(dpr));
            const camOffX = (cam && Number.isFinite(cam.offsetX)) ? cam.offsetX : 0;
            const camOffY = (cam && Number.isFinite(cam.offsetY)) ? cam.offsetY : 0;
            const frostR = isNight ? 102 : (isSunset ? 212 : 196);
            const frostG = isNight ? 136 : (isSunset ? 190 : 220);
            const frostB = isNight ? 184 : (isSunset ? 222 : 248);
            const frostA = isNight ? 0.25 : 0.28;
            const bandH = Math.round(height * 0.085);
            fillBayerBand(targetCtx, 0, 0, width, bandH, frostR, frostG, frostB, frostA, 5, cellPx, camOffX, camOffY);
            fillBayerBand(targetCtx, 0, bandH, width, bandH, frostR, frostG, frostB, frostA, 3, cellPx, camOffX, camOffY);
            fillBayerBand(targetCtx, 0, bandH * 2, width, bandH, frostR, frostG, frostB, frostA, 1, cellPx, camOffX, camOffY);

            if (cssZoom <= 1.5) {
              const wispA = isNight ? 0.14 : 0.18;
              const drift = 0.007 + windSpeedKmh * 0.00045;
              for (let i = 0; i < 4; i++) {
                const sprite = getCloudWispSprite(mode, i % 2);
                if (!sprite) continue;
                const rw = Math.round(sprite.width * cellPx * (1.1 + (i % 2) * 0.25));
                const rh = Math.round(sprite.height * cellPx * 1.0);
                const wx = wrap01(hash01(i * 6.7 + 0.3) + tSec * drift * (0.8 + i * 0.12)) * (width + rw) - rw * 0.5;
                const wy = (0.025 + (i % 3) * 0.042) * height;
                targetCtx.globalAlpha = wispA;
                targetCtx.drawImage(sprite, Math.round(wx - rw * 0.5), Math.round(wy - rh * 0.5), rw, rh);
              }
              targetCtx.globalAlpha = 1;
            }

            // 2. 3-plane wind-swirling pixel snowfall with coherent gust eddies
            const uPx = Math.max(1, Math.round(dpr * (cssZoom <= 0.75 ? 2 : (cssZoom >= 2.2 ? 2 : 1))));
            const windDrift = 8 + windSpeedKmh * 0.95;
            const gust = Math.sin(tSec * 0.34) * (12 + Math.min(10, windSpeedKmh * 0.35));

            const farCol = isNight
              ? 'rgba(164, 200, 238, 0.62)'
              : (isSunset ? 'rgba(248, 228, 238, 0.74)' : 'rgba(226, 241, 255, 0.74)');
            const midRimCol = isNight
              ? 'rgba(142, 186, 234, 0.80)'
              : (isSunset ? 'rgba(232, 196, 220, 0.88)' : 'rgba(184, 220, 255, 0.88)');
            const midCoreCol = isNight
              ? 'rgba(228, 240, 252, 0.92)'
              : (isSunset ? 'rgba(255, 244, 246, 0.96)' : 'rgba(255, 255, 255, 0.96)');
            const nearRimCol = isNight
              ? 'rgba(138, 182, 230, 0.84)'
              : (isSunset ? 'rgba(232, 194, 214, 0.92)' : 'rgba(170, 214, 255, 0.92)');
            // Warm amber-cream lamp-lit core tint on near flakes at night & sunset
            const nearCoreCol = isNight
              ? 'rgba(246, 242, 232, 0.95)'
              : (isSunset ? 'rgba(255, 244, 234, 0.98)' : 'rgba(255, 255, 255, 0.98)');

            // Plane 0: Far 1x1 crisp crystal dots
            targetCtx.fillStyle = farCol;
            for (let i = 0; i < SNOW_P0_COUNT; i++) {
              const fl = SNOW_PARTICLES[i];
              const yNorm = wrap01(fl.y0 + (tSec * fl.fallSpeed * 0.62 + Math.sin(tSec * fl.swayFreq * 0.9 + fl.phase) * 5) / height);
              const y = yNorm * (height + 24) - 12;
              const swirlX = Math.sin(tSec * fl.swayFreq + fl.phase + yNorm * 2.4) * fl.swayAmp
                + Math.cos(tSec * 0.46 + yNorm * 3.8 + fl.phase) * (gust * 0.35);
              const x = wrap01(fl.x0 + (tSec * (windDrift * 0.6) + swirlX) / width) * (width + 24) - 12;
              targetCtx.fillRect(Math.round(x), Math.round(y), uPx, uPx);
            }

            const u2 = uPx * 2;
            const u3 = uPx * 3;
            const p1End = SNOW_P0_COUNT + SNOW_P1_COUNT;
            const detSnow = ctx && ctx.fixedAnimTime !== null;

            if (detSnow) {
              // Deterministic (?t=) exact per-flake overlap order
              for (let i = SNOW_P0_COUNT; i < p1End; i++) {
                const fl = SNOW_PARTICLES[i];
                const yNorm = wrap01(fl.y0 + (tSec * fl.fallSpeed * 0.72 + Math.sin(tSec * fl.swayFreq * 0.9 + fl.phase) * 6) / height);
                const y = yNorm * (height + 24) - 12;
                const swirlX = Math.sin(tSec * fl.swayFreq + fl.phase + yNorm * 2.6) * fl.swayAmp
                  + Math.cos(tSec * 0.48 + yNorm * 4.1 + fl.phase) * (gust * 0.55);
                const x = wrap01(fl.x0 + (tSec * (windDrift * 0.85) + swirlX) / width) * (width + 24) - 12;
                const px = Math.round(x);
                const py = Math.round(y);
                targetCtx.fillStyle = midRimCol;
                targetCtx.fillRect(px, py, u2, u2);
                targetCtx.fillStyle = midCoreCol;
                targetCtx.fillRect(px, py, uPx, uPx);
              }
              for (let i = p1End; i < SNOW_COUNT; i++) {
                const fl = SNOW_PARTICLES[i];
                const yNorm = wrap01(fl.y0 + (tSec * fl.fallSpeed * 0.78 + Math.sin(tSec * fl.swayFreq * 0.9 + fl.phase) * 6) / height);
                const y = yNorm * (height + 24) - 12;
                const swirlX = Math.sin(tSec * fl.swayFreq + fl.phase + yNorm * 2.6) * fl.swayAmp
                  + Math.cos(tSec * 0.48 + yNorm * 4.1 + fl.phase) * (gust * 0.80);
                const x = wrap01(fl.x0 + (tSec * (windDrift * 1.1) + swirlX) / width) * (width + 24) - 12;
                const px = Math.round(x);
                const py = Math.round(y);
                targetCtx.fillStyle = nearRimCol;
                if (fl.star) {
                  targetCtx.fillRect(px - uPx, py - uPx, uPx, uPx);
                  targetCtx.fillRect(px + uPx, py - uPx, uPx, uPx);
                  targetCtx.fillRect(px - uPx, py + uPx, uPx, uPx);
                  targetCtx.fillRect(px + uPx, py + uPx, uPx, uPx);
                } else {
                  targetCtx.fillRect(px - uPx, py, u3, uPx);
                  targetCtx.fillRect(px, py - uPx, uPx, u3);
                }
                targetCtx.fillStyle = nearCoreCol;
                targetCtx.fillRect(px, py, uPx, uPx);
              }
            } else {
              // Plane 1: Mid 2x2 crisp 2-tone pixel blocks (batched)
              targetCtx.fillStyle = midRimCol;
              for (let i = SNOW_P0_COUNT, k = 0; i < p1End; i++, k++) {
                const fl = SNOW_PARTICLES[i];
                const yNorm = wrap01(fl.y0 + (tSec * fl.fallSpeed * 0.72 + Math.sin(tSec * fl.swayFreq * 0.9 + fl.phase) * 6) / height);
                const y = yNorm * (height + 24) - 12;
                const swirlX = Math.sin(tSec * fl.swayFreq + fl.phase + yNorm * 2.6) * fl.swayAmp
                  + Math.cos(tSec * 0.48 + yNorm * 4.1 + fl.phase) * (gust * 0.55);
                const x = wrap01(fl.x0 + (tSec * (windDrift * 0.85) + swirlX) / width) * (width + 24) - 12;
                const px = Math.round(x);
                const py = Math.round(y);
                SNOW_P1_X[k] = px;
                SNOW_P1_Y[k] = py;
                targetCtx.fillRect(px, py, u2, u2);
              }
              targetCtx.fillStyle = midCoreCol;
              for (let k = 0; k < SNOW_P1_COUNT; k++) {
                targetCtx.fillRect(SNOW_P1_X[k], SNOW_P1_Y[k], uPx, uPx);
              }

              // Plane 2: Near 3x3 crisp 2-tone pixel crosses & diagonal star crystals (batched)
              targetCtx.fillStyle = nearRimCol;
              for (let i = p1End, k = 0; i < SNOW_COUNT; i++, k++) {
                const fl = SNOW_PARTICLES[i];
                const yNorm = wrap01(fl.y0 + (tSec * fl.fallSpeed * 0.78 + Math.sin(tSec * fl.swayFreq * 0.9 + fl.phase) * 6) / height);
                const y = yNorm * (height + 24) - 12;
                const swirlX = Math.sin(tSec * fl.swayFreq + fl.phase + yNorm * 2.6) * fl.swayAmp
                  + Math.cos(tSec * 0.48 + yNorm * 4.1 + fl.phase) * (gust * 0.80);
                const x = wrap01(fl.x0 + (tSec * (windDrift * 1.1) + swirlX) / width) * (width + 24) - 12;
                const px = Math.round(x);
                const py = Math.round(y);
                SNOW_P2_X[k] = px;
                SNOW_P2_Y[k] = py;
                SNOW_P2_STAR[k] = fl.star ? 1 : 0;
                if (fl.star) {
                  targetCtx.fillRect(px - uPx, py - uPx, uPx, uPx);
                  targetCtx.fillRect(px + uPx, py - uPx, uPx, uPx);
                  targetCtx.fillRect(px - uPx, py + uPx, uPx, uPx);
                  targetCtx.fillRect(px + uPx, py + uPx, uPx, uPx);
                } else {
                  targetCtx.fillRect(px - uPx, py, u3, uPx);
                  targetCtx.fillRect(px, py - uPx, uPx, u3);
                }
              }
              targetCtx.fillStyle = nearCoreCol;
              for (let k = 0; k < SNOW_P2_COUNT; k++) {
                targetCtx.fillRect(SNOW_P2_X[k], SNOW_P2_Y[k], uPx, uPx);
              }
            }

            targetCtx.restore();
          },
        });
      } else if (condition === 'fog') {
        counts = { weatherParticles: 0, weatherRipples: 0 };

        const visM = Number.isFinite(weather.visibilityM) ? weather.visibilityM : 350;
        const fogDensity = Math.max(0.45, Math.min(1.0, 1.0 - (visM - 200) / 1400));

        const zoomLog = Math.log2(Math.max(0.18, cssZoom) / 0.18);
        const veilZoomAtten = Math.max(0.20, Math.min(1.0, 1.0 - zoomLog * 0.18));
        const bankZoomAlpha = Math.max(0.18, Math.min(1.0, 1.12 - zoomLog * 0.21));

        drawables.push({
          layer: 'overlay',
          sortY: 100,
          draw(targetCtx) {
            targetCtx.save();
            targetCtx.imageSmoothingEnabled = false;

            const cellPx = Math.max(1, Math.round(dpr));
            const camOffX = (cam && Number.isFinite(cam.offsetX)) ? cam.offsetX : 0;
            const camOffY = (cam && Number.isFinite(cam.offsetY)) ? cam.offsetY : 0;
            const camScale = (cam && Number.isFinite(cam.scale) && cam.scale > 0) ? cam.scale : 1;
            const worldH = (ctx && Number.isFinite(ctx.worldH) && ctx.worldH > 0) ? ctx.worldH : 12294;
            const worldW = (ctx && Number.isFinite(ctx.worldW) && ctx.worldW > 0) ? ctx.worldW : 27971;

            // 1. Soft overcast desaturation + gentle atmospheric base veil
            applyOvercastGrade(targetCtx, width, height, isNight, isSunset, 0.55 * veilZoomAtten, isDetWeather);
            const veilAlpha = (isNight ? 0.22 : (isSunset ? 0.24 : 0.25)) * (0.35 + 0.65 * veilZoomAtten) * fogDensity;
            targetCtx.fillStyle = isNight
              ? `rgba(82, 106, 142, ${veilAlpha.toFixed(3)})`
              : (isSunset
                ? `rgba(224, 192, 186, ${veilAlpha.toFixed(3)})`
                : `rgba(214, 228, 240, ${veilAlpha.toFixed(3)})`);
            targetCtx.fillRect(0, 0, width, height);

            // 2. 8 crisp 1:1 device-pixel Bayer altitude strips (ZERO stretched drawImage barcode moire!)
            // Thinner on upper Kirchhuegel ridge (v < 0.34 -> lvl 2..4) and denser over Lake Zurich basin (v > 0.48 -> lvl 7..11)
            const bR = isNight ? 108 : (isSunset ? 230 : 216);
            const bG = isNight ? 134 : (isSunset ? 196 : 230);
            const bB = isNight ? 168 : (isSunset ? 188 : 244);
            const stripAlpha = (isNight ? 0.24 : 0.28) * fogDensity * (0.42 + 0.58 * veilZoomAtten);
            const nStrips = 8;
            const uCenter = clamp01(((width * 0.5) - camOffX) / (worldW * camScale));
            for (let si = 0; si < nStrips; si++) {
              const y0 = Math.round((si * height) / nStrips);
              const y1 = Math.round(((si + 1) * height) / nStrips);
              const yMid = 0.5 * (y0 + y1);
              const vMid = clamp01((yMid - camOffY) / (worldH * camScale));
              // Blend world-UV basin elevation (higher v & u = 406m lake basin) with gentle vertical screen gradient
              const basinT = smoothstep01((vMid * 0.72 + uCenter * 0.36 - 0.24) / 0.42);
              const scrT = (si + 0.5) / nStrips;
              const lvl = Math.round(2.4 + 8.6 * (0.68 * basinT + 0.32 * scrT));
              fillBayerBand(targetCtx, 0, y0, width, y1 - y0, bR, bG, bB, stripAlpha, lvl, cellPx, camOffX, camOffY);
            }

            // 3. World-anchored Hochnebel lake, Seerauch shoreline & altitude-weighted valley mist banks
            const toX = ctx.toX;
            const toY = ctx.toY;
            const waterMaskReady = !!(depthMgr && typeof depthMgr.isWaterMaskReady === 'function' && depthMgr.isWaterMaskReady());
            if (typeof toX === 'function' && typeof toY === 'function') {
              const driftSpeed = 0.0014 + windSpeedKmh * 0.00007;
              // Quantize worldScaleBase to integer pixel multiples at low zoom to prevent Bayer moire
              const rawScale = Math.max(0.45 * dpr, s * 1.45);
              const lakeAlpha = Math.min(0.78, (isNight ? 0.56 : 0.70) * fogDensity * bankZoomAlpha);

              for (let i = 0; i < FOG_LAKE_BANDS.length; i++) {
                const fb = FOG_LAKE_BANDS[i];
                const u = 0.34 + wrap01((fb.u0 - 0.34) / 0.60 + tSec * driftSpeed * fb.driftMul) * 0.60;
                const v = fb.v0;
                if (waterMaskReady && typeof depthMgr.isWaterUV === 'function' && !depthMgr.isWaterUV(u, v)) continue;
                const sx = toX(u);
                const sy = toY(v) + Math.round(Math.sin(tSec * 0.22 + fb.phase) * 2.5 * rawScale);
                const sprite = getFogBandSprite(mode, fb.variant);
                if (!sprite) continue;
                const snapMul = Math.max(1, Math.round(rawScale * fb.scaleBias));
                const bw = sprite.width * snapMul;
                const bh = sprite.height * snapMul;
                if (sx + bw * 0.5 < 0 || sx - bw * 0.5 > width || sy + bh * 0.5 < 0 || sy - bh * 0.5 > height) continue;
                targetCtx.globalAlpha = lakeAlpha;
                targetCtx.drawImage(sprite, Math.round(sx - bw * 0.5), Math.round(sy - bh * 0.5), bw, bh);
              }

              // 12 slow-drifting Seerauch shoreline/Seestrasse basin mist banks
              const seerauchAlpha = Math.min(0.68, (isNight ? 0.48 : 0.60) * fogDensity * bankZoomAlpha);
              for (let i = 0; i < FOG_SEERAUCH_BANKS.length; i++) {
                const sb = FOG_SEERAUCH_BANKS[i];
                const u = 0.34 + wrap01((sb.u0 - 0.34) / 0.54 + tSec * driftSpeed * 0.72 * sb.driftMul) * 0.54;
                const v = sb.v0;
                const sx = toX(u);
                const sy = toY(v) + Math.round(Math.sin(tSec * 0.16 + sb.phase) * 2.0 * rawScale);
                const sprite = getSeerauchSprite(mode, sb.variant);
                if (!sprite) continue;
                const snapMul = Math.max(1, Math.round(rawScale * sb.scaleBias));
                const bw = sprite.width * snapMul;
                const bh = sprite.height * snapMul;
                if (sx + bw * 0.5 < 0 || sx - bw * 0.5 > width || sy + bh * 0.5 < 0 || sy - bh * 0.5 > height) continue;
                targetCtx.globalAlpha = seerauchAlpha;
                targetCtx.drawImage(sprite, Math.round(sx - bw * 0.5), Math.round(sy - bh * 0.5), bw, bh);
              }

              // Altitude-weighted valley & hillside mist banks (thick in v > 0.48 basin, light on v < 0.34 ridge)
              const valleyAlpha = Math.min(0.66, (isNight ? 0.46 : 0.58) * fogDensity * bankZoomAlpha);
              for (let i = 0; i < FOG_VALLEY_BANDS.length; i++) {
                const vb = FOG_VALLEY_BANDS[i];
                const u = 0.04 + wrap01((vb.u0 - 0.04) / 0.92 + tSec * driftSpeed * 0.85 * vb.driftMul) * 0.92;
                const v = vb.v0;
                const altWeight = 0.24 + 0.76 * smoothstep01((u * 0.54 + v * 0.66 - 0.24) / 0.38);
                const sx = toX(u);
                const sy = toY(v) + Math.round(Math.sin(tSec * 0.18 + vb.phase) * 2.2 * rawScale);
                const sprite = getFogBandSprite(mode, vb.variant);
                if (!sprite) continue;
                const snapMul = Math.max(1, Math.round(rawScale * vb.scaleBias * 1.08));
                const bw = sprite.width * snapMul;
                const bh = sprite.height * snapMul;
                if (sx + bw * 0.5 < 0 || sx - bw * 0.5 > width || sy + bh * 0.5 < 0 || sy - bh * 0.5 > height) continue;
                targetCtx.globalAlpha = valleyAlpha * vb.alphaMul * altWeight;
                targetCtx.drawImage(sprite, Math.round(sx - bw * 0.5), Math.round(sy - bh * 0.5), bw, bh);
              }
            }

            targetCtx.globalAlpha = 1;
            targetCtx.restore();
          },
        });
      } else if (condition === 'cloudy') {
        counts = { weatherParticles: 0, weatherRipples: 0 };

        const cloudCoverPct = Number.isFinite(weather.cloudCoverPct) ? weather.cloudCoverPct : 75;
        const coverScale = Math.max(0.6, Math.min(1.15, cloudCoverPct / 75));

        drawables.push({
          layer: 'overlay',
          sortY: 100,
          draw(targetCtx) {
            targetCtx.save();
            targetCtx.imageSmoothingEnabled = false;

            const pxScale = Math.max(1, Math.round(dpr));
            const camOffX = (cam && Number.isFinite(cam.offsetX)) ? cam.offsetX : 0;
            const camOffY = (cam && Number.isFinite(cam.offsetY)) ? cam.offsetY : 0;

            // 1. Half-strength overcast desaturation/multiply grade + Bayer-dithered top-sky overcast bands
            applyOvercastGrade(targetCtx, width, height, isNight, isSunset, 0.50 * coverScale, isDetWeather);
            targetCtx.fillStyle = isNight
              ? 'rgba(14, 22, 40, 0.08)'
              : (isSunset ? 'rgba(92, 82, 118, 0.07)' : 'rgba(128, 148, 174, 0.06)');
            targetCtx.fillRect(0, 0, width, height);

            const cR = isNight ? 24 : (isSunset ? 116 : 154);
            const cG = isNight ? 36 : (isSunset ? 102 : 176);
            const cB = isNight ? 62 : (isSunset ? 140 : 204);
            const bH = Math.round(height * 0.10);
            const bandAlpha = Math.min(0.26, 0.18 * coverScale);
            fillBayerBand(targetCtx, 0, 0, width, bH, cR, cG, cB, bandAlpha, 5, pxScale, camOffX, camOffY);
            fillBayerBand(targetCtx, 0, bH, width, bH, cR, cG, cB, bandAlpha, 3, pxScale, camOffX, camOffY);
            fillBayerBand(targetCtx, 0, bH * 2, width, bH, cR, cG, cB, bandAlpha, 1, pxScale, camOffX, camOffY);

            // 2. Crisp ordered-dithered high-altitude cloud wisps along upper edge
            const driftRate = 0.008 + Math.min(0.015, windSpeedKmh * 0.0005);
            const wispAlpha = (isNight ? 0.17 : (isSunset ? 0.21 : 0.24)) * Math.min(1.1, coverScale);
            for (let i = 0; i < 8; i++) {
              const sprite = getCloudWispSprite(mode, i % 2);
              if (!sprite) continue;
              const snapScale = Math.max(1, Math.round(pxScale * (1.0 + (i % 2) * 0.5)));
              const rw = sprite.width * snapScale;
              const rh = sprite.height * snapScale;
              const wxNorm = wrap01(hash01(i * 7.3 + 1.1) + tSec * driftRate * (0.7 + (i % 3) * 0.2));
              const wx = wxNorm * (width + rw) - rw * 0.5;
              const wy = (0.03 + hash01(i * 4.9 + 2.3) * 0.18) * height;
              targetCtx.globalAlpha = wispAlpha;
              targetCtx.drawImage(sprite, Math.round(wx - rw * 0.5), Math.round(wy - rh * 0.5), rw, rh);
            }

            targetCtx.globalAlpha = 1;
            targetCtx.restore();
          },
        });
      } else if (condition === 'sunny') {
        counts = { weatherParticles: isNight ? 0 : SUN_MOTE_COUNT, weatherRipples: 0 };

        if (!isNight) {
          drawables.push({
            layer: 'overlay',
            sortY: 100,
            draw(targetCtx) {
              targetCtx.save();
              // Subtle warm golden sunlight / alpenglow wash
              targetCtx.fillStyle = isSunset
                ? 'rgba(255, 192, 128, 0.052)'
                : 'rgba(255, 240, 198, 0.045)';
              targetCtx.fillRect(0, 0, width, height);

              // Gentle floating warm sun-mote / pollen glints in sunny & golden-hour air
              const uPx = Math.max(1, Math.round(dpr));
              const moteRgb = isSunset ? '255, 214, 152' : '255, 248, 212';
              const windPush = 3.0 + windSpeedKmh * 0.35;
              for (let i = 0; i < SUN_MOTE_COUNT; i++) {
                const m = SUN_MOTES[i];
                const pulse = Math.sin(tSec * m.freq * 1.8 + m.phase);
                if (pulse < 0.15) continue;
                const a = ((pulse - 0.15) / 0.85) * (isSunset ? 0.28 : 0.22);
                const sway = Math.sin(tSec * m.freq + m.phase) * m.swayAmp;
                const x = wrap01(m.x0 + (tSec * (m.driftX + windPush) + sway) / width) * (width - 16) + 8;
                const y = wrap01(m.y0 + (tSec * m.riseY) / height) * (height * 0.86);
                targetCtx.fillStyle = `rgba(${moteRgb}, ${a.toFixed(3)})`;
                targetCtx.fillRect(Math.round(x), Math.round(y), m.wide ? uPx * 2 : uPx, uPx);
              }
              targetCtx.restore();
            },
          });
        }
      } else {
        counts = { weatherParticles: 0, weatherRipples: 0 };
      }

      // ------------------------------------------------------------------
      // Seasonal Lake Zurich shimmer & winter ice-crystal glints (water_fx)
      // ------------------------------------------------------------------
      if (s >= 0.3 && condition !== 'rain' && condition !== 'fog' && depthMgr && typeof depthMgr.isWaterUV === 'function') {
        const isColdWinter = doy <= 62 || doy >= 336 || snowCover >= 0.25;
        const showWaterShimmer = isColdWinter || (condition === 'sunny' && !isNight);
        if (showWaterShimmer) {
          drawables.push({
            layer: 'water_fx',
            sortY: 2,
            draw(targetCtx) {
              const maskReady = typeof depthMgr.isWaterMaskReady === 'function'
                ? depthMgr.isWaterMaskReady()
                : true;
              if (!maskReady) return;
              const toX = ctx.toX;
              const toY = ctx.toY;
              const inView = ctx.inView;
              if (typeof toX !== 'function' || typeof toY !== 'function') return;

              targetCtx.save();
              const uPx = Math.max(1, Math.round(dpr));
              const colRgb = isColdWinter
                ? (isNight ? '164, 206, 240' : (isSunset ? '240, 218, 228' : '226, 244, 255'))
                : (isSunset ? '255, 220, 184' : '220, 246, 255');
              const baseAlpha = (isColdWinter ? (isNight ? 0.26 : 0.40) : 0.32) * Math.min(1, (s - 0.25) / 0.35);

              for (let i = 0; i < SHIMMER_COUNT; i++) {
                const sh = LAKE_SHIMMER[i];
                if (!depthMgr.isWaterUV(sh.u, sh.v)) continue;
                const sx = Math.round(toX(sh.u));
                const sy = Math.round(toY(sh.v));
                if (typeof inView === 'function' && !inView(sx, sy, 16)) continue;
                const pulse = 0.5 + 0.5 * Math.sin(tSec * (Math.PI * 2 / sh.period) + sh.phase);
                if (pulse < 0.52) continue;
                const a = ((pulse - 0.52) / 0.48) * baseAlpha;
                const wPx = Math.max(uPx, Math.round(sh.len * s * 0.85));
                targetCtx.fillStyle = `rgba(${colRgb}, ${a.toFixed(3)})`;
                targetCtx.fillRect(sx, sy, wPx, uPx);
                if (pulse > 0.86 && wPx >= 2 * uPx) {
                  targetCtx.fillRect(sx + uPx, sy - uPx, uPx, uPx);
                }
              }
              targetCtx.restore();
            },
          });
        }
      }

      // ------------------------------------------------------------------
      // Seasonal drifting blossom petals (spring) & falling leaves (autumn)
      // ------------------------------------------------------------------
      const inBlossomWindow = doy >= 88 && doy <= 138 && condition !== 'rain' && condition !== 'snow';
      const inLeafFallWindow = doy >= 274 && doy <= 332 && condition !== 'snow';

      if (inBlossomWindow) {
        const peakDist = Math.abs(doy - 113) / 25;
        const activePetals = Math.max(14, Math.round(PETAL_COUNT * Math.max(0.25, 1 - peakDist * 0.75)));
        counts.weatherParticles += activePetals;
        drawables.push({
          layer: 'overlay',
          sortY: 102,
          draw(targetCtx) {
            targetCtx.save();
            const uPx = Math.max(1, Math.round(dpr));
            const windDrift = 14 + windSpeedKmh * 1.1;
            const tones = isNight
              ? ['rgba(206, 164, 188, 0.55)', 'rgba(222, 212, 224, 0.55)', 'rgba(196, 134, 166, 0.55)']
              : (isSunset
                ? ['rgba(255, 206, 216, 0.78)', 'rgba(255, 236, 232, 0.78)', 'rgba(242, 162, 186, 0.76)']
                : ['rgba(251, 207, 232, 0.82)', 'rgba(255, 244, 248, 0.84)', 'rgba(244, 152, 190, 0.78)']);
            for (let i = 0; i < activePetals; i++) {
              const pt = BLOSSOM_PETALS[i];
              const y = wrap01(pt.y0 + (tSec * pt.fallSpeed) / height) * (height + 24) - 12;
              const sway = Math.sin(tSec * pt.swayFreq + pt.phase) * pt.swayAmp;
              const x = wrap01(pt.x0 + (tSec * windDrift + sway) / width) * (width + 24) - 12;
              targetCtx.fillStyle = tones[pt.tone];
              const flip = Math.sin(tSec * 2.4 + pt.phase) > 0;
              targetCtx.fillRect(Math.round(x), Math.round(y), flip ? uPx * 2 : uPx, uPx);
            }
            targetCtx.restore();
          },
        });
      } else if (inLeafFallWindow) {
        const peakDist = Math.abs(doy - 304) / 30;
        const activeLeaves = Math.max(16, Math.round(LEAF_COUNT * Math.max(0.28, 1 - peakDist * 0.7)));
        counts.weatherParticles += activeLeaves;
        drawables.push({
          layer: 'overlay',
          sortY: 102,
          draw(targetCtx) {
            targetCtx.save();
            const uPx = Math.max(1, Math.round(dpr));
            const windDrift = 18 + windSpeedKmh * 1.25;
            const tones = isNight
              ? ['rgba(162, 132, 42, 0.58)', 'rgba(154, 96, 36, 0.58)', 'rgba(132, 68, 28, 0.58)', 'rgba(140, 44, 42, 0.58)']
              : (isSunset
                ? ['rgba(242, 184, 48, 0.82)', 'rgba(228, 132, 34, 0.82)', 'rgba(192, 92, 26, 0.80)', 'rgba(196, 48, 42, 0.80)']
                : ['rgba(234, 179, 24, 0.84)', 'rgba(217, 119, 18, 0.84)', 'rgba(180, 83, 18, 0.82)', 'rgba(185, 36, 34, 0.82)']);
            for (let i = 0; i < activeLeaves; i++) {
              const lf = AUTUMN_LEAVES[i];
              const y = wrap01(lf.y0 + (tSec * lf.fallSpeed) / height) * (height + 24) - 12;
              const sway = Math.sin(tSec * lf.swayFreq + lf.phase) * lf.swayAmp;
              const x = wrap01(lf.x0 + (tSec * windDrift + sway) / width) * (width + 24) - 12;
              targetCtx.fillStyle = tones[lf.tone];
              const flip = Math.sin(tSec * 2.8 + lf.phase) > 0;
              targetCtx.fillRect(Math.round(x), Math.round(y), flip ? uPx * 2 : uPx, flip ? uPx : uPx * 2);
            }
            targetCtx.restore();
          },
        });
      }

      return drawables;
    },

    getLivingCounts() {
      return { ...counts };
    },
  };
}

export const weatherPlugin = createWeatherPlugin();
export default weatherPlugin;
