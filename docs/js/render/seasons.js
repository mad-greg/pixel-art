/**
 * Unified Native 1:1 Pixel-Level 4-Season & Snow Tile Renderer (v16.0).
 *
 * Builds a compact day-reference surface classification map (3496x1536 Uint8Array)
 * once at boot from `diorama_day.webp` + `depthMgr.getMasks()` (`occMask`,
 * `waterMask`, `depthU16` vertical slope `dz`), then recolors tiles at native 1:1
 * pixel resolution via `getSeasonalTile()` across all 4 seasons (Spring, Summer,
 * Autumn, Winter), partial winter dusting, and full snow in Day, Alpenglow
 * (Sunset), and Night lighting modes.
 *
 * - Summer with `snowCover <= 0.02` is a 0.0 ms no-op fast path (`return srcImg`).
 * - Overview transforms (`ov:...`) use a bounded canvas (`1024x450`) in a
 *   dedicated `overviewCache` separate from the 56-slot tile LRU.
 * - Fully deterministic (zero `Math.random()`).
 */

const VALID_SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);

// Canonical master world dimensions (L2 tile pyramid)
const WORLD_W = 27971;
const WORLD_H = 12294;

// Bounded overview canvas dimensions for fast Fit-zoom transforms (~0.46M px)
const OVERVIEW_MAX_W = 1024;
const OVERVIEW_MAX_H = 450;

// Surface classes stored in the day-reference surfaceClass Uint8Array
const SURF_OTHER      = 0; // vertical facades, cast shadows, crosswalks, vehicles, walls
const SURF_WATER      = 1; // Lake Zurich open water + 1px eroded shoreline rim
const SURF_GRASS      = 2; // open meadows, lawns, parks, vineyards
const SURF_ROAD       = 3; // asphalt roads, sidewalks, paths, plazas (non-crosswalk)
const SURF_ROOF_TERRA = 4; // pitched warm terracotta / clay-tile roofs
const SURF_ROOF_FLAT  = 5; // flat / grey / slate / gravel roofs (dz >= 2)
const SURF_CANOPY     = 6; // 3D tree canopies (isOcc && green)
const SURF_BLOSSOM    = 7; // baked pink cherry/apple blossoms (isOcc && pink)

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
  }
  return _xLutScratch;
}

/**
 * Pure, DOM-free 1:1 seasonal / snow pixel shader (shared verbatim by the main thread
 * and the off-main-thread `season_worker.js`, guaranteeing bit-identical output).
 * Mutates `data` (RGBA Uint8ClampedArray, w x h) in place.
 */
