/**
 * Swiss Municipal Vehicles & Special Calendar Events Plugin (Kilchberg v15.0).
 *
 * Implements authentic, 100% deterministic (seeded PRNG only) Kilchberg ZH
 * municipal operations and Swiss calendar moments:
 *   1. Winterdienst (Swiss Snowplows) — auto-active when snowing or snowCover >= 0.40
 *   2. Kehrichtabfuhr (Garbage Trucks) — Tue & Fri 07:00–10:30 with collection dwells
 *   3. Wischmaschine (Street Sweepers) — Mon & Thu 07:30–10:00 with spinning brushes
 *   4. Lindt Home of Chocolate Tourist Coaches & Plaza Crowds — 10:00–18:00 (weekend boost)
 *   5. 1. August (Swiss National Day) Fireworks over Bendlikon Bay — Aug 1, 21:15–23:15
 *   6. December Advent / Christmas Lights & Village Tree — Dec dusk/night
 *   7. Weekend FC Kilchberg Match Day at Sportplatz Hochweid — Sat/Sun 10:00–18:00
 *
 * All vehicle & event positions are evaluated analytically from clockSnap.zurichSecOfDay
 * (and ctx.tSec for high-frequency animation cycles), guaranteeing 100% rewind/FF/jump
 * determinism with zero drift and zero per-frame createRadialGradient allocations.
 */

import { formatRoadName, samplePathAt } from '../../sim/schedule.js?v=19.3';
import { uvToMeters } from '../../sim/spatial.js?v=19.3';
import { hashCoords, hashString, mulberry32 } from '../../sim/rng.js?v=19.3';
import { fillPoly, makeScreenIsoBasis, shadeHex } from '../../render/vehicles.js?v=19.3';
import { blitGlow, drawMiniPersonV2 } from '../draw.js?v=19.3';

const VALID_OVERRIDES = new Set(['august1', 'advent', 'winterdienst']);

const DAY_SEC = 86400;

const TOURIST_COATS = ['#b91c1c', '#1d4ed8', '#0f766e', '#7c3aed', '#b45309', '#334155', '#be185d', '#15803d'];
const TOURIST_PANTS = ['#1e293b', '#334155', '#3f3f46', '#1f2937', '#44403c'];
const TOURIST_HAIRS = ['#2d241c', '#5c4028', '#8a6842', '#3a3430', '#b89458', '#d6c5a9'];
const TOURIST_BAGS = ['#d4a017', '#eab308', '#b45309', '#dc2626', null];

const FAN_COATS = ['#1d4ed8', '#2563eb', '#f8fafc', '#1e40af', '#334155', '#0f766e', '#dc2626', '#475569'];

const FIREWORK_PALETTES = [
  { core: '#ffffff', primary: '#e62626', secondary: '#ff7a7a', glow: 'red' },    // Swiss red & white
  { core: '#fffbeb', primary: '#ffd84a', secondary: '#f59e0b', glow: 'gold' },   // Imperial gold
  { core: '#ffffff', primary: '#e62626', secondary: '#ffd84a', glow: 'amber' },  // Swiss red & gold
  { core: '#f0fdfa', primary: '#5ce1ff', secondary: '#ffffff', glow: 'cyan' },   // Alpine cyan & white
];

// Fallback Bendlikon Bay open-water launch coordinates (Lake Zürich off Bendlikon Pier)
const BAY_BARGE_CANDIDATES = [
  [0.626, 0.592],
  [0.654, 0.625],
  [0.684, 0.602],
  [0.712, 0.648],
  [0.662, 0.678],
  [0.736, 0.688],
];

function normalizeOverride(val) {
  if (val == null || val === '' || val === 'none' || val === 'auto') return null;
  const s = String(val).toLowerCase().trim();
  return VALID_OVERRIDES.has(s) ? s : null;
}

function wrapDaySec(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return 12 * 3600;
  return ((sec % DAY_SEC) + DAY_SEC) % DAY_SEC;
}

function extractSecOfDay(clockSnap) {
  if (clockSnap && typeof clockSnap.zurichSecOfDay === 'number' && Number.isFinite(clockSnap.zurichSecOfDay)) {
    return wrapDaySec(clockSnap.zurichSecOfDay);
  }
  if (clockSnap && typeof clockSnap.hours === 'number' && Number.isFinite(clockSnap.hours)) {
    const mins = (typeof clockSnap.minutes === 'number' && Number.isFinite(clockSnap.minutes)) ? clockSnap.minutes : 0;
    const secs = (typeof clockSnap.seconds === 'number' && Number.isFinite(clockSnap.seconds)) ? clockSnap.seconds : 0;
    return wrapDaySec(clockSnap.hours * 3600 + mins * 60 + secs);
  }
  return 12 * 3600;
}

/**
 * Pure, 100% deterministic evaluator for all Swiss municipal & calendar events.
 * Safe for any timestamp, rewind, fast-forward, pause, or partial snapshot.
 */
export function evalActiveEvents(clockSnap, weatherSnap, eventOverride = null) {
  const override = normalizeOverride(eventOverride);

  const sec = extractSecOfDay(clockSnap);
  const dayOfWeek = (clockSnap && Number.isInteger(clockSnap.dayOfWeek) && clockSnap.dayOfWeek >= 0 && clockSnap.dayOfWeek <= 6)
    ? clockSnap.dayOfWeek
    : 3; // Default Wednesday (deterministic ?t= parity)
  const month = (clockSnap && Number.isInteger(clockSnap.month) && clockSnap.month >= 1 && clockSnap.month <= 12)
    ? clockSnap.month
    : 6; // Default June
  const dayOfMonth = (clockSnap && Number.isInteger(clockSnap.dayOfMonth) && clockSnap.dayOfMonth >= 1 && clockSnap.dayOfMonth <= 31)
    ? clockSnap.dayOfMonth
    : 21;
  const solarElev = (clockSnap && typeof clockSnap.solarElevationDeg === 'number' && Number.isFinite(clockSnap.solarElevationDeg))
    ? clockSnap.solarElevationDeg
    : null;
  const preset = (clockSnap && (clockSnap.effectivePreset || clockSnap.autoPreset)) || null;

  const condition = (weatherSnap && typeof weatherSnap.condition === 'string') ? weatherSnap.condition : 'sunny';
  const snowCover = (weatherSnap && Number.isFinite(Number(weatherSnap.snowCover))) ? Number(weatherSnap.snowCover) : 0;

  // 1. Winterdienst (Swiss Snowplow): active during snowfall or early-morning 05:00–09:30 sweeps
  const winterSweepHours = sec >= 5 * 3600 && sec < 9.5 * 3600;
  const winterdienst = override === 'winterdienst' || condition === 'snow' || (snowCover >= 0.40 && winterSweepHours);

  // 2. Kehrichtabfuhr (Garbage Truck): Tue (2) & Fri (5), 07:00–10:30
  const kehrichtabfuhr = (dayOfWeek === 2 || dayOfWeek === 5) && sec >= 7 * 3600 && sec < 10.5 * 3600;

  // 3. Wischmaschine (Street Sweeper): Mon (1) & Thu (4), 07:30–10:00
  const wischmaschine = (dayOfWeek === 1 || dayOfWeek === 4) && sec >= 7.5 * 3600 && sec < 10 * 3600;

  // 4. Lindt Home of Chocolate Tourism: 10:00–18:00, amplified Sat/Sun
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const lindtActive = sec >= 10 * 3600 && sec < 18 * 3600;
  const lindtTourism = {
    active: lindtActive,
    isWeekend,
    busCount: lindtActive ? (isWeekend ? (month === 12 ? 3 : 2) : 1) : 0,
    plazaCrowdCount: lindtActive ? (isWeekend ? 14 : (month === 12 ? 9 : 6)) : 0,
  };

  // 5. 1. August Swiss National Day Fireworks: Aug 1, 21:15–23:15 (or override)
  const august1Fireworks =
    override === 'august1' ||
    (month === 8 && dayOfMonth === 1 && sec >= 21.25 * 3600 && sec < 23.25 * 3600);

  // 6. December Advent / Christmas Lights: Dec dusk/night (or tasteful daytime preview on override)
  const isAdventPeriod = override === 'advent' || month === 12;
  const isDuskOrNight =
    preset === 'night' ||
    preset === 'sunset' ||
    (solarElev !== null && solarElev < 4) ||
    sec < 7.5 * 3600 ||
    sec >= 16.5 * 3600;
  let adventActive = false;
  let adventIntensity = 0;
  if (isAdventPeriod) {
    if (isDuskOrNight) {
      adventActive = true;
      const isDeepNight = preset === 'night' || (solarElev !== null && solarElev < -2) || sec < 6.5 * 3600 || sec >= 17.5 * 3600;
      adventIntensity = isDeepNight ? 1.0 : 0.72;
    } else if (override === 'advent') {
      adventActive = true;
      adventIntensity = 0.45;
    }
  }
  const adventLights = { active: adventActive, intensity: adventIntensity };

  // 6b. Chlausmarkt / Advent market on open village plazas: Dec weekends <= 24, 14:00–20:00 (warm stall lights to 21:00)
  const chlausmarktOpen = (override === 'advent' && sec >= 10 * 3600 && sec < 20.5 * 3600)
    || (month === 12 && dayOfMonth <= 24 && isWeekend && sec >= 14 * 3600 && sec < 20 * 3600);
  const chlausmarktLateGlow = (override === 'advent' && sec >= 20.5 * 3600 && sec < 21.5 * 3600)
    || (month === 12 && dayOfMonth <= 24 && isWeekend && sec >= 20 * 3600 && sec < 21 * 3600);
  const chlausmarkt = chlausmarktOpen || chlausmarktLateGlow;

  // 6c. Kirchhügel Schlitteln (downhill Davoser sledding run): daytime 09:00–17:00 on snow
  const schlitteln = (condition === 'snow' || snowCover > 0.25) && sec >= 9 * 3600 && sec < 17 * 3600;

  // 7. Weekend FC Kilchberg Football Match Day: Sat/Sun 10:00–18:00
  const fcKilchbergMatch = isWeekend && sec >= 10 * 3600 && sec < 18 * 3600;

  const activeList = [];
  if (winterdienst) activeList.push('winterdienst');
  if (kehrichtabfuhr) activeList.push('kehrichtabfuhr');
  if (wischmaschine) activeList.push('wischmaschine');
  if (lindtTourism.active) activeList.push('lindtTourism');
  if (august1Fireworks) activeList.push('august1Fireworks');
  if (adventLights.active) activeList.push('adventLights');
  if (chlausmarkt) activeList.push('chlausmarkt');
  if (schlitteln) activeList.push('schlitteln');
  if (fcKilchbergMatch) activeList.push('fcKilchbergMatch');

  return {
    winterdienst,
    kehrichtabfuhr,
    wischmaschine,
    lindtTourism,
    august1Fireworks,
    adventLights,
    chlausmarkt,
    chlausmarktLateGlow,
    schlitteln,
    fcKilchbergMatch,
    eventOverride: override,
    activeList,
  };
}

// =============================================================================
// Analytical Route & Polyline Helpers (100% Rewind / FF / Jump Safe)
// =============================================================================

/**
 * Evaluate analytical progress along a single [0, 1] polyline leg with optional
 * deterministic dwell stops [{ frac, dwellSec }, ...].
 */
function evalLegWithDwells(legT, legPeriodSec, dwellStops) {
  const t = ((legT % legPeriodSec) + legPeriodSec) % legPeriodSec;
  if (!dwellStops || dwellStops.length === 0) {
    return { frac: t / legPeriodSec, dwelling: false, dwellProgress: 0 };
  }
  let totalDwell = 0;
  for (let i = 0; i < dwellStops.length; i++) totalDwell += dwellStops[i].dwellSec;
  const driveSec = Math.max(1, legPeriodSec - totalDwell);

  let elapsed = 0;
  let prevFrac = 0;
  for (let i = 0; i < dwellStops.length; i++) {
    const stop = dwellStops[i];
    const segFrac = Math.max(0, stop.frac - prevFrac);
    const segDrive = segFrac * driveSec;
    if (t < elapsed + segDrive) {
      const local = segDrive > 0 ? (t - elapsed) / segDrive : 0;
      return { frac: prevFrac + local * segFrac, dwelling: false, dwellProgress: 0 };
    }
    elapsed += segDrive;
    if (t < elapsed + stop.dwellSec) {
      return { frac: stop.frac, dwelling: true, dwellProgress: (t - elapsed) / Math.max(0.001, stop.dwellSec) };
    }
    elapsed += stop.dwellSec;
    prevFrac = stop.frac;
  }
  const remFrac = Math.max(0, 1 - prevFrac);
  const remDrive = Math.max(0.001, remFrac * driveSec);
  const local = Math.min(1, Math.max(0, (t - elapsed) / remDrive));
  return { frac: prevFrac + local * remFrac, dwelling: false, dwellProgress: 0 };
}

/**
 * Find the normalized fraction along a polyline closest to target (tu, tv).
 */
function findNearestFracOnPts(pts, tu, tv) {
  if (!Array.isArray(pts) || pts.length < 2) return 0.5;
  let bestIdx = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const du = pts[i][0] - tu;
    const dv = pts[i][1] - tv;
    const d2 = du * du + dv * dv;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIdx = i;
    }
  }
  return bestIdx / (pts.length - 1);
}

// =============================================================================
// Custom Isometric 3D Swiss Municipal & Tourist Vehicle Renderers
// =============================================================================

/**
 * Swiss Winterdienst Snowplow: municipal orange cab, steel angled front plow blade,
 * rear salt spreader hopper, flashing amber beacon, and pixel snow-spray plume.
 */
