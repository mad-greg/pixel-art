/**
 * Streetlamps, Headlights & Dynamic Sun Shadows plugin (Kilchberg ZH Pixel-Art Diorama).
 *
 * Companion to Night Window Lights Manager:
 *   - Warm streetlamps activating organically at civil twilight along Seestrasse,
 *     Alte Landstrasse & Dorfstrasse Viaduct (staggered from atmosphere.js lamps,
 *     with wet-road sheen elongation in rain/snow and crisp pixel-art posts when zoomed in).
 *   - Crisp pixel-art forward headlight cones & red taillights for active road vehicles
 *     (cars, buses, articulated buses, postal vans/scooters, citizen cars, cyclists) and
 *     SBB trains (triple-lamp warm-white headlight + red tail markers) at dusk/night.
 *   - Dynamic sun-angle directional shadows shifting across the day and stretching longer
 *     in winter & low sun, projected with Kilchberg's exact isometric camera geometry
 *     (azimuth 102 deg, pitch 30 deg), attenuated by cloud cover and hidden in rain/snow/night.
 *
 * Hard guardrails:
 *   - 100% deterministic (zero unseeded RNG, pure function of clock/weather/geometry)
 *   - Pre-baked flat typed arrays & reusable drawables (near-zero per-frame GC)
 *   - Uses pre-cached blitGlow() sprites (no per-frame radial gradients)
 *   - Frustum-culled and LOD-gated (< 0.4 ms/frame target)
 */

import { hashCoords } from '../../sim/rng.js?v=19.3';
import { evalTrainState, samplePathAt } from '../../sim/schedule.js?v=19.3';
import { blitGlow } from '../draw.js?v=19.3';

const KILCHBERG_LAT_DEG = 47.324;
const KILCHBERG_LON_DEG = 8.549;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

// Kilchberg isometric camera projection constants (azimuth_from_deg = 102, pitch_deg = 30)
// 1 m on horizontal ground = 4 * scaleS screen pixels.
const PROJ_RIGHT_E = 0.20791;  // -cos(102 deg)
const PROJ_RIGHT_N = 0.97815;  //  sin(102 deg)
const PROJ_DOWN_E = 0.48907;   //  sin(102 deg) * sin(30 deg)
const PROJ_DOWN_N = -0.10396;  //  cos(102 deg) * sin(30 deg)

const MAX_SHADOW_LENGTH_RATIO = 3.5;

const MONTH_DOY_CUM = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const SEASON_FALLBACK_DOY = {
  spring: 105,
  summer: 172,
  autumn: 266,
  winter: 355,
};

// Staggered from atmosphere.js (which uses start=10, step=28/26 on seestrasse_sb,
// alte_landstrasse_eb, dorfstrasse_viaduct_up) so lamps never double-stack.
const STREETLAMP_ROAD_SPECS = [
  { id: 'seestrasse_sb',          start: 24, step: 28, curbSide: -1, curbM: 2.8, isMain: 1 },
  { id: 'seestrasse_nb',          start: 14, step: 28, curbSide:  1, curbM: 2.8, isMain: 1 },
  { id: 'alte_landstrasse_eb',    start: 23, step: 26, curbSide: -1, curbM: 2.4, isMain: 1 },
  { id: 'alte_landstrasse_wb',    start: 13, step: 26, curbSide:  1, curbM: 2.4, isMain: 1 },
  { id: 'dorfstrasse_viaduct_up', start: 23, step: 26, curbSide:  1, curbM: 2.5, isMain: 0 },
];

const LAMP_COLORS = [
  { glowKey: 'amber',         bulbHex: '#ffd480', coreHex: '#fff5d6' }, // warm sodium
  { glowKey: 'warm',          bulbHex: '#ffe0a0', coreHex: '#fff8e2' }, // warm amber-white
  { glowKey: '255,230,180',   bulbHex: '#ffebbc', coreHex: '#fffaf0' }, // warm village LED
];

// Pool tint per LAMP_COLORS entry (matches draw.js GLOW_COLOR_PRESETS / custom key).
const POOL_RGB = [
  [255, 198, 96],
  [255, 224, 146],
  [255, 230, 180],
];

// 4x4 Bayer thresholds in (0,1) for the stepped, ordered-dithered lamp pools.
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const POOL_LEVEL_A = [0, 0.30, 0.60, 1.0];
const FOG_HALO_LEVEL_A = [0, 0.22, 0.50, 0.86];
const FOG_HALO_RGB = [
  [255, 198, 96],
  [255, 224, 146],
  [255, 230, 180],
  [255, 244, 214], // SBB warm-white locomotive headlight halo
];
const POOL_SPRITE_CAP = 96;
const poolSpriteCache = new Map();
const fogHaloSpriteCache = new Map();

// Cached ordered-dithered circular fog-halo sprite (3 Bayer-4x4 concentric rings, zero Canvas gradients)
function getFogHaloSprite(colIdx, rCells, cell) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const rc = Math.max(2, Math.min(28, Math.round(rCells)));
  const cPx = Math.max(1, Math.round(cell));
  const key = ((colIdx * 16 + cPx) * 64) + rc;
  let sprite = fogHaloSpriteCache.get(key);
  if (sprite !== undefined) return sprite;
  if (fogHaloSpriteCache.size >= POOL_SPRITE_CAP) fogHaloSpriteCache.clear();
  sprite = null;
  const dimCells = rc * 2 + 1;
  const c = document.createElement('canvas');
  c.width = dimCells * cPx;
  c.height = dimCells * cPx;
  const g = c.getContext('2d');
  if (g && typeof g.createImageData === 'function') {
    const img = g.createImageData(c.width, c.height);
    const d = img.data;
    const rgb = FOG_HALO_RGB[colIdx] || FOG_HALO_RGB[1];
    for (let cy = 0; cy < dimCells; cy++) {
      const ny = (cy - rc) / (rc + 0.5);
      for (let cx = 0; cx < dimCells; cx++) {
        const nx = (cx - rc) / (rc + 0.5);
        const r = Math.sqrt(nx * nx + ny * ny);
        if (r >= 1) continue;
        const f = Math.pow(1 - r, 1.45) * 3;
        let lvl = Math.floor(f);
        if (f - lvl > BAYER4[((cy & 3) << 2) | (cx & 3)]) lvl++;
        if (lvl <= 0) continue;
        const a = Math.round(255 * FOG_HALO_LEVEL_A[Math.min(3, lvl)]);
        for (let py = 0; py < cPx; py++) {
          let o = (((cy * cPx + py) * c.width) + cx * cPx) * 4;
          for (let px = 0; px < cPx; px++, o += 4) {
            d[o] = rgb[0];
            d[o + 1] = rgb[1];
            d[o + 2] = rgb[2];
            d[o + 3] = a;
          }
        }
      }
    }
    g.putImageData(img, 0, 0);
    sprite = c;
  }
  fogHaloSpriteCache.set(key, sprite);
  return sprite;
}

// Cached elliptical light-pool sprite: 3 opaque-ish steps + transparent, ordered-dithered
// at cell x cell device pixels (cell = 1 css px), so pools read as pixel-art, not gradients.
function getPoolSprite(colIdx, rxc, ryc, cell) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const key = ((colIdx * 8 + cell) * 256 + rxc) * 256 + ryc;
  let sprite = poolSpriteCache.get(key);
  if (sprite !== undefined) return sprite;
  if (poolSpriteCache.size >= POOL_SPRITE_CAP) poolSpriteCache.clear();
  sprite = null;
  const cw = rxc * 2 + 1;
  const chh = ryc * 2 + 1;
  const c = document.createElement('canvas');
  c.width = cw * cell;
  c.height = chh * cell;
  const g = c.getContext('2d');
  if (g && typeof g.createImageData === 'function') {
    const img = g.createImageData(c.width, c.height);
    const d = img.data;
    const rgb = POOL_RGB[colIdx] || POOL_RGB[1];
    for (let cy = 0; cy < chh; cy++) {
      const ny = (cy - ryc) / (ryc + 0.5);
      for (let cx = 0; cx < cw; cx++) {
        const nx = (cx - rxc) / (rxc + 0.5);
        const r = Math.sqrt(nx * nx + ny * ny);
        if (r >= 1) continue;
        const f = Math.pow(1 - r, 1.25) * 3;
        let lvl = Math.floor(f);
        if (f - lvl > BAYER4[((cy & 3) << 2) | (cx & 3)]) lvl++;
        if (lvl <= 0) continue;
        const a = Math.round(255 * POOL_LEVEL_A[Math.min(3, lvl)]);
        for (let py = 0; py < cell; py++) {
          let o = (((cy * cell + py) * c.width) + cx * cell) * 4;
          for (let px = 0; px < cell; px++, o += 4) {
            d[o] = rgb[0];
            d[o + 1] = rgb[1];
            d[o + 2] = rgb[2];
            d[o + 3] = a;
          }
        }
      }
    }
    g.putImageData(img, 0, 0);
    sprite = c;
  }
  poolSpriteCache.set(key, sprite);
  return sprite;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function safeMod(v, m) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  return ((v % m) + m) % m;
}

function smoothstep01(t) {
  const x = t < 0 ? 0 : (t > 1 ? 1 : t);
  return x * x * (3 - 2 * x);
}

function smoothstep(edge0, edge1, x) {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  return smoothstep01((x - edge0) / (edge1 - edge0));
}

function normalizeMode(raw) {
  if (raw === 'night' || raw === 'sunset' || raw === 'day') return raw;
  return 'day';
}

function resolveDayOfYear(clockSnap) {
  if (clockSnap && typeof clockSnap === 'object') {
    if (Number.isFinite(clockSnap.dayOfYear)) {
      return clamp(clockSnap.dayOfYear, 1, 366);
    }
    if (Number.isFinite(clockSnap.month) && Number.isFinite(clockSnap.dayOfMonth)) {
      const m = clamp(Math.floor(clockSnap.month), 1, 12);
      const d = clamp(Math.floor(clockSnap.dayOfMonth), 1, 31);
      return clamp(MONTH_DOY_CUM[m - 1] + d, 1, 366);
    }
    if (clockSnap.season && SEASON_FALLBACK_DOY[clockSnap.season]) {
      return SEASON_FALLBACK_DOY[clockSnap.season];
    }
  }
  return 172;
}

function resolveUtcHours(clockSnap, mode) {
  if (clockSnap && typeof clockSnap === 'object') {
    if (Number.isFinite(clockSnap.utcHours)) {
      return safeMod(clockSnap.utcHours, 24);
    }
    if (Number.isFinite(clockSnap.zurichSecOfDay)) {
      const tzOffsetH = clockSnap.tzLabel === 'CET' ? 1 : 2;
      return safeMod(clockSnap.zurichSecOfDay / 3600 - tzOffsetH, 24);
    }
    if (Number.isFinite(clockSnap.hours)) {
      const mins = Number.isFinite(clockSnap.minutes) ? clockSnap.minutes : 0;
      const tzOffsetH = clockSnap.tzLabel === 'CET' ? 1 : 2;
      return safeMod(clockSnap.hours + mins / 60 - tzOffsetH, 24);
    }
  }
  if (mode === 'night') return 21.5;
  if (mode === 'sunset') return 18.2;
  return 11.5;
}

