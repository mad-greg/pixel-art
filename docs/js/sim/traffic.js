/**
 * Deterministic fixed-timestep (dt = 0.05 s) Kilchberg traffic, transit & cyclist simulation kernel (v14.0).
 *
 * Features:
 *   - 2D Spatial Hash Grid (16 m cells, ground-plane meters) across all vehicles, feeders, cyclists & pedestrians
 *   - Cross-lane shared-corridor IDM car-following & 2D bumper clearance clamp (zero overlaps on shared asphalt)
 *   - 6-Junction conflict-box reservation (`network.junctions`) + feeder-to-main junction yielding
 *   - Bidirectional crosswalk yielding (zero `minStopDist` skip blind spot)
 *   - 2D forward-cone pedestrian & cyclist braking for all non-motorway vehicles & feeder vans
 *   - Spec-driven ZVV buses (`BusRouteSpec` hot-injectable via `setBusRouteSpecs`)
 *   - True 2D OBB `overlapCount`, `clippingCount`, and `pedVehicleOverlapCount` telemetry
 *   - 100% deterministic seeded PRNG (zero Math.random()), backwards-compatible with T2.SM.03 standalone calls
 */

import { createRng } from './rng.js?v=20.0';
import { createSpatialGrid, metersToUv, uvToMeters } from './spatial.js?v=20.0';
import {
  evalBellState,
  evalBusScheduleState,
  evalShipState,
  evalTrainState,
  formatRoadName,
  getDiurnalProfile,
  getWindVector,
  samplePathAt,
} from './schedule.js?v=20.0';

export const FIXED_DT = 0.05; // 20 Hz fixed simulation step
const MAX_SIM_TIME = 1e9;
const SEC_PER_DAY = 86400;
const SEC_PER_WEEK = 604800;

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function wrapSecOfDay(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return 0;
  return ((sec % SEC_PER_DAY) + SEC_PER_DAY) % SEC_PER_DAY;
}

function smoothstep01(t) {
  const x = t < 0 ? 0 : (t > 1 ? 1 : t);
  return x * x * (3 - 2 * x);
}

function evalPeriodicCurve(hourOfDay, knots) {
  const h = ((hourOfDay % 24) + 24) % 24;
  for (let i = 0; i < knots.length - 1; i++) {
    const h0 = knots[i][0];
    const h1 = knots[i + 1][0];
    if (h >= h0 && h <= h1) {
      const span = h1 - h0;
      const t = span > 1e-9 ? smoothstep01((h - h0) / span) : 0;
      return knots[i][1] + (knots[i + 1][1] - knots[i][1]) * t;
    }
  }
  return knots[0][1];
}

// Swiss A3 Motorway (Zürich <-> Chur) diurnal volume curves (C^0-continuous, periodic over 86400s)
const A3_WEEKDAY_KNOTS = Object.freeze([
  [0.0, 0.21],
  [3.0, 0.18],
  [5.0, 0.24],
  [7.0, 1.00],
  [8.0, 1.24],
  [9.0, 1.00],
  [10.0, 0.78],
  [13.0, 0.84],
  [15.5, 0.80],
  [16.5, 1.05],
  [17.75, 1.28],
  [19.0, 1.05],
  [21.0, 0.56],
  [23.0, 0.24],
  [24.0, 0.21],
]);

const A3_WEEKEND_KNOTS = Object.freeze([
  [0.0, 0.20],
  [3.5, 0.16],
  [7.5, 0.28],
  [10.0, 0.68],
  [14.0, 0.84],
  [18.0, 0.68],
  [20.5, 0.40],
  [23.0, 0.20],
  [24.0, 0.20],
]);

// Seestrasse regional transit (Wollishofen <-> Rüschlikon/Thalwil) diurnal volume curves
const SEESTRASSE_WEEKDAY_KNOTS = Object.freeze([
  [0.0, 0.16],
  [3.0, 0.13],
  [5.5, 0.20],
  [7.0, 0.95],
  [8.0, 1.14],
  [9.0, 0.95],
  [10.0, 0.68],
  [12.5, 0.74],
  [15.5, 0.70],
  [16.5, 1.00],
  [17.75, 1.15],
  [19.0, 1.00],
  [21.0, 0.50],
  [23.0, 0.18],
  [24.0, 0.16],
]);

const SEESTRASSE_WEEKEND_KNOTS = Object.freeze([
  [0.0, 0.15],
  [3.5, 0.13],
  [8.5, 0.25],
  [10.5, 0.68],
  [14.5, 0.82],
  [18.5, 0.66],
  [21.0, 0.36],
  [23.0, 0.16],
  [24.0, 0.15],
]);

/**
 * Pure, deterministic, C^0-continuous Swiss A3 motorway traffic volume factor.
 * Periodic over 86400s midnight wrap; zero Math.random().
 */
export function evalA3VolumeFactor(zurichSecOfDay, isWeekend = false, isSunday = false) {
  const sec = wrapSecOfDay(zurichSecOfDay);
  const hour = sec / 3600;
  if (isWeekend || isSunday) {
    const base = evalPeriodicCurve(hour, A3_WEEKEND_KNOTS);
    return isSunday ? base * 0.90 : base;
  }
  return evalPeriodicCurve(hour, A3_WEEKDAY_KNOTS);
}

/**
 * Pure, deterministic, C^0-continuous Seestrasse regional transit volume factor.
 * Periodic over 86400s midnight wrap; zero Math.random().
 */
export function evalSeestrasseVolumeFactor(zurichSecOfDay, isWeekend = false, isSunday = false) {
  const sec = wrapSecOfDay(zurichSecOfDay);
  const hour = sec / 3600;
  if (isWeekend || isSunday) {
    const base = evalPeriodicCurve(hour, SEESTRASSE_WEEKEND_KNOTS);
    return isSunday ? base * 0.92 : base;
  }
  return evalPeriodicCurve(hour, SEESTRASSE_WEEKDAY_KNOTS);
}

/**
 * Weekday commute direction bias (~70/30): mornings towards Zürich (Seestrasse NB / A3 NB),
 * evenings back out of the city. Returns a volume multiplier for one direction.
 */
export function evalCommuteDirectionBias(zurichSecOfDay, dayOfWeek, towardZurich) {
  if (!(dayOfWeek >= 1 && dayOfWeek <= 5)) return 1;
  const hour = wrapSecOfDay(zurichSecOfDay) / 3600;
  const ramp = (a, b) => Math.max(0, Math.min(1, Math.min((hour - a) / 0.5, (b - hour) / 0.5)));
  const am = ramp(6.25, 9.0);
  const pm = ramp(16.25, 19.25);
  const w = towardZurich ? (am - pm) : (pm - am);
  return w >= 0 ? 1 + 0.4 * w : 1 + 0.45 * w;
}

// Deterministic 32-bit integer hash for analytical slot vehicle class & livery selection
function transitHash32(a, b, c) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0);
}

// Bit-reversed / evenly-spread slot priority ranks so active vehicles never clump at low volume
const A3_RIGHT_SLOT_RANK = Object.freeze([0, 6, 2, 8, 4, 1, 7, 3, 9, 5]); // 10 slots
const A3_LEFT_SLOT_RANK = Object.freeze([0, 4, 2, 6, 1, 5, 3, 7]);        // 8 slots
const SEESTRASSE_SLOT_RANK = Object.freeze([0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15]); // 16 slots
const TRANSIT_VAN_COLORS = Object.freeze([7, 9, 11, 3]);
const A3_TRUCK_COLORS = Object.freeze([0, 1, 2, 3, 4]);


function roadKindPriority(kind) {
  if (kind === 'seestrasse') return 3;
  if (kind === 'village') return 2;
  if (kind === 'viaduct') return 1;
  return 0;
}

function isVanColorIdx(colorIdx) {
  const isEmergency = (colorIdx % 29 === 17);
  const isPostVan = !isEmergency && (colorIdx % 11 === 4);
  const isLindtVan = !isEmergency && !isPostVan && (colorIdx % 13 === 7);
  const isMigrosVan = !isEmergency && !isPostVan && !isLindtVan && (colorIdx % 17 === 9);
  const isCoopVan = !isEmergency && !isPostVan && !isLindtVan && !isMigrosVan && (colorIdx % 19 === 11);
  const isCamper = !isEmergency && !isPostVan && !isLindtVan && !isMigrosVan && !isCoopVan && (colorIdx % 15 === 3);
  return isEmergency || isPostVan || isLindtVan || isMigrosVan || isCoopVan || isCamper;
}

function vehicleLabelForColor(colorIdx, roadName) {
  if (colorIdx % 29 === 17) {
    return (Math.floor(colorIdx / 29) % 2 === 1) ? 'Swiss Ambulance' : 'Feuerwehr Kilchberg';
  }
  if (colorIdx % 11 === 4) return 'Die Post Delivery Van';
  if (colorIdx % 13 === 7) return 'Lindt & Sprüngli Van';
  if (colorIdx % 17 === 9) return 'Migros Delivery Van';
  if (colorIdx % 19 === 11) return 'Coop Delivery Van';
  if (colorIdx % 15 === 3) return 'Alpine Camper';
  return roadName ? `Local Car · ${roadName}` : 'Local Car';
}

function closestFracOnPts(pts, targetU, targetV, masterW, masterH) {
  const n = pts ? pts.length : 0;
  if (n < 2) return { frac: 0, distPx: Infinity };
  let bestDist2 = Infinity;
  let bestFrac = 0;
  const tx = targetU * masterW;
  const ty = targetV * masterH;
  for (let i = 0; i < n - 1; i++) {
    const ax = pts[i][0] * masterW;
    const ay = pts[i][1] * masterH;
    const bx = pts[i + 1][0] * masterW;
    const by = pts[i + 1][1] * masterH;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = 0;
    if (len2 > 1e-9) {
      t = clamp(((tx - ax) * dx + (ty - ay) * dy) / len2, 0, 1);
    }
    const px = ax + dx * t;
    const py = ay + dy * t;
    const d2 = (px - tx) * (px - tx) + (py - ty) * (py - ty);
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestFrac = (i + t) / (n - 1);
    }
  }
  return { frac: bestFrac, distPx: Math.sqrt(bestDist2) };
}

function activeBusCountForRoad(rd, busMode) {
  const base = rd.bus_count != null ? rd.bus_count : (rd.has_bus ? 1 : 0);
  if (base <= 0) return 0;
  if (busMode === 'night') return 1;
  if (busMode === 'sunset' && rd.kind === 'viaduct') return Math.min(1, base);
  return base;
}

const _tmpM0 = { xM: 0, yM: 0 };
const _tmpM1 = { xM: 0, yM: 0 };

function samplePtsMeters(pts, frac, invertDir, out) {
  const n = pts ? pts.length : 0;
  if (n < 2) return false;
  const f = clamp(frac, 0, 1);
  const fIdx = f * (n - 1);
  const i0 = Math.min(n - 2, Math.floor(fIdx));
  const t = fIdx - i0;
  const p0 = pts[i0];
  const p1 = pts[i0 + 1];
  const u = p0[0] + (p1[0] - p0[0]) * t;
  const v = p0[1] + (p1[1] - p0[1]) * t;
  uvToMeters(u, v, out);
  out.u = u;
  out.vCoord = v;

  const t0 = pts[Math.max(0, i0 - 1)];
  const t1 = pts[Math.min(n - 1, i0 + 2)];
  uvToMeters(t0[0], t0[1], _tmpM0);
  uvToMeters(t1[0], t1[1], _tmpM1);
  let dx = _tmpM1.xM - _tmpM0.xM;
  let dy = _tmpM1.yM - _tmpM0.yM;
  const mag = Math.hypot(dx, dy) || 1;
  dx /= mag;
  dy /= mag;
  if (invertDir) {
    dx = -dx;
    dy = -dy;
  }
  out.txM = dx;
  out.tyM = dy;
  return true;
}

/**
 * Check true 2D oriented bounding-box / capsule overlap between two vehicles in ground-plane meters.
 * Handles narrow opposing lanes cleanly (e.g. Dorfstrasse viaduct 1.26 m opposing separation)
 * while strictly catching all same-direction, cross-corridor, feeder, and junction T-bone overlaps.
 */
function vehicleHalfWidthM(v) {
  if (!v) return 0.88;
  const k = v.kind || v.vehicleClass;
  if (k === 'bus' || k === 'bus_artic') return 1.22;
  if (k === 'truck') return 1.18;
  if (k === 'van' || k === 'parcel_van') return 0.98;
  if (k === 'letter_scooter') return 0.48;
  return 0.88;
}

function checkOBBSingle(a, b) {
  const dx = b.xM - a.xM;
  const dy = b.yM - a.yM;
  const maxR = 0.5 * (a.lengthM + b.lengthM) + 2.8;
  if (dx * dx + dy * dy > maxR * maxR) return null;

  const dot = a.txM * b.txM + a.tyM * b.tyM;
  const fwdA = dx * a.txM + dy * a.tyM;
  const latA = Math.abs(-dx * a.tyM + dy * a.txM);

  const halfLenA = 0.5 * a.lengthM;
  const halfLenB = 0.5 * b.lengthM;
  // Slightly tighter grazing tolerance for opposing parallel lanes on tight curves (still catches real side-swipes)
  const oppTol = dot < -0.55 ? 0.05 : 0.0;
  const halfWidA = Math.max(0.4, vehicleHalfWidthM(a) - oppTol);
  const halfWidB = Math.max(0.4, vehicleHalfWidthM(b) - oppTol);
  const absCos = Math.abs(dot);
  const absSin = Math.abs(a.txM * b.tyM - a.tyM * b.txM);

  // Project onto A's forward & lateral axes (exact SAT)
  const rFwdA = halfLenA + halfLenB * absCos + halfWidB * absSin;
  if (Math.abs(fwdA) >= rFwdA) return null;
  const rLatA = halfWidA + halfLenB * absSin + halfWidB * absCos;
  if (latA >= rLatA) return null;

  // Project onto B's forward & lateral axes (exact SAT)
  const fwdB = -dx * b.txM - dy * b.tyM;
  const latB = Math.abs(dx * b.tyM - dy * b.txM);
  const rFwdB = halfLenB + halfLenA * absCos + halfWidA * absSin;
  if (Math.abs(fwdB) >= rFwdB) return null;
  const rLatB = halfWidB + halfLenA * absSin + halfWidA * absCos;
  if (latB >= rLatB) return null;

  return {
    fwdA,
    latA,
    depth: Math.min(rFwdA - Math.abs(fwdA), rFwdB - Math.abs(fwdB), rLatA - latA, rLatB - latB),
  };
}

/**
 * Check true 2D oriented bounding-box overlap between two vehicles in ground-plane meters.
 * Handles articulated buses (2 rigid 9.5 m halves following road curvature) and true vehicle widths.
 */
function checkVehicleOBBOverlap(a, b) {
  if (a.isMotorway !== b.isMotorway) return null; // Grade-separated A3 motorway
  const aParts = (a.kind === 'bus_artic' && a.articFront && a.articRear) ? [a.articFront, a.articRear] : null;
  const bParts = (b.kind === 'bus_artic' && b.articFront && b.articRear) ? [b.articFront, b.articRear] : null;
  if (!aParts && !bParts) {
    return checkOBBSingle(a, b);
  }
  const listA = aParts || [a];
  const listB = bParts || [b];
  let worst = null;
  for (let i = 0; i < listA.length; i++) {
    for (let j = 0; j < listB.length; j++) {
      const hit = checkOBBSingle(listA[i], listB[j]);
      if (hit && (!worst || hit.depth > worst.depth)) {
        worst = hit;
      }
    }
  }
  return worst;
}

const SAFE_CITIZEN_CAR_COLORS = [0, 1, 2, 5, 6, 8, 10, 12, 14, 16];

const DEFAULT_POSTAL_ROUTES = Object.freeze([
  Object.freeze({
    id: 'post_scooter_bendlikon',
    sector: 'Bendlikon / Seestrasse',
    vehicleType: 'letter_scooter',
    depotPoiId: 'poi_post_kilchberg',
    depotAddress: 'Bahnhofstrasse 3',
    speedMps: 6.4,
    windowsSec: Object.freeze([[7.5 * 3600, 12.5 * 3600], [13.5 * 3600, 16.5 * 3600]]),
    segments: Object.freeze(['feeder_bahnhofstrasse', 'seestrasse_sb', 'seestrasse_nb']),
    stopNames: Object.freeze([
      'Post Filiale 8802 · Bahnhofstrasse 3',
      'Bendlikon Briefkästen',
      'Seestrasse Süd Briefkästen',
      'Mönchhof Briefkästen',
      'Seestrasse Nord Briefkästen',
    ]),
    dwellSec: 7.5,
    phaseOffsetSec: 0,
  }),
  Object.freeze({
    id: 'post_scooter_dorf',
    sector: 'Kilchberg Dorf / Alte Landstrasse',
    vehicleType: 'letter_scooter',
    depotPoiId: 'poi_post_kilchberg',
    depotAddress: 'Bahnhofstrasse 3',
    speedMps: 6.1,
    windowsSec: Object.freeze([[7.5 * 3600, 12.5 * 3600], [13.5 * 3600, 16.5 * 3600]]),
    segments: Object.freeze(['feeder_bahnhofstrasse', 'dorfstrasse_viaduct_up', 'alte_landstrasse_eb']),
    stopNames: Object.freeze([
      'Post Filiale 8802 · Bahnhofstrasse 3',
      'Dorfstrasse Briefkästen',
      'Schulhaus Briefkästen',
      'Schwelle / Gemeindehaus',
      'Alte Landstrasse Ost',
    ]),
    dwellSec: 8.0,
    phaseOffsetSec: 185,
  }),
  Object.freeze({
    id: 'post_scooter_stocken',
    sector: 'Stocken / Weinberg',
    vehicleType: 'letter_scooter',
    depotPoiId: 'poi_post_kilchberg',
    depotAddress: 'Bahnhofstrasse 3',
    speedMps: 5.9,
    windowsSec: Object.freeze([[7.75 * 3600, 12.25 * 3600], [13.5 * 3600, 16.0 * 3600]]),
    segments: Object.freeze(['feeder_weinbergstrasse', 'feeder_stockenstrasse', 'feeder_schlimbergstrasse']),
    stopNames: Object.freeze([
      'Weinbergstrasse Briefkästen',
      'Kirche / Stocken Briefkästen',
      'Stockenstrasse Quartier',
      'Schlimbergstrasse Briefkästen',
    ]),
    dwellSec: 7.0,
    phaseOffsetSec: 340,
  }),
  Object.freeze({
    id: 'post_van_nord',
    sector: 'Nord / Mönchhof / Paradies',
    vehicleType: 'parcel_van',
    depotPoiId: 'poi_post_kilchberg',
    depotAddress: 'Bahnhofstrasse 3',
    speedMps: 7.4,
    windowsSec: Object.freeze([[8.0 * 3600, 12.0 * 3600], [13.25 * 3600, 17.5 * 3600]]),
    segments: Object.freeze(['feeder_bahnhofstrasse', 'dorfstrasse_viaduct_up', 'alte_landstrasse_eb', 'feeder_paradiesstrasse']),
    stopNames: Object.freeze([
      'Post Filiale 8802 · Paketrampe',
      'Dorfstrasse Paketstopp',
      'Gemeindehaus Paketstopp',
      'Sanatorium Paketstopp',
      'Paradiesstrasse Paketstopp',
    ]),
    dwellSec: 9.0,
    phaseOffsetSec: 95,
  }),
  Object.freeze({
    id: 'post_van_sued',
    sector: 'Süd / Schooren / Lindt',
    vehicleType: 'parcel_van',
    depotPoiId: 'poi_post_kilchberg',
    depotAddress: 'Bahnhofstrasse 3',
    speedMps: 7.4,
    windowsSec: Object.freeze([[8.0 * 3600, 12.0 * 3600], [13.25 * 3600, 17.5 * 3600]]),
    segments: Object.freeze(['feeder_bahnhofstrasse', 'dorfstrasse_viaduct_dn', 'seestrasse_sb', 'feeder_schoorenstrasse']),
    stopNames: Object.freeze([
      'Post Filiale 8802 · Paketrampe',
      'Bendlikon Paketstopp',
      'Lindt & Sprüngli Paketstopp',
      'Schoorenstrasse Paketstopp',
    ]),
    dwellSec: 9.5,
    phaseOffsetSec: 260,
  }),
]);

