/**
 * Weather over the model: rain, snow, fog, a thin veil of clouds with its shadow (render/veil.js), drifting petals and leaves.
 *
 * Everything here lives in the model, not on the screen. Each raindrop and snowflake has its own spot on the ground,
 * comes down to it along one fixed slant and ends there: with a ring on the lake, a splash on a street, a patch of
 * white on a lawn. Panning and zooming therefore move the weather together with the houses, and nothing sways.
 *
 * Particles are not stored. The world is divided into square cells; a cell, a particle number and the time give the
 * particle by hashing (deterministic, any time can be drawn directly). Cells come in sizes of powers of two. Three
 * neighbouring sizes are drawn with weights that change smoothly with the zoom, so density on screen stays the same
 * at every zoom and no drop ever pops in or out while zooming.
 *
 * Layers: 'water_fx' lake glints; 'overlay' shadow of the veil, haze, precipitation, the veil seen from above (wide views).
 */

import { stepsInTime } from '../../render/solid.js?v=33.11';
import { applyMapEnvelope, createVeil, mapEnvelopeAt, openSky } from '../../render/veil.js?v=33.11';

const SEASON_DEFAULT_DOY = { winter: 20, spring: 115, summer: 196, autumn: 290 };

const LAKE = 9;
const BROOK = 14;
const POOL = 12;

const clamp01 = (x) => (x <= 0 ? 0 : (x >= 1 ? 1 : x));
const smooth = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const wrap = (x, n) => { const r = x % n; return r < 0 ? r + n : r; };

/** Evenly spread 0..1 from three whole numbers. */
function rnd(a, b, c) {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
}

function dayOfYear(weather, clock) {
  const chosen = weather.seasonMode;
  if (chosen && chosen !== 'auto' && SEASON_DEFAULT_DOY[chosen]) return SEASON_DEFAULT_DOY[chosen];
  if (clock && Number.isFinite(clock.dayOfYear)) return clock.dayOfYear;
  return SEASON_DEFAULT_DOY[weather.season || (clock && clock.season)] || 196;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------------------------------------------------

const CELL_CSS = 150;   // smallest cell on screen, in CSS pixels, of the middle size

/** The three cell sizes for a zoom, each with the weight its particles are drawn with. */
function cellLevels(cssZoom) {
  const l = Math.ceil(Math.log2(CELL_CSS / Math.max(1e-4, cssZoom)));
  const t = Math.log2((2 ** l) * cssZoom / CELL_CSS);
  return [[l - 1, t], [l, 1], [l + 1, 1 - t]];
}

/**
 * Calls fn(landing x, landing y, height above it 0..1, seconds since landing, random, size of cell) for every particle in view.
 * fall: seconds in the air, rest: seconds on the ground, rise: height of the fall in cells, slant: sideways travel per height.
 */
function eachParticle(view, level, perCell, seed, tSec, fall, rest, rise, slant, fn) {
  const size = 2 ** level;
  const height = size * rise;
  const side = Math.abs(slant) * height;
  const x0 = Math.floor((view.x0 - (slant < 0 ? side : 0)) / size);
  const x1 = Math.floor((view.x1 + (slant > 0 ? side : 0)) / size);
  const y0 = Math.floor(view.y0 / size);
  const y1 = Math.floor((view.y1 + height) / size);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const base = Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(level + 40, 83492791) ^ seed;
      for (let k = 0; k < perCell; k++) {
        const own = rnd(base, k, 1);
        const f = fall * (0.86 + 0.28 * own);
        const cycle = tSec / (f + rest) + rnd(base, k, 2);
        const n = Math.floor(cycle);
        const at = (cycle - n) * (f + rest);
        const lx = (cx + rnd(base, k, n + 101)) * size;
        const ly = (cy + rnd(base, k, n + 7103)) * size;
        fn(lx, ly, at < f ? 1 - at / f : 0, at - f, own, size, base + k * 31 + n * 17);
      }
    }
  }
}

