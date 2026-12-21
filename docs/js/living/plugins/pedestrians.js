/**
 * Purposeful Pedestrians & 1,000-Citizen Kilchberg Inhabitants Plugin (Kilchberg v15.0).
 *
 * Integrates:
 *   - docs/js/sim/pedestrians.js (createPedestrianSim) with SpatialGrid2D O(1) vehicle safety
 *   - docs/js/sim/citizens.js (createCitizenSim) with Zero-Cost Idle Active-Set execution
 *     for any N citizens (0, 20, 500, 1,000, 2,000+)
 *   - docs/js/sim/router.js (createMultimodalRouter) shared via ctx.shared.router
 *   - Citizen car/bike synchronization with trafficSim.syncCitizenVehicles(...)
 *   - Rich click inspection and Follow mode for both ambient pedestrians and named citizens.
 */

import { createPedestrianSim, drawPedestrianEntity } from '../../sim/pedestrians.js?v=19.1';
import { computeRailPlatformStates } from './trains.js?v=19.1';
import { createMultimodalRouter } from '../../sim/router.js?v=19.1';
import { createCitizenSim } from '../../sim/citizens.js?v=19.1';

function isCitizenDataset(list) {
  if (!Array.isArray(list) || list.length === 0) return false;
  if (list.length > 30) return true;
  const first = list[0];
  return !!(first && (
    (first.home && first.home.buildingId != null)
    || Array.isArray(first.weekendRoutine)
  ));
}

function isInRailUnderpass(wx, wy, worldW, worldH) {
  if (!worldW || !worldH) return false;
  const u = wx / worldW;
  const v = wy / worldH;
  return u >= 0.4035 && u <= 0.4130 && v >= 0.5805 && v <= 0.5920;
}

