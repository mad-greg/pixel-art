/**
 * Organized Sports & Citizen Teams Plugin (Kilchberg v15.0 — Wave 3).
 *
 * Brings real Kilchberg citizens from `docs/data/kilchberg_citizens.json` into
 * deterministic, clock-driven organized sports across Kilchberg:
 *   1. FC Kilchberg 6v6 Soccer Matches & Floodlit Evening Training (Sportplatz Hochweid)
 *      - Real citizen rosters in Royal Blue/White vs Red/Gold kits
 *      - 100% analytical 1-2-2-1 match state machine: passing, angled shots,
 *        goalkeeper lateral dive animations, 3D parabolic ball physics with bounce
 *        & ground shadow, goal celebrations with pixel confetti sparks
 *      - Zero double-draw coordination with `sports.js` (yields daytime pitch
 *        players when `sports.js` is active, complementing with non-overlapping
 *        team benches, coach, warming-up subs, arrival/departure squads, synced
 *        goal-celebration FX, and named citizen roster inspectable)
 *   2. Lauftreff Kilchberg (Lakeside Running Group)
 *      - Continuous ~290-pt lakefront promenade polyline (Morfanlage -> Bendlikon
 *        Pier -> Bendlikon -> Lindt Plaza -> Seebad -> Schooren)
 *      - Staggered pace-group pack of 6–7 real citizens in athletic kits/sweatbands
 *   3. Seebad Kilchberg Summer Beach Volleyball (2v2)
 *      - Sand court on open Seebad lawn (clear of pool, umbrellas, and jetty)
 *      - 4 real citizens executing serve -> bump -> set -> spike -> dive rallies
 *   4. TC Kilchberg Tennis Doubles / Interclub
 *      - Full 2v2 doubles match on Court 0 when `sports.js` is inactive; yields
 *        court players and renders Interclub clubhouse terrace warmup when active
 *
 * Hard guardrails:
 *   - 100% deterministic PRNG via hashCoords / hashString (zero unseeded RNG)
 *   - Zero per-frame radial gradient allocations (uses pre-cached blitGlow only)
 *   - 100% analytical rewind/fast-forward/seek invariance
 *   - Viewport-culled with fit-zoom LOD (s < 0.35) and detail zoom (s >= 0.35)
 */

import { hashCoords, hashString } from '../../sim/rng.js?v=20.0';
import { shadeHex } from '../../render/vehicles.js?v=20.0';
import { blitGlow, drawMiniPersonV2 } from '../draw.js?v=20.0';

const DAY_SEC = 86400;
const Z_METERS_TO_PX = 3.4;

// Default Sportplatz Hochweid geometry (overridden by animData.ambient.vignettes.sportplatz_hochweid)
const DEFAULT_PITCH = {
  center: [0.31344, 0.22808],
  half_l: [0.01366, -0.00941],
  half_w: [0.00507, 0.00951],
  elevM: 488.0,
  fallbackD16: 39218,
};

// Default TC Kilchberg Court 0 & clubhouse terrace
const DEFAULT_TC_COURT0 = {
  sw: [0.17328, 0.34316],
  ne: [0.17907, 0.33876],
  lat: [0.00074, 0.00126],
};
const TC_TERRACE_UV = [0.1635, 0.3695];
const TC_TERRACE_D16 = 33400;

// Seebad Kilchberg Beach Volleyball court (clear of seebad.js pool/umbrellas/jetty).
// v18 re-render: centre moved off the changing-room roof onto the open Seebad lawn
// (depth-map occ = 0 and 100% lawn pixels across a 1.25x-padded court footprint).
const BEACH_VOLLEY = {
  center: [0.4038, 0.7061],
  half_l: [0.00205, -0.00165],
  half_w: [0.00088, 0.00105],
  d16: 25620,
  elevM: 407.5,
};

// Fallback lakeside promenade polyline if animData.network.footpaths is absent
const FALLBACK_LAKE_POLY = [
  [0.66160, 0.48922, 0, 32392],
  [0.57943, 0.57290, 0, 29760],
  [0.51092, 0.59312, 0, 29032],
  [0.42198, 0.65275, 0, 27139],
  [0.37813, 0.70421, 0, 25479],
  [0.37207, 0.71187, 0, 25228],
];

// Team kits
const FC_HOME_KIT = {
  name: 'FC Kilchberg',
  jersey: '#1d4ed8',
  shorts: '#f8fafc',
  gkJersey: '#facc15',
  gkShorts: '#1e293b',
  coachCoat: '#1e3a8a',
};

const FC_AWAY_KIT = {
  name: 'FC Adliswil',
  jersey: '#dc2626',
  shorts: '#eab308',
  gkJersey: '#22c55e',
  gkShorts: '#1e293b',
  coachCoat: '#991b1b',
};

const RUNNER_KITS = [
  { coat: '#0284c7', pants: '#1e293b', band: '#facc15' },
  { coat: '#16a34a', pants: '#1f2937', band: '#f8fafc' },
  { coat: '#ea580c', pants: '#0f172a', band: '#fef08a' },
  { coat: '#7c3aed', pants: '#1e293b', band: '#38bdf8' },
  { coat: '#db2777', pants: '#1e293b', band: '#f8fafc' },
  { coat: '#0d9488', pants: '#111827', band: '#fde047' },
  { coat: '#2563eb', pants: '#1e293b', band: '#fb923c' },
];

const VOLLEY_KITS = [
  { team: 'A', coat: '#0284c7', pants: '#0f172a', band: '#f8fafc' },
  { team: 'A', coat: '#0ea5e9', pants: '#1e293b', band: '#f8fafc' },
  { team: 'B', coat: '#f97316', pants: '#1e293b', band: '#fef08a' },
  { team: 'B', coat: '#fb923c', pants: '#0f172a', band: '#fef08a' },
];

const TENNIS_KITS = [
  { team: 'A', coat: '#f8fafc', pants: '#1e3a8a', band: '#1d4ed8' },
  { team: 'A', coat: '#f1f5f9', pants: '#1d4ed8', band: '#f8fafc' },
  { team: 'B', coat: '#047857', pants: '#f8fafc', band: '#facc15' },
  { team: 'B', coat: '#059669', pants: '#1e293b', band: '#f8fafc' },
];

const DEFAULT_HAIRS = ['#2d241c', '#5c4028', '#8a6842', '#3a3430', '#b89458', '#6b4c35'];
const CONFETTI_COLORS = ['#1d4ed8', '#f8fafc', '#facc15', '#dc2626', '#38bdf8', '#22c55e'];

const FC_ROLES = ['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD'];

// Deterministic fallback citizens when kilchberg_citizens.json is not yet loaded
const FALLBACK_CITIZENS = [
  { id: 'fb_fc_h0', name: 'Lukas Meier', age: 29, ageGroup: 'adult', archetype: 'rail_commuter', hair: '#2d241c', coat: '#1d4ed8', neighborhood: 'Bendlikon' },
  { id: 'fb_fc_h1', name: 'Fabian Keller', age: 26, ageGroup: 'adult', archetype: 'remote_worker', hair: '#5c4028', coat: '#1d4ed8', neighborhood: 'Dorf' },
  { id: 'fb_fc_h2', name: 'Simon Weber', age: 31, ageGroup: 'adult', archetype: 'car_commuter', hair: '#8a6842', coat: '#1d4ed8', neighborhood: 'Hochweid' },
  { id: 'fb_fc_h3', name: 'Marc Brunner', age: 24, ageGroup: 'adult', archetype: 'bus_commuter', hair: '#3a3430', coat: '#1d4ed8', neighborhood: 'Schooren' },
  { id: 'fb_fc_h4', name: 'Noah Baumann', age: 22, ageGroup: 'adult', archetype: 'local_worker_lindt', hair: '#b89458', coat: '#1d4ed8', neighborhood: 'Bendlikon' },
  { id: 'fb_fc_h5', name: 'Janic Steiner', age: 27, ageGroup: 'adult', archetype: 'rail_commuter', hair: '#2d241c', coat: '#1d4ed8', neighborhood: 'Dorf' },
  { id: 'fb_fc_a0', name: 'Tobias Schmid', age: 30, ageGroup: 'adult', archetype: 'rail_commuter', hair: '#5c4028', coat: '#dc2626', neighborhood: 'Adliswil' },
  { id: 'fb_fc_a1', name: 'Daniel Frei', age: 28, ageGroup: 'adult', archetype: 'car_commuter', hair: '#3a3430', coat: '#dc2626', neighborhood: 'Hochweid' },
  { id: 'fb_fc_a2', name: 'Patrick Huber', age: 33, ageGroup: 'adult', archetype: 'remote_worker', hair: '#8a6842', coat: '#dc2626', neighborhood: 'Dorf' },
  { id: 'fb_fc_a3', name: 'Manuel Moser', age: 25, ageGroup: 'adult', archetype: 'bus_commuter', hair: '#2d241c', coat: '#dc2626', neighborhood: 'Schooren' },
  { id: 'fb_fc_a4', name: 'Reto Graf', age: 29, ageGroup: 'adult', archetype: 'local_worker_retail', hair: '#b89458', coat: '#dc2626', neighborhood: 'Bendlikon' },
  { id: 'fb_fc_a5', name: 'Sandro Zimmermann', age: 23, ageGroup: 'adult', archetype: 'rail_commuter', hair: '#5c4028', coat: '#dc2626', neighborhood: 'Dorf' },
  { id: 'fb_fc_hb0', name: 'Martin Widmer', age: 44, ageGroup: 'adult', archetype: 'local_worker_teacher', hair: '#3a3430', coat: '#1e3a8a', neighborhood: 'Hochweid' },
  { id: 'fb_fc_hb1', name: 'Joel Hofer', age: 19, ageGroup: 'teen', archetype: 'sekundarschule', hair: '#8a6842', coat: '#1d4ed8', neighborhood: 'Dorf' },
  { id: 'fb_fc_hb2', name: 'Timon Fischer', age: 21, ageGroup: 'adult', archetype: 'bus_commuter', hair: '#2d241c', coat: '#1d4ed8', neighborhood: 'Bendlikon' },
  { id: 'fb_fc_ab0', name: 'Stefan Wyss', age: 46, ageGroup: 'adult', archetype: 'car_commuter', hair: '#5c4028', coat: '#991b1b', neighborhood: 'Adliswil' },
  { id: 'fb_fc_ab1', name: 'Nico Bieri', age: 20, ageGroup: 'adult', archetype: 'rail_commuter', hair: '#3a3430', coat: '#dc2626', neighborhood: 'Schooren' },
  { id: 'fb_fc_ab2', name: 'Robin Lüthi', age: 24, ageGroup: 'adult', archetype: 'remote_worker', hair: '#b89458', coat: '#dc2626', neighborhood: 'Dorf' },
  { id: 'fb_run_0', name: 'Nina Brunner', age: 34, ageGroup: 'adult', archetype: 'remote_worker', hair: '#5c4028', coat: '#0284c7', neighborhood: 'Bendlikon' },
  { id: 'fb_run_1', name: 'Lea Schneider', age: 29, ageGroup: 'adult', archetype: 'rail_commuter', hair: '#8a6842', coat: '#16a34a', neighborhood: 'Schooren' },
  { id: 'fb_run_2', name: 'David Gerber', age: 38, ageGroup: 'adult', archetype: 'car_commuter', hair: '#2d241c', coat: '#ea580c', neighborhood: 'Dorf' },
  { id: 'fb_run_3', name: 'Sarah Müller', age: 31, ageGroup: 'adult', archetype: 'local_worker_sanatorium', hair: '#b89458', coat: '#7c3aed', neighborhood: 'Hochweid' },
  { id: 'fb_run_4', name: 'Florian Bachmann', age: 41, ageGroup: 'adult', archetype: 'rail_commuter', hair: '#3a3430', coat: '#db2777', neighborhood: 'Bendlikon' },
  { id: 'fb_run_5', name: 'Elena Roth', age: 27, ageGroup: 'adult', archetype: 'bus_commuter', hair: '#5c4028', coat: '#0d9488', neighborhood: 'Schooren' },
  { id: 'fb_run_6', name: 'Pascal Kunz', age: 35, ageGroup: 'adult', archetype: 'remote_worker', hair: '#2d241c', coat: '#2563eb', neighborhood: 'Dorf' },
  { id: 'fb_bv_0', name: 'Céline Vogler', age: 25, ageGroup: 'adult', archetype: 'rail_commuter', hair: '#b89458', coat: '#0284c7', neighborhood: 'Schooren' },
  { id: 'fb_bv_1', name: 'Jonas Sutter', age: 27, ageGroup: 'adult', archetype: 'remote_worker', hair: '#5c4028', coat: '#0ea5e9', neighborhood: 'Bendlikon' },
  { id: 'fb_bv_2', name: 'Laura Hartmann', age: 24, ageGroup: 'adult', archetype: 'bus_commuter', hair: '#8a6842', coat: '#f97316', neighborhood: 'Dorf' },
  { id: 'fb_bv_3', name: 'Marco Bühler', age: 28, ageGroup: 'adult', archetype: 'local_worker_lindt', hair: '#2d241c', coat: '#fb923c', neighborhood: 'Schooren' },
  { id: 'fb_tc_0', name: 'Andrea Kägi', age: 42, ageGroup: 'adult', archetype: 'remote_worker', hair: '#8a6842', coat: '#f8fafc', neighborhood: 'Dorf' },
  { id: 'fb_tc_1', name: 'Thomas Staub', age: 45, ageGroup: 'adult', archetype: 'car_commuter', hair: '#3a3430', coat: '#f1f5f9', neighborhood: 'Hochweid' },
  { id: 'fb_tc_2', name: 'Katrin Zbinden', age: 39, ageGroup: 'adult', archetype: 'rail_commuter', hair: '#5c4028', coat: '#047857', neighborhood: 'Bendlikon' },
  { id: 'fb_tc_3', name: 'Christoph Hug', age: 48, ageGroup: 'adult', archetype: 'local_worker_municipal', hair: '#2d241c', coat: '#059669', neighborhood: 'Dorf' },
];

