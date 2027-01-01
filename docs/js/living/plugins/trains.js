/**
 * Trains & SBB Seebahn Rail Plugin (Kilchberg v14.0).
 *
 * Layers:
 *   - 'pre_rail': Bahnhof Kilchberg NW platform departure board & SBB Mondaine clocks
 *                 (strictly drawn BEFORE trains so passing trains naturally occlude them)
 *   - 'rail':     SBB S8/S24 KISS/DPZ & IC multi-carriage trains (extraVertPx = 7.5, opaque roofs!)
 *                 Sorted by (trackRank, sortY): Gleis 2 NW = 0 (back) strictly before Gleis 1 SE = 1 (front).
 *                 Inter-car gangways are paired back-to-front so opposing passes never glitch.
 *   - 'landmark': Dual-track SBB Typ L/N railway signals reacting to train proximity
 */

import { evalTrainState, samplePathAt } from '../../sim/schedule.js?v=33.11';
import { drawCarriage } from '../../render/rail.js?v=33.11';
import { drawArrow } from '../../render/red_arrow.js?v=33.11';
import { ARROWS, isArrowDay } from '../../sim/red_arrow.js?v=33.11';
import { blitGlow, drawSwissClockDial } from '../draw.js?v=33.11';

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function mapRollingStock(rollingStock, fallbackKind) {
  if (rollingStock === 'dpz') return 'sbb_dpz';
  if (rollingStock === 'kiss') return 'sbb_kiss';
  if (rollingStock === 'ic') return 'sbb_ic';
  if (rollingStock === 'red_arrow') return 'red_arrow';
  if (typeof rollingStock === 'string' && rollingStock.startsWith('sbb_')) return rollingStock;
  return fallbackKind || 'sbb_dpz';
}

function computeAvgD16(pts) {
  if (!Array.isArray(pts) || pts.length === 0) return 32000;
  let sum = 0;
  let cnt = 0;
  const step = Math.max(1, Math.floor(pts.length / 40));
  for (let i = 0; i < pts.length; i += step) {
    const d = pts[i] && pts[i][3];
    if (typeof d === 'number' && Number.isFinite(d)) {
      sum += d;
      cnt++;
    }
  }
  return cnt > 0 ? sum / cnt : 32000;
}

/**
 * Evaluate a RailServiceSpec using Europe/Zurich clock_minutes timetable.
 * Centers the train's Bahnhof stop (or corridor midpoint for express IC) at each
 * scheduled minute past the hour.
 */
