/**
 * Kilchberg Micro-Magic Moments Plugin (Kilchberg v15.0 — Wave 3).
 *
 * Signature hyper-local Kilchberg vignettes, 100% pure analytical determinism
 * (zero unseeded RNG, zero per-frame radial gradients, zero cumulative drift):
 *
 *   1. Seebad Kilchberg Diving Splash (13:00–18:00, summer, sunny, !night, >= 20°C):
 *      - Complementary anchored floating wooden Badi diving platform + 1m springboard
 *        at (0.4175, 0.7325) with lakeward splashdown at (0.4199, 0.7342),
 *        runtime-guarded by depthMgr.isWaterUV.
 *      - Diver climbs side ladder, bounces on springboard, executes parabolic dive arc,
 *        triggers a crisp 5-frame pixel water splash + expanding ripple rings, and swims back.
 *
 *   2. Dawn Duckling Parade (05:45–07:30, !winter, dry):
 *      - Mother mallard leading 5 tiny pixel ducklings in a smooth single-file line
 *        along the Navillepark cove shoreline (non-overlapping with wildlife.js),
 *        runtime-guarded by depthMgr.isWaterUV, with V-wake pixels & staggered ripples.
 *
 *   3. Lindt Home of Chocolate — Maître Chocolatier Espresso Break & Golden Shimmer:
 *      - Espresso Break (10:15–10:30 & 15:00–15:15, dry): white-toque chocolatier steps
 *        out from the east café doorway [0.37915, 0.64915] to the bistro spot
 *        [0.37955, 0.64995] beside a tiny café table, sips espresso with a 1px rising
 *        steam wisp, and walks back inside (ground_y, depthMasked: true).
 *      - Golden Shimmer (11:00–14:30, !night, dry): faint warm golden chocolate-aroma
 *        wisps curling upward from Lindt atrium/façade [0.3783, 0.6470] + subtle golden
 *        sparkle motes on the air layer.
 */

import { hashString } from '../../sim/rng.js?v=16.10';
import { shadeHex } from '../../render/vehicles.js?v=16.10';
import { drawWaterRipples } from '../draw.js?v=16.10';

// ── Time Windows (seconds of Europe/Zurich day) ────────────────────────────────
const SEEBAD_START_SEC = 13 * 3600;                  // 13:00 (46800)
const SEEBAD_END_SEC = 18 * 3600;                    // 18:00 (64800)
const SEEBAD_MIN_TEMP_C = 20;
const DIVE_PERIOD_SEC = 14.0;

const DUCKLING_START_SEC = 5 * 3600 + 45 * 60;       // 05:45 (20700)
const DUCKLING_END_SEC = 7 * 3600 + 30 * 60;         // 07:30 (27000)
const PARADE_PERIOD_SEC = 110.0;
const DUCKLING_COUNT = 5;
const DUCKLING_TRAIL_DT = 1.15;

const CHOC_MORNING_START_SEC = 10 * 3600 + 15 * 60;  // 10:15 (36900)
const CHOC_MORNING_END_SEC = 10 * 3600 + 30 * 60;    // 10:30 (37800)
const CHOC_AFTERNOON_START_SEC = 15 * 3600;          // 15:00 (54000)
const CHOC_AFTERNOON_END_SEC = 15 * 3600 + 15 * 60;  // 15:15 (54900)
const CHOC_STEP_OUT_SEC = 18.0;
const CHOC_RETURN_START_SEC = 882.0;
const CHOC_WINDOW_DUR_SEC = 900.0;

const SHIMMER_START_SEC = 11 * 3600;                 // 11:00 (39600)
const SHIMMER_END_SEC = 14 * 3600 + 30 * 60;         // 14:30 (52200)

// ── Verified Kilchberg UV Coordinates ──────────────────────────────────────────
const SEEBAD_RAFT_CANDIDATES = [
  [0.4175, 0.7325],
  [0.4195, 0.7340],
  [0.4155, 0.7345],
  [0.4235, 0.7320],
];
const SEEBAD_BOARD_TIP_DU = 0.0014;
const SEEBAD_BOARD_TIP_DV = 0.0010;
const SEEBAD_SPLASH_DU = 0.0024;
const SEEBAD_SPLASH_DV = 0.0017;

const DIVER_SUITS = ['#f43f5e', '#0ea5e9', '#f59e0b'];
const DIVER_CAPS = ['#ffffff', '#fde047', '#38bdf8'];

const DUCKLING_PARADE_FALLBACK = [
  [0.45840, 0.67597],
  [0.46427, 0.66992],
  [0.46925, 0.66407],
  [0.47371, 0.65910],
  [0.47858, 0.65513],
  [0.48441, 0.65139],
  [0.49104, 0.64732],
  [0.49779, 0.64328],
  [0.50366, 0.63969],
];
const SHORELINE_LAKE_OFFSET_U = 0.0036;
const SHORELINE_LAKE_OFFSET_V = 0.0054;
const WATER_NUDGE_U = 0.0014;
const WATER_NUDGE_V = 0.0018;

const LINDT_DOOR_UV = [0.37915, 0.64915];
const LINDT_SPOT_UV = [0.37955, 0.64995];
const LINDT_TABLE_DU = 0.00035;
const LINDT_TABLE_DV = 0.00010;
const LINDT_FALLBACK_D16 = 26885;
const LINDT_ATRIUM_FALLBACK = [0.3783, 0.6470];

// Pre-computed deterministic seeds for golden shimmer wisps & motes
const WISP_SEEDS = [0, 1, 2, 3, 4].map((i) => {
  const h = hashString(`kilchberg:micro_magic:wisp:${i}`);
  return {
    phaseOff: (h & 0xffff) / 65536,
    offsetX: ((i - 2) * 3.1) + ((((h >>> 16) & 0xff) / 255) - 0.5) * 1.4,
    offsetY: ((((h >>> 24) & 0xff) / 255) - 0.5) * 1.8,
    speed: 0.14 + (i % 3) * 0.024,
    risePx: 14 + (i % 3) * 4,
    ampPx: 1.4 + (i % 2) * 0.6,
    colorIdx: i % 3,
  };
});
const WISP_COLORS = ['255, 216, 117', '245, 158, 11', '253, 230, 138'];

const MOTE_SEEDS = [0, 1, 2, 3].map((i) => {
  const h = hashString(`kilchberg:micro_magic:mote:${i}`);
  return {
    phaseOff: (h & 0xffff) / 65536,
    dx: ((i - 1.5) * 5.2) + ((((h >>> 16) & 0xff) / 255) - 0.5) * 2.0,
    dy: -4.0 - (i % 3) * 5.0,
    freq: 0.55 + (i % 3) * 0.17,
    color: (i % 2 === 0) ? '#fffbeb' : '#ffd84a',
  };
});

// ── Pure Deterministic Math Helpers ────────────────────────────────────────────
function posMod(x, m) {
  if (!Number.isFinite(x) || !Number.isFinite(m) || m <= 0) return 0;
  return ((x % m) + m) % m;
}

