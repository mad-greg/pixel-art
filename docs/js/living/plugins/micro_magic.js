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
 *        along the Navillepark cove shoreline, and a second family along the Sulzergut (non-overlapping with wildlife.js),
 *        runtime-guarded by depthMgr.isWaterUV, with V-wake pixels & staggered ripples.
 *
 *   3. Lindt Home of Chocolate — Maître Chocolatier Espresso Break:
 *      - Espresso Break (10:15–10:30 & 15:00–15:15, dry): white-toque chocolatier steps
 *        out from the east café doorway [0.37925, 0.65060] to the bistro spot
 *        [0.38045, 0.65250] beside a tiny café table, sips espresso with a 1px rising
 *        steam wisp, and walks back inside (ground_y, depthMasked: true).
 */

import { shadeHex } from '../../render/vehicles.js?v=33.14';
import { drawFowl } from '../../render/animals.js?v=33.14';
import { drawDiver, drawSplash, drawSwimmer } from '../../render/bathers.js?v=33.14';
import { drawMiniPersonV2, drawWaterRipples } from '../draw.js?v=33.14';

// ── Time Windows (seconds of Europe/Zurich day) ────────────────────────────────
const SEEBAD_START_SEC = 13 * 3600;                  // 13:00 (46800)
const SEEBAD_END_SEC = 18 * 3600;                    // 18:00 (64800)
const SEEBAD_MIN_TEMP_C = 20;
const DIVE_PERIOD_SEC = 14.0;

const DUCKLING_START_SEC = 5 * 3600 + 45 * 60;       // 05:45 (20700)
const DUCKLING_END_SEC = 7 * 3600 + 30 * 60;         // 07:30 (27000)
const PARADE_SPEED = 0.5;                            // metres a second: what the smallest can keep up with
const DUCKLING_COUNT = 5;
const DUCKLING_TRAIL_DT = 1.15;

const CHOC_MORNING_START_SEC = 10 * 3600 + 15 * 60;  // 10:15 (36900)
const CHOC_MORNING_END_SEC = 10 * 3600 + 30 * 60;    // 10:30 (37800)
const CHOC_AFTERNOON_START_SEC = 15 * 3600;          // 15:00 (54000)
const CHOC_AFTERNOON_END_SEC = 15 * 3600 + 15 * 60;  // 15:15 (54900)
const CHOC_STEP_OUT_SEC = 18.0;
const CHOC_RETURN_START_SEC = 882.0;
const CHOC_WINDOW_DUR_SEC = 900.0;

// ── Verified Kilchberg UV Coordinates ──────────────────────────────────────────
const SEEBAD_RAFT = [0.412958, 0.729797];             // the raft off the north jetty (plugins/seebad.js draws it), then its end and where one lands
const SEEBAD_BOARD_TIP_DU = -0.000495;
const SEEBAD_BOARD_TIP_DV = 0.000637;
const SEEBAD_SPLASH_DU = -0.001207;
const SEEBAD_SPLASH_DV = 0.001949;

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
/** Along the shore of the Sulzergut, some eight metres off the stones. */
const SULZERGUT_WAY = [[0.30860, 0.83080], [0.31246, 0.82690], [0.31648, 0.82360], [0.32022, 0.81970], [0.32425, 0.81640], [0.32800, 0.81300], [0.33150, 0.80930], [0.33500, 0.80550], [0.33810, 0.80170], [0.34060, 0.79750]];
const SHORELINE_LAKE_OFFSET_U = 0.0036;
const SHORELINE_LAKE_OFFSET_V = 0.0054;
const WATER_NUDGE_U = 0.0014;
const WATER_NUDGE_V = 0.0018;

const LINDT_DOOR_UV = [0.37925, 0.65060];
const LINDT_SPOT_UV = [0.38045, 0.65250];             // on the open square, away from the visitors
const LINDT_TABLE_DU = 0.00042;
const LINDT_TABLE_DV = 0.00025;
const LINDT_FALLBACK_D16 = 26885;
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

  return measured(pts);
}