function viewOf(cam, ctx) {
  const scale = cam.scale > 0 ? cam.scale : 1;
  const dpr = Math.max(1, cam.dpr || 1);
  const width = cam.width > 0 ? cam.width : 1280;
  const height = cam.height > 0 ? cam.height : 800;
  return {
    scale, dpr, width, height,
    ox: cam.offsetX || 0,
    oy: cam.offsetY || 0,
    x0: -(cam.offsetX || 0) / scale,
    y0: -(cam.offsetY || 0) / scale,
    x1: (width - (cam.offsetX || 0)) / scale,
    y1: (height - (cam.offsetY || 0)) / scale,
    cssZoom: scale / dpr,
    worldW: ctx.worldW > 0 ? ctx.worldW : 27971,
    worldH: ctx.worldH > 0 ? ctx.worldH : 12293,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Painted once: fog
// ---------------------------------------------------------------------------------------------------------------------

const painted = new Map();
const begun = new Map();

/** A picture painted once, row by row, over several pictures of the animation if need be; null until it is finished. */
function once(key, w, h, paintRow) {
  if (painted.has(key)) return painted.get(key);
  if (typeof document === 'undefined') return null;
  let work = begun.get(key);
  if (!work) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) return null;
    work = { c, g, img: g.createImageData(w, h), row: 0 };
    begun.set(key, work);
  }
  work.row = stepsInTime(work.row, h, (y) => paintRow(work.img.data, w, h, y));
  if (work.row < h) return null;
  work.g.putImageData(work.img, 0, 0);
  begun.delete(key);
  painted.set(key, work.c);
  return work.c;
}

/** Repeating soft fog, white with varying opacity. */
function fogTexture() {
  return once('fog', 256, 128, (px, w, h, y) => {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (const [cell, amp] of [[64, 0.55], [32, 0.28], [16, 0.17]]) {
        const mx = w / cell;
        const my = h / (cell / 2);
        const fx = x / cell;
        const fy = y / (cell / 2);
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const tx = smooth(0, 1, fx - ix);
        const ty = smooth(0, 1, fy - iy);
        const at = (i, j) => rnd(wrap(i, mx), wrap(j, my), cell);
        const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx;
        const bot = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx;
        v += amp * (top + (bot - top) * ty);
      }
      const o = (y * w + x) * 4;
      px[o] = 255; px[o + 1] = 255; px[o + 2] = 255;
      px[o + 3] = 255 * smooth(0.24, 0.78, v);
    }
  });
}

/** Where fog lies: thick on the lake and along the shore, thinner up the hill. Covers the model and as much again around it. */
function fogGround(surfaceAt, ready) {
  return once(`ground${ready ? 1 : 0}`, 330, 144, (px, w, h, y) => {
    for (let x = 0; x < w; x++) {
      const u = Math.min(0.999, Math.max(0.001, (x + 0.5) / w * 3 - 1));      // the rim continues outwards
      const v = Math.min(0.999, Math.max(0.001, (y + 0.5) / h * 3 - 1));
      const low = smooth(0.24, 0.78, u * 0.54 + v * 0.66);
      const lake = ready && surfaceAt(u, v) === LAKE ? 1 : 0;
      px[(y * w + x) * 4 + 3] = 255 * Math.min(1, 0.36 + 0.5 * low + 0.14 * lake);
    }
  });
}

let hazeCanvas = null;
let veilCanvas = null;
const kept = { c: null, scale: 0, ox: 0, oy: 0, sec: -1e9, look: '' };      // the finished fog, somewhat larger than the view
const HAZE_RIM = 96;                 // by so many pixels on every side
const HAZE_KEEP = 0.12;              // it drifts so slowly that a new one every so many seconds is enough

/**
 * Drifting fog banks: put together small, then drawn large and soft. `tints` are even veils over everything ([r, g, b, a]),
 * laid under the fog in the small picture, so that the large one is covered only once. The large one is kept for a moment and
 * goes along with the world, so that most pictures only copy it; `afresh`: a frozen picture, which depends on nothing before it.
 */
