/**
 * Kilchberg v15.0 Multi-Modal Citizen Execution Engine (Zero-Cost Idle Active-Set).
 *
 * Executes any N Kilchberg citizens (0, 20, 500, 1,000, 2,000+) deterministically
 * across walk, bike, car, ZVV bus (161/162/163/165), SBB rail (S8/S24), Swiss Post
 * rounds, and outdoor sports/recreation.
 *
 * Key architectural invariants:
 *   - Zero unseeded randomness anywhere (100% deterministic).
 *   - 4 pre-indexed schedule profiles (weekday, wednesday, saturday, sunday),
 *     each with a 1,440-element minute-bucket transition table.
 *   - Compact dense activeOutdoor[] + Int32Array activePos[] + incremental
 *     indoorCount / offmapCount counters so indoor + offmap + activeOutdoor === total
 *     ALWAYS holds without scanning all N citizens on steady-state frames.
 *   - Steady-state update() is O(active_outdoor) + O(minute_transitions).
 *   - Instant O(N log S) analytical seek on jumpNonce / profile / rewind / large jump.
 *   - Lazy route caching via router.findRoute ONLY for active outdoor citizens.
 *   - SpatialGrid2D O(1) vehicle-overlap escape guaranteeing pedVehicleOverlapCount === 0.
 *   - Viewport frustum culling before depth evaluation and drawable creation.
 */

import { createMultimodalRouter, evalRouteAtFrac } from './router.js?v=19.0';
import { uvToMeters, metersToUv } from './spatial.js?v=19.0';

const STATE_INDOOR = 0;
const STATE_OFFMAP = 1;
const STATE_OUTDOOR = 2;

const PROFILE_DEFS = [
  { key: 'weekday', dayOfWeek: 1, useWeekend: false },
  { key: 'wednesday', dayOfWeek: 3, useWeekend: false },
  { key: 'saturday', dayOfWeek: 6, useWeekend: true },
  { key: 'sunday', dayOfWeek: 0, useWeekend: true },
];

// School-run leg windows (minutes of day); `end` anchors the arrival time, `start` the departure.
const SCHOOL_LEG_WINDOWS = [
  { anchor: 'end', lo: 465, hi: 490 },   // arrive 07:45–08:10
  { anchor: 'start', lo: 710, hi: 730 }, // home for lunch 11:50–12:10
  { anchor: 'end', lo: 800, hi: 820 },   // back 13:20–13:40
  { anchor: 'start', lo: 930, hi: 970 }, // out 15:30–16:10
];
const WED_AFTERNOON_POIS = ['poi_morfanlage', 'poi_navillepark', 'poi_sulzergut', 'poi_bendlikon_pier'];

const UMBRELLA_PALETTE = [
  '#1e293b', '#dc2626', '#0284c7', '#059669', '#d97706', '#7c3aed', '#334155', '#be123c',
];

const SCARF_PALETTE = [
  '#dc2626', '#f59e0b', '#e2e8f0', '#0284c7', '#10b981', '#be185d', '#f97316', '#6366f1',
];

const ROUND_TRIP_ACTIVITIES = new Set([
  'dog_walk', 'promenade_walk', 'errand_walk', 'evening_walk', 'park',
]);

const ACTIVITY_LABELS = {
  home: 'At Home',
  commute_rail: 'Rail Commute (Bahnhof Kilchberg)',
  commute_bus: 'ZVV Bus Commute',
  commute_car: 'Driving Commute',
  commute_local: 'Local Commute',
  commute_school: 'Walking to School',
  work: 'Working',
  school: 'At School',
  shop_coop: 'Shopping at Coop Kilchberg',
  errand_village: 'Village Errand',
  errand_walk: 'Village Walk',
  errand_drive: 'Driving Errand',
  evening_walk: 'Evening Stroll',
  evening_drive: 'Evening Drive',
  promenade_walk: 'Lakeside Promenade Walk',
  dog_walk: 'Walking the Dog',
  postal_round: 'Swiss Post Delivery Round',
  sports: 'Sports & Recreation',
  seebad: 'Seebad Kilchberg',
  park: 'Park Visit',
  bakery: 'Village Bakery',
  cafe: 'Village Café',
  dining: 'Village Dining',
};

// Reusable scratch buffers for zero steady-state allocations
const _vehQueryBuf = [];
const _tmpM = { xM: 0, yM: 0 };
const _tmpM2 = { xM: 0, yM: 0 };
const _tmpUv = { u: 0, v: 0 };
const _tmpPoseM = { xM: 0, yM: 0, txM: 1, tyM: 0 };

function computeMeterPose(u, v, headingRad, out = _tmpPoseM) {
  const p0 = uvToMeters(u, v, _tmpM);
  const rad = Number.isFinite(headingRad) ? headingRad : 0;
  const p1 = uvToMeters(u + Math.cos(rad) * 1e-4, v + Math.sin(rad) * 1e-4, _tmpM2);
  const dx = p1.xM - p0.xM;
  const dy = p1.yM - p0.yM;
  const len = Math.hypot(dx, dy);
  out.xM = p0.xM;
  out.yM = p0.yM;
  if (Number.isFinite(len) && len >= 1e-9) {
    out.txM = dx / len;
    out.tyM = dy / len;
  } else {
    out.txM = 1;
    out.tyM = 0;
  }
  return out;
}

const HOCHWEID_PITCH = {
  cx: 0.31344,
  cy: 0.22808,
  hlx: 0.01366,
  hly: -0.00941,
  hwx: 0.00507,
  hwy: 0.00951,
};

function applyBikeShoulderOffset(u, v, pose, out = _tmpUv) {
  // Offset citizen bikes +1.85 m onto Swiss right-hand bike-lane shoulder (starboard normal: tyM, -txM)
  const shoulderM = 1.85;
  metersToUv(pose.xM + pose.tyM * shoulderM, pose.yM - pose.txM * shoulderM, out);
  out.u = clamp(out.u, 0.002, 0.998);
  out.v = clamp(out.v, 0.002, 0.998);
  return out;
}