export function createPedestriansPlugin() {
  let pedSim = null;
  let citizenSim = null;
  let unsubInhabSpecs = null;
  let counts = { roadPeds: 0, busStopCommuters: 0, citizensOutdoor: 0 };
  let cachedInspectables = [];
  const railPlatformBuf = { se: {}, nw: {} };

  function syncInhabitants(list) {
    const arr = Array.isArray(list) ? list : [];
    if (isCitizenDataset(arr)) {
      if (citizenSim) citizenSim.setCitizens(arr);
      if (pedSim) pedSim.setInhabitantSpecs([]);
    } else {
      if (citizenSim) citizenSim.setCitizens([]);
      if (pedSim) pedSim.setInhabitantSpecs(arr);
    }
  }

  return {
    id: 'pedestrians',
    name: 'Purposeful Kilchberg Pedestrians & Citizens',
    category: 'people',
    layers: ['ground_y'],
    priority: 35,
    enabledByDefault: true,

    init(ctx) {
      if (unsubInhabSpecs) {
        unsubInhabSpecs();
        unsubInhabSpecs = null;
      }
      pedSim = ctx.animData ? createPedestrianSim(ctx.animData) : null;

      let router = (ctx.shared && ctx.shared.router) || null;
      if (!router && ctx.animData) {
        router = createMultimodalRouter(
          ctx.animData,
          ctx.interactiveData || null,
          ctx.placesData || null,
        );
      }
      if (ctx.shared) {
        ctx.shared.router = router;
      }

      citizenSim = createCitizenSim({
        animData: ctx.animData || null,
        interactiveData: ctx.interactiveData || null,
        placesData: ctx.placesData || null,
        router,
        citizens: [],
      });

      if (ctx.specs && typeof ctx.specs.getInhabitants === 'function') {
        syncInhabitants(ctx.specs.getInhabitants());
        if (typeof ctx.specs.onChange === 'function') {
          unsubInhabSpecs = ctx.specs.onChange('inhabitants', () => {
            syncInhabitants(ctx.specs.getInhabitants());
            if (ctx.shared && citizenSim) {
              ctx.shared.citizensTelemetry = citizenSim.getTelemetry();
            }
          });
        }
      }

      if (ctx.shared) {
        ctx.shared.pedSim = pedSim;
        ctx.shared.citizenSim = citizenSim;
        ctx.shared.citizensTelemetry = citizenSim.getTelemetry();
      }
      counts = { roadPeds: 0, busStopCommuters: 0, citizensOutdoor: 0 };
      cachedInspectables = [];
    },

    update(_dt, ctx) {
      if (!pedSim && !citizenSim) return;

      const spatialGrid = (ctx.shared && ctx.shared.trafficSim && typeof ctx.shared.trafficSim.getSpatialGrid === 'function'
        ? ctx.shared.trafficSim.getSpatialGrid()
        : null) || (ctx.shared && ctx.shared.spatialGrid) || null;

      const liveSnap = (ctx.shared && ctx.shared.lastSimSnapshot && ctx.shared.lastSimSnapshot.mode === ctx.mode)
        ? ctx.shared.lastSimSnapshot
        : null;
      const isLiveMode = !!(ctx.clock && ctx.clock.clockMode !== 'deterministic');

      if (pedSim) {
        if (typeof pedSim.setSpatialGrid === 'function') {
          pedSim.setSpatialGrid(spatialGrid);
        }
        if (typeof pedSim.setClockSnapshot === 'function') {
          pedSim.setClockSnapshot(ctx.clock || null);
        }
        if (typeof pedSim.setWeatherSnapshot === 'function') {
          pedSim.setWeatherSnapshot(ctx.weather || null);
        }
        if (typeof pedSim.setRailPlatformStates === 'function') {
          const railSpecs = ctx.specs && typeof ctx.specs.getRailServices === 'function' ? ctx.specs.getRailServices() : null;
          pedSim.setRailPlatformStates(computeRailPlatformStates(railSpecs, ctx.clock || null, railPlatformBuf));
        }
        if (typeof pedSim.setBusRouteSpecs === 'function') {
          const busSpecs = ctx.specs && typeof ctx.specs.getBusRoutes === 'function' ? ctx.specs.getBusRoutes() : null;
          pedSim.setBusRouteSpecs(busSpecs);
        }
        pedSim.updateToTime(ctx.tSec, ctx.mode, liveSnap, isLiveMode);
      }

      if (citizenSim) {
        citizenSim.update(ctx.clock || null, ctx.tSec, ctx.mode, {
          weather: ctx.weather || null,
          spatialGrid,
          depthMgr: ctx.depthMgr || null,
          transitSnapshot: liveSnap,
          postalTelemetry: (ctx.shared && ctx.shared.postalTelemetry) || null,
        });

        const walkerPositions = citizenSim.getActiveWalkerPositions();
        if (pedSim && typeof pedSim.setExtraPedestrianPositions === 'function') {
          pedSim.setExtraPedestrianPositions(walkerPositions);
        }

        const trafficSim = ctx.shared && ctx.shared.trafficSim;
        if (trafficSim && typeof trafficSim.syncCitizenVehicles === 'function') {
          if (pedSim && typeof pedSim.getActivePedestrianPositions === 'function' && typeof trafficSim.setExternalPedestrians === 'function') {
            trafficSim.setExternalPedestrians(pedSim.getActivePedestrianPositions());
          }
          const { carTrips, bikeTrips } = citizenSim.getActiveVehicleTrips();
          trafficSim.syncCitizenVehicles(carTrips, bikeTrips, ctx.clock || null);
        }

        if (ctx.shared) {
          ctx.shared.citizensTelemetry = citizenSim.getTelemetry();
        }
      }

      if (pedSim && ctx.shared) {
        ctx.shared.occupiedCrosswalks = pedSim.getOccupiedCrosswalks();
        ctx.shared.pedStats = pedSim.getStats();
      }
    },

    getDrawables(cam, ctx) {
      const camDpr = (cam && typeof cam.dpr === 'number' && cam.dpr > 0)
        ? cam.dpr
        : ((typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const cssZoom = (cam && typeof cam.scale === 'number' && cam.scale > 0)
        ? (cam.scale / camDpr)
        : (ctx.s / Math.max(0.1, ctx.wScale || 1));
      if ((!pedSim && !citizenSim) || cssZoom < 0.25) {
        counts = { roadPeds: 0, busStopCommuters: 0, citizensOutdoor: 0 };
        cachedInspectables = [];
        return [];
      }

      const { worldW, worldH, wScale, tSec, mode, depthMgr } = ctx;
      const isMoving = !!(cam && cam.moving);
      const buildInspectables = !isMoving && cssZoom >= 0.35;
      const pedItems = pedSim ? pedSim.getDrawablePedestrians(worldW, worldH, wScale, cam, depthMgr) : [];
      const citizenItems = citizenSim
        ? citizenSim.getDrawableCitizens(worldW, worldH, wScale, cam, depthMgr, ctx.weather || null)
        : [];
      const drawables = [];
      const inspectables = [];
      counts = { roadPeds: 0, busStopCommuters: 0, citizensOutdoor: citizenItems.length };

      for (let i = 0; i < pedItems.length; i++) {
        const pItem = pedItems[i];
        if (
          pItem.role === 'bus_rider'
          && (pItem.state === 'queue_bus' || pItem.state === 'boarding' || pItem.state === 'alighting')
        ) {
          counts.busStopCommuters++;
        } else {
          counts.roadPeds++;
        }

        if (buildInspectables) {
          const isInhab = !!pItem.inhabitantName;
          inspectables.push({
            kind: 'pedestrian',
            id: pItem.id,
            inhabitantId: pItem.inhabitantId || null,
            wx: pItem.pos.wx,
            wy: pItem.pos.wy,
            radiusCss: 8,
            title: isInhab ? pItem.inhabitantName : (pItem.tripLabel || 'Villager · Kilchberg'),
            sub: isInhab
              ? `${pItem.inhabitantRole || 'Kilchberg Resident'} · ${pItem.activityLabel || pItem.state.replace(/_/g, ' ')}`
              : `Purposeful Footpath Trip · ${pItem.state.replace(/_/g, ' ')}`,
            specs: isInhab
              ? [
                  ['Resident', pItem.inhabitantName],
                  ['Home', pItem.homeLabel || pItem.originName || 'Kilchberg'],
                  ['Activity', pItem.activityLabel || 'Walking'],
                  ['Destination', pItem.destName || 'Kilchberg'],
                ]
              : [
                  ['Origin', pItem.originName || 'Kilchberg'],
                  ['Destination', pItem.destName || 'Kilchberg'],
                  ['Role', pItem.role.replace(/_/g, ' ')],
                  ['Status', pItem.state.replace(/_/g, ' ')],
                ],
          });
        }

        const bounds = pItem.bounds || { ex: 4.5 * wScale, eyUp: 9.5 * wScale, eyDn: 3.5 * wScale };
        drawables.push({
          layer: 'ground_y',
          sortY: pItem.pos.wy,
          depthMasked: !isInRailUnderpass(pItem.pos.wx, pItem.pos.wy, worldW, worldH),
          wx: pItem.pos.wx,
          wy: pItem.pos.wy,
          bounds,
          d16: pItem.pos.d16,
          extraVertPx: 2.0,
          draw(targetCtx, drawCam) {
            drawPedestrianEntity(targetCtx, drawCam, pItem, wScale, mode, tSec);
          },
        });
      }

      for (let i = 0; i < citizenItems.length; i++) {
        const cItem = citizenItems[i];
        counts.roadPeds++;

        if (buildInspectables) {
          inspectables.push({
            kind: 'citizen',
            id: cItem.id,
            citizenId: cItem.citizenId,
            inhabitantId: cItem.inhabitantId,
            label: cItem.inhabitantName,
            role: cItem.inhabitantRole,
            activity: cItem.activity,
            wx: cItem.pos.wx,
            wy: cItem.pos.wy,
            radiusCss: 8,
            title: cItem.inhabitantName,
            sub: `${cItem.inhabitantRole} · ${cItem.activityLabel}`,
            specs: [
              ['Citizen', cItem.inhabitantName],
              ['Role', cItem.inhabitantRole],
              ['Home', cItem.homeLabel || cItem.originName || 'Kilchberg'],
              ['Activity', cItem.activityLabel || 'Walking'],
              ['Destination', cItem.destName || 'Kilchberg'],
            ],
          });
        }

        const bounds = cItem.bounds || { ex: 4.5 * wScale, eyUp: 9.5 * wScale, eyDn: 3.5 * wScale };
        drawables.push({
          layer: 'ground_y',
          sortY: cItem.pos.wy,
          depthMasked: !isInRailUnderpass(cItem.pos.wx, cItem.pos.wy, worldW, worldH),
          wx: cItem.pos.wx,
          wy: cItem.pos.wy,
          bounds,
          d16: cItem.pos.d16,
          extraVertPx: 2.0,
          draw(targetCtx, drawCam) {
            drawPedestrianEntity(targetCtx, drawCam, cItem, wScale, mode, tSec);
          },
        });
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getFollowTarget(kind, ctx) {
      if (!citizenSim || !kind) return null;
      let snap = null;
      if (kind === 'citizen') {
        const targetId = (ctx && ctx.shared && ctx.shared.followedCitizenId) || null;
        snap = targetId ? citizenSim.getCitizenById(targetId) : citizenSim.getSelectedCitizen();
      } else if (typeof kind === 'string' && kind.startsWith('citizen:')) {
        snap = citizenSim.getCitizenById(kind.slice(8));
      }
      if (snap && Number.isFinite(snap.u) && Number.isFinite(snap.v)) {
        const worldW = (ctx && ctx.worldW) || 1;
        const worldH = (ctx && ctx.worldH) || 1;
        return {
          wx: snap.u * worldW,
          wy: snap.v * worldH,
          citizenId: snap.id,
        };
      }
      return null;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getLivingCounts() {
      return { ...counts };
    },

    getSimStats() {
      return pedSim ? pedSim.getStats() : null;
    },

    destroy() {
      if (unsubInhabSpecs) {
        unsubInhabSpecs();
        unsubInhabSpecs = null;
      }
      pedSim = null;
      citizenSim = null;
      cachedInspectables = [];
    },
  };
}

