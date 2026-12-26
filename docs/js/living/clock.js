/**
 * Real-Time Europe/Zurich KilchbergClock & Continuous Diurnal Curves (v14).
 *
 * Supports three clock modes:
 *   1. 'live': real Europe/Zurich CET/CEST time via Intl.DateTimeFormat,
 *      astronomical solar elevation for Kilchberg (47.324°N, 8.549°E),
 *      automatic day/sunset/night preset selection, and continuous diurnal activity.
 *   2. 'manual': user-scrubbed minutes-of-day (0..1440) with optional speed multiplier.
 *   3. 'deterministic': zero wall-clock dependency (`?t=<sec>`), anchored to canonical
 *      preset times (day 14:22, sunset 19:42, night 22:15) + `tSec`.
 */

export const KILCHBERG_LAT_DEG = 47.324;
export const KILCHBERG_LON_DEG = 8.549;

const MAX_DATE_MS = 8.64e15;

const PRESET_ANCHOR_SEC = Object.freeze({
  day: 14 * 3600 + 22 * 60,
  sunset: 19 * 3600 + 42 * 60,
  night: 22 * 3600 + 15 * 60,
});

const WEEKDAY_MAP = Object.freeze({
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
});

const MONTH_CUM_DAYS = [0, 0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

const ZURICH_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Zurich',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'short',
});

function safeMod(val, mod) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  const r = val % mod;
  const wrapped = r < 0 ? r + mod : r;
  // Guard against floating-point edge where wrapped === mod
  return wrapped >= mod ? 0 : wrapped;
}

function clamp(val, lo, hi) {
  return val < lo ? lo : (val > hi ? hi : val);
}

function pad2(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);
}

function wrapHourDist(h, center) {
  const d = Math.abs(h - center);
  return d <= 12 ? d : 24 - d;
}

function gauss(h, center, sigma) {
  const d = wrapHourDist(h, center);
  return Math.exp(-(d * d) / (2 * sigma * sigma));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

let _zurichSecCache = null;

/**
 * Extract genuine DST-aware Europe/Zurich time components from a UTC epoch timestamp.
 */
export function getZurichTimeParts(nowMs = Date.now()) {
  const safeMs = (typeof nowMs === 'number' && Number.isFinite(nowMs) && Math.abs(nowMs) <= MAX_DATE_MS)
    ? nowMs
    : Date.now();
  const secEpoch = Math.floor(safeMs / 1000);
  const subMs = safeMs - secEpoch * 1000;
  if (_zurichSecCache && _zurichSecCache.secEpoch === secEpoch) {
    const c = _zurichSecCache;
    return {
      year: c.year,
      month: c.month,
      day: c.day,
      dayOfYear: c.dayOfYear,
      dayOfWeek: c.dayOfWeek,
      hours: c.hours,
      minutes: c.minutes,
      seconds: c.seconds,
      zurichSecOfDay: safeMod(c.baseZurichSec + subMs / 1000, 86400),
      tzLabel: c.tzLabel,
      utcHours: c.baseUtcHours + subMs / 3600000,
    };
  }

  let date = new Date(safeMs);
  if (Number.isNaN(date.getTime())) {
    date = new Date(Date.now());
  }
  const parts = ZURICH_FMT.formatToParts(date);

  let year = 2026;
  let month = 6;
  let day = 21;
  let dayOfWeek = 3;
  let hours = 14;
  let minutes = 22;
  let seconds = 0;
  let tzRaw = 'CET';

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.type === 'year') year = parseInt(p.value, 10) || year;
    else if (p.type === 'month') month = parseInt(p.value, 10) || month;
    else if (p.type === 'day') day = parseInt(p.value, 10) || day;
    else if (p.type === 'weekday') dayOfWeek = WEEKDAY_MAP[p.value] ?? dayOfWeek;
    else if (p.type === 'hour') hours = parseInt(p.value, 10) % 24;
    else if (p.type === 'minute') minutes = parseInt(p.value, 10) % 60;
    else if (p.type === 'second') seconds = parseInt(p.value, 10) % 60;
    else if (p.type === 'timeZoneName') tzRaw = p.value;
  }

  const leapBonus = (month > 2 && isLeapYear(year)) ? 1 : 0;
  const dayOfYear = (MONTH_CUM_DAYS[clamp(month, 1, 12)] || 0) + day + leapBonus;

  // Determine CET (UTC+1) vs CEST (UTC+2) robustly across ICU/Node locales
  let tzLabel = 'CET';
  if (tzRaw === 'CEST' || tzRaw.includes('+2') || tzRaw.includes('GMT+2')) {
    tzLabel = 'CEST';
  } else if (tzRaw === 'CET' || tzRaw.includes('+1') || tzRaw.includes('GMT+1')) {
    tzLabel = 'CET';
  } else {
    const utcH = date.getUTCHours();
    const diff = ((hours - utcH) % 24 + 24) % 24;
    tzLabel = diff === 2 ? 'CEST' : 'CET';
  }

  const baseUtcHours = date.getUTCHours()
    + date.getUTCMinutes() / 60
    + date.getUTCSeconds() / 3600;
  const baseZurichSec = hours * 3600 + minutes * 60 + seconds;
  const utcMs = date.getUTCMilliseconds();

  _zurichSecCache = {
    secEpoch,
    year,
    month,
    day,
    dayOfYear,
    dayOfWeek,
    hours,
    minutes,
    seconds,
    baseZurichSec,
    tzLabel,
    baseUtcHours,
  };

  return {
    year,
    month,
    day,
    dayOfYear,
    dayOfWeek,
    hours,
    minutes,
    seconds,
    zurichSecOfDay: safeMod(baseZurichSec + utcMs / 1000, 86400),
    tzLabel,
    utcHours: baseUtcHours + utcMs / 3600000,
  };
}