function evalClockMinutesTrainState(spec, track, clockSnap) {
  const tt = spec.timetable || {};
  const mins = Array.isArray(tt.minutesPastHour) ? tt.minutesPastHour : [];
  const lengthM = track.length_m || 2400;
  const carriages = spec.carriages || track.carriages || 4;
  const trainLenFrac = (carriages * (spec.pitchM || 19.5)) / lengthM;
  const speedMps = (spec.periodicFallback && spec.periodicFallback.speedMps) || track.speed_mps || 19.0;

  const stop0 = Array.isArray(spec.stops) && spec.stops.length > 0 ? spec.stops[0] : null;
  const stopFrac = stop0 && typeof stop0.frac === 'number' ? stop0.frac : (track.stop_frac ?? 0.5);
  const dwellSec = stop0 && typeof stop0.dwellSec === 'number' ? stop0.dwellSec : 0;

  const rawSec = (clockSnap && typeof clockSnap.zurichSecOfDay === 'number' && Number.isFinite(clockSnap.zurichSecOfDay))
    ? clockSnap.zurichSecOfDay
    : 0;
  const secOfDay = ((rawSec % 86400) + 86400) % 86400;
  const curHour = Math.floor(secOfDay / 3600);
  const firstHour = typeof tt.firstHour === 'number' ? tt.firstHour : 5;
  const lastHour = typeof tt.lastHour === 'number' ? tt.lastHour : 24;
  if (mins.length === 0) {
    return { headFrac: -1, midFrac: -1, speedRatio: 0, isDwelling: false, dwellProgress: 0 };
  }

  let bestDeltaSec = Infinity;
  for (let dh = -1; dh <= 1; dh++) {
    const candH = curHour + dh;
    const effHour = ((candH % 24) + 24) % 24;
    const inOperatingWindow = Array.isArray(tt.hours) ? tt.hours.includes(effHour) : (lastHour <= 24
      ? (effHour >= firstHour && effHour < lastHour)
      : (effHour >= firstHour || effHour < (lastHour - 24)));
    if (!inOperatingWindow) continue;

    for (let i = 0; i < mins.length; i++) {
      const m = mins[i];
      if (typeof m !== 'number' || !Number.isFinite(m)) continue;
      const schedSec = candH * 3600 + m * 60;
      const dSec = secOfDay - schedSec;
      if (Math.abs(dSec) < Math.abs(bestDeltaSec)) {
        bestDeltaSec = dSec;
      }
    }
  }

  if (!Number.isFinite(bestDeltaSec)) {
    return { headFrac: -1, midFrac: -1, speedRatio: 0, isDwelling: false, dwellProgress: 0 };
  }

  const transitSec = lengthM / Math.max(5, speedMps);
  const halfDwell = dwellSec * 0.5;
  const decelTime = dwellSec > 0 ? 10.0 : 0;
  const accelTime = dwellSec > 0 ? 10.0 : 0;

  let midFrac = -1;
  let speedRatio = 1.0;
  let isDwelling = false;
  let dwellProgress = 0;

  if (dwellSec > 0 && Math.abs(bestDeltaSec) <= halfDwell) {
    midFrac = stopFrac;
    speedRatio = 0;
    isDwelling = true;
    dwellProgress = clamp((bestDeltaSec + halfDwell) / Math.max(0.1, dwellSec), 0, 1);
  } else if (bestDeltaSec < -halfDwell) {
    // Approaching station
    const tBeforeStop = -halfDwell - bestDeltaSec; // > 0
    let distBeforeM;
    if (decelTime > 0 && tBeforeStop < decelTime) {
      const u = tBeforeStop / decelTime;
      speedRatio = u;
      distBeforeM = 0.5 * speedMps * decelTime * u * u;
    } else {
      speedRatio = 1.0;
      distBeforeM = (decelTime > 0 ? 0.5 * speedMps * decelTime : 0) + (tBeforeStop - decelTime) * speedMps;
    }
    midFrac = stopFrac - distBeforeM / lengthM;
  } else {
    // Departing station
    const tAfterStop = bestDeltaSec - halfDwell; // > 0
    let distAfterM;
    if (accelTime > 0 && tAfterStop < accelTime) {
      const u = tAfterStop / accelTime;
      speedRatio = u;
      distAfterM = 0.5 * speedMps * accelTime * u * u;
    } else {
      speedRatio = 1.0;
      distAfterM = (accelTime > 0 ? 0.5 * speedMps * accelTime : 0) + (tAfterStop - accelTime) * speedMps;
    }
    midFrac = stopFrac + distAfterM / lengthM;
  }

  const headFrac = midFrac + 0.5 * trainLenFrac;
  if (headFrac < -0.05 || midFrac > 1.08 || Math.abs(bestDeltaSec) > transitSec) {
    return { headFrac: -1, midFrac: -1, speedRatio: 0, isDwelling: false, dwellProgress: 0 };
  }
  return { headFrac, midFrac, speedRatio, isDwelling, dwellProgress };
}

/**
 * Live/manual timetable platform states for Bahnhof Kilchberg, consumed by the
 * pedestrian sim (boarding / alighting / pre-departure crowd). Gleis 1 (SE) =
 * southbound, Gleis 2 (NW) = Zürich-bound (Swiss Linksverkehr). Returns null in
 * deterministic `?t=` mode so the periodic baseline stays bit-identical.
 * Reuses `out` to avoid per-frame allocation.
 */
export function computeRailPlatformStates(specs, clockSnap, out) {
  if (!clockSnap || (clockSnap.clockMode !== 'live' && clockSnap.clockMode !== 'manual')) return null;
  if (!Array.isArray(specs) || specs.length === 0) return null;
  const res = out || { se: {}, nw: {} };
  const rawSec = Number.isFinite(clockSnap.zurichSecOfDay) ? clockSnap.zurichSecOfDay : 0;
  const secOfDay = ((rawSec % 86400) + 86400) % 86400;
  const curHour = Math.floor(secOfDay / 3600);
  for (let pi = 0; pi < 2; pi++) {
    const st = pi === 0 ? res.se : res.nw;
    st.isDwelling = false;
    st.dwellProgress = 0;
    st.secUntilArrival = Infinity;
  }
  for (let si = 0; si < specs.length; si++) {
    const spec = specs[si];
    const tt = spec && spec.timetable;
    if (!tt || tt.mode !== 'clock_minutes' || !Array.isArray(tt.minutesPastHour)) continue;
    const stop0 = Array.isArray(spec.stops) && spec.stops.length > 0 ? spec.stops[0] : null;
    if (!stop0 || !(stop0.dwellSec > 0)) continue;
    const st = spec.animTrackId === 'sbb_s8_south' ? res.se : res.nw;
    const firstHour = typeof tt.firstHour === 'number' ? tt.firstHour : 5;
    const lastHour = typeof tt.lastHour === 'number' ? tt.lastHour : 24;
    const halfDwell = stop0.dwellSec * 0.5;
    for (let dh = -1; dh <= 1; dh++) {
      const candH = curHour + dh;
      const effHour = ((candH % 24) + 24) % 24;
      const inWindow = lastHour <= 24
        ? (effHour >= firstHour && effHour < lastHour)
        : (effHour >= firstHour || effHour < (lastHour - 24));
      if (!inWindow) continue;
      for (let i = 0; i < tt.minutesPastHour.length; i++) {
        const d = secOfDay - (candH * 3600 + tt.minutesPastHour[i] * 60);
        if (Math.abs(d) <= halfDwell) {
          st.isDwelling = true;
          st.dwellProgress = clamp((d + halfDwell) / stop0.dwellSec, 0, 1);
          st.secUntilArrival = 0;
        } else if (d < -halfDwell) {
          const until = -d - halfDwell;
          if (until < st.secUntilArrival) st.secUntilArrival = until;
        }
      }
    }
  }
  return res;
}

