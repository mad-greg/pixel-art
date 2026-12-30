/**
 * Streams the picture pyramid of the diorama: fetch -> (compose the season) -> ImageBitmap -> canvas.
 *
 *   - Two tile levels (0.11 m and 0.22 m per pixel) under one overview; grid sizes come from manifest.json
 *   - A "look" (see render/seasons.js) names the pictures a tile is made of. When the look changes, tiles already on
 *     screen stay until their successor is ready and then fade over, so nothing ever flashes or goes blank
 *   - At most MAX_INFLIGHT tiles at a time, nearest to the middle of the view first; stale requests are aborted
 *   - Decoded tiles are kept in an LRU of MAX_CACHED_TILES, compressed ones up to MAX_BLOB_BYTES
 *   - Neighbouring tiles and tiles ahead of a moving camera are loaded early
 */

const LEAF_LOOK = { id: 'leaf', sets: [''], plain: '' };

const CLOSE = 1.25;                                                    // closer than this the picture is enlarged smoothly: its single points and the traces of the compression are not shown

export function createTileManager(opts = {}) {
  const assetVer = opts.assetVer || '31.1';
  const MAX_INFLIGHT = opts.maxInflight || 8;
  const MAX_CACHED_TILES = opts.maxCached || 128;
  const MAX_BLOB_BYTES = opts.maxBlobBytes || 56e6;
  const CROSSFADE_MS = opts.crossfadeMs != null ? opts.crossfadeMs : 120;
  const LOOK_FADE_MS = opts.lookFadeMs != null ? opts.lookFadeMs : 420;
  const QUICK_SPEED_PX_SEC = opts.quickSpeedPxPerSec || 1800;
  const onTileReady = opts.onTileReady || null;
  const composer = opts.composer || null;

  let activeMode = 'day';
  let look = LEAF_LOOK;
  const manifests = Object.create(null); // mode -> manifest | null

  const cache = new Map();        // key -> { bmp, width, height, readyAtMs, look, prev }
  const blobCache = new Map();    // url -> Blob
  let blobBytes = 0;
  const blobInflight = new Map(); // url -> { promise, users }
  const inflight = new Map();     // key -> { controller, mode, priority }
  const queue = new Map();        // key -> { key, mode, level, c, r, priority }
  const errorKeys = new Set();    // key|look that failed for good
  const visibleKeys = new Set();  // needed this frame, protected from eviction
  const fadingKeys = new Set();   // tiles whose previous look is still kept for the cross-fade

  let decodedCount = 0;

  const keyOf = (mode, level, c, r) => `${mode}:${level}:${c}_${r}`;
  const failed = (key) => errorKeys.has(`${key}|${look.id}`);

  // --- compressed pictures -------------------------------------------------------------------------------------------

  function setUrl(mode, set, level, c, r) {
    const folder = set.startsWith('class') ? set : `${mode}${set}`;
    const mf = manifests[mode];
    const sub = level === 'z1' ? `${(mf && mf.z1 && mf.z1.path) || 'z1'}/` : '';
    return `assets/tiles/${folder}/${sub}${c}_${r}.webp?v=${assetVer}`;
  }

  function getBlob(url, signal) {
    const have = blobCache.get(url);
    if (have) {
      blobCache.delete(url);
      blobCache.set(url, have);
      return Promise.resolve(have);
    }
    const running = blobInflight.get(url);
    if (running) return running;
    const p = fetch(url, signal ? { signal } : undefined)
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.blob();
      })
      .then((blob) => {
        blobCache.set(url, blob);
        blobBytes += blob.size;
        for (const [k, b] of blobCache) {
          if (blobBytes <= MAX_BLOB_BYTES) break;
          blobCache.delete(k);
          blobBytes -= b.size;
        }
        return blob;
      })
      .finally(() => { if (blobInflight.get(url) === p) blobInflight.delete(url); });
    if (!signal) blobInflight.set(url, p);
    return p;
  }

  async function decodePlain(blob) {
    if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = objUrl;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  async function loadTile(mode, level, c, r, forLook, signal, priority) {
    const blobs = await Promise.all(forLook.sets.map((set) => getBlob(setUrl(mode, set, level, c, r), signal)));
    if (signal && signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (forLook.plain !== null || !composer) return decodePlain(blobs[0]);
    const mf = manifests[mode];
    const lv = level === 'z1' ? mf.z1 : mf;
    const ts = lv.tileSize || 1024;
    const step = mf.width / lv.width;
    return composer.compose({ look: forLook, mode, blobs, x0: c * ts * step, y0: r * ts * step, step }, priority, signal);
  }

  // --- decoded tiles -------------------------------------------------------------------------------------------------

  function closeBitmap(bmp) {
    if (bmp && typeof bmp.close === 'function') {
      try { bmp.close(); } catch (_) {}
    }
  }

  function closeEntry(entry) {
    if (!entry) return;
    closeBitmap(entry.bmp);
    closeBitmap(entry.prev);
  }

  function evictLRU() {
    if (cache.size <= MAX_CACHED_TILES) return;
    for (const [key, entry] of cache.entries()) {
      if (cache.size <= MAX_CACHED_TILES) break;
      if (!visibleKeys.has(key)) {
        closeEntry(entry);
        cache.delete(key);
      }
    }
  }

  function storeTile(key, bmp, lookId, readyAtMs) {
    const old = cache.get(key);
    let prev = null;
    if (old) {
      closeBitmap(old.prev);
      if (visibleKeys.has(key)) {
        prev = old.bmp;
        fadingKeys.add(key);
      } else closeBitmap(old.bmp);
      cache.delete(key);
    }
    cache.set(key, {
      bmp,
      width: bmp.width || bmp.naturalWidth || 1024,
      height: bmp.height || bmp.naturalHeight || 1024,
      readyAtMs,
      look: lookId,
      prev,
    });
    decodedCount++;
    evictLRU();
  }

  function abortWhere(test) {
    for (const [key, item] of inflight.entries()) {
      if (test(item, key)) {
        item.controller.abort();
        inflight.delete(key);
      }
    }
    for (const [key, item] of queue.entries()) {
      if (test(item, key)) queue.delete(key);
    }
  }

  function setMode(mode) {
    if (activeMode === mode) return;
    activeMode = mode;
    abortWhere((item) => item.mode !== activeMode);
  }

  /** Switches the season, snow and wetness shown; tiles are renewed as they are needed. */
  function setLook(next) {
    if (!next || next.id === look.id) return false;
    look = next;
    abortWhere(() => true);
    return true;
  }

  function setManifest(mode, manifest) {
    manifests[mode] = manifest || null;
  }

  function clearAll() {
    abortWhere(() => true);
    for (const entry of cache.values()) closeEntry(entry);
    cache.clear();
    blobCache.clear();
    blobBytes = 0;
    errorKeys.clear();
    visibleKeys.clear();
  }

  function drainQueue() {
    if (inflight.size >= MAX_INFLIGHT || queue.size === 0) return;
    const candidates = Array.from(queue.values());
    if (candidates.length > MAX_INFLIGHT - inflight.size) candidates.sort((a, b) => a.priority - b.priority);

    for (let i = 0; i < candidates.length && inflight.size < MAX_INFLIGHT; i++) {
      const req = candidates[i];
      const have = cache.get(req.key);
      if (have && inflight.size >= 1 && opts.unhurried && opts.unhurried()) continue;      // there is a picture already: the new look may come bit by bit
      queue.delete(req.key);
      if ((have && have.look === look.id) || inflight.has(req.key) || failed(req.key)) continue;

      const controller = new AbortController();
      const forLook = look;
      const settle = () => {
        const cur = inflight.get(req.key);
        if (cur && cur.controller === controller) inflight.delete(req.key);
      };
      inflight.set(req.key, { controller, mode: req.mode, priority: req.priority });
      loadTile(req.mode, req.level, req.c, req.r, forLook, controller.signal, req.priority)
        .then((bmp) => {
          settle();
          if (controller.signal.aborted || (req.priority < 200 && req.mode === activeMode && !visibleKeys.has(req.key))) {
            closeBitmap(bmp);
          } else {
            storeTile(req.key, bmp, forLook.id, performance.now());
            if (onTileReady) onTileReady(req.key);
          }
          drainQueue();
        })
        .catch((err) => {
          settle();
          if (!controller.signal.aborted && (!err || err.name !== 'AbortError')) {
            errorKeys.add(`${req.key}|${forLook.id}`);
            if (onTileReady) onTileReady(req.key);
          }
          drainQueue();
        });
    }
  }

  /** Returns the tile if there is one (possibly still in the previous look) and asks for a current one if needed. */
  function requestTile(mode, level, c, r, priority) {
    const key = keyOf(mode, level, c, r);
    visibleKeys.add(key);
    const cached = cache.get(key) || null;
    if (cached) {
      cache.delete(key);
      cache.set(key, cached);
      if (cached.look === look.id) return cached;
    }
    if (failed(key)) return cached;
    const running = inflight.get(key);
    if (running) {
      if (priority < running.priority) running.priority = priority;
      return cached;
    }
    const queued = queue.get(key);
    if (!queued || priority < queued.priority) queue.set(key, { key, mode, level, c, r, priority });
    return cached;
  }

  function peekTile(mode, level, c, r) {
    const key = keyOf(mode, level, c, r);
    const entry = cache.get(key);
    if (entry) {
      visibleKeys.add(key);
      cache.delete(key);
      cache.set(key, entry);
    }
    return entry || null;
  }

  function getTileImage(mode, level, col, row) {
    const entry = requestTile(mode, level, col, row, 0);
    drainQueue();
    return entry ? entry.bmp : null;
  }

  // --- drawing -------------------------------------------------------------------------------------------------------

  /** While the view zooms, a tile that has arrived stands at once. */
  function settle(entry) {
    if (!entry.prev) entry.readyAtMs = -1e9;
  }

  /** Opacity of a tile that has just arrived; 1 once it stands alone. */
  function fadeOf(entry, nowMs, noFade) {
    if (noFade) return 1;
    return Math.min(1, Math.max(0, (nowMs - entry.readyAtMs) / (entry.prev ? LOOK_FADE_MS : CROSSFADE_MS)));
  }

  function blit(ctx, img, tx0, ty0, tw, th, snapInt) {
    if (snapInt) {
      const rx0 = Math.round(tx0);
      const ry0 = Math.round(ty0);
      ctx.drawImage(img, rx0, ry0, Math.round(tx0 + tw) - rx0, Math.round(ty0 + th) - ry0);
    } else {
      // half a pixel of overlap hides the seams at fractional zoom
      ctx.drawImage(img, tx0, ty0, tw + 0.5, th + 0.5);
    }
  }

  function drawEntry(ctx, entry, tx0, ty0, tw, th, snapInt, alpha) {
    if (alpha < 0.999) {
      if (entry.prev) blit(ctx, entry.prev, tx0, ty0, tw, th, snapInt);
      const before = ctx.globalAlpha;
      ctx.globalAlpha = before * alpha;
      blit(ctx, entry.bmp, tx0, ty0, tw, th, snapInt);
      ctx.globalAlpha = before;
      return;
    }
    blit(ctx, entry.bmp, tx0, ty0, tw, th, snapInt);
  }

  function dropFaded(nowMs, noFade) {
    for (const key of fadingKeys) {
      const e = cache.get(key);
      if (e && e.prev && !noFade && nowMs - e.readyAtMs < LOOK_FADE_MS) continue;
      if (e) {
        closeBitmap(e.prev);
        e.prev = null;
      }
      fadingKeys.delete(key);
    }
  }

  const usable = (m) => !!(m && m.width && m.height && m.cols && m.rows);

  /** Tile range of a level that covers the view; sx, sy: world pixels per level pixel. */
  function rangeOf(level, view, scale = view.scale, offX = view.offsetX, offY = view.offsetY) {
    const ts = level.tileSize || 1024;
    const sx = view.worldW / level.width;
    const sy = view.worldH / level.height;
    return {
      ts,
      sx,
      sy,
      c0: Math.max(0, Math.floor((-offX / (scale * sx)) / ts)),
      c1: Math.min(level.cols - 1, Math.floor(((view.width - offX) / (scale * sx)) / ts)),
      r0: Math.max(0, Math.floor((-offY / (scale * sy)) / ts)),
      r1: Math.min(level.rows - 1, Math.floor(((view.height - offY) / (scale * sy)) / ts)),
    };
  }

  function lodOf(mf, view, scale) {
    const ov = view.overview;
    const ovWidth = ov ? (ov.naturalWidth || ov.width || 0) : 0;
    const threshold = (typeof view.ovThreshold === 'number' && view.ovThreshold > 0) ? view.ovThreshold : ovWidth * 0.98;
    const need = usable(mf) && (!ov || (view.worldW * scale) > threshold);
    const z1 = need && usable(mf.z1) ? mf.z1 : null;
    return { need, z1, useZ1: !!(z1 && (view.worldW * scale) <= z1.width * 1.05) };
  }

  function drawTiles(ctx, view, drawOpts = {}) {
    const mode = drawOpts.mode || activeMode;
    const cacheOnly = !!drawOpts.cacheOnly;
    const mf = manifests[mode];
    const {
      width: canvasW, height: canvasH, offsetX, offsetY, scale, targetScale, worldW, worldH,
      moving = false, speedPxPerSec = 0, vx = 0, vy = 0, fixedAnimTime = null, nowMs = performance.now(),
      smoothSettleAlpha: smoothHold = 0,
    } = view;
    const live = fixedAnimTime === null;
    const noFade = !live || CROSSFADE_MS <= 0;

    if (!drawOpts.preserveVisibleKeys) visibleKeys.clear();
    if (fadingKeys.size) dropFaded(nowMs, noFade);

    const cssZoom = scale / (view.dpr || 1);
    const { need: needTiles, z1, useZ1 } = lodOf(mf, view, scale);
    const effTargetScale = targetScale || scale;
    const target = lodOf(mf, view, effTargetScale);
    // Only while the camera is actually moving (a stale residual velocity must never block loading)
    const renderQuick = moving && speedPxPerSec > QUICK_SPEED_PX_SEC;

    const res = {
      needTiles, useZ1, tileLevel: 'overview', activeMpp: mf ? mf.mpp : null,
      tilesLoaded: 0, tilesVisible: 0, tilesDeferred: 0, crossfading: false,
    };

    const paintLevel = (name, level, rg, list, snapInt) => {
      for (const { c, r, entry } of list) {
        const alpha = fadeOf(entry, nowMs, noFade);
        if (alpha < 0.999) res.crossfading = true;
        if (!drawOpts.planOnly) drawEntry(ctx, entry, offsetX + c * rg.ts * rg.sx * scale, offsetY + r * rg.ts * rg.sy * scale,
          entry.width * rg.sx * scale, entry.height * rg.sy * scale, snapInt, alpha);
      }
    };

    const collect = (name, rg, mayRequest) => {
      const list = [];
      const midC = (rg.c0 + rg.c1) * 0.5;
      const midR = (rg.r0 + rg.r1) * 0.5;
      for (let r = rg.r0; r <= rg.r1; r++) {
        for (let c = rg.c0; c <= rg.c1; c++) {
          res.tilesVisible++;
          const entry = mayRequest ? requestTile(mode, name, c, r, Math.hypot(c - midC, r - midR)) : peekTile(mode, name, c, r);
          if (entry) {
            list.push({ c, r, entry });
            res.tilesLoaded++;
            if (entry.look !== look.id) res.tilesDeferred++;
          }
        }
      }
      return list;
    };

    /** Asks for up to `limit` tiles that are not there yet around a range; already present ones are kept alive. */
    const requestRing = (name, level, rg, ring, base, limit) => {
      let asked = 0;
      const midC = (rg.c0 + rg.c1) * 0.5;
      const midR = (rg.r0 + rg.r1) * 0.5;
      for (let r = Math.max(0, rg.r0 - ring); r <= Math.min(level.rows - 1, rg.r1 + ring) && asked < limit; r++) {
        for (let c = Math.max(0, rg.c0 - ring); c <= Math.min(level.cols - 1, rg.c1 + ring) && asked < limit; c++) {
          if (c >= rg.c0 && c <= rg.c1 && r >= rg.r0 && r <= rg.r1) continue;
          const key = keyOf(mode, name, c, r);
          const have = cache.get(key);
          if ((have && have.look === look.id) || inflight.has(key) || failed(key)) { visibleKeys.add(key); continue; }
          requestTile(mode, name, c, r, base + Math.hypot(c - midC, r - midR));
          asked++;
        }
      }
      return asked;
    };

    if (needTiles && useZ1) {
      res.tileLevel = 'z1';
      res.activeMpp = z1.mpp || mf.mpp * (mf.width / z1.width);
      const rg = rangeOf(z1, view);
      const eff = scale * rg.sx;
      const snap = live && !moving && smoothHold <= 0.01 && eff >= 0.96 && Math.abs(eff - Math.round(eff)) < 0.02;
      const list = collect('z1', rg, !cacheOnly);
      ctx.imageSmoothingEnabled = snap ? false : (moving || smoothHold > 0.01 || cssZoom < 0.96 || eff < 0.98);
      ctx.imageSmoothingQuality = (live && (moving || smoothHold > 0.01 || eff >= 0.98)) ? 'medium' : 'high';
      paintLevel('z1', z1, rg, list, snap);

      if (!cacheOnly && live && !renderQuick && res.tilesLoaded >= res.tilesVisible && !res.tilesDeferred && nowMs >= 600 && inflight.size < 2) {
        const asked = requestRing('z1', z1, rg, 2, 200, 2);
        // the middle of the view one level finer, so that zooming in is instant
        if (!moving && asked === 0 && inflight.size < 2 && cache.size < MAX_CACHED_TILES - 8) {
          const half = { ...view, width: canvasW * 0.5, height: canvasH * 0.5 };
          const mid = rangeOf(mf, half, scale, offsetX - canvasW * 0.25, offsetY - canvasH * 0.25);
          if ((mid.c1 - mid.c0 + 1) * (mid.r1 - mid.r0 + 1) <= 6) {
            let n = 0;
            for (let r = mid.r0; r <= mid.r1 && n < 2; r++) {
              for (let c = mid.c0; c <= mid.c1 && n < 2; c++) {
                const key = keyOf(mode, 'l2', c, r);
                if (cache.has(key) || inflight.has(key) || failed(key)) continue;
                requestTile(mode, 'l2', c, r, 320 + Math.hypot(c - (mid.c0 + mid.c1) * 0.5, r - (mid.r0 + mid.r1) * 0.5));
                n++;
              }
            }
          }
        }
      }
    } else if (needTiles) {
      res.tileLevel = 'l2';
      const rg = rangeOf(mf, view);
      const list = collect('l2', rg, !renderQuick && !cacheOnly);
      const missing = res.tilesLoaded < res.tilesVisible;
      const fading = !noFade && list.some(({ entry }) => !entry.prev && fadeOf(entry, nowMs, false) < 1);

      // While a tile is missing or fading in, whatever is there of the coarser level shows underneath
      if ((missing || fading) && z1) {
        const zr = rangeOf(z1, view);
        const under = [];
        for (let r = zr.r0; r <= zr.r1; r++) {
          for (let c = zr.c0; c <= zr.c1; c++) {
            const entry = peekTile(mode, 'z1', c, r);
            if (entry) under.push({ c, r, entry });
          }
        }
        ctx.imageSmoothingEnabled = moving || smoothHold > 0.01 || (scale * zr.sx) < 0.98;
        ctx.imageSmoothingQuality = (live && (moving || smoothHold > 0.01)) ? 'medium' : 'high';
        for (const { c, r, entry } of under) {
          if (!drawOpts.planOnly) drawEntry(ctx, entry, offsetX + c * zr.ts * zr.sx * scale, offsetY + r * zr.ts * zr.sy * scale,
            entry.width * zr.sx * scale, entry.height * zr.sy * scale, false, 1);
        }
      }

      const snapInt = !moving && scale >= 0.95 && Math.abs(scale - Math.round(scale)) < 0.02;
      ctx.imageSmoothingEnabled = moving || smoothHold > 0.01 || cssZoom < 0.96 || cssZoom > CLOSE || scale < 0.98;
      ctx.imageSmoothingQuality = (live && (moving || smoothHold > 0.01)) ? 'medium' : 'high';
      paintLevel('l2', mf, rg, list, snapInt);

      if (!cacheOnly && !renderQuick) {
        const midC = (rg.c0 + rg.c1) * 0.5;
        const midR = (rg.r0 + rg.r1) * 0.5;
        const stepC = vx < -30 ? 1 : (vx > 30 ? -1 : 0);
        const stepR = vy < -30 ? 1 : (vy > 30 ? -1 : 0);
        if (live && !missing && !res.tilesDeferred && nowMs >= 600 && inflight.size < 2) requestRing('l2', mf, rg, 2, 200, 2);
        // the next tiles a moving camera is heading into
        if (moving && speedPxPerSec > 40 && (stepC || stepR)) {
          let ahead = 0;
          const reach = live ? 2 : 1;
          const want = (c, r, prio) => {
            if (ahead >= (live ? 10 : 4) || c < 0 || r < 0 || c >= mf.cols || r >= mf.rows) return;
            requestTile(mode, 'l2', c, r, prio);
            ahead++;
          };
          for (let k = 1; k <= reach; k++) {
            if (stepC) for (let r = rg.r0; r <= rg.r1; r++) want(stepC > 0 ? rg.c1 + k : rg.c0 - k, r, 210 + k * 10 + Math.abs(r - midR));
            if (stepR) for (let c = rg.c0; c <= rg.c1; c++) want(c, stepR > 0 ? rg.r1 + k : rg.r0 - k, 210 + k * 10 + Math.abs(c - midC));
          }
        }
      }
    }

    // Zooming in: load what the view will show at its destination
    if (!cacheOnly && !renderQuick && target.need && effTargetScale > scale * 1.08) {
      const cwx = (canvasW * 0.5 - offsetX) / Math.max(1e-6, scale);
      const cwy = (canvasH * 0.5 - offsetY) / Math.max(1e-6, scale);
      const level = target.useZ1 ? target.z1 : mf;
      const tr = rangeOf(level, view, effTargetScale, canvasW * 0.5 - cwx * effTargetScale, canvasH * 0.5 - cwy * effTargetScale);
      if ((tr.c1 - tr.c0 + 1) * (tr.r1 - tr.r0 + 1) <= 16) {
        for (let r = tr.r0; r <= tr.r1; r++) {
          for (let c = tr.c0; c <= tr.c1; c++) {
            requestTile(mode, target.useZ1 ? 'z1' : 'l2', c, r, 500 + Math.hypot(c - (tr.c0 + tr.c1) * 0.5, r - (tr.r0 + tr.r1) * 0.5));
          }
        }
      }
    }

    if (!cacheOnly) {
      const settled = !needTiles || (res.tilesLoaded >= res.tilesVisible && !res.tilesDeferred);
      let urgent = false;
      for (const [key, item] of queue.entries()) {
        if (!visibleKeys.has(key) && (moving || !settled || item.priority < 2000)) queue.delete(key);
        else if (item.priority < 200) urgent = true;
      }
      if (urgent) {
        for (const [key, item] of inflight.entries()) {
          if (!visibleKeys.has(key)) {
            item.controller.abort();
            inflight.delete(key);
          }
        }
      }
      drainQueue();
      evictLRU();
    }
    return res;
  }

  // --- parts of the picture, for the kept ground (render/ground.js) ---------------------------------------------------
  // The world's origin lies at (ox, oy) of the canvas painted on; everything looks as it does in a resting view.

  /** Which pictures a view at this scale is made of. */
  function levelAt(view, mode, scale) {
    const { need, useZ1 } = lodOf(manifests[mode], view, scale);
    return need ? (useZ1 ? 'z1' : 'l2') : 'overview';
  }

  /** `view.lodScale`: the scale that decides on the level, if it is not the one painted at. */
  function partOf(view, mode, ox, oy, rect) {
    const mf = manifests[mode];
    const { need, z1, useZ1 } = lodOf(mf, view, view.lodScale || view.scale);
    if (!need) return null;
    const level = useZ1 ? z1 : mf;
    const at = { ...view, width: rect.x1 - rect.x0, height: rect.y1 - rect.y0 };
    const range = (lv) => rangeOf(lv, at, view.scale, ox - rect.x0, oy - rect.y0);
    return { name: useZ1 ? 'z1' : 'l2', z1, range, rg: range(level) };
  }

  /** What is needed underneath the tiles inside `rect`: 0 nothing, 1 the backdrop (the world ends there), 2 the overview too. */
  function underPart(view, mode, ox, oy, rect) {
    const p = partOf(view, mode, ox, oy, rect);
    if (!p || !standing(mode, p.name, p.rg, view.nowMs, false)) return 2;
    return ox > rect.x0 || oy > rect.y0 || ox + view.worldW * view.scale < rect.x1 || oy + view.worldH * view.scale < rect.y1 ? 1 : 0;
  }

  function paintPart(g, view, mode, ox, oy, rect) {
    const p = partOf(view, mode, ox, oy, rect);
    if (!p) return;
    const { scale, nowMs } = view;
    const cssZoom = scale / (view.dpr || 1);
    const place = (e, rg, c, r, snap, alpha) => drawEntry(g, e, ox + c * rg.ts * rg.sx * scale, oy + r * rg.ts * rg.sy * scale,
      e.width * rg.sx * scale, e.height * rg.sy * scale, snap, alpha);
    const list = [];
    let whole = true;
    for (let r = p.rg.r0; r <= p.rg.r1; r++) {
      for (let c = p.rg.c0; c <= p.rg.c1; c++) {
        const e = cache.get(keyOf(mode, p.name, c, r));
        const alpha = e ? fadeOf(e, nowMs, false) : 0;
        if (!e || (!e.prev && alpha < 1)) whole = false;
        if (e) list.push([e, c, r, alpha]);
      }
    }
    g.imageSmoothingQuality = view.quick ? 'low' : 'high';
    if (p.name === 'l2' && !whole && p.z1) {
      const under = p.range(p.z1);
      g.imageSmoothingEnabled = (scale * under.sx) < 0.98;
      for (let r = under.r0; r <= under.r1; r++) {
        for (let c = under.c0; c <= under.c1; c++) {
          const e = cache.get(keyOf(mode, 'z1', c, r));
          if (e) place(e, under, c, r, false, 1);
        }
      }
    }
    const eff = p.name === 'z1' ? scale * p.rg.sx : scale;
    const snap = eff >= (p.name === 'z1' ? 0.96 : 0.95) && Math.abs(eff - Math.round(eff)) < 0.02;
    g.imageSmoothingEnabled = p.name === 'z1' && snap ? false : (cssZoom < 0.96 || cssZoom > CLOSE || eff < 0.98);
    if (p.name === 'z1' && eff >= 0.98 && !view.quick) g.imageSmoothingQuality = 'medium';
    for (const [e, c, r, alpha] of list) place(e, p.rg, c, r, snap, alpha);
  }

  let seenParts = new Map();      // key -> [tile, opacity, coarser tile underneath], as found by the last changedParts

  /** Rectangles of the tiles inside `rect` that look different from the last call. */
  function changedParts(view, mode, ox, oy, rect, fresh) {
    const before = seenParts;
    seenParts = new Map();
    const out = [];
    const p = partOf(view, mode, ox, oy, rect);
    if (!p) return out;
    const { rg } = p;
    const w = rg.ts * rg.sx * view.scale;
    const h = rg.ts * rg.sy * view.scale;
    for (let r = rg.r0; r <= rg.r1; r++) {
      for (let c = rg.c0; c <= rg.c1; c++) {
        const key = keyOf(mode, p.name, c, r);
        const e = cache.get(key) || null;
        if (e && view.atOnce) settle(e);
        const alpha = e ? fadeOf(e, view.nowMs, false) : 0;
        const coarser = !e && p.name === 'l2' ? cache.get(keyOf(mode, 'z1', c >> 1, r >> 1)) : null;
        const now = [e && e.bmp, alpha, coarser ? coarser.bmp : null];
        const was = fresh ? null : before.get(key);
        // a tile that merely left the cache is still painted: nothing coarser may replace it
        const worse = was && !e && (was[0] || !coarser);
        seenParts.set(key, worse ? was : now);
        if (was && !worse && (was[0] !== now[0] || was[1] !== alpha || (!e && was[2] !== now[2]))) {
          out.push({ x0: Math.floor(ox + c * w), y0: Math.floor(oy + r * h), x1: Math.ceil(ox + (c + 1) * w), y1: Math.ceil(oy + (r + 1) * h) });
        }
      }
    }
    return out;
  }

  /** True if finished tiles stand wherever the world shows in the view: nothing coarser is needed underneath. */
  function isWorldCovered(view, modeOverride = null) {
    const mode = modeOverride || activeMode;
    const mf = manifests[mode];
    if (!usable(mf) || view.width <= 0 || view.height <= 0 || view.scale <= 0) return false;
    const { need, z1, useZ1 } = lodOf(mf, view, view.scale);
    if (!need) return false;
    const { fixedAnimTime = null, nowMs = performance.now() } = view;
    return standing(mode, useZ1 ? 'z1' : 'l2', rangeOf(useZ1 ? z1 : mf, view), nowMs, fixedAnimTime !== null || CROSSFADE_MS <= 0);
  }

  function standing(mode, name, rg, nowMs, noFade) {
    for (let r = rg.r0; r <= rg.r1; r++) {
      for (let c = rg.c0; c <= rg.c1; c++) {
        const e = cache.get(keyOf(mode, name, c, r));
        if (!e || (!e.prev && fadeOf(e, nowMs, noFade) < 1)) return false;
      }
    }
    return true;
  }

  function isViewportCovered(view, modeOverride = null) {
    const { width, height, offsetX, offsetY, scale, worldW, worldH } = view;
    if (offsetX > 0 || offsetY > 0 || (offsetX + worldW * scale) < width || (offsetY + worldH * scale) < height) return false;
    return isWorldCovered(view, modeOverride);
  }

  // --- loading ahead -------------------------------------------------------------------------------------------------

  /** While nothing moves: decodes tiles around the view and fetches (without decoding) a wider ring. */
  function warmIdleTiles(view, warmOpts = {}) {
    const mode = warmOpts.mode || activeMode;
    const mf = manifests[mode];
    if (!usable(mf) || view.moving || view.fixedAnimTime !== null) return 0;
    const cwx = (view.width * 0.5 - view.offsetX) / Math.max(1e-6, view.scale);
    const cwy = (view.height * 0.5 - view.offsetY) / Math.max(1e-6, view.scale);
    const levels = [['l2', mf, 2100]];
    if (usable(mf.z1)) levels.unshift(['z1', mf.z1, 2000]);
    const near = [];
    const far = [];
    for (const [name, level, base] of levels) {
      const ts = level.tileSize || 1024;
      const mc = cwx / (view.worldW / level.width) / ts;
      const mr = cwy / (view.worldH / level.height) / ts;
      for (let r = Math.max(0, Math.floor(mr) - 4); r <= Math.min(level.rows - 1, Math.floor(mr) + 4); r++) {
        for (let c = Math.max(0, Math.floor(mc) - 5); c <= Math.min(level.cols - 1, Math.floor(mc) + 5); c++) {
          const key = keyOf(mode, name, c, r);
          const have = cache.get(key);
          if ((have && have.look === look.id) || inflight.has(key) || failed(key)) continue;
          const dist = Math.hypot(c + 0.5 - mc, r + 0.5 - mr);
          (dist < 3.2 ? near : far).push({ key, mode, level: name, c, r, priority: base + dist });
        }
      }
    }
    let work = 0;
    if (near.length && inflight.size < 3 && queue.size === 0 && cache.size < Math.max(32, MAX_CACHED_TILES - 24)) {
      near.sort((a, b) => a.priority - b.priority);
      for (const q of near.slice(0, warmOpts.maxEnqueue || 3)) { queue.set(q.key, q); work++; }
      drainQueue();
    } else if (far.length && blobInflight.size === 0 && blobBytes < MAX_BLOB_BYTES * 0.8) {
      far.sort((a, b) => a.priority - b.priority);
      for (const q of far) {
        if (work >= (warmOpts.maxBlobFetch || 4)) break;
        for (const set of look.sets) {
          const url = setUrl(mode, set, q.level, q.c, q.r);
          if (!blobCache.has(url)) { getBlob(url, null).catch(() => {}); work++; }
        }
      }
    }
    return work;
  }

  /**
   * Loads a list of tiles along a camera path. Each spec: { mode, level: 'z1'|'l2', col, row, decode?: boolean }.
   * At most 48 are decoded, the others only fetched.
   */
  async function prewarmTiles(tileSpecs, onProgress = null, signal = null) {
    const specs = Array.isArray(tileSpecs) ? tileSpecs : [];
    const result = { decoded: 0, blobs: 0, skipped: 0, aborted: false };
    if (!specs.length) {
      if (typeof onProgress === 'function') onProgress(1, 1);
      return result;
    }
    const maxDecode = Math.min(48, Math.max(8, MAX_CACHED_TILES - 24));
    let reserved = 0;
    let completed = 0;
    let cursor = 0;

    const runOne = async (spec) => {
      const mode = spec.mode || activeMode;
      const level = spec.level === 'l2' ? 'l2' : 'z1';
      const key = keyOf(mode, level, spec.col, spec.row);
      const forLook = look;
      if (failed(key)) { result.skipped++; return; }
      const decode = spec.decode !== false && reserved < maxDecode;
      if (decode) reserved++;
      try {
        const have = cache.get(key);
        if (have && have.look === forLook.id) {
          cache.delete(key);
          cache.set(key, have);
        } else if (decode) {
          const bmp = await loadTile(mode, level, spec.col, spec.row, forLook, signal, 100);
          if (signal && signal.aborted) { closeBitmap(bmp); return; }
          storeTile(key, bmp, forLook.id, performance.now() - LOOK_FADE_MS - 10);
        } else {
          await Promise.all(forLook.sets.map((set) => getBlob(setUrl(mode, set, level, spec.col, spec.row), signal)));
        }
        if (decode) result.decoded++; else result.blobs++;
      } catch (err) {
        if (decode) reserved--;
        if (!(signal && signal.aborted) && (!err || err.name !== 'AbortError')) errorKeys.add(`${key}|${forLook.id}`);
        result.skipped++;
      }
    };

    await Promise.all(Array.from({ length: Math.max(2, Math.min(MAX_INFLIGHT, 6)) }, async () => {
      while (cursor < specs.length && !(signal && signal.aborted)) {
        await runOne(specs[cursor++]);
        completed++;
        if (typeof onProgress === 'function' && !(signal && signal.aborted)) onProgress(completed, specs.length);
      }
    }));
    result.aborted = !!(signal && signal.aborted);
    return result;
  }

  /** Loads what this view will need, for a camera that is about to go there. */
  function ahead(view, mode = activeMode) {
    const mf = manifests[mode]; if (!usable(mf)) return; const { need, z1, useZ1 } = lodOf(mf, view, view.scale); if (!need) return;
    const name = useZ1 ? 'z1' : 'l2', rg = rangeOf(useZ1 ? z1 : mf, view); let n = 0;
    for (let r = rg.r0; r <= rg.r1; r++) for (let c = rg.c0; c <= rg.c1; c++) { const key = keyOf(mode, name, c, r), have = cache.get(key); if ((have && have.look === look.id) || inflight.has(key) || queue.has(key) || failed(key) || n++ > 40) continue; queue.set(key, { key, mode, level: name, c, r, priority: 1500 + n }); }
    drainQueue();
  }

  function getStats() {
    let stale = 0;
    for (const key of visibleKeys) {
      const e = cache.get(key);
      if (e && e.look !== look.id && !failed(key)) stale++;
    }
    return { cacheSize: cache.size, inflight: inflight.size, queued: queue.size, decodedCount, look: look.id, stale, blobMB: Math.round(blobBytes / 1e6) };
  }

  return {
    setMode, setLook, setManifest, drawTiles, warmIdleTiles, prewarmTiles, isViewportCovered, isWorldCovered, levelAt, underPart, paintPart, changedParts, getTileImage, getStats, clearAll, ahead,
  };
}
