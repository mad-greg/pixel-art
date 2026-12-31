/**
 * Critically-damped & exponential 60fps camera kinematics for the Kilchberg diorama.
 *
 * Implements the tinyrj.com smoothness benchmark:
 *   - Log-space smooth wheel & pinch zoom (tau = 80 ms, focal-point locked)
 *   - iOS-style flick drag inertia / glide (tau = 325 ms, pointer trail ~90 ms)
 *   - Parabolic flyTo() landmark transitions (subtle zoom-out apex, cancelled on user input)
 *   - Continuous held-key WASD/Arrow pan with smooth acceleration & damping
 *   - Frame-rate-independent Follow Camera damping (1 - exp(-9.0 * dt))
 *   - Deterministic / reduced-motion instant settle contract (T3.07)
 *   - Clean settle within < 650 ms (waitForCameraSettled budget = 950 ms)
 */

import {
  KILCHBERG_BOUNDS_POLY,
  isInsideKilchberg,
  clampUvToKilchberg,
} from './render/surroundings.js?v=33.5';

export {
  KILCHBERG_BOUNDS_POLY,
  isInsideKilchberg,
  clampUvToKilchberg,
};

function sanitizeBounds(bounds) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  const vpW = (b && Number.isFinite(b.vpW) && b.vpW > 0) ? b.vpW : 1280;
  const vpH = (b && Number.isFinite(b.vpH) && b.vpH > 0) ? b.vpH : 800;
  const worldW = (b && Number.isFinite(b.worldW) && b.worldW > 0) ? b.worldW : 28024;
  const worldH = (b && Number.isFinite(b.worldH) && b.worldH > 0) ? b.worldH : 12373;
  const dpr = (b && Number.isFinite(b.dpr) && b.dpr > 0) ? b.dpr : 1;
  return { vpW, vpH, worldW, worldH, dpr };
}

export function getFitScale(bounds) {
  const { vpW, vpH, worldW, worldH, dpr } = sanitizeBounds(bounds);
  const pad = 20 * dpr;
  const sx = (vpW - pad * 2) / Math.max(1, worldW);
  const sy = (vpH - pad * 2) / Math.max(1, worldH);
  const fit = Math.min(sx, sy);
  return (Number.isFinite(fit) && fit > 1e-4) ? fit : 1e-4;
}

/** The closest one gets: so many points of the screen for one of the picture. */
export const MAX_ZOOM = 2;

export function clampScale(sc, bounds) {
  const safeBounds = sanitizeBounds(bounds);
  const minScale = getFitScale(safeBounds);
  const rawMax = MAX_ZOOM * safeBounds.dpr;
  const maxScale = Number.isFinite(rawMax) ? Math.max(minScale, rawMax) : Math.max(minScale, 1.0);
  if (typeof sc !== 'number' || Number.isNaN(sc)) return minScale;
  if (sc === Infinity) return maxScale;
  if (sc === -Infinity) return minScale;
  return Math.min(maxScale, Math.max(minScale, sc));
}

function getPolyVRangeAtU(u) {
  let minV = Infinity;
  let maxV = -Infinity;
  const n = KILCHBERG_BOUNDS_POLY.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const x1 = KILCHBERG_BOUNDS_POLY[j][0];
    const y1 = KILCHBERG_BOUNDS_POLY[j][1];
    const x2 = KILCHBERG_BOUNDS_POLY[i][0];
    const y2 = KILCHBERG_BOUNDS_POLY[i][1];
    if ((x1 <= u && x2 >= u) || (x2 <= u && x1 >= u)) {
      const dx = x2 - x1;
      if (Math.abs(dx) < 1e-12) {
        if (y1 < minV) minV = y1;
        if (y1 > maxV) maxV = y1;
        if (y2 < minV) minV = y2;
        if (y2 > maxV) maxV = y2;
      } else {
        const t = (u - x1) / dx;
        if (t >= 0 && t <= 1) {
          const y = y1 + (y2 - y1) * t;
          if (y < minV) minV = y;
          if (y > maxV) maxV = y;
        }
      }
    }
  }
  return minV <= maxV ? { minV, maxV } : null;
}

function getPolyURangeAtV(v) {
  let minU = Infinity;
  let maxU = -Infinity;
  const n = KILCHBERG_BOUNDS_POLY.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const x1 = KILCHBERG_BOUNDS_POLY[j][0];
    const y1 = KILCHBERG_BOUNDS_POLY[j][1];
    const x2 = KILCHBERG_BOUNDS_POLY[i][0];
    const y2 = KILCHBERG_BOUNDS_POLY[i][1];
    if ((y1 <= v && y2 >= v) || (y2 <= v && y1 >= v)) {
      const dy = y2 - y1;
      if (Math.abs(dy) < 1e-12) {
        if (x1 < minU) minU = x1;
        if (x1 > maxU) maxU = x1;
        if (x2 < minU) minU = x2;
        if (x2 > maxU) maxU = x2;
      } else {
        const t = (v - y1) / dy;
        if (t >= 0 && t <= 1) {
          const x = x1 + (x2 - x1) * t;
          if (x < minU) minU = x;
          if (x > maxU) maxU = x;
        }
      }
    }
  }
  return minU <= maxU ? { minU, maxU } : null;
}

