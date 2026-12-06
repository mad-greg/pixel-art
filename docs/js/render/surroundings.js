/**
 * Seamless No-Cliff ~50m Progressive-Blur Surroundings Renderer & Strict Kilchberg Bounds.
 *
 * Eliminates the brown geological cake-slice cliff and vertical Lake Zurich cutaway
 * without modifying any static WebP tiles (Guardrail #1):
 *   - High-resolution (1748 x 768) top-lip surface mask using depthMgr.occMask as a hard
 *     stop on the SW cliff walk + exact linear Lake Zurich meniscus equations.
 *   - Exact 2-pass anisotropic Felzenszwalb-Huttenlocher Euclidean Signed Distance Field
 *     (Int16Array decimeters, ISO_Y_SCALE = 1.5) with sub-meter bilinear interpolation.
 *   - Hybrid 2-Tier Offscreen Renderer:
 *       Tier 1: farCanvas (1280 x 680 over [-0.45, 1.45] x [-0.65, 1.65]) for d > 55m + backdrop.
 *       Tier 2: Progressive-blur near-collar (0m .. 72m):
 *               - fitCollarCanvas (scale < 0.12)
 *               - Lazy spatial 256 x 256 collar chunks (320 x 320 scratch w/ 32px gutter -> 0px seams;
 *                 bounded LRU <= 36; Med-LOD 0.44 m/px, High-LOD 0.22 m/px; max 2 chunks/frame
 *                 interactive, synchronous build under ?t= / syncBuild).
 *   - 4-Level pure-JS separable box-blur pyramid (L0..L3 + L4 mist, zero ctx.filter, zero
 *     createRadialGradient, zero Math.random()) blending crisp 0m -> ~50m progressive blur.
 *   - Deterministic invented continuation synced to seasons.js exact RGB palettes across all
 *     4 seasons x snow x weather (sunny/cloudy/rain/snow/fog) x day/sunset/night.
 */

// Verified 14-vertex Kilchberg surface polygon in normalized UV space (clockwise, +u right, +v down).
// Preserved unchanged for camera.js strict pan/zoom clamping (NOT unioned into surfaceMask).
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
const WORLD_W_M = MASTER_W * MPP;               // 3076.81 m
const WORLD_H_M_ISO = MASTER_H * MPP * ISO_Y_SCALE; // 2028.51 m

// Exact isometric ground-plane UV -> (East_m, North_m) inverse matrix (spatial.js:10-13)
const E_TO_U = 0.0000674436;
const N_TO_U = 0.0003172971;
const E_TO_V = 0.0003593489;
const N_TO_V = -0.0000763820;
const UV_DET = E_TO_U * N_TO_V - N_TO_U * E_TO_V;
const U_TO_E = N_TO_V / UV_DET;
const V_TO_E = -N_TO_U / UV_DET;
const U_TO_N = -E_TO_V / UV_DET;
const V_TO_N = E_TO_U / UV_DET;

// Extended far-field domain
const EXT_U0 = -0.45;
const EXT_U1 = 1.45;
const EXT_V0 = -0.65;
const EXT_V1 = 1.65;
const EXT_DU = EXT_U1 - EXT_U0;
const EXT_DV = EXT_V1 - EXT_V0;

// High-res top-lip SDF dimensions (1.76 m/px horizontal)
const SDF_W = 1748;
const SDF_H = 768;
const SDF_DX_M = WORLD_W_M / SDF_W;
const SDF_DY_M = WORLD_H_M_ISO / SDF_H;

// Tier 1 far-field buffer & output dimensions
const FAR_BUF_W = 640;
const FAR_BUF_H = 340;
const FAR_OUT_W = 1280;
const FAR_OUT_H = 680;
const FAR_BLUR_RADIUS = 7;
const FAR_BLUR_PASSES = 3;

// Tier 2 fit-collar domain & dimensions (for scale < 0.28, built lazily)
const FIT_U0 = -0.04;
const FIT_U1 = 1.04;
const FIT_V0 = -0.06;
const FIT_V1 = 1.06;
const FIT_DU = FIT_U1 - FIT_U0;
const FIT_DV = FIT_V1 - FIT_V0;
const FIT_W = 1160;
const FIT_H = 512;
const FIT_LOD_MAX_SCALE = 0.28;

// Tier 2 lazy spatial collar chunks
const CHUNK_SIZE = 256;
const GUTTER_PX = 32;
const SCRATCH_SIZE = CHUNK_SIZE + GUTTER_PX * 2; // 320
const MAX_COLLAR_CHUNKS = 144; // 256x256 canvases (~36 MB max) so several screens of pan stay cached
const COLLAR_MAX_DIST_M = 72.0;
const SAFE_DIST_IN_M = 12.0;

const EDGE_EPS = 1e-9;
const INWARD_NUDGE = 1e-6;

// ============================================================================
// Kilchberg Polygon Clamping (exported unchanged for camera.js & tests)
// ============================================================================

function projectPointToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  let t = 0;
  if (abLenSq > 0) {
    const mag = Math.max(Math.abs(px), Math.abs(py));
    if (mag > 1e100) {
      const dotScaled = ((px - ax) / mag) * abx + ((py - ay) / mag) * aby;
      if (dotScaled <= 0) {
        t = 0;
      } else {
        t = (dotScaled / abLenSq) * mag;
        if (t > 1) t = 1;
      }
    } else {
      t = ((px - ax) * abx + (py - ay) * aby) / abLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }
  }
  const x = ax + abx * t;
  const y = ay + aby * t;
  const dist = Math.hypot(px - x, py - y);
  return { x, y, dist };
}

export function isInsideKilchberg(u, v) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) return false;

  for (let i = 0, j = POLY_LEN - 1; i < POLY_LEN; j = i++) {
    const a = KILCHBERG_BOUNDS_POLY[j];
    const b = KILCHBERG_BOUNDS_POLY[i];
    const proj = projectPointToSegment(u, v, a[0], a[1], b[0], b[1]);
    if (proj.dist <= EDGE_EPS) return true;
  }

  let inside = false;
  for (let i = 0, j = POLY_LEN - 1; i < POLY_LEN; j = i++) {
    const xi = KILCHBERG_BOUNDS_POLY[i][0];
    const yi = KILCHBERG_BOUNDS_POLY[i][1];
    const xj = KILCHBERG_BOUNDS_POLY[j][0];
    const yj = KILCHBERG_BOUNDS_POLY[j][1];
    const intersect = ((yi > v) !== (yj > v))
      && (u < ((xj - xi) * (v - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export const isPointInKilchberg = isInsideKilchberg;

export function clampUvToKilchberg(u, v) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    return { u: POLY_CENTROID[0], v: POLY_CENTROID[1], clamped: true, dist: 0 };
  }
  if (isInsideKilchberg(u, v)) {
    return { u, v, clamped: false, dist: 0 };
  }

  const mag = Math.hypot(u, v);
  const useFarScore = !Number.isFinite(mag) || mag > 1e7;
  let dirU = 0;
  let dirV = 0;
  if (useFarScore) {
    const scale = (Number.isFinite(mag) && mag > 0) ? mag : Math.max(Math.abs(u), Math.abs(v));
    dirU = u / scale;
    dirV = v / scale;
  }

  let bestX = POLY_CENTROID[0];
  let bestY = POLY_CENTROID[1];
  let bestScore = Infinity;
  let bestDist = Infinity;
  let bestAx = 0;
  let bestAy = 0;
  let bestBx = 0;
  let bestBy = 0;

  for (let i = 0; i < POLY_LEN; i++) {
    const a = KILCHBERG_BOUNDS_POLY[i];
    const b = KILCHBERG_BOUNDS_POLY[(i + 1) % POLY_LEN];
    const proj = projectPointToSegment(u, v, a[0], a[1], b[0], b[1]);
    const score = useFarScore
      ? (-(proj.x * dirU + proj.y * dirV) + (Number.isFinite(mag) ? (proj.x * proj.x + proj.y * proj.y) / (2 * mag) : 0))
      : proj.dist;
    if (score < bestScore) {
      bestScore = score;
      bestDist = proj.dist;
      bestX = proj.x;
      bestY = proj.y;
      bestAx = a[0];
      bestAy = a[1];
      bestBx = b[0];
      bestBy = b[1];
    }
  }

  const dist = bestDist;
  const ex = bestBx - bestAx;
  const ey = bestBy - bestAy;
  const eLen = Math.hypot(ex, ey) || 1;
  const inX = -ey / eLen;
  const inY = ex / eLen;

  let pu = bestX + inX * INWARD_NUDGE;
  let pv = bestY + inY * INWARD_NUDGE;
  if (!isInsideKilchberg(pu, pv)) {
    const cx = POLY_CENTROID[0] - bestX;
    const cy = POLY_CENTROID[1] - bestY;
    const cLen = Math.hypot(cx, cy) || 1;
    pu = bestX + (cx / cLen) * INWARD_NUDGE;
    pv = bestY + (cy / cLen) * INWARD_NUDGE;
    if (!isInsideKilchberg(pu, pv)) {
      pu = bestX;
      pv = bestY;
    }
  }

  return { u: pu, v: pv, clamped: true, dist };
}

// ============================================================================
// Pure Utilities & Deterministic Integer Hashing (Zero Math.random)
// ============================================================================

function makeCanvas(w, h) {
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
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

function smoothstep(t) {
  const c = t < 0 ? 0 : (t > 1 ? 1 : t);
  return c * c * (3 - 2 * c);
}

function clampByte(v) {
  return v < 0 ? 0 : (v > 255 ? 255 : v);
}

function normalizeMode(mode) {
  if (mode === 'sunset' || mode === 'night') return mode;
  return 'day';
}

function normalizeWeatherSnap(weatherSnap) {
  if (!weatherSnap || typeof weatherSnap !== 'object') {
    return {
      season: 'summer',
      condition: 'sunny',
      snowCover: 0,
      key: 'summer:sunny:0.0',
    };
  }
  const season = (weatherSnap.season === 'spring'
    || weatherSnap.season === 'summer'
    || weatherSnap.season === 'autumn'
    || weatherSnap.season === 'winter')
    ? weatherSnap.season
    : 'summer';
  const condition = (weatherSnap.condition === 'sunny'
    || weatherSnap.condition === 'cloudy'
    || weatherSnap.condition === 'rain'
    || weatherSnap.condition === 'snow'
    || weatherSnap.condition === 'fog')
    ? weatherSnap.condition
    : 'sunny';
  const rawSnow = Number.isFinite(weatherSnap.snowCover) ? weatherSnap.snowCover : 0;
  const clampedSnow = Math.max(0, Math.min(1, rawSnow));
  const snowCover = Math.round(clampedSnow * 10) / 10;
  return {
    season,
    condition,
    snowCover,
    key: `${season}:${condition}:${snowCover.toFixed(1)}`,
  };
}

// Deterministic 32-bit integer hash -> [0, 1)
function hash2i(ix, iy, seed) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

// Smooth 2D value noise in [0, 1]
function valueNoise2(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2i(ix, iy, seed);
  const b = hash2i(ix + 1, iy, seed);
  const c = hash2i(ix, iy + 1, seed);
  const d = hash2i(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

// ============================================================================
// Exact 2-Pass Anisotropic Felzenszwalb-Huttenlocher Euclidean Distance Transform
// ============================================================================

function edt1d(f, d, n, v, z) {
  let k = -1;
  for (let q = 0; q < n; q++) {
    const fq = f[q];
    if (fq >= 1e17) continue;
    if (k < 0) {
      k = 0;
      v[0] = q;
      z[0] = -1e20;
      z[1] = 1e20;
      continue;
    }
    let s = ((fq + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
    while (s <= z[k]) {
      k--;
      if (k < 0) break;
      s = ((fq + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
    }
    k++;
    v[k] = q;
    z[k] = k === 0 ? -1e20 : s;
    z[k + 1] = 1e20;
  }
  if (k < 0) {
    for (let q = 0; q < n; q++) d[q] = 1e18;
    return;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dx = q - v[k];
    d[q] = dx * dx + f[v[k]];
  }
}

function computeAnisotropicSdfDecimeters(fg, w, h, dxM, dyM) {
  const total = w * h;
  const maxDim = Math.max(w, h);
  const f = new Float64Array(maxDim);
  const d = new Float64Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float64Array(maxDim + 1);
  const colSq = new Float32Array(total);
  const sdfDm = new Int16Array(total);

  const dxSq = dxM * dxM;
  const dySq = dyM * dyM;
  const invDxSq = 1 / dxSq;

  // Pass A: outside distance (fg === 0 -> distance to fg === 1, positive decimeters)
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      f[y] = fg[y * w + x] === 1 ? 0 : 1e18;
    }
    edt1d(f, d, h, v, z);
    for (let y = 0; y < h; y++) {
      colSq[y * w + x] = d[y] >= 1e17 ? 1e18 : d[y] * dySq;
    }
  }
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const csq = colSq[rowOff + x];
      f[x] = csq >= 1e17 ? 1e18 : csq * invDxSq;
    }
    edt1d(f, d, w, v, z);
    for (let x = 0; x < w; x++) {
      const i = rowOff + x;
      if (fg[i] === 0) {
        const dm = Math.round(Math.sqrt(d[x] * dxSq) * 10);
        sdfDm[i] = dm > 32000 ? 32000 : dm;
      }
    }
  }

  // Pass B: inside distance (fg === 1 -> distance to fg === 0, negative decimeters)
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      f[y] = fg[y * w + x] === 0 ? 0 : 1e18;
    }
    edt1d(f, d, h, v, z);
    for (let y = 0; y < h; y++) {
      colSq[y * w + x] = d[y] >= 1e17 ? 1e18 : d[y] * dySq;
    }
  }
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const csq = colSq[rowOff + x];
      f[x] = csq >= 1e17 ? 1e18 : csq * invDxSq;
    }
    edt1d(f, d, w, v, z);
    for (let x = 0; x < w; x++) {
      const i = rowOff + x;
      if (fg[i] === 1) {
        const dm = Math.round(Math.sqrt(d[x] * dxSq) * 10);
        sdfDm[i] = -(dm > 32000 ? 32000 : dm);
      }
    }
  }

  return sdfDm;
}

/**
 * Largest axis-aligned rectangle strictly inscribed inside { sdfDm <= -minDistInDm }.
 * Guarantees O(1) viewport early-out never skips a frame that touches any non-zero alpha pixel.
 */
function computeInscribedSafeAABBFromSdf(sdfDm, w, h, minDistInDm) {
  const heights = new Int32Array(w);
  const stack = new Int32Array(w + 1);
  let bestArea = 0;
  let bestX0 = 0;
  let bestY0 = 0;
  let bestX1 = 0;
  let bestY1 = 0;
  const thresh = -minDistInDm;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      heights[x] = sdfDm[rowOff + x] <= thresh ? heights[x] + 1 : 0;
    }

    let top = 0;
    for (let x = 0; x <= w; x++) {
      const curH = x < w ? heights[x] : 0;
      while (top > 0 && heights[stack[top - 1]] > curH) {
        const hBar = heights[stack[--top]];
        const left = top === 0 ? 0 : stack[top - 1] + 1;
        const width = x - left;
        const area = hBar * width;
        if (area > bestArea) {
          bestArea = area;
          bestX0 = left;
          bestX1 = x;
          bestY0 = y - hBar + 1;
          bestY1 = y + 1;
        }
      }
      stack[top++] = x;
    }
  }

  if (bestArea <= 0) return null;
  return {
    u0: bestX0 / w,
    u1: bestX1 / w,
    v0: bestY0 / h,
    v1: bestY1 / h,
  };
}