// =============================================================================
// Utility helpers (100% pure, deterministic, defensive)
// =============================================================================

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function toFiniteOr(val, fallback) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function toPosFiniteOr(val, fallback) {
  return (typeof val === 'number' && Number.isFinite(val) && val > 0) ? val : fallback;
}

function isFiniteVec2(v) {
  return Array.isArray(v) && v.length >= 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]);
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

function deriveSeasonFromMonth(month) {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

function defaultTempForSeason(season) {
  if (season === 'summer') return 24;
  if (season === 'spring') return 18;
  if (season === 'autumn') return 13;
  return 3;
}

function resolveIsNight(clockSnap, sec) {
  if (clockSnap) {
    if (typeof clockSnap.isNight === 'boolean') return clockSnap.isNight;
    const preset = clockSnap.effectivePreset || clockSnap.autoPreset;
    if (preset === 'night') return true;
    if (preset === 'day' || preset === 'sunset') return false;
    if (typeof clockSnap.solarElevationDeg === 'number' && Number.isFinite(clockSnap.solarElevationDeg)) {
      return clockSnap.solarElevationDeg < -4;
    }
  }
  return sec < 5.5 * 3600 || sec >= 21.5 * 3600;
}

// =============================================================================
// 1. Pure Deterministic Schedule & Weather/Season Gate Evaluator
// =============================================================================

/**
 * Pure deterministic schedule & weather/season gate evaluator for all 4
 * organized Kilchberg sports programs.
 *
 * @param {object|null} clockSnap
 * @param {object|null} weatherSnap
 * @returns {{
 *   secOfDay: number,
 *   dayOfWeek: number,
 *   isWeekend: boolean,
 *   season: string,
 *   isNight: boolean,
 *   fcKilchberg: object,
 *   runningGroup: object,
 *   beachVolleyball: object,
 *   tennisInterclub: object
 * }}
 */
export function evalSportsTeamsSchedule(clockSnap, weatherSnap) {
  const sec = extractSecOfDay(clockSnap);
  const dayOfWeek = (clockSnap && Number.isInteger(clockSnap.dayOfWeek) && clockSnap.dayOfWeek >= 0 && clockSnap.dayOfWeek <= 6)
    ? clockSnap.dayOfWeek
    : 3; // Default Wednesday
  const isWeekend = (clockSnap && typeof clockSnap.isWeekend === 'boolean')
    ? clockSnap.isWeekend
    : (dayOfWeek === 0 || dayOfWeek === 6);
  const month = (clockSnap && Number.isInteger(clockSnap.month) && clockSnap.month >= 1 && clockSnap.month <= 12)
    ? clockSnap.month
    : 6;
  const season = (weatherSnap && typeof weatherSnap.season === 'string' && weatherSnap.season)
    ? weatherSnap.season
    : ((clockSnap && typeof clockSnap.season === 'string' && clockSnap.season)
      ? clockSnap.season
      : deriveSeasonFromMonth(month));
  const clockMode = (clockSnap && typeof clockSnap.clockMode === 'string') ? clockSnap.clockMode : 'live';
  const isNight = resolveIsNight(clockSnap, sec);

  const condition = (weatherSnap && typeof weatherSnap.condition === 'string') ? weatherSnap.condition : 'sunny';
  const precipIntensity = toFiniteOr(
    weatherSnap ? weatherSnap.precipIntensity : undefined,
    condition === 'rain' ? 0.72 : 0
  );
  const temperatureC = toFiniteOr(
    weatherSnap ? weatherSnap.temperatureC : undefined,
    defaultTempForSeason(season)
  );

  // Weather suppression gates
  const fcSuppressed = condition === 'snow' || (condition === 'rain' && precipIntensity >= 0.55);
  const runSuppressed = condition === 'snow' || (condition === 'rain' && precipIntensity >= 0.65);
  const beachSuppressed = condition === 'snow' || condition === 'rain';
  const tennisSuppressed = condition === 'snow' || condition === 'rain';

  // --- A. FC Kilchberg ---
  let fcPhase = 'idle';
  let fcSessionId = null;
  let fcSessionStartSec = 0;
  let fcSessionEndSec = 0;
  let fcFloodlit = false;
  let fcWindowProgress = 0;

  if (!fcSuppressed) {
    if (isWeekend && !isNight) {
      // Morning match: 10:00-12:00 (arrival 09:45-10:00, departure 12:00-12:15)
      if (sec >= 9.75 * 3600 && sec < 10 * 3600) {
        fcPhase = 'arriving';
        fcSessionId = 'weekend_morning';
        fcSessionStartSec = 10 * 3600;
        fcSessionEndSec = 12 * 3600;
        fcWindowProgress = (sec - 9.75 * 3600) / (0.25 * 3600);
      } else if (sec >= 10 * 3600 && sec < 12 * 3600) {
        fcPhase = 'match';
        fcSessionId = 'weekend_morning';
        fcSessionStartSec = 10 * 3600;
        fcSessionEndSec = 12 * 3600;
        fcWindowProgress = (sec - 10 * 3600) / (2 * 3600);
      } else if (sec >= 12 * 3600 && sec < 12.25 * 3600) {
        fcPhase = 'departing';
        fcSessionId = 'weekend_morning';
        fcSessionStartSec = 10 * 3600;
        fcSessionEndSec = 12 * 3600;
        fcWindowProgress = (sec - 12 * 3600) / (0.25 * 3600);
      } else if (sec >= 13.75 * 3600 && sec < 14 * 3600) {
        // Afternoon match: 14:00-16:30 (arrival 13:45-14:00, departure 16:30-16:45)
        fcPhase = 'arriving';
        fcSessionId = 'weekend_afternoon';
        fcSessionStartSec = 14 * 3600;
        fcSessionEndSec = 16.5 * 3600;
        fcWindowProgress = (sec - 13.75 * 3600) / (0.25 * 3600);
      } else if (sec >= 14 * 3600 && sec < 16.5 * 3600) {
        fcPhase = 'match';
        fcSessionId = 'weekend_afternoon';
        fcSessionStartSec = 14 * 3600;
        fcSessionEndSec = 16.5 * 3600;
        fcWindowProgress = (sec - 14 * 3600) / (2.5 * 3600);
      } else if (sec >= 16.5 * 3600 && sec < 16.75 * 3600) {
        fcPhase = 'departing';
        fcSessionId = 'weekend_afternoon';
        fcSessionStartSec = 14 * 3600;
        fcSessionEndSec = 16.5 * 3600;
        fcWindowProgress = (sec - 16.5 * 3600) / (0.25 * 3600);
      }
    } else if (!isWeekend && dayOfWeek >= 2 && dayOfWeek <= 5) {
      // Tue-Fri floodlit evening training: 18:30-21:00 (runs even when isNight === true)
      if (sec >= 18.25 * 3600 && sec < 18.5 * 3600) {
        fcPhase = 'arriving';
        fcSessionId = 'weekday_training';
        fcSessionStartSec = 18.5 * 3600;
        fcSessionEndSec = 21 * 3600;
        fcFloodlit = true;
        fcWindowProgress = (sec - 18.25 * 3600) / (0.25 * 3600);
      } else if (sec >= 18.5 * 3600 && sec < 21 * 3600) {
        fcPhase = 'training';
        fcSessionId = 'weekday_training';
        fcSessionStartSec = 18.5 * 3600;
        fcSessionEndSec = 21 * 3600;
        fcFloodlit = true;
        fcWindowProgress = (sec - 18.5 * 3600) / (2.5 * 3600);
      } else if (sec >= 21 * 3600 && sec < 21.25 * 3600) {
        fcPhase = 'departing';
        fcSessionId = 'weekday_training';
        fcSessionStartSec = 18.5 * 3600;
        fcSessionEndSec = 21 * 3600;
        fcFloodlit = true;
        fcWindowProgress = (sec - 21 * 3600) / (0.25 * 3600);
      }
    }

    // Deterministic daytime fallback for ?t= snapshots
    if (fcPhase === 'idle' && clockMode === 'deterministic' && !isNight) {
      fcPhase = 'match';
      fcSessionId = 'deterministic_match';
      fcSessionStartSec = 14 * 3600;
      fcSessionEndSec = 16 * 3600;
      fcWindowProgress = 0.5;
    }
  }

  const fcKilchberg = {
    active: fcPhase !== 'idle',
    phase: fcPhase,
    sessionId: fcSessionId,
    sessionStartSec: fcSessionStartSec,
    sessionEndSec: fcSessionEndSec,
    isFloodlit: fcFloodlit,
    windowProgress: clamp(fcWindowProgress, 0, 1),
    suppressed: fcSuppressed || (isNight && !fcFloodlit),
  };

  // --- B. Running Group (Lauftreff Kilchberg) ---
  const isLateNight = sec < 6 * 3600 || sec >= 21 * 3600;
  let runActive = false;
  let runLabel = 'idle';
  let paceKmh = 10.5;

  if (!runSuppressed && !isLateNight && !isNight) {
    if (!isWeekend) {
      if (sec >= 6.75 * 3600 && sec < 8.25 * 3600) {
        runActive = true;
        runLabel = 'Morning Lakefront Run';
        paceKmh = 11.0;
      } else if (sec >= 12 * 3600 && sec < 13.25 * 3600) {
        runActive = true;
        runLabel = 'Midday Tempo Group';
        paceKmh = 11.8;
      } else if (sec >= 17.75 * 3600 && sec < 19.75 * 3600) {
        runActive = true;
        runLabel = 'Evening Lauftreff Kilchberg';
        paceKmh = 10.6;
      }
    } else {
      if (sec >= 8.5 * 3600 && sec < 11.5 * 3600) {
        runActive = true;
        runLabel = 'Weekend Long Lake Run';
        paceKmh = 10.2;
      } else if (sec >= 15.5 * 3600 && sec < 17.5 * 3600) {
        runActive = true;
        runLabel = 'Weekend Promenade Run';
        paceKmh = 10.4;
      }
    }
    if (!runActive && clockMode === 'deterministic' && !isNight) {
      runActive = true;
      runLabel = 'Lauftreff Kilchberg';
      paceKmh = 10.8;
    }
  }

  const runningGroup = {
    active: runActive,
    sessionLabel: runLabel,
    paceKmh,
    suppressed: runSuppressed || isLateNight || isNight,
  };

  // --- C. Beach Volleyball (Seebad Kilchberg 2v2) ---
  const warmEnough = season === 'summer' || season === 'spring' || temperatureC >= 17;
  const beachTimeOk = sec >= 10 * 3600 && sec < 19.5 * 3600;
  const beachActive = !beachSuppressed && !isNight && warmEnough && (beachTimeOk || clockMode === 'deterministic');

  const beachVolleyball = {
    active: beachActive,
    warmEnough,
    suppressed: beachSuppressed || isNight || !warmEnough,
  };

  // --- D. TC Kilchberg Tennis Doubles / Interclub ---
  const tennisTimeOk = sec >= 9 * 3600 && sec < 19.5 * 3600;
  const tennisActive = !tennisSuppressed && !isNight && (tennisTimeOk || clockMode === 'deterministic');

  const tennisInterclub = {
    active: tennisActive,
    suppressed: tennisSuppressed || isNight,
  };

  return {
    secOfDay: sec,
    dayOfWeek,
    isWeekend,
    season,
    isNight,
    fcKilchberg,
    runningGroup,
    beachVolleyball,
    tennisInterclub,
  };
}

// =============================================================================
// 2. Pure Deterministic Citizen Roster Extractor
// =============================================================================

function findLegMatching(citizen, predicate) {
  const lists = [citizen.weekendRoutine, citizen.routine];
  for (let l = 0; l < lists.length; l++) {
    const arr = lists[l];
    if (!Array.isArray(arr)) continue;
    for (let i = 0; i < arr.length; i++) {
      const leg = arr[i];
      if (leg && predicate(leg)) return leg;
    }
  }
  return null;
}

function makeRosterPlayer(cit, role, team, kit, leg, fallbackIdx) {
  const id = String(cit.id || `cit_fb_${fallbackIdx}`);
  const h = hashString(id);
  const hair = (cit.appearance && cit.appearance.hair) || cit.hair || DEFAULT_HAIRS[h % DEFAULT_HAIRS.length];
  const coat = (cit.appearance && cit.appearance.coat) || cit.coat || (kit && kit.coat) || '#334155';
  const neighborhood = (cit.home && cit.home.neighborhood) || cit.neighborhood || 'Kilchberg';
  return {
    id,
    name: String(cit.name || 'Kilchberg Citizen'),
    age: Number.isFinite(cit.age) ? cit.age : 28,
    ageGroup: String(cit.ageGroup || 'adult'),
    archetype: String(cit.archetype || 'resident'),
    hair,
    coat,
    neighborhood,
    role,
    team,
    kit: kit || null,
    sportsLeg: leg ? {
      startMin: Number.isFinite(leg.startMin) ? leg.startMin : 0,
      endMin: Number.isFinite(leg.endMin) ? leg.endMin : 0,
      targetPoi: String(leg.targetPoi || ''),
    } : null,
  };
}

function buildFallbackRosters() {
  const fcKilchbergHome = FALLBACK_CITIZENS.slice(0, 6).map((c, i) =>
    makeRosterPlayer(c, FC_ROLES[i], 'home', {
      jersey: i === 0 ? FC_HOME_KIT.gkJersey : FC_HOME_KIT.jersey,
      shorts: i === 0 ? FC_HOME_KIT.gkShorts : FC_HOME_KIT.shorts,
    }, null, i)
  );
  const fcKilchbergAway = FALLBACK_CITIZENS.slice(6, 12).map((c, i) =>
    makeRosterPlayer(c, FC_ROLES[i], 'away', {
      jersey: i === 0 ? FC_AWAY_KIT.gkJersey : FC_AWAY_KIT.jersey,
      shorts: i === 0 ? FC_AWAY_KIT.gkShorts : FC_AWAY_KIT.shorts,
    }, null, 6 + i)
  );
  const fcHomeBench = FALLBACK_CITIZENS.slice(12, 15).map((c, i) =>
    makeRosterPlayer(c, i === 0 ? 'COACH' : 'SUB', 'home', {
      jersey: i === 0 ? FC_HOME_KIT.coachCoat : FC_HOME_KIT.jersey,
      shorts: '#1e293b',
    }, null, 12 + i)
  );
  const fcAwayBench = FALLBACK_CITIZENS.slice(15, 18).map((c, i) =>
    makeRosterPlayer(c, i === 0 ? 'COACH' : 'SUB', 'away', {
      jersey: i === 0 ? FC_AWAY_KIT.coachCoat : FC_AWAY_KIT.jersey,
      shorts: '#1e293b',
    }, null, 15 + i)
  );
  const runners = FALLBACK_CITIZENS.slice(18, 25).map((c, i) =>
    makeRosterPlayer(c, i === 0 ? 'PACE' : 'RUN', 'lauftreff', RUNNER_KITS[i % RUNNER_KITS.length], null, 18 + i)
  );
  const beachVolleyball = FALLBACK_CITIZENS.slice(25, 29).map((c, i) =>
    makeRosterPlayer(c, i < 2 ? 'TEAM_A' : 'TEAM_B', i < 2 ? 'A' : 'B', VOLLEY_KITS[i], null, 25 + i)
  );
  const tennisInterclub = FALLBACK_CITIZENS.slice(29, 33).map((c, i) =>
    makeRosterPlayer(c, i < 2 ? 'TEAM_A' : 'TEAM_B', i < 2 ? 'A' : 'B', TENNIS_KITS[i], null, 29 + i)
  );

  return {
    fcKilchbergHome,
    fcKilchbergAway,
    fcHomeBench,
    fcAwayBench,
    runners,
    beachVolleyball,
    tennisInterclub,
    source: 'fallback',
    totalCandidates: { fc: 0, runners: 0, volleyball: 0, tennis: 0 },
  };
}

/**
 * Pure deterministic roster extractor reading real Kilchberg citizens from
 * `kilchberg_citizens.json` (via `ctx.specs.getInhabitants()`).
 *
 * @param {Array<object>|null} inhabitants
 */
export function extractSportsRosters(inhabitants) {
  if (!Array.isArray(inhabitants) || inhabitants.length <= 30) {
    return buildFallbackRosters();
  }

  // Deterministic sort by citizen id
  const sorted = inhabitants
    .filter((c) => c && typeof c === 'object' && c.id)
    .slice()
    .sort((a, b) => (String(a.id) < String(b.id) ? -1 : (String(a.id) > String(b.id) ? 1 : 0)));

  if (sorted.length <= 30) {
    return buildFallbackRosters();
  }

  const LAKE_POIS = new Set(['poi_morfanlage', 'poi_navillepark', 'poi_sulzergut', 'poi_seebad']);

  const fcPool = [];
  const runPool = [];
  const volleyPool = [];
  const tennisPool = [];

  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    const fcLeg = findLegMatching(c, (leg) => leg.activity === 'sports' && leg.targetPoi === 'poi_sportplatz_hochweid');
    if (fcLeg) fcPool.push({ c, leg: fcLeg });

    const runLeg = findLegMatching(c, (leg) =>
      (leg.activity === 'promenade_walk' || leg.activity === 'sports') && LAKE_POIS.has(leg.targetPoi)
    );
    if (runLeg) runPool.push({ c, leg: runLeg });

    const bvLeg = findLegMatching(c, (leg) => leg.activity === 'sports' && leg.targetPoi === 'poi_seebad');
    if (bvLeg) volleyPool.push({ c, leg: bvLeg });

    const tcLeg = findLegMatching(c, (leg) => leg.activity === 'sports' && leg.targetPoi === 'poi_tc_kilchberg');
    if (tcLeg) tennisPool.push({ c, leg: tcLeg });
  }

  // Prefer adult/teen for organized adult/club teams while keeping deterministic order
  const prioritizeAdultTeen = (pool) => {
    const preferred = [];
    const rest = [];
    for (let i = 0; i < pool.length; i++) {
      const ag = pool[i].c.ageGroup;
      if (ag === 'adult' || ag === 'teen') preferred.push(pool[i]);
      else rest.push(pool[i]);
    }
    return preferred.concat(rest);
  };

  const fcOrdered = prioritizeAdultTeen(fcPool);
  const runOrdered = prioritizeAdultTeen(runPool);
  const bvOrdered = prioritizeAdultTeen(volleyPool);
  const tcOrdered = prioritizeAdultTeen(tennisPool);

  const pickUnique = (orderedPool, count, usedIds, fallbackStartIdx) => {
    const picked = [];
    for (let i = 0; i < orderedPool.length && picked.length < count; i++) {
      const item = orderedPool[i];
      if (!usedIds.has(item.c.id)) {
        usedIds.add(item.c.id);
        picked.push(item);
      }
    }
    // Pad from general sorted inhabitants if needed
    for (let i = 0; i < sorted.length && picked.length < count; i++) {
      const c = sorted[i];
      if (!usedIds.has(c.id)) {
        usedIds.add(c.id);
        picked.push({ c, leg: null });
      }
    }
    // Final deterministic fallback pad
    let fbIdx = fallbackStartIdx;
    while (picked.length < count) {
      const fb = FALLBACK_CITIZENS[fbIdx % FALLBACK_CITIZENS.length];
      picked.push({ c: fb, leg: null });
      fbIdx++;
    }
    return picked;
  };

  // Share a single usedGlobal set across all 4 sports so no citizen appears
  // simultaneously on the soccer pitch, running group, beach volleyball, or tennis court.
  const usedGlobal = new Set();
  const fcHomeRaw = pickUnique(fcOrdered, 6, usedGlobal, 0);
  const fcAwayRaw = pickUnique(fcOrdered, 6, usedGlobal, 6);
  const fcHomeBenchRaw = pickUnique(fcOrdered, 3, usedGlobal, 12);
  const fcAwayBenchRaw = pickUnique(fcOrdered, 3, usedGlobal, 15);

  const fcKilchbergHome = fcHomeRaw.map((item, i) =>
    makeRosterPlayer(item.c, FC_ROLES[i], 'home', {
      jersey: i === 0 ? FC_HOME_KIT.gkJersey : FC_HOME_KIT.jersey,
      shorts: i === 0 ? FC_HOME_KIT.gkShorts : FC_HOME_KIT.shorts,
    }, item.leg, i)
  );
  const fcKilchbergAway = fcAwayRaw.map((item, i) =>
    makeRosterPlayer(item.c, FC_ROLES[i], 'away', {
      jersey: i === 0 ? FC_AWAY_KIT.gkJersey : FC_AWAY_KIT.jersey,
      shorts: i === 0 ? FC_AWAY_KIT.gkShorts : FC_AWAY_KIT.shorts,
    }, item.leg, 6 + i)
  );
  const fcHomeBench = fcHomeBenchRaw.map((item, i) =>
    makeRosterPlayer(item.c, i === 0 ? 'COACH' : 'SUB', 'home', {
      jersey: i === 0 ? FC_HOME_KIT.coachCoat : FC_HOME_KIT.jersey,
      shorts: '#1e293b',
    }, item.leg, 12 + i)
  );
  const fcAwayBench = fcAwayBenchRaw.map((item, i) =>
    makeRosterPlayer(item.c, i === 0 ? 'COACH' : 'SUB', 'away', {
      jersey: i === 0 ? FC_AWAY_KIT.coachCoat : FC_AWAY_KIT.jersey,
      shorts: '#1e293b',
    }, item.leg, 15 + i)
  );

  const runners = pickUnique(runOrdered, 7, usedGlobal, 18).map((item, i) =>
    makeRosterPlayer(item.c, i === 0 ? 'PACE' : 'RUN', 'lauftreff', RUNNER_KITS[i % RUNNER_KITS.length], item.leg, 18 + i)
  );

  const beachVolleyball = pickUnique(bvOrdered, 4, usedGlobal, 25).map((item, i) =>
    makeRosterPlayer(item.c, i < 2 ? 'TEAM_A' : 'TEAM_B', i < 2 ? 'A' : 'B', VOLLEY_KITS[i], item.leg, 25 + i)
  );

  const tennisInterclub = pickUnique(tcOrdered, 4, usedGlobal, 29).map((item, i) =>
    makeRosterPlayer(item.c, i < 2 ? 'TEAM_A' : 'TEAM_B', i < 2 ? 'A' : 'B', TENNIS_KITS[i], item.leg, 29 + i)
  );

  return {
    fcKilchbergHome,
    fcKilchbergAway,
    fcHomeBench,
    fcAwayBench,
    runners,
    beachVolleyball,
    tennisInterclub,
    source: 'citizens_json',
    totalCandidates: {
      fc: fcPool.length,
      runners: runPool.length,
      volleyball: volleyPool.length,
      tennis: tennisPool.length,
    },
  };
}

