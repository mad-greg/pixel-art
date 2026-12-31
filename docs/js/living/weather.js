/**
 * Live Kilchberg ZH Weather & Season Service (v15.0).
 *
 * Fetches current weather for Kilchberg ZH (47.324°N, 8.549°E) from Open-Meteo
 * with a 10-minute in-memory + localStorage cache, 4-second abort timeout, and
 * silent offline fallback (zero console.error, zero unhandled rejections).
 *
 * In deterministic (?t=) mode, ZERO network requests are made and snapshots
 * default to summer/sunny unless explicitly overridden.
 *
 * Fully deterministic (no non-deterministic PRNG).
 */

export const OPEN_METEO_KILCHBERG_URL =
  'https://api.open-meteo.com/v1/forecast'
  + '?latitude=47.324&longitude=8.549'
  + '&current=temperature_2m,weather_code,cloud_cover,precipitation,rain,snowfall,snow_depth,wind_speed_10m'
  + '&timezone=Europe%2FZurich';

export const CACHE_TTL_MS = 600000; // 10 minutes
export const FETCH_TIMEOUT_MS = 4000; // 4 seconds

const VALID_SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);
export const VALID_SEASON_MODES = new Set(['auto', 'spring', 'summer', 'autumn', 'winter']);
export const VALID_WEATHER_MODES = new Set(['live', 'sunny', 'cloudy', 'rain', 'snow', 'fog']);

const SNOW_WMO_CODES = new Set([71, 73, 75, 77, 85, 86]);
const RAIN_WMO_CODES = new Set([
  51, 53, 55, 56, 57,
  61, 63, 65, 66, 67,
  80, 81, 82,
  95, 96, 99,
]);
const FOG_WMO_CODES = new Set([45, 48]);
const CLOUDY_WMO_CODES = new Set([2, 3]);

const SEASON_DEFAULT_TEMP_C = Object.freeze({
  spring: 15,
  summer: 22,
  autumn: 12,
  winter: 1,
});

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function finiteOr(v, fallback) {
  return (typeof v === 'number' && Number.isFinite(v)) ? v : fallback;
}

/**
 * Map a calendar month (1..12) to a Northern Hemisphere season.
 */
export function seasonFromMonth(month) {
  const m = Number(month);
  if (!Number.isFinite(m)) return 'summer';
  const mi = Math.floor(m);
  if (mi >= 3 && mi <= 5) return 'spring';
  if (mi >= 6 && mi <= 8) return 'summer';
  if (mi >= 9 && mi <= 11) return 'autumn';
  if (mi === 12 || mi === 1 || mi === 2) return 'winter';
  return 'summer';
}

/**
 * Map WMO weather interpretation code + current measurements to canonical condition.
 * Priority: snow > rain > fog > cloudy > sunny.
 */
export function mapWmoToCondition(wmoCode, extras = {}) {
  const code = Number(wmoCode);
  const ex = (extras && typeof extras === 'object') ? extras : {};
  const snowfallCm = finiteOr(ex.snowfallCm ?? ex.snowfall, 0);
  const rainMm = finiteOr(ex.rainMm ?? ex.rain, 0);
  const cloudCoverPct = finiteOr(ex.cloudCoverPct ?? ex.cloudCover ?? ex.cloud_cover, 0);

  if (SNOW_WMO_CODES.has(code) || snowfallCm > 0.05) {
    return 'snow';
  }
  if (RAIN_WMO_CODES.has(code) || rainMm > 0.05) {
    return 'rain';
  }
  if (FOG_WMO_CODES.has(code)) {
    return 'fog';
  }
  if (CLOUDY_WMO_CODES.has(code) || cloudCoverPct >= 55) {
    return 'cloudy';
  }
  return 'sunny';
}

/**
 * Compute snow cover factor in [0, 1] from season, condition, and air temperature.
 */
export function computeSnowCover(season, condition, temperatureC, { snowDepthM = null, seasonChosen = false } = {}) {
  if (condition === 'snow') return 0.85;
  if (season !== 'winter' && seasonChosen) return 0;
  if (!seasonChosen && condition !== 'rain' && Number.isFinite(snowDepthM)) {
    // Measured depth: a dusting melts in patches, six centimetres cover everything
    return Math.round(clamp(snowDepthM / 0.07, 0, 0.85) * 100) / 100;
  }
  if (season !== 'winter' || condition === 'rain') return 0;
  if (seasonChosen) return 0.85;
  return 0;
}

