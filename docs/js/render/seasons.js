/**
 * Seasons, snow and wet ground, composed per tile from the pictures the renderer painted (v20).
 *
 * The renderer writes every tile three times per light: trees in leaf, bare trees, and bare trees under fresh snow,
 * plus a lossless class tile saying what each pixel shows (surface code in red, a number per tree in green).
 * A "look" is a day of the year with a snow depth and a wetness. Most looks are exactly one picture and are shown as
 * they are; the others are put together here, pixel for pixel, off the main thread:
 *
 *   leaves     every tree flushes and sheds at its own time, so crowns fill and thin out one by one
 *   colour     leaf pixels are multiplied by (colour of the day / colour as painted) per species and tree, which keeps
 *              all baked light and shade and works by day, at sunset and at night
 *   snow       melts in patches: streets first, lawns next, roofs last
 *   wet        darker asphalt with puddles that hold the sky
 *
 * Everything is a pure function of the look and the world position: no Math.random(), no seams between tiles.
 */

const VALID_SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);
const PHASE_KEY_RE = /^p(\d{1,3})w([0-3])$/;

// Representative day of the year for the four season buttons
const SEASON_DEFAULT_DOY = { winter: 20, spring: 115, summer: 196, autumn: 290 };

const WORLD_W = 27971;
const FULL_SNOW = 0.8;          // snow cover from which the fully snowed-in picture is shown
const OVERVIEW_W = 3496;        // size of a composed overview (the painted ones are twice as large)
const OVERVIEW_H = 1536;

const LAKE = 9;
const BROOK = 14;
const LEAF0 = 20;               // 20 + species: leafy crown
const SPRUCE = 1;
const POPLAR = 4;               // evergreen here as well

function clamp01(x) {
  return x <= 0 ? 0 : (x >= 1 ? 1 : x);
}

function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** Normalize a season or a day-of-year key ('spring'|'summer'|'autumn'|'winter'|'p<doy>w<wet>'). */
export function normalizeSeasonSpec(season) {
  if (typeof season !== 'string') return 'summer';
  if (VALID_SEASONS.has(season)) return season;
  const m = PHASE_KEY_RE.exec(season);
  if (!m) return 'summer';
  return `p${Math.max(1, Math.min(366, parseInt(m[1], 10)))}w${m[2]}`;
}

/** Season key -> { key, doy, wetness, wetBucket }. */
export function parseSeasonSpec(season) {
  const key = normalizeSeasonSpec(season);
  const m = PHASE_KEY_RE.exec(key);
  const wetBucket = m ? parseInt(m[2], 10) : 0;
  return { key, doy: m ? parseInt(m[1], 10) : SEASON_DEFAULT_DOY[key], wetness: wetBucket / 3, wetBucket };
}

/** Day of the year (in steps of five) and wetness from the weather and clock snapshots, as a short key. */
export function resolveSeasonKey(weatherSnap, clockSnap) {
  const w = weatherSnap && typeof weatherSnap === 'object' ? weatherSnap : null;
  const c = clockSnap && typeof clockSnap === 'object' ? clockSnap : null;
  const seasonMode = (w && typeof w.seasonMode === 'string') ? w.seasonMode : 'auto';
  const rawWet = (w && Number.isFinite(w.wetness)) ? clamp01(w.wetness) : 0;
  const wetBucket = rawWet > 0.08 ? Math.max(1, Math.min(3, Math.round(rawWet * 3))) : 0;
  if (w && w.source === 'deterministic' && seasonMode === 'auto' && wetBucket === 0) {
    if (((w.season) || (c && c.season) || 'summer') === 'summer') return 'summer';
  }
  if (seasonMode !== 'auto' && VALID_SEASONS.has(seasonMode)) {
    return (seasonMode === 'summer' && wetBucket === 0) ? 'summer' : `p${SEASON_DEFAULT_DOY[seasonMode]}w${wetBucket}`;
  }
  let doy = null;
  if (c && Number.isFinite(c.dayOfYear)) doy = c.dayOfYear;
  else if (w && Number.isFinite(w.dayOfYear)) doy = w.dayOfYear;
  else {
    const s = (w && w.season) || (c && c.season) || 'summer';
    if (s === 'summer' && wetBucket === 0) return 'summer';
    doy = SEASON_DEFAULT_DOY[s] || 196;
  }
  const d = Math.max(1, Math.min(366, Math.round(doy)));
  return `p${d <= 2 ? 1 : Math.min(365, Math.round(d / 5) * 5)}w${wetBucket}`;
}