function drawHaze(g, view, tSec, windKmh, strength, rgb, surfaceAt, ready, tints, afresh) {
  const tex = fogTexture();
  const ground = fogGround(surfaceAt, ready) || painted.get('ground0');
  if (!tex || !ground || strength <= 0.01) {
    if (tints.length && (view.x0 < 0 || view.y0 < 0 || view.x1 > view.worldW || view.y1 > view.worldH)) {
      const block = view.dpr >= 2 ? 2 : 1;
      const look = `tint|${tints.map((t) => t.map((v) => v.toFixed(2)).join(',')).join(';')}|${view.width}|${view.height}|${block}`;
      const z = view.scale / kept.scale;
      let x = view.ox - kept.ox * z;
      let y = view.oy - kept.oy * z;
      if (afresh || kept.look !== look || tSec < kept.sec || tSec - kept.sec > HAZE_KEEP || x > 0 || y > 0
        || x + kept.c.width * block * z < view.width || y + kept.c.height * block * z < view.height) {
        const ox = Math.round(view.ox) + HAZE_RIM;
        const oy = Math.round(view.oy) + HAZE_RIM;
        paintHaze({ ...view, ox, oy, width: view.width + 2 * HAZE_RIM, height: view.height + 2 * HAZE_RIM }, block, tex, ground, tSec, windKmh, 0, rgb, tints);
        kept.scale = view.scale; kept.ox = ox; kept.oy = oy; kept.sec = tSec; kept.look = look;
        x = view.ox - ox;
        y = view.oy - oy;
      }
      const f = view.scale / kept.scale;
      g.save();
      g.imageSmoothingEnabled = false;
      g.drawImage(kept.c, Math.round(x), Math.round(y), Math.ceil(kept.c.width * block * f), Math.ceil(kept.c.height * block * f));
      g.restore();
      return;
    }
    for (const [r, gr, b, a] of tints) {
      g.fillStyle = `rgba(${r}, ${gr}, ${b}, ${a.toFixed(3)})`;
      g.fillRect(0, 0, view.width, view.height);
    }
    return;
  }
  const block = view.dpr >= 2 ? 2 : 1;                                  // pixels of the view for one of the kept picture
  const look = `${rgb}|${view.width}|${view.height}|${block}|${ready}`;
  const z = view.scale / kept.scale;
  let x = view.ox - kept.ox * z;                                        // where its corner lies in the view
  let y = view.oy - kept.oy * z;
  if (afresh || kept.look !== look || tSec < kept.sec || tSec - kept.sec > HAZE_KEEP || x > 0 || y > 0
    || x + kept.c.width * block * z < view.width || y + kept.c.height * block * z < view.height) {
    const ox = Math.round(view.ox) + HAZE_RIM;
    const oy = Math.round(view.oy) + HAZE_RIM;
    paintHaze({ ...view, ox, oy, width: view.width + 2 * HAZE_RIM, height: view.height + 2 * HAZE_RIM }, block, tex, ground, tSec, windKmh, strength, rgb, tints);
    kept.scale = view.scale; kept.ox = ox; kept.oy = oy; kept.sec = tSec; kept.look = look;
    x = view.ox - ox;
    y = view.oy - oy;
  }
  const f = view.scale / kept.scale;
  g.save();
  g.imageSmoothingEnabled = false;                                      // softly enlarged already
  g.drawImage(kept.c, Math.round(x), Math.round(y), Math.ceil(kept.c.width * block * f), Math.ceil(kept.c.height * block * f));
  g.restore();
}

/** The fog and the tints for a view, put together small: { c, k }, `k` pixels of it for one of the view. */
function smallHaze(view, tex, ground, tSec, windKmh, strength, rgb, tints) {
  const k = 1 / (6 * view.dpr);
  const w = Math.max(8, Math.ceil(view.width * k));
  const h = Math.max(8, Math.ceil(view.height * k));
  if (!hazeCanvas) hazeCanvas = document.createElement('canvas');
  if (hazeCanvas.width !== w || hazeCanvas.height !== h) { hazeCanvas.width = w; hazeCanvas.height = h; }
  const c = hazeCanvas.getContext('2d');
  c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, w, h);
  c.imageSmoothingEnabled = true;
  const sc = view.scale * k;
  const hasHaze = !!(tex && ground && strength > 0.01);
  if (hasHaze) {
    const pattern = c.createPattern(tex, 'repeat');
    for (const [level, weight] of cellLevels(view.cssZoom / 5)) {
      if (weight <= 0.01) continue;
      const tw = 2 ** level;                    // world pixels covered by one repeat of the texture
      const th = tw / 2;
      const drift = tSec * tw * (0.006 + windKmh * 0.0002) * (level & 1 ? 1 : 0.72);
      const sx = wrap(view.ox * k + (drift + (level & 3) * tw * 0.31) * sc, tw * sc);
      const sy = wrap(view.oy * k + ((level & 3) * th * 0.37 - drift * 0.2) * sc, th * sc);
      c.globalAlpha = 0.62 * weight;
      c.setTransform(tw * sc / tex.width, 0, 0, th * sc / tex.height, sx, sy);        // a pattern repeats without seams
      c.fillStyle = pattern;
      c.fillRect(-sx * tex.width / (tw * sc), -sy * tex.height / (th * sc), w * tex.width / (tw * sc), h * tex.height / (th * sc));
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'destination-in';
    const gw = view.worldW * sc;
    const gh = view.worldH * sc;
    c.drawImage(ground, view.ox * k - gw, view.oy * k - gh, gw * 3, gh * 3);
  }
  if (!veilCanvas) veilCanvas = document.createElement('canvas');
  if (veilCanvas.width !== w || veilCanvas.height !== h) { veilCanvas.width = w; veilCanvas.height = h; }
  const q = veilCanvas.getContext('2d');
  q.globalAlpha = 1;
  q.clearRect(0, 0, w, h);
  for (const [r, gr, b, a] of tints) {
    q.fillStyle = `rgba(${r}, ${gr}, ${b}, ${a.toFixed(3)})`;
    q.fillRect(0, 0, w, h);
  }
  if (hasHaze) {
    q.globalAlpha = strength;
    q.drawImage(hazeCanvas, 0, 0);
    q.globalAlpha = 1;
  }
  applyMapEnvelope(q, w, h, view.ox * k, view.oy * k, view.worldW, view.worldH, sc);
  return { c: veilCanvas, k };
}

