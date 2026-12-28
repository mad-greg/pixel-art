/**
 * The people of Kilchberg: its 2,000 invented residents, those who come in to work and the visitors of the day, each with a plan of their own.
 *
 * Where they go and how they get there is decided in docs/js/town/; this plugin draws them and tells about them.
 */

import { townOf, stepTown } from '../../town/town.js?v=23.3';
import { drawPerson } from '../people.js?v=23.3';

export function createPedestriansPlugin() {
  let town = null;
  let undo = null;
  let counts = { roadPeds: 0, busStopCommuters: 0, citizensOutdoor: 0 };
  let cachedInspectables = [];

  return {
    id: 'pedestrians',
    name: 'Purposeful Kilchberg Pedestrians & Citizens',
    category: 'people',
    layers: ['ground_y'],
    priority: 35,
    enabledByDefault: true,

    init(ctx) {
      if (undo) undo();
      undo = null;
      town = townOf(ctx);
      const { specs } = ctx;
      if (town && specs && typeof specs.getInhabitants === 'function') {
        const tell = () => town.citizenSim.setCitizens(typeof specs.getPopulation === 'function' ? specs.getPopulation() : specs.getInhabitants() || []);
        tell();
        if (typeof specs.onChange === 'function') undo = specs.onChange('inhabitants', tell);
      }
      if (ctx.shared) {
        ctx.shared.pedSim = town ? town.pedSim : null;
        ctx.shared.citizenSim = town ? town.citizenSim : null;
        ctx.shared.citizensTelemetry = town ? town.citizenSim.getTelemetry() : null;
      }
      counts = { roadPeds: 0, busStopCommuters: 0, citizensOutdoor: 0 };
      cachedInspectables = [];
    },

    update(_dt, ctx) {
      if (town) stepTown(town, ctx);
    },

    getDrawables(cam, ctx) {
      const dpr = cam && cam.dpr > 0 ? cam.dpr : ((typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const zoom = cam && cam.scale > 0 ? cam.scale / dpr : ctx.s / Math.max(0.1, ctx.wScale || 1);
      counts = { roadPeds: 0, busStopCommuters: 0, citizensOutdoor: 0 };
      cachedInspectables = [];
      if (!town || zoom < 0.25) return [];

      const { worldW, worldH, wScale, tSec, mode, depthMgr } = ctx;
      const looking = (!(cam && cam.moving && !cam.tapping) && zoom >= 0.2) || !!(ctx.shared && ctx.shared.followedId);
      const drawables = [], followed = (ctx.shared && ctx.shared.followedId) || null;
      const put = (item) => {
        counts.roadPeds++;
        if (item.citizenId) counts.citizensOutdoor++; else if (item.state === 'queue_bus') counts.busStopCommuters++;
        if (looking) {
          const c = item.citizenId; const doing = item.activityLabel;
          cachedInspectables.push({
            kind: c ? 'citizen' : 'pedestrian', id: item.id, citizenId: c || null, inhabitantId: c || null, label: item.inhabitantName, role: item.inhabitantRole, activity: item.activity, wx: item.pos.wx, wy: item.pos.wy, radiusCss: 8,
            title: c ? item.inhabitantName : 'Villager · Kilchberg', sub: c ? `${item.inhabitantRole} · ${doing}` : `${item.originName} → ${item.destName}`,
            specs: c
              ? [['Citizen', item.inhabitantName], ['Role', item.inhabitantRole], ['Home', item.homeLabel || 'Kilchberg'], ['Activity', doing], ['Destination', item.destName]]
              : [['Origin', item.originName], ['Destination', item.destName], ['Role', item.role.replace(/_/g, ' ')], ['Status', item.state.replace(/_/g, ' ')]],
          });
        }
        drawables.push({
          layer: 'ground_y', sortY: item.pos.wy, depthMasked: true, wx: item.pos.wx, wy: item.pos.wy, bounds: item.bounds, d16: item.pos.d16, extraVertPx: 2.0,
          draw(g, c) { drawPerson(g, c, item, wScale, mode, tSec); },
        });
        // whoever is followed shows through trees and roofs
        const { wx, wy, d16 } = item.pos;
        if (followed && (item.citizenId === followed || item.id === followed) && depthMgr && depthMgr.isOccludedAt && (depthMgr.isOccludedAt(wx, wy, d16, worldW, worldH) || depthMgr.isOccludedAt(wx, wy - 6 * wScale, d16, worldW, worldH))) {
          drawables.push({ layer: 'overlay', draw(g, c) { drawPerson(g, c, { ...item, alpha: (item.alpha === undefined ? 1 : item.alpha) * 0.55 }, wScale, mode, tSec); } });
        }
      };
      for (const p of town.pedSim.getDrawablePedestrians(worldW, worldH, wScale, cam, depthMgr)) put(p);
      for (const p of town.citizenSim.getDrawableCitizens(worldW, worldH, wScale, cam, depthMgr)) put(p);
      return drawables;
    },

    getFollowTarget(kind, ctx) {
      if (!town || !kind) return null;
      let id = null;
      if (kind === 'citizen') { const who = ctx && ctx.shared && ctx.shared.followedCitizenId ? null : town.citizenSim.getSelectedCitizen(); id = who ? who.id : ctx && ctx.shared && ctx.shared.followedCitizenId; } else if (kind.startsWith('citizen:')) id = kind.slice(8);
      const at = id ? town.citizenSim.whereIs(id) : null;               // nobody to follow while they are at home or out of town
      if (!at || !Number.isFinite(at.u) || !Number.isFinite(at.v)) return null;
      return { wx: at.u * ((ctx && ctx.worldW) || 1), wy: at.v * ((ctx && ctx.worldH) || 1), citizenId: id };
    },

    getInspectables() {
      return cachedInspectables;
    },

    getLivingCounts() {
      return { ...counts };
    },

    getSimStats() {
      return town ? town.pedSim.getStats() : null;
    },

    destroy() {
      if (undo) undo();
      undo = null;
      town = null;
      cachedInspectables = [];
    },
  };
}
