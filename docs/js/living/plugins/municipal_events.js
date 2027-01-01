/**
 * Swiss Municipal Vehicles & Special Calendar Events Plugin (Kilchberg v15.0).
 *
 * Implements authentic, 100% deterministic (seeded PRNG only) Kilchberg ZH
 * municipal operations and Swiss calendar moments:
 *   1. Winterdienst (Swiss Snowplows) — auto-active when snowing or snowCover >= 0.40
 *   2. Kehrichtabfuhr (Garbage Trucks) — Tue & Fri 07:00–10:30 with collection dwells
 *   3. Wischmaschine (Street Sweepers) — Mon & Thu 07:30–10:00 with spinning brushes
 *   4. Lindt Home of Chocolate Tourist Coaches & Plaza Crowds — 10:00–18:00 (weekend boost)
 *   5. 1. August (Swiss National Day): when the fireworks are on, Aug 1, 21:15–23:15 (drawn by easter_eggs_big.js)
 *   6. December Advent / Christmas Lights & Village Tree — Dec dusk/night
 *   7. Weekend FC Kilchberg Match Day at Sportplatz Hochweid — Sat/Sun 10:00–18:00
 *
 * All vehicle & event positions are evaluated analytically from clockSnap.zurichSecOfDay
 * (and ctx.tSec for high-frequency animation cycles), guaranteeing 100% rewind/FF/jump
 * determinism with zero drift and zero per-frame createRadialGradient allocations.
 */

import { formatRoadName } from '../../sim/schedule.js?v=33.11';
import { dayNumber } from '../../town/buses.js?v=33.11';
import { dayInfo } from '../../town/calendar.js?v=33.11';
import { townOf } from '../../town/town.js?v=33.11';
import { hashCoords, hashString, mulberry32 } from '../../sim/rng.js?v=33.11';
import { shadeHex } from '../../render/vehicles.js?v=33.11';
import { drawCoach, drawPlough, drawRefuseLorry, drawSweeper } from '../../render/wheels.js?v=33.11';
import { blitGlow, drawMiniPersonV2, drawSpot } from '../draw.js?v=33.11';

const VALID_OVERRIDES = new Set(['august1', 'advent', 'winterdienst']);

const DAY_SEC = 86400;

const TOURIST_COATS = ['#b91c1c', '#1d4ed8', '#0f766e', '#7c3aed', '#b45309', '#334155', '#be185d', '#15803d'];
const TOURIST_PANTS = ['#1e293b', '#334155', '#3f3f46', '#1f2937', '#44403c'];
const TOURIST_HAIRS = ['#2d241c', '#5c4028', '#8a6842', '#3a3430', '#b89458', '#d6c5a9'];
const TOURIST_BAGS = ['#d4a017', '#eab308', '#b45309', '#dc2626', null];
const LINDT_UMBRELLAS = ['#dc2626', '#1d4ed8', '#eab308', '#059669', '#7c3aed'];

