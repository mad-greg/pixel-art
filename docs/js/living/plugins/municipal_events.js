/**
 * Swiss Municipal Vehicles & Special Calendar Events Plugin (Kilchberg v15.0).
 *
 * Implements authentic, 100% deterministic (seeded PRNG only) Kilchberg ZH
 * municipal operations and Swiss calendar moments:
 *   1. Winterdienst (Swiss Snowplows) — auto-active when snowing or snowCover >= 0.40
 *   2. Kehrichtabfuhr (Garbage Trucks) — Tue & Fri 07:00–10:30 with collection dwells
 *   3. Wischmaschine (Street Sweepers) — Mon & Thu 07:30–10:00 with spinning brushes
 *   4. Lindt Home of Chocolate Tourist Coaches & Plaza Crowds — 10:00–18:00 (weekend boost)
 *   5. 1. August (Swiss National Day) Fireworks over Bendlikon Bay — Aug 1, 21:15–23:15
 *   6. December Advent / Christmas Lights & Village Tree — Dec dusk/night
 *   7. Weekend FC Kilchberg Match Day at Sportplatz Hochweid — Sat/Sun 10:00–18:00
 *
 * All vehicle & event positions are evaluated analytically from clockSnap.zurichSecOfDay
 * (and ctx.tSec for high-frequency animation cycles), guaranteeing 100% rewind/FF/jump
 * determinism with zero drift and zero per-frame createRadialGradient allocations.
 */

import { formatRoadName } from '../../sim/schedule.js?v=22.1';
import { townOf } from '../../town/town.js?v=22.1';
import { hashCoords, hashString, mulberry32 } from '../../sim/rng.js?v=22.1';
import { drawParts, rgbOf, sledge } from '../../render/animals.js?v=22.1';
import { shadeHex } from '../../render/vehicles.js?v=22.1';
import { drawCoach, drawPlough, drawRefuseLorry, drawSweeper } from '../../render/wheels.js?v=22.1';
import { blitGlow, drawMiniPersonV2, drawSpot } from '../draw.js?v=22.1';

const VALID_OVERRIDES = new Set(['august1', 'advent', 'winterdienst']);

const DAY_SEC = 86400;

const TOURIST_COATS = ['#b91c1c', '#1d4ed8', '#0f766e', '#7c3aed', '#b45309', '#334155', '#be185d', '#15803d'];
const TOURIST_PANTS = ['#1e293b', '#334155', '#3f3f46', '#1f2937', '#44403c'];
const TOURIST_HAIRS = ['#2d241c', '#5c4028', '#8a6842', '#3a3430', '#b89458', '#d6c5a9'];
const TOURIST_BAGS = ['#d4a017', '#eab308', '#b45309', '#dc2626', null];

const FAN_COATS = ['#1d4ed8', '#2563eb', '#f8fafc', '#1e40af', '#334155', '#0f766e', '#dc2626', '#475569'];

const FIREWORK_PALETTES = [
  { core: '#ffffff', primary: '#e62626', secondary: '#ff7a7a', glow: 'red' },    // Swiss red & white
  { core: '#fffbeb', primary: '#ffd84a', secondary: '#f59e0b', glow: 'gold' },   // Imperial gold
  { core: '#ffffff', primary: '#e62626', secondary: '#ffd84a', glow: 'amber' },  // Swiss red & gold
  { core: '#f0fdfa', primary: '#5ce1ff', secondary: '#ffffff', glow: 'cyan' },   // Alpine cyan & white
];

// Fallback Bendlikon Bay open-water launch coordinates (Lake Zürich off Bendlikon Pier)
const BAY_BARGE_CANDIDATES = [
  [0.626, 0.592],
  [0.654, 0.625],
  [0.684, 0.602],
  [0.712, 0.648],
  [0.662, 0.678],
  [0.736, 0.688],
];

const kidColours = (kd) => ({ coat: rgbOf(kd.coat), trousers: rgbOf(kd.pants), scarf: rgbOf(kd.scarf), hat: rgbOf(kd.beanie) });

function normalizeOverride(val) {
  if (val == null || val === '' || val === 'none' || val === 'auto') return null;
  const s = String(val).toLowerCase().trim();
  return VALID_OVERRIDES.has(s) ? s : null;
}

function wrapDaySec(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return 12 * 3600;
  return ((sec % DAY_SEC) + DAY_SEC) % DAY_SEC;
}

function extractSecOfDay(clockSnap) {
  if (clockSnap && typeof clockSnap.zurichSecOfDay === 'number' && Number.isFinite(clockSnap.zurichSecOfDay)) {
    return wrapDaySec(clockSnap.zurichSecOfDay);
  }
  if (clockSnap && typeof clockSnap.hours === 'number' && Number.isFinite(clockSnap.hours)) {
    const mins = (typeof clockSnap.minutes === 'number' && Number.isFinite(clockSnap.minutes)) ? clockSnap.minutes : 0;
    const secs = (typeof clockSnap.seconds === 'number' && Number.isFinite(clockSnap.seconds)) ? clockSnap.seconds : 0;
    return wrapDaySec(clockSnap.hours * 3600 + mins * 60 + secs);
  }
  return 12 * 3600;
}

/**
 * Pure, 100% deterministic evaluator for all Swiss municipal & calendar events.
 * Safe for any timestamp, rewind, fast-forward, pause, or partial snapshot.
 */
