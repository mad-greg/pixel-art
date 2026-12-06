#!/usr/bin/env node
/**
 * Deep citizen & pedestrian behavior bug scout for Kilchberg ZH.
 */
import fs from 'node:fs';
import { createPedestrianSim } from '../docs/js/sim/pedestrians.js';
import { createMultimodalRouter } from '../docs/js/sim/router.js';
import { createCitizenSim } from '../docs/js/sim/citizens.js';
import { uvToMeters, metersToUv } from '../docs/js/sim/spatial.js';
import { createKilchbergClock } from '../docs/js/living/clock.js';

const animData = JSON.parse(fs.readFileSync('docs/data/kilchberg_animations.json', 'utf8'));
const interactiveData = JSON.parse(fs.readFileSync('docs/data/kilchberg_interactive.json', 'utf8'));
const placesData = JSON.parse(fs.readFileSync('docs/data/kilchberg_places.json', 'utf8'));
const citizensJson = JSON.parse(fs.readFileSync('docs/data/kilchberg_citizens.json', 'utf8'));
const citizens = citizensJson.citizens || citizensJson;

const W = animData.canvas_width || 28024;
const H = animData.canvas_height || 12373;

// 1. Static audit of kilchberg_citizens.json schedules
let schedOverlaps = 0;
let schedGaps = 0;
let badTimes = 0;
let kidsNight = 0;
let badMode = 0;
for (const c of citizens) {
  for (const key of ['routine', 'weekendRoutine']) {
    const r = c[key];
    if (!Array.isArray(r) || r.length === 0) { badTimes++; continue; }
    let prevEnd = 0;
    for (let i = 0; i < r.length; i++) {
      const slot = r[i];
      if (typeof slot.startMin !== 'number' || typeof slot.endMin !== 'number' || slot.endMin <= slot.startMin) {
        badTimes++;
      }
      if (i > 0 && slot.startMin < prevEnd) schedOverlaps++;
      if (i > 0 && slot.startMin > prevEnd) schedGaps++;
      prevEnd = slot.endMin;
      if (c.ageGroup === 'child' && (slot.startMin >= 22 * 60 || slot.endMin <= 6 * 60) && slot.activity !== 'home' && slot.activity !== 'sleep') {
        kidsNight++;
      }
    }
  }
}
console.log('=== STATIC CITIZEN SCHEDULE AUDIT ===');
console.log({ count: citizens.length, schedOverlaps, schedGaps, badTimes, kidsNight });

// Build spatial index of buildings (meters)
const bldgs = (interactiveData.buildings || []).map((b) => {
  const m = uvToMeters(b.u, b.v);
  return { id: b.id, xM: m.xM, yM: m.yM, type: b.type, h: b.h || 6 };
});

// Build road lane centerline samples (meters) for road-encroachment check
const roadSamples = [];
for (const rd of animData.roads || []) {
  if (rd.kind === 'motorway') continue;
  for (let i = 0; i < rd.pts.length; i += 2) {
    const m = uvToMeters(rd.pts[i][0], rd.pts[i][1]);
    roadSamples.push({ roadId: rd.id, xM: m.xM, yM: m.yM });
  }
}
const cwMeters = (animData.network?.crosswalks || []).map((cw) => {
  const m = uvToMeters(cw.u, cw.v);
  return { id: cw.id, xM: m.xM, yM: m.yM };
});

// Shoreline east boundary (Seestrasse east side -> lake is east/higher E, i.e., xM > shoreXM at same yM)
const shorePts = (animData.roads || [])
  .find((r) => r.id === 'seestrasse_sb')?.pts.map((p) => uvToMeters(p[0], p[1])) || [];

function isNearCrosswalk(xM, yM) {
  for (const cw of cwMeters) {
    if (Math.hypot(xM - cw.xM, yM - cw.yM) < 8.0) return true;
  }
  return false;
}

