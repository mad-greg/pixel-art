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
import { shadeHex } from '../../render/vehicles.js?v=20.0';
import {
  drawArticulatedBus, drawBicycle, drawBus, drawCar, drawLorry, drawPostScooter,
} from '../../render/wheels.js?v=20.0';
import { drawMiniPerson } from '../draw.js?v=20.0';

const CW_COATS = ['#c53030', '#2b6cb0', '#2f855a', '#d69e2e', '#6b46c1', '#dd6b20'];
const CW_HAIRS = ['#2d241c', '#5c4028', '#8a6842', '#3a3430', '#b89458'];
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
      // seen from far away: the same small models, hidden as a whole behind houses and trees
      const hidden = (p) => hasDepth && depthMgr.isOccludedAt(p.wx, p.wy, p.d16, worldW, worldH);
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
          if (hidden(bItem.pos)) continue;
          drawables.push({
            layer: 'ground_y',
            sortY: bItem.pos.wy,
            depthMasked: false,
            draw(targetCtx, drawCam) {
              if (bItem.type === 'bus_artic') {
                drawArticulatedBus(targetCtx, drawCam, bItem.pRear, bItem.pMidRear, bItem.pMidFront, bItem.pFront, wScale, mode, tSec, bItem.speedRatio, bItem.isDwelling, stampVehEnv(bItem.signals));
              } else drawBus(targetCtx, drawCam, bItem.pos, wScale, mode, tSec, bItem.speedRatio, bItem.isDwelling, stampVehEnv(bItem.signals));
            },
          });
        } else {
          let bounds;
          if (bItem.type === 'bus_artic') {
            const hdx = Math.abs(bItem.pFront.wx - bItem.pRear.wx) * 0.5;
            const hdy = Math.abs(bItem.pFront.wy - bItem.pRear.wy) * 0.5;
            const nExtra = isNight ? 46 * wScale : (isSunset ? 40 * wScale : 6 * wScale);
            const yExtra = isNight ? 26 * wScale : (isSunset ? 22 * wScale : 0);
            bounds = {
              ex: hdx + 16 * wScale + nExtra,
              eyUp: hdy + 20 * wScale + yExtra,
              eyDn: hdy + 10 * wScale + yExtra,
            };
          } else {
            const atx = Math.abs(bItem.pos.tx);
            const aty = Math.abs(bItem.pos.ty);
            const nExtra = isNight ? 46 * wScale : (isSunset ? 40 * wScale : 4 * wScale);
            const yExtra = isNight ? 26 * wScale : (isSunset ? 22 * wScale : 0);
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
                drawArticulatedBus(
                  targetCtx, drawCam,
                  bItem.pRear, bItem.pMidRear, bItem.pMidFront, bItem.pFront,
                  wScale, mode, tSec, bItem.speedRatio, bItem.isDwelling, stampVehEnv(bItem.signals),
                );
              } else {
                drawBus(
                  targetCtx, drawCam,
                  bItem.pos, wScale, mode, tSec, bItem.speedRatio, bItem.isDwelling, stampVehEnv(bItem.signals),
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
          if (hidden(cItem.pos)) continue;
          drawables.push({
            layer: 'ground_y',
            sortY: cItem.pos.wy,
            depthMasked: false,
            draw(targetCtx, drawCam) {
              (isTruck ? drawLorry : drawCar)(targetCtx, drawCam, cItem.pos, cItem.colorIdx, wScale, mode, tSec, stampVehEnv(cItem.signals));
            },
          });
        } else {
          const atx = Math.abs(cItem.pos.tx);
          const aty = Math.abs(cItem.pos.ty);
          const nExtra = isNight ? 40 * wScale : (isSunset ? 34 * wScale : 4 * wScale);
          const yExtra = isNight ? 22 * wScale : (isSunset ? 19 * wScale : 2 * wScale);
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
                drawLorry(targetCtx, drawCam, cItem.pos, cItem.colorIdx, wScale, mode, tSec, stampVehEnv(cItem.signals));
              } else {
                drawCar(targetCtx, drawCam, cItem.pos, cItem.colorIdx, wScale, mode, tSec, stampVehEnv(cItem.signals));
              }
              if (isCold && !isMotorway && s >= 1.1 && !isTruck) {      // breath of the exhaust on a cold day
                const rear = 9.6 * wScale;
                const bx = drawCam.offsetX + (cItem.pos.wx - cItem.pos.tx * rear) * drawCam.scale;
                const by = drawCam.offsetY + (cItem.pos.wy - cItem.pos.ty * rear) * drawCam.scale;
                for (let p = 0; p < 3; p++) {
                  const ph = (tSec * 0.9 + puffSeed + p / 3) % 1.0;
                  targetCtx.fillStyle = `rgba(${isNight ? '186,204,228' : '240,244,250'},${((1 - ph) * (isNight ? 0.20 : 0.34)).toFixed(3)})`;
                  targetCtx.beginPath();
                  targetCtx.arc(bx - cItem.pos.tx * ph * 5 * s, by - cItem.pos.ty * ph * 5 * s - ph * 3 * s, (0.6 + ph * 1.5) * s, 0, 6.2832);
                  targetCtx.fill();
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
              drawBicycle(targetCtx, drawCam, cycItem.pos, cycItem.colorIdx, wScale, mode, tSec);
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
          if (hidden(pv.pos)) continue;
          drawables.push({
            layer: 'ground_y',
            sortY: pv.pos.wy,
            depthMasked: false,
            draw(targetCtx, drawCam) {
              drawCar(targetCtx, drawCam, pv.pos, 4, wScale, mode, tSec, stampVehEnv(pv.signals));
            },
          });
        } else {
          const atx = Math.abs(pv.pos.tx);
          const aty = Math.abs(pv.pos.ty);
          const nExtra = isNight ? 40 * wScale : (isSunset ? 34 * wScale : 4 * wScale);
          const yExtra = isNight ? 22 * wScale : (isSunset ? 19 * wScale : 2 * wScale);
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
              drawCar(targetCtx, drawCam, pv.pos, 4, wScale, mode, tSec, stampVehEnv(pv.signals));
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
          if (hidden(ps.pos)) continue;
          drawables.push({
            layer: 'ground_y',
            sortY: ps.pos.wy,
            depthMasked: false,
            draw(targetCtx, drawCam) {
              drawPostScooter(targetCtx, drawCam, ps.pos, wScale, mode, tSec, ps.signals);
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
              drawPostScooter(targetCtx, drawCam, ps.pos, wScale, mode, tSec, ps.signals);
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
          if (hidden(cc.pos)) continue;
          drawables.push({
            layer: 'ground_y',
            sortY: cc.pos.wy,
            depthMasked: false,
            draw(targetCtx, drawCam) {
              drawCar(targetCtx, drawCam, cc.pos, cc.colorIdx, wScale, mode, tSec, stampVehEnv(cc.signals));
            },
          });
        } else {
          const atx = Math.abs(cc.pos.tx);
          const aty = Math.abs(cc.pos.ty);
          const nExtra = isNight ? 40 * wScale : (isSunset ? 34 * wScale : 4 * wScale);
          const yExtra = isNight ? 22 * wScale : (isSunset ? 19 * wScale : 2 * wScale);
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
              drawCar(targetCtx, drawCam, cc.pos, cc.colorIdx, wScale, mode, tSec, stampVehEnv(cc.signals));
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
              drawBicycle(targetCtx, drawCam, cb.pos, cb.colorIdx, wScale, mode, tSec);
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