export function clampOffsets(stateObj, bounds, opts = {}) {
  const safeBounds = sanitizeBounds(bounds);
  const { vpW, vpH, worldW, worldH } = safeBounds;
  const glideActive = !!(opts && opts.glideActive);

  if (!Number.isFinite(stateObj.scale) || stateObj.scale <= 0
    || !Number.isFinite(worldW * stateObj.scale) || !Number.isFinite(worldH * stateObj.scale)) {
    stateObj.scale = clampScale(stateObj.scale, safeBounds);
  }
  if (glideActive) {
    if (!Number.isFinite(stateObj.vx)) stateObj.vx = 0;
    if (!Number.isFinite(stateObj.vy)) stateObj.vy = 0;
  }

  const scaledW = worldW * stateObj.scale;
  const scaledH = worldH * stateObj.scale;
  const fitX = scaledW <= vpW;
  const fitY = scaledH <= vpH;

  if (fitX && fitY) {
    stateObj.offsetX = (vpW - scaledW) * 0.5;
    stateObj.offsetY = (vpH - scaledH) * 0.5;
    if (glideActive) {
      stateObj.vx = 0;
      stateObj.vy = 0;
    }
    return { clamped: true, clampedX: true, clampedY: true };
  }

  let clampedX = false;
  let clampedY = false;

  if (fitX) {
    stateObj.offsetX = (vpW - scaledW) * 0.5;
    clampedX = true;
    if (glideActive) stateObj.vx = 0;
  }
  if (fitY) {
    stateObj.offsetY = (vpH - scaledH) * 0.5;
    clampedY = true;
    if (glideActive) stateObj.vy = 0;
  }

  const prevOffsetX = stateObj.offsetX;
  const prevOffsetY = stateObj.offsetY;
  const cu = (vpW * 0.5 - stateObj.offsetX) / Math.max(1e-6, scaledW);
  const cv = (vpH * 0.5 - stateObj.offsetY) / Math.max(1e-6, scaledH);

  if (!isInsideKilchberg(cu, cv)) {
    if (!fitX && !fitY) {
      const proj = clampUvToKilchberg(cu, cv);
      stateObj.offsetX = vpW * 0.5 - proj.u * scaledW;
      stateObj.offsetY = vpH * 0.5 - proj.v * scaledH;
      clampedX = true;
      clampedY = true;

      if (glideActive) {
        // Zero only the outward velocity component along the clamping normal for smooth diagonal sliding
        const inX = stateObj.offsetX - prevOffsetX;
        const inY = stateObj.offsetY - prevOffsetY;
        const inLen = Math.hypot(inX, inY);
        if (Number.isFinite(inLen) && inLen > 1e-9) {
          const outX = -inX / inLen;
          const outY = -inY / inLen;
          const dot = stateObj.vx * outX + stateObj.vy * outY;
          if (Number.isFinite(dot) && dot > 0) {
            stateObj.vx -= dot * outX;
            stateObj.vy -= dot * outY;
          }
        }
      }
    } else if (fitX && !fitY) {
      // X stays centered; clamp Y to the polygon's vertical chord at cu
      const vRange = getPolyVRangeAtU(cu);
      let pv = cv;
      if (vRange && Number.isFinite(cv)) {
        const eps = Math.min(1e-6, (vRange.maxV - vRange.minV) * 0.25);
        pv = Math.max(vRange.minV + eps, Math.min(vRange.maxV - eps, cv));
      } else {
        pv = clampUvToKilchberg(cu, cv).v;
      }
      stateObj.offsetY = vpH * 0.5 - pv * scaledH;
      clampedY = true;
      if (glideActive) stateObj.vy = 0;
    } else if (!fitX && fitY) {
      // Y stays centered; clamp X to the polygon's horizontal chord at cv
      const uRange = getPolyURangeAtV(cv);
      let pu = cu;
      if (uRange && Number.isFinite(cu)) {
        const eps = Math.min(1e-6, (uRange.maxU - uRange.minU) * 0.25);
        pu = Math.max(uRange.minU + eps, Math.min(uRange.maxU - eps, cu));
      } else {
        pu = clampUvToKilchberg(cu, cv).u;
      }
      stateObj.offsetX = vpW * 0.5 - pu * scaledW;
      clampedX = true;
      if (glideActive) stateObj.vx = 0;
    }
  }

  return { clamped: clampedX || clampedY, clampedX, clampedY };
}