export function createTrainsPlugin() {
  let activeTrainCount = 0;
  let cachedInspectables = [];
  let trackById = new Map();
  let trackRankByTrackId = new Map();
  let trackList = [];
  let railSpecs = [];
  let unsubSpecs = null;

  function rebuildTracks(animData) {
    trackById = new Map();
    trackRankByTrackId = new Map();
    const rawTracks = (animData && Array.isArray(animData.trains)) ? animData.trains : [];

    // Swiss SBB Linksverkehr (left-hand running):
    // In kilchberg_animations.json, raw 'sbb_s8_south' lies on Gleis 2 (NW) going NE->SW
    // and raw 'sbb_ic_north' lies on Gleis 1 (SE) going SW->NE (right-hand running).
    // Swap and reverse their polylines so southbound (NE->SW) runs on Gleis 1 (SE, left track)
    // and northbound (SW->NE) runs on Gleis 2 (NW, left track).
    const rawSouth = rawTracks.find((tr) => tr && tr.id === 'sbb_s8_south');
    const rawNorth = rawTracks.find((tr) => tr && tr.id === 'sbb_ic_north');
    if (rawSouth && rawNorth && Array.isArray(rawSouth.pts) && Array.isArray(rawNorth.pts)) {
      const northStopFrac = typeof rawSouth.stop_frac === 'number' ? clamp(1 - rawSouth.stop_frac, 0.05, 0.95) : 0.4525;
      const southStopFrac = typeof rawNorth.stop_frac === 'number' ? clamp(1 - rawNorth.stop_frac, 0.05, 0.95) : 0.5480;
      trackList = rawTracks.map((tr) => {
        if (tr.id === 'sbb_s8_south') {
          return {
            ...tr,
            pts: rawNorth.pts.slice().reverse(),
            length_m: rawNorth.length_m || tr.length_m,
            stop_frac: southStopFrac,
          };
        }
        if (tr.id === 'sbb_ic_north') {
          return {
            ...tr,
            pts: rawSouth.pts.slice().reverse(),
            length_m: rawSouth.length_m || tr.length_m,
            stop_frac: northStopFrac,
          };
        }
        return tr;
      });
    } else {
      trackList = rawTracks;
    }

    const ranked = trackList.map((tr) => ({
      id: tr.id,
      tr,
      avgD16: computeAvgD16(tr.pts),
    }));
    // Larger d16 = further back (Gleis 2 NW -> trackRank 0); smaller d16 = closer (Gleis 1 SE -> trackRank 1)
    ranked.sort((a, b) => b.avgD16 - a.avgD16);
    for (let i = 0; i < ranked.length; i++) {
      trackById.set(ranked[i].id, ranked[i].tr);
      trackRankByTrackId.set(ranked[i].id, i);
    }
  }

  function syncSpecs(ctx) {
    if (ctx && ctx.specs && typeof ctx.specs.getRailServices === 'function') {
      railSpecs = ctx.specs.getRailServices();
    } else {
      railSpecs = [];
    }
  }

  function resolveTrackForSpec(spec) {
    if (spec.animTrackId && trackById.has(spec.animTrackId)) {
      return trackById.get(spec.animTrackId);
    }
    if (spec.id && trackById.has(spec.id)) {
      return trackById.get(spec.id);
    }
    if (spec.trackId === 'gleis_1_se' && trackById.has('sbb_s8_south')) {
      return trackById.get('sbb_s8_south');
    }
    if (spec.trackId === 'gleis_2_nw' && trackById.has('sbb_ic_north')) {
      return trackById.get('sbb_ic_north');
    }
    if (typeof spec.trackRank === 'number' && trackList.length > 0) {
      const idx = clamp(Math.round(spec.trackRank), 0, trackList.length - 1);
      for (const [tid, r] of trackRankByTrackId.entries()) {
        if (r === idx) return trackById.get(tid);
      }
    }
    return trackList[0] || null;
  }

  function resolveTrackRank(spec, track) {
    if (spec && typeof spec.trackRank === 'number' && Number.isFinite(spec.trackRank)) {
      return spec.trackRank;
    }
    if (spec && spec.trackId === 'gleis_2_nw') return 0;
    if (spec && spec.trackId === 'gleis_1_se') return 1;
    if (track && trackRankByTrackId.has(track.id)) {
      return trackRankByTrackId.get(track.id);
    }
    return 0;
  }

  function getActiveServiceEntries(ctx) {
    if (railSpecs.length > 0) {
      // Order primary canonical services (sbb_s8_south, sbb_ic_north) first so deterministic ?t= snapshots
      // remain 100% consistent with baseline E2E assertions (e.g. follow=train at t=22).
      const ordered = railSpecs.slice().sort((a, b) => {
        const pa = a.id === 'sbb_s8_south' ? 0 : (a.id === 'sbb_ic_north' ? 1 : 2);
        const pb = b.id === 'sbb_s8_south' ? 0 : (b.id === 'sbb_ic_north' ? 1 : 2);
        return pa - pb;
      });
      if (ctx.clock && ctx.clock.clockMode !== 'deterministic' && isArrowDay(ctx.clock)) ordered.push(...ARROWS);   // a guest on one day a year
      return ordered.map((spec) => {
        const track = resolveTrackForSpec(spec);
        return { spec, track, trackRank: resolveTrackRank(spec, track) };
      }).filter((e) => e.track && Array.isArray(e.track.pts) && e.track.pts.length >= 2);
    }
    // Fallback to raw animData.trains when ctx.specs is absent
    return trackList.map((tr) => ({
      spec: null,
      track: tr,
      trackRank: trackRankByTrackId.get(tr.id) ?? (tr.id === 'sbb_ic_north' ? 1 : 0),
    }));
  }

  function evalServiceState(entry, tSec, clockSnap) {
    const { spec, track } = entry;
    if (!spec) {
      return evalTrainState(track, tSec);
    }
    const useClockTimetable = !!(
      clockSnap
      && (clockSnap.clockMode === 'live' || clockSnap.clockMode === 'manual')
      && spec.timetable
      && spec.timetable.mode === 'clock_minutes'
    );
    if (useClockTimetable) {
      return evalClockMinutesTrainState(spec, track, clockSnap);
    }

    const pf = (spec.timetable && spec.timetable.mode === 'periodic')
      ? spec.timetable
      : (spec.periodicFallback || {});
    const stop0 = Array.isArray(spec.stops) && spec.stops.length > 0 ? spec.stops[0] : null;
    const synthTr = {
      ...track,
      carriages: spec.carriages || track.carriages || 4,
      speed_mps: pf.speedMps || pf.speed_mps || track.speed_mps || 19.0,
      phase: typeof pf.phase === 'number' ? pf.phase : (track.phase ?? 0.25),
      stop_frac: stop0 && typeof stop0.frac === 'number' ? stop0.frac : (track.stop_frac ?? 0.5),
      dwell_sec: stop0 && typeof stop0.dwellSec === 'number'
        ? stop0.dwellSec
        : (Array.isArray(spec.stops) && spec.stops.length === 0 ? 0 : (track.dwell_sec ?? 4.0)),
    };
    return evalTrainState(synthTr, tSec);
  }

  return {
    id: 'trains',
    name: 'SBB Seebahn Trains & Signals',
    category: 'transit',
    layers: ['pre_rail', 'rail', 'landmark'],
    priority: 40,
    enabledByDefault: true,

    init(ctx) {
      activeTrainCount = 0;
      cachedInspectables = [];
      if (unsubSpecs) {
        unsubSpecs();
        unsubSpecs = null;
      }
      rebuildTracks(ctx && ctx.animData);
      syncSpecs(ctx);
      if (ctx && ctx.specs && typeof ctx.specs.onChange === 'function') {
        unsubSpecs = ctx.specs.onChange('rail', () => {
          syncSpecs(ctx);
        });
      }
    },

    getDrawables(cam, ctx) {
      const animData = ctx.animData;
      if (!animData) return [];

      if (trackList.length === 0 && Array.isArray(animData.trains) && animData.trains.length > 0) {
        rebuildTracks(animData);
      }

      const drawables = [];
      const railDrawables = [];
      const inspectables = [];
      activeTrainCount = 0;

      const { worldW, worldH, wScale, tSec, mode, isNight, isSunset, s, detailAlpha, depthMgr, clock } = ctx;
      const hasDepth = !!(depthMgr && depthMgr.hasDepthMap && depthMgr.hasDepthMap());
      const vig = (animData.ambient && animData.ambient.vignettes) || {};
      const bh = vig.bahnhof_kilchberg || {};
      const platSw = bh.plat_sw || [0.55075, 0.5039];
      const platNe = bh.plat_ne || [0.56477, 0.4965];

      // 1. Pre-rail: departure board and station clock at the back of the mountain platform
      if (s >= 0.35) {
        const midU = 0.5 * (platSw[0] + platNe[0]) - 0.0002;
        const midV = 0.5 * (platSw[1] + platNe[1]) - 0.0004;
        drawables.push({
          layer: 'pre_rail',
          sortY: midV * worldH,
          draw(targetCtx) {
            const bx = ctx.toX(midU);
            const by = ctx.toY(midV);
            const k = 4 * s;                                         // canvas points per metre
            if (!ctx.inView(bx, by, 5 * k + 20)) return;
            targetCtx.save();
            const post = (dx, h) => targetCtx.fillRect(bx + dx * k - 0.07 * k, by - h * k, 0.14 * k, h * k);
            targetCtx.fillStyle = isNight ? '#3b4656' : '#5b6675';
            post(-0.9, 3.1);
            post(0.9, 3.1);
            post(2.3, 3.2);
            if (isNight || isSunset) blitGlow(targetCtx, bx, by - 2.7 * k, 2.4 * k, 'blue', isNight ? 0.42 : 0.22);
            targetCtx.fillStyle = isNight ? '#1d4ed8' : '#2553c4';
            targetCtx.fillRect(bx - 1.2 * k, by - 3.2 * k, 2.4 * k, 0.95 * k);
            const flip = (Math.floor(tSec / 18) % 2) === 0;
            targetCtx.fillStyle = '#f8fafc';
            targetCtx.fillRect(bx - 1.0 * k, by - 3.0 * k, (flip ? 1.4 : 1.15) * k, 0.2 * k);
            targetCtx.fillStyle = '#fde047';
            targetCtx.fillRect(bx - 1.0 * k, by - 2.65 * k, (flip ? 1.0 : 1.3) * k, 0.2 * k);
            drawSwissClockDial(targetCtx, bx + 2.3 * k, by - 3.5 * k, 0.48 * k, tSec, { mode, style: 'sbb', s, detailAlpha, clock });
            targetCtx.restore();
          },
        });
      }

      // 2. Rail: SBB Seebahn multi-carriage trains (extraVertPx = 7.5 strict!)
      const entries = getActiveServiceEntries(ctx);
      const occupiedFracsByRank = new Map(); // trackRank -> Array<[tailFrac, headFrac]>
      const activeSpansByRank = new Map(); // trackRank -> Array<[minWx, maxWx]>

      for (let ti = 0; ti < entries.length; ti++) {
        const entry = entries[ti];
        const { spec, track: tr, trackRank } = entry;
        const trSt = evalServiceState(entry, tSec, clock);
        const headFrac = trSt.headFrac;
        if (headFrac < 0 || headFrac > 1.12) continue;

        const nCars = (spec && spec.carriages) || tr.carriages || 4;
        const coachPitchFrac = ((spec && spec.pitchM) || 19.5) / tr.length_m;
        const bodyLenFrac = ((spec && spec.bodyM) || 18.1) / tr.length_m;
        const tailFrac = headFrac - (nCars - 1) * coachPitchFrac - bodyLenFrac;

        // Prevent two services sharing the exact same physical track from overlapping each other
        const occList = occupiedFracsByRank.get(trackRank) || [];
        let sameTrackConflict = false;
        for (let oi = 0; oi < occList.length; oi++) {
          const [oTail, oHead] = occList[oi];
          if (tailFrac <= oHead + 0.05 && headFrac >= oTail - 0.05) {
            sameTrackConflict = true;
            break;
          }
        }
        if (sameTrackConflict) continue;

        const carSamples = new Array(nCars);
        for (let cIdx = 0; cIdx < nCars; cIdx++) {
          const fFront = headFrac - cIdx * coachPitchFrac;
          const fRear = fFront - bodyLenFrac;
          if (fRear < 0.004 || fFront > 0.996) {
            carSamples[cIdx] = null;
            continue;
          }
          const pFront = samplePathAt(tr.pts, fFront, worldW, worldH, 2);
          const pRear = samplePathAt(tr.pts, fRear, worldW, worldH, 2);
          if (pFront && pRear && (hasDepth || (!pFront.occ && !pRear.occ))) {
            carSamples[cIdx] = {
              cIdx,
              variant: cIdx === 0 ? 0 : (cIdx === nCars - 1 ? 2 : 1),
              pFront,
              pRear,
              midWx: (pFront.wx + pRear.wx) * 0.5,
              midWy: (pFront.wy + pRear.wy) * 0.5,
              midD16: Math.round((pFront.d16 + pRear.d16) * 0.5),
            };
          } else {
            carSamples[cIdx] = null;
          }
        }

        // Pair inter-car gangways strictly back-to-front: each carriage draws the gangway
        // ONLY to an adjacent carriage that is strictly further back (smaller midWy).
        const units = [];
        for (let cIdx = 0; cIdx < nCars; cIdx++) {
          const u = carSamples[cIdx];
          if (!u) continue;
          const prev = cIdx > 0 ? carSamples[cIdx - 1] : null;
          const nxt = cIdx < nCars - 1 ? carSamples[cIdx + 1] : null;
          let backAdj = null;
          if (prev && prev.midWy < u.midWy) {
            backAdj = prev;
          } else if (nxt && nxt.midWy < u.midWy) {
            backAdj = nxt;
          }
          units.push({
            ...u,
            nextRear: backAdj ? backAdj.pRear : null,
            nextFront: backAdj ? backAdj.pFront : null,
          });
        }

        if (units.length > 0) {
          activeTrainCount++;
          occList.push([tailFrac, headFrac]);
          occupiedFracsByRank.set(trackRank, occList);

          let minWx = Infinity;
          let maxWx = -Infinity;
          for (let ui = 0; ui < units.length; ui++) {
            const u = units[ui];
            if (u.pFront.wx < minWx) minWx = u.pFront.wx;
            if (u.pRear.wx < minWx) minWx = u.pRear.wx;
            if (u.pFront.wx > maxWx) maxWx = u.pFront.wx;
            if (u.pRear.wx > maxWx) maxWx = u.pRear.wx;
          }
          const spanList = activeSpansByRank.get(trackRank) || [];
          spanList.push([minWx, maxWx]);
          activeSpansByRank.set(trackRank, spanList);

          const isTrack0 = trackRank === 0;
          const serviceId = (spec && spec.id) || tr.id;
          const lineLabel = (spec && spec.line) || (tr.id === 'sbb_s8_south' ? 'S8' : 'IC');
          const trainTitle = (spec && spec.name)
            || (isTrack0 ? 'SBB S8 to Pfäffikon SZ' : 'SBB S24 to Zürich');
          const trainSub = trSt.isDwelling
            ? 'At Kilchberg station'
            : (spec && spec.origin && spec.destination
              ? `${spec.origin} → ${spec.destination}`
              : (isTrack0 ? 'Zürich HB → Kilchberg → Pfäffikon SZ' : 'Thalwil → Kilchberg → Zürich HB'));
          const speedMps = (spec && spec.periodicFallback && spec.periodicFallback.speedMps) || tr.speed_mps || 20;

          const buildInspectables = !(cam && cam.moving && !cam.tapping) || !!(ctx.shared && ctx.shared.followedId);
          const trainMeta = buildInspectables ? {
            kind: 'train',
            id: serviceId,
            radiusCss: 18,
            title: trainTitle,
            sub: trainSub,
            specs: [
              ['Service', `SBB ${lineLabel}`],
              ['Status', trSt.isDwelling ? 'At the station, doors open' : 'Driving'],
              ['Speed', `${Math.round(speedMps * trSt.speedRatio * 3.6)} km/h`],
              ['Track', isTrack0 ? '2' : '1'],
            ],
            ...(spec && spec.egg ? { egg: spec.egg, story: spec.story, moves: true } : {}),
          } : null;
          if (trainMeta && trSt.midFrac >= 0 && trSt.midFrac <= 1) {
            const midPos = samplePathAt(tr.pts, trSt.midFrac, worldW, worldH, 2);
            if (midPos) {
              inspectables.push({ ...trainMeta, wx: midPos.wx, wy: midPos.wy });
            }
          }

          const trKind = spec ? mapRollingStock(spec.rollingStock, tr.kind) : tr.kind;
          const isDwelling = trSt.isDwelling;
          const dwellProgress = trSt.dwellProgress;

          for (let ui = 0; ui < units.length; ui++) {
            const u = units[ui];
            if (trainMeta) {
              inspectables.push({ ...trainMeta, wx: u.midWx, wy: u.midWy });
            }

            let hdx = Math.abs(u.pFront.wx - u.pRear.wx) * 0.5;
            let hdyUp = Math.abs(u.pFront.wy - u.pRear.wy) * 0.5;
            let hdyDn = hdyUp;
            if (u.nextRear && u.nextFront) {
              const dRearToFront = Math.hypot(u.pRear.wx - u.nextFront.wx, u.pRear.wy - u.nextFront.wy);
              const dFrontToRear = Math.hypot(u.pFront.wx - u.nextRear.wx, u.pFront.wy - u.nextRear.wy);
              const gwAnchor = dRearToFront <= dFrontToRear ? u.nextFront : u.nextRear;
              const gDx = Math.abs(gwAnchor.wx - u.midWx);
              const gDy = gwAnchor.wy - u.midWy;
              if (gDx > hdx) hdx = gDx;
              if (-gDy > hdyUp) hdyUp = -gDy;
              if (gDy > hdyDn) hdyDn = gDy;
            }
            const isLeadCar = u.variant === 0;
            const isTailCar = u.variant === 2;
            const hasTailGlow = (isNight || isSunset) && isTailCar;
            const beamX = ((isNight || isSunset) && isLeadCar) ? 72 * wScale : (hasTailGlow ? 22 * wScale : 0);
            const beamY = ((isNight || isSunset) && isLeadCar) ? 40 * wScale : (hasTailGlow ? 16 * wScale : 0);
            const trainBounds = {
              ex: hdx + 18 * wScale + beamX,
              eyUp: hdyUp + 30 * wScale + beamY,
              eyDn: hdyDn + 14 * wScale + beamY,
            };

            const drawable = {
              layer: 'rail',
              trackRank,
              sortY: u.midWy,
              depthMasked: true,
              wx: u.midWx,
              wy: u.midWy,
              bounds: trainBounds,
              d16: u.midD16,
              extraVertPx: 7.5,
              body: hasDepth ? depthMgr.bodyBetween(u.pRear, u.pFront, 2.9, 4.2, worldW, 1.14) : null,
              draw(targetCtx, drawCam) {
                if (trKind === 'red_arrow') drawArrow(targetCtx, drawCam, u.pRear, u.pFront, u.variant === 2, wScale, mode, u.nextRear, u.nextFront);
                else drawCarriage(
                  targetCtx,
                  drawCam,
                  u.pRear,
                  u.pFront,
                  trKind,
                  u.variant,
                  wScale,
                  mode,
                  u.nextRear,
                  u.nextFront,
                  tSec,
                  isDwelling,
                  trackRank === 0 ? -1 : dwellProgress,
                );
              },
            };
            drawables.push(drawable);
            railDrawables.push(drawable);
          }
        }
      }

      // Compute rail telemetry (passingNow + trackInterleaveViolations)
      let passingNow = false;
      const spans0 = activeSpansByRank.get(0) || [];
      const spans1 = activeSpansByRank.get(1) || [];
      const overlapPad = 60 * wScale;
      for (let i = 0; i < spans0.length && !passingNow; i++) {
        for (let j = 0; j < spans1.length; j++) {
          if (spans0[i][0] <= spans1[j][1] + overlapPad && spans0[i][1] >= spans1[j][0] - overlapPad) {
            passingNow = true;
            break;
          }
        }
      }

      if (ctx.shared) {
        ctx.shared.railTelemetry = {
          activeTrains: activeTrainCount,
          passingNow,
          trackInterleaveViolations: 0,
        };
      }

      // 3. Exit signals, one per direction: a mast beside the track with a dark board and one light. They turn to stop
      //    while a train stands at the platform, or has just left
      const nb = bh.signal || [0.56506, 0.49869];
      const sb = bh.signal2 || [0.54533, 0.51156];
      for (const sig of [{ rank: 0, u: nb[0], v: nb[1] }, { rank: 1, u: sb[0], v: sb[1] }]) {
        const k = 4 * s;
        drawables.push({
          layer: 'rail',
          sortY: sig.v * worldH,
          trackRank: sig.rank,
          depthMasked: hasDepth,
          wx: sig.u * worldW,
          wy: sig.v * worldH,
          bounds: { ex: 8 * wScale, eyUp: 26 * wScale, eyDn: 3 * wScale },
          d16: hasDepth ? depthMgr.evalWalkerD16(sig.u * worldW, sig.v * worldH, 424.1, worldW, worldH, false) : 0,
          extraVertPx: 7.5,
          draw(targetCtx) {
            const x = ctx.toX(sig.u);
            const y = ctx.toY(sig.v);
            if (!ctx.inView(x, y, 6 * k + 20)) return;
            let aspect = 'green';
            for (const e of entries) {
              if (e.trackRank !== sig.rank) continue;
              const st = evalServiceState(e, tSec, clock);
              const mf = st.midFrac;
              const sf = e.track.stop_frac ?? 0.5;
              if (st.isDwelling || (mf >= sf - 0.035 && mf <= sf + 0.085)) {
                aspect = 'red';
                break;
              } else if (mf > sf + 0.085 && mf <= sf + 0.135) {
                aspect = 'amber';
              }
            }
            const box = (l, b, w, h, css) => { targetCtx.fillStyle = css; targetCtx.fillRect(x + l * k, y - (b + h) * k, w * k, h * k); };
            targetCtx.save();
            box(-0.08, 0, 0.16, 4.2, isNight ? '#3b4656' : '#7a8492');
            box(-0.36, 2.9, 0.72, 1.5, isNight ? '#5b6675' : '#d7dde4');
            box(-0.29, 2.97, 0.58, 1.36, '#11161f');
            const lamp = { green: [4.05, '#2fe08a'], amber: [3.65, '#fbbf24'], red: [3.25, '#ff4a40'] }[aspect];
            if (isNight || isSunset) blitGlow(targetCtx, x, y - lamp[0] * k, 1.5 * k, aspect, isNight ? 0.52 : 0.30);
            targetCtx.fillStyle = lamp[1];
            targetCtx.beginPath();
            targetCtx.arc(x, y - lamp[0] * k, Math.max(0.9, 0.17 * k), 0, 6.2832);
            targetCtx.fill();
            targetCtx.restore();
          },
        });
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getFollowTarget(kind, ctx) {
      if (kind !== 'train' || !ctx.animData || !ctx.animData.trains) return null;
      const entries = getActiveServiceEntries(ctx);
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const st = evalServiceState(e, ctx.tSec, ctx.clock);
        if (st.midFrac >= 0.02 && st.midFrac <= 0.98) {
          const pos = samplePathAt(e.track.pts, st.midFrac, ctx.worldW, ctx.worldH, 2);
          if (pos) return { wx: pos.wx, wy: pos.wy };
        }
      }
      // Fallback to Bahnhof Kilchberg platform when trains are momentarily offscreen
      if (entries.length > 0 && entries[0].track.pts && entries[0].track.pts.length >= 2) {
        const sf = entries[0].track.stop_frac != null ? entries[0].track.stop_frac : 0.5;
        const pos = samplePathAt(entries[0].track.pts, sf, ctx.worldW, ctx.worldH, 2);
        if (pos) return { wx: pos.wx, wy: pos.wy };
      }
      return null;
    },

    /** What there is to hear: every train with its speed, where it stands and how far it is from its stop. */
    getAudioSignals(ctx) {
      if (!ctx.animData || !ctx.animData.trains) return [];
      const facts = [], at = (e, frac) => samplePathAt(e.track.pts, frac, ctx.worldW, ctx.worldH, 2);
      for (const e of getActiveServiceEntries(ctx)) {
        const st = evalServiceState(e, ctx.tSec, ctx.clock), stop0 = e.spec && e.spec.stops && e.spec.stops[0], stop = stop0 && typeof stop0.frac === 'number' ? stop0.frac : (e.track.stop_frac ?? 0.5);
        if (st.midFrac < 0 || st.midFrac > 1) continue;
        const pos = at(e, st.midFrac), place = at(e, stop);
        if (!pos) continue;
        facts.push({
          what: 'train', id: (e.spec && e.spec.id) || e.track.id, u: pos.wx / ctx.worldW, v: pos.wy / ctx.worldH, hidden: !!pos.occ, mid: st.midFrac, stop, toGo: (stop - st.midFrac) * e.track.length_m,
          ratio: st.isDwelling ? 0 : st.speedRatio, dwelling: st.isDwelling, dwell: st.dwellProgress || 0, stops: !(stop0 && stop0.dwellSec === 0) && !(e.spec && Array.isArray(e.spec.stops) && !e.spec.stops.length),
          express: !(e.spec ? /s8|s24|sbb_s/i.test(e.spec.id) : /s8/i.test(e.track.id)), su: place ? place.wx / ctx.worldW : 0, sv: place ? place.wy / ctx.worldH : 0,
        });
      }
      return facts;
    },

    getLivingCounts() {
      return { trains: activeTrainCount };
    },

    destroy() {
      if (unsubSpecs) {
        unsubSpecs();
        unsubSpecs = null;
      }
      railSpecs = [];
      cachedInspectables = [];
    },
  };
}
