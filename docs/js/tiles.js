/**
 * Async off-main-thread ImageBitmap tile pyramid streamer for the Kilchberg diorama.
 *
 * Features:
 *   - Off-main-thread decode: fetch() -> blob() -> createImageBitmap(blob) with HTMLImageElement.decode() fallback
 *   - Bounded concurrency (MAX_INFLIGHT = 8) + AbortController for stale off-viewport tiles
 *   - Viewport-center priority queue + LRU eviction (MAX_CACHED_TILES = 128) calling bmp.close()
 *   - Target-zoom LOD prefetch on frame 1 (bounded strictly to target viewport; 0 L2 tiles at Fit for T2.FA3.11)
 *   - Velocity-gated heavy decode (renderQuick during fast flicks)
 *   - +0.5 px seam overlap, adaptive imageSmoothingQuality, and 120 ms crossfade (bypassed when fixedAnimTime !== null)
 *   - Reads all tile grid dimensions dynamically from manifest.json
 */

export function createTileManager(opts = {}) {
  const assetVer = opts.assetVer || '19.5';
  const MAX_INFLIGHT = opts.maxInflight || 8;
  const MAX_CACHED_TILES = opts.maxCached || 128;
  const CROSSFADE_MS = opts.crossfadeMs != null ? opts.crossfadeMs : 120;
  const QUICK_SPEED_PX_SEC = opts.quickSpeedPxPerSec || 1800;
  const onTileReady = opts.onTileReady || null;

  let activeMode = 'day';
  const manifests = Object.create(null); // mode -> manifest | null

  // LRU cache of decoded GPU ImageBitmaps: key -> { bmp, width, height, readyAtMs }
  const cache = new Map();
  // In-memory compressed WebP Blob cache (all 462 tiles of a mode ~33MB, zero GPU RAM!)
  const MAX_BLOB_CACHE = opts.maxBlobCache || 500;
  const blobCache = new Map();
  const blobInflight = new Map(); // key -> AbortController
  // Active fetches: key -> { controller, mode, priority }
  const inflight = new Map();
  // Pending queue: key -> { key, url, mode, priority }
  const queue = new Map();
  // Permanent 404/error keys so we don't spin
  const errorKeys = new Set();
  // Keys needed in the current frame (protected from LRU eviction)
  const visibleKeys = new Set();

  let decodedCount = 0;

  function storeBlob(key, blob) {
    if (!key || !blob) return;
    if (blobCache.has(key)) {
      blobCache.delete(key);
    } else if (blobCache.size >= MAX_BLOB_CACHE) {
      const oldest = blobCache.keys().next().value;
      if (oldest !== undefined) blobCache.delete(oldest);
    }
    blobCache.set(key, blob);
  }

  function setMode(mode) {
    if (activeMode === mode) return;
    activeMode = mode;
    // Abort any in-flight fetches from the previous mode and clear stale queue entries
    for (const [key, item] of inflight.entries()) {
      if (item.mode !== activeMode) {
        try { item.controller.abort(); } catch (_) {}
        inflight.delete(key);
      }
    }
    for (const [key, item] of queue.entries()) {
      if (item.mode !== activeMode) {
        queue.delete(key);
      }
    }
    for (const [key, ctrl] of blobInflight.entries()) {
      if (!key.startsWith(`${activeMode}:`)) {
        try { ctrl.abort(); } catch (_) {}
        blobInflight.delete(key);
      }
    }
  }

  function setManifest(mode, manifest) {
    manifests[mode] = manifest || null;
  }

  function closeEntry(entry) {
    if (entry && entry.bmp && typeof entry.bmp.close === 'function') {
      try { entry.bmp.close(); } catch (_) {}
    }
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

  function clearAll() {
    for (const item of inflight.values()) {
      try { item.controller.abort(); } catch (_) {}
    }
    inflight.clear();
    for (const ctrl of blobInflight.values()) {
      try { ctrl.abort(); } catch (_) {}
    }
    blobInflight.clear();
    queue.clear();
    for (const entry of cache.values()) {
      closeEntry(entry);
    }
    cache.clear();
    blobCache.clear();
    errorKeys.clear();
    visibleKeys.clear();
  }

  async function fetchAndDecode(url, signal, key = null) {
    let blob = key ? blobCache.get(key) : null;
    if (!blob) {
      const resp = await fetch(url, { signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      blob = await resp.blob();
      if (signal && signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (key) storeBlob(key, blob);
    } else if (signal && signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (typeof createImageBitmap === 'function') {
      return await createImageBitmap(blob);
    }
    // Fallback for environments without createImageBitmap
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = objUrl;
      if (typeof img.decode === 'function') {
        await img.decode();
      } else {
        await new Promise((res, rej) => {
          img.onload = res;
          img.onerror = rej;
        });
      }
      return img;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  function prefetchBlobOnly(key, url) {
    if (blobCache.has(key) || cache.has(key) || blobInflight.has(key) || inflight.has(key) || errorKeys.has(key)) {
      return false;
    }
    const controller = new AbortController();
    blobInflight.set(key, controller);
    fetch(url, { signal: controller.signal })
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.blob();
      })
      .then((blob) => {
        if (blobInflight.get(key) === controller) blobInflight.delete(key);
        if (!controller.signal.aborted) storeBlob(key, blob);
      })
      .catch((err) => {
        if (blobInflight.get(key) === controller) blobInflight.delete(key);
        if (!controller.signal.aborted && (!err || err.name !== 'AbortError')) {
          errorKeys.add(key);
        }
      });
    return true;
  }

  function drainQueue() {
    if (inflight.size >= MAX_INFLIGHT || queue.size === 0) return;

    const avail = MAX_INFLIGHT - inflight.size;
    let candidates;
    if (queue.size <= avail) {
      candidates = Array.from(queue.values());
    } else {
      // Pick lowest-priority-number (highest urgency) items first
      candidates = Array.from(queue.values());
      candidates.sort((a, b) => a.priority - b.priority);
    }

    for (let i = 0; i < candidates.length && inflight.size < MAX_INFLIGHT; i++) {
      const req = candidates[i];
      queue.delete(req.key);
      if (cache.has(req.key) || inflight.has(req.key) || errorKeys.has(req.key)) continue;

      const controller = new AbortController();
      inflight.set(req.key, { controller, mode: req.mode, priority: req.priority });

      fetchAndDecode(req.url, controller.signal, req.key)
        .then((bmp) => {
          const cur = inflight.get(req.key);
          if (cur && cur.controller === controller) inflight.delete(req.key);
          if (controller.signal.aborted || (req.priority < 200 && req.mode === activeMode && !visibleKeys.has(req.key))) {
            if (bmp && typeof bmp.close === 'function') {
              try { bmp.close(); } catch (_) {}
            }
            drainQueue();
            return;
          }
          const existing = cache.get(req.key);
          if (existing) {
            closeEntry(existing);
            cache.delete(req.key);
          }
          cache.set(req.key, {
            bmp,
            width: bmp.width || bmp.naturalWidth || 1024,
            height: bmp.height || bmp.naturalHeight || 1024,
            readyAtMs: performance.now(),
          });
          decodedCount++;
          evictLRU();
          if (onTileReady) onTileReady(req.key);
          drainQueue();
        })
        .catch((err) => {
          const cur = inflight.get(req.key);
          if (cur && cur.controller === controller) inflight.delete(req.key);
          if (!controller.signal.aborted && (!err || err.name !== 'AbortError')) {
            errorKeys.add(req.key);
          }
          drainQueue();
        });
    }
  }

  function requestTile(mode, level, col, row, subPath, priority) {
    const key = `${mode}:${level}:${col}_${row}`;
    visibleKeys.add(key);

    const cached = cache.get(key);
    if (cached) {
      // Touch LRU
      cache.delete(key);
      cache.set(key, cached);
      return cached;
    }
    if (errorKeys.has(key)) return null;

    if (inflight.has(key)) {
      const inf = inflight.get(key);
      if (priority < inf.priority) inf.priority = priority;
      return null;
    }

    const relPath = subPath ? `${mode}/${subPath}/${col}_${row}.webp` : `${mode}/${col}_${row}.webp`;
    const url = `assets/tiles/${relPath}?v=${assetVer}`;
    const existingQ = queue.get(key);
    if (!existingQ || priority < existingQ.priority) {
      queue.set(key, { key, url, mode, priority });
    }
    return null;
  }

  function getTileImage(mode, level, col, row, subPath = '') {
    const entry = requestTile(mode, level, col, row, subPath, 0);
    drainQueue();
    return entry ? entry.bmp : null;
  }

  function drawSingleTile(ctx, entry, tx0, ty0, tw, th, snapInt, alpha, imgOverride = null) {
    const img = imgOverride || entry.bmp;
    const prevAlpha = ctx.globalAlpha;
    if (alpha < 0.999) ctx.globalAlpha = prevAlpha * alpha;
    if (snapInt) {
      const rx0 = Math.round(tx0);
      const ry0 = Math.round(ty0);
      const rx1 = Math.round(tx0 + tw);
      const ry1 = Math.round(ty0 + th);
      ctx.drawImage(img, rx0, ry0, rx1 - rx0, ry1 - ry0);
    } else {
      // +0.5 px overlap eliminates fractional-zoom hairline tile seams
      ctx.drawImage(img, tx0, ty0, tw + 0.5, th + 0.5);
    }
    if (alpha < 0.999) ctx.globalAlpha = prevAlpha;
  }

  function drawTiles(ctx, view, drawOpts = {}) {
    const mode = drawOpts.mode || activeMode;
    const preserveVisibleKeys = !!drawOpts.preserveVisibleKeys;
    const cacheOnly = !!drawOpts.cacheOnly;
    const tileTransform = typeof drawOpts.tileTransform === 'function' ? drawOpts.tileTransform : null;
    const isTileReady = (tileTransform && typeof drawOpts.isTileReady === 'function') ? drawOpts.isTileReady : null;
    const mf = manifests[mode];
    const {
      width: canvasW,
      height: canvasH,
      offsetX,
      offsetY,
      scale,
      targetScale,
      worldW,
      worldH,
      overview,
      moving = false,
      speedPxPerSec = 0,
      vx = 0,
      vy = 0,
      fixedAnimTime = null,
      nowMs = performance.now(),
    } = view;

    if (!preserveVisibleKeys) {
      visibleKeys.clear();
    }

    const ovWidth = overview ? (overview.naturalWidth || overview.width || 0) : 0;
    const ovThreshold = (typeof view.ovThreshold === 'number' && view.ovThreshold > 0)
      ? view.ovThreshold
      : ovWidth * 0.98;
    const z1 = (mf && mf.z1 && mf.z1.width && mf.z1.height && mf.z1.cols && mf.z1.rows) ? mf.z1 : null;
    const tiled = !!(mf && mf.width && mf.height && mf.cols && mf.rows);
    const cssZoom = scale / (view.dpr || 1);

    const needTiles = tiled && (!overview || (worldW * scale) > ovThreshold);
    const useZ1 = !!(needTiles && z1 && (worldW * scale) <= z1.width * 1.05);

    // Target-zoom LOD prefetch on frame 1 when zooming in
    const effTargetScale = targetScale || scale;
    const targetNeedTiles = tiled && (!overview || (worldW * effTargetScale) > ovThreshold);
    const targetUseZ1 = !!(targetNeedTiles && z1 && (worldW * effTargetScale) <= z1.width * 1.05);
    // Only while the camera is actually moving (a stale residual velocity must never block L2 loading)
    const renderQuick = moving && speedPxPerSec > QUICK_SPEED_PX_SEC;

    // Snap cleanly ONLY when stationary at exact integer pixel zooms (1x/2x/4x)
    const snapInt = !moving && scale >= 0.95 && Math.abs(scale - Math.round(scale)) < 0.02;

    let tilesLoaded = 0;
    let tilesVisible = 0;
    let crossfading = false;
    let tilesDeferred = 0;
    let tileLevel = 'overview';
    let activeMpp = mf ? mf.mpp : null;

    if (needTiles && useZ1) {
      tileLevel = 'z1';
      activeMpp = z1.mpp || (mf && mf.mpp ? mf.mpp * (mf.width / z1.width) : 0.22);
      const z1ts = z1.tileSize || 1024;
      const z1Path = z1.path || 'z1';
      const scaleX = worldW / z1.width;
      const scaleY = worldH / z1.height;
      const c0 = Math.max(0, Math.floor((-offsetX / (scale * scaleX)) / z1ts));
      const c1 = Math.min(z1.cols - 1, Math.floor(((canvasW - offsetX) / (scale * scaleX)) / z1ts));
      const r0 = Math.max(0, Math.floor((-offsetY / (scale * scaleY)) / z1ts));
      const r1 = Math.min(z1.rows - 1, Math.floor(((canvasH - offsetY) / (scale * scaleY)) / z1ts));
      const midC = (c0 + c1) * 0.5;
      const midR = (r0 + r1) * 0.5;

      const smoothHold = view.smoothSettleAlpha || 0;
      const z1EffScale = scale * scaleX;
      const snapZ1Int = fixedAnimTime === null && !moving && smoothHold <= 0.01 && z1EffScale >= 0.96 && Math.abs(z1EffScale - Math.round(z1EffScale)) < 0.02;
      ctx.imageSmoothingEnabled = snapZ1Int
        ? false
        : (moving || smoothHold > 0.01 || cssZoom < 0.96 || z1EffScale < 0.98);
      ctx.imageSmoothingQuality = (fixedAnimTime === null && (moving || smoothHold > 0.01 || z1EffScale >= 0.98))
        ? 'medium'
        : 'high';

      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          tilesVisible++;
          const dist = Math.hypot(c - midC, r - midR);
          const zKey = `${mode}:z1:${c}_${r}`;
          let entry = cache.get(zKey);
          if (entry) {
            visibleKeys.add(zKey);
            cache.delete(zKey);
            cache.set(zKey, entry);
          } else if (!cacheOnly) {
            entry = requestTile(mode, 'z1', c, r, z1Path, dist);
          }
          if (entry) {
            tilesLoaded++;
            const tx0 = offsetX + c * z1ts * scaleX * scale;
            const ty0 = offsetY + r * z1ts * scaleY * scale;
            const tw = entry.width * scaleX * scale;
            const th = entry.height * scaleY * scale;
            const alpha = (fixedAnimTime !== null || CROSSFADE_MS <= 0)
              ? 1
              : Math.min(1, Math.max(0, (nowMs - entry.readyAtMs) / CROSSFADE_MS));
            if (alpha < 0.999) crossfading = true;
            const tImg = tileTransform
              ? tileTransform(
                entry.bmp,
                `${mode}:z1:${c}_${r}`,
                (c * z1ts) / z1.width,
                (r * z1ts) / z1.height,
                (c * z1ts + entry.width) / z1.width,
                (r * z1ts + entry.height) / z1.height,
                dist,
              )
              : null;
            if (tImg === false) {
              crossfading = true;
              tilesDeferred++;
            } else {
              drawSingleTile(ctx, entry, tx0, ty0, tw, th, snapZ1Int, alpha, tImg);
            }
          }
        }
      }
    } else if (needTiles) {
      tileLevel = 'l2';
      activeMpp = mf.mpp;
      const ts = mf.tileSize;
      const c0 = Math.max(0, Math.floor((-offsetX / scale) / ts));
      const c1 = Math.min(mf.cols - 1, Math.floor(((canvasW - offsetX) / scale) / ts));
      const r0 = Math.max(0, Math.floor((-offsetY / scale) / ts));
      const r1 = Math.min(mf.rows - 1, Math.floor(((canvasH - offsetY) / scale) / ts));
      const midC = (c0 + c1) * 0.5;
      const midR = (r0 + r1) * 0.5;

      const l2List = [];
      let anyMissing = false;
      let anySeasonPending = false;
      let anyCrossfading = false;
      const noFadeL2 = (fixedAnimTime !== null || CROSSFADE_MS <= 0);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          tilesVisible++;
          const dist = Math.hypot(c - midC, r - midR);
          // During fast flicks (renderQuick), still paint already-cached tiles, defer new L2 fetches
          const key = `${mode}:l2:${c}_${r}`;
          let entry = cache.get(key);
          if (entry) {
            visibleKeys.add(key);
            cache.delete(key);
            cache.set(key, entry);
          } else if (!renderQuick && !cacheOnly) {
            entry = requestTile(mode, 'l2', c, r, '', dist);
          }
          if (entry) {
            tilesLoaded++;
            l2List.push({ c, r, entry });
            if (!noFadeL2 && (nowMs - entry.readyAtMs) < CROSSFADE_MS) anyCrossfading = true;
            // Decoded but its seasonal shade is still being computed off-thread: paint shaded z1 underneath
            if (isTileReady && !anySeasonPending && !isTileReady(key)) anySeasonPending = true;
          } else {
            anyMissing = true;
          }
        }
      }

      // Progressive fallback: if any L2 tile is still decoding, deferred, or crossfading in, paint cached z1 tiles underneath
      if ((anyMissing || anySeasonPending || anyCrossfading) && z1) {
        const z1ts = z1.tileSize || 1024;
        const scaleX = worldW / z1.width;
        const scaleY = worldH / z1.height;
        const zc0 = Math.max(0, Math.floor((-offsetX / (scale * scaleX)) / z1ts));
        const zc1 = Math.min(z1.cols - 1, Math.floor(((canvasW - offsetX) / (scale * scaleX)) / z1ts));
        const zr0 = Math.max(0, Math.floor((-offsetY / (scale * scaleY)) / z1ts));
        const zr1 = Math.min(z1.rows - 1, Math.floor(((canvasH - offsetY) / (scale * scaleY)) / z1ts));
        ctx.imageSmoothingEnabled = moving || (view.smoothSettleAlpha || 0) > 0.01 || (scale * scaleX) < 0.98;
        ctx.imageSmoothingQuality = (fixedAnimTime === null && (moving || (view.smoothSettleAlpha || 0) > 0.01)) ? 'medium' : 'high';
        for (let r = zr0; r <= zr1; r++) {
          for (let c = zc0; c <= zc1; c++) {
            const zKey = `${mode}:z1:${c}_${r}`;
            const zEntry = cache.get(zKey);
            if (zEntry) {
              visibleKeys.add(zKey);
              const tx0 = offsetX + c * z1ts * scaleX * scale;
              const ty0 = offsetY + r * z1ts * scaleY * scale;
              const tw = zEntry.width * scaleX * scale;
              const th = zEntry.height * scaleY * scale;
              const zImg = tileTransform
                ? tileTransform(
                  zEntry.bmp,
                  zKey,
                  (c * z1ts) / z1.width,
                  (r * z1ts) / z1.height,
                  (c * z1ts + zEntry.width) / z1.width,
                  (r * z1ts + zEntry.height) / z1.height,
                  10 + Math.hypot(c - (zc0 + zc1) * 0.5, r - (zr0 + zr1) * 0.5),
                )
                : null;
              if (zImg === false) {
                crossfading = true;
              } else {
                drawSingleTile(ctx, zEntry, tx0, ty0, tw, th, false, 1, zImg);
              }
            }
          }
        }
      }

      const smoothHoldL2 = view.smoothSettleAlpha || 0;
      ctx.imageSmoothingEnabled = moving || smoothHoldL2 > 0.01 || cssZoom < 0.96 || scale < 0.98;
      ctx.imageSmoothingQuality = (fixedAnimTime === null && (moving || smoothHoldL2 > 0.01)) ? 'medium' : 'high';
      for (let i = 0; i < l2List.length; i++) {
        const { c, r, entry } = l2List[i];
        const tx0 = offsetX + c * ts * scale;
        const ty0 = offsetY + r * ts * scale;
        const tw = entry.width * scale;
        const th = entry.height * scale;
        const alpha = (fixedAnimTime !== null || CROSSFADE_MS <= 0)
          ? 1
          : Math.min(1, Math.max(0, (nowMs - entry.readyAtMs) / CROSSFADE_MS));
        if (alpha < 0.999) crossfading = true;
        const tImg = tileTransform
          ? tileTransform(
            entry.bmp,
            `${mode}:l2:${c}_${r}`,
            (c * ts) / mf.width,
            (r * ts) / mf.height,
            (c * ts + entry.width) / mf.width,
            (r * ts + entry.height) / mf.height,
            Math.hypot(c - midC, r - midR),
          )
          : null;
        if (tImg === false) {
          crossfading = true;
          tilesDeferred++;
        } else {
          drawSingleTile(ctx, entry, tx0, ty0, tw, th, snapInt, alpha, tImg);
        }
      }

      // Post-viewport 2-tile surrounding ring prefetch AFTER visible viewport tiles are loaded (throttled so 60fps drawMs never spikes)
      if (!cacheOnly) {
        if (!anyMissing && !renderQuick && fixedAnimTime === null && nowMs >= 600 && inflight.size < 2) {
          const ringC0 = Math.max(0, c0 - 2);
          const ringC1 = Math.min(mf.cols - 1, c1 + 2);
          const ringR0 = Math.max(0, r0 - 2);
          const ringR1 = Math.min(mf.rows - 1, r1 + 2);
          let ringEnqueued = 0;
          for (let r = ringR0; r <= ringR1 && ringEnqueued < 2; r++) {
            for (let c = ringC0; c <= ringC1 && ringEnqueued < 2; c++) {
              if (c >= c0 && c <= c1 && r >= r0 && r <= r1) continue;
              const rKey = `${mode}:l2:${c}_${r}`;
              if (cache.has(rKey) || inflight.has(rKey) || errorKeys.has(rKey)) {
                visibleKeys.add(rKey);
                continue;
              }
              const dist = Math.hypot(c - midC, r - midR);
              requestTile(mode, 'l2', c, r, '', 200 + dist);
              ringEnqueued++;
            }
          }
        } else if (fixedAnimTime !== null && !renderQuick && speedPxPerSec > 40 && speedPxPerSec <= QUICK_SPEED_PX_SEC) {
          // Bounded velocity-directed prefetch (deterministic mode)
          const stepC = vx < -30 ? 1 : (vx > 30 ? -1 : 0);
          const stepR = vy < -30 ? 1 : (vy > 30 ? -1 : 0);
          let prefetched = 0;
          if (stepC !== 0) {
            const pc = stepC > 0 ? c1 + 1 : c0 - 1;
            if (pc >= 0 && pc < mf.cols) {
              for (let r = r0; r <= r1 && prefetched < 4; r++) {
                requestTile(mode, 'l2', pc, r, '', 1000 + Math.abs(r - midR));
                prefetched++;
              }
            }
          }
          if (stepR !== 0 && prefetched < 4) {
            const pr = stepR > 0 ? r1 + 1 : r0 - 1;
            if (pr >= 0 && pr < mf.rows) {
              for (let c = c0; c <= c1 && prefetched < 4; c++) {
                requestTile(mode, 'l2', c, pr, '', 1000 + Math.abs(c - midC));
                prefetched++;
              }
            }
          }
        }
      }

      // Interactive velocity-directed lookahead: decode the next 2 tile columns/rows the pan is heading
      // into (incl. diagonal corners). Blob-cached tiles decode off-thread in a few ms, so this also runs
      // during fast flicks for tiles whose compressed bytes are already in RAM.
      if (!cacheOnly && fixedAnimTime === null && moving && speedPxPerSec > 40) {
        const stepC = vx < -30 ? 1 : (vx > 30 ? -1 : 0);
        const stepR = vy < -30 ? 1 : (vy > 30 ? -1 : 0);
        let ahead = 0;
        const MAX_AHEAD = 10;
        const want = (c, r, prio) => {
          if (ahead >= MAX_AHEAD || c < 0 || r < 0 || c >= mf.cols || r >= mf.rows) return;
          const k = `${mode}:l2:${c}_${r}`;
          if (cache.has(k)) { visibleKeys.add(k); return; }
          if (renderQuick && !blobCache.has(k)) return;
          requestTile(mode, 'l2', c, r, '', prio);
          ahead++;
        };
        for (let k = 1; k <= 2; k++) {
          if (stepC !== 0) {
            const pc = stepC > 0 ? c1 + k : c0 - k;
            for (let r = r0 - (stepR < 0 ? k : 0); r <= r1 + (stepR > 0 ? k : 0); r++) {
              want(pc, r, 150 + k * 10 + Math.abs(r - midR));
            }
          }
          if (stepR !== 0) {
            const pr = stepR > 0 ? r1 + k : r0 - k;
            for (let c = c0; c <= c1; c++) {
              want(c, pr, 150 + k * 10 + Math.abs(c - midC));
            }
          }
        }
      }
    }

    // Also prefetch surrounding z1 ring AFTER visible z1 viewport tiles are loaded
    if (!cacheOnly && needTiles && useZ1 && tilesLoaded >= tilesVisible && !renderQuick && fixedAnimTime === null && z1 && nowMs >= 600 && inflight.size < 2) {
      const z1ts = z1.tileSize || 1024;
      const z1Path = z1.path || 'z1';
      const scaleX = worldW / z1.width;
      const scaleY = worldH / z1.height;
      const zc0 = Math.max(0, Math.floor((-offsetX / (scale * scaleX)) / z1ts));
      const zc1 = Math.min(z1.cols - 1, Math.floor(((canvasW - offsetX) / (scale * scaleX)) / z1ts));
      const zr0 = Math.max(0, Math.floor((-offsetY / (scale * scaleY)) / z1ts));
      const zr1 = Math.min(z1.rows - 1, Math.floor(((canvasH - offsetY) / (scale * scaleY)) / z1ts));
      const zMidC = (zc0 + zc1) * 0.5;
      const zMidR = (zr0 + zr1) * 0.5;
      let zRingEnq = 0;
      for (let r = Math.max(0, zr0 - 2); r <= Math.min(z1.rows - 1, zr1 + 2) && zRingEnq < 2; r++) {
        for (let c = Math.max(0, zc0 - 2); c <= Math.min(z1.cols - 1, zc1 + 2) && zRingEnq < 2; c++) {
          if (c >= zc0 && c <= zc1 && r >= zr0 && r <= zr1) continue;
          const zKey = `${mode}:z1:${c}_${r}`;
          if (cache.has(zKey) || inflight.has(zKey) || errorKeys.has(zKey)) {
            visibleKeys.add(zKey);
            continue;
          }
          requestTile(mode, 'z1', c, r, z1Path, 200 + Math.hypot(c - zMidC, r - zMidR));
          zRingEnq++;
        }
      }
      // MiniWorld-style central-half l+1 (l2) prefetch when stationary at z1 for instant zoom-in
      if (!moving && zRingEnq === 0 && inflight.size < 2 && cache.size < MAX_CACHED_TILES - 8) {
        const ts = mf.tileSize;
        const l2c0 = Math.max(0, Math.floor(((canvasW * 0.25 - offsetX) / scale) / ts));
        const l2c1 = Math.min(mf.cols - 1, Math.floor(((canvasW * 0.75 - offsetX) / scale) / ts));
        const l2r0 = Math.max(0, Math.floor(((canvasH * 0.25 - offsetY) / scale) / ts));
        const l2r1 = Math.min(mf.rows - 1, Math.floor(((canvasH * 0.75 - offsetY) / scale) / ts));
        if ((l2c1 - l2c0 + 1) * (l2r1 - l2r0 + 1) <= 6) {
          const l2MidC = (l2c0 + l2c1) * 0.5;
          const l2MidR = (l2r0 + l2r1) * 0.5;
          let l2Enq = 0;
          for (let r = l2r0; r <= l2r1 && l2Enq < 2; r++) {
            for (let c = l2c0; c <= l2c1 && l2Enq < 2; c++) {
              const l2Key = `${mode}:l2:${c}_${r}`;
              if (cache.has(l2Key) || inflight.has(l2Key) || errorKeys.has(l2Key)) continue;
              requestTile(mode, 'l2', c, r, '', 320 + Math.hypot(c - l2MidC, r - l2MidR));
              l2Enq++;
            }
          }
        }
      }
    }

    // Target-zoom LOD prefetch on frame 1 when zooming in (strictly bounded to target viewport; NEVER at Fit!)
    if (!cacheOnly && !renderQuick && targetNeedTiles && effTargetScale > scale * 1.08) {
      // Compute the target viewport around the current viewport centre at effTargetScale
      const cwx = (canvasW * 0.5 - offsetX) / Math.max(1e-6, scale);
      const cwy = (canvasH * 0.5 - offsetY) / Math.max(1e-6, scale);
      const tOffX = canvasW * 0.5 - cwx * effTargetScale;
      const tOffY = canvasH * 0.5 - cwy * effTargetScale;

      if (targetUseZ1 && z1) {
        const z1ts = z1.tileSize || 1024;
        const z1Path = z1.path || 'z1';
        const scaleX = worldW / z1.width;
        const scaleY = worldH / z1.height;
        const tc0 = Math.max(0, Math.floor((-tOffX / (effTargetScale * scaleX)) / z1ts));
        const tc1 = Math.min(z1.cols - 1, Math.floor(((canvasW - tOffX) / (effTargetScale * scaleX)) / z1ts));
        const tr0 = Math.max(0, Math.floor((-tOffY / (effTargetScale * scaleY)) / z1ts));
        const tr1 = Math.min(z1.rows - 1, Math.floor(((canvasH - tOffY) / (effTargetScale * scaleY)) / z1ts));
        if ((tc1 - tc0 + 1) * (tr1 - tr0 + 1) <= 16) {
          for (let r = tr0; r <= tr1; r++) {
            for (let c = tc0; c <= tc1; c++) {
              requestTile(mode, 'z1', c, r, z1Path, 500 + Math.hypot(c - (tc0 + tc1) * 0.5, r - (tr0 + tr1) * 0.5));
            }
          }
        }
      } else if (!targetUseZ1) {
        const ts = mf.tileSize;
        const tc0 = Math.max(0, Math.floor((-tOffX / effTargetScale) / ts));
        const tc1 = Math.min(mf.cols - 1, Math.floor(((canvasW - tOffX) / effTargetScale) / ts));
        const tr0 = Math.max(0, Math.floor((-tOffY / effTargetScale) / ts));
        const tr1 = Math.min(mf.rows - 1, Math.floor(((canvasH - tOffY) / effTargetScale) / ts));
        // Strictly cap target prefetch so Fit -> 1:1 stays well within T2.FA3.11 (1..48 L2 tiles)
        if ((tc1 - tc0 + 1) * (tr1 - tr0 + 1) <= 16) {
          for (let r = tr0; r <= tr1; r++) {
            for (let c = tc0; c <= tc1; c++) {
              requestTile(mode, 'l2', c, r, '', 500 + Math.hypot(c - (tc0 + tc1) * 0.5, r - (tr0 + tr1) * 0.5));
            }
          }
        }
      }
    }

    if (!cacheOnly) {
      // Prune stale queued tiles no longer in the viewport or prefetch set (keep low-priority idle warm items when stationary)
      const viewportAllCached = !needTiles || (tilesLoaded >= tilesVisible);
      for (const [key, item] of queue.entries()) {
        if (!visibleKeys.has(key)) {
          if (moving || !viewportAllCached || item.priority < 2000) {
            queue.delete(key);
          }
        }
      }

      // Abort stale off-viewport in-flight requests if urgent viewport tiles are waiting
      let hasUrgentWaiting = false;
      for (const item of queue.values()) {
        if (item.priority < 1000) {
          hasUrgentWaiting = true;
          break;
        }
      }
      if (hasUrgentWaiting) {
        for (const [key, item] of inflight.entries()) {
          if (!visibleKeys.has(key)) {
            try { item.controller.abort(); } catch (_) {}
            inflight.delete(key);
          }
        }
      }

      drainQueue();
      evictLRU();
    }

    return {
      needTiles,
      useZ1,
      tileLevel,
      activeMpp,
      tilesLoaded,
      tilesVisible,
      tilesDeferred,
      crossfading,
    };
  }

  /**
   * Background-loads the ENTIRE active mode's tile pyramid into RAM:
   *  1) Decodes nearby z1 & l2 tiles around the viewport into the bounded 128-slot ImageBitmap cache
   *     so panning several screens in any direction is 0 ms instant.
   *  2) Quietly fetches ALL remaining z1 (98) + l2 (364) compressed WebP blobs (~33 MB total, 0 GPU RAM)
   *     into `blobCache` outward from viewport center so panning anywhere in Kilchberg has 0 ms network latency.
   *  3) Optionally pre-shades 1 already-decoded off-viewport seasonal tile when spare idle time permits.
   */
  function warmIdleTiles(view, opts = {}) {
    const mode = opts.mode || activeMode;
    const mf = manifests[mode];
    if (!mf || !mf.width || !mf.height || !mf.cols || !mf.rows) return 0;
    if (view.moving || view.fixedAnimTime !== null) return 0;

    const z1 = (mf.z1 && mf.z1.width && mf.z1.height && mf.z1.cols && mf.z1.rows) ? mf.z1 : null;
    const { width: canvasW, height: canvasH, offsetX, offsetY, scale, worldW, worldH } = view;
    const cwx = (canvasW * 0.5 - offsetX) / Math.max(1e-6, scale);
    const cwy = (canvasH * 0.5 - offsetY) / Math.max(1e-6, scale);
    const maxDecode = opts.maxEnqueue || 3;
    const maxBlobFetch = opts.maxBlobFetch || 6;
    let workDone = 0;

    const ts = mf.tileSize || 1024;
    const l2MidC = cwx / ts;
    const l2MidR = cwy / ts;

    // 1. Decode nearby z1 & l2 tiles around viewport into the 128-slot ImageBitmap cache (bounded <= 96 so room remains)
    if (inflight.size < 3 && queue.size === 0 && cache.size < Math.max(32, MAX_CACHED_TILES - 24)) {
      const decodeCands = [];
      if (z1) {
        const z1ts = z1.tileSize || 1024;
        const z1Path = z1.path || 'z1';
        const sx = worldW / z1.width;
        const sy = worldH / z1.height;
        const zMidC = cwx / (z1ts * sx);
        const zMidR = cwy / (z1ts * sy);
        const zc0 = Math.max(0, Math.floor(zMidC) - 3);
        const zc1 = Math.min(z1.cols - 1, Math.floor(zMidC) + 3);
        const zr0 = Math.max(0, Math.floor(zMidR) - 2);
        const zr1 = Math.min(z1.rows - 1, Math.floor(zMidR) + 2);
        for (let r = zr0; r <= zr1; r++) {
          for (let c = zc0; c <= zc1; c++) {
            const key = `${mode}:z1:${c}_${r}`;
            if (cache.has(key) || inflight.has(key) || errorKeys.has(key)) continue;
            decodeCands.push({
              key,
              url: `assets/tiles/${mode}/${z1Path}/${c}_${r}.webp?v=${assetVer}`,
              priority: 2000 + Math.hypot(c + 0.5 - zMidC, r + 0.5 - zMidR),
            });
          }
        }
      }
      const lc0 = Math.max(0, Math.floor(l2MidC) - 3);
      const lc1 = Math.min(mf.cols - 1, Math.floor(l2MidC) + 3);
      const lr0 = Math.max(0, Math.floor(l2MidR) - 3);
      const lr1 = Math.min(mf.rows - 1, Math.floor(l2MidR) + 3);
      for (let r = lr0; r <= lr1; r++) {
        for (let c = lc0; c <= lc1; c++) {
          const key = `${mode}:l2:${c}_${r}`;
          if (cache.has(key) || inflight.has(key) || errorKeys.has(key)) continue;
          decodeCands.push({
            key,
            url: `assets/tiles/${mode}/${c}_${r}.webp?v=${assetVer}`,
            priority: 2100 + Math.hypot(c + 0.5 - l2MidC, r + 0.5 - l2MidR),
          });
        }
      }
      if (decodeCands.length > 0) {
        decodeCands.sort((a, b) => a.priority - b.priority);
        let enq = 0;
        for (let i = 0; i < decodeCands.length && enq < maxDecode; i++) {
          const cand = decodeCands[i];
          queue.set(cand.key, { key: cand.key, url: cand.url, mode, priority: cand.priority });
          enq++;
          workDone++;
        }
        if (enq > 0) drainQueue();
      }
    }

    // 2. Background-fetch compressed WebP Blobs for the ENTIRE active mode (all z1 + all l2, ~33MB, 0 GPU RAM)
    if (blobInflight.size < maxBlobFetch && blobCache.size < MAX_BLOB_CACHE) {
      const blobCands = [];
      if (z1) {
        const z1ts = z1.tileSize || 1024;
        const z1Path = z1.path || 'z1';
        const sx = worldW / z1.width;
        const sy = worldH / z1.height;
        const zMidC = cwx / (z1ts * sx);
        const zMidR = cwy / (z1ts * sy);
        for (let r = 0; r < z1.rows; r++) {
          for (let c = 0; c < z1.cols; c++) {
            const key = `${mode}:z1:${c}_${r}`;
            if (blobCache.has(key) || cache.has(key) || blobInflight.has(key) || inflight.has(key) || errorKeys.has(key)) continue;
            blobCands.push({
              key,
              url: `assets/tiles/${mode}/${z1Path}/${c}_${r}.webp?v=${assetVer}`,
              dist: Math.hypot(c + 0.5 - zMidC, r + 0.5 - zMidR),
            });
          }
        }
      }
      for (let r = 0; r < mf.rows; r++) {
        for (let c = 0; c < mf.cols; c++) {
          const key = `${mode}:l2:${c}_${r}`;
          if (blobCache.has(key) || cache.has(key) || blobInflight.has(key) || inflight.has(key) || errorKeys.has(key)) continue;
          blobCands.push({
            key,
            url: `assets/tiles/${mode}/${c}_${r}.webp?v=${assetVer}`,
            dist: 100 + Math.hypot(c + 0.5 - l2MidC, r + 0.5 - l2MidR),
          });
        }
      }
      if (blobCands.length > 0) {
        blobCands.sort((a, b) => a.dist - b.dist);
        const slots = maxBlobFetch - blobInflight.size;
        for (let i = 0; i < blobCands.length && i < slots; i++) {
          if (prefetchBlobOnly(blobCands[i].key, blobCands[i].url)) {
            workDone++;
          }
        }
      }
    }

    // 3. Optionally pre-shade 1 already-decoded cached tile when a seasonal shader is active
    if (typeof opts.tileTransform === 'function' && typeof opts.isTileReady === 'function') {
      let best = null;
      let bestDist = Infinity;
      for (let r = 0; r < mf.rows; r++) {
        for (let c = 0; c < mf.cols; c++) {
          const key = `${mode}:l2:${c}_${r}`;
          const entry = cache.get(key);
          if (!entry || opts.isTileReady(key)) continue;
          const d = Math.hypot(c + 0.5 - l2MidC, r + 0.5 - l2MidR);
          if (d < bestDist) {
            bestDist = d;
            best = {
              key,
              entry,
              u0: (c * ts) / mf.width,
              v0: (r * ts) / mf.height,
              u1: (c * ts + entry.width) / mf.width,
              v1: (r * ts + entry.height) / mf.height,
            };
          }
        }
      }
      if (best) {
        opts.tileTransform(best.entry.bmp, best.key, best.u0, best.v0, best.u1, best.v1);
        workDone++;
      }
    }

    return workDone;
  }

  /**
   * Requests off-main-thread seasonal shading for already-decoded tiles in a ring around the
   * viewport (both z1 and l2), biased toward the current pan direction so tiles about to scroll
   * into view are shaded before they appear. `tileTransform(bmp, key, u0, v0, u1, v1, priority)`
   * must be non-blocking (enqueue-only). Returns the number of requests issued.
   */
  function prewarmSeasonalRing(view, opts = {}) {
    const mode = opts.mode || activeMode;
    const mf = manifests[mode];
    const tf = typeof opts.tileTransform === 'function' ? opts.tileTransform : null;
    const ready = typeof opts.isTileReady === 'function' ? opts.isTileReady : null;
    if (!mf || !mf.width || !mf.height || !mf.cols || !mf.rows || !tf || !ready) return 0;
    const ring = opts.ring != null ? opts.ring : 2;
    const maxReq = opts.maxRequests || 24;
    const { width: canvasW, height: canvasH, offsetX, offsetY, scale, worldW, worldH, vx = 0, vy = 0 } = view;
    if (!(scale > 0)) return 0;
    const speed = Math.hypot(vx, vy);
    // Camera velocity is in screen px/s for offsets; content moves opposite to the reveal direction
    const dirX = speed > 30 ? -vx / speed : 0;
    const dirY = speed > 30 ? -vy / speed : 0;
    const basePrio = opts.basePriority != null ? opts.basePriority : 40;
    const cands = [];

    const z1 = (mf.z1 && mf.z1.width && mf.z1.height && mf.z1.cols && mf.z1.rows) ? mf.z1 : null;
    const addLevel = (level, cols, rows, tsX, tsY, ringN, prioOffset) => {
      const c0 = Math.floor((-offsetX / scale) / tsX);
      const c1 = Math.floor(((canvasW - offsetX) / scale) / tsX);
      const r0 = Math.floor((-offsetY / scale) / tsY);
      const r1 = Math.floor(((canvasH - offsetY) / scale) / tsY);
      const midC = (c0 + c1) * 0.5;
      const midR = (r0 + r1) * 0.5;
      for (let r = Math.max(0, r0 - ringN); r <= Math.min(rows - 1, r1 + ringN); r++) {
        for (let c = Math.max(0, c0 - ringN); c <= Math.min(cols - 1, c1 + ringN); c++) {
          const key = `${mode}:${level}:${c}_${r}`;
          const entry = cache.get(key);
          if (!entry || ready(key)) continue;
          const dc = c - midC;
          const dr = r - midR;
          const dist = Math.hypot(dc, dr);
          const ahead = dist > 0 ? (dc * dirX + dr * dirY) / dist : 0;
          cands.push({
            key, entry,
            prio: basePrio + prioOffset + dist - ahead * 1.5,
            c, r, level,
          });
        }
      }
    };
    const ts = mf.tileSize || 1024;
    addLevel('l2', mf.cols, mf.rows, ts, ts, ring, 0);
    if (z1) {
      const z1ts = z1.tileSize || 1024;
      addLevel('z1', z1.cols, z1.rows, z1ts * (worldW / z1.width), z1ts * (worldH / z1.height), Math.max(1, ring - 1), 4);
    }
    if (cands.length === 0) return 0;
    cands.sort((a, b) => a.prio - b.prio);
    let issued = 0;
    for (let i = 0; i < cands.length && issued < maxReq; i++) {
      const cd = cands[i];
      const e = cd.entry;
      if (cd.level === 'l2') {
        tf(e.bmp, cd.key, (cd.c * ts) / mf.width, (cd.r * ts) / mf.height,
          (cd.c * ts + e.width) / mf.width, (cd.r * ts + e.height) / mf.height, cd.prio);
      } else {
        const z1ts = z1.tileSize || 1024;
        tf(e.bmp, cd.key, (cd.c * z1ts) / z1.width, (cd.r * z1ts) / z1.height,
          (cd.c * z1ts + e.width) / z1.width, (cd.r * z1ts + e.height) / z1.height, cd.prio);
      }
      issued++;
    }
    return issued;
  }

  function isViewportCovered(view, modeOverride = null, isTileReadyFn = null) {
    const mode = modeOverride || activeMode;
    const mf = manifests[mode];
    if (!mf || !mf.width || !mf.height || !mf.cols || !mf.rows) return false;
    const {
      width: canvasW,
      height: canvasH,
      offsetX,
      offsetY,
      scale,
      worldW,
      worldH,
      overview,
      fixedAnimTime = null,
      nowMs = performance.now(),
    } = view;
    if (canvasW <= 0 || canvasH <= 0 || scale <= 0) return false;
    // World bounds must cover 100% of the viewport (no exposed surroundings/backdrop)
    if (offsetX > 0 || offsetY > 0 || (offsetX + worldW * scale) < canvasW || (offsetY + worldH * scale) < canvasH) {
      return false;
    }
    const ovWidth = overview ? (overview.naturalWidth || overview.width || 0) : 0;
    const ovThreshold = (typeof view.ovThreshold === 'number' && view.ovThreshold > 0)
      ? view.ovThreshold
      : ovWidth * 0.98;
    const needTiles = (!overview || (worldW * scale) > ovThreshold);
    if (!needTiles) return false;

    const z1 = (mf.z1 && mf.z1.width && mf.z1.height && mf.z1.cols && mf.z1.rows) ? mf.z1 : null;
    const useZ1 = !!(z1 && (worldW * scale) <= z1.width * 1.05);
    const noFade = (fixedAnimTime !== null || CROSSFADE_MS <= 0);

    if (useZ1) {
      const z1ts = z1.tileSize || 1024;
      const scaleX = worldW / z1.width;
      const scaleY = worldH / z1.height;
      const c0 = Math.max(0, Math.floor((-offsetX / (scale * scaleX)) / z1ts));
      const c1 = Math.min(z1.cols - 1, Math.floor(((canvasW - offsetX) / (scale * scaleX)) / z1ts));
      const r0 = Math.max(0, Math.floor((-offsetY / (scale * scaleY)) / z1ts));
      const r1 = Math.min(z1.rows - 1, Math.floor(((canvasH - offsetY) / (scale * scaleY)) / z1ts));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const key = `${mode}:z1:${c}_${r}`;
          const entry = cache.get(key);
          if (!entry) return false;
          if (!noFade && (nowMs - entry.readyAtMs) < CROSSFADE_MS) return false;
          if (isTileReadyFn && !isTileReadyFn(key)) return false;
        }
      }
      return true;
    }

    const ts = mf.tileSize;
    const c0 = Math.max(0, Math.floor((-offsetX / scale) / ts));
    const c1 = Math.min(mf.cols - 1, Math.floor(((canvasW - offsetX) / scale) / ts));
    const r0 = Math.max(0, Math.floor((-offsetY / scale) / ts));
    const r1 = Math.min(mf.rows - 1, Math.floor(((canvasH - offsetY) / scale) / ts));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const key = `${mode}:l2:${c}_${r}`;
        const entry = cache.get(key);
        if (!entry) return false;
        if (!noFade && (nowMs - entry.readyAtMs) < CROSSFADE_MS) return false;
        if (isTileReadyFn && !isTileReadyFn(key)) return false;
      }
    }
    return true;
  }

  /**
   * Pre-warm a bounded list of camera-path tiles for smooth timelapse playback.
   * Each spec: { mode, level: 'z1'|'l2', col, row, subPath?, decode?: boolean }.
   * Strictly respects MAX_CACHED_TILES (128) via LRU eviction; decoded tiles are capped at 48.
   */
  async function prewarmTiles(tileSpecs, onProgress = null, signal = null) {
    const specs = Array.isArray(tileSpecs) ? tileSpecs : [];
    const total = specs.length;
    if (total === 0) {
      if (typeof onProgress === 'function') onProgress(1, 1);
      return { decoded: 0, blobs: 0, skipped: 0, aborted: false };
    }

    const MAX_PREWARM_DECODE = Math.min(48, Math.max(8, MAX_CACHED_TILES - 24));
    let decodeReserved = 0;
    let decodedThisRun = 0;
    let blobsThisRun = 0;
    let skipped = 0;
    let completed = 0;
    let cursor = 0;
    const concurrency = Math.max(2, Math.min(MAX_INFLIGHT, 6));

    const runOne = async (spec) => {
      if (signal && signal.aborted) return;
      const mode = spec.mode || activeMode;
      const level = spec.level === 'l2' ? 'l2' : 'z1';
      const col = spec.col;
      const row = spec.row;
      const key = `${mode}:${level}:${col}_${row}`;
      const mf = manifests[mode];
      const subPath = spec.subPath != null
        ? spec.subPath
        : (level === 'z1' ? ((mf && mf.z1 && mf.z1.path) || 'z1') : '');
      const relPath = subPath ? `${mode}/${subPath}/${col}_${row}.webp` : `${mode}/${col}_${row}.webp`;
      const url = `assets/tiles/${relPath}?v=${assetVer}`;

      if (errorKeys.has(key)) {
        skipped++;
        return;
      }

      const wantDecode = spec.decode !== false && decodeReserved < MAX_PREWARM_DECODE;
      if (wantDecode) {
        decodeReserved++;
      }

      if (wantDecode && cache.has(key)) {
        const existing = cache.get(key);
        cache.delete(key);
        cache.set(key, existing);
        decodedThisRun++;
        return;
      }
      if (!wantDecode && (cache.has(key) || blobCache.has(key))) {
        blobsThisRun++;
        return;
      }

      try {
        if (wantDecode) {
          const bmp = await fetchAndDecode(url, signal, key);
          if (signal && signal.aborted) {
            decodeReserved = Math.max(0, decodeReserved - 1);
            if (bmp && typeof bmp.close === 'function') {
              try { bmp.close(); } catch (_) {}
            }
            return;
          }
          const existing = cache.get(key);
          if (existing) {
            closeEntry(existing);
            cache.delete(key);
          }
          cache.set(key, {
            bmp,
            width: bmp.width || bmp.naturalWidth || 1024,
            height: bmp.height || bmp.naturalHeight || 1024,
            readyAtMs: performance.now() - CROSSFADE_MS - 10,
          });
          decodedCount++;
          decodedThisRun++;
          evictLRU();
        } else {
          const resp = await fetch(url, { signal });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const blob = await resp.blob();
          if (signal && signal.aborted) return;
          storeBlob(key, blob);
          blobsThisRun++;
        }
      } catch (err) {
        if (wantDecode) {
          decodeReserved = Math.max(0, decodeReserved - 1);
        }
        if (!signal?.aborted && (!err || err.name !== 'AbortError')) {
          errorKeys.add(key);
        }
        skipped++;
      }
    };

    const workers = [];
    for (let w = 0; w < concurrency; w++) {
      workers.push((async () => {
        while (cursor < total) {
          if (signal && signal.aborted) break;
          const idx = cursor++;
          await runOne(specs[idx]);
          completed++;
          if (typeof onProgress === 'function' && !(signal && signal.aborted)) {
            onProgress(completed, total);
          }
        }
      })());
    }
    await Promise.all(workers);
    return {
      decoded: decodedThisRun,
      blobs: blobsThisRun,
      skipped,
      aborted: !!(signal && signal.aborted),
    };
  }

  function getStats() {
    return {
      cacheSize: cache.size,
      inflight: inflight.size,
      queued: queue.size,
      decodedCount,
    };
  }

  return {
    setMode,
    setManifest,
    drawTiles,
    warmIdleTiles,
    prewarmSeasonalRing,
    prewarmTiles,
    isViewportCovered,
    getTileImage,
    getStats,
    clearAll,
  };
}
