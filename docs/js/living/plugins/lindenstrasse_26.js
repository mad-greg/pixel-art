/**
 * Lindenstrasse 26 Resident Cyclist & Moon-Grey Convertible Mazda MX-5 Plugin.
 *
 * Exclusive LivingEngine plugin for Kilchberg ZH (v15.0):
 * - Resident cyclist departing from Lindenstrasse 26 (parcel buildingId 1744,
 *   LV95 2684137 / 1241135) on deterministic 2-hour (7200 s) road-bike rides
 *   and returning cleanly to Lindenstrasse 26 at exact `tStart + 7200`.
 * - Resident driving a recognizable pixel-art Moon-Grey Convertible Mazda MX-5
 *   on periodic local trips (Coop Bahnhofstrasse 11 Mon-Sat only, Kilchberg
 *   schools, Seebad, Bendlikon Pier, Dorfplatz, Restaurant Chez Fritz, Lindt)
 *   and parking neatly in the Lindenstrasse 26 driveway between trips.
 * - Weather/season-reactive convertible soft-top (open on dry non-winter warm
 *   days >= 12C, closed dark charcoal fabric soft-top in rain/snow/winter/cold).
 * - Pure deterministic analytical evaluation from clockSnap + weatherSnap:
 *   no RNG calls, instant rewind / fast-forward / jump support,
 *   viewport-culled, pre-M6 resilient.
 */

import { createMultimodalRouter, evalRouteAtFrac } from '../../sim/router.js?v=16.10';
import { fillPoly, makeScreenIsoBasis, shadeHex } from '../../render/vehicles.js?v=16.10';

const TWO_HOURS_SEC = 7200;
const DAY_SEC = 86400;
const DEFAULT_WORLD_W = 27971;
const DEFAULT_WORLD_H = 12294;
const DEFAULT_WSCALE = 0.25 / 0.11;

export const LINDENSTRASSE_26_HOME = Object.freeze({
  buildingId: 1744,
  address: 'Lindenstrasse 26, 8802 Kilchberg ZH',
  neighborhood: 'Böndler',
  uv: Object.freeze([0.29014, 0.66012]),
  d16: 26850,
  lv95: Object.freeze([2684137, 1241135]),
  drivewayUv: Object.freeze([0.2888, 0.6565]),
  drivewayD16: 26850,
  drivewayHeadingRad: -1.318, // Aligned NE along Lindenstrasse toward Schoorenstrasse
});

export const MX5_DESTINATIONS = Object.freeze({
  coop: Object.freeze({
    id: 'coop',
    poiId: 'poi_coop_kilchberg',
    name: 'Coop Supermarkt Kilchberg',
    shortLabel: 'Coop (Bahnhofstrasse 11)',
    uv: Object.freeze([0.53793, 0.53536]),
    d16: 30715,
    defaultMeters: 1304,
  }),
  schulhaus_dorf: Object.freeze({
    id: 'schulhaus_dorf',
    poiId: 'poi_schulhaus_dorf',
    name: 'Schulhaus Dorfstrasse',
    shortLabel: 'Schulhaus Dorfstrasse',
    uv: Object.freeze([0.50169, 0.48089]),
    d16: 31470,
    defaultMeters: 1570,
  }),
  schulhaus_alte: Object.freeze({
    id: 'schulhaus_alte',
    poiId: 'poi_schulhaus_alte_landstr',
    name: 'Schulhaus Alte Landstrasse',
    shortLabel: 'Schulhaus Alte Landstrasse',
    uv: Object.freeze([0.54938, 0.36594]),
    d16: 33987,
    defaultMeters: 2441,
  }),
  seebad: Object.freeze({
    id: 'seebad',
    poiId: 'poi_seebad',
    name: 'Seebad Kilchberg',
    shortLabel: 'Seebad Kilchberg',
    uv: Object.freeze([0.37801, 0.70474]),
    d16: 25457,
    defaultMeters: 999,
  }),
  bendlikon_pier: Object.freeze({
    id: 'bendlikon_pier',
    poiId: 'poi_bendlikon_pier',
    name: 'Bendlikon Pier',
    shortLabel: 'Bendlikon Pier',
    uv: Object.freeze([0.57960, 0.57312]),
    d16: 29749,
    defaultMeters: 1328,
  }),
  dorfplatz: Object.freeze({
    id: 'dorfplatz',
    poiId: 'poi_bus_schwelle',
    name: 'Dorfplatz / Schwelle',
    shortLabel: 'Dorfplatz / Schwelle',
    uv: Object.freeze([0.46609, 0.40255]),
    d16: 32914,
    defaultMeters: 2609,
  }),
  chez_fritz: Object.freeze({
    id: 'chez_fritz',
    poiId: 'poi_cafe_chez_fritz',
    name: 'Restaurant Chez Fritz',
    shortLabel: 'Restaurant Chez Fritz',
    uv: Object.freeze([0.42539, 0.69417]),
    d16: 26534,
    defaultMeters: 873,
  }),
  lindt: Object.freeze({
    id: 'lindt',
    poiId: 'poi_lindt_plaza',
    name: 'Lindt Home of Chocolate',
    shortLabel: 'Lindt Home of Chocolate',
    uv: Object.freeze([0.38176, 0.65671]),
    d16: 26885,
    defaultMeters: 854,
  }),
});

export const CYCLIST_RIDE_SLOTS = Object.freeze({
  weekday: Object.freeze([
    Object.freeze({
      id: 'wk_morning_north',
      startSec: 7 * 3600 + 15 * 60, // 07:15
      durationSec: TWO_HOURS_SEC,   // 09:15 return
      corridor: 'north_seestrasse',
      label: 'Morning Lake Ride (Seestrasse → Wollishofen)',
      exitUv: Object.freeze([0.91373, 0.23695]),
      exitD16: 40379,
      defaultMeters: 2647,
    }),
    Object.freeze({
      id: 'wk_evening_south',
      startSec: 17 * 3600,          // 17:00
      durationSec: TWO_HOURS_SEC,   // 19:00 return
      corridor: 'south_seestrasse',
      label: 'Evening Lake Ride (Seestrasse → Rüschlikon)',
      exitUv: Object.freeze([0.29689, 0.77891]),
      exitD16: 23018,
      defaultMeters: 1221,
    }),
  ]),
  weekend: Object.freeze([
    Object.freeze({
      id: 'we_morning_east',
      startSec: 8 * 3600 + 30 * 60, // 08:30
      durationSec: TWO_HOURS_SEC,   // 10:30 return
      corridor: 'east_alte_landstrasse',
      label: 'Weekend Morning Ride (Alte Landstrasse → Zürich)',
      exitUv: Object.freeze([0.86470, 0.17873]),
      exitD16: 41251,
      defaultMeters: 2991,
    }),
    Object.freeze({
      id: 'we_afternoon_south',
      startSec: 14 * 3600,          // 14:00
      durationSec: TWO_HOURS_SEC,   // 16:00 return
      corridor: 'south_seestrasse',
      label: 'Weekend Afternoon Lake Ride (Seestrasse → Thalwil)',
      exitUv: Object.freeze([0.29689, 0.77891]),
      exitD16: 23018,
      defaultMeters: 1221,
    }),
  ]),
});

const MX5_WEEKDAY_TRIPS = Object.freeze([
  Object.freeze({ id: 'wk_school_drop', startSec: 8 * 3600, endSec: 8 * 3600 + 25 * 60, destKey: 'schulhaus_dorf', purpose: 'School Drop-off' }),
  Object.freeze({ id: 'wk_coop_run', startSec: 10 * 3600 + 30 * 60, endSec: 11 * 3600 + 25 * 60, destKey: 'coop', purpose: 'Coop Grocery Run' }),
  Object.freeze({ id: 'wk_midday_errand', startSec: 13 * 3600 + 15 * 60, endSec: 13 * 3600 + 45 * 60, destKey: 'midday_dynamic', purpose: 'Afternoon Errand' }),
  Object.freeze({ id: 'wk_school_pick', startSec: 15 * 3600 + 20 * 60, endSec: 15 * 3600 + 45 * 60, destKey: 'schulhaus_dorf', purpose: 'School Pick-up' }),
  Object.freeze({ id: 'wk_evening_trip', startSec: 18 * 3600 + 10 * 60, endSec: 19 * 3600 + 5 * 60, destKey: 'evening_dynamic', purpose: 'Evening Trip' }),
]);

const MX5_SATURDAY_TRIPS = Object.freeze([
  Object.freeze({ id: 'sat_coop', startSec: 9 * 3600 + 30 * 60, endSec: 10 * 3600 + 30 * 60, destKey: 'coop', purpose: 'Saturday Coop Shopping' }),
  Object.freeze({ id: 'sat_afternoon', startSec: 13 * 3600 + 30 * 60, endSec: 15 * 3600, destKey: 'sat_leisure', purpose: 'Saturday Roadster Drive' }),
  Object.freeze({ id: 'sat_dinner', startSec: 18 * 3600 + 30 * 60, endSec: 20 * 3600 + 15 * 60, destKey: 'chez_fritz', purpose: 'Saturday Dinner Drive' }),
]);

const MX5_SUNDAY_TRIPS = Object.freeze([
  Object.freeze({ id: 'sun_village', startSec: 10 * 3600 + 15 * 60, endSec: 11 * 3600 + 30 * 60, destKey: 'dorfplatz', purpose: 'Sunday Bakery & Village Drive' }),
  Object.freeze({ id: 'sun_lake', startSec: 14 * 3600, endSec: 15 * 3600 + 30 * 60, destKey: 'sun_leisure', purpose: 'Sunday Lakeside Cruise' }),
  Object.freeze({ id: 'sun_dinner', startSec: 18 * 3600, endSec: 19 * 3600 + 30 * 60, destKey: 'chez_fritz', purpose: 'Sunday Dinner Drive' }),
]);