/** What the year does on a given day: leaves on the trees 0..1, green in the grass 0..1, and whether colours differ from summer. */
export function yearAt(doy) {
  const d = Math.max(1, Math.min(366, Number.isFinite(doy) ? doy : 196));
  return {
    leaf: d < 200 ? clamp01((d - 82) / 28) : 1 - clamp01((d - 303) / 29),
    grass: d < 200 ? smoothstep(66, 104, d) : 1 - smoothstep(316, 346, d),
    tinted: (d > 82 && d < 150) || (d > 250 && d < 334),
  };
}

/** The look of the model for a season key and a snow depth: which painted pictures it needs and how they combine. */
export function resolveLook(seasonKey, snowCover = 0) {
  const spec = parseSeasonSpec(seasonKey);
  const y = yearAt(spec.doy);
  const snow = snowCover > 0.02 ? Math.max(1, Math.round(clamp01(snowCover / FULL_SNOW) * 8)) / 8 : 0;
  const wet = snow >= 0.5 ? 0 : spec.wetBucket;
  const look = { id: '', doy: spec.doy, leaf: y.leaf, grass: y.grass, tinted: y.tinted && y.leaf > 0, snow, wet, sets: [], plain: null };
  if (!wet && !look.tinted) {
    if (y.leaf <= 0 && y.grass <= 0) look.plain = snow === 0 ? '_bare' : (snow === 1 ? '_snow' : null);
    else if (y.leaf >= 1 && snow === 0) look.plain = '';
  }
  if (look.plain !== null) {
    look.sets = [look.plain];
    look.id = look.plain === '' ? 'leaf' : look.plain.slice(1);
    return look;
  }
  const leafy = y.leaf > 0 || y.grass > 0;
  if (leafy) look.sets.push('');
  if (snow < 1 && (y.leaf < 1 || y.grass < 1)) look.sets.push('_bare');
  if (snow > 0) look.sets.push('_snow');
  look.sets.push(leafy ? 'class' : 'class_bare');
  const dayMatters = look.tinted || (leafy && (y.leaf < 1 || y.grass < 1));
  look.id = `${dayMatters ? `d${spec.doy}` : (leafy ? 'leaf' : 'bare')}s${Math.round(snow * 8)}w${wet}`;
  return look;
}

