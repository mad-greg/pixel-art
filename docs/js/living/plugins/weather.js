/**
 * Live Weather Visual Effects Plugin for Kilchberg Pixel-Art Diorama (v16.0).
 *
 * Layers:
 *   - 'water_fx': expanding Lake Zurich raindrop ripple rings (strictly water-masked)
 *   - 'overlay':
 *       * Fog: crisp 90s SVGA Bayer-dithered Lake Zurich Hochnebel bands + drifting mist ribbons
 *       * Snow: crisp 2-step alpine frost band + 480 zoom-aware 1x1/2x2/3x3 pixel-cross snowflakes
 *       * Rain: cool overcast veil + 180 deterministic slanted rain streaks across 2 depth planes
 *               + subtle street splash ticks when zoomed in
 *       * Cloudy: crisp 4-step Bayer-dithered overcast sky bands + pixel-art high-altitude cloud wisps
 *       * Sunny: subtle warm directional sunlight wash (skipped in deterministic summer mode
 *                so ?t= E2E tests stay 100% pixel-identical)
 *
 * Zero radial/linear gradients, zero Math.random(), pre-allocated deterministic tables.
 */

function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

const SNOW_COUNT = 640;
const RAIN_COUNT = 180;
const RIPPLE_COUNT = 64;
const SPLASH_COUNT = 32;
const SHIMMER_COUNT = 64;
const PETAL_COUNT = 56;
const LEAF_COUNT = 64;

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
// plane 0: far (1x1), plane 1: mid (soft 5x5 halo), plane 2: near (soft 7x7 halo)
const SNOW_PARTICLES = (() => {
  const arr = new Array(SNOW_COUNT);
  for (let i = 0; i < SNOW_COUNT; i++) {
    const plane = i < 240 ? 0 : (i < 480 ? 1 : 2);
    const speedBase = plane === 0 ? 22 : (plane === 1 ? 38 : 56);
    arr[i] = {
      x0: hash01(i * 1.73 + 0.11),
      y0: hash01(i * 2.91 + 0.37),
      fallSpeed: speedBase + hash01(i * 4.17 + 0.53) * (plane === 0 ? 12 : 18),
      swayAmp: (plane === 0 ? 8 : (plane === 1 ? 14 : 22)) * (0.6 + 0.8 * hash01(i * 5.63 + 0.19)),
      swayFreq: 0.55 + hash01(i * 7.19 + 0.83) * 0.9,
      phase: hash01(i * 9.37 + 0.41) * Math.PI * 2,
      plane,
    };
  }
  return arr;
})();

// Pre-allocated scratch coordinate buffers for interactive snow batching (zero per-frame alloc)
const SNOW_P1_COUNT = 240;
const SNOW_P2_COUNT = SNOW_COUNT - 480;
const SNOW_P1_X = new Int32Array(SNOW_P1_COUNT);
const SNOW_P1_Y = new Int32Array(SNOW_P1_COUNT);
const SNOW_P2_X = new Int32Array(SNOW_P2_COUNT);
const SNOW_P2_Y = new Int32Array(SNOW_P2_COUNT);

// Pre-allocated deterministic rain streak table across 2 depth planes (0: far, 1: near)
const RAIN_STREAKS = (() => {
  const arr = new Array(RAIN_COUNT);
  for (let i = 0; i < RAIN_COUNT; i++) {
    const plane = i < 105 ? 0 : 1;
    arr[i] = {
      x0: hash01(i * 3.13 + 11.7),
      y0: hash01(i * 5.47 + 23.1),
      speed: (plane === 0 ? 340 : 520) + hash01(i * 7.81 + 3.9) * 140,
      len: (plane === 0 ? 10 : 16) + hash01(i * 2.29 + 8.4) * (plane === 0 ? 5 : 8),
      plane,
    };
  }
  return arr;
})();