function draw3DSnowplow(targetCtx, cam, pos, wScale, mode, tSec) {
  const b = makeScreenIsoBasis(cam, pos.wx, pos.wy, pos.tx, pos.ty, wScale * 1.38);
  const { proj, dirShade, s } = b;
  if (s < 0.25) return;

  const isNight = mode === 'night';
  const isSunset = mode === 'sunset';
  const sideW = b.ry >= 0 ? 2.6 : -2.6;
  const sideShade = dirShade(0, sideW > 0 ? 1 : -1);
  const orange = '#e86a17';
  const orangeHi = '#f97316';
  const steel = '#cbd5e1';
  const hopper = '#64748b';

  // Soft ground shadow
  fillPoly(
    targetCtx,
    [proj(-7.8, -2.9, 0), proj(9.6, -2.9, 0), proj(9.6, 2.9, 0), proj(-7.8, 2.9, 0)],
    isNight ? 'rgba(6,10,20,0.44)' : 'rgba(15,23,42,0.28)',
  );

  // Dark undercarriage
  fillPoly(
    targetCtx,
    [proj(-7.0, sideW, 0.3), proj(6.6, sideW, 0.3), proj(6.6, sideW, 1.4), proj(-7.0, sideW, 1.4)],
    shadeHex('#1e293b', sideShade, mode),
  );

  // Rear salt spreader hopper (l: -7.0..1.4, z: 1.4..5.4)
  fillPoly(
    targetCtx,
    [proj(-7.0, sideW, 1.4), proj(1.4, sideW, 1.4), proj(1.4, sideW, 5.4), proj(-7.0, sideW, 5.4)],
    shadeHex(hopper, sideShade, mode),
  );
  // Orange municipal safety stripe on hopper
  fillPoly(
    targetCtx,
    [proj(-6.6, sideW, 2.4), proj(1.0, sideW, 2.4), proj(1.0, sideW, 3.3), proj(-6.6, sideW, 3.3)],
    shadeHex(orangeHi, sideShade, mode),
  );
  // Hopper top with salt mound
  fillPoly(
    targetCtx,
    [proj(-7.0, -2.5, 5.4), proj(1.4, -2.5, 5.4), proj(1.4, 2.5, 5.4), proj(-7.0, 2.5, 5.4)],
    shadeHex('#94a3b8', 1.04, mode),
  );
  fillPoly(
    targetCtx,
    [proj(-5.8, -1.6, 5.6), proj(0.4, -1.6, 5.6), proj(0.4, 1.6, 5.6), proj(-5.8, 1.6, 5.6)],
    shadeHex('#e2e8f0', 1.02, mode),
  );

  // Orange municipal truck cab (l: 1.6..6.8, z: 1.4..6.2)
  fillPoly(
    targetCtx,
    [proj(1.6, sideW, 1.4), proj(6.8, sideW, 1.4), proj(6.8, sideW, 6.2), proj(1.6, sideW, 6.2)],
    shadeHex(orange, sideShade, mode),
  );
  // Cab side window
  fillPoly(
    targetCtx,
    [proj(3.0, sideW, 3.6), proj(6.2, sideW, 3.6), proj(6.2, sideW, 5.5), proj(3.0, sideW, 5.5)],
    shadeHex(isNight ? '#334155' : '#1e293b', sideShade, mode),
  );
  // Cab roof
  fillPoly(
    targetCtx,
    [proj(1.6, -2.5, 6.2), proj(6.6, -2.5, 6.2), proj(6.6, 2.5, 6.2), proj(1.6, 2.5, 6.2)],
    shadeHex(orangeHi, 1.06, mode),
  );
  // Front windshield & grille
  const frontShade = dirShade(1, 0);
  fillPoly(
    targetCtx,
    [proj(6.8, -2.5, 1.4), proj(6.8, 2.5, 1.4), proj(6.8, 2.5, 6.0), proj(6.8, -2.5, 6.0)],
    shadeHex(orange, frontShade, mode),
  );
  fillPoly(
    targetCtx,
    [proj(6.85, -2.1, 3.6), proj(6.85, 2.1, 3.6), proj(6.85, 2.1, 5.4), proj(6.85, -2.1, 5.4)],
    shadeHex('#0f172a', frontShade, mode),
  );

  // Angled steel snowplow blade mounted on front (sweeps snow to right side)
  fillPoly(
    targetCtx,
    [proj(8.8, -3.5, 0.35), proj(10.0, 3.5, 0.35), proj(9.6, 3.5, 2.85), proj(8.4, -3.5, 2.85)],
    shadeHex(steel, 1.05, mode),
    shadeHex('#475569', 0.9, mode),
    Math.max(0.8, 0.55 * s),
  );
  // Orange safety top lip on plow blade
  fillPoly(
    targetCtx,
    [proj(8.4, -3.5, 2.45), proj(9.6, 3.5, 2.45), proj(9.5, 3.5, 2.95), proj(8.3, -3.5, 2.95)],
    shadeHex(orangeHi, 1.08, mode),
  );

  // Crisp pixel snow-spray plume arcing off the right edge of the plow blade
  const sprayCount = s > 0.7 ? 7 : 4;
  for (let i = 0; i < sprayCount; i++) {
    const ph = (((tSec * 2.8 + i * 0.17) % 1) + 1) % 1;
    const sl = 9.4 - ph * 3.8;
    const sw = 3.4 + ph * 3.4 + Math.sin(ph * 6.28 + i) * 0.4;
    const sz = 0.8 + Math.sin(ph * Math.PI) * 2.6;
    const sp = proj(sl, sw, sz);
    const szPx = Math.max(1.5, Math.round((1.6 - ph * 0.8) * s));
    const alpha = (1 - ph) * (isNight ? 0.55 : 0.82);
    targetCtx.fillStyle = `rgba(241, 245, 249, ${alpha.toFixed(2)})`;
    targetCtx.fillRect(Math.round(sp[0] - szPx * 0.5), Math.round(sp[1] - szPx * 0.5), szPx, szPx);
  }

  // Flashing amber roof beacon (using cached blitGlow, zero createRadialGradient)
  const beacon = proj(4.2, 0, 6.8);
  const flash = Math.sin(tSec * 12.5) > 0;
  targetCtx.fillStyle = flash ? '#fbbf24' : '#b45309';
  const br = Math.max(1.5, Math.round(1.1 * s));
  targetCtx.fillRect(Math.round(beacon[0] - br * 0.5), Math.round(beacon[1] - br * 0.5), br, br);
  if (flash) {
    blitGlow(targetCtx, beacon[0], beacon[1], Math.max(7, 8.5 * s), 'amber', isNight ? 0.65 : 0.42);
  }

  // Headlights at sunset/night
  if (isNight || isSunset) {
    const hlL = proj(6.9, -1.7, 2.3);
    const hlR = proj(6.9, 1.7, 2.3);
    targetCtx.fillStyle = '#fef08a';
    const hr = Math.max(1.5, Math.round(1.0 * s));
    targetCtx.fillRect(Math.round(hlL[0] - hr * 0.5), Math.round(hlL[1] - hr * 0.5), hr, hr);
    targetCtx.fillRect(Math.round(hlR[0] - hr * 0.5), Math.round(hlR[1] - hr * 0.5), hr, hr);
  }
}

/**
 * Swiss Kehrichtabfuhr (Municipal Garbage Truck): white cab with orange bumper,
 * white/green compactor body, rear hopper, and hazard blinkers when dwelling.
 */
function draw3DGarbageTruck(targetCtx, cam, pos, wScale, mode, tSec, dwelling) {
  const b = makeScreenIsoBasis(cam, pos.wx, pos.wy, pos.tx, pos.ty, wScale * 1.35);
  const { proj, dirShade, s } = b;
  if (s < 0.25) return;

  const isNight = mode === 'night';
  const sideW = b.ry >= 0 ? 2.55 : -2.55;
  const sideShade = dirShade(0, sideW > 0 ? 1 : -1);

  // Ground shadow
  fillPoly(
    targetCtx,
    [proj(-8.6, -2.8, 0), proj(7.4, -2.8, 0), proj(7.4, 2.8, 0), proj(-8.6, 2.8, 0)],
    isNight ? 'rgba(6,10,20,0.42)' : 'rgba(15,23,42,0.28)',
  );

  // Dark chassis
  fillPoly(
    targetCtx,
    [proj(-8.2, sideW, 0.3), proj(6.8, sideW, 0.3), proj(6.8, sideW, 1.3), proj(-8.2, sideW, 1.3)],
    shadeHex('#1f2937', sideShade, mode),
  );

  // Rear compactor tailgate (-8.2..-5.8)
  fillPoly(
    targetCtx,
    [proj(-8.2, sideW, 1.3), proj(-5.8, sideW, 1.3), proj(-5.8, sideW, 5.7), proj(-7.6, sideW, 5.7)],
    shadeHex('#475569', sideShade, mode),
  );

  // Main white compactor drum (-5.8..2.0, z: 1.3..6.2)
  fillPoly(
    targetCtx,
    [proj(-5.8, sideW, 1.3), proj(2.0, sideW, 1.3), proj(2.0, sideW, 6.2), proj(-5.8, sideW, 6.2)],
    shadeHex('#f1f5f9', sideShade, mode),
  );
  // Swiss municipal green stripe on compactor body
  fillPoly(
    targetCtx,
    [proj(-5.6, sideW, 2.6), proj(1.8, sideW, 2.6), proj(1.8, sideW, 4.1), proj(-5.6, sideW, 4.1)],
    shadeHex('#15803d', sideShade, mode),
  );
  // Compactor roof
  fillPoly(
    targetCtx,
    [proj(-7.6, -2.45, 6.2), proj(2.0, -2.45, 6.2), proj(2.0, 2.45, 6.2), proj(-7.6, 2.45, 6.2)],
    shadeHex('#e2e8f0', 1.05, mode),
  );

  // White/orange cab (2.2..6.9, z: 1.3..6.0)
  fillPoly(
    targetCtx,
    [proj(2.2, sideW, 1.3), proj(6.9, sideW, 1.3), proj(6.9, sideW, 6.0), proj(2.2, sideW, 6.0)],
    shadeHex('#f8fafc', sideShade, mode),
  );
  // Orange municipal lower band
  fillPoly(
    targetCtx,
    [proj(2.2, sideW, 1.3), proj(6.9, sideW, 1.3), proj(6.9, sideW, 2.5), proj(2.2, sideW, 2.5)],
    shadeHex('#e86a17', sideShade, mode),
  );
  // Cab window
  fillPoly(
    targetCtx,
    [proj(3.5, sideW, 3.6), proj(6.4, sideW, 3.6), proj(6.4, sideW, 5.4), proj(3.5, sideW, 5.4)],
    shadeHex('#1e293b', sideShade, mode),
  );
  // Cab roof
  fillPoly(
    targetCtx,
    [proj(2.2, -2.45, 6.0), proj(6.8, -2.45, 6.0), proj(6.8, 2.45, 6.0), proj(2.2, 2.45, 6.0)],
    shadeHex('#ffffff', 1.06, mode),
  );

  // Amber roof beacon
  const beacon = proj(4.6, 0, 6.6);
  const flash = Math.sin(tSec * 10.0) > 0;
  if (flash) {
    blitGlow(targetCtx, beacon[0], beacon[1], Math.max(6, 7.5 * s), 'amber', 0.48);
  }
  targetCtx.fillStyle = flash ? '#fbbf24' : '#b45309';
  const br = Math.max(1.4, Math.round(1.0 * s));
  targetCtx.fillRect(Math.round(beacon[0] - br * 0.5), Math.round(beacon[1] - br * 0.5), br, br);

  // Hazard blinkers when paused for bin collection
  if (dwelling && (((Math.floor(tSec * 2.6) % 2) + 2) % 2 === 0)) {
    const blL = proj(-8.2, -2.1, 2.6);
    const blR = proj(-8.2, 2.1, 2.6);
    targetCtx.fillStyle = '#f59e0b';
    const hr = Math.max(1.5, Math.round(1.1 * s));
    targetCtx.fillRect(Math.round(blL[0] - hr * 0.5), Math.round(blL[1] - hr * 0.5), hr, hr);
    targetCtx.fillRect(Math.round(blR[0] - hr * 0.5), Math.round(blR[1] - hr * 0.5), hr, hr);
  }
}

/**
 * Swiss Wischmaschine (Compact Municipal Street Sweeper): orange/white compact body,
 * visibly rotating front circular side-brushes, and subtle amber beacon.
 */
function draw3DStreetSweeper(targetCtx, cam, pos, wScale, mode, tSec) {
  const b = makeScreenIsoBasis(cam, pos.wx, pos.wy, pos.tx, pos.ty, wScale * 1.45);
  const { proj, dirShade, s } = b;
  if (s < 0.25) return;

  const isNight = mode === 'night';
  const sideW = b.ry >= 0 ? 1.85 : -1.85;
  const sideShade = dirShade(0, sideW > 0 ? 1 : -1);

  // Ground shadow
  fillPoly(
    targetCtx,
    [proj(-4.6, -2.3, 0), proj(5.4, -2.3, 0), proj(5.4, 2.3, 0), proj(-4.6, 2.3, 0)],
    isNight ? 'rgba(6,10,20,0.40)' : 'rgba(15,23,42,0.26)',
  );

  // Rotating circular front side-brushes (left & right of nose)
  const spin = tSec * 7.5;
  const brushR = Math.max(1.8, 1.35 * s);
  for (let side = -1; side <= 1; side += 2) {
    const bp = proj(4.4, side * 1.95, 0.35);
    targetCtx.fillStyle = shadeHex('#475569', 0.9, mode);
    targetCtx.beginPath();
    targetCtx.arc(bp[0], bp[1], brushR, 0, Math.PI * 2);
    targetCtx.fill();
    // Spinning bristle spokes
    targetCtx.strokeStyle = shadeHex('#e2e8f0', 1.0, mode);
    targetCtx.lineWidth = Math.max(0.8, 0.55 * s);
    for (let k = 0; k < 2; k++) {
      const ang = spin * side + k * Math.PI * 0.5;
      targetCtx.beginPath();
      targetCtx.moveTo(bp[0] - Math.cos(ang) * brushR, bp[1] - Math.sin(ang) * brushR * 0.65);
      targetCtx.lineTo(bp[0] + Math.cos(ang) * brushR, bp[1] + Math.sin(ang) * brushR * 0.65);
      targetCtx.stroke();
    }
  }

  // Rear hopper (-4.2..0.4, z: 0.7..4.0)
  fillPoly(
    targetCtx,
    [proj(-4.2, sideW, 0.7), proj(0.4, sideW, 0.7), proj(0.4, sideW, 4.0), proj(-4.2, sideW, 4.0)],
    shadeHex('#f8fafc', sideShade, mode),
  );
  fillPoly(
    targetCtx,
    [proj(-4.2, -1.8, 4.0), proj(0.4, -1.8, 4.0), proj(0.4, 1.8, 4.0), proj(-4.2, 1.8, 4.0)],
    shadeHex('#e2e8f0', 1.05, mode),
  );

  // Orange compact cab (0.5..3.9, z: 0.7..4.4)
  fillPoly(
    targetCtx,
    [proj(0.5, sideW, 0.7), proj(3.9, sideW, 0.7), proj(3.9, sideW, 4.4), proj(0.5, sideW, 4.4)],
    shadeHex('#e86a17', sideShade, mode),
  );
  // Panoramic cab glass
  fillPoly(
    targetCtx,
    [proj(1.4, sideW, 2.2), proj(3.7, sideW, 2.2), proj(3.7, sideW, 4.0), proj(1.4, sideW, 4.0)],
    shadeHex('#1e293b', sideShade, mode),
  );
  fillPoly(
    targetCtx,
    [proj(0.5, -1.8, 4.4), proj(3.8, -1.8, 4.4), proj(3.8, 1.8, 4.4), proj(0.5, 1.8, 4.4)],
    shadeHex('#f97316', 1.06, mode),
  );

  // Subtle amber roof beacon
  const beacon = proj(2.0, 0, 4.9);
  const flash = Math.sin(tSec * 9.0) > 0;
  targetCtx.fillStyle = flash ? '#fbbf24' : '#b45309';
  const br = Math.max(1.3, Math.round(0.95 * s));
  targetCtx.fillRect(Math.round(beacon[0] - br * 0.5), Math.round(beacon[1] - br * 0.5), br, br);
  if (flash) {
    blitGlow(targetCtx, beacon[0], beacon[1], Math.max(5, 6.2 * s), 'amber', 0.36);
  }
}