/** Summer time in Switzerland: from the last Sunday of March to the last Sunday of October. */
function summerTimeLabel(year, month, day) {
  if (month < 3 || month > 10) return 'CET';
  if (month > 3 && month < 10) return 'CEST';
  const lastSunday = 31 - new Date(Date.UTC(year, month - 1, 31)).getUTCDay();
  return (month === 3) === (day >= lastSunday) ? 'CEST' : 'CET';
}

/**
 * Compute astronomical solar elevation angle (degrees) using NOAA/Spencer equations.
 * Defaults to Kilchberg, ZH (47.324°N, 8.549°E).
 */
export function computeSolarElevationDeg(
  dayOfYear,
  utcHours,
  latDeg = KILCHBERG_LAT_DEG,
  lonDeg = KILCHBERG_LON_DEG,
) {
  const doy = (typeof dayOfYear === 'number' && Number.isFinite(dayOfYear)) ? clamp(dayOfYear, 1, 366) : 172;
  const utcH = safeMod(utcHours, 24);
  const safeLat = (typeof latDeg === 'number' && Number.isFinite(latDeg)) ? clamp(latDeg, -90, 90) : KILCHBERG_LAT_DEG;
  const safeLon = (typeof lonDeg === 'number' && Number.isFinite(lonDeg)) ? clamp(lonDeg, -180, 180) : KILCHBERG_LON_DEG;
  const latRad = (safeLat * Math.PI) / 180;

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
  const hourAngleRad = ((trueSolarMin / 4 - 180) * Math.PI) / 180;

  const sinElev = Math.sin(latRad) * Math.sin(decl)
    + Math.cos(latRad) * Math.cos(decl) * Math.cos(hourAngleRad);
  return Math.asin(clamp(sinElev, -1, 1)) * (180 / Math.PI);
}

/**
 * Compute smooth, bounded continuous diurnal activity multipliers for Kilchberg.
 */
