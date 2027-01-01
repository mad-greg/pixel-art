/**
 * Kilchberg Collision-Free Maritime Simulation Engine (v14 — F12).
 *
 * Unified stateful VesselSim published on `ctx.shared.vesselSim`:
 *   - Consumes `VesselSpec` from `SpecRegistry.getVessels()` with graceful fallback
 *     to `animData.ships` + default SUP/skiff patrol routes.
 *   - Authentic Lake Zurich COLREGs priority hierarchy:
 *       1 = zsg_steamer (Kursschiff, absolute right-of-way)
 *       2 = sailboat
 *       3 = skiff / sup (slow SUPs strictly 1.5–1.8 m/s, >= 2 in day, 0 at night)
 *       4 = motorboat (boesch_runabout)
 *   - 2-Tier Avoidance using M1's `createSpatialGrid(16)`, `uvToMeters`, `metersToUv`:
 *       Tier 1: 15 s CPA longitudinal speed yielding
 *       Tier 2: Water-mask-validated smooth lateral starboard offset
 *   - Static & swimmer exclusion zones (Bendlikon Pier, Seebad jetty/swimmers, boats at their buoys).
 *   - Single source of truth for Bendlikon Pier gangplank (`getPierDockState('bendlikon')`),
 *     wildlife avoidance (`getVessels()`), and spatial boat audio.
 *
 * 100% deterministic (zero Math.random()), extreme-timestamp safe (?t=-5, 1e16, NaN).
 */

import { HARBOUR_BOATS } from './harbour_boats.js?v=33.6';
import { buildStopSchedule, evalStopSchedule, evalWithStationStop } from './schedule.js?v=33.6';
import { createSpatialGrid, metersToUv, uvToMeters } from './spatial.js?v=33.6';
import { berthed, lane, planOf } from './ship_timetable.js?v=33.6';

const PERIOD_SEC = 1800.0;
const DAY_SEC = 86400.0;
const FIXED_DT = 0.1;

const VALID_SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);
const VALID_CONDITIONS = new Set(['sunny', 'cloudy', 'rain', 'snow', 'fog']);

/**
 * Deterministic Lake Zurich leisure & Seebad activity profile shared by
 * `vessel_sim.js` and `living/plugins/seebad.js`.
 *
 * When `weatherSnapshot` is null/undefined (e.g. deterministic `?t=` mode),
 * defaults to warm sunny summer (22 °C) for 100% v14 pixel & count parity.
 */
export function computeLakeLeisureProfile(clockSnapshot = null, weatherSnapshot = null, mode = 'day') {
  const rawSeason = (weatherSnapshot && typeof weatherSnapshot.season === 'string' && VALID_SEASONS.has(weatherSnapshot.season))
    ? weatherSnapshot.season
    : ((clockSnapshot && typeof clockSnapshot.season === 'string' && VALID_SEASONS.has(clockSnapshot.season))
      ? clockSnapshot.season
      : 'summer');
  const season = rawSeason;

  const condition = (weatherSnapshot && typeof weatherSnapshot.condition === 'string' && VALID_CONDITIONS.has(weatherSnapshot.condition))
    ? weatherSnapshot.condition
    : 'sunny';

  const defaultTempC = season === 'summer' ? 22 : (season === 'spring' ? 15 : (season === 'autumn' ? 12 : 1));
  const temperatureC = (weatherSnapshot && typeof weatherSnapshot.temperatureC === 'number' && Number.isFinite(weatherSnapshot.temperatureC))
    ? weatherSnapshot.temperatureC
    : defaultTempC;

  const isExplicitDaylight = mode === 'day' || mode === 'sunset';
  const isLiveNightHour = !!(
    !isExplicitDaylight
    && clockSnapshot
    && clockSnapshot.clockMode !== 'deterministic'
    && typeof clockSnapshot.hours === 'number'
    && Number.isFinite(clockSnapshot.hours)
    && (clockSnapshot.hours >= 22 || clockSnapshot.hours < 6)
  );

  // Strict diurnal guard: night always clears all leisure craft & Seebad activity
  if (mode === 'night' || isLiveNightHour) {
    return {
      level: 0,
      season,
      condition,
      temperatureC,
      sailboats: 0,
      sups: 0,
      skiff: false,
      motorboat: false,
      seebadPoolSwimmers: 0,
      seebadLakeSwimmers: 0,
      seebadBathers: 0,
      seebadUmbrellas: 0,
      seebadDiver: false,
    };
  }

  // Keep Seebad swimmers/divers/umbrellas/sailboats strictly seasonal & weather-gated,
  // while keeping daytime wetsuit SUPs active unless explicitly overridden to winter/rain/snow/fog.
  const hasExplicitWeatherClear = !!(
    weatherSnapshot
    && (weatherSnapshot.weatherMode === 'rain' || weatherSnapshot.weatherMode === 'snow' || weatherSnapshot.weatherMode === 'fog')
  );
  const hasExplicitWinterOverride = !!(
    weatherSnapshot && weatherSnapshot.seasonMode === 'winter'
  );
  const daytimeSups = (hasExplicitWeatherClear || hasExplicitWinterOverride) ? 0 : 2;

  // Hard seasonal/weather clear: rain/snow/fog, winter, or cold (< 6 °C)
  if (
    condition === 'rain'
    || condition === 'snow'
    || condition === 'fog'
    || season === 'winter'
    || temperatureC < 6
  ) {
    return {
      level: 0,
      season,
      condition,
      temperatureC,
      sailboats: 0,
      sups: daytimeSups,
      skiff: false,
      motorboat: false,
      seebadPoolSwimmers: 0,
      seebadLakeSwimmers: 0,
      seebadBathers: 0,
      seebadUmbrellas: 0,
      seebadDiver: false,
    };
  }

  // Warm summer (or warm May/early-September Badi-season) day/sunset: full fleet & Seebad activity
  const isLiveClock = !!(clockSnapshot && clockSnapshot.clockMode !== 'deterministic');
  const month = (clockSnapshot && Number.isInteger(clockSnapshot.month)) ? clockSnapshot.month : null;
  const dom = (clockSnapshot && Number.isInteger(clockSnapshot.dayOfMonth)) ? clockSnapshot.dayOfMonth : 1;
  const inWarmShoulderBadi = isLiveClock && (month === 5 || (month === 9 && dom <= 20)) && temperatureC >= 20;
  if ((season === 'summer' && temperatureC >= 18 || inWarmShoulderBadi) && (condition === 'sunny' || condition === 'cloudy')) {
    const umbrellas = (condition === 'cloudy' && temperatureC < 20) ? 2 : 3;
    return {
      level: 2,
      season,
      condition,
      temperatureC,
      sailboats: 3,
      sups: 2,
      skiff: true,
      motorboat: true,
      seebadPoolSwimmers: 3,
      seebadLakeSwimmers: 2,
      seebadBathers: 4,
      seebadUmbrellas: umbrellas,
      seebadDiver: true,
    };
  }

  // Cool / Spring / Autumn: reduced leisure fleet & heated pool swimmers
  const isSunny = condition === 'sunny';
  const tooColdForOpenCraft = isLiveClock && (month === 11 || (month !== null && month <= 2) || temperatureC < 9);
  return {
    level: 1,
    season,
    condition,
    temperatureC,
    sailboats: tooColdForOpenCraft ? 0 : (isSunny ? 2 : 1),
    sups: daytimeSups,
    skiff: !tooColdForOpenCraft,
    motorboat: !tooColdForOpenCraft && isSunny,
    seebadPoolSwimmers: 2,
    seebadLakeSwimmers: 0,
    seebadBathers: isSunny ? 2 : 1,
    seebadUmbrellas: 0,
    seebadDiver: false,
  };
}

const DEFAULT_PATROL_SPECS = [
  {
    id: 'skiff:sulzergut',
    name: 'Rowing boat',
    kind: 'skiff',
    animShipId: null,
    priorityClass: 3,
    hullLengthM: 5.8,
    hullBeamM: 1.0,
    maxSpeedMps: 1.8,
    closed: false,
    schedule: { mode: 'patrol', u0: 0.618, v0: 0.566, u1: 0.678, v1: 0.522, spd: 0.0026, ph: 0.31 },
    diurnal: { day: true, sunset: true, night: false },
  },
  {
    id: 'sup:bendlikon',
    name: 'Stand-up paddler',
    kind: 'sup',
    animShipId: null,
    priorityClass: 3,
    hullLengthM: 3.4,
    hullBeamM: 0.85,
    maxSpeedMps: 1.6,
    closed: false,
    schedule: { mode: 'patrol', u0: 0.566, v0: 0.610, u1: 0.629, v1: 0.566, spd: 0.0024, ph: 0.15 },
    appearance: { board: '#38bdf8', shirt: '#f43f5e', hair: '#2d241c' },
    diurnal: { day: true, sunset: true, night: false },
  },
  {
    id: 'sup:seebad',
    name: 'Stand-up paddler',
    kind: 'sup',
    animShipId: null,
    priorityClass: 3,
    hullLengthM: 3.4,
    hullBeamM: 0.85,
    maxSpeedMps: 1.6,
    closed: false,
    schedule: { mode: 'patrol', u0: 0.446, v0: 0.730, u1: 0.506, v1: 0.675, spd: 0.0021, ph: 0.62 },
    appearance: { board: '#fbbf24', shirt: '#0d9488', hair: '#5c4028' },
    diurnal: { day: true, sunset: true, night: false },
  },
];