function minDistToRoadCenter(xM, yM) {
  let best = 1e9;
  let bestId = null;
  for (let i = 0; i < roadSamples.length; i++) {
    const s = roadSamples[i];
    const dx = xM - s.xM;
    if (dx > 5 || dx < -5) continue;
    const dy = yM - s.yM;
    if (dy > 5 || dy < -5) continue;
    const d = Math.hypot(dx, dy);
    if (d < best) { best = d; bestId = s.roadId; }
  }
  return { d: best, roadId: bestId };
}

function minDistToBuilding(xM, yM) {
  let best = 1e9;
  let bestB = null;
  for (let i = 0; i < bldgs.length; i++) {
    const b = bldgs[i];
    const dx = xM - b.xM;
    if (dx > 6 || dx < -6) continue;
    const dy = yM - b.yM;
    if (dy > 6 || dy < -6) continue;
    const d = Math.hypot(dx, dy);
    if (d < best) { best = d; bestB = b; }
  }
  return { d: best, bldg: bestB };
}

// 2. Dynamic audit across schedule boundaries & normal times
const router = createMultimodalRouter(animData, interactiveData, placesData);
const citizenSim = createCitizenSim({ animData, interactiveData, placesData, router, citizens });
const pedSim = createPedestrianSim(animData);

const clock = createKilchbergClock({ mode: 'live' });
clock.setDayOfWeekOverride(3); // Wednesday

let walkTeleports = [];
let boundaryTeleports = [];
let inRoadCount = 0;
let inRoadSamples = [];
let inBldgCount = 0;
let inBldgSamples = [];
let badD16Count = 0;
let badD16Samples = [];
let stuckWalkers = 0;
let pedBadD16 = 0;
let pedInRoad = 0;
let pedTeleports = [];

const testWindows = [
  { name: '07:59->08:01 boundary', startMin: 7 * 60 + 59.5, durationSec: 60 },
  { name: '11:59->12:01 boundary', startMin: 11 * 60 + 59.5, durationSec: 60 },
  { name: '17:29->17:31 evening', startMin: 17 * 60 + 29.5, durationSec: 60 },
];