// ============================================================================
// Pure-JS Separable Box Blur & Pyramid Downsampling (Zero ctx.filter)
// ============================================================================

function boxBlurRgbSeparable(rBuf, gBuf, bBuf, tmpR, tmpG, tmpB, w, h, radius, passes) {
  const invSpan = 1 / (radius * 2 + 1);
  for (let p = 0; p < passes; p++) {
    // Horizontal pass: src -> tmp
    for (let y = 0; y < h; y++) {
      const rowOff = y * w;
      let sumR = rBuf[rowOff] * (radius + 1);
      let sumG = gBuf[rowOff] * (radius + 1);
      let sumB = bBuf[rowOff] * (radius + 1);
      for (let i = 1; i <= radius; i++) {
        const idx = rowOff + (i < w ? i : w - 1);
        sumR += rBuf[idx];
        sumG += gBuf[idx];
        sumB += bBuf[idx];
      }
      for (let x = 0; x < w; x++) {
        const outIdx = rowOff + x;
        tmpR[outIdx] = sumR * invSpan;
        tmpG[outIdx] = sumG * invSpan;
        tmpB[outIdx] = sumB * invSpan;

        const addX = x + radius + 1 < w ? x + radius + 1 : w - 1;
        const subX = x - radius > 0 ? x - radius : 0;
        sumR += rBuf[rowOff + addX] - rBuf[rowOff + subX];
        sumG += gBuf[rowOff + addX] - gBuf[rowOff + subX];
        sumB += bBuf[rowOff + addX] - bBuf[rowOff + subX];
      }
    }

    // Vertical pass: tmp -> src
    for (let x = 0; x < w; x++) {
      let sumR = tmpR[x] * (radius + 1);
      let sumG = tmpG[x] * (radius + 1);
      let sumB = tmpB[x] * (radius + 1);
      for (let i = 1; i <= radius; i++) {
        const idx = (i < h ? i : h - 1) * w + x;
        sumR += tmpR[idx];
        sumG += tmpG[idx];
        sumB += tmpB[idx];
      }
      for (let y = 0; y < h; y++) {
        const outIdx = y * w + x;
        rBuf[outIdx] = sumR * invSpan;
        gBuf[outIdx] = sumG * invSpan;
        bBuf[outIdx] = sumB * invSpan;

        const addY = y + radius + 1 < h ? y + radius + 1 : h - 1;
        const subY = y - radius > 0 ? y - radius : 0;
        const addIdx = addY * w + x;
        const subIdx = subY * w + x;
        sumR += tmpR[addIdx] - tmpR[subIdx];
        sumG += tmpG[addIdx] - tmpG[subIdx];
        sumB += tmpB[addIdx] - tmpB[subIdx];
      }
    }
  }
}

function downsample2x(srcR, srcG, srcB, sw, sh, dstR, dstG, dstB, dw, dh) {
  for (let y = 0; y < dh; y++) {
    const sy0 = Math.min(sh - 1, y * 2);
    const sy1 = Math.min(sh - 1, y * 2 + 1);
    const row0 = sy0 * sw;
    const row1 = sy1 * sw;
    const dRow = y * dw;
    for (let x = 0; x < dw; x++) {
      const sx0 = Math.min(sw - 1, x * 2);
      const sx1 = Math.min(sw - 1, x * 2 + 1);
      const i00 = row0 + sx0;
      const i10 = row0 + sx1;
      const i01 = row1 + sx0;
      const i11 = row1 + sx1;
      const di = dRow + x;
      dstR[di] = (srcR[i00] + srcR[i10] + srcR[i01] + srcR[i11]) * 0.25;
      dstG[di] = (srcG[i00] + srcG[i10] + srcG[i01] + srcG[i11]) * 0.25;
      dstB[di] = (srcB[i00] + srcB[i10] + srcB[i01] + srcB[i11]) * 0.25;
    }
  }
}

function sampleBilinearRgb(rBuf, gBuf, bBuf, w, h, fx, fy, out) {
  const cx = fx < 0 ? 0 : (fx > w - 1 ? w - 1 : fx);
  const cy = fy < 0 ? 0 : (fy > h - 1 ? h - 1 : fy);
  const x0 = cx | 0;
  const y0 = cy | 0;
  const x1 = x0 + 1 < w ? x0 + 1 : w - 1;
  const y1 = y0 + 1 < h ? y0 + 1 : h - 1;
  const tx = cx - x0;
  const ty = cy - y0;
  const itx = 1 - tx;
  const ity = 1 - ty;
  const w00 = itx * ity;
  const w10 = tx * ity;
  const w01 = itx * ty;
  const w11 = tx * ty;
  const i00 = y0 * w + x0;
  const i10 = y0 * w + x1;
  const i01 = y1 * w + x0;
  const i11 = y1 * w + x1;
  out[0] = rBuf[i00] * w00 + rBuf[i10] * w10 + rBuf[i01] * w01 + rBuf[i11] * w11;
  out[1] = gBuf[i00] * w00 + gBuf[i10] * w10 + gBuf[i01] * w01 + gBuf[i11] * w11;
  out[2] = bBuf[i00] * w00 + bBuf[i10] * w10 + bBuf[i01] * w01 + bBuf[i11] * w11;
}

// ============================================================================
// Continuous Lake Zurich Half-Plane & Extrapolated Road / SBB Rail Corridors
// ============================================================================

function shoreVAtU(u) {
  if (u < 0.28726) {
    return 0.82835 - 0.6216 * (u - 0.28726);
  }
  if (u <= 0.93801) {
    return 0.82835 - 0.8566 * (u - 0.28726);
  }
  return 0.27099 - 0.6065 * (u - 0.93801);
}

// Precomputed extrapolated corridors from Explorer 2 §2 (exact exit coords, widths, outward tangents)
const CORRIDOR_SPECS = [
  // Primary corridors
  { name: 'alte_sw',  u: 0.22375, v: 0.60902, tu: -0.3278, tv:  0.9447, widthM:  6.2, type: 'road',     curve:  0.0022 },
  { name: 'alte_ne',  u: 0.86429, v: 0.17871, tu:  0.4701, tv: -0.8826, widthM:  7.4, type: 'road',     curve: -0.0018 },
  { name: 'sbb_sw',   u: 0.25701, v: 0.69050, tu: -0.8630, tv:  0.5052, widthM:  8.8, type: 'rail',     curve:  0.0009 },
  { name: 'sbb_ne',   u: 0.90104, v: 0.22591, tu:  0.4303, tv: -0.9027, widthM:  9.2, type: 'rail',     curve: -0.0010 },
  { name: 'see_sw',   u: 0.29720, v: 0.77950, tu: -0.8890, tv:  0.4580, widthM:  7.2, type: 'road',     curve:  0.0011 },
  { name: 'see_ne',   u: 0.91315, v: 0.23670, tu:  0.5322, tv: -0.8466, widthM:  8.5, type: 'road',     curve: -0.0012 },
  { name: 'a3_sw',    u: 0.05369, v: 0.41965, tu: -0.8229, tv:  0.5682, widthM: 24.5, type: 'motorway', curve:  0.0007 },
  { name: 'a3_nw',    u: 0.27974, v: 0.18578, tu:  0.6143, tv: -0.7890, widthM: 24.5, type: 'motorway', curve: -0.0008 },
  // Local streets reaching / approaching boundary lip
  { name: 'schooren', u: 0.23188, v: 0.58644, tu: -0.9790, tv: -0.2030, widthM:  5.0, type: 'local',    curve: -0.0028 },
  { name: 'stocken',  u: 0.76502, v: 0.10249, tu:  0.9100, tv: -0.4140, widthM:  5.5, type: 'local',    curve:  0.0020 },
  { name: 'breitloo', u: 0.62320, v: 0.06813, tu:  0.7730, tv: -0.6350, widthM:  5.0, type: 'local',    curve: -0.0024 },
  { name: 'saeumer',  u: 0.08320, v: 0.48970, tu: -0.8500, tv:  0.5200, widthM:  4.6, type: 'local',    curve:  0.0025 },
];

const CORRIDORS = CORRIDOR_SPECS.map((spec) => {
  const x0 = spec.u * WORLD_W_M;
  const y0 = spec.v * WORLD_H_M_ISO;
  let tx = spec.tu * WORLD_W_M;
  let ty = spec.tv * WORLD_H_M_ISO;
  const tLen = Math.hypot(tx, ty) || 1;
  tx /= tLen;
  ty /= tLen;

  // Build 8-segment polyline: start 6m inside lip -> extend 180m outward with gentle curve after 22m
  const pts = [];
  const stepM = 24;
  const nSteps = 8;
  let px = x0 - tx * 6;
  let py = y0 - ty * 6;
  pts.push({ x: px, y: py, s: -6 });
  let curTx = tx;
  let curTy = ty;
  let sAcc = -6;
  for (let i = 0; i < nSteps; i++) {
    const segLen = i === 0 ? 28 : stepM;
    px += curTx * segLen;
    py += curTy * segLen;
    sAcc += segLen;
    pts.push({ x: px, y: py, s: sAcc });
    if (sAcc > 20) {
      const ang = spec.curve * segLen;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const ntx = curTx * ca - curTy * sa;
      const nty = curTx * sa + curTy * ca;
      curTx = ntx;
      curTy = nty;
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const pad = spec.widthM * 0.5 + 10;
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].x - pad < minX) minX = pts[i].x - pad;
    if (pts[i].x + pad > maxX) maxX = pts[i].x + pad;
    if (pts[i].y - pad < minY) minY = pts[i].y - pad;
    if (pts[i].y + pad > maxY) maxY = pts[i].y + pad;
  }

  return {
    type: spec.type,
    halfW: spec.widthM * 0.5,
    pts,
    minX,
    maxX,
    minY,
    maxY,
  };
});

function queryCorridors(wxM, wyM, activeCorridors, out) {
  out.hit = false;
  out.minDist = 1e9;
  out.type = null;
  out.halfW = 0;
  out.alongS = 0;
  out.signedLat = 0;

  for (let c = 0; c < activeCorridors.length; c++) {
    const cor = activeCorridors[c];
    if (wxM < cor.minX || wxM > cor.maxX || wyM < cor.minY || wyM > cor.maxY) continue;
    const pts = cor.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const abLenSq = abx * abx + aby * aby;
      let t = ((wxM - a.x) * abx + (wyM - a.y) * aby) / abLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const px = a.x + abx * t;
      const py = a.y + aby * t;
      const dx = wxM - px;
      const dy = wyM - py;
      const dist = Math.hypot(dx, dy);
      if (dist < out.minDist) {
        out.minDist = dist;
        if (dist <= cor.halfW + 1.2) {
          const abLen = Math.sqrt(abLenSq) || 1;
          out.hit = true;
          out.type = cor.type;
          out.halfW = cor.halfW;
          out.alongS = a.s + t * (b.s - a.s);
          out.signedLat = (dx * (-aby) + dy * abx) / abLen;
        }
      }
    }
  }
}

// ============================================================================
// Exact seasons.js-Synced Palette Builder (Day / Sunset / Night x 4 Seasons x Snow x Weather)
// ============================================================================