const MX5_PALETTE = Object.freeze({
  bodyBase: '#8e959e',
  bodyHighlight: '#a3aab4',
  trimDark: '#4b525c',
  cabinTub: '#242933',
  seatLeather: '#5a4232',
  rollHoop: '#cfd6df',
  softTop: '#2c3038',
  glass: '#293b4f',
  glassNight: '#334d6e',
  lodDay: '#949ca6',
  lodNight: '#6c7582',
});

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function wrapSecOfDay(raw) {
  if (!Number.isFinite(raw)) return 43200; // 12:00 deterministic fallback
  const mod = raw % DAY_SEC;
  return mod < 0 ? mod + DAY_SEC : mod;
}

function formatHHMM(secOfDay) {
  const s = Math.floor(wrapSecOfDay(secOfDay));
  const hh = Math.floor(s / 3600) % 24;
  const mm = Math.floor((s % 3600) / 60);
  return `${hh < 10 ? '0' : ''}${hh}:${mm < 10 ? '0' : ''}${mm}`;
}

function normalizeClock(clockSnap, fallbackCtx = null) {
  const modeFallback = (fallbackCtx && fallbackCtx.mode) || (clockSnap && clockSnap.effectivePreset) || 'day';
  let rawSec;
  if (clockSnap && Number.isFinite(clockSnap.zurichSecOfDay)) {
    rawSec = clockSnap.zurichSecOfDay;
  } else if (clockSnap && Number.isFinite(clockSnap.hours)) {
    rawSec = clockSnap.hours * 3600 + (Number.isFinite(clockSnap.minutes) ? clockSnap.minutes * 60 : 0) + (Number.isFinite(clockSnap.seconds) ? clockSnap.seconds : 0);
  } else {
    const baseSec = modeFallback === 'night' ? (21 * 3600 + 15 * 60) : (modeFallback === 'sunset' ? (19 * 3600 + 30 * 60) : (12 * 3600));
    const tAdd = (fallbackCtx && Number.isFinite(fallbackCtx.tSec)) ? fallbackCtx.tSec : 0;
    rawSec = baseSec + tAdd;
  }

  const secOfDay = wrapSecOfDay(rawSec);

  let dayOfWeek = 1; // Default Monday
  if (clockSnap && Number.isFinite(clockSnap.dayOfWeek)) {
    const d = Math.floor(clockSnap.dayOfWeek) % 7;
    dayOfWeek = d < 0 ? d + 7 : d;
  } else if (clockSnap && clockSnap.isSunday) {
    dayOfWeek = 0;
  } else if (clockSnap && clockSnap.isWeekend) {
    dayOfWeek = 6;
  }

  const isSunday = dayOfWeek === 0;
  const isSaturday = dayOfWeek === 6;
  const isWeekend = isSunday || isSaturday;

  const validSeasons = clockSnap && (clockSnap.season === 'spring' || clockSnap.season === 'summer' || clockSnap.season === 'autumn' || clockSnap.season === 'winter');
  const season = validSeasons ? clockSnap.season : 'summer';

  const solarElevationDeg = (clockSnap && Number.isFinite(clockSnap.solarElevationDeg))
    ? clockSnap.solarElevationDeg
    : null;

  let nightFactor = 0;
  if (clockSnap && clockSnap.diurnalActivity && Number.isFinite(clockSnap.diurnalActivity.nightFactor)) {
    nightFactor = clamp(clockSnap.diurnalActivity.nightFactor, 0, 1);
  } else if (solarElevationDeg !== null) {
    nightFactor = solarElevationDeg < -6 ? 1 : (solarElevationDeg < 4 ? clamp((4 - solarElevationDeg) / 10, 0, 1) : 0);
  } else if (modeFallback === 'night') {
    nightFactor = 1;
  } else if (modeFallback === 'sunset') {
    nightFactor = 0.55;
  } else {
    const hr = secOfDay / 3600;
    if (hr < 6.0 || hr >= 21.0) nightFactor = 0.9;
    else if (hr < 7.0) nightFactor = clamp((7.0 - hr), 0, 0.9);
    else if (hr >= 19.5) nightFactor = clamp((hr - 19.5) / 1.5, 0, 0.9);
  }

  let mode = modeFallback;
  if (clockSnap && (clockSnap.effectivePreset === 'day' || clockSnap.effectivePreset === 'sunset' || clockSnap.effectivePreset === 'night')) {
    mode = clockSnap.effectivePreset;
  } else if (nightFactor >= 0.65) {
    mode = 'night';
  } else if (nightFactor > 0.25) {
    mode = 'sunset';
  } else {
    mode = 'day';
  }

  return {
    secOfDay,
    dayOfWeek,
    isSunday,
    isSaturday,
    isWeekend,
    season,
    solarElevationDeg,
    nightFactor,
    mode,
  };
}

function normalizeWeather(weatherSnap, clockNorm) {
  const rawCond = weatherSnap && typeof weatherSnap.condition === 'string' ? weatherSnap.condition : 'sunny';
  const condition = (rawCond === 'sunny' || rawCond === 'cloudy' || rawCond === 'rain' || rawCond === 'snow') ? rawCond : 'sunny';
  const rawSeason = weatherSnap && typeof weatherSnap.season === 'string' ? weatherSnap.season : null;
  const season = (rawSeason === 'spring' || rawSeason === 'summer' || rawSeason === 'autumn' || rawSeason === 'winter')
    ? rawSeason
    : clockNorm.season;
  const temperatureC = (weatherSnap && Number.isFinite(weatherSnap.temperatureC)) ? weatherSnap.temperatureC : null;
  const snowCover = (weatherSnap && Number.isFinite(weatherSnap.snowCover))
    ? clamp(weatherSnap.snowCover, 0, 1)
    : (condition === 'snow' ? 0.6 : 0);
  const wetness = (weatherSnap && Number.isFinite(weatherSnap.wetness))
    ? clamp(weatherSnap.wetness, 0, 1)
    : (condition === 'rain' ? 0.7 : 0);

  return { condition, season, temperatureC, snowCover, wetness };
}

function areLightsNeeded(clockNorm) {
  return (
    clockNorm.nightFactor > 0.25 ||
    (clockNorm.solarElevationDeg !== null && clockNorm.solarElevationDeg < 4) ||
    clockNorm.mode === 'sunset' ||
    clockNorm.mode === 'night'
  );
}

/**
 * Evaluate convertible soft-top state & reason for the Moon-Grey Mazda MX-5.
 */
export function evalMx5TopState(weatherSnap, clockSnap) {
  const clockNorm = normalizeClock(clockSnap);
  const w = normalizeWeather(weatherSnap, clockNorm);

  if (w.condition === 'rain') return { topDown: false, reason: 'rain' };
  if (w.condition === 'snow') return { topDown: false, reason: 'snow' };
  if (w.snowCover >= 0.25) return { topDown: false, reason: 'snow_cover' };
  if (w.wetness >= 0.35) return { topDown: false, reason: 'wet_roads' };
  if (w.season === 'winter') return { topDown: false, reason: 'winter' };
  if (w.temperatureC !== null && w.temperatureC < 12) return { topDown: false, reason: 'cold' };
  return { topDown: true, reason: 'dry_warm' };
}

/**
 * Pure boolean check: true when the Moon-Grey Mazda MX-5 convertible top is down.
 */
export function isMx5TopDown(weatherSnap, clockSnap) {
  return evalMx5TopState(weatherSnap, clockSnap).topDown;
}

/**
 * Pure deterministic schedule evaluator for the Lindenstrasse 26 Cyclist.
 * Guarantees exact 2-hour (7200 s) away-and-back windows.
 *
 * @param {object} clockSnap
 * @param {object} weatherSnap
 * @param {object} [routeLengths] Optional map of corridor -> { outMeters, backMeters }
 */