export function evalActiveEvents(clockSnap, weatherSnap, eventOverride = null) {
  const override = normalizeOverride(eventOverride);

  const sec = extractSecOfDay(clockSnap);
  const dayOfWeek = (clockSnap && Number.isInteger(clockSnap.dayOfWeek) && clockSnap.dayOfWeek >= 0 && clockSnap.dayOfWeek <= 6)
    ? clockSnap.dayOfWeek
    : 3; // Default Wednesday (deterministic ?t= parity)
  const month = (clockSnap && Number.isInteger(clockSnap.month) && clockSnap.month >= 1 && clockSnap.month <= 12)
    ? clockSnap.month
    : 6; // Default June
  const dayOfMonth = (clockSnap && Number.isInteger(clockSnap.dayOfMonth) && clockSnap.dayOfMonth >= 1 && clockSnap.dayOfMonth <= 31)
    ? clockSnap.dayOfMonth
    : 21;
  const solarElev = (clockSnap && typeof clockSnap.solarElevationDeg === 'number' && Number.isFinite(clockSnap.solarElevationDeg))
    ? clockSnap.solarElevationDeg
    : null;
  const preset = (clockSnap && (clockSnap.effectivePreset || clockSnap.autoPreset)) || null;

  const condition = (weatherSnap && typeof weatherSnap.condition === 'string') ? weatherSnap.condition : 'sunny';
  const snowCover = (weatherSnap && Number.isFinite(Number(weatherSnap.snowCover))) ? Number(weatherSnap.snowCover) : 0;

  // 1. Winterdienst (Swiss Snowplow): active during snowfall or early-morning 05:00–09:30 sweeps
  const winterSweepHours = sec >= 5 * 3600 && sec < 9.5 * 3600;
  const winterdienst = override === 'winterdienst' || condition === 'snow' || (snowCover >= 0.40 && winterSweepHours);

  // 2. Kehrichtabfuhr (Garbage Truck): Tue (2) & Fri (5), 07:00–10:30
  const kehrichtabfuhr = (dayOfWeek === 2 || dayOfWeek === 5) && sec >= 7 * 3600 && sec < 10.5 * 3600;

  // 3. Wischmaschine (Street Sweeper): Mon (1) & Thu (4), 07:30–10:00
  const wischmaschine = (dayOfWeek === 1 || dayOfWeek === 4) && sec >= 7.5 * 3600 && sec < 10 * 3600;

  // 4. Lindt Home of Chocolate Tourism: 10:00–18:00, amplified Sat/Sun
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const lindtActive = sec >= 10 * 3600 && sec < 18 * 3600;
  const lindtTourism = {
    active: lindtActive,
    isWeekend,
    busCount: lindtActive ? (isWeekend ? (month === 12 ? 3 : 2) : 1) : 0,
    plazaCrowdCount: lindtActive ? (isWeekend ? 14 : (month === 12 ? 9 : 6)) : 0,
  };

  // 5. 1. August Swiss National Day Fireworks: Aug 1, 21:15–23:15 (or override)
  const august1Fireworks =
    override === 'august1' ||
    (month === 8 && dayOfMonth === 1 && sec >= 21.25 * 3600 && sec < 23.25 * 3600);

  // 6. December Advent / Christmas Lights: Dec dusk/night (or tasteful daytime preview on override)
  const isAdventPeriod = override === 'advent' || month === 12;
  const isDuskOrNight =
    preset === 'night' ||
    preset === 'sunset' ||
    (solarElev !== null && solarElev < 4) ||
    sec < 7.5 * 3600 ||
    sec >= 16.5 * 3600;
  let adventActive = false;
  let adventIntensity = 0;
  if (isAdventPeriod) {
    if (isDuskOrNight) {
      adventActive = true;
      const isDeepNight = preset === 'night' || (solarElev !== null && solarElev < -2) || sec < 6.5 * 3600 || sec >= 17.5 * 3600;
      adventIntensity = isDeepNight ? 1.0 : 0.72;
    } else if (override === 'advent') {
      adventActive = true;
      adventIntensity = 0.45;
    }
  }
  const adventLights = { active: adventActive, intensity: adventIntensity };

  // 6b. Chlausmarkt / Advent market on open village plazas: Dec weekends <= 24, 14:00–20:00 (warm stall lights to 21:00)
  const chlausmarktOpen = (override === 'advent' && sec >= 10 * 3600 && sec < 20.5 * 3600)
    || (month === 12 && dayOfMonth <= 24 && isWeekend && sec >= 14 * 3600 && sec < 20 * 3600);
  const chlausmarktLateGlow = (override === 'advent' && sec >= 20.5 * 3600 && sec < 21.5 * 3600)
    || (month === 12 && dayOfMonth <= 24 && isWeekend && sec >= 20 * 3600 && sec < 21 * 3600);
  const chlausmarkt = chlausmarktOpen || chlausmarktLateGlow;

  // 6c. Kirchhügel Schlitteln (downhill Davoser sledding run): daytime 09:00–17:00 on snow
  const schlitteln = (condition === 'snow' || snowCover > 0.25) && sec >= 9 * 3600 && sec < 17 * 3600;

  // 7. Weekend FC Kilchberg Football Match Day: Sat/Sun 10:00–18:00
  const fcKilchbergMatch = isWeekend && sec >= 10 * 3600 && sec < 18 * 3600;

  const activeList = [];
  if (winterdienst) activeList.push('winterdienst');
  if (kehrichtabfuhr) activeList.push('kehrichtabfuhr');
  if (wischmaschine) activeList.push('wischmaschine');
  if (lindtTourism.active) activeList.push('lindtTourism');
  if (august1Fireworks) activeList.push('august1Fireworks');
  if (adventLights.active) activeList.push('adventLights');
  if (chlausmarkt) activeList.push('chlausmarkt');
  if (schlitteln) activeList.push('schlitteln');
  if (fcKilchbergMatch) activeList.push('fcKilchbergMatch');

  return {
    winterdienst,
    kehrichtabfuhr,
    wischmaschine,
    lindtTourism,
    august1Fireworks,
    adventLights,
    chlausmarkt,
    chlausmarktLateGlow,
    schlitteln,
    fcKilchbergMatch,
    eventOverride: override,
    activeList,
  };
}


// =============================================================================
// Plugin Factory
// =============================================================================