function buildModeWeatherPalette(mode, wNorm) {
  const m = mode;
  const s = wNorm.season;
  const snow = wNorm.snowCover;
  const cond = wNorm.condition;
  const isFog = cond === 'fog';

  // Exact M2 atmospheric haze & land darkening table (Explorer 2 §5.2)
  let hazeR = 152, hazeG = 182, hazeB = 206, hazeMax = 0.28;
  let lakeSurfR = 46, lakeSurfG = 79, lakeSurfB = 114;
  let lakeDeepR = 28, lakeDeepG = 66, lakeDeepB = 96;
  let goldR = 96, goldG = 114, goldB = 128;

  if (m === 'sunset') {
    hazeR = 108; hazeG = 72; hazeB = 92; hazeMax = 0.32;
    lakeSurfR = 35; lakeSurfG = 60; lakeSurfB = 82;
    lakeDeepR = 54; lakeDeepG = 46; lakeDeepB = 74;
    goldR = 92; goldG = 62; goldB = 78;
  } else if (m === 'night') {
    hazeR = 14; hazeG = 21; hazeB = 38; hazeMax = 0.36;
    lakeSurfR = 19; lakeSurfG = 36; lakeSurfB = 64;
    lakeDeepR = 10; lakeDeepG = 18; lakeDeepB = 34;
    goldR = 18; goldG = 24; goldB = 40;
  }

  if (cond === 'cloudy') {
    hazeMax += 0.10;
    if (m === 'day') { hazeR = 144; hazeG = 158; hazeB = 174; }
    else if (m === 'sunset') { hazeR = 96; hazeG = 74; hazeB = 92; }
    else { hazeR = 18; hazeG = 25; hazeB = 42; }
  } else if (cond === 'rain') {
    hazeMax += 0.14;
    if (m === 'day') { hazeR = 114; hazeG = 134; hazeB = 154; }
    else if (m === 'sunset') { hazeR = 78; hazeG = 64; hazeB = 84; }
    else { hazeR = 14; hazeG = 22; hazeB = 38; }
  } else if (cond === 'snow') {
    hazeMax += 0.16;
    if (m === 'day') { hazeR = 198; hazeG = 212; hazeB = 226; }
    else if (m === 'sunset') { hazeR = 152; hazeG = 126; hazeB = 144; }
    else { hazeR = 44; hazeG = 58; hazeB = 82; }
  } else if (isFog) {
    if (m === 'day') { hazeR = 204; hazeG = 214; hazeB = 222; hazeMax = 0.72; }
    else if (m === 'sunset') { hazeR = 164; hazeG = 138; hazeB = 152; hazeMax = 0.68; }
    else { hazeR = 46; hazeG = 58; hazeB = 78; hazeMax = 0.64; }
  }

  const landDarken = cond === 'rain' ? 0.89
    : (cond === 'cloudy' ? 0.94 : (isFog ? 0.96 : 1.0));

  const shimmerAtten = cond === 'sunny' ? 1.0
    : (cond === 'cloudy' ? 0.28 : (cond === 'snow' ? 0.14 : (cond === 'rain' ? 0.08 : 0.10)));

  // Mode multipliers from seasons.js:747-753
  const mR = m === 'sunset' ? 0.98 : (m === 'night' ? 0.56 : 1.0);
  const mG = m === 'sunset' ? 0.86 : (m === 'night' ? 0.66 : 1.0);
  const mB = m === 'sunset' ? 0.88 : (m === 'night' ? 0.82 : 1.0);

  // Base surface RGBs synced with seasons.js
  let grass, tree, roofTerra, roofFlat, road, ballast;
  if (m === 'day') {
    grass = s === 'spring' ? [80, 142, 55]
      : (s === 'autumn' ? [108, 120, 51] : (s === 'winter' ? [106, 98, 78] : [71, 132, 60]));
    tree = s === 'spring' ? [79, 140, 60]
      : (s === 'autumn' ? [136, 91, 24] : (s === 'winter' ? [92, 82, 74] : [80, 133, 67]));
    roofTerra = [150, 120, 99];
    roofFlat = [121, 127, 134];
    road = [106, 113, 122];
    ballast = [106, 118, 128];
  } else if (m === 'sunset') {
    grass = s === 'spring' ? [68, 93, 40]
      : (s === 'autumn' ? [87, 81, 38] : (s === 'winter' ? [86, 70, 54] : [64, 83, 42]));
    tree = s === 'spring' ? [86, 112, 51]
      : (s === 'autumn' ? [133, 80, 25] : (s === 'winter' ? [84, 70, 60] : [90, 102, 55]));
    roofTerra = [153, 101, 69];
    roofFlat = [128, 110, 102];
    road = [120, 96, 80];
    ballast = [112, 92, 78];
  } else {
    grass = s === 'spring' ? [37, 60, 46]
      : (s === 'autumn' ? [47, 54, 43] : (s === 'winter' ? [44, 45, 50] : [32, 45, 49]));
    tree = s === 'spring' ? [33, 57, 47]
      : (s === 'autumn' ? [55, 45, 29] : (s === 'winter' ? [40, 42, 49] : [31, 45, 52]));
    roofTerra = [48, 48, 61];
    roofFlat = [44, 57, 81];
    road = [43, 50, 70];
    ballast = [38, 46, 64];
  }

  // Snow target palettes matching seasons.js (alpine grass, plowed roads, warm-ivory roofs, dusted crowns)
  const snowGrass = m === 'day' ? [216, 224, 232] : (m === 'sunset' ? [208, 190, 202] : [120, 146, 188]);
  const snowTree  = m === 'day' ? [188, 202, 204] : (m === 'sunset' ? [184, 172, 174] : [100, 124, 158]);
  const snowTerra = m === 'day' ? [218, 212, 204] : (m === 'sunset' ? [216, 182, 176] : [115, 132, 158]);
  const snowFlat  = m === 'day' ? [214, 212, 208] : (m === 'sunset' ? [212, 184, 182] : [115, 134, 164]);
  const snowRoad  = m === 'day' ? [174, 182, 192] : (m === 'sunset' ? [180, 162, 172] : [98, 120, 156]);

  // Autumn 4-hue deciduous + evergreen palette (scaled by modeMul)
  const autumnTrees = [
    [214 * mR, 164 * mG, 18 * mB],
    [198 * mR, 112 * mG, 14 * mB],
    [168 * mR,  78 * mG, 16 * mB],
    [172 * mR,  38 * mG, 28 * mB],
    [ 47 * mR, 107 * mG, 62 * mB], // evergreen
  ];
  // Spring cherry blossom sakura
  const sakuraTree = [242 * mR, 198 * mG, 224 * mB];
  const evergreenTree = [44 * mR, 76 * mG, 56 * mB];

  // Blend snow cover into base surfaces (partial vs full snow)
  const fullSnow = snow > 0.50;
  const partialSnow = snow > 0.02 && snow <= 0.50;
  const snowBlendRoad = fullSnow ? 0.28 : (partialSnow ? snow * 0.35 : 0);
  const snowBlendRoof = fullSnow ? 0.66 : (partialSnow ? snow * 0.80 : 0);

  return {
    mode: m,
    season: s,
    condition: cond,
    isFog,
    snow,
    fullSnow,
    partialSnow,
    snowBlendRoad: Math.min(0.36, snowBlendRoad),
    snowBlendRoof: Math.min(0.72, snowBlendRoof),
    landDarken,
    shimmerAtten,
    hazeR, hazeG, hazeB, hazeMax,
    lakeSurfR, lakeSurfG, lakeSurfB,
    lakeDeepR, lakeDeepG, lakeDeepB,
    goldR, goldG, goldB,
    grass, tree, roofTerra, roofFlat, road, ballast,
    snowGrass, snowTree, snowTerra, snowFlat, snowRoad,
    autumnTrees, sakuraTree, evergreenTree,
    mR, mG, mB,
  };
}

// ============================================================================
// Unified Deterministic World Continuation Synthesizer (0m -> 180m+)
// ============================================================================

const _corQuery = { hit: false, minDist: 1e9, type: null, halfW: 0, alongS: 0, signedLat: 0 };

