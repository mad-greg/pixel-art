/**
 * 24h Time-Lapse Controller & Pixel Postcard Snapshot (v15.x).
 *
 * Pure client-side ES module:
 *  - createTimelapseController: smoothly sweeps KilchbergClock across a full
 *    24-hour (1,440-minute) cycle in ~30s real time via manual minutes while
 *    keeping speedMultiplier = 1 (isPaused = false) and presetOverride = 'auto'.
 *  - formatPostcardFilename / renderPixelPostcard / downloadPixelPostcard:
 *    composes a crisp, vintage pixel-art PNG postcard with Swiss cross badge,
 *    pixel weather glyph, simulated date/time, season/weather, and active
 *    citizen count — zero backend, zero external fetches, zero non-deterministic PRNG.
 */

import {
  DEFAULT_TIMELAPSE_DURATION_SEC,
  buildDirectedStoryboard,
  sampleStoryboard,
} from './timelapse_director.js?v=16.10';

const MINUTES_PER_DAY = 1440;
const MAX_DT_SEC = 0.25;
const DEFAULT_DURATION_SEC = DEFAULT_TIMELAPSE_DURATION_SEC;
const DEFAULT_TITLE = 'KILCHBERG ZH';
const POSTCARD_FONT_FAMILY = "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace";

const WEEKDAY_NAMES = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
const MONTH_NAMES = Object.freeze([
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]);

const SEASON_LABELS = Object.freeze({
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
});

const CONDITION_LABELS = Object.freeze({
  sunny: 'Sunny',
  cloudy: 'Cloudy',
  rain: 'Rain',
  snow: 'Snow',
  fog: 'Fog',
});

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function normalizeMinutes(minutes) {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return 0;
  const wrapped = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return wrapped >= MINUTES_PER_DAY ? 0 : wrapped;
}

function pad2(n) {
  const v = Math.max(0, Math.trunc(Number.isFinite(n) ? n : 0));
  return v < 10 ? `0${v}` : `${v}`;
}

function pad4(n) {
  const v = Math.max(0, Math.trunc(Number.isFinite(n) ? n : 0));
  return String(v).padStart(4, '0');
}