function pad2(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

function isWeekdayRushHour(depHourFrac, dayOfWeek) {
  const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;
  if (!isWeekday) return false;
  return (depHourFrac >= 6.5 && depHourFrac < 9.0) || (depHourFrac >= 16.5 && depHourFrac < 19.0);
}

/**
 * Evaluate exact active ZVV bus departures on a corridor at `zurichSecOfDay`.
 * Supports weekday peak extra departures, overnight `nightActive: false` suspension (00:00-05:30),
 * and piecewise cruise + exact per-stop dwell timing.
 */
function evalZvvRouteTrips(spec, rd, stopsM, zurichSecOfDay, dayOfWeek) {
  if (!spec || !rd || !rd.length_m) return [];
  const tt = spec.timetable || {};
  const baseMins = Array.isArray(tt.minutesPastHour) ? tt.minutesPastHour : [];
  if (baseMins.length === 0) return [];

  const secOfDay = (((typeof zurichSecOfDay === 'number' && Number.isFinite(zurichSecOfDay)) ? zurichSecOfDay : 0) % 86400 + 86400) % 86400;
  const nightActive = tt.nightActive !== false;

  const L = rd.length_m;
  const vCruise = Math.max(2.5, (rd.speed_mps || 9.0) * 0.88);
  const sortedStops = Array.isArray(stopsM) ? stopsM : [];

  // Precompute piecewise timeline segments along [0, L]
  const timeline = [];
  let cursorS = 0;
  let cursorT = 0;
  for (let i = 0; i < sortedStops.length; i++) {
    const st = sortedStops[i];
    const targetS = clamp(st.sM, cursorS, L);
    const travelSec = (targetS - cursorS) / vCruise;
    timeline.push({
      kind: 'cruise',
      t0: cursorT,
      t1: cursorT + travelSec,
      s0: cursorS,
      s1: targetS,
      nextStopIdx: i,
      nextStopName: st.name || `Stop ${i + 1}`,
    });
    cursorT += travelSec;
    const dwell = (typeof st.dwellSec === 'number' && st.dwellSec > 0) ? st.dwellSec : 4.5;
    timeline.push({
      kind: 'dwell',
      t0: cursorT,
      t1: cursorT + dwell,
      s0: targetS,
      s1: targetS,
      stopIdx: st.idx != null ? st.idx : i,
      nextStopIdx: (i + 1) % Math.max(1, sortedStops.length),
      nextStopName: st.name || `Stop ${i + 1}`,
    });
    cursorT += dwell;
    cursorS = targetS;
  }
  if (cursorS < L) {
    const tailTravelSec = (L - cursorS) / vCruise;
    timeline.push({
      kind: 'cruise',
      t0: cursorT,
      t1: cursorT + tailTravelSec,
      s0: cursorS,
      s1: L,
      nextStopIdx: 0,
      nextStopName: sortedStops.length > 0 ? (sortedStops[0].name || 'Terminus') : 'Terminus',
    });
    cursorT += tailTravelSec;
  }
  const tripDurSec = Math.max(30, cursorT);

  // Build candidate peak extra minutes
  let peakExtras = [];
  if (Array.isArray(tt.peakExtraMinutes) && tt.peakExtraMinutes.length > 0) {
    peakExtras = tt.peakExtraMinutes;
  } else if (
    typeof tt.peakHeadwayMin === 'number'
    && typeof tt.offPeakHeadwayMin === 'number'
    && tt.peakHeadwayMin > 0
    && tt.peakHeadwayMin < tt.offPeakHeadwayMin - 0.5
  ) {
    const offset = tt.peakHeadwayMin;
    for (let i = 0; i < baseMins.length; i++) {
      peakExtras.push((baseMins[i] + offset) % 60);
    }
  }

  const curHour = Math.floor(secOfDay / 3600);
  const firstHour = typeof tt.firstHour === 'number' ? tt.firstHour : (nightActive ? 0 : 5.5);
  const lastHour = typeof tt.lastHour === 'number' ? tt.lastHour : 24;
  const activeTrips = [];
  const seenDepKeys = new Set();

  for (let dh = -1; dh <= 0; dh++) {
    const candH = curHour + dh;
    const effH = ((candH % 24) + 24) % 24;
    const depMins = baseMins.slice();
    // Check if any part of this hour overlaps weekday peak
    if (peakExtras.length > 0 && (isWeekdayRushHour(effH + 0.1, dayOfWeek) || isWeekdayRushHour(effH + 0.9, dayOfWeek))) {
      for (let pi = 0; pi < peakExtras.length; pi++) depMins.push(peakExtras[pi]);
    }
    for (let mi = 0; mi < depMins.length; mi++) {
      const m = depMins[mi];
      if (typeof m !== 'number' || !Number.isFinite(m)) continue;
      const depHourFrac = effH + m / 60;
      if (!nightActive) {
        // Operating window; lastHour > 24 wraps past midnight (24.5 = last departure before 00:30)
        const inWin = lastHour > 24
          ? (depHourFrac >= firstHour || depHourFrac < lastHour - 24)
          : (depHourFrac >= firstHour && depHourFrac < lastHour);
        if (!inWin) continue;
      }
      // Sunday reduced service: keep every other base departure (15 -> 30 min headway)
      if (dayOfWeek === 0 && tt.sundayHeadwayMin >= 30 && mi < baseMins.length && (mi & 1) === 1) continue;
      const isPeakExtra = mi >= baseMins.length;
      if (isPeakExtra && !isWeekdayRushHour(depHourFrac, dayOfWeek)) continue;

      const depSec = candH * 3600 + m * 60;
      const elapsed = secOfDay - depSec;
      if (elapsed < 0 || elapsed > tripDurSec) continue;

      const depKey = `${effH}_${Math.round(m * 10)}`;
      if (seenDepKeys.has(depKey)) continue;
      seenDepKeys.add(depKey);

      let s = 0;
      let v = vCruise;
      let speedRatio = 1.0;
      let isDwelling = false;
      let dwellingStopIdx = -1;
      let dwellRemaining = 0;
      let nextStopIdx = 0;
      let nextStopName = sortedStops.length > 0 ? (sortedStops[0].name || 'Terminus') : 'Terminus';

      for (let ti = 0; ti < timeline.length; ti++) {
        const seg = timeline[ti];
        if (elapsed >= seg.t0 && elapsed <= seg.t1 + 1e-6) {
          if (seg.kind === 'dwell') {
            s = seg.s0;
            v = 0;
            speedRatio = 0;
            isDwelling = true;
            dwellingStopIdx = seg.stopIdx;
            dwellRemaining = Math.max(0, seg.t1 - elapsed);
            nextStopIdx = seg.nextStopIdx;
            nextStopName = seg.nextStopName;
          } else {
            const dur = Math.max(0.01, seg.t1 - seg.t0);
            const u = clamp((elapsed - seg.t0) / dur, 0, 1);
            s = seg.s0 + (seg.s1 - seg.s0) * u;
            // Smooth visual decel/accel near stops
            const timeToEnd = seg.t1 - elapsed;
            const timeFromStart = elapsed - seg.t0;
            let sr = 1.0;
            if (timeToEnd < 2.0 && ti < timeline.length - 1) sr = Math.min(sr, clamp(timeToEnd / 2.0, 0.25, 1.0));
            if (timeFromStart < 2.0 && ti > 0) sr = Math.min(sr, clamp(timeFromStart / 2.0, 0.25, 1.0));
            speedRatio = sr;
            v = vCruise * sr;
            isDwelling = false;
            dwellingStopIdx = -1;
            dwellRemaining = 0;
            nextStopIdx = seg.nextStopIdx;
            nextStopName = seg.nextStopName;
          }
          break;
        }
      }

      const wholeMin = Math.floor(m);
      const depHHMM = `${pad2(effH)}:${pad2(wholeMin)}`;
      activeTrips.push({
        depKey,
        depSec,
        depHHMM,
        s: clamp(s, 0.5, L - 0.5),
        frac: clamp(s / L, 0.001, 0.999),
        v,
        vCruise,
        speedRatio,
        isDwelling,
        dwellingStopIdx,
        dwellRemaining,
        nextStopIdx,
        nextStopName,
        tripDurSec,
      });
    }
  }

  return activeTrips;
}

export function createTrafficSim(animData) {
  const masterW = (animData && animData.canvas_width) ? animData.canvas_width : 28024;
  const masterH = (animData && animData.canvas_height) ? animData.canvas_height : 12373;
  const mppMaster = (animData && typeof animData.mpp === 'number') ? animData.mpp : 0.11;
  const depthMin = (animData && typeof animData.depth_min === 'number') ? animData.depth_min : 0;
  const depthMax = (animData && typeof animData.depth_max === 'number') ? animData.depth_max : 2120;
  const depthSlopeGround = mppMaster * Math.sqrt(3) * (65535.0 / Math.max(1.0, depthMax - depthMin));
  const resFactor = 0.25 / mppMaster;
  const roads = (animData && Array.isArray(animData.roads)) ? animData.roads : [];
  const trains = (animData && Array.isArray(animData.trains)) ? animData.trains : [];
  const ships = (animData && Array.isArray(animData.ships)) ? animData.ships : [];
  const network = (animData && animData.network) ? animData.network : {};
  const rawCrosswalks = Array.isArray(network.crosswalks) ? network.crosswalks : [];
  const rawFeeders = Array.isArray(network.feeders) ? network.feeders : [];
  const rawJunctions = Array.isArray(network.junctions) ? network.junctions : [];

  const roadById = new Map();
  roads.forEach((rd, idx) => roadById.set(rd.id, { rd, idx }));

  // Pre-bind every crosswalk to ALL non-motorway lanes passing within < 34 ref px
  // (guarantees bidirectional coverage on both opposing lanes + shared lakefront corridor)
  const laneCrosswalks = new Map(); // roadId -> Array<{ cwIdx, cwId, sM, frac }>
  roads.forEach((rd) => laneCrosswalks.set(rd.id, []));

  const crosswalkDefs = rawCrosswalks.map((cw, cwIdx) => {
    const bindings = [];
    for (const rd of roads) {
      if (rd.kind === 'motorway') continue;
      const proj = closestFracOnPts(rd.pts, cw.u, cw.v, masterW, masterH);
      if (proj.distPx < 34.0 * resFactor) {
        const sM = proj.frac * rd.length_m;
        const binding = { cwIdx, cwId: cw.id, roadId: rd.id, frac: proj.frac, sM };
        bindings.push(binding);
        laneCrosswalks.get(rd.id).push(binding);
      }
    }
    const mPos = uvToMeters(cw.u, cw.v);
    return {
      idx: cwIdx,
      id: cw.id,
      name: cw.name || cw.id,
      u: cw.u,
      v: cw.v,
      xM: mPos.xM,
      yM: mPos.yM,
      d16: cw.d16 || 0,
      nx: Number.isFinite(cw.nx) ? cw.nx : 0.707,
      ny: Number.isFinite(cw.ny) ? cw.ny : 0.707,
      bindings,
      period: 16.0 + (cwIdx % 4) * 1.8 + Math.floor(cwIdx / 4) * 0.9,
      phaseOffset: (cwIdx * 3.17) % 16.0,
    };
  });

  // Pre-bind all 6 network junctions (`network.junctions`) with priority ranks
  const laneJunctions = new Map(); // roadId -> Array<{ juncIdx, sM, priority, roadKind }>
  roads.forEach((rd) => laneJunctions.set(rd.id, []));

  const junctionDefs = rawJunctions.map((jc, jIdx) => {
    const mPos = uvToMeters(jc.u, jc.v);
    const links = [];
    const rawLinks = Array.isArray(jc.links) ? jc.links : [];
    for (let i = 0; i < rawLinks.length; i++) {
      const lk = rawLinks[i];
      const info = roadById.get(lk.road_id);
      if (!info || info.rd.kind === 'motorway') continue;
      const sM = clamp(lk.frac || 0, 0, 1) * info.rd.length_m;
      const priority = roadKindPriority(info.rd.kind);
      const entry = {
        juncIdx: jIdx,
        roadId: lk.road_id,
        roadKind: info.rd.kind,
        frac: lk.frac,
        sM,
        priority,
      };
      links.push(entry);
      laneJunctions.get(lk.road_id).push(entry);
    }
    return {
      idx: jIdx,
      id: jc.id,
      name: jc.name || jc.id,
      u: jc.u,
      v: jc.v,
      xM: mPos.xM,
      yM: mPos.yM,
      links,
      // Runtime conflict-box reservation state
      holderId: null,
      holderRoadId: null,
      holderRoadKind: null,
      holderTxM: 0,
      holderTyM: 0,
      holderXM: 0,
      holderYM: 0,
      holdTime: 0,
    };
  });

  // Pre-compute feeder entry ends & main-road connection points in ground-plane meters
  const feederDefs = rawFeeders.map((fd, idx) => {
    const pts = fd.pts || [];
    let entryAtStart = true;
    let connXM = 0;
    let connYM = 0;
    const conn = roadById.get(fd.connects_road);
    if (conn && pts.length >= 2) {
      const roadPt = samplePathAt(conn.rd.pts, clamp(fd.connects_frac || 0, 0, 1), masterW, masterH, 2);
      if (roadPt) {
        const dStart = Math.hypot(pts[0][0] * masterW - roadPt.wx, pts[0][1] * masterH - roadPt.wy);
        const dEnd = Math.hypot(pts[pts.length - 1][0] * masterW - roadPt.wx, pts[pts.length - 1][1] * masterH - roadPt.wy);
        entryAtStart = dStart <= dEnd;
        const cm = uvToMeters(roadPt.wx / masterW, roadPt.wy / masterH);
        connXM = cm.xM;
        connYM = cm.yM;
      }
    }
    return {
      idx,
      id: fd.id,
      name: fd.name || fd.id,
      kind: fd.kind || 'residential',
      lengthM: Math.max(25, fd.length_m || 80),
      pts,
      connectsRoad: fd.connects_road,
      connectsFrac: fd.connects_frac || 0,
      connXM,
      connYM,
      poiId: fd.poi_id || null,
      entryAtStart,
    };
  });

  const feederById = new Map();
  feederDefs.forEach((fd) => feederById.set(fd.id, fd));

  // 2D Spatial Hash Grid (16 m cells, zero-allocation steady-state)
  const spatialGrid = createSpatialGrid(16);
  const queryBuf = [];

  // Simulation runtime state
  let initialized = false;
  let currentMode = 'day';
  let simTime = 0;
  let subStepRem = 0;
  let lastTargetT = -1;
  let lastBracketedMode = false;
  let lanes = [];
  let laneById = new Map();
  let feederVehicles = [];
  let cyclists = [];
  let crosswalkStates = [];
  let dwellingStops = new Set();

  // Optional v14/v15 Spec, Postal, Citizen & Clock Hooks
  let busRouteSpecs = null; // Array<BusRouteSpec> | null
  let postalSpecs = null; // Array<PostalRouteSpec> | null (falls back to DEFAULT_POSTAL_ROUTES)
  let postalVehicles = []; // Active Swiss Post scooters & parcel vans
  let citizenCars = []; // Active citizen-driven cars synced via syncCitizenVehicles
  let citizenBikes = []; // Active citizen bikes synced via syncCitizenVehicles
  const citizenCarState = new Map(); // id -> { curFrac, v, lastWeekSec, roadLenM, routePts }
  const postalVehState = new Map(); // id -> { curDistM, v, lastSecOfDay, segIdx }
  let lastClockSnap = null;
  // Weather-gated cycling: none on snow, −60 % in rain (class change triggers a reseed)
  let weatherClass = 'dry';
  let seededWeatherClass = 'dry';
  function setWeatherCondition(cond) {
    weatherClass = cond === 'snow' ? 'snow' : (cond === 'rain' ? 'rain' : 'dry');
  }
  let lastClockJumpNonce = -1;
  let lastClockWeekSec = null;
  let seestrasseTransitInitialized = false;
  let transitTelemetry = {
    a3Count: 0,
    seestrasseCount: 0,
    totalTransit: 0,
    byClass: { car: 0, van: 0, truck: 0 },
    volumeFactor: 0,
    a3VolumeFactor: 0,
    seestrasseVolumeFactor: 0,
  };
  let useExternalCrosswalks = false;
  const externalCrosswalkMap = new Map();
  let externalPedStats = null;
  let externalPedestrians = null; // Array<{ id, u, v, state, onElevatedDeck }>
  const pedEntries = [];
  let externalVehicles = []; // Array<{ id, kind, roadId, xM, yM, txM, tyM, v, lengthM }>

  // Cached telemetry updated after every step / query
  let overtakesCompleted = 0;
  let statsDueAt = null;           // the moment the statistics have not been counted for yet
  let stats = {
    vehicles: 0,
    brakingCount: 0,
    yieldingCount: 0,
    pedestrians: 0,
    boardingCount: 0,
    activeTrips: 0,
    bellPhase: 0,
    minBusGapM: 999,
    clippingCount: 0,
    overlapCount: 0,
    pedVehicleOverlapCount: 0,
    cyclists: 0,
    overtakingCount: 0,
    overtakesCompleted: 0,
  };

  function computeBaselinePedestrianCount(mode) {
    const profile = getDiurnalProfile(mode);
    const nonMotorwayCount = roads.filter((r) => r.kind !== 'motorway').length;
    const sidewalkBase = Math.round((nonMotorwayCount * 10 + 12) * profile.pedFactor);
    const stopBase = mode === 'night' ? 6 : (mode === 'sunset' ? 14 : 18);
    let cwWalkers = 0;
    for (let i = 0; i < crosswalkStates.length; i++) {
      if (crosswalkStates[i].occupied) cwWalkers += crosswalkStates[i].walkerCount || 1;
    }
    return Math.max(mode === 'night' ? 10 : 40, sidewalkBase + stopBase + cwWalkers);
  }

  const _vehLatUv = { u: 0.5, v: 0.5 };
  function updateVehicleMeters(v, rd) {
    const L = rd.length_m;
    const frac = (((v.s % L) + L) % L) / L;
    samplePtsMeters(rd.pts, frac, false, v);
    const isBus = v.kind === 'bus' || v.kind === 'bus_artic';
    const pullLatM = isBus && v.pullInFrac ? v.pullInFrac * 0.50 : 0;
    const totalLatM = (v.laneOffsetM || 0) + (v.overtakeOffsetM || 0) + pullLatM;
    if (totalLatM) {
      // Starboard (right-hand) unit normal in ground-plane meters: (tyM, -txM)
      v.xM += v.tyM * totalLatM;
      v.yM -= v.txM * totalLatM;
      metersToUv(v.xM, v.yM, _vehLatUv);
      v.u = _vehLatUv.u;
      v.vCoord = _vehLatUv.v;
    }
    if (v.kind === 'bus_artic') {
      if (!v.articFront) {
        v.articFront = { kind: 'bus', lengthM: 10.4, isMotorway: false, xM: 0, yM: 0, txM: 1, tyM: 0 };
        v.articRear = { kind: 'bus', lengthM: 9.6, isMotorway: false, xM: 0, yM: 0, txM: 1, tyM: 0 };
      }
      const fFront = clamp((v.s + 4.4) / L, 0.001, 0.999);
      const fRear = clamp((v.s - 5.7) / L, 0.001, 0.999);
      samplePtsMeters(rd.pts, fFront, false, v.articFront);
      samplePtsMeters(rd.pts, fRear, false, v.articRear);
      if (totalLatM) {
        v.articFront.xM += v.articFront.tyM * totalLatM;
        v.articFront.yM -= v.articFront.txM * totalLatM;
        v.articRear.xM += v.articRear.tyM * totalLatM;
        v.articRear.yM -= v.articRear.txM * totalLatM;
      }
    }
  }

  function updateFeederMeters(fv) {
    const fd = feederDefs[fv.feederIdx];
    if (!fd || fd.pts.length < 2) return;
    const rawFrac = fd.entryAtStart ? fv.distFrac : (1.0 - fv.distFrac);
    const movingInc = (fv.state === 'outbound_feeder' || fv.state === 'curb_pause')
      ? fd.entryAtStart
      : !fd.entryAtStart;
    samplePtsMeters(fd.pts, clamp(rawFrac, 0.01, 0.99), !movingInc, fv);
  }

  function cyclistShoulderM(rd, cyc) {
    const base = rd.kind === 'seestrasse'
      ? 1.95
      : (rd.kind === 'viaduct' ? 1.88 : 1.85);
    return base + Math.max(0, cyc.latOffset || 0) * 0.20;
  }

  function updateCyclistMeters(cyc, rd) {
    const L = rd.length_m;
    const frac = (((cyc.s % L) + L) % L) / L;
    samplePtsMeters(rd.pts, frac, false, cyc);
    // Offset cyclists onto outer right-hand Swiss Radstreifen shoulder (starboard normal: tyM, -txM)
    const shoulderM = cyclistShoulderM(rd, cyc);
    cyc.xM += cyc.tyM * shoulderM;
    cyc.yM -= cyc.txM * shoulderM;
  }

  function rebuildSpatialGrid(includePedsAndCyclists) {
    spatialGrid.clear();
    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      const vehs = lane.vehicles;
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i];
        spatialGrid.insert(v.id, v.xM, v.yM, 0.5 * v.lengthM + 1.5, 'veh', v);
      }
    }
    for (let i = 0; i < feederVehicles.length; i++) {
      const fv = feederVehicles[i];
      spatialGrid.insert(fv.id, fv.xM, fv.yM, 0.5 * fv.lengthM + 1.5, 'veh', fv);
    }
    for (let i = 0; i < postalVehicles.length; i++) {
      const pv = postalVehicles[i];
      if (!pv.active) continue;
      spatialGrid.insert(pv.id, pv.xM, pv.yM, 0.5 * pv.lengthM + 1.5, 'veh', pv);
    }
    for (let i = 0; i < citizenCars.length; i++) {
      const cc = citizenCars[i];
      if (!cc.active) continue;
      spatialGrid.insert(cc.id, cc.xM, cc.yM, 0.5 * cc.lengthM + 1.5, 'veh', cc);
    }
    for (let i = 0; i < externalVehicles.length; i++) {
      const ev = externalVehicles[i];
      if (!ev || !Number.isFinite(ev.xM) || !Number.isFinite(ev.yM)) continue;
      spatialGrid.insert(ev.id, ev.xM, ev.yM, 0.5 * (ev.lengthM || 6.0) + 1.5, 'veh', ev);
    }
    if (includePedsAndCyclists) {
      for (let i = 0; i < cyclists.length; i++) {
        const cyc = cyclists[i];
        spatialGrid.insert(cyc.id, cyc.xM, cyc.yM, 1.0, 'cyclist', cyc);
      }
      for (let i = 0; i < citizenBikes.length; i++) {
        const cb = citizenBikes[i];
        if (!cb.active) continue;
        spatialGrid.insert(cb.id, cb.xM, cb.yM, 1.0, 'cyclist', cb);
      }
      if (Array.isArray(externalPedestrians)) {
        for (let i = 0; i < externalPedestrians.length; i++) {
          const p = externalPedestrians[i];
          if (!p || p.onElevatedDeck) continue;
          if (
            p.state === 'in_transit' || p.state === 'boarding' || p.state === 'alighting'
            || p.state === 'queue_rail' || p.state === 'walk_footbridge'
            || p.state === 'queue_pier' || p.state === 'walk_pier_deck' || p.state === 'walk_gangplank'
            || p.state === 'cw_stroll' || p.state === 'curb_wait'
          ) {
            continue;
          }
          // the same list goes into several grids per frame: one entry per person, brought up to date
          const e = pedEntries[i] || (pedEntries[i] = { id: null, xM: 0, yM: 0, state: '' });
          uvToMeters(p.u, p.v, e);
          e.id = p.id;
          e.state = p.state;
          spatialGrid.insert(p.id, e.xM, e.yM, 0.65, 'ped', e);
        }
      } else if (!useExternalCrosswalks) {
        for (let i = 0; i < crosswalkDefs.length; i++) {
          const def = crosswalkDefs[i];
          const st = crosswalkStates[i];
          if (!st || !st.occupied) continue;
          spatialGrid.insert(`cw_ped:${def.id}`, def.xM, def.yM, 1.2, 'ped', { id: `cw_ped:${def.id}`, xM: def.xM, yM: def.yM, state: 'crossing_cw' });
        }
      }
    }
  }

  function makeBusEntity(rd, laneStopsM, bIdx, activeBuses, tStart, profile, spec) {
    const isArtic = spec
      ? (spec.vehicleType === 'bus_artic')
      : (rd.kind === 'seestrasse');
    const routeNum = (spec && spec.line) ? String(spec.line) : (rd.kind === 'seestrasse' ? '161' : '165');
    const schedSt = evalBusScheduleState(rd, bIdx, tStart, Math.max(1, activeBuses));
    const startFrac = (schedSt.frac >= 0.01 && schedSt.frac <= 0.99)
      ? schedSt.frac
      : (((rd.phase || 0) + bIdx / Math.max(1, activeBuses)) % 1 + 1) % 1;
    const startS = clamp(startFrac * rd.length_m, 10, rd.length_m - 10);
    const vFree = Math.max(2.0, rd.speed_mps * 0.88 * profile.speedFactor);

    let stopsM = laneStopsM;
    if (spec && Array.isArray(spec.stops) && spec.stops.length > 0) {
      const specStops = spec.stops
        .filter((st) => (!st.roadId || st.roadId === rd.id) && typeof st.frac === 'number' && st.frac > 0.01 && st.frac < 0.99)
        .map((st, sIdx) => ({
          idx: sIdx,
          frac: st.frac,
          sM: st.frac * rd.length_m,
          dwellSec: (typeof st.dwellSec === 'number' && st.dwellSec > 0) ? Math.min(6.5, st.dwellSec) : 3.2,
        }))
        .sort((a, b) => a.sM - b.sM);
      if (specStops.length > 0) stopsM = specStops;
    }

    let nextStopIdx = 0;
    for (let k = 0; k < stopsM.length; k++) {
      if (stopsM[k].sM > startS + 2.0) {
        nextStopIdx = k;
        break;
      }
      if (k === stopsM.length - 1) nextStopIdx = 0;
    }

    const busLabel = (spec && spec.name)
      ? (spec.name.includes('ZVV') ? spec.name : `ZVV Bus ${routeNum} · ${spec.name}`)
      : `ZVV Bus ${routeNum} · ${formatRoadName(rd)}`;

    const veh = {
      id: spec ? `bus:${spec.id}:${bIdx}` : `bus:${rd.id}:${bIdx}`,
      specId: spec ? spec.id : null,
      specSig: spec ? busRouteSpecSignature(spec) : null,
      kind: isArtic ? 'bus_artic' : 'bus',
      routeNum,
      busIdx: bIdx,
      roadId: rd.id,
      roadKind: rd.kind,
      priority: roadKindPriority(rd.kind),
      isMotorway: rd.kind === 'motorway',
      isFeeder: false,
      s: startS,
      v: schedSt.isDwelling ? 0 : vFree * Math.max(0.2, schedSt.speedRatio),
      a: 0,
      v0: vFree,
      lengthM: isArtic ? 19.0 : 12.0,
      aMax: isArtic ? 1.3 : 1.4,
      bComf: isArtic ? 2.4 : 2.5,
      bEmerg: 5.8,
      s0: isArtic ? 8.5 : 8.0,
      T: 1.5,
      stopsM,
      nextStopIdx,
      dwellTimer: schedSt.isDwelling ? Math.max(0.4, 3.2 * (1 - schedSt.dwellProgress)) : 0,
      departBlinkerTimer: 0,
      stopCooldown: 0,
      isDwelling: schedSt.isDwelling,
      dwellingStopIdx: schedSt.isDwelling ? schedSt.stopIdx : -1,
      pullInFrac: schedSt.isDwelling ? 1.0 : (1.0 - schedSt.speedRatio),
      braking: schedSt.isDwelling,
      yielding: false,
      blinker: schedSt.isDwelling ? 'hazard' : 'none',
      headlightDim: 1.0,
      tripLabel: busLabel,
      xM: 0,
      yM: 0,
      txM: 1,
      tyM: 0,
      u: 0.5,
      vCoord: 0.5,
      _pedHardStop: false,
    };
    updateVehicleMeters(veh, rd);
    return veh;
  }

  function findClearSOnLane(lane, desiredS, lengthM) {
    const L = lane.rd.length_m;
    let s = ((desiredS % L) + L) % L;
    const minNeed = lane.isMotorway ? 14.0 : 9.0;
    for (let tries = 0; tries < 24; tries++) {
      let conflict = false;
      for (let i = 0; i < lane.vehicles.length; i++) {
        const other = lane.vehicles[i];
        let d = Math.abs(s - other.s);
        d = Math.min(d, L - d);
        if (d < 0.5 * (lengthM + other.lengthM) + minNeed) {
          s = (s + 0.5 * (lengthM + other.lengthM) + minNeed + 4.0) % L;
          conflict = true;
          break;
        }
      }
      if (!conflict) break;
    }
    return s;
  }

  function resolve2DOverlapsPostStep() {
    for (let pass = 0; pass < 6; pass++) {
      // Refresh positions
      for (let li = 0; li < lanes.length; li++) {
        const lane = lanes[li];
        if (lane.isMotorway) continue;
        for (let i = 0; i < lane.vehicles.length; i++) {
          updateVehicleMeters(lane.vehicles[i], lane.rd);
        }
      }
      for (let i = 0; i < feederVehicles.length; i++) {
        updateFeederMeters(feederVehicles[i]);
      }
      rebuildSpatialGrid(false);

      let anyPushed = false;
      for (let li = 0; li < lanes.length; li++) {
        const lane = lanes[li];
        if (lane.isMotorway) continue;
        const L = lane.rd.length_m;
        const vehs = lane.vehicles;
        for (let i = 0; i < vehs.length; i++) {
          const me = vehs[i];
          spatialGrid.queryRadius(me.xM, me.yM, 0.5 * me.lengthM + 12.5, 'veh', queryBuf);
          for (let q = 0; q < queryBuf.length; q++) {
            const other = queryBuf[q].data;
            if (!other || other === me || other.roadId === me.roadId || other.isMotorway) continue;
            const ov = checkVehicleOBBOverlap(me, other);
            if (!ov) continue;

            // Decide which vehicle should resolve the overlap without symmetric deadlocks:
            // 1. Feeders & postal vans yield to main-road vehicles.
            // 2. Citizen cars handle their own car-following; main-lane vehicles only back up minimally if behind.
            // 3. If strictly one vehicle has the other ahead (fwd > 0.25), that trailing vehicle backs up.
            // 4. Otherwise break symmetry by priority then id.
            const fwdB = (me.xM - other.xM) * other.txM + (me.yM - other.yM) * other.tyM;
            let meShouldBackUp = false;
            if (other.isFeeder || other.isPostal) {
              meShouldBackUp = false;
            } else if (other.isCitizen) {
              const meIsBus = me.kind === 'bus' || me.kind === 'bus_artic';
              meShouldBackUp = !meIsBus && ov.fwdA > 0.25 && fwdB <= 0.25;
            } else if (!checkVehicleOBBOverlap(other, me)) {
              meShouldBackUp = true;
            } else if (ov.fwdA > 0.25 && fwdB <= 0.25) {
              meShouldBackUp = true;
            } else if (fwdB > 0.25 && ov.fwdA <= 0.25) {
              meShouldBackUp = false;
            } else if (me.priority !== other.priority) {
              meShouldBackUp = me.priority < other.priority;
            } else {
              meShouldBackUp = me.id > other.id;
            }

            if (meShouldBackUp) {
              // If overtaking into opposing lane caused the overlap, snap lateral offset back first
              if (me.overtakeOffsetM && Math.abs(me.overtakeOffsetM) > 0.05) {
                me.overtakeOffsetM = 0;
                me.overtakeState = 'none';
                me.overtakeYaw = 0;
                updateVehicleMeters(me, lane.rd);
                if (!checkVehicleOBBOverlap(me, other)) {
                  anyPushed = true;
                  continue;
                }
              }
              const pushSign = ov.fwdA < -0.25 ? 1 : -1;
              const pushM = Math.min(3.0, Math.max(0.4, ov.depth + 0.35));
              me.s = (((me.s + pushSign * pushM) % L) + L) % L;
              me.v = Math.min(me.v, (other.v || 0) * 0.5);
              if (me.v < 0.1) me.v = 0;
              me.yielding = true;
              me.braking = true;
              updateVehicleMeters(me, lane.rd);
              anyPushed = true;
            }
          }
        }
      }

      // Re-enforce 1D same-lane bumper clearance if any vehicle was pushed back
      if (anyPushed) {
        for (let li = 0; li < lanes.length; li++) {
          const lane = lanes[li];
          if (lane.isMotorway || lane.vehicles.length < 2) continue;
          const L = lane.rd.length_m;
          const vehs = lane.vehicles;
          vehs.sort((a, b) => a.s - b.s);
          const N = vehs.length;
          for (let i = N - 1; i >= 0; i--) {
            const me = vehs[i];
            const j = (i + 1) % N;
            const leader = vehs[j];
            const rawDs = j > i ? (leader.s - me.s) : (L - me.s + leader.s);
            const minCenter = 0.5 * (leader.lengthM + me.lengthM) + 2.5;
            if (rawDs < minCenter) {
              me.s = (((me.s - (minCenter - rawDs)) % L) + L) % L;
              me.v = Math.min(me.v, leader.v * 0.8);
              if (me.v < 0.1) me.v = 0;
              updateVehicleMeters(me, lane.rd);
            }
          }
        }
      }

      // Feeder van 2D clearance clamp (against other vehicles AND pedestrians)
      rebuildSpatialGrid(true);
      for (let i = 0; i < feederVehicles.length; i++) {
        const fv = feederVehicles[i];
        const fd = feederDefs[fv.feederIdx];
        if (!fd) continue;
        spatialGrid.queryRadius(fv.xM, fv.yM, 14.0, 'veh', queryBuf);
        for (let q = 0; q < queryBuf.length; q++) {
          const other = queryBuf[q].data;
          if (!other || other === fv || other.isMotorway) continue;
          const ov = checkVehicleOBBOverlap(fv, other);
          if (!ov) continue;
          const pushFrac = Math.max(0.03, (ov.depth + 1.5) / Math.max(25, fd.lengthM));
          const minFeederFrac = Math.max(0.08, 8.5 / Math.max(25, fd.lengthM));
          fv.distFrac = clamp(fv.distFrac + pushFrac, minFeederFrac, 0.92);
          fv.v = 0;
          fv.braking = true;
          fv.yielding = true;
          updateFeederMeters(fv);
          anyPushed = true;
        }
        spatialGrid.queryRadius(fv.xM, fv.yM, 0.5 * fv.lengthM + 2.2, 'ped', queryBuf);
        for (let q = 0; q < queryBuf.length; q++) {
          const ped = queryBuf[q].data;
          if (!ped) continue;
          const dx = ped.xM - fv.xM;
          const dy = ped.yM - fv.yM;
          const fwd = dx * fv.txM + dy * fv.tyM;
          const lat = Math.abs(-dx * fv.tyM + dy * fv.txM);
          if (Math.abs(fwd) < 0.5 * fv.lengthM + 0.5 && lat < 1.35) {
            const origFrac = fv.distFrac;
            const stepM = 0.5 * fv.lengthM + Math.abs(fwd) + 1.8;
            const deltaFrac = stepM / Math.max(15, fd.lengthM);
            const minFeederFrac = Math.max(0.08, 8.5 / Math.max(25, fd.lengthM));
            // Prefer backing away from the main-road junction (+deltaFrac, +2*deltaFrac) before moving toward it (-deltaFrac)
            const cands = [
              clamp(origFrac + deltaFrac, minFeederFrac, 0.92),
              clamp(origFrac + 2 * deltaFrac, minFeederFrac, 0.92),
              clamp(origFrac - deltaFrac, minFeederFrac, 0.92),
              clamp(origFrac - 2 * deltaFrac, minFeederFrac, 0.92),
            ];
            let bestFrac = cands[0];
            let bestClear = false;
            for (let ci = 0; ci < cands.length; ci++) {
              fv.distFrac = cands[ci];
              updateFeederMeters(fv);
              let allClear = true;
              for (let pq = 0; pq < queryBuf.length; pq++) {
                const otherPed = queryBuf[pq].data;
                if (!otherPed) continue;
                const cdx = otherPed.xM - fv.xM;
                const cdy = otherPed.yM - fv.yM;
                const cfwd = Math.abs(cdx * fv.txM + cdy * fv.tyM);
                const clat = Math.abs(-cdx * fv.tyM + cdy * fv.txM);
                if (cfwd < 0.5 * fv.lengthM + 0.5 && clat < 1.35) {
                  allClear = false;
                  break;
                }
              }
              if (allClear) {
                bestFrac = cands[ci];
                bestClear = true;
                break;
              }
            }
            fv.distFrac = bestClear ? bestFrac : cands[0];
            fv.v = 0;
            fv.braking = true;
            fv.yielding = true;
            updateFeederMeters(fv);
            anyPushed = true;
            break;
          }
        }
      }

      // Main-lane 2D pedestrian clearance guard (prevents transient wrap/push-back overlaps)
      for (let li = 0; li < lanes.length; li++) {
        const lane = lanes[li];
        if (lane.isMotorway) continue;
        const L = lane.rd.length_m;
        const vehs = lane.vehicles;
        for (let i = 0; i < vehs.length; i++) {
          const me = vehs[i];
          spatialGrid.queryRadius(me.xM, me.yM, 0.5 * me.lengthM + 2.0, 'ped', queryBuf);
          for (let q = 0; q < queryBuf.length; q++) {
            const ped = queryBuf[q].data;
            if (!ped) continue;
            const dx = ped.xM - me.xM;
            const dy = ped.yM - me.yM;
            const fwd = dx * me.txM + dy * me.tyM;
            const lat = Math.abs(-dx * me.tyM + dy * me.txM);
            if (Math.abs(fwd) < 0.5 * me.lengthM + 0.15 && lat < 0.98) {
              if (fwd >= 0) {
                const backM = (0.5 * me.lengthM + 0.35) - fwd;
                me.s = (((me.s - backM) % L) + L) % L;
              } else {
                const fwdM = (0.5 * me.lengthM + 0.35) + fwd;
                me.s = (((me.s + fwdM) % L) + L) % L;
              }
              me.v = 0;
              me.braking = true;
              me.yielding = true;
              updateVehicleMeters(me, lane.rd);
              anyPushed = true;
              break;
            }
          }
        }
      }

      // Citizen cars 2D clearance guard (gentle yield only; syncCitizenVehicles handles smooth IDM)
      if (citizenCars.length > 0) {
        if (anyPushed) rebuildSpatialGrid(true);
        for (let i = 0; i < citizenCars.length; i++) {
          const cc = citizenCars[i];
          if (!cc.active) continue;
          let collided = false;
          spatialGrid.queryRadius(cc.xM, cc.yM, 0.5 * cc.lengthM + 12.0, 'veh', queryBuf);
          for (let q = 0; q < queryBuf.length; q++) {
            const other = queryBuf[q].data;
            if (!other || other === cc || other.isMotorway) continue;
            if (checkVehicleOBBOverlap(cc, other)) {
              collided = true;
              break;
            }
          }
          if (collided) {
            // Hold smoothly in place (never blink invisible via cc.active = false)
            cc.yielding = true;
            cc.braking = true;
            cc.v = 0;
            const cst = citizenCarState.get(cc.id);
            if (cst) cst.v = 0;
            anyPushed = true;
          }
        }
      }

      // Citizen bikes & built-in road cyclists 2D clearance guard
      if (citizenBikes.length > 0 || cyclists.length > 0) {
        if (anyPushed) rebuildSpatialGrid(true);
        for (let i = 0; i < citizenBikes.length; i++) {
          const cb = citizenBikes[i];
          if (!cb.active) continue;
          let hit = false;
          spatialGrid.queryRadius(cb.xM, cb.yM, 12.0, 'veh', queryBuf);
          for (let q = 0; q < queryBuf.length; q++) {
            const v = queryBuf[q].data;
            if (!v || v.isMotorway) continue;
            const dx = cb.xM - v.xM;
            const dy = cb.yM - v.yM;
            const fwd = Math.abs(dx * v.txM + dy * v.tyM);
            const lat = Math.abs(-dx * v.tyM + dy * v.txM);
            if (fwd < 0.5 * v.lengthM + 0.45 && lat < 1.18) {
              hit = true;
              break;
            }
          }
          if (hit) {
            const origX = cb.xM;
            const origY = cb.yM;
            cb.xM = origX + cb.tyM * 2.0;
            cb.yM = origY - cb.txM * 2.0;
            if (has2DCollision(cb, true, false)) {
              cb.xM = origX;
              cb.yM = origY;
              cb.yielding = true;
            } else {
              const nudgedUv = metersToUv(cb.xM, cb.yM);
              cb.u = nudgedUv.u;
              cb.vCoord = nudgedUv.v;
              cb.yielding = true;
            }
            anyPushed = true;
          }
        }
        for (let i = 0; i < cyclists.length; i++) {
          const cyc = cyclists[i];
          const lane = lanes[cyc.laneIdx];
          if (!lane || lane.isMotorway) continue;
          const L = lane.rd.length_m;
          spatialGrid.queryRadius(cyc.xM, cyc.yM, 12.0, 'veh', queryBuf);
          for (let q = 0; q < queryBuf.length; q++) {
            const v = queryBuf[q].data;
            if (!v || v.isMotorway) continue;
            const dx = cyc.xM - v.xM;
            const dy = cyc.yM - v.yM;
            const fwd = Math.abs(dx * v.txM + dy * v.tyM);
            const lat = Math.abs(-dx * v.tyM + dy * v.txM);
            if (fwd < 0.5 * v.lengthM + 0.45 && lat < 1.18) {
              cyc.s = (((cyc.s - (0.5 * v.lengthM + 2.5)) % L) + L) % L;
              updateCyclistMeters(cyc, lane.rd);
              anyPushed = true;
              break;
            }
          }
        }
      }

      if (!anyPushed) break;

      // Re-enforce 1D same-lane non-overlap clamp after any 2D push-back
      for (let li = 0; li < lanes.length; li++) {
        const lane = lanes[li];
        if (lane.isMotorway) continue;
        const L = lane.rd.length_m;
        const vehs = lane.vehicles;
        const N = vehs.length;
        if (N <= 1) continue;
        vehs.sort((a, b) => a.s - b.s);
        const minHardGap = 2.0;
        for (let i = N - 1; i >= 0; i--) {
          const me = vehs[i];
          const j = (i + 1) % N;
          const leader = vehs[j];
          const rawDs = j > i ? (leader.s - me.s) : (L - me.s + leader.s);
          const minCenter = 0.5 * (leader.lengthM + me.lengthM) + minHardGap;
          if (rawDs < minCenter) {
            me.s = (((me.s - (minCenter - rawDs)) % L) + L) % L;
            me.v = Math.min(me.v, leader.v * 0.9);
            if (me.v < 0.05) me.v = 0;
            updateVehicleMeters(me, lane.rd);
          }
        }
        vehs.sort((a, b) => a.s - b.s);
      }
    }
  }

  function resetState(mode, tStart) {
    currentMode = mode;
    simTime = tStart;
    subStepRem = 0;
    overtakesCompleted = 0;
    lastClockWeekSec = null;
    seestrasseTransitInitialized = false;
    postalVehicles = [];
    citizenCarState.clear();
    postalVehState.clear();
    const profile = getDiurnalProfile(mode);
    const rootRng = createRng(`kilchberg-sim-v8:${mode}:${Math.round(tStart * 100)}`);

    for (let i = 0; i < junctionDefs.length; i++) {
      junctionDefs[i].holderId = null;
      junctionDefs[i].holderRoadId = null;
      junctionDefs[i].holderRoadKind = null;
      junctionDefs[i].holdTime = 0;
      junctionDefs[i].skipId = null;
    }

    crosswalkStates = crosswalkDefs.map((cw) => ({
      id: cw.id,
      occupied: false,
      progress: 0,
      walkerCount: 1,
      dir: (cw.idx % 2 === 0) ? 1 : -1,
    }));

    // Group busRouteSpecs by resolved roadId (scanning all corridorSegments + graceful fallback)
    const specsByRoad = new Map();
    if (Array.isArray(busRouteSpecs) && busRouteSpecs.length > 0) {
      const defaultRoad = roadById.has('seestrasse_sb')
        ? 'seestrasse_sb'
        : ((roads.find((r) => r.kind !== 'motorway' && activeBusCountForRoad(r, 'day') > 0) || roads.find((r) => r.kind !== 'motorway') || roads[0] || {}).id || null);
      for (let i = 0; i < busRouteSpecs.length; i++) {
        const sp = busRouteSpecs[i];
        let targetRoadId = null;
        if (Array.isArray(sp.corridorSegments)) {
          for (let si = 0; si < sp.corridorSegments.length; si++) {
            const seg = sp.corridorSegments[si];
            if (seg && seg.roadId && roadById.has(seg.roadId)) {
              targetRoadId = seg.roadId;
              break;
            }
          }
        }
        if (!targetRoadId) targetRoadId = defaultRoad;
        if (!targetRoadId) continue;
        if (!specsByRoad.has(targetRoadId)) specsByRoad.set(targetRoadId, []);
        specsByRoad.get(targetRoadId).push(sp);
      }
    }

    laneById = new Map();
    lanes = roads.map((rd, rIdx) => {
      const laneRng = rootRng.fork(`lane:${rd.id}`);
      const isMotorway = rd.kind === 'motorway';
      const isLine161 = rd.kind === 'seestrasse';
      const rawCars = rd.car_count || 4;
      const activeCars = Math.max(
        isMotorway ? 4 : 2,
        Math.round(rawCars * profile.carFactor),
      );
      const stopsM = (rd.stops || [])
        .filter((f) => typeof f === 'number' && f > 0.01 && f < 0.99)
        .map((f, sIdx) => ({ idx: sIdx, frac: f, sM: f * rd.length_m, dwellSec: 3.2 }))
        .sort((a, b) => a.sM - b.sM);

      const vehicles = [];
      const laneObj = {
        rd,
        rIdx,
        isMotorway,
        isLine161,
        priority: roadKindPriority(rd.kind),
        stopsM,
        crosswalks: laneCrosswalks.get(rd.id) || [],
        junctions: laneJunctions.get(rd.id) || [],
        vehicles,
      };

      // 1. Seed ZVV buses (spec-driven if busRouteSpecs is active, else legacy animData.roads)
      if (Array.isArray(busRouteSpecs) && busRouteSpecs.length > 0) {
        const rSpecs = specsByRoad.get(rd.id) || [];
        for (let si = 0; si < rSpecs.length; si++) {
          const sp = rSpecs[si];
          const tt = sp.timetable || {};
          if (profile.busMode === 'night' && tt.nightActive === false) continue;
          const nBuses = activeBusCountForRoad(rd, profile.busMode) || 1;
          for (let bIdx = 0; bIdx < nBuses; bIdx++) {
            const bus = makeBusEntity(rd, stopsM, bIdx, nBuses, tStart, profile, sp);
            bus.s = findClearSOnLane(laneObj, bus.s, bus.lengthM);
            updateVehicleMeters(bus, rd);
            vehicles.push(bus);
          }
        }
      } else {
        const activeBuses = activeBusCountForRoad(rd, profile.busMode);
        for (let bIdx = 0; bIdx < activeBuses; bIdx++) {
          const bus = makeBusEntity(rd, stopsM, bIdx, activeBuses, tStart, profile, null);
          vehicles.push(bus);
        }
      }

      // 2. Seed cars & vans with guaranteed safe initial spacing around buses
      const spacing = rd.length_m / Math.max(1, activeCars);
      const busCountOnLane = vehicles.length;
      for (let cIdx = 0; cIdx < activeCars; cIdx++) {
        const colorIdx = (busCountOnLane + cIdx) + rIdx * 3;
        const isVan = isVanColorIdx(colorIdx);
        const lenM = isVan ? 5.8 : 4.6;
        const jitterM = laneRng.range(-spacing * 0.22, spacing * 0.22);
        let s = (((((rd.phase || 0) * rd.length_m) + (cIdx + 0.35) * spacing + jitterM) % rd.length_m) + rd.length_m) % rd.length_m;
        s = findClearSOnLane(laneObj, s, lenM);

        const speedVar = laneRng.range(0.88, 1.08);
        const baseRoadSpeed = rd.speed_mps * (busCountOnLane > 0 ? 0.90 : 0.98);
        const v0 = Math.max(3.5, baseRoadSpeed * speedVar * profile.speedFactor);
        const car = {
          id: `car:${rd.id}:${cIdx}`,
          kind: isVan ? 'van' : 'car',
          colorIdx,
          roadId: rd.id,
          roadKind: rd.kind,
          priority: roadKindPriority(rd.kind),
          isMotorway,
          isFeeder: false,
          s,
          v: v0 * 0.82,
          a: 0,
          v0,
          lengthM: lenM,
          aMax: isVan ? 1.9 : 2.1,
          bComf: 2.8,
          bEmerg: 6.5,
          s0: isMotorway ? 18.0 : 8.0,
          T: isMotorway ? 1.6 : 1.4,
          isDwelling: false,
          braking: false,
          yielding: false,
          blinker: 'none',
          headlightDim: 1.0,
          overtakeOffsetM: 0,
          overtakeState: 'none',
          overtakeTargetId: null,
          overtakeYaw: 0,
          tripLabel: vehicleLabelForColor(colorIdx, formatRoadName(rd)),
          xM: 0,
          yM: 0,
          txM: 1,
          tyM: 0,
          u: 0.5,
          vCoord: 0.5,
          _pedHardStop: false,
        };
        updateVehicleMeters(car, rd);
        vehicles.push(car);
      }

      vehicles.sort((a, b) => a.s - b.s);
      laneById.set(rd.id, laneObj);
      return laneObj;
    });

    // 3. Seed feeder-street local trips & Swiss delivery vans
    feederVehicles = [];
    if (feederDefs.length > 0) {
      const fRng = rootRng.fork('feeders');
      const nFeed = Math.min(profile.feederCount, feederDefs.length);
      const schoorenIdx = feederDefs.findIndex((f) => f.id === 'feeder_schoorenstrasse');
      const assignedFeeders = [];
      if (schoorenIdx >= 0) assignedFeeders.push(schoorenIdx);
      for (let i = 0; i < feederDefs.length && assignedFeeders.length < nFeed; i++) {
        if (!assignedFeeders.includes(i)) assignedFeeders.push(i);
      }
      const deliveryColors = [7, 4, 9, 11, 0, 2];
      const nightColors = [0, 2, 5, 6];

      for (let i = 0; i < assignedFeeders.length; i++) {
        const fIdx = assignedFeeders[i];
        const fd = feederDefs[fIdx];
        // No Swiss shop deliveries on Sundays (Ruhetag; live/manual clocks only)
        const sundayRest = !!(lastClockSnap && lastClockSnap.clockMode !== 'deterministic' && lastClockSnap.dayOfWeek === 0);
        const colorIdx = (profile.deliveryActive && !sundayRest)
          ? deliveryColors[i % deliveryColors.length]
          : nightColors[i % nightColors.length];
        const curbFrac = fRng.range(0.48, 0.80);
        const startPhase = fRng.next();
        let state = 'outbound_feeder';
        let distFrac = 0.10;
        let timer = 0;
        if (startPhase < 0.35) {
          state = 'outbound_feeder';
          distFrac = fRng.range(0.10, curbFrac * 0.9);
        } else if (startPhase < 0.65) {
          state = 'curb_pause';
          distFrac = curbFrac;
          timer = fRng.range(2.0, 8.0);
        } else if (startPhase < 0.90) {
          state = 'inbound_feeder';
          distFrac = fRng.range(0.14, curbFrac);
        } else {
          state = 'junction_wait';
          distFrac = 0.08;
          timer = fRng.range(0.6, 2.2);
        }
        const fv = {
          id: `feeder:${fd.id}:${i}`,
          feederIdx: fIdx,
          roadId: fd.id,
          roadKind: 'feeder',
          priority: 0,
          isMotorway: false,
          isFeeder: true,
          lengthM: 5.4,
          colorIdx,
          state,
          distFrac,
          curbFrac,
          timer,
          waitElapsed: 0,
          speedMps: 5.6 * profile.speedFactor,
          v: (state === 'curb_pause' || state === 'junction_wait') ? 0 : 5.6 * profile.speedFactor,
          braking: (state === 'curb_pause' || state === 'junction_wait'),
          yielding: state === 'junction_wait',
          blinker: state === 'curb_pause' ? 'hazard' : 'none',
          headlightDim: 1.0,
          tripLabel: `${vehicleLabelForColor(colorIdx, fd.name)} → ${fd.name}`,
          xM: 0,
          yM: 0,
          txM: 1,
          tyM: 0,
          u: 0.5,
          vCoord: 0.5,
        };
        updateFeederMeters(fv);
        feederVehicles.push(fv);
      }
    }

    // 4. Seed grade-aware cyclist pace groups (non-motorway roads only)
    cyclists = [];
    const cRng = rootRng.fork('cyclists');
    for (const lane of lanes) {
      if (lane.isMotorway) continue;
      const baseCount = lane.rd.kind === 'seestrasse' ? 7 : 6;
      const weatherMul = weatherClass === 'snow' ? 0 : (weatherClass === 'rain' ? 0.4 : 1);
      const targetCount = weatherMul > 0 ? Math.max(1, Math.round(baseCount * profile.cyclistFactor * weatherMul)) : 0;
      let created = 0;
      let groupIdx = 0;
      while (created < targetCount) {
        const groupSize = (targetCount - created >= 2 && cRng.chance(0.55)) ? 2 : 1;
        const baseS = ((((lane.rd.phase || 0) * 0.7 + (groupIdx + 0.35) / Math.max(1, Math.ceil(targetCount / 1.5))) % 1) + 1) % 1 * lane.rd.length_m;
        const vBase = cRng.range(4.8, 5.6);
        for (let m = 0; m < groupSize; m++) {
          const s = ((baseS - m * 3.2) % lane.rd.length_m + lane.rd.length_m) % lane.rd.length_m;
          const cyc = {
            id: `cyc:${lane.rd.id}:${created}`,
            laneIdx: lane.rIdx,
            roadId: lane.rd.id,
            s,
            v: vBase,
            vBase,
            latOffset: m === 0 ? 0 : 0.35,
            colorIdx: created + lane.rIdx * 5,
            yielding: false,
            xM: 0,
            yM: 0,
            txM: 1,
            tyM: 0,
          };
          updateCyclistMeters(cyc, lane.rd);
          cyclists.push(cyc);
          created++;
        }
        groupIdx++;
      }
    }

    // Resolve any initial cross-corridor spawn overlaps across shared physical roads
    resolve2DOverlapsPostStep();
    initialized = true;
    refreshPositions(tStart);
  }

  function updateCrosswalkOccupancy(tNow) {
    const profile = getDiurnalProfile(currentMode);
    for (let i = 0; i < crosswalkDefs.length; i++) {
      const def = crosswalkDefs[i];
      const st = crosswalkStates[i];
      if (useExternalCrosswalks) {
        const occ = !!externalCrosswalkMap.get(def.id);
        st.occupied = occ;
        st.progress = occ ? ((tNow * 0.25 + i * 0.17) % 1) : 0;
        st.walkerCount = occ ? 1 : 0;
      } else {
        const effPeriod = def.period / Math.max(0.22, profile.crosswalkRate);
        const cyc = (((tNow + def.phaseOffset) % effPeriod) + effPeriod) % effPeriod;
        const activeDur = 4.5;
        if (cyc < activeDur) {
          st.occupied = true;
          st.progress = cyc / activeDur;
          st.walkerCount = (i % 3 === 0 && currentMode === 'day') ? 2 : 1;
        } else {
          st.occupied = false;
          st.progress = 0;
          st.walkerCount = 0;
        }
      }
    }
  }

  function updateJunctionReservations(dt) {
    const R_HOLD_EXIT = 13.5;
    const R_BOX = 10.0;
    for (let ji = 0; ji < junctionDefs.length; ji++) {
      const jc = junctionDefs[ji];
      if (jc.holderId) {
        jc.holdTime += dt;
        // Find holder in spatialGrid near junction
        spatialGrid.queryRadius(jc.xM, jc.yM, R_HOLD_EXIT + 14.0, 'veh', queryBuf);
        let holderVeh = null;
        for (let q = 0; q < queryBuf.length; q++) {
          if (queryBuf[q].id === jc.holderId) {
            holderVeh = queryBuf[q].data;
            break;
          }
        }
        if (!holderVeh) {
          jc.holderId = null;
          jc.holderRoadId = null;
          jc.holdTime = 0;
        } else {
          const dist = Math.hypot(holderVeh.xM - jc.xM, holderVeh.yM - jc.yM);
          jc.holderXM = holderVeh.xM;
          jc.holderYM = holderVeh.yM;
          jc.holderTxM = holderVeh.txM;
          jc.holderTyM = holderVeh.tyM;
          const exitRadius = R_HOLD_EXIT + 0.5 * (holderVeh.lengthM || 5.0);
          if (dist > exitRadius || (jc.holdTime > 5.0 && holderVeh.v < 0.25)) {
            jc.skipId = (jc.holdTime > 5.0 && holderVeh.v < 0.25) ? jc.holderId : null;
            jc.holderId = null;
            jc.holderRoadId = null;
            jc.holdTime = 0;
          }
        }
      }

      if (!jc.holderId) {
        spatialGrid.queryRadius(jc.xM, jc.yM, R_BOX, 'veh', queryBuf);
        let bestVeh = null;
        let bestScore = -Infinity;
        for (let q = 0; q < queryBuf.length; q++) {
          const v = queryBuf[q].data;
          if (!v || v.isMotorway) continue;
          if (jc.skipId && v.id === jc.skipId && queryBuf.length > 1) continue;
          const dist = Math.hypot(v.xM - jc.xM, v.yM - jc.yM);
          if (dist > R_BOX) continue;
          const score = v.priority * 10 - dist;
          if (score > bestScore) {
            bestScore = score;
            bestVeh = v;
          }
        }
        jc.skipId = null;
        if (bestVeh) {
          jc.holderId = bestVeh.id;
          jc.holderRoadId = bestVeh.roadId;
          jc.holderRoadKind = bestVeh.roadKind;
          jc.holderXM = bestVeh.xM;
          jc.holderYM = bestVeh.yM;
          jc.holderTxM = bestVeh.txM;
          jc.holderTyM = bestVeh.tyM;
          jc.holdTime = 0;
        }
      }
    }
  }

  function step(dt, externalCrosswalkOcc) {
    simTime += dt;
    if (externalCrosswalkOcc) {
      useExternalCrosswalks = true;
      externalCrosswalkMap.clear();
      if (externalCrosswalkOcc instanceof Set) {
        for (const id of externalCrosswalkOcc) externalCrosswalkMap.set(id, true);
      } else if (externalCrosswalkOcc instanceof Map) {
        for (const [k, v] of externalCrosswalkOcc.entries()) externalCrosswalkMap.set(k, !!v);
      } else if (typeof externalCrosswalkOcc === 'object') {
        for (const k of Object.keys(externalCrosswalkOcc)) externalCrosswalkMap.set(k, !!externalCrosswalkOcc[k]);
      }
    }

    updateCrosswalkOccupancy(simTime);
    dwellingStops.clear();

    // Snapshot previous-tick poses for C0-continuous 60fps+ sub-step interpolation,
    // update ground-plane 2D positions, and populate unified 2D spatial grid.
    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      for (let i = 0; i < lane.vehicles.length; i++) {
        const veh = lane.vehicles[i];
        if (!lane.isMotorway) {
          veh.prevS = veh.s;
          veh.prevPullInFrac = veh.pullInFrac || 0;
          veh.prevOvertakeOffsetM = veh.overtakeOffsetM || 0;
          veh.prevOvertakeYaw = veh.overtakeYaw || 0;
        }
        updateVehicleMeters(veh, lane.rd);
      }
    }
    for (let i = 0; i < feederVehicles.length; i++) {
      const fv = feederVehicles[i];
      fv.prevDistFrac = fv.distFrac;
      fv.prevState = fv.state;
      updateFeederMeters(fv);
    }
    for (let i = 0; i < cyclists.length; i++) {
      const cyc = cyclists[i];
      cyc.prevS = cyc.s;
      const lane = lanes[cyc.laneIdx];
      if (lane) updateCyclistMeters(cyc, lane.rd);
    }
    rebuildSpatialGrid(true);
    updateJunctionReservations(dt);

    // 1. Step all main road lanes (1D + 2D cross-corridor IDM + 6 junctions + bidirectional crosswalks + 2D ped/cyclist cone)
    for (const lane of lanes) {
      // A3 motorway uses 100% analytical 2-sub-lane flow (synced via syncA3MotorwayTraffic)
      if (lane.isMotorway) continue;
      const L = lane.rd.length_m;
      const vehs = lane.vehicles;
      const N = vehs.length;
      if (N === 0) continue;

      vehs.sort((a, b) => a.s - b.s);

      const nextA = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const me = vehs[i];
        const isBus = me.kind === 'bus' || me.kind === 'bus_artic';

        if (me.stopCooldown > 0) me.stopCooldown = Math.max(0, me.stopCooldown - dt);
        if (me.departBlinkerTimer > 0) me.departBlinkerTimer = Math.max(0, me.departBlinkerTimer - dt);

        me.yielding = false;
        me.blinker = 'none';
        me._pedHardStop = false;

        // Bus currently dwelling at a ZVV stop
        if (isBus && me.isDwelling) {
          me.dwellTimer -= dt;
          me.v = 0;
          me.a = 0;
          me.braking = true;
          me.blinker = 'hazard';
          me.pullInFrac = Math.min(1.0, me.pullInFrac + dt * 1.4);
          if (me.dwellingStopIdx >= 0) {
            dwellingStops.add(`${lane.rd.id}:${me.dwellingStopIdx}`);
          }
          const stopsArr = me.stopsM || lane.stopsM;
          if (me.dwellTimer <= 0) {
            me.isDwelling = false;
            me.dwellingStopIdx = -1;
            me.stopCooldown = 4.0;
            me.departBlinkerTimer = 2.2;
            if (stopsArr.length > 0) {
              me.nextStopIdx = (me.nextStopIdx + 1) % stopsArr.length;
            }
          }
          nextA[i] = 0;
          continue;
        }

        // Same-lane 1D IDM leader lookup
        const j = (i + 1) % N;
        const leader = vehs[j];
        let rawDs = j > i ? (leader.s - me.s) : (L - me.s + leader.s);
        if (N === 1) rawDs = 9999;
        const gap = rawDs - 0.5 * (leader.lengthM + me.lengthM);

        let aIDM;
        if (N === 1 || rawDs > 160.0) {
          aIDM = me.aMax * (1.0 - Math.pow(me.v / me.v0, 4));
        } else {
          const dv = me.v - leader.v;
          const sStar = me.s0 + Math.max(
            0,
            me.v * me.T + (me.v * dv) / (2.0 * Math.sqrt(me.aMax * me.bComf)),
          );
          const effGap = Math.max(0.5, gap);
          aIDM = me.aMax * (1.0 - Math.pow(me.v / me.v0, 4) - Math.pow(sStar / effGap, 2));
        }

        let aFinal = aIDM;

        // Virtual obstacle 1: Bus scheduled stop approach
        const busStops = isBus ? (me.stopsM || lane.stopsM) : null;
        if (isBus && busStops.length > 0 && me.stopCooldown <= 0) {
          const stopObj = busStops[me.nextStopIdx % busStops.length];
          let dStop = stopObj.sM - me.s;
          if (dStop < -L * 0.5) dStop += L;
          if (dStop >= -1.0 && dStop <= 48.0) {
            if (dStop <= 1.2 || (dStop <= 2.4 && me.v < 0.35)) {
              me.isDwelling = true;
              me.dwellTimer = stopObj.dwellSec || 3.2;
              me.dwellingStopIdx = stopObj.idx;
              me.v = 0;
              me.a = 0;
              me.braking = true;
              me.blinker = 'hazard';
              dwellingStops.add(`${lane.rd.id}:${stopObj.idx}`);
              nextA[i] = 0;
              continue;
            }
            const sStarStop = 0.4 + Math.max(0, me.v * 1.1 + (me.v * me.v) / (2.0 * Math.sqrt(me.aMax * me.bComf)));
            const aStop = me.aMax * (1.0 - Math.pow(me.v / me.v0, 4) - Math.pow(sStarStop / Math.max(0.5, dStop), 2));
            if (aStop < aFinal) aFinal = aStop;
            if (dStop < 35.0) {
              me.blinker = 'right';
              me.pullInFrac = Math.min(1.0, me.pullInFrac + dt * 0.7);
            }
          } else {
            me.pullInFrac = Math.max(0.0, me.pullInFrac - dt * 0.8);
          }
        } else if (isBus) {
          me.pullInFrac = Math.max(0.0, me.pullInFrac - dt * 0.8);
        }

        if (isBus && me.departBlinkerTimer > 0 && me.blinker === 'none') {
          me.blinker = 'left';
        }

        // Virtual obstacle 2: Bidirectional occupied zebra crosswalks (never stop ON TOP of zebra stripes!)
        if (!lane.isMotorway && lane.crosswalks.length > 0) {
          for (let k = 0; k < lane.crosswalks.length; k++) {
            const cwBind = lane.crosswalks[k];
            const cwSt = crosswalkStates[cwBind.cwIdx];
            if (!cwSt || !cwSt.occupied) continue;
            let dCw = cwBind.sM - (me.s + 0.5 * me.lengthM) - 3.6;
            if (dCw < -L * 0.5) dCw += L;
            // Only yield while still BEFORE the stop line (dCw > 0.4); if already entered, clear the crosswalk!
            if (dCw > 0.4 && dCw < 40.0) {
              let aCw;
              if (dCw <= 1.5) {
                aCw = -me.bEmerg;
                if (dCw <= 0.9 && me.v < 1.5) {
                  me._pedHardStop = true;
                }
              } else {
                const sStarCw = 2.4 + Math.max(0, me.v * 1.2 + (me.v * me.v) / (2.0 * Math.sqrt(me.aMax * me.bComf)));
                aCw = me.aMax * (1.0 - Math.pow(me.v / me.v0, 4) - Math.pow(sStarCw / Math.max(0.5, dCw), 2));
              }
              if (aCw < aFinal - 0.1) {
                aFinal = aCw;
                me.yielding = true;
              }
            }
          }
        }

        // Virtual obstacle 3: 6-Junction Conflict-Box Reservation
        if (!lane.isMotorway && lane.junctions.length > 0) {
          for (let k = 0; k < lane.junctions.length; k++) {
            const jLink = lane.junctions[k];
            const jc = junctionDefs[jLink.juncIdx];
            if (!jc) continue;
            let dJunc = jLink.sM - (me.s + 0.5 * me.lengthM) - 10.5;
            if (dJunc < -L * 0.5) dJunc += L;
            if (dJunc > -1.0 && dJunc < 32.0) {
              if (jc.holderId && jc.holderId !== me.id && jc.holderRoadId !== me.roadId) {
                // Check if holder is on a conflicting stream (not a parallel opposing lane with clearance)
                const hDot = me.txM * jc.holderTxM + me.tyM * jc.holderTyM;
                const hLat = Math.abs(-(jc.holderXM - me.xM) * me.tyM + (jc.holderYM - me.yM) * me.txM);
                const isOpposingParallel = hDot < -0.6 && hLat > 2.0 && jc.holderRoadKind === lane.rd.kind;
                if (!isOpposingParallel) {
                  let aJunc;
                  if (dJunc <= 1.2) {
                    aJunc = -me.bEmerg;
                  } else {
                    const sStarJ = 1.8 + Math.max(0, me.v * 1.1 + (me.v * me.v) / (2.0 * Math.sqrt(me.aMax * me.bComf)));
                    aJunc = me.aMax * (1.0 - Math.pow(me.v / me.v0, 4) - Math.pow(sStarJ / Math.max(0.5, dJunc), 2));
                  }
                  if (aJunc < aFinal) {
                    aFinal = aJunc;
                    me.yielding = true;
                  }
                }
              } else if (!jc.holderId && dJunc <= 2.5) {
                jc.holderId = me.id;
                jc.holderRoadId = me.roadId;
                jc.holderRoadKind = lane.rd.kind;
                jc.holderXM = me.xM;
                jc.holderYM = me.yM;
                jc.holderTxM = me.txM;
                jc.holderTyM = me.tyM;
                jc.holdTime = 0;
              }
            }
          }
        }

        // Virtual obstacle 4: 2D Cross-Lane Shared-Corridor & Crossing Vehicle Yielding
        if (!lane.isMotorway) {
          const meHalfW = vehicleHalfWidthM(me);
          spatialGrid.queryRadius(me.xM, me.yM, 0.5 * me.lengthM + 42.0, 'veh', queryBuf);
          for (let q = 0; q < queryBuf.length; q++) {
            const other = queryBuf[q].data;
            if (!other || other === me || other.roadId === me.roadId || other.isMotorway) continue;
            // For articulated buses, evaluate both front & rear rigid halves so trailing cars yield on curves
            const otherParts = (other.kind === 'bus_artic' && other.articFront && other.articRear)
              ? [other.articFront, other.articRear]
              : [other];
            const otherHalfW = vehicleHalfWidthM(other);
            const otherV = other.v || 0;
            for (let pi = 0; pi < otherParts.length; pi++) {
              const part = otherParts[pi];
              const dx = part.xM - me.xM;
              const dy = part.yM - me.yM;
              const fwd = dx * me.txM + dy * me.tyM;
              if (fwd <= 0) continue;
              const lat = Math.abs(-dx * me.tyM + dy * me.txM);
              const dot = me.txM * part.txM + me.tyM * part.tyM;

              if (dot > 0.65 && lat < meHalfW + otherHalfW + 0.85) {
                // Same-direction shared-corridor virtual IDM leader
                const crossGap = fwd - 0.5 * (me.lengthM + part.lengthM);
                let aCross;
                if (crossGap <= 2.4) {
                  aCross = -me.bEmerg;
                  if (crossGap <= 1.2 && me.v < 1.5) me._pedHardStop = true;
                } else {
                  const dv = me.v - otherV;
                  const s0Cross = Math.max(me.s0, 6.5);
                  const sStarC = s0Cross + Math.max(
                    0,
                    me.v * me.T + (me.v * dv) / (2.0 * Math.sqrt(me.aMax * me.bComf)),
                  );
                  aCross = me.aMax * (1.0 - Math.pow(me.v / me.v0, 4) - Math.pow(sStarC / Math.max(0.5, crossGap), 2));
                }
                if (aCross < aFinal) {
                  aFinal = aCross;
                  if (aCross < -0.4) me.yielding = true;
                }
              } else if (dot >= -0.50 && dot <= 0.65 && lat < 3.4 + otherHalfW && fwd < 0.5 * me.lengthM + 20.0) {
                // Crossing / merging vehicle ahead in our forward path — strict asymmetric tie-breaking
                // so two crossing vehicles NEVER deadlock each other!
                const otherFwd = -dx * part.txM - dy * part.tyM;
                const otherStoppedOutside = otherV < 0.25 && lat > meHalfW + otherHalfW + 0.35;
                let shouldYieldToOther = false;
                if (!otherStoppedOutside) {
                  if (other.priority !== me.priority) {
                    shouldYieldToOther = other.priority > me.priority;
                  } else if (otherFwd < fwd - 1.5) {
                    shouldYieldToOther = !other.isFeeder;
                  } else if (Math.abs(otherFwd - fwd) <= 1.5) {
                    shouldYieldToOther = !other.isFeeder && me.id > other.id;
                  }
                }
                if (shouldYieldToOther) {
                  const crossGap = fwd - 0.5 * me.lengthM - 0.5 * part.lengthM * Math.abs(dot) - otherHalfW - 1.4;
                  let aCross;
                  if (crossGap <= 1.6) {
                    aCross = -me.bEmerg;
                    if (crossGap <= 0.8 && me.v < 1.8) me._pedHardStop = true;
                  } else {
                    const sStarC = 2.0 + Math.max(0, me.v * 1.15 + (me.v * me.v) / (2.0 * Math.sqrt(me.aMax * me.bComf)));
                    aCross = me.aMax * (1.0 - Math.pow(me.v / me.v0, 4) - Math.pow(sStarC / Math.max(0.5, crossGap), 2));
                  }
                  if (aCross < aFinal) {
                    aFinal = aCross;
                    me.yielding = true;
                  }
                }
              } else if (dot < -0.50 && other.kind === 'bus_artic' && otherV > 0.5 && lat < meHalfW + otherHalfW - 0.15 && fwd < 0.5 * me.lengthM + 16.0) {
                // Moving 19 m articulated bus sweeping a tight hairpin curve: yield briefly while bus passes (never deadlocks since otherV > 0.5)
                const gap = fwd - 0.5 * (me.lengthM + part.lengthM) - 1.5;
                if (gap < 8.0) {
                  aFinal = Math.min(aFinal, gap <= 2.0 ? -me.bEmerg : -me.bComf);
                  me.yielding = true;
                }
              }
              // NOTE: Never mutually brake for normal opposing-lane cars (dot < -0.50);
              // Kilchberg's two-way lanes have >= 1.97 m separation, and overtaking vehicles abort back to lane.
            }
          }

          // Virtual obstacle 5: 2D Forward-Cone Pedestrian Braking (roadway-encroaching peds only; ignore off-curb sidewalk/bus-stop peds)
          spatialGrid.queryRadius(me.xM, me.yM, 0.5 * me.lengthM + 15.0, 'ped', queryBuf);
          for (let q = 0; q < queryBuf.length; q++) {
            const ped = queryBuf[q].data;
            if (!ped) continue;
            const pSt = ped.state;
            const dx = ped.xM - me.xM;
            const dy = ped.yM - me.yM;
            const fwd = dx * me.txM + dy * me.tyM;
            const lat = Math.abs(-dx * me.tyM + dy * me.txM);
            // Generous 1.35 m lateral yield for active zebra-crossing peds; tight 0.88 m lane-body check for other peds so sidewalk/footpath walkers never stall traffic
            const latThresh = pSt === 'crossing_cw' ? 1.35 : 0.88;
            if (lat >= latThresh) continue;
            const isAheadOfBumper = fwd > 0.5 * me.lengthM - 0.3;
            const isActiveInPath = pSt === 'crossing_cw' && fwd > -0.5 * me.lengthM + 0.5;
            if ((isAheadOfBumper || isActiveInPath) && fwd < 0.5 * me.lengthM + 14.0) {
              const distAhead = fwd - 0.5 * me.lengthM;
              let aPed;
              if (distAhead <= 1.8 && isAheadOfBumper) {
                aPed = -me.bEmerg;
                me._pedHardStop = true;
              } else {
                const sStarP = 1.6 + Math.max(0, me.v * 1.0 + (me.v * me.v) / (2.0 * Math.sqrt(me.aMax * me.bComf)));
                aPed = me.aMax * (1.0 - Math.pow(me.v / me.v0, 4) - Math.pow(sStarP / Math.max(0.4, distAhead - 0.9), 2));
              }
              if (aPed < aFinal) {
                aFinal = aPed;
                me.yielding = true;
              }
            }
          }

          // Virtual obstacle 6: Lane-Respecting Cyclist Overtaking (BOTH cars AND ZVV buses!)
          // Respects real opposing-lane width per road while giving clean passing clearance around right-edge cyclists:
          //   seestrasse (3.8 m opp sep): car -1.30 m / bus -0.95 m
          //   viaduct (2.6 m opp sep):    car -1.00 m / bus -0.80 m
          //   alte_landstrasse (2.2 m):   car -0.85 m / bus -0.70 m
          const maxOvertakeLat = lane.rd.kind === 'seestrasse'
            ? (isBus ? -0.95 : -1.30)
            : (lane.rd.kind === 'viaduct'
              ? (isBus ? -0.80 : -1.00)
              : (isBus ? -0.70 : -0.85));
          spatialGrid.queryRadius(me.xM, me.yM, 0.5 * me.lengthM + 18.0, 'cyclist', queryBuf);
          let passTargetCyc = null;
          let passTargetFwd = Infinity;
          let anyBlockingCyc = false;
          const prevLatOff = me.overtakeOffsetM || 0;
          const baseXM = me.xM - me.tyM * prevLatOff;
          const baseYM = me.yM + me.txM * prevLatOff;

          for (let q = 0; q < queryBuf.length; q++) {
            const cyc = queryBuf[q].data;
            if (!cyc) continue;
            const bdx = cyc.xM - baseXM;
            const bdy = cyc.yM - baseYM;
            const bFwd = bdx * me.txM + bdy * me.tyM;
            const bLatAbs = Math.abs(-bdx * me.tyM + bdy * me.txM);
            const dot = me.txM * cyc.txM + me.tyM * cyc.tyM;
            if (dot > 0.55 && bFwd > -0.5 * me.lengthM - 3.0 && bFwd < 0.5 * me.lengthM + 18.0 && bLatAbs < 2.40) {
              if (bFwd < passTargetFwd) {
                passTargetFwd = bFwd;
                passTargetCyc = cyc;
              }
            }
          }

          let oncomingClear = true;
          let oncomingDanger = false;
          const oppCheckDist = isBus ? 46.0 : 38.0;
          const oppDangerDist = isBus ? 26.0 : 22.0;
          if (passTargetCyc || (me.overtakeState && me.overtakeState !== 'none')) {
            spatialGrid.queryRadius(baseXM, baseYM, oppCheckDist + 6.0, 'veh', queryBuf);
            for (let q = 0; q < queryBuf.length; q++) {
              const other = queryBuf[q].data;
              if (!other || other === me || other.isMotorway) continue;
              const odx = other.xM - baseXM;
              const ody = other.yM - baseYM;
              const oFwd = odx * me.txM + ody * me.tyM;
              const oPort = -odx * me.tyM + ody * me.txM; // positive = left (port) of me
              const oDot = me.txM * other.txM + me.tyM * other.tyM;
              const otherHalfW = vehicleHalfWidthM(other);
              const corridorPortMax = Math.abs(maxOvertakeLat) + otherHalfW + 1.55;
              if (oDot < -0.45 && oFwd > -10.0 && oFwd < oppCheckDist && oPort > -0.25 && oPort < corridorPortMax) {
                oncomingClear = false;
                if (oFwd > -6.0 && oFwd < oppDangerDist) {
                  oncomingDanger = true;
                }
                break;
              }
              if (oDot >= -0.45 && oFwd > -6.0 && oFwd < 12.0 && oPort > 0.45 && oPort < Math.abs(maxOvertakeLat) + otherHalfW + 1.2) {
                oncomingClear = false;
                oncomingDanger = true;
                break;
              }
            }
          }

          let nearOccupiedCw = false;
          if (passTargetCyc && lane.crosswalks.length > 0) {
            for (let k = 0; k < lane.crosswalks.length; k++) {
              const cwBind = lane.crosswalks[k];
              const cwSt = crosswalkStates[cwBind.cwIdx];
              if (!cwSt || !cwSt.occupied) continue;
              let dcw = cwBind.sM - me.s;
              if (dcw < -L * 0.5) dcw += L;
              if (dcw > L * 0.5) dcw -= L;
              if (dcw > -3.0 && dcw < 16.0) {
                nearOccupiedCw = true;
                break;
              }
            }
          }

          let nearJunction = false;
          if (passTargetCyc && lane.junctions.length > 0) {
            for (let k = 0; k < lane.junctions.length; k++) {
              let dj = lane.junctions[k].sM - me.s;
              if (dj < -L * 0.5) dj += L;
              if (dj > L * 0.5) dj -= L;
              if (dj > -8.0 && dj < 18.0) {
                nearJunction = true;
                break;
              }
            }
          }

          // Brief yield cap (<= 1.5 s): if momentarily waiting for oncoming vehicle, allow gentle pass as soon as immediate danger clears
          if (passTargetCyc && !oncomingClear && !oncomingDanger && passTargetFwd > 0 && passTargetFwd < 0.5 * me.lengthM + 14.0) {
            me.cycYieldTimer = (me.cycYieldTimer || 0) + dt;
          } else if (!passTargetCyc || oncomingClear) {
            me.cycYieldTimer = Math.max(0, (me.cycYieldTimer || 0) - dt * 2.0);
          }
          const allowGentlePass = !oncomingDanger && (me.cycYieldTimer || 0) >= 1.5;
          const effOvertakeLat = (!oncomingClear && allowGentlePass) ? maxOvertakeLat * 0.72 : maxOvertakeLat;

          let targetLatM = 0;
          const otState = me.overtakeState || 'none';
          const canPassNow = !!(
            passTargetCyc
            && !me.yielding
            && !nearOccupiedCw
            && !nearJunction
            && (oncomingClear || allowGentlePass)
            && me.v0 > (passTargetCyc.v || 4.0) + 0.8
          );
          if (otState === 'none') {
            if (canPassNow && passTargetFwd > -0.5 * me.lengthM && passTargetFwd < 0.5 * me.lengthM + 16.0) {
              me.overtakeState = 'pulling_out';
              me.overtakeTargetId = passTargetCyc.id;
              targetLatM = effOvertakeLat;
            }
          } else if (otState === 'pulling_out') {
            if (oncomingDanger || !passTargetCyc || nearJunction) {
              me.overtakeState = 'returning';
              targetLatM = 0;
            } else {
              targetLatM = effOvertakeLat;
              if (prevLatOff <= effOvertakeLat * 0.78) {
                me.overtakeState = 'passing';
              }
            }
          } else if (otState === 'passing') {
            if (oncomingDanger || !passTargetCyc || passTargetFwd < -0.5 * me.lengthM - 2.6) {
              me.overtakeState = 'returning';
              if (!oncomingDanger) overtakesCompleted += 1;
              targetLatM = 0;
            } else {
              targetLatM = effOvertakeLat;
            }
          } else if (otState === 'returning') {
            targetLatM = 0;
            if (Math.abs(prevLatOff) < 0.04) {
              me.overtakeOffsetM = 0;
              me.overtakeState = 'none';
              me.overtakeTargetId = null;
            }
          }

          const latRate = oncomingDanger ? 3.4 : (targetLatM < prevLatOff ? 2.4 : 2.0);
          const latDelta = clamp(targetLatM - prevLatOff, -latRate * dt, latRate * dt);
          const nextLatOff = prevLatOff + latDelta;
          me.overtakeOffsetM = Math.abs(nextLatOff) < 0.015 && targetLatM === 0 ? 0 : nextLatOff;
          const dLatDt = latDelta / Math.max(0.01, dt);
          me.overtakeYaw = clamp(-dLatDt / Math.max(me.v, 2.8), -0.17, 0.17);

          // Update instantaneous pose with new overtakeOffsetM so cone check sees exact clearance
          if (latDelta !== 0) {
            me.xM += me.tyM * latDelta;
            me.yM -= me.txM * latDelta;
          }
          if (me.overtakeState === 'pulling_out' && me.blinker === 'none') {
            me.blinker = 'left';
          } else if (me.overtakeState === 'returning' && Math.abs(me.overtakeOffsetM) > 0.12 && me.blinker === 'none') {
            me.blinker = 'right';
          }

          // Re-query cyclists with updated vehicle offset for strict non-overlap braking cone
          // Right-edge cyclists (lat >= 1.32 m for buses / 1.15 m for cars) NEVER stall faster traffic!
          const cycBlockLat = isBus ? 1.32 : 1.15;
          const cycHardLat = isBus ? 1.08 : 0.95;
          spatialGrid.queryRadius(me.xM, me.yM, 0.5 * me.lengthM + 14.0, 'cyclist', queryBuf);
          for (let q = 0; q < queryBuf.length; q++) {
            const cyc = queryBuf[q].data;
            if (!cyc) continue;
            const dx = cyc.xM - me.xM;
            const dy = cyc.yM - me.yM;
            const fwd = dx * me.txM + dy * me.tyM;
            // For same-lane ambient cyclists, use true road-frame lateral offset so hairpin curve sagitta
            // (e.g. Dorfstrasse horseshoe viaduct) never triggers false braking behind a right-edge cyclist.
            const lat = (cyc.roadId && cyc.roadId === me.roadId)
              ? Math.abs(cyclistShoulderM(lane.rd, cyc) - (me.overtakeOffsetM || 0) - (isBus && me.pullInFrac ? me.pullInFrac * 0.50 : 0))
              : Math.abs(-dx * me.tyM + dy * me.txM);
            if (me.overtakeState === 'passing' && lat >= cycHardLat) continue;
            const maxCycFwd = (cyc.roadId && cyc.roadId === me.roadId) ? (0.5 * me.lengthM + 13.0) : (0.5 * me.lengthM + 10.0);
            if (fwd > 0.5 * me.lengthM - 0.2 && fwd < maxCycFwd && lat < cycBlockLat) {
              anyBlockingCyc = true;
              const distAhead = fwd - 0.5 * me.lengthM - 0.85;
              let aCyc;
              if (distAhead <= 1.0 && lat < cycHardLat) {
                aCyc = -me.bEmerg;
                me._pedHardStop = true;
              } else {
                const dot = me.txM * cyc.txM + me.tyM * cyc.tyM;
                const dv = dot > 0.5 ? (me.v - cyc.v) : me.v;
                const sStarCy = 2.2 + Math.max(0, me.v * 0.9 + (me.v * dv) / (2.0 * Math.sqrt(me.aMax * me.bComf)));
                aCyc = me.aMax * (1.0 - Math.pow(me.v / me.v0, 4) - Math.pow(sStarCy / Math.max(0.45, distAhead), 2));
              }
              if (aCyc < aFinal) {
                aFinal = aCyc;
                if (aCyc < -0.4) me.yielding = true;
              }
            }
          }
          void anyBlockingCyc;
        }

        // Deterministic deadlock-relief: if a non-dwelling vehicle is stuck yielding for > 4.5s
        // while its own same-lane leader has clear space (gap > 3.5m), smoothly creep through
        // so junctions/crosswalks/curves can NEVER freeze indefinitely.
        if (me.v < 0.25 && me.yielding && !isBus) {
          me.yieldStuckTimer = (me.yieldStuckTimer || 0) + dt;
        } else if (me.v < 0.25 && me.yielding && isBus && !me.isDwelling) {
          me.yieldStuckTimer = (me.yieldStuckTimer || 0) + dt;
        } else {
          me.yieldStuckTimer = Math.max(0, (me.yieldStuckTimer || 0) - dt * 2.0);
        }
        if ((me.yieldStuckTimer || 0) > 4.0 && gap > 2.5) {
          const creepV = 3.2;
          aFinal = Math.max(aFinal, clamp((creepV - me.v) * 1.8, 0.35, me.aMax * 0.75));
          me._pedHardStop = false;
          me.yielding = false;
          if (me.yieldStuckTimer > 8.0) me.yieldStuckTimer = 4.2;
        }

        nextA[i] = clamp(aFinal, -me.bEmerg, me.aMax);
      }

      // Integrate velocities & positions
      for (let i = 0; i < N; i++) {
        const me = vehs[i];
        if ((me.kind === 'bus' || me.kind === 'bus_artic') && me.isDwelling) continue;
        me.a = nextA[i];
        me.v = clamp(me.v + me.a * dt, 0, me.v0);
        if (me._pedHardStop) {
          me.v = 0;
        }
        me.s += me.v * dt;
      }

      // Hard non-overlap 1D bumper clamp (reverse order from front to back)
      const minHardGap = lane.isMotorway ? 10.0 : 2.0;
      for (let pass = 0; pass < 2; pass++) {
        for (let i = N - 1; i >= 0; i--) {
          const me = vehs[i];
          const j = (i + 1) % N;
          if (N === 1) continue;
          const leader = vehs[j];
          const rawDs = j > i ? (leader.s - me.s) : (L - me.s + leader.s);
          const minCenter = 0.5 * (leader.lengthM + me.lengthM) + minHardGap;
          if (rawDs < minCenter) {
            const push = minCenter - rawDs;
            me.s -= push;
            me.v = Math.min(me.v, leader.v * 0.9);
            if (me.v < 0.05) me.v = 0;
          }
        }
      }

      // Wrap positions into [0, L) & update signal telemetry
      for (let i = 0; i < N; i++) {
        const me = vehs[i];
        me.s = ((me.s % L) + L) % L;
      }
      vehs.sort((a, b) => a.s - b.s);

      for (let i = 0; i < N; i++) {
        const me = vehs[i];
        const isBus = me.kind === 'bus' || me.kind === 'bus_artic';
        const j = (i + 1) % N;
        const leader = vehs[j];
        const rawDs = N > 1 ? (j > i ? (leader.s - me.s) : (L - me.s + leader.s)) : 9999;
        const gap = rawDs - 0.5 * (leader.lengthM + me.lengthM);

        if (isBus && me.isDwelling) {
          me.braking = true;
        } else {
          me.braking = (me.a < -0.45) || (me.v < 0.8 && (me.yielding || gap < me.s0 * 1.45));
          // Swiss / European automatic emergency-brake hazard flashers on hard braking
          if (me.a < -4.2 && me.v > 1.5 && me.blinker === 'none') {
            me.blinker = 'hazard';
          }
        }

        const targetDim = (gap < 18.0 && me.v < me.v0 * 0.55) ? 0.35 : 1.0;
        me.headlightDim += (targetDim - me.headlightDim) * Math.min(1.0, dt * 4.0);
      }
    }

    // 2. Step feeder-street local trips & delivery vans (with 2D ped & main-road junction yielding!)
    for (let i = 0; i < feederVehicles.length; i++) {
      const fv = feederVehicles[i];
      const fd = feederDefs[fv.feederIdx];
      if (!fd) continue;
      const dFracDt = fv.speedMps / fd.lengthM;
      fv.braking = false;
      fv.yielding = false;
      fv.blinker = 'none';

      // Check forward cone for pedestrians or vehicles when moving
      let blockedAhead = false;
      if (fv.state === 'outbound_feeder' || fv.state === 'inbound_feeder') {
        spatialGrid.queryRadius(fv.xM, fv.yM, 12.0, 'ped', queryBuf);
        for (let q = 0; q < queryBuf.length; q++) {
          const ped = queryBuf[q].data;
          if (!ped) continue;
          const pSt = ped.state;
          if (
            pSt === 'walk_sidewalk' || pSt === 'queue_bus' || pSt === 'curb_wait'
            || pSt === 'cw_stroll' || pSt === 'social_pause' || pSt === 'linger'
            || pSt === 'sit_cafe' || pSt === 'park_stroll' || pSt === 'seebad_stroll'
          ) {
            continue;
          }
          const dx = ped.xM - fv.xM;
          const dy = ped.yM - fv.yM;
          const fwd = dx * fv.txM + dy * fv.tyM;
          const lat = Math.abs(-dx * fv.tyM + dy * fv.txM);
          if (fwd > 0 && fwd < 8.5 && lat < 1.35) {
            blockedAhead = true;
            break;
          }
        }
        if (!blockedAhead) {
          spatialGrid.queryRadius(fv.xM, fv.yM, 14.0, 'veh', queryBuf);
          for (let q = 0; q < queryBuf.length; q++) {
            const other = queryBuf[q].data;
            if (!other || other === fv || other.isMotorway) continue;
            const dot = fv.txM * other.txM + fv.tyM * other.tyM;
            if (dot < -0.5) continue; // Ignore opposing-lane traffic
            const dx = other.xM - fv.xM;
            const dy = other.yM - fv.yM;
            const fwd = dx * fv.txM + dy * fv.tyM;
            const lat = Math.abs(-dx * fv.tyM + dy * fv.txM);
            if (fwd > 0 && fwd < 0.5 * (fv.lengthM + other.lengthM) + 4.5 && lat < 2.2) {
              blockedAhead = true;
              break;
            }
          }
        }
        if (blockedAhead) {
          fv.yieldStuckTimer = (fv.yieldStuckTimer || 0) + dt;
          if (fv.yieldStuckTimer > 6.0) {
            blockedAhead = false;
            fv.yieldStuckTimer = 0;
          }
        } else {
          fv.yieldStuckTimer = Math.max(0, (fv.yieldStuckTimer || 0) - dt * 2.0);
        }
      }

      if (blockedAhead) {
        fv.v = 0;
        fv.braking = true;
        fv.yielding = true;
        continue;
      }

      if (fv.state === 'outbound_feeder') {
        fv.v = fv.speedMps;
        fv.distFrac += dFracDt * dt;
        if (fv.distFrac >= fv.curbFrac - 0.08) {
          fv.blinker = 'right';
          fv.braking = true;
        }
        if (fv.distFrac >= fv.curbFrac) {
          fv.distFrac = fv.curbFrac;
          fv.state = 'curb_pause';
          fv.timer = 6.5 + (i % 4) * 0.85;
          fv.v = 0;
          fv.braking = true;
          fv.blinker = 'hazard';
        }
      } else if (fv.state === 'curb_pause') {
        fv.v = 0;
        fv.braking = true;
        fv.blinker = 'hazard';
        fv.timer -= dt;
        if (fv.timer <= 0) {
          fv.state = 'inbound_feeder';
        }
      } else if (fv.state === 'inbound_feeder') {
        fv.v = fv.speedMps;
        fv.distFrac -= dFracDt * dt;
        if (fv.distFrac <= 20.0 / fd.lengthM) {
          fv.blinker = 'right';
          fv.braking = true;
        }
        const stopLineFrac = Math.max(0.08, 8.5 / fd.lengthM);
        if (fv.distFrac <= stopLineFrac) {
          fv.distFrac = stopLineFrac;
          fv.state = 'junction_wait';
          fv.timer = 1.6 + (i % 3) * 0.45;
          fv.waitElapsed = 0;
          fv.v = 0;
          fv.braking = true;
          fv.yielding = true;
          fv.blinker = 'right';
        }
      } else {
        fv.v = 0;
        fv.braking = true;
        fv.yielding = true;
        fv.blinker = 'right';
        fv.timer -= dt;
        fv.waitElapsed = (fv.waitElapsed || 0) + dt;
        if (fv.timer <= 0) {
          // Check main-road junction clearance before departing
          let mainRoadBusy = false;
          if (fv.waitElapsed < 6.0) {
            spatialGrid.queryRadius(fd.connXM, fd.connYM, 16.0, 'veh', queryBuf);
            for (let q = 0; q < queryBuf.length; q++) {
              const other = queryBuf[q].data;
              if (other && other !== fv && !other.isFeeder && !other.isMotorway) {
                mainRoadBusy = true;
                break;
              }
            }
          }
          if (!mainRoadBusy) {
            fv.state = 'outbound_feeder';
            fv.waitElapsed = 0;
          }
        }
      }
    }

    // Enforce 2D cross-corridor & junction minimum bumper clearance
    resolve2DOverlapsPostStep();

    // 3. Step grade-aware cyclist pace groups (yielding to cars, buses, cyclists & crosswalks)
    for (let i = 0; i < cyclists.length; i++) {
      const cyc = cyclists[i];
      const lane = lanes[cyc.laneIdx];
      if (!lane) continue;
      const L = lane.rd.length_m;
      const frac = cyc.s / L;

      let vTarget = cyc.vBase;
      if (lane.rd.id === 'dorfstrasse_viaduct_up' && frac >= 0.32 && frac <= 0.66) {
        vTarget = cyc.vBase * 0.58;
      } else if (lane.rd.id === 'dorfstrasse_viaduct_dn' && frac >= 0.34 && frac <= 0.68) {
        vTarget = cyc.vBase * 1.38;
      } else if (lane.rd.id === 'alte_landstrasse_eb' && frac < 0.40) {
        vTarget = cyc.vBase * 0.86;
      } else if (lane.rd.id === 'alte_landstrasse_wb' && frac > 0.60) {
        vTarget = cyc.vBase * 1.10;
      }

      let mustYield = false;
      // Yield behind ALL vehicles (buses, cars, vans) on same lane
      for (const v of lane.vehicles) {
        const rearS = v.s - 0.5 * v.lengthM;
        let d = rearS - cyc.s;
        if (d < -L * 0.5) d += L;
        if (d > L * 0.5) d -= L;
        const isBus = v.kind === 'bus' || v.kind === 'bus_artic';
        if (isBus && (v.isDwelling || v.pullInFrac > 0.05)) {
          if (d > -2.5 && d < 20.0) {
            if (d <= 5.5) {
              vTarget = 0;
              mustYield = true;
            } else {
              vTarget = Math.min(vTarget, Math.max(0, (d - 4.5) * 0.55));
              mustYield = true;
            }
          }
        } else if (d > 0 && d < 14.0 && v.v < cyc.v + 0.5) {
          vTarget = d <= 3.5 ? 0 : Math.min(vTarget, Math.max(0, v.v * 0.9));
          mustYield = true;
        }
      }
      // Yield behind other cyclists ahead on same lane
      for (let oi = 0; oi < cyclists.length; oi++) {
        if (oi === i) continue;
        const other = cyclists[oi];
        if (other.laneIdx !== cyc.laneIdx) continue;
        let d = other.s - cyc.s;
        if (d < -L * 0.5) d += L;
        if (d > L * 0.5) d -= L;
        if (d > 0 && d < 5.0) {
          vTarget = d <= 2.2 ? Math.min(vTarget, other.v * 0.8) : Math.min(vTarget, other.v);
          mustYield = true;
        }
      }
      // Yield at occupied crosswalks
      for (const cwBind of lane.crosswalks) {
        const cwSt = crosswalkStates[cwBind.cwIdx];
        if (!cwSt || !cwSt.occupied) continue;
        let d = cwBind.sM - cyc.s - 2.5;
        if (d < -L * 0.5) d += L;
        if (d > -0.5 && d < 12.0) {
          vTarget = d <= 2.5 ? 0 : Math.min(vTarget, d * 0.5);
          mustYield = true;
        }
      }

      // Yield to any 2D vehicle occupying our forward path (junctions, cross-corridors, pulling-in buses)
      spatialGrid.queryRadius(cyc.xM, cyc.yM, 14.0, 'veh', queryBuf);
      for (let q = 0; q < queryBuf.length; q++) {
        const veh = queryBuf[q].data;
        if (!veh || veh.isMotorway) continue;
        const dx = veh.xM - cyc.xM;
        const dy = veh.yM - cyc.yM;
        const fwd = dx * cyc.txM + dy * cyc.tyM;
        const lat = Math.abs(-dx * cyc.tyM + dy * cyc.txM);
        const halfL = 0.5 * veh.lengthM;
        if (fwd > -halfL - 0.5 && fwd < halfL + 6.0 && lat < 1.45) {
          vTarget = fwd < halfL + 2.5 ? 0 : Math.min(vTarget, Math.max(0, (fwd - halfL - 1.5) * 0.8));
          mustYield = true;
        }
      }

      cyc.yielding = mustYield;
      const accel = vTarget > cyc.v ? 1.6 : (mustYield ? 6.0 : 3.4);
      if (vTarget > cyc.v) cyc.v = Math.min(vTarget, cyc.v + accel * dt);
      else cyc.v = Math.max(vTarget, cyc.v - accel * dt);

      const prevS = cyc.s;
      cyc.s = (((cyc.s + cyc.v * dt) % L) + L) % L;
      updateCyclistMeters(cyc, lane.rd);

      // Hard 2D OBB non-overlap guard between cyclist and all non-motorway vehicles
      spatialGrid.queryRadius(cyc.xM, cyc.yM, 12.0, 'veh', queryBuf);
      for (let q = 0; q < queryBuf.length; q++) {
        const veh = queryBuf[q].data;
        if (!veh || veh.isMotorway) continue;
        const dx = cyc.xM - veh.xM;
        const dy = cyc.yM - veh.yM;
        const fwd = Math.abs(dx * veh.txM + dy * veh.tyM);
        const lat = Math.abs(-dx * veh.tyM + dy * veh.txM);
        if (fwd < 0.5 * veh.lengthM + 0.55 && lat < 1.18) {
          // Hold behind or step back out of vehicle OBB
          cyc.s = prevS;
          cyc.v = 0;
          cyc.yielding = true;
          updateCyclistMeters(cyc, lane.rd);
          const dx2 = cyc.xM - veh.xM;
          const dy2 = cyc.yM - veh.yM;
          if (Math.abs(dx2 * veh.txM + dy2 * veh.tyM) < 0.5 * veh.lengthM + 0.45 && Math.abs(-dx2 * veh.tyM + dy2 * veh.txM) < 1.15) {
            cyc.s = (((cyc.s - 2.0) % L) + L) % L;
            updateCyclistMeters(cyc, lane.rd);
          }
          break;
        }
      }
    }
  }

  /** Brings positions and the neighbour grid up to date; the statistics are only counted when somebody asks. */
  function refreshPositions(tNow) {
    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      for (let i = 0; i < lane.vehicles.length; i++) {
        updateVehicleMeters(lane.vehicles[i], lane.rd);
      }
    }
    for (let i = 0; i < feederVehicles.length; i++) {
      updateFeederMeters(feederVehicles[i]);
    }
    for (let i = 0; i < cyclists.length; i++) {
      const cyc = cyclists[i];
      const lane = lanes[cyc.laneIdx];
      if (lane) updateCyclistMeters(cyc, lane.rd);
    }
    rebuildSpatialGrid(true);
    statsDueAt = tNow;
  }

  function countStats(tNow) {
    let totalVehicles = 0;
    let brakingCount = 0;
    let yieldingCount = 0;
    let busCount = 0;
    let clippingCount = 0;
    let overlapCount = 0;
    let pedVehicleOverlapCount = 0;
    let cyclistVehicleOverlapCount = 0;
    let minBusGapM = 999;

    rebuildSpatialGrid(true);
    const countedPairs = new Set();

    for (const lane of lanes) {
      const L = lane.rd.length_m;
      const vehs = lane.vehicles;
      const N = vehs.length;
      if (lane.isMotorway) {
        // Check 1D same-sub-lane clearance AND true 2D OBB clearance across both sub-lanes & carriageways
        const subLanes = [[], []];
        for (let i = 0; i < N; i++) {
          const v = vehs[i];
          totalVehicles++;
          if (v.braking) brakingCount++;
          if (v.yielding) yieldingCount++;
          subLanes[(v.laneOffsetM || 0) < 0 ? 1 : 0].push(v);

          spatialGrid.queryRadius(v.xM, v.yM, v.lengthM + 10.0, 'veh', queryBuf);
          for (let q = 0; q < queryBuf.length; q++) {
            const other = queryBuf[q].data;
            if (!other || other === v || !other.isMotorway) continue;
            const key = v.id < other.id ? `${v.id}|${other.id}` : `${other.id}|${v.id}`;
            if (countedPairs.has(key)) continue;
            if (checkVehicleOBBOverlap(v, other)) {
              countedPairs.add(key);
              overlapCount++;
            }
          }
        }
        for (let sl = 0; sl < 2; sl++) {
          const sv = subLanes[sl];
          const sn = sv.length;
          if (sn <= 1) continue;
          sv.sort((a, b) => a.s - b.s);
          for (let i = 0; i < sn; i++) {
            const v = sv[i];
            const j = (i + 1) % sn;
            const leader = sv[j];
            const rawDs = j > i ? (leader.s - v.s) : (L - v.s + leader.s);
            const gap = rawDs - 0.5 * (leader.lengthM + v.lengthM);
            if (gap < 0.0) {
              const key = v.id < leader.id ? `${v.id}|${leader.id}` : `${leader.id}|${v.id}`;
              if (!countedPairs.has(key)) {
                countedPairs.add(key);
                overlapCount++;
              }
            }
          }
        }
        continue;
      }

      for (let i = 0; i < N; i++) {
        const v = vehs[i];
        totalVehicles++;
        const isBus = v.kind === 'bus' || v.kind === 'bus_artic';
        if (isBus) busCount++;
        if (v.braking) brakingCount++;
        if (v.yielding) yieldingCount++;

        // 1D same-lane gap & bus clearance check
        if (N > 1) {
          const j = (i + 1) % N;
          const leader = vehs[j];
          const rawDs = j > i ? (leader.s - v.s) : (L - v.s + leader.s);
          const gap = rawDs - 0.5 * (leader.lengthM + v.lengthM);
          if (gap < 0.0) {
            const key = v.id < leader.id ? `${v.id}|${leader.id}` : `${leader.id}|${v.id}`;
            if (!countedPairs.has(key)) {
              countedPairs.add(key);
              overlapCount++;
            }
          }
          if (leader.kind === 'bus' || leader.kind === 'bus_artic') {
            if (gap < minBusGapM) minBusGapM = gap;
            if (gap < 1.0) clippingCount++;
          }
        }

        // True 2D cross-corridor / junction / feeder OBB overlap check
        spatialGrid.queryRadius(v.xM, v.yM, v.lengthM + 10.0, 'veh', queryBuf);
        for (let q = 0; q < queryBuf.length; q++) {
          const other = queryBuf[q].data;
          if (!other || other === v || other.roadId === v.roadId || other.isMotorway) continue;
          const key = v.id < other.id ? `${v.id}|${other.id}` : `${other.id}|${v.id}`;
          if (countedPairs.has(key)) continue;
          if (checkVehicleOBBOverlap(v, other)) {
            countedPairs.add(key);
            overlapCount++;
            if (isBus || other.kind === 'bus' || other.kind === 'bus_artic') {
              clippingCount++;
            }
          }
        }

        // True 2D vehicle–pedestrian overlap check
        spatialGrid.queryRadius(v.xM, v.yM, 0.5 * v.lengthM + 2.0, 'ped', queryBuf);
        for (let q = 0; q < queryBuf.length; q++) {
          const ped = queryBuf[q].data;
          if (!ped) continue;
          const dx = ped.xM - v.xM;
          const dy = ped.yM - v.yM;
          const fwd = Math.abs(dx * v.txM + dy * v.tyM);
          const lat = Math.abs(-dx * v.tyM + dy * v.txM);
          if (fwd < 0.5 * v.lengthM + 0.1 && lat < 0.95) {
            pedVehicleOverlapCount++;
          }
        }

        // True 2D vehicle–cyclist OBB overlap check
        spatialGrid.queryRadius(v.xM, v.yM, 0.5 * v.lengthM + 2.5, 'cyclist', queryBuf);
        for (let q = 0; q < queryBuf.length; q++) {
          const cyc = queryBuf[q].data;
          if (!cyc) continue;
          const dx = cyc.xM - v.xM;
          const dy = cyc.yM - v.yM;
          const fwd = Math.abs(dx * v.txM + dy * v.tyM);
          const lat = Math.abs(-dx * v.tyM + dy * v.txM);
          if (fwd < 0.5 * v.lengthM + 0.35 && lat < 1.15) {
            cyclistVehicleOverlapCount++;
          }
        }
      }
    }

    for (const fv of feederVehicles) {
      totalVehicles++;
      if (fv.braking) brakingCount++;
      if (fv.yielding) yieldingCount++;

      // Feeder-vs-pedestrian 2D overlap check
      spatialGrid.queryRadius(fv.xM, fv.yM, 0.5 * fv.lengthM + 2.0, 'ped', queryBuf);
      for (let q = 0; q < queryBuf.length; q++) {
        const ped = queryBuf[q].data;
        if (!ped) continue;
        const dx = ped.xM - fv.xM;
        const dy = ped.yM - fv.yM;
        const fwd = Math.abs(dx * fv.txM + dy * fv.tyM);
        const lat = Math.abs(-dx * fv.tyM + dy * fv.txM);
        if (fwd < 0.5 * fv.lengthM + 0.1 && lat < 0.95) {
          pedVehicleOverlapCount++;
        }
      }
    }

    for (let i = 0; i < postalVehicles.length; i++) {
      const pv = postalVehicles[i];
      if (!pv.active) continue;
      totalVehicles++;
      if (pv.braking) brakingCount++;
      if (pv.yielding) yieldingCount++;

      // True 2D postal-vs-vehicle OBB overlap check (including postal-vs-postal)
      spatialGrid.queryRadius(pv.xM, pv.yM, pv.lengthM + 10.0, 'veh', queryBuf);
      for (let q = 0; q < queryBuf.length; q++) {
        const other = queryBuf[q].data;
        if (!other || other === pv || other.isMotorway) continue;
        const key = pv.id < other.id ? `${pv.id}|${other.id}` : `${other.id}|${pv.id}`;
        if (countedPairs.has(key)) continue;
        if (checkVehicleOBBOverlap(pv, other)) {
          countedPairs.add(key);
          overlapCount++;
          if (other.kind === 'bus' || other.kind === 'bus_artic') {
            clippingCount++;
          }
        }
      }

      // True 2D postal-vs-pedestrian overlap check
      spatialGrid.queryRadius(pv.xM, pv.yM, 0.5 * pv.lengthM + 2.0, 'ped', queryBuf);
      for (let q = 0; q < queryBuf.length; q++) {
        const ped = queryBuf[q].data;
        if (!ped) continue;
        const dx = ped.xM - pv.xM;
        const dy = ped.yM - pv.yM;
        const fwd = Math.abs(dx * pv.txM + dy * pv.tyM);
        const lat = Math.abs(-dx * pv.tyM + dy * pv.txM);
        if (fwd < 0.5 * pv.lengthM + 0.1 && lat < 0.95) {
          pedVehicleOverlapCount++;
        }
      }
    }

    for (let i = 0; i < citizenCars.length; i++) {
      const cc = citizenCars[i];
      if (!cc.active) continue;
      totalVehicles++;
      if (cc.braking) brakingCount++;
      if (cc.yielding) yieldingCount++;

      // True 2D citizen-car-vs-vehicle OBB overlap check (including citizen-vs-citizen)
      spatialGrid.queryRadius(cc.xM, cc.yM, cc.lengthM + 10.0, 'veh', queryBuf);
      for (let q = 0; q < queryBuf.length; q++) {
        const other = queryBuf[q].data;
        if (!other || other === cc || other.isMotorway) continue;
        const key = cc.id < other.id ? `${cc.id}|${other.id}` : `${other.id}|${cc.id}`;
        if (countedPairs.has(key)) continue;
        if (checkVehicleOBBOverlap(cc, other)) {
          countedPairs.add(key);
          overlapCount++;
          if (other.kind === 'bus' || other.kind === 'bus_artic') {
            clippingCount++;
          }
        }
      }

      // True 2D citizen-car-vs-pedestrian overlap check
      spatialGrid.queryRadius(cc.xM, cc.yM, 0.5 * cc.lengthM + 2.0, 'ped', queryBuf);
      for (let q = 0; q < queryBuf.length; q++) {
        const ped = queryBuf[q].data;
        if (!ped) continue;
        const dx = ped.xM - cc.xM;
        const dy = ped.yM - cc.yM;
        const fwd = Math.abs(dx * cc.txM + dy * cc.tyM);
        const lat = Math.abs(-dx * cc.tyM + dy * cc.txM);
        if (fwd < 0.5 * cc.lengthM + 0.1 && lat < 0.95) {
          pedVehicleOverlapCount++;
        }
      }
    }

    let activeTrainTrips = 0;
    for (const tr of trains) {
      const st = evalTrainState(tr, tNow);
      if (st.headFrac >= 0 && st.headFrac <= 1.12) activeTrainTrips++;
    }
    let activeShipTrips = 0;
    for (const sh of ships) {
      const st = evalShipState(sh, tNow, currentMode);
      if (st.visible) activeShipTrips++;
    }

    const bell = evalBellState(tNow, currentMode);
    const baselinePeds = computeBaselinePedestrianCount(currentMode);
    const baselineBoarding = dwellingStops.size * (currentMode === 'night' ? 1 : 2);
    const baselineTrips = busCount + activeTrainTrips + activeShipTrips + feederVehicles.length + postalVehicles.length + citizenCars.length + Math.min(20, Math.round(baselinePeds * 0.25));

    let overtakingCount = 0;
    for (let li = 0; li < lanes.length; li++) {
      const vehs = lanes[li].vehicles;
      for (let i = 0; i < vehs.length; i++) {
        if (vehs[i].overtakeState && vehs[i].overtakeState !== 'none') overtakingCount++;
      }
    }

    stats = {
      vehicles: totalVehicles,
      brakingCount,
      yieldingCount,
      pedestrians: (externalPedStats && Number.isFinite(externalPedStats.pedestrians))
        ? externalPedStats.pedestrians
        : baselinePeds,
      boardingCount: (externalPedStats && Number.isFinite(externalPedStats.boardingCount))
        ? externalPedStats.boardingCount
        : baselineBoarding,
      activeTrips: (externalPedStats && Number.isFinite(externalPedStats.activeTrips))
        ? Math.max(busCount + feederVehicles.length, externalPedStats.activeTrips)
        : baselineTrips,
      bellPhase: bell.bellPhase,
      minBusGapM: Number(minBusGapM.toFixed(2)),
      clippingCount,
      overlapCount,
      pedVehicleOverlapCount,
      cyclistVehicleOverlapCount,
      cyclists: cyclists.length + citizenBikes.length,
      overtakingCount,
      overtakesCompleted,
    };
  }

  function resolveSpecStopsM(spec, rd, laneStopsM) {
    if (spec && Array.isArray(spec.stops) && spec.stops.length > 0) {
      const specStops = spec.stops
        .filter((st) => (!st.roadId || st.roadId === rd.id) && typeof st.frac === 'number' && st.frac > 0.01 && st.frac < 0.99)
        .map((st, sIdx) => ({
          idx: sIdx,
          frac: st.frac,
          sM: st.frac * rd.length_m,
          name: st.name || `Stop ${sIdx + 1}`,
          dwellSec: (typeof st.dwellSec === 'number' && st.dwellSec > 0) ? Math.min(8.0, st.dwellSec) : 4.5,
        }))
        .sort((a, b) => a.sM - b.sM);
      if (specStops.length > 0) return specStops;
    }
    return laneStopsM;
  }

  function makeScheduledBusEntity(rd, stopsM, spec, trip, profile) {
    const isArtic = spec.vehicleType === 'bus_artic';
    const routeNum = spec.line ? String(spec.line) : (rd.kind === 'seestrasse' ? '161' : '165');
    const vFree = Math.max(2.5, (rd.speed_mps || 9.0) * 0.88 * (profile ? profile.speedFactor : 1.0));
    const busLabel = spec.name
      ? (spec.name.includes('ZVV') ? spec.name : `ZVV Bus ${routeNum} · ${spec.name}`)
      : `ZVV Bus ${routeNum} · ${formatRoadName(rd)}`;

    const veh = {
      id: `bus:${spec.id}:${trip.depKey}`,
      specId: spec.id,
      specSig: busRouteSpecSignature(spec),
      scheduledDepKey: trip.depKey,
      scheduledDepartureHHMM: trip.depHHMM,
      nextStopName: trip.nextStopName,
      direction: spec.direction || 'forward',
      kind: isArtic ? 'bus_artic' : 'bus',
      routeNum,
      busIdx: 0,
      roadId: rd.id,
      roadKind: rd.kind,
      priority: roadKindPriority(rd.kind),
      isMotorway: rd.kind === 'motorway',
      isFeeder: false,
      s: trip.s,
      v: trip.isDwelling ? 0 : trip.v,
      a: 0,
      v0: vFree,
      baseV0: vFree,
      lengthM: isArtic ? 19.0 : 12.0,
      aMax: isArtic ? 1.3 : 1.4,
      bComf: 2.4,
      bEmerg: 5.8,
      s0: isArtic ? 8.5 : 8.0,
      T: 1.5,
      stopsM,
      nextStopIdx: trip.nextStopIdx,
      dwellTimer: trip.isDwelling ? Math.max(0.2, trip.dwellRemaining) : 0,
      departBlinkerTimer: 0,
      stopCooldown: 0,
      isDwelling: trip.isDwelling,
      dwellingStopIdx: trip.dwellingStopIdx,
      pullInFrac: trip.isDwelling ? 1.0 : (1.0 - trip.speedRatio),
      braking: trip.isDwelling,
      yielding: false,
      blinker: trip.isDwelling ? 'hazard' : 'none',
      headlightDim: 1.0,
      tripLabel: busLabel,
      xM: 0,
      yM: 0,
      txM: 1,
      tyM: 0,
      u: 0.5,
      vCoord: 0.5,
      _pedHardStop: false,
    };
    updateVehicleMeters(veh, rd);
    return veh;
  }

  function syncScheduledBuses(clockSnap, forceAnalytical) {
    if (!clockSnap || !Array.isArray(busRouteSpecs) || busRouteSpecs.length === 0 || lanes.length === 0) {
      return;
    }
    const profile = getDiurnalProfile(currentMode);
    const zurichSec = typeof clockSnap.zurichSecOfDay === 'number' ? clockSnap.zurichSecOfDay : 0;
    const dow = typeof clockSnap.dayOfWeek === 'number' ? clockSnap.dayOfWeek : 3;

    const expectedById = new Map();
    const expectedEntries = [];
    for (let si = 0; si < busRouteSpecs.length; si++) {
      const spec = busRouteSpecs[si];
      if (!spec || !spec.id) continue;
      const lane = resolveLaneForBusSpec(spec);
      if (!lane) continue;
      const stopsM = resolveSpecStopsM(spec, lane.rd, lane.stopsM);
      const trips = evalZvvRouteTrips(spec, lane.rd, stopsM, zurichSec, dow);
      for (let ti = 0; ti < trips.length; ti++) {
        const trip = trips[ti];
        const id = `bus:${spec.id}:${trip.depKey}`;
        expectedById.set(id, { spec, lane, stopsM, trip });
        expectedEntries.push({ id, spec, lane, stopsM, trip });
      }
    }

    let topologyChanged = false;
    const existingById = new Map();

    // Remove buses no longer active on timetable
    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      for (let i = lane.vehicles.length - 1; i >= 0; i--) {
        const v = lane.vehicles[i];
        if (v.kind !== 'bus' && v.kind !== 'bus_artic') continue;
        if (!expectedById.has(v.id)) {
          lane.vehicles.splice(i, 1);
          topologyChanged = true;
        } else {
          existingById.set(v.id, { bus: v, lane });
        }
      }
    }

    // Spawn or update active scheduled buses
    for (let ei = 0; ei < expectedEntries.length; ei++) {
      const { id, spec, lane, stopsM, trip } = expectedEntries[ei];
      const hit = existingById.get(id);
      if (!hit) {
        const bus = makeScheduledBusEntity(lane.rd, stopsM, spec, trip, profile);
        bus.s = findClearSOnLane(lane, trip.s, bus.lengthM);
        updateVehicleMeters(bus, lane.rd);
        if (initialized) {
          rebuildSpatialGrid(false);
          if (has2DCollision(bus, true, false)) {
            const L = lane.rd.length_m;
            for (let tries = 1; tries <= 8; tries++) {
              bus.s = (((bus.s - 6.0) % L) + L) % L;
              updateVehicleMeters(bus, lane.rd);
              if (!has2DCollision(bus, true, false)) break;
            }
          }
        }
        lane.vehicles.push(bus);
        topologyChanged = true;
      } else {
        const bus = hit.bus;
        bus.scheduledDepartureHHMM = trip.depHHMM;
        bus.nextStopName = trip.nextStopName;
        if (forceAnalytical) {
          bus.s = trip.s;
          bus.v = trip.isDwelling ? 0 : trip.v;
          bus.isDwelling = trip.isDwelling;
          bus.dwellingStopIdx = trip.dwellingStopIdx;
          bus.dwellTimer = trip.isDwelling ? Math.max(0.2, trip.dwellRemaining) : 0;
          bus.nextStopIdx = trip.nextStopIdx;
          bus.braking = trip.isDwelling;
          bus.blinker = trip.isDwelling ? 'hazard' : 'none';
          bus.pullInFrac = trip.isDwelling ? 1.0 : (1.0 - trip.speedRatio);
          updateVehicleMeters(bus, lane.rd);
        } else {
          // Gentle schedule pacing while letting IDM guarantee full car/crosswalk/ped safety
          const baseV0 = bus.baseV0 || bus.v0;
          const lagM = trip.s - bus.s;
          if (Math.abs(lagM) < lane.rd.length_m * 0.4) {
            const factor = clamp(1.0 + lagM * 0.004, 0.85, 1.12);
            bus.v0 = baseV0 * factor;
          } else {
            bus.v0 = baseV0;
          }
        }
      }
    }

    if (topologyChanged || forceAnalytical) {
      enforce1DSameLaneClearance();
      resolve2DOverlapsPostStep();
    }
  }

  function enforce1DSameLaneClearance() {
    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      if (lane.isMotorway) continue;
      const L = lane.rd.length_m;
      const vehs = lane.vehicles;
      const N = vehs.length;
      if (N <= 1) continue;
      vehs.sort((a, b) => a.s - b.s);
      const minHardGap = 2.0;
      for (let pass = 0; pass < 3; pass++) {
        let moved = false;
        for (let i = N - 1; i >= 0; i--) {
          const me = vehs[i];
          const j = (i + 1) % N;
          const leader = vehs[j];
          const rawDs = j > i ? (leader.s - me.s) : (L - me.s + leader.s);
          const minCenter = 0.5 * (leader.lengthM + me.lengthM) + minHardGap;
          if (rawDs < minCenter) {
            me.s = (((me.s - (minCenter - rawDs)) % L) + L) % L;
            me.v = Math.min(me.v, leader.v * 0.9);
            if (me.v < 0.05) me.v = 0;
            updateVehicleMeters(me, lane.rd);
            moved = true;
          }
        }
        vehs.sort((a, b) => a.s - b.s);
        if (!moved) break;
      }
    }
  }

  function resolveSegmentDef(segId) {
    if (roadById.has(segId)) {
      const rd = roadById.get(segId).rd;
      return { id: rd.id, pts: rd.pts, lengthM: Math.max(25, rd.length_m || 200), isFeeder: false };
    }
    if (feederById.has(segId)) {
      const fd = feederById.get(segId);
      return { id: fd.id, pts: fd.pts, lengthM: Math.max(25, fd.lengthM || 80), isFeeder: true };
    }
    return null;
  }

  function fallbackSegmentsForPostalRoute(raw, idx) {
    const key = `${raw.id || ''} ${raw.sector || ''} ${raw.name || ''}`.toLowerCase();
    if (key.includes('lakeside') || key.includes('bendlikon') || key.includes('seestrasse')) {
      return DEFAULT_POSTAL_ROUTES[0].segments;
    }
    if (key.includes('village') || key.includes('schwelle') || key.includes('dorf')) {
      return DEFAULT_POSTAL_ROUTES[1].segments;
    }
    if (key.includes('hilltop') || key.includes('stocken') || key.includes('weinberg')) {
      return DEFAULT_POSTAL_ROUTES[2].segments;
    }
    if (key.includes('commercial') || key.includes('sued') || key.includes('schooren') || key.includes('lindt')) {
      return DEFAULT_POSTAL_ROUTES[4].segments;
    }
    if (key.includes('residential') || key.includes('nord') || key.includes('paradies')) {
      return DEFAULT_POSTAL_ROUTES[3].segments;
    }
    return DEFAULT_POSTAL_ROUTES[idx % DEFAULT_POSTAL_ROUTES.length].segments;
  }

  function normalizePostalRoute(raw, idx, dow) {
    if (!raw || typeof raw !== 'object') return null;
    if (Array.isArray(raw.activeDays) && raw.activeDays.length > 0 && !raw.activeDays.includes(dow)) {
      return null;
    }
    let segIds = Array.isArray(raw.segments)
      ? raw.segments
      : (Array.isArray(raw.roadIds) ? raw.roadIds : (Array.isArray(raw.routeSegments) ? raw.routeSegments : []));
    if (segIds.length === 0) {
      segIds = fallbackSegmentsForPostalRoute(raw, idx);
    }
    const resolvedSegs = [];
    for (let i = 0; i < segIds.length; i++) {
      const sId = typeof segIds[i] === 'string' ? segIds[i] : (segIds[i] && (segIds[i].roadId || segIds[i].feederId || segIds[i].id));
      const def = sId ? resolveSegmentDef(sId) : null;
      if (def && def.pts && def.pts.length >= 2) resolvedSegs.push(def);
    }
    if (resolvedSegs.length === 0) return null;

    let windowsSec = raw.windowsSec;
    if (!Array.isArray(windowsSec) || windowsSec.length === 0) {
      if (Array.isArray(raw.windows) && raw.windows.length > 0) {
        windowsSec = raw.windows
          .filter((w) => !Array.isArray(w.days) || w.days.length === 0 || w.days.includes(dow))
          .map((w) => [
            (typeof w.startMin === 'number' ? w.startMin * 60 : (w.startHour || 8) * 3600),
            (typeof w.endMin === 'number' ? w.endMin * 60 : (w.endHour || 16) * 3600),
          ]);
      } else if (Array.isArray(raw.shifts) && raw.shifts.length > 0) {
        windowsSec = raw.shifts.map((sh) => [
          (typeof sh.startMin === 'number' ? sh.startMin * 60 : (sh.startHour || 8) * 3600),
          (typeof sh.endMin === 'number' ? sh.endMin * 60 : (sh.endHour || 16) * 3600),
        ]);
      } else {
        windowsSec = [[7.5 * 3600, 12.5 * 3600], [13.5 * 3600, 16.5 * 3600]];
      }
    }
    if (!Array.isArray(windowsSec) || windowsSec.length === 0) return null;

    const rawType = String(raw.vehicleType || raw.kind || '').toLowerCase();
    const vType = (rawType.includes('van') || rawType.includes('parcel')) ? 'parcel_van' : 'letter_scooter';
    const rawWaypoints = Array.isArray(raw.waypoints) ? raw.waypoints : [];
    const stopNames = Array.isArray(raw.stopNames) && raw.stopNames.length > 0
      ? raw.stopNames
      : (rawWaypoints.length > 0
        ? rawWaypoints.map((wp, si) => wp.label || wp.name || `Briefkasten ${si + 1}`)
        : (Array.isArray(raw.stops) && raw.stops.length > 0
          ? raw.stops.map((st, si) => (typeof st === 'string' ? st : (st.name || `Briefkasten ${si + 1}`)))
          : ['Post Filiale 8802 · Bahnhofstrasse 3', 'Briefkasten Stopp 1', 'Briefkasten Stopp 2', 'Briefkasten Stopp 3']));

    let avgDwell = (typeof raw.dwellSec === 'number' && raw.dwellSec >= 4) ? raw.dwellSec : null;
    if (avgDwell === null && rawWaypoints.length > 0) {
      let sum = 0;
      let cnt = 0;
      for (let wi = 0; wi < rawWaypoints.length; wi++) {
        if (typeof rawWaypoints[wi].dwellSec === 'number' && rawWaypoints[wi].dwellSec > 0) {
          sum += rawWaypoints[wi].dwellSec;
          cnt++;
        }
      }
      if (cnt > 0) avgDwell = clamp(sum / cnt, 5.0, 12.0);
    }

    return {
      id: raw.id || `post_veh_${idx}`,
      sector: raw.sector || raw.name || `Kilchberg Sektor ${idx + 1}`,
      vehicleType: vType,
      speedMps: (typeof raw.speedMps === 'number' && raw.speedMps > 1) ? raw.speedMps : (vType === 'parcel_van' ? 7.2 : 6.0),
      windowsSec,
      segments: resolvedSegs,
      stopNames,
      dwellSec: avgDwell !== null ? avgDwell : (vType === 'parcel_van' ? 9.0 : 7.5),
      phaseOffsetSec: (typeof raw.phaseOffsetSec === 'number' && Number.isFinite(raw.phaseOffsetSec)) ? raw.phaseOffsetSec : idx * 110,
    };
  }

  function has2DCollision(cand, checkVehs, checkPeds, checkCyclists = checkPeds, clockDetOnly = false) {
    if (checkVehs) {
      spatialGrid.queryRadius(cand.xM, cand.yM, 0.5 * (cand.lengthM || 5.0) + 12.5, 'veh', queryBuf);
      for (let q = 0; q < queryBuf.length; q++) {
        const other = queryBuf[q].data;
        if (!other || other.id === cand.id || other.isMotorway) continue;
        if (clockDetOnly) {
          const isDet = other.kind === 'bus' || other.kind === 'bus_artic'
            || other.isRegionalTransit || other.isCitizen;
          if (!isDet) continue;
        }
        if (checkVehicleOBBOverlap(cand, other)) return true;
      }
    }
    if (checkPeds) {
      spatialGrid.queryRadius(cand.xM, cand.yM, 0.5 * cand.lengthM + 2.0, 'ped', queryBuf);
      for (let q = 0; q < queryBuf.length; q++) {
        const ped = queryBuf[q].data;
        if (!ped) continue;
        const dx = ped.xM - cand.xM;
        const dy = ped.yM - cand.yM;
        const fwd = Math.abs(dx * cand.txM + dy * cand.tyM);
        const lat = Math.abs(-dx * cand.tyM + dy * cand.txM);
        if (fwd < 0.5 * cand.lengthM + 0.35 && lat < 1.15) return true;
      }
    }
    if (checkCyclists) {
      spatialGrid.queryRadius(cand.xM, cand.yM, 0.5 * cand.lengthM + 2.5, 'cyclist', queryBuf);
      for (let q = 0; q < queryBuf.length; q++) {
        const cyc = queryBuf[q].data;
        if (!cyc || cyc.id === cand.id) continue;
        if (clockDetOnly && !cyc.isCitizen) continue;
        const dx = cyc.xM - cand.xM;
        const dy = cyc.yM - cand.yM;
        const fwd = Math.abs(dx * cand.txM + dy * cand.tyM);
        const lat = Math.abs(-dx * cand.tyM + dy * cand.txM);
        if (fwd < 0.5 * cand.lengthM + 0.45 && lat < 1.25) return true;
      }
    }
    return false;
  }

  function compute2DForwardIDM(veh, v0, aMax = 2.0, bComf = 3.0, bEmerg = 6.5, s0 = 4.2, T = 1.25) {
    const vCur = Math.max(0, veh.v || 0);
    const vDes = Math.max(0.5, v0 || 7.0);
    let aFinal = aMax * (1.0 - Math.pow(vCur / vDes, 4));
    let hardStop = false;
    let yielding = false;
    const meHalfL = 0.5 * (veh.lengthM || 4.5);
    const meHalfW = vehicleHalfWidthM(veh);

    // 1. Vehicles ahead (including articulated bus front/rear halves)
    spatialGrid.queryRadius(veh.xM, veh.yM, meHalfL + 36.0, 'veh', queryBuf);
    for (let q = 0; q < queryBuf.length; q++) {
      const other = queryBuf[q].data;
      if (!other || other.id === veh.id || other.isMotorway) continue;
      const otherParts = (other.kind === 'bus_artic' && other.articFront && other.articRear)
        ? [other.articFront, other.articRear]
        : [other];
      const otherHalfW = vehicleHalfWidthM(other);
      const otherV = other.v || 0;
      for (let pi = 0; pi < otherParts.length; pi++) {
        const part = otherParts[pi];
        const dx = part.xM - veh.xM;
        const dy = part.yM - veh.yM;
        const fwd = dx * veh.txM + dy * veh.tyM;
        if (fwd <= -1.0) continue;
        const lat = Math.abs(-dx * veh.tyM + dy * veh.txM);
        const dot = veh.txM * part.txM + veh.tyM * part.tyM;

        if (dot > 0.55 && lat < meHalfW + otherHalfW + 0.65) {
          const gap = fwd - (meHalfL + 0.5 * part.lengthM);
          let aC;
          if (gap <= 1.8) {
            aC = -bEmerg;
            if (gap <= 1.0) hardStop = true;
          } else {
            const dv = vCur - otherV;
            const sStar = s0 + Math.max(0, vCur * T + (vCur * dv) / (2.0 * Math.sqrt(aMax * bComf)));
            aC = aMax * (1.0 - Math.pow(vCur / vDes, 4) - Math.pow(sStar / Math.max(0.4, gap), 2));
          }
          if (aC < aFinal) {
            aFinal = aC;
            if (aC < -0.35) yielding = true;
          }
        } else if (dot >= -0.50 && dot <= 0.55 && lat < 3.2 + otherHalfW && fwd > 0 && fwd < meHalfL + 18.0) {
          const otherFwd = -dx * part.txM - dy * part.tyM;
          const otherStoppedOutside = otherV < 0.25 && lat > meHalfW + otherHalfW + 0.35;
          if (!otherStoppedOutside && (otherFwd < fwd + 1.0 || veh.id > other.id)) {
            const gap = fwd - meHalfL - 0.5 * part.lengthM * Math.abs(dot) - otherHalfW - 1.4;
            let aC;
            if (gap <= 1.4) {
              aC = -bEmerg;
              if (gap <= 0.8) hardStop = true;
            } else {
              const sStar = 1.8 + Math.max(0, vCur * 1.1 + (vCur * vCur) / (2.0 * Math.sqrt(aMax * bComf)));
              aC = aMax * (1.0 - Math.pow(vCur / vDes, 4) - Math.pow(sStar / Math.max(0.4, gap), 2));
            }
            if (aC < aFinal) {
              aFinal = aC;
              yielding = true;
            }
          }
        }
      }
    }

    // 2. Pedestrians ahead in roadway cone
    spatialGrid.queryRadius(veh.xM, veh.yM, meHalfL + 14.0, 'ped', queryBuf);
    for (let q = 0; q < queryBuf.length; q++) {
      const ped = queryBuf[q].data;
      if (!ped) continue;
      const dx = ped.xM - veh.xM;
      const dy = ped.yM - veh.yM;
      const fwd = dx * veh.txM + dy * veh.tyM;
      const lat = Math.abs(-dx * veh.tyM + dy * veh.txM);
      const latLim = ped.state === 'crossing_cw' ? 1.35 : 1.0;
      if (lat >= latLim || fwd <= meHalfL - 0.2 || fwd >= meHalfL + 13.0) continue;
      const gap = fwd - meHalfL;
      let aP;
      if (gap <= 1.6) {
        aP = -bEmerg;
        hardStop = true;
      } else {
        const sStarP = 1.5 + Math.max(0, vCur * 1.0 + (vCur * vCur) / (2.0 * Math.sqrt(aMax * bComf)));
        aP = aMax * (1.0 - Math.pow(vCur / vDes, 4) - Math.pow(sStarP / Math.max(0.4, gap - 0.7), 2));
      }
      if (aP < aFinal) {
        aFinal = aP;
        yielding = true;
      }
    }

    return { a: clamp(aFinal, -bEmerg, aMax), hardStop, yielding };
  }

  function updatePostalVehicles(clockSnap) {
    const dow = clockSnap && typeof clockSnap.dayOfWeek === 'number' ? clockSnap.dayOfWeek : 3;
    const isSunday = clockSnap ? (clockSnap.isSunday === true || dow === 0) : false;
    if (isSunday) {
      postalVehicles = [];
      postalVehState.clear();
      return;
    }

    const secOfDay = clockSnap && typeof clockSnap.zurichSecOfDay === 'number' && Number.isFinite(clockSnap.zurichSecOfDay)
      ? (((clockSnap.zurichSecOfDay % 86400) + 86400) % 86400)
      : (currentMode === 'night' ? 22.25 * 3600 : (currentMode === 'sunset' ? 19.7 * 3600 : 14.37 * 3600));
    const isRewinding = !!(clockSnap && (clockSnap.isRewinding === true || (typeof clockSnap.speedMultiplier === 'number' && clockSnap.speedMultiplier < 0)));
    const isPaused = !!(clockSnap && clockSnap.isPaused === true);
    const isTimelapse = !!(clockSnap && clockSnap.isTimelapse === true);

    const sourceSpecs = (Array.isArray(postalSpecs) && postalSpecs.length > 0) ? postalSpecs : DEFAULT_POSTAL_ROUTES;
    const nextPostal = [];
    const activeIds = new Set();

    // Clear stale previous-frame postal vehicles before rebuilding spatialGrid
    postalVehicles = [];
    rebuildSpatialGrid(true);

    for (let i = 0; i < sourceSpecs.length; i++) {
      const route = normalizePostalRoute(sourceSpecs[i], i, dow);
      if (!route) continue;

      let activeWindow = null;
      for (let wi = 0; wi < route.windowsSec.length; wi++) {
        const [w0, w1] = route.windowsSec[wi];
        if (secOfDay >= w0 && secOfDay <= w1) {
          activeWindow = route.windowsSec[wi];
          break;
        }
      }
      if (!activeWindow) continue;

      const segs = route.segments;
      let totalLenM = 0;
      for (let si = 0; si < segs.length; si++) totalLenM += segs[si].lengthM;
      const nStops = Math.max(2, route.stopNames.length);
      const travelCycleSec = totalLenM / Math.max(2.0, route.speedMps);
      const dwellCycleSec = nStops * route.dwellSec;
      const fullCycleSec = Math.max(60, travelCycleSec + dwellCycleSec);

      const elapsedInWindow = (secOfDay - activeWindow[0]) + route.phaseOffsetSec;
      const cycT = ((elapsedInWindow % fullCycleSec) + fullCycleSec) % fullCycleSec;
      const segSlotSec = fullCycleSec / nStops;
      const stopSlotIdx = Math.floor(cycT / segSlotSec) % nStops;
      const slotLocalT = cycT - stopSlotIdx * segSlotSec;
      const moveSlotSec = Math.max(1.0, segSlotSec - route.dwellSec);

      const isDwelling = slotLocalT >= moveSlotSec;
      const moveFracInSlot = isDwelling ? 1.0 : clamp(slotLocalT / moveSlotSec, 0, 1);
      const analyticalFrac = clamp((stopSlotIdx + moveFracInSlot) / nStops, 0.005, 0.995);
      const analyticalDistM = analyticalFrac * totalLenM;

      const prevSt = postalVehState.get(route.id);
      let dtStep = 0;
      if (prevSt && typeof prevSt.lastSimT === 'number') {
        dtStep = lastTargetT - prevSt.lastSimT;
      }
      const forceSnap = !prevSt
        || isRewinding
        || isTimelapse
        || dtStep < -0.05
        || dtStep > 2.5
        || Math.abs(secOfDay - prevSt.lastSecOfDay) > 5.0;

      const isScooter = route.vehicleType === 'letter_scooter';
      const lengthM = isScooter ? 2.2 : 5.4;

      const mapDistToSeg = (dTotal) => {
        let dRem = ((dTotal % totalLenM) + totalLenM) % totalLenM;
        let sIdx = 0;
        while (sIdx < segs.length - 1 && dRem > segs[sIdx].lengthM) {
          dRem -= segs[sIdx].lengthM;
          sIdx++;
        }
        const sObj = segs[sIdx];
        const sFrac = clamp(dRem / Math.max(1, sObj.lengthM), 0.02, 0.98);
        return { segIdx: sIdx, seg: sObj, segFrac: sFrac };
      };

      const samplePostalAt = (pvObj, segObj, f) => {
        samplePtsMeters(segObj.pts, clamp(f, 0.02, 0.98), false, pvObj);
        if (isScooter) {
          const shoulderM = 1.45;
          pvObj.xM += pvObj.tyM * shoulderM;
          pvObj.yM -= pvObj.txM * shoulderM;
          const uvOut = metersToUv(pvObj.xM, pvObj.yM);
          pvObj.u = uvOut.u;
          pvObj.vCoord = uvOut.v;
        }
      };

      let curDistM = forceSnap ? analyticalDistM : prevSt.curDistM;
      let curV = forceSnap ? (isDwelling ? 0 : route.speedMps * 0.7) : prevSt.v;
      let mapped = mapDistToSeg(curDistM);

      const pv = {
        id: route.id,
        sector: route.sector,
        vehicleType: route.vehicleType,
        kind: route.vehicleType,
        roadId: mapped.seg.id,
        roadKind: mapped.seg.isFeeder ? 'feeder' : 'village',
        priority: 0,
        isMotorway: false,
        isFeeder: mapped.seg.isFeeder,
        isPostal: true,
        colorIdx: 4,
        lengthM,
        frac: curDistM / Math.max(1, totalLenM),
        segFrac: mapped.segFrac,
        segPts: mapped.seg.pts,
        currentStop: route.stopNames[stopSlotIdx] || route.sector,
        nextStop: route.stopNames[(stopSlotIdx + 1) % nStops] || route.sector,
        isDwelling,
        dwell: isDwelling ? Math.max(0, segSlotSec - slotLocalT) : 0,
        speedMps: isDwelling ? 0 : route.speedMps,
        v: curV,
        braking: isDwelling,
        yielding: false,
        blinker: isDwelling ? 'hazard' : 'none',
        headlightDim: 1.0,
        active: true,
        tripLabel: isScooter
          ? `Die Post E-Scooter · ${route.sector}`
          : `Die Post Paketwagen · ${route.sector}`,
        xM: 0,
        yM: 0,
        txM: 1,
        tyM: 0,
        u: 0.5,
        vCoord: 0.5,
      };

      samplePostalAt(pv, mapped.seg, mapped.segFrac);
      if (!Number.isFinite(pv.xM) || !Number.isFinite(pv.yM) || !Number.isFinite(pv.u) || !Number.isFinite(pv.vCoord)) {
        continue;
      }

      if (forceSnap) {
        if (has2DCollision(pv, true, true)) {
          let cleared = false;
          for (let tries = 1; tries <= 6; tries++) {
            const candDist = curDistM - tries * 4.5;
            const cm = mapDistToSeg(candDist);
            samplePostalAt(pv, cm.seg, cm.segFrac);
            if (!has2DCollision(pv, true, true)) {
              curDistM = ((candDist % totalLenM) + totalLenM) % totalLenM;
              mapped = cm;
              pv.roadId = cm.seg.id;
              pv.segPts = cm.seg.pts;
              pv.segFrac = cm.segFrac;
              pv.frac = curDistM / Math.max(1, totalLenM);
              curV = 0;
              pv.v = 0;
              pv.yielding = true;
              pv.braking = true;
              cleared = true;
              break;
            }
          }
          if (!cleared) {
            // Hold cleanly at current position with v=0 instead of blinking invisible
            curV = 0;
            pv.v = 0;
            pv.yielding = true;
            pv.braking = true;
          }
        }
      } else if (!isPaused && dtStep > 1e-4) {
        const dtClamp = Math.min(0.25, dtStep);
        if (isDwelling) {
          curV = Math.max(0, curV - 3.5 * dtClamp);
          pv.v = curV;
          pv.braking = true;
        } else {
          let lagM = analyticalDistM - curDistM;
          if (lagM < -totalLenM * 0.5) lagM += totalLenM;
          if (lagM > totalLenM * 0.5) lagM -= totalLenM;
          const vTarget = clamp(route.speedMps * clamp(1.0 + lagM * 0.012, 0.4, 1.25), 1.5, route.speedMps * 1.25);
          const idm = compute2DForwardIDM(pv, vTarget, 2.0, 3.0, 6.5, 4.5, 1.25);
          curV = idm.hardStop ? 0 : clamp(curV + idm.a * dtClamp, 0, vTarget);
          const candDist = (((curDistM + curV * dtClamp) % totalLenM) + totalLenM) % totalLenM;
          const cm = mapDistToSeg(candDist);
          const origX = pv.xM;
          const origY = pv.yM;
          const origU = pv.u;
          const origV = pv.vCoord;
          const origTx = pv.txM;
          const origTy = pv.tyM;
          samplePostalAt(pv, cm.seg, cm.segFrac);
          if (has2DCollision(pv, true, true)) {
            pv.xM = origX;
            pv.yM = origY;
            pv.u = origU;
            pv.vCoord = origV;
            pv.txM = origTx;
            pv.tyM = origTy;
            curV = 0;
            pv.v = 0;
            pv.yielding = true;
            pv.braking = true;
          } else {
            curDistM = candDist;
            mapped = cm;
            pv.roadId = cm.seg.id;
            pv.segPts = cm.seg.pts;
            pv.segFrac = cm.segFrac;
            pv.frac = curDistM / Math.max(1, totalLenM);
            pv.v = curV;
            pv.yielding = idm.yielding;
            pv.braking = idm.a < -0.5 || curV < 0.2;
          }
        }
      }

      if (pv.active) {
        activeIds.add(route.id);
        postalVehState.set(route.id, {
          curDistM,
          v: curV,
          lastSecOfDay: secOfDay,
          lastSimT: lastTargetT,
          segIdx: mapped.segIdx,
        });
        nextPostal.push(pv);
        spatialGrid.insert(pv.id, pv.xM, pv.yM, 0.5 * pv.lengthM + 1.5, 'veh', pv);
      }
    }

    for (const k of postalVehState.keys()) {
      if (!activeIds.has(k)) postalVehState.delete(k);
    }
    postalVehicles = nextPostal;
  }

  function evaluateCitizenTripPos(trip) {
    if (!trip || typeof trip !== 'object') return null;
    const pts = (trip.route && Array.isArray(trip.route.pts)) ? trip.route.pts : (Array.isArray(trip.pts) ? trip.pts : null);
    if (pts && pts.length >= 2) {
      const frac = clamp(typeof trip.frac === 'number' && Number.isFinite(trip.frac) ? trip.frac : 0.5, 0.001, 0.999);
      const out = { xM: 0, yM: 0, txM: 1, tyM: 0, u: 0.5, vCoord: 0.5 };
      samplePtsMeters(pts, frac, false, out);
      const n = pts.length;
      const i0 = Math.min(n - 2, Math.floor(frac * (n - 1)));
      const d16 = pts[i0] && typeof pts[i0][3] === 'number' ? pts[i0][3] : 32000;
      const pA = pts[i0];
      const pB = pts[i0 + 1];
      const headingRad = (pA && pB) ? Math.atan2(pB[1] - pA[1], pB[0] - pA[0]) : 0;
      return { u: out.u, v: out.vCoord, xM: out.xM, yM: out.yM, txM: out.txM, tyM: out.tyM, headingRad, d16, pts, frac };
    }
    if (typeof trip.u === 'number' && typeof trip.v === 'number' && Number.isFinite(trip.u) && Number.isFinite(trip.v)) {
      const mPos = uvToMeters(trip.u, trip.v);
      let txM = 1;
      let tyM = 0;
      if (typeof trip.tx === 'number' && typeof trip.ty === 'number' && Math.hypot(trip.tx, trip.ty) > 1e-4) {
        const mag = Math.hypot(trip.tx, trip.ty);
        txM = trip.tx / mag;
        tyM = trip.ty / mag;
      } else if (typeof trip.headingRad === 'number' && Number.isFinite(trip.headingRad)) {
        txM = Math.cos(trip.headingRad);
        tyM = Math.sin(trip.headingRad);
      }
      const headingRad = (typeof trip.headingRad === 'number' && Number.isFinite(trip.headingRad))
        ? trip.headingRad
        : null;
      return {
        u: trip.u,
        v: trip.v,
        xM: mPos.xM,
        yM: mPos.yM,
        txM,
        tyM,
        headingRad,
        d16: typeof trip.d16 === 'number' ? trip.d16 : 32000,
        pts: null,
        frac: typeof trip.frac === 'number' ? trip.frac : 0.5,
      };
    }
    return null;
  }

  function computePolylineLengthM(pts) {
    if (!pts || pts.length < 2) return 100;
    let total = 0;
    const a = { xM: 0, yM: 0 };
    const b = { xM: 0, yM: 0 };
    uvToMeters(pts[0][0], pts[0][1], a);
    for (let i = 1; i < pts.length; i++) {
      uvToMeters(pts[i][0], pts[i][1], b);
      total += Math.hypot(b.xM - a.xM, b.yM - a.yM);
      a.xM = b.xM;
      a.yM = b.yM;
    }
    return Math.max(10, total);
  }

  function syncCitizenVehicles(activeCarTrips = [], activeBikeTrips = [], clockSnap = null) {
    const nextCars = [];
    const nextBikes = [];
    const activeCarIds = new Set();

    const isRewinding = !!(clockSnap && (clockSnap.isRewinding === true || (typeof clockSnap.speedMultiplier === 'number' && clockSnap.speedMultiplier < 0)));
    const isPaused = !!(clockSnap && clockSnap.isPaused === true);
    const isTimelapse = !!(clockSnap && clockSnap.isTimelapse === true);
    const weekSec = clockSnap ? resolveTransitClockParams(clockSnap, lastTargetT, currentMode).weekSec : lastTargetT;

    // Clear stale previous-frame citizen vehicles before rebuilding spatialGrid
    citizenCars = [];
    citizenBikes = [];

    if (initialized) {
      rebuildSpatialGrid(true);
    }

    if (Array.isArray(activeCarTrips)) {
      for (let i = 0; i < activeCarTrips.length; i++) {
        const trip = activeCarTrips[i];
        const ev = evaluateCitizenTripPos(trip);
        if (!ev) continue;
        const id = trip.id || `citizen_car:${trip.citizenId || i}`;
        const rawIdx = typeof trip.colorIdx === 'number' ? Math.abs(Math.floor(trip.colorIdx)) : i;
        const safeColorIdx = SAFE_CITIZEN_CAR_COLORS[rawIdx % SAFE_CITIZEN_CAR_COLORS.length];
        const pts = ev.pts;
        const targetFrac = clamp(typeof trip.frac === 'number' && Number.isFinite(trip.frac) ? trip.frac : ev.frac, 0.001, 0.999);
        const nominalSpeed = trip.isParked ? 0 : (typeof trip.speedMps === 'number' ? trip.speedMps : 8.5);

        const prevSt = citizenCarState.get(id);
        let dtStep = 0;
        if (prevSt && typeof prevSt.lastSimT === 'number') {
          dtStep = lastTargetT - prevSt.lastSimT;
        }
        const sameRoute = !!(prevSt && pts && prevSt.pts === pts);
        const dClock = prevSt ? Math.abs(weekSec - prevSt.lastWeekSec) : 999;
        const forceSnap = !prevSt
          || !sameRoute
          || !pts
          || isRewinding
          || isTimelapse
          || dtStep < -0.05
          || dtStep > 2.5
          || dClock > 5.0;

        let curFrac = targetFrac;
        let curV = nominalSpeed * 0.7;
        let routeLenM = (trip.route && typeof trip.route.totalLenM === 'number' && trip.route.totalLenM > 1)
          ? trip.route.totalLenM
          : (sameRoute ? prevSt.routeLenM : (pts ? computePolylineLengthM(pts) : 200));

        if (trip.isParked) {
          // Parked citizen cars sit off the active roadway so they never block arterial lanes
          continue;
        }
        if (!forceSnap && sameRoute && prevSt.curFrac >= 0.994) {
          // Citizen car has already arrived at its destination curb cleanly — do not freeze in lane
          activeCarIds.add(id);
          citizenCarState.set(id, { ...prevSt, lastWeekSec: weekSec, lastSimT: lastTargetT });
          continue;
        }
        if (!forceSnap && sameRoute) {
          curFrac = prevSt.curFrac;
          curV = prevSt.v;
        }

        const evalAtFrac = (f) => {
          const out = { xM: 0, yM: 0, txM: 1, tyM: 0, u: 0.5, vCoord: 0.5 };
          samplePtsMeters(pts, clamp(f, 0.001, 0.999), false, out);
          const n = pts.length;
          const i0 = Math.min(n - 2, Math.floor(clamp(f, 0.001, 0.999) * (n - 1)));
          const d16 = pts[i0] && typeof pts[i0][3] === 'number' ? pts[i0][3] : ev.d16;
          const pA = pts[i0];
          const pB = pts[i0 + 1];
          const headingRad = (pA && pB) ? Math.atan2(pB[1] - pA[1], pB[0] - pA[0]) : ev.headingRad;
          return { u: out.u, vCoord: out.vCoord, xM: out.xM, yM: out.yM, txM: out.txM, tyM: out.tyM, headingRad, d16 };
        };

        const curPose = pts ? evalAtFrac(curFrac) : {
          u: ev.u, vCoord: ev.v, xM: ev.xM, yM: ev.yM, txM: ev.txM, tyM: ev.tyM, headingRad: ev.headingRad, d16: ev.d16,
        };

        const car = {
          id,
          citizenId: trip.citizenId || null,
          name: trip.name || trip.label || 'Kilchberg Resident',
          label: trip.label || `${trip.name || 'Resident'} · Car`,
          kind: 'citizen_car',
          roadId: trip.roadId || 'citizen_route',
          roadKind: 'village',
          priority: 0,
          isMotorway: false,
          isFeeder: false,
          isCitizen: true,
          lengthM: 4.5,
          colorIdx: safeColorIdx,
          isParked: !!trip.isParked,
          v: trip.isParked ? 0 : curV,
          braking: !!trip.isParked,
          yielding: false,
          blinker: 'none',
          headlightDim: 1.0,
          active: true,
          u: curPose.u,
          vCoord: curPose.vCoord,
          xM: curPose.xM,
          yM: curPose.yM,
          txM: curPose.txM,
          tyM: curPose.tyM,
          headingRad: curPose.headingRad,
          d16: curPose.d16,
          pts,
          frac: curFrac,
        };

        if (initialized) {
          if (forceSnap || !pts) {
            if (has2DCollision(car, true, true)) {
              let cleared = false;
              if (pts) {
                const stepF = 4.8 / Math.max(20, routeLenM);
                for (let tries = 1; tries <= 6; tries++) {
                  const candF = clamp(curFrac - tries * stepF, 0.001, 0.999);
                  const cp = evalAtFrac(candF);
                  car.u = cp.u; car.vCoord = cp.vCoord;
                  car.xM = cp.xM; car.yM = cp.yM;
                  car.txM = cp.txM; car.tyM = cp.tyM;
                  car.headingRad = cp.headingRad; car.d16 = cp.d16;
                  car.frac = candF;
                  if (!has2DCollision(car, true, true)) {
                    curFrac = candF;
                    curV = 0;
                    car.v = 0;
                    car.yielding = true;
                    car.braking = true;
                    cleared = true;
                    break;
                  }
                }
              }
              if (!cleared) {
                // Initial spawn / seek only: wait off-road in driveway until exit slot clears
                // (never appears & disappears mid-road)
                car.active = false;
              }
            }
          } else if (!isPaused && !trip.isParked && dtStep > 1e-4) {
            const dtClamp = Math.min(0.25, dtStep);
            // Smoothly pace toward targetFrac along route while obeying full 2D IDM car-following
            const lagM = (targetFrac - curFrac) * routeLenM;
            const vTarget = clamp(nominalSpeed * clamp(1.0 + lagM * 0.015, 0.35, 1.35), 1.5, nominalSpeed * 1.35);
            const idm = compute2DForwardIDM(car, vTarget, 2.2, 3.0, 6.5, 4.5, 1.25);
            let stuckT = prevSt ? (prevSt.stuckT || 0) : 0;
            if (curV < 0.8) {
              stuckT += dtClamp;
            } else if (curV >= 1.5) {
              stuckT = Math.max(0, stuckT - dtClamp * 2.0);
            }
            if (stuckT > 5.0) {
              // Deterministic deadlock creep for citizen cars
              curV = clamp(curV + 1.8 * dtClamp, 0, 3.5);
            } else {
              curV = idm.hardStop ? 0 : clamp(curV + idm.a * dtClamp, 0, vTarget);
            }
            const candFrac = clamp(curFrac + (curV * dtClamp) / Math.max(10, routeLenM), 0.001, 0.999);
            const candPose = evalAtFrac(candFrac);
            const origPose = {
              u: car.u, vCoord: car.vCoord, xM: car.xM, yM: car.yM, txM: car.txM, tyM: car.tyM, headingRad: car.headingRad, d16: car.d16,
            };
            car.u = candPose.u; car.vCoord = candPose.vCoord;
            car.xM = candPose.xM; car.yM = candPose.yM;
            car.txM = candPose.txM; car.tyM = candPose.tyM;
            car.headingRad = candPose.headingRad; car.d16 = candPose.d16;
            car.frac = candFrac;
            if (has2DCollision(car, true, false)) {
              // Hold smoothly at previous clear position (never 1-frame blink invisible mid-road)
              car.u = origPose.u; car.vCoord = origPose.vCoord;
              car.xM = origPose.xM; car.yM = origPose.yM;
              car.txM = origPose.txM; car.tyM = origPose.tyM;
              car.headingRad = origPose.headingRad; car.d16 = origPose.d16;
              car.frac = curFrac;
              curV = 0;
              car.v = 0;
              car.yielding = true;
              car.braking = true;
              // Only if persistently deadlocked > 10s, permanently retire trip (never reappears)
              if (stuckT > 10.0) {
                car.active = false;
                activeCarIds.add(id);
                citizenCarState.set(id, {
                  curFrac: 0.996,
                  v: 0,
                  stuckT: 0,
                  lastWeekSec: weekSec,
                  lastSimT: lastTargetT,
                  routeLenM,
                  pts,
                });
              }
            } else {
              curFrac = candFrac;
              car.v = curV;
              car.yielding = idm.yielding;
              car.braking = idm.a < -0.5 || curV < 0.2;
            }
            car._stuckT = stuckT;
          }
        }

        if (car.active) {
          activeCarIds.add(id);
          citizenCarState.set(id, {
            curFrac,
            v: curV,
            stuckT: car._stuckT || 0,
            lastWeekSec: weekSec,
            lastSimT: lastTargetT,
            routeLenM,
            pts,
          });
          nextCars.push(car);
          if (initialized) {
            spatialGrid.insert(car.id, car.xM, car.yM, 0.5 * car.lengthM + 1.5, 'veh', car);
          }
        }
      }
    }

    for (const k of citizenCarState.keys()) {
      if (!activeCarIds.has(k)) citizenCarState.delete(k);
    }

    if (Array.isArray(activeBikeTrips)) {
      for (let i = 0; i < activeBikeTrips.length; i++) {
        const trip = activeBikeTrips[i];
        const ev = evaluateCitizenTripPos(trip);
        if (!ev) continue;
        const bike = {
          id: trip.id || `citizen_bike:${trip.citizenId || i}`,
          citizenId: trip.citizenId || null,
          name: trip.name || trip.label || 'Kilchberg Cyclist',
          label: trip.label || `${trip.name || 'Resident'} · Bicycle`,
          kind: 'citizen_bike',
          colorIdx: typeof trip.colorIdx === 'number' ? Math.abs(Math.floor(trip.colorIdx)) : (i % 8),
          lengthM: 1.8,
          isMotorway: false,
          isCitizen: true,
          v: typeof trip.speedMps === 'number' ? trip.speedMps : 5.0,
          yielding: false,
          active: true,
          u: ev.u,
          vCoord: ev.v,
          xM: ev.xM,
          yM: ev.yM,
          txM: ev.txM,
          tyM: ev.tyM,
          headingRad: ev.headingRad,
          d16: ev.d16,
          pts: ev.pts,
          frac: ev.frac,
        };
        if (ev.pts) {
          // Raw polyline trip without pre-applied shoulder offset: shift onto Swiss right-hand shoulder
          bike.xM += bike.tyM * 1.88;
          bike.yM -= bike.txM * 1.88;
          const shUv = metersToUv(bike.xM, bike.yM);
          bike.u = shUv.u;
          bike.vCoord = shUv.v;
        }
        if (initialized && has2DCollision(bike, true, false)) {
          // Offset onto right shoulder to clear roadway vehicles
          bike.xM += bike.tyM * 1.8;
          bike.yM -= bike.txM * 1.8;
          const nudgedUv = metersToUv(bike.xM, bike.yM);
          bike.u = nudgedUv.u;
          bike.vCoord = nudgedUv.v;
          bike.yielding = true;
          if (has2DCollision(bike, true, false)) {
            bike.active = false;
          }
        }
        if (bike.active) {
          nextBikes.push(bike);
          if (initialized) {
            spatialGrid.insert(bike.id, bike.xM, bike.yM, 1.0, 'cyclist', bike);
          }
        }
      }
    }

    citizenCars = nextCars;
    citizenBikes = nextBikes;
    if (clockSnap) lastClockSnap = clockSnap;
    if (initialized) {
      refreshPositions(lastTargetT);
    }
    return { cars: citizenCars.length, bikes: citizenBikes.length };
  }

  function resolveTransitClockParams(clockSnap, fallbackTSec, fallbackMode) {
    if (clockSnap && typeof clockSnap === 'object') {
      const secOfDay = wrapSecOfDay(
        typeof clockSnap.zurichSecOfDay === 'number' && Number.isFinite(clockSnap.zurichSecOfDay)
          ? clockSnap.zurichSecOfDay
          : 12 * 3600,
      );
      const dow = (typeof clockSnap.dayOfWeek === 'number' && Number.isFinite(clockSnap.dayOfWeek))
        ? (((Math.floor(clockSnap.dayOfWeek) % 7) + 7) % 7)
        : 3;
      const isSunday = clockSnap.isSunday === true || dow === 0;
      const isWeekend = clockSnap.isWeekend === true || dow === 0 || dow === 6;
      return { secOfDay, dow, isWeekend, isSunday, weekSec: dow * SEC_PER_DAY + secOfDay };
    }
    const baseHour = fallbackMode === 'night' ? 2.5 : (fallbackMode === 'sunset' ? 19.5 : 12.5);
    const secOfDay = wrapSecOfDay(baseHour * 3600 + (Number.isFinite(fallbackTSec) ? fallbackTSec : 0));
    const dow = 3; // Wednesday fallback
    return { secOfDay, dow, isWeekend: false, isSunday: false, weekSec: dow * SEC_PER_DAY + secOfDay };
  }

  /**
   * 100% Analytical 2-sub-lane A3 Motorway through-traffic (NB & SB).
   * Pure function of (zurichSecOfDay, dayOfWeek) — bit-for-bit identical on rewind/FF/jump.
   * Respects Swiss Sonntagsfahrverbot & Nachtfahrverbot (22:00-05:00) for heavy trucks.
   */
  function syncA3MotorwayTraffic(clockSnap, fallbackTSec, fallbackMode) {
    const params = resolveTransitClockParams(clockSnap, fallbackTSec, fallbackMode);
    const { weekSec } = params;

    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      if (!lane.isMotorway) continue;
      const rd = lane.rd;
      const L = Math.max(100, rd.length_m || 955);
      const dirIdx = rd.id === 'a3_motorway_1' ? 1 : 0;
      const nextVehs = [];

      // Two authentic Swiss Autobahn sub-lanes per carriageway:
      // Right cruising lane (+1.95 m, 23.5 m/s ≈ 85 km/h): cars, delivery vans, Swiss LKW trucks
      // Left overtaking lane (-1.95 m, 31.0 m/s ≈ 112 km/h): fast passenger cars
      const subLaneDefs = [
        { code: 'r', offsetM: 1.95, speedMps: 23.5, slots: 10, ranks: A3_RIGHT_SLOT_RANK, volScale: 8.2 },
        { code: 'l', offsetM: -1.95, speedMps: 31.0, slots: 8, ranks: A3_LEFT_SLOT_RANK, volScale: 6.5 },
      ];

      for (let sIdx = 0; sIdx < subLaneDefs.length; sIdx++) {
        const sl = subLaneDefs[sIdx];
        const lapsPerWeek = Math.max(1, Math.round(SEC_PER_WEEK / (L / sl.speedMps)));
        const lapSec = SEC_PER_WEEK / lapsPerWeek;
        const subVehs = [];

        for (let k = 0; k < sl.slots; k++) {
          const basePhase = (k + (dirIdx * 0.37) + (sIdx * 0.19)) / sl.slots;
          const uRaw = (weekSec / lapSec) + basePhase;
          const cycleIdx = Math.floor(uRaw);
          const frac = uRaw - cycleIdx;
          const wrappedCycleIdx = ((cycleIdx % lapsPerWeek) + lapsPerWeek) % lapsPerWeek;

          // Evaluate volume & vehicle class strictly at tEntry so vehicles NEVER pop in/out mid-highway
          const tEntryWeekSec = ((((wrappedCycleIdx - basePhase) * lapSec) % SEC_PER_WEEK) + SEC_PER_WEEK) % SEC_PER_WEEK;
          const entryDow = Math.floor(tEntryWeekSec / SEC_PER_DAY) % 7;
          const entrySecOfDay = tEntryWeekSec - entryDow * SEC_PER_DAY;
          const entryHour = entrySecOfDay / 3600;
          const isSundayAtEntry = entryDow === 0;
          const isWeekendAtEntry = entryDow === 0 || entryDow === 6;

          // a3_motorway_0 runs SW -> NE (towards Zürich)
          const volAtEntry = evalA3VolumeFactor(entrySecOfDay, isWeekendAtEntry, isSundayAtEntry)
            * evalCommuteDirectionBias(entrySecOfDay, entryDow, dirIdx === 0);
          const activeSlots = Math.max(1, Math.min(sl.slots, Math.round(volAtEntry * sl.volScale)));
          if (sl.ranks[k] >= activeSlots) continue;

          const h = transitHash32(dirIdx * 31 + sIdx * 17 + 7, wrappedCycleIdx, k);
          // Small deterministic per-cycle longitudinal jitter (±6 m max; slot spacing >= 95 m)
          const jitterM = (((h & 0xff) / 255) - 0.5) * 12.0;
          const s = clamp(frac * L + jitterM, 0.8, L - 0.8);

          let vehicleClass = 'car';
          let lengthM = 4.6;
          let colorIdx = SAFE_CITIZEN_CAR_COLORS[(h >>> 8) % SAFE_CITIZEN_CAR_COLORS.length];
          let label = 'A3 Motorway Car';

          if (sl.code === 'r') {
            const clsRoll = ((h >>> 16) % 100);
            const truckBanned = isSundayAtEntry || entryHour >= 22.0 || entryHour < 5.0;
            if (!truckBanned && clsRoll < 18) {
              vehicleClass = 'truck';
              lengthM = 11.2;
              colorIdx = A3_TRUCK_COLORS[(h >>> 8) % A3_TRUCK_COLORS.length];
              label = 'A3 Motorway Truck';
            } else if (clsRoll < (truckBanned ? 32 : 45)) {
              vehicleClass = 'van';
              lengthM = 5.8;
              colorIdx = TRANSIT_VAN_COLORS[(h >>> 8) % TRANSIT_VAN_COLORS.length];
              label = 'A3 Motorway Van';
            }
          }

          const veh = {
            id: `transit:${rd.id}:${sl.code}:${k}`,
            kind: vehicleClass,
            vehicleClass,
            corridor: 'a3_motorway',
            isRegionalTransit: true,
            isAnalytical: true,
            subLane: sl.code,
            laneOffsetM: sl.offsetM,
            colorIdx,
            roadId: rd.id,
            roadKind: 'motorway',
            priority: 0,
            isMotorway: true,
            isFeeder: false,
            s,
            v: sl.speedMps,
            a: 0,
            v0: sl.speedMps,
            lengthM,
            aMax: 2.0,
            bComf: 2.8,
            bEmerg: 6.5,
            s0: 18.0,
            T: 1.6,
            isDwelling: false,
            braking: false,
            yielding: false,
            blinker: 'none',
            headlightDim: 1.0,
            tripLabel: label,
            xM: 0,
            yM: 0,
            txM: 1,
            tyM: 0,
            u: 0.5,
            vCoord: 0.5,
            _pedHardStop: false,
          };
          subVehs.push(veh);
        }

        // Guarantee strict 1D minimum headway (>= 14 m) within each sub-lane
        if (subVehs.length > 1) {
          subVehs.sort((a, b) => a.s - b.s);
          const minHeadway = 14.0;
          for (let i = subVehs.length - 1; i >= 0; i--) {
            const me = subVehs[i];
            const j = (i + 1) % subVehs.length;
            const leader = subVehs[j];
            const rawDs = j > i ? (leader.s - me.s) : (L - me.s + leader.s);
            const minCenter = 0.5 * (leader.lengthM + me.lengthM) + minHeadway;
            if (rawDs < minCenter) {
              me.s = (((me.s - (minCenter - rawDs)) % L) + L) % L;
            }
          }
        }

        for (let i = 0; i < subVehs.length; i++) {
          updateVehicleMeters(subVehs[i], rd);
          nextVehs.push(subVehs[i]);
        }
      }

      lane.vehicles = nextVehs;
    }
  }

  function makeSeestrasseTransitVehicle(lane, slot, s, speedMps, hashVal, profileSpeedFactor) {
    const rd = lane.rd;
    const isVan = ((hashVal >>> 16) % 100) < 25; // ~75% cars, ~25% delivery vans (NO heavy trucks on Seestrasse)
    const vehicleClass = isVan ? 'van' : 'car';
    const lengthM = isVan ? 5.8 : 4.6;
    const colorIdx = isVan
      ? TRANSIT_VAN_COLORS[(hashVal >>> 8) % TRANSIT_VAN_COLORS.length]
      : SAFE_CITIZEN_CAR_COLORS[(hashVal >>> 8) % SAFE_CITIZEN_CAR_COLORS.length];
    const v0 = Math.max(4.5, speedMps * profileSpeedFactor);
    const veh = {
      id: `transit:${rd.id}:${slot}`,
      transitSlot: slot,
      kind: vehicleClass,
      vehicleClass,
      corridor: 'seestrasse',
      isRegionalTransit: true,
      colorIdx,
      roadId: rd.id,
      roadKind: rd.kind,
      priority: roadKindPriority(rd.kind),
      isMotorway: false,
      isFeeder: false,
      s,
      v: v0 * 0.84,
      a: 0,
      v0,
      lengthM,
      aMax: isVan ? 1.9 : 2.1,
      bComf: 2.8,
      bEmerg: 6.5,
      s0: 8.0,
      T: 1.4,
      isDwelling: false,
      braking: false,
      yielding: false,
      blinker: 'none',
      headlightDim: 1.0,
      tripLabel: isVan ? 'Seestrasse Transit Van' : 'Seestrasse Transit Car',
      xM: 0,
      yM: 0,
      txM: 1,
      tyM: 0,
      u: 0.5,
      vCoord: 0.5,
      _pedHardStop: false,
    };
    updateVehicleMeters(veh, rd);
    return veh;
  }

  /**
   * Bidirectional Seestrasse regional transit traffic (Wollishofen <-> Rüschlikon/Thalwil),
   * independent of local citizens and obeying full IDM, crosswalk, bus & pedestrian safety.
   */
  function syncSeestrasseRegionalTraffic(clockSnap, forceAnalytical) {
    if (!clockSnap || lanes.length === 0) return;
    const params = resolveTransitClockParams(clockSnap, lastTargetT, currentMode);
    const { secOfDay, isWeekend, isSunday, weekSec } = params;
    const seestrasseVol = evalSeestrasseVolumeFactor(secOfDay, isWeekend, isSunday);
    const targetByDir = [
      Math.max(2, Math.min(16, Math.round(13 * seestrasseVol * evalCommuteDirectionBias(secOfDay, params.dow, false)))),
      Math.max(2, Math.min(16, Math.round(13 * seestrasseVol * evalCommuteDirectionBias(secOfDay, params.dow, true)))),
    ];
    const profile = getDiurnalProfile(currentMode);
    const doAnalytical = !!forceAnalytical || !seestrasseTransitInitialized;

    let anyModified = false;

    if (doAnalytical) {
      // Strip stale non-bus vehicles from ALL Seestrasse lanes BEFORE analytical placement
      // so neither lane collides with stale vehicles from the previous timestamp.
      for (let li = 0; li < lanes.length; li++) {
        const lane = lanes[li];
        if (lane.rd.id !== 'seestrasse_sb' && lane.rd.id !== 'seestrasse_nb') continue;
        const kept = [];
        for (let i = 0; i < lane.vehicles.length; i++) {
          const v = lane.vehicles[i];
          if (v.kind === 'bus' || v.kind === 'bus_artic') kept.push(v);
        }
        lane.vehicles = kept;
      }
      // Clear stale previous-timestamp postalVehicles (re-projected immediately after by updatePostalVehicles)
      postalVehicles = [];
      // Keep built-in crosswalk occupancy strictly clock-deterministic on analytical jumps
      if (!useExternalCrosswalks) {
        updateCrosswalkOccupancy(weekSec);
      }
      // Rebuild spatial grid once after stripping all stale Seestrasse vehicles
      rebuildSpatialGrid(true);
    }

    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      if (lane.rd.id !== 'seestrasse_sb' && lane.rd.id !== 'seestrasse_nb') continue;
      const rd = lane.rd;
      const L = Math.max(200, rd.length_m || 2432);
      const dirIdx = rd.id === 'seestrasse_nb' ? 1 : 0;
      const targetPerDir = targetByDir[dirIdx];

      if (doAnalytical) {
        const vNominal = 10.6;
        const lapsPerWeek = Math.max(1, Math.round(SEC_PER_WEEK / (L / vNominal)));
        const lapSec = SEC_PER_WEEK / lapsPerWeek;
        const nSlots = 16;

        for (let k = 0; k < nSlots; k++) {
          if (SEESTRASSE_SLOT_RANK[k] >= targetPerDir) continue;
          const phase = (k + dirIdx * 0.43 + 0.11) / nSlots;
          const uRaw = (weekSec / lapSec) + phase;
          const cycleIdx = Math.floor(uRaw);
          const frac = uRaw - cycleIdx;
          const wrappedCycleIdx = ((cycleIdx % lapsPerWeek) + lapsPerWeek) % lapsPerWeek;
          const h = transitHash32(101 + dirIdx * 29, wrappedCycleIdx, k);
          const speedVar = 0.92 + ((h & 0x3f) / 63) * 0.14;
          const desiredS = clamp(frac * L, 12.0, L - 12.0);
          const veh = makeSeestrasseTransitVehicle(lane, k, desiredS, vNominal * speedVar, h, profile.speedFactor);

          // Find clear 1D position around buses and already-placed regional transit vehicles
          veh.s = findClearSOnLane(lane, veh.s, veh.lengthM);
          updateVehicleMeters(veh, rd);

          // Nudge behind any occupied crosswalk so we never spawn inside a zebra crossing
          for (let ci = 0; ci < lane.crosswalks.length; ci++) {
            const cwBind = lane.crosswalks[ci];
            const cwSt = crosswalkStates[cwBind.cwIdx];
            if (!cwSt || !cwSt.occupied) continue;
            let dCw = cwBind.sM - veh.s;
            if (dCw < -L * 0.5) dCw += L;
            if (dCw > L * 0.5) dCw -= L;
            if (Math.abs(dCw) < 0.5 * veh.lengthM + 4.2) {
              veh.s = (((cwBind.sM - 0.5 * veh.lengthM - 5.0) % L) + L) % L;
              veh.v = 0;
              veh.braking = true;
              veh.yielding = true;
              updateVehicleMeters(veh, rd);
            }
          }

          // Check 2D clearance against clock-deterministic vehicles (buses, Seestrasse transit, citizen cars),
          // pedestrians, and citizen bikes (simTime-driven feeders/local cars/road cyclists yield in resolve2DOverlapsPostStep)
          if (has2DCollision(veh, true, true, true, true)) {
            let cleared = false;
            for (let tries = 1; tries <= 6; tries++) {
              veh.s = (((veh.s - 6.5) % L) + L) % L;
              updateVehicleMeters(veh, rd);
              if (!has2DCollision(veh, true, true, true, true)) {
                veh.v = 0;
                veh.braking = true;
                veh.yielding = true;
                cleared = true;
                break;
              }
            }
            if (!cleared) continue;
          }

          lane.vehicles.push(veh);
          spatialGrid.insert(veh.id, veh.xM, veh.yM, 0.5 * veh.lengthM + 1.5, 'veh', veh);
        }
        lane.vehicles.sort((a, b) => a.s - b.s);
        anyModified = true;
      } else {
        // Normal forward stepping: strip any leftover legacy cars, then smoothly reconcile count at corridor ends
        let transitCount = 0;
        const usedSlots = new Set();
        for (let i = lane.vehicles.length - 1; i >= 0; i--) {
          const v = lane.vehicles[i];
          if (v.kind === 'bus' || v.kind === 'bus_artic') continue;
          if (!v.isRegionalTransit) {
            lane.vehicles.splice(i, 1);
            anyModified = true;
            continue;
          }
          transitCount++;
          if (typeof v.transitSlot === 'number') usedSlots.add(v.transitSlot);
        }

        if (transitCount < targetPerDir) {
          // Spawn at most 1 regional transit vehicle at corridor entry when clear by >= 22 m
          const entryS = 14.0;
          let entryClear = true;
          for (let i = 0; i < lane.vehicles.length; i++) {
            const other = lane.vehicles[i];
            let d = Math.abs(other.s - entryS);
            d = Math.min(d, L - d);
            if (d < 22.0 + 0.5 * other.lengthM) {
              entryClear = false;
              break;
            }
          }
          if (entryClear) {
            let freeSlot = -1;
            for (let k = 0; k < 16; k++) {
              if (!usedSlots.has(k)) {
                freeSlot = k;
                break;
              }
            }
            if (freeSlot >= 0) {
              const h = transitHash32(211 + dirIdx * 37, Math.floor(weekSec / 15), freeSlot);
              const speedVar = 0.92 + ((h & 0x3f) / 63) * 0.14;
              const cand = makeSeestrasseTransitVehicle(lane, freeSlot, entryS, 10.6 * speedVar, h, profile.speedFactor);
              rebuildSpatialGrid(true);
              if (!has2DCollision(cand, true, true)) {
                lane.vehicles.push(cand);
                lane.vehicles.sort((a, b) => a.s - b.s);
                anyModified = true;
              }
            }
          }
        } else if (transitCount > targetPerDir) {
          // Retire excess regional transit vehicles cleanly as they exit/wrap the corridor
          for (let i = lane.vehicles.length - 1; i >= 0 && transitCount > targetPerDir; i--) {
            const v = lane.vehicles[i];
            if (!v.isRegionalTransit) continue;
            if (v.s > L - 42.0 || v.s < 22.0) {
              lane.vehicles.splice(i, 1);
              transitCount--;
              anyModified = true;
            }
          }
        }
      }
    }

    seestrasseTransitInitialized = true;
    if (anyModified) {
      enforce1DSameLaneClearance();
      resolve2DOverlapsPostStep();
    }
  }

  function updateTransitTelemetry(clockSnap, fallbackTSec, fallbackMode) {
    const params = resolveTransitClockParams(clockSnap, fallbackTSec, fallbackMode);
    const a3Vol = evalA3VolumeFactor(params.secOfDay, params.isWeekend, params.isSunday);
    const seeVol = evalSeestrasseVolumeFactor(params.secOfDay, params.isWeekend, params.isSunday);

    let a3Count = 0;
    let seestrasseCount = 0;
    let car = 0;
    let van = 0;
    let truck = 0;

    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      const vehs = lane.vehicles;
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i];
        if (!v.isRegionalTransit) continue;
        if (v.corridor === 'a3_motorway' || lane.isMotorway) {
          a3Count++;
        } else if (v.corridor === 'seestrasse') {
          seestrasseCount++;
        } else {
          continue;
        }
        const cls = v.vehicleClass || v.kind;
        if (cls === 'truck') truck++;
        else if (cls === 'van') van++;
        else car++;
      }
    }

    const totalTransit = a3Count + seestrasseCount;
    const round4 = (x) => Math.round(x * 10000) / 10000;
    transitTelemetry = {
      a3Count,
      seestrasseCount,
      totalTransit,
      byClass: { car, van, truck },
      volumeFactor: round4((a3Vol + seeVol) * 0.5),
      a3VolumeFactor: round4(a3Vol),
      seestrasseVolumeFactor: round4(seeVol),
    };
  }

  function getTransitTrafficTelemetry() {
    return {
      a3Count: transitTelemetry.a3Count,
      seestrasseCount: transitTelemetry.seestrasseCount,
      totalTransit: transitTelemetry.totalTransit,
      byClass: { ...transitTelemetry.byClass },
      volumeFactor: transitTelemetry.volumeFactor,
      a3VolumeFactor: transitTelemetry.a3VolumeFactor,
      seestrasseVolumeFactor: transitTelemetry.seestrasseVolumeFactor,
    };
  }

  function stepRewindBackground(dt) {
    const stepDt = clamp(dt, 0.01, 0.25);
    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      if (lane.isMotorway) continue;
      const L = lane.rd.length_m;
      const vehs = lane.vehicles;
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i];
        if (v.kind === 'bus' || v.kind === 'bus_artic') continue;
        const speed = Math.max(2.0, v.v0 * 0.75);
        v.s = (((v.s - speed * stepDt) % L) + L) % L;
        v.v = speed;
        updateVehicleMeters(v, lane.rd);
      }
      vehs.sort((a, b) => a.s - b.s);
    }
    for (let i = 0; i < cyclists.length; i++) {
      const cyc = cyclists[i];
      const lane = lanes[cyc.laneIdx];
      if (!lane) continue;
      const L = lane.rd.length_m;
      cyc.s = (((cyc.s - cyc.vBase * stepDt) % L) + L) % L;
      updateCyclistMeters(cyc, lane.rd);
    }
    enforce1DSameLaneClearance();
    resolve2DOverlapsPostStep();
  }

  function updateToTime(tSec, mode = 'day', externalCrosswalkOcc = null, liveMode = false, clockSnap = null) {
    const safeT = Number.isFinite(tSec) ? Math.max(0, Math.min(MAX_SIM_TIME, tSec)) : 0;
    const normMode = (mode === 'sunset' || mode === 'night') ? mode : 'day';

    const hasClock = !!(clockSnap && typeof clockSnap === 'object');
    const jumpChanged = hasClock && typeof clockSnap.jumpNonce === 'number' && clockSnap.jumpNonce !== lastClockJumpNonce;
    const isPaused = hasClock && clockSnap.isPaused === true;
    const isRewinding = hasClock && (clockSnap.isRewinding === true || (typeof clockSnap.speedMultiplier === 'number' && clockSnap.speedMultiplier < 0));
    const speedMag = hasClock && typeof clockSnap.speedMultiplier === 'number' ? Math.abs(clockSnap.speedMultiplier) : 1;

    const isTimelapse = hasClock && clockSnap.isTimelapse === true;
    const tlMotionRate = (isTimelapse && typeof clockSnap.timelapseMotionRate === 'number' && Number.isFinite(clockSnap.timelapseMotionRate))
      ? Math.max(1, Math.min(16, clockSnap.timelapseMotionRate))
      : 1;

    let clockDiscontinuity = false;
    let curClockWeekSec = null;
    if (hasClock) {
      curClockWeekSec = resolveTransitClockParams(clockSnap, safeT, normMode).weekSec;
      if (lastClockWeekSec !== null && !isTimelapse) {
        let dWeekSec = curClockWeekSec - lastClockWeekSec;
        if (dWeekSec > SEC_PER_WEEK * 0.5) dWeekSec -= SEC_PER_WEEK;
        if (dWeekSec < -SEC_PER_WEEK * 0.5) dWeekSec += SEC_PER_WEEK;
        const allowedDrift = Math.max(5.0, Math.abs(safeT - simTime) * Math.max(2, speedMag) + 3.0);
        if (Math.abs(dWeekSec) > allowedDrift) {
          clockDiscontinuity = true;
        }
      }
      lastClockSnap = clockSnap;
      if (typeof clockSnap.jumpNonce === 'number') {
        lastClockJumpNonce = clockSnap.jumpNonce;
      }
    }

    if (isTimelapse && initialized && normMode !== currentMode) {
      currentMode = normMode;
    }

    const isDet = !!(hasClock && clockSnap.clockMode === 'deterministic');
    let useBracketed = !isDet;
    const refPrevT = lastTargetT >= 0 ? lastTargetT : simTime;
    const canLiveCatchup = !!(liveMode && initialized && normMode === currentMode && safeT >= refPrevT - 1e-6);
    const needReset = !initialized
      || normMode !== currentMode
      || weatherClass !== seededWeatherClass
      || (!isRewinding && !isPaused && safeT < refPrevT - 1e-6)
      || (!canLiveCatchup && !isRewinding && !isPaused && (safeT - simTime) > 2.0);

    if (needReset) {
      const tStart = safeT <= 60 ? 0 : Math.floor(safeT - 60);
      const prevUseExternal = useExternalCrosswalks;
      seestrasseTransitInitialized = false;
      seededWeatherClass = weatherClass;
      resetState(normMode, tStart);
      if (hasClock) {
        syncScheduledBuses(clockSnap, true);
        syncSeestrasseRegionalTraffic(clockSnap, true);
      }
      let guard = 0;
      while (simTime + FIXED_DT <= safeT + 1e-9 && guard < 2400) {
        if (safeT - simTime > 2.0) {
          useExternalCrosswalks = false;
          step(FIXED_DT, null);
        } else {
          useExternalCrosswalks = prevUseExternal;
          step(FIXED_DT, externalCrosswalkOcc);
        }
        guard++;
      }
      if (useBracketed && simTime < safeT - 1e-7) {
        useExternalCrosswalks = prevUseExternal;
        step(FIXED_DT, externalCrosswalkOcc);
      }
      useExternalCrosswalks = prevUseExternal || !!externalCrosswalkOcc;
      if (hasClock) {
        syncScheduledBuses(clockSnap, true);
        syncSeestrasseRegionalTraffic(clockSnap, true);
      }
    } else if (isPaused) {
      if (jumpChanged || clockDiscontinuity) {
        syncScheduledBuses(clockSnap, true);
        syncSeestrasseRegionalTraffic(clockSnap, true);
      }
    } else if (isRewinding) {
      const dtAbs = Math.min(0.25, Math.max(FIXED_DT, Math.abs(safeT - simTime) * Math.min(4, speedMag)));
      stepRewindBackground(dtAbs);
      simTime = safeT;
      syncScheduledBuses(clockSnap, true);
      syncSeestrasseRegionalTraffic(clockSnap, true);
    } else if (canLiveCatchup) {
      let guard = 0;
      const maxSubsteps = isTimelapse ? Math.min(6, Math.max(2, Math.ceil(tlMotionRate * 0.55))) : 4;
      if (useBracketed) {
        while (simTime < safeT - 1e-7 && guard < maxSubsteps) {
          step(FIXED_DT, externalCrosswalkOcc);
          guard++;
        }
      } else {
        while (simTime + FIXED_DT <= safeT + 1e-9 && guard < maxSubsteps) {
          step(FIXED_DT, externalCrosswalkOcc);
          guard++;
        }
      }
      if (safeT - simTime > (isTimelapse ? 0.35 : 0.10)) {
        simTime = safeT;
      }
      if (hasClock) {
        const forceSync = isTimelapse ? jumpChanged : (jumpChanged || clockDiscontinuity || speedMag > 4);
        syncScheduledBuses(clockSnap, forceSync);
        syncSeestrasseRegionalTraffic(clockSnap, forceSync);
      }
    } else {
      let guard = 0;
      if (useBracketed) {
        while (simTime < safeT - 1e-7 && guard < 80) {
          step(FIXED_DT, externalCrosswalkOcc);
          guard++;
        }
      } else {
        while (simTime + FIXED_DT <= safeT + 1e-9 && guard < 80) {
          step(FIXED_DT, externalCrosswalkOcc);
          guard++;
        }
      }
      if (hasClock) {
        const forceSync = jumpChanged || clockDiscontinuity || speedMag > 4;
        syncScheduledBuses(clockSnap, forceSync);
        syncSeestrasseRegionalTraffic(clockSnap, forceSync);
      }
    }

    lastClockWeekSec = hasClock ? curClockWeekSec : null;

    // Always sync analytical A3 motorway through-traffic (works both with clockSnap and legacy mode fallback)
    syncA3MotorwayTraffic(hasClock ? clockSnap : null, safeT, normMode);

    if (hasClock) {
      updatePostalVehicles(clockSnap);
    }

    lastBracketedMode = useBracketed;
    if (useBracketed) {
      subStepRem = (isPaused || jumpChanged || clockDiscontinuity || FIXED_DT <= 0)
        ? FIXED_DT
        : clamp(1.0 - (simTime - safeT) / FIXED_DT, 0, 1) * FIXED_DT;
    } else {
      subStepRem = (isPaused || needReset || jumpChanged || clockDiscontinuity)
        ? 0
        : Math.max(0, Math.min(FIXED_DT, safeT - simTime));
    }
    lastTargetT = safeT;
    updateTransitTelemetry(hasClock ? clockSnap : null, safeT, normMode);
    refreshPositions(safeT);
    return getTransitSnapshot();
  }

  function getStats() {
    if (statsDueAt !== null) {
      const at = statsDueAt;
      statsDueAt = null;
      countStats(at);
    }
    return { ...stats };
  }

  function getBusTelemetry() {
    const out = [];
    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      const L = Math.max(1, lane.rd.length_m);
      for (let i = 0; i < lane.vehicles.length; i++) {
        const v = lane.vehicles[i];
        if (v.kind !== 'bus' && v.kind !== 'bus_artic') continue;
        const frac = clamp(v.s / L, 0, 1);
        out.push({
          id: v.id,
          specId: v.specId || null,
          lineId: v.routeNum || '161',
          line: v.routeNum || '161',
          direction: v.direction || 'forward',
          roadId: v.roadId,
          vehicleType: v.kind === 'bus_artic' ? 'bus_artic' : 'bus_rigid',
          scheduledDepartureHHMM: v.scheduledDepartureHHMM || null,
          nextStop: v.nextStopName || (v.stopsM && v.stopsM[v.nextStopIdx % Math.max(1, v.stopsM.length)] ? v.stopsM[v.nextStopIdx % v.stopsM.length].name : null),
          frac: Math.round(frac * 10000) / 10000,
          u: Math.round((v.u || 0) * 100000) / 100000,
          v: Math.round((v.vCoord || 0) * 100000) / 100000,
          dwell: v.isDwelling ? Math.round(Math.max(0, v.dwellTimer) * 10) / 10 : 0,
          isDwelling: !!v.isDwelling,
          speedKmh: Math.round((v.v || 0) * 3.6),
          active: true,
        });
      }
    }
    return out;
  }

  function getPostalTelemetry() {
    const out = [];
    for (let i = 0; i < postalVehicles.length; i++) {
      const pv = postalVehicles[i];
      if (!pv.active) continue;
      out.push({
        id: pv.id,
        sector: pv.sector,
        vehicleType: pv.vehicleType,
        kind: pv.vehicleType,
        roadId: pv.roadId,
        currentStop: pv.currentStop,
        nextStop: pv.nextStop,
        frac: Math.round((pv.frac || 0) * 10000) / 10000,
        u: Math.round((pv.u || 0) * 100000) / 100000,
        v: Math.round((pv.vCoord || 0) * 100000) / 100000,
        dwell: pv.isDwelling ? Math.round((pv.dwell || 0) * 10) / 10 : 0,
        isDwelling: !!pv.isDwelling,
        active: true,
      });
    }
    return out;
  }

  function setPostalSpecs(specs) {
    postalSpecs = Array.isArray(specs) && specs.length > 0 ? specs.slice() : null;
    if (initialized && lastClockSnap) {
      updatePostalVehicles(lastClockSnap);
      refreshPositions(lastTargetT);
    }
  }

  function getActiveVehiclePositions() {
    const out = [];
    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      if (lane.isMotorway) continue;
      const vehs = lane.vehicles;
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i];
        out.push({
          id: v.id,
          xM: v.xM,
          yM: v.yM,
          txM: v.txM,
          tyM: v.tyM,
          v: v.v,
          lengthM: v.lengthM,
        });
      }
    }
    for (let i = 0; i < feederVehicles.length; i++) {
      const fv = feederVehicles[i];
      out.push({
        id: fv.id,
        xM: fv.xM,
        yM: fv.yM,
        txM: fv.txM,
        tyM: fv.tyM,
        v: fv.v,
        lengthM: fv.lengthM,
      });
    }
    for (let i = 0; i < postalVehicles.length; i++) {
      const pv = postalVehicles[i];
      if (!pv.active) continue;
      out.push({
        id: pv.id,
        xM: pv.xM,
        yM: pv.yM,
        txM: pv.txM,
        tyM: pv.tyM,
        v: pv.v,
        lengthM: pv.lengthM,
      });
    }
    for (let i = 0; i < citizenCars.length; i++) {
      const cc = citizenCars[i];
      if (!cc.active) continue;
      out.push({
        id: cc.id,
        xM: cc.xM,
        yM: cc.yM,
        txM: cc.txM,
        tyM: cc.tyM,
        v: cc.v,
        lengthM: cc.lengthM,
      });
    }
    return out;
  }

  function getTransitSnapshot() {
    const tNow = lastTargetT;
    const trainSnaps = trains.map((tr) => ({
      id: tr.id,
      kind: tr.kind,
      state: evalTrainState(tr, tNow),
    }));
    const shipSnaps = ships.map((sh) => ({
      id: sh.id,
      kind: sh.kind,
      state: evalShipState(sh, tNow, currentMode),
    }));
    const busSnaps = [];
    for (const lane of lanes) {
      for (const v of lane.vehicles) {
        if (v.kind === 'bus' || v.kind === 'bus_artic') {
          busSnaps.push({
            id: v.id,
            specId: v.specId || null,
            roadId: v.roadId,
            routeNum: v.routeNum,
            frac: v.s / lane.rd.length_m,
            speedRatio: v.v / Math.max(0.1, v.v0),
            isDwelling: v.isDwelling,
            dwellingStopIdx: v.dwellingStopIdx,
            braking: v.braking,
            blinker: v.blinker,
          });
        }
      }
    }
    return {
      tSec: tNow,
      mode: currentMode,
      trains: trainSnaps,
      buses: busSnaps,
      ships: shipSnaps,
      dwellingStops: new Set(dwellingStops),
      crosswalks: crosswalkStates.map((c) => ({ ...c })),
      vehiclePositions: getActiveVehiclePositions(),
      wind: getWindVector(tNow),
      bell: evalBellState(tNow, currentMode),
      get stats() {                // counted at the first look, then kept
        const value = getStats();
        Object.defineProperty(this, 'stats', { value, enumerable: true, configurable: true, writable: true });
        return value;
      },
    };
  }

  function getDrawableVehicles(worldW, worldH, wScale) {
    const buses = [];
    const cars = [];
    const drawCyclists = [];
    const crosswalkWalkers = [];

    const shiftRight = (p, px) => {
      if (!p || Math.abs(px) < 0.01) return p;
      const isoY = 0.55;
      const gx = p.tx;
      const gy = p.ty / isoY;
      const gm = Math.hypot(gx, gy) || 1;
      const rx = -gy / gm;
      const ry = (gx / gm) * isoY;
      return { ...p, wx: p.wx + rx * px, wy: p.wy + ry * px };
    };

    const _laneVisM = { xM: 0, yM: 0, txM: 1, tyM: 0 };
    const _laneVisUv = { u: 0, v: 0 };
    const interpAlpha = FIXED_DT > 0 ? clamp(subStepRem / FIXED_DT, 0, 1) : 1;

    for (const lane of lanes) {
      const rd = lane.rd;
      const L = rd.length_m;
      for (const v of lane.vehicles) {
        let sVis;
        let pullInVis = v.pullInFrac || 0;
        let otLatVis = v.overtakeOffsetM || 0;
        let otYawVis = v.overtakeYaw || 0;
        if (v.isAnalytical) {
          sVis = clamp(v.s, 0.5, L - 0.5);
        } else if (!lastBracketedMode) {
          sVis = ((((v.s + v.v * subStepRem) % L) + L) % L);
        } else if (interpAlpha < 0.999999 && v.prevS !== undefined) {
          let ds = v.s - v.prevS;
          if (ds < -L * 0.5) ds += L;
          else if (ds > L * 0.5) ds -= L;
          if (Math.abs(ds) < 8.0) {
            sVis = (((v.prevS + ds * interpAlpha) % L) + L) % L;
            if (v.prevPullInFrac !== undefined) {
              pullInVis = v.prevPullInFrac + (pullInVis - v.prevPullInFrac) * interpAlpha;
            }
            if (v.prevOvertakeOffsetM !== undefined) {
              otLatVis = v.prevOvertakeOffsetM + (otLatVis - v.prevOvertakeOffsetM) * interpAlpha;
            }
            if (v.prevOvertakeYaw !== undefined) {
              otYawVis = v.prevOvertakeYaw + (otYawVis - v.prevOvertakeYaw) * interpAlpha;
            }
          } else {
            sVis = (((v.s % L) + L) % L);
          }
        } else {
          sVis = (((v.s % L) + L) % L);
        }
        const frac = sVis / L;
        if (frac < 0.001 || frac > 0.999) continue;

        const signals = {
          braking: v.braking,
          blinker: v.blinker,
          headlightDim: v.headlightDim,
          isDwelling: v.isDwelling,
          speedRatio: v.v / Math.max(0.1, v.v0),
          speedKmh: Math.round((v.v || 0) * 3.6),
          maxSpeedKmh: Math.round((v.v0 || 12) * 3.6),
          isDeliveryStop: false,
          overtaking: !!(v.overtakeState && v.overtakeState !== 'none'),
        };

        if (v.kind === 'bus_artic') {
          const pullPx = pullInVis * 2.0 * wScale;
          const otLatM = otLatVis;
          const shiftArtic = (f) => {
            const p = shiftRight(samplePathAt(rd.pts, f, worldW, worldH, 3), pullPx);
            if (!p || !otLatM) return p;
            samplePtsMeters(rd.pts, f, false, _laneVisM);
            metersToUv(
              _laneVisM.xM + _laneVisM.tyM * otLatM,
              _laneVisM.yM - _laneVisM.txM * otLatM,
              _laneVisUv,
            );
            return { ...p, wx: _laneVisUv.u * worldW, wy: _laneVisUv.v * worldH };
          };
          const fFront = frac + 9.5 / L;
          const fMidFront = fFront - 10.2 / L;
          const fMidRear = fFront - 11.8 / L;
          const fRear = fFront - 19.0 / L;
          if (fFront <= 0.999 && fRear >= 0.001) {
            const pFront = shiftArtic(fFront);
            const pMidFront = shiftArtic(fMidFront);
            const pMidRear = shiftArtic(fMidRear);
            const pRear = shiftArtic(fRear);
            if (pFront && pMidFront && pMidRear && pRear) {
              buses.push({
                type: 'bus_artic',
                id: v.id,
                specId: v.specId || null,
                roadId: v.roadId,
                pos: {
                  wx: (pFront.wx + pRear.wx) * 0.5,
                  wy: (pFront.wy + pRear.wy) * 0.5,
                  tx: pFront.tx,
                  ty: pFront.ty,
                  occ: pFront.occ && pRear.occ,
                  d16: Math.round((pFront.d16 + pRear.d16) * 0.5),
                },
                pRear,
                pMidRear,
                pMidFront,
                pFront,
                routeNum: v.routeNum || '161',
                speedRatio: signals.speedRatio,
                isDwelling: v.isDwelling,
                signals,
                tripLabel: v.tripLabel,
              });
              continue;
            }
          }
          const pos = shiftArtic(frac);
          if (pos) {
            buses.push({
              type: 'bus',
              id: v.id,
              specId: v.specId || null,
              roadId: v.roadId,
              pos,
              routeNum: v.routeNum || '161',
              speedRatio: signals.speedRatio,
              isDwelling: v.isDwelling,
              signals,
              tripLabel: v.tripLabel,
            });
          }
        } else if (v.kind === 'bus') {
          const pullPx = pullInVis * 2.0 * wScale;
          let pos = shiftRight(samplePathAt(rd.pts, frac, worldW, worldH, 3), pullPx);
          if (pos && otLatVis) {
            samplePtsMeters(rd.pts, frac, false, _laneVisM);
            metersToUv(
              _laneVisM.xM + _laneVisM.tyM * otLatVis,
              _laneVisM.yM - _laneVisM.txM * otLatVis,
              _laneVisUv,
            );
            pos = { ...pos, wx: _laneVisUv.u * worldW, wy: _laneVisUv.v * worldH };
          }
          if (pos) {
            buses.push({
              type: 'bus',
              id: v.id,
              specId: v.specId || null,
              roadId: v.roadId,
              pos,
              routeNum: v.routeNum,
              speedRatio: signals.speedRatio,
              isDwelling: v.isDwelling,
              signals,
              tripLabel: v.tripLabel,
            });
          }
        } else {
          const base = samplePathAt(rd.pts, frac, worldW, worldH, 3);
          if (base) {
            let pos = base;
            const totalLatM = (v.laneOffsetM || 0) + otLatVis;
            if (totalLatM || Math.abs(otYawVis) > 0.005) {
              samplePtsMeters(rd.pts, frac, false, _laneVisM);
              metersToUv(
                _laneVisM.xM + _laneVisM.tyM * totalLatM,
                _laneVisM.yM - _laneVisM.txM * totalLatM,
                _laneVisUv,
              );
              let tx = base.tx;
              let ty = base.ty;
              if (Math.abs(otYawVis) > 0.005) {
                const cy = Math.cos(otYawVis);
                const sy = Math.sin(otYawVis);
                tx = base.tx * cy - base.ty * sy;
                ty = base.tx * sy + base.ty * cy;
              }
              const newWx = _laneVisUv.u * worldW;
              const newWy = _laneVisUv.v * worldH;
              const adjD16 = base.d16
                ? clamp(Math.round(base.d16 - (newWy - base.wy) * (masterH / Math.max(1, worldH)) * depthSlopeGround), 1, 65534)
                : base.d16;
              pos = { ...base, wx: newWx, wy: newWy, d16: adjD16, tx, ty };
            }
            const vehicleClass = v.vehicleClass || (v.kind === 'truck' ? 'truck' : (v.kind === 'van' ? 'van' : 'car'));
            const corridor = v.corridor || (lane.isMotorway ? 'a3_motorway' : (rd.kind === 'seestrasse' ? 'seestrasse' : rd.kind));
            cars.push({
              type: vehicleClass,
              vehicleClass,
              corridor,
              isRegionalTransit: !!v.isRegionalTransit,
              id: v.id,
              roadId: v.roadId,
              pos,
              colorIdx: v.colorIdx,
              signals,
              tripLabel: v.tripLabel,
            });
          }
        }
      }
    }

    for (const fv of feederVehicles) {
      const fd = feederDefs[fv.feederIdx];
      if (!fd || fd.pts.length < 2) continue;
      let visDistFrac = fv.distFrac;
      if (!lastBracketedMode) {
        const dirSign = fv.state === 'outbound_feeder' ? 1 : (fv.state === 'inbound_feeder' ? -1 : 0);
        visDistFrac = clamp(fv.distFrac + dirSign * (fv.v / Math.max(1, fd.lengthM)) * subStepRem, 0.01, 0.99);
      } else if (interpAlpha < 0.999999 && fv.prevDistFrac !== undefined && Math.abs(fv.distFrac - fv.prevDistFrac) < 0.25) {
        visDistFrac = clamp(fv.prevDistFrac + (fv.distFrac - fv.prevDistFrac) * interpAlpha, 0.01, 0.99);
      } else {
        visDistFrac = clamp(fv.distFrac, 0.01, 0.99);
      }
      const rawFrac = fd.entryAtStart ? visDistFrac : (1.0 - visDistFrac);
      const clampedFrac = clamp(rawFrac, 0.01, 0.99);
      const pos = samplePathAt(fd.pts, clampedFrac, worldW, worldH, 2);
      if (!pos) continue;
      const movingIncreasing = (fv.state === 'outbound_feeder' || fv.state === 'curb_pause')
        ? fd.entryAtStart
        : !fd.entryAtStart;
      const orientedPos = movingIncreasing
        ? pos
        : { ...pos, tx: -pos.tx, ty: -pos.ty };
      cars.push({
        type: 'car',
        id: fv.id,
        roadId: fd.id,
        pos: orientedPos,
        colorIdx: fv.colorIdx,
        signals: {
          braking: fv.braking,
          blinker: fv.blinker,
          headlightDim: fv.headlightDim,
          isDwelling: fv.state === 'curb_pause',
          speedRatio: fv.v / Math.max(0.1, fv.speedMps),
          isDeliveryStop: fv.state === 'curb_pause',
        },
        tripLabel: fv.tripLabel,
      });
    }

    const _cycVisM = { xM: 0, yM: 0, txM: 1, tyM: 0 };
    const _cycVisUv = { u: 0, v: 0 };
    for (const cyc of cyclists) {
      const lane = lanes[cyc.laneIdx];
      if (!lane) continue;
      const L = lane.rd.length_m;
      let sVis = cyc.s;
      if (!lastBracketedMode) {
        sVis = (((cyc.s + cyc.v * subStepRem) % L) + L) % L;
      } else if (interpAlpha < 0.999999 && cyc.prevS !== undefined) {
        let ds = cyc.s - cyc.prevS;
        if (ds < -L * 0.5) ds += L;
        else if (ds > L * 0.5) ds -= L;
        if (Math.abs(ds) < 4.0) {
          sVis = (((cyc.prevS + ds * interpAlpha) % L) + L) % L;
        }
      }
      const frac = sVis / L;
      if (frac < 0.001 || frac > 0.999) continue;
      const base = samplePathAt(lane.rd.pts, frac, worldW, worldH, 3);
      if (!base) continue;
      samplePtsMeters(lane.rd.pts, frac, false, _cycVisM);
      const shoulderM = cyclistShoulderM(lane.rd, cyc);
      metersToUv(_cycVisM.xM + _cycVisM.tyM * shoulderM, _cycVisM.yM - _cycVisM.txM * shoulderM, _cycVisUv);
      drawCyclists.push({
        type: 'cyclist',
        id: cyc.id,
        pos: { ...base, wx: _cycVisUv.u * worldW, wy: _cycVisUv.v * worldH },
        colorIdx: cyc.colorIdx,
      });
    }

    if (!useExternalCrosswalks) {
      for (let i = 0; i < crosswalkDefs.length; i++) {
        const def = crosswalkDefs[i];
        const st = crosswalkStates[i];
        if (!st || !st.occupied) continue;
        const count = st.walkerCount || 1;
        for (let k = 0; k < count; k++) {
          const p = clamp(st.progress + (k === 1 ? -0.14 : 0), 0, 1);
          const span = (p - 0.5) * 15.0 * st.dir * wScale;
          const along = (k === 1 ? 2.4 : 0) * wScale;
          const wx = def.u * worldW + def.nx * span - def.ny * along;
          const wy = def.v * worldH + def.ny * span * 0.55 + def.nx * along * 0.55;
          crosswalkWalkers.push({
            type: 'crosswalk_walker',
            pos: { wx, wy, d16: def.d16 },
            colorIdx: i * 3 + k,
            stride: lastTargetT * 7.2 + i * 1.9 + k * 2.1,
          });
        }
      }
    }

    const postalVans = [];
    const postalScooters = [];
    for (let i = 0; i < postalVehicles.length; i++) {
      const pv = postalVehicles[i];
      if (!pv.active || !pv.segPts) continue;
      const base = samplePathAt(pv.segPts, pv.segFrac, worldW, worldH, 2);
      if (!base) continue;
      const pos = pv.vehicleType === 'letter_scooter'
        ? { ...base, wx: pv.u * worldW, wy: pv.vCoord * worldH }
        : base;
      const item = {
        type: pv.vehicleType,
        id: pv.id,
        sector: pv.sector,
        roadId: pv.roadId,
        pos,
        colorIdx: 4,
        currentStop: pv.currentStop,
        nextStop: pv.nextStop,
        isDwelling: pv.isDwelling,
        tripLabel: pv.tripLabel,
        signals: {
          braking: pv.braking,
          blinker: pv.blinker,
          headlightDim: pv.headlightDim,
          isDwelling: pv.isDwelling,
          speedRatio: pv.isDwelling ? 0 : 0.75,
          isDeliveryStop: pv.isDwelling,
        },
      };
      if (pv.vehicleType === 'parcel_van') {
        postalVans.push(item);
      } else {
        postalScooters.push(item);
      }
    }

    const computeScreenTangent = (veh) => {
      if (typeof veh.headingRad === 'number' && Number.isFinite(veh.headingRad)) {
        const gx = Math.cos(veh.headingRad) * worldW;
        const gy = Math.sin(veh.headingRad) * worldH;
        const mag = Math.hypot(gx, gy) || 1;
        return { tx: gx / mag, ty: gy / mag };
      }
      // Fallback: project a 1-meter step along (txM, tyM) from LV95 meters back into screen UV space
      const p1 = metersToUv(veh.xM + veh.txM, veh.yM + veh.tyM);
      const gx = (p1.u - veh.u) * worldW;
      const gy = (p1.v - veh.vCoord) * worldH;
      const mag = Math.hypot(gx, gy) || 1;
      return { tx: gx / mag, ty: gy / mag };
    };

    const drawCitizenCars = [];
    for (let i = 0; i < citizenCars.length; i++) {
      const cc = citizenCars[i];
      if (!cc.active) continue;
      let pos = null;
      if (cc.pts && cc.pts.length >= 2) {
        pos = samplePathAt(cc.pts, cc.frac, worldW, worldH, 2);
      }
      if (!pos) {
        const tan = computeScreenTangent(cc);
        pos = {
          wx: cc.u * worldW,
          wy: cc.vCoord * worldH,
          tx: tan.tx,
          ty: tan.ty,
          occ: false,
          d16: cc.d16 || 32000,
        };
      } else {
        pos = { ...pos, wx: cc.u * worldW, wy: cc.vCoord * worldH };
      }
      drawCitizenCars.push({
        type: 'citizen_car',
        id: cc.id,
        citizenId: cc.citizenId,
        name: cc.name,
        roadId: cc.roadId,
        pos,
        colorIdx: cc.colorIdx,
        tripLabel: cc.label,
        signals: {
          braking: cc.braking,
          blinker: cc.blinker,
          headlightDim: cc.headlightDim,
          isDwelling: cc.isParked,
          speedRatio: cc.isParked ? 0 : 0.75,
          isDeliveryStop: false,
        },
      });
    }

    const drawCitizenBikes = [];
    for (let i = 0; i < citizenBikes.length; i++) {
      const cb = citizenBikes[i];
      if (!cb.active) continue;
      let pos = null;
      if (cb.pts && cb.pts.length >= 2) {
        pos = samplePathAt(cb.pts, cb.frac, worldW, worldH, 2);
      }
      if (!pos) {
        const tan = computeScreenTangent(cb);
        pos = {
          wx: cb.u * worldW,
          wy: cb.vCoord * worldH,
          tx: tan.tx,
          ty: tan.ty,
          occ: false,
          d16: cb.d16 || 32000,
        };
      } else {
        pos = { ...pos, wx: cb.u * worldW, wy: cb.vCoord * worldH };
      }
      drawCitizenBikes.push({
        type: 'citizen_bike',
        id: cb.id,
        citizenId: cb.citizenId,
        name: cb.name,
        pos,
        colorIdx: cb.colorIdx,
        tripLabel: cb.label,
      });
    }

    return {
      buses,
      cars,
      cyclists: drawCyclists,
      postalVans,
      postalScooters,
      citizenCars: drawCitizenCars,
      citizenBikes: drawCitizenBikes,
      crosswalkWalkers,
      dwellingStops: new Set(dwellingStops),
    };
  }

  function getFollowTarget(kind, worldW, worldH) {
    const tSec = lastTargetT;
    if (kind === 'train' && trains.length > 0) {
      const primary = trains.find((t) => t.id === 'sbb_s8_south') || trains[0];
      const ordered = primary ? [primary, ...trains.filter((t) => t !== primary)] : trains;
      for (const tr of ordered) {
        const st = evalTrainState(tr, tSec);
        if (st.midFrac > 0.04 && st.midFrac < 0.96) {
          const pos = samplePathAt(tr.pts, st.midFrac, worldW, worldH, 2);
          if (pos) return pos;
        }
      }
      if (primary) {
        const st = evalTrainState(primary, tSec);
        const clamped = clamp(st.midFrac >= 0 ? st.midFrac : (primary.stop_frac || 0.5), 0.02, 0.98);
        return samplePathAt(primary.pts, clamped, worldW, worldH, 2);
      }
    } else if (kind === 'boat' && ships.length > 0) {
      const b = ships.find((x) => x.id === 'zsg_ms_helvetia' || x.kind === 'zsg_steamer') || ships[0];
      if (b) {
        const st = evalShipState(b, tSec, currentMode);
        const f = clamp(st.frac >= 0 ? st.frac : 0.02, 0.02, 0.98);
        return samplePathAt(b.pts, f, worldW, worldH, 2);
      }
    } else if (kind === 'bus' && lanes.length > 0) {
      const viaductLane = lanes.find((l) => l.rd.id === 'dorfstrasse_viaduct_up' && l.vehicles.some((v) => v.kind === 'bus' || v.kind === 'bus_artic'))
        || lanes.find((l) => l.vehicles.some((v) => v.kind === 'bus' || v.kind === 'bus_artic'));
      if (viaductLane) {
        const buses = viaductLane.vehicles.filter((v) => v.kind === 'bus' || v.kind === 'bus_artic');
        buses.sort((a, b) => a.busIdx - b.busIdx);
        const chosen = buses.find((b) => {
          const f = b.s / viaductLane.rd.length_m;
          return f > 0.05 && f < 0.95;
        }) || buses[0];
        if (chosen) {
          const L = viaductLane.rd.length_m;
          const sVis = (((chosen.s + chosen.v * subStepRem) % L) + L) % L;
          const f = clamp(sVis / L, 0.01, 0.99);
          return samplePathAt(viaductLane.rd.pts, f, worldW, worldH, 2);
        }
      }
    } else if (kind === 'postal' && postalVehicles.length > 0) {
      const pv = postalVehicles.find((p) => p.active);
      if (pv) {
        return { wx: pv.u * worldW, wy: pv.vCoord * worldH };
      }
    }
    return null;
  }

  function busRouteSpecSignature(sp) {
    if (!sp) return '';
    return JSON.stringify({
      id: sp.id || null,
      line: sp.line || null,
      name: sp.name || null,
      label: sp.label || null,
      vehicleType: sp.vehicleType || null,
      corridorSegments: sp.corridorSegments || null,
      stops: sp.stops || null,
      timetable: sp.timetable || null,
    });
  }

  function resolveLaneForBusSpec(sp) {
    if (sp && Array.isArray(sp.corridorSegments)) {
      for (let i = 0; i < sp.corridorSegments.length; i++) {
        const seg = sp.corridorSegments[i];
        if (seg && seg.roadId && laneById.has(seg.roadId)) {
          return laneById.get(seg.roadId);
        }
      }
    }
    return laneById.get('seestrasse_sb')
      || lanes.find((l) => !l.isMotorway && activeBusCountForRoad(l.rd, 'day') > 0)
      || lanes.find((l) => !l.isMotorway)
      || lanes[0]
      || null;
  }

  function setBusRouteSpecs(specs) {
    busRouteSpecs = Array.isArray(specs) ? specs.slice() : null;
    if (!initialized) return;

    // Hot-sync buses without disrupting existing cars/cyclists!
    const profile = getDiurnalProfile(currentMode);
    const hasSpecs = Array.isArray(busRouteSpecs) && busRouteSpecs.length > 0;
    const specSigById = new Map();
    if (busRouteSpecs) {
      for (let i = 0; i < busRouteSpecs.length; i++) {
        const sp = busRouteSpecs[i];
        if (sp && sp.id) specSigById.set(sp.id, busRouteSpecSignature(sp));
      }
    }

    // 1. Remove buses whose specId was removed, overwritten in-place, or superseded (legacy specId === null)
    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      for (let i = lane.vehicles.length - 1; i >= 0; i--) {
        const v = lane.vehicles[i];
        if (v.kind !== 'bus' && v.kind !== 'bus_artic') continue;
        if (hasSpecs && !v.specId) {
          lane.vehicles.splice(i, 1);
        } else if (v.specId && (!specSigById.has(v.specId) || v.specSig !== specSigById.get(v.specId))) {
          lane.vehicles.splice(i, 1);
        }
      }
    }

    // 2. Spawn buses for newly added or overwritten specs
    if (busRouteSpecs) {
      const existingSpecIds = new Set();
      for (let li = 0; li < lanes.length; li++) {
        const vehs = lanes[li].vehicles;
        for (let i = 0; i < vehs.length; i++) {
          if (vehs[i].specId) existingSpecIds.add(vehs[i].specId);
        }
      }

      for (let si = 0; si < busRouteSpecs.length; si++) {
        const sp = busRouteSpecs[si];
        if (!sp || !sp.id || existingSpecIds.has(sp.id)) continue;
        const tt = sp.timetable || {};
        if (profile.busMode === 'night' && tt.nightActive === false) continue;
        const lane = resolveLaneForBusSpec(sp);
        if (!lane) continue;
        const nBuses = Math.max(1, activeBusCountForRoad(lane.rd, profile.busMode) || 1);
        for (let bIdx = 0; bIdx < nBuses; bIdx++) {
          const bus = makeBusEntity(lane.rd, lane.stopsM, bIdx, nBuses, simTime, profile, sp);
          bus.s = findClearSOnLane(lane, bus.s, bus.lengthM);
          updateVehicleMeters(bus, lane.rd);
          lane.vehicles.push(bus);
        }
        lane.vehicles.sort((a, b) => a.s - b.s);
      }
    }

    resolve2DOverlapsPostStep();
    refreshPositions(lastTargetT);
  }

  function setExternalPedestrians(pedList) {
    externalPedestrians = Array.isArray(pedList) ? pedList : null;
  }

  function setExternalVehicles(vehList) {
    externalVehicles = Array.isArray(vehList) ? vehList : [];
  }

  function setExternalCrosswalkState(cwId, occupied) {
    useExternalCrosswalks = true;
    externalCrosswalkMap.set(cwId, !!occupied);
  }

  function setCrosswalkOverrideMode(useExternal) {
    useExternalCrosswalks = !!useExternal;
  }

  function setExternalPedestrianStats(pedStats) {
    externalPedStats = pedStats || null;
  }

  return {
    setWeatherCondition,
    updateToTime,
    getStats,
    getTransitSnapshot,
    getDrawableVehicles,
    getFollowTarget,
    setExternalCrosswalkState,
    setCrosswalkOverrideMode,
    setExternalPedestrianStats,
    setBusRouteSpecs,
    setPostalSpecs,
    setExternalPedestrians,
    setExternalVehicles,
    syncCitizenVehicles,
    getBusTelemetry,
    getPostalTelemetry,
    getTransitTrafficTelemetry,
    getTransitTelemetry: getTransitTrafficTelemetry,
    getActiveVehiclePositions,
    getSpatialGrid() {
      return spatialGrid;
    },
  };
}