/**
 * Chartered Lindt Home of Chocolate Tourist Coach: cream body, Lindt gold ribbon stripe,
 * chocolate-tinted panoramic windows, and roof AC pod.
 */
function draw3DTouristCoach(targetCtx, cam, pos, wScale, mode, tSec, dwelling) {
  const b = makeScreenIsoBasis(cam, pos.wx, pos.wy, pos.tx, pos.ty, wScale);
  const { proj, dirShade, s } = b;
  if (s < 0.25) return;

  const isNight = mode === 'night';
  const isSunset = mode === 'sunset';
  const sideW = b.ry >= 0 ? 2.65 : -2.65;
  const sideShade = dirShade(0, sideW > 0 ? 1 : -1);

  // Soft ground shadow
  fillPoly(
    targetCtx,
    [proj(-11.2, -3.0, 0), proj(11.2, -3.0, 0), proj(11.2, 3.0, 0), proj(-11.2, 3.0, 0)],
    isNight ? 'rgba(6,10,20,0.44)' : 'rgba(15,23,42,0.28)',
  );

  // Main cream coach body (-10.8..10.8, z: 0.9..6.4)
  fillPoly(
    targetCtx,
    [proj(-10.8, sideW, 0.9), proj(10.8, sideW, 0.9), proj(10.8, sideW, 6.4), proj(-10.8, sideW, 6.4)],
    shadeHex('#faf5e8', sideShade, mode),
  );
  // Lindt gold ribbon stripe
  fillPoly(
    targetCtx,
    [proj(-10.6, sideW, 2.3), proj(10.6, sideW, 2.3), proj(10.6, sideW, 3.3), proj(-10.6, sideW, 3.3)],
    shadeHex('#d4a017', sideShade, mode),
  );
  // Panoramic dark chocolate-tinted windows
  fillPoly(
    targetCtx,
    [proj(-9.8, sideW, 3.6), proj(10.0, sideW, 3.6), proj(10.0, sideW, 5.7), proj(-9.8, sideW, 5.7)],
    shadeHex(isNight ? '#fde68a' : '#3b2314', isNight ? 0.85 : sideShade, mode),
  );
  // Coach roof + AC pod
  fillPoly(
    targetCtx,
    [proj(-10.6, -2.6, 6.4), proj(10.6, -2.6, 6.4), proj(10.6, 2.6, 6.4), proj(-10.6, 2.6, 6.4)],
    shadeHex('#f8fafc', 1.05, mode),
  );
  fillPoly(
    targetCtx,
    [proj(-3.2, -1.6, 6.4), proj(3.2, -1.6, 6.4), proj(3.2, 1.6, 6.4), proj(-3.2, 1.6, 6.4)],
    shadeHex('#cbd5e1', 1.02, mode),
  );

  // Subtle boarding indicator blinkers when dwelling at Lindt HoC
  if (dwelling && (((Math.floor(tSec * 2.2) % 2) + 2) % 2 === 0)) {
    const ind = proj(9.4, sideW, 1.8);
    targetCtx.fillStyle = '#f59e0b';
    const r = Math.max(1.5, Math.round(1.0 * s));
    targetCtx.fillRect(Math.round(ind[0] - r * 0.5), Math.round(ind[1] - r * 0.5), r, r);
  }
  if (isNight || isSunset) {
    const hlL = proj(10.9, -1.8, 2.1);
    const hlR = proj(10.9, 1.8, 2.1);
    targetCtx.fillStyle = '#fef08a';
    const hr = Math.max(1.5, Math.round(1.0 * s));
    targetCtx.fillRect(Math.round(hlL[0] - hr * 0.5), Math.round(hlL[1] - hr * 0.5), hr, hr);
    targetCtx.fillRect(Math.round(hlR[0] - hr * 0.5), Math.round(hlR[1] - hr * 0.5), hr, hr);
  }
}

// =============================================================================
// Plugin Factory
// =============================================================================