// =============================================================================
// 3. Lakefront Running Polyline Builder & Analytical Sampler
// =============================================================================

function buildLakefrontPolyline(animData) {
  const fps = animData && animData.network && Array.isArray(animData.network.footpaths)
    ? animData.network.footpaths
    : null;

  let rawPts = [];
  if (fps && fps.length > 0) {
    const byId = new Map();
    for (let i = 0; i < fps.length; i++) {
      if (fps[i] && fps[i].id && Array.isArray(fps[i].pts)) {
        byId.set(fps[i].id, fps[i].pts);
      }
    }
    const spec = [
      { id: 'fp_pier_morfanlage', rev: true },
      { id: 'fp_pier_bendlikon', rev: false },
      { id: 'fp_bendlikon_lindt', rev: false },
      { id: 'fp_bus_lindt_plaza', rev: true },
      { id: 'fp_lindt_seebad', rev: false },
      { id: 'fp_seebad_schooren', rev: false },
    ];
    for (let s = 0; s < spec.length; s++) {
      const seg = byId.get(spec[s].id);
      if (!seg || seg.length === 0) continue;
      const ordered = spec[s].rev ? seg.slice().reverse() : seg;
      for (let j = 0; j < ordered.length; j++) {
        const pt = ordered[j];
        if (!Array.isArray(pt) || pt.length < 2) continue;
        if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
        const u = pt[0];
        const v = pt[1];
        // Avoid exact duplicate join points
        if (rawPts.length > 0) {
          const prev = rawPts[rawPts.length - 1];
          if (Math.abs(prev[0] - u) < 1e-6 && Math.abs(prev[1] - v) < 1e-6) continue;
        }
        rawPts.push([
          u,
          v,
          Number.isFinite(pt[2]) ? pt[2] : 0,
          Number.isFinite(pt[3]) ? pt[3] : 28000,
        ]);
      }
    }
  }

  if (rawPts.length < 2) {
    rawPts = FALLBACK_LAKE_POLY.slice();
  }

  // Precompute cumulative normalized arc-length
  const cumLen = new Float64Array(rawPts.length);
  let total = 0;
  for (let i = 1; i < rawPts.length; i++) {
    const du = rawPts[i][0] - rawPts[i - 1][0];
    const dv = rawPts[i][1] - rawPts[i - 1][1];
    total += Math.hypot(du, dv);
    cumLen[i] = total;
  }
  return { pts: rawPts, cumLen, totalLen: total > 1e-9 ? total : 1 };
}

