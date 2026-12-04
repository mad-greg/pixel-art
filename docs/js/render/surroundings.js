/**
 * Blurred fake-continuation surroundings renderer & strict Kilchberg surface bounds.
 *
 * Eliminates the abrupt floating-cutout edge of the Kilchberg diorama by generating
 * one cached, deterministic offscreen RGBA overlay per lighting mode ('day', 'sunset',
 * 'night') with optional seasonal/weather tint modulation:
 *   - Transparent (alpha = 0) inside Kilchberg's exact surface mask so 100% of crisp
 *     pixel art, buildings, landmarks, and HD tiles remain bit-for-bit untouched.
 *   - Narrow smoothstep feather across the surface lip (distIn in [0, 4] mask px).
 *   - Opaque (alpha = 255) outside Kilchberg covering both the 43.9% baked void /
 *     cutaway walls and extended world space [-0.45, 1.45] x [-0.65, 1.65].
 *   - Seeded via inward-reflected sampling from the active overview image +
 *     geographic continuation (SE Lake Zurich + Goldkueste, NE Wollishofen,
 *     NW/N Adliswil/Zimmerberg, SW Rueschlikon) + deterministic 3-pass separable
 *     box blur (100% deterministic, no PRNG, no canvas filter).
 *   - O(1) interior safeAABB early-out when viewport is strictly inside Kilchberg.
 */

// Verified 14-vertex Kilchberg surface polygon in normalized UV space (clockwise, +u right, +v down).
// Contains 100% of all 1,887 buildings, 16 landmarks, and 2,101 ship waypoints.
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

const EXT_U0 = -0.45;
const EXT_U1 = 1.45;
const EXT_V0 = -0.65;
const EXT_V1 = 1.65;
const EXT_DU = EXT_U1 - EXT_U0;
const EXT_DV = EXT_V1 - EXT_V0;

const BUF_W = 640;
const BUF_H = 340;
const OUT_W = 1280;
const OUT_H = 680;

const BLUR_RADIUS = 7;
const BLUR_PASSES = 3;
const FEATHER_PX = 4;
const SAFE_DIST_PX = 6;

const SQRT2 = Math.SQRT2;
const EDGE_EPS = 1e-9;
const INWARD_NUDGE = 1e-6;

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

/**
 * Exact point-in-polygon test against KILCHBERG_BOUNDS_POLY.
 * Treats boundary edges and vertices as inside.
 */
export function isInsideKilchberg(u, v) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) return false;

  // Exact boundary / vertex inclusion check
  for (let i = 0, j = POLY_LEN - 1; i < POLY_LEN; j = i++) {
    const a = KILCHBERG_BOUNDS_POLY[j];
    const b = KILCHBERG_BOUNDS_POLY[i];
    const proj = projectPointToSegment(u, v, a[0], a[1], b[0], b[1]);
    if (proj.dist <= EDGE_EPS) return true;
  }

  // Standard even-odd ray-casting test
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