const fullCam = { offsetX: 0, offsetY: 0, scale: 1, viewW: W, viewH: H };
for (const win of testWindows) {
  const prevCit = new Map();
  const prevPed = new Map();
  const stuckTrack = new Map();
  let t = 60;
  for (let step = 0; step <= win.durationSec * 2; step++) {
    const curMin = win.startMin + (step * 0.5) / 60;
    clock.setManualMinutes(curMin);
    const snap = clock.sample(Date.now(), t);
    citizenSim.update(snap, t, 'day', { weather: { mode: 'sunny', precip: 0 } });
    pedSim.setClockSnapshot(snap);
    pedSim.updateToTime(t, 'day', null, true);

    const drawCits = citizenSim.getDrawableCitizens(W, H, 1.0, fullCam, null, { mode: 'sunny', precip: 0 });
    const seenC = new Set();
    for (const c of drawCits) {
      seenC.add(c.id);
      const u = c.pos.wx / W;
      const v = c.pos.wy / H;
      const m = uvToMeters(u, v);

      // d16 check
      if (!c.pos.d16 || c.pos.d16 === 0 || c.pos.d16 === 32000) {
        badD16Count++;
        if (badD16Samples.length < 5) badD16Samples.push({ id: c.id, state: c.state, d16: c.pos.d16, activity: c.activity });
      }

      // Teleport check (0.5s step -> max walk speed ~2 m/s = 1.0m, allow 3.0m)
      const prev = prevCit.get(c.id);
      if (prev) {
        const d = Math.hypot(m.xM - prev.xM, m.yM - prev.yM);
        if (d > 3.5) {
          if (prev.activity !== c.activity) {
            boundaryTeleports.push({ id: c.id, fromAct: prev.activity, toAct: c.activity, jumpM: +d.toFixed(1), min: +curMin.toFixed(2) });
          } else {
            walkTeleports.push({ id: c.id, state: c.state, act: c.activity, jumpM: +d.toFixed(1), min: +curMin.toFixed(2) });
          }
        }
        // Stuck check
        if (c.state === 'walk_edge' || c.state === 'walking') {
          if (d < 0.02) {
            stuckTrack.set(c.id, (stuckTrack.get(c.id) || 0) + 1);
          } else {
            stuckTrack.set(c.id, 0);
          }
        }
      }
      prevCit.set(c.id, { xM: m.xM, yM: m.yM, activity: c.activity });

      // Road center check (standing or walking within 0.85m of a vehicle lane center, not on crosswalk)
      if (step % 10 === 0 && !isNearCrosswalk(m.xM, m.yM)) {
        const rd = minDistToRoadCenter(m.xM, m.yM);
        if (rd.d < 0.85) {
          inRoadCount++;
          if (inRoadSamples.length < 8) {
            inRoadSamples.push({ id: c.id, state: c.state, act: c.activity, road: rd.roadId, distM: +rd.d.toFixed(2), u: +u.toFixed(5), v: +v.toFixed(5) });
          }
        }
        // Building center check (< 2.0m from a building center while walking mid-route)
        if (c.state === 'walk_edge' || c.state === 'walking') {
          const bl = minDistToBuilding(m.xM, m.yM);
          if (bl.d < 2.0) {
            inBldgCount++;
            if (inBldgSamples.length < 8) {
              inBldgSamples.push({ id: c.id, state: c.state, bldgId: bl.bldg.id, type: bl.bldg.type, distM: +bl.d.toFixed(2), u: +u.toFixed(5), v: +v.toFixed(5) });
            }
          }
        }
      }
    }
    for (const k of prevCit.keys()) {
      if (!seenC.has(k)) prevCit.delete(k);
    }

    // Also check ambient pedSim
    const drawPeds = pedSim.getDrawablePedestrians(W, H, 1.0, fullCam, null);
    for (const p of drawPeds) {
      if (!p.pos.d16 || p.pos.d16 === 0 || p.pos.d16 === 32000) pedBadD16++;
      const u = p.pos.wx / W;
      const v = p.pos.wy / H;
      const m = uvToMeters(u, v);
      const prev = prevPed.get(p.id);
      if (prev) {
        const d = Math.hypot(m.xM - prev.xM, m.yM - prev.yM);
        if (d > 4.0 && d < 200) {
          pedTeleports.push({ id: p.id, state: p.state, prevState: prev.state, jumpM: +d.toFixed(1) });
        }
      }
      prevPed.set(p.id, { xM: m.xM, yM: m.yM, state: p.state });
      if (step % 10 === 0 && p.state !== 'crossing_cw' && !isNearCrosswalk(m.xM, m.yM)) {
        const rd = minDistToRoadCenter(m.xM, m.yM);
        if (rd.d < 0.85) pedInRoad++;
      }
    }

    t += 0.5;
  }
  for (const [, cnt] of stuckTrack) {
    if (cnt >= 16) stuckWalkers++;
  }
}

console.log('\n=== DYNAMIC CITIZEN & PEDESTRIAN AUDIT ===');
console.log({
  walkTeleports: walkTeleports.length,
  boundaryTeleports: boundaryTeleports.length,
  inRoadCount,
  inBldgCount,
  badD16Count,
  stuckWalkers,
  pedBadD16,
  pedInRoad,
  pedTeleports: pedTeleports.length,
});
if (walkTeleports.length) console.log('walkTeleports sample:', walkTeleports.slice(0, 8));
if (boundaryTeleports.length) console.log('boundaryTeleports sample:', boundaryTeleports.slice(0, 8));
if (inRoadSamples.length) console.log('inRoadSamples:', inRoadSamples);
if (inBldgSamples.length) console.log('inBldgSamples:', inBldgSamples);
if (badD16Samples.length) console.log('badD16Samples:', badD16Samples);
if (pedTeleports.length) console.log('pedTeleports sample:', pedTeleports.slice(0, 8));
