/**
 * A cyclist and a moon-grey Mazda MX-5 of the Böndler.
 *
 * - The cyclist leaves for a two-hour ride and comes home again; the roadster runs errands in the town (Coop only from Monday to
 *   Saturday, schools, Seebad, Bendlikon pier, village, Chez Fritz, Lindt) and otherwise stands in its place beside the house.
 * - The plan of the day is evaluated from clock and weather; the driving itself happens in the town (docs/js/town/) among all others:
 *   the same lanes, the same zebra crossings, a real parking place at the end.
 * - The roof is open on dry, warm days and closed in rain, snow and cold.
 */

import { dayNumber, isHoliday } from '../../town/buses.js?v=33.13';
import { townOf } from '../../town/town.js?v=33.13';
import { unproject } from '../../town/net.js?v=33.13';
import { drawBicycle, drawRoadster } from '../../render/wheels.js?v=33.13';

const TWO_HOURS_SEC = 7200;
const DAY_SEC = 86400;
const DEFAULT_WORLD_W = 27971;
const DEFAULT_WORLD_H = 12293;
const DEFAULT_WSCALE = 0.25 / 0.11;

export const HOME = Object.freeze({
  neighborhood: 'Böndler',
  uv: Object.freeze([0.29014, 0.66012]),
  d16: 26850,
  at: Object.freeze([351.4, -743.6]),                                  // where the car stands: metres east and north of the middle of the model
  drivewayUv: Object.freeze([0.2888, 0.6565]),
  drivewayD16: 26850,
  drivewayHeadingRad: -1.318,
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
  Object.freeze({ id: 'wk_school_drop', startSec: 8 * 3600, endSec: 8 * 3600 + 25 * 60, destKey: 'schulhaus_dorf', purpose: 'Driving to school' }),
  Object.freeze({ id: 'wk_coop_run', startSec: 10 * 3600 + 30 * 60, endSec: 11 * 3600 + 25 * 60, destKey: 'coop', purpose: 'Going shopping' }),
  Object.freeze({ id: 'wk_midday_errand', startSec: 13 * 3600 + 15 * 60, endSec: 13 * 3600 + 45 * 60, destKey: 'midday_dynamic', purpose: 'Out and about' }),
  Object.freeze({ id: 'wk_school_pick', startSec: 15 * 3600 + 20 * 60, endSec: 15 * 3600 + 45 * 60, destKey: 'schulhaus_dorf', purpose: 'Driving to school' }),
  Object.freeze({ id: 'wk_evening_trip', startSec: 18 * 3600 + 10 * 60, endSec: 19 * 3600 + 5 * 60, destKey: 'evening_dynamic', purpose: 'Out in the evening' }),
]);

const MX5_SATURDAY_TRIPS = Object.freeze([
  Object.freeze({ id: 'sat_coop', startSec: 9 * 3600 + 30 * 60, endSec: 10 * 3600 + 30 * 60, destKey: 'coop', purpose: 'Going shopping' }),
  Object.freeze({ id: 'sat_afternoon', startSec: 13 * 3600 + 30 * 60, endSec: 15 * 3600, destKey: 'sat_leisure', purpose: 'Out for a drive' }),
  Object.freeze({ id: 'sat_dinner', startSec: 18 * 3600 + 30 * 60, endSec: 20 * 3600 + 15 * 60, destKey: 'chez_fritz', purpose: 'Going out for dinner' }),
]);