/**
 * Compute surface wetness factor in [0, 1] from condition and precipitation rate (mm).
 */
export function computeWetness(condition, precipMm = 0) {
  const p = Math.max(0, finiteOr(precipMm, 0));
  if (condition === 'rain') {
    if (p > 0) {
      return Math.round(clamp(0.45 + Math.min(0.55, p * 0.14), 0.45, 1) * 1000) / 1000;
    }
    return 0.65;
  }
  if (condition === 'snow') {
    return 0.25;
  }
  if (condition === 'cloudy' && p > 0.05) {
    return Math.round(clamp(p * 0.15, 0.05, 0.45) * 1000) / 1000;
  }
  return 0;
}

function computePrecipIntensity(condition, precipMm, snowfallCm) {
  if (condition === 'rain') {
    const p = Math.max(0, finiteOr(precipMm, 0));
    return p > 0 ? Math.round(clamp(0.35 + p * 0.16, 0.35, 1) * 1000) / 1000 : 0.72;
  }
  if (condition === 'snow') {
    const s = Math.max(0, finiteOr(snowfallCm, 0));
    return s > 0 ? Math.round(clamp(0.40 + s * 0.25, 0.40, 1) * 1000) / 1000 : 0.78;
  }
  return 0;
}

function getZurichMonth(tsMs) {
  try {
    const d = new Date(tsMs);
    if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Zurich',
        month: 'numeric',
      }).formatToParts(d);
      for (let i = 0; i < parts.length; i++) {
        if (parts[i].type === 'month') {
          const m = Number(parts[i].value);
          if (Number.isFinite(m) && m >= 1 && m <= 12) return m;
        }
      }
    }
    return d.getUTCMonth() + 1;
  } catch (_err) {
    return 6;
  }
}

function normalizeSeasonOverride(val) {
  if (val == null || val === '') return 'auto';
  const s = String(val).trim().toLowerCase();
  return VALID_SEASON_MODES.has(s) ? s : 'auto';
}

function normalizeWeatherOverride(val) {
  if (val == null || val === '') return 'live';
  const w = String(val).trim().toLowerCase();
  return VALID_WEATHER_MODES.has(w) ? w : 'live';
}

function parseOptionalNumber(v, fallback) {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function readStorageCache(storageKey, now) {
  try {
    if (typeof globalThis === 'undefined' || !globalThis.localStorage) return null;
    const raw = globalThis.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.fetchedAtMs !== 'number' || !Number.isFinite(parsed.fetchedAtMs)) return null;
    if (parsed.fetchedAtMs > now + 60000) return null;
    if (now - parsed.fetchedAtMs >= CACHE_TTL_MS) return null;
    if (!VALID_WEATHER_MODES.has(parsed.condition) || parsed.condition === 'live') return null;

    if (
      typeof parsed.temperatureC !== 'number' || !Number.isFinite(parsed.temperatureC)
      || typeof parsed.cloudCoverPct !== 'number' || !Number.isFinite(parsed.cloudCoverPct)
      || typeof parsed.windSpeedKmh !== 'number' || !Number.isFinite(parsed.windSpeedKmh)
      || typeof parsed.precipMm !== 'number' || !Number.isFinite(parsed.precipMm)
      || typeof parsed.snowfallCm !== 'number' || !Number.isFinite(parsed.snowfallCm)
      || typeof parsed.wmoCode !== 'number' || !Number.isFinite(parsed.wmoCode)
    ) {
      return null;
    }

    const defaultVisM = parsed.condition === 'fog' ? 350 : 10000;
    return {
      condition: parsed.condition,
      temperatureC: parsed.temperatureC,
      cloudCoverPct: clamp(parsed.cloudCoverPct, 0, 100),
      windSpeedKmh: Math.max(0, parsed.windSpeedKmh),
      precipMm: Math.max(0, parsed.precipMm),
      snowfallCm: Math.max(0, parsed.snowfallCm),
      snowDepthM: parseOptionalNumber(parsed.snowDepthM, null),
      wmoCode: parsed.wmoCode,
      visibilityM: finiteOr(parsed.visibilityM, defaultVisM),
      fetchedAtMs: parsed.fetchedAtMs,
    };
  } catch (_err) {
    return null;
  }
}