export function evalCyclistSchedule(clockSnap, weatherSnap, routeLengths = null) {
  const clockNorm = normalizeClock(clockSnap);
  const w = normalizeWeather(weatherSnap, clockNorm);
  const slots = clockNorm.isWeekend ? CYCLIST_RIDE_SLOTS.weekend : CYCLIST_RIDE_SLOTS.weekday;

  if (w.condition === 'snow' || w.snowCover >= 0.35) {
    return {
      state: 'home_snow',
      phase: 'home',
      onMap: false,
      lightsOn: false,
      slotId: null,
      corridor: null,
      label: 'At Lindenstrasse 26 (snow — bike parked indoors)',
      departSec: null,
      returnSec: null,
      departTime: null,
      returnTime: null,
      elapsedSec: 0,
      durationSec: TWO_HOURS_SEC,
      progressPct: 0,
      routeFrac: 0,
      outSec: 0,
      backSec: 0,
      weatherCondition: w.condition,
    };
  }

  const sec = clockNorm.secOfDay;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const startSec = slot.startSec;
    const endSec = startSec + TWO_HOURS_SEC;
    if (sec >= startSec && sec < endSec) {
      const lenEntry = routeLengths && routeLengths[slot.corridor];
      const outMeters = (lenEntry && Number.isFinite(lenEntry.outMeters) && lenEntry.outMeters > 0)
        ? lenEntry.outMeters
        : slot.defaultMeters;
      const backMeters = (lenEntry && Number.isFinite(lenEntry.backMeters) && lenEntry.backMeters > 0)
        ? lenEntry.backMeters
        : slot.defaultMeters;

      const outSec = clamp(outMeters / 6.5, 180, 900);
      const backSec = clamp(backMeters / 6.5, 180, 900);
      const elapsedSec = sec - startSec;
      const progressPct = Math.round((elapsedSec / TWO_HOURS_SEC) * 1000) / 10;
      const departTime = formatHHMM(startSec);
      const returnTime = formatHHMM(endSec);

      if (elapsedSec < outSec) {
        return {
          state: 'riding_out',
          phase: 'outbound',
          onMap: true,
          lightsOn: areLightsNeeded(clockNorm),
          slotId: slot.id,
          corridor: slot.corridor,
          label: slot.label,
          departSec: startSec,
          returnSec: endSec,
          departTime,
          returnTime,
          elapsedSec,
          durationSec: TWO_HOURS_SEC,
          progressPct,
          routeFrac: clamp(elapsedSec / outSec, 0, 1),
          outSec,
          backSec,
          weatherCondition: w.condition,
        };
      }

      const backStartElapsed = TWO_HOURS_SEC - backSec;
      if (elapsedSec < backStartElapsed) {
        return {
          state: 'riding_offmap',
          phase: 'offmap',
          onMap: false,
          lightsOn: false,
          slotId: slot.id,
          corridor: slot.corridor,
          label: `Cycling outside Kilchberg (returns ${returnTime})`,
          departSec: startSec,
          returnSec: endSec,
          departTime,
          returnTime,
          elapsedSec,
          durationSec: TWO_HOURS_SEC,
          progressPct,
          routeFrac: 1,
          outSec,
          backSec,
          weatherCondition: w.condition,
        };
      }

      const backElapsed = elapsedSec - backStartElapsed;
      return {
        state: 'riding_back',
        phase: 'inbound',
        onMap: true,
        lightsOn: areLightsNeeded(clockNorm),
        slotId: slot.id,
        corridor: slot.corridor,
        label: `Returning to Lindenstrasse 26 (arrives ${returnTime})`,
        departSec: startSec,
        returnSec: endSec,
        departTime,
        returnTime,
        elapsedSec,
        durationSec: TWO_HOURS_SEC,
        progressPct,
        routeFrac: clamp(backElapsed / backSec, 0, 1),
        outSec,
        backSec,
        weatherCondition: w.condition,
      };
    }
  }

  // Next scheduled ride info for telemetry/inspector
  let nextSlot = slots[0];
  for (let i = 0; i < slots.length; i++) {
    if (slots[i].startSec > sec) {
      nextSlot = slots[i];
      break;
    }
  }

  return {
    state: 'home',
    phase: 'home',
    onMap: false,
    lightsOn: false,
    slotId: null,
    corridor: null,
    label: `At Lindenstrasse 26 (next ride ${formatHHMM(nextSlot.startSec)})`,
    departSec: nextSlot.startSec,
    returnSec: nextSlot.startSec + TWO_HOURS_SEC,
    departTime: formatHHMM(nextSlot.startSec),
    returnTime: formatHHMM(nextSlot.startSec + TWO_HOURS_SEC),
    elapsedSec: 0,
    durationSec: TWO_HOURS_SEC,
    progressPct: 0,
    routeFrac: 0,
    outSec: 0,
    backSec: 0,
    weatherCondition: w.condition,
  };
}

function resolveMx5DestKey(rawKey, clockNorm, topDown, weather) {
  if (rawKey === 'midday_dynamic') {
    return (clockNorm.dayOfWeek % 2 === 0) ? 'dorfplatz' : 'schulhaus_alte';
  }
  if (rawKey === 'evening_dynamic') {
    // Mon-Fri: Coop is open until 20:00; on warm dry spring/summer evenings enjoy a Seebad drive
    if (topDown && (weather.season === 'summer' || weather.season === 'spring')) {
      return 'seebad';
    }
    return 'coop';
  }
  if (rawKey === 'sat_leisure') {
    return topDown ? 'seebad' : 'lindt';
  }
  if (rawKey === 'sun_leisure') {
    return topDown ? 'bendlikon_pier' : 'lindt';
  }
  return rawKey;
}

/**
 * Pure deterministic schedule evaluator for the Lindenstrasse 26 Moon-Grey Mazda MX-5.
 * Never schedules Coop on Sunday (Swiss retail closing).
 *
 * @param {object} clockSnap
 * @param {object} weatherSnap
 * @param {object} [routeLengths] Optional map of destKey -> { outMeters, backMeters }
 */
export function evalMx5Schedule(clockSnap, weatherSnap, routeLengths = null) {
  const clockNorm = normalizeClock(clockSnap);
  const w = normalizeWeather(weatherSnap, clockNorm);
  const topState = evalMx5TopState(weatherSnap, clockSnap);
  const topDown = topState.topDown;
  const trips = clockNorm.isSunday
    ? MX5_SUNDAY_TRIPS
    : (clockNorm.isSaturday ? MX5_SATURDAY_TRIPS : MX5_WEEKDAY_TRIPS);

  const sec = clockNorm.secOfDay;
  for (let i = 0; i < trips.length; i++) {
    const trip = trips[i];
    if (sec >= trip.startSec && sec < trip.endSec) {
      let destKey = resolveMx5DestKey(trip.destKey, clockNorm, topDown, w);
      // Hard guardrail: Coop is NEVER open on Sunday in Kilchberg ZH
      if (clockNorm.isSunday && destKey === 'coop') {
        destKey = 'dorfplatz';
      }
      const dest = MX5_DESTINATIONS[destKey] || MX5_DESTINATIONS.dorfplatz;
      const lenEntry = routeLengths && routeLengths[dest.id];
      const outMeters = (lenEntry && Number.isFinite(lenEntry.outMeters) && lenEntry.outMeters > 0)
        ? lenEntry.outMeters
        : dest.defaultMeters;
      const backMeters = (lenEntry && Number.isFinite(lenEntry.backMeters) && lenEntry.backMeters > 0)
        ? lenEntry.backMeters
        : dest.defaultMeters;

      const totalDur = trip.endSec - trip.startSec;
      const maxLegSec = Math.min(480, totalDur * 0.38);
      const outSec = clamp(outMeters / 8.5, 90, maxLegSec);
      const backSec = clamp(backMeters / 8.5, 90, maxLegSec);
      const elapsedSec = sec - trip.startSec;

      if (elapsedSec < outSec) {
        const frac = clamp(elapsedSec / outSec, 0, 1);
        return {
          state: 'driving_out',
          isDriving: true,
          lightsOn: areLightsNeeded(clockNorm),
          braking: frac > 0.90,
          topDown,
          topReason: topState.reason,
          tripId: trip.id,
          purpose: trip.purpose,
          destKey: dest.id,
          destinationName: dest.name,
          destinationPoiId: dest.poiId,
          departSec: trip.startSec,
          returnSec: trip.endSec,
          departTime: formatHHMM(trip.startSec),
          returnTime: formatHHMM(trip.endSec),
          routeFrac: frac,
          outSec,
          backSec,
        };
      }

      const backStartElapsed = totalDur - backSec;
      if (elapsedSec < backStartElapsed) {
        return {
          state: 'parked_dest',
          isDriving: false,
          lightsOn: false,
          braking: false,
          topDown,
          topReason: topState.reason,
          tripId: trip.id,
          purpose: trip.purpose,
          destKey: dest.id,
          destinationName: dest.name,
          destinationPoiId: dest.poiId,
          departSec: trip.startSec,
          returnSec: trip.endSec,
          departTime: formatHHMM(trip.startSec),
          returnTime: formatHHMM(trip.endSec),
          routeFrac: 1,
          outSec,
          backSec,
        };
      }

      const backFrac = clamp((elapsedSec - backStartElapsed) / backSec, 0, 1);
      return {
        state: 'driving_back',
        isDriving: true,
        lightsOn: areLightsNeeded(clockNorm),
        braking: backFrac > 0.90,
        topDown,
        topReason: topState.reason,
        tripId: trip.id,
        purpose: `${trip.purpose} (Return)`,
        destKey: dest.id,
        destinationName: dest.name,
        destinationPoiId: dest.poiId,
        departSec: trip.startSec,
        returnSec: trip.endSec,
        departTime: formatHHMM(trip.startSec),
        returnTime: formatHHMM(trip.endSec),
        routeFrac: backFrac,
        outSec,
        backSec,
      };
    }
  }

  // Between trips: parked in the Lindenstrasse 26 driveway
  let nextTrip = trips[0];
  for (let i = 0; i < trips.length; i++) {
    if (trips[i].startSec > sec) {
      nextTrip = trips[i];
      break;
    }
  }
  const nextDestKey = resolveMx5DestKey(nextTrip.destKey, clockNorm, topDown, w);
  const nextDest = MX5_DESTINATIONS[nextDestKey] || MX5_DESTINATIONS.dorfplatz;

  return {
    state: 'parked_home',
    isDriving: false,
    lightsOn: false,
    braking: false,
    topDown,
    topReason: topState.reason,
    tripId: null,
    purpose: `Parked at Lindenstrasse 26 (next: ${nextDest.shortLabel} at ${formatHHMM(nextTrip.startSec)})`,
    destKey: null,
    destinationName: 'Lindenstrasse 26 Driveway',
    destinationPoiId: null,
    departSec: nextTrip.startSec,
    returnSec: nextTrip.endSec,
    departTime: formatHHMM(nextTrip.startSec),
    returnTime: formatHHMM(nextTrip.endSec),
    routeFrac: 0,
    outSec: 0,
    backSec: 0,
  };
}

/**
 * Combined pure evaluator for tests and debug inspection.
 */
export function evalLindenstrasse26State(clockSnap, weatherSnap) {
  return {
    home: LINDENSTRASSE_26_HOME,
    cyclist: evalCyclistSchedule(clockSnap, weatherSnap),
    mx5: evalMx5Schedule(clockSnap, weatherSnap),
  };
}

