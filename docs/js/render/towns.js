/**
 * Paints the neighbouring towns piece by piece (see surroundings.js): plain blocks on their real terrain, streets, rails,
 * trees and the lake, from data/kilchberg_surroundings.json and assets/surroundings_relief.webp. Runs in towns_worker.js,
 * or on the page where workers cannot draw or a still picture is wanted at once.
 */

export const PIECE = 512;                 // side of a piece in canvas pixels
export const TOP = 5;              // coarsest level: 2^5 picture pixels per canvas pixel
const MAX_STATES = 4;              // looks whose colours are kept ready
const RELIEF_PX = 32;              // picture pixels per pixel of the relief sheet
const SHADOW = [3.65 / 9.13, -4.52 / 9.13]; // where a shadow falls, per picture pixel of height (sun as in the pictures)
const BACKDROP = { day: [27, 43, 66], sunset: [42, 32, 52], night: [10, 16, 31] };

const clamp01 = (v) => (v <= 0 ? 0 : (v >= 1 ? 1 : v));
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c, a = 1) => (a >= 1
  ? `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`
  : `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`);
const ramp = (x, a, b) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export const normalizeMode = (mode) => (mode === 'sunset' || mode === 'night' ? mode : 'day');

/** Colours of the towns for a light and a look (see resolveLook in seasons.js). */
function buildPalette(mode, look, lake) {
  const snow = look.snow || 0;
  const doy = look.doy || 196;
  const wet = (look.wet || 0) / 3;
  const autumn = look.tinted && doy > 200 ? ramp(doy, 268, 312) : 0;
  const spring = look.tinted && doy < 200 ? 1 - ramp(doy, 105, 148) : 0;

  let ground = mix([112, 118, 98], [108, 128, 98], look.grass);
  let floor = mix([100, 98, 86], [78, 102, 80], look.leaf);
  let road = [140, 142, 142];
  let rail = [118, 112, 106];
  let line = [150, 160, 138];
  let roof = [216, 212, 202];
  let roofDim = [150, 150, 152];
  const wallLit = [204, 198, 188];
  const wallDim = [116, 120, 132];
  let leaves = [[90, 122, 84], [98, 128, 88], [82, 114, 82]];
  if (spring > 0) leaves = leaves.map((c, i) => mix(c, [[132, 156, 98], [150, 160, 116], [120, 148, 92]][i], spring * 0.8));
  if (autumn > 0) leaves = leaves.map((c, i) => mix(c, [[178, 140, 74], [160, 104, 66], [146, 138, 78]][i], autumn * 0.85));
  let twigs = [124, 116, 106];
  if (snow > 0) {
    const white = [214, 222, 234];
    ground = mix(ground, white, snow * 0.92);
    floor = mix(floor, [196, 206, 220], snow * 0.88);
    road = mix(road, [170, 176, 186], snow * 0.7);
    rail = mix(rail, [160, 164, 172], snow * 0.6);
    line = mix(line, [186, 196, 210], snow);
    roof = mix(roof, [236, 240, 248], snow * 0.95);
    roofDim = mix(roofDim, [182, 192, 210], snow * 0.95);
    twigs = mix(twigs, [186, 192, 204], snow * 0.6);
    leaves = leaves.map((c) => mix(c, [214, 220, 230], snow * 0.7));
  }
  if (wet > 0) {
    ground = mix(ground, [70, 86, 78], wet * 0.3);
    road = mix(road, [86, 96, 110], wet * 0.55);
    roof = mix(roof, [150, 156, 166], wet * 0.3);
  }
  // evening and night as measured in the pictures of the model: flat ground, what faces the low sun, what turns away from it
  const times = (f) => (c, k = 1) => [c[0] * f[0] * k, c[1] * f[1] * k, c[2] * f[2] * k];
  const light = times({ day: [1, 1, 1], sunset: [0.77, 0.69, 0.69], night: [0.23, 0.29, 0.49] }[mode]);
  const sunny = times({ day: [1, 1, 1], sunset: [1.02, 0.86, 0.74], night: [0.23, 0.29, 0.49] }[mode]);
  const shady = times({ day: [1, 1, 1], sunset: [0.66, 0.60, 0.72], night: [0.21, 0.27, 0.47] }[mode]);
  const crown = (c) => ({ base: css(light(c, 0.72)), body: css(light(c)), top: css(light(mix(c, [255, 250, 220], 0.14), mode === 'night' ? 1.1 : 1.04)) });
  return {
    mode,
    ground: css(light(ground)), floor: css(light(floor)), road: css(light(road)), rail: css(light(rail)),
    line: css(light(line), 0.42), line50: css(light(line), 0.75), shore: css(light(snow > 0.4 ? [206, 212, 222] : [158, 158, 148])),
    shadow: mode === 'night' ? 'rgba(4,8,20,0.34)' : (mode === 'sunset' ? 'rgba(48,24,48,0.34)' : 'rgba(26,38,58,0.30)'),
    dark: mode === 'night' ? [2, 5, 14] : (mode === 'sunset' ? [44, 22, 44] : [24, 36, 52]),
    bright: mode === 'night' ? [70, 92, 130] : (mode === 'sunset' ? [255, 210, 160] : [255, 250, 226]),
    roof: css(light(roof, 1.02)), roofLit: sunny(roof, mode === 'sunset' ? 0.92 : 1.02), roofDim: shady(roofDim), wallLit: sunny(wallLit), wallDim: shady(wallDim),
    crowns: leaves.map(crown), twigs: crown(twigs), leaf: clamp01(look.leaf), snow,
    trunk: css(light([96, 84, 72])),
    lake, backdrop: BACKDROP[mode], lamps: mode === 'night',
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------------

/** [x, y, dx, dy, ...] -> absolute points with their bounding box. */
function toShape(flat, skip = 0) {
  const n = (flat.length - skip) >> 1;
  const p = new Float32Array(n * 2);
  let x = 0; let y = 0; let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    x += flat[skip + i * 2];
    y += flat[skip + i * 2 + 1];
    p[i * 2] = x;
    p[i * 2 + 1] = y;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { p, x0, y0, x1, y1 };
}

const touches = (s, b) => s.x1 >= b.x0 && s.x0 <= b.x1 && s.y1 >= b.y0 && s.y0 <= b.y1;

function trace(g, shapes, box, close) {
  let any = false;
  g.beginPath();
  for (const s of shapes) {
    if (!touches(s, box)) continue;
    any = true;
    const { p } = s;
    g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    if (close) g.closePath();
  }
  return any;
}

/** How bright a wall is that faces (nx, ny) on the ground; the sun as in the pictures, the steps a little clearer. */
const lit = (nx, ny) => clamp01(((ny * 0.927 - nx * 0.374) / (Math.hypot(nx, ny) || 1) - 0.38) / 0.56);

/** Gable roof over a rectangle whose sides 0-1 and 2-3 carry the eaves: far slope, near slope, gable triangles in view. */
function gable(p, up, rise) {
  const at = (i) => [p[i * 2], p[i * 2 + 1] - up];
  const [a, b, c, d] = [at(0), at(1), at(2), at(3)];
  const m = [(a[0] + d[0]) / 2, (a[1] + d[1]) / 2 - rise];
  const n = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2 - rise];
  const slope = (q, r, s, t, ox, oy) => {                              // ox, oy: from the ridge to the eaves on the ground
    const l = Math.hypot(ox, oy * 2) || 1;
    return { p: [q, r, s, t], oy, lit: clamp01(0.52 + 0.46 * ((oy * 2 * 0.927 - ox * 0.374) / l)) };
  };
  const wide = [(d[0] - a[0]) / 2, (d[1] - a[1]) / 2];
  const slopes = [slope(a, b, n, m, -wide[0], -wide[1]), slope(c, d, m, n, wide[0], wide[1])].sort((x, y) => x.oy - y.oy);
  const ends = [[a, d, m], [b, c, n]].map((t, i) => {
    const o = i ? [n[0] - m[0], n[1] - m[1]] : [m[0] - n[0], m[1] - n[1]];
    return { p: t, oy: o[1], lit: lit(o[0], o[1] * 2) };
  }).filter((t) => t.oy > 0);
  return { slopes, ends, m, n };
}

function face(g, p, colour) {
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length; i++) g.lineTo(p[i][0], p[i][1]);
  g.closePath();
  g.fill();
}

