/**
 * The walkers of the Räbeliechtli procession. A hundred people with lanterns are thousands of strokes; so each of a dozen looks is painted once in every
 * step, lantern and glow included, on one sheet, and pictures take them from there. Where a tree or a house stands in front only the strips of a figure that
 * can be seen are taken. There is a sheet for every doubling of the size; nothing is painted anew while one zooms or walks along.
 */
import { blitGlow, paintPerson } from '../living/draw.js?v=33.12';
import { shadeHex } from './vehicles.js?v=33.12';

export const HUES = ['255,168,88', '255,142,104', '255,198,112', '255,154,136'];      // light through a turnip
export const STRIDE = 8, STAND = 4;                                      // pictures of a double step, and of swinging a lantern while standing
const COATS = ['#c2413a', '#2f6fb5', '#e0a130', '#3d8f63', '#8a4f9e', '#d96a8b', '#2f8f9b', '#e07a34', '#4d5fa8', '#3a4557', '#5b4637', '#33524a'];
const CAPS = ['#e8483f', '#f4c542', '#4aa3df', '#f2f0e8', '#7bbf5a', '#c05fb0'], TROUSERS = ['#2b3444', '#3a332e', '#33405a', '#453a4a'];
const CHILDREN = 9;                                                      // the first nine looks are children, the others grown-ups
const LOOKS = COATS.map((coat, i) => ({ coat, cap: i < CHILDREN || i % 2 ? CAPS[(i * 5 + (i >> 2)) % 6] : null, pants: TROUSERS[(i * 3 + (i >> 1)) % 4], scarf: i % 2 ? CAPS[(i * 5 + 3) % 6] : null, hue: HUES[(i + (i >> 2)) % 4] }));
export const lookOf = (p) => (p.child ? (p.no * 7 + (p.no >> 3)) % CHILDREN : CHILDREN + (p.no % (COATS.length - CHILDREN)));

const L = 7.3, U = 8.2, D = 1.8, POSES = STRIDE + STAND, SMALL = 1.5, LARGE = 12;      // how far a figure reaches from its feet, in its units
const sheets = new Map();
let fresh = 0;

/** A lantern on its stick: a hollowed turnip, purple on top, with a star cut into it. (x, y) are the feet of who carries it. */
function lantern(g, x, y, s, dir, hue, sway, a) {
  const tx = x + dir * 2.3 * s, ty = y - 4.1 * s, lx = tx + sway * 0.7 * s, ly = ty + 1.75 * s, r = 0.72 * s;
  g.strokeStyle = '#5d4630'; g.lineWidth = Math.max(0.6, 0.22 * s); g.beginPath(); g.moveTo(x + dir * 1.1 * s, y - 2.7 * s); g.lineTo(tx, ty); g.lineTo(lx, ly - r); g.stroke();
  blitGlow(g, lx, ly, 3.6 * s, hue, 0.62 * a);
  if (r < 1.2) { const d = Math.max(1.6, r * 2); g.fillStyle = `rgb(${hue})`; g.fillRect(lx - d / 2, ly - d / 2, d, d); return; }
  g.fillStyle = `rgb(${hue})`; g.beginPath(); g.arc(lx, ly, r, 0, 6.2832); g.fill();
  g.fillStyle = '#8c4a7e'; g.beginPath(); g.arc(lx, ly, r, 3.5, 5.92); g.closePath(); g.fill();
  g.fillStyle = '#fff3c4';
  if (r < 3) { g.fillRect(lx - r * 0.35, ly - r * 0.1, r * 0.7, r * 0.7); return; }
  g.beginPath(); for (let i = 0; i < 10; i++) { const b = (i / 10) * 6.2832 - 1.5708, q = r * (i % 2 ? 0.24 : 0.58); g.lineTo(lx + Math.cos(b) * q, ly + r * 0.18 + Math.sin(b) * q); } g.closePath(); g.fill();
}


