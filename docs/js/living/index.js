// Kilchberg v14 Living Layer Runtime Facade & Barrel Exports
// Wires LivingEngine + default plugins + KilchbergClock + SpecRegistry + SpatialGrid2D.

import { createLivingEngine, LAYER_ORDER } from './engine.js?v=21.0';
import { registerDefaultPlugins } from './plugins/index.js?v=21.0';
import { createKilchbergClock } from './clock.js?v=21.0';
import { createSpecRegistry, createDefaultKilchbergRegistry } from '../specs/registry.js?v=21.0';
import { createSpatialGrid } from '../sim/spatial.js?v=21.0';

export {
  createLivingEngine,
  LAYER_ORDER,
  registerDefaultPlugins,
  createKilchbergClock,
  createSpecRegistry,
  createDefaultKilchbergRegistry,
  createSpatialGrid,
};

const DEFAULT_RAIL_TELEMETRY = Object.freeze({
  activeTrains: 0,
  passingNow: false,
  trackInterleaveViolations: 0,
});

const DEFAULT_SPORTS_TELEMETRY = Object.freeze({
  tennisCourts: 0,
  soccerPitches: 0,
  maxSoccerPlayerMps: 0,
  minTennisShotSec: 0,
  maxTennisShotSec: 0,
  tennisBouncesObserved: 0,
  ballModes: [],
});

const DEFAULT_VESSEL_TELEMETRY = Object.freeze({
  activeVessels: 0,
  minPairwiseClearanceM: 0,
  collisionCount: 0,
  maxSupSpeedMps: 0,
});

function createEmptyCitizensTelemetry() {
  return {
    total: 0,
    activeOutdoor: 0,
    indoor: 0,
    offmap: 0,
    idleSkipped: 0,
    evaluatedPerFrame: 0,
    byMode: { walk: 0, bike: 0, car: 0, bus: 0, train: 0, postal: 0, sports: 0 },
    sample: () => null,
    search: () => [],
    select: () => null,
  };
}

/**
 * Bootstrap a fully wired Kilchberg v15 living runtime.
 * @param {object} [opts]
 * @param {object} [opts.specs]       Optional pre-built SpecRegistry
 * @param {object} [opts.clock]       Optional pre-built KilchbergClock
 * @param {object} [opts.clockOpts]   Options passed to createKilchbergClock()
 * @param {object} [opts.spatialGrid] Optional pre-built SpatialGrid2D
 * @param {number} [opts.initialTSec] Initial simulation time in seconds (default 0)
 */
