/**
 * The land around the model: the neighbouring towns as plain blocks on their real terrain, like the grey surroundings in
 * an architect's model. Streets, rails, trees and the lake carry on where Kilchberg ends; with distance everything sinks
 * into the dark backdrop.
 *
 * towns.js paints them in square pieces at the resolution of the current zoom, in a worker, with the outline of the model
 * cut out of every piece. Here the finished pieces are kept and laid over the picture; moving the view only moves pieces.
 */

import { createTownPainter, normalizeMode, PIECE, TOP } from './towns.js?v=33.12';

// Kilchberg in normalized picture coordinates (clockwise, +u right, +v down); the camera stays inside it.
export const KILCHBERG_BOUNDS_POLY = [
  [0.018, 0.345], // W/NW corner (Rueschlikon upper border / A3)
  [0.140, 0.240], // NW ridge (Stockengut / A3)
  [0.320, 0.130], // N-NW ridge (Hochweid / Zimmerberg)
  [0.505, 0.062], // N ridge (Lettenstrasse)
  [0.610, 0.044], // N apex (northernmost crest)
  [0.750, 0.060], // N-NE ridge (Sanatorium / Wollishofen border)
  [0.880, 0.175], // NE hillside (Wollishofen border)
  [0.955, 0.260], // NE shore (Moenchhof / Horn)
  [0.988, 0.455], // E Lake Zurich NE corner
  [0.985, 0.528], // E-SE Lake Zurich surface corner
  [0.335, 0.948], // S Lake Zurich SW surface corner
  [0.270, 0.785], // SW Sulzergut / Rueschlikon border
  [0.170, 0.530], // SW terrace (above strata lip)
  [0.055, 0.495], // W terrace (above strata lip)
];

const POLY_LEN = KILCHBERG_BOUNDS_POLY.length;
const POLY_CENTROID = (() => {
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < POLY_LEN; i++) {
    sx += KILCHBERG_BOUNDS_POLY[i][0];
    sy += KILCHBERG_BOUNDS_POLY[i][1];
  }
  return [sx / POLY_LEN, sy / POLY_LEN];
})();

const EDGE_EPS = 1e-9;
const INWARD_NUDGE = 1e-6;
const MAX_PIECES = 72;
const MAX_LOOKS = 4;               // looks whose coarse picture is kept (day, sunset, night and the one before)
const NAMES = {
  land: { day: 'rgba(244,240,228,0.58)', sunset: 'rgba(255,224,200,0.56)', night: 'rgba(170,196,228,0.48)' },
  lake: { day: 'rgba(204,228,246,0.44)', sunset: 'rgba(204,222,240,0.44)', night: 'rgba(140,186,228,0.38)' },
};