/** Buildings and trees in one list, far to near. */
function readThings(data) {
  const blocks = data.blocks.map((b) => {
    const s = toShape(b, 3);
    const n = s.p.length / 2;
    const up = b[1];
    const walls = [];
    let area = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area += s.p[i * 2] * s.p[j * 2 + 1] - s.p[j * 2] * s.p[i * 2 + 1];
    }
    const turn = area > 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = s.p[i * 2]; const ay = s.p[i * 2 + 1];
      const bx = s.p[j * 2]; const by = s.p[j * 2 + 1];
      const nx = turn * (by - ay) * 2; const ny = -turn * (bx - ax); // outward, on the ground (seen at half its depth)
      if (ny <= 0) continue;
      walls.push({ ax, ay, bx, by, y: ay + by, lit: lit(nx, ny) });
    }
    walls.sort((a, c) => a.y - c.y);
    const rise = b[2];
    return { kind: 0, far: b[0], p: s.p, x0: s.x0, x1: s.x1 + up * SHADOW[0], y0: s.y0 - up - rise, y1: s.y1, up, walls, gable: rise > 0 ? gable(s.p, up, rise) : null };
  });
  const trees = [];
  const t = data.trees;
  let x = 0; let y = 0; let far = 0;
  for (let i = 0; i < t.length; i += 4) {
    x += t[i]; y += t[i + 1]; far += t[i + 3];
    const r = t[i + 2];
    trees.push({ kind: 1, far, x, y, r, tint: (i * 7 + (i >> 5)) % 3, x0: x - r, x1: x + r * 2, y0: y - r * 3, y1: y + r });
  }
  const all = [];
  let a = 0; let b = 0;
  while (a < blocks.length || b < trees.length) {
    if (b >= trees.length || (a < blocks.length && blocks[a].far >= trees[b].far)) all.push(blocks[a++]);
    else all.push(trees[b++]);
  }
  return all;
}

