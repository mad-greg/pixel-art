/**
 * The clouds above the model: a thin veil of mist, through which the houses still show.
 *
 * One large sheet of mist lies over the whole country around the model and repeats without a seam. It drifts with the wind.
 * The mist itself is the sum of three slow fields that slide over each other, so patches form, change their shape and
 * dissolve. How dense it is follows the weather and besides goes up and down over the minutes. The sheet is painted a few rows
 * at a time, all the time; between two rounds the mist hardly changes, so nothing jumps. Its shadow is the same sheet, small.
 */

import { patience } from './solid.js?v=33.14';

const TEXEL = 16;                               // world pixels for one point of the sheet
const W = 2048;
const H = 896;                                  // so the sheet repeats after 32768 × 14336 world pixels
const SHADE = 4;                                // the shadow is so many times smaller
const LIFT = [700, 350];                        // from the mist to its shadow, world pixels
const RIM = 96;                                 // the picture laid down is so many pixels larger on every side
const CELL = 16;                                // the sheet notes in cells of so many by eight points where there is mist at all
const PIECE = 32;                               // and only pieces of the picture with something in them are copied
const ROUND = 5;                                // seconds for painting the whole sheet once
const TONES = {
  day: [[146, 168, 204], [214, 227, 243], [255, 255, 252]],
  sunset: [[128, 106, 156], [232, 168, 158], [255, 226, 190]],
  night: [[34, 46, 80], [74, 92, 136], [128, 148, 194]],
  dayGrey: [[122, 138, 160], [176, 188, 204], [220, 226, 234]],
  sunsetGrey: [[108, 94, 126], [178, 146, 158], [222, 192, 186]],
  nightGrey: [[28, 36, 60], [54, 66, 98], [88, 102, 136]],
};
const SHADOW = 'rgb(18, 26, 52)';

const DEFAULT_WORLD_W = 27971;
const DEFAULT_WORLD_H = 12293;
const KILCHBERG_POLY = [
  [0.018, 0.345], [0.140, 0.240], [0.320, 0.130], [0.505, 0.062],
  [0.610, 0.044], [0.750, 0.060], [0.880, 0.175], [0.955, 0.260],
  [0.988, 0.455], [0.985, 0.528], [0.335, 0.948], [0.270, 0.785],
  [0.170, 0.530], [0.055, 0.495],
];
const ENV_W = 220;
const ENV_H = 96;
let envLut = null;
let envCanvas = null;

const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrap = (x, n) => { const r = x % n; return r < 0 ? r + n : r; };