function writeStorageCache(storageKey, record) {
  try {
    if (typeof globalThis === 'undefined' || !globalThis.localStorage) return;
    globalThis.localStorage.setItem(storageKey, JSON.stringify(record));
  } catch (_err) {
    // Ignore storage quota / private-browsing / Node environments silently.
  }
}

function parseOpenMeteoResponse(payload, fetchedAtMs) {
  const cur = payload && typeof payload === 'object' ? payload.current : null;
  if (!cur || typeof cur !== 'object') return null;

  const wmoCode = parseOptionalNumber(cur.weather_code, 0);
  const temperatureC = parseOptionalNumber(cur.temperature_2m, 16);
  const cloudCoverPct = clamp(parseOptionalNumber(cur.cloud_cover, 20), 0, 100);
  const windSpeedKmh = Math.max(0, parseOptionalNumber(cur.wind_speed_10m, 10));
  const precipMm = Math.max(0, parseOptionalNumber(cur.precipitation, 0));
  const rainMm = Math.max(0, parseOptionalNumber(cur.rain, 0));
  const snowfallCm = Math.max(0, parseOptionalNumber(cur.snowfall, 0));

  const snowDepthM = parseOptionalNumber(cur.snow_depth, null);

  const condition = mapWmoToCondition(wmoCode, {
    snowfallCm,
    rainMm,
    cloudCoverPct,
  });

  const visibilityM = parseOptionalNumber(cur.visibility, condition === 'fog' ? 350 : 10000);

  return {
    condition,
    temperatureC,
    cloudCoverPct,
    windSpeedKmh,
    precipMm: Math.max(precipMm, rainMm),
    snowfallCm,
    snowDepthM,
    wmoCode,
    visibilityM,
    fetchedAtMs,
  };
}

function synthesizeOverrideMetrics(condition, season) {
  const baseTemp = SEASON_DEFAULT_TEMP_C[season] ?? 18;
  if (condition === 'snow') {
    return {
      temperatureC: -1.5,
      cloudCoverPct: 92,
      windSpeedKmh: 18,
      precipMm: 1.8,
      snowfallCm: 1.6,
      wmoCode: 73,
      visibilityM: 1800,
    };
  }
  if (condition === 'rain') {
    return {
      temperatureC: Math.max(2, baseTemp - 4),
      cloudCoverPct: 94,
      windSpeedKmh: 22,
      precipMm: 3.4,
      snowfallCm: 0,
      wmoCode: 63,
      visibilityM: 3500,
    };
  }
  if (condition === 'fog') {
    return {
      temperatureC: Math.max(0, baseTemp - 3),
      cloudCoverPct: 92,
      windSpeedKmh: 6,
      precipMm: 0,
      snowfallCm: 0,
      wmoCode: 45,
      visibilityM: 350,
    };
  }
  if (condition === 'cloudy') {
    return {
      temperatureC: baseTemp - 2,
      cloudCoverPct: 82,
      windSpeedKmh: 16,
      precipMm: 0,
      snowfallCm: 0,
      wmoCode: 3,
      visibilityM: 8000,
    };
  }
  // sunny
  return {
    temperatureC: baseTemp + 2,
    cloudCoverPct: 12,
    windSpeedKmh: 9,
    precipMm: 0,
    snowfallCm: 0,
    wmoCode: 0,
    visibilityM: 10000,
  };
}

/**
 * Create the Kilchberg ZH weather service.
 */