/**
 * Compute astronomical solar elevation & azimuth (degrees) using NOAA/Spencer equations.
 * Matches docs/js/living/clock.js solar elevation and adds clockwise-from-North azimuth
 * (0 deg = N, 90 deg = E, 180 deg = S, 270 deg = W).
 *
 * @param {number} dayOfYear - 1..366
 * @param {number} utcHours - 0..24 UTC hours
 * @param {number} [latDeg=47.324] - Latitude in degrees
 * @param {number} [lonDeg=8.549] - Longitude in degrees
 * @returns {{ elevationDeg: number, azimuthDeg: number }}
 */
export function computeSolarPosition(
  dayOfYear,
  utcHours,
  latDeg = KILCHBERG_LAT_DEG,
  lonDeg = KILCHBERG_LON_DEG,
) {
  const doy = (typeof dayOfYear === 'number' && Number.isFinite(dayOfYear)) ? clamp(dayOfYear, 1, 366) : 172;
  const utcH = safeMod(utcHours, 24);
  const safeLat = (typeof latDeg === 'number' && Number.isFinite(latDeg)) ? clamp(latDeg, -90, 90) : KILCHBERG_LAT_DEG;
  const safeLon = (typeof lonDeg === 'number' && Number.isFinite(lonDeg)) ? clamp(lonDeg, -180, 180) : KILCHBERG_LON_DEG;
  const latRad = safeLat * DEG2RAD;

  const gamma = ((2 * Math.PI) / 365) * (doy - 1 + (utcH - 12) / 24);
  const eqTime = 229.18 * (
    0.000075
    + 0.001868 * Math.cos(gamma)
    - 0.032077 * Math.sin(gamma)
    - 0.014615 * Math.cos(2 * gamma)
    - 0.040849 * Math.sin(2 * gamma)
  );
  const decl = 0.006918
    - 0.399912 * Math.cos(gamma)
    + 0.070257 * Math.sin(gamma)
    - 0.006758 * Math.cos(2 * gamma)
    + 0.000907 * Math.sin(2 * gamma)
    - 0.002697 * Math.cos(3 * gamma)
    + 0.001480 * Math.sin(3 * gamma);

  const trueSolarMin = safeMod(utcH * 60 + eqTime + 4 * safeLon, 1440);
  const hourAngleRad = (trueSolarMin / 4 - 180) * DEG2RAD;

  const sinLat = Math.sin(latRad);
  const cosLat = Math.max(1e-6, Math.cos(latRad));
  const sinElev = sinLat * Math.sin(decl) + cosLat * Math.cos(decl) * Math.cos(hourAngleRad);
  const elevRad = Math.asin(clamp(sinElev, -1, 1));
  const cosElev = Math.max(1e-6, Math.cos(elevRad));

  const cosAz = clamp((Math.sin(decl) - sinLat * sinElev) / (cosLat * cosElev), -1, 1);
  let azRad = Math.acos(cosAz);
  if (Math.sin(hourAngleRad) > 0) {
    azRad = 2 * Math.PI - azRad;
  }

  return {
    elevationDeg: elevRad * RAD2DEG,
    azimuthDeg: safeMod(azRad * RAD2DEG, 360),
  };
}

/**
 * Evaluate streetlamp activation intensity in [0, 1].
 * Smoothly turns on across civil twilight (solarElevationDeg < 4 deg down to -4 deg)
 * or when render mode is 'sunset' / 'night'. Returns 0 in bright daylight
 * (solarElevationDeg >= 4 deg and mode === 'day').
 *
 * @param {number} solarElevationDeg
 * @param {'day'|'sunset'|'night'|string} [mode='day']
 * @returns {number}
 */
export function evalTwilightLampIntensity(solarElevationDeg, mode = 'day') {
  const hasElev = typeof solarElevationDeg === 'number' && Number.isFinite(solarElevationDeg);
  const solarRamp = hasElev ? (1.0 - smoothstep(-4.0, 4.0, solarElevationDeg)) : 0;

  if (mode === 'night') {
    return hasElev ? Math.max(0.95, solarRamp) : 1.0;
  }
  if (mode === 'sunset') {
    return hasElev ? Math.max(0.58, solarRamp) : 0.72;
  }
  if (!hasElev || solarElevationDeg >= 4.0) {
    return 0;
  }
  return clamp(solarRamp, 0, 1);
}

/**
 * Compute screen-space sun shadow vector for a vertical object of heightM
 * using Kilchberg's exact isometric camera projection (azimuth 102 deg, pitch 30 deg,
 * 1 m = 4 * scaleS px).
 *
 * @param {number} elevationDeg - Solar elevation in degrees
 * @param {number} azimuthDeg - Solar azimuth clockwise from North (degrees)
 * @param {number} heightM - Caster height in meters
 * @param {number} [scaleS=1] - Screen scale factor (ctx.s)
 * @returns {{ dxPx: number, dyPx: number, lengthM: number, lengthRatio: number, alpha: number }}
 */
export function computeSunShadowVector(elevationDeg, azimuthDeg, heightM, scaleS = 1) {
  const h = (typeof heightM === 'number' && Number.isFinite(heightM) && heightM > 0) ? heightM : 0;
  const s = (typeof scaleS === 'number' && Number.isFinite(scaleS) && scaleS > 0) ? scaleS : 1;

  if (typeof elevationDeg !== 'number' || !Number.isFinite(elevationDeg) || elevationDeg <= 1.5 || h <= 0) {
    return { dxPx: 0, dyPx: 0, lengthM: 0, lengthRatio: 0, alpha: 0 };
  }

  const elevRad = elevationDeg * DEG2RAD;
  const tanElev = Math.max(1e-4, Math.tan(elevRad));
  const lengthRatio = clamp(1.0 / tanElev, 0, MAX_SHADOW_LENGTH_RATIO);
  const lengthM = h * lengthRatio;

  const sunAzRad = (Number.isFinite(azimuthDeg) ? azimuthDeg : 180) * DEG2RAD;
  const shadowAzRad = sunAzRad + Math.PI;
  const dE = lengthM * Math.sin(shadowAzRad);
  const dN = lengthM * Math.cos(shadowAzRad);

  const pxPerM = 4.0 * s;
  const dxPx = (dE * PROJ_RIGHT_E + dN * PROJ_RIGHT_N) * pxPerM;
  const dyPx = (dE * PROJ_DOWN_E + dN * PROJ_DOWN_N) * pxPerM;
  const alpha = clamp(smoothstep(2.0, 14.0, elevationDeg) * 0.16, 0, 0.17);

  return { dxPx, dyPx, lengthM, lengthRatio, alpha };
}

/**
 * Pure, deterministic evaluation of the complete street lighting & sun shadow state
 * for a given clock snapshot, weather snapshot, and optional mode override.
 *
 * @param {object|null} clockSnap
 * @param {object|null} weatherSnap
 * @param {'day'|'sunset'|'night'|null} [modeOverride=null]
 */
export function evalStreetLightingState(clockSnap, weatherSnap, modeOverride = null) {
  const mode = normalizeMode(
    modeOverride
      || (clockSnap && (clockSnap.effectivePreset || clockSnap.autoPreset))
      || 'day',
  );

  const doy = resolveDayOfYear(clockSnap);
  const utcH = resolveUtcHours(clockSnap, mode);
  const computedSolar = computeSolarPosition(doy, utcH);

  const solarElevationDeg = (clockSnap && Number.isFinite(clockSnap.solarElevationDeg))
    ? clockSnap.solarElevationDeg
    : computedSolar.elevationDeg;
  const solarAzimuthDeg = (clockSnap && Number.isFinite(clockSnap.solarAzimuthDeg))
    ? safeMod(clockSnap.solarAzimuthDeg, 360)
    : computedSolar.azimuthDeg;

  const rawCond = (weatherSnap && typeof weatherSnap.condition === 'string')
    ? weatherSnap.condition
    : 'sunny';
  const condition = (rawCond === 'cloudy' || rawCond === 'rain' || rawCond === 'snow' || rawCond === 'fog')
    ? rawCond
    : 'sunny';

  const cloudCoverPct = (weatherSnap && Number.isFinite(weatherSnap.cloudCoverPct))
    ? clamp(weatherSnap.cloudCoverPct, 0, 100)
    : (condition === 'cloudy' ? 75 : (condition === 'rain' || condition === 'snow' || condition === 'fog' ? 95 : 15));

  const wetness = (weatherSnap && Number.isFinite(weatherSnap.wetness))
    ? clamp(weatherSnap.wetness, 0, 1)
    : (condition === 'rain' ? 0.78 : (condition === 'snow' ? 0.25 : 0));

  let lampIntensity = evalTwilightLampIntensity(solarElevationDeg, mode);
  if (condition === 'fog') {
    lampIntensity = Math.max(lampIntensity, mode === 'day' ? 0.38 : 0.78);
  } else if (condition === 'rain' && wetness > 0.25 && solarElevationDeg < 12.0) {
    lampIntensity = Math.max(lampIntensity, 0.36 * (1.0 - smoothstep(2.0, 12.0, solarElevationDeg)));
  }

  // Vehicle & train headlights: active at dusk/night (> 0.1), civil twilight, dense fog & heavy rain
  let nightIntensity;
  if (mode === 'night') {
    nightIntensity = Math.max(0.95, lampIntensity);
  } else if (mode === 'sunset') {
    nightIntensity = Math.max(0.62, lampIntensity);
  } else {
    nightIntensity = solarElevationDeg < 5.0
      ? clamp(1.0 - smoothstep(-3.0, 5.0, solarElevationDeg), 0, 1)
      : 0;
  }
  if (condition === 'fog') {
    nightIntensity = Math.max(nightIntensity, mode === 'day' ? 0.42 : 0.78);
  } else if (condition === 'rain' && wetness > 0.45) {
    nightIntensity = Math.max(nightIntensity, mode === 'day' ? 0.28 : 0.68);
  }

  // Dynamic sun shadows: active in daylight (solarElevationDeg > 4 deg), attenuated by clouds,
  // suppressed in heavy overcast / rain / snow / fog / night.
  let shadowIntensity = 0;
  if (mode !== 'night' && solarElevationDeg > 4.0 && condition !== 'rain' && condition !== 'snow' && condition !== 'fog') {
    const elevFade = smoothstep(4.0, 14.0, solarElevationDeg);
    let cloudFactor = clamp(1.0 - 0.82 * (cloudCoverPct / 100), 0.0, 1.0);
    if (condition === 'cloudy' && cloudCoverPct >= 85) {
      cloudFactor *= 0.20;
    }
    const modeFactor = mode === 'sunset' ? 0.50 : 1.0;
    shadowIntensity = clamp(elevFade * cloudFactor * modeFactor, 0, 1);
    if (shadowIntensity < 0.02) shadowIntensity = 0;
  }

  const unitVec = computeSunShadowVector(solarElevationDeg, solarAzimuthDeg, 1.0, 1.0);

  return {
    solarElevationDeg,
    solarAzimuthDeg,
    mode,
    lampIntensity,
    nightIntensity,
    shadowIntensity,
    shadowLengthRatio: unitVec.lengthRatio,
    shadowDxPerM: unitVec.dxPx,
    shadowDyPerM: unitVec.dyPx,
    wetness,
    condition,
  };
}

/**
 * Evaluate a RailServiceSpec using Europe/Zurich clock_minutes timetable
 * (matching docs/js/living/plugins/trains.js).
 */
