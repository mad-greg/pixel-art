/**
 * Traffic, ZVV Buses & Cyclists Plugin (Kilchberg v13.0).
 *
 * Thin adapter wrapping docs/js/sim/traffic.js (createTrafficSim) UNCHANGED so all
 * IDM physics, bumper non-overlap clamps, crosswalk yielding, and ?t= determinism
 * remain 100% intact.
 *
 * Preserves strict per-class extraVertPx:
 *   - ZVV buses (161 articulated & 165 rigid): 6.5 (opaque roofs!)
 *   - Cars & Swiss delivery vans: 3.0
 *   - Cyclists & fallback crosswalk walkers: 2.0
 */

import { createTrafficSim } from '../../sim/traffic.js?v=20.0';
import { formatRoadName } from '../../sim/schedule.js?v=20.0';
import {
  draw3DArticulatedBus,
  draw3DBus,
  draw3DCar,
  draw3DCyclist,
  fillPoly,
  makeScreenIsoBasis,
  shadeHex,
} from '../../render/vehicles.js?v=20.0';
import { drawMiniPerson } from '../draw.js?v=20.0';

const CW_COATS = ['#c53030', '#2b6cb0', '#2f855a', '#d69e2e', '#6b46c1', '#dd6b20'];
const CW_HAIRS = ['#2d241c', '#5c4028', '#8a6842', '#3a3430', '#b89458'];
const LOD_CAR_COLS = ['#e2e8f0', '#cbd5e1', '#94a3b8', '#475569', '#dc2626', '#2563eb', '#1e293b', '#f59e0b'];
const TRUCK_LIVERIES = Object.freeze([
  { box: '#f4f6f9', stripe: '#dc2626', cab: '#e2e8f0' }, // Crisp Swiss white + red stripe
  { box: '#e2e8f0', stripe: '#2563eb', cab: '#cbd5e1' }, // Silver-grey + blue logistics stripe
  { box: '#1d4ed8', stripe: '#f8fafc', cab: '#1e3a8a' }, // Swiss logistics blue
  { box: '#c81e1e', stripe: '#f8fafc', cab: '#991b1b' }, // Swiss cargo red
  { box: '#15803d', stripe: '#facc15', cab: '#166534' }, // Alpine green logistics
]);

/**
 * Draw a 3D isometric Swiss LKW / box semi-truck (length ~11.2 m) with ground shadow,
 * tractor cab, tinted windshield, roof wind deflector, logistics box trailer, wheels,
 * and sunset/night headlight cones & red taillights.
 */
