/**
 * Deterministic Fixed-Timestep O-D Pedestrian, Transit-Transfer & Micro-Archetype Engine.
 *
 * Features:
 *  - Fixed dt = 0.05 s (20 Hz) with deterministic cold-start warmup matching traffic.js
 *  - Zero Math.random() (100% seeded mulberry32 from rng.js)
 *  - Bahnhof Kilchberg S8/S24 pre-arrival gathering, platform boarding & alighting dispersal
 *  - ZVV Bus 161/165 stop queueing, boarding during bus dwell & alighting dispersal
 *  - Bendlikon ZSG Pier passenger flow across gangplank (zero teleporting)
 *  - Lindt Home of Chocolate visitors (approach -> plaza admire -> exit with Lindt bags)
 *  - Swiss zebra crosswalk curb-wait & crossing driving traffic.js car yielding
 *  - Human micro-archetypes (dog walkers, strollers, couples, joggers, schoolkids, Seebad bathers)
 *  - 3-5 s social pauses at Dorfbrunnen fountains, lakefront benches, and harbor railing
 *  - Diurnal density curve (night < sunset < day) & zoom-independent simStats telemetry
 */

import { createRng, hashString } from './rng.js?v=20.0';
import { metersToUv, uvToMeters } from './spatial.js?v=20.0';
import {
  evalBusScheduleState,
  evalShipState,
  evalTrainState,
  formatRoadName,
  getDiurnalProfile,
  samplePathAt,
} from './schedule.js?v=20.0';
import { shadeHex } from '../render/vehicles.js?v=20.0';
import { drawMiniPersonV2 } from '../living/draw.js?v=20.0';

export const PED_FIXED_DT = 0.05;
const MAX_SIM_TIME = 1e9;
const MIN_BUS_TRANSIT_SEC = 8.0;

const COAT_PALETTE = [
  '#c53030', '#2b6cb0', '#2f855a', '#d69e2e',
  '#6b46c1', '#dd6b20', '#334155', '#2c7a7b',
  '#b83280', '#4a5568', '#1e40af', '#0f766e',
];
const JOGGER_TOPS = ['#ef4444', '#06b6d4', '#eab308', '#10b981', '#f97316', '#38bdf8'];
const SCHOOL_BAGS = ['#ef4444', '#3b82f6', '#eab308', '#10b981', '#ec4899', '#8b5cf6'];
const HAIR_PALETTE = ['#2d241c', '#5c4028', '#8a6842', '#3a3430', '#b89458'];
const DOG_COLORS = ['#9c6b3b', '#4a3728', '#d4b483', '#2d2d2d', '#b87a4b'];
const PANTS_COLORS = ['#1e293b', '#263040', '#334155', '#1f2937', '#2b3a4a'];

const RAIN_UMBRELLAS = ['#1e293b', '#dc2626', '#0284c7', '#059669', '#d97706', '#7c3aed', '#334155', '#be123c'];
const WINTER_SCARVES = ['#dc2626', '#f59e0b', '#e2e8f0', '#0284c7', '#10b981', '#be185d'];

const ROLE_COUNTS = {
  day: {
    rail_commuter: 19,
    bus_rider: 24,
    pier_pax: 10,
    lindt_visitor: 12,
    crosswalk_commuter: 12,
    dog_walker: 7,
    stroller_parent: 5,
    couple: 7,
    jogger: 6,
    schoolkid: 9,
    seebad_bather: 7,
    village_walker: 18,
  },
  sunset: {
    rail_commuter: 17,
    bus_rider: 20,
    pier_pax: 8,
    lindt_visitor: 8,
    crosswalk_commuter: 9,
    dog_walker: 6,
    stroller_parent: 3,
    couple: 8,
    jogger: 7,
    schoolkid: 2,
    seebad_bather: 3,
    village_walker: 12,
  },
  night: {
    rail_commuter: 8,
    bus_rider: 8,
    pier_pax: 4,
    lindt_visitor: 2,
    crosswalk_commuter: 4,
    dog_walker: 2,
    stroller_parent: 0,
    couple: 2,
    jogger: 0,
    schoolkid: 0,
    seebad_bather: 0,
    village_walker: 8,
  },
};

const INITIAL_IN_TRANSIT = {
  day: { rail: 4, pier: 3 },
  sunset: { rail: 3, pier: 2 },
  night: { rail: 2, pier: 1 },
};

function clamp(x, lo, hi) {
  return x < lo ? lo : (x > hi ? hi : x);
}

function normModeName(mode) {
  return (mode === 'night' || mode === 'sunset') ? mode : 'day';
}

function getActiveBusCountForMode(rd, mode) {
  const base = rd.bus_count != null ? rd.bus_count : (rd.has_bus ? 1 : 0);
  if (base <= 0) return 0;
  if (mode === 'night') return 1;
  if (mode === 'sunset' && (rd.id === 'dorfstrasse_viaduct_up' || rd.id === 'dorfstrasse_viaduct_dn')) {
    return Math.min(base, 1);
  }
  return base;
}

/**
 * Render a single pedestrian entity (including micro-archetype details: dog on leash,
 * stroller, walking partner, Lindt bag, backpack, jogger stride) onto targetCtx.
 */
export function drawPedestrianEntity(targetCtx, cam, item, wScale, mode, tSec = 0) {
  const a = item.alpha;
  if (a !== undefined && a < 0.999) {
    if (!(a > 0.01)) return;
    const prevA = targetCtx.globalAlpha;
    targetCtx.globalAlpha = prevA * a;
    try {
      drawPedestrianEntityInner(targetCtx, cam, item, wScale, mode, tSec);
    } finally {
      targetCtx.globalAlpha = prevA;
    }
    return;
  }
  drawPedestrianEntityInner(targetCtx, cam, item, wScale, mode, tSec);
}

function drawPedestrianEntityInner(targetCtx, cam, item, wScale, mode, tSec) {
  const { scale, offsetX, offsetY, width: canvasW, height: canvasH } = cam;
  const isNight = mode === 'night';
  const isSunset = mode === 'sunset';
  const overcast = !!(item.overcast || item.umbrellaCol);
  const sBase = scale * wScale * (item.role === 'schoolkid' ? 0.82 : 0.92);
  const sx = offsetX + item.pos.wx * scale;
  const sy = offsetY + item.pos.wy * scale;
  const pad = 28 * Math.max(0.8, sBase);
  if (sx < -pad || sx > canvasW + pad || sy < -pad || sy > canvasH + pad) return;

  const tx = item.pos.tx || 1;
  const ty = item.pos.ty || 0;
  const tMag = Math.hypot(tx, ty) || 1;
  const ux = tx / tMag;
  const uy = ty / tMag;
  const px = Math.max(0.75, sBase);

  const coat = shadeHex(item.coatCol, 1.0, mode);
  const pants = shadeHex(item.pantsCol, 1.0, mode);
  const idHash = hashString(item.id || 'ped');
  const isJogger = item.role === 'jogger';
  const isChatting = item.state === 'social_pause' || item.state === 'plaza_admire';
  const facing = ux >= 0 ? 1 : -1;

  // Deterministic role-authentic accessories (hats, scarves, sun parasols, Lindt gold bags, jogger sweatbands)
  let hatCol = item.hatCol ? shadeHex(item.hatCol, 1.0, mode) : null;
  let scarfCol = item.scarfCol ? shadeHex(item.scarfCol, 1.0, mode) : null;
  let umbrellaCol = item.umbrellaCol ? shadeHex(item.umbrellaCol, 1.0, mode) : null;
  let sweatbandCol = null;
  let bagCol = item.bagCol || null;

  if (isJogger) {
    sweatbandCol = '#f8fafc';
  } else if (item.role === 'lindt_visitor' && !bagCol && (idHash % 3 === 0)) {
    bagCol = shadeHex('#e5b94c', 1.05, mode);
  } else if (!umbrellaCol && !isNight && (item.role === 'seebad_bather' || item.role === 'village_walker') && (idHash % 9 === 0)) {
    const parasolPalette = ['#f43f5e', '#38bdf8', '#fbbf24', '#10b981'];
    umbrellaCol = shadeHex(parasolPalette[idHash % parasolPalette.length], 1.0, mode);
  } else if (!hatCol && (idHash % 5) === 1 && item.role !== 'schoolkid') {
    const hatPalette = ['#475569', '#78350f', '#1e293b', '#92400e'];
    hatCol = shadeHex(hatPalette[(idHash >>> 3) % hatPalette.length], 1.0, mode);
  } else if (!scarfCol && (isNight || mode === 'sunset') && (idHash % 4) === 2) {
    const scarfPalette = ['#dc2626', '#f59e0b', '#e2e8f0', '#0284c7'];
    scarfCol = shadeHex(scarfPalette[(idHash >>> 4) % scarfPalette.length], 1.0, mode);
  }

  const baseOpts = {
    coatCol: coat,
    pantsCol: pants,
    hairCol: item.hairCol,
    isNight,
    isSunset,
    overcast,
    phase: isChatting ? (tSec * 2.2 + (idHash % 7)) : item.stridePhase,
    bagCol,
    hatCol,
    scarfCol,
    umbrellaCol,
    sweatbandCol,
    isJogger,
    isChatting,
    facing,
    canvasW,
    canvasH,
  };

  const drawLeuchtweste = (cx, cy, sc) => {
    if (!item.vestCol) return;
    const p = Math.max(0.75, sc);
    const vw = Math.max(2, Math.round(2.3 * p));
    const vh = Math.max(2, Math.round(2.1 * p));
    const vx = Math.round(cx - vw * 0.5);
    const vy = Math.round(cy - 4.3 * p);
    targetCtx.fillStyle = shadeHex(item.vestCol, 1.05, mode);
    targetCtx.fillRect(vx, vy, vw, vh);
    targetCtx.fillStyle = '#f8fafc';
    targetCtx.fillRect(vx, vy + Math.max(1, Math.floor(vh * 0.55)), vw, 1);
  };

  // Walking couple or schoolkid pair: draw back partner first for clean depth ordering
  if (item.partnerCoat) {
    const latX = -uy * 2.5 * px;
    const latY = ux * 1.45 * px;
    const pSx = sx + latX;
    const pSy = sy + latY;
    const partnerOpts = {
      coatCol: shadeHex(item.partnerCoat, 1.0, mode),
      pantsCol: pants,
      hairCol: item.partnerHair || item.hairCol,
      isNight,
      isSunset,
      overcast,
      phase: isChatting ? (tSec * 2.2 + (idHash % 7) + 1.1) : (item.stridePhase + 0.35),
      bagCol: item.role === 'schoolkid' ? SCHOOL_BAGS[(idHash + 2) % SCHOOL_BAGS.length] : null,
      scarfCol: (idHash % 3 === 0) ? shadeHex('#f59e0b', 1.0, mode) : null,
      isChatting,
      facing,
      canvasW,
      canvasH,
    };
    if (latY < 0) {
      drawMiniPersonV2(targetCtx, pSx, pSy, sBase * 0.96, partnerOpts);
      drawLeuchtweste(pSx, pSy, sBase * 0.96);
      drawMiniPersonV2(targetCtx, sx, sy, sBase, baseOpts);
      drawLeuchtweste(sx, sy, sBase);
    } else {
      drawMiniPersonV2(targetCtx, sx, sy, sBase, baseOpts);
      drawLeuchtweste(sx, sy, sBase);
      drawMiniPersonV2(targetCtx, pSx, pSy, sBase * 0.96, partnerOpts);
      drawLeuchtweste(pSx, pSy, sBase * 0.96);
    }
    return;
  }

  // Sledding kid: wooden Davoser sled pulled on a rope behind
  if (item.sled) {
    const slX = sx - ux * 3.0 * px;
    const slY = sy - uy * 1.8 * px;
    targetCtx.strokeStyle = isNight ? 'rgba(180,192,210,0.5)' : 'rgba(60,52,44,0.6)';
    targetCtx.lineWidth = Math.max(0.6, 0.5 * px);
    targetCtx.beginPath();
    targetCtx.moveTo(sx - ux * 0.6 * px, sy - 2.2 * px);
    targetCtx.lineTo(slX + ux * 1.1 * px, slY - 0.6 * px);
    targetCtx.stroke();
    targetCtx.fillStyle = shadeHex('#92400e', 1.0, mode);
    targetCtx.fillRect(Math.round(slX - 1.3 * px), Math.round(slY - 1.0 * px), Math.max(2, Math.round(2.6 * px)), Math.max(1, Math.round(0.8 * px)));
    targetCtx.fillStyle = shadeHex('#451a03', 1.0, mode);
    targetCtx.fillRect(Math.round(slX - 1.3 * px), Math.round(slY - 0.2 * px), Math.max(2, Math.round(2.6 * px)), Math.max(1, Math.round(0.35 * px)));
  }

  // Primary person
  drawMiniPersonV2(targetCtx, sx, sy, sBase, baseOpts);
  drawLeuchtweste(sx, sy, sBase);

  // Crisp 2px pixel-art scarf accent at neck height when explicitly requested at lower zoom
  if (item.scarfCol && scarfCol && px < 0.95) {
    targetCtx.fillStyle = scarfCol;
    targetCtx.fillRect(Math.round(sx - 1), Math.round(sy - 4.5 * px), 2, 1);
  }

  // Dog walker: taut leash + animated tiny pixel dog trotting 2.5–3m ahead with sniff sway & wagging tail
  if (item.hasDog) {
    const sniff = Math.sin(tSec * 2.6 + (idHash % 13)) * 0.75 * px;
    const sniffDip = Math.sin(tSec * 3.4 + (idHash % 11)) > 0.55 ? 0.45 * px : 0;
    const dogX = sx + ux * 4.1 * px - uy * sniff;
    const dogY = sy + uy * 2.5 * px + ux * sniff * 0.58;
    const trot = Math.abs(Math.sin(item.stridePhase * 1.6)) * 0.75 * px;
    const tailWag = Math.sin(item.stridePhase * 3.4 + tSec * 2.8) * 0.95 * px;
    targetCtx.strokeStyle = isNight ? 'rgba(203,213,225,0.58)' : 'rgba(68,54,42,0.68)';
    targetCtx.lineWidth = Math.max(0.75, 0.68 * px);
    targetCtx.beginPath();
    targetCtx.moveTo(sx + ux * 0.8 * px, sy - 2.6 * px);
    targetCtx.lineTo(dogX - ux * 0.3 * px, dogY - 1.3 * px);
    targetCtx.stroke();

    const dogCol = shadeHex(item.dogCol || '#9c6b3b', 1.05, mode);
    const dogShade = shadeHex(item.dogCol || '#9c6b3b', 0.74, mode);
    targetCtx.fillStyle = isNight ? 'rgba(6,10,20,0.40)' : 'rgba(18,24,32,0.26)';
    targetCtx.beginPath();
    targetCtx.ellipse(dogX, dogY + 0.45 * px, Math.max(1.4, 1.55 * px), Math.max(0.65, 0.62 * px), 0, 0, Math.PI * 2);
    targetCtx.fill();
    // Trotting legs
    targetCtx.fillStyle = dogShade;
    const legStep = Math.round(Math.sin(item.stridePhase * 1.6) * 0.55 * px);
    targetCtx.fillRect(Math.round(dogX - 0.95 * px + legStep), Math.round(dogY - 0.7 * px), Math.max(1, Math.round(0.6 * px)), Math.max(1, Math.round(0.95 * px)));
    targetCtx.fillRect(Math.round(dogX + 0.45 * px - legStep), Math.round(dogY - 0.7 * px), Math.max(1, Math.round(0.6 * px)), Math.max(1, Math.round(0.95 * px)));
    // Body, sniffing head, red collar pixel, perky ear & wagging tail
    targetCtx.fillStyle = dogCol;
    targetCtx.fillRect(Math.round(dogX - 1.3 * px), Math.round(dogY - 1.65 * px - trot), Math.max(2, Math.round(2.7 * px)), Math.max(1.3, Math.round(1.45 * px)));
    targetCtx.fillStyle = '#dc2626';
    targetCtx.fillRect(Math.round(dogX + ux * 0.65 * px - 0.3 * px), Math.round(dogY - 1.65 * px - trot), Math.max(1, Math.round(0.6 * px)), Math.max(1, Math.round(1.1 * px)));
    targetCtx.fillStyle = dogCol;
    targetCtx.fillRect(Math.round(dogX + ux * 1.15 * px - 0.55 * px), Math.round(dogY - 2.25 * px - trot + sniffDip), Math.max(1, Math.round(1.2 * px)), Math.max(1, Math.round(1.15 * px)));
    targetCtx.fillStyle = dogShade;
    targetCtx.fillRect(Math.round(dogX + ux * 0.85 * px - 0.3 * px), Math.round(dogY - 2.55 * px - trot + sniffDip), Math.max(1, Math.round(0.6 * px)), Math.max(1, Math.round(0.65 * px)));
    targetCtx.fillStyle = dogCol;
    targetCtx.fillRect(Math.round(dogX - ux * 1.45 * px), Math.round(dogY - 2.15 * px - trot + tailWag * 0.55), Math.max(1, Math.round(0.95 * px)), Math.max(1, Math.round(0.9 * px)));
  }

  // Parent with stroller: detailed canopy + chassis + wheels pushed ahead
  if (item.hasStroller) {
    const stX = sx + ux * 2.6 * px;
    const stY = sy + uy * 1.6 * px;
    targetCtx.strokeStyle = isNight ? '#64748b' : '#334155';
    targetCtx.lineWidth = Math.max(0.8, 0.7 * px);
    targetCtx.beginPath();
    targetCtx.moveTo(sx + ux * 0.7 * px, sy - 3.2 * px);
    targetCtx.lineTo(stX, stY - 2.2 * px);
    targetCtx.stroke();
    // Stroller basket & rounded sun canopy
    targetCtx.fillStyle = shadeHex('#1e3a5f', 1.0, mode);
    targetCtx.fillRect(Math.round(stX - 1.25 * px), Math.round(stY - 2.7 * px), Math.max(2, Math.round(2.6 * px)), Math.max(2, Math.round(1.8 * px)));
    targetCtx.fillStyle = shadeHex('#3b82f6', 0.92, mode);
    targetCtx.beginPath();
    targetCtx.arc(stX - ux * 0.35 * px, stY - 2.7 * px, Math.max(1.2, 1.35 * px), Math.PI, 0);
    targetCtx.fill();
    targetCtx.fillStyle = shadeHex('#cbd5e1', 1.0, mode);
    targetCtx.fillRect(Math.round(stX - 0.85 * px), Math.round(stY - 2.3 * px), Math.max(1.5, Math.round(1.6 * px)), Math.max(1, Math.round(0.8 * px)));
    targetCtx.fillStyle = '#0f172a';
    const wSz = Math.max(1, Math.round(0.9 * px));
    targetCtx.fillRect(Math.round(stX - 1.15 * px), Math.round(stY - 0.6 * px), wSz, wSz);
    targetCtx.fillRect(Math.round(stX + 0.55 * px), Math.round(stY - 0.6 * px), wSz, wSz);
  }
}

// ---------------------------------------------------------------------------
// v18.4 time-of-day / weekday / weather presence model for ambient archetypes.
// Each ambient agent gets a deterministic low-discrepancy rank in [0,1); it is
// present while rank < demand(role). Changes fade over PRESENCE_FADE_SEC.
// ---------------------------------------------------------------------------
const PRESENCE_FADE_SEC = 0.3;
const AMBIENT_ROLES = ['rail_commuter', 'bus_rider', 'pier_pax', 'lindt_visitor', 'crosswalk_commuter', 'dog_walker',
  'stroller_parent', 'couple', 'jogger', 'schoolkid', 'seebad_bather', 'village_walker'];