// Pre-allocated deterministic Lake Zurich raindrop ripple table (world UV coordinates)
const LAKE_RIPPLES = (() => {
  const arr = new Array(RIPPLE_COUNT);
  for (let i = 0; i < RIPPLE_COUNT; i++) {
    // Lake Zurich spans roughly right/lower-right of diorama; depthMgr.isWaterUV filters strictly
    arr[i] = {
      u: 0.35 + hash01(i * 6.31 + 1.9) * 0.62,
      v: 0.12 + hash01(i * 8.77 + 4.3) * 0.82,
      period: 0.95 + hash01(i * 3.71 + 2.5) * 0.75,
      phase: hash01(i * 11.13 + 0.7),
      maxR: 3.5 + hash01(i * 4.91 + 6.1) * 3.0,
    };
  }
  return arr;
})();

// Pre-allocated deterministic street splash ticks (screen-space normalized)
const STREET_SPLASHES = (() => {
  const arr = new Array(SPLASH_COUNT);
  for (let i = 0; i < SPLASH_COUNT; i++) {
    arr[i] = {
      x0: hash01(i * 13.7 + 2.1),
      y0: hash01(i * 17.3 + 5.7),
      period: 0.45 + hash01(i * 6.11 + 1.3) * 0.35,
      phase: hash01(i * 19.9 + 0.9),
    };
  }
  return arr;
})();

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
      scaleBias: 0.90 + (i % 3) * 0.22,
    };
  }
  return arr;
})();