function draw3DTruck(targetCtx, cam, pos, colorIdx, wScale, mode, _tSec = 0, signals = null) {
  const b = makeScreenIsoBasis(cam, pos.wx, pos.wy, pos.tx, pos.ty, wScale);
  const { proj, dirShade, s } = b;
  if (s < 0.25) return;
  if (b.cx < -80 || b.cx > cam.width + 80 || b.cy < -80 || b.cy > cam.height + 80) return;

  const isNight = mode === 'night';
  const isSunset = mode === 'sunset';
  const liv = TRUCK_LIVERIES[Math.abs(colorIdx || 0) % TRUCK_LIVERIES.length];

  const hl = 19.5;
  const hw = 4.9;
  const zBot = 1.6;
  const zBoxBot = 2.6;
  const zBoxTop = 12.6;
  const zCabTop = 11.4;
  const sideSign = b.ry >= 0 ? 1 : -1;
  const frontVis = b.ty >= 0;
  const endSign = frontVis ? 1 : -1;
  const sideShade = dirShade(0, sideSign);
  const endShade = dirShade(endSign, 0);
  const outlineCol = isNight ? 'rgba(10,16,28,0.88)' : 'rgba(26,30,38,0.74)';
  const lw = Math.max(0.7, Math.min(1.4, s * 0.45));

  // 1. 2-tier grounded truck shadow: solar cast shadow (fair day/sunset) + tight chassis/tire contact AO
  const isOvercast = !!(signals && signals.overcast);
  if (!isNight && !isOvercast) {
    const shOffX = 3.1 * s;
    const shOffY = 2.3 * s;
    const p0 = proj(hl + 1.2, -hw - 0.8, 0);
    const p1 = proj(hl + 1.2, hw + 0.8, 0);
    const p2 = proj(-hl - 1.2, hw + 0.8, 0);
    const p3 = proj(-hl - 1.2, -hw - 0.8, 0);
    fillPoly(targetCtx, [
      [p0[0] + shOffX, p0[1] + shOffY],
      [p1[0] + shOffX, p1[1] + shOffY],
      [p2[0] + shOffX, p2[1] + shOffY],
      [p3[0] + shOffX, p3[1] + shOffY],
    ], isSunset ? 'rgba(14, 18, 30, 0.24)' : 'rgba(18, 24, 34, 0.34)');
  }
  {
    const cOff = 0.4 * s;
    const c0 = proj(hl + 0.3, -hw - 0.2, 0);
    const c1 = proj(hl + 0.3, hw + 0.2, 0);
    const c2 = proj(-hl - 0.3, hw + 0.2, 0);
    const c3 = proj(-hl - 0.3, -hw - 0.2, 0);
    fillPoly(targetCtx, [
      [c0[0] + cOff, c0[1] + cOff],
      [c1[0] + cOff, c1[1] + cOff],
      [c2[0] + cOff, c2[1] + cOff],
      [c3[0] + cOff, c3[1] + cOff],
    ], isNight ? 'rgba(6, 10, 20, 0.62)' : 'rgba(12, 16, 24, 0.52)');
  }

  // 2. Dark chassis & tires under trailer + tractor
  const tireCol = shadeHex('#1f2937', 0.85, mode);
  fillPoly(targetCtx, [
    proj(-hl + 1.0, sideSign * hw, 0.5),
    proj(hl - 1.0, sideSign * hw, 0.5),
    proj(hl - 1.0, sideSign * hw, zBoxBot),
    proj(-hl + 1.0, sideSign * hw, zBoxBot),
  ], tireCol);
  const wheelL = [-14.5, -9.5, 4.5, 14.5];
  for (let wi = 0; wi < wheelL.length; wi++) {
    const wl = wheelL[wi];
    fillPoly(targetCtx, [
      proj(wl - 1.6, sideSign * (hw + 0.15), 0.2),
      proj(wl + 1.6, sideSign * (hw + 0.15), 0.2),
      proj(wl + 1.6, sideSign * (hw + 0.15), 2.5),
      proj(wl - 1.6, sideSign * (hw + 0.15), 2.5),
    ], shadeHex('#111827', 0.9, mode));
  }

  // 3. Draw rear-to-front or front-to-rear depending on camera facing
  const drawTrailer = () => {
    const tL0 = -hl;
    const tL1 = 8.4;
    // Trailer visible side
    fillPoly(targetCtx, [
      proj(tL0, sideSign * hw, zBoxBot),
      proj(tL1, sideSign * hw, zBoxBot),
      proj(tL1, sideSign * hw, zBoxTop),
      proj(tL0, sideSign * hw, zBoxTop),
    ], shadeHex(liv.box, sideShade * 0.95, mode), outlineCol, lw);
    // Swiss logistics side accent stripe
    fillPoly(targetCtx, [
      proj(tL0 + 1.2, sideSign * (hw + 0.05), 6.2),
      proj(tL1 - 1.2, sideSign * (hw + 0.05), 6.2),
      proj(tL1 - 1.2, sideSign * (hw + 0.05), 8.2),
      proj(tL0 + 1.2, sideSign * (hw + 0.05), 8.2),
    ], shadeHex(liv.stripe, sideShade * 0.98, mode));
    // Trailer visible end (rear doors if facing rear, bulkhead if facing front)
    const tEndL = frontVis ? tL1 : tL0;
    fillPoly(targetCtx, [
      proj(tEndL, -hw, zBoxBot),
      proj(tEndL, hw, zBoxBot),
      proj(tEndL, hw, zBoxTop),
      proj(tEndL, -hw, zBoxTop),
    ], shadeHex(liv.box, endShade * 0.88, mode), outlineCol, lw);
    // Trailer roof
    fillPoly(targetCtx, [
      proj(tL0, -hw, zBoxTop),
      proj(tL1, -hw, zBoxTop),
      proj(tL1, hw, zBoxTop),
      proj(tL0, hw, zBoxTop),
    ], shadeHex('#f8fafc', 1.04, mode), outlineCol, lw * 0.8);
  };

  const drawCab = () => {
    const cL0 = 9.4;
    const cL1 = hl;
    const cw = hw * 0.95;
    // Cab visible side
    fillPoly(targetCtx, [
      proj(cL0, sideSign * cw, zBot),
      proj(cL1, sideSign * cw, zBot),
      proj(cL1 - 0.5, sideSign * cw, zCabTop),
      proj(cL0, sideSign * cw, zCabTop),
    ], shadeHex(liv.cab, sideShade * 0.94, mode), outlineCol, lw);
    // Side cab window
    fillPoly(targetCtx, [
      proj(cL0 + 2.2, sideSign * (cw + 0.06), 6.4),
      proj(cL1 - 1.0, sideSign * (cw + 0.06), 6.4),
      proj(cL1 - 1.4, sideSign * (cw + 0.06), 10.2),
      proj(cL0 + 2.2, sideSign * (cw + 0.06), 10.2),
    ], isNight ? '#1e293b' : '#334155');
    // Cab front/rear end
    const cEndL = frontVis ? cL1 : cL0;
    fillPoly(targetCtx, [
      proj(cEndL, -cw, zBot),
      proj(cEndL, cw, zBot),
      proj(cEndL - (frontVis ? 0.5 : 0), cw, zCabTop),
      proj(cEndL - (frontVis ? 0.5 : 0), -cw, zCabTop),
    ], shadeHex(liv.cab, endShade * 0.92, mode), outlineCol, lw);
    if (frontVis) {
      // Tinted front windshield
      fillPoly(targetCtx, [
        proj(cL1 - 0.15, -cw * 0.84, 6.2),
        proj(cL1 - 0.15, cw * 0.84, 6.2),
        proj(cL1 - 0.45, cw * 0.80, 10.3),
        proj(cL1 - 0.45, -cw * 0.80, 10.3),
      ], isNight ? '#1e293b' : '#475569');
      // Dark radiator grille
      fillPoly(targetCtx, [
        proj(cL1 + 0.05, -cw * 0.72, 2.5),
        proj(cL1 + 0.05, cw * 0.72, 2.5),
        proj(cL1 + 0.05, cw * 0.72, 5.2),
        proj(cL1 + 0.05, -cw * 0.72, 5.2),
      ], shadeHex('#1f2937', endShade, mode));
    }
    // Cab roof + aerodynamic wind deflector
    fillPoly(targetCtx, [
      proj(cL0, -cw, zCabTop),
      proj(cL1 - 0.5, -cw, zCabTop),
      proj(cL1 - 0.5, cw, zCabTop),
      proj(cL0, cw, zCabTop),
    ], shadeHex(liv.cab, 1.06, mode), outlineCol, lw * 0.8);
    fillPoly(targetCtx, [
      proj(cL0, -cw * 0.88, zBoxTop),
      proj(cL0 + 3.8, -cw * 0.82, zCabTop),
      proj(cL0 + 3.8, cw * 0.82, zCabTop),
      proj(cL0, cw * 0.88, zBoxTop),
    ], shadeHex('#f1f5f9', 1.02, mode));
  };

  if (frontVis) {
    drawTrailer();
    drawCab();
  } else {
    drawCab();
    drawTrailer();
  }

  // 4. Sunset / Night headlights & red taillights
  const braking = !!(signals && signals.braking);
  if (isNight || isSunset) {
    const dim = (signals && typeof signals.headlightDim === 'number') ? signals.headlightDim : 1.0;
    const beamA = (isNight ? 0.24 : 0.14) * dim;
    const beamLen = isNight ? 28.0 : 18.0;
    fillPoly(targetCtx, [
      proj(hl, -hw * 0.75, 1.8),
      proj(hl, hw * 0.75, 1.8),
      proj(hl + beamLen, hw * 1.9, 0.2),
      proj(hl + beamLen, -hw * 1.9, 0.2),
    ], `rgba(255, 245, 200, ${beamA.toFixed(3)})`);

    const hlL = proj(hl + 0.2, -hw * 0.7, 2.8);
    const hlR = proj(hl + 0.2, hw * 0.7, 2.8);
    const hSz = Math.max(1.5, 1.2 * s);
    targetCtx.fillStyle = '#fef9c3';
    targetCtx.fillRect(hlL[0] - hSz * 0.5, hlL[1] - hSz * 0.5, hSz, hSz);
    targetCtx.fillRect(hlR[0] - hSz * 0.5, hlR[1] - hSz * 0.5, hSz, hSz);
  }
  if (isNight || isSunset || braking) {
    const tlL = proj(-hl - 0.2, -hw * 0.72, 3.0);
    const tlR = proj(-hl - 0.2, hw * 0.72, 3.0);
    const tSz = Math.max(1.5, (braking ? 1.5 : 1.1) * s);
    targetCtx.fillStyle = braking ? '#ff2424' : '#ef4444';
    targetCtx.fillRect(tlL[0] - tSz * 0.5, tlL[1] - tSz * 0.5, tSz, tSz);
    targetCtx.fillRect(tlR[0] - tSz * 0.5, tlR[1] - tSz * 0.5, tSz, tSz);
  }
}

/**
 * Draw a 3D isometric Swiss Post 3-wheel electric letter scooter (KYBURZ DXP)
 * with yellow rear mail cargo box, red Die Post stripe, and postman rider.
 */