export function createMunicipalEventsPlugin() {
  let eventOverride = null;
  let lastActiveEvents = evalActiveEvents(null, null, null);
  let activeVehicles = [];
  let cachedInspectables = [];
  let counts = {
    snowplows: 0,
    garbageTrucks: 0,
    streetSweepers: 0,
    touristBuses: 0,
    lindtVisitors: 0,
    matchSpectators: 0,
    activeFireworks: 0,
    adventGarlands: 0,
  };

  // Cached scene geometry populated in init(ctx)
  let roadsById = new Map();
  let feedersById = new Map();
  let poisById = new Map();
  let vignettes = {};
  let lindtStopFracSB = 0.72;
  let lindtStopFracNB = 0.28;
  let lindtVisitorSlots = [];
  let adventGarlands = [];
  let adventTreePos = { u: 0.5283, v: 0.3814, d16: 33590 };
  let marketSlots = [];
  let kircheMarketSlots = [];
  // Verified 100% open (!isOcc, !road) paved forecourt plaza in front of Schulhaus Alte Landstrasse / Gemeindehaus
  let marketPos = { u: 0.5284, v: 0.3830, d16: 33560 };
  // Secondary cozy Glühwein & Maroni chalet on the open cobblestone triangle NE of Reformierte Kirche
  const KIRCHE_MARKET_POS = { u: 0.2981, v: 0.3210, d16: 34535 };
  const MARKET_STALLS = [
    { du: -0.0028, dv: -0.0024, roof: '#b91c1c', stripe: '#f8fafc', steam: true, label: 'Glühwein & Punsch' },
    { du: 0.0024, dv: -0.0024, roof: '#78350f', stripe: '#b45309', steam: true, label: 'Heissi Maroni' },
    { du: -0.0033, dv: 0.0012, roof: '#b91c1c', stripe: '#fef2f2', steam: false, label: 'Chlaus-Guetzli' },
    { du: 0.0030, dv: 0.0010, roof: '#14532d', stripe: '#eab308', steam: false, label: 'Kerzen & Kränze' },
  ];
  const MARKET_TABLES = [
    { du: -0.0014, dv: 0.0003 },
    { du: 0.0012, dv: 0.0004 },
    { du: -0.0001, dv: 0.0022 },
  ];
  // Verified 100% open (!isOcc, !road) 42m snowy meadow slope SW of Friedhof Kirchhügel
  const SLED_HILL = {
    lanes: [
      { u0: 0.2888, v0: 0.3608, u1: 0.3006, v1: 0.3758 },
      { u0: 0.2896, v0: 0.3604, u1: 0.3014, v1: 0.3754 },
    ],
    climb: { u0: 0.2986, v0: 0.3772, u1: 0.2874, v1: 0.3628 },
    kids: [
      { coat: '#dc2626', beanie: '#fef08a', scarf: '#f8fafc', pants: '#1e293b', lane: 0, period: 21.5, phase: 0.04 },
      { coat: '#2563eb', beanie: '#fb7185', scarf: '#fde047', pants: '#334155', lane: 1, period: 23.0, phase: 0.21 },
      { coat: '#16a34a', beanie: '#f8fafc', scarf: '#ef4444', pants: '#1f2937', lane: 0, period: 24.5, phase: 0.38 },
      { coat: '#f59e0b', beanie: '#38bdf8', scarf: '#ffffff', pants: '#1e293b', lane: 1, period: 22.2, phase: 0.55 },
      { coat: '#db2777', beanie: '#fef08a', scarf: '#38bdf8', pants: '#334155', lane: 0, period: 25.4, phase: 0.72 },
      { coat: '#0891b2', beanie: '#f97316', scarf: '#fef08a', pants: '#1f2937', lane: 1, period: 23.8, phase: 0.88 },
    ],
  };
  let matchSpectatorSlots = [];
  let fireworkBarges = [];
  let initialized = false;

  function setEventOverride(val) {
    eventOverride = normalizeOverride(val);
    return eventOverride;
  }

  function getEventOverride() {
    return eventOverride;
  }

  function buildStaticCaches(ctx) {
    roadsById = new Map();
    feedersById = new Map();
    poisById = new Map();
    vignettes = {};

    const animData = ctx && ctx.animData;
    if (animData) {
      if (Array.isArray(animData.roads)) {
        for (let i = 0; i < animData.roads.length; i++) {
          const r = animData.roads[i];
          if (r && r.id && Array.isArray(r.pts) && r.pts.length >= 2) {
            roadsById.set(r.id, r);
          }
        }
      }
      const net = animData.network || {};
      if (Array.isArray(net.feeders)) {
        for (let i = 0; i < net.feeders.length; i++) {
          const f = net.feeders[i];
          if (f && f.id && Array.isArray(f.pts) && f.pts.length >= 2) {
            feedersById.set(f.id, f);
          }
        }
      }
      if (Array.isArray(net.pois)) {
        for (let i = 0; i < net.pois.length; i++) {
          const p = net.pois[i];
          if (p && p.id) poisById.set(p.id, p);
        }
      }
      if (animData.ambient && animData.ambient.vignettes) {
        vignettes = animData.ambient.vignettes;
      }
    }

    // 1. Compute exact Seestrasse stop fraction nearest to poi_bus_lindt
    const busLindt = poisById.get('poi_bus_lindt');
    const lindtBusU = busLindt ? busLindt.u : 0.42116;
    const lindtBusV = busLindt ? busLindt.v : 0.65073;
    const seeSB = roadsById.get('seestrasse_sb');
    const seeNB = roadsById.get('seestrasse_nb');
    lindtStopFracSB = seeSB ? findNearestFracOnPts(seeSB.pts, lindtBusU, lindtBusV) : 0.72;
    lindtStopFracNB = seeNB ? findNearestFracOnPts(seeNB.pts, lindtBusU, lindtBusV) : 0.28;

    // 2. Precompute 14 deterministic Lindt Schokoladenplatz visitor slots strictly inside open (!isOcc) atrium plaza
    const lindtPoi = poisById.get('poi_lindt_plaza');
    const lindtVig = vignettes.lindt_hoc || {};
    const plazaU = (lindtVig.plaza && lindtVig.plaza[0]) || 0.3788;
    const plazaV = (lindtVig.plaza && lindtVig.plaza[1]) || 0.6528;
    const plazaD16 = lindtPoi && lindtPoi.d16 ? lindtPoi.d16 : 26885;
    const lindtRng = mulberry32(hashString('kilchberg_lindt_plaza_v18_5'));
    lindtVisitorSlots = [];
    for (let i = 0; i < 14; i++) {
      // Verified 100% open !isOcc forecourt box: u in [0.3774, 0.3793], v in [0.6512, 0.6552]
      const vu = 0.3774 + lindtRng() * 0.0019;
      const vv = 0.6512 + lindtRng() * 0.0040;
      lindtVisitorSlots.push({
        u: vu,
        v: vv,
        d16: Math.round(plazaD16 - (vv - plazaV) * 12294 * 5.89),
        coat: TOURIST_COATS[Math.floor(lindtRng() * TOURIST_COATS.length)],
        pants: TOURIST_PANTS[Math.floor(lindtRng() * TOURIST_PANTS.length)],
        hair: TOURIST_HAIRS[Math.floor(lindtRng() * TOURIST_HAIRS.length)],
        bag: TOURIST_BAGS[Math.floor(lindtRng() * TOURIST_BAGS.length)],
        hat: lindtRng() < 0.25 ? '#fef3c7' : null,
        phaseOffset: lindtRng() * Math.PI * 2,
        isChatting: i % 3 !== 0,
        strollRadius: i % 3 === 0 ? 0.00035 : 0.0,
        isPhotographer: i % 4 === 0,
      });
    }

    // 3. Precompute December Advent garland strands across Bahnhofstrasse, Schwelle, Gemeindehaus, Kirche
    adventGarlands = [];
    const bahnhofFeeder = feedersById.get('feeder_bahnhofstrasse');
    if (bahnhofFeeder && bahnhofFeeder.pts.length >= 6) {
      const pts = bahnhofFeeder.pts;
      for (let sIdx = 0; sIdx < 4; sIdx++) {
        const i0 = Math.floor(((sIdx + 0.15) / 4.2) * (pts.length - 1));
        const i1 = Math.min(pts.length - 1, i0 + 4);
        adventGarlands.push({
          id: `bahnhofstrasse_${sIdx}`,
          u0: pts[i0][0],
          v0: pts[i0][1],
          u1: pts[i1][0],
          v1: pts[i1][1],
          bulbs: 7,
          sagPx: 4.5,
        });
      }
    } else {
      adventGarlands.push({
        id: 'bahnhofstrasse_fallback',
        u0: 0.556,
        v0: 0.495,
        u1: 0.570,
        v1: 0.506,
        bulbs: 7,
        sagPx: 4.5,
      });
    }

    const addPlazaGarlands = (prefix, cu, cv) => {
      adventGarlands.push(
        { id: `${prefix}_a`, u0: cu - 0.0042, v0: cv - 0.0022, u1: cu + 0.0042, v1: cv + 0.0022, bulbs: 8, sagPx: 5.0 },
        { id: `${prefix}_b`, u0: cu - 0.0026, v0: cv + 0.0034, u1: cu + 0.0034, v1: cv - 0.0028, bulbs: 7, sagPx: 4.5 },
      );
    };
    const schwelle = poisById.get('poi_bus_schwelle');
    const gemeinde = poisById.get('poi_gemeindehaus');
    const kirche = poisById.get('poi_kirche');
    const sU = schwelle ? schwelle.u : 0.46609;
    const sV = schwelle ? schwelle.v : 0.40255;
    const gU = gemeinde ? gemeinde.u : 0.56415;
    const gV = gemeinde ? gemeinde.v : 0.37280;
    const kU = kirche ? kirche.u : 0.29732;
    const kV = kirche ? kirche.v : 0.32408;

    addPlazaGarlands('schwelle', sU, sV);
    addPlazaGarlands('gemeindehaus', gU, gV);
    addPlazaGarlands('kirche', kU, kV);

    marketPos = { u: 0.5284, v: 0.3830, d16: 33560 };
    adventTreePos = { u: 0.5283, v: 0.3814, d16: 33610 };
    // 16 Chlausmarkt visitors mingling around Stehtische & timber chalets on open Alte Landstrasse plaza
    const mRng = mulberry32(hashString('kilchberg_chlausmarkt_v18_5'));
    marketSlots = [];
    for (let i = 0; i < 16; i++) {
      const anchor = i < 9
        ? MARKET_TABLES[i % MARKET_TABLES.length]
        : MARKET_STALLS[(i - 9) % MARKET_STALLS.length];
      const isTable = i < 9;
      const ang = (i * 2.15) + (mRng() - 0.5) * 0.6;
      const rU = isTable ? (0.00045 + mRng() * 0.00045) : (0.00035 + mRng() * 0.00055);
      const rV = isTable ? (0.00032 + mRng() * 0.00032) : (0.00045 + mRng() * 0.00045);
      const su = Math.max(0.5253, Math.min(0.5313, marketPos.u + anchor.du + Math.cos(ang) * rU));
      const sv = Math.max(0.3812, Math.min(0.3858, marketPos.v + anchor.dv + (isTable ? 0 : 0.0009) + Math.sin(ang) * rV));
      marketSlots.push({
        u: su,
        v: sv,
        d16: Math.round(marketPos.d16 - (sv - marketPos.v) * 12294 * 5.89),
        coat: TOURIST_COATS[Math.floor(mRng() * TOURIST_COATS.length)],
        pants: TOURIST_PANTS[Math.floor(mRng() * TOURIST_PANTS.length)],
        hair: TOURIST_HAIRS[Math.floor(mRng() * TOURIST_HAIRS.length)],
        hat: mRng() < 0.55 ? (i % 2 === 0 ? '#991b1b' : '#fef08a') : null,
        scarf: mRng() < 0.65 ? (i % 3 === 0 ? '#dc2626' : '#fde68a') : null,
        phaseOffset: mRng() * Math.PI * 2,
        isChatting: isTable || i % 2 === 0,
        strollRadius: (!isTable && i % 3 === 0) ? 0.00030 : 0.0,
        facing: Math.cos(ang) >= 0 ? -1 : 1,
      });
    }
    kircheMarketSlots = [
      { u: 0.2978, v: 0.3218, d16: 34515, coat: '#b91c1c', pants: '#1e293b', hair: '#3a3430', hat: '#fef08a', scarf: '#f8fafc', phaseOffset: 0.4, facing: 1 },
      { u: 0.2983, v: 0.3222, d16: 34505, coat: '#1d4ed8', pants: '#334155', hair: '#5c4028', hat: null, scarf: '#fde047', phaseOffset: 1.7, facing: -1 },
      { u: 0.2987, v: 0.3219, d16: 34512, coat: '#15803d', pants: '#1f2937', hair: '#2d241c', hat: '#991b1b', scarf: '#f8fafc', phaseOffset: 3.1, facing: -1 },
      { u: 0.2984, v: 0.3224, d16: 34498, coat: '#b45309', pants: '#3f3f46', hair: '#8a6842', hat: '#f8fafc', scarf: '#dc2626', phaseOffset: 4.5, facing: 1 },
    ];

    // 4. Precompute FC Kilchberg weekend matchday touchline spectator slots (outside playing field & non-overlapping sports.js)
    const fanRng = mulberry32(hashString('kilchberg_fc_matchday_v15'));
    matchSpectatorSlots = [];
    // North/west touchline (lv = -1.16, 10 cheering fans)
    for (let i = 0; i < 10; i++) {
      const lu = -0.82 + (i / 9) * 1.64 + (fanRng() - 0.5) * 0.05;
      matchSpectatorSlots.push({
        lu,
        lv: -1.16 - (i % 2) * 0.06,
        coat: FAN_COATS[Math.floor(fanRng() * FAN_COATS.length)],
        pants: TOURIST_PANTS[Math.floor(fanRng() * TOURIST_PANTS.length)],
        hair: TOURIST_HAIRS[Math.floor(fanRng() * TOURIST_HAIRS.length)],
        hat: fanRng() < 0.3 ? '#1d4ed8' : null,
        cheerSeed: fanRng() * 100,
      });
    }
    // South/east outer row (lv = 1.24, avoiding sports.js fans at lv = 1.12)
    const southLUs = [-0.66, -0.22, 0.14, 0.58];
    for (let i = 0; i < southLUs.length; i++) {
      matchSpectatorSlots.push({
        lu: southLUs[i],
        lv: 1.24,
        coat: FAN_COATS[Math.floor(fanRng() * FAN_COATS.length)],
        pants: TOURIST_PANTS[Math.floor(fanRng() * TOURIST_PANTS.length)],
        hair: TOURIST_HAIRS[Math.floor(fanRng() * TOURIST_HAIRS.length)],
        hat: fanRng() < 0.3 ? '#f8fafc' : null,
        cheerSeed: fanRng() * 100,
      });
    }

    // 5. Precompute Bendlikon Bay firework barge positions (verified against depthMgr.isWaterUV when ready)
    const depthMgr = ctx && ctx.depthMgr;
    const canCheckWater = !!(depthMgr && typeof depthMgr.isWaterMaskReady === 'function' && depthMgr.isWaterMaskReady() && typeof depthMgr.isWaterUV === 'function');
    fireworkBarges = [];
    const periods = [4.6, 5.3, 6.1, 5.7, 4.9, 6.5];
    for (let i = 0; i < BAY_BARGE_CANDIDATES.length; i++) {
      const [cu, cv] = BAY_BARGE_CANDIDATES[i];
      let bu = cu;
      let bv = cv;
      if (canCheckWater && !depthMgr.isWaterUV(bu, bv)) {
        // Nudge toward open lake center if candidate hits shore
        bu = Math.min(0.75, bu + 0.03);
        bv = Math.min(0.71, bv + 0.03);
      }
      fireworkBarges.push({
        id: `fw_${i}`,
        u: bu,
        v: bv,
        periodSec: periods[i % periods.length],
        phaseSec: (i * 1.13) % periods[i % periods.length],
        palette: FIREWORK_PALETTES[i % FIREWORK_PALETTES.length],
      });
    }

    initialized = true;
  }

  function publishTelemetry(ctx) {
    if (!ctx || !ctx.shared) return;
    ctx.shared.municipalEventsTelemetry = {
      activeEvents: lastActiveEvents,
      eventOverride,
      setEventOverride,
      getEventOverride,
      vehicles: activeVehicles.map((v) => ({
        id: v.id,
        kind: v.kind,
        roadId: v.roadId,
        u: v.u,
        v: v.v,
        d16: v.d16,
        dwelling: v.dwelling,
        label: v.label,
      })),
      counts: { ...counts },
    };
  }

  function computeVehicles(secOfDay, worldW, worldH, activeEvents) {
    const out = [];

    const addPatrolPair = (id, kind, label, roadOutId, roadBackId, halfPeriodSec, phaseSec, dwellOut, dwellBack) => {
      const rOut = roadsById.get(roadOutId) || feedersById.get(roadOutId);
      const rBack = roadsById.get(roadBackId) || feedersById.get(roadBackId) || rOut;
      if (!rOut || !Array.isArray(rOut.pts) || rOut.pts.length < 2) return;

      const fullPeriod = halfPeriodSec * 2;
      const cycleT = (((secOfDay + phaseSec) % fullPeriod) + fullPeriod) % fullPeriod;
      const isReturn = cycleT >= halfPeriodSec;
      const road = isReturn ? rBack : rOut;
      const legT = isReturn ? cycleT - halfPeriodSec : cycleT;
      const ev = evalLegWithDwells(legT, halfPeriodSec, isReturn ? dwellBack : dwellOut);
      const pos = samplePathAt(road.pts, ev.frac, worldW, worldH, 3);
      if (!pos) return;
      out.push({
        id,
        kind,
        label,
        roadId: road.id,
        pts: road.pts,
        roadLenM: Math.max(40, road.length_m || 200),
        frac: ev.frac,
        wx: pos.wx,
        wy: pos.wy,
        u: pos.wx / worldW,
        v: pos.wy / worldH,
        tx: pos.tx,
        ty: pos.ty,
        d16: pos.d16 || 0,
        dwelling: ev.dwelling,
      });
    };

    // 1. Winterdienst snowplows (3 patrols covering Seestrasse, Dorfstrasse, Alte Landstrasse)
    if (activeEvents.winterdienst) {
      addPatrolPair('winterdienst_1', 'snowplow', 'Winterdienst Kilchberg · Seestrasse', 'seestrasse_sb', 'seestrasse_nb', 270, 0, null, null);
      addPatrolPair('winterdienst_2', 'snowplow', 'Winterdienst Kilchberg · Dorfstrasse', 'dorfstrasse_viaduct_up', 'dorfstrasse_viaduct_dn', 300, 95, null, null);
      addPatrolPair('winterdienst_3', 'snowplow', 'Winterdienst Kilchberg · Alte Landstrasse', 'alte_landstrasse_eb', 'alte_landstrasse_wb', 290, 190, null, null);
    }

    // 2. Kehrichtabfuhr garbage trucks (Tue/Fri 07:00–10:30, with deterministic collection dwells)
    if (activeEvents.kehrichtabfuhr) {
      const villageStops = [
        { frac: 0.14, dwellSec: 14 },
        { frac: 0.28, dwellSec: 14 },
        { frac: 0.44, dwellSec: 14 },
        { frac: 0.60, dwellSec: 14 },
        { frac: 0.76, dwellSec: 14 },
        { frac: 0.90, dwellSec: 14 },
      ];
      addPatrolPair('kehricht_1', 'garbage_truck', 'Kehrichtabfuhr Kilchberg · Dorf', 'alte_landstrasse_eb', 'alte_landstrasse_wb', 360, 40, villageStops, villageStops);

      // Second garbage truck cycling through residential feeders
      const feederIds = ['feeder_schoorenstrasse', 'feeder_weinbergstrasse', 'feeder_bahnhofstrasse', 'feeder_stockenstrasse']
        .filter((fid) => feedersById.has(fid));
      if (feederIds.length > 0) {
        const legSec = 240;
        const totalCycle = legSec * feederIds.length;
        const tCyc = (((secOfDay + 120) % totalCycle) + totalCycle) % totalCycle;
        const fIdx = Math.floor(tCyc / legSec) % feederIds.length;
        const localT = tCyc - fIdx * legSec;
        const feeder = feedersById.get(feederIds[fIdx]);
        const fStops = [
          { frac: 0.25, dwellSec: 14 },
          { frac: 0.55, dwellSec: 14 },
          { frac: 0.82, dwellSec: 14 },
        ];
        const ev = evalLegWithDwells(localT, legSec, fStops);
        const pos = samplePathAt(feeder.pts, ev.frac, worldW, worldH, 3);
        if (pos) {
          out.push({
            id: 'kehricht_2',
            kind: 'garbage_truck',
            label: `Kehrichtabfuhr · ${formatRoadName(feeder.id)}`,
            roadId: feeder.id,
            pts: feeder.pts,
            roadLenM: Math.max(40, feeder.length_m || 120),
            frac: ev.frac,
            wx: pos.wx,
            wy: pos.wy,
            u: pos.wx / worldW,
            v: pos.wy / worldH,
            tx: pos.tx,
            ty: pos.ty,
            d16: pos.d16 || 0,
            dwelling: ev.dwelling,
          });
        }
      }
    }

    // 3. Wischmaschine street sweepers (Mon/Thu 07:30–10:00)
    if (activeEvents.wischmaschine) {
      addPatrolPair('wisch_1', 'street_sweeper', 'Wischmaschine · Seestrasse', 'seestrasse_sb', 'seestrasse_nb', 360, 30, null, null);
      addPatrolPair('wisch_2', 'street_sweeper', 'Wischmaschine · Dorfstrasse', 'dorfstrasse_viaduct_up', 'dorfstrasse_viaduct_dn', 380, 175, null, null);
    }

    // 4. Lindt Home of Chocolate tourist coaches (1 weekday, 2 weekend)
    if (activeEvents.lindtTourism && activeEvents.lindtTourism.active) {
      const stopSB = [{ frac: lindtStopFracSB, dwellSec: 42 }];
      const stopNB = [{ frac: lindtStopFracNB, dwellSec: 42 }];
      addPatrolPair('lindt_coach_1', 'tourist_bus', 'Lindt Home of Chocolate · Tourist Coach', 'seestrasse_sb', 'seestrasse_nb', 320, 15, stopSB, stopNB);
      if (activeEvents.lindtTourism.busCount >= 2) {
        addPatrolPair('lindt_coach_2', 'tourist_bus', 'Lindt Home of Chocolate · Weekend Charter', 'seestrasse_nb', 'seestrasse_sb', 320, 180, stopNB, stopSB);
      }
    }

    return out;
  }

  return {
    id: 'municipal_events',
    name: 'Swiss Municipal Vehicles & Special Events',
    category: 'events',
    layers: ['water_fx', 'ground_y', 'landmark', 'air', 'overlay'],
    priority: 35,
    enabledByDefault: true,

    setEventOverride,
    getEventOverride,

    init(ctx) {
      buildStaticCaches(ctx);
      const clockSnap = (ctx && (ctx.clock || ctx.clockSnap)) || null;
      const weatherSnap = (ctx && (ctx.weather || ctx.weatherSnap || (ctx.shared && ctx.shared.weather))) || null;
      lastActiveEvents = evalActiveEvents(clockSnap, weatherSnap, eventOverride);
      activeVehicles = [];
      counts = {
        snowplows: 0,
        garbageTrucks: 0,
        streetSweepers: 0,
        touristBuses: 0,
        lindtVisitors: 0,
        matchSpectators: 0,
        activeFireworks: 0,
        adventGarlands: 0,
      };
      publishTelemetry(ctx);
    },

    update(_dt, ctx) {
      if (!ctx) return;
      if (!initialized) buildStaticCaches(ctx);

      const clockSnap = ctx.clock || ctx.clockSnap || null;
      const weatherSnap = ctx.weather || ctx.weatherSnap || (ctx.shared && ctx.shared.weather) || null;
      lastActiveEvents = evalActiveEvents(clockSnap, weatherSnap, eventOverride);

      const secOfDay = extractSecOfDay(clockSnap);
      const worldW = Number.isFinite(ctx.worldW) && ctx.worldW > 0 ? ctx.worldW : 27971;
      const worldH = Number.isFinite(ctx.worldH) && ctx.worldH > 0 ? ctx.worldH : 12294;

      activeVehicles = computeVehicles(secOfDay, worldW, worldH, lastActiveEvents);

      // Ensure municipal vehicles (snowplows, garbage trucks, street sweepers, Lindt tourist coaches)
      // never overlap trafficSim vehicles, and expose them to trafficSim's spatial grid so cars/buses yield.
      const trafficSim = ctx.shared && ctx.shared.trafficSim;
      const sGrid = trafficSim && typeof trafficSim.getSpatialGrid === 'function' ? trafficSim.getSpatialGrid() : null;
      const qBuf = [];
      const extVehs = [];
      const vehLenForKind = (k) => (k === 'tourist_bus' ? 12.2 : (k === 'garbage_truck' ? 8.6 : (k === 'snowplow' ? 8.2 : 5.4)));
      const vehKindForSim = (k) => (k === 'tourist_bus' ? 'bus' : (k === 'street_sweeper' ? 'van' : 'truck'));

      for (let i = 0; i < activeVehicles.length; i++) {
        const mv = activeVehicles[i];
        const lenM = vehLenForKind(mv.kind);
        const simKind = vehKindForSim(mv.kind);
        const computeMeters = (p) => {
          const u = p.wx / worldW;
          const v = p.wy / worldH;
          const m0 = uvToMeters(u, v);
          const m1 = uvToMeters(u + p.tx / worldW, v + p.ty / worldH);
          let txM = m1.xM - m0.xM;
          let tyM = m1.yM - m0.yM;
          const mag = Math.hypot(txM, tyM) || 1;
          txM /= mag;
          tyM /= mag;
          return { xM: m0.xM, yM: m0.yM, txM, tyM };
        };
        let mp = computeMeters(mv);
        if (sGrid && mv.pts && mv.pts.length >= 2) {
          const checkHit = (xM, yM, txM, tyM) => {
            sGrid.queryRadius(xM, yM, 0.5 * lenM + 12.0, 'veh', qBuf);
            for (let q = 0; q < qBuf.length; q++) {
              const other = qBuf[q].data;
              if (!other || other.id === `municipal:${mv.id}` || other.isMotorway) continue;
              const dx = other.xM - xM;
              const dy = other.yM - yM;
              const fwd = Math.abs(dx * txM + dy * tyM);
              const lat = Math.abs(-dx * tyM + dy * txM);
              const halfL = 0.5 * (lenM + (other.lengthM || 4.8)) + 1.2;
              if (fwd < halfL && lat < 2.15) return true;
            }
            return false;
          };
          if (checkHit(mp.xM, mp.yM, mp.txM, mp.tyM)) {
            const stepFrac = 5.5 / Math.max(40, mv.roadLenM || 200);
            for (let tries = 1; tries <= 8; tries++) {
              const candFrac = Math.max(0.01, Math.min(0.99, (mv.frac || 0.5) - tries * stepFrac));
              const candPos = samplePathAt(mv.pts, candFrac, worldW, worldH, 3);
              if (!candPos) continue;
              const cmp = computeMeters(candPos);
              if (!checkHit(cmp.xM, cmp.yM, cmp.txM, cmp.tyM)) {
                mv.frac = candFrac;
                mv.wx = candPos.wx;
                mv.wy = candPos.wy;
                mv.u = candPos.wx / worldW;
                mv.v = candPos.wy / worldH;
                mv.tx = candPos.tx;
                mv.ty = candPos.ty;
                mv.d16 = candPos.d16 || 0;
                mv.dwelling = true;
                mp = cmp;
                break;
              }
            }
          }
        }
        extVehs.push({
          id: `municipal:${mv.id}`,
          kind: simKind,
          roadId: mv.roadId,
          roadKind: mv.roadId && mv.roadId.startsWith('seestrasse') ? 'seestrasse' : 'village',
          priority: 2,
          isMotorway: false,
          isFeeder: false,
          lengthM: lenM,
          v: mv.dwelling ? 0 : 7.0,
          xM: mp.xM,
          yM: mp.yM,
          txM: mp.txM,
          tyM: mp.tyM,
        });
      }
      if (ctx.shared) {
        ctx.shared.municipalExternalVehicles = extVehs;
      }

      let snowplows = 0;
      let garbageTrucks = 0;
      let streetSweepers = 0;
      let touristBuses = 0;
      for (let i = 0; i < activeVehicles.length; i++) {
        const k = activeVehicles[i].kind;
        if (k === 'snowplow') snowplows++;
        else if (k === 'garbage_truck') garbageTrucks++;
        else if (k === 'street_sweeper') streetSweepers++;
        else if (k === 'tourist_bus') touristBuses++;
      }

      counts = {
        snowplows,
        garbageTrucks,
        streetSweepers,
        touristBuses,
        lindtVisitors: lastActiveEvents.lindtTourism.active ? lastActiveEvents.lindtTourism.plazaCrowdCount : 0,
        matchSpectators: lastActiveEvents.fcKilchbergMatch ? matchSpectatorSlots.length : 0,
        activeFireworks: lastActiveEvents.august1Fireworks ? fireworkBarges.length : 0,
        adventGarlands: lastActiveEvents.adventLights.active ? adventGarlands.length : 0,
      };

      publishTelemetry(ctx);
    },

    getDrawables(cam, ctx) {
      if (!ctx || typeof ctx.toX !== 'function' || typeof ctx.toY !== 'function') return [];
      if (!initialized) buildStaticCaches(ctx);

      const drawables = [];
      const inspectables = [];
      const worldW = Number.isFinite(ctx.worldW) && ctx.worldW > 0 ? ctx.worldW : 27971;
      const worldH = Number.isFinite(ctx.worldH) && ctx.worldH > 0 ? ctx.worldH : 12294;
      const wScale = Number.isFinite(ctx.wScale) && ctx.wScale > 0 ? ctx.wScale : 2.2727;
      const tSec = Number.isFinite(ctx.tSec) ? ctx.tSec : 0;
      const s = Number.isFinite(ctx.s) && ctx.s > 0 ? ctx.s : 1;
      const mode = typeof ctx.mode === 'string' ? ctx.mode : 'day';
      const isNight = Boolean(ctx.isNight);
      const { depthMgr, wind } = ctx;
      const camW = cam && Number.isFinite(cam.width) ? cam.width : 4096;
      const camH = cam && Number.isFinite(cam.height) ? cam.height : 4096;
      const ev = lastActiveEvents;

      // Early-out if nothing is active
      if (!ev || ev.activeList.length === 0) {
        cachedInspectables = [];
        return drawables;
      }

      const useDetail = s >= 0.35;
      const vehicleBounds = { ex: 13 * wScale, eyUp: 11 * wScale, eyDn: 5 * wScale };
      const walkerBounds = { ex: 4.5 * wScale, eyUp: 9.5 * wScale, eyDn: 3.5 * wScale };
      const stallBounds = { ex: 13.0 * wScale, eyUp: 21.0 * wScale, eyDn: 4.0 * wScale };
      const sledBounds = { ex: 8.5 * wScale, eyUp: 10.5 * wScale, eyDn: 4.5 * wScale };

      // ---------------------------------------------------------------------
      // A. MUNICIPAL & LINDT TOURIST VEHICLES (ground_y)
      // ---------------------------------------------------------------------
      for (let i = 0; i < activeVehicles.length; i++) {
        const v = activeVehicles[i];
        const sx = ctx.toX(v.u);
        const sy = ctx.toY(v.v);
        if (typeof ctx.inView === 'function' && !ctx.inView(sx, sy, 64)) continue;

        inspectables.push({
          kind: 'municipal_vehicle',
          id: `municipal:${v.id}`,
          wx: v.wx,
          wy: v.wy,
          radiusCss: 14,
          title: v.label,
          sub: v.dwelling ? 'Currently stopped / servicing' : `On ${formatRoadName(v.roadId)}`,
          specs: [
            ['Type', v.kind.replace('_', ' ')],
            ['Route', formatRoadName(v.roadId)],
            ['Status', v.dwelling ? 'Dwelling' : 'Active Patrol'],
          ],
        });

        if (!useDetail) {
          // Lightweight Fit-zoom LOD pixel rect (no offscreen depth readback)
          const lodCol = v.kind === 'snowplow'
            ? '#f97316'
            : v.kind === 'garbage_truck'
              ? '#15803d'
              : v.kind === 'street_sweeper'
                ? '#ea580c'
                : '#d4a017';
          const sz = v.kind === 'tourist_bus' ? 5 : 4;
          drawables.push({
            layer: 'ground_y',
            sortY: v.wy,
            depthMasked: false,
            draw(targetCtx) {
              const px = ctx.toX(v.u);
              const py = ctx.toY(v.v);
              targetCtx.fillStyle = shadeHex(lodCol, 1.0, mode);
              targetCtx.fillRect(Math.round(px - sz * 0.5), Math.round(py - sz * 0.5), sz, sz);
            },
          });
          continue;
        }

        const extraVertPx = v.kind === 'tourist_bus' ? 6.2 : (v.kind === 'street_sweeper' ? 3.5 : 5.5);
        const inRailUnderpass = worldW > 0 && worldH > 0
          && (v.wx / worldW) >= 0.4035 && (v.wx / worldW) <= 0.4130
          && (v.wy / worldH) >= 0.5805 && (v.wy / worldH) <= 0.5920;
        const useMask = !!(depthMgr && v.d16) && !inRailUnderpass;
        drawables.push({
          layer: 'ground_y',
          sortY: v.wy,
          depthMasked: useMask,
          wx: v.wx,
          wy: v.wy,
          bounds: vehicleBounds,
          d16: v.d16 || 0,
          extraVertPx,
          draw(targetCtx, drawCam) {
            const activeCam = drawCam || cam;
            if (!activeCam) return;
            if (v.kind === 'snowplow') {
              draw3DSnowplow(targetCtx, activeCam, v, wScale, mode, tSec);
            } else if (v.kind === 'garbage_truck') {
              draw3DGarbageTruck(targetCtx, activeCam, v, wScale, mode, tSec, v.dwelling);
            } else if (v.kind === 'street_sweeper') {
              draw3DStreetSweeper(targetCtx, activeCam, v, wScale, mode, tSec);
            } else {
              draw3DTouristCoach(targetCtx, activeCam, v, wScale, mode, tSec, v.dwelling);
            }
          },
        });
      }

      // ---------------------------------------------------------------------
      // B. LINDT HOME OF CHOCOLATE PLAZA VISITOR CLUSTERS (ground_y)
      // ---------------------------------------------------------------------
      if (ev.lindtTourism.active && ev.lindtTourism.plazaCrowdCount > 0 && lindtVisitorSlots.length > 0) {
        const first = lindtVisitorSlots[0];
        if (typeof ctx.boxInView !== 'function' || ctx.boxInView(first.u - 0.012, first.v - 0.012, first.u + 0.012, first.v + 0.012)) {
          const nVis = Math.min(ev.lindtTourism.plazaCrowdCount, lindtVisitorSlots.length);
          for (let i = 0; i < nVis; i++) {
            const sl = lindtVisitorSlots[i];
            const driftU = sl.strollRadius > 0 ? Math.cos(tSec * 0.35 + sl.phaseOffset) * sl.strollRadius : 0;
            const driftV = sl.strollRadius > 0 ? Math.sin(tSec * 0.35 + sl.phaseOffset) * sl.strollRadius : 0;
            const vu = sl.u + driftU;
            const vv = sl.v + driftV;
            const wx = vu * worldW;
            const wy = vv * worldH;

            if (!useDetail) {
              drawables.push({
                layer: 'ground_y',
                sortY: wy,
                depthMasked: false,
                draw(targetCtx) {
                  targetCtx.fillStyle = shadeHex(sl.coat, 1.0, mode);
                  targetCtx.fillRect(Math.round(ctx.toX(vu) - 1), Math.round(ctx.toY(vv) - 2), 2, 3);
                },
              });
              continue;
            }

            const useMask = !!(depthMgr && sl.d16);
            const guardedLindtD16 = (depthMgr && typeof depthMgr.guardGroundWalkerD16 === 'function')
              ? depthMgr.guardGroundWalkerD16(vu, vv, sl.d16 || 0, false)
              : (sl.d16 || 0);
            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: useMask,
              wx,
              wy,
              bounds: walkerBounds,
              d16: guardedLindtD16,
              extraVertPx: 2.0,
              draw(targetCtx) {
                const px = ctx.toX(vu);
                const py = ctx.toY(vv);
                drawMiniPersonV2(targetCtx, px, py, s * 0.88, {
                  coatCol: shadeHex(sl.coat, 1.0, mode),
                  pantsCol: sl.pants,
                  hairCol: sl.hair,
                  bagCol: sl.bag,
                  hatCol: sl.hat,
                  isNight,
                  phase: sl.strollRadius > 0 ? (tSec * 2.4 + sl.phaseOffset) : 0,
                  isChatting: sl.isChatting,
                  canvasW: camW,
                  canvasH: camH,
                });
                // Occasional tourist camera-flash pixel sparkle in front of the Lindt atrium
                if (sl.isPhotographer) {
                  const flashCycle = ((tSec + sl.phaseOffset * 1.9) % 7.5 + 7.5) % 7.5;
                  if (flashCycle < 0.14) {
                    const fAlpha = 1 - flashCycle / 0.14;
                    const fx = Math.round(px + 2.0 * s);
                    const fy = Math.round(py - 4.4 * s);
                    const fSz = Math.max(2, Math.round(2.2 * s));
                    targetCtx.save();
                    targetCtx.globalAlpha = 0.92 * fAlpha;
                    targetCtx.fillStyle = '#ffffff';
                    targetCtx.fillRect(fx - 1, fy - 1, fSz + 1, fSz + 1);
                    blitGlow(targetCtx, fx, fy, Math.max(5, 8 * s), 'gold', 0.45 * fAlpha);
                    targetCtx.restore();
                  }
                }
              },
            });
          }
        }
      }

      // ---------------------------------------------------------------------
      // C. WEEKEND FC KILCHBERG FOOTBALL MATCH DAY (ground_y + landmark)
      // ---------------------------------------------------------------------
      if (ev.fcKilchbergMatch) {
        const spVig = vignettes.sportplatz_hochweid || {
          center: [0.31344, 0.22808],
          half_l: [0.01366, -0.00941],
          half_w: [0.00507, 0.00951],
        };
        const fCU = spVig.center[0];
        const fCV = spVig.center[1];
        if (typeof ctx.boxInView !== 'function' || ctx.boxInView(fCU - 0.024, fCV - 0.024, fCU + 0.024, fCV + 0.024)) {
          const fLenU = spVig.half_l[0];
          const fLenV = spVig.half_l[1];
          const fLatU = spVig.half_w[0];
          const fLatV = spVig.half_w[1];
          const fieldUV = (lu, lv) => ({
            u: fCU + lu * fLenU + lv * fLatU,
            v: fCV + lu * fLenV + lv * fLatV,
          });

          // Corner flags, sideline banners & pitch scoreboard on landmark layer
          const windPhase = (wind && typeof wind.wavePhase === 'number' && Number.isFinite(wind.wavePhase)) ? wind.wavePhase : tSec * 2.5;
          drawables.push({
            layer: 'landmark',
            sortY: fCV * worldH,
            draw(targetCtx) {
              // 4 fluttering corner flags
              const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
              const poleH = Math.max(4, 5.2 * s);
              for (let ci = 0; ci < corners.length; ci++) {
                const cp = fieldUV(corners[ci][0], corners[ci][1]);
                const fx = ctx.toX(cp.u);
                const fy = ctx.toY(cp.v);
                const flutter = Math.sin(windPhase * 2.2 + ci * 1.4) * Math.max(1.2, 1.5 * s);
                targetCtx.fillStyle = '#f8fafc';
                targetCtx.fillRect(Math.round(fx), Math.round(fy - poleH), Math.max(1, Math.round(0.6 * s)), Math.round(poleH));
                targetCtx.fillStyle = ci % 2 === 0 ? '#2563eb' : '#ef4444';
                targetCtx.beginPath();
                targetCtx.moveTo(fx + 0.5, fy - poleH);
                targetCtx.lineTo(fx + Math.max(3, 3.6 * s), fy - poleH + 1.0 * s + flutter * 0.4);
                targetCtx.lineTo(fx + 0.5, fy - poleH + Math.max(2, 2.3 * s));
                targetCtx.closePath();
                targetCtx.fill();
              }

              // Sideline FC Kilchberg blue/white banners along lv = -1.07
              const bStart = fieldUV(-0.72, -1.07);
              const bEnd = fieldUV(0.72, -1.07);
              const segs = 8;
              for (let bi = 0; bi < segs; bi++) {
                const f0 = bi / segs;
                const f1 = (bi + 1) / segs;
                const x0 = ctx.toX(bStart.u + (bEnd.u - bStart.u) * f0);
                const y0 = ctx.toY(bStart.v + (bEnd.v - bStart.v) * f0);
                const x1 = ctx.toX(bStart.u + (bEnd.u - bStart.u) * f1);
                const y1 = ctx.toY(bStart.v + (bEnd.v - bStart.v) * f1);
                targetCtx.strokeStyle = bi % 2 === 0 ? shadeHex('#1d4ed8', 1.0, mode) : shadeHex('#f8fafc', 1.0, mode);
                targetCtx.lineWidth = Math.max(1.5, 1.8 * s);
                targetCtx.beginPath();
                targetCtx.moveTo(x0, y0);
                targetCtx.lineTo(x1, y1);
                targetCtx.stroke();
              }

              // Compact pitch scoreboard at (0.0, -1.28)
              if (s >= 0.45) {
                const sb = fieldUV(0.0, -1.28);
                const sx = Math.round(ctx.toX(sb.u));
                const sy = Math.round(ctx.toY(sb.v));
                const bw = Math.max(10, Math.round(11 * s));
                const bh = Math.max(5, Math.round(5.5 * s));
                targetCtx.fillStyle = '#0f172a';
                targetCtx.fillRect(sx - Math.round(bw * 0.5), sy - bh - Math.round(2 * s), bw, bh);
                targetCtx.strokeStyle = '#94a3b8';
                targetCtx.lineWidth = 1;
                targetCtx.strokeRect(sx - Math.round(bw * 0.5), sy - bh - Math.round(2 * s), bw, bh);
                // Crisp LED score dots (FCK 2 - 1)
                targetCtx.fillStyle = '#38bdf8';
                targetCtx.fillRect(sx - Math.round(bw * 0.30), sy - Math.round(bh * 0.65) - Math.round(2 * s), Math.max(2, Math.round(1.6 * s)), Math.max(2, Math.round(1.6 * s)));
                targetCtx.fillStyle = '#f8fafc';
                targetCtx.fillRect(sx - 1, sy - Math.round(bh * 0.55) - Math.round(2 * s), 2, 1);
                targetCtx.fillStyle = '#fbbf24';
                targetCtx.fillRect(sx + Math.round(bw * 0.18), sy - Math.round(bh * 0.65) - Math.round(2 * s), Math.max(2, Math.round(1.6 * s)), Math.max(2, Math.round(1.6 * s)));
              }
            },
          });

          // Touchline spectators on ground_y
          for (let fi = 0; fi < matchSpectatorSlots.length; fi++) {
            const fan = matchSpectatorSlots[fi];
            const fp = fieldUV(fan.lu, fan.lv);
            const wx = fp.u * worldW;
            const wy = fp.v * worldH;

            if (!useDetail) {
              drawables.push({
                layer: 'ground_y',
                sortY: wy,
                depthMasked: false,
                draw(targetCtx) {
                  targetCtx.fillStyle = shadeHex(fan.coat, 1.0, mode);
                  targetCtx.fillRect(Math.round(ctx.toX(fp.u) - 1), Math.round(ctx.toY(fp.v) - 2), 2, 3);
                },
              });
              continue;
            }

            const d16F = (depthMgr && typeof depthMgr.evalWalkerD16 === 'function')
              ? depthMgr.evalWalkerD16(wx, wy, 488.0, worldW, worldH, false)
              : 0;
            const cheering = Math.sin(tSec * 1.4 + fan.cheerSeed) > 0.55;
            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: !!(depthMgr && d16F),
              wx,
              wy,
              bounds: walkerBounds,
              d16: d16F,
              extraVertPx: 2.0,
              draw(targetCtx) {
                drawMiniPersonV2(targetCtx, ctx.toX(fp.u), ctx.toY(fp.v), s * 0.85, {
                  coatCol: shadeHex(fan.coat, 1.0, mode),
                  pantsCol: fan.pants,
                  hairCol: fan.hair,
                  hatCol: fan.hat,
                  isNight,
                  phase: 0,
                  isWaving: cheering,
                  isChatting: !cheering,
                  canvasW: camW,
                  canvasH: camH,
                });
              },
            });
          }
        }
      }

      // ---------------------------------------------------------------------
      // D. 1. AUGUST SWISS NATIONAL DAY FIREWORKS OVER BENDLIKON BAY (water_fx + air)
      // ---------------------------------------------------------------------
      if (ev.august1Fireworks && fireworkBarges.length > 0) {
        if (typeof ctx.boxInView !== 'function' || ctx.boxInView(0.58, 0.50, 0.78, 0.75)) {
          // Pre-evaluate active shell states once per frame for both water reflection and air burst
          const shells = [];
          for (let bi = 0; bi < fireworkBarges.length; bi++) {
            const b = fireworkBarges[bi];
            const cycleIdx = Math.floor((tSec + b.phaseSec) / b.periodSec);
            const prog = (((tSec + b.phaseSec) % b.periodSec) + b.periodSec) % b.periodSec / b.periodSec;
            const jHash = hashCoords(bi + 11, cycleIdx + 37, 0x801);
            const jitterU = (((jHash & 0xff) / 255) - 0.5) * 0.012;
            const jitterV = ((((jHash >>> 8) & 0xff) / 255) - 0.5) * 0.010;
            const peakLiftPx = (48 + (((jHash >>> 16) & 0xff) / 255) * 44) * s;
            shells.push({
              u: b.u + jitterU,
              v: b.v + jitterV,
              prog,
              peakLiftPx,
              palette: b.palette,
              seed: jHash,
            });
          }

          // Lake Zürich water_fx shimmering reflections
          drawables.push({
            layer: 'water_fx',
            sortY: 0,
            draw(targetCtx) {
              for (let si = 0; si < shells.length; si++) {
                const sh = shells[si];
                if (sh.prog < 0.28) continue;
                const burstP = (sh.prog - 0.28) / 0.72;
                const fade = Math.max(0, 1 - burstP * 1.12);
                if (fade <= 0.02) continue;
                const rx = ctx.toX(sh.u);
                const ry = ctx.toY(sh.v) + 4 * s;
                const rad = (14 + burstP * 26) * s;
                blitGlow(targetCtx, rx, ry, rad * 1.3, sh.palette.glow, 0.34 * fade, rad * 0.35);
                // Crisp horizontal shimmer ripples
                const barCount = s >= 0.45 ? 5 : 3;
                targetCtx.fillStyle = sh.palette.primary;
                targetCtx.globalAlpha = 0.55 * fade;
                for (let k = 0; k < barCount; k++) {
                  const dy = k * Math.max(2, 2.8 * s);
                  const bw = Math.max(4, (14 - k * 2.2) * s * (0.7 + 0.3 * Math.sin(tSec * 8 + k + si)));
                  const ox = Math.sin(tSec * 5.5 + k * 2.1 + si) * 2.5 * s;
                  targetCtx.fillRect(Math.round(rx + ox - bw * 0.5), Math.round(ry + dy), Math.round(bw), Math.max(1, Math.round(1.1 * s)));
                }
                targetCtx.globalAlpha = 1;
              }
            },
          });

          // Air layer: rising mortar trails + crisp pixel-art starburst shells
          drawables.push({
            layer: 'air',
            sortY: 0,
            draw(targetCtx) {
              for (let si = 0; si < shells.length; si++) {
                const sh = shells[si];
                const bx = ctx.toX(sh.u);
                const by = ctx.toY(sh.v);
                if (sh.prog < 0.28) {
                  // Rising golden mortar rocket
                  const rp = sh.prog / 0.28;
                  const eased = 1 - (1 - rp) * (1 - rp);
                  const ry = by - eased * sh.peakLiftPx;
                  const sz = Math.max(2, Math.round(1.8 * s));
                  targetCtx.fillStyle = '#fef08a';
                  targetCtx.fillRect(Math.round(bx - sz * 0.5), Math.round(ry - sz * 0.5), sz, sz);
                  // Trail sparks
                  targetCtx.fillStyle = 'rgba(251, 191, 36, 0.55)';
                  for (let tr = 1; tr <= 3; tr++) {
                    targetCtx.fillRect(Math.round(bx - 0.5), Math.round(ry + tr * Math.max(2, 2.4 * s)), Math.max(1, sz - 1), Math.max(1, sz - 1));
                  }
                } else {
                  // Pixel-art starburst explosion
                  const burstP = (sh.prog - 0.28) / 0.72;
                  const fade = Math.max(0, 1 - burstP * 1.08);
                  if (fade <= 0.02) continue;
                  const cx = bx;
                  const cy = by - sh.peakLiftPx;
                  const expand = 1 - Math.pow(1 - Math.min(1, burstP * 1.3), 2);
                  const maxR = (18 + ((sh.seed % 14))) * s;
                  const gravity = burstP * burstP * 14 * s;

                  // Soft sky flash halo (cached blitGlow)
                  blitGlow(targetCtx, cx, cy, Math.max(12, maxR * 1.35), sh.palette.glow, 0.45 * fade);

                  // Radial pixel sparks
                  const rays = s >= 0.45 ? 16 : 10;
                  const pSz = Math.max(1.5, Math.round(1.9 * s));
                  targetCtx.globalAlpha = fade;
                  for (let r = 0; r < rays; r++) {
                    const ang = (r / rays) * Math.PI * 2 + (sh.seed & 7) * 0.1;
                    const dist = expand * maxR * (r % 2 === 0 ? 1.0 : 0.66);
                    const px = cx + Math.cos(ang) * dist;
                    const py = cy + Math.sin(ang) * dist * 0.88 + gravity;
                    targetCtx.fillStyle = burstP < 0.22
                      ? sh.palette.core
                      : (r % 2 === 0 ? sh.palette.primary : sh.palette.secondary);
                    targetCtx.fillRect(Math.round(px - pSz * 0.5), Math.round(py - pSz * 0.5), pSz, pSz);
                  }
                  targetCtx.globalAlpha = 1;
                }
              }
            },
          });
        }
      }

      // ---------------------------------------------------------------------
      // E0. CHLAUSMARKT: 4 timber market chalets, lit Christmas fir, Lichterketten,
      //     Stehtische, Maroni/Glühwein steam & mingling crowd on open !isOcc plaza
      //     + cozy Kirchplatz chalet NE of Reformierte Kirche
      // ---------------------------------------------------------------------
      if (ev.chlausmarkt && marketSlots.length > 0) {
        const mu = marketPos.u;
        const mv = marketPos.v;
        const glowMul = isNight ? 1.0 : (mode === 'sunset' ? 0.82 : 0.48);

        const drawChalet = (targetCtx, su, sv, roofCol, stripeCol, hasSteam, seedIdx) => {
          const cx = ctx.toX(su);
          const cy = ctx.toY(sv);
          const w = Math.max(10, 16.5 * s);
          const h = Math.max(6.5, 10.0 * s);
          // Ground shadow
          targetCtx.fillStyle = isNight ? 'rgba(8,12,24,0.42)' : 'rgba(24,28,38,0.24)';
          targetCtx.fillRect(Math.round(cx - w * 0.54), Math.round(cy - 1), Math.round(w * 1.08), Math.max(2, Math.round(2.4 * s)));
          // Timber booth body
          targetCtx.fillStyle = shadeHex('#6b3e1b', 1.0, mode);
          targetCtx.fillRect(Math.round(cx - w * 0.5), Math.round(cy - h), Math.round(w), Math.round(h));
          // Warm golden lit service window
          targetCtx.fillStyle = isNight ? '#fde047' : '#fef08a';
          const winW = Math.round(w * 0.76);
          const winH = Math.max(2, Math.round(h * 0.44));
          targetCtx.fillRect(Math.round(cx - winW * 0.5), Math.round(cy - h * 0.88), winW, winH);
          // Wooden serving counter & tiny Glühwein mugs
          targetCtx.fillStyle = shadeHex('#b45309', 1.05, mode);
          targetCtx.fillRect(Math.round(cx - w * 0.54), Math.round(cy - h * 0.44), Math.round(w * 1.08), Math.max(2, Math.round(h * 0.16)));
          const mugSz = Math.max(1, Math.round(1.4 * s));
          targetCtx.fillStyle = '#dc2626';
          targetCtx.fillRect(Math.round(cx - w * 0.24), Math.round(cy - h * 0.54), mugSz, mugSz);
          targetCtx.fillStyle = '#f8fafc';
          targetCtx.fillRect(Math.round(cx + w * 0.14), Math.round(cy - h * 0.54), mugSz, mugSz);
          // Pitched chalet roof + Swiss red/white or timber stripes
          const rHalf = w * 0.64;
          const rTop = cy - h * 1.72;
          fillPoly(targetCtx, [[cx - rHalf, cy - h * 0.96], [cx + rHalf, cy - h * 0.96], [cx, rTop]], shadeHex(roofCol, 1.0, mode));
          if (stripeCol) {
            fillPoly(targetCtx, [[cx - rHalf * 0.42, cy - h * 0.96], [cx + rHalf * 0.42, cy - h * 0.96], [cx, rTop]], shadeHex(stripeCol, 0.98, mode));
            fillPoly(targetCtx, [[cx - rHalf * 0.14, cy - h * 0.96], [cx + rHalf * 0.14, cy - h * 0.96], [cx, rTop]], shadeHex(roofCol, 1.0, mode));
          }
          // Eave micro-garland bulbs
          const bSz = Math.max(1, Math.round(1.3 * s));
          targetCtx.fillStyle = '#fef08a';
          for (let bi = -2; bi <= 2; bi++) {
            targetCtx.fillRect(Math.round(cx + bi * w * 0.21 - bSz * 0.5), Math.round(cy - h * 0.98), bSz, bSz);
          }
          // Rising Maroni / Glühwein steam wisps
          if (hasSteam && !ev.chlausmarktLateGlow) {
            targetCtx.save();
            for (let wi = 0; wi < 3; wi++) {
              const p = ((tSec * 0.55 + seedIdx * 0.37 + wi * 0.33) % 1 + 1) % 1;
              const wxOff = Math.sin(tSec * 1.8 + wi * 2.1 + seedIdx) * 2.2 * s;
              const wyOff = (3.0 + p * 8.5) * s;
              targetCtx.globalAlpha = (1 - p) * 0.52;
              targetCtx.fillStyle = '#f8fafc';
              const wSz = Math.max(1, Math.round((1.3 + p * 1.1) * s));
              targetCtx.fillRect(Math.round(cx + w * 0.18 + wxOff), Math.round(cy - h * 0.55 - wyOff), wSz, wSz);
            }
            targetCtx.restore();
          }
          blitGlow(targetCtx, cx, cy - h * 0.65, Math.max(11, 16 * s), 'warm', 0.58 * glowMul);
        };

        const drawStehtisch = (targetCtx, tu, tv) => {
          const cx = ctx.toX(tu);
          const cy = ctx.toY(tv);
          const r = Math.max(2.2, 3.3 * s);
          const legH = Math.max(2.5, 4.0 * s);
          targetCtx.fillStyle = shadeHex('#451a03', 1.0, mode);
          targetCtx.fillRect(Math.round(cx - 0.8 * s), Math.round(cy - legH), Math.max(1, Math.round(1.6 * s)), Math.round(legH));
          targetCtx.fillStyle = shadeHex('#b45309', 1.08, mode);
          targetCtx.beginPath();
          targetCtx.ellipse(cx, cy - legH, r, r * 0.58, 0, 0, Math.PI * 2);
          targetCtx.fill();
          const mSz = Math.max(1, Math.round(1.2 * s));
          targetCtx.fillStyle = '#fef08a';
          targetCtx.fillRect(Math.round(cx - r * 0.45), Math.round(cy - legH - mSz), mSz, mSz);
          targetCtx.fillStyle = '#ef4444';
          targetCtx.fillRect(Math.round(cx + r * 0.2), Math.round(cy - legH - mSz), mSz, mSz);
        };

        // Main Alte Landstrasse / Gemeindehaus Forecourt Chlausmarkt
        if (typeof ctx.boxInView !== 'function' || ctx.boxInView(mu - 0.010, mv - 0.010, mu + 0.010, mv + 0.010)) {
          inspectables.push({
            kind: 'municipal_event',
            id: 'event:chlausmarkt_kilchberg',
            wx: mu * worldW,
            wy: mv * worldH,
            radiusCss: 22,
            title: 'Kilchberg Chlausmarkt · Adventsmarkt',
            sub: ev.chlausmarktLateGlow ? 'Evening Stall Lights (until 21:00)' : 'Glühwein, Heissi Maroni & Chlaus-Guetzli',
            specs: [
              ['Location', 'Alte Landstrasse / Schulhaus Forecourt'],
              ['Hours', 'Advent Weekends 14:00–20:00 (Lights to 21:00)'],
              ['Stalls', '4 Swiss Timber Chalets & 3 Stehtische'],
            ],
          });

          // 4 timber chalets
          for (let si = 0; si < MARKET_STALLS.length; si++) {
            const st = MARKET_STALLS[si];
            const su = mu + st.du;
            const sv = mv + st.dv;
            const swy = sv * worldH;
            const sd16 = Math.round(marketPos.d16 - (sv - mv) * 12294 * 5.89);
            drawables.push({
              layer: 'ground_y',
              sortY: swy,
              depthMasked: !!depthMgr,
              wx: su * worldW,
              wy: swy,
              bounds: stallBounds,
              d16: sd16,
              extraVertPx: 6.0,
              draw(targetCtx) {
                drawChalet(targetCtx, su, sv, st.roof, st.stripe, st.steam, si);
              },
            });
          }

          // Central Chlausmarkt Christmas Fir (always visible during Chlausmarkt even in daytime!)
          {
            const fu = adventTreePos.u;
            const fv = adventTreePos.v;
            const fwy = fv * worldH;
            drawables.push({
              layer: 'ground_y',
              sortY: fwy,
              depthMasked: !!depthMgr,
              wx: fu * worldW,
              wy: fwy,
              bounds: stallBounds,
              d16: adventTreePos.d16,
              extraVertPx: 7.5,
              draw(targetCtx) {
                const cx = ctx.toX(fu);
                const cy = ctx.toY(fv);
                const h = Math.max(11, 17.5 * s);
                const w = Math.max(7, 10.5 * s);
                targetCtx.fillStyle = shadeHex('#5c3a21', 0.9, mode);
                targetCtx.fillRect(Math.round(cx - w * 0.14), Math.round(cy - h * 0.18), Math.max(2, Math.round(w * 0.28)), Math.max(2, Math.round(h * 0.22)));
                for (let tier = 0; tier < 3; tier++) {
                  const tw = w * (1.0 - tier * 0.23);
                  const yBot = cy - h * (0.16 + tier * 0.26);
                  const yTop = yBot - h * 0.36;
                  fillPoly(targetCtx, [[cx - tw * 0.5, yBot], [cx + tw * 0.5, yBot], [cx, yTop]], shadeHex(tier === 2 ? '#15803d' : '#14532d', 1.0, mode));
                }
                const orn = [[-0.24, 0.28, '#fbbf24'], [0.22, 0.32, '#ef4444'], [-0.15, 0.52, '#fde047'], [0.17, 0.56, '#fbbf24'], [-0.08, 0.72, '#ef4444'], [0.09, 0.74, '#fef08a']];
                const oSz = Math.max(1.5, Math.round(1.6 * s));
                for (let oi = 0; oi < orn.length; oi++) {
                  const twk = 0.72 + 0.28 * Math.sin(tSec * 3.4 + oi * 1.7);
                  targetCtx.globalAlpha = twk;
                  targetCtx.fillStyle = orn[oi][2];
                  targetCtx.fillRect(Math.round(cx + orn[oi][0] * w - oSz * 0.5), Math.round(cy - orn[oi][1] * h - oSz * 0.5), oSz, oSz);
                }
                targetCtx.globalAlpha = 1;
                const starSz = Math.max(2, Math.round(2.2 * s));
                targetCtx.fillStyle = '#fef08a';
                targetCtx.fillRect(Math.round(cx - starSz * 0.5), Math.round(cy - h * 1.05 - starSz * 0.5), starSz, starSz);
                blitGlow(targetCtx, cx, cy - h * 0.58, Math.max(12, 18 * s), 'gold', 0.52 * glowMul);
              },
            });
          }

          // 3 wooden Stehtische high tables
          for (let ti = 0; ti < MARKET_TABLES.length; ti++) {
            const tb = MARKET_TABLES[ti];
            const tu = mu + tb.du;
            const tv = mv + tb.dv;
            const twy = tv * worldH;
            drawables.push({
              layer: 'ground_y',
              sortY: twy,
              depthMasked: !!depthMgr,
              wx: tu * worldW,
              wy: twy,
              bounds: walkerBounds,
              d16: Math.round(marketPos.d16 - (tv - mv) * 12294 * 5.89),
              extraVertPx: 2.0,
              draw(targetCtx) {
                drawStehtisch(targetCtx, tu, tv);
              },
            });
          }

          // Overhead golden Lichterketten string lights radiating from the fir tree to all 4 chalets
          drawables.push({
            layer: 'overlay',
            sortY: 0,
            draw(targetCtx) {
              const fx = ctx.toX(adventTreePos.u);
              const fy = ctx.toY(adventTreePos.v) - Math.max(10, 16 * s);
              const bSz = Math.max(1.5, Math.round(1.6 * s));
              for (let si = 0; si < MARKET_STALLS.length; si++) {
                const st = MARKET_STALLS[si];
                const sx1 = ctx.toX(mu + st.du);
                const sy1 = ctx.toY(mv + st.dv) - Math.max(8, 13 * s);
                targetCtx.strokeStyle = 'rgba(51, 65, 85, 0.45)';
                targetCtx.lineWidth = Math.max(0.7, 0.55 * s);
                targetCtx.beginPath();
                targetCtx.moveTo(fx, fy);
                targetCtx.quadraticCurveTo((fx + sx1) * 0.5, (fy + sy1) * 0.5 + 3.2 * s, sx1, sy1);
                targetCtx.stroke();
                for (let bi = 1; bi <= 5; bi++) {
                  const t = bi / 6;
                  const inv = 1 - t;
                  const bx = inv * inv * fx + 2 * inv * t * ((fx + sx1) * 0.5) + t * t * sx1;
                  const by = inv * inv * fy + 2 * inv * t * ((fy + sy1) * 0.5 + 3.2 * s) + t * t * sy1;
                  const twk = 0.78 + 0.22 * Math.sin(tSec * 3.1 + si * 1.4 + bi);
                  blitGlow(targetCtx, bx, by, Math.max(4, 5.5 * s), 'gold', 0.34 * glowMul * twk);
                  targetCtx.fillStyle = bi % 2 === 0 ? '#fef08a' : '#fde68a';
                  targetCtx.fillRect(Math.round(bx - bSz * 0.5), Math.round(by - bSz * 0.5), bSz, bSz);
                }
              }
            },
          });

          // 16 mingling Chlausmarkt visitors (4 lingering late strollers 20:00–21:00)
          const nShow = ev.chlausmarktLateGlow ? 4 : marketSlots.length;
          for (let i = 0; i < nShow; i++) {
            const sl = marketSlots[i];
            const driftU = sl.strollRadius > 0 ? Math.cos(tSec * 0.32 + sl.phaseOffset) * sl.strollRadius : 0;
            const driftV = sl.strollRadius > 0 ? Math.sin(tSec * 0.32 + sl.phaseOffset) * sl.strollRadius * 0.6 : 0;
            const vu = sl.u + driftU;
            const vv = sl.v + driftV;
            const wy = vv * worldH;
            const guardedD16 = (depthMgr && typeof depthMgr.guardGroundWalkerD16 === 'function')
              ? depthMgr.guardGroundWalkerD16(vu, vv, sl.d16 || 0, false)
              : (sl.d16 || 0);
            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: !!depthMgr,
              wx: vu * worldW,
              wy,
              bounds: walkerBounds,
              d16: guardedD16,
              extraVertPx: 2.0,
              draw(targetCtx) {
                drawMiniPersonV2(targetCtx, ctx.toX(vu), ctx.toY(vv), s * 0.90, {
                  coatCol: shadeHex(sl.coat, 1.0, mode),
                  pantsCol: sl.pants,
                  hairCol: sl.hair,
                  hatCol: sl.hat,
                  scarfCol: sl.scarf,
                  facing: sl.facing,
                  isNight,
                  phase: sl.strollRadius > 0 ? (tSec * 2.4 + sl.phaseOffset) : (tSec * 1.6 + sl.phaseOffset),
                  isChatting: sl.isChatting,
                  canvasW: camW,
                  canvasH: camH,
                });
              },
            });
          }
        }

        // Secondary cozy Kirchplatz Maroni & Glühwein stand on open cobblestone triangle NE of Reformierte Kirche
        const ku = KIRCHE_MARKET_POS.u;
        const kv = KIRCHE_MARKET_POS.v;
        if (typeof ctx.boxInView !== 'function' || ctx.boxInView(ku - 0.006, kv - 0.006, ku + 0.006, kv + 0.006)) {
          drawables.push({
            layer: 'ground_y',
            sortY: kv * worldH,
            depthMasked: !!depthMgr,
            wx: ku * worldW,
            wy: kv * worldH,
            bounds: stallBounds,
            d16: KIRCHE_MARKET_POS.d16,
            extraVertPx: 5.5,
            draw(targetCtx) {
              drawChalet(targetCtx, ku, kv, '#b91c1c', '#f8fafc', true, 7);
            },
          });
          const ktu = ku + 0.0004;
          const ktv = kv + 0.0010;
          drawables.push({
            layer: 'ground_y',
            sortY: ktv * worldH,
            depthMasked: !!depthMgr,
            wx: ktu * worldW,
            wy: ktv * worldH,
            bounds: walkerBounds,
            d16: KIRCHE_MARKET_POS.d16 - 20,
            extraVertPx: 2.0,
            draw(targetCtx) {
              drawStehtisch(targetCtx, ktu, ktv);
            },
          });
          const kCount = ev.chlausmarktLateGlow ? 2 : kircheMarketSlots.length;
          for (let ki = 0; ki < kCount; ki++) {
            const ks = kircheMarketSlots[ki];
            const kwy = ks.v * worldH;
            const kd16 = (depthMgr && typeof depthMgr.guardGroundWalkerD16 === 'function')
              ? depthMgr.guardGroundWalkerD16(ks.u, ks.v, ks.d16, false)
              : ks.d16;
            drawables.push({
              layer: 'ground_y',
              sortY: kwy,
              depthMasked: !!depthMgr,
              wx: ks.u * worldW,
              wy: kwy,
              bounds: walkerBounds,
              d16: kd16,
              extraVertPx: 2.0,
              draw(targetCtx) {
                drawMiniPersonV2(targetCtx, ctx.toX(ks.u), ctx.toY(ks.v), s * 0.88, {
                  coatCol: shadeHex(ks.coat, 1.0, mode),
                  pantsCol: ks.pants,
                  hairCol: ks.hair,
                  hatCol: ks.hat,
                  scarfCol: ks.scarf,
                  facing: ks.facing,
                  isNight,
                  phase: tSec * 1.6 + ks.phaseOffset,
                  isChatting: true,
                  canvasW: camW,
                  canvasH: camH,
                });
              },
            });
          }
        }
      }

      // ---------------------------------------------------------------------
      // E1. KIRCHHÜGEL SCHLITTELN: Active downhill Davoser sledding run on open
      //     snowy meadow SW of Friedhof (daytime 09:00–17:00 in snow)
      // ---------------------------------------------------------------------
      if (ev.schlitteln) {
        const l0 = SLED_HILL.lanes[0];
        const l1 = SLED_HILL.lanes[1];
        const cl = SLED_HILL.climb;
        if (typeof ctx.boxInView !== 'function' || ctx.boxInView(0.285, 0.358, 0.304, 0.380)) {
          const midU = (l0.u0 + l0.u1) * 0.5;
          const midV = (l0.v0 + l0.v1) * 0.5;
          inspectables.push({
            kind: 'municipal_event',
            id: 'event:kirchhuegel_schlitteln',
            wx: midU * worldW,
            wy: midV * worldH,
            radiusCss: 24,
            title: 'Kirchhügel Schlittelhang · Sledding Run',
            sub: '6 Kilchberg kids on wooden Davoser Schlitten',
            specs: [
              ['Meadow', 'Kirchhügel Slope (SW of Friedhof)'],
              ['Hours', 'Snowy Days 09:00–17:00'],
              ['Sleds', 'Traditional Wooden Davoser Schlitten'],
            ],
          });

          // Subtle twin compacted snow-runner grooves down the meadow
          drawables.push({
            layer: 'ground_y',
            sortY: l0.v0 * worldH - 2,
            depthMasked: false,
            draw(targetCtx) {
              targetCtx.save();
              targetCtx.strokeStyle = isNight ? 'rgba(148, 163, 184, 0.30)' : 'rgba(148, 163, 184, 0.42)';
              targetCtx.lineWidth = Math.max(1, 1.1 * s);
              for (let li = 0; li < SLED_HILL.lanes.length; li++) {
                const ln = SLED_HILL.lanes[li];
                const x0 = ctx.toX(ln.u0);
                const y0 = ctx.toY(ln.v0);
                const x1 = ctx.toX(ln.u1);
                const y1 = ctx.toY(ln.v1);
                for (const off of [-1.2 * s, 1.2 * s]) {
                  targetCtx.beginPath();
                  targetCtx.moveTo(x0 + off, y0);
                  targetCtx.lineTo(x1 + off, y1);
                  targetCtx.stroke();
                }
              }
              targetCtx.restore();
            },
          });

          // 6 sledding kids: fast downhill seated glide + uphill return walk pulling sled on cord
          for (let ki = 0; ki < SLED_HILL.kids.length; ki++) {
            const kd = SLED_HILL.kids[ki];
            const ln = SLED_HILL.lanes[kd.lane];
            const rawP = (((tSec / kd.period) + kd.phase) % 1 + 1) % 1;
            let ku;
            let kv;
            let state = 'ride';
            let spray = 0;
            if (rawP < 0.06) {
              // Mounting sled at hilltop
              ku = ln.u0;
              kv = ln.v0;
              state = 'mount';
            } else if (rawP < 0.38) {
              // Fast accelerating downhill glide + smooth run-out brake at bottom
              const t = (rawP - 0.06) / 0.32;
              const ease = t < 0.78
                ? Math.pow(t / 0.78, 1.55) * 0.86
                : 0.86 + (1 - Math.pow(1 - (t - 0.78) / 0.22, 2)) * 0.14;
              ku = ln.u0 + (ln.u1 - ln.u0) * ease;
              kv = ln.v0 + (ln.v1 - ln.v0) * ease;
              state = 'ride';
              spray = t > 0.12 && t < 0.90 ? 1 : 0;
            } else if (rawP < 0.45) {
              // Cheering at bottom of meadow
              ku = ln.u1;
              kv = ln.v1;
              state = 'cheer';
            } else {
              // Trudging back up the side climb path pulling the wooden sled on a cord
              const t = (rawP - 0.45) / 0.55;
              ku = cl.u0 + (cl.u1 - cl.u0) * t + (kd.lane ? 0.0004 : -0.0003);
              kv = cl.v0 + (cl.v1 - cl.v0) * t;
              state = 'climb';
            }

            const kwx = ku * worldW;
            const kwy = kv * worldH;
            let kd16 = Math.round(33520 - (kv - 0.3608) * 12294 * 5.89);
            if (depthMgr && typeof depthMgr.guardGroundWalkerD16 === 'function') {
              kd16 = depthMgr.guardGroundWalkerD16(ku, kv, kd16, false);
            }

            drawables.push({
              layer: 'ground_y',
              sortY: kwy,
              depthMasked: !!depthMgr,
              wx: kwx,
              wy: kwy,
              bounds: sledBounds,
              d16: kd16,
              extraVertPx: 2.0,
              draw(targetCtx) {
                const px = ctx.toX(ku);
                const py = ctx.toY(kv);
                const pxS = Math.max(0.85, s);
                if (state === 'ride' || state === 'mount') {
                  // Downhill tangent (+SE: right & down on screen)
                  const dx = ctx.toX(ln.u1) - ctx.toX(ln.u0);
                  const dy = ctx.toY(ln.v1) - ctx.toY(ln.v0);
                  const dLen = Math.hypot(dx, dy) || 1;
                  const ux = dx / dLen;
                  const uy = dy / dLen;
                  // Shadow under Davoser Schlitten
                  targetCtx.fillStyle = 'rgba(15, 23, 42, 0.24)';
                  targetCtx.beginPath();
                  targetCtx.ellipse(px, py + 0.6 * pxS, 3.8 * pxS, 1.5 * pxS, 0, 0, Math.PI * 2);
                  targetCtx.fill();
                  // Steel runners & wooden Davoser slatted deck
                  targetCtx.strokeStyle = '#475569';
                  targetCtx.lineWidth = Math.max(0.9, 0.85 * pxS);
                  targetCtx.beginPath();
                  targetCtx.moveTo(px - ux * 3.4 * pxS, py - uy * 3.4 * pxS + 0.8 * pxS);
                  targetCtx.lineTo(px + ux * 3.6 * pxS, py + uy * 3.6 * pxS + 0.6 * pxS);
                  targetCtx.lineTo(px + ux * 4.3 * pxS, py + uy * 4.3 * pxS - 0.9 * pxS);
                  targetCtx.stroke();
                  targetCtx.fillStyle = shadeHex('#b45309', 1.05, mode);
                  targetCtx.fillRect(Math.round(px - 3.0 * pxS), Math.round(py - 1.4 * pxS), Math.max(3, Math.round(6.2 * pxS)), Math.max(2, Math.round(1.7 * pxS)));
                  // Seated child: outstretched legs, bright jacket torso, streaming scarf & pom-pom beanie
                  targetCtx.fillStyle = kd.pants;
                  targetCtx.fillRect(Math.round(px + 0.5 * pxS), Math.round(py - 2.3 * pxS), Math.max(2, Math.round(2.8 * pxS)), Math.max(1, Math.round(1.3 * pxS)));
                  targetCtx.fillStyle = shadeHex(kd.coat, 1.0, mode);
                  targetCtx.fillRect(Math.round(px - 1.8 * pxS), Math.round(py - 4.8 * pxS), Math.max(2, Math.round(2.8 * pxS)), Math.max(2, Math.round(2.8 * pxS)));
                  // Streaming scarf behind
                  const flutter = Math.sin(tSec * 14 + ki * 2.1) * 0.7 * pxS;
                  targetCtx.fillStyle = kd.scarf;
                  targetCtx.fillRect(Math.round(px - 3.8 * pxS), Math.round(py - 4.5 * pxS + flutter), Math.max(2, Math.round(2.2 * pxS)), Math.max(1, Math.round(1.1 * pxS)));
                  // Head + beanie + pom-pom
                  targetCtx.fillStyle = '#fed7aa';
                  targetCtx.fillRect(Math.round(px - 1.3 * pxS), Math.round(py - 6.4 * pxS), Math.max(2, Math.round(2.0 * pxS)), Math.max(2, Math.round(1.7 * pxS)));
                  targetCtx.fillStyle = kd.beanie;
                  targetCtx.fillRect(Math.round(px - 1.5 * pxS), Math.round(py - 7.3 * pxS), Math.max(2, Math.round(2.3 * pxS)), Math.max(1, Math.round(1.2 * pxS)));
                  targetCtx.fillStyle = '#ffffff';
                  targetCtx.fillRect(Math.round(px - 0.8 * pxS), Math.round(py - 8.0 * pxS), Math.max(1, Math.round(1.1 * pxS)), Math.max(1, Math.round(1.0 * pxS)));
                  // Crisp snow-powder spray kicking up behind runners
                  if (spray) {
                    targetCtx.fillStyle = '#ffffff';
                    const spSz = Math.max(1, Math.round(1.3 * pxS));
                    for (let sp = 0; sp < 3; sp++) {
                      const ph = ((tSec * 7 + sp * 0.33 + ki) % 1);
                      targetCtx.globalAlpha = (1 - ph) * 0.85;
                      targetCtx.fillRect(
                        Math.round(px - (3.8 + ph * 3.5) * pxS),
                        Math.round(py - (0.8 + ph * 2.4 + (sp - 1) * 0.7) * pxS),
                        spSz,
                        spSz,
                      );
                    }
                    targetCtx.globalAlpha = 1;
                  }
                } else if (state === 'cheer') {
                  drawMiniPersonV2(targetCtx, px, py, s * 0.82, {
                    coatCol: shadeHex(kd.coat, 1.0, mode),
                    pantsCol: kd.pants,
                    hatCol: kd.beanie,
                    scarfCol: kd.scarf,
                    facing: -1,
                    isWaving: true,
                    isNight,
                    phase: tSec * 4.2 + ki,
                    canvasW: camW,
                    canvasH: camH,
                  });
                  // Parked sled beside cheering kid
                  targetCtx.fillStyle = shadeHex('#b45309', 1.05, mode);
                  targetCtx.fillRect(Math.round(px + 2.4 * pxS), Math.round(py - 1.1 * pxS), Math.max(3, Math.round(4.6 * pxS)), Math.max(1, Math.round(1.4 * pxS)));
                } else {
                  // Climbing uphill (-NW) pulling wooden Davoser Schlitten behind (+SE)
                  const slX = px + 3.6 * pxS;
                  const slY = py + 2.3 * pxS;
                  targetCtx.strokeStyle = 'rgba(51, 65, 85, 0.7)';
                  targetCtx.lineWidth = Math.max(0.7, 0.6 * pxS);
                  targetCtx.beginPath();
                  targetCtx.moveTo(px + 0.6 * pxS, py - 2.4 * pxS);
                  targetCtx.lineTo(slX - 1.4 * pxS, slY - 0.8 * pxS);
                  targetCtx.stroke();
                  targetCtx.fillStyle = shadeHex('#b45309', 1.05, mode);
                  targetCtx.fillRect(Math.round(slX - 2.4 * pxS), Math.round(slY - 1.3 * pxS), Math.max(3, Math.round(4.8 * pxS)), Math.max(1, Math.round(1.4 * pxS)));
                  targetCtx.fillStyle = '#475569';
                  targetCtx.fillRect(Math.round(slX - 2.4 * pxS), Math.round(slY - 0.1 * pxS), Math.max(3, Math.round(4.8 * pxS)), Math.max(1, Math.round(0.6 * pxS)));
                  drawMiniPersonV2(targetCtx, px, py, s * 0.82, {
                    coatCol: shadeHex(kd.coat, 1.0, mode),
                    pantsCol: kd.pants,
                    hatCol: kd.beanie,
                    scarfCol: kd.scarf,
                    facing: -1,
                    isNight,
                    phase: tSec * 6.8 + ki * 1.7,
                    canvasW: camW,
                    canvasH: camH,
                  });
                }
              },
            });
          }
        }
      }

      // ---------------------------------------------------------------------
      // E. DECEMBER ADVENT / CHRISTMAS LIGHTS & VILLAGE TREE (ground_y + overlay)
      // ---------------------------------------------------------------------
      if (ev.adventLights.active && ev.adventLights.intensity > 0) {
        const intensity = ev.adventLights.intensity;

        // Decorated Christmas tree on open plaza (skip duplicate when Chlausmarkt fir is already drawn)
        const tx = ctx.toX(adventTreePos.u);
        const ty = ctx.toY(adventTreePos.v);
        if (!ev.chlausmarkt && (typeof ctx.inView !== 'function' || ctx.inView(tx, ty, 64))) {
          const treeWx = adventTreePos.u * worldW;
          const treeWy = adventTreePos.v * worldH;
          drawables.push({
            layer: 'ground_y',
            sortY: treeWy,
            depthMasked: false,
            draw(targetCtx) {
              const cx = ctx.toX(adventTreePos.u);
              const cy = ctx.toY(adventTreePos.v);
              const h = Math.max(8, 13 * s);
              const w = Math.max(5, 7.5 * s);
              // Trunk
              targetCtx.fillStyle = shadeHex('#5c3a21', 0.9, mode);
              targetCtx.fillRect(Math.round(cx - w * 0.14), Math.round(cy - h * 0.18), Math.max(2, Math.round(w * 0.28)), Math.max(2, Math.round(h * 0.22)));
              // 3 spruce foliage tiers
              for (let tier = 0; tier < 3; tier++) {
                const tw = w * (1.0 - tier * 0.24);
                const yBot = cy - h * (0.16 + tier * 0.26);
                const yTop = yBot - h * 0.36;
                fillPoly(
                  targetCtx,
                  [[cx - tw * 0.5, yBot], [cx + tw * 0.5, yBot], [cx, yTop]],
                  shadeHex(tier === 2 ? '#166534' : '#14532d', 1.0, mode),
                );
              }
              // Twinkling pixel ornaments & golden star topper
              const orn = [
                [-0.22, 0.28, '#fbbf24'], [0.20, 0.32, '#ef4444'],
                [-0.14, 0.52, '#fde047'], [0.16, 0.56, '#fbbf24'],
                [0.0, 0.72, '#ef4444'],
              ];
              const oSz = Math.max(1.5, Math.round(1.3 * s));
              for (let oi = 0; oi < orn.length; oi++) {
                const twinkle = 0.65 + 0.35 * Math.sin(tSec * 3.5 + oi * 1.9);
                targetCtx.globalAlpha = intensity * twinkle;
                targetCtx.fillStyle = orn[oi][2];
                targetCtx.fillRect(Math.round(cx + orn[oi][0] * w - oSz * 0.5), Math.round(cy - orn[oi][1] * h - oSz * 0.5), oSz, oSz);
              }
              targetCtx.globalAlpha = 1;
              // Star topper + warm glow
              const starY = cy - h * 1.04;
              targetCtx.fillStyle = '#fef08a';
              targetCtx.fillRect(Math.round(cx - oSz * 0.6), Math.round(starY - oSz * 0.6), Math.ceil(oSz * 1.2), Math.ceil(oSz * 1.2));
              blitGlow(targetCtx, cx, cy - h * 0.55, Math.max(10, 14 * s), 'warm', 0.42 * intensity);
            },
          });
        }

        // Overhead warm festive garland strands across Bahnhofstrasse, Schwelle, Gemeindehaus, Kirche
        drawables.push({
          layer: 'overlay',
          sortY: 0,
          draw(targetCtx) {
            const bulbSz = Math.max(1.5, Math.round(1.6 * s));
            const glowR = Math.max(4.5, 5.5 * s);
            for (let gi = 0; gi < adventGarlands.length; gi++) {
              const g = adventGarlands[gi];
              const x0 = ctx.toX(g.u0);
              const y0 = ctx.toY(g.v0) - 6 * s;
              const x1 = ctx.toX(g.u1);
              const y1 = ctx.toY(g.v1) - 6 * s;
              if (typeof ctx.inView === 'function' && !ctx.inView((x0 + x1) * 0.5, (y0 + y1) * 0.5, 96)) continue;

              // Subtle catenary wire
              targetCtx.strokeStyle = `rgba(30, 41, 59, ${(0.35 * intensity).toFixed(2)})`;
              targetCtx.lineWidth = Math.max(0.8, 0.6 * s);
              targetCtx.beginPath();
              targetCtx.moveTo(x0, y0);
              targetCtx.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 + g.sagPx * s, x1, y1);
              targetCtx.stroke();

              // Crisp warm-gold/amber pixel bulbs along the catenary
              for (let bi = 0; bi < g.bulbs; bi++) {
                const t = (bi + 0.5) / g.bulbs;
                const inv = 1 - t;
                const bx = inv * inv * x0 + 2 * inv * t * ((x0 + x1) * 0.5) + t * t * x1;
                const by = inv * inv * y0 + 2 * inv * t * ((y0 + y1) * 0.5 + g.sagPx * s) + t * t * y1;
                const twinkle = 0.78 + 0.22 * Math.sin(tSec * 2.8 + gi * 1.7 + bi * 0.9);
                const alpha = intensity * twinkle;
                blitGlow(targetCtx, bx, by, glowR, bi % 3 === 0 ? 'gold' : 'warm', 0.34 * alpha);
                targetCtx.fillStyle = bi % 3 === 0 ? '#fef08a' : '#fde68a';
                targetCtx.globalAlpha = Math.min(1, 0.95 * alpha);
                targetCtx.fillRect(Math.round(bx - bulbSz * 0.5), Math.round(by - bulbSz * 0.5), bulbSz, bulbSz);
              }
              targetCtx.globalAlpha = 1;
            }
          },
        });
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getLivingCounts() {
      return {
        municipalVehicles: counts.snowplows + counts.garbageTrucks + counts.streetSweepers + counts.touristBuses,
        eventSpectators: counts.lindtVisitors + counts.matchSpectators,
      };
    },

    destroy() {
      roadsById.clear();
      feedersById.clear();
      poisById.clear();
      vignettes = {};
      activeVehicles = [];
      cachedInspectables = [];
      lindtVisitorSlots = [];
      adventGarlands = [];
      matchSpectatorSlots = [];
      fireworkBarges = [];
      lastActiveEvents = null;
      counts = {
        snowplows: 0,
        garbageTrucks: 0,
        streetSweepers: 0,
        touristBuses: 0,
        lindtVisitors: 0,
        matchSpectators: 0,
        activeFireworks: 0,
        adventGarlands: 0,
      };
      initialized = false;
    },
  };
}
