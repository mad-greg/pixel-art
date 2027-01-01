/**
 * Paints the neighbouring towns piece by piece (see surroundings.js): 3D LOD2 buildings with
 * SWISSIMAGE-sampled roof colours and lit facade windows, LiDAR trees, Kilchberg-matched streets/
 * sidewalks/rails/meadows, gentle progressive optical blur (seam-free via PAD bleed), and smooth
 * fade to deep charcoal-black. Runs in towns_worker.js, or on the page when workers are unavailable.
 */

export const PIECE = 512;          // side of a piece in canvas pixels
export const TOP = 5;              // coarsest level: 2^5 picture pixels per canvas pixel
const PAD = 16;                    // bleed margin around each piece so blur has zero tile seams
const MAX_STATES = 4;              // looks whose colours are kept ready
const RELIEF_PX = 32;              // picture pixels per pixel of the relief sheet (3.52 m)
const SHADOW = [3.65 / 9.13, -4.52 / 9.13]; // shadow offset per picture pixel of height (matches model sun)
const BACKDROP = { day: [7, 9, 14], sunset: [8, 7, 12], night: [4, 6, 10] };

// Curated Swiss Zurich pixel-art roof & facade palettes (indexed by rpal / wpal from surroundings.py)
const ROOF_PAL = [
  [162, 88, 62],   // 0: warm Biberschwanz terracotta
  [136, 82, 64],   // 1: aged brown-red clay
  [112, 66, 56],   // 2: deep russet clay
  [86, 90, 98],    // 3: anthracite slate
  [126, 122, 116], // 4: weathered warm-grey tile
  [144, 142, 136], // 5: light gravel flat roof
  [106, 110, 115], // 6: dark bitumen / terrace
  [100, 116, 108], // 7: patinated copper / green roof
];
const WALL_PAL = [
  [214, 204, 186], // 0: warm Swiss cream plaster
  [198, 188, 170], // 1: soft limestone sand
  [224, 222, 216], // 2: crisp off-white modern
  [208, 186, 146], // 3: historic village ochre
  [174, 178, 184], // 4: cool grey-stone plaster
  [182, 168, 154], // 5: warm taupe
  [196, 168, 152], // 6: muted rose-beige
  [132, 98, 76],   // 7: dark chalet timber
];

const clamp01 = (v) => (v <= 0 ? 0 : (v >= 1 ? 1 : v));
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c, a = 1) => (a >= 1
  ? `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`
  : `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`);