function inWin(h, a, b) {
  return h >= a && h < b;
}

/** Fill `out[role]` with the active share (0..1) of each ambient pool. Pure & deterministic. */
export function computeAmbientDemand(minOfDay, dayOfWeek, condition, season, month, out) {
  const h = (((minOfDay % 1440) + 1440) % 1440) / 60;
  const dow = Number.isInteger(dayOfWeek) ? dayOfWeek : 3;
  const weekday = dow >= 1 && dow <= 5;
  const sun = dow === 0;
  const sat = dow === 6;
  const rain = condition === 'rain';
  const snow = condition === 'snow';
  const winter = season === 'winter';
  const deadNight = h >= 0.6 && h < 5.3;
  const lateEve = h >= 22.5 || h < 0.6;
  const morningPeak = weekday && inWin(h, 6.5, 8.6);
  const eveningPeak = weekday && inWin(h, 16.5, 19.0);

  // Rail: weekday peaks, near-empty after the last S-Bahn, none 01–05
  let rail = deadNight ? 0.04 : (lateEve ? 0.3 : 0.55);
  if (morningPeak || eveningPeak) rail = 1;
  if (!weekday && !deadNight && !lateEve) rail = sun ? 0.35 : 0.5;
  out.rail_commuter = rail;

  // Bus 161/165 operate 06:00–00:30
  const busOn = !(h >= 0.5 && h < 6);
  let bus = busOn ? (morningPeak || eveningPeak ? 1 : (lateEve ? 0.25 : 0.6)) : 0;
  if (busOn && sun) bus *= 0.55;
  out.bus_rider = bus;

  // Pier: ZSG Kursschiff; winter only sparse midday calls
  out.pier_pax = winter ? (inWin(h, 10.8, 17.2) ? 0.35 : 0) : (inWin(h, 7, 21.5) ? 1 : 0);

  // Lindt Home of Chocolate: open daily 10–18 ("chocolate pilgrims" between Bendlikon pier / Bahnhof & Lindt)
  let lindt = inWin(h, 9.75, 18.25) ? 0.85 : 0;
  if (lindt > 0 && (sat || sun)) lindt = 1;
  if (lindt > 0 && month === 12) lindt = Math.min(1, lindt + 0.15);
  out.lindt_visitor = lindt;

  // Generic street activity
  let street = deadNight ? 0.03 : (lateEve ? 0.18 : (inWin(h, 5.3, 6.5) ? 0.3 : 0.75));
  if (morningPeak || eveningPeak || inWin(h, 11.5, 13.5)) street = Math.max(street, 0.95);
  out.crosswalk_commuter = street;

  // Dog walkers: 06:45–08:30 and 17:15–19:30 peaks on lakeside parks & ridge paths
  let dog = deadNight ? 0 : (lateEve ? 0.15 : 0.55);
  if (inWin(h, 6.75, 8.5) || inWin(h, 17.25, 19.5)) dog = 1;
  if (inWin(h, 21.5, 22.5)) dog = 0.45;
  out.dog_walker = dog;

  // Strollers: daytime, more at weekends
  out.stroller_parent = inWin(h, 9, 17.5) ? (sun || sat ? 1 : 0.6) : 0;

  // Couples / promenaders: evenings & Sunday
  let couple = deadNight ? 0 : (lateEve ? 0.15 : (inWin(h, 6, 10) ? 0.2 : 0.5));
  if (inWin(h, 17.5, 21.5)) couple = 0.85;
  if ((sun || sat) && inWin(h, 10, 18)) couple = 1;
  out.couple = couple;

  // Lake joggers: weekday 06:30–08:00 / 17:00–19:00, weekend mornings
  let jog = (h < 6 || h >= 21.5) ? 0 : 0.25;
  if (weekday && (inWin(h, 6.5, 8) || inWin(h, 17, 19))) jog = 1;
  if (!weekday && inWin(h, 8, 11.5)) jog = 1;
  out.jogger = jog;

  // Schoolkids: Volksschule legs on school days; Wednesday afternoon free
  let kid = 0;
  if (weekday) {
    if (inWin(h, 7.6, 8.25) || inWin(h, 11.8, 12.25) || inWin(h, 15.45, 16.25)) kid = 1;
    else if (dow !== 3 && inWin(h, 13.25, 13.75)) kid = 1;
    else if (dow === 3 && inWin(h, 13.5, 17.5)) kid = 0.7;
    else if (inWin(h, 16.25, 18.5)) kid = 0.35;
    else if (inWin(h, 8.25, 15.45)) kid = 0.05;
  } else if (inWin(h, 9.5, 18)) {
    kid = sat ? 0.45 : 0.3;
  }
  if (snow && !deadNight && inWin(h, 9.5, 17) && kid < 0.8 && !(weekday && dow !== 3 && inWin(h, 8.25, 15.45))) kid = 0.8;
  out.schoolkid = kid;

  // Seebad: summer season only
  out.seebad_bather = (season === 'summer' && inWin(h, 9.5, 20.5)) ? 1 : 0;

  // Villagers: shops closed Sunday, church-goers 09:15–10:15
  let vill = deadNight ? 0.04 : (lateEve ? 0.2 : 0.7);
  if (inWin(h, 8, 12) || inWin(h, 16, 18.5)) vill = Math.max(vill, 0.9);
  if (sun && !deadNight && !lateEve) vill = inWin(h, 9.25, 10.25) ? 1 : 0.5;
  out.village_walker = vill;

  // Weather modulation
  if (rain) {
    out.dog_walker *= 0.75; out.stroller_parent *= 0.25; out.couple *= 0.35; out.jogger *= 0.3;
    out.village_walker *= 0.65; out.crosswalk_commuter *= 0.8; out.lindt_visitor *= 1.0;
  } else if (snow) {
    out.stroller_parent *= 0.35; out.couple *= 0.6; out.jogger *= 0.15; out.village_walker *= 0.8;
  }
  return out;
}