function samplePolyline(poly, frac) {
  const pts = poly.pts;
  const n = pts.length;
  if (n === 0) return { u: 0.5, v: 0.6, d16: 28000, du: 1, dv: 0 };
  if (n === 1) return { u: pts[0][0], v: pts[0][1], d16: pts[0][3], du: 1, dv: 0 };

  const f = clamp(frac, 0, 1);
  const target = f * poly.totalLen;
  // Binary search in cumLen
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (poly.cumLen[mid] <= target) lo = mid;
    else hi = mid;
  }
  const segLen = poly.cumLen[hi] - poly.cumLen[lo];
  const t = segLen > 1e-9 ? (target - poly.cumLen[lo]) / segLen : 0;
  const p0 = pts[lo];
  const p1 = pts[hi];
  const du = p1[0] - p0[0];
  const dv = p1[1] - p0[1];
  const norm = Math.hypot(du, dv) || 1;
  return {
    u: lerp(p0[0], p1[0], t),
    v: lerp(p0[1], p1[1], t),
    d16: Math.round(lerp(p0[3], p1[3], t)),
    du: du / norm,
    dv: dv / norm,
  };
}

// =============================================================================
// 4. Pure Analytical Sport Simulations (100% Rewind / Seek Invariant)
// =============================================================================

// 1-2-2-1 base formations in pitch-local coordinates (lu in [-1, 1], lv in [-1, 1])
const HOME_BASE_FORMATION = [
  [-0.90, 0.00],  // GK
  [-0.52, -0.38], // DEF L
  [-0.52, 0.38],  // DEF R
  [-0.08, -0.42], // MID L
  [-0.08, 0.42],  // MID R
  [0.34, 0.00],   // FWD
];

const AWAY_BASE_FORMATION = [
  [0.90, 0.00],   // GK
  [0.52, 0.38],   // DEF L
  [0.52, -0.38],  // DEF R
  [0.08, 0.42],   // MID L
  [0.08, -0.42],  // MID R
  [-0.34, 0.00],  // FWD
];

const SOCCER_CYCLE_SEC = 18.0;

function cycleOutcome(cycleIdx, salt) {
  const h = hashCoords(cycleIdx, salt, 0xFC8802);
  const attackTeam = (h & 1); // 0 = home (+lu), 1 = away (-lu)
  const roll = (h >>> 1) % 100;
  let outcome = 'save';
  if (roll < 24) outcome = 'goal';
  else if (roll < 64) outcome = 'save';
  else if (roll < 84) outcome = 'wide';
  else outcome = 'turnover';
  const targetCorner = ((h >>> 8) & 1) ? 1 : -1;
  const midIdx = ((h >>> 9) & 1) ? 4 : 3; // MID L (3) or MID R (4)
  const defIdx = ((h >>> 10) & 1) ? 2 : 1; // DEF L (1) or DEF R (2)
  return { attackTeam, outcome, targetCorner, midIdx, defIdx };
}

/**
 * Pure analytical 6v6 soccer match state at `evalSec`.
 * Guarantees bit-identical positions & scores on any seek/rewind/fast-forward.
 */
function evalSoccerMatchState(evalSec, sessionStartSec, isTraining) {
  const salt = isTraining ? 77 : 31;
  const rawElapsed = evalSec - sessionStartSec;
  const elapsed = rawElapsed >= 0 ? rawElapsed : ((evalSec % 3600) + 3600) % 3600;
  const cycleIdx = Math.floor(elapsed / SOCCER_CYCLE_SEC);
  const ct = elapsed - cycleIdx * SOCCER_CYCLE_SEC;

  // Compute deterministic cumulative score over the current half (up to 60 cycles = 18 min window)
  const scoreCycles = Math.min(cycleIdx, 45);
  const startC = cycleIdx - scoreCycles;
  let scoreHome = 0;
  let scoreAway = 0;
  for (let c = startC; c < cycleIdx; c++) {
    const o = cycleOutcome(c, salt);
    if (o.outcome === 'goal') {
      if (o.attackTeam === 0) scoreHome = (scoreHome + 1) % 7;
      else scoreAway = (scoreAway + 1) % 7;
    }
  }

  const cur = cycleOutcome(cycleIdx, salt);
  const dir = cur.attackTeam === 0 ? 1 : -1; // Home attacks +lu, Away attacks -lu
  const attBase = cur.attackTeam === 0 ? HOME_BASE_FORMATION : AWAY_BASE_FORMATION;

  // Key waypoints for the play
  const pDef = [attBase[cur.defIdx][0] + 0.08 * dir, attBase[cur.defIdx][1]];
  const pMid = [attBase[cur.midIdx][0] + 0.16 * dir, attBase[cur.midIdx][1] * 0.85];
  const pFwd = [attBase[5][0] + 0.24 * dir, cur.targetCorner * 0.14];
  const pGoal = [0.95 * dir, cur.targetCorner * 0.15];
  const pWide = [0.98 * dir, cur.targetCorner * 0.34];
  const pGkPos = [0.90 * dir, 0.0];

  let ballLu = 0;
  let ballLv = 0;
  let ballZ = 0;
  let matchState = 'BUILDUP';
  let gkDiveTeam = -1; // 0 = home GK diving, 1 = away GK diving
  let gkDiveDir = 0;
  let gkDiveFrac = 0;
  let celebrationTeam = -1;
  let celebrationProgress = 0;

  if (ct < 3.5) {
    // Pass 1: DEF -> MID (low crisp ground pass)
    matchState = 'BUILDUP';
    const p = clamp(ct / 3.5, 0, 1);
    ballLu = lerp(pDef[0], pMid[0], p);
    ballLv = lerp(pDef[1], pMid[1], p);
    ballZ = 0.28 * 4 * p * (1 - p);
  } else if (ct < 7.5) {
    // Pass 2: MID dribbles then lofted pass to FWD with a crisp bounce
    matchState = 'PASS_FWD';
    const p = clamp((ct - 3.5) / 4.0, 0, 1);
    ballLu = lerp(pMid[0], pFwd[0], p);
    ballLv = lerp(pMid[1], pFwd[1], p);
    if (p < 0.72) {
      const bp = p / 0.72;
      ballZ = 1.65 * 4 * bp * (1 - bp);
    } else {
      const bp = (p - 0.72) / 0.28;
      ballZ = 0.45 * 4 * bp * (1 - bp);
    }
  } else if (ct < 10.5) {
    // Shot on goal + defending GK lateral dive!
    matchState = 'SHOT';
    const p = clamp((ct - 7.5) / 3.0, 0, 1);
    const target = cur.outcome === 'wide' ? pWide : pGoal;
    ballLu = lerp(pFwd[0], target[0], p);
    ballLv = lerp(pFwd[1], target[1], p);
    ballZ = 2.35 * 4 * p * (1 - p) + 0.22 * (1 - p);

    // Trigger defending goalkeeper lateral dive
    if (p >= 0.18) {
      gkDiveTeam = cur.attackTeam === 0 ? 1 : 0;
      gkDiveDir = cur.targetCorner;
      const dp = clamp((p - 0.18) / 0.72, 0, 1);
      gkDiveFrac = Math.sin(dp * Math.PI * 0.5);
    }
  } else if (ct < 14.5) {
    const p = clamp((ct - 10.5) / 4.0, 0, 1);
    if (cur.outcome === 'goal') {
      matchState = 'GOAL_CELEBRATION';
      if (cur.attackTeam === 0) scoreHome = (scoreHome + 1) % 7;
      else scoreAway = (scoreAway + 1) % 7;
      celebrationTeam = cur.attackTeam;
      celebrationProgress = p;
      // Ball settles & bounces inside net
      ballLu = 0.96 * dir;
      ballLv = cur.targetCorner * 0.14;
      ballZ = Math.max(0, Math.abs(Math.sin(p * Math.PI * 3)) * 0.65 * (1 - p));
      // GK recovers from dive in first 1.2s
      if (p < 0.35) {
        gkDiveTeam = cur.attackTeam === 0 ? 1 : 0;
        gkDiveDir = cur.targetCorner;
        gkDiveFrac = 1 - p / 0.35;
      }
    } else if (cur.outcome === 'save') {
      matchState = 'GK_SAVE';
      gkDiveTeam = cur.attackTeam === 0 ? 1 : 0;
      gkDiveDir = cur.targetCorner;
      if (p < 0.40) {
        gkDiveFrac = 1 - p / 0.40;
        ballLu = pGoal[0] - 0.04 * dir;
        ballLv = cur.targetCorner * 0.16 * (1 - p / 0.40);
        ballZ = 0.35;
      } else {
        // GK punts ball back toward midfield
        const kp = (p - 0.40) / 0.60;
        ballLu = lerp(pGkPos[0], 0.0, kp);
        ballLv = lerp(0.0, -cur.targetCorner * 0.18, kp);
        ballZ = 2.6 * 4 * kp * (1 - kp);
      }
    } else {
      matchState = 'RESET';
      const target = cur.outcome === 'wide' ? pWide : pGoal;
      ballLu = lerp(target[0], 0.0, p);
      ballLv = lerp(target[1], 0.0, p);
      ballZ = 0.8 * 4 * p * (1 - p);
    }
  } else {
    // 14.5 - 18.0s: Kickoff / formation reset
    matchState = 'KICKOFF_RESET';
    const p = clamp((ct - 14.5) / 3.5, 0, 1);
    const next = cycleOutcome(cycleIdx + 1, salt);
    const nextDir = next.attackTeam === 0 ? 1 : -1;
    const nextBase = next.attackTeam === 0 ? HOME_BASE_FORMATION : AWAY_BASE_FORMATION;
    const nextDef = [nextBase[next.defIdx][0] + 0.08 * nextDir, nextBase[next.defIdx][1]];
    ballLu = lerp(0.0, nextDef[0], p);
    ballLv = lerp(0.0, nextDef[1], p);
    ballZ = 0.25 * 4 * p * (1 - p);
  }

  // Compute all 12 player positions (6 home + 6 away)
  const buildTeamPlayers = (teamIdx, baseForm) => {
    const isAttacking = cur.attackTeam === teamIdx;
    const shiftDir = teamIdx === 0 ? 1 : -1;
    const phaseShift = (matchState === 'KICKOFF_RESET')
      ? 0.0
      : (isAttacking ? 0.18 * shiftDir : -0.10 * shiftDir);

    const out = [];
    for (let i = 0; i < 6; i++) {
      let lu = baseForm[i][0];
      let lv = baseForm[i][1];
      let diving = false;
      let diveDir = 0;
      let diveFrac = 0;
      let jumpZ = 0;
      let isWaving = false;

      if (i === 0) {
        // Goalkeeper stays near goal line, tracks ball lv slightly, dives during shots/saves
        lv = clamp(ballLv * 0.22, -0.14, 0.14);
        if (gkDiveTeam === teamIdx && gkDiveFrac > 0.05) {
          diving = true;
          diveDir = gkDiveDir;
          diveFrac = gkDiveFrac;
          lv = gkDiveDir * 0.22 * gkDiveFrac;
          jumpZ = 0.45 * Math.sin(gkDiveFrac * Math.PI);
        }
      } else {
        // Outfield player shifts with possession + deterministic off-ball run
        const runWave = Math.sin(elapsed * 0.85 + i * 1.9 + teamIdx * 3.1);
        const latWave = Math.cos(elapsed * 0.72 + i * 2.3 + teamIdx * 1.7);
        lu = clamp(lu + phaseShift + runWave * 0.06, -0.86, 0.86);
        lv = clamp(lv + latWave * 0.09, -0.84, 0.84);

        // Active ball carrier tracks ball smoothly during build-up/pass/shot
        if (isAttacking) {
          if (matchState === 'BUILDUP' && i === cur.defIdx && ct < 1.2) {
            lu = lerp(lu, ballLu, 0.75);
            lv = lerp(lv, ballLv, 0.75);
          } else if ((matchState === 'BUILDUP' && ct >= 2.0 && i === cur.midIdx) || (matchState === 'PASS_FWD' && i === cur.midIdx && ct < 5.0)) {
            lu = lerp(lu, ballLu, 0.72);
            lv = lerp(lv, ballLv, 0.72);
          } else if ((matchState === 'PASS_FWD' && ct >= 5.5 && i === 5) || (matchState === 'SHOT' && i === 5 && ct < 8.4)) {
            lu = lerp(lu, ballLu, 0.80);
            lv = lerp(lv, ballLv, 0.80);
          }
        }

        // Goal celebration: scoring team raises arms & jumps
        if (celebrationTeam === teamIdx) {
          isWaving = true;
          jumpZ = Math.abs(Math.sin(elapsed * 9.0 + i * 1.1)) * 1.15;
          // Rally slightly toward scorer
          lu = lerp(lu, pFwd[0], 0.25 * Math.sin(celebrationProgress * Math.PI));
          lv = lerp(lv, pFwd[1], 0.25 * Math.sin(celebrationProgress * Math.PI));
        }
      }

      const stridePhase = elapsed * (i === 0 ? 3.2 : 8.5) + i * 1.37 + teamIdx * 2.1;
      out.push({
        idx: i,
        lu,
        lv,
        diving,
        diveDir,
        diveFrac,
        jumpZ,
        isWaving,
        phase: stridePhase,
        facing: (ballLu >= lu ? 1 : -1),
      });
    }
    return out;
  };

  return {
    cycleIdx,
    ct,
    matchState,
    scoreHome,
    scoreAway,
    ball: { lu: ballLu, lv: ballLv, z: ballZ },
    celebrationTeam,
    celebrationProgress,
    homePlayers: buildTeamPlayers(0, HOME_BASE_FORMATION),
    awayPlayers: buildTeamPlayers(1, AWAY_BASE_FORMATION),
  };
}

/**
 * Pure analytical 2v2 beach volleyball rally at `evalSec`.
 */