// Static & swimmer exclusion zones in meters
function buildExclusionZones() {
  const zones = [];
  const addZone = (id, u, v, radiusM, exemptKinds = []) => {
    const m = uvToMeters(u, v);
    zones.push({ id, u, v, xM: m.xM, yM: m.yM, radiusM, exemptKinds });
  };
  // Bendlikon Pier abutment & berth (exempt zsg_steamer which docks there)
  addZone('bendlikon_pier', 0.5852, 0.5796, 16.0, ['zsg_steamer']);
  // the water off the Seebad with the diving tower, the rafts and the swimmers, up to the yellow buoys
  addZone('seebad_swimmers', 0.4092, 0.7375, 30.0, []);
  // Boats at their buoys: [u, v, heading, length, colour, at a berth, all year]
  HARBOUR_BOATS.forEach((b, i) => { if (!b[5]) addZone(`buoy:${i}`, b[0], b[1], 6.0, ['zsg_steamer']); });
  return zones;
}

const EXCLUSION_ZONES = buildExclusionZones();

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function normalizeTimeSec(tSec) {
  if (typeof tSec !== 'number' || !Number.isFinite(tSec)) return 0;
  const r = tSec % PERIOD_SEC;
  return r < 0 ? r + PERIOD_SEC : r;
}

function normalizeDaySec(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return 0;
  const r = sec % DAY_SEC;
  return r < 0 ? r + DAY_SEC : r;
}

const STAY = 45, SLOW = 36, AWAY = Object.freeze({ active: false, frac: -1, speedRatio: 0, isDwelling: false, dwellProgress: 0 });
/** Where a ship of the timetable is: it lies at the pier until the minute of its departure, or goes by at that time. */
function evalTimetableFerry(v, sec, plan) {
  const own = plan[v.calls]; if (!own) return AWAY;
  for (const way of v.lanes) for (const at of Array.isArray(own) ? own : own[way.to]) {
    const q = sec - at + way.leaves;
    if (q < 0 || q >= way.sched.activeSec) continue;
    const st = evalStopSchedule(way.sched, q, 0);
    return { active: st.frac >= 0 && st.frac <= 1, frac: st.frac, speedRatio: st.speedRatio, isDwelling: st.isDwelling, dwellProgress: st.dwellProgress, way, at };
  }
  return AWAY;
}
/** The ways of a ship and, for each, the seconds from its beginning to the pier. */
function lanesOf(sp, ship, speed, stopFrac) {
  const make = (to, out) => {
    const s = lane(ship, sp.stops ? stopFrac : null, out, to === 'north'), sched = buildStopSchedule(s.length_m, speed, sp.stops ? [s.frac] : [], sp.stops ? STAY : 0, SLOW, 0), stay = sched.segs.find((g) => g.type === 'dwell');
    return { to, ship: s, sched, leaves: stay ? stay.t1 : s.frac * sched.activeSec };
  };
  return sp.calls === 'south' || sp.calls === 'north' ? [make(sp.calls, sp.out)] : [make('south', sp.out), make('north', sp.out + 60)];
}

function defaultPriorityForKind(kind) {
  if (kind === 'zsg_steamer') return 1;
  if (kind === 'sailboat') return 2;
  if (kind === 'skiff' || kind === 'sup') return 3;
  return 4;
}

function defaultHullForKind(kind) {
  if (kind === 'zsg_steamer') return { len: 50.0, beam: 12.0 };
  if (kind === 'sailboat') return { len: 9.2, beam: 3.0 };
  if (kind === 'motorboat') return { len: 7.2, beam: 2.4 };
  if (kind === 'skiff') return { len: 5.8, beam: 1.0 };
  return { len: 3.4, beam: 0.85 };
}

function samplePolylineUV(pts, frac, closed) {
  const n = pts ? pts.length : 0;
  if (n < 2) return null;
  const f = closed ? (((frac % 1) + 1) % 1) : clamp(frac, 0, 1);
  const fIdx = f * (n - 1);
  const i0 = Math.min(n - 2, Math.max(0, Math.floor(fIdx)));
  const t = fIdx - i0;
  const p0 = pts[i0];
  const p1 = pts[i0 + 1];
  const u = p0[0] + (p1[0] - p0[0]) * t;
  const v = p0[1] + (p1[1] - p0[1]) * t;

  const ia = Math.max(0, i0 - 3);
  const ib = Math.min(n - 1, i0 + 4);
  const mA = uvToMeters(pts[ia][0], pts[ia][1]);
  const mB = uvToMeters(pts[ib][0], pts[ib][1]);
  let dx = mB.xM - mA.xM;
  let dy = mB.yM - mA.yM;
  const dLen = Math.hypot(dx, dy);
  if (dLen > 1e-4) {
    dx /= dLen;
    dy /= dLen;
  } else {
    dx = 1;
    dy = 0;
  }
  const mPos = uvToMeters(u, v);
  return { u, v, xM: mPos.xM, yM: mPos.yM, dirX: dx, dirY: dy };
}

function isHullInWater(xM, yM, dirX, dirY, hullLenM, hullBeamM, depthMgr) {
  if (!depthMgr || typeof depthMgr.isWaterUV !== 'function') return true;
  if (typeof depthMgr.isWaterMaskReady === 'function' && !depthMgr.isWaterMaskReady()) return true;
  const halfL = Math.min(18, hullLenM * 0.42);
  const halfB = Math.min(5, hullBeamM * 0.5);
  const nx = dirY;
  const ny = -dirX;
  const checks = [
    [xM, yM],
    [xM + dirX * halfL, yM + dirY * halfL],
    [xM - dirX * halfL, yM - dirY * halfL],
    [xM + nx * halfB, yM + ny * halfB],
    [xM - nx * halfB, yM - ny * halfB],
  ];
  for (let i = 0; i < checks.length; i++) {
    const uv = metersToUv(checks[i][0], checks[i][1]);
    if (!depthMgr.isWaterUV(uv.u, uv.v)) return false;
  }
  return true;
}

function isClearOfExclusions(xM, yM, radiusM, kind) {
  for (let i = 0; i < EXCLUSION_ZONES.length; i++) {
    const z = EXCLUSION_ZONES[i];
    if (z.exemptKinds.includes(kind)) continue;
    const d = Math.hypot(xM - z.xM, yM - z.yM);
    if (d < z.radiusM + radiusM) return false;
  }
  return true;
}

