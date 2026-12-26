/**
 * Everything that drives in Kilchberg: ZVV buses, cars, lorries, cyclists, the post, residents at the wheel and parked cars.
 *
 * Who goes where, and who waits for whom, is decided in docs/js/town/ (streets, vehicles, people and their day). This plugin keeps
 * that town in step with the picture and draws its vehicles.
 */

import { townOf, stepTown } from '../../town/town.js?v=21.0';
import { formatRoadName } from '../../sim/schedule.js?v=21.0';
import { drawArticulatedBus, drawBicycle, drawBus, drawCar, drawLorry, drawPostScooter } from '../../render/wheels.js?v=21.0';

/** How far a vehicle reaches around its place in the picture (metres-ish units of wScale): half length, sides, above, below, metres to look above the ground. */
const REACH = {
  bus: { long: 24, side: 9, up: 16, down: 7, glow: 46, high: 6.5 },
  truck: { long: 22, side: 9, up: 15, down: 8, glow: 40, high: 4.5 },
  car: { long: 12, side: 7, up: 11, down: 6, glow: 40, high: 3.0 },
  scooter: { long: 0, side: 8, up: 11, down: 5, glow: 0, high: 2.5 },
  bike: { long: 0, side: 7, up: 11, down: 4, glow: 7, high: 2.0 },
};

