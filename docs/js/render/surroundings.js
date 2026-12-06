/**
 * Crisp 90s Isometric Diorama Plinth & Architectural Map-Table Surroundings Renderer.
 *
 * Replaces the progressive-blur collar with a zero-blur 90s museum diorama presentation:
 *   - Preserves 100% of the hand-crafted pixel-art geological earth-strata cutaway (SW/W)
 *     and translucent Lake Zurich "aquarium" water-block cutaway (SE/E).
 *   - Masks out baked poster chrome/legends/borders via exterior flood-fill + analytical
 *     Lake Zurich aquarium wall seal on the 1748x768 anisotropic Euclidean SDF.
 *   - Seats the diorama slab on a Bayer 4x4 ordered-dithered architectural drafting table
 *     with a LOD-aware 100m/500m true-isometric Swiss LV95 hairline grid (+ 500m ticks),
 *     grounded multi-step Bayer-dithered plinth shadow, and subtle upper-rim bevel.
 *   - Harmonizes across day / sunset / night and all 4 seasons + weather conditions
 *     (sunny, cloudy, rain, snow, fog).
 *   - 100% deterministic (zero Math.random()), zero ctx.filter, zero createRadialGradient,
 *     zero box-blur.
 */

// Verified 14-vertex Kilchberg surface polygon in normalized UV space (clockwise, +u right, +v down).
// Preserved unchanged for camera.js strict pan/zoom clamping.
export const KILCHBERG_BOUNDS_POLY = [
  [0.018, 0.345], // W/NW corner (Rueschlikon upper border / A3)
  [0.140, 0.240], // NW ridge (Stockengut / A3)
  [0.320, 0.130], // N-NW ridge (Hochweid / Zimmerberg)
  [0.505, 0.062], // N ridge (Lettenstrasse)
  [0.610, 0.044], // N apex (northernmost crest)
  [0.750, 0.060], // N-NE ridge (Sanatorium / Wollishofen border)
  [0.880, 0.175], // NE hillside (Wollishofen border)
  [0.955, 0.260], // NE shore (Moenchhof / Horn)
  [0.988, 0.455], // E Lake Zurich NE corner
  [0.985, 0.528], // E-SE Lake Zurich surface corner
  [0.335, 0.948], // S Lake Zurich SW surface corner
  [0.270, 0.785], // SW Sulzergut / Rueschlikon border
  [0.170, 0.530], // SW terrace (above strata lip)
  [0.055, 0.495], // W terrace (above strata lip)
];

const POLY_LEN = KILCHBERG_BOUNDS_POLY.length;
const POLY_CENTROID = (() => {
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < POLY_LEN; i++) {
    sx += KILCHBERG_BOUNDS_POLY[i][0];
    sy += KILCHBERG_BOUNDS_POLY[i][1];
  }
  return [sx / POLY_LEN, sy / POLY_LEN];
})();

// World scale & isometric ground-plane distance constants
const MASTER_W = 27971;
const MASTER_H = 12294;
const MPP = 0.11;
const ISO_Y_SCALE = 1.5;
const WORLD_W_M = MASTER_W * MPP;                   // 3076.81 m
const WORLD_H_M_ISO = MASTER_H * MPP * ISO_Y_SCALE; // 2028.51 m

// Exact isometric ground-plane UV -> (East_m, North_m) inverse matrix (spatial.js)
const E_TO_U = 0.0000674436;
const N_TO_U = 0.0003172971;
const E_TO_V = 0.0003593489;
const N_TO_V = -0.0000763820;
const UV_DET = E_TO_U * N_TO_V - N_TO_U * E_TO_V;
const U_TO_E = N_TO_V / UV_DET;
const V_TO_E = -N_TO_U / UV_DET;
const U_TO_N = -E_TO_V / UV_DET;
const V_TO_N = E_TO_U / UV_DET;

// Extended drafting-table backdrop domain covering full pan/fit margins
const EXT_U0 = -0.45;
const EXT_U1 = 1.45;
const EXT_V0 = -0.65;
const EXT_V1 = 1.65;
const EXT_DU = EXT_U1 - EXT_U0;
const EXT_DV = EXT_V1 - EXT_V0;

// High-res slab SDF dimensions (1.76 m/px horizontal)
const SDF_W = 1748;
const SDF_H = 768;
const SDF_DX_M = WORLD_W_M / SDF_W;
const SDF_DY_M = WORLD_H_M_ISO / SDF_H;

// Overview / fit-level pre-rendered drafting-table canvas
const FIT_W = 1440;
const FIT_H = 720;
const FIT_LOD_MAX_SCALE = 0.24;

// High-zoom lazy crisp chunk cache (zero gutter, zero blur)
const CHUNK_SIZE = 256;
const MAX_CHUNKS = 96;
const SAFE_DIST_IN_M = 12.0;

const EDGE_EPS = 1e-9;
const INWARD_NUDGE = 1e-6;

// 4x4 Bayer ordered-dithering threshold matrix normalized to [0, 1)
const BAYER_4X4 = new Float32Array([
   0 / 16,  8 / 16,  2 / 16, 10 / 16,
  12 / 16,  4 / 16, 14 / 16,  6 / 16,
   3 / 16, 11 / 16,  1 / 16,  9 / 16,
  15 / 16,  7 / 16, 13 / 16,  5 / 16,
]);

// ============================================================================
// Camera Bounds Helpers (preserved verbatim for camera.js)
// ============================================================================

function projectPointToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= EDGE_EPS) {
    const ox = px - ax;
    const oy = py - ay;
    return { x: ax, y: ay, distSq: ox * ox + oy * oy };
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = ax + t * dx;
  const qy = ay + t * dy;
  const ox = px - qx;
  const oy = py - qy;
  return { x: qx, y: qy, distSq: ox * ox + oy * oy };
}