// Pre-allocated deterministic world-anchored valley & shoreline mist banks (world UV)
const FOG_VALLEY_BANDS = (() => {
  const arr = new Array(18);
  for (let i = 0; i < 18; i++) {
    arr[i] = {
      u0: 0.06 + hash01(i * 11.7 + 3.4) * 0.88,
      v0: 0.12 + hash01(i * 6.3 + 0.8) * 0.78,
      driftMul: 0.65 + (i % 3) * 0.25,
      phase: hash01(i * 4.3 + 1.9) * Math.PI * 2,
      variant: i % 3,
      scaleBias: 0.88 + (i % 3) * 0.22,
      alphaMul: 0.72 + 0.28 * hash01(i * 5.1 + 0.4),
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

// Per-context cached 4x4 Bayer CanvasPatterns (zero per-frame allocations)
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

// Cached 4x256 smooth Bayer-dithered vertical fog gradient strip per mode (zero per-frame gradient allocations, #7)
const FOG_GRAD_STRIPS = { day: null, sunset: null, night: null };
function getFogGradStrip(mode) {
  const key = (mode === 'night' || mode === 'sunset') ? mode : 'day';
  if (FOG_GRAD_STRIPS[key]) return FOG_GRAD_STRIPS[key];
  if (typeof document === 'undefined') return null;
  const W = 4;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const img = g.createImageData(W, H);
  const d = img.data;
  const col = key === 'night' ? [108, 134, 168] : (key === 'sunset' ? [230, 196, 188] : [216, 230, 244]);
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    // Smooth Hochnebel optical profile: misty upper canopy easing into denser low lake-basin fog
    const prof = 0.24 + 0.56 * Math.pow(t, 1.35) + 0.12 * Math.pow(1 - t, 2.2);
    const f = Math.max(0, Math.min(15.99, prof * 16));
    for (let x = 0; x < W; x++) {
      if (f > BAYER_4X4[((y & 3) << 2) | (x & 3)] + 0.5) {
        const idx = (y * W + x) * 4;
        d[idx] = col[0];
        d[idx + 1] = col[1];
        d[idx + 2] = col[2];
        d[idx + 3] = 255;
      }
    }
  }
  g.putImageData(img, 0, 0);
  FOG_GRAD_STRIPS[key] = c;
  return c;
}

// Overcast colour grade (#8): desaturate harsh sunny contrast + cool slate multiply
function applyOvercastGrade(targetCtx, width, height, isNight, isSunset, strength) {
  if (strength <= 0.01) return;
  const prevComp = targetCtx.globalCompositeOperation;
  const prevAlpha = targetCtx.globalAlpha;
  // 1. Desaturate baked sunny colours via 'saturation' blend
  targetCtx.globalCompositeOperation = 'saturation';
  targetCtx.globalAlpha = Math.min(0.65, 0.36 * strength);
  targetCtx.fillStyle = '#808892';
  targetCtx.fillRect(0, 0, width, height);
  // 2. Soften baked sun highlights & cast shadows toward cool Swiss overcast slate via 'multiply'
  targetCtx.globalCompositeOperation = 'multiply';
  targetCtx.globalAlpha = Math.min(0.75, (isNight ? 0.28 : 0.48) * strength);
  targetCtx.fillStyle = isNight ? '#9aaac2' : (isSunset ? '#c6bed2' : '#b8c4d4');
  targetCtx.fillRect(0, 0, width, height);
  targetCtx.globalCompositeOperation = prevComp;
  targetCtx.globalAlpha = prevAlpha;
}

const FOG_BAND_SPRITES = { day: [null, null, null], sunset: [null, null, null], night: [null, null, null] };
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
      const yRel = (y - yTop) / span; // 0 at top ridge, 1 at flat base
      // Peak density in lower-mid body (Hochnebel grounded base)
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

const WISP_PALETTES = {
  day: { hi: [228, 238, 248], mid: [176, 194, 214] },
  sunset: { hi: [232, 198, 206], mid: [158, 134, 164] },
  night: { hi: [122, 148, 186], mid: [72, 92, 128] },
};

function getCloudWispSprite(mode, variant) {
  const key = (mode === 'night' || mode === 'sunset') ? mode : 'day';
  const v = ((variant % 2) + 2) % 2;
  if (CLOUD_WISP_SPRITES[key][v]) return CLOUD_WISP_SPRITES[key][v];
  if (typeof document === 'undefined') return null;

  const W = 96;
  const H = 20;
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
    const yTop = 3.0 + Math.sin(xNorm * Math.PI * (2.5 + v) + v * 1.7) * 2.0 + (1 - edgeX) * 4.5;
    const yBot = 16.5 - (1 - edgeX) * 3.0;
    const span = Math.max(2, yBot - yTop);

    for (let y = 0; y < H; y++) {
      if (y < yTop || y > yBot) continue;
      const yRel = (y - yTop) / span;
      const vert = Math.sin(Math.PI * yRel);
      const d = Math.max(0, Math.min(1, Math.pow(edgeX, 0.75) * vert * 0.78));
      const alphaByte = Math.round(d * 210);
      if (alphaByte < 8) continue;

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

export function createWeatherPlugin() {
  let counts = { weatherParticles: 0, weatherRipples: 0 };

  return {
    id: 'weather_fx',
    name: 'Live Kilchberg Weather Effects (Fog, Snow, Rain, Clouds & Sun)',
    category: 'atmosphere',
    layers: ['water_fx', 'overlay'],
    priority: 60,
    enabledByDefault: true,

    init() {
      counts = { weatherParticles: 0, weatherRipples: 0 };
    },

    getDrawables(cam, ctx) {
      const weather = ctx && ctx.weather ? ctx.weather : null;
      if (!weather || !weather.condition) {
        counts = { weatherParticles: 0, weatherRipples: 0 };
        return [];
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
        counts = { weatherParticles: RAIN_COUNT, weatherRipples: RIPPLE_COUNT };

        // 1. water_fx: expanding raindrop ripple rings strictly on Lake Zurich (visible from 0.25x, #8)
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
              targetCtx.lineWidth = Math.max(0.8, 0.7 * s);
              const baseCol = isNight ? '148, 196, 238' : (isSunset ? '224, 196, 212' : '214, 240, 255');

              for (let i = 0; i < RIPPLE_COUNT; i++) {
                const rp = LAKE_RIPPLES[i];
                if (!depthMgr.isWaterUV(rp.u, rp.v)) continue;
                const sx = toX(rp.u);
                const sy = toY(rp.v);
                if (typeof inView === 'function' && !inView(sx, sy, 24)) continue;

                const prog = wrap01(tSec / rp.period + rp.phase);
                const r = (1.1 + prog * rp.maxR) * Math.max(0.75 * dpr, s * 0.92);
                const alpha = (1 - prog) * (isNight ? 0.40 : 0.56) * (0.65 + 0.35 * precipIntensity);
                if (alpha <= 0.02) continue;

                targetCtx.strokeStyle = `rgba(${baseCol}, ${alpha.toFixed(3)})`;
                targetCtx.beginPath();
                targetCtx.ellipse(sx, sy, r, r * 0.52, 0, 0, Math.PI * 2);
                targetCtx.stroke();
              }
              targetCtx.restore();
            },
          });
        }

        // 2. overlay: cool overcast veil + 180 slanted rain streaks + zoomed-in street splash ticks
        drawables.push({
          layer: 'overlay',
          sortY: 100,
          draw(targetCtx) {
            targetCtx.save();

            // Overcast desaturation + slate multiply grade + cool wet-atmosphere veil (#8)
            applyOvercastGrade(targetCtx, width, height, isNight, isSunset, 0.85 + 0.25 * precipIntensity);
            targetCtx.fillStyle = isNight
              ? 'rgba(22, 34, 58, 0.18)'
              : (isSunset ? 'rgba(68, 74, 108, 0.20)' : 'rgba(92, 114, 142, 0.16)');
            targetCtx.fillRect(0, 0, width, height);

            const windSlant = (0.14 + Math.min(0.32, windSpeedKmh * 0.008));
            const intensityMul = 0.7 + 0.3 * precipIntensity;

            // Batched 2-plane rain streaks
            for (let plane = 0; plane <= 1; plane++) {
              const alpha = (plane === 0
                ? (isNight ? 0.26 : 0.34)
                : (isNight ? 0.42 : 0.54)) * intensityMul;
              targetCtx.strokeStyle = isNight
                ? `rgba(176, 206, 240, ${alpha.toFixed(3)})`
                : (isSunset
                  ? `rgba(224, 206, 224, ${alpha.toFixed(3)})`
                  : `rgba(206, 228, 250, ${alpha.toFixed(3)})`);
              targetCtx.lineWidth = plane === 0 ? 1 : 1.4;
              targetCtx.beginPath();

              for (let i = 0; i < RAIN_COUNT; i++) {
                const st = RAIN_STREAKS[i];
                if (st.plane !== plane) continue;
                const fallPx = tSec * st.speed;
                const y = wrap01(st.y0 + fallPx / height) * (height + 32) - 16;
                const x = wrap01(st.x0 + (fallPx * windSlant) / width) * (width + 48) - 24;
                const dx = st.len * windSlant;
                const dy = st.len;
                targetCtx.moveTo(Math.round(x), Math.round(y));
                targetCtx.lineTo(Math.round(x + dx), Math.round(y + dy));
              }
              targetCtx.stroke();
            }

            // Subtle street splash ticks when zoomed in
            if (s >= 0.6) {
              const splashAlpha = isNight ? 0.28 : 0.38;
              targetCtx.fillStyle = `rgba(220, 238, 255, ${splashAlpha})`;
              for (let i = 0; i < SPLASH_COUNT; i++) {
                const sp = STREET_SPLASHES[i];
                const prog = wrap01(tSec / sp.period + sp.phase);
                if (prog > 0.35) continue;
                const sx = Math.round(sp.x0 * width);
                const sy = Math.round(sp.y0 * height);
                const spread = Math.round(1 + prog * 6);
                targetCtx.fillRect(sx - spread, sy - 1, 1, 1);
                targetCtx.fillRect(sx + spread, sy - 1, 1, 1);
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

            // 1. Crisp 1-device-px top-edge alpine frost Bayer band (zero radial gradients; town center stays 100% sharp)
            const cellPx = 1;
            const frostR = isNight ? 98 : (isSunset ? 210 : 192);
            const frostG = isNight ? 132 : (isSunset ? 188 : 218);
            const frostB = isNight ? 180 : (isSunset ? 220 : 246);
            const frostA = isNight ? 0.24 : 0.26;
            const band1H = Math.round(height * 0.11);
            const band2H = Math.round(height * 0.11);
            fillBayerBand(targetCtx, 0, 0, width, band1H, frostR, frostG, frostB, frostA, 3, cellPx);
            fillBayerBand(targetCtx, 0, band1H, width, band2H, frostR, frostG, frostB, frostA, 1, cellPx);

            // 2. Crisp zoom-aware 2-tone pixel snowflakes across 3 depth planes (#9: 2px flakes at <=0.75x so 0.5x snow reads crisply)
            const uPx = Math.max(1, Math.round(dpr * (cssZoom <= 0.75 ? 2 : (cssZoom >= 2.2 ? 2 : 1))));
            const windDrift = 8 + windSpeedKmh * 0.95;
            const gust = Math.sin(tSec * 0.32) * 14;

            const farCol = isNight
              ? 'rgba(162, 198, 236, 0.60)'
              : (isSunset ? 'rgba(248, 228, 238, 0.72)' : 'rgba(226, 241, 255, 0.72)');
            const midRimCol = isNight
              ? 'rgba(140, 184, 232, 0.78)'
              : (isSunset ? 'rgba(232, 196, 220, 0.88)' : 'rgba(184, 220, 255, 0.88)');
            const midCoreCol = isNight
              ? 'rgba(224, 240, 255, 0.90)'
              : (isSunset ? 'rgba(255, 244, 248, 0.96)' : 'rgba(255, 255, 255, 0.96)');
            const nearRimCol = isNight
              ? 'rgba(134, 180, 230, 0.84)'
              : (isSunset ? 'rgba(228, 190, 216, 0.92)' : 'rgba(168, 212, 255, 0.92)');
            const nearCoreCol = isNight
              ? 'rgba(238, 246, 255, 0.94)'
              : (isSunset ? 'rgba(255, 248, 250, 0.98)' : 'rgba(255, 255, 255, 0.98)');

            // Plane 0: Far 1x1 crisp pixel dots
            targetCtx.fillStyle = farCol;
            for (let i = 0; i < 240; i++) {
              const fl = SNOW_PARTICLES[i];
              const y = wrap01(fl.y0 + (tSec * fl.fallSpeed * 0.62) / height) * (height + 24) - 12;
              const sway = Math.sin(tSec * fl.swayFreq * 0.8 + fl.phase) * fl.swayAmp
                + Math.cos(tSec * fl.swayFreq * 0.35 + fl.phase * 1.7) * (fl.swayAmp * 0.4);
              const x = wrap01(fl.x0 + (tSec * (windDrift * 0.6) + sway) / width) * (width + 24) - 12;
              targetCtx.fillRect(Math.round(x), Math.round(y), uPx, uPx);
            }

            const u2 = uPx * 2;
            const u3 = uPx * 3;
            const detSnow = ctx && ctx.fixedAnimTime !== null;
            if (detSnow) {
              // Deterministic (?t=) exact per-flake overlap order
              for (let i = 240; i < 480; i++) {
                const fl = SNOW_PARTICLES[i];
                const y = wrap01(fl.y0 + (tSec * fl.fallSpeed * 0.72) / height) * (height + 24) - 12;
                const sway = Math.sin(tSec * fl.swayFreq * 0.8 + fl.phase) * fl.swayAmp
                  + Math.cos(tSec * fl.swayFreq * 0.35 + fl.phase * 1.7) * (fl.swayAmp * 0.4);
                const x = wrap01(fl.x0 + (tSec * (windDrift * 0.85) + sway + gust * 0.4) / width) * (width + 24) - 12;
                const px = Math.round(x);
                const py = Math.round(y);
                targetCtx.fillStyle = midRimCol;
                targetCtx.fillRect(px, py, u2, u2);
                targetCtx.fillStyle = midCoreCol;
                targetCtx.fillRect(px, py, uPx, uPx);
              }
              for (let i = 480; i < SNOW_COUNT; i++) {
                const fl = SNOW_PARTICLES[i];
                const y = wrap01(fl.y0 + (tSec * fl.fallSpeed * 0.78) / height) * (height + 24) - 12;
                const sway = Math.sin(tSec * fl.swayFreq * 0.8 + fl.phase) * fl.swayAmp
                  + Math.cos(tSec * fl.swayFreq * 0.35 + fl.phase * 1.7) * (fl.swayAmp * 0.4);
                const x = wrap01(fl.x0 + (tSec * (windDrift * 1.1) + sway + gust * 0.8) / width) * (width + 24) - 12;
                const px = Math.round(x);
                const py = Math.round(y);
                targetCtx.fillStyle = nearRimCol;
                targetCtx.fillRect(px - uPx, py, u3, uPx);
                targetCtx.fillRect(px, py - uPx, uPx, u3);
                targetCtx.fillStyle = nearCoreCol;
                targetCtx.fillRect(px, py, uPx, uPx);
              }
            } else {
              // Plane 1: Mid 2x2 crisp 2-tone pixel blocks (batched: all rims then all cores)
              targetCtx.fillStyle = midRimCol;
              for (let i = 240, k = 0; i < 480; i++, k++) {
                const fl = SNOW_PARTICLES[i];
                const y = wrap01(fl.y0 + (tSec * fl.fallSpeed * 0.72) / height) * (height + 24) - 12;
                const sway = Math.sin(tSec * fl.swayFreq * 0.8 + fl.phase) * fl.swayAmp
                  + Math.cos(tSec * fl.swayFreq * 0.35 + fl.phase * 1.7) * (fl.swayAmp * 0.4);
                const x = wrap01(fl.x0 + (tSec * (windDrift * 0.85) + sway + gust * 0.4) / width) * (width + 24) - 12;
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

              // Plane 2: Near 3x3 crisp 2-tone pixel crosses (batched: all rims then all cores)
              targetCtx.fillStyle = nearRimCol;
              for (let i = 480, k = 0; i < SNOW_COUNT; i++, k++) {
                const fl = SNOW_PARTICLES[i];
                const y = wrap01(fl.y0 + (tSec * fl.fallSpeed * 0.78) / height) * (height + 24) - 12;
                const sway = Math.sin(tSec * fl.swayFreq * 0.8 + fl.phase) * fl.swayAmp
                  + Math.cos(tSec * fl.swayFreq * 0.35 + fl.phase * 1.7) * (fl.swayAmp * 0.4);
                const x = wrap01(fl.x0 + (tSec * (windDrift * 1.1) + sway + gust * 0.8) / width) * (width + 24) - 12;
                const px = Math.round(x);
                const py = Math.round(y);
                SNOW_P2_X[k] = px;
                SNOW_P2_Y[k] = py;
                targetCtx.fillRect(px - uPx, py, u3, uPx);
                targetCtx.fillRect(px, py - uPx, uPx, u3);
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

        // Optical depth attenuation with zoom:
        // Viewing from afar (Fit ~0.18x) looks through a thick misty air column (1.0),
        // while zooming into street level (1x -> 2.5x -> 4x) shrinks optical depth smoothly.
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

            // 1. Soft overcast desaturation + ~0.30 Hochnebel visibility veil + world-anchored dithered vertical gradient (#7)
            applyOvercastGrade(targetCtx, width, height, isNight, isSunset, 0.55 * veilZoomAtten);
            const veilAlpha = (isNight ? 0.27 : (isSunset ? 0.29 : 0.30)) * (0.35 + 0.65 * veilZoomAtten) * fogDensity;
            targetCtx.fillStyle = isNight
              ? `rgba(82, 106, 142, ${veilAlpha.toFixed(3)})`
              : (isSunset
                ? `rgba(224, 192, 186, ${veilAlpha.toFixed(3)})`
                : `rgba(214, 228, 240, ${veilAlpha.toFixed(3)})`);
            targetCtx.fillRect(0, 0, width, height);

            const strip = getFogGradStrip(mode);
            if (strip) {
              const period = 4 * cellPx;
              const ox = ((Math.round(camOffX) % period) + period) % period;
              const oy = ((Math.round(camOffY) % period) + period) % period;
              const stripW = 4 * cellPx;
              targetCtx.globalAlpha = (isNight ? 0.24 : (isSunset ? 0.28 : 0.28)) * fogDensity * (0.45 + 0.55 * veilZoomAtten);
              for (let x = ox - period; x < width; x += stripW) {
                targetCtx.drawImage(strip, 0, 0, 4, 256, x, oy - period, stripW, height + period * 2);
              }
              targetCtx.globalAlpha = 1;
            }

            // 2. World-anchored Hochnebel lake & valley mist banks scaled smoothly by camera scale `s`
            const toX = ctx.toX;
            const toY = ctx.toY;
            const waterMaskReady = !!(depthMgr && typeof depthMgr.isWaterMaskReady === 'function' && depthMgr.isWaterMaskReady());
            if (typeof toX === 'function' && typeof toY === 'function') {
              const driftSpeed = 0.0014 + windSpeedKmh * 0.00007;
              const worldScaleBase = Math.max(0.42 * dpr, s * 1.45);
              const lakeAlpha = Math.min(0.78, (isNight ? 0.56 : 0.70) * fogDensity * bankZoomAlpha);

              for (let i = 0; i < FOG_LAKE_BANDS.length; i++) {
                const fb = FOG_LAKE_BANDS[i];
                const u = 0.34 + wrap01((fb.u0 - 0.34) / 0.60 + tSec * driftSpeed * fb.driftMul) * 0.60;
                const v = fb.v0;
                if (waterMaskReady && typeof depthMgr.isWaterUV === 'function' && !depthMgr.isWaterUV(u, v)) continue;
                const sx = toX(u);
                const sy = toY(v) + Math.round(Math.sin(tSec * 0.22 + fb.phase) * 2.5 * worldScaleBase);
                const sprite = getFogBandSprite(mode, fb.variant);
                if (!sprite) continue;
                const bw = Math.round(sprite.width * worldScaleBase * fb.scaleBias);
                const bh = Math.round(sprite.height * worldScaleBase * fb.scaleBias);
                if (sx + bw * 0.5 < 0 || sx - bw * 0.5 > width || sy + bh * 0.5 < 0 || sy - bh * 0.5 > height) continue;
                targetCtx.globalAlpha = lakeAlpha;
                targetCtx.drawImage(sprite, Math.round(sx - bw * 0.5), Math.round(sy - bh * 0.5), bw, bh);
              }

              const valleyAlpha = Math.min(0.62, (isNight ? 0.42 : 0.54) * fogDensity * bankZoomAlpha);
              for (let i = 0; i < FOG_VALLEY_BANDS.length; i++) {
                const vb = FOG_VALLEY_BANDS[i];
                const u = 0.04 + wrap01((vb.u0 - 0.04) / 0.92 + tSec * driftSpeed * 0.85 * vb.driftMul) * 0.92;
                const v = vb.v0;
                const sx = toX(u);
                const sy = toY(v) + Math.round(Math.sin(tSec * 0.18 + vb.phase) * 2.2 * worldScaleBase);
                const sprite = getFogBandSprite(mode, vb.variant);
                if (!sprite) continue;
                const bw = Math.round(sprite.width * worldScaleBase * vb.scaleBias * 1.12);
                const bh = Math.round(sprite.height * worldScaleBase * vb.scaleBias * 1.05);
                if (sx + bw * 0.5 < 0 || sx - bw * 0.5 > width || sy + bh * 0.5 < 0 || sy - bh * 0.5 > height) continue;
                targetCtx.globalAlpha = valleyAlpha * vb.alphaMul;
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

            // 1. Clean half-strength overcast desaturation/multiply grade + gentle top-sky overcast bands (#8)
            applyOvercastGrade(targetCtx, width, height, isNight, isSunset, 0.50 * coverScale);
            targetCtx.fillStyle = isNight
              ? 'rgba(14, 22, 40, 0.09)'
              : (isSunset ? 'rgba(92, 82, 118, 0.08)' : 'rgba(128, 148, 174, 0.07)');
            targetCtx.fillRect(0, 0, width, height);

            const cR = isNight ? 18 : (isSunset ? 106 : 144);
            const cG = isNight ? 28 : (isSunset ? 94 : 166);
            const cB = isNight ? 50 : (isSunset ? 130 : 194);
            const bH = Math.round(height * 0.10);
            const a1 = Math.min(0.11, 0.065 * coverScale);
            const a2 = Math.min(0.07, 0.038 * coverScale);
            const a3 = Math.min(0.04, 0.018 * coverScale);
            targetCtx.fillStyle = `rgba(${cR}, ${cG}, ${cB}, ${a1.toFixed(3)})`;
            targetCtx.fillRect(0, 0, width, bH);
            targetCtx.fillStyle = `rgba(${cR}, ${cG}, ${cB}, ${a2.toFixed(3)})`;
            targetCtx.fillRect(0, bH, width, bH);
            targetCtx.fillStyle = `rgba(${cR}, ${cG}, ${cB}, ${a3.toFixed(3)})`;
            targetCtx.fillRect(0, bH * 2, width, bH);

            // 2. Crisp pixel-art high-altitude cloud wisps along upper edge
            const driftRate = 0.008 + Math.min(0.015, windSpeedKmh * 0.0005);
            const wispAlpha = isNight ? 0.16 : (isSunset ? 0.20 : 0.22);
            for (let i = 0; i < 6; i++) {
              const sprite = getCloudWispSprite(mode, i % 2);
              if (!sprite) continue;
              const rw = Math.round(sprite.width * pxScale * (0.95 + (i % 3) * 0.25));
              const rh = Math.round(sprite.height * pxScale * (0.90 + (i % 2) * 0.22));
              const wxNorm = wrap01(hash01(i * 7.3 + 1.1) + tSec * driftRate * (0.7 + (i % 3) * 0.2));
              const wx = wxNorm * (width + rw) - rw * 0.5;
              const wy = (0.03 + hash01(i * 4.9 + 2.3) * 0.16) * height;
              targetCtx.globalAlpha = wispAlpha;
              targetCtx.drawImage(sprite, Math.round(wx - rw * 0.5), Math.round(wy - rh * 0.5), rw, rh);
            }

            targetCtx.globalAlpha = 1;
            targetCtx.restore();
          },
        });
      } else if (condition === 'sunny') {
        counts = { weatherParticles: 0, weatherRipples: 0 };

        if (!isNight) {
          drawables.push({
            layer: 'overlay',
            sortY: 100,
            draw(targetCtx) {
              targetCtx.save();
              targetCtx.fillStyle = isSunset
                ? 'rgba(255, 192, 128, 0.05)'
                : 'rgba(255, 240, 198, 0.045)';
              targetCtx.fillRect(0, 0, width, height);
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
              // 1 CSS px tall (dpr device px), width scales linearly with s (no 0.7 floor, #6)
              const uPx = Math.max(1, Math.round(dpr));
              const colRgb = isColdWinter
                ? (isNight ? '164, 206, 240' : (isSunset ? '240, 218, 228' : '226, 244, 255'))
                : (isSunset ? '255, 220, 184' : '220, 246, 255');
              const baseAlpha = (isColdWinter ? (isNight ? 0.26 : 0.40) : 0.28) * Math.min(1, (s - 0.25) / 0.35);

              for (let i = 0; i < SHIMMER_COUNT; i++) {
                const sh = LAKE_SHIMMER[i];
                if (!depthMgr.isWaterUV(sh.u, sh.v)) continue;
                const sx = toX(sh.u);
                const sy = toY(sh.v);
                if (typeof inView === 'function' && !inView(sx, sy, 16)) continue;
                const pulse = 0.5 + 0.5 * Math.sin(tSec * (Math.PI * 2 / sh.period) + sh.phase);
                if (pulse < 0.55) continue;
                const a = ((pulse - 0.55) / 0.45) * baseAlpha;
                const wPx = Math.max(uPx, Math.round(sh.len * s * 0.85));
                targetCtx.fillStyle = `rgba(${colRgb}, ${a.toFixed(3)})`;
                targetCtx.fillRect(Math.round(sx), Math.round(sy), wPx, uPx);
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
