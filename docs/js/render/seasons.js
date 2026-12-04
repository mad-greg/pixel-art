/**
 * 4-Season Vegetation & Bayer-Dithered Snow Overlay Renderer (v15.0).
 *
 * Extracts world-space vegetation, 3D canopy, and snow masks once from the
 * daytime overview image + depth/water masks, then bakes offscreen `color`
 * and `source-over` overlay canvases ONLY when `(season, snowBucket, mode)`
 * changes. Summer with no snow is a 0.0 ms no-op fast path.
 *
 * Fully deterministic (no non-deterministic PRNG).
 */

const VALID_SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);

// Bayer 2x2 ordered dithering thresholds in (0, 1)
const BAYER_2X2 = [
  0.125, 0.625,
  0.875, 0.375,
];

// Autumn 3D tree crown palette: gold, amber, copper, crimson/russet
const AUTUMN_CANOPY_PALETTE = [
  [234, 179, 8],   // #eab308 golden birch
  [217, 119, 6],   // #d97706 amber
  [180, 83, 9],    // #b45309 burnt copper
  [185, 28, 28],   // #b91c1c russet/crimson maple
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
 * Smooth deterministic 2D value noise in [0, 1] for organic snow drifts.
 */
function smoothNoise2D(x, y, scale, seed) {
  const sx = x / scale;
  const sy = y / scale;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const n00 = (hash2i(x0, y0, seed) & 0xffff) / 65535;
  const n10 = (hash2i(x0 + 1, y0, seed) & 0xffff) / 65535;
  const n01 = (hash2i(x0, y0 + 1, seed) & 0xffff) / 65535;
  const n11 = (hash2i(x0 + 1, y0 + 1, seed) & 0xffff) / 65535;

  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return nx0 + (nx1 - nx0) * uy;
}

/**
 * Fallback blue-water RGB heuristic matching docs/js/render/depth.js.
 */
function isFallbackWaterRgb(r, g, b) {
  return b > r + 10 && g > r + 6 && b > 66 && r < 126;
}

/**
 * Classify a daytime overview pixel into vegetation, 3D canopy, and snow weights (0..255).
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
    // Snow caps only on sunlit upper tree crowns; preserve dark alpine green undersides
    snow = luma < 92 ? 0 : Math.min(205, Math.round((luma - 82) * 2.4));
  } else if (veg > 0) {
    // Open meadows & lawns get cozy snow while preserving dark terrain shadows
    snow = luma < 72 ? 35 : 210;
  } else if (isOcc) {
    // Building facades & shaded walls stay crisp (0 snow); sunlit roofs get a frosted snow cap
    snow = luma < 116 ? 0 : Math.min(185, Math.round((luma - 104) * 2.0));
  } else if (luma < 132) {
    // Plowed asphalt roads, railway beds & cast shadows stay sharp and readable
    snow = 0;
  } else {
    // Bright open plazas/paths get light patchy frosting
    snow = 82;
  }

  return { veg, canopy, snow };
}

/**
 * Compute target RGBA (0..255) for the `color` composite overlay for a given pixel.
 * Returns null for summer or non-vegetation pixels.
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

      // Preserve ~15% deep alpine evergreens
      if (cellFrac < 0.15) {
        return {
          r: AUTUMN_EVERGREEN_RGB[0],
          g: AUTUMN_EVERGREEN_RGB[1],
          b: AUTUMN_EVERGREEN_RGB[2],
          a: Math.min(255, Math.round(veg * 0.48)),
        };
      }

      // Spatially-varied multi-hue blend across gold, amber, copper, crimson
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
    // Meadows & vineyards: warm golden-olive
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

function normalizeViewRect(viewRect) {
  if (!viewRect || typeof viewRect !== 'object') {
    return { dx: 0, dy: 0, dw: 0, dh: 0 };
  }
  const dx = viewRect.dx ?? viewRect.destX ?? viewRect.x ?? 0;
  const dy = viewRect.dy ?? viewRect.destY ?? viewRect.y ?? 0;
  const dw = viewRect.dw ?? viewRect.destW ?? viewRect.w ?? 0;
  const dh = viewRect.dh ?? viewRect.destH ?? viewRect.h ?? 0;
  return { dx, dy, dw, dh };
}

function resolveMaskAccessors(masks) {
  if (!masks || typeof masks !== 'object') {
    return { hasWaterMask: false, hasOccMask: false, sampleWater: null, sampleOcc: null };
  }

  const raw = typeof masks.getMasks === 'function' ? masks.getMasks() : masks;

  let hasWaterMask = false;
  let sampleWater = null;
  if (raw && raw.waterMask && raw.waterW > 0 && raw.waterH > 0) {
    const wm = raw.waterMask;
    const ww = raw.waterW;
    const wh = raw.waterH;
    hasWaterMask = true;
    sampleWater = (u, v) => {
      const mx = Math.min(ww - 1, Math.max(0, Math.floor(u * ww)));
      const my = Math.min(wh - 1, Math.max(0, Math.floor(v * wh)));
      return wm[my * ww + mx] === 1;
    };
  } else if (typeof masks.isWaterUV === 'function') {
    const ready = typeof masks.isWaterMaskReady === 'function' ? masks.isWaterMaskReady() : true;
    if (ready) {
      hasWaterMask = true;
      sampleWater = (u, v) => !!masks.isWaterUV(u, v);
    }
  }

  let hasOccMask = false;
  let sampleOcc = null;
  if (raw && raw.occMask && raw.depthW > 0 && raw.depthH > 0) {
    const om = raw.occMask;
    const dw = raw.depthW;
    const dh = raw.depthH;
    hasOccMask = true;
    sampleOcc = (u, v) => {
      const mx = Math.min(dw - 1, Math.max(0, Math.floor(u * dw)));
      const my = Math.min(dh - 1, Math.max(0, Math.floor(v * dh)));
      return om[my * dw + mx] === 1;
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

  return { hasWaterMask, hasOccMask, sampleWater, sampleOcc };
}

/**
 * Create the 4-season vegetation & snow overlay renderer.
 */
export function createSeasonOverlay({ maxWidth = 1748, maxHeight = 768, createCanvas } = {}) {
  const makeCanvas = typeof createCanvas === 'function' ? createCanvas : defaultCreateCanvas;

  let ready = false;
  let width = 0;
  let height = 0;
  let vegMask = null;
  let canopyMask = null;
  let snowMask = null;
  let vegPixelCount = 0;
  let canopyPixelCount = 0;
  let snowPixelCount = 0;

  let colorCanvas = null;
  let colorCtx = null;
  let accentCanvas = null;
  let accentCtx = null;

  let lastKey = null;
  let bakeCount = 0;
  let hasColor = false;
  let hasAccent = false;

  function initFromDayImage(dayImg, masks = null) {
    ready = false;
    lastKey = null;
    hasColor = false;
    hasAccent = false;

    if (!dayImg) return false;
    const srcW = dayImg.naturalWidth || dayImg.width || 0;
    const srcH = dayImg.naturalHeight || dayImg.height || 0;
    if (srcW <= 0 || srcH <= 0) return false;

    const scale = Math.min(1, maxWidth / srcW, maxHeight / srcH);
    const w = Math.min(maxWidth, Math.max(1, Math.round(srcW * scale)));
    const h = Math.min(maxHeight, Math.max(1, Math.round(srcH * scale)));

    const sampleCanvas = makeCanvas(w, h);
    sampleCanvas.width = w;
    sampleCanvas.height = h;
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!sampleCtx) return false;

    sampleCtx.drawImage(dayImg, 0, 0, w, h);
    const imgData = sampleCtx.getImageData(0, 0, w, h);
    const rgba = imgData.data;

    const total = w * h;
    const vMask = new Uint8Array(total);
    const cMask = new Uint8Array(total);
    const sMask = new Uint8Array(total);
    const occRun = new Uint16Array(w);
    const canopyRun = new Uint16Array(w);

    const { hasWaterMask, hasOccMask, sampleWater, sampleOcc } = resolveMaskAccessors(masks);

    let vCount = 0;
    let cCount = 0;
    let sCount = 0;

    const invW = 1 / w;
    const invH = 1 / h;

    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) * invH;
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) * invW;
        const idx = rowOff + x;
        const p = idx << 2;
        const r = rgba[p];
        const g = rgba[p + 1];
        const b = rgba[p + 2];

        const isOcc = hasOccMask ? sampleOcc(u, v) : false;
        const isWater = hasWaterMask
          ? sampleWater(u, v)
          : (!isOcc && isFallbackWaterRgb(r, g, b));

        const cls = classifyDayPixel(r, g, b, isWater, isOcc);
        vMask[idx] = cls.veg;
        cMask[idx] = cls.canopy;

        if (isOcc) {
          occRun[x]++;
        } else {
          occRun[x] = 0;
        }
        if (cls.canopy > 0) {
          canopyRun[x]++;
        } else {
          canopyRun[x] = 0;
        }

        // Top-surface-only snow filter (calibrated to 1748x768 overview pixel scale):
        // Never paint snow onto vertical building facades or the sides of trees.
        let snowVal = 0;
        if (!isWater) {
          if (cls.canopy > 0) {
            // Only the top-most rim (1 px at overview scale) of tree crowns catches snow
            if (canopyRun[x] <= 1) {
              const luma = 0.299 * r + 0.587 * g + 0.114 * b;
              snowVal = luma >= 95 ? 165 : 0;
            }
          } else if (isOcc) {
            // Building pixels: only the top roof cap (<=2 px at overview scale), NEVER facades
            const isWarmRoof = (r > b + 16) && (r > g + 4);
            const run = occRun[x];
            if (run <= 2 || (isWarmRoof && run <= 3)) {
              const luma = 0.299 * r + 0.587 * g + 0.114 * b;
              snowVal = luma >= 85 ? 175 : 0;
            }
          } else if (cls.veg > 0) {
            // Horizontal grass, meadows & parks
            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
            snowVal = luma < 68 ? 95 : 225;
          } else {
            // Horizontal roads, sidewalks & plazas: light semitransparent winter dusting
            snowVal = 130;
          }
        }

        sMask[idx] = snowVal;

        if (cls.veg > 0) vCount++;
        if (cls.canopy > 0) cCount++;
        if (snowVal > 0) sCount++;
      }
    }

    // Gentle 3x3 feathering pass on sMask (keeping water & deep facade interiors at 0)
    // Eliminates giant blocky pixel steps when zoomed in to 2x-4x.
    const smoothSnow = new Uint8Array(total);
    for (let y = 1; y < h - 1; y++) {
      const rowOff = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = rowOff + x;
        // Preserve hard zero on water and deep occluded walls
        if (sMask[idx] === 0 && vMask[idx] === 0) {
          // Only lightly feather right at roof/ground borders
          const nb = (sMask[idx - 1] + sMask[idx + 1] + sMask[idx - w] + sMask[idx + w]) >> 2;
          smoothSnow[idx] = nb > 160 ? (nb >> 2) : 0;
          continue;
        }
        const sum =
          sMask[idx] * 4 +
          sMask[idx - 1] * 2 + sMask[idx + 1] * 2 +
          sMask[idx - w] * 2 + sMask[idx + w] * 2 +
          sMask[idx - w - 1] + sMask[idx - w + 1] +
          sMask[idx + w - 1] + sMask[idx + w + 1];
        smoothSnow[idx] = sum >> 4;
      }
    }
    sMask.set(smoothSnow);

    width = w;
    height = h;
    vegMask = vMask;
    canopyMask = cMask;
    snowMask = sMask;
    vegPixelCount = vCount;
    canopyPixelCount = cCount;
    snowPixelCount = sCount;

    colorCanvas = makeCanvas(w, h);
    colorCanvas.width = w;
    colorCanvas.height = h;
    colorCtx = colorCanvas.getContext('2d');

    accentCanvas = makeCanvas(w, h);
    accentCanvas.width = w;
    accentCanvas.height = h;
    accentCtx = accentCanvas.getContext('2d');

    ready = !!(colorCtx && accentCtx);
    return ready;
  }

  function rebake(season, snowCover, mode) {
    if (!ready || !vegMask || !canopyMask || !snowMask) return;

    const w = width;
    const h = height;

    // 1. Bake colorCanvas (`globalCompositeOperation = 'color'`)
    if (season === 'summer') {
      hasColor = false;
    } else {
      const colImg = colorCtx.createImageData(w, h);
      const colData = colImg.data;
      let anyColor = false;

      for (let y = 0; y < h; y++) {
        const rowOff = y * w;
        for (let x = 0; x < w; x++) {
          const idx = rowOff + x;
          const veg = vegMask[idx];
          if (veg === 0) continue;
          const target = computeSeasonTargetRgb(season, x, y, veg, canopyMask[idx]);
          if (!target || target.a <= 0) continue;
          const p = idx << 2;
          colData[p] = target.r;
          colData[p + 1] = target.g;
          colData[p + 2] = target.b;
          colData[p + 3] = target.a;
          anyColor = true;
        }
      }

      if (anyColor) {
        colorCtx.putImageData(colImg, 0, 0);
      }
      hasColor = anyColor;
    }

    // 2. Bake accentCanvas (`globalCompositeOperation = 'source-over'`)
    // Note: Snow is now rendered at native 1:1 pixel resolution via getSnowTile()
    // so there is zero upscaled fuzziness on zoomed-in tiles.
    const wantSpringBlossom = season === 'spring';
    const wantAutumnGlaze = season === 'autumn';
    const wantSnow = false;

    if (!wantSpringBlossom && !wantAutumnGlaze && !wantSnow) {
      hasAccent = false;
      return;
    }

    const accImg = accentCtx.createImageData(w, h);
    const accData = accImg.data;
    let anyAccent = false;

    const blossomModeMul = mode === 'night' ? 0.38 : (mode === 'sunset' ? 0.78 : 1.0);
    const autumnGlazeAlpha = mode === 'night' ? 0.03 : (mode === 'sunset' ? 0.08 : 0.13);

    // Snow RGB per lighting mode
    const snowR = mode === 'night' ? 143 : (mode === 'sunset' ? 230 : 238);
    const snowG = mode === 'night' ? 166 : (mode === 'sunset' ? 212 : 245);
    const snowB = mode === 'night' ? 200 : (mode === 'sunset' ? 220 : 252);

    for (let y = 0; y < h; y++) {
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        const idx = rowOff + x;
        const p = idx << 2;
        let outR = 0;
        let outG = 0;
        let outB = 0;
        let outA = 0;

        if (wantSpringBlossom) {
          const can = canopyMask[idx];
          if (can > 24) {
            const cellH = hash2i(x >> 3, y >> 3, 0x51a7);
            // ~18% of 3D tree crowns bloom with cherry/apple blossoms
            if ((cellH & 0xffff) < 11796) {
              const fineH = hash2i(x, y, 0x9e37);
              if ((fineH & 0x07) < 5) {
                const lightPetal = (fineH & 0x10) !== 0;
                outR = lightPetal ? 251 : 249; // #fbcfe8 / #f9a8d4
                outG = lightPetal ? 207 : 168;
                outB = lightPetal ? 232 : 212;
                outA = Math.min(255, Math.round((can / 255) * 185 * blossomModeMul));
              }
            }
          }
        } else if (wantAutumnGlaze) {
          const can = canopyMask[idx];
          if (can > 0) {
            outR = 245;
            outG = 178;
            outB = 58;
            outA = Math.min(255, Math.round((can / 255) * 255 * autumnGlazeAlpha));
          }
        }

        if (wantSnow) {
          const sVal = snowMask[idx];
          if (sVal > 0) {
            const cov = (sVal / 255) * snowCover;
            // Multi-octave organic snow drift field
            const macro = smoothNoise2D(x, y, 22, 0x31a5);
            const meso = smoothNoise2D(x, y, 6, 0x7c91);
            const drift = macro * 0.68 + meso * 0.32;
            const threshold = 0.14 + drift * 0.36;
            const depth = (cov - threshold * (1 - snowCover * 0.55)) / 0.34;
            if (depth > 0.04) {
              const t = depth >= 1 ? 1 : depth * depth * (3 - 2 * depth);
              const edgeBlue = 1 - t;
              const sr = Math.round(snowR - edgeBlue * (mode === 'night' ? 16 : 20));
              const sg = Math.round(snowG - edgeBlue * (mode === 'night' ? 8 : 10));
              const sb = Math.min(255, Math.round(snowB + edgeBlue * (mode === 'night' ? 4 : 3)));
              // Semitransparent snow: meadows ~0.56, roof/tree tops ~0.50, roads ~0.28
              const maxAlpha = sVal >= 210 ? 0.56 : (sVal >= 170 ? 0.50 : 0.28);
              outR = sr;
              outG = sg;
              outB = sb;
              outA = Math.min(255, Math.round(t * maxAlpha * 255));
            }
          }
        }

        if (outA > 0) {
          accData[p] = outR;
          accData[p + 1] = outG;
          accData[p + 2] = outB;
          accData[p + 3] = outA;
          anyAccent = true;
        }
      }
    }

    if (anyAccent) {
      accentCtx.putImageData(accImg, 0, 0);
    }
    hasAccent = anyAccent;
  }

  function draw(ctx2d, viewRect, seasonSnap, lightingMode = 'day') {
    if (!ready || !ctx2d) return;

    const snap = (seasonSnap && typeof seasonSnap === 'object') ? seasonSnap : null;
    const season = (snap && VALID_SEASONS.has(snap.season)) ? snap.season : 'summer';
    const snowCover = (snap && typeof snap.snowCover === 'number' && Number.isFinite(snap.snowCover))
      ? Math.max(0, Math.min(1, snap.snowCover))
      : 0;

    // 0.0 ms no-op fast path for summer without snow
    if (season === 'summer' && snowCover <= 0.01) return;

    const { dx, dy, dw, dh } = normalizeViewRect(viewRect);
    if (
      !Number.isFinite(dx) || !Number.isFinite(dy)
      || !(Number.isFinite(dw) && dw > 0) || !(Number.isFinite(dh) && dh > 0)
    ) {
      return;
    }

    const mode = (lightingMode === 'sunset' || lightingMode === 'night') ? lightingMode : 'day';
    const snowBucket = Math.round(snowCover * 20);
    const key = `${season}|${snowBucket}|${mode}`;

    if (key !== lastKey) {
      rebake(season, snowBucket / 20, mode);
      lastKey = key;
      bakeCount++;
    }

    if (!hasColor && !hasAccent) return;

    ctx2d.save();
    ctx2d.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx2d) ctx2d.imageSmoothingQuality = 'high';
    if (hasColor && colorCanvas) {
      ctx2d.globalCompositeOperation = 'color';
      ctx2d.drawImage(colorCanvas, dx, dy, dw, dh);
    }
    if (hasAccent && accentCanvas) {
      ctx2d.globalCompositeOperation = 'source-over';
      ctx2d.drawImage(accentCanvas, dx, dy, dw, dh);
    }
    ctx2d.restore();
  }

  // Native 1:1 pixel-level snow tile recoloring cache (zero fuzziness at any zoom)
  const SNOW_TILE_CACHE_MAX = 56;
  const snowTileCache = new Map();

  function getSnowTile(srcImg, key, snowCover, lightingMode = 'day', u0 = 0, v0 = 0, u1 = 1, v1 = 1, masks = null) {
    if (!srcImg || !(snowCover > 0.02)) return srcImg;
    const w = srcImg.naturalWidth || srcImg.width || 0;
    const h = srcImg.naturalHeight || srcImg.height || 0;
    if (w <= 0 || h <= 0) return srcImg;

    const mode = (lightingMode === 'sunset' || lightingMode === 'night') ? lightingMode : 'day';
    const snowBucket = Math.round(Math.max(0, Math.min(1, snowCover)) * 10);
    const cacheKey = `${key}|${snowBucket}|${mode}`;
    const cached = snowTileCache.get(cacheKey);
    if (cached) {
      // Touch LRU
      snowTileCache.delete(cacheKey);
      snowTileCache.set(cacheKey, cached);
      return cached;
    }

    const cov = snowBucket / 10;
    const c = makeCanvas(w, h);
    c.width = w;
    c.height = h;
    const gctx = c.getContext('2d', { willReadFrequently: true });
    if (!gctx) return srcImg;

    gctx.drawImage(srcImg, 0, 0, w, h);
    const imgData = gctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    const { hasWaterMask, hasOccMask, sampleWater, sampleOcc } = resolveMaskAccessors(masks);
    const du = u1 - u0;
    const dv = v1 - v0;
    const invW = 1 / w;
    const invH = 1 / h;

    // Mode luminance multipliers so sunset/night snow matches scene lighting cleanly
    const modeMulR = mode === 'night' ? 0.58 : (mode === 'sunset' ? 0.96 : 1.0);
    const modeMulG = mode === 'night' ? 0.67 : (mode === 'sunset' ? 0.87 : 1.0);
    const modeMulB = mode === 'night' ? 0.80 : (mode === 'sunset' ? 0.90 : 1.0);

    for (let y = 0; y < h; y++) {
      const v = v0 + ((y + 0.5) * invH) * dv;
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        const idx = (rowOff + x) << 2;
        const a = data[idx + 3];
        if (a === 0) continue;

        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        const u = u0 + ((x + 0.5) * invW) * du;
        const isWater = hasWaterMask ? sampleWater(u, v) : isFallbackWaterRgb(r, g, b);
        if (isWater) continue;

        const isOcc = hasOccMask ? sampleOcc(u, v) : false;
        const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
        const chroma = maxC - minC;
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;

        let tr = -1;
        let tg = -1;
        let tb = -1;
        let mix = cov;

        if (!isOcc) {
          // 1. ALL GRASS & SHADED MEADOWS -> crisp bright alpine snow whites (preserving contour shading!)
          const isGrass = (g >= r + 3) && (g >= b + 2) && (luma >= 22);
          if (isGrass) {
            const tL = Math.max(0, Math.min(1, (luma - 28) / 145));
            tr = (206 + tL * 49) * modeMulR;
            tg = (220 + tL * 35) * modeMulG;
            tb = (234 + tL * 21) * modeMulB;
            mix = Math.min(1, cov * 1.12);
          } else if (chroma <= 42 && luma >= 28 && luma <= 220) {
            // 2. STREETS, ROADS, SIDEWALKS, PATHS & PLAZAS -> distinct cool silver-white winter street shade
            // Preserves vivid yellow crosswalks (chroma > 42) and crisp dark shadow edges
            const tL = Math.max(0, Math.min(1, (luma - 28) / 165));
            tr = (186 + tL * 48) * modeMulR;
            tg = (195 + tL * 46) * modeMulG;
            tb = (207 + tL * 43) * modeMulB;
            mix = Math.min(1, cov * 0.95);
          }
        } else {
          // 3. BUILDING ROOFS ONLY (bright warm terracotta/brown pitched roof tiles) -> distinct warm-ivory roof snow
          // Dark brown wooden chalet facades (r < 122), grey/beige walls, windows & green trees stay 100% UNTOUCHED!
          const isPitchedRoof = (r >= 120) && (r > b + 20) && (r > g + 5) && (g > b + 5) && (luma >= 92) && (luma <= 218);
          const isBakedBlossom = (r > g + 22) && (b > g + 10) && (r >= 165);
          if (isPitchedRoof) {
            const tL = Math.max(0, Math.min(1, (luma - 92) / 125));
            tr = (228 + tL * 26) * modeMulR;
            tg = (225 + tL * 26) * modeMulG;
            tb = (218 + tL * 28) * modeMulB;
            mix = Math.min(1, cov * 0.92);
          } else if (isBakedBlossom) {
            // Frost spring cherry-blossom trees into crisp winter snow-dusted crowns
            const tL = Math.max(0, Math.min(1, (luma - 110) / 130));
            tr = (184 + tL * 56) * modeMulR;
            tg = (198 + tL * 48) * modeMulG;
            tb = (212 + tL * 38) * modeMulB;
            mix = cov * 0.92;
          }
        }

        if (tr >= 0) {
          data[idx] = Math.min(255, Math.max(0, Math.round(r + (tr - r) * mix)));
          data[idx + 1] = Math.min(255, Math.max(0, Math.round(g + (tg - g) * mix)));
          data[idx + 2] = Math.min(255, Math.max(0, Math.round(b + (tb - b) * mix)));
        }
      }
    }

    gctx.putImageData(imgData, 0, 0);

    if (snowTileCache.size >= SNOW_TILE_CACHE_MAX) {
      const oldest = snowTileCache.keys().next().value;
      if (oldest !== undefined) snowTileCache.delete(oldest);
    }
    snowTileCache.set(cacheKey, c);
    return c;
  }

  function getDebugState() {
    return {
      ready,
      width,
      height,
      vegPixelCount,
      canopyPixelCount,
      snowPixelCount,
      lastKey,
      bakeCount,
      hasColor,
      hasAccent,
      snowTileCacheSize: snowTileCache.size,
    };
  }

  return {
    initFromDayImage,
    buildMasks: initFromDayImage,
    draw,
    getSnowTile,
    getDebugState,
  };
}