function evalBeachVolleyballState(evalSec) {
  const RALLY_SEC = 10.0;
  const cycleIdx = Math.floor(evalSec / RALLY_SEC);
  const ct = ((evalSec % RALLY_SEC) + RALLY_SEC) % RALLY_SEC;
  const h = hashCoords(cycleIdx, 42, 0xB7AC4);
  const serveTeamA = (h & 1) === 0;

  // Base 2v2 positions in court-local coords
  const p = [
    { lu: -0.58, lv: -0.42, jumpZ: 0, dive: 0 }, // A0
    { lu: -0.44, lv: 0.42, jumpZ: 0, dive: 0 },  // A1
    { lu: 0.58, lv: -0.42, jumpZ: 0, dive: 0 },  // B0
    { lu: 0.44, lv: 0.42, jumpZ: 0, dive: 0 },   // B1
  ];

  // Rally waypoints: serve -> bump -> set -> spike -> dig -> return
  const s = serveTeamA ? 1 : -1;
  const pts = [
    [-0.82 * s, -0.35], // Serve
    [0.58 * s, 0.36],   // Bump receive
    [0.18 * s, -0.10],  // Set near net
    [-0.54 * s, 0.32],  // Spike landed / dug
    [-0.20 * s, -0.22], // Counter set
    [0.62 * s, -0.30],  // Point / dig
  ];

  let ballLu = 0;
  let ballLv = 0;
  let ballZ = 0.8;
  let phaseName = 'SERVE';

  if (ct < 1.8) {
    phaseName = 'SERVE';
    const f = ct / 1.8;
    ballLu = lerp(pts[0][0], pts[1][0], f);
    ballLv = lerp(pts[0][1], pts[1][1], f);
    ballZ = 1.2 + 2.4 * 4 * f * (1 - f);
  } else if (ct < 3.4) {
    phaseName = 'BUMP';
    const f = (ct - 1.8) / 1.6;
    ballLu = lerp(pts[1][0], pts[2][0], f);
    ballLv = lerp(pts[1][1], pts[2][1], f);
    ballZ = 1.1 + 2.1 * 4 * f * (1 - f);
  } else if (ct < 5.0) {
    phaseName = 'SET_SPIKE';
    const f = (ct - 3.4) / 1.6;
    ballLu = lerp(pts[2][0], pts[3][0], f);
    ballLv = lerp(pts[2][1], pts[3][1], f);
    ballZ = 2.6 * (1 - f) + 1.3 * 4 * f * (1 - f);
    const spikerIdx = serveTeamA ? 2 : 0;
    p[spikerIdx].lu = lerp(p[spikerIdx].lu, pts[2][0], 0.65);
    p[spikerIdx].jumpZ = Math.sin(clamp(f * 2.2, 0, 1) * Math.PI) * 1.1;
  } else if (ct < 7.0) {
    phaseName = 'DIG';
    const f = (ct - 5.0) / 2.0;
    ballLu = lerp(pts[3][0], pts[4][0], f);
    ballLv = lerp(pts[3][1], pts[4][1], f);
    ballZ = 0.7 + 2.5 * 4 * f * (1 - f);
    const diggerIdx = serveTeamA ? 1 : 3;
    p[diggerIdx].lu = lerp(p[diggerIdx].lu, pts[3][0], 0.75);
    p[diggerIdx].lv = lerp(p[diggerIdx].lv, pts[3][1], 0.75);
    p[diggerIdx].dive = Math.sin(clamp(f * 2.5, 0, 1) * Math.PI);
  } else if (ct < 8.8) {
    phaseName = 'SPIKE';
    const f = (ct - 7.0) / 1.8;
    ballLu = lerp(pts[4][0], pts[5][0], f);
    ballLv = lerp(pts[4][1], pts[5][1], f);
    ballZ = 2.4 * (1 - f) + 1.0 * 4 * f * (1 - f);
    const spiker2 = serveTeamA ? 0 : 2;
    p[spiker2].lu = lerp(p[spiker2].lu, pts[4][0], 0.65);
    p[spiker2].jumpZ = Math.sin(clamp(f * 2.0, 0, 1) * Math.PI) * 1.1;
  } else {
    phaseName = 'POINT';
    const f = (ct - 8.8) / 1.2;
    ballLu = pts[5][0];
    ballLv = pts[5][1];
    ballZ = Math.max(0, Math.abs(Math.sin(f * Math.PI * 2)) * 0.55 * (1 - f));
  }

  // Subtle ready-stance footwork
  for (let i = 0; i < 4; i++) {
    p[i].lu = clamp(p[i].lu + Math.sin(evalSec * 1.4 + i * 1.7) * 0.08, -0.88, 0.88);
    p[i].lv = clamp(p[i].lv + Math.cos(evalSec * 1.2 + i * 2.1) * 0.08, -0.82, 0.82);
  }

  const scoreA = ((cycleIdx * 3 + 7) % 21);
  const scoreB = ((cycleIdx * 2 + 5) % 21);

  return {
    phaseName,
    scoreA,
    scoreB,
    ball: { lu: ballLu, lv: ballLv, z: ballZ },
    players: p,
  };
}

/**
 * Pure analytical TC Kilchberg 2v2 doubles tennis rally at `evalSec`.
 */
function evalTennisDoublesState(evalSec) {
  const SHOT_SEC = 1.65;
  const shotIdx = Math.floor(evalSec / SHOT_SEC);
  const f = (evalSec - shotIdx * SHOT_SEC) / SHOT_SEC;
  const toPos = (shotIdx & 1) === 0;
  const h = hashCoords(shotIdx, 19, 0x7E4415);
  const lvFrom = (((h & 7) / 7) * 2 - 1) * 0.62;
  const lvTo = ((((h >>> 4) & 7) / 7) * 2 - 1) * 0.62;

  const luFrom = toPos ? -0.78 : 0.78;
  const luTo = toPos ? 0.78 : -0.78;
  const ballLu = lerp(luFrom, luTo, f);
  const ballLv = lerp(lvFrom, lvTo, f);
  // 2-segment tennis bounce at f = 0.74
  let ballZ = 0;
  if (f < 0.74) {
    const bp = f / 0.74;
    ballZ = 1.55 * 4 * bp * (1 - bp) + 0.35 * (1 - bp);
  } else {
    const bp = (f - 0.74) / 0.26;
    ballZ = 0.65 * 4 * bp * (1 - bp);
  }

  const players = [
    { lu: -0.84, lv: clamp(toPos ? lvFrom * 0.55 - 0.25 : lvTo * 0.55 - 0.25, -0.85, 0.15) },
    { lu: -0.34, lv: clamp(0.38 + Math.sin(evalSec * 1.5) * 0.16, 0.05, 0.82) },
    { lu: 0.84, lv: clamp(toPos ? lvTo * 0.55 + 0.25 : lvFrom * 0.55 + 0.25, -0.15, 0.85) },
    { lu: 0.34, lv: clamp(-0.38 + Math.cos(evalSec * 1.5) * 0.16, -0.82, -0.05) },
  ];

  return {
    ball: { lu: ballLu, lv: ballLv, z: ballZ },
    players,
  };
}

// =============================================================================
// 5. Pixel-Art Drawing Primitives (Zero Per-Frame Gradients)
// =============================================================================

function drawDivingKeeper(targetCtx, x, y, s, opts) {
  const p = Math.max(0.55, s * 0.95);
  const rx = Math.round(x);
  const ry = Math.round(y);
  const dir = opts.diveDir >= 0 ? 1 : -1;
  const stretch = opts.diveFrac || 1;
  const jumpPx = Math.round((opts.jumpZ || 0) * Z_METERS_TO_PX * s);

  // Ground shadow
  targetCtx.fillStyle = 'rgba(10,14,22,0.34)';
  targetCtx.fillRect(rx - Math.round(3.0 * p), ry - Math.round(0.6 * p), Math.round(6.0 * p), Math.round(1.4 * p));

  const cy = ry - Math.round(2.4 * p) - jumpPx;
  // Stretched horizontal torso + shorts + outstretched gloves
  targetCtx.fillStyle = opts.shortsCol || '#1e293b';
  targetCtx.fillRect(rx - dir * Math.round(2.6 * p * stretch), cy, Math.round(2.2 * p), Math.max(1, Math.round(1.6 * p)));

  targetCtx.fillStyle = opts.jerseyCol || '#facc15';
  targetCtx.fillRect(rx - Math.round(0.8 * p), cy - Math.round(0.3 * p), Math.round(2.8 * p), Math.max(2, Math.round(1.8 * p)));

  // Head
  targetCtx.fillStyle = '#ecc29c';
  targetCtx.fillRect(rx + dir * Math.round(1.8 * p * stretch), cy - Math.round(0.5 * p), Math.max(1, Math.round(1.3 * p)), Math.max(1, Math.round(1.3 * p)));

  // Outstretched goalkeeper gloves
  targetCtx.fillStyle = '#f8fafc';
  targetCtx.fillRect(rx + dir * Math.round(3.1 * p * stretch), cy - Math.round(0.8 * p), Math.max(1, Math.round(1.1 * p)), Math.max(1, Math.round(1.1 * p)));
}

function drawBall3D(targetCtx, x, y, zMeters, s, radiusBase, colorHex, accentHex) {
  const r = Math.max(1.2, radiusBase * s);
  const lift = Math.max(0, zMeters * Z_METERS_TO_PX * s);

  // Crisp pixel ground shadow (shrinks slightly with altitude)
  const shScale = clamp(1 - zMeters * 0.12, 0.45, 1.0);
  targetCtx.fillStyle = 'rgba(10,16,24,0.38)';
  targetCtx.beginPath();
  targetCtx.ellipse(x, y, r * 1.25 * shScale, r * 0.62 * shScale, 0, 0, Math.PI * 2);
  targetCtx.fill();

  // Elevated ball
  const by = y - lift - r * 0.5;
  targetCtx.fillStyle = colorHex;
  targetCtx.beginPath();
  targetCtx.arc(x, by, r, 0, Math.PI * 2);
  targetCtx.fill();

  if (accentHex && r >= 1.8) {
    targetCtx.fillStyle = accentHex;
    targetCtx.fillRect(Math.round(x - r * 0.35), Math.round(by - r * 0.35), Math.max(1, Math.round(r * 0.7)), Math.max(1, Math.round(r * 0.7)));
  }
}

function drawGoalConfetti(targetCtx, cx, cy, s, progress, seed) {
  if (progress <= 0 || progress >= 1) return;
  const alpha = progress < 0.7 ? 1 : (1 - (progress - 0.7) / 0.3);
  targetCtx.save();
  targetCtx.globalAlpha = clamp(alpha, 0, 1);
  const count = 12;
  for (let i = 0; i < count; i++) {
    const h = hashCoords(seed, i, 0xC04FE7);
    const angle = ((h & 255) / 255) * Math.PI * 2;
    const speed = (10 + ((h >>> 8) & 15)) * s;
    const dx = Math.cos(angle) * speed * progress;
    const dy = Math.sin(angle) * speed * 0.55 * progress - 14 * s * progress * (1 - progress * 0.7);
    targetCtx.fillStyle = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    const sz = Math.max(1.5, 2.2 * s);
    targetCtx.fillRect(Math.round(cx + dx), Math.round(cy + dy), sz, sz);
  }
  targetCtx.restore();
}

function drawTeamBench(targetCtx, x0, y0, x1, y1, s, accentCol, mode) {
  targetCtx.save();
  // Bench shelter roof + seat
  targetCtx.strokeStyle = shadeHex('#475569', 1.0, mode);
  targetCtx.lineWidth = Math.max(1.5, 2.6 * s);
  targetCtx.beginPath();
  targetCtx.moveTo(x0, y0);
  targetCtx.lineTo(x1, y1);
  targetCtx.stroke();

  targetCtx.strokeStyle = shadeHex(accentCol, 1.0, mode);
  targetCtx.lineWidth = Math.max(1.0, 1.8 * s);
  targetCtx.beginPath();
  targetCtx.moveTo(x0, y0 - 2.4 * s);
  targetCtx.lineTo(x1, y1 - 2.4 * s);
  targetCtx.stroke();
  targetCtx.restore();
}

// =============================================================================
// 6. LivingEngine Plugin Factory
// =============================================================================

