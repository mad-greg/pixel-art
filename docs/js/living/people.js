/**
 * People in the picture, drawn as shapes: alone or in twos, with umbrella, dog or pram, walking, waiting or sitting on a bench.
 */

import { hashString } from '../sim/rng.js?v=33.13';
import { shadeHex } from '../render/vehicles.js?v=33.13';
import { drawMiniPersonV2 } from './draw.js?v=33.13';

const HATS = ['#475569', '#78350f', '#1e293b', '#92400e'];
const EVENING_SCARVES = ['#dc2626', '#f59e0b', '#e2e8f0', '#0284c7'];
const SCHOOL_BAGS = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899'];
const PARTNER_UMBRELLAS = ['#dc2626', '#0284c7', '#059669', '#eab308', '#7c3aed', '#1d4ed8'];
const TURN = Math.PI * 2;

function line(g, x0, y0, x1, y1, w, colour) {
  g.strokeStyle = colour; g.lineWidth = w;
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
}
function blob(g, x, y, rx, ry, colour, a = 0) {
  g.fillStyle = colour;
  g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, TURN); g.fill();
}

/** A reflective vest over the coat (children on their way to school). */
function vest(g, x, y, p, colour, mode) {
  line(g, x, y - 4.0 * p, x, y - 2.95 * p, 1.55 * p, shadeHex(colour, 1.05, mode));
  line(g, x - 0.65 * p, y - 3.22 * p, x + 0.65 * p, y - 3.22 * p, 0.28 * p, '#f8fafc');
}

/** A dog on the lead, trotting ahead of its owner. (ux, uy) = the way they go in the picture. */
function dog(g, sx, sy, ux, uy, p, item, seed, mode, tSec) {
  const night = mode === 'night'; const gait = item.stridePhase * 1.7;
  const sniff = Math.sin(tSec * 1.3 + (seed % 13)) * 0.7 * p;
  const x = sx + ux * 4.2 * p - uy * sniff; const y = sy + uy * 2.5 * p + ux * sniff * 0.55;
  const f = ux >= 0 ? 1 : -1; const long = 0.55 + 0.45 * Math.abs(ux);             // seen from behind it is short
  const fur = shadeHex(item.dogCol || '#9c6b3b', 1.05, mode); const dark = shadeHex(item.dogCol || '#9c6b3b', 0.74, mode);
  const down = 0.35 * p * Math.max(0, Math.sin(tSec * 0.9 + (seed % 11)));
  const up = Math.abs(Math.sin(gait)) * 0.18 * p; const back = y - 1.55 * p - up;
  blob(g, x, y + 0.1 * p, 1.55 * p * long, 0.52 * p, night ? 'rgba(6,10,20,0.40)' : 'rgba(18,24,32,0.30)');
  g.lineCap = 'round';
  g.strokeStyle = night ? 'rgba(203,213,225,0.55)' : 'rgba(68,54,42,0.70)'; g.lineWidth = 0.28 * p;
  g.beginPath(); g.moveTo(sx + ux * 0.9 * p, sy - 2.6 * p); g.quadraticCurveTo((sx + x) / 2, (sy + y) / 2 - 1.0 * p, x + f * 0.78 * p * long, back - 0.18 * p); g.stroke();
  for (const [at, phase, colour] of [[-0.85, 0, dark], [0.7, Math.PI, dark], [-0.6, Math.PI, fur], [0.95, 0, fur]]) {
    line(g, x + f * at * p * long, back + 0.3 * p, x + f * (at + Math.sin(gait + phase) * 0.36) * p * long, y - 0.05 * p, 0.44 * p, colour);
  }
  const hi = shadeHex(item.dogCol || '#9c6b3b', 1.24, mode);
  line(g, x - f * 0.84 * p * long, back + 0.04 * p, x + f * 0.78 * p * long, back - 0.04 * p, 1.12 * p, fur);
  line(g, x - f * 0.72 * p * long, back - 0.24 * p, x + f * 0.62 * p * long, back - 0.28 * p, 0.46 * p, hi);
  line(g, x - f * 1.18 * p * long, back - 0.12 * p, x - f * 1.78 * p * long, back - (0.85 + 0.25 * Math.sin(tSec * 9 + seed)) * p, 0.38 * p, fur);
  const hx = x + f * 1.48 * p * long; const hy = back - 0.78 * p + down;
  line(g, x + f * 0.78 * p * long, back - 0.12 * p, hx, hy, 0.86 * p, fur);
  line(g, x + f * 0.96 * p * long, back - 0.48 * p, x + f * 1.12 * p * long, back + 0.12 * p, 0.32 * p, '#dc2626');
  line(g, hx, hy, hx + f * 0.62 * p * long, hy + 0.16 * p, 0.56 * p, fur);
  blob(g, hx + f * 0.82 * p * long, hy + 0.18 * p, 0.20 * p, 0.17 * p, '#1e1b18');
  line(g, hx - f * 0.15 * p, hy - 0.44 * p, hx - f * 0.38 * p, hy + 0.22 * p, 0.34 * p, dark);
}