function clamp01(v) {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

function inferSeasonFromMonth(month) {
  if (!Number.isFinite(month)) return null;
  const m = Math.floor(month);
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

function resolveSimSec(clockSnap, fallbackTSec = 0) {
  if (clockSnap && Number.isFinite(clockSnap.zurichSecOfDay)) {
    return posMod(clockSnap.zurichSecOfDay, 86400);
  }
  return Number.isFinite(fallbackTSec) ? fallbackTSec : 0;
}

function isStrictWater(depthMgr, u, v) {
  if (!depthMgr || typeof depthMgr.isWaterUV !== 'function') return true;
  return !!depthMgr.isWaterUV(u, v);
}

// ── Polyline Path Helper for Dawn Duckling Parade ──────────────────────────────
function buildParadePolyline(animData) {
  const raw = (animData && animData.ambient && Array.isArray(animData.ambient.shoreline))
    ? animData.ambient.shoreline
    : null;
  let pts;
  if (raw && raw.length > 38) {
    pts = [];
    for (let i = 30; i <= 38; i++) {
      const p = raw[i];
      if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
        pts.push([p[0] + SHORELINE_LAKE_OFFSET_U, p[1] + SHORELINE_LAKE_OFFSET_V]);
      }
    }
    if (pts.length < 4) pts = DUCKLING_PARADE_FALLBACK;
  } else {
    pts = DUCKLING_PARADE_FALLBACK;
  }

  const cum = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const du = pts[i][0] - pts[i - 1][0];
    const dv = pts[i][1] - pts[i - 1][1];
    total += Math.hypot(du, dv);
    cum.push(total);
  }
  return { pts, cum, total: Math.max(1e-6, total) };
}

function samplePolyline(poly, frac) {
  const f = clamp01(frac);
  const target = f * poly.total;
  const { pts, cum } = poly;
  for (let i = 1; i < cum.length; i++) {
    if (target <= cum[i] || i === cum.length - 1) {
      const segLen = Math.max(1e-9, cum[i] - cum[i - 1]);
      const t = clamp01((target - cum[i - 1]) / segLen);
      const u = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t;
      const v = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
      return [u, v];
    }
  }
  return pts[0];
}

function evalParadePos(poly, simSec) {
  const phase = posMod(simSec / PARADE_PERIOD_SEC, 1);
  const frac = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  const [u, v] = samplePolyline(poly, frac);

  const phaseNext = posMod((simSec + 0.25) / PARADE_PERIOD_SEC, 1);
  const fracNext = 0.5 - 0.5 * Math.cos(phaseNext * Math.PI * 2);
  const [un, vn] = samplePolyline(poly, fracNext);
  const du = un - u;
  const dv = vn - v;
  const len = Math.hypot(du, dv);
  const dirU = len > 1e-9 ? du / len : 1;
  const dirV = len > 1e-9 ? dv / len : -0.6;
  return { u, v, dirU, dirV };
}

// ── Pure Analytical State Evaluator (Exported for Unit Testing & Plugin) ───────
export function evalMicroMagicState(clockSnap, weatherSnap, mode, fallbackTSec = 0) {
  const simSec = resolveSimSec(clockSnap, fallbackTSec);
  const daySec = posMod(simSec, 86400);

  const effMode = (typeof mode === 'string' && mode)
    ? mode
    : ((clockSnap && clockSnap.effectivePreset) || 'day');
  const isNight = effMode === 'night';

  const season = (weatherSnap && weatherSnap.season)
    || (clockSnap && clockSnap.season)
    || inferSeasonFromMonth(clockSnap && clockSnap.month)
    || 'summer';
  const condition = (weatherSnap && weatherSnap.condition) || 'sunny';
  const temperatureC = (weatherSnap && Number.isFinite(weatherSnap.temperatureC))
    ? weatherSnap.temperatureC
    : null;
  const isDry = condition !== 'rain' && condition !== 'snow';

  // 1. Seebad Diving Splash: 13:00–18:00, summer, sunny, !night, temp >= 20°C (when finite)
  const seebadDivingActive = (
    daySec >= SEEBAD_START_SEC
    && daySec < SEEBAD_END_SEC
    && season === 'summer'
    && condition === 'sunny'
    && !isNight
    && (temperatureC === null || temperatureC >= SEEBAD_MIN_TEMP_C)
  );

  let seebadDiveStage = 'inactive';
  let seebadStageProg = 0;
  let seebadSplashFrame = -1;
  let seebadDiverIdx = 0;
  if (seebadDivingActive) {
    const cycle = posMod(simSec / DIVE_PERIOD_SEC, 1);
    seebadDiverIdx = posMod(Math.floor(simSec / DIVE_PERIOD_SEC), DIVER_SUITS.length);
    if (cycle < 0.22) {
      seebadDiveStage = 'climb';
      seebadStageProg = cycle / 0.22;
    } else if (cycle < 0.36) {
      seebadDiveStage = 'bounce';
      seebadStageProg = (cycle - 0.22) / 0.14;
    } else if (cycle < 0.52) {
      seebadDiveStage = 'dive';
      seebadStageProg = (cycle - 0.36) / 0.16;
    } else if (cycle < 0.76) {
      seebadDiveStage = 'splash';
      seebadStageProg = (cycle - 0.52) / 0.24;
      seebadSplashFrame = Math.min(4, Math.floor(seebadStageProg * 5));
    } else {
      seebadDiveStage = 'swim_back';
      seebadStageProg = (cycle - 0.76) / 0.24;
    }
  }

  // 2. Dawn Duckling Parade: 05:45–07:30, !winter, dry
  const ducklingParadeActive = (
    daySec >= DUCKLING_START_SEC
    && daySec < DUCKLING_END_SEC
    && season !== 'winter'
    && isDry
  );
  const ducklingCount = ducklingParadeActive ? DUCKLING_COUNT : 0;

  // 3A. Lindt Chocolatier Espresso Break: 10:15–10:30 & 15:00–15:15, dry
  let breakElapsed = -1;
  if (isDry) {
    if (daySec >= CHOC_MORNING_START_SEC && daySec < CHOC_MORNING_END_SEC) {
      breakElapsed = daySec - CHOC_MORNING_START_SEC;
    } else if (daySec >= CHOC_AFTERNOON_START_SEC && daySec < CHOC_AFTERNOON_END_SEC) {
      breakElapsed = daySec - CHOC_AFTERNOON_START_SEC;
    }
  }
  const chocolatierWindowActive = breakElapsed >= 0 && breakElapsed < CHOC_WINDOW_DUR_SEC;
  let chocolatierOutside = false;
  let chocolatierStage = 'inactive';
  let chocolatierWalkFrac = 0;
  let chocolatierSipping = false;
  if (chocolatierWindowActive) {
    chocolatierOutside = true;
    if (breakElapsed < CHOC_STEP_OUT_SEC) {
      chocolatierStage = 'stepping_out';
      chocolatierWalkFrac = clamp01(breakElapsed / CHOC_STEP_OUT_SEC);
    } else if (breakElapsed < CHOC_RETURN_START_SEC) {
      chocolatierStage = 'espresso_sip';
      chocolatierWalkFrac = 1.0;
      chocolatierSipping = Math.sin((breakElapsed - CHOC_STEP_OUT_SEC) * 0.9) > 0.45;
    } else {
      chocolatierStage = 'returning';
      chocolatierWalkFrac = clamp01(1.0 - (breakElapsed - CHOC_RETURN_START_SEC) / (CHOC_WINDOW_DUR_SEC - CHOC_RETURN_START_SEC));
    }
  }

  // 3B. Lindt Golden Shimmer & Chocolate-Aroma Wisps: 11:00–14:30, !night, dry
  const goldenShimmerActive = (
    daySec >= SHIMMER_START_SEC
    && daySec < SHIMMER_END_SEC
    && !isNight
    && isDry
  );

  const activeCount = (seebadDivingActive ? 1 : 0)
    + (ducklingParadeActive ? 1 : 0)
    + (chocolatierWindowActive ? 1 : 0)
    + (goldenShimmerActive ? 1 : 0);

  return {
    simSec,
    daySec,
    season,
    condition,
    mode: effMode,
    seebadDivingActive,
    seebadDiveStage,
    seebadStageProg,
    seebadSplashFrame,
    seebadDiverIdx,
    ducklingParadeActive,
    ducklingCount,
    chocolatierWindowActive,
    chocolatierOutside,
    chocolatierStage,
    chocolatierWalkFrac,
    chocolatierSipping,
    chocolatierBreakElapsed: breakElapsed,
    goldenShimmerActive,
    activeCount,
  };
}