function formatIntWithCommas(n) {
  const safe = Math.max(0, Math.round(n));
  return String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function readClockSnapshot(clock, getNowMs, getClockSnapshot, getAnimTimeSec) {
  let snap = null;
  try {
    if (typeof getClockSnapshot === 'function') {
      snap = getClockSnapshot();
    }
    if (!snap && clock && typeof clock.getSnapshot === 'function') {
      snap = clock.getSnapshot();
    }
    if (!snap && clock && typeof clock.sample === 'function') {
      const nowMs = typeof getNowMs === 'function' ? getNowMs() : Date.now();
      const rawAnimT = typeof getAnimTimeSec === 'function' ? getAnimTimeSec() : 0;
      const tSec = (typeof rawAnimT === 'number' && Number.isFinite(rawAnimT)) ? rawAnimT : 0;
      snap = clock.sample(nowMs, tSec);
    }
  } catch (_) {
    snap = null;
  }
  return (snap && typeof snap === 'object') ? snap : null;
}

function extractMinutesFromSnap(snap) {
  if (!snap) return 0;
  if (typeof snap.zurichSecOfDay === 'number' && Number.isFinite(snap.zurichSecOfDay)) {
    return normalizeMinutes(snap.zurichSecOfDay / 60);
  }
  if (typeof snap.hours === 'number' && Number.isFinite(snap.hours)) {
    const mins = (typeof snap.minutes === 'number' && Number.isFinite(snap.minutes)) ? snap.minutes : 0;
    const secs = (typeof snap.seconds === 'number' && Number.isFinite(snap.seconds)) ? snap.seconds : 0;
    return normalizeMinutes(snap.hours * 60 + mins + secs / 60);
  }
  return 0;
}

function computeDayOfYearFromSnap(snap) {
  if (!snap) return 172;
  const m = (typeof snap.month === 'number' && Number.isFinite(snap.month)) ? clamp(Math.trunc(snap.month), 1, 12) : 6;
  const d = (typeof snap.dayOfMonth === 'number' && Number.isFinite(snap.dayOfMonth)) ? clamp(Math.trunc(snap.dayOfMonth), 1, 31) : 21;
  const cum = [0, 0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  return (cum[m] || 0) + d;
}

/**
 * Create a deterministic, directed 24-hour time-lapse controller driving KilchbergClock.
 */
export function createTimelapseController(options = {}) {
  const safeOpts = (options && typeof options === 'object') ? options : {};
  const clock = (safeOpts.clock && typeof safeOpts.clock === 'object') ? safeOpts.clock : null;
  const rawDuration = Number(safeOpts.durationSec);
  let durationSec = (
    safeOpts.durationSec !== undefined
    && safeOpts.durationSec !== null
    && safeOpts.durationSec !== ''
    && Number.isFinite(rawDuration)
    && rawDuration > 0
  ) ? rawDuration : DEFAULT_DURATION_SEC;

  let loop = typeof safeOpts.loop === 'boolean' ? safeOpts.loop : false;
  const returnToPresentOnStop = typeof safeOpts.returnToPresentOnStop === 'boolean'
    ? safeOpts.returnToPresentOnStop
    : false;
  const onStateChange = typeof safeOpts.onStateChange === 'function' ? safeOpts.onStateChange : null;
  const onCameraPose = typeof safeOpts.onCameraPose === 'function' ? safeOpts.onCameraPose : null;
  const onTwilightState = typeof safeOpts.onTwilightState === 'function' ? safeOpts.onTwilightState : null;
  const onComplete = typeof safeOpts.onComplete === 'function' ? safeOpts.onComplete : null;
  const prepareAssets = typeof safeOpts.prepareAssets === 'function' ? safeOpts.prepareAssets : null;
  const getCameraPose = typeof safeOpts.getCameraPose === 'function' ? safeOpts.getCameraPose : null;
  const getNowMs = typeof safeOpts.getNowMs === 'function' ? safeOpts.getNowMs : () => Date.now();
  const getClockSnapshot = typeof safeOpts.getClockSnapshot === 'function' ? safeOpts.getClockSnapshot : null;
  const getAnimTimeSec = typeof safeOpts.getAnimTimeSec === 'function' ? safeOpts.getAnimTimeSec : null;

  let phase = 'idle'; // 'idle' | 'computing' | 'playing' | 'paused'
  let running = false;
  let paused = false;
  let destroyed = false;
  let elapsedSec = 0;
  let startMinutes = 0;
  let currentMinutes = 0;
  let virtualMinutesElapsed = 0;
  let lastSimOffsetMin = 0;
  let computeProgress = 0;
  let prepStage = '';
  let currentTimeScale = 0;
  let motionRate = 1;
  let currentBeat = null;
  let twilight = { primaryMode: 'day', secondaryMode: 'day', blendAlpha: 0 };
  let storyboard = null;
  let prepAbortCtrl = null;
  let prepGen = 0;

  function getState() {
    const progress = (running && durationSec > 0)
      ? clamp(elapsedSec / durationSec, 0, 1)
      : 0;
    return {
      // Legacy contract fields (100% preserved)
      running,
      paused: running && paused,
      progress,
      elapsedSec,
      durationSec,
      loop,
      startMinutes,
      currentMinutes,
      // Additive v18 directed timelapse contract fields
      phase,
      computeProgress,
      prepProgress: Math.round(computeProgress * 100),
      prepStage,
      virtualMinutesElapsed,
      currentTimeScale,
      motionRate,
      currentBeat: currentBeat ? { ...currentBeat } : null,
      script: storyboard ? storyboard.scriptSummary : null,
      twilight: { ...twilight },
    };
  }

  function emitStateChange() {
    const state = getState();
    if (onStateChange) {
      try {
        onStateChange(state);
      } catch (_) {
        // Isolate throwing state listeners so tick/RAF loops never crash
      }
    }
    return state;
  }

  function applySample(sample, dtSec) {
    if (!sample) return;
    currentTimeScale = Number(sample.clockRate.toFixed(4));
    motionRate = Number(sample.motionRate.toFixed(2));
    virtualMinutesElapsed = Number(sample.simOffsetMin.toFixed(3));
    currentMinutes = normalizeMinutes(startMinutes + sample.simOffsetMin);
    currentBeat = {
      index: sample.beatIndex,
      id: sample.beatId,
      label: sample.beatLabel,
      mode: sample.primaryMode,
      kind: sample.beatKind,
    };
    twilight = {
      primaryMode: sample.primaryMode,
      secondaryMode: sample.secondaryMode,
      blendAlpha: sample.blendAlpha,
    };
    if (onCameraPose) {
      try {
        onCameraPose(sample, dtSec);
      } catch (_) {}
    }
    if (onTwilightState) {
      try {
        onTwilightState(twilight, sample);
      } catch (_) {}
    }
  }

  function beginPlayback() {
    if (destroyed || !clock || !storyboard) return getState();
    phase = 'playing';
    running = true;
    paused = false;
    elapsedSec = 0;
    lastSimOffsetMin = 0;
    virtualMinutesElapsed = 0;
    currentMinutes = startMinutes;

    const firstSample = sampleStoryboard(storyboard, 0);
    if (typeof clock.setManualMinutes === 'function') {
      clock.setManualMinutes(startMinutes);
    }
    if (typeof clock.setSpeedMultiplier === 'function') {
      clock.setSpeedMultiplier(1);
    }
    if (typeof clock.setPresetOverride === 'function') {
      clock.setPresetOverride('auto');
    }
    if (typeof clock.setTimelapseMeta === 'function') {
      clock.setTimelapseMeta(true, firstSample ? firstSample.motionRate : 2);
    }

    applySample(firstSample, 0);
    return emitStateChange();
  }

  function cancelPrep() {
    if (phase !== 'computing') {
      return getState();
    }
    prepGen++;
    if (prepAbortCtrl) {
      try { prepAbortCtrl.abort(); } catch (_) {}
      prepAbortCtrl = null;
    }
    phase = 'idle';
    running = false;
    paused = false;
    computeProgress = 0;
    prepStage = '';
    currentTimeScale = 0;
    motionRate = 1;
    currentBeat = null;
    twilight = { primaryMode: 'day', secondaryMode: 'day', blendAlpha: 0 };
    if (clock && typeof clock.setTimelapseMeta === 'function') {
      clock.setTimelapseMeta(false, 1);
    }
    return emitStateChange();
  }

  function start(startOpts = {}) {
    if (destroyed || running || phase === 'computing' || !clock) {
      return getState();
    }
    const optsObj = (startOpts && typeof startOpts === 'object') ? startOpts : {};
    if (typeof optsObj.durationSec === 'number' && Number.isFinite(optsObj.durationSec) && optsObj.durationSec >= 1.5) {
      durationSec = optsObj.durationSec;
    }
    if (typeof optsObj.loop === 'boolean') {
      loop = optsObj.loop;
    }

    const snap = readClockSnapshot(clock, getNowMs, getClockSnapshot, getAnimTimeSec);
    const hasExplicitStart = typeof optsObj.startMinutes === 'number' && Number.isFinite(optsObj.startMinutes);
    startMinutes = hasExplicitStart
      ? normalizeMinutes(optsObj.startMinutes)
      : extractMinutesFromSnap(snap);
    currentMinutes = startMinutes;

    const camPose = getCameraPose ? getCameraPose() : null;
    const dayOfYear = computeDayOfYearFromSnap(snap);
    const tzOffsetH = (snap && snap.tzLabel === 'CET') ? 1 : 2;

    storyboard = buildDirectedStoryboard({
      startMinutes,
      dayOfYear,
      tzOffsetH,
      durationSec,
      startU: camPose?.u,
      startV: camPose?.v,
      startZoom: camPose?.zoom,
      fitZoom: camPose?.fitZoom,
      maxZoom: camPose?.maxZoom,
    });

    if (prepareAssets && !optsObj.skipPrep) {
      const myGen = ++prepGen;
      prepAbortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      phase = 'computing';
      running = false;
      paused = false;
      computeProgress = 0.05;
      prepStage = 'Directing 24h storyboard & camera beats…';
      emitStateChange();

      const onPrepProgress = (frac, stageLabel) => {
        if (destroyed || myGen !== prepGen || phase !== 'computing') return;
        const clamped = clamp(Number.isFinite(frac) ? frac : computeProgress, computeProgress, 1);
        computeProgress = clamped;
        if (typeof stageLabel === 'string' && stageLabel.length > 0) {
          prepStage = stageLabel;
        }
        emitStateChange();
      };

      Promise.resolve()
        .then(() => prepareAssets(storyboard, onPrepProgress, prepAbortCtrl ? prepAbortCtrl.signal : null))
        .then((res) => {
          if (destroyed || myGen !== prepGen || phase !== 'computing') return;
          if (res && res.aborted) {
            cancelPrep();
            return;
          }
          computeProgress = 1;
          prepStage = 'Ready — Rolling camera!';
          emitStateChange();
          prepAbortCtrl = null;
          beginPlayback();
        })
        .catch(() => {
          if (destroyed || myGen !== prepGen || phase !== 'computing') return;
          // Graceful fallback: if non-abort error occurred during prep, still launch playback cleanly
          if (prepAbortCtrl && prepAbortCtrl.signal && prepAbortCtrl.signal.aborted) {
            cancelPrep();
            return;
          }
          computeProgress = 1;
          prepStage = 'Ready — Rolling camera!';
          prepAbortCtrl = null;
          beginPlayback();
        });

      return getState();
    }

    computeProgress = 1;
    prepStage = 'Ready';
    return beginPlayback();
  }

  function stop(stopOpts = {}) {
    if (destroyed) {
      return getState();
    }
    if (phase === 'computing') {
      return cancelPrep();
    }
    if (!running && phase === 'idle') {
      return getState();
    }
    phase = 'idle';
    running = false;
    paused = false;
    elapsedSec = 0;
    currentTimeScale = 0;
    motionRate = 1;
    currentBeat = null;
    twilight = { primaryMode: 'day', secondaryMode: 'day', blendAlpha: 0 };

    if (clock && typeof clock.setTimelapseMeta === 'function') {
      clock.setTimelapseMeta(false, 1);
    }

    const optsObj = (stopOpts && typeof stopOpts === 'object') ? stopOpts : {};
    const shouldReturn = typeof optsObj.returnToPresent === 'boolean'
      ? optsObj.returnToPresent
      : returnToPresentOnStop;

    if (shouldReturn && clock && typeof clock.returnToPresent === 'function') {
      clock.returnToPresent();
    } else if (clock) {
      if (typeof clock.setSpeedMultiplier === 'function') {
        clock.setSpeedMultiplier(1);
      }
      if (typeof clock.setPresetOverride === 'function') {
        clock.setPresetOverride('auto');
      }
    }

    return emitStateChange();
  }

  function pause() {
    if (destroyed || !running || paused) {
      return getState();
    }
    paused = true;
    phase = 'paused';
    if (clock && typeof clock.setSpeedMultiplier === 'function') {
      clock.setSpeedMultiplier(0);
    }
    if (clock && typeof clock.setTimelapseMeta === 'function') {
      clock.setTimelapseMeta(true, 0);
    }
    return emitStateChange();
  }

  function resume() {
    if (destroyed || !running || !paused) {
      return getState();
    }
    paused = false;
    phase = 'playing';
    if (clock && typeof clock.setSpeedMultiplier === 'function') {
      clock.setSpeedMultiplier(1);
    }
    if (clock && typeof clock.setTimelapseMeta === 'function') {
      clock.setTimelapseMeta(true, motionRate || 2);
    }
    return emitStateChange();
  }

  function toStoryboardSec(elSec) {
    if (!storyboard) return 0;
    const scale = storyboard.durationSec / Math.max(1e-6, durationSec);
    return elSec * scale;
  }

  function seek(progress01) {
    if (destroyed || !running || !storyboard || !clock) {
      return getState();
    }
    const p = clamp(Number.isFinite(progress01) ? progress01 : 0, 0, 0.999);
    elapsedSec = p * durationSec;
    const sample = sampleStoryboard(storyboard, toStoryboardSec(elapsedSec));
    if (!sample) return getState();
    const deltaMin = sample.simOffsetMin - lastSimOffsetMin;
    lastSimOffsetMin = sample.simOffsetMin;
    if (typeof clock.advanceTimelapseMinutes === 'function') {
      clock.advanceTimelapseMinutes(deltaMin, { active: true, motionRate: paused ? 0 : sample.motionRate });
    } else if (typeof clock.setManualMinutes === 'function') {
      clock.setManualMinutes(normalizeMinutes(startMinutes + sample.simOffsetMin));
    }
    applySample(sample, 0);
    return emitStateChange();
  }

  function skipChapter() {
    if (destroyed || !running || !storyboard || !storyboard.beats.length) {
      return getState();
    }
    const curIdx = currentBeat ? currentBeat.index : 0;
    const nextIdx = curIdx + 1;
    if (nextIdx >= storyboard.beats.length) {
      return seek(0.96);
    }
    const nextStartSec = storyboard.beats[nextIdx].startSec;
    return seek(clamp(nextStartSec / Math.max(0.001, storyboard.durationSec), 0, 0.995));
  }

  function toggle(startOpts) {
    if (destroyed) {
      return getState();
    }
    if (phase === 'computing') {
      return cancelPrep();
    }
    return running ? stop() : start(startOpts);
  }

  function isRunning() {
    return running;
  }

  function isPaused() {
    return running && paused;
  }

  function getPhase() {
    return phase;
  }

  function setLoop(nextLoop) {
    if (destroyed) {
      return getState();
    }
    const normalized = Boolean(nextLoop);
    if (normalized === loop) {
      return getState();
    }
    loop = normalized;
    return emitStateChange();
  }

  function setDuration(nextDurationSec) {
    if (destroyed) {
      return getState();
    }
    const raw = Number(nextDurationSec);
    if (
      nextDurationSec === undefined
      || nextDurationSec === null
      || nextDurationSec === ''
      || !Number.isFinite(raw)
      || raw <= 0
    ) {
      return getState();
    }
    if (raw === durationSec) {
      return getState();
    }
    const progress = (running && durationSec > 0)
      ? clamp(elapsedSec / durationSec, 0, 1)
      : 0;
    durationSec = raw;
    if (running) {
      elapsedSec = progress * durationSec;
    }
    return emitStateChange();
  }

  function tick(dtSec) {
    if (destroyed || !running || paused || !clock || !storyboard) {
      return getState();
    }
    if (typeof dtSec !== 'number' || !Number.isFinite(dtSec) || dtSec <= 0) {
      return getState();
    }
    const dt = Math.min(MAX_DT_SEC, dtSec);
    elapsedSec += dt;

    if (elapsedSec >= durationSec - 1e-9) {
      if (loop) {
        const rem = MINUTES_PER_DAY - lastSimOffsetMin;
        elapsedSec = elapsedSec % durationSec;
        if (!Number.isFinite(elapsedSec) || elapsedSec < 0) elapsedSec = 0;
        const wrappedSample = sampleStoryboard(storyboard, toStoryboardSec(elapsedSec));
        const totalDelta = rem + (wrappedSample ? wrappedSample.simOffsetMin : 0);
        lastSimOffsetMin = wrappedSample ? wrappedSample.simOffsetMin : 0;
        if (typeof clock.advanceTimelapseMinutes === 'function') {
          clock.advanceTimelapseMinutes(totalDelta, {
            active: true,
            motionRate: wrappedSample ? wrappedSample.motionRate : 2,
          });
        }
        applySample(wrappedSample, dt);
        return getState();
      }

      // Natural completion at exact +24h (1440.0 min): leave world continuing at 1x!
      const rem = MINUTES_PER_DAY - lastSimOffsetMin;
      const finalSample = sampleStoryboard(storyboard, storyboard.durationSec);
      lastSimOffsetMin = MINUTES_PER_DAY;
      virtualMinutesElapsed = MINUTES_PER_DAY;
      if (typeof clock.advanceTimelapseMinutes === 'function') {
        clock.advanceTimelapseMinutes(rem, { active: false, motionRate: 1 });
      } else if (typeof clock.setManualMinutes === 'function') {
        clock.setManualMinutes(startMinutes + MINUTES_PER_DAY);
      }
      applySample(finalSample, dt);

      phase = 'idle';
      running = false;
      paused = false;
      elapsedSec = 0;
      currentTimeScale = 0;
      motionRate = 1;
      currentBeat = null;
      if (typeof clock.setTimelapseMeta === 'function') {
        clock.setTimelapseMeta(false, 1);
      }
      if (typeof clock.setSpeedMultiplier === 'function') {
        clock.setSpeedMultiplier(1);
      }
      if (typeof clock.setPresetOverride === 'function') {
        clock.setPresetOverride('auto');
      }

      const finalState = emitStateChange();
      if (onComplete) {
        try {
          onComplete(finalState);
        } catch (_) {}
      }
      return finalState;
    }

    const sample = sampleStoryboard(storyboard, toStoryboardSec(elapsedSec));
    if (!sample) return getState();
    const deltaMin = sample.simOffsetMin - lastSimOffsetMin;
    lastSimOffsetMin = sample.simOffsetMin;
    if (typeof clock.advanceTimelapseMinutes === 'function') {
      clock.advanceTimelapseMinutes(deltaMin, { active: true, motionRate: sample.motionRate });
    } else if (typeof clock.setManualMinutes === 'function') {
      clock.setManualMinutes(normalizeMinutes(startMinutes + sample.simOffsetMin));
    }
    applySample(sample, dt);
    return getState();
  }

  function destroy(destroyOpts) {
    if (destroyed) {
      return getState();
    }
    let state;
    if (phase === 'computing') {
      state = cancelPrep();
    } else if (running) {
      const optsObj = (destroyOpts && typeof destroyOpts === 'object')
        ? destroyOpts
        : { returnToPresent: false };
      state = stop(optsObj);
    } else {
      paused = false;
      elapsedSec = 0;
      state = getState();
    }
    destroyed = true;
    return state;
  }

  return {
    start,
    stop,
    cancelPrep,
    pause,
    resume,
    seek,
    skipChapter,
    toggle,
    isRunning,
    isPaused,
    getPhase,
    setLoop,
    setDuration,
    tick,
    getState,
    destroy,
    dispose: destroy,
  };
}

/**
 * Format deterministic PNG filename: 'kilchberg-postcard-YYYYMMDD-HHMM.png'.
 *
 * @param {object|null|undefined} clockSnap
 * @param {Date} [nowDate=new Date()]
 * @returns {string}
 */
export function formatPostcardFilename(clockSnap, nowDate = new Date()) {
  const refDate = (nowDate instanceof Date && Number.isFinite(nowDate.getTime()))
    ? nowDate
    : new Date();
  const snap = (clockSnap && typeof clockSnap === 'object') ? clockSnap : null;

  const year = (snap && typeof snap.year === 'number' && Number.isFinite(snap.year))
    ? Math.trunc(snap.year)
    : refDate.getFullYear();
  const month = (snap && typeof snap.month === 'number' && Number.isFinite(snap.month))
    ? clamp(Math.trunc(snap.month), 1, 12)
    : (refDate.getMonth() + 1);
  const day = (snap && typeof snap.dayOfMonth === 'number' && Number.isFinite(snap.dayOfMonth))
    ? clamp(Math.trunc(snap.dayOfMonth), 1, 31)
    : refDate.getDate();
  const hours = (snap && typeof snap.hours === 'number' && Number.isFinite(snap.hours))
    ? (((Math.trunc(snap.hours) % 24) + 24) % 24)
    : refDate.getHours();
  const minutes = (snap && typeof snap.minutes === 'number' && Number.isFinite(snap.minutes))
    ? (((Math.trunc(snap.minutes) % 60) + 60) % 60)
    : refDate.getMinutes();

  return `kilchberg-postcard-${pad4(year)}${pad2(month)}${pad2(day)}-${pad2(hours)}${pad2(minutes)}.png`;
}

function formatStampDateTime(clockSnap) {
  const snap = (clockSnap && typeof clockSnap === 'object') ? clockSnap : null;
  if (!snap) return 'Kilchberg Present';

  const parts = [];
  const dow = (typeof snap.dayOfWeek === 'number' && Number.isFinite(snap.dayOfWeek))
    ? WEEKDAY_NAMES[(((Math.trunc(snap.dayOfWeek) % 7) + 7) % 7)]
    : null;
  const dom = (typeof snap.dayOfMonth === 'number' && Number.isFinite(snap.dayOfMonth))
    ? pad2(clamp(Math.trunc(snap.dayOfMonth), 1, 31))
    : null;
  const mon = (typeof snap.month === 'number' && Number.isFinite(snap.month))
    ? MONTH_NAMES[clamp(Math.trunc(snap.month), 1, 12) - 1]
    : null;

  if (dow && dom && mon) {
    parts.push(`${dow}, ${dom} ${mon}`);
  } else if (dom && mon) {
    parts.push(`${dom} ${mon}`);
  } else if (dow) {
    parts.push(dow);
  }

  let timeStr = null;
  if (typeof snap.formattedHHMM === 'string' && snap.formattedHHMM.trim().length > 0) {
    timeStr = snap.formattedHHMM.trim();
  } else if (typeof snap.hours === 'number' && Number.isFinite(snap.hours)) {
    const hh = pad2((((Math.trunc(snap.hours) % 24) + 24) % 24));
    const mm = pad2((typeof snap.minutes === 'number' && Number.isFinite(snap.minutes))
      ? (((Math.trunc(snap.minutes) % 60) + 60) % 60)
      : 0);
    timeStr = `${hh}:${mm}`;
  }

  if (timeStr) {
    const tz = (typeof snap.tzLabel === 'string' && snap.tzLabel.trim().length > 0)
      ? ` ${snap.tzLabel.trim()}`
      : '';
    parts.push(`${timeStr}${tz}`);
  }

  return parts.length > 0 ? parts.join(' \u00B7 ') : 'Kilchberg Present';
}

function normalizeCondition(weatherSnap) {
  const raw = weatherSnap && typeof weatherSnap === 'object' ? weatherSnap.condition : null;
  if (raw === 'sunny' || raw === 'cloudy' || raw === 'rain' || raw === 'snow' || raw === 'fog') {
    return raw;
  }
  return 'sunny';
}

function formatWeatherLine(weatherSnap, clockSnap) {
  const wSnap = (weatherSnap && typeof weatherSnap === 'object') ? weatherSnap : null;
  const cSnap = (clockSnap && typeof clockSnap === 'object') ? clockSnap : null;

  const rawSeason = (wSnap && typeof wSnap.season === 'string' && SEASON_LABELS[wSnap.season])
    ? wSnap.season
    : (cSnap && typeof cSnap.season === 'string' && SEASON_LABELS[cSnap.season] ? cSnap.season : null);

  const condition = normalizeCondition(wSnap);
  const condLabel = CONDITION_LABELS[condition] || 'Sunny';
  const temp = (wSnap && typeof wSnap.temperatureC === 'number' && Number.isFinite(wSnap.temperatureC))
    ? `${Math.round(wSnap.temperatureC)}\u00B0C`
    : null;

  const rightPart = temp ? `${condLabel} ${temp}` : condLabel;
  return rawSeason ? `${SEASON_LABELS[rawSeason]} \u00B7 ${rightPart}` : rightPart;
}

function formatCitizensLine(citizenCount, totalCitizens) {
  const hasActive = typeof citizenCount === 'number' && Number.isFinite(citizenCount) && citizenCount >= 0;
  const hasTotal = typeof totalCitizens === 'number' && Number.isFinite(totalCitizens) && totalCitizens > 0;

  if (hasActive && hasTotal) {
    return `${formatIntWithCommas(citizenCount)} / ${formatIntWithCommas(totalCitizens)} citizens out`;
  }
  if (hasActive) {
    return `${formatIntWithCommas(citizenCount)} citizens out`;
  }
  if (hasTotal) {
    return `${formatIntWithCommas(totalCitizens)} citizens`;
  }
  return '';
}

/**
 * Draw a crisp pixel-art Swiss cross badge using only integer fillRect calls.
 */
function drawSwissCrossBadge(ctx, x, y, size, unit) {
  const s = Math.round(size);
  const u = Math.max(1, Math.round(unit));
  const ix = Math.round(x);
  const iy = Math.round(y);

  // Dark ink outer pixel frame
  ctx.fillStyle = '#1d2830';
  ctx.fillRect(ix - u, iy - u, s + u * 2, s + u * 2);

  // Swiss red square
  ctx.fillStyle = '#d52b1e';
  ctx.fillRect(ix, iy, s, s);

  // Crisp white Swiss cross (heraldic proportions)
  const armThick = Math.max(2, Math.round(s * 0.22));
  const armLen = Math.max(armThick + 2, Math.round(s * 0.64));
  const cx = ix + Math.floor((s - armLen) / 2);
  const cy = iy + Math.floor((s - armThick) / 2);
  const vx = ix + Math.floor((s - armThick) / 2);
  const vy = iy + Math.floor((s - armLen) / 2);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cx, cy, armLen, armThick);
  ctx.fillRect(vx, vy, armThick, armLen);
}

/**
 * Draw a 12x12 pixel-art weather glyph scaled by `px` using pure fillRect calls.
 */
function drawWeatherGlyph(ctx, x, y, px, condition) {
  const ox = Math.round(x);
  const oy = Math.round(y);
  const p = Math.max(1, Math.round(px));

  function rect(gx, gy, gw, gh, color) {
    ctx.fillStyle = color;
    ctx.fillRect(ox + gx * p, oy + gy * p, gw * p, gh * p);
  }

  if (condition === 'sunny') {
    // 8 pixel sun rays
    rect(5, 0, 2, 2, '#d99100');
    rect(5, 10, 2, 2, '#d99100');
    rect(0, 5, 2, 2, '#d99100');
    rect(10, 5, 2, 2, '#d99100');
    rect(1, 1, 2, 2, '#e8a80c');
    rect(9, 1, 2, 2, '#e8a80c');
    rect(1, 9, 2, 2, '#e8a80c');
    rect(9, 9, 2, 2, '#e8a80c');
    // Sun body + bright core
    rect(3, 3, 6, 6, '#f2b705');
    rect(4, 2, 4, 8, '#f2b705');
    rect(2, 4, 8, 4, '#f2b705');
    rect(4, 4, 4, 4, '#ffe066');
    rect(4, 4, 2, 2, '#fff3b0');
    return;
  }

  if (condition === 'cloudy') {
    // Back puffy cloud
    rect(5, 2, 4, 3, '#c8d3dc');
    rect(4, 3, 6, 3, '#c8d3dc');
    // Front layered cloud
    rect(2, 4, 6, 4, '#eef3f7');
    rect(1, 5, 10, 4, '#d8e0e6');
    rect(2, 8, 8, 2, '#a8b5bf');
    rect(3, 9, 6, 1, '#7c8b96');
    return;
  }

  if (condition === 'rain') {
    // Overcast rain cloud
    rect(3, 1, 5, 3, '#8b9aa6');
    rect(1, 3, 10, 4, '#6e7e8a');
    rect(2, 6, 8, 1, '#4f5e69');
    // Crisp pixel raindrops
    rect(2, 8, 1, 2, '#3b82c4');
    rect(1, 10, 1, 1, '#64b5f6');
    rect(5, 8, 1, 2, '#3b82c4');
    rect(4, 10, 1, 2, '#64b5f6');
    rect(8, 8, 1, 2, '#3b82c4');
    rect(7, 10, 1, 1, '#64b5f6');
    rect(10, 8, 1, 2, '#64b5f6');
    return;
  }

  if (condition === 'fog') {
    // Crisp 90s pixel-art horizontal Hochnebel fog bands
    rect(2, 2, 7, 1, '#c8d4de');
    rect(1, 3, 9, 1, '#e6eef4');
    rect(3, 5, 8, 1, '#b8c6d1');
    rect(2, 6, 9, 1, '#dce5ec');
    rect(1, 8, 8, 1, '#9fb0be');
    rect(2, 9, 9, 1, '#cbd6df');
    rect(3, 11, 6, 1, '#8b9eab');
    return;
  }

  // 'snow': winter cloud + crisp white/ice-blue pixel snowflakes
  rect(3, 1, 5, 3, '#c6d3de');
  rect(1, 3, 10, 4, '#9eb0be');
  rect(2, 6, 8, 1, '#7c8f9e');
  // Snowflakes
  rect(2, 8, 2, 1, '#ffffff');
  rect(2, 9, 1, 1, '#cfe8ff');
  rect(6, 8, 1, 2, '#ffffff');
  rect(5, 9, 3, 1, '#cfe8ff');
  rect(9, 8, 2, 1, '#ffffff');
  rect(10, 9, 1, 1, '#cfe8ff');
  rect(3, 11, 2, 1, '#ffffff');
  rect(8, 11, 2, 1, '#ffffff');
}

/**
 * Render a crisp vintage pixel-art postcard onto a fresh offscreen canvas.
 *
 * @param {object} [options]
 * @param {HTMLCanvasElement|object} [options.sourceCanvas]
 * @param {object|null} [options.clockSnap]
 * @param {object|null} [options.weatherSnap]
 * @param {number|null} [options.citizenCount]
 * @param {number|null} [options.totalCitizens]
 * @param {object|null} [options.citizensTelemetry] - Optional { activeOutdoor, total } fallback
 * @param {string} [options.title='KILCHBERG ZH']
 * @param {() => HTMLCanvasElement} [options.createCanvas]
 * @returns {HTMLCanvasElement|object|null}
 */
export function renderPixelPostcard(options = {}) {
  const safeOpts = (options && typeof options === 'object') ? options : {};
  const sourceCanvas = safeOpts.sourceCanvas;
  if (!sourceCanvas || typeof sourceCanvas !== 'object') {
    return null;
  }

  const rawW = Number(sourceCanvas.width);
  const rawH = Number(sourceCanvas.height);
  if (!Number.isFinite(rawW) || !Number.isFinite(rawH)) {
    return null;
  }
  const srcW = Math.floor(rawW);
  const srcH = Math.floor(rawH);
  if (srcW <= 0 || srcH <= 0) {
    return null;
  }

  let outCanvas = null;
  try {
    if (typeof safeOpts.createCanvas === 'function') {
      outCanvas = safeOpts.createCanvas();
    } else if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      outCanvas = document.createElement('canvas');
    }
  } catch (_) {
    return null;
  }
  if (!outCanvas || typeof outCanvas.getContext !== 'function') {
    return null;
  }

  const scale = clamp(Math.round(srcW / 960), 1, 3);
  const borderPx = 14 * scale;
  const bannerGap = 4 * scale;
  const bannerH = 60 * scale;

  const outW = srcW + borderPx * 2;
  const outH = srcH + borderPx * 2 + bannerGap + bannerH;

  outCanvas.width = outW;
  outCanvas.height = outH;

  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  ctx.imageSmoothingEnabled = false;

  // 1. Vintage parchment postcard mat
  ctx.fillStyle = '#f3ede0';
  ctx.fillRect(0, 0, outW, outH);

  // Outer dark ink double-rule border
  const outerInset = 3 * scale;
  const outerThick = 2 * scale;
  ctx.fillStyle = '#1d2830';
  ctx.fillRect(outerInset, outerInset, outW - outerInset * 2, outerThick);
  ctx.fillRect(outerInset, outH - outerInset - outerThick, outW - outerInset * 2, outerThick);
  ctx.fillRect(outerInset, outerInset, outerThick, outH - outerInset * 2);
  ctx.fillRect(outW - outerInset - outerThick, outerInset, outerThick, outH - outerInset * 2);

  // Inner warm gold/stone rule
  const innerInset = 7 * scale;
  const innerThick = scale;
  ctx.fillStyle = '#b8ab92';
  ctx.fillRect(innerInset, innerInset, outW - innerInset * 2, innerThick);
  ctx.fillRect(innerInset, outH - innerInset - innerThick, outW - innerInset * 2, innerThick);
  ctx.fillRect(innerInset, innerInset, innerThick, outH - innerInset * 2);
  ctx.fillRect(outW - innerInset - innerThick, innerInset, innerThick, outH - innerInset * 2);

  // Crisp pixel corner ticks
  const tickLen = 4 * scale;
  ctx.fillStyle = '#1d2830';
  ctx.fillRect(innerInset, innerInset, tickLen, innerThick);
  ctx.fillRect(innerInset, innerInset, innerThick, tickLen);
  ctx.fillRect(outW - innerInset - tickLen, innerInset, tickLen, innerThick);
  ctx.fillRect(outW - innerInset - innerThick, innerInset, innerThick, tickLen);
  ctx.fillRect(innerInset, outH - innerInset - innerThick, tickLen, innerThick);
  ctx.fillRect(innerInset, outH - innerInset - tickLen, innerThick, tickLen);
  ctx.fillRect(outW - innerInset - tickLen, outH - innerInset - innerThick, tickLen, innerThick);
  ctx.fillRect(outW - innerInset - innerThick, outH - innerInset - tickLen, innerThick, tickLen);

  // 2. Crisp dark hairline around diorama image + source draw
  ctx.fillStyle = '#1d2830';
  ctx.fillRect(borderPx - scale, borderPx - scale, srcW + scale * 2, srcH + scale * 2);
  ctx.imageSmoothingEnabled = false;
  try {
    ctx.drawImage(sourceCanvas, borderPx, borderPx, srcW, srcH);
  } catch (_) {
    return null;
  }

  // 3. Bottom pixel-art stamp banner
  const bannerX = borderPx;
  const bannerY = borderPx + srcH + bannerGap;
  const bannerW = srcW;

  ctx.fillStyle = '#ebe3d2';
  ctx.fillRect(bannerX, bannerY, bannerW, bannerH);

  // Top & bottom banner rules
  ctx.fillStyle = '#1d2830';
  ctx.fillRect(bannerX, bannerY, bannerW, 2 * scale);
  ctx.fillStyle = '#b8ab92';
  ctx.fillRect(bannerX, bannerY + bannerH - scale, bannerW, scale);

  // Left block geometry & right block geometry (computed together for maxWidth bounds)
  const padX = 12 * scale;
  const badgeSize = 24 * scale;
  const badgeX = bannerX + padX;
  const badgeY = bannerY + Math.floor((bannerH - badgeSize) / 2);
  drawSwissCrossBadge(ctx, badgeX, badgeY, badgeSize, scale);

  const glyphPx = 2 * scale;
  const glyphSize = 12 * glyphPx;
  const glyphX = bannerX + bannerW - padX - glyphSize;
  const glyphY = bannerY + Math.floor((bannerH - glyphSize) / 2);

  const leftTextX = badgeX + badgeSize + 12 * scale;
  const rightTextX = glyphX - 12 * scale;
  const availSpan = Math.max(80, rightTextX - leftTextX - 10 * scale);
  const maxLeftW = Math.floor(availSpan * 0.52);
  const maxRightW = Math.floor(availSpan * 0.48);

  const titleText = (typeof safeOpts.title === 'string' && safeOpts.title.trim().length > 0)
    ? safeOpts.title.trim()
    : DEFAULT_TITLE;
  const dateTimeText = formatStampDateTime(safeOpts.clockSnap);

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1d2830';
  ctx.font = `bold ${15 * scale}px ${POSTCARD_FONT_FAMILY}`;
  ctx.fillText(titleText, leftTextX, bannerY + 27 * scale, maxLeftW);

  ctx.fillStyle = '#4a555e';
  ctx.font = `${11 * scale}px ${POSTCARD_FONT_FAMILY}`;
  ctx.fillText(dateTimeText, leftTextX, bannerY + 46 * scale, maxLeftW);

  // Right block: Pixel weather glyph + Season/Weather + Active citizen count
  const condition = normalizeCondition(safeOpts.weatherSnap);
  const weatherLine = formatWeatherLine(safeOpts.weatherSnap, safeOpts.clockSnap);
  const telemetry = (safeOpts.citizensTelemetry && typeof safeOpts.citizensTelemetry === 'object')
    ? safeOpts.citizensTelemetry
    : null;
  const resolvedActive = (
    typeof safeOpts.citizenCount === 'number'
    && Number.isFinite(safeOpts.citizenCount)
    && safeOpts.citizenCount >= 0
  ) ? safeOpts.citizenCount : telemetry?.activeOutdoor;
  const resolvedTotal = (
    typeof safeOpts.totalCitizens === 'number'
    && Number.isFinite(safeOpts.totalCitizens)
    && safeOpts.totalCitizens > 0
  ) ? safeOpts.totalCitizens : telemetry?.total;
  const citizensLine = formatCitizensLine(resolvedActive, resolvedTotal);

  drawWeatherGlyph(ctx, glyphX, glyphY, glyphPx, condition);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#1d2830';
  ctx.font = `bold ${12 * scale}px ${POSTCARD_FONT_FAMILY}`;
  if (citizensLine) {
    ctx.fillText(weatherLine, rightTextX, bannerY + 26 * scale, maxRightW);
    ctx.fillStyle = '#4a555e';
    ctx.font = `${11 * scale}px ${POSTCARD_FONT_FAMILY}`;
    ctx.fillText(citizensLine, rightTextX, bannerY + 45 * scale, maxRightW);
  } else {
    ctx.fillText(weatherLine, rightTextX, bannerY + 35 * scale, maxRightW);
  }

  return outCanvas;
}