function headingToWorldTangent(headingRad, worldW, worldH) {
  const rad = Number.isFinite(headingRad) ? headingRad : 0;
  const gx = Math.cos(rad) * worldW;
  const gy = Math.sin(rad) * worldH;
  const gLen = Math.hypot(gx, gy) || 1;
  return { tx: gx / gLen, ty: gy / gLen };
}

function isValidCam(cam) {
  return Boolean(
    cam &&
    typeof cam === 'object' &&
    Number.isFinite(cam.scale) && cam.scale > 0 &&
    Number.isFinite(cam.offsetX) &&
    Number.isFinite(cam.offsetY)
  );
}

function makeLinearFallbackRoute(fromUv, fromD16, toUv, toD16, worldW, worldH) {
  const dx = (toUv[0] - fromUv[0]) * worldW * 0.11;
  const dy = (toUv[1] - fromUv[1]) * worldH * 0.11;
  const dist = Math.max(10, Math.hypot(dx, dy));
  return {
    pts: [
      [fromUv[0], fromUv[1], 0, fromD16],
      [toUv[0], toUv[1], 0, toD16],
    ],
    totalMeters: dist,
    segCumMeters: [0, dist],
    isFallback: true,
  };
}

/**
 * Render the Moon-Grey Convertible Mazda MX-5 Roadster in isometric pixel art.
 * Pure flat-shaded polygons & pixel rects, minimal allocations.
 */