function readOutline(o) {
  const full = new Set(o.full.map(([i, j]) => `${i}:${j}`));
  return { cell: o.cell, full, squares: o.full.map(([i, j]) => [i * o.cell, j * o.cell]), parts: o.parts.map((r) => toShape(r)), rim: o.rim.map((r) => toShape(r)) };
}

function readPoints(flat) {
  const out = new Float32Array(flat.length);
  let x = 0; let y = 0;
  for (let i = 0; i < flat.length; i += 2) { x += flat[i]; y += flat[i + 1]; out[i] = x; out[i + 1] = y; }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Painter
// ---------------------------------------------------------------------------------------------------------------------

export function createTownPainter() {
  let world = null;                // the shapes, once loaded
  let sheet = null;                // { w, h, light, depth, near } grey pictures over the whole view
  const relief = {};               // light on the terrain as a picture, per mode
  const states = new Map();        // 'mode|look' -> colours and what is prepared from them
  let hole = null;                 // scratch canvas for the outline

  async function load(base, version) {
    const [data, picture] = await Promise.all([
      fetch(`${base}data/kilchberg_surroundings.json?v=${version}`).then((r) => (r.ok ? r.json() : null)),
      fetch(`${base}assets/surroundings_relief.webp?v=${version}`).then((r) => (r.ok ? r.blob() : null))
        .then((b) => (b ? createImageBitmap(b, { colorSpaceConversion: 'none' }) : null)),
    ]).catch(() => [null, null]);
    if (!data || !picture) return false;
    const w = picture.width;
    const h = picture.height / 3;
    const g = makeCanvas(w, picture.height).getContext('2d', { willReadFrequently: true });
    g.drawImage(picture, 0, 0);
    const px = g.getImageData(0, 0, w, picture.height).data;
    picture.close();
    const grey = new Uint8Array(w * h * 3);
    for (let i = 0; i < grey.length; i++) grey[i] = px[i * 4];
    sheet = { w, h, light: grey.subarray(0, w * h), depth: grey.subarray(w * h, 2 * w * h), near: grey.subarray(2 * w * h) };
    const shapes = (list) => list.map((r) => toShape(r));
    world = {
      view: data.view,
      lake: shapes(data.lake), shore: shapes(data.shore), wood: shapes(data.wood), road: shapes(data.road), rail: shapes(data.rail),
      contour: shapes(data.contour), contour50: shapes(data.contour50),
      things: readThings(data), lamps: readPoints(data.lamps), names: data.names, colours: data.lake_colours, path: data.light_path,
      leaf: readOutline(data.outline.leaf), bare: readOutline(data.outline.bare || data.outline.leaf),
    };
    return true;
  }

  /** A grey picture turned into a colour with changing opacity. */
  function wash(values, paint) {
    const c = makeCanvas(sheet.w, sheet.h);
    const g = c.getContext('2d');
    const img = g.createImageData(sheet.w, sheet.h);
    const table = new Uint8ClampedArray(1024);
    for (let v = 0; v < 256; v++) table.set(paint(v), v * 4);
    const d = img.data;
    for (let i = 0; i < values.length; i++) {
      const v = values[i] * 4;
      d[i * 4] = table[v]; d[i * 4 + 1] = table[v + 1]; d[i * 4 + 2] = table[v + 2]; d[i * 4 + 3] = table[v + 3];
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  /** The path of light that the low sun or the moon lays on the lake; it runs on from the painted water (see lake_colours). */
  function lightPath(g, mode, x0, y0, x1, y1) {
    const path = world.path;
    const sheen = path && path.sheen[mode];
    if (!sheen) return;
    const gx = 1 / path.size[0]; const gy = path.lean / path.size[1];
    const l = path.width * 2.6 / (gx * gx + gy * gy);
    const mx = path.mid[0] * path.size[0]; const my = path.mid[1] * path.size[1];
    const fill = g.createLinearGradient(mx - gx * l, my - gy * l, mx + gx * l, my + gy * l);
    for (let i = 0; i <= 24; i++) {
      const s = (i / 12 - 1) * 2.6;
      fill.addColorStop(i / 24, css(sheen.map((v) => v * Math.exp(-s * s))));
    }
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = fill;
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.restore();
  }

  function lakeColour(pal, t) {
    const x = t * (pal.lake.length - 1);
    const k = Math.min(pal.lake.length - 2, Math.floor(x));
    return mix(pal.lake[k], pal.lake[k + 1], x - k);
  }

  function stateFor(mode, look) {
    const key = `${mode}|${look.id}`;
    let st = states.get(key);
    if (st) {
      states.delete(key);
      states.set(key, st);
      return st;
    }
    const pal = buildPalette(mode, look, world.colours[mode] || world.colours.day);
    const p = pal;
    st = {
      key, pal, outline: look.leaf >= 0.5 ? world.leaf : world.bare, sprites: new Map(),
      relief: relief[mode] || (relief[mode] = wash(sheet.light, (v) => (v < 128 ? [...p.dark, (128 - v) * 1.15] : [...p.bright, (v - 128) * 0.62]))),
      water: wash(sheet.depth, (v) => [...lakeColour(p, v / 255), 255]),
      veil: wash(sheet.near, (v) => [...p.backdrop, 255 - v]),
    };
    states.set(key, st);
    if (states.size > MAX_STATES) {
      const [oldest] = states.keys();
      states.delete(oldest);
    }
    return st;
  }

  /** A tree as a small picture: ball crown in three tones, or bare twigs. */
  function sprite(st, r, tint) {
    const key = r * 8 + tint;                                          // r comes in halves, tint is 0 to 2: no two trees share a key
    let s = st.sprites.get(key);
    if (s) return s;
    const { pal } = st;
    const bare = pal.leaf < 0.35;
    const tone = bare ? pal.twigs : pal.crowns[tint];
    const w = Math.ceil(r * 2 + 2);
    const h = Math.ceil(r * 2.9 + 2);
    const c = makeCanvas(w, h);
    const g = c.getContext('2d');
    const x = w / 2;
    const y = r + 1;
    const ball = (bx, by, br, col) => { g.fillStyle = col; g.beginPath(); g.arc(bx, by, br, 0, 7); g.fill(); };
    if (r > 2.5) { g.fillStyle = pal.trunk; g.fillRect(x - r * 0.09, y, r * 0.18, r * 1.75); }
    if (bare) g.globalAlpha = 0.62;
    ball(x, y, r, tone.base);
    ball(x - r * 0.10, y - r * 0.10, r * 0.86, tone.body);
    if (r > 1.6) ball(x - r * 0.22, y - r * 0.26, r * 0.52, tone.top);
    s = { c, x, y: h - 1 };
    st.sprites.set(key, s);
    return s;
  }

  /** One piece of the towns as a canvas; null where nothing but the model (or nothing at all) can be seen. */
  function paint(mode, look, level, cx, cy) {
    const st = stateFor(mode, look);
    const f = 1 << level;
    const w = PIECE * f;
    const [vx0, vy0, vx1, vy1] = world.view;
    const box = { x0: cx * w - f, y0: cy * w - f, x1: (cx + 1) * w + 2 * f, y1: (cy + 1) * w + 2 * f };
    if (box.x1 < vx0 || box.x0 > vx1 || box.y1 < vy0 || box.y0 > vy1) return null;
    const { cell, full } = st.outline;
    let covered = true;
    for (let j = Math.floor((cy * w) / cell); covered && j * cell < (cy + 1) * w; j++) {
      for (let i = Math.floor((cx * w) / cell); i * cell < (cx + 1) * w; i++) if (!full.has(`${i}:${j}`)) { covered = false; break; }
    }
    if (covered) return null;

    const { pal } = st;
    const c = makeCanvas(PIECE + 1, PIECE + 1);
    const g = c.getContext('2d');
    const place = (ctx) => ctx.setTransform(1 / f, 0, 0, 1 / f, -cx * PIECE, -cy * PIECE);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.setTransform(1, 0, 0, 1, 0, 0);
    place(g);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'medium';
    g.lineJoin = 'round';
    const px = (min, real) => Math.max(min * f, real);
    const over = (img) => g.drawImage(img, vx0, vy0, sheet.w * RELIEF_PX, sheet.h * RELIEF_PX);

    // the ground; nothing is drawn beyond the known land
    g.save();
    g.beginPath();
    g.rect(vx0, vy0, vx1 - vx0, vy1 - vy0);
    g.clip();
    g.fillStyle = pal.ground;
    g.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
    g.fillStyle = pal.floor;
    if (trace(g, world.wood, box, true)) g.fill();
    if (level < 4) {
      g.strokeStyle = pal.line;
      g.lineWidth = px(0.8, 5);
      if (trace(g, world.contour, box, false)) g.stroke();
    }
    g.strokeStyle = pal.line50;
    g.lineWidth = px(0.9, 8);
    if (trace(g, world.contour50, box, false)) g.stroke();
    g.fillStyle = pal.road;
    if (trace(g, world.road, box, true)) g.fill();
    g.fillStyle = pal.rail;
    if (trace(g, world.rail, box, true)) g.fill();
    over(st.relief);

    // the lake
    if (trace(g, world.lake, box, true)) {
      g.save();
      g.clip();
      over(st.water);
      lightPath(g, mode, box.x0, box.y0, box.x1, box.y1);
      g.restore();
      g.strokeStyle = pal.shore;
      g.lineWidth = px(0.9, 7);
      if (trace(g, world.shore, box, false)) g.stroke();
    }

    // what stands on it: first all shadows in one tone, then everything from far to near
    const here = world.things.filter((t) => touches(t, box));
    g.fillStyle = pal.shadow;
    g.beginPath();
    for (const t of here) {
      if (t.kind === 1) {
        if (level > 3) continue;
        const sx = t.x + t.r * 1.75 * SHADOW[0]; const sy = t.y + t.r * 1.75 * SHADOW[1];
        g.moveTo(sx + t.r, sy);
        g.ellipse(sx, sy, t.r, t.r * 0.56, 0, 0, 6.2832);
        continue;
      }
      const { p } = t; const dx = t.up * SHADOW[0]; const dy = t.up * SHADOW[1]; const n = p.length;
      g.moveTo(p[0] + dx, p[1] + dy);
      for (let i = 2; i < n; i += 2) g.lineTo(p[i] + dx, p[i + 1] + dy);
      g.closePath();
      for (let i = 0; i < n; i += 2) {
        const j = (i + 2) % n;
        const side = (p[j] - p[i]) * dy - (p[j + 1] - p[i + 1]) * dx;
        const a = side > 0 ? i : j; const b = side > 0 ? j : i;        // always the same turn, so that shapes add up
        g.moveTo(p[a], p[a + 1]);
        g.lineTo(p[b], p[b + 1]);
        g.lineTo(p[b] + dx, p[b + 1] + dy);
        g.lineTo(p[a] + dx, p[a + 1] + dy);
        g.closePath();
      }
    }
    g.fill();
    for (const t of here) {
      if (t.kind === 1) {
        const r = Math.max(0.8, Math.round((t.r / f) * 2) / 2);
        const s = sprite(st, r, t.tint);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(s.c, Math.round(t.x / f - cx * PIECE - s.x), Math.round(t.y / f - cy * PIECE - s.y));
        place(g);
        continue;
      }
      for (const q of t.walls) {
        g.fillStyle = css(mix(pal.wallDim, pal.wallLit, q.lit));
        g.beginPath();
        g.moveTo(q.ax, q.ay);
        g.lineTo(q.bx, q.by);
        g.lineTo(q.bx, q.by - t.up);
        g.lineTo(q.ax, q.ay - t.up);
        g.closePath();
        g.fill();
      }
      if (t.gable) {
        for (const q of t.gable.slopes) face(g, q.p, css(mix(pal.roofDim, pal.roofLit, q.lit)));
        for (const q of t.gable.ends) face(g, q.p, css(mix(pal.wallDim, pal.wallLit, q.lit)));
        continue;
      }
      g.fillStyle = pal.roof;
      g.beginPath();
      g.moveTo(t.p[0], t.p[1] - t.up);
      for (let i = 2; i < t.p.length; i += 2) g.lineTo(t.p[i], t.p[i + 1] - t.up);
      g.closePath();
      g.fill();
    }

    if (pal.lamps) {
      const L = world.lamps;
      for (const [r, a] of [[150, 0.05], [84, 0.08], [40, 0.16]]) {
        g.fillStyle = `rgba(255,196,112,${a})`;
        for (let i = 0; i < L.length; i += 2) {
          if (L[i] < box.x0 - r || L[i] > box.x1 + r || L[i + 1] < box.y0 - r || L[i + 1] > box.y1 + r) continue;
          g.beginPath();
          g.ellipse(L[i], L[i + 1], r, r * 0.52, 0, 0, 6.2832);
          g.fill();
        }
      }
      g.fillStyle = 'rgba(255,222,160,0.8)';
      const d = px(1, 9);
      for (let i = 0; i < L.length; i += 2) {
        if (L[i] > box.x0 && L[i] < box.x1 && L[i + 1] > box.y0 && L[i + 1] < box.y1 + 60) g.fillRect(L[i] - d / 2, L[i + 1] - 48 - d / 2, d, d);
      }
    }
    over(st.veil);
    g.restore();

    // cut out the model, its edge drawn in by less than a pixel so that no backdrop shines through
    if (!hole) hole = makeCanvas(PIECE + 1, PIECE + 1);
    const m = hole.getContext('2d');
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalCompositeOperation = 'source-over';
    m.clearRect(0, 0, PIECE + 1, PIECE + 1);
    place(m);
    m.fillStyle = '#000';
    for (const [x, y] of st.outline.squares) {
      if (x + cell >= box.x0 && x <= box.x1 && y + cell >= box.y0 && y <= box.y1) m.fillRect(x - 4, y - 4, cell + 8, cell + 8);
    }
    if (trace(m, st.outline.parts, box, true)) m.fill();
    if (level > 0) {
      m.globalCompositeOperation = 'destination-out';
      m.lineWidth = f * 1.3;
      m.lineJoin = 'round';
      if (trace(m, st.outline.rim, box, false)) m.stroke();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-out';
    g.drawImage(hole, 0, 0);
    g.globalCompositeOperation = 'source-over';
    return c;
  }

  return { load, paint, info: () => (world ? { view: world.view, names: world.names } : null) };
}
