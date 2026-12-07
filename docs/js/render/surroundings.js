/**
 * Flat Crisp Swiss Cartographic Surroundings Renderer & Strict Kilchberg Bounds.
 *
 * Completely removes the baked 3D geological cliff and Lake Zurich vertical aquarium wall
 * with ZERO blur (no box-blur, no ctx.filter, no createRadialGradient, no Math.random()):
 *   - High-resolution (1748 x 768) top-lip surface mask using depthMgr.occMask hard-stop +
 *     7-tap median filter + spike smoothing + concave W/NW & NE trims + exact analytical
 *     Lake Zurich meniscus equations.
 *   - Seamless flat Lake Zurich continuation matching day/sunset/night + seasonal water RGBs,
 *     with coastal shallow-water continuation along Rüschlikon & Wollishofen and fine 1px
 *     pixel-art water ripples (no aquarium wall).
 *   - Understated Swiss topographic surroundings (muted alpine slate-sage in day, dusk-slate
 *     in sunset, midnight-slate at night; snow/autumn/fog/rain harmonized) with crisp 1px
 *     Zimmerberg elevation contours, refined A3/Seestrasse/SBB/Alte Landstrasse road stubs,
 *     a clean dashed Swiss municipal border along the land edge, and built-in 5x7 pixel-art
 *     cartographic labels (RÜSCHLIKON, ADLISWIL, ZÜRICH-WOLLISHOFEN, ZÜRICHSEE).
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

// Extended backdrop domain covering full pan/fit margins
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

// Overview / fit-level pre-rendered canvas (mobile 0.1x dpr=2 uses crisp med chunks)
const FIT_W = 1520;
const FIT_H = 760;
const FIT_LOD_MAX_SCALE = 0.16;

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

// Subtle continuing Swiss transport corridors (real Kilchberg exit headings)
const CORRIDOR_SPECS = [
  // A3 Autobahn (SW Thalwil/Rüschlikon -> NE Zürich-Wollishofen)
  { type: 'highway', u0: 0.055, v0: 0.395, u1: 0.295, v1: 0.185, halfW: 3.4 },
  // Seestrasse along Lake Zurich shore
  { type: 'road',    u0: 0.295, v0: 0.770, u1: 0.942, v1: 0.285, halfW: 2.1 },
  // SBB Linksufrige Zürichseebahn railway
  { type: 'rail',    u0: 0.268, v0: 0.728, u1: 0.924, v1: 0.262, halfW: 1.6 },
  // Alte Landstrasse upper village spine
  { type: 'road',    u0: 0.195, v0: 0.568, u1: 0.875, v1: 0.190, halfW: 1.8 },
];

const CORRIDORS = CORRIDOR_SPECS.map((s) => {
  const x0 = s.u0 * WORLD_W_M;
  const y0 = s.v0 * WORLD_H_M_ISO;
  const x1 = s.u1 * WORLD_W_M;
  const y1 = s.v1 * WORLD_H_M_ISO;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  return {
    type: s.type,
    x0, y0,
    ux: dx / len,
    uy: dy / len,
    nx: -dy / len,
    ny: dx / len,
    halfW: s.halfW,
  };
});

// Compact 5x7 pixel-art bitmap font (zero external font dependency, crisp on all OS/browsers)
const PIXEL_FONT_5X7 = {
  A: [0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
  C: [0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E],
  D: [0x1E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1E],
  E: [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F],
  F: [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10],
  H: [0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
  I: [0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
  R: [0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11],
  S: [0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1B, 0x11],
  Z: [0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F],
  'Ü': [0x0A, 0x00, 0x11, 0x11, 0x11, 0x11, 0x0E],
  '-': [0x00, 0x00, 0x00, 0x0E, 0x00, 0x00, 0x00],
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
};

// Cartographic neighbor & lake labels (UV positions cleanly outside Kilchberg)
const MAP_LABELS = [
  { text: 'RÜSCHLIKON',         u: 0.10, v: 0.69, kind: 'land' },
  { text: 'ADLISWIL',           u: 0.16, v: 0.10, kind: 'land' },
  { text: 'ZÜRICH-WOLLISHOFEN', u: 0.87, v: 0.08, kind: 'land' },
  { text: 'ZÜRICHSEE',          u: 0.72, v: 0.84, kind: 'lake' },
];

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

function hash2i(ix, iy, seed) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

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
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
}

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
// Lake Zurich Shoreline & Harmonized Swiss Cartographic Palettes
// ============================================================================

// Analytical Lake Zurich shoreline v(u) continuing smoothly SW (Rüschlikon) and NE (Wollishofen)
function shoreVAtU(u) {
  const base = 0.822 - (u - 0.310) * 0.835;
  if (u < 0.28 || u > 0.96) {
    return base + Math.sin(u * 14.0) * 0.007;
  }
  return base;
}

function mixRgb(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function buildCartoPalette(mode, wNorm) {
  const m = normalizeMode(mode);
  const { season, condition, snowCover, fogDensity, rainIntensity } = wNorm;

  // 1. Exact Lake Zurich deep-water & shallow-coast RGBs matching diorama_{day,sunset,night}.webp + z1 tiles
  let lakeSW, lakeNE, lakeShallow;
  if (m === 'night') {
    lakeSW      = [22, 40, 68];
    lakeNE      = [13, 25, 48];
    lakeShallow = [28, 52, 84];
  } else if (m === 'sunset') {
    lakeSW      = [37, 64, 85];
    lakeNE      = [25, 49, 72];
    lakeShallow = [52, 78, 82];
  } else {
    lakeSW      = [42, 82, 112];
    lakeNE      = [42, 82, 112];
    lakeShallow = [45, 102, 120];
  }

  // Match seasons.js seasonal Lake Zurich water tinting
  if (season === 'winter') {
    const wt = [56, 84, 116];
    const mul = m === 'night' ? 0.14 : 0.24;
    lakeSW = mixRgb(lakeSW, wt, mul);
    lakeNE = mixRgb(lakeNE, wt, mul);
    lakeShallow = mixRgb(lakeShallow, wt, mul * 0.8);
  } else if (season === 'spring') {
    const wt = [48, 122, 145];
    const mul = m === 'night' ? 0.08 : 0.16;
    lakeSW = mixRgb(lakeSW, wt, mul);
    lakeNE = mixRgb(lakeNE, wt, mul);
    lakeShallow = mixRgb(lakeShallow, wt, mul);
  } else if (season === 'autumn') {
    const wt = [50, 84, 114];
    const mul = m === 'night' ? 0.10 : 0.18;
    lakeSW = mixRgb(lakeSW, wt, mul);
    lakeNE = mixRgb(lakeNE, wt, mul);
  }

  // 2. Harmonious muted Swiss cartographic land palette
  let landLo, landHi, contourMin, contourMaj, borderCol, borderOuter, roadCol, railCol, shoreCol;
  let labelLand, labelLake;

  if (m === 'night') {
    landLo      = [13, 19, 30];
    landHi      = [19, 27, 42];
    contourMin  = [26, 37, 56];
    contourMaj  = [38, 53, 80];
    borderCol   = [94, 126, 162];
    borderOuter = [8, 12, 20];
    roadCol     = [30, 42, 62];
    railCol     = [44, 60, 86];
    shoreCol    = [44, 68, 98];
    labelLand   = 'rgba(138, 168, 204, 0.48)';
    labelLake   = 'rgba(134, 182, 226, 0.38)';
  } else if (m === 'sunset') {
    landLo      = [46, 38, 52];
    landHi      = [60, 48, 60];
    contourMin  = [74, 60, 72];
    contourMaj  = [96, 76, 86];
    borderCol   = [192, 148, 138];
    borderOuter = [32, 24, 38];
    roadCol     = [84, 68, 76];
    railCol     = [106, 86, 92];
    shoreCol    = [68, 94, 114];
    labelLand   = 'rgba(222, 188, 178, 0.52)';
    labelLake   = 'rgba(170, 204, 228, 0.40)';
  } else {
    landLo      = [34, 47, 62];
    landHi      = [44, 59, 76];
    contourMin  = [54, 72, 92];
    contourMaj  = [72, 94, 118];
    borderCol   = [148, 176, 204];
    borderOuter = [20, 30, 42];
    roadCol     = [60, 78, 98];
    railCol     = [80, 100, 122];
    shoreCol    = [68, 106, 138];
    labelLand   = 'rgba(182, 206, 230, 0.52)';
    labelLake   = 'rgba(184, 218, 244, 0.42)';
  }

  // Seasonal & weather harmonization
  if (snowCover > 0.05) {
    const st = snowCover * (m === 'night' ? 0.18 : 0.26);
    const frost = m === 'night' ? [38, 50, 70] : (m === 'sunset' ? [112, 98, 112] : [78, 94, 114]);
    landLo = mixRgb(landLo, frost, st);
    landHi = mixRgb(landHi, frost, st);
    contourMaj = mixRgb(contourMaj, m === 'night' ? [76, 98, 126] : [138, 158, 178], st * 0.6);
  } else if (season === 'autumn' && m !== 'night') {
    const warm = m === 'sunset' ? [78, 54, 56] : [54, 54, 62];
    landLo = mixRgb(landLo, warm, 0.18);
    landHi = mixRgb(landHi, warm, 0.18);
  }

  if (condition === 'cloudy' && m === 'day') {
    const ovc = [44, 52, 64];
    landLo = mixRgb(landLo, ovc, 0.20);
    landHi = mixRgb(landHi, ovc, 0.20);
  }

  if (fogDensity > 0.05) {
    const ft = fogDensity * (m === 'night' ? 0.24 : 0.34);
    const mist = m === 'night' ? [30, 38, 52] : (m === 'sunset' ? [82, 68, 78] : [88, 98, 110]);
    landLo = mixRgb(landLo, mist, ft);
    landHi = mixRgb(landHi, mist, ft);
    lakeSW = mixRgb(lakeSW, mist, ft * 0.55);
    lakeNE = mixRgb(lakeNE, mist, ft * 0.55);
    lakeShallow = mixRgb(lakeShallow, mist, ft * 0.55);
  }

  if (rainIntensity > 0.05) {
    const rt = rainIntensity * 0.20;
    const wet = m === 'night' ? [8, 12, 22] : [24, 34, 48];
    landLo = mixRgb(landLo, wet, rt);
    landHi = mixRgb(landHi, wet, rt);
  }

  return {
    mode: m,
    lakeSW, lakeNE, lakeShallow,
    landLo, landHi,
    contourMin, contourMaj,
    borderCol, borderOuter,
    roadCol, railCol, shoreCol,
    labelLand, labelLake,
    detailOpacity: 1.0 - fogDensity * 0.45,
  };
}

// Crisp 5x7 pixel-art bitmap string renderer (zero font dependency, 100% deterministic)
function drawPixelLabel(ctx2d, text, cx, cy, pxSize, fillStyle) {
  const charStep = 7 * pxSize; // 5px glyph + 2px crisp tracking
  const totalW = text.length * charStep - 2 * pxSize;
  const x0 = Math.round(cx - totalW * 0.5);
  const y0 = Math.round(cy - 3.5 * pxSize);

  ctx2d.fillStyle = fillStyle;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const glyph = PIXEL_FONT_5X7[ch];
    if (!glyph) continue;
    const gx = x0 + i * charStep;
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      if (!bits) continue;
      const py = y0 + row * pxSize;
      for (let col = 0; col < 5; col++) {
        if (bits & (16 >> col)) {
          ctx2d.fillRect(gx + col * pxSize, py, pxSize, pxSize);
        }
      }
    }
  }
}

// ============================================================================
// Main Renderer Factory
// ============================================================================

export function createSurroundingsRenderer(_opts = {}) {
  let maskReady = false;
  let sdfDm = null; // Int16Array(SDF_W * SDF_H), signed decimeters (<0 inside Kilchberg flat surface, >0 outside)
  let safeAABB = null;

  const sourceImages = Object.create(null);
  const activeWeatherKeyByMode = Object.create(null);

  const FIT_LRU_MAX = 12;
  const fitLru = new Map();
  const paletteCache = new Map();
  const chunkCache = new Map();
  const emptyChunkKeys = new Set();
  const chunkCanvasPool = [];
  let chunkCacheKey = '';
  let idleCtx = null;

  let lastSkipped = false;
  let lastDrawMs = 0;
  let lastBuildMs = 0;
  let activeLod = 'skipped';
  let lastVisibleChunks = 0;
  let lastBuiltChunks = 0;
  let lastPendingChunks = 0;

  function getCachedPalette(m, wNorm, stateKey) {
    let pal = paletteCache.get(stateKey);
    if (!pal) {
      pal = buildCartoPalette(m, wNorm);
      if (paletteCache.size >= 16) paletteCache.clear();
      paletteCache.set(stateKey, pal);
    }
    return pal;
  }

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
    paletteCache.clear();
    for (const v of chunkCache.values()) {
      if (v && v.canvas) releaseChunkCanvas(v.canvas);
    }
    chunkCache.clear();
    emptyChunkKeys.clear();
    chunkCacheKey = '';
    idleCtx = null;
    lastPendingChunks = 0;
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
  // Clean Flat Top-Lip Surface Mask (100% Cliff & Aquarium Cutaway Removal)
  // --------------------------------------------------------------------------
  function initSurfaceMask(dayOverviewImg, depthMgr = null, _animData = null, sharedHalfDay = null) {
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

    const masks = (depthMgr && typeof depthMgr.getMasks === 'function') ? depthMgr.getMasks() : null;
    const occMask = masks && masks.occMask ? masks.occMask : null;
    const occW = masks && masks.occW ? masks.occW : 0;
    const occH = masks && masks.occH ? masks.occH : 0;
    const hasOcc = !!(occMask && occW > 0 && occH > 0);

    function isOccAt(x, y) {
      if (!hasOcc) return false;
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
      const isSunlitCliff = g <= r + 8 && b <= g + 12 && r <= 215
        && (r - b) >= -12 && (r - b) <= 78 && (g - b) <= 32;
      return isDropShadow || isShadowedCliff || isSunlitCliff;
    }

    const total = SDF_W * SDF_H;
    const fg = new Uint8Array(total);

    // 1. Foreground vs sky-void classification per row
    for (let y = 0; y < SDF_H; y++) {
      const v = (y + 0.5) / SDF_H;
      if (v < 0.032 || v > 0.975) continue;
      const refX = v >= 0.48 ? 12 : (SDF_W - 13);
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
        if (diff > 20) fg[rowOff + x] = 1;
      }
    }

    // 2. Trim SW geological strata cliff wall (u in [0.022, 0.316]) using occMask hard-stop + 7-tap median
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
        if (fg[y * SDF_W + x] === 1) { botY = y; break; }
      }
      if (botY < 0) continue;

      let y = botY;
      let walked = 0;
      let nonCliffRun = 0;
      let hitOcc = false;
      while (y >= 0 && walked < maxStrataWalk) {
        const vRow = (y + 0.5) / SDF_H;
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
      rawLipY[x] = hitOcc ? y : Math.max(0, Math.min(botY, y + nonCliffRun - 2));
    }

    const medBuf = [];
    for (let x = 0; x < SDF_W; x++) {
      const u = (x + 0.5) / SDF_W;
      if (u < 0.022 || u > 0.316 || rawLipY[x] < 0) continue;
      medBuf.length = 0;
      for (let k = -3; k <= 3; k++) {
        const nx = x + k;
        if (nx >= 0 && nx < SDF_W && rawLipY[nx] >= 0) medBuf.push(rawLipY[nx]);
      }
      medBuf.sort((a, b) => a - b);
      let lipY = medBuf[medBuf.length >> 1];
      if (maxOccY[x] >= 0) {
        // Cap narrow 1-2px downward tree-trunk spikes so the flat border stays clean
        if (maxOccY[x] > lipY) lipY = Math.min(maxOccY[x], lipY + 2);
      } else if (rawLipY[x] < lipY) {
        lipY = rawLipY[x];
      }
      for (let y = lipY + 1; y < SDF_H; y++) fg[y * SDF_W + x] = 0;
    }

    // 2a. Trim concave W/NW cliff walls
    const wConcX0 = Math.max(1, Math.floor(0.022 * SDF_W));
    const wConcX1 = Math.min(SDF_W - 1, Math.ceil(0.220 * SDF_W));
    const wConcY0 = Math.max(1, Math.floor(0.220 * SDF_H));
    const wConcY1 = Math.min(SDF_H - 2, Math.ceil(0.650 * SDF_H));
    for (let y = wConcY0; y <= wConcY1; y++) {
      const rowOff = y * SDF_W;
      let x = wConcX0;
      while (x <= wConcX1) {
        if (fg[rowOff + x - 1] === 0 && fg[rowOff + x] === 1 && !isOccAt(x, y)) {
          const startX = x;
          let trimmedAny = false;
          for (let steps = 0; steps < 28 && x <= wConcX1; steps++, x++) {
            if (isOccAt(x, y) || fg[rowOff + x] === 0) break;
            const idx = (rowOff + x) * 4;
            if (isCliffColor(rgba[idx], rgba[idx + 1], rgba[idx + 2])) {
              fg[rowOff + x] = 0;
              trimmedAny = true;
            } else break;
          }
          if (trimmedAny && x <= wConcX1 && fg[rowOff + x] === 1 && !isOccAt(x, y)) {
            fg[rowOff + x] = 0;
            x++;
          }
          if (x === startX) x++;
        } else x++;
      }
    }
    for (let x = wConcX0; x <= wConcX1; x++) {
      let y = wConcY1;
      while (y >= wConcY0) {
        if (fg[(y + 1) * SDF_W + x] === 0 && fg[y * SDF_W + x] === 1 && !isOccAt(x, y)) {
          const startY = y;
          let trimmedAny = false;
          for (let steps = 0; steps < 24 && y >= wConcY0; steps++, y--) {
            if (isOccAt(x, y) || fg[y * SDF_W + x] === 0) break;
            const idx = (y * SDF_W + x) * 4;
            if (isCliffColor(rgba[idx], rgba[idx + 1], rgba[idx + 2])) {
              fg[y * SDF_W + x] = 0;
              trimmedAny = true;
            } else break;
          }
          if (trimmedAny && y >= wConcY0 && fg[y * SDF_W + x] === 1 && !isOccAt(x, y)) {
            fg[y * SDF_W + x] = 0;
            y--;
          }
          if (y === startY) y--;
        } else y--;
      }
    }

    // 2b. Trim NE shadowed cliff face beside Alte Landstrasse NE exit
    const neAlteX0 = Math.floor(0.870 * SDF_W);
    const neAlteX1 = Math.min(SDF_W - 1, Math.ceil(0.885 * SDF_W));
    const neAlteY0 = Math.floor(0.175 * SDF_H);
    const neAlteY1 = Math.min(SDF_H - 1, Math.ceil(0.200 * SDF_H));
    for (let y = neAlteY0; y <= neAlteY1; y++) {
      const rowOff = y * SDF_W;
      let rightX = -1;
      for (let x = neAlteX1; x >= neAlteX0; x--) {
        if (fg[rowOff + x] === 1) { rightX = x; break; }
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
        } else break;
      }
      if (trimmedAny && x >= neAlteX0 && !isOccAt(x, y)) fg[rowOff + x] = 0;
    }

    // 2c. Trim NE shoreline brown-striped cliff & vertical turquoise lake cutaway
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
        if (u >= 0.9375 || v >= 0.281) fg[y * SDF_W + x] = 0;
      }
    }

    // 3. Trim Lake Zurich vertical aquarium cutaway cleanly inside flat water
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
        for (let y = cutY + 1; y < SDF_H; y++) fg[y * SDF_W + x] = 0;
      }
    }

    // 4. Keep only main connected Kilchberg surface component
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

      // 4b. Seal all interior holes (e.g. dark blue-grey building windows on Lindt whose RGB
      // matched the sky-void reference within diff <= 20) by flood-filling exterior fg===0 from borders.
      const ext = new Uint8Array(total);
      head = 0;
      tail = 0;
      const pushExt = (idx) => {
        if (fg[idx] === 0 && ext[idx] === 0) {
          ext[idx] = 1;
          q[tail++] = idx;
        }
      };
      for (let x = 0; x < SDF_W; x++) {
        pushExt(x);
        pushExt((SDF_H - 1) * SDF_W + x);
      }
      for (let y = 0; y < SDF_H; y++) {
        pushExt(y * SDF_W);
        pushExt(y * SDF_W + (SDF_W - 1));
      }
      while (head < tail) {
        const idx = q[head++];
        const x = idx % SDF_W;
        const y = (idx - x) / SDF_W;
        if (x > 0) pushExt(idx - 1);
        if (x + 1 < SDF_W) pushExt(idx + 1);
        if (y > 0) pushExt(idx - SDF_W);
        if (y + 1 < SDF_H) pushExt(idx + SDF_W);
      }
      for (let i = 0; i < total; i++) {
        if (ext[i] === 0) fg[i] = 1;
      }
    }

    sdfDm = computeAnisotropicSdfDecimeters(fg, SDF_W, SDF_H, SDF_DX_M, SDF_DY_M);
    safeAABB = computeInscribedSafeAABBFromSdf(sdfDm, SDF_W, SDF_H, Math.round(SAFE_DIST_IN_M * 10));
    clearCaches();
    maskReady = true;
    return true;
  }

  // --------------------------------------------------------------------------
  // Crisp Flat Pixel Evaluator (Seamless Lake Zurich + Swiss Cartographic Land)
  // --------------------------------------------------------------------------
  function evalPixel(u, v, dM, px, py, pal, lineHalfM, out) {
    const bayer = BAYER_4X4[((py & 3) << 2) | (px & 3)];
    const shV = shoreVAtU(u);
    const lakeDepthV = v - shV; // > 0 on Lake Zurich side, <= 0 on land side

    // 1. Lake Zurich flat seamless continuation (zero aquarium wall, zero blur)
    if (lakeDepthV > 0) {
      const ut = clamp01((u - 0.35) / 0.55);
      let r = pal.lakeSW[0] + (pal.lakeNE[0] - pal.lakeSW[0]) * ut;
      let g = pal.lakeSW[1] + (pal.lakeNE[1] - pal.lakeSW[1]) * ut;
      let b = pal.lakeSW[2] + (pal.lakeNE[2] - pal.lakeSW[2]) * ut;

      // Subtle shallow-water coastal continuation along neighboring Rüschlikon / Wollishofen coast
      if (lakeDepthV < 0.004 && (u < 0.31 || u > 0.945)) {
        r += (pal.shoreCol[0] - r) * 0.60;
        g += (pal.shoreCol[1] - g) * 0.60;
        b += (pal.shoreCol[2] - b) * 0.60;
      } else if (lakeDepthV < 0.032 && (u < 0.315 || u > 0.940)) {
        const shT = clamp01(1.0 - (lakeDepthV - 0.004) / 0.028);
        const sStep = Math.floor(shT * 3);
        const sQ = (sStep + ((shT * 3 - sStep) > bayer ? 1 : 0)) / 3;
        const shMix = sQ * 0.55;
        r += (pal.lakeShallow[0] - r) * shMix;
        g += (pal.lakeShallow[1] - g) * shMix;
        b += (pal.lakeShallow[2] - b) * shMix;
      } else {
        // Calm offshore depth deepening via 4x4 Bayer ordered dithering
        const offT = clamp01((lakeDepthV - 0.09) * 1.15);
        const dStep = Math.floor(offT * 5);
        const qOff = (dStep + ((offT * 5 - dStep) > bayer ? 1 : 0)) / 5;
        const dim = 1.0 - qOff * 0.16;
        r *= dim;
        g *= dim;
        b *= dim;
      }

      // Fine 1px horizontal pixel-art water ripples (sparse 3px dashes, never blocky)
      if ((py & 3) === 1) {
        const dashCell = px >> 2;
        const h = hash2i(dashCell, py >> 2, 73);
        if (h > 0.935 && (px & 3) < 3) {
          r += 5;
          g += 8;
          b += 9;
        }
      }

      out[0] = clampByte(r);
      out[1] = clampByte(g);
      out[2] = clampByte(b);
      return;
    }

    // 2. Flat Swiss Cartographic Land Surroundings
    const wxM = u * WORLD_W_M;
    const wyM = v * WORLD_H_M_ISO;
    const ridgeDist = Math.max(0, -lakeDepthV) * 1450;
    const elevM = ridgeDist * 0.14
      + valueNoise2(wxM * 0.0014, wyM * 0.0014, 19) * 34
      + valueNoise2(wxM * 0.0038, wyM * 0.0038, 41) * 12;

    // Subtle elevation-tinted base quantized via 4x4 Bayer dithering
    const eNorm = clamp01(elevM / 170);
    const eSteps = 8;
    const eScaled = eNorm * eSteps;
    const eFloor = Math.floor(eScaled);
    const eQ = (eFloor + ((eScaled - eFloor) > bayer ? 1 : 0)) / eSteps;

    let r = pal.landLo[0] + (pal.landHi[0] - pal.landLo[0]) * eQ;
    let g = pal.landLo[1] + (pal.landHi[1] - pal.landLo[1]) * eQ;
    let b = pal.landLo[2] + (pal.landHi[2] - pal.landLo[2]) * eQ;

    // Gentle radial edge darkening toward far outer viewport via Bayer dithering
    const rad = Math.hypot((u - 0.50) * 1.15, (v - 0.48) * 1.35);
    const vig = clamp01((rad - 0.48) * 0.65);
    const vSteps = 5;
    const vScaled = vig * vSteps;
    const vFloor = Math.floor(vScaled);
    const vQ = (vFloor + ((vScaled - vFloor) > bayer ? 1 : 0)) / vSteps;
    const vigMul = 1.0 - vQ * 0.22;
    r *= vigMul;
    g *= vigMul;
    b *= vigMul;

    const detVis = clamp01(1.0 - (dM - 260) / 680) * pal.detailOpacity;

    // 2a. Crisp Swiss topographic elevation contour lines (20m minor, 100m index)
    if (dM > lineHalfM * 2.2 && detVis > bayer * 0.85) {
      const c20 = Math.abs((((elevM % 20) + 30) % 20) - 10);
      const c100 = Math.abs((((elevM % 100) + 150) % 100) - 50);
      const isMaj = c100 < (lineHalfM * 0.44);
      const isMin = !isMaj && c20 < (lineHalfM * 0.26);
      if (isMaj) {
        const mix = 0.50 * detVis;
        r += (pal.contourMaj[0] - r) * mix;
        g += (pal.contourMaj[1] - g) * mix;
        b += (pal.contourMaj[2] - b) * mix;
      } else if (isMin) {
        const mix = 0.30 * detVis;
        r += (pal.contourMin[0] - r) * mix;
        g += (pal.contourMin[1] - g) * mix;
        b += (pal.contourMin[2] - b) * mix;
      }
    }

    // 2b. Refined continuing Swiss road/rail stubs fading gracefully over ~140m
    if (dM > lineHalfM * 1.6 && dM < 175 && detVis > bayer * 0.85) {
      const roadFade = clamp01(1.0 - (dM - 25) / 145);
      for (let i = 0; i < CORRIDORS.length; i++) {
        const c = CORRIDORS[i];
        const rx = wxM - c.x0;
        const ry = wyM - c.y0;
        const lat = Math.abs(rx * c.nx + ry * c.ny);
        const hw = Math.min(c.halfW, Math.max(lineHalfM * 0.85, c.halfW * 0.65));
        if (lat < hw) {
          const along = rx * c.ux + ry * c.uy;
          const isRailTick = c.type === 'rail' && ((((along % 12) + 12) % 12) < 4);
          const col = (c.type === 'rail' && !isRailTick) ? pal.railCol : pal.roadCol;
          const mix = (c.type === 'highway' ? 0.52 : 0.40) * roadFade * pal.detailOpacity;
          r += (col[0] - r) * mix;
          g += (col[1] - g) * mix;
          b += (col[2] - b) * mix;
          break;
        }
      }
    }

    // 2c. Clean Swiss municipal border line right along Kilchberg's flat land edge
    const bInner = lineHalfM * 1.25;
    const bOuter = lineHalfM * 2.45;
    if (dM >= 0 && dM < bOuter) {
      if (dM < bInner) {
        const dash = (Math.floor((wxM + wyM) / 14) & 3) !== 3;
        const col = dash ? pal.borderCol : pal.borderOuter;
        const mix = dash ? 0.80 : 0.45;
        r += (col[0] - r) * mix;
        g += (col[1] - g) * mix;
        b += (col[2] - b) * mix;
      } else {
        r += (pal.borderOuter[0] - r) * 0.34;
        g += (pal.borderOuter[1] - g) * 0.34;
        b += (pal.borderOuter[2] - b) * 0.34;
      }
    }

    out[0] = clampByte(r);
    out[1] = clampByte(g);
    out[2] = clampByte(b);
  }

  // --------------------------------------------------------------------------
  // Pre-rendered Fit Canvas (overview zoom only)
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
    const pal = buildCartoPalette(mode, wNorm);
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
        evalPixel(u, v, Math.max(0, dM), x, y, pal, 2.4, rgb);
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
  // Crisp High-Zoom Chunk Builder (zero blur, LOD-aware 1px line widths)
  // --------------------------------------------------------------------------
  function buildChunk(lod, cx, cy, worldW, worldH, pal) {
    const isHigh = lod === 'high';
    const chunkWorldPx = isHigh ? 512 : 1024;
    const lineHalfM = isHigh ? 0.45 : 0.85;

    const u0 = (cx * chunkWorldPx) / worldW;
    const u1 = ((cx + 1) * chunkWorldPx) / worldW;
    const v0 = (cy * chunkWorldPx) / worldH;
    const v1 = ((cy + 1) * chunkWorldPx) / worldH;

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
        evalPixel(u, v, Math.max(0, dM), basePx + x, py, pal, lineHalfM, rgb);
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

  function drawLabels(ctx2d, ox, oy, ww, wh, sc, cssScale, dpr, vw, vh, pal) {
    if (cssScale > 0.36) return;
    const basePx = cssScale < 0.18 ? 2 : 3;
    const pxSize = Math.max(1, Math.round(basePx * dpr));
    for (let i = 0; i < MAP_LABELS.length; i++) {
      const lbl = MAP_LABELS[i];
      const sx = ox + lbl.u * ww * sc;
      const sy = oy + lbl.v * wh * sc;
      if (sx < -220 * dpr || sx > vw + 220 * dpr || sy < -40 * dpr || sy > vh + 40 * dpr) continue;
      drawPixelLabel(
        ctx2d,
        lbl.text,
        sx,
        sy,
        pxSize,
        lbl.kind === 'lake' ? pal.labelLake : pal.labelLand
      );
    }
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

  function idleBuild(budgetMs = 8) {
    if (!maskReady || !idleCtx || !idleCtx.queue || idleCtx.queue.length === 0) return false;
    if (idleCtx.stateKey !== chunkCacheKey) {
      idleCtx = null;
      return false;
    }
    const tStart = typeof performance !== 'undefined' ? performance.now() : 0;
    const limit = Math.max(1, Number.isFinite(budgetMs) ? budgetMs : 8);
    const { lod, ww, wh, m, wNorm, stateKey, queue } = idleCtx;
    const pal = getCachedPalette(m, wNorm, stateKey);
    let builtAny = false;

    while (queue.length > 0) {
      const item = queue.shift();
      if (!item || emptyChunkKeys.has(item.cKey) || chunkCache.has(item.cKey)) continue;
      const bt0 = typeof performance !== 'undefined' ? performance.now() : 0;
      const chunk = buildChunk(lod, item.cx, item.cy, ww, wh, pal);
      if (chunk.empty) {
        emptyChunkKeys.add(item.cKey);
      } else {
        lruSet(item.cKey, chunk);
        builtAny = true;
        lastBuildMs = typeof performance !== 'undefined' ? (performance.now() - bt0) : 0;
      }
      if (typeof performance !== 'undefined' && (performance.now() - tStart) >= limit) {
        break;
      }
    }
    return builtAny;
  }

  function draw(ctx2d, cam, viewW, viewH, worldW, worldH, mode, weatherSnap, drawOpts = null) {
    if (!ctx2d || !cam) return false;

    let ox = cam.offsetX;
    let oy = cam.offsetY;
    let sc = cam.scale;
    const dpr = (cam.dpr && cam.dpr > 0) ? cam.dpr : 1;
    const cssScale = sc / dpr;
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
      lastPendingChunks = 0;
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
      lastPendingChunks = 0;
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
    lastPendingChunks = 0;

    const prevSmooth = ctx2d.imageSmoothingEnabled;
    ctx2d.imageSmoothingEnabled = false;
    const pal = getCachedPalette(m, wNorm, stateKey);

    // Gate Fit vs chunk LOD by CSS zoom so mobile dpr=2 at 0.1x uses the single cached fitCanvas
    if (cssScale < FIT_LOD_MAX_SCALE) {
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
      const lod = cssScale >= 0.55 ? 'high' : 'med';
      activeLod = lod;
      if (chunkCacheKey !== stateKey) {
        for (const v of chunkCache.values()) {
          if (v && v.canvas) releaseChunkCanvas(v.canvas);
        }
        chunkCache.clear();
        chunkCacheKey = stateKey;
        idleCtx = null;
      }

      const syncBuild = !!(
        (drawOpts && drawOpts.syncBuild)
        || (typeof location !== 'undefined' && location.search && /[?&]t=/.test(location.search))
      );
      const deferBuild = !syncBuild && !!((drawOpts && drawOpts.deferBuild) || cam.moving);

      const chunkWorldPx = lod === 'high' ? 512 : 1024;
      const cx0 = Math.floor((vu0 * ww) / chunkWorldPx);
      const cx1 = Math.floor((vu1 * ww) / chunkWorldPx);
      const cy0 = Math.floor((vv0 * wh) / chunkWorldPx);
      const cy1 = Math.floor((vv1 * wh) / chunkWorldPx);
      const vcx = (cx0 + cx1) * 0.5;
      const vcy = (cy0 + cy1) * 0.5;

      const visChunks = [];
      const missing = [];

      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const cKey = `${lod}:${cx}:${cy}`;
          if (emptyChunkKeys.has(cKey)) continue;
          const chunk = lruGet(cKey);
          if (chunk) {
            if (!chunk.empty && chunk.canvas) visChunks.push({ cx, cy, chunk });
          } else {
            missing.push({ cKey, cx, cy, d: Math.hypot(cx - vcx, cy - vcy) });
          }
        }
      }

      if (missing.length > 0) {
        missing.sort((a, b) => a.d - b.d);
        if (syncBuild) {
          for (let i = 0; i < missing.length; i++) {
            const item = missing[i];
            const bt0 = typeof performance !== 'undefined' ? performance.now() : 0;
            const chunk = buildChunk(lod, item.cx, item.cy, ww, wh, pal);
            if (chunk.empty) {
              emptyChunkKeys.add(item.cKey);
            } else {
              lruSet(item.cKey, chunk);
              visChunks.push({ cx: item.cx, cy: item.cy, chunk });
              lastBuiltChunks++;
              lastBuildMs = typeof performance !== 'undefined' ? (performance.now() - bt0) : 0;
            }
          }
          missing.length = 0;
        } else if (!deferBuild) {
          // Stationary interactive frame: build at most 1 chunk/frame (<= 4ms budget) to stay 60fps
          const frameBudgetMs = (drawOpts && Number.isFinite(drawOpts.buildBudgetMs))
            ? drawOpts.buildBudgetMs
            : 4;
          const bStart = typeof performance !== 'undefined' ? performance.now() : 0;
          let idx = 0;
          while (idx < missing.length && lastBuiltChunks < 1) {
            const item = missing[idx++];
            const bt0 = typeof performance !== 'undefined' ? performance.now() : 0;
            const chunk = buildChunk(lod, item.cx, item.cy, ww, wh, pal);
            if (chunk.empty) {
              emptyChunkKeys.add(item.cKey);
            } else {
              lruSet(item.cKey, chunk);
              visChunks.push({ cx: item.cx, cy: item.cy, chunk });
              lastBuiltChunks++;
              lastBuildMs = typeof performance !== 'undefined' ? (performance.now() - bt0) : 0;
            }
            if (typeof performance !== 'undefined' && (performance.now() - bStart) >= frameBudgetMs) {
              break;
            }
          }
          if (idx > 0) missing.splice(0, idx);
        }
      }

      lastPendingChunks = missing.length;

      // Zero-cost fallback ONLY for actually-missing chunks, clipped strictly to each
      // missing chunk rect (never drawn when missing.length === 0 or over cached chunks).
      if (missing.length > 0) {
        const fallbackFit = fitLru.get(stateKey) || ensureFitCanvas(m, wNorm);
        if (fallbackFit) {
          const fw = fallbackFit.width;
          const fh = fallbackFit.height;
          ctx2d.imageSmoothingEnabled = true;
          for (let i = 0; i < missing.length; i++) {
            const { cx, cy } = missing[i];
            const cu0 = (cx * chunkWorldPx) / ww;
            const cu1 = ((cx + 1) * chunkWorldPx) / ww;
            const cv0 = (cy * chunkWorldPx) / wh;
            const cv1 = ((cy + 1) * chunkWorldPx) / wh;
            const sx0 = ((cu0 - EXT_U0) / EXT_DU) * fw;
            const sy0 = ((cv0 - EXT_V0) / EXT_DV) * fh;
            const sw = ((cu1 - cu0) / EXT_DU) * fw;
            const sh = ((cv1 - cv0) / EXT_DV) * fh;
            if (sx0 + sw <= 0 || sy0 + sh <= 0 || sx0 >= fw || sy0 >= fh) continue;
            const x0 = Math.floor(ox + cx * chunkWorldPx * sc);
            const y0 = Math.floor(oy + cy * chunkWorldPx * sc);
            const x1 = Math.floor(ox + (cx + 1) * chunkWorldPx * sc);
            const y1 = Math.floor(oy + (cy + 1) * chunkWorldPx * sc);
            ctx2d.drawImage(
              fallbackFit,
              sx0, sy0, sw, sh,
              x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)
            );
          }
          ctx2d.imageSmoothingEnabled = false;
        }
      }

      for (let i = 0; i < visChunks.length; i++) {
        const { cx, cy, chunk } = visChunks[i];
        lastVisibleChunks++;
        const x0 = Math.floor(ox + cx * chunkWorldPx * sc);
        const y0 = Math.floor(oy + cy * chunkWorldPx * sc);
        const x1 = Math.floor(ox + (cx + 1) * chunkWorldPx * sc);
        const y1 = Math.floor(oy + (cy + 1) * chunkWorldPx * sc);
        ctx2d.drawImage(chunk.canvas, x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
      }

      // Queue remaining visible chunks + 1-chunk prefetch ring for idleBuild()
      if (!syncBuild) {
        const queue = missing.slice();
        for (let cy = cy0 - 1; cy <= cy1 + 1; cy++) {
          for (let cx = cx0 - 1; cx <= cx1 + 1; cx++) {
            if (cx >= cx0 && cx <= cx1 && cy >= cy0 && cy <= cy1) continue;
            const cKey = `${lod}:${cx}:${cy}`;
            if (emptyChunkKeys.has(cKey) || chunkCache.has(cKey)) continue;
            queue.push({ cKey, cx, cy, d: 100 + Math.hypot(cx - vcx, cy - vcy) });
          }
        }
        idleCtx = queue.length > 0 ? { lod, ww, wh, m, wNorm, stateKey, queue } : null;
      }
    }

    ctx2d.imageSmoothingEnabled = prevSmooth;

    drawLabels(ctx2d, ox, oy, ww, wh, sc, cssScale, dpr, vw, vh, pal);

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
      cachedModes: Object.keys(activeWeatherKeyByMode),
      activeWeatherKeyByMode: { ...activeWeatherKeyByMode },
      lastSkipped,
      lastDrawMs,
      safeAABB: safeAABB ? { ...safeAABB } : null,
      bounds: KILCHBERG_BOUNDS_POLY,
      extDomain: { u0: EXT_U0, u1: EXT_U1, v0: EXT_V0, v1: EXT_V1 },
      architecture: 'flat-crisp-swisstopo',
      blurTransitionM: 0,
      cliffMasked: true,
      sdfResolution: { w: SDF_W, h: SDF_H, mpp: 1.76 },
      activeLod,
      collarChunksCached: chunkCache.size,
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
