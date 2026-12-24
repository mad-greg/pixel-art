/**
 * Kilchberg Big Jaw-Droppers & Seasonal Moments Plugin (Kilchberg v15.0).
 *
 * Implements 4 signature, 100% deterministic (seeded PRNG only) Kilchberg ZH
 * seasonal & astronomical spectacles:
 *   1. Simultaneous Pixel Umbrella Bloom (rain) & 3px Snowmen + Recess Snowball Fights (snow)
 *   2. Rare 5-Minute Pink-Gold Swiss Alpenglow & Lake-Reflected Shooting Stars (Aug 11-13 Perseids)
 *   3. Thomas Mann's Misty Autumn Dusk Stroll (Alte Landstrasse -> Reformierte Kirche Kilchberg)
 *   4. Lake-Reflected Fireworks + Dorfplatz & Lakefront Watchers (1. August & New Year's Eve 23:55-00:15)
 *
 * Coordination & Guardrails:
 *   - Deterministic seeded PRNG only (hashCoords / hashString / mulberry32; no unseeded RNG).
 *   - Pre-baked blitGlow sprites only (no per-frame radial gradient allocations).
 *   - ZERO double-draw on 1. August: municipal_events.js owns 1. August sky bursts; this plugin
 *     mirrors its exact 6-barge shell phases/palettes for upside-down Lake Zurich reflections + watchers.
 *   - On New Year's Eve (23:55-00:15), renders 7-barge sky bursts + upside-down reflections + watchers.
 *   - ZERO regression under default deterministic June 21 sunny summer (?t= parity).
 */

import { blitGlow, drawMiniPersonV2 } from '../draw.js?v=20.0';
import { shadeHex } from '../../render/vehicles.js?v=20.0';
import { hashCoords, hashString, mulberry32 } from '../../sim/rng.js?v=20.0';
import { samplePathAt } from '../../sim/schedule.js?v=20.0';

const DAY_SEC = 86400;

const VALID_OVERRIDES = new Set([
  'umbrellas',
  'snowball',
  'alpenglow',
  'perseids',
  'thomas_mann',
  'august1',
  'nye',
]);

// Feature A: Deterministic 4-color simultaneous umbrella bloom palette
const UMBRELLA_PALETTE = [
  '#dc2626', // Swiss red
  '#eab308', // Bright yellow
  '#2563eb', // Cobalt blue
  '#1e293b', // Charcoal black
];

// Feature B: 18 verified Kilchberg snowman coordinates (8 schoolyards + 10 residential yards/parks — strictly off streets & buildings)
const SNOWMAN_SPOTS = [
  // Schoolyards (8)
  { u: 0.4968, v: 0.4716, label: 'Schulhaus Dorfstrasse', group: 'schoolyard', elevM: 468 },
  { u: 0.4994, v: 0.4734, label: 'Schulhaus Dorfstrasse', group: 'schoolyard', elevM: 468 },
  { u: 0.3674, v: 0.3858, label: 'Schulhaus Brunnenmoos', group: 'schoolyard', elevM: 486 },
  { u: 0.3702, v: 0.3872, label: 'Schulhaus Brunnenmoos', group: 'schoolyard', elevM: 486 },
  { u: 0.5480, v: 0.3672, label: 'Schulhaus Alte Landstrasse', group: 'schoolyard', elevM: 472 },
  { u: 0.5504, v: 0.3660, label: 'Schulhaus Alte Landstrasse', group: 'schoolyard', elevM: 472 },
  { u: 0.1432, v: 0.4070, label: 'Campus Kilchberg', group: 'schoolyard', elevM: 505 },
  { u: 0.1451, v: 0.4055, label: 'Campus Kilchberg', group: 'schoolyard', elevM: 505 },
  // Residential yards & parks (10)
  { u: 0.4580, v: 0.3950, label: 'Quartier Schwelle', group: 'yard', elevM: 476 },
  { u: 0.7314, v: 0.3508, label: 'Quartier Mönchhof', group: 'yard', elevM: 414 },
  { u: 0.5276, v: 0.2580, label: 'Quartier Stocken', group: 'yard', elevM: 492 },
  { u: 0.2816, v: 0.5988, label: 'Quartier Böndler', group: 'yard', elevM: 474 },
  { u: 0.3688, v: 0.6498, label: 'Quartier Schooren', group: 'yard', elevM: 446 },
  { u: 0.2742, v: 0.2736, label: 'Quartier Lebern', group: 'yard', elevM: 502 },
  { u: 0.5285, v: 0.5540, label: 'Quartier Bendlikon', group: 'yard', elevM: 416 },
  { u: 0.4496, v: 0.6538, label: 'Navillepark', group: 'park', elevM: 412 },
  { u: 0.6630, v: 0.4958, label: 'Morfanlage', group: 'park', elevM: 412 },
  { u: 0.3212, v: 0.7945, label: 'Sulzergut Park', group: 'park', elevM: 412 },
];

const SNOWMAN_SCARVES = ['#dc2626', '#2563eb', '#16a34a', '#eab308'];

// 3 Kilchberg schoolyards for recess snowball fights (centered strictly inside paved schoolyard courtyards)
const SNOWBALL_SCHOOLYARDS = [
  { id: 'dorfstrasse', name: 'Schulhaus Dorfstrasse', u: 0.4980, v: 0.4726, elevM: 468 },
  { id: 'brunnenmoos', name: 'Schulhaus Brunnenmoos', u: 0.3688, v: 0.3865, elevM: 486 },
  { id: 'alte_landstrasse', name: 'Schulhaus Alte Landstrasse', u: 0.5492, v: 0.3668, elevM: 472 },
];

// Dry-weather Znünipause (09:50–10:15) & afternoon pre-class (13:15–13:35) tag/play courtyards (100% !isOcc paved)
const RECESS_PLAY_COURTYARDS = [
  { id: 'alte_landstr_upper', name: 'Schulhaus Alte Landstrasse · Pausenhof', u: 0.5492, v: 0.3668, elevM: 472, nKids: 5 },
  { id: 'alte_landstr_front', name: 'Schulhaus Alte Landstrasse · Vorplatz', u: 0.5284, v: 0.3830, elevM: 469, nKids: 6 },
  { id: 'dorfstrasse_yard', name: 'Schulhaus Dorfstrasse · Pausenhof', u: 0.4980, v: 0.4726, elevM: 468, nKids: 4 },
  { id: 'brunnenmoos_yard', name: 'Schulhaus Brunnenmoos · Pausenhof', u: 0.3688, v: 0.3865, elevM: 486, nKids: 4 },
];