/** Folder name of a picture set for a light ('' -> 'day', '_snow' -> 'day_snow', 'class' stays 'class'). */
export function setName(mode, set) {
  return set.startsWith('class') ? set : `${mode}${set}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Colours of the day
// ---------------------------------------------------------------------------------------------------------------------

// Mean colour of each species as painted by day (measured on the finished tiles)
const PAINTED = [
  [80.4, 121.0, 58.8], [55.6, 96.5, 67.6], [108.0, 143.8, 71.9], [101.9, 131.2, 83.4],
  [58.7, 95.6, 58.8], [98.7, 137.4, 67.6], [89.1, 48.4, 57.4], [88.7, 131.0, 63.7],
];

// Autumn: first day a species turns, days until it is done, and its colours (share of trees up to which each applies)
const AUTUMN = [
  { from: 274, days: 30, to: [[0.4, 186, 124, 46], [0.75, 168, 98, 42], [1, 200, 152, 58]] },     // oak, beech
  null,
  { from: 262, days: 26, to: [[1, 232, 188, 58]] },                                                // birch
  { from: 288, days: 26, to: [[1, 198, 184, 84]] },                                                // willow
  null,
  { from: 266, days: 26, to: [[0.5, 206, 92, 48], [1, 218, 128, 52]] },                            // cherry
  { from: 276, days: 28, to: [[1, 152, 70, 44]] },                                                 // copper beech
  { from: 262, days: 30, to: [[0.45, 230, 176, 50], [0.75, 222, 134, 44], [1, 204, 78, 44]] },     // lime, maple
];

function treeRandom(g, k) {
  const x = Math.sin((g + 1) * (12.9898 + k * 7.13)) * 43758.5453;
  return x - Math.floor(x);
}

/** Per species and tree number: how much of the tree is in leaf, and the factors that turn painted green into today's colour. */
export function buildLeafTable(look) {
  const n = 8 * 256;
  const cover = new Float32Array(n);
  const tint = new Float32Array(n * 3).fill(1);
  const d = look.doy;
  const rising = d < 200;
  for (let sp = 0; sp < 8; sp++) {
    const evergreen = sp === SPRUCE || sp === POPLAR;
    const p = PAINTED[sp];
    for (let g = 0; g < 256; g++) {
      const i = sp * 256 + g;
      const own = treeRandom(g, 0);
      cover[i] = evergreen ? 1 : smoothstep(own * 0.62, own * 0.62 + 0.38, look.leaf);
      if (evergreen || !look.tinted) continue;
      let r = 1;
      let gr = 1;
      let b = 1;
      if (rising) {
        const fresh = 1 - smoothstep(122, 150, d);
        r += 0.24 * fresh; gr += 0.15 * fresh; b -= 0.12 * fresh;
        if (sp === 6) { r = 1 + 0.25 * fresh; gr = 1; b = 1; }
        if (sp === 5) {
          // cherry white, apple pale pink, magnolia pink; each in its own fortnight
          const kind = treeRandom(g, 1);
          const [t0, t1, br, bg, bb] = kind < 0.5 ? [100, 126, 240, 232, 228] : (kind < 0.78 ? [110, 134, 240, 206, 214] : [92, 120, 232, 170, 190]);
          const shift = (treeRandom(g, 2) - 0.5) * 6;
          const bloom = 0.88 * smoothstep(t0 - 6 + shift, t0 + 4 + shift, d) * (1 - smoothstep(t1 - 6 + shift, t1 + 4 + shift, d));
          r += (br / p[0] - r) * bloom; gr += (bg / p[1] - gr) * bloom; b += (bb / p[2] - b) * bloom;
          cover[i] = Math.max(cover[i], bloom);
        }
      } else {
        const a = AUTUMN[sp];
        const start = a.from + (treeRandom(g, 3) - 0.5) * 16;
        const amt = 0.94 * smoothstep(start, start + a.days, d);
        const pick = treeRandom(g, 4);
        let to = a.to[a.to.length - 1];
        for (let q = 0; q < a.to.length; q++) { if (pick <= a.to[q][0]) { to = a.to[q]; break; } }
        const dull = 1 - 0.14 * smoothstep(300, 326, d);
        const bright = dull * (0.93 + 0.14 * treeRandom(g, 5));
        r += (to[1] * bright / p[0] - 1) * amt; gr += (to[2] * bright / p[1] - 1) * amt; b += (to[3] * bright / p[2] - 1) * amt;
      }
      tint[i * 3] = r; tint[i * 3 + 1] = gr; tint[i * 3 + 2] = b;
    }
  }
  return { cover, tint };
}

let noiseTex = null;

/** Soft, repeating 512 x 512 noise with values 0..1 (evenly spread), used for melting snow and puddles. */
function getNoise() {
  if (noiseTex) return noiseTex;
  const n = 512;
  const acc = new Float32Array(n * n);
  let seed = 7;
  for (const [cell, amp] of [[64, 0.45], [32, 0.3], [16, 0.17], [8, 0.08]]) {
    const m = n / cell;
    const g = new Float32Array(m * m);
    for (let i = 0; i < g.length; i++) g[i] = treeRandom(i, seed);
    seed++;
    for (let y = 0; y < n; y++) {
      const fy = y / cell; const y0 = Math.floor(fy) % m; const y1 = (y0 + 1) % m;
      let ty = fy - Math.floor(fy); ty = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < n; x++) {
        const fx = x / cell; const x0 = Math.floor(fx) % m; const x1 = (x0 + 1) % m;
        let tx = fx - Math.floor(fx); tx = tx * tx * (3 - 2 * tx);
        const a = g[y0 * m + x0] + (g[y0 * m + x1] - g[y0 * m + x0]) * tx;
        const b = g[y1 * m + x0] + (g[y1 * m + x1] - g[y1 * m + x0]) * tx;
        acc[y * n + x] += amp * (a + (b - a) * ty);
      }
    }
  }
  // spread evenly over 0..1 through the histogram
  const hist = new Uint32Array(1024);
  for (let i = 0; i < acc.length; i++) hist[Math.min(1023, (acc[i] * 1024) | 0)]++;
  const cdf = new Float32Array(1024);
  let sum = 0;
  for (let i = 0; i < 1024; i++) { sum += hist[i]; cdf[i] = sum / acc.length; }
  noiseTex = new Float32Array(n * n);
  for (let i = 0; i < acc.length; i++) noiseTex[i] = cdf[Math.min(1023, (acc[i] * 1024) | 0)];
  return noiseTex;
}

// Order in which snow leaves the ground: added to the noise before it is compared with the snow depth
function meltBias() {
  const b = new Float32Array(256).fill(0.10);
  b[5] = 0.34; b[6] = 0.26; b[7] = 0.20; b[8] = 0.30;           // streets, pavements, paths, tracks
  b[1] = 0.02; b[10] = 0.02; b[4] = 0.02; b[3] = -0.08;         // lawns, pitches, vines, forest floor
  b[41] = -0.12; b[40] = 0.0;                                     // roofs, hedges
  return b;
}

const SKY = { day: [150, 166, 186], sunset: [214, 150, 132], night: [30, 42, 70] };
const FROST = { day: [226, 233, 243], sunset: [226, 190, 192], night: [74, 92, 132] };

/**
 * Compose one picture in place.
 * px: { leaf, bare, snow } RGBA arrays as far as the look needs them, cls: RGBA class picture, out: RGBA result.
 * x0, y0: world pixel of the first pixel, step: world pixels per picture pixel.
 */
export function composePixels(out, px, cls, w, h, look, mode, x0, y0, step, table) {
  const { leaf, bare, snow } = px;
  const noise = getNoise();
  const melt = meltBias();
  const sky = SKY[mode] || SKY.day;
  const frost = FROST[mode] || FROST.day;
  const wet = look.wet / 3;
  const s = look.snow;
  const partial = s > 0 && s < 1;
  const edge = step > 2 ? 12 : 26;          // how sharply a patch of snow ends
  const litter = (look.tinted && look.doy > 285) ? 0.10 * smoothstep(290, 312, look.doy) * (1 - smoothstep(328, 340, look.doy)) : 0;
  const vineGold = (look.tinted && look.doy > 250) ? smoothstep(272, 296, look.doy) : 0;
  const meadow = look.tinted && look.doy < 200 ? 1 - smoothstep(120, 150, look.doy) : 0;
  const cover = table.cover;
  const tint = table.tint;
  const base = bare || leaf || snow;
  // the noise in two sizes, blended between its points: first down the picture for a whole row, then along it
  const noisy = partial || wet > 0 || litter > 0;
  const FINE = step > 4 ? 0.067 : 0.25; const BROAD = 0.067;
  const f0 = Math.floor(x0 * FINE); const b0 = Math.floor(x0 * BROAD + 37);
  const fine = new Float32Array(noisy ? Math.ceil(w * step * FINE) + 3 : 0); const broad = new Float32Array(noisy ? Math.ceil(w * step * BROAD) + 3 : 0);
  const fillRow = (row, at, from) => {
    const j = Math.floor(at); const t = at - j; const up = (j & 511) << 9; const down = ((j + 1) & 511) << 9;
    for (let q = 0; q < row.length; q++) { const k = (from + q) & 511; const v = noise[up | k]; row[q] = v + (noise[down | k] - v) * t; }
  };
  let i = 0;
  for (let y = 0; y < h; y++) {
    const wy = y0 + y * step;
    if (noisy) { fillRow(fine, wy * FINE, f0); fillRow(broad, wy * BROAD + 91, b0); }
    for (let x = 0; x < w; x++, i += 4) {
      const c = cls[i];
      const wx = x0 + x * step;
      let r; let g; let b;
      const crown = c >= LEAF0 && c < 30;
      let a = 0;
      // 1. the ground (and everything built) under today's grass and shade
      if (crown || !leaf) {
        r = base[i]; g = base[i + 1]; b = base[i + 2];
      } else if (!bare) {
        r = leaf[i]; g = leaf[i + 1]; b = leaf[i + 2];
      } else {
        const k = (c === 1 || c === 10 || c === 3) ? look.grass : look.leaf;
        r = bare[i] + (leaf[i] - bare[i]) * k; g = bare[i + 1] + (leaf[i + 1] - bare[i + 1]) * k; b = bare[i + 2] + (leaf[i + 2] - bare[i + 2]) * k;
      }
      if (meadow > 0 && c === 1) { r *= 1 + 0.07 * meadow; g *= 1 + 0.08 * meadow; b *= 1 - 0.05 * meadow; }
      if (vineGold > 0 && c === 4 && g > r * 0.92) { r *= 1 + 0.85 * vineGold; g *= 1 + 0.16 * vineGold; b *= 1 - 0.25 * vineGold; }
      let n1 = 0;
      if (noisy) {
        const p = wx * FINE - f0; const pi = p | 0; const q = wx * BROAD + 37 - b0; const qi = q | 0;
        n1 = 0.62 * (fine[pi] + (fine[pi + 1] - fine[pi]) * (p - pi)) + 0.38 * (broad[qi] + (broad[qi + 1] - broad[qi]) * (q - qi));
      }
      if (litter > 0 && (c === 1 || c === 3 || c === 5 || c === 6 || c === 7)) {
        // fallen leaves: single leaves close up, their average further away
        const dens = litter * (n1 > 0.45 ? (n1 - 0.45) * 2.6 : 0) * (c === 5 ? 0.5 : 1) * (c === 3 ? 3 : 1);
        let k = dens;
        if (step <= 1) {
          let q = Math.imul((wx | 0) >> 1, 374761393) ^ Math.imul((wy | 0) >> 1, 668265263);
          q = Math.imul(q ^ (q >>> 13), 1274126177);
          k = ((q >>> 8) & 1023) < dens * 1024 ? 0.85 : 0;
        }
        if (k > 0) {
          const l = (r * 0.3 + g * 0.59 + b * 0.11) / 112;
          r += (206 * l - r) * k; g += (138 * l - g) * k; b += (54 * l - b) * k;
        }
      }
      // 2. snow on the ground
      if (s > 0 && c !== 0) {
        let k = 1;
        if (partial) { k = (s * 1.36 - 0.10 - (n1 * 0.9 + melt[c])) * edge + 0.5; k = k <= 0 ? 0 : (k >= 1 ? 1 : k); }
        if (k > 0) { r += (snow[i] - r) * k; g += (snow[i + 1] - g) * k; b += (snow[i + 2] - b) * k; }
      }
      // 3. leaves in today's colour, thinning out tree by tree, frosted when it has snowed
      if (crown && leaf) {
        const t = (c - LEAF0) * 256 + cls[i + 1];
        a = cover[t];
        if (a > 0) {
          let lr = leaf[i] * tint[t * 3]; let lg = leaf[i + 1] * tint[t * 3 + 1]; let lb = leaf[i + 2] * tint[t * 3 + 2];
          if (lr > 210) lr = 210 + (lr - 210) * 0.36;
          if (lg > 210) lg = 210 + (lg - 210) * 0.36;
          if (lb > 210) lb = 210 + (lb - 210) * 0.36;
          if (s > 0) {
            const l = (leaf[i] + leaf[i + 1] * 2 + leaf[i + 2]) * 0.25;
            const q = s * clamp01((l / (mode === 'night' ? 62 : 150)) - 0.22) * 0.9;
            lr += (frost[0] - lr) * q; lg += (frost[1] - lg) * q; lb += (frost[2] - lb) * q;
          }
          r += (lr - r) * a; g += (lg - g) * a; b += (lb - b) * a;
        }
      }
      // 4. wet surfaces: darker, richer, with puddles that hold the sky
      if (wet > 0 && a < 0.5) {
        if (c === 5 || c === 6 || c === 7 || c === 11 || c === 8) {
          const l = r * 0.3 + g * 0.59 + b * 0.11;
          const m = 1 - wet * (0.34 - 0.16 * clamp01(l / 200));
          r *= m; g *= m; b *= m + 0.03 * wet;
          const p = c === 8 ? 0 : clamp01((n1 - (0.80 - 0.10 * wet)) * 9) * 0.42 * wet;
          r += (sky[0] - r) * p; g += (sky[1] - g) * p; b += (sky[2] - b) * p;
        } else if (c === 41) {
          const m = 1 - 0.15 * wet; r *= m; g *= m; b *= m + 0.03 * wet;
        } else if (c !== LAKE && c !== BROOK && c !== 0 && c !== 12) {
          const m = 1 - 0.06 * wet; r *= m; g *= m; b *= m;
        }
      }
      out[i] = r > 255 ? 255 : r; out[i + 1] = g > 255 ? 255 : g; out[i + 2] = b > 255 ? 255 : b; out[i + 3] = 255;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Decoding and composing (runs in season_worker.js, or on the page where workers cannot draw)
// ---------------------------------------------------------------------------------------------------------------------

const scratch = { canvas: null, ctx: null, table: null, tableId: '' };

function scratchContext(w, h) {
  if (!scratch.canvas) {
    scratch.canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
    scratch.ctx = scratch.canvas.getContext('2d', { willReadFrequently: true });
  }
  if (scratch.canvas.width !== w) scratch.canvas.width = w;
  if (scratch.canvas.height !== h) scratch.canvas.height = h;
  return scratch.ctx;
}

async function readPixels(blob, size, nearest) {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
  const w = size ? size[0] : bmp.width;
  const h = size ? size[1] : bmp.height;
  const g = scratchContext(w, h);
  g.imageSmoothingEnabled = !nearest;
  if (!nearest) g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return { data: g.getImageData(0, 0, w, h).data, w, h };
}

/** job: { look, mode, blobs (one per look.sets entry), x0, y0, step, size? } -> ImageBitmap */
export async function runComposeJob(job) {
  const { look, mode, blobs, x0, y0, step, size } = job;
  const px = {};
  let cls = null;
  let w = 0;
  let h = 0;
  for (let k = 0; k < blobs.length; k++) {
    const set = look.sets[k];
    const isClass = set.startsWith('class');
    const p = await readPixels(blobs[k], size || null, isClass);
    w = p.w; h = p.h;
    if (isClass) cls = p.data; else px[set === '' ? 'leaf' : set.slice(1)] = p.data;
  }
  if (scratch.tableId !== look.id) { scratch.table = buildLeafTable(look); scratch.tableId = look.id; }
  const img = new ImageData(w, h);
  composePixels(img.data, px, cls, w, h, look, mode, x0, y0, step, scratch.table);
  return createImageBitmap(img);
}

/** Hands compose jobs to a small pool of workers, most urgent first. */
export function createComposer(opts = {}) {
  const assetVer = opts.assetVer || '21.0';
  const wanted = opts.workers != null ? opts.workers : 2;
  const pool = [];
  const waiting = [];
  const running = new Map();
  let nextId = 1;
  let done = 0;
  let failed = 0;
  let broken = typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function' || wanted <= 0;

  function runHere(job) {
    runComposeJob(job.msg).then(job.resolve, job.reject);
  }

  function giveUpOnWorkers() {
    broken = true;
    for (const slot of pool) slot.worker.terminate();
    pool.length = 0;
    for (const job of running.values()) runHere(job);
    running.clear();
    while (waiting.length) runHere(waiting.shift());
  }

  function ensurePool() {
    if (broken || pool.length) return;
    try {
      for (let i = 0; i < wanted; i++) {
        const worker = new Worker(new URL(`./season_worker.js?v=${assetVer}`, import.meta.url), { type: 'module' });
        const slot = { worker, busy: 0 };
        worker.onmessage = (ev) => {
          const { id, bmp, error } = ev.data;
          const job = running.get(id);
          running.delete(id);
          slot.busy = 0;
          if (job) {
            if (error) { failed++; job.reject(new Error(error)); } else { done++; job.resolve(bmp); }
          } else if (bmp) bmp.close();
          pump();
        };
        worker.onerror = giveUpOnWorkers;
        pool.push(slot);
      }
    } catch (_) {
      giveUpOnWorkers();
    }
  }

  function pump() {
    for (const slot of pool) {
      if (slot.busy) continue;
      let best = -1;
      for (let i = 0; i < waiting.length; i++) {
        if (waiting[i].signal && waiting[i].signal.aborted) {
          waiting[i].reject(new DOMException('Aborted', 'AbortError'));
          waiting.splice(i--, 1);
          if (best > i) best--;
          continue;
        }
        if (best < 0 || waiting[i].priority < waiting[best].priority) best = i;
      }
      if (best < 0) return;
      const job = waiting.splice(best, 1)[0];
      slot.busy = nextId++;
      running.set(slot.busy, job);
      slot.worker.postMessage({ id: slot.busy, ...job.msg });
    }
  }

  function compose(msg, priority = 0, signal = null) {
    ensurePool();
    return new Promise((resolve, reject) => {
      const job = { msg, priority, signal, resolve, reject };
      if (broken) { runHere(job); return; }
      waiting.push(job);
      pump();
    });
  }

  return {
    compose,
    getStats: () => ({ workers: pool.length, waiting: waiting.length, running: running.size, done, failed, onPage: broken }),
  };
}

/** Compose job for an overview picture (half the painted size, so that it stays light on phones). */
export function overviewJob(look, mode, blobs) {
  return { look, mode, blobs, x0: 0, y0: 0, step: WORLD_W / OVERVIEW_W, size: [OVERVIEW_W, OVERVIEW_H] };
}