export function createTrafficPlugin() {
  let town = null;
  let sim = null;
  let undo = [];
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
      for (const f of undo) f();
      undo = [];
      town = townOf(ctx);
      sim = town ? town.trafficSim : null;
      const specs = ctx.specs;
      const list = (get, domain) => {
        try {
          if (specs && typeof specs[get] === 'function') return specs[get]();
          return specs && typeof specs.list === 'function' ? specs.list(domain) : null;
        } catch { return null; }
      };
      const keep = (domain, get, set) => {
        const now = list(get, domain);
        if (Array.isArray(now)) set(now);
        if (specs && typeof specs.onChange === 'function') {
          try {
            const off = specs.onChange(domain, () => { const next = list(get, domain); if (sim && Array.isArray(next)) set(next); });
            if (typeof off === 'function') undo.push(off);
          } catch { /* the registry does not know this kind */ }
        }
      };
      if (sim) {
        keep('bus', 'getBusRoutes', (v) => sim.setBusRouteSpecs(v));
        keep('postal', 'getPostalRoutes', (v) => sim.setPostalSpecs(v));
      }
      ctx.shared.trafficSim = sim;
      if (typeof globalThis !== 'undefined') globalThis.__trafficDebug = { get sim() { return sim; }, get shared() { return ctx.shared; }, get town() { return town; } };
      counts = { cars: 0, buses: 0, cyclists: 0, postal: 0 };
      cachedInspectables = [];
    },

    update(_dt, ctx) {
      if (!town) return;
      stepTown(town, ctx);
      ctx.shared.lastSimSnapshot = sim.getTransitSnapshot();
      ctx.shared.busTelemetry = ctx.shared.postalTelemetry = ctx.shared.transitTrafficTelemetry = null;     // asked of the town when somebody wants them
    },

    getDrawables(cam, ctx) {
      if (!town) return [];
      const { worldW, worldH, wScale, tSec, mode, isNight, isSunset, s, depthMgr } = ctx;
      const hasDepth = !!(depthMgr && depthMgr.hasDepthMap && depthMgr.hasDepthMap());
      const dpr = cam && cam.dpr > 0 ? cam.dpr : ((typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const zoom = cam && cam.scale > 0 ? cam.scale / dpr : s / Math.max(0.1, wScale || 1);
      const far = zoom < 0.25;                                         // seen from far away: hidden as a whole or not at all
      const looking = !(cam && cam.moving) && zoom >= 0.35;
      const canCull = !!(cam && cam.scale > 0 && cam.width > 0 && cam.height > 0);
      const drawables = [];
      const inspectables = [];
      counts = { cars: 0, buses: 0, cyclists: 0, postal: 0 };

      const w = ctx.weather || null;
      const sky = (w && w.condition) || 'sunny';
      const overcast = sky === 'rain' || sky === 'snow' || sky === 'fog' || (sky === 'cloudy' && w.cloudCoverPct >= 82);
      const wetness = w && Number.isFinite(w.wetness) ? w.wetness : (sky === 'rain' ? 0.78 : (sky === 'snow' ? 0.25 : 0));
      const cold = !!(w && (w.season === 'winter' || (Number.isFinite(w.temperatureC) && w.temperatureC <= 4)));

      const veh = sim.getDrawableVehicles(worldW, worldH, wScale);
      ctx.shared._frameDrawableVehicles = { tSec, mode, worldW, worldH, wScale, data: veh };

      const inPicture = (p, margin) => {
        if (!canCull) return true;
        const x = p.wx * cam.scale + cam.offsetX; const y = p.wy * cam.scale + cam.offsetY;
        return x > -margin && x < cam.width + margin && y > -margin && y < cam.height + margin;
      };
      /** One vehicle: into the list when it can be seen. */
      const put = (item, kind, draw, about = null, sortY = item.pos.wy, still = null) => {
        const r = REACH[kind]; const p = item.pos;
        if (!inPicture(p, (kind === 'bus' ? 120 : 72) * dpr)) return;
        if (looking && about) inspectables.push({ wx: p.wx, wy: p.wy, id: item.id, ...about() });
        if (item.signals) { item.signals.overcast = overcast; item.signals.wetness = wetness; }
        const a = item.alpha === undefined ? 1 : item.alpha;
        const paint = a > 0.99 ? draw : (g, c) => { const was = g.globalAlpha; g.globalAlpha = was * a; try { draw(g, c); } finally { g.globalAlpha = was; } };
        if (far) {
          if (hasDepth && depthMgr.isOccludedAt(p.wx, p.wy, p.d16, worldW, worldH)) return;
          drawables.push({ layer: 'ground_y', sortY, depthMasked: false, draw: paint });
          return;
        }
        const lit = item.signals && item.signals.parked ? 0 : (isNight ? r.glow : (isSunset ? r.glow * 0.85 : 0));
        const tx = Math.abs(p.tx) * r.long; const ty = Math.abs(p.ty) * r.long;
        drawables.push({
          layer: 'ground_y', sortY, depthMasked: true, wx: p.wx, wy: p.wy, d16: p.d16, extraVertPx: r.high, draw: paint, still: a > 0.99 ? still : null, body: hasDepth && item.on ? sim.bodyOf(item, worldW, worldH) : null,
          bounds: { ex: (tx + r.side + 3 + lit) * wScale, eyUp: (ty + r.up + lit * 0.55) * wScale, eyDn: (ty + r.down + 1 + lit * 0.55) * wScale },
        });
      };

      for (const b of veh.buses) {
        counts.buses++;
        const line = b.routeNum || '161';
        const about = () => {
          const i = b.info(), late = i.lateSec === null ? '' : i.lateSec < 60 ? 'On time' : `${Math.round(i.lateSec / 60)} min late`;
          return {
            kind: 'bus', radiusCss: 14, title: i.tripLabel, sub: b.isDwelling ? (i.inService ? 'At the stop, people get on and off' : 'Waiting') : i.inService ? 'In service' : 'On the way from or to the depot',
            specs: [['Line', `ZVV ${line}`], ...(i.destination ? [['To', i.destination]] : []), ...(late ? [['Timetable', late]] : []),
              ['Vehicle', b.type === 'bus_artic' ? 'Articulated 18 m' : 'Standard 12 m'], ['Speed', `${Math.round(b.signals.speedKmh)} km/h`]],
          };
        };
        if (b.type === 'bus_artic') {
          put(b, 'bus', (g, c) => drawArticulatedBus(g, c, b.pRear, b.pMidRear, b.pMidFront, b.pFront, wScale, mode, tSec, b.speedRatio, b.isDwelling, b.signals), about, Math.max(b.pFront.wy, b.pRear.wy) - 1.5 * wScale);
        } else put(b, 'bus', (g, c) => drawBus(g, c, b.pos, wScale, mode, tSec, b.speedRatio, b.isDwelling, b.signals), about);
      }

      for (const c of veh.cars) {
        counts.cars++;
        const sig = c.signals; const fast = c.corridor === 'a3_motorway'; const big = c.vehicleClass === 'truck'; const van = c.vehicleClass === 'van';
        const street = fast ? 'A3 Motorway' : formatRoadName(c.roadId || 'Kilchberg');
        const about = () => ({
          kind: 'car', radiusCss: big ? 13 : 10, title: c.tripLabel || `Local Traffic · ${street}`,
          sub: sig.overtaking ? 'Overtaking with room to spare' : (sig.braking ? 'Braking / giving way' : `En route along ${street}`),
          specs: [['Type', big ? 'Heavy Truck (LKW)' : (van ? 'Delivery Van' : 'Passenger Car')], ['Status', sig.overtaking ? 'Overtaking' : (sig.braking ? 'Yielding / Braking' : 'Cruising')],
            ['Speed', `${Math.round(sig.speedKmh)} km/h`], ['Street', street]],
        });
        if (big) put(c, 'truck', (g, cm) => drawLorry(g, cm, c.pos, c.colorIdx, wScale, mode, tSec, sig), about);
        else put(c, 'car', (g, cm) => { drawCar(g, cm, c.pos, c.colorIdx, wScale, mode, tSec, sig); if (cold && !fast && s >= 1.1) breath(g, cm, c, tSec, s, wScale, isNight); }, about);
      }

      for (const c of veh.citizenCars) {
        counts.cars++;
        put(c, 'car', (g, cm) => drawCar(g, cm, c.pos, c.colorIdx, wScale, mode, tSec, c.signals), () => ({
          kind: 'citizen', id: c.citizenId, citizenId: c.citizenId, radiusCss: 11, title: c.tripLabel || `${c.name} (Car)`, sub: 'Driving in Kilchberg',
          specs: [['Driver', c.name], ['Mode', 'Private Car'], ['Speed', `${Math.round(c.signals.speedKmh)} km/h`]],
        }));
      }

      if (!far) {
        for (const c of [...veh.cyclists, ...veh.citizenBikes]) {
          counts.cyclists++;
          put(c, 'bike', (g, cm) => drawBicycle(g, cm, c.pos, c.colorIdx, wScale, mode, tSec), () => (c.citizenId
            ? { kind: 'citizen', id: c.citizenId, citizenId: c.citizenId, radiusCss: 10, title: c.tripLabel, sub: 'Cycling in Kilchberg', specs: [['Rider', c.name], ['Mode', 'Bicycle'], ['Speed', `${Math.round(c.signals.speedKmh)} km/h`]] }
            : { kind: 'cyclist', radiusCss: 9, title: 'Cyclist', sub: c.tripLabel || 'Riding through Kilchberg', specs: [['Mode', 'Bicycle'], ['Status', 'Active Ride'], ['Speed', `${Math.round(c.signals.speedKmh)} km/h`]] }));
        }
      }

      for (const p of [...veh.postalVans, ...veh.postalScooters]) {
        const van = p.pos && veh.postalVans.includes(p);
        counts.postal++; if (van) counts.cars++;
        put(p, van ? 'car' : 'scooter', (g, cm) => (van ? drawCar(g, cm, p.pos, 4, wScale, mode, tSec, p.signals) : drawPostScooter(g, cm, p.pos, wScale, mode, tSec, p.signals)), () => ({
          kind: 'postal', radiusCss: 12, title: p.tripLabel || `Die Post · ${p.sector}`, sub: p.isDwelling ? `Delivering at ${p.currentStop}` : `En route to ${p.nextStop} (${p.sector})`,
          specs: [['Operator', 'Die Post · Filiale 8802'], ['Vehicle', van ? 'Parcel Van (Paketwagen)' : 'KYBURZ DXP E-Scooter'], ['Sector', p.sector || 'Kilchberg'], ['Status', p.isDwelling ? 'Delivering' : 'On the round']],
        }));
      }

      for (const c of veh.parked) {
        if (c.own) continue;                                           // drawn by whoever it belongs to
        put(c, 'car', (g, cm) => drawCar(g, cm, c.pos, c.colorIdx, wScale, mode, tSec, c.signals), c.citizenId ? () => ({
          kind: 'citizen', id: c.citizenId, citizenId: c.citizenId, radiusCss: 9, title: `${c.name}'s car`, sub: 'Parked', specs: [['Owner', c.name], ['Status', 'Parked']],
        }) : null, c.pos.wy, `${c.id}:${c.colorIdx}:${mode}:${overcast ? 1 : 0}`);
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getFollowTarget(kind, ctx) {
      if (!sim || (kind !== 'bus' && kind !== 'postal')) return null;
      return sim.getFollowTarget(kind, ctx.worldW, ctx.worldH);
    },

    getAudioSignals(ctx) {
      if (!sim) return [];
      const veh = sim.getDrawableVehicles(ctx.worldW, ctx.worldH, ctx.wScale);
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
        const isMotorway = c.corridor === 'a3_motorway';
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
      return sim ? sim.getStats() : null;
    },

    getTransitSnapshot() {
      return sim ? sim.getTransitSnapshot() : null;
    },

    getBusTelemetry() {
      return sim ? sim.getBusTelemetry() : [];
    },

    getPostalTelemetry() {
      return sim ? sim.getPostalTelemetry() : [];
    },

    getTransitTrafficTelemetry() {
      return sim ? sim.getTransitTrafficTelemetry() : null;
    },

    getTransitTelemetry() {
      return sim ? sim.getTransitTrafficTelemetry() : null;
    },

    destroy() {
      for (const f of undo) f();
      undo = [];
      town = sim = null;
      cachedInspectables = [];
    },
  };
}

/** Breath of the exhaust on a cold day. */
function breath(g, cam, c, tSec, s, wScale, isNight) {
  const rear = 9.6 * wScale; const seed = Math.abs(c.colorIdx || 0) * 1.37;
  const x = cam.offsetX + (c.pos.wx - c.pos.tx * rear) * cam.scale; const y = cam.offsetY + (c.pos.wy - c.pos.ty * rear) * cam.scale;
  for (let i = 0; i < 3; i++) {
    const a = (tSec * 0.9 + seed + i / 3) % 1;
    g.fillStyle = `rgba(${isNight ? '186,204,228' : '240,244,250'},${((1 - a) * (isNight ? 0.20 : 0.34)).toFixed(3)})`;
    g.beginPath();
    g.arc(x - c.pos.tx * a * 5 * s, y - c.pos.ty * a * 5 * s - a * 3 * s, (0.6 + a * 1.5) * s, 0, 6.2832);
    g.fill();
  }
}