export function draw3DMazdaMX5(targetCtx, cam, pos, wScale, mode, opts = {}) {
  if (!targetCtx || !isValidCam(cam) || !pos ||
      !Number.isFinite(pos.wx) || !Number.isFinite(pos.wy) ||
      !Number.isFinite(pos.tx) || !Number.isFinite(pos.ty)) return;
  const safeWScale = (Number.isFinite(wScale) && wScale > 0) ? wScale : DEFAULT_WSCALE;
  const b = makeScreenIsoBasis(cam, pos.wx, pos.wy, pos.tx, pos.ty, safeWScale);
  const camW = (Number.isFinite(cam.width) && cam.width > 0) ? cam.width : 1280;
  const camH = (Number.isFinite(cam.height) && cam.height > 0) ? cam.height : 720;
  if (!Number.isFinite(b.cx) || !Number.isFinite(b.cy) || !Number.isFinite(b.s) ||
      b.cx < -56 || b.cx > camW + 56 || b.cy < -56 || b.cy > camH + 56) return;

  const isNight = mode === 'night';
  const isSunset = mode === 'sunset';
  const topDown = opts.topDown !== false;
  const lightsOn = !!opts.lightsOn;
  const isDriving = !!opts.isDriving;
  const braking = !!opts.braking;

  const hl = 8.8;
  const hw = 3.95;
  const zBot = 1.0;
  const zBelt = 3.8;
  const zWindshieldTop = 6.2;
  const zSoftTop = 6.3;

  const sideSign = b.ry >= 0 ? 1 : -1;
  const frontVis = b.ty >= 0;
  const endSign = frontVis ? 1 : -1;
  const sideShade = b.dirShade(0, sideSign);
  const endShade = b.dirShade(endSign, 0);
  const outlineCol = isNight ? 'rgba(10,16,28,0.88)' : 'rgba(26,30,38,0.74)';
  const lw = Math.max(0.7, Math.min(1.35, b.s * 0.42));

  // 1. Soft ground shadow
  const shOffX = 2.3 * b.s;
  const shOffY = 1.8 * b.s;
  const sh0 = b.proj(hl + 1.0, -hw - 0.7, 0);
  const sh1 = b.proj(hl + 1.0, hw + 0.7, 0);
  const sh2 = b.proj(-hl - 1.0, hw + 0.7, 0);
  const sh3 = b.proj(-hl - 1.0, -hw - 0.7, 0);
  sh0[0] += shOffX; sh0[1] += shOffY;
  sh1[0] += shOffX; sh1[1] += shOffY;
  sh2[0] += shOffX; sh2[1] += shOffY;
  sh3[0] += shOffX; sh3[1] += shOffY;
  fillPoly(targetCtx, [sh0, sh1, sh2, sh3], isNight ? 'rgba(6,10,20,0.60)' : 'rgba(20,26,34,0.42)');

  // 2. Lower roadster body — visible side
  fillPoly(targetCtx, [
    b.proj(-hl, sideSign * hw, zBot),
    b.proj(hl, sideSign * hw, zBot),
    b.proj(hl - 0.3, sideSign * hw, zBelt),
    b.proj(-hl + 0.2, sideSign * hw, zBelt),
  ], shadeHex(MX5_PALETTE.bodyBase, sideShade * 0.94, mode), outlineCol, lw);

  // Subtle metallic character crease along door/fender
  fillPoly(targetCtx, [
    b.proj(-hl * 0.75, sideSign * (hw + 0.04), zBelt - 0.75),
    b.proj(hl * 0.80, sideSign * (hw + 0.04), zBelt - 0.75),
    b.proj(hl * 0.75, sideSign * (hw + 0.04), zBelt - 0.15),
    b.proj(-hl * 0.70, sideSign * (hw + 0.04), zBelt - 0.15),
  ], shadeHex(MX5_PALETTE.bodyHighlight, sideShade * 1.05, mode));

  // Visible front or rear fascia
  const endL = endSign * hl;
  fillPoly(targetCtx, [
    b.proj(endL, -hw, zBot),
    b.proj(endL, hw, zBot),
    b.proj(endL - endSign * 0.3, hw, zBelt),
    b.proj(endL - endSign * 0.3, -hw, zBelt),
  ], shadeHex(MX5_PALETTE.bodyBase, endShade * 0.90, mode), outlineCol, lw);

  // Dark grille (front) or diffuser trim (rear)
  fillPoly(targetCtx, [
    b.proj(endL + endSign * 0.05, -hw * 0.58, zBot + 0.3),
    b.proj(endL + endSign * 0.05, hw * 0.58, zBot + 0.3),
    b.proj(endL + endSign * 0.05, hw * 0.50, zBot + 1.3),
    b.proj(endL + endSign * 0.05, -hw * 0.50, zBot + 1.3),
  ], shadeHex(MX5_PALETTE.trimDark, endShade * 0.85, mode));

  // 3. Long sculpted hood (l: +1.6 .. +hl) & compact rear deck (l: -hl .. -4.2)
  fillPoly(targetCtx, [
    b.proj(1.6, -hw, zBelt),
    b.proj(hl - 0.3, -hw * 0.96, zBelt - 0.1),
    b.proj(hl - 0.3, hw * 0.96, zBelt - 0.1),
    b.proj(1.6, hw, zBelt),
  ], shadeHex(MX5_PALETTE.bodyHighlight, 1.04, mode), outlineCol, lw * 0.85);

  fillPoly(targetCtx, [
    b.proj(-hl + 0.2, -hw * 0.96, zBelt),
    b.proj(-4.2, -hw, zBelt),
    b.proj(-4.2, hw, zBelt),
    b.proj(-hl + 0.2, hw * 0.96, zBelt),
  ], shadeHex(MX5_PALETTE.bodyHighlight, 1.01, mode), outlineCol, lw * 0.85);

  // Side sills around cockpit (l: -4.2 .. +1.6)
  fillPoly(targetCtx, [
    b.proj(-4.2, -hw, zBelt),
    b.proj(1.6, -hw, zBelt),
    b.proj(1.6, -hw * 0.78, zBelt),
    b.proj(-4.2, -hw * 0.78, zBelt),
  ], shadeHex(MX5_PALETTE.bodyHighlight, 1.02, mode));
  fillPoly(targetCtx, [
    b.proj(-4.2, hw * 0.78, zBelt),
    b.proj(1.6, hw * 0.78, zBelt),
    b.proj(1.6, hw, zBelt),
    b.proj(-4.2, hw, zBelt),
  ], shadeHex(MX5_PALETTE.bodyHighlight, 1.02, mode));

  // 4. Convertible cockpit: Open-top vs Closed dark fabric soft-top
  const glassCol = isNight ? MX5_PALETTE.glassNight : MX5_PALETTE.glass;
  const frameCol = shadeHex('#c7cfd9', 1.05, mode);

  if (topDown) {
    // Recessed dark interior cabin tub
    fillPoly(targetCtx, [
      b.proj(-4.2, -hw * 0.78, zBelt - 0.15),
      b.proj(1.8, -hw * 0.78, zBelt - 0.15),
      b.proj(1.8, hw * 0.78, zBelt - 0.15),
      b.proj(-4.2, hw * 0.78, zBelt - 0.15),
    ], shadeHex(MX5_PALETTE.cabinTub, 0.95, mode), outlineCol, lw * 0.7);

    // Twin warm-brown/charcoal seatbacks + silver twin roll hoops behind seats
    const seatCol = shadeHex(MX5_PALETTE.seatLeather, 1.02, mode);
    const hoopCol = shadeHex(MX5_PALETTE.rollHoop, 1.08, mode);
    for (let si = 0; si < 2; si++) {
      const sw = si === 0 ? -1.45 : 1.45;
      // Seatback
      fillPoly(targetCtx, [
        b.proj(-3.0, sw - 0.95, zBelt),
        b.proj(-2.1, sw - 0.95, zBelt),
        b.proj(-2.1, sw + 0.95, zBelt + 1.05),
        b.proj(-3.0, sw + 0.95, zBelt + 1.05),
      ], seatCol);
      // Silver roll hoop arch behind seat
      const h0 = b.proj(-3.45, sw - 0.85, zBelt + 0.15);
      const h1 = b.proj(-3.45, sw - 0.55, zBelt + 1.45);
      const h2 = b.proj(-3.45, sw + 0.55, zBelt + 1.45);
      const h3 = b.proj(-3.45, sw + 0.85, zBelt + 0.15);
      targetCtx.strokeStyle = hoopCol;
      targetCtx.lineWidth = Math.max(1.0, b.s * 0.75);
      targetCtx.beginPath();
      targetCtx.moveTo(h0[0], h0[1]);
      targetCtx.lineTo(h1[0], h1[1]);
      targetCtx.lineTo(h2[0], h2[1]);
      targetCtx.lineTo(h3[0], h3[1]);
      targetCtx.stroke();
    }

    // Tiny driver head & shoulders when driving (empty cabin when parked!)
    if (isDriving) {
      const pSz = Math.max(1.0, b.s);
      const shPt = b.proj(-1.25, -1.35, zBelt + 0.85);
      targetCtx.fillStyle = shadeHex('#2c3e50', 1.0, mode);
      targetCtx.fillRect(
        Math.round(shPt[0] - 1.3 * pSz),
        Math.round(shPt[1] - 0.9 * pSz),
        Math.max(2, Math.round(2.6 * pSz)),
        Math.max(1, Math.round(1.6 * pSz)),
      );
      const hdPt = b.proj(-1.15, -1.35, zBelt + 1.85);
      targetCtx.fillStyle = shadeHex('#e6be9a', 1.02, mode);
      targetCtx.fillRect(
        Math.round(hdPt[0] - 0.75 * pSz),
        Math.round(hdPt[1] - 0.75 * pSz),
        Math.max(1, Math.round(1.5 * pSz)),
        Math.max(1, Math.round(1.5 * pSz)),
      );
      const hrPt = b.proj(-1.25, -1.35, zBelt + 2.3);
      targetCtx.fillStyle = shadeHex('#3a2c22', 0.95, mode);
      targetCtx.fillRect(
        Math.round(hrPt[0] - 0.75 * pSz),
        Math.round(hrPt[1] - 0.45 * pSz),
        Math.max(1, Math.round(1.5 * pSz)),
        Math.max(1, Math.round(0.85 * pSz)),
      );
    }

    // Raked silver-framed windshield
    fillPoly(targetCtx, [
      b.proj(2.5, -hw * 0.88, zBelt),
      b.proj(2.5, hw * 0.88, zBelt),
      b.proj(1.15, hw * 0.80, zWindshieldTop),
      b.proj(1.15, -hw * 0.80, zWindshieldTop),
    ], glassCol, frameCol, Math.max(0.85, lw * 1.1));
  } else {
    // Closed dark charcoal fabric soft-top
    const topSideCol = shadeHex(MX5_PALETTE.softTop, sideShade * 0.94, mode);
    const topRoofCol = shadeHex(MX5_PALETTE.softTop, 1.06, mode);
    const topRearCol = shadeHex(MX5_PALETTE.softTop, endShade * 0.88, mode);

    // Soft-top side profile
    fillPoly(targetCtx, [
      b.proj(-4.8, sideSign * (hw * 0.90), zBelt),
      b.proj(2.2, sideSign * (hw * 0.90), zBelt),
      b.proj(1.15, sideSign * (hw * 0.80), zSoftTop),
      b.proj(-3.4, sideSign * (hw * 0.78), zSoftTop),
    ], topSideCol, outlineCol, lw * 0.9);

    // Side window on closed soft-top
    fillPoly(targetCtx, [
      b.proj(-2.4, sideSign * (hw * 0.91), zBelt + 0.35),
      b.proj(1.5, sideSign * (hw * 0.91), zBelt + 0.35),
      b.proj(0.85, sideSign * (hw * 0.82), zSoftTop - 0.35),
      b.proj(-2.2, sideSign * (hw * 0.81), zSoftTop - 0.35),
    ], glassCol);

    // Rear soft-top slope with small rear window
    fillPoly(targetCtx, [
      b.proj(-4.8, -hw * 0.86, zBelt),
      b.proj(-4.8, hw * 0.86, zBelt),
      b.proj(-3.4, hw * 0.76, zSoftTop),
      b.proj(-3.4, -hw * 0.76, zSoftTop),
    ], topRearCol, outlineCol, lw * 0.8);

    if (!frontVis) {
      fillPoly(targetCtx, [
        b.proj(-4.45, -hw * 0.50, zBelt + 0.55),
        b.proj(-4.45, hw * 0.50, zBelt + 0.55),
        b.proj(-3.65, hw * 0.44, zSoftTop - 0.45),
        b.proj(-3.65, -hw * 0.44, zSoftTop - 0.45),
      ], glassCol);
    }

    // Soft-top roof panel
    fillPoly(targetCtx, [
      b.proj(-3.4, -hw * 0.78, zSoftTop),
      b.proj(1.15, -hw * 0.80, zSoftTop),
      b.proj(1.15, hw * 0.80, zSoftTop),
      b.proj(-3.4, hw * 0.78, zSoftTop),
    ], topRoofCol, outlineCol, lw * 0.85);

    // Raked windshield
    fillPoly(targetCtx, [
      b.proj(2.5, -hw * 0.88, zBelt),
      b.proj(2.5, hw * 0.88, zBelt),
      b.proj(1.15, hw * 0.80, zWindshieldTop),
      b.proj(1.15, -hw * 0.80, zWindshieldTop),
    ], glassCol, frameCol, Math.max(0.85, lw));
  }

  // 5. Wheels & alloy hubs
  const wDot = Math.max(1.5, 2.15 * b.s);
  const hDot = Math.max(0.8, 0.95 * b.s);
  for (let wi = 0; wi < 2; wi++) {
    const wl = wi === 0 ? -hl * 0.58 : hl * 0.58;
    const wp = b.proj(wl, sideSign * (hw + 0.06), zBot + 0.35);
    if (b.s >= 0.7) {
      targetCtx.fillStyle = isNight ? 'rgba(8,12,20,0.48)' : 'rgba(18,24,34,0.34)';
      targetCtx.fillRect(
        Math.round(wp[0] - wDot * 0.66),
        Math.round(wp[1] - wDot * 0.70),
        Math.max(2, Math.round(wDot * 1.32)),
        Math.max(1, Math.round(wDot * 0.40)),
      );
    }
    targetCtx.fillStyle = isNight ? '#11161f' : '#1b2028';
    targetCtx.fillRect(
      Math.round(wp[0] - wDot * 0.52),
      Math.round(wp[1] - wDot * 0.45),
      Math.max(2, Math.round(wDot * 1.05)),
      Math.max(1.5, Math.round(wDot * 0.92)),
    );
    targetCtx.fillStyle = shadeHex('#b4beca', 1.0, mode);
    targetCtx.fillRect(
      Math.round(wp[0] - hDot * 0.5),
      Math.round(wp[1] - hDot * 0.42),
      Math.max(1, Math.round(hDot)),
      Math.max(1, Math.round(hDot)),
    );
  }

  // 6. Headlights & taillights (cones + bright pixels ONLY when lightsOn!)
  const hl1 = b.proj(hl + 0.25, -hw * 0.62, zBot + 1.45);
  const hl2 = b.proj(hl + 0.25, hw * 0.62, zBot + 1.45);
  const tl1 = b.proj(-hl - 0.25, -hw * 0.62, zBot + 1.65);
  const tl2 = b.proj(-hl - 0.25, hw * 0.62, zBot + 1.65);
  const rDot = Math.max(1.2, 1.55 * b.s);

  if (lightsOn) {
    const coneLen = hl + (isNight ? 22.0 : 14.0);
    const coneAlpha = isNight ? 0.23 : 0.12;
    fillPoly(targetCtx, [
      hl1, hl2,
      b.proj(coneLen, hw * 2.0, 0.2),
      b.proj(coneLen, -hw * 2.0, 0.2),
    ], isNight ? `rgba(255,244,186,${coneAlpha})` : `rgba(255,236,178,${coneAlpha})`);

    const glowA = braking ? (isNight ? 0.34 : 0.22) : (isNight ? 0.16 : 0.09);
    const glowLen = braking ? -hl - 10.5 : -hl - 8.5;
    fillPoly(targetCtx, [
      tl1, tl2,
      b.proj(glowLen, hw * 1.4, 0.2),
      b.proj(glowLen, -hw * 1.4, 0.2),
    ], `rgba(255, 38, 32, ${glowA})`);
  }

  targetCtx.fillStyle = lightsOn ? (isNight ? '#fff8c8' : '#fffbe0') : shadeHex('#cbd5e1', 0.85, mode);
  targetCtx.fillRect(hl1[0] - rDot * 0.5, hl1[1] - rDot * 0.5, rDot, rDot);
  targetCtx.fillRect(hl2[0] - rDot * 0.5, hl2[1] - rDot * 0.5, rDot, rDot);

  const tSz = (lightsOn && braking) ? rDot * 1.3 : rDot;
  targetCtx.fillStyle = lightsOn
    ? (braking ? '#ff2a22' : '#ff3b30')
    : shadeHex('#8f2424', 0.85, mode);
  targetCtx.fillRect(tl1[0] - tSz * 0.5, tl1[1] - tSz * 0.5, tSz, tSz);
  targetCtx.fillRect(tl2[0] - tSz * 0.5, tl2[1] - tSz * 0.5, tSz, tSz);
}

/**
 * Render the Lindenstrasse 26 road cyclist in crisp isometric pixel art.
 * Animated pedaling & spoke glint driven deterministically by zurichSecOfDay.
 */