export function computeDiurnalActivity(zurichSecOfDay, dayOfWeek = 3) {
  const sec = safeMod(zurichSecOfDay, 86400);
  const h = sec / 3600;
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

  // Commuter peaks around 07:30 and 17:45 (slightly gentler on weekends)
  const amRush = gauss(h, 7.5, 1.35);
  const pmRush = gauss(h, 17.75, 1.55);
  const middayBase = gauss(h, 12.75, 3.2) * 0.42;
  const rushWeight = isWeekend ? 0.55 : 1.0;
  const commuterFactor = clamp(0.12 + rushWeight * (1.22 * amRush + 1.18 * pmRush) + middayBase, 0.1, 1.4);

  // Road traffic: quiet overnight, strong morning/evening peaks, steady daytime
  const dayPlate = smoothstep(5.2, 8.0, h) * (1 - smoothstep(19.5, 23.0, h));
  const trafficRaw = 0.17 + 0.68 * dayPlate + 0.32 * rushWeight * Math.max(amRush, pmRush);
  const trafficFactor = clamp(trafficRaw, 0.15, 1.2);

  // Pedestrians: active morning through golden-hour promenade, quiet late night
  const pedDay = smoothstep(6.0, 9.0, h) * (1 - smoothstep(20.0, 23.2, h));
  const lunchStroll = gauss(h, 12.5, 1.6) * 0.24;
  const evePromenade = gauss(h, 18.2, 1.8) * 0.22;
  const pedestrianFactor = clamp(0.14 + 0.76 * pedDay + lunchStroll + evePromenade, 0.12, 1.2);

  // Leisure (Seebad, SUPs, lakeside sports): zero late night, peaks warm afternoon
  const leisureEnvelope = smoothstep(6.8, 9.5, h) * (1 - smoothstep(19.8, 21.8, h));
  const afternoonPeak = gauss(h, 15.2, 3.0) * 0.42;
  const weekendBoost = isWeekend ? 1.12 : 1.0;
  const leisureFactor = clamp((0.76 * leisureEnvelope + afternoonPeak * leisureEnvelope) * weekendBoost, 0.0, 1.2);

  // Night darkness factor: 0 in full day, smooth rise through dusk, 1 overnight
  const duskRise = smoothstep(18.5, 21.4, h);
  const dawnFall = 1 - smoothstep(5.0, 7.6, h);
  const nightFactor = clamp(Math.max(duskRise, dawnFall), 0.0, 1.0);

  return {
    commuterFactor: Math.round(commuterFactor * 1000) / 1000,
    trafficFactor: Math.round(trafficFactor * 1000) / 1000,
    pedestrianFactor: Math.round(pedestrianFactor * 1000) / 1000,
    leisureFactor: Math.round(leisureFactor * 1000) / 1000,
    nightFactor: Math.round(nightFactor * 1000) / 1000,
  };
}