function draw3DPostalScooter(targetCtx, cam, pos, wScale, mode, tSec = 0, signals = null) {
  const b = makeScreenIsoBasis(cam, pos.wx, pos.wy, pos.tx, pos.ty, wScale);
  const { proj, dirShade, s } = b;
  if (s < 0.25) return;

  const isNight = mode === 'night';
  const isSunset = mode === 'sunset';
  const postYellow = '#f6c216';
  const postTop = '#f8d238';
  const postRed = '#d62828';
  const chassisDark = '#1f2937';

  // Soft ground shadow
  fillPoly(
    targetCtx,
    [proj(-3.4, -1.6, 0), proj(3.6, -1.6, 0), proj(3.6, 1.6, 0), proj(-3.4, 1.6, 0)],
    isNight ? 'rgba(6,10,20,0.42)' : 'rgba(15,23,42,0.28)',
  );

  // Rear axle + twin rear wheels & front wheel
  fillPoly(
    targetCtx,
    [proj(-2.8, -1.45, 0.2), proj(-1.0, -1.45, 0.2), proj(-1.0, 1.45, 0.2), proj(-2.8, 1.45, 0.2)],
    shadeHex(chassisDark, 0.85, mode),
  );
  fillPoly(
    targetCtx,
    [proj(1.8, -0.55, 0.2), proj(3.2, -0.55, 0.2), proj(3.2, 0.55, 0.2), proj(1.8, 0.55, 0.2)],
    shadeHex(chassisDark, 0.9, mode),
  );

  // Rear yellow mail cargo box (l: -3.0..-0.4, w: -1.35..1.35, z: 0.7..3.4)
  const sideW = b.ry >= 0 ? 1.35 : -1.35;
  const sideShade = dirShade(0, sideW > 0 ? 1 : -1);
  fillPoly(
    targetCtx,
    [proj(-3.0, sideW, 0.7), proj(-0.4, sideW, 0.7), proj(-0.4, sideW, 3.4), proj(-3.0, sideW, 3.4)],
    shadeHex(postYellow, sideShade, mode),
  );
  // Red Die Post side stripe on cargo box
  fillPoly(
    targetCtx,
    [proj(-2.8, sideW, 1.75), proj(-0.6, sideW, 1.75), proj(-0.6, sideW, 2.25), proj(-2.8, sideW, 2.25)],
    shadeHex(postRed, sideShade, mode),
  );
  // Cargo box roof
  fillPoly(
    targetCtx,
    [proj(-3.0, -1.35, 3.4), proj(-0.4, -1.35, 3.4), proj(-0.4, 1.35, 3.4), proj(-3.0, 1.35, 3.4)],
    shadeHex(postTop, 1.05, mode),
  );

  // Front yellow nose fairing & windscreen
  fillPoly(
    targetCtx,
    [proj(1.2, -1.05, 0.7), proj(3.0, -0.85, 0.7), proj(3.0, 0.85, 0.7), proj(1.2, 1.05, 0.7)],
    shadeHex(postYellow, 0.96, mode),
  );
  fillPoly(
    targetCtx,
    [proj(1.4, -0.9, 0.7), proj(2.9, -0.75, 0.7), proj(2.5, -0.75, 3.2), proj(1.2, -0.9, 3.2)],
    shadeHex(postYellow, dirShade(0.7, -0.4), mode),
  );
  fillPoly(
    targetCtx,
    [proj(1.4, 0.9, 0.7), proj(2.9, 0.75, 0.7), proj(2.5, 0.75, 3.2), proj(1.2, 0.9, 3.2)],
    shadeHex(postYellow, dirShade(0.7, 0.4), mode),
  );

  // Postman rider (dark navy torso + yellow high-vis shoulders + helmet)
  fillPoly(
    targetCtx,
    [proj(-0.4, -0.85, 1.9), proj(0.9, -0.85, 1.9), proj(0.9, 0.85, 1.9), proj(-0.4, 0.85, 1.9)],
    shadeHex('#1e3a5f', 0.95, mode),
  );
  fillPoly(
    targetCtx,
    [proj(-0.3, -0.85, 1.9), proj(0.85, -0.85, 1.9), proj(0.85, -0.85, 4.4), proj(-0.3, -0.85, 4.4)],
    shadeHex('#eab308', 0.92, mode),
  );
  fillPoly(
    targetCtx,
    [proj(-0.3, 0.85, 1.9), proj(0.85, 0.85, 1.9), proj(0.85, 0.85, 4.4), proj(-0.3, 0.85, 4.4)],
    shadeHex('#eab308', 0.84, mode),
  );
  // Helmet
  const head = proj(0.25, 0, 5.2);
  targetCtx.fillStyle = shadeHex('#fef08a', 1.0, mode);
  targetCtx.beginPath();
  targetCtx.arc(head[0], head[1], Math.max(1.5, 1.05 * s), 0, Math.PI * 2);
  targetCtx.fill();

  // Headlight at sunset/night
  if (isNight || isSunset) {
    const hl = proj(3.1, 0, 2.0);
    targetCtx.fillStyle = isNight ? '#fef08a' : '#fde68a';
    targetCtx.fillRect(Math.round(hl[0] - 1), Math.round(hl[1] - 1), Math.max(2, Math.round(1.4 * s)), Math.max(2, Math.round(1.4 * s)));
  }

  // Hazard blinkers during mailbox delivery dwell
  if (signals && signals.isDeliveryStop && (Math.floor(tSec * 2.5) % 2 === 0)) {
    const blL = proj(-3.05, -1.25, 2.6);
    const blR = proj(-3.05, 1.25, 2.6);
    targetCtx.fillStyle = '#f59e0b';
    const r = Math.max(1.2, 0.9 * s);
    targetCtx.fillRect(Math.round(blL[0] - r * 0.5), Math.round(blL[1] - r * 0.5), Math.ceil(r), Math.ceil(r));
    targetCtx.fillRect(Math.round(blR[0] - r * 0.5), Math.round(blR[1] - r * 0.5), Math.ceil(r), Math.ceil(r));
  }
}

// SBB railway underpass envelope at u≈0.408, v≈0.586 (nearest building 36.6 m away).
// Disabling noisy LiDAR depthMasked inside this envelope lets vehicles & pedestrians pass
// cleanly UNDER the opaque flat `pre_rail` railway bridge deck without jagged d16 clipping.
function isInRailUnderpass(wx, wy, worldW, worldH) {
  if (!worldW || !worldH) return false;
  const u = wx / worldW;
  const v = wy / worldH;
  return u >= 0.4035 && u <= 0.4130 && v >= 0.5805 && v <= 0.5920;
}