/** A pram pushed ahead. */
function pram(g, sx, sy, ux, uy, p, mode) {
  const x = sx + ux * 2.9 * p; const y = sy + uy * 1.7 * p; const f = ux >= 0 ? 1 : -1;
  const steel = mode === 'night' ? '#64748b' : '#334155'; const cloth = shadeHex('#1e3a5f', 1.0, mode); const hood = shadeHex('#2563eb', 0.96, mode);
  g.lineCap = 'round';
  blob(g, x, y + 0.1 * p, 1.75 * p, 0.58 * p, mode === 'night' ? 'rgba(6,10,20,0.40)' : 'rgba(18,24,32,0.30)');
  line(g, sx + ux * 0.8 * p, sy - 3.1 * p, x - f * 0.9 * p, y - 1.75 * p, 0.34 * p, steel);
  line(g, x - f * 0.9 * p, y - 1.75 * p, x + f * 0.78 * p, y - 0.45 * p, 0.3 * p, steel);
  line(g, x + f * 0.8 * p, y - 1.65 * p, x - f * 0.72 * p, y - 0.45 * p, 0.3 * p, steel);
  line(g, x - f * 0.55 * p, y - 0.62 * p, x + f * 0.55 * p, y - 0.62 * p, 0.26 * p, '#475569');
  line(g, x - f * 0.78 * p, y - 1.80 * p, x + f * 0.78 * p, y - 1.80 * p, 1.24 * p, cloth);
  line(g, x - f * 0.72 * p, y - 2.18 * p, x + f * 0.24 * p, y - 2.18 * p, 0.34 * p, shadeHex('#f1f5f9', 0.95, mode));
  g.fillStyle = hood;
  g.beginPath(); g.moveTo(x + f * 0.12 * p, y - 2.02 * p); g.arc(x + f * 0.12 * p, y - 2.02 * p, 1.38 * p, f > 0 ? -Math.PI * 0.64 : Math.PI, f > 0 ? 0 : Math.PI * 1.64); g.closePath(); g.fill();
  for (const at of [-0.78, 0.82]) { blob(g, x + f * at * p, y - 0.40 * p, 0.50 * p, 0.50 * p, '#0f172a'); blob(g, x + f * at * p, y - 0.40 * p, 0.22 * p, 0.22 * p, '#cbd5e1'); }
}

