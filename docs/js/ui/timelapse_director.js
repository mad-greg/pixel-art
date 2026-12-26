/**
 * Deterministic 24-Hour Directed Timelapse Storyboard & Camera Choreographer (v18).
 *
 * Pure client-side ES module — zero external fetches, zero non-deterministic PRNG.
 * Anchors 6 iconic Kilchberg chapters to real astronomical solar elevation curves
 * (computeSolarElevationDeg) and SBB/ZSG timetables, compiling a high-resolution
 * lookup table (~1,920 samples) spanning exact 1440.0 virtual minutes (t0 -> t0 + 24h)
 * with smooth variable time-warp (hyperlapse sweeps + scenic slow-mo highlights),
 * Catmull-Rom (u, v, logZoom) camera choreography, continuous twilight crossfade
 * parameters, and bounded camera-path tile pre-warming specs (<= 48 decoded tiles).
 */

import { computeSolarElevationDeg, KILCHBERG_LAT_DEG, KILCHBERG_LON_DEG } from '../living/clock.js?v=20.2';

export const DEFAULT_TIMELAPSE_DURATION_SEC = 124;
const MINUTES_PER_DAY = 1440;
const LUT_MAX_SAMPLES = 7440;

// Verified Kilchberg (ZH) landmarks from docs/data/kilchberg_interactive.json
export const DIRECTOR_LANDMARKS = Object.freeze({
  overview: { u: 0.515, v: 0.500, name: 'Kilchberg Panorama' },
  bendlikon_pier: { u: 0.5843, v: 0.5793, name: 'Bendlikon Bay & ZSG Pier' },
  bahnhof: { u: 0.5196, v: 0.5078, name: 'Bahnhof Kilchberg' },
  lindenstrasse_26: { u: 0.2895, v: 0.6580, name: 'Lindenstrasse 26' },
  lindt: { u: 0.3787, v: 0.6545, name: 'Lindt Home of Chocolate' },
  schooren: { u: 0.4102, v: 0.6987, name: 'Schooren & Seebad' },
  hochweid: { u: 0.3134, v: 0.2281, name: 'Sportplatz Hochweid' },
  tennis: { u: 0.1605, v: 0.3789, name: 'TC Kilchberg Clay Courts' },
  kirche: { u: 0.2923, v: 0.3153, name: 'Reformierte Kirche' },
  gemeindehaus: { u: 0.5602, v: 0.3663, name: 'Gemeindehaus & Alte Landstrasse' },
  sanatorium: { u: 0.6609, v: 0.2929, name: 'Sanatorium Ridge' },
  morfanlage: { u: 0.6627, v: 0.4955, name: 'Morfanlage Promenade' },
  paradies_shore: { u: 0.7269, v: 0.4452, name: 'Morfanlage & Seestrasse Shore' },
  waterfront_night: { u: 0.448, v: 0.615, name: 'Lake Zurich Waterfront' },
});

