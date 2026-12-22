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

export function createDepthManager() {
  let animData = null;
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

  const depthFrameStats = { direct: 0, fullCull: 0, partial: 0 };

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

  function loadDepthMapMainThread(relUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const dc = document.createElement('canvas');
          dc.width = img.naturalWidth;
          dc.height = img.naturalHeight;
          const dctx = dc.getContext('2d', { willReadFrequently: true });
          dctx.drawImage(img, 0, 0);
          const rgba = dctx.getImageData(0, 0, dc.width, dc.height).data;
          const total = dc.width * dc.height;
          const u16 = new Uint16Array(total);
          const occ = new Uint8Array(total);
          for (let i = 0, p = 0; i < total; i++, p += 4) {
            u16[i] = (rgba[p] << 8) | rgba[p + 1];
            occ[i] = rgba[p + 2] > 128 ? 1 : 0;
          }
          depthU16 = u16;
          occMask = occ;
          depthW = dc.width;
          depthH = dc.height;
        } catch (_err) {
          depthU16 = null;
          occMask = null;
          depthW = 0;
          depthH = 0;
        }
        resolve();
      };
      img.onerror = () => resolve();
      img.src = relUrl;
    });
  }

  function loadDepthMap(assetVer = '19.5') {
    const relUrl = `assets/kilchberg_depth.png?v=${assetVer}`;
    const canWorker = (
      typeof Worker === 'function'
      && typeof OffscreenCanvas === 'function'
      && typeof URL === 'function'
      && typeof document !== 'undefined'
    );
    if (!canWorker) {
      return loadDepthMapMainThread(relUrl);
    }

    return new Promise((resolve) => {
      let worker = null;
      let timerId = null;
      let settled = false;
      const cleanup = () => {
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (worker) {
          try { worker.terminate(); } catch (_e) { /* ignore */ }
          worker = null;
        }
      };
      const fallback = () => {
        if (settled) return;
        settled = true;
        cleanup();
        loadDepthMapMainThread(relUrl).then(resolve);
      };

      try {
        const absUrl = new URL(relUrl, document.baseURI || (typeof location !== 'undefined' ? location.href : '')).href;
        const workerUrl = new URL('./depth_worker.js?v=19.5', import.meta.url);
        worker = new Worker(workerUrl);
        timerId = setTimeout(fallback, 15000);
        worker.onmessage = (ev) => {
          if (settled) return;
          const msg = ev.data;
          if (msg && msg.ok && msg.u16 && msg.occ && msg.w > 0 && msg.h > 0) {
            settled = true;
            depthU16 = msg.u16;
            occMask = msg.occ;
            depthW = msg.w;
            depthH = msg.h;
            cleanup();
            resolve();
          } else {
            fallback();
          }
        };
        worker.onerror = () => fallback();
        worker.postMessage({ url: absUrl });
      } catch (_err) {
        fallback();
      }
    });
  }

  function buildWaterMask(dayImg, sharedHalfDay = null) {
    const srcW = dayImg ? (dayImg.naturalWidth || dayImg.width || 0) : 0;
    const srcH = dayImg ? (dayImg.naturalHeight || dayImg.height || 0) : 0;
    if (!sharedHalfDay && (!srcW || !srcH)) return;
    try {
      let mw;
      let mh;
      let px;
      if (sharedHalfDay && sharedHalfDay.data && sharedHalfDay.w > 0 && sharedHalfDay.h > 0) {
        mw = sharedHalfDay.w;
        mh = sharedHalfDay.h;
        px = sharedHalfDay.data;
      } else {
        mw = Math.floor(srcW / 2);
        mh = Math.floor(srcH / 2);
        const wc = document.createElement('canvas');
        wc.width = mw;
        wc.height = mh;
        const wctx = wc.getContext('2d', { willReadFrequently: true });
        wctx.drawImage(dayImg, 0, 0, mw, mh);
        px = wctx.getImageData(0, 0, mw, mh).data;
      }
      const raw = new Uint8Array(mw * mh);
      const hasOcc = !!(occMask && depthW > 0 && depthH > 0);
      let xToDx = null;
      if (hasOcc) {
        xToDx = new Int32Array(mw);
        const maxDx = depthW - 1;
        for (let x = 0; x < mw; x++) {
          const dx = Math.floor((x / mw) * depthW);
          xToDx[x] = dx > maxDx ? maxDx : dx;
        }
      }
      for (let y = 0; y < mh; y++) {
        const dy = hasOcc ? Math.min(depthH - 1, Math.floor((y / mh) * depthH)) : 0;
        const dRow = dy * depthW;
        const rowBase = y * mw;
        for (let x = 0; x < mw; x++) {
          const i = (rowBase + x) << 2;
          const r = px[i];
          const g = px[i + 1];
          const b = px[i + 2];
          if (b > r + 10 && g > r + 6 && b > 66 && r < 126) {
            if (hasOcc && occMask[dRow + xToDx[x]]) continue;
            raw[rowBase + x] = 1;
          }
        }
      }
      // Keep only the true Lake Zurich connected water body when border lake seeds are present,
      // eliminating false inland blue-grey asphalt road, viaduct-approach, motorway, and shadow pixels.
      if (mw >= 64 && mh >= 64) {
        const lake = new Uint8Array(mw * mh);
        const queue = new Int32Array(mw * mh);
        let qHead = 0;
        let qTail = 0;
        const yStart = mh >> 2;
        const xStart = mw >> 2;
        for (let y = yStart; y < mh; y++) {
          const idx = y * mw + (mw - 1);
          if (raw[idx] && !lake[idx]) {
            lake[idx] = 1;
            queue[qTail++] = idx;
          }
        }
        const botRow = (mh - 1) * mw;
        for (let x = xStart; x < mw; x++) {
          const idx = botRow + x;
          if (raw[idx] && !lake[idx]) {
            lake[idx] = 1;
            queue[qTail++] = idx;
          }
        }
        if (qTail > 0) {
          while (qHead < qTail) {
            const cur = queue[qHead++];
            const cx = cur % mw;
            const cy = (cur - cx) / mw;
            if (cx > 0) {
              const n = cur - 1;
              if (raw[n] && !lake[n]) { lake[n] = 1; queue[qTail++] = n; }
            }
            if (cx + 1 < mw) {
              const n = cur + 1;
              if (raw[n] && !lake[n]) { lake[n] = 1; queue[qTail++] = n; }
            }
            if (cy > 0) {
              const n = cur - mw;
              if (raw[n] && !lake[n]) { lake[n] = 1; queue[qTail++] = n; }
            }
            if (cy + 1 < mh) {
              const n = cur + mw;
              if (raw[n] && !lake[n]) { lake[n] = 1; queue[qTail++] = n; }
            }
          }
          for (let i = 0; i < raw.length; i++) {
            raw[i] = lake[i];
          }
        }
      }
      const eroded = new Uint8Array(mw * mh);
      for (let y = 1; y < mh - 1; y++) {
        const row = y * mw;
        for (let x = 1; x < mw - 1; x++) {
          const idx = row + x;
          if (
            raw[idx] && raw[idx - 1] && raw[idx + 1]
            && raw[idx - mw] && raw[idx + mw]
            && raw[idx - mw - 1] && raw[idx - mw + 1]
            && raw[idx + mw - 1] && raw[idx + mw + 1]
          ) {
            eroded[idx] = 1;
          }
        }
      }
      waterMask = eroded;
      waterW = mw;
      waterH = mh;
    } catch (_err) {
      waterMask = null;
      waterW = 0;
      waterH = 0;
    }
  }

  function getDepthConstants() {
    return cachedDepthConstants;
  }

  function evalWalkerD16(wx, wy, zGnd, worldW, worldH, onElevatedDeck = false) {
    const dc = cachedDepthConstants;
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
  }

  function getDepthStats() {
    return { ...depthFrameStats };
  }

  function drawDepthMasked(ctx, cam, wx, wy, boundsOrPadW, vehD16, worldW, worldH, drawFn, extraVertPx = 4.0, groundPlane = false) {
    let ex, eyUp, eyDn;
    if (typeof boundsOrPadW === 'object' && boundsOrPadW !== null) {
      ex = boundsOrPadW.ex;
      eyUp = boundsOrPadW.eyUp;
      eyDn = boundsOrPadW.eyDn;
    } else {
      ex = eyUp = eyDn = boundsOrPadW;
    }

    const { scale, offsetX, offsetY, width: canvasW, height: canvasH } = cam;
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

    {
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

    depthFrameStats.partial++;
    const MAX_SCRATCH = 2048;
    const worldDensityCap = scale > 1.0 ? (1.0 / scale) : 1.0;
    const scratchScale = Math.min(1.0, worldDensityCap, MAX_SCRATCH / Math.max(cbw, cbh));
    const sw = Math.min(MAX_SCRATCH, Math.max(2, Math.ceil(cbw * scratchScale)));
    const sh = Math.min(MAX_SCRATCH, Math.max(2, Math.ceil(cbh * scratchScale)));
    const slot = getScratchSlot(sw, sh);
    const sCanvas = slot.canvas;
    const sCtx = slot.ctx;

    sCtx.clearRect(0, 0, sw, sh);
    sCtx.save();
    if (scratchScale < 1.0) sCtx.scale(scratchScale, scratchScale);
    sCtx.translate(-cx0, -cy0);
    drawFn(sCtx);
    sCtx.restore();

    const imgData = sCtx.getImageData(0, 0, sw, sh);
    const d = imgData.data;
    const u32 = new Uint32Array(d.buffer, d.byteOffset, sw * sh);
    const invScale = 1 / scale;
    const invScratch = 1 / scratchScale;
    let anyVisible = false;
    let anyMasked = false;

    if (!drawDepthMasked._dxLut || drawDepthMasked._dxLut.length < sw) {
      drawDepthMasked._dxLut = new Int32Array(Math.max(sw, 512));
    }
    const dxLut = drawDepthMasked._dxLut;
    for (let lx = 0; lx < sw; lx++) {
      const sx = cx0 + (lx + 0.5) * invScratch;
      const dx = Math.floor((sx - offsetX) * invWorldScaleX);
      dxLut[lx] = (dx >= 0 && dx < depthW) ? dx : -1;
    }

    for (let ly = 0; ly < sh; ly++) {
      const sy = cy0 + (ly + 0.5) * invScratch;
      const dy = Math.floor((sy - offsetY) * invWorldScaleY);
      const wyPix = (sy - offsetY) * invScale;
      const dyW = (wyPix - wy) * wScaleInv;
      const rowD16 = evalRowD16(dyW);
      const validY = dy >= 0 && dy < depthH;
      const rowOff = dy * depthW;
      const pixRow = ly * sw;
      for (let lx = 0; lx < sw; lx++) {
        const pixIdx = pixRow + lx;
        if (u32[pixIdx] === 0) continue;
        const p = pixIdx << 2;
        if (d[p + 3] === 0) continue;
        if (validY) {
          const dx = dxLut[lx];
          if (dx >= 0) {
            const idx = rowOff + dx;
            if (occMask[idx] && rowD16 > depthU16[idx]) {
              d[p + 3] = 0;
              anyMasked = true;
              continue;
            }
          }
        }
        anyVisible = true;
      }
    }
    if (anyVisible) {
      if (anyMasked) {
        sCtx.putImageData(imgData, 0, 0, 0, 0, sw, sh);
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
    buildWaterMask,
    hasDepthMap,
    isWaterMaskReady,
    isWaterUV,
    isOccUV,
    isElevatedWalkCorridorUV,
    guardGroundWalkerD16,
    getDepthConstants,
    evalWalkerD16,
    isOccludedAt,
    resetDepthStats,
    getDepthStats,
    drawDepthMasked,
    getMasks,
  };
}