function insideKilchbergPoly(u, v) {
  let inside = false;
  for (let i = 0, j = KILCHBERG_POLY.length - 1; i < KILCHBERG_POLY.length; j = i++) {
    const xi = KILCHBERG_POLY[i][0]; const yi = KILCHBERG_POLY[i][1];
    const xj = KILCHBERG_POLY[j][0]; const yj = KILCHBERG_POLY[j][1];
    if (((yi > v) !== (yj > v)) && (u < ((xj - xi) * (v - yi)) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

function distOutsideKilchbergPx(u, v) {
  if (insideKilchbergPoly(u, v)) return 0;
  const px = u * DEFAULT_WORLD_W; const py = v * DEFAULT_WORLD_H;
  let bestSq = Infinity;
  for (let i = 0, j = KILCHBERG_POLY.length - 1; i < KILCHBERG_POLY.length; j = i++) {
    const ax = KILCHBERG_POLY[j][0] * DEFAULT_WORLD_W; const ay = KILCHBERG_POLY[j][1] * DEFAULT_WORLD_H;
    const bx = KILCHBERG_POLY[i][0] * DEFAULT_WORLD_W; const by = KILCHBERG_POLY[i][1] * DEFAULT_WORLD_H;
    const dx = bx - ax; const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? clamp01(((px - ax) * dx + (py - ay) * dy) / lenSq) : 0;
    const ox = px - (ax + t * dx); const oy = py - (ay + t * dy);
    const dSq = ox * ox + oy * oy;
    if (dSq < bestSq) bestSq = dSq;
  }
  return Math.sqrt(bestSq);
}

function getEnvLut() {
  if (envLut) return envLut;
  envLut = new Uint8Array(ENV_W * ENV_H);
  for (let y = 0; y < ENV_H; y++) {
    const v = ((y + 0.5) / ENV_H) * 3 - 1;
    for (let x = 0; x < ENV_W; x++) {
      const u = ((x + 0.5) / ENV_W) * 3 - 1;
      const d = distOutsideKilchbergPx(u, v);
      const a = d <= 320 ? 1 : (d >= 3550 ? 0 : Math.pow(1 - smooth(320, 3550, d), 1.38));
      envLut[y * ENV_W + x] = Math.round(a * 255);
    }
  }
  return envLut;
}

function getEnvCanvas() {
  if (envCanvas) return envCanvas;
  if (typeof document === 'undefined') return null;
  const lut = getEnvLut();
  const c = document.createElement('canvas');
  c.width = ENV_W;
  c.height = ENV_H;
  const g = c.getContext('2d');
  if (!g) return null;
  const img = g.createImageData(ENV_W, ENV_H);
  const d = img.data;
  for (let i = 0; i < lut.length; i++) {
    const o = i * 4;
    d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = lut[i];
  }
  g.putImageData(img, 0, 0);
  envCanvas = c;
  return envCanvas;
}

/** Smooth 0..1 envelope over normalized world coordinates (1 inside Kilchberg, 0 beyond the dark rim). */
export function mapEnvelopeAt(u, v) {
  if (u <= -1 || u >= 2 || v <= -1 || v >= 2) return 0;
  const lut = getEnvLut();
  const fx = ((u + 1) / 3) * ENV_W - 0.5;
  const fy = ((v + 1) / 3) * ENV_H - 0.5;
  const x0 = Math.max(0, Math.min(ENV_W - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(ENV_H - 1, Math.floor(fy)));
  const x1 = Math.min(ENV_W - 1, x0 + 1);
  const y1 = Math.min(ENV_H - 1, y0 + 1);
  const tx = clamp01(fx - x0);
  const ty = clamp01(fy - y0);
  const a00 = lut[y0 * ENV_W + x0];
  const a10 = lut[y0 * ENV_W + x1];
  const a01 = lut[y1 * ENV_W + x0];
  const a11 = lut[y1 * ENV_W + x1];
  const top = a00 + (a10 - a00) * tx;
  const bot = a01 + (a11 - a01) * tx;
  return (top + (bot - top) * ty) / 255;
}

/** Masks a canvas with the Kilchberg + near-surroundings fade-to-black envelope. */
export function applyMapEnvelope(q, w, h, ox, oy, worldW = DEFAULT_WORLD_W, worldH = DEFAULT_WORLD_H, scale = 1) {
  const gw = worldW * scale;
  const gh = worldH * scale;
  if (gw <= 0 || gh <= 0) return;
  const u0 = -ox / gw;
  const v0 = -oy / gh;
  const u1 = (w - ox) / gw;
  const v1 = (h - oy) / gh;
  if (u0 >= 0.22 && u1 <= 0.85 && v0 >= 0.26 && v1 <= 0.66) return;
  const mask = getEnvCanvas();
  if (!mask) return;
  const dx = ox - gw;
  const dy = oy - gh;
  const dw = gw * 3;
  const dh = gh * 3;
  q.save();
  q.globalAlpha = 1;
  q.imageSmoothingEnabled = true;
  q.imageSmoothingQuality = 'medium';
  q.globalCompositeOperation = 'destination-in';
  q.drawImage(mask, dx, dy, dw, dh);
  q.globalCompositeOperation = 'source-over';
  if (dy > 0) q.clearRect(0, 0, w, Math.min(h, Math.ceil(dy)));
  if (dy + dh < h) q.clearRect(0, Math.max(0, Math.floor(dy + dh)), w, h - Math.max(0, Math.floor(dy + dh)));
  if (dx > 0) q.clearRect(0, 0, Math.min(w, Math.ceil(dx)), h);
  if (dx + dw < w) q.clearRect(Math.max(0, Math.floor(dx + dw)), 0, w - Math.max(0, Math.floor(dx + dw)), h);
  q.restore();
}

/** Even soft noise that repeats after `nx` × `ny` cells, about -0.7..0.7. */
function lattice(nx, ny, seed) {
  const dir = new Float32Array(nx * ny * 2);
  for (let i = 0; i < nx * ny; i++) {
    let h = Math.imul(i + 1, 374761393) ^ Math.imul(seed, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 2246822519);
    const a = (((h ^ (h >>> 14)) >>> 0) / 4294967296) * Math.PI * 2;
    dir[i * 2] = Math.cos(a); dir[i * 2 + 1] = Math.sin(a);
  }
  return (x, y) => {
    const fx = Math.floor(x); const fy = Math.floor(y); const u = x - fx; const v = y - fy;
    const i = ((fx % nx) + nx) % nx; const j = ((fy % ny) + ny) % ny; const i1 = i + 1 === nx ? 0 : i + 1; const j1 = j + 1 === ny ? 0 : j + 1;
    const a = (j * nx + i) * 2; const b = (j * nx + i1) * 2; const c = (j1 * nx + i) * 2; const d = (j1 * nx + i1) * 2;
    const s = u * u * u * (u * (u * 6 - 15) + 10); const t = v * v * v * (v * (v * 6 - 15) + 10);
    const p = dir[a] * u + dir[a + 1] * v; const q = dir[b] * (u - 1) + dir[b + 1] * v;
    const r = dir[c] * u + dir[c + 1] * (v - 1); const w = dir[d] * (u - 1) + dir[d + 1] * (v - 1);
    return p + (q - p) * s + (r + (w - r) * s - p - (q - p) * s) * t;
  };
}

/** Goes on with a long work for a few milliseconds of this picture; gives back how far it got. */
function bit(from, to, step, whole, ms = 2.5) {
  const t = performance.now(); let i = from;
  while (i < to && (whole || performance.now() - t < patience(ms))) step(i++);
  return i;
}

/** The two fields everything is made of: large soft banks, and fine curled threads. Worked out coarsely, then filled in between. */
const field = { row: 0, bank: null, fine: null, make: null, done: false };
function fields(whole) {
  if (field.done) return true;
  if (!whole && helper && performance.now() - helper.since < 12000) return false;      // it is being worked out in the background
  if (!field.make) {
    field.bank = new Float32Array(W * H); field.fine = new Float32Array(W * H);
    const waves = (list, seed) => list.map(([n, k], i) => [lattice(n, (n * 7) / 8, seed + i), W / n, H / ((n * 7) / 8), k]);
    const big = waves([[8, 1], [16, 0.56], [32, 0.30]], 11); const small = waves([[32, 0.30], [64, 0.22], [128, 0.13], [256, 0.08]], 31);
    const curl = [lattice(16, 14, 51), lattice(16, 14, 52)];
    const sum = (list, x, y) => { let s = 0; for (const [f, cw, ch, k] of list) s += f(x / cw, y / ch) * k; return s * 3.6; };
    const parts = [
      { step: 8, to: field.bank, at: (x, y) => sum(big, x, y) },
      { step: 2, to: field.fine, at: (x, y) => sum(small, x + curl[0](x / 128, y / 64) * 52, y + curl[1](x / 128, y / 64) * 26) },
    ];
    for (const p of parts) { p.w = W / p.step; p.h = H / p.step; p.raw = new Float32Array(p.w * p.h); }
    // first the coarse values, row by row, then the rows of the sheet between them
    const jobs = []; for (const p of parts) { for (let y = 0; y < p.h; y++) jobs.push([p, y, true]); for (let y = 0; y < H; y++) jobs.push([p, y, false]); }
    field.rows = jobs.length;
    const turn = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));     // a smooth curve through four values
    const line = new Float32Array(W);
    field.make = (n) => {
      const [p, y, coarse] = jobs[n]; const { w, h, step, raw, to } = p;
      if (coarse) { for (let x = 0; x < w; x++) raw[y * w + x] = p.at(x * step, y * step); return; }
      const j = Math.floor(y / step); const t = y / step - j; const at = [-1, 0, 1, 2].map((d) => (((j + d) + h) % h) * w);
      for (let x = 0; x < w; x++) line[x] = turn(raw[at[0] + x], raw[at[1] + x], raw[at[2] + x], raw[at[3] + x], t);
      for (let x = 0; x < W; x++) { const i = (x / step) | 0; const u = x / step - i; to[y * W + x] = turn(line[(i - 1 + w) % w], line[i], line[(i + 1) % w], line[(i + 2) % w], u); }
    };
  }
  field.row = bit(field.row, field.rows, field.make, whole);
  field.done = field.row >= field.rows;
  return field.done;
}

/** The fields are worked out in the background from the moment the page opens; this same file runs there. Without that they are made between the pictures. */
let helper = null;
const inBackground = typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope;
if (inBackground) {
  fields(true);
  globalThis.postMessage({ bank: field.bank, fine: field.fine }, [field.bank.buffer, field.fine.buffer]);
  globalThis.close();
} else if (typeof document !== 'undefined' && typeof Worker !== 'undefined') {
  try {
    const w = new Worker(import.meta.url, { type: 'module' });
    helper = { since: performance.now() };
    w.onmessage = (e) => { if (!field.done) Object.assign(field, { bank: e.data.bank, fine: e.data.fine, done: true }); helper = null; };
    w.onerror = () => { helper = null; };
  } catch { helper = null; }
}

/** Rows y0 to y1 of the mist at the time `t` into `px`. `open`: how much of the sky stays free (about -0.2 closed, 1.1 clear). */
function rows(px, y0, y1, t, open, tone, full = null) {
  const { bank, fine } = field; const [low, mid, lit] = TONES[tone];
  const n = W + 2; const a = new Float32Array(n); const b = new Float32Array(n); const c = new Float32Array(n);
  const one = [wrap(t * 0.16, W), wrap(W * 0.47 - t * 0.11, W), wrap(-t * 0.17, W)];       // how far the fields have slid, in points
  const whole = one.map(Math.floor); const part = one.map((v, i) => v - whole[i]);
  const tide = Math.sin(t / 173) * 0.18 + Math.sin(t / 71 + 2) * 0.09;                     // denser and thinner over the minutes
  const height = (out, y) => {
    const r0 = wrap(y, H) * W; const r1 = wrap(y + H / 2, H) * W;
    for (let i = 0; i < n; i++) {
      const x = i - 1 + W; const p = (x + whole[0]) & (W - 1); const q = (x + whole[1]) & (W - 1); const s = (x + whole[2]) & (W - 1);
      const u = bank[r0 + p] * (1 - part[0]) + bank[r0 + ((p + 1) & (W - 1))] * part[0];
      const v = bank[r1 + q] * (1 - part[1]) + bank[r1 + ((q + 1) & (W - 1))] * part[1];
      const w = fine[r0 + s] * (1 - part[2]) + fine[r0 + ((s + 1) & (W - 1))] * part[2];
      out[i] = 0.78 * u + 0.62 * v + w - open - tide;
    }
  };
  const body = (h) => (h <= 0 ? 0 : 15 * Math.sqrt(h) * Math.sqrt(Math.sqrt(h)));
  let above = a; let here = b; let below = c;
  height(above, y0 - 1); height(here, y0);
  let o = 0;
  for (let y = y0; y < y1; y++) {
    height(below, y + 1);
    for (let x = 1; x <= W; x++, o += 4) {
      const h = here[x];
      if (h <= 0.02) { px[o + 3] = 0; continue; }
      const gx = (body(here[x + 1]) - body(here[x - 1])) * 0.42; const gy = (body(below[x]) - body(above[x])) * 0.42;
      const l = clamp01(0.70 + 0.30 * gx + 0.38 * gy - 0.10 * smooth(0.6, 2.2, h));
      const f = l < 0.5 ? l * 2 : l * 2 - 1; const from = l < 0.5 ? low : mid; const to = l < 0.5 ? mid : lit;
      px[o] = from[0] + (to[0] - from[0]) * f; px[o + 1] = from[1] + (to[1] - from[1]) * f; px[o + 2] = from[2] + (to[2] - from[2]) * f;
      const e = h >= 1.5 ? 1 : (h / 1.5) * (h / 1.5) * (3 - (2 * h) / 1.5);
      px[o + 3] = 255 * e * (0.80 + 0.20 * Math.min(1, h / 1.8));
      if (full && px[o + 3] >= 4) { const k = (y >> 3) * (W / CELL) + ((x - 1) / CELL | 0); if (px[o + 3] > full[k]) full[k] = px[o + 3]; }       // less than that nobody sees
    }
    const spare = above; above = here; here = below; below = spare;
  }
}

const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return { c, g: c.getContext('2d') }; };

/** How much sky stays free for this cloud cover (0..1). */
export const openSky = (cover) => 1.12 - 1.35 * clamp01(cover);

export function createVeil() {
  let now = null; let next = null; let blend = 1; let last = 0;      // the sheet shown, the one for a new light or weather, and how far it has come in
  const kept = { c: null, g: null, scale: 1, ox: 0, oy: 0, t: -1e9, look: '', far: 0, up: 0 };
  const start = (tone) => { const s = sheet(W, H); return { ...s, tone, open: null, row: 0, ready: false, at: 0, shade: sheet(W / SHADE, H / SHADE), img: null, full: new Uint8Array(W / CELL * H / 8), dark: null }; };

  function strip(s, y0, y1, t) {
    const n = y1 - y0;
    if (!s.img || s.img.height !== n) s.img = s.g.createImageData(W, n);
    s.full.fill(0, (y0 >> 3) * (W / CELL), (y1 >> 3) * (W / CELL));
    rows(s.img.data, y0, y1, t, s.open, s.tone, s.full);
    s.g.putImageData(s.img, 0, y0);
  }
  function shadow(s) {
    s.dark = s.full.map((a) => (a >= 20 ? a : 0));                    // the shadow is faint: it needs more mist to be seen
    const { g, c } = s.shade;
    g.globalCompositeOperation = 'copy'; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'medium';
    g.drawImage(s.c, 0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = SHADOW; g.fillRect(0, 0, c.width, c.height);
  }
  /** Paints what is due. `whole`: a frozen picture, everything at once. */
  function paint(t, tone, open, whole) {
    if (typeof document === 'undefined' || !fields(whole)) return false;
    if (whole) {
      const key = `${t}|${tone}|${open}`;
      if (!now || now.key !== key) { now = start(tone); now.key = key; now.open = open; strip(now, 0, H, t); shadow(now); now.ready = true; next = null; blend = 1; }
      return true;
    }
    if (!now) { now = start(tone); now.open = open; blend = 0; }
    if (now.tone !== tone && now.ready && (!next || next.tone !== tone)) { next = start(tone); next.open = open; }
    const s = next && !next.ready ? next : !now.ready ? now : null;
    if (s) {                                                         // a new sheet: as fast as the pictures allow
      s.row = bit(s.row, H / 8, (k) => strip(s, k * 8, k * 8 + 8, t), false, s === now ? 7 : 2.5);
      if (s.row >= H / 8) { shadow(s); s.ready = true; s.row = 0; s.at = t; if (s === next) blend = 0; else if (patience(0)) blend = 1; }
    } else {
      const m = next || now; const due = Math.floor((t - m.at) * (H / 8) / ROUND);
      if (due < 0 || due > H / 2) { m.at = t; m.row = 0; } else if (due > m.row) {
        if (m.row === 0) m.open += Math.max(-0.05, Math.min(0.05, open - m.open));         // the weather changes slowly
        strip(m, m.row * 8, m.row * 8 + 8, t); m.row++;
        if (m.row >= H / 8) { shadow(m); m.row = 0; m.at = t; }
      }
    }
    return now.ready;
  }

  /** Notes which pieces of the picture this sheet reaches, with a few points to spare on every side. */
  function mark(used, cols, lines, view, full, x, y) {
    const sc = view.scale * TEXEL / PIECE; const n = W / CELL; const M = 3;
    const x0 = (view.ox + x * view.scale) / PIECE; const y0 = (view.oy + y * view.scale) / PIECE;
    for (let j = Math.floor(-y0 / (H * sc)) - 1; y0 + j * H * sc < lines; j++) {
      for (let i = Math.floor(-x0 / (W * sc)) - 1; x0 + i * W * sc < cols; i++) {
        for (let r = 0, k = 0; r < H / 8; r++) {
          const t = Math.max(0, Math.floor(y0 + (j * H + r * 8 - M) * sc)); const b = Math.min(lines - 1, Math.floor(y0 + (j * H + r * 8 + 8 + M) * sc));
          if (b < 0 || t >= lines) { k += n; continue; }
          for (let q = 0; q < n; q++, k++) {
            if (!full[k]) continue;
            const l = Math.max(0, Math.floor(x0 + (i * W + q * CELL - M) * sc)); const e = Math.min(cols - 1, Math.floor(x0 + (i * W + q * CELL + CELL + M) * sc));
            for (let v = t; v <= b; v++) for (let u = l; u <= e; u++) used[v * cols + u] = 1;
          }
        }
      }
    }
  }

  /** Every run of used pieces in a line, as (column, line, how many). */
  function runs(each) {
    const { used, cols, lines } = kept;
    for (let v = 0; v < lines; v++) for (let u = 0; u < cols; u++) {
      if (!used[v * cols + u]) continue;
      let n = 1; while (u + n < cols && used[v * cols + u + n]) n++;
      each(u, v, n); u += n;
    }
  }

  /** Lays a sheet over the view; it repeats, and its copies meet on whole pixels. */
  function lay(g, view, pic, x, y, alpha) {
    if (alpha < 0.004) return;
    const w = W * TEXEL; const h = H * TEXEL; const sc = view.scale;
    g.globalAlpha = alpha;
    for (let j = Math.floor((view.y0 - y) / h); y + j * h < view.y1; j++) {
      for (let i = Math.floor((view.x0 - x) / w); x + i * w < view.x1; i++) {
        const l = Math.round(view.ox + (x + i * w) * sc); const r = Math.round(view.ox + (x + (i + 1) * w) * sc);
        const t = Math.round(view.oy + (y + j * h) * sc); const b = Math.round(view.oy + (y + (j + 1) * h) * sc);
        g.drawImage(pic, l, t, r - l, b - t);
      }
    }
  }

  return {
    paint,
    /**
     * Mist and shadow in one picture. It is put together twice a second, somewhat larger than the view, and in between drifts on
     * by whole pixels: that is a plain copy, while putting it together is dear on large screens. `afresh`: a frozen picture.
     * `under`: { key, paint(g, view, block) } what else covers the whole view and lies below, such as the haze of rain; it goes into the same picture.
     */
    draw(g, view, t, windKmh, mist, dark, afresh, under = null) {
      if (!now || !now.ready || (mist < 0.004 && dark < 0.004)) return;
      const gone = Math.max(0, Math.min(0.25, t - last)); last = t;       // a new sheet comes in within two seconds
      if (blend < 1) { blend = Math.min(1, blend + gone / (next ? 2 : 0.8)); if (blend >= 1 && next) { now = next; next = null; } }
      const block = view.dpr >= 2 ? 2 : 1; const look = `${view.width}|${view.height}|${mist.toFixed(2)}|${dark.toFixed(2)}|${Math.round(view.worldW || DEFAULT_WORLD_W)}|${Math.round(view.worldH || DEFAULT_WORLD_H)}|${under ? under.key : ''}`;
      let z = view.scale / kept.scale; const far = t * (18 + windKmh * 1.2); const up = -far * 0.16;
      let x = view.ox - kept.ox * z + (far - kept.far) * view.scale; let y = view.oy - kept.oy * z + (up - kept.up) * view.scale;
      if (afresh || kept.look !== look || t < kept.t || t - kept.t > (blend < 1 ? 0.25 : 0.5) || z > 1.25 || z < 0.8 || x > 0 || y > 0
        || x + kept.c.width * block * z < view.width || y + kept.c.height * block * z < view.height) {
        const w = Math.ceil((view.width + 2 * RIM) / block); const h = Math.ceil((view.height + 2 * RIM) / block);
        if (!kept.c) Object.assign(kept, sheet(w, h));
        if (kept.c.width !== w || kept.c.height !== h) { kept.c.width = w; kept.c.height = h; }
        const ox = Math.round(view.ox) + RIM; const oy = Math.round(view.oy) + RIM; const sc = view.scale / block;
        const v = { scale: sc, ox: ox / block, oy: oy / block, x0: -ox / view.scale, y0: -oy / view.scale, x1: (w * block - ox) / view.scale, y1: (h * block - oy) / view.scale };
        const q = kept.g; q.globalAlpha = 1; q.clearRect(0, 0, w, h); q.imageSmoothingEnabled = true; q.imageSmoothingQuality = 'low';
        const m = next && next.ready ? blend : 0; const first = next ? 1 - m : blend;
        kept.cols = Math.ceil(w / PIECE); kept.lines = Math.ceil(h / PIECE); kept.used = new Uint8Array(kept.cols * kept.lines).fill(under ? 1 : 0);
        if (under) under.paint(q, { ...view, ox, oy, width: w * block, height: h * block }, block);
        else
        for (const s of m > 0 ? [now, next] : [now]) {
          if (dark >= 0.004) mark(kept.used, kept.cols, kept.lines, v, s.dark, far + LIFT[0], up + LIFT[1]);
          if (mist >= 0.004) mark(kept.used, kept.cols, kept.lines, v, s.full, far, up);
        }
        q.save(); if (!under) { q.beginPath(); runs((u, l, n) => q.rect(u * PIECE, l * PIECE, n * PIECE, PIECE)); q.clip(); }
        for (const [pic, alpha, dx, dy] of [[(a) => a.shade.c, dark, LIFT[0], LIFT[1]], [(a) => a.c, mist, 0, 0]]) {
          lay(q, v, pic(now), far + dx, up + dy, alpha * first);
          if (m > 0) lay(q, v, pic(next), far + dx, up + dy, alpha * m);
        }
        q.restore();
        applyMapEnvelope(q, w, h, v.ox, v.oy, view.worldW || DEFAULT_WORLD_W, view.worldH || DEFAULT_WORLD_H, v.scale);
        Object.assign(kept, { scale: view.scale, ox, oy, t, look, far, up });
        z = 1; x = view.ox - ox; y = view.oy - oy;
      }
      g.globalAlpha = 1; g.imageSmoothingEnabled = false;
      const f = block * z;
      if (under) {
        g.drawImage(kept.c, Math.round(x), Math.round(y), Math.round(kept.c.width * f), Math.round(kept.c.height * f)); g.imageSmoothingEnabled = true; return;
      }
      runs((u, v, n) => {
        const x0 = u * PIECE; const y0 = v * PIECE; const x1 = Math.min(kept.c.width, x0 + n * PIECE); const y1 = Math.min(kept.c.height, y0 + PIECE);
        const l = Math.round(x + x0 * f); const t0 = Math.round(y + y0 * f); const r = Math.round(x + x1 * f); const b = Math.round(y + y1 * f);
        if (r > 0 && b > 0 && l < view.width && t0 < view.height) g.drawImage(kept.c, x0, y0, x1 - x0, y1 - y0, l, t0, r - l, b - t0);
      });
      g.imageSmoothingEnabled = true;
    },
  };
}

/** For the tests: rows of the sheet without a picture. */
export const VEIL = { W, H };
export function veilRows(px, y0, y1, t, open, tone) { fields(true); rows(px, y0, y1, t, open, tone); }