export function createTrafficPlugin() {
  let trafficSim = null;
  let unsubBusSpecs = null;
  let unsubPostalSpecs = null;
  let counts = { cars: 0, buses: 0, cyclists: 0, postal: 0 };
  let cachedInspectables = [];

  return {
    id: 'traffic',
    name: 'Kilchberg Traffic, ZVV Buses & Cyclists',
    category: 'transit',
    layers: ['ground_y'],
    priority: 30,
    enabledByDefault: true,

    init(ctx) {
      if (unsubBusSpecs) {
        unsubBusSpecs();
        unsubBusSpecs = null;
      }
      if (unsubPostalSpecs) {
        unsubPostalSpecs();
        unsubPostalSpecs = null;
      }
      trafficSim = ctx.animData ? createTrafficSim(ctx.animData) : null;
      if (trafficSim && ctx.specs && typeof ctx.specs.getBusRoutes === 'function') {
        trafficSim.setBusRouteSpecs(ctx.specs.getBusRoutes());
        if (typeof ctx.specs.onChange === 'function') {
          unsubBusSpecs = ctx.specs.onChange('bus', () => {
            if (trafficSim) trafficSim.setBusRouteSpecs(ctx.specs.getBusRoutes());
          });
        }
      }
      if (trafficSim && ctx.specs) {
        const readPostal = () => {
          try {
            if (typeof ctx.specs.getPostalRoutes === 'function') {
              return ctx.specs.getPostalRoutes();
            }
            if (typeof ctx.specs.list === 'function') {
              return ctx.specs.list('postal');
            }
          } catch {
            return null;
          }
          return null;
        };
        const initialPostal = readPostal();
        if (Array.isArray(initialPostal) && initialPostal.length > 0) {
          trafficSim.setPostalSpecs(initialPostal);
        }
        if (typeof ctx.specs.onChange === 'function') {
          try {
            unsubPostalSpecs = ctx.specs.onChange('postal', () => {
              const updated = readPostal();
              if (trafficSim && Array.isArray(updated) && updated.length > 0) {
                trafficSim.setPostalSpecs(updated);
              }
            });
          } catch {
            // 'postal' domain not yet registered on SpecRegistry; inline defaults remain active
          }
        }
      }
      ctx.shared.trafficSim = trafficSim;
      // Read-only debug hook for automated overlap / QA harnesses (tests/traffic_overlap_check.py).
      if (typeof globalThis !== 'undefined') {
        globalThis.__trafficDebug = {
          get sim() { return trafficSim; },
          get shared() { return ctx.shared; },
        };
      }
      counts = { cars: 0, buses: 0, cyclists: 0, postal: 0 };
      cachedInspectables = [];
    },

    update(_dt, ctx) {
      if (!trafficSim) return;
      if (ctx.shared.pedSim) {
        trafficSim.setCrosswalkOverrideMode(true);
        if (ctx.shared.pedStats) {
          trafficSim.setExternalPedestrianStats(ctx.shared.pedStats);
        }
        if (typeof ctx.shared.pedSim.getActivePedestrianPositions === 'function') {
          trafficSim.setExternalPedestrians(ctx.shared.pedSim.getActivePedestrianPositions());
        }
      }
      if (typeof trafficSim.setExternalVehicles === 'function') {
        const extVehs = [];
        if (ctx.shared && Array.isArray(ctx.shared.municipalExternalVehicles)) {
          for (let i = 0; i < ctx.shared.municipalExternalVehicles.length; i++) {
            extVehs.push(ctx.shared.municipalExternalVehicles[i]);
          }
        }
        if (ctx.shared && ctx.shared.lindenMx5Vehicle) {
          extVehs.push(ctx.shared.lindenMx5Vehicle);
        }
        trafficSim.setExternalVehicles(extVehs);
      }
      const isLiveMode = !!(ctx.clock && ctx.clock.clockMode !== 'deterministic');
      if (typeof trafficSim.setWeatherCondition === 'function') {
        trafficSim.setWeatherCondition(ctx.weather ? ctx.weather.condition : null);
      }
      ctx.shared.lastSimSnapshot = trafficSim.updateToTime(
        ctx.tSec,
        ctx.mode,
        ctx.shared.occupiedCrosswalks || null,
        isLiveMode,
        ctx.clock || null,
      );
      ctx.shared.busTelemetry = trafficSim.getBusTelemetry();
      ctx.shared.postalTelemetry = trafficSim.getPostalTelemetry();
      ctx.shared.transitTrafficTelemetry = trafficSim.getTransitTrafficTelemetry();
    },

    getDrawables(cam, ctx) {
      if (!trafficSim) return [];

      const { worldW, worldH, wScale, tSec, mode, isNight, isSunset, s, depthMgr } = ctx;
      const hasDepth = !!(depthMgr && depthMgr.hasDepthMap && depthMgr.hasDepthMap());
      const camDpr = (cam && typeof cam.dpr === 'number' && cam.dpr > 0)
        ? cam.dpr
        : ((typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const cssZoom = (cam && typeof cam.scale === 'number' && cam.scale > 0)
        ? (cam.scale / camDpr)
        : (s / Math.max(0.1, wScale || 1));
      const useLodMarkers = cssZoom < 0.25;
      const isMoving = !!(cam && cam.moving);
      const buildInspectables = !isMoving && cssZoom >= 0.35;
      const canCull = !!(cam && typeof cam.scale === 'number' && cam.width > 0 && cam.height > 0);
      const isOffscreen = (wx, wy, padPx) => {
        if (!canCull) return false;
        const sx = wx * cam.scale + cam.offsetX;
        const sy = wy * cam.scale + cam.offsetY;
        return sx < -padPx || sx > cam.width + padPx || sy < -padPx || sy > cam.height + padPx;
      };
      const drawables = [];
      const inspectables = [];
      counts = { cars: 0, buses: 0, cyclists: 0, postal: 0 };

      const wSnap = ctx.weather || null;
      const wCond = wSnap && wSnap.condition ? wSnap.condition : 'sunny';
      const envOvercast = wCond === 'rain' || wCond === 'snow' || wCond === 'fog'
        || (wCond === 'cloudy' && Number.isFinite(wSnap && wSnap.cloudCoverPct) && wSnap.cloudCoverPct >= 82);
      const envWetness = (wSnap && Number.isFinite(wSnap.wetness))
        ? wSnap.wetness
        : (wCond === 'rain' ? 0.78 : (wCond === 'snow' ? 0.25 : 0));
      const stampVehEnv = (sig) => {
        if (sig && typeof sig === 'object' && !Object.isFrozen(sig)) {
          sig.overcast = envOvercast;
          sig.wetness = envWetness;
        }
        return sig;
      };

      const veh = trafficSim.getDrawableVehicles(worldW, worldH, wScale);
      if (ctx.shared) {
        ctx.shared._frameDrawableVehicles = { tSec, mode, worldW, worldH, wScale, data: veh };
      }
      if (!veh) {
        cachedInspectables = inspectables;
        return drawables;
      }

      // 1. ZVV Buses (extraVertPx = 6.5 strict!)
      for (let i = 0; i < veh.buses.length; i++) {
        const bItem = veh.buses[i];
        if (!hasDepth && bItem.pos.occ) continue;
        counts.buses++;
        if (isOffscreen(bItem.pos.wx, bItem.pos.wy, 120 * camDpr)) continue;
        if (buildInspectables) {
          const routeNum = bItem.routeNum || '161';
          const roadLabel = formatRoadName(bItem.roadId || bItem.id);
          inspectables.push({
            kind: 'bus',
            id: bItem.id,
            wx: bItem.pos.wx,
            wy: bItem.pos.wy,
            radiusCss: 14,
            title: bItem.tripLabel || `ZVV Bus ${routeNum} · ${roadLabel}`,
            sub: bItem.isDwelling ? 'Dwelling at bus stop (boarding & alighting)' : `In service along ${roadLabel}`,
            specs: [
              ['Line', `ZVV ${routeNum}`],
              ['Status', bItem.isDwelling ? 'Stop Dwell' : (bItem.signals && bItem.signals.braking ? 'Braking' : 'Cruising')],
              ['Vehicle', bItem.type === 'bus_artic' ? 'Articulated 19 m' : 'Standard 12 m'],
              ['Speed', `${Math.round((bItem.speedRatio || 0) * 42)} km/h`],
            ],
          });
        }

        if (useLodMarkers) {
          // Lightweight Fit-zoom LOD marker (avoids ~90 offscreen depthMasked readbacks at s < 0.35)
          const isArtic = bItem.type === 'bus_artic';
          const busSortY = (bItem.type === 'bus_artic' && bItem.pFront && bItem.pRear)
            ? Math.max(bItem.pFront.wy, bItem.pRear.wy) - 1.5 * wScale
            : bItem.pos.wy;
          drawables.push({
            layer: 'ground_y',
            sortY: busSortY,
            depthMasked: false,
            draw(targetCtx, drawCam) {
              const sx = bItem.pos.wx * drawCam.scale + drawCam.offsetX;
              const sy = bItem.pos.wy * drawCam.scale + drawCam.offsetY;
              if (sx < -16 || sx > drawCam.width + 16 || sy < -16 || sy > drawCam.height + 16) return;
              const w = Math.max(3, Math.round((isArtic ? 11 : 8) * s));
              const h = Math.max(2, Math.round(4.5 * s));
              const x0 = Math.round(sx - w * 0.5);
              const y0 = Math.round(sy - h * 0.5);
              targetCtx.fillStyle = isNight ? '#cbd5e1' : '#f8fafc';
              targetCtx.fillRect(x0, y0, w, h);
              targetCtx.fillStyle = '#005ca9';
              targetCtx.fillRect(x0, y0 + h - Math.max(1, Math.round(h * 0.35)), w, Math.max(1, Math.round(h * 0.35)));
            },
          });
        } else {
          let bounds;
          if (bItem.type === 'bus_artic') {
            const hdx = Math.abs(bItem.pFront.wx - bItem.pRear.wx) * 0.5;
            const hdy = Math.abs(bItem.pFront.wy - bItem.pRear.wy) * 0.5;
            const nExtra = isNight ? 32 * wScale : (isSunset ? 18 * wScale : 6 * wScale);
            const yExtra = isNight ? 20 * wScale : (isSunset ? 12 * wScale : 0);
            bounds = {
              ex: hdx + 16 * wScale + nExtra,
              eyUp: hdy + 20 * wScale + yExtra,
              eyDn: hdy + 10 * wScale + yExtra,
            };
          } else {
            const atx = Math.abs(bItem.pos.tx);
            const aty = Math.abs(bItem.pos.ty);
            const nExtra = isNight ? 32 * wScale : (isSunset ? 18 * wScale : 4 * wScale);
            const yExtra = isNight ? 18 * wScale : (isSunset ? 12 * wScale : 0);
            bounds = {
              ex: (atx * 24 + 9) * wScale + nExtra,
              eyUp: (aty * 24 + 16) * wScale + yExtra,
              eyDn: (aty * 24 + 7) * wScale + yExtra,
            };
          }

          const busSortY = (bItem.type === 'bus_artic' && bItem.pFront && bItem.pRear)
            ? Math.max(bItem.pFront.wy, bItem.pRear.wy) - 1.5 * wScale
            : bItem.pos.wy;
          const busInUnderpass = isInRailUnderpass(bItem.pos.wx, bItem.pos.wy, worldW, worldH)
            || (bItem.pFront && isInRailUnderpass(bItem.pFront.wx, bItem.pFront.wy, worldW, worldH))
            || (bItem.pRear && isInRailUnderpass(bItem.pRear.wx, bItem.pRear.wy, worldW, worldH));
          drawables.push({
            layer: 'ground_y',
            sortY: busSortY,
            depthMasked: !busInUnderpass,
            wx: bItem.pos.wx,
            wy: bItem.pos.wy,
            bounds,
            d16: bItem.pos.d16,
            extraVertPx: 6.5,
            draw(targetCtx, drawCam) {
              if (bItem.type === 'bus_artic') {
                draw3DArticulatedBus(
                  targetCtx, drawCam,
                  bItem.pRear, bItem.pMidRear, bItem.pMidFront, bItem.pFront,
                  wScale, mode, tSec, bItem.speedRatio, bItem.isDwelling, stampVehEnv(bItem.signals),
                );
              } else {
                draw3DBus(
                  targetCtx, drawCam,
                  bItem.pos, wScale, mode, tSec, bItem.speedRatio, bItem.isDwelling, routeNum, stampVehEnv(bItem.signals),
                );
              }
            },
          });
        }
      }

      // 2. Passenger Cars, Swiss Delivery Vans & A3 Motorway Trucks (viewport-culled)
      const hasCamViewport = !!(cam && typeof cam.scale === 'number' && typeof cam.width === 'number' && typeof cam.height === 'number');
      const cullMargin = Math.max(64, 48 * s);

      for (let i = 0; i < veh.cars.length; i++) {
        const cItem = veh.cars[i];
        if (!hasDepth && cItem.pos.occ) continue;
        counts.cars++;

        if (hasCamViewport) {
          let sx;
          let sy;
          if (typeof cam.worldToScreen === 'function') {
            const pt = cam.worldToScreen(cItem.pos.wx, cItem.pos.wy);
            sx = pt.x;
            sy = pt.y;
          } else {
            sx = cItem.pos.wx * cam.scale + cam.offsetX;
            sy = cItem.pos.wy * cam.scale + cam.offsetY;
          }
          if (sx < -cullMargin || sx > cam.width + cullMargin || sy < -cullMargin || sy > cam.height + cullMargin) {
            continue;
          }
        }

        const sig = cItem.signals || {};
        const isMotorway = cItem.corridor === 'a3_motorway' || !!(cItem.id && cItem.id.includes('motorway'));
        const isTruck = cItem.vehicleClass === 'truck' || cItem.type === 'truck';
        const isVan = cItem.vehicleClass === 'van' || cItem.type === 'van' || !!sig.isDeliveryStop;
        if (buildInspectables) {
          const isSeestrasseTransit = !!(cItem.isRegionalTransit && cItem.corridor === 'seestrasse');
          const roadLabel = formatRoadName(cItem.roadId || (isMotorway ? 'a3_motorway' : 'seestrasse'));
          const speedKmh = typeof sig.speedKmh === 'number' ? Math.round(sig.speedKmh) : Math.round((sig.speedRatio || 0) * 50);

          let defaultTitle;
          let vehicleTypeLabel;
          if (isMotorway) {
            defaultTitle = isTruck ? 'A3 Motorway Truck' : (isVan ? 'A3 Motorway Van' : 'A3 Motorway Car');
            vehicleTypeLabel = isTruck ? 'Heavy Truck (LKW)' : (isVan ? 'Delivery Van' : 'Highway Passenger Car');
          } else if (isSeestrasseTransit) {
            defaultTitle = isVan ? 'Seestrasse Transit Van' : 'Seestrasse Transit Car';
            vehicleTypeLabel = isVan ? 'Regional Delivery Van' : 'Regional Transit Car';
          } else {
            defaultTitle = `Local Traffic · ${roadLabel}`;
            vehicleTypeLabel = isVan ? 'Delivery Van' : 'Passenger Vehicle';
          }

          inspectables.push({
            kind: 'car',
            id: cItem.id,
            wx: cItem.pos.wx,
            wy: cItem.pos.wy,
            radiusCss: isTruck ? 13 : 10,
            title: cItem.tripLabel || defaultTitle,
            sub: sig.isDeliveryStop
              ? 'Curbside delivery pause (hazard flashers)'
              : (sig.overtaking
                ? 'Overtaking cyclist (safe clearance + indicator)'
                : (sig.braking ? 'Braking / yielding to traffic or zebra crossing' : `En route along ${isMotorway ? 'A3 Motorway' : roadLabel}`)),
            specs: [
              ['Type', vehicleTypeLabel],
              ['Status', sig.isDeliveryStop ? 'Delivery Stop' : (sig.overtaking ? 'Overtaking Cyclist' : (sig.braking ? 'Yielding / Braking' : 'Cruising'))],
              ['Speed', `${speedKmh} km/h`],
              ['Corridor', isMotorway ? 'A3 Motorway' : roadLabel],
            ],
          });
        }

        if (useLodMarkers) {
          // Lightweight Fit-zoom LOD marker (skips offscreen depthMasked readbacks at s < 0.35)
          const col = isTruck
            ? TRUCK_LIVERIES[Math.abs(cItem.colorIdx || 0) % TRUCK_LIVERIES.length].box
            : LOD_CAR_COLS[Math.abs(cItem.colorIdx || 0) % LOD_CAR_COLS.length];
          drawables.push({
            layer: 'ground_y',
            sortY: cItem.pos.wy,
            depthMasked: false,
            draw(targetCtx, drawCam) {
              const sx = cItem.pos.wx * drawCam.scale + drawCam.offsetX;
              const sy = cItem.pos.wy * drawCam.scale + drawCam.offsetY;
              if (sx < -16 || sx > drawCam.width + 16 || sy < -16 || sy > drawCam.height + 16) return;
              const w = Math.max(isTruck ? 4 : 2, Math.round((isTruck ? 9.5 : 5.0) * s));
              const h = Math.max(2, Math.round((isTruck ? 3.8 : 3.2) * s));
              const x0 = Math.round(sx - w * 0.5);
              const y0 = Math.round(sy - h * 0.5);
              targetCtx.fillStyle = col;
              targetCtx.fillRect(x0, y0, w, h);
              if (isNight || isSunset) {
                targetCtx.fillStyle = isNight ? '#fef08a' : '#fde68a';
                targetCtx.fillRect(Math.round(sx + cItem.pos.tx * w * 0.5), Math.round(sy + cItem.pos.ty * h * 0.5), 1, 1);
              }
            },
          });
        } else {
          const atx = Math.abs(cItem.pos.tx);
          const aty = Math.abs(cItem.pos.ty);
          const nExtra = isNight ? 24 * wScale : (isSunset ? 16 * wScale : 4 * wScale);
          const yExtra = isNight ? 14 * wScale : (isSunset ? 10 * wScale : 2 * wScale);
          const bounds = isTruck
            ? {
              ex: (atx * 22 + 9) * wScale + nExtra,
              eyUp: (aty * 22 + 15) * wScale + yExtra,
              eyDn: (aty * 22 + 8) * wScale + yExtra,
            }
            : {
              ex: (atx * 12 + 7) * wScale + nExtra,
              eyUp: (aty * 12 + 11) * wScale + yExtra,
              eyDn: (aty * 12 + 6) * wScale + yExtra,
            };

          const isCold = !!(ctx.weather && (ctx.weather.season === 'winter' || (Number.isFinite(ctx.weather.temperatureC) && ctx.weather.temperatureC <= 4.0)));
          const puffSeed = Math.abs(cItem.colorIdx || 0) * 1.37;
          drawables.push({
            layer: 'ground_y',
            sortY: cItem.pos.wy,
            depthMasked: !isInRailUnderpass(cItem.pos.wx, cItem.pos.wy, worldW, worldH),
            wx: cItem.pos.wx,
            wy: cItem.pos.wy,
            bounds,
            d16: cItem.pos.d16,
            extraVertPx: isTruck ? 4.5 : 3.0,
            draw(targetCtx, drawCam) {
              if (isTruck) {
                draw3DTruck(targetCtx, drawCam, cItem.pos, cItem.colorIdx, wScale, mode, tSec, stampVehEnv(cItem.signals));
              } else {
                draw3DCar(targetCtx, drawCam, cItem.pos, cItem.colorIdx, wScale, mode, tSec, stampVehEnv(cItem.signals));
              }
              // Crisp cold-weather pixel exhaust puffs behind tailpipe at zoomed-in views
              if (isCold && !isMotorway && s >= 1.1) {
                const rearDist = (isTruck ? 12.0 : 6.2) * wScale;
                const bx = drawCam.offsetX + (cItem.pos.wx - cItem.pos.tx * rearDist) * drawCam.scale;
                const by = drawCam.offsetY + (cItem.pos.wy - cItem.pos.ty * rearDist) * drawCam.scale;
                for (let p = 0; p < 2; p++) {
                  const ph = (tSec * 1.45 + puffSeed + p * 0.5) % 1.0;
                  const px = Math.round(bx - cItem.pos.tx * ph * 5.5 * s);
                  const py = Math.round(by - cItem.pos.ty * ph * 5.5 * s - ph * 4.0 * s);
                  const psz = Math.max(1, Math.round((1.1 + ph * 1.1) * s));
                  targetCtx.fillStyle = ph < 0.5
                    ? (isNight ? 'rgba(186,204,228,0.22)' : 'rgba(232,238,246,0.34)')
                    : (isNight ? 'rgba(186,204,228,0.11)' : 'rgba(232,238,246,0.16)');
                  targetCtx.fillRect(px, py, psz, psz);
                }
              }
            },
          });
        }
      }

      // 3. Grade-aware Cyclists & Fallback Crosswalk Walkers (extraVertPx = 2.0)
      if (!useLodMarkers) {
        for (let i = 0; i < veh.cyclists.length; i++) {
          const cycItem = veh.cyclists[i];
          if (!hasDepth && cycItem.pos.occ) continue;
          counts.cyclists++;
          if (isOffscreen(cycItem.pos.wx, cycItem.pos.wy, 48 * camDpr)) continue;
          if (buildInspectables) {
            inspectables.push({
              kind: 'cyclist',
              id: cycItem.id,
              wx: cycItem.pos.wx,
              wy: cycItem.pos.wy,
              radiusCss: 9,
              title: 'Cyclist · Kilchberg Corridor',
              sub: 'Grade-aware pace rider on Kilchberg road network',
              specs: [
                ['Mode', 'Bicycle'],
                ['Status', 'Active Ride'],
                ['Route', 'Seestrasse / Dorfstrasse'],
                ['Priority', 'Yields at stops & crossings'],
              ],
            });
          }

          const bounds = {
            ex: (isNight ? 14 : 7) * wScale,
            eyUp: 11 * wScale,
            eyDn: (isNight ? 9 : 4) * wScale,
          };

          drawables.push({
            layer: 'ground_y',
            sortY: cycItem.pos.wy,
            depthMasked: !isInRailUnderpass(cycItem.pos.wx, cycItem.pos.wy, worldW, worldH),
            wx: cycItem.pos.wx,
            wy: cycItem.pos.wy,
            bounds,
            d16: cycItem.pos.d16,
            extraVertPx: 2.0,
            draw(targetCtx, drawCam) {
              draw3DCyclist(targetCtx, drawCam, cycItem.pos, cycItem.colorIdx, wScale, mode, tSec);
            },
          });
        }

        // Legacy crosswalk walkers (active only when pedSim override is off)
        for (let i = 0; i < (veh.crosswalkWalkers || []).length; i++) {
          const cwW = veh.crosswalkWalkers[i];
          const coat = shadeHex(CW_COATS[cwW.colorIdx % CW_COATS.length], 1.0, mode);
          const pants = shadeHex('#243040', 1.0, mode);
          const hair = CW_HAIRS[cwW.colorIdx % CW_HAIRS.length];
          drawables.push({
            layer: 'ground_y',
            sortY: cwW.pos.wy,
            depthMasked: !isInRailUnderpass(cwW.pos.wx, cwW.pos.wy, worldW, worldH),
            wx: cwW.pos.wx,
            wy: cwW.pos.wy,
            bounds: { ex: 4.5 * wScale, eyUp: 9.5 * wScale, eyDn: 3.5 * wScale },
            d16: cwW.pos.d16,
            extraVertPx: 2.0,
            draw(targetCtx, drawCam) {
              drawMiniPerson(
                targetCtx,
                drawCam.offsetX + cwW.pos.wx * drawCam.scale,
                drawCam.offsetY + cwW.pos.wy * drawCam.scale,
                drawCam.scale * wScale * 0.90,
                coat,
                pants,
                hair,
                isNight,
                cwW.stride,
                null,
                drawCam.width,
                drawCam.height,
              );
            },
          });
        }
      }

      // 4. Scheduled Swiss Post (Die Post) Parcel Vans (colorIdx = 4) & Yellow E-Scooters
      const postalVans = veh.postalVans || [];
      for (let i = 0; i < postalVans.length; i++) {
        const pv = postalVans[i];
        if (!hasDepth && pv.pos.occ) continue;
        counts.postal++;
        counts.cars++;
        if (isOffscreen(pv.pos.wx, pv.pos.wy, 72 * camDpr)) continue;
        if (buildInspectables) {
          inspectables.push({
            kind: 'postal',
            id: pv.id,
            wx: pv.pos.wx,
            wy: pv.pos.wy,
            radiusCss: 12,
            title: pv.tripLabel || `Die Post Paketwagen · ${pv.sector}`,
            sub: pv.isDwelling
              ? `Parcel delivery stop at ${pv.currentStop}`
              : `En route to ${pv.nextStop} (${pv.sector})`,
            specs: [
              ['Operator', 'Die Post · Filiale 8802'],
              ['Vehicle', 'Parcel Van (Paketwagen)'],
              ['Sector', pv.sector || 'Kilchberg'],
              ['Status', pv.isDwelling ? 'Parcel Delivery Dwell' : 'On Delivery Round'],
            ],
          });
        }

        if (useLodMarkers) {
          drawables.push({
            layer: 'ground_y',
            sortY: pv.pos.wy,
            depthMasked: false,
            draw(targetCtx, drawCam) {
              const sx = pv.pos.wx * drawCam.scale + drawCam.offsetX;
              const sy = pv.pos.wy * drawCam.scale + drawCam.offsetY;
              if (sx < -12 || sx > drawCam.width + 12 || sy < -12 || sy > drawCam.height + 12) return;
              const w = Math.max(3, Math.round(5.6 * s));
              const h = Math.max(2, Math.round(3.6 * s));
              targetCtx.fillStyle = '#f6c216';
              targetCtx.fillRect(Math.round(sx - w * 0.5), Math.round(sy - h * 0.5), w, h);
            },
          });
        } else {
          const atx = Math.abs(pv.pos.tx);
          const aty = Math.abs(pv.pos.ty);
          const nExtra = isNight ? 24 * wScale : (isSunset ? 16 * wScale : 4 * wScale);
          const yExtra = isNight ? 14 * wScale : (isSunset ? 10 * wScale : 2 * wScale);
          drawables.push({
            layer: 'ground_y',
            sortY: pv.pos.wy,
            depthMasked: !isInRailUnderpass(pv.pos.wx, pv.pos.wy, worldW, worldH),
            wx: pv.pos.wx,
            wy: pv.pos.wy,
            bounds: {
              ex: (atx * 12 + 7) * wScale + nExtra,
              eyUp: (aty * 12 + 11) * wScale + yExtra,
              eyDn: (aty * 12 + 6) * wScale + yExtra,
            },
            d16: pv.pos.d16,
            extraVertPx: 3.0,
            draw(targetCtx, drawCam) {
              draw3DCar(targetCtx, drawCam, pv.pos, 4, wScale, mode, tSec, stampVehEnv(pv.signals));
            },
          });
        }
      }

      const postalScooters = veh.postalScooters || [];
      for (let i = 0; i < postalScooters.length; i++) {
        const ps = postalScooters[i];
        if (!hasDepth && ps.pos.occ) continue;
        counts.postal++;
        if (isOffscreen(ps.pos.wx, ps.pos.wy, 48 * camDpr)) continue;
        if (buildInspectables) {
          inspectables.push({
            kind: 'postal',
            id: ps.id,
            wx: ps.pos.wx,
            wy: ps.pos.wy,
            radiusCss: 11,
            title: ps.tripLabel || `Die Post E-Scooter · ${ps.sector}`,
            sub: ps.isDwelling
              ? `Mailbox delivery stop at ${ps.currentStop}`
              : `Next mailbox cluster: ${ps.nextStop}`,
            specs: [
              ['Operator', 'Die Post · Filiale 8802'],
              ['Vehicle', 'KYBURZ DXP E-Scooter'],
              ['Sector', ps.sector || 'Kilchberg'],
              ['Status', ps.isDwelling ? 'Mailbox Dwell' : 'Letter Delivery Round'],
            ],
          });
        }

        if (useLodMarkers) {
          drawables.push({
            layer: 'ground_y',
            sortY: ps.pos.wy,
            depthMasked: false,
            draw(targetCtx, drawCam) {
              const sx = ps.pos.wx * drawCam.scale + drawCam.offsetX;
              const sy = ps.pos.wy * drawCam.scale + drawCam.offsetY;
              if (sx < -10 || sx > drawCam.width + 10 || sy < -10 || sy > drawCam.height + 10) return;
              const sz = Math.max(2, Math.round(3.5 * s));
              targetCtx.fillStyle = '#f6c216';
              targetCtx.fillRect(Math.round(sx - sz * 0.5), Math.round(sy - sz * 0.5), sz, sz);
            },
          });
        } else {
          drawables.push({
            layer: 'ground_y',
            sortY: ps.pos.wy,
            depthMasked: !isInRailUnderpass(ps.pos.wx, ps.pos.wy, worldW, worldH),
            wx: ps.pos.wx,
            wy: ps.pos.wy,
            bounds: { ex: 8 * wScale, eyUp: 11 * wScale, eyDn: 5 * wScale },
            d16: ps.pos.d16,
            extraVertPx: 2.5,
            draw(targetCtx, drawCam) {
              draw3DPostalScooter(targetCtx, drawCam, ps.pos, wScale, mode, tSec, ps.signals);
            },
          });
        }
      }

      // 5. Citizen-Driven Cars & Bikes (synced via trafficSim.syncCitizenVehicles)
      const citizenCars = veh.citizenCars || [];
      for (let i = 0; i < citizenCars.length; i++) {
        const cc = citizenCars[i];
        if (!hasDepth && cc.pos.occ) continue;
        counts.cars++;
        if (isOffscreen(cc.pos.wx, cc.pos.wy, 72 * camDpr)) continue;
        if (buildInspectables) {
          inspectables.push({
            kind: 'citizen',
            id: cc.citizenId || cc.id,
            citizenId: cc.citizenId || null,
            wx: cc.pos.wx,
            wy: cc.pos.wy,
            radiusCss: 11,
            title: cc.tripLabel || `${cc.name || 'Kilchberg Resident'} (Car)`,
            sub: cc.signals && cc.signals.isDwelling ? 'Parked at destination' : 'Driving in Kilchberg',
            specs: [
              ['Driver', cc.name || 'Kilchberg Resident'],
              ['Mode', 'Private Car'],
              ['Status', cc.signals && cc.signals.isDwelling ? 'Parked' : 'En Route'],
            ],
          });
        }

        if (useLodMarkers) {
          const col = LOD_CAR_COLS[Math.abs(cc.colorIdx || 0) % LOD_CAR_COLS.length];
          drawables.push({
            layer: 'ground_y',
            sortY: cc.pos.wy,
            depthMasked: false,
            draw(targetCtx, drawCam) {
              const sx = cc.pos.wx * drawCam.scale + drawCam.offsetX;
              const sy = cc.pos.wy * drawCam.scale + drawCam.offsetY;
              if (sx < -12 || sx > drawCam.width + 12 || sy < -12 || sy > drawCam.height + 12) return;
              const w = Math.max(2, Math.round(5.0 * s));
              const h = Math.max(2, Math.round(3.2 * s));
              targetCtx.fillStyle = col;
              targetCtx.fillRect(Math.round(sx - w * 0.5), Math.round(sy - h * 0.5), w, h);
            },
          });
        } else {
          const atx = Math.abs(cc.pos.tx);
          const aty = Math.abs(cc.pos.ty);
          const nExtra = isNight ? 24 * wScale : (isSunset ? 16 * wScale : 4 * wScale);
          const yExtra = isNight ? 14 * wScale : (isSunset ? 10 * wScale : 2 * wScale);
          drawables.push({
            layer: 'ground_y',
            sortY: cc.pos.wy,
            depthMasked: !isInRailUnderpass(cc.pos.wx, cc.pos.wy, worldW, worldH),
            wx: cc.pos.wx,
            wy: cc.pos.wy,
            bounds: {
              ex: (atx * 12 + 7) * wScale + nExtra,
              eyUp: (aty * 12 + 11) * wScale + yExtra,
              eyDn: (aty * 12 + 6) * wScale + yExtra,
            },
            d16: cc.pos.d16,
            extraVertPx: 3.0,
            draw(targetCtx, drawCam) {
              draw3DCar(targetCtx, drawCam, cc.pos, cc.colorIdx, wScale, mode, tSec, stampVehEnv(cc.signals));
            },
          });
        }
      }

      if (!useLodMarkers) {
        const citizenBikes = veh.citizenBikes || [];
        for (let i = 0; i < citizenBikes.length; i++) {
          const cb = citizenBikes[i];
          if (!hasDepth && cb.pos.occ) continue;
          counts.cyclists++;
          if (isOffscreen(cb.pos.wx, cb.pos.wy, 48 * camDpr)) continue;
          if (buildInspectables) {
            inspectables.push({
              kind: 'citizen',
              id: cb.citizenId || cb.id,
              citizenId: cb.citizenId || null,
              wx: cb.pos.wx,
              wy: cb.pos.wy,
              radiusCss: 10,
              title: cb.tripLabel || `${cb.name || 'Kilchberg Resident'} (Bicycle)`,
              sub: 'Cycling in Kilchberg',
              specs: [
                ['Rider', cb.name || 'Kilchberg Resident'],
                ['Mode', 'Bicycle'],
                ['Status', 'Active Ride'],
              ],
            });
          }
          drawables.push({
            layer: 'ground_y',
            sortY: cb.pos.wy,
            depthMasked: !isInRailUnderpass(cb.pos.wx, cb.pos.wy, worldW, worldH),
            wx: cb.pos.wx,
            wy: cb.pos.wy,
            bounds: { ex: (isNight ? 14 : 7) * wScale, eyUp: 11 * wScale, eyDn: (isNight ? 9 : 4) * wScale },
            d16: cb.pos.d16,
            extraVertPx: 2.0,
            draw(targetCtx, drawCam) {
              draw3DCyclist(targetCtx, drawCam, cb.pos, cb.colorIdx, wScale, mode, tSec);
            },
          });
        }
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getFollowTarget(kind, ctx) {
      if (!trafficSim) return null;
      if (kind === 'bus' || kind === 'postal') {
        return trafficSim.getFollowTarget(kind, ctx.worldW, ctx.worldH);
      }
      return null;
    },

    getAudioSignals(ctx) {
      if (!trafficSim) return [];
      const veh = trafficSim.getDrawableVehicles(ctx.worldW, ctx.worldH, ctx.wScale);
      if (!veh) return [];
      const invW = 1 / Math.max(1, ctx.worldW);
      const invH = 1 / Math.max(1, ctx.worldH);
      const signals = [];

      for (let i = 0; i < veh.buses.length; i++) {
        const b = veh.buses[i];
        signals.push({
          channel: 'bus',
          u: b.pos.wx * invW,
          v: b.pos.wy * invH,
          weight: b.isDwelling ? 0.25 : (0.35 + 0.65 * (b.speedRatio || 0)),
          brightnessMul: b.isDwelling ? 0.55 : 0.85,
          offscreenRange: 0.35,
          sumMode: 'max',
        });
      }

      for (let i = 0; i < veh.cars.length; i++) {
        const c = veh.cars[i];
        const isMotorway = c.corridor === 'a3_motorway' || !!(c.id && c.id.includes('motorway'));
        const spd = (c.signals && typeof c.signals.speedRatio === 'number') ? c.signals.speedRatio : 0.7;
        signals.push({
          channel: isMotorway ? 'traffic' : 'town_traffic',
          u: c.pos.wx * invW,
          v: c.pos.wy * invH,
          weight: Math.max(0.15, spd * (isMotorway ? 0.55 : 0.32)),
          brightnessMul: isMotorway ? 0.9 : 0.75,
          offscreenRange: isMotorway ? 0.40 : 0.30,
          sumMode: 'rms',
        });
      }

      return signals;
    },

    getLivingCounts() {
      return { ...counts };
    },

    getSimStats() {
      return trafficSim ? trafficSim.getStats() : null;
    },

    getTransitSnapshot() {
      return trafficSim ? trafficSim.getTransitSnapshot() : null;
    },

    getBusTelemetry() {
      return trafficSim ? trafficSim.getBusTelemetry() : [];
    },

    getPostalTelemetry() {
      return trafficSim ? trafficSim.getPostalTelemetry() : [];
    },

    getTransitTrafficTelemetry() {
      return trafficSim ? trafficSim.getTransitTrafficTelemetry() : null;
    },

    getTransitTelemetry() {
      return trafficSim ? trafficSim.getTransitTrafficTelemetry() : null;
    },

    destroy() {
      if (unsubBusSpecs) {
        unsubBusSpecs();
        unsubBusSpecs = null;
      }
      if (unsubPostalSpecs) {
        unsubPostalSpecs();
        unsubPostalSpecs = null;
      }
      trafficSim = null;
      cachedInspectables = [];
    },
  };
}