function measured(pts) {
  const cum = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const du = (pts[i][0] - pts[i - 1][0]) * 3077;                     // metres: the picture is 3,077 wide and, on the level, 2,704 deep
    const dv = (pts[i][1] - pts[i - 1][1]) * 2704;
    total += Math.hypot(du, dv);
    cum.push(total);
  }
  total = Math.max(1e-6, total);
  return { pts, cum, total, period: (total * Math.PI) / PARADE_SPEED };      // there and back
}

export const paradesOf = (animData) => [
  { id: 'dawn_duckling_parade', name: 'Navillepark Shore', place: 'Off the Navillepark', way: buildParadePolyline(animData), late: 0 },
  { id: 'duckling_parade_sulzergut', name: 'Sulzergut', place: 'Along the lawn of the Sulzergut', way: measured(SULZERGUT_WAY), late: 95 },
];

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

export function evalParadePos(poly, simSec) {
  const phase = posMod(simSec / poly.period, 1);
  const frac = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  const [u, v] = samplePolyline(poly, frac);

  const phaseNext = posMod((simSec + 0.25) / poly.period, 1);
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

  // 2. Dawn Duckling Parade: 05:45–07:30, April–August brood season (spring/summer), dry
  const isLiveClock = !!(clockSnap && clockSnap.clockMode !== 'deterministic');
  const month = (clockSnap && Number.isInteger(clockSnap.month)) ? clockSnap.month : null;
  const dom = (clockSnap && Number.isInteger(clockSnap.dayOfMonth)) ? clockSnap.dayOfMonth : 1;
  const hasExplicitSeason = !!(weatherSnap && typeof weatherSnap.seasonMode === 'string' && weatherSnap.seasonMode !== 'auto');
  const broodMonthOk = !isLiveClock || hasExplicitSeason || month === null || (month >= 4 && month <= 8);
  const ducklingParadeActive = (
    daySec >= DUCKLING_START_SEC
    && daySec < DUCKLING_END_SEC
    && (season === 'spring' || season === 'summer')
    && broodMonthOk
    && isDry
  );
  const ducklingCount = ducklingParadeActive ? DUCKLING_COUNT : 0;

  // 3A. Lindt Chocolatier Espresso Break: 10:15–10:30 & 15:00–15:15, dry, mild, open days
  const lindtClosedHoliday = isLiveClock && ((month === 12 && dom === 25) || (month === 1 && dom === 1));
  const bistroOk = isDry && condition !== 'fog' && !lindtClosedHoliday && (temperatureC === null || temperatureC >= 7);
  let breakElapsed = -1;
  if (bistroOk) {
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

  const activeCount = (seebadDivingActive ? 1 : 0)
    + (ducklingParadeActive ? 1 : 0)
    + (chocolatierWindowActive ? 1 : 0);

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
    activeCount,
  };
}

// ── Pixel-Art Drawing Primitives ───────────────────────────────────────────────
/** A round café table on one leg. */
function drawBistroTable(ctx, x, y, s) {
  const k = 4 * s;
  ctx.fillStyle = 'rgba(8, 12, 22, 0.35)';
  ctx.beginPath();
  ctx.ellipse(x + 0.35 * k, y + 0.12 * k, 0.5 * k, 0.25 * k, 0, 0, 6.2832);
  ctx.fill();
  ctx.fillStyle = '#4a515e';
  ctx.fillRect(x - 0.05 * k, y - 0.66 * k, 0.1 * k, 0.66 * k);
  for (const [css, dy] of [['#a9aeb8', 0.05], ['#eef0f2', 0]]) {
    ctx.fillStyle = css;
    ctx.beginPath();
    ctx.ellipse(x, y - 0.66 * k + dy * k, 0.45 * k, 0.225 * k, 0, 0, 6.2832);
    ctx.fill();
  }
}