const FAN_COATS = ['#1d4ed8', '#2563eb', '#f8fafc', '#1e40af', '#334155', '#0f766e', '#dc2626', '#475569'];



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
  const temperatureC = (weatherSnap && Number.isFinite(Number(weatherSnap.temperatureC))) ? Number(weatherSnap.temperatureC) : null;
  const precipIntensity = (weatherSnap && Number.isFinite(Number(weatherSnap.precipIntensity)))
    ? Number(weatherSnap.precipIntensity)
    : (condition === 'rain' ? 0.72 : 0);
  const season = (weatherSnap && typeof weatherSnap.season === 'string')
    ? weatherSnap.season
    : ((clockSnap && typeof clockSnap.season === 'string') ? clockSnap.season : (month >= 3 && month <= 5 ? 'spring' : month >= 6 && month <= 8 ? 'summer' : month >= 9 && month <= 11 ? 'autumn' : 'winter'));
  const isLiveClock = !!(clockSnap && clockSnap.clockMode !== 'deterministic');
  const hasDate = isLiveClock && Number.isInteger(clockSnap.year) && Number.isInteger(clockSnap.month) && Number.isInteger(clockSnap.dayOfMonth);
  const isPublicHoliday = hasDate
    ? Boolean(dayInfo(dayNumber(clockSnap.year, clockSnap.month, clockSnap.dayOfMonth)).holiday)
    : false;

  // 1. Winterdienst (Swiss Snowplow): active during snowfall or early-morning 05:00–09:30 sweeps
  const winterSweepHours = sec >= 5 * 3600 && sec < 9.5 * 3600;
  const winterdienst = override === 'winterdienst' || condition === 'snow' || (snowCover >= 0.40 && winterSweepHours);

  // 2. Kehrichtabfuhr (Garbage Truck): Tue (2) & Fri (5), 07:00–10:30 (not on public holidays)
  const kehrichtabfuhr = !isPublicHoliday && (dayOfWeek === 2 || dayOfWeek === 5) && sec >= 7 * 3600 && sec < 10.5 * 3600;

  // 3. Wischmaschine (Street Sweeper): Mon (1) & Thu (4), 07:30–10:00 (not on public holidays, snow, or frost)
  const sweeperBlocked = isPublicHoliday || condition === 'snow' || snowCover >= 0.10 || (temperatureC !== null && temperatureC < 1);
  const wischmaschine = !sweeperBlocked && (dayOfWeek === 1 || dayOfWeek === 4) && sec >= 7.5 * 3600 && sec < 10 * 3600;

  // 4. Lindt Home of Chocolate Tourism: 10:00–18:00 (closed Dec 25 / Jan 1, early close Dec 24 / 31), amplified Sat/Sun
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const lindtClosed = isLiveClock && ((month === 12 && dayOfMonth === 25) || (month === 1 && dayOfMonth === 1));
  const lindtCloseHour = (isLiveClock && month === 12 && (dayOfMonth === 24 || dayOfMonth === 31)) ? 16 : 18;
  const lindtActive = !lindtClosed && sec >= 10 * 3600 && sec < lindtCloseHour * 3600;
  const basePlazaCrowd = isWeekend ? 14 : (month === 12 ? 9 : 6);
  const plazaCrowdCount = lindtActive
    ? ((condition === 'rain' || condition === 'snow') ? Math.max(2, Math.round(basePlazaCrowd * 0.35)) : basePlazaCrowd)
    : 0;
  const lindtTourism = {
    active: lindtActive,
    isWeekend,
    busCount: lindtActive ? (isWeekend ? (month === 12 ? 3 : 2) : 1) : 0,
    plazaCrowdCount,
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

  // 6b. Chlausmarkt in the farmyard of the Stockengut (christmas.js): Dec weekends <= 24, 14:00–20:00 (warm stall lights to 21:00)
  const chlausmarktOpen = (override === 'advent' && sec >= 10 * 3600 && sec < 20.5 * 3600)
    || (month === 12 && dayOfMonth <= 24 && isWeekend && sec >= 14 * 3600 && sec < 20 * 3600);
  const chlausmarktLateGlow = (override === 'advent' && sec >= 20.5 * 3600 && sec < 21.5 * 3600)
    || (month === 12 && dayOfMonth <= 24 && isWeekend && sec >= 20 * 3600 && sec < 21 * 3600);
  const chlausmarkt = chlausmarktOpen || chlausmarktLateGlow;

  // 6c. Sledding beside the Tannenweg (sledding.js): daytime 09:00–17:00 on snow
  const schlitteln = (condition === 'snow' || snowCover > 0.25) && sec >= 9 * 3600 && sec < 17 * 3600;

  // 7. Weekend FC Kilchberg Football Match Day: Sat/Sun 10:00–18:00 (respects Winterpause & extreme weather; plays in ordinary rain)
  const hasExplicitSeason = !!(weatherSnap && typeof weatherSnap.seasonMode === 'string' && weatherSnap.seasonMode !== 'auto');
  const effMonth = hasExplicitSeason ? ({ spring: 5, summer: 7, autumn: 10, winter: 1 }[season] || month) : month;
  const fcBlocked = condition === 'snow'
    || snowCover > 0.10
    || (condition === 'rain' && precipIntensity >= 0.55)
    || (isLiveClock && (season === 'winter' || effMonth < 3 || effMonth > 11 || (temperatureC !== null && temperatureC <= 0)));
  const fcKilchbergMatch = !fcBlocked && isWeekend && sec >= 10 * 3600 && sec < 18 * 3600;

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
  };

  // Cached scene geometry populated in init(ctx)
  let poisById = new Map();
  let vignettes = {};
  let lindtVisitorSlots = [];
  let matchSpectatorSlots = [];
  let initialized = false;
  const farVisMap = new Map();
  let lastFarT = null;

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
      farVisMap.clear();
      lastFarT = null;
      counts = {
        snowplows: 0,
        garbageTrucks: 0,
        streetSweepers: 0,
        touristBuses: 0,
        lindtVisitors: 0,
        matchSpectators: 0,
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

      const weatherSnap = ctx.weather || ctx.weatherSnap || (ctx.shared && ctx.shared.weather) || null;
      const isRain = Boolean(weatherSnap && weatherSnap.condition === 'rain');
      const isOvercast = Boolean(weatherSnap && (weatherSnap.condition === 'rain' || weatherSnap.condition === 'cloudy' || weatherSnap.condition === 'fog' || weatherSnap.condition === 'snow'));
      const useDetail = s >= 0.35;
      const farDt = (lastFarT === null || Math.abs(tSec - lastFarT) > 2.0) ? -1 : Math.abs(tSec - lastFarT);
      lastFarT = tSec;
      const vehicleBounds = { ex: 32 * wScale, eyUp: 28 * wScale, eyDn: 18 * wScale };
      const walkerBounds = { ex: 4.5 * wScale, eyUp: 11.2 * wScale, eyDn: 3.5 * wScale };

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
          sub: v.dwelling ? 'Stopped' : `On ${formatRoadName(v.roadId)}`,
          specs: [
            ['Type', v.kind.replace('_', ' ')],
            ['Route', formatRoadName(v.roadId)],
            ['Status', v.dwelling ? 'Stopped' : 'Driving'],
          ],
        });

        const extraVertPx = v.kind === 'tourist_bus' ? 6.2 : (v.kind === 'street_sweeper' ? 3.5 : 5.5);
        const inRailUnderpass = worldW > 0 && worldH > 0
          && (v.wx / worldW) >= 0.4035 && (v.wx / worldW) <= 0.4130
          && (v.wy / worldH) >= 0.5805 && (v.wy / worldH) <= 0.5920;
        const useMask = !!(depthMgr && v.d16) && !inRailUnderpass;
        let farAlphaMul = 1;
        const isSmallSweeperFar = v.kind === 'street_sweeper' && s < 0.55;
        if (isSmallSweeperFar && useMask && depthMgr.farVehicleVisibility) {
          const target = depthMgr.farVehicleVisibility(v.wx, v.wy, v.tx || 1, v.ty || 0, 6.5 * wScale, v.d16, worldW, worldH, 1.8 * wScale);
          const prev = farVisMap.get(v.id);
          if (prev === undefined || farDt < 0) farAlphaMul = target;
          else if (farDt === 0) farAlphaMul = prev;
          else farAlphaMul = prev + (target - prev) * (1 - Math.exp(-farDt / 0.18));
          farVisMap.set(v.id, farAlphaMul);
          if (farAlphaMul < 0.04) continue;
        }
        drawables.push({
          layer: 'ground_y',
          sortY: v.wy,
          depthMasked: isSmallSweeperFar ? false : useMask,
          wx: v.wx,
          wy: v.wy,
          bounds: vehicleBounds,
          d16: v.d16 || 0,
          extraVertPx,
          draw(targetCtx, drawCam) {
            const activeCam = drawCam || cam;
            if (!activeCam) return;
            const was = targetCtx.globalAlpha;
            targetCtx.globalAlpha = was * v.alpha * farAlphaMul;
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
                  umbrellaCol: (isRain && !sl.isPhotographer) ? shadeHex(LINDT_UMBRELLAS[i % LINDT_UMBRELLAS.length], 1.0, mode) : null,
                  overcast: isOvercast,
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
              // 4 fluttering checkered corner flags with ground shadow, flexible angled pole & gold tip
              const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
              const poleH = Math.max(4.5, 5.8 * s);
              const windDir = (wind && wind.wx < 0) ? -1 : 1;
              for (let ci = 0; ci < corners.length; ci++) {
                const cp = fieldUV(corners[ci][0], corners[ci][1]);
                const fx = ctx.toX(cp.u);
                const fy = ctx.toY(cp.v);
                const fW = Math.max(3.6, 4.4 * s);
                const fH = Math.max(2.6, 3.0 * s);
                const topX = fx + windDir * 0.6 * s;
                const topY = fy - poleH;
                if (!isNight) {
                  targetCtx.strokeStyle = 'rgba(18, 24, 38, 0.24)';
                  targetCtx.lineWidth = Math.max(0.8, 0.7 * s);
                  targetCtx.beginPath();
                  targetCtx.moveTo(fx, fy);
                  targetCtx.lineTo(fx + 2.8 * s, fy - 1.8 * s);
                  targetCtx.stroke();
                }
                // Base peg + flexible white pole + gold tip
                targetCtx.fillStyle = shadeHex('#334155', 1.0, mode);
                targetCtx.fillRect(Math.round(fx - 0.8 * s), Math.round(fy - 0.4 * s), Math.max(2, Math.round(1.6 * s)), Math.max(1, Math.round(0.9 * s)));
                targetCtx.strokeStyle = shadeHex('#f8fafc', 1.0, mode);
                targetCtx.lineWidth = Math.max(0.9, 0.75 * s);
                targetCtx.beginPath();
                targetCtx.moveTo(fx, fy);
                targetCtx.lineTo(topX, topY);
                targetCtx.stroke();
                targetCtx.fillStyle = shadeHex('#eab308', 1.0, mode);
                targetCtx.beginPath();
                targetCtx.arc(topX, topY - 0.3 * s, Math.max(0.7, 0.55 * s), 0, Math.PI * 2);
                targetCtx.fill();
                // 3-strip waving checkered corner flag
                const mainCol = shadeHex(ci % 2 === 0 ? '#1d4ed8' : '#dc2626', 1.0, mode);
                const altCol = shadeHex('#f8fafc', 1.0, mode);
                for (let si = 0; si < 3; si++) {
                  const u0 = si / 3;
                  const u1 = (si + 1) / 3;
                  const w0 = Math.sin(windPhase * 2.2 + ci * 1.4 - u0 * 3.0) * 0.65 * s * u0;
                  const w1 = Math.sin(windPhase * 2.2 + ci * 1.4 - u1 * 3.0) * 0.65 * s * u1;
                  const x0 = topX + windDir * u0 * fW;
                  const x1 = topX + windDir * (u1 * fW + 0.3);
                  const y0 = topY + w0;
                  const y1 = topY + w1;
                  for (let row = 0; row < 2; row++) {
                    targetCtx.fillStyle = (si + row) % 2 === 0 ? mainCol : altCol;
                    targetCtx.beginPath();
                    targetCtx.moveTo(x0, y0 + row * fH * 0.5);
                    targetCtx.lineTo(x1, y1 + row * fH * 0.5);
                    targetCtx.lineTo(x1, y1 + (row + 1) * fH * 0.5);
                    targetCtx.lineTo(x0, y0 + (row + 1) * fH * 0.5);
                    targetCtx.closePath();
                    targetCtx.fill();
                  }
                }
              }

              // 3D isometric FC Kilchberg touchline perimeter boards along lv = -1.07
              const bStart = fieldUV(-0.72, -1.07);
              const bEnd = fieldUV(0.72, -1.07);
              const boardH = Math.max(2.2, 2.5 * s);
              const segs = 8;
              for (let bi = 0; bi < segs; bi++) {
                const f0 = bi / segs;
                const f1 = (bi + 1) / segs;
                const x0 = ctx.toX(bStart.u + (bEnd.u - bStart.u) * f0);
                const y0 = ctx.toY(bStart.v + (bEnd.v - bStart.v) * f0);
                const x1 = ctx.toX(bStart.u + (bEnd.u - bStart.u) * f1);
                const y1 = ctx.toY(bStart.v + (bEnd.v - bStart.v) * f1);
                // Turf shadow & rear A-frame support ticks
                if (!isNight) {
                  targetCtx.strokeStyle = 'rgba(14, 24, 18, 0.25)';
                  targetCtx.lineWidth = Math.max(1.0, 1.3 * s);
                  targetCtx.beginPath();
                  targetCtx.moveTo(x0, y0 + 0.5 * s);
                  targetCtx.lineTo(x1, y1 + 0.5 * s);
                  targetCtx.stroke();
                }
                const xm = (x0 + x1) * 0.5;
                const ym = (y0 + y1) * 0.5;
                targetCtx.strokeStyle = shadeHex('#334155', 1.0, mode);
                targetCtx.lineWidth = Math.max(0.7, 0.55 * s);
                targetCtx.beginPath();
                targetCtx.moveTo(xm, ym - boardH * 0.72);
                targetCtx.lineTo(xm - 0.5 * s, ym - boardH * 1.12);
                targetCtx.stroke();
                // Board face
                targetCtx.fillStyle = shadeHex(bi % 2 === 0 ? '#1d4ed8' : '#f8fafc', 1.0, mode);
                targetCtx.beginPath();
                targetCtx.moveTo(x0, y0);
                targetCtx.lineTo(x1, y1);
                targetCtx.lineTo(x1, y1 - boardH);
                targetCtx.lineTo(x0, y0 - boardH);
                targetCtx.closePath();
                targetCtx.fill();
                // Panel accent stripe + white top rail cap
                targetCtx.strokeStyle = shadeHex(bi % 2 === 0 ? '#f8fafc' : '#1d4ed8', 1.0, mode);
                targetCtx.lineWidth = Math.max(0.6, 0.5 * s);
                targetCtx.beginPath();
                targetCtx.moveTo(x0, y0 - boardH * 0.45);
                targetCtx.lineTo(x1, y1 - boardH * 0.45);
                targetCtx.stroke();
                targetCtx.strokeStyle = shadeHex('#ffffff', 0.95, mode);
                targetCtx.lineWidth = Math.max(0.7, 0.55 * s);
                targetCtx.beginPath();
                targetCtx.moveTo(x0, y0 - boardH);
                targetCtx.lineTo(x1, y1 - boardH);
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
      // D. The fireworks of 1. August belong to easter_eggs_big.js
      // ---------------------------------------------------------------------
      // E1. The sledding on the hill beside the Tannenweg is a plugin of its own: sledding.js

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    /** Who stands together and talks: visitors in front of the Lindt museum, people beside the football pitch. */
    getAudioSignals() {
      const out = [], ev = lastActiveEvents, n = ev && ev.lindtTourism && ev.lindtTourism.active ? Math.min(ev.lindtTourism.plazaCrowdCount, lindtVisitorSlots.length) : 0;
      if (n) out.push({ what: 'gathering', id: 'lindt', u: lindtVisitorSlots[0].u, v: lindtVisitorSlots[0].v, n });
      if (ev && ev.fcKilchbergMatch && matchSpectatorSlots.length) { const c = (vignettes.sportplatz_hochweid || {}).center || [0.31344, 0.22808]; out.push({ what: 'gathering', id: 'match', u: c[0], v: c[1], n: matchSpectatorSlots.length }); }
      return out;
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
      farVisMap.clear();
      lastFarT = null;
      cachedInspectables = [];
      lindtVisitorSlots = [];
      matchSpectatorSlots = [];
      lastActiveEvents = null;
      counts = {
        snowplows: 0,
        garbageTrucks: 0,
        streetSweepers: 0,
        touristBuses: 0,
        lindtVisitors: 0,
        matchSpectators: 0,
          };
      initialized = false;
    },
  };
}