export function draw3DLindenCyclist(targetCtx, cam, pos, wScale, mode, tSec, opts = {}) {
  if (!targetCtx || !isValidCam(cam) || !pos ||
      !Number.isFinite(pos.wx) || !Number.isFinite(pos.wy) ||
      !Number.isFinite(pos.tx) || !Number.isFinite(pos.ty)) return;
  const safeWScale = (Number.isFinite(wScale) && wScale > 0) ? wScale : DEFAULT_WSCALE;
  const b = makeScreenIsoBasis(cam, pos.wx, pos.wy, pos.tx, pos.ty, safeWScale);
  const camW = (Number.isFinite(cam.width) && cam.width > 0) ? cam.width : 1280;
  const camH = (Number.isFinite(cam.height) && cam.height > 0) ? cam.height : 720;
  if (!Number.isFinite(b.cx) || !Number.isFinite(b.cy) || !Number.isFinite(b.s) ||
      b.cx < -28 || b.cx > camW + 28 || b.cy < -28 || b.cy > camH + 28) return;

  const isNight = mode === 'night';
  const lightsOn = !!opts.lightsOn;
  const phaseSec = Number.isFinite(tSec) ? tSec : 0;
  const pedal = Math.sin(phaseSec * 11.0);
  const pSz = Math.max(1.0, b.s);

  const pix = (l, w, z, pw, ph, col) => {
    const pt = b.proj(l, w, z);
    targetCtx.fillStyle = col;
    targetCtx.fillRect(
      Math.round(pt[0] - pw * 0.5 * pSz),
      Math.round(pt[1] - ph * 0.5 * pSz),
      Math.max(1, Math.round(pw * pSz)),
      Math.max(1, Math.round(ph * pSz)),
    );
  };

  const tireCol = isNight ? '#3a4658' : '#181e26';
  const hubCol = shadeHex('#b8c4d0', 1.0, mode);
  const frameCol = shadeHex('#e2e8f0', 1.06, mode);
  const shortsCol = shadeHex('#1e2530', 0.95, mode);
  const skinCol = shadeHex('#ecc29c', 1.02, mode);
  // Signature Swiss-red & crisp white road-cycling kit
  const jLit = shadeHex('#d9382e', 1.14, mode);
  const jDark = shadeHex('#b91c1c', 0.85, mode);
  const stripeCol = shadeHex('#f8fafc', 1.05, mode);
  const helmCol = shadeHex('#f4f7fa', 1.08, mode);

  // Ground shadow
  pix(0.0, 0.4, 0.0, 6.4, 1.6, isNight ? 'rgba(6,10,20,0.52)' : 'rgba(18,24,32,0.34)');

  // Wheels + deterministic spoke glint
  const spokeGlint = Math.sin(phaseSec * 18.0) > 0.35;
  for (let wi = 0; wi < 2; wi++) {
    const wl = wi === 0 ? -2.5 : 2.6;
    pix(wl, 0, 1.25, 2.3, 2.5, tireCol);
    pix(wl, 0, 1.25, 1.0, 1.0, hubCol);
    if (spokeGlint && b.s >= 0.75) {
      pix(wl + pedal * 0.4, 0, 1.45, 0.7, 0.7, isNight ? '#94a3b8' : '#e2e8f0');
    }
  }

  // Road bike frame + drop handlebars + saddle
  pix(-1.1, 0, 2.1, 2.7, 0.8, frameCol);
  pix(0.5, 0, 2.9, 2.9, 0.8, frameCol);
  pix(2.0, 0, 2.5, 0.85, 2.3, frameCol);
  pix(-1.2, 0, 3.4, 1.4, 0.75, tireCol);
  pix(2.2, 0, 3.7, 1.25, 0.85, tireCol); // drop bars

  // Animated pedaling legs
  const pUp = pedal * 0.65;
  pix(-0.8, 0.15, 3.1, 1.5, 1.4, shortsCol);
  pix(-0.1 + pUp * 0.5, 0.2, 2.0 - pUp * 0.5, 0.95, 1.35, skinCol);
  pix(0.1 + pUp * 0.6, 0.2, 1.1 - pUp * 0.6, 1.1, 0.8, tireCol);

  // Forward-leaning road-cycling torso + white chest band + arms
  pix(0.15, 0, 4.7, 2.3, 1.9, jDark);
  pix(0.3, -0.2, 5.2, 2.0, 1.3, jLit);
  pix(0.35, -0.22, 4.95, 1.9, 0.45, stripeCol);
  pix(1.45, 0.1, 4.35, 1.6, 0.95, jLit);
  pix(2.15, 0.1, 3.8, 0.85, 0.85, skinCol);

  // Head & bright road helmet
  pix(1.3, 0.1, 6.1, 1.25, 1.15, skinCol);
  pix(1.2, 0.0, 6.8, 1.85, 1.0, helmCol);
  pix(1.65, 0.0, 6.4, 1.15, 0.5, tireCol);

  // Dusk / night front headlight beam + blinking red rear LED
  if (lightsOn) {
    fillPoly(targetCtx, [
      b.proj(3.0, 0, 2.8),
      b.proj(12.5, 2.5, 0.2),
      b.proj(12.5, -2.5, 0.2),
    ], isNight ? 'rgba(255, 252, 224, 0.22)' : 'rgba(255, 240, 192, 0.12)');
    pix(2.9, 0, 3.3, 1.2, 1.2, isNight ? '#ffffff' : '#fff9c4');

    const blink = Math.floor(phaseSec * 4.0) % 2 === 0;
    if (blink) {
      const rp = b.proj(-2.7, 0, 2.9);
      if (isNight) {
        targetCtx.save();
        targetCtx.fillStyle = 'rgba(255, 46, 46, 0.34)';
        targetCtx.beginPath();
        targetCtx.arc(rp[0], rp[1], Math.max(2.0, 2.2 * pSz), 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.restore();
      }
      pix(-2.7, 0, 2.9, 1.2, 1.2, '#ff2e2e');
    } else {
      pix(-2.7, 0, 2.9, 0.9, 0.9, '#991b1b');
    }
  }
}

/**
 * Create the LivingEngine plugin for Lindenstrasse 26.
 */
export function createLindenstrasse26Plugin(opts = {}) {
  let router = null;
  let routeCacheReady = false;
  let routeCacheBuiltWithRouter = false;
  let routerActive = false;
  let fallbackRouteCount = 0;
  const mx5Routes = new Map();     // destKey -> { out, back }
  const cyclistRoutes = new Map(); // corridor -> { out, back }
  const mx5RouteLengths = {};      // destKey -> { outMeters, backMeters }
  const cyclistRouteLengths = {};  // corridor -> { outMeters, backMeters }

  let lastState = null;
  let cachedInspectables = [];
  let lastWorldW = DEFAULT_WORLD_W;
  let lastWorldH = DEFAULT_WORLD_H;

  function ensureRouter(ctx) {
    if (router) return router;
    if (opts.router) {
      router = opts.router;
      return router;
    }
    if (ctx && ctx.shared && ctx.shared.router) {
      router = ctx.shared.router;
      return router;
    }
    if (ctx && ctx.animData) {
      try {
        const interactiveData = ctx.interactiveData || ctx.meta || null;
        const placesData = ctx.placesData || null;
        router = createMultimodalRouter(ctx.animData, interactiveData, placesData);
        if (ctx.shared) {
          ctx.shared.router = router;
        }
      } catch (_err) {
        router = null;
      }
    }
    return router;
  }

  function resolveHomeAnchor(r) {
    if (!r) return null;
    try {
      const a = r.resolveAnchor(LINDENSTRASSE_26_HOME.buildingId);
      if (a) return a;
    } catch (_err) {
      // Fallback below
    }
    try {
      return r.resolveAnchor({
        uv: LINDENSTRASSE_26_HOME.uv,
        d16: LINDENSTRASSE_26_HOME.d16,
      });
    } catch (_err) {
      return null;
    }
  }

  function resolveDestAnchor(r, dest) {
    if (!r) return null;
    if (dest.poiId) {
      try {
        const a = r.resolveAnchor(dest.poiId);
        if (a) return a;
      } catch (_err) {
        // Fallback to UV below
      }
    }
    try {
      return r.resolveAnchor({ uv: dest.uv, d16: dest.d16 });
    } catch (_err) {
      return null;
    }
  }

  function buildRouteCaches(ctx) {
    const r = ensureRouter(ctx);
    if (routeCacheReady && (routeCacheBuiltWithRouter || !r)) return;
    const worldW = (ctx && Number.isFinite(ctx.worldW) && ctx.worldW > 0) ? ctx.worldW : DEFAULT_WORLD_W;
    const worldH = (ctx && Number.isFinite(ctx.worldH) && ctx.worldH > 0) ? ctx.worldH : DEFAULT_WORLD_H;
    const homeAnchor = resolveHomeAnchor(r);

    mx5Routes.clear();
    cyclistRoutes.clear();
    fallbackRouteCount = 0;
    routerActive = Boolean(r && homeAnchor && homeAnchor.id);

    // 1. Pre-cache MX-5 car routes for every destination
    const destKeys = Object.keys(MX5_DESTINATIONS);
    for (let i = 0; i < destKeys.length; i++) {
      const key = destKeys[i];
      const dest = MX5_DESTINATIONS[key];
      let out = null;
      let back = null;
      if (r && homeAnchor && homeAnchor.id) {
        const destAnchor = resolveDestAnchor(r, dest);
        if (destAnchor && destAnchor.id) {
          try {
            out = r.findRoute(homeAnchor.id, destAnchor.id, 'car');
            back = r.findRoute(destAnchor.id, homeAnchor.id, 'car');
          } catch (_err) {
            out = null;
            back = null;
          }
        }
      }
      if (!out || !out.pts || out.pts.length < 2) {
        out = makeLinearFallbackRoute(LINDENSTRASSE_26_HOME.uv, LINDENSTRASSE_26_HOME.d16, dest.uv, dest.d16, worldW, worldH);
        fallbackRouteCount++;
      }
      if (!back || !back.pts || back.pts.length < 2) {
        back = makeLinearFallbackRoute(dest.uv, dest.d16, LINDENSTRASSE_26_HOME.uv, LINDENSTRASSE_26_HOME.d16, worldW, worldH);
        fallbackRouteCount++;
      }
      mx5Routes.set(key, { out, back });
      mx5RouteLengths[key] = { outMeters: out.totalMeters, backMeters: back.totalMeters };
    }

    // 2. Pre-cache Cyclist bike routes for each corridor
    const allSlots = [
      ...CYCLIST_RIDE_SLOTS.weekday,
      ...CYCLIST_RIDE_SLOTS.weekend,
    ];
    for (let i = 0; i < allSlots.length; i++) {
      const slot = allSlots[i];
      if (cyclistRoutes.has(slot.corridor)) continue;
      let out = null;
      let back = null;
      if (r && homeAnchor && homeAnchor.id) {
        try {
          const exitAnchor = r.resolveAnchor({ uv: slot.exitUv, d16: slot.exitD16 });
          if (exitAnchor && exitAnchor.id) {
            out = r.findRoute(homeAnchor.id, exitAnchor.id, 'bike');
            back = r.findRoute(exitAnchor.id, homeAnchor.id, 'bike');
          }
        } catch (_err) {
          out = null;
          back = null;
        }
      }
      if (!out || !out.pts || out.pts.length < 2) {
        out = makeLinearFallbackRoute(LINDENSTRASSE_26_HOME.uv, LINDENSTRASSE_26_HOME.d16, slot.exitUv, slot.exitD16, worldW, worldH);
        fallbackRouteCount++;
      }
      if (!back || !back.pts || back.pts.length < 2) {
        back = makeLinearFallbackRoute(slot.exitUv, slot.exitD16, LINDENSTRASSE_26_HOME.uv, LINDENSTRASSE_26_HOME.d16, worldW, worldH);
        fallbackRouteCount++;
      }
      cyclistRoutes.set(slot.corridor, { out, back });
      cyclistRouteLengths[slot.corridor] = { outMeters: out.totalMeters, backMeters: back.totalMeters };
    }

    routeCacheReady = true;
    routeCacheBuiltWithRouter = Boolean(r);
  }

  function evaluateFrame(ctx) {
    if (ctx && Number.isFinite(ctx.worldW)) lastWorldW = ctx.worldW;
    if (ctx && Number.isFinite(ctx.worldH)) lastWorldH = ctx.worldH;
    buildRouteCaches(ctx);

    const clockSnap = ctx ? ctx.clock : null;
    const weatherSnap = ctx ? (ctx.weather || (ctx.shared && ctx.shared.weather) || null) : null;
    const clockNorm = normalizeClock(clockSnap, ctx);
    const effectiveClock = clockSnap || {
      zurichSecOfDay: clockNorm.secOfDay,
      dayOfWeek: clockNorm.dayOfWeek,
      season: clockNorm.season,
      effectivePreset: clockNorm.mode,
      diurnalActivity: { nightFactor: clockNorm.nightFactor },
    };

    const cycSched = evalCyclistSchedule(effectiveClock, weatherSnap, cyclistRouteLengths);
    const mx5Sched = evalMx5Schedule(effectiveClock, weatherSnap, mx5RouteLengths);

    // Compute cyclist world position if on-map
    let cycPose = null;
    let activeCycRoute = null;
    if (cycSched.onMap && cycSched.corridor) {
      const pair = cyclistRoutes.get(cycSched.corridor);
      const route = cycSched.state === 'riding_back' ? (pair && pair.back) : (pair && pair.out);
      activeCycRoute = route || null;
      const sample = route ? evalRouteAtFrac(route, cycSched.routeFrac) : null;
      if (sample) {
        const tan = headingToWorldTangent(sample.headingRad, lastWorldW, lastWorldH);
        cycPose = {
          u: sample.u,
          v: sample.v,
          wx: sample.u * lastWorldW,
          wy: sample.v * lastWorldH,
          tx: tan.tx,
          ty: tan.ty,
          d16: sample.d16,
          headingRad: sample.headingRad,
        };
      }
    }

    // Compute MX-5 world position (always visible: driving on road, parked at dest, or parked at home driveway)
    let mx5Pose = null;
    let activeMx5Route = null;
    if (mx5Sched.state === 'parked_home') {
      const tan = headingToWorldTangent(LINDENSTRASSE_26_HOME.drivewayHeadingRad, lastWorldW, lastWorldH);
      mx5Pose = {
        u: LINDENSTRASSE_26_HOME.drivewayUv[0],
        v: LINDENSTRASSE_26_HOME.drivewayUv[1],
        wx: LINDENSTRASSE_26_HOME.drivewayUv[0] * lastWorldW,
        wy: LINDENSTRASSE_26_HOME.drivewayUv[1] * lastWorldH,
        tx: tan.tx,
        ty: tan.ty,
        d16: LINDENSTRASSE_26_HOME.drivewayD16,
        headingRad: LINDENSTRASSE_26_HOME.drivewayHeadingRad,
      };
    } else if (mx5Sched.destKey) {
      const pair = mx5Routes.get(mx5Sched.destKey);
      const route = mx5Sched.state === 'driving_back' ? (pair && pair.back) : (pair && pair.out);
      activeMx5Route = route || null;
      const frac = mx5Sched.state === 'parked_dest' ? 1 : mx5Sched.routeFrac;
      const sample = route ? evalRouteAtFrac(route, frac) : null;
      if (sample) {
        const tan = headingToWorldTangent(sample.headingRad, lastWorldW, lastWorldH);
        mx5Pose = {
          u: sample.u,
          v: sample.v,
          wx: sample.u * lastWorldW,
          wy: sample.v * lastWorldH,
          tx: tan.tx,
          ty: tan.ty,
          d16: sample.d16,
          headingRad: sample.headingRad,
        };
      }
    }

    const telemetry = {
      home: {
        buildingId: LINDENSTRASSE_26_HOME.buildingId,
        address: LINDENSTRASSE_26_HOME.address,
        uv: LINDENSTRASSE_26_HOME.uv,
        lv95: LINDENSTRASSE_26_HOME.lv95,
      },
      clockSecOfDay: clockNorm.secOfDay,
      mode: clockNorm.mode,
      routing: {
        routerActive,
        fallbackRouteCount,
        mx5RoutesCached: mx5Routes.size,
        cyclistRoutesCached: cyclistRoutes.size,
      },
      cyclist: {
        state: cycSched.state,
        phase: cycSched.phase,
        onMap: cycSched.onMap,
        lightsOn: cycSched.lightsOn,
        corridor: cycSched.corridor,
        label: cycSched.label,
        departTime: cycSched.departTime,
        returnTime: cycSched.returnTime,
        progressPct: cycSched.progressPct,
        u: cycPose ? cycPose.u : LINDENSTRASSE_26_HOME.uv[0],
        v: cycPose ? cycPose.v : LINDENSTRASSE_26_HOME.uv[1],
        headingRad: cycPose ? cycPose.headingRad : 0,
        routePts: activeCycRoute ? activeCycRoute.pts.length : 0,
        isFallbackRoute: Boolean(activeCycRoute && activeCycRoute.isFallback),
      },
      mx5: {
        state: mx5Sched.state,
        isDriving: mx5Sched.isDriving,
        lightsOn: mx5Sched.lightsOn,
        topDown: mx5Sched.topDown,
        topReason: mx5Sched.topReason,
        destination: mx5Sched.destinationName,
        destKey: mx5Sched.destKey,
        purpose: mx5Sched.purpose,
        departTime: mx5Sched.departTime,
        returnTime: mx5Sched.returnTime,
        u: mx5Pose ? mx5Pose.u : LINDENSTRASSE_26_HOME.drivewayUv[0],
        v: mx5Pose ? mx5Pose.v : LINDENSTRASSE_26_HOME.drivewayUv[1],
        headingRad: mx5Pose ? mx5Pose.headingRad : LINDENSTRASSE_26_HOME.drivewayHeadingRad,
        routePts: activeMx5Route ? activeMx5Route.pts.length : 0,
        isFallbackRoute: Boolean(activeMx5Route && activeMx5Route.isFallback),
      },
    };

    if (ctx && ctx.shared) {
      ctx.shared.lindenstrasse26Telemetry = telemetry;
    }

    lastState = {
      clockNorm,
      cycSched,
      cycPose,
      mx5Sched,
      mx5Pose,
      telemetry,
    };
    return lastState;
  }

  function isInView(ctx, cam, sx, sy, pad) {
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return false;
    if (ctx && typeof ctx.inView === 'function') {
      return ctx.inView(sx, sy, pad);
    }
    if (!isValidCam(cam)) return false;
    const w = (Number.isFinite(cam.width) && cam.width > 0) ? cam.width : 1280;
    const h = (Number.isFinite(cam.height) && cam.height > 0) ? cam.height : 720;
    const m = (Number.isFinite(pad) ? pad : 0) * cam.scale;
    return sx >= -m && sx <= w + m && sy >= -m && sy <= h + m;
  }

  return {
    id: 'lindenstrasse_26',
    name: 'Lindenstrasse 26 Cyclist & Moon-Grey Mazda MX-5',
    category: 'people',
    layers: ['ground_y'],
    priority: 32,
    enabledByDefault: true,

    init(ctx) {
      routeCacheReady = false;
      routeCacheBuiltWithRouter = false;
      routerActive = false;
      fallbackRouteCount = 0;
      mx5Routes.clear();
      cyclistRoutes.clear();
      router = null;
      buildRouteCaches(ctx);
      evaluateFrame(ctx);
    },

    update(_dt, ctx) {
      evaluateFrame(ctx);
    },

    getDrawables(cam, ctx) {
      const st = evaluateFrame(ctx);
      const drawables = [];
      const inspectables = [];

      const camValid = isValidCam(cam);
      const wScale = (ctx && Number.isFinite(ctx.wScale) && ctx.wScale > 0) ? ctx.wScale : DEFAULT_WSCALE;
      const scale = camValid ? cam.scale : 1;
      const offsetX = camValid ? cam.offsetX : 0;
      const offsetY = camValid ? cam.offsetY : 0;
      const s = (ctx && Number.isFinite(ctx.s) && ctx.s > 0) ? ctx.s : (scale * wScale);
      const mode = st.clockNorm.mode;
      const isNight = mode === 'night';
      const isSunset = mode === 'sunset';

      // 1. Moon-Grey Convertible Mazda MX-5
      if (st.mx5Pose) {
        const p = st.mx5Pose;
        const m = st.mx5Sched;
        inspectables.push({
          kind: 'mx5',
          id: 'lindenstrasse26_mx5',
          wx: p.wx,
          wy: p.wy,
          radiusCss: 14,
          title: 'Moon-Grey Mazda MX-5 (Lindenstrasse 26)',
          sub: m.purpose,
          specs: [
            ['Residence', LINDENSTRASSE_26_HOME.address],
            ['Vehicle', 'Mazda MX-5 Roadster (Moon Grey)'],
            ['Convertible Top', m.topDown ? 'Open (Top Down)' : `Closed Soft-Top (${m.topReason})`],
            ['Status', m.state === 'parked_home' ? 'Parked in Driveway' : (m.state === 'parked_dest' ? `Parked at ${m.destinationName}` : `Driving (${m.destinationName})`)],
            ['Headlights', m.lightsOn ? 'On' : 'Off'],
          ],
        });

        if (camValid) {
          const sx = p.wx * scale + offsetX;
          const sy = p.wy * scale + offsetY;
          const pad = m.lightsOn ? 90 : 48;
          if (isInView(ctx, cam, sx, sy, pad)) {
            if (s < 0.35) {
              drawables.push({
                layer: 'ground_y',
                sortY: p.wy,
                depthMasked: false,
                wx: p.wx,
                wy: p.wy,
                d16: p.d16,
                extraVertPx: 3.0,
                draw(targetCtx, drawCam) {
                  if (!targetCtx || !isValidCam(drawCam)) return;
                  const dsx = p.wx * drawCam.scale + drawCam.offsetX;
                  const dsy = p.wy * drawCam.scale + drawCam.offsetY;
                  const camW = (Number.isFinite(drawCam.width) && drawCam.width > 0) ? drawCam.width : 1280;
                  const camH = (Number.isFinite(drawCam.height) && drawCam.height > 0) ? drawCam.height : 720;
                  if (!Number.isFinite(dsx) || !Number.isFinite(dsy) ||
                      dsx < -12 || dsx > camW + 12 || dsy < -12 || dsy > camH + 12) return;
                  const ds = drawCam.scale * wScale;
                  const w = Math.max(3, Math.round(5.4 * ds));
                  const h = Math.max(2, Math.round(3.4 * ds));
                  targetCtx.fillStyle = isNight ? MX5_PALETTE.lodNight : MX5_PALETTE.lodDay;
                  targetCtx.fillRect(Math.round(dsx - w * 0.5), Math.round(dsy - h * 0.5), w, h);
                  if (m.topDown && w >= 4) {
                    targetCtx.fillStyle = '#242933';
                    targetCtx.fillRect(Math.round(dsx - 1), Math.round(dsy - 1), 2, 2);
                  }
                },
              });
            } else {
              const atx = Math.abs(p.tx);
              const aty = Math.abs(p.ty);
              const nExtra = m.lightsOn ? (isNight ? 24 * wScale : 16 * wScale) : 4 * wScale;
              const yExtra = m.lightsOn ? (isNight ? 14 * wScale : 10 * wScale) : 2 * wScale;
              const drawOpts = {
                topDown: m.topDown,
                lightsOn: m.lightsOn,
                isDriving: m.isDriving,
                braking: m.braking,
              };
              drawables.push({
                layer: 'ground_y',
                sortY: p.wy,
                depthMasked: true,
                wx: p.wx,
                wy: p.wy,
                bounds: {
                  ex: (atx * 12 + 7) * wScale + nExtra,
                  eyUp: (aty * 12 + 11) * wScale + yExtra,
                  eyDn: (aty * 12 + 6) * wScale + yExtra,
                },
                d16: p.d16,
                extraVertPx: 3.0,
                draw(targetCtx, drawCam) {
                  draw3DMazdaMX5(targetCtx, drawCam, p, wScale, mode, drawOpts);
                },
              });
            }
          }
        }
      }

      // 2. Lindenstrasse 26 Cyclist (only drawn when on-map during outbound/inbound phases)
      if (st.cycSched.onMap && st.cycPose) {
        const p = st.cycPose;
        const c = st.cycSched;
        inspectables.push({
          kind: 'linden26_cyclist',
          id: 'lindenstrasse26_cyclist',
          wx: p.wx,
          wy: p.wy,
          radiusCss: 12,
          title: 'Lindenstrasse 26 Cyclist (2h Ride)',
          sub: c.label,
          specs: [
            ['Residence', LINDENSTRASSE_26_HOME.address],
            ['Phase', c.state === 'riding_out' ? 'Outbound from Kilchberg' : 'Returning to Lindenstrasse 26'],
            ['Departure', c.departTime],
            ['Exact Return', c.returnTime],
            ['Ride Progress', `${c.progressPct}%`],
          ],
        });

        if (camValid) {
          const sx = p.wx * scale + offsetX;
          const sy = p.wy * scale + offsetY;
          const pad = c.lightsOn ? 56 : 32;
          if (isInView(ctx, cam, sx, sy, pad)) {
            if (s < 0.35) {
              drawables.push({
                layer: 'ground_y',
                sortY: p.wy,
                depthMasked: false,
                wx: p.wx,
                wy: p.wy,
                d16: p.d16,
                extraVertPx: 2.0,
                draw(targetCtx, drawCam) {
                  if (!targetCtx || !isValidCam(drawCam)) return;
                  const dsx = p.wx * drawCam.scale + drawCam.offsetX;
                  const dsy = p.wy * drawCam.scale + drawCam.offsetY;
                  const camW = (Number.isFinite(drawCam.width) && drawCam.width > 0) ? drawCam.width : 1280;
                  const camH = (Number.isFinite(drawCam.height) && drawCam.height > 0) ? drawCam.height : 720;
                  if (!Number.isFinite(dsx) || !Number.isFinite(dsy) ||
                      dsx < -10 || dsx > camW + 10 || dsy < -10 || dsy > camH + 10) return;
                  targetCtx.fillStyle = '#d9382e';
                  targetCtx.fillRect(Math.round(dsx - 1.5), Math.round(dsy - 1.5), 3, 3);
                },
              });
            } else {
              const cycSec = st.clockNorm.secOfDay;
              const cycOpts = { lightsOn: c.lightsOn };
              drawables.push({
                layer: 'ground_y',
                sortY: p.wy,
                depthMasked: true,
                wx: p.wx,
                wy: p.wy,
                bounds: {
                  ex: (c.lightsOn && (isNight || isSunset) ? 14 : 7) * wScale,
                  eyUp: 11 * wScale,
                  eyDn: (c.lightsOn && (isNight || isSunset) ? 9 : 4) * wScale,
                },
                d16: p.d16,
                extraVertPx: 2.0,
                draw(targetCtx, drawCam) {
                  draw3DLindenCyclist(targetCtx, drawCam, p, wScale, mode, cycSec, cycOpts);
                },
              });
            }
          }
        }
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables(_ctx) {
      return cachedInspectables;
    },

    getFollowTarget(kind, ctx) {
      if (!lastState) evaluateFrame(ctx);
      if (!lastState) return null;
      if (kind === 'mx5' || kind === 'lindenstrasse26_mx5') {
        const p = lastState.mx5Pose;
        if (!p) return null;
        return {
          wx: p.wx,
          wy: p.wy,
          label: `Moon-Grey Mazda MX-5 (${lastState.mx5Sched.destinationName})`,
        };
      }
      if (kind === 'linden26_cyclist' || kind === 'lindenstrasse26_cyclist') {
        const p = lastState.cycPose;
        if (!p) {
          return {
            wx: LINDENSTRASSE_26_HOME.uv[0] * lastWorldW,
            wy: LINDENSTRASSE_26_HOME.uv[1] * lastWorldH,
            label: lastState.cycSched.label,
          };
        }
        return {
          wx: p.wx,
          wy: p.wy,
          label: lastState.cycSched.label,
        };
      }
      return null;
    },

    getLivingCounts(_ctx) {
      if (!lastState) return { cars: 0, cyclists: 0 };
      return {
        cars: lastState.mx5Sched.isDriving ? 1 : 0,
        cyclists: lastState.cycSched.onMap ? 1 : 0,
      };
    },

    destroy() {
      router = null;
      routeCacheReady = false;
      routeCacheBuiltWithRouter = false;
      routerActive = false;
      fallbackRouteCount = 0;
      mx5Routes.clear();
      cyclistRoutes.clear();
      lastState = null;
      cachedInspectables = [];
    },
  };
}