export function createCameraController(opts = {}) {
  const getViewportSize = opts.getViewportSize || (() => ({ width: 1280, height: 800 }));
  const getWorldSize = opts.getWorldSize || (() => ({ width: 28024, height: 12373 }));
  const getDpr = opts.getDpr || (() => 1);
  const isDeterministic = opts.isDeterministic || (() => false);

  const state = {
    offsetX: 0,
    offsetY: 0,
    scale: 0.05,
    targetScale: 0.05,
    vx: 0, // device px/s
    vy: 0, // device px/s
    moving: false,
  };

  // Drag & inertia state
  let dragging = false;
  let lastDragX = 0;
  let lastDragY = 0;
  const dragTrail = []; // { x, y, t }
  let glideActive = false;
  let glideElapsed = 0; // seconds
  let glideStartMs = 0; // wall-clock ms when glide launched
  let glideLastStepMs = 0; // wall-clock ms of previous glide integration step

  // Smooth log-space wheel zoom, direct wheel/trackpad pan & pinch state
  let pinching = false;
  let directZoomUntilMs = 0;
  let directPanUntilMs = 0;
  let lastDirectPanMs = 0;
  let lastStepNowMs = 0;
  let zoomActive = false;

  function resolveClockNow(nowMs) {
    if (Number.isFinite(nowMs) && nowMs > 0) return nowMs;
    if (lastStepNowMs > 0) return lastStepNowMs;
    return performance.now();
  }
  let zoomAnchorX = 0;
  let zoomAnchorY = 0;
  let zoomAnchorWx = 0;
  let zoomAnchorWy = 0;

  // Parabolic flyTo state
  let fly = null; // { t0, ms, s0, s1, u0, v0, u1, v1, keepCentre, bump }

  // Continuous held-key pan state
  const heldKeys = new Set();
  let shiftHeld = false;
  let keyVx = 0; // device px/s
  let keyVy = 0; // device px/s

  // Constants
  const WHEEL_TAU_MS = 80;
  const GLIDE_TAU_MS = 325;
  const GLIDE_TRAIL_WINDOW_MS = 90;
  const GLIDE_RELEASE_MAX_GAP_MS = 60;
  const GLIDE_MIN_LAUNCH_PX_MS = 0.25;
  const GLIDE_STOP_PX_SEC = 12; // < 0.02 px/ms (20 px/s) and < 12 px/s
  const WHEEL_STOP_LOG_EPS = 0.0005;

  function isInstantMode() {
    if (isDeterministic()) return true;
    if (typeof window !== 'undefined' && window.matchMedia) {
      try {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
      } catch (_) {}
    }
    return false;
  }

  function resolveBounds(bounds) {
    const vp = getViewportSize() || {};
    const ws = getWorldSize() || {};
    const b = bounds && typeof bounds === 'object' ? bounds : null;
    const rawDpr = (b && Number.isFinite(b.dpr) && b.dpr > 0) ? b.dpr : getDpr();
    return sanitizeBounds({
      vpW: (b && Number.isFinite(b.vpW) && b.vpW > 0) ? b.vpW : vp.width,
      vpH: (b && Number.isFinite(b.vpH) && b.vpH > 0) ? b.vpH : vp.height,
      worldW: (b && Number.isFinite(b.worldW) && b.worldW > 0) ? b.worldW : ws.width,
      worldH: (b && Number.isFinite(b.worldH) && b.worldH > 0) ? b.worldH : ws.height,
      dpr: rawDpr,
    });
  }

  function clampScaleInternal(sc, b) {
    return clampScale(sc, b || resolveBounds());
  }

  function clampOffsetsInternal(b) {
    return clampOffsets(state, b || resolveBounds(), { glideActive });
  }

  function getCenterUV(b) {
    const { vpW, vpH, worldW, worldH } = b || resolveBounds();
    const u = (worldW > 0 && state.scale > 0) ? (vpW * 0.5 - state.offsetX) / (worldW * state.scale) : 0.5;
    const v = (worldH > 0 && state.scale > 0) ? (vpH * 0.5 - state.offsetY) / (worldH * state.scale) : 0.5;
    return { u, v };
  }

  function cancelMotion() {
    dragging = false;
    pinching = false;
    directZoomUntilMs = 0;
    directPanUntilMs = 0;
    lastDirectPanMs = 0;
    dragTrail.length = 0;
    fly = null;
    glideActive = false;
    glideElapsed = 0;
    glideStartMs = 0;
    zoomActive = false;
    state.targetScale = state.scale;
    state.vx = 0;
    state.vy = 0;
    keyVx = 0;
    keyVy = 0;
    updateMovingFlag();
  }

  function updateMovingFlag(nowMs) {
    const now = resolveClockNow(nowMs);
    const glideMoving = glideActive && Math.hypot(state.vx, state.vy) > GLIDE_STOP_PX_SEC;
    const keyMoving = heldKeys.size > 0 || Math.hypot(keyVx, keyVy) > GLIDE_STOP_PX_SEC;
    const directZoomMoving = directZoomUntilMs > 0 && now < directZoomUntilMs;
    const directPanMoving = directPanUntilMs > 0 && now < directPanUntilMs;
    if (!directPanMoving && directPanUntilMs > 0 && !dragging && !glideActive) {
      directPanUntilMs = 0;
      state.vx = 0;
      state.vy = 0;
    }
    state.moving = dragging || pinching || zoomActive || directZoomMoving || directPanMoving || !!fly || glideMoving || keyMoving;
    return state.moving;
  }

  function isMoving() {
    return updateMovingFlag();
  }

  function isAnimating() {
    const now = resolveClockNow();
    const glideMoving = glideActive && Math.hypot(state.vx, state.vy) > GLIDE_STOP_PX_SEC;
    const keyMoving = heldKeys.size > 0 || Math.hypot(keyVx, keyVy) > GLIDE_STOP_PX_SEC;
    const directZoomMoving = directZoomUntilMs > 0 && now < directZoomUntilMs;
    const directPanMoving = directPanUntilMs > 0 && now < directPanUntilMs;
    return zoomActive || directZoomMoving || directPanMoving || !!fly || glideMoving || keyMoving;
  }

  function getTargetScale() {
    if (fly) return fly.s1;
    if (zoomActive) return state.targetScale;
    return state.scale;
  }

  function setView(u, v, targetScale, viewOpts = {}) {
    const b = resolveBounds();
    cancelMotion();
    const nextScale = (viewOpts.unclamped && Number.isFinite(targetScale) && targetScale > 0)
      ? targetScale
      : clampScaleInternal(targetScale, b);
    const fallbackUv = (!Number.isFinite(u) || !Number.isFinite(v)) ? clampUvToKilchberg(u, v) : null;
    const safeU = Number.isFinite(u) ? u : fallbackUv.u;
    const safeV = Number.isFinite(v) ? v : fallbackUv.v;
    state.scale = nextScale;
    state.targetScale = nextScale;
    state.offsetX = b.vpW * 0.5 - safeU * b.worldW * state.scale;
    state.offsetY = b.vpH * 0.5 - safeV * b.worldH * state.scale;
    if (!viewOpts.skipClamp) clampOffsetsInternal(b);
    updateMovingFlag();
  }

  function panBy(dxDev, dyDev, nowMs) {
    if (!Number.isFinite(dxDev) || !Number.isFinite(dyDev)) return;
    const now = resolveClockNow(nowMs);
    fly = null;
    glideActive = false;
    glideElapsed = 0;
    glideStartMs = 0;
    if (!isInstantMode() && (dxDev !== 0 || dyDev !== 0)) {
      const dtMs = lastDirectPanMs > 0 ? Math.max(8, Math.min(80, now - lastDirectPanMs)) : 16.67;
      const instVx = (dxDev / dtMs) * 1000;
      const instVy = (dyDev / dtMs) * 1000;
      state.vx = lastDirectPanMs > 0 && (now - lastDirectPanMs) < 120
        ? (state.vx * 0.45 + instVx * 0.55)
        : instVx;
      state.vy = lastDirectPanMs > 0 && (now - lastDirectPanMs) < 120
        ? (state.vy * 0.45 + instVy * 0.55)
        : instVy;
      lastDirectPanMs = now;
      directPanUntilMs = now + 140;
    } else {
      state.vx = 0;
      state.vy = 0;
    }
    if (zoomActive) {
      zoomAnchorWx -= dxDev / Math.max(1e-6, state.scale);
      zoomAnchorWy -= dyDev / Math.max(1e-6, state.scale);
    }
    state.offsetX += dxDev;
    state.offsetY += dyDev;
    clampOffsetsInternal();
    updateMovingFlag(now);
  }

  function beginDrag(x, y, nowMs = performance.now()) {
    fly = null;
    glideActive = false;
    glideElapsed = 0;
    glideStartMs = 0;
    zoomActive = false;
    state.targetScale = state.scale;
    state.vx = 0;
    state.vy = 0;
    dragging = true;
    lastDragX = x;
    lastDragY = y;
    dragTrail.length = 0;
    dragTrail.push({ x, y, t: nowMs });
    updateMovingFlag();
  }

  function moveDrag(x, y, nowMs = performance.now()) {
    if (!dragging) return;
    const dx = x - lastDragX;
    const dy = y - lastDragY;
    lastDragX = x;
    lastDragY = y;

    state.offsetX += dx;
    state.offsetY += dy;
    clampOffsetsInternal();

    dragTrail.push({ x, y, t: nowMs });
    // Keep pointer trail over last ~90 ms
    while (dragTrail.length > 2 && (nowMs - dragTrail[0].t) > GLIDE_TRAIL_WINDOW_MS) {
      dragTrail.shift();
    }

    // Track smoothed instantaneous velocity during drag for tile velocity-gating.
    // Cap dtMs to GLIDE_TRAIL_WINDOW_MS so a single main-thread frame stall does not crush velocity.
    const first = dragTrail[0];
    const dtMs = nowMs - first.t;
    if (dtMs >= 4) {
      const effDtMs = Math.min(GLIDE_TRAIL_WINDOW_MS, dtMs);
      state.vx = ((x - first.x) / effDtMs) * 1000;
      state.vy = ((y - first.y) / effDtMs) * 1000;
    }
    updateMovingFlag();
  }

  function endDrag(nowMs = performance.now()) {
    if (!dragging) return;
    dragging = false;
    const releaseMs = Number.isFinite(nowMs) ? nowMs : performance.now();

    if (isInstantMode() || dragTrail.length < 2) {
      state.vx = 0;
      state.vy = 0;
      glideActive = false;
      glideElapsed = 0;
      glideStartMs = 0;
      dragTrail.length = 0;
      updateMovingFlag();
      return;
    }

    const last = dragTrail[dragTrail.length - 1];
    if ((releaseMs - last.t) >= GLIDE_RELEASE_MAX_GAP_MS) {
      state.vx = 0;
      state.vy = 0;
      glideActive = false;
      glideElapsed = 0;
      glideStartMs = 0;
      dragTrail.length = 0;
      updateMovingFlag();
      return;
    }

    // Find oldest sample within the trail window
    let first = dragTrail[0];
    for (let i = 0; i < dragTrail.length - 1; i++) {
      if ((last.t - dragTrail[i].t) <= GLIDE_TRAIL_WINDOW_MS) {
        first = dragTrail[i];
        break;
      }
    }

    // Cap single-step stall gaps to GLIDE_TRAIL_WINDOW_MS so a synchronous main-thread stall
    // (e.g. 1:1 seasonal tile shading on software GPUs) does not zero out an active flick,
    // while pause-then-release (releaseMs - last.t >= 60ms) or micro-jitter (~0 displacement)
    // still cleanly yields zero glide.
    const dtMs = Math.max(4, Math.min(GLIDE_TRAIL_WINDOW_MS, last.t - first.t));
    let vxMs = (last.x - first.x) / dtMs;
    let vyMs = (last.y - first.y) / dtMs;
    const speedMs = Math.hypot(vxMs, vyMs);
    dragTrail.length = 0;

    if (speedMs > GLIDE_MIN_LAUNCH_PX_MS) {
      // Cap extreme impulse speeds so glide feels crisp and always settles within < 650 ms
      const maxSpeedMs = 2.6 * getDpr();
      if (speedMs > maxSpeedMs) {
        const k = maxSpeedMs / speedMs;
        vxMs *= k;
        vyMs *= k;
      }
      state.vx = vxMs * 1000;
      state.vy = vyMs * 1000;
      glideActive = true;
      glideElapsed = 0;
      glideStartMs = releaseMs;
      glideLastStepMs = releaseMs;
    } else {
      state.vx = 0;
      state.vy = 0;
      glideActive = false;
      glideElapsed = 0;
      glideStartMs = 0;
    }
    updateMovingFlag();
  }

  function beginPinch(cxDev, cyDev, nowMs = performance.now()) {
    fly = null;
    glideActive = false;
    glideElapsed = 0;
    glideStartMs = 0;
    zoomActive = false;
    dragging = false;
    pinching = true;
    state.targetScale = state.scale;
    state.vx = 0;
    state.vy = 0;
    dragTrail.length = 0;
    if (Number.isFinite(cxDev) && Number.isFinite(cyDev)) {
      dragTrail.push({ x: cxDev, y: cyDev, t: nowMs });
    }
    updateMovingFlag(nowMs);
  }

  function pinchStep(dxDev, dyDev, factor, cxDev, cyDev, nowMs = performance.now()) {
    const b = resolveBounds();
    if (!b.worldW || !b.worldH) return;
    fly = null;
    glideActive = false;
    glideElapsed = 0;
    glideStartMs = 0;
    zoomActive = false;
    dragging = false;
    pinching = true;

    const safeDx = Number.isFinite(dxDev) ? dxDev : 0;
    const safeDy = Number.isFinite(dyDev) ? dyDev : 0;
    const safeFactor = (Number.isFinite(factor) && factor > 0) ? factor : 1;

    state.offsetX += safeDx;
    state.offsetY += safeDy;

    const prevScale = state.scale;
    const nextScale = clampScaleInternal(prevScale * safeFactor, b);
    state.scale = nextScale;
    state.targetScale = nextScale;

    if (Number.isFinite(cxDev) && Number.isFinite(cyDev) && prevScale > 0) {
      const wx = (cxDev - state.offsetX) / prevScale;
      const wy = (cyDev - state.offsetY) / prevScale;
      state.offsetX = cxDev - wx * nextScale;
      state.offsetY = cyDev - wy * nextScale;

      dragTrail.push({ x: cxDev, y: cyDev, t: nowMs });
      while (dragTrail.length > 2 && (nowMs - dragTrail[0].t) > GLIDE_TRAIL_WINDOW_MS) {
        dragTrail.shift();
      }
      const first = dragTrail[0];
      const dtMs = nowMs - first.t;
      if (dtMs >= 4) {
        const effDtMs = Math.min(GLIDE_TRAIL_WINDOW_MS, dtMs);
        state.vx = ((cxDev - first.x) / effDtMs) * 1000;
        state.vy = ((cyDev - first.y) / effDtMs) * 1000;
      }
    }

    clampOffsetsInternal(b);
    updateMovingFlag(nowMs);
  }

  function endPinch(nowMs = performance.now(), resumeDragX = null, resumeDragY = null) {
    pinching = false;
    if (Number.isFinite(resumeDragX) && Number.isFinite(resumeDragY)) {
      // Seamless 2->1 finger transition: continue panning with inertia intact
      dragging = true;
      lastDragX = resumeDragX;
      lastDragY = resumeDragY;
      dragTrail.length = 0;
      dragTrail.push({ x: resumeDragX, y: resumeDragY, t: nowMs });
      state.vx = 0;
      state.vy = 0;
      updateMovingFlag(nowMs);
      return;
    }
    dragTrail.length = 0;
    state.vx = 0;
    state.vy = 0;
    updateMovingFlag(nowMs);
  }

  function wheelZoom(deltaY, deltaMode, ctrlKey, cxDev, cyDev) {
    if (!Number.isFinite(deltaY)) return;
    const b = resolveBounds();
    if (!b.worldW || !b.worldH) return;

    // Normalize deltaY across pixel (0), line (1), and page (2) modes
    const pageH = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 800;
    const mult = deltaMode === 1 ? 16 : (deltaMode === 2 ? pageH : 1);
    const dy = Math.max(-300, Math.min(300, deltaY * mult));
    const factor = Math.exp(-dy * (ctrlKey ? 0.01 : 0.0022));
    // Direct (0ms lag) zoom for trackpad pinch (ctrlKey) and fine trackpad pixel deltas (|dy| < 40);
    // smooth ease-out for stepped mouse-wheel notches.
    const isDirectZoom = !isInstantMode() && (ctrlKey || (deltaMode === 0 && Math.abs(dy) < 40));

    fly = null;
    glideActive = false;
    glideElapsed = 0;
    glideStartMs = 0;
    state.vx = 0;
    state.vy = 0;

    const baseTarget = zoomActive ? state.targetScale : state.scale;
    const nextTarget = clampScaleInternal(baseTarget * factor, b);

    // Clamp zoom anchor into KILCHBERG_BOUNDS_POLY so scrolling over surroundings zooms into Kilchberg
    const rawU = (cxDev - state.offsetX) / (b.worldW * state.scale);
    const rawV = (cyDev - state.offsetY) / (b.worldH * state.scale);
    const anchor = clampUvToKilchberg(rawU, rawV);
    zoomAnchorWx = anchor.u * b.worldW;
    zoomAnchorWy = anchor.v * b.worldH;
    if (anchor.clamped) {
      // Glide softly toward clamped anchor instead of snapping abruptly at edges
      const clampedScreenX = state.offsetX + zoomAnchorWx * state.scale;
      const clampedScreenY = state.offsetY + zoomAnchorWy * state.scale;
      zoomAnchorX = clampedScreenX + (cxDev - clampedScreenX) * 0.25;
      zoomAnchorY = clampedScreenY + (cyDev - clampedScreenY) * 0.25;
    } else {
      zoomAnchorX = cxDev;
      zoomAnchorY = cyDev;
    }
    state.targetScale = nextTarget;

    if (isInstantMode() || isDirectZoom) {
      state.scale = nextTarget;
      state.offsetX = zoomAnchorX - zoomAnchorWx * state.scale;
      state.offsetY = zoomAnchorY - zoomAnchorWy * state.scale;
      zoomActive = false;
      clampOffsetsInternal(b);
      const nowMs = performance.now();
      directZoomUntilMs = isDirectZoom ? (nowMs + 140) : 0;
      updateMovingFlag(nowMs);
      return;
    }

    directZoomUntilMs = 0;
    zoomActive = Math.abs(Math.log(state.targetScale / Math.max(1e-9, state.scale))) >= WHEEL_STOP_LOG_EPS;
    if (!zoomActive) {
      state.scale = state.targetScale;
      state.offsetX = zoomAnchorX - zoomAnchorWx * state.scale;
      state.offsetY = zoomAnchorY - zoomAnchorWy * state.scale;
      clampOffsetsInternal(b);
    }
    updateMovingFlag();
  }

  function flyTo(targetU, targetV, targetScale, flyOpts = {}) {
    const b = resolveBounds();
    if (!b.worldW || !b.worldH) return;

    const s1 = clampScaleInternal(targetScale, b);
    const clampedTarget = clampUvToKilchberg(targetU, targetV);
    const clampedU = clampedTarget.u;
    const clampedV = clampedTarget.v;
    const keepCentre = !!flyOpts.keepCentre;
    const ms = typeof flyOpts.ms === 'number' ? flyOpts.ms : 520;
    const instant = !!flyOpts.instant || !(ms > 0) || isInstantMode();

    glideActive = false;
    glideElapsed = 0;
    glideStartMs = 0;
    zoomActive = false;
    state.vx = 0;
    state.vy = 0;

    if (instant) {
      fly = null;
      if (keepCentre) {
        const curScale = (Number.isFinite(state.scale) && state.scale > 0) ? state.scale : s1;
        const wx = (b.vpW * 0.5 - state.offsetX) / curScale;
        const wy = (b.vpH * 0.5 - state.offsetY) / curScale;
        state.scale = s1;
        state.targetScale = s1;
        state.offsetX = b.vpW * 0.5 - wx * state.scale;
        state.offsetY = b.vpH * 0.5 - wy * state.scale;
      } else {
        state.scale = s1;
        state.targetScale = s1;
        state.offsetX = b.vpW * 0.5 - clampedU * b.worldW * state.scale;
        state.offsetY = b.vpH * 0.5 - clampedV * b.worldH * state.scale;
      }
      clampOffsetsInternal(b);
      updateMovingFlag();
      return;
    }

    const c0 = getCenterUV(b);
    const preserveDest = keepCentre && fly && !fly.keepCentre;
    const destU = preserveDest ? fly.u1 : clampedU;
    const destV = preserveDest ? fly.v1 : clampedV;
    const effectiveKeepCentre = keepCentre && !preserveDest;
    const distUV = effectiveKeepCentre ? 0 : Math.hypot(destU - c0.u, destV - c0.v);
    // Subtle parabolic zoom-out apex on cross-town flights (matches tinyrj.com)
    const bump = (effectiveKeepCentre || flyOpts.noArc) ? 0 : Math.min(0.40, distUV * 1.05);

    const safeS0 = (Number.isFinite(state.scale) && state.scale > 0) ? state.scale : s1;
    state.targetScale = s1;
    fly = {
      t0: performance.now(),
      ms: Math.min(ms, 520),
      s0: safeS0,
      s1,
      u0: c0.u,
      v0: c0.v,
      u1: destU,
      v1: destV,
      keepCentre: effectiveKeepCentre,
      bump,
    };
    updateMovingFlag();
  }

  function normalizePanKey(code) {
    if (code === 'ArrowLeft' || code === 'KeyA' || code === 'a' || code === 'A') return 'left';
    if (code === 'ArrowRight' || code === 'KeyD' || code === 'd' || code === 'D') return 'right';
    if (code === 'ArrowUp' || code === 'KeyW' || code === 'w' || code === 'W') return 'up';
    if (code === 'ArrowDown' || code === 'KeyS' || code === 's' || code === 'S') return 'down';
    if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'Shift') return 'shift';
    return null;
  }

  function setHeldKey(code, down) {
    const dir = normalizePanKey(code);
    if (!dir) return false;
    if (dir === 'shift') {
      shiftHeld = !!down;
      return true;
    }
    if (down) {
      heldKeys.add(dir);
      fly = null;
      glideActive = false;
      glideElapsed = 0;
      glideStartMs = 0;
      state.vx = 0;
      state.vy = 0;
    } else {
      heldKeys.delete(dir);
    }
    updateMovingFlag();
    return true;
  }

  function clearHeldKeys() {
    heldKeys.clear();
    shiftHeld = false;
    keyVx = 0;
    keyVy = 0;
    updateMovingFlag();
  }

  function followStep(desiredX, desiredY, dt) {
    const safeDt = Math.max(0.001, Math.min(0.1, dt || 0.016));
    const k = 1 - Math.exp(-9.0 * safeDt);
    state.offsetX += (desiredX - state.offsetX) * k;
    state.offsetY += (desiredY - state.offsetY) * k;
    clampOffsetsInternal();
    updateMovingFlag();
  }

  function step(dt, nowMs = performance.now(), bounds = null) {
    if (Number.isFinite(nowMs) && nowMs > 0) {
      lastStepNowMs = nowMs;
    }
    const b = resolveBounds(bounds);
    const safeDt = Math.max(0.0005, Math.min(0.06, dt || 0.016));
    let changed = false;

    // 1. Parabolic flyTo animation
    if (fly) {
      const k = Math.min(1, Math.max(0, (nowMs - fly.t0) / Math.max(1, fly.ms)));
      const e = 1 - Math.pow(1 - k, 3);
      const logS = Math.log(fly.s0) + (Math.log(fly.s1) - Math.log(fly.s0)) * e
        - fly.bump * Math.sin(Math.PI * k);
      const nextS = k >= 1 ? fly.s1 : clampScaleInternal(Math.exp(logS), b);

      if (fly.keepCentre) {
        const wx = (b.vpW * 0.5 - state.offsetX) / state.scale;
        const wy = (b.vpH * 0.5 - state.offsetY) / state.scale;
        state.scale = nextS;
        state.offsetX = b.vpW * 0.5 - wx * state.scale;
        state.offsetY = b.vpH * 0.5 - wy * state.scale;
      } else {
        const cu = fly.u0 + (fly.u1 - fly.u0) * e;
        const cv = fly.v0 + (fly.v1 - fly.v0) * e;
        state.scale = nextS;
        state.offsetX = b.vpW * 0.5 - cu * b.worldW * state.scale;
        state.offsetY = b.vpH * 0.5 - cv * b.worldH * state.scale;
      }
      clampOffsetsInternal(b);
      changed = true;
      if (k >= 1) {
        state.scale = fly.s1;
        state.targetScale = fly.s1;
        fly = null;
      }
    }

    // 2. Log-space smooth wheel / pinch zoom (tau = 80 ms, focal-point locked)
    if (zoomActive) {
      const logS = Math.log(Math.max(1e-9, state.scale));
      const logT = Math.log(Math.max(1e-9, state.targetScale));
      const diff = logT - logS;
      if (Math.abs(diff) < WHEEL_STOP_LOG_EPS) {
        state.scale = state.targetScale;
        zoomActive = false;
      } else {
        const alpha = 1 - Math.exp(-(safeDt * 1000) / WHEEL_TAU_MS);
        state.scale = Math.exp(logS + diff * alpha);
      }
      state.offsetX = zoomAnchorX - zoomAnchorWx * state.scale;
      state.offsetY = zoomAnchorY - zoomAnchorWy * state.scale;
      clampOffsetsInternal(b);
      changed = true;
    }

    // 3. iOS-style flick pan inertia / glide (tau = 325 ms, settles cleanly within < 650 ms wall-clock)
    if (glideActive && !dragging) {
      let glideDt = safeDt;
      if (glideLastStepMs > 0 && Number.isFinite(nowMs) && nowMs > glideLastStepMs) {
        // Integrate over actual elapsed wall-clock delta (bounded to <= 0.25s) so slow/headless
        // frames cover true physical coast distance rather than starving against the 0.58s cutoff.
        glideDt = Math.max(0.0005, Math.min(0.25, (nowMs - glideLastStepMs) * 0.001));
      }
      if (Number.isFinite(nowMs) && nowMs >= glideStartMs) {
        glideLastStepMs = nowMs;
      }
      glideElapsed += glideDt;
      const glideWallSec = (glideStartMs > 0 && Number.isFinite(nowMs) && nowMs >= glideStartMs)
        ? Math.max(glideElapsed, (nowMs - glideStartMs) * 0.001)
        : glideElapsed;
      // Pure tau = 325 ms for natural iOS glide, gently tightening tail after 360 ms to guarantee < 650 ms wall-clock settle
      const tauEff = glideWallSec <= 0.36
        ? GLIDE_TAU_MS
        : Math.max(60, GLIDE_TAU_MS * (1 - (glideWallSec - 0.36) * 3.3));
      const tauSec = tauEff * 0.001;
      const decay = Math.exp(-glideDt / tauSec);
      // Exact analytical exponential integral: integral_0^glideDt v0 * e^(-t/tau) dt = v0 * tau * (1 - decay)
      const integralFactor = tauSec * (1 - decay);
      const prevVx = state.vx;
      const prevVy = state.vy;
      state.offsetX += prevVx * integralFactor;
      state.offsetY += prevVy * integralFactor;
      state.vx = prevVx * decay;
      state.vy = prevVy * decay;
      clampOffsetsInternal(b);
      changed = true;

      const speed = Math.hypot(state.vx, state.vy);
      if (speed < GLIDE_STOP_PX_SEC || glideWallSec >= 0.58) {
        state.vx = 0;
        state.vy = 0;
        glideActive = false;
        glideElapsed = 0;
        glideStartMs = 0;
        glideLastStepMs = 0;
      }
    }

    // 4. Continuous held-key WASD / Arrow pan with smooth acceleration & damping
    let dirX = 0;
    let dirY = 0;
    if (heldKeys.has('left')) dirX += 1;
    if (heldKeys.has('right')) dirX -= 1;
    if (heldKeys.has('up')) dirY += 1;
    if (heldKeys.has('down')) dirY -= 1;

    if (dirX !== 0 || dirY !== 0) {
      const len = Math.hypot(dirX, dirY) || 1;
      const maxSpeed = (shiftHeld ? 1350 : 720) * b.dpr;
      const targetVx = (dirX / len) * maxSpeed;
      const targetVy = (dirY / len) * maxSpeed;
      const accelK = 1 - Math.exp(-14 * safeDt);
      keyVx += (targetVx - keyVx) * accelK;
      keyVy += (targetVy - keyVy) * accelK;
      state.offsetX += keyVx * safeDt;
      state.offsetY += keyVy * safeDt;
      clampOffsetsInternal(b);
      changed = true;
    } else if (Math.abs(keyVx) > 0 || Math.abs(keyVy) > 0) {
      const damp = Math.exp(-12 * safeDt);
      keyVx *= damp;
      keyVy *= damp;
      state.offsetX += keyVx * safeDt;
      state.offsetY += keyVy * safeDt;
      clampOffsetsInternal(b);
      changed = true;
      if (Math.hypot(keyVx, keyVy) < GLIDE_STOP_PX_SEC) {
        keyVx = 0;
        keyVy = 0;
      }
    }

    if (directZoomUntilMs > 0 && nowMs >= directZoomUntilMs) {
      directZoomUntilMs = 0;
      changed = true; // trigger one sharp settle frame when trackpad pinch ends
    }

    updateMovingFlag(nowMs);
    return changed;
  }

  function setDirectorPose(u, v, scale, vx = 0, vy = 0, bounds = null) {
    const b = resolveBounds(bounds);
    fly = null;
    zoomActive = false;
    glideActive = false;
    glideElapsed = 0;
    glideStartMs = 0;
    glideLastStepMs = 0;
    dragging = false;
    heldKeys.clear();
    keyVx = 0;
    keyVy = 0;

    const clamped = clampUvToKilchberg(u, v);
    const s = clampScaleInternal(scale, b);
    state.scale = s;
    state.targetScale = s;
    state.offsetX = b.vpW * 0.5 - clamped.u * b.worldW * s;
    state.offsetY = b.vpH * 0.5 - clamped.v * b.worldH * s;
    state.vx = Number.isFinite(vx) ? vx : 0;
    state.vy = Number.isFinite(vy) ? vy : 0;
    clampOffsetsInternal(b);
    updateMovingFlag();
  }

  return {
    state,
    isMoving,
    isAnimating,
    setView,
    setDirectorPose,
    panBy,
    beginDrag,
    moveDrag,
    endDrag,
    beginPinch,
    pinchStep,
    endPinch,
    wheelZoom,
    flyTo,
    setHeldKey,
    clearHeldKeys,
    followStep,
    step,
    cancelMotion,
    getTargetScale,
    getFitScale: (b) => getFitScale(resolveBounds(b)),
    clampScale: (sc, b) => clampScaleInternal(sc, b),
    clampOffsets: (b) => clampOffsetsInternal(b),
    isInsideKilchberg,
    clampUvToKilchberg,
    KILCHBERG_BOUNDS_POLY,
  };
}