function synthContinuationPixel(u, v, distM, pal, activeCorridors, detailed, outRgb) {
  const wxM = u * WORLD_W_M;
  const wyM = v * WORLD_H_M_ISO;

  // 1. Continuous Lake Zurich half-plane (SW, SE, NE)
  const sv = shoreVAtU(u);
  const shoreDeltaM = (v - sv) * WORLD_H_M_ISO;
  if (shoreDeltaM > 0) {
    // Narrow 3.5m shoreline embankment transition along extended SW/NE shores
    if (shoreDeltaM < 3.5 && (u < 0.28726 || u > 0.93801)) {
      const bankT = shoreDeltaM / 3.5;
      const bankR = pal.road[0] * 0.85 + pal.grass[0] * 0.15;
      const bankG = pal.road[1] * 0.85 + pal.grass[1] * 0.15;
      const bankB = pal.road[2] * 0.85 + pal.grass[2] * 0.15;
      outRgb[0] = bankR + (pal.lakeSurfR - bankR) * bankT;
      outRgb[1] = bankG + (pal.lakeSurfG - bankG) * bankT;
      outRgb[2] = bankB + (pal.lakeSurfB - bankB) * bankT;
      return true;
    }

    const depthT = smoothstep(distM / 320) * 0.42;
    let r = pal.lakeSurfR + (pal.lakeDeepR - pal.lakeSurfR) * depthT;
    let g = pal.lakeSurfG + (pal.lakeDeepG - pal.lakeSurfG) * depthT;
    let b = pal.lakeSurfB + (pal.lakeDeepB - pal.lakeSurfB) * depthT;

    // Subtle crisp horizontal water ripples attenuated by weather
    const wave = Math.sin(wyM * 0.42 + Math.sin(wxM * 0.045) * 2.4) * 0.65
      + Math.sin(wyM * 0.88 - wxM * 0.03) * 0.35;
    const sh = wave * pal.shimmerAtten;
    if (pal.mode === 'sunset') {
      r += sh * 6.5 + 2.5 * pal.shimmerAtten;
      g += sh * 4.0 + 1.0 * pal.shimmerAtten;
      b += sh * 2.0;
    } else if (pal.mode === 'night') {
      r += sh * 2.2;
      g += sh * 2.8;
      b += sh * 4.2;
    } else {
      r += sh * 3.8;
      g += sh * 4.8;
      b += sh * 5.8;
    }

    // Far SE Goldkueste opposite shore silhouette (> 460m)
    if (distM > 460) {
      const ridgeWave = Math.sin(wxM * 0.0045) * 55 + Math.cos(wxM * 0.0095) * 28;
      const shoreT = smoothstep((distM - 460 + ridgeWave) / 420) * 0.54;
      r += (pal.goldR - r) * shoreT;
      g += (pal.goldG - g) * shoreT;
      b += (pal.goldB - b) * shoreT;

      if (pal.mode === 'night' && distM > 520 && distM < 920) {
        const lightPeak = Math.sin(wxM * 0.035 + 0.5) * Math.cos(wxM * 0.018 - wyM * 0.007);
        if (lightPeak > 0.72) {
          const dab = (lightPeak - 0.72) * 1.15 * (pal.isFog ? 0.25 : 1.0);
          r += 225 * dab;
          g += 155 * dab;
          b += 70 * dab;
        }
      }
    }

    outRgb[0] = r;
    outRgb[1] = g;
    outRgb[2] = b;
    return true;
  }

  // 2. Land continuation: check extrapolated roads & SBB dual-track railway first
  if (activeCorridors.length > 0) {
    queryCorridors(wxM, wyM, activeCorridors, _corQuery);
  } else {
    _corQuery.hit = false;
    _corQuery.minDist = 1e9;
  }

  if (_corQuery.hit) {
    const absLat = Math.abs(_corQuery.signedLat);
    const hw = _corQuery.halfW;
    const isEdge = absLat > hw - 0.85;
    let r, g, b;

    if (_corQuery.type === 'rail') {
      // SBB dual-track railway: ballast bed + twin steel rails + wooden ties
      r = pal.ballast[0] * 1.14;
      g = pal.ballast[1] * 1.14;
      b = pal.ballast[2] * 1.14;
      const grain = (hash2i(Math.floor(wxM * 1.6), Math.floor(wyM * 1.6), 91) - 0.5) * 14;
      r += grain;
      g += grain;
      b += grain;
      if (detailed && absLat < hw - 0.8) {
        // Two track centers at +/- 2.0m, rail gauge +/- 0.72m
        const trackLat = Math.abs(absLat - 2.0);
        if (Math.abs(trackLat - 0.72) < 0.24) {
          // Bright steel rail glint
          r = r * 0.55 + 95 * pal.mR;
          g = g * 0.55 + 98 * pal.mG;
          b = b * 0.55 + 104 * pal.mB;
        } else if (trackLat < 1.15 && ((Math.floor(_corQuery.alongS * 1.35) & 1) === 0)) {
          // Dark wooden/concrete ties
          r *= 0.76;
          g *= 0.74;
          b *= 0.72;
        }
      }
      if (pal.snowBlendRoad > 0) {
        const st = pal.snowBlendRoad * 0.75;
        r += (pal.snowRoad[0] - r) * st;
        g += (pal.snowRoad[1] - g) * st;
        b += (pal.snowRoad[2] - b) * st;
      }
    } else if (_corQuery.type === 'motorway' && absLat < 2.2) {
      // A3 green center median
      r = pal.grass[0] * 0.92;
      g = pal.grass[1] * 0.92;
      b = pal.grass[2] * 0.92;
      if (pal.snow > 0.02) {
        const st = pal.fullSnow ? 0.90 : pal.snow * 1.2;
        r += (pal.snowGrass[0] - r) * st;
        g += (pal.snowGrass[1] - g) * st;
        b += (pal.snowGrass[2] - b) * st;
      }
    } else {
      // Asphalt road (Alte Landstrasse, Seestrasse, A3 carriageways, local streets)
      r = pal.road[0];
      g = pal.road[1];
      b = pal.road[2];
      const tex = (hash2i(Math.floor(wxM * 1.2), Math.floor(wyM * 1.2), 37) - 0.5) * 9;
      r += tex;
      g += tex;
      b += tex;
      if (isEdge) {
        // Subtle sidewalk / curb edge
        r *= 1.08;
        g *= 1.08;
        b *= 1.08;
      } else if (detailed && _corQuery.type !== 'local') {
        // Dashed lane markings
        const markLat = _corQuery.type === 'motorway' ? Math.abs(absLat - 6.8) : absLat;
        if (markLat < 0.24 && (Math.floor(_corQuery.alongS * 0.16) & 1) === 0) {
          const mk = pal.mode === 'night' ? 0.35 : 0.65;
          r += (220 * pal.mR - r) * mk;
          g += (220 * pal.mG - g) * mk;
          b += (216 * pal.mB - b) * mk;
        }
      }
      if (pal.snowBlendRoad > 0) {
        r += (pal.snowRoad[0] - r) * pal.snowBlendRoad;
        g += (pal.snowRoad[1] - g) * pal.snowBlendRoad;
        b += (pal.snowRoad[2] - b) * pal.snowBlendRoad;
      }
    }

    // Subtle warm night streetlamp pools along continuing roads
    if (pal.mode === 'night' && _corQuery.type !== 'rail' && distM < 80) {
      const lampPhase = ((_corQuery.alongS % 28) + 28) % 28 - 14;
      const lampDist = Math.hypot(lampPhase, absLat - hw * 0.65);
      if (lampDist < 7.5) {
        const glow = (1 - lampDist / 7.5) * (1 - lampDist / 7.5) * 0.42 * (pal.isFog ? 0.45 : 1.0);
        r += (255 - r) * glow;
        g += (204 - g) * glow;
        b += (118 - b) * glow;
      }
    }

    outRgb[0] = r * pal.landDarken;
    outRgb[1] = g * pal.landDarken;
    outRgb[2] = b * pal.landDarken;
    return false;
  }

  // 3. Base meadows & organic rolling fields (aligned to Swiss isometric East/North meters)
  const eastM = u * U_TO_E + v * V_TO_E;
  const northM = u * U_TO_N + v * V_TO_N;

  const nCoarse = valueNoise2(eastM * 0.018, northM * 0.018, 11);
  const nMed = valueNoise2(eastM * 0.065, northM * 0.065, 23);
  const nFine = detailed ? hash2i(Math.floor(wxM * 1.4), Math.floor(wyM * 1.4), 53) : 0.5;

  const shade = 0.86 + nCoarse * 0.22 + (nMed - 0.5) * 0.14 + (nFine - 0.5) * 0.07;
  let r = pal.grass[0] * shade;
  let g = pal.grass[1] * shade;
  let b = pal.grass[2] * shade;

  // Snow coverage on meadows (partial frost vs textured lakeside snow)
  if (pal.fullSnow) {
    const sn = 0.58 + nMed * 0.16;
    const sShade = 0.92 + nCoarse * 0.08 + (nFine - 0.5) * 0.04;
    r += (pal.snowGrass[0] * sShade - r) * sn;
    g += (pal.snowGrass[1] * sShade - g) * sn;
    b += (pal.snowGrass[2] * sShade - b) * sn;
  } else if (pal.partialSnow) {
    // Subtle organic frost patches matching seasons.js Stage 2
    const drift = nCoarse * 0.65 + nMed * 0.35;
    const thresh = 1.0 - pal.snow * 1.35;
    if (drift > thresh) {
      const sn = smoothstep((drift - thresh) / 0.24) * 0.42;
      r += (pal.snowGrass[0] - r) * sn;
      g += (pal.snowGrass[1] - g) * sn;
      b += (pal.snowGrass[2] - b) * sn;
    }
  }

  // 4. Suburban rooftops & gardens (SW Rueschlikon, NE Wollishofen, sparse NW Zimmerberg)
  // Keep clear of corridors, shoreline, and the immediate 0..3.5m lip edge
  const isSuburbanZone = (u < 0.36 && v > 0.32) || (u > 0.72 && v < 0.36) || (v < 0.26 && u > 0.22 && u < 0.78);
  const clearOfRoad = _corQuery.minDist > (_corQuery.halfW + 4.5);
  const clearOfShore = (-shoreDeltaM) > 9.0;

  let onRoof = false;
  if (detailed && isSuburbanZone && clearOfRoad && clearOfShore && distM > 3.5) {
    const cellM = 23.0;
    const cx = Math.floor(eastM / cellM);
    const cy = Math.floor(northM / cellM);
    const occProb = hash2i(cx, cy, 101);
    const density = (u < 0.34 && v > 0.42) || (u > 0.78 && v < 0.32) ? 0.52 : 0.30;

    if (occProb < density) {
      const lx = eastM - cx * cellM;
      const ly = northM - cy * cellM;
      const bx0 = 3.5 + hash2i(cx, cy, 107) * 5.0;
      const by0 = 3.5 + hash2i(cx, cy, 113) * 5.0;
      const bw = 7.5 + hash2i(cx, cy, 127) * 5.5;
      const bh = 6.5 + hash2i(cx, cy, 131) * 4.5;

      // Drop shadow on SE side of house
      if (lx >= bx0 + 1.4 && lx <= bx0 + bw + 2.0 && ly >= by0 + 1.4 && ly <= by0 + bh + 2.0
        && !(lx >= bx0 && lx <= bx0 + bw && ly >= by0 && ly <= by0 + bh)) {
        r *= 0.74;
        g *= 0.75;
        b *= 0.78;
      } else if (lx >= bx0 && lx <= bx0 + bw && ly >= by0 && ly <= by0 + bh) {
        onRoof = true;
        const isFlat = hash2i(cx, cy, 139) < 0.30;
        const baseRoof = isFlat ? pal.roofFlat : pal.roofTerra;
        const relY = (ly - by0) / bh;
        const relX = (lx - bx0) / bw;
        let roofShade = 1.0;
        if (!isFlat) {
          // Two-slope pitched Swiss gable roof (NW sunlit, SE shaded)
          const ridge = Math.abs(relY - 0.5);
          roofShade = relY < 0.5 ? (1.08 - ridge * 0.14) : (0.82 + ridge * 0.08);
          if (ridge < 0.08) roofShade = 1.14;
        } else {
          // Flat modern roof with subtle parapet rim
          const onRim = relX < 0.09 || relX > 0.91 || relY < 0.09 || relY > 0.91;
          roofShade = onRim ? 0.88 : 1.03;
        }
        r = baseRoof[0] * roofShade;
        g = baseRoof[1] * roofShade;
        b = baseRoof[2] * roofShade;

        // Warm-ivory roof snow cover matching seasons.js
        if (pal.snowBlendRoof > 0) {
          const snRoof = isFlat ? pal.snowFlat : pal.snowTerra;
          r += (snRoof[0] * (0.94 + (roofShade - 1) * 0.4) - r) * pal.snowBlendRoof;
          g += (snRoof[1] * (0.94 + (roofShade - 1) * 0.4) - g) * pal.snowBlendRoof;
          b += (snRoof[2] * (0.94 + (roofShade - 1) * 0.4) - b) * pal.snowBlendRoof;
        }

        // Tiny warm lit window glint on SE facade edge in night mode
        if (pal.mode === 'night' && relY > 0.80 && relX > 0.22 && relX < 0.78 && hash2i(cx, cy, 149) > 0.35) {
          if (((Math.floor(relX * 6) & 1) === 0)) {
            r = 215;
            g = 170;
            b = 88;
          }
        }
      }
    }
  }

  // 5. Clustered pixel-art tree canopies & hedgerows (avoiding roads, roofs, water)
  if (!onRoof && _corQuery.minDist > (_corQuery.halfW + 2.2) && (-shoreDeltaM) > 3.2) {
    const tCell = 9.0;
    const tx = Math.floor(eastM / tCell);
    const ty = Math.floor(northM / tCell);
    // Forest cluster bias: denser on NW Zimmerberg hills & wooded pockets
    const forestBias = (v < 0.32 && u < 0.45) ? 0.62 : 0.40;
    const treeChance = hash2i(tx, ty, 211);
    if (treeChance < forestBias * (0.55 + nCoarse * 0.85)) {
      const cx = (tx + 0.22 + hash2i(tx, ty, 223) * 0.56) * tCell;
      const cy = (ty + 0.22 + hash2i(tx, ty, 227) * 0.56) * tCell;
      const rad = 2.6 + hash2i(tx, ty, 229) * 2.1;
      const ddx = eastM - cx;
      const ddy = northM - cy;
      const dSq = ddx * ddx + ddy * ddy;
      if (dSq < rad * rad) {
        const dNorm = Math.sqrt(dSq) / rad;
        // Directional crown lighting (sunlit NW top-left, shaded SE bottom-right)
        const crownLit = 1.06 - (ddx + ddy) / (rad * 2.6) - dNorm * 0.16;
        const species = hash2i(tx, ty, 233);
        let tr, tg, tb;

        if (pal.season === 'spring' && species < 0.15) {
          tr = pal.sakuraTree[0]; tg = pal.sakuraTree[1]; tb = pal.sakuraTree[2];
        } else if (pal.season === 'autumn') {
          const idx = species < 0.18 ? 4 : Math.min(3, Math.floor((species - 0.18) / 0.205));
          const col = pal.autumnTrees[idx];
          tr = col[0]; tg = col[1]; tb = col[2];
        } else if (species < 0.22) {
          tr = pal.evergreenTree[0]; tg = pal.evergreenTree[1]; tb = pal.evergreenTree[2];
        } else {
          tr = pal.tree[0]; tg = pal.tree[1]; tb = pal.tree[2];
        }

        r = tr * crownLit;
        g = tg * crownLit;
        b = tb * crownLit;

        // Frosted / snow-capped tree crowns
        if (pal.snow > 0.02) {
          const cap = pal.fullSnow ? 0.78 : pal.snow * 1.15;
          const capWeight = cap * Math.max(0.25, 1.0 - dNorm * 0.65);
          r += (pal.snowTree[0] - r) * capWeight;
          g += (pal.snowTree[1] - g) * capWeight;
          b += (pal.snowTree[2] - b) * capWeight;
        }
      } else if (detailed && ddx > 0 && ddy > 0 && dSq < (rad * 1.28) * (rad * 1.28)) {
        // Subtle SE canopy cast shadow on grass
        r *= 0.80;
        g *= 0.81;
        b *= 0.83;
      }
    }
  }

  outRgb[0] = r * pal.landDarken;
  outRgb[1] = g * pal.landDarken;
  outRgb[2] = b * pal.landDarken;
  return false;
}

// ============================================================================
// Main Renderer Factory
// ============================================================================