// ── Pixel-Art Drawing Primitives ───────────────────────────────────────────────
function drawSeebadRaftAndBoard(ctx, rx, ry, bx, by, s, mode, simSec, boardFlexPx) {
  const safeS = (Number.isFinite(s) && s > 0) ? s : 1;
  const p = Math.max(1.0, safeS);
  const px = (n) => Math.max(1, Math.round(n * p));
  const ix = Math.round(rx);
  const iy = Math.round(ry);

  // Gentle water ripples lapping around the floating raft
  drawWaterRipples(ctx, ix, iy + px(1), safeS, simSec, {
    count: 2,
    speed: 0.32,
    minR: 4.5,
    maxR: 9.0,
    isNight: mode === 'night',
    isSunset: mode === 'sunset',
    alpha: 0.34,
  });

  // Raft water shadow
  ctx.fillStyle = 'rgba(10, 32, 46, 0.36)';
  ctx.fillRect(ix - px(6), iy + px(2), px(13), px(3));

  // Blue flotation pontoons underneath
  ctx.fillStyle = shadeHex('#2563eb', 0.9, mode);
  ctx.fillRect(ix - px(5.5), iy + px(1), px(11), px(1.5));

  // Wooden Badi raft deck planks (sun-bleached Swiss larch)
  ctx.fillStyle = shadeHex('#92623a', 1.0, mode);
  ctx.fillRect(ix - px(6), iy - px(2), px(12), px(3.5));
  ctx.fillStyle = shadeHex('#c49a6c', 1.04, mode);
  ctx.fillRect(ix - px(5.5), iy - px(2), px(11), px(2.2));

  // Plank seam lines
  ctx.fillStyle = shadeHex('#784c28', 1.0, mode);
  ctx.fillRect(ix - px(5.5), iy - px(0.8), px(11), Math.max(1, Math.round(0.45 * p)));

  // Chrome side ladder on SW edge of raft
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(ix - px(6.5), iy - px(2.5), Math.max(1, Math.round(0.6 * p)), px(4.5));
  ctx.fillRect(ix - px(5.2), iy - px(2.5), Math.max(1, Math.round(0.6 * p)), px(4.5));
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(ix - px(6.5), iy - px(0.8), px(1.8), Math.max(1, Math.round(0.5 * p)));
  ctx.fillRect(ix - px(6.5), iy + px(0.6), px(1.8), Math.max(1, Math.round(0.5 * p)));

  // 1m Springboard pedestal & flexing plank extending SE toward (bx, by)
  const pedX = ix + px(2);
  const pedY = iy - px(3.5);
  ctx.fillStyle = shadeHex('#64748b', 1.0, mode);
  ctx.fillRect(pedX, pedY, px(1.6), px(2.4));

  const tipX = Math.round(bx);
  const tipY = Math.round(by - 2.6 * p + boardFlexPx);
  ctx.save();
  ctx.strokeStyle = shadeHex('#f8fafc', 1.0, mode);
  ctx.lineWidth = Math.max(1.2, 1.5 * p);
  ctx.beginPath();
  ctx.moveTo(pedX, pedY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();
  ctx.restore();

  // Blue grip pad at springboard tip
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(tipX - px(0.8), tipY - px(0.5), px(1.6), px(1.0));
}

function drawDiverFigure(ctx, x, y, s, suitCol, capCol, tucked) {
  const p = Math.max(0.9, s);
  const ix = Math.round(x);
  const iy = Math.round(y);
  const w = (n) => Math.max(1, Math.round(n * p));

  if (tucked) {
    // Compact cannonball/tuck mid-air silhouette
    ctx.fillStyle = suitCol;
    ctx.fillRect(ix - w(1.2), iy - w(2.2), w(2.4), w(2.0));
    ctx.fillStyle = '#ecc29c';
    ctx.fillRect(ix - w(1.5), iy - w(1.4), w(3.0), w(1.1));
    ctx.fillStyle = capCol;
    ctx.fillRect(ix - w(0.8), iy - w(3.1), w(1.6), w(1.1));
    return;
  }

  // Upright / climbing / bouncing swimmer
  ctx.fillStyle = '#ecc29c';
  ctx.fillRect(ix - w(0.8), iy - w(1.8), w(0.7), w(1.8));
  ctx.fillRect(ix + w(0.1), iy - w(1.8), w(0.7), w(1.8));
  ctx.fillStyle = suitCol;
  ctx.fillRect(ix - w(1.0), iy - w(3.7), w(2.0), w(2.1));
  ctx.fillStyle = '#ecc29c';
  ctx.fillRect(ix - w(0.7), iy - w(4.9), w(1.4), w(1.2));
  ctx.fillStyle = capCol;
  ctx.fillRect(ix - w(0.75), iy - w(5.3), w(1.5), w(0.75));
}

function drawFiveFrameSplash(ctx, sx, sy, s, frame, stageProg, simSec, mode, capCol) {
  const safeS = (Number.isFinite(s) && s > 0) ? s : 1;
  const p = Math.max(1.0, safeS);
  const ix = Math.round(sx);
  const iy = Math.round(sy);
  const w = (n) => Math.max(1, Math.round(n * p));
  const white = mode === 'sunset' ? '#fff4e0' : '#f4fdff';
  const foam = mode === 'sunset' ? 'rgba(255, 232, 198, 0.85)' : 'rgba(218, 246, 255, 0.88)';
  const spray = mode === 'sunset' ? 'rgba(255, 224, 182, 0.72)' : 'rgba(186, 234, 255, 0.78)';

  if (frame === 0) {
    // Frame 0: Bright white impact core (3x2 px) + tight foam ring
    ctx.fillStyle = foam;
    ctx.fillRect(ix - w(2.5), iy - w(0.8), w(5), w(2.2));
    ctx.fillStyle = white;
    ctx.fillRect(ix - w(1.5), iy - w(1.2), w(3), w(2));
  } else if (frame === 1) {
    // Frame 1: Tall central water crown (2x5 px) + 4 symmetric diagonal pixel droplets
    ctx.fillStyle = foam;
    ctx.fillRect(ix - w(3.0), iy - w(0.6), w(6), w(1.8));
    ctx.fillStyle = white;
    ctx.fillRect(ix - w(1.0), iy - w(5.0), w(2), w(5));
    ctx.fillStyle = spray;
    ctx.fillRect(ix - w(3.2), iy - w(3.8), w(1.2), w(1.2));
    ctx.fillRect(ix + w(2.0), iy - w(3.8), w(1.2), w(1.2));
    ctx.fillRect(ix - w(2.2), iy - w(5.6), w(1.0), w(1.0));
    ctx.fillRect(ix + w(1.2), iy - w(5.6), w(1.0), w(1.0));
  } else if (frame === 2) {
    // Frame 2: Wide fan of 6 pixel droplets arcing outward + inner white foam ring
    drawWaterRipples(ctx, ix, iy, safeS, stageProg, {
      count: 1,
      speed: 1.0,
      minR: 2.2,
      maxR: 5.5,
      isSunset: mode === 'sunset',
      alpha: 0.72,
    });
    ctx.fillStyle = white;
    ctx.fillRect(ix - w(2.2), iy - w(1.0), w(4.4), w(1.6));
    const fan = [
      [-4.6, -2.8], [-3.2, -5.0], [-1.2, -6.2],
      [1.2, -6.2], [3.2, -5.0], [4.6, -2.8],
    ];
    ctx.fillStyle = white;
    for (let i = 0; i < fan.length; i++) {
      ctx.fillRect(ix + Math.round(fan[i][0] * p), iy + Math.round(fan[i][1] * p), w(1.1), w(1.1));
    }
  } else if (frame === 3) {
    // Frame 3: Falling spray droplets + 2 expanding pixel-snapped concentric water rings
    drawWaterRipples(ctx, ix, iy, safeS, simSec, {
      count: 2,
      speed: 0.85,
      minR: 3.0,
      maxR: 9.2,
      isSunset: mode === 'sunset',
      alpha: 0.65,
    });
    ctx.fillStyle = spray;
    const drops = [[-5.2, -1.2], [-3.4, -2.4], [0, -3.0], [3.4, -2.4], [5.2, -1.2]];
    for (let i = 0; i < drops.length; i++) {
      ctx.fillRect(ix + Math.round(drops[i][0] * p), iy + Math.round(drops[i][1] * p), w(1.0), w(1.0));
    }
  } else {
    // Frame 4: Fading outer ripple + surfacing swimmer head & arms
    drawWaterRipples(ctx, ix, iy, safeS, simSec, {
      count: 2,
      speed: 0.55,
      minR: 4.5,
      maxR: 11.0,
      isSunset: mode === 'sunset',
      alpha: 0.44,
    });
    ctx.fillStyle = foam;
    ctx.fillRect(ix - w(2.0), iy - w(0.4), w(4.0), w(1.0));
    ctx.fillStyle = '#ecc29c';
    ctx.fillRect(ix - w(1.8), iy - w(0.8), w(1.0), w(0.8));
    ctx.fillRect(ix + w(0.8), iy - w(0.8), w(1.0), w(0.8));
    ctx.fillStyle = capCol;
    ctx.fillRect(ix - w(0.7), iy - w(1.5), w(1.4), w(1.2));
  }
}

function drawMotherDuck(ctx, x, y, dirX, dirY, s, simSec, mode) {
  const safeS = (Number.isFinite(s) && s > 0) ? s : 1;
  const p = Math.max(0.9, safeS);
  const ix = Math.round(x);
  const iy = Math.round(y);
  const w = (n) => Math.max(1, Math.round(n * p));
  const facing = dirX >= 0 ? 1 : -1;

  // Soft V-wake pixels trailing behind mother duck
  const wakeCol = mode === 'sunset' ? 'rgba(255, 224, 182, 0.45)' : 'rgba(226, 246, 255, 0.52)';
  ctx.fillStyle = wakeCol;
  for (let i = 1; i <= 3; i++) {
    const bx = ix - Math.round(dirX * i * 2.2 * p);
    const by = iy - Math.round(dirY * i * 1.4 * p);
    const spread = Math.round(i * 0.9 * p);
    ctx.fillRect(bx - spread, by + Math.round(0.4 * p), w(1.0), w(0.7));
    ctx.fillRect(bx + spread, by - Math.round(0.4 * p), w(1.0), w(0.7));
  }

  // Subtle concentric water ripple
  drawWaterRipples(ctx, ix, iy + w(0.5), safeS, simSec, {
    count: 1,
    speed: 0.52,
    minR: 1.6,
    maxR: 4.2,
    isSunset: mode === 'sunset',
    alpha: 0.36,
  });

  // Water shadow
  ctx.fillStyle = 'rgba(12, 34, 48, 0.30)';
  ctx.fillRect(ix - w(2.0), iy + w(0.4), w(4.0), w(1.2));

  // Mottled brown mallard body
  ctx.fillStyle = shadeHex('#8c6239', 1.0, mode);
  ctx.fillRect(ix - w(2.0), iy - w(1.2), w(4.0), w(1.9));
  // Lighter flank highlight
  ctx.fillStyle = shadeHex('#b58d5d', 1.02, mode);
  ctx.fillRect(ix - w(1.2), iy - w(1.0), w(2.2), w(1.0));
  // Blue wing speculum accent
  ctx.fillStyle = shadeHex('#3b5998', 1.0, mode);
  ctx.fillRect(ix - w(0.6), iy - w(0.6), w(1.2), w(0.7));
  // Dark head & orange beak
  const hx = ix + Math.round(facing * 1.7 * p);
  ctx.fillStyle = shadeHex('#4a3520', 1.0, mode);
  ctx.fillRect(hx - w(0.7), iy - w(2.4), w(1.5), w(1.4));
  ctx.fillStyle = '#e67e22';
  ctx.fillRect(hx + Math.round(facing * 0.8 * p), iy - w(1.8), w(0.9), w(0.6));
}

function drawTinyDuckling(ctx, x, y, dirX, s, k, simSec, mode) {
  const p = Math.max(0.85, s);
  const bob = Math.round(Math.sin(simSec * 2.8 + k * 1.3) * 0.45 * p);
  const ix = Math.round(x);
  const iy = Math.round(y) + bob;
  const w = (n) => Math.max(1, Math.round(n * p));
  const facing = dirX >= 0 ? 1 : -1;

  // Staggered tiny white water ripple
  const ripProg = posMod(simSec * 0.65 + k * 0.19, 1);
  const ripA = (1 - ripProg) * 0.40;
  if (ripA > 0.05) {
    ctx.fillStyle = `rgba(232, 248, 255, ${ripA.toFixed(2)})`;
    const rSpread = Math.round((1.2 + ripProg * 2.2) * p);
    ctx.fillRect(ix - rSpread, iy + w(0.5), w(0.9), w(0.6));
    ctx.fillRect(ix + rSpread - w(0.9), iy + w(0.5), w(0.9), w(0.6));
  }

  // Warm ochre water underside
  ctx.fillStyle = shadeHex('#ca8a04', 1.0, mode);
  ctx.fillRect(ix - w(1.1), iy - w(0.2), w(2.2), w(0.9));
  // Golden-yellow downy body (2-3px crisp duckling)
  ctx.fillStyle = shadeHex((k % 2 === 0) ? '#facc15' : '#eab308', 1.04, mode);
  ctx.fillRect(ix - w(1.1), iy - w(1.1), w(2.2), w(1.1));
  // Tiny head + 1px orange bill
  const hx = ix + Math.round(facing * 0.9 * p);
  ctx.fillStyle = shadeHex('#facc15', 1.05, mode);
  ctx.fillRect(hx - w(0.45), iy - w(1.8), w(1.0), w(0.9));
  ctx.fillStyle = '#ea580c';
  ctx.fillRect(hx + Math.round(facing * 0.55 * p), iy - w(1.4), w(0.7), w(0.5));
}

function drawBistroTable(ctx, tx, ty, s, mode) {
  const p = Math.max(0.9, s);
  const ix = Math.round(tx);
  const iy = Math.round(ty);
  const w = (n) => Math.max(1, Math.round(n * p));

  // Ground shadow
  ctx.fillStyle = 'rgba(18, 24, 32, 0.28)';
  ctx.fillRect(ix - w(1.8), iy + w(0.2), w(3.6), w(1.0));
  // Wrought-iron café pedestal
  ctx.fillStyle = '#334155';
  ctx.fillRect(ix - w(0.4), iy - w(2.4), w(0.8), w(2.6));
  ctx.fillRect(ix - w(1.1), iy - w(0.2), w(2.2), w(0.6));
  // Marble tabletop
  ctx.fillStyle = shadeHex('#e2e8f0', 1.0, mode);
  ctx.fillRect(ix - w(1.8), iy - w(3.1), w(3.6), w(1.0));
  ctx.fillStyle = shadeHex('#ffffff', 1.0, mode);
  ctx.fillRect(ix - w(1.5), iy - w(3.2), w(3.0), w(0.6));
}

function drawChocolatier(ctx, x, y, s, mode, stage, simSec, sipping) {
  const p = Math.max(0.9, s);
  const ix = Math.round(x);
  const iy = Math.round(y);
  const w = (n) => Math.max(1, Math.round(n * p));

  const isWalking = stage === 'stepping_out' || stage === 'returning';
  const walkPhase = isWalking ? simSec * 4.6 : 0;
  const step = isWalking ? Math.round(Math.sin(walkPhase) * 0.85 * p) : 0;
  const bounce = isWalking ? Math.round(Math.abs(Math.sin(walkPhase)) * 0.25 * p) : 0;
  const facing = stage === 'returning' ? -1 : 1;

  // Isometric ground shadow
  ctx.fillStyle = mode === 'night' ? 'rgba(6, 10, 20, 0.45)' : 'rgba(18, 24, 32, 0.30)';
  ctx.fillRect(ix - w(1.6), iy, w(3.2), w(1.0));

  // Dark chef trousers / apron legs
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(ix - w(0.9) + step, iy - w(2.3), w(0.9), w(2.3));
  ctx.fillRect(ix + w(0.1) - step, iy - w(2.3), w(0.9), w(2.3));

  // White double-breasted chocolatier jacket
  const torsoY = iy - w(4.8) - bounce;
  ctx.fillStyle = shadeHex('#f8fafc', 1.0, mode);
  ctx.fillRect(ix - w(1.1), torsoY, w(2.2), w(2.6));
  // Subtle jacket buttons & apron waist tie
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(ix - w(0.3), torsoY + w(0.6), w(0.5), w(0.5));
  ctx.fillRect(ix - w(0.3), torsoY + w(1.4), w(0.5), w(0.5));
  ctx.fillStyle = '#334155';
  ctx.fillRect(ix - w(1.1), torsoY + w(2.2), w(2.2), w(0.6));

  // Arms
  const cupLift = (!isWalking && sipping) ? w(1.2) : 0;
  ctx.fillStyle = shadeHex('#f1f5f9', 1.0, mode);
  ctx.fillRect(ix - w(1.5), torsoY + w(0.3), w(0.6), w(1.7));
  ctx.fillRect(ix + w(1.0), torsoY + w(0.3) - cupLift, w(0.6), w(1.7));

  // Head
  const headY = iy - w(6.1) - bounce;
  ctx.fillStyle = '#ecc29c';
  ctx.fillRect(ix - w(0.7), headY, w(1.4), w(1.3));

  // Unmistakable tall white pleated Maître Chocolatier toque
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(ix - w(0.9), headY - w(2.6), w(1.8), w(2.6));
  ctx.fillRect(ix - w(1.15), headY - w(2.4), w(2.3), w(1.4));
  // Pleat shading on toque
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(ix - w(0.25), headY - w(2.4), w(0.45), w(2.2));
  ctx.fillRect(ix + w(0.55), headY - w(2.2), w(0.4), w(1.9));

  // Tiny espresso cup + 1px rising steam wisp during espresso_sip
  if (stage === 'espresso_sip') {
    const cupX = ix + Math.round(facing * 1.45 * p);
    const cupY = torsoY + w(1.0) - cupLift;
    ctx.fillStyle = '#fffbeb';
    ctx.fillRect(cupX, cupY, w(0.95), w(0.9));
    ctx.fillStyle = '#78350f';
    ctx.fillRect(cupX + w(0.1), cupY, w(0.75), w(0.35));

    // 1px warm rising steam wisp from espresso cup
    const steamAge = posMod(simSec * 0.75, 1);
    const steamAlpha = (1 - steamAge) * 0.65;
    if (steamAlpha > 0.08) {
      const sx = cupX + Math.round(Math.sin(steamAge * 5.0) * 0.7 * p);
      const sy = cupY - Math.round((0.8 + steamAge * 3.4) * p);
      ctx.fillStyle = `rgba(255, 248, 226, ${steamAlpha.toFixed(2)})`;
      ctx.fillRect(sx, sy, Math.max(1, Math.round(0.75 * p)), Math.max(1, Math.round(0.75 * p)));
    }
  }
}

function drawGoldenShimmer(ctx, ax, ay, s, simSec, wind) {
  const p = Math.max(0.9, s);
  const w = (n) => Math.max(1, Math.round(n * p));
  const wx = wind && Number.isFinite(wind.vx)
    ? wind.vx
    : (wind && Number.isFinite(wind.wx) ? wind.wx : 0.6);
  const wy = wind && Number.isFinite(wind.vy)
    ? wind.vy
    : (wind && Number.isFinite(wind.wy) ? wind.wy : -0.15);

  // 5 curling golden-amber chocolate-aroma wisps
  for (let i = 0; i < WISP_SEEDS.length; i++) {
    const ws = WISP_SEEDS[i];
    const age = posMod(simSec * ws.speed + ws.phaseOff, 1);
    const env = (age < 0.18 ? age / 0.18 : 1.0) * (1.0 - age);
    const baseAlpha = (0.20 + (i % 3) * 0.06) * env;
    if (baseAlpha <= 0.02) continue;

    const rgb = WISP_COLORS[ws.colorIdx];
    const baseX = ax + ws.offsetX * p;
    const baseY = ay + ws.offsetY * p;

    // 4 pixel-snapped ribbon segments forming a gentle curling vertical wisp
    for (let seg = 0; seg < 4; seg++) {
      const segFrac = clamp01(age + seg * 0.08);
      const segAlpha = baseAlpha * (1.0 - seg * 0.18);
      if (segAlpha <= 0.02) continue;
      const curlX = Math.sin(segFrac * 7.5 + i * 1.9) * ws.ampPx * p;
      const px = Math.round(baseX + curlX + segFrac * wx * 5.0 * p);
      const py = Math.round(baseY - segFrac * ws.risePx * p + segFrac * wy * 2.0 * p);
      ctx.fillStyle = `rgba(${rgb}, ${segAlpha.toFixed(2)})`;
      ctx.fillRect(px, py, w(1.2), w(1.6));
    }
  }

  // 4 subtle warm golden sparkle motes pulsing slowly in midday sun
  for (let i = 0; i < MOTE_SEEDS.length; i++) {
    const ms = MOTE_SEEDS[i];
    const pulse = 0.5 + 0.5 * Math.sin(simSec * ms.freq * Math.PI * 2 + ms.phaseOff * Math.PI * 2);
    const alpha = 0.16 + pulse * 0.34;
    const mx = Math.round(ax + ms.dx * p + Math.sin(simSec * 0.35 + i) * 1.1 * p);
    const my = Math.round(ay + ms.dy * p - pulse * 1.5 * p);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ms.color;
    ctx.fillRect(mx, my, w(1.1), w(1.1));
    if (pulse > 0.65) {
      ctx.fillRect(mx - w(0.8), my, w(2.7), Math.max(1, Math.round(0.6 * p)));
      ctx.fillRect(mx, my - w(0.8), Math.max(1, Math.round(0.6 * p)), w(2.7));
    }
    ctx.restore();
  }
}

// ── Plugin Factory ─────────────────────────────────────────────────────────────
export function createMicroMagicPlugin() {
  let paradePoly = null;
  let lastState = evalMicroMagicState(null, null, 'day', 0);
  let lastCounts = { microMagicDivers: 0, microMagicDucklings: 0, microMagicChocolatier: 0 };
  let cachedInspectables = [];

  function resolveClockAndWeather(ctx) {
    const clockSnap = (ctx && (ctx.clock || ctx.clockSnap)) || null;
    const weatherSnap = (ctx && (ctx.weather || ctx.weatherSnap || (ctx.shared && ctx.shared.weather))) || null;
    return { clockSnap, weatherSnap };
  }

  function makeTelemetry(st) {
    return {
      seebadDivingActive: st.seebadDivingActive,
      seebadDiveStage: st.seebadDiveStage,
      seebadSplashFrame: st.seebadSplashFrame,
      ducklingParadeActive: st.ducklingParadeActive,
      ducklingCount: st.ducklingCount,
      chocolatierWindowActive: st.chocolatierWindowActive,
      chocolatierOutside: st.chocolatierOutside,
      chocolatierStage: st.chocolatierStage,
      goldenShimmerActive: st.goldenShimmerActive,
      activeCount: st.activeCount,
    };
  }

  function resolveSeebadRaftUV(depthMgr) {
    for (let i = 0; i < SEEBAD_RAFT_CANDIDATES.length; i++) {
      const [ru, rv] = SEEBAD_RAFT_CANDIDATES[i];
      const su = ru + SEEBAD_SPLASH_DU;
      const sv = rv + SEEBAD_SPLASH_DV;
      if (isStrictWater(depthMgr, ru, rv) && isStrictWater(depthMgr, su, sv)) {
        return {
          raftU: ru,
          raftV: rv,
          boardU: ru + SEEBAD_BOARD_TIP_DU,
          boardV: rv + SEEBAD_BOARD_TIP_DV,
          splashU: su,
          splashV: sv,
        };
      }
    }
    return null;
  }

  return {
    id: 'micro_magic',
    name: 'Kilchberg Micro-Magic Moments',
    category: 'ambient',
    layers: ['water', 'ground_y', 'landmark', 'air'],
    priority: 44,
    enabledByDefault: true,

    init(ctx) {
      paradePoly = buildParadePolyline(ctx && ctx.animData);
      lastState = evalMicroMagicState(null, null, 'day', 0);
      lastCounts = { microMagicDivers: 0, microMagicDucklings: 0, microMagicChocolatier: 0 };
      cachedInspectables = [];
    },

    update(_dt, ctx) {
      if (!paradePoly && ctx && ctx.animData) {
        paradePoly = buildParadePolyline(ctx.animData);
      }
      const { clockSnap, weatherSnap } = resolveClockAndWeather(ctx);
      const st = evalMicroMagicState(clockSnap, weatherSnap, ctx && ctx.mode, ctx && ctx.tSec);
      lastState = st;
      lastCounts = {
        microMagicDivers: st.seebadDivingActive ? 1 : 0,
        microMagicDucklings: st.ducklingParadeActive ? (1 + DUCKLING_COUNT) : 0,
        microMagicChocolatier: st.chocolatierOutside ? 1 : 0,
      };
      if (ctx && ctx.shared) {
        ctx.shared.microMagicTelemetry = makeTelemetry(st);
      }
    },

    getDrawables(cam, ctx) {
      if (!ctx || typeof ctx.toX !== 'function' || typeof ctx.toY !== 'function') {
        cachedInspectables = [];
        return [];
      }
      if (!paradePoly) {
        paradePoly = buildParadePolyline(ctx.animData);
      }

      const { clockSnap, weatherSnap } = resolveClockAndWeather(ctx);
      const st = evalMicroMagicState(clockSnap, weatherSnap, ctx.mode, ctx.tSec);
      lastState = st;
      lastCounts = {
        microMagicDivers: st.seebadDivingActive ? 1 : 0,
        microMagicDucklings: st.ducklingParadeActive ? (1 + DUCKLING_COUNT) : 0,
        microMagicChocolatier: st.chocolatierOutside ? 1 : 0,
      };
      if (ctx.shared) {
        ctx.shared.microMagicTelemetry = makeTelemetry(st);
      }

      // Zero-cost fast exit outside all active windows
      if (st.activeCount === 0) {
        cachedInspectables = [];
        return [];
      }

      const { depthMgr, worldW, worldH, wScale, mode, s, wind } = ctx;
      const safeWorldW = Number.isFinite(worldW) && worldW > 0 ? worldW : 27971;
      const safeWorldH = Number.isFinite(worldH) && worldH > 0 ? worldH : 12294;
      const safeScale = Number.isFinite(wScale) && wScale > 0 ? wScale : 2.2727;
      const safeS = Number.isFinite(s) && s > 0 ? s : 1;
      const drawables = [];
      const inspectables = [];

      // ── 1. Seebad Kilchberg Floating Diving Raft & 5-Frame Pixel Splash ──
      if (st.seebadDivingActive) {
        const spot = resolveSeebadRaftUV(depthMgr);
        if (spot) {
          const inView = typeof ctx.boxInView === 'function'
            ? ctx.boxInView(spot.raftU - 0.004, spot.raftV - 0.004, spot.splashU + 0.004, spot.splashV + 0.004)
            : true;
          if (inView) {
            const suitCol = DIVER_SUITS[st.seebadDiverIdx];
            const capCol = DIVER_CAPS[st.seebadDiverIdx];
            const simSec = st.simSec;
            const stage = st.seebadDiveStage;
            const prog = st.seebadStageProg;
            const splashFrame = st.seebadSplashFrame;

            inspectables.push({
              kind: 'vignette',
              id: 'micro_magic:seebad_diving_raft',
              wx: spot.raftU * safeWorldW,
              wy: spot.raftV * safeWorldH,
              radiusCss: 14,
              title: 'Seebad Kilchberg · Summer Diving Raft',
              sub: 'Floating wooden Badi diving platform with 1m springboard on Lake Zürich',
              specs: [
                ['Location', 'Seebad Kilchberg (Lake Zürich)'],
                ['Window', '13:00–18:00 (Hot Sunny Summer)'],
                ['Stage', stage],
              ],
            });

            // Water layer: raft, board, water shadow, 5-frame splash, return swim
            drawables.push({
              layer: 'water',
              sortY: spot.raftV * safeWorldH,
              draw(targetCtx) {
                const rx = ctx.toX(spot.raftU);
                const ry = ctx.toY(spot.raftV);
                const bx = ctx.toX(spot.boardU);
                const by = ctx.toY(spot.boardV);
                const sx = ctx.toX(spot.splashU);
                const sy = ctx.toY(spot.splashV);

                const boardFlex = (stage === 'bounce')
                  ? Math.sin(prog * Math.PI * 4) * 1.1 * safeS
                  : 0;
                drawSeebadRaftAndBoard(targetCtx, rx, ry, bx, by, safeS, mode, simSec, boardFlex);

                if (stage === 'dive') {
                  // Water shadow tracking beneath mid-air diver
                  const shX = bx + (sx - bx) * prog;
                  const shY = by + (sy - by) * prog;
                  targetCtx.fillStyle = 'rgba(10, 28, 42, 0.32)';
                  targetCtx.fillRect(
                    Math.round(shX - 1.4 * safeS),
                    Math.round(shY),
                    Math.max(2, Math.round(2.8 * safeS)),
                    Math.max(1, Math.round(1.1 * safeS)),
                  );
                } else if (stage === 'splash') {
                  drawFiveFrameSplash(targetCtx, sx, sy, safeS, splashFrame, prog, simSec, mode, capCol);
                } else if (stage === 'swim_back') {
                  const swX = sx + (rx - 6 * safeS - sx) * prog;
                  const swY = sy + (ry + 1 * safeS - sy) * prog;
                  const p = Math.max(0.9, safeS);
                  // Tiny crawl-stroke wake
                  targetCtx.fillStyle = 'rgba(232, 248, 255, 0.68)';
                  targetCtx.fillRect(
                    Math.round(swX + 1.2 * p),
                    Math.round(swY),
                    Math.max(2, Math.round(3.0 * p)),
                    Math.max(1, Math.round(0.9 * p)),
                  );
                  // Swimmer cap & stroke arm
                  targetCtx.fillStyle = '#ecc29c';
                  const armOff = Math.round(Math.sin(simSec * 7.5) * 0.9 * p);
                  targetCtx.fillRect(
                    Math.round(swX - 1.2 * p),
                    Math.round(swY - 0.8 * p + armOff),
                    Math.max(1, Math.round(1.1 * p)),
                    Math.max(1, Math.round(0.8 * p)),
                  );
                  targetCtx.fillStyle = capCol;
                  targetCtx.fillRect(
                    Math.round(swX - 0.6 * p),
                    Math.round(swY - 1.2 * p),
                    Math.max(1, Math.round(1.4 * p)),
                    Math.max(1, Math.round(1.2 * p)),
                  );
                }
              },
            });

            // Landmark layer: diver above raft (climb, bounce, parabolic dive arc)
            if (stage === 'climb' || stage === 'bounce' || stage === 'dive') {
              drawables.push({
                layer: 'landmark',
                sortY: spot.splashV * safeWorldH,
                draw(targetCtx) {
                  const rx = ctx.toX(spot.raftU);
                  const ry = ctx.toY(spot.raftV);
                  const bx = ctx.toX(spot.boardU);
                  const by = ctx.toY(spot.boardV);
                  const sx = ctx.toX(spot.splashU);
                  const sy = ctx.toY(spot.splashV);
                  const p = Math.max(0.9, safeS);

                  if (stage === 'climb') {
                    const dx = rx - 5.5 * p + prog * 7.2 * p;
                    const dy = ry + 1.2 * p - prog * 4.2 * p;
                    drawDiverFigure(targetCtx, dx, dy, safeS, suitCol, capCol, false);
                  } else if (stage === 'bounce') {
                    const walkT = Math.min(1, prog * 1.6);
                    const dx = (rx + 1.7 * p) + (bx - (rx + 1.7 * p)) * walkT;
                    const hop = Math.abs(Math.sin(prog * Math.PI * 2)) * 2.4 * p;
                    const dy = (ry - 3.0 * p) + (by - 2.6 * p - (ry - 3.0 * p)) * walkT - hop;
                    drawDiverFigure(targetCtx, dx, dy, safeS, suitCol, capCol, false);
                  } else {
                    // Parabolic dive arc from springboard tip to splashdown
                    const dx = bx + (sx - bx) * prog;
                    const arcH = Math.sin(prog * Math.PI) * 10.5 * p;
                    const dy = (by - 2.6 * p) + (sy - (by - 2.6 * p)) * prog - arcH;
                    drawDiverFigure(targetCtx, dx, dy, safeS, suitCol, capCol, true);
                  }
                },
              });
            }
          }
        }
      }

      // ── 2. Dawn Duckling Parade (Mother Mallard + 5 Single-File Ducklings) ──
      if (st.ducklingParadeActive) {
        const mother = evalParadePos(paradePoly, st.simSec);
        const birds = [];
        const addBirdIfWater = (pos, k) => {
          if (isStrictWater(depthMgr, pos.u, pos.v)) {
            birds.push({ u: pos.u, v: pos.v, dirU: pos.dirU, dirV: pos.dirV, k });
            return;
          }
          const nu = pos.u + WATER_NUDGE_U;
          const nv = pos.v + WATER_NUDGE_V;
          if (isStrictWater(depthMgr, nu, nv)) {
            birds.push({ u: nu, v: nv, dirU: pos.dirU, dirV: pos.dirV, k });
          }
        };

        addBirdIfWater(mother, 0);
        for (let k = 1; k <= DUCKLING_COUNT; k++) {
          const dPos = evalParadePos(paradePoly, st.simSec - k * DUCKLING_TRAIL_DT);
          addBirdIfWater(dPos, k);
        }

        if (birds.length > 0) {
          let uMin = birds[0].u;
          let uMax = birds[0].u;
          let vMin = birds[0].v;
          let vMax = birds[0].v;
          for (let i = 1; i < birds.length; i++) {
            if (birds[i].u < uMin) uMin = birds[i].u;
            if (birds[i].u > uMax) uMax = birds[i].u;
            if (birds[i].v < vMin) vMin = birds[i].v;
            if (birds[i].v > vMax) vMax = birds[i].v;
          }
          const inView = typeof ctx.boxInView === 'function'
            ? ctx.boxInView(uMin - 0.003, vMin - 0.003, uMax + 0.003, vMax + 0.003)
            : true;

          if (inView) {
            const simSec = st.simSec;
            inspectables.push({
              kind: 'vignette',
              id: 'micro_magic:dawn_duckling_parade',
              wx: birds[0].u * safeWorldW,
              wy: birds[0].v * safeWorldH,
              radiusCss: 14,
              title: 'Navillepark Shore · Dawn Duckling Parade',
              sub: 'Mother mallard leading 5 tiny ducklings in single file along Lake Zürich',
              specs: [
                ['Location', 'Navillepark Cove'],
                ['Window', '05:45–07:30 (Calm Dawn)'],
                ['Parade', `1 Mother + ${DUCKLING_COUNT} Ducklings`],
              ],
            });

            drawables.push({
              layer: 'water',
              sortY: birds[0].v * safeWorldH,
              draw(targetCtx) {
                // Draw trailing ducklings first, then mother duck
                for (let i = birds.length - 1; i >= 0; i--) {
                  const b = birds[i];
                  const bx = ctx.toX(b.u);
                  const by = ctx.toY(b.v);
                  if (b.k === 0) {
                    drawMotherDuck(targetCtx, bx, by, b.dirU, b.dirV, safeS, simSec, mode);
                  } else {
                    drawTinyDuckling(targetCtx, bx, by, b.dirU, safeS, b.k, simSec, mode);
                  }
                }
              },
            });
          }
        }
      }

      // ── 3A. Lindt Chocolatier Espresso Break (10:15–10:30 & 15:00–15:15) ──
      if (st.chocolatierOutside) {
        const wf = st.chocolatierWalkFrac;
        const cu = LINDT_DOOR_UV[0] + (LINDT_SPOT_UV[0] - LINDT_DOOR_UV[0]) * wf;
        const cv = LINDT_DOOR_UV[1] + (LINDT_SPOT_UV[1] - LINDT_DOOR_UV[1]) * wf;
        const tableU = LINDT_SPOT_UV[0] + LINDT_TABLE_DU;
        const tableV = LINDT_SPOT_UV[1] + LINDT_TABLE_DV;

        const inView = typeof ctx.boxInView === 'function'
          ? ctx.boxInView(LINDT_DOOR_UV[0] - 0.003, LINDT_DOOR_UV[1] - 0.003, tableU + 0.003, tableV + 0.003)
          : true;

        if (inView) {
          const wx = cu * safeWorldW;
          const wy = cv * safeWorldH;
          const d16 = (depthMgr && typeof depthMgr.evalWalkerD16 === 'function')
            ? depthMgr.evalWalkerD16(wx, wy, 410.5, safeWorldW, safeWorldH, true)
            : LINDT_FALLBACK_D16;
          const tableWx = tableU * safeWorldW;
          const tableWy = tableV * safeWorldH;
          const tableD16 = (depthMgr && typeof depthMgr.evalWalkerD16 === 'function')
            ? depthMgr.evalWalkerD16(tableWx, tableWy, 410.5, safeWorldW, safeWorldH, true)
            : LINDT_FALLBACK_D16;
          const simSec = st.simSec;
          const stage = st.chocolatierStage;
          const sipping = st.chocolatierSipping;

          const hasInView = typeof ctx.inView === 'function'
            && typeof ctx.toX === 'function'
            && typeof ctx.toY === 'function';
          const tableInView = hasInView ? ctx.inView(ctx.toX(tableU), ctx.toY(tableV)) : true;
          const chocInView = hasInView ? ctx.inView(ctx.toX(cu), ctx.toY(cv)) : true;

          if (tableInView) {
            drawables.push({
              layer: 'ground_y',
              sortY: tableWy,
              depthMasked: true,
              wx: tableWx,
              wy: tableWy,
              bounds: { ex: 3.5 * safeScale, eyUp: 4.5 * safeScale, eyDn: 2.5 * safeScale },
              d16: tableD16,
              extraVertPx: 2.0,
              draw(targetCtx) {
                const tx = ctx.toX(tableU);
                const ty = ctx.toY(tableV);
                drawBistroTable(targetCtx, tx, ty, safeS, mode);
              },
            });
          }

          if (chocInView) {
            inspectables.push({
              kind: 'vignette',
              id: 'micro_magic:lindt_chocolatier',
              wx,
              wy,
              radiusCss: 14,
              title: 'Lindt Home of Chocolate · Maître Chocolatier',
              sub: 'White-toque master chocolatier enjoying a quick Swiss espresso break outside the café',
              specs: [
                ['Location', 'Schokoladenplatz 1 (East Café)'],
                ['Breaks', '10:15–10:30 & 15:00–15:15'],
                ['Stage', stage],
              ],
            });

            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: true,
              wx,
              wy,
              bounds: { ex: 4.5 * safeScale, eyUp: 10.5 * safeScale, eyDn: 3.5 * safeScale },
              d16,
              extraVertPx: 2.0,
              draw(targetCtx) {
                const cx = ctx.toX(cu);
                const cy = ctx.toY(cv);
                drawChocolatier(targetCtx, cx, cy, safeS, mode, stage, simSec, sipping);
              },
            });
          }
        }
      }

      // ── 3B. Lindt Midday Golden Shimmer & Chocolate-Aroma Wisps (11:00–14:30) ──
      if (st.goldenShimmerActive) {
        const vig = (ctx.animData && ctx.animData.ambient && ctx.animData.ambient.vignettes) || {};
        const atrium = (vig.lindt_hoc && Array.isArray(vig.lindt_hoc.atrium))
          ? [vig.lindt_hoc.atrium[0] + 0.0003, vig.lindt_hoc.atrium[1] - 0.0006]
          : LINDT_ATRIUM_FALLBACK;
        const inView = typeof ctx.boxInView === 'function'
          ? ctx.boxInView(atrium[0] - 0.004, atrium[1] - 0.005, atrium[0] + 0.004, atrium[1] + 0.003)
          : true;

        if (inView) {
          const simSec = st.simSec;
          drawables.push({
            layer: 'air',
            sortY: atrium[1] * safeWorldH,
            draw(targetCtx) {
              const ax = ctx.toX(atrium[0]);
              const ay = ctx.toY(atrium[1]);
              drawGoldenShimmer(targetCtx, ax, ay, safeS, simSec, wind);
            },
          });
        }
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getLivingCounts() {
      return { ...lastCounts };
    },

    getTelemetry() {
      return makeTelemetry(lastState);
    },
  };
}