export function createKilchbergLivingRuntime(opts = {}) {
  const safeOpts = (opts && typeof opts === 'object') ? opts : {};
  const engine = registerDefaultPlugins(createLivingEngine());
  const specs = safeOpts.specs || createDefaultKilchbergRegistry();
  const clock = safeOpts.clock || createKilchbergClock(safeOpts.clockOpts || {});
  const spatialGrid = safeOpts.spatialGrid || createSpatialGrid(16);
  const initialTSec = Number.isFinite(safeOpts.initialTSec) ? safeOpts.initialTSec : 0;
  let lastWarmupJumpNonce = -1;

  if (engine && engine._ctx) {
    engine._ctx.specs = specs;
    engine._ctx._clockSource = clock;
    if (!engine._ctx.shared || typeof engine._ctx.shared !== 'object') {
      engine._ctx.shared = {};
    }
    engine._ctx.shared.spatialGrid = spatialGrid;
    engine._ctx.clock = clock.sample(Date.now(), initialTSec);
    if (engine._ctx.clock && Number.isFinite(engine._ctx.clock.jumpNonce)) {
      lastWarmupJumpNonce = engine._ctx.clock.jumpNonce;
    }
  }

  let lastSampledTSec = initialTSec;

  function sampleClock(tSec = 0, nowEpochMs = Date.now()) {
    const safeT = Number.isFinite(tSec) ? tSec : 0;
    const safeNow = Number.isFinite(nowEpochMs) ? nowEpochMs : Date.now();
    const snap = clock.sample(safeNow, safeT);
    lastSampledTSec = safeT;
    if (engine && engine._ctx) {
      engine._ctx.clock = snap;
    }
    return snap;
  }

  function getClockSnapshot(tSec) {
    if (tSec === undefined && engine && engine._ctx && engine._ctx.clock) {
      return engine._ctx.clock;
    }
    const safeT = Number.isFinite(tSec) ? tSec : 0;
    if (
      engine
      && engine._ctx
      && engine._ctx.clock
      && engine._ctx.clock.clockMode === 'deterministic'
      && safeT === lastSampledTSec
    ) {
      return engine._ctx.clock;
    }
    return sampleClock(safeT, Date.now());
  }

  function getSpecs() {
    return specs;
  }

  function getRailTelemetry() {
    const rt = engine && engine._ctx && engine._ctx.shared && engine._ctx.shared.railTelemetry;
    if (rt && typeof rt === 'object') {
      return {
        activeTrains: Number(rt.activeTrains) || 0,
        passingNow: Boolean(rt.passingNow),
        trackInterleaveViolations: Number(rt.trackInterleaveViolations) || 0,
      };
    }
    return { ...DEFAULT_RAIL_TELEMETRY };
  }

  function getSportsTelemetry() {
    const sSim = engine && engine._ctx && engine._ctx.shared && engine._ctx.shared.sportsSim;
    if (sSim && typeof sSim.getTelemetry === 'function') {
      const raw = sSim.getTelemetry();
      const rawModes = raw && raw.ballModes;
      const ballModes = Array.isArray(rawModes)
        ? rawModes.slice()
        : (rawModes && typeof rawModes === 'object' ? Object.values(rawModes) : []);
      return {
        ...DEFAULT_SPORTS_TELEMETRY,
        ...raw,
        ballModes,
      };
    }
    return { ...DEFAULT_SPORTS_TELEMETRY, ballModes: [] };
  }

  function getVesselTelemetry() {
    const vSim = engine && engine._ctx && engine._ctx.shared && engine._ctx.shared.vesselSim;
    if (vSim && typeof vSim.getTelemetry === 'function') {
      return vSim.getTelemetry();
    }
    return { ...DEFAULT_VESSEL_TELEMETRY };
  }

  function getCitizensTelemetry() {
    const shared = engine && engine._ctx && engine._ctx.shared;
    if (shared && shared.citizenSim && typeof shared.citizenSim.getTelemetry === 'function') {
      return shared.citizenSim.getTelemetry();
    }
    if (shared && shared.citizensTelemetry && typeof shared.citizensTelemetry === 'object') {
      return shared.citizensTelemetry;
    }
    return createEmptyCitizensTelemetry();
  }

  function getBusTelemetry() {
    const shared = engine && engine._ctx && engine._ctx.shared;
    if (shared && Array.isArray(shared.busTelemetry)) {
      return shared.busTelemetry;
    }
    if (shared && shared.trafficSim && typeof shared.trafficSim.getBusTelemetry === 'function') {
      return shared.trafficSim.getBusTelemetry();
    }
    return [];
  }

  function getPostalTelemetry() {
    const shared = engine && engine._ctx && engine._ctx.shared;
    if (shared && Array.isArray(shared.postalTelemetry)) {
      return shared.postalTelemetry;
    }
    if (shared && shared.trafficSim && typeof shared.trafficSim.getPostalTelemetry === 'function') {
      return shared.trafficSim.getPostalTelemetry();
    }
    return [];
  }

  /**
   * Deterministically warm up coupled simulations (pedestrians <-> traffic) in 0.5 s steps
   * up to targetTSec so crosswalk yielding and vehicle/pedestrian avoidance co-evolve cleanly.
   * Uses instant analytical seek when in manual time-travel mode, after a jumpNonce change,
   * or when warmupOpts.analytical === true.
   */
  function warmupToTime(targetTSec, mode, warmupOpts = {}) {
    const safeTarget = Number.isFinite(targetTSec) ? Math.max(0, targetTSec) : 0;
    const snap = clock && typeof clock.sample === 'function' ? clock.sample(Date.now(), safeTarget) : null;
    const curJumpNonce = (snap && Number.isFinite(snap.jumpNonce)) ? snap.jumpNonce : lastWarmupJumpNonce;
    const jumpChanged = lastWarmupJumpNonce >= 0 && curJumpNonce !== lastWarmupJumpNonce;
    lastWarmupJumpNonce = curJumpNonce;

    const isManual = !!(
      (snap && snap.clockMode === 'manual')
      || (clock && typeof clock.getMode === 'function' && clock.getMode() === 'manual')
    );
    const useAnalytical = !!(isManual || jumpChanged || (warmupOpts && warmupOpts.analytical === true));

    if (useAnalytical) {
      engine.update(safeTarget, 0.016, mode);
      return;
    }

    const stepSec = 0.5;
    if (safeTarget > stepSec) {
      const startSec = safeTarget > 120 ? (safeTarget - 30) : stepSec;
      if (engine._ctx && engine._ctx.shared) engine._ctx.shared.warming = true;      // the town goes straight to the last moment
      for (let t = startSec; t < safeTarget - 1e-6; t += stepSec) {
        engine.update(t, stepSec, mode);
      }
      if (engine._ctx && engine._ctx.shared) engine._ctx.shared.warming = false;
    }
    engine.update(safeTarget, 0.016, mode);
  }

  return {
    engine,
    clock,
    specs,
    spatialGrid,
    warmupToTime,
    sampleClock,
    getClockSnapshot,
    getSpecs,
    getRailTelemetry,
    getSportsTelemetry,
    getVesselTelemetry,
    getCitizensTelemetry,
    getBusTelemetry,
    getPostalTelemetry,
  };
}