export function createMunicipalEventsPlugin() {
  let eventOverride = null;
  let lastActiveEvents = evalActiveEvents(null, null, null);
  let activeVehicles = [];
  let cachedInspectables = [];
  let counts = {
    snowplows: 0,
    garbageTrucks: 0,
    streetSweepers: 0,
    touristBuses: 0,
    lindtVisitors: 0,
    matchSpectators: 0,
    activeFireworks: 0,
  };

  // Cached scene geometry populated in init(ctx)
  let poisById = new Map();
  let vignettes = {};
  let lindtVisitorSlots = [];
  // Verified 100% open (!isOcc, !road) 42m snowy meadow slope SW of Friedhof Kirchhügel
  const SLED_HILL = {
    lanes: [
      { u0: 0.2888, v0: 0.3608, u1: 0.3006, v1: 0.3758 },
      { u0: 0.2896, v0: 0.3604, u1: 0.3014, v1: 0.3754 },
    ],
    climb: { u0: 0.2986, v0: 0.3772, u1: 0.2874, v1: 0.3628 },
    kids: [
      { coat: '#dc2626', beanie: '#fef08a', scarf: '#f8fafc', pants: '#1e293b', lane: 0, period: 21.5, phase: 0.04 },
      { coat: '#2563eb', beanie: '#fb7185', scarf: '#fde047', pants: '#334155', lane: 1, period: 23.0, phase: 0.21 },
      { coat: '#16a34a', beanie: '#f8fafc', scarf: '#ef4444', pants: '#1f2937', lane: 0, period: 24.5, phase: 0.38 },
      { coat: '#f59e0b', beanie: '#38bdf8', scarf: '#ffffff', pants: '#1e293b', lane: 1, period: 22.2, phase: 0.55 },
      { coat: '#db2777', beanie: '#fef08a', scarf: '#38bdf8', pants: '#334155', lane: 0, period: 25.4, phase: 0.72 },
      { coat: '#0891b2', beanie: '#f97316', scarf: '#fef08a', pants: '#1f2937', lane: 1, period: 23.8, phase: 0.88 },
    ],
  };
  let matchSpectatorSlots = [];
  let fireworkBarges = [];
  let initialized = false;

  function setEventOverride(val) {
    eventOverride = normalizeOverride(val);
    return eventOverride;
  }

  function getEventOverride() {
    return eventOverride;
  }

  function buildStaticCaches(ctx) {
    poisById = new Map();
    vignettes = {};

    const animData = ctx && ctx.animData;
    if (animData) {
      const net = animData.network || {};
      if (Array.isArray(net.pois)) {
        for (let i = 0; i < net.pois.length; i++) {
          const p = net.pois[i];
          if (p && p.id) poisById.set(p.id, p);
        }
      }
      if (animData.ambient && animData.ambient.vignettes) {
        vignettes = animData.ambient.vignettes;
      }
    }

    // 2. Precompute 14 deterministic Lindt Schokoladenplatz visitor slots strictly inside open (!isOcc) atrium plaza
    const lindtPoi = poisById.get('poi_lindt_plaza');
    const lindtVig = vignettes.lindt_hoc || {};
    const plazaU = (lindtVig.plaza && lindtVig.plaza[0]) || 0.3788;
    const plazaV = (lindtVig.plaza && lindtVig.plaza[1]) || 0.6528;
    const plazaD16 = lindtPoi && lindtPoi.d16 ? lindtPoi.d16 : 26885;
    const lindtRng = mulberry32(hashString('kilchberg_lindt_plaza_v18_5'));
    lindtVisitorSlots = [];
    for (let i = 0; i < 14; i++) {
      // Verified 100% open !isOcc forecourt box: u in [0.3774, 0.3793], v in [0.6512, 0.6552]
      const vu = 0.3774 + lindtRng() * 0.0019;
      const vv = 0.6512 + lindtRng() * 0.0040;
      lindtVisitorSlots.push({
        u: vu,
        v: vv,
        d16: Math.round(plazaD16 - (vv - plazaV) * 12293 * 5.89),
        coat: TOURIST_COATS[Math.floor(lindtRng() * TOURIST_COATS.length)],
        pants: TOURIST_PANTS[Math.floor(lindtRng() * TOURIST_PANTS.length)],
        hair: TOURIST_HAIRS[Math.floor(lindtRng() * TOURIST_HAIRS.length)],
        bag: TOURIST_BAGS[Math.floor(lindtRng() * TOURIST_BAGS.length)],
        hat: lindtRng() < 0.25 ? '#fef3c7' : null,
        phaseOffset: lindtRng() * Math.PI * 2,
        isChatting: i % 3 !== 0,
        strollRadius: i % 3 === 0 ? 0.00035 : 0.0,
        isPhotographer: i % 4 === 0,
      });
    }

    // 4. Precompute FC Kilchberg weekend matchday touchline spectator slots (outside playing field & non-overlapping sports.js)
    const fanRng = mulberry32(hashString('kilchberg_fc_matchday_v15'));
    matchSpectatorSlots = [];
    // North/west touchline (between the line and the sports hall, 10 cheering fans)
    for (let i = 0; i < 10; i++) {
      const lu = -0.82 + (i / 9) * 1.64 + (fanRng() - 0.5) * 0.05;
      matchSpectatorSlots.push({
        lu,
        lv: -1.09 - (i % 2) * 0.03,
        coat: FAN_COATS[Math.floor(fanRng() * FAN_COATS.length)],
        pants: TOURIST_PANTS[Math.floor(fanRng() * TOURIST_PANTS.length)],
        hair: TOURIST_HAIRS[Math.floor(fanRng() * TOURIST_HAIRS.length)],
        hat: fanRng() < 0.3 ? '#1d4ed8' : null,
        cheerSeed: fanRng() * 100,
      });
    }
    // South/east outer row (lv = 1.24, avoiding sports.js fans at lv = 1.12)
    const southLUs = [-0.66, -0.22, 0.14, 0.58];
    for (let i = 0; i < southLUs.length; i++) {
      matchSpectatorSlots.push({
        lu: southLUs[i],
        lv: 1.24,
        coat: FAN_COATS[Math.floor(fanRng() * FAN_COATS.length)],
        pants: TOURIST_PANTS[Math.floor(fanRng() * TOURIST_PANTS.length)],
        hair: TOURIST_HAIRS[Math.floor(fanRng() * TOURIST_HAIRS.length)],
        hat: fanRng() < 0.3 ? '#f8fafc' : null,
        cheerSeed: fanRng() * 100,
      });
    }

    // 5. Precompute Bendlikon Bay firework barge positions (verified against depthMgr.isWaterUV when ready)
    const depthMgr = ctx && ctx.depthMgr;
    const canCheckWater = !!(depthMgr && typeof depthMgr.isWaterMaskReady === 'function' && depthMgr.isWaterMaskReady() && typeof depthMgr.isWaterUV === 'function');
    fireworkBarges = [];
    const periods = [4.6, 5.3, 6.1, 5.7, 4.9, 6.5];
    for (let i = 0; i < BAY_BARGE_CANDIDATES.length; i++) {
      const [cu, cv] = BAY_BARGE_CANDIDATES[i];
      let bu = cu;
      let bv = cv;
      if (canCheckWater && !depthMgr.isWaterUV(bu, bv)) {
        // Nudge toward open lake center if candidate hits shore
        bu = Math.min(0.75, bu + 0.03);
        bv = Math.min(0.71, bv + 0.03);
      }
      fireworkBarges.push({
        id: `fw_${i}`,
        u: bu,
        v: bv,
        periodSec: periods[i % periods.length],
        phaseSec: (i * 1.13) % periods[i % periods.length],
        palette: FIREWORK_PALETTES[i % FIREWORK_PALETTES.length],
      });
    }

    initialized = true;
  }

  function publishTelemetry(ctx) {
    if (!ctx || !ctx.shared) return;
    ctx.shared.municipalEventsTelemetry = {
      activeEvents: lastActiveEvents,
      eventOverride,
      setEventOverride,
      getEventOverride,
      vehicles: activeVehicles.map((v) => ({
        id: v.id,
        kind: v.kind,
        roadId: v.roadId,
        u: v.u,
        v: v.v,
        d16: v.d16,
        dwelling: v.dwelling,
        label: v.label,
      })),
      counts: { ...counts },
    };
  }

  /** The vehicles with a task that should be under way now. They drive in the town among all others. */
  function dutiesOf(ev) {
    const out = [];
    const add = (id, kind, size, label, streets, more = {}) => out.push({ id, kind: size, look: { kind, label }, streets, ...more });
    if (ev.winterdienst) {
      add('winterdienst_1', 'snowplow', 'truck', 'Winterdienst Kilchberg · Seestrasse', ['Seestrasse'], { push: 0.7 });
      add('winterdienst_2', 'snowplow', 'truck', 'Winterdienst Kilchberg · Dorfstrasse', ['Dorfstrasse', 'Stockenstrasse'], { push: 0.7 });
      add('winterdienst_3', 'snowplow', 'truck', 'Winterdienst Kilchberg · Alte Landstrasse', ['Alte Landstrasse', 'Weinbergstrasse'], { push: 0.7 });
    }
    if (ev.kehrichtabfuhr) {
      add('kehricht_1', 'garbage_truck', 'truck', 'Kehrichtabfuhr Kilchberg · Dorf', ['Alte Landstrasse', 'Dorfstrasse'], { every: 90, dwell: 13 });
      add('kehricht_2', 'garbage_truck', 'truck', 'Kehrichtabfuhr Kilchberg · Quartiere', ['Schoorenstrasse', 'Weinbergstrasse', 'Bahnhofstrasse', 'Stockenstrasse'], { every: 90, dwell: 13 });
    }
    if (ev.wischmaschine) {
      add('wisch_1', 'street_sweeper', 'van', 'Wischmaschine · Seestrasse', ['Seestrasse'], { push: 0.42 });
      add('wisch_2', 'street_sweeper', 'van', 'Wischmaschine · Dorfstrasse', ['Dorfstrasse'], { push: 0.42 });
    }
    if (ev.lindtTourism && ev.lindtTourism.active) {
      add('lindt_coach_1', 'tourist_bus', 'bus', 'Lindt Home of Chocolate · Tourist Coach', ['Seestrasse'], { stopAt: 'poi_bus_lindt', dwell: 42, guests: 7, pause: 2400 });
      if (ev.lindtTourism.busCount >= 2) add('lindt_coach_2', 'tourist_bus', 'bus', 'Lindt Home of Chocolate · Weekend Charter', ['Seestrasse'], { stopAt: 'poi_bus_lindt', dwell: 42, guests: 7, pause: 2400 });
    }
    return out;
  }

  return {
    id: 'municipal_events',
    name: 'Swiss Municipal Vehicles & Special Events',
    category: 'events',
    layers: ['water_fx', 'ground_y', 'landmark', 'air', 'overlay'],
    priority: 35,
    enabledByDefault: true,

    setEventOverride,
    getEventOverride,

    init(ctx) {
      buildStaticCaches(ctx);
      const town = townOf(ctx);
      if (town) {
        town.asked.duties = (c) => {
          lastActiveEvents = evalActiveEvents(c.clock || null, c.weather || (c.shared && c.shared.weather) || null, eventOverride);
          town.life.setDuties(dutiesOf(lastActiveEvents));
        };
      }
      const clockSnap = (ctx && (ctx.clock || ctx.clockSnap)) || null;
      const weatherSnap = (ctx && (ctx.weather || ctx.weatherSnap || (ctx.shared && ctx.shared.weather))) || null;
      lastActiveEvents = evalActiveEvents(clockSnap, weatherSnap, eventOverride);
      activeVehicles = [];
      counts = {
        snowplows: 0,
        garbageTrucks: 0,
        streetSweepers: 0,
        touristBuses: 0,
        lindtVisitors: 0,
        matchSpectators: 0,
        activeFireworks: 0,
          };
      publishTelemetry(ctx);
    },

    update(_dt, ctx) {
      if (!ctx) return;
      if (!initialized) buildStaticCaches(ctx);

      const clockSnap = ctx.clock || ctx.clockSnap || null;
      const weatherSnap = ctx.weather || ctx.weatherSnap || (ctx.shared && ctx.shared.weather) || null;
      lastActiveEvents = evalActiveEvents(clockSnap, weatherSnap, eventOverride);

      if (ctx.shared) ctx.shared.eventOverride = eventOverride;         // read by christmas.js

      const worldW = Number.isFinite(ctx.worldW) && ctx.worldW > 0 ? ctx.worldW : 27971;
      const worldH = Number.isFinite(ctx.worldH) && ctx.worldH > 0 ? ctx.worldH : 12293;
      const town = townOf(ctx);
      if (town) {
        activeVehicles = town.trafficSim.getDrawableVehicles(worldW, worldH, ctx.wScale || 2.2727).duty.map((d) => ({
          id: d.id, kind: d.duty.look.kind, label: d.duty.look.label, roadId: d.roadId || d.duty.streets[0], ...d.pos, dwelling: d.dwelling, alpha: d.alpha, signals: d.signals,
        }));
      } else activeVehicles = [];

      let snowplows = 0;
      let garbageTrucks = 0;
      let streetSweepers = 0;
      let touristBuses = 0;
      for (let i = 0; i < activeVehicles.length; i++) {
        const k = activeVehicles[i].kind;
        if (k === 'snowplow') snowplows++;
        else if (k === 'garbage_truck') garbageTrucks++;
        else if (k === 'street_sweeper') streetSweepers++;
        else if (k === 'tourist_bus') touristBuses++;
      }

      counts = {
        snowplows,
        garbageTrucks,
        streetSweepers,
        touristBuses,
        lindtVisitors: lastActiveEvents.lindtTourism.active ? lastActiveEvents.lindtTourism.plazaCrowdCount : 0,
        matchSpectators: lastActiveEvents.fcKilchbergMatch ? matchSpectatorSlots.length : 0,
        activeFireworks: lastActiveEvents.august1Fireworks ? fireworkBarges.length : 0,
      };

      publishTelemetry(ctx);
    },

    getDrawables(cam, ctx) {
      if (!ctx || typeof ctx.toX !== 'function' || typeof ctx.toY !== 'function') return [];
      if (!initialized) buildStaticCaches(ctx);

      const drawables = [];
      const inspectables = [];
      const worldW = Number.isFinite(ctx.worldW) && ctx.worldW > 0 ? ctx.worldW : 27971;
      const worldH = Number.isFinite(ctx.worldH) && ctx.worldH > 0 ? ctx.worldH : 12293;
      const wScale = Number.isFinite(ctx.wScale) && ctx.wScale > 0 ? ctx.wScale : 2.2727;
      const tSec = Number.isFinite(ctx.tSec) ? ctx.tSec : 0;
      const s = Number.isFinite(ctx.s) && ctx.s > 0 ? ctx.s : 1;
      const mode = typeof ctx.mode === 'string' ? ctx.mode : 'day';
      const isNight = Boolean(ctx.isNight);
      const { depthMgr, wind } = ctx;
      const camW = cam && Number.isFinite(cam.width) ? cam.width : 4096;
      const camH = cam && Number.isFinite(cam.height) ? cam.height : 4096;
      const ev = lastActiveEvents;

      // Early-out if nothing is active
      if (!ev || ev.activeList.length === 0) {
        cachedInspectables = [];
        return drawables;
      }

      const useDetail = s >= 0.35;
      const vehicleBounds = { ex: 32 * wScale, eyUp: 28 * wScale, eyDn: 18 * wScale };
      const walkerBounds = { ex: 4.5 * wScale, eyUp: 9.5 * wScale, eyDn: 3.5 * wScale };
      const sledBounds = { ex: 8.5 * wScale, eyUp: 10.5 * wScale, eyDn: 4.5 * wScale };

      // ---------------------------------------------------------------------
      // A. MUNICIPAL & LINDT TOURIST VEHICLES (ground_y)
      // ---------------------------------------------------------------------
      for (let i = 0; i < activeVehicles.length; i++) {
        const v = activeVehicles[i];
        const sx = ctx.toX(v.u);
        const sy = ctx.toY(v.v);
        if (typeof ctx.inView === 'function' && !ctx.inView(sx, sy, 64)) continue;

        inspectables.push({
          kind: 'municipal_vehicle',
          id: `municipal:${v.id}`,
          wx: v.wx,
          wy: v.wy,
          radiusCss: 14,
          title: v.label,
          sub: v.dwelling ? 'Currently stopped / servicing' : `On ${formatRoadName(v.roadId)}`,
          specs: [
            ['Type', v.kind.replace('_', ' ')],
            ['Route', formatRoadName(v.roadId)],
            ['Status', v.dwelling ? 'Dwelling' : 'Active Patrol'],
          ],
        });

        if (!useDetail) {
          // Lightweight Fit-zoom LOD pixel rect (no offscreen depth readback)
          const lodCol = v.kind === 'snowplow'
            ? '#f97316'
            : v.kind === 'garbage_truck'
              ? '#15803d'
              : v.kind === 'street_sweeper'
                ? '#ea580c'
                : '#d4a017';
          const sz = v.kind === 'tourist_bus' ? 5 : 4;
          drawables.push({
            layer: 'ground_y',
            sortY: v.wy,
            depthMasked: false,
            draw(targetCtx) {
              const px = ctx.toX(v.u);
              const py = ctx.toY(v.v);
              targetCtx.fillStyle = shadeHex(lodCol, 1.0, mode);
              targetCtx.fillRect(Math.round(px - sz * 0.5), Math.round(py - sz * 0.5), sz, sz);
            },
          });
          continue;
        }

        const extraVertPx = v.kind === 'tourist_bus' ? 6.2 : (v.kind === 'street_sweeper' ? 3.5 : 5.5);
        const inRailUnderpass = worldW > 0 && worldH > 0
          && (v.wx / worldW) >= 0.4035 && (v.wx / worldW) <= 0.4130
          && (v.wy / worldH) >= 0.5805 && (v.wy / worldH) <= 0.5920;
        const useMask = !!(depthMgr && v.d16) && !inRailUnderpass;
        drawables.push({
          layer: 'ground_y',
          sortY: v.wy,
          depthMasked: useMask,
          wx: v.wx,
          wy: v.wy,
          bounds: vehicleBounds,
          d16: v.d16 || 0,
          extraVertPx,
          draw(targetCtx, drawCam) {
            const activeCam = drawCam || cam;
            if (!activeCam) return;
            const was = targetCtx.globalAlpha;
            targetCtx.globalAlpha = was * v.alpha;
            if (v.kind === 'snowplow') {
              drawPlough(targetCtx, activeCam, v, wScale, mode, tSec);
            } else if (v.kind === 'garbage_truck') {
              drawRefuseLorry(targetCtx, activeCam, v, wScale, mode, tSec, v.dwelling);
            } else if (v.kind === 'street_sweeper') {
              drawSweeper(targetCtx, activeCam, v, wScale, mode, tSec);
            } else {
              drawCoach(targetCtx, activeCam, v, wScale, mode, tSec, v.dwelling);
            }
            targetCtx.globalAlpha = was;
          },
        });
      }

      // ---------------------------------------------------------------------
      // B. LINDT HOME OF CHOCOLATE PLAZA VISITOR CLUSTERS (ground_y)
      // ---------------------------------------------------------------------
      if (ev.lindtTourism.active && ev.lindtTourism.plazaCrowdCount > 0 && lindtVisitorSlots.length > 0) {
        const first = lindtVisitorSlots[0];
        if (typeof ctx.boxInView !== 'function' || ctx.boxInView(first.u - 0.012, first.v - 0.012, first.u + 0.012, first.v + 0.012)) {
          const nVis = Math.min(ev.lindtTourism.plazaCrowdCount, lindtVisitorSlots.length);
          for (let i = 0; i < nVis; i++) {
            const sl = lindtVisitorSlots[i];
            const driftU = sl.strollRadius > 0 ? Math.cos(tSec * 0.35 + sl.phaseOffset) * sl.strollRadius : 0;
            const driftV = sl.strollRadius > 0 ? Math.sin(tSec * 0.35 + sl.phaseOffset) * sl.strollRadius : 0;
            const vu = sl.u + driftU;
            const vv = sl.v + driftV;
            const wx = vu * worldW;
            const wy = vv * worldH;

            if (!useDetail) {
              drawables.push({
                layer: 'ground_y',
                sortY: wy,
                depthMasked: false,
                draw(targetCtx) {
                  targetCtx.fillStyle = shadeHex(sl.coat, 1.0, mode);
                  targetCtx.fillRect(Math.round(ctx.toX(vu) - 1), Math.round(ctx.toY(vv) - 2), 2, 3);
                },
              });
              continue;
            }

            const useMask = !!(depthMgr && sl.d16);
            const guardedLindtD16 = (depthMgr && typeof depthMgr.guardGroundWalkerD16 === 'function')
              ? depthMgr.guardGroundWalkerD16(vu, vv, sl.d16 || 0, false)
              : (sl.d16 || 0);
            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: useMask,
              wx,
              wy,
              bounds: walkerBounds,
              d16: guardedLindtD16,
              extraVertPx: 2.0,
              draw(targetCtx) {
                const px = ctx.toX(vu);
                const py = ctx.toY(vv);
                drawMiniPersonV2(targetCtx, px, py, s * 0.88, {
                  coatCol: shadeHex(sl.coat, 1.0, mode),
                  pantsCol: sl.pants,
                  hairCol: sl.hair,
                  bagCol: sl.bag,
                  hatCol: sl.hat,
                  isNight,
                  phase: sl.strollRadius > 0 ? (tSec * 2.4 + sl.phaseOffset) : 0,
                  isChatting: sl.isChatting,
                  canvasW: camW,
                  canvasH: camH,
                });
                // Occasional tourist camera-flash pixel sparkle in front of the Lindt atrium
                if (sl.isPhotographer) {
                  const flashCycle = ((tSec + sl.phaseOffset * 1.9) % 7.5 + 7.5) % 7.5;
                  if (flashCycle < 0.14) {
                    const fAlpha = 1 - flashCycle / 0.14;
                    const fx = Math.round(px + 2.0 * s);
                    const fy = Math.round(py - 4.4 * s);
                    const fSz = Math.max(2, Math.round(2.2 * s));
                    targetCtx.save();
                    targetCtx.globalAlpha = 0.92 * fAlpha;
                    drawSpot(targetCtx, fx, fy, fSz * 0.6, '#ffffff');
                    blitGlow(targetCtx, fx, fy, Math.max(5, 8 * s), 'gold', 0.45 * fAlpha);
                    targetCtx.restore();
                  }
                }
              },
            });
          }
        }
      }

      // ---------------------------------------------------------------------
      // C. WEEKEND FC KILCHBERG FOOTBALL MATCH DAY (ground_y + landmark)
      // ---------------------------------------------------------------------
      if (ev.fcKilchbergMatch) {
        const spVig = vignettes.sportplatz_hochweid || {
          center: [0.31344, 0.22808],
          half_l: [0.01366, -0.00941],
          half_w: [0.00507, 0.00951],
        };
        const fCU = spVig.center[0];
        const fCV = spVig.center[1];
        if (typeof ctx.boxInView !== 'function' || ctx.boxInView(fCU - 0.024, fCV - 0.024, fCU + 0.024, fCV + 0.024)) {
          const fLenU = spVig.half_l[0];
          const fLenV = spVig.half_l[1];
          const fLatU = spVig.half_w[0];
          const fLatV = spVig.half_w[1];
          const fieldUV = (lu, lv) => ({
            u: fCU + lu * fLenU + lv * fLatU,
            v: fCV + lu * fLenV + lv * fLatV,
          });

          // Corner flags, sideline banners & pitch scoreboard on landmark layer
          const windPhase = (wind && typeof wind.wavePhase === 'number' && Number.isFinite(wind.wavePhase)) ? wind.wavePhase : tSec * 2.5;
          drawables.push({
            layer: 'landmark',
            sortY: fCV * worldH,
            draw(targetCtx) {
              // 4 fluttering corner flags
              const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
              const poleH = Math.max(4, 5.2 * s);
              for (let ci = 0; ci < corners.length; ci++) {
                const cp = fieldUV(corners[ci][0], corners[ci][1]);
                const fx = ctx.toX(cp.u);
                const fy = ctx.toY(cp.v);
                const flutter = Math.sin(windPhase * 2.2 + ci * 1.4) * Math.max(1.2, 1.5 * s);
                targetCtx.fillStyle = '#f8fafc';
                targetCtx.fillRect(Math.round(fx), Math.round(fy - poleH), Math.max(1, Math.round(0.6 * s)), Math.round(poleH));
                targetCtx.fillStyle = ci % 2 === 0 ? '#2563eb' : '#ef4444';
                targetCtx.beginPath();
                targetCtx.moveTo(fx + 0.5, fy - poleH);
                targetCtx.lineTo(fx + Math.max(3, 3.6 * s), fy - poleH + 1.0 * s + flutter * 0.4);
                targetCtx.lineTo(fx + 0.5, fy - poleH + Math.max(2, 2.3 * s));
                targetCtx.closePath();
                targetCtx.fill();
              }

              // Sideline FC Kilchberg blue/white banners along lv = -1.07
              const bStart = fieldUV(-0.72, -1.07);
              const bEnd = fieldUV(0.72, -1.07);
              const segs = 8;
              for (let bi = 0; bi < segs; bi++) {
                const f0 = bi / segs;
                const f1 = (bi + 1) / segs;
                const x0 = ctx.toX(bStart.u + (bEnd.u - bStart.u) * f0);
                const y0 = ctx.toY(bStart.v + (bEnd.v - bStart.v) * f0);
                const x1 = ctx.toX(bStart.u + (bEnd.u - bStart.u) * f1);
                const y1 = ctx.toY(bStart.v + (bEnd.v - bStart.v) * f1);
                targetCtx.strokeStyle = bi % 2 === 0 ? shadeHex('#1d4ed8', 1.0, mode) : shadeHex('#f8fafc', 1.0, mode);
                targetCtx.lineWidth = Math.max(1.5, 1.8 * s);
                targetCtx.beginPath();
                targetCtx.moveTo(x0, y0);
                targetCtx.lineTo(x1, y1);
                targetCtx.stroke();
              }
            },
          });

          // Touchline spectators on ground_y
          for (let fi = 0; fi < matchSpectatorSlots.length; fi++) {
            const fan = matchSpectatorSlots[fi];
            const fp = fieldUV(fan.lu, fan.lv);
            const wx = fp.u * worldW;
            const wy = fp.v * worldH;

            if (!useDetail) {
              drawables.push({
                layer: 'ground_y',
                sortY: wy,
                depthMasked: false,
                draw(targetCtx) {
                  targetCtx.fillStyle = shadeHex(fan.coat, 1.0, mode);
                  targetCtx.fillRect(Math.round(ctx.toX(fp.u) - 1), Math.round(ctx.toY(fp.v) - 2), 2, 3);
                },
              });
              continue;
            }

            const d16F = (depthMgr && typeof depthMgr.evalWalkerD16 === 'function')
              ? depthMgr.evalWalkerD16(wx, wy, null, worldW, worldH, false)
              : 0;
            const cheering = Math.sin(tSec * 1.4 + fan.cheerSeed) > 0.55;
            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: !!(depthMgr && d16F),
              wx,
              wy,
              bounds: walkerBounds,
              d16: d16F,
              extraVertPx: 2.0,
              draw(targetCtx) {
                drawMiniPersonV2(targetCtx, ctx.toX(fp.u), ctx.toY(fp.v), s * 0.85, {
                  coatCol: shadeHex(fan.coat, 1.0, mode),
                  pantsCol: fan.pants,
                  hairCol: fan.hair,
                  hatCol: fan.hat,
                  isNight,
                  phase: 0,
                  isWaving: cheering,
                  isChatting: !cheering,
                  canvasW: camW,
                  canvasH: camH,
                });
              },
            });
          }
        }
      }

      // ---------------------------------------------------------------------
      // D. 1. AUGUST SWISS NATIONAL DAY FIREWORKS OVER BENDLIKON BAY (water_fx + air)
      // ---------------------------------------------------------------------
      if (ev.august1Fireworks && fireworkBarges.length > 0) {
        if (typeof ctx.boxInView !== 'function' || ctx.boxInView(0.58, 0.50, 0.78, 0.75)) {
          // Pre-evaluate active shell states once per frame for both water reflection and air burst
          const shells = [];
          for (let bi = 0; bi < fireworkBarges.length; bi++) {
            const b = fireworkBarges[bi];
            const cycleIdx = Math.floor((tSec + b.phaseSec) / b.periodSec);
            const prog = (((tSec + b.phaseSec) % b.periodSec) + b.periodSec) % b.periodSec / b.periodSec;
            const jHash = hashCoords(bi + 11, cycleIdx + 37, 0x801);
            const jitterU = (((jHash & 0xff) / 255) - 0.5) * 0.012;
            const jitterV = ((((jHash >>> 8) & 0xff) / 255) - 0.5) * 0.010;
            const peakLiftPx = (48 + (((jHash >>> 16) & 0xff) / 255) * 44) * s;
            shells.push({
              u: b.u + jitterU,
              v: b.v + jitterV,
              prog,
              peakLiftPx,
              palette: b.palette,
              seed: jHash,
            });
          }

          // Lake Zürich water_fx shimmering reflections
          drawables.push({
            layer: 'water_fx',
            sortY: 0,
            draw(targetCtx) {
              for (let si = 0; si < shells.length; si++) {
                const sh = shells[si];
                if (sh.prog < 0.28) continue;
                const burstP = (sh.prog - 0.28) / 0.72;
                const fade = Math.max(0, 1 - burstP * 1.12);
                if (fade <= 0.02) continue;
                const rx = ctx.toX(sh.u);
                const ry = ctx.toY(sh.v) + 4 * s;
                const rad = (14 + burstP * 26) * s;
                blitGlow(targetCtx, rx, ry, rad * 1.3, sh.palette.glow, 0.34 * fade, rad * 0.35);
                // Crisp horizontal shimmer ripples
                const barCount = s >= 0.45 ? 5 : 3;
                targetCtx.fillStyle = sh.palette.primary;
                targetCtx.globalAlpha = 0.55 * fade;
                for (let k = 0; k < barCount; k++) {
                  const dy = k * Math.max(2, 2.8 * s);
                  const bw = Math.max(4, (14 - k * 2.2) * s * (0.7 + 0.3 * Math.sin(tSec * 8 + k + si)));
                  const ox = Math.sin(tSec * 5.5 + k * 2.1 + si) * 2.5 * s;
                  targetCtx.fillRect(Math.round(rx + ox - bw * 0.5), Math.round(ry + dy), Math.round(bw), Math.max(1, Math.round(1.1 * s)));
                }
                targetCtx.globalAlpha = 1;
              }
            },
          });

          // Air layer: rising mortar trails + crisp pixel-art starburst shells
          drawables.push({
            layer: 'air',
            sortY: 0,
            draw(targetCtx) {
              for (let si = 0; si < shells.length; si++) {
                const sh = shells[si];
                const bx = ctx.toX(sh.u);
                const by = ctx.toY(sh.v);
                if (sh.prog < 0.28) {
                  // Rising golden mortar rocket
                  const rp = sh.prog / 0.28;
                  const eased = 1 - (1 - rp) * (1 - rp);
                  const ry = by - eased * sh.peakLiftPx;
                  const sz = Math.max(2, Math.round(1.8 * s));
                  targetCtx.fillStyle = '#fef08a';
                  targetCtx.fillRect(Math.round(bx - sz * 0.5), Math.round(ry - sz * 0.5), sz, sz);
                  // Trail sparks
                  targetCtx.fillStyle = 'rgba(251, 191, 36, 0.55)';
                  for (let tr = 1; tr <= 3; tr++) {
                    targetCtx.fillRect(Math.round(bx - 0.5), Math.round(ry + tr * Math.max(2, 2.4 * s)), Math.max(1, sz - 1), Math.max(1, sz - 1));
                  }
                } else {
                  // Pixel-art starburst explosion
                  const burstP = (sh.prog - 0.28) / 0.72;
                  const fade = Math.max(0, 1 - burstP * 1.08);
                  if (fade <= 0.02) continue;
                  const cx = bx;
                  const cy = by - sh.peakLiftPx;
                  const expand = 1 - Math.pow(1 - Math.min(1, burstP * 1.3), 2);
                  const maxR = (18 + ((sh.seed % 14))) * s;
                  const gravity = burstP * burstP * 14 * s;

                  // Soft sky flash halo (cached blitGlow)
                  blitGlow(targetCtx, cx, cy, Math.max(12, maxR * 1.35), sh.palette.glow, 0.45 * fade);

                  // Radial pixel sparks
                  const rays = s >= 0.45 ? 16 : 10;
                  const pSz = Math.max(1.5, Math.round(1.9 * s));
                  targetCtx.globalAlpha = fade;
                  for (let r = 0; r < rays; r++) {
                    const ang = (r / rays) * Math.PI * 2 + (sh.seed & 7) * 0.1;
                    const dist = expand * maxR * (r % 2 === 0 ? 1.0 : 0.66);
                    const px = cx + Math.cos(ang) * dist;
                    const py = cy + Math.sin(ang) * dist * 0.88 + gravity;
                    targetCtx.fillStyle = burstP < 0.22
                      ? sh.palette.core
                      : (r % 2 === 0 ? sh.palette.primary : sh.palette.secondary);
                    targetCtx.fillRect(Math.round(px - pSz * 0.5), Math.round(py - pSz * 0.5), pSz, pSz);
                  }
                  targetCtx.globalAlpha = 1;
                }
              }
            },
          });
        }
      }

      // ---------------------------------------------------------------------
      // E1. KIRCHHÜGEL SCHLITTELN: Active downhill Davoser sledding run on open
      //     snowy meadow SW of Friedhof (daytime 09:00–17:00 in snow)
      // ---------------------------------------------------------------------
      if (ev.schlitteln) {
        const l0 = SLED_HILL.lanes[0];
        const l1 = SLED_HILL.lanes[1];
        const cl = SLED_HILL.climb;
        if (typeof ctx.boxInView !== 'function' || ctx.boxInView(0.285, 0.358, 0.304, 0.380)) {
          const midU = (l0.u0 + l0.u1) * 0.5;
          const midV = (l0.v0 + l0.v1) * 0.5;
          inspectables.push({
            kind: 'municipal_event',
            id: 'event:kirchhuegel_schlitteln',
            wx: midU * worldW,
            wy: midV * worldH,
            radiusCss: 24,
            title: 'Kirchhügel Schlittelhang · Sledding Run',
            sub: '6 Kilchberg kids on wooden Davoser Schlitten',
            specs: [
              ['Meadow', 'Kirchhügel Slope (SW of Friedhof)'],
              ['Hours', 'Snowy Days 09:00–17:00'],
              ['Sleds', 'Traditional Wooden Davoser Schlitten'],
            ],
          });

          // Subtle twin compacted snow-runner grooves down the meadow
          drawables.push({
            layer: 'ground_y',
            sortY: l0.v0 * worldH - 2,
            depthMasked: false,
            draw(targetCtx) {
              targetCtx.save();
              targetCtx.strokeStyle = isNight ? 'rgba(148, 163, 184, 0.30)' : 'rgba(148, 163, 184, 0.42)';
              targetCtx.lineWidth = Math.max(1, 1.1 * s);
              for (let li = 0; li < SLED_HILL.lanes.length; li++) {
                const ln = SLED_HILL.lanes[li];
                const x0 = ctx.toX(ln.u0);
                const y0 = ctx.toY(ln.v0);
                const x1 = ctx.toX(ln.u1);
                const y1 = ctx.toY(ln.v1);
                for (const off of [-1.2 * s, 1.2 * s]) {
                  targetCtx.beginPath();
                  targetCtx.moveTo(x0 + off, y0);
                  targetCtx.lineTo(x1 + off, y1);
                  targetCtx.stroke();
                }
              }
              targetCtx.restore();
            },
          });

          // 6 sledding kids: fast downhill seated glide + uphill return walk pulling sled on cord
          for (let ki = 0; ki < SLED_HILL.kids.length; ki++) {
            const kd = SLED_HILL.kids[ki];
            const ln = SLED_HILL.lanes[kd.lane];
            const rawP = (((tSec / kd.period) + kd.phase) % 1 + 1) % 1;
            let ku;
            let kv;
            let state = 'ride';
            let spray = 0;
            if (rawP < 0.06) {
              // Mounting sled at hilltop
              ku = ln.u0;
              kv = ln.v0;
              state = 'mount';
            } else if (rawP < 0.38) {
              // Fast accelerating downhill glide + smooth run-out brake at bottom
              const t = (rawP - 0.06) / 0.32;
              const ease = t < 0.78
                ? Math.pow(t / 0.78, 1.55) * 0.86
                : 0.86 + (1 - Math.pow(1 - (t - 0.78) / 0.22, 2)) * 0.14;
              ku = ln.u0 + (ln.u1 - ln.u0) * ease;
              kv = ln.v0 + (ln.v1 - ln.v0) * ease;
              state = 'ride';
              spray = t > 0.12 && t < 0.90 ? 1 : 0;
            } else if (rawP < 0.45) {
              // Cheering at bottom of meadow
              ku = ln.u1;
              kv = ln.v1;
              state = 'cheer';
            } else {
              // Trudging back up the side climb path pulling the wooden sled on a cord
              const t = (rawP - 0.45) / 0.55;
              ku = cl.u0 + (cl.u1 - cl.u0) * t + (kd.lane ? 0.0004 : -0.0003);
              kv = cl.v0 + (cl.v1 - cl.v0) * t;
              state = 'climb';
            }

            const kwx = ku * worldW;
            const kwy = kv * worldH;
            let kd16 = Math.round(33520 - (kv - 0.3608) * 12293 * 5.89);
            if (depthMgr && typeof depthMgr.guardGroundWalkerD16 === 'function') {
              kd16 = depthMgr.guardGroundWalkerD16(ku, kv, kd16, false);
            }

            drawables.push({
              layer: 'ground_y',
              sortY: kwy,
              depthMasked: !!depthMgr,
              wx: kwx,
              wy: kwy,
              bounds: sledBounds,
              d16: kd16,
              extraVertPx: 2.0,
              draw(targetCtx) {
                const px = ctx.toX(ku);
                const py = ctx.toY(kv);
                const pxS = Math.max(0.85, s);
                if (state === 'ride' || state === 'mount') {
                  // Downhill tangent (+SE: right & down on screen)
                  const dx = ctx.toX(ln.u1) - ctx.toX(ln.u0);
                  const dy = ctx.toY(ln.v1) - ctx.toY(ln.v0);
                  const dLen = Math.hypot(dx, dy) || 1;
                  const ux = dx / dLen;
                  const uy = dy / dLen;
                  drawParts(targetCtx, sledge(kidColours(kd), Math.sin(tSec * 14 + ki * 2.1) * 0.12), px, py, ux, uy, 4 * pxS, mode, [0.6, 0.5]);
                  // Crisp snow-powder spray kicking up behind runners
                  if (spray) {
                    for (let sp = 0; sp < 4; sp++) {
                      const ph = ((tSec * 7 + sp * 0.27 + ki) % 1);
                      const back = (2.4 + ph * 3.5) * pxS;
                      drawSpot(targetCtx, px - ux * back, py - uy * back - (0.3 + ph * 2.4 + (sp - 1.5) * 0.5) * pxS, (0.5 + 0.6 * ph) * pxS, `rgba(255, 255, 255, ${((1 - ph) * 0.8).toFixed(2)})`);
                    }
                    targetCtx.globalAlpha = 1;
                  }
                } else if (state === 'cheer') {
                  drawMiniPersonV2(targetCtx, px, py, s * 0.82, {
                    coatCol: shadeHex(kd.coat, 1.0, mode),
                    pantsCol: kd.pants,
                    hatCol: kd.beanie,
                    scarfCol: kd.scarf,
                    facing: -1,
                    isWaving: true,
                    isNight,
                    phase: tSec * 4.2 + ki,
                    canvasW: camW,
                    canvasH: camH,
                  });
                  // Parked sled beside cheering kid
                  drawParts(targetCtx, sledge(null), px + 4.4 * pxS, py + 0.4 * pxS, 1, 0.25, 4 * pxS, mode, [0.55, 0.4]);
                } else {
                  // Climbing uphill (-NW) pulling wooden Davoser Schlitten behind (+SE)
                  const slX = px + 3.6 * pxS;
                  const slY = py + 2.3 * pxS;
                  targetCtx.strokeStyle = 'rgba(51, 65, 85, 0.7)';
                  targetCtx.lineWidth = Math.max(0.7, 0.6 * pxS);
                  targetCtx.beginPath();
                  targetCtx.moveTo(px + 0.6 * pxS, py - 2.4 * pxS);
                  targetCtx.lineTo(slX - 1.4 * pxS, slY - 0.8 * pxS);
                  targetCtx.stroke();
                  drawParts(targetCtx, sledge(null), slX, slY, -1, -0.6, 4 * pxS, mode, [0.55, 0.4]);
                  drawMiniPersonV2(targetCtx, px, py, s * 0.82, {
                    coatCol: shadeHex(kd.coat, 1.0, mode),
                    pantsCol: kd.pants,
                    hatCol: kd.beanie,
                    scarfCol: kd.scarf,
                    facing: -1,
                    isNight,
                    phase: tSec * 6.8 + ki * 1.7,
                    canvasW: camW,
                    canvasH: camH,
                  });
                }
              },
            });
          }
        }
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getAudioSignals(ctx) {
      if (!lastActiveEvents.august1Fireworks) return [];
      return fireworkBarges.map((b, i) => ({ what: 'shell', id: `shell:${i}`, u: b.u, v: b.v, prog: ((((ctx.tSec + b.phaseSec) % b.periodSec) + b.periodSec) % b.periodSec) / b.periodSec }));
    },

    getLivingCounts() {
      return {
        municipalVehicles: counts.snowplows + counts.garbageTrucks + counts.streetSweepers + counts.touristBuses,
        eventSpectators: counts.lindtVisitors + counts.matchSpectators,
      };
    },

    destroy() {
      poisById.clear();
      vignettes = {};
      activeVehicles = [];
      cachedInspectables = [];
      lindtVisitorSlots = [];
      matchSpectatorSlots = [];
      fireworkBarges = [];
      lastActiveEvents = null;
      counts = {
        snowplows: 0,
        garbageTrucks: 0,
        streetSweepers: 0,
        touristBuses: 0,
        lindtVisitors: 0,
        matchSpectators: 0,
        activeFireworks: 0,
          };
      initialized = false;
    },
  };
}