export function isInsideKilchberg(u, v) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) return false;
  let inside = false;
  for (let i = 0, j = POLY_LEN - 1; i < POLY_LEN; j = i++) {
    const xi = KILCHBERG_BOUNDS_POLY[i][0];
    const yi = KILCHBERG_BOUNDS_POLY[i][1];
    const xj = KILCHBERG_BOUNDS_POLY[j][0];
    const yj = KILCHBERG_BOUNDS_POLY[j][1];
    const onSeg = projectPointToSegment(u, v, xi, yi, xj, yj);
    if (onSeg.distSq <= EDGE_EPS) return true;
    const intersects = ((yi > v) !== (yj > v))
      && (u < ((xj - xi) * (v - yi)) / (yj - yi) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

export const isPointInKilchberg = isInsideKilchberg;

export function clampUvToKilchberg(u, v) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    return { u: POLY_CENTROID[0], v: POLY_CENTROID[1], clamped: true };
  }
  if (isInsideKilchberg(u, v)) {
    return { u, v, clamped: false };
  }
  let bestX = POLY_CENTROID[0];
  let bestY = POLY_CENTROID[1];
  let bestDistSq = Infinity;
  for (let i = 0, j = POLY_LEN - 1; i < POLY_LEN; j = i++) {
    const ax = KILCHBERG_BOUNDS_POLY[j][0];
    const ay = KILCHBERG_BOUNDS_POLY[j][1];
    const bx = KILCHBERG_BOUNDS_POLY[i][0];
    const by = KILCHBERG_BOUNDS_POLY[i][1];
    const proj = projectPointToSegment(u, v, ax, ay, bx, by);
    if (proj.distSq < bestDistSq) {
      bestDistSq = proj.distSq;
      bestX = proj.x;
      bestY = proj.y;
    }
  }
  const toCx = POLY_CENTROID[0] - bestX;
  const toCy = POLY_CENTROID[1] - bestY;
  const toLen = Math.hypot(toCx, toCy) || 1;
  const nu = bestX + (toCx / toLen) * INWARD_NUDGE;
  const nv = bestY + (toCy / toLen) * INWARD_NUDGE;
  if (isInsideKilchberg(nu, nv)) {
    return { u: nu, v: nv, clamped: true };
  }
  return { u: bestX, v: bestY, clamped: true };
}

// ============================================================================
// Pure Utilities & Exact Anisotropic Euclidean SDF
// ============================================================================

function makeCanvas(w, h) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas === 'function') {
    return new OffscreenCanvas(w, h);
  }
  return null;
}

function isImageReady(img) {
  if (!img) return false;
  if (typeof img.complete === 'boolean' && !img.complete) return false;
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  return w > 0 && h > 0;
}

function clampByte(v) {
  return v <= 0 ? 0 : (v >= 255 ? 255 : (v + 0.5) | 0);
}

function clamp01(v) {
  return v <= 0 ? 0 : (v >= 1 ? 1 : v);
}

function normalizeMode(mode) {
  if (mode === 'sunset' || mode === 'night') return mode;
  return 'day';
}

function normalizeWeatherSnap(weatherSnap) {
  const s = weatherSnap && typeof weatherSnap === 'object' ? weatherSnap : null;
  const seasonRaw = s && typeof s.season === 'string' ? s.season.toLowerCase() : 'summer';
  const season = (seasonRaw === 'spring' || seasonRaw === 'autumn' || seasonRaw === 'winter')
    ? seasonRaw
    : 'summer';
  const condRaw = s && typeof s.condition === 'string' ? s.condition.toLowerCase() : 'sunny';
  const condition = (condRaw === 'cloudy' || condRaw === 'rain' || condRaw === 'snow' || condRaw === 'fog')
    ? condRaw
    : 'sunny';
  let snowCover = s && Number.isFinite(s.snowCover) ? s.snowCover : (condition === 'snow' ? 0.85 : 0);
  if (snowCover < 0) snowCover = 0;
  else if (snowCover > 1) snowCover = 1;
  const snowBucket = Math.round(snowCover * 10) / 10;
  const fogDensity = s && Number.isFinite(s.fogDensity)
    ? Math.max(0, Math.min(1, s.fogDensity))
    : (condition === 'fog' ? 0.65 : 0);
  const rainIntensity = s && Number.isFinite(s.rainIntensity)
    ? Math.max(0, Math.min(1, s.rainIntensity))
    : (condition === 'rain' ? 0.65 : 0);
  return {
    season,
    condition,
    snowCover: snowBucket,
    fogDensity,
    rainIntensity,
    key: `${season}:${condition}:${snowBucket.toFixed(1)}`,
  };
}

// Felzenszwalb-Huttenlocher 1D squared Euclidean distance transform
function edt1d(f, d, n, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -1e20;
  z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    const fq = f[q];
    let s;
    while (true) {
      const r = v[k];
      s = ((fq + q * q) - (f[r] + r * r)) / (2 * (q - r));
      if (s <= z[k]) {
        k--;
        if (k < 0) {
          k = 0;
          break;
        }
      } else {
        break;
      }
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    const dq = q - r;
    d[q] = dq * dq + f[r];
  }
}