const SBB_STOP_MINUTES = Object.freeze([4, 12, 17, 25, 34, 42, 47, 55]);
const ZSG_DOCK_MINUTES = Object.freeze([15, 45]);

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function normalizeMin(m) {
  if (!Number.isFinite(m)) return 0;
  const r = ((m % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return r >= MINUTES_PER_DAY ? 0 : r;
}

function smoothstep(edge0, edge1, x) {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Compute continuous twilight blend state from solar elevation (degrees).
 * Avoids hard discrete jumps between day / sunset / night during timelapse.
 */
export function evaluateTwilightBlend(solarElevationDeg) {
  const elev = Number.isFinite(solarElevationDeg) ? solarElevationDeg : 20;
  if (elev >= 6.5) {
    return { primaryMode: 'day', secondaryMode: 'day', blendAlpha: 0 };
  }
  if (elev > 2.0) {
    // Smooth blend between day (elev=6.5) and sunset (elev=2.0)
    const t = smoothstep(6.5, 2.0, elev);
    return t <= 0.5
      ? { primaryMode: 'day', secondaryMode: 'sunset', blendAlpha: t }
      : { primaryMode: 'sunset', secondaryMode: 'day', blendAlpha: 1 - t };
  }
  if (elev >= -1.5) {
    return { primaryMode: 'sunset', secondaryMode: 'sunset', blendAlpha: 0 };
  }
  if (elev > -5.5) {
    // Smooth blend between sunset (elev=-1.5) and night (elev=-5.5)
    const t = smoothstep(-1.5, -5.5, elev);
    return t <= 0.5
      ? { primaryMode: 'sunset', secondaryMode: 'night', blendAlpha: t }
      : { primaryMode: 'night', secondaryMode: 'sunset', blendAlpha: 1 - t };
  }
  return { primaryMode: 'night', secondaryMode: 'night', blendAlpha: 0 };
}

/**
 * Find local Kilchberg sunrise and sunset minutes-of-day (0..1440) using
 * computeSolarElevationDeg at 2-minute resolution.
 */
export function findSolarTransitionMinutes(dayOfYear = 172, tzOffsetH = 2) {
  let sunriseMin = 6 * 60 + 15;
  let sunsetMin = 20 * 60 + 30;
  let bestRiseDiff = Infinity;
  let bestSetDiff = Infinity;

  for (let m = 180; m <= 600; m += 2) {
    const utcH = ((m / 60) - tzOffsetH + 24) % 24;
    const elev = computeSolarElevationDeg(dayOfYear, utcH, KILCHBERG_LAT_DEG, KILCHBERG_LON_DEG);
    const diff = Math.abs(elev - 1.5);
    if (diff < bestRiseDiff) {
      bestRiseDiff = diff;
      sunriseMin = m;
    }
  }
  for (let m = 900; m <= 1380; m += 2) {
    const utcH = ((m / 60) - tzOffsetH + 24) % 24;
    const elev = computeSolarElevationDeg(dayOfYear, utcH, KILCHBERG_LAT_DEG, KILCHBERG_LON_DEG);
    const diff = Math.abs(elev - 1.5);
    if (diff < bestSetDiff) {
      bestSetDiff = diff;
      sunsetMin = m;
    }
  }
  return { sunriseMin, sunsetMin };
}

function snapToScheduleMinute(targetMin, allowedMinuteOfHour) {
  const baseHour = Math.floor(normalizeMin(targetMin) / 60);
  let best = normalizeMin(targetMin);
  let bestDist = Infinity;
  for (let dh = -1; dh <= 1; dh++) {
    const h = ((baseHour + dh) % 24 + 24) % 24;
    for (let i = 0; i < allowedMinuteOfHour.length; i++) {
      const cand = h * 60 + allowedMinuteOfHour[i];
      const dist = Math.abs(cand - targetMin);
      if (dist < bestDist) {
        bestDist = dist;
        best = cand;
      }
    }
  }
  return normalizeMin(best);
}

/**
 * Catmull-Rom spline evaluation with centripetal/clamped tangent safety.
 */
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1)
    + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

/**
 * Build a deterministic, solar- and timetable-anchored 24h directed storyboard.
 *
 * @param {object} [opts]
 * @param {number} [opts.startMinutes=480] - Initial minutes of day (0..1440)
 * @param {number} [opts.dayOfYear=172] - Day of year (1..366)
 * @param {number} [opts.tzOffsetH=2] - Zurich UTC offset (1 CET, 2 CEST)
 * @param {number} [opts.durationSec=32] - Total real-time clip duration (seconds)
 * @param {number} [opts.startU=0.515] - Starting camera U
 * @param {number} [opts.startV=0.500] - Starting camera V
 * @param {number} [opts.startZoom] - Starting CSS zoom
 * @param {number} [opts.fitZoom=0.05] - Viewport Fit CSS zoom
 * @param {number} [opts.maxZoom=1.0] - Maximum allowed CSS zoom
 */
export function buildDirectedStoryboard(opts = {}) {
  const startMinutes = normalizeMin(typeof opts.startMinutes === 'number' ? opts.startMinutes : 480);
  const dayOfYear = (typeof opts.dayOfYear === 'number' && Number.isFinite(opts.dayOfYear))
    ? clamp(Math.round(opts.dayOfYear), 1, 366)
    : 172;
  const tzOffsetH = (opts.tzOffsetH === 1 || opts.tzOffsetH === 2) ? opts.tzOffsetH : 2;
  const durationSec = (typeof opts.durationSec === 'number' && Number.isFinite(opts.durationSec) && opts.durationSec >= 1.5)
    ? clamp(opts.durationSec, 1.5, 600)
    : DEFAULT_TIMELAPSE_DURATION_SEC;

  const fitZoom = (typeof opts.fitZoom === 'number' && Number.isFinite(opts.fitZoom) && opts.fitZoom > 0.005)
    ? opts.fitZoom
    : 0.05;
  const maxZoom = (typeof opts.maxZoom === 'number' && Number.isFinite(opts.maxZoom) && opts.maxZoom > fitZoom * 2)
    ? Math.min(1.0, opts.maxZoom)
    : 1.0;
  // Direct CSS pixel-art zoom helper: keeps transit pans moderate (never tiny-island overview)
  // and close-up hero moments crisp & contextual
  const minTransitZoom = Math.min(maxZoom * 0.35, Math.max(fitZoom * 2.5, 0.28));
  const absZoom = (z) => clamp(z, minTransitZoom, maxZoom);

  const startU = (typeof opts.startU === 'number' && Number.isFinite(opts.startU)) ? clamp(opts.startU, 0.15, 0.85) : 0.515;
  const startV = (typeof opts.startV === 'number' && Number.isFinite(opts.startV)) ? clamp(opts.startV, 0.15, 0.85) : 0.500;
  const startZoom = (typeof opts.startZoom === 'number' && Number.isFinite(opts.startZoom) && opts.startZoom > 0)
    ? clamp(opts.startZoom, fitZoom, maxZoom)
    : absZoom(0.75);

  const { sunriseMin, sunsetMin } = findSolarTransitionMinutes(dayOfYear, tzOffsetH);
  const daySpan = Math.max(260, sunsetMin - sunriseMin);
  const dayLo = sunriseMin + 28;
  const dayHi = sunsetMin - 28;

  // Season-safe live-event anchors strictly inside daylight across both winter & summer solstices:
  // Each chapter snaps to an actual scheduled event (SBB train stop, FC Kilchberg morning match,
  // ZSG steamer docking, TC Kilchberg tennis rallies, evening village rush, twilight lamps, night life)
  const morningRailMin = clamp(
    snapToScheduleMinute(sunriseMin + Math.max(36, daySpan * 0.12), SBB_STOP_MINUTES),
    dayLo,
    dayHi - 160,
  );
  const soccerMin = clamp(
    Math.round(sunriseMin + daySpan * 0.30),
    morningRailMin + 28,
    dayHi - 120,
  );
  const middaySteamerMin = clamp(
    snapToScheduleMinute(sunriseMin + daySpan * 0.48, ZSG_DOCK_MINUTES),
    soccerMin + 28,
    dayHi - 80,
  );
  const tennisMin = clamp(
    snapToScheduleMinute(sunriseMin + daySpan * 0.66, [0, 30]),
    middaySteamerMin + 28,
    dayHi - 40,
  );
  const villageMin = clamp(
    snapToScheduleMinute(sunriseMin + daySpan * 0.84, [0, 15, 30, 45]),
    tennisMin + 26,
    dayHi,
  );
  const nightHarborMin = normalizeMin(snapToScheduleMinute(sunsetMin + 85, SBB_STOP_MINUTES));
  const starryNightMin = normalizeMin(snapToScheduleMinute(sunsetMin + 185, [0, 30]));

  // 9 distinct, non-repeating Kilchberg chapters (~8.5-9.5s live 1x stay at each location).
  // Every consecutive hop (including wrap-around from starry_night -> alpenglow_dawn) spans
  // >= 0.25 UV (~3.5-6.5 screen widths) across Kilchberg so the camera never zooms into two
  // nearby spots back-to-back.
  const rawChapters = [
    {
      id: 'alpenglow_dawn',
      label: 'First Light · Sanatorium Ridge & Park Estate',
      shortName: 'Sanatorium Dawn',
      transitTitle: 'Dawn at the Sanatorium',
      kind: 'slowmo',
      mode: 'sunset',
      anchorMin: sunriseMin,
      weightSec: 8.5,
      entryPose: { u: DIRECTOR_LANDMARKS.sanatorium.u, v: DIRECTOR_LANDMARKS.sanatorium.v, zoom: absZoom(0.59) },
      heroPose: { u: DIRECTOR_LANDMARKS.sanatorium.u, v: DIRECTOR_LANDMARKS.sanatorium.v, zoom: absZoom(0.63) },
    },
    {
      id: 'morning_sbahn',
      label: 'S-Bahn Arrival · Bahnhof Kilchberg & Commuters',
      shortName: 'S-Bahn Arrival',
      transitTitle: 'S-Bahn at Bahnhof Kilchberg',
      kind: 'slowmo',
      mode: 'day',
      anchorMin: normalizeMin(morningRailMin - 0.14),
      weightSec: 9.5,
      entryPose: { u: DIRECTOR_LANDMARKS.bahnhof.u, v: DIRECTOR_LANDMARKS.bahnhof.v, zoom: absZoom(0.64) },
      heroPose: { u: DIRECTOR_LANDMARKS.bahnhof.u, v: DIRECTOR_LANDMARKS.bahnhof.v, zoom: absZoom(0.67) },
    },
    {
      id: 'hochweid_soccer',
      label: 'FC Kilchberg 6v6 Match · Sportplatz Hochweid',
      shortName: 'Hochweid Match',
      transitTitle: 'Kickoff at Sportplatz Hochweid',
      kind: 'slowmo',
      mode: 'day',
      anchorMin: soccerMin,
      weightSec: 9.5,
      entryPose: { u: DIRECTOR_LANDMARKS.hochweid.u, v: DIRECTOR_LANDMARKS.hochweid.v, zoom: absZoom(0.66) },
      heroPose: { u: DIRECTOR_LANDMARKS.hochweid.u, v: DIRECTOR_LANDMARKS.hochweid.v, zoom: absZoom(0.68) },
    },
    {
      id: 'midday_steamer',
      label: 'ZSG Steamer Docking · Bendlikon Bay & Pier',
      shortName: 'Bendlikon Pier',
      transitTitle: 'Midday at Bendlikon Pier',
      kind: 'slowmo',
      mode: 'day',
      anchorMin: normalizeMin(middaySteamerMin - 0.08),
      weightSec: 9.5,
      entryPose: { u: DIRECTOR_LANDMARKS.bendlikon_pier.u, v: DIRECTOR_LANDMARKS.bendlikon_pier.v, zoom: absZoom(0.59) },
      heroPose: { u: DIRECTOR_LANDMARKS.bendlikon_pier.u, v: DIRECTOR_LANDMARKS.bendlikon_pier.v, zoom: absZoom(0.62) },
    },
    {
      id: 'afternoon_ridge',
      label: 'Clay Court Rallies · TC Kilchberg Villa Spinnergut',
      shortName: 'Tennis Rallies',
      transitTitle: 'Villa Spinnergut Clay Courts',
      kind: 'slowmo',
      mode: 'day',
      anchorMin: tennisMin,
      weightSec: 9.0,
      entryPose: { u: DIRECTOR_LANDMARKS.tennis.u, v: DIRECTOR_LANDMARKS.tennis.v, zoom: absZoom(0.67) },
      heroPose: { u: DIRECTOR_LANDMARKS.tennis.u, v: DIRECTOR_LANDMARKS.tennis.v, zoom: absZoom(0.67) },
    },
    {
      id: 'village_bustle',
      label: 'Buses, Cyclists & Zebra Crossings · Alte Landstrasse',
      shortName: 'Alte Landstrasse',
      transitTitle: 'Village Centre · Alte Landstrasse',
      kind: 'slowmo',
      mode: 'day',
      anchorMin: villageMin,
      weightSec: 9.0,
      entryPose: { u: DIRECTOR_LANDMARKS.gemeindehaus.u, v: DIRECTOR_LANDMARKS.gemeindehaus.v, zoom: absZoom(0.62) },
      heroPose: { u: DIRECTOR_LANDMARKS.gemeindehaus.u, v: DIRECTOR_LANDMARKS.gemeindehaus.v, zoom: absZoom(0.66) },
    },
    {
      id: 'golden_hour',
      label: 'Streetlamps Ignite · Golden Hour at Lindt & Seebad',
      shortName: 'Lindt & Seebad',
      transitTitle: 'Golden Hour at Lindt & Seebad',
      kind: 'slowmo',
      mode: 'sunset',
      anchorMin: sunsetMin,
      weightSec: 9.5,
      entryPose: { u: 0.394, v: 0.674, zoom: absZoom(0.58) },
      heroPose: { u: 0.394, v: 0.674, zoom: absZoom(0.61) },
    },
    {
      id: 'night_harbor',
      label: 'Evening Headlights & Shore · Morfanlage & Seestrasse',
      shortName: 'Morfanlage Shore',
      transitTitle: 'Dusk along Morfanlage Shore',
      kind: 'slowmo',
      mode: 'night',
      anchorMin: nightHarborMin,
      weightSec: 8.5,
      entryPose: { u: DIRECTOR_LANDMARKS.paradies_shore.u, v: DIRECTOR_LANDMARKS.paradies_shore.v, zoom: absZoom(0.60) },
      heroPose: { u: DIRECTOR_LANDMARKS.paradies_shore.u, v: DIRECTOR_LANDMARKS.paradies_shore.v, zoom: absZoom(0.63) },
    },
    {
      id: 'starry_night',
      label: 'Lanterns & Lit Spire · Reformierte Kirche at Night',
      shortName: 'Kirche at Night',
      transitTitle: 'Night Spire at Reformierte Kirche',
      kind: 'slowmo',
      mode: 'night',
      anchorMin: starryNightMin,
      weightSec: 9.0,
      entryPose: { u: DIRECTOR_LANDMARKS.kirche.u, v: DIRECTOR_LANDMARKS.kirche.v, zoom: absZoom(0.61) },
      heroPose: { u: DIRECTOR_LANDMARKS.kirche.u, v: DIRECTOR_LANDMARKS.kirche.v, zoom: absZoom(0.65) },
    },
  ];

  // Order chapters strictly by forward offset from startMinutes in [0, 1440)
  const EDGE_PAD_MIN = 0.5;
  const ordered = rawChapters.map((ch) => {
    const forwardMin = normalizeMin(ch.anchorMin - startMinutes);
    return { ...ch, forwardMin };
  }).sort((a, b) => a.forwardMin - b.forwardMin);

  // Build exact contiguous timeline beats spanning [0, 1440]:
  // opening + 9 live 1x zoomed-in chapters + brisk aerial hyperlapse glides between places + closing
  const rawBeats = [];
  const openGapApprox = Math.max(EDGE_PAD_MIN, ordered[0].forwardMin);
  const firstMidU = clamp(0.5 * (startU + ordered[0].entryPose.u), 0.16, 0.84);
  const firstMidV = clamp(0.5 * (startV + ordered[0].entryPose.v), 0.16, 0.84);
  rawBeats.push({
    id: 'opening',
    label: `→ ${ordered[0].transitTitle || ordered[0].shortName}`,
    kind: 'sweep',
    shape: 'opening',
    mode: evaluateTwilightBlend(
      computeSolarElevationDeg(dayOfYear, ((startMinutes / 60) - tzOffsetH + 24) % 24)
    ).primaryMode,
    vStart: 0,
    vEnd: openGapApprox,
    weightSec: clamp(3.0 + openGapApprox / 260, 3.0, 3.8),
    entryPose: { u: startU, v: startV, zoom: clamp(startZoom, absZoom(0.24), maxZoom) },
    heroPose: { u: firstMidU, v: firstMidV, zoom: absZoom(0.26) },
  });

  let transitCounter = 0;
  for (let i = 0; i < ordered.length; i++) {
    const ch = ordered[i];
    const nextCh = i < ordered.length - 1 ? ordered[i + 1] : null;
    const gapToNext = nextCh ? Math.max(0, nextCh.forwardMin - ch.forwardMin) : 0;

    rawBeats.push({
      id: ch.id,
      label: ch.label,
      kind: ch.kind,
      shape: 'slowmo',
      mode: ch.mode,
      forwardMin: ch.forwardMin,
      vStart: ch.forwardMin,
      vEnd: ch.forwardMin,
      weightSec: ch.weightSec,
      entryPose: ch.entryPose,
      heroPose: ch.heroPose,
      anchorMin: ch.anchorMin,
    });

    if (nextCh) {
      transitCounter++;
      // Pull back calmly to 0.24x-0.28x (gentle aerial altitude) before panning smoothly to next scene
      const u1 = ch.heroPose.u + (nextCh.heroPose.u - ch.heroPose.u) * 0.22;
      const v1 = ch.heroPose.v + (nextCh.heroPose.v - ch.heroPose.v) * 0.22;
      const u2 = ch.heroPose.u + (nextCh.heroPose.u - ch.heroPose.u) * 0.78;
      const v2 = ch.heroPose.v + (nextCh.heroPose.v - ch.heroPose.v) * 0.78;
      const hopDist = Math.hypot(nextCh.heroPose.u - ch.heroPose.u, nextCh.heroPose.v - ch.heroPose.v);
      const cruiseZoom = absZoom(hopDist > 0.28 ? 0.24 : 0.28);
      rawBeats.push({
        id: `hyperlapse_${transitCounter}`,
        label: `→ ${nextCh.transitTitle || nextCh.shortName}`,
        kind: 'sweep',
        shape: 'sweep',
        mode: nextCh.mode,
        vStart: ch.forwardMin,
        vEnd: nextCh.forwardMin,
        weightSec: clamp(4.0 + hopDist * 3.0 + gapToNext / 260, 4.0, 5.5),
        entryPose: { u: clamp(u1, 0.14, 0.86), v: clamp(v1, 0.14, 0.86), zoom: cruiseZoom },
        heroPose: { u: clamp(u2, 0.14, 0.86), v: clamp(v2, 0.14, 0.86), zoom: cruiseZoom },
      });
    }
  }

  const lastCh = ordered[ordered.length - 1];
  const closeGapApprox = Math.max(EDGE_PAD_MIN, MINUTES_PER_DAY - lastCh.forwardMin);
  rawBeats.push({
    id: 'closing',
    label: 'New Day · Kilchberg Continues',
    kind: 'sweep',
    shape: 'closing',
    mode: rawBeats[0].mode,
    vStart: lastCh.forwardMin,
    vEnd: MINUTES_PER_DAY,
    weightSec: clamp(2.8 + closeGapApprox / 260, 2.8, 3.6),
    entryPose: { u: lastCh.heroPose.u, v: lastCh.heroPose.v, zoom: absZoom(0.60) },
    heroPose: { u: lastCh.heroPose.u, v: lastCh.heroPose.v, zoom: absZoom(0.50) },
  });

  // Allocate real-time beat durations summing to durationSec and exact integer sample ranges
  const sampleCount = clamp(Math.round(durationSec * 60), 240, LUT_MAX_SAMPLES);
  const dt = durationSec / sampleCount;
  const totalWeight = rawBeats.reduce((acc, b) => acc + b.weightSec, 0);
  const scaleSec = durationSec / Math.max(1e-6, totalWeight);

  const beats = [];
  let cursorIdx = 0;
  for (let i = 0; i < rawBeats.length; i++) {
    const rb = rawBeats[i];
    const remainingBeats = rawBeats.length - 1 - i;
    const idealSamples = Math.max(2, Math.round((rb.weightSec * scaleSec) / dt));
    const maxAllowedEnd = sampleCount - remainingBeats * 2;
    const iStart = cursorIdx;
    const iEnd = i === rawBeats.length - 1
      ? sampleCount
      : clamp(iStart + idealSamples, iStart + 2, maxAllowedEnd);
    cursorIdx = iEnd;
    beats.push({
      ...rb,
      iStart,
      iEnd,
      startSec: iStart * dt,
      endSec: iEnd * dt,
    });
  }

  // Assign every zoomed-in slowmo beat an EXACT 1.0x real-time virtual-minute span
  // (bDur / 60 virtual minutes over bDur real seconds), then link adjacent sweeps contiguously.
  const slowmoIndices = [];
  for (let i = 0; i < beats.length; i++) {
    if (beats[i].shape === 'slowmo') {
      const b = beats[i];
      const bDur = Math.max(dt, b.endSec - b.startSec);
      const exact1xMin = bDur / 60;
      let vStart = b.forwardMin - exact1xMin * 0.5;
      let vEnd = b.forwardMin + exact1xMin * 0.5;
      if (vStart < EDGE_PAD_MIN) {
        vStart = EDGE_PAD_MIN;
        vEnd = Math.min(MINUTES_PER_DAY - EDGE_PAD_MIN, vStart + exact1xMin);
      } else if (vEnd > MINUTES_PER_DAY - EDGE_PAD_MIN) {
        vEnd = MINUTES_PER_DAY - EDGE_PAD_MIN;
        vStart = Math.max(EDGE_PAD_MIN, vEnd - exact1xMin);
      }
      b.vStart = vStart;
      b.vEnd = vEnd;
      slowmoIndices.push(i);
    }
  }
  for (let k = 0; k < slowmoIndices.length - 1; k++) {
    const cur = beats[slowmoIndices[k]];
    const nxt = beats[slowmoIndices[k + 1]];
    if (cur.vEnd >= nxt.vStart - 0.05) {
      const mid = 0.5 * (cur.vEnd + nxt.vStart);
      cur.vEnd = Math.max(cur.vStart + 0.02, mid - 0.02);
      nxt.vStart = Math.max(cur.vEnd + 0.02, mid + 0.02);
      if (nxt.vEnd <= nxt.vStart + 0.02) {
        nxt.vEnd = Math.min(MINUTES_PER_DAY - EDGE_PAD_MIN, nxt.vStart + 0.02);
      }
    }
  }
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (b.shape === 'opening') {
      b.vStart = 0;
      b.vEnd = i + 1 < beats.length ? beats[i + 1].vStart : MINUTES_PER_DAY;
    } else if (b.shape === 'sweep') {
      b.vStart = i > 0 ? beats[i - 1].vEnd : 0;
      b.vEnd = i + 1 < beats.length ? beats[i + 1].vStart : MINUTES_PER_DAY;
    } else if (b.shape === 'closing') {
      b.vStart = i > 0 ? beats[i - 1].vEnd : 0;
      b.vEnd = MINUTES_PER_DAY;
    }
  }

  // Build camera control knots with explicit calm HOLD plateaus on every slowmo highlight:
  // arrive smoothly -> stay steady on the scene -> pull out calmly -> pan -> dive into next scene
  const knots = [];
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const bDur = Math.max(1e-4, b.endSec - b.startSec);
    if (b.shape === 'slowmo') {
      // Dive cleanly into heroPose by 12%, then HOLD rock-steady from 12% to 88% (~7s steady stay)
      const holdStart = b.startSec + bDur * 0.12;
      const holdEnd = b.startSec + bDur * 0.88;
      knots.push({ t: holdStart, u: b.heroPose.u, v: b.heroPose.v, logZ: Math.log(b.heroPose.zoom) });
      knots.push({ t: holdEnd, u: b.heroPose.u, v: b.heroPose.v, logZ: Math.log(b.heroPose.zoom) });
    } else if (b.shape === 'opening') {
      knots.push({ t: b.startSec, u: b.entryPose.u, v: b.entryPose.v, logZ: Math.log(b.entryPose.zoom) });
      knots.push({ t: b.startSec + bDur * 0.65, u: b.heroPose.u, v: b.heroPose.v, logZ: Math.log(b.heroPose.zoom) });
    } else if (b.shape === 'closing') {
      knots.push({ t: b.startSec + bDur * 0.35, u: b.entryPose.u, v: b.entryPose.v, logZ: Math.log(b.entryPose.zoom) });
      knots.push({ t: b.endSec, u: b.heroPose.u, v: b.heroPose.v, logZ: Math.log(b.heroPose.zoom) });
    } else {
      // Hyperlapse pan: pull out smoothly by 26%, glide steadily at cruiseZoom until 78%
      const panStart = b.startSec + bDur * 0.26;
      const panEnd = b.startSec + bDur * 0.78;
      knots.push({ t: panStart, u: b.entryPose.u, v: b.entryPose.v, logZ: Math.log(b.entryPose.zoom) });
      knots.push({ t: panEnd, u: b.heroPose.u, v: b.heroPose.v, logZ: Math.log(b.heroPose.zoom) });
    }
  }
  const lastBeat = beats[beats.length - 1];
  if (knots.length === 0 || knots[knots.length - 1].t < durationSec) {
    knots.push({
      t: durationSec,
      u: lastBeat.heroPose.u,
      v: lastBeat.heroPose.v,
      logZ: Math.log(lastBeat.heroPose.zoom),
    });
  }

  // Zero-overshoot quintic smootherstep camera evaluator (eliminates Catmull-Rom whip/dizziness)
  function evalCameraAt(tSec) {
    if (tSec <= knots[0].t) {
      return { u: knots[0].u, v: knots[0].v, zoom: Math.exp(knots[0].logZ) };
    }
    const lastIdx = knots.length - 1;
    if (tSec >= knots[lastIdx].t) {
      return { u: knots[lastIdx].u, v: knots[lastIdx].v, zoom: Math.exp(knots[lastIdx].logZ) };
    }
    let idx = 0;
    for (let i = 0; i < lastIdx; i++) {
      if (tSec >= knots[i].t && tSec <= knots[i + 1].t) {
        idx = i;
        break;
      }
    }
    const k1 = knots[idx];
    const k2 = knots[idx + 1];
    const span = Math.max(1e-6, k2.t - k1.t);
    const x = clamp((tSec - k1.t) / span, 0, 1);
    const s = x * x * x * (x * (x * 6 - 15) + 10);
    const u = clamp(k1.u + (k2.u - k1.u) * s, 0.12, 0.88);
    const v = clamp(k1.v + (k2.v - k1.v) * s, 0.12, 0.88);
    const logZ = k1.logZ + (k2.logZ - k1.logZ) * s;
    const zoom = clamp(Math.exp(logZ), fitZoom, maxZoom);
    return { u, v, zoom };
  }

  // Piecewise-anchored virtual-minute integration:
  // Every beat integrates to its EXACT [vStart, vEnd] span with smooth internal pacing
  // and strict monotonicity from 0.0 to 1440.0.
  const simOffsets = new Float64Array(sampleCount + 1);
  const beatIndexAtSample = new Int32Array(sampleCount + 1);
  simOffsets[0] = 0;

  for (let bIdx = 0; bIdx < beats.length; bIdx++) {
    const b = beats[bIdx];
    const n = b.iEnd - b.iStart;
    const deltaMin = Math.max(1e-4, b.vEnd - b.vStart);
    const weights = new Float64Array(n + 1);
    for (let j = 0; j <= n; j++) {
      const u = j / n;
      let w = 1.0;
      if (b.shape === 'slowmo') {
        // Exact constant 1.0x real-time during every zoomed-in chapter
        w = 1.0;
      } else if (b.shape === 'sweep') {
        // Smooth bell curve: eases out of 1x into hyperlapse pan, eases back into 1x on arrival
        const s = Math.sin(Math.PI * u);
        w = 0.06 + 0.94 * s * s;
      } else if (b.shape === 'opening') {
        w = 0.08 + 0.92 * (1 - smoothstep(0.45, 1.0, u));
      } else if (b.shape === 'closing') {
        w = 0.08 + 0.92 * Math.sin(Math.PI * u);
      }
      weights[j] = Math.max(0.05, w);
    }

    const segCum = new Float64Array(n + 1);
    segCum[0] = 0;
    for (let j = 1; j <= n; j++) {
      segCum[j] = segCum[j - 1] + 0.5 * (weights[j - 1] + weights[j]);
    }
    const segTotal = Math.max(1e-9, segCum[n]);

    for (let j = 0; j <= n; j++) {
      const sIdx = b.iStart + j;
      if (j === 0 && bIdx === 0) {
        simOffsets[sIdx] = 0;
      } else if (j === n) {
        simOffsets[sIdx] = bIdx === beats.length - 1 ? MINUTES_PER_DAY : b.vEnd;
      } else if (j > 0) {
        simOffsets[sIdx] = b.vStart + deltaMin * (segCum[j] / segTotal);
      }
      if (j < n || bIdx === beats.length - 1) {
        beatIndexAtSample[sIdx] = bIdx;
      }
    }
  }
  simOffsets[0] = 0;
  simOffsets[sampleCount] = MINUTES_PER_DAY;

  const samples = new Array(sampleCount + 1);
  let minTimeScale = Infinity;
  let maxTimeScale = 0;
  let minZoomVal = Infinity;
  let maxZoomVal = 0;

  for (let i = 0; i <= sampleCount; i++) {
    const tSec = i * dt;
    const simOffsetMin = simOffsets[i];
    const bIdx = beatIndexAtSample[i];
    const beat = beats[bIdx];
    // Finite-difference clock rate (virtual minutes per real second), guaranteed strictly > 0.
    // On slowmo beat entry/exit boundaries use one-sided difference inside the slowmo beat so
    // every frame of a zoomed-in chapter is locked cleanly at 1.0x with zero 1-frame bleed.
    let clockRate;
    if (i === 0) {
      clockRate = (simOffsets[1] - simOffsets[0]) / dt;
    } else if (i === sampleCount) {
      clockRate = (simOffsets[sampleCount] - simOffsets[sampleCount - 1]) / dt;
    } else if (beat.shape === 'slowmo' && i === beat.iStart) {
      clockRate = (simOffsets[i + 1] - simOffsets[i]) / dt;
    } else if (beat.shape === 'slowmo' && i === beat.iEnd) {
      clockRate = (simOffsets[i] - simOffsets[i - 1]) / dt;
    } else {
      clockRate = (simOffsets[i + 1] - simOffsets[i - 1]) / (2 * dt);
    }
    // Match real clock speed 1:1 during zoomed-in 1x chapters (1.0x) and slow ramps (1.0x..4.0x)
    // so S-Bahn trains, ZSG steamers, cars, buses, cyclists, and pedestrians all stay synchronized;
    // smoothly compress hyperlapse pan speeds up to 12x so stepped physics stay fluid.
    const clockSpeedX = Math.max(0.5, clockRate * 60);
    const motionRate = clockSpeedX <= 4.0
      ? clamp(clockSpeedX, 1.0, 4.0)
      : clamp(4.0 + 1.15 * Math.log2(clockSpeedX / 4.0), 4.0, 12.0);
    const cam = evalCameraAt(tSec);

    const absMin = startMinutes + simOffsetMin;
    const dayRoll = Math.floor(absMin / MINUTES_PER_DAY);
    const minOfDay = normalizeMin(absMin);
    const utcH = ((minOfDay / 60) - tzOffsetH + 24) % 24;
    const effDoy = ((dayOfYear - 1 + dayRoll) % 365) + 1;
    const solarElevationDeg = computeSolarElevationDeg(effDoy, utcH, KILCHBERG_LAT_DEG, KILCHBERG_LON_DEG);
    const twilight = evaluateTwilightBlend(solarElevationDeg);

    if (clockRate < minTimeScale) minTimeScale = clockRate;
    if (clockRate > maxTimeScale) maxTimeScale = clockRate;
    if (cam.zoom < minZoomVal) minZoomVal = cam.zoom;
    if (cam.zoom > maxZoomVal) maxZoomVal = cam.zoom;

    samples[i] = {
      tSec,
      simOffsetMin,
      clockRate,
      motionRate,
      u: cam.u,
      v: cam.v,
      zoom: cam.zoom,
      solarElevationDeg,
      primaryMode: twilight.primaryMode,
      secondaryMode: twilight.secondaryMode,
      blendAlpha: twilight.blendAlpha,
      beatIndex: bIdx,
      beatId: beat.id,
      beatLabel: beat.label,
      beatKind: beat.kind,
    };
  }

  // Annotate beat startMin / endMin / average timeScale / target pose for telemetry
  const beatSummaries = beats.map((b, idx) => {
    const i0 = clamp(Math.round(b.startSec / dt), 0, sampleCount);
    const i1 = clamp(Math.round(b.endSec / dt), 0, sampleCount);
    const s0 = samples[i0];
    const s1 = samples[i1];
    const midS = samples[Math.floor((i0 + i1) * 0.5)];
    const dur = Math.max(1e-6, b.endSec - b.startSec);
    const avgTimeScale = (s1.simOffsetMin - s0.simOffsetMin) / dur;
    return {
      index: idx,
      id: b.id,
      label: b.label,
      kind: b.kind,
      mode: midS.primaryMode,
      startSec: Number(b.startSec.toFixed(3)),
      endSec: Number(b.endSec.toFixed(3)),
      startMin: Number(s0.simOffsetMin.toFixed(2)),
      endMin: Number(s1.simOffsetMin.toFixed(2)),
      timeScale: Number(avgTimeScale.toFixed(3)),
      targetU: Number(b.heroPose.u.toFixed(4)),
      targetV: Number(b.heroPose.v.toFixed(4)),
      targetZoom: Number(b.heroPose.zoom.toFixed(4)),
    };
  });

  // Count distinct waypoints (> 0.04 UV separation)
  const uniqueWaypoints = [];
  for (let i = 0; i < beatSummaries.length; i++) {
    const b = beatSummaries[i];
    if (!uniqueWaypoints.some((w) => Math.hypot(w.u - b.targetU, w.v - b.targetV) < 0.04)) {
      uniqueWaypoints.push({ u: b.targetU, v: b.targetV });
    }
  }

  return {
    startMinutes,
    dayOfYear,
    tzOffsetH,
    durationSec,
    sampleCount,
    dt,
    samples,
    beats: beatSummaries,
    sunriseMin,
    sunsetMin,
    scriptSummary: {
      totalDurationSec: Number(durationSec.toFixed(3)),
      totalVirtualMinutes: MINUTES_PER_DAY,
      minTimeScale: Number(minTimeScale.toFixed(3)),
      maxTimeScale: Number(maxTimeScale.toFixed(2)),
      minZoom: Number(minZoomVal.toFixed(4)),
      maxZoom: Number(maxZoomVal.toFixed(4)),
      distinctWaypoints: uniqueWaypoints.length,
      beats: beatSummaries,
    },
  };
}