/** One person, or two who walk together. */
export function drawPerson(g, cam, item, wScale, mode, tSec = 0) {
  const a = item.alpha === undefined ? 1 : item.alpha;
  if (!(a > 0.01)) return;
  const size = cam.scale * wScale * (item.tall || (item.role === 'schoolkid' ? 0.82 : 0.92));
  const sx = cam.offsetX + item.pos.wx * cam.scale; const sy = cam.offsetY + item.pos.wy * cam.scale;
  const pad = 28 * Math.max(0.8, size);
  if (sx < -pad || sx > cam.width + pad || sy < -pad || sy > cam.height + pad) return;
  const was = g.globalAlpha; const cap = g.lineCap;
  if (a < 0.999) g.globalAlpha = was * a;

  const m = Math.hypot(item.pos.tx, item.pos.ty) || 1; const ux = item.pos.tx / m; const uy = item.pos.ty / m;
  const p = Math.max(0.75, size); const seed = hashString(item.id || 'person');
  const isNight = mode === 'night'; const isSunset = mode === 'sunset'; const isJogger = item.role === 'jogger';
  const paint = (c, l = 1) => (c ? shadeHex(c, l, mode) : null);
  let hat = item.hatCol; let scarf = item.scarfCol; let bag = item.bagCol;
  if (item.role === 'lindt_visitor' && !bag && seed % 3 === 0) bag = '#e5b94c';
  else if (!hat && !isJogger && seed % 5 === 1 && item.role !== 'schoolkid') hat = HATS[(seed >>> 3) % 4];
  else if (!scarf && (isNight || isSunset) && seed % 4 === 2 && !isJogger) scarf = EVENING_SCARVES[(seed >>> 4) % 4];
  const base = {
    isNight, isSunset, overcast: !!(item.overcast || item.umbrellaCol), facing: ux >= 0 ? 1 : -1, side: ux, dirX: ux, dirY: uy, seed, canvasW: cam.width, canvasH: cam.height, sitting: !!item.sitting,
  };
  const calm = item.sitting || item.state === 'standing';
  const own = {
    ...base, coatCol: paint(item.coatCol), pantsCol: paint(item.pantsCol), hairCol: item.hairCol, phase: calm ? 0 : item.stridePhase, bagCol: paint(bag), hatCol: paint(hat), scarfCol: paint(scarf),
    umbrellaCol: paint(item.umbrellaCol), sweatbandCol: isJogger ? item.bandCol || '#f8fafc' : null, isJogger,
  };
  const first = () => { drawMiniPersonV2(g, sx, sy, size, own); if (item.vestCol) { g.lineCap = 'round'; vest(g, sx, sy, p, item.vestCol, mode); } };
  if (item.partnerCoat) {
    const x = sx - uy * 2.7 * p; const y = sy + ux * 1.45 * p;
    const second = () => {
      drawMiniPersonV2(g, x, y, size * 0.96, {
        ...base, coatCol: paint(item.partnerCoat), pantsCol: paint(item.pantsCol, 0.9), hairCol: item.partnerHair || item.hairCol, phase: calm ? 0 : item.stridePhase + 0.9,
        bagCol: item.role === 'schoolkid' ? SCHOOL_BAGS[(seed + 2) % 6] : null, scarfCol: item.scarfCol && seed % 2 ? paint('#f59e0b') : null,
        umbrellaCol: item.umbrellaCol ? paint(PARTNER_UMBRELLAS[(seed >>> 6) % PARTNER_UMBRELLAS.length]) : null,
      });
      if (item.vestCol) { g.lineCap = 'round'; vest(g, x, y, p * 0.96, item.vestCol, mode); }
    };
    if (y < sy) { second(); first(); } else { first(); second(); }
  } else if (item.hasDog && !item.sitting) {
    if (uy < 0) { dog(g, sx, sy, ux, uy, p, item, seed, mode, tSec); first(); } else { first(); dog(g, sx, sy, ux, uy, p, item, seed, mode, tSec); }
  } else if (item.hasStroller) {
    if (uy < 0) { pram(g, sx, sy, ux, uy, p, mode); first(); } else { first(); pram(g, sx, sy, ux, uy, p, mode); }
  } else first();
  g.lineCap = cap; g.globalAlpha = was;
}
