/**
 * 16-bit 3D Z-buffer depth map loader, eroded Lake Zurich water mask,
 * elevated-deck walker depth snapping, and height-aware per-pixel occlusion masking.
 *
 * Preserves all Milestone M1 depth invariants verbatim:
 *   - depthSlopeVert = depthSlopeGround / 3.0
 *   - guarded maxVertPx = Math.max(0, Number.isFinite(extraVertPx) ? extraVertPx : 0)
 *   - unimodal evalRowD16(dyW) mirrored identically in the 3-way fast-path pre-check
 *   - per-class extraVertPx: trains 7.5, buses 6.5, ships 6.0, cars 3.0, cyclists/walkers 2.0
 */

/** RGBA of a data picture -> its arrays (depth: 16 bit in red and green, blue says whether anything stands there; ground: 16 bit, 0.1 m). */
export function unpackPicture(rgba, w, h, kind) {
  const n = w * h;
  if (kind === 'surface') {
    const codes = new Uint8Array(n);
    for (let i = 0; i < n; i++) codes[i] = rgba[i << 2];
    return { codes, w, h };
  }
  if (kind === 'ground') {
    const z = new Float32Array(n);
    for (let i = 0; i < n; i++) z[i] = 400 + ((rgba[i << 2] << 8) | rgba[(i << 2) + 1]) * 0.1;
    return { z, w, h };
  }
  const u16 = new Uint16Array(n);
  const occ = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    u16[i] = (rgba[p] << 8) | rgba[p + 1];
    occ[i] = rgba[p + 2] > 128 ? 1 : 0;
  }
  return { u16, occ, w, h };
}

/** From so many cells of the depth picture to a canvas point, their own edges are smooth enough to cut along. */
const CELL_FINE = 0.45;