const KID_WINTER_COATS = ['#dc2626', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2'];
const KID_BEANIES = ['#fef08a', '#f8fafc', '#fb7185', '#38bdf8', '#a3e635', '#f97316'];

// Feature C: Alpenglow elevated Kilchberg ridge landmarks & Lake Zurich shimmer anchors
const ALPENGLOW_LANDMARKS = [
  { id: 'kirche_kilchberg', u: 0.29732, v: 0.32408, spireU: 0.28999, spireV: 0.30456, radius: 42, primary: true },
  { id: 'kirche_st_elisabeth', u: 0.41151, v: 0.34329, spireU: null, spireV: null, radius: 28, primary: false },
  { id: 'sanatorium', u: 0.65636, v: 0.29183, spireU: null, spireV: null, radius: 34, primary: false },
  { id: 'stockengut', u: 0.51432, v: 0.19945, spireU: null, spireV: null, radius: 26, primary: false },
];

const ALPENGLOW_LAKE_POINTS = [
  [0.54, 0.54], [0.62, 0.52], [0.70, 0.56], [0.78, 0.50], [0.85, 0.44],
  [0.58, 0.64], [0.68, 0.66], [0.77, 0.62], [0.86, 0.58],
  [0.64, 0.76], [0.74, 0.74], [0.83, 0.72],
];

// Feature D: Shooting star slot periods & phases
const PERSEID_SLOTS = [
  { periodSec: 5.2, phaseSec: 0.4 },
  { periodSec: 6.7, phaseSec: 2.3 },
  { periodSec: 8.1, phaseSec: 4.9 },
];
const NORMAL_METEOR_SLOTS = [
  { periodSec: 24.0, phaseSec: 3.5 },
];

// Feature E: Thomas Mann's autumn dusk stroll (Alte Landstrasse -> Reformierte Kirche Kilchberg)
const THOMAS_MANN_PATH = [
  [0.42001, 0.42580], // Alte Landstrasse (east of C.F. Meyer-Haus)
  [0.40004, 0.44031], // Alte Landstrasse
  [0.37797, 0.44463], // Alte Landstrasse near C.F. Meyer-Haus
  [0.35920, 0.43272], // Turning up toward Kirchhügel
  [0.34190, 0.41768], // Footpath ascent
  [0.32714, 0.39705], // Approaching Kirche Kilchberg
  [0.31370, 0.37412], // Kirchhügel path
  [0.30370, 0.34868], // Below Kirche terrace
  [0.29732, 0.32408], // Reformierte Kirche Kilchberg overlook
];

const THOMAS_MANN_CYCLE_SEC = 160;

// Feature F: 1. August barge candidates & palettes — 100% IDENTICAL to municipal_events.js
const AUG1_FIREWORK_PALETTES = [
  { core: '#ffffff', primary: '#e62626', secondary: '#ff7a7a', glow: 'red' },    // Swiss red & white
  { core: '#fffbeb', primary: '#ffd84a', secondary: '#f59e0b', glow: 'gold' },   // Imperial gold
  { core: '#ffffff', primary: '#e62626', secondary: '#ffd84a', glow: 'amber' },  // Swiss red & gold
  { core: '#f0fdfa', primary: '#5ce1ff', secondary: '#ffffff', glow: 'cyan' },   // Alpine cyan & white
];

const AUG1_BARGE_CANDIDATES = [
  [0.626, 0.592],
  [0.654, 0.625],
  [0.684, 0.602],
  [0.712, 0.648],
  [0.662, 0.678],
  [0.736, 0.688],
];

const AUG1_BARGE_PERIODS = [4.6, 5.3, 6.1, 5.7, 4.9, 6.5];

// Feature F: New Year's Eve 7-barge coordinates & festive palettes
const NYE_FIREWORK_PALETTES = [
  { core: '#ffffff', primary: '#fde68a', secondary: '#f59e0b', glow: 'gold' },   // Champagne gold
  { core: '#ffffff', primary: '#e2e8f0', secondary: '#94a3b8', glow: 'white' },  // Silver-white
  { core: '#f0f9ff', primary: '#38bdf8', secondary: '#2563eb', glow: 'blue' },   // Sapphire
  { core: '#fff1f2', primary: '#fb7185', secondary: '#e11d48', glow: 'red' },    // Ruby
  { core: '#ecfdf5', primary: '#34d399', secondary: '#10b981', glow: 'green' },  // Emerald
];

const NYE_BARGE_CANDIDATES = [
  [0.618, 0.585],
  [0.648, 0.618],
  [0.678, 0.594],
  [0.708, 0.638],
  [0.658, 0.672],
  [0.734, 0.678],
  [0.762, 0.628],
];

const NYE_BARGE_PERIODS = [4.2, 4.9, 5.5, 4.7, 5.2, 5.9, 4.5];

const WATCHER_SUMMER_COATS = ['#dc2626', '#f8fafc', '#2563eb', '#eab308', '#0d9488', '#ea580c', '#64748b', '#e11d48'];
const WATCHER_WINTER_COATS = ['#1e3a8a', '#7f1d1d', '#14532d', '#334155', '#4c1d95', '#78350f', '#0f172a', '#9f1239'];
const WATCHER_SCARVES = ['#dc2626', '#facc15', '#38bdf8', '#f8fafc', '#fb923c', '#34d399'];
const WATCHER_PANTS = ['#1e293b', '#334155', '#1f2937', '#3f3f46', '#292524'];
const WATCHER_HAIRS = ['#2d241c', '#5c4028', '#8a6842', '#3a3430', '#b89458', '#d6c5a9'];

// =============================================================================
// Pure Helpers
// =============================================================================

function normalizeOverride(val) {
  if (val == null || val === '' || val === 'none' || val === 'auto') return null;
  const s = String(val).toLowerCase().trim();
  return VALID_OVERRIDES.has(s) ? s : null;
}

function wrapPos(val, mod) {
  return ((val % mod) + mod) % mod;
}

function wrapDaySec(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return 12 * 3600;
  return wrapPos(sec, DAY_SEC);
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

function seasonFromMonth(month) {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

function smoothstep01(x) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

function isLakeWaterUV(depthMgr, u, v) {
  if (u < 0 || u > 1 || v < 0 || v > 1) return false;
  if (
    depthMgr &&
    typeof depthMgr.isWaterMaskReady === 'function' &&
    depthMgr.isWaterMaskReady() &&
    typeof depthMgr.isWaterUV === 'function'
  ) {
    return Boolean(depthMgr.isWaterUV(u, v));
  }
  // Fallback open Lake Zürich UV polygon (SE side of Kilchberg shoreline)
  return u >= 0.44 && u <= 0.96 && v >= 0.34 && v <= 0.94 && (u + v * 0.65 >= 0.80);
}

function screenToUV(sx, sy, cam, worldW, worldH) {
  const scale = (cam && Number.isFinite(cam.scale) && cam.scale > 0) ? cam.scale : 1;
  const ox = (cam && Number.isFinite(cam.offsetX)) ? cam.offsetX : 0;
  const oy = (cam && Number.isFinite(cam.offsetY)) ? cam.offsetY : 0;
  return {
    u: (sx - ox) / (worldW * scale),
    v: (sy - oy) / (worldH * scale),
  };
}

// =============================================================================
// Pure Deterministic State Evaluator
// =============================================================================

/**
 * Pure, 100% deterministic evaluator for all 4 Big Jaw-Droppers.
 * Safe for any timestamp, rewind, fast-forward, pause, or partial snapshot.
 */
export function evalEasterEggsState(clockSnap, weatherSnap, eggOverride = null, municipalEventsTelemetry = null) {
  const override = normalizeOverride(eggOverride);

  const clockMode = (clockSnap && typeof clockSnap.clockMode === 'string') ? clockSnap.clockMode : 'live';
  const isDeterministic = clockMode === 'deterministic';

  const sec = extractSecOfDay(clockSnap);
  const dayOfWeek = (clockSnap && Number.isInteger(clockSnap.dayOfWeek) && clockSnap.dayOfWeek >= 0 && clockSnap.dayOfWeek <= 6)
    ? clockSnap.dayOfWeek
    : 3; // Wednesday default
  const month = (clockSnap && Number.isInteger(clockSnap.month) && clockSnap.month >= 1 && clockSnap.month <= 12)
    ? clockSnap.month
    : 6; // June default
  const dayOfMonth = (clockSnap && Number.isInteger(clockSnap.dayOfMonth) && clockSnap.dayOfMonth >= 1 && clockSnap.dayOfMonth <= 31)
    ? clockSnap.dayOfMonth
    : 21;
  const solarElev = (clockSnap && typeof clockSnap.solarElevationDeg === 'number' && Number.isFinite(clockSnap.solarElevationDeg))
    ? clockSnap.solarElevationDeg
    : null;
  const preset = (clockSnap && (clockSnap.effectivePreset || clockSnap.autoPreset)) || null;

  const condition = (weatherSnap && typeof weatherSnap.condition === 'string') ? weatherSnap.condition : 'sunny';
  const rawSeason = (weatherSnap && typeof weatherSnap.season === 'string')
    ? weatherSnap.season
    : ((clockSnap && typeof clockSnap.season === 'string') ? clockSnap.season : seasonFromMonth(month));
  const season = (rawSeason === 'spring' || rawSeason === 'summer' || rawSeason === 'autumn' || rawSeason === 'winter')
    ? rawSeason
    : seasonFromMonth(month);
  const snowCover = (weatherSnap && Number.isFinite(Number(weatherSnap.snowCover))) ? Number(weatherSnap.snowCover) : 0;
  const defaultCloud = condition === 'sunny' ? 15 : (condition === 'cloudy' ? 75 : 95);
  const cloudCoverPct = (weatherSnap && Number.isFinite(Number(weatherSnap.cloudCoverPct)))
    ? Number(weatherSnap.cloudCoverPct)
    : defaultCloud;

  // 1A. Simultaneous Umbrella Bloom (rain)
  const umbrellas = override === 'umbrellas' || condition === 'rain';

  // 1B. Snowmen & Recess Snowball Fights — ONLY when actual snow is present (condition === 'snow' or real snowpack >= 0.5, never dry winter frost)
  const snowmen = override === 'snowball' || condition === 'snow' || snowCover >= 0.5;
  const isSchoolDay = dayOfWeek >= 1 && dayOfWeek <= 5;
  const isMorningRecess = sec >= (9 * 3600 + 50 * 60) && sec < (10 * 3600 + 15 * 60);
  const isPreClassPlay = dayOfWeek !== 3 && sec >= (13 * 3600 + 15 * 60) && sec < (13 * 3600 + 35 * 60);
  const isAfternoonRecess = sec >= (14 * 3600 + 30 * 60) && sec < (14 * 3600 + 50 * 60);
  const snowballFight = override === 'snowball' || (snowmen && isSchoolDay && (isMorningRecess || isAfternoonRecess));
  const schoolRecessPlay = !isDeterministic && !snowballFight && condition !== 'rain' && isSchoolDay && (isMorningRecess || isPreClassPlay);

  // 2A. Rare ~5-Minute Pink-Gold Swiss Alpenglow
  const crispSunsetWeather = condition === 'sunny' || (condition === 'cloudy' && cloudCoverPct < 45);
  const isAlpenglowDay = (hashCoords(month, dayOfMonth, 0xA19E) % 3) === 0;
  const inAlpenglowSolarBand = solarElev !== null && solarElev >= -1.2 && solarElev <= 2.4;
  const notSunrise = sec >= 11 * 3600;
  const alpenglowActive = override === 'alpenglow'
    || (!isDeterministic && crispSunsetWeather && isAlpenglowDay && inAlpenglowSolarBand && notSunrise);
  let alpenglowIntensity = 0;
  if (override === 'alpenglow') {
    alpenglowIntensity = 0.92;
  } else if (alpenglowActive) {
    const raw = Math.max(0, Math.min(1, 1 - Math.abs((solarElev - 0.6) / 1.8)));
    alpenglowIntensity = Math.max(0.10, smoothstep01(raw));
  }

  // 2B. Lake-Reflected Shooting Stars (clear summer nights + Aug 11-13 Perseids boost)
  const isNight = preset === 'night'
    || (solarElev !== null && solarElev < -4)
    || (solarElev === null && (sec >= 21.5 * 3600 || sec < 4.5 * 3600));
  const clearMeteorSky = condition !== 'rain' && condition !== 'snow' && cloudCoverPct < 60;
  const shootingStarsActive = override === 'perseids'
    || (!isDeterministic && season === 'summer' && isNight && clearMeteorSky);
  const isPerseids = override === 'perseids'
    || (shootingStarsActive && month === 8 && dayOfMonth >= 11 && dayOfMonth <= 13);
  const shootingStarSlots = !shootingStarsActive ? 0 : (isPerseids ? 3 : 1);

  // 3. Thomas Mann's Misty Autumn Dusk Stroll
  const eveningDuskWindow = preset === 'sunset' || (sec >= 17.25 * 3600 && sec < 20.5 * 3600);
  const mistyCloudyOrAutumn = season === 'autumn'
    || (month >= 9 && month <= 11)
    || condition === 'cloudy'
    || cloudCoverPct >= 60;
  const thomasMann = override === 'thomas_mann'
    || (!isDeterministic && mistyCloudyOrAutumn && eveningDuskWindow && condition !== 'snow' && condition !== 'rain');

  // 4. Lake-Reflected Fireworks + Watchers (1. August & New Year's Eve 23:55-00:15)
  const muniAug1 = Boolean(
    municipalEventsTelemetry &&
    municipalEventsTelemetry.activeEvents &&
    municipalEventsTelemetry.activeEvents.august1Fireworks,
  );
  const august1Active = override === 'august1'
    || muniAug1
    || (month === 8 && dayOfMonth === 1 && sec >= 21.25 * 3600 && sec < 23.25 * 3600);
  const nyeWindow = (month === 12 && dayOfMonth === 31 && sec >= (23 * 3600 + 55 * 60))
    || (month === 1 && dayOfMonth === 1 && sec < (15 * 60));
  const nyeActive = !august1Active && (override === 'nye' || nyeWindow);
  const nyeFinale = nyeActive && (
    override === 'nye'
    || (month === 12 && dayOfMonth === 31 && sec >= (23 * 3600 + 59 * 60 + 45))
    || (month === 1 && dayOfMonth === 1 && sec < (2 * 60))
  );
  const fireworkReflections = august1Active || nyeActive;
  const fireworkWatchers = august1Active || nyeActive;
  const drawSkyBursts = nyeActive; // NEVER draw sky bursts on 1. August (municipal_events.js owns them)

  const activeList = [];
  if (umbrellas) activeList.push('umbrellas');
  if (snowmen) activeList.push('snowmen');
  if (snowballFight) activeList.push('snowballFight');
  if (schoolRecessPlay) activeList.push('schoolRecessPlay');
  if (alpenglowActive) activeList.push('alpenglow');
  if (shootingStarsActive) activeList.push(isPerseids ? 'perseids' : 'shootingStars');
  if (thomasMann) activeList.push('thomasMann');
  if (august1Active) activeList.push('august1Reflections');
  if (nyeActive) activeList.push('nyeFireworks');

  return {
    umbrellas,
    snowmen,
    snowballFight,
    schoolRecessPlay,
    alpenglow: {
      active: alpenglowActive,
      intensity: alpenglowIntensity,
      isAlpenglowDay,
    },
    shootingStars: {
      active: shootingStarsActive,
      isPerseids,
      slotCount: shootingStarSlots,
    },
    thomasMann,
    fireworks: {
      august1Active,
      nyeActive,
      nyeFinale,
      reflections: fireworkReflections,
      watchers: fireworkWatchers,
      drawSkyBursts,
    },
    eggOverride: override,
    activeList,
  };
}

// =============================================================================
// Static Pre-Baked Slot Builders (Zero Per-Frame Allocations)
// =============================================================================

function buildSnowmenSlots() {
  const out = [];
  for (let i = 0; i < SNOWMAN_SPOTS.length; i++) {
    const sp = SNOWMAN_SPOTS[i];
    const h = hashCoords(i + 3, 17, 0x5407);
    out.push({
      id: `snowman_${i}`,
      u: sp.u,
      v: sp.v,
      label: sp.label,
      group: sp.group,
      elevM: sp.elevM,
      scarfCol: SNOWMAN_SCARVES[h % SNOWMAN_SCARVES.length],
      hasHat: (h & 3) === 0,
      noseDir: (h & 4) ? 1 : -1,
    });
  }
  return out;
}

function buildSnowballArenas() {
  const arenas = [];
  for (let ai = 0; ai < SNOWBALL_SCHOOLYARDS.length; ai++) {
    const sy = SNOWBALL_SCHOOLYARDS[ai];
    const kids = [];
    // 2 kids on left team (facing +1), 2 kids on right team (facing -1), compact inside schoolyard
    const offsets = [
      { du: -0.0020, dv: -0.0010, team: 0, facing: 1 },
      { du: -0.0018, dv: 0.0011, team: 0, facing: 1 },
      { du: 0.0019, dv: -0.0011, team: 1, facing: -1 },
      { du: 0.0020, dv: 0.0010, team: 1, facing: -1 },
    ];
    for (let ki = 0; ki < offsets.length; ki++) {
      const off = offsets[ki];
      const h = hashCoords(ai * 11 + ki, 29, 0x5B0B);
      kids.push({
        u: sy.u + off.du,
        v: sy.v + off.dv,
        team: off.team,
        facing: off.facing,
        coat: KID_WINTER_COATS[h % KID_WINTER_COATS.length],
        hat: KID_BEANIES[(h >>> 4) % KID_BEANIES.length],
        scarf: SNOWMAN_SCARVES[(h >>> 8) % SNOWMAN_SCARVES.length],
        pants: WATCHER_PANTS[(h >>> 12) % WATCHER_PANTS.length],
        phaseOffset: ((h >>> 16) & 0xff) / 255 * Math.PI * 2,
      });
    }
    arenas.push({
      id: sy.id,
      name: sy.name,
      u: sy.u,
      v: sy.v,
      elevM: sy.elevM,
      kids,
      balls: [
        { fromIdx: 0, toIdx: 2, periodSec: 1.8, phaseSec: ai * 0.55 },
        { fromIdx: 3, toIdx: 1, periodSec: 2.3, phaseSec: 0.95 + ai * 0.42 },
      ],
    });
  }
  return arenas;
}

function buildWatcherSlots() {
  const rng = mulberry32(hashString('kilchberg_firework_watchers_v15'));
  const slots = [];

  // 1. Dorfplatz / Schwelle (8 watchers around 0.46609, 0.40255)
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + (rng() - 0.5) * 0.28;
    const ru = 0.0014 + rng() * 0.0026;
    const rv = 0.0010 + rng() * 0.0022;
    slots.push({
      id: `watcher_dorf_${i}`,
      zone: 'Dorfplatz',
      u: 0.46609 + Math.cos(ang) * ru,
      v: 0.40255 + Math.sin(ang) * rv,
      elevM: 476,
      summerCoat: WATCHER_SUMMER_COATS[Math.floor(rng() * WATCHER_SUMMER_COATS.length)],
      winterCoat: WATCHER_WINTER_COATS[Math.floor(rng() * WATCHER_WINTER_COATS.length)],
      scarf: WATCHER_SCARVES[Math.floor(rng() * WATCHER_SCARVES.length)],
      hat: rng() < 0.65 ? WATCHER_SCARVES[Math.floor(rng() * WATCHER_SCARVES.length)] : '#1e293b',
      pants: WATCHER_PANTS[Math.floor(rng() * WATCHER_PANTS.length)],
      hair: WATCHER_HAIRS[Math.floor(rng() * WATCHER_HAIRS.length)],
      cheerSeed: rng() * 100,
    });
  }

  // 2. Bendlikon Pier & Lakefront Promenade (10 watchers along (0.5796, 0.5731) -> (0.655, 0.502))
  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    const jitterU = (rng() - 0.5) * 0.0024;
    const jitterV = (rng() - 0.5) * 0.0020;
    slots.push({
      id: `watcher_pier_${i}`,
      zone: 'Bendlikon Lakefront',
      u: 0.5796 + (0.655 - 0.5796) * t + jitterU,
      v: 0.5731 + (0.502 - 0.5731) * t + jitterV,
      elevM: 407,
      summerCoat: WATCHER_SUMMER_COATS[Math.floor(rng() * WATCHER_SUMMER_COATS.length)],
      winterCoat: WATCHER_WINTER_COATS[Math.floor(rng() * WATCHER_WINTER_COATS.length)],
      scarf: WATCHER_SCARVES[Math.floor(rng() * WATCHER_SCARVES.length)],
      hat: rng() < 0.7 ? WATCHER_SCARVES[Math.floor(rng() * WATCHER_SCARVES.length)] : '#334155',
      pants: WATCHER_PANTS[Math.floor(rng() * WATCHER_PANTS.length)],
      hair: WATCHER_HAIRS[Math.floor(rng() * WATCHER_HAIRS.length)],
      cheerSeed: rng() * 100,
    });
  }

  // 3. Navillepark & Seebad Shore (6 watchers around (0.4489, 0.6530) and (0.382, 0.700))
  const shoreAnchors = [
    [0.4489, 0.6530], [0.4512, 0.6505], [0.4465, 0.6552],
    [0.3820, 0.7000], [0.3852, 0.6975], [0.3792, 0.7024],
  ];
  for (let i = 0; i < shoreAnchors.length; i++) {
    slots.push({
      id: `watcher_shore_${i}`,
      zone: i < 3 ? 'Navillepark' : 'Seebad Shore',
      u: shoreAnchors[i][0] + (rng() - 0.5) * 0.0014,
      v: shoreAnchors[i][1] + (rng() - 0.5) * 0.0014,
      elevM: 408,
      summerCoat: WATCHER_SUMMER_COATS[Math.floor(rng() * WATCHER_SUMMER_COATS.length)],
      winterCoat: WATCHER_WINTER_COATS[Math.floor(rng() * WATCHER_WINTER_COATS.length)],
      scarf: WATCHER_SCARVES[Math.floor(rng() * WATCHER_SCARVES.length)],
      hat: rng() < 0.65 ? WATCHER_SCARVES[Math.floor(rng() * WATCHER_SCARVES.length)] : '#1f2937',
      pants: WATCHER_PANTS[Math.floor(rng() * WATCHER_PANTS.length)],
      hair: WATCHER_HAIRS[Math.floor(rng() * WATCHER_HAIRS.length)],
      cheerSeed: rng() * 100,
    });
  }

  return slots;
}

function buildFireworkBarges(candidates, periods, palettes, prefix, depthMgr) {
  const canCheckWater = Boolean(
    depthMgr &&
    typeof depthMgr.isWaterMaskReady === 'function' &&
    depthMgr.isWaterMaskReady() &&
    typeof depthMgr.isWaterUV === 'function',
  );
  const out = [];
  for (let i = 0; i < candidates.length; i++) {
    let bu = candidates[i][0];
    let bv = candidates[i][1];
    if (canCheckWater && !depthMgr.isWaterUV(bu, bv)) {
      bu = Math.min(0.75, bu + 0.03);
      bv = Math.min(0.71, bv + 0.03);
    }
    const periodSec = periods[i % periods.length];
    out.push({
      id: `${prefix}_${i}`,
      u: bu,
      v: bv,
      periodSec,
      phaseSec: (i * 1.13) % periodSec,
      palette: palettes[i % palettes.length],
    });
  }
  return out;
}

// =============================================================================
// Thomas Mann Analytical Phase Evaluator
// =============================================================================

function evalThomasMannPose(tSec, worldW, worldH) {
  const prog = wrapPos(tSec, THOMAS_MANN_CYCLE_SEC) / THOMAS_MANN_CYCLE_SEC;
  if (prog >= 0.96) {
    return { visible: false, alpha: 0, phaseLabel: 'Vanished into autumn mist' };
  }

  let pathFrac = 0;
  let alpha = 1;
  let walking = false;
  let phaseLabel = 'Strolling along Alte Landstrasse';

  if (prog < 0.08) {
    pathFrac = 0;
    alpha = smoothstep01(prog / 0.08);
    walking = true;
    phaseLabel = 'Emerging from autumn mist';
  } else if (prog < 0.62) {
    pathFrac = (prog - 0.08) / 0.54;
    alpha = 1.0;
    walking = true;
    phaseLabel = 'Strolling along Alte Landstrasse';
  } else if (prog < 0.84) {
    pathFrac = 1.0;
    alpha = 1.0;
    walking = false;
    phaseLabel = 'Gazing over Lake Zürich';
  } else {
    pathFrac = 1.0;
    alpha = smoothstep01(1 - (prog - 0.84) / 0.12);
    walking = false;
    phaseLabel = 'Fading into twilight mist';
  }

  const pos = samplePathAt(THOMAS_MANN_PATH, pathFrac, worldW, worldH, 2);
  if (!pos) return { visible: false, alpha: 0, phaseLabel };

  const u = pos.wx / worldW;
  const v = pos.wy / worldH;
  // Facing along path while strolling, or SE toward Lake Zürich while gazing at overlook
  const facing = walking ? (pos.tx >= 0 ? 1 : -1) : 1;

  return {
    visible: alpha > 0.02,
    alpha,
    walking,
    phaseLabel,
    u,
    v,
    wx: pos.wx,
    wy: pos.wy,
    facing,
    stridePhase: walking ? (tSec * 2.2) : 0,
  };
}

// =============================================================================
// Pixel-Art Drawing Helpers
// =============================================================================

function drawSnowman(targetCtx, sx, sy, s, slot, mode) {
  const u = Math.max(1, Math.round(1.0 * s));
  const rx = Math.round(sx);
  const ry = Math.round(sy);
  const snowCol = shadeHex('#ffffff', 1.0, mode);
  const baseCol = shadeHex('#f8fafc', 0.96, mode);
  const shadowCol = shadeHex('#cbd5e1', 0.92, mode);

  // Ground shadow
  targetCtx.fillStyle = mode === 'night' ? 'rgba(6,10,20,0.45)' : 'rgba(30,41,59,0.22)';
  targetCtx.fillRect(rx - Math.round(1.6 * u), ry, Math.max(3, Math.round(3.2 * u)), Math.max(1, Math.round(0.9 * u)));

  // Bottom snowball (3u x 2u)
  const botW = Math.max(3, Math.round(3.0 * u));
  const botH = Math.max(2, Math.round(2.0 * u));
  targetCtx.fillStyle = shadowCol;
  targetCtx.fillRect(rx - Math.round(botW * 0.5), ry - Math.max(1, Math.round(0.7 * u)), botW, Math.max(1, Math.round(0.8 * u)));
  targetCtx.fillStyle = baseCol;
  targetCtx.fillRect(rx - Math.round(botW * 0.5), ry - botH, botW, Math.max(1, botH - Math.round(0.5 * u)));

  // Middle snowball (2u x 1.5u)
  const midW = Math.max(2, Math.round(2.2 * u));
  const midH = Math.max(1, Math.round(1.6 * u));
  const midY = ry - botH - midH + Math.max(0, Math.round(0.2 * u));
  targetCtx.fillStyle = snowCol;
  targetCtx.fillRect(rx - Math.round(midW * 0.5), midY, midW, midH);

  // Colored 1px scarf between torso & head
  targetCtx.fillStyle = shadeHex(slot.scarfCol, 1.0, mode);
  const scarfH = Math.max(1, Math.round(0.7 * u));
  targetCtx.fillRect(rx - Math.round(midW * 0.5), midY - Math.max(0, Math.round(0.15 * u)), midW, scarfH);

  // Head snowball (1.5u x 1.5u)
  const headW = Math.max(2, Math.round(1.6 * u));
  const headH = Math.max(1, Math.round(1.5 * u));
  const headY = midY - headH;
  targetCtx.fillStyle = snowCol;
  targetCtx.fillRect(rx - Math.round(headW * 0.5), headY, headW, headH);

  // Orange carrot nose
  targetCtx.fillStyle = '#f97316';
  const noseW = Math.max(1, Math.round(0.9 * u));
  const noseX = slot.noseDir >= 0 ? rx + Math.round(headW * 0.4) : rx - Math.round(headW * 0.4) - noseW;
  targetCtx.fillRect(noseX, headY + Math.round(headH * 0.35), noseW, Math.max(1, Math.round(0.6 * u)));

  // Tiny coal eyes & optional top hat at closer zoom
  if (s >= 0.8) {
    targetCtx.fillStyle = '#0f172a';
    targetCtx.fillRect(rx - Math.round(0.35 * u), headY + Math.round(0.3 * u), 1, 1);
    targetCtx.fillRect(rx + Math.round(0.25 * u), headY + Math.round(0.3 * u), 1, 1);
    if (slot.hasHat) {
      targetCtx.fillRect(rx - Math.round(0.95 * u), headY - Math.max(1, Math.round(0.5 * u)), Math.max(2, Math.round(1.9 * u)), Math.max(1, Math.round(0.5 * u)));
      targetCtx.fillRect(rx - Math.round(0.6 * u), headY - Math.max(2, Math.round(1.3 * u)), Math.max(1, Math.round(1.2 * u)), Math.max(1, Math.round(0.9 * u)));
    }
  }
}

function drawFireworkReflection(targetCtx, shells, ctx, cam, worldW, worldH, s, tSec, depthMgr) {
  for (let si = 0; si < shells.length; si++) {
    const sh = shells[si];
    if (sh.prog < 0.28) continue;
    const burstP = (sh.prog - 0.28) / 0.72;
    const fade = Math.max(0, 1 - burstP * 1.08);
    if (fade <= 0.02) continue;

    const bx = ctx.toX(sh.u);
    const by = ctx.toY(sh.v);
    const expand = 1 - Math.pow(1 - Math.min(1, burstP * 1.3), 2);
    const maxR = (18 + (sh.seed % 14)) * s;
    const gravity = burstP * burstP * 14 * s;
    const reflCy = by + sh.peakLiftPx * 0.48;

    // Verify center of reflection is on Lake Zürich water
    const centerUV = screenToUV(bx, reflCy, cam, worldW, worldH);
    if (isLakeWaterUV(depthMgr, centerUV.u, centerUV.v)) {
      blitGlow(
        targetCtx,
        bx,
        reflCy,
        Math.max(10, maxR * 0.9),
        sh.palette.glow,
        0.26 * fade,
        Math.max(5, maxR * 0.45),
      );
    }

    // Upside-down inverted radial starburst sparks reflected in shimmering water
    const rays = s >= 0.45 ? 16 : 10;
    const pSz = Math.max(1.5, Math.round(1.8 * s));
    targetCtx.globalAlpha = 0.52 * fade;
    for (let r = 0; r < rays; r++) {
      const ang = (r / rays) * Math.PI * 2 + (sh.seed & 7) * 0.1;
      const dist = expand * maxR * (r % 2 === 0 ? 1.0 : 0.66);
      const waveJitterX = Math.sin(tSec * 6.5 + r * 1.7 + si) * 2.2 * s;
      const rx = bx + Math.cos(ang) * dist + waveJitterX;
      // Minus signs produce true upside-down vertical reflection across lake surface
      const ry = reflCy - Math.sin(ang) * dist * 0.50 - gravity * 0.42;

      const spUV = screenToUV(rx, ry, cam, worldW, worldH);
      if (!isLakeWaterUV(depthMgr, spUV.u, spUV.v)) continue;

      targetCtx.fillStyle = burstP < 0.22
        ? sh.palette.core
        : (r % 2 === 0 ? sh.palette.primary : sh.palette.secondary);
      targetCtx.fillRect(Math.round(rx - pSz * 0.5), Math.round(ry - pSz * 0.5), pSz, pSz);
    }
    targetCtx.globalAlpha = 1;
  }
}

function drawNyeSkyBursts(targetCtx, shells, ctx, s) {
  for (let si = 0; si < shells.length; si++) {
    const sh = shells[si];
    const bx = ctx.toX(sh.u);
    const by = ctx.toY(sh.v);
    if (sh.prog < 0.28) {
      // Rising NYE rocket
      const rp = sh.prog / 0.28;
      const eased = 1 - (1 - rp) * (1 - rp);
      const ry = by - eased * sh.peakLiftPx;
      const sz = Math.max(2, Math.round(1.8 * s));
      targetCtx.fillStyle = '#fef08a';
      targetCtx.fillRect(Math.round(bx - sz * 0.5), Math.round(ry - sz * 0.5), sz, sz);
      targetCtx.fillStyle = 'rgba(253, 224, 71, 0.55)';
      for (let tr = 1; tr <= 3; tr++) {
        targetCtx.fillRect(
          Math.round(bx - 0.5),
          Math.round(ry + tr * Math.max(2, 2.4 * s)),
          Math.max(1, sz - 1),
          Math.max(1, sz - 1),
        );
      }
    } else {
      // Festive NYE starburst explosion
      const burstP = (sh.prog - 0.28) / 0.72;
      const fade = Math.max(0, 1 - burstP * 1.08);
      if (fade <= 0.02) continue;
      const cx = bx;
      const cy = by - sh.peakLiftPx;
      const expand = 1 - Math.pow(1 - Math.min(1, burstP * 1.3), 2);
      const maxR = (18 + (sh.seed % 14)) * s;
      const gravity = burstP * burstP * 14 * s;

      blitGlow(targetCtx, cx, cy, Math.max(12, maxR * 1.35), sh.palette.glow, 0.45 * fade);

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
}

// =============================================================================
// Plugin Factory
// =============================================================================

export function createEasterEggsBigPlugin() {
  let eggOverride = null;
  let lastState = evalEasterEggsState(null, null, null, null);
  let cachedInspectables = [];
  let initialized = false;

  // Rain umbrella bloom onset tracking
  let prevUmbrellasActive = false;
  let rainOnsetTSec = null;
  let bloomFrac = 0;
  let lastJumpNonce = null;

  // Pre-allocated static caches (zero per-frame heap churn)
  const snowmenSlots = buildSnowmenSlots();
  const snowballArenas = buildSnowballArenas();
  const watcherSlots = buildWatcherSlots();
  const seenWalkerIds = new Set();
  let aug1Barges = [];
  let nyeBarges = [];

  let counts = {
    umbrellas: 0,
    snowmen: 0,
    snowballKids: 0,
    shootingStars: 0,
    thomasMannVisible: 0,
    fireworkWatchers: 0,
    fireworkReflections: 0,
  };

  function setEggOverride(val) {
    eggOverride = normalizeOverride(val);
    return eggOverride;
  }

  function getEggOverride() {
    return eggOverride;
  }

  function ensureBarges(depthMgr) {
    aug1Barges = buildFireworkBarges(AUG1_BARGE_CANDIDATES, AUG1_BARGE_PERIODS, AUG1_FIREWORK_PALETTES, 'fw', depthMgr);
    nyeBarges = buildFireworkBarges(NYE_BARGE_CANDIDATES, NYE_BARGE_PERIODS, NYE_FIREWORK_PALETTES, 'nye', depthMgr);
    initialized = true;
  }

  function publishTelemetry(ctx) {
    if (!ctx || !ctx.shared) return;
    ctx.shared.easterEggsTelemetry = {
      activeEggs: lastState,
      eggOverride,
      setEggOverride,
      getEggOverride,
      counts: { ...counts },
    };
  }

  function gatherActiveWalkers(ctx) {
    const shared = ctx && ctx.shared;
    if (!shared) return [];
    let list = null;
    if (shared.pedSim && typeof shared.pedSim.getActivePedestrianPositions === 'function') {
      list = shared.pedSim.getActivePedestrianPositions();
    } else if (shared.citizenSim && typeof shared.citizenSim.getActiveWalkerPositions === 'function') {
      list = shared.citizenSim.getActiveWalkerPositions();
    }
    if (!Array.isArray(list) || list.length === 0) return [];
    return list;
  }

  return {
    id: 'easter_eggs_big',
    name: 'Kilchberg Big Jaw-Droppers & Seasonal Moments',
    category: 'easter_eggs',
    layers: ['water_fx', 'ground_y', 'landmark', 'air', 'overlay'],
    priority: 42,
    enabledByDefault: true,

    setEggOverride,
    getEggOverride,

    init(ctx) {
      const depthMgr = ctx && ctx.depthMgr;
      ensureBarges(depthMgr);
      const clockSnap = (ctx && (ctx.clock || ctx.clockSnap)) || null;
      const weatherSnap = (ctx && (ctx.weather || ctx.weatherSnap || (ctx.shared && ctx.shared.weather))) || null;
      const muniTelemetry = (ctx && ctx.shared && ctx.shared.municipalEventsTelemetry) || null;
      lastState = evalEasterEggsState(clockSnap, weatherSnap, eggOverride, muniTelemetry);
      prevUmbrellasActive = false;
      rainOnsetTSec = null;
      bloomFrac = lastState.umbrellas ? 1.0 : 0;
      lastJumpNonce = clockSnap && clockSnap.jumpNonce != null ? clockSnap.jumpNonce : null;
      cachedInspectables = [];
      counts = {
        umbrellas: 0,
        snowmen: 0,
        snowballKids: 0,
        shootingStars: 0,
        thomasMannVisible: 0,
        fireworkWatchers: 0,
        fireworkReflections: 0,
      };
      publishTelemetry(ctx);
    },

    update(_dt, ctx) {
      if (!ctx) return;
      if (!initialized) ensureBarges(ctx.depthMgr);

      const clockSnap = ctx.clock || ctx.clockSnap || null;
      const weatherSnap = ctx.weather || ctx.weatherSnap || (ctx.shared && ctx.shared.weather) || null;
      const muniTelemetry = (ctx.shared && ctx.shared.municipalEventsTelemetry) || null;
      const tSec = Number.isFinite(ctx.tSec) ? ctx.tSec : 0;

      lastState = evalEasterEggsState(clockSnap, weatherSnap, eggOverride, muniTelemetry);

      // Simultaneous umbrella bloom onset & rewind/jump handling
      const curJumpNonce = clockSnap && clockSnap.jumpNonce != null ? clockSnap.jumpNonce : null;
      const jumped = curJumpNonce !== null && lastJumpNonce !== null && curJumpNonce !== lastJumpNonce;
      if (lastState.umbrellas) {
        if (!prevUmbrellasActive || rainOnsetTSec === null) {
          rainOnsetTSec = tSec;
        }
        if (eggOverride === 'umbrellas' || jumped || tSec < rainOnsetTSec) {
          bloomFrac = 1.0;
        } else {
          bloomFrac = smoothstep01((tSec - rainOnsetTSec) / 0.45);
        }
      } else {
        rainOnsetTSec = null;
        bloomFrac = 0;
      }
      prevUmbrellasActive = lastState.umbrellas;
      lastJumpNonce = curJumpNonce;

      // Update live counts
      const activeWalkers = lastState.umbrellas ? gatherActiveWalkers(ctx) : [];
      const worldW = Number.isFinite(ctx.worldW) && ctx.worldW > 0 ? ctx.worldW : 27971;
      const worldH = Number.isFinite(ctx.worldH) && ctx.worldH > 0 ? ctx.worldH : 12294;
      const tmPose = lastState.thomasMann ? evalThomasMannPose(tSec, worldW, worldH) : null;

      counts = {
        umbrellas: activeWalkers.length,
        snowmen: lastState.snowmen ? snowmenSlots.length : 0,
        snowballKids: lastState.snowballFight ? snowballArenas.length * 4 : 0,
        shootingStars: lastState.shootingStars.slotCount,
        thomasMannVisible: (tmPose && tmPose.visible) ? 1 : 0,
        fireworkWatchers: lastState.fireworks.watchers ? watcherSlots.length : 0,
        fireworkReflections: lastState.fireworks.august1Active
          ? aug1Barges.length
          : (lastState.fireworks.nyeActive ? nyeBarges.length : 0),
      };

      publishTelemetry(ctx);
    },

    getDrawables(cam, ctx) {
      if (!ctx || typeof ctx.toX !== 'function' || typeof ctx.toY !== 'function') return [];
      if (!initialized) ensureBarges(ctx.depthMgr);

      const st = lastState;
      if (!st || st.activeList.length === 0) {
        cachedInspectables = [];
        return [];
      }

      const drawables = [];
      const inspectables = [];
      const worldW = Number.isFinite(ctx.worldW) && ctx.worldW > 0 ? ctx.worldW : 27971;
      const worldH = Number.isFinite(ctx.worldH) && ctx.worldH > 0 ? ctx.worldH : 12294;
      const wScale = Number.isFinite(ctx.wScale) && ctx.wScale > 0 ? ctx.wScale : 2.2727;
      const tSec = Number.isFinite(ctx.tSec) ? ctx.tSec : 0;
      const s = Number.isFinite(ctx.s) && ctx.s > 0 ? ctx.s : 1;
      const mode = typeof ctx.mode === 'string' ? ctx.mode : 'day';
      const isNight = Boolean(ctx.isNight);
      const depthMgr = ctx.depthMgr;
      const effCam = cam || ctx.cam || null;
      const camW = effCam && Number.isFinite(effCam.width) ? effCam.width : 1280;
      const camH = effCam && Number.isFinite(effCam.height) ? effCam.height : 800;
      const useDetail = s >= 0.35;
      const walkerBounds = { ex: 4.5 * wScale, eyUp: 9.5 * wScale, eyDn: 3.5 * wScale };

      // ---------------------------------------------------------------------
      // 1A. SIMULTANEOUS PIXEL UMBRELLA BLOOM (ground_y)
      // ---------------------------------------------------------------------
      if (st.umbrellas) {
        const weatherSnap = ctx.weather || ctx.weatherSnap || (ctx.shared && ctx.shared.weather) || null;
        const isRealRain = Boolean(weatherSnap && weatherSnap.condition === 'rain');
        const walkers = gatherActiveWalkers(ctx);
        const effBloom = Math.max(0.2, bloomFrac > 0 ? bloomFrac : 1.0);
        seenWalkerIds.clear();
        for (let i = 0; i < walkers.length; i++) {
          const w = walkers[i];
          if (!w || !Number.isFinite(w.u) || !Number.isFinite(w.v)) continue;
          const wid = w.id != null ? String(w.id) : `w_${i}`;
          if (seenWalkerIds.has(wid)) continue;
          seenWalkerIds.add(wid);

          // At detail zoom during real rain, citizens.js + drawMiniPersonV2 already renders
          // umbrellas for cit:* citizens with stride bounce, facing, and depth masking.
          // Skip duplicating them here; still draw cit:* at overview zoom (s < 0.35) or
          // when eggOverride === 'umbrellas' forces umbrellas on a non-rainy day.
          if (useDetail && isRealRain && wid.startsWith('cit:')) continue;

          const sx = ctx.toX(w.u);
          const sy = ctx.toY(w.v);
          if (typeof ctx.inView === 'function' && !ctx.inView(sx, sy, 32)) continue;

          const col = UMBRELLA_PALETTE[hashString(wid) % UMBRELLA_PALETTE.length];
          const wy = w.v * worldH;

          if (!useDetail) {
            drawables.push({
              layer: 'ground_y',
              sortY: wy + 1.5,
              depthMasked: false,
              draw(targetCtx) {
                const px = Math.round(ctx.toX(w.u));
                const py = Math.round(ctx.toY(w.v) - 2);
                const bw = Math.max(1, Math.round(3 * effBloom));
                const bh = Math.max(1, Math.round(2 * effBloom));
                targetCtx.fillStyle = shadeHex(col, 1.0, mode);
                targetCtx.fillRect(px - Math.floor(bw * 0.5), py - bh, bw, bh);
              },
            });
          } else {
            drawables.push({
              layer: 'ground_y',
              sortY: wy + 1.5,
              depthMasked: false,
              draw(targetCtx) {
                const p = Math.max(0.75, s * 0.92);
                const cx = Math.round(ctx.toX(w.u) + 0.3 * p);
                const cy = Math.round(ctx.toY(w.v) - 7.6 * p);
                const rx = Math.max(2.4, 2.7 * p) * effBloom;
                const ry = Math.max(1.3, 1.45 * p) * effBloom;
                targetCtx.fillStyle = shadeHex(col, 1.0, mode);
                targetCtx.beginPath();
                targetCtx.ellipse(cx, cy, rx, ry, 0, Math.PI, 0);
                targetCtx.closePath();
                targetCtx.fill();
                // Dark rim
                targetCtx.fillStyle = 'rgba(15, 23, 42, 0.45)';
                targetCtx.fillRect(Math.round(cx - rx), Math.round(cy), Math.max(2, Math.round(rx * 2)), Math.max(1, Math.round(0.45 * p)));
                // 1px specular ridge highlight
                if (p >= 0.85) {
                  targetCtx.fillStyle = 'rgba(255, 255, 255, 0.34)';
                  targetCtx.fillRect(Math.round(cx - rx * 0.45), Math.round(cy - ry * 0.72), Math.max(1, Math.round(rx * 0.75)), Math.max(1, Math.round(0.5 * p)));
                }
              },
            });
          }
        }
      }

      // ---------------------------------------------------------------------
      // 1B. 3-PIXEL SNOWMEN & RECESS SNOWBALL FIGHTS (ground_y + air)
      // ---------------------------------------------------------------------
      if (st.snowmen) {
        for (let i = 0; i < snowmenSlots.length; i++) {
          const sl = snowmenSlots[i];
          const sx = ctx.toX(sl.u);
          const sy = ctx.toY(sl.v);
          if (typeof ctx.inView === 'function' && !ctx.inView(sx, sy, 32)) continue;

          const wx = sl.u * worldW;
          const wy = sl.v * worldH;
          const d16 = (depthMgr && typeof depthMgr.evalWalkerD16 === 'function')
            ? depthMgr.evalWalkerD16(wx, wy, sl.elevM, worldW, worldH, false)
            : 0;

          drawables.push({
            layer: 'ground_y',
            sortY: wy,
            depthMasked: Boolean(useDetail && depthMgr && d16),
            wx,
            wy,
            bounds: walkerBounds,
            d16,
            extraVertPx: 1.5,
            draw(targetCtx) {
              drawSnowman(targetCtx, ctx.toX(sl.u), ctx.toY(sl.v), s, sl, mode);
            },
          });

          if (i < 6) {
            inspectables.push({
              kind: 'easter_egg',
              id: `easter_egg:${sl.id}`,
              wx,
              wy,
              radiusCss: 10,
              title: 'Kilchberg Snowman',
              sub: sl.label,
              specs: [
                ['Location', sl.label],
                ['Area', sl.group === 'schoolyard' ? 'Schoolyard' : (sl.group === 'park' ? 'Park' : 'Residential Yard')],
              ],
            });
          }
        }
      }

      if (st.schoolRecessPlay) {
        for (let yi = 0; yi < RECESS_PLAY_COURTYARDS.length; yi++) {
          const yard = RECESS_PLAY_COURTYARDS[yi];
          if (typeof ctx.boxInView === 'function' && !ctx.boxInView(yard.u - 0.008, yard.v - 0.008, yard.u + 0.008, yard.v + 0.008)) {
            continue;
          }
          inspectables.push({
            kind: 'easter_egg',
            id: `easter_egg:recess_${yard.id}`,
            wx: yard.u * worldW,
            wy: yard.v * worldH,
            radiusCss: 16,
            title: `Znünipause Schoolyard Play · ${yard.name}`,
            sub: 'Kilchberg Volksschule Recess (Fangen & Znüni)',
            specs: [
              ['Courtyard', yard.name],
              ['Windows', '09:50–10:15 Znünipause & 13:15–13:35 Pre-Class'],
            ],
          });

          for (let ki = 0; ki < yard.nKids; ki++) {
            const h = hashCoords(yi * 17 + ki, 41, 0x7A6C);
            const isChaser = ki < 3; // 3 kids playing tag (Fangen) in an energetic figure-8 / orbit, rest in Znüni chat circle
            const ang = isChaser
              ? (tSec * (1.25 + (ki % 2) * 0.18) + ki * 2.09 + yi)
              : ((ki - 3) * 2.2 + yi * 0.7);
            const ru = isChaser ? 0.0018 : 0.0009;
            const rv = isChaser ? 0.0010 : 0.0006;
            const ku = yard.u + (isChaser ? Math.cos(ang) * ru : (0.0007 + Math.cos(ang) * ru));
            const kv = yard.v + (isChaser ? Math.sin(ang * 2) * rv * 0.75 : (0.0004 + Math.sin(ang) * rv));
            if (depthMgr && typeof depthMgr.isOccUV === 'function' && depthMgr.isOccUV(ku, kv)) continue;
            const kwx = ku * worldW;
            const kwy = kv * worldH;
            let d16K = (depthMgr && typeof depthMgr.evalWalkerD16 === 'function')
              ? depthMgr.evalWalkerD16(kwx, kwy, yard.elevM, worldW, worldH, false)
              : 0;
            if (depthMgr && typeof depthMgr.guardGroundWalkerD16 === 'function') {
              d16K = depthMgr.guardGroundWalkerD16(ku, kv, d16K, false);
            }
            const coat = KID_WINTER_COATS[h % KID_WINTER_COATS.length];
            const pants = WATCHER_PANTS[(h >>> 4) % WATCHER_PANTS.length];
            const vest = (ki % 2 === 0) ? ((ki & 2) ? '#fb923c' : '#facc15') : null;
            const facing = isChaser ? (-Math.sin(ang) >= 0 ? 1 : -1) : (Math.cos(ang) >= 0 ? -1 : 1);

            drawables.push({
              layer: 'ground_y',
              sortY: kwy,
              depthMasked: Boolean(depthMgr && d16K),
              wx: kwx,
              wy: kwy,
              bounds: walkerBounds,
              d16: d16K,
              extraVertPx: 1.8,
              draw(targetCtx) {
                const px = ctx.toX(ku);
                const py = ctx.toY(kv);
                const sc = s * 0.80;
                drawMiniPersonV2(targetCtx, px, py, sc, {
                  coatCol: shadeHex(coat, 1.0, mode),
                  pantsCol: pants,
                  facing,
                  isNight,
                  isChatting: !isChaser,
                  isWaving: isChaser && Math.sin(tSec * 4.5 + ki) > 0.72,
                  phase: isChaser ? (tSec * 9.5 + ki * 1.4) : (tSec * 2.2 + ki),
                  canvasW: camW,
                  canvasH: camH,
                });
                if (vest) {
                  const p = Math.max(0.75, sc);
                  const vw = Math.max(2, Math.round(2.2 * p));
                  const vh = Math.max(2, Math.round(2.0 * p));
                  const vx = Math.round(px - vw * 0.5);
                  const vy = Math.round(py - 4.2 * p);
                  targetCtx.fillStyle = vest;
                  targetCtx.fillRect(vx, vy, vw, vh);
                  targetCtx.fillStyle = '#f8fafc';
                  targetCtx.fillRect(vx, vy + 1, vw, 1);
                }
              },
            });
          }
        }
      }

      if (st.snowballFight) {
        for (let ai = 0; ai < snowballArenas.length; ai++) {
          const arena = snowballArenas[ai];
          if (typeof ctx.boxInView === 'function' && !ctx.boxInView(arena.u - 0.008, arena.v - 0.008, arena.u + 0.008, arena.v + 0.008)) {
            continue;
          }

          inspectables.push({
            kind: 'easter_egg',
            id: `easter_egg:snowball_${arena.id}`,
            wx: arena.u * worldW,
            wy: arena.v * worldH,
            radiusCss: 14,
            title: `Recess Snowball Fight · ${arena.name}`,
            sub: 'Kilchberg Schoolyard Winter Recess',
            specs: [
              ['Schoolyard', arena.name],
              ['Players', '4 students (2 vs 2)'],
            ],
          });

          // 4 winter-clad kids
          for (let ki = 0; ki < arena.kids.length; ki++) {
            const kid = arena.kids[ki];
            const wx = kid.u * worldW;
            const wy = kid.v * worldH;
            // Sync throwing wave gesture with the arena's snowball cadence
            const ball0P = wrapPos(tSec + arena.balls[0].phaseSec, arena.balls[0].periodSec) / arena.balls[0].periodSec;
            const ball1P = wrapPos(tSec + arena.balls[1].phaseSec, arena.balls[1].periodSec) / arena.balls[1].periodSec;
            const isThrowing = (ki === 0 && ball0P < 0.22) || (ki === 3 && ball1P < 0.22) || ((ki === 1 || ki === 2) && Math.sin(tSec * 2.5 + kid.phaseOffset) > 0.65);

            if (!useDetail) {
              drawables.push({
                layer: 'ground_y',
                sortY: wy,
                depthMasked: false,
                draw(targetCtx) {
                  targetCtx.fillStyle = shadeHex(kid.coat, 1.0, mode);
                  targetCtx.fillRect(Math.round(ctx.toX(kid.u) - 1), Math.round(ctx.toY(kid.v) - 2), 2, 3);
                },
              });
            } else {
              const d16K = (depthMgr && typeof depthMgr.evalWalkerD16 === 'function')
                ? depthMgr.evalWalkerD16(wx, wy, arena.elevM, worldW, worldH, false)
                : 0;
              drawables.push({
                layer: 'ground_y',
                sortY: wy,
                depthMasked: Boolean(depthMgr && d16K),
                wx,
                wy,
                bounds: walkerBounds,
                d16: d16K,
                extraVertPx: 1.5,
                draw(targetCtx) {
                  drawMiniPersonV2(targetCtx, ctx.toX(kid.u), ctx.toY(kid.v), s * 0.78, {
                    coatCol: shadeHex(kid.coat, 1.0, mode),
                    pantsCol: kid.pants,
                    hatCol: kid.hat,
                    scarfCol: kid.scarf,
                    facing: kid.facing,
                    isNight,
                    isWaving: isThrowing,
                    phase: tSec * 3.8 + kid.phaseOffset,
                    canvasW: camW,
                    canvasH: camH,
                  });
                },
              });
            }
          }

          // 2 parabolic snowballs in flight + snowflake impact bursts (air)
          drawables.push({
            layer: 'air',
            sortY: arena.v * worldH,
            draw(targetCtx) {
              for (let bi = 0; bi < arena.balls.length; bi++) {
                const ball = arena.balls[bi];
                const p = wrapPos(tSec + ball.phaseSec, ball.periodSec) / ball.periodSec;
                const fromKid = arena.kids[ball.fromIdx];
                const toKid = arena.kids[ball.toIdx];
                const x0 = ctx.toX(fromKid.u);
                const y0 = ctx.toY(fromKid.v) - 3.2 * s;
                const x1 = ctx.toX(toKid.u);
                const y1 = ctx.toY(toKid.v) - 3.2 * s;

                if (p < 0.88) {
                  const fp = p / 0.88;
                  const bx = x0 + (x1 - x0) * fp;
                  const by = y0 + (y1 - y0) * fp - Math.sin(fp * Math.PI) * 10 * s;
                  const sz = Math.max(2, Math.round(1.6 * s));
                  targetCtx.fillStyle = '#ffffff';
                  targetCtx.fillRect(Math.round(bx - sz * 0.5), Math.round(by - sz * 0.5), sz, sz);
                } else {
                  // 4-pixel snowflake impact burst
                  const bp = (p - 0.88) / 0.12;
                  const spread = (1.5 + bp * 4.0) * s;
                  const fade = Math.max(0, 1 - bp);
                  targetCtx.fillStyle = `rgba(241, 245, 249, ${fade.toFixed(2)})`;
                  const sz = Math.max(1, Math.round(1.1 * s));
                  targetCtx.fillRect(Math.round(x1 - spread), Math.round(y1 - spread * 0.6), sz, sz);
                  targetCtx.fillRect(Math.round(x1 + spread), Math.round(y1 - spread * 0.6), sz, sz);
                  targetCtx.fillRect(Math.round(x1 - spread * 0.7), Math.round(y1 + spread * 0.5), sz, sz);
                  targetCtx.fillRect(Math.round(x1 + spread * 0.7), Math.round(y1 + spread * 0.5), sz, sz);
                }
              }
            },
          });
        }
      }

      // ---------------------------------------------------------------------
      // 2A. RARE 5-MINUTE PINK-GOLD SWISS ALPENGLOW (water_fx + landmark + overlay)
      // ---------------------------------------------------------------------
      if (st.alpenglow.active && st.alpenglow.intensity > 0.01) {
        const intensity = st.alpenglow.intensity;

        // 1. Lake Zürich rose-gold shimmer (water_fx)
        drawables.push({
          layer: 'water_fx',
          sortY: 0,
          draw(targetCtx) {
            for (let i = 0; i < ALPENGLOW_LAKE_POINTS.length; i++) {
              const pu = ALPENGLOW_LAKE_POINTS[i][0];
              const pv = ALPENGLOW_LAKE_POINTS[i][1];
              if (!isLakeWaterUV(depthMgr, pu, pv)) continue;
              const lx = ctx.toX(pu);
              const ly = ctx.toY(pv);
              if (typeof ctx.inView === 'function' && !ctx.inView(lx, ly, 120)) continue;

              const pulse = 0.82 + 0.18 * Math.sin(tSec * 1.1 + i * 1.3);
              const colorKey = i % 2 === 0 ? '255,158,176' : '255,204,132';
              blitGlow(
                targetCtx,
                lx,
                ly,
                Math.max(24, 48 * s),
                colorKey,
                0.22 * intensity * pulse,
                Math.max(10, 18 * s),
              );

              // Delicate horizontal alpine water glint bars
              targetCtx.fillStyle = i % 2 === 0
                ? `rgba(255, 182, 198, ${(0.34 * intensity * pulse).toFixed(3)})`
                : `rgba(255, 220, 160, ${(0.32 * intensity * pulse).toFixed(3)})`;
              const bw = Math.max(5, Math.round((12 + (i % 3) * 4) * s));
              const ox = Math.sin(tSec * 2.2 + i * 1.9) * 3.0 * s;
              targetCtx.fillRect(Math.round(lx + ox - bw * 0.5), Math.round(ly), bw, Math.max(1, Math.round(1.0 * s)));
            }
          },
        });

        // 2. Reformierte Kirche Kilchberg & ridge landmarks (landmark)
        drawables.push({
          layer: 'landmark',
          sortY: 0,
          draw(targetCtx) {
            for (let i = 0; i < ALPENGLOW_LANDMARKS.length; i++) {
              const lm = ALPENGLOW_LANDMARKS[i];
              const lx = ctx.toX(lm.u);
              const ly = ctx.toY(lm.v);
              if (typeof ctx.inView === 'function' && !ctx.inView(lx, ly, 96)) continue;

              const rad = Math.max(16, lm.radius * s);
              blitGlow(targetCtx, lx, ly, rad, '255,158,176', (lm.primary ? 0.34 : 0.24) * intensity);
              blitGlow(targetCtx, lx + 4 * s, ly - 3 * s, rad * 0.65, '255,204,132', (lm.primary ? 0.28 : 0.18) * intensity);

              if (lm.spireU != null && lm.spireV != null) {
                const spX = ctx.toX(lm.spireU);
                const spY = ctx.toY(lm.spireV);
                blitGlow(targetCtx, spX, spY, Math.max(10, 18 * s), '255,214,150', 0.36 * intensity);
                targetCtx.fillStyle = `rgba(255, 210, 175, ${(0.55 * intensity).toFixed(3)})`;
                const rimW = Math.max(1, Math.round(1.4 * s));
                const rimH = Math.max(3, Math.round(6.5 * s));
                targetCtx.fillRect(Math.round(spX - rimW * 0.5), Math.round(spY - rimH * 0.5), rimW, rimH);
              }
            }
          },
        });

        // 3. Delicate pink-gold alpine atmospheric wash (overlay)
        drawables.push({
          layer: 'overlay',
          sortY: 0,
          draw(targetCtx) {
            const w = camW > 0 ? camW : 1280;
            const h = camH > 0 ? camH : 800;
            targetCtx.fillStyle = `rgba(255, 142, 168, ${(0.11 * intensity).toFixed(3)})`;
            targetCtx.fillRect(0, 0, w, h);
            targetCtx.fillStyle = `rgba(255, 196, 128, ${(0.08 * intensity).toFixed(3)})`;
            targetCtx.fillRect(0, 0, w, h);
          },
        });
      }

      // ---------------------------------------------------------------------
      // 2B. LAKE-REFLECTED SHOOTING STARS / PERSEIDS (air + water_fx)
      // ---------------------------------------------------------------------
      if (st.shootingStars.active && st.shootingStars.slotCount > 0) {
        const slotCfg = st.shootingStars.isPerseids ? PERSEID_SLOTS : NORMAL_METEOR_SLOTS;
        const activeMeteors = [];
        const dur = 0.85;
        for (let i = 0; i < slotCfg.length; i++) {
          const cfg = slotCfg[i];
          const shifted = tSec + cfg.phaseSec;
          const cycleIdx = Math.floor(shifted / cfg.periodSec);
          const localT = wrapPos(shifted, cfg.periodSec);
          if (localT >= dur) continue;

          const p = localT / dur;
          const h = hashCoords(i + 7, cycleIdx + 19, 0x57A8);
          const u0 = 0.54 + ((h & 0xff) / 255) * 0.34;
          const v0 = 0.08 + (((h >>> 8) & 0xff) / 255) * 0.20;
          const du = -0.035 - (((h >>> 16) & 0xff) / 255) * 0.040;
          const dv = 0.035 + (((h >>> 24) & 0xff) / 255) * 0.030;
          const fade = Math.sin(p * Math.PI);
          activeMeteors.push({ i, p, u0, v0, du, dv, fade });
        }

        if (activeMeteors.length > 0) {
          // Sky meteor streaks (air)
          drawables.push({
            layer: 'air',
            sortY: 0,
            draw(targetCtx) {
              const tailSteps = 10;
              for (let mi = 0; mi < activeMeteors.length; mi++) {
                const m = activeMeteors[mi];
                const headU = m.u0 + m.du * m.p;
                const headV = m.v0 + m.dv * m.p;
                const hx = ctx.toX(headU);
                const hy = ctx.toY(headV);

                // 10-step fading pixel tail
                for (let k = tailSteps; k >= 1; k--) {
                  const tp = Math.max(0, m.p - k * 0.032);
                  const tu = m.u0 + m.du * tp;
                  const tv = m.v0 + m.dv * tp;
                  const tx = ctx.toX(tu);
                  const ty = ctx.toY(tv);
                  const tailFade = m.fade * (1 - k / (tailSteps + 1));
                  targetCtx.globalAlpha = Math.max(0, Math.min(1, tailFade * 0.85));
                  targetCtx.fillStyle = k <= 3 ? '#e0f2fe' : '#bae6fd';
                  const tSz = Math.max(1, Math.round((1.5 - k * 0.08) * s));
                  targetCtx.fillRect(Math.round(tx - tSz * 0.5), Math.round(ty - tSz * 0.5), tSz, tSz);
                }
                targetCtx.globalAlpha = 1;

                // Bright pixel head + cool halo
                blitGlow(targetCtx, hx, hy, Math.max(4, 6 * s), 'cool', 0.45 * m.fade);
                const hSz = Math.max(2, Math.round(1.9 * s));
                targetCtx.fillStyle = m.p < 0.35 ? '#ffffff' : '#fef9c3';
                targetCtx.globalAlpha = Math.min(1, m.fade * 1.1);
                targetCtx.fillRect(Math.round(hx - hSz * 0.5), Math.round(hy - hSz * 0.5), hSz, hSz);
                targetCtx.globalAlpha = 1;
              }
            },
          });

          // Lake Zürich mirror-reflected meteor streaks with inverted vertical slope (water_fx)
          drawables.push({
            layer: 'water_fx',
            sortY: 0,
            draw(targetCtx) {
              const tailSteps = 10;
              for (let mi = 0; mi < activeMeteors.length; mi++) {
                const m = activeMeteors[mi];
                const baseReflV = Math.max(0.46, Math.min(0.84, 0.90 - m.v0 * 0.68));
                const reflDv = -m.dv * 0.55; // Inverted vertical slope!

                for (let k = tailSteps; k >= 0; k--) {
                  const tp = Math.max(0, m.p - k * 0.032);
                  const ru = m.u0 + m.du * tp;
                  const rv = Math.max(0.46, Math.min(0.84, baseReflV + reflDv * tp));
                  if (!isLakeWaterUV(depthMgr, ru, rv)) continue;

                  const rippleX = Math.sin(tSec * 9.0 + k + m.i * 2.1) * 1.4 * s;
                  const rx = ctx.toX(ru) + rippleX;
                  const ry = ctx.toY(rv);
                  const stepFade = m.fade * (k === 0 ? 0.65 : (1 - k / (tailSteps + 1)) * 0.52);
                  targetCtx.globalAlpha = Math.max(0, Math.min(1, stepFade));
                  targetCtx.fillStyle = k === 0 ? '#e0f2fe' : '#7dd3fc';
                  const sz = Math.max(1, Math.round((k === 0 ? 1.8 : 1.3) * s));
                  targetCtx.fillRect(Math.round(rx - sz * 0.5), Math.round(ry - sz * 0.5), sz, sz);
                }
                targetCtx.globalAlpha = 1;
              }
            },
          });
        }
      }

      // ---------------------------------------------------------------------
      // 3. THOMAS MANN'S MISTY AUTUMN DUSK STROLL (ground_y + air mist)
      // ---------------------------------------------------------------------
      if (st.thomasMann) {
        const tm = evalThomasMannPose(tSec, worldW, worldH);
        if (tm.visible) {
          const tx = ctx.toX(tm.u);
          const ty = ctx.toY(tm.v);
          const inFrustum = typeof ctx.inView !== 'function' || ctx.inView(tx, ty, 96);
          if (inFrustum) {
            if (tm.alpha > 0.15) {
              inspectables.push({
                kind: 'easter_egg',
                id: 'easter_egg:thomas_mann',
                wx: tm.wx,
                wy: tm.wy,
                radiusCss: 14,
                title: 'Thomas Mann · Evening Stroll',
                sub: 'Alte Landstrasse → Reformierte Kirche Kilchberg',
                specs: [
                  ['Resident', 'Alte Landstrasse 39, Kilchberg (1954–1955)'],
                  ['Phase', tm.phaseLabel],
                  ['Mood', 'Misty Autumn Dusk'],
                ],
              });
            }

            const d16Tm = (depthMgr && typeof depthMgr.evalWalkerD16 === 'function')
              ? depthMgr.evalWalkerD16(tm.wx, tm.wy, 482, worldW, worldH, false)
              : 0;

            drawables.push({
              layer: 'ground_y',
              sortY: tm.wy,
              depthMasked: Boolean(useDetail && depthMgr && d16Tm),
              wx: tm.wx,
              wy: tm.wy,
              bounds: walkerBounds,
              d16: d16Tm,
              extraVertPx: 2.0,
              draw(targetCtx) {
                const px = ctx.toX(tm.u);
                const py = ctx.toY(tm.v);
                targetCtx.save();
                targetCtx.globalAlpha = tm.alpha;
                if (!useDetail) {
                  targetCtx.fillStyle = shadeHex('#8c7d6b', 1.0, mode);
                  targetCtx.fillRect(Math.round(px - 1), Math.round(py - 3), 3, 4);
                } else {
                  drawMiniPersonV2(targetCtx, px, py, s * 0.96, {
                    coatCol: shadeHex('#8c7d6b', 1.0, mode),
                    pantsCol: '#1e293b',
                    hatCol: '#27272a',
                    hairCol: '#d4d4d8',
                    facing: tm.facing,
                    isNight,
                    phase: tm.stridePhase,
                    canvasW: camW,
                    canvasH: camH,
                  });
                  // Subtle dark walking cane in front hand
                  if (s >= 0.7) {
                    const p = Math.max(0.75, s * 0.96);
                    targetCtx.strokeStyle = '#1f2937';
                    targetCtx.lineWidth = Math.max(1, 0.65 * p);
                    targetCtx.beginPath();
                    targetCtx.moveTo(px + tm.facing * 1.15 * p, py - 2.6 * p);
                    targetCtx.lineTo(px + tm.facing * 2.15 * p, py + 0.1 * p);
                    targetCtx.stroke();
                  }
                }
                targetCtx.restore();
              },
            });

            // Drifting silver-grey autumn mist wisps along Alte Landstrasse & Kirche terrace (air)
            drawables.push({
              layer: 'air',
              sortY: tm.wy,
              draw(targetCtx) {
                const mistAlpha = 0.22 * (0.45 + 0.55 * tm.alpha);
                targetCtx.fillStyle = `rgba(203, 213, 225, ${mistAlpha.toFixed(3)})`;
                for (let wi = 0; wi < 6; wi++) {
                  const driftX = Math.sin(tSec * 0.45 + wi * 1.4) * 14 * s;
                  const driftY = Math.cos(tSec * 0.32 + wi * 1.9) * 4 * s;
                  const anchor = wi < 3 ? [tm.u, tm.v] : [0.29732, 0.32408];
                  const mx = ctx.toX(anchor[0]) + driftX + (wi - 2.5) * 8 * s;
                  const my = ctx.toY(anchor[1]) + driftY - (2 + (wi % 3) * 2.2) * s;
                  const mw = Math.max(8, Math.round((14 + (wi % 3) * 5) * s));
                  const mh = Math.max(2, Math.round(2.4 * s));
                  targetCtx.fillRect(Math.round(mx - mw * 0.5), Math.round(my - mh * 0.5), mw, mh);
                }
              },
            });
          }
        }
      }

      // ---------------------------------------------------------------------
      // 4. LAKE-REFLECTED FIREWORKS + WATCHERS (1. August & New Year's Eve)
      // ---------------------------------------------------------------------
      if (st.fireworks.reflections || st.fireworks.watchers) {
        const isAug1 = st.fireworks.august1Active;
        const isNye = st.fireworks.nyeActive;
        const barges = isAug1 ? aug1Barges : nyeBarges;
        const cadenceScale = (isNye && st.fireworks.nyeFinale) ? 0.68 : 1.0;

        if (st.fireworks.reflections && barges.length > 0) {
          if (typeof ctx.boxInView !== 'function' || ctx.boxInView(0.56, 0.48, 0.82, 0.78)) {
            // Compute exact shell states (100% identical formula to municipal_events.js for 1. August!)
            const shells = [];
            const seedSalt = isAug1 ? 0x801 : 0x1231;
            for (let bi = 0; bi < barges.length; bi++) {
              const b = barges[bi];
              const effPeriod = b.periodSec * cadenceScale;
              const shifted = tSec + b.phaseSec;
              const cycleIdx = Math.floor(shifted / effPeriod);
              const prog = wrapPos(shifted, effPeriod) / effPeriod;
              const jHash = hashCoords(bi + 11, cycleIdx + 37, seedSalt);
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

            // Upside-down inverted starburst reflections on Lake Zürich (water_fx) — BOTH 1. August & NYE
            drawables.push({
              layer: 'water_fx',
              sortY: 0,
              draw(targetCtx) {
                drawFireworkReflection(targetCtx, shells, ctx, cam || ctx.cam, worldW, worldH, s, tSec, depthMgr);
              },
            });

            // Sky bursts on air layer — STRICTLY ONLY on NYE (NEVER on 1. August: municipal_events.js owns those!)
            if (st.fireworks.drawSkyBursts && isNye && !isAug1) {
              drawables.push({
                layer: 'air',
                sortY: 0,
                draw(targetCtx) {
                  drawNyeSkyBursts(targetCtx, shells, ctx, s);
                },
              });
            }
          }
        }

        // 24 Dorfplatz & Lakefront Firework Watchers (ground_y)
        if (st.fireworks.watchers) {
          const isWinterWardrobe = isNye;
          for (let wi = 0; wi < watcherSlots.length; wi++) {
            const w = watcherSlots[wi];
            const sx = ctx.toX(w.u);
            const sy = ctx.toY(w.v);
            if (typeof ctx.inView === 'function' && !ctx.inView(sx, sy, 40)) continue;

            const wx = w.u * worldW;
            const wy = w.v * worldH;
            const coat = isWinterWardrobe ? w.winterCoat : w.summerCoat;

            if (!useDetail) {
              drawables.push({
                layer: 'ground_y',
                sortY: wy,
                depthMasked: false,
                draw(targetCtx) {
                  targetCtx.fillStyle = shadeHex(coat, 1.0, mode);
                  targetCtx.fillRect(Math.round(ctx.toX(w.u) - 1), Math.round(ctx.toY(w.v) - 2), 2, 3);
                },
              });
              continue;
            }

            const d16W = (depthMgr && typeof depthMgr.evalWalkerD16 === 'function')
              ? depthMgr.evalWalkerD16(wx, wy, w.elevM, worldW, worldH, false)
              : 0;
            const cheering = Math.sin(tSec * 1.6 + w.cheerSeed) > 0.45;

            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: Boolean(depthMgr && d16W),
              wx,
              wy,
              bounds: walkerBounds,
              d16: d16W,
              extraVertPx: 2.0,
              draw(targetCtx) {
                drawMiniPersonV2(targetCtx, ctx.toX(w.u), ctx.toY(w.v), s * 0.88, {
                  coatCol: shadeHex(coat, 1.0, mode),
                  pantsCol: w.pants,
                  hairCol: w.hair,
                  scarfCol: isWinterWardrobe ? w.scarf : null,
                  hatCol: isWinterWardrobe ? w.hat : null,
                  facing: 1, // Looking SE toward Lake Zürich fireworks
                  isNight: true,
                  phase: 0,
                  isWaving: cheering,
                  isChatting: !cheering,
                  canvasW: camW,
                  canvasH: camH,
                });
              },
            });
          }

          // Inspectable cluster anchor at Bendlikon Pier & Dorfplatz
          inspectables.push({
            kind: 'easter_egg',
            id: isAug1 ? 'easter_egg:watchers_aug1' : 'easter_egg:watchers_nye',
            wx: 0.595 * worldW,
            wy: 0.558 * worldH,
            radiusCss: 16,
            title: isAug1 ? '1. August Lakefront Watchers' : 'New Year\'s Eve Lakefront Watchers',
            sub: 'Dorfplatz, Bendlikon Pier & Navillepark',
            specs: [
              ['Occasion', isAug1 ? 'Swiss National Day (1. August)' : 'Silvester / New Year\'s Eve'],
              ['Spectators', `${watcherSlots.length} Kilchberg residents`],
            ],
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
      return {
        umbrellas: counts.umbrellas,
        snowmen: counts.snowmen,
        snowballKids: counts.snowballKids,
        shootingStars: counts.shootingStars,
        thomasMannVisible: counts.thomasMannVisible,
        fireworkWatchers: counts.fireworkWatchers,
        fireworkReflections: counts.fireworkReflections,
      };
    },

    destroy() {
      aug1Barges = [];
      nyeBarges = [];
      seenWalkerIds.clear();
      cachedInspectables = [];
      prevUmbrellasActive = false;
      rainOnsetTSec = null;
      bloomFrac = 0;
      lastJumpNonce = null;
      lastState = null;
      counts = {
        umbrellas: 0,
        snowmen: 0,
        snowballKids: 0,
        shootingStars: 0,
        thomasMannVisible: 0,
        fireworkWatchers: 0,
        fireworkReflections: 0,
      };
      initialized = false;
    },
  };
}
