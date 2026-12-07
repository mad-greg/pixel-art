#!/usr/bin/env node
/**
 * Fast, thorough Node.js audit for Kilchberg Traffic + Citizens + Pedestrians.
 * Exercises the exact production ES modules with the real JSON datasets and specs.
 */
import fs from 'node:fs';
import { createTrafficSim } from '../docs/js/sim/traffic.js';
import { createPedestrianSim } from '../docs/js/sim/pedestrians.js';
import { createMultimodalRouter } from '../docs/js/sim/router.js';
import { createCitizenSim } from '../docs/js/sim/citizens.js';
import { uvToMeters, metersToUv } from '../docs/js/sim/spatial.js';
import { createKilchbergClock } from '../docs/js/living/clock.js';
import { ZVV_KILCHBERG_ROUTES } from '../docs/js/specs/zvv_kilchberg.js';
import { SWISS_POST_KILCHBERG_ROUTES } from '../docs/js/specs/postal_kilchberg.js';

const animData = JSON.parse(fs.readFileSync('docs/data/kilchberg_animations.json', 'utf8'));
const interactiveData = JSON.parse(fs.readFileSync('docs/data/kilchberg_interactive.json', 'utf8'));
const placesData = JSON.parse(fs.readFileSync('docs/data/kilchberg_places.json', 'utf8'));
const citizensData = JSON.parse(fs.readFileSync('docs/data/kilchberg_citizens.json', 'utf8'));

const W = animData.canvas_width || 28024;
const H = animData.canvas_height || 12373;
const wScale = 1.0;

const SIZE = {
  car: [4.2, 1.7],
  citizen_car: [4.2, 1.7],
  van: [5.0, 1.9],
  parcel_van: [5.0, 1.9],
  truck: [9.5, 2.3],
  bus: [11.5, 2.4],
  bus_artic: [17.5, 2.4],
};

function toBox(kind, cat, pos, extra) {
  const u = pos.wx / W;
  const v = pos.wy / H;
  const m = uvToMeters(u, v);
  const m2 = uvToMeters(u + pos.tx / W, v + pos.ty / H);
  let hx = m2.xM - m.xM;
  let hy = m2.yM - m.yM;
  const hm = Math.hypot(hx, hy) || 1;
  hx /= hm;
  hy /= hm;
  const sz = SIZE[kind] || SIZE.car;
  return {
    kind, cat,
    id: extra.id,
    road: extra.road || '',
    corridor: extra.corridor || '',
    x: m.xM, y: m.yM, hx, hy,
    hl: extra.hl || sz[0] / 2,
    hw: sz[1] / 2,
    group: extra.group || null,
  };
}

function obbPen(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const axes = [[a.hx, a.hy], [-a.hy, a.hx], [b.hx, b.hy], [-b.hy, b.hx]];
  let minPen = 1e9;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = axes[i];
    const ra = a.hl * Math.abs(a.hx * ax + a.hy * ay) + a.hw * Math.abs(-a.hy * ax + a.hx * ay);
    const rb = b.hl * Math.abs(b.hx * ax + b.hy * ay) + b.hw * Math.abs(-b.hy * ax + b.hx * ay);
    const pen = ra + rb - Math.abs(dx * ax + dy * ay);
    if (pen <= 0) return 0;
    if (pen < minPen) minPen = pen;
  }
  return minPen;
}

function extractBoxes(d) {
  const boxes = [];
  for (const b of d.buses) {
    if (b.type === 'bus_artic' && b.pFront && b.pRear) {
      for (const [p0, p1, half] of [[b.pFront, b.pMidFront, ':F'], [b.pMidRear, b.pRear, ':R']]) {
        const pos = { wx: (p0.wx + p1.wx) / 2, wy: (p0.wy + p1.wy) / 2, tx: p0.tx, ty: p0.ty };
        boxes.push(toBox('bus', 'bus', pos, { id: b.id + half, road: b.roadId, hl: 4.5, group: b.id }));
      }
    } else {
      boxes.push(toBox('bus', 'bus', b.pos, { id: b.id, road: b.roadId }));
    }
  }
  for (const c of d.cars) {
    boxes.push(toBox(c.type, 'car', c.pos, { id: c.id, road: c.roadId, corridor: c.corridor }));
  }
  for (const c of d.postalVans) {
    boxes.push(toBox('parcel_van', 'postal', c.pos, { id: c.id, road: c.roadId }));
  }
  for (const c of d.citizenCars) {
    boxes.push(toBox('citizen_car', 'citizen', c.pos, { id: c.id, road: c.roadId }));
  }
  return boxes;
}