export function createDepthManager() {
  let animData = null;
  let depthBare = null;   // which depth map is loaded: trees in leaf (false) or bare (true)
  let surface = null;     // Uint8Array of surface codes, same size as waterMask
  let ground = null;      // { z, w, h } heights of the ground
  let depthU16 = null;    // Uint16Array (16-bit scene depth)
  let occMask = null;     // Uint8Array (1 = 3D occluder, 0 = ground/open)
  let depthW = 0;
  let depthH = 0;
  let waterMask = null;   // Uint8Array (1 = eroded pure open water, 0 = shore/rock/boat/pier/land)
  let waterW = 0;
  let waterH = 0;
  let cachedDepthConstants = null;

  const SCRATCH_BUCKETS = [32, 64, 128, 256, 512, 2048];
  const scratchPool = new Map();
  function getScratchSlot(w, h) {
    let bw = 2048;
    let bh = 2048;
    for (let i = 0; i < SCRATCH_BUCKETS.length; i++) {
      if (SCRATCH_BUCKETS[i] >= w) { bw = SCRATCH_BUCKETS[i]; break; }
    }
    for (let i = 0; i < SCRATCH_BUCKETS.length; i++) {
      if (SCRATCH_BUCKETS[i] >= h) { bh = SCRATCH_BUCKETS[i]; break; }
    }
    const key = (bw << 12) | bh;
    let slot = scratchPool.get(key);
    if (!slot) {
      const c = document.createElement('canvas');
      c.width = bw;
      c.height = bh;
      const cctx = c.getContext('2d', { willReadFrequently: true });
      slot = { canvas: c, ctx: cctx };
      scratchPool.set(key, slot);
    }
    return slot;
  }

  const depthFrameStats = { direct: 0, fullCull: 0, partial: 0, kept: 0 };

  function computeDepthConstants(data) {
    const depthMin = (data && typeof data.depth_min === 'number') ? data.depth_min : -2400.0;
    const depthMax = (data && typeof data.depth_max === 'number') ? data.depth_max : 2400.0;
    const mppMaster = (data && typeof data.mpp === 'number') ? data.mpp : 0.11;
    const u16PerM = 65535.0 / Math.max(1.0, depthMax - depthMin);
    const depthSlopeGround = mppMaster * Math.sqrt(3) * u16PerM;
    const depthSlopeVert = depthSlopeGround / 3.0;
    const shiftY = (data && Number.isFinite(data.shift_y))
      ? data.shift_y
      : (2927.412592 * (0.25 / mppMaster));
    const c0 = (0 - depthMin) * u16PerM + depthSlopeGround * shiftY;
    const slopeZ = 2.0 * 1.16 * u16PerM;
    return { depthMin, depthMax, mppMaster, u16PerM, depthSlopeGround, depthSlopeVert, c0, slopeZ };
  }

  cachedDepthConstants = computeDepthConstants(null);

  function setAnimData(data) {
    animData = data || null;
    cachedDepthConstants = computeDepthConstants(animData);
  }

  function hasDepthMap() {
    return !!(depthU16 && occMask && depthW > 0 && depthH > 0);
  }

  function isWaterMaskReady() {
    return !!(waterMask && waterW > 0 && waterH > 0);
  }

  function isWaterUV(u, v) {
    if (!waterMask || waterW <= 0 || waterH <= 0) return true;
    const mx = Math.floor(u * waterW);
    const my = Math.floor(v * waterH);
    if (mx < 0 || mx >= waterW || my < 0 || my >= waterH) return false;
    return waterMask[my * waterW + mx] === 1;
  }

  /** Reads a picture off the main thread where possible: kind 'depth' -> { u16, occ, w, h }, 'surface' -> { codes, w, h }. */
  function readPicture(relUrl, kind) {
    const onPage = () => new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(img, 0, 0);
          resolve(unpackPicture(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, kind));
        } catch (_err) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = relUrl;
    });
    if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function' || typeof document === 'undefined') return onPage();

    return new Promise((resolve) => {
      let worker = null;
      let timerId = null;
      const finish = (result) => {
        if (timerId === null) return;
        clearTimeout(timerId);
        timerId = null;
        if (worker) worker.terminate();
        if (result) resolve(result); else onPage().then(resolve);
      };
      timerId = setTimeout(() => finish(null), 15000);
      try {
        worker = new Worker(new URL('./depth_worker.js?v=33.14', import.meta.url), { type: 'module' });
        worker.onmessage = (ev) => finish(ev.data && ev.data.ok ? ev.data.result : null);
        worker.onerror = () => finish(null);
        worker.postMessage({ url: new URL(relUrl, document.baseURI).href, kind });
      } catch (_err) {
        finish(null);
      }
    });
  }

  /** Depth of everything that can hide a vehicle or a person: with trees in leaf, or (bare) seen through the branches. */
  function loadDepthMap(assetVer = '33.6', bare = false) {
    if (depthBare === bare) return Promise.resolve();
    depthBare = bare;
    return readPicture(`assets/kilchberg_depth${bare ? '_bare' : ''}.png?v=${assetVer}`, 'depth').then((d) => {
      if (!d || depthBare !== bare) return;
      depthU16 = d.u16;
      occMask = d.occ;
      depthW = d.w;
      depthH = d.h;
    });
  }

  /** What the picture shows at every point (surface codes of the renderer: 0 outside, 5 street, 9 lake, ...). */
  function loadSurface(assetVer = '33.6') {
    return readPicture(`assets/kilchberg_surface.png?v=${assetVer}`, 'surface').then((s) => {
      if (!s) return;
      surface = s.codes;
      waterW = s.w;
      waterH = s.h;
      const lake = new Uint8Array(s.w * s.h);
      for (let y = 1; y < s.h - 1; y++) {
        for (let x = 1, i = y * s.w + 1; x < s.w - 1; x++, i++) {
          if (surface[i] === 9 && surface[i - 1] === 9 && surface[i + 1] === 9 && surface[i - s.w] === 9 && surface[i + s.w] === 9
            && surface[i - s.w - 1] === 9 && surface[i - s.w + 1] === 9 && surface[i + s.w - 1] === 9 && surface[i + s.w + 1] === 9) lake[i] = 1;
        }
      }
      waterMask = lake;
    });
  }

  /** Height of the ground at every point of the picture, one value for 32 x 32 of its pixels. */
  function loadGround(assetVer = '33.6') {
    return readPicture(`assets/kilchberg_ground.png?v=${assetVer}`, 'ground').then((g) => { if (g) ground = g; });
  }

  function groundAt(u, v) {
    if (!ground) return 440;
    const { z, w, h } = ground;
    const x = Math.min(w - 1.001, Math.max(0, u * ((animData && animData.canvas_width) || 27971) / 32 - 0.5));
    const y = Math.min(h - 1.001, Math.max(0, v * ((animData && animData.canvas_height) || 12293) / 32 - 0.5));
    const i = Math.floor(x); const j = Math.floor(y); const a = x - i; const b = y - j; const o = j * w + i;
    return (z[o] * (1 - a) + z[o + 1] * a) * (1 - b) + (z[o + w] * (1 - a) + z[o + w + 1] * a) * b;
  }

  function surfaceAt(u, v) {
    if (!surface) return 0;
    const x = Math.floor(u * waterW);
    const y = Math.floor(v * waterH);
    return (x < 0 || y < 0 || x >= waterW || y >= waterH) ? 0 : surface[y * waterW + x];
  }

  function getSurface() {
    return surface ? { codes: surface, w: waterW, h: waterH } : null;
  }

  function getDepthConstants() {
    return cachedDepthConstants;
  }

  /** Depth of somebody whose feet are at (wx, wy). `z`: height they stand at; null for the ground there. */
  const open = new WeakMap();
  /** For `thing` that never leaves its place: true if nothing in the model can ever cover any of it. Looked up once per depth picture. */
  function neverCovered(thing, wx, wy, bounds, d16, worldW, worldH) {
    if (!depthU16 || !occMask) return false;
    const old = open.get(thing);
    if (old && old.of === depthU16 && old.worldW === worldW) return old.free;
    const kx = depthW / worldW; const ky = depthH / worldH; let free = true;
    const x0 = Math.max(0, Math.floor((wx - bounds.ex) * kx) - 4); const x1 = Math.min(depthW - 1, Math.ceil((wx + bounds.ex) * kx) + 4);
    const y0 = Math.max(0, Math.floor((wy - bounds.eyUp) * ky) - 4); const y1 = Math.min(depthH - 1, Math.ceil((wy + bounds.eyDn) * ky) + 4);
    for (let y = y0; y <= y1 && free; y++) for (let x = x0; x <= x1; x++) if (occMask[y * depthW + x] && depthU16[y * depthW + x] < d16 + 2) { free = false; break; }
    open.set(thing, { of: depthU16, worldW, free });
    return free;
  }

  function evalWalkerD16(wx, wy, z, worldW, worldH, onElevatedDeck = false) {
    const dc = cachedDepthConstants;
    const zGnd = z === null ? groundAt(wx / Math.max(1, worldW), wy / Math.max(1, worldH)) : z;
    const masterH = (animData && animData.canvas_height) ? animData.canvas_height : 12373;
    const wyMaster = wy * (masterH / Math.max(1, worldH));
    let d16 = Math.round(dc.c0 - dc.depthSlopeGround * wyMaster - dc.slopeZ * (zGnd - 348.0) - 10);
    if (onElevatedDeck && depthU16 && occMask && depthW > 0 && depthH > 0) {
      const dx = Math.min(depthW - 1, Math.max(0, Math.floor((wx / Math.max(1, worldW)) * depthW)));
      const dy = Math.min(depthH - 1, Math.max(0, Math.floor((wy / Math.max(1, worldH)) * depthH)));
      const DECK_BAND = 60;
      const DECK_MARGIN = 28;
      const ref = d16;
      let deckMin = Infinity;
      for (let oy = -8; oy <= 1; oy++) {
        const yy = dy + oy;
        if (yy < 0 || yy >= depthH) continue;
        const rowOff = yy * depthW;
        for (let ox = -3; ox <= 3; ox++) {
          const xx = dx + ox;
          if (xx < 0 || xx >= depthW) continue;
          const idx = rowOff + xx;
          if (occMask[idx]) {
            const deckD16 = depthU16[idx];
            if (Math.abs(deckD16 - ref) <= DECK_BAND && deckD16 < deckMin) deckMin = deckD16;
          }
        }
      }
      if (deckMin !== Infinity) d16 = Math.min(d16, deckMin - DECK_MARGIN);
    }
    return d16;
  }

  function resetDepthStats() {
    depthFrameStats.direct = 0;
    depthFrameStats.fullCull = 0;
    depthFrameStats.partial = 0;
    depthFrameStats.kept = 0;
    newStillsPicture(stillScale);
  }

  function getDepthStats() {
    return { ...depthFrameStats };
  }

  let hiddenCells = null;                                               // kept between calls
  let smoothedCells = null;                                             // canopy-smoothed mask buffer for far-zoom strip clipping

  /** The body of something long between two points { wx, wy, d16 } of its middle line, `wide` and `high` metres; for the masks. Their depths
   *  are those of a point `raised` metres nearer than the ground. */
  function bodyBetween(a, b, wide, high, worldW, raised = 0) {
    const dc = cachedDepthConstants;
    const k = ((animData && animData.canvas_width) ? animData.canvas_width : 28024) / Math.max(1, worldW);
    const m = dc.mppMaster * k;                                         // metres per pixel of this world, across; along the ground upwards it is twice that
    const ax = (b.wx - a.wx) * m; const ay = (b.wy - a.wy) * m * 2;
    const l = Math.hypot(ax, ay) || 1;
    const ox = (-ay / l) * (wide / 2) / m; const oy = (ax / l) * (wide / 2) / (2 * m);
    const od = oy * k * dc.depthSlopeGround;
    const da = a.d16 + raised * dc.u16PerM; const db = b.d16 + raised * dc.u16PerM;
    const q = new Float64Array([a.wx - ox, a.wy - oy, da + od, b.wx - ox, b.wy - oy, db + od, b.wx + ox, b.wy + oy, db - od, a.wx + ox, a.wy + oy, da - od]);
    return { high: high * 9.13, parts: [{ q }] };
  }

  const foot = new Float64Array(4);
  /** Where the ground of a body lies in the column x: its nearest and its farthest point, each with its depth. */
  function under(q, x) {
    let yb = -Infinity; let db = 0; let yt = Infinity; let dt = 0;
    for (let i = 0; i < 12; i += 3) {
      const j = i === 9 ? 0 : i + 3;
      const x0 = q[i]; const x1 = q[j];
      if ((x < x0 && x < x1) || (x > x0 && x > x1)) continue;
      for (let e = 0; e < 2; e++) {                                     // an edge that runs up the picture has both its ends in the column
        const flat = Math.abs(x1 - x0) < 1e-6;
        const f = flat ? e : (x - x0) / (x1 - x0);
        const y = q[i + 1] + (q[j + 1] - q[i + 1]) * f; const d = q[i + 2] + (q[j + 2] - q[i + 2]) * f;
        if (y > yb) { yb = y; db = d; }
        if (y < yt) { yt = y; dt = d; }
        if (!flat) break;
      }
    }
    foot[0] = yb; foot[1] = db; foot[2] = yt; foot[3] = dt;
  }

  /**
   * Which cells of the depth picture stand in front of a body, given by the ground it covers (`body.parts`, corners [x, y, depth] of each stiff
   * part) and its height. A pixel of a wall is as far away as the foot of the wall below it, a pixel of the roof as far as the ground under it:
   * so the front of a bus that drives downhill past a wall is not mistaken for something lying behind the wall.
   * Gives back the hidden cells as [first column, last, first row, last], and whether anything is left to be seen.
   */
  const found = { x0: 0, x1: -1, y0: 0, y1: -1, clear: false };
  function hideBody(hidden, body, gx0, gy0, gw, gh, cellW, cellH, slopeGround, slopeVert, worldPerMaster) {
    const high = body.high * worldPerMaster;
    found.x0 = gw; found.x1 = -1; found.y0 = gh; found.y1 = -1; found.clear = false;
    for (let i = 0; i < gw; i++) {
      const dx = gx0 + i;
      const x = (dx + 0.5) * cellW;
      const inside = dx >= 0 && dx < depthW;
      let ready = false;
      for (let j = 0; j < gh; j++) {
        const dy = gy0 + j;
        const at = dy * depthW + dx;
        let hides = 0;
        if (inside && dy >= 0 && dy < depthH && occMask[at]) {
          if (!ready) {
            ready = true;
            for (const p of body.parts) {
              const q = p.q; let lo = Infinity; let hi = -Infinity;
              for (let k = 0; k < 12; k += 3) { if (q[k] < lo) lo = q[k]; if (q[k] > hi) hi = q[k]; }
              const c = x < lo ? lo : x > hi ? hi : x;
              under(q, c);
              p.off = Math.abs(x - c); p.yb = foot[0]; p.db = foot[1]; p.yt = foot[2]; p.dt = foot[3];
            }
          }
          const y = (dy + 0.5) * cellH;
          let depth = 0; let far = Infinity;
          for (const p of body.parts) {
            const up = p.yb - y;
            let d; let off = p.off;
            if (up <= 0) { d = p.db + up * slopeGround; off -= up; } else if (up <= high) d = p.db - up * slopeVert; else {
              const f = y + high;                                       // the ground below this piece of the roof
              if (f >= p.yt) d = p.db + ((p.dt - p.db) * (p.yb - f)) / Math.max(1e-6, p.yb - p.yt); else { d = p.dt; off += p.yt - f; }
              d -= high * slopeVert;
            }
            if (off < far - 1e-9 || (off <= far && d < depth)) { far = off; depth = d; }
          }
          hides = depth > depthU16[at] ? 1 : 0;
        }
        hidden[j * gw + i] = hides;
        if (hides) {
          if (i < found.x0) found.x0 = i;
          if (i > found.x1) found.x1 = i;
          if (j < found.y0) found.y0 = j;
          if (j > found.y1) found.y1 = j;
        } else found.clear = true;
      }
    }
    return found;
  }

  // Finished pictures of things that stand still and always look the same (parked cars), so that their mask is made once.
  const stills = new Map();
  let picture = 0;
  let stillScale = 0;
  let made = 0;                                                         // finished pictures made for this picture
  let steadyFor = 0;                                                    // pictures since the last change of zoom

  function newStillsPicture(scale) {
    made = 0;
    if (scale !== stillScale) { stillScale = scale; steadyFor = 0; } else steadyFor++;
    if ((++picture & 63) === 0) for (const [k, q] of stills) if (picture - q.used > 90) stills.delete(k);
  }


  function drawDepthMasked(ctx, cam, wx, wy, boundsOrPadW, vehD16, worldW, worldH, drawFn, extraVertPx = 4.0, groundPlane = false, still = null, body = null) {
    let ex, eyUp, eyDn;
    if (typeof boundsOrPadW === 'object' && boundsOrPadW !== null) {
      ex = boundsOrPadW.ex;
      eyUp = boundsOrPadW.eyUp;
      eyDn = boundsOrPadW.eyDn;
    } else {
      ex = eyUp = eyDn = boundsOrPadW;
    }

    const { scale, offsetX, offsetY, width: canvasW, height: canvasH } = cam;
    if (still && scale !== stillScale) newStillsPicture(scale);
    const cx = offsetX + wx * scale;
    const cy = offsetY + wy * scale;
    const padPx = Math.max(1, Math.min(4, Math.ceil(2 * scale)));
    const padX = Math.ceil(ex * scale) + padPx;
    const padUp = Math.ceil(eyUp * scale) + padPx;
    const padDn = Math.ceil(eyDn * scale) + padPx;
    if (cx + padX < 0 || cx - padX > canvasW || cy + padDn < 0 || cy - padUp > canvasH) return;

    if (!depthU16 || !occMask || !vehD16 || depthW <= 0 || depthH <= 0) {
      depthFrameStats.direct++;
      drawFn(ctx);
      return;
    }

    const old = still ? stills.get(still) : null;
    if (old && old.wx === wx && old.wy === wy && old.d16 === vehD16 && old.worldW === worldW) {
      const same = old.scale === scale && old.offsetX === offsetX && old.offsetY === offsetY;
      const by = scale / old.scale;                                     // while the view moves a picture of another size will do
      if (same || (cam.moving && !old.cut && (made < 3 ? by > 0.72 && by < 1.4 && (by === 1 || steadyFor < 9) : by > 0.4 && by < 2.6) && cx - padX - 1 > 0 && cy - padUp - 1 > 0 && cx + padX + 1 < canvasW && cy + padDn + 1 < canvasH)) {
        old.used = picture;
        depthFrameStats.kept++;
        if (old.canvas) {
          const was = ctx.imageSmoothingEnabled;
          const off = cx - old.cx;                                      // moved by whole pixels: copied sharply; by fractions: blended, like the ground
          if (old.grow !== 1 && by === 1 && Math.abs(off - Math.round(off)) < 0.01) ctx.imageSmoothingEnabled = false;
          ctx.drawImage(old.canvas, cx + (old.x - old.cx) * by, cy + (old.y - old.cy) * by, old.canvas.width * old.grow * by, old.canvas.height * old.grow * by);
          ctx.imageSmoothingEnabled = was;
        }
        return;
      }
    }

    const x0 = Math.max(0, Math.floor(cx - padX));
    const y0 = Math.max(0, Math.floor(cy - padUp));
    const x1 = Math.min(canvasW, Math.ceil(cx + padX));
    const y1 = Math.min(canvasH, Math.ceil(cy + padDn));
    const bw = x1 - x0;
    const bh = y1 - y0;
    if (bw <= 0 || bh <= 0) return;

    // Fast-path bypass of getImageData/putImageData readbacks ONLY for tiny sub-3x3px dots.
    // Never bypass at low CSS zoom (0.10x..0.22x): the 3-way row pre-check below scans only
    // a few depth pixels and returns direct/fullCull in ~98% of cases, while keeping SBB trains,
    // buses, cars, and boats cleanly occluded under viaducts, bridges, trees & buildings at ALL zooms.
    if (bw * bh < 9) {
      depthFrameStats.direct++;
      drawFn(ctx);
      return;
    }

    const dc = cachedDepthConstants;
    const depthSlopeGround = dc.depthSlopeGround;
    const depthSlopeVert = dc.depthSlopeVert;
    const masterW = (animData && animData.canvas_width) ? animData.canvas_width : 28024;
    const wScaleInv = masterW / Math.max(1, worldW);
    const invWorldScaleX = depthW / (worldW * scale);
    const invWorldScaleY = depthH / (worldH * scale);

    // Row-wise conservative 3-way pre-check over packed depthU16/occMask before touching vehScratch or getImageData().
    // dyW >= 0 (down along ground toward camera): closer by depthSlopeGround.
    // dyW < 0 (up vertically on vehicle roof): closer by depthSlopeVert, capped at excess height extraVertPx * resFactor.
    const resFactor = 0.25 / dc.mppMaster;
    const maxVertPx = Math.max(0, Number.isFinite(extraVertPx) ? extraVertPx : 0) * resFactor;
    // groundPlane: flat ground decals (lamp light pools) recede along the ground in both
    // directions, so canopies/roofs/facades standing on ground behind them still occlude.
    const evalRowD16 = (dyW) => (
      (dyW >= 0 || groundPlane)
        ? vehD16 - dyW * depthSlopeGround
        : vehD16 - Math.min(-dyW, maxVertPx) * depthSlopeVert
    );

    const rawDx0 = Math.floor((x0 - offsetX) * invWorldScaleX);
    const rawDx1 = Math.floor((x1 - 0.5 - offsetX) * invWorldScaleX);
    const rawDy0 = Math.floor((y0 - offsetY) * invWorldScaleY);
    const rawDy1 = Math.floor((y1 - 0.5 - offsetY) * invWorldScaleY);
    const dx0 = Math.max(0, rawDx0);
    const dx1 = Math.min(depthW - 1, rawDx1);
    const dy0 = Math.max(0, rawDy0);
    const dy1 = Math.min(depthH - 1, rawDy1);

    if (dx0 > dx1 || dy0 > dy1) {
      depthFrameStats.direct++;
      drawFn(ctx);
      return;
    }

    if (!body) {
      let anyFrontOcc = false;
      let anyClear = (rawDx0 < 0 || rawDx1 >= depthW || rawDy0 < 0 || rawDy1 >= depthH);
      const invDepthHWorld = worldH / depthH;
      for (let dy = dy0; dy <= dy1; dy++) {
        const wyTop = dy * invDepthHWorld;
        const wyBot = (dy + 1) * invDepthHWorld;
        const rawTop = (wyTop - wy) * wScaleInv;
        const rawBot = (wyBot - wy) * wScaleInv;
        const dTop = evalRowD16(rawTop);
        const dBot = evalRowD16(rawBot);
        const rowMinD16 = Math.min(dTop, dBot);
        const rowMaxD16 = (!groundPlane && rawTop <= 0 && rawBot >= 0) ? vehD16 : Math.max(dTop, dBot);
        const rowOff = dy * depthW;
        for (let dx = dx0; dx <= dx1; dx++) {
          const idx = rowOff + dx;
          if (occMask[idx]) {
            const sd = depthU16[idx];
            if (sd < rowMaxD16) anyFrontOcc = true;
            if (sd >= rowMinD16) anyClear = true;
          } else {
            anyClear = true;
          }
          if (anyFrontOcc && anyClear) break;
        }
        if (anyFrontOcc && anyClear) break;
      }
      if (!anyFrontOcc) {
        depthFrameStats.direct++;
        drawFn(ctx);
        return;
      }
      if (!anyClear) {
        depthFrameStats.fullCull++;
        return;
      }
    }

    // Genuine partial occlusion: clamp box to visible canvas & use tight bucketed scratch canvas
    // so tiny walkers/cars never upload a 512x384 (786 KB) software surface per entity.
    const canvasEl = ctx && ctx.canvas;
    const cw = (canvasEl && canvasEl.width > 0) ? canvasEl.width : 99999;
    const ch = (canvasEl && canvasEl.height > 0) ? canvasEl.height : 99999;
    const cx0 = Math.max(0, x0);
    const cy0 = Math.max(0, y0);
    const cx1 = Math.min(cw, x1);
    const cy1 = Math.min(ch, y1);
    const cbw = cx1 - cx0;
    const cbh = cy1 - cy0;
    if (cbw <= 0 || cbh <= 0) {
      return;
    }

    // Which cells of the depth picture stand in front, then a smooth outline between their middles.
    const gx0 = Math.floor((cx0 - offsetX) * invWorldScaleX - 0.5);
    const gy0 = Math.floor((cy0 - offsetY) * invWorldScaleY - 0.5);
    const gw = Math.floor((cx1 - offsetX) * invWorldScaleX - 0.5) - gx0 + 3;
    const gh = Math.floor((cy1 - offsetY) * invWorldScaleY - 0.5) - gy0 + 3;
    if (!hiddenCells || hiddenCells.length < gw * gh) hiddenCells = new Uint8Array(Math.max(4096, gw * gh * 2));
    const hidden = hiddenCells;
    const cellH = worldH / depthH;
    let hx0 = gw; let hx1 = -1; let hy0 = gh; let hy1 = -1;              // the cells that hide something
    if (body) {
      const f = hideBody(hidden, body, gx0, gy0, gw, gh, worldW / depthW, cellH, depthSlopeGround * wScaleInv, depthSlopeVert * wScaleInv, 1 / wScaleInv);
      if (f.x1 < 0) { depthFrameStats.direct++; drawFn(ctx); return; }
      if (!f.clear) { depthFrameStats.fullCull++; return; }
      hx0 = f.x0; hx1 = f.x1; hy0 = f.y0; hy1 = f.y1;
    }

    depthFrameStats.partial++;
    const MAX_SCRATCH = 2048;
    const worldDensityCap = scale > 1.0 ? (1.0 / scale) : 1.0;
    const scratchScale = Math.min(1.0, worldDensityCap, MAX_SCRATCH / Math.max(cbw, cbh));
    const sw = Math.min(MAX_SCRATCH, Math.max(2, Math.ceil(cbw * scratchScale)));
    const sh = Math.min(MAX_SCRATCH, Math.max(2, Math.ceil(cbh * scratchScale)));

    if (!body) for (let j = 0; j < gh; j++) {
      const dy = gy0 + j;
      const rowD16 = evalRowD16(((dy + 0.5) * cellH - wy) * wScaleInv);
      const rowOff = dy * depthW;
      for (let i = 0; i < gw; i++) {
        const dx = gx0 + i;
        const inside = dy >= 0 && dy < depthH && dx >= 0 && dx < depthW;
        const hides = inside && occMask[rowOff + dx] && rowD16 > depthU16[rowOff + dx];
        hidden[j * gw + i] = hides ? 1 : 0;
        if (hides) {
          if (i < hx0) hx0 = i;
          if (i > hx1) hx1 = i;
          if (j < hy0) hy0 = j;
          if (j > hy1) hy1 = j;
        }
      }
    }
    if (hx1 < 0) { drawFn(ctx); return; }                                // the coarse check above was too careful
    if (!still && (boundsOrPadW.part || (invWorldScaleX > CELL_FINE && invWorldScaleY > CELL_FINE))) {
      // From far away the cells are as fine as the canvas (and a crowd in the dark needs no softer edge): what is left to see is cut out of the drawing itself, without
      // copying points out of a canvas and back.
      // Whoever can draw a `part` of itself (x, y, w, h) is asked for the strips that show; for the others they become a clip.
      const part = boundsOrPadW.part;
      let mask = hidden;
      let sy0 = hy0;
      let sy1 = hy1;
      if (!part && gw >= 3 && gh >= 3) {
        const need = gw * gh;
        if (!smoothedCells || smoothedCells.length < need) smoothedCells = new Uint8Array(Math.max(4096, need * 2));
        mask = smoothedCells;
        for (let i = 0; i < gw; i++) {
          mask[i] = hidden[i];
          mask[(gh - 1) * gw + i] = hidden[(gh - 1) * gw + i];
        }
        for (let j = 1; j < gh - 1; j++) {
          const row = j * gw;
          mask[row] = hidden[row];
          mask[row + gw - 1] = hidden[row + gw - 1];
        }
        sy0 = gh;
        sy1 = -1;
        for (let j = 1; j < gh - 1; j++) {
          const row = j * gw;
          for (let i = 1; i < gw - 1; i++) {
            const idx = row + i;
            const c = hidden[idx];
            const nb = hidden[idx - gw - 1] + hidden[idx - gw] + hidden[idx - gw + 1]
              + hidden[idx - 1] + hidden[idx + 1]
              + hidden[idx + gw - 1] + hidden[idx + gw] + hidden[idx + gw + 1];
            const v = (c === 0 && nb >= 6) ? 1 : ((c === 1 && nb <= 1) ? 0 : c);
            mask[idx] = v;
            if (v) {
              if (j < sy0) sy0 = j;
              if (j > sy1) sy1 = j;
            }
          }
        }
        // Check borders as well in case an occluder touches the edge
        for (let i = 0; i < gw; i++) {
          if (mask[i]) { if (0 < sy0) sy0 = 0; if (0 > sy1) sy1 = 0; }
          if (mask[(gh - 1) * gw + i]) { if (gh - 1 < sy0) sy0 = gh - 1; if (gh - 1 > sy1) sy1 = gh - 1; }
        }
        for (let j = 1; j < gh - 1; j++) {
          if (mask[j * gw] || mask[j * gw + gw - 1]) { if (j < sy0) sy0 = j; if (j > sy1) sy1 = j; }
        }
        if (sy1 < 0) { drawFn(ctx); return; }
      }
      if (!part) { ctx.save(); ctx.beginPath(); }
      const px = (i) => Math.round(offsetX + (gx0 + i) / invWorldScaleX); const py = (j) => Math.round(offsetY + (gy0 + j) / invWorldScaleY);
      for (let i = 0; i < gw;) {                                        // upright strips of the box, columns alike taken together
        let n = i + 1;
        same: for (; n < gw; n++) for (let j = sy0; j <= sy1; j++) if (mask[j * gw + n] !== mask[j * gw + i]) break same;
        const x = i === 0 ? cx0 : px(i); const w = (n === gw ? cx1 : px(n)) - x;
        for (let j = 0; j < gh && w > 0;) {
          if (mask[j * gw + i]) { j++; continue; }
          let m = j + 1; while (m < gh && !mask[m * gw + i]) m++;
          const y = j === 0 ? cy0 : py(j); const h = (m === gh ? cy1 : py(m)) - y;
          if (h > 0) { if (part) part(ctx, x, y, w, h); else ctx.rect(x, y, w, h); }
          j = m;
        }
        i = n;
      }
      if (part) return;
      ctx.clip();
      drawFn(ctx);
      ctx.restore();
      return;
    }
    const slot = getScratchSlot(sw, sh);
    const sCanvas = slot.canvas;
    const sCtx = slot.ctx;
    const invScratch = 1 / scratchScale;
    const stepX = invScratch * invWorldScaleX;
    const stepY = invScratch * invWorldScaleY;
    const sharp = Math.max(1, 0.9 / stepX);
    const firstX = (cx0 + 0.5 * invScratch - offsetX) * invWorldScaleX - 0.5 - gx0;
    const firstY = (cy0 + 0.5 * invScratch - offsetY) * invWorldScaleY - 0.5 - gy0;

    // Only this part of the box can be touched: a hidden cell reaches as far as the middles of its neighbours.
    const px0 = hx1 < 0 || hx0 <= 1 ? 0 : Math.min(sw, Math.max(0, Math.floor((hx0 - 1 - firstX) / stepX) - 1));
    const px1 = hx1 >= gw - 3 ? sw : Math.min(sw, Math.max(0, Math.ceil((hx1 + 1 - firstX) / stepX) + 2));
    const py0 = hy1 < 0 || hy0 <= 1 ? 0 : Math.min(sh, Math.max(0, Math.floor((hy0 - 1 - firstY) / stepY) - 1));
    const py1 = hy1 >= gh - 3 ? sh : Math.min(sh, Math.max(0, Math.ceil((hy1 + 1 - firstY) / stepY) + 2));
    const pw = px1 - px0;
    const ph = py1 - py0;
    if (hx1 < 0 || pw <= 0 || ph <= 0) {
      drawFn(ctx);                                                      // the coarse check above was too careful
      return;
    }

    sCtx.clearRect(0, 0, sw, sh);
    sCtx.save();
    if (scratchScale < 1.0) sCtx.scale(scratchScale, scratchScale);
    sCtx.translate(-cx0, -cy0);
    const whole = drawFn(sCtx) === true;
    sCtx.restore();

    const imgData = sCtx.getImageData(px0, py0, pw, ph);
    const d = imgData.data;
    const u32 = new Uint32Array(d.buffer, d.byteOffset, pw * ph);
    let anyVisible = pw < sw || ph < sh;
    let anyMasked = false;

    for (let ly = py0; ly < py1; ly++) {
      const fy = Math.max(0, firstY + ly * stepY);
      const j = Math.min(gh - 2, Math.floor(fy));
      const ty = Math.min(1, fy - j);
      const upper = j * gw;
      const pixRow = (ly - py0) * pw - px0;
      for (let lx = px0; lx < px1; lx++) {
        const pixIdx = pixRow + lx;
        if (u32[pixIdx] === 0) continue;
        const p = (pixIdx << 2) + 3;
        if (d[p] === 0) continue;
        const fx = Math.max(0, firstX + lx * stepX);
        const i = Math.min(gw - 2, Math.floor(fx));
        const q = upper + i;
        const a = hidden[q]; const b = hidden[q + 1]; const c = hidden[q + gw]; const e = hidden[q + gw + 1];
        const sum = a + b + c + e;
        if (sum === 0) { anyVisible = true; continue; }
        if (sum < 4) {
          const tx = Math.min(1, fx - i);
          const cover = (a + (b - a) * tx) * (1 - ty) + (c + (e - c) * tx) * ty;
          const show = 0.5 - (cover - 0.5) * sharp;
          if (show >= 1) { anyVisible = true; continue; }
          if (show > 0) { d[p] = Math.round(d[p] * show); anyMasked = true; anyVisible = true; continue; }
        }
        d[p] = 0;
        anyMasked = true;
      }
    }
    const cut = !(cx0 > 0 && cy0 > 0 && cx1 < canvasW && cy1 < canvasH);      // at the edge of the canvas: good for this view only
    if (still && whole && (cam.moving ? !cut : steadyFor > 2)) {
      made++;
      const keep = { cut, scale, cx, cy, wx, wy, d16: vehD16, worldW, offsetX, offsetY, x: cx0, y: cy0, used: picture, canvas: null, grow: invScratch };
      if (anyVisible) {
        if (anyMasked) sCtx.putImageData(imgData, px0, py0);
        const c = document.createElement('canvas');
        c.width = sw;
        c.height = sh;
        c.getContext('2d').drawImage(sCanvas, 0, 0, sw, sh, 0, 0, sw, sh);
        keep.canvas = c;
      }
      stills.set(still, keep);
    }
    if (anyVisible) {
      if (anyMasked) {
        sCtx.putImageData(imgData, px0, py0);
      }
      if (scratchScale < 1.0) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(sCanvas, 0, 0, sw, sh, cx0, cy0, sw * invScratch, sh * invScratch);
        ctx.restore();
      } else {
        ctx.drawImage(sCanvas, 0, 0, sw, sh, cx0, cy0, cbw, cbh);
      }
    }
  }

  // ---- things that are cut out along an outline, without copying points out of a canvas and back -----------------------------------------------------------
  const covers = new WeakMap(); const ends = new Map();
  /** What stands in front of a box around (wx, wy): the outline of all that can be seen, in the points of the world, to clip with; null: nothing hides it; false: everything is hidden. */
  function coverOf(wx, wy, bounds, d16, worldW, worldH, extraVertPx) {
    const dc = cachedDepthConstants; const inv = ((animData && animData.canvas_width) || 28024) / Math.max(1, worldW); const kx = depthW / worldW; const ky = depthH / worldH; const most = extraVertPx * (0.25 / dc.mppMaster);
    const x0 = Math.floor((wx - bounds.ex) * kx) - 2; const y0 = Math.floor((wy - bounds.eyUp) * ky) - 2; const w = Math.ceil((wx + bounds.ex) * kx) + 3 - x0; const h = Math.ceil((wy + bounds.eyDn) * ky) + 3 - y0;
    if (!hiddenCells || hiddenCells.length < w * h) hiddenCells = new Uint8Array(Math.max(4096, w * h * 2));
    const q = hiddenCells; let n = 0;
    for (let j = 0; j < h; j++) {
      const dy = y0 + j; const down = ((dy + 0.5) / ky - wy) * inv; const d = down >= 0 ? d16 - down * dc.depthSlopeGround : d16 - Math.min(-down, most) * dc.depthSlopeVert; const edge = j === 0 || j === h - 1 || dy < 0 || dy >= depthH;
      for (let i = 0; i < w; i++) { const dx = x0 + i; const at = dy * depthW + dx; n += q[j * w + i] = !edge && i > 0 && i < w - 1 && dx >= 0 && dx < depthW && occMask[at] && d > depthU16[at] ? 1 : 0; }
    }
    if (!n) return null; if (n === (w - 2) * (h - 2)) return false;
    // from middle to middle of the cells: pieces of outline [from, to], the hidden side on the same hand; then joined into rings
    ends.clear(); const W = 2 * w; const link = (x, y, u, v) => ends.set(y * W + x, v * W + u);
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const o = j * w + i; const c = q[o] | (q[o + 1] << 1) | (q[o + w + 1] << 2) | (q[o + w] << 3); if (c === 0 || c === 15) continue;
      const x = 2 * i + 1; const y = 2 * j + 1; const T = [x, y - 1]; const R = [x + 1, y]; const B = [x, y + 1]; const L = [x - 1, y]; const go = (p, r) => link(p[0], p[1], r[0], r[1]);
      if (c === 1) go(T, L); else if (c === 2) go(R, T); else if (c === 3) go(R, L); else if (c === 4) go(B, R); else if (c === 5) { go(T, L); go(B, R); } else if (c === 6) go(B, T); else if (c === 7) go(B, L);
      else if (c === 8) go(L, B); else if (c === 9) go(T, B); else if (c === 10) { go(R, T); go(L, B); } else if (c === 11) go(R, B); else if (c === 12) go(L, R); else if (c === 13) go(T, R); else go(L, T);
    }
    const path = new Path2D(); const X = (p) => (x0 + 0.5 + (p % W) / 2) / kx; const Y = (p) => (y0 + 0.5 + Math.floor(p / W) / 2) / ky;
    path.rect((x0 - 2) / kx, (y0 - 2) / ky, (w + 4) / kx, (h + 4) / ky);
    while (ends.size) {
      const start = ends.keys().next().value; const ring = []; let p = start; while (ends.has(p)) { ring.push(p); const r = ends.get(p); ends.delete(p); p = r; }
      const m = ring.length; if (m < 3) continue;                       // a soft line through the middles of the pieces
      for (let i = 0; i <= m; i++) { const a = ring[i % m]; const b = ring[(i + 1) % m]; const x = (X(a) + X(b)) / 2; const y = (Y(a) + Y(b)) / 2; if (i === 0) path.moveTo(x, y); else path.quadraticCurveTo(X(a), Y(a), x, y); }
      path.closePath();
    }
    return path;
  }
  /** Draws a thing behind what stands in front of it. `d.cover` stands for a thing that never leaves its place (its outline is made once); null: it moves. */
  function drawCovered(ctx, cam, d, worldW, worldH, drawFn) {
    if (!depthU16 || !occMask) { drawFn(ctx); return; }
    let m; const old = d.cover ? covers.get(d.cover) : null;
    if (old && old.of === depthU16 && old.worldW === worldW) m = old.m; else { m = coverOf(d.wx, d.wy, d.bounds, d.d16, worldW, worldH, d.extraVertPx != null ? d.extraVertPx : 4); if (d.cover) covers.set(d.cover, { of: depthU16, worldW, m }); }
    if (m === null) { depthFrameStats.direct++; drawFn(ctx); return; } if (m === false) { depthFrameStats.fullCull++; return; }
    depthFrameStats.partial++; ctx.save(); const t = ctx.getTransform(); ctx.translate(cam.offsetX, cam.offsetY); ctx.scale(cam.scale, cam.scale); ctx.clip(m, 'evenodd'); ctx.setTransform(t); drawFn(ctx); ctx.restore();
  }

  function isOccUV(u, v) {
    if (!occMask || depthW <= 0 || depthH <= 0) return false;
    const dx = Math.floor(u * depthW);
    const dy = Math.floor(v * depthH);
    if (dx < 0 || dx >= depthW || dy < 0 || dy >= depthH) return false;
    return occMask[dy * depthW + dx] === 1;
  }

  function isElevatedWalkCorridorUV(u, v) {
    // Dorfstrasse railway viaduct bridge span & Bendlikon pier wooden deck
    if (u >= 0.460 && u <= 0.502 && v >= 0.481 && v <= 0.615) return true;
    if (u >= 0.573 && u <= 0.592 && v >= 0.568 && v <= 0.585) return true;
    return false;
  }

  /**
   * Ensure ground walkers (!onElevatedDeck and outside bridge/pier decks) never render
   * on top of foreground 3D building roofs or tree canopies when their interpolated
   * polyline/sidewalk d16 slightly underestimates terrain depth.
   */
  function guardGroundWalkerD16(u, v, rawD16, onElevatedDeck = false) {
    if (onElevatedDeck || !depthU16 || !occMask || depthW <= 0 || depthH <= 0 || !(rawD16 > 0)) {
      return rawD16;
    }
    if (isElevatedWalkCorridorUV(u, v)) return rawD16;
    const dx = Math.min(depthW - 1, Math.max(0, Math.floor(u * depthW)));
    const dy = Math.min(depthH - 1, Math.max(0, Math.floor(v * depthH)));
    let out = rawD16;
    const idx0 = dy * depthW + dx;
    if (occMask[idx0]) {
      const sd0 = depthU16[idx0];
      if (sd0 < 65000 && out <= sd0 + 36) out = sd0 + 42;
    }
    if (dy > 0) {
      const idx1 = (dy - 1) * depthW + dx;
      if (occMask[idx1]) {
        const sd1 = depthU16[idx1];
        if (sd1 < 65000 && out <= sd1 + 24) out = sd1 + 32;
      }
    }
    return out;
  }

  function isOccludedAt(wx, wy, d16, worldW, worldH) {
    if (!depthU16 || !occMask || depthW <= 0 || depthH <= 0 || !Number.isFinite(d16)) return false;
    const dx = Math.min(depthW - 1, Math.max(0, Math.floor((wx / Math.max(1, worldW)) * depthW)));
    const dy = Math.min(depthH - 1, Math.max(0, Math.floor((wy / Math.max(1, worldH)) * depthH)));
    const idx = dy * depthW + dx;
    if (!occMask[idx]) return false;
    return d16 > depthU16[idx] + 8;
  }

  /**
   * 5 longitudinal stations × 2 heights (wheel line + cabin roof) visibility estimate for small
   * vehicles at far zoom: 1 when open, 0 behind solid buildings/bridges, 0.38..0.88 behind partial foliage.
   */
  const FAR_STATIONS = [-0.85, -0.42, 0, 0.42, 0.85];
  function farVehicleVisibility(wx, wy, tx, ty, halfWorld, d16, worldW, worldH, upWorld = 0) {
    if (!depthU16 || !occMask || depthW <= 0 || depthH <= 0 || !Number.isFinite(d16)) return 1;
    const dc = cachedDepthConstants;
    const masterW = (animData && animData.canvas_width) ? animData.canvas_width : 28024;
    const wSafe = Math.max(1, worldW);
    const hSafe = Math.max(1, worldH);
    const wScaleInv = masterW / wSafe;
    const kx = depthW / wSafe;
    const ky = depthH / hSafe;
    const len = Math.hypot(tx || 0, ty || 0) || 1;
    const ux = (tx || 0) / len;
    const uy = (ty || 0) / len;
    const occAt = (x, y, d) => {
      const dx = Math.floor(x * kx);
      const dy = Math.floor(y * ky);
      if (dx < 0 || dx >= depthW || dy < 0 || dy >= depthH) return false;
      const idx = dy * depthW + dx;
      return occMask[idx] === 1 && d > depthU16[idx] + 8;
    };
    let clear = 0;
    for (let i = 0; i < FAR_STATIONS.length; i++) {
      const f = FAR_STATIONS[i];
      const px = wx + ux * f * halfWorld;
      const py = wy + uy * f * halfWorld;
      const pd16 = d16 - (uy * f * halfWorld) * wScaleInv * dc.depthSlopeGround;
      const cd16 = pd16 - (upWorld * wScaleInv) * dc.depthSlopeVert;
      if (!occAt(px, py, pd16)) clear++;
      if (!(upWorld > 0 ? occAt(px, py - upWorld, cd16) : occAt(px, py, pd16))) clear++;
    }
    const raw = clear / 10;
    if (raw >= 0.88) return 1;
    if (raw <= 0.12) return 0;
    return 0.38 + ((raw - 0.12) / 0.76) * 0.50;
  }

  function getMasks() {
    return {
      waterMask,
      waterW,
      waterH,
      occMask,
      depthU16,
      depthW,
      depthH,
      occW: depthW,
      occH: depthH,
    };
  }

  return {
    setAnimData,
    loadDepthMap,
    loadSurface,
    loadGround,
    groundAt,
    getSurface,
    surfaceAt,
    hasDepthMap,
    isWaterMaskReady,
    isWaterUV,
    isOccUV,
    isElevatedWalkCorridorUV,
    guardGroundWalkerD16,
    getDepthConstants,
    evalWalkerD16,
    neverCovered,
    drawCovered,
    isOccludedAt,
    farVehicleVisibility,
    bodyBetween,
    resetDepthStats,
    getDepthStats,
    drawDepthMasked,
    getMasks,
  };
}