/**
 * Projects any UV point outside KILCHBERG_BOUNDS_POLY onto the nearest point
 * on the 14 polygon edges with a tiny inward nudge so isInsideKilchberg(u, v)
 * is guaranteed true.
 */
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

  // Compute inward unit normal for clockwise polygon in (+u right, +v down) UV coords: (-ey, ex)
  const ex = bestBx - bestAx;
  const ey = bestBy - bestAy;
  const eLen = Math.hypot(ex, ey) || 1;
  const inX = -ey / eLen;
  const inY = ex / eLen;

  let pu = bestX + inX * INWARD_NUDGE;
  let pv = bestY + inY * INWARD_NUDGE;
  if (!isInsideKilchberg(pu, pv)) {
    // Fallback nudge toward polygon centroid (handles sharp vertices)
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

/**
 * Deterministic 3-pass separable box blur over interleaved RGB Float32 buffers.
 * Fully deterministic without canvas filter APIs or PRNG calls.
 */
function boxBlurRgb3Pass(rBuf, gBuf, bBuf, w, h, radius, passes) {
  const tmpR = new Float32Array(w * h);
  const tmpG = new Float32Array(w * h);
  const tmpB = new Float32Array(w * h);
  const invSpan = 1 / (radius * 2 + 1);

  for (let p = 0; p < passes; p++) {
    // Horizontal pass: src -> tmp
    for (let y = 0; y < h; y++) {
      const rowOff = y * w;
      let sumR = rBuf[rowOff] * (radius + 1);
      let sumG = gBuf[rowOff] * (radius + 1);
      let sumB = bBuf[rowOff] * (radius + 1);
      for (let i = 1; i <= radius; i++) {
        const idx = rowOff + Math.min(w - 1, i);
        sumR += rBuf[idx];
        sumG += gBuf[idx];
        sumB += bBuf[idx];
      }
      for (let x = 0; x < w; x++) {
        const outIdx = rowOff + x;
        tmpR[outIdx] = sumR * invSpan;
        tmpG[outIdx] = sumG * invSpan;
        tmpB[outIdx] = sumB * invSpan;

        const addX = Math.min(w - 1, x + radius + 1);
        const subX = Math.max(0, x - radius);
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
        const idx = Math.min(h - 1, i) * w + x;
        sumR += tmpR[idx];
        sumG += tmpG[idx];
        sumB += tmpB[idx];
      }
      for (let y = 0; y < h; y++) {
        const outIdx = y * w + x;
        rBuf[outIdx] = sumR * invSpan;
        gBuf[outIdx] = sumG * invSpan;
        bBuf[outIdx] = sumB * invSpan;

        const addY = Math.min(h - 1, y + radius + 1);
        const subY = Math.max(0, y - radius);
        const addIdx = addY * w + x;
        const subIdx = subY * w + x;
        sumR += tmpR[addIdx] - tmpR[subIdx];
        sumG += tmpG[addIdx] - tmpG[subIdx];
        sumB += tmpB[addIdx] - tmpB[subIdx];
      }
    }
  }
}

/**
 * Finds the largest axis-aligned rectangle strictly inscribed inside { distIn >= SAFE_DIST_PX }.
 * Guarantees O(1) viewport early-out never skips a frame that touches any non-zero alpha pixel.
 */
function computeInscribedSafeAABB(distIn, w, h, minDistPx) {
  const heights = new Int32Array(w);
  const stack = new Int32Array(w + 1);
  let bestArea = 0;
  let bestX0 = 0;
  let bestY0 = 0;
  let bestX1 = 0;
  let bestY1 = 0;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      heights[x] = distIn[rowOff + x] >= minDistPx ? heights[x] + 1 : 0;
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
    u0: EXT_U0 + (bestX0 / w) * EXT_DU,
    u1: EXT_U0 + (bestX1 / w) * EXT_DU,
    v0: EXT_V0 + (bestY0 / h) * EXT_DV,
    v1: EXT_V0 + (bestY1 / h) * EXT_DV,
  };
}