/** The chocolatier: white jacket, dark trousers, the tall hat, and a cup that goes up now and then. */
function drawChocolatier(ctx, x, y, s, mode, stage, simSec, sipping) {
  const walking = stage === 'stepping_out' || stage === 'returning';
  drawMiniPersonV2(ctx, x, y, s, { coatCol: shadeHex('#f8fafc', 1.0, mode), pantsCol: '#27303f', phase: walking ? simSec * 4.6 : 0, isChatting: !walking && sipping });
  const p = Math.max(0.75, s); const hy = y - 5.5 * p;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - 0.85 * p, hy - 2.1 * p, 1.7 * p, 2.0 * p, 0.7 * p); else ctx.rect(x - 0.85 * p, hy - 2.1 * p, 1.7 * p, 2.0 * p);
  ctx.fill();
  ctx.fillStyle = '#d4dae4';
  ctx.fillRect(x - 0.8 * p, hy - 0.55 * p, 1.6 * p, 0.45 * p);
  if (walking) return;
  const cy = y - (sipping ? 4.5 : 3.0) * p;
  ctx.fillStyle = '#fff7e6';
  ctx.beginPath();
  ctx.ellipse(x + 1.35 * p, cy, 0.42 * p, 0.36 * p, 0, 0, 6.2832);
  ctx.fill();
  const age = posMod(simSec * 0.45, 1);
  ctx.strokeStyle = `rgba(255, 250, 238, ${(0.5 * (1 - age)).toFixed(3)})`;
  ctx.lineWidth = 0.28 * p;
  ctx.beginPath();
  ctx.moveTo(x + 1.35 * p, cy - (0.5 + age * 1.4) * p);
  ctx.quadraticCurveTo(x + (1.35 + 0.4 * Math.sin(simSec * 2)) * p, cy - (1.1 + age * 1.6) * p, x + 1.35 * p, cy - (1.7 + age * 2.2) * p);
  ctx.stroke();
}