function evalClockMinutesTrainState(spec, track, clockSnap) {
  const tt = spec.timetable || {};
  const mins = Array.isArray(tt.minutesPastHour) ? tt.minutesPastHour : [];
  if (mins.length === 0) return null;

  const lengthM = track.length_m || 2400;
  const carriages = spec.carriages || track.carriages || 4;
  const trainLenFrac = (carriages * 19.5) / lengthM;
  const speedMps = (spec.periodicFallback && spec.periodicFallback.speedMps) || track.speed_mps || 19.0;

  const stop0 = Array.isArray(spec.stops) && spec.stops.length > 0 ? spec.stops[0] : null;
  const stopFrac = stop0 && typeof stop0.frac === 'number' ? stop0.frac : (track.stop_frac ?? 0.5);
  const dwellSec = stop0 && typeof stop0.dwellSec === 'number' ? stop0.dwellSec : 0;

  const rawSec = (clockSnap && Number.isFinite(clockSnap.zurichSecOfDay)) ? clockSnap.zurichSecOfDay : 0;
  const secOfDay = safeMod(rawSec, 86400);
  const curHour = Math.floor(secOfDay / 3600);
  const firstHour = typeof tt.firstHour === 'number' ? tt.firstHour : 5;
  const lastHour = typeof tt.lastHour === 'number' ? tt.lastHour : 24;

  let bestDeltaSec = Infinity;
  for (let dh = -1; dh <= 1; dh++) {
    const candH = curHour + dh;
    const effHour = ((candH % 24) + 24) % 24;
    const inWindow = lastHour <= 24
      ? (effHour >= firstHour && effHour < lastHour)
      : (effHour >= firstHour || effHour < (lastHour - 24));
    if (!inWindow) continue;

    for (let i = 0; i < mins.length; i++) {
      const m = mins[i];
      if (typeof m !== 'number' || !Number.isFinite(m)) continue;
      const dSec = secOfDay - (candH * 3600 + m * 60);
      if (Math.abs(dSec) < Math.abs(bestDeltaSec)) {
        bestDeltaSec = dSec;
      }
    }
  }

  if (!Number.isFinite(bestDeltaSec)) return null;

  const transitSec = lengthM / Math.max(5, speedMps);
  const halfDwell = dwellSec * 0.5;
  const rampTime = dwellSec > 0 ? 10.0 : 0;

  let midFrac;
  let isDwelling = false;
  if (dwellSec > 0 && Math.abs(bestDeltaSec) <= halfDwell) {
    midFrac = stopFrac;
    isDwelling = true;
  } else if (bestDeltaSec < -halfDwell) {
    const tBefore = -halfDwell - bestDeltaSec;
    const distM = (rampTime > 0 && tBefore < rampTime)
      ? 0.5 * speedMps * rampTime * (tBefore / rampTime) * (tBefore / rampTime)
      : (rampTime > 0 ? 0.5 * speedMps * rampTime : 0) + (tBefore - rampTime) * speedMps;
    midFrac = stopFrac - distM / lengthM;
  } else {
    const tAfter = bestDeltaSec - halfDwell;
    const distM = (rampTime > 0 && tAfter < rampTime)
      ? 0.5 * speedMps * rampTime * (tAfter / rampTime) * (tAfter / rampTime)
      : (rampTime > 0 ? 0.5 * speedMps * rampTime : 0) + (tAfter - rampTime) * speedMps;
    midFrac = stopFrac + distM / lengthM;
  }

  const headFrac = midFrac + 0.5 * trainLenFrac;
  if (headFrac < -0.05 || midFrac > 1.08 || Math.abs(bestDeltaSec) > transitSec) {
    return null;
  }
  return { headFrac, tailFrac: midFrac - 0.5 * trainLenFrac, isDwelling };
}

/**
 * Create the Streetlamps, Headlights & Dynamic Sun Shadows plugin conforming to LivingEngine.
 *
 * @param {object} [opts={}]
 */