function computeAnisotropicSdfDecimeters(fg, w, h, dxM, dyM) {
  const total = w * h;
  const INF = 1e14;
  const dx2 = dxM * dxM;
  const dy2 = dyM * dyM;
  const invDy2 = 1 / dy2;
  const maxDim = w > h ? w : h;
  const fLine = new Float64Array(maxDim);
  const dLine = new Float64Array(maxDim);
  const vBuf = new Int32Array(maxDim);
  const zBuf = new Float64Array(maxDim + 1);
  const pass1 = new Float32Array(total);
  const outDist = new Float32Array(total);

  function computeUnsigned(targetVal) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        fLine[x] = fg[row + x] === targetVal ? 0 : INF;
      }
      edt1d(fLine, dLine, w, vBuf, zBuf);
      for (let x = 0; x < w; x++) {
        pass1[row + x] = dLine[x] * dx2;
      }
    }
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        fLine[y] = pass1[y * w + x] * invDy2;
      }
      edt1d(fLine, dLine, h, vBuf, zBuf);
      for (let y = 0; y < h; y++) {
        outDist[y * w + x] = Math.sqrt(Math.max(0, dLine[y] * dy2));
      }
    }
    return new Float32Array(outDist);
  }

  const dOutside = computeUnsigned(1);
  const dInside = computeUnsigned(0);
  const sdfDm = new Int16Array(total);
  for (let i = 0; i < total; i++) {
    const signedM = fg[i] === 1 ? -dInside[i] : dOutside[i];
    let dm = Math.round(signedM * 10);
    if (dm > 32760) dm = 32760;
    else if (dm < -32760) dm = -32760;
    sdfDm[i] = dm;
  }
  return sdfDm;
}

function computeInscribedSafeAABBFromSdf(sdfDm, w, h, minDistInDm) {
  const threshold = -Math.abs(minDistInDm);
  const heights = new Int32Array(w);
  const stackX = new Int32Array(w + 1);
  const stackH = new Int32Array(w + 1);

  let bestArea = 0;
  let bestX0 = Math.floor(w * 0.42);
  let bestX1 = Math.floor(w * 0.62);
  let bestY0 = Math.floor(h * 0.34);
  let bestY1 = Math.floor(h * 0.56);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      heights[x] = sdfDm[row + x] <= threshold ? (heights[x] + 1) : 0;
    }
    let sp = 0;
    for (let x = 0; x <= w; x++) {
      const ch = x < w ? heights[x] : 0;
      let startX = x;
      while (sp > 0 && stackH[sp - 1] > ch) {
        sp--;
        const hh = stackH[sp];
        const sx = stackX[sp];
        const area = hh * (x - sx);
        if (area > bestArea) {
          bestArea = area;
          bestX0 = sx;
          bestX1 = x;
          bestY0 = y - hh + 1;
          bestY1 = y + 1;
        }
        startX = sx;
      }
      if (sp === 0 || stackH[sp - 1] < ch) {
        stackX[sp] = startX;
        stackH[sp] = ch;
        sp++;
      }
    }
  }
  return {
    u0: bestX0 / w,
    u1: bestX1 / w,
    v0: bestY0 / h,
    v1: bestY1 / h,
  };
}

// ============================================================================
// Mode + Season + Weather Drafting-Table Palettes
// ============================================================================