function placePitchSidelineSpectator(st, h, minOfDay) {
  // Distribute spectators cleanly along the touchlines (|lv| = 1.14..1.24, outside the playing pitch)
  const side = (h & 1) ? 1 : -1;
  const alongBase = (((h >>> 3) % 1000) / 1000) * 1.40 - 0.70;
  const sway = Math.sin(minOfDay * 0.25 + (h % 97)) * 0.025;
  const lu = alongBase + sway;
  const lv = side * (1.14 + ((h >>> 13) % 10) * 0.012);
  st.u = clamp(HOCHWEID_PITCH.cx + HOCHWEID_PITCH.hlx * lu + HOCHWEID_PITCH.hwx * lv, 0.002, 0.998);
  st.v = clamp(HOCHWEID_PITCH.cy + HOCHWEID_PITCH.hly * lu + HOCHWEID_PITCH.hwy * lv, 0.002, 0.998);
  // Face inward toward the pitch
  st.tx = -HOCHWEID_PITCH.hwx * side;
  st.ty = -HOCHWEID_PITCH.hwy * side;
  const mag = Math.hypot(st.tx, st.ty) || 1;
  st.tx /= mag;
  st.ty /= mag;
  st.headingRad = Math.atan2(st.ty, st.tx);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function hashString(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getProfileKeyForDay(dayOfWeek) {
  if (dayOfWeek === 0) return 'sunday';
  if (dayOfWeek === 6) return 'saturday';
  if (dayOfWeek === 3) return 'wednesday';
  return 'weekday';
}

export function formatCitizenActivity(activity) {
  if (!activity) return 'Walking';
  return ACTIVITY_LABELS[activity] || String(activity).replace(/_/g, ' ');
}

function isSeebadTarget(slot, effectivePoi) {
  const act = slot && slot.activity ? String(slot.activity).toLowerCase() : '';
  const poi = effectivePoi ? String(effectivePoi).toLowerCase() : '';
  return act === 'seebad' || poi === 'poi_seebad' || poi.includes('seebad');
}

/**
 * Classify a single routine slot for a given dayOfWeek (0=Sun..6=Sat).
 * If `slot.days` excludes `dayOfWeek` and `slot.fallbackPoi` exists, the slot
 * redirects to `slot.fallbackPoi` and is treated as OUTDOOR (not indoor).
 */
export function classifySlotForDay(slot, dayOfWeek) {
  if (!slot) {
    return {
      baseClass: STATE_INDOOR,
      effectivePoi: null,
      usedFallback: false,
      isSeebad: false,
    };
  }
  const hasDays = Array.isArray(slot.days) && slot.days.length > 0;
  const dayExcluded = hasDays && !slot.days.includes(dayOfWeek);

  if (dayExcluded) {
    if (slot.fallbackPoi) {
      return {
        baseClass: STATE_OUTDOOR,
        effectivePoi: slot.fallbackPoi,
        usedFallback: true,
        isSeebad: isSeebadTarget(slot, slot.fallbackPoi),
      };
    }
    return {
      baseClass: STATE_INDOOR,
      effectivePoi: slot.targetPoi || null,
      usedFallback: false,
      isSeebad: false,
    };
  }

  if (slot.offmap === true) {
    return {
      baseClass: STATE_OFFMAP,
      effectivePoi: slot.targetPoi || null,
      usedFallback: false,
      isSeebad: false,
    };
  }

  if (slot.indoor === true) {
    return {
      baseClass: STATE_INDOOR,
      effectivePoi: slot.targetPoi || null,
      usedFallback: false,
      isSeebad: false,
    };
  }

  const effPoi = slot.targetPoi || null;
  return {
    baseClass: STATE_OUTDOOR,
    effectivePoi: effPoi,
    usedFallback: false,
    isSeebad: isSeebadTarget(slot, effPoi),
  };
}

function binarySearchSlot(routine, minOfDay) {
  const len = routine.length;
  if (len === 0) return -1;
  let lo = 0;
  let hi = len - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const s = routine[mid];
    if (minOfDay < s.startMin) {
      hi = mid - 1;
    } else if (minOfDay >= s.endMin) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return clamp(lo, 0, len - 1);
}

function resolveCarColorIdx(carColor, idHash) {
  if (typeof carColor === 'string' && carColor.length > 0) {
    return hashString(carColor) % 12;
  }
  return idHash % 12;
}

function isBusTransport(tr) {
  return tr === 'bus_161' || tr === 'bus_162' || tr === 'bus_163' || tr === 'bus_165';
}

function isRailTransport(tr) {
  return tr === 'sbb_s8' || tr === 'sbb_s24';
}

function isPostalTransport(tr) {
  return tr === 'post_scooter' || tr === 'post_van';
}

function isSeebadWeatherSuppressed(weather) {
  if (!weather) return false;
  if (weather.source === 'deterministic' && weather.condition === 'sunny' && weather.season !== 'winter') {
    return false;
  }
  return weather.season === 'winter' || weather.condition === 'rain' || weather.condition === 'snow';
}

function applySidewalkOffsetIfRoad(st, pos, h, depthMgr = null) {
  if (!pos || !pos.roadFlag) return;
  const hr = pos.headingRad || 0;
  const p0 = uvToMeters(st.u, st.v, _tmpM);
  const p1 = uvToMeters(st.u + Math.cos(hr) * 1e-4, st.v + Math.sin(hr) * 1e-4, _tmpM2);
  const dtx = p1.xM - p0.xM;
  const dty = p1.yM - p0.yM;
  const tLen = Math.hypot(dtx, dty);
  if (!(tLen > 1e-9)) return;
  // Right-hand side of travel in LV95 (xM=East, yM=North): (+dty, -dtx) / tLen
  // pos.roadFlag === +1 (forward lane) -> right-hand outer sidewalk
  // pos.roadFlag === -1 (reverse sidewalk) -> left-hand outer sidewalk (same curb, never oncoming lane)
  const rx = dty / tLen;
  const ry = -dtx / tLen;
  const side = clamp(pos.roadFlag, -1, 1);
  const jitter = (((h & 7) / 7) - 0.5) * 0.45;
  const offsetM = (2.7 + jitter) * side;
  const origU = st.u;
  const origV = st.v;
  const uv = metersToUv(p0.xM + rx * offsetM, p0.yM + ry * offsetM, _tmpUv);
  let nextU = clamp(uv.u, 0.002, 0.998);
  let nextV = clamp(uv.v, 0.002, 0.998);
  if (depthMgr && typeof depthMgr.isOccUV === 'function') {
    const elevatedCorridor = typeof depthMgr.isElevatedWalkCorridorUV === 'function'
      && depthMgr.isElevatedWalkCorridorUV(nextU, nextV);
    if (!elevatedCorridor && depthMgr.isOccUV(nextU, nextV) && !depthMgr.isOccUV(origU, origV)) {
      // Narrow village street with house wall right at 2.7m: step tighter to curb or opposite sidewalk
      const tightM = 1.35 * side;
      const uvTight = metersToUv(p0.xM + rx * tightM, p0.yM + ry * tightM, _tmpUv);
      const tu = clamp(uvTight.u, 0.002, 0.998);
      const tv = clamp(uvTight.v, 0.002, 0.998);
      if (!depthMgr.isOccUV(tu, tv)) {
        nextU = tu;
        nextV = tv;
      } else {
        const oppM = -2.35 * side;
        const uvOpp = metersToUv(p0.xM + rx * oppM, p0.yM + ry * oppM, _tmpUv);
        const ou = clamp(uvOpp.u, 0.002, 0.998);
        const ov = clamp(uvOpp.v, 0.002, 0.998);
        if (!depthMgr.isOccUV(ou, ov)) {
          nextU = ou;
          nextV = ov;
        }
      }
    }
  }
  st.u = nextU;
  st.v = nextV;
  // Keep d16 synchronized with the shifted sidewalk screen-Y (up-screen = further from camera = larger d16)
  if (st.d16 && st.d16 > 100 && st.d16 < 65000) {
    const dv = st.v - origV;
    st.d16 = clamp(Math.round(st.d16 - dv * 12373 * 5.89), 1, 65534);
  }
}

function findOverlappingVehicle(
  u,
  v,
  spatialGrid,
  vehiclePositions,
  padFwd = 0.35,
  padLat = 1.35,
  extraVehicles = null,
  extraCount = 0,
) {
  const useGrid = !!(spatialGrid && typeof spatialGrid.queryRadius === 'function' && spatialGrid.getCount() > 0);
  const hasFallback = !useGrid && Array.isArray(vehiclePositions) && vehiclePositions.length > 0;
  const hasExtra = !!(extraVehicles && extraCount > 0);
  if (!useGrid && !hasFallback && !hasExtra) {
    return null;
  }
  const pm = uvToMeters(u, v, _tmpM);
  let best = null;
  let bestPen = -1;

  if (useGrid || hasFallback) {
    const hits = useGrid ? spatialGrid.queryRadius(pm.xM, pm.yM, 16.0, 'veh', _vehQueryBuf) : null;
    const count = useGrid ? hits.length : vehiclePositions.length;
    for (let i = 0; i < count; i++) {
      const veh = useGrid ? hits[i].data : vehiclePositions[i];
      if (!veh || veh.isMotorway) continue;
      const halfLen = 0.5 * (veh.lengthM || 4.5);
      const isCitCar = !!(veh.kind === 'citizen_car' || (veh.id && String(veh.id).startsWith('cit_car:')));
      const isFeeder = !!(veh.roadKind === 'feeder' || (veh.id && String(veh.id).startsWith('feeder:')));
      const spd = veh.v > 0.5 ? veh.v : (isCitCar ? 9.5 : 0);
      const effPadFwd = isFeeder ? Math.max(padFwd, 0.85) : padFwd;
      const effPadLat = isFeeder ? Math.max(padLat, 1.55) : padLat;
      const effRear = effPadFwd + (isCitCar ? 5.55 : 0);
      const dynFwd = effPadFwd + Math.min(6.0, spd * 0.55);
      const dx = pm.xM - veh.xM;
      const dy = pm.yM - veh.yM;
      const maxR = halfLen + Math.max(dynFwd, effRear) + 2.5;
      if (dx * dx + dy * dy > maxR * maxR) continue;
      const fwd = dx * veh.txM + dy * veh.tyM;
      const signedLat = -dx * veh.tyM + dy * veh.txM;
      const lat = Math.abs(signedLat);
      if (fwd > -(halfLen + effRear) && fwd < (halfLen + dynFwd) && lat < effPadLat) {
        const pen = (effPadLat - lat) + (halfLen + (fwd >= 0 ? dynFwd : effRear) - Math.abs(fwd));
        if (pen > bestPen) {
          bestPen = pen;
          best = { veh, xM: pm.xM, yM: pm.yM, fwd, signedLat, lat, halfLen, effPadLat, rearPad: isCitCar ? 5.55 : 0 };
        }
      }
    }
  }

  if (hasExtra) {
    for (let i = 0; i < extraCount; i++) {
      const veh = extraVehicles[i];
      if (!veh || veh.isMotorway) continue;
      const halfLen = 0.5 * (veh.lengthM || 4.5);
      const spd = veh.v > 0.5 ? veh.v : 0;
      const rearPad = veh.rearPad || 0;
      const effRear = padFwd + rearPad;
      const dynFwd = padFwd + Math.min(6.0, spd * 0.55);
      const dx = pm.xM - veh.xM;
      const dy = pm.yM - veh.yM;
      const maxR = halfLen + Math.max(dynFwd, effRear) + 2.5;
      if (dx * dx + dy * dy > maxR * maxR) continue;
      const fwd = dx * veh.txM + dy * veh.tyM;
      const signedLat = -dx * veh.tyM + dy * veh.txM;
      const lat = Math.abs(signedLat);
      if (fwd > -(halfLen + effRear) && fwd < (halfLen + dynFwd) && lat < padLat) {
        const pen = (padLat - lat) + (halfLen + (fwd >= 0 ? dynFwd : effRear) - Math.abs(fwd));
        if (pen > bestPen) {
          bestPen = pen;
          best = { veh, xM: pm.xM, yM: pm.yM, fwd, signedLat, lat, halfLen, effPadLat: padLat, rearPad };
        }
      }
    }
  }

  return best;
}

function escapeVehicleOverlap(st, spatialGrid, vehiclePositions, extraVehicles = null, extraCount = 0) {
  const hit = findOverlappingVehicle(st.u, st.v, spatialGrid, vehiclePositions, 0.35, 1.35, extraVehicles, extraCount);
  if (!hit) return false;
  const { veh, xM, yM, fwd, signedLat, lat, halfLen, effPadLat, rearPad } = hit;
  const sideSign = signedLat >= 0 ? 1 : -1;
  const nx = -veh.tyM;
  const ny = veh.txM;
  const targetLat = Math.max(1.85, (effPadLat || 1.35) + 0.45);
  const shiftOut = Math.max(0.45, targetLat - lat);
  const shiftOpp = targetLat + lat;
  const fwdSign = fwd >= 0 ? 1 : -1;
  const shiftLong = (halfLen + (fwd < 0 ? (rearPad || 0) : 0) + 1.5) - Math.abs(fwd);

  const c0x = xM + nx * sideSign * shiftOut;
  const c0y = yM + ny * sideSign * shiftOut;
  const candidates = [
    [c0x, c0y],
    [xM - nx * sideSign * shiftOpp, yM - ny * sideSign * shiftOpp],
    [xM + veh.txM * fwdSign * Math.max(0.5, shiftLong), yM + veh.tyM * fwdSign * Math.max(0.5, shiftLong)],
    [xM + nx * sideSign * (shiftOut + 1.4), yM + ny * sideSign * (shiftOut + 1.4)],
    [xM - nx * sideSign * (shiftOpp + 1.4), yM - ny * sideSign * (shiftOpp + 1.4)],
  ];
  for (let ci = 0; ci < candidates.length; ci++) {
    const uv = metersToUv(candidates[ci][0], candidates[ci][1], _tmpUv);
    const cu = clamp(uv.u, 0.002, 0.998);
    const cv = clamp(uv.v, 0.002, 0.998);
    if (!findOverlappingVehicle(cu, cv, spatialGrid, vehiclePositions, 0.30, 1.30, extraVehicles, extraCount)) {
      st.u = cu;
      st.v = cv;
      return true;
    }
  }
  const fallbackUv = metersToUv(c0x, c0y, _tmpUv);
  st.u = clamp(fallbackUv.u, 0.002, 0.998);
  st.v = clamp(fallbackUv.v, 0.002, 0.998);
  return true;
}

/**
 * Create the Kilchberg v15 Multi-Modal Citizen Execution Engine.
 */
export function createCitizenSim(opts = {}) {
  const safeOpts = (opts && typeof opts === 'object') ? opts : {};
  const animData = safeOpts.animData || null;
  const interactiveData = safeOpts.interactiveData || null;
  const placesData = safeOpts.placesData || null;
  const router = safeOpts.router || (animData ? createMultimodalRouter(animData, interactiveData, placesData) : null);

  let citizens = [];
  let citizenHashes = [];
  let citizenIndexById = new Map();
  let profiles = Object.create(null);

  // Compact active-set state
  let activeOutdoor = [];
  let activePos = new Int32Array(0);
  let currentState = new Uint8Array(0);
  let currentSlotIdx = new Int32Array(0);
  let runtimeStates = [];
  let indoorCount = 0;
  let offmapCount = 0;

  // Frame/seek tracking
  let initialized = false;
  let lastMinOfDay = -1;
  let lastJumpNonce = -1;
  let lastProfileKey = 'weekday';
  let lastSeebadSuppressed = false;
  let lastClockSnap = null;
  let lastWeather = null;
  let lastDepthMgr = null;
  let lastTSec = 0;

  // Per-frame telemetry & outputs
  let evaluatedPerFrame = 0;
  let idleSkipped = 0;
  const byMode = { walk: 0, bike: 0, car: 0, bus: 0, train: 0, postal: 0, sports: 0 };
  const activeCarTrips = [];
  const activeBikeTrips = [];
  const activeWalkerPositions = [];
  const carTripVehs = [];
  const postalByIdMap = new Map();
  let selectedCitizenId = null;

  /**
   * Realistic Kilchberg Volksschule day: spread each pupil's school-run legs over
   * deterministic per-child windows (arrive 07:45–08:10, home 11:50–12:10,
   * back 13:20–13:40, out 15:30–16:10) instead of one synchronized 15-min pulse,
   * and send pupils to the lake/parks on the free Wednesday afternoon.
   */
  function adjustSchoolRoutine(c, routine, dayOfWeek) {
    const arch = c && c.archetype;
    if (arch !== 'primarschule' && arch !== 'kindergarten' && arch !== 'sekundarschule') return routine;
    if (!Array.isArray(routine) || routine.length < 3) return routine;
    const h = hashString(`${c.id}:school`);
    const out = routine.map((sl) => Object.assign({}, sl));
    let k = 0;
    for (let si = 1; si < out.length - 1; si++) {
      const sl = out[si];
      if (sl.activity !== 'commute_school') continue;
      // Pick the window nearest to the authored leg time (robust to routines without a lunch leg)
      let w = SCHOOL_LEG_WINDOWS[0];
      let bestD = Infinity;
      for (let wi = 0; wi < SCHOOL_LEG_WINDOWS.length; wi++) {
        const cand = SCHOOL_LEG_WINDOWS[wi];
        const ref = cand.anchor === 'end' ? sl.endMin : sl.startMin;
        const d = Math.abs(ref - 0.5 * (cand.lo + cand.hi));
        if (d < bestD) { bestD = d; w = cand; }
      }
      k++;
      const dur = Math.max(8, (sl.endMin - sl.startMin) | 0);
      const u = ((h >>> (k * 5)) & 31) / 31;
      let start = w.anchor === 'end' ? Math.round(w.lo + u * (w.hi - w.lo)) - dur : Math.round(w.lo + u * (w.hi - w.lo));
      const prev = out[si - 1];
      const next = out[si + 1];
      start = clamp(start, prev.startMin + 5, next.endMin - dur - 5);
      sl.startMin = start;
      sl.endMin = start + dur;
      prev.endMin = start;
      next.startMin = start + dur;
    }
    if (dayOfWeek === 3) {
      for (let si = 0; si < out.length; si++) {
        const sl = out[si];
        if (Array.isArray(sl.days) && !sl.days.includes(3) && sl.fallbackPoi) {
          sl.fallbackPoi = WED_AFTERNOON_POIS[h % WED_AFTERNOON_POIS.length];
          sl.activity = sl.activity === 'school' ? 'park' : sl.activity;
        }
      }
    }
    return out;
  }

  function buildProfiles(list) {
    const N = list.length;
    const built = Object.create(null);

    for (let pi = 0; pi < PROFILE_DEFS.length; pi++) {
      const def = PROFILE_DEFS[pi];
      const buckets = new Array(1440);
      for (let m = 0; m < 1440; m++) buckets[m] = null;

      const routines = new Array(N);
      const slotMeta = new Array(N);

      for (let ci = 0; ci < N; ci++) {
        const c = list[ci];
        const rawRoutine = (def.useWeekend && Array.isArray(c.weekendRoutine) && c.weekendRoutine.length > 0)
          ? c.weekendRoutine
          : (Array.isArray(c.routine) ? c.routine : []);
        const routine = def.useWeekend ? rawRoutine : adjustSchoolRoutine(c, rawRoutine, def.dayOfWeek);
        routines[ci] = routine;
        const metaArr = new Array(routine.length);

        for (let si = 0; si < routine.length; si++) {
          const slot = routine[si];
          metaArr[si] = classifySlotForDay(slot, def.dayOfWeek);
          const startM = clamp(Math.floor(Number(slot.startMin) || 0), 0, 1439);
          if (!buckets[startM]) buckets[startM] = [];
          buckets[startM].push({ citizenIdx: ci, slotIdx: si });
        }
        slotMeta[ci] = metaArr;
      }

      built[def.key] = {
        key: def.key,
        dayOfWeek: def.dayOfWeek,
        buckets,
        routines,
        slotMeta,
      };
    }
    return built;
  }

  function effectiveSlotClass(meta, seebadSuppressed) {
    if (!meta) return STATE_INDOOR;
    if (meta.baseClass === STATE_OUTDOOR && seebadSuppressed && meta.isSeebad) {
      return STATE_INDOOR;
    }
    return meta.baseClass;
  }

  function setCitizenState(ci, newClass, slotIdx) {
    const prevClass = currentState[ci];
    currentSlotIdx[ci] = slotIdx;

    if (prevClass === newClass) {
      return;
    }

    if (prevClass === STATE_INDOOR) {
      indoorCount--;
    } else if (prevClass === STATE_OFFMAP) {
      offmapCount--;
    } else if (prevClass === STATE_OUTDOOR) {
      const pos = activePos[ci];
      if (pos >= 0) {
        const lastIdx = activeOutdoor.length - 1;
        const lastCi = activeOutdoor[lastIdx];
        activeOutdoor[pos] = lastCi;
        activePos[lastCi] = pos;
        activeOutdoor.pop();
        activePos[ci] = -1;
      }
    }

    currentState[ci] = newClass;
    if (newClass === STATE_INDOOR) {
      indoorCount++;
    } else if (newClass === STATE_OFFMAP) {
      offmapCount++;
    } else {
      activePos[ci] = activeOutdoor.length;
      activeOutdoor.push(ci);
    }
  }

  function getOrCreateRuntimeState(ci) {
    let st = runtimeStates[ci];
    if (!st) {
      const c = citizens[ci];
      const uv = (c && c.home && Array.isArray(c.home.uv)) ? c.home.uv : [0.5, 0.5];
      st = {
        u: uv[0],
        v: uv[1],
        d16: 0,
        headingRad: 0,
        tx: 1,
        ty: 0,
        stridePhase: 0,
        state: 'walk_edge',
        activity: 'home',
        activityLabel: 'At Home',
        targetPoi: null,
        effectivePoi: null,
        transport: 'walk',
        modeBucket: 'walk',
        renderKind: 'walker', // 'walker' | 'car' | 'bike' | 'postal' | 'in_transit'
        routeKey: '',
        route: null,
        frac: 0,
        isWaiting: false,
        isBoarded: false,
        isParked: false,
        postalRouteId: null,
        umbrellaCol: null,
        scarfCol: null,
        speedMps: 1.35,
      };
      runtimeStates[ci] = st;
    }
    return st;
  }

  function makeHomeAnchor(c) {
    if (!c || !c.home) return null;
    return {
      buildingId: c.home.buildingId != null ? c.home.buildingId : undefined,
      poiId: c.home.poiId || undefined,
      uv: Array.isArray(c.home.uv) ? c.home.uv : undefined,
    };
  }

  function resolvePoiOrHome(poiId, c) {
    if (!router) return null;
    if (poiId) {
      const a = router.resolveAnchor(poiId);
      if (a) return a;
    }
    return router.resolveAnchor(makeHomeAnchor(c));
  }

  function determineLegAnchors(c, routine, slotIdx, slot, meta) {
    const homeAnchor = makeHomeAnchor(c);
    const effPoi = meta.effectivePoi || slot.targetPoi;

    // Return transit leg (alighting at station/bus stop, heading to next slot or home)
    if (slot.alightLine) {
      const nextSlot = slotIdx + 1 < routine.length ? routine[slotIdx + 1] : null;
      const destAnchor = (nextSlot && !nextSlot.offmap && nextSlot.activity !== 'home' && nextSlot.targetPoi)
        ? nextSlot.targetPoi
        : homeAnchor;
      return { from: effPoi || homeAnchor, to: destAnchor };
    }

    // Previous slot was offmap (e.g., car_commuter returning from zurich_via_car)
    const prevSlot = slotIdx > 0 ? routine[slotIdx - 1] : null;
    if (prevSlot && prevSlot.offmap) {
      const nextSlot = slotIdx + 1 < routine.length ? routine[slotIdx + 1] : null;
      const destAnchor = (nextSlot && !nextSlot.offmap && nextSlot.activity !== 'home' && nextSlot.targetPoi)
        ? nextSlot.targetPoi
        : homeAnchor;
      return { from: effPoi || homeAnchor, to: destAnchor };
    }

    // Normal leg: from previous on-map location (or home) to effective destination
    let fromAnchor = homeAnchor;
    if (prevSlot && !prevSlot.offmap && prevSlot.activity !== 'home' && prevSlot.targetPoi) {
      fromAnchor = prevSlot.targetPoi;
    }
    const toAnchor = (effPoi && effPoi !== c.home?.poiId) ? effPoi : (effPoi || homeAnchor);
    return { from: fromAnchor, to: toAnchor };
  }

  function getCachedLegRoute(st, c, fromAnchor, toAnchor, routerMode) {
    if (!router) return null;
    const fKey = typeof fromAnchor === 'string'
      ? fromAnchor
      : (fromAnchor && (fromAnchor.buildingId != null ? `b_${fromAnchor.buildingId}` : (fromAnchor.poiId || 'home')));
    const tKey = typeof toAnchor === 'string'
      ? toAnchor
      : (toAnchor && (toAnchor.buildingId != null ? `b_${toAnchor.buildingId}` : (toAnchor.poiId || 'home')));
    const key = `${routerMode}|${fKey}|${tKey}`;
    if (st.routeKey === key && st.route) {
      return st.route;
    }
    let route = router.findRoute(fromAnchor, toAnchor, routerMode);
    if (!route && routerMode !== 'walk') {
      route = router.findRoute(fromAnchor, toAnchor, 'walk');
    }
    if (!route) {
      const a = resolvePoiOrHome(typeof toAnchor === 'string' ? toAnchor : null, c);
      if (a) {
        route = {
          pts: [[a.u, a.v, 0, a.d16 || 0], [a.u + 0.0002, a.v + 0.0001, 0, a.d16 || 0]],
          totalMeters: 4,
          segCumMeters: [0, 4],
          mode: routerMode,
          fromId: fKey,
          toId: tKey,
        };
      }
    }
    st.routeKey = key;
    st.route = route;
    return route;
  }

  function evaluateActiveCitizen(ci, profile, minOfDay, tSec, weather, spatialGrid, vehiclePositions, postalById) {
    const c = citizens[ci];
    const h = citizenHashes[ci];
    const routine = profile.routines[ci];
    const si = currentSlotIdx[ci];
    const slot = routine[si];
    const meta = profile.slotMeta[ci][si];
    const st = getOrCreateRuntimeState(ci);

    if (!slot) return;

    const dur = Math.max(1, (slot.endMin || 1440) - (slot.startMin || 0));
    const rawFrac = clamp((minOfDay - (slot.startMin || 0)) / dur, 0, 1);

    st.activity = slot.activity || 'walk';
    st.activityLabel = meta.usedFallback
      ? `Sunday Stroll (${String(meta.effectivePoi || '').replace(/^poi_/, '').replace(/_/g, ' ')})`
      : formatCitizenActivity(slot.activity);
    st.targetPoi = slot.targetPoi || null;
    st.effectivePoi = meta.effectivePoi || slot.targetPoi || null;
    st.frac = rawFrac;
    st.isWaiting = false;
    st.isBoarded = false;
    st.isParked = false;
    st.postalRouteId = slot.postalRouteId || null;

    // Weather accessories for outdoor walking citizens
    const isRain = !!(weather && weather.condition === 'rain');
    const isCold = !!(weather && (weather.season === 'winter' || weather.condition === 'snow'));
    st.umbrellaCol = isRain ? UMBRELLA_PALETTE[h % UMBRELLA_PALETTE.length] : null;
    st.scarfCol = isCold ? SCARF_PALETTE[(h >>> 4) % SCARF_PALETTE.length] : null;

    // Effective transport: if Sunday fallback redirected closed Coop/Post to park/seebad, walk!
    const rawTr = slot.transport || 'walk';
    const effTr = meta.usedFallback ? 'walk' : rawTr;
    st.transport = effTr;

    // 1. Swiss Post Delivery Round (Mon-Sat, linked to M2 postal vehicles, no duplicate sprite)
    if (!meta.usedFallback && (slot.activity === 'postal_round' || isPostalTransport(effTr))) {
      st.modeBucket = 'postal';
      st.renderKind = 'postal';
      st.state = 'postal_round';
      byMode.postal++;

      const pv = (postalById && slot.postalRouteId) ? postalById.get(slot.postalRouteId) : null;
      if (pv && Number.isFinite(pv.u) && Number.isFinite(pv.v)) {
        st.u = pv.u;
        st.v = pv.v;
        st.tx = 1;
        st.ty = 0;
      } else {
        const anchors = determineLegAnchors(c, routine, si, slot, meta);
        const route = getCachedLegRoute(st, c, anchors.from, anchors.to, 'post');
        const evalPos = route ? evalRouteAtFrac(route, rawFrac) : null;
        if (evalPos) {
          st.u = evalPos.u;
          st.v = evalPos.v;
          st.d16 = evalPos.d16 || 0;
          st.headingRad = evalPos.headingRad || 0;
          st.tx = Math.cos(st.headingRad);
          st.ty = Math.sin(st.headingRad);
        }
      }
      return;
    }

    // 2. Transit Commute Legs (SBB S8/S24 & ZVV Bus 161/162/163/165)
    const isRailLeg = slot.activity === 'commute_rail' || isRailTransport(effTr)
      || (slot.boardLine && String(slot.boardLine).startsWith('sbb_'))
      || (slot.alightLine && String(slot.alightLine).startsWith('sbb_'));
    const isBusLeg = slot.activity === 'commute_bus' || isBusTransport(effTr)
      || (slot.boardLine && String(slot.boardLine).startsWith('bus_'))
      || (slot.alightLine && String(slot.alightLine).startsWith('bus_'));

    if (isRailLeg || isBusLeg) {
      const bucketKey = isRailLeg ? 'train' : 'bus';
      st.modeBucket = bucketKey;
      byMode[bucketKey]++;

      const isBoardingLeg = !!slot.boardLine || (!slot.alightLine && isRailLeg && !isRailTransport(effTr))
        || (!slot.alightLine && isBusLeg && !isBusTransport(effTr));
      const anchors = determineLegAnchors(c, routine, si, slot, meta);

      // Determine ground travel mode to/from station/stop
      let groundMode = 'walk';
      if (effTr === 'bike') {
        groundMode = 'bike';
      } else if (slot.alightLine && c.mobility && c.mobility.hasBike) {
        // Check if morning commute_rail used bike
        for (let k = 0; k < si; k++) {
          if (routine[k] && routine[k].boardLine && routine[k].transport === 'bike') {
            groundMode = 'bike';
            break;
          }
        }
      }

      const route = getCachedLegRoute(st, c, anchors.from, anchors.to, groundMode);

      if (isBoardingLeg) {
        if (rawFrac > 0.92) {
          // Boarded transit
          st.isBoarded = true;
          st.renderKind = 'in_transit';
          st.state = 'in_transit';
          const endPos = route ? evalRouteAtFrac(route, 1.0) : null;
          if (endPos) {
            st.u = endPos.u;
            st.v = endPos.v;
            st.d16 = endPos.d16 || 0;
          }
          return;
        }
        if (rawFrac > 0.75) {
          // Waiting at platform / bus stop
          st.isWaiting = true;
          st.renderKind = 'walker';
          st.state = isRailLeg ? 'queue_rail' : 'queue_bus';
          const stopPos = route ? evalRouteAtFrac(route, 1.0) : null;
          if (stopPos) {
            // Subtle deterministic offset so waiting commuters don't stack on 1 pixel
            const ang = ((h % 360) * Math.PI) / 180;
            const rUv = 0.00025 + ((h >>> 8) % 5) * 0.00008;
            st.u = clamp(stopPos.u + Math.cos(ang) * rUv, 0.002, 0.998);
            st.v = clamp(stopPos.v + Math.sin(ang) * rUv * 0.65, 0.002, 0.998);
            st.d16 = stopPos.d16 || 0;
            st.tx = Math.cos(stopPos.headingRad || 0);
            st.ty = Math.sin(stopPos.headingRad || 0);
            st.stridePhase = 0;
          }
          return;
        }
        // Walking or biking to station/stop (frac in [0, 0.75])
        const legFrac = rawFrac / 0.75;
        const pos = route ? evalRouteAtFrac(route, legFrac) : null;
        if (pos) {
          st.u = pos.u;
          st.v = pos.v;
          st.d16 = pos.d16 || 0;
          st.headingRad = pos.headingRad || 0;
          st.tx = Math.cos(st.headingRad);
          st.ty = Math.sin(st.headingRad);
        }
        if (groundMode === 'bike' && route) {
          st.renderKind = 'bike';
          st.state = 'cycling';
          st.speedMps = 4.6;
          const pose = computeMeterPose(st.u, st.v, st.headingRad);
          const sh = applyBikeShoulderOffset(st.u, st.v, pose);
          st.u = sh.u;
          st.v = sh.v;
          activeBikeTrips.push({
            id: `cit_bike:${c.id}`,
            citizenId: c.id,
            name: c.name,
            label: `${c.name} · ${st.activityLabel}`,
            frac: legFrac,
            u: st.u,
            v: st.v,
            tx: pose.txM,
            ty: pose.tyM,
            headingRad: st.headingRad,
            d16: st.d16,
            colorIdx: h % 10,
            speedMps: 4.6,
          });
          return;
        }
        st.renderKind = 'walker';
        st.state = 'walk_edge';
        st.stridePhase = (minOfDay * 60 * 3.1 + (h % 17));
        applySidewalkOffsetIfRoad(st, pos, h, lastDepthMgr);
        return;
      }

      // Alighting leg (returning from Zürich)
      if (rawFrac < 0.08) {
        st.isBoarded = true;
        st.renderKind = 'in_transit';
        st.state = 'in_transit';
        const startPos = route ? evalRouteAtFrac(route, 0.0) : null;
        if (startPos) {
          st.u = startPos.u;
          st.v = startPos.v;
          st.d16 = startPos.d16 || 0;
        }
        return;
      }
      if (rawFrac <= 0.20) {
        st.isWaiting = true;
        st.renderKind = 'walker';
        st.state = 'alighting';
        const stopPos = route ? evalRouteAtFrac(route, 0.0) : null;
        if (stopPos) {
          const ang = ((h % 360) * Math.PI) / 180;
          const rUv = 0.00022 + ((h >>> 8) % 4) * 0.00007;
          st.u = clamp(stopPos.u + Math.cos(ang) * rUv, 0.002, 0.998);
          st.v = clamp(stopPos.v + Math.sin(ang) * rUv * 0.65, 0.002, 0.998);
          st.d16 = stopPos.d16 || 0;
          st.stridePhase = (minOfDay * 60 * 1.4 + (h % 11));
        }
        return;
      }
      // Walking/biking from station/stop to home/shop
      const legFrac = (rawFrac - 0.20) / 0.80;
      const pos = route ? evalRouteAtFrac(route, legFrac) : null;
      if (pos) {
        st.u = pos.u;
        st.v = pos.v;
        st.d16 = pos.d16 || 0;
        st.headingRad = pos.headingRad || 0;
        st.tx = Math.cos(st.headingRad);
        st.ty = Math.sin(st.headingRad);
      }
      if (groundMode === 'bike' && route) {
        st.renderKind = 'bike';
        st.state = 'cycling';
        st.speedMps = 4.6;
        const pose = computeMeterPose(st.u, st.v, st.headingRad);
        const sh = applyBikeShoulderOffset(st.u, st.v, pose);
        st.u = sh.u;
        st.v = sh.v;
        activeBikeTrips.push({
          id: `cit_bike:${c.id}`,
          citizenId: c.id,
          name: c.name,
          label: `${c.name} · ${st.activityLabel}`,
          frac: legFrac,
          u: st.u,
          v: st.v,
          tx: pose.txM,
          ty: pose.tyM,
          headingRad: st.headingRad,
          d16: st.d16,
          colorIdx: h % 10,
          speedMps: 4.6,
        });
        return;
      }
      st.renderKind = 'walker';
      st.state = 'walk_edge';
      st.stridePhase = (minOfDay * 60 * 3.1 + (h % 17));
      applySidewalkOffsetIfRoad(st, pos, h, lastDepthMgr);
      return;
    }

    // 3. Car Trips (driving to Coop, commuting via A3/Seestrasse, evening drive, sports drive)
    if (effTr === 'car') {
      const isSports = slot.activity === 'sports' || meta.isSeebad;
      st.modeBucket = isSports ? 'sports' : 'car';
      byMode[st.modeBucket]++;
      st.renderKind = 'car';

      const anchors = determineLegAnchors(c, routine, si, slot, meta);
      let routeFrac = rawFrac;
      let isParked = false;
      let isReturning = false;
      if (isSports || ROUND_TRIP_ACTIVITIES.has(slot.activity)) {
        if (rawFrac < 0.22) {
          routeFrac = rawFrac / 0.22;
        } else if (rawFrac <= 0.78) {
          routeFrac = 1.0;
          isParked = true;
        } else {
          routeFrac = (rawFrac - 0.78) / 0.22;
          isReturning = true;
        }
      }
      const route = isReturning
        ? getCachedLegRoute(st, c, anchors.to, anchors.from, 'car')
        : getCachedLegRoute(st, c, anchors.from, anchors.to, 'car');
      st.isParked = isParked;
      st.state = isParked ? 'parked' : 'driving';

      const pos = route ? evalRouteAtFrac(route, routeFrac) : null;
      if (pos) {
        st.u = pos.u;
        st.v = pos.v;
        st.d16 = pos.d16 || 0;
        st.headingRad = pos.headingRad || 0;
        st.tx = Math.cos(st.headingRad);
        st.ty = Math.sin(st.headingRad);
      }

      if (route) {
        const pose = computeMeterPose(st.u, st.v, st.headingRad);
        activeCarTrips.push({
          id: `cit_car:${c.id}`,
          citizenId: c.id,
          name: c.name,
          label: `${c.name} · ${st.activityLabel}`,
          frac: routeFrac,
          u: st.u,
          v: st.v,
          tx: pose.txM,
          ty: pose.tyM,
          xM: pose.xM,
          yM: pose.yM,
          headingRad: st.headingRad,
          d16: st.d16,
          route,
          colorIdx: resolveCarColorIdx(c.mobility && c.mobility.carColor, h),
          isParked,
          speedMps: isParked ? 0 : 9.5,
        });
      }
      return;
    }

    // 4. Bike Trips (commute, leisure ride, sports ride)
    if (effTr === 'bike') {
      const isSports = slot.activity === 'sports' || meta.isSeebad;
      st.modeBucket = isSports ? 'sports' : 'bike';
      byMode[st.modeBucket]++;
      st.renderKind = 'bike';

      const anchors = determineLegAnchors(c, routine, si, slot, meta);

      let routeFrac = rawFrac;
      let atVenue = false;
      let isReturning = false;
      if (isSports) {
        if (rawFrac < 0.20) {
          routeFrac = rawFrac / 0.20;
        } else if (rawFrac <= 0.80) {
          routeFrac = 1.0;
          atVenue = true;
        } else {
          routeFrac = (rawFrac - 0.80) / 0.20;
          isReturning = true;
        }
      } else if (ROUND_TRIP_ACTIVITIES.has(slot.activity)) {
        if (rawFrac < 0.48) {
          routeFrac = rawFrac / 0.48;
        } else if (rawFrac <= 0.52) {
          routeFrac = 1.0;
        } else {
          routeFrac = (rawFrac - 0.52) / 0.48;
          isReturning = true;
        }
      }

      const route = isReturning
        ? getCachedLegRoute(st, c, anchors.to, anchors.from, 'bike')
        : getCachedLegRoute(st, c, anchors.from, anchors.to, 'bike');

      const pos = route ? evalRouteAtFrac(route, routeFrac) : null;
      if (pos) {
        st.u = pos.u;
        st.v = pos.v;
        st.d16 = pos.d16 || 0;
        st.headingRad = pos.headingRad || 0;
        st.tx = Math.cos(st.headingRad);
        st.ty = Math.sin(st.headingRad);
      }

      if (!atVenue && route) {
        st.state = 'cycling';
        st.speedMps = 4.8;
        const pose = computeMeterPose(st.u, st.v, st.headingRad);
        const sh = applyBikeShoulderOffset(st.u, st.v, pose);
        st.u = sh.u;
        st.v = sh.v;
        activeBikeTrips.push({
          id: `cit_bike:${c.id}`,
          citizenId: c.id,
          name: c.name,
          label: `${c.name} · ${st.activityLabel}`,
          frac: routeFrac,
          u: st.u,
          v: st.v,
          tx: pose.txM,
          ty: pose.tyM,
          headingRad: st.headingRad,
          d16: st.d16,
          colorIdx: h % 10,
          speedMps: 4.8,
        });
      } else {
        // Arrived at sports venue on bike: indoor pool (Hallenbad) or closed night venue -> go indoors
        const isIndoorVenue = slot.targetPoi === 'poi_hallenbad_hochweid' || anchors.to === 'poi_hallenbad_hochweid';
        const isClosedNight = isSports && (minOfDay >= 1290 || minOfDay < 420);
        if (isIndoorVenue || isClosedNight) {
          st.renderKind = 'indoor';
          st.state = 'indoor';
          return;
        }
        // Daytime outdoor sports venue — render as sideline spectator (never clump in pitch center!)
        st.renderKind = 'walker';
        st.state = 'sports_active';
        if (slot.targetPoi === 'poi_sportplatz_hochweid' || anchors.to === 'poi_sportplatz_hochweid') {
          placePitchSidelineSpectator(st, h, minOfDay);
        } else {
          const patAng = (minOfDay * 0.45 + (h % 628) * 0.01);
          const rUv = 0.00055;
          st.u = clamp(st.u + Math.cos(patAng) * rUv, 0.002, 0.998);
          st.v = clamp(st.v + Math.sin(patAng) * rUv * 0.6, 0.002, 0.998);
          st.tx = -Math.sin(patAng);
          st.ty = Math.cos(patAng) * 0.6;
        }
        st.stridePhase = (minOfDay * 60 * 3.6 + (h % 19));
      }
      return;
    }

    // 5. Outdoor Walk & Outdoor Sports / Seebad / Dog Walk / Promenade
    const isSports = slot.activity === 'sports' || meta.isSeebad;
    st.modeBucket = isSports ? 'sports' : 'walk';
    byMode[st.modeBucket]++;
    st.renderKind = 'walker';

    const anchors = determineLegAnchors(c, routine, si, slot, meta);

    let routeFrac = rawFrac;
    let isPatrolling = false;
    let isReturning = false;

    if (ROUND_TRIP_ACTIVITIES.has(slot.activity) || meta.usedFallback) {
      // Smooth outbound -> brief destination stroll -> return so walkers never freeze at frac=1
      if (rawFrac < 0.44) {
        routeFrac = rawFrac / 0.44;
      } else if (rawFrac <= 0.56) {
        routeFrac = 1.0;
        isPatrolling = true;
      } else {
        routeFrac = (rawFrac - 0.56) / 0.44;
        isReturning = true;
      }
    } else if (isSports) {
      if (rawFrac < 0.18) {
        routeFrac = rawFrac / 0.18;
      } else if (rawFrac <= 0.82) {
        routeFrac = 1.0;
        isPatrolling = true;
      } else {
        routeFrac = (rawFrac - 0.82) / 0.18;
        isReturning = true;
      }
    }

    const route = isReturning
      ? getCachedLegRoute(st, c, anchors.to, anchors.from, 'walk')
      : getCachedLegRoute(st, c, anchors.from, anchors.to, 'walk');

    const pos = route ? evalRouteAtFrac(route, routeFrac) : null;
    if (pos) {
      st.u = pos.u;
      st.v = pos.v;
      st.d16 = pos.d16 || 0;
      st.headingRad = pos.headingRad || 0;
      st.tx = Math.cos(st.headingRad);
      st.ty = Math.sin(st.headingRad);
    }

    if (isPatrolling) {
      const isIndoorVenue = slot.targetPoi === 'poi_hallenbad_hochweid' || anchors.to === 'poi_hallenbad_hochweid';
      const isClosedNight = isSports && (minOfDay >= 1290 || minOfDay < 420);
      if (isIndoorVenue || isClosedNight) {
        st.renderKind = 'indoor';
        st.state = 'indoor';
        return;
      }
      if (slot.targetPoi === 'poi_sportplatz_hochweid') {
        placePitchSidelineSpectator(st, h, minOfDay);
      } else {
        // Gentle deterministic stroll/activity loop around destination POI (stay off building roofs)
        const patAng = (minOfDay * 0.55 + (h % 628) * 0.01);
        const rUv = isSports ? 0.00065 : 0.00045;
        const candU = clamp(st.u + Math.cos(patAng) * rUv, 0.002, 0.998);
        const candV = clamp(st.v + Math.sin(patAng) * rUv * 0.6, 0.002, 0.998);
        if (!lastDepthMgr || typeof lastDepthMgr.isOccUV !== 'function' || !lastDepthMgr.isOccUV(candU, candV)) {
          st.u = candU;
          st.v = candV;
        }
        st.tx = -Math.sin(patAng);
        st.ty = Math.cos(patAng) * 0.6;
      }
      st.state = isSports ? 'sports_active' : 'walk_edge';
    } else {
      st.state = 'walk_edge';
      applySidewalkOffsetIfRoad(st, pos, h, lastDepthMgr);
    }

    const strideRate = isSports ? 4.1 : (slot.activity === 'dog_walk' ? 2.8 : 3.2);
    st.stridePhase = (minOfDay * 60 * strideRate + (h % 23));
    void tSec;
  }

  function fullRebuildActiveSet(profile, minOfDay, seebadSuppressed) {
    const N = citizens.length;
    activeOutdoor.length = 0;
    activePos.fill(-1);
    indoorCount = 0;
    offmapCount = 0;

    for (let ci = 0; ci < N; ci++) {
      const routine = profile.routines[ci];
      const si = binarySearchSlot(routine, minOfDay);
      currentSlotIdx[ci] = si;
      const meta = si >= 0 ? profile.slotMeta[ci][si] : null;
      const cls = effectiveSlotClass(meta, seebadSuppressed);
      currentState[ci] = cls;
      if (cls === STATE_INDOOR) {
        indoorCount++;
      } else if (cls === STATE_OFFMAP) {
        offmapCount++;
      } else {
        activePos[ci] = activeOutdoor.length;
        activeOutdoor.push(ci);
      }
    }
  }

  function setCitizens(list) {
    const arr = Array.isArray(list) ? list : [];
    const N = arr.length;
    citizens = arr.slice();
    citizenHashes = new Array(N);
    citizenIndexById = new Map();
    runtimeStates = new Array(N);

    for (let i = 0; i < N; i++) {
      const c = citizens[i];
      const id = c && c.id ? String(c.id) : `cit_${i}`;
      citizenHashes[i] = hashString(id);
      citizenIndexById.set(id, i);
      runtimeStates[i] = null;
    }

    profiles = buildProfiles(citizens);
    activeOutdoor = [];
    activePos = new Int32Array(N);
    activePos.fill(-1);
    currentState = new Uint8Array(N);
    currentSlotIdx = new Int32Array(N);
    indoorCount = N;
    offmapCount = 0;
    initialized = false;
    evaluatedPerFrame = 0;
    idleSkipped = N;
    activeCarTrips.length = 0;
    activeBikeTrips.length = 0;
    activeWalkerPositions.length = 0;
  }

  function update(clockSnap, tSec = 0, mode = 'day', updateOpts = {}) {
    const N = citizens.length;
    lastClockSnap = clockSnap || null;
    lastWeather = (updateOpts && updateOpts.weather) || null;
    lastTSec = Number.isFinite(tSec) ? tSec : 0;

    if (N === 0) {
      activeOutdoor.length = 0;
      activeCarTrips.length = 0;
      activeBikeTrips.length = 0;
      activeWalkerPositions.length = 0;
      indoorCount = 0;
      offmapCount = 0;
      evaluatedPerFrame = 0;
      idleSkipped = 0;
      byMode.walk = 0; byMode.bike = 0; byMode.car = 0; byMode.bus = 0;
      byMode.train = 0; byMode.postal = 0; byMode.sports = 0;
      return;
    }

    let minOfDay;
    if (clockSnap && Number.isFinite(clockSnap.zurichSecOfDay)) {
      minOfDay = ((clockSnap.zurichSecOfDay / 60) % 1440 + 1440) % 1440;
    } else if (mode === 'night') {
      minOfDay = 22 * 60 + 15;
    } else if (mode === 'sunset') {
      minOfDay = 19 * 60 + 42;
    } else {
      minOfDay = 14 * 60 + 22;
    }

    const dayOfWeek = (clockSnap && Number.isInteger(clockSnap.dayOfWeek)) ? clockSnap.dayOfWeek : 2;
    const profileKey = getProfileKeyForDay(dayOfWeek);
    const profile = profiles[profileKey] || profiles.weekday;
    const jumpNonce = (clockSnap && Number.isFinite(clockSnap.jumpNonce)) ? clockSnap.jumpNonce : 0;
    const isRewinding = !!(clockSnap && (clockSnap.isRewinding || (Number.isFinite(clockSnap.speedMultiplier) && clockSnap.speedMultiplier < 0)));
    const seebadSuppressed = isSeebadWeatherSuppressed(lastWeather);
    const deltaMin = minOfDay - lastMinOfDay;

    const needsFullSeek = !initialized
      || jumpNonce !== lastJumpNonce
      || profileKey !== lastProfileKey
      || seebadSuppressed !== lastSeebadSuppressed
      || isRewinding
      || deltaMin < 0
      || deltaMin > 5;

    let transitionedCount = 0;

    if (needsFullSeek) {
      fullRebuildActiveSet(profile, minOfDay, seebadSuppressed);
    } else {
      const prevMinInt = Math.floor(lastMinOfDay);
      const curMinInt = Math.floor(minOfDay);
      if (curMinInt > prevMinInt) {
        const buckets = profile.buckets;
        for (let m = prevMinInt + 1; m <= curMinInt; m++) {
          const list = buckets[m % 1440];
          if (!list) continue;
          for (let j = 0; j < list.length; j++) {
            const tr = list[j];
            const meta = profile.slotMeta[tr.citizenIdx][tr.slotIdx];
            const cls = effectiveSlotClass(meta, seebadSuppressed);
            setCitizenState(tr.citizenIdx, cls, tr.slotIdx);
            transitionedCount++;
          }
        }
      }
    }

    // Prepare optional postal telemetry lookup map (only 0..5 entries, reused across frames)
    let postalById = null;
    const postalList = updateOpts && Array.isArray(updateOpts.postalTelemetry) ? updateOpts.postalTelemetry : null;
    if (postalList && postalList.length > 0) {
      postalByIdMap.clear();
      for (let i = 0; i < postalList.length; i++) {
        if (postalList[i] && postalList[i].id) {
          postalByIdMap.set(postalList[i].id, postalList[i]);
        }
      }
      postalById = postalByIdMap;
    }

    const spatialGrid = (updateOpts && updateOpts.spatialGrid) || null;
    if (updateOpts && updateOpts.depthMgr) lastDepthMgr = updateOpts.depthMgr;
    const vehiclePositions = (updateOpts && updateOpts.transitSnapshot && Array.isArray(updateOpts.transitSnapshot.vehiclePositions))
      ? updateOpts.transitSnapshot.vehiclePositions
      : null;

    activeCarTrips.length = 0;
    activeBikeTrips.length = 0;
    activeWalkerPositions.length = 0;
    byMode.walk = 0;
    byMode.bike = 0;
    byMode.car = 0;
    byMode.bus = 0;
    byMode.train = 0;
    byMode.postal = 0;
    byMode.sports = 0;

    // Steady-state O(active_outdoor) evaluation — NEVER loops over indoor/offmap citizens!
    for (let i = 0; i < activeOutdoor.length; i++) {
      evaluateActiveCitizen(
        activeOutdoor[i],
        profile,
        minOfDay,
        lastTSec,
        lastWeather,
        spatialGrid,
        vehiclePositions,
        postalById,
      );
    }

    // Copy pre-projected meter-space poses from current-frame activeCarTrips (pooled) and run a
    // single post-pass escaping every active walker from both spatialGrid/vehiclePositions AND
    // current-frame citizen cars.
    const carVehCount = activeCarTrips.length;
    for (let i = 0; i < carVehCount; i++) {
      const trip = activeCarTrips[i];
      let rec = carTripVehs[i];
      if (!rec) {
        rec = { xM: 0, yM: 0, txM: 1, tyM: 0, lengthM: 4.5, v: 0, rearPad: 0, isMotorway: false };
        carTripVehs[i] = rec;
      }
      rec.xM = trip.xM;
      rec.yM = trip.yM;
      rec.txM = trip.tx;
      rec.tyM = trip.ty;
      rec.v = trip.speedMps || 0;
      rec.rearPad = trip.isParked ? 0 : 5.55;
    }

    for (let i = 0; i < activeOutdoor.length; i++) {
      const ci = activeOutdoor[i];
      const st = runtimeStates[ci];
      if (!st || st.renderKind !== 'walker') continue;
      escapeVehicleOverlap(st, spatialGrid, vehiclePositions, carTripVehs, carVehCount);
      activeWalkerPositions.push({
        id: `cit:${citizens[ci].id}`,
        u: st.u,
        v: st.v,
        state: st.state,
        onElevatedDeck: false,
      });
    }

    evaluatedPerFrame = activeOutdoor.length + transitionedCount;
    idleSkipped = N - activeOutdoor.length;
    lastMinOfDay = minOfDay;
    lastJumpNonce = jumpNonce;
    lastProfileKey = profileKey;
    lastSeebadSuppressed = seebadSuppressed;
    initialized = true;
  }

  function getDrawableCitizens(worldW, worldH, wScale, cam, depthMgr, weather = null) {
    if (!cam || (cam.scale * wScale) < 0.35 || activeOutdoor.length === 0) return [];
    const { scale, offsetX, offsetY, width: canvasW, height: canvasH } = cam;
    const denomW = Math.max(1, worldW * scale);
    const denomH = Math.max(1, worldH * scale);
    const padU = Math.max(0.005, 48 / denomW);
    const padV = Math.max(0.010, 48 / denomH);
    const visU0 = (-offsetX / denomW) - padU;
    const visU1 = ((canvasW - offsetX) / denomW) + padU;
    const visV0 = (-offsetY / denomH) - padV;
    const visV1 = ((canvasH - offsetY) / denomH) + padV;

    const effWeather = weather || lastWeather;
    const isRain = !!(effWeather && effWeather.condition === 'rain');
    const isCold = !!(effWeather && (effWeather.season === 'winter' || effWeather.condition === 'snow'));

    const out = [];
    for (let i = 0; i < activeOutdoor.length; i++) {
      const ci = activeOutdoor[i];
      const st = runtimeStates[ci];
      if (!st || st.renderKind !== 'walker') continue;
      const u = st.u;
      const v = st.v;
      if (u < visU0 || u > visU1 || v < visV0 || v > visV1) continue;

      const c = citizens[ci];
      const h = citizenHashes[ci];
      const app = c.appearance || {};
      const wx = u * worldW;
      const wy = v * worldH;
      let d16 = st.d16 || 0;
      if (!(d16 > 0) && depthMgr && typeof depthMgr.evalWalkerD16 === 'function') {
        d16 = depthMgr.evalWalkerD16(wx, wy, 455.0, worldW, worldH, false);
      }
      if (depthMgr && typeof depthMgr.guardGroundWalkerD16 === 'function') {
        d16 = depthMgr.guardGroundWalkerD16(u, v, d16, false);
      }

      const hasDog = !!(app.dog && (st.activity === 'dog_walk' || st.activity === 'promenade_walk' || st.activity === 'evening_walk' || st.activity === 'park'));
      const isSchoolkid = c.ageGroup === 'child' || c.archetype === 'primarschule' || c.archetype === 'kindergarten';
      const isJogger = st.activity === 'sports' && st.state === 'sports_active';
      const vestCol = (isSchoolkid && st.activity === 'commute_school')
        ? ((h & 1) ? '#facc15' : '#fb923c')
        : null;

      out.push({
        type: 'citizen',
        id: `cit:${c.id}`,
        citizenId: c.id,
        inhabitantId: c.id,
        inhabitantName: c.name,
        inhabitantRole: c.role || c.archetype || 'Kilchberg Citizen',
        homeLabel: c.home ? `${c.home.addr || ''} (${c.home.neighborhood || 'Kilchberg'})`.trim() : 'Kilchberg',
        originName: c.home ? (c.home.neighborhood || 'Kilchberg') : 'Kilchberg',
        destName: st.effectivePoi ? String(st.effectivePoi).replace(/^poi_/, '').replace(/_/g, ' ') : 'Kilchberg',
        activity: st.activity,
        activityLabel: st.activityLabel,
        role: isSchoolkid ? 'schoolkid' : (isJogger ? 'jogger' : 'village_walker'),
        state: st.state,
        pos: { wx, wy, tx: st.tx, ty: st.ty, d16 },
        bounds: {
          ex: (hasDog ? 7.5 : 4.5) * wScale,
          eyUp: 9.5 * wScale,
          eyDn: 3.5 * wScale,
        },
        coatCol: app.coat || '#2b6cb0',
        pantsCol: app.pants || '#243040',
        hairCol: app.hair || '#3a3430',
        bagCol: app.bag || null,
        vestCol,
        hatCol: app.hat || null,
        hasDog,
        dogCol: app.dog || '#9c6b3b',
        hasStroller: false,
        partnerCoat: null,
        partnerHair: null,
        stridePhase: st.stridePhase,
        umbrellaCol: isRain ? (st.umbrellaCol || UMBRELLA_PALETTE[h % UMBRELLA_PALETTE.length]) : null,
        scarfCol: isCold ? (st.scarfCol || SCARF_PALETTE[(h >>> 4) % SCARF_PALETTE.length]) : null,
      });
    }
    return out;
  }

  function buildCitizenSnapshot(ci) {
    if (ci < 0 || ci >= citizens.length) return null;
    const c = citizens[ci];
    const profile = profiles[lastProfileKey] || profiles.weekday;
    const routine = profile ? profile.routines[ci] : (c.routine || []);
    const si = currentSlotIdx[ci] >= 0 ? currentSlotIdx[ci] : 0;
    const slot = routine[si] || null;
    const cls = currentState[ci];
    const st = runtimeStates[ci];
    const statusStr = cls === STATE_OUTDOOR ? 'outdoor' : (cls === STATE_OFFMAP ? 'offmap' : 'indoor');
    const homeUv = (c.home && Array.isArray(c.home.uv)) ? c.home.uv : [0.5, 0.5];
    const u = (cls === STATE_OUTDOOR && st) ? st.u : homeUv[0];
    const v = (cls === STATE_OUTDOOR && st) ? st.v : homeUv[1];

    return {
      id: c.id,
      name: c.name,
      age: c.age,
      ageGroup: c.ageGroup,
      archetype: c.archetype,
      role: c.role,
      householdId: c.householdId,
      home: c.home,
      workplace: c.workplace || null,
      mobility: c.mobility || null,
      status: statusStr,
      state: (cls === STATE_OUTDOOR && st) ? st.state : statusStr,
      activity: (cls === STATE_OUTDOOR && st) ? st.activity : (slot ? slot.activity : 'home'),
      activityLabel: (cls === STATE_OUTDOOR && st) ? st.activityLabel : formatCitizenActivity(slot ? slot.activity : 'home'),
      transport: (cls === STATE_OUTDOOR && st) ? st.transport : (slot ? slot.transport : 'walk'),
      targetPoi: (cls === STATE_OUTDOOR && st) ? st.effectivePoi : (slot ? slot.targetPoi : null),
      u,
      v,
      schedule: routine,
      currentSlotIndex: si,
      currentSlot: slot,
    };
  }

  function sample(id) {
    if (citizens.length === 0) return null;
    if (id != null) {
      const idx = citizenIndexById.get(String(id));
      if (idx === undefined) return null;
      return buildCitizenSnapshot(idx);
    }
    if (activeOutdoor.length > 0) {
      return buildCitizenSnapshot(activeOutdoor[0]);
    }
    return buildCitizenSnapshot(0);
  }

  function search(q) {
    const query = String(q || '').trim().toLowerCase();
    if (!query || citizens.length === 0) return [];
    const results = [];
    const profile = profiles[lastProfileKey] || profiles.weekday;

    for (let ci = 0; ci < citizens.length; ci++) {
      const c = citizens[ci];
      const si = currentSlotIdx[ci];
      const slot = (profile && profile.routines[ci] && si >= 0) ? profile.routines[ci][si] : null;
      const act = slot && slot.activity ? slot.activity : '';
      const nb = c.home && c.home.neighborhood ? c.home.neighborhood : '';

      if (
        (c.name && c.name.toLowerCase().includes(query))
        || (c.id && c.id.toLowerCase().includes(query))
        || (c.role && c.role.toLowerCase().includes(query))
        || (c.archetype && c.archetype.toLowerCase().includes(query))
        || (nb && nb.toLowerCase().includes(query))
        || (act && act.toLowerCase().includes(query))
      ) {
        results.push(buildCitizenSnapshot(ci));
        if (results.length >= 25) break;
      }
    }
    return results;
  }

  function select(id) {
    if (id == null) {
      selectedCitizenId = null;
      return null;
    }
    const idx = citizenIndexById.get(String(id));
    if (idx === undefined) return null;
    selectedCitizenId = String(id);
    return buildCitizenSnapshot(idx);
  }

  function hitTest(u, v, radiusUv = 0.012) {
    if (!Number.isFinite(u) || !Number.isFinite(v) || !Number.isFinite(radiusUv) || radiusUv <= 0 || activeOutdoor.length === 0) return null;
    const r2Max = radiusUv * radiusUv;
    let bestCi = -1;
    let bestD2 = r2Max;

    for (let i = 0; i < activeOutdoor.length; i++) {
      const ci = activeOutdoor[i];
      const st = runtimeStates[ci];
      if (!st || st.renderKind === 'in_transit' || st.renderKind === 'indoor') continue;
      const du = st.u - u;
      const dv = st.v - v;
      const d2 = du * du + dv * dv;
      if (d2 <= bestD2) {
        bestD2 = d2;
        bestCi = ci;
      }
    }
    return bestCi >= 0 ? buildCitizenSnapshot(bestCi) : null;
  }

  function getActiveVehicleTrips() {
    return {
      carTrips: activeCarTrips,
      bikeTrips: activeBikeTrips,
    };
  }

  function getActiveWalkerPositions() {
    return activeWalkerPositions;
  }

  function getSelectedCitizen() {
    return selectedCitizenId ? sample(selectedCitizenId) : null;
  }

  function getCitizenById(id) {
    return id != null ? sample(id) : null;
  }

  function getTelemetry() {
    return {
      total: citizens.length,
      activeOutdoor: activeOutdoor.length,
      indoor: indoorCount,
      offmap: offmapCount,
      idleSkipped,
      evaluatedPerFrame,
      byMode: {
        walk: byMode.walk,
        bike: byMode.bike,
        car: byMode.car,
        bus: byMode.bus,
        train: byMode.train,
        postal: byMode.postal,
        sports: byMode.sports,
      },
      sample,
      search,
      select,
    };
  }

  // Initialize if citizens were passed in opts
  if (Array.isArray(safeOpts.citizens) && safeOpts.citizens.length > 0) {
    setCitizens(safeOpts.citizens);
  }

  return {
    setCitizens,
    update,
    getDrawableCitizens,
    getActiveVehicleTrips,
    getActiveWalkerPositions,
    getTelemetry,
    hitTest,
    getSelectedCitizen,
    getCitizenById,
    select,
    sample,
    search,
    getRouter() {
      return router;
    },
  };
}