export function createSurroundingsRenderer(opts = {}) {
  const subX0 = Math.round(((0 - EXT_U0) / EXT_DU) * BUF_W);
  const subX1 = Math.round(((1 - EXT_U0) / EXT_DU) * BUF_W);
  const subY0 = Math.round(((0 - EXT_V0) / EXT_DV) * BUF_H);
  const subY1 = Math.round(((1 - EXT_V0) / EXT_DV) * BUF_H);
  const subW = Math.max(1, subX1 - subX0);
  const subH = Math.max(1, subY1 - subY0);

  let maskReady = false;
  let surfaceMask = null;
  let nearestSrcX = null;
  let nearestSrcY = null;
  let distOut = null;
  let distIn = null;
  let safeAABB = null;

  // Bounded cache: at most 1 canvas per lighting mode ('day' | 'sunset' | 'night')
  const cache = Object.create(null);
  const sourceImages = Object.create(null);
  const activeWeatherKeyByMode = Object.create(null);

  let lastSkipped = false;
  let lastDrawMs = 0;

  let scratchCanvas = null;
  let scratchCtx = null;

  function ensureScratch() {
    if (!scratchCanvas) {
      scratchCanvas = makeCanvas(BUF_W, BUF_H);
      if (scratchCanvas) {
        scratchCtx = scratchCanvas.getContext('2d', { willReadFrequently: true });
      }
    }
    return !!(scratchCanvas && scratchCtx);
  }

  function initSurfaceMask(dayOverviewImg) {
    if (!isImageReady(dayOverviewImg)) return false;
    if (!ensureScratch()) return false;

    scratchCtx.clearRect(0, 0, BUF_W, BUF_H);
    scratchCtx.imageSmoothingEnabled = true;
    scratchCtx.drawImage(dayOverviewImg, subX0, subY0, subW, subH);
    const rgba = scratchCtx.getImageData(0, 0, BUF_W, BUF_H).data;

    const total = BUF_W * BUF_H;
    const fg = new Uint8Array(total);

    // 1. Foreground vs baked sky-void classification per row
    const refX = Math.min(subX1 - 1, Math.max(subX0, subX1 - 2));
    for (let y = subY0; y < subY1; y++) {
      const v = (y - subY0 + 0.5) / subH;
      if (v < 0.03 || v > 0.975) continue; // mask out top/bottom legend rows

      const refIdx = (y * BUF_W + refX) * 4;
      const br = rgba[refIdx];
      const bg = rgba[refIdx + 1];
      const bb = rgba[refIdx + 2];

      const rowOff = y * BUF_W;
      for (let x = subX0; x < subX1; x++) {
        const idx = (rowOff + x) * 4;
        const diff = Math.abs(rgba[idx] - br)
          + Math.abs(rgba[idx + 1] - bg)
          + Math.abs(rgba[idx + 2] - bb);
        if (diff > 20) {
          fg[rowOff + x] = 1;
        }
      }
    }

    // 2. Trim SW geological strata cliff wall (u < 0.345) with 7-tap median filter
    const rawLipY = new Int16Array(BUF_W);
    rawLipY.fill(-1);
    const maxStrataWalk = Math.max(4, Math.round(subH * 0.20));

    for (let x = subX0; x < subX1; x++) {
      const u = (x - subX0 + 0.5) / subW;
      if (u >= 0.345) break;

      let botY = -1;
      for (let y = subY1 - 1; y >= subY0; y--) {
        if (fg[y * BUF_W + x] === 1) {
          botY = y;
          break;
        }
      }
      if (botY < 0) continue;

      let y = botY;
      let walked = 0;
      while (y >= subY0 && walked < maxStrataWalk && fg[y * BUF_W + x] === 1) {
        const idx = (y * BUF_W + x) * 4;
        const r = rgba[idx];
        const g = rgba[idx + 1];
        const b = rgba[idx + 2];
        const isFoliage = (g > r + 8 && g > 65);
        const isWater = (b > r + 15 && b > 70);
        if (isFoliage || isWater) break;
        y--;
        walked++;
      }
      rawLipY[x] = y;
    }

    // 7-tap median filter over SW column lip positions
    const medBuf = [];
    for (let x = subX0; x < subX1; x++) {
      const u = (x - subX0 + 0.5) / subW;
      if (u >= 0.345) break;
      if (rawLipY[x] < 0) continue;

      medBuf.length = 0;
      for (let k = -3; k <= 3; k++) {
        const nx = x + k;
        if (nx >= subX0 && nx < subX1 && rawLipY[nx] >= 0) {
          medBuf.push(rawLipY[nx]);
        }
      }
      medBuf.sort((a, b) => a - b);
      const lipY = medBuf[medBuf.length >> 1];
      for (let y = lipY + 1; y < subY1; y++) {
        fg[y * BUF_W + x] = 0;
      }
    }

    // 3. Trim SE water cross-section (u >= 0.345, bottom 2.4% of overview height)
    const waterTrimPx = Math.max(1, Math.round(subH * 0.024));
    for (let x = subX0; x < subX1; x++) {
      const u = (x - subX0 + 0.5) / subW;
      if (u < 0.345) continue;

      let botY = -1;
      for (let y = subY1 - 1; y >= subY0; y--) {
        if (fg[y * BUF_W + x] === 1) {
          botY = y;
          break;
        }
      }
      if (botY < 0) continue;
      const cutY = Math.max(subY0, botY - waterTrimPx);
      for (let y = cutY + 1; y <= botY; y++) {
        fg[y * BUF_W + x] = 0;
      }
    }

    // 4. Union with KILCHBERG_BOUNDS_POLY interior so zero buildings/landmarks/ships are clipped
    for (let y = subY0; y < subY1; y++) {
      const v = (y - subY0 + 0.5) / subH;
      const rowOff = y * BUF_W;
      for (let x = subX0; x < subX1; x++) {
        const u = (x - subX0 + 0.5) / subW;
        if (isInsideKilchberg(u, v)) {
          fg[rowOff + x] = 1;
        }
      }
    }

    surfaceMask = fg;

    // 5. 2-pass Chamfer nearest-seed & distance transform (distOut + distIn)
    nearestSrcX = new Int16Array(total);
    nearestSrcY = new Int16Array(total);
    distOut = new Float32Array(total);
    distIn = new Float32Array(total);

    for (let y = 0; y < BUF_H; y++) {
      const rowOff = y * BUF_W;
      for (let x = 0; x < BUF_W; x++) {
        const i = rowOff + x;
        if (fg[i] === 1) {
          distOut[i] = 0;
          nearestSrcX[i] = x;
          nearestSrcY[i] = y;
          distIn[i] = 1e9;
        } else {
          distOut[i] = 1e9;
          nearestSrcX[i] = -1;
          nearestSrcY[i] = -1;
          distIn[i] = 0;
        }
      }
    }

    // Forward Chamfer pass
    for (let y = 0; y < BUF_H; y++) {
      const rowOff = y * BUF_W;
      for (let x = 0; x < BUF_W; x++) {
        const i = rowOff + x;
        let dO = distOut[i];
        let sx = nearestSrcX[i];
        let sy = nearestSrcY[i];
        let dI = distIn[i];

        if (x > 0) {
          const ni = i - 1;
          if (distOut[ni] + 1 < dO) { dO = distOut[ni] + 1; sx = nearestSrcX[ni]; sy = nearestSrcY[ni]; }
          if (distIn[ni] + 1 < dI) dI = distIn[ni] + 1;
        }
        if (y > 0) {
          const ni = i - BUF_W;
          if (distOut[ni] + 1 < dO) { dO = distOut[ni] + 1; sx = nearestSrcX[ni]; sy = nearestSrcY[ni]; }
          if (distIn[ni] + 1 < dI) dI = distIn[ni] + 1;
          if (x > 0) {
            const dni = ni - 1;
            if (distOut[dni] + SQRT2 < dO) { dO = distOut[dni] + SQRT2; sx = nearestSrcX[dni]; sy = nearestSrcY[dni]; }
            if (distIn[dni] + SQRT2 < dI) dI = distIn[dni] + SQRT2;
          }
          if (x < BUF_W - 1) {
            const dni = ni + 1;
            if (distOut[dni] + SQRT2 < dO) { dO = distOut[dni] + SQRT2; sx = nearestSrcX[dni]; sy = nearestSrcY[dni]; }
            if (distIn[dni] + SQRT2 < dI) dI = distIn[dni] + SQRT2;
          }
        }
        distOut[i] = dO;
        nearestSrcX[i] = sx;
        nearestSrcY[i] = sy;
        distIn[i] = dI;
      }
    }

    // Backward Chamfer pass
    for (let y = BUF_H - 1; y >= 0; y--) {
      const rowOff = y * BUF_W;
      for (let x = BUF_W - 1; x >= 0; x--) {
        const i = rowOff + x;
        let dO = distOut[i];
        let sx = nearestSrcX[i];
        let sy = nearestSrcY[i];
        let dI = distIn[i];

        if (x < BUF_W - 1) {
          const ni = i + 1;
          if (distOut[ni] + 1 < dO) { dO = distOut[ni] + 1; sx = nearestSrcX[ni]; sy = nearestSrcY[ni]; }
          if (distIn[ni] + 1 < dI) dI = distIn[ni] + 1;
        }
        if (y < BUF_H - 1) {
          const ni = i + BUF_W;
          if (distOut[ni] + 1 < dO) { dO = distOut[ni] + 1; sx = nearestSrcX[ni]; sy = nearestSrcY[ni]; }
          if (distIn[ni] + 1 < dI) dI = distIn[ni] + 1;
          if (x < BUF_W - 1) {
            const dni = ni + 1;
            if (distOut[dni] + SQRT2 < dO) { dO = distOut[dni] + SQRT2; sx = nearestSrcX[dni]; sy = nearestSrcY[dni]; }
            if (distIn[dni] + SQRT2 < dI) dI = distIn[dni] + SQRT2;
          }
          if (x > 0) {
            const dni = ni - 1;
            if (distOut[dni] + SQRT2 < dO) { dO = distOut[dni] + SQRT2; sx = nearestSrcX[dni]; sy = nearestSrcY[dni]; }
            if (distIn[dni] + SQRT2 < dI) dI = distIn[dni] + SQRT2;
          }
        }
        distOut[i] = dO;
        nearestSrcX[i] = sx;
        nearestSrcY[i] = sy;
        distIn[i] = dI;
      }
    }

    // 6. Compute strictly inscribed interior safeAABB (distIn >= SAFE_DIST_PX)
    safeAABB = computeInscribedSafeAABB(distIn, BUF_W, BUF_H, SAFE_DIST_PX);
    maskReady = true;
    return true;
  }

  function buildForMode(mode, img, buildOpts = {}) {
    const m = normalizeMode(mode);
    if (!isImageReady(img)) return null;
    if (!ensureScratch()) return null;

    sourceImages[m] = img;
    if (!maskReady) {
      if (!initSurfaceMask(img)) return null;
    }

    const wNorm = normalizeWeatherSnap(buildOpts && buildOpts.weatherSnap);
    if (cache[m] && cache[m].weatherKey === wNorm.key && !buildOpts.forceRebuild) {
      return cache[m].canvas;
    }

    // Downsample active mode overview image into [subX0..subX1) x [subY0..subY1)
    scratchCtx.clearRect(0, 0, BUF_W, BUF_H);
    scratchCtx.imageSmoothingEnabled = true;
    scratchCtx.drawImage(img, subX0, subY0, subW, subH);
    const srcData = scratchCtx.getImageData(0, 0, BUF_W, BUF_H).data;

    const total = BUF_W * BUF_H;
    const rBuf = new Float32Array(total);
    const gBuf = new Float32Array(total);
    const bBuf = new Float32Array(total);

    // Mode-specific atmospheric haze palette & blend ceiling
    let hazeR = 152;
    let hazeG = 182;
    let hazeB = 206;
    let hazeMax = 0.28;
    let snowR = 232;
    let snowG = 240;
    let snowB = 248;
    let lakeDeepR = 28;
    let lakeDeepG = 66;
    let lakeDeepB = 96;
    let goldR = 96;
    let goldG = 114;
    let goldB = 128;

    if (m === 'sunset') {
      hazeR = 108; hazeG = 72; hazeB = 92; hazeMax = 0.32;
      snowR = 224; snowG = 198; snowB = 206;
      lakeDeepR = 54; lakeDeepG = 46; lakeDeepB = 74;
      goldR = 92; goldG = 62; goldB = 78;
    } else if (m === 'night') {
      hazeR = 14; hazeG = 21; hazeB = 38; hazeMax = 0.36;
      snowR = 88; snowG = 102; snowB = 128;
      lakeDeepR = 10; lakeDeepG = 18; lakeDeepB = 34;
      goldR = 18; goldG = 24; goldB = 40;
    }

    // Weather condition adjustments on mist/haze
    if (wNorm.condition === 'cloudy') {
      hazeMax += 0.10;
      if (m === 'day') { hazeR = 144; hazeG = 158; hazeB = 174; }
      else if (m === 'sunset') { hazeR = 96; hazeG = 74; hazeB = 92; }
      else { hazeR = 18; hazeG = 25; hazeB = 42; }
    } else if (wNorm.condition === 'rain') {
      hazeMax += 0.14;
      if (m === 'day') { hazeR = 114; hazeG = 134; hazeB = 154; }
      else if (m === 'sunset') { hazeR = 78; hazeG = 64; hazeB = 84; }
      else { hazeR = 14; hazeG = 22; hazeB = 38; }
    } else if (wNorm.condition === 'snow') {
      hazeMax += 0.16;
      if (m === 'day') { hazeR = 198; hazeG = 212; hazeB = 226; }
      else if (m === 'sunset') { hazeR = 152; hazeG = 126; hazeB = 144; }
      else { hazeR = 44; hazeG = 58; hazeB = 82; }
    } else if (wNorm.condition === 'fog') {
      if (m === 'day') { hazeR = 204; hazeG = 214; hazeB = 222; hazeMax = 0.72; }
      else if (m === 'sunset') { hazeR = 164; hazeG = 138; hazeB = 152; hazeMax = 0.68; }
      else { hazeR = 46; hazeG = 58; hazeB = 78; hazeMax = 0.64; }
    }

    const isFog = wNorm.condition === 'fog';
    const landDarken = wNorm.condition === 'rain' ? 0.89
      : (wNorm.condition === 'cloudy' ? 0.94 : (isFog ? 0.96 : 1.0));

    for (let y = 0; y < BUF_H; y++) {
      const rowOff = y * BUF_W;
      const v = EXT_V0 + ((y + 0.5) / BUF_H) * EXT_DV;
      for (let x = 0; x < BUF_W; x++) {
        const i = rowOff + x;

        if (surfaceMask[i] === 1) {
          const sIdx = i * 4;
          rBuf[i] = srcData[sIdx];
          gBuf[i] = srcData[sIdx + 1];
          bBuf[i] = srcData[sIdx + 2];
          continue;
        }

        const sx = nearestSrcX[i] >= 0 ? nearestSrcX[i] : subX0;
        const sy = nearestSrcY[i] >= 0 ? nearestSrcY[i] : subY0;
        const dist = distOut[i];

        const dx = x - sx;
        const dy = y - sy;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;

        // Organic reflected sampling with deterministic wave warp + damped triangle fold-back
        const wx = Math.sin(x * 0.09 + y * 0.05) * 4.0;
        const wy = Math.cos(y * 0.08 - x * 0.04) * 3.5;
        const phase = (dist * 0.85) % 84;
        const tri = phase <= 42 ? phase : 84 - phase;
        const depth = 6 + tri;

        let rx = Math.round(sx - ux * depth + wx);
        let ry = Math.round(sy - uy * depth + wy);
        if (rx < subX0) rx = subX0;
        else if (rx >= subX1) rx = subX1 - 1;
        if (ry < subY0) ry = subY0;
        else if (ry >= subY1) ry = subY1 - 1;

        // Ensure sampled coordinate lies strictly inside surfaceMask
        if (surfaceMask[ry * BUF_W + rx] !== 1) {
          let bx = rx;
          let by = ry;
          for (let step = 0; step < 3; step++) {
            bx = (bx + sx) >> 1;
            by = (by + sy) >> 1;
            if (surfaceMask[by * BUF_W + bx] === 1) {
              rx = bx;
              ry = by;
              break;
            }
          }
          if (surfaceMask[ry * BUF_W + rx] !== 1) {
            rx = sx;
            ry = sy;
          }
        }

        const sIdx = (ry * BUF_W + rx) * 4;
        let r = srcData[sIdx];
        let g = srcData[sIdx + 1];
        let b = srcData[sIdx + 2];

        const u = EXT_U0 + ((x + 0.5) / BUF_W) * EXT_DU;
        const shoreV = 0.523 + (0.949 - 0.523) * (0.988 - u) / 0.650;
        const isLake = (v > shoreV) && (u > 0.28);

        if (isLake) {
          // SE Lake Zurich depth gradient + gentle horizontal shimmer
          const depthT = smoothstep(dist / 78) * 0.34;
          r = r + (lakeDeepR - r) * depthT;
          g = g + (lakeDeepG - g) * depthT;
          b = b + (lakeDeepB - b) * depthT;

          const shimmer = Math.sin(y * 0.55 + Math.sin(x * 0.06) * 2.2) * (isFog ? 0.20 : 1.0);
          if (m === 'sunset') {
            r += shimmer * 7.5 + 4.0;
            g += shimmer * 4.5 + 1.5;
            b += shimmer * 2.0;
          } else if (m === 'night') {
            r += shimmer * 2.5;
            g += shimmer * 3.0;
            b += shimmer * 4.5;
          } else {
            r += shimmer * 4.0;
            g += shimmer * 5.0;
            b += shimmer * 6.0;
          }

          // Far SE Goldkueste opposite-shore silhouette + horizon mist
          if (dist > 55) {
            const ridgeWave = Math.sin(x * 0.045) * 6.0 + Math.cos(x * 0.095) * 3.0;
            const shoreT = smoothstep((dist - 55 + ridgeWave) / 48) * 0.52;
            r = r + (goldR - r) * shoreT;
            g = g + (goldG - g) * shoreT;
            b = b + (goldB - b) * shoreT;

            if (m === 'night' && dist > 62 && dist < 105) {
              const lightPeak = Math.sin(x * 0.37 + 0.5) * Math.cos(x * 0.19 - y * 0.07);
              if (lightPeak > 0.70) {
                const dab = (lightPeak - 0.70) * 1.1 * (isFog ? 0.25 : 1.0);
                r += 225 * dab;
                g += 155 * dab;
                b += 70 * dab;
              }
            }
          }
        } else {
          // Land sectors: NE Wollishofen, NW/N Adliswil/Zimmerberg, SW Rueschlikon
          const hill = Math.sin(x * 0.055 + y * 0.045) * 0.5
            + Math.cos(x * 0.031 - y * 0.062) * 0.5;
          const hillScale = (1 + hill * 0.065) * landDarken;
          r *= hillScale;
          g *= hillScale;
          b *= hillScale;

          // Seasonal land tone modulation
          if (wNorm.season === 'spring') {
            r *= 0.97;
            g *= 1.07;
            b *= 0.98;
          } else if (wNorm.season === 'autumn') {
            r = r * 1.09 + 6;
            g = g * 0.98 + 2;
            b = b * 0.85;
          } else if (wNorm.season === 'winter') {
            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
            r = r * 0.72 + (luma * 0.94) * 0.28;
            g = g * 0.72 + (luma * 0.97) * 0.28;
            b = b * 0.72 + (luma * 1.05) * 0.28;
          }

          // Snow cover whitening on land continuation
          if (wNorm.snowCover > 0) {
            const elevBoost = v < 0.35 ? 1.08 : 1.0;
            const snowT = Math.min(0.75, wNorm.snowCover * 0.62 * elevBoost);
            r = r + (snowR - r) * snowT;
            g = g + (snowG - g) * snowT;
            b = b + (snowB - b) * snowT;
          }

          // Night warm streetlamp glow pools along extrapolated Wollishofen & Rueschlikon corridors
          if (m === 'night') {
            const inCorridor = (u > 0.68 && v < 0.46) || (u < 0.34 && v > 0.28);
            if (inCorridor && dist < 85) {
              const rawGlow = Math.sin(x * 0.23 + y * 0.17) * Math.cos(x * 0.19 - y * 0.29);
              if (rawGlow > 0.55) {
                const atten = (1 - dist / 85);
                const gStrength = Math.pow((rawGlow - 0.55) / 0.45, 2) * 0.16 * atten * (isFog ? 0.35 : 1.0);
                r = r + (255 - r) * gStrength;
                g = g + (198 - g) * gStrength;
                b = b + (110 - b) * gStrength;
              }
            }
          }
        }

        // Atmospheric aerial perspective tint increasing smoothly with distance
        const mistT = isFog
          ? Math.min(0.84, (0.22 + 0.78 * smoothstep(dist / 54)) * hazeMax * (isLake ? 1.08 : 1.0))
          : smoothstep(dist / 95) * hazeMax;
        r = r + (hazeR - r) * mistT;
        g = g + (hazeG - g) * mistT;
        b = b + (hazeB - b) * mistT;

        rBuf[i] = r < 0 ? 0 : (r > 255 ? 255 : r);
        gBuf[i] = g < 0 ? 0 : (g > 255 ? 255 : g);
        bBuf[i] = b < 0 ? 0 : (b > 255 ? 255 : b);
      }
    }

    // Deterministic 3-pass separable box blur over RGB channels only
    boxBlurRgb3Pass(rBuf, gBuf, bBuf, BUF_W, BUF_H, BLUR_RADIUS, BLUR_PASSES);

    // Assemble RGBA with feathered interior hole alpha
    const outImgData = scratchCtx.createImageData(BUF_W, BUF_H);
    const outPixels = outImgData.data;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const di = distIn[i];
      let a = 255;
      if (di >= FEATHER_PX) {
        a = 0;
      } else if (di > 0) {
        const t = 1 - di / FEATHER_PX;
        a = Math.round(255 * t * t * (3 - 2 * t));
      }
      outPixels[o] = Math.round(rBuf[i]);
      outPixels[o + 1] = Math.round(gBuf[i]);
      outPixels[o + 2] = Math.round(bBuf[i]);
      outPixels[o + 3] = a;
    }

    scratchCtx.putImageData(outImgData, 0, 0);

    // Upscale with high-quality smoothing into cached 1280x680 offscreen canvas
    const outCanvas = (cache[m] && cache[m].canvas) ? cache[m].canvas : makeCanvas(OUT_W, OUT_H);
    if (!outCanvas) return null;
    const outCtx = outCanvas.getContext('2d');
    outCtx.clearRect(0, 0, OUT_W, OUT_H);
    outCtx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in outCtx) {
      outCtx.imageSmoothingQuality = 'high';
    }
    outCtx.drawImage(scratchCanvas, 0, 0, OUT_W, OUT_H);

    cache[m] = { weatherKey: wNorm.key, canvas: outCanvas };
    activeWeatherKeyByMode[m] = wNorm.key;
    return outCanvas;
  }

  function draw(ctx2d, cam, viewW, viewH, worldW, worldH, mode, weatherSnap) {
    if (!ctx2d || !cam) return false;

    // Support both primary 8-arg signature and 4-arg view-object signature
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

    if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(sc) || !Number.isFinite(ww) || !Number.isFinite(wh) || !Number.isFinite(vw) || !Number.isFinite(vh) || sc <= 0 || ww <= 0 || wh <= 0 || vw <= 0 || vh <= 0) {
      lastSkipped = false;
      lastDrawMs = 0;
      return false;
    }

    // Fast-path O(1) early-out if viewport is strictly inside interior safeAABB
    if (safeAABB) {
      const invW = 1 / (ww * sc);
      const invH = 1 / (wh * sc);
      const vu0 = (0 - ox) * invW;
      const vu1 = (vw - ox) * invW;
      const vv0 = (0 - oy) * invH;
      const vv1 = (vh - oy) * invH;
      if (vu0 >= safeAABB.u0 && vu1 <= safeAABB.u1 && vv0 >= safeAABB.v0 && vv1 <= safeAABB.v1) {
        lastSkipped = true;
        lastDrawMs = 0;
        return false;
      }
    }

    const m = normalizeMode(activeMode);
    const wNorm = normalizeWeatherSnap(activeWeather);
    let entry = cache[m];
    const srcImg = sourceImages[m] || fallbackImg;

    if ((!entry || entry.weatherKey !== wNorm.key) && isImageReady(srcImg)) {
      buildForMode(m, srcImg, { weatherSnap: activeWeather });
      entry = cache[m];
    }

    if (!entry || !entry.canvas) {
      lastSkipped = false;
      lastDrawMs = 0;
      return false;
    }

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const dx = ox + EXT_U0 * ww * sc;
    const dy = oy + EXT_V0 * wh * sc;
    const dw = EXT_DU * ww * sc;
    const dh = EXT_DV * wh * sc;
    ctx2d.drawImage(entry.canvas, dx, dy, dw, dh);
    lastSkipped = false;
    lastDrawMs = typeof performance !== 'undefined' ? (performance.now() - t0) : 0;
    return true;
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
    };
  }

  return {
    initSurfaceMask,
    buildForMode,
    draw,
    isInsideKilchberg,
    isPointInKilchberg: isInsideKilchberg,
    clampUvToKilchberg,
    KILCHBERG_BOUNDS_POLY,
    getDebugState,
    getStats: getDebugState,
  };
}