// ── Plugin Factory ─────────────────────────────────────────────────────────────
export function createMicroMagicPlugin() {
  let parades = null;                                                  // two families, each along its own shore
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
      activeCount: st.activeCount,
    };
  }

  function resolveSeebadRaftUV(depthMgr) {
    const [ru, rv] = SEEBAD_RAFT;
    const su = ru + SEEBAD_SPLASH_DU;
    const sv = rv + SEEBAD_SPLASH_DV;
    if (!isStrictWater(depthMgr, su, sv)) return null;
    return {
      raftU: ru,
      raftV: rv,
      boardU: ru + SEEBAD_BOARD_TIP_DU,
      boardV: rv + SEEBAD_BOARD_TIP_DV,
      splashU: su,
      splashV: sv,
    };
  }

  return {
    id: 'micro_magic',
    name: 'Kilchberg Micro-Magic Moments',
    category: 'ambient',
    layers: ['water', 'ground_y', 'landmark', 'air'],
    priority: 44,
    enabledByDefault: true,

    init(ctx) {
      parades = paradesOf(ctx && ctx.animData);
      lastState = evalMicroMagicState(null, null, 'day', 0);
      lastCounts = { microMagicDivers: 0, microMagicDucklings: 0, microMagicChocolatier: 0 };
      cachedInspectables = [];
    },

    update(_dt, ctx) {
      if (!parades && ctx && ctx.animData) {
        parades = paradesOf(ctx.animData);
      }
      const { clockSnap, weatherSnap } = resolveClockAndWeather(ctx);
      const st = evalMicroMagicState(clockSnap, weatherSnap, ctx && ctx.mode, ctx && ctx.tSec);
      lastState = st;
      lastCounts = {
        microMagicDivers: st.seebadDivingActive ? 1 : 0,
        microMagicDucklings: st.ducklingParadeActive ? 2 * (1 + DUCKLING_COUNT) : 0,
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
      if (!parades) {
        parades = paradesOf(ctx.animData);
      }

      const { clockSnap, weatherSnap } = resolveClockAndWeather(ctx);
      const st = evalMicroMagicState(clockSnap, weatherSnap, ctx.mode, ctx.tSec);
      lastState = st;
      lastCounts = {
        microMagicDivers: st.seebadDivingActive ? 1 : 0,
        microMagicDucklings: st.ducklingParadeActive ? 2 * (1 + DUCKLING_COUNT) : 0,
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

      const { depthMgr, worldW, worldH, wScale, mode, s } = ctx;
      const safeWorldW = Number.isFinite(worldW) && worldW > 0 ? worldW : 27971;
      const safeWorldH = Number.isFinite(worldH) && worldH > 0 ? worldH : 12293;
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
              title: 'Jumping from the raft',
              sub: 'The raft off the north jetty',
              specs: [
                ['Place', 'Seebad Kilchberg'],
                ['When', 'Hot summer days, 13:00 to 18:00'],
              ],
            });

            // Water layer: springboard, water shadow, 5-frame splash, return swim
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
                  drawSplash(targetCtx, sx, sy, 4 * safeS, Math.min(0.99, (splashFrame + prog % 1) / 5), { mode });
                } else if (stage === 'swim_back') {
                  const swX = sx + (rx - 6 * safeS - sx) * prog;
                  const swY = sy + (ry + 1 * safeS - sy) * prog;
                  drawSwimmer(targetCtx, swX, swY, rx - 6 * safeS - sx, ry + safeS - sy, 4 * safeS, simSec, { cap: capCol, suit: suitCol, mode });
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
                    const dy = ry + 1.2 * p * (1 - prog);
                    drawMiniPersonV2(targetCtx, dx, dy, safeS * 0.92, { coatCol: suitCol, pantsCol: '#dcab84', hatCol: capCol, phase: stage === 'climb' ? simSec * 6 : 0 });
                  } else if (stage === 'bounce') {
                    const walkT = Math.min(1, prog * 1.6);
                    const dx = (rx + 1.7 * p) + (bx - (rx + 1.7 * p)) * walkT;
                    const hop = Math.abs(Math.sin(prog * Math.PI * 2)) * 2.4 * p;
                    const dy = ry + (by - ry) * walkT - hop;
                    drawMiniPersonV2(targetCtx, dx, dy, safeS * 0.92, { coatCol: suitCol, pantsCol: '#dcab84', hatCol: capCol, phase: stage === 'climb' ? simSec * 6 : 0 });
                  } else {
                    // Parabolic dive arc from springboard tip to splashdown
                    const dx = bx + (sx - bx) * prog;
                    const arcH = Math.sin(prog * Math.PI) * 5 * p;
                    const dy = by + (sy - by) * prog - arcH;
                    drawDiver(targetCtx, dx, dy - 2 * p, 4 * safeS, 0.2 + prog * 2.6, Math.sin(prog * Math.PI) ** 2, { cap: capCol, suit: suitCol, mode });
                  }
                },
              });
            }
          }
        }
      }

      // ── 2. Dawn Duckling Parade (Mother Mallard + 5 Single-File Ducklings) ──
      if (st.ducklingParadeActive) for (const parade of parades) {
        const mother = evalParadePos(parade.way, st.simSec + parade.late);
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
          const dPos = evalParadePos(parade.way, st.simSec + parade.late - k * DUCKLING_TRAIL_DT);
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
              id: `micro_magic:${parade.id}`,
              moves: true,
              wx: birds[0].u * safeWorldW,
              wy: birds[0].v * safeWorldH,
              radiusCss: 14,
              title: 'Duck with ducklings',
              sub: 'Swimming along the shore',
              specs: [
                ['Place', parade.place],
                ['When', 'Dry mornings, 05:45 to 07:30'],
                ['Family', `A mother and ${DUCKLING_COUNT} ducklings`],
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
                    drawFowl(targetCtx, 'hen', bx, by, b.dirU * safeWorldW, b.dirV * safeWorldH, 4 * safeS, mode, { nod: 0.012 * Math.sin(simSec * 4) });
                  } else {
                    drawFowl(targetCtx, 'duckling', bx, by, b.dirU * safeWorldW, b.dirV * safeWorldH, 4 * safeS, mode);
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
            ? depthMgr.evalWalkerD16(wx, wy, null, safeWorldW, safeWorldH, false)
            : LINDT_FALLBACK_D16;
          const tableWx = tableU * safeWorldW;
          const tableWy = tableV * safeWorldH;
          const tableD16 = (depthMgr && typeof depthMgr.evalWalkerD16 === 'function')
            ? depthMgr.evalWalkerD16(tableWx, tableWy, null, safeWorldW, safeWorldH, false)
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
              title: 'Chocolatier',
              sub: 'Having a coffee break outside',
              specs: [
                ['Place', 'Café by the chocolate factory'],
                ['Breaks', '10:15 and 15:00'],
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