function seasonFromMonth(month) {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

function computeDayOfYear(year, month, dayOfMonth) {
  const m = clamp(month, 1, 12);
  const leapBonus = (m > 2 && isLeapYear(year)) ? 1 : 0;
  return (MONTH_CUM_DAYS[m] || 0) + dayOfMonth + leapBonus;
}

function addDaysUTC(year, month, dayOfMonth, dayDelta) {
  if (!dayDelta) {
    return { year, month, dayOfMonth, dayOfYear: computeDayOfYear(year, month, dayOfMonth) };
  }
  const d = new Date(Date.UTC(year, month - 1, dayOfMonth + dayDelta));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const dom = d.getUTCDate();
  return { year: y, month: m, dayOfMonth: dom, dayOfYear: computeDayOfYear(y, m, dom) };
}

function presetFromSolarElevation(elevDeg) {
  if (elevDeg > 6.0) return 'day';
  if (elevDeg >= -4.0) return 'sunset';
  return 'night';
}

function normalizePreset(p, fallback = 'day') {
  return (p === 'day' || p === 'sunset' || p === 'night') ? p : fallback;
}

function normalizeSeason(s) {
  return (s === 'spring' || s === 'summer' || s === 'autumn' || s === 'winter') ? s : null;
}

export function createKilchbergClock(opts = {}) {
  const safeOpts = (opts && typeof opts === 'object') ? opts : {};
  let clockMode = (safeOpts.mode === 'live' || safeOpts.mode === 'manual' || safeOpts.mode === 'deterministic')
    ? safeOpts.mode
    : 'live';
  let manualMinutes = (typeof safeOpts.manualMinutes === 'number' && Number.isFinite(safeOpts.manualMinutes))
    ? safeMod(safeOpts.manualMinutes, 1440)
    : (14 * 60 + 22);
  let manualYear = 2026;
  let manualMonth = 6;
  let manualDayOfMonth = 21;
  let manualDayOfWeek = 3;
  let manualTzLabel = 'CEST';
  let manualDateMoved = false;      // the day was changed by hand, so summer time follows from the date
  let manualAnchorTSec = null;
  let lastSampleTSec = null;
  let lastSampleNowMs = null;
  let lastZurichSec = null;
  let presetOverride = (safeOpts.presetOverride === 'day' || safeOpts.presetOverride === 'sunset' || safeOpts.presetOverride === 'night')
    ? safeOpts.presetOverride
    : 'auto';
  let dayOfWeekOverride = (typeof safeOpts.dayOfWeekOverride === 'number' && Number.isFinite(safeOpts.dayOfWeekOverride))
    ? (((Math.floor(safeOpts.dayOfWeekOverride) % 7) + 7) % 7)
    : null;
  let seasonOverride = normalizeSeason(safeOpts.seasonOverride);
  let detPreset = normalizePreset(safeOpts.preset, 'day');
  let detBaseTSec = (typeof safeOpts.tSec === 'number' && Number.isFinite(safeOpts.tSec)) ? safeOpts.tSec : 0;
  let speedMultiplier = (typeof safeOpts.speedMultiplier === 'number' && Number.isFinite(safeOpts.speedMultiplier))
    ? clamp(safeOpts.speedMultiplier, -120, 120)
    : 1;
  let jumpNonce = 0;
  let lastJumpDeltaSec = 0;
  let isTimelapseActive = false;
  let timelapseMotionRate = 1;

  function anchorManualFromLive(nowMs, anchorT) {
    const parts = getZurichTimeParts(nowMs);
    manualMinutes = parts.zurichSecOfDay / 60;
    manualYear = parts.year;
    manualMonth = parts.month;
    manualDayOfMonth = parts.day;
    manualDayOfWeek = parts.dayOfWeek;
    manualTzLabel = parts.tzLabel;
    manualDateMoved = false;
    manualAnchorTSec = (typeof anchorT === 'number' && Number.isFinite(anchorT)) ? anchorT : null;
  }

  function advanceManualByMinutes(deltaMin) {
    const totalMin = manualMinutes + deltaMin;
    const dayDelta = deltaMin > 0
      ? Math.floor((totalMin + 1e-9) / 1440)
      : Math.floor(totalMin / 1440);
    manualMinutes = safeMod(totalMin, 1440);
    if (deltaMin > 0 && manualMinutes > 1440 - 1e-9) {
      manualMinutes = 0;
    }
    if (dayDelta !== 0) {
      manualDayOfWeek = (((manualDayOfWeek + dayDelta) % 7) + 7) % 7;
      if (dayOfWeekOverride !== null) {
        dayOfWeekOverride = (((dayOfWeekOverride + dayDelta) % 7) + 7) % 7;
      }
      const nextDate = addDaysUTC(manualYear, manualMonth, manualDayOfMonth, dayDelta);
      manualYear = nextDate.year;
      manualMonth = nextDate.month;
      manualDayOfMonth = nextDate.dayOfMonth; manualDateMoved = true;
    }
  }

  function commitManualElapsed() {
    if (clockMode === 'manual' && manualAnchorTSec !== null && lastSampleTSec !== null) {
      const elapsedSec = (lastSampleTSec - manualAnchorTSec) * speedMultiplier;
      advanceManualByMinutes(elapsedSec / 60);
      manualAnchorTSec = lastSampleTSec;
    }
  }

  return {
    setMode(mode) {
      if (mode === 'live' || mode === 'manual' || mode === 'deterministic') {
        const prevMode = clockMode;
        if (mode === 'manual' && prevMode === 'live') {
          anchorManualFromLive(lastSampleNowMs !== null ? lastSampleNowMs : Date.now(), null);
        } else if (mode === 'manual' && prevMode === 'manual') {
          commitManualElapsed();
        }
        clockMode = mode;
        if (mode === 'manual') {
          manualAnchorTSec = null;
          lastSampleTSec = null;
        }
        if (mode !== prevMode) {
          jumpNonce++;
        }
      }
      return clockMode;
    },

    setManualMinutes(minutesOfDay) {
      if (typeof minutesOfDay === 'number' && Number.isFinite(minutesOfDay)) {
        if (clockMode === 'live') {
          anchorManualFromLive(lastSampleNowMs !== null ? lastSampleNowMs : Date.now(), null);
        } else if (clockMode === 'manual') {
          commitManualElapsed();
        }
        const prevSec = lastZurichSec !== null ? lastZurichSec : manualMinutes * 60;
        clockMode = 'manual';
        const dayDelta = Math.floor(minutesOfDay / 1440);
        const wrappedMin = safeMod(minutesOfDay, 1440);
        if (dayDelta !== 0) {
          manualDayOfWeek = (((manualDayOfWeek + dayDelta) % 7) + 7) % 7;
          if (dayOfWeekOverride !== null) {
            dayOfWeekOverride = (((dayOfWeekOverride + dayDelta) % 7) + 7) % 7;
          }
          const nextDate = addDaysUTC(manualYear, manualMonth, manualDayOfMonth, dayDelta);
          manualYear = nextDate.year;
          manualMonth = nextDate.month;
          manualDayOfMonth = nextDate.dayOfMonth; manualDateMoved = true;
        }
        manualMinutes = wrappedMin;
        manualAnchorTSec = null;
        lastSampleTSec = null;
        const newSec = wrappedMin * 60;
        lastJumpDeltaSec = dayDelta * 86400 + (newSec - prevSec);
        lastZurichSec = newSec;
        jumpNonce++;
      }
      return manualMinutes;
    },

    jumpToHour(hour, minute = 0) {
      if (typeof hour === 'number' && Number.isFinite(hour)) {
        const safeMin = (typeof minute === 'number' && Number.isFinite(minute)) ? minute : 0;
        if (clockMode === 'live') {
          anchorManualFromLive(lastSampleNowMs !== null ? lastSampleNowMs : Date.now(), null);
        } else if (clockMode === 'manual') {
          commitManualElapsed();
        }
        const prevSec = lastZurichSec !== null ? lastZurichSec : manualMinutes * 60;
        clockMode = 'manual';
        const rawMinutes = hour * 60 + safeMin;
        const dayDelta = Math.floor(rawMinutes / 1440);
        const wrappedMin = safeMod(rawMinutes, 1440);
        if (dayDelta !== 0) {
          manualDayOfWeek = (((manualDayOfWeek + dayDelta) % 7) + 7) % 7;
          if (dayOfWeekOverride !== null) {
            dayOfWeekOverride = (((dayOfWeekOverride + dayDelta) % 7) + 7) % 7;
          }
          const nextDate = addDaysUTC(manualYear, manualMonth, manualDayOfMonth, dayDelta);
          manualYear = nextDate.year;
          manualMonth = nextDate.month;
          manualDayOfMonth = nextDate.dayOfMonth; manualDateMoved = true;
        }
        manualMinutes = wrappedMin;
        manualAnchorTSec = null;
        lastSampleTSec = null;
        const newSec = wrappedMin * 60;
        lastJumpDeltaSec = dayDelta * 86400 + (newSec - prevSec);
        lastZurichSec = newSec;
        jumpNonce++;
      }
      return manualMinutes;
    },

    advanceTimelapseMinutes(deltaMin, meta = null) {
      if (typeof deltaMin === 'number' && Number.isFinite(deltaMin)) {
        if (clockMode === 'live') {
          anchorManualFromLive(lastSampleNowMs !== null ? lastSampleNowMs : Date.now(), null);
        }
        clockMode = 'manual';
        advanceManualByMinutes(deltaMin);
        manualAnchorTSec = null;
        lastSampleTSec = null;
        lastZurichSec = manualMinutes * 60;
      }
      if (meta && typeof meta === 'object') {
        if (typeof meta.active === 'boolean') {
          isTimelapseActive = meta.active;
        }
        if (typeof meta.motionRate === 'number' && Number.isFinite(meta.motionRate)) {
          timelapseMotionRate = clamp(meta.motionRate, 0.25, 16);
        }
      }
      return manualMinutes;
    },

    setTimelapseMeta(active, motionRate = 1) {
      isTimelapseActive = Boolean(active);
      timelapseMotionRate = (isTimelapseActive && typeof motionRate === 'number' && Number.isFinite(motionRate))
        ? clamp(motionRate, 0.25, 16)
        : 1;
      return { isTimelapse: isTimelapseActive, timelapseMotionRate };
    },

    returnToPresent() {
      const prevSec = lastZurichSec !== null ? lastZurichSec : manualMinutes * 60;
      clockMode = 'live';
      speedMultiplier = 1;
      presetOverride = 'auto';
      dayOfWeekOverride = null;
      seasonOverride = null;
      isTimelapseActive = false;
      timelapseMotionRate = 1;
      manualAnchorTSec = null;
      const nowParts = getZurichTimeParts(Date.now());
      lastJumpDeltaSec = nowParts.zurichSecOfDay - prevSec;
      lastZurichSec = nowParts.zurichSecOfDay;
      jumpNonce++;
      return clockMode;
    },

    setDayOfWeekOverride(dow) {
      if (dow === null || dow === undefined) {
        if (clockMode === 'manual') commitManualElapsed();
        dayOfWeekOverride = null;
        jumpNonce++;
      } else if (typeof dow === 'number' && Number.isFinite(dow)) {
        if (clockMode === 'manual') commitManualElapsed();
        dayOfWeekOverride = (((Math.floor(dow) % 7) + 7) % 7);
        jumpNonce++;
      }
      return dayOfWeekOverride;
    },

    setSeasonOverride(season) {
      if (season === null || season === undefined || season === 'auto') {
        seasonOverride = null;
      } else {
        const norm = normalizeSeason(season);
        if (norm) seasonOverride = norm;
      }
      return seasonOverride;
    },

    setPresetOverride(preset) {
      if (preset === 'auto' || preset === 'day' || preset === 'sunset' || preset === 'night') {
        presetOverride = preset;
      }
      return presetOverride;
    },

    setDeterministic(tSec, preset = 'day') {
      clockMode = 'deterministic';
      isTimelapseActive = false;
      timelapseMotionRate = 1;
      detBaseTSec = (typeof tSec === 'number' && Number.isFinite(tSec)) ? tSec : 0;
      detPreset = normalizePreset(preset, 'day');
      return { clockMode, detBaseTSec, detPreset };
    },

    setSpeedMultiplier(mult) {
      if (typeof mult === 'number' && Number.isFinite(mult)) {
        const clamped = clamp(mult, -120, 120);
        if (clockMode === 'live' && clamped !== 1) {
          anchorManualFromLive(lastSampleNowMs !== null ? lastSampleNowMs : Date.now(), lastSampleTSec);
          clockMode = 'manual';
        } else if (clockMode === 'manual') {
          commitManualElapsed();
        }
        speedMultiplier = clamped;
      }
      return speedMultiplier;
    },

    sample(nowMs, tSec) {
      let zurichSecOfDay = 0;
      let dayOfWeek = 3;
      let tzLabel = 'CEST';
      let year = 2026;
      let month = 6;
      let dayOfMonth = 21;
      let dayOfYear = 172;
      let utcHours = 12;
      let solarElevationDeg = 45;
      let autoPreset = 'day';
      let effectivePreset = 'day';

      if (clockMode === 'live') {
        lastSampleNowMs = (typeof nowMs === 'number' && Number.isFinite(nowMs)) ? nowMs : Date.now();
        if (typeof tSec === 'number' && Number.isFinite(tSec)) {
          lastSampleTSec = tSec;
        }
        const parts = getZurichTimeParts(lastSampleNowMs);
        zurichSecOfDay = parts.zurichSecOfDay;
        dayOfWeek = dayOfWeekOverride !== null ? dayOfWeekOverride : parts.dayOfWeek;
        tzLabel = parts.tzLabel;
        year = parts.year;
        month = parts.month;
        dayOfMonth = parts.day;
        dayOfYear = parts.dayOfYear;
        utcHours = parts.utcHours;
        solarElevationDeg = computeSolarElevationDeg(dayOfYear, utcHours, KILCHBERG_LAT_DEG, KILCHBERG_LON_DEG);
        autoPreset = presetFromSolarElevation(solarElevationDeg);
        effectivePreset = presetOverride !== 'auto' ? presetOverride : autoPreset;
      } else if (clockMode === 'manual') {
        const safeT = (typeof tSec === 'number' && Number.isFinite(tSec)) ? tSec : 0;
        if (manualAnchorTSec === null) {
          manualAnchorTSec = safeT;
        }
        lastSampleTSec = safeT;
        const elapsed = (safeT - manualAnchorTSec) * speedMultiplier;
        const totalSec = manualMinutes * 60 + elapsed;
        const dayDelta = Math.floor(totalSec / 86400);
        zurichSecOfDay = safeMod(totalSec, 86400);
        const effDate = addDaysUTC(manualYear, manualMonth, manualDayOfMonth, dayDelta);
        year = effDate.year;
        month = effDate.month;
        dayOfMonth = effDate.dayOfMonth;
        dayOfYear = effDate.dayOfYear;
        const baseDow = dayOfWeekOverride !== null ? dayOfWeekOverride : manualDayOfWeek;
        dayOfWeek = (((baseDow + dayDelta) % 7) + 7) % 7;
        tzLabel = dayDelta !== 0 || manualDateMoved ? summerTimeLabel(effDate.year, effDate.month, effDate.dayOfMonth) : manualTzLabel;
        const tzOffsetH = tzLabel === 'CET' ? 1 : 2;
        utcHours = safeMod(zurichSecOfDay / 3600 - tzOffsetH, 24);
        solarElevationDeg = computeSolarElevationDeg(dayOfYear, utcHours, KILCHBERG_LAT_DEG, KILCHBERG_LON_DEG);
        autoPreset = presetFromSolarElevation(solarElevationDeg);
        effectivePreset = presetOverride !== 'auto' ? presetOverride : autoPreset;
      } else {
        // 'deterministic' mode: zero wall-clock dependency
        const anchorPreset = presetOverride !== 'auto' ? presetOverride : detPreset;
        const baseSec = PRESET_ANCHOR_SEC[anchorPreset] ?? PRESET_ANCHOR_SEC.day;
        const safeT = (typeof tSec === 'number' && Number.isFinite(tSec)) ? tSec : detBaseTSec;
        const totalSec = baseSec + safeT * speedMultiplier;
        const dayDelta = Math.floor(totalSec / 86400);
        zurichSecOfDay = safeMod(totalSec, 86400);
        const effDate = addDaysUTC(2026, 6, 21, dayDelta);
        year = effDate.year;
        month = effDate.month;
        dayOfMonth = effDate.dayOfMonth;
        dayOfYear = effDate.dayOfYear;
        const baseDow = dayOfWeekOverride !== null ? dayOfWeekOverride : 3;
        dayOfWeek = (((baseDow + dayDelta) % 7) + 7) % 7;
        tzLabel = 'CEST';
        utcHours = safeMod(zurichSecOfDay / 3600 - 2, 24);
        solarElevationDeg = computeSolarElevationDeg(dayOfYear, utcHours, KILCHBERG_LAT_DEG, KILCHBERG_LON_DEG);
        autoPreset = presetFromSolarElevation(solarElevationDeg);
        effectivePreset = anchorPreset;
      }

      lastZurichSec = zurichSecOfDay;

      const wholeSec = Math.floor(zurichSecOfDay);
      const hours = Math.floor(wholeSec / 3600) % 24;
      const minutes = Math.floor((wholeSec % 3600) / 60) % 60;
      const seconds = wholeSec % 60;
      const formattedHHMM = `${pad2(hours)}:${pad2(minutes)}`;
      const diurnalActivity = computeDiurnalActivity(zurichSecOfDay, dayOfWeek);
      const season = seasonOverride !== null ? seasonOverride : seasonFromMonth(month);

      return {
        clockMode,
        zurichSecOfDay,
        hours,
        minutes,
        seconds,
        tzLabel,
        formattedHHMM,
        dayOfWeek,
        year,
        month,
        dayOfMonth,
        dayOfYear,
        season,
        isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
        isSunday: dayOfWeek === 0,
        isWednesday: dayOfWeek === 3,
        speedMultiplier,
        isPaused: speedMultiplier === 0,
        isRewinding: speedMultiplier < 0,
        isTimelapse: isTimelapseActive,
        timelapseMotionRate: isTimelapseActive ? timelapseMotionRate : 1,
        jumpNonce,
        lastJumpDeltaSec: Math.round(lastJumpDeltaSec * 100) / 100,
        solarElevationDeg: Math.round(solarElevationDeg * 100) / 100,
        autoPreset,
        effectivePreset,
        diurnalActivity,
      };
    },
  };
}