export function createWeatherService(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const deterministic = !!opts.deterministic;
  const storageKey = typeof opts.storageKey === 'string' && opts.storageKey.length > 0
    ? opts.storageKey
    : 'kilchberg_weather_v1';
  const fetchImpl = typeof opts.fetchImpl === 'function'
    ? opts.fetchImpl
    : (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function'
      ? globalThis.fetch.bind(globalThis)
      : null);
  const nowMs = typeof opts.nowMs === 'function' ? opts.nowMs : () => Date.now();

  let seasonMode = normalizeSeasonOverride(opts.initialSeasonOverride);
  let weatherMode = normalizeWeatherOverride(opts.initialWeatherOverride);
  let liveRecord = null;
  let activeController = null;
  let activeTimeoutId = null;
  let inFlightPromise = null;
  let disposed = false;

  if (!deterministic) {
    liveRecord = readStorageCache(storageKey, nowMs());
  }

  function clearActiveFetch() {
    if (activeTimeoutId !== null) {
      clearTimeout(activeTimeoutId);
      activeTimeoutId = null;
    }
    if (activeController) {
      try {
        activeController.abort();
      } catch (_err) {
        // Ignore abort errors.
      }
      activeController = null;
    }
  }

  function isCacheFresh(now) {
    return !!(
      liveRecord
      && Number.isFinite(liveRecord.fetchedAtMs)
      && liveRecord.fetchedAtMs <= now + 60000
      && (now - liveRecord.fetchedAtMs) < CACHE_TTL_MS
    );
  }

  async function refreshLive(refreshOpts = {}) {
    if (deterministic || disposed) {
      return getSnapshot(null);
    }
    const force = !!(refreshOpts && refreshOpts.force);
    const now = nowMs();
    if (!force && isCacheFresh(now)) {
      return getSnapshot(null);
    }
    if (!force) {
      const stored = readStorageCache(storageKey, now);
      if (stored) {
        liveRecord = stored;
        return getSnapshot(null);
      }
    }
    if (inFlightPromise && !force) {
      return inFlightPromise;
    }
    if (!fetchImpl) {
      return getSnapshot(null);
    }

    clearActiveFetch();

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    activeController = controller;

    const run = (async () => {
      let timeoutId = null;
      try {
        const timeoutPromise = new Promise((_, reject) => {
          timeoutId = setTimeout(() => {
            if (controller) {
              try {
                controller.abort();
              } catch (_err) {
                // Ignore abort errors.
              }
            }
            reject(new Error('timeout'));
          }, FETCH_TIMEOUT_MS);
          activeTimeoutId = timeoutId;
        });

        const fetchAndParsePromise = Promise.resolve().then(() => {
          if (controller && controller.signal && controller.signal.aborted) return null;
          return controller
            ? fetchImpl(OPEN_METEO_KILCHBERG_URL, { signal: controller.signal })
            : fetchImpl(OPEN_METEO_KILCHBERG_URL);
        }).then((res) => {
          if (disposed || !res || !res.ok) return null;
          return res.json();
        });

        const data = await Promise.race([fetchAndParsePromise, timeoutPromise]);

        if (disposed || !data) return getSnapshot(null);
        if (inFlightPromise && inFlightPromise !== run) return getSnapshot(null);

        const parsed = parseOpenMeteoResponse(data, nowMs());
        if (parsed) {
          liveRecord = parsed;
          writeStorageCache(storageKey, parsed);
        }
      } catch (_err) {
        // Silent fallback: zero console.error, zero unhandled rejections.
      } finally {
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
          if (activeTimeoutId === timeoutId) activeTimeoutId = null;
        }
        if (activeController === controller) {
          activeController = null;
        }
        if (inFlightPromise === run) {
          inFlightPromise = null;
        }
      }
      return getSnapshot(null);
    })();

    inFlightPromise = run;
    return run;
  }

  function setWeatherOverride(mode) {
    weatherMode = normalizeWeatherOverride(mode);
    return weatherMode;
  }

  function setSeasonOverride(mode) {
    seasonMode = normalizeSeasonOverride(mode);
    return seasonMode;
  }

  function resolveSeason(clockSnap) {
    if (seasonMode !== 'auto') return seasonMode;
    if (clockSnap && typeof clockSnap === 'object') {
      if (VALID_SEASONS.has(clockSnap.season)) return clockSnap.season;
      if (VALID_SEASONS.has(clockSnap.autoSeason)) return clockSnap.autoSeason;
      if (Number.isFinite(clockSnap.month)) return seasonFromMonth(clockSnap.month);
    }
    if (deterministic) return 'summer';
    return seasonFromMonth(getZurichMonth(nowMs()));
  }

  let _cachedSnapKey = '';
  let _cachedSnapRecord = null;
  let _cachedSnap = null;

  function getSnapshot(clockSnap = null) {
    const season = resolveSeason(clockSnap);
    const snapKey = `${season}|${seasonMode}|${weatherMode}`;
    if (_cachedSnap && _cachedSnapKey === snapKey && _cachedSnapRecord === liveRecord) {
      return _cachedSnap;
    }

    const hasSeasonOverride = seasonMode !== 'auto';
    const hasWeatherOverride = weatherMode !== 'live';

    let condition = 'sunny';
    let temperatureC = 22;
    let cloudCoverPct = 20;
    let windSpeedKmh = 10;
    let precipMm = 0;
    let snowfallCm = 0;
    let wmoCode = 0;
    let visibilityM = 10000;
    let fetchedAtMs = 0;
    let source = 'fallback';

    if (hasWeatherOverride) {
      condition = weatherMode;
      const synth = synthesizeOverrideMetrics(condition, season);
      temperatureC = synth.temperatureC;
      cloudCoverPct = synth.cloudCoverPct;
      windSpeedKmh = synth.windSpeedKmh;
      precipMm = synth.precipMm;
      snowfallCm = synth.snowfallCm;
      wmoCode = synth.wmoCode;
      visibilityM = synth.visibilityM;
      fetchedAtMs = liveRecord ? liveRecord.fetchedAtMs : 0;
      source = 'override';
    } else if (deterministic) {
      condition = 'sunny';
      temperatureC = hasSeasonOverride ? (SEASON_DEFAULT_TEMP_C[season] ?? 22) : 22;
      cloudCoverPct = 20;
      windSpeedKmh = 10;
      precipMm = 0;
      snowfallCm = 0;
      wmoCode = 0;
      visibilityM = 10000;
      fetchedAtMs = 0;
      source = hasSeasonOverride ? 'override' : 'deterministic';
    } else if (liveRecord) {
      condition = liveRecord.condition;
      temperatureC = liveRecord.temperatureC;
      cloudCoverPct = liveRecord.cloudCoverPct;
      windSpeedKmh = liveRecord.windSpeedKmh;
      precipMm = liveRecord.precipMm;
      snowfallCm = liveRecord.snowfallCm;
      wmoCode = liveRecord.wmoCode;
      visibilityM = finiteOr(liveRecord.visibilityM, condition === 'fog' ? 350 : 10000);
      fetchedAtMs = liveRecord.fetchedAtMs;
      source = hasSeasonOverride ? 'override' : 'live';
    } else {
      condition = 'sunny';
      temperatureC = SEASON_DEFAULT_TEMP_C[season] ?? 18;
      cloudCoverPct = 20;
      windSpeedKmh = 10;
      precipMm = 0;
      snowfallCm = 0;
      wmoCode = 0;
      visibilityM = 10000;
      fetchedAtMs = 0;
      source = hasSeasonOverride ? 'override' : 'fallback';
    }

    const snowCover = computeSnowCover(season, condition, temperatureC, {
      snowDepthM: liveRecord && !hasWeatherOverride ? liveRecord.snowDepthM : null,
      seasonChosen: hasSeasonOverride,
    });
    const wetness = computeWetness(condition, precipMm);
    const precipIntensity = computePrecipIntensity(condition, precipMm, snowfallCm);

    _cachedSnapKey = snapKey;
    _cachedSnapRecord = liveRecord;
    _cachedSnap = {
      condition,
      season,
      seasonMode,
      weatherMode,
      temperatureC,
      cloudCoverPct,
      windSpeedKmh,
      precipMm,
      precipitationMm: precipMm,
      snowfallCm,
      snowCover,
      wetness,
      precipIntensity,
      wmoCode,
      visibilityM,
      fetchedAtMs,
      source,
    };
    return _cachedSnap;
  }

  function dispose() {
    disposed = true;
    clearActiveFetch();
    inFlightPromise = null;
  }

  return {
    setWeatherOverride,
    setWeather: setWeatherOverride,
    setSeasonOverride,
    setSeason: setSeasonOverride,
    refreshLive,
    getSnapshot,
    dispose,
  };
}