export function createVesselSim(animData, specs = null) {
  const spatialGrid = createSpatialGrid(16);
  const queryBuf = [];

  const shipById = new Map();
  const animShips = (animData && Array.isArray(animData.ships)) ? animData.ships : [];
  for (let i = 0; i < animShips.length; i++) {
    const s = animShips[i];
    shipById.set(s.id || `ship:${i}`, { ship: s, sIdx: i });
  }

  let vessels = [];
  let prevXM = new Float64Array(0);
  let prevYM = new Float64Array(0);
  let savedLatOffset = new Float64Array(0);
  let savedSpeedFactor = new Float64Array(0);
  let lastTNorm = null;
  let lastMode = 'day';
  let lastJumpNonce = null;
  let lastProfileKey = '';
  let lastLiveMode = null;
  let lastZurichSec = null;
  let specVersionKey = '';

  // Cumulative telemetry across simulation run
  let minPairwiseClearanceM = Infinity;
  let collisionCount = 0;
  let maxSupSpeedMps = 0;

  function buildVesselList(activeSpecs) {
    const specList = (activeSpecs && typeof activeSpecs.getVessels === 'function')
      ? activeSpecs.getVessels()
      : null;

    const rawSpecs = [];
    if (Array.isArray(specList) && specList.length > 0) {
      for (let i = 0; i < specList.length; i++) {
        rawSpecs.push(specList[i]);
      }
    } else {
      for (let i = 0; i < animShips.length; i++) {
        const s = animShips[i];
        const hull = defaultHullForKind(s.kind);
        rawSpecs.push({
          id: s.id || `ship:${i}`,
          name: s.name || s.id || `Vessel ${i + 1}`,
          kind: s.kind || 'sailboat',
          animShipId: s.id || `ship:${i}`,
          priorityClass: defaultPriorityForKind(s.kind),
          hullLengthM: hull.len,
          hullBeamM: hull.beam,
          maxSpeedMps: s.speed_mps || 3.0,
          closed: !!s.closed,
          schedule: s.stop_frac != null
            ? { mode: 'timetable', stops: [{ pierId: 'bendlikon', frac: s.stop_frac, dwellSec: s.dwell_sec || 5.5 }] }
            : { mode: 'loop', phase: s.phase || 0 },
          periodicFallback: { mode: 'periodic', phase: s.phase || 0, speedMps: s.speed_mps || 6.8 },
          diurnal: { day: true, sunset: true, night: s.kind === 'zsg_steamer' },
        });
      }
      for (let i = 0; i < DEFAULT_PATROL_SPECS.length; i++) {
        rawSpecs.push(DEFAULT_PATROL_SPECS[i]);
      }
    }

    vessels = [];
    const kindCounters = { sailboat: 0, sup: 0, motorboat: 0, skiff: 0 };
    for (let i = 0; i < rawSpecs.length; i++) {
      const sp = rawSpecs[i];
      const shipEntry = sp.animShipId ? shipById.get(sp.animShipId) : null;
      const animShip = shipEntry ? shipEntry.ship : null;
      const sIdx = shipEntry ? shipEntry.sIdx : i;
      const hull = defaultHullForKind(sp.kind);
      const hullLengthM = sp.hullLengthM || hull.len;
      const hullBeamM = sp.hullBeamM || hull.beam;
      // Effective bounding radius for collision-free separation
      const hullRadiusM = sp.kind === 'zsg_steamer'
        ? hullLengthM * 0.36
        : Math.max(hullBeamM * 0.6, hullLengthM * 0.35);

      let patrolLenM = 200;
      let patrolP0 = null;
      let patrolP1 = null;
      if (sp.schedule && sp.schedule.mode === 'patrol') {
        patrolP0 = uvToMeters(sp.schedule.u0, sp.schedule.v0);
        patrolP1 = uvToMeters(sp.schedule.u1, sp.schedule.v1);
        patrolLenM = Math.max(20, Math.hypot(patrolP1.xM - patrolP0.xM, patrolP1.yM - patrolP0.yM));
      }

      // Pre-allocated shifted pts buffer for drawing when laterally offset
      let renderPts = null;
      let renderShip = null;
      if (animShip && Array.isArray(animShip.pts)) {
        renderPts = animShip.pts.map((pt) => pt.slice());
        renderShip = { ...animShip, pts: renderPts };
      }

      const stopInfo = (sp.schedule && Array.isArray(sp.schedule.stops) && sp.schedule.stops[0]) || null;
      const basePhase = (sp.periodicFallback && sp.periodicFallback.phase != null)
        ? sp.periodicFallback.phase
        : ((sp.schedule && sp.schedule.phase != null) ? sp.schedule.phase : ((animShip && animShip.phase) || 0));

      const kind = sp.kind || 'sailboat';
      const routeLenM = (animShip && animShip.length_m) ? animShip.length_m : patrolLenM;
      const maxSpeedMps = kind === 'sup'
        ? clamp(sp.maxSpeedMps || 1.6, 1.4, 1.75)
        : (sp.maxSpeedMps || (animShip && animShip.speed_mps) || 3.0);
      const stopFrac = stopInfo ? stopInfo.frac : (animShip ? animShip.stop_frac : null);
      const dwellSec = stopInfo ? stopInfo.dwellSec : (animShip ? animShip.dwell_sec : 5.5);

      let leisureTier = sp.leisureTier;
      if (leisureTier == null && Object.prototype.hasOwnProperty.call(kindCounters, kind)) {
        kindCounters[kind] += 1;
        leisureTier = kindCounters[kind];
      }

      const lanes = kind === 'zsg_steamer' && animShip && sp.calls ? lanesOf(sp, animShip, maxSpeedMps, stopFrac) : null;

      vessels.push({
        id: sp.id,
        name: sp.name || sp.id,
        builtYear: sp.builtYear || null,
        kind,
        isPaddleSteamer: !!sp.isPaddleSteamer,
        seasons: Array.isArray(sp.seasons) ? sp.seasons : null,
        weatherSensitive: !!sp.weatherSensitive,
        leisureTier: leisureTier != null ? leisureTier : 1,
        priorityClass: sp.priorityClass != null ? sp.priorityClass : defaultPriorityForKind(kind),
        hullLengthM,
        hullBeamM,
        hullRadiusM,
        maxSpeedMps,
        closed: sp.closed != null ? !!sp.closed : !!(animShip && animShip.closed),
        schedule: sp.schedule || { mode: 'loop', phase: basePhase },
        calls: sp.calls || null, stops: !!sp.stops, liveOnly: !!sp.liveOnly, lanes, painted: sp.stops && animShip ? berthed(animShip, stopFrac) : animShip, call: null, to: null,
        stopFrac,
        dwellSec,
        pierId: stopInfo ? stopInfo.pierId : (kind === 'zsg_steamer' ? 'bendlikon' : null),
        basePhase,
        diurnal: sp.diurnal || { day: true, sunset: true, night: kind === 'zsg_steamer' },
        appearance: sp.appearance || null,
        animShip,
        sIdx,
        renderPts,
        renderShip,
        routeLenM,
        patrolP0,
        patrolP1,
        // Mutable simulation state
        visible: false,
        frac: basePhase,
        patrolDir: 1,
        speedMps: 0,
        speedRatio: 0,
        speedFactor: 1.0,
        latOffsetM: 0,
        targetLatOffsetM: 0,
        latOffsetU: 0,
        latOffsetV: 0,
        u: 0,
        v: 0,
        xM: 0,
        yM: 0,
        dirX: 1,
        dirY: 0,
        vxM: 0,
        vyM: 0,
        heading: 0,
        isDocked: false,
        dwellProg: 0,
        approaching: false,
      });
    }
    prevXM = new Float64Array(vessels.length);
    prevYM = new Float64Array(vessels.length);
    savedLatOffset = new Float64Array(vessels.length);
    savedSpeedFactor = new Float64Array(vessels.length);
  }

  function isActiveInMode(v, mode) {
    if (mode === 'night') {
      if (v.kind === 'sup' || v.kind === 'skiff') return false;
      return !!(v.diurnal && v.diurnal.night);
    }
    if (mode === 'sunset') {
      return !v.diurnal || v.diurnal.sunset !== false;
    }
    return !v.diurnal || v.diurnal.day !== false;
  }

  function isVesselAllowed(v, mode, profile, isLiveMode) {
    if (v.kind === 'zsg_steamer') {
      if (!isLiveMode) {
        if (v.liveOnly) return false;                                  // with ?t= only the one ship goes round
        return isActiveInMode(v, mode);
      }
      if (Array.isArray(v.seasons) && !v.seasons.includes(profile.season)) {
        return false;
      }
      return isActiveInMode(v, mode);
    }
    if (v.kind === 'sailboat') {
      return v.leisureTier <= profile.sailboats;
    }
    if (v.kind === 'sup') {
      return !isLiveMode && v.leisureTier <= profile.sups;              // in the real time of the day those of rowing.js are out, on warm days
    }
    if (v.kind === 'skiff') {
      return !!profile.skiff;
    }
    if (v.kind === 'motorboat') {
      return !!profile.motorboat;
    }
    return isActiveInMode(v, mode) && profile.level > 0;
  }

  function resetState(mode, profile, isLiveMode, zurichSec, resetTelemetry = true) {
    if (resetTelemetry) {
      minPairwiseClearanceM = Infinity;
      collisionCount = 0;
      maxSupSpeedMps = 0;
    }

    for (let i = 0; i < vessels.length; i++) {
      const v = vessels[i];
      v.speedFactor = 1.0;
      v.latOffsetM = 0; v.latV = 0; v.latHurry = 0;
      v.targetLatOffsetM = 0;
      v.latOffsetU = 0;
      v.latOffsetV = 0;
      v.isDocked = false;
      v.dwellProg = 0;
      v.approaching = false;

      if (v.schedule && v.schedule.mode === 'patrol') {
        const ph = ((v.schedule.ph || 0) % 1 + 1) % 1;
        // Start patrol at smooth interior phase
        v.frac = 0.5 + 0.45 * Math.sin(ph * Math.PI * 2);
        v.patrolDir = Math.cos(ph * Math.PI * 2) >= 0 ? 1 : -1;
      } else {
        v.frac = ((v.basePhase || 0) % 1 + 1) % 1;
        v.patrolDir = 1;
      }
      v.visible = isVesselAllowed(v, mode, profile, isLiveMode);
      v.speedMps = v.visible ? v.maxSpeedMps : 0;
      v.speedRatio = v.visible ? 1.0 : 0;
      syncVesselGeometry(v, 0, isLiveMode, zurichSec); v.bowX = v.dirX; v.bowY = v.dirY;
      if (resetTelemetry && v.visible && v.kind === 'sup' && v.speedMps > maxSupSpeedMps) {
        maxSupSpeedMps = v.speedMps;
      }
    }
    // Compute initial pairwise clearance at t = 0
    if (resetTelemetry) {
      for (let i = 0; i < vessels.length; i++) {
        const a = vessels[i];
        if (!a.visible) continue;
        for (let j = i + 1; j < vessels.length; j++) {
          const b = vessels[j];
          if (!b.visible) continue;
          const clearance = Math.hypot(b.xM - a.xM, b.yM - a.yM) - (a.hullRadiusM + b.hullRadiusM);
          if (clearance < minPairwiseClearanceM) minPairwiseClearanceM = clearance;
        }
      }
    }
  }

  function syncVesselGeometry(v, tCur, isLiveMode = false, zurichSec = null) {
    let baseX = 0;
    let baseY = 0;
    let dirX = 1;
    let dirY = 0;

    if (v.kind === 'zsg_steamer' && v.animShip && v.animShip.pts) {
      if (isLiveMode && zurichSec != null && v.lanes) {
        if (!v.visible) {
          v.isDocked = false;
          v.dwellProg = 0;
          v.approaching = false;
          v.speedMps = 0;
          v.speedRatio = 0;
          return;
        }
        const st = evalTimetableFerry(v, zurichSec, plan);
        if (st.way) { v.animShip = st.way.ship; v.routeLenM = st.way.ship.length_m; v.to = st.way.to; v.call = st.at; }
        v.visible = st.active && st.frac >= 0 && st.frac <= 1;
        v.frac = st.frac;
        v.speedRatio = st.speedRatio;
        v.speedMps = v.visible ? v.maxSpeedMps * st.speedRatio : 0;
        v.isDocked = v.visible && st.isDwelling;
        v.dwellProg = v.visible ? st.dwellProgress : 0;
        v.leaving = v.visible && v.stops && st.frac > st.way.ship.frac;
        v.approaching = v.visible && v.stops && !st.isDwelling && st.frac >= st.way.ship.frac - 0.05 && st.frac < st.way.ship.frac;
        if (!v.visible) return;
      } else {
        v.animShip = v.painted; v.to = 'south'; v.call = null; v.routeLenM = (v.painted && v.painted.length_m) || v.routeLenM;
        const st = evalWithStationStop(tCur, v.routeLenM, v.maxSpeedMps, v.stopFrac, v.dwellSec, v.basePhase, 5.0, 6.0);
        v.visible = v.visible && st.frac >= 0 && st.frac <= 1;
        v.frac = st.frac;
        v.speedRatio = st.speedRatio;
        v.speedMps = v.maxSpeedMps * st.speedRatio;
        v.isDocked = st.isDwelling;
        v.dwellProg = st.dwellProgress;
        v.approaching = !st.isDwelling && v.stopFrac != null && st.frac >= v.stopFrac - 0.08 && st.frac < v.stopFrac;
        if (!v.visible) return;
      }
      const sample = samplePolylineUV(v.animShip.pts, v.frac, false);
      if (!sample) { v.visible = false; return; }
      baseX = sample.xM;
      baseY = sample.yM;
      dirX = sample.dirX;
      dirY = sample.dirY;
    } else if (v.animShip && v.animShip.pts) {
      const sample = samplePolylineUV(v.animShip.pts, v.frac, v.closed);
      if (!sample) { v.visible = false; return; }
      baseX = sample.xM;
      baseY = sample.yM;
      dirX = sample.dirX;
      dirY = sample.dirY;
    } else if (v.patrolP0 && v.patrolP1) {
      const f = clamp(v.frac, 0, 1);
      baseX = v.patrolP0.xM + (v.patrolP1.xM - v.patrolP0.xM) * f;
      baseY = v.patrolP0.yM + (v.patrolP1.yM - v.patrolP0.yM) * f;
      const dx = (v.patrolP1.xM - v.patrolP0.xM) * v.patrolDir;
      const dy = (v.patrolP1.yM - v.patrolP0.yM) * v.patrolDir;
      const dLen = Math.hypot(dx, dy) || 1;
      dirX = dx / dLen;
      dirY = dy / dLen;
    } else {
      v.visible = false;
      return;
    }

    // Starboard normal (right of travel direction in ground meters)
    const starX = dirY;
    const starY = -dirX;
    const xM = baseX + starX * v.latOffsetM;
    const yM = baseY + starY * v.latOffsetM;
    const uv = metersToUv(xM, yM);
    const baseUv = metersToUv(baseX, baseY);

    v.xM = xM;
    v.yM = yM;
    v.u = uv.u;
    v.v = uv.v;
    v.latOffsetU = uv.u - baseUv.u;
    v.latOffsetV = uv.v - baseUv.v;
    v.dirX = dirX;
    v.dirY = dirY;
    v.heading = Math.atan2(dirY, dirX);
    v.vxM = dirX * v.speedMps;
    v.vyM = dirY * v.speedMps;
  }

  function updateRenderPts(v) {
    if (!v.animShip || !v.renderPts) return;
    const orig = v.animShip.pts;
    const n = orig.length;
    if (Math.abs(v.latOffsetM) < 0.05) return;
    const du = v.latOffsetU;
    const dv = v.latOffsetV;
    // Sync d16 depth when shifting laterally in v so Lake Zurich water surface never culls the vessel
    const d16Delta = dv * 12373.0 * 5.89;
    const centerIdx = Math.floor(clamp(v.frac, 0, 1) * (n - 1));
    for (let k = -24; k <= 8; k++) {
      const idx = v.closed ? (((centerIdx + k) % n) + n) % n : clamp(centerIdx + k, 0, n - 1);
      v.renderPts[idx][0] = orig[idx][0] + du;
      v.renderPts[idx][1] = orig[idx][1] + dv;
      if (orig[idx].length > 3 && typeof orig[idx][3] === 'number') {
        v.renderPts[idx][3] = clamp(Math.round(orig[idx][3] - d16Delta), 0, 65535);
      }
    }
  }

  function shouldYield(a, b) {
    if (b.priorityClass < a.priorityClass) return true;
    if (b.priorityClass > a.priorityClass) return false;
    return b.id < a.id;
  }

  const guests = new Map(); let plan = planOf({});
  /** Boats of other scenes, to which all but the ships of the timetable give way: a function of the second of the day. */
  function setGuests(at, scene = 'events') { if (at) guests.set(scene, at); else guests.delete(scene); }
  const allGuests = (sec) => { const list = []; for (const at of guests.values()) list.push(...at(sec)); return list; };

  /** The smallest way to the side with which a boat passes everything that lies still near it; null: `want` is free. */
  const still = [];
  function aroundStill(a, want, depthMgr) {
    const starX = a.dirY, starY = -a.dirX, baseX = a.xM - starX * a.latOffsetM, baseY = a.yM - starY * a.latOffsetM; still.length = 0;
    for (const z of EXCLUSION_ZONES) {
      if (z.exemptKinds.includes(a.kind)) continue;
      const clear = z.radiusM + a.hullRadiusM + 4, dx = z.xM - baseX, dy = z.yM - baseY, ahead = dx * a.dirX + dy * a.dirY, across = dx * starX + dy * starY;
      if (ahead > clear + 22 || ahead < -clear || Math.abs(across) > clear + 48) continue;
      still.push(across, clear);
    }
    const free = (l) => { for (let i = 0; i < still.length; i += 2) if (Math.abs(l - still[i]) < still[i + 1] - 0.01) return false; return true; };
    if (free(want)) return null;
    let best = null, least = Infinity;
    for (let i = 0; i < still.length; i += 2) for (const side of [-1, 1]) {
      const l = still[i] + side * still[i + 1], cost = Math.abs(l - want) + 0.6 * Math.abs(l - a.latOffsetM);
      if (cost >= least || Math.abs(l) > 40 || !free(l)) continue;
      if (!isHullInWater(baseX + starX * l, baseY + starY * l, a.dirX, a.dirY, a.hullLengthM, a.hullBeamM, depthMgr)) continue;
      best = l; least = cost;
    }
    return best;
  }

  function stepSim(dt, tCur, mode, depthMgr, profile, isLiveMode, zurichSec, recordTelemetry = true) {
    const visitors = guests.size && zurichSec !== null ? allGuests(zurichSec) : null;
    // 1. Update ZSG steamers (priority 1) and active flags, then index all active vessels in spatialGrid
    spatialGrid.clear();
    for (let i = 0; i < vessels.length; i++) {
      const v = vessels[i];
      v.visible = isVesselAllowed(v, mode, profile, isLiveMode);
      if (v.kind === 'zsg_steamer') {
        syncVesselGeometry(v, tCur, isLiveMode, zurichSec);
      } else if (v.visible) {
        syncVesselGeometry(v, tCur, isLiveMode, zurichSec);
      }
      if (v.visible) {
        spatialGrid.insert(v.id, v.xM, v.yM, v.hullRadiusM, 'vessel', v);
      }
    }

    // Snapshot pre-step world positions for speed-capped Step 3 and honest post-step SUP telemetry
    for (let i = 0; i < vessels.length; i++) {
      prevXM[i] = vessels[i].xM;
      prevYM[i] = vessels[i].yM;
    }

    // 2. Evaluate 2-Tier COLREGs avoidance + static exclusion zones for all non-steamer vessels
    for (let i = 0; i < vessels.length; i++) {
      const a = vessels[i];
      if (!a.visible || a.kind === 'zsg_steamer') continue;

      let desiredSpeedFactor = 1.0;
      let desiredLatM = 0.0;
      let urgentThreat = false;
      let hasThreat = false;
      let holdOffset = false;

      // Query nearby vessels within 96 m via 16 m spatial grid + include ZSG steamer for 260 m lookahead
      const nearby = spatialGrid.queryRadius(a.xM, a.yM, 96.0, 'vessel', queryBuf);
      for (let si = 0; si < vessels.length; si++) {
        const sv = vessels[si];
        if (sv.visible && sv.kind === 'zsg_steamer' && sv !== a) {
          let found = false;
          for (let k = 0; k < nearby.length; k++) {
            if (nearby[k].data === sv) { found = true; break; }
          }
          if (!found && Math.hypot(sv.xM - a.xM, sv.yM - a.yM) <= 260.0) {
            nearby.push({ data: sv });
          }
        }
      }
      if (visitors) for (const q of visitors) if (Math.hypot(q.xM - a.xM, q.yM - a.yM) <= 260.0) nearby.push({ data: q });
      for (let j = 0; j < nearby.length; j++) {
        const b = nearby[j].data;
        if (!b || b === a || !b.visible) continue;
        if (!shouldYield(a, b)) continue;

        const rx = b.xM - a.xM;
        const ry = b.yM - a.yM;
        const curDist = Math.hypot(rx, ry);
        const rvx = b.vxM - a.vxM;
        const rvy = b.vyM - a.vyM;
        const rvSq = rvx * rvx + rvy * rvy;
        const horizon = b.priorityClass <= 1 ? 38.0 : 15.0;
        const tCpa = rvSq > 1e-4 ? clamp(-(rx * rvx + ry * rvy) / rvSq, 0, horizon) : 0;
        let bCpaX = b.xM + b.vxM * tCpa;
        let bCpaY = b.yM + b.vyM * tCpa;
        if (b.kind === 'zsg_steamer' && b.animShip && b.animShip.pts && tCpa > 0.5 && !b.isDocked) {
          const predFrac = clamp(b.frac + (b.speedMps * tCpa) / Math.max(1.0, b.routeLenM), 0, 1);
          const predSample = samplePolylineUV(b.animShip.pts, predFrac, false);
          if (predSample) {
            bCpaX = predSample.xM;
            bCpaY = predSample.yM;
          }
        }
        const aCpaX = a.xM + a.vxM * tCpa;
        const aCpaY = a.yM + a.vyM * tCpa;
        const cpaDist = Math.hypot(bCpaX - aCpaX, bCpaY - aCpaY);

        const margin = b.priorityClass <= 1 ? 22.0 : 14.0;
        const safeClearance = a.hullRadiusM + b.hullRadiusM + margin;

        if (cpaDist < safeClearance || curDist < safeClearance) {
          hasThreat = true;
          const ahead = rx * a.dirX + ry * a.dirY;
          // Corridor-aware Tier 1: if already inside a ZSG ferry's track corridor and moving
          // forward along a.dir exits the corridor, keep moving rather than braking in front of the ferry.
          let exitingFerryCorridor = false;
          if (b.priorityClass <= 1) {
            const bStarX = b.dirY;
            const bStarY = -b.dirX;
            const crossDist = Math.abs(rx * bStarX + ry * bStarY);
            if (crossDist < safeClearance * 0.75) {
              const stepM = Math.max(2.0, a.maxSpeedMps * 1.5);
              const nextAx = a.xM + a.dirX * stepM;
              const nextAy = a.yM + a.dirY * stepM;
              const nextCrossDist = Math.abs((b.xM - nextAx) * bStarX + (b.yM - nextAy) * bStarY);
              if (nextCrossDist > crossDist + 0.5) {
                exitingFerryCorridor = true;
              }
            }
          }
          // Tier 1: Longitudinal CPA speed yielding
          if (!exitingFerryCorridor && ahead > -b.hullRadiusM * 0.8) {
            const closeness = clamp(Math.min(cpaDist, curDist) / safeClearance, 0, 1);
            const yieldFactor = closeness < 0.72 ? 0.0 : (0.15 + 0.55 * ((closeness - 0.72) / 0.28));
            if (yieldFactor < desiredSpeedFactor) desiredSpeedFactor = yieldFactor;
          }

          // Tier 2: CPA-relative, side-committed, water-mask-validated lateral avoidance
          const starX = a.dirY;
          const starY = -a.dirX;
          const cpaStar = (bCpaX - aCpaX) * starX + (bCpaY - aCpaY) * starY;
          const curStar = rx * starX + ry * starY;
          const refStar = Math.abs(cpaStar) > 1.0 ? cpaStar : curStar;
          const awaySign = refStar >= 0 ? -1 : 1;
          // Preserve committed avoidance side to prevent mid-encounter reversal across a curved ferry's bow
          const committedSign = Math.abs(a.latOffsetM) >= 3.0 ? Math.sign(a.latOffsetM) : 0;
          const dirOrder = committedSign !== 0 ? [committedSign, -committedSign] : [awaySign, -awaySign];
          const baseClear = Math.min(cpaDist, curDist);
          const deficit = Math.max(6.0, (safeClearance - baseClear) + 8.0);
          const stepFracs = [1.0, 1.5, 2.0, 0.6, 0.3];

          let chosenOff = a.latOffsetM;
          let bestScore = baseClear;
          for (let di = 0; di < dirOrder.length; di++) {
            const sign = dirOrder[di];
            let dirBestScore = bestScore;
            let dirBestOff = chosenOff;
            for (let fi = 0; fi < stepFracs.length; fi++) {
              const candOff = clamp(a.latOffsetM + sign * deficit * stepFracs[fi], -48.0, 48.0);
              const dOff = candOff - a.latOffsetM;
              const candX = a.xM + starX * dOff;
              const candY = a.yM + starY * dOff;
              if (!isHullInWater(candX, candY, a.dirX, a.dirY, a.hullLengthM, a.hullBeamM, depthMgr)) continue;
              if (!isClearOfExclusions(candX, candY, a.hullRadiusM, a.kind)) continue;
              const candCurDist = Math.hypot(b.xM - candX, b.yM - candY);
              const candCpaDist = Math.hypot(bCpaX - (aCpaX + starX * dOff), bCpaY - (aCpaY + starY * dOff));
              const score = Math.min(candCurDist, candCpaDist);
              if (score > dirBestScore + 0.25) {
                dirBestScore = score;
                dirBestOff = candOff;
              }
            }
            if (dirBestScore > bestScore + 0.25) {
              bestScore = dirBestScore;
              chosenOff = dirBestOff;
              // If already committed to this side and it improves clearance, do not reverse across the ferry's track
              if (committedSign !== 0 && di === 0) break;
            }
          }
          if (bestScore > baseClear + 0.25) {
            desiredLatM = chosenOff;
            urgentThreat = true;
          } else {
            holdOffset = true;
          }
        } else if (cpaDist < safeClearance + 14.0 || curDist < safeClearance + 14.0) {
          holdOffset = true;
        }
      }

      if (!hasThreat && holdOffset) {
        desiredLatM = a.latOffsetM;
      }

      // Moored boats, the pier and the swimmers' water lie still: how far beside its way a boat passes them follows from its place on the way alone,
      // so it goes round them in one bow and is not pushed to and fro at their edge
      const beside = aroundStill(a, desiredLatM, depthMgr);
      if (beside !== null) desiredLatM = beside;

      // Smoothly slew speedFactor and latOffsetM
      const speedSlew = desiredSpeedFactor < a.speedFactor ? 1.8 : 0.9;
      const sfDelta = desiredSpeedFactor - a.speedFactor;
      a.speedFactor += clamp(sfDelta, -speedSlew * dt, speedSlew * dt);
      a.speedFactor = clamp(a.speedFactor, 0.0, 1.0);

      // Lateral slew speed (SUPs strictly limited so total speed <= 1.75 m/s)
      const maxLatRate = a.kind === 'sup'
        ? ((isLiveMode && urgentThreat) ? 1.72 : 1.45)
        : (urgentThreat ? 2.8 : 1.5);
      const latDelta = desiredLatM - a.latOffsetM;
      const prevLat = a.latOffsetM;
      // it swings out and back softly, and in calm water no faster than a boat that steers a little to the side
      const calm = !(urgentThreat || a.latHurry > 0); a.latHurry = urgentThreat ? 2 : Math.max(0, (a.latHurry || 0) - dt);
      const most = calm ? Math.min(maxLatRate, 0.45 * a.maxSpeedMps) : maxLatRate, wantV = clamp(latDelta * 0.7, -most, most), gain = (calm ? 0.5 : 4) * dt;
      a.latV = (a.latV || 0) + clamp(wantV - (a.latV || 0), -gain, gain);
      const nextLat = a.latOffsetM + a.latV * dt;
      const starX = a.dirY;
      const starY = -a.dirX;
      const testX = a.xM + starX * (nextLat - a.latOffsetM);
      const testY = a.yM + starY * (nextLat - a.latOffsetM);
      if (isHullInWater(testX, testY, a.dirX, a.dirY, a.hullLengthM, a.hullBeamM, depthMgr)) {
        a.latOffsetM = nextLat;
      } else a.latV = 0;

      // Compute longitudinal speed (keeping SUP total ground speed <= 1.75 m/s)
      const latSpeedUsed = Math.abs(a.latOffsetM - prevLat) / Math.max(1e-4, dt);
      let lonSpeed = a.maxSpeedMps * a.speedFactor;
      if (a.schedule && a.schedule.mode === 'patrol') lonSpeed *= clamp((Math.min(a.frac - 0.02, 0.98 - a.frac) * a.routeLenM) / 7, 0.12, 1);      // it comes to rest, turns and sets off again
      if (a.kind === 'sup') {
        const maxLon = Math.sqrt(Math.max(0, 1.75 * 1.75 - latSpeedUsed * latSpeedUsed));
        lonSpeed = Math.min(lonSpeed, maxLon);
      }
      a.speedMps = lonSpeed;
      a.speedRatio = a.maxSpeedMps > 0 ? clamp(lonSpeed / a.maxSpeedMps, 0, 1) : 0;

      // Advance along route
      const dFrac = (lonSpeed * dt) / Math.max(1.0, a.routeLenM);
      if (a.schedule && a.schedule.mode === 'patrol') {
        a.frac += a.patrolDir * dFrac;
        if (a.frac >= 0.98) {
          a.frac = 0.98;
          a.patrolDir = -1;
          // Preserve world-space lateral position when starboard flips sign
          a.latOffsetM = -a.latOffsetM; a.latV = -a.latV;
        } else if (a.frac <= 0.02) {
          a.frac = 0.02;
          a.patrolDir = 1;
          a.latOffsetM = -a.latOffsetM; a.latV = -a.latV;
        }
      } else if (a.closed) {
        a.frac = (((a.frac + dFrac) % 1) + 1) % 1;
      } else {
        a.frac = (((a.frac + dFrac) % 1) + 1) % 1;
      }

      syncVesselGeometry(a, tCur, isLiveMode, zurichSec);
      // where the bow points: the way it really goes, and it needs a few seconds to turn round
      const goX = a.dirX * a.speedMps + a.dirY * a.latV, goY = a.dirY * a.speedMps - a.dirX * a.latV, d = Math.atan2(a.bowX * goY - a.bowY * goX, a.bowX * goX + a.bowY * goY), r = clamp(d, -0.7 * dt, 0.7 * dt), c = Math.cos(r), n = Math.sin(r), bx = a.bowX;
      a.bowX = bx * c - a.bowY * n; a.bowY = bx * n + a.bowY * c;
    }

    // 3. Speed-capped post-step separation guard + pairwise clearance telemetry
    for (let i = 0; i < vessels.length; i++) {
      const a = vessels[i];
      if (!a.visible) continue;
      for (let j = i + 1; j < vessels.length; j++) {
        const b = vessels[j];
        if (!b.visible) continue;
        const dx = b.xM - a.xM;
        const dy = b.yM - a.yM;
        let dist = Math.hypot(dx, dy);
        const minHullSum = a.hullRadiusM + b.hullRadiusM;

        // If still closer than minHullSum + 2.5 m, gently push the yielding vessel in 2D within its dt speed budget
        if (dist < minHullSum + 2.5) {
          const yielderIdx = shouldYield(a, b) ? i : j;
          const yielder = vessels[yielderIdx];
          const standOn = yielder === a ? b : a;
          const maxAllowedSpd = yielder.kind === 'sup' ? 1.75 : (yielder.maxSpeedMps + 2.8);
          const alreadyMoved = Math.hypot(yielder.xM - prevXM[yielderIdx], yielder.yM - prevYM[yielderIdx]);
          const maxExtra = Math.max(0, maxAllowedSpd * dt - alreadyMoved);
          const needed = Math.min((minHullSum + 6.0) - dist, maxExtra);
          if (needed > 1e-4) {
            const awayX = yielder.xM - standOn.xM;
            const awayY = yielder.yM - standOn.yM;
            const awayLen = Math.hypot(awayX, awayY);
            const starX = yielder.dirY;
            const starY = -yielder.dirX;
            const ux = awayLen > 1e-4 ? (awayX / awayLen) : starX;
            const uy = awayLen > 1e-4 ? (awayY / awayLen) : starY;
            const pushLat = (ux * starX + uy * starY) * needed;
            const pushLon = (ux * yielder.dirX + uy * yielder.dirY) * needed;

            const origLat = yielder.latOffsetM;
            const origFrac = yielder.frac;
            const candLat2D = clamp(origLat + pushLat, -48.0, 48.0);
            const dFrac = pushLon / Math.max(1.0, yielder.routeLenM);
            let candFrac2D = origFrac;
            if (yielder.schedule && yielder.schedule.mode === 'patrol') {
              candFrac2D = clamp(origFrac + yielder.patrolDir * dFrac, 0.02, 0.98);
            } else {
              candFrac2D = (((origFrac + dFrac) % 1) + 1) % 1;
            }

            let applied = false;
            yielder.latOffsetM = candLat2D;
            yielder.frac = candFrac2D;
            syncVesselGeometry(yielder, tCur, isLiveMode, zurichSec);
            const newDist2D = Math.hypot(b.xM - a.xM, b.yM - a.yM);
            const stepMoved2D = Math.hypot(yielder.xM - prevXM[yielderIdx], yielder.yM - prevYM[yielderIdx]);
            if (
              newDist2D > dist + 1e-4
              && stepMoved2D <= maxAllowedSpd * dt + 1e-4
              && isHullInWater(yielder.xM, yielder.yM, yielder.dirX, yielder.dirY, yielder.hullLengthM, yielder.hullBeamM, depthMgr)
            ) {
              dist = newDist2D;
              applied = true;
            } else {
              // Fallback to lateral-only push
              yielder.frac = origFrac;
              const pushSign = (ux * starX + uy * starY) >= 0 ? 1 : -1;
              const candLat1D = clamp(origLat + pushSign * needed, -48.0, 48.0);
              yielder.latOffsetM = candLat1D;
              syncVesselGeometry(yielder, tCur, isLiveMode, zurichSec);
              const newDist1D = Math.hypot(b.xM - a.xM, b.yM - a.yM);
              const stepMoved1D = Math.hypot(yielder.xM - prevXM[yielderIdx], yielder.yM - prevYM[yielderIdx]);
              if (
                newDist1D > dist + 1e-4
                && stepMoved1D <= maxAllowedSpd * dt + 1e-4
                && isHullInWater(yielder.xM, yielder.yM, yielder.dirX, yielder.dirY, yielder.hullLengthM, yielder.hullBeamM, depthMgr)
              ) {
                dist = newDist1D;
                applied = true;
              }
            }
            if (!applied) {
              yielder.latOffsetM = origLat;
              yielder.frac = origFrac;
              syncVesselGeometry(yielder, tCur, isLiveMode, zurichSec);
            }
          }
        }

        if (recordTelemetry) {
          const clearance = dist - minHullSum;
          if (clearance < minPairwiseClearanceM) {
            minPairwiseClearanceM = clearance;
          }
          if (clearance <= 0) {
            collisionCount++;
          }
        }
      }
    }

    // Whoever is still too near a boat of another scene is moved away from it, no faster than it can sail or paddle
    if (visitors) for (let i = 0; i < vessels.length; i++) {
      const y = vessels[i];
      if (!y.visible || y.kind === 'zsg_steamer') continue;
      for (const q of visitors) {
        const dx = y.xM - q.xM, dy = y.yM - q.yM, dist = Math.hypot(dx, dy) || 1, want = y.hullRadiusM + q.hullRadiusM + 7;
        if (dist >= want) continue;
        const by = Math.min(want - dist, (y.kind === 'sup' ? 1.2 : 2.4) * dt), lat = y.latOffsetM, frac = y.frac, side = (dx * y.dirY - dy * y.dirX) / dist, on = (dx * y.dirX + dy * y.dirY) / dist;
        const f = frac + ((y.schedule && y.schedule.mode === 'patrol' ? y.patrolDir : 1) * on * by) / Math.max(1, y.routeLenM);
        y.latOffsetM = clamp(lat + side * by, -48, 48); y.frac = y.closed ? ((f % 1) + 1) % 1 : clamp(f, 0.02, 0.98);
        syncVesselGeometry(y, tCur, isLiveMode, zurichSec);
        if (!isHullInWater(y.xM, y.yM, y.dirX, y.dirY, y.hullLengthM, y.hullBeamM, depthMgr)) { y.latOffsetM = lat; y.frac = frac; syncVesselGeometry(y, tCur, isLiveMode, zurichSec); }
      }
    }

    // 4. Honest post-step SUP ground-speed telemetry (matches independent finite-difference)
    if (recordTelemetry) {
      for (let i = 0; i < vessels.length; i++) {
        const v = vessels[i];
        if (!v.visible || v.kind !== 'sup') continue;
        const groundSpd = Math.hypot(v.xM - prevXM[i], v.yM - prevYM[i]) / Math.max(1e-4, dt);
        if (groundSpd > maxSupSpeedMps) maxSupSpeedMps = groundSpd;
      }
    }
  }

  buildVesselList(specs);

  function advanceLeisureToTime(tOffset, isLiveMode, zurichSec) {
    if (!(tOffset > 0)) return;
    for (let i = 0; i < vessels.length; i++) {
      const v = vessels[i];
      if (!v.visible || v.kind === 'zsg_steamer') continue;
      const distM = v.maxSpeedMps * tOffset;
      const dFrac = distM / Math.max(1.0, v.routeLenM);
      if (v.schedule && v.schedule.mode === 'patrol') {
        const span = 0.96;
        const raw = (v.frac - 0.02) + v.patrolDir * dFrac;
        const cycle = ((raw % (2 * span)) + (2 * span)) % (2 * span);
        if (cycle <= span) {
          v.frac = 0.02 + cycle;
          v.patrolDir = 1;
        } else {
          v.frac = 0.98 - (cycle - span);
          v.patrolDir = -1;
        }
      } else {
        v.frac = (((v.frac + dFrac) % 1) + 1) % 1;
      }
      syncVesselGeometry(v, tOffset, isLiveMode, zurichSec); v.bowX = v.dirX; v.bowY = v.dirY;
    }
  }

  function updateToTime(tSec, mode = 'day', depthMgr = null, clockSnapshot = null, activeSpecs = specs, weatherSnapshot = null) {
    // Rebuild if SpecRegistry vessels list changed (e.g. hot-injection)
    const specList = (activeSpecs && typeof activeSpecs.getVessels === 'function')
      ? activeSpecs.getVessels()
      : null;
    const nextKey = specList ? specList.map((s) => s.id).join('|') : 'default';
    if (nextKey !== specVersionKey) {
      specVersionKey = nextKey;
      buildVesselList(activeSpecs);
      lastTNorm = null;
    }

    const normMode = (mode === 'night' || mode === 'sunset') ? mode : 'day';
    const tNorm = normalizeTimeSec(tSec);
    const isLiveMode = !!(clockSnapshot && clockSnapshot.clockMode !== 'deterministic');
    const zurichSec = isLiveMode ? normalizeDaySec(clockSnapshot.zurichSecOfDay) : null;
    const profile = computeLakeLeisureProfile(clockSnapshot, weatherSnapshot, normMode);
    if (isLiveMode) plan = planOf({ year: clockSnapshot.year, month: clockSnapshot.month, dayOfMonth: clockSnapshot.dayOfMonth, season: profile.season });
    const profileKey = `${profile.level}|${profile.season}|${profile.sailboats}|${profile.sups}|${profile.skiff ? 1 : 0}|${profile.motorboat ? 1 : 0}`;
    const jumpNonce = isLiveMode ? (clockSnapshot.jumpNonce ?? 0) : null;
    const isRewinding = !!(isLiveMode && clockSnapshot.isRewinding);
    const isPaused = !!(isLiveMode && (clockSnapshot.isPaused || clockSnapshot.speedMultiplier === 0));

    const isTimelapse = !!(isLiveMode && clockSnapshot.isTimelapse);
    const tlMotionRate = (isTimelapse && typeof clockSnapshot.timelapseMotionRate === 'number' && Number.isFinite(clockSnapshot.timelapseMotionRate))
      ? Math.max(1, Math.min(16, clockSnapshot.timelapseMotionRate))
      : 1;

    const profileChanged = profileKey !== lastProfileKey;
    const liveModeChanged = isLiveMode !== lastLiveMode;
    const jumpChanged = isLiveMode && jumpNonce !== lastJumpNonce;
    const zurichDelta = (isLiveMode && lastZurichSec !== null) ? (zurichSec - lastZurichSec) : -1;

    if (
      lastTNorm !== null
      && normMode === lastMode
      && !profileChanged
      && !liveModeChanged
      && !jumpChanged
      && Math.abs(tNorm - lastTNorm) < 1e-6
      && (!isLiveMode || Math.abs(zurichDelta) < 1e-6)
    ) {
      return;
    }

    const delta = (lastTNorm !== null && normMode === lastMode) ? (tNorm - lastTNorm) : -1;

    if (isLiveMode) {
      const isSmoothTimelapse = (
        isTimelapse
        && lastTNorm !== null
        && !profileChanged
        && !liveModeChanged
        && !jumpChanged
        && !isPaused
        && !isRewinding
      );

      const isContinuousRewind = (
        !isSmoothTimelapse
        && lastTNorm !== null
        && normMode === lastMode
        && !profileChanged
        && !liveModeChanged
        && !jumpChanged
        && (isRewinding || zurichDelta < 0)
        && zurichDelta < 0
        && zurichDelta >= -5.0
      );

      const needsResync = (
        !isSmoothTimelapse
        && !isContinuousRewind
        && (
          lastTNorm === null
          || normMode !== lastMode
          || profileChanged
          || liveModeChanged
          || jumpChanged
          || zurichDelta < 0
          || zurichDelta > 5.0
        )
      );

      if (isSmoothTimelapse) {
        // Smooth timelapse forward stepping: advance leisure craft at bounded visual motionRate
        // without triggering 70-step warmup resets, while keeping ZSG steamers synced to zurichSec.
        const rawDt = delta > 0 ? delta : (0.016 * tlMotionRate);
        const stepTotal = Math.min(0.45, Math.max(0.016, rawDt));
        const maxSubsteps = 6;
        const nSteps = Math.max(1, Math.min(maxSubsteps, Math.ceil(stepTotal / 0.08)));
        const subDt = stepTotal / nSteps;
        const startT = lastTNorm != null ? lastTNorm : tNorm;
        for (let k = 1; k <= nSteps; k++) {
          const curT = normalizeTimeSec(startT + subDt * k);
          stepSim(subDt, curT, normMode, depthMgr, profile, true, zurichSec);
        }
      } else if (needsResync) {
        // Full analytical re-sync to zurichSecOfDay with COLREGs settle window (cold-start / jump / midnight wrap)
        const warmSec = 14.0;
        const settleSec = 10.0;
        const startZ = normalizeDaySec(zurichSec - warmSec);
        const startT = normalizeTimeSec(startZ);
        resetState(normMode, profile, true, startZ);
        advanceLeisureToTime(startT, true, startZ);
        const warmDt = 0.2;
        let elapsed = 0;
        let metricsReset = false;
        while (elapsed + warmDt <= warmSec) {
          elapsed += warmDt;
          if (!metricsReset && elapsed >= settleSec) {
            minPairwiseClearanceM = Infinity;
            collisionCount = 0;
            maxSupSpeedMps = 0;
            metricsReset = true;
          }
          const stepZ = normalizeDaySec(startZ + elapsed);
          stepSim(warmDt, normalizeTimeSec(stepZ), normMode, depthMgr, profile, true, stepZ);
        }
        const rem = warmSec - elapsed;
        if (rem > 1e-5) {
          stepSim(rem, normalizeTimeSec(zurichSec), normMode, depthMgr, profile, true, zurichSec);
        }
      } else if (isContinuousRewind) {
        // Lightweight continuous rewind with honest cumulative telemetry & adaptive encounter escalation
        for (let i = 0; i < vessels.length; i++) {
          savedLatOffset[i] = vessels[i].latOffsetM;
          savedSpeedFactor[i] = vessels[i].speedFactor;
        }
        const warmSec = 1.6;
        const warmDt = 0.4;
        const startZ = normalizeDaySec(zurichSec - warmSec);
        const startT = normalizeTimeSec(startZ);
        resetState(normMode, profile, true, startZ, false);
        advanceLeisureToTime(startT, true, startZ);
        for (let i = 0; i < vessels.length; i++) {
          const v = vessels[i];
          if (!v.visible || v.kind === 'zsg_steamer') continue;
          const prevLat = savedLatOffset[i];
          if (Math.abs(prevLat) > 1e-3) {
            const starX = v.dirY;
            const starY = -v.dirX;
            const candX = v.xM + starX * prevLat;
            const candY = v.yM + starY * prevLat;
            if (isHullInWater(candX, candY, v.dirX, v.dirY, v.hullLengthM, v.hullBeamM, depthMgr)) {
              v.latOffsetM = prevLat;
              syncVesselGeometry(v, startT, true, startZ);
            }
          }
          v.speedFactor = savedSpeedFactor[i];
        }
        const fastSteps = 4;
        for (let k = 1; k <= fastSteps; k++) {
          const isFinalFast = k === fastSteps;
          const stepZ = isFinalFast ? zurichSec : normalizeDaySec(startZ + k * warmDt);
          stepSim(warmDt, normalizeTimeSec(stepZ), normMode, depthMgr, profile, true, stepZ, false);
        }

        // Check post-fast-settle clearance and active ferry-encounter threat
        let frameMinClear = Infinity;
        let hasFerryThreat = false;
        for (let i = 0; i < vessels.length; i++) {
          const a = vessels[i];
          if (!a.visible) continue;
          for (let j = i + 1; j < vessels.length; j++) {
            const b = vessels[j];
            if (!b.visible) continue;
            const dx = b.xM - a.xM;
            const dy = b.yM - a.yM;
            const d = Math.hypot(dx, dy);
            const clear = d - (a.hullRadiusM + b.hullRadiusM);
            if (clear < frameMinClear) frameMinClear = clear;
            if (
              d <= 75.0
              && ((a.kind === 'zsg_steamer' && b.kind !== 'zsg_steamer')
                || (b.kind === 'zsg_steamer' && a.kind !== 'zsg_steamer'))
            ) {
              const ferry = a.kind === 'zsg_steamer' ? a : b;
              const craft = ferry === a ? b : a;
              const fStarX = ferry.dirY;
              const fStarY = -ferry.dirX;
              const crossTrack = Math.abs((craft.xM - ferry.xM) * fStarX + (craft.yM - ferry.yM) * fStarY);
              if (clear < 18.0 || crossTrack < ferry.hullRadiusM + craft.hullRadiusM + 14.0) {
                hasFerryThreat = true;
              }
            }
          }
        }

        if (frameMinClear < 10.0 || hasFerryThreat) {
          // Escalate to fresh full 16 s COLREGs settle from zero lateral offset; preserve cumulative telemetry
          const fullWarm = 16.0;
          const fullDt = 0.4;
          const fullStartZ = normalizeDaySec(zurichSec - fullWarm);
          const fullStartT = normalizeTimeSec(fullStartZ);
          resetState(normMode, profile, true, fullStartZ, false);
          advanceLeisureToTime(fullStartT, true, fullStartZ);
          const fullSteps = Math.round(fullWarm / fullDt);
          for (let k = 1; k <= fullSteps; k++) {
            const isFinal = k === fullSteps;
            const stepZ = isFinal ? zurichSec : normalizeDaySec(fullStartZ + k * fullDt);
            stepSim(fullDt, normalizeTimeSec(stepZ), normMode, depthMgr, profile, true, stepZ, isFinal);
          }
        } else {
          // Fast settle was already safe: record final frame's honest telemetry into cumulative counters
          if (frameMinClear < minPairwiseClearanceM) {
            minPairwiseClearanceM = frameMinClear;
          }
          for (let i = 0; i < vessels.length; i++) {
            const a = vessels[i];
            if (!a.visible) continue;
            for (let j = i + 1; j < vessels.length; j++) {
              const b = vessels[j];
              if (!b.visible) continue;
              const clear = Math.hypot(b.xM - a.xM, b.yM - a.yM) - (a.hullRadiusM + b.hullRadiusM);
              if (clear <= 0) collisionCount++;
            }
            if (a.kind === 'sup') {
              const groundSpd = Math.hypot(a.xM - prevXM[i], a.yM - prevYM[i]) / Math.max(1e-4, warmDt);
              if (groundSpd > maxSupSpeedMps) maxSupSpeedMps = groundSpd;
            }
          }
        }
      } else if (!isPaused && !isRewinding) {
        // Smooth forward stepping in live / fast-forward mode
        const stepTotal = zurichDelta > 1e-6 ? zurichDelta : Math.min(Math.max(0, delta), 0.10);
        const subDt = FIXED_DT;
        const startZ = lastZurichSec != null ? lastZurichSec : zurichSec;
        const startT = lastTNorm != null ? lastTNorm : tNorm;
        let walked = 0;
        while (walked + subDt < stepTotal) {
          walked += subDt;
          const fracP = stepTotal > 1e-6 ? (walked / stepTotal) : 1;
          const curZ = normalizeDaySec(startZ + zurichDelta * fracP);
          stepSim(subDt, normalizeTimeSec(startT + walked), normMode, depthMgr, profile, true, curZ);
        }
        const rem = stepTotal - walked;
        if (rem > 1e-5) {
          stepSim(rem, tNorm, normMode, depthMgr, profile, true, zurichSec);
        }
      }
    } else if (lastTNorm === null || normMode !== lastMode || profileChanged || liveModeChanged || delta < 0 || delta > 1.0) {
      // Deterministic (?t=) cold-start, mode switch, or time jump: exact v14 fixed-step replay
      lastMode = normMode;
      resetState(normMode, profile, false, null);
      const tStart = tNorm > 30.0 ? (tNorm - 30.0) : 0;
      if (tStart > 0) {
        advanceLeisureToTime(tStart, false, null);
      }
      const warmDt = tStart > 0 ? 0.2 : FIXED_DT;
      let cur = tStart;
      while (cur + warmDt <= tNorm) {
        cur += warmDt;
        stepSim(warmDt, cur, normMode, depthMgr, profile, false, null);
      }
      const rem = tNorm - cur;
      if (rem > 1e-5) {
        stepSim(rem, tNorm, normMode, depthMgr, profile, false, null);
      }
    } else if (delta > 0) {
      let cur = lastTNorm;
      let rem = delta;
      while (rem > FIXED_DT) {
        cur += FIXED_DT;
        stepSim(FIXED_DT, cur, normMode, depthMgr, profile, false, null);
        rem -= FIXED_DT;
      }
      if (rem > 1e-5) {
        stepSim(rem, tNorm, normMode, depthMgr, profile, false, null);
      }
    }

    lastTNorm = tNorm;
    lastMode = normMode;
    lastJumpNonce = jumpNonce;
    lastProfileKey = profileKey;
    lastLiveMode = isLiveMode;
    lastZurichSec = zurichSec;

    for (let i = 0; i < vessels.length; i++) {
      if (vessels[i].visible) {
        updateRenderPts(vessels[i]);
      }
    }
  }

  function getVessels() {
    const active = [];
    for (let i = 0; i < vessels.length; i++) {
      if (vessels[i].visible) active.push(vessels[i]);
    }
    return active;
  }

  function getPierDockState(pierId = 'bendlikon') {
    let approachingMatch = null;
    for (let i = 0; i < vessels.length; i++) {
      const v = vessels[i];
      if (!v.visible || v.kind !== 'zsg_steamer') continue;
      if (v.pierId && v.pierId !== pierId) continue;
      if (v.isDocked) {
        return {
          docked: true,
          dwellProg: v.dwellProg || 0,
          vesselId: v.id,
          approaching: false,
        };
      }
      if (v.approaching && !approachingMatch) {
        approachingMatch = v;
      }
    }
    if (approachingMatch) {
      return {
        docked: false,
        dwellProg: 0,
        vesselId: approachingMatch.id,
        approaching: true,
      };
    }
    return { docked: false, dwellProg: 0, vesselId: null, approaching: false };
  }

  function getTelemetry() {
    let activeVessels = 0;
    let activeFerries = 0;
    let activePaddleSteamers = 0;
    let activeSailboats = 0;
    let activeSups = 0;
    for (let i = 0; i < vessels.length; i++) {
      const v = vessels[i];
      if (!v.visible) continue;
      activeVessels++;
      if (v.kind === 'zsg_steamer') {
        activeFerries++;
        if (v.isPaddleSteamer) activePaddleSteamers++;
      } else if (v.kind === 'sailboat') {
        activeSailboats++;
      } else if (v.kind === 'sup') {
        activeSups++;
      }
    }
    return {
      activeVessels,
      minPairwiseClearanceM: Number((Number.isFinite(minPairwiseClearanceM) ? minPairwiseClearanceM : 999).toFixed(2)),
      collisionCount,
      maritimeClearanceViolations: collisionCount,
      maxSupSpeedMps: Number(maxSupSpeedMps.toFixed(3)),
      activeFerries,
      activePaddleSteamers,
      activeSailboats,
      activeSups,
    };
  }

  return {
    updateToTime,
    getVessels,
    getPierDockState,
    getTelemetry,
    setGuests,
    /** The ships of the timetable wait at the pier in this time of the day ([from, to] in seconds), because the lake is not free. */
    getGuests: () => (guests.size && lastZurichSec !== null ? allGuests(lastZurichSec) : []),
  };
}