export function createPedestrianSim(animData) {
  const masterW = (animData && animData.canvas_width) || 28024;
  const masterH = (animData && animData.canvas_height) || 12373;
  const depthMin = (animData && typeof animData.depth_min === 'number') ? animData.depth_min : -2400.0;
  const depthMax = (animData && typeof animData.depth_max === 'number') ? animData.depth_max : 2400.0;
  const mppMaster = (animData && typeof animData.mpp === 'number') ? animData.mpp : 0.11;
  const resFactor = 0.25 / mppMaster;
  const depthSlopeGround = mppMaster * Math.sqrt(3) * (65535.0 / Math.max(1.0, depthMax - depthMin));
  const network = (animData && animData.network) || {};
  const vig = (animData && animData.ambient && animData.ambient.vignettes) || {};
  const roads = (animData && animData.roads) || [];
  const trains = (animData && animData.trains) || [];
  const ships = (animData && animData.ships) || [];

  const poisList = Array.isArray(network.pois) ? network.pois : [];
  const poiById = new Map();
  for (const p of poisList) poiById.set(p.id, p);

  // Build undirected footpath graph + all-pairs shortest-path next-hop table
  const footpaths = Array.isArray(network.footpaths) ? network.footpaths : [];
  const adj = new Map();
  const edgeById = new Map();
  const fpNodes = new Set();

  for (const fp of footpaths) {
    if (!fp || !Array.isArray(fp.pts) || fp.pts.length < 2) continue;
    const lenM = Math.max(10, fp.length_m || 120);
    edgeById.set(fp.id, fp);
    fpNodes.add(fp.from_poi);
    fpNodes.add(fp.to_poi);
    if (!adj.has(fp.from_poi)) adj.set(fp.from_poi, []);
    if (!adj.has(fp.to_poi)) adj.set(fp.to_poi, []);
    adj.get(fp.from_poi).push({ edgeId: fp.id, toNode: fp.to_poi, pts: fp.pts, lengthM: lenM, forward: true, kind: fp.kind || 'village' });
    adj.get(fp.to_poi).push({ edgeId: fp.id, toNode: fp.from_poi, pts: fp.pts, lengthM: lenM, forward: false, kind: fp.kind || 'village' });
  }

  const fpNodeList = Array.from(fpNodes);
  const nextHop = new Map();

  for (const src of fpNodeList) {
    const dist = new Map();
    const firstStep = new Map();
    const visited = new Set();
    dist.set(src, 0);
    while (visited.size < fpNodeList.length) {
      let best = null;
      let bestD = Infinity;
      for (const [k, d] of dist.entries()) {
        if (!visited.has(k) && d < bestD) {
          bestD = d;
          best = k;
        }
      }
      if (!best) break;
      visited.add(best);
      const edges = adj.get(best) || [];
      for (const e of edges) {
        const nd = bestD + e.lengthM;
        if (nd < (dist.get(e.toNode) ?? Infinity)) {
          dist.set(e.toNode, nd);
          firstStep.set(e.toNode, best === src ? e : firstStep.get(best));
        }
      }
    }
    for (const dst of fpNodeList) {
      if (dst !== src && firstStep.has(dst)) {
        nextHop.set(`${src}|${dst}`, firstStep.get(dst));
      }
    }
  }

  function findFootpathRoute(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return [];
    const steps = [];
    let cur = fromId;
    let guard = 0;
    while (cur !== toId && guard < 20) {
      const step = nextHop.get(`${cur}|${toId}`);
      if (!step) return [];
      steps.push(step);
      cur = step.toNode;
      guard++;
    }
    return cur === toId ? steps : [];
  }

  // Feeder street polylines (respecting entryAtStart polarity)
  const feeders = (Array.isArray(network.feeders) ? network.feeders : [])
    .filter((f) => f && Array.isArray(f.pts) && f.pts.length >= 2)
    .map((f) => {
      const road = roads.find((r) => r.id === f.connects_road);
      let entryAtStart = true;
      if (road && road.pts && road.pts.length >= 2 && typeof f.connects_frac === 'number') {
        const jPos = samplePathAt(road.pts, clamp(f.connects_frac, 0, 1), masterW, masterH, 2);
        if (jPos) {
          const p0 = f.pts[0];
          const p1 = f.pts[f.pts.length - 1];
          const d0 = Math.hypot(p0[0] * masterW - jPos.wx, p0[1] * masterH - jPos.wy);
          const d1 = Math.hypot(p1[0] * masterW - jPos.wx, p1[1] * masterH - jPos.wy);
          entryAtStart = d0 <= d1;
        }
      }
      return {
        id: f.id,
        name: f.name || f.id,
        kind: f.kind || 'residential',
        pts: f.pts,
        lengthM: Math.max(25, f.length_m || 140),
        poiId: f.poi_id || null,
        entryAtStart,
      };
    });
  const feederById = new Map();
  for (const fd of feeders) feederById.set(fd.id, fd);

  // Non-motorway road sidewalks (with safe inland lateral offset on Seestrasse)
  const sidewalkRoads = roads.filter((r) => r && r.kind !== 'motorway' && Array.isArray(r.pts) && r.pts.length >= 4);

  // Crosswalk bindings (all 8 Swiss zebra crossings)
  const crosswalks = (Array.isArray(network.crosswalks) ? network.crosswalks : [])
    .filter((c) => c && c.id && Number.isFinite(c.u) && Number.isFinite(c.v));
  const cwById = new Map();
  for (const cw of crosswalks) cwById.set(cw.id, cw);

  // Bus-stop POI <-> traffic.js dwellingStops ("roadId:stopIdx") mapping
  const busPois = poisList.filter((p) => p.kind === 'bus_stop' || (p.id && p.id.startsWith('poi_bus_')));
  const stopKeyToPoi = new Map();
  const poiToStopKeys = new Map();
  const poiCurbGeo = new Map();

  for (const rd of roads) {
    if (!Array.isArray(rd.stops) || rd.stops.length === 0 || !rd.pts || rd.pts.length < 2) continue;
    const isMain = rd.kind === 'seestrasse';
    for (let sIdx = 0; sIdx < rd.stops.length; sIdx++) {
      const pos = samplePathAt(rd.pts, rd.stops[sIdx], masterW, masterH, 3);
      if (!pos) continue;
      let bestPoi = null;
      let bestDist = 42 * resFactor;
      for (const bp of busPois) {
        const d = Math.hypot(bp.u * masterW - pos.wx, bp.v * masterH - pos.wy);
        if (d < bestDist) {
          bestDist = d;
          bestPoi = bp;
        }
      }
      if (!bestPoi) continue;
      const stopKey = `${rd.id}:${sIdx}`;
      stopKeyToPoi.set(stopKey, bestPoi.id);
      if (!poiToStopKeys.has(bestPoi.id)) poiToStopKeys.set(bestPoi.id, []);
      poiToStopKeys.get(bestPoi.id).push(stopKey);

      if (!poiCurbGeo.has(bestPoi.id)) {
        const isLakeLane = isMain && rd.id === 'seestrasse_nb';
        let rx;
        let ry;
        if (isMain) {
          // True screen-space perpendicular matches the projected Seestrasse lane separation
          const tm = Math.hypot(pos.tx, pos.ty) || 1;
          rx = -pos.ty / tm;
          ry = pos.tx / tm;
          // Point strictly outward from Seestrasse centerline: inland (up-left) for SB, lakeward (down-right) for NB
          if ((!isLakeLane && ry > 0) || (isLakeLane && ry < 0)) {
            rx = -rx;
            ry = -ry;
          }
        } else {
          const isoY = 0.55;
          const gx = pos.tx;
          const gy = pos.ty / isoY;
          const gm = Math.hypot(gx, gy) || 1;
          rx = -gy / gm;
          ry = (gx / gm) * isoY;
        }
        const swRoadIdx = sidewalkRoads.indexOf(rd);
        const rdLenM = Math.max(20, rd.length_m || 400);
        const baseD16 = pos.d16 || bestPoi.d16 || 30000;
        const curbD16 = isMain ? clamp(baseD16 + (isLakeLane ? -38 : 38), 1, 65534) : baseD16;
        poiCurbGeo.set(bestPoi.id, {
          u: pos.wx / masterW,
          v: pos.wy / masterH,
          d16: curbD16,
          tx: pos.tx,
          ty: pos.ty,
          rx,
          ry,
          isMain,
          roadIdx: swRoadIdx >= 0 ? swRoadIdx : 0,
          roadDistM: clamp(rd.stops[sIdx] * rdLenM, Math.min(10, rdLenM * 0.1), Math.max(11, rdLenM - Math.min(10, rdLenM * 0.1))),
          roadName: formatRoadName(rd),
          routeLabel: isMain ? 'Bus 161' : 'Bus 165',
          stopName: bestPoi.name || bestPoi.id,
        });
      }
    }
  }
  const activeBusPoiIds = Array.from(poiCurbGeo.keys());
  const fpBusPoiIds = activeBusPoiIds.filter((id) => fpNodes.has(id));

  // Landmark anchors
  const bhVig = vig.bahnhof_kilchberg || {
    plat_sw: [0.55049, 0.50304],
    plat_ne: [0.56449, 0.49558],
    footbridge: [[0.56281, 0.49120], [0.56679, 0.49719]],
  };
  const platSw = bhVig.plat_sw || [0.55049, 0.50304];
  const platNe = bhVig.plat_ne || [0.56449, 0.49558];
  const bhFb = bhVig.footbridge || [[0.56281, 0.49120], [0.56679, 0.49719]];

  const bpPax = (vig.bendlikon_pier && vig.bendlikon_pier.pax) || [0.58359, 0.57841];
  const pierHeadPoi = poiById.get('poi_bendlikon_pier') || { u: 0.57942, v: 0.57238, d16: 29749 };
  const gangplankLand = [bpPax[0], bpPax[1]];
  const gangplankBoat = [0.5857, 0.5839];

  const lindtPlaza = (vig.lindt_hoc && vig.lindt_hoc.plaza) || [0.37800, 0.65101];

  // Social pause anchors (3 Dorfbrunnen fountains + 2 lakefront benches + Bendlikon harbor railing)
  const socialAnchors = [];
  const rawFountains = (animData && animData.ambient && animData.ambient.fountains) || [];
  for (const ft of rawFountains) {
    if (Number.isFinite(ft.u) && Number.isFinite(ft.v)) {
      socialAnchors.push({ u: ft.u, v: ft.v, label: 'Dorfbrunnen Fountain' });
    }
  }
  for (const fpId of ['fp_pier_morfanlage', 'fp_bendlikon_lindt']) {
    const fp = edgeById.get(fpId);
    if (fp && fp.pts.length >= 3) {
      const mid = fp.pts[Math.floor(fp.pts.length * 0.5)];
      socialAnchors.push({ u: mid[0], v: mid[1], label: 'Lakefront Bench' });
    }
  }
  socialAnchors.push({ u: pierHeadPoi.u, v: pierHeadPoi.v, label: 'Bendlikon Harbor Railing' });

  // Curated route POI pools per archetype
  const PROMENADE_POIS = ['poi_morfanlage', 'poi_bendlikon_pier', 'poi_bus_bendlikon', 'poi_lindt_plaza', 'poi_bus_lindt', 'poi_seebad', 'poi_bus_schooren']
    .filter((id) => fpNodes.has(id));
  const SCHOOL_POIS = ['poi_bahnhof', 'poi_schulhaus_dorf', 'poi_bus_schwelle', 'poi_schulhaus_brunnenmoos', 'poi_kirche']
    .filter((id) => fpNodes.has(id));
  const SLED_POIS = ['poi_kirche', 'poi_navillepark', 'poi_sulzergut', 'poi_fountain_kirche']
    .filter((id) => fpNodes.has(id));
  const DOG_POIS = ['poi_navillepark', 'poi_morfanlage', 'poi_sulzergut', 'poi_bendlikon_pier', 'poi_kirche', 'poi_sanatorium', 'poi_schulhaus_brunnenmoos', 'poi_gemeindehaus']
    .filter((id) => fpNodes.has(id));
  const BAHNHOF_APPROACH_POIS = ['poi_bus_bendlikon', 'poi_bendlikon_pier', 'poi_schulhaus_dorf', 'poi_bus_schwelle']
    .filter((id) => fpNodes.has(id));
  const PIER_APPROACH_POIS = ['poi_bahnhof', 'poi_bus_bendlikon', 'poi_morfanlage', 'poi_lindt_plaza']
    .filter((id) => fpNodes.has(id));
  const LINDT_APPROACH_POIS = ['poi_bendlikon_pier', 'poi_bahnhof', 'poi_bus_lindt', 'poi_bus_bendlikon', 'poi_seebad', 'poi_navillepark']
    .filter((id) => fpNodes.has(id));

  // Simulation state
  let initialized = false;
  let currentMode = 'day';
  let simTime = 0;
  let subStepRem = 0;
  let lastTargetT = -1;
  let lastPedBracketed = false;
  let rng = createRng('kilchberg-ped-v8:day:0');
  let agents = [];
  let occupiedCrosswalks = new Set();
  const prevTrainDwelling = new Map();
  const prevStopDwelling = new Map();
  let prevShipDocked = false;

  // v14/v15 spec-driven named inhabitants, clock, spatial grid, and vehicle safety state
  let inhabitantSpecs = null;
  let clockSnapshot = null;
  let lastVehiclePositions = null;
  let spatialGrid = null;
  let extraPedestrianPositions = null;
  const _vehQueryBuf = [];
  let weatherSnapshot = null;
  let railPlatformStates = null;
  let busRouteSpecs = null;
  const roleDemand = {};
  for (let i = 0; i < AMBIENT_ROLES.length; i++) roleDemand[AMBIENT_ROLES[i]] = 1;
  let demandMinKey = -1;
  const railSpawnCount = new Map();
  const busStopSpawnCount = new Map();
  const busEtaByPoi = new Map();
  const roadByIdLocal = new Map();
  for (let ri = 0; ri < roads.length; ri++) {
    if (roads[ri] && roads[ri].id) roadByIdLocal.set(roads[ri].id, roads[ri]);
  }

  function refreshRoleDemand(force) {
    const minOfDay = getCurrentMinOfDay();
    const dow = clockSnapshot && Number.isFinite(clockSnapshot.dayOfWeek) ? clockSnapshot.dayOfWeek : 3;
    const cond = weatherSnapshot && typeof weatherSnapshot.condition === 'string' ? weatherSnapshot.condition : 'sunny';
    const season = (weatherSnapshot && weatherSnapshot.season) || (clockSnapshot && clockSnapshot.season) || 'summer';
    const month = clockSnapshot && Number.isFinite(clockSnapshot.month) ? clockSnapshot.month : 6;
    const key = Math.floor(minOfDay) * 8 + dow;
    const wKey = `${key}|${cond}|${season}|${month}`;
    if (!force && wKey === demandMinKey) return;
    demandMinKey = wKey;
    computeAmbientDemand(minOfDay, dow, cond, season, month, roleDemand);
  }

  function isAgentWanted(ag) {
    if (!(ag.rank >= 0)) return true;
    const d = roleDemand[ag.role];
    return d === undefined ? true : ag.rank < d;
  }

  function assignPresenceRanks() {
    const counters = {};
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (ag.inhabitantId || roleDemand[ag.role] === undefined) continue;
      const n = counters[ag.role] || 0;
      counters[ag.role] = n + 1;
      // Golden-ratio low-discrepancy sequence: any active share picks agents spread over all routes
      const r = (n * 0.6180339887 + (hashString(ag.role) % 1000) / 1000) % 1;
      ag.rank = r;
      ag.presence = isAgentWanted(ag) ? 1 : 0;
    }
  }

  function stepPresence(dt) {
    const k = dt / PRESENCE_FADE_SEC;
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (!(ag.rank >= 0)) continue;
      if (isAgentWanted(ag)) {
        if (ag.presence < 1) ag.presence = Math.min(1, ag.presence + k);
      } else if (ag.presence > 0) {
        ag.presence = Math.max(0, ag.presence - k);
      }
    }
  }

  function zurichBoundShare() {
    const minOfDay = getCurrentMinOfDay();
    const h = minOfDay / 60;
    const dow = clockSnapshot && Number.isFinite(clockSnapshot.dayOfWeek) ? clockSnapshot.dayOfWeek : 3;
    const weekday = dow >= 1 && dow <= 5;
    if (weekday && h >= 6.0 && h < 9.0) return 0.75;
    if (weekday && h >= 16.5 && h < 19.0) return 0.35;
    return 0.5;
  }

  function getCurrentMinOfDay() {
    if (clockSnapshot && Number.isFinite(clockSnapshot.zurichSecOfDay)) {
      return ((clockSnapshot.zurichSecOfDay / 60) % 1440 + 1440) % 1440;
    }
    if (currentMode === 'sunset') return 19 * 60 + 42;
    if (currentMode === 'night') return 22 * 60 + 15;
    return 14 * 60 + 22;
  }

  function findNearestFpPoi(u, v) {
    let bestId = fpNodeList[0] || null;
    let bestD2 = Infinity;
    for (let i = 0; i < fpNodeList.length; i++) {
      const id = fpNodeList[i];
      const p = poiById.get(id);
      if (!p) continue;
      const du = (p.u - u) * masterW;
      const dv = (p.v - v) * masterH;
      const d2 = du * du + dv * dv;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestId = id;
      }
    }
    return bestId;
  }

  function resolvePoiToFp(poiId, uvFallback) {
    if (poiId && fpNodes.has(poiId)) return poiId;
    if (poiId && poiById.has(poiId)) {
      const p = poiById.get(poiId);
      return findNearestFpPoi(p.u, p.v);
    }
    if (Array.isArray(uvFallback) && uvFallback.length >= 2) {
      return findNearestFpPoi(uvFallback[0], uvFallback[1]);
    }
    return fpNodeList[0] || null;
  }

  function resolveInhabitantSlot(spec, minOfDay) {
    const routine = Array.isArray(spec.routine) ? spec.routine : [];
    for (let i = 0; i < routine.length; i++) {
      const s = routine[i];
      if (minOfDay >= s.startMin && minOfDay < s.endMin) return s;
    }
    return routine[0] || { activity: 'promenade_walk', targetPoi: 'poi_morfanlage', transport: 'walk' };
  }

  function formatActivityLabel(activity) {
    const map = {
      home: 'At Home / Neighborhood Stroll',
      commute_rail: 'Rail Commute (Bahnhof Kilchberg)',
      commute_bus: 'ZVV Bus Commute',
      work: 'Working in Kilchberg',
      school: 'Attending School',
      errand_lindt: 'Visiting Lindt Home of Chocolate',
      errand_village: 'Village Errand',
      seebad: 'Seebad Kilchberg',
      promenade_walk: 'Lakeside Promenade Walk',
      dog_walk: 'Walking the Dog',
      church: 'Church Visit',
      cafe: 'Village Café Pause',
      sports: 'Sports & Recreation',
    };
    return map[activity] || String(activity || 'Walking').replace(/_/g, ' ');
  }

  function hasActiveSpatialGrid() {
    return !!(spatialGrid && typeof spatialGrid.queryRadius === 'function' && spatialGrid.getCount() > 0);
  }

  function isOncomingVehicleUnsafeAt(u, v, radiusM = 16.0, nearOnly = false) {
    const useGrid = hasActiveSpatialGrid();
    if (!useGrid && (!Array.isArray(lastVehiclePositions) || lastVehiclePositions.length === 0)) return false;
    const pm = uvToMeters(u, v);
    const hits = useGrid ? spatialGrid.queryRadius(pm.xM, pm.yM, radiusM + 10.0, 'veh', _vehQueryBuf) : null;
    const count = useGrid ? hits.length : lastVehiclePositions.length;

    for (let i = 0; i < count; i++) {
      const veh = useGrid ? hits[i].data : lastVehiclePositions[i];
      if (!veh || veh.isMotorway) continue;
      const dx = pm.xM - veh.xM;
      const dy = pm.yM - veh.yM;
      const maxR = radiusM + 0.5 * veh.lengthM;
      if (dx * dx + dy * dy > maxR * maxR) continue;
      const fwd = dx * veh.txM + dy * veh.tyM;
      const lat = Math.abs(-dx * veh.tyM + dy * veh.txM);
      // Vehicle already occupying or right beside the crossing (even if stopped or creeping)
      if (Math.abs(fwd) < 0.5 * veh.lengthM + 2.5 && lat < 2.5) return true;
      // Any moving vehicle (including slow creeping cars, v > 0.05) heading toward the crossing
      if (fwd > 0 && lat < 2.5 && veh.v > 0.05) {
        const stopDist = (veh.v * veh.v) / (2.0 * 3.0) + veh.v * 0.6;
        const unsafeRange = nearOnly
          ? Math.max(4.5, stopDist + 2.5)
          : Math.max(5.0, stopDist + 4.5);
        if (fwd < 0.5 * veh.lengthM + Math.min(radiusM, unsafeRange)) return true;
      }
    }
    return false;
  }

  function isVehicleOccupyingSpot(u, v) {
    const useGrid = hasActiveSpatialGrid();
    if (!useGrid && (!Array.isArray(lastVehiclePositions) || lastVehiclePositions.length === 0)) return false;
    const pm = uvToMeters(u, v);
    const hits = useGrid ? spatialGrid.queryRadius(pm.xM, pm.yM, 12.0, 'veh', _vehQueryBuf) : null;
    const count = useGrid ? hits.length : lastVehiclePositions.length;

    for (let i = 0; i < count; i++) {
      const veh = useGrid ? hits[i].data : lastVehiclePositions[i];
      if (!veh || veh.isMotorway) continue;
      const dx = pm.xM - veh.xM;
      const dy = pm.yM - veh.yM;
      const maxR = 0.5 * veh.lengthM + 3.0;
      if (dx * dx + dy * dy > maxR * maxR) continue;
      const fwd = dx * veh.txM + dy * veh.tyM;
      const lat = Math.abs(-dx * veh.tyM + dy * veh.txM);
      const isFeeder = !!(veh.roadKind === 'feeder' || (veh.id && String(veh.id).startsWith('feeder:')));
      const isCitCar = !!(veh.kind === 'citizen_car' || (veh.id && String(veh.id).startsWith('cit_car:')));
      const isStopped = (veh.v || 0) < 0.45;
      if (isFeeder) {
        // Stay strictly outside traffic.js's feeder clearance clamp (halfLen + 0.5, lat < 1.35) even when stopped
        const fwdMax = isStopped ? 0.85 : 2.6;
        if (fwd > -0.5 * veh.lengthM - 0.85 && fwd < 0.5 * veh.lengthM + fwdMax && lat < 1.55) {
          return true;
        }
      } else if (isCitCar) {
        if (fwd > -0.5 * veh.lengthM - 0.8 && fwd < 0.5 * veh.lengthM + 3.0 && lat < 1.45) {
          return true;
        }
      } else if (isStopped) {
        // Yielding/stopped vehicle: only block the physical body so pedestrians cross cleanly without deadlocking
        if (fwd > -0.5 * veh.lengthM - 0.25 && fwd < 0.5 * veh.lengthM + 0.35 && lat < 1.05) {
          return true;
        }
      } else if (fwd > -0.5 * veh.lengthM - 0.6 && fwd < 0.5 * veh.lengthM + 2.4 && lat < 1.35) {
        return true;
      }
    }
    return false;
  }

  function findOverlappingVehicle(u, v, padFwd = 0.35, padLat = 1.35) {
    const useGrid = hasActiveSpatialGrid();
    if (!useGrid && (!Array.isArray(lastVehiclePositions) || lastVehiclePositions.length === 0)) return null;
    const pm = uvToMeters(u, v);
    let best = null;
    let bestPen = -1;
    const hits = useGrid ? spatialGrid.queryRadius(pm.xM, pm.yM, padFwd + 12.0, 'veh', _vehQueryBuf) : null;
    const count = useGrid ? hits.length : lastVehiclePositions.length;

    for (let i = 0; i < count; i++) {
      const veh = useGrid ? hits[i].data : lastVehiclePositions[i];
      if (!veh || veh.isMotorway) continue;
      const isFeeder = !!(veh.roadKind === 'feeder' || (veh.id && String(veh.id).startsWith('feeder:')));
      const isBus = veh.kind === 'bus' || veh.kind === 'bus_artic';
      const effPadFwd = isFeeder ? Math.max(padFwd, 0.85) : padFwd;
      const effPadLat = isFeeder ? Math.max(padLat, 1.55) : (isBus ? Math.max(padLat, 1.55) : padLat);
      const parts = (veh.kind === 'bus_artic' && veh.articFront && veh.articRear)
        ? [veh.articFront, veh.articRear]
        : [veh];
      for (let pi = 0; pi < parts.length; pi++) {
        const part = parts[pi];
        const halfLen = 0.5 * part.lengthM;
        const dx = pm.xM - part.xM;
        const dy = pm.yM - part.yM;
        const maxR = halfLen + effPadFwd + 2.5;
        if (dx * dx + dy * dy > maxR * maxR) continue;
        const fwd = dx * part.txM + dy * part.tyM;
        const signedLat = -dx * part.tyM + dy * part.txM;
        const lat = Math.abs(signedLat);
        if (Math.abs(fwd) < halfLen + effPadFwd && lat < effPadLat) {
          const pen = (effPadLat - lat) + (halfLen + effPadFwd - Math.abs(fwd));
          if (pen > bestPen) {
            bestPen = pen;
            best = { veh, xM: pm.xM, yM: pm.yM, fwd, signedLat, lat, halfLen, effPadLat };
          }
        }
      }
    }
    return best;
  }

  function isGroundVehicleCheckable(ag) {
    if (!ag || ag.onElevatedDeck) return false;
    const st = ag.state;
    return st !== 'in_transit' && st !== 'boarding' && st !== 'alighting'
      && st !== 'queue_rail' && st !== 'walk_footbridge'
      && st !== 'queue_pier' && st !== 'walk_pier_deck' && st !== 'walk_gangplank';
  }

  function escapeVehicleOverlap(ag) {
    if (!isGroundVehicleCheckable(ag)) return false;
    const hit = findOverlappingVehicle(ag.u, ag.v, 0.3, 1.35);
    if (!hit) return false;
    const { veh, xM, yM, fwd, signedLat, lat, halfLen, effPadLat } = hit;
    const sideSign = signedLat >= 0 ? 1 : -1;
    const nx = -veh.tyM;
    const ny = veh.txM;
    const targetLat = Math.max(1.85, (effPadLat || 1.35) + 0.45);
    const shiftOut = Math.max(0.4, targetLat - lat);
    const shiftOpp = targetLat + lat;
    const fwdSign = fwd >= 0 ? 1 : -1;
    const shiftLong = (halfLen + 1.5) - Math.abs(fwd);

    const candidates = [
      { x: xM + nx * sideSign * shiftOut, y: yM + ny * sideSign * shiftOut },
      { x: xM - nx * sideSign * shiftOpp, y: yM - ny * sideSign * shiftOpp },
      { x: xM + veh.txM * fwdSign * Math.max(0.5, shiftLong), y: yM + veh.tyM * fwdSign * Math.max(0.5, shiftLong) },
      { x: xM + nx * sideSign * (shiftOut + 1.2), y: yM + ny * sideSign * (shiftOut + 1.2) },
    ];
    for (let ci = 0; ci < candidates.length; ci++) {
      const uv = metersToUv(candidates[ci].x, candidates[ci].y);
      const cu = clamp(uv.u, 0.002, 0.998);
      const cv = clamp(uv.v, 0.002, 0.998);
      if (!findOverlappingVehicle(cu, cv, 0.25, 1.25)) {
        ag.u = cu;
        ag.v = cv;
        return true;
      }
    }
    const fallbackUv = metersToUv(candidates[0].x, candidates[0].y);
    ag.u = clamp(fallbackUv.u, 0.002, 0.998);
    ag.v = clamp(fallbackUv.v, 0.002, 0.998);
    return true;
  }

  function resolveAllVehicleOverlaps() {
    if (!hasActiveSpatialGrid() && (!Array.isArray(lastVehiclePositions) || lastVehiclePositions.length === 0)) return;
    for (let pass = 0; pass < 2; pass++) {
      let anyEscaped = false;
      for (let i = 0; i < agents.length; i++) {
        if (escapeVehicleOverlap(agents[i])) anyEscaped = true;
      }
      if (!anyEscaped) break;
    }
  }

  function inhabitantSpecSignature(spec) {
    if (!spec) return '';
    return JSON.stringify({
      id: spec.id || null,
      name: spec.name || null,
      role: spec.role || null,
      home: spec.home || null,
      workplace: spec.workplace || null,
      appearance: spec.appearance || null,
      routine: spec.routine || null,
    });
  }

  function createInhabitantAgent(spec, idx, arng, forceVisible = false) {
    const app = (spec && spec.appearance && typeof spec.appearance === 'object') ? spec.appearance : {};
    const ag = makeBaseAgent(10000 + idx, 'inhabitant', arng);
    ag.id = `inhab:${spec.id}`;
    ag.inhabitantId = spec.id;
    ag.inhabitantName = spec.name;
    ag.inhabitantRole = spec.role || 'Kilchberg Resident';
    ag.inhabitantSpec = spec;
    ag.inhabitantSpecSig = inhabitantSpecSignature(spec);
    ag.homeLabel = (spec.home && spec.home.label) || poiLabel(spec.home && spec.home.poiId);
    if (app.coat) ag.coatCol = app.coat;
    if (app.pants) ag.pantsCol = app.pants;
    if (app.hair) ag.hairCol = app.hair;
    if (app.bag) ag.bagCol = app.bag;
    if (app.hat) ag.hatCol = app.hat;
    if (app.dog) {
      ag.hasDog = true;
      ag.dogCol = app.dog;
    }

    const minOfDay = getCurrentMinOfDay();
    const slot = resolveInhabitantSlot(spec, minOfDay);
    ag.activity = slot.activity || 'promenade_walk';
    ag.activityLabel = formatActivityLabel(ag.activity);

    // During night / evening home hours, keep default residents indoors so night < sunset < day
    if (!forceVisible && ag.activity === 'home' && (currentMode === 'night' || currentMode === 'sunset')) {
      ag.state = 'in_transit';
      ag.originName = ag.homeLabel;
      ag.destName = ag.homeLabel;
      ag.tripLabel = `${spec.name} · At Home`;
      return ag;
    }

    const homeFp = resolvePoiToFp(spec.home && spec.home.poiId, spec.home && spec.home.uv);
    let targetFp = resolvePoiToFp(slot.targetPoi, null);
    if (!targetFp || targetFp === homeFp) {
      const alt = fpNodeList.find((id) => id !== homeFp) || homeFp;
      targetFp = alt;
    }

    if (homeFp && targetFp && homeFp !== targetFp && assignFootpathTrip(ag, homeFp, targetFp, spec.name)) {
      ag.edgeDistM = arng.range(0, ag.edgeList[0].lengthM * 0.85);
      const p = sampleEdgeAt(ag.edgeList[0], ag.edgeDistM);
      if (p) {
        ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty;
      }
      ag.originName = ag.homeLabel;
      ag.tripLabel = `${spec.name} · ${ag.activityLabel}`;
    } else if (sidewalkRoads.length > 0) {
      const rIdx = idx % sidewalkRoads.length;
      const rd = sidewalkRoads[rIdx];
      ag.state = 'walk_sidewalk';
      ag.roadIdx = rIdx;
      ag.roadDir = 1;
      ag.roadDistM = arng.range(15, Math.max(25, (rd.length_m || 200) - 15));
      const p = sampleSidewalkAt(rd, ag.roadDistM, 1);
      if (p) {
        ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty;
      }
      ag.originName = ag.homeLabel;
      ag.destName = formatRoadName(rd);
      ag.tripLabel = `${spec.name} · ${ag.activityLabel}`;
    }
    return ag;
  }

  function sampleEdgeAt(edge, distM) {
    const frac = clamp(distM / Math.max(1, edge.lengthM), 0.002, 0.998);
    const rawFrac = edge.forward ? frac : (1.0 - frac);
    const pos = samplePathAt(edge.pts, rawFrac, masterW, masterH, 2);
    if (!pos) return null;
    return {
      u: pos.wx / masterW,
      v: pos.wy / masterH,
      d16: pos.d16 || 30000,
      tx: edge.forward ? pos.tx : -pos.tx,
      ty: edge.forward ? pos.ty : -pos.ty,
    };
  }

  function sampleSidewalkAt(rd, distM, dir) {
    const L = Math.max(20, rd.length_m || 400);
    const frac = clamp(distM / L, 0.004, 0.996);
    const pos = samplePathAt(rd.pts, frac, masterW, masterH, 3);
    if (!pos) return null;
    const isMain = rd.kind === 'seestrasse';
    const isLakeLane = isMain && rd.id === 'seestrasse_nb';
    let rx;
    let ry;
    if (isMain) {
      // True screen-space perpendicular matches the projected Seestrasse lane separation
      const tm = Math.hypot(pos.tx, pos.ty) || 1;
      rx = -pos.ty / tm;
      ry = pos.tx / tm;
      // Offset strictly outward from Seestrasse centerline: inland for SB, lakeward for NB
      if ((!isLakeLane && ry > 0) || (isLakeLane && ry < 0)) {
        rx = -rx;
        ry = -ry;
      }
    } else {
      const isoY = 0.55;
      const gx = pos.tx;
      const gy = pos.ty / isoY;
      const gm = Math.hypot(gx, gy) || 1;
      rx = -gy / gm;
      ry = (gx / gm) * isoY;
    }
    const latPx = (isMain ? 6.2 : 4.8) * resFactor;
    const wx = pos.wx + rx * latPx;
    const wy = pos.wy + ry * latPx;
    const baseD16 = pos.d16 || 30000;
    const swD16 = clamp(Math.round(baseD16 - (wy - pos.wy) * depthSlopeGround), 1, 65534);
    return {
      u: clamp(wx / masterW, 0.002, 0.998),
      v: clamp(wy / masterH, 0.002, 0.998),
      d16: swD16,
      tx: pos.tx * dir,
      ty: pos.ty * dir,
    };
  }

  function sampleFeederAt(fd, distM, outbound) {
    const frac = clamp(distM / Math.max(1, fd.lengthM), 0.01, 0.99);
    const rawFrac = (outbound ? fd.entryAtStart : !fd.entryAtStart) ? frac : (1.0 - frac);
    const pos = samplePathAt(fd.pts, rawFrac, masterW, masterH, 2);
    if (!pos) return null;
    const movingInc = outbound ? fd.entryAtStart : !fd.entryAtStart;
    const tx = movingInc ? pos.tx : -pos.tx;
    const ty = movingInc ? pos.ty : -pos.ty;
    // Offset walk_feeder pedestrians laterally to the roadside edge (±2.4 ref px)
    // instead of walking on the exact vehicle centerline!
    const isoY = 0.55;
    const gx = tx;
    const gy = ty / isoY;
    const gm = Math.hypot(gx, gy) || 1;
    const rx = -gy / gm;
    const ry = (gx / gm) * isoY;
    const latPx = 5.2 * resFactor;
    const wx = pos.wx + rx * latPx;
    const wy = pos.wy + ry * latPx;
    const baseD16 = pos.d16 || 30000;
    const swD16 = clamp(Math.round(baseD16 - (wy - pos.wy) * depthSlopeGround), 1, 65534);
    return {
      u: clamp(wx / masterW, 0.002, 0.998),
      v: clamp(wy / masterH, 0.002, 0.998),
      d16: swD16,
      tx,
      ty,
    };
  }

  function samplePlatformPos(isSE, platFrac, doorShift = 0) {
    const dU = platNe[0] - platSw[0];
    const dV = platNe[1] - platSw[1];
    // NW platform (k=-0.3) sits NW of Gleis 2; SE platform (k=+2.0) sits SE of Gleis 1.
    // Never place commuters in the trackbed between Gleis 2 and Gleis 1!
    const baseU = isSE ? (platSw[0] + 0.0021 - doorShift * 0.00025) : (platSw[0] - 0.0003 + doorShift * 0.00025);
    const baseV = isSE ? (platSw[1] + 0.0031 - doorShift * 0.00035) : (platSw[1] - 0.0003 + doorShift * 0.00035);
    return {
      u: baseU + platFrac * dU,
      v: baseV + platFrac * dV,
      zGnd: 424.6,
      tx: dU * masterW,
      ty: dV * masterH,
    };
  }

  function sampleFootbridgePos(frac) {
    const f = clamp(frac, 0, 1);
    return {
      u: bhFb[0][0] + (bhFb[1][0] - bhFb[0][0]) * f,
      v: bhFb[0][1] + (bhFb[1][1] - bhFb[0][1]) * f,
      zGnd: 428.0,
      tx: (bhFb[1][0] - bhFb[0][0]) * masterW,
      ty: (bhFb[1][1] - bhFb[0][1]) * masterH,
    };
  }

  function samplePierDeckPos(frac) {
    const f = clamp(frac, 0, 1);
    return {
      u: pierHeadPoi.u + (bpPax[0] - pierHeadPoi.u) * f,
      v: pierHeadPoi.v + (bpPax[1] - pierHeadPoi.v) * f,
      zGnd: 407.2,
      tx: (bpPax[0] - pierHeadPoi.u) * masterW,
      ty: (bpPax[1] - pierHeadPoi.v) * masterH,
    };
  }

  function sampleGangplankPos(frac) {
    const f = clamp(frac, 0, 1);
    return {
      u: gangplankLand[0] + (gangplankBoat[0] - gangplankLand[0]) * f,
      v: gangplankLand[1] + (gangplankBoat[1] - gangplankLand[1]) * f,
      zGnd: 407.2,
      tx: (gangplankBoat[0] - gangplankLand[0]) * masterW,
      ty: (gangplankBoat[1] - gangplankLand[1]) * masterH,
    };
  }

  function poiLabel(id) {
    const p = poiById.get(id);
    return (p && p.name) ? p.name : (id || 'Kilchberg');
  }

  function assignFootpathTrip(ag, fromPoi, toPoi, labelPrefix) {
    const route = findFootpathRoute(fromPoi, toPoi);
    if (route.length === 0) return false;
    ag.edgeList = route;
    ag.edgeIdx = 0;
    ag.edgeDistM = 0;
    ag.state = 'walk_edge';
    ag.onElevatedDeck = false;
    ag.zGnd = null;
    ag.originPoi = fromPoi;
    ag.destPoi = toPoi;
    ag.originName = poiLabel(fromPoi);
    ag.destName = poiLabel(toPoi);
    ag.tripLabel = `${labelPrefix} → ${ag.destName}`;
    const p = sampleEdgeAt(route[0], 0);
    if (p) {
      ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty;
    }
    return true;
  }

  function finishConnector(ag) {
    const nxt = ag.connNext;
    ag.connNext = null;
    if (!nxt) {
      ag.state = 'walk_edge';
      return;
    }
    if (nxt.type === 'queue_rail') {
      ag.state = 'queue_rail';
      ag.onElevatedDeck = false;
      const p = samplePlatformPos(ag.platIsSE, ag.platFrac, 0);
      ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.tx = p.tx; ag.ty = p.ty;
      if (nxt.tripLabel) ag.tripLabel = nxt.tripLabel;
    } else if (nxt.type === 'walk_footbridge') {
      ag.state = 'walk_footbridge';
      ag.fbFrac = nxt.fbFrac;
      ag.fbDir = nxt.fbDir;
      ag.onElevatedDeck = true;
      const p = sampleFootbridgePos(ag.fbFrac);
      ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.tx = p.tx * ag.fbDir; ag.ty = p.ty * ag.fbDir;
      if (nxt.tripLabel) ag.tripLabel = nxt.tripLabel;
    } else if (nxt.type === 'walk_edge') {
      assignFootpathTrip(ag, nxt.fromPoi, nxt.toPoi, nxt.labelPrefix);
    } else if (nxt.type === 'plaza_admire') {
      ag.state = 'plaza_admire';
      ag.stateTimer = nxt.stateTimer;
      ag.onElevatedDeck = false;
      ag.zGnd = 413.9;
      if (nxt.tripLabel) ag.tripLabel = nxt.tripLabel;
    } else if (nxt.type === 'queue_bus') {
      ag.state = 'queue_bus';
      ag.onElevatedDeck = false;
      ag.zGnd = null;
      ag.d16 = nxt.d16 || ag.d16;
      if (nxt.tripLabel) ag.tripLabel = nxt.tripLabel;
    } else if (nxt.type === 'walk_pier_deck') {
      ag.state = 'walk_pier_deck';
      ag.pierFrac = nxt.pierFrac;
      ag.pierDir = nxt.pierDir;
      ag.boardingPier = false;
      ag.onElevatedDeck = true;
      const p = samplePierDeckPos(ag.pierFrac);
      ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.tx = p.tx * ag.pierDir; ag.ty = p.ty * ag.pierDir;
      if (nxt.tripLabel) ag.tripLabel = nxt.tripLabel;
    }
  }

  const u16PerM = 65535.0 / Math.max(1.0, depthMax - depthMin);
  const shiftY = (animData && Number.isFinite(animData.shift_y))
    ? animData.shift_y
    : (2927.412592 * resFactor);
  const depthC0 = (0 - depthMin) * u16PerM + depthSlopeGround * shiftY;
  const depthSlopeZ = 2.0 * 1.16 * u16PerM;
  function evalEstD16(u, v, zGnd) {
    const wyM = v * masterH;
    return clamp(Math.round(depthC0 - depthSlopeGround * wyM - depthSlopeZ * ((zGnd != null ? zGnd : 413.9) - 348.0) - 10), 1, 65534);
  }

  function startConnectorWalk(ag, targetU, targetV, targetD16, targetZGnd, onElevated, nextAction, tripLabel) {
    const distPx = Math.hypot((targetU - ag.u) * masterW, (targetV - ag.v) * masterH);
    const resolvedEndD16 = targetD16 != null ? targetD16 : evalEstD16(targetU, targetV, targetZGnd);
    ag.connNext = nextAction;
    if (distPx < 3.0 * resFactor) {
      ag.u = targetU;
      ag.v = targetV;
      ag.d16 = resolvedEndD16;
      ag.zGnd = targetZGnd;
      ag.onElevatedDeck = !!onElevated;
      finishConnector(ag);
      return;
    }
    const startD16 = ag.zGnd != null ? evalEstD16(ag.u, ag.v, ag.zGnd) : (ag.d16 || evalEstD16(ag.u, ag.v, null));
    ag.state = 'walk_connector';
    ag.connStartU = ag.u;
    ag.connStartV = ag.v;
    ag.connEndU = targetU;
    ag.connEndV = targetV;
    ag.connStartD16 = startD16;
    ag.connEndD16 = resolvedEndD16;
    ag.connStartZGnd = ag.zGnd;
    ag.connEndZGnd = targetZGnd;
    ag.connProgress = 0;
    ag.connLenM = Math.max(0.6, distPx * (mppMaster * 1.12));
    ag.onElevatedDeck = !!onElevated;
    ag.tx = (targetU - ag.u) * masterW;
    ag.ty = (targetV - ag.v) * masterH;
    if (tripLabel) ag.tripLabel = tripLabel;
  }

  function startFootpathTripSmooth(ag, fromPoi, toPoi, labelPrefix) {
    const route = findFootpathRoute(fromPoi, toPoi);
    if (route.length === 0) return false;
    const p0 = sampleEdgeAt(route[0], 0);
    if (!p0) return false;
    const distPx = Math.hypot((p0.u - ag.u) * masterW, (p0.v - ag.v) * masterH);
    if (distPx < 8.0 * resFactor) {
      return assignFootpathTrip(ag, fromPoi, toPoi, labelPrefix);
    }
    // Snap directly to footpath start if separated across a station building (> 22 ref px)
    // so commuters never walk through building roofs on a straight-line connector.
    if (distPx > 22.0 * resFactor && fromPoi === 'poi_bahnhof') {
      ag.u = p0.u;
      ag.v = p0.v;
      ag.d16 = p0.d16;
      ag.zGnd = null;
      ag.onElevatedDeck = false;
      return assignFootpathTrip(ag, fromPoi, toPoi, labelPrefix);
    }
    startConnectorWalk(
      ag,
      p0.u,
      p0.v,
      p0.d16,
      null,
      false,
      { type: 'walk_edge', fromPoi, toPoi, labelPrefix },
      `${labelPrefix} → ${poiLabel(toPoi)}`,
    );
    return true;
  }

  function makeBaseAgent(idx, role, arng) {
    const isJogger = role === 'jogger';
    const isSchool = role === 'schoolkid';
    const isStroller = role === 'stroller_parent';
    const isDog = role === 'dog_walker';
    const isCouple = role === 'couple';
    const speedMps = isJogger
      ? arng.range(2.55, 2.95)
      : (isStroller ? arng.range(0.95, 1.15)
        : (isDog ? arng.range(1.05, 1.25)
          : (role === 'rail_commuter' || role === 'bus_rider' ? arng.range(1.42, 1.65) : arng.range(1.20, 1.45))));

    return {
      id: `ped:${idx}`,
      role,
      state: 'walk_edge',
      u: 0.5,
      v: 0.5,
      d16: 30000,
      tx: 1,
      ty: 0,
      zGnd: null,
      onElevatedDeck: false,
      edgeList: [],
      edgeIdx: 0,
      edgeDistM: 0,
      roadIdx: 0,
      roadDistM: 0,
      roadDir: 1,
      feederId: null,
      feederDistM: 0,
      feederOutbound: true,
      speedMps,
      stateTimer: 0,
      pauseCooldown: arng.range(2.0, 10.0),
      resumeState: 'walk_edge',
      targetTrainId: null,
      platIsSE: false,
      platFrac: 0.5,
      fbFrac: 0,
      fbDir: 1,
      pierFrac: 0,
      pierDir: 1,
      boardingPier: false,
      gpFrac: 0,
      gpDir: 1,
      connStartU: 0.5,
      connStartV: 0.5,
      connEndU: 0.5,
      connEndV: 0.5,
      connStartD16: 30000,
      connEndD16: 30000,
      connStartZGnd: null,
      connEndZGnd: null,
      connProgress: 0,
      connLenM: 1,
      connNext: null,
      targetStopPoiId: null,
      stopSlot: 0,
      targetCwId: null,
      cwDir: 1,
      cwProgress: 0,
      coatCol: isJogger ? arng.pick(JOGGER_TOPS) : arng.pick(COAT_PALETTE),
      pantsCol: arng.pick(PANTS_COLORS),
      hairCol: arng.pick(HAIR_PALETTE),
      bagCol: isSchool
        ? arng.pick(SCHOOL_BAGS)
        : (role === 'rail_commuter' && arng.chance(0.45) ? '#334155' : (role === 'seebad_bather' && arng.chance(0.6) ? '#38bdf8' : null)),
      hasDog: isDog,
      dogCol: isDog ? arng.pick(DOG_COLORS) : null,
      hasStroller: isStroller,
      partnerCoat: isCouple ? arng.pick(COAT_PALETTE) : null,
      partnerHair: isCouple ? arng.pick(HAIR_PALETTE) : null,
      stridePhase: arng.range(0, Math.PI * 2),
      originPoi: null,
      destPoi: null,
      originName: 'Kilchberg',
      destName: 'Kilchberg',
      tripLabel: 'Villager · Kilchberg',
      transitStartT: -100,
      seedOffset: idx * 1.37,
      rank: -1,
      presence: 1,
    };
  }

  function sampleCrosswalkUVAt(cw, p, cwDir) {
    const isSeestrasse = typeof cw.road_id === 'string' && cw.road_id.startsWith('seestrasse');
    const baseWx = cw.u * masterW;
    const baseWy = cw.v * masterH;
    let wx;
    let wy;
    let tx;
    let ty;
    if (isSeestrasse) {
      const nMag = Math.hypot(cw.nx, cw.ny) || 1;
      const ux = cw.nx / nMag;
      const uy = cw.ny / nMag;
      const spanPx = (p - 0.5) * 18.0 * resFactor * cwDir;
      wx = baseWx + ux * spanPx;
      wy = baseWy + uy * spanPx;
      tx = ux * cwDir;
      ty = uy * cwDir;
    } else {
      const spanPx = (p - 0.5) * 11.5 * resFactor * cwDir;
      wx = baseWx + cw.nx * spanPx;
      wy = baseWy + cw.ny * spanPx * 0.55;
      tx = cw.nx * cwDir;
      ty = cw.ny * 0.55 * cwDir;
    }
    return {
      u: clamp(wx / masterW, 0.002, 0.998),
      v: clamp(wy / masterH, 0.002, 0.998),
      d16: clamp(Math.round((cw.d16 || 30000) - (wy - baseWy) * depthSlopeGround), 1, 65534),
      tx,
      ty,
    };
  }

  function updateCrosswalkPosition(ag, cw) {
    // Keep waiting/strolling crosswalk pedestrians clearly back on the sidewalk curb (-0.18), off the asphalt lane
    const p = ag.state === 'crossing_cw' ? ag.cwProgress : -0.18;
    const sp = sampleCrosswalkUVAt(cw, p, ag.cwDir);
    ag.u = sp.u;
    ag.v = sp.v;
    ag.d16 = sp.d16;
    ag.tx = sp.tx;
    ag.ty = sp.ty;
  }

  function resetState(mode, tStart) {
    currentMode = normModeName(mode);
    simTime = tStart;
    subStepRem = 0;
    lastTargetT = tStart;
    rng = createRng(`kilchberg-ped-v8:${currentMode}:${Math.round(tStart * 100)}`);
    agents = [];
    occupiedCrosswalks = new Set();
    prevTrainDwelling.clear();
    prevStopDwelling.clear();
    prevShipDocked = false;

    const counts = ROLE_COUNTS[currentMode] || ROLE_COUNTS.day;
    const initTransit = INITIAL_IN_TRANSIT[currentMode] || INITIAL_IN_TRANSIT.day;
    let nextId = 0;

    // 1. Bahnhof Kilchberg Commuters
    const visibleRailCount = Math.max(1, counts.rail_commuter - initTransit.rail);
    for (let i = 0; i < counts.rail_commuter; i++) {
      const arng = rng.fork(`rail:${i}`);
      const ag = makeBaseAgent(nextId++, 'rail_commuter', arng);
      const isSE = !arng.chance(zurichBoundShare());
      ag.platIsSE = isSE;
      ag.targetTrainId = isSE ? 'sbb_s8_south' : 'sbb_ic_north';
      ag.platFrac = 0.14 + ((i % visibleRailCount) / Math.max(1, visibleRailCount)) * 0.72;
      if (i >= visibleRailCount) {
        ag.state = 'in_transit';
        ag.stateTimer = 0;
        ag.originName = isSE ? 'Zürich HB' : 'Thalwil';
        ag.destName = 'Bahnhof Kilchberg';
        ag.tripLabel = isSE ? 'Aboard SBB S8 → Bahnhof Kilchberg' : 'Aboard SBB S24 → Bahnhof Kilchberg';
      } else if (i < Math.ceil(visibleRailCount * 0.5)) {
        ag.state = 'queue_rail';
        const p = samplePlatformPos(isSE, ag.platFrac, 0);
        ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.tx = p.tx; ag.ty = p.ty;
        ag.originName = 'Kilchberg Dorf';
        ag.destName = isSE ? 'Pfäffikon SZ (S8)' : 'Zürich HB (S8/S24)';
        ag.tripLabel = isSE ? 'Commuter → Gleis 1 (S8 Pfäffikon SZ)' : 'Commuter → Gleis 2 (S8/S24 Zürich HB)';
      } else if (i % 4 === 0) {
        ag.state = 'walk_footbridge';
        ag.fbFrac = arng.range(0.1, 0.9);
        ag.fbDir = arng.chance(0.5) ? 1 : -1;
        ag.onElevatedDeck = true;
        const p = sampleFootbridgePos(ag.fbFrac);
        ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.tx = p.tx * ag.fbDir; ag.ty = p.ty * ag.fbDir;
        ag.originName = 'Bahnhofstrasse';
        ag.destName = 'Bahnhof Kilchberg Platform';
        ag.tripLabel = 'Commuter → Bahnhof Footbridge';
      } else {
        const startPoi = arng.pick(BAHNHOF_APPROACH_POIS) || 'poi_bus_bendlikon';
        if (assignFootpathTrip(ag, startPoi, 'poi_bahnhof', 'Commuter')) {
          ag.edgeDistM = arng.range(0, ag.edgeList[0].lengthM * 0.85);
          const p = sampleEdgeAt(ag.edgeList[0], ag.edgeDistM);
          if (p) { ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty; }
        }
      }
      agents.push(ag);
    }

    // 2. ZVV Bus Riders & Stop Queues (Lines 161 & 165)
    for (let i = 0; i < counts.bus_rider; i++) {
      const arng = rng.fork(`bus:${i}`);
      const ag = makeBaseAgent(nextId++, 'bus_rider', arng);
      const stopPoi = activeBusPoiIds.length > 0 ? activeBusPoiIds[i % activeBusPoiIds.length] : null;
      ag.targetStopPoiId = stopPoi;
      ag.stopSlot = Math.floor(i / Math.max(1, activeBusPoiIds.length));
      if (stopPoi && i < Math.min(activeBusPoiIds.length * 2, Math.ceil(counts.bus_rider * 0.55))) {
        const geo = poiCurbGeo.get(stopPoi);
        ag.state = 'queue_bus';
        const along = ((ag.stopSlot % 3) - 1) * 3.8 * resFactor;
        const lat = (geo.isMain ? 6.2 : 5.0) * resFactor;
        ag.u = clamp(geo.u + (geo.rx * lat + geo.tx * along) / masterW, 0.002, 0.998);
        ag.v = clamp(geo.v + (geo.ry * lat + geo.ty * along) / masterH, 0.002, 0.998);
        ag.d16 = geo.d16;
        ag.tx = geo.tx; ag.ty = geo.ty;
        ag.originName = geo.stopName;
        ag.destName = `${geo.routeLabel} Corridor`;
        ag.tripLabel = `Rider → ${geo.routeLabel} (${geo.stopName})`;
      } else if (fpBusPoiIds.length >= 2) {
        const dst = arng.pick(fpBusPoiIds);
        const src = arng.pick(fpNodeList.filter((id) => id !== dst)) || fpBusPoiIds[0];
        ag.targetStopPoiId = dst;
        if (assignFootpathTrip(ag, src, dst, 'Bus Rider')) {
          ag.edgeDistM = arng.range(0, ag.edgeList[0].lengthM * 0.9);
          const p = sampleEdgeAt(ag.edgeList[0], ag.edgeDistM);
          if (p) { ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty; }
        }
      }
      agents.push(ag);
    }

    // 3. Bendlikon ZSG Pier Passengers
    const visiblePierCount = Math.max(1, counts.pier_pax - initTransit.pier);
    for (let i = 0; i < counts.pier_pax; i++) {
      const arng = rng.fork(`pier:${i}`);
      const ag = makeBaseAgent(nextId++, 'pier_pax', arng);
      if (i >= visiblePierCount) {
        ag.state = 'in_transit';
        ag.stateTimer = 0;
        ag.originName = 'Zürich Bürkliplatz';
        ag.destName = 'Bendlikon ZSG Pier';
        ag.tripLabel = 'Aboard ZSG MS Helvetia → Bendlikon Pier';
      } else if (i < Math.ceil(visiblePierCount * 0.5)) {
        ag.state = 'queue_pier';
        ag.pierFrac = 0.84 + (i % 4) * 0.04;
        const p = samplePierDeckPos(ag.pierFrac);
        ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.onElevatedDeck = true;
        ag.originName = 'Badweg';
        ag.destName = 'ZSG MS Helvetia';
        ag.tripLabel = 'Passenger → ZSG MS Helvetia';
      } else if (i % 2 === 0 && feederById.has('feeder_badweg')) {
        const fd = feederById.get('feeder_badweg');
        ag.state = 'walk_feeder';
        ag.feederId = fd.id;
        ag.feederOutbound = true;
        ag.feederDistM = arng.range(5, fd.lengthM * 0.85);
        const p = sampleFeederAt(fd, ag.feederDistM, ag.feederOutbound);
        if (p) { ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty; }
        ag.originName = 'Seestrasse';
        ag.destName = 'Bendlikon ZSG Pier';
        ag.tripLabel = 'Passenger → Bendlikon ZSG Pier';
      } else {
        const src = arng.pick(PIER_APPROACH_POIS) || 'poi_bus_bendlikon';
        if (assignFootpathTrip(ag, src, 'poi_bendlikon_pier', 'Pier Passenger')) {
          ag.edgeDistM = arng.range(0, ag.edgeList[0].lengthM * 0.85);
          const p = sampleEdgeAt(ag.edgeList[0], ag.edgeDistM);
          if (p) { ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty; }
        }
      }
      agents.push(ag);
    }

    // 4. Lindt Home of Chocolate Visitors
    for (let i = 0; i < counts.lindt_visitor; i++) {
      const arng = rng.fork(`lindt:${i}`);
      const ag = makeBaseAgent(nextId++, 'lindt_visitor', arng);
      if (i < Math.ceil(counts.lindt_visitor * 0.42)) {
        ag.state = 'plaza_admire';
        ag.stateTimer = arng.range(1.5, 5.5);
        ag.u = lindtPlaza[0] + arng.range(-0.0017, 0.0017);
        ag.v = lindtPlaza[1] + arng.range(-0.0013, 0.0013);
        ag.zGnd = 413.9;
        ag.bagCol = arng.chance(0.55) ? (arng.chance(0.6) ? '#e5b93c' : '#d62c28') : null;
        ag.originName = 'Bus Lindt & Sprüngli';
        ag.destName = 'Lindt Home of Chocolate';
        ag.tripLabel = 'Visitor · Lindt Home of Chocolate Plaza';
      } else if (i % 2 === 0) {
        const src = arng.pick(LINDT_APPROACH_POIS) || 'poi_bus_lindt';
        ag.bagCol = null;
        if (assignFootpathTrip(ag, src, 'poi_lindt_plaza', 'Lindt Visitor')) {
          ag.edgeDistM = arng.range(0, ag.edgeList[0].lengthM * 0.85);
          const p = sampleEdgeAt(ag.edgeList[0], ag.edgeDistM);
          if (p) { ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty; }
        }
      } else {
        const dst = arng.pick(LINDT_APPROACH_POIS) || 'poi_bus_lindt';
        ag.bagCol = arng.chance(0.6) ? '#e5b93c' : '#d62c28';
        if (assignFootpathTrip(ag, 'poi_lindt_plaza', dst, 'Lindt Visitor')) {
          ag.edgeDistM = arng.range(0, ag.edgeList[0].lengthM * 0.85);
          const p = sampleEdgeAt(ag.edgeList[0], ag.edgeDistM);
          if (p) { ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty; }
        }
      }
      agents.push(ag);
    }

    // 5. Swiss Zebra Crosswalk Commuters (staggered across all 8 crosswalks)
    for (let i = 0; i < counts.crosswalk_commuter; i++) {
      const arng = rng.fork(`cw:${i}`);
      const ag = makeBaseAgent(nextId++, 'crosswalk_commuter', arng);
      if (crosswalks.length > 0) {
        const cw = crosswalks[i % crosswalks.length];
        ag.targetCwId = cw.id;
        ag.cwDir = (i % 2 === 0) ? 1 : -1;
        const phaseSlot = i % 4;
        if (phaseSlot === 0 || phaseSlot === 1) {
          ag.state = 'curb_wait';
          ag.stateTimer = arng.range(0.35, 1.1);
          ag.cwProgress = 0;
        } else {
          ag.state = 'cw_stroll';
          ag.stateTimer = arng.range(1.2, 5.5);
          ag.cwProgress = 0;
        }
        ag.originName = cw.name || 'Kilchberg';
        ag.destName = cw.name || 'Crosswalk';
        ag.tripLabel = `Crossing Zebra · ${cw.name || cw.id}`;
        updateCrosswalkPosition(ag, cw);
      }
      agents.push(ag);
    }

    // 6. Dog Walkers, Parents with Strollers, Walking Couples, Joggers, Schoolkids, Seebad Bathers
    const spawnFootpathArchetype = (role, count, pool, labelPrefix) => {
      for (let i = 0; i < count; i++) {
        const arng = rng.fork(`${role}:${i}`);
        const ag = makeBaseAgent(nextId++, role, arng);
        const srcPool = pool.length >= 2 ? pool : fpNodeList;
        const src = srcPool[i % srcPool.length];
        const dstCandidates = srcPool.filter((id) => id !== src);
        const dst = arng.pick(dstCandidates) || fpNodeList[(i + 1) % fpNodeList.length];
        if (assignFootpathTrip(ag, src, dst, labelPrefix)) {
          ag.edgeDistM = arng.range(0, ag.edgeList[0].lengthM * 0.92);
          const p = sampleEdgeAt(ag.edgeList[0], ag.edgeDistM);
          if (p) { ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty; }
        }
        agents.push(ag);
      }
    };

    spawnFootpathArchetype('dog_walker', counts.dog_walker, DOG_POIS, 'Dog Walker');
    spawnFootpathArchetype('stroller_parent', counts.stroller_parent, PROMENADE_POIS, 'Family Stroll');
    spawnFootpathArchetype('couple', counts.couple, PROMENADE_POIS, 'Evening Walk');
    spawnFootpathArchetype('jogger', counts.jogger, PROMENADE_POIS, 'Lakefront Jogger');
    spawnFootpathArchetype('schoolkid', counts.schoolkid, SCHOOL_POIS, 'Schoolkid');
    spawnFootpathArchetype('seebad_bather', counts.seebad_bather, ['poi_seebad', 'poi_bus_schooren', 'poi_bus_lindt', 'poi_lindt_plaza'].filter((id) => fpNodes.has(id)), 'Seebad Bather');

    // 7. Village / Residential Feeder / Sidewalk Walkers
    for (let i = 0; i < counts.village_walker; i++) {
      const arng = rng.fork(`vill:${i}`);
      const ag = makeBaseAgent(nextId++, 'village_walker', arng);
      if (feeders.length > 0 && i % 3 === 0) {
        const fd = feeders[i % feeders.length];
        ag.state = 'walk_feeder';
        ag.feederId = fd.id;
        ag.feederOutbound = arng.chance(0.5);
        ag.feederDistM = arng.range(5, fd.lengthM * 0.9);
        ag.originName = fd.name;
        ag.destName = 'Kilchberg Dorf';
        ag.tripLabel = `Villager · ${fd.name}`;
        const p = sampleFeederAt(fd, ag.feederDistM, ag.feederOutbound);
        if (p) { ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty; }
      } else if (sidewalkRoads.length > 0 && i % 3 === 1) {
        const rIdx = i % sidewalkRoads.length;
        const rd = sidewalkRoads[rIdx];
        ag.state = 'walk_sidewalk';
        ag.roadIdx = rIdx;
        ag.roadDir = arng.chance(0.5) ? 1 : -1;
        ag.roadDistM = arng.range(10, Math.max(20, (rd.length_m || 400) - 10));
        ag.originName = formatRoadName(rd);
        ag.destName = 'Kilchberg Village';
        ag.tripLabel = `Stroll · ${formatRoadName(rd)}`;
        const p = sampleSidewalkAt(rd, ag.roadDistM, ag.roadDir);
        if (p) { ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty; }
      } else if (fpNodeList.length >= 2) {
        const src = fpNodeList[i % fpNodeList.length];
        const dst = arng.pick(fpNodeList.filter((id) => id !== src)) || fpNodeList[0];
        if (assignFootpathTrip(ag, src, dst, 'Villager')) {
          ag.edgeDistM = arng.range(0, ag.edgeList[0].lengthM * 0.9);
          const p = sampleEdgeAt(ag.edgeList[0], ag.edgeDistM);
          if (p) { ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty; }
        }
      }
      agents.push(ag);
    }

    // 8. Spec-Driven Named Kilchberg Inhabitants
    if (Array.isArray(inhabitantSpecs) && inhabitantSpecs.length > 0) {
      for (let i = 0; i < inhabitantSpecs.length; i++) {
        const spec = inhabitantSpecs[i];
        const arng = rng.fork(`inhab:${spec.id}`);
        agents.push(createInhabitantAgent(spec, i, arng, false));
      }
    }

    initialized = true;
  }

  function finalizeResetPresence() {
    refreshRoleDemand(true);
    assignPresenceRanks();
    // Snowy free time: schoolkids already out are carrying their sleds to/from the Kirchhügel
    const h0 = getCurrentMinOfDay() / 60;
    const dow0 = clockSnapshot && Number.isFinite(clockSnapshot.dayOfWeek) ? clockSnapshot.dayOfWeek : 3;
    const snowNow = !!(weatherSnapshot && weatherSnapshot.condition === 'snow');
    const schoolLeg0 = dow0 >= 1 && dow0 <= 5 && roleDemand.schoolkid >= 1;
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (ag.role === 'schoolkid') ag.sled = snowNow && !schoolLeg0 && h0 >= 9 && h0 < 17;
    }
    railSpawnCount.clear();
    busStopSpawnCount.clear();
  }

  function buildTransitContext(tSec, transitSnapshot) {
    if (transitSnapshot && transitSnapshot.trains && transitSnapshot.ships && transitSnapshot.dwellingStops) {
      return transitSnapshot;
    }
    const trList = trains.map((tr) => ({
      id: tr.id,
      kind: tr.kind,
      state: evalTrainState(tr, tSec),
    }));
    const shList = ships.map((sh) => ({
      id: sh.id,
      kind: sh.kind,
      state: evalShipState(sh, tSec, currentMode),
    }));
    const dwellStops = new Set();
    for (const rd of roads) {
      const busCount = getActiveBusCountForMode(rd, currentMode);
      if (busCount <= 0 || !Array.isArray(rd.stops) || rd.stops.length === 0) continue;
      for (let bIdx = 0; bIdx < busCount; bIdx++) {
        const st = evalBusScheduleState(rd, bIdx, tSec, busCount);
        if (st.isDwelling && st.stopIdx >= 0) {
          dwellStops.add(`${rd.id}:${st.stopIdx}`);
        }
      }
    }
    return { tSec, mode: currentMode, trains: trList, ships: shList, dwellingStops: dwellStops };
  }

  function maybeTriggerSocialPause(ag) {
    if (ag.pauseCooldown > 0) return false;
    if (ag.role === 'jogger' || ag.role === 'rail_commuter' || ag.role === 'crosswalk_commuter') return false;
    for (let i = 0; i < socialAnchors.length; i++) {
      const sa = socialAnchors[i];
      const dPx = Math.hypot((ag.u - sa.u) * masterW, (ag.v - sa.v) * masterH);
      if (dPx < 14.0 * resFactor && rng.chance(0.28)) {
        ag.resumeState = ag.state;
        ag.state = 'social_pause';
        ag.stateTimer = rng.range(3.0, 5.0);
        ag.pauseCooldown = rng.range(24.0, 42.0);
        ag.tripLabel = `Pause · ${sa.label}`;
        return true;
      }
    }
    return false;
  }

  function step(dt, transitSnapshot) {
    simTime += dt;
    if (transitSnapshot && Array.isArray(transitSnapshot.vehiclePositions)) {
      lastVehiclePositions = transitSnapshot.vehiclePositions;
    }
    const tCtx = buildTransitContext(simTime, transitSnapshot);
    occupiedCrosswalks = new Set();

    const trainStateById = new Map();
    if (railPlatformStates && railPlatformStates.se && railPlatformStates.nw) {
      // Live timetable: Gleis 1 (SE, southbound) / Gleis 2 (NW, Zürich-bound, Linksverkehr)
      trainStateById.set('sbb_s8_south', railPlatformStates.se);
      trainStateById.set('sbb_ic_north', railPlatformStates.nw);
    } else {
      for (const tr of tCtx.trains) trainStateById.set(tr.id, tr.state);
    }
    refreshRoleDemand(false);
    spawnPlatformCrowd(trainStateById);

    let steamerState = null;
    for (const sh of tCtx.ships) {
      if (sh.kind === 'zsg_steamer' || sh.id === 'zsg_ms_helvetia') {
        steamerState = sh.state;
        break;
      }
    }

    const dwellingBusPois = new Set();
    for (const key of tCtx.dwellingStops) {
      const poiId = stopKeyToPoi.get(key);
      if (poiId) dwellingBusPois.add(poiId);
    }
    spawnBusStopCrowd(tCtx, dwellingBusPois);

    // Trigger alighting wave when an SBB train opens doors at Bahnhof Kilchberg
    for (const [trId, trSt] of trainStateById.entries()) {
      const wasDwell = prevTrainDwelling.get(trId) || false;
      const nowAlight = trSt.isDwelling && trSt.dwellProgress >= 0.10;
      if (nowAlight && !wasDwell) {
        prevTrainDwelling.set(trId, true);
        let spawned = 0;
        const fromZurich = trId === 'sbb_s8_south';
        const share = zurichBoundShare();
        const peakMul = fromZurich ? (share < 0.5 ? 1.6 : (share > 0.5 ? 0.6 : 1)) : (share > 0.5 ? 0.6 : 1);
        const maxAlight = Math.max(1, Math.round((currentMode === 'night' ? 2 : 4) * peakMul * Math.max(0.25, roleDemand.rail_commuter)));
        for (const ag of agents) {
          if (spawned >= maxAlight) break;
          if (ag.role === 'rail_commuter' && ag.state === 'in_transit' && isAgentWanted(ag)) {
            ag.state = 'alighting';
            ag.stateTimer = 0.95;
            ag.targetTrainId = trId;
            ag.platIsSE = trId === 'sbb_s8_south';
            ag.platFrac = 0.22 + (spawned * 0.17);
            const p = samplePlatformPos(ag.platIsSE, ag.platFrac, 0.8);
            ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.onElevatedDeck = false;
            ag.tripLabel = ag.platIsSE ? 'Alighting S8 → Bendlikon' : 'Alighting S24 → Dorfstrasse';
            spawned++;
          }
        }
      } else if (!trSt.isDwelling) {
        prevTrainDwelling.set(trId, false);
      }
    }

    // Trigger alighting wave when ZSG MS Helvetia docks at Bendlikon Pier
    const steamerDocked = !!(steamerState && steamerState.isDocked);
    if (steamerDocked && !prevShipDocked && steamerState.dwellProgress >= 0.12) {
      prevShipDocked = true;
      let spawned = 0;
      const maxPax = currentMode === 'night' ? 1 : 3;
      for (const ag of agents) {
        if (spawned >= maxPax) break;
        if (ag.role === 'pier_pax' && ag.state === 'in_transit') {
          ag.state = 'walk_gangplank';
          ag.gpFrac = 0.98 - spawned * 0.14;
          ag.gpDir = -1;
          ag.onElevatedDeck = true;
          const p = sampleGangplankPos(ag.gpFrac);
          ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.tx = -p.tx; ag.ty = -p.ty;
          ag.tripLabel = 'ZSG Steamer → Seestrasse Promenade';
          spawned++;
        }
      }
    } else if (!steamerDocked) {
      prevShipDocked = false;
    }

    // Trigger alighting wave (1–3 passengers) when a ZVV bus dwells at a stop
    for (const poiId of dwellingBusPois) {
      if (!prevStopDwelling.get(poiId)) {
        prevStopDwelling.set(poiId, true);
        const geo = poiCurbGeo.get(poiId);
        if (geo) {
          const hNow = getCurrentMinOfDay() / 60;
          const isMajor = poiId === 'poi_bus_lindt' || poiId === 'poi_bus_bendlikon'
            || poiId === 'poi_bus_gemeindehaus' || poiId === 'poi_bus_schwelle';
          const isBusy = (poiId === 'poi_bus_lindt' && hNow >= 9.8 && hNow < 18.2)
            || (hNow >= 6.8 && hNow < 8.8) || (hNow >= 16.5 && hNow < 19.0);
          const maxAlight = Math.max(1, Math.min(3, Math.round((isMajor ? (isBusy ? 3 : 2) : 1.5) * Math.max(0.4, roleDemand.bus_rider))));
          let alighted = 0;
          for (const ag of agents) {
            if (alighted >= maxAlight) break;
            if (
              ag.role === 'bus_rider'
              && ag.state === 'in_transit'
              && isAgentWanted(ag)
              && (simTime - (ag.transitStartT ?? -100)) >= 5.0
            ) {
              ag.state = 'alighting';
              ag.stateTimer = 0.85 + alighted * 0.22;
              ag.targetStopPoiId = poiId;
              const lat = (geo.isMain ? 5.2 : 4.2) * resFactor;
              const along = (alighted - 0.8) * 2.8 * resFactor;
              ag.u = clamp(geo.u + (geo.rx * lat + geo.tx * along) / masterW, 0.002, 0.998);
              ag.v = clamp(geo.v + (geo.ry * lat + geo.ty * along) / masterH, 0.002, 0.998);
              ag.prevU = ag.u;
              ag.prevV = ag.v;
              ag.prevState = 'alighting';
              ag.d16 = geo.d16;
              ag.tx = geo.tx; ag.ty = geo.ty;
              ag.tripLabel = `${geo.routeLabel} Alighting · ${geo.stopName}`;
              alighted++;
            }
          }
        }
      }
    }
    for (const [poiId] of prevStopDwelling.entries()) {
      if (!dwellingBusPois.has(poiId)) prevStopDwelling.set(poiId, false);
    }

    // Advance every pedestrian agent
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      ag.prevU = ag.u;
      ag.prevV = ag.v;
      ag.prevTx = ag.tx;
      ag.prevTy = ag.ty;
      ag.prevStride = ag.stridePhase;
      ag.prevState = ag.state;
      if (ag.pauseCooldown > 0) ag.pauseCooldown = Math.max(0, ag.pauseCooldown - dt);

      if (ag.state === 'in_transit') {
        // Rail commuters and pier passengers remain genuinely aboard trains / MS Helvetia
        // until the next Bahnhof Kilchberg dwell or Bendlikon Pier dock triggers alighting.
        if (ag.role === 'bus_rider') {
          ag.stateTimer -= dt;
          if (ag.stateTimer <= 0) {
            const dst = rng.pick(fpBusPoiIds) || activeBusPoiIds[0];
            const src = rng.pick(fpNodeList.filter((id) => id !== dst)) || fpNodeList[0];
            ag.targetStopPoiId = dst;
            if (!assignFootpathTrip(ag, src, dst, 'Bus Rider')) {
              ag.state = 'queue_bus';
            }
          }
        }
        continue;
      }

      if (ag.state === 'walk_connector') {
        const nextProg = ag.connProgress + (ag.speedMps / Math.max(0.5, ag.connLenM)) * dt;
        const fNext = clamp(nextProg, 0, 1);
        const nextU = ag.connStartU + (ag.connEndU - ag.connStartU) * fNext;
        const nextV = ag.connStartV + (ag.connEndV - ag.connStartV) * fNext;
        const curHit = findOverlappingVehicle(ag.u, ag.v, 0.3, 1.35);
        if (!curHit && isVehicleOccupyingSpot(nextU, nextV)) {
          continue;
        }
        ag.connProgress = nextProg;
        ag.stridePhase += dt * (ag.speedMps * 5.2);
        ag.u = nextU;
        ag.v = nextV;
        ag.d16 = ag.connStartD16 + (ag.connEndD16 - ag.connStartD16) * fNext;
        if (ag.connStartZGnd != null && ag.connEndZGnd != null) {
          ag.zGnd = ag.connStartZGnd + (ag.connEndZGnd - ag.connStartZGnd) * fNext;
        } else {
          ag.zGnd = null;
        }
        if (ag.connProgress >= 1.0) {
          finishConnector(ag);
        }
        continue;
      }

      if (ag.state === 'social_pause') {
        ag.stateTimer -= dt;
        ag.stridePhase += dt * 1.1;
        if (ag.stateTimer <= 0) {
          ag.state = ag.resumeState || 'walk_edge';
        }
        continue;
      }

      if (ag.state === 'plaza_admire') {
        ag.stateTimer -= dt;
        ag.stridePhase += dt * 1.4;
        if (ag.stateTimer <= 0) {
          ag.bagCol = rng.chance(0.6) ? '#e5b93c' : '#d62c28';
          const dst = rng.pick(LINDT_APPROACH_POIS) || 'poi_bus_lindt';
          startFootpathTripSmooth(ag, 'poi_lindt_plaza', dst, 'Lindt Visitor');
        }
        continue;
      }

      if (ag.state === 'queue_rail') {
        const trSt = trainStateById.get(ag.targetTrainId);
        const approaching = trSt && trSt.secUntilArrival <= 16;
        ag.stridePhase += dt * (approaching ? 3.2 : 1.1);
        const p = samplePlatformPos(ag.platIsSE, ag.platFrac + Math.sin(simTime * 0.3 + ag.seedOffset) * 0.015, approaching ? 0.35 : 0);
        ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.onElevatedDeck = false;
        if (trSt && trSt.isDwelling && trSt.dwellProgress < 0.70) {
          ag.state = 'boarding';
          ag.stateTimer = 1.4;
          ag.tripLabel = ag.platIsSE ? 'Boarding SBB S8 → Pfäffikon SZ' : 'Boarding SBB S8/S24 → Zürich HB';
        }
        continue;
      }

      if (ag.state === 'boarding') {
        ag.stateTimer -= dt;
        ag.stridePhase += dt * 7.8;
        if (ag.role === 'rail_commuter') {
          const p = samplePlatformPos(ag.platIsSE, ag.platFrac, 1.0);
          ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd;
        } else if (ag.role === 'bus_rider' && ag.targetStopPoiId) {
          const geo = poiCurbGeo.get(ag.targetStopPoiId);
          if (geo) {
            const lat = (geo.isMain ? 4.8 : 3.8) * resFactor;
            ag.u = clamp(geo.u + (geo.rx * lat) / masterW, 0.002, 0.998);
            ag.v = clamp(geo.v + (geo.ry * lat) / masterH, 0.002, 0.998);
          }
        }
        if (ag.stateTimer <= 0) {
          ag.state = 'in_transit';
          ag.transitStartT = simTime;
          ag.stateTimer = ag.role === 'bus_rider' ? rng.range(12.0, 20.0) : 0;
        }
        continue;
      }

      if (ag.state === 'alighting') {
        ag.stateTimer -= dt;
        ag.stridePhase += dt * 7.2;
        if (ag.stateTimer <= 0) {
          if (ag.role === 'rail_commuter') {
            if (!ag.platIsSE) {
              const fbStart = sampleFootbridgePos(0.0);
              startConnectorWalk(
                ag,
                fbStart.u,
                fbStart.v,
                null,
                fbStart.zGnd,
                false,
                { type: 'walk_footbridge', fbFrac: 0.0, fbDir: 1, tripLabel: 'Alighting S24 → Bahnhof Footbridge' },
                'Alighting S24 → Bahnhof Footbridge',
              );
            } else {
              const dst = rng.pick(BAHNHOF_APPROACH_POIS) || 'poi_bus_bendlikon';
              startFootpathTripSmooth(ag, 'poi_bahnhof', dst, 'Alighting S8');
            }
          } else if (ag.role === 'bus_rider') {
            if (ag.targetStopPoiId && fpNodes.has(ag.targetStopPoiId)) {
              const src = ag.targetStopPoiId;
              const dstCandidates = ['poi_lindt_plaza', 'poi_seebad', 'poi_gemeindehaus', 'poi_sanatorium', 'poi_schulhaus_dorf', 'poi_kirche']
                .filter((id) => fpNodes.has(id) && id !== src);
              const dst = rng.pick(dstCandidates) || fpNodeList[0];
              startFootpathTripSmooth(ag, src, dst, 'Bus Rider');
            } else {
              const geo = ag.targetStopPoiId ? poiCurbGeo.get(ag.targetStopPoiId) : null;
              const rIdx = geo ? geo.roadIdx : 0;
              const rd = sidewalkRoads[rIdx];
              if (rd) {
                ag.state = 'walk_sidewalk';
                ag.roadIdx = rIdx;
                ag.roadDistM = geo ? geo.roadDistM : Math.min(20, (rd.length_m || 200) * 0.5);
                ag.roadDir = rng.chance(0.5) ? 1 : -1;
                ag.onElevatedDeck = false;
                ag.zGnd = null;
                ag.originName = geo ? geo.stopName : formatRoadName(rd);
                ag.destName = 'Kilchberg Village';
                ag.tripLabel = `Bus Rider → ${formatRoadName(rd)}`;
                const p = sampleSidewalkAt(rd, ag.roadDistM, ag.roadDir);
                if (p) { ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty; }
              }
            }
          }
        }
        continue;
      }

      if (ag.state === 'walk_footbridge') {
        ag.fbFrac += ag.fbDir * (ag.speedMps / 42.0) * dt;
        ag.stridePhase += dt * 7.5;
        ag.onElevatedDeck = true;
        const p = sampleFootbridgePos(ag.fbFrac);
        ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.tx = p.tx * ag.fbDir; ag.ty = p.ty * ag.fbDir;
        if (ag.fbFrac >= 1.0) {
          ag.onElevatedDeck = false;
          const dst = rng.pick(BAHNHOF_APPROACH_POIS) || 'poi_bus_bendlikon';
          startFootpathTripSmooth(ag, 'poi_bahnhof', dst, 'Commuter');
        } else if (ag.fbFrac <= 0.0) {
          ag.onElevatedDeck = false;
          ag.platIsSE = false;
          ag.targetTrainId = 'sbb_ic_north';
          const platTarget = samplePlatformPos(false, ag.platFrac, 0);
          startConnectorWalk(
            ag,
            platTarget.u,
            platTarget.v,
            null,
            platTarget.zGnd,
            false,
            { type: 'queue_rail', tripLabel: 'Commuter → Bahnhof Kilchberg (S24)' },
            'Commuter → Bahnhof Kilchberg (S24)',
          );
        }
        continue;
      }

      if (ag.state === 'queue_bus') {
        ag.stridePhase += dt * 1.2;
        if (ag.targetStopPoiId && dwellingBusPois.has(ag.targetStopPoiId)) {
          const geo = poiCurbGeo.get(ag.targetStopPoiId);
          ag.state = 'boarding';
          ag.stateTimer = 1.6;
          ag.tripLabel = geo ? `Boarding ${geo.routeLabel} · ${geo.stopName}` : 'Boarding ZVV Bus';
        }
        continue;
      }

      if (ag.state === 'queue_pier') {
        ag.stridePhase += dt * (steamerDocked ? 4.0 : 1.2);
        const p = samplePierDeckPos(ag.pierFrac);
        ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.onElevatedDeck = true;
        if (steamerDocked && steamerState.dwellProgress >= 0.08 && steamerState.dwellProgress <= 0.82) {
          ag.state = 'walk_pier_deck';
          ag.pierDir = 1;
          ag.boardingPier = true;
          ag.tripLabel = 'Boarding ZSG MS Helvetia';
        }
        continue;
      }

      if (ag.state === 'walk_pier_deck') {
        ag.pierFrac += ag.pierDir * (ag.speedMps / 16.0) * dt;
        ag.stridePhase += dt * 7.4;
        ag.onElevatedDeck = true;
        const p = samplePierDeckPos(ag.pierFrac);
        ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.tx = p.tx * ag.pierDir; ag.ty = p.ty * ag.pierDir;
        if (ag.pierDir > 0) {
          if (ag.boardingPier) {
            if (!steamerDocked) {
              ag.boardingPier = false;
              ag.pierFrac = clamp(ag.pierFrac, 0.84, 0.96);
              ag.state = 'queue_pier';
              ag.tripLabel = 'Passenger → ZSG MS Helvetia';
            } else if (ag.pierFrac >= 1.0) {
              ag.boardingPier = false;
              ag.state = 'walk_gangplank';
              ag.gpFrac = 0.0;
              ag.gpDir = 1;
              const gp = sampleGangplankPos(0.0);
              ag.u = gp.u; ag.v = gp.v; ag.zGnd = gp.zGnd; ag.tx = gp.tx; ag.ty = gp.ty;
              ag.tripLabel = 'Boarding ZSG MS Helvetia';
            }
          } else if (ag.pierFrac >= 0.90) {
            ag.state = 'queue_pier';
            ag.tripLabel = 'Passenger → ZSG MS Helvetia';
          }
        } else if (ag.pierDir < 0 && ag.pierFrac <= 0.0) {
          ag.onElevatedDeck = false;
          ag.zGnd = null;
          if (feederById.has('feeder_badweg') && rng.chance(0.45)) {
            const fd = feederById.get('feeder_badweg');
            ag.state = 'walk_feeder';
            ag.feederId = fd.id;
            ag.feederOutbound = false;
            ag.feederDistM = 0;
            const fp = sampleFeederAt(fd, 0, false);
            if (fp) { ag.u = fp.u; ag.v = fp.v; ag.d16 = fp.d16; ag.tx = fp.tx; ag.ty = fp.ty; }
            ag.tripLabel = 'ZSG Steamer → Badweg / Seestrasse';
          } else {
            const dst = rng.pick(PIER_APPROACH_POIS) || 'poi_bus_bendlikon';
            startFootpathTripSmooth(ag, 'poi_bendlikon_pier', dst, 'ZSG Steamer');
          }
        }
        continue;
      }

      if (ag.state === 'walk_gangplank') {
        ag.gpFrac += ag.gpDir * (ag.speedMps / 7.2) * dt;
        ag.stridePhase += dt * 8.6;
        ag.onElevatedDeck = true;
        const p = sampleGangplankPos(ag.gpFrac);
        ag.u = p.u; ag.v = p.v; ag.zGnd = p.zGnd; ag.tx = p.tx * ag.gpDir; ag.ty = p.ty * ag.gpDir;
        if (ag.gpDir > 0 && ag.gpFrac >= 1.0) {
          ag.state = 'in_transit';
          ag.stateTimer = 0;
        } else if (ag.gpDir < 0 && ag.gpFrac <= 0.0) {
          ag.state = 'walk_pier_deck';
          ag.pierFrac = 1.0;
          ag.pierDir = -1;
          ag.boardingPier = false;
          const dp = samplePierDeckPos(1.0);
          ag.u = dp.u; ag.v = dp.v; ag.zGnd = dp.zGnd; ag.tx = -dp.tx; ag.ty = -dp.ty;
          ag.tripLabel = 'ZSG Steamer → Bendlikon Pier';
        }
        continue;
      }

      if (ag.state === 'cw_stroll') {
        const cw = cwById.get(ag.targetCwId);
        ag.stateTimer -= dt;
        ag.stridePhase += dt * 3.8;
        if (cw) updateCrosswalkPosition(ag, cw);
        if (ag.stateTimer <= 0 && cw) {
          ag.state = 'curb_wait';
          ag.stateTimer = 0.8;
          ag.tripLabel = `Waiting at Zebra · ${cw.name || cw.id}`;
        }
        continue;
      }

      if (ag.state === 'curb_wait') {
        const cw = cwById.get(ag.targetCwId);
        ag.stateTimer -= dt;
        ag.curbWaitTotal = (ag.curbWaitTotal || 0) + dt;
        ag.stridePhase += dt * 1.4;
        if (cw) {
          updateCrosswalkPosition(ag, cw);
          // Immediately announce waiting pedestrian to oncoming traffic on both lanes
          if (ag.presence > 0) occupiedCrosswalks.add(cw.id);
        }
        if (ag.presence <= 0) {
          if (ag.stateTimer <= 0) ag.stateTimer = 0.5;
          continue;
        }
        if (ag.stateTimer <= 0 && cw) {
          // Check across the full crosswalk span (near lane, center, far lane) for occupying or oncoming vehicles
          const spanFracs = [0.2, 0.5, 0.8];
          let blockedNow = false;
          let nearUnsafe = false;
          let farUnsafe = false;
          for (let sf = 0; sf < spanFracs.length; sf++) {
            const sp = sampleCrosswalkUVAt(cw, spanFracs[sf], ag.cwDir);
            if (isVehicleOccupyingSpot(sp.u, sp.v)) blockedNow = true;
            if (isOncomingVehicleUnsafeAt(sp.u, sp.v, 16.0, true)) nearUnsafe = true;
            if (!farUnsafe && isOncomingVehicleUnsafeAt(sp.u, sp.v, 16.0, false)) farUnsafe = true;
          }
          if (blockedNow || nearUnsafe || (ag.curbWaitTotal < 7.5 && farUnsafe)) {
            ag.stateTimer = 0.25;
            if (!blockedNow) occupiedCrosswalks.add(cw.id);
          } else {
            ag.state = 'crossing_cw';
            ag.cwProgress = 0;
            ag.curbWaitTotal = 0;
            ag.tripLabel = `Crossing Zebra · ${cw.name || cw.id}`;
            occupiedCrosswalks.add(cw.id);
          }
        }
        continue;
      }

      if (ag.state === 'crossing_cw') {
        const cw = cwById.get(ag.targetCwId);
        const nextProg = ag.cwProgress + (ag.speedMps / 4.8) * dt;
        if (cw) {
          occupiedCrosswalks.add(cw.id);
          const nextSp = sampleCrosswalkUVAt(cw, Math.min(nextProg, 1.0), ag.cwDir);
          const curHit = findOverlappingVehicle(ag.u, ag.v, 0.3, 1.35);
          if (!curHit && isVehicleOccupyingSpot(nextSp.u, nextSp.v)) {
            // Pause cleanly outside the vehicle occupying the lane ahead until it clears
            continue;
          }
          ag.cwProgress = nextProg;
          ag.stridePhase += dt * 7.6;
          updateCrosswalkPosition(ag, cw);
        } else {
          ag.cwProgress = nextProg;
          ag.stridePhase += dt * 7.6;
        }
        if (ag.cwProgress >= 1.0) {
          ag.cwDir = -ag.cwDir;
          ag.cwProgress = 0;
          ag.state = 'cw_stroll';
          ag.stateTimer = rng.range(3.5, 9.0);
        }
        continue;
      }

      if (ag.state === 'walk_feeder') {
        const fd = feederById.get(ag.feederId);
        if (!fd) {
          ag.state = 'walk_edge';
          continue;
        }
        const nextDist = ag.feederDistM + ag.speedMps * dt;
        const p = sampleFeederAt(fd, nextDist, ag.feederOutbound);
        const curHit = findOverlappingVehicle(ag.u, ag.v, 0.3, 1.35);
        if (curHit) {
          // Never freeze inside a vehicle footprint — escape laterally onto sidewalk immediately
          escapeVehicleOverlap(ag);
          continue;
        }
        if (p && isVehicleOccupyingSpot(p.u, p.v)) {
          continue;
        }
        ag.feederDistM = nextDist;
        ag.stridePhase += dt * (ag.speedMps * 5.2);
        if (p) {
          ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty;
        }
        if (ag.feederDistM >= fd.lengthM) {
          if (ag.role === 'pier_pax' && ag.feederOutbound) {
            ag.state = 'walk_pier_deck';
            ag.pierFrac = 0.0;
            ag.pierDir = 1;
            ag.boardingPier = false;
            ag.onElevatedDeck = true;
            const dp = samplePierDeckPos(0.0);
            ag.u = dp.u; ag.v = dp.v; ag.zGnd = dp.zGnd; ag.tx = dp.tx; ag.ty = dp.ty;
            ag.tripLabel = 'Passenger → Bendlikon ZSG Pier';
          } else {
            ag.feederOutbound = !ag.feederOutbound;
            ag.feederDistM = 0;
          }
        }
        continue;
      }

      if (ag.state === 'walk_sidewalk') {
        const rd = sidewalkRoads[ag.roadIdx];
        if (!rd) continue;
        ag.roadDistM += ag.roadDir * ag.speedMps * dt;
        const L = Math.max(20, rd.length_m || 400);
        const minD = Math.min(10, L * 0.1);
        const maxD = Math.max(minD + 1, L - minD);
        if (ag.roadDistM <= minD) {
          ag.roadDistM = minD;
          ag.roadDir = 1;
        } else if (ag.roadDistM >= maxD) {
          ag.roadDistM = maxD;
          ag.roadDir = -1;
        }
        ag.stridePhase += dt * (ag.speedMps * 5.2);
        const p = sampleSidewalkAt(rd, ag.roadDistM, ag.roadDir);
        if (p) {
          ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty;
        }
        maybeTriggerSocialPause(ag);
        continue;
      }

      if (ag.state === 'walk_edge') {
        if (!ag.edgeList || ag.edgeIdx >= ag.edgeList.length) {
          const curPoi = ag.destPoi || fpNodeList[0];
          if (ag.role === 'rail_commuter' && curPoi === 'poi_bahnhof') {
            ag.platIsSE = !rng.chance(zurichBoundShare());
            ag.targetTrainId = ag.platIsSE ? 'sbb_s8_south' : 'sbb_ic_north';
            if (!ag.platIsSE) {
              const fbEnd = sampleFootbridgePos(1.0);
              startConnectorWalk(
                ag,
                fbEnd.u,
                fbEnd.v,
                null,
                fbEnd.zGnd,
                false,
                { type: 'walk_footbridge', fbFrac: 1.0, fbDir: -1, tripLabel: 'Commuter → Bahnhof Footbridge' },
                'Commuter → Bahnhof Footbridge',
              );
            } else {
              const platTarget = samplePlatformPos(true, ag.platFrac, 0);
              startConnectorWalk(
                ag,
                platTarget.u,
                platTarget.v,
                null,
                platTarget.zGnd,
                false,
                { type: 'queue_rail', tripLabel: 'Commuter → Bahnhof Kilchberg (S8)' },
                'Commuter → Bahnhof Kilchberg (S8)',
              );
            }
            continue;
          }
          if (ag.role === 'bus_rider' && curPoi === ag.targetStopPoiId && poiCurbGeo.has(curPoi)) {
            const geo = poiCurbGeo.get(curPoi);
            const lat = (geo.isMain ? 6.2 : 3.2) * resFactor;
            const targetU = clamp(geo.u + (geo.rx * lat) / masterW, 0.002, 0.998);
            const targetV = clamp(geo.v + (geo.ry * lat) / masterH, 0.002, 0.998);
            const curbD16 = clamp(Math.round(geo.d16 - geo.ry * lat * depthSlopeGround), 1, 65534);
            startConnectorWalk(
              ag,
              targetU,
              targetV,
              curbD16,
              null,
              false,
              { type: 'queue_bus', d16: curbD16, tripLabel: `Rider → ${geo.routeLabel} (${geo.stopName})` },
              `Rider → ${geo.routeLabel} (${geo.stopName})`,
            );
            continue;
          }
          if (ag.role === 'pier_pax' && curPoi === 'poi_bendlikon_pier') {
            const dp = samplePierDeckPos(0.0);
            startConnectorWalk(
              ag,
              dp.u,
              dp.v,
              null,
              dp.zGnd,
              false,
              { type: 'walk_pier_deck', pierFrac: 0.0, pierDir: 1, tripLabel: 'Passenger → Bendlikon ZSG Pier' },
              'Passenger → Bendlikon ZSG Pier',
            );
            continue;
          }
          if (ag.role === 'lindt_visitor' && curPoi === 'poi_lindt_plaza') {
            const targetU = lindtPlaza[0] + rng.range(-0.0017, 0.0017);
            const targetV = lindtPlaza[1] + rng.range(-0.0013, 0.0013);
            startConnectorWalk(
              ag,
              targetU,
              targetV,
              null,
              413.9,
              false,
              { type: 'plaza_admire', stateTimer: rng.range(3.5, 6.0), tripLabel: 'Admiring Lindt Chocolate Fountain' },
              'Lindt Visitor → Plaza Fountain',
            );
            continue;
          }

          let nextPool = fpNodeList;
          let prefix = 'Villager';
          if (ag.role === 'rail_commuter') {
            nextPool = ['poi_bahnhof'];
            prefix = 'Commuter';
          } else if (ag.role === 'bus_rider') {
            nextPool = fpBusPoiIds.length > 0 ? fpBusPoiIds : fpNodeList;
            prefix = 'Bus Rider';
          } else if (ag.role === 'pier_pax') {
            nextPool = ['poi_bendlikon_pier'];
            prefix = 'Pier Passenger';
          } else if (ag.role === 'lindt_visitor') {
            nextPool = ['poi_lindt_plaza'];
            ag.bagCol = null;
            prefix = 'Lindt Visitor';
          } else if (ag.role === 'dog_walker') {
            nextPool = DOG_POIS;
            prefix = 'Dog Walker';
          } else if (ag.role === 'stroller_parent') {
            nextPool = PROMENADE_POIS;
            prefix = 'Family Stroll';
          } else if (ag.role === 'couple') {
            nextPool = PROMENADE_POIS;
            prefix = 'Evening Walk';
          } else if (ag.role === 'jogger') {
            nextPool = PROMENADE_POIS;
            prefix = 'Lakefront Jogger';
          } else if (ag.role === 'schoolkid') {
            nextPool = SCHOOL_POIS;
            prefix = 'Schoolkid';
          } else if (ag.role === 'seebad_bather') {
            nextPool = ['poi_seebad', 'poi_bus_schooren', 'poi_bus_lindt'].filter((id) => fpNodes.has(id));
            prefix = 'Seebad Bather';
          }

          if (ag.role === 'inhabitant' && ag.inhabitantSpec) {
            const slot = resolveInhabitantSlot(ag.inhabitantSpec, getCurrentMinOfDay());
            ag.activity = slot.activity || ag.activity;
            ag.activityLabel = formatActivityLabel(ag.activity);
            const homeFp = resolvePoiToFp(ag.inhabitantSpec.home && ag.inhabitantSpec.home.poiId, ag.inhabitantSpec.home && ag.inhabitantSpec.home.uv);
            const targetFp = resolvePoiToFp(slot.targetPoi, null);
            const nextDst = (curPoi === targetFp && homeFp && homeFp !== curPoi)
              ? homeFp
              : ((targetFp && targetFp !== curPoi) ? targetFp : rng.pick(fpNodeList.filter((id) => id !== curPoi)));
            if (nextDst && assignFootpathTrip(ag, curPoi, nextDst, ag.inhabitantName)) {
              ag.tripLabel = `${ag.inhabitantName} · ${ag.activityLabel}`;
            }
            continue;
          }

          // v18.4 contextual destinations: Sunday service at the Reformierte Kirche, sledding on the Kirchhügel
          const ctxH = getCurrentMinOfDay() / 60;
          const ctxDow = clockSnapshot && Number.isFinite(clockSnapshot.dayOfWeek) ? clockSnapshot.dayOfWeek : 3;
          const isSnow = !!(weatherSnapshot && weatherSnapshot.condition === 'snow');
          if (ag.role === 'schoolkid') {
            const schoolLeg = ctxDow >= 1 && ctxDow <= 5 && roleDemand.schoolkid >= 1;
            ag.sled = isSnow && !schoolLeg && ctxH >= 9 && ctxH < 17 && SLED_POIS.length >= 2;
            if (ag.sled) { nextPool = SLED_POIS; prefix = 'Sledding · Kirchhügel'; }
          }
          if (ctxDow === 0 && ctxH >= 9.0 && ctxH < 9.95 && fpNodes.has('poi_kirche') && curPoi !== 'poi_kirche'
            && (ag.role === 'village_walker' || ag.role === 'couple' || ag.role === 'stroller_parent') && rng.chance(0.7)) {
            nextPool = ['poi_kirche'];
            prefix = 'Sunday Service';
          }
          const cands = nextPool.filter((id) => id !== curPoi);
          const nextDst = rng.pick(cands.length > 0 ? cands : fpNodeList.filter((id) => id !== curPoi));
          if (ag.role === 'bus_rider' && nextDst) ag.targetStopPoiId = nextDst;
          if (nextDst) assignFootpathTrip(ag, curPoi, nextDst, prefix);
          continue;
        }

        const edge = ag.edgeList[ag.edgeIdx];
        const nextDist = ag.edgeDistM + ag.speedMps * dt;
        const previewP = sampleEdgeAt(edge, Math.min(nextDist, edge.lengthM));
        const curHit = findOverlappingVehicle(ag.u, ag.v, 0.3, 1.35);
        if (curHit) {
          // Never freeze inside a vehicle footprint (prevents mutual ped-vehicle deadlock)
          if (previewP) {
            const nextPm = uvToMeters(previewP.u, previewP.v);
            const curD2 = (curHit.xM - curHit.veh.xM) ** 2 + (curHit.yM - curHit.veh.yM) ** 2;
            const nextD2 = (nextPm.xM - curHit.veh.xM) ** 2 + (nextPm.yM - curHit.veh.yM) ** 2;
            if (nextD2 > curD2 && !findOverlappingVehicle(previewP.u, previewP.v, 0.3, 1.35)) {
              ag.edgeDistM = nextDist;
              ag.stridePhase += dt * (ag.role === 'jogger' ? 12.2 : ag.speedMps * 5.2);
              ag.u = previewP.u; ag.v = previewP.v; ag.d16 = previewP.d16; ag.tx = previewP.tx; ag.ty = previewP.ty;
              continue;
            }
          }
          escapeVehicleOverlap(ag);
          continue;
        }
        if (previewP && isVehicleOccupyingSpot(previewP.u, previewP.v)) {
          // Pause briefly at road-footpath crossing until passing vehicle clears
          continue;
        }
        ag.edgeDistM = nextDist;
        ag.stridePhase += dt * (ag.role === 'jogger' ? 12.2 : ag.speedMps * 5.2);
        if (ag.edgeDistM >= edge.lengthM) {
          ag.edgeDistM -= edge.lengthM;
          ag.edgeIdx++;
          if (ag.edgeIdx < ag.edgeList.length) {
            const p = sampleEdgeAt(ag.edgeList[ag.edgeIdx], ag.edgeDistM);
            if (p) {
              const curM = uvToMeters(ag.u, ag.v);
              const nxtM = uvToMeters(p.u, p.v);
              const gapM = Math.hypot(nxtM.xM - curM.xM, nxtM.yM - curM.yM);
              if (gapM > 2.5 && gapM < 45.0) {
                ag.edgeDistM = 0;
                startConnectorWalk(ag, p.u, p.v, p.d16, null, false, { type: 'walk_edge' }, ag.tripLabel);
              } else {
                ag.u = p.u; ag.v = p.v; ag.d16 = p.d16; ag.tx = p.tx; ag.ty = p.ty;
              }
            }
          }
        } else if (previewP) {
          ag.u = previewP.u; ag.v = previewP.v; ag.d16 = previewP.d16; ag.tx = previewP.tx; ag.ty = previewP.ty;
          maybeTriggerSocialPause(ag);
        }
      }
    }

    stepPresence(dt);

    // Final safety guarantee: ensure zero ground pedestrians remain inside any vehicle footprint
    resolveAllVehicleOverlaps();
  }

  /**
   * Pre-departure platform crowd: 2–4 min before a timetabled train, commuters
   * appear (fade-in at the station) on the platform of their direction and later
   * board (despawn into the train). Morning peak favours Gleis 2 (Zürich-bound).
   */
  function spawnPlatformCrowd(trainStateById) {
    if (!railPlatformStates) return;
    const share = zurichBoundShare();
    const demand = roleDemand.rail_commuter;
    for (const [trId, st] of trainStateById.entries()) {
      if (!st) continue;
      const until = st.secUntilArrival;
      if (!(until > 0 && until <= 220)) {
        if (!st.isDwelling) railSpawnCount.set(trId, 0);
        continue;
      }
      const isSE = trId === 'sbb_s8_south';
      const dirShare = isSE ? 1 - share : share;
      const cap = Math.round((currentMode === 'night' ? 2 : 6) * dirShare * 2 * demand);
      const n = railSpawnCount.get(trId) || 0;
      if (n >= cap) continue;
      // Stagger arrivals over 220 s → ~30 s
      if (until > 220 - n * (190 / Math.max(1, cap))) continue;
      let picked = null;
      for (let i = 0; i < agents.length; i++) {
        const ag = agents[i];
        if (ag.role === 'rail_commuter' && ag.state === 'in_transit' && isAgentWanted(ag) && (simTime - (ag.transitStartT ?? -100)) > 30) {
          picked = ag;
          break;
        }
      }
      railSpawnCount.set(trId, n + 1);
      if (!picked) continue;
      picked.state = 'queue_rail';
      picked.platIsSE = isSE;
      picked.targetTrainId = trId;
      picked.platFrac = 0.16 + ((n * 0.6180339887 + 0.21) % 1) * 0.68;
      const p = samplePlatformPos(isSE, picked.platFrac, 0);
      picked.u = p.u; picked.v = p.v; picked.zGnd = p.zGnd; picked.tx = p.tx; picked.ty = p.ty;
      picked.prevU = p.u; picked.prevV = p.v; picked.prevState = 'queue_rail';
      picked.onElevatedDeck = false;
      picked.presence = 0;
      picked.originName = 'Kilchberg Dorf';
      picked.destName = isSE ? 'Pfäffikon SZ (S8)' : 'Zürich HB (S8/S24)';
      picked.tripLabel = isSE ? 'Waiting · Gleis 1 → Pfäffikon SZ' : 'Waiting · Gleis 2 → Zürich HB';
    }
  }

  /**
   * Gather 2–6 waiting passengers at active ZVV bus stops (Kirche/Schwelle,
   * Gemeindehaus, Bendlikon/Bahnhof, Lindt & Sprüngli, etc.) 1–3 min before
   * Bus 161/165/162/163 arrives; they board & fade out when the bus dwells.
   */
  function spawnBusStopCrowd(tCtx, dwellingBusPois) {
    if (!clockSnapshot || clockSnapshot.clockMode === 'deterministic') return;
    const demand = roleDemand.bus_rider;
    if (!(demand > 0.05)) return;

    busEtaByPoi.clear();
    if (tCtx && Array.isArray(tCtx.buses)) {
      for (let bi = 0; bi < tCtx.buses.length; bi++) {
        const b = tCtx.buses[bi];
        const rd = b && roadByIdLocal.get(b.roadId);
        if (!rd || !Array.isArray(rd.stops)) continue;
        const L = rd.length_m || 1200;
        const vCruise = Math.max(3.0, (rd.speed_mps || 9.0) * 0.85);
        for (let si = 0; si < rd.stops.length; si++) {
          const dFrac = rd.stops[si] - (b.frac || 0);
          if (dFrac > 0.002) {
            const eta = (dFrac * L) / vCruise;
            const poiId = stopKeyToPoi.get(`${rd.id}:${si}`);
            if (poiId && eta < (busEtaByPoi.get(poiId) ?? Infinity)) {
              busEtaByPoi.set(poiId, eta);
            }
          }
        }
      }
    }
    if (Array.isArray(busRouteSpecs) && Number.isFinite(clockSnapshot.zurichSecOfDay)) {
      const secOfDay = ((clockSnapshot.zurichSecOfDay % 86400) + 86400) % 86400;
      const curH = Math.floor(secOfDay / 3600);
      const dow = Number.isInteger(clockSnapshot.dayOfWeek) ? clockSnapshot.dayOfWeek : 3;
      const isWeekday = dow >= 1 && dow <= 5;
      for (let ri = 0; ri < busRouteSpecs.length; ri++) {
        const spec = busRouteSpecs[ri];
        const tt = spec && spec.timetable;
        const seg0 = spec && Array.isArray(spec.corridorSegments) && spec.corridorSegments[0];
        const rd = seg0 && roadByIdLocal.get(seg0.roadId);
        if (!tt || !rd || !Array.isArray(tt.minutesPastHour) || !Array.isArray(spec.stops)) continue;
        const L = rd.length_m || 1200;
        const vCruise = Math.max(2.5, (rd.speed_mps || 9.0) * 0.88);
        const firstH = typeof tt.firstHour === 'number' ? tt.firstHour : 6;
        const lastH = typeof tt.lastHour === 'number' ? tt.lastHour : 24.5;
        for (let dh = 0; dh <= 1; dh++) {
          const candH = curH + dh;
          const effH = ((candH % 24) + 24) % 24;
          const baseMins = tt.minutesPastHour;
          const extras = (isWeekday && Array.isArray(tt.peakExtraMinutes)) ? tt.peakExtraMinutes : null;
          const totalLen = baseMins.length + (extras ? extras.length : 0);
          for (let mi = 0; mi < totalLen; mi++) {
            const isExtra = mi >= baseMins.length;
            const m = isExtra ? extras[mi - baseMins.length] : baseMins[mi];
            const depHFrac = effH + m / 60;
            const inWinH = lastH > 24 ? (depHFrac >= firstH || depHFrac < lastH - 24) : (depHFrac >= firstH && depHFrac < lastH);
            if (!inWinH) continue;
            if (!isExtra && dow === 0 && tt.sundayHeadwayMin >= 30 && (mi & 1) === 1) continue;
            if (isExtra && !((depHFrac >= 6.5 && depHFrac < 9.0) || (depHFrac >= 16.5 && depHFrac < 19.0))) continue;
            const depSec = candH * 3600 + m * 60;
            let accDwell = 0;
            for (let si = 0; si < spec.stops.length; si++) {
              const st = spec.stops[si];
              const arrSec = depSec + ((st.frac || 0) * L) / vCruise + accDwell;
              accDwell += st.dwellSec || 5.0;
              const until = arrSec - secOfDay;
              if (until > 0 && until <= 185 && st.poiId && poiCurbGeo.has(st.poiId)) {
                if (until < (busEtaByPoi.get(st.poiId) ?? Infinity)) {
                  busEtaByPoi.set(st.poiId, until);
                }
              }
            }
          }
        }
      }
    }

    const hNow = getCurrentMinOfDay() / 60;
    for (let pi = 0; pi < activeBusPoiIds.length; pi++) {
      const poiId = activeBusPoiIds[pi];
      if (dwellingBusPois.has(poiId)) continue;
      const until = busEtaByPoi.get(poiId);
      if (!(until > 0 && until <= 170)) {
        busStopSpawnCount.set(poiId, 0);
        continue;
      }
      const isKeyStop = poiId === 'poi_bus_schwelle' || poiId === 'poi_bus_gemeindehaus'
        || poiId === 'poi_bus_bendlikon' || poiId === 'poi_bus_lindt';
      const lindtPeak = poiId === 'poi_bus_lindt' && hNow >= 10 && hNow < 18.2;
      const baseTarget = isKeyStop ? (lindtPeak ? 5 : 4) : 2;
      const cap = Math.max(2, Math.min(6, Math.round(baseTarget * demand)));

      let waitingNow = 0;
      for (let i = 0; i < agents.length; i++) {
        const ag = agents[i];
        if (ag.role === 'bus_rider' && ag.state === 'queue_bus' && ag.targetStopPoiId === poiId && isAgentWanted(ag)) {
          waitingNow++;
        }
      }
      const spawned = busStopSpawnCount.get(poiId) || 0;
      if (waitingNow >= cap || spawned >= cap) continue;
      if (until > 170 - spawned * (135 / Math.max(1, cap))) continue;

      let picked = null;
      for (let i = 0; i < agents.length; i++) {
        const ag = agents[i];
        if (ag.role === 'bus_rider' && ag.state === 'in_transit' && isAgentWanted(ag) && (simTime - (ag.transitStartT ?? -100)) > 4.0) {
          picked = ag;
          break;
        }
      }
      busStopSpawnCount.set(poiId, spawned + 1);
      if (!picked) continue;
      const geo = poiCurbGeo.get(poiId);
      if (!geo) continue;
      const slot = waitingNow;
      const along = ((slot % 5) - 2) * 3.1 * resFactor;
      const lat = ((geo.isMain ? 6.0 : 4.9) + (slot >= 3 ? 1.4 : 0)) * resFactor;
      picked.state = 'queue_bus';
      picked.targetStopPoiId = poiId;
      picked.stopSlot = slot;
      picked.u = clamp(geo.u + (geo.rx * lat + geo.tx * along) / masterW, 0.002, 0.998);
      picked.v = clamp(geo.v + (geo.ry * lat + geo.ty * along) / masterH, 0.002, 0.998);
      picked.prevU = picked.u;
      picked.prevV = picked.v;
      picked.prevState = 'queue_bus';
      picked.d16 = geo.d16;
      picked.tx = geo.tx;
      picked.ty = geo.ty;
      picked.presence = 0;
      picked.originName = geo.stopName;
      picked.destName = `${geo.routeLabel} Corridor`;
      picked.tripLabel = `Waiting · ${geo.routeLabel} (${geo.stopName})`;
    }
  }

  function updateToTime(tSec, mode = 'day', transitSnapshot = null, liveMode = false) {
    const safeT = Number.isFinite(tSec) ? Math.max(0, Math.min(MAX_SIM_TIME, tSec)) : 0;
    const normMode = normModeName(mode);

    if (transitSnapshot && Array.isArray(transitSnapshot.vehiclePositions)) {
      lastVehiclePositions = transitSnapshot.vehiclePositions;
    }

    if (liveMode && initialized && normMode !== currentMode && safeT >= simTime - 1e-6) {
      currentMode = normMode;
    }

    const isDet = !!(clockSnapshot && clockSnapshot.clockMode === 'deterministic');
    const useBracketed = !isDet;
    const refPrevT = initialized && lastTargetT >= 0 ? lastTargetT : simTime;
    const canLiveCatchup = !!(liveMode && initialized && normMode === currentMode && safeT >= refPrevT - 1e-6);
    const needReset = !initialized
      || normMode !== currentMode
      || safeT < refPrevT - 1e-6
      || (!canLiveCatchup && (safeT - refPrevT) > 2.0);

    if (needReset) {
      const tStart = safeT <= 60 ? 0 : Math.floor(safeT - 60);
      resetState(normMode, tStart);
      finalizeResetPresence();
      let guard = 0;
      while (simTime + PED_FIXED_DT <= safeT + 1e-9 && guard < 2400) {
        step(PED_FIXED_DT, null);
        guard++;
      }
      if (useBracketed && simTime < safeT - 1e-7) {
        step(PED_FIXED_DT, transitSnapshot);
      }
      resolveAllVehicleOverlaps();
    } else if (canLiveCatchup) {
      let guard = 0;
      const dtAhead = safeT - simTime;
      const maxSubsteps = dtAhead > 0.06 ? 6 : 4;
      if (useBracketed) {
        while (simTime < safeT - 1e-7 && guard < maxSubsteps) {
          step(PED_FIXED_DT, transitSnapshot);
          guard++;
        }
      } else {
        while (simTime + PED_FIXED_DT <= safeT + 1e-9 && guard < 2) {
          step(PED_FIXED_DT, transitSnapshot);
          guard++;
        }
      }
      if (safeT - simTime > (dtAhead > 0.06 ? 0.35 : 0.10)) {
        simTime = safeT;
      }
    } else {
      let guard = 0;
      if (useBracketed) {
        while (simTime < safeT - 1e-7 && guard < 80) {
          step(PED_FIXED_DT, transitSnapshot);
          guard++;
        }
      } else {
        while (simTime + PED_FIXED_DT <= safeT + 1e-9 && guard < 80) {
          step(PED_FIXED_DT, transitSnapshot);
          guard++;
        }
      }
    }
    lastPedBracketed = useBracketed;
    if (useBracketed) {
      subStepRem = PED_FIXED_DT > 0
        ? clamp(1.0 - (simTime - safeT) / PED_FIXED_DT, 0, 1) * PED_FIXED_DT
        : PED_FIXED_DT;
    } else {
      subStepRem = Math.max(0, Math.min(PED_FIXED_DT, safeT - simTime));
    }
    lastTargetT = safeT;
    return {
      occupiedCrosswalks: getOccupiedCrosswalks(),
      stats: getStats(),
    };
  }

  function getOccupiedCrosswalks() {
    return new Set(occupiedCrosswalks);
  }

  function getStats() {
    let pedestrians = 0;
    let boardingCount = 0;
    let activeTrips = 0;
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (ag.state === 'in_transit' || !(ag.presence > 0)) continue;
      pedestrians += ag.role === 'couple' ? 2 : 1;
      if (ag.state === 'boarding' || ag.state === 'alighting' || ag.state === 'walk_gangplank') {
        boardingCount++;
      }
      if (
        ag.state === 'walk_edge' || ag.state === 'walk_sidewalk' || ag.state === 'walk_feeder'
        || ag.state === 'walk_connector'
        || ag.state === 'walk_footbridge' || ag.state === 'walk_pier_deck' || ag.state === 'walk_gangplank'
        || ag.state === 'queue_rail' || ag.state === 'queue_bus' || ag.state === 'queue_pier'
        || ag.state === 'boarding' || ag.state === 'alighting' || ag.state === 'crossing_cw'
        || ag.state === 'curb_wait'
      ) {
        activeTrips++;
      }
    }
    const prof = getDiurnalProfile(currentMode);
    void prof;
    return { pedestrians, boardingCount, activeTrips };
  }

  function getDrawablePedestrians(worldW, worldH, wScale, cam, depthMgr) {
    if (!cam || (cam.scale * wScale) < 0.35) return [];
    const { scale, offsetX, offsetY, width: canvasW, height: canvasH } = cam;
    const padU = Math.max(0.005, 48 / Math.max(1, worldW * scale));
    const padV = Math.max(0.010, 48 / Math.max(1, worldH * scale));
    const visU0 = (-offsetX / Math.max(1, worldW * scale)) - padU;
    const visU1 = ((canvasW - offsetX) / Math.max(1, worldW * scale)) + padU;
    const visV0 = (-offsetY / Math.max(1, worldH * scale)) - padV;
    const visV1 = ((canvasH - offsetY) / Math.max(1, worldH * scale)) + padV;

    const alpha = PED_FIXED_DT > 0 ? clamp(subStepRem / PED_FIXED_DT, 0, 1) : 1;
    const wCond = weatherSnapshot ? weatherSnapshot.condition : null;
    const isRain = wCond === 'rain';
    const isSnowW = wCond === 'snow';
    const curMin = getCurrentMinOfDay();
    const curH = curMin / 60;
    const curDow = clockSnapshot && Number.isFinite(clockSnapshot.dayOfWeek) ? clockSnapshot.dayOfWeek : 3;
    const isSchulweg = clockSnapshot && clockSnapshot.clockMode !== 'deterministic'
      && curDow >= 1 && curDow <= 5
      && ((curH >= 7.65 && curH < 8.22) || (curH >= 11.80 && curH < 12.22)
        || (curDow !== 3 && curH >= 13.25 && curH < 13.72) || (curH >= 15.45 && curH < 16.20));
    const out = [];
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (ag.state === 'in_transit' || !(ag.presence > 0.01)) continue;
      if (ag.state === 'walk_gangplank') continue;                       // under the roof of the landing stage, behind the ship
      let u = ag.u;
      let v = ag.v;
      let tx = ag.tx;
      let ty = ag.ty;
      let stridePhase = ag.stridePhase;
      if (!lastPedBracketed) {
        if (alpha > 0 && ag.prevU !== undefined && ag.prevState !== 'in_transit') {
          const du = ag.u - ag.prevU;
          const dv = ag.v - ag.prevV;
          if (Math.abs(du) < 0.003 && Math.abs(dv) < 0.003) {
            u += du * alpha;
            v += dv * alpha;
            const dStride = ag.stridePhase - (ag.prevStride != null ? ag.prevStride : ag.stridePhase);
            if (Math.abs(dStride) < 2.0) stridePhase += dStride * alpha;
          }
        }
      } else if (alpha < 0.999999 && ag.prevU !== undefined && ag.prevState !== 'in_transit') {
        const du = ag.u - ag.prevU;
        const dv = ag.v - ag.prevV;
        if (Math.abs(du) < 0.003 && Math.abs(dv) < 0.003) {
          u = ag.prevU + du * alpha;
          v = ag.prevV + dv * alpha;
          const prevS = ag.prevStride != null ? ag.prevStride : ag.stridePhase;
          const dStride = ag.stridePhase - prevS;
          if (Math.abs(dStride) < 2.0) stridePhase = prevS + dStride * alpha;
          if (ag.prevTx !== undefined && ag.prevTy !== undefined) {
            const itx = ag.prevTx + (ag.tx - ag.prevTx) * alpha;
            const ity = ag.prevTy + (ag.ty - ag.prevTy) * alpha;
            const imag = Math.hypot(itx, ity);
            if (imag > 1e-4) {
              tx = itx / imag;
              ty = ity / imag;
            }
          }
        }
      }
      if (u < visU0 || u > visU1 || v < visV0 || v > visV1) continue;
      const wx = u * worldW;
      const wy = v * worldH;
      let d16 = ag.d16;
      if (ag.zGnd != null && depthMgr) {
        d16 = depthMgr.evalWalkerD16(wx, wy, ag.zGnd, worldW, worldH, !!ag.onElevatedDeck);
      }
      if (depthMgr && typeof depthMgr.guardGroundWalkerD16 === 'function') {
        d16 = depthMgr.guardGroundWalkerD16(u, v, d16, !!ag.onElevatedDeck);
      }
      const isSchoolPair = ag.role === 'schoolkid' && isSchulweg && (((ag.seedOffset * 10) | 0) % 3 !== 0);
      const effPartnerCoat = ag.partnerCoat || (isSchoolPair ? COAT_PALETTE[((ag.seedOffset * 10) | 0) % COAT_PALETTE.length] : null);
      const effPartnerHair = ag.partnerHair || (isSchoolPair ? HAIR_PALETTE[((ag.seedOffset * 10) | 0) % HAIR_PALETTE.length] : null);
      const vestCol = (ag.role === 'schoolkid' && isSchulweg)
        ? ((((ag.seedOffset * 10) | 0) & 1) ? '#facc15' : '#fb923c')
        : null;
      const boardAlpha = ag.state === 'boarding'
        ? Math.min(ag.presence, clamp((ag.stateTimer || 0) / 0.65, 0, 1))
        : ag.presence;
      const wide = ag.hasDog || ag.hasStroller || !!effPartnerCoat;
      out.push({
        type: 'ped_sim',
        id: ag.id,
        alpha: boardAlpha,
        role: ag.role,
        state: ag.state,
        pos: { wx, wy, tx, ty, d16 },
        bounds: {
          ex: (wide ? 7.5 : 4.5) * wScale,
          eyUp: 9.5 * wScale,
          eyDn: 3.5 * wScale,
        },
        coatCol: ag.coatCol,
        pantsCol: ag.pantsCol,
        hairCol: ag.hairCol,
        bagCol: ag.bagCol,
        vestCol,
        hatCol: ag.hatCol || (isSnowW && ((ag.seedOffset * 100) | 0) % 3 === 0 ? '#7f1d1d' : null),
        scarfCol: isSnowW && ((ag.seedOffset * 100) | 0) % 2 === 0 ? WINTER_SCARVES[((ag.seedOffset * 10) | 0) % WINTER_SCARVES.length] : null,
        umbrellaCol: (isRain || (isSnowW && ag.role !== 'schoolkid')) && ag.role !== 'jogger' && ((ag.seedOffset * 100) | 0) % 5 < (isRain ? 3 : 1)
          ? RAIN_UMBRELLAS[((ag.seedOffset * 10) | 0) % RAIN_UMBRELLAS.length] : null,
        sled: !!ag.sled && isSnowW,
        hasDog: ag.hasDog,
        dogCol: ag.dogCol,
        hasStroller: ag.hasStroller,
        partnerCoat: effPartnerCoat,
        partnerHair: effPartnerHair,
        stridePhase,
        tripLabel: ag.tripLabel,
        originName: ag.originName,
        destName: ag.destName,
        inhabitantId: ag.inhabitantId || null,
        inhabitantName: ag.inhabitantName || null,
        inhabitantRole: ag.inhabitantRole || null,
        activity: ag.activity || null,
        activityLabel: ag.activityLabel || null,
        homeLabel: ag.homeLabel || null,
      });
    }
    return out;
  }

  function getInspectablePedestrians(worldW, worldH) {
    const alpha = PED_FIXED_DT > 0 ? clamp(subStepRem / PED_FIXED_DT, 0, 1) : 1;
    const out = [];
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (ag.state === 'in_transit' || !(ag.presence > 0.5)) continue;
      let u = ag.u;
      let v = ag.v;
      if (!lastPedBracketed) {
        if (alpha > 0 && ag.prevU !== undefined && ag.prevState !== 'in_transit') {
          const du = ag.u - ag.prevU;
          const dv = ag.v - ag.prevV;
          if (Math.abs(du) < 0.003 && Math.abs(dv) < 0.003) {
            u += du * alpha;
            v += dv * alpha;
          }
        }
      } else if (alpha < 0.999999 && ag.prevU !== undefined && ag.prevState !== 'in_transit') {
        const du = ag.u - ag.prevU;
        const dv = ag.v - ag.prevV;
        if (Math.abs(du) < 0.003 && Math.abs(dv) < 0.003) {
          u = ag.prevU + du * alpha;
          v = ag.prevV + dv * alpha;
        }
      }
      out.push({
        id: ag.id,
        wx: u * worldW,
        wy: v * worldH,
        u,
        v,
        role: ag.role,
        state: ag.state,
        tripLabel: ag.tripLabel,
        originName: ag.originName,
        destName: ag.destName,
        inhabitantId: ag.inhabitantId || null,
        inhabitantName: ag.inhabitantName || null,
        inhabitantRole: ag.inhabitantRole || null,
        activity: ag.activity || null,
        activityLabel: ag.activityLabel || null,
        homeLabel: ag.homeLabel || null,
      });
    }
    return out;
  }

  function getActivePedestrianPositions() {
    const out = [];
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (ag.state === 'in_transit' || !(ag.presence > 0)) continue;
      out.push({
        id: ag.id,
        u: ag.u,
        v: ag.v,
        state: ag.state,
        onElevatedDeck: !!ag.onElevatedDeck,
      });
    }
    if (Array.isArray(extraPedestrianPositions) && extraPedestrianPositions.length > 0) {
      for (let i = 0; i < extraPedestrianPositions.length; i++) {
        out.push(extraPedestrianPositions[i]);
      }
    }
    return out;
  }

  function setInhabitantSpecs(specs) {
    inhabitantSpecs = Array.isArray(specs) ? specs.slice() : null;
    if (!initialized) return;

    const specSigById = new Map();
    if (inhabitantSpecs) {
      for (let i = 0; i < inhabitantSpecs.length; i++) {
        const sp = inhabitantSpecs[i];
        if (sp && sp.id) specSigById.set(sp.id, inhabitantSpecSignature(sp));
      }
    }

    // Remove inhabitants that were removed OR overwritten in-place (changed spec signature)
    for (let i = agents.length - 1; i >= 0; i--) {
      const ag = agents[i];
      if (!ag.inhabitantId) continue;
      if (!specSigById.has(ag.inhabitantId) || ag.inhabitantSpecSig !== specSigById.get(ag.inhabitantId)) {
        agents.splice(i, 1);
      }
    }

    // Spawn newly registered or overwritten inhabitants immediately (visible right away!)
    if (inhabitantSpecs) {
      const existingIds = new Set();
      for (let i = 0; i < agents.length; i++) {
        if (agents[i].inhabitantId) existingIds.add(agents[i].inhabitantId);
      }
      for (let i = 0; i < inhabitantSpecs.length; i++) {
        const spec = inhabitantSpecs[i];
        if (!spec || !spec.id || existingIds.has(spec.id)) continue;
        const arng = createRng(`inhab-hot:${spec.id}:${Math.round(simTime * 10)}`);
        const newAg = createInhabitantAgent(spec, i, arng, true);
        escapeVehicleOverlap(newAg);
        agents.push(newAg);
      }
    }
  }

  function setClockSnapshot(snap) {
    clockSnapshot = snap || null;
  }

  function setSpatialGrid(grid) {
    spatialGrid = grid || null;
  }

  function setWeatherSnapshot(w) {
    weatherSnapshot = w || null;
  }

  function setRailPlatformStates(states) {
    railPlatformStates = states || null;
  }

  function setBusRouteSpecs(specs) {
    busRouteSpecs = Array.isArray(specs) ? specs : null;
  }

  function getRoleDemand() {
    return Object.assign({}, roleDemand);
  }

  function setExtraPedestrianPositions(list) {
    extraPedestrianPositions = Array.isArray(list) ? list : null;
  }

  return {
    updateToTime,
    getOccupiedCrosswalks,
    getStats,
    getDrawablePedestrians,
    getInspectablePedestrians,
    getActivePedestrianPositions,
    setInhabitantSpecs,
    setClockSnapshot,
    setSpatialGrid,
    setExtraPedestrianPositions,
    setWeatherSnapshot,
    setRailPlatformStates,
    setBusRouteSpecs,
    getRoleDemand,
  };
}