export function shadeSeasonalPixels(data, w, h, normSeason, cov, mode, u0, v0, u1, v1, m, surfMap, surfW, surfH) {
  ensureNoiseLuts();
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

  const isSpring = normSeason === 'spring';
  const isAutumn = normSeason === 'autumn';
  const isWinter = normSeason === 'winter';
  const hasPartialSnow = cov > 0.02 && cov <= 0.50;
  const hasFullSnow = cov > 0.50;

  // Reuse pre-allocated X-axis coordinate lookup tables (zero typed-array allocation per tile)
  const xlut = ensureXLutScratch(w);
  const needUArr = (!om && m.hasOccMask) || (!wm && m.hasWaterMask);
  const uArr = needUArr ? xlut.uArr : null;
  const wxWorldArr = xlut.wxWorldArr;
  const bxBitArr = xlut.bxBitArr;
  const surfXArr = surfMap ? xlut.surfXArr : null;
  const occXArr = om ? xlut.occXArr : null;
  const waterXArr = wm ? xlut.waterXArr : null;
  for (let x = 0; x < w; x++) {
    const u = u0 + ((x + 0.5) * invW) * du;
    if (uArr) uArr[x] = u;
    const wxW = Math.floor(u * WORLD_W + 1e-6);
    wxWorldArr[x] = wxW;
    bxBitArr[x] = Math.floor(wxW * invStepX) & 1;
    if (surfXArr) surfXArr[x] = Math.min(surfW - 1, Math.max(0, Math.floor(u * surfW)));
    if (occXArr) occXArr[x] = Math.min(dw - 1, Math.max(0, Math.floor(u * dw)));
    if (waterXArr) waterXArr[x] = Math.min(ww - 1, Math.max(0, Math.floor(u * ww)));
  }

  for (let y = 0; y < h; y++) {
    const v = v0 + ((y + 0.5) * invH) * dv;
    const rowOff = y * w;
    const wyWorld = Math.floor(v * WORLD_H + 1e-6);
    const byBit = (Math.floor(wyWorld * invStepY) & 1) << 1;
    const nRow512 = (wyWorld & 511) << 9;
    const nRow256 = (wyWorld & 255) << 8;

    const sRow = surfMap ? Math.min(surfH - 1, Math.max(0, Math.floor(v * surfH))) * surfW : 0;
    const wRow = wm ? Math.min(wh - 1, Math.max(0, Math.floor(v * wh))) * ww : 0;
    const dy = om ? Math.min(dh - 1, Math.max(0, Math.floor(v * dh))) : 0;
    const oRow = om ? dy * dw : 0;

    for (let x = 0; x < w; x++) {
      const idx = (rowOff + x) << 2;
      if (data[idx + 3] === 0) continue;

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
      if (isWater) continue;

      // Night warm light protection: keep glowing building windows 100% untouched
      const isWarmLight = isNight && (r > b + 12) && (r >= 110);
      if (isWarmLight && isOcc) continue;

      const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
      const chroma = maxC - minC;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      // Hybrid 1:1 active-tile surface classification
      let cls = SURF_OTHER;
      if (isDay) {
        if (!isOcc) {
          if (g >= r + 3 && g >= b + 2 && luma >= 22) {
            cls = SURF_GRASS;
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
          } else if (hasDepth) {
            if (luma >= 34 && luma <= 244) {
              const dIdx = oRow + dx;
              const dzDown = (dy + 1 < dh && om[dIdx + dw] === 1) ? (d16[dIdx] - d16[dIdx + dw]) : -999;
              const dzUp = (dy > 0 && om[dIdx - dw] === 1) ? (d16[dIdx - dw] - d16[dIdx]) : -999;
              if ((dzDown >= 1 && dzDown <= 22) || (dzUp >= 1 && dzUp <= 22)) {
                if (r > b + 6 && r >= g) cls = SURF_ROOF_TERRA;
                else if (chroma <= 52) cls = SURF_ROOF_FLAT;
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
          } else if (surf === SURF_ROOF_TERRA || (surf === SURF_ROOF_FLAT && chroma <= 54 && luma >= 28)) {
            if (hasDepth) {
              const dIdx = oRow + dx;
              const dzDown = (dy + 1 < dh && om[dIdx + dw] === 1) ? (d16[dIdx] - d16[dIdx + dw]) : -999;
              const dzUp = (dy > 0 && om[dIdx - dw] === 1) ? (d16[dIdx - dw] - d16[dIdx]) : -999;
              if ((dzDown >= 1 && dzDown <= 22) || (dzUp >= 1 && dzUp <= 22)) {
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
          if (surf === SURF_GRASS) cls = SURF_GRASS;
          else if (surf === SURF_ROAD) cls = SURF_ROAD;
          else if (surf === SURF_BLOSSOM) cls = SURF_BLOSSOM;
        } else {
          if (surf === SURF_CANOPY) cls = SURF_CANOPY;
          else if (surf === SURF_BLOSSOM) cls = SURF_BLOSSOM;
          else if (surf === SURF_ROOF_TERRA || surf === SURF_ROOF_FLAT) {
            if (hasDepth) {
              const dIdx = oRow + dx;
              const dzDown = (dy + 1 < dh && om[dIdx + dw] === 1) ? (d16[dIdx] - d16[dIdx + dw]) : -999;
              const dzUp = (dy > 0 && om[dIdx - dw] === 1) ? (d16[dIdx - dw] - d16[dIdx]) : -999;
              if ((dzDown >= 1 && dzDown <= 22) || (dzUp >= 1 && dzUp <= 22)) {
                cls = surf;
              }
            } else {
              cls = surf;
            }
          }
        }
      }

      if (cls === SURF_OTHER) continue;

      const lumaRef = Math.max(0.24, Math.min(1.45, luma * invLumaScale));
      const wxWorld = wxWorldArr[x];
      const bayer = BAYER_2X2[byBit | bxBitArr[x]];
      const nIdx512 = nRow512 | (wxWorld & 511);
      const nIdx256 = nRow256 | (wxWorld & 255);

      let outR = r;
      let outG = g;
      let outB = b;
      let modified = false;

      // ------------------------------------------------------------------
      // STAGE 1: Base Seasonal Foliage & Meadow Palette (Spring/Autumn/Winter)
      // Uses precomputed tileable smooth noise LUTs (zero square grid cuts!).
      // ------------------------------------------------------------------
      if (!hasFullSnow || isWinter) {
        if (isSpring) {
          if (cls === SURF_GRASS) {
            const tr = 126 * lumaRef * modeMulR;
            const tg = 212 * lumaRef * modeMulG;
            const tb = 68 * lumaRef * modeMulB;
            const mix = 0.44 * seasonModeAtten;
            outR = r + (tr - r) * mix;
            outG = g + (tg - g) * mix;
            outB = b + (tb - b) * mix;
            modified = true;
          } else if (cls === SURF_CANOPY) {
            // Sculpted 2-3 tone sakura petal clusters: solid interiors with crisp 1-2px Bayer rim
            const blossomField = NOISE_CROWN[nIdx512] * 0.72 + NOISE_FINE[nIdx256] * 0.28;
            let paintedBlossom = false;
            if (blossomField > 0.61 && lumaRef > 0.40) {
              const rimRamp = (blossomField - 0.61) * 14.0;
              if (rimRamp > bayer) {
                // 3-tone sculpted sakura shading driven by canopy luma + smooth petal lobe variation
                const petalVal = lumaRef + (NOISE_FINE[nIdx256] - 0.5) * 0.28;
                let pr;
                let pg;
                let pb;
                if (petalVal > 0.92) {
                  // Sunlit pale-blossom highlight (#ffeef5)
                  pr = 255; pg = 238; pb = 245;
                } else if (petalVal > 0.64) {
                  // Rich mid sakura pink (#fbcfe8)
                  pr = 251; pg = 207; pb = 232;
                } else {
                  // Shaded rose-sakura petal underside (#f48fb6)
                  pr = 244; pg = 143; pb = 182;
                }
                const bScale = Math.min(1.06, 0.78 + lumaRef * 0.24);
                const bMix = isNight ? 0.58 : (isSunset ? 0.80 : 0.92);
                outR = r + (pr * bScale * modeMulR - r) * bMix;
                outG = g + (pg * bScale * modeMulG - g) * bMix;
                outB = b + (pb * bScale * modeMulB - b) * bMix;
                paintedBlossom = true;
                modified = true;
              }
            }
            if (!paintedBlossom) {
              const tr = 104 * lumaRef * modeMulR;
              const tg = 198 * lumaRef * modeMulG;
              const tb = 64 * lumaRef * modeMulB;
              const mix = 0.40 * seasonModeAtten;
              outR = r + (tr - r) * mix;
              outG = g + (tg - g) * mix;
              outB = b + (tb - b) * mix;
              modified = true;
            }
          }
        } else if (isAutumn) {
          if (cls === SURF_GRASS) {
            const tr = 186 * lumaRef * modeMulR;
            const tg = 152 * lumaRef * modeMulG;
            const tb = 62 * lumaRef * modeMulB;
            const mix = 0.58 * seasonModeAtten;
            outR = r + (tr - r) * mix;
            outG = g + (tg - g) * mix;
            outB = b + (tb - b) * mix;
            modified = true;
          } else if (cls === SURF_CANOPY || cls === SURF_BLOSSOM) {
            // Organic ~18% deep alpine evergreens + smooth multi-hue deciduous groves
            const isEvergreen = cls === SURF_CANOPY && NOISE_CROWN[nIdx512] < 0.30;
            if (isEvergreen) {
              const tr = AUTUMN_EVERGREEN_RGB[0] * lumaRef * modeMulR;
              const tg = AUTUMN_EVERGREEN_RGB[1] * lumaRef * modeMulG;
              const tb = AUTUMN_EVERGREEN_RGB[2] * lumaRef * modeMulB;
              const mix = 0.46 * seasonModeAtten;
              outR = r + (tr - r) * mix;
              outG = g + (tg - g) * mix;
              outB = b + (tb - b) * mix;
              modified = true;
            } else {
              const hueNoise = NOISE_MESO[nIdx512] * 0.78 + NOISE_FINE[nIdx256] * 0.22;
              const hPos = Math.max(0, Math.min(2.999, ((hueNoise - 0.16) / 0.68) * 3.0));
              const idx0 = Math.floor(hPos);
              const idx1 = idx0 < 3 ? idx0 + 1 : 3;
              const frac = hPos - idx0;
              // Crisp Bayer-dithered hue transition across gold -> amber -> rust -> crimson
              const pal = frac > bayer ? AUTUMN_CANOPY_PALETTE[idx1] : AUTUMN_CANOPY_PALETTE[idx0];
              const tr = pal[0] * lumaRef * modeMulR;
              const tg = pal[1] * lumaRef * modeMulG;
              const tb = pal[2] * lumaRef * modeMulB;
              const mix = (cls === SURF_BLOSSOM ? 0.92 : 0.76) * seasonModeAtten;
              outR = r + (tr - r) * mix;
              outG = g + (tg - g) * mix;
              outB = b + (tb - b) * mix;
              modified = true;
            }
          }
        } else if (isWinter) {
          if (cls === SURF_GRASS) {
            // Dormant winter straw / muted olive-ochre meadow (distinct from summer green)
            const grassTone = NOISE_MESO[nIdx512];
            const tr = (118 + grassTone * 16) * lumaRef * modeMulR;
            const tg = (106 + grassTone * 12) * lumaRef * modeMulG;
            const tb = (82 + grassTone * 10) * lumaRef * modeMulB;
            const mix = 0.86 * seasonModeAtten;
            outR = r + (tr - r) * mix;
            outG = g + (tg - g) * mix;
            outB = b + (tb - b) * mix;
            modified = true;
          } else if (cls === SURF_CANOPY) {
            // Distinguish evergreens (dark alpine blue-green) from bare deciduous winter crowns
            const isConifer = NOISE_CROWN[nIdx512] < 0.30 || (b > r + 4 && luma < 92);
            if (isConifer) {
              const tr = 44 * lumaRef * modeMulR;
              const tg = 72 * lumaRef * modeMulG;
              const tb = 58 * lumaRef * modeMulB;
              const mix = 0.70 * seasonModeAtten;
              outR = r + (tr - r) * mix;
              outG = g + (tg - g) * mix;
              outB = b + (tb - b) * mix;
              modified = true;
            } else {
              // Bare winter deciduous canopy: twiggy grey-brown / warm umber bark tones
              const barkTone = NOISE_MESO[nIdx512] * 0.72 + NOISE_FINE[nIdx256] * 0.28;
              const twigShade = lumaRef < 0.55 ? 0.86 : 1.0;
              const tr = (104 + barkTone * 22) * lumaRef * twigShade * modeMulR;
              const tg = (92 + barkTone * 12) * lumaRef * twigShade * modeMulG;
              const tb = (86 + (1 - barkTone) * 14) * lumaRef * twigShade * modeMulB;
              const mix = 0.88 * seasonModeAtten;
              outR = r + (tr - r) * mix;
              outG = g + (tg - g) * mix;
              outB = b + (tb - b) * mix;
              modified = true;
            }
          } else if (cls === SURF_BLOSSOM) {
            // Desaturate baked pink blossoms completely into bare winter twigs
            const tr = 104 * lumaRef * modeMulR;
            const tg = 92 * lumaRef * modeMulG;
            const tb = 84 * lumaRef * modeMulB;
            const mix = 0.96 * seasonModeAtten;
            outR = r + (tr - r) * mix;
            outG = g + (tg - g) * mix;
            outB = b + (tb - b) * mix;
            modified = true;
          }
        }
      }

      // ------------------------------------------------------------------
      // STAGE 2: Partial Winter Frost / Light Dusting (0.02 < cov <= 0.50)
      // Strictly geometry-preserving frost rime driven by surface class &
      // underlying terrain/roof luminance (zero slapped-on noise blobs!).
      // ------------------------------------------------------------------
      if (hasPartialSnow) {
        const frostAmt = Math.min(1, cov / 0.50);
        const tL = Math.max(0, Math.min(1, (lumaRef - 0.25) / 1.05));
        let sr = -1;
        let sg = -1;
        let sb = -1;
        let sMix = 0;

        if (cls === SURF_GRASS) {
          // Subtle silvery rime frost hugging sunlit lawn contours, letting dormant grass show
          sr = (188 + tL * 48) * modeMulR;
          sg = (200 + tL * 40) * modeMulG;
          sb = (214 + tL * 30) * modeMulB;
          sMix = (0.08 + frostAmt * 0.22) * (0.62 + tL * 0.42);
        } else if (cls === SURF_ROOF_TERRA || cls === SURF_ROOF_FLAT) {
          // Delicate frost sheen preserving terracotta warmth, roof ridges & tile detail
          sr = (210 + tL * 32) * modeMulR;
          sg = (214 + tL * 30) * modeMulG;
          sb = (220 + tL * 26) * modeMulB;
          sMix = (0.06 + frostAmt * 0.18) * (0.58 + tL * 0.48);
        } else if (cls === SURF_ROAD) {
          // Cleared cold-asphalt street with barely perceptible edge sheen
          sr = (156 + tL * 38) * modeMulR;
          sg = (164 + tL * 38) * modeMulG;
          sb = (176 + tL * 36) * modeMulB;
          sMix = (0.02 + frostAmt * 0.06) * (0.60 + tL * 0.40);
        } else if (cls === SURF_CANOPY || cls === SURF_BLOSSOM) {
          // Delicate rime highlight only on topmost sunlit tree tips
          if (lumaRef > 0.68) {
            const crownT = Math.min(1, (lumaRef - 0.68) * 2.8);
            sr = (192 + tL * 44) * modeMulR;
            sg = (204 + tL * 38) * modeMulG;
            sb = (216 + tL * 30) * modeMulB;
            sMix = (0.08 + frostAmt * 0.16) * crownT;
          }
        }

        if (sMix > 0 && sr >= 0) {
          if (isNight) sMix *= 0.72;
          if (isWarmLight) sMix *= 0.45;
          if (sMix > 0.48) sMix = 0.48;
          outR = outR + (sr - outR) * sMix;
          outG = outG + (sg - outG) * sMix;
          outB = outB + (sb - outB) * sMix;
          modified = true;
        }
      }

      // ------------------------------------------------------------------
      // STAGE 3: Snow Cover (cov > 0.50)
      // Realistic Swiss lakeside winter (~430m): patchy/textured snow on
      // lawns & roofs, plowed dark-wet roads with light slush, lightly
      // dusted winter tree crowns with bare branches & conifers visible.
      // ------------------------------------------------------------------
      if (hasFullSnow) {
        const tL = Math.max(0, Math.min(1, (lumaRef - 0.22) / 1.08));
        let sr = -1;
        let sg = -1;
        let sb = -1;
        let sMix = cov;

        if (cls === SURF_GRASS) {
          // Textured alpine snow preserving meadow contours & dark turf crevices
          sr = (192 + tL * 46) * modeMulR;
          sg = (204 + tL * 38) * modeMulG;
          sb = (218 + tL * 26) * modeMulB;
          sMix = Math.min(0.78, cov * 1.05) * (0.70 + tL * 0.36);
        } else if (cls === SURF_ROAD) {
          // Plowed & salted Swiss winter street: wet dark asphalt with subtle slush on light curbs
          sr = (158 + tL * 42) * modeMulR;
          sg = (166 + tL * 42) * modeMulG;
          sb = (178 + tL * 40) * modeMulB;
          sMix = Math.min(0.32, cov * 0.40) * (0.52 + tL * 0.56);
        } else if (cls === SURF_ROOF_TERRA || cls === SURF_ROOF_FLAT) {
          // Warm-ivory roof snow letting steeper/darker tiles & ridges peek through
          sr = (216 + tL * 28) * modeMulR;
          sg = (214 + tL * 28) * modeMulG;
          sb = (208 + tL * 30) * modeMulB;
          sMix = Math.min(0.68, cov * 0.86) * (0.55 + tL * 0.50);
        } else if (cls === SURF_CANOPY) {
          // Light Bayer-dithered snow dusting on upper sunlit crown tips only; bare/conifer undersides visible
          const crownCap = (lumaRef - 0.58) / 0.24;
          if (crownCap > bayer) {
            sr = (194 + tL * 46) * modeMulR;
            sg = (206 + tL * 38) * modeMulG;
            sb = (218 + tL * 28) * modeMulB;
            sMix = Math.min(0.56, cov * 0.72);
          }
        } else if (cls === SURF_BLOSSOM) {
          // Dusting on upper bare tips without turning whole crown into a white blob
          const crownCap = (lumaRef - 0.56) / 0.26;
          if (crownCap > bayer) {
            sr = (194 + tL * 46) * modeMulR;
            sg = (206 + tL * 38) * modeMulG;
            sb = (218 + tL * 28) * modeMulB;
            sMix = Math.min(0.56, cov * 0.72);
          }
        }

        if (sr >= 0) {
          if (isWarmLight) {
            // Preserve warm streetlamp pools glowing naturally on snow at night
            sMix *= 0.45;
            sr = Math.min(255, sr * 1.12);
            sg = Math.min(255, sg * 1.04);
          }
          outR = outR + (sr - outR) * sMix;
          outG = outG + (sg - outG) * sMix;
          outB = outB + (sb - outB) * sMix;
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

  // Separate bounded LRU caches for tiles (128 slots matching tileMgr), overview (16 slots), and pre-downscaled overview base (4 slots)
  const TILE_CACHE_MAX = 128;
  const tileCache = new Map();
  const tileCanvasPool = [];
  const OVERVIEW_CACHE_MAX = 16;
  const overviewCache = new Map();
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
    failed: 0,
    lastResultMs: 0,
  };

  function enableAsync(opts = {}) {
    if (asyncState.enabled) return true;
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap !== 'function') {
      return false;
    }
    const url = opts.workerUrl || new URL('./season_worker.js?v=16.1', import.meta.url);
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
      if (job && msg.version === asyncState.envVersion) {
        insertTileResult(job.cacheKey, msg.bmp);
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
        // Pick the most urgent, still-wanted job (stale off-viewport requests expire)
        let best = null;
        for (const [k, job] of asyncState.queue) {
          if (nowMs - job.stampMs > job.ttlMs) {
            asyncState.queue.delete(k);
            continue;
          }
          if (!best || job.priority < best.priority || (job.priority === best.priority && job.stampMs > best.stampMs)) {
            best = job;
          }
        }
        if (!best) return;
        asyncState.queue.delete(best.cacheKey);
        let copyPromise;
        try {
          copyPromise = createImageBitmap(best.src);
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

  function enqueueAsync(cacheKey, srcImg, w, h, normSeason, cov, mode, u0, v0, u1, v1, m, priority, ttlMs) {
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
      priority, stampMs: nowMs, ttlMs,
    });
    // Bound queue growth (keep the most urgent ~96 requests)
    if (asyncState.queue.size > 96) {
      let worst = null;
      for (const job of asyncState.queue.values()) {
        if (!worst || job.priority > worst.priority) worst = job;
      }
      if (worst) asyncState.queue.delete(worst.cacheKey);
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
          resizeQuality: 'low',
        });
        drawSrc = bitmap;
      }
      const c = makeCanvas(w, h);
      c.width = w;
      c.height = h;
      const gctx = c.getContext('2d', { willReadFrequently: true });
      if (gctx) {
        gctx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in gctx) gctx.imageSmoothingQuality = 'low';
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
    overviewCache.clear();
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
            surf[idx] = SURF_GRASS;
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
          } else {
            // Use 16-bit vertical depth gradient dz to separate roofs from vertical facades
            let isRoofGeom = true;
            if (hasDepth) {
              const dIdx = dRow + dx;
              const dzDown = (dy + 1 < dh && om[dIdx + dw] === 1) ? (d16[dIdx] - d16[dIdx + dw]) : -999;
              const dzUp = (dy > 0 && om[dIdx - dw] === 1) ? (d16[dIdx - dw] - d16[dIdx]) : -999;
              isRoofGeom = (dzDown >= 1 && dzDown <= 22) || (dzUp >= 1 && dzUp <= 22);
            }

            if (hasDepth) {
              if (isRoofGeom && luma >= 34 && luma <= 244) {
                if (r > b + 6 && r >= g) {
                  surf[idx] = SURF_ROOF_TERRA;
                  rCount++;
                } else if (chroma <= 52) {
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
      const ovC = makeCanvas(ovW, ovH);
      ovC.width = ovW;
      ovC.height = ovH;
      const ovCtx = ovC.getContext('2d', { willReadFrequently: true });
      if (ovCtx) {
        ovCtx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in ovCtx) ovCtx.imageSmoothingQuality = 'low';
        ovCtx.drawImage(sampleCanvas, 0, 0, ovW, ovH);
        const ovData = ovCtx.getImageData(0, 0, ovW, ovH);
        ovBaseCache.set('ov:day', { w: ovW, h: ovH, data: new Uint8ClampedArray(ovData.data) });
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
    const normSeason = VALID_SEASONS.has(season) ? season : 'summer';
    const covRaw = (typeof snowCover === 'number' && Number.isFinite(snowCover))
      ? Math.max(0, Math.min(1, snowCover))
      : 0;
    const mode = (lightingMode === 'sunset' || lightingMode === 'night') ? lightingMode : 'day';

    // 0.0 ms no-op fast path for Summer with no snow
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

    const isOverview = (typeof key === 'string' && key.startsWith('ov:')) || (srcW * srcH > 4000000);
    const cache = isOverview ? overviewCache : tileCache;
    const cacheMax = isOverview ? OVERVIEW_CACHE_MAX : TILE_CACHE_MAX;
    const cacheKey = `${key}|${normSeason}|${snowBucket}|${mode}`;

    const cached = cache.get(cacheKey);
    if (cached) {
      cache.delete(cacheKey);
      cache.set(cacheKey, cached);
      return cached;
    }

    // Off-main-thread path (interactive only): enqueue for the worker pool and defer this frame
    if (!isOverview && opts && opts.async && asyncState.enabled && surfaceClass) {
      const am = resolveMasksCached(masks);
      const transferable = (!am.hasWaterMask || !!am.waterMask) && (!am.hasOccMask || !!am.occMask);
      if (transferable) {
        if (am.hasDirectMasks) hasDirectMasks = true;
        enqueueAsync(
          cacheKey, srcImg, srcW, srcH, normSeason, cov, mode, u0, v0, u1, v1, am,
          Number.isFinite(opts.priority) ? opts.priority : 0,
          Number.isFinite(opts.ttlMs) ? opts.ttlMs : 1500,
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
        if ('imageSmoothingQuality' in gctx) gctx.imageSmoothingQuality = 'low';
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
    const normSeason = VALID_SEASONS.has(season) ? season : 'summer';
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
    getDebugState,
    enableAsync,
    disableAsync,
    isAsyncEnabled,
  };
}