/** The sheet for figures of size `k`: rows of looks (twice: to the right, to the left), columns of poses. */
function sheetOf(k, mode) {
  const kk = SMALL * 2 ** Math.max(0, Math.ceil(Math.log2(Math.min(LARGE, k) / SMALL) - 0.15)), id = `${kk}|${mode}`;
  let s = sheets.get(id);
  if (!s) {
    if (sheets.size > 3) sheets.delete(sheets.keys().next().value);
    const w = Math.ceil((2 * L) * kk) + 2, h = Math.ceil((U + D) * kk) + 2, c = document.createElement('canvas');
    c.width = w * POSES; c.height = h * (LOOKS.length * 2 + 1);
    s = { c, g: c.getContext('2d'), w, h, kk, mode, done: new Uint8Array(POSES * LOOKS.length * 2) };
    HUES.forEach((hue, i) => blitGlow(s.g, (i * 2 + 1) * w, (LOOKS.length * 2 + 0.5) * h, w - 1, hue, 1, h / 2 - 1));      // last row: light on the ground
    sheets.set(id, s);
  }
  return s;
}
function paint(s, row, pose) {
  const { g, w, h, kk } = s, i = row >> 1, dir = row & 1 ? -1 : 1, o = LOOKS[i], walks = pose < STRIDE, a = walks ? (pose / STRIDE) * 6.2832 : 0;
  g.save(); g.beginPath(); g.rect(pose * w, row * h, w, h); g.clip(); g.translate(pose * w + 1 + L * kk, row * h + 1 + U * kk);
  paintPerson(g, 0, 0, kk, { coatCol: shadeHex(o.coat, 1, s.mode), pantsCol: o.pants, hatCol: o.cap, hairCol: '#4a3426', scarfCol: o.scarf, facing: dir, isNight: s.mode === 'night', phase: a });
  lantern(g, 0, 0, kk * 1.12, dir, o.hue, walks ? 0.8 * Math.sin(a) : 0.25 * Math.sin(((pose - STRIDE) / STAND) * 6.2832), 1);
  g.restore(); s.done[row * POSES + pose] = 1;
}
/** Takes a picture (sx, sy, sw, sh) of a sheet to (x, y, w, h), or only what of it lies in the strip (px, py, pw, ph). */
function take(g, c, sx, sy, sw, sh, x, y, w, h, px, py, pw, ph) {
  if (px === undefined) { g.drawImage(c, sx, sy, sw, sh, x, y, w, h); return; }
  const x0 = Math.max(x, px), y0 = Math.max(y, py), x1 = Math.min(x + w, px + pw), y1 = Math.min(y + h, py + ph); if (x1 - x0 < 0.2 || y1 - y0 < 0.2) return;
  const fx = sw / w, fy = sh / h; g.drawImage(c, sx + (x0 - x) * fx, sy + (y0 - y) * fy, (x1 - x0) * fx, (y1 - y0) * fy, x0, y0, x1 - x0, y1 - y0);
}

/** At the start of each picture: so many figures may be painted for the first time; the others show the nearest step there is. */
export function startPicture() { fresh = 10; }
/** Somebody with a lantern, feet at (x, y), `k` canvas points to the unit; `part`: only this strip of the canvas. */
export function placeWalker(g, x, y, k, look, dir, pose, lamp, mode, ...part) {
  const s = sheetOf(k, mode), row = look * 2 + (dir < 0 ? 1 : 0);
  if (!s.done[row * POSES + pose]) {
    if (fresh > 0) { fresh--; paint(s, row, pose); } else { let n = 0; while (n < POSES && !s.done[row * POSES + n]) n++; if (n === POSES) return; pose = n; }
  }
  const f = k / s.kk;
  take(g, s.c, pose * s.w, row * s.h, s.w, s.h, x - (1 + L * s.kk) * f, y - (1 + U * s.kk) * f, s.w * f, s.h * f, ...part);
}
/** The light of a few lanterns on the ground around (x, y). */
export function placeLight(g, x, y, k, look) {
  const s = sheetOf(k, 'night'), i = HUES.indexOf(LOOKS[look].hue), was = g.globalAlpha; g.globalAlpha = was * 0.42;
  take(g, s.c, i * 2 * s.w, LOOKS.length * 2 * s.h, s.w * 2, s.h, x - 9.5 * k, y - 4.4 * k, 19 * k, 8.8 * k); g.globalAlpha = was;
}

const NOTES = [['   #  ', '   ## ', '   # #', '   # #', '   #  ', ' ###  ', ' ##   '], ['   #####', '   #   #', '   #   #', '   #   #', '   #   #', ' ### ###', ' ##  ## ']], notes = [];
/** A small note that rises over who hums; (x, y) is its foot, `u` the size of its points. */
export function note(g, x, y, u, two) {
  const n = two ? 1 : 0; let c = notes[n];
  if (!c) {
    c = notes[n] = document.createElement('canvas'); c.width = 10; c.height = 9; const q = c.getContext('2d');
    for (const [d, colour] of [[1, 'rgba(42,28,44,0.6)'], [0, '#ffe2a0']]) { q.fillStyle = colour; NOTES[n].forEach((row, j) => [...row].forEach((p, i) => { if (p === '#') { if (!d) q.clearRect(i, j, 1, 1); q.fillRect(i + d, j + d, 1, 1); } })); }
  }
  const was = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(c, Math.round(x - 3 * u), Math.round(y - 7 * u), 10 * u, 9 * u); g.imageSmoothingEnabled = was;
}