function paintHaze(view, block, ...rest) {
  const { c, k } = smallHaze(view, ...rest);
  const ww = Math.ceil(view.width / block);
  const wh = Math.ceil(view.height / block);
  if (!kept.c) kept.c = document.createElement('canvas');
  if (kept.c.width !== ww || kept.c.height !== wh) { kept.c.width = ww; kept.c.height = wh; }
  const l = kept.c.getContext('2d');
  l.globalCompositeOperation = 'copy';
  l.imageSmoothingEnabled = true;
  l.imageSmoothingQuality = 'low';
  l.drawImage(c, 0, 0, c.width / k / block, c.height / k / block);
}

// ---------------------------------------------------------------------------------------------------------------------
// The plugin
// ---------------------------------------------------------------------------------------------------------------------

const GLINT_COUNT = 150;
const GLINTS = Array.from({ length: GLINT_COUNT }, (_, i) => ({
  u: 0.30 + rnd(i, 1, 31) * 0.68,
  v: 0.16 + rnd(i, 2, 31) * 0.78,
  period: 2.6 + rnd(i, 3, 31) * 3.4,
  phase: rnd(i, 4, 31),
  len: 5 + rnd(i, 5, 31) * 9,
}));

const RAIN_RGB = { day: '222, 236, 250', sunset: '244, 222, 226', night: '168, 194, 232' };
const RING_RGB = { day: '236, 246, 255', sunset: '255, 232, 226', night: '176, 204, 240' };
const FLAKE_RGB = { day: '255, 255, 255', sunset: '255, 240, 236', night: '206, 220, 244' };
const GLOOM = { day: [62, 78, 102], sunset: [70, 58, 88], night: [8, 14, 30] };
const HAZE = { day: [222, 231, 240], sunset: [236, 204, 194], night: [96, 116, 152] };

const PETAL_RGB = ['255, 238, 244', '252, 206, 224', '246, 176, 204'];
const LEAF_RGB = ['236, 184, 52', '222, 134, 40', '194, 92, 38', '176, 56, 40', '204, 164, 66'];

const RING_MOST = 56;                  // the widest ring, in pixels from its middle to its rim
let ringSheet = null;

/** Rings of every size from 1 to RING_MOST pixels, painted once on one sheet: a ring on the lake is then a small copy. */
function ringsFor(mode, lineWidth) {
  const key = `${mode}|${lineWidth}`;
  if (ringSheet && ringSheet.key === key) return ringSheet;
  const c = document.createElement('canvas');
  const at = [];
  let x = 0;
  let y = 0;
  let row = 0;
  for (let r = RING_MOST; r >= 1; r--) {                                // the tallest first, row by row
    const w = 2 * (r + Math.ceil(lineWidth) + 1);
    const h = 2 * (Math.ceil(r / 2) + Math.ceil(lineWidth) + 1);
    if (x + w > 1024) { x = 0; y += row; row = 0; }
    at[r] = { x, y, w, h };
    x += w;
    row = Math.max(row, h);
  }
  c.width = 1024;
  c.height = y + row;
  const g = c.getContext('2d');
  g.strokeStyle = `rgb(${RING_RGB[mode]})`;
  g.lineWidth = lineWidth;
  for (let r = 1; r <= RING_MOST; r++) {
    const q = at[r];
    g.beginPath();
    g.ellipse(q.x + q.w / 2, q.y + q.h / 2, r, r * 0.5, 0, 0, Math.PI * 2);
    g.stroke();
  }
  ringSheet = { key, c, at };
  return ringSheet;
}