function triggerAnchorDownload(href, filename) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return false;
  }
  const link = document.createElement('a');
  if (!link) return false;
  link.href = href;
  link.download = filename;
  if (link.style) {
    link.style.display = 'none';
  }
  const hasBody = Boolean(document.body && typeof document.body.appendChild === 'function');
  if (hasBody) {
    document.body.appendChild(link);
  }
  if (typeof link.click === 'function') {
    link.click();
  }
  if (hasBody && link.parentNode && typeof link.parentNode.removeChild === 'function') {
    link.parentNode.removeChild(link);
  }
  return true;
}

/**
 * Render and trigger a PNG download of the Kilchberg pixel postcard.
 *
 * @param {object} [options]
 * @param {object|null} [options.citizensTelemetry] - Optional { activeOutdoor, total } fallback
 * @returns {Promise<{ filename: string, width: number, height: number, ok: boolean }>}
 */
export async function downloadPixelPostcard(options = {}) {
  const safeOpts = (options && typeof options === 'object') ? options : {};
  const filename = formatPostcardFilename(safeOpts.clockSnap, safeOpts.nowDate);
  const canvas = renderPixelPostcard(safeOpts);

  if (!canvas) {
    return { filename, width: 0, height: 0, ok: false };
  }

  const width = Math.floor(Number(canvas.width) || 0);
  const height = Math.floor(Number(canvas.height) || 0);
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return { filename, width, height, ok: false };
  }

  const revokeDelayMs = (
    typeof safeOpts.revokeDelayMs === 'number'
    && Number.isFinite(safeOpts.revokeDelayMs)
    && safeOpts.revokeDelayMs >= 0
  ) ? safeOpts.revokeDelayMs : 1000;

  // Prefer toBlob + Object URL when available
  const hasUrlApi = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
  if (typeof canvas.toBlob === 'function' && hasUrlApi) {
    const blob = await new Promise((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b || null), 'image/png');
      } catch (_) {
        resolve(null);
      }
    });

    if (blob) {
      let objectUrl = null;
      let triggered = false;
      let blobUrlFailed = false;
      try {
        objectUrl = URL.createObjectURL(blob);
        if (typeof objectUrl === 'string' && objectUrl.length > 0) {
          triggered = Boolean(triggerAnchorDownload(objectUrl, filename));
        } else {
          blobUrlFailed = true;
        }
      } catch (_) {
        blobUrlFailed = true;
      } finally {
        if (objectUrl && typeof URL.revokeObjectURL === 'function') {
          if (blobUrlFailed || !triggered || revokeDelayMs === 0) {
            try {
              URL.revokeObjectURL(objectUrl);
            } catch (_) {
              // ignore
            }
          } else {
            const urlToRevoke = objectUrl;
            const timer = setTimeout(() => {
              try {
                URL.revokeObjectURL(urlToRevoke);
              } catch (_) {
                // ignore
              }
            }, revokeDelayMs);
            if (timer && typeof timer.unref === 'function') {
              timer.unref();
            }
          }
        }
      }
      if (!blobUrlFailed) {
        return { filename, width, height, ok: triggered };
      }
    }
  }

  // Fallback to toDataURL('image/png')
  if (typeof canvas.toDataURL === 'function') {
    try {
      const dataUrl = canvas.toDataURL('image/png');
      if (typeof dataUrl === 'string' && dataUrl.length > 0) {
        const triggered = Boolean(triggerAnchorDownload(dataUrl, filename));
        return { filename, width, height, ok: triggered };
      }
    } catch (_) {
      return { filename, width, height, ok: false };
    }
  }

  return { filename, width, height, ok: false };
}