function makeClockSnap(hour, minute, dow = 3, opts = {}) {
  const clock = createKilchbergClock({ mode: 'live' });
  clock.setDayOfWeekOverride(dow);
  clock.setManualMinutes(hour * 60 + minute);
  if (opts.speedMultiplier) clock.setSpeedMultiplier(opts.speedMultiplier);
  const snap = clock.sample(Date.now(), opts.tSec || 0);
  if (opts.isTimelapse) {
    snap.isTimelapse = true;
    snap.timelapseMotionRate = opts.timelapseMotionRate || 6;
  }
  return { clock, snap };
}

function runScenario(label, hour, minute, dow, durationSec, dt = 0.05, opts = {}) {
  const trafficSim = createTrafficSim(animData);
  trafficSim.setBusRouteSpecs(ZVV_KILCHBERG_ROUTES);
  trafficSim.setPostalSpecs(SWISS_POST_KILCHBERG_ROUTES);

  const pedSim = createPedestrianSim(animData);
  const router = createMultimodalRouter(animData, interactiveData, placesData);
  const citizenSim = createCitizenSim({
    animData,
    interactiveData,
    placesData,
    router,
    citizens: citizensData.citizens || citizensData,
  });

  const clock = createKilchbergClock({ mode: 'live' });
  clock.setDayOfWeekOverride(dow);
  clock.setManualMinutes(hour * 60 + minute);
  if (opts.clockRate && opts.clockRate !== 1) {
    clock.setSpeedMultiplier(opts.clockRate);
  }
  const mode = (hour >= 21 || hour < 6) ? 'night' : ((hour >= 18 || hour < 7) ? 'sunset' : 'day');
  let nowMs = 1744000000000;

  let t = 60.0;
  let overlapFrames = 0;
  let overlapPairs = 0;
  let teleportCount = 0;
  let maxTeleportM = 0;
  const teleportExamples = [];
  const byClass = {};
  const worst = new Map();
  let prevPos = new Map();
  let totalFrames = 0;
  let maxVeh = 0;
  let minSepNonOverlap = 999;

  // Deadlock check: track continuous seconds any non-postal, non-dwelling vehicle stays at v < 0.3 m/s
  const stuckSec = new Map();
  const maxStuck = new Map();
  let deadlockedCount = 0;

  // Citizen checks
  let citizenTeleports = 0;
  let citizenBadD16 = 0;
  let citizenNaN = 0;
  let citizenInRoad = 0;
  const prevCitPos = new Map();
  const citTeleportEx = [];

  const steps = Math.round(durationSec / dt);
  for (let stepIdx = 0; stepIdx <= steps; stepIdx++) {
    const snap = clock.sample(nowMs, t);
    if (opts.isTimelapse) {
      snap.isTimelapse = true;
      snap.timelapseMotionRate = opts.timelapseMotionRate || 6;
    }
    nowMs += dt * 1000;

    // Mimic exact LivingEngine plugin order: traffic (priority 30) -> pedestrians (priority 35)
    trafficSim.setCrosswalkOverrideMode(true);
    if (pedSim) {
      trafficSim.setExternalPedestrianStats(pedSim.getStats());
      trafficSim.setExternalPedestrians(pedSim.getActivePedestrianPositions());
    }
    const liveSnap = trafficSim.updateToTime(t, mode, pedSim.getOccupiedCrosswalks(), true, snap);
    const grid = trafficSim.getSpatialGrid();
    pedSim.setSpatialGrid(grid);
    pedSim.setClockSnapshot(snap);
    pedSim.updateToTime(t, mode, liveSnap, true);

    citizenSim.update(snap, t, mode, {
      weather: { mode: 'sunny', precip: 0 },
      spatialGrid: grid,
      transitSnapshot: liveSnap,
      postalTelemetry: trafficSim.getPostalTelemetry(),
    });
    pedSim.setExtraPedestrianPositions(citizenSim.getActiveWalkerPositions());
    trafficSim.setExternalPedestrians(pedSim.getActivePedestrianPositions());
    const { carTrips, bikeTrips } = citizenSim.getActiveVehicleTrips();
    trafficSim.syncCitizenVehicles(carTrips, bikeTrips, snap);

    // Track deadlock durations (every 0.2s)
    if (!opts.isTimelapse && stepIdx >= 4 && stepIdx % 4 === 0) {
      const vehs = trafficSim.getActiveVehiclePositions();
      const seen = new Set();
      for (const v of vehs) {
        seen.add(v.id);
        if (v.id.startsWith('post_') || v.id.startsWith('feeder:')) continue;
        if (v.v < 0.3) {
          const s = (stuckSec.get(v.id) || 0) + 0.2;
          stuckSec.set(v.id, s);
          const prevMax = maxStuck.get(v.id);
          if (!prevMax || s > prevMax.s) maxStuck.set(v.id, { id: v.id, s: +s.toFixed(1), t: +t.toFixed(1) });
        } else {
          stuckSec.set(v.id, 0);
        }
      }
      for (const k of stuckSec.keys()) if (!seen.has(k)) stuckSec.delete(k);
    }

    // Sample drawn vehicles
    if (stepIdx >= 4 && stepIdx % 2 === 0) {
      const drawable = trafficSim.getDrawableVehicles(W, H, wScale);
      const boxes = extractBoxes(drawable);
      totalFrames++;
      if (boxes.length > maxVeh) maxVeh = boxes.length;

      // Teleport check (consecutive sampled frames = 2*dt = 0.1s; max normal move at 35 m/s = 3.5m)
      const nextPos = new Map();
      for (const b of boxes) {
        nextPos.set(b.id, b);
        const prev = prevPos.get(b.id);
        if (prev && b.corridor !== 'a3_motorway') {
          const dist = Math.hypot(b.x - prev.x, b.y - prev.y);
          // Ignore road-end wrap (> 100m)
          if (dist > 3.8 && dist < 100) {
            teleportCount++;
            if (dist > maxTeleportM) maxTeleportM = dist;
            if (teleportExamples.length < 6) {
              teleportExamples.push({ id: b.id, cat: b.cat, road: b.road, jumpM: +dist.toFixed(2), t: +t.toFixed(2) });
            }
          }
        }
      }
      prevPos = nextPos;

      // Pairwise OBB check
      let hits = 0;
      for (let i = 0; i < boxes.length; i++) {
        const a = boxes[i];
        for (let j = i + 1; j < boxes.length; j++) {
          const b = boxes[j];
          if (a.group && a.group === b.group) continue;
          const am = a.corridor === 'a3_motorway';
          const bm = b.corridor === 'a3_motorway';
          if (am !== bm) continue;
          if (Math.abs(a.x - b.x) > 22 || Math.abs(a.y - b.y) > 22) continue;
          const pen = obbPen(a, b);
          if (pen > 0.15) {
            hits++;
            const cls = [a.cat + ':' + a.road, b.cat + ':' + b.road].sort().join(' | ');
            byClass[cls] = (byClass[cls] || 0) + 1;
            const key = [a.id, b.id].sort().join(' x ');
            const ex = worst.get(key);
            if (!ex || ex.pen < pen) {
              const uv = metersToUv(a.x, a.y);
              worst.set(key, { key, cls, pen: +pen.toFixed(2), t: +t.toFixed(2), u: +uv.u.toFixed(5), v: +uv.v.toFixed(5) });
            }
          } else {
            const centerD = Math.hypot(a.x - b.x, a.y - b.y) - (a.hl + b.hl);
            if (centerD > 0 && centerD < minSepNonOverlap) minSepNonOverlap = centerD;
          }
        }
      }
      if (hits) {
        overlapFrames++;
        overlapPairs += hits;
      }

      // Check citizen walkers
      const walkers = citizenSim.getActiveWalkerPositions();
      const nextCit = new Map();
      for (const w of walkers) {
        if (!Number.isFinite(w.u) || !Number.isFinite(w.v)) {
          citizenNaN++;
          continue;
        }
        const m = uvToMeters(w.u, w.v);
        nextCit.set(w.id, m);
        const prev = prevCitPos.get(w.id);
        if (prev) {
          const d = Math.hypot(m.xM - prev.xM, m.yM - prev.yM);
          if (d > 4.0) {
            citizenTeleports++;
            if (citTeleportEx.length < 5) {
              citTeleportEx.push({ id: w.id, jumpM: +d.toFixed(2), state: w.state, t: +t.toFixed(2) });
            }
          }
        }
      }
      prevCitPos.clear();
      for (const [k, v] of nextCit) prevCitPos.set(k, v);
    }

    t += dt;
  }

  const deadlocked = [...maxStuck.values()].filter((x) => x.s >= 18.0).sort((a, b) => b.s - a.s);
  deadlockedCount = deadlocked.length;

  console.log(`\n=== ${label} (${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')} dow=${dow}, ${durationSec}s) ===`);
  console.log(`  frames=${totalFrames} maxVeh=${maxVeh} overlapFrames=${overlapFrames} overlapPairs=${overlapPairs} uniquePairs=${worst.size} teleports=${teleportCount} (max ${maxTeleportM.toFixed(2)}m) deadlocks(>=18s)=${deadlockedCount}`);
  if (deadlocked.length) {
    console.log(`    deadlocked:`, JSON.stringify(deadlocked.slice(0, 6)));
  }
  for (const [cls, cnt] of Object.entries(byClass).sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    console.log(`    ${String(cnt).padStart(5)}  ${cls}`);
  }
  for (const w of [...worst.values()].sort((a, b) => b.pen - a.pen).slice(0, 5)) {
    console.log(`    worst: ${w.key} pen=${w.pen}m @ t=${w.t} (${w.u},${w.v}) [${w.cls}]`);
  }
  if (teleportExamples.length) {
    console.log(`    teleports:`, JSON.stringify(teleportExamples));
  }
  if (citizenTeleports || citizenNaN) {
    console.log(`    citizens: teleports=${citizenTeleports} NaN=${citizenNaN}`, JSON.stringify(citTeleportEx));
  }
  return { overlapPairs, teleportCount, citizenTeleports, deadlockedCount };
}

let totalOv = 0;
let totalTp = 0;
let totalDl = 0;
for (const [lbl, hh, mm, dow, dur, opts] of [
  ['09:25 Cloudy (Deadlock Repro)', 9, 25, 1, 120, {}],
  ['Morning Rush', 7, 45, 3, 60, {}],
  ['Midday', 12, 10, 3, 45, {}],
  ['Evening Rush', 17, 30, 3, 60, {}],
  ['Night', 22, 40, 3, 25, {}],
  ['Sunday Afternoon', 14, 0, 0, 25, {}],
  ['Timelapse Sweep', 7, 50, 3, 12, { isTimelapse: true, timelapseMotionRate: 6, clockRate: 60 }],
]) {
  const r = runScenario(lbl, hh, mm, dow, dur, 0.05, opts);
  totalOv += r.overlapPairs;
  totalTp += r.teleportCount;
  totalDl += r.deadlockedCount;
}
console.log(`\nSUMMARY: totalOverlapPairs=${totalOv}, totalDeadlocks=${totalDl}, totalTeleports=${totalTp}`);
if (totalDl > 0) {
  process.exitCode = 1;
}