const ramp = (x, a, b) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function hash3(a, b, c) {
  let h = (Math.imul(a + 1, 374761393) ^ Math.imul(b + 1, 668265263) ^ Math.imul(c + 1, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export const normalizeMode = (mode) => (mode === 'sunset' || mode === 'night' ? mode : 'day');

/** Colours matched to Kilchberg's rendered tiles across day/sunset/night, seasons, snow & wet ground. */
function buildPalette(mode, look, lake) {
  const snow = look.snow || 0;
  const doy = look.doy || 196;
  const wet = (look.wet || 0) / 3;
  const autumn = look.tinted && doy > 200 ? ramp(doy, 268, 312) : 0;
  const spring = look.tinted && doy < 200 ? 1 - ramp(doy, 105, 148) : 0;

  let ground = mix([122, 128, 92], [100, 136, 73], look.grass);
  let floor = mix([88, 80, 62], [45, 69, 36], look.leaf);
  let park = mix([124, 130, 96], [108, 142, 79], look.grass);
  let roadCurb = [128, 133, 135];
  let road = [98, 108, 117];
  let path = [142, 154, 128];
  let railBed = [132, 132, 130];
  let rail = [76, 80, 88];
  let leaves = [[84, 124, 62], [94, 132, 68], [76, 114, 58]];
  let beech = [94, 52, 60];
  let spruce = [56, 92, 62];
  let twigs = [106, 98, 86];
  let roofs = ROOF_PAL.map((c) => [...c]);
  let walls = WALL_PAL.map((c) => [...c]);

  if (spring > 0) {
    leaves = leaves.map((c, i) => mix(c, [[122, 154, 78], [138, 166, 86], [108, 144, 72]][i], spring * 0.72));
    park = mix(park, [120, 156, 84], spring * 0.45);
  }
  if (autumn > 0) {
    leaves = leaves.map((c, i) => mix(c, [[184, 132, 54], [168, 94, 50], [198, 156, 62]][i], autumn * 0.88));
    beech = mix(beech, [148, 68, 44], autumn * 0.85);
    floor = mix(floor, [94, 74, 48], autumn * 0.45);
  }
  if (wet > 0) {
    ground = mix(ground, [68, 92, 64], wet * 0.25);
    road = mix(road, [68, 76, 88], wet * 0.50);
    roadCurb = mix(roadCurb, [94, 100, 108], wet * 0.35);
    roofs = roofs.map((c) => mix(c, [c[0] * 0.74, c[1] * 0.76, c[2] * 0.82], wet * 0.55));
  }
  if (snow > 0) {
    const white = [204, 214, 226];
    ground = mix(ground, white, snow * 0.94);
    park = mix(park, white, snow * 0.94);
    floor = mix(floor, [150, 158, 171], snow * 0.90);
    roadCurb = mix(roadCurb, [186, 194, 206], snow * 0.80);
    road = mix(road, [164, 174, 188], snow * 0.65);
    path = mix(path, white, snow * 0.86);
    railBed = mix(railBed, [188, 196, 208], snow * 0.80);
    rail = mix(rail, [118, 126, 140], snow * 0.45);
    twigs = mix(twigs, [180, 188, 202], snow * 0.55);
    leaves = leaves.map((c) => mix(c, [198, 206, 218], snow * 0.72));
    spruce = mix(spruce, [162, 176, 188], snow * 0.38);
    walls = walls.map((c) => mix(c, [202, 210, 222], snow * 0.12));
  }

  // Lighting multipliers calibrated against Kilchberg's rendered day/sunset/night tiles
  const mul = (f) => (c, k = 1) => [c[0] * f[0] * k, c[1] * f[1] * k, c[2] * f[2] * k];
  const gLit = mul({ day: [1, 1, 1], sunset: [0.77, 0.68, 0.64], night: [0.28, 0.36, 0.48] }[mode]);
  const sLit = mul({ day: [1, 1, 1], sunset: [0.76, 0.70, 0.68], night: [0.35, 0.36, 0.56] }[mode]);
  const sunny = mul({ day: [1.04, 1.02, 0.96], sunset: [1.06, 0.85, 0.68], night: [0.33, 0.39, 0.59] }[mode]);
  const shady = mul({ day: [0.76, 0.80, 0.88], sunset: [0.62, 0.56, 0.68], night: [0.22, 0.28, 0.44] }[mode]);

  const makeCrown = (c) => ({
    sel: css(gLit(c, mode === 'night' ? 0.55 : 0.46)),
    base: css(gLit(c, 0.74)),
    body: css(gLit(c)),
    top: css(gLit(mix(c, [255, 248, 212], 0.16), mode === 'night' ? 1.08 : 1.06)),
  });

  const snowRoof = [212, 220, 232];
  const roofsShaded = roofs.map((c, idx) => {
    const isFlat = idx === 5 || idx === 6;
    const base = snow > 0 ? mix(c, snowRoof, snow * (isFlat ? 0.96 : 0.92)) : c;
    return {
      dim: shady(base),
      lit: sunny(base),
      edge: mode === 'night' ? 'rgba(18,24,40,0.45)' : 'rgba(28,24,22,0.28)',
      parapet: mode === 'night' ? 'rgba(120,140,175,0.22)' : (mode === 'sunset' ? 'rgba(255,224,190,0.26)' : 'rgba(232,230,224,0.34)'),
    };
  });
  const wallsShaded = walls.map((c) => ({ dim: shady(c), lit: sunny(c) }));

  return {
    mode,
    ground: css(gLit(ground)),
    floor: css(gLit(floor)),
    park: css(gLit(park)),
    roadCurb: css(sLit(roadCurb)),
    road: css(sLit(road)),
    roadMark: mode === 'night' ? 'rgba(148,162,188,0.42)' : (mode === 'sunset' ? 'rgba(244,218,186,0.50)' : 'rgba(228,232,236,0.56)'),
    path: css(sLit(path)),
    railBed: css(sLit(railBed)),
    rail: css(sLit(rail)),
    shore: css(gLit(snow > 0.4 ? [198, 206, 218] : [138, 144, 140])),
    shadow: mode === 'night' ? 'rgba(3,6,14,0.38)' : (mode === 'sunset' ? 'rgba(36,18,38,0.34)' : 'rgba(22,32,48,0.28)'),
    dark: mode === 'night' ? [2, 4, 10] : (mode === 'sunset' ? [34, 18, 36] : [20, 30, 46]),
    bright: mode === 'night' ? [60, 82, 118] : (mode === 'sunset' ? [255, 202, 150] : [255, 248, 224]),
    roofs: roofsShaded,
    walls: wallsShaded,
    crowns: leaves.map(makeCrown),
    beech: makeCrown(beech),
    spruce: {
      sel: css(gLit(spruce, mode === 'night' ? 0.50 : 0.44)),
      base: css(gLit(spruce, 0.70)),
      body: css(gLit(spruce)),
      top: css(gLit(mix(spruce, [230, 244, 216], 0.16), 1.05)),
      snowCap: snow > 0.18 ? css(gLit([216, 224, 236], 0.96), Math.min(0.92, snow * 0.95)) : null,
    },
    twigs: makeCrown(twigs),
    twigStroke: css(gLit(twigs, 0.85), 0.72),
    leaf: clamp01(look.leaf),
    snow,
    trunk: css(gLit([76, 62, 50])),
    lake,
    backdrop: BACKDROP[mode],
    lamps: mode === 'night' || mode === 'sunset',
    lampScale: mode === 'night' ? 1.0 : 0.42,
    winDark: mode === 'night' ? 'rgba(16,22,36,0.56)' : (mode === 'sunset' ? 'rgba(24,30,46,0.56)' : 'rgba(34,46,62,0.58)'),
    winLitA: 'rgb(255,206,124)',
    winLitB: 'rgb(244,182,98)',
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

/** Buildings (LOD2 or legacy blocks) and trees in one list, far to near. */
function readThings(data) {
  const bldgs = [];
  if (Array.isArray(data.buildings)) {
    for (let bi = 0; bi < data.buildings.length; bi++) {
      const b = data.buildings[bi];
      const foot = toShape(b[4]);
      const up = b[3];
      let x0 = foot.x0;
      let x1 = foot.x1 + up * SHADOW[0];
      let y0 = foot.y0 - up;
      let y1 = foot.y1;
      const faces = [];
      for (const f of b[5]) {
        const s = toShape(f, 2);
        if (s.x0 < x0) x0 = s.x0;
        if (s.x1 > x1) x1 = s.x1;
        if (s.y0 < y0) y0 = s.y0;
        if (s.y1 > y1) y1 = s.y1;
        // Find lowest horizontal-ish edge for procedural window rows on walls (ft === 0)
        let wallEdge = null;
        if (f[0] === 0 && s.p.length >= 6) {
          const n = s.p.length / 2;
          let bestScore = -1;
          let topSum = 0; let topCnt = 0;
          const midY = (s.y0 + s.y1) * 0.5;
          for (let i = 0; i < n; i++) {
            const y = s.p[i * 2 + 1];
            if (y < midY) { topSum += y; topCnt++; }
          }
          const avgTop = topCnt > 0 ? topSum / topCnt : s.y0;
          for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            const ax = s.p[i * 2]; const ay = s.p[i * 2 + 1];
            const bx = s.p[j * 2]; const by = s.p[j * 2 + 1];
            const horiz = Math.abs(bx - ax);
            const avgY = (ay + by) * 0.5;
            if (horiz < 20 || avgY < midY) continue;
            const score = horiz + (avgY - midY) * 0.5;
            if (score > bestScore) {
              bestScore = score;
              const swap = ax > bx;
              const xA = swap ? bx : ax; const yA = swap ? by : ay;
              const xB = swap ? ax : bx; const yB = swap ? ay : by;
              const h = avgY - avgTop;
              if (h >= 24 && Math.hypot(xB - xA, yB - yA) >= 34) {
                wallEdge = [xA, yA, xB, yB, h];
              }
            }
          }
        }
        faces.push({ ft: f[0], lit: f[1] / 100, p: s.p, edge: wallEdge });
      }
      bldgs.push({
        kind: 0, idx: bi, far: b[0], rpal: b[1] & 7, wpal: b[2] & 7,
        up, foot: foot.p, faces, x0, x1, y0, y1,
      });
    }
  } else if (Array.isArray(data.blocks)) {
    for (let bi = 0; bi < data.blocks.length; bi++) {
      const b = data.blocks[bi];
      const s = toShape(b, 3);
      const up = b[1];
      bldgs.push({
        kind: 0, idx: bi, far: b[0], rpal: bi % 5, wpal: (bi * 3) % 7,
        up, foot: s.p, faces: [], x0: s.x0, x1: s.x1 + up * SHADOW[0], y0: s.y0 - up - b[2], y1: s.y1,
      });
    }
  }

  const trees = [];
  const t = data.trees || [];
  let x = 0; let y = 0; let far = 0;
  for (let i = 0; i < t.length; i += 4) {
    x += t[i]; y += t[i + 1]; far += t[i + 3];
    const packed = t[i + 2];
    const r = packed >> 3;
    const sp = packed & 7;
    trees.push({ kind: 1, far, x, y, r, sp: sp <= 4 ? sp : (sp % 3), x0: x - r * 1.25, x1: x + r * 2.1, y0: y - r * 3.1, y1: y + r * 0.9 });
  }

  const all = [];
  let a = 0; let b = 0;
  while (a < bldgs.length || b < trees.length) {
    if (b >= trees.length || (a < bldgs.length && bldgs[a].far >= trees[b].far)) all.push(bldgs[a++]);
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
  let world = null;
  let sheet = null;                // { w, h, light, depth, near }
  const relief = {};
  const states = new Map();
  let hole = null;
  let rawBuf = null;
  let nearBuf = null;

  async function load(base, version) {
    const [data, picture] = await Promise.all([
      fetch(`${base}data/kilchberg_surroundings.json?v=${version}`).then((r) => (r.ok ? r.json() : null)),
      fetch(`${base}assets/surroundings_relief.webp?v=${version}`).then((r) => (r.ok ? r.blob() : null))
        .then((b) => (b ? createImageBitmap(b, { colorSpaceConversion: 'none' }) : null)),
    ]).catch(() => [null, null]);
    if (!data || !picture) return false;
    const w = picture.width;
    const h = Math.floor(picture.height / 3);
    const g = makeCanvas(w, picture.height).getContext('2d', { willReadFrequently: true });
    g.drawImage(picture, 0, 0);
    const px = g.getImageData(0, 0, w, h * 3).data;
    picture.close();
    const grey = new Uint8Array(w * h * 3);
    for (let i = 0; i < grey.length; i++) grey[i] = px[i * 4];
    sheet = { w, h, light: grey.subarray(0, w * h), depth: grey.subarray(w * h, 2 * w * h), near: grey.subarray(2 * w * h) };
    const shapes = (list) => (Array.isArray(list) ? list.map((r) => toShape(r)) : []);
    world = {
      view: data.view,
      lake: shapes(data.lake),
      shore: shapes(data.shore),
      wood: shapes(data.wood),
      park: shapes(data.park),
      roadCurb: shapes(data.road_curb),
      road: shapes(data.road),
      roadMark: shapes(data.road_mark),
      path: shapes(data.path),
      railBed: shapes(data.rail_bed),
      rail: shapes(data.rail),
      things: readThings(data),
      lamps: readPoints(data.lamps || []),
      names: data.names || [],
      border: data.border || null,
      colours: data.lake_colours || {},
      pathSpec: data.light_path,
      leaf: readOutline(data.outline.leaf),
      bare: readOutline(data.outline.bare || data.outline.leaf),
    };
    return true;
  }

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

  function lightPath(g, mode, x0, y0, x1, y1) {
    const path = world.pathSpec;
    const sheen = path && path.sheen[mode];
    if (!sheen) return;
    const gx = 1 / path.size[0]; const gy = path.lean / path.size[1];
    const l = (path.width * 2.6) / (gx * gx + gy * gy);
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
      relief: relief[mode] || (relief[mode] = wash(sheet.light, (v) => (v < 128 ? [...p.dark, (128 - v) * 1.1] : [...p.bright, (v - 128) * 0.58]))),
      water: wash(sheet.depth, (v) => [...lakeColour(p, v / 255), 255]),
      veil: wash(sheet.near, (v) => [...p.backdrop, v <= 8 ? 255 : 255 - v]),
      nearFocus: wash(sheet.near, (v) => [0, 0, 0, Math.round(ramp(v, 195, 245) * 255)]),
    };
    states.set(key, st);
    if (states.size > MAX_STATES) {
      const [oldest] = states.keys();
      states.delete(oldest);
    }
    return st;
  }

  /** Sculpted 4-tone deciduous clusters, winter twigs, copper beech, or 3-tiered alpine spruce. */
  function sprite(st, r, sp) {
    const key = r * 8 + sp;
    let s = st.sprites.get(key);
    if (s) return s;
    const { pal } = st;
    const w = Math.ceil(r * 2.4 + 4);
    const h = Math.ceil((sp === 4 ? r * 3.1 : r * 2.8) + 4);
    const c = makeCanvas(w, h);
    const g = c.getContext('2d');
    const cx = w / 2;
    const ball = (bx, by, br, col) => { g.fillStyle = col; g.beginPath(); g.arc(bx, by, Math.max(0.5, br), 0, 6.2832); g.fill(); };

    if (sp === 4) {
      // Conical 3-tiered evergreen Norway spruce (stays green in bare winter!)
      const spPal = pal.spruce;
      if (r > 1.8) { g.fillStyle = pal.trunk; g.fillRect(cx - r * 0.14, h - r * 0.9 - 1, r * 0.28, r * 0.9); }
      const tiers = [
        { y: h - r * 0.72, hw: r * 0.95, hh: r * 0.95 },
        { y: h - r * 1.40, hw: r * 0.76, hh: r * 0.92 },
        { y: h - r * 2.02, hw: r * 0.54, hh: r * 0.88 },
      ];
      for (const t of tiers) {
        g.fillStyle = spPal.sel;
        g.beginPath(); g.moveTo(cx, t.y - t.hh - 0.8); g.lineTo(cx + t.hw + 0.7, t.y + 0.7); g.lineTo(cx - t.hw - 0.7, t.y + 0.7); g.closePath(); g.fill();
        g.fillStyle = spPal.base;
        g.beginPath(); g.moveTo(cx, t.y - t.hh); g.lineTo(cx + t.hw, t.y); g.lineTo(cx - t.hw, t.y); g.closePath(); g.fill();
        g.fillStyle = spPal.body;
        g.beginPath(); g.moveTo(cx, t.y - t.hh); g.lineTo(cx + t.hw * 0.15, t.y); g.lineTo(cx - t.hw * 0.92, t.y); g.closePath(); g.fill();
        g.fillStyle = spPal.top;
        g.beginPath(); g.moveTo(cx - t.hw * 0.06, t.y - t.hh * 0.92); g.lineTo(cx - t.hw * 0.15, t.y - t.hh * 0.22); g.lineTo(cx - t.hw * 0.65, t.y - t.hh * 0.14); g.closePath(); g.fill();
        if (spPal.snowCap) {
          g.fillStyle = spPal.snowCap;
          g.beginPath(); g.moveTo(cx, t.y - t.hh * 0.96); g.lineTo(cx + t.hw * 0.36, t.y - t.hh * 0.45); g.lineTo(cx - t.hw * 0.48, t.y - t.hh * 0.42); g.closePath(); g.fill();
        }
      }
      s = { c, x: cx, y: h - 1 };
      st.sprites.set(key, s);
      return s;
    }

    const bare = pal.leaf < 0.35;
    const cy = r + 2;
    if (r > 2.2) { g.fillStyle = pal.trunk; g.fillRect(cx - r * 0.11, cy + r * 0.2, r * 0.22, h - cy - r * 0.2 - 1); }

    if (bare) {
      // Crisp branching winter deciduous twigs
      g.strokeStyle = pal.twigStroke;
      g.lineWidth = Math.max(0.8, r * 0.16);
      g.lineCap = 'round';
      for (const [dx, dy] of [[-0.65, -0.5], [0.58, -0.62], [-0.25, -0.88], [0.22, -0.78], [-0.72, 0.08], [0.68, 0.04]]) {
        g.beginPath(); g.moveTo(cx, cy + r * 0.2); g.lineTo(cx + r * dx, cy + r * dy); g.stroke();
      }
      if (pal.snow > 0.25) {
        g.globalAlpha = Math.min(0.65, pal.snow * 0.65);
        ball(cx - r * 0.22, cy - r * 0.45, r * 0.32, '#d8e0ec');
        ball(cx + r * 0.35, cy - r * 0.38, r * 0.26, '#d8e0ec');
      }
      s = { c, x: cx, y: h - 1 };
      st.sprites.set(key, s);
      return s;
    }

    const tone = sp === 3 ? pal.beech : pal.crowns[sp % pal.crowns.length];
    const puffs = [
      [0, 0, 0.72],
      [-0.46, 0.08, 0.50],
      [0.44, 0.12, 0.48],
      [-0.22, -0.40, 0.46],
      [0.24, -0.34, 0.42],
    ];
    // 1. Sel-out dark silhouette
    for (const [ox, oy, rr] of puffs) ball(cx + ox * r, cy + oy * r, rr * r + 0.75, tone.sel);
    // 2. Shadow base cluster
    for (const [ox, oy, rr] of puffs) ball(cx + ox * r, cy + oy * r, rr * r, tone.base);
    // 3. Body cluster shifted toward sun (upper-left)
    for (const [ox, oy, rr] of puffs) ball(cx + (ox - 0.10) * r, cy + (oy - 0.12) * r, rr * r * 0.84, tone.body);
    // 4. Sunlit top puffs
    if (r > 1.5) {
      ball(cx - r * 0.28, cy - r * 0.38, r * 0.40, tone.top);
      ball(cx + r * 0.10, cy - r * 0.32, r * 0.28, tone.top);
    }
    s = { c, x: cx, y: h - 1 };
    st.sprites.set(key, s);
    return s;
  }

  function drawWallWindows(g, edge, bIdx, pal, level) {
    if (!edge || level > (pal.mode === 'day' ? 2 : 3)) return;
    const [xA, yA, xB, yB, h] = edge;
    const len = Math.hypot(xB - xA, yB - yA);
    const cols = Math.max(1, Math.min(8, Math.floor(len / 24)));
    const floors = Math.max(1, Math.min(8, Math.floor(h / 28)));
    const ux = xB - xA;
    const uy = yB - yA;
    const pw = 0.42 / cols;
    const ph = 0.44 / floors;
    const litProb = pal.mode === 'night' ? 0.42 : (pal.mode === 'sunset' ? 0.22 : 0);

    for (let fl = 0; fl < floors; fl++) {
      const vt = 0.16 + ((fl + 0.5) / floors) * 0.72;
      const v0 = (vt - ph * 0.5) * h;
      const v1 = (vt + ph * 0.5) * h;
      for (let col = 0; col < cols; col++) {
        const ut = (col + 0.5) / cols;
        const u0 = ut - pw * 0.5;
        const u1 = ut + pw * 0.5;
        const rnd = hash3(bIdx, fl, col);
        if (litProb > 0 && rnd < litProb) {
          g.fillStyle = rnd < litProb * 0.55 ? pal.winLitA : pal.winLitB;
        } else {
          g.fillStyle = pal.winDark;
        }
        g.beginPath();
        g.moveTo(xA + ux * u0, yA + uy * u0 - v0);
        g.lineTo(xA + ux * u1, yA + uy * u1 - v0);
        g.lineTo(xA + ux * u1, yA + uy * u1 - v1);
        g.lineTo(xA + ux * u0, yA + uy * u0 - v1);
        g.closePath();
        g.fill();
      }
    }
  }

  /** One piece of the towns (513x513), rendered with PAD=16 bleed, gentle progressive blur, fade-to-black & cutout. */
  function paint(mode, look, level, cx, cy) {
    const st = stateFor(mode, look);
    const f = 1 << level;
    const w = PIECE * f;
    const [vx0, vy0, vx1, vy1] = world.view;
    const padW = PAD * f;
    const box = { x0: cx * w - padW - f, y0: cy * w - padW - f, x1: (cx + 1) * w + padW + 2 * f, y1: (cy + 1) * w + padW + 2 * f };
    if (box.x1 < vx0 || box.x0 > vx1 || box.y1 < vy0 || box.y0 > vy1) return null;

    const { cell, full } = st.outline;
    let covered = true;
    for (let j = Math.floor((cy * w) / cell); covered && j * cell < (cy + 1) * w; j++) {
      for (let i = Math.floor((cx * w) / cell); i * cell < (cx + 1) * w; i++) {
        if (!full.has(`${i}:${j}`)) { covered = false; break; }
      }
    }
    if (covered) return null;

    const { pal } = st;
    const rawSize = PIECE + 1 + 2 * PAD;
    if (!rawBuf) rawBuf = makeCanvas(rawSize, rawSize);
    const rg = rawBuf.getContext('2d');
    const placeRaw = (ctx) => ctx.setTransform(1 / f, 0, 0, 1 / f, PAD - cx * PIECE, PAD - cy * PIECE);
    const placeOut = (ctx) => ctx.setTransform(1 / f, 0, 0, 1 / f, -cx * PIECE, -cy * PIECE);

    rg.setTransform(1, 0, 0, 1, 0, 0);
    rg.globalCompositeOperation = 'source-over';
    rg.globalAlpha = 1;
    rg.fillStyle = css(pal.backdrop);
    rg.fillRect(0, 0, rawSize, rawSize);
    placeRaw(rg);
    rg.imageSmoothingEnabled = true;
    rg.imageSmoothingQuality = 'medium';
    rg.lineJoin = 'round';
    const px = (min, real) => Math.max(min * f, real);
    const over = (ctx, img) => ctx.drawImage(img, vx0, vy0, sheet.w * RELIEF_PX, sheet.h * RELIEF_PX);

    // 1. Ground, parks, woods, roads with granite curbs & markings, footpaths, railways
    rg.save();
    rg.beginPath();
    rg.rect(vx0, vy0, vx1 - vx0, vy1 - vy0);
    rg.clip();
    rg.fillStyle = pal.ground;
    rg.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
    if (world.park.length) {
      rg.fillStyle = pal.park;
      if (trace(rg, world.park, box, true)) rg.fill();
    }
    rg.fillStyle = pal.floor;
    if (trace(rg, world.wood, box, true)) rg.fill();
    if (world.path.length) {
      rg.fillStyle = pal.path;
      if (trace(rg, world.path, box, true)) rg.fill();
    }
    if (world.roadCurb.length) {
      rg.fillStyle = pal.roadCurb;
      if (trace(rg, world.roadCurb, box, true)) rg.fill();
    }
    rg.fillStyle = pal.road;
    if (trace(rg, world.road, box, true)) rg.fill();
    if (level <= 2 && world.roadMark.length) {
      rg.save();
      rg.strokeStyle = pal.roadMark;
      rg.lineWidth = px(0.7, 2.2);
      rg.setLineDash([px(8, 28), px(8, 32)]);
      if (trace(rg, world.roadMark, box, false)) rg.stroke();
      rg.restore();
    }
    if (world.railBed.length) {
      rg.fillStyle = pal.railBed;
      if (trace(rg, world.railBed, box, true)) rg.fill();
    }
    rg.fillStyle = pal.rail;
    if (trace(rg, world.rail, box, true)) rg.fill();
    over(rg, st.relief);

    // 2. Lake Zurich
    if (trace(rg, world.lake, box, true)) {
      rg.save();
      rg.clip();
      over(rg, st.water);
      lightPath(rg, mode, box.x0, box.y0, box.x1, box.y1);
      rg.restore();
      rg.strokeStyle = pal.shore;
      rg.lineWidth = px(0.9, 6);
      if (trace(rg, world.shore, box, false)) rg.stroke();
    }

    // 3. Shadows batched in one pass
    const here = world.things.filter((t) => touches(t, box));
    rg.fillStyle = pal.shadow;
    rg.beginPath();
    for (const t of here) {
      if (t.kind === 1) {
        if (level > 3) continue;
        const sx = t.x + t.r * 1.55 * SHADOW[0];
        const sy = t.y + t.r * 1.55 * SHADOW[1];
        rg.moveTo(sx + t.r, sy);
        rg.ellipse(sx, sy, t.r, t.r * 0.56, 0, 0, 6.2832);
        continue;
      }
      const p = t.foot;
      const dx = t.up * SHADOW[0];
      const dy = t.up * SHADOW[1];
      const n = p.length;
      rg.moveTo(p[0] + dx, p[1] + dy);
      for (let i = 2; i < n; i += 2) rg.lineTo(p[i] + dx, p[i + 1] + dy);
      rg.closePath();
      for (let i = 0; i < n; i += 2) {
        const j = (i + 2) % n;
        const side = (p[j] - p[i]) * dy - (p[j + 1] - p[i + 1]) * dx;
        const a = side > 0 ? i : j;
        const b = side > 0 ? j : i;
        rg.moveTo(p[a], p[a + 1]);
        rg.lineTo(p[b], p[b + 1]);
        rg.lineTo(p[b] + dx, p[b + 1] + dy);
        rg.lineTo(p[a] + dx, p[a + 1] + dy);
        rg.closePath();
      }
    }
    rg.fill();

    // 4. Sorted 3D LOD2 buildings + multi-species trees
    for (const t of here) {
      if (t.kind === 1) {
        const r = Math.max(0.8, Math.round((t.r / f) * 2) / 2);
        const s = sprite(st, r, t.sp);
        rg.setTransform(1, 0, 0, 1, 0, 0);
        rg.drawImage(s.c, Math.round(PAD + t.x / f - cx * PIECE - s.x), Math.round(PAD + t.y / f - cy * PIECE - s.y));
        placeRaw(rg);
        continue;
      }
      const rpal = pal.roofs[t.rpal];
      const wpal = pal.walls[t.wpal];
      for (const face of t.faces) {
        const p = face.p;
        rg.beginPath();
        rg.moveTo(p[0], p[1]);
        for (let i = 2; i < p.length; i += 2) rg.lineTo(p[i], p[i + 1]);
        rg.closePath();
        if (face.ft === 0) {
          rg.fillStyle = css(mix(wpal.dim, wpal.lit, face.lit));
          rg.fill();
          if (level <= 2) {
            rg.strokeStyle = rpal.edge;
            rg.lineWidth = px(0.55, 1.1);
            rg.stroke();
          }
          drawWallWindows(rg, face.edge, t.idx, pal, level);
        } else {
          rg.fillStyle = css(mix(rpal.dim, rpal.lit, face.lit));
          rg.fill();
          if (level <= 2) {
            rg.strokeStyle = face.ft === 2 ? rpal.parapet : rpal.edge;
            rg.lineWidth = px(0.6, 1.4);
            rg.stroke();
          }
        }
      }
    }

    // 5. Night / sunset streetlamp glow pools
    if (pal.lamps) {
      const L = world.lamps;
      const sK = pal.lampScale;
      for (const [r, a] of [[155, 0.055 * sK], [86, 0.09 * sK], [42, 0.17 * sK]]) {
        rg.fillStyle = `rgba(255,196,112,${a})`;
        for (let i = 0; i < L.length; i += 2) {
          if (L[i] < box.x0 - r || L[i] > box.x1 + r || L[i + 1] < box.y0 - r || L[i + 1] > box.y1 + r) continue;
          rg.beginPath();
          rg.ellipse(L[i], L[i + 1], r, r * 0.52, 0, 0, 6.2832);
          rg.fill();
        }
      }
      rg.fillStyle = `rgba(255,222,160,${0.82 * sK})`;
      const d = px(1, 9);
      for (let i = 0; i < L.length; i += 2) {
        if (L[i] > box.x0 && L[i] < box.x1 && L[i + 1] > box.y0 && L[i + 1] < box.y1 + 60) {
          rg.fillRect(L[i] - d / 2, L[i + 1] - 48 - d / 2, d, d);
        }
      }
    }
    rg.restore();

    // 6. Composite onto output piece (513x513) with gentle progressive blur + monotonic fade-to-black
    const c = makeCanvas(PIECE + 1, PIECE + 1);
    const g = c.getContext('2d');
    const canFilter = typeof g.filter === 'string';
    const blurFar = [4.2, 3.3, 2.5, 1.8, 1.25, 0.9][Math.min(5, level)];
    const outSize = PIECE + 1;

    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = css(pal.backdrop);
    g.fillRect(0, 0, outSize, outSize);

    if (canFilter) {
      g.filter = `blur(${blurFar}px)`;
      g.drawImage(rawBuf, -PAD, -PAD);
      g.filter = 'none';
      if (level <= 3) {
        const blurNear = [1.8, 1.3, 0.9, 0.55][level];
        if (!nearBuf) nearBuf = makeCanvas(outSize, outSize);
        const ng = nearBuf.getContext('2d');
        ng.setTransform(1, 0, 0, 1, 0, 0);
        ng.globalCompositeOperation = 'source-over';
        ng.clearRect(0, 0, outSize, outSize);
        ng.filter = `blur(${blurNear}px)`;
        ng.drawImage(rawBuf, -PAD, -PAD);
        ng.filter = 'none';
        ng.globalCompositeOperation = 'destination-in';
        placeOut(ng);
        over(ng, st.nearFocus);
        g.drawImage(nearBuf, 0, 0);
      }
    } else {
      // Fallback soft blur when CanvasRenderingContext2D.filter is unavailable
      const sw = Math.max(64, Math.round(rawSize * 0.35));
      const tmp = makeCanvas(sw, sw);
      tmp.getContext('2d').drawImage(rawBuf, 0, 0, sw, sw);
      const sx = (PAD / rawSize) * sw;
      const ss = (outSize / rawSize) * sw;
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(tmp, sx, sx, ss, ss, 0, 0, outSize, outSize);
    }

    // Apply smooth distance fade-to-black AFTER blur so black never lifts
    g.save();
    placeOut(g);
    over(g, st.veil);
    g.restore();

    // 7. Punch out Kilchberg's razor-sharp silhouette
    if (!hole) hole = makeCanvas(outSize, outSize);
    const m = hole.getContext('2d');
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalCompositeOperation = 'source-over';
    m.clearRect(0, 0, outSize, outSize);
    placeOut(m);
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

  return {
    load,
    paint,
    info: () => (world ? { view: world.view, names: world.names, border: world.border } : null),
  };
}