export function createStreetLightingPlugin(opts = {}) {
  const minShadowLod = Number.isFinite(opts.minShadowLod) ? opts.minShadowLod : 0.35;
  const minLampLod = Number.isFinite(opts.minLampLod) ? opts.minLampLod : 0.25;
  const minHeadlightLod = Number.isFinite(opts.minHeadlightLod) ? opts.minHeadlightLod : 0.15;

  // --- Pre-baked streetlamp flat typed arrays (zero per-frame allocation) ---
  let cachedAnimRef = null;
  let lampCount = 0;
  let lampU = new Float32Array(0);
  let lampV = new Float32Array(0);
  let lampD16 = new Float32Array(0);
  let lampNx = new Float32Array(0);
  let lampNy = new Float32Array(0);
  let lampWarmOff = new Float32Array(0);
  let lampPhase = new Float32Array(0);
  let lampColorIdx = new Uint8Array(0);
  let lampIsMain = new Uint8Array(0);

  // --- Pre-baked shadow caster flat typed arrays ---
  let cachedMetaRef = null;
  let casterCount = 0;
  let casterU = new Float32Array(0);
  let casterV = new Float32Array(0);
  let casterH = new Float32Array(0);
  let casterHalfW = new Float32Array(0);

  // --- Frame draw buffers for visible streetlamps ---
  let visLampCap = 128;
  let visLampX = new Float32Array(visLampCap);
  let visLampY = new Float32Array(visLampCap);
  let visLampNx = new Float32Array(visLampCap);
  let visLampNy = new Float32Array(visLampCap);
  let visLampAct = new Float32Array(visLampCap);
  let visLampCol = new Uint8Array(visLampCap);
  let visLampMain = new Uint8Array(visLampCap);
  let visLampVar = new Float32Array(visLampCap);
  let visLampWx = new Float32Array(visLampCap);
  let visLampWy = new Float32Array(visLampCap);
  let visLampD16 = new Float32Array(visLampCap);
  let visLampCount = 0;

  // --- Frame draw buffers for visible road vehicle headlights/taillights ---
  // kind: 0 = car/citizen_car, 1 = bus/van, 2 = scooter/cyclist/bike
  let visVehCap = 128;
  let visVehFx = new Float32Array(visVehCap);
  let visVehFy = new Float32Array(visVehCap);
  let visVehFtx = new Float32Array(visVehCap);
  let visVehFty = new Float32Array(visVehCap);
  let visVehRx = new Float32Array(visVehCap);
  let visVehRy = new Float32Array(visVehCap);
  let visVehRtx = new Float32Array(visVehCap);
  let visVehRty = new Float32Array(visVehCap);
  let visVehDim = new Float32Array(visVehCap);
  let visVehKind = new Uint8Array(visVehCap);
  let visVehBrake = new Uint8Array(visVehCap);
  let visVehWx = new Float32Array(visVehCap);
  let visVehWy = new Float32Array(visVehCap);
  let visVehD16 = new Float32Array(visVehCap);
  let visVehCount = 0;

  // --- Frame draw buffers for visible train headlights/taillights ---
  const MAX_TRAINS = 16;
  const visTrHx = new Float32Array(MAX_TRAINS);
  const visTrHy = new Float32Array(MAX_TRAINS);
  const visTrHtx = new Float32Array(MAX_TRAINS);
  const visTrHty = new Float32Array(MAX_TRAINS);
  const visTrBeamFrac = new Float32Array(MAX_TRAINS);
  const visTrHasHead = new Uint8Array(MAX_TRAINS);
  const visTrTx = new Float32Array(MAX_TRAINS);
  const visTrTy = new Float32Array(MAX_TRAINS);
  const visTrTtx = new Float32Array(MAX_TRAINS);
  const visTrTty = new Float32Array(MAX_TRAINS);
  const visTrHasTail = new Uint8Array(MAX_TRAINS);
  let visTrCount = 0;

  // --- Frame draw buffers for visible building sun shadows ---
  let visShadCap = 256;
  let visShadX = new Float32Array(visShadCap);
  let visShadY = new Float32Array(visShadCap);
  let visShadH = new Float32Array(visShadCap);
  let visShadW = new Float32Array(visShadCap);
  let visShadCount = 0;

  let currentState = evalStreetLightingState(null, null, 'day');
  let railTrackById = new Map();
  let railTrackRankById = new Map();
  let railTrackList = [];

  const telemetry = {
    lampIntensity: 0,
    nightIntensity: 0,
    shadowIntensity: 0,
    activeLamps: 0,
    totalLamps: 0,
    activeHeadlights: 0,
    activeTrainHeadlights: 0,
    activeShadows: 0,
    solarElevationDeg: 45,
    solarAzimuthDeg: 180,
    shadowLengthRatio: 0,
    shadowDxPerM: 0,
    shadowDyPerM: 0,
    mode: 'day',
    condition: 'sunny',
  };

  function growVisLamps(minNeeded) {
    let cap = visLampCap;
    while (cap < minNeeded) cap *= 2;
    const growF = (old) => { const n = new Float32Array(cap); n.set(old); return n; };
    const growU = (old) => { const n = new Uint8Array(cap); n.set(old); return n; };
    visLampX = growF(visLampX);
    visLampY = growF(visLampY);
    visLampNx = growF(visLampNx);
    visLampNy = growF(visLampNy);
    visLampAct = growF(visLampAct);
    visLampCol = growU(visLampCol);
    visLampMain = growU(visLampMain);
    visLampVar = growF(visLampVar);
    visLampWx = growF(visLampWx);
    visLampWy = growF(visLampWy);
    visLampD16 = growF(visLampD16);
    visLampCap = cap;
  }

  function growVisVehs(minNeeded) {
    let cap = visVehCap;
    while (cap < minNeeded) cap *= 2;
    const growF = (old) => { const n = new Float32Array(cap); n.set(old); return n; };
    const growU = (old) => { const n = new Uint8Array(cap); n.set(old); return n; };
    visVehFx = growF(visVehFx);
    visVehFy = growF(visVehFy);
    visVehFtx = growF(visVehFtx);
    visVehFty = growF(visVehFty);
    visVehRx = growF(visVehRx);
    visVehRy = growF(visVehRy);
    visVehRtx = growF(visVehRtx);
    visVehRty = growF(visVehRty);
    visVehDim = growF(visVehDim);
    visVehKind = growU(visVehKind);
    visVehBrake = growU(visVehBrake);
    visVehWx = growF(visVehWx);
    visVehWy = growF(visVehWy);
    visVehD16 = growF(visVehD16);
    visVehCap = cap;
  }

  function growVisShads(minNeeded) {
    let cap = visShadCap;
    while (cap < minNeeded) cap *= 2;
    const growF = (old) => { const n = new Float32Array(cap); n.set(old); return n; };
    visShadX = growF(visShadX);
    visShadY = growF(visShadY);
    visShadH = growF(visShadH);
    visShadW = growF(visShadW);
    visShadCap = cap;
  }

  function computeTrackAvgD16(pts) {
    if (!Array.isArray(pts) || pts.length === 0) return 32000;
    let sum = 0;
    let cnt = 0;
    const step = Math.max(1, Math.floor(pts.length / 40));
    for (let i = 0; i < pts.length; i += step) {
      const d = pts[i] && pts[i][3];
      if (typeof d === 'number' && Number.isFinite(d)) {
        sum += d;
        cnt++;
      }
    }
    return cnt > 0 ? sum / cnt : 32000;
  }

  function resolveTrackForSpec(spec) {
    if (spec.animTrackId && railTrackById.has(spec.animTrackId)) {
      return railTrackById.get(spec.animTrackId);
    }
    if (spec.id && railTrackById.has(spec.id)) {
      return railTrackById.get(spec.id);
    }
    if (spec.trackId === 'gleis_1_se' && railTrackById.has('sbb_ic_north')) {
      return railTrackById.get('sbb_ic_north');
    }
    if (spec.trackId === 'gleis_2_nw' && railTrackById.has('sbb_s8_south')) {
      return railTrackById.get('sbb_s8_south');
    }
    if (typeof spec.trackRank === 'number' && railTrackList.length > 0) {
      const idx = clamp(Math.round(spec.trackRank), 0, railTrackList.length - 1);
      for (const [tid, r] of railTrackRankById.entries()) {
        if (r === idx) return railTrackById.get(tid);
      }
    }
    return railTrackList[0] || null;
  }

  function resolveTrackRank(spec, track) {
    if (spec && typeof spec.trackRank === 'number' && Number.isFinite(spec.trackRank)) {
      return spec.trackRank;
    }
    if (spec && spec.trackId === 'gleis_2_nw') return 0;
    if (spec && spec.trackId === 'gleis_1_se') return 1;
    if (track && railTrackRankById.has(track.id)) {
      return railTrackRankById.get(track.id);
    }
    return 0;
  }

  function getRailServiceEntries(ctx) {
    const specs = (ctx && ctx.specs && typeof ctx.specs.getRailServices === 'function')
      ? ctx.specs.getRailServices()
      : null;
    if (Array.isArray(specs) && specs.length > 0) {
      const ordered = specs.slice().sort((a, b) => {
        const pa = a && a.id === 'sbb_s8_south' ? 0 : (a && a.id === 'sbb_ic_north' ? 1 : 2);
        const pb = b && b.id === 'sbb_s8_south' ? 0 : (b && b.id === 'sbb_ic_north' ? 1 : 2);
        return pa - pb;
      });
      const out = [];
      for (let i = 0; i < ordered.length; i++) {
        const spec = ordered[i];
        if (!spec) continue;
        const track = resolveTrackForSpec(spec);
        if (track && Array.isArray(track.pts) && track.pts.length >= 2) {
          out.push({ spec, track, trackRank: resolveTrackRank(spec, track) });
        }
      }
      return out;
    }
    // Fallback to raw animData.trains ONLY when ctx.specs is absent or returns 0 rail services
    const out = [];
    for (let i = 0; i < railTrackList.length; i++) {
      const tr = railTrackList[i];
      if (!tr || !Array.isArray(tr.pts) || tr.pts.length < 2) continue;
      out.push({
        spec: null,
        track: tr,
        trackRank: railTrackRankById.has(tr.id) ? railTrackRankById.get(tr.id) : (tr.id === 'sbb_ic_north' ? 1 : 0),
      });
    }
    return out;
  }

  function evalRailServiceState(entry, tSec, clockSnap) {
    const { spec, track } = entry;
    if (!spec) {
      return evalTrainState(track, tSec);
    }
    const useClockTimetable = !!(
      clockSnap
      && (clockSnap.clockMode === 'live' || clockSnap.clockMode === 'manual')
      && spec.timetable
      && spec.timetable.mode === 'clock_minutes'
    );
    if (useClockTimetable) {
      return evalClockMinutesTrainState(spec, track, clockSnap);
    }

    const pf = (spec.timetable && spec.timetable.mode === 'periodic')
      ? spec.timetable
      : (spec.periodicFallback || {});
    const stop0 = Array.isArray(spec.stops) && spec.stops.length > 0 ? spec.stops[0] : null;
    const synthTr = {
      ...track,
      carriages: spec.carriages || track.carriages || 4,
      speed_mps: pf.speedMps || pf.speed_mps || track.speed_mps || 19.0,
      phase: typeof pf.phase === 'number' ? pf.phase : (track.phase ?? 0.25),
      stop_frac: stop0 && typeof stop0.frac === 'number' ? stop0.frac : (track.stop_frac ?? 0.5),
      dwell_sec: stop0 && typeof stop0.dwellSec === 'number'
        ? stop0.dwellSec
        : (Array.isArray(spec.stops) && spec.stops.length === 0 ? 0 : (track.dwell_sec ?? 4.0)),
    };
    return evalTrainState(synthTr, tSec);
  }

  function bakeStreetLamps(animData) {
    cachedAnimRef = animData;
    railTrackById = new Map();
    railTrackRankById = new Map();
    railTrackList = [];

    if (!animData) {
      lampCount = 0;
      telemetry.totalLamps = 0;
      return;
    }

    if (Array.isArray(animData.trains)) {
      railTrackList = animData.trains.filter((tr) => tr && tr.id);
      const ranked = railTrackList.map((tr) => ({
        id: tr.id,
        tr,
        avgD16: computeTrackAvgD16(tr.pts),
      }));
      ranked.sort((a, b) => b.avgD16 - a.avgD16);
      for (let i = 0; i < ranked.length; i++) {
        railTrackById.set(ranked[i].id, ranked[i].tr);
        railTrackRankById.set(ranked[i].id, i);
      }
    }

    const roads = Array.isArray(animData.roads) ? animData.roads : [];
    const roadById = new Map();
    for (let i = 0; i < roads.length; i++) {
      if (roads[i] && roads[i].id) roadById.set(roads[i].id, roads[i]);
    }

    const cw = Number.isFinite(animData.canvas_width) && animData.canvas_width > 0 ? animData.canvas_width : 27971;
    const ch = Number.isFinite(animData.canvas_height) && animData.canvas_height > 0 ? animData.canvas_height : 12294;
    const mpp = Number.isFinite(animData.mpp) && animData.mpp > 0 ? animData.mpp : 0.11;
    const duPerM = (1.0 / mpp) / cw;
    const dvPerM = (1.0 / mpp) / ch;

    const tmpU = [];
    const tmpV = [];
    const tmpD16 = [];
    const tmpNx = [];
    const tmpNy = [];
    const tmpWarm = [];
    const tmpPhase = [];
    const tmpCol = [];
    const tmpMain = [];

    for (let rIdx = 0; rIdx < STREETLAMP_ROAD_SPECS.length; rIdx++) {
      const spec = STREETLAMP_ROAD_SPECS[rIdx];
      const rd = roadById.get(spec.id);
      if (!rd || !Array.isArray(rd.pts) || rd.pts.length < 24) continue;

      const pts = rd.pts;
      const maxIdx = pts.length - 10;
      for (let i = spec.start; i < maxIdx; i += spec.step) {
        const pt = pts[i];
        if (!pt || pt.length < 2 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
        // Skip occluded / tunnel points
        if (pt[2] === 1) continue;

        const ia = Math.max(0, i - 3);
        const ib = Math.min(pts.length - 1, i + 3);
        const pa = pts[ia];
        const pb = pts[ib];
        let tx = 1;
        let ty = 0;
        if (
          pa && pa.length >= 2 && Number.isFinite(pa[0]) && Number.isFinite(pa[1])
          && pb && pb.length >= 2 && Number.isFinite(pb[0]) && Number.isFinite(pb[1])
        ) {
          const dux = (pb[0] - pa[0]) * cw;
          const duy = (pb[1] - pa[1]) * ch;
          const mag = Math.hypot(dux, duy);
          if (mag > 1e-6) {
            tx = dux / mag;
            ty = duy / mag;
          }
        }
        // Perpendicular curb normal
        const nx = -ty * spec.curbSide;
        const ny = tx * spec.curbSide;

        const u = clamp(pt[0] + nx * spec.curbM * duPerM, 0, 1);
        const v = clamp(pt[1] + ny * spec.curbM * dvPerM, 0, 1);

        const h1 = hashCoords(rIdx * 1009 + i, Math.round(u * 10000), 0x5c3d9a1b);
        const warmOff = (((h1 & 0xff) / 255) - 0.5) * 0.34;
        const phase = (((h1 >>> 8) & 0xff) / 255) * Math.PI * 2;
        const cRoll = (h1 >>> 16) % 10;
        const colIdx = cRoll < 5 ? 0 : (cRoll < 8 ? 1 : 2);

        tmpU.push(u);
        tmpV.push(v);
        tmpD16.push(Number.isFinite(pt[3]) ? pt[3] : -1);
        tmpNx.push(nx);
        tmpNy.push(ny);
        tmpWarm.push(warmOff);
        tmpPhase.push(phase);
        tmpCol.push(colIdx);
        tmpMain.push(spec.isMain);
      }
    }

    lampCount = tmpU.length;
    lampU = Float32Array.from(tmpU);
    lampV = Float32Array.from(tmpV);
    lampD16 = Float32Array.from(tmpD16);
    lampNx = Float32Array.from(tmpNx);
    lampNy = Float32Array.from(tmpNy);
    lampWarmOff = Float32Array.from(tmpWarm);
    lampPhase = Float32Array.from(tmpPhase);
    lampColorIdx = Uint8Array.from(tmpCol);
    lampIsMain = Uint8Array.from(tmpMain);
    telemetry.totalLamps = lampCount;
  }

  function bakeShadowCasters(meta) {
    cachedMetaRef = meta;
    if (!meta) {
      casterCount = 0;
      return;
    }

    const tmpU = [];
    const tmpV = [];
    const tmpH = [];
    const tmpW = [];

    const buildings = Array.isArray(meta.buildings) ? meta.buildings : [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || !Number.isFinite(b.u) || !Number.isFinite(b.v)) continue;
      const h = Number(b.h) || 0;
      if (h < 6.0) continue;

      const isTower = typeof b.type === 'string' && /turm|kamin/i.test(b.type);
      const halfW = isTower ? clamp(2.6 + h * 0.08, 2.6, 5.0) : clamp(3.4 + h * 0.28, 3.6, 10.5);
      tmpU.push(b.u);
      tmpV.push(b.v);
      tmpH.push(clamp(h, 6.0, 38.0));
      tmpW.push(halfW);
    }

    const landmarks = Array.isArray(meta.landmarks) ? meta.landmarks : [];
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (!lm || !Array.isArray(lm.uv) || lm.uv.length < 2) continue;
      if (!Number.isFinite(lm.uv[0]) || !Number.isFinite(lm.uv[1])) continue;
      const name = String(lm.name || lm.id || '');
      const isSpire = /kirche|church|turm|tower/i.test(name);
      const h = Number.isFinite(lm.h) ? clamp(lm.h, 6.0, 40.0) : (isSpire ? 22.0 : 12.0);
      const halfW = isSpire ? 4.2 : 6.5;
      tmpU.push(lm.uv[0]);
      tmpV.push(lm.uv[1]);
      tmpH.push(h);
      tmpW.push(halfW);
    }

    casterCount = tmpU.length;
    casterU = Float32Array.from(tmpU);
    casterV = Float32Array.from(tmpV);
    casterH = Float32Array.from(tmpH);
    casterHalfW = Float32Array.from(tmpW);
  }

  function pushVehicleLight(v, kind, cam, ctx) {
    if (!v || !v.pos) return;
    const isArtic = v.type === 'bus_artic' && v.pFront && v.pRear;
    const pFront = isArtic ? v.pFront : v.pos;
    const pRear = isArtic ? v.pRear : v.pos;
    if (!pFront || pFront.occ === 1 || pFront.occ === true) return;
    if (!Number.isFinite(pFront.wx) || !Number.isFinite(pFront.wy)) return;
    const depthMgr = ctx.depthMgr;
    if (depthMgr && typeof depthMgr.isOccludedAt === 'function' && Number.isFinite(pFront.d16)) {
      if (depthMgr.isOccludedAt(pFront.wx, pFront.wy, pFront.d16, ctx.worldW, ctx.worldH)) return;
    }

    const sig = v.signals || null;
    const isDwelling = Boolean(sig && sig.isDwelling);
    if (isDwelling && (v.type === 'citizen_car' || kind === 2)) return;

    const fx = pFront.wx * cam.scale + cam.offsetX;
    const fy = pFront.wy * cam.scale + cam.offsetY;
    if (!ctx.inView(fx, fy, 42)) return;

    const ftx = Number.isFinite(pFront.tx) ? pFront.tx : 1;
    const fty = Number.isFinite(pFront.ty) ? pFront.ty : 0;
    const rx = (pRear && Number.isFinite(pRear.wx)) ? (pRear.wx * cam.scale + cam.offsetX) : fx;
    const ry = (pRear && Number.isFinite(pRear.wy)) ? (pRear.wy * cam.scale + cam.offsetY) : fy;
    const rtx = (pRear && Number.isFinite(pRear.tx)) ? pRear.tx : ftx;
    const rty = (pRear && Number.isFinite(pRear.ty)) ? pRear.ty : fty;

    let dim = 1.0;
    if (sig && typeof sig.headlightDim === 'number' && Number.isFinite(sig.headlightDim)) {
      dim = clamp(sig.headlightDim, 0.2, 1.0);
    } else if (sig && sig.headlightDim === true) {
      dim = 0.65;
    }
    if (isDwelling) dim = Math.min(dim, 0.35);

    if (visVehCount >= visVehCap) growVisVehs(visVehCount + 1);
    const idx = visVehCount++;
    visVehFx[idx] = fx;
    visVehFy[idx] = fy;
    visVehFtx[idx] = ftx;
    visVehFty[idx] = fty;
    visVehRx[idx] = rx;
    visVehRy[idx] = ry;
    visVehRtx[idx] = rtx;
    visVehRty[idx] = rty;
    visVehDim[idx] = dim;
    visVehKind[idx] = kind;
    visVehBrake[idx] = (sig && sig.braking) ? 1 : 0;
    visVehWx[idx] = pFront.wx;
    visVehWy[idx] = pFront.wy;
    visVehD16[idx] = Number.isFinite(pFront.d16) ? pFront.d16 : -1;
  }

  function collectRoadVehicleLights(cam, ctx) {
    visVehCount = 0;
    const trafficSim = ctx.shared && ctx.shared.trafficSim;
    if (!trafficSim || typeof trafficSim.getDrawableVehicles !== 'function') return;

    let drawables;
    const sharedVeh = ctx.shared && ctx.shared._frameDrawableVehicles;
    if (sharedVeh && sharedVeh.tSec === ctx.tSec && sharedVeh.mode === ctx.mode
      && sharedVeh.worldW === ctx.worldW && sharedVeh.worldH === ctx.worldH
      && sharedVeh.wScale === ctx.wScale) {
      drawables = sharedVeh.data;
    } else {
      try {
        drawables = trafficSim.getDrawableVehicles(ctx.worldW, ctx.worldH, ctx.wScale);
      } catch {
        return;
      }
    }
    if (!drawables || typeof drawables !== 'object') return;

    const groups = [
      [drawables.cars, 0],
      [drawables.citizenCars, 0],
      [drawables.buses, 1],
      [drawables.postalVans, 1],
      [drawables.postalScooters, 2],
      [drawables.cyclists, 2],
      [drawables.citizenBikes, 2],
    ];

    for (let g = 0; g < groups.length; g++) {
      const arr = groups[g][0];
      const kind = groups[g][1];
      if (!Array.isArray(arr)) continue;
      for (let i = 0; i < arr.length; i++) {
        pushVehicleLight(arr[i], kind, cam, ctx);
      }
    }
  }

  function collectTrainLights(cam, ctx) {
    visTrCount = 0;

    // 1. Optional live rail telemetry positions if exposed by trains plugin
    const railTel = ctx.shared && ctx.shared.railTelemetry;
    if (railTel && Array.isArray(railTel.trains) && railTel.trains.length > 0) {
      for (let i = 0; i < railTel.trains.length && visTrCount < MAX_TRAINS; i++) {
        const tr = railTel.trains[i];
        if (!tr) continue;

        let hasHead = false;
        let hx = 0;
        let hy = 0;
        let htx = 1;
        let hty = 0;
        if (tr.head && !tr.head.occ && Number.isFinite(tr.head.wx) && Number.isFinite(tr.head.wy)) {
          hx = tr.head.wx * cam.scale + cam.offsetX;
          hy = tr.head.wy * cam.scale + cam.offsetY;
          if (Number.isFinite(tr.head.tx) && Number.isFinite(tr.head.ty)) {
            const hLen = Math.hypot(tr.head.tx, tr.head.ty);
            if (hLen > 1e-6) {
              htx = tr.head.tx / hLen;
              hty = tr.head.ty / hLen;
            }
          }
          hasHead = Number.isFinite(hx) && Number.isFinite(hy) && ctx.inView(hx, hy, 64);
        }

        let hasTail = false;
        let tx = 0;
        let ty = 0;
        let ttx = htx;
        let tty = hty;
        if (tr.tail && !tr.tail.occ && Number.isFinite(tr.tail.wx) && Number.isFinite(tr.tail.wy)) {
          tx = tr.tail.wx * cam.scale + cam.offsetX;
          ty = tr.tail.wy * cam.scale + cam.offsetY;
          if (Number.isFinite(tr.tail.tx) && Number.isFinite(tr.tail.ty)) {
            const tLen = Math.hypot(tr.tail.tx, tr.tail.ty);
            if (tLen > 1e-6) {
              ttx = tr.tail.tx / tLen;
              tty = tr.tail.ty / tLen;
            }
          }
          hasTail = Number.isFinite(tx) && Number.isFinite(ty) && ctx.inView(tx, ty, 48);
        }

        if (!hasHead && !hasTail) continue;
        const idx = visTrCount++;
        visTrHx[idx] = hx;
        visTrHy[idx] = hy;
        visTrHtx[idx] = htx;
        visTrHty[idx] = hty;
        visTrBeamFrac[idx] = 1.0;
        visTrHasHead[idx] = hasHead ? 1 : 0;
        visTrTx[idx] = tx;
        visTrTy[idx] = ty;
        visTrTtx[idx] = ttx;
        visTrTty[idx] = tty;
        visTrHasTail[idx] = hasTail ? 1 : 0;
      }
      return;
    }

    // 2. Deterministic evaluation mirroring trains.js (specs + timetable/periodicFallback)
    if (railTrackList.length === 0) return;
    const entries = getRailServiceEntries(ctx);
    if (entries.length === 0) return;

    const clockSnap = ctx.clock || null;
    const tSec = Number.isFinite(ctx.tSec) ? ctx.tSec : 0;
    const depthMgr = ctx.depthMgr;
    const hasDepth = !!(depthMgr && depthMgr.hasDepthMap && depthMgr.hasDepthMap());
    const canOccCheck = !!(hasDepth && typeof depthMgr.isOccludedAt === 'function');
    const wScale = ctx.wScale || 2.2727;
    const occupiedFracsByRank = new Map();

    for (let i = 0; i < entries.length && visTrCount < MAX_TRAINS; i++) {
      const entry = entries[i];
      const { spec, track, trackRank } = entry;
      const st = evalRailServiceState(entry, tSec, clockSnap);
      if (!st) continue;
      const headFrac = st.headFrac;
      if (headFrac < 0 || headFrac > 1.12) continue;

      const nCars = (spec && spec.carriages) || track.carriages || 4;
      const lenM = Math.max(1, track.length_m || 2400);
      const coachPitchFrac = 19.5 / lenM;
      const bodyLenFrac = 18.1 / lenM;
      const tailFrac = headFrac - (nCars - 1) * coachPitchFrac - bodyLenFrac;

      // Prevent two services sharing the exact same physical track from overlapping (matches trains.js)
      const occList = occupiedFracsByRank.get(trackRank) || [];
      let sameTrackConflict = false;
      for (let oi = 0; oi < occList.length; oi++) {
        const [oTail, oHead] = occList[oi];
        if (tailFrac <= oHead + 0.05 && headFrac >= oTail - 0.05) {
          sameTrackConflict = true;
          break;
        }
      }
      if (sameTrackConflict) continue;

      let hasHead = false;
      let hx = 0;
      let hy = 0;
      let htx = 1;
      let hty = 0;
      let beamFrac = 1.0;

      // Match trains.js:396-402 carriage visibility window so no ghost headlights emit for half-off-track lead carriages
      if (headFrac - bodyLenFrac >= 0.004 && headFrac <= 0.996) {
        const hp = samplePathAt(track.pts, headFrac, ctx.worldW, ctx.worldH, 2);
        const hRear = samplePathAt(track.pts, headFrac - bodyLenFrac, ctx.worldW, ctx.worldH, 2);
        const headOcc = canOccCheck && hp && Number.isFinite(hp.d16) && (
          depthMgr.isOccludedAt(hp.wx, hp.wy, hp.d16, ctx.worldW, ctx.worldH)
          || depthMgr.isOccludedAt(hp.wx, hp.wy - 2.4 * wScale, hp.d16, ctx.worldW, ctx.worldH)
        );
        if (hp && hRear && !hp.occ && !headOcc && (hasDepth || !hRear.occ) && Number.isFinite(hp.wx) && Number.isFinite(hp.wy)) {
          hx = hp.wx * cam.scale + cam.offsetX;
          hy = hp.wy * cam.scale + cam.offsetY;
          htx = Number.isFinite(hp.tx) ? hp.tx : 1;
          hty = Number.isFinite(hp.ty) ? hp.ty : 0;
          hasHead = ctx.inView(hx, hy, 64);
          if (hasHead && canOccCheck) {
            const beamSpanFrac = (22.0 * wScale * (ctx.mppMaster || 0.11)) / lenM;
            for (let step = 1; step <= 4; step++) {
              const fProbe = Math.min(0.999, headFrac + beamSpanFrac * (step * 0.25));
              const bp = samplePathAt(track.pts, fProbe, ctx.worldW, ctx.worldH, 2);
              if (bp && (bp.occ || (Number.isFinite(bp.d16) && depthMgr.isOccludedAt(bp.wx, bp.wy, bp.d16, ctx.worldW, ctx.worldH)))) {
                beamFrac = (step - 1) * 0.25;
                break;
              }
            }
          }
        }
      }

      let hasTail = false;
      let tx = 0;
      let ty = 0;
      let ttx = htx;
      let tty = hty;
      // Match trains.js:396-402 carriage visibility window for exiting tail carriages
      if (tailFrac >= 0.004 && tailFrac + bodyLenFrac <= 0.996) {
        const tp = samplePathAt(track.pts, tailFrac, ctx.worldW, ctx.worldH, 2);
        const tFront = samplePathAt(track.pts, tailFrac + bodyLenFrac, ctx.worldW, ctx.worldH, 2);
        const tailOcc = canOccCheck && tp && Number.isFinite(tp.d16) && (
          depthMgr.isOccludedAt(tp.wx, tp.wy, tp.d16, ctx.worldW, ctx.worldH)
          || depthMgr.isOccludedAt(tp.wx, tp.wy - 1.8 * wScale, tp.d16, ctx.worldW, ctx.worldH)
        );
        if (tp && tFront && !tp.occ && !tailOcc && (hasDepth || !tFront.occ) && Number.isFinite(tp.wx) && Number.isFinite(tp.wy)) {
          tx = tp.wx * cam.scale + cam.offsetX;
          ty = tp.wy * cam.scale + cam.offsetY;
          ttx = Number.isFinite(tp.tx) ? tp.tx : htx;
          tty = Number.isFinite(tp.ty) ? tp.ty : hty;
          hasTail = ctx.inView(tx, ty, 48);
        }
      }

      if (!hasHead && !hasTail) continue;
      occList.push([tailFrac, headFrac]);
      occupiedFracsByRank.set(trackRank, occList);

      const idx = visTrCount++;
      visTrHx[idx] = hx;
      visTrHy[idx] = hy;
      visTrHtx[idx] = htx;
      visTrHty[idx] = hty;
      visTrBeamFrac[idx] = beamFrac;
      visTrHasHead[idx] = hasHead ? 1 : 0;
      visTrTx[idx] = tx;
      visTrTy[idx] = ty;
      visTrTtx[idx] = ttx;
      visTrTty[idx] = tty;
      visTrHasTail[idx] = hasTail ? 1 : 0;
    }
  }

  // --- Reusable batched ground_y drawable for dynamic sun-angle shadows ---
  // Note: All 1,890 static buildings already have pixel-perfect baked 3D raycast
  // shadows in the base tiles; un-masked screen-space trapezoids paint ghostly
  // rectangles across roofs and facades, so we keep solar shadow telemetry intact
  // without overdrawing flat polygons onto buildings.
  const groundShadowDrawable = {
    layer: 'ground_y',
    sortY: -1e6,
    depthMasked: false,
    draw() {
      // Intentionally no-op: preserves baked 3D building lighting & roofs cleanly.
    },
  };

  // --- Ground-plane lamp light pools (ground_y, depth-masked against canopies/roofs/walls) ---
  // Pools are flat road decals: drawn per lamp through depthMgr.drawDepthMasked with
  // groundPlane:true so trees, roofs and facades in front of (or standing behind) the
  // lamp foot hide the light. Bulbs/posts stay in the overlay drawable below.
  function poolGeom(s, wetness, isMain, cell) {
    const wetStretch = wetness > 0.2 ? (1.0 + wetness * 0.48) : 1.0;
    const poolBaseR = clamp(7.2 * s, 2.8, 22.0);
    const rX = poolBaseR * (isMain ? 1.05 : 0.90);
    const rY = rX * 0.56 * wetStretch;
    poolGeomOut.rX = rX;
    poolGeomOut.rY = rY;
    poolGeomOut.rxc = Math.max(2, Math.min(255, Math.round(rX / cell)));
    poolGeomOut.ryc = Math.max(1, Math.min(255, Math.round(rY / cell)));
    return poolGeomOut;
  }
  const poolGeomOut = { rX: 0, rY: 0, rxc: 0, ryc: 0 };

  function drawLampPool(targetCtx, cam, lctx) {
    const i = this.idx;
    if (i >= visLampCount) return;
    const s = (lctx && Number.isFinite(lctx.s) && lctx.s > 0) ? lctx.s : 1;
    const wetness = currentState.wetness;
    const wetBoost = wetness > 0.2 ? (wetness * 0.14) : 0;
    const cell = this.cell;
    const g = poolGeom(s, wetness, visLampMain[i] === 1, cell);
    const act = visLampAct[i];
    const pal = LAMP_COLORS[visLampCol[i]];
    const poolAlpha = clamp(act * (0.20 + wetBoost) * visLampVar[i], 0.03, 0.34);
    const sx = visLampX[i];
    const sy = visLampY[i];
    const prevA = targetCtx.globalAlpha;
    const sprite = getPoolSprite(visLampCol[i], g.rxc, g.ryc, cell);
    if (sprite) {
      const prevSmooth = targetCtx.imageSmoothingEnabled;
      targetCtx.imageSmoothingEnabled = false;
      targetCtx.globalAlpha = poolAlpha;
      const x0 = Math.round(sx / cell) * cell - g.rxc * cell;
      const y0 = Math.round(sy / cell) * cell - g.ryc * cell;
      targetCtx.drawImage(sprite, x0, y0);
      targetCtx.imageSmoothingEnabled = prevSmooth;
    } else {
      blitGlow(targetCtx, sx, sy, g.rX, pal.glowKey, poolAlpha, g.rY);
    }
    // Wet-road 5-rung broken pixel-art water-sheen reflection ladder (depth-masked on groundPlane: true)
    if (wetness > 0.2 && s >= 0.42) {
      const tSec = (lctx && Number.isFinite(lctx.tSec)) ? lctx.tSec : 0;
      const sheenSpan = Math.max(4 * cell, Math.round(g.rY * 1.65));
      const rungH = Math.max(cell, Math.round(Math.max(1, 0.9 * s)));
      for (let r = 0; r < 5; r++) {
        const frac = r / 4;
        const ry = Math.round(sy + 0.7 * s + frac * sheenSpan);
        const rw = Math.max(cell, Math.round(((2.5 - frac * 1.55) * s) / cell) * cell);
        const shimX = Math.round(Math.sin(tSec * 2.3 + i * 1.7 + r * 1.15) * 0.85) * cell;
        const rAlpha = clamp(act * wetness * (0.24 - frac * 0.18), 0.02, 0.26);
        targetCtx.globalAlpha = rAlpha;
        targetCtx.fillStyle = r === 0 ? pal.coreHex : pal.bulbHex;
        targetCtx.fillRect(Math.round(sx - rw * 0.5) + shimX, ry, rw, rungH);
      }
    }
    targetCtx.globalAlpha = prevA;
  }

  function drawVehWetReflection(targetCtx, _cam, lctx) {
    const i = this.idx;
    if (i >= visVehCount) return;
    const wetness = currentState.wetness;
    const nightInt = currentState.nightIntensity;
    if (wetness <= 0.2 || nightInt <= 0.1) return;
    const s = (lctx && Number.isFinite(lctx.s) && lctx.s > 0) ? lctx.s : 1;
    const tSec = (lctx && Number.isFinite(lctx.tSec)) ? lctx.tSec : 0;
    const cell = this.cell;

    const fx = visVehFx[i];
    const fy = visVehFy[i];
    const ftx = visVehFtx[i];
    const fty = visVehFty[i];
    const rx = visVehRx[i];
    const ry = visVehRy[i];
    const rtx = visVehRtx[i];
    const rty = visVehRty[i];
    const dim = visVehDim[i];
    const kind = visVehKind[i];
    const braking = visVehBrake[i] === 1;
    const isBus = kind === 1;
    const isLight = kind === 2;

    const frontOff = (isBus ? 3.8 : (isLight ? 1.4 : 2.3)) * s;
    const rearOff = (isBus ? 3.8 : (isLight ? 1.3 : 2.2)) * s;
    const f0x = fx + ftx * frontOff;
    const f0y = fy + fty * frontOff;
    const t0x = rx - rtx * rearOff;
    const t0y = ry - rty * rearOff;
    const rnx = -rty;
    const rny = rtx;

    const prevA = targetCtx.globalAlpha;
    const baseA = nightInt * dim;
    const rungH = Math.max(cell, Math.round(0.85 * s));

    // Warm-gold wet-asphalt reflection rungs beneath front headlights
    targetCtx.fillStyle = '#ffe596';
    for (let r = 0; r < 3; r++) {
      const yOff = (1.3 + r * 1.55) * s;
      const rw = Math.max(cell, Math.round(((isBus ? 2.2 : 1.7) - r * 0.45) * s));
      const shim = Math.round(Math.sin(tSec * 2.9 + i * 1.9 + r) * 0.65) * cell;
      targetCtx.globalAlpha = clamp(baseA * wetness * (0.26 - r * 0.07), 0.025, 0.28);
      targetCtx.fillRect(Math.round(f0x - rw * 0.5) + shim, Math.round(f0y + yOff), rw, rungH);
    }

    // Crimson wet-asphalt reflection rungs beneath rear taillights
    const tlAlpha = clamp(nightInt * (braking ? 0.96 : 0.78), 0.2, 0.98);
    targetCtx.fillStyle = braking ? '#ff332b' : '#ef3838';
    const sep = isLight ? 0 : (isBus ? 0.95 : 0.65) * s;
    for (let r = 0; r < 3; r++) {
      const yOff = (1.1 + r * 1.55) * s;
      const rw = Math.max(cell, Math.round(((braking ? 1.75 : 1.35) - r * 0.32) * s));
      const shim = Math.round(Math.cos(tSec * 2.6 + i * 1.5 + r) * 0.55) * cell;
      targetCtx.globalAlpha = clamp(tlAlpha * wetness * ((braking ? 0.36 : 0.21) - r * 0.055), 0.025, 0.38);
      if (isLight) {
        targetCtx.fillRect(Math.round(t0x - rw * 0.5) + shim, Math.round(t0y + yOff), rw, rungH);
      } else {
        targetCtx.fillRect(Math.round(t0x - rnx * sep - rw * 0.5) + shim, Math.round(t0y - rny * sep + yOff), rw, rungH);
        targetCtx.fillRect(Math.round(t0x + rnx * sep - rw * 0.5) + shim, Math.round(t0y + rny * sep + yOff), rw, rungH);
      }
    }
    targetCtx.globalAlpha = prevA;
  }

  const poolDrawables = [];
  function getPoolDrawable(i) {
    let d = poolDrawables[i];
    if (!d) {
      d = {
        layer: 'ground_y',
        sortY: 0,
        depthMasked: true,
        groundPlane: true,
        extraVertPx: 0,
        wx: 0,
        wy: 0,
        d16: 0,
        bounds: { ex: 1, eyUp: 1, eyDn: 1 },
        idx: i,
        cell: 1,
        draw: drawLampPool,
      };
      poolDrawables[i] = d;
    }
    return d;
  }
  const vehWetDrawables = [];
  function getVehWetDrawable(i) {
    let d = vehWetDrawables[i];
    if (!d) {
      d = {
        layer: 'ground_y',
        sortY: 0,
        depthMasked: true,
        groundPlane: true,
        extraVertPx: 0,
        wx: 0,
        wy: 0,
        d16: 0,
        bounds: { ex: 1, eyUp: 1, eyDn: 1 },
        idx: i,
        cell: 1,
        draw: drawVehWetReflection,
      };
      vehWetDrawables[i] = d;
    }
    return d;
  }
  const frameList = [];

  // --- Reusable batched overlay drawable for streetlamps, vehicle & train headlights ---
  const overlayLightsDrawable = {
    layer: 'overlay',
    sortY: 1e6 + 5,
    draw(targetCtx, cam, lctx) {
      const s = (lctx && Number.isFinite(lctx.s) && lctx.s > 0) ? lctx.s : 1;
      const dpr = (cam && cam.dpr > 0) ? cam.dpr : 1;
      const cell = Math.max(1, Math.round(dpr));
      const isFog = currentState.condition === 'fog';
      const nightInt = currentState.nightIntensity;

      targetCtx.save();

      // 1. Warm streetlamps along Seestrasse, Alte Landstrasse & Dorfstrasse
      if (visLampCount > 0) {
        const showPost = s >= 0.65;
        const poleH = 6.2 * s;
        const poleW = Math.max(1, Math.round(0.95 * s));

        for (let i = 0; i < visLampCount; i++) {
          const sx = visLampX[i];
          const sy = visLampY[i];
          const act = visLampAct[i];
          const pal = LAMP_COLORS[visLampCol[i]];

          if (showPost) {
            const nx = visLampNx[i];
            const ny = visLampNy[i];
            const topX = sx;
            const topY = sy - poleH;
            const armX = topX - nx * 1.9 * s;
            const armY = topY - ny * 0.9 * s;

            // Soft diffused warm Bayer halo around streetlamp head in Hochnebel fog
            if (isFog) {
              const rCells = clamp(Math.round(8.8 * s), 4, 22);
              const halo = getFogHaloSprite(visLampCol[i], rCells, cell);
              if (halo) {
                const prevSm = targetCtx.imageSmoothingEnabled;
                targetCtx.imageSmoothingEnabled = false;
                targetCtx.globalAlpha = clamp(act * 0.38, 0.08, 0.42);
                targetCtx.drawImage(
                  halo,
                  Math.round(armX / cell) * cell - rCells * cell,
                  Math.round(armY / cell) * cell - rCells * cell,
                );
                targetCtx.imageSmoothingEnabled = prevSm;
              }
            }

            // Crisp pixel-art dark slate post
            targetCtx.globalAlpha = clamp(0.75 + 0.20 * act, 0, 0.95);
            targetCtx.fillStyle = '#2a3342';
            targetCtx.fillRect(Math.round(sx - poleW * 0.5), Math.round(topY), poleW, Math.max(2, Math.round(poleH)));

            // Curved luminaire arm
            targetCtx.strokeStyle = '#3b4658';
            targetCtx.lineWidth = Math.max(0.8, 0.75 * s);
            targetCtx.beginPath();
            targetCtx.moveTo(topX, topY);
            targetCtx.lineTo(armX, armY);
            targetCtx.stroke();

            // Warm glowing luminaire bulb
            const bSz = Math.max(1.5, Math.round(1.6 * s));
            targetCtx.globalAlpha = clamp(act * 0.95, 0.15, 0.96);
            targetCtx.fillStyle = pal.bulbHex;
            targetCtx.fillRect(Math.round(armX - bSz * 0.5), Math.round(armY - bSz * 0.5), bSz, bSz);
            if (s >= 1.1) {
              targetCtx.fillStyle = pal.coreHex;
              targetCtx.fillRect(Math.round(armX - 0.5), Math.round(armY - 0.5), 1, 1);
            }
          } else {
            const headY = sy - 2.6 * s;
            if (isFog) {
              const rCells = clamp(Math.round(6.8 * s), 3, 15);
              const halo = getFogHaloSprite(visLampCol[i], rCells, cell);
              if (halo) {
                const prevSm = targetCtx.imageSmoothingEnabled;
                targetCtx.imageSmoothingEnabled = false;
                targetCtx.globalAlpha = clamp(act * 0.32, 0.06, 0.36);
                targetCtx.drawImage(
                  halo,
                  Math.round(sx / cell) * cell - rCells * cell,
                  Math.round(headY / cell) * cell - rCells * cell,
                );
                targetCtx.imageSmoothingEnabled = prevSm;
              }
            }
            // Compact luminaire dot at medium/overview zoom
            const dSz = Math.max(1, Math.round(1.15 * s));
            targetCtx.globalAlpha = clamp(act * 0.78, 0.12, 0.85);
            targetCtx.fillStyle = pal.bulbHex;
            targetCtx.fillRect(Math.round(sx - dSz * 0.5), Math.round(headY), dSz, dSz);
          }
        }
      }

      // 2. Road vehicle headlights & red taillights
      if (visVehCount > 0 && nightInt > 0.1) {
        for (let i = 0; i < visVehCount; i++) {
          const fx = visVehFx[i];
          const fy = visVehFy[i];
          const ftx = visVehFtx[i];
          const fty = visVehFty[i];
          const rx = visVehRx[i];
          const ry = visVehRy[i];
          const rtx = visVehRtx[i];
          const rty = visVehRty[i];
          const dim = visVehDim[i];
          const kind = visVehKind[i];
          const braking = visVehBrake[i] === 1;

          const baseA = nightInt * dim;
          const isBus = kind === 1;
          const isLight = kind === 2; // scooter/cyclist

          const frontOff = (isBus ? 3.8 : (isLight ? 1.4 : 2.3)) * s;
          const beamLen = (isBus ? 12.5 : (isLight ? 5.8 : 9.2)) * s;
          const spread = (isBus ? 3.4 : (isLight ? 1.5 : 2.4)) * s;
          const rearOff = (isBus ? 3.8 : (isLight ? 1.3 : 2.2)) * s;

          const pnx = -fty;
          const pny = ftx;
          const f0x = fx + ftx * frontOff;
          const f0y = fy + fty * frontOff;
          const f1x = f0x + ftx * beamLen;
          const f1y = f0y + fty * beamLen;

          // Soft road headlight pool via pre-cached glow sprite
          const glowR = (isBus ? 5.6 : (isLight ? 2.6 : 4.2)) * s;
          blitGlow(
            targetCtx,
            f0x + ftx * (beamLen * 0.45),
            f0y + fty * (beamLen * 0.45),
            glowR,
            'warm',
            clamp(baseA * (isLight ? 0.16 : 0.24), 0.03, 0.28),
            glowR * 0.62,
            Math.atan2(fty, ftx),
          );

          // Crisp forward headlight cone polygon
          targetCtx.globalAlpha = clamp(baseA * (isLight ? 0.24 : 0.34), 0.04, 0.40);
          targetCtx.fillStyle = isBus ? '#fff3cc' : '#fff8dc';
          targetCtx.beginPath();
          const noseW = (isBus ? 1.0 : (isLight ? 0.4 : 0.7)) * s;
          targetCtx.moveTo(f0x - pnx * noseW, f0y - pny * noseW);
          targetCtx.lineTo(f0x + pnx * noseW, f0y + pny * noseW);
          targetCtx.lineTo(f1x + pnx * spread, f1y + pny * spread);
          targetCtx.lineTo(f1x - pnx * spread, f1y - pny * spread);
          targetCtx.closePath();
          targetCtx.fill();

          // Tiny crisp headlight emitter pixel(s)
          const hlSz = Math.max(1, Math.round((isBus ? 1.2 : 1.0) * s));
          targetCtx.globalAlpha = clamp(baseA * 0.92, 0.2, 0.95);
          targetCtx.fillStyle = '#fffdf0';
          targetCtx.fillRect(Math.round(f0x - hlSz * 0.5), Math.round(f0y - hlSz * 0.5), hlSz, hlSz);

          // Tiny red taillights behind rear bumper
          const t0x = rx - rtx * rearOff;
          const t0y = ry - rty * rearOff;
          const rnx = -rty;
          const rny = rtx;
          const tlAlpha = clamp(nightInt * (braking ? 0.96 : 0.78), 0.2, 0.98);
          targetCtx.globalAlpha = tlAlpha;
          targetCtx.fillStyle = braking ? '#ff2424' : '#ef3838';
          const tlSz = Math.max(1, Math.round((braking ? 1.35 : 1.0) * s));
          if (isLight) {
            targetCtx.fillRect(Math.round(t0x - tlSz * 0.5), Math.round(t0y - tlSz * 0.5), tlSz, tlSz);
          } else {
            const sep = (isBus ? 0.95 : 0.65) * s;
            targetCtx.fillRect(Math.round(t0x - rnx * sep - tlSz * 0.5), Math.round(t0y - rny * sep - tlSz * 0.5), tlSz, tlSz);
            targetCtx.fillRect(Math.round(t0x + rnx * sep - tlSz * 0.5), Math.round(t0y + rny * sep - tlSz * 0.5), tlSz, tlSz);
          }
          if (braking && s >= 0.4) {
            blitGlow(targetCtx, t0x, t0y, Math.max(2.0, 2.8 * s), 'red', clamp(nightInt * 0.24, 0.04, 0.28));
          }
        }
      }

      // 3. SBB train triple-lamp warm-white headlight cones & red tail markers
      if (visTrCount > 0 && nightInt > 0.1) {
        for (let i = 0; i < visTrCount; i++) {
          if (visTrHasHead[i] === 1) {
            const hx = visTrHx[i];
            const hy = visTrHy[i];
            const htx = visTrHtx[i];
            const hty = visTrHty[i];
            const pnx = -hty;
            const pny = htx;
            const bFrac = visTrBeamFrac[i];
            const beamLen = 22.0 * s * bFrac;
            const spread = (1.4 + 3.2 * bFrac) * s;

            if (bFrac > 0.1) {
              // Soft track illumination pool ahead of locomotive
              blitGlow(
                targetCtx,
                hx + htx * (beamLen * 0.42),
                hy + hty * (beamLen * 0.42),
                Math.max(3.0, 9.5 * s * bFrac),
                '255,244,214',
                clamp(nightInt * 0.30 * bFrac, 0.04, 0.34),
                Math.max(2.0, 4.8 * s * bFrac),
                Math.atan2(hty, htx),
              );

              // Directional train beam cone
              targetCtx.globalAlpha = clamp(nightInt * 0.38, 0.06, 0.42);
              targetCtx.fillStyle = '#fff7dc';
              targetCtx.beginPath();
              targetCtx.moveTo(hx - pnx * 1.4 * s, hy - pny * 1.4 * s);
              targetCtx.lineTo(hx + pnx * 1.4 * s, hy + pny * 1.4 * s);
              targetCtx.lineTo(hx + htx * beamLen + pnx * spread, hy + hty * beamLen + pny * spread);
              targetCtx.lineTo(hx + htx * beamLen - pnx * spread, hy + hty * beamLen - pny * spread);
              targetCtx.closePath();
              targetCtx.fill();
            }

            // Soft ordered-dithered Bayer fog halo around SBB locomotive headlights in Hochnebel
            if (isFog) {
              const rCells = clamp(Math.round(10.0 * s), 4, 22);
              const halo = getFogHaloSprite(3, rCells, cell);
              if (halo) {
                const prevSm = targetCtx.imageSmoothingEnabled;
                targetCtx.imageSmoothingEnabled = false;
                targetCtx.globalAlpha = clamp(nightInt * 0.28, 0.06, 0.32);
                targetCtx.drawImage(
                  halo,
                  Math.round(hx / cell) * cell - rCells * cell,
                  Math.round((hy - 0.6 * s) / cell) * cell - rCells * cell,
                );
                targetCtx.imageSmoothingEnabled = prevSm;
              }
            }

            // Authentic SBB triple-lamp A-triangle warm-white headlights
            const bulbSz = Math.max(1, Math.round(1.3 * s));
            const sep = 1.15 * s;
            targetCtx.globalAlpha = clamp(nightInt * 0.96, 0.25, 0.98);
            targetCtx.fillStyle = '#fffef2';
            targetCtx.fillRect(Math.round(hx - pnx * sep - bulbSz * 0.5), Math.round(hy - pny * sep - bulbSz * 0.5), bulbSz, bulbSz);
            targetCtx.fillRect(Math.round(hx + pnx * sep - bulbSz * 0.5), Math.round(hy + pny * sep - bulbSz * 0.5), bulbSz, bulbSz);
            targetCtx.fillRect(Math.round(hx - bulbSz * 0.5), Math.round(hy - 1.6 * s - bulbSz * 0.5), bulbSz, bulbSz);
          }

          if (visTrHasTail[i] === 1) {
            const tx = visTrTx[i];
            const ty = visTrTy[i];
            const pnx = -visTrTty[i];
            const pny = visTrTtx[i];
            const sep = 1.05 * s;
            const tlSz = Math.max(1, Math.round(1.2 * s));
            blitGlow(targetCtx, tx, ty, Math.max(2.0, 3.2 * s), 'red', clamp(nightInt * 0.24, 0.04, 0.28));
            targetCtx.globalAlpha = clamp(nightInt * 0.92, 0.25, 0.96);
            targetCtx.fillStyle = '#ff2e2e';
            targetCtx.fillRect(Math.round(tx - pnx * sep - tlSz * 0.5), Math.round(ty - pny * sep - tlSz * 0.5), tlSz, tlSz);
            targetCtx.fillRect(Math.round(tx + pnx * sep - tlSz * 0.5), Math.round(ty + pny * sep - tlSz * 0.5), tlSz, tlSz);
          }
        }
      }

      targetCtx.restore();
    },
  };

  // Pre-allocated return arrays (zero per-frame array allocation)
  const emptyList = [];
  const groundOnlyList = [groundShadowDrawable];
  const overlayOnlyList = [overlayLightsDrawable];
  const bothList = [groundShadowDrawable, overlayLightsDrawable];

  function publishTelemetry(ctx) {
    telemetry.lampIntensity = currentState.lampIntensity;
    telemetry.nightIntensity = currentState.nightIntensity;
    telemetry.shadowIntensity = currentState.shadowIntensity;
    telemetry.activeLamps = visLampCount;
    telemetry.totalLamps = lampCount;
    telemetry.activeHeadlights = visVehCount;
    telemetry.activeTrainHeadlights = visTrCount;
    telemetry.activeShadows = visShadCount;
    telemetry.solarElevationDeg = currentState.solarElevationDeg;
    telemetry.solarAzimuthDeg = currentState.solarAzimuthDeg;
    telemetry.shadowLengthRatio = currentState.shadowLengthRatio;
    telemetry.shadowDxPerM = currentState.shadowDxPerM;
    telemetry.shadowDyPerM = currentState.shadowDyPerM;
    telemetry.mode = currentState.mode;
    telemetry.condition = currentState.condition;

    if (ctx && ctx.shared) {
      ctx.shared.streetLightingTelemetry = telemetry;
    }
  }

  function refreshState(ctx) {
    const weatherSnap = (ctx && (ctx.weather || (ctx.shared && ctx.shared.weather))) || null;
    const modeOverride = (ctx && ctx.mode) || null;
    currentState = evalStreetLightingState(ctx ? ctx.clock : null, weatherSnap, modeOverride);
  }

  return {
    id: 'street_lighting',
    name: 'Streetlamps, Headlights & Dynamic Sun Shadows',
    category: 'atmosphere',
    layers: ['ground_y', 'overlay'],
    priority: 46,
    enabledByDefault: true,

    init(ctx) {
      cachedAnimRef = null;
      cachedMetaRef = null;
      lampCount = 0;
      casterCount = 0;
      visLampCount = 0;
      visVehCount = 0;
      visTrCount = 0;
      visShadCount = 0;
      if (ctx) {
        if (ctx.animData) bakeStreetLamps(ctx.animData);
        if (ctx.meta) bakeShadowCasters(ctx.meta);
        refreshState(ctx);
      }
      publishTelemetry(ctx);
    },

    update(dt, ctx) {
      if (!ctx) return;
      if (cachedAnimRef !== (ctx.animData || null)) {
        bakeStreetLamps(ctx.animData || null);
      }
      if (cachedMetaRef !== (ctx.meta || null)) {
        bakeShadowCasters(ctx.meta || null);
      }
      refreshState(ctx);
      this._lastRefreshT = ctx.tSec;
      this._lastRefreshMode = ctx.mode;
      this._lastRefreshClock = ctx.clock;
      this._lastRefreshWeather = ctx.weather;
      publishTelemetry(ctx);
    },

    getDrawables(cam, ctx) {
      if (!ctx || !cam) return emptyList;
      if (!Number.isFinite(cam.scale) || !Number.isFinite(cam.offsetX) || !Number.isFinite(cam.offsetY)) {
        return emptyList;
      }
      if (!Number.isFinite(ctx.worldW) || !Number.isFinite(ctx.worldH) || ctx.worldW <= 0 || ctx.worldH <= 0) {
        return emptyList;
      }

      if (cachedAnimRef !== (ctx.animData || null)) {
        bakeStreetLamps(ctx.animData || null);
      }
      if (cachedMetaRef !== (ctx.meta || null)) {
        bakeShadowCasters(ctx.meta || null);
      }
      if (this._lastRefreshT !== ctx.tSec || this._lastRefreshMode !== ctx.mode
        || this._lastRefreshClock !== ctx.clock || this._lastRefreshWeather !== ctx.weather) {
        refreshState(ctx);
        this._lastRefreshT = ctx.tSec;
        this._lastRefreshMode = ctx.mode;
        this._lastRefreshClock = ctx.clock;
        this._lastRefreshWeather = ctx.weather;
      }

      const s = Number.isFinite(ctx.s) ? ctx.s : 1;
      const visU0 = Number.isFinite(ctx.visU0) ? ctx.visU0 : 0;
      const visU1 = Number.isFinite(ctx.visU1) ? ctx.visU1 : 1;
      const visV0 = Number.isFinite(ctx.visV0) ? ctx.visV0 : 0;
      const visV1 = Number.isFinite(ctx.visV1) ? ctx.visV1 : 1;

      // 1. Lightweight UV-only count for daytime sun-shadow telemetry (no-op groundShadowDrawable omitted from ground_y sort)
      visShadCount = 0;
      if (currentState.shadowIntensity > 0.02 && s >= minShadowLod && casterCount > 0) {
        const padU = 0.015;
        const padV = 0.020;
        const u0 = visU0 - padU;
        const u1 = visU1 + padU;
        const v0 = visV0 - padV;
        const v1 = visV1 + padV;

        for (let i = 0; i < casterCount; i++) {
          const u = casterU[i];
          const v = casterV[i];
          if (u >= u0 && u <= u1 && v >= v0 && v <= v1) visShadCount++;
        }
      }

      // 2. Warm streetlamps (civil twilight / sunset / night)
      visLampCount = 0;
      if (currentState.lampIntensity > 0.005 && s >= minLampLod && lampCount > 0) {
        const baseRamp = currentState.lampIntensity * 1.28 - 0.14;
        const tSec = Number.isFinite(ctx.tSec) ? ctx.tSec : 0;

        const depthMgr = ctx.depthMgr;
        const hasDepth = !!(depthMgr && typeof depthMgr.isOccludedAt === 'function');
        const worldW = ctx.worldW || 12331;
        const worldH = ctx.worldH || 8000;
        const wScale = ctx.wScale || 1;

        for (let i = 0; i < lampCount; i++) {
          const u = lampU[i];
          const v = lampV[i];
          if (u < visU0 || u > visU1 || v < visV0 || v > visV1) continue;
          if (hasDepth) {
            const d16 = lampD16[i];
            if (d16 >= 0) {
              const wx = u * worldW;
              const wy = v * worldH;
              if (
                depthMgr.isOccludedAt(wx, wy, d16, worldW, worldH)
                || depthMgr.isOccludedAt(wx, wy - 4.5 * wScale, d16, worldW, worldH)
              ) continue;
            }
          }
          const sx = ctx.toX(u);
          const sy = ctx.toY(v);
          if (!Number.isFinite(sx) || !Number.isFinite(sy) || !ctx.inView(sx, sy, 32)) continue;

          // Organic per-lamp civil-twilight activation with subtle steady-state shimmer
          const actBase = smoothstep01(baseRamp + lampWarmOff[i]);
          if (actBase <= 0.02) continue;
          const shimmer = 0.97 + 0.03 * Math.sin(tSec * 1.7 + lampPhase[i]);

          if (visLampCount >= visLampCap) growVisLamps(visLampCount + 1);
          const idx = visLampCount++;
          visLampX[idx] = sx;
          visLampY[idx] = sy;
          visLampNx[idx] = lampNx[i];
          visLampNy[idx] = lampNy[i];
          visLampAct[idx] = clamp(actBase * shimmer, 0, 1);
          visLampCol[idx] = lampColorIdx[i];
          visLampMain[idx] = lampIsMain[i];
          // Deterministic ±20% per-lamp brightness so far zoom isn't a grid of identical dots
          visLampVar[idx] = 0.8 + 0.4 * ((hashCoords(i, 7919, 0x1a3b) & 1023) / 1023);
          visLampWx[idx] = u * worldW;
          visLampWy[idx] = v * worldH;
          visLampD16[idx] = lampD16.length > i ? lampD16[i] : -1;
        }
      }

      // 3. Road vehicle & SBB train headlights / taillights (dusk / night)
      visVehCount = 0;
      visTrCount = 0;
      if (currentState.nightIntensity > 0.1 && s >= minHeadlightLod) {
        collectRoadVehicleLights(cam, ctx);
        collectTrainLights(cam, ctx);
      }

      publishTelemetry(ctx);

      const hasOverlay = visLampCount > 0 || visVehCount > 0 || visTrCount > 0;
      if (!hasOverlay) return emptyList;
      const emitVehWet = currentState.wetness > 0.2 && currentState.nightIntensity > 0.1 && visVehCount > 0 && s >= 0.45;
      if (visLampCount === 0 && !emitVehWet) return overlayOnlyList;
      frameList.length = 0;
      {
        const camScale = (cam && Number.isFinite(cam.scale) && cam.scale > 0) ? cam.scale : 1;
        const dpr = (cam && cam.dpr > 0) ? cam.dpr : 1;
        const cell = Math.max(1, Math.round(dpr));
        const wetness = currentState.wetness;
        for (let i = 0; i < visLampCount; i++) {
          const d = getPoolDrawable(i);
          const g = poolGeom(s, wetness, visLampMain[i] === 1, cell);
          const d16 = visLampD16[i];
          d.cell = cell;
          d.wx = visLampWx[i];
          d.wy = visLampWy[i];
          d.sortY = d.wy;
          d.d16 = d16;
          d.depthMasked = d16 > 0;
          d.bounds.ex = ((g.rxc + 2) * cell) / camScale;
          d.bounds.eyUp = ((g.ryc + 1) * cell) / camScale;
          d.bounds.eyDn = ((g.ryc + 1) * cell + g.rY * 1.85 + 2 * s) / camScale;
          frameList.push(d);
        }
        if (emitVehWet) {
          for (let i = 0; i < visVehCount; i++) {
            const vd = getVehWetDrawable(i);
            const d16 = visVehD16[i];
            vd.cell = cell;
            vd.wx = visVehWx[i];
            vd.wy = visVehWy[i];
            vd.sortY = vd.wy;
            vd.d16 = d16;
            vd.depthMasked = d16 > 0;
            vd.bounds.ex = (11.0 * s + 2 * cell) / camScale;
            vd.bounds.eyUp = (6.0 * s + 2 * cell) / camScale;
            vd.bounds.eyDn = (11.5 * s + 2 * cell) / camScale;
            frameList.push(vd);
          }
        }
      }
      frameList.push(overlayLightsDrawable);
      return frameList;
    },

    getLivingCounts() {
      return {
        streetLamps: telemetry.activeLamps,
        vehicleHeadlights: telemetry.activeHeadlights,
        trainHeadlights: telemetry.activeTrainHeadlights,
        sunShadows: telemetry.activeShadows,
      };
    },

    destroy() {
      cachedAnimRef = null;
      cachedMetaRef = null;
      railTrackById = new Map();
      railTrackRankById = new Map();
      railTrackList = [];
      lampCount = 0;
      casterCount = 0;
      visLampCount = 0;
      visVehCount = 0;
      visTrCount = 0;
      visShadCount = 0;
    },
  };
}