const MX5_SUNDAY_TRIPS = Object.freeze([
  Object.freeze({ id: 'sun_village', startSec: 10 * 3600 + 15 * 60, endSec: 11 * 3600 + 30 * 60, destKey: 'dorfplatz', purpose: 'Going to the bakery' }),
  Object.freeze({ id: 'sun_lake', startSec: 14 * 3600, endSec: 15 * 3600 + 30 * 60, destKey: 'sun_leisure', purpose: 'Out for a drive by the lake' }),
  Object.freeze({ id: 'sun_dinner', startSec: 18 * 3600, endSec: 19 * 3600 + 30 * 60, destKey: 'chez_fritz', purpose: 'Going out for dinner' }),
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
 * Pure deterministic schedule evaluator for the cyclist.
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

  // Cyclists ride in rain; stay home only in snow/slush, freezing rain (black ice), or extreme cold.
  const roadUnsafe = w.condition === 'snow'
    || w.snowCover >= 0.15
    || (w.condition === 'rain' && w.temperatureC !== null && w.temperatureC <= 0)
    || (w.temperatureC !== null && w.temperatureC <= -6);
  if (roadUnsafe) {
    return {
      state: 'home_snow',
      phase: 'home',
      onMap: false,
      lightsOn: false,
      slotId: null,
      corridor: null,
      label: w.condition === 'rain'
        ? 'At home (freezing rain, icy roads)'
        : ((w.condition === 'snow' || w.snowCover >= 0.15) ? 'At home (snow, the bike stays indoors)' : 'At home (sub-freezing cold)'),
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
        label: `Riding home (arrives ${returnTime})`,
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
    label: `At home (next ride ${formatHHMM(nextSlot.startSec)})`,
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
 * Pure deterministic schedule evaluator for the moon-grey Mazda MX-5.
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
      // Hard guardrail: Coop is NEVER open on Sunday or public holidays in Kilchberg ZH
      const isPublicHoliday = !!(clockSnap && clockSnap.clockMode !== 'deterministic' && Number.isInteger(clockSnap.year) && Number.isInteger(clockSnap.month) && Number.isInteger(clockSnap.dayOfMonth) && isHoliday(dayNumber(clockSnap.year, clockSnap.month, clockSnap.dayOfMonth)));
      if ((clockNorm.isSunday || isPublicHoliday) && destKey === 'coop') {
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
        purpose: 'Driving home',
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

  // Between trips: parked at home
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
    purpose: `Parked until ${formatHHMM(nextTrip.startSec)}`,
    destKey: null,
    destinationName: 'home',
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
export function evalRoadsterState(clockSnap, weatherSnap) {
  return {
    home: HOME,
    cyclist: evalCyclistSchedule(clockSnap, weatherSnap),
    mx5: evalMx5Schedule(clockSnap, weatherSnap),
  };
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

/** The Mazda MX-5 of the house, in moon grey. opts: { topDown, lightsOn, isDriving, braking }. */
export function draw3DMazdaMX5(targetCtx, cam, pos, wScale, mode, opts = {}) {
  if (!targetCtx || !isValidCam(cam) || !pos ||
      !Number.isFinite(pos.wx) || !Number.isFinite(pos.wy) ||
      !Number.isFinite(pos.tx) || !Number.isFinite(pos.ty)) return;
  drawRoadster(targetCtx, cam, pos, (Number.isFinite(wScale) && wScale > 0) ? wScale : DEFAULT_WSCALE, mode, opts);
}

/** The road cyclist of the house: red jersey with a white band, white helmet. */
export function draw3DOwnCyclist(targetCtx, cam, pos, wScale, mode, tSec, opts = {}) {
  if (!targetCtx || !isValidCam(cam) || !pos ||
      !Number.isFinite(pos.wx) || !Number.isFinite(pos.wy) ||
      !Number.isFinite(pos.tx) || !Number.isFinite(pos.ty)) return;
  drawBicycle(targetCtx, cam, pos, 0, (Number.isFinite(wScale) && wScale > 0) ? wScale : DEFAULT_WSCALE, mode, Number.isFinite(tSec) ? tSec : 0, {
    jersey: [217, 56, 46], helmet: [244, 247, 250], band: [248, 250, 252], lit: !!opts.lightsOn,
  });
}

/**
 * Create the LivingEngine plugin for the two.
 */
export function createRoadsterPlugin() {
  let lastState = null;
  let cachedInspectables = [];
  let lastWorldW = DEFAULT_WORLD_W;
  let lastWorldH = DEFAULT_WORLD_H;
  let town = null;
  let epoch = -1;
  let home = null;                                                      // the parking place of the house
  let car = null;                                                       // { at: where it stands, trip: { v }, goal }
  let bike = null;                                                      // { place: 'home' | 'away', trip: { v } }
  let farMx5Vis = null;
  let lastFarMx5T = null;
  const CAR = { group: 'own', id: 'own_mx5', colorIdx: 0, label: 'Moon-Grey Mazda MX-5' };
  const BIKE = { group: 'own', id: 'own_cyclist', colorIdx: 0, label: 'Cyclist' };
  const spot = {};

  /** The parking place for an errand: a free bay near the goal. */
  function placeFor(key) {
    const d = MX5_DESTINATIONS[key];
    unproject(d.uv[0], d.uv[1], 30, spot);
    const p = town.net.places[d.poiId];
    const node = p && p.doors ? town.net.doors[p.doors[0]].node : (p && p.spots ? town.net.spots[p.spots[0]].node : -1);
    const x = node >= 0 ? town.net.points.x[node] : spot.x; const y = node >= 0 ? town.net.points.y[node] : spot.y;
    return town.life.parkNear(x, y) || town.life.parkNear(x, y, 600);
  }

  function steerCar(plan) {
    const goalKey = plan.state === 'driving_out' || plan.state === 'parked_dest' ? plan.destKey : 'home';
    const fresh = !car;
    if (fresh) {
      car = { at: home, key: 'home', trip: null };
      if (plan.state === 'parked_dest' || plan.state === 'driving_back') { const d = placeFor(plan.destKey); if (d) { car.at = d; car.key = plan.destKey; } }
    }
    if (car.trip) return;
    if (car.key !== goalKey) {
      const to = goalKey === 'home' ? home : placeFor(goalKey); const from = car.at;
      const share = fresh && plan.isDriving ? Math.max(0.02, Math.min(0.92, plan.routeFrac)) : 0;
      if (to) {
        car.goal = goalKey;
        from.car = CAR;
        const arrived = () => { car.at = to; car.key = goalKey; car.trip = null; };
        if (share > 0) from.car = null;
        car.trip = town.life.carTrip(CAR, from, to, arrived, share);
        if (!car.trip) { from.car = null; arrived(); }
      }
    }
    if (!car.trip) car.at.car = CAR;
  }

  function steerBike(plan) {
    const fresh = !bike;
    if (fresh) bike = { place: plan.state === 'riding_offmap' || plan.state === 'riding_back' ? 'away' : 'home', trip: null };
    const goal = plan.state === 'riding_out' || plan.state === 'riding_offmap' ? 'away' : 'home';
    if (bike.trip || bike.place === goal) return;
    const out = goal === 'away';
    const rides = [...CYCLIST_RIDE_SLOTS.weekday, ...CYCLIST_RIDE_SLOTS.weekend];
    const slot = rides.find((x) => x.corridor === (plan.corridor || bike.corridor)) || rides[0];
    bike.corridor = slot.corridor;
    unproject(slot.exitUv[0], slot.exitUv[1], 12, spot);
    const gate = town.life.gateNear(spot.x, spot.y, out);
    const share = fresh && plan.onMap ? Math.max(0.02, Math.min(0.9, plan.routeFrac)) : 0;
    const done = () => { bike.trip = null; bike.place = out ? 'away' : 'home'; };
    bike.trip = town.life.bikeTrip(BIKE, home, gate, out, done, share);
    if (!bike.trip) done();
  }

  function evaluateFrame(ctx) {
    if (ctx && Number.isFinite(ctx.worldW)) lastWorldW = ctx.worldW;
    if (ctx && Number.isFinite(ctx.worldH)) lastWorldH = ctx.worldH;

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
    const cycSched = evalCyclistSchedule(effectiveClock, weatherSnap);
    const plan = evalMx5Schedule(effectiveClock, weatherSnap);

    const now = townOf(ctx);
    if (now !== town) { town = now; home = town ? town.life.ownDrive(...HOME.at) : null; epoch = -1; }
    if (town && home && town.ready) {
      if (epoch !== town.epoch) { epoch = town.epoch; car = bike = null; }
      steerCar(plan);
      steerBike(cycSched);
    }

    const pose = (trip, at) => {
      if (trip && trip.v && trip.v.state !== 'gone') return town.where(trip.v, lastWorldW, lastWorldH);
      return at ? town.stand(at, lastWorldW, lastWorldH) : null;
    };
    const mx5Pose = car ? pose(car.trip, car.trip && !car.trip.v ? null : car.at) : null;
    const cycPose = bike && bike.trip ? pose(bike.trip, null) : null;
    const driving = !!(car && car.trip); const v = driving ? car.trip.v : null;
    const state = driving ? (car.goal === 'home' ? 'driving_back' : 'driving_out') : (!car || car.key === 'home' ? 'parked_home' : 'parked_dest');
    const mx5Sched = {
      ...plan, state, isDriving: driving, lightsOn: driving && areLightsNeeded(clockNorm), braking: !!(v && v.a < -0.7),
      ...(state === 'parked_home' && plan.state !== 'parked_home' ? { destinationName: 'home', destKey: null } : {}),
    };
    cycSched.onMap = !!cycPose;

    const telemetry = {
      home: {
        uv: HOME.uv,
      },
      clockSecOfDay: clockNorm.secOfDay,
      mode: clockNorm.mode,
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
        u: cycPose ? cycPose.u : HOME.uv[0],
        v: cycPose ? cycPose.v : HOME.uv[1],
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
        u: mx5Pose ? mx5Pose.u : HOME.drivewayUv[0],
        v: mx5Pose ? mx5Pose.v : HOME.drivewayUv[1],
      },
    };
    if (ctx && ctx.shared) ctx.shared.roadsterTelemetry = telemetry;

    lastState = { clockNorm, cycSched, cycPose, mx5Sched, mx5Pose, telemetry };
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
    id: 'roadster',
    name: 'Cyclist & Moon-Grey Mazda MX-5',
    category: 'people',
    layers: ['ground_y'],
    priority: 32,
    enabledByDefault: true,

    init(ctx) {
      town = null;
      farMx5Vis = null;
      lastFarMx5T = null;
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
          id: 'own_mx5',
          wx: p.wx,
          wy: p.wy,
          radiusCss: 14,
          title: 'Mazda MX-5',
          sub: m.purpose,
          specs: [
            ['Colour', 'Moon grey'],
            ['Roof', m.topDown ? 'Open' : 'Closed'],
            ['Status', m.state === 'parked_home' ? 'Parked' : (m.state === 'parked_dest' ? `Parked at ${m.destinationName}` : `Driving to ${m.destinationName}`)],
            ['Headlights', m.lightsOn ? 'On' : 'Off'],
          ],
        });

        if (camValid) {
          const sx = p.wx * scale + offsetX;
          const sy = p.wy * scale + offsetY;
          const pad = m.lightsOn ? 90 : 48;
          if (isInView(ctx, cam, sx, sy, pad)) {
            if (s < 0.35) {
              const tSec = Number.isFinite(ctx && ctx.tSec) ? ctx.tSec : 0;
              const farDt = (lastFarMx5T === null || Math.abs(tSec - lastFarMx5T) > 2.0) ? -1 : Math.abs(tSec - lastFarMx5T);
              lastFarMx5T = tSec;
              const depthMgr = ctx && ctx.depthMgr;
              let vis = 1;
              if (depthMgr && depthMgr.hasDepthMap && depthMgr.hasDepthMap() && depthMgr.farVehicleVisibility) {
                const target = depthMgr.farVehicleVisibility(p.wx, p.wy, p.tx, p.ty, 8.0 * wScale, p.d16, lastWorldW, lastWorldH, 1.4 * wScale);
                if (farMx5Vis === null || farDt < 0) vis = target;
                else if (farDt === 0) vis = farMx5Vis;
                else vis = farMx5Vis + (target - farMx5Vis) * (1 - Math.exp(-farDt / 0.18));
                farMx5Vis = vis;
              }
              if (vis >= 0.04) {
                const drawOpts = {
                  topDown: m.topDown,
                  lightsOn: m.lightsOn,
                  isDriving: m.isDriving,
                  braking: m.braking,
                };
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
                    const was = targetCtx.globalAlpha;
                    targetCtx.globalAlpha = was * p.alpha * vis;
                    draw3DMazdaMX5(targetCtx, drawCam, p, wScale, mode, drawOpts);
                    targetCtx.globalAlpha = was;
                  },
                });
              }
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
                body: town && p.on ? town.trafficSim.bodyOf(p, lastWorldW, lastWorldH) : null,
                draw(targetCtx, drawCam) {
                  const was = targetCtx.globalAlpha;
                  targetCtx.globalAlpha = was * p.alpha;
                  draw3DMazdaMX5(targetCtx, drawCam, p, wScale, mode, drawOpts);
                  targetCtx.globalAlpha = was;
                },
              });
            }
          }
        }
      }

      // 2. The cyclist (only drawn when on-map during outbound/inbound phases)
      if (st.cycSched.onMap && st.cycPose) {
        const p = st.cycPose;
        const c = st.cycSched;
        inspectables.push({
          kind: 'own_cyclist',
          id: 'own_cyclist',
          wx: p.wx,
          wy: p.wy,
          radiusCss: 12,
          title: 'Cyclist',
          sub: c.label,
          specs: [
            ['Now', c.state === 'riding_out' ? 'Riding out of Kilchberg' : 'On the way home'],
            ['Left at', c.departTime],
            ['Back at', c.returnTime],
            ['Done', `${c.progressPct}% of the ride`],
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
                  const was = targetCtx.globalAlpha;
                  targetCtx.globalAlpha = was * p.alpha;
                  draw3DOwnCyclist(targetCtx, drawCam, p, wScale, mode, cycSec, cycOpts);
                  targetCtx.globalAlpha = was;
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
      if (kind === 'mx5' || kind === 'own_mx5') {
        const p = lastState.mx5Pose;
        if (!p) return null;
        return {
          wx: p.wx,
          wy: p.wy,
          label: `Moon-Grey Mazda MX-5 (${lastState.mx5Sched.destinationName})`,
        };
      }
      if (kind === 'own_cyclist') {
        const p = lastState.cycPose;
        if (!p) {
          return {
            wx: HOME.uv[0] * lastWorldW,
            wy: HOME.uv[1] * lastWorldH,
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
      town = null;
      home = car = bike = null;
      lastState = null;
      cachedInspectables = [];
    },
  };
}
