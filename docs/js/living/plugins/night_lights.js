/**
 * Night Window Lights Manager plugin (Kilchberg ZH Pixel-Art Diorama).
 *
 * Subtle, clock-driven deterministic window lights across Kilchberg buildings
 * during dusk, evening, deep night, and early morning.
 *
 * Hard guardrails:
 *   - 100% deterministic (zero unseeded RNG, pure function of time & IDs)
 *   - 0.0 ms no-op during full daytime (mode === 'day')
 *   - LOD gate (s < 0.45) + UV & screen-space frustum culling
 *   - Single batched overlay drawable, pixel-snapped 2-4 px warm window quads
 *   - Graceful optional citizen occupancy correlation via ctx.shared.citizens
 */

import { hashCoords } from '../../sim/rng.js?v=16.10';
import { blitGlow } from '../draw.js?v=16.10';

const SECONDS_PER_DAY = 86400;
const FADE_SEC = 1.8;
const SOFT_MARGIN = 0.014;
const LANDMARK_EXCL_UV_SQ = 0.0007 * 0.0007;

const COLOR_PALETTE = [
  { key: 'warm',       hex: '#ffd685', glowKey: 'warm' },
  { key: 'amber',      hex: '#ffba66', glowKey: 'amber' },
  { key: 'gold',       hex: '#ffca74', glowKey: 'gold' },
  { key: 'soft_white', hex: '#fff0cc', glowKey: '255,240,204' },
];

// Weighted lookup: 40% warm, 30% amber, 20% gold, 10% soft_white
const COLOR_WEIGHT_TABLE = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3];

const SEASON_SCHEDULE = {
  winter: { duskStartH: 16.75, peakStartH: 18.75, dawnStartH: 6.00, dawnEndH: 8.15 },
  spring: { duskStartH: 17.75, peakStartH: 19.75, dawnStartH: 5.50, dawnEndH: 7.50 },
  autumn: { duskStartH: 17.75, peakStartH: 19.75, dawnStartH: 5.50, dawnEndH: 7.50 },
  summer: { duskStartH: 19.25, peakStartH: 20.50, dawnStartH: 4.75, dawnEndH: 6.75 },
};

const COMMERCIAL_NEIGHBORHOODS = new Set(['Bendlikon', 'Schooren', 'Schwelle']);
const RE_COMMERCIAL = /commercial|shop|retail|office/i;
const RE_NIGHT_OWL = /sanatorium|hospital|shift/i;

const PRESET_FALLBACK_SEC = {
  night: 21 * 3600 + 15 * 60,   // 21:15
  sunset: 19 * 3600 + 35 * 60,  // 19:35
};

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function smoothstep01(t) {
  const x = t < 0 ? 0 : (t > 1 ? 1 : t);
  return x * x * (3 - 2 * x);
}

function smoothstep(edge0, edge1, x) {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  return smoothstep01((x - edge0) / (edge1 - edge0));
}