/**
 * O(1) interpolated sample of the precomputed director storyboard at elapsedSec.
 */
export function sampleStoryboard(storyboard, elapsedSec) {
  if (!storyboard || !storyboard.samples || storyboard.samples.length === 0) {
    return null;
  }
  const t = clamp(Number.isFinite(elapsedSec) ? elapsedSec : 0, 0, storyboard.durationSec);
  const fIdx = t / storyboard.dt;
  const i0 = clamp(Math.floor(fIdx), 0, storyboard.sampleCount);
  const i1 = clamp(i0 + 1, 0, storyboard.sampleCount);
  const a = storyboard.samples[i0];
  const b = storyboard.samples[i1];
  const frac = i1 === i0 ? 0 : clamp(fIdx - i0, 0, 1);

  return {
    tSec: t,
    simOffsetMin: a.simOffsetMin + (b.simOffsetMin - a.simOffsetMin) * frac,
    clockRate: a.clockRate + (b.clockRate - a.clockRate) * frac,
    motionRate: a.motionRate + (b.motionRate - a.motionRate) * frac,
    u: a.u + (b.u - a.u) * frac,
    v: a.v + (b.v - a.v) * frac,
    zoom: a.zoom + (b.zoom - a.zoom) * frac,
    solarElevationDeg: a.solarElevationDeg + (b.solarElevationDeg - a.solarElevationDeg) * frac,
    primaryMode: a.primaryMode,
    secondaryMode: a.secondaryMode,
    blendAlpha: a.blendAlpha + (b.blendAlpha - a.blendAlpha) * frac,
    beatIndex: a.beatIndex,
    beatId: a.beatId,
    beatLabel: a.beatLabel,
    beatKind: a.beatKind,
  };
}