export function createSurroundingsRenderer(opts = {}) {
  let maskReady = false;
  let sdfDm = null;     // Int16Array(SDF_W * SDF_H), signed decimeters (<0 inside, >0 outside)
  let safeAABB = null;

  // Tier 1 farCanvas cache (at most 1 canvas per lighting mode)
  const cache = Object.create(null);
  const sourceImages = Object.create(null);
  const activeWeatherKeyByMode = Object.create(null);

  // Tier 2 fitCollarCanvas (1 active mode+weatherKey)
  // Bounded LRU caches (16 slots) for Tier 1 farCanvas and Tier 2A fitCollarCanvas
  const FAR_LRU_MAX = 16;
  const FIT_LRU_MAX = 16;
  const farLru = new Map();
  const fitCollarLru = new Map();
  let fitCollarCanvas = null;
  let fitCollarKey = '';
  let farBufScratch = null;
  let fitBufScratch = null;

  // Tier 2 lazy spatial collar chunk LRU (max 36 active canvas chunks; empty keys tracked separately)
  const collarCache = new Map();
  const emptyChunkKeys = new Set();
  const chunkCanvasPool = [];
  let collarCacheKey = '';

  function acquireChunkCanvas() {
    if (chunkCanvasPool.length > 0) return chunkCanvasPool.pop();
    return makeCanvas(CHUNK_SIZE, CHUNK_SIZE);
  }

  function releaseChunkCanvas(canvas) {
    if (canvas && chunkCanvasPool.length < MAX_COLLAR_CHUNKS) {
      chunkCanvasPool.push(canvas);
    }
  }

  // Reusable scratch buffers for 320x320 chunk synthesis & 4-level blur pyramid (zero per-chunk GC)
  let chunkScratch = null;

  // Telemetry
  let lastSkipped = false;
  let lastDrawMs = 0;
  let lastBuildMs = 0;
  let activeLod = 'skipped';
  let lastVisibleChunks = 0;
  let lastBuiltChunks = 0;
  let lastPendingChunks = 0;

  let farScratchCanvas = null;
  let farScratchCtx = null;

  function ensureFarScratch() {
    if (!farScratchCanvas) {
      farScratchCanvas = makeCanvas(FAR_BUF_W, FAR_BUF_H);
      if (farScratchCanvas) {
        farScratchCtx = farScratchCanvas.getContext('2d', { willReadFrequently: true });
      }
    }
    if (!farBufScratch && farScratchCtx) {
      const total = FAR_BUF_W * FAR_BUF_H;
      farBufScratch = {
        rBuf: new Float32Array(total),
        gBuf: new Float32Array(total),
        bBuf: new Float32Array(total),
        tmpR: new Float32Array(total),
        tmpG: new Float32Array(total),
        tmpB: new Float32Array(total),
        distArr: new Float32Array(total),
        outImgData: farScratchCtx.createImageData(FAR_BUF_W, FAR_BUF_H),
      };
    }
    return !!(farScratchCanvas && farScratchCtx && farBufScratch);
  }

  function ensureFitScratch(ctx) {
    if (!fitBufScratch) {
      const total = FIT_W * FIT_H;
      const w2 = FIT_W >> 1;
      const h2 = FIT_H >> 1;
      const w3 = w2 >> 1;
      const h3 = h2 >> 1;
      fitBufScratch = {
        distArr: new Float32Array(total),
        lakeArr: new Uint8Array(total),
        l0R: new Float32Array(total),
        l0G: new Float32Array(total),
        l0B: new Float32Array(total),
        l1R: new Float32Array(total),
        l1G: new Float32Array(total),
        l1B: new Float32Array(total),
        tmpR: new Float32Array(total),
        tmpG: new Float32Array(total),
        tmpB: new Float32Array(total),
        l2R: new Float32Array(w2 * h2),
        l2G: new Float32Array(w2 * h2),
        l2B: new Float32Array(w2 * h2),
        l3R: new Float32Array(w3 * h3),
        l3G: new Float32Array(w3 * h3),
        l3B: new Float32Array(w3 * h3),
        outImgData: ctx ? ctx.createImageData(FIT_W, FIT_H) : null,
      };
    } else if (!fitBufScratch.outImgData && ctx) {
      fitBufScratch.outImgData = ctx.createImageData(FIT_W, FIT_H);
    }
    return fitBufScratch;
  }

  function ensureChunkScratch() {
    if (chunkScratch) return chunkScratch;
    const s0 = SCRATCH_SIZE;      // 320
    const s2 = s0 >> 1;           // 160
    const s3 = s0 >> 2;           // 80
    const s4 = s0 >> 3;           // 40
    const cCanvas = makeCanvas(CHUNK_SIZE, CHUNK_SIZE);
    const cCtx = cCanvas ? cCanvas.getContext('2d') : null;
    chunkScratch = {
      s0, s2, s3, s4,
      distM: new Float32Array(s0 * s0),
      isLake: new Uint8Array(s0 * s0),
      l0R: new Float32Array(s0 * s0),
      l0G: new Float32Array(s0 * s0),
      l0B: new Float32Array(s0 * s0),
      l1R: new Float32Array(s0 * s0),
      l1G: new Float32Array(s0 * s0),
      l1B: new Float32Array(s0 * s0),
      tmpR: new Float32Array(s0 * s0),
      tmpG: new Float32Array(s0 * s0),
      tmpB: new Float32Array(s0 * s0),
      l2R: new Float32Array(s2 * s2),
      l2G: new Float32Array(s2 * s2),
      l2B: new Float32Array(s2 * s2),
      l3R: new Float32Array(s3 * s3),
      l3G: new Float32Array(s3 * s3),
      l3B: new Float32Array(s3 * s3),
      l4R: new Float32Array(s4 * s4),
      l4G: new Float32Array(s4 * s4),
      l4B: new Float32Array(s4 * s4),
      outImgData: cCtx ? cCtx.createImageData(CHUNK_SIZE, CHUNK_SIZE) : null,
    };
    return chunkScratch;
  }

  // Bilinearly sample exact signed distance in meters from 1748x768 SDF
  function sampleSdfM(u, v) {
    if (!sdfDm) return 100;
    let cu = u;
    let cv = v;
    let extraM = 0;
    if (u < 0 || u > 1 || v < 0 || v > 1) {
      cu = u < 0 ? 0 : (u > 1 ? 1 : u);
      cv = v < 0 ? 0 : (v > 1 ? 1 : v);
      extraM = Math.hypot((u - cu) * WORLD_W_M, (v - cv) * WORLD_H_M_ISO);
    }
    const fx = cu * SDF_W - 0.5;
    const fy = cv * SDF_H - 0.5;
    const x0 = fx < 0 ? 0 : (fx >= SDF_W - 1 ? SDF_W - 2 : fx | 0);
    const y0 = fy < 0 ? 0 : (fy >= SDF_H - 1 ? SDF_H - 2 : fy | 0);
    const tx = Math.max(0, Math.min(1, fx - x0));
    const ty = Math.max(0, Math.min(1, fy - y0));
    const i00 = y0 * SDF_W + x0;
    const i10 = i00 + 1;
    const i01 = i00 + SDF_W;
    const i11 = i01 + 1;
    const d0 = sdfDm[i00] + (sdfDm[i10] - sdfDm[i00]) * tx;
    const d1 = sdfDm[i01] + (sdfDm[i11] - sdfDm[i01]) * tx;
    return (d0 + (d1 - d0) * ty) * 0.1 + extraM;
  }

  function lipAlphaByte(dM, isLake = false) {
    if (isLake) {
      // Soft ~5m feather over flat Lake Zurich water (meniscus cutaway is already trimmed cleanly)
      if (dM <= -2.0) return 0;
      if (dM >= 3.0) return 255;
      return Math.round(255 * smoothstep((dM + 2.0) / 5.0));
    }
    if (dM <= -0.8) return 0;
    if (dM >= 0.4) return 255;
    return Math.round(255 * smoothstep((dM + 0.8) / 1.2));
  }

  function computeMistT(dM, isLake, pal) {
    if (pal.isFog) {
      return Math.min(0.84, (0.22 + 0.78 * smoothstep(dM / 220)) * pal.hazeMax * (isLake ? 1.08 : 1.0));
    }
    return smoothstep(dM / 380) * pal.hazeMax;
  }

  function clearTier2Caches() {
    for (const v of collarCache.values()) {
      if (v && v.canvas) releaseChunkCanvas(v.canvas);
    }
    collarCache.clear();
    emptyChunkKeys.clear();
    collarCacheKey = '';
    fitCollarLru.clear();
    fitCollarCanvas = null;
    fitCollarKey = '';
    farLru.clear();
    for (const k of Object.keys(cache)) delete cache[k];
    for (const k of Object.keys(activeWeatherKeyByMode)) delete activeWeatherKeyByMode[k];
  }

  // ==========================================================================
  // High-Res (1748x768) Top-Lip Surface Mask + Exact 2-Pass Euclidean SDF
  // ==========================================================================

  function initSurfaceMask(dayOverviewImg, depthMgr = null, _animData = null, sharedHalfDay = null) {
    if (!sharedHalfDay && !isImageReady(dayOverviewImg)) return false;

    let rgba = null;
    if (sharedHalfDay && sharedHalfDay.data && sharedHalfDay.w === SDF_W * 2 && sharedHalfDay.h === SDF_H * 2) {
      // 2x2 box downsample from shared 3496x1536 buffer -> 1748x768 (zero GPU->CPU readback)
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

    // Optional depthMgr.occMask (1 = 3D building/tree occluder, 0 = ground/cliff)
    const masks = (depthMgr && typeof depthMgr.getMasks === 'function') ? depthMgr.getMasks() : null;
    const occMask = masks && masks.occMask ? masks.occMask : null;
    const occW = masks && masks.occW ? masks.occW : 0;
    const occH = masks && masks.occH ? masks.occH : 0;
    const hasOcc = !!(occMask && occW > 0 && occH > 0);

    function isOccAt(x, y) {
      if (!hasOcc) return false;
      // Sample upper-center so occMask never dilates downward into strata below building foundations
      const ox0 = Math.min(occW - 1, Math.floor(((x + 0.25) / SDF_W) * occW));
      const oy0 = Math.min(occH - 1, Math.floor(((y + 0.15) / SDF_H) * occH));
      const ox1 = Math.min(occW - 1, Math.floor(((x + 0.75) / SDF_W) * occW));
      const oy1 = Math.min(occH - 1, Math.floor(((y + 0.35) / SDF_H) * occH));
      return occMask[oy0 * occW + ox0] === 1
        || occMask[oy0 * occW + ox1] === 1
        || occMask[oy1 * occW + ox0] === 1
        || occMask[oy1 * occW + ox1] === 1;
    }

    function isCliffColor(r, g, b) {
      const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const isDropShadow = maxC < 68;
      const isShadowedCliff = maxC < 105 && g < r + 18 && b >= g - 4 && (b - r) <= 45;
      // Catch both brown geological strata and bright tan/pebbly top-of-cliff rim (strictly excluding green grass)
      const isSunlitCliff = g <= r + 8 && b <= g + 12 && r <= 215
        && (r - b) >= -12 && (r - b) <= 78 && (g - b) <= 32;
      return isDropShadow || isShadowedCliff || isSunlitCliff;
    }

    const total = SDF_W * SDF_H;
    const fg = new Uint8Array(total);

    // 1. Foreground vs sky-void classification per row (use left edge x=4 for bottom half to avoid cartouche)
    // Exclude baked left-side elevation scale bar (u < 0.022) and top/bottom legend margins
    for (let y = 0; y < SDF_H; y++) {
      const v = (y + 0.5) / SDF_H;
      if (v < 0.032 || v > 0.975) continue;

      const refX = v >= 0.48 ? 4 : (SDF_W - 5);
      const refIdx = (y * SDF_W + refX) * 4;
      const br = rgba[refIdx];
      const bg = rgba[refIdx + 1];
      const bb = rgba[refIdx + 2];

      const rowOff = y * SDF_W;
      for (let x = 0; x < SDF_W; x++) {
        const u = (x + 0.5) / SDF_W;
        if (u < 0.022 || u > 0.992) continue;
        const idx = (rowOff + x) * 4;
        const diff = Math.abs(rgba[idx] - br)
          + Math.abs(rgba[idx + 1] - bg)
          + Math.abs(rgba[idx + 2] - bb);
        if (diff > 20) {
          fg[rowOff + x] = 1;
        }
      }
    }

    // 2. Trim SW geological strata cliff wall (u in [0.022, 0.316]) using occMask hard-stop + cliff predicate
    const rawLipY = new Int16Array(SDF_W);
    const maxOccY = new Int16Array(SDF_W);
    rawLipY.fill(-1);
    maxOccY.fill(-1);

    const maxStrataWalk = Math.round(SDF_H * 0.28);
    for (let x = 0; x < SDF_W; x++) {
      const u = (x + 0.5) / SDF_W;
      if (u < 0.022 || u > 0.316) continue;

      let botY = -1;
      for (let y = SDF_H - 1; y >= 0; y--) {
        if (fg[y * SDF_W + x] === 1) {
          botY = y;
          break;
        }
      }
      if (botY < 0) continue;

      let y = botY;
      let walked = 0;
      let nonCliffRun = 0;
      let hitOcc = false;

      while (y >= 0 && walked < maxStrataWalk) {
        const vRow = (y + 0.5) / SDF_H;
        // Pass through recessed SW cove cutaway & foreground cove bank below Seestrasse cliff (u in [0.278, 0.316], v > 0.812)
        const inSwCove = (u >= 0.278 && vRow > 0.812);

        if (!inSwCove && isOccAt(x, y)) {
          hitOcc = true;
          maxOccY[x] = y;
          break;
        }
        if (inSwCove || fg[y * SDF_W + x] === 0) {
          nonCliffRun = 0;
          y--;
          walked++;
          continue;
        }
        const idx = (y * SDF_W + x) * 4;
        if (isCliffColor(rgba[idx], rgba[idx + 1], rgba[idx + 2])) {
          nonCliffRun = 0;
        } else {
          nonCliffRun++;
          if (nonCliffRun >= 3) break;
        }
        y--;
        walked++;
      }

      // Shift non-occluder terrain lip inward by 1-2 SDF px so zero gravelly strata rim peeks out at 2.5x/4x
      rawLipY[x] = hitOcc ? y : Math.max(0, Math.min(botY, y + nonCliffRun - 2));
    }

    // 7-tap median filter over SW column lip positions (strictly preserving occMask === 1 pixels)
    const medBuf = [];
    for (let x = 0; x < SDF_W; x++) {
      const u = (x + 0.5) / SDF_W;
      if (u < 0.022 || u > 0.316) continue;
      if (rawLipY[x] < 0) continue;

      medBuf.length = 0;
      for (let k = -3; k <= 3; k++) {
        const nx = x + k;
        if (nx >= 0 && nx < SDF_W && rawLipY[nx] >= 0) {
          medBuf.push(rawLipY[nx]);
        }
      }
      medBuf.sort((a, b) => a - b);
      let lipY = medBuf[medBuf.length >> 1];
      if (maxOccY[x] >= 0) {
        if (maxOccY[x] > lipY) lipY = maxOccY[x];
      } else if (rawLipY[x] < lipY) {
        // Never let an adjacent protruding building/tree pull non-occluder terrain lip downward into strata
        lipY = rawLipY[x];
      }
      // Trim everything below lipY (100% of brown/grey/shadowed strata cliff)
      for (let y = lipY + 1; y < SDF_H; y++) {
        fg[y * SDF_W + x] = 0;
      }
    }

    // 2a. Trim concave western/NW geological cliff walls (u in [0.022, 0.220], v in [0.220, 0.650])
    // Covers left-facing & concave south-facing cliff walls blocked from the single botY walk by southern
    // meadow/road lobes or road-edge trees (south of A3, NW pasture corner, and 2-tiered NW notch cliff).
    const wConcX0 = Math.max(1, Math.floor(0.022 * SDF_W));
    const wConcX1 = Math.min(SDF_W - 1, Math.ceil(0.220 * SDF_W));
    const wConcY0 = Math.max(1, Math.floor(0.220 * SDF_H));
    const wConcY1 = Math.min(SDF_H - 2, Math.ceil(0.650 * SDF_H));
    // 2a-i. Horizontal left-to-right scan from every exterior fg 0 -> 1 transition
    for (let y = wConcY0; y <= wConcY1; y++) {
      const rowOff = y * SDF_W;
      let x = wConcX0;
      while (x <= wConcX1) {
        if (fg[rowOff + x - 1] === 0 && fg[rowOff + x] === 1 && !isOccAt(x, y)) {
          const startX = x;
          let trimmedAny = false;
          for (let steps = 0; steps < 28 && x <= wConcX1; steps++, x++) {
            if (isOccAt(x, y)) break;
            if (fg[rowOff + x] === 0) break;
            const idx = (rowOff + x) * 4;
            if (isCliffColor(rgba[idx], rgba[idx + 1], rgba[idx + 2])) {
              fg[rowOff + x] = 0;
              trimmedAny = true;
            } else {
              break;
            }
          }
          // Trim 1 extra non-occluder rim pixel inward so zero gravelly/anti-aliased strata edge peeks out
          if (trimmedAny && x <= wConcX1 && fg[rowOff + x] === 1 && !isOccAt(x, y)) {
            fg[rowOff + x] = 0;
            x++;
          }
          if (x === startX) x++;
        } else {
          x++;
        }
      }
    }
    // 2a-ii. Vertical bottom-up scan from every exterior fg 0 -> 1 transition in the same concave zone
    for (let x = wConcX0; x <= wConcX1; x++) {
      let y = wConcY1;
      while (y >= wConcY0) {
        if (fg[(y + 1) * SDF_W + x] === 0 && fg[y * SDF_W + x] === 1 && !isOccAt(x, y)) {
          const startY = y;
          let trimmedAny = false;
          for (let steps = 0; steps < 24 && y >= wConcY0; steps++, y--) {
            if (isOccAt(x, y)) break;
            if (fg[y * SDF_W + x] === 0) break;
            const idx = (y * SDF_W + x) * 4;
            if (isCliffColor(rgba[idx], rgba[idx + 1], rgba[idx + 2])) {
              fg[y * SDF_W + x] = 0;
              trimmedAny = true;
            } else {
              break;
            }
          }
          if (trimmedAny && y >= wConcY0 && fg[y * SDF_W + x] === 1 && !isOccAt(x, y)) {
            fg[y * SDF_W + x] = 0;
            y--;
          }
          if (y === startY) y--;
        } else {
          y--;
        }
      }
    }

    // 2b. Trim NE shadowed cliff face beside Alte Landstrasse NE exit (u in [0.870, 0.885], v in [0.175, 0.200])
    const neAlteX0 = Math.floor(0.870 * SDF_W);
    const neAlteX1 = Math.min(SDF_W - 1, Math.ceil(0.885 * SDF_W));
    const neAlteY0 = Math.floor(0.175 * SDF_H);
    const neAlteY1 = Math.min(SDF_H - 1, Math.ceil(0.200 * SDF_H));
    for (let y = neAlteY0; y <= neAlteY1; y++) {
      const rowOff = y * SDF_W;
      let rightX = -1;
      for (let x = neAlteX1; x >= neAlteX0; x--) {
        if (fg[rowOff + x] === 1) {
          rightX = x;
          break;
        }
      }
      if (rightX < 0) continue;
      let trimmedAny = false;
      let x = rightX;
      for (let steps = 0; steps < 18 && x >= neAlteX0; steps++, x--) {
        if (isOccAt(x, y)) break;
        if (fg[rowOff + x] === 0) continue;
        const idx = (rowOff + x) * 4;
        if (isCliffColor(rgba[idx], rgba[idx + 1], rgba[idx + 2])) {
          fg[rowOff + x] = 0;
          trimmedAny = true;
        } else {
          break;
        }
      }
      if (trimmedAny && x >= neAlteX0 && !isOccAt(x, y)) {
        fg[rowOff + x] = 0;
      }
    }

    // 2c. Trim NE shoreline brown-striped geological cliff & vertical turquoise Lake Zurich cutaway (u in [0.931, 0.948], v in [0.268, 0.312])
    const neShoreX0 = Math.floor(0.931 * SDF_W);
    const neShoreX1 = Math.min(SDF_W - 1, Math.ceil(0.948 * SDF_W));
    const neShoreY0 = Math.floor(0.268 * SDF_H);
    const neShoreY1 = Math.min(SDF_H - 1, Math.ceil(0.312 * SDF_H));
    for (let x = neShoreX0; x <= neShoreX1; x++) {
      const u = (x + 0.5) / SDF_W;
      const vNeLake = 0.287 + 1.48 * (u - 0.932) + 0.004;
      for (let y = neShoreY0; y <= neShoreY1; y++) {
        const v = (y + 0.5) / SDF_H;
        if (v > vNeLake) break;
        if (isOccAt(x, y)) continue;
        if (u >= 0.9375 || v >= 0.281) {
          fg[y * SDF_W + x] = 0;
        }
      }
    }

    // 3. Trim Lake Zurich vertical cutaway using exact analytical meniscus equations (cleanly inside flat water)
    for (let x = 0; x < SDF_W; x++) {
      const u = (x + 0.5) / SDF_W;
      let maxLakeV = -1;
      if (u >= 0.285 && u <= 0.345) {
        maxLakeV = 0.842 + 1.494 * (u - 0.295);
      } else if (u > 0.345 && u <= 0.992) {
        maxLakeV = 0.9175 - 0.67793 * (u - 0.35);
      }
      if (maxLakeV > 0) {
        const cutY = Math.max(0, Math.min(SDF_H - 1, Math.floor(maxLakeV * SDF_H)));
        for (let y = cutY + 1; y < SDF_H; y++) {
          fg[y * SDF_W + x] = 0;
        }
      }
    }

    // 3b. Keep only the main connected Kilchberg landmass+lake component (eliminates any stray legend/cartouche pixels)
    const keep = new Uint8Array(total);
    const seedX = SDF_W >> 1;
    const seedY = SDF_H >> 1;
    if (fg[seedY * SDF_W + seedX] === 1) {
      const q = new Int32Array(total);
      let head = 0;
      let tail = 0;
      const startIdx = seedY * SDF_W + seedX;
      keep[startIdx] = 1;
      q[tail++] = startIdx;
      while (head < tail) {
        const idx = q[head++];
        const x = idx % SDF_W;
        const y = (idx - x) / SDF_W;
        if (x > 0 && fg[idx - 1] === 1 && !keep[idx - 1]) { keep[idx - 1] = 1; q[tail++] = idx - 1; }
        if (x + 1 < SDF_W && fg[idx + 1] === 1 && !keep[idx + 1]) { keep[idx + 1] = 1; q[tail++] = idx + 1; }
        if (y > 0 && fg[idx - SDF_W] === 1 && !keep[idx - SDF_W]) { keep[idx - SDF_W] = 1; q[tail++] = idx - SDF_W; }
        if (y + 1 < SDF_H && fg[idx + SDF_W] === 1 && !keep[idx + SDF_W]) { keep[idx + SDF_W] = 1; q[tail++] = idx + SDF_W; }
      }
      fg.set(keep);
    }

    // NOTE: Intentionally DO NOT union KILCHBERG_BOUNDS_POLY here (that was Defect #1 exposing the cliff).
    // KILCHBERG_BOUNDS_POLY remains exported unchanged for camera.js clamping.

    // 4. Exact 2-pass anisotropic Euclidean SDF (Int16Array decimeters)
    sdfDm = computeAnisotropicSdfDecimeters(fg, SDF_W, SDF_H, SDF_DX_M, SDF_DY_M);

    // 5. Recompute strictly inscribed interior safeAABB (distIn >= 12 m = 120 dm)
    safeAABB = computeInscribedSafeAABBFromSdf(sdfDm, SDF_W, SDF_H, Math.round(SAFE_DIST_IN_M * 10));
    clearTier2Caches();
    maskReady = true;
    return true;
  }

  // ==========================================================================
  // Tier 1: farCanvas (1280 x 680 over [-0.45, 1.45] x [-0.65, 1.65])
  // ==========================================================================

  function buildForMode(mode, img, buildOpts = {}) {
    const m = normalizeMode(mode);
    if (!isImageReady(img)) return null;
    if (!ensureFarScratch()) return null;

    sourceImages[m] = img;
    if (!maskReady) {
      if (!initSurfaceMask(img)) return null;
    }

    const wNorm = normalizeWeatherSnap(buildOpts && buildOpts.weatherSnap);
    const farKey = `${m}|${wNorm.key}`;
    if (!buildOpts.forceRebuild && farLru.has(farKey)) {
      const hit = farLru.get(farKey);
      farLru.delete(farKey);
      farLru.set(farKey, hit);
      cache[m] = hit;
      activeWeatherKeyByMode[m] = wNorm.key;
      if (buildOpts && buildOpts.prewarmFitCollar) {
        ensureFitCollar(m, wNorm);
      }
      return hit.canvas;
    }

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const pal = buildModeWeatherPalette(m, wNorm);
    const total = FAR_BUF_W * FAR_BUF_H;
    const { rBuf, gBuf, bBuf, tmpR, tmpG, tmpB, distArr, outImgData } = farBufScratch;
    const rgb = [0, 0, 0];

    for (let y = 0; y < FAR_BUF_H; y++) {
      const v = EXT_V0 + ((y + 0.5) / FAR_BUF_H) * EXT_DV;
      const rowOff = y * FAR_BUF_W;
      for (let x = 0; x < FAR_BUF_W; x++) {
        const u = EXT_U0 + ((x + 0.5) / FAR_BUF_W) * EXT_DU;
        const i = rowOff + x;
        const dM = sampleSdfM(u, v);
        distArr[i] = dM;

        // Strictly outside radius=7 3-pass blur support of dM > 36m
        if (maskReady && dM < -320) {
          rBuf[i] = pal.hazeR;
          gBuf[i] = pal.hazeG;
          bBuf[i] = pal.hazeB;
          continue;
        }

        const isLake = synthContinuationPixel(u, v, Math.max(0, dM), pal, CORRIDORS, false, rgb);
        const mistT = computeMistT(Math.max(0, dM), isLake, pal);
        const r = rgb[0] + (pal.hazeR - rgb[0]) * mistT;
        const g = rgb[1] + (pal.hazeG - rgb[1]) * mistT;
        const b = rgb[2] + (pal.hazeB - rgb[2]) * mistT;
        rBuf[i] = clampByte(r);
        gBuf[i] = clampByte(g);
        bBuf[i] = clampByte(b);
      }
    }

    boxBlurRgbSeparable(rBuf, gBuf, bBuf, tmpR, tmpG, tmpB, FAR_BUF_W, FAR_BUF_H, FAR_BLUR_RADIUS, FAR_BLUR_PASSES);

    const outPixels = outImgData.data;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const dM = distArr[i];
      outPixels[o] = Math.round(rBuf[i]);
      outPixels[o + 1] = Math.round(gBuf[i]);
      outPixels[o + 2] = Math.round(bBuf[i]);
      // Gate farCanvas (9.14 m/px) strictly beyond the near-lip zone when Tier 2 collar is active
      // so low-res bilinear blocks NEVER bleed inward over Kilchberg buildings, roads, or trees.
      outPixels[o + 3] = maskReady
        ? (dM <= 36 ? 0 : Math.round(255 * smoothstep((dM - 36) / 14)))
        : lipAlphaByte(dM, false);
    }

    farScratchCtx.putImageData(outImgData, 0, 0);

    let outCanvas = null;
    if (farLru.has(farKey)) {
      outCanvas = farLru.get(farKey).canvas;
      farLru.delete(farKey);
    } else if (farLru.size >= FAR_LRU_MAX) {
      const oldestKey = farLru.keys().next().value;
      const oldest = farLru.get(oldestKey);
      farLru.delete(oldestKey);
      const evictedMode = oldestKey.split('|')[0];
      if (cache[evictedMode] === oldest) {
        delete cache[evictedMode];
      }
      outCanvas = (oldest && oldest.canvas) ? oldest.canvas : makeCanvas(FAR_OUT_W, FAR_OUT_H);
    } else {
      outCanvas = makeCanvas(FAR_OUT_W, FAR_OUT_H);
    }
    if (!outCanvas) return null;
    const outCtx = outCanvas.getContext('2d');
    outCtx.clearRect(0, 0, FAR_OUT_W, FAR_OUT_H);
    outCtx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in outCtx) {
      outCtx.imageSmoothingQuality = 'high';
    }
    outCtx.drawImage(farScratchCanvas, 0, 0, FAR_OUT_W, FAR_OUT_H);

    const entry = { weatherKey: wNorm.key, canvas: outCanvas };
    farLru.set(farKey, entry);
    cache[m] = entry;
    activeWeatherKeyByMode[m] = wNorm.key;
    // fitCollarCanvas is built lazily in draw() ONLY when scale < FIT_LOD_MAX_SCALE (0.28),
    // unless explicitly pre-warmed (e.g. during timelapse precompute)
    if (buildOpts && buildOpts.prewarmFitCollar) {
      ensureFitCollar(m, wNorm);
    }
    lastBuildMs = typeof performance !== 'undefined' ? (performance.now() - t0) : 0;
    return outCanvas;
  }

  // ==========================================================================
  // Tier 2A: fitCollarCanvas (scale < 0.28, progressive blur over 0..72m)
  // ==========================================================================

  function ensureFitCollar(mode, wNorm) {
    const key = `${mode}|${wNorm.key}`;
    if (fitCollarLru.has(key)) {
      const hit = fitCollarLru.get(key);
      fitCollarLru.delete(key);
      fitCollarLru.set(key, hit);
      fitCollarCanvas = hit;
      fitCollarKey = key;
      return hit;
    }

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    let targetCanvas = null;
    if (fitCollarLru.size >= FIT_LRU_MAX) {
      const oldestKey = fitCollarLru.keys().next().value;
      targetCanvas = fitCollarLru.get(oldestKey);
      fitCollarLru.delete(oldestKey);
      if (fitCollarKey === oldestKey || fitCollarCanvas === targetCanvas) {
        fitCollarCanvas = null;
        fitCollarKey = '';
      }
    } else {
      targetCanvas = makeCanvas(FIT_W, FIT_H);
    }
    if (!targetCanvas) return null;
    const ctx = targetCanvas.getContext('2d');
    const sc = ensureFitScratch(ctx);
    const pal = buildModeWeatherPalette(mode, wNorm);

    const { distArr, lakeArr, l0R, l0G, l0B, l1R, l1G, l1B, tmpR, tmpG, tmpB, l2R, l2G, l2B, l3R, l3G, l3B, outImgData } = sc;

    const rgb = [0, 0, 0];
    for (let y = 0; y < FIT_H; y++) {
      const v = FIT_V0 + ((y + 0.5) / FIT_H) * FIT_DV;
      const rowOff = y * FIT_W;
      for (let x = 0; x < FIT_W; x++) {
        const u = FIT_U0 + ((x + 0.5) / FIT_W) * FIT_DU;
        const i = rowOff + x;
        const dM = sampleSdfM(u, v);
        distArr[i] = dM;
        const isLake = synthContinuationPixel(u, v, Math.max(0, dM), pal, CORRIDORS, false, rgb);
        lakeArr[i] = isLake ? 1 : 0;
        const cr = clampByte(rgb[0]);
        const cg = clampByte(rgb[1]);
        const cb = clampByte(rgb[2]);
        l0R[i] = cr;
        l0G[i] = cg;
        l0B[i] = cb;
        l1R[i] = cr;
        l1G[i] = cg;
        l1B[i] = cb;
      }
    }

    // L1: soft blur (r=2, 1 pass), L2: painterly (2x down, r=2, 2 passes), L3: misty (4x down, r=3, 2 passes)
    boxBlurRgbSeparable(l1R, l1G, l1B, tmpR, tmpG, tmpB, FIT_W, FIT_H, 2, 1);

    const w2 = FIT_W >> 1;
    const h2 = FIT_H >> 1;
    downsample2x(l1R, l1G, l1B, FIT_W, FIT_H, l2R, l2G, l2B, w2, h2);
    boxBlurRgbSeparable(l2R, l2G, l2B, tmpR, tmpG, tmpB, w2, h2, 2, 2);

    const w3 = w2 >> 1;
    const h3 = h2 >> 1;
    downsample2x(l2R, l2G, l2B, w2, h2, l3R, l3G, l3B, w3, h3);
    boxBlurRgbSeparable(l3R, l3G, l3B, tmpR, tmpG, tmpB, w3, h3, 3, 2);

    const out = outImgData.data;
    out.fill(0);
    const sA = [0, 0, 0];
    const sB = [0, 0, 0];

    for (let y = 0; y < FIT_H; y++) {
      const rowOff = y * FIT_W;
      for (let x = 0; x < FIT_W; x++) {
        const i = rowOff + x;
        const dM = distArr[i];
        const isLakePx = lakeArr[i] === 1;
        if (dM <= (isLakePx ? -2.0 : -0.8) || dM >= COLLAR_MAX_DIST_M) continue;

        let a = lipAlphaByte(dM, isLakePx);
        if (dM > 52) {
          a = Math.round(a * (1 - smoothstep((dM - 52) / 20)));
        }
        if (a <= 0) continue;

        let r, g, b;
        if (dM <= 6) {
          r = l0R[i]; g = l0G[i]; b = l0B[i];
        } else if (dM <= 18) {
          const t = smoothstep((dM - 6) / 12);
          r = l0R[i] + (l1R[i] - l0R[i]) * t;
          g = l0G[i] + (l1G[i] - l0G[i]) * t;
          b = l0B[i] + (l1B[i] - l0B[i]) * t;
        } else if (dM <= 34) {
          const t = smoothstep((dM - 18) / 16);
          sampleBilinearRgb(l2R, l2G, l2B, w2, h2, (x + 0.5) * 0.5 - 0.5, (y + 0.5) * 0.5 - 0.5, sB);
          r = l1R[i] + (sB[0] - l1R[i]) * t;
          g = l1G[i] + (sB[1] - l1G[i]) * t;
          b = l1B[i] + (sB[2] - l1B[i]) * t;
        } else {
          const t = smoothstep((dM - 34) / 18);
          sampleBilinearRgb(l2R, l2G, l2B, w2, h2, (x + 0.5) * 0.5 - 0.5, (y + 0.5) * 0.5 - 0.5, sA);
          sampleBilinearRgb(l3R, l3G, l3B, w3, h3, (x + 0.5) * 0.25 - 0.5, (y + 0.5) * 0.25 - 0.5, sB);
          r = sA[0] + (sB[0] - sA[0]) * t;
          g = sA[1] + (sB[1] - sA[1]) * t;
          b = sA[2] + (sB[2] - sA[2]) * t;
        }

        const mistT = computeMistT(Math.max(0, dM), lakeArr[i] === 1, pal);
        r += (pal.hazeR - r) * mistT;
        g += (pal.hazeG - g) * mistT;
        b += (pal.hazeB - b) * mistT;

        const o = i * 4;
        out[o] = clampByte(Math.round(r));
        out[o + 1] = clampByte(Math.round(g));
        out[o + 2] = clampByte(Math.round(b));
        out[o + 3] = a;
      }
    }

    ctx.putImageData(outImgData, 0, 0);
    fitCollarLru.set(key, targetCanvas);
    fitCollarCanvas = targetCanvas;
    fitCollarKey = key;
    lastBuildMs = typeof performance !== 'undefined' ? (performance.now() - t0) : 0;
    return targetCanvas;
  }

  // ==========================================================================
  // Tier 2B: Lazy Spatial 256 x 256 Collar Chunks (320 x 320 Scratch w/ 32px Gutter)
  // ==========================================================================

  // Synchronous wrapper (deterministic `?t=` / syncBuild): runs the resumable builder to completion.
  function buildCollarChunk(lod, cx, cy, worldW, worldH, pal) {
    const gen = buildCollarChunkGen(lod, cx, cy, worldW, worldH, pal);
    let step = gen.next();
    while (!step.done) step = gen.next();
    return step.value;
  }

  // Resumable (time-sliced) collar chunk builder: identical math, but yields every few rows so
  // interactive frames never spend more than a few ms on it (was a single 90-160 ms long task).
  function* buildCollarChunkGen(lod, cx, cy, worldW, worldH, pal) {
    const chunkWorldPx = lod === 'high' ? 512 : 1024;
    const pxPerStep = chunkWorldPx / CHUNK_SIZE; // 2 world px (0.22 m/px) or 4 world px (0.44 m/px)

    const wx0 = cx * chunkWorldPx - GUTTER_PX * pxPerStep;
    const wy0 = cy * chunkWorldPx - GUTTER_PX * pxPerStep;
    const du = pxPerStep / worldW;
    const dv = pxPerStep / worldH;
    const u0 = wx0 / worldW;
    const v0 = wy0 / worldH;

    // Quick 9-point probe to skip chunks strictly far inside or strictly far outside collar
    const u1 = u0 + SCRATCH_SIZE * du;
    const v1 = v0 + SCRATCH_SIZE * dv;
    let minD = Infinity;
    let maxD = -Infinity;
    for (let py = 0; py <= 2; py++) {
      const pv = v0 + (v1 - v0) * (py * 0.5);
      for (let px = 0; px <= 2; px++) {
        const pu = u0 + (u1 - u0) * (px * 0.5);
        const dm = sampleSdfM(pu, pv);
        if (dm < minD) minD = dm;
        if (dm > maxD) maxD = dm;
      }
    }
    const diagM = Math.hypot((u1 - u0) * WORLD_W_M, (v1 - v0) * WORLD_H_M_ISO) * 0.6;
    if (maxD + diagM < -2.5 || minD - diagM > COLLAR_MAX_DIST_M + 2.0) {
      return { empty: true, canvas: null };
    }

    const sc = ensureChunkScratch();
    const s0 = sc.s0;
    const s2 = sc.s2;
    const s3 = sc.s3;
    const s4 = sc.s4;

    // Pre-filter corridors whose world-meter AABB intersects this 320x320 scratch patch
    const minXM = u0 * WORLD_W_M;
    const maxXM = u1 * WORLD_W_M;
    const minYM = v0 * WORLD_H_M_ISO;
    const maxYM = v1 * WORLD_H_M_ISO;
    const activeCorridors = [];
    for (let i = 0; i < CORRIDORS.length; i++) {
      const cor = CORRIDORS[i];
      if (cor.maxX >= minXM && cor.minX <= maxXM && cor.maxY >= minYM && cor.minY <= maxYM) {
        activeCorridors.push(cor);
      }
    }

    // Synthesize crisp L0 over 320x320 scratch buffer and verify chunk has active collar pixels
    let hasVisiblePixel = false;
    const rgb = [0, 0, 0];
    for (let y = 0; y < s0; y++) {
      const v = v0 + (y + 0.5) * dv;
      const rowOff = y * s0;
      const inCropY = y >= GUTTER_PX && y < GUTTER_PX + CHUNK_SIZE;
      for (let x = 0; x < s0; x++) {
        const u = u0 + (x + 0.5) * du;
        const i = rowOff + x;
        const dM = sampleSdfM(u, v);
        sc.distM[i] = dM;
        const isLake = synthContinuationPixel(u, v, Math.max(0, dM), pal, activeCorridors, true, rgb);
        sc.isLake[i] = isLake ? 1 : 0;
        if (inCropY && x >= GUTTER_PX && x < GUTTER_PX + CHUNK_SIZE && dM > (isLake ? -2.0 : -0.8) && dM < COLLAR_MAX_DIST_M) {
          hasVisiblePixel = true;
        }
        const cr = clampByte(rgb[0]);
        const cg = clampByte(rgb[1]);
        const cb = clampByte(rgb[2]);
        sc.l0R[i] = cr;
        sc.l0G[i] = cg;
        sc.l0B[i] = cb;
        sc.l1R[i] = cr;
        sc.l1G[i] = cg;
        sc.l1B[i] = cb;
      }
      if ((y & 3) === 3) yield;
    }

    if (!hasVisiblePixel) {
      return { empty: true, canvas: null };
    }

    // 4-Level Progressive Blur Pyramid — cumulative L0-space support strictly <= GUTTER_PX (32 px):
    // L1 (320x320): 2-pass sep. box r=2 (support 4 px)
    boxBlurRgbSeparable(sc.l1R, sc.l1G, sc.l1B, sc.tmpR, sc.tmpG, sc.tmpB, s0, s0, 2, 2);
    yield;

    // L2 (160x160): 2x down from L1, 2-pass sep. box r=1 (cumulative support 9 px)
    downsample2x(sc.l1R, sc.l1G, sc.l1B, s0, s0, sc.l2R, sc.l2G, sc.l2B, s2, s2);
    boxBlurRgbSeparable(sc.l2R, sc.l2G, sc.l2B, sc.tmpR, sc.tmpG, sc.tmpB, s2, s2, 1, 2);

    // L3 (80x80): 2x down from L2, 2-pass sep. box r=1 (cumulative support 19 px)
    downsample2x(sc.l2R, sc.l2G, sc.l2B, s2, s2, sc.l3R, sc.l3G, sc.l3B, s3, s3);
    boxBlurRgbSeparable(sc.l3R, sc.l3G, sc.l3B, sc.tmpR, sc.tmpG, sc.tmpB, s3, s3, 1, 2);

    // L4 (40x40): 2x down from L3, 1-pass sep. box r=1 (cumulative support 31 px <= 32 px gutter)
    downsample2x(sc.l3R, sc.l3G, sc.l3B, s3, s3, sc.l4R, sc.l4G, sc.l4B, s4, s4);
    boxBlurRgbSeparable(sc.l4R, sc.l4G, sc.l4B, sc.tmpR, sc.tmpG, sc.tmpB, s4, s4, 1, 1);
    yield;

    const chunkCanvas = acquireChunkCanvas();
    if (!chunkCanvas) return { empty: true, canvas: null };
    const cCtx = chunkCanvas.getContext('2d');
    const outImgData = sc.outImgData || cCtx.createImageData(CHUNK_SIZE, CHUNK_SIZE);
    const out = outImgData.data;
    const sA = [0, 0, 0];
    const sB = [0, 0, 0];

    // Center-crop [GUTTER_PX .. GUTTER_PX + CHUNK_SIZE) -> 0.0 px chunk seams
    for (let cyPx = 0; cyPx < CHUNK_SIZE; cyPx++) {
      const sy = cyPx + GUTTER_PX;
      const srcRow = sy * s0;
      const dstRow = cyPx * CHUNK_SIZE;
      for (let cxPx = 0; cxPx < CHUNK_SIZE; cxPx++) {
        const sx = cxPx + GUTTER_PX;
        const si = srcRow + sx;
        const di = (dstRow + cxPx) * 4;
        const dM = sc.distM[si];
        const isLakePx = sc.isLake[si] === 1;

        if (dM <= (isLakePx ? -2.0 : -0.8) || dM >= COLLAR_MAX_DIST_M) {
          out[di] = 0;
          out[di + 1] = 0;
          out[di + 2] = 0;
          out[di + 3] = 0;
          continue;
        }

        let a = lipAlphaByte(dM, isLakePx);
        if (dM > 52) {
          a = Math.round(a * (1 - smoothstep((dM - 52) / 20)));
        }
        if (a <= 0) {
          out[di] = 0;
          out[di + 1] = 0;
          out[di + 2] = 0;
          out[di + 3] = 0;
          continue;
        }

        let r, g, b;
        if (dM <= 6) {
          // 0..6m: razor-crisp L0 continuation
          r = sc.l0R[si];
          g = sc.l0G[si];
          b = sc.l0B[si];
        } else if (dM <= 18) {
          // 6..18m: L0 -> L1 gentle softening
          const t = smoothstep((dM - 6) / 12);
          r = sc.l0R[si] + (sc.l1R[si] - sc.l0R[si]) * t;
          g = sc.l0G[si] + (sc.l1G[si] - sc.l0G[si]) * t;
          b = sc.l0B[si] + (sc.l1B[si] - sc.l0B[si]) * t;
        } else if (dM <= 34) {
          // 18..34m: L1 -> L2 painterly continuation
          const t = smoothstep((dM - 18) / 16);
          sampleBilinearRgb(sc.l2R, sc.l2G, sc.l2B, s2, s2, (sx + 0.5) * 0.5 - 0.5, (sy + 0.5) * 0.5 - 0.5, sB);
          r = sc.l1R[si] + (sB[0] - sc.l1R[si]) * t;
          g = sc.l1G[si] + (sB[1] - sc.l1G[si]) * t;
          b = sc.l1B[si] + (sB[2] - sc.l1B[si]) * t;
        } else if (dM <= 46) {
          // 34..46m: L2 -> L3 misty surround
          const t = smoothstep((dM - 34) / 12);
          sampleBilinearRgb(sc.l2R, sc.l2G, sc.l2B, s2, s2, (sx + 0.5) * 0.5 - 0.5, (sy + 0.5) * 0.5 - 0.5, sA);
          sampleBilinearRgb(sc.l3R, sc.l3G, sc.l3B, s3, s3, (sx + 0.5) * 0.25 - 0.5, (sy + 0.5) * 0.25 - 0.5, sB);
          r = sA[0] + (sB[0] - sA[0]) * t;
          g = sA[1] + (sB[1] - sA[1]) * t;
          b = sA[2] + (sB[2] - sA[2]) * t;
        } else {
          // 46..72m: L3 -> L4 creamy mist matching farCanvas
          const t = smoothstep((dM - 46) / 14);
          sampleBilinearRgb(sc.l3R, sc.l3G, sc.l3B, s3, s3, (sx + 0.5) * 0.25 - 0.5, (sy + 0.5) * 0.25 - 0.5, sA);
          sampleBilinearRgb(sc.l4R, sc.l4G, sc.l4B, s4, s4, (sx + 0.5) * 0.125 - 0.5, (sy + 0.5) * 0.125 - 0.5, sB);
          r = sA[0] + (sB[0] - sA[0]) * t;
          g = sA[1] + (sB[1] - sA[1]) * t;
          b = sA[2] + (sB[2] - sA[2]) * t;
        }

        const mistT = computeMistT(Math.max(0, dM), sc.isLake[si] === 1, pal);
        r += (pal.hazeR - r) * mistT;
        g += (pal.hazeG - g) * mistT;
        b += (pal.hazeB - b) * mistT;

        out[di] = clampByte(Math.round(r));
        out[di + 1] = clampByte(Math.round(g));
        out[di + 2] = clampByte(Math.round(b));
        out[di + 3] = a;
      }
      if ((cyPx & 7) === 7) yield;
    }

    cCtx.putImageData(outImgData, 0, 0);
    return { empty: false, canvas: chunkCanvas };
  }

  function lruGet(key) {
    const val = collarCache.get(key);
    if (!val) return null;
    collarCache.delete(key);
    collarCache.set(key, val);
    return val;
  }

  function lruSet(key, val) {
    if (collarCache.has(key)) collarCache.delete(key);
    collarCache.set(key, val);
    while (collarCache.size > MAX_COLLAR_CHUNKS) {
      const oldestKey = collarCache.keys().next().value;
      const oldestVal = collarCache.get(oldestKey);
      collarCache.delete(oldestKey);
      if (oldestVal && oldestVal.canvas) releaseChunkCanvas(oldestVal.canvas);
    }
  }

  // Time-sliced interactive collar synthesis: one resumable chunk job advanced within a ms budget
  let collarJob = null;     // { cKey, cx, cy, lod, stateKey, gen }
  let collarJobCtx = null;  // last draw's { lod, ww, wh, m, wNorm, stateKey, cands }
  const collarPalCache = new Map();

  function stepCollarJob(budgetMs) {
    const built = [];
    const ctxJ = collarJobCtx;
    if (!ctxJ) return built;
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const t0 = now();
    let guard = 0;
    while (now() - t0 < budgetMs && guard++ < 100000) {
      if (collarJob && (collarJob.stateKey !== ctxJ.stateKey || collarCache.has(collarJob.cKey))) collarJob = null;
      if (!collarJob) {
        let next = null;
        while (ctxJ.cands.length > 0) {
          const c = ctxJ.cands.shift();
          if (!collarCache.has(c.cKey) && !emptyChunkKeys.has(c.cKey)) { next = c; break; }
        }
        if (!next) break;
        let pal = collarPalCache.get(ctxJ.stateKey);
        if (!pal) {
          pal = buildModeWeatherPalette(ctxJ.m, ctxJ.wNorm);
          collarPalCache.clear();
          collarPalCache.set(ctxJ.stateKey, pal);
        }
        collarJob = {
          cKey: next.cKey, cx: next.cx, cy: next.cy, lod: ctxJ.lod, stateKey: ctxJ.stateKey,
          gen: buildCollarChunkGen(ctxJ.lod, next.cx, next.cy, ctxJ.ww, ctxJ.wh, pal),
        };
      }
      const step = collarJob.gen.next();
      if (step.done) {
        const job = collarJob;
        collarJob = null;
        const chunk = step.value;
        if (chunk.empty) {
          emptyChunkKeys.add(job.cKey);
        } else {
          lruSet(job.cKey, chunk);
          lastBuiltChunks++;
          built.push({ cKey: job.cKey, cx: job.cx, cy: job.cy, lod: job.lod });
        }
      }
    }
    lastBuildMs = now() - t0;
    return built;
  }

  /**
   * Advance pending collar synthesis during browser idle time (requestIdleCallback).
   * Returns true when more work remains.
   */
  function idleBuild(budgetMs = 8) {
    if (!collarJobCtx) return false;
    const built = stepCollarJob(Math.max(1, budgetMs));
    return !!collarJob || collarJobCtx.cands.length > 0 || built.length > 0;
  }

  // ==========================================================================
  // Main Per-Frame Draw (Preserves 8-arg, 9-arg, and 4-arg legacy signatures)
  // ==========================================================================

  function draw(ctx2d, cam, viewW, viewH, worldW, worldH, mode, weatherSnap, drawOpts = null) {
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
    let fallbackImg = null;

    if (typeof viewW === 'string') {
      activeMode = viewW;
      fallbackImg = viewH;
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
      lastVisibleChunks = 0;
      lastBuiltChunks = 0;
      lastPendingChunks = 0;
      return false;
    }

    // Fast-path O(1) early-out if viewport is strictly inside interior safeAABB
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
      lastPendingChunks = 0;
      return false;
    }

    const m = normalizeMode(activeMode);
    const wNorm = normalizeWeatherSnap(activeWeather);
    const stateKey = `${m}|${wNorm.key}`;
    let entry = farLru.get(stateKey) || null;
    const srcImg = sourceImages[m] || fallbackImg;

    if (!entry && isImageReady(srcImg)) {
      buildForMode(m, srcImg, { weatherSnap: activeWeather });
      entry = farLru.get(stateKey) || null;
    } else if (entry) {
      farLru.delete(stateKey);
      farLru.set(stateKey, entry);
      cache[m] = entry;
      activeWeatherKeyByMode[m] = wNorm.key;
    }

    if (!entry || !entry.canvas) {
      lastSkipped = false;
      lastDrawMs = 0;
      activeLod = 'skipped';
      return false;
    }

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;

    // 1. Always draw Tier 1 farCanvas underneath (covers d > 55m + zero-flash backdrop)
    const farDx = ox + EXT_U0 * ww * sc;
    const farDy = oy + EXT_V0 * wh * sc;
    const farDw = EXT_DU * ww * sc;
    const farDh = EXT_DV * wh * sc;
    ctx2d.drawImage(entry.canvas, farDx, farDy, farDw, farDh);

    // 2. Draw Tier 2 Progressive-Blur Near-Collar (0m .. 72m)
    lastVisibleChunks = 0;
    lastBuiltChunks = 0;
    lastPendingChunks = 0;

    if (maskReady) {
      if (sc < FIT_LOD_MAX_SCALE) {
        activeLod = 'fit';
        const fitCanvas = ensureFitCollar(m, wNorm);
        if (fitCanvas) {
          ctx2d.drawImage(
            fitCanvas,
            ox + FIT_U0 * ww * sc,
            oy + FIT_V0 * wh * sc,
            FIT_DU * ww * sc,
            FIT_DV * wh * sc
          );
        }
      } else {
        const lod = sc >= 0.55 ? 'high' : 'med';
        activeLod = lod;
        if (collarCacheKey !== stateKey) {
          for (const v of collarCache.values()) {
            if (v && v.canvas) releaseChunkCanvas(v.canvas);
          }
          collarCache.clear();
          // NOTE: emptyChunkKeys depends strictly on static sdfDm geometry — never clear on mode/season/weather switch
          collarCacheKey = stateKey;
        }

        const syncBuild = !!(
          (drawOpts && drawOpts.syncBuild)
          || (typeof location !== 'undefined' && location.search && /[?&]t=/.test(location.search))
        );
        const deferBuild = !syncBuild && !!(drawOpts && drawOpts.deferBuild);
        const chunkWorldPx = lod === 'high' ? 512 : 1024;
        const cx0 = Math.floor((vu0 * ww) / chunkWorldPx);
        const cx1 = Math.floor((vu1 * ww) / chunkWorldPx);
        const cy0 = Math.floor((vv0 * wh) / chunkWorldPx);
        const cy1 = Math.floor((vv1 * wh) / chunkWorldPx);

        let pal = null;
        // Interactive builds are time-sliced (see stepCollarJob); only `?t=` / syncBuild builds synchronously
        const maxBuild = syncBuild ? 1000 : 0;
        if (syncBuild) collarJob = null;

        // Pass 1: resolve cached chunks and collect the not-yet-built ones
        const visChunks = [];
        const missing = [];
        const vcx = (cx0 + cx1) * 0.5;
        const vcy = (cy0 + cy1) * 0.5;
        for (let cy = cy0; cy <= cy1; cy++) {
          for (let cx = cx0; cx <= cx1; cx++) {
            const cKey = `${lod}:${cx}:${cy}`;
            if (emptyChunkKeys.has(cKey)) continue;
            let chunk = lruGet(cKey);
            if (!chunk) {
              if (lastBuiltChunks < maxBuild) {
                if (!pal) pal = buildModeWeatherPalette(m, wNorm);
                const bt0 = typeof performance !== 'undefined' ? performance.now() : 0;
                chunk = buildCollarChunk(lod, cx, cy, ww, wh, pal);
                if (chunk.empty) {
                  emptyChunkKeys.add(cKey);
                } else {
                  lruSet(cKey, chunk);
                  lastBuiltChunks++;
                  lastBuildMs = typeof performance !== 'undefined' ? (performance.now() - bt0) : 0;
                }
              } else {
                lastPendingChunks++;
                missing.push({ cKey, cx, cy, d: Math.hypot(cx - vcx, cy - vcy) });
                continue;
              }
            }
            if (chunk && !chunk.empty && chunk.canvas) visChunks.push({ cx, cy, chunk });
          }
        }

        // During motion, or while visible chunks are still being synthesized, draw the cached
        // fitCollarCanvas underneath as a zero-cost fallback (never leaves holes in the collar)
        if ((deferBuild || missing.length > 0) && fitCollarLru.has(stateKey)) {
          const fallbackFit = fitCollarLru.get(stateKey);
          if (fallbackFit) {
            fitCollarLru.delete(stateKey);
            fitCollarLru.set(stateKey, fallbackFit);
            ctx2d.drawImage(
              fallbackFit,
              ox + FIT_U0 * ww * sc,
              oy + FIT_V0 * wh * sc,
              FIT_DU * ww * sc,
              FIT_DV * wh * sc
            );
          }
        }

        const drawChunk = (cx, cy, chunk) => {
          lastVisibleChunks++;
          const x0 = Math.floor(ox + cx * chunkWorldPx * sc);
          const y0 = Math.floor(oy + cy * chunkWorldPx * sc);
          const x1 = Math.floor(ox + (cx + 1) * chunkWorldPx * sc);
          const y1 = Math.floor(oy + (cy + 1) * chunkWorldPx * sc);
          const cdw = Math.max(1, x1 - x0);
          const cdh = Math.max(1, y1 - y0);
          ctx2d.drawImage(chunk.canvas, x0, y0, cdw, cdh);
        };
        for (let i = 0; i < visChunks.length; i++) {
          drawChunk(visChunks[i].cx, visChunks[i].cy, visChunks[i].chunk);
        }

        if (!syncBuild) {
          // Visible chunks first (nearest the centre), then a 1-chunk ring so pans reveal ready collar
          missing.sort((a, b) => a.d - b.d);
          const cands = missing.slice();
          for (let cy = cy0 - 1; cy <= cy1 + 1; cy++) {
            for (let cx = cx0 - 1; cx <= cx1 + 1; cx++) {
              if (cx >= cx0 && cx <= cx1 && cy >= cy0 && cy <= cy1) continue;
              const cKey = `${lod}:${cx}:${cy}`;
              if (emptyChunkKeys.has(cKey) || collarCache.has(cKey)) continue;
              cands.push({ cKey, cx, cy, d: 100 + Math.hypot(cx - vcx, cy - vcy) });
            }
          }
          collarJobCtx = { lod, ww, wh, m, wNorm, stateKey, cands };
          const budgetMs = (drawOpts && Number.isFinite(drawOpts.buildBudgetMs))
            ? drawOpts.buildBudgetMs
            : (deferBuild ? 2.5 : 6);
          if (cands.length > 0 || collarJob) {
            const built = stepCollarJob(budgetMs);
            // Paint visible chunks completed this frame right away
            for (let i = 0; i < built.length; i++) {
              const b = built[i];
              if (b.cx >= cx0 && b.cx <= cx1 && b.cy >= cy0 && b.cy <= cy1 && b.lod === lod) {
                const chunk = collarCache.get(b.cKey);
                if (chunk && chunk.canvas) {
                  drawChunk(b.cx, b.cy, chunk);
                  lastPendingChunks = Math.max(0, lastPendingChunks - 1);
                }
              }
            }
          }
        }
      }
    }

    lastSkipped = false;
    lastDrawMs = typeof performance !== 'undefined' ? (performance.now() - t0) : 0;
    return true;
  }

  function isMaskReady() {
    return maskReady;
  }

  function getPendingCollarChunks() {
    return lastPendingChunks;
  }

  function getDebugState() {
    return {
      enabled: true,
      clampedToKilchberg: true,
      maskReady,
      cachedModes: Object.keys(cache),
      activeWeatherKeyByMode: { ...activeWeatherKeyByMode },
      lastSkipped,
      lastDrawMs,
      safeAABB: safeAABB ? { ...safeAABB } : null,
      bounds: KILCHBERG_BOUNDS_POLY,
      extDomain: { u0: EXT_U0, u1: EXT_U1, v0: EXT_V0, v1: EXT_V1 },
      // Additive M2B telemetry
      architecture: 'hybrid-2tier-progressive-blur',
      blurTransitionM: 50,
      cliffMasked: maskReady,
      sdfResolution: { w: SDF_W, h: SDF_H, mpp: 1.76 },
      activeLod,
      collarChunksCached: collarCache.size,
      collarChunksVisible: lastVisibleChunks,
      collarChunksBuiltLastFrame: lastBuiltChunks,
      collarChunksPending: lastPendingChunks,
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