export function createSportsTeamsPlugin() {
  let rosters = buildFallbackRosters();
  let unsubscribeSpecs = null;
  let cachedLakePoly = null;
  let boundAnimData = null;
  let cachedInspectables = [];
  let counts = { teamPlayers: 0, runningGroup: 0, beachVolleyball: 0 };

  let lastState = {
    schedule: null,
    fcMode: 'idle',
    fcScoreHome: 0,
    fcScoreAway: 0,
    fcMatchState: 'IDLE',
    runningCount: 0,
    beachActive: false,
    beachScoreA: 0,
    beachScoreB: 0,
    tennisActive: false,
    tennisMode: 'idle',
  };

  function rebuildRosters(ctx) {
    const inh = (ctx && ctx.specs && typeof ctx.specs.getInhabitants === 'function')
      ? ctx.specs.getInhabitants()
      : null;
    rosters = extractSportsRosters(inh);
  }

  function ensurePoly(ctx) {
    const animData = ctx && ctx.animData ? ctx.animData : null;
    if (!cachedLakePoly || boundAnimData !== animData) {
      cachedLakePoly = buildLakefrontPolyline(animData);
      boundAnimData = animData;
    }
    return cachedLakePoly;
  }

  function getClockAndWeather(ctx) {
    const clockSnap = (ctx && (ctx.clock || ctx.clockSnap)) || null;
    const weatherSnap = (ctx && (ctx.weather || ctx.weatherSnap || (ctx.shared && ctx.shared.weather))) || null;
    // If ctx.isNight is explicitly set on ctx, respect it when clockSnap lacks preset
    const effectiveClock = clockSnap
      ? (typeof clockSnap.isNight === 'boolean' || !ctx || typeof ctx.isNight !== 'boolean'
        ? clockSnap
        : { ...clockSnap, isNight: ctx.isNight })
      : (ctx && typeof ctx.isNight === 'boolean' ? { isNight: ctx.isNight, clockMode: 'deterministic' } : null);
    return { clockSnap: effectiveClock, weatherSnap };
  }

  function resolveEvalSec(ctx, sched) {
    const clockSnap = ctx && (ctx.clock || ctx.clockSnap);
    if (clockSnap && clockSnap.clockMode === 'deterministic' && ctx && Number.isFinite(ctx.tSec)) {
      return Math.max(0, ctx.tSec);
    }
    if (clockSnap && typeof clockSnap.zurichSecOfDay === 'number' && Number.isFinite(clockSnap.zurichSecOfDay)) {
      return wrapDaySec(clockSnap.zurichSecOfDay);
    }
    if (ctx && Number.isFinite(ctx.tSec)) {
      return Math.max(0, ctx.tSec);
    }
    return sched.secOfDay;
  }

  function isSportsSimWeatherSuppressed(weatherSnap) {
    if (!weatherSnap || typeof weatherSnap.condition !== 'string') return false;
    if (weatherSnap.source === 'deterministic' && weatherSnap.condition === 'sunny') return false;
    if (weatherSnap.condition === 'snow') return true;
    if (weatherSnap.condition === 'rain') {
      const intensity = toFiniteOr(weatherSnap.precipIntensity, 0.72);
      return intensity >= 0.50;
    }
    return false;
  }

  function checkSportsSimDrawing(ctx, venueId, sportsSimWeatherSuppressed) {
    const sportsSim = ctx && ctx.shared && ctx.shared.sportsSim;
    return !!(
      sportsSim
      && !ctx.isNight
      && !sportsSimWeatherSuppressed
      && typeof sportsSim.isVenueActive === 'function'
      && sportsSim.isVenueActive(venueId)
    );
  }

  function publishTelemetry(ctx, sched, evalSec, weatherSnap) {
    const simWeatherSuppressed = isSportsSimWeatherSuppressed(weatherSnap);
    const sportsDrawingMainPitch = checkSportsSimDrawing(ctx, 'sportplatz_hochweid', simWeatherSuppressed);
    const sportsDrawingTC = checkSportsSimDrawing(ctx, 'tc_kilchberg_court_0', simWeatherSuppressed)
      || checkSportsSimDrawing(ctx, 'tc_kilchberg', simWeatherSuppressed);

    let fcMode = 'idle';
    let claimedPitch = false;
    let scoreHome = 0;
    let scoreAway = 0;
    let matchState = 'IDLE';

    if (sched.fcKilchberg.active) {
      if (sched.fcKilchberg.phase === 'arriving') {
        fcMode = 'arriving';
        matchState = 'ARRIVING';
      } else if (sched.fcKilchberg.phase === 'departing') {
        fcMode = 'departing';
        matchState = 'DEPARTING';
      } else if (sportsDrawingMainPitch) {
        fcMode = 'sideline_roster';
        claimedPitch = false;
        const simPitch = ctx.shared.sportsSim && typeof ctx.shared.sportsSim.getSoccerPitch === 'function'
          ? ctx.shared.sportsSim.getSoccerPitch('sportplatz_hochweid')
          : null;
        matchState = (simPitch && simPitch.mode) ? simPitch.mode : 'PLAY';
        const m = evalSoccerMatchState(evalSec, sched.fcKilchberg.sessionStartSec, sched.fcKilchberg.phase === 'training');
        scoreHome = m.scoreHome;
        scoreAway = m.scoreAway;
      } else {
        fcMode = sched.fcKilchberg.isFloodlit ? 'floodlit_training' : 'full_pitch';
        claimedPitch = true;
        const m = evalSoccerMatchState(evalSec, sched.fcKilchberg.sessionStartSec, sched.fcKilchberg.phase === 'training');
        scoreHome = m.scoreHome;
        scoreAway = m.scoreAway;
        matchState = m.matchState;
      }
    }

    const bvState = sched.beachVolleyball.active ? evalBeachVolleyballState(evalSec) : null;
    const tennisMode = !sched.tennisInterclub.active
      ? 'idle'
      : (sportsDrawingTC ? 'terrace_warmup' : 'doubles_match');

    const activeEvents = [];
    if (sched.fcKilchberg.active) {
      activeEvents.push(sched.fcKilchberg.phase === 'training' ? 'fc_kilchberg_training' : 'fc_kilchberg_match');
    }
    if (sched.runningGroup.active) activeEvents.push('lauftreff_kilchberg');
    if (sched.beachVolleyball.active) activeEvents.push('seebad_beach_volleyball');
    if (sched.tennisInterclub.active) activeEvents.push('tc_kilchberg_interclub');

    lastState = {
      schedule: sched,
      fcMode,
      fcScoreHome: scoreHome,
      fcScoreAway: scoreAway,
      fcMatchState: matchState,
      runningCount: sched.runningGroup.active ? rosters.runners.length : 0,
      beachActive: sched.beachVolleyball.active,
      beachScoreA: bvState ? bvState.scoreA : 0,
      beachScoreB: bvState ? bvState.scoreB : 0,
      tennisActive: sched.tennisInterclub.active,
      tennisMode,
    };

    if (ctx && ctx.shared && typeof ctx.shared === 'object') {
      ctx.shared.sportsTeams = {
        rosterSource: rosters.source,
        activeEvents,
        claimedPitches: {
          sportplatz_hochweid: claimedPitch,
          tc_kilchberg: tennisMode === 'doubles_match',
        },
        fcKilchberg: {
          active: sched.fcKilchberg.active,
          mode: fcMode,
          phase: sched.fcKilchberg.phase,
          isFloodlit: sched.fcKilchberg.isFloodlit,
          scoreHome,
          scoreAway,
          matchState,
          homeTeam: rosters.fcKilchbergHome.map((p) => ({ id: p.id, name: p.name, role: p.role })),
          awayTeam: rosters.fcKilchbergAway.map((p) => ({ id: p.id, name: p.name, role: p.role })),
        },
        runningGroup: {
          active: sched.runningGroup.active,
          sessionLabel: sched.runningGroup.sessionLabel,
          count: sched.runningGroup.active ? rosters.runners.length : 0,
          paceKmh: sched.runningGroup.paceKmh,
          runners: rosters.runners.map((p) => ({ id: p.id, name: p.name, role: p.role })),
        },
        beachVolleyball: {
          active: sched.beachVolleyball.active,
          scoreA: bvState ? bvState.scoreA : 0,
          scoreB: bvState ? bvState.scoreB : 0,
          players: rosters.beachVolleyball.map((p) => ({ id: p.id, name: p.name, team: p.team })),
        },
        tennisInterclub: {
          active: sched.tennisInterclub.active,
          mode: tennisMode,
          players: rosters.tennisInterclub.map((p) => ({ id: p.id, name: p.name, team: p.team })),
        },
      };
    }
  }

  return {
    id: 'sports_teams',
    name: 'Organized Kilchberg Sports & Citizen Teams',
    category: 'people',
    layers: ['ground_y', 'landmark'],
    priority: 34,
    enabledByDefault: true,

    init(ctx) {
      counts = { teamPlayers: 0, runningGroup: 0, beachVolleyball: 0 };
      cachedInspectables = [];
      if (unsubscribeSpecs) {
        try { unsubscribeSpecs(); } catch (_) {}
        unsubscribeSpecs = null;
      }
      if (!ctx) return;

      rebuildRosters(ctx);
      ensurePoly(ctx);

      if (ctx.specs && typeof ctx.specs.onChange === 'function') {
        unsubscribeSpecs = ctx.specs.onChange('inhabitants', () => {
          rebuildRosters(ctx);
        });
      }

      const { clockSnap, weatherSnap } = getClockAndWeather(ctx);
      const sched = evalSportsTeamsSchedule(clockSnap, weatherSnap);
      publishTelemetry(ctx, sched, resolveEvalSec(ctx, sched), weatherSnap);
    },

    update(_dt, ctx) {
      if (!ctx) return;
      ensurePoly(ctx);
      // Upgrade automatically if citizens loaded without triggering onChange
      if (rosters.source === 'fallback' && ctx.specs && typeof ctx.specs.getInhabitants === 'function') {
        const inh = ctx.specs.getInhabitants();
        if (Array.isArray(inh) && inh.length > 30) {
          rosters = extractSportsRosters(inh);
        }
      }
      const { clockSnap, weatherSnap } = getClockAndWeather(ctx);
      const sched = evalSportsTeamsSchedule(clockSnap, weatherSnap);
      publishTelemetry(ctx, sched, resolveEvalSec(ctx, sched), weatherSnap);
    },

    getDrawables(cam, ctx) {
      if (!ctx) return [];
      const worldW = toPosFiniteOr(ctx.worldW, 27971);
      const worldH = toPosFiniteOr(ctx.worldH, 12294);
      const wScale = toPosFiniteOr(ctx.wScale, 1);
      const camScale = toPosFiniteOr(cam && cam.scale, 1);
      const s = toPosFiniteOr(ctx.s, camScale * wScale);
      const mode = ctx.mode || (ctx.isNight ? 'night' : 'day');
      const isNight = !!ctx.isNight;
      const depthMgr = ctx.depthMgr || null;
      const toX = typeof ctx.toX === 'function' ? ctx.toX : ((u) => u * worldW * s);
      const toY = typeof ctx.toY === 'function' ? ctx.toY : ((v) => v * worldH * s);
      const boxInView = typeof ctx.boxInView === 'function' ? ctx.boxInView : (() => true);
      const inView = typeof ctx.inView === 'function' ? ctx.inView : (() => true);
      const camW = toPosFiniteOr(cam && cam.width, 1280);
      const camH = toPosFiniteOr(cam && cam.height, 720);

      const { clockSnap, weatherSnap } = getClockAndWeather(ctx);
      const sched = evalSportsTeamsSchedule(clockSnap, weatherSnap);
      const evalSec = resolveEvalSec(ctx, sched);
      publishTelemetry(ctx, sched, evalSec, weatherSnap);

      const drawables = [];
      const inspectables = [];
      counts = { teamPlayers: 0, runningGroup: 0, beachVolleyball: 0 };

      const walkerBounds = { ex: 4.5 * wScale, eyUp: 9.5 * wScale, eyDn: 3.5 * wScale };
      const isFitZoom = s < 0.35;

      const evalD16 = (u, v, elevM, fallbackD16) => {
        if (depthMgr && typeof depthMgr.evalWalkerD16 === 'function') {
          const d = depthMgr.evalWalkerD16(u * worldW, v * worldH, elevM, worldW, worldH, false);
          if (Number.isFinite(d) && d > 0) return d;
        }
        return fallbackD16;
      };

      const pushCitizenSprite = (u, v, d16, scaleMul, coat, pants, hair, phase, opts = {}) => {
        const wx = u * worldW;
        const wy = v * worldH;
        if (isFitZoom) {
          drawables.push({
            layer: 'ground_y',
            sortY: wy,
            depthMasked: false,
            wx,
            wy,
            bounds: walkerBounds,
            d16: 0,
            extraVertPx: 1.0,
            draw(targetCtx) {
              const sx = toX(u);
              const sy = toY(v) - Math.round((opts.jumpZ || 0) * Z_METERS_TO_PX * s);
              const px = Math.max(2, Math.round(2.5 * Math.max(s, 0.25) * 2));
              targetCtx.fillStyle = coat;
              targetCtx.fillRect(Math.round(sx - px * 0.5), Math.round(sy - px), px, px);
            },
          });
          return;
        }

        const useMask = !!(depthMgr && d16);
        drawables.push({
          layer: 'ground_y',
          sortY: wy,
          depthMasked: useMask,
          wx,
          wy,
          bounds: walkerBounds,
          d16: d16 || 0,
          extraVertPx: 2.0,
          draw(targetCtx) {
            const sx = toX(u);
            const sy = toY(v) - Math.round((opts.jumpZ || 0) * Z_METERS_TO_PX * s);
            if (opts.diving) {
              drawDivingKeeper(targetCtx, sx, toY(v), s * scaleMul, {
                diveDir: opts.diveDir,
                diveFrac: opts.diveFrac,
                jumpZ: opts.jumpZ,
                jerseyCol: coat,
                shortsCol: pants,
              });
              return;
            }
            drawMiniPersonV2(targetCtx, sx, sy, s * scaleMul, {
              coatCol: coat,
              pantsCol: pants,
              hairCol: hair,
              phase,
              hatCol: opts.hatCol || null,
              sweatbandCol: opts.sweatbandCol || null,
              isJogger: !!opts.isJogger,
              isChatting: !!opts.isChatting,
              isWaving: !!opts.isWaving,
              isNight: !!opts.dimNight,
              facing: opts.facing || 1,
              canvasW: camW,
              canvasH: camH,
            });
          },
        });
      };

      // =======================================================================
      // 1. FC KILCHBERG — Sportplatz Hochweid
      // =======================================================================
      if (sched.fcKilchberg.active) {
        const vigPitch = ctx.animData && ctx.animData.ambient && ctx.animData.ambient.vignettes
          && ctx.animData.ambient.vignettes.sportplatz_hochweid;
        const pitchValid = !!(vigPitch && isFiniteVec2(vigPitch.center) && isFiniteVec2(vigPitch.half_l) && isFiniteVec2(vigPitch.half_w));
        const fCenter = pitchValid ? vigPitch.center : DEFAULT_PITCH.center;
        const fHalfL = pitchValid ? vigPitch.half_l : DEFAULT_PITCH.half_l;
        const fHalfW = pitchValid ? vigPitch.half_w : DEFAULT_PITCH.half_w;
        const pitchUV = (lu, lv) => ({
          u: fCenter[0] + lu * fHalfL[0] + lv * fHalfW[0],
          v: fCenter[1] + lu * fHalfL[1] + lv * fHalfW[1],
        });

        const minU = fCenter[0] - Math.abs(fHalfL[0]) * 1.4 - Math.abs(fHalfW[0]) * 1.4;
        const maxU = fCenter[0] + Math.abs(fHalfL[0]) * 1.4 + Math.abs(fHalfW[0]) * 1.4;
        const minV = fCenter[1] - Math.abs(fHalfL[1]) * 1.4 - Math.abs(fHalfW[1]) * 1.4;
        const maxV = fCenter[1] + Math.abs(fHalfL[1]) * 1.4 + Math.abs(fHalfW[1]) * 1.4;

        const pitchVisible = boxInView(minU, minV, maxU, maxV);
        const fcMode = lastState.fcMode;

        // Always emit inspectable when active
        const homeNames = rosters.fcKilchbergHome.slice(0, 4).map((p) => `${p.name} (${p.role})`).join(', ');
        const awayNames = rosters.fcKilchbergAway.slice(0, 3).map((p) => `${p.name} (${p.role})`).join(', ');
        inspectables.push({
          id: 'sports_teams_fc_kilchberg',
          kind: 'sports_team',
          title: sched.fcKilchberg.isFloodlit ? 'FC Kilchberg · Floodlit Evening Training' : 'FC Kilchberg · Organized Match',
          sub: `${FC_HOME_KIT.name} ${lastState.fcScoreHome}–${lastState.fcScoreAway} ${FC_AWAY_KIT.name} · ${lastState.fcMatchState}`,
          specs: [
            ['Venue', 'Sportplatz Hochweid'],
            ['Match', `${FC_HOME_KIT.name} ${lastState.fcScoreHome}–${lastState.fcScoreAway} ${FC_AWAY_KIT.name}`],
            ['Phase', `${lastState.fcMatchState} (${fcMode})`],
            ['Home (Blue)', homeNames],
            ['Away (Red)', awayNames],
          ],
          u: fCenter[0],
          v: fCenter[1],
          wx: fCenter[0] * worldW,
          wy: fCenter[1] * worldH,
          radiusCss: 24,
        });

        if (fcMode === 'arriving' || fcMode === 'departing') {
          const prog = sched.fcKilchberg.windowProgress;
          const tWalk = fcMode === 'arriving' ? prog : (1 - prog);
          const allSquad = rosters.fcKilchbergHome.concat(rosters.fcKilchbergAway);
          counts.teamPlayers += allSquad.length;
          if (pitchVisible) {
            for (let i = 0; i < allSquad.length; i++) {
              const p = allSquad[i];
              const col = i % 2;
              const row = Math.floor(i / 2);
              const stagger = clamp(tWalk - row * 0.04, 0, 1);
              const lu = lerp(-0.98, -0.22 + row * 0.09, stagger);
              const lv = lerp(1.30 + col * 0.07, 1.04 + col * 0.03, stagger);
              const pt = pitchUV(lu, lv);
              const d16 = evalD16(pt.u, pt.v, DEFAULT_PITCH.elevM, DEFAULT_PITCH.fallbackD16);
              pushCitizenSprite(pt.u, pt.v, d16, 1.0, p.kit.jersey, p.kit.shorts, p.hair, evalSec * 6.5 + i * 1.1, {
                facing: fcMode === 'arriving' ? 1 : -1,
                dimNight: isNight && !sched.fcKilchberg.isFloodlit,
              });
            }
          }
        } else {
          // Team benches + coach + 2 warming-up subs on south touchline (lv = +1.04, clear of sports.js 1.12 & municipal_events 1.24)
          counts.teamPlayers += rosters.fcHomeBench.length + rosters.fcAwayBench.length;

          if (pitchVisible) {
            const drawBenchGroup = (benchRoster, luStart, luEnd, accentCol) => {
              const b0 = pitchUV(luStart, 1.04);
              const b1 = pitchUV(luEnd, 1.04);
              const mid = pitchUV((luStart + luEnd) * 0.5, 1.04);
              drawables.push({
                layer: 'ground_y',
                sortY: mid.v * worldH - 2,
                depthMasked: false,
                wx: mid.u * worldW,
                wy: mid.v * worldH,
                bounds: { ex: 18 * wScale, eyUp: 12 * wScale, eyDn: 8 * wScale },
                d16: 0,
                draw(targetCtx) {
                  drawTeamBench(targetCtx, toX(b0.u), toY(b0.v), toX(b1.u), toY(b1.v), s, accentCol, mode);
                },
              });
              for (let i = 0; i < benchRoster.length; i++) {
                const member = benchRoster[i];
                const lu = lerp(luStart + 0.03, luEnd - 0.03, i / Math.max(1, benchRoster.length - 1));
                const pt = pitchUV(lu, 1.04);
                const d16 = evalD16(pt.u, pt.v, DEFAULT_PITCH.elevM, DEFAULT_PITCH.fallbackD16);
                pushCitizenSprite(pt.u, pt.v, d16, 0.98, member.kit.jersey, member.kit.shorts, member.hair, evalSec * 3.0 + i * 1.4, {
                  isChatting: i === 0,
                  isJogger: i > 0,
                  dimNight: false,
                });
              }
            };

            drawBenchGroup(rosters.fcHomeBench, -0.62, -0.38, FC_HOME_KIT.jersey);
            drawBenchGroup(rosters.fcAwayBench, 0.38, 0.62, FC_AWAY_KIT.jersey);
          }

          if (fcMode === 'full_pitch' || fcMode === 'floodlit_training') {
            // Render full 12-player citizen match + 3D ball + GK dives + goal celebrations
            counts.teamPlayers += 12;
            if (pitchVisible) {
              const m = evalSoccerMatchState(evalSec, sched.fcKilchberg.sessionStartSec, sched.fcKilchberg.phase === 'training');

              // Subtle floodlight pitch glow during evening training
              if (sched.fcKilchberg.isFloodlit && isNight) {
                const cwx = fCenter[0] * worldW;
                const cwy = fCenter[1] * worldH;
                drawables.push({
                  layer: 'landmark',
                  sortY: cwy,
                  depthMasked: false,
                  wx: cwx,
                  wy: cwy,
                  bounds: { ex: 120 * wScale, eyUp: 80 * wScale, eyDn: 80 * wScale },
                  d16: 0,
                  draw(targetCtx) {
                    blitGlow(targetCtx, toX(fCenter[0]), toY(fCenter[1]), Math.max(18, 92 * s), 'cool', 0.22, Math.max(10, 48 * s));
                  },
                });
              }

              // Home 6 players
              for (let i = 0; i < 6; i++) {
                const pl = m.homePlayers[i];
                const cit = rosters.fcKilchbergHome[i];
                const pt = pitchUV(pl.lu, pl.lv);
                const d16 = evalD16(pt.u, pt.v, DEFAULT_PITCH.elevM, DEFAULT_PITCH.fallbackD16);
                pushCitizenSprite(pt.u, pt.v, d16, 1.02, cit.kit.jersey, cit.kit.shorts, cit.hair, pl.phase, {
                  diving: pl.diving,
                  diveDir: pl.diveDir,
                  diveFrac: pl.diveFrac,
                  jumpZ: pl.jumpZ,
                  isWaving: pl.isWaving,
                  facing: pl.facing,
                });
              }

              // Away 6 players
              for (let i = 0; i < 6; i++) {
                const pl = m.awayPlayers[i];
                const cit = rosters.fcKilchbergAway[i];
                const pt = pitchUV(pl.lu, pl.lv);
                const d16 = evalD16(pt.u, pt.v, DEFAULT_PITCH.elevM, DEFAULT_PITCH.fallbackD16);
                pushCitizenSprite(pt.u, pt.v, d16, 1.02, cit.kit.jersey, cit.kit.shorts, cit.hair, pl.phase, {
                  diving: pl.diving,
                  diveDir: pl.diveDir,
                  diveFrac: pl.diveFrac,
                  jumpZ: pl.jumpZ,
                  isWaving: pl.isWaving,
                  facing: pl.facing,
                });
              }

              // 3D Soccer Ball with ground shadow
              const bPt = pitchUV(m.ball.lu, m.ball.lv);
              drawables.push({
                layer: 'landmark',
                sortY: bPt.v * worldH + 4,
                depthMasked: false,
                wx: bPt.u * worldW,
                wy: bPt.v * worldH,
                bounds: { ex: 10 * wScale, eyUp: 24 * wScale, eyDn: 6 * wScale },
                d16: 0,
                draw(targetCtx) {
                  drawBall3D(targetCtx, toX(bPt.u), toY(bPt.v), m.ball.z, s, 2.0, '#f8fafc', '#0f172a');
                },
              });

              // Goal celebration pixel confetti sparks
              if (m.matchState === 'GOAL_CELEBRATION' && m.celebrationProgress > 0) {
                const goalLu = m.celebrationTeam === 0 ? 0.90 : -0.90;
                const gPt = pitchUV(goalLu, 0);
                drawables.push({
                  layer: 'landmark',
                  sortY: gPt.v * worldH + 10,
                  depthMasked: false,
                  wx: gPt.u * worldW,
                  wy: gPt.v * worldH,
                  bounds: { ex: 32 * wScale, eyUp: 32 * wScale, eyDn: 16 * wScale },
                  d16: 0,
                  draw(targetCtx) {
                    drawGoalConfetti(targetCtx, toX(gPt.u), toY(gPt.v), s, m.celebrationProgress, m.cycleIdx);
                  },
                });
              }
            }
          } else if (fcMode === 'sideline_roster' && pitchVisible) {
            // Synced goal-celebration FX when sports.js reports GOAL_CELEBRATION
            const simPitch = ctx.shared && ctx.shared.sportsSim && typeof ctx.shared.sportsSim.getSoccerPitch === 'function'
              ? ctx.shared.sportsSim.getSoccerPitch('sportplatz_hochweid')
              : null;
            if (simPitch && simPitch.mode === 'GOAL_CELEBRATION') {
              const gPt = pitchUV(0, 0);
              const pulse = ((evalSec * 0.5) % 1 + 1) % 1;
              drawables.push({
                layer: 'landmark',
                sortY: gPt.v * worldH + 10,
                depthMasked: false,
                wx: gPt.u * worldW,
                wy: gPt.v * worldH,
                bounds: { ex: 36 * wScale, eyUp: 36 * wScale, eyDn: 18 * wScale },
                d16: 0,
                draw(targetCtx) {
                  drawGoalConfetti(targetCtx, toX(gPt.u), toY(gPt.v), s, pulse, Math.floor(evalSec));
                },
              });
            }
          }
        }
      }

      // =======================================================================
      // 2. LAUFTREFF KILCHBERG — Lakeside Running Group
      // =======================================================================
      if (sched.runningGroup.active) {
        const poly = ensurePoly(ctx);
        const LAP_PERIOD_SEC = 1080.0; // 18-minute out-and-back along lakefront
        const RUNNER_LAG_SEC = 2.5;
        const uLoopLeader = (((evalSec % LAP_PERIOD_SEC) + LAP_PERIOD_SEC) % LAP_PERIOD_SEC) / LAP_PERIOD_SEC;
        const leaderFrac = uLoopLeader < 0.5 ? (uLoopLeader * 2.0) : (2.0 - uLoopLeader * 2.0);

        const runners = rosters.runners;
        counts.runningGroup = runners.length;

        const leaderSample = samplePolyline(poly, leaderFrac);
        inspectables.push({
          id: 'sports_teams_lauftreff',
          kind: 'sports_team',
          title: `Lauftreff Kilchberg · ${sched.runningGroup.sessionLabel}`,
          sub: `${runners.length} runners · ${sched.runningGroup.paceKmh.toFixed(1)} km/h pace`,
          specs: [
            ['Route', 'Lakefront Promenade (Morfanlage ↔ Schooren)'],
            ['Pace', `${sched.runningGroup.paceKmh.toFixed(1)} km/h (${runners.length} runners)`],
            ['Pace Leader', runners[0].name],
            ['Group', runners.slice(1, 5).map((r) => r.name).join(', ')],
          ],
          u: leaderSample.u,
          v: leaderSample.v,
          wx: leaderSample.u * worldW,
          wy: leaderSample.v * worldH,
          radiusCss: 16,
        });

        for (let i = 0; i < runners.length; i++) {
          const r = runners[i];
          const runnerSec = evalSec - i * RUNNER_LAG_SEC;
          const uLoopR = (((runnerSec % LAP_PERIOD_SEC) + LAP_PERIOD_SEC) % LAP_PERIOD_SEC) / LAP_PERIOD_SEC;
          const rGoingForward = uLoopR < 0.5;
          const rFrac = rGoingForward ? (uLoopR * 2.0) : (2.0 - uLoopR * 2.0);
          const rDirSign = rGoingForward ? 1 : -1;
          const sp = samplePolyline(poly, rFrac);
          // 2-abreast pack offset perpendicular to path tangent
          const lane = i === 0 ? 0 : ((i & 1) ? -1 : 1);
          const lat = lane * 0.00018;
          const ru = sp.u - sp.dv * lat;
          const rv = sp.v + sp.du * lat;
          const sx = toX(ru);
          const sy = toY(rv);
          if (!inView(sx, sy, 48)) continue;

          const kit = r.kit || RUNNER_KITS[i % RUNNER_KITS.length];
          pushCitizenSprite(ru, rv, sp.d16, 1.0, kit.coat, kit.pants, r.hair, evalSec * 9.5 + i * 0.9, {
            isJogger: true,
            sweatbandCol: kit.band,
            facing: (sp.du * rDirSign >= 0) ? 1 : -1,
            dimNight: isNight,
          });
        }
      }

      // =======================================================================
      // 3. SEEBAD KILCHBERG — Summer Beach Volleyball (2v2)
      // =======================================================================
      if (sched.beachVolleyball.active) {
        const bvC = BEACH_VOLLEY.center;
        const bvHL = BEACH_VOLLEY.half_l;
        const bvHW = BEACH_VOLLEY.half_w;
        const bvUV = (lu, lv) => ({
          u: bvC[0] + lu * bvHL[0] + lv * bvHW[0],
          v: bvC[1] + lu * bvHL[1] + lv * bvHW[1],
        });

        const bvVisible = boxInView(bvC[0] - 0.006, bvC[1] - 0.006, bvC[0] + 0.006, bvC[1] + 0.006);
        const bv = evalBeachVolleyballState(evalSec);
        counts.beachVolleyball = rosters.beachVolleyball.length;

        inspectables.push({
          id: 'sports_teams_beach_volleyball',
          kind: 'sports_team',
          title: 'Seebad Kilchberg · Beach Volleyball 2v2',
          sub: `Score ${bv.scoreA}–${bv.scoreB} · ${bv.phaseName}`,
          specs: [
            ['Venue', 'Seebad Kilchberg Sand Court'],
            ['Score', `${bv.scoreA}–${bv.scoreB} (${bv.phaseName})`],
            ['Team A (Blue)', rosters.beachVolleyball.slice(0, 2).map((p) => p.name).join(', ')],
            ['Team B (Orange)', rosters.beachVolleyball.slice(2, 4).map((p) => p.name).join(', ')],
          ],
          u: bvC[0],
          v: bvC[1],
          wx: bvC[0] * worldW,
          wy: bvC[1] * worldH,
          radiusCss: 18,
        });

        if (bvVisible) {
          // Sand court outline & net posts
          const c00 = bvUV(-1, -1);
          const c10 = bvUV(1, -1);
          const c11 = bvUV(1, 1);
          const c01 = bvUV(-1, 1);
          const n0 = bvUV(0, -1.06);
          const n1 = bvUV(0, 1.06);

          const bvExW = (Math.abs(bvHL[0]) + Math.abs(bvHW[0])) * worldW * 1.08 + 3 * wScale;
          const bvEyW = (Math.abs(bvHL[1]) + Math.abs(bvHW[1])) * worldH * 1.08 + 3 * wScale;
          drawables.push({
            layer: 'ground_y',
            sortY: bvC[1] * worldH - 12,
            depthMasked: true,
            groundPlane: true,
            extraVertPx: 0,
            wx: bvC[0] * worldW,
            wy: bvC[1] * worldH,
            bounds: { ex: bvExW, eyUp: bvEyW + 7 * wScale, eyDn: bvEyW },
            d16: evalD16(bvC[0], bvC[1], BEACH_VOLLEY.elevM, BEACH_VOLLEY.d16),
            draw(targetCtx) {
              targetCtx.save();
              // Warm sand court fill
              targetCtx.fillStyle = shadeHex('#e7cf9d', 1.0, mode);
              targetCtx.beginPath();
              targetCtx.moveTo(toX(c00.u), toY(c00.v));
              targetCtx.lineTo(toX(c10.u), toY(c10.v));
              targetCtx.lineTo(toX(c11.u), toY(c11.v));
              targetCtx.lineTo(toX(c01.u), toY(c01.v));
              targetCtx.closePath();
              targetCtx.fill();

              // Crisp white court boundary tape
              targetCtx.strokeStyle = 'rgba(248,250,252,0.82)';
              targetCtx.lineWidth = Math.max(0.8, 1.1 * s);
              targetCtx.stroke();

              // Net posts & elevated net tape
              const p0x = toX(n0.u);
              const p0y = toY(n0.v);
              const p1x = toX(n1.u);
              const p1y = toY(n1.v);
              const netH = Math.max(3, 6.2 * s);
              targetCtx.strokeStyle = '#334155';
              targetCtx.lineWidth = Math.max(1.0, 1.4 * s);
              targetCtx.beginPath();
              targetCtx.moveTo(p0x, p0y);
              targetCtx.lineTo(p0x, p0y - netH);
              targetCtx.moveTo(p1x, p1y);
              targetCtx.lineTo(p1x, p1y - netH);
              targetCtx.stroke();

              // Top white net band + mesh
              targetCtx.strokeStyle = 'rgba(248,250,252,0.88)';
              targetCtx.lineWidth = Math.max(0.9, 1.2 * s);
              targetCtx.beginPath();
              targetCtx.moveTo(p0x, p0y - netH);
              targetCtx.lineTo(p1x, p1y - netH);
              targetCtx.stroke();

              targetCtx.strokeStyle = 'rgba(226,232,240,0.45)';
              targetCtx.lineWidth = Math.max(0.6, 0.8 * s);
              targetCtx.beginPath();
              targetCtx.moveTo(p0x, p0y - netH * 0.6);
              targetCtx.lineTo(p1x, p1y - netH * 0.6);
              targetCtx.stroke();
              targetCtx.restore();
            },
          });

          // 4 Beach Volleyball players
          for (let i = 0; i < 4; i++) {
            const pl = bv.players[i];
            const cit = rosters.beachVolleyball[i];
            const pt = bvUV(pl.lu, pl.lv);
            const d16 = evalD16(pt.u, pt.v, BEACH_VOLLEY.elevM, BEACH_VOLLEY.d16);
            const kit = cit.kit || VOLLEY_KITS[i];
            pushCitizenSprite(pt.u, pt.v, d16, 0.96, kit.coat, kit.pants, cit.hair, evalSec * 7.2 + i * 1.5, {
              jumpZ: pl.jumpZ,
              sweatbandCol: kit.band,
              isWaving: pl.jumpZ > 0.2,
              facing: i < 2 ? 1 : -1,
            });
          }

          // 3D Volleyball with ground shadow
          const bPt = bvUV(bv.ball.lu, bv.ball.lv);
          drawables.push({
            layer: 'landmark',
            sortY: bPt.v * worldH + 4,
            depthMasked: false,
            wx: bPt.u * worldW,
            wy: bPt.v * worldH,
            bounds: { ex: 10 * wScale, eyUp: 24 * wScale, eyDn: 6 * wScale },
            d16: 0,
            draw(targetCtx) {
              drawBall3D(targetCtx, toX(bPt.u), toY(bPt.v), bv.ball.z, s, 1.9, '#fde047', '#0284c7');
            },
          });
        }
      }

      // =======================================================================
      // 4. TC KILCHBERG — Tennis Doubles / Interclub
      // =======================================================================
      if (sched.tennisInterclub.active) {
        const vigTC = ctx.animData && ctx.animData.ambient && ctx.animData.ambient.vignettes
          && ctx.animData.ambient.vignettes.tc_kilchberg;
        const rawCourt0 = Array.isArray(vigTC)
          ? vigTC[0]
          : (vigTC && Array.isArray(vigTC.courts) ? vigTC.courts[0] : null);
        const court0Valid = !!(rawCourt0 && isFiniteVec2(rawCourt0.sw) && isFiniteVec2(rawCourt0.ne) && isFiniteVec2(rawCourt0.lat));
        const court0 = court0Valid ? rawCourt0 : DEFAULT_TC_COURT0;
        const tcMode = lastState.tennisMode;
        const tcPlayers = rosters.tennisInterclub;
        counts.teamPlayers += tcPlayers.length;

        const tcCenterU = tcMode === 'doubles_match'
          ? (court0.sw[0] + court0.ne[0]) * 0.5
          : TC_TERRACE_UV[0];
        const tcCenterV = tcMode === 'doubles_match'
          ? (court0.sw[1] + court0.ne[1]) * 0.5
          : TC_TERRACE_UV[1];

        inspectables.push({
          id: 'sports_teams_tc_kilchberg',
          kind: 'sports_team',
          title: tcMode === 'doubles_match'
            ? 'TC Kilchberg · Interclub Doubles Match'
            : 'TC Kilchberg · Interclub Squad Warmup',
          sub: `Villa Spinnergut Clay Courts · ${tcMode === 'doubles_match' ? 'Court 1 Doubles' : 'Clubhouse Terrace Warmup'}`,
          specs: [
            ['Venue', 'TC Kilchberg · Villa Spinnergut'],
            ['Mode', tcMode === 'doubles_match' ? 'Court 1 Doubles Match' : 'Clubhouse Terrace Warmup'],
            ['Team A', tcPlayers.slice(0, 2).map((p) => p.name).join(', ')],
            ['Team B', tcPlayers.slice(2, 4).map((p) => p.name).join(', ')],
          ],
          u: tcCenterU,
          v: tcCenterV,
          wx: tcCenterU * worldW,
          wy: tcCenterV * worldH,
          radiusCss: 18,
        });

        if (boxInView(tcCenterU - 0.012, tcCenterV - 0.012, tcCenterU + 0.012, tcCenterV + 0.012)) {
          if (tcMode === 'doubles_match') {
            const td = evalTennisDoublesState(evalSec);
            const tcUV = (lu, lv) => {
              const f = 0.5 * (lu + 1.0);
              return {
                u: court0.sw[0] + (court0.ne[0] - court0.sw[0]) * f + court0.lat[0] * lv,
                v: court0.sw[1] + (court0.ne[1] - court0.sw[1]) * f + court0.lat[1] * lv,
              };
            };
            for (let i = 0; i < 4; i++) {
              const pl = td.players[i];
              const cit = tcPlayers[i];
              const pt = tcUV(pl.lu, pl.lv);
              const d16 = evalD16(pt.u, pt.v, 476.0, TC_TERRACE_D16);
              const kit = cit.kit || TENNIS_KITS[i];
              pushCitizenSprite(pt.u, pt.v, d16, 0.96, kit.coat, kit.pants, cit.hair, evalSec * 6.0 + i * 1.3, {
                sweatbandCol: kit.band,
                facing: i < 2 ? 1 : -1,
              });
            }
            const bPt = tcUV(td.ball.lu, td.ball.lv);
            drawables.push({
              layer: 'landmark',
              sortY: bPt.v * worldH + 4,
              depthMasked: false,
              wx: bPt.u * worldW,
              wy: bPt.v * worldH,
              bounds: { ex: 8 * wScale, eyUp: 18 * wScale, eyDn: 6 * wScale },
              d16: 0,
              draw(targetCtx) {
                drawBall3D(targetCtx, toX(bPt.u), toY(bPt.v), td.ball.z, s, 1.5, '#bef264', null);
              },
            });
          } else {
            // Terrace warmup at Villa Spinnergut (zero double-draw with sports.js clay courts)
            for (let i = 0; i < 4; i++) {
              const cit = tcPlayers[i];
              const ox = ((i % 2) - 0.5) * 0.0014;
              const oy = (Math.floor(i / 2) - 0.5) * 0.0012;
              const u = TC_TERRACE_UV[0] + ox + Math.sin(evalSec * 0.9 + i) * 0.00018;
              const v = TC_TERRACE_UV[1] + oy + Math.cos(evalSec * 0.8 + i) * 0.00015;
              const d16 = evalD16(u, v, 476.0, TC_TERRACE_D16);
              const kit = cit.kit || TENNIS_KITS[i];
              pushCitizenSprite(u, v, d16, 0.96, kit.coat, kit.pants, cit.hair, evalSec * 4.2 + i * 1.4, {
                sweatbandCol: kit.band,
                isChatting: i < 2,
                isJogger: i >= 2,
              });
            }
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
      return { ...counts };
    },

    destroy() {
      if (unsubscribeSpecs) {
        try { unsubscribeSpecs(); } catch (_) {}
        unsubscribeSpecs = null;
      }
      cachedInspectables = [];
      counts = { teamPlayers: 0, runningGroup: 0, beachVolleyball: 0 };
    },
  };
}