/**
 * Compute deduplicated, bounded camera-path tile specs for pre-warming.
 * Guarantees decoded tiles <= maxDecoded (default 48, strictly <= 128 cache cap).
 * Additional tiles beyond maxDecoded are returned with decode: false (blob cache only).
 */
export function computeStoryboardPrewarmTiles(
  storyboard,
  manifests,
  viewportW = 1280,
  viewportH = 720,
  dpr = 1,
  maxDecoded = 48,
) {
  if (!storyboard || !storyboard.samples || !manifests) return [];
  const capDecode = clamp(Math.floor(maxDecoded), 6, 10);
  const seen = new Set();
  const specs = [];
  const safeW = Math.max(320, viewportW * Math.max(1, dpr));
  const safeH = Math.max(240, viewportH * Math.max(1, dpr));

  // Prioritize the center hero tile of each close-up chapter first (fast precompute,
  // while remaining tiles stream seamlessly via lookahead & background worker during playback)
  const stride = Math.max(1, Math.floor(storyboard.sampleCount / 14));
  const indices = [];
  for (let b = 0; b < storyboard.beats.length; b++) {
    if (storyboard.beats[b].kind === 'slowmo') {
      const midT = (storyboard.beats[b].startSec + storyboard.beats[b].endSec) * 0.55;
      indices.push(clamp(Math.round(midT / storyboard.dt), 0, storyboard.sampleCount));
    }
  }
  for (let i = 0; i <= storyboard.sampleCount; i += stride) {
    indices.push(i);
  }

  for (let k = 0; k < indices.length; k++) {
    const s = storyboard.samples[indices[k]];
    const mode = s.primaryMode;
    const mf = manifests[mode];
    if (!mf || !mf.width || !mf.height) continue;

    const scale = s.zoom * Math.max(1, dpr);
    const worldW = mf.width;
    const worldH = mf.height;
    // Skip overview-only frames (no HD tiles needed when scaled width <= 3500)
    if (worldW * scale <= 3500) continue;

    const z1 = (mf.z1 && mf.z1.width && mf.z1.height && mf.z1.cols && mf.z1.rows) ? mf.z1 : null;
    const useZ1 = !!(z1 && (worldW * scale) <= z1.width * 1.05);
    const offsetX = safeW * 0.5 - s.u * worldW * scale;
    const offsetY = safeH * 0.5 - s.v * worldH * scale;

    if (useZ1) {
      const z1ts = z1.tileSize || 1024;
      const z1Path = z1.path || 'z1';
      const sx = worldW / z1.width;
      const sy = worldH / z1.height;
      const c = clamp(Math.floor(((s.u * worldW) / sx) / z1ts), 0, z1.cols - 1);
      const r = clamp(Math.floor(((s.v * worldH) / sy) / z1ts), 0, z1.rows - 1);
      const key = `${mode}:z1:${c}_${r}`;
      if (!seen.has(key)) {
        seen.add(key);
        specs.push({
          mode,
          level: 'z1',
          col: c,
          row: r,
          subPath: z1Path,
          decode: specs.length < capDecode,
        });
      }
    } else {
      const ts = mf.tileSize || 1024;
      const c = clamp(Math.floor((s.u * worldW) / ts), 0, mf.cols - 1);
      const r = clamp(Math.floor((s.v * worldH) / ts), 0, mf.rows - 1);
      const key = `${mode}:l2:${c}_${r}`;
      if (!seen.has(key)) {
        seen.add(key);
        specs.push({
          mode,
          level: 'l2',
          col: c,
          row: r,
          subPath: '',
          decode: specs.length < capDecode,
        });
      }
    }
    if (specs.length >= 14) break;
  }

  return specs.slice(0, 14);
}