export function createWeatherPlugin() {
  let counts = { weatherParticles: 0, weatherRipples: 0 };

  function drawRain(g, view, tSec, mode, windKmh, intensity, surfaceAt) {
    const slant = 0.07 + Math.min(0.26, windKmh * 0.0085);
    const perCell = 2 + Math.round(2.2 * intensity);
    const { scale, ox, oy, dpr } = view;
    const zoomed = clamp01((view.cssZoom - 0.12) / 0.5);
    const rings = [];
    let n = 0;
    for (const [level, weight] of cellLevels(view.cssZoom)) {
      if (weight < 0.03) continue;
      const near = (2 ** level) * view.cssZoom / CELL_CSS;       // 0.5 .. 4: larger cells fall faster and look closer
      const wide = dpr * (0.72 + 0.26 * near);
      g.fillStyle = `rgba(${RAIN_RGB[mode]}, ${((mode === 'night' ? 0.30 : 0.42) * weight * (0.7 + 0.3 * intensity)).toFixed(3)})`;
      // all streaks fall along one slant: upright rectangles in a slanted picture, far quicker to paint than lines
      g.save();
      g.transform(1, 0, slant, 1, 0, 0);
      eachParticle(view, level, perCell, 4241, tSec, 0.52, 0.46, 1.7, slant, (lx, ly, up, since, own, size, id) => {
        n++;
        if (up > 0) {
          const env = mapEnvelopeAt(lx / view.worldW, ly / view.worldH);
          if (env < 0.03) return;
          const h = up * size * 1.7;
          const len = size * (0.085 + 0.05 * own);
          const x = ox + (lx - slant * h) * scale;
          const y = oy + (ly - h) * scale;
          // the streak ends at the ground instead of sinking into it
          const l = Math.min(len, size * 1.7 - h) * scale;
          if (y < 0 || y - l > view.height || x < -wide || x - slant * l > view.width + wide) return;
          if (env < 0.98) {
            g.globalAlpha = env;
            g.fillRect(x - slant * y - wide / 2, y - l, wide, l);
            g.globalAlpha = 1;
          } else {
            g.fillRect(x - slant * y - wide / 2, y - l, wide, l);
          }
        } else if (zoomed > 0) rings.push(lx, ly, since / 0.46, own, weight, id);
      });
      g.restore();
    }
    // where they land
    let ripples = 0;
    const zoomR = dpr * Math.min(2.4, 0.55 + view.cssZoom * 1.05);
    const sheet = rings.length ? ringsFor(mode, Math.max(1, dpr * 0.9)) : null;
    const dark = mode === 'night' ? 0.7 : 1;
    g.fillStyle = `rgb(${RING_RGB[mode]})`;
    for (let i = 0; i < rings.length; i += 6) {
      const x = ox + rings[i] * scale;
      const y = oy + rings[i + 1] * scale;
      if (x < -20 || y < -20 || x > view.width + 20 || y > view.height + 20) continue;
      const age = rings[i + 2];
      const code = surfaceAt(rings[i] / view.worldW, rings[i + 1] / view.worldH);
      if (code === 0) continue;
      const a = (1 - age) * rings[i + 4] * zoomed;
      const water = code === LAKE || code === BROOK || code === POOL;
      const hard = code === 5 || code === 6 || code === 7 || code === 11 || code === 41 || code === 13 || code === 43;
      if (water || (hard && code !== 41)) {
        const r = (water ? 1.4 + age * 6.2 : 0.8 + age * 3.4) * (0.7 + 0.6 * rings[i + 3]) * zoomR;
        const q = sheet.at[Math.max(1, Math.min(RING_MOST, Math.round(r)))];
        g.globalAlpha = a * (water ? 0.62 : 0.46) * dark;
        g.drawImage(sheet.c, q.x, q.y, q.w, q.h, Math.round(x) - q.w / 2, Math.round(y) - q.h / 2, q.w, q.h);
        ripples++;
      }
      if (hard && age < 0.55) {
        // two or three droplets jump up and fall back
        const q = age / 0.55;
        const hop = (q - q * q) * 4 * 3.1 * zoomR;
        const d = Math.max(1, dpr * 0.9);
        g.globalAlpha = a * 0.8 * dark;
        for (let k = 0; k < 3; k++) {
          const dir = (k - 1) + (rnd(rings[i + 5], k, 3) - 0.5) * 0.7;
          g.fillRect(x + dir * q * 3.4 * zoomR - d / 2, y - hop * (0.6 + 0.6 * rnd(rings[i + 5], k, 4)) - d / 2, d, d);
        }
      }
    }
    g.globalAlpha = 1;
    counts = { weatherParticles: n, weatherRipples: ripples };
  }

  function drawSnow(g, view, tSec, mode, windKmh, intensity, surfaceAt) {
    const slant = 0.16 + Math.min(0.5, windKmh * 0.014);
    const perCell = 4 + Math.round(4 * intensity);
    const { scale, ox, oy, dpr } = view;
    const REST = 0.9;
    let n = 0;
    for (const [level, weight] of cellLevels(view.cssZoom)) {
      if (weight < 0.03) continue;
      const near = (2 ** level) * view.cssZoom / CELL_CSS;
      const size0 = dpr * (0.95 + 0.42 * near);
      g.fillStyle = `rgb(${FLAKE_RGB[mode]})`;
      eachParticle(view, level, perCell, 977, tSec, 5.6, REST, 1.15, slant, (lx, ly, up, since, own, size) => {
        n++;
        const h = up * size * 1.15;
        // a gentle curl of its own that dies out before the flake touches down
        const curl = Math.sin(up * 9 + own * 40) * size * 0.022 * Math.min(1, up * 3);
        const x = ox + (lx - slant * h + curl) * scale;
        const y = oy + (ly - h) * scale;
        if (x < -6 || y < -6 || x > view.width + 6 || y > view.height + 6) return;
        const env = mapEnvelopeAt(lx / view.worldW, ly / view.worldH);
        if (env < 0.03) return;
        let a = weight * (0.72 + 0.28 * own) * env;
        if (up > 0) a *= Math.min(1, (1 - up) * 9);
        else {
          const code = surfaceAt(lx / view.worldW, ly / view.worldH);
          if (code === LAKE || code === BROOK || code === 0) return;
          a *= 1 - since / REST;
        }
        if (a < 0.03) return;
        g.globalAlpha = a * (mode === 'night' ? 0.86 : 0.95);
        const d = size0 * (0.7 + 0.75 * own);
        if (d < 2.4 * dpr) g.fillRect(x - d / 2, y - d / 2, d, d);
        else {
          // larger flakes: a small rounded cross
          const e = d * 0.56;
          g.fillRect(x - d / 2, y - e / 2, d, e);
          g.fillRect(x - e / 2, y - d / 2, e, d);
        }
      });
    }
    g.globalAlpha = 1;
    counts = { weatherParticles: n, weatherRipples: 0 };
  }

  /** Petals and leaves come off real trees: they start at a crown and sail down beside it. */
  function drawFalling(g, view, tSec, mode, windKmh, blossom, amount, surfaceAt) {
    if (view.cssZoom < 0.3) return;
    const show = smooth(0.3, 0.6, view.cssZoom);
    const level = 8;                                                 // 28 m
    const slant = 0.5 + Math.min(0.9, windKmh * 0.03);
    const { scale, ox, oy, dpr } = view;
    const dim = mode === 'night' ? 0.5 : 0.95;
    let n = 0;
    eachParticle(view, level, 9, blossom ? 3301 : 5501, tSec, blossom ? 7 : 6, 1.6, 0.3, slant, (lx, ly, up, since, own, size, id) => {
      if (rnd(id, 1, 41) > amount) return;
      const rise = size * 0.3;
      const code = surfaceAt((lx - slant * rise) / view.worldW, (ly - rise) / view.worldH);
      const tree = code - 20;
      if (code < 20 || code >= 30 || (blossom ? tree !== 5 : (tree === 1 || tree === 4))) return;
      n++;
      const h = up * rise;
      const swing = Math.sin(up * 11 + own * 30) * 5 * Math.min(1, up * 3);
      const x = ox + (lx - slant * h + swing) * scale;
      const y = oy + (ly - h) * scale;
      const turn = Math.abs(Math.cos(up * 16 + own * 20));
      const w = Math.max(dpr, (blossom ? 1.5 : 2.3) * scale) * (0.45 + 0.55 * turn);
      const ht = Math.max(dpr, (blossom ? 1.2 : 1.8) * scale);
      const a = show * dim * (up > 0 ? Math.min(1, (1 - up) * 8) : 1 - since / 1.6);
      const tones = blossom ? PETAL_RGB : LEAF_RGB;
      g.fillStyle = `rgba(${tones[Math.floor(own * 0.999 * tones.length)]}, ${a.toFixed(3)})`;
      g.fillRect(x - w / 2, y - ht / 2, w, ht);
    });
    counts.weatherParticles += n;
  }

  const veil = createVeil();

  return {
    id: 'weather_fx',
    name: 'Live Kilchberg Weather Effects (Fog, Snow, Rain, Clouds & Sun)',
    category: 'atmosphere',
    layers: ['water_fx', 'overlay'],
    priority: 60,
    enabledByDefault: true,

    init() {
      counts = { weatherParticles: 0, weatherRipples: 0 };
    },

    /** The clouds are painted in the course of `getDrawables`. */
    prepare(ctx) { if (ctx.cam) this.getDrawables(ctx.cam, ctx); },

    getDrawables(cam, ctx) {
      counts = { weatherParticles: 0, weatherRipples: 0 };
      const weather = ctx && ctx.weather;
      if (!weather || !weather.condition || !cam) return [];
      const condition = weather.condition;
      const wetness = Number.isFinite(weather.wetness) ? weather.wetness : 0;
      // The plain summer day of a fixed time (?t=) stays exactly as painted
      if (condition === 'sunny' && weather.source === 'deterministic' && (weather.season || 'summer') === 'summer' && wetness <= 0.05) { if (ctx.shared) ctx.shared.cloudsReady = true; return []; }

      const rawMode = (ctx.time && ctx.time.mode) || ctx.mode;
      const mode = rawMode === 'night' || rawMode === 'sunset' ? rawMode : 'day';
      const tSec = ctx.time && Number.isFinite(ctx.time.tSec) ? ctx.time.tSec : (Number.isFinite(ctx.tSec) ? ctx.tSec : 0);
      const windKmh = Number.isFinite(weather.windSpeedKmh) ? Math.min(60, weather.windSpeedKmh) : 10;
      const intensity = Number.isFinite(weather.precipIntensity) ? clamp01(weather.precipIntensity) : 0.75;
      const cover = Number.isFinite(weather.cloudCoverPct) ? clamp01(weather.cloudCoverPct / 100) : 0.3;
      const doy = dayOfYear(weather, ctx.clock);
      const depthMgr = ctx.depthMgr || null;
      const ready = !!(depthMgr && depthMgr.surfaceAt && depthMgr.isWaterMaskReady && depthMgr.isWaterMaskReady());
      const surfaceAt = ready ? depthMgr.surfaceAt : () => 1;
      const view = viewOf(cam, ctx);
      const afresh = Number.isFinite(ctx.fixedAnimTime);
      const wetSky = condition === 'rain' || condition === 'snow';
      const drawables = [];

      // --- glints on the lake --------------------------------------------------------------------------------------
      const cold = doy <= 62 || doy >= 336;
      if (ready && view.cssZoom >= 0.2 && !wetSky && condition !== 'fog' && (cold || (condition === 'sunny' && mode !== 'night'))) {
        drawables.push({
          layer: 'water_fx',
          sortY: 2,
          draw(g) {
            g.save();
            const rgb = mode === 'night' ? '164, 206, 240' : (mode === 'sunset' ? '255, 226, 196' : '236, 248, 255');
            const strength = (mode === 'night' ? 0.24 : 0.42) * smooth(0.2, 0.5, view.cssZoom);
            for (const s of GLINTS) {
              if (surfaceAt(s.u, s.v) !== LAKE) continue;
              const x = view.ox + s.u * view.worldW * view.scale;
              const y = view.oy + s.v * view.worldH * view.scale;
              if (x < -20 || y < -8 || x > view.width + 20 || y > view.height + 8) continue;
              const pulse = Math.sin(wrap(tSec / s.period + s.phase, 1) * Math.PI);
              const a = smooth(0.55, 1, pulse) * strength;
              if (a < 0.02) continue;
              const w = s.len * view.scale * (0.6 + 0.4 * pulse);
              g.fillStyle = `rgba(${rgb}, ${a.toFixed(3)})`;
              g.fillRect(x - w / 2, y, w, Math.max(1, view.scale * 0.8));
            }
            g.restore();
          },
        });
      }

      // --- everything above the ground -----------------------------------------------------------------------------
      const veiled = condition !== 'fog';                               // fog has its own banks
      const near = smooth(0.13, 0.36, view.cssZoom);                    // from close by one is below the clouds: only their shadow is left
      const grey = condition === 'rain' || (condition === 'cloudy' && cover > 0.9);
      const ripe = veiled && veil.paint(tSec, grey ? `${mode}Grey` : mode, openSky(cover), afresh);
      if (ctx.shared) ctx.shared.cloudsReady = ripe || !veiled;         // the loading bar waits for them
      drawables.push({
        layer: 'overlay',
        sortY: 100,
        draw(g) {
          g.save();
          g.imageSmoothingEnabled = true;
          g.imageSmoothingQuality = 'medium';

          const gloom = condition === 'rain' ? 0.20 + 0.08 * intensity : (condition === 'cloudy' ? 0.13 : (condition === 'snow' ? 0.07 : (condition === 'fog' ? 0.10 : 0)));
          const tints = gloom > 0 ? [[...GLOOM[mode], gloom]] : [];

          // The clouds, the haze of rain and snow and the gloom of a grey day share one large picture: covering the whole view is dear on large screens
          const mist = ripe ? (mode === 'night' ? 0.55 : 0.74) * (1 - near) : 0;
          const shade = !ripe || mode === 'night' || wetSky ? 0 : (condition === 'cloudy' ? 0.17 : 0.22) * (mode === 'sunset' ? 0.75 : 1) * Math.max(near, smooth(0.2, 0.4, cover));      // a few thin wisps cast none that shows from far up
          const strength = wetSky ? (condition === 'rain' ? 0.24 : 0.30) * (0.6 + 0.4 * intensity) : 0;
          const tex = wetSky && fogTexture(); const land = wetSky && (fogGround(surfaceAt, ready) || painted.get('ground0'));
          const together = mist > 0.004 && tints.length > 0 && (!wetSky || (tex && land));
          const under = !together ? null : {
            key: `${mode}${condition}${gloom.toFixed(2)}${strength.toFixed(2)}${ready}`,
            paint(q, wide, block) {
              if (wetSky) {
                const { c, k } = smallHaze(wide, tex, land, tSec, windKmh, strength, HAZE[mode], tints);
                q.drawImage(c, 0, 0, c.width / k / block, c.height / k / block);
              } else for (const [r, gr, b, a] of tints) { q.fillStyle = `rgba(${r}, ${gr}, ${b}, ${a.toFixed(3)})`; q.fillRect(0, 0, wide.width / block + 1, wide.height / block + 1); }
            },
          };

          if (ripe) veil.draw(g, view, tSec, windKmh, mist, shade, afresh, under);
          if (under) { /* it is laid down already */ } else if (condition === 'fog') {
            const far = Number.isFinite(weather.visibilityM) ? weather.visibilityM : 350;
            const dense = Math.max(0.45, Math.min(1, 1 - (far - 200) / 1400));
            tints.push([...HAZE[mode], 0.20 * dense]);
            drawHaze(g, view, tSec, windKmh, 0.86 * dense, HAZE[mode], surfaceAt, ready, tints, afresh);
          } else if (wetSky) {
            drawHaze(g, view, tSec, windKmh, strength, HAZE[mode], surfaceAt, ready, tints, afresh);
          } else if (tints.length) {
            drawHaze(g, view, tSec, windKmh, 0, HAZE[mode], surfaceAt, ready, tints, afresh);
          }

          if (condition === 'rain') drawRain(g, view, tSec, mode, windKmh, intensity, surfaceAt);
          else if (condition === 'snow') drawSnow(g, view, tSec, mode, windKmh, intensity, surfaceAt);
          if (!wetSky && doy >= 92 && doy <= 134) drawFalling(g, view, tSec, mode, windKmh, true, 0.9, surfaceAt);
          else if (condition !== 'snow' && doy >= 276 && doy <= 334) {
            drawFalling(g, view, tSec, mode, windKmh, false, 0.12 + 0.5 * smooth(280, 306, doy) * (1 - smooth(322, 336, doy)), surfaceAt);
          }

          g.restore();
        },
      });
      return drawables;
    },

    getLivingCounts() {
      return { ...counts };
    },
  };
}

export const weatherPlugin = createWeatherPlugin();
export default weatherPlugin;