function mixRgb(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function buildTablePalette(mode, wNorm) {
  const m = normalizeMode(mode);
  const { season, condition, snowCover, fogDensity, rainIntensity } = wNorm;

  let top, mid, bot, shadow, gridMinor, gridMajor, tickHi, rimHi;

  if (m === 'night') {
    top       = [8,  12, 22];
    mid       = [13, 19, 32];
    bot       = [18, 25, 42];
    shadow    = [3,   5, 10];
    gridMinor = [24, 36, 56];
    gridMajor = [40, 58, 90];
    tickHi    = [66, 94, 136];
    rimHi     = [56, 80, 118];
  } else if (m === 'sunset') {
    top       = [34, 24, 44];
    mid       = [46, 33, 52];
    bot       = [60, 40, 52];
    shadow    = [16, 11, 22];
    gridMinor = [66, 48, 70];
    gridMajor = [104, 74, 94];
    tickHi    = [148, 106, 116];
    rimHi     = [142, 104, 112];
  } else {
    // Crisp Swiss architectural blueprint slate-navy
    top       = [22, 32, 48];
    mid       = [30, 42, 62];
    bot       = [39, 53, 76];
    shadow    = [10, 15, 25];
    gridMinor = [43, 59, 84];
    gridMajor = [64, 88, 120];
    tickHi    = [96, 128, 166];
    rimHi     = [92, 122, 158];
  }

  // Seasonal mood harmonization
  if (snowCover > 0.05) {
    const st = snowCover * (m === 'night' ? 0.16 : 0.24);
    const frost = m === 'night' ? [34, 46, 68] : (m === 'sunset' ? [92, 78, 98] : [74, 92, 116]);
    top = mixRgb(top, frost, st);
    mid = mixRgb(mid, frost, st);
    bot = mixRgb(bot, frost, st);
    gridMajor = mixRgb(gridMajor, [138, 164, 194], st * 0.65);
    tickHi = mixRgb(tickHi, [180, 204, 228], st * 0.55);
  } else if (season === 'autumn' && m !== 'night') {
    const warm = m === 'sunset' ? [68, 44, 48] : [46, 46, 56];
    top = mixRgb(top, warm, 0.20);
    mid = mixRgb(mid, warm, 0.20);
    bot = mixRgb(bot, warm, 0.20);
    gridMajor = mixRgb(gridMajor, [92, 82, 88], 0.22);
  } else if (season === 'spring' && m === 'day') {
    top = mixRgb(top, [24, 38, 54], 0.16);
    mid = mixRgb(mid, [32, 49, 68], 0.16);
  }

  // Weather mood harmonization
  if (condition === 'cloudy' && m === 'day') {
    const ovc = [38, 46, 58];
    top = mixRgb(top, ovc, 0.22);
    mid = mixRgb(mid, ovc, 0.22);
    bot = mixRgb(bot, ovc, 0.22);
  }

  if (fogDensity > 0.05) {
    const ft = fogDensity * (m === 'night' ? 0.26 : 0.38);
    const mist = m === 'night' ? [28, 36, 50] : (m === 'sunset' ? [78, 62, 74] : [74, 84, 98]);
    top = mixRgb(top, mist, ft);
    mid = mixRgb(mid, mist, ft);
    bot = mixRgb(bot, mist, ft);
  }

  if (rainIntensity > 0.05) {
    const rt = rainIntensity * 0.24;
    const wet = m === 'night' ? [7, 11, 20] : [20, 28, 42];
    top = mixRgb(top, wet, rt);
    mid = mixRgb(mid, wet, rt);
    bot = mixRgb(bot, wet, rt);
  }

  // Attenuate grid gently in heavy fog so mist feels cohesive
  const gridOpacity = 1.0 - fogDensity * 0.45;

  return {
    mode: m,
    top, mid, bot, shadow, gridMinor, gridMajor, tickHi, rimHi,
    gridOpacity,
  };
}

// ============================================================================
// Main Renderer Factory
// ============================================================================

export function createSurroundingsRenderer(_opts = {}) {
  let maskReady = false;
  let sdfDm = null; // Int16Array(SDF_W * SDF_H), signed decimeters (<0 inside, >0 outside)
  let safeAABB = null;

  const sourceImages = Object.create(null);
  const activeWeatherKeyByMode = Object.create(null);

  const FIT_LRU_MAX = 12;
  const fitLru = new Map();
  const chunkCache = new Map();
  const emptyChunkKeys = new Set();
  const chunkCanvasPool = [];
  let chunkCacheKey = '';

  let lastSkipped = false;
  let lastDrawMs = 0;
  let lastBuildMs = 0;
  let activeLod = 'skipped';
  let lastVisibleChunks = 0;
  let lastBuiltChunks = 0;

  function acquireChunkCanvas() {
    if (chunkCanvasPool.length > 0) return chunkCanvasPool.pop();
    return makeCanvas(CHUNK_SIZE, CHUNK_SIZE);
  }

  function releaseChunkCanvas(canvas) {
    if (canvas && chunkCanvasPool.length < MAX_CHUNKS) {
      chunkCanvasPool.push(canvas);
    }
  }

  function clearCaches() {
    fitLru.clear();
    for (const v of chunkCache.values()) {
      if (v && v.canvas) releaseChunkCanvas(v.canvas);
    }
    chunkCache.clear();
    emptyChunkKeys.clear();
    chunkCacheKey = '';
  }

  function sampleSdfM(u, v) {
    if (!sdfDm) return 100.0;
    const fx = u * SDF_W - 0.5;
    const fy = v * SDF_H - 0.5;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const x0 = ix < 0 ? 0 : (ix >= SDF_W ? SDF_W - 1 : ix);
    const x1 = (ix + 1) < 0 ? 0 : ((ix + 1) >= SDF_W ? SDF_W - 1 : (ix + 1));
    const y0 = iy < 0 ? 0 : (iy >= SDF_H ? SDF_H - 1 : iy);
    const y1 = (iy + 1) < 0 ? 0 : ((iy + 1) >= SDF_H ? SDF_H - 1 : (iy + 1));
    const d00 = sdfDm[y0 * SDF_W + x0];
    const d10 = sdfDm[y0 * SDF_W + x1];
    const d01 = sdfDm[y1 * SDF_W + x0];
    const d11 = sdfDm[y1 * SDF_W + x1];
    const top = d00 + (d10 - d00) * tx;
    const bot = d01 + (d11 - d01) * tx;
    let dM = (top + (bot - top) * ty) * 0.1;

    let ex = 0;
    let ey = 0;
    if (u < 0) ex = -u * WORLD_W_M;
    else if (u > 1) ex = (u - 1) * WORLD_W_M;
    if (v < 0) ey = -v * WORLD_H_M_ISO;
    else if (v > 1) ey = (v - 1) * WORLD_H_M_ISO;
    if (ex > 0 || ey > 0) {
      dM += Math.hypot(ex, ey);
    }
    return dM;
  }

  // --------------------------------------------------------------------------
  // Full Museum Diorama Slab Silhouette Extraction
  // --------------------------------------------------------------------------
  function initSurfaceMask(dayOverviewImg, _depthMgr = null, _animData = null, sharedHalfDay = null) {
    if (!sharedHalfDay && !isImageReady(dayOverviewImg)) return false;

    let rgba = null;
    if (sharedHalfDay && sharedHalfDay.data && sharedHalfDay.w === SDF_W * 2 && sharedHalfDay.h === SDF_H * 2) {
      const src = sharedHalfDay.data;
      const sw = sharedHalfDay.w;
      const dst = new Uint8ClampedArray(SDF_W * SDF_H * 4);
      for (let y = 0; y < SDF_H; y++) {
        const sy0 = (y << 1) * sw;
        const sy1 = sy0 + sw;
        const dy = y * SDF_W;
        for (let x = 0; x < SDF_W; x++) {
          const sx = x << 1;
          const p00 = (sy0 + sx) << 2;
          const p10 = p00 + 4;
          const p01 = (sy1 + sx) << 2;
          const p11 = p01 + 4;
          const o = (dy + x) << 2;
          dst[o] = (src[p00] + src[p10] + src[p01] + src[p11] + 2) >> 2;
          dst[o + 1] = (src[p00 + 1] + src[p10 + 1] + src[p01 + 1] + src[p11 + 1] + 2) >> 2;
          dst[o + 2] = (src[p00 + 2] + src[p10 + 2] + src[p01 + 2] + src[p11 + 2] + 2) >> 2;
          dst[o + 3] = 255;
        }
      }
      rgba = dst;
    } else {
      if (!isImageReady(dayOverviewImg)) return false;
      const sdfCanvas = makeCanvas(SDF_W, SDF_H);
      if (!sdfCanvas) return false;
      const sdfCtx = sdfCanvas.getContext('2d', { willReadFrequently: true });
      sdfCtx.clearRect(0, 0, SDF_W, SDF_H);
      sdfCtx.imageSmoothingEnabled = true;
      sdfCtx.drawImage(dayOverviewImg, 0, 0, SDF_W, SDF_H);
      rgba = sdfCtx.getImageData(0, 0, SDF_W, SDF_H).data;
    }

    const total = SDF_W * SDF_H;
    const isBg = new Uint8Array(total);

    // 1. Classify exterior void per row, masking out baked corner legends & 1px poster border
    for (let y = 0; y < SDF_H; y++) {
      const v = (y + 0.5) / SDF_H;
      const rowOff = y * SDF_W;
      if (v < 0.032 || v > 0.976) {
        isBg.fill(1, rowOff, rowOff + SDF_W);
        continue;
      }
      const refX = v >= 0.48 ? 12 : (SDF_W - 13);
      const refIdx = (rowOff + refX) * 4;
      const br = rgba[refIdx];
      const bg = rgba[refIdx + 1];
      const bb = rgba[refIdx + 2];

      for (let x = 0; x < SDF_W; x++) {
        const u = (x + 0.5) / SDF_W;
        if (u < 0.004 || u > 0.996) {
          isBg[rowOff + x] = 1;
          continue;
        }
        // Seal the SE Lake Zurich vertical aquarium wall so dark water never leaks into exterior bg
        if (u >= 0.335 && u <= 0.979) {
          const vMen = 0.9175 - 0.67793 * (u - 0.35);
          const vBot = 0.9615 - 0.67793 * (u - 0.35);
          if (v >= vMen - 0.01 && v <= vBot) {
            isBg[rowOff + x] = 0;
            continue;
          }
        }
        const idx = (rowOff + x) * 4;
        const diff = Math.abs(rgba[idx] - br)
          + Math.abs(rgba[idx + 1] - bg)
          + Math.abs(rgba[idx + 2] - bb);
        if (diff <= 18) {
          isBg[rowOff + x] = 1;
        }
      }
    }

    // 2. Flood-fill exterior background from the 4 borders so all interior dark features stay sealed
    const ext = new Uint8Array(total);
    const q = new Int32Array(total);
    let head = 0;
    let tail = 0;
    const push = (idx) => {
      if (isBg[idx] === 1 && ext[idx] === 0) {
        ext[idx] = 1;
        q[tail++] = idx;
      }
    };
    for (let x = 0; x < SDF_W; x++) {
      push(x);
      push((SDF_H - 1) * SDF_W + x);
    }
    for (let y = 0; y < SDF_H; y++) {
      push(y * SDF_W);
      push(y * SDF_W + (SDF_W - 1));
    }
    while (head < tail) {
      const idx = q[head++];
      const x = idx % SDF_W;
      const y = (idx - x) / SDF_W;
      if (x > 0) push(idx - 1);
      if (x + 1 < SDF_W) push(idx + 1);
      if (y > 0) push(idx - SDF_W);
      if (y + 1 < SDF_H) push(idx + SDF_W);
    }

    // 3. Keep only main connected Kilchberg slab component
    const fg = new Uint8Array(total);
    const seedX = SDF_W >> 1;
    const seedY = SDF_H >> 1;
    if (ext[seedY * SDF_W + seedX] === 0) {
      head = 0;
      tail = 0;
      const startIdx = seedY * SDF_W + seedX;
      fg[startIdx] = 1;
      q[tail++] = startIdx;
      while (head < tail) {
        const idx = q[head++];
        const x = idx % SDF_W;
        const y = (idx - x) / SDF_W;
        if (x > 0 && ext[idx - 1] === 0 && !fg[idx - 1]) { fg[idx - 1] = 1; q[tail++] = idx - 1; }
        if (x + 1 < SDF_W && ext[idx + 1] === 0 && !fg[idx + 1]) { fg[idx + 1] = 1; q[tail++] = idx + 1; }
        if (y > 0 && ext[idx - SDF_W] === 0 && !fg[idx - SDF_W]) { fg[idx - SDF_W] = 1; q[tail++] = idx - SDF_W; }
        if (y + 1 < SDF_H && ext[idx + SDF_W] === 0 && !fg[idx + SDF_W]) { fg[idx + SDF_W] = 1; q[tail++] = idx + SDF_W; }
      }
    }

    sdfDm = computeAnisotropicSdfDecimeters(fg, SDF_W, SDF_H, SDF_DX_M, SDF_DY_M);
    safeAABB = computeInscribedSafeAABBFromSdf(sdfDm, SDF_W, SDF_H, Math.round(SAFE_DIST_IN_M * 10));
    clearCaches();
    maskReady = true;
    return true;
  }

  // --------------------------------------------------------------------------
  // Crisp Architectural Drafting-Table Pixel Evaluator (Zero Blur)
  // --------------------------------------------------------------------------
  function evalTablePixel(u, v, dM, px, py, pal, majorHalfM, minorHalfM, out) {
    const bayer = BAYER_4X4[((py & 3) << 2) | (px & 3)];

    // 1. Vertical studio gradient + subtle radial spotlight centered on Kilchberg
    const vt = clamp01((v - EXT_V0) / EXT_DV);
    const dxC = (u - 0.50) * 1.15;
    const dyC = (v - 0.48) * 1.35;
    const rad = Math.hypot(dxC, dyC);
    const vig = clamp01((rad - 0.42) * 0.65);

    // 12-step Bayer 4x4 ordered-dithered gradient
    const gPos = clamp01(vt * 0.85 + 0.08);
    const qSteps = 12;
    const gScaled = gPos * qSteps;
    const gIdx = Math.min(qSteps - 1, Math.floor(gScaled));
    const qT = (gIdx + ((gScaled - gIdx) > bayer ? 1 : 0)) / qSteps;

    let r, g, b;
    if (qT < 0.5) {
      const t2 = qT * 2;
      r = pal.top[0] + (pal.mid[0] - pal.top[0]) * t2;
      g = pal.top[1] + (pal.mid[1] - pal.top[1]) * t2;
      b = pal.top[2] + (pal.mid[2] - pal.top[2]) * t2;
    } else {
      const t2 = (qT - 0.5) * 2;
      r = pal.mid[0] + (pal.bot[0] - pal.mid[0]) * t2;
      g = pal.mid[1] + (pal.bot[1] - pal.mid[1]) * t2;
      b = pal.mid[2] + (pal.bot[2] - pal.mid[2]) * t2;
    }

    // 6-step ordered-dithered vignette darkening toward outer frame edges
    const vigSteps = 6;
    const vScaled = vig * vigSteps;
    const vFloor = Math.floor(vScaled);
    const vLevel = (vFloor + ((vScaled - vFloor) > bayer ? 1 : 0)) / vigSteps;
    const vigMul = 1.0 - vLevel * 0.34;
    r *= vigMul;
    g *= vigMul;
    b *= vigMul;

    // 2. LOD-aware true-isometric Swiss LV95 hairline grid (100m minor, 500m major + ticks)
    if (dM > 3.0) {
      const gridVis = clamp01(1.0 - (dM - 180) / 720) * clamp01((dM - 3.5) / 14) * pal.gridOpacity;
      if (gridVis > bayer * 0.90) {
        const eM = u * U_TO_E + v * V_TO_E;
        const nM = u * U_TO_N + v * V_TO_N;
        const mod500E = Math.abs((((eM % 500) + 750) % 500) - 250);
        const mod500N = Math.abs((((nM % 500) + 750) % 500) - 250);
        const tickArmM = majorHalfM * 5.0;
        const isTick = (mod500E < majorHalfM * 1.25 && mod500N < tickArmM)
          || (mod500N < majorHalfM * 1.25 && mod500E < tickArmM);

        if (isTick) {
          const mix = 0.56 * gridVis;
          r += (pal.tickHi[0] - r) * mix;
          g += (pal.tickHi[1] - g) * mix;
          b += (pal.tickHi[2] - b) * mix;
        } else if (mod500E < majorHalfM || mod500N < majorHalfM) {
          const mix = 0.42 * gridVis;
          r += (pal.gridMajor[0] - r) * mix;
          g += (pal.gridMajor[1] - g) * mix;
          b += (pal.gridMajor[2] - b) * mix;
        } else {
          const mod100E = Math.abs((((eM % 100) + 150) % 100) - 50);
          const mod100N = Math.abs((((nM % 100) + 150) % 100) - 50);
          if (mod100E < minorHalfM || mod100N < minorHalfM) {
            const mix = 0.24 * gridVis;
            r += (pal.gridMinor[0] - r) * mix;
            g += (pal.gridMinor[1] - g) * mix;
            b += (pal.gridMinor[2] - b) * mix;
          }
        }
      }
    }

    // 3. Grounded multi-step Bayer-dithered plinth cast shadow beneath/around the slab
    if (dM < 44) {
      const shDist = sampleSdfM(u - 0.0045, v - 0.014);
      if (shDist < 26) {
        const shStrength = clamp01(1.0 - Math.max(0, shDist) / 26) * 0.72;
        if (shStrength > bayer * 0.85) {
          const sMix = shDist < 6 ? 0.62 : 0.36;
          r += (pal.shadow[0] - r) * sMix;
          g += (pal.shadow[1] - g) * sMix;
          b += (pal.shadow[2] - b) * sMix;
        }
      }
    }

    // 4. Crisp subtle 1px rim-light bevel along the upper NW/NE silhouette
    if (dM >= 0 && dM < 3.0 && v < 0.52) {
      r += (pal.rimHi[0] - r) * 0.30;
      g += (pal.rimHi[1] - g) * 0.30;
      b += (pal.rimHi[2] - b) * 0.30;
    }

    out[0] = clampByte(r);
    out[1] = clampByte(g);
    out[2] = clampByte(b);
  }

  // --------------------------------------------------------------------------
  // Pre-rendered Fit Drafting-Table Canvas (overview & low-zoom)
  // --------------------------------------------------------------------------
  function ensureFitCanvas(mode, wNorm) {
    if (!maskReady) return null;
    const key = `${mode}|${wNorm.key}`;
    if (fitLru.has(key)) {
      const c = fitLru.get(key);
      fitLru.delete(key);
      fitLru.set(key, c);
      return c;
    }

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const canvas = makeCanvas(FIT_W, FIT_H);
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const imgData = ctx.createImageData(FIT_W, FIT_H);
    const data = imgData.data;
    const pal = buildTablePalette(mode, wNorm);
    const rgb = [0, 0, 0];

    for (let y = 0; y < FIT_H; y++) {
      const v = EXT_V0 + ((y + 0.5) / FIT_H) * EXT_DV;
      const rowOff = y * FIT_W;
      for (let x = 0; x < FIT_W; x++) {
        const u = EXT_U0 + ((x + 0.5) / FIT_W) * EXT_DU;
        const dM = sampleSdfM(u, v);
        const o = (rowOff + x) << 2;
        if (dM <= -1.2) {
          data[o + 3] = 0;
          continue;
        }
        const alpha = dM >= 1.2 ? 255 : clampByte(((dM + 1.2) / 2.4) * 255);
        evalTablePixel(u, v, Math.max(0, dM), x, y, pal, 2.4, 1.45, rgb);
        data[o] = rgb[0];
        data[o + 1] = rgb[1];
        data[o + 2] = rgb[2];
        data[o + 3] = alpha;
      }
    }

    ctx.putImageData(imgData, 0, 0);
    fitLru.set(key, canvas);
    if (fitLru.size > FIT_LRU_MAX) {
      const oldest = fitLru.keys().next().value;
      if (oldest !== undefined) fitLru.delete(oldest);
    }
    lastBuildMs = typeof performance !== 'undefined' ? (performance.now() - t0) : 0;
    return canvas;
  }

  // --------------------------------------------------------------------------
  // Crisp High-Zoom Chunk Builder (LOD-aware 1px hairlines, zero blur)
  // --------------------------------------------------------------------------
  function buildChunk(lod, cx, cy, worldW, worldH, pal) {
    const isHigh = lod === 'high';
    const chunkWorldPx = isHigh ? 512 : 1024;
    const majorHalfM = isHigh ? 0.45 : 0.85;
    const minorHalfM = isHigh ? 0.28 : 0.50;

    const u0 = (cx * chunkWorldPx) / worldW;
    const u1 = ((cx + 1) * chunkWorldPx) / worldW;
    const v0 = (cy * chunkWorldPx) / worldH;
    const v1 = ((cy + 1) * chunkWorldPx) / worldH;

    // Quick interior reject if all 9 sample points are deep inside the diorama slab
    let allDeepInside = true;
    for (let sy = 0; sy <= 2 && allDeepInside; sy++) {
      const vv = v0 + (v1 - v0) * (sy * 0.5);
      for (let sx = 0; sx <= 2; sx++) {
        const uu = u0 + (u1 - u0) * (sx * 0.5);
        if (sampleSdfM(uu, vv) > -28) {
          allDeepInside = false;
          break;
        }
      }
    }
    if (allDeepInside) return { empty: true, canvas: null };

    const canvas = acquireChunkCanvas();
    if (!canvas) return { empty: true, canvas: null };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { empty: true, canvas: null };

    const imgData = ctx.createImageData(CHUNK_SIZE, CHUNK_SIZE);
    const data = imgData.data;
    const rgb = [0, 0, 0];
    const du = (u1 - u0) / CHUNK_SIZE;
    const dv = (v1 - v0) / CHUNK_SIZE;
    const basePx = cx * CHUNK_SIZE;
    const basePy = cy * CHUNK_SIZE;
    let anyOpaque = false;

    for (let y = 0; y < CHUNK_SIZE; y++) {
      const v = v0 + (y + 0.5) * dv;
      const rowOff = y * CHUNK_SIZE;
      const py = basePy + y;
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const u = u0 + (x + 0.5) * du;
        const dM = sampleSdfM(u, v);
        const o = (rowOff + x) << 2;
        if (dM <= -0.8) {
          data[o + 3] = 0;
          continue;
        }
        anyOpaque = true;
        const alpha = dM >= 0.8 ? 255 : clampByte(((dM + 0.8) / 1.6) * 255);
        evalTablePixel(u, v, Math.max(0, dM), basePx + x, py, pal, majorHalfM, minorHalfM, rgb);
        data[o] = rgb[0];
        data[o + 1] = rgb[1];
        data[o + 2] = rgb[2];
        data[o + 3] = alpha;
      }
    }

    if (!anyOpaque) {
      releaseChunkCanvas(canvas);
      return { empty: true, canvas: null };
    }
    ctx.putImageData(imgData, 0, 0);
    return { empty: false, canvas };
  }

  function lruGet(key) {
    if (!chunkCache.has(key)) return null;
    const val = chunkCache.get(key);
    chunkCache.delete(key);
    chunkCache.set(key, val);
    return val;
  }

  function lruSet(key, val) {
    if (chunkCache.has(key)) chunkCache.delete(key);
    chunkCache.set(key, val);
    if (chunkCache.size > MAX_CHUNKS) {
      const oldestKey = chunkCache.keys().next().value;
      if (oldestKey !== undefined) {
        const oldVal = chunkCache.get(oldestKey);
        chunkCache.delete(oldestKey);
        if (oldVal && oldVal.canvas) releaseChunkCanvas(oldVal.canvas);
      }
    }
  }

  function buildForMode(mode, img, buildOpts = {}) {
    const m = normalizeMode(mode);
    if (isImageReady(img)) sourceImages[m] = img;
    if (!maskReady) return false;
    const wNorm = normalizeWeatherSnap(buildOpts.weatherSnap);
    activeWeatherKeyByMode[m] = wNorm.key;
    ensureFitCanvas(m, wNorm);
    return true;
  }

  function idleBuild(_budgetMs = 8) {
    return false;
  }

  function draw(ctx2d, cam, viewW, viewH, worldW, worldH, mode, weatherSnap, _drawOpts = null) {
    if (!ctx2d || !cam) return false;

    let ox = cam.offsetX;
    let oy = cam.offsetY;
    let sc = cam.scale;
    let vw = viewW;
    let vh = viewH;
    let ww = worldW;
    let wh = worldH;
    let activeMode = mode;
    let activeWeather = weatherSnap;

    if (typeof viewW === 'string') {
      activeMode = viewW;
      vw = cam.width || 0;
      vh = cam.height || 0;
      ww = cam.worldW || 0;
      wh = cam.worldH || 0;
      activeWeather = worldW;
    }

    if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(sc)
      || !Number.isFinite(ww) || !Number.isFinite(wh)
      || !Number.isFinite(vw) || !Number.isFinite(vh)
      || sc <= 0 || ww <= 0 || wh <= 0 || vw <= 0 || vh <= 0) {
      lastSkipped = false;
      lastDrawMs = 0;
      activeLod = 'skipped';
      return false;
    }

    // Fast-path O(1) early-out if viewport is strictly inside Kilchberg safeAABB
    const invW = 1 / (ww * sc);
    const invH = 1 / (wh * sc);
    const vu0 = (0 - ox) * invW;
    const vu1 = (vw - ox) * invW;
    const vv0 = (0 - oy) * invH;
    const vv1 = (vh - oy) * invH;

    if (safeAABB && vu0 >= safeAABB.u0 && vu1 <= safeAABB.u1 && vv0 >= safeAABB.v0 && vv1 <= safeAABB.v1) {
      lastSkipped = true;
      lastDrawMs = 0;
      activeLod = 'skipped';
      lastVisibleChunks = 0;
      lastBuiltChunks = 0;
      return false;
    }

    if (!maskReady) return false;

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const m = normalizeMode(activeMode);
    const wNorm = normalizeWeatherSnap(activeWeather);
    const stateKey = `${m}|${wNorm.key}`;
    activeWeatherKeyByMode[m] = wNorm.key;

    lastVisibleChunks = 0;
    lastBuiltChunks = 0;

    const prevSmooth = ctx2d.imageSmoothingEnabled;
    ctx2d.imageSmoothingEnabled = false;

    if (sc < FIT_LOD_MAX_SCALE) {
      activeLod = 'fit';
      const fitCanvas = ensureFitCanvas(m, wNorm);
      if (fitCanvas) {
        ctx2d.drawImage(
          fitCanvas,
          ox + EXT_U0 * ww * sc,
          oy + EXT_V0 * wh * sc,
          EXT_DU * ww * sc,
          EXT_DV * wh * sc
        );
      }
    } else {
      const lod = sc >= 0.55 ? 'high' : 'med';
      activeLod = lod;
      if (chunkCacheKey !== stateKey) {
        for (const v of chunkCache.values()) {
          if (v && v.canvas) releaseChunkCanvas(v.canvas);
        }
        chunkCache.clear();
        chunkCacheKey = stateKey;
      }

      const chunkWorldPx = lod === 'high' ? 512 : 1024;
      const cx0 = Math.floor((vu0 * ww) / chunkWorldPx);
      const cx1 = Math.floor((vu1 * ww) / chunkWorldPx);
      const cy0 = Math.floor((vv0 * wh) / chunkWorldPx);
      const cy1 = Math.floor((vv1 * wh) / chunkWorldPx);

      let pal = null;
      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const cKey = `${lod}:${cx}:${cy}`;
          if (emptyChunkKeys.has(cKey)) continue;
          let chunk = lruGet(cKey);
          if (!chunk) {
            if (!pal) pal = buildTablePalette(m, wNorm);
            const bt0 = typeof performance !== 'undefined' ? performance.now() : 0;
            chunk = buildChunk(lod, cx, cy, ww, wh, pal);
            if (chunk.empty) {
              emptyChunkKeys.add(cKey);
              continue;
            }
            lruSet(cKey, chunk);
            lastBuiltChunks++;
            lastBuildMs = typeof performance !== 'undefined' ? (performance.now() - bt0) : 0;
          }
          if (chunk && !chunk.empty && chunk.canvas) {
            lastVisibleChunks++;
            const x0 = Math.floor(ox + cx * chunkWorldPx * sc);
            const y0 = Math.floor(oy + cy * chunkWorldPx * sc);
            const x1 = Math.floor(ox + (cx + 1) * chunkWorldPx * sc);
            const y1 = Math.floor(oy + (cy + 1) * chunkWorldPx * sc);
            ctx2d.drawImage(chunk.canvas, x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
          }
        }
      }
    }

    ctx2d.imageSmoothingEnabled = prevSmooth;
    lastSkipped = false;
    lastDrawMs = typeof performance !== 'undefined' ? (performance.now() - t0) : 0;
    return true;
  }

  function isMaskReady() {
    return maskReady;
  }

  function getPendingCollarChunks() {
    return 0;
  }

  function getDebugState() {
    return {
      enabled: true,
      clampedToKilchberg: true,
      maskReady,
      cachedModes: Object.keys(activeWeatherKeyByMode),
      activeWeatherKeyByMode: { ...activeWeatherKeyByMode },
      lastSkipped,
      lastDrawMs,
      safeAABB: safeAABB ? { ...safeAABB } : null,
      bounds: KILCHBERG_BOUNDS_POLY,
      extDomain: { u0: EXT_U0, u1: EXT_U1, v0: EXT_V0, v1: EXT_V1 },
      architecture: 'crisp-90s-diorama-table',
      blurTransitionM: 0,
      cliffMasked: false,
      sdfResolution: { w: SDF_W, h: SDF_H, mpp: 1.76 },
      activeLod,
      collarChunksCached: chunkCache.size,
      collarChunksVisible: lastVisibleChunks,
      collarChunksBuiltLastFrame: lastBuiltChunks,
      collarChunksPending: 0,
      lastBuildMs,
    };
  }

  return {
    initSurfaceMask,
    buildForMode,
    draw,
    isMaskReady,
    getPendingCollarChunks,
    idleBuild,
    isInsideKilchberg,
    isPointInKilchberg: isInsideKilchberg,
    clampUvToKilchberg,
    KILCHBERG_BOUNDS_POLY,
    getDebugState,
    getStats: getDebugState,
  };
}