function normalizeBuildingId(buildingId) {
  if (typeof buildingId === 'number' && Number.isFinite(buildingId)) {
    return buildingId | 0;
  }
  const s = String(buildingId ?? 0);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

function hash01(a, b, salt) {
  return hashCoords(a, b, salt) / 4294967296;
}

function getSeasonSchedule(season) {
  if (season && SEASON_SCHEDULE[season]) return SEASON_SCHEDULE[season];
  return SEASON_SCHEDULE.spring;
}

/**
 * Compute frame-invariant time, solar darkness, phase, and base probability curve.
 * Shared by both evalWindowLightState() and the batched plugin hot loop so they
 * produce bit-identical results with zero per-window redundant work.
 */
function resolveTimeProfile(zurichSecOfDay, dayOfWeek, mode, season, solarElevationDeg, allowPresetFallback, out) {
  if (mode === 'day') {
    out.active = false;
    out.phase = 'day';
    out.solarDarkness = 0;
    return out;
  }

  const rawSec = Number.isFinite(zurichSecOfDay) ? zurichSecOfDay : 0;
  let sec = ((rawSec % SECONDS_PER_DAY) + SECONDS_PER_DAY) % SECONDS_PER_DAY;
  const rawDow = Number.isFinite(dayOfWeek) ? Math.floor(dayOfWeek) : 1;
  const dow = ((rawDow % 7) + 7) % 7;

  const sched = getSeasonSchedule(season);
  const hasSolarElev = Number.isFinite(solarElevationDeg);
  let usedPresetFallback = false;
  let hour = sec / 3600;

  if (allowPresetFallback && (mode === 'night' || mode === 'sunset')) {
    const isMidDayBySolar = hasSolarElev && solarElevationDeg > 6.0;
    const isMidDayByClock = hour >= sched.dawnEndH && hour < sched.duskStartH;
    if (isMidDayBySolar || (!hasSolarElev && isMidDayByClock)) {
      sec = PRESET_FALLBACK_SEC[mode];
      hour = sec / 3600;
      usedPresetFallback = true;
    }
  }

  let solarDarkness;
  if (usedPresetFallback) {
    solarDarkness = mode === 'sunset' ? 0.78 : 1.0;
  } else if (hasSolarElev) {
    if (solarElevationDeg > 8.0 && mode !== 'night' && mode !== 'sunset') {
      out.active = false;
      out.phase = 'day';
      out.solarDarkness = 0;
      return out;
    }
    solarDarkness = 1.0 - smoothstep(-4.0, 8.0, solarElevationDeg);
    if (mode === 'night') solarDarkness = Math.max(solarDarkness, 0.92);
    else if (mode === 'sunset') solarDarkness = Math.max(solarDarkness, 0.55);
  } else {
    const duskDark = smoothstep(sched.duskStartH, sched.duskStartH + 1.35, hour);
    const dawnDark = 1.0 - smoothstep(sched.dawnStartH + 0.5, sched.dawnEndH, hour);
    solarDarkness = Math.max(duskDark, dawnDark);
    if (hour >= sched.dawnEndH && hour < sched.duskStartH) {
      solarDarkness = 0;
    }
  }

  if (solarDarkness <= 0.002) {
    out.active = false;
    out.phase = 'day';
    out.solarDarkness = 0;
    return out;
  }

  const { duskStartH, peakStartH, dawnEndH } = sched;
  const isWeekendLate = ((dow === 5 || dow === 6) && hour >= 16.0) ||
                        ((dow === 6 || dow === 0) && hour < 2.0);
  const windDownStartH = isWeekendLate ? 22.5 : 22.0;
  const deepNightStartH = isWeekendLate ? 0.75 : 0.5;
  const morningStartH = 5.5;
  const peakProb = 0.105;
  const peakEdgeProb = peakProb * 0.94;

  let phase = 'day';
  let baseProbStd = 0;
  let baseProbOwl = 0;
  let commercialMult = 1.0;

  if (hour >= duskStartH && hour < peakStartH) {
    phase = 'dusk_ramp';
    const rampT = smoothstep(duskStartH, peakStartH, hour);
    baseProbStd = peakEdgeProb * (0.08 + 0.92 * rampT);
    baseProbOwl = baseProbStd;
    commercialMult = 1.18 - 0.18 * smoothstep(peakStartH - 0.5, peakStartH, hour);
  } else if (hour >= peakStartH && hour < windDownStartH) {
    phase = 'evening_peak';
    const mid = (peakStartH + windDownStartH) * 0.5;
    const span = Math.max(0.5, (windDownStartH - peakStartH) * 0.5);
    const rel = (hour - mid) / span;
    baseProbStd = peakProb * (0.94 + 0.08 * (1.0 - rel * rel));
    baseProbOwl = baseProbStd;
    commercialMult = 1.0;
  } else if (hour >= windDownStartH || hour < deepNightStartH) {
    phase = 'late_wind_down';
    const relH = hour >= windDownStartH ? (hour - windDownStartH) : (hour + 24.0 - windDownStartH);
    const totalSpan = (24.0 - windDownStartH) + deepNightStartH;
    const t = smoothstep(0, totalSpan, relH);
    baseProbStd = peakEdgeProb * (1.0 - t) + 0.014 * t;
    baseProbOwl = peakEdgeProb * (1.0 - t) + 0.048 * t;
    commercialMult = 1.0 - 0.50 * t;
  } else if (hour >= deepNightStartH && hour < morningStartH) {
    phase = 'deep_night';
    baseProbStd = 0.014;
    baseProbOwl = 0.048;
    commercialMult = 0.50;
  } else if (hour >= morningStartH && hour < dawnEndH) {
    phase = 'early_morning';
    const peakMornH = Math.min(dawnEndH - 0.45, 6.42);
    const mornCurve = hour <= peakMornH
      ? smoothstep(morningStartH, peakMornH, hour)
      : (1.0 - smoothstep(peakMornH, dawnEndH, hour));
    const weekdayMorningPeak = dow === 0 ? 0.024 : 0.048;
    baseProbStd = 0.014 * (1.0 - mornCurve) + weekdayMorningPeak * mornCurve;
    baseProbOwl = 0.048 * (1.0 - mornCurve) + weekdayMorningPeak * mornCurve;
    commercialMult = 0.50 + 0.50 * smoothstep(morningStartH, morningStartH + 0.35, hour);
    if (dow !== 0) {
      commercialMult += 0.15 * smoothstep(6.0, 6.35, hour);
    }
  }

  out.active = phase !== 'day' && (baseProbStd > 0.001 || baseProbOwl > 0.001);
  out.phase = phase;
  out.solarDarkness = solarDarkness;
  out.continuousBaseSec = dow * SECONDS_PER_DAY + sec;
  out.baseProbStd = baseProbStd;
  out.baseProbOwl = baseProbOwl;
  out.commercialMult = commercialMult;
  out.isDeepNight = phase === 'deep_night';
  return out;
}

/**
 * Compute brightness in [0, 1] for a window given pre-resolved traits and frame time profile.
 * Returns 0 when off. Zero allocations.
 */
function evalBrightnessCore(bId, wIdx, slotSec, slotOffset, baseLum, isCommercial, isNightOwl, citizenAwakeAtHome, tp) {
  let prob = isNightOwl ? tp.baseProbOwl : tp.baseProbStd;
  if (isCommercial) prob *= tp.commercialMult;
  if (citizenAwakeAtHome) {
    prob = tp.isDeepNight
      ? Math.min(0.18, prob * 1.6 + 0.025)
      : Math.min(0.55, prob * 1.85 + 0.075);
  }
  if (prob > 0.85) prob = 0.85;
  if (prob <= 0.001) return 0;

  const continuousSec = tp.continuousBaseSec + slotOffset;
  const slotIdx = Math.floor(continuousSec / slotSec);
  const slotLocal = continuousSec - slotIdx * slotSec;

  const rCurr = hash01(bId, wIdx ^ (slotIdx * 0x9e37), 0x4b1d9e33);
  const currStrength = smoothstep01((prob - rCurr) / SOFT_MARGIN);

  let activation = currStrength;
  if (slotLocal < FADE_SEC) {
    const prevSlotIdx = slotIdx - 1;
    const rPrev = hash01(bId, wIdx ^ (prevSlotIdx * 0x9e37), 0x4b1d9e33);
    const prevStrength = smoothstep01((prob - rPrev) / SOFT_MARGIN);
    const blend = smoothstep01(slotLocal / FADE_SEC);
    activation = prevStrength + (currStrength - prevStrength) * blend;
  }

  if (activation <= 0.002) return 0;

  const brightness = clamp(activation * tp.solarDarkness * baseLum, 0, 1);
  return brightness > 0.02 ? brightness : 0;
}

const _standaloneProfile = {
  active: false,
  phase: 'day',
  solarDarkness: 0,
  continuousBaseSec: 0,
  baseProbStd: 0,
  baseProbOwl: 0,
  commercialMult: 1,
  isDeepNight: false,
};

/**
 * Pure, deterministic evaluation of a single building window's light state.
 *
 * @param {number|string} buildingId
 * @param {number} windowIdx
 * @param {number} zurichSecOfDay - Seconds of day (normalized modulo 86400; supports negative/overflow)
 * @param {number} [dayOfWeek=1] - 0 (Sun) .. 6 (Sat)
 * @param {object} [options={}]
 * @returns {{ on: boolean, brightness: number, colorKey: 'warm'|'amber'|'gold'|'soft_white', colorHex: string, phase: 'day'|'dusk_ramp'|'evening_peak'|'late_wind_down'|'deep_night'|'early_morning' }}
 */
export function evalWindowLightState(buildingId, windowIdx, zurichSecOfDay, dayOfWeek = 1, options = {}) {
  const bId = normalizeBuildingId(buildingId);
  const wIdx = (windowIdx | 0) & 0x7fff;

  // Deterministic color per (buildingId, windowIdx)
  const hColor = hashCoords(bId, wIdx, 0x3a91c5);
  const pal = COLOR_PALETTE[COLOR_WEIGHT_TABLE[hColor % COLOR_WEIGHT_TABLE.length]];
  const colorKey = pal.key;
  const colorHex = pal.hex;

  const tp = resolveTimeProfile(
    zurichSecOfDay,
    dayOfWeek,
    options && options.mode,
    options && options.season,
    options && options.solarElevationDeg,
    Boolean(options && options.allowPresetFallback),
    _standaloneProfile,
  );

  if (!tp.active) {
    return { on: false, brightness: 0, colorKey, colorHex, phase: 'day' };
  }

  const nb = options && options.neighborhood;
  const bType = options && options.buildingType;
  const floorIdx = (options && Number.isFinite(options.floorIdx)) ? (options.floorIdx | 0) : 0;
  const hTrait = hashCoords(bId, 11, 0x2c1b3c6d);
  const isCommercial = Boolean(
    (nb && COMMERCIAL_NEIGHBORHOODS.has(nb) && floorIdx === 0 && (hTrait % 3 === 0)) ||
    (typeof bType === 'string' && RE_COMMERCIAL.test(bType))
  );
  const isNightOwl = Boolean(
    (typeof nb === 'string' && RE_NIGHT_OWL.test(nb)) ||
    (typeof bType === 'string' && RE_NIGHT_OWL.test(bType)) ||
    ((hTrait >>> 8) % 14 === 0)
  );
  const citizenAwakeAtHome = Boolean(options && options.citizenAwakeAtHome);

  const hSlot = hashCoords(bId, wIdx, 0x7f4a7c15);
  const slotSec = 900 + (hSlot % 1801);
  const slotOffset = (hSlot >>> 12) % slotSec;
  const baseLum = 0.80 + 0.20 * (((hColor >>> 12) & 0xff) / 255);

  const brightness = evalBrightnessCore(
    bId,
    wIdx,
    slotSec,
    slotOffset,
    baseLum,
    isCommercial,
    isNightOwl,
    citizenAwakeAtHome,
    tp,
  );

  if (brightness <= 0) {
    return { on: false, brightness: 0, colorKey, colorHex, phase: tp.phase };
  }

  return {
    on: true,
    brightness,
    colorKey,
    colorHex,
    phase: tp.phase,
  };
}

/**
 * Defensively extract an awake-at-home building checker from ctx.shared.citizens.
 * Returns null if no citizen occupancy data is present (zero allocations in that case).
 */
function buildAwakeHomeChecker(ctx) {
  try {
    const shared = ctx && ctx.shared;
    if (!shared) return null;
    const src = shared.citizens || shared.citizenSim || null;
    if (!src) return null;

    if (src instanceof Set) {
      return (bId) => {
        try { return src.has(bId); } catch { return false; }
      };
    }
    if (src instanceof Map) {
      return (bId) => {
        try { return Boolean(src.get(bId)); } catch { return false; }
      };
    }
    if (typeof src.isBuildingAwakeAtHome === 'function') {
      return (bId) => {
        try { return Boolean(src.isBuildingAwakeAtHome(bId)); } catch { return false; }
      };
    }
    if (src.awakeHomeBuildingIds instanceof Set) {
      const s = src.awakeHomeBuildingIds;
      return (bId) => s.has(bId);
    }
    if (src.occupiedBuildingIds instanceof Set) {
      const s = src.occupiedBuildingIds;
      return (bId) => s.has(bId);
    }
    if (Array.isArray(src.awakeHomeBuildingIds)) {
      const s = new Set(src.awakeHomeBuildingIds);
      return (bId) => s.has(bId);
    }
    if (Array.isArray(src)) {
      const awakeSet = new Set();
      for (let i = 0; i < src.length; i++) {
        const c = src[i];
        if (!c || typeof c !== 'object') continue;
        const bId = c.homeBuildingId ?? c.buildingId ?? (c.home && c.home.buildingId);
        if (bId == null) continue;
        const st = String(c.state || c.mode || c.activity || '').toLowerCase();
        if (
          st === 'home' ||
          st === 'indoor' ||
          st === 'awake' ||
          st === 'awake_home' ||
          st === 'home_awake' ||
          st === 'breakfast' ||
          st === 'dinner' ||
          st === 'evening_home'
        ) {
          awakeSet.add(bId);
        }
      }
      if (awakeSet.size === 0) return null;
      return (bId) => awakeSet.has(bId);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Create the Night Window Lights Manager plugin conforming to LivingEngine.
 *
 * @param {object} [opts={}]
 */
export function createNightLightsPlugin(opts = {}) {
  const minScaleLod = Number.isFinite(opts.minScaleLod) ? opts.minScaleLod : 0.45;
  const managedSharePct = Number.isFinite(opts.managedSharePct) ? opts.managedSharePct : 72;

  let cachedMetaRef = null;
  let managedWindows = [];

  // Reusable flat draw buffers (zero per-window object allocation per frame)
  let bufCap = 256;
  let bufX = new Float32Array(bufCap);
  let bufY = new Float32Array(bufCap);
  let bufB = new Float32Array(bufCap);
  let bufColorIdx = new Uint8Array(bufCap);
  let drawCount = 0;
  let drawMode = 'night';

  const frameProfile = {
    active: false,
    phase: 'day',
    solarDarkness: 0,
    continuousBaseSec: 0,
    baseProbStd: 0,
    baseProbOwl: 0,
    commercialMult: 1,
    isDeepNight: false,
  };

  let telemetry = {
    activeCount: 0,
    litWindows: 0,
    totalManagedWindows: 0,
    phase: 'day',
    mode: 'day',
  };

  function growBuffers(minNeeded) {
    let nextCap = bufCap;
    while (nextCap < minNeeded) nextCap *= 2;
    const nX = new Float32Array(nextCap);
    const nY = new Float32Array(nextCap);
    const nB = new Float32Array(nextCap);
    const nC = new Uint8Array(nextCap);
    nX.set(bufX);
    nY.set(bufY);
    nB.set(bufB);
    nC.set(bufColorIdx);
    bufX = nX;
    bufY = nY;
    bufB = nB;
    bufColorIdx = nC;
    bufCap = nextCap;
  }

  function ensureCandidates(meta) {
    if (!meta || !Array.isArray(meta.buildings)) {
      if (cachedMetaRef !== null || managedWindows.length > 0) {
        cachedMetaRef = null;
        managedWindows = [];
        telemetry.totalManagedWindows = 0;
      }
      return managedWindows;
    }
    if (cachedMetaRef === meta) return managedWindows;

    const landmarks = Array.isArray(meta.landmarks) ? meta.landmarks : [];
    const lmU = new Float64Array(landmarks.length);
    const lmV = new Float64Array(landmarks.length);
    let lmCount = 0;
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (lm && Array.isArray(lm.uv) && lm.uv.length >= 2 && Number.isFinite(lm.uv[0]) && Number.isFinite(lm.uv[1])) {
        lmU[lmCount] = lm.uv[0];
        lmV[lmCount] = lm.uv[1];
        lmCount++;
      }
    }

    const list = [];
    const buildings = meta.buildings;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.type !== 'Gebaeude Einzelhaus') continue;
      if (!Number.isFinite(b.u) || !Number.isFinite(b.v)) continue;
      const h = Number(b.h) || 0;
      if (h < 5.0) continue;

      const rawId = b.id != null ? b.id : i;
      // Avoid doubling up on atmosphere.js's existing 1/8 living windows
      if ((hashCoords(b.id || i, 17, 0x51a7) % 8) === 0) continue;

      // Avoid doubling up on landmark facades
      let nearLandmark = false;
      for (let k = 0; k < lmCount; k++) {
        const du = b.u - lmU[k];
        const dv = b.v - lmV[k];
        if (du * du + dv * dv < LANDMARK_EXCL_UV_SQ) {
          nearLandmark = true;
          break;
        }
      }
      if (nearLandmark) continue;

      const bId = normalizeBuildingId(rawId);
      // Tasteful restrained subset selection
      const hSel = hashCoords(bId, 31, 0x6c8e9cf5);
      if ((hSel % 100) >= managedSharePct) continue;

      const nb = b.nb || '';
      const hTrait = hashCoords(bId, 11, 0x2c1b3c6d);
      const nbCommercial = COMMERCIAL_NEIGHBORHOODS.has(nb) && (hTrait % 3 === 0);
      const isNightOwl = RE_NIGHT_OWL.test(nb) || ((hTrait >>> 8) % 14 === 0);

      const nWins = (h >= 12.0 && ((hSel >>> 8) % 3 === 0)) ? 2 : 1;

      for (let w = 0; w < nWins; w++) {
        const hw = hashCoords(bId, 53 + w * 19, 0xa24baed5);
        const uNorm = (hw & 0xff) / 255;
        const vNorm = ((hw >>> 8) & 0xff) / 255;
        const floorIdx = w === 1 ? 1 : 0;

        // Subtle isometric facade offset matching atmosphere.js conventions
        const du = (uNorm - 0.5) * 0.00064 + (w === 1 ? 0.00019 : -0.00007);
        const dv = 0.00016 + vNorm * 0.00036 - floorIdx * 0.00009;

        const hCol = hashCoords(bId, w, 0x3a91c5);
        const colorIdx = COLOR_WEIGHT_TABLE[hCol % COLOR_WEIGHT_TABLE.length];
        const baseLum = 0.80 + 0.20 * (((hCol >>> 12) & 0xff) / 255);

        const hSlot = hashCoords(bId, w, 0x7f4a7c15);
        const slotSec = 900 + (hSlot % 1801);
        const slotOffset = (hSlot >>> 12) % slotSec;

        list.push({
          rawId,
          bId,
          windowIdx: w,
          u: b.u + du,
          v: b.v + dv,
          isCommercial: nbCommercial && floorIdx === 0,
          isNightOwl,
          slotSec,
          slotOffset,
          baseLum,
          colorIdx,
        });
      }
    }

    cachedMetaRef = meta;
    managedWindows = list;
    telemetry.totalManagedWindows = list.length;
    return managedWindows;
  }

  function publishTelemetry(ctx, activeCount, litWindows, phase, mode) {
    telemetry = {
      activeCount,
      litWindows,
      totalManagedWindows: managedWindows.length,
      phase,
      mode,
    };
    if (ctx && ctx.shared) {
      ctx.shared.nightLightsTelemetry = telemetry;
    }
  }

  // Single reusable overlay drawable to avoid per-frame object allocations
  const batchedDrawable = {
    layer: 'overlay',
    sortY: 1e6,
    draw(targetCtx, cam, lctx) {
      if (drawCount === 0) return;
      const s = lctx ? lctx.s : 1;
      const isSunset = drawMode === 'sunset';
      const modeAlpha = isSunset ? 0.64 : 0.86;
      const wPx = Math.max(2, Math.min(4, Math.round(1.85 * s)));
      const hPx = Math.max(2, Math.min(4, Math.round(1.50 * s)));
      const halfW = wPx * 0.5;
      const halfH = hPx * 0.5;
      const showGlow = s >= 1.0;
      const glowRadius = Math.max(2.4, 2.8 * s);
      const glowScale = isSunset ? 0.13 : 0.19;
      const showHighlight = s >= 1.6 && wPx >= 3;

      targetCtx.save();
      for (let i = 0; i < drawCount; i++) {
        const sx = bufX[i];
        const sy = bufY[i];
        const brightness = bufB[i];
        const pal = COLOR_PALETTE[bufColorIdx[i]];

        if (showGlow) {
          const glowAlpha = clamp(brightness * glowScale, 0.04, 0.20);
          blitGlow(targetCtx, sx, sy, glowRadius, pal.glowKey, glowAlpha);
        }

        const rx = Math.round(sx - halfW);
        const ry = Math.round(sy - halfH);
        const rectAlpha = clamp(brightness * modeAlpha, 0, 0.92);
        targetCtx.globalAlpha = rectAlpha;
        targetCtx.fillStyle = pal.hex;
        targetCtx.fillRect(rx, ry, wPx, hPx);

        // Crisp 1px warm core highlight when zoomed in closely
        if (showHighlight && brightness > 0.65) {
          targetCtx.globalAlpha = clamp(rectAlpha * 0.55, 0, 0.55);
          targetCtx.fillStyle = '#fff9e6';
          targetCtx.fillRect(rx, ry, 1, 1);
        }
      }
      targetCtx.restore();
    },
  };

  const singleDrawableList = [batchedDrawable];

  return {
    id: 'night_lights',
    name: 'Night Window Lights',
    category: 'atmosphere',
    layers: ['overlay'],
    priority: 45,
    enabledByDefault: true,

    init(ctx) {
      cachedMetaRef = null;
      managedWindows = [];
      drawCount = 0;
      if (ctx && ctx.meta) {
        ensureCandidates(ctx.meta);
      }
      publishTelemetry(ctx, 0, 0, 'day', (ctx && ctx.mode) || 'day');
    },

    update(dt, ctx) {
      if (!ctx) return;
      const nextMeta = ctx.meta || null;
      if (cachedMetaRef !== nextMeta) {
        ensureCandidates(nextMeta);
      }
      if (ctx.mode === 'day') {
        drawCount = 0;
        publishTelemetry(ctx, 0, 0, 'day', 'day');
      }
    },

    getDrawables(cam, ctx) {
      if (!ctx || ctx.mode === 'day') {
        if (ctx) {
          const nextMeta = ctx.meta || null;
          if (cachedMetaRef !== nextMeta) {
            ensureCandidates(nextMeta);
          }
        }
        drawCount = 0;
        publishTelemetry(ctx, 0, 0, 'day', (ctx && ctx.mode) || 'day');
        return [];
      }

      const nextMeta = ctx.meta || null;
      if (cachedMetaRef !== nextMeta) {
        ensureCandidates(nextMeta);
      }

      const mode = ctx.mode || 'night';
      const clock = ctx.clock || null;
      const zurichSecOfDay = (clock && Number.isFinite(clock.zurichSecOfDay))
        ? clock.zurichSecOfDay
        : (mode === 'sunset' ? PRESET_FALLBACK_SEC.sunset : PRESET_FALLBACK_SEC.night);
      const dayOfWeek = (clock && Number.isFinite(clock.dayOfWeek)) ? clock.dayOfWeek : 1;
      const season = (clock && clock.season) || (ctx.weather && ctx.weather.season) || 'spring';
      const solarElevationDeg = (clock && Number.isFinite(clock.solarElevationDeg))
        ? clock.solarElevationDeg
        : undefined;

      const tp = resolveTimeProfile(
        zurichSecOfDay,
        dayOfWeek,
        mode,
        season,
        solarElevationDeg,
        true,
        frameProfile,
      );

      // LOD gate or inactive daytime solar phase
      if (!tp.active || !Number.isFinite(ctx.s) || ctx.s < minScaleLod || managedWindows.length === 0) {
        drawCount = 0;
        publishTelemetry(ctx, 0, 0, tp.phase, mode);
        return [];
      }

      const visU0 = Number.isFinite(ctx.visU0) ? ctx.visU0 : 0;
      const visU1 = Number.isFinite(ctx.visU1) ? ctx.visU1 : 1;
      const visV0 = Number.isFinite(ctx.visV0) ? ctx.visV0 : 0;
      const visV1 = Number.isFinite(ctx.visV1) ? ctx.visV1 : 1;

      const awakeChecker = buildAwakeHomeChecker(ctx);

      let count = 0;
      let litBuildings = 0;
      let lastLitBuildingId = null;

      const wins = managedWindows;
      for (let i = 0; i < wins.length; i++) {
        const w = wins[i];
        if (w.u < visU0 || w.u > visU1 || w.v < visV0 || w.v > visV1) continue;

        const sx = ctx.toX(w.u);
        const sy = ctx.toY(w.v);
        if (!ctx.inView(sx, sy, 24)) continue;

        const brightness = evalBrightnessCore(
          w.bId,
          w.windowIdx,
          w.slotSec,
          w.slotOffset,
          w.baseLum,
          w.isCommercial,
          w.isNightOwl,
          awakeChecker ? awakeChecker(w.rawId) : false,
          tp,
        );
        if (brightness <= 0) continue;

        if (w.bId !== lastLitBuildingId) {
          litBuildings++;
          lastLitBuildingId = w.bId;
        }

        if (count >= bufCap) growBuffers(count + 1);
        bufX[count] = sx;
        bufY[count] = sy;
        bufB[count] = brightness;
        bufColorIdx[count] = w.colorIdx;
        count++;
      }

      drawCount = count;
      drawMode = mode;
      publishTelemetry(ctx, litBuildings, count, tp.phase, mode);

      return count > 0 ? singleDrawableList : [];
    },

    getLivingCounts() {
      return {
        nightLitWindows: telemetry.litWindows,
        nightManagedWindows: telemetry.totalManagedWindows,
      };
    },

    destroy() {
      cachedMetaRef = null;
      managedWindows = [];
      drawCount = 0;
      telemetry = {
        activeCount: 0,
        litWindows: 0,
        totalManagedWindows: 0,
        phase: 'day',
        mode: 'day',
      };
    },
  };
}