const PIXEL_FONT_5X7 = {
  A: [0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
  C: [0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E],
  D: [0x1E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1E],
  E: [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F],
  F: [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10],
  H: [0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
  I: [0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
  R: [0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11],
  S: [0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1B, 0x11],
  Z: [0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F],
  'Ü': [0x0A, 0x00, 0x11, 0x11, 0x11, 0x11, 0x0E],
  '-': [0x00, 0x00, 0x00, 0x0E, 0x00, 0x00, 0x00],
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
};

// Cartographic neighbor & lake labels (UV positions cleanly outside Kilchberg)

function projectPointToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= EDGE_EPS) {
    const ox = px - ax;
    const oy = py - ay;
    return { x: ax, y: ay, distSq: ox * ox + oy * oy };
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = ax + t * dx;
  const qy = ay + t * dy;
  const ox = px - qx;
  const oy = py - qy;
  return { x: qx, y: qy, distSq: ox * ox + oy * oy };
}

export function isInsideKilchberg(u, v) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) return false;
  let inside = false;
  for (let i = 0, j = POLY_LEN - 1; i < POLY_LEN; j = i++) {
    const xi = KILCHBERG_BOUNDS_POLY[i][0];
    const yi = KILCHBERG_BOUNDS_POLY[i][1];
    const xj = KILCHBERG_BOUNDS_POLY[j][0];
    const yj = KILCHBERG_BOUNDS_POLY[j][1];
    const onSeg = projectPointToSegment(u, v, xi, yi, xj, yj);
    if (onSeg.distSq <= EDGE_EPS) return true;
    const intersects = ((yi > v) !== (yj > v))
      && (u < ((xj - xi) * (v - yi)) / (yj - yi) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

export const isPointInKilchberg = isInsideKilchberg;

export function clampUvToKilchberg(u, v) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    return { u: POLY_CENTROID[0], v: POLY_CENTROID[1], clamped: true };
  }
  if (isInsideKilchberg(u, v)) {
    return { u, v, clamped: false };
  }
  let bestX = POLY_CENTROID[0];
  let bestY = POLY_CENTROID[1];
  let bestDistSq = Infinity;
  for (let i = 0, j = POLY_LEN - 1; i < POLY_LEN; j = i++) {
    const ax = KILCHBERG_BOUNDS_POLY[j][0];
    const ay = KILCHBERG_BOUNDS_POLY[j][1];
    const bx = KILCHBERG_BOUNDS_POLY[i][0];
    const by = KILCHBERG_BOUNDS_POLY[i][1];
    const proj = projectPointToSegment(u, v, ax, ay, bx, by);
    if (proj.distSq < bestDistSq) {
      bestDistSq = proj.distSq;
      bestX = proj.x;
      bestY = proj.y;
    }
  }
  const toCx = POLY_CENTROID[0] - bestX;
  const toCy = POLY_CENTROID[1] - bestY;
  const toLen = Math.hypot(toCx, toCy) || 1;
  const nu = bestX + (toCx / toLen) * INWARD_NUDGE;
  const nv = bestY + (toCy / toLen) * INWARD_NUDGE;
  if (isInsideKilchberg(nu, nv)) {
    return { u: nu, v: nv, clamped: true };
  }
  return { u: bestX, v: bestY, clamped: true };
}

// Crisp 5x7 pixel-art bitmap string renderer (zero font dependency, 100% deterministic)
function drawPixelLabel(ctx2d, text, cx, cy, pxSize, fillStyle) {
  const charStep = 7 * pxSize; // 5px glyph + 2px crisp tracking
  const totalW = text.length * charStep - 2 * pxSize;
  const x0 = Math.round(cx - totalW * 0.5);
  const y0 = Math.round(cy - 3.5 * pxSize);

  ctx2d.fillStyle = fillStyle;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const glyph = PIXEL_FONT_5X7[ch];
    if (!glyph) continue;
    const gx = x0 + i * charStep;
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      if (!bits) continue;
      const py = y0 + row * pxSize;
      for (let col = 0; col < 5; col++) {
        if (bits & (16 >> col)) {
          ctx2d.fillRect(gx + col * pxSize, py, pxSize, pxSize);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------------------------------------------------

export function createSurroundingsRenderer() {
  let info = null;                 // { view, names } once the towns are loaded
  let painter = null;              // on the page: for still pictures, or where the worker fails
  let worker = null;
  let nextId = 1;
  const running = new Map();       // id -> key of a piece being painted
  const pieces = new Map();        // 'mode|look|level:cx:cy' -> picture or null, least recently used first
  const coarse = new Map();        // 'mode|look' -> Map of its coarsest pieces, always at hand
  let current = null;              // the look on show
  let wanted = [];                 // pieces for idle moments
  let frame = 0;
  let shown = null;                // { name, mode, level } of the last view, for painting parts of it
  const stats = { skipped: true, drawMs: 0, buildMs: 0, visible: 0, built: 0, pending: 0, level: -1 };
  const now = () => performance.now();
  const drop = (c) => { if (c && c.close) c.close(); };

  let borderCache = null;          // decoded { leaf: { open, under }, bare: { open, under }, water }

  function decodeBorderRuns(runs) {
    if (!Array.isArray(runs)) return [];
    const out = [];
    for (const flat of runs) {
      if (!Array.isArray(flat) || flat.length < 4) continue;
      const n = flat.length >> 1;
      const p = new Float32Array(n * 2);
      let x = 0; let y = 0; let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (let i = 0; i < n; i++) {
        x += flat[i * 2]; y += flat[i * 2 + 1];
        p[i * 2] = x; p[i * 2 + 1] = y;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      out.push({ p, x0, y0, x1, y1 });
    }
    return out;
  }

  function getBorderCache() {
    if (borderCache) return borderCache;
    if (!info || !info.border) return null;
    borderCache = {
      leaf: { open: decodeBorderRuns(info.border.leaf?.open), under: decodeBorderRuns(info.border.leaf?.under) },
      bare: { open: decodeBorderRuns(info.border.bare?.open), under: decodeBorderRuns(info.border.bare?.under) },
      water: decodeBorderRuns(info.border.water),
    };
    return borderCache;
  }

  function traceBorder(g, runs, scale, ox, oy, worldBox) {
    let any = false;
    g.beginPath();
    for (const s of runs) {
      if (worldBox && (s.x1 < worldBox.x0 || s.x0 > worldBox.x1 || s.y1 < worldBox.y0 || s.y0 > worldBox.y1)) continue;
      const { p } = s;
      any = true;
      g.moveTo(ox + p[0] * scale, oy + p[1] * scale);
      for (let i = 2; i < p.length; i += 2) g.lineTo(ox + p[i] * scale, oy + p[i + 1] * scale);
    }
    return any;
  }

  /** Subtle-yet-noticeable Swiss cartographic dash-dot Kilchberg municipal border. */
  function paintBorder(g, scale, ox, oy, rect = null, dpr = null) {
    const bc = getBorderCache();
    if (!bc || !shown) return;
    const effDpr = (dpr && dpr > 0) ? dpr : (shown.dpr > 0 ? shown.dpr : 1);
    const zoom = scale / effDpr;
    const lw = Math.max(1.2 * effDpr, Math.min(2.3 * effDpr, 7.0 * scale));
    const padW = lw * 4 / Math.max(1e-6, scale);
    const worldBox = rect
      ? { x0: (rect.x0 - ox) / scale - padW, y0: (rect.y0 - oy) / scale - padW, x1: (rect.x1 - ox) / scale + padW, y1: (rect.y1 - oy) / scale + padW }
      : null;

    const bset = shown.bare ? bc.bare : bc.leaf;
    const mainCol = shown.mode === 'night'
      ? 'rgba(182,208,244,0.46)'
      : (shown.mode === 'sunset'
        ? 'rgba(255,210,152,0.58)'
        : (shown.snow > 0.4 ? 'rgba(218,166,74,0.62)' : 'rgba(246,226,174,0.56)'));
    const underAlpha = zoom >= 0.35 ? 0.07 : (zoom <= 0.12 ? 0.22 : 0.13);
    const underCol = shown.mode === 'night'
      ? `rgba(182,208,244,${underAlpha})`
      : (shown.mode === 'sunset'
        ? `rgba(255,210,152,${underAlpha})`
        : (shown.snow > 0.4 ? `rgba(218,166,74,${underAlpha})` : `rgba(246,226,174,${underAlpha})`));
    const waterCol = shown.mode === 'night' ? 'rgba(182,208,244,0.30)' : 'rgba(246,226,174,0.32)';

    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';

    // 1. 3D-occluded segments behind houses/trees (no casing, faint ghost at overview zoom)
    if (bset.under.length && traceBorder(g, bset.under, scale, ox, oy, worldBox)) {
      g.strokeStyle = underCol;
      g.lineWidth = lw;
      g.setLineDash([6 * lw, 4.2 * lw, 1.6 * lw, 4.2 * lw]);
      g.stroke();
    }

    // 2. Open ground municipal border (soft dark casing + crisp Swiss dash-dot line)
    if (bset.open.length && traceBorder(g, bset.open, scale, ox, oy, worldBox)) {
      g.setLineDash([]);
      g.strokeStyle = 'rgba(10,14,22,0.34)';
      g.lineWidth = lw + 1.4 * effDpr;
      g.stroke();
      g.strokeStyle = mainCol;
      g.lineWidth = lw;
      g.setLineDash([7 * lw, 4.2 * lw, 1.8 * lw, 4.2 * lw]);
      g.stroke();
    }

    // 3. Short 65 m offshore endpoint ticks at Horn & Sulzergut
    if (bc.water.length && traceBorder(g, bc.water, scale, ox, oy, worldBox)) {
      g.strokeStyle = waterCol;
      g.lineWidth = Math.max(1.0 * effDpr, lw * 0.9);
      g.setLineDash([4 * lw, 4 * lw]);
      g.stroke();
    }

    g.restore();
  }

  function paintHere(version) {
    worker = null;
    running.clear();
    painter = createTownPainter();
    return painter.load('', version).then(() => { info = painter.info(); return !!info; }).catch(() => false);
  }

  /** opts.still: everything is painted on the page, at once, as a still picture needs it. */
  function load(version, opts = {}) {
    if (opts.still || typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function') return paintHere(version);
    return new Promise((resolve) => {
      const giveUp = () => resolve(paintHere(version));
      try {
        worker = new Worker(new URL(`./towns_worker.js?v=${version}`, import.meta.url), { type: 'module' });
      } catch (_) {
        giveUp();
        return;
      }
      worker.onerror = () => { if (worker) worker.terminate(); giveUp(); };
      worker.onmessage = (ev) => {
        const m = ev.data;
        if ('info' in m) {
          info = m.info;
          if (info) resolve(true); else giveUp();
          return;
        }
        const key = running.get(m.id);
        running.delete(m.id);
        stats.buildMs = m.ms;
        if (key) store(key, m.bmp); else drop(m.bmp);
      };
      worker.postMessage({ load: new URL('.', document.baseURI).href, version });
    });
  }

  function store(key, c) {
    const [mode, id, place] = key.split('|');
    const look = `${mode}|${id}`;
    stats.built++;
    if (place.startsWith(`${TOP}:`)) {
      if (coarse.has(look)) coarse.get(look).set(place, c); else drop(c);
      return;
    }
    pieces.set(key, c);
    if (pieces.size > MAX_PIECES) {
      const [oldest] = pieces.keys();
      drop(pieces.get(oldest));
      pieces.delete(oldest);
    }
  }

  const busy = (key) => { for (const k of running.values()) if (k === key) return true; return false; };

  /** Orders a piece from the worker, or paints it here if `limit` allows. */
  function request(mode, look, level, cx, cy, here) {
    const key = `${mode}|${look.id}|${level}:${cx}:${cy}`;
    if (worker) {
      if (!busy(key)) {
        running.set(nextId, key);
        worker.postMessage({ id: nextId++, mode, look, level, cx, cy });
      }
      return false;
    }
    if (!painter || !here) return false;
    const t0 = now();
    store(key, painter.paint(mode, look, level, cx, cy));
    stats.buildMs = now() - t0;
    return true;
  }

  /** The whole surroundings at the coarsest level; true once they stand. */
  function prepare(mode, look, limitMs) {
    const name = `${mode}|${look.id}`;
    let set = coarse.get(name);
    if (!set) {
      set = new Map();
      coarse.set(name, set);
      if (coarse.size > MAX_LOOKS) {
        const old = [...coarse.keys()].find((k) => k !== name && k !== (current && current.name));
        for (const c of coarse.get(old).values()) drop(c);
        coarse.delete(old);
        for (const [k, c] of pieces) if (k.startsWith(`${old}|`)) { drop(c); pieces.delete(k); }
      }
    }
    const w = PIECE << TOP;
    const [x0, y0, x1, y1] = info.view;
    const t0 = now();
    let done = true;
    for (let cy = Math.floor(y0 / w); cy * w < y1; cy++) {
      for (let cx = Math.floor(x0 / w); cx * w < x1; cx++) {
        if (set.has(`${TOP}:${cx}:${cy}`)) continue;
        if (!request(mode, look, TOP, cx, cy, now() - t0 < limitMs)) done = false;
      }
    }
    return done;
  }

  function buildForMode(mode, look) {
    if (info && look) prepare(normalizeMode(mode), look, Infinity);
  }

  /** Work for idle moments: pieces just outside the view. */
  function idleBuild(budgetMs = 8) {
    const t0 = now();
    while (wanted.length && (worker ? running.size < 2 : now() - t0 < budgetMs * 0.5)) {
      const q = wanted.shift();
      if (!pieces.has(q.key)) request(q.mode, q.look, q.level, q.cx, q.cy, true);
    }
  }

  function draw(g, cam, viewW, viewH, worldW, worldH, wantedMode, wantedLook, opts = null) {
    stats.visible = 0;
    stats.built = 0;
    stats.pending = 0;
    if (!info || !wantedLook || !(cam.scale > 0) || viewW <= 0 || viewH <= 0) return false;
    const t0 = now();
    const o = opts || {};
    const sync = !!o.syncBuild && !worker;
    frame++;

    // the look that was asked for, or the one before until it stands
    let show = { mode: normalizeMode(wantedMode), look: wantedLook };
    show.name = `${show.mode}|${show.look.id}`;
    if (prepare(show.mode, show.look, sync ? Infinity : 5)) {
      if (!o.second) current = show;
    } else {
      stats.pending++;
      if (o.second || !current || !coarse.has(current.name)) return false;
      show = current;
    }

    const sc = cam.scale;
    const level = Math.max(0, Math.min(TOP, Math.floor(Math.log2(1 / sc) + 0.35)));
    stats.level = level;

    if (!o.second) shown = { name: show.name, mode: show.mode, level, bare: show.look.leaf < 0.5, snow: show.look.snow || 0, dpr: cam.dpr > 0 ? cam.dpr : 1 };
    lay(o.planOnly ? null : g, cam, viewW, viewH, show, level, o, sync);
    stats.skipped = stats.visible === 0;
    stats.drawMs = now() - t0;
    return true;
  }

  // --- parts of the picture, for the kept ground (ground.js); the world's origin lies at (ox, oy) of the canvas --------

  function eachPart(ox, oy, scale, rect, fn) {
    const { name, level } = shown;
    const s = (PIECE << level) * scale;
    if (level === TOP) {
      for (const [k, c] of coarse.get(name) || []) { const [, cx, cy] = k.split(':'); fn(k, c, +cx, +cy, s); }
      return;
    }
    for (let cy = Math.floor((rect.y0 - oy) / s); oy + cy * s < rect.y1; cy++) {
      for (let cx = Math.floor((rect.x0 - ox) / s); ox + cx * s < rect.x1; cx++) {
        const key = `${name}|${level}:${cx}:${cy}`;
        fn(key, pieces.get(key), cx, cy, s);
      }
    }
  }

  function paintPart(g, scale, ox, oy, rect, quick = false) {
    const far = shown && coarse.get(shown.name);
    if (!far) return;
    const { level } = shown;
    const cam = { scale, offsetX: ox, offsetY: oy };
    const e = ((PIECE + 1) << level) * scale;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = quick ? 'low' : 'medium';
    eachPart(ox, oy, scale, rect, (_key, c, cx, cy, s) => {
      if (c) g.drawImage(c, ox + cx * s, oy + cy * s, e, e);
      else if (c === undefined && level !== TOP) standIn(g, cam, far, level, { cx, cy });
    });
    paintBorder(g, scale, ox, oy, rect, shown.dpr);
  }

  /** All the towns around, coarsely, over a small picture of the whole map; `scale`: its pixels per pixel of the map. */
  function paintAll(g, scale) {
    const far = shown && coarse.get(shown.name), s = (PIECE << TOP) * scale, e = ((PIECE + 1) << TOP) * scale; if (!far) return false;
    for (const [k, c] of far) if (c) { const [, cx, cy] = k.split(':'); g.drawImage(c, cx * s, cy * s, e, e); }
    paintBorder(g, scale, 0, 0, null, 1);
    return true;
  }

  let seenParts = new Map();       // piece -> picture, as found by the last changedParts

  /** Rectangles of the pieces inside `rect` that look different from the last call. */
  function changedParts(scale, ox, oy, rect, fresh) {
    const before = seenParts;
    seenParts = new Map();
    const out = [];
    if (!shown) return out;
    eachPart(ox, oy, scale, rect, (key, c, cx, cy, s) => {
      const known = !fresh && before.has(key);
      const was = known ? before.get(key) : c;
      seenParts.set(key, c === undefined ? was : c);
      if (known && c !== undefined && was !== c) {
        out.push({ x0: Math.floor(ox + cx * s), y0: Math.floor(oy + cy * s), x1: Math.ceil(ox + (cx + 1) * s), y1: Math.ceil(oy + (cy + 1) * s) });
      }
    });
    return out;
  }

  /** The names of the towns, for the view as it was last drawn. */
  function paintNames(g, cam, viewW, viewH) {
    if (info && shown) drawNames(g, cam, viewW, viewH, shown.mode);
  }

  /** Lays the pieces of a view over the picture and orders the missing ones; without `g` it only orders. */
  function lay(g, cam, viewW, viewH, show, level, o, sync) {
    const sc = cam.scale;
    stats.visible = 0;
    const smooth = g ? g.imageSmoothingEnabled : false;
    if (g) {
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'medium';
    }
    const put = (c, lv, cx, cy) => {
      stats.visible++;
      if (!g) return;
      const s = (PIECE << lv) * sc;
      const e = ((PIECE + 1) << lv) * sc;
      g.drawImage(c, cam.offsetX + cx * s, cam.offsetY + cy * s, e, e);
    };
    const far = coarse.get(show.name);
    if (level === TOP) {
      for (const [k, c] of far) if (c) { const [, cx, cy] = k.split(':'); put(c, TOP, +cx, +cy); }
      wanted = [];
    } else {
      const w = PIECE << level;
      const at = (v) => Math.floor(v / w);
      const cx0 = at(-cam.offsetX / sc); const cx1 = at((viewW - cam.offsetX) / sc);
      const cy0 = at(-cam.offsetY / sc); const cy1 = at((viewH - cam.offsetY) / sc);
      const mx = (cx0 + cx1) / 2; const my = (cy0 + cy1) / 2;
      const missing = [];
      const around = [];
      for (let cy = cy0 - 1; cy <= cy1 + 1; cy++) {
        for (let cx = cx0 - 1; cx <= cx1 + 1; cx++) {
          const key = `${show.name}|${level}:${cx}:${cy}`;
          const inView = cx >= cx0 && cx <= cx1 && cy >= cy0 && cy <= cy1;
          if (pieces.has(key)) {
            if (!inView) continue;
            const c = pieces.get(key);
            pieces.delete(key);
            pieces.set(key, c);
            if (c) put(c, level, cx, cy);
          } else (inView ? missing : around).push({ cx, cy, key, level, mode: show.mode, look: show.look, d: Math.hypot(cx - mx, cy - my) });
        }
      }
      missing.sort((a, b) => a.d - b.d);
      // the worker takes a few at a time; on the page one per frame while the view rests, every third one while it moves
      let allow = sync ? missing.length : (worker ? Math.max(0, 4 - running.size) : (!o.deferBuild || frame % 3 === 0 ? 1 : 0));
      for (const q of missing) {
        if (allow > 0) {
          if (request(q.mode, q.look, level, q.cx, q.cy, true)) {
            const c = pieces.get(q.key);
            if (c) { put(c, level, q.cx, q.cy); allow--; }
            continue;
          }
          allow--;
        }
        stats.pending++;
        if (g) standIn(g, cam, far, level, q);
      }
      around.sort((a, b) => a.d - b.d);
      wanted = missing.length || (cx1 - cx0 + 3) * (cy1 - cy0 + 3) > MAX_PIECES ? [] : around;
    }
    if (!g) return;
    g.imageSmoothingEnabled = smooth;
    paintBorder(g, sc, cam.offsetX, cam.offsetY, { x0: 0, y0: 0, x1: viewW, y1: viewH }, cam.dpr > 0 ? cam.dpr : 1);
    drawNames(g, cam, viewW, viewH, show.mode);
  }

  /** Until a piece is ready, the same part of the coarse picture stands in for it. */
  function standIn(g, cam, far, level, q) {
    const k = TOP - level;
    const c = far.get(`${TOP}:${q.cx >> k}:${q.cy >> k}`);
    if (!c) return;
    const part = PIECE >> k;
    const s = (PIECE << level) * cam.scale;
    g.drawImage(c, (q.cx - ((q.cx >> k) << k)) * part, (q.cy - ((q.cy >> k) << k)) * part, part, part, cam.offsetX + q.cx * s, cam.offsetY + q.cy * s, s + 0.5, s + 0.5);
  }

  function drawNames(g, cam, viewW, viewH, mode) {
    const dpr = cam.dpr > 0 ? cam.dpr : 1;
    const zoom = cam.scale / dpr;
    if (zoom > 0.36) return;
    const size = Math.max(1, Math.round((zoom < 0.18 ? 2 : 3) * dpr));
    for (const [text, x, y] of info.names) {
      const sx = cam.offsetX + x * cam.scale;
      const sy = cam.offsetY + y * cam.scale;
      const half = text.length * 3.5 * size + 8 * dpr;                  // only names that fit into the view
      if (sx < half || sx > viewW - half || sy < 24 * dpr || sy > viewH - 24 * dpr) continue;
      drawPixelLabel(g, text, sx, sy, size, NAMES[text === 'ZÜRICHSEE' ? 'lake' : 'land'][mode]);
    }
  }

  function getDebugState() {
    return {
      enabled: true,
      clampedToKilchberg: true,
      maskReady: !!info,
      architecture: 'neighbouring-towns',
      cachedModes: [...coarse.keys()],
      inWorker: !!worker,
      lastSkipped: stats.skipped,
      lastDrawMs: stats.drawMs,
      lastBuildMs: stats.buildMs,
      level: stats.level,
      collarChunksCached: pieces.size,
      collarChunksVisible: stats.visible,
      collarChunksBuiltLastFrame: stats.built,
      collarChunksPending: stats.pending,
    };
  }

  return {
    load,
    buildForMode,
    draw,
    paintPart,
    changedParts,
    paintNames,
    paintBorder,
    paintAll,
    getShown: () => (shown ? `${shown.name}|${shown.level}` : ''),
    idleBuild,
    isMaskReady: () => !!info,
    getPendingCollarChunks: () => stats.pending,
    isInsideKilchberg,
    isPointInKilchberg: isInsideKilchberg,
    clampUvToKilchberg,
    KILCHBERG_BOUNDS_POLY,
    getDebugState,
    getStats: getDebugState,
  };
}
